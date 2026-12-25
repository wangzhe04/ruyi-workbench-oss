'use strict';
// Two rules that meet in the notes. 3.3: a note in the form of the withdrawn encryption cannot be read, but it is there, it stops only
// itself, and not one byte of it changes. 3.4: a note belongs to a project, and a project can have several folders. Here both at once: such
// a note in a second folder, switched off in a thread, beside a waiting card, on either side of a move, a merge and a separation, and what
// happens when the converter has opened it. Real functions, real folders; the sealed files are made by lib/sealed-data-maker.
// Each rule alone: one-sealed-file.test.js, memory-projects.test.js.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), { Readable } = require('node:stream');
const maker = require('../lib/sealed-data-maker');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-sealed-projects-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'RUNTIME', 'handleApi', 'flushWorkbenchLogs', 'readWorkbenchAudit', 'saveMemory', 'readMemoryItem', 'deleteMemory', 'migrateMemory', 'loadMemoryRegistry', 'projectKeyForCwd',
  'proposeMemoryRelation', 'confirmMemoryRelation', 'deleteMemoryRelation', 'readMemoryRelations', 'analyzeMemoryMaintenance', 'buildMemoryConflictMap', 'eligibleMemoryEntries', 'commitToolMemoryProposal', 'applyMemoryRelationProposal', 'createSession',
  'mutateSession', 'loadSession', 'describeMemoryFolder', 'changeMemoryFolder', 'touchMemoryUsage', 'readMemoryUsageState'], { withEval: true });
for (const name of ['detectClaudePath', 'detectKimiPath']) api.__eval(name + " = () => ''");
const restart = () => api.__eval('MemoryFolders.forgetMemoryFolders(); MEMORY_HEAD_CACHE.clear()');
fs.mkdirSync(api.paths.logs, { recursive: true }); fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7, defaultWorkspace: path.join(root, 'default') })); api.RUNTIME.token = 't';
api.__eval('MemoryFolderHooks.host.lookMs = 60000');
let round = 0, at = '', same = [];
runner.beforeEach(() => { fs.rmSync(api.paths.memory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); at = path.join(root, 'r' + (++round)); fs.mkdirSync(at); same = []; restart(); });
runner.after(async () => { await api.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const test = (name, body) => runner.test(name, { timeout: 120000 }, async () => { await body(); for (const check of same) check(); });

const refused = error => /^work_data/.test(String(error?.code)), folder = name => { const made = path.join(at, name); fs.mkdirSync(made, { recursive: true }); return made; };
const key = cwd => api.projectKeyForCwd(cwd), group = cwd => path.join(api.paths.memory, 'project', key(cwd)), file = (cwd, name) => path.join(group(cwd), name), there = (cwd, name) => fs.existsSync(file(cwd, name));
const save = async (cwd, id, body = 'Text ' + id) => { const answer = await api.saveMemory({ id, scope: 'project', name: 'Name ' + id, description: 'Kurz ' + id, body }, cwd); assert.equal(answer.ok, true, JSON.stringify(answer)); };
const list = async cwd => (await api.loadMemoryRegistry(cwd)).filter(row => row.scope === 'project').map(row => row.id).sort(), body = async (cwd, id) => (await api.readMemoryItem(id, 'project', cwd)).memory.body.trim();
const yes = async (cwd, action, more = {}) => { const answer = await api.changeMemoryFolder(cwd, { action, ...more }); assert.equal(answer.ok, true, JSON.stringify(answer)); return answer; };
const link = async (cwd, from, to) => { const made = await api.proposeMemoryRelation({ type: 'supersedes', from, to, scope: 'project' }, cwd); assert.equal(made.ok, true, JSON.stringify(made)); await api.confirmMemoryRelation(made.relation.id, cwd); };
const replaced = async cwd => [...(await api.buildMemoryConflictMap(cwd)).supersededBy.keys()].sort(), linksIn = cwd => (there(cwd, '_relations.json') ? JSON.parse(fs.readFileSync(file(cwd, '_relations.json'), 'utf8')) : []), orphans = async cwd => (await api.analyzeMemoryMaintenance(cwd, 'project')).orphanedRelations.map(row => row.missing);
// Puts one file into the sealed form. It must not change by one byte until open() turns it into plain data again, as the converter does.
function seal(cwd, name) {
  const target = file(cwd, name), plain = fs.readFileSync(target, 'utf8'), note = name.endsWith('.md'), record = note ? 'memory:' + name.slice(0, -3) : name === 'meta.json' ? 'memory-meta' : 'memory-relations';
  fs.writeFileSync(target, (note ? maker.chunked : maker.whole)(plain, { purpose: 'memory', scopeId: 'project:' + key(cwd), recordId: record }));
  const bytes = fs.readFileSync(target), check = () => assert.ok(there(cwd, name) && fs.readFileSync(target).equals(bytes), name + ' lies where it was, not one byte changed'); same.push(check); restart();
  return { open() { check(); same.splice(same.indexOf(check), 1); fs.writeFileSync(target, plain); restart(); } };
}
async function post(session, more) {   // the thread's choice, as the page sends it
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ sessionId: session.id, ...more }))]), { method: 'POST', url: '/api/session/memories', headers: { host: '127.0.0.1:' + api.RUNTIME.port, 'x-wcw-token': 't' }, socket: { remoteAddress: '127.0.0.1' } });
  let answer; await api.handleApi(req, { writeHead() {}, end(text) { answer = JSON.parse(text); } }, '/api/session/memories'); assert.equal(answer.ok, true, JSON.stringify(answer)); return answer;
}
const off = answer => answer.memoryExclusions.map(row => row.id), fixed = answer => answer.memories.map(row => row.id), used = async (session, cwd) => api.eligibleMemoryEntries(await api.loadSession(session.id), await api.loadMemoryRegistry(cwd), cwd, {}).map(row => row.id).sort();

