'use strict';
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { functionBlock } = require('../lib/source-slice');
const { imageBindings, fixture: composer } = require('../lib/composer-race-fixture');
const source = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/js/session-experience.js'), 'utf8');
function fixture(imageApi) {
  let release;
  const result = new Promise(resolve => { release = resolve; });
  const state = { currentSession: { id: 's', messages: ['current'] }, sessionExecution: undefined };
  const images = imageBindings(state, imageApi);
  const c = vm.createContext({ state, isNextLook: () => false, sessionOpenSeq: 0, sessionChoices: 0, sessionExecutionReadSeq: 0,
    invalidateImageOperations: images.invalidateImageOperations,
    sessionOpenPending: null, sessionOpenRefreshPending: false, rollbackPendingId: '', eventStream: null,
    sessionExecutionNeedsRefresh: false, activeTurns: new Map(), api: async () => result,
    rememberDisplayTitle: () => false, paintSessionTitle() {},
    threadCopies: { read: id => c.api('/api/sessions/' + id + '?view=transcript'), keep() {} }, threadOpening: { begin() {}, end() {} }, threadBeingCreated: () => null, fillVacant() {},
    syncLivePolling() {}, renderCurrentSession() { throw Error('stale read rendered'); },
  });
  return { c, state, release, images };
}
test('opening another session invalidates the real in-flight image preparation', async () => {
  let resolveImage, signal, notifyStarted;
  const started = new Promise(resolve => { notifyStarted = resolve; });
  const imageResponse = new Promise(resolve => { resolveImage = resolve; });
  const { c, state, release, images } = fixture((_url, options) => {
    signal = options.signal; notifyStarted(); return imageResponse;
  });
  state.config = { privacyModeV1: 'basic' };
  const record = { id: 'image1', name: 'picture.png' };
  const preparation = images.prepareProtectedImages([record], 's');
  await started;
  vm.runInContext(functionBlock(source, 'openSession'), c);
  const opening = c.openSession('next');
  assert.equal(signal.aborted, true);
  resolveImage({});
  await assert.rejects(preparation, /reviewRequired/);
  c.sessionExecutionReadSeq += 1;
  release({ ok: true, session: { id: 'next', messages: [] }, execution: null });
  await opening;
  assert.equal(record.protectedImage, undefined);
});
test('an open read started before epoch change cannot refill identity, body or render', async () => {
  const { c, state, release } = fixture();
  vm.runInContext(functionBlock(source, 'openSession'), c);
  const pending = c.openSession('s');
  c.sessionExecutionReadSeq += 1;
  release({ ok: true, session: { id: 's', messages: ['stale'] }, execution: { serverInstanceId: 'old', driverRunId: 'old' } });
  await pending;
  assert.deepEqual(state.currentSession.messages, ['current']);
  assert.equal(state.sessionExecution, undefined);
});

