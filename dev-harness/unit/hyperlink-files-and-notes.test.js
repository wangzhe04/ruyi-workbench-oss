'use strict';
// Two things a reference has to do beside naming a result: give back the file, also after it was renamed, and exist for
// jobs that a command-line engine (Claude Code, Kimi Code) started.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');
const voice = require('../lib/fake-voice-component');
const { wav, hash } = voice;

const temp = path.resolve(os.tmpdir()), root = fs.realpathSync.native(fs.mkdtempSync(path.join(temp, 'ruyi-rlink-files-')));
const [data, components, engine, studio, project] = ['data', 'components', 'engine', 'voice', 'project'].map(name => path.join(root, name));
for (const dir of [data, components, engine, studio, project]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
voice.register(components, studio);
const app = loadServerInternals(['RuyiHyperLink', 'HyperLinkFiles', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'asrHyperlinkReceipt', 'flushWorkbenchLogs']);
const link = app.RuyiHyperLink, schema = 'ruyi.hyperlink.v1';
after(async () => { await app.flushWorkbenchLogs(); if (path.dirname(root).toLowerCase() === fs.realpathSync.native(temp).toLowerCase()) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });
const context = name => { const cwd = path.join(project, name); fs.mkdirSync(cwd); return { session: { id: name, cwd }, config, workingDir: cwd, canPoll: () => true }; };
const put = (file, bytes) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes); return file; };

test('a registered sound is found again under another name, and never after a change', async () => {
  const ctx = context('sound'), bytes = wav(900), file = put(path.join(ctx.workingDir, 'takes', 'line.wav'), bytes);
  const { rlink } = await link.asset(file, ctx, config), ref = rlink.artifacts[0].ref, ask = () => link.inspect({ action: 'file', ref }, ctx, config);
  assert.deepEqual((({ ok, path: p, mime, kind, sha256, name }) => [ok, p, mime, kind, sha256, name])(await ask()), [true, file, 'audio/wav', 'audio', hash(bytes), 'line.wav']);
  const moved = path.join(ctx.workingDir, 'final', 'opening line.wav');
  fs.mkdirSync(path.dirname(moved)); fs.renameSync(file, moved);
  assert.equal((await ask()).path, moved, 'the digest finds it, no name was ever stored');
  const stored = fs.readdirSync(path.join(data, 'hyperlink')).flatMap(d => fs.readdirSync(path.join(data, 'hyperlink', d)).map(f => fs.readFileSync(path.join(data, 'hyperlink', d, f), 'utf8'))).join();
  assert.ok(!/line\.wav|takes|final/.test(stored));
  const shelf = await link.inspect({ action: 'library', profile: 'asset' }, ctx, config);
  assert.deepEqual(shelf.items.map(row => [row.ref, row.kind, row.durationMs]), [[ref, 'audio', 900]], 'registered files stand on a shelf of their own');
  const heard = await link.artifactBytes({ ref, sha256: rlink.artifacts[0].sha256 }, ctx, config, false);
  assert.deepEqual([heard.type, hash(heard.bytes)], ['audio/wav', hash(bytes)]);
  fs.writeFileSync(moved, wav(900, 300));
  assert.equal((await ask()).code, 'rlink.file_missing');
  assert.equal(await link.artifactBytes({ ref, sha256: rlink.artifacts[0].sha256 }, ctx, config, false), null);
  const elsewhere = context('elsewhere');
  assert.equal((await link.inspect({ action: 'file', ref }, elsewhere, config)).code, 'rlink.not_found', 'another project has no such reference');
});

