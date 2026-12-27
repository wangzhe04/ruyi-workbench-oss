'use strict';
// Plan 170, item 3, the part for scheduled tasks: a task that failed, was switched off or missed its time wakes the steward, also after a
// restart; a reminder is for the person and wakes nobody. Before: 13t only wrote the row, and nobody looked at it during the night.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const world = require('../lib/steward-restart-world');
const { inbox, handle, queued, thread, look, hold } = world;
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

test('[3] a night of missed tasks while another program holds the cursor: every notice is written, once, and a hand-over still comes back', async () => {
  // Before: five notices were lost, and the sixth reading took the cursor for damaged, which gave up everything that waited.
  await handle(app); await thread(app, '交接的', { handOver: '盯' }); await look(app); const handOver = inbox().at(-1).inboxSeq, before = inbox().length; world.crash();
  const free = hold('cursor-v1.json', 1000); app = await world.start();
  await Promise.all(Array.from({ length: 6 }, (_, i) => notice(app, 'skipped', { taskId: 'sch_' + i, occurrenceKey: 'missed_' + i })));
  assert.equal(inbox().length, before, 'nothing can be written yet'); free();
  for (let i = 0; i < 300 && inbox().length < before + 6; i++) await new Promise(resolve => setTimeout(resolve, 10));
  await look(app); const added = inbox().slice(before);
  assert.deepEqual([added.map(row => row.payload.taskId).sort(), new Set(added.map(row => row.inboxSeq)).size], [Array.from({ length: 6 }, (_, i) => 'sch_' + i), 6], 'each with a number of its own');
  assert.deepEqual(queued(app).map(row => row.seq), [handOver, ...added.map(row => row.inboxSeq)]);
});

test('[4] a cursor that can never be read does not stop the steward: after five looks it goes on without', async () => {
  world.crash(); const free = hold('cursor-v1.json', 1000); app = await world.start(); assert.equal(app.stewardRuntime.loaded, false);
  app.stewardRuntime.cursorHeldSince -= 5 * world.config.stewardPollMs; await look(app); free();
  assert.equal(app.stewardRuntime.loaded, true);
});

test('[5] the inbox itself is held while a notice is written: it is written a second later, once', async () => {
  const before = inbox().length, real = fs.promises.appendFile; let refused = 0;
  fs.promises.appendFile = async (...args) => { if (/inbox-v1/.test(String(args[0])) && refused < 4) { refused += 1; throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); } return real.apply(fs.promises, args); };
  try {
    await notice(app, 'failed', { occurrenceKey: 'held' }); assert.deepEqual([refused, inbox().length], [4, before], 'four tries within a tenth of a second; before: lost');
    for (let i = 0; i < 300 && inbox().length === before; i++) await new Promise(resolve => setTimeout(resolve, 10));
  } finally { fs.promises.appendFile = real; }
  await look(app); assert.deepEqual(inbox().slice(before).map(row => [row.seq, row.inboxSeq]), [['held#failed', inbox()[before - 1].inboxSeq + 1]]);
});
