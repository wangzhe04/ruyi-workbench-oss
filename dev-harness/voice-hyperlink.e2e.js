'use strict';
// The voice component that ships with the workbench, taken the whole way through HyperLink: found without a registration,
// two characters speak, the answer and then the whole process are lost, the job goes on under its id, the take is chosen
// and stands on a timeline beside a motion clip, and a gesture is put on one spoken word.
//   node dev-harness/voice-hyperlink.e2e.js          speech from lib/fake-speech-helper.js, runs anywhere
//   node dev-harness/voice-hyperlink.e2e.js --real   the voices of this Windows
require('./lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const { loadServerInternals } = require('./lib/server-internals');
const { releaseEnvironment } = require('./lib/release-checks');
const { createRunner } = require('./lib/harness');
const suite = createRunner('VOICE HYPERLINK'), { ok } = suite, real = process.argv.includes('--real');
if (process.platform !== 'win32') { console.log('VOICE HYPERLINK E2E: SKIP (the voices belong to Windows)'); process.exit(0); }
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-voice-link-'));
const [data, cwd, components, engine, elsewhere] = ['data', 'work', 'components', 'engine', 'elsewhere'].map(name => path.join(root, name)), log = path.join(root, 'speech.log');
for (const dir of [data, cwd, components, engine, elsewhere]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'profile'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1', RUYI_BUNDLED_COMPONENTS: path.join(__dirname, '..', 'ruyi-workbench', 'components') },
  real ? {} : { RUYI_VOICE_HELPER: path.join(__dirname, 'lib', 'fake-speech-helper.js'), RUYI_FAKE_SPEECH: JSON.stringify({ delayMs: 120, log, deaf: '^Привет$' }) });
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ privacyModeV1: 'off', toolbox: { autoDiscover: true }, desktopMcp: { enabled: false, autodetect: false },
  autoImportMcpServers: false, autoImportClaudeCodeMcp: false, externalMcpServers: [], stewardEnabledV1: false, schedulerEnabledV1: false, defaultWorkspace: cwd, permissionMode: 'acceptEdits' }));
fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
const load = () => loadServerInternals(['RuyiHyperLink', 'RUNTIME', 'handleApi', 'createSession', 'readConfig', 'invokeAdaptiveMcpTool', 'collectBridgedTools', 'killAllMcpClients', 'resolveExternalMcpServers', 'mcpClients',
  'mcpClientFingerprints', 'mcpEntryFingerprint', 'flushWorkbenchLogs', 'ToolboxHooks', 'createToolLoadingState', 'buildOpenAiTools', 'toolCall', 'providerIsLocal', 'getBridgedClient', 'guardFileToolPath']);
