'use strict';
// The notes that the workbench keeps about the user and the project: their files, their list, and what lies beside them (which project
// a folder belongs to, how often a note was used, links between notes, the card that waits for a word of the user).
// Real functions of the program on an invented data folder. A restart is a second copy of the program on the same folder.
// Held elsewhere: change between "all projects" and "this project", deleting, sizes (memory-scope-fixes, memory-w1-fixes, workbench-memory.e2e, memory-batch-proposal.e2e).
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 记忆-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, '数据')));
// 06d. Moved names are changed here only.
const NAMES = ['paths', 'flushWorkbenchLogs', 'saveMemory', 'readMemoryItem', 'deleteMemory', 'migrateMemory', 'loadMemoryRegistry', 'memoryExplicitRetrievalText', 'projectKeyForCwd', 'memoryProjectDir', 'listMemoryProjectGroups',
  'memoryUsageFile', 'touchMemoryUsage', 'readMemoryUsageState', 'memoryRelationsFile', 'readMemoryRelations', 'writeMemoryRelations', 'proposeMemoryRelation', 'memoryProposalStateFile', 'readMemoryProposalState', 'writeMemoryProposalState'];
function start(options) {
  const copy = require('../lib/server-internals').loadServerInternals(NAMES, { withEval: true, ...options });
  for (const name of ['detectClaudePath']) copy.__eval(name + " = () => ''"); return copy;     // asking this computer for its CLI takes seconds
}
let api = start(); const copies = [api], restart = options => { copies.push(api = start(options)); };
fs.mkdirSync(api.paths.logs, { recursive: true }); fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7 }));

