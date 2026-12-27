'use strict';
// When a task runs: time zones, the change to summer time and back, short months. The five times of the preview and the
// real runs must be the same. The real program on an invented data folder with an invented clock.
// The rules for the time zone of the computer itself: scheduler-core.test.js. Files, edits, crashes: scheduler-store.test.js.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { Readable } = require('node:stream');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 时间-')), CLOCK = path.join(root, 'clock.txt');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')),
  { WCW_SCHEDULER_CLOCK_FILE: CLOCK, WCW_SCHEDULER_TICK_MS: '300000' });
const api = require('../lib/server-internals').loadServerInternals(['paths', 'readConfig', 'sendError', 'schedulerRuntime', 'handleSchedulerApiRoutes', 'startScheduler', 'stopScheduler', 'schedulerTick', 'nextFireAt', 'SchedulerHooks']);
const LIMIT = { timeout: 120000 }, test = (name, body) => runner.test(name, LIMIT, body);     // only so that a broken program fails here instead of hanging
const LIST = '/api/scheduler/tasks', RUNS = path.join(api.paths.data, 'scheduler', 'fires-v1.ndjson'), HOUR = 3600000;
const setClock = time => fs.writeFileSync(CLOCK, String(Date.parse(time))), later = (time, ms) => new Date(Date.parse(time) + ms).toISOString();
const ran = id => fs.existsSync(RUNS) ? fs.readFileSync(RUNS, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(row => row.taskId === id && row.phase === 'reconciled') : [];
async function call(method, url, body) {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body || {}))]), { method, url, headers: {} });
  const answer = {}, response = { writeHead: status => { answer.status = status; }, end: text => Object.assign(answer, JSON.parse(text)) };
  try { await api.handleSchedulerApiRoutes(request, response, url); } catch (error) { api.sendError(response, error); }
  return answer;
}
// What the timer does every 30 seconds, until the runs that it started have ended.
async function round() { await api.schedulerTick(); while (api.schedulerRuntime.inFlightTaskIds.size) await new Promise(resolve => setImmediate(resolve)); }
const task = schedule => ({ title: '提醒', schedule, payload: { kind: 'reminder', text: '到点了' } });

