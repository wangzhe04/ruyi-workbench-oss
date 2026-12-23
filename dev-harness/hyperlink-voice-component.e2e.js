'use strict';
// A component that no file of the workbench names takes the whole way through HyperLink on its declaration alone:
// submit and wait, lose the answer and resume, survive a restart, queue, stop, history, compare, choose, and stand on a
// timeline beside a motion clip. The component is a real process (lib/fake-voice-component.js) with its own studio. It
// counts in milliseconds and knows no frames, so this is the proof that the core is general.
require('./lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const { loadServerInternals } = require('./lib/server-internals');
const { releaseEnvironment } = require('./lib/release-checks');
const { createRunner } = require('./lib/harness');
const voice = require('./lib/fake-voice-component');
const suite = createRunner('HYPERLINK VOICE COMPONENT'), { ok } = suite;
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-voice-'));
const [data, cwd, components, engine, studio] = ['data', 'work', 'components', 'engine', 'voice-studio'].map(name => path.join(root, name));
for (const dir of [data, cwd, components, engine, studio]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'profile'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ privacyModeV1: 'off', toolbox: { autoDiscover: true }, desktopMcp: { enabled: false, autodetect: false },
  autoImportMcpServers: false, autoImportClaudeCodeMcp: false, externalMcpServers: [], stewardEnabledV1: false, schedulerEnabledV1: false, defaultWorkspace: cwd, permissionMode: 'acceptEdits' }));
fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0',
  run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
voice.register(components, studio);
const load = () => loadServerInternals(['RuyiHyperLink', 'RUNTIME', 'handleApi', 'createSession', 'readConfig', 'invokeAdaptiveMcpTool', 'collectBridgedTools', 'bridgedToolTier', 'killAllMcpClients',
  'invalidateToolboxCache', 'resolveExternalMcpServers', 'mcpClients', 'mcpClientFingerprints', 'mcpEntryFingerprint', 'flushWorkbenchLogs', 'ToolboxHooks', 'getMcpClient']);
const calls = name => (fs.readFileSync(path.join(studio, 'calls.log'), 'utf8').match(new RegExp('^' + name + ' ', 'gm')) || []).length;
const release = id => fs.rmSync(path.join(studio, 'held', id));
const json = v => JSON.stringify(v).slice(0, 500);

