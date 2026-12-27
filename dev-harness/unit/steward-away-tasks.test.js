'use strict';
// Plan 170-9: what the person is told about scheduled tasks that did not run while they were away. The scheduler writes one line for a gap, however
// long it was; here the numbers are compared with the plan itself, before and after the scheduler has written its line.
require('../lib/self-isolate-home.js');
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');
const names = ['startScheduler', 'stopScheduler', 'schedulerRuntime', 'schedulerNotRun', 'schedulerReadFireRows', 'schedulerSaveTasks', 'stewardAwayReport', 'normalizeSchedulerTask', 'nextFireAt', 'readConfig', 'WorkDataMaintenanceHooks'];
const MIN = 60000, HOUR = 60 * MIN, iso = ms => new Date(ms).toISOString(), HALF = { kind: 'cron', expr: '*/30 * * * *' };
const roots = [];
let srv, root;
// Ruyi was closed from nine hours ago until now. The tables are written as it left them.
const slot = Math.floor(Date.now() / (30 * MIN)) * 30 * MIN, due = slot - 18 * 30 * MIN + 30 * MIN, left = due - 10 * MIN;
const times = to => Math.floor((to - due) / (30 * MIN)) + 1;   // 18, or 19 when the clock passes a half hour meanwhile
function world(tasks, fires = []) {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-unit-away-tasks-')); roots.push(root);
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
  fs.mkdirSync(path.join(root, 'scheduler'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 7, activeProvider: 'fake', permissionMode: 'default', includeWorkbenchMcp: false, defaultWorkspace: root,
    desktopMcp: { enabled: false, autodetect: false }, schedulerEnabledV1: true, stewardEnabledV1: true, providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9', apiKey: 'k', model: 'm', models: [{ id: 'm', label: 'm' }] }] }));
  srv = loadServerInternals(names);
  const rows = tasks.map(({ id, state, ...task }) => {
    const made = srv.normalizeSchedulerTask({ id, title: id, payload: { kind: 'reminder', text: 'x' }, target: { mode: 'new-session' }, ...task }, left); assert.ok(made.ok, JSON.stringify(made));
    return { ...made.task, id, state: { ...made.task.state, enabled: true, nextFireAt: iso(due), ...state } };
  });
  fs.writeFileSync(path.join(root, 'scheduler', 'tasks-v1.json'), JSON.stringify({ schema: 1, tasks: rows }));
  fs.writeFileSync(path.join(root, 'scheduler', 'fires-v1.ndjson'), fires.map((row, i) => JSON.stringify({ seq: i + 1, ...row }) + '\n').join(''));
}
// As 13 startServerInner does it: inside the admission of the warm-up, which can be over before the first tick has done anything.
const start = async () => { const config = await srv.readConfig(); assert.equal(await srv.WorkDataMaintenanceHooks.fresh('boot-warmup', () => srv.startScheduler(config)), true); await settled(); };
async function settled() { for (let i = 0; i < 100; i++) { await new Promise(resolve => setTimeout(resolve, 20)); if (!srv.schedulerRuntime.lateQueue.length && !srv.schedulerRuntime.ticking && !srv.schedulerRuntime.inFlightTaskIds.size) return; } }
const told = async (to = Date.now()) => Object.fromEntries((await srv.schedulerNotRun(left, to)).tasks.map(row => [row.taskId, row.counts]));
test.afterEach(() => srv.stopScheduler());
test.after(() => { for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true }); });

test('a task every half hour, nine hours closed: eighteen times, also when the page asks before the scheduler has started', async () => {
  world([{ id: 'sch_short', schedule: HALF, policy: { onMissed: 'skip' } }, { id: 'sch_made_up', schedule: HALF }, { id: 'sch_daily', schedule: { kind: 'daily', at: '08:00' }, policy: { onMissed: 'skip' } }]);
  const to = Date.now(), daily = srv.nextFireAt({ kind: 'daily', at: '08:00' }, due) <= to ? 2 : 1;
  const expected = { sch_short: { missed: times(to) }, sch_made_up: { missed: times(to) - 1 }, sch_daily: { missed: daily } };
  assert.deepEqual(await told(to), expected, 'at the first look, half a second before the scheduler starts');
  await start();
  const rows = await srv.schedulerReadFireRows();
  assert.equal(rows.filter(row => row.taskId === 'sch_short').length, 1, 'one line for the whole gap');
  assert.equal(rows.find(row => row.taskId === 'sch_made_up' && row.phase === 'reconciled').outcome, 'succeeded');
  assert.deepEqual(await told(to), expected, 'and after a reload, although the lines were written after the person had come back');
  srv.schedulerRuntime.tasks.find(task => task.id === 'sch_short').schedule = { kind: 'daily', at: '03:00' };
  assert.deepEqual(await told(to), expected, 'a plan that was changed since does not change what happened');
  assert.deepEqual((await srv.schedulerNotRun(to, Date.now() + HOUR)).tasks, [], 'and nothing of it is told again for the next absence');
});

