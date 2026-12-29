'use strict';
// A record may hold 128 KB. A result that says more than that keeps its files and its outcome and leaves the numbers out.
// It must never leave the earlier record of the running job behind, and asking again must not read as another delivery.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.realpathSync.native(fs.mkdtempSync(path.join(temp, 'ruyi-rlink-large-')));
const [data, components, engine, project] = ['data', 'components', 'engine', 'project'].map(name => path.join(root, name));
for (const dir of [data, components, engine, project]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
const app = loadServerInternals(['RuyiHyperLink', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'invalidateToolboxCache', 'flushWorkbenchLogs']);
after(async () => { app.mcpClients.clear(); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const sha = value => crypto.createHash('sha256').update(value).digest('hex'), schema = 'ruyi.hyperlink.v1', server = 'toolbox-kimodo', limit = 131072;
const metrics = Object.fromEntries(['maxRootStepMetres', 'peakRotationDegrees', 'maxContactStepMetres', 'maxContactDriftMetres', 'maxContactPathMetres', 'maxContactNetMetres', 'maxPenetrationMetres',
  'minFootHeightMetres', 'groundMetres', 'maxRootAcceleration', 'peakAngularSpeedDegrees', 'contactPairs', 'contactChannelPairs', 'rotationJoint', 'contactPeakChannel', 'driftPeakFrame', 'driftChannel',
  'penetrationFrame', 'accelerationFrame'].map(k => [k, 0.123456789012345]));
Object.assign(metrics, { peakPair: [10, 11], rotationPeakPair: [10, 11], contactPeakPair: [10, 11], pathWindow: [10, 20], driftWindow: [10, 20],
  contactEvidence: { source: 'fk_velocity_height', status: 'estimated', supportedFrames: 40, sustainedFrames: 30, coverage: .75, longestRunFrames: 20 } });
let answer;
const entry = app.resolveExternalMcpServers(config).find(e => e.id === server);
const client = { id: server, tools: ['motion_compose', 'kimodo_status'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })), callTool: async () => structuredClone(answer) };
app.mcpClients.set(server, client); app.mcpClientFingerprints.set(server, app.mcpEntryFingerprint(entry));
const ctx = { session: { id: 'large', cwd: project }, config, workingDir: project, canPoll: () => true };
const call = (toolName, args) => app.RuyiHyperLink.call(client, { serverId: server, toolName }, { rlinkWait: 0, ...args }, ctx);
const read = args => app.RuyiHyperLink.inspect(args, ctx, config);
const file = run => { const [folder] = fs.readdirSync(path.join(data, 'hyperlink')); return path.join(data, 'hyperlink', folder, run + '.json'); };
function done(id, takes, mark = '') {
  const artifacts = Array.from({ length: takes }, (_, i) => ({ path: 'jobs/' + id + '/' + String(i % 99 + 1).padStart(2, '0') + (i < 99 ? '/motion.npz' : '/again.npz'), role: 'master', type: 'motion.clip', frames: 60, fps: 30, joints: 77,
    skeleton: 'somaskel77', candidate: i % 8 + 1, bytes: 1000 + i, sha256: sha(id + i + (i ? '' : mark)), metrics: { ...metrics, groundMetres: i / 1000 } }));
  return { ok: true, id, state: 'done', files: artifacts.map(a => a.path), rlink: { schema, profile: 'motion', operation: 'motion_compose', checks: [{ name: 'artifact_integrity', status: 'passed' }], artifacts } };
}

test('a result above the size limit replaces the running record, keeps every file and says that it is shortened', async () => {
  const id = sha('large').slice(0, 32), full = done(id, 128);
  answer = { ok: true, id, state: 'running', stage: 'queued' };
  const { run } = (await call('motion_compose', {})).rlink;
  answer = full;
  assert.ok(JSON.stringify(full.rlink).length > limit, 'the fixture is really too long');
  const reply = await call('kimodo_status', { id }), text = fs.readFileSync(file(run), 'utf8'), row = JSON.parse(text);
  assert.ok(Buffer.byteLength(text) < limit);
  assert.deepEqual([row.state, row.operation, row.artifacts.length, row.reduced > 0, row.quality_gate], ['done', 'motion_compose', 128, true, 'not_evaluated']);
  assert.equal(row.digest, sha(JSON.stringify(row.artifacts)));
  assert.deepEqual([row.artifacts[127].path, row.artifacts[127].sha256, row.artifacts[127].frames, row.artifacts[127].metrics], [full.files[127], full.rlink.artifacts[127].sha256, 60, undefined]);
  assert.deepEqual([reply.ok, reply.rlink.recorded, reply.rlink.digest, reply.rlink.reduced], [true, undefined, row.digest, row.reduced]);
  const library = await read({ action: 'library' });
  assert.equal(library.total, 128);
  const list = await read({ action: 'list' });
  assert.deepEqual([list.items[0].state, list.unreadable], ['done', undefined]);
  // Chosen by the digest of the answer, as a model does.
  const chosen = await app.RuyiHyperLink.inspect({ track: 'walk', expectedRevision: 0, run, ref: row.artifacts[3].ref, digest: reply.rlink.digest }, ctx, config, true);
  assert.equal(chosen.ok, true, JSON.stringify(chosen));
  // The same answer again is the same delivery. Another file is not.
  assert.equal((await call('kimodo_status', { id })).rlink.state, 'done');
  assert.equal(JSON.parse(fs.readFileSync(file(run), 'utf8')).state, 'done');
  answer = done(id, 128, 'changed');
  assert.equal((await call('kimodo_status', { id })).rlink.state, 'invalid');
  answer = full;
  assert.equal((await call('kimodo_status', { id })).rlink.state, 'done', 'the files are back');
});

test('a component with a declaration keeps the names of its files, and a new name is no new delivery', async () => {
  const id = 'song-1', studio = path.join(root, 'studio'), songs = 'toolbox-songs';
  fs.mkdirSync(studio);
  fs.writeFileSync(path.join(components, 'songs.json'), JSON.stringify({ schema: 1, id: 'songs', kind: 'mcp', name: 'Songs', version: '1', run: { cwd: engine, command: process.execPath, args: ['--version'] },
    hyperlink: { schema: 1, studio, files: { roots: ['jobs'], master: ['audio.speech'] }, clock: { unit: 'ms' }, tools: { song_make: { role: 'submit' }, song_status: { role: 'status' } } } }));
  app.invalidateToolboxCache();
  const report = name => ({ ok: true, id, state: 'done', rlink: { schema, profile: 'songs', checks: [{ name: 'artifact_integrity', status: 'passed' }],
    sourceHashes: Object.fromEntries(Array.from({ length: 128 }, (_, i) => ['jobs/song-0/out/' + String(i).padStart(75, 's') + '.wav', sha('source' + i)])),
    timeline: { durationMs: 80000000, precision: 'word', segments: Array.from({ length: 1024 }, (_, i) => ({ startMs: 70000000 + i * 10, endMs: 70000005 + i * 10 })) },
    artifacts: Array.from({ length: 128 }, (_, i) => ({ path: 'jobs/' + id + '/out/' + 'x'.repeat(70) + '/' + 'y'.repeat(70) + '/' + String(i).padStart(70, 'z'), role: 'master', type: 'audio.speech', name: name + '名'.repeat(70), bytes: 1000 + i, sha256: sha(id + i) })) } });
  const own = { id: songs, tools: ['song_make', 'song_status'].map(name => ({ name, inputSchema: { type: 'object', properties: {} } })), callTool: async () => structuredClone(answer) };
  app.mcpClients.set(songs, own); app.mcpClientFingerprints.set(songs, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === songs)));
  const status = () => app.RuyiHyperLink.call(own, { serverId: songs, toolName: 'song_status' }, { id }, ctx);
  answer = report('first ');
  const { rlink } = await status(), row = JSON.parse(fs.readFileSync(file(rlink.run), 'utf8'));
  assert.deepEqual([row.state, row.reduced > 0, row.artifacts.length, row.artifacts[5].name.startsWith('first 名'), row.timeline.durationMs], ['done', true, 128, true, 80000000]);
  answer = report('second ');
  const again = (await status()).rlink;
  assert.equal(again.state, 'done');
  // The record has no times to look up, so this answer carries them.
  assert.deepEqual([again.timeline.segments.length, again.timeline.segmentCount, row.timeline.segments], [1024, undefined, []]);
});

