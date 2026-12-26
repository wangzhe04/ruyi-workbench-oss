'use strict';
// 3.5 面2: the left list of the new look (public/js/rail-rows.js). One line for each thread; a line keeps its place when its thread is answered, runs,
// finishes or fails; one mark with one word, and a mark never without its word.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const app = path.resolve(__dirname, '../../ruyi-workbench/app');
const load = () => import(pathToFileURL(path.join(app, 'public/js/rail-rows.js')).href);
const zh = JSON.parse(require('fs').readFileSync(path.join(app, 'public/locales/zh-CN.json'), 'utf8'));
const DAY = 86400000, NOW = new Date(2026, 11, 26, 15, 0).getTime();
const at = days => new Date(NOW - days * DAY).toISOString();
const task = (missionId, days, more = {}) => ({ missionId, updatedAt: at(days), rows: [{ sessionId: 's-' + missionId, updatedAt: at(days), ...more.row }], live: false, pinned: false, ...more });

test('a mark and its word: what waits, runs, stands in line, is finished, has failed, was stopped', async () => {
  const { rowWord } = await load();
  const word = (state, row = {}, seen = false) => { const said = rowWord({ ...row }, state, seen); return [said.mark, said.word && zh[said.word], said.need]; };
  assert.deepEqual(word('needs_you'), ['wait', '等你', true]);
  assert.deepEqual(word('running'), ['run', '在跑', false]);
  assert.deepEqual(word('running', { queued: true }), ['queue', '在排队', false]);
  assert.deepEqual(word('running', { wait: { reason: 'lock' }, activeTurn: false }), ['queue', '在排队', false]);
  assert.deepEqual(word('done'), ['done', '做完了', true]);
  assert.deepEqual(word('review'), ['done', '做完了', true]);
  assert.deepEqual(word('done', {}, true), ['', '', false], 'seen: nothing to say any more');
  assert.deepEqual(word('stopped', { lastTurn: { seq: 2, ok: false }, turnSeq: 2 }), ['fail', '没做成', true]);
  assert.deepEqual(word('stopped', { lastTurn: { seq: 2, ok: false }, turnSeq: 2 }, true), ['fail', '没做成', false], 'a failure stays a failure, but it calls only once');
  assert.deepEqual(word('stopped', { lastRun: { status: 'failed' } }), ['fail', '没做成', true]);
  assert.deepEqual(word('stopped', { lastTurn: { seq: 2, ok: false, aborted: true }, turnSeq: 2 }), ['', '停下了', false], 'stopped by a person is no failure');
  assert.deepEqual(word('stopped', { lastRun: { status: 'stopped' } }), ['', '停下了', false]);
  assert.deepEqual(word('blank'), ['', '', false]);
  assert.deepEqual(word('dispatching'), ['', '', false]);
});

test('a mark never stands without a word', async () => {
  const { rowWord } = await load();
  for (const state of ['needs_you', 'running', 'done', 'review', 'stopped', 'blank', 'dispatching', 'quick_ask', ''])
    for (const row of [{}, { queued: true }, { lastTurn: { seq: 1, ok: false }, turnSeq: 1 }, { lastRun: { status: 'partial' } }]) for (const seen of [true, false]) {
      const said = rowWord(row, state, seen);
      assert.ok(!said.mark || zh[said.word], `${state} ${JSON.stringify(row)}`);
    }
});

