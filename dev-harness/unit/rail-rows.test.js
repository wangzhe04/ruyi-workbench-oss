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
  assert.deepEqual(word('running'), ['run', '运行', false]);
  assert.deepEqual(word('running', { queued: true }), ['queue', '排队', false]);
  assert.deepEqual(word('running', { wait: { reason: 'lock' }, activeTurn: false }), ['queue', '排队', false]);
  assert.deepEqual(word('done'), ['done', '做完了', true]);
  assert.deepEqual(word('review'), ['done', '待验收', true]);
  assert.deepEqual(word('review', {}, true), ['done', '待验收', false], 'what is not accepted yet is still said after one has looked, with the word at the head of the thread');
  assert.deepEqual(word('done', {}, true), ['', '', false], 'seen: nothing to say any more');
  assert.deepEqual(word('stopped', { lastTurn: { seq: 2, ok: false }, turnSeq: 2 }), ['fail', '失败', true]);
  assert.deepEqual(word('stopped', { lastTurn: { seq: 2, ok: false }, turnSeq: 2 }, true), ['fail', '失败', false], 'a failure stays a failure, but it calls only once');
  assert.deepEqual(word('stopped', { lastRun: { status: 'failed' } }), ['fail', '失败', true]);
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

const later = () => new Promise(resolve => setTimeout(resolve, 5));

test('finished and not yet seen: the word of the thread itself; one write for each round that is seen, none for a redraw', async () => {
  const { createSeen } = await load();
  const posted = [], seen = createSeen({ post: async (id, round) => { posted.push([id, round]); return { ok: true }; } });
  const before = { sessionId: 'o', turnSeq: 4 }, fresh = { sessionId: 'f', turnSeq: 2, seenTurnSeq: 1 };
  assert.equal(seen.has(before), true, 'a thread without the word is one from before: no news');
  assert.equal(seen.mark(before), false);
  assert.equal(seen.has(fresh), false); assert.equal(seen.has({ ...fresh, seenTurnSeq: 2 }), true, 'somebody has seen it in another window');
  assert.equal(seen.mark(fresh), true); assert.equal(seen.has(fresh), true, 'at once, while the word is on its way');
  assert.equal(seen.mark(fresh), false, 'the next redraw writes nothing'); await later();
  assert.equal(seen.mark(fresh), false); assert.deepEqual(posted, [['f', 2]]);
  assert.equal(seen.has({ ...fresh, turnSeq: 3 }), false, 'another round is news again');
});

test('seen: what the server did not take is asked again with the next list', async () => {
  const { createSeen } = await load();
  for (const post of [async () => ({ ok: true, busy: true }), async () => ({ ok: false }), async () => null, async () => { throw new Error('gone'); }]) {
    let asked = 0;
    const seen = createSeen({ post: (...args) => { asked++; return post(...args); } }), row = { sessionId: 'f', turnSeq: 2, seenTurnSeq: 1 };
    seen.mark(row); await later();
    assert.equal(seen.has(row), false); assert.equal(seen.mark(row), true); await later(); assert.equal(asked, 2);
  }
});