const json = v => JSON.stringify(v).slice(0, 700), sha = b => crypto.createHash('sha256').update(b).digest('hex'), wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  let app = load(), server;
  try {
    const session = await app.createSession({ title: 'voice', cwd }), config = await app.readConfig();
    const ctx = { session, sessionId: session.id, config, workingDir: cwd };
    const tool = (name, args, extra) => app.invokeAdaptiveMcpTool('edit', 'toolbox_voice__' + name, args, { ...ctx, ...extra });
    const look = (name, args, extra) => app.invokeAdaptiveMcpTool('read', 'toolbox_voice__' + name, args, { ...ctx, ...extra });
    const ask = (args, select) => app.RuyiHyperLink.inspect(args, ctx, config, select);

    // ---- found, valid, and quiet until it is needed ----
    const module = (await ask({ action: 'modules' })).modules.find(m => m.id === 'voice');
    ok(module?.available && module.source === 'declared' && !module.errors.length && !module.warnings.length && module.clock.unit === 'ms' && module.halves.join() === 'tasks,files', 'the bundled component is a module of HyperLink: ' + json(module));
    ok(app.ToolboxHooks.statusView(config).components.find(c => c.id === 'voice').hyperlink.ok === true && !fs.existsSync(path.join(components, 'voice.json')), 'the settings page sees a valid declaration, nothing was registered');
    const bridged = await app.collectBridgedTools(config);
    const loaded = message => app.createToolLoadingState(config, message, null, app.buildOpenAiTools(config, null, {}).concat(bridged.tools), bridged.route, null).current().map(t => t.function.name);
    fs.renameSync(path.join(components, 'kimodo.json'), path.join(root, 'kimodo.json')); await wait(2100);
    ok(!loaded('请修改 src/a.js 修复 bug').some(n => /hyperlink|voice/.test(n)), 'a file turn of a default install carries neither HyperLink nor voice tools');
    fs.renameSync(path.join(root, 'kimodo.json'), path.join(components, 'kimodo.json')); await wait(2100);

    // ---- two characters in one call ----
    const first = await tool('voice_generate', { lines: [{ speaker: '小雨', text: '你好，请把车门关上。' }, { speaker: '老康', text: '好的，我们出发吧！', emphasis: ['出发'] }] });
    ok(first.ok && first.state === 'done' && first.rlink.profile === 'voice' && first.rlink.operation === 'voice_generate' && first.quality_gate === 'pass', 'one call speaks, waits and delivers: ' + json(first));
    ok(new Set(first.cast.map(c => c.voice)).size === 2 && first.lines.length === 2 && first.files === undefined, 'two characters, two voices: ' + json(first.cast));
    // Where a word begins. One voice calls 车门 one word, another two.
    const master = first.rlink.artifacts[0], word = text => { for (const line of first.lines) for (const part of line.words.split(' ')) { const m = /^(\d+):(.*)@(\d+)-(\d+)$/.exec(part); if (m[2].includes(text[0])) return { cue: Number(m[1]), startMs: Number(m[3]) }; } };
    ok(master.kind === 'audio' && master.type === 'audio.speech' && first.rlink.timeline.precision === 'word', 'the receipt has the sound and word precision');
    const stored = (await ask({ action: 'inspect', run: first.rlink.run }));
    ok(!JSON.stringify(stored).includes('车'), 'no spoken word is kept in the project records');

    // ---- the lines belong to this project ----
    const stranger = await app.createSession({ title: 'other project', cwd: elsewhere });
    for (const [kind, provider] of [['local', 'http://127.0.0.1:9/v1'], ['cloud', 'https://api.example.com/v1']]) {
      const its = { ...config, activeProvider: 'p', providers: [{ id: 'p', type: 'openai-compat', label: 'p', baseUrl: provider, model: 'm', apiKey: 'none' }] };
      ok(app.providerIsLocal(its) === (kind === 'local'), 'the fixture is a ' + kind + ' model');
      const as = who => (name, args) => app.toolCall(name, args, { session: who, sessionId: who.id, config: its, workingDir: who.cwd }), mine = as(session), other = as(stranger);
      const timings = path.join(first.folder, 'timings.json'), copy = path.join(cwd, 'take-' + kind + '.wav'), all = path.join(data + '-components');
      ok(JSON.stringify(await mine('file_read', { path: timings })).includes('车'), kind + ': a thread of the project reads what was made for it');
      ok((await mine('file_copy', { from: path.join(first.folder, 'speech.wav'), to: copy })).ok && sha(fs.readFileSync(copy)) === master.sha256, kind + ': and copies the sound into the project');
      const asked = path.join(first.folder, '..', 'request.json');
      ok(!(await mine('file_read', { path: asked })).ok && !(await mine('file_write', { path: timings, content: '{}' })).ok, kind + ': but it neither reads the inside of the job nor changes a result');
      const answers = [await other('file_read', { path: timings }), await other('file_read', { path: asked }), await other('file_copy', { from: timings, to: path.join(elsewhere, 'x.json') }),
        await other('file_search', { root: all, pattern: '车' }), await other('file_list', { root: all, recursive: true })];
      // The search itself works: it finds a note of the same words and nothing of the component.
      fs.writeFileSync(path.join(elsewhere, 'note.txt'), '小雨');
      const hits = await other('file_search', { root: kind === 'local' ? root : elsewhere, pattern: '小雨|车门' });
      ok(hits.ok && hits.matches.some(m => /note\.txt$/.test(m.relativePath)) && !hits.matches.some(m => /data-components|studio/.test(m.path)), kind + ': a search over everything finds the own note and nothing of the component: ' + json(hits.matches.map(m => m.relativePath)));
      ok(answers.every(a => a.code !== 'invalid-arguments' && !/车|小雨|request|timings/.test(JSON.stringify(a.content || a.matches || a.files || ''))) && !fs.existsSync(path.join(elsewhere, 'x.json')) && !answers[0].ok && !answers[1].ok, kind + ': a thread of another project gets none of it: ' + json(answers.map(a => a.code || a.ok)));
    }
    const noId = await look('voice_status', {}), listed = await ask({ action: 'list', profile: 'voice' });
    ok(noId.ok === false && /action=list profile=voice/.test(json(noId)) && listed.items.some(r => r.jobId === first.id), 'without an id the answer names the way to the jobs of this project: ' + json(noId));
    // Somebody who knows the id, or picks the same key by chance, gets no lines and no record that would open the files.
    const theirs = async (name, args) => app.RuyiHyperLink.call(await app.getBridgedClient('toolbox-voice', config), { serverId: 'toolbox-voice', toolName: name }, args, { config, session: stranger, sessionId: stranger.id, workingDir: elsewhere, canPoll: () => true });
    const named = await tool('voice_generate', { lines: ['小雨的秘密。'], idempotencyKey: 'scene-one-intro' }), clash = await theirs('voice_generate', { lines: ['别的台词。'], idempotencyKey: 'scene-one-intro' });
    ok(named.ok && clash.ok === false && clash.code === 'voice.key_used' && !/秘密/.test(json(clash)), 'the same key in another project is refused without showing the lines: ' + json(clash));
    for (const id of [first.id, named.id]) {
      const asked = [await theirs('voice_status', { id }), await theirs('voice_cancel', { id })];
      ok(asked.every(a => a.ok === false && !/车|秘密/.test(JSON.stringify(a)) && /action":"list/.test(a.error)), 'the job of another project is not answered: ' + json(asked[0]));
    }
    const readBy = who => app.toolCall('file_read', { path: path.join(named.folder, 'timings.json') }, { session: who, sessionId: who.id, config, workingDir: who.cwd });
    ok(!(await readBy(stranger)).ok && (await readBy(session)).ok, 'and asking opened nothing');
    ok((await tool('voice_status', { id: named.id })).state === 'done', 'the own project goes on with its job by id');
    ok((await app.RuyiHyperLink.inspect({ action: 'list', profile: 'voice' }, { ...ctx, session: stranger, sessionId: stranger.id, workingDir: elsewhere }, config)).items.every(r => r.state === 'not_submitted'), 'and another project sees no delivered job there');

    // ---- what the component has to say reaches the model ----
    const told = await tool('voice_generate', { lines: [{ speaker: 'Tom', text: 'Close the door, please.', voice: 'male' }, { speaker: '小雨', text: '他说了一句 Привет 就走了。' }] }), again = await look('voice_status', { id: told.id });
    for (const [answer, name] of [[told, 'voice_generate'], [again, 'voice_status']]) {
      const said = (answer.warnings || []).map(w => w.reason || '').join('\n');
      ok(answer.ok && /No male voice for English/.test(said) && /Line 2: the voice left out "Привет"/.test(said), name + ': the warnings of the component are in the answer: ' + json(answer.warnings));
    }
    ok(told.quality_gate === 'fail' && told.conflicts.some(c => c.kind === 'text_spoken' && /line 2/.test(c.reason)), 'and the judgement of the checks stays as it was: ' + json(told.conflicts));
    const kept = JSON.stringify(await ask({ action: 'inspect', run: told.rlink.run }));
    ok(!/Привет/.test(kept), 'they are not kept in the project records');
    const files = await app.toolCall('file_list', { root: told.folder }, { session, sessionId: session.id, config, workingDir: cwd }), names = (files.files || []).map(f => f.relativePath);
    ok(files.ok && ['speech.wav', 'line-001.wav', 'timings.json', 'subtitles.srt'].every(n => names.includes(n)), 'the own result folder can be listed: ' + json(names));
    const found = await app.toolCall('file_search', { root: told.folder, pattern: '一句' }, { session, sessionId: session.id, config, workingDir: cwd }), globbed = await app.toolCall('glob', { root: told.folder, pattern: '*.wav' }, { session, sessionId: session.id, config, workingDir: cwd });
    ok(found.ok && found.matches.some(m => /subtitles\.srt$/.test(m.relativePath)) && globbed.files.length === 3, 'and searched: ' + json([found.matches?.length, globbed.files?.length]));

    // ---- the answer is lost, then the process, then the whole workbench ----
    const script = Array.from({ length: real ? 60 : 30 }, (_, i) => ({ text: '第' + (i + 1) + '句，请把车门关上，然后坐好。', speaker: i % 2 ? '老康' : '小雨' }));
    const jobs = path.join(data + '-components', 'voice', 'studio', 'jobs'), count = () => fs.readdirSync(jobs).filter(n => /^[a-f0-9]{32}$/.test(n)).length, before = count();
    const stop = new AbortController(), lost = tool('voice_generate', { lines: script }, { signal: stop.signal });
    for (let i = 0; i < 400 && count() === before; i++) await wait(10);
    stop.abort();
    const cut = await lost;
    ok(cut.code === 'rlink.interrupted' && cut.pending && cut.rlink.resume.tool === 'voice_status' && cut.id, 'the job id is known although nobody heard the answer: ' + json(cut));
    ok(!fs.existsSync(path.join(jobs, cut.id, 'out')), 'the job is unfinished');
    const pid = app.mcpClients.get('toolbox-voice').pid;
    process.kill(pid, 'SIGKILL');
    for (let i = 0; i < 200; i++) { try { process.kill(pid, 0); await wait(10); } catch { break; } }
    await app.killAllMcpClients(); await app.flushWorkbenchLogs();
    app = load();
    ok((await ask({ action: 'list', profile: 'voice' })).items.some(r => r.jobId === cut.id && ['submitting', 'running'].includes(r.state)), 'the project still knows the job after a restart');
    const back = await look('voice_status', { id: cut.id, rlinkWait: 120 });
    ok(back.ok && back.state === 'done' && back.rlink.run === cut.rlink.run, 'a new process finishes the same job under the same reference: ' + json(back));
    ok(count() === before + 1, 'nothing was submitted twice');
    ok(back.rlink.timeline.segments.length === 0 && back.rlink.timeline.segmentCount > 100 && JSON.stringify(back).length < 30000, 'the answer about a long script stays short: ' + JSON.stringify(back).length + ' characters');

    // ---- stop ----
    const held = await tool('voice_generate', { lines: script, rlinkWait: 0 });
    const ended = held.state === 'done' ? held : await tool('voice_cancel', { id: held.id });
    ok(real || held.pending && ended.rlink.state === 'cancelled', 'a running job can be stopped: ' + json(ended));

    // ---- choose, beside a motion clip ----
    const npz = Buffer.from('a man walks to a car'), clipJob = 'c3'.repeat(16), clipPath = 'jobs/' + clipJob + '/01/motion.npz';
    fs.mkdirSync(path.join(engine, 'studio', path.dirname(clipPath)), { recursive: true }); fs.writeFileSync(path.join(engine, 'studio', clipPath), npz);
    const status = { ok: true, id: clipJob, state: 'done', files: [clipPath], rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', operation: 'kimodo_generate', checks: [{ name: 'artifact_integrity', status: 'passed' }],
      artifacts: [{ path: clipPath, role: 'master', type: 'motion.clip', frames: 300, fps: 30, joints: 77, candidate: 1, bytes: npz.length, sha256: sha(npz) }] } };
    const entry = app.resolveExternalMcpServers(config).find(s => s.id === 'toolbox-kimodo'), body = { id: entry.id, tools: [{ name: 'kimodo_status' }], callTool: async () => status };
    app.mcpClients.set(entry.id, body); app.mcpClientFingerprints.set(entry.id, app.mcpEntryFingerprint(entry));
    const clip = (await app.RuyiHyperLink.call(body, { serverId: entry.id, toolName: 'kimodo_status' }, { id: clipJob }, { ...ctx, canPoll: () => true })).rlink, motion = clip.artifacts[0].ref;
    const door = word('车门'), at = 6000, layers = [{ ref: motion, atMs: 0, lane: 'body' }, { ref: master.ref, atMs: at, lane: 'voice' }];
    ok((await ask({ track: 'car', expectedRevision: 0, run: clip.run, digest: clip.digest, ref: motion, layers }, true)).ok, 'the take is chosen beside a motion clip');
    const voice = (await ask({ action: 'timeline', track: 'car' })).tracks.find(t => t.lane === 'voice');
    ok(voice.precision === 'word' && voice.cues.find(c => c.index === door.cue).startMs === at + door.startMs && voice.path.startsWith(path.join(fs.realpathSync.native(data + '-components'), 'voice')), 'cue ' + door.cue + ' of the timeline is the word 车门, and the sound has a path: ' + json(voice).slice(0, 300));

    // ---- a gesture on this word ----
    const guided = JSON.parse(/\{"mode":"anchors".*?\]\}/.exec((await look('voice_voices', { help: true })).gestures.join('\n'))[0]), [a, b] = guided.anchors;
    const stroke = 150, plan = await ask({ action: 'suggest', track: 'car', revision: 1, suggestion: { ...guided, cueLayer: 1, anchors: [{ ...a, motionIndex: 0, sourceFrame: stroke, cueIndex: door.cue },
      { ...b, motionIndex: 0, sourceFrame: stroke + Math.round((word('出发').startMs - door.startMs) * 30 / 1000), cueIndex: word('出发').cue }] } });
    ok(plan.ok && plan.precision === 'word' && plan.maxErrorMs <= 17 && plan.shifts[0].toMs === plan.anchors[0].frameMs - 5000, 'one shift puts two strokes on two words within half a frame: ' + json(plan));
    ok((await ask({ action: 'suggest', track: 'car', revision: 1, suggestion: { mode: 'anchors', cueLayer: 1, toleranceMs: 40, anchors: [
      { motionIndex: 0, sourceFrame: stroke, cueIndex: door.cue, edge: 'start' }, { motionIndex: 0, sourceFrame: stroke + 10, cueIndex: word('出发').cue, edge: 'start' }] } })).code === 'rlink.timing', 'strokes that do not fit are refused, not squeezed');
    const point = { motionIndex: 0, sourceFrame: stroke, cueLayer: 1, cueIndex: door.cue, edge: 'start', move: 'cue' }, aligned = await ask({ action: 'align', track: 'car', anchor: point });
    ok(aligned.ok && aligned.precision === 'word' && aligned.cueMs === aligned.frameMs && aligned.cueMs === stroke * 1000 / 30, 'the word 车门 lands on the frame of the stroke: ' + json(aligned));
    ok((await ask({ track: 'car', expectedRevision: 1, run: clip.run, digest: clip.digest, ref: motion, preserveLayers: true, anchor: point }, true)).ok, 'and that is saved');
    const talk = await ask({ track: 'talk', expectedRevision: 0, run: back.rlink.run, digest: back.rlink.digest, ref: back.rlink.artifacts[0].ref, layers: [{ ref: back.rlink.artifacts[0].ref, atMs: 0, lane: 'voice' }] }, true);
    const lineCue = n => Number(/^(\d+):/.exec(back.lines.find(l => l.line === n)?.words || '')?.[1]);
    const cues = [1, 2, 3].map(n => Number.isFinite(lineCue(n)) ? lineCue(n) : (n - 1) * 7);
    // The request is the example of the component's own guide, with other cue numbers. What a model copies has to work.
    const example = JSON.parse(/\{"mode":"dialogue".*?\]\}/.exec((await look('voice_voices', { help: true })).gestures.join('\n'))[0]);
    const draft = await ask({ action: 'suggest', track: 'talk', revision: 1, suggestion: { ...example, endMs: 9 * 1000, beats: example.beats.map((beat, i) => ({ ...beat, cueIndex: cues[i] })) } });
    ok(talk.ok && draft.ok && draft.precision === 'word' && draft.beats.length === 2 && draft.beats.every(b => Math.abs(b.errorMs) <= 17), 'a voice alone drafts the phases of a performance on its words: ' + json(draft));

    // ---- one line on its own keeps its own words ----
    const shelfRow = (await ask({ action: 'inspect', run: first.rlink.run })), second = (shelfRow.receipt || shelfRow).artifacts?.filter(a => a.role === 'line')[1] || first.rlink.artifacts.filter(a => a.role === 'line')[1];
    const start = word('出发');
    ok((await ask({ track: 'single', expectedRevision: 0, run: clip.run, digest: clip.digest, ref: motion, layers: [{ ref: motion, atMs: 0, lane: 'body' }, { ref: second.ref, atMs: 1000, lane: 'voice' }] }, true)).ok, 'one line can be placed without the others');
    const single = (await ask({ action: 'timeline', track: 'single' })).tracks.find(t => t.lane === 'voice');
    ok(single.cues.every(c => c.index > door.cue) && single.cues.find(c => c.index === start.cue).startMs === 1000 + start.startMs - second.startMs, 'its words keep their numbers and count from its own start: ' + json(single));

    // ---- the page ----
    app.RUNTIME.token = crypto.randomBytes(18).toString('hex');
    server = http.createServer((req, res) => app.handleApi(req, res, req.url.split('?')[0]).catch(() => { res.writeHead(500); res.end(); }));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const post = (what, value) => fetch('http://127.0.0.1:' + server.address().port + '/api/hyperlink/' + what, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': app.RUNTIME.token }, body: JSON.stringify({ sessionId: session.id, ...value }) });
    const heard = await post('preview', { ref: master.ref, sha256: master.sha256 });
    ok(heard.ok && heard.headers.get('content-type') === 'audio/wav' && sha(Buffer.from(await heard.arrayBuffer())) === master.sha256, 'the page can play it');
    const open = who => fetch('http://127.0.0.1:' + server.address().port + '/api/file/preview?playback=1&sessionId=' + who.id + '&path=' + encodeURIComponent(path.join(first.folder, 'speech.wav')), { headers: { 'x-wcw-token': app.RUNTIME.token } });
    const [own, strange] = [await open(session), await open(stranger)];
    ok(own.status === 200 && sha(Buffer.from(await own.arrayBuffer())) === master.sha256 && strange.status === 403, 'a click on the path in the chat plays it, in this project only: ' + own.status + ' ' + strange.status);
    ok((await ask({ action: 'library', profile: 'voice' })).items.some(i => i.ref === master.ref && i.kind === 'audio' && i.durationMs === first.durationMs), 'it stands on the shelf');
    if (!real) ok(/<emph(?:asis level="strong")?>[^\n]{0,60}出发/.test(fs.readFileSync(log, 'utf8').replace(/\\u([0-9a-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\"/g, '"')), 'the stress on 出发 reached the voice');

    // ---- finished takes stay with their owner when the voice is off, when privacy protection is on, and when the project is renamed ----
    const saved = JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8')), write = extra => fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ ...saved, ...extra }));
    const states = { 'switched off': { toolbox: { ...saved.toolbox, disabled: ['voice'] } }, 'privacy protection on': { privacyModeV1: 'basic', credentialEncryptionV1: true }, 'as before': {} };
    for (const [state, extra] of Object.entries(states)) {
      write(extra); await wait(60);
      const now = { ...await app.readConfig(), activeProvider: 'p', providers: [{ id: 'p', type: 'openai-compat', label: 'p', baseUrl: 'http://127.0.0.1:9/v1', model: 'm', apiKey: 'none' }] }, [plays, denied] = [await open(session), await open(stranger)], to = path.join(cwd, 'copy ' + state + '.wav');
      const file = path.join(first.folder, 'speech.wav'), guard = (who, privateOriginal) => app.guardFileToolPath(file, { session: who, config: now, workingDir: who.cwd }, { tool: 'file_copy', write: false, privateOriginal });
      ok(plays.status === 200 && denied.status === 403, state + ': the own take can be played, another project still cannot: ' + json([plays.status, denied.status]));
      const allowed = [await guard(session, !!now.credentialEncryptionV1), await guard(stranger, !!now.credentialEncryptionV1)];
      ok(allowed[0].ok && !allowed[1].ok, state + ': the own thread may read and copy it, another may not: ' + json(allowed.map(a => a.ok || a.code)));
      if (now.privacyModeV1 === 'off' || !now.privacyModeV1) ok((await app.toolCall('file_copy', { from: file, to }, { session, sessionId: session.id, config: now, workingDir: cwd })).ok && fs.existsSync(to), state + ': and the copy lands in the project');
    }
    // The button in the settings and on the storage page. No window is opened here.
    const opened = [], processes = require('node:child_process'), spawn = processes.spawn;
    processes.spawn = (command, args, options) => { if (!options?.env?.RUYI_REVEAL_PATH) return spawn(command, args, options); opened.push([options.env.RUYI_REVEAL_PATH, options.env.RUYI_REVEAL_MODE]); return Object.assign(new (require('node:events'))(), { unref() {} }); };
    const reveal = async place => (await fetch('http://127.0.0.1:' + server.address().port + '/api/file/reveal', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': app.RUNTIME.token }, body: JSON.stringify({ place }) })).status;
    const said = [await reveal('components/voice'), await reveal('components'), await reveal('components/none'), await reveal('components/../data'), await reveal('sessions')];
    processes.spawn = spawn;
    ok(process.platform !== 'win32' || said[0] === 200 && said[1] === 200 && said.slice(2).every(s => s >= 400) && JSON.stringify(opened) === JSON.stringify([[path.join(data + '-components', 'voice') + path.sep, 'open'], [data + '-components' + path.sep, 'open']]), 'the button opens the folder of the component and nothing else: ' + json([said, opened]));
    for (const c of app.mcpClients.values()) c.kill?.();
    fs.renameSync(cwd, path.join(root, 'work renamed'));
    ok((await open(session)).status === 200 && (await open(stranger)).status === 403, 'renamed project: the thread that made the take still plays it');
  } catch (e) { suite.fail(e.stack || e.message); }
  finally {
    server?.closeAllConnections(); server?.close();
    app.mcpClients.delete('toolbox-kimodo');
    await app.killAllMcpClients(); await app.flushWorkbenchLogs();
    // PowerShell writes its own cache into the profile folder while it ends, so the folder may need a moment.
    try { if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 25, retryDelay: 200 }); }
    catch (e) { console.log('NOTE the temporary folder is still in use: ' + e.message); }
    suite.done();
  }
})();