for (const refresh of ['refreshLiveTurn', 'reloadCurrentSessionAfterAway']) test(refresh + ' defers old-session pushes until the user selection settles', async () => {
  const { c, state, release } = fixture();
  const reads = []; let renders = 0;
  const noop = () => {};
  Object.assign(c, {
    api: async url => { reads.push(url); return url.startsWith('/api/status') ? {} : c.response; },
    steerPendingList: [], steeredSeen: [], currentChangedWhileAway: false, localStorage: { setItem() {} }, $: () => null,
    resetStickyScroll: noop, releaseSticky: noop, openAnswer: () => false, updateEngineDependentUI: noop, renderSessions: noop, renderCurrentSession: () => renders++,
    renderResumeBanner: noop, syncStreamingUi: noop, mountActiveTurn: noop, syncOwnTurnLiveIndicator: noop,
    syncEventStreamPresence: noop, announceThreadShown: noop, scrollMessagesToBottom: noop, latestUsage: noop, renderContextMeter: noop,
    liveTurnRuns: () => false, liveTurnEnding: () => false, liveTurnVisible: () => false, cutTurns: { forget: noop, pending: () => false, read: noop, shell: () => null }, captureLiveTurn: noop, rememberMessagesStamp: noop, isNextLook: () => false,
  });
  c.response = new Promise(resolve => { c.resolveSelection = resolve; });
  vm.runInContext([functionBlock(source, 'openSession'), functionBlock(source, 'refreshLiveTurn'), functionBlock(source, 'reloadCurrentSessionAfterAway')].join('\n'), c);
  const opening = c.openSession('b');
  const pushes = [c[refresh](), c[refresh]()];
  const readsDuringSelection = [...reads], readSeqDuringSelection = c.sessionExecutionReadSeq;
  c.resolveSelection({ ok: true, session: { id: 'b', messages: ['selected'] }, execution: null });
  await opening; await Promise.all(pushes); await Promise.resolve();
  assert.deepEqual(readsDuringSelection, ['/api/sessions/b?view=transcript'], 'no current-session read can supersede the selected session');
  assert.equal(readSeqDuringSelection, 1);
  assert.equal(state.currentSession.id, 'b'); assert.equal(renders, 1);
  assert.equal(c.sessionOpenPending, null); assert.equal(c.sessionOpenRefreshPending, false);
  assert.equal(reads.filter(url => url.includes('?view=live')).length, 1, 'skipped pushes coalesce into one fresh selected-session read');
  assert.ok(reads.at(-1).startsWith('/api/sessions/b?'));
  release({});
});

test('failed selection releases its pending guard and drains a skipped refresh', async () => {
  const { c } = fixture(); let reject; let refreshes = 0;
  c.api = () => new Promise((_resolve, fail) => { reject = fail; });
  c.refreshLiveTurn = () => { refreshes++; };
  vm.runInContext(functionBlock(source, 'openSession'), c);
  const opening = c.openSession('b');
  c.sessionOpenRefreshPending = true;
  reject(Error('offline'));
  await assert.rejects(opening, /offline/);
  assert.equal(c.sessionOpenPending, null); assert.equal(c.sessionOpenRefreshPending, false);
  assert.equal(refreshes, 1);
});
for (const name of ['reloadCurrentSessionAfterAway', 'refreshLiveTurn']) test(name + ' rejects a late epoch or superseded same-session read before all presentation updates', async () => {
  const { c, state, release } = fixture();
  vm.runInContext(functionBlock(source, name), c);
  const pending = c[name]();
  c.sessionExecutionReadSeq += 1;
  release({ ok: true, session: { id: 's', messages: ['stale'] }, execution: null });
  await pending;
  assert.deepEqual(state.currentSession.messages, ['current']);
  assert.equal(state.sessionExecution, undefined);
});
test('epoch invalidation uses the next presence ack to refresh once without a timer', async () => {
  const listeners = new Map(); let refreshes = 0;
  const c = vm.createContext({ onSight() {}, goneElsewhere() {}, askAgain() {}, hear() {}, eventStream: { on(name, fn) { listeners.set(name, fn); }, isConnected: () => true },
    EVENT_STREAM_INSTANCE_EVENT: 'server.instance', EVENT_STREAM_LIVE_EVENT: 'thread.live', EVENT_STREAM_ROW_EVENTS: [],
    sessionExecutionReadSeq: 2, sessionExecutionNeedsRefresh: false, state: { sessionExecution: { old: true } },
    liveStreamConnected: false, refreshLiveTurn() { refreshes++; }, sessionOpenPending: null, liveTurnVisible: () => false,
  });
  vm.runInContext(functionBlock(source, 'bindLiveEventStream'), c);
  c.bindLiveEventStream();
  listeners.get('server.instance')({ serverInstanceId: 'new' });
  assert.equal(c.sessionExecutionReadSeq, 3); assert.equal(c.state.sessionExecution, undefined);
  listeners.get('presence.ack')({}); listeners.get('presence.ack')({});
  assert.equal(refreshes, 1);
});

