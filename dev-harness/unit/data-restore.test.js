'use strict';
// Restoring a backup: byte for byte what was saved, only into an empty folder outside the data, never half finished
// under the final name, and startable on another computer.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadDataBackup } = require('../lib/data-backup-modules');
const { seed, census, hash } = require('../lib/work-data-seed');
const { startTasks, task } = require('../lib/restored-tasks-start');
const { DataBackup, DataRestore, DataFolders } = loadDataBackup(['DataRestore']);
const PASSWORD = 'synthetic only 2026', code = suffix => error => { assert.equal(error.code, 'data_backup.' + suffix, error.stack); return true; };

async function world(t, { password, secrets = null, prepare, locks, idle } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 恢复-')), base = path.join(dir, 'data'); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  seed(base, { lookalike: true }); prepare?.(base);
  const where = async () => ({ start: base, active: base, works: base + '-components', mode: 'plain', receipts: [] }), signal = new AbortController().signal;
  const lease = { idle: async () => { idle?.(base); }, assertIdle() {}, resume() {} }, maintenance = { status: () => ({ busy: {} }), accepting: () => true, begin: () => lease };
  const ctx = { signal, phase() {}, total() {}, progress() {} };
  const backup = await DataBackup.create({ where, maintenance, version: '1', now: Date.now, alive: () => false, secrets: async () => secrets }).run({ directory: path.join(dir, 'out'), password }, ctx);
  const calls = [], api = DataRestore.create({ where, alive: pid => pid === 4, locks: { vaultOpens: async () => true, relockVault: async (state, key) => { calls.push(['vault', key.toString()]); return { ...state, again: true }; }, ...locks } });
  const target = path.join(dir, '新 位置'), run = args => api.run({ file: backup.file, password, target, ...args }, ctx);
  return { dir, base, backup, api, target, run, ctx, calls, before: census(base), beforeWorks: census(base + '-components') };
}
function same(w, target, except = []) {
  const got = census(target), want = new Map([...w.before].filter(([rel]) => !DataFolders.omitReason(rel))); got.delete(DataRestore.ORIGIN);
  for (const rel of except) { got.delete(rel); want.delete(rel); } assert.deepEqual([...got].sort(), [...want].sort());
}

test('restored files are the saved ones, with their times; the source is not touched', async t => {
  const w = await world(t, { password: PASSWORD }), result = await w.run();
  assert.equal(fs.realpathSync(result.target), fs.realpathSync(w.target)); same(w, w.target); assert.deepEqual(census(w.target + '-components'), w.beforeWorks); assert.deepEqual(census(w.base), w.before);
  for (const rel of ['config.json', 'uploads/file_abc123/附件 一.txt']) assert.ok(Math.abs(fs.statSync(path.join(w.base, rel)).mtimeMs - fs.statSync(path.join(w.target, rel)).mtimeMs) < 2, rel);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.target, DataRestore.ORIGIN))).roots, [w.base]); assert.deepEqual(fs.readdirSync(w.dir).filter(name => name.includes('incomplete')), []);
  assert.deepEqual(await w.api.inspect({ file: w.backup.file }), { encrypted: true, size: w.backup.size, needsPassword: true }); assert.equal((await w.api.inspect({ file: w.backup.file, password: PASSWORD })).source, w.base);
});

test('a backup with links is restored with the links named, not as complete', { skip: process.platform !== 'win32' }, async t => {
  const w = await world(t, { prepare: base => { const far = path.join(path.dirname(base), 'platte'); fs.renameSync(path.join(base, 'uploads'), far); fs.symlinkSync(far, path.join(base, 'uploads'), 'junction'); } });
  const result = await w.run(); assert.equal(result.complete, false); assert.deepEqual(result.links.map(row => row.path), ['data/uploads']); assert.ok(!fs.existsSync(path.join(w.target, 'uploads')));
  const plain = await world(t), whole = await plain.run(); assert.equal(whole.complete, true); assert.deepEqual(whole.links, []);
});

