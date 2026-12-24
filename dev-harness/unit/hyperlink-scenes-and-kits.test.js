'use strict';
// Several performers in one job, one take for each car, a performance on a finished take, and beats of a sound: real
// receipts of the engine (fixtures/hyperlink-recorded/scene-answers.json), with small files in place of the real ones.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.realpathSync.native(fs.mkdtempSync(path.join(temp, 'ruyi-rlink-scenes-')));
const [data, components, engine, project] = ['data', 'components', 'engine', 'project'].map(name => path.join(root, name));
for (const dir of [data, components, engine, project]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root, RUYI_HYPERLINK: '1' });
const config = { privacyModeV1: 'off', toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
fs.writeFileSync(path.join(components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', version: '2.2.0', run: { cwd: engine, command: process.execPath, args: ['--version'] } }));
const app = loadServerInternals(['RuyiHyperLink', 'RuyiHyperLinkModules', 'RuyiMotionEvidence', 'RuyiMotionBrief', 'resolveExternalMcpServers', 'mcpClients', 'mcpEntryFingerprint', 'mcpClientFingerprints', 'flushWorkbenchLogs']);
after(async () => { app.mcpClients.clear(); await app.flushWorkbenchLogs(); if (path.dirname(root) === fs.realpathSync.native(temp)) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });
const link = app.RuyiHyperLink, id = 'toolbox-kimodo', hash = data => crypto.createHash('sha256').update(data).digest('hex');

// Every file gets its own path as content, and every digest in the receipts follows.
let text = fs.readFileSync(path.join(__dirname, '../fixtures/hyperlink-recorded/scene-answers.json'), 'utf8');
const files = Object.values(JSON.parse(text)).flatMap(s => s.rlink.artifacts);
for (const a of files) { fs.mkdirSync(path.join(engine, 'studio', path.dirname(a.path)), { recursive: true }); fs.writeFileSync(path.join(engine, 'studio', a.path), a.path); text = text.replaceAll(a.sha256, hash(a.path)); }
const answers = JSON.parse(text);
for (const a of Object.values(answers).flatMap(s => s.rlink.artifacts)) a.bytes = Buffer.byteLength(a.path);

let reply;
const client = { id, tools: [{ name: 'kimodo_status' }], callTool: async () => structuredClone(reply) };
app.mcpClients.set(id, client); app.mcpClientFingerprints.set(id, app.mcpEntryFingerprint(app.resolveExternalMcpServers(config).find(e => e.id === id)));
const ctx = { session: { id: 's', cwd: project }, config, workingDir: project, canPoll: () => true };
const ask = (args, select) => link.inspect(args, ctx, config, select);
const deliver = (answer, to = ctx) => { reply = { ok: true, ...answer }; return link.call(client, { serverId: id, toolName: 'kimodo_status' }, { id: answer.id }, to); };
const elsewhere = name => { const cwd = path.join(root, name); fs.mkdirSync(cwd); return { ...ctx, session: { id: name, cwd }, workingDir: cwd }; };
const get = (item, download) => link.artifactBytes({ ref: item.ref, sha256: item.sha256 }, ctx, config, download);
const shelf = async () => (await ask({ action: 'library', limit: 40 })).items;

test('every new kind of job is a delivery with a verdict of its own', async () => {
  const seen = {};
  for (const [label, answer] of Object.entries(answers)) { const got = await deliver(answer); seen[label] = [got.ok, got.rlink.state, got.quality_gate]; }
  for (const [label, row] of Object.entries(seen)) assert.deepEqual(row.slice(0, 2), [true, 'done'], label);
  assert.deepEqual(['scene', 'fit', 'perform', 'listen'].map(label => seen[label][2]), ['pass', 'pass', 'pass', 'not_evaluated']);
});

test('the performers of a scene are takes of their own that know their scene', async () => {
  const [a, b] = (await shelf()).filter(x => x.operation === 'motion_scene').sort((x, y) => x.cast.index - y.cast.index);
  assert.deepEqual([a.performer, b.performer, a.cast.index, b.cast.index, a.cast.count, a.run === b.run], ['a', 'b', 1, 2, 2, true]);
  assert.equal(a.cast.ref, b.cast.ref);
  // The viewer file starts with the first performer, so only that take has it as its own.
  assert.deepEqual([a.view.sha256, b.view, b.cast.view.sha256], [a.cast.view.sha256, undefined, a.cast.view.sha256]);
  for (const item of [a, b]) {
    const master = await get(item, true);
    assert.deepEqual([master.name, hash(master.bytes)], ['Ruyi-' + item.jobId.slice(0, 8) + '-' + item.performer + '.npz', item.sha256]);
    assert.equal((await get(item.cast.view, false)).type, 'application/json');
    assert.match((await get(item.cast.glb, true)).name, /-scene\.glb$/);
    assert.ok(item.previews.length >= 1, 'a film of the scene shows everybody');
    assert.ok(item.previews.some(film => film.sourceSha256 === item.cast.sha256));
    for (const film of item.previews) { assert.ok([item.cast.sha256, item.sha256].includes(film.sourceSha256)); assert.equal((await get(film, false)).type, 'video/mp4'); }
  }
  const single = (await shelf()).filter(x => x.operation === 'motion_scene' && x.previews.some(p => p.sourceSha256 === x.sha256));
  assert.deepEqual(single.map(x => x.performer), ['b'], 'a film of one performer stays with that performer');
  const cut = (await shelf()).filter(x => x.operation === 'motion_compose');
  assert.deepEqual(cut.map(x => [x.performer, x.cast.count, x.cast.sha256 === a.cast.sha256, x.cast.view?.sha256 === a.cast.view.sha256]).sort(), [['a', 2, false, false], ['b', 2, false, false]], 'a cut of the scene is another scene');
  assert.ok(cut.every(x => x.cast.view), 'with a viewer file of its own');
  const short = link.concise({ action: 'library' }, await ask({ action: 'library' })).items.find(x => x.ref === b.ref);
  assert.deepEqual([short.performer, short.scene], ['b', { ref: b.cast.ref, performer: 2, of: 2 }]);
  assert.deepEqual((await ask({ action: 'compare', ref: a.ref, otherRef: b.ref })).candidates.map(x => x.performer), ['a', 'b']);
});

test('several performers stand on one timeline, and the choice can move without the film', async () => {
  const cast = (await shelf()).filter(x => x.operation === 'motion_scene').sort((x, y) => x.cast.index - y.cast.index), film = cast[0].previews.find(p => p.sourceSha256 === cast[0].cast.sha256);
  const people = cast.map(x => ({ ref: x.ref, atMs: 500, lane: x.performer })), first = cast[0];
  const pick = (track, layers) => ask({ track, expectedRevision: 0, run: first.run, digest: first.digest, ref: first.ref, layers }, true);
  assert.equal((await pick('all', [...people, { ref: film.ref, atMs: 500, lane: 'film' }])).ok, true);
  const line = await ask({ action: 'timeline', track: 'all' });
  assert.deepEqual(line.tracks.map(t => [t.lane, t.type, t.atMs]), [['a', 'motion.clip', 500], ['b', 'motion.clip', 500], ['film', 'video', 500]]);
  assert.equal(line.tracks[0].endMs, line.tracks[1].endMs, 'one clock for everybody');
  assert.equal((await pick('people', people)).ok, true);
  const { manifest } = await ask({ action: 'export', track: 'people' });
  assert.equal((await ask({ action: 'rebind', track: 'people', manifest })).ready, true);
});

test('every take of a fit says which car it is for and whether it fits', async () => {
  const takes = (await shelf()).filter(x => x.operation === 'motion_fit').sort((x, y) => x.candidate - y.candidate);
  assert.deepEqual(takes.map(x => [x.candidate, x.kit, x.fit.passed]), answers.fit.result.takes.map(t => [t.take, t.kit, true]));
  assert.equal((await get(takes[1], true)).name, 'Ruyi-' + takes[1].jobId.slice(0, 8) + '-2.npz');
  // Kits with measures of their own carry them in the name.
  const doors = structuredClone(answers.fit), names = ['house-door (width 0.8)', 'house-door (width 1, handleHeight 1.1)'];
  doors.result.takes.forEach((t, i) => { t.kit = names[i]; });
  const house = elsewhere('house');
  assert.deepEqual((await deliver(doors, house)).rlink.artifacts.filter(a => a.role === 'master').map(a => a.kit), names);
  assert.equal((await link.inspect({ action: 'library', query: 'house-door' }, house, config)).total, 2);
  // Twelve kits, and the last one does not fit.
  const many = structuredClone(answers.fit), [take] = many.rlink.artifacts.filter(a => a.role === 'master'), job = 'f1'.repeat(16);
  const row = n => { const file = 'jobs/' + job + '/' + String(n).padStart(2, '0') + '/motion.npz'; return { ...structuredClone(take), path: file, candidate: n, sha256: hash(file), keys: { ...take.keys, passed: n < 12, overlaps: n < 12 ? 0 : 3 } }; };
  many.id = job; many.rlink.artifacts = Array.from({ length: 12 }, (_, i) => row(i + 1)); many.files = many.rlink.artifacts.map(a => a.path);
  many.rlink.checks[0] = { name: 'fit_takes', status: 'inconclusive', reason: '11 of 12 kits passed.' };
  many.result = { schema: 'ruyi.motion.fit.v1', passed: 11, count: 12, takes: many.rlink.artifacts.map((a, i) => ({ take: i + 1, kit: 'car ' + (i + 1), path: a.path })) };
  const got = await deliver(many, elsewhere('cars'));
  assert.deepEqual([got.rlink.state, got.quality_gate, got.warnings.map(w => w.kind)], ['done', 'not_evaluated', ['fit_takes']]);
  const last = got.rlink.artifacts[11];
  assert.deepEqual([last.candidate, last.kit, last.fit.passed, last.fit.overlaps], [12, 'car 12', false, 3]);
  assert.equal(app.RuyiMotionEvidence.unprompted(got.rlink), false, 'nobody picks one of these takes by itself');
});

test('one performer of a scene or one take of a fit can go into an editor project', async () => {
  const to = elsewhere('editor');
  await deliver(answers.scene, to); await deliver(answers.fit, to);
  const masters = [answers.scene, answers.fit].map(s => s.rlink.artifacts.filter(a => a.role === 'master')[1]);
  const bring = (n, source, digest) => { const id = String(n).repeat(32).slice(0, 32), file = 'jobs/' + id + '/editor.json';
    return deliver({ id, state: 'done', files: [file], rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', operation: 'motion_editor_import', sources: [source], sourceHashes: { [source]: digest },
      editor: { project: 'show', engine: 'ue', asset: 'Ruyi_' + id, frames: 60, fps: 30, tracks: 78, revision: hash('r'), sha256: hash('a'), bytes: 200, sampledFrames: [0, 30, 59], reloaded: true },
      artifacts: [{ type: 'editor.report', role: 'metadata', bytes: 128, sha256: hash('report'), path: file }], checks: [{ name: 'artifact_integrity', status: 'passed' }, { name: 'editor_asset_reload', status: 'passed' }] } }, to); };
  for (const [i, master] of masters.entries()) {
    assert.match(master.path, /\/02\/motion\.npz$/);
    const got = await bring(i + 1, master.path, master.sha256);
    assert.deepEqual([got.ok, got.rlink.state, got.rlink.delivery], [true, 'done', 'editor_asset_reloaded'], got.error);
    const row = (await link.inspect({ action: 'library', limit: 40 }, to, config)).items.find(x => x.sha256 === master.sha256);
    assert.equal(row.editor.project, 'show', 'the import stands at exactly this take');
  }
  for (const [i, wrong] of ['/2/motion.npz', '/02/edit.json', '/02/03/motion.npz'].entries()) {
    const got = await bring(i + 3, 'jobs/' + answers.scene.id + wrong, hash('x'));
    assert.deepEqual([got.rlink.state, got.rlink.editor, got.rlink.differs], ['done', undefined, ['report']], wrong);
  }
});

for (const operation of ['motion_scene', 'motion_compose', 'motion_loop', 'motion_fit', 'motion_perform'])
  for (const name of ['limb_reach', 'body_clearance', 'effector_targets']) test(operation + ': a missed ' + name + ' is a finding, the takes stay usable', async () => {
    const answer = structuredClone(operation === 'motion_perform' ? answers.perform : operation === 'motion_fit' ? answers.fit : answers.scene);
    answer.rlink.operation = operation; answer.rlink.checks = [{ name, status: 'failed' }, { name: 'artifact_integrity', status: 'passed' }];
    if (answer.result) answer.result.passed = false;
    const got = await deliver(answer, elsewhere(operation + '-' + name));
    assert.deepEqual([got.ok, got.rlink.state, got.quality_gate, got.conflicts.map(c => c.kind)], [true, 'done', 'fail', [name]], got.error);
    assert.equal(app.RuyiMotionEvidence.unprompted(got.rlink), false);
  });

test('a draft for several cars was not measured, which is no car that does not fit', async () => {
  const value = structuredClone(answers.fit); value.rlink.checks = [{ name: 'fit_takes', status: 'not_verified' }, { name: 'artifact_integrity', status: 'passed' }];
  for (const a of value.rlink.artifacts) if (a.keys) a.keys = { schema: 'ruyi.motion.keys.v1', draft: true, passed: false };
  delete value.result;
  const got = await deliver(value, elsewhere('fit-draft')), row = got.rlink;
  assert.deepEqual([row.state, row.delivery, got.quality_gate, app.RuyiMotionEvidence.missed(row), app.RuyiMotionEvidence.unprompted(row)], ['done', 'draft_unchecked', 'not_evaluated', ['draft_unchecked'], false]);
  assert.ok(row.artifacts.filter(a => a.fit).every(a => a.fit.draft && !('passed' in a.fit)));
});

test('a check that belongs to poses is not understood on an ordinary cut, and nobody picks that cut alone', async () => {
  const answer = structuredClone(answers.perform);
  answer.rlink.operation = 'motion_compose'; answer.rlink.checks = [{ name: 'body_clearance', status: 'failed' }, { name: 'artifact_integrity', status: 'passed' }];
  const got = (await deliver(answer, elsewhere('ordinary'))).rlink;
  assert.deepEqual([got.state, got.differs, got.quality_gate, app.RuyiMotionEvidence.unprompted(got)], ['done', ['report'], 'fail', false]);
});

test('a job recorded before performers had names stays the same job', async () => {
  const to = elsewhere('older'), older = structuredClone(answers.scene);
  for (const a of older.rlink.artifacts) { delete a.performer; delete a.characters; if (a.type === 'motion.view') delete a.sourceSha256; }
  const first = (await deliver(older, to)).rlink, now = (await deliver(answers.scene, to)).rlink;
  assert.deepEqual([now.state, now.digest], ['done', first.digest]);
});

test('the guide names a tool only when the engine has it', () => {
  const more = tools => Object.keys(app.RuyiMotionBrief.planning(['motion_plan', 'motion_keyframe', ...tools]).more || {});
  assert.deepEqual(more([]), []);
  assert.deepEqual(more(['motion_scene', 'motion_fit', 'motion_perform', 'motion_listen']), ['severalPeople', 'otherCars', 'performance', 'sound']);
  const motion = app.RuyiHyperLinkModules.builtin('motion');
  for (const name of ['motion_scene', 'motion_fit', 'motion_perform', 'motion_listen']) assert.deepEqual([motion.tools.get(name).role, !!motion.tools.get(name).gpu], ['submit', false], name);
});