// Nobody hears what is said between the old connection and the new one: a thread that runs is read once more when the new one stands.
test('a new connection looks once more at the thread that runs, and leaves a quiet one alone', () => {
  const listeners = new Map(), asked = []; let runs = true;
  const c = vm.createContext({ onSight() {}, goneElsewhere() {}, askAgain() {}, hear() {}, eventStream: { on(name, fn) { listeners.set(name, fn); }, isConnected: () => true }, EVENT_STREAM_INSTANCE_EVENT: 'server.instance', EVENT_STREAM_LIVE_EVENT: 'thread.live', EVENT_STREAM_ROW_EVENTS: [],
    sessionExecutionNeedsRefresh: false, liveStreamConnected: false, listOwed: false, sessionOpenPending: null, state: { currentSession: { id: 's' } }, liveTurnVisible: () => runs, pushLiveTurn(id) { asked.push(id); } });
  vm.runInContext(functionBlock(source, 'bindLiveEventStream'), c); c.bindLiveEventStream();
  listeners.get('presence.ack')({}); assert.deepEqual(asked, ['s']);
  c.sessionOpenPending = 2; listeners.get('presence.ack')({}); assert.deepEqual(asked, ['s'], 'another thread is being opened: its own connection follows'); c.sessionOpenPending = null;
  runs = false; listeners.get('presence.ack')({}); assert.deepEqual(asked, ['s']);
});
test('news of the thread now open is not lost behind a slow read of the one before', async () => {
  const reads = []; let free;
  const c = vm.createContext({ state: { currentSession: { id: 'a' } }, activeTurns: new Map(), workbenchInSight: () => true, currentChangedWhileAway: false, liveTurnPushBusy: false, liveTurnPushAgain: '',
    refreshLiveTurn() { reads.push(c.state.currentSession.id); return reads.length === 1 ? new Promise(done => { free = done; }) : undefined; } });
  vm.runInContext(functionBlock(source, 'pushLiveTurn'), c);
  const first = c.pushLiveTurn('a'); c.state.currentSession = { id: 'b' }; await c.pushLiveTurn('b'); free(); await first;
  assert.deepEqual(reads, ['a', 'b']);
  reads.length = 0; const again = c.pushLiveTurn('b'); await c.pushLiveTurn('b'); c.state.currentSession = { id: 'c' }; free(); await again;
  assert.deepEqual(reads, ['b'], 'what the one before had to say is not asked of the next');
});
for (const streaming of [false, true]) test(`a snapshot that was on its way ${streaming ? 'does not put the steps back while this page streams the turn itself' : 'brings the steps of a turn that runs elsewhere'}`, async () => {
  const { c, state, release } = fixture(); let taken = 0;
  Object.assign(c, { isNextLook: () => true, takeProgress() { taken++; return false; }, captureLiveTurn() {}, liveTurnRuns: () => false, liveTurnEnding: () => false, liveTurnVisible: () => false, cutTurns: { pending: () => false }, follow: { pending: () => false } });
  vm.runInContext(functionBlock(source, 'refreshLiveTurn'), c);
  const pending = c.refreshLiveTurn(); if (streaming) { state.streaming = true; c.activeTurns.set('s', {}); }
  release({ ok: true, session: { id: 's', messages: [], todos: [] }, execution: null }); await pending;
  assert.equal(taken, streaming ? 0 : 1);
});

