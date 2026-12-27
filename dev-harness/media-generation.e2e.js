'use strict';
require('./lib/self-isolate-home.js');
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, toolCallFrames, textFrames } = require('./lib/fake-openai-provider');
const { video, audio } = require('./lib/reference-media-fixtures');
const t = createRunner('MEDIA GENERATION'), { ok } = t;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-media-gen-'));
const home = path.join(root, 'data'), ws = path.join(root, 'work');
fs.mkdirSync(home); fs.mkdirSync(ws);
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
process.env.WCW_TEST_ALLOW_LOOPBACK = '1';
const components = path.join(root, 'toolbox', 'components');
process.env.RUYI_TOOLBOX_HOME = path.dirname(components);
fs.mkdirSync(components, { recursive:true });
const worker = path.join(root, 'fake-motion.js');
fs.writeFileSync(worker, `
  const fs = require('fs'), path = require('path');
  const {directory} = JSON.parse(fs.readFileSync(0,'utf8'));
  const write = (name,data) => fs.writeFileSync(path.join(directory,name),data);
  const req = JSON.parse(fs.readFileSync(path.join(directory,'request.json'),'utf8'));
  if (req.source !== 'input.mp4' || req.dest || process.env.RUYI_HOME || !fs.existsSync(path.join(directory,req.source))) process.exit(2);
  if (req.description === 'reject') {console.log('{"error":"person_not_tracked"}');process.exit(2);}
  write('motion.json',JSON.stringify({schema:'ruyi.motion.v1'}));
  write('animation.blend','BLENDER');
  write('review.mp4',fs.readFileSync(path.join(directory,req.source)));
  write('report.json',JSON.stringify({schema:'ruyi.motion.report.v1',frames:[{},{}],summary:{fps:req.fps,frameCount:2,description:req.description,afterPx:2,rig:req.rig}}));
  console.log('{"ok":true}');
`);
fs.writeFileSync(path.join(components,'motion-reference.json'),JSON.stringify({
  schema:1,id:'motion-reference',kind:'worker',protocol:'ruyi.motion.v1',run:{command:process.execPath,cwd:root,args:[worker]}
}));
const srv = require('../ruyi-workbench/app/server.js');
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
// Minimal JPEG marker layout: SOI, APP0, SOF0, SOS, entropy bytes, EOI. Encoders may append padding after EOI.
const jpeg = Buffer.from('ffd8ffe000104a46494600010100000100010000ffc0000b080001000101011100ffda0008010100003f00d2cf20ffd9', 'hex');
const exifThumbnail = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), jpeg]);
const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, 2 + exifThumbnail.length]), exifThumbnail]);
const jpegs = {
  padded: Buffer.concat([jpeg, Buffer.alloc(32)]),
  // Trailing bytes after EOI may contain anything, including an SOS-looking pair with no EOI after it.
  trailer: Buffer.concat([jpeg, Buffer.from('ffda0004abcd', 'hex'), Buffer.alloc(16, 0x5a)]),
  truncated: Buffer.concat([jpeg.subarray(0, -2), Buffer.alloc(32)]),
  // Truncated main image whose EXIF thumbnail (inside APP1) carries its own SOS and EOI.
  thumb: Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(20, -2), Buffer.alloc(8)]),
};
const google = 'https://generativelanguage.googleapis.com';
const calls = [];
let base, polls = 0;
let dropped = 0;   // how many times the storage hangs up before it delivers
const wire = http.createServer(async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  const payload = parts.length ? JSON.parse(Buffer.concat(parts)) : null;
  calls.push({ path: req.url, headers: req.headers, payload });
  if (req.url === '/asset?private=signature') return dropped-- > 0 ? req.socket.destroy() : res.end(video);
  const url = base + '/asset?private=signature';
  // Official Gemini host (reached through the fetch rewrite below): the file download answers with a storage redirect.
  if (req.headers['x-goog-api-key']) {
    if (req.url === '/v1beta/models/veo-3.1-fast-generate:predictLongRunning') return res.end(JSON.stringify({ name:'models/veo-3.1-fast-generate/operations/gclip' }));
    if (req.url === '/v1beta/models/veo-3.1-fast-generate/operations/gclip') return res.end(JSON.stringify({
      done:true, response:{generateVideoResponse:{generatedSamples:[{video:{uri:google + '/v1beta/files/gfile:download?alt=media'}}]}} }));
    if (req.url === '/v1beta/files/gfile:download?alt=media') { res.writeHead(302, { location: url }); return res.end(); }
  }
  // A gateway that accepts only bearer credentials on its chat endpoint.
  if (payload?.model === 'bearer-only' && req.headers.authorization !== 'Bearer test-secret') { res.writeHead(401); return res.end('secret-detail'); }
  const jpegCase = req.url === '/v1/images/generations' && /^gpt-image-(\w+)$/.exec(payload?.model || '')?.[1];
  if (jpegCase && Object.hasOwn(jpegs, jpegCase)) return res.end(JSON.stringify({data:[{b64_json:jpegs[jpegCase].toString('base64')}]}));
  if (payload?.model === 'no-image') return res.end(JSON.stringify({usage:{cost_usd:0},choices:[{message:{content:'',reasoning_content:'private-data'}}]}));
  if (payload?.model === 'proxy-blocked') {res.writeHead(400);return res.end(JSON.stringify({error:'Unsupported proxy path: /v1/videos'}));}
  if (req.url === '/api/v3/contents/generations/tasks') return res.end(JSON.stringify({id:'seed'}));
  if (req.url === '/api/v3/contents/generations/tasks/seed') return res.end(JSON.stringify({id:'seed',status:'succeeded',content:{video_url:url}}));
  if (req.url.startsWith('/v1/wand/')) {
    const family = req.url.split('/')[3];
    const replies = {
      kling: [{code:0,data:{id:'job'}},{code:0,data:[{id:'job',status:'succeeded',outputs:[{type:'video',url}]}]}],
      vidu: [{task_id:'job'},{task_id:'job',state:'success',creations:[{url}]}],
      pixverse: [{ErrCode:0,Resp:{video_id:'job'}},{ErrCode:0,Resp:{id:'job',status:1,url}}],
      'minimax-video': [{task_id:'job'},{task_id:'job',status:'Success',content:{url}}],
      'minimax-video-v2': [{task_id:'job'},{task:{id:'job',status:'succeeded',content:{url}}}],
      'hunyuan-video': [{task_id:'job'},{task_id:'job',status:'succeeded',videos:[{url}]}],
    };
    return res.end(JSON.stringify(replies[family]?.[payload ? 0 : 1] || {}));
  }
  if (req.url === '/v1/chat/completions') {
    if (payload.model === 'locked') { res.writeHead(401); return res.end('secret-detail'); }
    const message = payload.model.includes('veo') ? { content: '[video](' + base + '/asset?private=signature)' }
      : { images: [{image_url:{ url:'data:image/png;base64,' + png }}] };
    return res.end(JSON.stringify({ choices:[{ message }] }));
  }
  if (req.url === '/responses') return res.end(JSON.stringify({ output: payload.model.includes('veo')
    ? [{ type:'message', content:[{type:'output_text', text:'<video src="' + base + '/asset?private=signature"></video>'}] }]
    : [{ type:'image_generation_call', result:png }] }));
  if (req.url === '/v1/images/generations') return res.end(JSON.stringify({data:[{b64_json:png}]}));
  if (req.url === '/v1beta/models/gemini-nano-banana-2.1:generateContent') return res.end(JSON.stringify({
    candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:png}}]}}] }));
  if (req.url === '/v1beta/models/veo-3.1-fast-generate:predictLongRunning') return res.end(JSON.stringify({
    name:'models/veo-3.1-fast-generate/operations/clip' }));
  if (req.url === '/v1beta/models/veo-3.1-fast-generate/operations/clip') return res.end(JSON.stringify({
    done:true, response:{generateVideoResponse:{generatedSamples:[{video:{uri:base+'/asset?private=signature'}}]}} }));
  if (req.url === '/v1/videos') return res.end(JSON.stringify({id:'clip'}));
  if (req.url === '/v1/videos/clip') return res.end(JSON.stringify({status:'completed',id:'clip'}));
  if (req.url === '/v1/videos/clip/content') return res.end(video);
  if (payload?.input === 'bad') return res.end('not audio');
  if (payload?.input === 'error') { res.writeHead(403); return res.end('sensitive-detail'); }
  if (payload?.input === 'redirect') { res.writeHead(307, { location: base + '/wrong' }); return res.end(); }
  if (req.url === '/v1/audio/speech' || req.url === '/v1/sound-generation') return res.end(audio);
  if (req.url === '/api/v1/services/aigc/video-generation/video-synthesis') return res.end(JSON.stringify({ output: { task_id: 'job-1' } }));
  if (req.url === '/api/v1/tasks/job-1') {
    polls++;
    return res.end(JSON.stringify({ output: { task_status: polls === 1 ? 'RUNNING' : 'SUCCEEDED', video_url: base + '/asset?private=signature' } }));
  }
  if (req.url === '/api/v1/tasks/private') return res.end(JSON.stringify({ output: { task_status: 'SUCCEEDED', video_url: 'http://192.168.1.1/file' } }));
  res.end(JSON.stringify({ output: { task_status: 'FAILED' } }));
});
(async () => {
  let fake;
  try {
    await new Promise(resolve => wire.listen(0, '127.0.0.1', resolve));
    base = 'http://127.0.0.1:' + wire.address().port;
    const job = { kind: 'video', dest: 'refs/walk.mp4', prompt: 'walk cycle', preset: 'motion', duration: 4, portrait: true };
    let sent = 0;
    fake = await startFakeProvider({ handler(req) {
      if (!req.stream || sent >= 2) return textFrames('done');
      if (sent++ === 0) return toolCallFrames('media_generate', job, 'make-video');
      return toolCallFrames('motion_build', {path:job.dest,dest:'motions/agent',description:'行走 walk'}, 'make-animation');
    } });
    const mediaGeneration = Object.fromEntries(['video', 'speech', 'sound'].map(kind => [kind, { providerId: 'studio', model: kind + '-model' }]));
    mediaGeneration.video.protocol = 'wan';
    const config = { defaultWorkspace: ws, workspaces: [{ path: ws, write: true, read: true }], permissionMode: 'bypass',
      includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [],
      toolLoadingMode: 'auto', allowDesktopTools: false, stewardThreadBriefV1: false, activeProvider: 'chat',
      providers: [{ id: 'chat', type: 'openai-compat', baseUrl: fake.url, model: 'fake-model' },
        { id: 'studio', type: 'openai-compat', baseUrl: base, apiKey: 'test-secret', model: 'fake-studio' }] };
    const configure = patch => fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ ...config, ...patch }));
    configure({});
    const call = (args, signal) => srv.toolCall('media_generate', args, { workingDir: ws, signal });
    const off = await call(job);
    ok(!off.ok && !calls.length, 'disabled by default');
    configure({ mediaGeneration });
    const session = await srv.createSession({ title: 'Reference', cwd: ws });
    const bad = await call({ ...job, dest: '../escape.mp4' });
    const invalid = await call({ ...job, dest: 'bad.exe' });
    ok(!bad.ok && !invalid.ok && calls.length === 0, 'reject path escapes and wrong extensions before billing');
    const turn = await srv.runSessionTurn({ sessionId: session.id, message: '生成走路动作参考视频，准备 K 动画', cwd: ws, source: 'http', onEvent() {} });
    const requests = fake.requests.filter(q => q.stream);
    const result = requests[1]?.messages.find(m => m.role === 'tool')?.content || '';
    ok(requests[0]?.tools.some(item => item.function.name === 'media_generate') && requests[0].tools.some(item => item.function.name === 'file_read'), 'generation and inspection offered by default on a reference request');
    ok(turn.result.ok && result.includes('output_path') && result.includes('overview') && !/signature|test-secret/.test(result), 'agent receives local inspection instructions only ' + result.slice(0, 170));
    const file = path.join(ws, job.dest);
    ok(fs.existsSync(file) && fs.readFileSync(file).equals(video), 'video saved in workspace');
    ok(calls[0]?.headers['x-dashscope-async'] === 'enable' && calls[0]?.headers.authorization === 'Bearer test-secret'
      && calls[0]?.payload.model === 'video-model' && calls[0].payload.input.prompt.includes('全身') && calls[0].payload.parameters.size === '720*1280', 'Wan motion preset and credentials');
    ok(polls === 2 && calls.at(-1)?.path.startsWith('/asset') && !calls.at(-1).headers.authorization, 'poll then download without forwarding secrets');
    const resume = await call({ kind: 'video', taskId: 'job-1', dest: 'refs/resume.mp4' });
    ok(resume.ok && calls.filter(c => c.payload).length === 1, 'resume without a second creation');
    const before = calls.length;
    ok(!(await call(job)).ok && calls.length === before, 'do not overwrite or pay twice');
    for (const taskId of ['private', 'failed', '../bad']) {
      const r = await call({ kind: 'video', taskId, dest: 'fail.mp4' });
      ok(!r.ok && !fs.existsSync(path.join(ws, 'fail.mp4')), 'fail closed on ' + taskId);
    }
    const build = patch => srv.toolCall('motion_build', {path:job.dest,dest:'motions/walk',description:'行走 walk', ...patch}, {workingDir:ws});
    ok(requests[0].tools.some(item => item.function.name === 'motion_build'), 'on-demand registered worker is offered for animation');
    const feedback = requests[2]?.messages.find(m => m.role === 'tool' && m.tool_call_id === 'make-animation')?.content || '';
    ok(feedback.includes('review.mp4') && feedback.includes('animation.blend') && !feedback.includes('no_session_context'), 'agent receives review and project from the second tool call ' + feedback.slice(0, 160));
    const built = await build({});
    ok(built.ok && fs.existsSync(built.blend) && fs.existsSync(built.report) && fs.existsSync(built.motion) && fs.readFileSync(built.output_path).equals(video), 'motion worker publishes only a complete project ' + (built.error || ''));
    const found = await srv.toolCall('motion_search', {query:'行走'}, {workingDir:ws});
    ok(found.matches?.length === 2 && found.matches.some(m => m.motion === built.motion), 'local search retrieves reusable motion');
    ok(!(await build({})).ok && !(await build({dest:'../outside'})).ok && !(await build({dest:'motions/long',fps:60,seconds:8})).ok, 'guard path, overwrite and frame budget');
    ok((await build({dest:'motions/rejected',description:'reject'})).code === 'motion.person_not_tracked' && !fs.existsSync(path.join(ws,'motions/rejected')), 'pose failure leaves no project');
    // On Windows a lingering grandchild (Blender) can keep the temp folder busy. Cleanup failure must not
    // turn an already published project into an error the model would rerun.
    const realRm = fs.promises.rm, held = [];
    fs.promises.rm = async (target, options) => {
      if (!String(target).includes('ruyi-motion-')) return realRm.call(fs.promises, target, options);
      held.push(String(target));
      throw Object.assign(new Error('resource busy or locked'), { code: 'EBUSY' });
    };
    let busyCleanup;
    try { busyCleanup = await build({dest:'motions/busy-cleanup'}).catch(error => ({ ok: false, error: error.message })); }
    finally { fs.promises.rm = realRm; }
    for (const dir of held) fs.rmSync(dir, { recursive: true, force: true });
    ok(busyCleanup.ok && held.length === 1 && fs.existsSync(busyCleanup.report) && fs.readFileSync(busyCleanup.output_path).equals(video),
      'temp cleanup failure keeps the published motion result ' + (busyCleanup.code || busyCleanup.error || ''));
    ok((await build({dest:'motions/after-busy'})).ok, 'worker slot is released after a cleanup failure');
    configure({mediaGeneration,toolbox:{disabled:['motion-reference']}});
    ok(!(await build({dest:'motions/off'})).ok, 'component disabled');
    configure({mediaGeneration,allowCommandTools:false});
    ok(!(await build({dest:'motions/off'})).ok, 'command tools off');
    configure({mediaGeneration});
    const speech = { kind: 'speech', dest: 'line.mp3', prompt: 'hello', voice: 'nova' };
    const line = await call(speech);
    ok(line.ok && fs.readFileSync(line.path).equals(audio) && calls.at(-1).payload.voice === 'nova', 'OpenAI speech');
    const sound = await call({ kind: 'sound', dest: 'hit.mp3', prompt: 'a footstep', duration: 2 });
    ok(sound.ok && calls.at(-1).headers['xi-api-key'] === 'test-secret' && calls.at(-1).payload.duration_seconds === 2, 'sound effect API');
    // exFAT/FAT32 drives and some shares refuse hard links. Speech, sound and images have no taskId to resume,
    // so the billed result must still be published, exclusively and without overwriting anyone.
    const realLink = fs.promises.link;
    const refuseLink = (code, before) => async (from, to) => {
      if (!path.basename(String(to)).startsWith('usb-')) return realLink.call(fs.promises, from, to);
      if (before) before(String(to));
      throw Object.assign(new Error('link refused'), { code });
    };
    try {
      for (const code of ['EPERM', 'ENOTSUP', 'EISDIR', 'EXDEV']) {
        fs.promises.link = refuseLink(code);
        const dest = 'usb-' + code + '.mp3';
        const published = await call({ ...speech, dest });
        ok(published.ok && published.path === path.join(ws, dest) && fs.readFileSync(path.join(ws, dest)).equals(audio),
          'hard link refused with ' + code + ': result published by exclusive write ' + (published.code || ''));
      }
      // Another writer takes the name between the pre-billing check and the exclusive open: never overwrite it,
      // and never drop the billed result either. It goes to the next free numbered name.
      let raceOnce = true;
      fs.promises.link = refuseLink('EPERM', to => { if (raceOnce) { raceOnce = false; fs.writeFileSync(to, 'competitor'); } });
      const raced = await call({ ...speech, dest: 'usb-race.mp3' });
      ok(fs.readFileSync(path.join(ws, 'usb-race.mp3'), 'utf8') === 'competitor', 'fallback never overwrites a competing writer');
      ok(raced.ok && raced.output_path === path.join(ws, 'usb-race-2.mp3') && raced.requested_path === path.join(ws, 'usb-race.mp3')
        && fs.readFileSync(raced.output_path).equals(audio), 'billed result kept under the next free name after a race ' + (raced.code || ''));
      // Any other publish failure after the complete file was staged keeps that only copy and reports it.
      fs.promises.link = refuseLink('EIO');
      const broken = await call({ ...speech, dest: 'usb-eio.mp3' });
      const kept = broken.recoverable_path || '';
      ok(!broken.ok && broken.code === 'EIO' && !fs.existsSync(path.join(ws, 'usb-eio.mp3')), 'other link failures still fail closed');
      ok(path.dirname(kept) === ws && path.basename(kept).startsWith('usb-eio.mp3.') && kept.endsWith('.part')
        && fs.existsSync(kept) && fs.readFileSync(kept).equals(audio) && /file_move/.test(broken.hint || ''), 'staged copy of the billed result is kept and reported ' + kept);
      if (kept) fs.rmSync(kept, { force: true });
    } finally { fs.promises.link = realLink; }
    ok(!fs.readdirSync(ws).some(name => name.endsWith('.part')), 'no other staged .part file is left behind');
    for (const prompt of ['bad', 'error', 'redirect']) {
      const failed = await call({ ...speech, dest: 'bad.mp3', prompt });
      ok(!failed.ok && !JSON.stringify(failed).includes('sensitive-detail') && !fs.existsSync(path.join(ws, 'bad.mp3')) && !calls.some(c => c.path === '/wrong'), 'no partial output or secrets on ' + prompt);
    }
    const policy = rel => fs.readFileSync(path.join(__dirname,'../ruyi-workbench/app/',rel),'utf8').replace(/\r/g,'')
      .match(/function mediaProtocolFor[\s\S]*?return provider\?\.apiStyle[^\n]+/)[0].replace(/\s+/g,' ');
    ok(policy('public/js/provider-settings.js')===policy('src/11e-media-generation.js'),'UI and server derive the same media protocol');
    const veo = 'veo-3.1-fast-generate', banana = 'gemini-nano-banana-2.1';
    for (const [kind, model, protocol, expected] of [
      ['image', banana, 'chat', '/v1/chat/completions'], ['video', veo, 'chat', '/v1/chat/completions'],
      ['image', banana, 'responses', '/responses'], ['video', veo, 'responses', '/responses'],
      ['image', 'gpt-image-1', 'images', '/v1/images/generations'],
      ['image', banana, 'gemini', '/v1beta/models/' + banana + ':generateContent'],
      ['video', veo, 'gemini', '/v1beta/models/' + veo + ':predictLongRunning'],
      ['video', veo, 'videos', '/v1/videos'],
    ]) {
      const route = {providerId:'studio',model};
      if (protocol !== 'images') route.protocol = protocol;
      const providers = config.providers.map(p => p.id === 'studio' ? {...p,apiStyle:protocol === 'responses' ? 'responses' : 'chat'} : p);
      configure({ providers, mediaGeneration: { [kind]:route } });
      const start = calls.length;
      const dest = protocol + (kind === 'video' ? '.mp4' : '.png');
      const result = await call({kind, dest, prompt:'teal cube'});
      const submitted = calls.slice(start).filter(c=>c.payload);
      const req = submitted[0];
      ok(result.ok && result.protocol === protocol && result.model === model && req?.path === expected && submitted.length === 1 &&
        req.headers.authorization === 'Bearer test-secret' && (req.payload.model === model || protocol === 'gemini') &&
        fs.readFileSync(result.output_path).equals(kind === 'video' ? video : Buffer.from(png,'base64')) &&
        !/signature|test-secret|base64/.test(JSON.stringify(result)), kind+' on '+protocol+' '+(result.code || ''));
    }
    for (const [model, protocol, route, check] of [
      ['doubao-seedance-2-0-fast','ark','/api/v3/contents/generations/tasks', b=>b.content[0].text==='cube' && b.ratio==='9:16'],
      ['kling-video-v3','tokenhub','/v1/wand/kling/text-to-video', b=>b.settings.aspect_ratio==='9:16'],
      ['vidu-video-q3-turbo','tokenhub','/v1/wand/vidu/text-to-video', b=>b.aspect_ratio==='9:16'],
      ['pixverse-video-v6.0','tokenhub','/v1/wand/pixverse/text-to-video', b=>b.quality==='720p'],
      ['hy-video-1.5','tokenhub','/v1/wand/hunyuan-video/generation', b=>b.duration===5],
      ['minimax-video-v2.3','tokenhub','/v1/wand/minimax-video/generation', b=>b.duration===6],
      ['minimax-video-h3','tokenhub','/v1/wand/minimax-video-v2/generation', b=>b.content[0].text==='cube'],
      ...['wan-v2.7-t2v','happyhorse-1.0-t2v'].map(m=>[m,'wan','/api/v1/services/aigc/video-generation/video-synthesis', b=>b.parameters.ratio==='9:16' && b.parameters.resolution==='720P']),
    ]) {
      const providers = config.providers.map(p => p.id === 'studio' ? {...p,apiStyle:'anthropic'} : p);
      configure({ providers, mediaGeneration:{video:{providerId:'studio',model,protocol}} });
      const start = calls.length;
      const result = await call({kind:'video',dest:model+'.mp4',prompt:'cube',portrait:model!=='minimax-video-v2.3'});
      const req = calls[start];
      ok(result.ok && result.model===model && result.taskId && req.path===route && req.payload.model===model &&
        check(req.payload) && req.headers.authorization==='Bearer test-secret' && !req.headers['x-api-key'] &&
        calls.slice(start).filter(c=>c.payload).length===1 && !calls.at(-1).headers.authorization &&
        fs.readFileSync(result.path).equals(video), model+' dedicated submission, polling, download '+(result.code||''));
    }
    // 165 point 83: it is made and paid for; a connection that breaks once is no reason to throw it away, nor to order it again.
    for (const [times, good] of [[1, true], [2, true], [9, false]]) {
      configure({mediaGeneration:{video:{providerId:'studio',model:veo,protocol:'gemini'}}});
      const start = calls.length; dropped = times; const result = await call({kind:'video',dest:'broken-'+times+'.mp4',prompt:'cube'}); dropped = 0;
      ok(result.ok === good && calls.slice(start).filter(c=>c.payload).length === 1, 'the download breaks ' + times + ' times: ' + (good ? 'fetched again' : 'given up') + ', ordered once ' + (result.code || ''));
    }
    for(const [model,protocol,code] of [[veo,null,'media.protocol_required'],['kling-v3-pro-i2v','tokenhub','media.reference_required'],
      ['wan-v2.7-r2v','wan','media.reference_required'],['happyhorse-1.0-video-edit','wan','media.reference_required'],
      ['hy-video-1.5','tokenhub','media.invalid_duration'],['unknown','tokenhub','media.unsupported_model']]) {
      const start = calls.length;
      configure({mediaGeneration:{video:{providerId:'studio',model,protocol}}});
      const result = await call({kind:'video',dest:'skipped.mp4',duration:8,prompt:'cube'});
      ok(result.code===code && calls.length===start, model+' rejected before submission '+(result.code||''));
    }
    for (const [kind,model,protocol,code] of [['image','no-image','chat','media.empty_output'],['video','proxy-blocked','videos','media.unsupported_endpoint']]){
      const start = calls.length;
      configure({mediaGeneration:{[kind]:{providerId:'studio',model,protocol}}});
      const result = await call({kind,dest:kind==='image'?'empty.png':'empty.mp4',prompt:'cube'});
      ok(result.code===code && calls.length===start+1 && !/private-data|Unsupported proxy path/.test(JSON.stringify(result)),code+' no retry or leaked content');
    }
    configure({mediaGeneration:{image:{providerId:'studio',model:'locked'}}});
    const beforeAuth = calls.length;
    const deniedImage = await call({kind:'image',dest:'locked.png',prompt:'cube'});
    ok(deniedImage.code === 'media.auth_failed' && deniedImage.status === 401 && !JSON.stringify(deniedImage).includes('secret-detail')
      && calls.length === beforeAuth + 1 && !fs.existsSync(path.join(ws,'locked.png')), 'auth failure never resubmits or leaks upstream errors');
    // Anthropic-style providers on a chat media route authenticate like their own wire protocol (04i), not x-api-key only.
    for (const [anthropicAuth, bearer, apiKeyHeader] of [['bearer', true, false], ['', true, true], ['x-api-key', false, true]]) {
      const providers = config.providers.map(p => p.id === 'studio' ? {...p, apiStyle:'anthropic', ...(anthropicAuth ? {anthropicAuth} : {})} : p);
      configure({ providers, mediaGeneration:{image:{providerId:'studio', model:anthropicAuth === 'x-api-key' ? banana : 'bearer-only', protocol:'chat'}} });
      const start = calls.length;
      const result = await call({kind:'image', dest:'anthropic-' + (anthropicAuth || 'auto') + '.png', prompt:'cube'});
      const req = calls[start];
      ok(result.ok && req?.path === '/v1/chat/completions' && (req.headers.authorization === 'Bearer test-secret') === bearer
        && (req.headers['x-api-key'] === 'test-secret') === apiKeyHeader && !/test-secret/.test(JSON.stringify(result)),
        'Anthropic gateway credentials (' + (anthropicAuth || 'auto') + ') ' + (result.code || ''));
    }
    // JPEG validity: data after EOI is common; a primary image with no EOI after its first scan is still truncated.
    for (const name of ['padded', 'trailer']) {
      configure({ mediaGeneration:{image:{providerId:'studio', model:'gpt-image-' + name, protocol:'images'}} });
      const kept = await call({kind:'image', dest:name + '.png', prompt:'cube'});
      ok(kept.ok && kept.output_path === path.join(ws, name + '.jpg') && fs.readFileSync(kept.output_path).equals(jpegs[name]), 'JPEG with trailing data is kept (' + name + ') ' + (kept.code || ''));
    }
    // padded.png is still free, so the second request passes the pre-billing check and is billed. Its JPEG would
    // land on the taken padded.jpg: the paid bytes go to the next free name instead of being thrown away.
    fs.writeFileSync(path.join(ws, 'padded.jpg'), 'earlier');
    configure({ mediaGeneration:{image:{providerId:'studio', model:'gpt-image-padded', protocol:'images'}} });
    const againStart = calls.length;
    const again = await call({kind:'image', dest:'padded.png', prompt:'cube'});
    ok(again.ok && again.output_path === path.join(ws, 'padded-2.jpg') && again.requested_path === path.join(ws, 'padded.png')
      && again.inspect?.path === again.output_path && fs.readFileSync(again.output_path).equals(jpegs.padded)
      && fs.readFileSync(path.join(ws, 'padded.jpg'), 'utf8') === 'earlier' && calls.slice(againStart).filter(c => c.payload).length === 1,
      'billed JPEG whose sibling name is taken is saved under a fresh name ' + (again.code || ''));
    for (const name of ['truncated', 'thumb']) {
      configure({ mediaGeneration:{image:{providerId:'studio', model:'gpt-image-' + name, protocol:'images'}} });
      const rejected = await call({kind:'image', dest:name + '.png', prompt:'cube'});
      ok(!rejected.ok && rejected.stage === 'validate' && !fs.readdirSync(ws).some(file => file.startsWith(name)), 'JPEG without EOI is still rejected (' + name + ')');
    }
    // OpenAI Videos (Sora) accepts only 4, 8 or 12 seconds.
    configure({ mediaGeneration:{video:{providerId:'studio', model:'sora-2', protocol:'videos'}} });
    const soraStart = calls.length;
    const sora = await call({kind:'video', dest:'sora.mp4', prompt:'teal cube'});
    ok(sora.ok && calls[soraStart]?.path === '/v1/videos' && calls[soraStart].payload.seconds === '4', '/videos defaults to an accepted 4 second clip ' + (sora.code || ''));
    // Official Gemini: the generated file endpoint redirects to storage. Follow it through the guarded
    // downloader without forwarding the key, for a new job and for a resume by taskId.
    const realFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const target = String(input?.url ?? input);
      return realFetch(target.startsWith(google + '/') ? base + target.slice(google.length) : input, init);
    };
    try {
      const providers = [...config.providers, { id:'gemini', type:'openai-compat', baseUrl:google + '/v1beta', apiKey:'test-secret', model:'gemini-chat' }];
      configure({ providers, mediaGeneration:{video:{providerId:'gemini', model:veo, protocol:'gemini'}} });
      for (const [label, args] of [['new', {prompt:'teal cube'}], ['resume', {taskId:'gclip'}]]) {
        const start = calls.length;
        const clip = await call({kind:'video', dest:'gemini-' + label + '.mp4', ...args});
        const hops = calls.slice(start);
        const download = hops.find(c => c.path === '/v1beta/files/gfile:download?alt=media');
        const storage = hops.find(c => c.path === '/asset?private=signature');
        ok(clip.ok && fs.readFileSync(clip.output_path).equals(video) && download?.headers['x-goog-api-key'] === 'test-secret'
          && storage && !storage.headers['x-goog-api-key'] && !storage.headers.authorization && hops.filter(c => c.payload).length === (label === 'new' ? 1 : 0)
          && !/signature|test-secret/.test(JSON.stringify(clip)), 'Gemini download redirect followed without the key (' + label + ') ' + (clip.code || ''));
      }
    } finally { globalThis.fetch = realFetch; }
    configure({mediaGeneration});
    const stopped = await call({ ...speech, dest: 'stop.mp3' }, AbortSignal.abort());
    ok(stopped.code === 'media.cancelled', 'stop is honored');
    const count = calls.length;
    configure({ mediaGeneration, privacyModeV1: 'enhanced' });
    const denied = await call({ ...speech, dest: 'private.mp3' }).catch(error => ({ ok: false, code: error.code }));
    ok(!denied.ok && /^privacy\./.test(denied.code) && calls.length === count, 'privacy mode blocks generation before sending');
  } catch (error) { t.fail(error.stack); }
  finally {
    if (fake) await fake.close();
    wire.close(); wire.closeAllConnections();
    fs.rmSync(root, { recursive: true, force: true });
  }
  t.done({ exit: true });
})();