test('the works of the data that lie behind a link are no place to restore into', { skip: process.platform !== 'win32' }, async t => {
  const w = await world(t), far = path.join(w.dir, 'platte'), works = w.base + '-components'; fs.renameSync(works, far); fs.symlinkSync(far, works, 'junction'); const real = fs.realpathSync.native(far);
  const api = DataRestore.create({ where: async () => ({ start: w.base, active: w.base, works, worksReal: real }), alive: () => false, locks: {} }), run = target => api.run({ file: w.backup.file, target }, w.ctx);
  for (const target of [path.join(far, 'neu'), path.join(works, 'neu')]) await assert.rejects(run(target), code('target_in_use'), target); assert.deepEqual(fs.readdirSync(far).filter(name => name.startsWith('neu')), []);
});

test('names that Windows programs avoid, long paths and spaces survive', async t => {
  const long = 'skills/' + 'sehr langer ordner mit 汉字/'.repeat(14) + 'datei.txt', odd = ['uploads/file_x1/aux.md', 'uploads/file_x2/con.txt', 'uploads/file_x3/ führend.txt'];
  const w = await world(t, { prepare: base => { for (const rel of [long, ...odd]) { fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true }); fs.writeFileSync(path.join(base, rel), rel); } } });
  assert.ok(path.join(w.target, long).length > 260); await w.run(); same(w, w.target); assert.equal(fs.readFileSync(path.join(w.target, long), 'utf8'), long);
});

test('only an empty place outside the data is accepted, and an existing file is never replaced', async t => {
  const w = await world(t), full = path.join(w.dir, 'full'); fs.mkdirSync(full); fs.writeFileSync(path.join(full, 'mine'), 'x');
  await assert.rejects(w.run({ target: full }), code('target_not_empty')); assert.equal(fs.readFileSync(path.join(full, 'mine'), 'utf8'), 'x');
  for (const target of [w.base, path.join(w.base, 'inside'), w.base + '-components', w.dir]) await assert.rejects(w.run({ target }), error => /^data_backup\.target_(in_use|not_empty)$/.test(error.code), target);
  await assert.rejects(w.run({ target: 'relative' }), code('target_invalid')); await assert.rejects(w.run({ target: path.join(w.dir, 'no', 'parent') }), code('target_parent_missing'));
  const empty = path.join(w.dir, 'empty'); fs.mkdirSync(empty); await w.run({ target: empty }); same(w, empty);
});

test('damage, wrong password and cancel leave nothing under the final name', async t => {
  const w = await world(t, { password: PASSWORD }), damaged = path.join(w.dir, 'damaged'), bytes = fs.readFileSync(w.backup.file); bytes[bytes.length >> 1] ^= 1; fs.writeFileSync(damaged, bytes);
  await assert.rejects(w.run({ password: PASSWORD + '!' }), code('password_wrong')); await assert.rejects(w.run({ file: damaged }), code('damaged'));
  fs.writeFileSync(damaged, bytes.subarray(0, bytes.length >> 1)); await assert.rejects(w.run({ file: damaged }), error => /^data_backup\.(damaged|truncated)$/.test(error.code));
  for (const phase of ['unpacking', 'checking', 'finishing']) { const stop = new AbortController(); await assert.rejects(w.api.run({ file: w.backup.file, password: PASSWORD, target: w.target }, { ...w.ctx, signal: stop.signal, phase: name => { if (name === phase) { stop.abort(); if (name === 'finishing') throw stop.signal.reason; } } }), { name: 'AbortError' }); }
  assert.deepEqual(fs.readdirSync(w.dir).sort(), ['damaged', 'data', 'data-components', 'out']); assert.deepEqual(census(w.base), w.before);
});

