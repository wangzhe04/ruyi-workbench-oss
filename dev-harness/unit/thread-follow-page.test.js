'use strict';
// The page's half of following a turn (public/js/thread-follow.js) and the lines it shares with the other long connections
// (long-connections.js), without a browser: streams, locks and the drawing are fakes. The real thing: thread-follow.browser.e2e.js.
const { test } = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { pathToFileURL } = require('node:url');
const js = name => import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js', name)).href);
const tick = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise(go => setImmediate(go)); };

// A stream whose lines the test sends. `opened` counts the requests.
function service() {
  const all = [];
  const open = (id, signal) => {
    const queue = []; let wake = null, over = false, broke = null;
    const one = { id, signal, send: (...events) => { queue.push(events.map(event => JSON.stringify({ ...event, ts: '2026-01-01T00:00:00.000Z' }) + '\n').join('')); wake?.(); }, end: () => { over = true; wake?.(); }, fail: () => { broke = new Error('network'); wake?.(); } };
    signal.addEventListener('abort', () => { broke = Object.assign(new Error('aborted'), { name: 'AbortError' }); wake?.(); });
    const reader = { read: async () => { for (;;) { if (queue.length) return { done: false, value: new TextEncoder().encode(queue.shift()) }; if (broke) throw broke; if (over) return { done: true }; await new Promise(go => { wake = go; }); } } };
    all.push(one);
    return one.answer ? one.answer : service.next ? service.next(one, reader) : Promise.resolve({ status: 200, body: { getReader: () => reader } });
  };
  return { all, open };
}
const HEAD = { type: 'follow', turnSeq: 2, startedAt: '2026-01-01T00:00:00.000Z', execution: { driverRunId: 'r' }, dropped: 0 }, LIVE = { type: 'follow_live' };

async function page(more = {}) {
  const { createThreadFollow } = await js('thread-follow.js'), net = service(), doc = Object.assign(new EventTarget(), { hidden: false }), timers = [];
  const f = { net, doc, timers, state: { currentSession: { id: 'A', messages: [] } }, activeTurns: new Map(), drawn: [], did: [], stored: { turnSeq: 2, messages: [{ role: 'user', content: 'hello', turnSeq: 2 }] }, accepted: undefined, reads: 0 };
  f.follow = createThreadFollow({ state: f.state, activeTurns: f.activeTurns, open: net.open, documentRef: doc, later: (run, ms) => { timers.push({ run, ms }); },
    read: async id => { f.reads += 1; if (f.hold) await f.hold; if (!f.stored) throw new Error('unreadable'); return { session: { id, ...f.stored }, accepted: f.accepted }; },
    draw: { rememberTurnLine: (turn, line) => { turn.eventLines.push(line); turn.eventTimes.push(1); }, handleStreamLine: (line, live, main, id) => f.drawn.push([id, JSON.parse(line).text || JSON.parse(line).type]), settleTurn: () => f.did.push('settle'), disposeLive: () => f.did.push('dispose'), finalizeLive: () => f.did.push('finalize'), showWaiting: said => { f.shown = said; }, takeOwnSaid: since => (f.own || []).filter(said => said.ts >= since) },
    mount: id => { const turn = f.activeTurns.get(id); turn.live = {}; turn.main = {}; for (const line of turn.eventLines) f.drawn.push([id, JSON.parse(line).text || JSON.parse(line).type]); }, render: () => f.did.push('render'), sync() {}, note: () => f.did.push('note'),
    refresh: async id => { f.did.push('refresh ' + id); }, userRow: message => message, ...more });
  f.limit = () => timers.filter(timer => timer.ms > 1000).forEach(timer => timer.run());
  return f;
}
const text = value => ({ type: 'assistant_delta', text: value });

