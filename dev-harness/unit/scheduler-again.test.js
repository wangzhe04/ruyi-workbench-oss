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
const app = loadServerInternals(['schedulerRuntime', 'schedulerMergeRuns', 'schedulerTick', 'startScheduler', 'stopScheduler', 'schedulerLoad', 'schedulerSaveTasks', 'normalizeSchedulerTask', 'nextFireAt', 'createSession', 'SchedulerHooks', 'StewardHooks', 'SCHEDULER_NOTICE_TEXT', 'schedulerReadFireRows', 'schedulerNotRun', 'stewardImplScheduleRunNow', 'stewardImplSchedulePause', 'stewardImplScheduleResume', 'schedulerRunNow', 'mutateSession', 'loadSession', 'stewardSelfServePlan', 'stewardSelfServeGate', 'stewardCollectSessionTurn', 'stewardRecoveryEvent', 'stewardRuntime', 'handleSchedulerApiRoutes', 'json', 'schedulerAppendFire'], { withEval: true });
const TASKS = path.join(root, 'scheduler', 'tasks-v1.json'), sleep = ms => new Promise(done => setTimeout(done, ms)), notices = [];
let answers = [], turns = [];
global.__turn = async input => {
  turns.push(input); const answer = answers.shift() || {}; if (answer.before) await answer.before();
  if (input.retryExpired?.()) return { ran: false };
  if (answer.busy) throw Object.assign(new Error('busy'), { code: 'SESSION_TURN_BUSY_ELSEWHERE', turnSource: 'http' });
  if (answer.moved) throw Object.assign(new Error('the thread went on'), { code: 'DELIVERY_CHANGED' });
  for (const event of answer.events || []) input.onEvent(event);
  if (answer.during) await answer.during();
  // As the real one does it: the turn has a number, and how it ended stands in the head of the thread before the scheduler hears of it.
  const result = { ok: !answer.errorClass, ...(answer.aborted ? { aborted: true } : {}), ...(answer.errorClass ? { errorClass: answer.errorClass } : {}) }, turnSeq = await turnOf(input.sessionId, seq => input.schedulerOutcome({ ok: true, result, turnSeq: seq }));
  return { ok: true, ran: true, turnSeq, result };
};
// A turn in this thread, by the scheduler or (without `outcome`) by the person or the steward.
async function turnOf(sessionId, outcome = null) {
  const written = await app.mutateSession(sessionId, fresh => { fresh.turnSeq = (Number(fresh.turnSeq) || 0) + 1; (fresh.providerHistory ||= []).push({ role: 'user', content: 'write it' }); fresh.stewardLastTurn = outcome ? outcome(fresh.turnSeq) : { seq: fresh.turnSeq, ok: true, at: new Date().toISOString() }; }, { writer: 'test' });
  return written.session.turnSeq;
}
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
  for (let i = 0; i < 400 && app.schedulerRuntime.ticking; i++) await sleep(10);   // the one that belongs to the start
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