// The page of the list without a page: the few nodes that the foot needs, and one line for each thread.
async function quietRail(t, { rows, next = true, calls = {}, visible = true, looking = () => '', reach, missed, more, answer = async () => ({ ok: true }) }) {
  const posted = [];
  const { createQuietRail } = await load();
  const nodes = {}, node = (id = '') => ({ id, hidden: true, disabled: false, textContent: '', contains: () => false, focus() {}, setAttribute() {}, checkVisibility: () => visible });
  for (const id of ['railLive', 'railLiveCount', 'railStopAllBtn', 'stewardBoardNote', 'appGearBtn', 'appFrame']) nodes[id] = node(id);
  nodes.appFrame.classList = { contains: () => covered.sheet, toggle() {} };
  const before = globalThis.document, told = [], toasts = [], painted = [], covered = { modal: false, sheet: false };
  const page = { look: next, hidden: false, activeElement: null, documentElement: { getAttribute: () => (page.look ? 'next' : null) }, querySelector: () => (covered.modal ? {} : null) };
  globalThis.document = page; t.after(() => { globalThis.document = before; });
  const rail = createQuietRail({ el: () => node(), t: (key, params = {}) => (zh[key] || key).replace(/\{\{(\w+)\}\}/g, (all, name) => params[name] ?? ''), byId: id => nodes[id] || null, line: () => ['', { nodes: [] }], reconcile() {},
    stateOf: row => row.state, agoOf: () => '', looking, reach, missed, more, note: text => told.push(text), toast: text => toasts.push(text), repaint: () => painted.push(1), calls: { ...calls, seen: async (id, round) => { posted.push([id, round]); return answer(); } } });
  rail.foot(rows);
  return { rail, nodes, told, toasts, painted, page, covered, posted };
}
const nothing = { stop: async () => ({ ok: true }), stopRun: async () => ({ ok: true }), stopDrive: async () => true };

test('the steward alone at work: the word that stops everything is there, and the sentence speaks of him', async t => {
  const { rail, nodes, told } = await quietRail(t, { rows: [], calls: { ...nothing, stopSteward: async () => 'stopped' } });
  assert.equal(nodes.railLive.hidden, true); assert.equal(nodes.railStopAllBtn.hidden, true);
  rail.steward(true);
  assert.equal(nodes.railLive.hidden, false); assert.equal(nodes.railStopAllBtn.hidden, false); assert.equal(nodes.railLiveCount.textContent, '管家在忙');
  await rail.stopAll();
  assert.equal(told.at(-1), zh['rail.stoppedSteward']); assert.equal(nodes.railLive.hidden, true);
});

test('threads and the steward: he is named as stopped, or as not stopped, never passed over in silence', async t => {
  const rows = [{ sessionId: 'a', state: 'running', activeTurn: true, execution: {} }];
  for (const [answer, text] of [['stopped', '停下了 1 件，做好的都还在。管家也停下了，跟他说句话就能叫醒他'], ['left', '停下了 1 件。没停下来：管家'], ['', '停下了 1 件，做好的都还在']]) {
    const { rail, told } = await quietRail(t, { rows, calls: { ...nothing, stopSteward: async () => answer } });
    await rail.stopAll(); assert.equal(told.at(-1), text);
  }
  const { rail, told } = await quietRail(t, { rows, calls: { ...nothing, stopSteward: async () => { throw new Error('gone'); } } });
  await rail.stopAll(); assert.equal(told.at(-1), '停下了 1 件。没停下来：管家');
});

test('as narrow as a phone the list is away: what came of it is said on top of the page', async t => {
  const rows = [{ sessionId: 'a', state: 'running', activeTurn: true, execution: {} }], calls = { ...nothing, stopSteward: async () => '' };
  const wide = await quietRail(t, { rows, calls }); await wide.rail.stopAll(); assert.deepEqual(wide.toasts, []);
  const narrow = await quietRail(t, { rows, calls, visible: false }); await narrow.rail.stopAll(); assert.deepEqual(narrow.toasts, ['停下了 1 件，做好的都还在']);
});

test('seen: only a conversation that stands in front of the person, at the end of its round; in the old look as in the new one', async t => {
  const done = { sessionId: 'd', state: 'done', turnSeq: 3, seenTurnSeq: 2 }, runs = { sessionId: 'r', state: 'running', turnSeq: 7, seenTurnSeq: 6 };
  let shown = 'r';
  const { rail, page, covered, posted, painted } = await quietRail(t, { rows: [done, runs], next: false, looking: () => shown });
  assert.equal(rail.look(), false, 'a round that still runs is not over');
  shown = ''; assert.equal(rail.look(), false, 'no conversation is shown');
  shown = 'd';
  page.hidden = true; assert.equal(rail.look(), false, 'the window is out of sight'); page.hidden = false;
  covered.modal = true; assert.equal(rail.look(), false, 'a window lies over the talk'); covered.modal = false;
  covered.sheet = true; assert.equal(rail.look(), false, 'the list lies over the talk, as narrow as a phone'); covered.sheet = false;
  await later(); assert.deepEqual(posted, []);
  rail.opened(done); await later(); assert.deepEqual(posted, [], 'a line was pressed: its talk is still to come');
  assert.equal(rail.look(), true); await later(); assert.deepEqual(posted, [['d', 3]]);
  assert.equal(rail.look(), false); await later(); assert.equal(posted.length, 1); assert.equal(painted.length, 0);
});