test('what was said so far is drawn in one go, then line by line; at the end the finished thread is read', async () => {
  const f = await page(); f.follow.look('A', true); await tick(); assert.equal(f.follow.pending('A'), true);
  f.net.all[0].send(HEAD, text('one')); await tick(); assert.deepEqual(f.drawn, [], 'not before all of it is there'); f.net.all[0].send(LIVE); await tick(); assert.equal(f.follow.pending('A'), false);
  f.limit(); f.net.all[0].send(text('two')); await tick(); assert.deepEqual(f.drawn.map(row => row[1]), ['one', 'two']); assert.equal(f.activeTurns.get('A').execution.driverRunId, 'r');
  f.net.all[0].end(); await tick(); assert.deepEqual(f.did, ['render', 'finalize', 'settle', 'refresh A']); assert.equal(f.activeTurns.size, 0);
});

test('whoever reads further up stays there; at the end the turn is followed again', async () => {
  const f = await page({ place: () => { f.did.push('place'); return () => f.did.push('stay'); }, mount: id => { const turn = f.activeTurns.get(id); turn.live = {}; turn.main = {}; f.did.push('mount'); } });
  f.follow.look('A', true); await tick(); f.net.all[0].send(HEAD, LIVE); await tick(); assert.deepEqual(f.did, ['place', 'render', 'mount', 'stay'], 'taken before anything is drawn, given back after all of it');
  f.doc.hidden = true; f.doc.dispatchEvent(new Event('visibilitychange')); f.doc.hidden = false; f.doc.dispatchEvent(new Event('visibilitychange')); f.did.length = 0;
  f.follow.look('A', true); await tick(); f.net.all[1].send(HEAD, LIVE); await tick(); assert.deepEqual(f.did, ['place', 'render', 'mount', 'stay'], 'back from a hidden window');
});

test('identical interjections with different files keep the right place while the transcript loads', async () => {
  const waiting = id => ({ text: 'read', files: [{ id, name: 'doc.txt' }] });
  const f = await page(); let go;
  f.hold = new Promise(resolve => { go = resolve; });
  f.follow.look('A', true); await tick();
  f.net.all[0].send({ ...HEAD, waiting: [waiting('a'), waiting('b')] }, LIVE, { type: 'steered', text: 'read', attachments: waiting('b').files });
  await tick();
  f.own = [{ ...waiting('c'), ts: Date.now() + 5 }]; go(); await tick();
  assert.deepEqual(f.shown, [waiting('a'), f.own[0]]);
  f.net.all[0].end(); await tick();
});

test('an unreadable attachment leaves only the delivered text when the waiting entry is unambiguous', async () => {
  const a = { text: 'read', files: [{ id: 'a', name: 'image.png' }] }, b = { text: 'read', files: [{ id: 'b', name: 'image.png' }] };
  const plain = { text: 'read', files: [] }, delivered = { type: 'steered', text: 'read' };
  async function remaining(waiting, ...events) {
    const f = await page(); let go;
    f.hold = new Promise(resolve => { go = resolve; });
    f.follow.look('A', true); await tick();
    f.net.all[0].send({ ...HEAD, waiting }, LIVE, ...events); await tick();
    go(); await tick();
    assert.deepEqual(f.drawn, events.map(() => ['A', 'read']));
    f.net.all[0].end(); await tick();
    return f.shown || [];
  }
  assert.deepEqual(await remaining([a], delivered), []);
  assert.deepEqual(await remaining([a, plain], delivered), [a]);
  assert.deepEqual(await remaining([a, b], delivered), [a, b]);
  assert.deepEqual(await remaining([a, b], delivered, delivered), []);
  assert.deepEqual(await remaining([a, b, { ...a, text: 'other' }], delivered, delivered), [{ ...a, text: 'other' }]);
  assert.deepEqual(await remaining([a, b], delivered, { ...delivered, attachments: b.files }), []);
  assert.deepEqual(await remaining([a], { ...delivered, attachments: b.files }), [a]);
});

