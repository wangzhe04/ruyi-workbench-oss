'use strict';
// The program's own log, logs/workbench-<day>.ndjson, on ordinary data: what gets into it, what a reader of it is told, what the
// cleaner removes. The real functions of the program on an invented data folder; only the clock is set, and the disk is held or broken.
require('../lib/self-isolate-home');
const runner = require('node:test'), { mock } = runner, assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 日志-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'logEvent', 'flushWorkbenchLogs', 'readWorkbenchAudit', 'readLogTailSnapshot',
  'buildOpsMetrics', 'sweepLogsStore'], { withEval: true });
const LOGS = api.paths.logs, SETTINGS = JSON.stringify({ configSchema: 7, locale: 'zh-CN' }), DAY = '2026-03-20', DAY_MS = 86400000;
const test = (name, body) => runner.test(name, { timeout: 60000 }, body);     // only so that a broken program fails here instead of hanging

const clock = at => mock.timers.setTime(Date.parse(at)), days = (n, from = DAY) => new Date(Date.parse(from) + n * DAY_MS).toISOString().slice(0, 10);
const file = (day = DAY) => path.join(LOGS, 'workbench-' + day + '.ndjson'), text = day => fs.readFileSync(file(day), 'utf8');
const log = (kind, more) => api.logEvent({ kind, ...more }), written = () => api.flushWorkbenchLogs();
const kinds = async options => (await api.readWorkbenchAudit(50, options)).map(entry => entry.type);
const clean = async (keep = 7) => { const result = { freedBytes: 0, actions: [] }; await api.sweepLogsStore({ logsKeepDays: keep }, result); return result; };
// Everybody who reads the log. A row of kind "intervention" shows up in all three, by its source.
const READERS = { 'the list of what happened': () => api.readWorkbenchAudit(50), 'the page with the log': () => api.readLogTailSnapshot(50), 'the numbers of the week': () => api.buildOpsMetrics(7) };
const refused = failure => { assert.match(String(failure.code), /^work_data/, failure.stack); assert.equal(failure.statusCode, 503); return true; };

// ---- the disk: a write to the log can be held or fail, a file can change whenever it is touched, times can stand still
const disk = {}, original = { appendFile: fsp.appendFile, open: fsp.open, stat: fsp.stat }, lstat = fs.lstatSync;
fsp.appendFile = async (name, ...rest) => { if (disk.write && path.dirname(name) === LOGS) await disk.write(); return original.appendFile(name, ...rest); };
fsp.stat = async (name, options) => { disk.touch?.(name); return disk.still?.name === name && options?.bigint ? disk.still.stat : original.stat(name, options); };
fs.lstatSync = (name, options) => disk.still?.name === name && options?.bigint ? disk.still.lstat : lstat(name, options);
fsp.open = async (name, ...rest) => {
  disk.touch?.(name, true);
  const handle = await original.open(name, ...rest);
  return disk.still?.name !== name ? handle : new Proxy(handle, { get(target, key) {
    if (key === 'stat') return async () => disk.still.stat;
    const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
  } });
};
// The next write to the log stops: `reached` tells that it is there, `release` lets it go on.
const held = [];
function holdWrite() {
  const point = {}, open = new Promise(resolve => { point.release = resolve; }); held.push(point);
  point.reached = new Promise(resolve => { disk.write = () => { disk.write = null; resolve(); return open; }; }); return point;
}
const said = [], stderr = process.stderr.write;     // what the program prints when a row is lost
process.stderr.write = (chunk, ...rest) => /^work_data/.test(String(chunk)) ? (said.push(String(chunk)), true) : stderr.call(process.stderr, chunk, ...rest);