test('seen: the list knows of a round before the talk has it: nobody has seen it yet, and one looks again until it is there', async t => {
  const done = { sessionId: 'd', state: 'done', turnSeq: 3, seenTurnSeq: 1 };
  let reach = NaN;
  const { rail, posted, painted } = await quietRail(t, { rows: [done], looking: () => 'd', reach: () => reach }), rest = () => new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(rail.look(), false, 'no talk yet: it is being read, or could not be read'); await rest(); assert.deepEqual(posted, []);
  reach = 2; await rest(); assert.deepEqual(posted, [], 'an older one stands there, from the last time');
  reach = 3; await rest(); assert.deepEqual(posted, [['d', 3]]); assert.equal(painted.length, 1, 'and the line says it by itself');
  await rest(); assert.equal(posted.length, 1); assert.equal(painted.length, 1);
});

test('seen: whoever reads the talk is told that it lacks a round, every three seconds, and after half a minute no clock runs any more', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const done = { sessionId: 'd', state: 'done', turnSeq: 3, seenTurnSeq: 1 }, asked = [], pass = times => { for (let i = 0; i < times; i++) t.mock.timers.tick(300); };
  const { rail, posted } = await quietRail(t, { rows: [done], looking: () => 'd', reach: () => 2, missed: id => asked.push(id) });
  rail.look(); pass(9); assert.deepEqual(asked, []); pass(1); assert.deepEqual(asked, ['d']); pass(10); assert.equal(asked.length, 2);
  pass(1000); assert.equal(asked.length, 10); assert.deepEqual(posted, []);
  done.turnSeq = 4; rail.look(); pass(10); assert.equal(asked.length, 11, 'another round begins anew');
  for (let i = 0; i < 300; i++) { t.mock.timers.tick(100); rail.look(); } assert.equal(asked.length, 20, 'typing takes nothing of the time: one clock, one count');
});

test('seen: what the server did not take is asked again by itself, later and later, as long as the talk stands there', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const done = { sessionId: 'd', state: 'done', turnSeq: 3, seenTurnSeq: 2 }, turns = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  let shown = 'd', answer = { ok: true, busy: true };
  const { rail, posted, painted } = await quietRail(t, { rows: [done], looking: () => shown, answer: () => answer }), after = async ms => { t.mock.timers.tick(ms); await turns(); };
  assert.equal(rail.look(), true); await turns(); assert.equal(posted.length, 1);
  await after(999); assert.equal(posted.length, 1); await after(1); assert.equal(posted.length, 2); await after(1999); assert.equal(posted.length, 2); await after(1); assert.equal(posted.length, 3);
  shown = ''; const drawn = painted.length; await after(4000); assert.equal(posted.length, 3, 'somewhere else by now'); assert.equal(painted.length, drawn + 1, 'and the line says again that it is done');
  shown = 'd'; assert.equal(rail.look(), true); await turns(); assert.equal(posted.length, 4);
  for (let i = 0; i < 50; i++) { assert.equal(rail.look(), false); await turns(); } assert.equal(posted.length, 4, 'typing does not ask in between');
  await after(7999); assert.equal(posted.length, 4); await after(1); assert.equal(posted.length, 5, 'one clock');
  answer = { ok: true }; rail.opened(done); assert.equal(rail.look(), true, 'the line is pressed: at once'); await turns(); await after(120000); assert.equal(posted.length, 6, 'taken: nothing more');
});

