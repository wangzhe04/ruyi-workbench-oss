'use strict';
// What a power cut, a program that ended half-way, or a file held by somebody else leaves behind, and how the program goes on from there:
// chats from 2.x with a damaged file, a skill between its two versions, a new conversation with the steward, the record of the start folder,
// the scheduled tasks. Real functions of the program on an invented data folder. A restart is a second copy of the program on the same folder.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 中断-'))), { releaseEnvironment } = require('../lib/release-checks');
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), path.join(root, '数据')), { WCW_SCHEDULER_TICK_MS: '300000' });
const NAMES = ['paths', 'readConfig', 'flushWorkbenchLogs', 'flushSessionIndex', 'sessionWriteChains', 'dropSessionBodyState', 'createSession', 'loadSession', 'saveSession', 'listSessions', 'sessionIndexPath', 'writeSessionNotes', 'readSessionNotes',
  'MigrationHooks', 'ensureStewardSession', 'stewardResetConversation', 'stewardVisitsDir', 'ServerOwnership', 'schedulerRuntime', 'startScheduler', 'stopScheduler', 'schedulerTurnOutcome', 'schedulerFiresPath', 'schedulerTasksPath'];
const PROVIDER = { id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9', model: 'm', models: [{ id: 'm' }] };
const copies = []; let api = null;
function start() {
  copies.push(api = require('../lib/server-internals').loadServerInternals(NAMES, { withEval: true }));
  for (const name of ['detectClaudePath', 'detectKimiPath']) api.__eval(name + " = () => ''");     // asking this computer for its CLI takes seconds
  api.__eval('getCapabilities = async () => null'); return api;
}
start(); for (const dir of [api.paths.logs, api.paths.sessions]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7, defaultWorkspace: root, schedulerEnabledV1: true, stewardEnabledV1: true, stewardProviderId: 'fake', activeProvider: 'fake', providers: [PROVIDER], desktopMcp: { enabled: false, autodetect: false }, autoImportClaudeCodeMcp: false }));

// ---- the disk: `disk(step, file, from)` hears of every step before it happens and can hold it back or make it fail
const STEPS = { open: 0, readFile: 0, writeFile: 0, rename: 1, copyFile: 1, unlink: 0, rm: 0 }, real = Object.fromEntries(Object.keys(STEPS).map(name => [name, fsp[name]])); let disk = null;
for (const [name, at] of Object.entries(STEPS)) fsp[name] = async (...args) => { if (disk) await disk(name, String(args[at]), String(args[0])); return real[name](...args); };
const fails = code => { throw Object.assign(Error(code), { code }); }, never = () => new Promise(() => {});
const test = (name, body) => runner.test(name, { timeout: 120000 }, body);     // only so that a broken program fails here instead of hanging
const settle = async () => { for (const copy of copies) { copy.stopScheduler(); await Promise.allSettled([...copy.sessionWriteChains.values()]); await copy.flushSessionIndex(); await copy.flushWorkbenchLogs({ allowFailure: true }); } };
runner.afterEach(() => { disk = null; });
runner.after(async () => { disk = null; await settle(); Object.assign(fsp, real); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); return file; }, read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };

// ==== chats from 2.x: the old file lies beside the new ones as <chat>.json.v1bak until the new ones have been read once

const at = (id, end) => path.join(api.paths.sessions, id + end), beside = id => fs.readdirSync(api.paths.sessions).filter(name => name.startsWith(id + '.')).map(name => name.slice(id.length)).sort();
const open = id => { api.dropSessionBodyState(id); return api.loadSession(id); }, words = chat => chat && chat.messages.map(row => row.content), SAID = ['第一句 😀', 'Antwort', 'letzte Frage'];
function chat2x(id) { const raw = JSON.stringify({ id, title: '旧 ' + id, cwd: root, createdAt: '2024-01-02T03:04:05.000Z', updatedAt: '2024-01-02T03:04:05.000Z', turnSeq: 2, messages: SAID.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content })), providerHistory: [] }); put(at(id, '.json'), raw); return raw; }

