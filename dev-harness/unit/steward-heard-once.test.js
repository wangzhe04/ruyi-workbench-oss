'use strict';
// Plan 170, item 3: a row that lies in the inbox reaches the steward, also when something goes wrong right after it was written.
//
// Before: 13i stewardTickInboxWithin wrote the rows and then the cursor; when the cursor could not be written (held by another program, disk
// full), the error went up before the rows were handed on, and nobody looked at them again ([1]). And 13m stewardNoteHandled moved "handled
// up to here" past every number that was not waiting, so the next handled event wrote such a row down as handled ([2]).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const world = require('../lib/steward-restart-world');
const { file, json, inbox, queued, handle, look, thread } = world;
before(() => world.open());
after(() => world.close());
const last = () => inbox().at(-1).inboxSeq;

test('[1] the row is written, the cursor cannot be: the steward hears of it all the same, and the error is reported', async () => {
  const app = await world.start(); await look(app);
  fs.rmSync(file('cursor-v1.json'), { force: true }); fs.mkdirSync(path.join(file('cursor-v1.json'), 'x'), { recursive: true });   // a folder of that name: every write fails
  const id = await thread(app, '甲', { handOver: '一' }); await look(app);
  assert.ok(app.stewardRuntime.lastError, 'the look counts as failed');
  assert.deepEqual(queued(app), [{ kind: 'adopted', session: id, seq: last() }]);
  fs.rmSync(file('cursor-v1.json'), { recursive: true }); await look(app); await look(app);
  assert.equal(app.stewardRuntime.lastError, ''); assert.equal(json('cursor-v1.json').inboxSeq, last());
  assert.equal(queued(app).length, 1, 'once'); assert.equal((await handle(app)).ok, true);
});

test('[2] a row that did not reach the steward is not written down as handled; the next start brings it back', async () => {
  let app = world.running || await world.start(); await handle(app); const { onInboxBatch } = app.StewardHooks;
  app.StewardHooks.onInboxBatch = () => { throw new Error('played'); };
  const lost = await thread(app, '乙', { handOver: '二' }); await look(app); const seq = last(); app.StewardHooks.onInboxBatch = onInboxBatch;
  await thread(app, '丙', { handOver: '三' }); await look(app); assert.equal((await handle(app)).ok, true, 'a later one is handled');
  assert.deepEqual([json('handled-v1.json').upTo, json('handled-v1.json').done], [seq - 1, [seq + 1]]);
  app = await world.start();
  assert.deepEqual(queued(app), [{ kind: 'adopted', session: lost, seq }]);
});