test('a run that the end of the program cut off: its result is unknown, and the times after it were missed', async () => {
  const key = 'sch_cut@' + iso(due), base = { taskId: 'sch_cut', title: 'sch_cut', occurrenceKey: key, dueAt: iso(due), runId: 'srun_1', executionGeneration: 1, mode: 'ontime' };
  world([{ id: 'sch_cut', schedule: HALF, state: { inFlightRunId: 'srun_1', lastFiredAt: iso(due + 1000) } }], [{ at: iso(due + 1000), ...base, phase: 'registered' }, { at: iso(due + 1100), ...base, phase: 'dispatched' }, { at: iso(due + 1200), ...base, phase: 'running' }]);
  const to = Date.now();
  await start();
  assert.deepEqual(await told(to), { sch_cut: { unknown: 1, missed: times(to) - 1 } });
});

test('a line of 3.3 is counted by the plan of now; one that ran on time in between was not missed; a very long gap says "at least"', async () => {
  const line = (id, more) => ({ at: iso(Date.now()), taskId: id, title: id, occurrenceKey: id + '@' + iso(due), dueAt: iso(due), runId: '', executionGeneration: 0, mode: 'late', phase: 'reconciled', outcome: 'skipped', error: 'grace_expired', ...more });
  const later = due + 60 * MIN, future = { nextFireAt: iso(Date.now() + HOUR) };
  world([{ id: 'sch_old', schedule: HALF, state: future }, { id: 'sch_minute', schedule: { kind: 'cron', expr: '* * * * *' }, state: future }],
    [line('sch_old'), line('sch_old', { occurrenceKey: 'sch_old@' + iso(later), dueAt: iso(later), at: iso(later), mode: 'ontime', outcome: 'succeeded', error: undefined }), line('sch_minute')]);
  const to = Date.now(), { tasks } = await srv.schedulerNotRun(left, to);
  assert.deepEqual(tasks.map(row => [row.taskId, row.counts.missed, row.atLeast]), [['sch_old', times(to) - 1, undefined], ['sch_minute', 501, true]]);
});

test('what waited until the next times had come was left out for those as well, for the same reason; what has a line of its own is not counted twice', async () => {
  const future = { nextFireAt: iso(Date.now() + HOUR) }, tasks = { sch_look: 30, sch_queue: 120, sch_late: 30, sch_asked: 30, sch_long: 120, sch_slept: 30, sch_woke: 30 };   // how many minutes a run may take
  const run = (id, from, minutes, more) => { const at = due + from * MIN; return { at: iso(at + minutes * MIN + 1000), taskId: id, title: id, occurrenceKey: id + '@' + iso(due), dueAt: iso(due), runId: 'srun_' + id + from, executionGeneration: 1, mode: 'ontime', phase: 'reconciled', outcome: 'skipped', durationMs: minutes * MIN + 1000, ...more }; };
  world(Object.entries(tasks).map(([id, timeoutMinutes]) => ({ id, schedule: HALF, state: future, policy: { timeoutMinutes } })), [run('sch_look', 0, 30, { error: 'steward_model', schedule: HALF }), run('sch_queue', 0, 95, { error: 'queue_timeout' }),
    run('sch_late', 120, 0, { mode: 'late', phase: 'registered', outcome: undefined, durationMs: undefined }), run('sch_late', 120, 31, { mode: 'late', error: 'steward_model' }),   // made up for two hours later, and nobody answered then either
    run('sch_asked', 5, 31, { mode: 'manual', error: 'steward_model', occurrenceKey: 'sch_asked@' + iso(due + 5 * MIN), dueAt: iso(due + 5 * MIN) }), run('sch_asked', 37, 1, { mode: 'late', outcome: 'succeeded', occurrenceKey: 'sch_asked@' + iso(due + 30 * MIN), dueAt: iso(due + 30 * MIN) }),   // he asked for it: the one of the plan came afterwards
    run('sch_long', 0, 95, { outcome: 'succeeded' }),                          // it was at work all the time: nothing was left out
    run('sch_slept', 0, 95, { error: 'steward_model' }), run('sch_woke', 0, 95, { outcome: 'succeeded' })]);   // it may take half an hour: the computer slept, and it ended after that
  await srv.schedulerNotRun(left, Date.now()); srv.schedulerRuntime.tasks.find(task => task.id === 'sch_look').schedule = { kind: 'daily', at: '03:00' };   // changed since: his line knows the old plan
  assert.deepEqual(await told(), { sch_look: { noAnswer: 2 }, sch_queue: { busy: 4 }, sch_late: { missed: 4, noAnswer: 2 }, sch_asked: { noAnswer: 1 }, sch_slept: { noAnswer: 2, missed: 2 }, sch_woke: { missed: 2 } });
  assert.deepEqual(Object.fromEntries((await srv.schedulerNotRun(due + 20 * MIN, due + 40 * MIN)).tasks.map(row => [row.taskId, row.counts])).sch_queue, { busy: 1 }, 'of the four only the one that fell into the absence');
});