(async () => {
  let app = load(), server;
  try {
    const session = await app.createSession({ title: 'voice', cwd }), config = await app.readConfig();
    session.mcpServers = [voice.server, 'toolbox-kimodo'];
    const ctx = { session, sessionId: session.id, config, workingDir: cwd };
    const tool = (name, args, extra) => app.invokeAdaptiveMcpTool('exec', 'toolbox_my_voice__' + name, args, { ...ctx, ...extra });
    const ask = (args, select) => app.RuyiHyperLink.inspect(args, ctx, config, select);

    // ---- what the workbench knows from the declaration ----
    const own = async () => (await ask({ action: 'modules' })).modules.find(m => m.id === voice.id);
    let module = await own();
    ok(module.source === 'declared' && module.available && module.panel === null && module.halves.join() === 'tasks,files' && module.timeline &&
      module.clock.unit === 'ms' && module.statusTool === 'voice_status' && module.cancelTool === 'voice_cancel' && !module.errors.length, 'the declaration is one row of the module table: ' + json(module));
    ok(json(module.roles) === json([{ role: 'master', type: 'audio.speech', kind: 'audio' }, { role: 'preview', type: 'image', kind: 'image' }]) &&
      module.tools.every(t => !t.offered), 'its files have general kinds, and no tool is offered before the component runs');
    const bridged = await app.collectBridgedTools(config), shown = bridged.tools.find(t => t.function.name === 'toolbox_my_voice__voice_generate').function;
    ok(shown.parameters.properties.rlinkWait && /Resume pending IDs via voice_status/.test(shown.description), 'a model sees the wait argument and the right status tool');
    ok(!bridged.tools.find(t => t.function.name === 'toolbox_my_voice__voice_voices').function.parameters.properties.rlinkWait, 'a tool without a role stays a plain tool');
    module = await own();
    ok(module.tools.length === 3 && module.tools.every(t => t.offered), 'the running component offers the declared tools');
    const route = { serverId: voice.server, toolbox: voice.id };
    ok(['voice_generate', 'voice_status', 'voice_cancel'].every(toolName => app.bridgedToolTier({ ...route, toolName }, config) === 'exec'), 'a declaration gives no tool an easier permission');

    // ---- submit and wait inside the call ----
    const first = await tool('voice_generate', { text: 'Watch the door. Now run!', takes: 2 });
    ok(first.ok && first.state === 'done' && first.rlink.profile === voice.id && first.rlink.operation === 'voice_generate' && first.rlink.artifacts.length === 2, 'one call submits, waits and delivers: ' + json(first));
    ok(first.rlink.artifacts.every(a => a.kind === 'audio' && a.path.startsWith('jobs/' + first.id + '/') && a.durationMs > 1000) && first.rlink.timeline.unit === 'ms' && first.rlink.timeline.segments.length === 2,
      'the receipt carries sound files and the time of every sentence');
    ok(first.quality_gate === 'pass' && first.execution_state === 'done' && first.files === undefined, 'a passed check of the component counts, and the answer does not list the files twice');
    ok(!('rlinkWait' in JSON.parse(fs.readFileSync(path.join(studio, 'calls.log'), 'utf8').split('\n')[0].slice('voice_generate '.length))), 'the wait argument stays with the host');
    const quiet = await tool('voice_generate', { text: 'Psst.', quiet: true });
    ok(quiet.ok && quiet.quality_gate === 'fail' && quiet.conflicts[0].kind === 'loudness' && /Raise the gain/.test(quiet.conflicts[0].reason), 'a failed check is a finding with its reason, the file stays usable');

    // ---- a line in front ----
    const queued = await tool('voice_generate', { text: 'Third in the line.', ahead: 2 });
    ok(queued.pending && queued.rlink.state === 'running' && queued.rlink.stage === 'queued' && json(queued.rlink.queue) === json({ lane: 'gpu', ahead: 2 }) && queued.rlink.reason === 'queued',
      'queued is unfinished work with a place in the line, not an unknown state: ' + json(queued));
    ok(json(queued.rlink.resume) === json({ tool: 'voice_status', id: queued.id, rlinkWait: 120 }), 'it names its own status tool');
    ok((await ask({ action: 'list', profile: voice.id })).items.find(r => r.jobId === queued.id).queue.ahead === 2, 'the history shows the place in the line');

    // ---- the answer gets lost, then the workbench restarts ----
    const stop = new AbortController();
    const lost = tool('voice_generate', { text: 'Nobody hears that I started.', silent: true, hold: true }, { signal: stop.signal });
    for (let i = 0; calls('voice_generate') < 4 && i < 200; i++) await new Promise(r => setTimeout(r, 25));
    stop.abort();
    const cut = await lost;
    ok(cut.code === 'rlink.interrupted' && cut.pending && cut.rlink.resume.tool === 'voice_status' && cut.id === cut.rlink.jobId, 'the job id is known although the component never answered: ' + json(cut));
    ok(app.mcpClients.get(voice.server) && !app.mcpClients.get(voice.server).dead, 'the component keeps running');
    const waiting = await tool('voice_status', { id: cut.id });
    ok(waiting.pending && waiting.rlink.stage === 'speaking' && waiting.rlink.progress === 0.5, 'the job is found and tells how far it is');
    await app.killAllMcpClients();
    await app.flushWorkbenchLogs();
    app = load();
    ok((await ask({ action: 'list', profile: voice.id })).items.find(r => r.jobId === cut.id)?.state === 'running', 'the history survives a restart');
    release(cut.id);
    const back = await tool('voice_status', { id: cut.id, rlinkWait: 30 });
    ok(back.ok && back.state === 'done' && back.rlink.run === cut.rlink.run && calls('voice_generate') === 4, 'the resumed job is the same one, nothing was submitted again');

    // ---- stop, fail, refuse ----
    const held = await tool('voice_generate', { text: 'Stop me.', hold: true, rlinkWait: 0 });
    ok(held.pending && (await tool('voice_cancel', { id: held.id })).rlink.state === 'cancelled', 'a held job can be stopped');
    const failed = await tool('voice_generate', { text: 'This one breaks.', fail: true });
    ok(failed.ok === false && failed.rlink.state === 'failed', 'a failed job is a failure: ' + json(failed));
    const why = (await ask({ action: 'list', profile: voice.id })).items.find(r => r.jobId === failed.id).reason;
    ok(why === 'The voice model could not speak this line.', 'the history keeps why it failed: ' + why);
    const before = (await ask({ action: 'list', profile: voice.id })).total;
    const refused = await tool('voice_generate', { text: 'No.', refuse: true });
    const rows = await ask({ action: 'list', profile: voice.id });
    ok(refused.code === 'voice.refused' && /Nothing was submitted/.test(refused.hint) && rows.total === before + 1 && rows.items[0].state === 'not_submitted', 'a refused request leaves no job behind');

    // ---- history, compare, files ----
    const shelf = await ask({ action: 'library', profile: voice.id });
    ok(shelf.total === 4 && shelf.items.every(a => a.kind === 'audio' && a.digest && a.durationMs), 'finished takes stand on the shelf: ' + json(shelf.items[0]));
    const [a, b] = first.rlink.artifacts;
    const pair = await ask({ action: 'compare', ref: a.ref, otherRef: b.ref });
    ok(pair.ok && pair.candidates.map(c => c.ref).join() === [a.ref, b.ref].join() && pair.candidates[0].timeline.segments.length === 2, 'two takes can be compared');
    ok((await ask({ action: 'compare', run: first.rlink.run, other: back.rlink.run })).candidates.length === 2, 'and so can two jobs');
    ok((await ask({ action: 'library' })).total === 0, 'the motion library does not mix in voices');
    const alone = await app.RuyiHyperLink.inspect({ action: 'library' }, { ...ctx, session: { ...session, mcpServers: [voice.server] } }, config);
    ok(alone.total === 4 && alone.items.every(x => x.profile === voice.id), 'where only the voice component is in use, the library shows its work');
    const usable = await ask({ action: 'file', ref: a.ref });
    ok(usable.ok && usable.mime === 'audio/wav' && usable.kind === 'audio' && voice.hash(fs.readFileSync(usable.path)) === a.sha256, 'a reference gives back a file that can be played or delivered');

    // ---- choose, and a timeline with a motion clip ----
    const npz = Buffer.from('a walk of three seconds'), clipJob = 'c3'.repeat(16), clipPath = 'jobs/' + clipJob + '/01/motion.npz';
    fs.mkdirSync(path.join(engine, 'studio', path.dirname(clipPath)), { recursive: true });
    fs.writeFileSync(path.join(engine, 'studio', clipPath), npz);
    const status = { ok: true, id: clipJob, state: 'done', files: [clipPath], rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', operation: 'kimodo_generate', checks: [{ name: 'artifact_integrity', status: 'passed' }],
      artifacts: [{ path: clipPath, role: 'master', type: 'motion.clip', frames: 90, fps: 30, joints: 77, candidate: 1, bytes: npz.length, sha256: voice.hash(npz) }] } };
    const entry = app.resolveExternalMcpServers(config).find(s => s.id === 'toolbox-kimodo');
    const body = { id: entry.id, tools: [{ name: 'kimodo_status' }], callTool: async () => status };
    app.mcpClients.set(entry.id, body); app.mcpClientFingerprints.set(entry.id, app.mcpEntryFingerprint(entry));
    const clip = (await app.RuyiHyperLink.call(body, { serverId: entry.id, toolName: 'kimodo_status' }, { id: clipJob }, { ...ctx, canPoll: () => true })).rlink;
    const chosen = await ask({ track: 'scene-one', expectedRevision: 0, run: clip.run, digest: clip.digest, ref: clip.artifacts[0].ref, layers: [{ ref: clip.artifacts[0].ref, atMs: 0, lane: 'body' }, { ref: a.ref, atMs: 400, lane: 'voice' }] }, true);
    ok(chosen.ok && chosen.revision === 1, 'a voice and a motion clip share one timeline: ' + json(chosen));
    const view = await ask({ action: 'timeline', track: 'scene-one' });
    const line = view.tracks.find(t => t.lane === 'voice');
    ok(line.cues.length === 2 && line.precision === 'segment' && line.cues[0].startMs === 400 && line.path === path.join(fs.realpathSync.native(studio), ...a.path.split('/')), 'the timeline knows every sentence and where the sound lies: ' + json(line));
    const point = { motionIndex: 0, sourceFrame: 45, cueLayer: 1, cueIndex: 1, edge: 'start', move: 'cue' };
    const aligned = await ask({ action: 'align', track: 'scene-one', anchor: point });
    ok(aligned.ok && aligned.precision === 'segment' && aligned.cueMs === aligned.frameMs, 'the second sentence can start on frame 45: ' + json(aligned));
    ok((await ask({ track: 'scene-one', expectedRevision: 1, run: clip.run, digest: clip.digest, ref: clip.artifacts[0].ref, preserveLayers: true, anchor: point }, true)).ok, 'and that sync point is saved');
    ok((await ask({ action: 'suggest', track: 'scene-one', suggestion: { cueLayer: 1, pauseMs: 100 } })).items.some(i => i.event === 'voice_start'), 'pauses and starts of the voice become markers');
    ok((await ask({ track: 'lines', expectedRevision: 0, run: first.rlink.run, digest: first.rlink.digest, ref: b.ref }, true)).ok, 'a voice can be the choice of a track by itself');
    const graph = await ask({ action: 'graph', ref: a.ref });
    ok(graph.edges.some(e => e.kind === 'placed') && graph.nodes.some(n => n.profile === voice.id), 'the dependency graph shows where the line is used');
    const exported = (await ask({ action: 'export', track: 'scene-one' })).manifest;
    ok(exported?.assets.some(x => x.profile === voice.id && x.durationMs === a.durationMs) && (await ask({ action: 'rebind', manifest: exported, track: 'scene-one' })).ready, 'the choice can move to another project');

    // ---- one file per sentence: a piece of the whole recording ----
    const words = 'Watch the door. Now run! Too late.', parts = await tool('voice_generate', { text: words, lines: true });
    const [whole, , second] = parts.rlink.artifacts, times = parts.rlink.timeline.segments;
    ok(second.name === 'Now run!' && second.startMs === times[1].startMs && second.durationMs === times[1].endMs - times[1].startMs, 'a piece has a title and its place in the recording: ' + json(second));
    const put = await ask({ track: 'one-line', expectedRevision: 0, run: parts.rlink.run, digest: parts.rlink.digest, ref: second.ref,
      layers: [{ ref: clip.artifacts[0].ref, atMs: 0, lane: 'body' }, { ref: second.ref, atMs: 1000, lane: 'voice' }] }, true);
    ok(put.ok, 'a piece can be placed: ' + json(put));
    const piece = (await ask({ action: 'timeline', track: 'one-line' })).tracks.find(t => t.lane === 'voice');
    ok(put.ok && piece.name === 'Now run!' && piece.cues.length === 1 && piece.cues[0].index === 1 && piece.cues[0].startMs === 1000 && piece.cues[0].endMs === 1000 + second.durationMs,
      'on the timeline it carries only its own sentence, counted from its own start: ' + json(piece));
    ok((await ask({ action: 'align', track: 'one-line', anchor: { ...point, cueIndex: 1 } })).ok && (await ask({ action: 'align', track: 'one-line', anchor: { ...point, cueIndex: 0 } })).code === 'rlink.timing' &&
      (await ask({ action: 'align', track: 'one-line', anchor: { ...point, cueIndex: 2 } })).code === 'rlink.timing', 'only its own sentence can be put on a frame');
    const moved = (await ask({ action: 'export', track: 'one-line' })).manifest, bound = await ask({ action: 'rebind', manifest: moved, track: 'one-line' });
    ok(bound.ready && bound.items.some(i => i.ref === second.ref), 'a piece is found again in another project: ' + json(bound));
    ok((await ask({ action: 'list', profile: voice.id })).items.find(r => r.jobId === parts.id).main.ref === whole.ref, 'the history shows the whole recording, not a piece');
    const long = await tool('voice_generate', { text: 'Go. '.repeat(30), lines: true }), stored = await ask({ action: 'observe', run: long.rlink.run });
    ok(long.rlink.artifacts.length === 31 && long.rlink.artifacts[0].sha256 && !long.rlink.artifacts[20].sha256 && long.rlink.artifacts[20].ref && !long.rlink.timeline.segments.length && long.rlink.timeline.segmentCount === 30 &&
      (await ask({ action: 'file', ref: long.rlink.artifacts[20].ref })).ok, 'the answer about a long recording stays short, and every piece can still be used: ' + JSON.stringify(long).length + ' characters');
    ok(stored.ok && stored.segments.length === 30 && (await ask({ action: 'observe', run: long.rlink.run, startMs: 0, endMs: 1000 })).segments.length < 5, 'the receipt keeps every time, and a window of it can be read');

    // ---- the page: listening and downloading ----
    app.RUNTIME.token = crypto.randomBytes(18).toString('hex');
    server = http.createServer((req, res) => app.handleApi(req, res, req.url).catch(() => { res.writeHead(500); res.end(); }));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const post = (what, body) => fetch('http://127.0.0.1:' + server.address().port + '/api/hyperlink/' + what, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wcw-token': app.RUNTIME.token }, body: JSON.stringify({ sessionId: session.id, ...body }) });
    const heard = await post('preview', { ref: a.ref, sha256: a.sha256 });
    ok(heard.ok && heard.headers.get('content-type') === 'audio/wav' && voice.hash(Buffer.from(await heard.arrayBuffer())) === a.sha256, 'the page can play it');
    const saved = await post('master', { ref: a.ref, sha256: a.sha256 });
    ok(saved.ok && /filename="my-voice-[0-9a-f]{8}-0\.wav"/.test(saved.headers.get('content-disposition')), 'and download it under a name: ' + saved.headers.get('content-disposition'));
    ok((await (await post('project', { action: 'modules' })).json()).modules.some(m => m.id === voice.id), 'the page gets the module table');

    // ---- changed files ----
    const file = path.join(studio, a.path), kept = fs.readFileSync(file);
    fs.writeFileSync(file, Buffer.concat([kept.subarray(0, -1), Buffer.from([kept.at(-1) ^ 1])]));
    ok((await ask({ action: 'file', ref: a.ref })).code === 'rlink.file_missing' && (await post('preview', { ref: a.ref, sha256: a.sha256 })).status === 409, 'a changed file is not handed out');
    const spoiled = await tool('voice_status', { id: first.id });
    ok(spoiled.ok === false && spoiled.rlink.state === 'invalid' && /voice_status/.test(spoiled.error), 'the component reports the change and the receipt ends: ' + json(spoiled));
    fs.writeFileSync(file, kept);
    await new Promise(r => setTimeout(r, 20));
    ok((await tool('voice_status', { id: first.id })).state === 'done' && (await ask({ action: 'file', ref: a.ref })).ok, 'with the original file back the same reference counts again');

    // ---- access ----
    const narrow = { ...ctx, session: { ...session, mcpServers: ['toolbox-kimodo'] } };
    ok((await app.RuyiHyperLink.inspect({ action: 'list', profile: voice.id }, narrow, config)).total === 0 &&
      !(await app.RuyiHyperLink.inspect({ action: 'modules' }, narrow, config)).modules.find(m => m.id === voice.id).available, 'a thread without this component sees none of its work');

    // ---- a declaration with mistakes ----
    voice.register(components, studio, { hyperlink: voice.declaration('studio', { tools: { voice_generate: { role: 'start' }, voice_status: { role: 'status' } }, clock: { unit: 'beats' } }) });
    app.invalidateToolboxCache();
    module = await own();
    ok(!module.available && !module.tools.length && ['studio', 'tools.voice_generate.role', 'clock'].every(field => module.errors.some(e => e.field === field)), 'every wrong field is named: ' + json(module.errors));
    ok(app.ToolboxHooks.statusView(config).components.find(c => c.id === voice.id).hyperlink.ok === false, 'the settings page gets the same errors');
    const plain = await tool('voice_generate', { text: 'Just a tool now.' });
    ok(plain.ok && plain.state === 'queued' && plain.rlink === undefined, 'the component still works as a plain MCP: ' + json(plain));
  } catch (e) { suite.fail(e.stack || e.message); }
  finally {
    server?.closeAllConnections(); server?.close();
    app.mcpClients.delete('toolbox-kimodo');
    await app.killAllMcpClients();
    await app.flushWorkbenchLogs();
    if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
    suite.done();
  }
})();