test('in a second folder of the project: the others are used, what a thread switched off or chose is kept, and the page counts it', async () => {
  const main = folder('haupt'), side = folder('neben'); for (const id of ['a', 'b', 'zu']) await save(main, id); await yes(side, 'join', { project: key(main) }); const box = seal(main, 'zu.md'), session = await api.createSession({ title: 't', cwd: side });
  assert.deepEqual([await list(main), await list(side)], [['a', 'b'], ['a', 'b']]); await save(side, 'neu');
  const row = { id: 'zu', scope: 'project', projectKey: key(side) }; assert.deepEqual(off(await post(session, { useDefault: true, memoryExclusions: [row, { id: 'a', scope: 'project', projectKey: key(main) }, { id: 'nirgends', scope: 'project' }] })), ['zu', 'a']);
  assert.deepEqual(await used(session, side), ['b', 'neu']); box.open(); assert.deepEqual(await used(session, side), ['b', 'neu'], 'switched off stays off when it can be read again'); const again = seal(main, 'zu.md');
  assert.deepEqual(fixed(await post(session, { memories: [row, { id: 'b', scope: 'project' }] })), ['zu', 'b']); assert.deepEqual(await used(session, side), ['b']); again.open(); assert.deepEqual(await used(session, side), ['b', 'zu']);
  seal(main, 'zu.md'); const shown = (await api.describeMemoryFolder(side)).project; assert.deepEqual([shown.count, shown.unread], [3, 1]); await assert.rejects(api.saveMemory({ id: 'zu', scope: 'project', name: 'x', body: 'darüber' }, side), refused);
});