test('seen: in the workbench the talk is the one that is drawn, not the one of a thread that was pressed and is still being read', async () => {
  const { talkOnScreen } = await import('../../ruyi-workbench/app/public/js/thread-opening.js'), own = { id: 'a', turnSeq: 4 };
  assert.equal(talkOnScreen(null), null); assert.equal(talkOnScreen({ currentSession: null, openingThread: { id: 'b' } }), null);
  assert.deepEqual(talkOnScreen({ currentSession: own, openingThread: null }), own); assert.equal(talkOnScreen({ currentSession: own, openingThread: { id: 'b' } }), null);
  assert.deepEqual(talkOnScreen({ currentSession: own, openingThread: { id: 'a' } }), own, 'it has just come');
  assert.equal(talkOnScreen({ currentSession: own, resumable: { live: true } }).turnSeq, 3, 'read while the fourth was at work: its answer is not in it');
  assert.equal(talkOnScreen({ currentSession: own, resumable: { live: false, dangling: true } }).turnSeq, 4);
});

test('stop all: the steward first, then what stands in line, so that nothing starts meanwhile; every way in which a thread can run; it says what did not stop', async () => {
  const { stopEverything } = await load();
  const asked = [], calls = { stop: async (id, execution) => { asked.push(['stop', id, execution]); return id === 'bad' ? { ok: false, outcome: 'failed' } : { ok: true, outcome: 'accepted' }; }, stopRun: async (id, run) => { asked.push(['run', id, run]); return { ok: true }; }, stopDrive: async id => { asked.push(['drive', id]); return true; }, stopSteward: async () => { asked.push(['steward']); return 'stopped'; } };
  const rows = [{ sessionId: 'r', execution: { driverRunId: 'x' }, activeTurn: true }, { sessionId: 'q', queued: true, execution: { driverRunId: 'y' } }, { sessionId: 'crew', lastRun: { id: 'run1', live: true } }, { sessionId: 'auto', mission: { autoMode: 'until-done' } }, { sessionId: 'bad', activeTurn: true }];
  const result = await stopEverything(rows, calls);
  assert.deepEqual(asked.slice(0, 2), [['steward'], ['stop', 'q', { driverRunId: 'y' }]], 'the steward may be about to begin something');
  assert.ok(asked.some(([what, id]) => what === 'run' && id === 'crew') && asked.some(([what, id]) => what === 'drive' && id === 'auto'));
  assert.equal(result.steward, 'stopped');
  assert.equal(result.stopped, 4); assert.deepEqual(result.left.map(row => row.sessionId), ['bad']);
});

// The page's own nodes for what stands in front of the person: #messages of the workbench, the drawer on the right of the steward view.
function frontPage({ steward = false, chat = true } = {}) {
  const is = { steward, chat, open: 'a', pinned: 'a', drawer: true, talk: { id: 'w', turnSeq: 4 }, right: null }, inside = {}, strip = {}, menu = {};
  const nodes = { messages: { checkVisibility: () => is.chat }, stewardDrawer: { checkVisibility: () => is.drawer, dataset: { get page() { return is.page; } }, contains: node => node === inside }, stewardSideStrip: { contains: node => node === strip }, appSideToggleBtn: { contains: node => node === menu } };
  const options = { byId: id => nodes[id] || null, isStewardMode: () => is.steward, talk: () => is.talk, pinned: () => is.pinned, drawer: { isOpen: () => true, currentSessionId: () => is.open, drawnTalk: () => is.right } };
  return { is, inside, strip, menu, options };
}

test('seen: the workbench with the crew instead of the talk shows no conversation; how far the talk goes is asked of the view one is in', async () => {
  const { createFront } = await load();
  const { is, options } = frontPage(), front = createFront(options);
  assert.equal(front.shown(), 'w'); assert.equal(front.reach(), 4);
  is.chat = false; assert.equal(front.shown(), ''); is.chat = true;
  is.talk = null; assert.equal(front.shown(), ''); assert.equal(front.reach(), NaN);
  is.steward = true; assert.equal(front.shown(), 'a'); assert.equal(front.reach(), NaN, 'on the right, still being read');
  is.right = { id: 'a', turnSeq: 7 }; assert.equal(front.reach(), 7);
});