test('a chat whose new head is destroyed right after the conversion comes back from the old file, with what was said since, and is in the list', async () => {
  for (const [n, damage] of [Buffer.alloc(400), Buffer.from('{"id":"sess_half","title":"x"'), Buffer.alloc(0)].entries()) {
    const id = 'sess_kopf' + n, raw = chat2x(id), chat = await open(id); chat.turnSeq = 3; chat.messages.push({ role: 'user', content: 'danach gesagt', turnSeq: 3 }); await api.saveSession(chat); assert.equal(read(at(id, '.json.v1bak')), raw); await settle();
    fs.writeFileSync(at(id, '.json'), damage); fs.rmSync(api.sessionIndexPath(), { force: true }); start();
    assert.ok((await api.listSessions()).some(row => row.id === id), 'in the list, without being opened first'); assert.deepEqual(words(await open(id)), [...SAID, 'danach gesagt']);
    assert.equal(read(at(id, '.json.corrupt')), damage.toString(), 'the damaged file is kept'); const again = await open(id); assert.deepEqual([words(again), again.turnSeq], [[...SAID, 'danach gesagt'], 3], 'and once more; the next question gets a number of its own');
  }
});

test('a full disk while such a chat is brought back costs nothing: it is shown, and the next time it is saved', async () => {
  const id = 'sess_platz', raw = chat2x(id); await open(id); fs.writeFileSync(at(id, '.json'), Buffer.alloc(80)); disk = (step, file) => { if (step === 'rename' && file === at(id, '.json')) fails('ENOSPC'); };
  assert.deepEqual(words(await open(id)), SAID); disk = null; assert.ok(beside(id).includes('.json'), 'the chat still has a head file, so the list and the next start find it'); assert.equal(read(at(id, '.json.v1bak')), raw);
  assert.ok((await api.listSessions()).some(row => row.id === id)); assert.deepEqual(words(await open(id)), SAID); assert.equal(JSON.parse(read(at(id, '.json'))).storageVersion, 2);
});

test('a destroyed head without an old file is set aside as before; while the old file cannot be read nothing is moved', async () => {
  const alone = await api.createSession({ title: 'x', cwd: root }); await settle(); fs.writeFileSync(at(alone.id, '.json'), '{'); assert.equal(await open(alone.id), null); assert.ok(beside(alone.id).includes('.json.corrupt'));
  chat2x('sess_warte'); await open('sess_warte'); fs.writeFileSync(at('sess_warte', '.json'), Buffer.alloc(50)); const before = beside('sess_warte');
  for (const end of ['.json.v1bak', '.messages.ndjson']) { disk = (step, file) => { if (['open', 'readFile'].includes(step) && file === at('sess_warte', end)) fails('EBUSY'); }; assert.equal(await open('sess_warte'), null, end); assert.deepEqual(beside('sess_warte'), before, end); }
  disk = null; assert.deepEqual(words(await open('sess_warte')), SAID);
});

test('a destroyed head and a damaged row in the words at once: the chat comes back from the old file, and both damaged files are kept', async () => {
  const id = 'sess_beide'; chat2x(id); const chat = await open(id); chat.messages.push({ role: 'user', content: 'danach gesagt', turnSeq: 3 }); await api.saveSession(chat); await settle(); const broken = read(at(id, '.messages.ndjson')).replace('Antwort', 'Ant"wort'); fs.writeFileSync(at(id, '.messages.ndjson'), broken); fs.writeFileSync(at(id, '.json'), Buffer.alloc(60));
  assert.deepEqual(words(await open(id)), SAID); assert.equal(read(at(id, '.messages.ndjson.corrupt')), broken, 'what was said since is still there for somebody who can repair it');
});

test('a head saved with Notepad while the old file is still there is a sound head, and the list answers', async () => {
  const id = 'sess_bom'; chat2x(id); await open(id); await settle(); fs.writeFileSync(at(id, '.json'), '\uFEFF' + read(at(id, '.json'))); fs.rmSync(api.sessionIndexPath(), { force: true }); start(); assert.ok((await api.listSessions()).some(row => row.id === id)); assert.deepEqual(words(await open(id)), SAID); assert.ok(!beside(id).some(end => end.includes('corrupt')));
});