runner.before(async () => {
  fs.mkdirSync(api.paths.data, { recursive: true });
  fs.writeFileSync(path.join(api.paths.data, 'config.json'), JSON.stringify({ schedulerEnabledV1: true, stewardEnabledV1: false, desktopMcp: { enabled: false }, autoImportClaudeCodeMcp: false }));
  setClock('2026-01-01T00:00:00Z'); assert.equal(await api.startScheduler(await api.readConfig()), true);
}, LIMIT);
runner.after(() => { api.stopScheduler(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });

const NEW_YORK = 'America/New_York';
test('the night in which 02:30 is left out: a cron line of the computer itself still runs at 03:30, as a daily one and one with a zone do', () => {
  const original = process.env.TZ, cron = { kind: 'cron', expr: '30 2 * * *' }, next = (plan, from) => new Date(api.nextFireAt(plan, Date.parse(from))).toISOString();
  try {
    process.env.TZ = NEW_YORK;
    for (const from of ['2026-03-08T06:59:00Z', '2026-03-08T07:01:00Z', '2026-03-08T07:29:59Z']) for (const plan of [cron, { ...cron, tz: NEW_YORK }, { kind: 'daily', at: '02:30' }])
      assert.equal(next(plan, from), '2026-03-08T07:30:00.000Z', JSON.stringify(plan) + ' from ' + from);
    assert.equal(next(cron, '2026-03-08T07:30:00Z'), '2026-03-09T06:30:00.000Z', 'and only once');
    assert.equal(next({ kind: 'cron', expr: '0,30 2,3 * * *' }, '2026-03-08T06:59:00Z'), '2026-03-08T07:00:00.000Z');
  } finally { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; }
});
test('a backward clock correction during a spring run does not repeat the occurrence', async () => {
  const original = process.env.TZ, due = '2026-03-08T07:30:00.000Z', notify = api.SchedulerHooks.onReminderDue;
  let id;
  try {
    process.env.TZ = NEW_YORK;
    setClock('2026-03-08T06:30:00Z');
    const saved = (await call('POST', LIST, task({ kind: 'cron', expr: '30 2 * * *' }))).task;
    id = saved.id;
    assert.equal(saved.nextRunAt, due);
    while (api.schedulerRuntime.ticking) await new Promise(resolve => setImmediate(resolve));
    api.SchedulerHooks.onReminderDue = () => setClock(later(due, -30000));
    setClock(due); await round();
    assert.equal(Number(fs.readFileSync(CLOCK, 'utf8')), Date.parse(due) - 30000);
    setClock(due); await round();
    assert.deepEqual(ran(id).map(row => [row.dueAt, row.outcome]), [[due, 'succeeded']]);
    assert.equal((await call('GET', LIST)).tasks.find(row => row.id === id).nextRunAt, '2026-03-09T06:30:00.000Z');
  } finally {
    api.SchedulerHooks.onReminderDue = notify;
    if (id) await call('DELETE', LIST + '/' + id);
    if (original === undefined) delete process.env.TZ; else process.env.TZ = original;
  }
});
for (const [tz, expr, from, times] of [
  ['America/Nuuk', '30 23 * * *', '2026-03-29T00:59Z', ['01:30']],
  ['America/Nuuk', '30 23 * * 6', '2026-03-29T01:01Z', ['01:30']],
  ['America/Nuuk', '0,30 0,23 * * *', '2026-03-29T00:59:59Z', ['01:00', '01:30']],
  ['Pacific/Chatham', '*/5 3 * * *', '2026-09-26T14:00Z', ['14:05', '14:10', '14:15', '14:20']],
  ['Pacific/Chatham', '0,50 3 * * *', '2026-09-26T10:00Z', ['14:05', '14:15']],
  ['Australia/Lord_Howe', '15 2 * * *', '2026-10-03T15:30Z', ['15:45']],
]) test(`local cron in ${tz} runs in time order across the clock change from ${from}`, () => {
  const original = process.env.TZ, plan = { kind: 'cron', expr };
  try {
    process.env.TZ = tz;
    let cursor = Date.parse(from);
    for (const time of times) {
      cursor = api.nextFireAt(plan, cursor);
      assert.equal(new Date(cursor).toISOString(), from.slice(0, 11) + time + ':00.000Z');
    }
  } finally { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; }
});
const PLANS = [
  ['summer time begins: the night without 02:30 runs once, at 03:30', { kind: 'daily', at: '02:30', tz: NEW_YORK }, '2026-03-07T12:00:00Z',
    ['2026-03-08T07:30:00.000Z', '2026-03-09T06:30:00.000Z', '2026-03-10T06:30:00.000Z', '2026-03-11T06:30:00.000Z', '2026-03-12T06:30:00.000Z']],
  ['summer time ends: the night with two 01:30 runs once, at the first', { kind: 'daily', at: '01:30', tz: NEW_YORK }, '2026-10-31T12:00:00Z',
    ['2026-11-01T05:30:00.000Z', '2026-11-02T06:30:00.000Z', '2026-11-03T06:30:00.000Z', '2026-11-04T06:30:00.000Z', '2026-11-05T06:30:00.000Z']],
  ['every Sunday at nine stays nine o\'clock on the wall when summer time ends', { kind: 'weekly', days: [0], at: '09:00', tz: 'Europe/Berlin' }, '2026-10-17T12:00:00Z',
    ['2026-10-18T07:00:00.000Z', '2026-10-25T08:00:00.000Z', '2026-11-01T08:00:00.000Z', '2026-11-08T08:00:00.000Z', '2026-11-15T08:00:00.000Z']],
  ['the 31st means the last day of a shorter month, also in a leap year', { kind: 'monthly', dayOfMonth: 31, at: '09:00', tz: 'Asia/Shanghai' }, '2028-01-31T02:00:00Z',
    ['2028-02-29T01:00:00.000Z', '2028-03-31T01:00:00.000Z', '2028-04-30T01:00:00.000Z', '2028-05-31T01:00:00.000Z', '2028-06-30T01:00:00.000Z']],
  ['working days in Tokyo, although it is still Sunday elsewhere', { kind: 'cron', expr: '0 8 * * 1-5', tz: 'Asia/Tokyo' }, '2026-10-23T01:00:00Z',
    ['2026-10-25T23:00:00.000Z', '2026-10-26T23:00:00.000Z', '2026-10-27T23:00:00.000Z', '2026-10-28T23:00:00.000Z', '2026-10-29T23:00:00.000Z']],
  ['one time only', { kind: 'once', date: '2036-12-31', at: '09:00', tz: 'Asia/Shanghai' }, '2026-10-23T01:00:00Z', ['2036-12-31T01:00:00.000Z']],
];
for (const [name, schedule, from, times] of PLANS) test('a task runs exactly at the times that the preview showed: ' + name, async () => {
  setClock(from); assert.deepEqual((await call('POST', LIST + '/preview', task(schedule))).times, times);
  const { id } = (await call('POST', LIST, task(schedule))).task, due = times.slice(0, 3);
  for (const time of due) {
    setClock(later(time, -1000)); await round(); assert.notEqual(ran(id).at(-1)?.dueAt, time, 'too early');
    for (const wait of [0, HOUR]) { setClock(later(time, wait)); await round(); }     // one hour later: the second 01:30 of that night
    assert.equal(ran(id).at(-1)?.dueAt, time);
  }
  assert.deepEqual(ran(id).map(row => [row.dueAt, row.mode, row.outcome]), due.map(time => [time, 'ontime', 'succeeded']), 'each time once, and nothing else');
  await call('DELETE', LIST + '/' + id);
});

test('a time zone that does not exist is refused, and no task is made', async () => {
  const body = task({ kind: 'daily', at: '09:00', tz: 'Not/AZone' });
  for (const url of [LIST, LIST + '/preview']) { const answer = await call('POST', url, body); assert.deepEqual([answer.status, answer.error?.code], [400, 'scheduler.invalid_timezone'], url); }
  assert.deepEqual((await call('GET', LIST)).tasks, []);
});

test('a wrong cron line, one whose time never comes and a time that has passed are refused by a name of their own', async () => {
  setClock('2026-10-23T01:00:00Z');
  for (const [schedule, code] of [[{ kind: 'cron', expr: '99 9 * * *' }, 'invalid_cron'], [{ kind: 'cron', expr: '' }, 'invalid_cron'], [{ kind: 'cron', expr: '0 0 31 2 *' }, 'invalid_cron'],
    [{ kind: 'once', date: '2026-10-22', at: '09:00', tz: 'Asia/Shanghai' }, 'already_past'], [{ kind: 'daily', at: '' }, 'invalid_request']])
    for (const url of [LIST, LIST + '/preview']) { const answer = await call('POST', url, task(schedule)); assert.deepEqual([answer.status, answer.error?.code], [400, 'scheduler.' + code], JSON.stringify(schedule) + ' ' + url); }
});