test('a killed restore is cleared by the next one; the staging folder of a living process or a foreign one is not', async t => {
  const w = await world(t), staging = w.target + '.incomplete'; const mark = pid => { fs.mkdirSync(staging, { recursive: true }); fs.writeFileSync(path.join(staging, DataRestore.MARK), JSON.stringify({ kind: 'ruyi-incomplete', pid })); fs.writeFileSync(path.join(staging, 'half'), 'x'); };
  mark(4); await assert.rejects(w.run(), code('target_busy')); fs.rmSync(path.join(staging, DataRestore.MARK)); await assert.rejects(w.run(), code('target_not_empty')); assert.ok(fs.existsSync(path.join(staging, 'half')));
  mark(99999); await w.run(); assert.ok(!fs.existsSync(staging)); same(w, w.target); assert.ok(!fs.existsSync(path.join(w.target, DataRestore.MARK)));
  // Killed while the mark was written: nothing but an empty mark, or nothing at all.
  for (const half of [true, false]) { fs.rmSync(w.target, { recursive: true }); fs.rmSync(w.target + '-components', { recursive: true, force: true }); fs.mkdirSync(staging); if (half) fs.writeFileSync(path.join(staging, DataRestore.MARK), ''); await w.run(); same(w, w.target); }
});

test('a file that was changed on the disk after writing is noticed', async t => {
  const w = await world(t); let once = true;
  await assert.rejects(w.api.run({ file: w.backup.file, target: w.target }, { ...w.ctx, phase: name => { if (name === 'checking' && once) { once = false; fs.writeFileSync(path.join(w.target + '.incomplete', 'usage', '2026-10.jsonl'), 'changed'); } } }), code('written_differs'));
  assert.ok(!fs.existsSync(w.target));
});

const vaultFiles = base => { const put = (rel, value) => { fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true }); fs.writeFileSync(path.join(base, rel), typeof value === 'string' ? value : JSON.stringify(value)); };
  put('credential-vault-v1.json', { schema: 1, sealed: true }); put('credential-import-v1.json', { version: 1 }); put('privacy-scopes/a.json', '{}'); put('config.json.prev', '{"credentialRefsV1":{}}'); put('config.json.bak-1', '{}'); put('external-bot-credentials.json', { schema: 1 });
  put('config.json', { credentialEncryptionV1: true, credentialRefsV1: { version: 1 }, credentialWithheldRefsV1: [1], providers: [{ id: 'p', apiKey: '' }] }); };

test('locked secrets are locked again with the password, or set aside so that the program can start', async t => {
  const w = await world(t, { password: PASSWORD, secrets: { vault: Buffer.from('master').toString('base64') }, prepare: vaultFiles }), result = await w.run();
  assert.deepEqual(w.calls, [['vault', 'master']]); assert.equal(result.relocked, true); assert.deepEqual(result.aside, []); assert.equal(JSON.parse(fs.readFileSync(path.join(w.target, 'credential-vault-v1.json'))).again, true); assert.ok(JSON.parse(fs.readFileSync(path.join(w.target, 'config.json'))).credentialRefsV1);
  const v = await world(t, { prepare: vaultFiles, locks: { vaultOpens: async () => false } }), other = await v.run(), config = JSON.parse(fs.readFileSync(path.join(v.target, 'config.json')));
  assert.deepEqual(other.aside.sort(), ['config.json.bak-1', 'config.json.prev', 'credential-import-v1.json', 'credential-vault-v1.json', 'privacy-scopes']); assert.deepEqual(Object.keys(config).sort(), ['credentialEncryptionV1', 'providers']);
  assert.equal(fs.readFileSync(path.join(v.target, DataRestore.LOCKED, 'config.json.prev'), 'utf8'), '{"credentialRefsV1":{}}');
  const same = await world(t, { prepare: vaultFiles }), kept = await same.run(); assert.deepEqual(kept.aside, []); // the same account on the same computer
});

test('scheduled tasks rest after a restore unless the user declines; what is left of the former bots stays as it is', async t => {
  const prepare = base => { fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ configExplicitKeysV1: ['locale'], locale: 'zh-CN' })); fs.writeFileSync(path.join(base, 'scheduler', 'tasks-v1.json'), JSON.stringify({ schema: 1, tasks: { a: {} } })); fs.writeFileSync(path.join(base, 'external-bots', 'state-v1.json'), JSON.stringify({ connections: [{ id: 'x', enabled: true }] })); };
  const w = await world(t, { prepare }), result = await w.run(); assert.deepEqual(result.paused, ['tasks']);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.target, 'config.json'))), { configExplicitKeysV1: ['locale', 'schedulerEnabledV1'], locale: 'zh-CN', schedulerEnabledV1: false }); assert.equal(JSON.parse(fs.readFileSync(path.join(w.target, 'external-bots', 'state-v1.json'))).connections[0].enabled, true);
  const second = path.join(w.dir, 'second'); assert.deepEqual((await w.run({ target: second, pauseAutomation: false })).paused, []); same(w, second);
});

