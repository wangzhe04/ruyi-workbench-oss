'use strict';
// Plan 170, item 2: a round every half hour is held all day. How often a task runs on one day follows its schedule and is worked out when it is
// checked; a smaller number that somebody wrote still holds; all tasks together run 200 times at most. Reaching a limit is told once a day.
//
// Why the old code is red: every task carried the number 24 (06j maxRunsPerDayDefault) and 13s compared with it, so the round ended at noon ([1]);
// nothing told anybody ([2] [3]); runs by hand took the places of the runs on time ([4]).
require('../lib/self-isolate-home');
const { test, before, after, beforeEach } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-day-')), CLOCK = path.join(root, 'clock.txt');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { WCW_SCHEDULER_CLOCK_FILE: CLOCK, WCW_SCHEDULER_TICK_MS: '300000' });
const api = require('../lib/server-internals').loadServerInternals(['paths', 'normalizeSchedulerTask', 'schedulerRuntime', 'schedulerFireOnce', 'schedulerRunNow', 'schedulerSaveTasks',
  'schedulerReadTasksFile', 'schedulerReadFireRows', 'nextFireAt', 'SchedulerHooks', 'stewardRuntime'], { withEval: true });

const HALF = 30 * 60000, HALF_HOURLY = { kind: 'cron', expr: '*/30 * * * *' }, EVERY_MINUTE = { kind: 'cron', expr: '* * * * *' };
const midnight = (month, day) => new Date(2026, month - 1, day).getTime(), setClock = ms => fs.writeFileSync(CLOCK, String(ms));
const runtime = api.schedulerRuntime, woken = [];
let running = [];
const settled = async () => { while (running.length) await Promise.all(running.splice(0)); };
const inbox = async () => {
  await settled();
  try { return fs.readFileSync(path.join(api.paths.data, 'steward', 'inbox-v1.ndjson'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line).payload).filter(row => /^day_full/.test(row.notice)); } catch { return []; }
};
function add(id, schedule, policy) {
  const made = api.normalizeSchedulerTask({ id, title: '巡检 ' + id, schedule, payload: { kind: 'reminder', text: '看一眼' }, ...(policy ? { policy } : {}) }, runtime.at);
  assert.equal(made.ok, true, made.message); runtime.tasks.push(made.task); return made.task;
}
const begin = (month, day) => { runtime.at = midnight(month, day) - 1; setClock(runtime.at); };
// The task is due: the clock goes to its time, it runs.
async function due(task) {
  const at = Date.parse(task.state.nextFireAt); setClock(at + 1000);
  return api.schedulerFireOnce(task, 'ontime', at);
}
const lastError = async () => (await api.schedulerReadFireRows()).at(-1).error;

before(async () => {
  fs.mkdirSync(api.paths.data, { recursive: true });
  fs.writeFileSync(path.join(api.paths.data, 'config.json'), JSON.stringify({ schedulerEnabledV1: true, stewardEnabledV1: true, permissionMode: 'default', defaultWorkspace: root, desktopMcp: { enabled: false }, autoImportClaudeCodeMcp: false }));
  api.__eval('list => { stewardOnInboxBatch = rows => { list.push(...rows.map(row => row.payload.notice)); }; }')(woken);
  const notice = api.SchedulerHooks.onSchedulerNotice;
  api.SchedulerHooks.onSchedulerNotice = row => { const done = notice(row); running.push(done); return done; };
  api.SchedulerHooks.onReminderDue = async () => {};
  runtime.loaded = true;
});
beforeEach(async () => { await settled(); runtime.tasks = []; runtime.globalRuns = { date: '', count: 0 }; runtime.attempts.clear(); woken.length = 0; fs.rmSync(path.join(api.paths.data, 'steward', 'inbox-v1.ndjson'), { force: true }); });
after(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });

test('[1] a round every half hour is held 48 times a day, also by a task that carries the 24 of older versions', async () => {
  begin(6, 4);
  const task = add('sch_round', HALF_HOURLY, { maxRunsPerDay: 24 });
  for (let round = 0; round < 48; round++) assert.equal(await due(task), 'succeeded', 'round ' + (round + 1));
  assert.deepEqual([task.state.runsToday.count, Date.parse(task.state.nextFireAt)], [48, midnight(6, 5)]);
  assert.equal(await due(task), 'succeeded', 'and it goes on after midnight');
  assert.deepEqual(await inbox(), []);
  assert.equal(task.policy.maxRunsPerDay, 24, 'the file says what 3.3 wrote and understands: the number of a day is not stored');
});