test('a head that is no chat, or that has two marks before it, while the old file is still there: the list answers, the chat comes back, nothing is emptied', async () => {
  for (const [n, damage] of ['null', '{}', '0', head => '\uFEFF\uFEFF' + head].entries()) {
    const id = 'sess_form' + n, raw = chat2x(id); await open(id); await settle(); const words2 = read(at(id, '.messages.ndjson')), sound = typeof damage === 'function'; fs.writeFileSync(at(id, '.json'), sound ? damage(read(at(id, '.json'))) : damage); fs.rmSync(api.sessionIndexPath(), { force: true }); start();
    const rows = await Promise.race([api.listSessions(), new Promise(resolve => setTimeout(resolve, 20000, null))]); assert.ok(rows, 'the list answers'); assert.ok(rows.some(row => row.id === id)); await settle(); assert.equal(read(at(id, '.messages.ndjson')), words2, 'what was said is still there');
    assert.deepEqual(words(await open(id)), SAID); if (!sound) { assert.equal(read(at(id, '.json.corrupt')), damage); assert.equal(JSON.parse(raw).messages.length, 3); }
  }
  // Without an old file and without a word there is nothing to put together: such a head is set aside like any other damaged one.
  const lone = await api.createSession({ title: 'x', cwd: root }); await settle(); fs.writeFileSync(at(lone.id, '.json'), '{}'); assert.equal(await open(lone.id), null); assert.equal(read(at(lone.id, '.json.corrupt')), '{}');
  // With words but without an old file: they stay on the disk.
  const said = await api.createSession({ title: 'y', cwd: root }); said.messages.push({ role: 'user', content: 'bleibt' }); await api.saveSession(said); await settle(); fs.writeFileSync(at(said.id, '.json'), '{}'); await open(said.id); await settle(); assert.match(read(at(said.id, '.messages.ndjson')), /bleibt/);
});

test('two readers of the same damaged head: the slower one does not put the old head over what was said meanwhile', async () => {
  const id = 'sess_zwei'; chat2x(id); await open(id); await settle(); fs.writeFileSync(at(id, '.json'), Buffer.alloc(40)); let go = null, waits = null; const gate = new Promise(resolve => { go = resolve; }), there = new Promise(resolve => { waits = resolve; }); let first = true;
  disk = async (step, file) => { if (first && step === 'rename' && file.includes('.json.corrupt')) { first = false; waits(); await gate; } }; const slow = open(id); await there;
  const chat = await open(id); chat.turnSeq = 3; chat.messages.push({ role: 'user', content: 'inzwischen', turnSeq: 3 }); await api.saveSession(chat); go(); const late = await slow; disk = null;
  assert.deepEqual([words(late), late.turnSeq], [[...SAID, 'inzwischen'], 3]); const kept = await open(id); assert.deepEqual([words(kept), kept.turnSeq], [[...SAID, 'inzwischen'], 3]);
  // The same when the other one comes between the last look and the save: the save is not made, and the reader is told so.
  const old = { ...kept, messages: kept.messages.slice(0, 3), turnSeq: 2 }; assert.equal((await api.saveSession(old, { ifUnwrittenSince: -1, tellSuperseded: true })).superseded, true); assert.equal((await open(id)).turnSeq, 3);
});

test('a virus scanner that holds a fresh copy for a moment does not cost the copy', async () => {
  const id = 'sess_scan', raw = chat2x(id); let left = 2; disk = (step, file) => { if (step === 'rename' && file === at(id, '.json.v1bak') && left-- > 0) fails('EPERM'); }; await open(id); assert.equal(read(at(id, '.json.v1bak')), raw); await settle();
  left = 2; disk = (step, file) => { if (step === 'rename' && file.includes('.json.corrupt') && left-- > 0) fails('EPERM'); }; fs.writeFileSync(at(id, '.json'), 'kaputt'); assert.deepEqual(words(await open(id)), SAID); assert.equal(read(at(id, '.json.corrupt')), 'kaputt');
});

test('a sound chat opens although its old file is held by another program; the old file goes later', async () => {
  chat2x('sess_zu'); await open('sess_zu'); disk = (step, file) => { if (['open', 'readFile'].includes(step) && file === at('sess_zu', '.json.v1bak')) fails('EACCES'); };
  assert.deepEqual(words(await open('sess_zu')), SAID); disk = null; assert.ok(beside('sess_zu').includes('.json.v1bak')); await open('sess_zu'); assert.equal(beside('sess_zu').includes('.json.v1bak'), false);
});