test('putting together, the unreadable note is ours: everything else moves, it stays and still counts, and it follows when it has been converted', async () => {
  const main = folder('haupt'), side = folder('neben'); await save(main, 'h'); await save(main, 'gleich', 'aus haupt'); for (const id of ['n', 'zu', 'gleich']) await save(side, id, 'aus neben ' + id); await link(side, 'zu', 'n');
  const zu = seal(side, 'zu.md'), gleich = seal(side, 'gleich.md'), session = await api.createSession({ title: 't', cwd: side }), rows = [{ id: 'zu', scope: 'project', projectKey: key(side) }, { id: 'gleich', scope: 'project', projectKey: key(side) }], other = 'gleich-' + key(side).slice(0, 6);
  await api.mutateSession(session.id, fresh => { Object.assign(fresh, { memories: rows, memoriesExplicit: true }); });
  assert.deepEqual(await yes(side, 'merge', { project: key(main) }), { ok: true, moved: 1, left: 0, sealed: 2 }); restart();
  assert.deepEqual([await list(side), await list(main)], [['gleich', 'h', 'n'], ['gleich', 'h', 'n']]); assert.equal(await body(side, 'gleich'), 'aus haupt'); assert.deepEqual(await used(session, side), [], 'the chosen "gleich" is ours, not the one that has this id there');
  assert.deepEqual(fixed(await post(session, { memories: rows })), ['zu', other], 'what waits is there, under the id it will have'); assert.deepEqual(off(await post(session, { useDefault: true, memoryExclusions: rows })), ['zu', other]);
  assert.deepEqual([await orphans(main), linksIn(side)], [[], []], 'the link has gone along, and nobody calls the note at its other end deleted');
  const shown = (await api.describeMemoryFolder(side)).project; assert.deepEqual([shown.count, shown.unread], [3, 2]);
  // It is no work left undone: the disk is not asked again at every message, and the log says it once.
  await list(side); const stat = fsp.stat, asking = new (require('node:async_hooks').AsyncLocalStorage)(); let asked = 0; fsp.stat = (name, ...rest) => { if (asking.getStore() && String(name) === side) asked++; return stat(name, ...rest); }; try { await asking.run(true, async () => { for (let n = 0; n < 3; n++) await list(side); }); } finally { fsp.stat = stat; } assert.equal(asked, 0);
  await api.flushWorkbenchLogs(); const said = (await api.readWorkbenchAudit(500)).filter(row => row.detail?.place === 'memory/project/' + key(side)); assert.deepEqual(said.flatMap(row => row.detail.files).sort(), ['gleich', 'zu'], 'each name once');
  zu.open(); assert.deepEqual([await list(main), there(side, 'zu.md'), await replaced(main), (await api.describeMemoryFolder(main)).late], [['gleich', 'h', 'n', 'zu'], false, ['project:n'], 1]); assert.match(fs.readFileSync(file(main, 'zu.md'), 'utf8'), new RegExp('\nfolder: ' + key(side) + '\n'));
  assert.deepEqual((await used(session, side)).includes('zu'), false, 'switched off before it could be read, and off now'); gleich.open(); assert.equal(await body(main, other), 'aus neben gleich'); assert.equal((await used(session, side)).includes(other), false);
});

test('putting together, the unreadable note is theirs: our note of the same id gets another one, and a link deleted there does not come back', async () => {
  const main = folder('haupt'), side = folder('neben'), other = 'gleich-' + key(side).slice(0, 6); await save(main, 'gleich'); await save(main, 'h'); for (const id of ['gleich', 'alt', 'zu']) await save(side, id, 'aus neben ' + id); await link(side, 'gleich', 'alt'); await api.touchMemoryUsage([{ id: 'gleich', scope: 'project' }], side);
  seal(main, 'gleich.md'); seal(side, 'zu.md'); assert.deepEqual(await yes(side, 'merge', { project: key(main) }), { ok: true, moved: 2, left: 0, sealed: 1 }); assert.deepEqual([await list(main), await body(main, other), await replaced(side)], [['alt', other, 'h'], 'aus neben gleich', ['project:alt']]);
  assert.deepEqual(Object.keys((await api.readMemoryUsageState()).entries), ['project:' + key(main) + ':' + other]);
  await api.deleteMemoryRelation((await api.readMemoryRelations('project', main))[0].id, main); restart(); await list(side); assert.deepEqual([await api.readMemoryRelations('project', main), await replaced(main)], [[], []]);
});