test('files with names that are too long together are cut by number, and what is left can be opened by its place', async () => {
  const id = sha('names').slice(0, 32), song = 'song-9', wide = '名'.repeat(75);
  const report = { ok: true, id: song, state: 'done', rlink: { schema, profile: 'songs', checks: [{ name: 'artifact_integrity', status: 'passed' }],
    artifacts: Array.from({ length: 128 }, (_, i) => ({ path: 'jobs/' + song + '/' + wide + '/' + wide + '/' + wide.slice(4) + String(i).padStart(3, '0'), role: i % 2 ? 'preview' : 'master', type: 'audio.speech', name: '名'.repeat(80), bytes: 1000 + i, sha256: sha(id + i) })) } };
  answer = report;
  const own = app.mcpClients.get('toolbox-songs');
  const { rlink } = await app.RuyiHyperLink.call(own, { serverId: 'toolbox-songs', toolName: 'song_status' }, { id: song }, ctx), row = JSON.parse(fs.readFileSync(file(rlink.run), 'utf8'));
  assert.deepEqual([row.state, row.reduced, row.artifacts.length, rlink.recorded], ['done', 4, 128, undefined]);
  assert.ok(row.artifacts.every((a, i) => a.ref === 'rlink:' + rlink.run + ':' + i), 'every file keeps its place');
  const kept = row.artifacts.filter(a => a.path);
  assert.ok(kept.length > 40 && kept.length < 128 && row.artifacts.filter((a, i) => !(i % 2)).slice(0, 40).every(a => a.path), 'main files first: ' + kept.length);
  const again = () => app.RuyiHyperLink.call(own, { serverId: 'toolbox-songs', toolName: 'song_status' }, { id: song }, ctx);
  assert.equal((await again()).rlink.state, 'done');
  assert.ok(row.artifacts.filter(a => a.cut).every(a => !a.path && a.sha256 && a.bytes), 'a cut file cannot be opened, and it is still known');
  // Another file under one of the cut entries is another delivery.
  const last = row.artifacts.findLastIndex(a => a.cut);
  answer = structuredClone(report); answer.rlink.artifacts[last].sha256 = sha('changed');
  assert.equal((await again()).rlink.state, 'invalid');
  answer = report;
  assert.equal((await again()).rlink.state, 'done');
});