test('half a copy of the old file is never taken for the whole one', async () => {
  const raw = chat2x('sess_halb'); put(at('sess_halb', '.json.v1bak'), raw.slice(0, 50)); await open('sess_halb'); assert.equal(read(at('sess_halb', '.json.v1bak')), raw, 'made again while the old file is still there');
  chat2x('sess_voll'); disk = (step, file) => { if (['copyFile', 'writeFile'].includes(step) && file.includes('sess_voll.json.v1bak')) { put(file, raw.slice(0, 50)); fails('ENOSPC'); } }; await open('sess_voll'); disk = null;
  assert.deepEqual(beside('sess_voll').filter(name => name.includes('v1bak')), [], 'a copy that broke off leaves nothing that looks like one'); assert.deepEqual(words(await open('sess_voll')), SAID);
});

// ==== a skill that was copied from another program, updated, and taken back

const skill = id => path.join(api.paths.skills, id), text = id => read(path.join(skill(id), 'SKILL.md')), rest = () => fs.readdirSync(api.paths.skills).filter(name => name.startsWith('.')), keptVersions = id => { const dir = path.join(api.paths.data, 'migrations', 'skill-backups'); return fs.existsSync(dir) ? fs.readdirSync(dir).filter(time => fs.existsSync(path.join(dir, time, id))) : []; };
const other = (id, body) => { for (const name of ['SKILL.md', 'b.md']) put(path.join(root, 'home', '.codex', 'skills', id, name), body); }, copy = (id, more) => api.MigrationHooks.copySkills({ keys: ['codex:' + id], ...more }), undo = id => api.MigrationHooks.undo({ id }), outcome = done => done.results?.[0]?.items?.[0]?.outcome || done.results?.[0]?.outcome || JSON.stringify(done).slice(0, 300);
// The user's own version of a skill, then an update over it. Returns the number under which the update can be taken back.
async function mine(id) { other(id, 'alt'); await copy(id); put(path.join(skill(id), 'SKILL.md'), 'my own version'); other(id, 'neu'); const done = await copy(id, { overwrite: true }); assert.equal(text(id), 'neu'); return done.id; }

test('taking back an update when a step fails: the present version stays in place, and it can be done again', async () => {
  const id = await mine('eins'); disk = (step, to) => { if (step === 'rename' && to === skill('eins')) { disk = null; fails('EBUSY'); } }; await undo(id).catch(() => {}); disk = null;
  assert.equal(text('eins'), 'neu'); assert.equal(keptVersions('eins').length, 1); assert.deepEqual(rest(), []);
  await undo(id); assert.equal(text('eins'), 'my own version'); assert.deepEqual([keptVersions('eins'), rest()], [[], []]);
  const locked = await mine('zwei'); disk = (step, to, from) => { if (step === 'rename' && from === skill('zwei')) fails('EPERM'); }; await undo(locked).catch(() => {}); disk = null;     // a file in it is open in another program
  assert.deepEqual(fs.readdirSync(skill('zwei')).sort(), ['.ruyi-import.json', 'SKILL.md', 'b.md'], 'nothing of it is deleted'); await undo(locked); assert.equal(text('zwei'), 'my own version');
});

test('a program that ends between the two steps: the next start puts the skill back, and the change can be made again', async () => {
  const id = await mine('drei'); let there; const arrived = new Promise(resolve => { there = resolve; }); disk = (step, to) => { if (step === 'rename' && to === skill('drei')) { there(); return never(); } }; void undo(id); await arrived; disk = null;
  assert.equal(text('drei'), null); start(); await api.MigrationHooks.recover(); assert.equal(text('drei'), 'neu'); assert.deepEqual(rest(), []); await undo(id); assert.equal(text('drei'), 'my own version');
  other('vier', 'alt'); await copy('vier'); put(path.join(skill('vier'), 'SKILL.md'), 'my own version'); other('vier', 'neu'); let here; const half = new Promise(resolve => { here = resolve; });
  disk = (step, to) => { if (step === 'rename' && to === skill('vier')) { here(); return never(); } }; void copy('vier', { overwrite: true }); await half; disk = null; assert.equal(text('vier'), null);
  start(); await api.MigrationHooks.recover(); assert.equal(text('vier'), 'my own version', 'as if the update had not been begun'); assert.deepEqual([keptVersions('vier'), rest()], [[], []]); await copy('vier', { overwrite: true }); assert.equal(text('vier'), 'neu');
});