runner.before(() => { mock.timers.enable({ apis: ['Date'], now: Date.parse(DAY + 'T12:00:00.000Z') }); });
runner.beforeEach(async () => {
  Object.assign(disk, { write: null, touch: null, still: null }); held.splice(0).forEach(point => point.release()); await api.flushWorkbenchLogs({ allowFailure: true });
  api.__eval('auditLogFailures.clear()');     // a gap that a failed case left behind is not the next one's
  fs.rmSync(LOGS, { recursive: true, force: true }); fs.mkdirSync(LOGS, { recursive: true }); fs.writeFileSync(api.paths.config, SETTINGS);
  clock(DAY + 'T12:00:00.000Z'); said.length = 0;
});
runner.after(() => { Object.assign(fsp, original); fs.lstatSync = lstat; process.stderr.write = stderr; mock.timers.reset(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });

test('2,000 rows of 40 tasks that run at the same time are all there, once, whole and in the order in which they happened', async () => {
  let happened = 0; const work = (task, length) => log('work', { task, n: happened++, length, text: '字'.repeat(length) });
  await Promise.all(Array.from({ length: 40 }, async (_, task) => {
    for (let i = 0; i < 50; i++) { work(task, task ? 10 : 20000); if (task && i % 3 === 0) await new Promise(setImmediate); }     // the first one all at once, 3 MB
  }));
  await written(); const rows = text().trimEnd().split('\n').map(JSON.parse), order = rows.map(row => row.n);
  assert.equal(order.length, 2000, 'rows are missing or there twice: ' + order.length); assert.ok(order.every((n, index) => n === index), 'not in order'); assert.ok(rows.every(row => row.text.length === row.length));
});

test('a row belongs to the day on which it happened, also when it reaches the disk after midnight', async () => {
  const late = holdWrite(); clock('2026-03-20T23:59:59.900Z'); log('late', { value: '夜' }); await late.reached; log('later');
  clock('2026-03-21T00:00:00.100Z'); log('early'); late.release(); await written();
  assert.equal(text('2026-03-20'), '{"ts":"2026-03-20T23:59:59.900Z","kind":"late","value":"夜"}\n{"ts":"2026-03-20T23:59:59.900Z","kind":"later"}\n');
  assert.equal(text('2026-03-21'), '{"ts":"2026-03-21T00:00:00.100Z","kind":"early"}\n'); assert.deepEqual(await kinds({ maxFiles: 7 }), ['late', 'later', 'early']); assert.deepEqual(await kinds(), ['early']);
});

test('one very long row is kept whole and does not hide what comes after it', async () => {
  const value = '长'.repeat(900000); log('before'); log('long', { value }); await written();
  assert.ok(text().split('\n')[1] === JSON.stringify({ ts: DAY + 'T12:00:00.000Z', kind: 'long', value }), 'the long row is not whole');
  log('after'); assert.deepEqual(await kinds(), ['before', 'long', 'after']); assert.equal((await api.readWorkbenchAudit(2))[0].detail.value.length, value.length);
  assert.deepEqual((await api.readLogTailSnapshot(50)).lines.map(line => JSON.parse(line).kind), ['after'], 'the page only reads the last 2 MB');
});

test('whoever reads the log sees everything that happened before, and does not wait for what comes later', async () => {
  for (const [name, read] of Object.entries(READERS)) {
    const first = holdWrite(); log('intervention', { source: 'before: ' + name }); await first.reached;
    let answer; const reading = read().then(value => { answer = JSON.stringify(value); });
    log('intervention', { source: 'later: ' + name }); await Promise.race([reading, new Promise(resolve => setTimeout(resolve, 150))]);     // time to answer too early
    assert.equal(answer, undefined, name + ' answers although a row is still on its way to the disk');
    const later = holdWrite(); first.release(); await later.reached;
    await Promise.race([reading, new Promise(resolve => setTimeout(resolve, 20000).unref())]); later.release();
    assert.ok(answer, name + ' waits for a row that came after the question'); assert.deepEqual([answer.includes('before: ' + name), answer.includes('later: ' + name)], [true, false], name); await written();
  }
});

test('when a row cannot be written the program goes on; readers are told that the log has a gap, until that day is written again', async () => {
  const old = file(days(-30)); fs.writeFileSync(old, '{"kind":"old"}\n');
  disk.write = () => { throw Object.assign(Error('no space left, 内容 geheim'), { code: 'ENOSPC' }); }; assert.doesNotThrow(() => log('lost', { value: 'geheim' }));
  for (let again = 0; again < 2; again++) for (const [name, read] of Object.entries(READERS)) await assert.rejects(read(), refused, name + ' hides the gap');
  await assert.rejects(clean(), refused); assert.ok(fs.existsSync(old), 'nothing is removed while the log has a gap');
  assert.ok(said.length && !/geheim|space|内容/.test(said.join('')), 'printed: ' + said.join('')); assert.ok(said.every(line => /^[a-z_.]+\n$/.test(line)));
  disk.write = null; log('healthy'); assert.deepEqual(await kinds(), ['healthy']); for (const read of Object.values(READERS)) await read(); assert.equal((await clean()).actions.length, 1);
});

test('a day that can be written again does not hide the gap of another day', async () => {
  const fail = () => { throw Object.assign(Error('locked'), { code: 'EIO' }); }, gap = name => assert.rejects(kinds({ maxFiles: 7 }), refused, name);
  disk.write = fail; clock('2026-03-20T23:00:00.000Z'); log('lost on the 20th'); await gap(); clock('2026-03-21T01:00:00.000Z'); log('lost on the 21st'); await gap();
  disk.write = null; log('21st'); await gap('the gap of the 20th is hidden'); log('21st again'); await gap('the gap of the 20th is hidden');
  clock('2026-03-20T23:30:00.000Z'); log('20th'); assert.deepEqual(await kinds({ maxFiles: 7 }), ['20th', '21st', '21st again']);
});

test('damaged rows are left out, and a row is found by its kind although 2 MB of others came after it', async () => {
  const row = (kind, more) => JSON.stringify({ ts: DAY + 'T08:00:00.000Z', kind, ...more }) + '\n';
  fs.writeFileSync(file(), '{half\n\n[1]\nnull\n' + row('intervention', { source: 'steer' }) + row('mission_start', { value: 'x'.repeat(2300000) }) + row('noise').repeat(40) + row('last') + '{"kind":"torn');
  assert.deepEqual(await api.readWorkbenchAudit(1, { kinds: new Set(['intervention']) }).then(list => list.map(entry => entry.detail.source)), ['steer']);
  assert.deepEqual((await api.readWorkbenchAudit(2, { excludeKinds: new Set(['noise']) })).map(entry => entry.type), ['mission_start', 'last']);
  assert.deepEqual((await kinds()).slice(-2), ['noise', 'last']);
  const week = await api.buildOpsMetrics(7); assert.deepEqual([week.interventions, week.missions.started], [{ total: 1, bySource: { steer: 1 } }, 1]);
});

test('the numbers of the last 7 days are counted from today, not from the last row', async () => {
  log('intervention', { source: 'steer' }); await written(); const total = async () => (await api.buildOpsMetrics(7)).interventions.total;
  clock(days(7) + 'T23:59:59.999Z'); assert.equal(await total(), 1); clock(days(8) + 'T00:00:00.000Z'); assert.equal(await total(), 0); assert.equal(text().split('\n').length, 2);
});

test('the cleaner removes whole days by the date in the file name and today\'s date, and nothing else', async () => {
  for (let n = -10; n <= 0; n++) {     // the time of the last change says the opposite: a copy or a backup program can set it
    const changed = new Date(n < -7 ? Date.parse(DAY) : 0); fs.writeFileSync(file(days(n)), '{"kind":"第 ' + n + ' 天"}\n'); fs.utimesSync(file(days(n)), changed, changed);
  }
  const others = ['desktop-2020-01-01.log', 'workbench-2020-01-01.ndjson.bak', 'workbench-2020-1-1.ndjson', '我的笔记-2020-01-01.ndjson']; others.forEach(name => fs.writeFileSync(path.join(LOGS, name), '留下'));
  const left = () => fs.readdirSync(LOGS).filter(name => !others.includes(name)).map(name => name.slice(10, 20)).sort(), sizes = [-10, -9, -8].map(n => fs.statSync(file(days(n))).size);
  const result = await clean(); assert.deepEqual(left(), [-7, -6, -5, -4, -3, -2, -1, 0].map(n => days(n))); assert.equal(result.freedBytes, sizes.reduce((sum, size) => sum + size));
  assert.deepEqual(result.actions.map(action => [action.store, action.action, action.detail, action.bytes]).sort((a, b) => a[2] < b[2] ? -1 : 1), [-10, -9, -8].map((n, index) => ['logs', 'delete', path.basename(file(days(n))), sizes[index]]));
  assert.equal((await clean()).actions.length, 0); clock(days(1) + 'T00:00:00.000Z'); await clean(); assert.deepEqual(left()[0], days(-6)); others.forEach(name => assert.ok(fs.existsSync(path.join(LOGS, name)), name));
});

test('the cleaner looks at an old day again before it removes it: a row that arrived since it read the file saves that day', async () => {
  // The cleaner opens the file six times: 1 may it be changed at all (`preflight`), 2 and 3 the complete reading (`readProof`: first
  // its rows are counted, then its bytes are read), 4 and 5 the second look (`proof.check`), 6 `preflight` again. The row arrives after
  // opening 2 and before opening 4. If slice 8 changes how often 01s opens a file, these two numbers have to move with it: the first
  // is the last opening before the bytes are read, the second the one that begins `proof.check`. Not later: between `proof.check` and
  // the last `preflight` there is a moment in which a row is still lost today.
  const old = file(days(-30)), start = '{"kind":"old"}\n', late = '{"kind":"late"}\n'; let saved = 0;
  for (let at = 1; ; at++) {     // the row arrives between the first complete reading and the second one: at once, then one step later, and so on
    fs.writeFileSync(old, start); let opened = 0, steps = 0, arrived = false;
    disk.touch = (name, opens) => { if (name !== old) return; if (opened >= 2 && opened < 4 && ++steps === at) { arrived = true; fs.appendFileSync(old, late); } if (opens) opened++; };
    const result = { freedBytes: 0, actions: [] }; await api.sweepLogsStore({ logsKeepDays: 7 }, result).catch(refused); disk.touch = null;
    if (!arrived) { assert.deepEqual([fs.existsSync(old), result.actions.length], [false, 1], 'an old day that nobody touches goes'); break; }
    assert.ok(fs.existsSync(old), 'the late row was removed with the day, it came at step ' + at); assert.equal(text(days(-30)), start + late); assert.deepEqual(result, { freedBytes: 0, actions: [] }); saved++;
  }
  assert.ok(saved > 0, 'the cleaner does not look again');
});

test('before the shown log is shared, it is looked at again: a new or changed row is noticed, even with the same size and times', async () => {
  log('one', { value: 'aaa' }); await written(); const show = () => api.readLogTailSnapshot(50, { stable: true }), changed = failure => /^(work_data|privacy\.export_source_changed)/.test(failure.code);
  const shown = await show(); await shown.check(); await shown.check(); log('two'); await written(); await assert.rejects(shown.check(), changed, 'a new row');
  const again = await show(); assert.equal(again.count, 2); disk.still = { name: file(), stat: await original.stat(file(), { bigint: true }), lstat: lstat(file(), { bigint: true }) };
  await again.check(); fs.writeFileSync(file(), text().replace('aaa', 'bbb')); await assert.rejects(again.check(), changed, 'a changed row');
});

test('a damaged config.json does not stop the log', async () => {
  // Until slice 9e of 3.3 the log asks config.json whether data is encrypted, and may refuse rows while it cannot read the answer.
  // This case becomes strict by itself as soon as `auditLogEnabled` is gone: then the row in between has to be there.
  const mayRefuse = api.__eval('typeof auditLogEnabled') === 'function'; let between = ['in between'];
  log('before'); await written(); fs.writeFileSync(api.paths.config, '{"configSchema":7,"loc'); log('in between');
  try { assert.deepEqual(await kinds(), ['before', ...between]); } catch (failure) { if (!mayRefuse || !refused(failure)) throw failure; between = []; }
  fs.writeFileSync(api.paths.config, SETTINGS); assert.deepEqual(await kinds(), ['before', ...between], 'the log stays closed although the settings can be read again');
  log('afterwards'); assert.deepEqual(await kinds(), ['before', ...between, 'afterwards']);
});