test('when the page opens, what was used last stands on top; what has rested for a week lies under "earlier"', async () => {
  const { keepPlaces } = await load();
  const many = [1, 2, 3, 4, 5, 6, 0].map(days => task('t' + days, days)), old = [9, 30].map(days => task('t' + days, days));
  const places = keepPlaces(null, [...old, ...many], NOW);
  assert.deepEqual(places.order, ['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't9', 't30']);
  assert.deepEqual([...places.earlier], ['t30'], 'at least eight stay in sight, however old');
  const waits = keepPlaces(null, [...many, task('w', 40, { live: true }), task('x', 41), task('y', 42)], NOW);
  assert.equal(waits.earlier.has('w'), false, 'what waits or runs is never hidden');
  assert.deepEqual([...waits.earlier], ['x', 'y']);
});

test('a line keeps its place: answered, finished, failed, used again', async () => {
  const { keepPlaces } = await load();
  const before = [task('a', 0.1), task('b', 0.2, { live: true }), task('c', 0.3), task('d', 1)];
  let places = keepPlaces(null, before, NOW);
  for (const change of [{ b: 0 }, { c: 0, b: 0 }, { d: 0 }, { a: 0, b: 0, c: 0, d: 0 }]) {
    places = keepPlaces(places, before.map(one => ({ ...one, updatedAt: at(change[one.missionId] ?? 1), live: one.missionId === 'c' })).reverse(), NOW + 60000);
    assert.deepEqual(places.order, ['a', 'b', 'c', 'd'], JSON.stringify(change));
  }
});

test('what is new comes on top, what is gone leaves, and the others stay', async () => {
  const { keepPlaces } = await load();
  const first = [task('a', 0.1), task('b', 0.2), task('c', 0.3)];
  const places = keepPlaces(null, first, NOW);
  const more = keepPlaces(places, [task('a', 0.1), task('c', 0), task('n1', 0.01), task('n2', 0)], NOW);
  assert.deepEqual(more.order, ['n2', 'n1', 'a', 'c']);
});

test('what is used again comes out of "earlier" once, on top, and then keeps its place', async () => {
  const { keepPlaces } = await load();
  const rows = [...Array(9).keys()].map(i => task('t' + i, i / 10)).concat(task('old', 30), task('older', 60));
  let places = keepPlaces(null, rows, NOW);
  assert.deepEqual([...places.earlier], ['old', 'older']);
  const back = rows.map(one => (one.missionId === 'older' ? { ...one, updatedAt: at(0), live: true } : one));
  places = keepPlaces(places, back, NOW);
  assert.equal(places.order[0], 'older'); assert.deepEqual([...places.earlier], ['old']);
  places = keepPlaces(places, back.map(one => ({ ...one, live: false })), NOW);
  assert.equal(places.order[0], 'older', 'finished: it does not go back');
});

test('pinned stands on top at once, and goes back to its place when it is no longer pinned', async () => {
  const { keepPlaces, standing } = await load();
  const rows = [task('a', 0.1), task('b', 0.2), task('c', 0.3)], places = keepPlaces(null, rows, NOW);
  const order = groups => standing(places, groups).front.map(one => one.missionId);
  assert.deepEqual(order(rows), ['a', 'b', 'c']);
  assert.deepEqual(order(rows.map(one => ({ ...one, pinned: one.missionId === 'c' }))), ['c', 'a', 'b']);
  assert.deepEqual(order(rows), ['a', 'b', 'c']);
});

test('the lines of one task stand in the order in which they were begun', async () => {
  const { byBirth } = await load();
  const rows = [{ sessionId: '2', createdAt: at(1), updatedAt: at(0) }, { sessionId: '1', createdAt: at(2), updatedAt: at(1) }, { sessionId: '3', createdAt: at(0.5), updatedAt: at(0.4) }];
  assert.deepEqual(byBirth(rows).map(row => row.sessionId), ['1', '2', '3']);
  assert.deepEqual(rows.map(row => row.sessionId), ['2', '1', '3'], 'the list itself is not touched');
});

test('finished and not yet seen: only what finished after the new list was first used, until it is opened', async () => {
  const { createSeen } = await load();
  const store = new Map(), storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => { store.set(key, value); } };
  let seen = createSeen({ storage, now: () => NOW });
  const old = { sessionId: 'o', updatedAt: at(1), turnSeq: 4 }, fresh = { sessionId: 'f', updatedAt: new Date(NOW + 1000).toISOString(), turnSeq: 2 };
  assert.equal(seen.has(old), true, 'the past is no news'); assert.equal(seen.has(fresh), false);
  seen.mark(fresh); assert.equal(seen.has(fresh), true);
  seen = createSeen({ storage, now: () => NOW + DAY }); assert.equal(seen.has(fresh), true, 'also after the page was loaded again');
  assert.equal(seen.has({ ...fresh, turnSeq: 3 }), false, 'another round is news again');
  assert.equal(seen.has({ ...fresh, updatedAt: new Date(NOW + 9e7).toISOString() }), true, 'a new name is no news');
  seen.keep(['o']); assert.equal(JSON.parse([...store.values()][0]).rounds.f, undefined, 'what is gone is forgotten');
  assert.equal(createSeen({ storage: { getItem() { throw new Error('no storage'); }, setItem() { throw new Error('no storage'); } }, now: () => NOW }).has(old), true);
});

test('stop all: what stands in line first, so that nothing starts meanwhile; every way in which a thread can run; it says what did not stop', async () => {
  const { stopEverything } = await load();
  const asked = [], calls = { stop: async (id, execution) => { asked.push(['stop', id, execution]); return id === 'bad' ? { ok: false, outcome: 'failed' } : { ok: true, outcome: 'accepted' }; }, stopRun: async (id, run) => { asked.push(['run', id, run]); return { ok: true }; }, stopDrive: async id => { asked.push(['drive', id]); return true; } };
  const rows = [{ sessionId: 'r', execution: { driverRunId: 'x' }, activeTurn: true }, { sessionId: 'q', queued: true, execution: { driverRunId: 'y' } }, { sessionId: 'crew', lastRun: { id: 'run1', live: true } }, { sessionId: 'auto', mission: { autoMode: 'until-done' } }, { sessionId: 'bad', activeTurn: true }];
  const result = await stopEverything(rows, calls);
  assert.deepEqual(asked[0], ['stop', 'q', { driverRunId: 'y' }]);
  assert.ok(asked.some(([what, id]) => what === 'run' && id === 'crew') && asked.some(([what, id]) => what === 'drive' && id === 'auto'));
  assert.deepEqual(asked.at(-1).slice(0, 2), ['stop', 'steward'], 'the steward too, in case it is about to begin something');
  assert.equal(result.stopped, 4); assert.deepEqual(result.left.map(row => row.sessionId), ['bad']);
});