test('a transcript leads to the sound it belongs to', async () => {
  const ctx = context('speech'), bytes = wav(700, 250), file = put(path.join(ctx.workingDir, 'interview.wav'), bytes), text = 'hello';
  const source = { type: 'audio', role: 'source', bytes: bytes.length, sha256: hash(bytes) }, made = { type: 'transcript', role: 'master', bytes: 5, sha256: hash(text) };
  const receipt = app.asrHyperlinkReceipt({ schema, profile: 'asr', sources: [source], artifacts: [made], timeline: { unit: 'ms', precision: 'chunk', durationMs: 700, segments: [{ startMs: 0, endMs: 700, startByte: 0, endByte: 5 }] } }, bytes, text);
  const stub = path.join(components, 'asr-shim.json');
  fs.writeFileSync(stub, JSON.stringify({ schema: 1, id: 'asr-shim', kind: 'service', name: 'ASR', version: '1', run: { cwd: engine, command: process.execPath, args: [] },
    service: { port: 18777, portEnv: 'PORT', health: '/health', component: 'asr-shim' }, provides: [{ type: 'asr', model: 'm' }] }));
  await new Promise(r => setTimeout(r, 2100));   // the registry is read again after two seconds
  const kept = await link.capture(receipt, ctx, config, file);
  assert.ok(kept.run, JSON.stringify(kept));
  const found = await link.inspect({ action: 'file', ref: kept.artifacts[0].ref }, ctx, config);
  assert.deepEqual([found.path, found.kind, found.sha256], [file, 'audio', source.sha256]);
  assert.equal((await link.artifactBytes({ ref: kept.artifacts[0].ref, sha256: source.sha256 }, ctx, config, false)).type, 'audio/wav');
  assert.equal(await link.artifactBytes({ ref: kept.artifacts[0].ref, sha256: made.sha256 }, ctx, config, false), null, 'nobody gets other bytes than the digest names');
  assert.equal((await link.inspect({ action: 'list', profile: 'asr' }, ctx, config)).items[0].main.kind, 'text');
  const webm = Buffer.from('WebM recording'), sound = { ...source, bytes: webm.length, sha256: hash(webm) };
  const recording = put(path.join(ctx.workingDir, 'interview.webm'), webm);
  const wire = app.asrHyperlinkReceipt({ schema, profile: 'asr', sources: [sound], artifacts: [made], timeline: receipt.timeline }, webm, text);
  const ref = (await link.capture(wire, ctx, config, recording)).artifacts[0].ref;
  const preview = await link.artifactBytes({ ref, sha256: sound.sha256 }, ctx, config, false);
  assert.equal(preview.type, 'audio/webm');
  assert.equal((await link.inspect({ action: 'file', ref }, ctx, config)).mime, preview.type);
  assert.equal(app.HyperLinkFiles.mimeOf('movie.webm'), 'video/webm');
  fs.rmSync(stub);
});

test('generated media enter the ledger and the timeline', async () => {
  const ctx = context('generated'), file = put(path.join(ctx.workingDir, 'intro.mp3'), Buffer.from('not really music'));
  const rlink = await link.generated(file, ctx, config);
  assert.deepEqual([rlink.profile, rlink.state, rlink.artifacts[0].kind, rlink.artifacts[0].role], ['generated', 'done', 'audio', 'master']);
  const row = (await link.inspect({ action: 'list', profile: 'generated' }, ctx, config)).items[0];
  assert.deepEqual([row.operation, row.main.kind, row.main.sha256], ['media_generate', 'audio', hash('not really music')]);
  const media = await link.inspect({ action: 'media' }, ctx, config);
  assert.equal(media.items[0].ref, rlink.artifacts[0].ref);
  assert.equal((await link.inspect({ track: 'music', expectedRevision: 0, run: rlink.run, digest: rlink.digest, ref: rlink.artifacts[0].ref, layers: [{ ref: rlink.artifacts[0].ref, atMs: 0, outMs: 4000 }] }, ctx, config, true)).ok, true);
  assert.equal(await link.generated(file, ctx, { ...config, privacyModeV1: 'strict' }), undefined, 'nothing is recorded in privacy mode');
});