// "Run it now", said to the steward, whose ten seconds are over at the moment the test says: `over()` is given to the turn, so a slow computer changes nothing.
async function askedNow(ends, more = {}) {
  const wait = process.env.WCW_SCHEDULER_RUN_NOW_WAIT_MS, real = global.setTimeout; let over = () => {};
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, schedulerEnabledV1: true, stewardEnabledV1: true, desktopMcp: { enabled: false }, includeWorkbenchMcp: false }));
  process.env.WCW_SCHEDULER_RUN_NOW_WAIT_MS = '54321'; global.setTimeout = (run, ms, ...rest) => (ms === 54321 ? (over = () => run(...rest), { unref() {} }) : real(run, ms, ...rest));
  try {
    const one = await task(daily, { ends: ends(() => over()), ...more });
    const answer = await app.stewardImplScheduleRunNow({ id: one.id }, { trigger: 'user', userPressed: true }, { stewardEnabledV1: true, schedulerEnabledV1: true });
    return { one, answer, end: async () => { for (let i = 0; i < 600 && app.schedulerRuntime.inFlightTaskIds.size; i++) await sleep(20); await sleep(500); return notices.map(row => app.SCHEDULER_NOTICE_TEXT[row.kind](row.title, row.reason, 0, false, false, row.outcome)); } };
  } finally { global.setTimeout = real; if (wait === undefined) delete process.env.WCW_SCHEDULER_RUN_NOW_WAIT_MS; else process.env.WCW_SCHEDULER_RUN_NOW_WAIT_MS = wait; }
}
const held = () => { let release; const until = new Promise(done => { release = done; }); return { release, until }; };
test('94: "run it now" said to the steward: it answers that the run has begun, and is there for the next sentence', async () => {
  const long = held(), run = await askedNow(over => [{ before: () => { over(); return long.until; } }]), { answer } = run;
  assert.equal(answer.ok, true, JSON.stringify(answer)); assert.equal(answer.started, true); assert.equal(answer.outcome, undefined); assert.match(answer.note, /还在跑/);
  long.release(); assert.deepEqual(await run.end(), [], 'a thread of the steward says it itself when the turn is over'); assert.deepEqual(await rows(run.one), ['succeeded:']);
  assert.equal((await askedNow(() => [{}])).answer.outcome, 'succeeded', 'a short one still answers with its result');
});
test('94: what was asked for and did not come, or ended where the steward does not look, is told; and waiting for a place is not called begun', async () => {
  const wait = app.StewardHooks.arbiterWait, mine = await app.createSession({ title: 'mine', cwd: root });
  try {
    app.StewardHooks.arbiterWait = () => ({ slot: true }); let long = held(), run = await askedNow(over => [{ before: () => { over(); return long.until; }, busy: true }]);
    assert.equal(run.answer.queued, true); assert.equal(run.answer.started, undefined); assert.match(run.answer.note, /在排队/);
    long.release(); let said = await run.end(); assert.equal(said.length, 1); assert.match(said[0], /没有跑：它要写进的线程一直在忙/); assert.deepEqual(notices.map(row => row.mode), ['manual']);
    app.StewardHooks.arbiterWait = () => null; long = held(); run = await askedNow(over => [{ before: () => { over(); return long.until; } }], { target: { mode: 'existing-session', sessionId: mine.id } });
    assert.equal(run.answer.started, true); long.release(); said = await run.end(); assert.equal(said.length, 1); assert.match(said[0], /做完了/, 'his own thread, which the steward does not watch: nobody else would say it');
  } finally { app.StewardHooks.arbiterWait = wait; }
});
test('94: a run whose thread is gone never begins: the person hears of it', async () => {
  const one = await task(once, { target: { mode: 'existing-session', sessionId: 'sess_0000000000000000' } });
  await tick(day(9)); assert.match((await rows(one))[0], /^failed:.*target_session_not_found/); assert.deepEqual(notices.map(row => row.kind), ['failed']);
});

test('53: the history names a time only where there is one, and in both languages the time is filled in', () => {
  // A look of the steward marks its rows with `again: true` when it goes back to "not begun yet". That is no time.
  const row = { taskId: 'a', runId: 'r', at: '2026-12-27T08:00:00.000Z', occurrenceKey: 'a:1', mode: 'manual' }, merged = more => app.schedulerMergeRuns([{ ...row, seq: 1, phase: 'registered', ...more }, { ...row, seq: 2, phase: 'reconciled', outcome: 'skipped', error: 'steward_no_model' }], 'a');
  assert.equal(merged({ again: true })[0].again, undefined); assert.equal(merged({ again: '2026-12-27T08:05:00.000Z' })[0].again, '2026-12-27T08:05:00.000Z');
  for (const place of ['ruyi-workbench/app/public', 'docs/i18n']) for (const lang of ['zh-CN', 'en-US']) assert.match(JSON.parse(fs.readFileSync(path.join(__dirname, '../..', place, 'locales', lang + '.json'), 'utf8'))['settings.steward.schedule.recovery.again'], /\{\{time\}\}/, lang);
});