// ---- the disk: `disk(what, file)` hears of every step on a file before it happens and can hold it back or make it fail. The clock: `clock()` when it is set.
const STEPS = ['open', 'readFile', 'rename', 'unlink', 'stat'], real = Object.fromEntries(STEPS.map(name => [name, fsp[name]])), now = Date.now; let disk = null, clock = null;
for (const name of STEPS) fsp[name] = async (...args) => { const other = disk && await disk(name, String(name === 'rename' ? args[1] : args[0])); return other || real[name](...args); };
Date.now = () => clock ? clock() : now();
const fails = code => { throw Object.assign(Error(code), { code }); }, fullFor = file => { disk = (what, name) => { if (what === 'rename' && name === file) fails('ENOSPC'); }; }, heldFor = file => { disk = (what, name) => { if (name === file && what !== 'stat') fails('EBUSY'); }; };
const LATER = 3600000, pause = ms => new Promise(resolve => setTimeout(resolve, ms));
runner.beforeEach(() => { disk = clock = null; fs.rmSync(api.paths.memory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
runner.after(async () => { disk = clock = null; for (const copy of copies) await copy.flushWorkbenchLogs({ allowFailure: true }); Object.assign(fsp, real); Date.now = now; fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const test = (name, body) => runner.test(name, { timeout: 120000 }, body);     // only so that a broken program fails here instead of hanging

const HERE = path.join(root, '项目 甲'), THERE = path.join(root, '项目 乙'), TIMES = ['createdAt', 'updatedAt'];
const read = file => fs.readFileSync(file, 'utf8'), put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
const fileOf = (id, project) => path.join(project ? api.memoryProjectDir(project) : path.join(api.paths.memory, 'global'), id + '.md'), rests = file => fs.readdirSync(path.dirname(file)).filter(name => name.endsWith('.tmp'));
const save = async (id, more = {}, project = '') => { const answer = await api.saveMemory({ id, scope: project ? 'project' : 'global', name: 'Name ' + id, description: 'Kurz ' + id, body: 'Text ' + id, ...more }, project || HERE); assert.equal(answer.ok, true, JSON.stringify(answer)); return answer.memory; };
const open = async (id, project = '') => { const answer = await api.readMemoryItem(id, project ? 'project' : 'global', project || HERE); return answer.ok ? answer.memory : null; };
const list = async () => (await api.loadMemoryRegistry(HERE)).map(row => row.id);
const byHand = (id, day, more = '', project = '') => put(fileOf(id, project), `---\nname: ${id}\ncreatedAt: ${day}T00:00:00.000Z\n${more}---\n\nText ${id}\n`);

test('a note is a readable text file with exactly the words of the user, also when they speak about the inside of encrypted files, and a restart changes nothing', async () => {
  const body = '提交前先跑测试 😀\n\n```json\n{"workData":3,"ciphertext":"only an example"}\n```\n\n  eingerückt';
  const saved = await save('eins', { name: '提交\n规范', type: 'convention', body: '\n' + body + '\n\n', core: true, importance: 'important', reviewAfter: '2030-02-01', expiresAt: '2031-01-01', sourceSessionId: 'sess_a' });
  const lines = ['---', 'name: 提交 规范', 'description: Kurz eins', 'type: convention', ...TIMES.map(key => key + ': ' + saved[key]), 'core: true', 'importance: important', 'coreSummary: Kurz eins', 'reviewAfter: 2030-02-01T00:00:00.000Z', 'expiresAt: 2031-01-01T00:00:00.000Z', 'sourceSessionId: sess_a', '---', '', body, ''];
  assert.equal(read(fileOf('eins')), lines.join('\n')); restart(); const { file, confirmation, ...shown } = await open('eins');
  assert.deepEqual(shown, { id: 'eins', scope: 'global', name: '提交 规范', description: 'Kurz eins', type: 'convention', body: body + '\n', createdAt: saved.createdAt, updatedAt: saved.updatedAt, core: true, coreSummary: 'Kurz eins', importance: 'important',
    reviewAfter: '2030-02-01T00:00:00.000Z', expiresAt: '2031-01-01T00:00:00.000Z', sourceSessionId: 'sess_a', sourceRunId: '' });
  await save('eins', { body: body + ' neu' }); assert.equal((await open('eins')).body, body + ' neu\n', 'and it can still be edited'); assert.deepEqual(await list(), ['eins']);
});

test('an edit keeps what it does not name: the first day, the place in the core, the dates; on a full disk the old text stays and the answer is an error', async () => {
  const file = byHand('alt', '2020-01-01', 'core: true\nimportance: important\nexpiresAt: 2031-01-01\ncoreSummary: Eigene Worte\n'), kept = memory => [memory.createdAt, memory.core, memory.importance, memory.expiresAt, memory.coreSummary];
  const all = ['2020-01-01T00:00:00.000Z', true, 'important', '2031-01-01T00:00:00.000Z', 'Eigene Worte'];
  assert.deepEqual(kept(await save('alt', { body: 'Neuer Text' })), all); const edited = await open('alt'); assert.deepEqual(kept(edited), all); assert.equal(edited.body, 'Neuer Text\n');
  const before = read(file); fullFor(file); await assert.rejects(save('alt', { body: 'passt nicht mehr' }), { code: 'ENOSPC' }); assert.equal(read(file), before); assert.deepEqual(rests(file), []);
  fullFor(fileOf('neu')); await assert.rejects(save('neu'), { code: 'ENOSPC' }); disk = null; assert.deepEqual(await list(), ['alt']);
  await save('alt', { body: 'passt' }); assert.equal((await open('alt')).body, 'passt\n');
});

test('of two edits at the same moment the later one stays, also when the disk is slow for the first; many new notes at once are all there', async () => {
  await save('eins'); const file = fileOf('eins'); let release, reached; const slow = new Promise(resolve => { release = resolve; }), there = new Promise(resolve => { reached = resolve; }); let first = true;
  disk = async (what, name) => { if (first && what === 'rename' && name === file) { first = false; reached(); await slow; } };
  const one = save('eins', { body: 'erste Fassung' }); await there; let done = false; const two = save('eins', { body: 'zweite Fassung' }).then(() => { done = true; });
  // Other notes do not wait for this one. They are saved after the second edit began, one after the other: an edit that did not wait has had three times the time it needs, however slow the computer is.
  const others = ['x1', 'x2', 'x3']; for (const id of others) await save(id); const early = done; release(); await Promise.all([one, two]); disk = null;
  assert.equal(early, false, 'the second edit did not wait for the first'); assert.equal((await open('eins')).body, 'zweite Fassung\n');
  const many = Array.from({ length: 30 }, (_, i) => 'n' + i); await Promise.all(many.map(id => save(id))); assert.deepEqual((await list()).sort(), ['eins', ...others, ...many].sort()); for (const id of many) assert.equal((await open(id)).body, 'Text ' + id + '\n');
});

test('the list has the newest first and of one day by name, the notes for all projects and those of this one; what cannot be read costs only itself and is back when it is free', async () => {
  byHand('b', '2024-05-05', 'name: Anfang\n'); byHand('a', '2024-05-05', 'name: Zuletzt\n'); byHand('neu', '2025-01-01', '', HERE); byHand('alt', '2023-01-01', '', HERE); byHand('fremd', '2025-02-02', '', THERE); put(fileOf('ohne Kopf'.replace(' ', '_')), 'nur Text\n');
  const all = ['neu', 'b', 'a', 'alt', 'ohne_Kopf']; assert.deepEqual(await list(), all);
  fs.mkdirSync(fileOf('ordner')); byHand('a b', '2026-01-01'); put(path.join(api.paths.memory, 'global', 'liste.txt'), 'x'); put(fileOf('riesig'), '---\nname: riesig\n---\n' + 'x'.repeat(261 * 1024)); put(fileOf('kaputt'), Buffer.from([0x2d, 0x2d, 0x2d, 0xff, 0x00, 0xfe]));
  assert.deepEqual((await list()).filter(id => id !== 'kaputt'), all); fs.rmSync(fileOf('kaputt'));
  for (const [id, project] of [['a', ''], ['neu', HERE]]) { heldFor(fileOf(id, project)); restart(); assert.deepEqual(await list(), all.filter(other => other !== id), id + ' is held by another program'); disk = null; assert.deepEqual(await list(), all); }
});

test('a list that is asked for again reads no unchanged note again, but what another program did is seen at once, also when size and time of the file are the same', async () => {
  for (const id of ['eins', 'zwei', 'drei']) byHand(id, '2024-01-01'); clock = () => now() + LATER; const file = fileOf('zwei'), names = async () => Object.fromEntries((await api.loadMemoryRegistry(HERE)).map(row => [row.id, row.name]));
  let reads = []; const count = (what, name) => { if (name.endsWith('.md') && (what === 'open' || what === 'readFile')) reads.push(path.basename(name)); };
  disk = count; const all = await names(); assert.deepEqual(all, { eins: 'eins', zwei: 'zwei', drei: 'drei' }); assert.equal(reads.length, 3); reads = []; assert.deepEqual(await names(), all); assert.deepEqual(reads, [], 'read again without need');
  // Another program writes other words of the same length and gives the file its old time back.
  const whole = new Date(Math.floor(fs.statSync(file).mtimeMs / 1000) * 1000); fs.utimesSync(file, whole, whole); await names(); const old = fs.statSync(file), text = read(file).replace('name: zwei', 'name: ZWEI'), until = now() + 20000;
  do { await pause(5); fs.writeFileSync(file, text); fs.utimesSync(file, whole, whole); assert.ok(now() < until); } while (fs.statSync(file).ctimeMs === old.ctimeMs);
  const same = fs.statSync(file); assert.deepEqual([same.size, same.mtimeMs], [old.size, old.mtimeMs]); reads = []; assert.deepEqual(await names(), { ...all, zwei: 'ZWEI' }); assert.deepEqual(reads, ['zwei.md']);
  fs.rmSync(fileOf('drei')); byHand('vier', '2024-01-01'); assert.deepEqual(await names(), { eins: 'eins', zwei: 'ZWEI', vier: 'vier' });
});

test('an edit in the same moment as the one before is seen, also on a disk with a coarse clock or with a clock that is ahead', async () => {
  for (const ahead of [0, 86400000]) {
    const file = byHand('eins', '2024-01-01'), stat = fs.statSync(file), stamp = Math.max(stat.mtimeMs, stat.ctimeMs) + ahead; Object.defineProperties(stat, { mtimeMs: { value: stamp }, ctimeMs: { value: stamp } });
    disk = (what, name) => what === 'stat' && name === file ? stat : null; clock = () => Math.floor(stamp) - ahead + 10;           // the disk says the same about the file before and after
    const name = async () => (await api.loadMemoryRegistry(HERE)).find(row => row.id === 'eins').name; assert.equal(await name(), 'eins'); fs.writeFileSync(file, read(file).replace('name: eins', 'name: EINS')); assert.equal(await name(), 'EINS', ahead + ' ms ahead');
  }
});

test('the search by meaning gets the heading of a note and never its text, for every note, also when there are more notes than the program remembers', async () => {
  restart({ transform: source => { const less = source.replace(/const MEMORY_HEAD_CACHE_MAX = \d+;/, 'const MEMORY_HEAD_CACHE_MAX = 2;'); assert.notEqual(less, source); return less; } });
  for (const id of ['n1', 'n2', 'n3', 'n4']) await save(id, { core: true, coreSummary: 'Kern ' + id }); put(fileOf('nackt'), '---\nname: Nackt\n---\n\nGEHEIMER Text\n'); clock = () => now() + LATER;
  for (let round = 0; round < 2; round++) {
    const rows = await api.loadMemoryRegistry(HERE), said = Object.fromEntries(rows.map(row => [row.id, [api.memoryExplicitRetrievalText(row), api.memoryExplicitRetrievalText(row, 'description')]])); assert.equal(rows.length, 5);
    for (const id of ['n1', 'n2', 'n3', 'n4']) assert.deepEqual(said[id], [`${id} Name ${id} Kurz ${id} Kern ${id} reference`, 'Kurz ' + id]);
    assert.deepEqual(said.nackt, ['nackt Nackt reference', '']); assert.equal(rows.find(row => row.id === 'nackt').description, 'GEHEIMER Text', 'the list of the user shows the first line');
  }
  restart();
});

test('a note that is taken along to another project is whole there before it goes here, and its use is taken along; on a full disk it stays where it is', async () => {
  await save('mit', { body: 'nimm mich mit 😀' }, HERE); await save('bleibt', {}, HERE); for (const id of ['mit', 'bleibt']) await api.touchMemoryUsage([{ id, scope: 'project' }], HERE);
  const from = api.projectKeyForCwd(HERE), to = api.projectKeyForCwd(THERE), here = fileOf('mit', HERE), there = fileOf('mit', THERE), text = read(here), whole = text.replace('\n---\n', `\nmovedFrom: project:${from}:mit\n---\n`), used = async () => (await api.readMemoryUsageState()).entries;
  fullFor(there); await assert.rejects(api.migrateMemory('mit', from, THERE), { code: 'ENOSPC' }); disk = null; assert.equal(read(here), text); assert.equal(fs.existsSync(there), false); assert.deepEqual(rests(there), []); assert.deepEqual(Object.keys(await used()).sort(), [`project:${from}:bleibt`, `project:${from}:mit`]);
  let when = null; disk = (what, name) => { if (what === 'unlink' && name === here) when = fs.existsSync(there) && read(there); }; const count = (await used())[`project:${from}:mit`];
  assert.deepEqual(await api.migrateMemory('mit', from, THERE), { ok: true, id: 'mit', scope: 'project' }); assert.equal(when, whole, 'here it goes only when it is whole there, and it says where it was'); assert.equal(fs.existsSync(here), false); assert.equal(read(there), whole);
  assert.deepEqual(await used(), { [`project:${from}:bleibt`]: (await used())[`project:${from}:bleibt`], [`project:${to}:mit`]: count }); assert.equal(await open('mit', HERE), null); assert.equal((await open('mit', THERE)).body, 'nimm mich mit 😀\n');
  const missing = await api.migrateMemory('mit', from, path.join(root, '项目 丙')); assert.equal(missing.ok, false, 'it is no longer here'); assert.ok(missing.error);
});

test('the notes of a project that was moved or renamed are still found: its folder says where it was, how it was called and since when, and a damaged or missing slip does not cost a note', async () => {
  await save('eins', {}, HERE); const slip = path.join(api.memoryProjectDir(HERE), 'meta.json'), first = JSON.parse(read(slip)), since = { path: HERE, label: '项目 甲', createdAt: '2020-01-01T00:00:00.000Z' };
  assert.equal(read(slip), JSON.stringify({ ...since, createdAt: first.createdAt }, null, 2)); assert.ok(Math.abs(now() - Date.parse(first.createdAt)) < 600000);
  put(slip, JSON.stringify(since)); await save('zwei', {}, HERE); assert.equal(read(slip), JSON.stringify(since, null, 2), 'the first day stays');
  fs.mkdirSync(path.join(api.paths.memory, 'project', '0'.repeat(16)), { recursive: true }); const here = api.projectKeyForCwd(HERE), there = api.projectKeyForCwd(THERE), elsewhere = async () => (await api.listMemoryProjectGroups(there)).map(({ items, ...group }) => ({ ...group, ids: items.map(row => row.id).sort() })), group = { projectKey: here, path: HERE, label: '项目 甲', count: 2, ids: ['eins', 'zwei'] };
  await save('drei', {}, THERE); restart(); assert.deepEqual(await elsewhere(), [group]);
  put(slip, '{"path":"C:/half'); assert.deepEqual(await elsewhere(), [{ ...group, path: '', label: here }]); await save('zwei', { body: 'neu' }, HERE); assert.deepEqual(await elsewhere(), [group], 'written again');
  fullFor(slip); await save('vier', {}, HERE); disk = null; assert.equal((await open('vier', HERE)).body, 'Text vier\n', 'the note is saved without the slip'); assert.equal(JSON.parse(read(slip)).label, '项目 甲');
});

test('every use of a note counts once an hour, also many at the same moment; a damaged or full disk costs counts and never a note, and a deleted note takes its count along', async () => {
  const ids = Array.from({ length: 20 }, (_, i) => 'n' + i), key = id => 'global:' + id, used = async () => (await api.readMemoryUsageState()).entries, times = async id => (await used())[key(id)]?.useCount, use = id => api.touchMemoryUsage([{ id, scope: 'global' }], HERE); await Promise.all(ids.map(id => save(id)));
  await Promise.all(ids.map(use)); await use('n0'); assert.deepEqual(Object.entries(await used()).map(([name, row]) => [name, row.useCount]).sort(), ids.map(id => [key(id), 1]).sort()); const file = api.memoryUsageFile(), stored = JSON.parse(read(file)), { lastUsedAt } = stored.entries[key('n0')];
  assert.equal(read(file), JSON.stringify(stored, null, 2)); assert.deepEqual([Object.keys(stored), stored.entries[key('n0')]], [['schema', 'updatedAt', 'entries'], { useCount: 1, lastUsedAt, lastImplicitUseAt: '' }]);
  clock = () => now() + LATER + 60000; restart(); await use('n0'); assert.deepEqual([await times('n0'), await times('n1')], [2, 1]); const before = read(file); fullFor(file); await use('n1'); disk = null; assert.equal(read(file), before); await use('n1'); assert.equal(await times('n1'), 2);
  await api.deleteMemory('n1', 'global', HERE); assert.deepEqual([await times('n1'), await times('n2')], [undefined, 1]);
  for (const damaged of ['{"schema":1,"entries":{"global:n0"', '[]', '{"schema":1,"entries":[1]}']) { put(file, damaged); assert.deepEqual(await used(), {}, damaged); assert.equal((await list()).length, 19); await use('n2'); assert.equal(await times('n2'), 1, damaged); }
});

test('links between notes are readable and stay after a restart, on a full disk as they were; a row that is no link and a damaged file cost no note', async () => {
  for (const id of ['a', 'b', 'c']) await save(id); const file = api.memoryRelationsFile('global', HERE), links = async () => (await api.readMemoryRelations('global', HERE)).map(row => row.from + '>' + row.to), link = (from, to) => api.proposeMemoryRelation({ type: 'supports', from, to, scope: 'global', note: '因为 😀' }, HERE);
  const { relation } = await link('a', 'b'); assert.equal(read(file), JSON.stringify([relation], null, 2)); assert.equal(relation.note, '因为 😀'); restart(); assert.deepEqual(await api.readMemoryRelations('global', HERE), [relation]);
  const before = read(file); fullFor(file); await assert.rejects(link('b', 'c'), { code: 'ENOSPC' }); disk = null; assert.equal(read(file), before); assert.equal((await link('b', 'c')).ok, true); assert.deepEqual(await links(), ['a>b', 'b>c']);
  await api.writeMemoryRelations('global', HERE, [{ ...relation, id: '../bad' }, { ...relation, type: 'unknown' }, null, { ...relation, to: '' }, relation]); assert.deepEqual(await links(), ['a>b']);
  for (const damaged of ['{broken', '{}']) { put(file, damaged); assert.deepEqual(await links(), []); assert.deepEqual((await list()).sort(), ['a', 'b', 'c']); }
});

test('the card that waits for a word of the user is there after a restart and stays when the disk is full; a damaged one is none and stands in nobody\'s way', async () => {
  const card = { id: 'p1', status: 'pending', proposal: { name: '名', body: '正文 😀' } }, state = { schema: 1, lastEvaluatedTurn: 2, lastShownTurn: 1, current: card, history: [{ id: 'h1', status: 'saved' }] }, file = api.memoryProposalStateFile('sess_a'), none = { schema: 1, history: [] };
  await api.writeMemoryProposalState('sess_a', state); assert.equal(read(file), JSON.stringify(state, null, 2)); restart(); assert.deepEqual(await api.readMemoryProposalState('sess_a'), state); assert.deepEqual(await api.readMemoryProposalState('sess_b'), none);
  fullFor(file); await assert.rejects(api.writeMemoryProposalState('sess_a', { ...state, current: null }), { code: 'ENOSPC' }); disk = null; assert.deepEqual(await api.readMemoryProposalState('sess_a'), state);
  put(file, '{broken'); assert.deepEqual(await api.readMemoryProposalState('sess_a'), none); await api.writeMemoryProposalState('sess_a', state); assert.deepEqual(await api.readMemoryProposalState('sess_a'), state);
  fs.mkdirSync(api.memoryProposalStateFile('sess_folder')); assert.deepEqual(await api.readMemoryProposalState('sess_folder'), none);
});