test('unreadable links: ours stay and follow later; where they would have to be written over, nothing is begun; the address of a project does not matter', async () => {
  const main = folder('haupt'), side = folder('neben'), third = folder('dritter'); for (const id of ['h', 'h-alt']) await save(main, id); await link(main, 'h', 'h-alt'); for (const cwd of [side, third]) { for (const id of ['neu', 'alt']) await save(cwd, id, 'aus ' + path.basename(cwd)); await link(cwd, 'neu', 'alt'); }
  const theirs = seal(main, '_relations.json'); await assert.rejects(api.changeMemoryFolder(side, { action: 'merge', project: key(main) }), refused); restart(); assert.deepEqual([await list(side), await list(main), await replaced(side)], [['alt', 'neu'], ['h', 'h-alt'], ['project:alt']], 'as if nothing had been tried'); theirs.open();
  const ours = seal(side, '_relations.json'); seal(main, 'meta.json'); assert.equal((await yes(side, 'merge', { project: key(main) })).moved, 2); assert.deepEqual([await list(main), await replaced(main)], [['alt', 'h', 'h-alt', 'neu'], ['project:h-alt']]);
  ours.open(); await list(main); assert.deepEqual([await replaced(main), linksIn(side)], [['project:alt', 'project:h-alt'], []], 'converted: they are in force again');
  assert.equal((await yes(third, 'merge', { project: key(main) })).moved, 2); const suffix = '-' + key(third).slice(0, 6); assert.deepEqual(await replaced(main), ['project:alt', 'project:alt' + suffix, 'project:h-alt']);
});

test('separating: what cannot be read stays with the folder it was written down in, before and after it has been converted', async () => {
  const main = folder('haupt'), side = folder('neben'); for (const id of ['m', 'zu', 'tief']) await save(main, id); await link(main, 'zu', 'm'); await yes(side, 'join', { project: key(main) }); await save(side, 's'); const zu = seal(main, 'zu.md'), tief = seal(main, 'tief.md');
  let shown = await api.describeMemoryFolder(side); assert.deepEqual([shown.noted, shown.tied, shown.sealed], [1, 0, 0]); shown = await api.describeMemoryFolder(main); assert.deepEqual([shown.noted, shown.tied, shown.sealed], [1, 0, 2]);
  assert.deepEqual(await yes(main, 'separate', { take: true }), { ok: true, moved: 1, stay: 0, left: 0, sealed: 2 }, 'the first folder leaves: its unreadable notes are still to come'); restart(); assert.deepEqual([await list(main), await list(side), await orphans(main), await orphans(side)], [['m'], ['s'], [], []]);
  const session = await api.createSession({ title: 't', cwd: main }), rows = [{ id: 'zu', scope: 'project', projectKey: key(main) }]; assert.deepEqual(off(await post(session, { useDefault: true, memoryExclusions: rows })), ['zu'], 'what is still to come is there');
  // Meanwhile somebody puts a note into the project that stays. It has no word about a folder, and nothing takes it away again.
  const far = folder('fern'); await save(far, 'gebracht'); assert.equal((await api.migrateMemory('gebracht', key(far), side)).ok, true);
  zu.open(); assert.deepEqual([await list(main), await list(side), await replaced(main), await orphans(side)], [['m', 'zu'], ['gebracht', 's'], ['project:m'], []]); assert.deepEqual(await used(session, main), ['m']); tief.open(); assert.deepEqual([await list(side), await list(main)], [['gebracht', 's'], ['m', 'tief', 'zu']]);
  assert.doesNotMatch(fs.readFileSync(file(main, 'folder.json'), 'utf8'), /"(?:from|rest)"/, 'nothing is left to do');
});