test('a skill that was only copied is removed as a whole, and a half-made copy never comes back as a skill', async () => {
  other('fuenf', 'alt'); const { id } = await copy('fuenf'); disk = (step, file) => { if (step === 'rm') { fs.rmSync(path.join(file, 'SKILL.md'), { force: true }); fails('EBUSY'); } }; await undo(id); disk = null; assert.equal(fs.existsSync(skill('fuenf')), false);
  put(path.join(api.paths.skills, '.ruyi-copy-sechs-2026-01-01T00-00-00-000Z', 'SKILL.md'), 'halb'); start(); await api.MigrationHooks.recover(); assert.deepEqual([rest(), fs.existsSync(skill('sechs')), fs.existsSync(skill('fuenf'))], [[], false, false]);
});

test('a version that was taken back and could not be deleted completely never comes back as a skill, also when the user deletes the skill then', async () => {
  const id = await mine('sieben'); disk = (step, file) => { if (step === 'rm') { fs.rmSync(path.join(file, 'SKILL.md'), { force: true }); fails('EBUSY'); } }; await undo(id); disk = null; assert.equal(text('sieben'), 'my own version'); assert.equal(rest().length, 1, 'half of it is left');
  fs.rmSync(skill('sieben'), { recursive: true }); start(); await api.MigrationHooks.recover(); assert.deepEqual([fs.existsSync(skill('sieben')), rest()], [false, []]);
  // It cannot even get its other name: it stays whole.
  const other = await mine('acht'); disk = (step, to, from) => { if (step === 'rename' && from.includes('~') && !to.includes('~') && to !== skill('acht')) fails('EPERM'); }; await undo(other); disk = null; assert.equal(text('acht'), 'my own version'); const [left] = rest(); assert.deepEqual(fs.readdirSync(path.join(api.paths.skills, left)).sort(), ['.ruyi-import.json', 'SKILL.md', 'b.md']); start(); await api.MigrationHooks.recover(); assert.deepEqual([text('acht'), rest()], ['my own version', []]);
});

// ==== a new conversation with the steward

test('a new conversation is refused while the old one cannot be read; its notes are never lost unarchived', async () => {
  assert.equal((await api.ensureStewardSession(await api.readConfig())).ok, true); const chat = await api.loadSession('steward'); chat.messages = [{ role: 'user', content: 'Hallo', createdAt: '2026-10-22T01:00:00.000Z' }]; await api.saveSession(chat); await api.writeSessionNotes('steward', 'NOTIZEN'); await settle();
  const visits = () => fs.existsSync(api.stewardVisitsDir()) ? fs.readdirSync(api.stewardVisitsDir()).map(name => JSON.parse(read(path.join(api.stewardVisitsDir(), name)))) : [];
  const held = end => { disk = (step, file) => { if (['open', 'readFile'].includes(step) && file === path.join(api.paths.sessions, 'steward' + end)) fails('EBUSY'); }; };
  for (const end of ['.json', '.messages.ndjson']) { held(end); const done = await api.stewardResetConversation(); disk = null; assert.deepEqual([done.ok, done.error, done.params?.file], [false, 'storage.read_failed', 'steward.json'], end); assert.equal(await api.readSessionNotes('steward'), 'NOTIZEN', end); assert.equal(visits().length, 0); }
  assert.equal((await api.loadSession('steward')).messages.length, 1); assert.equal((await api.stewardResetConversation()).ok, true); assert.deepEqual(visits().map(row => [row.messages.length, row.sessionNotes]), [[1, 'NOTIZEN']]); assert.equal((await api.loadSession('steward')).messages.length, 0);
  // The chat is destroyed: the notes are the last thing that is left of it.
  await api.writeSessionNotes('steward', 'LETZTE'); await settle(); fs.writeFileSync(path.join(api.paths.sessions, 'steward.json'), '{'); assert.equal((await api.stewardResetConversation()).ok, true); assert.ok(visits().some(row => row.sessionNotes === 'LETZTE'));
});

