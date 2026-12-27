'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { constBlock, functionBlock } = require('../lib/source-slice');

// Drive the write chain and the batch selector without a polling timer or a model.
const read = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', name + '.js'), 'utf8');
const base = read('13m-steward-runner-base'), turn = read('13q-steward-runner-turn');
const source = [
  functionBlock(read('00-boot'), 'runKeyedChain'), read('13o1-steward-agreements'),
  functionBlock(read('13p-steward-runner-actions'), 'stewardRecoveryEvent'),
  constBlock(base, 'STEWARD_INBOX_EVENTS_PER_TURN'), constBlock(base, 'stewardRunnerRuntime'), constBlock(base, 'stewardSeqOf'),
  functionBlock(base, 'stewardNoteHandled'), functionBlock(base, 'stewardStopRunner'), functionBlock(read('13i-steward-inbox'), 'stopStewardInbox'),
  constBlock(turn, 'stewardAskedAgainElsewhere'), functionBlock(turn, 'stewardNextBatch'), functionBlock(turn, 'stewardOnInboxBatch'),
  'StewardHooks.stopRunner = stewardStopRunner;',
  '({ rt: stewardRunnerRuntime, due: stewardAgreementsDue, batch: stewardNextBatch, handled: stewardNoteHandled,',
  '   stop: stopStewardInbox, change: stewardAgreementsChange, chain: stewardAgreementChain })',
].join('\n');
const wall = time => '2026-10-20T' + time;
const promise = (id, time) => ({ id, kind: 'promise', state: 'on', text: id, until: wall(time) });
function fixture(entries) {
  let now = Date.parse(wall('10:06'));
  const store = { read: async () => ({ entries }), write: async value => { entries = value.entries; return value; } };
  const noop = () => {};
  const app = vm.runInNewContext(source, {
    Date: class extends Date { static now() { return now; } }, nowIso: () => new Date(now).toISOString(), structuredClone,
    DurableJsonStore: { create: () => store }, StewardHooks: {}, SchedulerHooks: {}, stewardToolHandler: noop,
    stewardRuntime: { generation: 1, loadedSeq: -1, unheard: new Set() }, stewardSeen: {}, sessionTextPrefix: text => text,
    stewardSaveSeen: noop, stewardWorksAgain: noop, stewardStandsStill: noop, stewardAbortInflight: noop, stewardClearWake: noop,
    stewardScheduleInboxDrain: noop, readConfig: async () => ({ stewardEnabledV1: true }), stewardReadSessionHead: async id => ({ id }),
    sessionMissionId: head => head.id, safeSessionId: id => id, stewardQuickThread: noop, stewardWatchedThread: () => true,
    stewardStoppedTarget: noop, stewardUnfinishedFacts: async id => ({ head: { id }, dangling: true, turnSeq: 9 }),
  });
  return { ...app, saved: () => entries, at: time => { now = Date.parse(wall(time)); } };
}

for (const mode of ['stop queued', 'stop running', 'close answered', 'close waiting']) test('restart after ' + mode, async () => {
  const app = fixture([promise('agr_first', '10:00')]);
  await app.due();
  assert.equal(app.rt.queue.length, 1);
  if (mode === 'stop running') app.rt.inflight = { events: app.batch() };
  const prior = app.change(rows => { rows.push(promise('agr_other', '11:00')); return {}; });
  const answer = mode === 'close answered' && app.handled(app.batch());
  app.stop({ closing: mode.startsWith('close') });
  await Promise.all([prior, answer, ...app.chain.values()]);
  const restarted = fixture(app.saved());
  await restarted.due();
  assert.equal(restarted.batch().length, mode === 'close waiting' ? 1 : 0);
});