// A switch of thread leaves the list on the left to the receipt of the new connection (presence.ack). No connection, no receipt: then the break itself has to fetch it, once.
test('the list that a switch left to the event stream is fetched when the stream does not come back', () => {
  const listeners = new Map(); let fetched = 0;
  const c = vm.createContext({ onSight() {}, goneElsewhere() {}, askAgain() {}, hear() {}, eventStream: { on(name, fn) { listeners.set(name, fn); }, isConnected: () => true }, EVENT_STREAM_INSTANCE_EVENT: 'server.instance', EVENT_STREAM_LIVE_EVENT: 'thread.live', EVENT_STREAM_ROW_EVENTS: [],
    sessionExecutionNeedsRefresh: false, liveStreamConnected: false, listOwed: false, sessionOpenPending: null, liveTurnVisible: () => false, syncLivePolling() {}, cutTurns: { askAgain() {} }, renderSessions(opts) { if (opts?.refresh !== false) fetched++; } });
  vm.runInContext(functionBlock(source, 'bindLiveEventStream'), c); c.bindLiveEventStream();
  const link = connected => listeners.get('connection')({ connected });
  link(false); link(true); assert.equal(fetched, 0, 'an ordinary break owes nothing');
  c.listOwed = true; link(false); link(true); link(false); assert.equal(fetched, 1, 'fetched once');
  c.listOwed = true; listeners.get('presence.ack')({}); link(false); assert.equal(fetched, 1, 'the receipt has come: the list was fetched with it');
});

// The page of thread A whose Stop is on its way. `writes`: how often anything was written on it (the state of the turn, a line, the end of its stream).
function stopping(session) {
  let resolve, reject; const seen = { writes: 0 }, pending = new Promise((yes, no) => { resolve = yes; reject = no; });
  const fx = composer({ api: () => pending, toast() { seen.writes++; }, engineLabel: () => 'E' });
  fx.document.querySelector = name => (name === '#modelChip .mc-dot' ? { set className(_) { seen.writes++; } } : null);
  Object.assign(fx.state, session);
  return { ...fx, resolve, reject, seen };
}
for (const outcome of ['success', 'failure']) for (const owned of [false, true]) test(`late ${outcome} stop receipt cannot change B after ${owned ? 'owned' : 'background'} A`, async () => {
  const a = { serverInstanceId: 'epoch-A', driverRunId: 'A', phase: 'running' };
  const b = { serverInstanceId: 'epoch-A', driverRunId: 'B', phase: 'running' };
  const { state, runtime, resolve, reject, seen } = stopping({ currentSession: { id: 's' }, sessionExecution: { sessionId: 's', execution: a } }), { activeTurns } = runtime;
  if (owned) activeTurns.set('s', { execution: a, abort: { abort() { seen.writes++; } } });
  const done = runtime.stopTurn();
  state.sessionExecution.execution = b;
  if (owned) activeTurns.set('s', { execution: b });
  if (outcome === 'success') resolve({ ok: true, stopped: true });
  else reject(Object.assign(new Error('rejected'), { status: 409 }));
  await done;
  assert.equal(seen.writes, 0);
});
test('same driver phase changes preserve receipt ownership; epoch invalidation removes it', async () => {
  for (const invalidate of [false, true]) {
    const { state, runtime, resolve, seen } = stopping({ currentSession: { id: 's' }, sessionExecution: { sessionId: 's', execution: { serverInstanceId: 'epoch', driverRunId: 'A', phase: 'queued' } } });
    const done = runtime.stopTurn();
    if (invalidate) state.sessionExecution = undefined;
    else state.sessionExecution.execution.phase = 'running';
    resolve({ ok: true, stopped: true }); await done;
    assert.equal(seen.writes, invalidate ? 0 : 1);
  }
});

