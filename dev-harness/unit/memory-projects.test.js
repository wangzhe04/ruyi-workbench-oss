'use strict';
// The notes belong to a project, and a project can have several folders (3.4): what is recognised without a question and what is not,
// joining, putting together, separating, deleting, and a stop in the middle of moving. Real functions, real folders on this disk.
// Held elsewhere: one note and its file (memory-store); without a joined folder every answer is that of the program before
// (dev-harness/memory-projects-differential.js, run by hand against an older server.js).
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 项目-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, '数据')));
const NAMES = ['paths', 'flushWorkbenchLogs', 'saveMemory', 'readMemoryItem', 'deleteMemory', 'migrateMemory', 'loadMemoryRegistry', 'projectKeyForCwd', 'memoryProjectKey', 'memoryProjectDir', 'touchMemoryUsage', 'readMemoryUsageState',
  'proposeMemoryRelation', 'confirmMemoryRelation', 'readMemoryRelations', 'buildMemoryConflictMap', 'eligibleMemoryEntries', 'commitToolMemoryProposal', 'applyMemoryRelationProposal', 'createSession', 'mutateSession', 'readConfig', 'memoryRequestFolder',
  'describeMemoryFolder', 'changeMemoryFolder', 'stewardMemoryScopeOf', 'stewardMemoryScopeMatches', 'stewardMemoryScopeLabel', 'stewardMutateMemory', 'stewardReadMemoryStore', 'stewardNormalizeMemoryEntry', 'memorySelectionEntry', 'proposeMemoryRevision', 'replayPendingMemoryProposal'];
