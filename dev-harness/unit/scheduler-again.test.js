'use strict';
// A run that did not happen, and what is left of it (165: 53, 54, 55, 152). Real server.js, invented home, a clock of its own; only the turn
// itself is a stand-in, so that each test says how it ended.
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-scheduler-again-')), CLOCK = path.join(root, 'clock.txt'), MINUTE = 60000;
const setClock = ms => fs.writeFileSync(CLOCK, String(ms)), clock = () => Number(fs.readFileSync(CLOCK, 'utf8'));
const day = (h, m = 0, d = 4) => new Date(2027, 4, d, h, m).getTime();
setClock(day(8));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_SCHEDULER_CLOCK_FILE: CLOCK, WCW_SCHEDULER_TICK_MS: '300000', WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['schedulerRuntime', 'schedulerMergeRuns', 'schedulerTick', 'startScheduler', 'stopScheduler', 'schedulerLoad', 'schedulerSaveTasks', 'normalizeSchedulerTask', 'nextFireAt', 'createSession', 'SchedulerHooks', 'schedulerReadFireRows', 'schedulerNotRun', 'stewardImplScheduleRunNow'], { withEval: true });
const TASKS = path.join(root, 'scheduler', 'tasks-v1.json'), sleep = ms => new Promise(done => setTimeout(done, ms)), notices = [];
let answers = [], turns = [];
global.__turn = async input => {
  turns.push(input); const answer = answers.shift() || {};
  if (answer.busy) throw Object.assign(new Error('busy'), { code: 'SESSION_TURN_BUSY_ELSEWHERE', turnSource: 'http' });
  for (const event of answer.events || []) input.onEvent(event);
  if (answer.during) await answer.during();
  return { ok: true, result: { ok: !answer.errorClass, ...(answer.errorClass ? { errorClass: answer.errorClass } : {}) } };
};
before(async () => {
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, schedulerEnabledV1: true, desktopMcp: { enabled: false }, includeWorkbenchMcp: false }));
  app.__eval('runSessionTurn = input => __turn(input)');
  app.SchedulerHooks.onSchedulerNotice = async row => { notices.push(row); };
  await app.startScheduler({ schedulerEnabledV1: true });
});
after(() => { app.stopScheduler(); delete global.__turn; });
// One task alone, due at `at`. Its turns end one after the other as `ends` says.
async function task(schedule, { at = day(9), ends = [], ...rest } = {}) {
  setClock(at - MINUTE); answers = ends; turns = []; notices.length = 0;
  const made = app.normalizeSchedulerTask({ id: 'sch_' + Math.random().toString(36).slice(2, 10), title: 'report', schedule, payload: { kind: 'prompt', text: 'write it' }, ...rest }, clock());
  assert.equal(made.ok, true, made.message);
  app.schedulerRuntime.tasks.splice(0, Infinity, made.task); await app.schedulerSaveTasks();
  return made.task;
}
async function tick(at) {
  setClock(at); await app.schedulerTick();
  for (let i = 0; i < 400 && app.schedulerRuntime.inFlightTaskIds.size; i++) await sleep(10);
  assert.equal(app.schedulerRuntime.inFlightTaskIds.size, 0, 'the run has come to its end');
}
const once = { kind: 'once', date: '2027-05-04', at: '09:00' }, daily = { kind: 'daily', at: '09:00' }, next = one => Date.parse(one.state.nextFireAt);
const rows = async one => (await app.schedulerReadFireRows()).filter(row => row.taskId === one.id && row.phase === 'reconciled').map(row => row.outcome + ':' + (row.error || ''));