const job = 'ab'.repeat(16), clip = 'jobs/' + job + '/01/motion.npz', bytes = Buffer.from('a short walk');
const answer = { id: job, state: 'done', files: [clip], rlink: { schema, profile: 'motion', operation: 'kimodo_generate', checks: [{ name: 'artifact_integrity', status: 'passed' }],
  artifacts: [{ path: clip, role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, bytes: bytes.length, sha256: hash(bytes) }] } };
const jobs = async ctx => (await link.inspect({ action: 'list' }, ctx, config)).items.map(r => [r.jobId, r.state, r.operation]);

test('the viewer file and the GLB of a take come with the take, also from a later job, and never with another one', async () => {
  const ctx = context('viewer'), id = 'toolbox-kimodo', entry = app.resolveExternalMcpServers(config).find(e => e.id === id);
  let reply;
  const client = { id, tools: [{ name: 'kimodo_status' }], callTool: async () => reply };
  app.mcpClients.set(id, client); app.mcpClientFingerprints.set(id, app.mcpEntryFingerprint(entry));
  const make = (file, bytes, more) => { put(path.join(engine, 'studio', file), bytes); return { path: file, bytes: bytes.length, sha256: hash(bytes), ...more }; };
  const deliver = async (jobId, operation, artifacts, more = {}) => { reply = { ok: true, id: jobId, state: 'done', files: artifacts.map(a => a.path),
    rlink: { schema, profile: 'motion', operation, checks: [{ name: 'artifact_integrity', status: 'passed' }], artifacts, ...more } };
    return (await link.call(client, { serverId: id, toolName: 'kimodo_status' }, { id: jobId }, ctx)).rlink; };
  const a = '1a'.repeat(16), b = '2b'.repeat(16), take = n => make('jobs/' + a + '/0' + n + '/motion.npz', Buffer.from('take ' + n), { role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, candidate: n });
  const one = take(1), two = take(2), view = Buffer.from('{"schema":"ruyi.motion.view.v1"}');
  await deliver(a, 'kimodo_generate', [one, two, make('jobs/' + a + '/01/view.json', view, { role: 'view', type: 'motion.view', frames: 60, fps: 30, joints: 77, candidate: 1, sourceSha256: one.sha256 })]);
  const rows = async () => Object.fromEntries((await link.inspect({ action: 'library' }, ctx, config)).items.map(r => [r.candidate, r]));
  let shelf = await rows();
  assert.deepEqual([shelf[1].view.sha256, shelf[1].view.frames, shelf[2].view, shelf[1].glb], [hash(view), 60, undefined, undefined]);
  // Later: a viewer file and a GLB for the second take, each from a job of its own.
  const later = Buffer.from('{"schema":"ruyi.motion.view.v1","of":2}'), glb = Buffer.from('glTF bytes'), from = { sources: [two.path], sourceHashes: { [two.path]: two.sha256 } };
  await deliver(b, 'kimodo_review', [make('jobs/' + b + '/view.json', later, { role: 'view', type: 'motion.view', frames: 60, fps: 30, sourceSha256: two.sha256 })], from);
  await deliver('3c'.repeat(16), 'kimodo_convert', [make('jobs/' + '3c'.repeat(16) + '/motion.glb', glb, { role: 'export', type: 'glb', frames: 60, fps: 30, sourceSha256: two.sha256 })], from);
  shelf = await rows();
  assert.deepEqual([shelf[1].view.sha256, shelf[2].view.sha256, shelf[2].glb.sha256], [hash(view), hash(later), hash(glb)]);
  const get = (item, download) => link.artifactBytes({ ref: item.ref, sha256: item.sha256 }, ctx, config, download);
  for (const item of [shelf[1].view, shelf[2].view]) assert.equal((await get(item, false)).type, 'application/json');
  assert.equal(await get(shelf[1].view, true), null, 'the download gives takes and models only');
  assert.deepEqual([(await get(shelf[2].glb, true)).name, hash((await get(shelf[2].glb, true)).bytes)], ['Ruyi-3c3c3c3c-clip.glb', hash(glb)]);
  // A viewer file that names bytes nobody delivered here is a file without a take.
  const lost = await deliver('4d'.repeat(16), 'kimodo_review', [make('jobs/' + '4d'.repeat(16) + '/view.json', Buffer.from('{}'), { role: 'view', type: 'motion.view', sourceSha256: hash('elsewhere') })], from);
  assert.equal(await get(lost.artifacts[0], false), null);
});