test('a task that ran between backup and restore does not run again when scheduled tasks are switched on; later runs are not lost', async t => {
  // Backup on Monday evening. The tasks of Tuesday 08:00 run. Restore at 10:00, then the user switches scheduled tasks on.
  const HOUR = 3600000, eight = new Date(2026, 4, 5, 8, 0, 0).getTime(), day = 24 * HOUR, daily = { kind: 'daily', at: '08:00', tz: 'local' }, once = { kind: 'once', date: '2026-05-05', at: '08:00', tz: 'local' };
  const queued = task('queued', daily, eight + day); queued.state.queuedOccurrence = { dueMs: eight, snapshot: task('queued', daily, eight) }; queued.state.again = { at: new Date(eight).toISOString(), dueMs: eight, tries: 1 };
  const put = (base, enabled) => { fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ schedulerEnabledV1: enabled })); fs.writeFileSync(path.join(base, 'scheduler', 'tasks-v1.json'), JSON.stringify({ schema: 1, tasks: [task('daily', daily, eight), task('once', once, eight), queued] })); fs.writeFileSync(path.join(base, 'scheduler', 'fires-v1.ndjson'), ''); };
  const w = await world(t, { prepare: base => put(base, true) }); assert.deepEqual((await w.run()).paused, ['tasks']); assert.deepEqual(census(w.base), w.before);
  const first = startTasks(w.target, { now: eight + 2 * HOUR, enable: true }); assert.deepEqual(first.runs, []); const next = id => first.tasks.find(row => row.id === id).state.nextFireAt;
  assert.deepEqual([next('daily'), next('queued'), next('once')], [new Date(eight + day).toISOString(), new Date(eight + day).toISOString(), '']);
  // Ruyi was closed on Wednesday at 08:00: that run was made by nobody, and is made up as always.
  assert.deepEqual(startTasks(w.target, { now: eight + day + HOUR }).runs.sort(), [['daily', 'late', new Date(eight + day).toISOString()], ['queued', 'late', new Date(eight + day).toISOString()]]);
  // They were off at the time of the backup: the same. The page says so too, because a one-time task has to be set again.
  const off = await world(t, { prepare: base => put(base, false) }); assert.deepEqual((await off.run()).paused, ['tasks']);
  assert.ok(JSON.parse(fs.readFileSync(path.join(off.target, 'scheduler', 'tasks-v1.json'))).tasks.every(row => !('nextFireAt' in row.state) && !('queuedOccurrence' in row.state) && !('again' in row.state)));
  // Without the tick nothing is changed.
  const kept = path.join(w.dir, 'kept'); await w.run({ target: kept, pauseAutomation: false }); same(w, kept);
});