test('an old queue entry cannot acknowledge a replacement at the same deadline', async () => {
  const app = fixture([promise('agr_first', '10:00')]);
  await app.due();
  const original = app.rt.queue[0];
  app.stop({ closing: true });
  app.rt.stopped = false;
  await app.due();
  await app.handled([original]);
  assert.equal(app.saved()[0].toldAt, undefined);
  const batch = app.batch();
  assert.equal(batch.length, 1);
  assert.notEqual(batch[0].payload, original.payload);
  await app.handled(batch);
  assert.ok(app.saved()[0].toldAt);
});

test('a clock correction reads acknowledgments queued behind another write', async () => {
  const app = fixture([promise('agr_later', '10:05'), promise('agr_first', '10:00'), promise('agr_other', '11:00')]);
  app.rt.queue.push(...Array.from({ length: 29 }, () => ({ kind: 'done' })));
  await app.due();
  const first = app.batch(), second = app.batch();
  assert.equal(first.at(-1).payload.agreementId, 'agr_later');
  assert.equal(second[0].payload.agreementId, 'agr_first');
  await app.handled(first);
  const removal = app.change(rows => { rows[2].state = 'removed'; return {}; });
  app.at('10:02');
  await Promise.all([removal, app.handled(second), app.due()]);
  assert.ok(app.saved()[1].toldAt);
  assert.equal(app.batch().length, 0);
  app.at('10:05');
  await app.due();
  assert.deepEqual(Array.from(app.batch(), event => event.payload.agreementId), ['agr_later']);
});

const hold = { ...promise('agr_hold', '10:00'), kind: 'hold', sessionId: 'sess_held' };
test('renewing an expired hold removes the queued release notice and recovery', async () => {
  const app = fixture([hold]);
  await app.due();
  assert.equal(app.rt.queue[0].payload.agreementId, hold.id);
  assert.equal(app.rt.queue[1].payload.recovery, true);
  await app.change(rows => { rows.splice(0, 1, { ...hold, id: 'agr_renewed', until: wall('11:00') }); return {}; });
  assert.equal(app.batch().length, 0);
});

test('a hold waits for its deadline again before recovering an unfinished turn', async () => {
  const app = fixture([hold]);
  await app.due();
  assert.equal(app.rt.queue[1].payload.turnSeq, 9);
  app.at('09:50');
  const early = app.batch();
  await app.handled(early);
  app.at('10:00');
  await app.due();
  const due = app.batch();
  assert.deepEqual(Array.from([...early, ...due], event => [event.kind, event.seq]), [['reminder', hold.id], ['done', 9]]);
  assert.equal(early.length, 0);
  await app.handled(due);
  await app.due();
  assert.equal(app.batch().length, 0);
});

for (const rollback of [false, true]) test('hold recovery in the next batch after ' + (rollback ? 'rollback' : 'acknowledgment'), async () => {
  const app = fixture([hold]);
  app.rt.queue.push(...Array.from({ length: 29 }, () => ({ kind: 'done' })));
  await app.due();
  const first = app.batch();
  assert.equal(first.at(-1).payload.agreementId, hold.id);
  await app.handled(first);
  assert.ok(app.saved()[0].toldAt);
  if (rollback) {
    app.at('09:50');
    await app.due();
    assert.equal(app.saved()[0].toldAt, undefined);
    app.at('10:00');
    await app.due();
  }
  const next = app.batch();
  assert.deepEqual(Array.from(next, event => event.seq), rollback ? [hold.id, 9] : [9]);
  await app.handled(next);
  await app.due();
  assert.equal(app.batch().length, 0);
});

test('a pending reminder waits for its deadline again after rollback', async () => {
  const app = fixture([promise('agr_first', '10:00')]);
  await app.due();
  assert.equal(app.rt.queue.length, 1);
  app.at('09:50');
  const early = app.batch();
  await app.handled(early);
  app.at('09:51');
  await app.due();
  app.at('10:00');
  await app.due();
  const due = app.batch();
  assert.deepEqual([early.length, due.length], [0, 1]);
  await app.handled(due);
  await app.due();
  assert.equal(app.batch().length, 0);
});