// The server says `live` also while only agents of a finished turn work. Then the finished thread is what there is to see.
test('the turn is over but its agents work: the answer is read once, not again and again, and once more when they are done', async () => {
  const running = { execution: { serverInstanceId: 'i', driverRunId: 'r' }, resumable: { live: true } }, agents = { execution: null, resumable: { live: true } }, idle = { execution: null, resumable: { live: false, dangling: true } };
  for (const failing of [false, true]) {
    const { c, state } = fixture(); let now = running, broken = failing; const reads = [], cards = [], drawn = [], banners = [];
    Object.assign(c, { liveTurnCardEls: null, liveTurnSessionId: '', liveTurnTail: null, liveTurnNarrative: null, liveTurnLive: false, liveTurnEnding: () => false, cutTurns: { pending: () => false, read() {} }, validExecutionSnapshot: value => value === null || Boolean(value?.driverRunId), wordsSeen() {}, rememberMessagesStamp() {}, updateSendBtn() {},
      follow: { looks: [], look(id, live) { this.looks.push(live); }, pending: () => false }, paintLiveTurnCard: () => { cards.push(now); return true; }, renderCurrentSession: () => drawn.push(state.currentSession.messages[0]), renderResumeBanner: () => banners.push(state.resumable?.dangling === true),
      api: async url => { if (url.endsWith('?view=live')) return { ok: true, view: 'live', session: { id: 's' }, ...now }; reads.push(now); if (broken) { broken = false; throw Error('unreadable'); } return { ok: true, session: { id: 's', messages: ['finished ' + (now === agents ? 1 : 2)] }, ...now }; } });
    vm.runInContext(['liveTurnVisible', 'liveTurnRuns', 'captureLiveTurn', 'refreshLiveTurn'].map(name => functionBlock(source, name)).join('\n'), c);
    for (now of [running, running, agents, agents, agents, idle, idle]) await c.refreshLiveTurn();
    assert.deepEqual(reads, [agents, idle], 'when the turn ends, and when the agents are done'); assert.equal(cards.length, 2, 'the card of a running turn');
    assert.deepEqual(drawn, failing ? ['finished 2'] : ['finished 1', 'finished 2']); assert.equal(banners.at(-1), true, 'what was not finished can be continued'); assert.deepEqual(c.follow.looks, [true, true, false, false, false, false, false]);
  }
});