const start = () => { const copy = require('../lib/server-internals').loadServerInternals(NAMES, { withEval: true }); for (const name of ['detectClaudePath']) copy.__eval(name + " = () => ''"); return copy.__internals ? { ...copy.__internals, __eval: copy.__eval } : copy; };
const api = start(), restart = () => api.__eval('MemoryFolders.forgetMemoryFolders(); MEMORY_HEAD_CACHE.clear()');   // all that a start would read again
fs.mkdirSync(api.paths.logs, { recursive: true }); fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7, defaultWorkspace: path.join(root, 'default') }));
api.__eval('MemoryFolderHooks.host.lookMs = 60000');   // this computer may be busy; the limit itself has a test of its own
const unlink = fsp.unlink; let refuse = null; fsp.unlink = async (file, ...rest) => { if (refuse && refuse(String(file))) throw Object.assign(Error('EBUSY'), { code: 'EBUSY' }); return unlink(file, ...rest); };
let round = 0, at = '';
runner.beforeEach(() => { refuse = null; fs.rmSync(api.paths.memory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); at = path.join(root, 'r' + (++round)); fs.mkdirSync(at); restart(); });
runner.after(async () => { await api.flushWorkbenchLogs({ allowFailure: true }); fsp.unlink = unlink; fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const test = (name, body) => runner.test(name, { timeout: 120000 }, body);

const folder = (...names) => { const made = path.join(at, ...names); fs.mkdirSync(made, { recursive: true }); return made; };
const save = async (cwd, id, more = {}) => { const answer = await api.saveMemory({ id, scope: 'project', name: 'Name ' + id, description: 'Kurz ' + id, body: 'Text ' + id, ...more }, cwd); assert.equal(answer.ok, true, JSON.stringify(answer)); return answer.memory; };
const ids = async cwd => (await api.loadMemoryRegistry(cwd)).filter(row => row.scope === 'project').map(row => row.id).sort();
const say = (cwd, action, more = {}) => api.changeMemoryFolder(cwd, { action, ...more }), key = cwd => api.projectKeyForCwd(cwd), group = cwd => path.join(api.paths.memory, 'project', key(cwd));
const yes = async (...args) => { const answer = await say(...args); assert.equal(answer.ok, true, JSON.stringify(answer)); return answer; };
const used = async () => Object.keys((await api.readMemoryUsageState()).entries).sort(), touch = (cwd, id) => api.touchMemoryUsage([{ id, scope: 'project' }], cwd);
const replaces = async (cwd, from, to) => { const made = await api.proposeMemoryRelation({ type: 'supersedes', from, to, scope: 'project' }, cwd); assert.equal(made.ok, true, JSON.stringify(made)); await api.confirmMemoryRelation(made.relation.id, cwd); };
const replaced = async cwd => [...(await api.buildMemoryConflictMap(cwd)).supersededBy.keys()].sort(), read = file => fs.readFileSync(file, 'utf8');
const notesIn = cwd => (fs.existsSync(group(cwd)) ? fs.readdirSync(group(cwd)) : []).filter(name => name.endsWith('.md')).sort();
function worktree(main, copy, name) {   // what `git worktree add` leaves behind
  const record = path.join(main, '.git', 'worktrees', name), slash = file => file.replace(/\\/g, '/');
  fs.mkdirSync(record, { recursive: true }); fs.writeFileSync(path.join(record, 'gitdir'), slash(path.join(copy, '.git')) + '\n'); fs.writeFileSync(path.join(copy, '.git'), 'gitdir: ' + slash(record) + '\n');
}

test('a note that is taken to another project one by one takes its "replaces" along: the old one does not come back as valid', async () => {
  const from = folder('alt'), to = folder('neu'); await save(from, 'neuer'); await save(from, 'alter'); await save(from, 'rest'); await replaces(from, 'neuer', 'alter');
  assert.deepEqual(await replaced(from), ['project:alter']);
  assert.deepEqual(await api.migrateMemory('neuer', key(from), to), { ok: true, id: 'neuer', scope: 'project' }); assert.deepEqual(await api.readMemoryRelations('project', to), [], 'one end alone is no link');
  refuse = file => file.startsWith(group(from)) && file.endsWith('alter.md'); assert.equal((await api.migrateMemory('alter', key(from), to)).ok, false); assert.deepEqual([await api.readMemoryRelations('project', to), (await api.readMemoryRelations('project', from)).length], [[], 1], 'as if nothing had been tried'); refuse = null;
  await api.migrateMemory('alter', key(from), to); assert.deepEqual(await replaced(to), ['project:alter']); assert.deepEqual(await api.readMemoryRelations('project', from), []);
});

test('a note is deleted while its folder joins another project: the links of the note with the same name there stay', async () => {
  const a = folder('leer'), b = folder('voll'); await save(a, 'neuer'); await save(b, 'neuer'); await save(b, 'alter'); await replaces(b, 'neuer', 'alter'); await touch(b, 'neuer');
  const before = fsp.unlink; fsp.unlink = async (file, ...rest) => { const done = await before(file, ...rest); if (String(file) === path.join(group(a), 'neuer.md')) { fsp.unlink = before; await yes(a, 'join', { project: key(b) }); } return done; };
  try { assert.equal((await api.deleteMemory('neuer', 'project', a)).ok, true); } finally { fsp.unlink = before; }
  assert.deepEqual([await replaced(b), await ids(a), await used()], [['project:alter'], ['alter', 'neuer'], ['project:' + key(b) + ':neuer']]);
});

test('without a joined folder nothing is written differently, and nobody is joined who cannot prove it', async () => {
  const repo = folder('repo'), a = folder('repo', 'Kunde A'), b = folder('repo', 'Kunde B'), clone = folder('klon'), copied = folder('anderswo', 'Kunde A'); fs.mkdirSync(path.join(repo, '.git')); fs.mkdirSync(path.join(clone, '.git'));
  await save(a, 'von-a'); await save(repo, 'vom-repo'); assert.doesNotMatch(read(path.join(group(a), 'von-a.md')), /folder:/);
  for (const other of [b, clone, copied]) { assert.deepEqual(await ids(other), []); const shown = await api.describeMemoryFolder(other); assert.deepEqual([shown.hint, shown.candidate, shown.project.count], ['new', null, 0]); }
  assert.deepEqual([await ids(a), await ids(repo)], [['von-a'], ['vom-repo']]);
  const labels = (await api.describeMemoryFolder(b)).projects.map(row => row.label).sort(); assert.deepEqual(labels, ['Kunde A', 'repo']);
  await save(copied, 'kopie'); assert.deepEqual((await api.describeMemoryFolder(b)).projects.map(row => row.label).sort(), ['anderswo' + path.sep + 'Kunde A', 'repo', 'repo' + path.sep + 'Kunde A'], 'same names are told apart by the folder above');
  await yes(b, 'dismiss'); assert.equal((await api.describeMemoryFolder(b)).hint, '', 'asked once');
});

test('a checkout that the repository itself knows uses the same notes by itself; one that only claims it does not', async () => {
  const main = folder('repo'), copy = folder('kopie'), liar = folder('luegner'), late = folder('spaet'); await save(late, 'eigen'); await save(main, 'eins'); worktree(main, copy, 'kopie'); worktree(main, late, 'spaet'); restart();
  fs.writeFileSync(path.join(liar, '.git'), 'gitdir: ' + path.join(main, '.git', 'worktrees', 'kopie') + '\n');
  assert.deepEqual(await ids(copy), [], 'two projects are possible: main has notes and "spaet" has others, so nobody guesses'); const both = await api.describeMemoryFolder(late); assert.deepEqual([both.hint, both.candidate.name, await ids(late)], ['merge', 'repo', ['eigen']], 'notes on both sides: a question, never by itself');
  fs.rmSync(group(late), { recursive: true }); restart();
  assert.deepEqual([await ids(copy), await ids(liar)], [['eins'], []]);
  const shown = await api.describeMemoryFolder(copy); assert.deepEqual([shown.hint, shown.project.name, shown.project.folders.length], ['auto', 'repo', 2]);
  await yes(copy, 'separate'); assert.deepEqual(await ids(copy), []); restart(); assert.deepEqual([await ids(copy), (await api.describeMemoryFolder(copy)).hint], [[], ''], 'separated stays separated');
});

test('a folder that was renamed keeps its notes; when a new folder stands at the old address the person is asked', async () => {
  const old = folder('alt'); await save(old, 'eins'); await ids(old); const now = path.join(at, 'neu'); fs.renameSync(old, now);
  assert.deepEqual(await ids(now), ['eins']); restart(); assert.deepEqual(await ids(now), ['eins']);
  folder('alt'); const asked = await api.describeMemoryFolder(old); assert.deepEqual([asked.hint, await ids(old)], ['replaced', ['eins']], 'as today until the person says something');
  await yes(old, 'fresh'); assert.deepEqual([await ids(old), await ids(now)], [[], ['eins']]); await save(old, 'zwei'); restart(); assert.deepEqual([await ids(old), await ids(now), (await api.describeMemoryFolder(old)).hint], [['zwei'], ['eins'], '']);
  const third = folder('dritter'); await save(third, 'drei'); await ids(third); fs.rmSync(third, { recursive: true }); folder('dritter', 'x'); fs.mkdirSync(path.join(at, 'platz')); fs.rmSync(third, { recursive: true }); folder('dritter');
  if ((await api.describeMemoryFolder(third)).hint === 'replaced') { await yes(third, 'keep'); assert.deepEqual([await ids(third), (await api.describeMemoryFolder(third)).hint], [['drei'], '']); }
});

test('two spellings of one folder are one project', async t => {
  const real = folder('echt'), link = path.join(at, 'umweg'); try { fs.symlinkSync(real, link, 'junction'); } catch { return t.skip('no links here'); }
  await save(real, 'eins'); assert.deepEqual(await ids(link), ['eins']); if (process.platform === 'win32') assert.deepEqual(await ids(real.toUpperCase()), ['eins']);
});

test('a joined folder reads and writes the notes of the project: list, use, address, a note that is off, a waiting card, what the steward kept', async () => {
  const main = folder('haupt'), side = folder('neben'); await save(main, 'eins'); await save(main, 'aus'); const session = await api.createSession({ title: 't', cwd: side });
  const off = { memoryExclusions: [{ id: 'aus', scope: 'project', projectKey: key(side) }], cwd: side }, card = await api.commitToolMemoryProposal(session.id, 1, side, { kind: 'memory_batch', items: [{ name: 'Karte', description: 'von neben', body: 'Text', type: 'lesson', scope: 'project', status: 'pending' }] }, 'k', 's');
  await api.stewardMutateMemory(store => { store.entries.push(api.stewardNormalizeMemoryEntry({ id: 'smem1', kind: 'preference', text: 'nur hier', state: 'active', scope: api.stewardMemoryScopeOf(side) })); return { persist: true }; });
  assert.equal((await say(side, 'join', { project: 'f'.repeat(16) })).errorCode, 'memory.project_gone'); await yes(side, 'join', { project: key(main) }); restart();
  const label = JSON.parse(read(path.join(group(main), 'meta.json'))), three = await save(side, 'drei'); assert.deepEqual([await ids(side), await ids(main)], [['aus', 'drei', 'eins'], ['aus', 'drei', 'eins']]);
  assert.deepEqual(JSON.parse(read(path.join(group(main), 'meta.json'))), label, 'the project keeps its address and name'); assert.match(read(three.file), new RegExp('\nfolder: ' + key(side) + '\n')); await save(main, 'drei', { body: 'geändert' }); assert.match(read(three.file), new RegExp('\nfolder: ' + key(side) + '\n'), 'an edit from elsewhere does not change where it was written down');
  await touch(side, 'eins'); assert.deepEqual(await used(), [`project:${key(main)}:eins`]);
  const rows = await api.loadMemoryRegistry(side), left = more => api.eligibleMemoryEntries({ cwd: side, ...more }, rows, side, {}).map(row => row.id).sort(); assert.deepEqual(left(off), ['drei', 'eins'], 'what was off stays off'); assert.deepEqual(left({ memoriesExplicit: true, memories: [{ id: 'eins', scope: 'project', projectKey: key(side) }] }), ['eins']);
  const applied = await api.applyMemoryRelationProposal(session.id, card.proposalId, side, { accept: [0] }); assert.equal(applied.ok, true, JSON.stringify(applied)); assert.equal((await ids(main)).length, 4);
  assert.equal(api.stewardMemoryScopeMatches({ scope: api.stewardMemoryScopeOf(side) }, api.stewardMemoryScopeOf(main)), true); assert.match(api.stewardMemoryScopeLabel(api.stewardMemoryScopeOf(side), { workspaces: [{ path: main }] }), /「haupt」/);
  assert.equal((await say(main, 'join', { project: key(side) })).unchanged, true, 'a ring cannot arise');
});

const twoProjects = async () => {
  const main = folder('haupt'), side = folder('neben');
  await save(main, 'gleich', { body: 'aus haupt' }); await save(main, 'h1'); await save(side, 'gleich', { body: 'aus neben' }); await save(side, 'n1'); await save(side, 'n-alt'); await replaces(side, 'gleich', 'n-alt'); await touch(side, 'gleich'); return { main, side };
};
const other = side => 'gleich-' + key(side).slice(0, 6);
const together = async (main, side) => {
  const all = ['gleich', other(side), 'h1', 'n-alt', 'n1'].sort(); for (const cwd of [main, side]) assert.deepEqual(await ids(cwd), all);
  assert.deepEqual([notesIn(side), await replaced(main)], [[], ['project:n-alt']], 'no second copy, and what was replaced stays replaced'); assert.deepEqual(await used(), [`project:${key(main)}:${other(side)}`]);
  assert.deepEqual([(await api.readMemoryItem(other(side), 'project', main)).memory.body, (await api.readMemoryItem('gleich', 'project', main)).memory.body], ['aus neben\n', 'aus haupt\n']);
};

test('two projects are put together: every note once, a taken id gets another one, links and use go along; what is deleted there does not come back', async () => {
  const { main, side } = await twoProjects(), refused = await say(side, 'join', { project: key(main) }); assert.deepEqual([refused.errorCode, refused.errorParams.count], ['memory.folder_has_notes', 3]);
  await yes(side, 'merge', { project: key(main) }); await together(main, side); restart(); await together(main, side);
  const rows = await api.loadMemoryRegistry(side); assert.deepEqual(api.eligibleMemoryEntries({ memoryExclusions: [{ id: 'gleich', scope: 'project', projectKey: key(side) }] }, rows, side, {}).map(row => row.id).includes(other(side)), false, 'off stays off under the new id');
  await api.deleteMemory('n1', 'project', main); restart(); assert.equal((await ids(side)).includes('n1'), false);
  fs.writeFileSync(path.join(group(side), 'aus-3-3.md'), '---\nname: Aus 3.3\ncreatedAt: 2026-01-01T00:00:00.000Z\n---\n\nText\n'); restart();   // 3.3 knows only this group
  assert.ok((await ids(main)).includes('aus-3-3')); const shown = await api.describeMemoryFolder(side); assert.deepEqual([shown.hint, shown.late, notesIn(side)], ['late', 1, []]); await yes(side, 'dismiss'); assert.equal((await api.describeMemoryFolder(side)).hint, '');
  const back = await yes(side, 'separate', { take: true }); restart(); assert.deepEqual([back.moved, await ids(side), await ids(main)], [3, ['aus-3-3', other(side), 'n-alt'].sort(), ['gleich', 'h1']]); assert.deepEqual([await replaced(side), await used()], [['project:n-alt'], [`project:${key(side)}:${other(side)}`]]);
});

test('two copies of one note, and somebody has written into one of the files: nobody can say which is the later one, so both stay; the same of two that were saved later, unless the person lets one of them go', async () => {
  const [main, side] = [folder('a'), folder('b')]; for (const id of ['von-hand', 'gleich', 'spaeter']) { await save(main, id); fs.mkdirSync(group(side), { recursive: true }); fs.copyFileSync(path.join(group(main), id + '.md'), path.join(group(side), id + '.md')); }
  const at = (cwd, id) => path.join(group(cwd), id + '.md'), edit = (cwd, id, change) => fs.writeFileSync(at(cwd, id), change(fs.readFileSync(at(cwd, id), 'utf8'))); edit(side, 'von-hand', text => text + 'Von Hand dazu.\n'); edit(side, 'spaeter', text => text.replace(/updatedAt: .*/, 'updatedAt: 2099-01-01T00:00:00.000Z') + 'Neuer.\n'); restart();
  const copy = [folder('kopie-a'), folder('kopie-b')]; for (const [i, cwd] of [main, side].entries()) { const made = copy[i]; await save(made, 'gleich'); for (const name of fs.readdirSync(group(cwd)).filter(one => one.endsWith('.md'))) fs.copyFileSync(path.join(group(cwd), name), path.join(group(made), name)); } restart(); await yes(side, 'merge', { project: key(main) }); restart(); const says = (cwd, ...all) => all.map(id => /Von Hand dazu|Neuer/.exec(fs.readFileSync(at(cwd, id), 'utf8'))?.[0]), set = '-' + key(side).slice(0, 6);
  assert.deepEqual(await ids(main), ['gleich', 'spaeter', 'spaeter' + set, 'von-hand', 'von-hand' + set].sort()); assert.deepEqual(says(main, 'von-hand', 'von-hand' + set, 'spaeter', 'spaeter' + set), [undefined, 'Von Hand dazu', undefined, 'Neuer']);
  await yes(copy[1], 'merge', { project: key(copy[0]), drop: [{ side: 'there', id: 'spaeter' }, { side: 'here', id: 'von-hand' }] }); restart(); assert.deepEqual(await ids(copy[0]), ['gleich', 'spaeter', 'von-hand']); assert.deepEqual(says(copy[0], 'von-hand', 'spaeter'), [undefined, 'Neuer']);
});

test('the same words, and another sentence of the two stands in the prompt as their core: both stay', async () => {
  const [main, side] = [folder('a'), folder('b')]; for (const [cwd, text] of [[main, 'metrisch'], [side, 'zoll']]) { await save(cwd, 'masse'); const file = path.join(group(cwd), 'masse.md'); fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^(\s*coreSummary\s*:).*$/mi, '$1 ' + text)); } restart();
  await yes(side, 'merge', { project: key(main) }); restart(); assert.deepEqual((await api.loadMemoryRegistry(main)).filter(row => row.scope === 'project').map(row => row.coreSummary).sort(), ['metrisch', 'zoll']);
});