test('separating after a merge: the unreadable note is still ours, taken along or left behind; unreadable links stop only "take along"', async () => {
  for (const take of [true, false]) {
    const main = folder('haupt' + take), side = folder('neben' + take); await save(main, 'gleich', 'aus haupt'); await save(side, 'n'); await save(side, 'gleich', 'aus neben'); const box = seal(side, 'gleich.md'), session = await api.createSession({ title: 't', cwd: side }), row = { id: 'gleich', scope: 'project', projectKey: key(side) };
    await yes(side, 'merge', { project: key(main) }); assert.deepEqual((await api.describeMemoryFolder(side)).sealed, 1); await yes(side, 'separate', { take }); restart();
    assert.deepEqual([await list(side), await list(main)], [take ? ['n'] : [], take ? ['gleich'] : ['gleich', 'n']]); assert.deepEqual(off(await post(session, { useDefault: true, memoryExclusions: [row] })), take ? ['gleich'] : []);
    box.open(); const other = 'gleich-' + key(side).slice(0, 6); assert.deepEqual([await list(side), await list(main)], [take ? ['gleich', 'n'] : [], take ? ['gleich'] : ['gleich', other, 'n']]); assert.equal(await body(main, 'gleich'), 'aus haupt'); if (take) assert.deepEqual([await body(side, 'gleich'), await used(session, side)], ['aus neben', ['n']]);
  }
  const main = folder('haupt'), side = folder('neben'); await save(main, 'h'); await yes(side, 'join', { project: key(main) }); for (const id of ['neu', 'alt']) await save(side, id); await link(side, 'neu', 'alt'); seal(main, '_relations.json');
  assert.equal((await api.describeMemoryFolder(side)).noted, 2); await assert.rejects(api.changeMemoryFolder(side, { action: 'separate', take: true }), refused); assert.deepEqual(await list(side), ['alt', 'h', 'neu'], 'still together'); await yes(side, 'separate'); assert.deepEqual([await list(side), await list(main)], [[], ['alt', 'h', 'neu']]);
  // Unreadable links under our own address matter only if our notes go back there. This folder has gone on to another project since.
  const far = folder('fern'), own = folder('eigen'); await save(far, 'f'); await save(own, 'e'); await save(own, 'e2'); await link(own, 'e', 'e2'); const ours = seal(own, '_relations.json'); await yes(own, 'merge', { project: key(far) }); await assert.rejects(api.changeMemoryFolder(own, { action: 'separate', take: true }), refused);
  const next = folder('naechster'); await save(next, 'x'); await save(own, 'zu'); await yes(own, 'separate'); await yes(own, 'join', { project: key(next) }); await save(own, 'von-hier'); assert.equal((await yes(own, 'separate', { take: true })).moved, 1); assert.deepEqual([await list(own), await list(next), await list(far)], [['von-hier'], ['x'], ['e', 'e2', 'f', 'zu']]);
  ours.open(); await list(far); assert.deepEqual([await replaced(far), await replaced(own), linksIn(own)], [['project:e2'], [], []], 'and the links find the project where their notes have stayed');
});

test('one note by hand to another project: an unreadable one stays, one that is in the way is not written over, and a link knows its ends', async () => {
  const from = folder('alt'), to = folder('neu'); for (const id of ['frei', 'zu', 'gleich']) await save(from, id); await save(to, 'gleich', 'aus neu'); await save(to, 'zu', 'ein anderes'); await link(from, 'frei', 'zu'); seal(from, 'zu.md'); seal(to, 'gleich.md');
  await assert.rejects(api.migrateMemory('zu', key(from), to), refused); assert.equal((await api.migrateMemory('gleich', key(from), to)).conflict, true); assert.deepEqual([await list(from), await list(to)], [['frei', 'gleich'], ['zu']]);
  assert.equal((await api.migrateMemory('frei', key(from), to)).ok, true); assert.deepEqual([linksIn(to), linksIn(from).length], [[], 1], 'the "zu" over there is another note: the link waits for its own');
  // Unreadable links at home stop no note; unreadable ones over there stop the note whose link would have to be written into them.
  const third = folder('dritter'), fourth = folder('vierter'); for (const id of ['neu', 'alt', 'los']) await save(third, id); await link(third, 'neu', 'alt'); await save(fourth, 'x'); await save(fourth, 'y'); await link(fourth, 'x', 'y'); assert.equal((await api.migrateMemory('alt', key(third), fourth)).ok, true);
  const theirs = seal(fourth, '_relations.json'); await assert.rejects(api.migrateMemory('neu', key(third), fourth), refused); assert.deepEqual([await list(third), await list(fourth), linksIn(third).length], [['los', 'neu'], ['alt', 'x', 'y'], 1], 'as if nothing had been tried'); assert.equal((await api.migrateMemory('los', key(third), fourth)).ok, true);
  theirs.open(); seal(third, '_relations.json'); assert.equal((await api.migrateMemory('neu', key(third), fourth)).ok, true); assert.deepEqual(await list(fourth), ['alt', 'los', 'neu', 'x', 'y']);
});