test('seen: a thread that the steward himself puts on the right is not one that the person opened, until he touches it', async () => {
  const { createFront } = await load();
  const { is, inside, options } = frontPage({ steward: true }), front = createFront(options);
  const put = (id, auto) => { front.put(id, auto); is.pinned = is.open = id; }, touch = target => front.touch({ type: 'pointerdown', target });
  assert.equal(front.shown(), 'a');
  put('b', true); assert.equal(front.shown(), '');
  put('b', true); assert.equal(front.shown(), '', 'his next round changes nothing about that');
  assert.equal(touch({}), false); assert.equal(front.shown(), '', 'a touch somewhere else');
  assert.equal(touch(inside), true); assert.equal(front.shown(), 'b');
  assert.equal(touch(inside), false, 'nothing new');
  put('b', true); assert.equal(front.shown(), 'b', 'it stays the person\'s thread');
  put('c', true); put('c', false); assert.equal(front.shown(), 'c', 'the person pressed it');
  for (const page of ['artifacts', 'changes']) { is.page = page; assert.equal(front.shown(), '', page + ' covers the talk'); } is.page = 'process'; assert.equal(front.shown(), 'c'); is.page = undefined;
  is.drawer = false; assert.equal(front.shown(), '', 'the right side is shut');
  is.drawer = true; is.open = 'x'; assert.equal(front.shown(), '', 'one that the page chose by itself');
});

test('seen: a thread that the page chose by itself counts from the first time the person touches it', async () => {
  const { createFront } = await load();
  const { is, inside, options } = frontPage({ steward: true }), front = createFront(options), touch = () => front.touch({ type: 'pointerdown', target: inside });
  is.pinned = ''; is.open = 'x';
  assert.equal(front.shown(), ''); touch(); assert.equal(front.shown(), 'x');
  front.put('x', true); is.pinned = 'x'; assert.equal(front.shown(), 'x', 'the steward goes on with the thread that the person has there');
  is.pinned = ''; is.open = 'y'; assert.equal(front.shown(), '', 'the page chose another one');
  is.open = 'x'; assert.equal(front.shown(), 'x', 'and comes back to the one that he touched last');
  front.put('z', true); is.pinned = is.open = 'z'; assert.equal(front.shown(), '');
  front.put('x', true); is.pinned = is.open = 'x'; assert.equal(front.shown(), '', 'after another one the steward puts it there anew');
  touch(); front.put(''); is.pinned = ''; assert.equal(front.shown(), '', 'the person has closed it, and the page shows it again');
});

test('seen: a key counts only when it is meant for the thread; the steward\'s opening gives the focus to its title', async () => {
  const { createFront } = await load();
  const { is, inside, options } = frontPage({ steward: true }), front = createFront(options);
  const fresh = () => { front.put('other', true); is.pinned = is.open = 'other'; front.put('b', true); is.pinned = is.open = 'b'; assert.equal(front.shown(), ''); };
  const key = (name, more = {}) => { fresh(); front.touch({ type: 'keydown', target: inside, key: name, ...more }); return front.shown() === 'b'; };
  for (const [name, more] of [['Control', { ctrlKey: true }], ['Alt', { altKey: true }], ['Meta', { metaKey: true }], ['Shift', { shiftKey: true }], ['c', { ctrlKey: true }], ['Tab', { altKey: true }], ['PageDown', { ctrlKey: true }], ['s', { metaKey: true }],
    ['Tab'], ['Escape'], ['F5'], ['F12'], ['CapsLock'], ['PrintScreen'], ['AudioVolumeUp'], ['MediaPlayPause'], ['ContextMenu'], [undefined]]) assert.equal(key(name, more), false, `${name} ${JSON.stringify(more)}`);
  for (const name of ['a', 'A', '好', ' ', 'Enter', 'Process', 'Backspace', 'PageDown', 'PageUp', 'Home', 'End', 'ArrowDown', 'ArrowUp']) assert.equal(key(name), true, name);
});