test('the table of tasks is held by another program: the report says that something could not be read, not that nothing was missed', async () => {
  world([{ id: 'sch_short', schedule: HALF, policy: { onMissed: 'skip' } }]);
  const file = path.join(root, 'scheduler', 'tasks-v1.json'), { readFile, open } = fs.promises, away = { from: iso(left), to: iso(Date.now()), seq: -1, upTo: -1 };
  const held = work => async (name, ...rest) => { if (path.resolve(String(name)) === path.resolve(file)) throw Object.assign(new Error('held'), { code: 'EBUSY' }); return work.call(fs.promises, name, ...rest); };
  Object.assign(fs.promises, { readFile: held(readFile), open: held(open) });
  try { const { unread, tasks } = await srv.stewardAwayReport(away, await srv.readConfig()); assert.deepEqual([unread, tasks], [['tasks'], []]); }
  finally { Object.assign(fs.promises, { readFile, open }); }
  const { unread, tasks } = await srv.stewardAwayReport(away, await srv.readConfig());
  assert.deepEqual([unread, tasks.map(row => row.taskId)], [[], ['sch_short']], 'read again as soon as it is free');
});

test('tasks every minute, with a time zone as the settings page makes them: counted without holding up the program', async () => {
  const minute = { kind: 'cron', expr: '* * * * *', tz: 'Asia/Shanghai' };
  world([{ id: 'sch_a', schedule: minute }, { id: 'sch_b', schedule: { ...minute, tz: 'Europe/Berlin' } }]);
  const real = globalThis.setImmediate; let rests = 0;       // where it steps aside for everybody else who wants something of the program
  globalThis.setImmediate = (...rest) => { rests++; return real(...rest); };
  const before = process.cpuUsage(), { tasks } = await srv.schedulerNotRun(left, Date.now()).finally(() => { globalThis.setImmediate = real; }), { user } = process.cpuUsage(before);
  assert.deepEqual(tasks.map(row => [row.taskId, row.counts.missed, row.atLeast]), [['sch_a', 500, true], ['sch_b', 500, true]]);
  assert.ok(rests >= 20, 'a thousand steps, ' + rests + ' rests');
  assert.ok(user < 3e6, 'a thousand steps take a fraction of a second, not six: ' + Math.round(user / 1000) + ' ms of work');
});

test('the page asks before the scheduler has started: a run that was cut before its last line gets its end all the same', async () => {
  const base = { taskId: 'sch_cut', title: 'sch_cut', occurrenceKey: 'sch_cut@' + iso(due), dueAt: iso(due), runId: 'srun_1', executionGeneration: 1, mode: 'ontime' };
  world([{ id: 'sch_cut', schedule: HALF, policy: { onMissed: 'skip' }, state: { nextFireAt: iso(due + 30 * MIN), lastFiredAt: iso(due + 1000), lastResult: 'succeeded' } }], [{ at: iso(due + 1000), ...base, phase: 'registered' }, { at: iso(due + 1200), ...base, phase: 'running' }]);
  await srv.schedulerNotRun(left, Date.now()); await start();
  assert.deepEqual((await srv.schedulerReadFireRows()).filter(row => row.runId === 'srun_1').map(row => [row.phase, row.outcome]).at(-1), ['reconciled', 'succeeded']);
});