test('the question whether to delete all names the notes that were there: as many others by now, and nothing is deleted', async () => {
  const main = folder('a'); await save(main, 'alt'); const ask = async () => { const { count, mark } = (await api.describeMemoryFolder(main)).project; return { projectKey: key(main), keepProject: true, expect: count, mark }; }, first = await ask(); assert.deepEqual(await ask(), first);
  await api.deleteMemory('alt', 'project', main); await save(main, 'neu'); const refused = await say(main, 'delete', first); assert.deepEqual([refused.errorCode, refused.conflict, await ids(main)], ['memory.project_changed', true, ['neu']]);
  const second = await ask(); fs.appendFileSync(path.join(group(main), 'neu.md'), 'Von Hand dazu.\n'); assert.equal((await say(main, 'delete', second)).errorCode, 'memory.project_changed'); assert.equal((await yes(main, 'delete', await ask())).deleted, 1); assert.deepEqual(await ids(main), []);
});

test('the power goes out in the middle of putting together, at every note: the next start finishes, nothing is lost or there twice', async () => {
  for (let stop = 0; stop < 4; stop++) {
    const { main, side } = await twoProjects(); let steps = 0; const usage = api.__eval('moveMemoryUsage');
    refuse = file => { if (file.startsWith(group(side)) && file.endsWith('.md') && steps++ >= stop) { api.__eval("moveMemoryUsage = async () => { throw Error('power') }"); return true; } return false; };
    await say(side, 'merge', { project: key(main) }).catch(() => {}); refuse = null; api.__eval('back => { moveMemoryUsage = back }')(usage); restart(); await ids(stop % 2 ? main : side); await together(main, side);
    fs.rmSync(api.paths.memory, { recursive: true }); restart();
  }
});