test('a job recorded before viewer files named their take stays the same job, also after a repair', async () => {
  const ctx = context('older'), id = 'toolbox-kimodo', entry = app.resolveExternalMcpServers(config).find(e => e.id === id), jobId = '5e'.repeat(16);
  let reply;
  const client = { id, tools: [{ name: 'kimodo_status' }], callTool: async () => reply };
  app.mcpClients.set(id, client); app.mcpClientFingerprints.set(id, app.mcpEntryFingerprint(entry));
  const ask = async () => (await link.call(client, { serverId: id, toolName: 'kimodo_status' }, { id: jobId }, ctx)).rlink;
  const master = { path: 'jobs/' + jobId + '/01/motion.npz', role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77, bytes: 4, sha256: hash('m') };
  const view = { path: 'jobs/' + jobId + '/01/view.json', role: 'view', type: 'motion.view', bytes: 2, sha256: hash('v'), sourceSha256: hash('m') };
  const done = (...artifacts) => ({ ok: true, id: jobId, state: 'done', files: artifacts.map(a => a.path), rlink: { schema, profile: 'motion', operation: 'kimodo_generate',
    checks: [{ name: 'artifact_integrity', status: 'passed' }], artifacts } });
  const { sourceSha256, ...older } = view;
  reply = done(master, older);
  const first = await ask();
  reply = done(master, view);
  const now = await ask();
  // The record learns which take the viewer file belongs to. Its digest stays, because a choice of the user names it.
  const known = [first.artifacts[0], { ...first.artifacts[1], sourceSha256: hash('m') }];
  assert.deepEqual([now.state, now.digest, now.artifacts], ['done', first.digest, known]);
  reply = { ok: true, id: jobId, state: 'failed', code: 'motion.artifact_changed' };
  assert.equal((await ask()).state, 'invalid');
  reply = done(master, view);
  const back = await ask();
  assert.deepEqual([back.state, back.digest, back.artifacts], ['done', first.digest, known]);
  reply = done(master, { ...view, sha256: hash('other') });
  assert.equal((await ask()).state, 'invalid', 'other bytes are still another delivery');
});

test('a job that a command-line engine asks for through the workbench is remembered, and its answer is not touched', async () => {
  const ctx = context('cli'), id = 'toolbox-kimodo', entry = app.resolveExternalMcpServers(config).find(e => e.id === id);
  let reply = { ok: true, id: job, state: 'running', stage: 'queued' }, calls = 0;
  const client = { id, tools: [{ name: 'kimodo_generate' }, { name: 'kimodo_status' }], callTool: async () => { calls++; return reply; } };
  app.mcpClients.set(id, client); app.mcpClientFingerprints.set(id, app.mcpEntryFingerprint(entry));
  const call = (toolName, args) => link.call(client, { serverId: id, toolName }, args, { ...ctx, restricted: true });
  const first = await call('kimodo_generate', { segments: [], rlinkWait: 60 });
  assert.equal(first, reply, 'the very same answer');
  assert.equal(calls, 1, 'nobody waits for it');
  assert.deepEqual(await jobs(ctx), [[job, 'running', 'kimodo_generate']]);
  reply = { ok: true, ...answer };
  assert.equal(await call('kimodo_status', { id: job }), reply);
  assert.deepEqual(await jobs(ctx), [[job, 'done', 'kimodo_generate']]);
  assert.equal((await link.inspect({ action: 'library' }, ctx, config)).items[0].sha256, hash(bytes));
  reply = { ok: false, error: 'no such job' };
  assert.equal(await call('kimodo_status', { id: 'cd'.repeat(16) }), reply);
  assert.equal((await jobs(ctx)).length, 1);
});