// ==== the record of the start folder (doctor --clear-boot-root)

const SERVER = process.env.RUYI_TEST_SERVER_JS || path.join(__dirname, '../../ruyi-workbench/app/server.js'), command = (env, ...args) => new Promise(resolve => cp.execFile(process.execPath, [SERVER, ...args], { env, windowsHide: true, timeout: 60000 }, (error, out, err) => resolve({ code: error ? error.code : 0, out: out.trim(), err: err.trim() })));
function user(name) {
  const home = path.join(root, name), base = path.join(home, 'andere Daten'), env = releaseEnvironment(home, path.join(home, '.ruyi-workbench')); delete env.RUYI_HOME; fs.mkdirSync(base, { recursive: true }); const stat = fs.lstatSync(base, { bigint: true });
  const record = JSON.stringify({ schema: 1, kind: 'restored-boot-root', base, baseIdentity: { dev: String(stat.dev), ino: String(stat.ino) }, authority: { generation: 0, id: null, mode: 'plain', sha256: null }, resultId: 'a'.repeat(48), resultSha256: 'c'.repeat(64), createdAt: '2026-12-01T10:00:00.000Z' });
  return { base, record, file: path.join(home, '.ruyi', 'boot-root-v1.json'), clear: () => command(env, 'doctor', '--clear-boot-root') };
}

test('the record is not removed while a Ruyi runs on that folder, and the answer names the one to close', async () => {
  const one = user('eins'); put(one.file, one.record); const lease = await api.ServerOwnership.acquire([one.base]); put(path.join(one.base, 'runtime.json'), JSON.stringify({ pid: process.pid, port: 8123, token: 'GEHEIM' }));
  const no = await one.clear().finally(() => lease.release()); assert.equal(no.code, 1); assert.equal(no.out, ''); assert.equal(read(one.file), one.record);
  for (const part of [one.base, '进程号 ' + process.pid, 'process ' + process.pid, 'http://127.0.0.1:8123']) assert.ok(no.err.includes(part), part + ' is missing in: ' + no.err); assert.doesNotMatch(no.err, /GEHEIM|\n\s+at /);
  const yes = await one.clear(); assert.deepEqual([yes.code, yes.out, fs.existsSync(one.file)], [0, 'boot-root preference: cleared', false]);
});

test('a damaged record is kept beside it and removed; a link and a folder in its place are not touched', async () => {
  const two = user('zwei'); for (const [n, damage] of [two.record.slice(0, -20), '', '\0'.repeat(90)].entries()) {
    put(two.file, damage); const done = await two.clear(); assert.equal(done.code, 0, done.err); assert.match(done.out, /^boot-root preference: cleared \(it was damaged; kept as .*\)$/); assert.equal(fs.existsSync(two.file), false);
    const copies = fs.readdirSync(path.dirname(two.file)).map(name => read(path.join(path.dirname(two.file), name))); assert.equal(copies.length, n + 1); assert.ok(copies.includes(damage));
  }
  const three = user('drei'); fs.mkdirSync(three.file, { recursive: true }); const done = await three.clear(); assert.equal(done.code, 1); assert.ok(fs.statSync(three.file).isDirectory());
});

// ==== scheduled tasks

const TASKS = api.schedulerTasksPath(), RUNS = api.schedulerFiresPath(), runs = () => (read(RUNS) || '').split('\n').filter(Boolean).map(line => { try { return JSON.parse(line); } catch { return line; } });
const HOUR = 3600000, iso = shift => new Date(Date.now() + shift).toISOString();
const task = (id, state = {}) => ({ id, title: 'Titel ' + id, schedule: { kind: 'daily', at: '09:00', tz: 'UTC' }, payload: { kind: 'reminder', text: 'Wasser' }, createdAt: iso(-48 * HOUR), updatedAt: iso(-48 * HOUR), state: { enabled: true, nextFireAt: iso(5 * HOUR), ...state } });
async function boot(tasks, log = '') { for (const copy of copies) copy.stopScheduler(); fs.rmSync(path.dirname(TASKS), { recursive: true, force: true }); put(TASKS, typeof tasks === 'string' || Buffer.isBuffer(tasks) ? tasks : JSON.stringify({ schema: 1, tasks })); if (log) put(RUNS, log); start(); return again(); }
async function again() { const done = await api.startScheduler(await api.readConfig()); await new Promise(resolve => setImmediate(resolve)); return done; }
const names = () => api.schedulerRuntime.tasks.map(row => row.id);