test('[2] a smaller number of its own holds for every run, and is told once a day to the steward and the person', async () => {
  begin(6, 4);
  const task = add('sch_three', HALF_HOURLY, { maxRunsPerDay: 3 }), results = [];
  for (let round = 0; round < 6; round++) results.push(await due(task));
  assert.deepEqual(results, ['succeeded', 'succeeded', 'succeeded', 'skipped', 'skipped', 'skipped']);
  assert.equal(await lastError(), 'task_daily_cap');
  const [first, ...more] = await inbox();
  assert.deepEqual(more, []); assert.deepEqual([first.notice, first.taskId, first.wake], ['day_full', 'sch_three', true]);
  assert.match(first.summary, /巡检 sch_three.*3 次.*明天零点/); assert.deepEqual(woken, ['day_full']);
  task.state.nextFireAt = new Date(midnight(6, 5)).toISOString();
  for (let round = 0; round < 5; round++) await due(task);
  assert.equal((await inbox()).length, 2, 'the next day it runs again, and is told again');
});

test('[3] all tasks together: 200 a day, told once and not again after a restart', async () => {
  begin(6, 4);
  const one = add('sch_one', HALF_HOURLY), two = add('sch_two', HALF_HOURLY);
  runtime.globalRuns = { date: '2026-06-04', count: 199 };
  assert.deepEqual([await due(one), await due(two), await due(one)], ['succeeded', 'skipped', 'skipped']);
  assert.equal(await lastError(), 'global_daily_cap');
  const rows = await inbox();
  assert.deepEqual(rows.map(row => [row.notice, row.wake]), [['day_full_all', true]]); assert.match(rows[0].summary, /所有定时任务.*200 次/);
  const file = await api.schedulerReadTasksFile();
  runtime.globalRuns = file.globalRuns; runtime.tasks = file.tasks.map(row => api.normalizeSchedulerTask(row, Date.parse(row.state.nextFireAt) - 1).task);
  assert.equal(await due(runtime.tasks[1]), 'skipped'); assert.equal((await inbox()).length, 1);
});

test('[4] runs by hand do not take the places of the runs on time, and have an end of their own', async () => {
  begin(6, 4);
  const task = add('sch_hand', { kind: 'cron', expr: '0 */2 * * *' });                  // twelve a day
  for (let round = 0; round < 6; round++) assert.equal(await due(task), 'succeeded');
  for (let press = 0; press < 30; press++) assert.equal((await api.schedulerRunNow(task)).outcome, 'succeeded', 'press ' + (press + 1));
  assert.deepEqual(await api.schedulerRunNow(task), { busy: false, outcome: 'skipped', error: 'task_daily_cap' }, 'who pressed is told why nothing ran');
  assert.deepEqual(await inbox(), [], 'and needs no message about it');
  for (let round = 6; round < 12; round++) assert.equal(await due(task), 'succeeded', 'round ' + (round + 1));
});

test('[5] a limit whose saving failed was not told', async () => {
  begin(6, 4);
  const task = add('sch_disk', HALF_HOURLY, { maxRunsPerDay: 1 });
  await due(task);
  const save = api.__eval('schedulerSaveTasks');
  api.__eval('() => { schedulerSaveTasks = async () => { throw Object.assign(new Error("no space left on device"), { code: "ENOSPC" }); }; }')();
  await assert.rejects(due(task), /no space/);
  api.__eval('save => { schedulerSaveTasks = save; }')(save);
  assert.deepEqual(await inbox(), []); assert.equal(await due(task), 'skipped'); assert.equal((await inbox()).length, 1);
});

test('[6] how often a schedule is due on one day, at most as often as a day allows', () => {
  const runs = api.__eval('schedulerRunsOfDay'), noon = midnight(6, 4) + 12 * 3600000, sunday = midnight(6, 7) + 1000;
  assert.deepEqual([HALF_HOURLY, { kind: 'cron', expr: '*/15 * * * *' }, EVERY_MINUTE, { kind: 'daily', at: '09:00' }].map(plan => runs(plan, noon)), [48, 96, 200, 1]);
  const office = { kind: 'cron', expr: '*/30 9-17 * * 1-5' };
  assert.deepEqual([runs(office, noon), runs(office, sunday), runs(EVERY_MINUTE, noon, 1440)], [18, 0, 1440]);
});