// A request of the page.
async function ask(method, tail, body) {
  const res = { writeHead() {}, setHeader() {}, end(text) { this.text = String(text || ''); } }, req = Object.assign(require('node:stream').Readable.from([Buffer.from(JSON.stringify(body || {}))]), { method, headers: { 'content-type': 'application/json' }, url: '/api/scheduler/tasks' + (tail ? '/' + tail : '') });
  await app.handleSchedulerApiRoutes(req, res, req.url); return JSON.parse(res.text);
}
const offline = { errorClass: 'network_down' }, waiting = one => one.state.again && one.state.again.at;
const missed = async one => (await app.schedulerNotRun(day(8), day(10))).tasks.filter(row => row.taskId === one.id);   // what "while you were away" says of it
test('54: whoever carried on in the thread first did the work: the scheduler does not send the task a second time', async () => {
  const one = await task(daily, { ends: [offline, {}] });
  await tick(day(9)); assert.equal(next(one), day(9, 1)); await turnOf(turns[0].sessionId, seq => ({ seq, ok: true, scheduler: { ...turns[0].requestMeta, state: 'settled' } }));
  await tick(day(9, 1)); assert.equal(turns.length, 1, 'one run in all'); assert.deepEqual(await rows(one), ['failed:network_down', 'skipped:carried_on']);
  assert.equal(next(one), day(9, 0, 5)); assert.equal(waiting(one), undefined); assert.equal(one.state.consecutiveFailures, 0); assert.equal(notices.length, 0);
  assert.deepEqual(await missed(one), [], 'it was carried on: nothing was missed');
  const thread = await app.createSession({ title: 'mine', cwd: root }), pinned = await task(once, { ends: [offline, {}], target: { mode: 'existing-session', sessionId: thread.id } });
  await tick(day(9)); await turnOf(thread.id, seq => ({ seq, ok: true, scheduler: { ...turns[0].requestMeta, state: 'settled' } })); await tick(day(9, 1)); assert.equal(turns.length, 1); assert.deepEqual(await rows(pinned), ['failed:network_down', 'skipped:carried_on']);
});
test('54: busy at retry admission leaves the unverified run for review', async () => {
  for (const schedule of [once, daily]) {
    const one = await task(schedule, { ends: [offline, { busy: true }] });
    await tick(day(9)); await tick(day(9, 1));
    assert.deepEqual(await rows(one), ['failed:network_down', 'skipped:thread_changed']); assert.deepEqual(notices, []); assert.equal((await missed(one)).length, 1);
    assert.equal(waiting(one), undefined);
  }
});
test('54: "run now" while the next try waits: when it did the work, that try does not come; when it could do nothing, it still does', async () => {
  const one = await task(daily, { ends: [offline, {}, {}] });
  await tick(day(9)); setClock(day(9, 0) + 20000); assert.equal((await app.schedulerRunNow(one)).outcome, 'succeeded');
  assert.equal(next(one), day(9, 0, 5)); await tick(day(9, 1)); assert.equal(turns.length, 2);
  const failed = await task(daily, { ends: [offline, offline, {}] });
  await tick(day(9)); setClock(day(9, 0) + 20000); await app.schedulerRunNow(failed); assert.equal(next(failed), day(9, 1)); await tick(day(9, 1)); assert.equal(turns.length, 3);
  const half = await task(daily, { ends: [offline, { errorClass: 'timeout', events: [{ type: 'tool_use', id: 'a', name: 'file_write' }] }, {}] });
  await tick(day(9)); setClock(day(9, 0) + 20000); await app.schedulerRunNow(half); assert.equal(next(half), day(9, 0, 5), 'it may have done something: a person looks first');
});
test('54: the steward leaves the thread alone while its task comes again by itself, and helps as before when it does not', async () => {
  const config = { stewardEnabledV1: true, schedulerEnabledV1: true, stewardMaxTurnsPerHour: 100, permissionMode: 'acceptEdits', stewardAutoActions: { retry: true } };
  const gate = async sessionId => app.stewardSelfServeGate(app.stewardSelfServePlan({ kind: 'failed', sessionId, at: new Date().toISOString(), payload: { errorClass: 'network_down' } }), config);
  const one = await task(daily, { ends: Array(9).fill(offline) });
  const hears = async sessionId => { app.stewardRuntime.cursor.sessionTurns[sessionId] ||= { turnSeq: 0, stamp: '' }; return app.stewardCollectSessionTurn(sessionId, 'mission', {}, Date.now()); };
  await tick(day(9)); const { sessionId } = turns[0]; assert.equal((await gate(sessionId)).silent, true); assert.equal(await hears(sessionId), null, 'and nobody is told of a failure that is being mended');
  assert.equal(await app.stewardRecoveryEvent(sessionId, 'mission'), null, 'nor does he take it up after a restart');
  for (const at of [day(9, 1), day(9, 6), day(9, 21)]) await tick(at);
  assert.equal(waiting(one), undefined); assert.equal((await gate(sessionId)).allowed, true, 'four times in vain: now it is his'); assert.equal((await hears(sessionId))?.kind, 'failed');
  assert.equal((await app.stewardRecoveryEvent(sessionId, 'mission'))?.kind, 'done');
  const paused = await task(daily, { ends: [offline] }); await tick(day(9)); paused.state.enabled = false; assert.equal((await gate(turns[0].sessionId)).allowed, true, 'a paused task does not come again');
});
test('53: busy five times and then no network: the tries for the network are counted by themselves', async () => {
  const thread = await app.createSession({ title: 'mine', cwd: root }), one = await task(once, { ends: [{ busy: true }, { busy: true }, { busy: true }, { busy: true }, offline, {}], target: { mode: 'existing-session', sessionId: thread.id } });
  for (const minute of [0, 5, 10, 15, 20, 21]) await tick(day(9, minute));
  assert.equal((await rows(one)).at(-1), 'succeeded:');
});
test('53: paused and switched on again while the next try waits: it still comes, and when its time is over that is said', async () => {
  const config = { stewardEnabledV1: true, schedulerEnabledV1: true }, person = { trigger: 'user', userPressed: true };
  const byPage = (id, enabled) => ask('PATCH', id, { enabled });
  const bySteward = (id, enabled) => (enabled ? app.stewardImplScheduleResume : app.stewardImplSchedulePause)({ id }, person, config);
  for (const press of [bySteward, byPage]) {
    const thread = await app.createSession({ title: 'mine', cwd: root }), soon = () => task(once, { ends: [{ busy: true }, {}], target: { mode: 'existing-session', sessionId: thread.id }, policy: { graceMinutes: 30 } });
    let one = await soon(); await tick(day(9)); setClock(day(9, 2)); const off = await press(one.id, false); assert.equal(off.ok, true, JSON.stringify(off)); setClock(day(9, 9)); await press(one.id, true);
    assert.equal(next(one), day(9, 9), 'its five minutes are over: now'); await tick(day(9, 9)); assert.deepEqual(await rows(one), ['skipped:target_busy', 'succeeded:']);
    one = await soon(); await tick(day(9)); await press(one.id, false); setClock(day(10)); const answer = await press(one.id, true);
    assert.equal(one.state.nextFireAt, ''); assert.equal(waiting(one), undefined); if (press === bySteward) assert.match(answer.note, /时间已经过了/);
  }
});
test('54: a "run now" that could do nothing in the same thread is no carrying on, and a task sent to another thread runs there', async () => {
  const [mine, other] = [await app.createSession({ title: 'mine', cwd: root }), await app.createSession({ title: 'other', cwd: root })], target = { mode: 'existing-session', sessionId: mine.id };
  const one = await task(once, { ends: [offline, offline, {}], target });
  await tick(day(9)); setClock(day(9) + 20000); await app.schedulerRunNow(one); await tick(day(9, 1)); assert.deepEqual((await rows(one)).at(-1), 'succeeded:');
  for (let i = 0; i < 4; i++) await turnOf(other.id);
  const sent = await task(once, { ends: [offline, {}], target }); await tick(day(9)); assert.equal((await ask('PATCH', sent.id, { target: { ...target, sessionId: other.id } })).ok, true);
  await tick(day(9, 1)); assert.equal(turns.at(-1).sessionId, other.id); assert.deepEqual((await rows(sent)).at(-1), 'succeeded:');
});
test('54: the thread goes on in the very moment of the next try: that is noticed, too', async () => {
  const one = await task(daily, { ends: [offline, { moved: true }] });
  await tick(day(9)); await tick(day(9, 1)); assert.equal(turns[1].expectedTurnSeq, 1); assert.deepEqual(await rows(one), ['failed:network_down', 'skipped:thread_changed']);
});
test('54: the history promises another try only while one waits', async () => {
  const one = await task(daily, { ends: [offline, {}] }), promised = async () => (await ask('GET', one.id + '/runs')).runs.filter(run => run.again).length;
  await tick(day(9)); assert.equal(await promised(), 1); setClock(day(9) + 20000); await app.schedulerRunNow(one); assert.equal(await promised(), 0);
});
test('54: Ruyi was closed in the middle of a "run now": the try that waited does not come on top of it', async () => {
  const one = await task(daily, { ends: [offline, {}] }); await tick(day(9)); assert.ok(waiting(one));
  const run = { taskId: one.id, title: 'report', occurrenceKey: one.id + '@' + new Date(day(9) + 20000).toISOString(), dueAt: new Date(day(9) + 20000).toISOString(), runId: 'srun_0123456789abcdef', executionGeneration: 1, mode: 'manual' };
  for (const phase of ['registered', 'dispatched']) await app.schedulerAppendFire({ ...run, phase });
  one.state.inFlightRunId = run.runId; await app.schedulerSaveTasks(); app.stopScheduler(); Object.assign(app.schedulerRuntime, { loaded: false, tasks: [] });
  setClock(day(9, 0) + 40000); await app.startScheduler({ schedulerEnabledV1: true }); const [now] = app.schedulerRuntime.tasks;
  assert.equal(now.state.lastResult, 'unknown'); assert.equal(waiting(now), undefined); assert.equal(next(now), day(9, 0, 5)); await tick(day(9, 1)); assert.equal(turns.length, 1);
});