test('a waiting card: it is saved in the project although a note of ours stays behind, and a link means the notes it named', async () => {
  const main = folder('haupt'), side = folder('neben'), other = 'gleich-' + key(side).slice(0, 6); await save(main, 'gleich', 'aus haupt'); for (const id of ['neu', 'gleich', 'zu']) await save(side, id); const session = await api.createSession({ title: 't', cwd: side }), second = await api.createSession({ title: 'u', cwd: side });
  const card = await api.commitToolMemoryProposal(session.id, 1, side, { kind: 'memory_batch', items: [{ name: 'Karte', description: 'von neben', body: 'Text', type: 'lesson', scope: 'project', status: 'pending' }] }, 'k', 's'), tie = await api.commitToolMemoryProposal(second.id, 1, side, { kind: 'relation_propose', relationType: 'supersedes', from: 'neu', to: 'gleich', scope: 'project' }, 'r', 's');
  seal(side, 'zu.md'); await yes(side, 'merge', { project: key(main) }); restart(); const saved = await api.applyMemoryRelationProposal(session.id, card.proposalId, side, { accept: [0] }); assert.equal(saved.ok, true, JSON.stringify(saved)); assert.equal((await list(main)).length, 4);
  const tied = await api.applyMemoryRelationProposal(second.id, tie.proposalId, side); assert.equal(tied.ok, true, JSON.stringify(tied)); assert.deepEqual(await replaced(main), ['project:' + other], 'not the note that has this id there');
  const later = await api.commitToolMemoryProposal(second.id, 2, side, { kind: 'relation_propose', relationType: 'supersedes', from: 'neu', to: 'gleich', scope: 'project' }, 'r2', 's'); await api.applyMemoryRelationProposal(second.id, later.proposalId, side); assert.deepEqual(await replaced(main), ['project:gleich', 'project:' + other], 'and one written today means the one of today');
});

test('deleting a project counts and takes also what cannot be read, wherever it lies; a folder with nothing else is not called empty', async () => {
  const main = folder('haupt'), side = folder('neben'), only = folder('nur'); await save(main, 'h'); await save(main, 'h2'); await link(main, 'h', 'h2'); await save(side, 'n'); await save(side, 'zu'); await save(only, 'zu'); seal(only, 'zu.md'); const box = [seal(side, 'zu.md'), seal(main, 'h2.md')]; await yes(side, 'merge', { project: key(main) }); box.push(seal(main, '_relations.json'));
  const mine = (await api.describeMemoryFolder(only)).project; assert.deepEqual([mine.count, mine.unread], [0, 1]); const join = await api.changeMemoryFolder(only, { action: 'join', project: key(main) }); assert.deepEqual([join.errorCode, join.errorParams.count], ['memory.folder_has_notes', 1]);
  const row = (await api.describeMemoryFolder(side)).project, wrong = await api.changeMemoryFolder(side, { action: 'delete', expect: row.count }); assert.deepEqual([row.count, row.unread, wrong.errorCode, wrong.errorParams.count], [2, 2, 'memory.project_changed', 4]); for (const check of same) check();
  same = same.slice(0, 1); assert.equal((await yes(side, 'delete', { expect: 4 })).deleted, 4); restart(); assert.deepEqual([await list(main), await list(side), there(side, 'zu.md'), there(main, 'h2.md'), there(main, '_relations.json')], [[], [], false, false, false]); await save(side, 'neu'); assert.deepEqual(await list(main), []);
});