test('separate: a note that replaces one that stays, stays; the first folder of a project can leave too', async () => {
  const main = folder('haupt'), side = folder('neben'); await save(main, 'alt'); await yes(side, 'join', { project: key(main) }); await save(side, 'neu'); await save(side, 'frei'); await replaces(side, 'neu', 'alt');
  const shown = await api.describeMemoryFolder(side); assert.deepEqual([shown.noted, shown.tied], [1, 1]);
  assert.deepEqual(await yes(side, 'separate', { take: true }), { ok: true, moved: 1, stay: 1, left: 0 }); assert.deepEqual([await ids(side), await ids(main), await replaced(main)], [['frei'], ['alt', 'neu'], ['project:alt']]); assert.equal((await say(side, 'separate')).errorCode, 'memory.folder_alone');
  const third = folder('dritter'); await yes(third, 'join', { project: key(main) }); await save(third, 'von-drei'); await yes(main, 'separate', { take: true }); restart();
  assert.deepEqual([await ids(main), await ids(third)], [[], ['alt', 'neu', 'von-drei']], 'the two linked notes stay together'); await save(main, 'eigen'); assert.deepEqual([await ids(main), (await ids(third)).includes('eigen')], [['eigen'], false]);
});

test('after the first folder of a project has left, the project is still the one that was meant: join, rename, notes of 3.3, delete', async () => {
  const main = folder('haupt'), side = folder('neben'), third = folder('dritter'); await save(main, 'm1'); await yes(side, 'join', { project: key(main) }); await save(side, 's1'); await yes(main, 'separate', { take: true }); await save(main, 'neu');
  const listed = (await api.describeMemoryFolder(third)).projects; assert.deepEqual(listed.map(row => [row.label, row.count]).sort(), [['haupt', 2], ['neben', 1]], 'named after a folder that is still there'); const old = listed.find(row => row.count === 1).key; assert.equal(old, key(main));
  await yes(third, 'join', { project: old }); assert.deepEqual([await ids(third), await ids(side), await ids(main)], [['s1'], ['s1'], ['m1', 'neu']]);
  await yes(third, 'rename', { name: 'Altes', project: old }); assert.deepEqual([(await api.describeMemoryFolder(side)).project.name, (await api.describeMemoryFolder(main)).project.name], ['Altes', 'haupt']);
  fs.writeFileSync(path.join(group(side), 'aus-3-3.md'), '---\nname: Aus 3.3\ncreatedAt: 2026-01-01T00:00:00.000Z\n---\n\nText\n'); restart(); assert.deepEqual([await ids(main), await ids(side)], [['m1', 'neu'], ['aus-3-3', 's1']]); assert.equal((await api.describeMemoryFolder(side)).late, 1); await yes(side, 'dismiss'); assert.equal((await api.describeMemoryFolder(side)).late, 0);
  assert.equal((await yes(main, 'delete', { expect: 2 })).deleted, 2); restart(); assert.deepEqual([await ids(main), await ids(side), await ids(third)], [[], ['aus-3-3', 's1'], ['aus-3-3', 's1']], 'the others are not cut loose');
  await yes(main, 'join', { project: old }); assert.deepEqual(await ids(main), ['aus-3-3', 's1'], 'and the way back is open');
});

test('after "start empty" the old notes can be chosen again, and the two are told apart in the list', async () => {
  const cwd = folder('platz'), other = folder('andere'); await save(cwd, 'alt'); await yes(cwd, 'fresh'); assert.deepEqual(await ids(cwd), []);
  await save(cwd, 'neu'); const labels = (await api.describeMemoryFolder(other)).projects.map(row => [row.label, row.count]); assert.equal(new Set(labels.map(([label]) => label)).size, 2, JSON.stringify(labels)); await api.deleteMemory('neu', 'project', cwd);
  await yes(cwd, 'join', { project: key(cwd) }); restart(); assert.deepEqual(await ids(cwd), ['alt']);
});

test('separating is cut off at every note, for the first folder and for a joined one: the next look finishes, nothing is there twice', async () => {
  for (const first of [true, false]) for (let stop = 0; stop < 3; stop++) {
    const main = folder('haupt'), side = folder('neben'), leaves = first ? main : side, stays = first ? side : main; await save(main, 'm'); await yes(side, 'join', { project: key(main) }); await save(side, 's');
    for (const id of ['a', 'b']) await save(leaves, id); await touch(leaves, 'b'); let steps = 0; refuse = file => file.startsWith(group(main)) && file.endsWith('.md') && steps++ >= stop;
    const done = await yes(leaves, 'separate', { take: true }); assert.deepEqual([done.moved, done.left], [stop, 3 - stop], 'and it says so');
    assert.equal((await ids(leaves)).length > 0, true); refuse = null; await ids(stays);   // no start in between: what is not finished is not kept as finished
    assert.deepEqual([await ids(leaves), await ids(stays), (await used()).length], [['a', 'b', first ? 'm' : 's'].sort(), [first ? 's' : 'm'], 1]); assert.doesNotMatch(read(path.join(group(leaves), 'folder.json')), /"from"/);
    restart(); assert.deepEqual([await ids(leaves), await ids(stays)], [['a', 'b', first ? 'm' : 's'].sort(), [first ? 's' : 'm']]); fs.rmSync(api.paths.memory, { recursive: true }); restart();
  }
});