test('a damaged task file is kept, also a second one; when it cannot be kept, the scheduler does not begin and writes nothing', async () => {
  const first = '{"schema":1,"tasks":[{"id":"sch_1"', second = '{"schema":1,'; assert.equal(await boot(first), true); assert.equal(read(TASKS + '.corrupt'), first); assert.deepEqual(names(), []);
  put(TASKS, second); start(); assert.equal(await again(), true); assert.deepEqual(fs.readdirSync(path.dirname(TASKS)).filter(name => name.includes('.corrupt')).map(name => read(path.join(path.dirname(TASKS), name))).sort(), [first, second].sort());
  fs.rmSync(path.dirname(TASKS), { recursive: true }); put(TASKS, first); fs.mkdirSync(TASKS + '.corrupt'); start(); assert.equal(await again(), false); assert.equal(read(TASKS), first, 'the only copy is not written over'); assert.equal(api.schedulerRuntime.loaded, false);
});

test('a task file saved with Notepad is read', async () => { assert.equal(await boot('\uFEFF' + JSON.stringify({ schema: 1, tasks: [task('sch_bom')] })), true); assert.deepEqual(names(), ['sch_bom']); });

test('after a power cut in the middle of a run the scheduler starts again, also with half a row or a row that nobody can read in its history', async () => {
  const row = (seq, phase, more = {}) => JSON.stringify({ seq, at: iso(-HOUR), taskId: 'sch_1', title: 'Titel', occurrenceKey: 'k1', dueAt: iso(-HOUR), runId: 'srun_1', executionGeneration: 1, mode: 'ontime', phase, ...more }) + '\n';
  const during = () => [task('sch_1', { inFlightRunId: 'srun_1', lastFiredAt: iso(-HOUR), lastMode: 'ontime', nextFireAt: iso(-HOUR) }), task('sch_2')];
  for (const [what, log] of Object.entries({ 'half a row': row(1, 'registered') + row(2, 'dispatched') + '{"seq":3,"pha', 'a row nobody can read': 'KAPUTT\n' + row(1, 'registered') + row(2, 'dispatched'), 'zeros': row(1, 'registered') + row(2, 'dispatched') + '\0'.repeat(300) })) {
    assert.equal(await boot(during(), log), true, what); assert.deepEqual(names(), ['sch_1', 'sch_2'], what); assert.equal(api.schedulerRuntime.tasks[0].state.inFlightRunId, '', what);
    const last = runs().at(-1); assert.deepEqual([last.runId, last.phase, last.outcome], ['srun_1', 'reconciled', 'unknown'], what);
  }
  // With a row that nobody can read, "not begun yet" cannot be proven: the run is not made a second time.
  assert.equal(await boot(during(), row(1, 'registered') + 'KAPUTT\n'), true); assert.equal(runs().at(-1).outcome, 'unknown');
  // The same when the end of the history was cut off: that half row may have said "given out".
  for (const half of ['{"seq":2,"pha', '\0'.repeat(300)]) { assert.equal(await boot(during(), row(1, 'registered') + half), true); assert.deepEqual(runs().filter(entry => entry.runId === 'srun_1').map(entry => [entry.phase, entry.outcome]).at(-1), ['reconciled', 'unknown']); assert.equal(api.schedulerRuntime.lateQueue.length, 0, 'not once more'); }
  // The half row is not cut off before "unknown" is written, so a start that stops in between does not make the next one believe that nothing had begun.
  { const was = { appendFile: fsp.appendFile, truncate: fsp.truncate }; for (const name of Object.keys(was)) fsp[name] = async (file, ...rest) => { if (String(file) === RUNS) fails('EBUSY'); return was[name](file, ...rest); };     // somebody holds the file: it can neither be cut nor written
    try { await boot(during(), row(1, 'registered') + '{"seq":2,"pha'); } catch { /* it may say so */ } finally { Object.assign(fsp, was); } start(); assert.equal(await again(), true); assert.deepEqual([runs().at(-1).outcome, api.schedulerRuntime.lateQueue.length], ['unknown', 0]); }
  assert.equal(await boot(during(), row(1, 'registered')), true); assert.equal(runs().find(entry => entry.phase === 'reconciled').outcome, 'skipped', 'a whole history proves that nothing had begun');
});