test('retry: changing a running occurrence preserves its replacement', async () => {
  let edited;
  const one = await task(once, { ends: [{ ...offline, during: async () => {
    edited = await ask('PATCH', one.id, { schedule: { ...once, at: '17:00' }, payload: { kind: 'prompt', text: 'new' } });
  } }] });
  await tick(day(9)); assert.equal(edited.ok, true); assert.equal(next(one), day(17));
  await tick(day(9, 1)); await tick(day(17)); assert.deepEqual(turns.map(t => t.message), ['write it', 'new']);
});
test('retry: sleep cannot restart grace at the retry time', async () => {
  const thread = await app.createSession({ title: 'busy', cwd: root });
  const one = await task(once, { ends: [{ busy: true }, { busy: true }], policy: { graceMinutes: 12 }, target: { mode: 'existing-session', sessionId: thread.id } });
  await tick(day(9)); await tick(day(9, 5)); assert.equal(next(one), day(9, 10));
  await tick(day(9, 20)); assert.equal(turns.length, 2); assert.equal((await rows(one)).at(-1), 'skipped:grace_expired');
  assert.equal(waiting(one), undefined);
});
async function recoverAt(at) {
  setClock(at); Object.assign(app.schedulerRuntime, { loaded: false, tasks: [], lateQueue: [] });
  await app.schedulerLoad(); await app.__eval('schedulerRecover([])'); return app.schedulerRuntime.tasks[0];
}
for (const restart of [false, true]) test('expired retry preserves the next daily occurrence on ' + (restart ? 'startup' : 'wake'), async () => {
  let one = await task(daily, { ends: [offline, {}] }); await tick(day(9));
  assert.equal(next(one), day(9, 1));
  const now = day(9, 5, 5);
  if (restart) one = await recoverAt(now);
  await tick(now);
  assert.deepEqual(await rows(one), ['failed:network_down', 'skipped:grace_expired', 'succeeded:']);
  assert.equal(turns[1].requestMeta.occurrenceKey, one.id + '@' + new Date(day(9, 0, 5)).toISOString());
  assert.equal(one.state.lastMode, restart ? 'late' : 'ontime'); assert.equal(next(one), day(9, 0, 6));
});
test('retry uses the new destination after a change during dispatch', async () => {
  const thread = await app.createSession({ title: 'A', cwd: root });
  let edit;
  const one = await task(daily, { target: { mode: 'existing-session', sessionId: thread.id }, ends: [{ ...offline, during: async () => {
    edit = await ask('PATCH', one.id, { target: { mode: 'new-session', fresh: true }, payload: { kind: 'prompt', text: 'edited' } });
  } }] });
  await tick(day(9)); assert.equal(edit.ok, true); const retry = one.state.again;
  await tick(day(9, 1));
  assert.equal(turns[0].sessionId, thread.id); assert.equal(turns[1].message, 'edited');
  assert.notEqual(turns[1].sessionId, thread.id);
  assert.equal(retry.sessionId, undefined); assert.equal(retry.turnSeq, undefined);
});
test('local time after a zone change applies catch-up and skip policy to the pending date', async () => {
  for (const skip of [false, true]) {
    const one = await task(daily, skip ? { policy: { onMissed: 'skip' } } : {});
    one.state.nextFireAt = new Date(day(15)).toISOString(); await app.schedulerSaveTasks();
    const loaded = await recoverAt(day(9, 10)); await tick(day(9, 10));
    assert.deepEqual(await rows(loaded), [skip ? 'skipped:policy_skip' : 'succeeded:']);
    assert.equal(next(loaded), day(9, 0, 5));
    if (!skip) assert.equal(loaded.state.lastMode, 'late');
  }
});
test('local time realignment does not repeat a registered occurrence', async () => {
  const one = await task(daily); await tick(day(9));
  one.state.nextFireAt = new Date(day(15)).toISOString(); await app.schedulerSaveTasks();
  const loaded = await recoverAt(day(9, 10)); await tick(day(9, 10));
  assert.equal(turns.length, 1); assert.equal(next(loaded), day(9, 0, 5));
});
for (const restart of [false, true]) test('zone change across midnight keeps the cron date on ' + (restart ? 'startup' : 'tick'), async () => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = 'Etc/UTC';
    let loaded = await task({ kind: 'cron', expr: '0 22 * * *' }, { at: day(22) });
    if (!restart) { loaded = await recoverAt(day(14, 10)); await tick(day(14, 10)); }
    process.env.TZ = 'Asia/Shanghai';
    if (restart) loaded = await recoverAt(day(22, 10));
    await tick(day(22, 10));
    assert.deepEqual(await rows(loaded), ['succeeded:']);
    assert.equal(turns[0].requestMeta.occurrenceKey, loaded.id + '@' + new Date(day(22)).toISOString());
    assert.equal(next(loaded), day(22, 0, 5));
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});
for (const edit of [false, true]) test('zone change before ' + (edit ? 'replacing a schedule' : 'creating the first task') + ' keeps the first hourly run', async () => {
  const tz = process.env.TZ, schedule = { kind: 'cron', expr: '0 * * * *' };
  try {
    process.env.TZ = edit ? 'Etc/GMT-1' : 'Etc/GMT+1';
    const old = await task({ kind: 'daily', at: '12:00' }, { at: day(12) });
    if (!edit) assert.equal((await ask('DELETE', old.id)).ok, true);
    await tick(Date.UTC(2027, 4, 4, 9, 5));
    if (!edit) assert.equal(app.schedulerRuntime.timer, null);
    process.env.TZ = 'Etc/UTC';
    const result = edit ? await ask('PATCH', old.id, { schedule })
      : await ask('POST', '', { title: 'hourly', schedule, payload: { kind: 'reminder', text: 'hour' } });
    assert.equal(result.ok, true, JSON.stringify(result));
    const [one] = app.schedulerRuntime.tasks;
    assert.equal(next(one), day(10));
    await tick(day(9, 5));
    assert.deepEqual(await rows(one), []);
    assert.equal(next(one), day(10));
    await tick(day(10));
    assert.deepEqual(await rows(one), ['succeeded:']);
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});
test('only stored deadlines use the saved zone when loading a mix of stored and recalculated times', async () => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = 'Etc/GMT+1';
    const one = await task({ kind: 'cron', expr: '0 * * * *' }, { at: day(9) });
    const saved = JSON.parse(fs.readFileSync(TASKS, 'utf8'));
    saved.tasks.push({ ...one, id: 'sch_recalculated', state: { enabled: true } });
    fs.writeFileSync(TASKS, JSON.stringify(saved));
    process.env.TZ = 'Etc/UTC';
    await recoverAt(day(9, 5)); await tick(day(9, 5));
    const [pending, fresh] = app.schedulerRuntime.tasks;
    assert.deepEqual(await rows(pending), ['succeeded:']);
    assert.deepEqual(await rows(fresh), []);
    assert.equal(next(fresh), day(10));
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});
test('startup preserves a pending hourly deadline when the clock moves back a zone', async () => {
  const tz = process.env.TZ;
  try {
    process.env.TZ = 'Etc/GMT-1';
    await task({ kind: 'cron', expr: '0 * * * *' }, { at: day(11) });
    process.env.TZ = 'Etc/UTC';
    const pending = await recoverAt(day(9, 5));
    assert.equal(next(pending), day(11));
  } finally { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; }
});
test('retry expiring during admission still leaves the next regular run due', async () => {
  const one = await task(daily, { ends: [offline, { before() { setClock(day(9, 10, 5)); } }] });
  await tick(day(9)); await tick(day(9, 1));
  assert.equal((await rows(one)).at(-1), 'skipped:grace_expired');
  await tick(day(9, 10, 5)); assert.equal((await rows(one)).at(-1), 'succeeded:');
});
test('retry: two recoveries before dispatch preserve exactly one retry', async () => {
  await task(once, { ends: [offline] }); await tick(day(9)); await recoverAt(day(9, 3));
  const one = await recoverAt(day(9, 4)); await tick(day(9, 4));
  assert.equal(turns.length, 2); assert.equal(waiting(one), undefined); assert.equal(next(one) || 0, 0);
});
test('retry: grace applies to a delayed recovery queue too', async () => {
  await task(once, { ends: [offline], policy: { graceMinutes: 12 } }); await tick(day(9));
  const one = await recoverAt(day(9, 3)); await tick(day(9, 13));
  assert.equal(turns.length, 1); assert.equal(waiting(one), undefined); assert.equal((await rows(one)).at(-1), 'skipped:grace_expired');
});
test('retry: rewind holds the failed turn without cancelling tomorrow', async () => {
  const one = await task(daily, { ends: [offline] }); await tick(day(9));
  await app.mutateSession(turns[0].sessionId, head => { head.wakeHeldAt = head.turnSeq; }, { writer: 'test' });
  const heldHead = await app.loadSession(turns[0].sessionId);
  assert.equal(await app.SchedulerHooks.triesAgain(heldHead), false);
  await assert.rejects(app.__eval('checkRetryTarget')(heldHead.id, heldHead.turnSeq), { code: 'RETRY_HELD' });
  await tick(day(9, 1)); assert.equal(turns.length, 1); assert.equal(next(one), day(9, 0, 5));
  assert.equal((await rows(one)).at(-1), 'skipped:stopped');
  await tick(day(9, 0, 5)); assert.equal(turns.length, 2);
});
test('retry: Stop during Run now cancels the pending attempt', async () => {
  const thread = await app.createSession({ title: 'stop', cwd: root });
  const one = await task(once, { ends: [offline, { aborted: true, errorClass: 'aborted' }], target: { mode: 'existing-session', sessionId: thread.id } });
  await tick(day(9)); setClock(day(9) + 10000); await app.schedulerRunNow(one); await tick(day(9, 1));
  assert.equal(turns.length, 2); assert.equal(waiting(one), undefined);
});
test('retry: a different task in the pinned thread leaves a missed run for review', async () => {
  const thread = await app.createSession({ title: 'busy', cwd: root });
  const one = await task(once, { ends: [offline], target: { mode: 'existing-session', sessionId: thread.id } });
  await tick(day(9)); await turnOf(thread.id, seq => ({ seq, ok: true, scheduler: { ...turns[0].requestMeta, taskId: 'sch_another1', occurrenceKey: 'sch_another1@' + new Date(day(9)).toISOString(), state: 'settled' } }));
  await tick(day(9, 1)); assert.equal(turns.length, 1); assert.equal((await rows(one)).at(-1), 'skipped:thread_changed');
  assert.equal((await missed(one)).length, 1);
});
test('retry: paused history makes no promise and resume retains the retry', async () => {
  const one = await task(once, { ends: [offline] }), recent = async () => (await ask('GET', one.id + '/runs')).runs[0];
  await tick(day(9)); await ask('PATCH', one.id, { enabled: false }); assert.equal((await recent()).again, undefined);
  await ask('PATCH', one.id, { enabled: true }); assert.equal((await recent()).again, waiting(one));
});
test('retry: a blocked completion save returns pending and never dispatches again', async () => {
  const read = fsp.readFile; let blocked = false, attempts = 0;
  fsp.readFile = async function (file, ...args) {
    if (blocked && String(file) === TASKS) { attempts++; throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); }
    return read.call(this, file, ...args);
  };
  try {
    const one = await task(once, { ends: [{ during: () => { blocked = true; } }] });
    let answer; const done = ask('POST', one.id + '/run-now').then(value => { answer = value; });
    for (let i = 0; i < 250 && !answer && attempts < 4; i++) await sleep(20);
    assert.ok(attempts); assert.equal(answer?.savePending, true); assert.equal((await app.schedulerRunNow(one)).busy, true);
    for (let i = 0; i < 100 && !(await rows(one)).length; i++) await sleep(10);
    assert.deepEqual(await rows(one), ['succeeded:'], 'completion survives a blocked task table');
    blocked = false; await done;
  } finally {
    blocked = false; fsp.readFile = read;
    for (let i = 0; i < 400 && app.schedulerRuntime.inFlightTaskIds.size; i++) await sleep(20);
  }
  assert.equal(turns.length, 1);
});

test('retry: an orphaned timestamp cannot hide a failure or promise a run', async () => {
  const one = await task(once, { ends: [offline] }); await tick(day(9));
  const head = await app.loadSession(turns[0].sessionId);
  assert.equal(await app.SchedulerHooks.triesAgain(head), true);
  one.state.nextFireAt = ''; await app.schedulerSaveTasks();
  assert.equal(await app.SchedulerHooks.triesAgain(head), false);
  assert.equal((await ask('GET', one.id + '/runs')).runs[0].again, undefined);
});
test('retry: startup and tick slack both respect the original deadline', async () => {
  for (const recover of [false, true]) {
    let one = await task(once, { ends: [offline], policy: { graceMinutes: 1 } }); await tick(day(9));
    assert.equal(next(one), day(9, 1));
    if (recover) one = await recoverAt(day(9, 1) + 1);
    await tick(day(9, 1) + 1);
    assert.equal(turns.length, 1); assert.equal((await rows(one)).at(-1), 'skipped:grace_expired');
    assert.equal(waiting(one), undefined);
  }
});