test('"keep only this one" for a note that both sides have keeps it, on either side', async () => {
  for (const side of ['there', 'here']) {
    const a = folder('a'), b = folder('b'); await save(a, 'selbst'); await save(b, 'fern'); for (const cwd of [a, b]) fs.writeFileSync(path.join(group(cwd), 'gleich.md'), '---\nname: Gleich\ncreatedAt: 2026-01-01T08:00:00.000Z\nupdatedAt: 2026-01-0' + (cwd === a ? 1 : 2) + 'T09:00:00.000Z\n---\n\n' + (cwd === a ? 'von a' : 'von b') + '\n'); restart();
    await yes(a, 'merge', { project: key(b), drop: [{ side, id: 'gleich' }] }); assert.deepEqual(await ids(a), ['fern', 'gleich', 'selbst']); assert.equal((await api.readMemoryItem('gleich', 'project', a)).memory.body, side === 'there' ? 'von a\n' : 'von b\n', 'the chosen text, not the later one');
    fs.rmSync(api.paths.memory, { recursive: true }); restart();
  }
  const { main, side } = await twoProjects(); await yes(side, 'merge', { project: key(main), drop: [{ side: 'here', id: 'gleich' }, { side: 'there', id: 'h1' }] }); assert.deepEqual([await ids(main), (await api.readMemoryItem('gleich', 'project', main)).memory.body], [['gleich', 'n-alt', 'n1'], 'aus haupt\n']);
});

test('a folder that does not answer is not taken for a new one: nothing is saved there until it is known, and then it is recognised', async () => {
  const main = folder('repo'), copy = folder('kopie'); await save(main, 'eins'); worktree(main, copy, 'kopie'); restart(); const stat = fsp.stat, waiting = []; let asked = 0;
  api.__eval('MemoryFolderHooks.host.lookMs = 40'); fsp.stat = (file, ...rest) => (String(file) === copy ? (asked++, new Promise(go => { waiting.push(() => go(stat(file, ...rest))); })) : stat(file, ...rest));
  try {
    const refused = await api.saveMemory({ scope: 'project', name: 'x', body: 'y' }, copy); assert.equal(refused.errorCode, 'memory.folder_slow'); assert.equal(fs.existsSync(group(copy)), false); assert.equal((await api.describeMemoryFolder(copy)).hint, ''); assert.equal(asked, 1, 'one question is enough, however often somebody asks');
  } finally { fsp.stat = stat; api.__eval('MemoryFolderHooks.host.lookMs = 60000'); for (const go of waiting) go(); }
  await new Promise(go => setTimeout(go, 50)); assert.deepEqual(await ids(copy), ['eins']); await save(copy, 'zwei'); assert.deepEqual(await ids(main), ['eins', 'zwei']);
});

test('a downloaded folder whose .git leads to another computer does not make us ask that computer', async t => {
  if (process.platform !== 'win32') return t.skip('Windows addresses');
  const cwd = folder('geladen'), record = folder('geladen', 'r', 'worktrees', 'w'), other = folder('andere'); await save(other, 'eins'); const seen = [], real = { readFile: fsp.readFile, stat: fsp.stat };
  for (const name of Object.keys(real)) fsp[name] = (file, ...rest) => { if (/^[\\/]{2}/.test(String(file))) { seen.push(String(file)); throw Object.assign(Error('no'), { code: 'ENOENT' }); } return real[name](file, ...rest); };
  try {
    fs.writeFileSync(path.join(cwd, '.git'), 'gitdir: //nirgends/frei/worktrees/w\n'); assert.deepEqual(await ids(cwd), []); restart();
    fs.writeFileSync(path.join(cwd, '.git'), 'gitdir: ' + record + '\n'); fs.writeFileSync(path.join(record, 'gitdir'), '\\\\nirgends\\frei\\.git\n'); assert.deepEqual(await ids(cwd), []); assert.deepEqual(seen, []);
  } finally { Object.assign(fsp, real); }
});

test('changing the thread does not ask every folder again, and the default folder is never called new', async () => {
  const a = folder('a'), b = folder('b'), home = path.join(root, 'default'); fs.mkdirSync(home, { recursive: true }); await save(a, 'eins'); assert.equal((await api.describeMemoryFolder(b)).hint, 'new'); const stat = fsp.stat, seen = [], asking = new (require('node:async_hooks').AsyncLocalStorage)();   // only what this question asks for: two seconds after a note was saved the vectors of its project are prepared, and that looks at folders, too
  fsp.stat = (file, ...rest) => { if (asking.getStore()) seen.push(String(file)); return stat(file, ...rest); }; try { assert.equal((await asking.run(true, () => api.describeMemoryFolder(b))).hint, 'new'); } finally { fsp.stat = stat; } assert.deepEqual([seen.includes(b), seen.includes(a)], [true, false]);
  const shown = await api.describeMemoryFolder(home); assert.deepEqual([shown.hint, shown.projects.length], ['', 1]);
});

test('an id that means another note since two projects were put together: a fixed choice stays with its note, and an old list changes nothing', async () => {
  const { main, side } = await twoProjects(), fixed = [{ id: 'gleich', scope: 'project', projectKey: key(side) }]; await yes(side, 'merge', { project: key(main) }); const rows = await api.loadMemoryRegistry(side), sent = memories => api.eligibleMemoryEntries({ cwd: side, memoriesExplicit: true, memories }, rows, side, {}).map(row => row.id);
  assert.deepEqual(sent(fixed), [other(side)]); assert.deepEqual(sent([api.memorySelectionEntry(fixed[0], key(side))]), [other(side)], 'also after the page has sent it back'); assert.deepEqual(sent([api.memorySelectionEntry({ id: 'gleich', scope: 'project' }, key(side))]), ['gleich'], 'chosen today it is the one of today');
  assert.deepEqual(api.memorySelectionEntry({ id: 'n1', scope: 'project' }, key(side)), { id: 'n1', scope: 'project', projectKey: key(side) }, 'otherwise the folder is stored, as in 3.3');
  assert.deepEqual([(await api.memoryRequestFolder({ cwd: side, projectKey: key(side) })).moved, (await api.memoryRequestFolder({ cwd: side, projectKey: key(main) })).moved, (await api.memoryRequestFolder({ cwd: side })).moved], [true, false, false]);
});

test('a damaged slip stops only new notes of this folder, and one choice repairs it', async () => {
  const main = folder('haupt'), side = folder('neben'), free = folder('frei'); await save(main, 'eins'); await yes(side, 'join', { project: key(main) }); const slip = path.join(group(side), 'folder.json'); fs.writeFileSync(slip, '{"into":"'); restart();
  assert.equal((await api.saveMemory({ scope: 'project', name: 'x', body: 'y' }, side)).errorCode, 'memory.folder_damaged'); await save(free, 'geht'); await save(main, 'auch'); assert.equal((await api.describeMemoryFolder(side)).hint, 'damaged');
  await yes(side, 'join', { project: key(main) }); await save(side, 'drei'); assert.deepEqual(await ids(main), ['auch', 'drei', 'eins']); assert.ok(fs.readdirSync(group(side)).some(name => name.startsWith('folder.json.corrupt')));
});