test('sentences that were added and are not read yet stand there again; one that was read meanwhile does not stand there as waiting', async () => {
  const waits = ['And the table?', 'Same words.', 'Same words.'].map((text, i) => ({ text, files: [], steerId: 'q' + i })), read = (text, steerId) => ({ type: 'steered', text, steerId });
  const f = await page(); f.shown = []; f.follow.look('A', true); await tick();
  let go; const slow = new Promise(done => { go = done; }), stored = f.stored; f.stored = null; f.hold = slow;
  f.net.all[0].send({ ...HEAD, waiting: waits }, read('Same words.', 'old'), LIVE, read('Same words.', 'q1')); await tick(); f.stored = stored; go(); await tick();
  assert.deepEqual(f.shown.map(said => said.text), ['And the table?', 'Same words.'], 'the one before the line `follow_live` was read before the list was made');
  // Sent by this page while the thread was still being read: not in the list of the first line, unless it was there by then.
  const h = await page(); h.shown = []; h.follow.look('A', true); await tick(); let on; h.hold = new Promise(done => { on = done; }); h.net.all[0].send({ ...HEAD, waiting: waits.slice(0, 1) }, LIVE, read('Read already.', 'read')); await tick();
  h.own = [{ text: 'Long ago.', ts: 0 }, ...[['Just now.', 'new'], ['And the table?', 'q0'], ['Read already.', 'read']].map(([text, steerId]) => ({ text, steerId, ts: Date.now() + 5 }))]; on(); await tick(); assert.deepEqual(h.shown.map(said => said.text), ['And the table?', 'Just now.']);
  const g = await page(); g.shown = []; g.follow.look('A', true); await tick(); g.net.all[0].send(HEAD, LIVE); await tick(); assert.deepEqual(g.shown, []);
});

test('the follow list overlaps local receipts and live echoes by send ID even with identical files', async () => {
  const f = await page(), item = (id, steerId) => ({ text: 'same', steerId, files: [{ id, name: 'report.pdf' }] });
  let go; f.hold = new Promise(resolve => { go = resolve; });
  f.follow.look('A', true); await tick();
  f.net.all[0].send({ ...HEAD, waiting: [item('a', 'q0')] }, LIVE, { type: 'steered', text: 'same', attachments: item('b').files, steerId: 'q2' }); await tick();
  f.own = ['a', 'a', 'b', 'c'].map((id, i) => ({ ...item(id, 'q' + i), ts: Date.now() + 5 }));
  go(); await tick();
  assert.deepEqual(f.shown?.map(row => row.files[0].id), ['a', 'a', 'c']);
});

test('follow keeps identical attachment messages distinct across the initial read', async () => {
  const f = await page(), row = queueId => ({ queueId, text: 'same', files: [{ id: 'f', name: 'a.txt' }] });
  f.follow.look('A', true); await tick();
  let resume; f.hold = new Promise(done => { resume = done; });
  f.net.all[0].send({ ...HEAD, waiting: [row('one'), row('two')] }, LIVE, { type: 'steered', text: 'same', queueId: 'two' });
  await tick(); f.own = ['one', 'three'].map(id => ({ ...row(id), ts: Date.now() + 5 })); resume(); await tick();
  assert.deepEqual(f.shown.map(said => said.queueId), ['one', 'three']);
});

test('an opening that hangs, a thread that cannot be read: the snapshot comes back, and it is not tried again at once', async () => {
  for (const way of ['no answer', 'unreadable', 'no such route']) {
    const f = await page(); if (way === 'unreadable') f.stored = null; service.next = way === 'no answer' ? () => new Promise(() => {}) : way === 'no such route' ? () => Promise.resolve({ status: 503 }) : null;
    try {
      f.follow.look('A', true); await tick(); if (way === 'no answer') { assert.equal(f.follow.pending('A'), true); f.limit(); } if (way === 'unreadable') f.net.all[0].send(HEAD, LIVE); await tick();
      assert.equal(f.follow.pending('A'), false, way); assert.deepEqual([f.did.filter(step => step.startsWith('refresh')), f.activeTurns.size], [['refresh A'], 0], way);
      f.follow.look('A', true); await tick(); assert.equal(f.net.all.length, 1, way);
    } finally { service.next = null; }
  }
});