test('53: "only once" at a minute when its thread is busy: it runs as soon as the thread is free', async () => {
  const thread = await app.createSession({ title: 'mine', cwd: root });
  const one = await task(once, { ends: [{ busy: true }, { busy: true }, {}], target: { mode: 'existing-session', sessionId: thread.id } });
  await tick(day(9)); assert.equal(next(one), day(9, 5), 'looked at again in five minutes');
  await tick(day(9, 3)); assert.equal(turns.length, 1);
  await app.schedulerSaveTasks(); assert.equal(app.normalizeSchedulerTask(JSON.parse(fs.readFileSync(TASKS, 'utf8')).tasks[0], clock()).task.state.again.dueMs, day(9), 'a restart does not forget what it was due for');
  await tick(day(9, 5)); await tick(day(9, 10));
  assert.deepEqual(await rows(one), ['skipped:target_busy', 'skipped:target_busy', 'succeeded:']); assert.equal(one.state.nextFireAt, '', 'and then never again');
  assert.equal(notices.length, 0); assert.deepEqual((await app.schedulerNotRun(day(8), day(10))).tasks, [], 'it did run: nothing to report');
});

test('53: a thread that stays busy past the time of grace: given up, and the person hears of it', async () => {
  const thread = await app.createSession({ title: 'mine', cwd: root });
  const one = await task(once, { ends: Array(9).fill({ busy: true }), target: { mode: 'existing-session', sessionId: thread.id }, policy: { graceMinutes: 12 } });
  for (const minute of [0, 5, 10]) await tick(day(9, minute));
  assert.equal(turns.length, 3); assert.equal(one.state.nextFireAt, ''); assert.deepEqual(notices.map(row => row.kind + ' ' + row.reason), ['skipped target_busy']);
});

test('53: a task with a next time keeps to its plan while the thread is busy', async () => {
  const thread = await app.createSession({ title: 'mine', cwd: root });
  const one = await task(daily, { ends: [{ busy: true }], target: { mode: 'existing-session', sessionId: thread.id } });
  await tick(day(9)); assert.equal(next(one), day(9, 0, 5)); assert.equal(one.state.again, undefined);
});

test('54: a laptop that wakes before its network: the run comes a minute later in the same thread, and nothing counts as failed', async () => {
  const offline = { errorClass: 'network_down' }, one = await task(daily, { ends: [offline, {}] });
  await tick(day(9)); assert.equal(next(one), day(9, 1)); assert.equal(one.state.consecutiveFailures, 0); assert.equal(one.state.runsToday.count, 0);
  await tick(day(9, 1)); assert.deepEqual(await rows(one), ['failed:network_down', 'succeeded:']);
  assert.equal(next(one), day(9, 0, 5)); assert.equal(turns[1].sessionId, turns[0].sessionId, 'no second thread for the same run'); assert.equal(notices.length, 0);
});

test('54: no network all morning is one failure, and a run that had used a tool is not begun again by itself', async () => {
  const offline = { errorClass: 'network_down' }, one = await task(daily, { ends: Array(9).fill(offline) });
  for (const at of [day(9), day(9, 1), day(9, 6), day(9, 21), day(9, 50)]) await tick(at);
  assert.equal(turns.length, 4); assert.equal(one.state.consecutiveFailures, 1); assert.equal(next(one), day(9, 0, 5));
  const worked = await task(daily, { ends: [{ ...offline, events: [{ type: 'tool_use', id: 'a', name: 'file_write' }] }] });
  await tick(day(9)); assert.equal(next(worked), day(9, 0, 5)); assert.equal(worked.state.consecutiveFailures, 1);
});

test('55: the task file is held by a backup in the moment a run ends: the task does not stay "running"', async () => {
  const read = fsp.readFile; let held = false;
  fsp.readFile = async function (file, ...rest) { if (held && String(file) === TASKS) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); return read.call(this, file, ...rest); };
  try {
    const one = await task(daily, { ends: [{ during: async () => { held = true; } }, {}] });
    setClock(day(9)); await app.schedulerTick();
    for (let i = 0; i < 300 && !held; i++) await sleep(10);
    await sleep(700); assert.ok(held); assert.ok(one.state.inFlightRunId, 'not closed while the file is held');
    held = false; for (let i = 0; i < 300 && one.state.inFlightRunId; i++) await sleep(10);
    assert.equal(one.state.inFlightRunId, '', 'closed as soon as the file is free'); assert.equal(one.state.runsToday.count, 1);
    for (let i = 0; i < 100 && app.schedulerRuntime.inFlightTaskIds.size; i++) await sleep(10);
    assert.deepEqual(await rows(one), ['succeeded:']); await tick(day(9, 0, 5)); assert.equal(turns.length, 2, 'the next day it runs again');
  } finally { fsp.readFile = read; }
});

