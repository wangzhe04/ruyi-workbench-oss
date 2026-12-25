'use strict';
// The records of the migration centre: the log of what was changed, the earlier versions of skills and settings files, and the
// note in a copied skill. What happens to them when a version is missing, the disk is full, a file is damaged, two changes fall
// into the same millisecond or the program is killed. Real functions of the program on an invented home and data folder.
// The ordinary way (copy, update, undo, edited copies) is in migration-center.e2e.js, paths of moved data in skill-undo-moved-data.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 迁移-'))); Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const programs = [], start = () => {      // a new start of the program: nothing is left but the files
  const api = require('../lib/server-internals').loadServerInternals(['paths', 'MigrationHooks', 'loadSkillRegistry', 'readEnabledSkill', 'resolveEnabledSkillEntries', 'flushWorkbenchLogs'], { withEval: true });
  api.__eval('getCapabilities = async () => null'); programs.push(api); return api;      // what is installed on this computer does not matter here
};
let api = start(); const clock = Date.now, HOME = path.join(root, 'home'), LOGS = path.join(api.paths.data, 'migrations'), SETTINGS = path.join(HOME, '.claude.json'), OLD = path.join(root, 'früher', 'Ruyi-v1');
const test = (name, options, body = options) => runner.test(name, { timeout: 120000, ...(body === options ? {} : options) }, body);     // only so that a broken program fails here instead of hanging
runner.beforeEach(() => { for (const dir of [LOGS, api.paths.skills, path.join(HOME, '.codex'), SETTINGS]) fs.rmSync(dir, { recursive: true, force: true }); for (const name of fs.readdirSync(HOME)) if (name.startsWith('.claude.json.')) fs.rmSync(path.join(HOME, name)); });
runner.afterEach(() => { watch = null; Date.now = clock; });
runner.after(async () => { for (const program of programs) await program.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

// ---- the disk: `watch(call, target, source)` hears of every call before it is made and can hold it or make it fail
let watch = null;
for (const [name, target, from] of [['readFile', 0], ['readdir', 0], ['writeFile', 0], ['copyFile', 1, 0], ['rename', 1, 0]]) { const call = fsp[name]; fsp[name] = async (...args) => { if (watch) await watch(name, String(args[target]), String(args[from])); return call(...args); }; }
const refuse = code => { throw Object.assign(Error('invented: ' + code), { code }); };
const during = async (seen, work) => { watch = seen; try { return await work(); } finally { watch = null; } };

// ---- skills: `other` is the folder of the other program, `skill` the copy that belongs to the user
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const skill = (id, ...rest) => path.join(api.paths.skills, id, ...rest), text = id => { try { return fs.readFileSync(skill(id, 'SKILL.md'), 'utf8'); } catch { return null; } };
const other = (id, files) => { const dir = path.join(HOME, '.codex', 'skills', id); fs.rmSync(dir, { recursive: true, force: true }); for (const [name, body] of Object.entries(typeof files === 'string' ? { 'SKILL.md': files } : files)) put(path.join(dir, name), body); };
const copy = (ids, more) => api.MigrationHooks.copySkills({ keys: ids.map(id => 'codex:' + id), ...more }), undo = id => api.MigrationHooks.undo(id ? { id } : {});
const says = (answer, expected, name) => assert.deepEqual(Object.fromEntries(Object.keys(expected).map(key => [key, answer[key]])), expected, name), UNSURE = { ok: false, error: 'result-unavailable', status: 503, operationMayHaveExecuted: true, resultUnavailable: true, retry: false };
const outcomes = answer => Object.fromEntries(answer.results.map(row => [row.id, row.reason || row.outcome]));
async function updated(ids, files = 'neu') { for (const id of ids) other(id, 'alt'); assert.equal((await copy(ids)).copied, ids.length); for (const id of ids) other(id, files); return copy(ids); }     // every skill copied, changed over there and copied again
const version = (stamp, id) => path.join(LOGS, 'skill-backups', stamp, id), log = id => fs.readFileSync(path.join(LOGS, id + '.json'), 'utf8'), logs = () => { try { return fs.readdirSync(LOGS).filter(name => name.endsWith('.json')).sort(); } catch { return []; } };
const leftovers = () => fs.readdirSync(api.paths.skills).filter(name => name.startsWith('.'));
function tree(dir, rel = '') {      // everything in a folder: names, bytes, dates of the files, empty folders, links
  if (!rel && !fs.existsSync(dir)) return 'there is no such folder'; return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap(row => { const name = rel ? rel + '/' + row.name : row.name, stat = fs.lstatSync(path.join(dir, name)); return row.isDirectory() ? [[name + '/'], ...tree(dir, name)] : row.isSymbolicLink() ? [[name + ' ->', fs.readlinkSync(path.join(dir, name))]] : [[name, stat.size, stat.mtimeMs, stat.size < 1e6 ? fs.readFileSync(path.join(dir, name), 'latin1') : '']]; }).sort((a, b) => a[0] < b[0] ? -1 : 1);
}

// ---- a settings file of another program with an entry that leads into an old folder of Ruyi
const settings = () => JSON.parse(fs.readFileSync(SETTINGS, 'utf8')), kept = () => fs.readdirSync(HOME).filter(name => name.startsWith('.claude.json.')).sort();
function pointsToOld(server = {}) {
  put(path.join(OLD, 'app', 'server.js'), '//'); put(path.join(OLD, 'package.json'), JSON.stringify({ name: 'ruyi-workbench', version: '1.0.0' })); put(path.join(OLD, 'Start-Workbench.cmd'), '');
  put(SETTINGS, JSON.stringify({ mcpServers: { bridge: { command: 'node', args: [path.join(OLD, 'app', 'server.js')], ...server } }, theme: 'dunkel' })); return fs.readFileSync(SETTINGS, 'utf8');
}
const repair = async () => { const { refs } = await api.MigrationHooks.scan(); assert.equal(refs.length, 1); return (await api.MigrationHooks.apply({ rewriteRefs: [refs[0].id] })).refs; };

test('undo while the earlier version of a skill is missing: the present skill stays, the undo stays possible, and after the version is back only the rest is done', async () => {
  const { id } = await updated(['eins', 'zwei']), away = path.join(root, 'weggelegt'); fs.renameSync(version(id, 'zwei'), away);
  const first = await undo(id); says(first, { ok: false, error: 'undo-incomplete', status: 500, restored: 1 }); assert.equal(first.failed.length, 1);
  assert.deepEqual([text('eins'), text('zwei')], ['alt', 'neu']); assert.match(first.failed[0].file, /zwei$/);
  put(skill('eins', 'SKILL.md'), 'von mir'); fs.mkdirSync(path.dirname(version(id, 'zwei')), { recursive: true }); fs.renameSync(away, version(id, 'zwei')); api = start();
  assert.equal((await api.MigrationHooks.scan()).lastMigration.id, id, 'still offered'); const second = await undo(id);
  says(second, { ok: true, restored: 1, skipped: 0 }); assert.deepEqual([text('eins'), text('zwei')], ['von mir', 'alt']);
});

test('an undo that another program broke off between its two renames can be repeated at once: the next click brings the earlier version back, and none closes the undo as done while the skill is away', async () => {
  const { id } = await updated(['halten']); let held = 0;
  // The earlier version cannot come in, and the present one cannot go back: another program holds the place.
  const first = await during((call, to) => { if (call === 'rename' && to === skill('halten')) { held++; refuse('EPERM'); } }, () => undo(id));
  says(first, { ok: false, error: 'undo-incomplete', restored: 0 }); assert.ok(held >= 2); assert.equal(text('halten'), null, 'this is the state in question: the skill is away');
  // Still held at the second click: again not done, and the undo stays open.
  const still = await during((call, to) => call === 'rename' && to === skill('halten') && refuse('EPERM'), () => undo(id)); says(still, { ok: false, error: 'undo-incomplete', restored: 0 }); assert.equal(still.failed.length, 1); assert.equal(text('halten'), null);
  assert.equal((await api.MigrationHooks.scan()).lastMigration.id, id, 'still offered');
  const second = await undo(id); says(second, { ok: true, restored: 1, skipped: 0 }); assert.equal(second.skills.at(-1).outcome, 'restored-previous'); assert.equal(text('halten'), 'alt');
  assert.deepEqual(fs.readdirSync(api.paths.skills).filter(name => name.startsWith('.ruyi-copy-')), []);
});

test('an update of a skill that fails at any step leaves the skill as it was, and the other skills are still copied', async () => {
  other('davor', 'x'); other('danach', 'x'); await updated(['wichtig'], { 'SKILL.md': 'neu', 'b.md': 'neu' }).then(answer => undo(answer.id)); put(skill('wichtig', 'mein.md'), 'meins'); const before = tree(skill('wichtig'));
  const steps = { 'no room for the files': (call, to) => call === 'copyFile' && to.endsWith('b.md') && refuse('ENOSPC'), 'no room for the note': (call, to) => call === 'writeFile' && to.includes('.ruyi-import.json') && refuse('ENOSPC'),
    'the skill is in use': (call, to, from) => call === 'rename' && from === skill('wichtig') && refuse('EBUSY'), 'the new one cannot be put in place': (call, to, from) => call === 'rename' && to === skill('wichtig') && !from.startsWith(LOGS) && refuse('EPERM') };
  for (const [name, step] of Object.entries(steps)) {
    for (const id of ['davor', 'danach']) fs.rmSync(skill(id), { recursive: true, force: true }); let met = 0;
    const answer = await during((call, to, from) => { try { step(call, /davor|danach/.test(to) ? '' : to, from); } catch (error) { met++; throw error; } }, () => copy(['davor', 'wichtig', 'danach'], { overwrite: true })); assert.ok(met, name + ': this step was not reached');
    assert.deepEqual(outcomes(answer), { davor: 'created', wichtig: 'copy-failed', danach: 'created' }, name); says(answer, { ok: true, copied: 2 }, name);
    assert.deepEqual(tree(skill('wichtig')), before, name); assert.deepEqual(leftovers(), [], name); assert.deepEqual(JSON.parse(log(answer.id)).files.map(row => row.items[0].id), ['davor', 'danach'], name);
  }
});

test('an update that can be neither finished nor taken back is called unsure, not failed: the earlier version lies whole in the backup folder and is back after the next start or undo, and what was copied before can be undone', async () => {
  const reasons = { 'put back refused': (call, to) => to === skill('mitte') && refuse('EBUSY'), 'somebody else made a folder there': (call, to, from) => { if (to !== skill('mitte') || from.startsWith(LOGS)) return; put(skill('mitte', 'fremd.txt'), 'fremd'); refuse('EEXIST'); } };
  for (const [name, reason] of Object.entries(reasons)) {
    await updated(['mitte']); other('mitte', 'noch neuer'); other('vorher', 'x'); other('nachher', 'x'); const before = tree(skill('mitte'));
    const answer = await during((call, ...paths) => call === 'rename' && reason(call, ...paths), () => copy(['vorher', 'mitte', 'nachher']));
    assert.deepEqual(outcomes(answer), { vorher: 'created', mitte: 'uncertain' }, name); says(answer, { ...UNSURE, copied: 1 }, name);
    assert.deepEqual(tree(version(answer.id, 'mitte')), before, name); assert.equal(leftovers().length, 1, name + ': what the next start goes by'); assert.equal(text('mitte'), null); assert.equal(text('nachher'), null, 'not tried any more');
    if (name !== 'put back refused') assert.deepEqual(fs.readdirSync(skill('mitte')), ['fremd.txt']);
    says(await undo(answer.id), { ok: true, restored: 1 }, name + ': undo of what was copied before'); assert.equal(text('vorher'), null);
    // An undo and the next start put the earlier version back into its place, unless somebody else is there.
    assert.deepEqual(tree(name === 'put back refused' ? skill('mitte') : version(answer.id, 'mitte')), before, name + ': after the undo'); await api.MigrationHooks.recover(); assert.deepEqual(tree(name === 'put back refused' ? skill('mitte') : version(answer.id, 'mitte')), before, name + ': after the next start'); assert.deepEqual(leftovers(), [], name); if (name !== 'put back refused') assert.deepEqual(fs.readdirSync(skill('mitte')), ['fremd.txt']); fs.rmSync(skill('mitte'), { recursive: true, force: true });
  }
});

test('a full disk when the log of a copy is written: the answer names what was copied and says not to repeat it, and a repeated copy does nothing twice', async () => {
  other('voll', 'inhalt'); let met = 0, copied = 0;
  const answer = await during((call, to) => { if (call === 'copyFile') copied++; if (call === 'writeFile' && path.dirname(to) === LOGS) { met++; refuse('ENOSPC'); } }, () => copy(['voll'])); assert.ok(met);
  says(answer, { ...UNSURE, copied: 1 }); assert.equal(copied, 1, 'files that were copied'); assert.deepEqual(outcomes(answer), { voll: 'created' });
  assert.equal(text('voll'), 'inhalt'); assert.deepEqual(logs(), []); assert.deepEqual(outcomes(await copy(['voll'])), { voll: 'already-copied' });
});

test('a full disk when the log of an undo is written: the answer says what was put back, and undoing once more changes neither skill nor settings file', async () => {
  const before = pointsToOld(), full = (call, to) => { if (call === 'writeFile' && path.dirname(to) === LOGS) refuse('ENOSPC'); };
  const changes = { skill: [(await updated(['platz'])).id, () => text('platz'), 'alt'], settings: [(await repair()).id, () => JSON.stringify(settings()), before] };
  for (const [name, [id, now, earlier]] of Object.entries(changes)) {
    assert.notEqual(now(), earlier, name); const written = log(id), answer = await during(full, () => undo(id));
    says(answer, { ...UNSURE, restored: 1 }, name); assert.equal(now(), earlier, name); assert.equal(log(id), written, name + ': the log is still the old one, not half of a new one');
    const again = await undo(id); says(again, { ok: true, restored: 0 }, name); assert.equal(now(), earlier, name); assert.equal((await undo(id)).error, 'already-undone', name);
  }
});

test('changes in the same millisecond, also after a restart, never share a log or a folder of earlier versions, and each is undone by itself', async () => {
  const time = Date.parse('2027-03-04T05:06:07.008Z'), stamp = more => new Date(time + more).toISOString().replace(/[:.]/g, '-'); for (const id of ['a', 'b', 'c']) other(id, 'alt');
  api = start(); Date.now = () => time;      // a fresh program: one that has already written logs goes on from its last time when the clock says less
  const ids = [(await copy(['a'])).id, (await copy(['b', 'c'])).id]; other('c', 'neu');
  put(path.join(version(stamp(2), 'c'), 'SKILL.md'), 'von einer Änderung ohne Protokoll'); api = start(); ids.push((await copy(['c'])).id); Date.now = clock;
  assert.deepEqual(ids, [stamp(0), stamp(1), stamp(3)]); assert.deepEqual(logs(), ids.map(id => id + '.json')); assert.equal(fs.readFileSync(path.join(version(stamp(2), 'c'), 'SKILL.md'), 'utf8'), 'von einer Änderung ohne Protokoll');
  assert.equal((await undo(ids[0])).restored, 1); assert.deepEqual(['a', 'b', 'c'].map(text), [null, 'alt', 'neu']); assert.equal((await undo(ids[2])).restored, 1); assert.deepEqual(['a', 'b', 'c'].map(text), [null, 'alt', 'alt']);
});

test('the kept copy of a settings file is never written over by a later change of the same time: that change is refused and the file stays as it is', async () => {
  const before = pointsToOld(), time = Date.parse('2027-05-06T07:08:09.010Z'), earlier = '.claude.json.bak-ruyi-migrate-2027-05-06T07-08-09-010Z'; put(path.join(HOME, earlier), 'die erste Fassung');
  api = start(); Date.now = () => time; const refused = await repair(); says(refused, { ok: false, error: 'nothing-applied' }); assert.equal(refused.failures.length, 1); assert.equal(fs.readFileSync(SETTINGS, 'utf8'), before); assert.deepEqual([kept(), logs()], [[earlier], []]);
  const answer = await repair(); assert.equal(answer.ok, true); assert.notEqual(settings().mcpServers.bridge.args[0], JSON.parse(before).mcpServers.bridge.args[0]); assert.equal(kept().length, 2);
  assert.deepEqual(kept().map(name => fs.readFileSync(path.join(HOME, name), 'utf8')), ['die erste Fassung', before]);
});

test('a damaged or half-written log hides only itself: the newest readable change is offered and undone, a much older one still can be, and the damaged file is not touched', async () => {
  const id = i => '2027-01-01T00-00-' + String(i).padStart(2, '0') + '-000Z', servers = command => Object.fromEntries(Array.from({ length: 25 }, (_, i) => ['s' + i, { command }])); put(SETTINGS, JSON.stringify({ mcpServers: servers('neu') }));
  for (let i = 0; i < 25; i++) put(path.join(LOGS, id(i) + '.json'), JSON.stringify({ schema: 1, id: id(i), createdAt: '2027-01-01', files: [{ file: SETTINGS, kind: 'json', items: [{ serverId: 's' + i, container: ['mcpServers'], changes: [{ field: 'command', from: 'alt', to: 'neu' }] }] }] }));
  const whole = log(id(24)), damaged = { [id(25)]: whole.slice(0, 90), [id(26)]: '', [id(27)]: '\0'.repeat(400), [id(28)]: 'null', [id(29)]: JSON.stringify({ ...JSON.parse(whole), schema: 2, id: id(29) }) };
  for (const [name, body] of Object.entries(damaged)) put(path.join(LOGS, name + '.json'), body); put(path.join(LOGS, id(30) + '.json.4711.abcdef01.tmp'), whole); put(path.join(LOGS, 'Notiz.json'), whole); fs.mkdirSync(path.join(LOGS, id(31) + '.json'));
  const restored = () => Object.entries(settings().mcpServers).filter(([, server]) => server.command === 'alt').map(([name]) => name);
  assert.equal((await api.MigrationHooks.scan()).lastMigration.id, id(24)); assert.deepEqual([(await undo()).id, restored()], [id(24), ['s24']]); assert.deepEqual([(await undo()).id, restored()], [id(23), ['s23', 's24']]);
  says(await undo(id(11)), { ok: true, id: id(11), restored: 1 }, 'fifteen changes back'); assert.deepEqual(restored(), ['s11', 's23', 's24']); for (const [name, body] of Object.entries(damaged)) assert.equal(log(name), body, name);
});

test('a copied skill whose note is damaged counts as the user\'s own: it stays in the list, is never written over and no undo deletes it; with the note repaired it is a copy again', async () => {
  const damage = { cut: note => note.slice(0, 70), empty: () => '', stranger: note => note.replace('"codex"', '"unknown"'), later: note => note.replace('"schema": 1', '"schema": 2'), huge: note => JSON.stringify({ ...JSON.parse(note), sourcePath: 'x'.repeat(20000) }), folder: null, gone: undefined }, ids = Object.keys(damage), notes = {};
  for (const id of ids) other(id, 'alt'); const { id } = await copy(ids);
  for (const id of ids) { const file = skill(id, '.ruyi-import.json'); notes[id] = fs.readFileSync(file, 'utf8'); fs.rmSync(file); if (damage[id]) fs.writeFileSync(file, damage[id](notes[id])); else if (damage[id] === null) fs.mkdirSync(file); other(id, 'neu'); }
  const before = tree(api.paths.skills), rows = Object.fromEntries((await api.MigrationHooks.scan()).skills.map(row => [row.id, row])), list = new Map((await api.loadSkillRegistry('', {}, null)).filter(row => row.kind === 'skill').map(row => [row.id, row]));
  for (const id of ids) { assert.deepEqual([rows[id].status, rows[id].conflictWith], ['conflict', 'user'], id); assert.deepEqual([list.get(id).source, list.get(id).copiedFrom], ['user', undefined], id); }
  assert.deepEqual(outcomes(await copy(ids, { overwrite: true })), Object.fromEntries(ids.map(id => [id, 'conflict']))); const answer = await undo(id); says(answer, { ok: true, restored: 0, skipped: ids.length }); assert.deepEqual(tree(api.paths.skills), before);
  for (const id of ids) { fs.rmSync(skill(id, '.ruyi-import.json'), { recursive: true, force: true }); fs.writeFileSync(skill(id, '.ruyi-import.json'), notes[id]); } assert.deepEqual(outcomes(await copy(ids)), Object.fromEntries(ids.map(id => [id, 'updated'])));
});

test('log and note are plain readable text, as every 3.x program wrote them, and a removed entry of several megabytes comes back whole', async () => {
  const before = pointsToOld({ args: [path.join(OLD, 'gibt es nicht mehr.js')], env: { LANG: '汉字😀'.repeat(300000) } }), { id } = await repair(); assert.equal(settings().mcpServers.bridge, undefined);
  assert.ok(log(id).length > 1.2e6); assert.equal(log(id), JSON.stringify(JSON.parse(log(id)), null, 2)); says(await undo(id), { ok: true, restored: 1 }, 'undo from a long log'); assert.ok(JSON.stringify(settings()) === before, 'the entry is complete again');
  other('klar', 'x'); const copied = await copy(['klar']), note = fs.readFileSync(skill('klar', '.ruyi-import.json'), 'utf8'), { importedAt, sourceTreeHash, copyTreeHash, ...rest } = JSON.parse(note);
  assert.equal(note, JSON.stringify(JSON.parse(note), null, 2) + '\n'); assert.deepEqual(rest, { schema: 1, source: 'codex', sourcePath: path.join(HOME, '.codex', 'skills', 'klar'), plugin: '' }); assert.deepEqual([JSON.parse(log(copied.id)).files[0].items[0].copyTreeHash, sourceTreeHash], [copyTreeHash, copyTreeHash]); assert.ok(Date.parse(importedAt));
});

// A version that the user changed, with things in it that a copy file by file would lose or refuse.
async function ownVersion(id) {
  other(id, 'alt'); await copy([id]); put(skill(id, 'SKILL.md'), 'alt und meins'); put(skill(id, 'unter', 'bild.bin'), Buffer.from([0, 255, 13, 10, 128, 42])); fs.mkdirSync(skill(id, '空'));
  put(skill(id, 'archive'), '{"mein":"Archiv"}\n'); put(skill(id, 'intent'), 'meine Absicht'); put(skill(id, '.verborgen'), ''); fs.utimesSync(skill(id, 'SKILL.md'), 1e9, 1e9); put(path.join(root, 'anderswo', 'x.txt'), 'x'); fs.symlinkSync(path.join(root, 'anderswo'), skill(id, 'Verweis'), 'junction'); other(id, 'neu');
}
test('replacing a skill that the user changed keeps every byte, date, link and empty folder of it, also of one that is too big to be copied, and undo brings exactly that back', async () => {
  await ownVersion('gross'); const big = fs.openSync(skill('gross', 'film.bin'), 'w'); fs.writeSync(big, Buffer.from([255, 0, 128]), 0, 3, 21 * 1024 * 1024); fs.closeSync(big); const before = tree(skill('gross'));
  const answer = await copy(['gross'], { overwrite: true }); assert.deepEqual(outcomes(answer), { gross: 'updated' }); assert.equal(text('gross'), 'neu'); assert.deepEqual(tree(version(answer.id, 'gross')), before); assert.deepEqual(fs.readdirSync(skill('gross')).sort(), ['.ruyi-import.json', 'SKILL.md']);
  assert.equal((await undo(answer.id)).skills[0].outcome, 'restored-previous'); assert.deepEqual(tree(skill('gross')), before); assert.deepEqual(fs.readdirSync(path.join(root, 'anderswo')), ['x.txt']);
});
test('replacing a skill also keeps what Windows stores beside its files and folders (alternate streams)', { skip: process.platform !== 'win32' && 'only NTFS has alternate streams' }, async () => {
  await ownVersion('strom'); const streams = { [skill('strom')]: 'am Ordner', [skill('strom', 'unter')]: 'am Unterordner', [skill('strom', 'SKILL.md')]: 'an der Datei' }; for (const [file, body] of Object.entries(streams)) fs.writeFileSync(file + ':meins', body);
  const answer = await copy(['strom'], { overwrite: true }); assert.deepEqual(outcomes(answer), { strom: 'updated' }); assert.equal((await undo(answer.id)).restored, 1); assert.equal(text('strom'), 'alt und meins');
  const stream = file => { try { return fs.readFileSync(file + ':meins', 'utf8'); } catch (error) { return error.code; } }; assert.deepEqual(Object.fromEntries(Object.keys(streams).map(file => [file, stream(file)])), streams);
});

// `look(true)` asks as chat and page do, `look(false)` without waiting for a running change: what would be seen in between
const enabled = { session: { skills: [{ id: 'wach', source: 'user' }] }, config: {} }, look = (waits, now = api) => Promise.all([now.loadSkillRegistry('', {}, null, !waits), now.readEnabledSkill({ id: 'wach' }, enabled, !waits)]).then(([list, read]) => [list.find(row => row.id === 'wach')?.source, read.ok && read.content]);
function gate(at) { let opened, reached; const open = new Promise(resolve => { opened = resolve; }), there = new Promise(resolve => { reached = resolve; }); return { there, open: opened, seen: async (...call) => { if (!at?.(...call)) return; at = null; reached(); await open; } }; }
test('whoever lists or reads skills while one is being replaced or undone waits for it, and never finds the skill missing or that of the other program instead', async () => {
  const { id } = await updated(['wach']); await undo(id); let last;
  for (const [name, change, after] of [['update', () => copy(['wach']), 'neu'], ['undo', () => undo(last), 'alt']]) {
    const held = gate((call, to) => call === 'rename' && to === skill('wach')); watch = held.seen; const changing = change(); await Promise.race([held.there, changing]);
    const waiting = look(true), between = await look(false); assert.deepEqual(between, ['codex', false], name + ': the moment in which the skill is not there'); held.open(); last = (await changing).id; assert.deepEqual(await waiting, ['user', after], name);
  }
});
test('a skill that is being read when an update comes is read to its end from the earlier version: text and list of files belong together', async () => {
  other('wach', { 'SKILL.md': 'alt', 'alt.md': '1' }); await copy(['wach']); other('wach', { 'SKILL.md': 'neu', 'neu.md': '1' }); let reads = 0;      // read once for the list of skills, then its files are listed, then it is read for the answer
  const held = gate((call, file) => call === 'readFile' && file === skill('wach', 'SKILL.md') && ++reads === 2); watch = held.seen; const reading = api.readEnabledSkill({ id: 'wach' }, enabled); await Promise.race([held.there, reading]); assert.equal(reads, 2, 'held before the reading for the answer');
  const changing = copy(['wach']); await Promise.race([changing, (async () => { for (let i = 0; i < 4; i++) await look(false); })()]);      // long enough for a copy that does not wait
  held.open(); const { content, files = [] } = await reading; assert.deepEqual([content, files.filter(name => name !== '.ruyi-import.json').sort()], ['alt', ['SKILL.md', 'alt.md']]); assert.equal((await changing).copied, 1); assert.equal(text('wach'), 'neu');
});

test('skills that cannot be read do not stop a message: a locked folder costs only its own skills, without the whole list the message goes out with none, and later they are back', async () => {
  other('fremd', 'x'); put(skill('eigen', 'SKILL.md'), 'x'); const session = { skills: [{ id: 'eigen', source: 'user' }, { id: 'fremd', source: 'codex' }] }, sent = async () => (await api.resolveEnabledSkillEntries(session, {}, '', null)).map(row => row.id); assert.deepEqual(await sent(), ['eigen', 'fremd']); let met = 0;
  assert.deepEqual(await during((call, dir) => { if (call === 'readdir' && dir === api.paths.skills) { met++; refuse('EACCES'); } }, sent), ['fremd'], 'the folder is locked'); assert.ok(met);
  const hooks = api.MigrationHooks, { withSkillRead } = hooks; hooks.withSkillRead = async () => { met = 0; refuse('EACCES'); }; try { assert.deepEqual(await sent(), [], 'there is no list at all'); } finally { hooks.withSkillRead = withSkillRead; } assert.equal(met, 0); assert.deepEqual(await sent(), ['eigen', 'fremd'], 'later');
});

test('the program is killed while a skill is copied or replaced: after the next start no half copy is listed, the earlier version is not lost, and the next copy completes it and clears up', async () => {
  const files = { 'SKILL.md': 'neu', 'b.md': 'neu', 'unter/c.md': 'neu' }, cuts = { 'between the files': ['erst', (call, to) => call === 'copyFile' && to.endsWith('b.md')], 'before the note': ['alt', (call, to) => call === 'writeFile' && to.includes('.ruyi-import.json')], 'between old and new': ['alt', (call, to) => call === 'rename' && to === skill('alt')] };
  for (const [name, [id, cut]] of Object.entries(cuts)) {
    await updated(['alt'], files).then(answer => undo(answer.id)); fs.rmSync(skill('erst'), { recursive: true, force: true }); const before = tree(skill('alt'));
    for (const id of ['erst', 'alt']) other(id, files); const held = gate(cut); watch = held.seen; await Promise.race([held.there, copy([id]).then(() => assert.fail(name + ': not reached'))]); watch = null; api = start();      // `held` is never opened: the old program does nothing any more
    const own = (await api.loadSkillRegistry('', {}, null)).filter(row => row.kind === 'skill' && row.source !== 'builtin'); for (const row of own) assert.ok(row.id === 'alt' || row.source === 'codex', name + ': ' + row.id);
    const places = () => [skill('alt'), ...(fs.existsSync(path.join(LOGS, 'skill-backups')) ? fs.readdirSync(path.join(LOGS, 'skill-backups')) : []).map(stamp => version(stamp, 'alt'))].map(dir => JSON.stringify(tree(dir))); assert.ok(places().includes(JSON.stringify(before)), name + ': the earlier version is gone');
    const answer = await copy(['erst', 'alt']); assert.equal(answer.copied, 2, name); assert.deepEqual(leftovers(), [], name); assert.ok(places().includes(JSON.stringify(before)), name + ': the earlier version is gone after the next copy');
    for (const id of ['erst', 'alt']) assert.deepEqual(tree(skill(id)).map(row => row[0]), ['.ruyi-import.json', 'SKILL.md', 'b.md', 'unter/', 'unter/c.md'], name);
  }
});

// ---- 3.1 and 3.2 could keep the earlier version of a skill sealed. 3.3 does not open it; the converter in the package does.
const maker = require('../lib/sealed-data-maker'), STAMP = '2026-12-01T10-00-00-000Z', sealedVersion = (id, stamp = STAMP) => maker.skillBox(stamp, id, { 'SKILL.md': 'alt' }, 'c'.repeat(64));
const STORE = path.join(api.paths.data, '.work-data', 'skill-backups', 'objects-v1');
const reference = id => ({ backupRef: { schema: 1, storeId: 'a'.repeat(48), stamp: STAMP, skillId: id, backupId: 'b'.repeat(64) }, backup: path.join(root, 'weg', '.work-data', 'skill-backups', 'objects-v1', STAMP, id) });
async function rowOf(id, files, more = {}) {      // a row of the log as 3.x wrote it: the skill was replaced, `files` lie where its earlier version belongs
  put(skill(id, 'SKILL.md'), 'neu'); const hash = await api.__eval('migrationTreeHash')(await api.__eval('migrationSkillTree')(skill(id)));
  await api.__eval('writeSkillImportRecord')(skill(id), { schema: 1, source: 'codex', sourcePath: 'x', plugin: '', importedAt: '2026-12-01T10:00:00.000Z', sourceTreeHash: hash, copyTreeHash: hash }, id);
  for (const [name, body] of Object.entries(files || {})) put(path.join(version(STAMP, id), name), body);
  return { file: skill(id), kind: 'skill-copy', backup: version(STAMP, id), items: [{ id, action: 'updated', copyTreeHash: hash }], ...more };
}
const VERSIONS = {
  'a plain folder': ['restored-previous', () => rowOf('v1', { 'SKILL.md': 'alt' })],
  'the sealed box with its marker': ['sealed-backup', () => rowOf('v2', { archive: sealedVersion('v2'), '.ruyi-capsule-v1': '{"version":1}' })],
  'the sealed box without its marker': ['sealed-backup', () => rowOf('v3', { archive: sealedVersion('v3'), intent: 'x' })],
  'a record of its history': ['sealed-backup', () => rowOf('v4', { history: 'x', '.ruyi-backup-history-v1': '{"schema":1,"mode":"plain"}' })],
  "the user's own files with the names archive and intent": ['restored-previous', () => rowOf('v5', { 'SKILL.md': 'alt', archive: '{"mein":"Archiv"}\n', intent: 'meine Absicht' })],
  'a sealed box of another skill, kept as a file': ['restored-previous', () => rowOf('v6', { 'SKILL.md': 'alt', archive: sealedVersion('zzz') })],
  'a sealed box of another time, kept as a file': ['restored-previous', () => rowOf('v7', { 'SKILL.md': 'alt', archive: sealedVersion('v7', '2020-01-01T00-00-00-000Z') })],
  'the store of 3.1, converted since': ['restored-previous', () => rowOf('v8', { 'SKILL.md': 'alt' }, reference('v8'))],
  'the store of 3.1, not converted': ['sealed-backup', () => rowOf('v9', null, reference('v9'))],
  'the store of 3.1, not converted, with a sealed box in it': ['sealed-backup', () => { put(path.join(STORE, STAMP, 'x1', 'archive'), sealedVersion('x1')); return rowOf('x1', null, reference('x1')); }],
  'the store of 3.1 in data that is plain again: an update made since then lies there as an ordinary folder': ['restored-previous', () => { put(path.join(STORE, STAMP, 'x2', 'SKILL.md'), 'alt'); put(path.join(STORE, STAMP, 'x2', '.ruyi-import.json'), '{"schema":1,"source":"codex","sourcePath":"x"}'); return rowOf('x2', null, reference('x2')); }],
  'the store of 3.1, a folder in it that is no skill copy': ['sealed-backup', () => { put(path.join(STORE, STAMP, 'x3', 'restored', 'SKILL.md'), 'alt'); return rowOf('x3', null, reference('x3')); }],
  'the store of 3.1, converted, two versions of that time': ['Previous skill backup is unavailable', () => { put(path.join(version(STAMP + '~2', 'w1'), 'SKILL.md'), 'anders'); return rowOf('w1', { 'SKILL.md': 'alt' }, reference('w1')); }],
  'a damaged log that names all versions': ['invalid-log', () => rowOf('w2', { 'SKILL.md': 'alt' }, { backup: path.join(LOGS, 'skill-backups') })],
  'a damaged log that names one day': ['invalid-log', () => rowOf('w3', { 'SKILL.md': 'alt' }, { backup: path.join(LOGS, 'skill-backups', STAMP) })],
  'a damaged log that names a folder inside a version': ['invalid-log', () => rowOf('w4', { 'SKILL.md': 'alt', 'in/x': '1' }, { backup: path.join(version(STAMP, 'w4'), 'in') })],
  'a damaged log that names another skill': ['invalid-log', () => rowOf('w5', { 'SKILL.md': 'alt' }, { backup: version(STAMP, 'w4') })],
  'the version is missing': ['ENOENT', () => rowOf('w6', null)],
};
const forgetVersions = () => { fs.rmSync(path.join(api.paths.data, '.work-data'), { recursive: true, force: true }); for (const stamp of [STAMP, STAMP + '~2']) fs.rmSync(path.join(LOGS, 'skill-backups', stamp), { recursive: true, force: true }); };
test('what lies in place of an earlier version is looked at first: a plain folder comes back, a sealed one and a wrong place are refused by name and nothing at all is moved', async () => {
  try {
    for (const [name, [expected, make]] of Object.entries(VERSIONS)) {
      const row = await make(), { id } = row.items[0], all = path.join(LOGS, 'skill-backups'), places = () => JSON.stringify([all, STORE, skill(id)].map(dir => fs.existsSync(dir) ? tree(dir) : null)), before = places();
      const got = await api.__eval('migrationUndoSkillCopy')(row, STAMP).then(answer => answer.reason || answer.outcome, error => error.code || error.message);
      assert.equal(got, expected, name); assert.equal(text(id), expected === 'restored-previous' ? 'alt' : 'neu', name);
      if (expected !== 'restored-previous') assert.equal(places(), before, name + ': something was changed');
    }
  } finally { forgetVersions(); for (const id of fs.readdirSync(api.paths.skills).filter(name => /^[vwx]\d$/.test(name))) fs.rmSync(skill(id), { recursive: true, force: true }); }
});
test('the page names a skill whose earlier version is sealed and says what opens it, in both languages', () => {
  for (const [language, word] of [['zh-CN', '没有撤销'], ['en-US', 'Not undone']]) {
    const said = JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', language + '.json'), 'utf8'))['migration.skill.undoSealed'];
    assert.ok(said?.includes(word) && said.includes('{{names}}') && said.includes('Convert-Encrypted-Data.cmd'), language);
  }
  assert.match(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/js/migration-center.js'), 'utf8'), /'sealed-backup'[^\n]*\n(?:[^\n]*\n){0,3}[^\n]*undoSealed/);
});

test('a skill whose earlier version was sealed is named by the undo, the others come back, and the sealed one stays where the converter finds it', async () => {
  try {
    const { id } = await updated(['offen', 'versiegelt']), box = version(id, 'versiegelt'); fs.rmSync(box, { recursive: true }); put(path.join(box, 'archive'), sealedVersion('versiegelt', id)); put(path.join(box, 'intent'), 'x'); const before = tree(box); api = start();
    const { ok, skipped, restored, skills } = await undo(id); assert.deepEqual([ok, restored, skipped, Object.fromEntries(skills.map(row => [row.id, row.reason || row.outcome]))], [true, 1, 1, { offen: 'restored-previous', versiegelt: 'sealed-backup' }]);
    assert.deepEqual([text('offen'), text('versiegelt')], ['alt', 'neu']); assert.deepEqual(tree(box), before);
    const own = (await api.loadSkillRegistry('', {}, null)).filter(row => row.id === 'versiegelt'); assert.ok(own.length, 'a sealed version does not keep the skills from being listed');
  } finally { for (const name of ['offen', 'versiegelt']) fs.rmSync(skill(name), { recursive: true, force: true }); }
});
test('what 3.1 left half done with sealed versions is left alone by a start: neither the only two copies of a skill are deleted nor a sealed box becomes a skill', async () => {
  const wrapper = skill('.ruyi-copy-restore-' + 'c'.repeat(48)), stage = skill('.ruyi-copy-halb-' + STAMP), plain = skill('.ruyi-copy-ganz-' + STAMP);
  try {
    put(path.join(wrapper, 'rebuilt', 'zwei', 'SKILL.md'), 'früher'); put(path.join(wrapper, 'previous', 'SKILL.md'), 'später');
    put(path.join(version(STAMP, 'halb'), 'archive'), sealedVersion('halb')); put(path.join(stage, 'SKILL.md'), 'neu');
    put(path.join(version(STAMP, 'ganz'), 'SKILL.md'), 'alt'); put(path.join(plain, 'SKILL.md'), 'neu');
    const before = [tree(wrapper), tree(stage), tree(version(STAMP, 'halb'))]; api = start(); await api.MigrationHooks.recover();
    assert.deepEqual([tree(wrapper), tree(stage), tree(version(STAMP, 'halb'))], before); assert.equal(fs.existsSync(skill('halb')), false);
    assert.equal(text('ganz'), 'alt', 'a plain one is put back as ever');
  } finally { forgetVersions(); for (const dir of [wrapper, stage, plain, skill('ganz')]) fs.rmSync(dir, { recursive: true, force: true }); }
});
test('one sealed log hides only itself: the page opens, the other changes are offered and undone, and it keeps every byte', async () => {
  const { id } = await updated(['neben']), file = path.join(LOGS, '2099-01-01T00-00-00-000Z.json');
  put(file, maker.chunked(JSON.stringify({ schema: 1, id: '2099-01-01T00-00-00-000Z', type: 'skill-copy', files: [] }), { purpose: 'migration', scopeId: 'global', recordId: 'migration-log:2099-01-01T00-00-00-000Z' })); const before = fs.readFileSync(file);
  try {
    const page = await api.MigrationHooks.scan(); assert.equal(page.ok, true); assert.equal(page.lastMigration.id, id);
    says(await undo(), { ok: true, id, restored: 1 }); assert.equal(text('neben'), 'alt');
    says(await undo('2099-01-01T00-00-00-000Z'), { ok: false, status: 404 }); assert.ok(fs.readFileSync(file).equals(before));
  } finally { fs.rmSync(file, { force: true }); fs.rmSync(skill('neben'), { recursive: true, force: true }); }
});