test('seen: scrolling through the thread counts, and so does opening the shut right side in which it stands', async () => {
  const { createFront } = await load();
  const { is, inside, strip, menu, options } = frontPage({ steward: true }), front = createFront(options);
  const fresh = () => { front.put('other', true); is.pinned = is.open = 'other'; front.put('b', true); is.pinned = is.open = 'b'; assert.equal(front.shown(), ''); };
  fresh(); front.touch({ type: 'wheel', target: inside, ctrlKey: true }); assert.equal(front.shown(), '', 'that makes the page larger');
  assert.equal(front.touch({ type: 'wheel', target: inside }), true); assert.equal(front.shown(), 'b');
  fresh(); front.touch({ type: 'wheel', target: {} }); assert.equal(front.shown(), '');
  fresh(); front.touch({ type: 'click', target: inside }); assert.equal(front.shown(), '', 'a click that a program makes there is none of the person');
  for (const button of [strip, menu]) {
    fresh(); is.drawer = false; front.touch({ type: 'pointerdown', target: button }); front.touch({ type: 'keydown', target: button, key: 'x' }); is.drawer = true; assert.equal(front.shown(), '', 'not opened yet');
    is.drawer = false; front.touch({ type: 'click', target: button }); is.drawer = true; assert.equal(front.shown(), 'b');
    fresh(); front.touch({ type: 'click', target: button }); assert.equal(front.shown(), '', 'it stood open: the press shuts it');
    is.steward = is.drawer = false; front.touch({ type: 'click', target: button }); is.steward = is.drawer = true; assert.equal(front.shown(), '', 'in the workbench the button opens something else');
  }
});

test('seen: a thread that was found by search and stands outside the rows of the list is noted like the others', async t => {
  const old = { sessionId: 'old', state: 'done', turnSeq: 3, seenTurnSeq: 2 }, found = [];
  const { rail, posted } = await quietRail(t, { rows: [], looking: () => 'old', more: () => found });
  assert.equal(rail.look(), false); found.push(old); assert.equal(rail.look(), true); await later();
  assert.deepEqual(posted, [['old', 3]]);
  // Pressed, and the search is gone before the talk has come.
  const other = { sessionId: 'old', state: 'done', turnSeq: 5, seenTurnSeq: 4 }; found.length = 0; assert.equal(rail.look(), false);
  rail.opened(other); assert.equal(rail.look(), true); await later(); assert.deepEqual(posted.at(-1), ['old', 5]);
});

test('seen: after a press of the pointer or of a key one looks again, so that what was closed or left does not leave the line saying "done"', async t => {
  const done = { sessionId: 'd', state: 'done', turnSeq: 3, seenTurnSeq: 2 };
  const { rail, covered, posted, painted } = await quietRail(t, { rows: [done], looking: () => 'd' });
  const heard = {}, touched = [];
  rail.watch({ addEventListener: (kind, run, how) => { assert.deepEqual(how, { capture: true, passive: true }, kind); (heard[kind] ||= []).push(run); } }, event => { touched.push(event.type); return event.type === 'wheel'; });
  const press = async kinds => { for (const kind of kinds) for (const run of heard[kind] || []) run({ type: kind }); await later(); };
  covered.modal = true; rail.look(); await press(['pointerdown', 'pointerup', 'click']); assert.equal(painted.length, 0, 'the window still lies over the talk');
  covered.modal = false; await press(['click']); assert.equal(painted.length, 1); assert.deepEqual(posted, [['d', 3]]);
  await press(['keydown', 'keyup']); assert.equal(painted.length, 1, 'nothing new, nothing drawn');
  assert.deepEqual(touched, ['pointerdown', 'click', 'click', 'keydown']);
  for (const kind of ['pointerup', 'keyup']) assert.ok(heard[kind]?.length, kind);
  done.turnSeq = 4; await press(['wheel']); assert.equal(painted.length, 2, 'scrolled through: one looks at once'); assert.deepEqual(posted.at(-1), ['d', 4]);
});
