'use strict';
// Plan 170, item 3, for the way in which a program usually ends: somebody closes the window, an update is installed, Ctrl+C is pressed.
// What the steward had received and not handled comes back at the next start, once. Only the stop button of the person gives it up
// (steward-restart-position.test.js [2]).
//
// Before: both closing paths (13ax desktopLifetimeStopInfrastructure, 13 cleanupMcp) called what the button calls, and 13m stewardStopRunner
// wrote everything that was waiting into handled-v1.json as handled. After the next start nobody heard of it.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const world = require('../lib/steward-restart-world');
const { json, inbox, queued, handle, look, thread } = world;
before(() => world.open());
after(() => world.close());
afterEach(() => { world.down = false; });
const last = () => inbox().at(-1).inboxSeq;

test('[1] the model is down, the program is closed in the ordinary way: the hand-over comes back, once', async () => {
  let app = await world.start();
  const id = await thread(app, '合同', { handOver: '盯到完' });
  world.down = true; await look(app);
  assert.equal((await handle(app)).ok, false);
  await world.closed();
  assert.ok(json('handled-v1.json').upTo < last(), 'it is not written down as handled');

  world.down = false; app = await world.start();
  assert.deepEqual(queued(app), [{ kind: 'adopted', session: id, seq: last() }]);
  assert.equal((await handle(app)).ok, true);
  await world.closed();
  assert.deepEqual(queued(await world.start()), [], 'and after one more ordinary close it does not come again');
});

test('[2] the close of the desktop window goes that way', async () => {
  const app = world.running || await world.start(), id = await thread(app, '报价', { handOver: '盯着' }); await look(app);
  Object.assign(app.WorkDataMaintenanceHooks, { prepareInfrastructure: () => ({}), closeInfrastructure: async () => {} });   // the rest of the close is another matter
  await app.desktopLifetimeStopInfrastructure(); await world.quiet(app);
  assert.deepEqual(queued(await world.start()), [{ kind: 'adopted', session: id, seq: last() }]);
});

test('[3] a turn that is just being finished does not take the older ones along that still wait', async () => {
  let app = world.running || await world.start();
  if (!queued(app).length) { await thread(app, '先来的', { handOver: '等着' }); await look(app); }
  const second = await thread(app, '分析', { handOver: '也盯着' }); await look(app);
  const waiting = queued(app)[0].seq;
  app.RUYI_EVENTS.subscribe(name => { if (name === 'steward.say') app.StewardHooks.stopInbox({ closing: true }); });   // its answer is stored, its actions are done: now the window is closed
  assert.equal((await handle(app, row => row.sessionId === second)).ok, true);
  await world.quiet(app); app = await world.start();
  assert.deepEqual(queued(app).map(row => row.seq), [waiting], 'the older one comes back, the finished one does not');
});

test('[4] the window is closed while the start still looks through what waited: nothing is written down, all of it comes back', async () => {
  // Before: the queue was closed already and took nothing, but the outdated row behind was written down as handled, and the record went past the open one.
  let app = world.running || await world.start(); while (queued(app).length) await handle(app);
  const handed = await thread(app, '交接的'), busy = await thread(app, '忙的');
  await world.turnEnds(app, busy, 9, '好了。'); await look(app); await handle(app); world.crash();
  const open = last() + 1, row = (inboxSeq, more) => JSON.stringify({ inboxSeq, missionId: more.sessionId, runId: '', seq: 's' + inboxSeq, at: new Date().toISOString(), count: 1, payload: { summary: 'x' }, ...more }) + '\n';
  fs.appendFileSync(world.file('inbox-v1.ndjson'), row(open, { kind: 'adopted', sessionId: handed }) + row(open + 1, { kind: 'done', sessionId: busy, payload: { source: 'session_turn', turnSeq: 1, summary: 'x' } }));
  app = await world.start(fresh => {
    const real = fresh.StewardHooks.recoverWatchedThreads;
    fresh.StewardHooks.recoverWatchedThreads = (...args) => { const run = real(...args); fresh.StewardHooks.stopInbox({ closing: true }); return run; };
  });
  await world.quiet(app); assert.ok(json('handled-v1.json').upTo < open);
  assert.deepEqual(queued(await world.start()), [{ kind: 'adopted', session: handed, seq: open }]);
});