test('152: a clock that was a year ahead for a minute does not move the next run by a year', async () => {
  const one = await task(daily, { ends: [{}, {}] });
  await tick(new Date(2028, 4, 4, 12).getTime()); assert.equal(new Date(next(one)).getFullYear(), 2028);
  await tick(day(8, 59)); assert.equal(next(one), day(9), 'the clock is right again, and so is the plan');
  await tick(day(9)); assert.equal(turns.length, 1); assert.equal(next(one), day(9, 0, 5));
  await tick(day(8, 59)); assert.equal(next(one), day(9, 0, 5), 'a clock set back by a minute does not run the same nine o\'clock twice');
});

test('152: after a journey the task keeps to nine o\'clock of the new place', async () => {
  const one = await task(daily); one.state.nextFireAt = new Date(day(9) + 6 * 3600000).toISOString();   // stored in another time zone
  await app.schedulerSaveTasks(); app.stopScheduler(); Object.assign(app.schedulerRuntime, { loaded: false, tasks: [] });
  setClock(day(8)); await app.startScheduler({ schedulerEnabledV1: true });
  assert.equal(next(app.schedulerRuntime.tasks[0]), day(9));
});

test('94: "run it now" said to the steward: it answers that the run has begun, and is there for the next sentence', async () => {
  process.env.WCW_SCHEDULER_RUN_NOW_WAIT_MS = '300';
  let release; const long = new Promise(done => { release = done; });
  try {
    fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, schedulerEnabledV1: true, stewardEnabledV1: true, desktopMcp: { enabled: false }, includeWorkbenchMcp: false }));
    const one = await task(daily, { ends: [{ during: () => long }, {}] }), run = () => app.stewardImplScheduleRunNow({ id: one.id }, { trigger: 'user', userPressed: true }, { stewardEnabledV1: true, schedulerEnabledV1: true });
    const answer = await Promise.race([run(), sleep(8000).then(() => 'still waiting')]);
    assert.equal(answer.ok, true, JSON.stringify(answer)); assert.equal(answer.started, true); assert.equal(answer.outcome, undefined); assert.match(answer.note, /还在跑/);
    release(); for (let i = 0; i < 300 && app.schedulerRuntime.inFlightTaskIds.size; i++) await sleep(20);
    assert.deepEqual(await rows(one), ['succeeded:']);
    process.env.WCW_SCHEDULER_RUN_NOW_WAIT_MS = '30000'; assert.equal((await run()).outcome, 'succeeded', 'a short one still answers with its result');
  } finally { release(); delete process.env.WCW_SCHEDULER_RUN_NOW_WAIT_MS; }
});

test('53: the history names a time only where there is one, and in both languages the time is filled in', () => {
  // A look of the steward marks its rows with `again: true` when it goes back to "not begun yet". That is no time.
  const row = { taskId: 'a', runId: 'r', at: '2026-12-27T08:00:00.000Z', occurrenceKey: 'a:1', mode: 'manual' }, merged = more => app.schedulerMergeRuns([{ ...row, seq: 1, phase: 'registered', ...more }, { ...row, seq: 2, phase: 'reconciled', outcome: 'skipped', error: 'steward_no_model' }], 'a');
  assert.equal(merged({ again: true })[0].again, undefined); assert.equal(merged({ again: '2026-12-27T08:05:00.000Z' })[0].again, '2026-12-27T08:05:00.000Z');
  for (const place of ['ruyi-workbench/app/public', 'docs/i18n']) for (const lang of ['zh-CN', 'en-US']) assert.match(JSON.parse(fs.readFileSync(path.join(__dirname, '../..', place, 'locales', lang + '.json'), 'utf8'))['settings.steward.schedule.recovery.again'], /\{\{time\}\}/, lang);
});