// The stream of a turn of this page has broken off (Stop, network). Its card stays until the thread has the answer, then the answer
// takes its place, once. The whole thing with a page and a server: turn-drawn-once.browser.e2e.js.
test('a turn that was cut off: its card stands until its answer is in the thread, and no longer', async () => {
  const { turnIsStored } = await import(require('node:url').pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/turn-narrative.js')).href);
  const run = phase => ({ serverInstanceId: 'i', driverRunId: 'r', phase }), asked = { role: 'user', content: 'do it', turnSeq: 2 }, answer = { role: 'assistant', turnSeq: 2 };
  const ending = { execution: run('stopping'), resumable: { live: true } }, agents = { execution: null, resumable: { live: true } }, over = { execution: null, resumable: { live: false } };
  const turn = { message: 'do it', initialTurnSeq: 1, execution: run('running'), landed: true, live: { narrative: { isConnected: true } } };
  // The lines with which the workbench ties it to its own variables.
  const wiring = source.slice(source.indexOf('const cutTurns = createCutTurns('), source.indexOf('// 有没有一个还会说话的回合')).replace('const cutTurns', 'var cutTurns').replace('const liveTurnEnding', 'var liveTurnEnding'), cuts = c => c.cutTurns;
  const round = [{ role: 'user', content: 'go on', turnSeq: 3, source: 'mission-driver' }, { role: 'assistant', turnSeq: 3 }], later = { role: 'user', content: 'something else', turnSeq: 3 };
  // What the server says, one after the other; the thread it then has; [redraws, the card still stands at the end].
  for (const [name, says, messages, expected] of [
    ['stopped, slowly', [ending, ending, over, over], [asked, answer], [1, false]],
    ['stopped, its agents work on', [ending, agents, agents], [asked, answer], [1, false]],
    ['over before anybody asked', [over], [asked, answer], [1, false]],
    ['the server was gone, the answer with it', [over, over], [asked], [1, true]],
    ['the sentence was taken back', [over], [], [1, false]],
    ['the second round of the run went with the server', [over], [asked, answer, round[0]], [1, true]],
    ['both rounds are there', [over], [asked, answer, ...round], [1, false]],
    ['another turn came after it and went with the server', [over], [asked, answer, later], [1, false]],
  ]) {
    const { c, state } = fixture(); let now = null, drawn = 0; const shown = { id: 's', turnSeq: 1, messages: [] }; state.currentSession = shown;
    const refreshed = [];
    Object.assign(c, { liveTurnCardEls: null, liveTurnSessionId: '', liveTurnTail: null, liveTurnNarrative: null, liveTurnLive: false, validExecutionSnapshot: value => value === null || Boolean(value?.driverRunId), wordsSeen() {}, rememberMessagesStamp() {}, updateSendBtn() {}, turnIsStored,
      follow: { looks: 0, look(id, live) { if (live) this.looks += 1; }, pending: () => false }, paintLiveTurnCard: () => { throw Error('no card of a running turn'); }, renderCurrentSession: () => { drawn += 1; }, renderResumeBanner() {}, pushLiveTurn() {},
      refreshToolPane: quiet => refreshed.push([quiet, now, state.currentSession.messages]),
      api: async url => ({ ok: true, ...(url.endsWith('?view=live') ? { view: 'live', session: { id: 's' } } : { session: { id: 's', turnSeq: 2, messages } }), ...now }) });
    vm.runInContext(['createCutTurns', 'liveTurnVisible', 'liveTurnRuns', 'captureLiveTurn', 'refreshLiveTurn'].map(name => functionBlock(source, name).replace('export ', '')).join('\n') + '\n' + wiring, c);
    cuts(c).cut('s', turn); assert.equal(cuts(c).shell(shown), turn, name + ': the page does not have the sentence yet, the card stays');
    const known = state.sessionExecution; state.sessionExecution = undefined; assert.equal(cuts(c).shell(shown), turn, name + ': another server is there and was not asked yet'); state.sessionExecution = known;
    for (now of says) { await c.refreshLiveTurn(); if (now === ending) assert.deepEqual([drawn, cuts(c).shell(state.currentSession) === turn, state.sessionRelay], [0, true, null], name + ': nothing moves while it ends'); }
    assert.deepEqual([drawn, cuts(c).shell(state.currentSession) === turn], expected, name); assert.equal(c.follow.looks, 0, name + ': it is not shown word by word again');
    assert.deepEqual(refreshed, [[true, says.at(-1), messages]], name + ' refreshes the side once with the finished thread');
  }
  // The next turn of this page: it did not get into the thread, then the one before is asked for again; or it has ended well before
  // anybody asked, then the thread is new and both are drawn from it.
  let drawn = 0, looked = 0, live = null; const state = { currentSession: { id: 's', turnSeq: 1, messages: [] } }, c = vm.createContext({ turnIsStored });
  vm.runInContext(functionBlock(source, 'createCutTurns').replace('export ', ''), c);
  const two = c.createCutTurns({ state, runs: () => false, silent: () => true, ask: () => { looked += 1; }, draw: () => { drawn += 1; }, assume: (id, on) => { live = on; } });
  two.cut('s', turn); two.cut('s', { ...turn, landed: false }); assert.deepEqual([looked, two.pending('s'), two.pending('other'), drawn, live], [2, true, false, 0, true]);
  const ended = { ...turn, initialTurnSeq: 2, ended: true };
  state.currentSession = { id: 's', turnSeq: 3, messages: [asked, answer, ...round] };
  two.cut('s', ended); two.askAgain(); assert.deepEqual([looked, drawn, two.pending(), live, two.shell(state.currentSession)], [2, 1, false, false, null]);
  two.cut('s', { ...ended, initialTurnSeq: 3 }); assert.equal(drawn, 1, 'an earlier answer cannot stand in for this turn');
});
