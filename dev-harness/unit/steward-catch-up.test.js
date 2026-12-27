'use strict';
// Plan 170, item 3: what the steward goes through at a start before it goes on - and what happens when that look does not succeed at once.
//
// Before: 13m stewardUnhandledRows cut to the newest 200 rows first, 13q asked afterwards whether they still matter ([1] [2]); the look back
// was made once, right after the first look at the inbox, and never again when that one failed ([3]); a batch that was answered and carried
// out, but not written down yet when the program died, was told a second time ([4]).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const world = require('../lib/steward-restart-world');
const { file, json, inbox, queued, handle, look, thread, turnEnds, hold, logged } = world;
before(() => world.open());
after(() => world.close());
const rows = app => queued(app).filter(row => row.seq);
const last = () => Math.max(0, ...inbox().map(row => row.inboxSeq));
const write = (...lines) => { const from = last(); fs.appendFileSync(file('inbox-v1.ndjson'), lines.map((line, i) => JSON.stringify({ inboxSeq: from + i + 1, missionId: line.sessionId, runId: '', seq: 's' + (from + i + 1), at: new Date().toISOString(), count: 1, payload: { summary: 'x' }, ...line })).join('\n') + '\n'); return from + 1; };
const done = (sessionId, turnSeq) => ({ kind: 'done', sessionId, payload: { source: 'session_turn', turnSeq, summary: 'x' } });

test('[1] an open hand-over behind 210 turns of a thread that has long gone on comes back', async () => {
  let app = await world.start();
  const handed = await thread(app, '交接的'), busy = await thread(app, '忙的');
  await turnEnds(app, busy, 9, '好了。'); await look(app); await handle(app); world.crash();
  const seq = write({ kind: 'adopted', sessionId: handed }, ...Array.from({ length: 210 }, () => done(busy, 1)));
  app = await world.start();
  assert.deepEqual(rows(app), [{ kind: 'adopted', session: handed, seq }]);
  assert.equal((await handle(app)).ok, true);
  assert.equal(json('handled-v1.json').upTo, last(), 'and the outdated ones are done with');
});

test('[2] more than two hundred that are still open: hand-overs and questions first, then the newest; what is given up stands in the log', async () => {
  let app = world.running || await world.start();
  const handed = await thread(app, '交来的'), busy = await thread(app, '跑着的');
  await turnEnds(app, busy, 1, '好了。'); await look(app); await handle(app); world.crash();
  const first = write({ kind: 'done', sessionId: busy, at: new Date(Date.now() - 25 * 3600000).toISOString() }, { kind: 'adopted', sessionId: handed }, ...Array.from({ length: 220 }, () => done(busy, 1)));
  app = await world.start();
  const back = rows(app).filter(row => row.seq >= first);
  assert.deepEqual([back.length, back[0].seq, back[1].seq, back.at(-1).seq], [200, first + 1, first + 23, first + 221]);
  const told = (await logged(app, 'steward_catch_up')).at(-1);
  assert.deepEqual([told.again, told.tooOld, told.tooMany], [200, 1, 21]);
  app.stewardRunnerRuntime.queue = []; await app.stewardNoteHandled([{ inboxSeq: last() }]);
});

test('[3] the first look does not succeed: the next one that does brings back what waits, once', async () => {
  let app = world.running || await world.start();
  const id = await thread(app, '再一件', { handOver: '盯' }); await look(app); const seq = last(); world.crash();
  app = await world.start(fresh => { fresh.stewardRuntime.ticking = true; });       // no look takes place at all
  app.stewardRuntime.ticking = false; assert.deepEqual(rows(app), []);
  await look(app); await look(app); assert.deepEqual(rows(app), [{ kind: 'adopted', session: id, seq }]); world.crash();

  for (const name of ['cursor-v1.json', 'handled-v1.json']) {                       // a virus scanner holds one of the two notes for a moment
    const free = hold(name, name === 'cursor-v1.json' ? 1 : 4);
    app = await world.start(); assert.deepEqual(rows(app), [], name); free();
    await look(app); await look(app); assert.deepEqual(rows(app), [{ kind: 'adopted', session: id, seq }], name); world.crash();
  }
  assert.ok(json('handled-v1.json').upTo < seq);
});

test('[4] answered and carried out, but the program died before that was written down: it is not told again', async () => {
  let app = await world.start(); await handle(app);
  await thread(app, '最后一件', { handOver: '盯' }); await look(app); const old = fs.readFileSync(file('handled-v1.json'));
  assert.deepEqual(rows(app).map(row => row.seq), [last()]); assert.equal((await handle(app)).ok, true);
  world.crash(); fs.writeFileSync(file('handled-v1.json'), old);                    // the record of the moment before
  app = await world.start();
  assert.deepEqual(rows(app), []); assert.equal(json('handled-v1.json').upTo, last());
});

test('[5] an unfinished thread that was queued without the inbox and then found in it stays one matter', async () => {
  let app = world.running || await world.start(); await handle(app);
  const id = await thread(app, '没做完'); await look(app); await turnEnds(app, id, 1, '这一批已记录。要我继续吗？'); await look(app);
  const row = { kind: 'done', session: id, seq: last() }, noLook = fresh => { fresh.stewardRuntime.ticking = true; };
  for (const handledMeanwhile of [false, true]) {
    app = await world.start(noLook);
    assert.deepEqual(queued(app), [{ ...row, seq: 0 }], 'found by looking at the threads');
    if (handledMeanwhile) assert.equal((await handle(app)).ok, true);
    app.stewardRuntime.ticking = false; await look(app); await look(app);
    assert.deepEqual(queued(app), handledMeanwhile ? [] : [row]); world.crash();
  }
});

test('[6] the first look fails and the inbox has not collected the turn yet: the thread is told once, before or after the next look', async () => {
  // Before: the row was already in the queue when the look back ran, so nobody compared it, and the same turn was told in two turns of the steward.
  for (const early of [true, false]) {
    let app = world.running || await world.start(); await handle(app);
    const id = await thread(app, '没做完' + early); await look(app); await handle(app); await turnEnds(app, id, 1, '这一批已记录。要我继续吗？'); world.crash();
    const free = hold('cursor-v1.json', 1); app = await world.start(); free(); const mine = () => queued(app).filter(row => row.session === id);
    assert.deepEqual(mine(), [{ kind: 'done', session: id, seq: 0 }], 'found by looking at the threads');
    if (early) assert.equal((await handle(app)).ok, true);
    await look(app); assert.equal(inbox().at(-1).sessionId, id); assert.deepEqual(mine(), early ? [] : [{ kind: 'done', session: id, seq: last() }]);
    await handle(app); await look(app); assert.deepEqual(mine(), []);
    app.stewardOnInboxBatch([{ inboxSeq: last(), kind: 'done', sessionId: id, payload: { source: 'session_turn', turnSeq: 1 } }]); assert.equal(mine().length, 1, 'taken back and done anew, a later turn may carry the same number'); world.crash();
    app = await world.start(); assert.deepEqual(mine().filter(row => row.seq), [], 'nor after a restart'); await handle(app); world.crash();
  }
});
