'use strict';
require('./lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider } = require('./lib/fake-openai-provider');
const { loadServerInternals } = require('./lib/server-internals');
const t = createRunner('NATIVE RECORDINGS'), { ok } = t;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-recordings-'));
const home = path.join(root, 'home'), cwd = path.join(root, 'work');
fs.mkdirSync(home); fs.mkdirSync(cwd);
Object.assign(process.env, { RUYI_HOME: home, WIN_CLAUDE_WORKBENCH_HOME: home, WCW_TEST_LOCAL_PROVIDER_ANCHOR: '1' });
const app = loadServerInternals(['runSessionTurn', 'runSubAgentCore', 'readConfig', 'mutateConfig', 'loadSession', 'createSession', 'makeAttachmentRecord',
  'MediaImageHooks', 'steerSessionCore', 'providerWireProtocol', 'PrivacyGateway', 'ToolPreparedMedia', 'toolCall', 'silentWav16k']);
const audio = app.silentWav16k(50), video = Buffer.from('\x00\x00\x00\x18ftypmp42synthetic-video-bytes');
const encoded = audio.toString('base64'), upload = (name, bytes) => app.makeAttachmentRecord({ name, data: bytes.toString('base64') });
const answer = { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Synthetic reply.' }] };
const idCases = { bare:'file', dash:'file-', underscore:'file_', tooLong:'file'+'a'.repeat(61), compactMax:'file'+'a'.repeat(60), delimitedMax:'file-'+'b'.repeat(200), delimitedOverflow:'file_'+'b'.repeat(201) };
const requests = [], files = [], deletes = [], events = [], errors = [];
const parts = body => (body.input || body.messages).flatMap(m => Array.isArray(m.content) ? m.content : []);
const part = (body, type) => parts(body).find(p => p.type === type);
let mode, fake, mixedSession, steerAttachment, samples = 0;
async function turn(provider, attachments) {
  mode = provider.id;
  requests.length = 0;
  events.length = 0;
  const session = await app.createSession({ title: 'Synthetic recording', cwd,
    engineRoute: { engine: 'openai', providerId: provider.id, model: provider.model } });
  if (mode === 'mixed') mixedSession = session.id;
  const { result } = await app.runSessionTurn({ sessionId: session.id, cwd, source: 'http', attachments,
    message: 'Describe the recording.', onEvent: e => events.push(e) });
  ok(result.ok, mode + ' turn completes ' + (result.error || ''));
  const history = await app.loadSession(session.id);
  const saved = JSON.stringify([events, history]);
  ok(!saved.includes(encoded) && !saved.includes('file-hosted-') && !saved.includes('fileCompact') && !saved.includes(video.toString('base64')), mode + ' media stays outside events and stored history');
}
(async () => {
  try {
    fake = await startFakeProvider({ handler(req) { if (req.stream) requests.push(req.body); return 'Synthetic reply.'; },
      async fallback(req, res) {
        const send = (status, payload) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(payload)); };
        try {
          if (req.method === 'HEAD') return send(200, {});
          if (req.method === 'DELETE') { deletes.push(req.url); return send(200, { deleted: true }); }
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const raw = Buffer.concat(chunks);
          if (req.url === '/v1/files') {
            files.push({ headers: req.headers, raw });
            if (mode === 'missing') return send(404, {});
            if (Object.hasOwn(idCases, mode)) return send(200, {id:idCases[mode]});
            if (mode === 'compact') return send(200, { id: 'fileCompact_42' });
            if (mode === 'invalid') return send(200, { id: 'file-../private' });
            if (mode === 'revoke-upload') await app.mutateConfig(value => {
              value.providers.find(p => p.id === 'tool').models[0].caps = ['no-video-input'];
            });
            return send(200, { id: 'file-hosted-' + files.length });
          }
          if (req.url !== '/v1/responses') return send(404, {});
          const body = JSON.parse(raw);
          if (body.stream) {
            requests.push(body);
            if (mode === 'mixed' && requests.length <= 3) {
              const step = requests.length;
              if (step === 2) {
                const received = await app.steerSessionCore({sessionId:mixedSession, text:'Keep the handle visible',
                  mode:'queue', attachments:[steerAttachment]});
                ok(received.body?.ok === true, 'queued visual steer during a model call');
              }
              return send(200,{status:'completed',output:(step===1 ? ['sound.wav','note.txt'] : ['note.txt']).map((file,i)=>({
                type:'function_call',name:'file_read',arguments:JSON.stringify({path:file}),call_id:'mix_'+step+'_'+i
              }))});
            }
            if (['reject','file-reject'].includes(mode) && part(body, 'input_video_reference')) return send(400, { error: { message: 'Unsupported tool video_read' } });
            if (mode === 'reject' && part(body, 'input_audio')) return send(422, { error: { message: 'Unknown input_audio' } });
            if (['tool','child'].includes(mode) && requests.length === 1) return send(200, { status: 'completed',
              output: ['clip.mp4', 'sound.wav'].map((file, i) => ({ type: 'function_call', name: 'file_read',
                arguments: JSON.stringify({ path: file, ...(i === 0 && { as: 'auto' }) }), call_id: 'read_' + i })) });
          }
          send(200, { status: 'completed', output: [answer] });
        } catch (error) { errors.push(error); send(500, {}); }
      },
    });
    const model = 'gpt-6.3-astra';
    const providers = ['astra','tool','reject','missing','off','future','legacy','mixed'].map(id => ({
      id, baseUrl: fake.url + '/v1', apiKey: 'synthetic', model, apiStyle: 'responses', vision: ['reject','missing','mixed'].includes(id), visionOff: true,   // a person's no where it is not a yes
      ...(['tool','legacy'].includes(id) && { models: [{ id: model, caps: ['video-input'] }] }),
      ...(id === 'off' && { models: [{ id: model, caps: ['no-audio-input','no-video-input'] }] }),
      ...(id === 'future' && { apiStyle: 'chat', model: 'future-model', models: [{ id: 'future-model', caps: ['video-input','audio-input'] }] }),
      ...(id === 'legacy' && { model: 'gpt-6.2-astra', vision: true }),
    }));
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ defaultWorkspace: cwd, workspaces: [{ path: cwd, read: true, write: true }],
      activeProvider: 'astra', providers, permissionMode: 'bypass', toolLoadingMode: 'full', includeWorkbenchMcp: false,
      allowDesktopTools: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [] }));
    fs.writeFileSync(path.join(cwd, 'clip.mp4'), video);
    fs.writeFileSync(path.join(cwd, 'sound.wav'), audio);
    const attachments = [await upload('sample.mp4', video), await upload('sample.wav', audio)];
    app.MediaImageHooks.sampleVideo = async (_, opts, signal, bytes) => {
      samples++;
      ok(bytes.equals(video) && opts.videoMode === 'overview' && opts.frameCount === 4, 'fallback samples the same video snapshot by seek-based overview');
      return { ok: true, content: 'Stills only.', images: [{ mimeType: 'image/jpeg', data: 'YWJj' }] };
    };
    await turn(providers[0], attachments);
    ok(files.length === 1 && files[0].raw.includes(video) && files[0].raw.includes('user_data') &&
      files[0].raw.includes('expires_after[seconds]') && files[0].headers.authorization === 'Bearer synthetic' &&
      !files[0].raw.includes('sample.mp4'), 'authenticated, expiring original video with generic filename');
    ok(requests.length === 1 && part(requests[0], 'input_video_reference')?.file_id === 'file-hosted-1' &&
      requests[0].tools.some(tool => tool.type === 'video_read' && tool.execution === 'server') &&
      part(requests[0], 'input_audio')?.audio_url === 'data:audio/wav;base64,' + encoded &&
      !part(requests[0], 'input_image') && !samples, 'Astra receives the recording and original audio without local sampling');
    ok(deletes[0] === '/v1/files/file-hosted-1', 'turn cleanup deletes hosted video');
    await turn(providers[1], []);
    const readTool = requests[0].tools.find(tool => tool.name === 'file_read');
    ok(readTool.strict === false && JSON.stringify(readTool.parameters.required) === '["path"]' &&
      readTool.parameters.properties.subtitleStream && readTool.parameters.properties.frameCount,
      'Responses keeps subtitle and frame options optional on the wire');
    ok(requests.length === 2 && part(requests[1], 'input_video_reference') && part(requests[1], 'input_audio') &&
      requests[1].input.slice(-3, -1).every(item => item.type === 'function_call_output') && !samples, 'file_read sends recordings after a complete parallel tool batch');
    await turn(providers[2], attachments);
    ok(JSON.stringify(requests[1].input).includes('model_http_400'), 'rejected video is identified even when stills are available');
    ok(requests.length === 3 && part(requests[1], 'input_audio') && !part(requests[2], 'input_audio') &&
      part(requests[2], 'input_image') && requests[2].tools.some(tool => tool.name === 'file_read') &&
      !requests[2].tools.some(tool => tool.type === 'video_read') && samples === 1, 'rejection downgrades one modality at a time, retaining local tools and fallback frames');
    await turn(providers[3], attachments);
    ok(JSON.stringify(requests[0].input).includes('files_http_404'), 'missing Files endpoint is distinguished from model rejection');
    ok(requests.length === 1 && part(requests[0], 'input_image') && part(requests[0], 'input_audio') && samples === 2, 'missing Files endpoint falls back before model request');
    const count = files.length;
    await turn(providers[4], attachments);
    ok(!part(requests[0], 'input_audio') && !part(requests[0], 'input_video_reference') && files.length === count, 'model opt-out wins over auto detection');
    await turn(providers[5], attachments);
    ok(part(requests[0], 'input_audio')?.input_audio.data === encoded && part(requests[0], 'video_url')?.video_url.url.endsWith(video.toString('base64')), 'opt-in Chat adapter handles future models');
    await turn(providers[6], attachments);
    ok(!part(requests[0], 'input_audio') && files.length === count && deletes.length === 3 && part(requests[0], 'input_image') &&
      samples === 3, 'image-only model gets stills without any original upload');
    const webm = type => app.makeAttachmentRecord({ name: 'x.webm', data: 'data:' + type + '/webm;base64,AAAA' });
    ok((await webm('video')).kind !== 'audio' && (await webm('audio')).kind === 'audio', 'WebM video skips speech recognition while audio keeps it');
    mode = 'child';
    requests.length = 0;
    const config = await app.readConfig();
    const parentSession = await app.createSession({ title: 'Child recording', cwd });
    const sub = await app.runSubAgentCore({ parentSession, provider: providers[6], model, config, task: 'Read both recordings.',
      toolTier: 'read', maxIters: 4, onEvent() {}, subagentId: 'recordings-child', depth: 1 });
    ok(sub.ok && requests.length === 2 && part(requests[1], 'input_video_reference') && part(requests[1], 'input_audio') &&
      deletes.length === 4, 'subagent uses its actual model and cleans up the upload');
    fs.writeFileSync(path.join(cwd,'note.txt'), 'Original observation.');
    const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    steerAttachment = await upload('handle.png', pixel);
    await turn(providers.at(-1), [attachments[0],await upload('pot.png',pixel)]);
    ok(requests.length === 4,'mixed request and three continuations');
    for (let i=1;i<requests.length;i++) {
      const prior=requests[i-1].input, next=requests[i].input;
      let n=0;
      while (n<prior.length && JSON.stringify(prior[n])===JSON.stringify(next[n])) n++;
      const size=items=>Buffer.byteLength(JSON.stringify(items).slice(0,-1));
      console.log('mixed prefix',i,n+'/'+prior.length,'items',n?size(prior.slice(0,n)):0,'of',size(prior),'bytes');
      ok(n===prior.length, 'mixed input is append-only at step '+i);
      ok(JSON.stringify(requests[i-1].tools)===JSON.stringify(requests[i].tools),'stable tool schemas '+i);
    }
    const last = requests.at(-1);
    ok(parts(last).filter(p=>p.type==='input_image').length===2 && parts(last).filter(p=>p.type==='input_video_reference').length===1 &&
       parts(last).filter(p=>p.type==='input_audio').length===1 && JSON.stringify(last.input).split('Keep the handle visible').length===2,
       'two images, original video, audio tool result and steer each have a single place');
    ok(requests[1].input.slice(-3,-1).every(x=>x.type==='function_call_output') &&
      last.tools.filter(x=>x.type==='video_read').length===1,'parallel tool results remain adjacent and native tool is unique');
    // Detecting a video-capable model is insufficient to share a workspace
    // original. A tag on a different model also must not grant access.
    for (const p of [providers[0], providers[4], providers[6]]) {
      const current = p.model;
      const media = app.ToolPreparedMedia.create({ provider: p, config, wire: app.providerWireProtocol(p), model: current,
        sessionId: parentSession.id, turnSeq: 4, endpoint: () => p.baseUrl });
      try {
        const ctx = media.bind({ provider: p, sessionId: parentSession.id, turnSeq: 4 });
        for (const args of [{}, { as: 'auto' }, { as: 'auto', videoMode: 'native' }]) {
          const value = await app.ToolPreparedMedia.readRecording(ctx, 'clip.mp4', args, () => {
            t.fail('non-opted-in original read'); return null;
          });
          ok(!value, 'no original without active model permission ' + p.id + ' ' + JSON.stringify(args));
        }
      } finally { await media.close(); }
    }
    {
      const prefix = 'x'.repeat(160), actual = prefix + 'suffix';
      const p = { ...providers[1], model:prefix, models:[{id:prefix,caps:['no-video-input']},{id:actual,caps:['video-input']}] };
      const route = app.ToolPreparedMedia.create({provider:p,config,wire:app.providerWireProtocol(p),model:actual,
        sessionId:parentSession.id,turnSeq:4,endpoint:()=>p.baseUrl});
      try {
        const ctx = route.bind({provider:p,config,sessionId:parentSession.id,turnSeq:4,execution:{requestModel:prefix}});
        const state = await app.toolCall('workbench_self_status',{section:'capabilities'},ctx);
        ok(state.capabilities.modalities.fileVideo && !JSON.stringify(state).includes(actual),
          'capabilities use the bound model without exposing or resolving the truncated display label');
      } finally { await route.close(); }
    }
    const provider = providers[1], wire = app.providerWireProtocol(provider);
    const chatUrl = wire.completionUrl(provider.baseUrl), headers = wire.requestHeaders(provider);
    const create = () => app.ToolPreparedMedia.create({ provider, config, wire, model, sessionId: parentSession.id, turnSeq: 4,
      headers, endpoint: () => chatUrl });
    const prepareOriginal = async media => {
      const ctx = media.bind({ provider, sessionId: parentSession.id, turnSeq: 4 });
      const result = await app.ToolPreparedMedia.readRecording(ctx, 'clip.mp4', { as: 'auto', videoMode: 'native' },
        (_signal, consume) => consume(video));
      ok(result.rlink.status === 'prepared' && result.rlink.coverage === 'unknown', 'preparation is not evidence of inspection');
      media.queue(result, { role: 'tool', content: JSON.stringify(result), tool_call_id: 'clip' });
      await media.finishBatch(true);
    };
    const previousCount = files.length;
    for (const action of ['reroute','model','both','revoke']) {
      const probe = create();
      try {
        await prepareOriginal(probe);
        if (action === 'both') await app.mutateConfig(value => {
          value.providers.find(p => p.id === provider.id).baseUrl = provider.baseUrl + '/redirected';
        });
        if (action === 'revoke') await app.mutateConfig(value => {
          value.providers.find(p => p.id === provider.id).models[0].caps = ['no-video-input'];
        });
        const url = action === 'both' ? wire.completionUrl(provider.baseUrl + '/redirected') : action === 'reroute' ? chatUrl + '/other' : chatUrl;
        const body = await probe.recordings.prepare({ input: [], model: action === 'model' ? 'different-model' : model }, { chatUrl: url, headers });
        ok(files.length === previousCount && !part(body, 'input_video_reference') && JSON.stringify(body).includes('video withheld'),
          'no upload after ' + action + ' between local preparation and request');
      } finally {
        await probe.close();
        if (action === 'both') await app.mutateConfig(value => {
          value.providers.find(p => p.id === provider.id).baseUrl = provider.baseUrl;
        });
      }
    }
    await app.mutateConfig(value => { value.providers.find(p => p.id === provider.id).models[0].caps = ['video-input']; });
    mode = 'revoke-upload';
    const revokeMedia = create();
    try {
      await prepareOriginal(revokeMedia);
      const body = await revokeMedia.recordings.prepare({ input: [], model }, { chatUrl, headers });
      ok(files.length === previousCount + 1 && !part(body, 'input_video_reference') && JSON.stringify(body).includes('video withheld'),
        'revocation inside upload withholds the file reference');
    } finally { await revokeMedia.close(); }
    ok(deletes.at(-1) === '/v1/files/file-hosted-' + files.length, 'revoked hosted upload still released');
    await app.mutateConfig(value => { value.providers.find(p => p.id === provider.id).models[0].caps = ['video-input']; });
    mode = 'file-reject';
    const rejectMedia = create();
    try {
      provider.vision = true;
      await prepareOriginal(rejectMedia);
      const project = () => rejectMedia.recordings.prepare({ input: [] }, { chatUrl, headers });
      const first = await project();
      ok(part(first, 'input_video_reference') && rejectMedia.recordings.reject(415, 'video unsupported'), 'reject hosted video');
      const second = await project();
      ok(!part(second, 'input_video_reference') && part(second, 'input_image') && files.length === previousCount + 2,
        'retry carries overview stills without another upload');
      rejectMedia.recordings.compact();
      ok(part(await project(),'input_image'),'unanswered video frames survive a compaction retry');
      await rejectMedia.finishBatch(true);
      rejectMedia.recordings.compact();
      ok(!part(await project(),'input_image'),'an answered recording no longer replays sampled frames after compaction');
    } finally { await rejectMedia.close(); }
    mode = 'tool';
    const media = create(), before = files.length;
    try {
      await media.recordings.attachments([attachments[0]]);
      const project = () => media.recordings.prepare({ input: [] }, { chatUrl, headers });
      await project(); await project();
      ok(files.length === before + 1, 'tool continuations reuse one hosted file within a turn');
      const guarded = media.bind({ provider, sessionId: parentSession.id, turnSeq: 4 });
      for (const args of [{ as: 'image' }, { as: 'text' }, { frameCount: 1 }, { subtitleStream: 0 }, { includeTrackInfo: true },
        { priorityRanges: [] }, { videoMode: 'adaptive' }, { videoMode: 'native', frameCount: 2 }]) {
        const result = await app.ToolPreparedMedia.readRecording(guarded, 'clip.mp4', args, () => t.fail('unexpected original read'));
        ok(result === null, 'explicit local read stays local ' + JSON.stringify(args));
      }
      for (const testMode of ['compact', 'invalid', 'unreadable', ...Object.keys(idCases)]) {
        const validId = testMode === 'compact' ? 'fileCompact_42' : ['compactMax', 'delimitedMax'].includes(testMode) && idCases[testMode];
        mode = testMode;
        const testMedia = create(), start = files.length, cleaned = deletes.length;
        try {
          const file = testMode === 'unreadable' ? { ...attachments[0], id: 'invalid' } : attachments[0];
          await testMedia.recordings.attachments([file]);
          const body = await testMedia.recordings.prepare({ input: [] }, { chatUrl, headers });
          if (validId) {
            ok(part(body, 'input_video_reference')?.file_id === validId && files[start].raw.includes(video) &&
              body.tools.some(t => t.type === 'video_read' && t.execution === 'server'), 'valid hosted ID keeps original and server reader: ' + testMode);
          } else {
            ok(!part(body, 'input_video_reference') && !JSON.stringify(body).includes('private') &&
              JSON.stringify(body).includes(testMode !== 'unreadable' ? 'files_invalid_id' : 'attachment_read_failed_or_over_limit'),
              'safe local reason without file reference: ' + testMode);
          }
          if (testMode==='compact') {
            await testMedia.finishBatch(true);
            testMedia.recordings.compact();
            const next=await testMedia.recordings.prepare({input:[]},{chatUrl,headers});
            ok(!part(next,'input_video_reference') && files.length===start+1,
              'compaction retires a consumed video reference without reupload');
          }
        } finally { await testMedia.close(); }
        ok(validId ? deletes.length === cleaned + 1 && deletes.at(-1) === '/v1/files/' + validId : deletes.length === cleaned,
          'only valid hosted IDs become cleanup paths: ' + testMode);
      }
      app.PrivacyGateway.configure({ privacyModeV1: 'basic', privacyRulesV1: [], providers: [] });
      let blocked;
      try { await project(); } catch (error) { blocked = error.code; }
      ok(blocked === 'privacy.policy_changed', 'privacy switch blocks replay even when media has already been prepared');
    } finally { await media.close(); }
    ok(deletes.length === 11, 'cleanup runs after rejection and policy change');
    ok(!errors.length && !fake.errors.length, 'fake provider observed no errors');
  } catch (error) { t.fail(String(error.stack || error)); }
  finally {
    await fake?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    t.done({ exit: true });
  }
})();