test('a history that cannot be written for one moment at the start does not keep the scheduled tasks from running', async t => {
  const was = { truncate: fsp.truncate, appendFile: fsp.appendFile }; t.after(() => Object.assign(fsp, was)); const row = (seq, runId, phase) => JSON.stringify({ seq, at: iso(-HOUR), taskId: 'sch_1', title: 'Titel', occurrenceKey: 'k' + runId, dueAt: iso(-HOUR), runId, executionGeneration: 1, mode: 'ontime', phase }) + '\n';
  for (const name of ['truncate', 'appendFile']) { let left = 1; fsp[name] = async (file, ...rest) => { if (String(file) === RUNS && left-- > 0) fails('EBUSY'); return was[name](file, ...rest); }; assert.equal(await boot([task('sch_1')], row(1, 'srun_1', 'registered') + row(2, 'srun_1', 'running') + '{"seq":3,"pha'), true, name); assert.ok(left < 1, name + ' was tried'); assert.ok(api.schedulerRuntime.timer, name); Object.assign(fsp, was); }
  for (const name of ['truncate', 'appendFile']) { let left = 1; fsp[name] = async (file, ...rest) => { if (String(file) === RUNS && left-- > 0) fails('EBUSY'); return was[name](file, ...rest); }; assert.equal(await boot([task('sch_1', { inFlightRunId: 'srun_1', lastFiredAt: iso(-HOUR), lastMode: 'ontime', nextFireAt: iso(-HOUR) })], row(1, 'srun_1', 'registered') + '{"seq":2,"pha'), true, name + ', in the middle of a run'); assert.ok(left < 1); assert.deepEqual(runs().filter(entry => entry.phase === 'reconciled').map(entry => entry.outcome), ['unknown'], 'once'); Object.assign(fsp, was); }
});

test('the history after a program that ended: a run without its first line has a time, a run without its last line gets one', async () => {
  const due = iso(-HOUR); assert.equal(await boot([task('sch_1', { inFlightRunId: 'srun_9', lastFiredAt: iso(-HOUR + 1000), lastMode: 'ontime', nextFireAt: due })]), true);
  const lone = runs().at(-1); assert.deepEqual([lone.runId, lone.dueAt, lone.outcome], ['srun_9', due, 'unknown']);
  const row = (seq, runId, phase, more) => JSON.stringify({ seq, at: iso(-HOUR), taskId: 'sch_1', title: 'Titel', occurrenceKey: 'k' + runId, dueAt: due, runId, executionGeneration: 1, mode: 'ontime', phase, ...more }) + '\n';
  await boot([task('sch_1', { lastResult: 'succeeded', lastFiredAt: due, lastMode: 'ontime' })], row(1, 'srun_1', 'registered') + row(2, 'srun_1', 'running') + row(3, 'srun_2', 'registered') + row(4, 'srun_2', 'reconciled', { outcome: 'failed' }) + row(5, 'srun_3', 'registered') + row(6, 'srun_3', 'running'));
  const ends = Object.fromEntries(runs().filter(entry => entry.phase === 'reconciled').map(entry => [entry.runId, entry.outcome])); assert.deepEqual(ends, { srun_1: 'unknown', srun_2: 'failed', srun_3: 'succeeded' }, 'the task itself knows only its last result');
  const lines = runs().length; start(); await again(); assert.equal(runs().length, lines, 'and only once');
});

test('a run that did something, was refused a step and was then stopped is not continued by the steward on its own', () => {
  const turn = { ok: true, turnSeq: 1, result: { ok: true, incompleteReason: 'tool_loop', errorClass: 'tool_loop', effectsApplied: true } };
  assert.equal(api.schedulerTurnOutcome(turn, { permissionDenied: 1 }).patch.errorClass, 'permission_denied'); assert.equal(api.schedulerTurnOutcome(turn).patch.errorClass, 'may_have_executed:tool_loop');
});