test('clear only the project shown, retaining its name and shared folders across a restart', async () => {
  const { main, side } = await twoProjects(), free = folder('frei');
  await save(free, 'other'); await save(side, 'all', { scope: 'global' });
  await yes(side, 'merge', { project: key(main) });
  const shown = { projectKey: key(main), keepProject: true, expect: 5 };
  for (const action of ['delete', 'rename']) {
    const stale = await say(side, action, { ...shown, projectKey: key(side), name: 'Wrong' });
    assert.deepEqual([stale.errorCode, stale.conflict], ['memory.folder_moved', true]);
  }
  await yes(side, 'rename', { projectKey: key(main), name: 'Leipzig' });
  assert.equal((await say(side, 'delete', { ...shown, expect: 4 })).errorCode, 'memory.project_changed');
  assert.equal((await yes(side, 'delete', shown)).deleted, 5);
  restart();
  const { project, hint } = await api.describeMemoryFolder(side); assert.deepEqual([hint, (await api.describeMemoryFolder(main)).hint], ['', ''], 'an emptied project is no new folder');
  assert.deepEqual([project.name, project.folders.length, project.count, await ids(main), await ids(free)], ['Leipzig', 2, 0, [], ['other']]);
  assert.ok((await api.loadMemoryRegistry(main)).some(row => row.id === 'all' && row.scope === 'global'));
  assert.deepEqual([await used(), await api.readMemoryRelations('project', main)], [[], []]);
  await save(side, 'neu'); assert.deepEqual(await ids(main), ['neu']);
});
test('an emptied folder keeps its name and does not go over to the project of another checkout', async () => {
  const main = folder('repo'), copy = folder('kopie'); await save(main, 'eins'); await save(copy, 'eigen'); worktree(main, copy, 'kopie'); restart();
  assert.equal((await api.describeMemoryFolder(copy)).hint, 'merge'); await yes(copy, 'delete', { projectKey: key(copy), expect: 1, keepProject: true }); restart();
  const now = await api.describeMemoryFolder(copy); assert.deepEqual([now.project.name, now.project.count, now.hint, await ids(copy), await ids(main)], ['kopie', 0, '', [], ['eins']]);
});
test('an empty project shows its folders before and after naming it', async () => {
  const main = folder('eins'), side = folder('zwei');
  await yes(main, 'rename', { name: 'Buch' });
  assert.deepEqual((await api.describeMemoryFolder(main)).project.folders.map(row => row.path), [main]);
  await save(main, 'note'); await yes(side, 'join', { project: key(main) });
  await yes(side, 'delete', { expect: 1, keepProject: true });
  assert.equal((await api.describeMemoryFolder(side)).project.folders.length, 2);
  await yes(main, 'separate', { take: false });
  await yes(main, 'rename', { name: 'Volume' }); restart();
  assert.equal((await api.describeMemoryFolder(main)).project.name, 'Volume', 'even before the first note in the separate project');
  assert.equal((await api.describeMemoryFolder(side)).project.name, 'Buch');
});
test('clearing an unnamed project keeps its shared folders and clears late arrivals', async () => {
  const main = folder('eins'), side = folder('zwei');
  await save(main, 'note'); await yes(side, 'join', { project: key(main) });
  fs.writeFileSync(path.join(group(side), 'late.md'), '---\nname: Late\n---\n\nText\n'); restart();
  assert.equal((await api.describeMemoryFolder(side)).late, 1);
  await yes(side, 'delete', { expect: 2, keepProject: true }); restart();
  const now = await api.describeMemoryFolder(main);
  assert.deepEqual([now.project.count, now.project.folders.length, now.late], [0, 2, 0]);
});

test('a project is renamed and deleted as a whole: notes, links, use, what the steward kept; the others stay', async () => {
  const { main, side } = await twoProjects(), free = folder('frei'); await save(free, 'bleibt'); await yes(side, 'merge', { project: key(main) }); await yes(side, 'rename', { name: 'Mein  Projekt\n' });
  const steward = () => api.stewardMemoryScopeLabel(api.stewardMemoryScopeOf(side), { workspaces: [{ path: side }] });
  assert.equal((await api.describeMemoryFolder(main)).project.name, 'Mein  Projekt'); assert.match(steward(), /「Mein  Projekt」.*「neben」/, 'the steward calls it by the same name'); await api.stewardMutateMemory(store => { for (const [n, cwd] of [side, main, free].entries()) store.entries.push(api.stewardNormalizeMemoryEntry({ id: 's' + n, kind: 'preference', text: 't' + n, state: 'active', scope: api.stewardMemoryScopeOf(cwd) })); return { persist: true }; });
  const wrong = await say(side, 'delete', { expect: 1 }); assert.deepEqual([wrong.errorCode, wrong.errorParams.count], ['memory.project_changed', 5]); assert.equal((await yes(side, 'delete', { expect: 5 })).deleted, 5); restart();
  assert.deepEqual([await ids(main), await ids(side), await ids(free), await used(), await api.readMemoryRelations('project', main)], [[], [], ['bleibt'], [], []]); assert.deepEqual((await api.stewardReadMemoryStore()).entries.map(row => row.id).filter(id => /^s\d$/.test(id)), ['s2']);
  await save(side, 'neu'); assert.deepEqual(await ids(main), [], 'each folder begins for itself');
});

test('a thread may use the notes of the folder it works in, also when the person never listed that folder', async () => {
  const cwd = folder('Ruyi', 'aufgabe'), session = await api.createSession({ title: 't', cwd });
  assert.deepEqual([(await api.memoryRequestFolder({ cwd })).allowed, (await api.memoryRequestFolder({ cwd, sessionId: session.id })).allowed, (await api.memoryRequestFolder({ cwd: folder('fremd'), sessionId: session.id })).allowed], [false, true, false]);
});

test('everybody who asks while two projects are put together waits for the whole, and an edit made in that moment is not lost', async () => {
  const main = folder('haupt'), side = folder('neben'); await save(main, 'h'); for (let n = 0; n < 12; n++) await save(side, 'n' + n);
  const [merged, seen, , edited] = await Promise.all([say(side, 'merge', { project: key(main) }), ids(side), touch(side, 'n1'), api.saveMemory({ id: 'n5', scope: 'project', name: 'Name n5', body: 'ganz neu' }, side)]);
  assert.equal(merged.ok && edited.ok, true); assert.ok([12, 13].includes(seen.length), String(seen.length)); restart(); assert.equal((await ids(main)).length, 13); assert.equal((await api.readMemoryItem('n5', 'project', main)).memory.body, 'ganz neu\n');
});

const body = async (cwd, id) => (await api.readMemoryItem(id, 'project', cwd)).memory?.body.trim();
const bodies = async cwd => (await Promise.all((await ids(cwd)).map(id => body(cwd, id)))).sort();

test('the same two projects put together a second time: the id set aside can be one of ours by now, and no note is lost', async () => {
  for (const gone of [false, true]) {
    const main = folder('haupt'), side = folder('neben'); await save(main, 'gleich', { body: 'haupt' }); await save(side, 'gleich', { body: 'erste' }); await yes(side, 'merge', { project: key(main) }); await yes(side, 'separate', { take: true });
    await save(side, 'gleich', { body: 'zweite' }); if (gone) await api.deleteMemory('gleich', 'project', main);
    const merged = await yes(side, 'merge', { project: key(main) }); restart(); assert.deepEqual([merged.moved, merged.left, await bodies(main)], [2, 0, gone ? ['erste', 'zweite'] : ['erste', 'haupt', 'zweite']], 'target gone meanwhile: ' + gone);
    fs.rmSync(api.paths.memory, { recursive: true }); restart();
  }
});