test('a broken stream is tried once more from the beginning', async () => {
  const f = await page(); f.follow.look('A', true); await tick(); f.net.all[0].send(HEAD, text('one'), LIVE); await tick(); f.net.all[0].fail(); await tick();
  assert.deepEqual([f.net.all.length, f.did.slice(-3)], [2, ['finalize', 'dispose', 'settle']], 'what was drawn is brought to an end and stands there meanwhile'); f.net.all[1].send(HEAD, text('one'), text('two'), LIVE); await tick(); assert.deepEqual(f.drawn.map(row => row[1]), ['one', 'one', 'two']); f.net.all[1].fail(); await tick(); assert.deepEqual([f.net.all.length, f.activeTurns.size, f.did.at(-1)], [2, 0, 'refresh A']);
});

test('the second try has a limit of its own', async () => {
  const f = await page(); f.follow.look('A', true); await tick(); f.net.all[0].send(HEAD, LIVE); await tick(); f.limit(); assert.equal(f.activeTurns.size, 1, 'it was drawn in time');
  service.next = () => new Promise(() => {}); try { f.net.all[0].fail(); await tick(); assert.equal(f.net.all.length, 2); f.limit(); await tick(); assert.deepEqual([f.follow.pending('A'), f.activeTurns.size, f.did.at(-1)], [false, 0, 'refresh A']); } finally { service.next = null; }
});

test('another thread comes in front, a turn of this page begins, nobody sees it: nothing is drawn into the wrong place', async () => {
  let f = await page(); f.follow.look('A', true); await tick(); f.net.all[0].send(HEAD, LIVE); await tick();
  f.state.currentSession = { id: 'B', messages: [] }; f.net.all[0].send(text('late')); await tick(); assert.deepEqual(f.drawn, []); f.doc.dispatchEvent(new Event('ruyi:thread-shown')); assert.deepEqual([f.net.all[0].signal.aborted, f.activeTurns.size], [true, 0]);
  f = await page(); f.follow.look('A', true); await tick(); f.net.all[0].send(HEAD, LIVE); await tick(); const own = { own: true }; f.activeTurns.set('A', own); f.net.all[0].send(text('x')); await tick(); f.net.all[0].end(); await tick();
  assert.deepEqual([f.drawn, f.activeTurns.get('A') === own, f.did.includes('finalize'), f.did.includes('settle')], [[], true, true, false]);
  f = await page(); f.follow.look('A', true); await tick(); f.net.all[0].send(HEAD, LIVE); await tick(); f.doc.hidden = true; f.doc.dispatchEvent(new Event('visibilitychange')); assert.equal(f.net.all[0].signal.aborted, true); f.follow.look('A', true); assert.equal(f.net.all.length, 1, 'not while it is hidden');
  f.doc.hidden = false; f.doc.dispatchEvent(new Event('visibilitychange')); assert.equal(f.did.at(-1), 'refresh A');
});

test('words that wait are drawn until they stand in the thread; a log that has lost its beginning says so', async () => {
  const f = await page(); f.stored = { turnSeq: 1, messages: [] }; f.accepted = [{ text: 'waits', files: ['a.txt'] }]; f.follow.look('A', true); await tick(); f.net.all[0].send({ ...HEAD, dropped: 3 }, LIVE); await tick();
  assert.deepEqual([f.activeTurns.get('A').optimisticUserRow.content, f.did.includes('note')], ['waits', true]); f.stored = { turnSeq: 2, messages: [{ role: 'user', content: 'waits', turnSeq: 2 }] }; f.net.all[0].send(text('one')); await tick();
  assert.deepEqual([f.activeTurns.get('A').optimisticUserRow, f.state.currentSession.messages.length, f.reads], [null, 1, 2]); f.net.all[0].send(text('two')); await tick(); assert.equal(f.reads, 2);
  // A turn that fails before its first word: the reason is the sign.
  const g = await page(); g.stored = { turnSeq: 1, messages: [] }; g.accepted = [{ text: 'waits' }]; g.follow.look('A', true); await tick(); g.net.all[0].send(HEAD, LIVE); await tick(); g.stored = f.stored; g.net.all[0].send({ type: 'turn_failed', error: 'HTTP 401' }); await tick();
  assert.deepEqual([g.activeTurns.get('A').optimisticUserRow, g.state.currentSession.messages.length, g.reads], [null, 1, 2]);
});

