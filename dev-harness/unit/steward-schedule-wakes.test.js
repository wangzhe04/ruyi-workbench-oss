'use strict';
// Plan 170, item 3, the part for scheduled tasks: a task that failed, was switched off or missed its time wakes the steward, also after a
// restart; a reminder is for the person and wakes nobody. Before: 13t only wrote the row, and nobody looked at it during the night.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const world = require('../lib/steward-restart-world');
const { inbox, handle } = world;
const at = () => new Date().toISOString();
const notice = (app, kind, more = {}) => app.SchedulerHooks.onSchedulerNotice({ kind, taskId: 'sch_1', title: '日报', occurrenceKey: 'o_' + kind, mode: 'auto', at: at(), ...more });
const waiting = app => app.stewardRunnerRuntime.queue.map(row => [row.kind, row.payload.notice]);
let app, told = '';
before(async () => { await world.open(); world.answer = req => { told = String(req.messages.findLast(message => message.role === 'user').content); return null; }; app = await world.start(); });
after(() => world.close());

test('[1] the steward is told of a task that was switched off, once; a reminder is written down and wakes nobody', async () => {
  await app.SchedulerHooks.onReminderDue({ taskId: 'sch_2', title: '喝水', text: '喝水', occurrenceKey: 'r1', mode: 'auto', firedAt: at() });
  await notice(app, 'tripped');
  assert.deepEqual(inbox().map(row => row.payload.notice), ['due', 'tripped']);
  assert.deepEqual(waiting(app), [['reminder', 'tripped']]);
  assert.equal((await handle(app)).ok, true);
  assert.match(told, /reminder · 定时任务\(任务 id sch_1\) · 定时任务《日报》连着失败三次/); assert.doesNotMatch(told, /线程  ·|喝水/);
  await notice(app, 'something else'); assert.equal(inbox().length, 2);
});

test('[2] every kind that needs a look wakes it; ended before its turn, the next start brings each back once', async () => {
  const kinds = ['skipped', 'needs_you', 'failed', 'unknown', 'no_model'];
  for (const kind of kinds) await notice(app, kind);
  assert.deepEqual(waiting(app).map(row => row[1]), kinds);
  app = await world.start(); assert.deepEqual(waiting(app).map(row => row[1]), kinds);
  assert.equal((await handle(app)).ok, true);
  app = await world.start(); assert.deepEqual(waiting(app), []);
});