test('a command-line engine that waited for its turn at the component gets its answer too', async () => {
  const ctx = context('turns'), id = 'toolbox-kimodo', entry = app.resolveExternalMcpServers(config).find(e => e.id === id);
  let release;
  const client = { id, tools: [{ name: 'motion_analyze' }], callTool: (name, args) => args.first ? new Promise(resolve => { release = () => resolve({ ok: true, id: job, state: 'running' }); }) :
    Promise.resolve({ ok: true, id: 'ef'.repeat(16), state: 'running' }) };
  app.mcpClients.set(id, client); app.mcpClientFingerprints.set(id, app.mcpEntryFingerprint(entry));
  const call = args => link.call(client, { serverId: id, toolName: 'motion_analyze' }, args, { ...ctx, restricted: true });
  const one = call({ first: true });
  while (!release) await new Promise(r => setTimeout(r, 5));
  const two = call({});
  await new Promise(r => setTimeout(r, 30));
  release();
  assert.deepEqual([(await one).id, (await two).id], [job, 'ef'.repeat(16)]);
});

test('when the command-line engine runs the component itself, only what the studio confirms counts', async () => {
  const ctx = context('own'), say = (tool, input, value, cfg = config) => link.overheard(['mcp__toolbox-kimodo__' + tool], input, [{ type: 'text', text: JSON.stringify(value) }], { session: ctx.session, workingDir: ctx.workingDir, config: cfg });
  await say('kimodo_status', { id: job }, answer);
  assert.deepEqual(await jobs(ctx), [], 'an answer about files that are not in the studio');
  put(path.join(engine, 'studio', 'jobs', job, 'status.json'), JSON.stringify(answer));
  const forged = structuredClone(answer); forged.rlink.artifacts[0].sha256 = hash('something else');
  await say('kimodo_status', { id: job }, forged);
  assert.deepEqual(await jobs(ctx), []);
  await say('kimodo_status', { id: job }, answer, { ...config, privacyModeV1: 'strict' });
  await say('kimodo_status', { id: 'cd'.repeat(16) }, answer);
  await link.overheard(['Bash', 'mcp__other__kimodo_status'], { id: job }, JSON.stringify(answer), { session: ctx.session, workingDir: ctx.workingDir, config });
  assert.deepEqual(await jobs(ctx), []);
  await say('kimodo_generate', {}, { id: job, state: 'running', stage: 'exporting' });
  assert.deepEqual(await jobs(ctx), [[job, 'done', 'kimodo_generate']].map(([a, , b]) => [a, 'done', b]), 'a running job is noted, and the studio already says that it is done');
  await say('kimodo_status', { id: job }, answer);
  assert.equal((await link.inspect({ action: 'library' }, ctx, config)).total, 1);
});

test('the same holds for a component that only has a declaration', async () => {
  const ctx = context('own-voice'), sound = wav(500), file = 'jobs/line-7/a.wav';
  const done = { ok: true, id: 'line-7', state: 'done', rlink: { schema, profile: voice.id, operation: 'voice_generate', checks: [{ name: 'artifact_integrity', status: 'passed' }],
    artifacts: [{ path: file, role: 'master', type: 'audio.speech', bytes: sound.length, sha256: hash(sound), durationMs: 500 }] } };
  const say = () => link.overheard(['mcp__toolbox-my-voice__voice_status'], { id: 'line-7' }, JSON.stringify(done), { session: ctx.session, workingDir: ctx.workingDir, config });
  await say();
  assert.deepEqual(await jobs(ctx), []);
  put(path.join(studio, file), sound);
  await say();
  assert.deepEqual(await jobs(ctx), [['line-7', 'done', 'voice_generate']]);
});