test('an id set aside earlier never lets a later note from the old folder overwrite another one', async () => {
  const main = folder('haupt'), side = folder('neben'); await save(main, 'gleich', { body: 'haupt' }); await save(side, 'gleich', { body: 'erste' }); await yes(side, 'merge', { project: key(main) });
  await api.deleteMemory('gleich', 'project', main); fs.writeFileSync(path.join(group(side), 'gleich.md'), '---\nname: Aus 3.3\ncreatedAt: 2026-01-01T00:00:00.000Z\nupdatedAt: 2099-01-01T00:00:00.000Z\n---\n\nspaet\n'); restart();
  await ids(main); assert.deepEqual(await bodies(main), ['erste', 'spaet']);
});

test('after separating, a new note under an old id is the one that is switched off or chosen', async () => {
  for (const take of [true, false]) {
    const main = folder('haupt'), side = folder('neben'); await save(main, 'gleich'); await save(side, 'gleich', { body: 'aus neben' }); await yes(side, 'merge', { project: key(main) }); await yes(side, 'separate', { take }); await save(side, 'gleich', { body: 'neu' }); restart(); await ids(side);
    const rows = await api.loadMemoryRegistry(side), entry = api.memorySelectionEntry({ id: 'gleich', scope: 'project' }, key(side)), sent = more => api.eligibleMemoryEntries({ cwd: side, ...more }, rows, side, {}).map(row => row.id);
    assert.equal(entry.id, 'gleich', 'take: ' + take); assert.equal(sent({ memoryExclusions: [entry] }).includes('gleich'), false); assert.deepEqual(sent({ memoriesExplicit: true, memories: [entry] }), ['gleich']);
    fs.rmSync(api.paths.memory, { recursive: true }); restart();
  }
});

test('a waiting card that changes or deletes a note still applies after the note has moved, also under a new id; an edit still makes it stale', async () => {
  const main = folder('haupt'), side = folder('neben'); await save(main, 'gleich', { body: 'haupt' }); await save(main, 'h1'); for (const id of ['gleich', 'aendern', 'weg', 'selbst']) await save(side, id, { body: 'alt ' + id });
  const card = async (...changes) => { const session = await api.createSession({ title: 't', cwd: side }); let made; for (const args of changes) { made = await api.proposeMemoryRevision({ reason: 'weil', ...args }, { sessionId: session.id }); assert.equal(made.ok, true, JSON.stringify(made)); } return [session.id, made.proposalId]; };
  const cards = [[...await card({ id: 'aendern', body: 'neu' }, { id: 'weg', op: 'delete' }), { accept: [0, 1] }], await card({ id: 'gleich', body: 'neu gleich' })], stale = await card({ id: 'selbst', body: 'neu' });
  await yes(side, 'merge', { project: key(main) }); const file = path.join(group(main), 'selbst.md'); fs.writeFileSync(file, read(file).replace('alt selbst', 'von Hand'));
  for (const [sid, id, how] of cards) { assert.equal((await api.replayPendingMemoryProposal(sid)).proposalId, id); const applied = await api.applyMemoryRelationProposal(sid, id, side, how); assert.equal(applied.ok, true, JSON.stringify(applied)); }
  assert.deepEqual([await body(main, 'aendern'), await body(main, 'weg'), await body(main, other(side)), await body(main, 'gleich')], ['neu', undefined, 'neu gleich', 'haupt']);
  assert.equal((await api.applyMemoryRelationProposal(stale[0], stale[1], side)).errorCode, 'memory.proposal_stale'); assert.equal(await body(main, 'selbst'), 'von Hand');
});

test('what was stored with the key of the project still holds after its first folder has left', async () => {
  const main = folder('haupt'), side = folder('neben'); await save(main, 'gleich', { body: 'haupt' }); await save(main, 'h1'); await save(side, 'gleich', { body: 'neben' }); await yes(side, 'merge', { project: key(main) });
  const entry = api.memorySelectionEntry({ id: 'gleich', scope: 'project' }, key(side)); assert.equal(entry.projectKey, key(main));
  const session = await api.createSession({ title: 't', cwd: side }), card = await api.commitToolMemoryProposal(session.id, 1, side, { kind: 'relation_propose', relationType: 'supersedes', from: 'gleich', to: 'h1', scope: 'project', note: 'n', reason: 'r' }, 'k', 's');
  await yes(main, 'separate'); restart(); const rows = await api.loadMemoryRegistry(side);
  assert.deepEqual(api.eligibleMemoryEntries({ cwd: side, memoriesExplicit: true, memories: [entry] }, rows, side, {}).map(row => row.id), ['gleich']);
  assert.equal((await api.replayPendingMemoryProposal(session.id)).proposalId, card.proposalId); const applied = await api.applyMemoryRelationProposal(session.id, card.proposalId, side); assert.equal(applied.ok, true, JSON.stringify(applied)); assert.deepEqual(await replaced(side), ['project:h1']);
});

test('a folder that has turned away from its old notes: what 3.3 writes there later comes to its own project', async () => {
  const note = (cwd, id) => fs.writeFileSync(path.join(group(cwd), id + '.md'), '---\nname: ' + id + '\ncreatedAt: 2026-01-01T00:00:00.000Z\n---\n\nText\n');
  for (const how of ['separate', 'fresh']) {
    const main = folder('haupt'), side = folder('neben'); await save(main, 'm'); await yes(side, 'join', { project: key(main) }); await save(side, 's');
    await yes(main, how, how === 'separate' ? { take: true } : {});
    const far = folder('fern'); await save(far, 'gebracht'); assert.equal((await api.migrateMemory('gebracht', key(far), side)).ok, true);   // by hand, without a word about a folder: it stays
    await save(side, 'spaeter'); note(main, 'neu33'); restart();
    const mine = how === 'separate' ? ['m', 'neu33'] : ['neu33']; assert.deepEqual(await ids(main), mine, how); assert.deepEqual(await ids(side), how === 'separate' ? ['gebracht', 's', 'spaeter'] : ['gebracht', 'm', 's', 'spaeter'], how);
    const shown = await api.describeMemoryFolder(main); assert.deepEqual([shown.hint, shown.late], ['late', 1], how); await yes(main, 'dismiss'); assert.equal((await api.describeMemoryFolder(main)).late, 0); restart(); assert.deepEqual(await ids(main), mine);
    fs.rmSync(api.paths.memory, { recursive: true }); restart();
  }
});

test('a first folder that was separated and then uses another project: what 3.3 writes at its address goes there', async () => {
  const main = folder('haupt'), side = folder('neben'), third = folder('dritter'); await save(third, 'd'); await save(main, 'm'); await yes(side, 'join', { project: key(main) }); await yes(main, 'separate'); await yes(main, 'join', { project: key(third) });
  fs.writeFileSync(path.join(group(main), 'neu33.md'), '---\nname: neu33\ncreatedAt: 2026-01-01T00:00:00.000Z\n---\n\nText\n'); restart(); assert.deepEqual([await ids(main), await ids(side)], [['d', 'neu33'], ['m']]);
});