test('one more file in front does not turn a shortened delivery into another one', async () => {
  const song = 'song-10', wide = '名'.repeat(75), own = app.mcpClients.get('toolbox-songs');
  const report = count => ({ ok: true, id: song, state: 'done', rlink: { schema, profile: 'songs', checks: [{ name: 'artifact_integrity', status: 'passed' }],
    artifacts: Array.from({ length: count }, (_, i) => ({ path: 'jobs/' + song + '/' + wide + '/' + wide + '/' + wide.slice(4) + String(i).padStart(3, '0'), role: 'master', type: 'audio.speech', name: '名'.repeat(80), bytes: 1000 + i, sha256: sha(song + i) })) } });
  const status = () => app.RuyiHyperLink.call(own, { serverId: 'toolbox-songs', toolName: 'song_status' }, { id: song }, ctx);
  answer = report(126);
  const { rlink } = await status();
  assert.equal(rlink.reduced, 4);
  answer.rlink.artifacts.unshift({ path: 'jobs/' + song + '/cover.wav', role: 'preview', type: 'audio.speech', bytes: 7, sha256: sha('cover') });
  assert.equal((await status()).rlink.state, 'done');
});

test('the places in the answer about a shortened record are those of the record', async () => {
  const id = sha('places').slice(0, 32), first = done(id, 126);
  answer = first;
  const before = (await call('kimodo_status', { id })).rlink; assert.ok(before.reduced);
  const extra = 'jobs/' + id + '/cover.png', next = structuredClone(first);
  next.files.unshift(extra); next.rlink.artifacts.unshift({ path: extra, role: 'preview', type: 'image', bytes: 7, sha256: sha('cover') });
  const turned = structuredClone(first); turned.files.reverse(); turned.rlink.artifacts.reverse();
  for (const value of [next, turned]) {
    answer = value; const now = (await call('kimodo_status', { id })).rlink;
    assert.deepEqual(now.artifacts.map(a => [a.ref, a.path, a.sha256]), before.artifacts.map(a => [a.ref, a.path, a.sha256]));
    assert.ok(now.artifacts[5].metrics, 'with everything that was measured');
  }
});

test('a result within the limit is stored as before', async () => {
  const id = sha('small').slice(0, 32);
  answer = done(id, 40);
  const { rlink } = await call('kimodo_status', { id }), row = JSON.parse(fs.readFileSync(file(rlink.run), 'utf8'));
  assert.deepEqual([row.state, 'reduced' in row, row.artifacts[0].metrics.peakPair], ['done', false, [10, 11]]);
});

test('a half-way result that was recorded as a work of its own is taken off the shelf when it is asked for again', async () => {
  const id = sha('half').slice(0, 32);
  answer = done(id, 1);
  const { run } = (await call('motion_compose', {})).rlink, kept = JSON.parse(fs.readFileSync(file(run)));
  assert.equal(kept.dragIntermediate, undefined);
  await app.RuyiHyperLink.call(client, { serverId: server, toolName: 'kimodo_status' }, { id, rlinkWait: 0 }, { ...ctx, dragIntermediate: true });
  const now = JSON.parse(fs.readFileSync(file(run)));
  assert.equal(now.dragIntermediate, true);
  assert.deepEqual(now.artifacts, kept.artifacts, 'its files stay recorded');
  await call('kimodo_status', { id });
  assert.equal(JSON.parse(fs.readFileSync(file(run))).dragIntermediate, true, 'an ordinary question does not bring it back');
});