test('a turn that is over before it was drawn is not drawn any more; one that is drawn ends with its stream', async () => {
  let f = await page(), go; f.hold = new Promise(done => { go = done; }); f.follow.look('A', true); await tick(); f.net.all[0].send(HEAD, text('one'), LIVE); await tick(); assert.equal(f.reads, 1);
  f.follow.look('A', false); assert.deepEqual([f.net.all[0].signal.aborted, f.follow.pending('A')], [true, false]); go(); await tick();
  assert.deepEqual([f.drawn, f.did, f.activeTurns.size, f.state.currentSession.messages], [[], [], 0, []], 'the thread that was read before the end does not replace the one read after it');
  f = await page(); f.follow.look('A', true); await tick(); f.net.all[0].send(HEAD, text('one'), LIVE); await tick(); f.follow.look('A', false); await tick(); assert.deepEqual([f.net.all[0].signal.aborted, f.activeTurns.size], [false, 1]);
  f.net.all[0].send(text('two')); f.net.all[0].end(); await tick(); assert.deepEqual([f.drawn.map(row => row[1]), f.did.at(-1)], [['one', 'two'], 'refresh A']);
});

test('one turn, one place: while a shell draws it, its stored answer waits; the answers before it and the words of the person stay', async () => {
  const { visibleSessionMessageEntries, turnIsStored } = await js('turn-narrative.js');
  const rows = [['user', 1], ['assistant', 1], ['user', 2], ['assistant', 2], ['user', 3], ['assistant', 3]].map(([role, turnSeq]) => ({ role, turnSeq })), at = (messages, options) => visibleSessionMessageEntries(messages, 0, options).map(row => row.index);
  assert.deepEqual(at(rows, {}), [0, 1, 2, 3, 4, 5]); assert.deepEqual(at(rows, { liveFrom: 0 }), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(at(rows, { hasLiveTurn: true, liveFrom: 3 }), [0, 1, 2, 3, 4]); assert.deepEqual(at(rows, { hasLiveTurn: true, liveFrom: 2 }), [0, 1, 2, 4], 'a run of several rounds is one shell');
  assert.deepEqual(at(rows, { hasLiveTurn: true, liveFrom: 4 }), [0, 1, 2, 3, 4, 5], 'it has not come to the thread yet');
  assert.deepEqual(at([...rows.slice(0, 5), { role: 'assistant', source: 'fallback' }], { hasLiveTurn: true, liveFrom: 3 }), [0, 1, 2, 3, 4], 'an answer without a number');
  assert.deepEqual([turnIsStored(rows, 3), turnIsStored(rows, 4), turnIsStored(rows.slice(0, 5), 3), turnIsStored(rows, 0), turnIsStored(null, 1)], [true, false, false, false, false]);
});

test('the column hears the words of the last stretch and the tool', async () => {
  const { createTailFollow } = await js('thread-follow.js'), net = service(), told = [], timers = [];
  const tail = createTailFollow({ open: net.open, unseen: () => false, documentRef: null, tell: now => told.push([now.text, now.tool]), refresh: async () => {}, later: (run, ms) => timers.push({ run, ms }) }), say = () => timers.splice(0).filter(timer => timer.ms < 1000).forEach(timer => timer.run());
  tail.look('A', true); await tick(); net.all[0].send(HEAD, text('old '), text('words'), LIVE); await tick(); say(); assert.deepEqual(told, [['old words', '']], 'what was said so far is told once');
  net.all[0].send({ type: 'tool_use', name: 'file_read' }, { ...text('of a helper'), subagentId: 'k' }); await tick(); say(); net.all[0].send({ type: 'tool_result' }, text('new'), text(' ones')); await tick(); say();
  assert.deepEqual(told.slice(1), [['old words', 'file_read'], ['new ones', '']]); tail.look('B', true); assert.equal(net.all[0].signal.aborted, true); assert.equal(tail.following('B'), true);
  // Most tools take a few milliseconds, less than the page collects before it tells. They are named as well, for a moment.
  const quick = { type: 'tool_use', name: 'quick' }, done = { type: 'tool_result' }, short = () => timers.splice(0, timers.length).filter(timer => timer.ms < 100 ? (timer.run(), false) : timer.ms < 1000).forEach(timer => timers.push(timer));
  told.length = 0; net.all[1].send(HEAD, quick, done, LIVE); await tick(); short(); assert.deepEqual(told, [['', '']], 'one that was over before this page came is over');
  net.all[1].send(quick, done); await tick(); short(); assert.deepEqual(told.at(-1), ['', 'quick']); say(); say(); assert.deepEqual(told.at(-1), ['', '']);
  net.all[1].send(quick, done, { type: 'tool_use', name: 'long' }); await tick(); short(); say(); say(); assert.deepEqual(told.at(-1), ['', 'long'], 'the end of one takes no name away from the next');
});

test('the column knows whose words it hears: those of a round that is over stay until the next round says something', async () => {
  const { createTailFollow } = await js('thread-follow.js'), net = service(), told = [], timers = [];
  const tail = createTailFollow({ open: net.open, unseen: () => false, documentRef: null, tell: now => told.push([now.turnSeq, now.text]), refresh: async () => {}, later: (run, ms) => timers.push({ run, ms }) }), say = () => timers.splice(0).filter(timer => timer.ms < 1000).forEach(timer => timer.run());
  tail.look('A', true); await tick(); net.all[0].send(HEAD, text('first round'), LIVE); await tick(); say(); net.all[0].send({ type: 'result', subagentId: 'k' }, text('.')); await tick(); say(); assert.deepEqual(told, [[2, 'first round'], [2, 'first round.']]);
  net.all[0].send({ type: 'result', ok: true }, { type: 'turn_summary' }); await tick(); say(); assert.deepEqual(told.at(-1), [2, 'first round.']); net.all[0].send(text('second')); await tick(); say(); assert.deepEqual(told.at(-1), [3, 'second']);
  // The third round fails before its first word. It counts all the same, or the words of the fourth pass for those of an answer that is stored.
  net.all[0].send({ type: 'result', ok: true }, { type: 'turn_failed', error: 'HTTP 500' }, { type: 'result', ok: false }, text('fourth')); await tick(); say(); assert.deepEqual(told.at(-1), [5, 'fourth']);
});

test('four lines for all windows: a turn of one\'s own goes through in any case, a followed one only if a line is free', async () => {
  const { createLongConnections } = await js('long-connections.js'), taken = new Set();
  const locks = { request: async (name, options, use) => { if (taken.has(name)) return use(null); taken.add(name); try { return await use({ name }); } finally { taken.delete(name); } } };
  const windows = [1, 2, 3].map(() => createLongConnections({ locks })), back = windows.map(one => one.hold()); await tick(); assert.equal(taken.size, 3);
  let done; const work = windows[0].run(() => new Promise(go => { done = go; })); await tick(); assert.equal(taken.size, 4); assert.equal(await windows[1].run(async () => 'over'), 'none', 'no fifth one is opened to look at a turn');
  const own = windows[1].hold(); await tick(); assert.equal(typeof own, 'function'); own(); done('over'); assert.equal(await work, 'over'); await tick(); assert.equal(taken.size, 3); assert.equal(await windows[1].run(async () => 'over'), 'over');
  back.forEach(give => give()); await tick(); assert.equal(taken.size, 0); assert.equal(await createLongConnections({ locks: null }).run(async () => 'over'), 'over');
});