// ── found by the independent review of 3.2 ──────────────────────────────────────────────────────────────────────────
test('a name that changed its case, or turned from file to folder during the backup, does not spoil the restore', async t => {
  const put = (base, rel, body) => { const file = path.join(base, ...rel.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
  const w = await world(t, { prepare: base => { put(base, 'skills/tool/Readme.md', 'eins'); put(base, 'skills/Gross/a.md', 'eins'); put(base, 'uploads/x1/out', 'Datei'); put(base, 'uploads/x2/out/in.txt', 'Ordner'); },
    idle: base => { if (!fs.existsSync(path.join(base, 'skills', 'Gross')) || fs.readdirSync(path.join(base, 'skills')).includes('gross')) return; fs.renameSync(path.join(base, 'skills/tool/Readme.md'), path.join(base, 'skills/tool/README.md')); fs.renameSync(path.join(base, 'skills/Gross'), path.join(base, 'skills/gross')); fs.rmSync(path.join(base, 'uploads/x1/out')); put(base, 'uploads/x1/out/in.txt', 'jetzt Ordner'); fs.rmSync(path.join(base, 'uploads/x2/out'), { recursive: true }); put(base, 'uploads/x2/out', 'jetzt Datei'); } });
  assert.ok(w.before.has('skills/tool/README.md') && w.before.has('uploads/x1/out/in.txt')); await w.run(); same(w, w.target); assert.ok(fs.readdirSync(path.join(w.target, 'skills')).includes('gross'));
});

test('damaged settings are not replaced by nearly empty ones when tasks are switched off', async t => {
  const w = await world(t, { prepare: base => { fs.writeFileSync(path.join(base, 'config.json'), ''); fs.writeFileSync(path.join(base, 'config.json.prev'), '{"providers":[{"id":"p"}]}'); fs.writeFileSync(path.join(base, 'scheduler', 'tasks-v1.json'), '{"schema":1,"tasks":{"a":{}}}'); } });
  assert.deepEqual((await w.run()).paused, ['tasks']); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.target, 'config.json'))), { providers: [{ id: 'p' }], schedulerEnabledV1: false });
});

test('a mark that a killed restore left behind is no data, and a second key folder does not overwrite the first', async t => {
  const mark = JSON.stringify({ kind: 'ruyi-incomplete', pid: 1 }), w = await world(t, { prepare: base => { fs.writeFileSync(path.join(base, DataRestore.MARK), mark); fs.writeFileSync(path.join(base + '-components', DataRestore.MARK), mark); } });
  await w.run(); assert.ok(!fs.existsSync(path.join(w.target, DataRestore.MARK)) && !fs.existsSync(path.join(w.target + '-components', DataRestore.MARK)));
  const v = await world(t, { prepare: base => { fs.writeFileSync(path.join(base, 'credential-vault-v1.json'), '{"second":true}'); fs.mkdirSync(path.join(base, 'privacy-scopes')); fs.writeFileSync(path.join(base, 'privacy-scopes', 'a.json'), '{}'); for (const name of ['credential-vault-v1.json', 'privacy-scopes/b.json']) { const file = path.join(base, DataRestore.LOCKED, ...name.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '{"first":true}'); } }, locks: { vaultOpens: async () => false } });
  const result = await v.run(); assert.equal(result.lockedIn, DataRestore.LOCKED + '-2'); assert.equal(fs.readFileSync(path.join(v.target, DataRestore.LOCKED, 'credential-vault-v1.json'), 'utf8'), '{"first":true}'); assert.equal(fs.readFileSync(path.join(v.target, result.lockedIn, 'credential-vault-v1.json'), 'utf8'), '{"second":true}'); assert.ok(fs.existsSync(path.join(v.target, result.lockedIn, 'privacy-scopes', 'a.json')));
});

test('the old switch of the withdrawn encryption is not restored: without its list the next start would take normal data for encrypted', async t => {
  const settings = name => ({ locale: 'de', name, workDataEncryptionV1: true, workDataEncryptionExperimentalV1: true }), w = await world(t, { prepare: base => { for (const name of ['config.json', 'config.json.prev']) fs.writeFileSync(path.join(base, name), JSON.stringify(settings(name))); } });
  for (const pauseAutomation of [true, false]) {
    const target = path.join(w.dir, 'ohne ' + pauseAutomation); await w.run({ target, pauseAutomation });
    for (const name of ['config.json', 'config.json.prev']) { const value = JSON.parse(fs.readFileSync(path.join(target, name))); assert.deepEqual([value.locale, value.name, Object.keys(value).filter(key => /encryption/i.test(key))], ['de', name, []]); }
  }
  const plain = await world(t), had = fs.readFileSync(path.join(plain.base, 'config.json')); await plain.run({ pauseAutomation: false }); assert.deepEqual(fs.readFileSync(path.join(plain.target, 'config.json')), had, 'other settings keep every byte');
});