test('a note that 3.4 saved for the folders that stayed does not move away after 3.3 has edited it', async () => {
  for (const how of ['separate', 'fresh']) {
    const main = folder('haupt'), side = folder('neben'); await save(main, 'm'); await yes(side, 'join', { project: key(main) });
    await yes(main, how, how === 'separate' ? { take: false } : {}); await save(side, 'spaeter'); assert.match(read(path.join(group(main), 'spaeter.md')), /folder:/);
    fs.writeFileSync(path.join(group(main), 'spaeter.md'), read(path.join(group(main), 'spaeter.md')).replace(/^folder: .*\r?\n/m, '').replace('Text spaeter', 'in 3.3'));   // 3.3 drops the line it does not know
    restart(); assert.deepEqual([await ids(main), await ids(side)], [[], ['m', 'spaeter']], how);
    fs.rmSync(api.paths.memory, { recursive: true }); restart();
  }
});

test('a folder that was separated and renamed again does not join the old project by itself', async () => {
  const first = folder('A'); await save(first, 'alt'); await ids(first); const second = path.join(at, 'A_1'); fs.renameSync(first, second);
  assert.deepEqual(await ids(second), ['alt']); await yes(second, 'separate'); assert.deepEqual(await ids(second), []);
  const third = path.join(at, 'A_2'); fs.renameSync(second, third); restart(); assert.deepEqual([await ids(third), (await api.describeMemoryFolder(third)).hint], [[], 'new']);
  // What was noted after the separation goes with the folder through the next renaming.
  const fourth = path.join(at, 'A_3'); await save(third, 'neu'); await ids(third); fs.renameSync(third, fourth); restart(); assert.deepEqual(await ids(fourth), ['neu']);
  await yes(fourth, 'separate'); const fifth = path.join(at, 'A_4'); fs.renameSync(fourth, fifth); restart(); assert.deepEqual(await ids(fifth), []);
});
test('a checkout that was separated and then moved is not joined to its repository again', async () => {
  const main = folder('repo'), copy = folder('kopie'); await save(main, 'eins'); worktree(main, copy, 'kopie'); restart(); assert.deepEqual(await ids(copy), ['eins']); await yes(copy, 'separate');
  const moved = path.join(at, 'woanders'); fs.renameSync(copy, moved); fs.writeFileSync(path.join(main, '.git', 'worktrees', 'kopie', 'gitdir'), path.join(moved, '.git').replace(/\\/g, '/') + '\n'); restart();
  assert.deepEqual(await ids(moved), []);
});
test('choosing a project again after separating holds through the next renaming', async () => {
  const first = folder('A'); await save(first, 'alt'); await ids(first); const second = path.join(at, 'A_1'); fs.renameSync(first, second); await ids(second); await yes(second, 'separate');
  const third = path.join(at, 'A_2'); fs.renameSync(second, third); restart(); assert.deepEqual(await ids(third), []); await yes(third, 'join', { project: key(first) });
  const fourth = path.join(at, 'A_3'); fs.renameSync(third, fourth); restart(); assert.deepEqual(await ids(fourth), ['alt']);
});
test('an earlier name stays past when another folder later moves the notes that lie under it', async () => {
  const first = folder('A'), other = folder('C'), far = folder('D'); await save(first, 'alt'); await ids(first); await yes(other, 'join', { project: key(first) }); await save(far, 'fern');
  const second = path.join(at, 'A_1'); fs.renameSync(first, second); await ids(second); await yes(second, 'separate'); await yes(other, 'merge', { project: key(far) });
  const third = path.join(at, 'A_2'); fs.renameSync(second, third); restart(); assert.deepEqual(await ids(third), []);
});
const rename = (from, name) => { const to = path.join(at, name); fs.renameSync(from, to); return to; };
test('an address the folder stands at again is not past: its notes follow the next renaming', async () => {
  for (const settled of ['with notes', 'empty']) {
    let here = folder('A'); if (settled === 'with notes') await save(here, 'alt'); else { await save(here, 'weg'); await api.deleteMemory('weg', 'project', here); } await ids(here);
    here = rename(here, 'B'); await ids(here); if (settled === 'with notes') await yes(here, 'separate'); else await yes(here, 'fresh');
    here = rename(here, 'A'); await save(here, 'neu'); const mine = await ids(here); here = rename(here, 'C'); restart(); assert.deepEqual(await ids(here), mine, settled);
    fs.rmSync(here, { recursive: true }); fs.rmSync(api.paths.memory, { recursive: true }); restart();
  }
});
test('what the person declined at an address the folder returned to is not taken by itself later', async () => {
  let here = folder('A'); await save(here, 'alt'); await ids(here); here = rename(here, 'B'); await ids(here); await yes(here, 'separate'); await save(here, 'bei-b');
  here = rename(here, 'A'); await api.describeMemoryFolder(here); await yes(here, 'dismiss'); here = rename(here, 'C'); restart(); assert.deepEqual(await ids(here), []);
});
test('an address that still leads to the folder is not past', async t => {
  const real = folder('A'), link = path.join(at, 'J'); await save(real, 'alt'); await ids(real); try { fs.symlinkSync(real, link, 'junction'); } catch { return t.skip('no links here'); }
  await ids(link); await yes(link, 'separate'); fs.rmSync(link, { recursive: false, force: true }); const moved = rename(real, 'A2'); restart(); assert.deepEqual(await ids(moved), ['alt']);
});
test('"go on with these notes" holds through the next renaming', async () => {
  const other = folder('D'), here = folder('A'); await save(other, 'fremd'); await ids(other); await save(here, 'alt'); await ids(here);
  fs.rmSync(here, { recursive: true }); rename(other, 'A'); restart(); assert.equal((await api.describeMemoryFolder(here)).hint, 'replaced'); await yes(here, 'keep');
  const moved = rename(here, 'E'); restart(); assert.deepEqual(await ids(moved), ['alt']);
});
test('a note that is being saved while the folder separates goes with the folder', async () => {
  const main = folder('haupt'), side = folder('neben'); await save(main, 'm'); await yes(side, 'join', { project: key(main) });
  // Between choosing where to write and writing: the save looks at what stands there under this id.
  let during = true;
  const restore = api.__eval(`wrap => { const made = memoryBodyStore; memoryBodyStore = (dir, id, more) => wrap(made(dir, id, more), id); return () => { memoryBodyStore = made; }; }`)(
    (store, id) => (id !== 'eben' ? store : { read: async () => { if (during) { during = false; await yes(main, 'separate', { take: false }); } return store.read(); }, write: text => store.write(text) }));
  try { await save(main, 'eben'); } finally { restore(); }
  assert.equal(during, false); restart(); assert.deepEqual([await ids(main), await ids(side)], [['eben'], ['m']]);
});
