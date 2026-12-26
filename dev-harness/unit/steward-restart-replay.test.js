'use strict';
// Plan 170, item 3: after a restart the steward goes on with what it had received and not handled - each thing once.
//
// Why the old code is red: which events are handled was known in memory only (13m stewardRunnerRuntime.queue), and at a start 13h
// recoverWatchedThreads queued stewardRecoveryEvents alone - unfinished threads. A thread handed over, a question, a finished turn stayed
// in inbox-v1.ndjson and nobody looked at them again ([1] [2]). A hand-over that came in before the first look was wiped by
// stewardLoadState together with the counters ([3]), and an unfinished thread whose turn was just collected was queued twice ([4]).
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const world = require('../lib/steward-restart-world');
const { file, json, inbox, queued, handle, look, thread, turnEnds } = world;
before(() => world.open());
after(() => world.close());
afterEach(() => { world.down = false; });

test('[1] a thread that was handed over and not looked at comes back after the restart, once', async () => {
  let app = await world.start();
  const id = await thread(app, '交接的线程', { handOver: '盯到完' });
  world.down = true; await look(app);
  assert.deepEqual(queued(app).map(row => row.kind), ['adopted'], 'the hand-over waits for the steward');
  assert.equal((await handle(app)).ok, false, 'the model is down: it stays unhandled');
  const seq = inbox().at(-1).inboxSeq;

  app = await world.start();
  assert.deepEqual(queued(app), [{ kind: 'adopted', session: id, seq }], 'the next start brings it back (before: nothing)');
  world.down = false;
  assert.equal((await handle(app)).ok, true);
  assert.equal(inbox().length, 1, 'the inbox holds it once: it was not written again');
});

test('[2] one event waits while a later one is done: only the waiting one comes back; a question that is answered does not', async () => {
  let app = await world.start();
  assert.deepEqual(queued(app), [], 'handled is handled, also after one more start');
  const first = await thread(app, '先', { handOver: '甲' }), second = await thread(app, '后', { handOver: '乙' }); await look(app);
  assert.equal(queued(app).length, 2);
  assert.equal((await handle(app, row => row.sessionId === second)).ok, true, 'the later one is handled first');
  // A question that the person answered in the meantime: its row is in the inbox, nothing is pending any more.
  fs.appendFileSync(file('inbox-v1.ndjson'), JSON.stringify({ inboxSeq: inbox().at(-1).inboxSeq + 1, kind: 'needs_you', sessionId: first, missionId: first, runId: '', seq: 'q_answered', at: new Date().toISOString(), payload: { interventionId: 'q_answered', interventionType: 'question', summary: '放哪里?' }, count: 1 }) + '\n');

  app = await world.start();
  assert.deepEqual(queued(app).map(row => [row.kind, row.session]), [['adopted', first]]);
  assert.equal((await handle(app)).ok, true);
  const record = json('handled-v1.json');
  assert.deepEqual([record.upTo, record.done], [inbox().at(-1).inboxSeq, []], 'everything up to the last row is done with, the answered question too');
});

test('[3] a hand-over that comes in before the first look is not wiped by the start', async () => {
  const id = await thread(world.running, '刚启动就交接');
  const app = await world.start(fresh => fresh.RUYI_EVENTS.emit('thread.adopted', { sessionId: id, by: 'user', title: '刚启动就交接', note: '一开门就交' }));
  assert.deepEqual(queued(app).map(row => [row.kind, row.session]), [['adopted', id]], 'it is in the queue (before: the counters were reset together with it)');
  await handle(app);
});

test('[4] an unfinished thread whose finished turn was not handled is one matter, not two', async () => {
  let app = world.running;
  const id = await thread(app, '没做完'); await look(app);
  await turnEnds(app, id, 1, '这一批已记录。要我继续吗？'); await look(app);
  const row = inbox().at(-1);
  assert.deepEqual([row.kind, row.sessionId, row.payload.turnSeq], ['done', id, 1], 'the finished turn is in the inbox');

  app = await world.start();
  assert.deepEqual(queued(app), [{ kind: 'done', session: id, seq: row.inboxSeq }], 'one entry, and it is the row of the inbox');

  // The turn ends while no program looks: the first look collects it, and the look at unfinished threads must not add it again.
  await handle(app); world.crash();
  await turnEnds(app, id, 2, '又一批。要我继续吗？');
  app = await world.start();
  assert.equal(queued(app).length, 1, 'collected at the start and unfinished: still one');

  // It went on in the meantime: the old turn is not told any more, the thread itself is looked at.
  await turnEnds(app, id, 3, '再一批。要我继续吗？');
  app = await world.start();
  assert.deepEqual(app.stewardRunnerRuntime.queue.map(one => [one.kind, one.sessionId, one.payload.turnSeq]), [['done', id, 3]]);
});
