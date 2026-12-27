'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { fixture, deferred } = require('../lib/composer-race-fixture');
const { appWiring } = require('../lib/app-wiring');
const tick = () => new Promise(resolve => setImmediate(resolve));

test('failed skill save while synchronizing the context window stops send and preserves the draft', async () => {
  let saving = true;
  const fx = fixture({ waitForSkillSelection: async () => !saving });
  fx.choose('A');
  fx.preflight = deferred();
  fx.send('keep this draft');
  saving = false; // the failed save has left the queue by the time preflight settles
  fx.preflight.resolve();
  await tick();
  assert.equal(fx.streams.length, 0);
  assert.equal(fx.nodes.promptInput.value, 'keep this draft');
});

for (const reply of ['success', 'failure', 'no-live', 'network']) {
  for (const back of [false, true]) {
    test(`steer ${reply}: A→B${back ? '→A' : ''} keeps new draft and never paints/retries old request`, async () => {
      const fx = fixture();
      const pending = fx.send('A original');
      await tick(); // The image-preparation boundary completes before the steer request.
      fx.choose('B'); if (back) fx.choose('A');
      fx.nodes.promptInput.value = 'new draft';
      if (reply === 'network') fx.response.reject(new TypeError('Failed to fetch'));
      else if (reply === 'failure') fx.response.reject(Object.assign(new Error('full'), { code: 'steer.queue_full' }));
      else fx.response.resolve(reply === 'success' ? { ok: true, channel: 'steer', queued: 1 } : { ok: true, channel: 'turn', started: false });
      await pending;
      assert.equal(fx.calls[0].body.sessionId, 'A');
      assert.equal(fx.nodes.promptInput.value, 'new draft');
      assert.equal(fx.nodes.promptInput.events.length, 0);
      assert.equal(fx.rows.length, 0);
      assert.equal(fx.streams.length, 0);
      // 没递进去的要说一声；人已经在别的线程时，说出是哪一条。
      assert.deepEqual(fx.toasts.map(toast => toast[0]), reply === 'success' || reply === 'no-live' ? [] : [back ? 'toast.steerFail' : 'chat.notSentElsewhere']);
      assert.equal(fx.runtime.steerPendingList.length, 0);
    });
  }
}

test('same-session steer success preserves edits and their saved draft', async () => {
  const fx = fixture();
  const pending = fx.send('  original  ');
  fx.nodes.promptInput.value = 'new draft'; fx.store.set('wcw.draft', 'new draft');
  fx.response.resolve({ ok: true, channel: 'steer', queued: 1 }); await pending;
  assert.equal(fx.nodes.promptInput.value, 'new draft');
  assert.equal(fx.store.get('wcw.draft'), 'new draft');
  assert.equal(fx.rows[0].content, 'original');
  assert.deepEqual(fx.nodes.promptInput.events, [{ type: 'ruyi:composer-sent', text: 'original', before: 'new draft', bubbles: true }]);
});

for (const network of [false, true]) {
  test(`same-session ${network ? 'network' : 'business'} failure preserves edits without emitting a sent event`, async () => {
    const fx = fixture(); const pending = fx.send('original');
    fx.nodes.promptInput.value = 'edited';
    if (network) fx.response.reject(new TypeError('Failed to fetch'));
    else fx.response.reject(Object.assign(new Error('full'), { code: 'steer.queue_full' }));
    await pending;
    assert.equal(fx.nodes.promptInput.value, 'edited');
    assert.equal(fx.nodes.promptInput.events.length, 0);
    assert.equal(fx.toasts.length, 1);
    assert.equal(fx.streams.length, 0);
  });
}

for (const changed of [false, true]) {
  test(`the thread is idle after all: captured text becomes a turn, ${changed ? 'preserving edited' : 'consuming unchanged'} draft`, async () => {
    const fx = fixture();
    void fx.send('original');
    if (changed) { fx.nodes.promptInput.value = 'new draft'; fx.store.set('wcw.draft', 'new draft'); }
    fx.response.resolve({ ok: true, channel: 'turn', started: false });
    await tick();
    assert.equal(fx.streams.length, 1);
    assert.deepEqual([fx.calls[0].body.whenIdle, fx.streams[0].body.whenIdle], ['tell', 'stream']);
    assert.equal(fx.streams[0].body.sessionId, 'A');
    assert.equal(fx.streams[0].body.message, 'original');
    assert.equal(fx.nodes.promptInput.value, changed ? 'new draft' : '');
    assert.equal(fx.nodes.promptInput.events.length, 1);
    assert.equal(fx.nodes.promptInput.events[0].text, 'original');
    if (changed) assert.equal(fx.store.get('wcw.draft'), 'new draft');
  });
}

test('successful unchanged steer fires the voice-learning event before clearing', async () => {
  const fx = fixture(); const pending = fx.send('original');
  fx.response.resolve({ ok: true, channel: 'steer', queued: 1 }); await pending;
  assert.deepEqual(fx.nodes.promptInput.events, [{ type: 'ruyi:composer-sent', text: 'original', before: 'original', bubbles: true }]);
  assert.equal(fx.nodes.promptInput.value, '');
  assert.equal(fx.store.has('wcw.draft'), false);
});

test('override steer does not consume or learn the composer draft', async () => {
  const fx = fixture(); fx.nodes.promptInput.value = 'draft';
  const pending = fx.runtime.sendPrompt('override'); fx.response.resolve({ ok: true }); await pending;
  assert.equal(fx.nodes.promptInput.value, 'draft'); assert.equal(fx.nodes.promptInput.events.length, 0);
});

test('steer fallback consumes the normal composer team preference; override turns leave it for the next send', async () => {
  const normal = fixture(); normal.state.config.subagentMaxPerTurn = 1; normal.runtime.toggleAgentTeamTurn();
  void normal.send('original'); normal.response.resolve({ ok: true, channel: 'turn', started: false });
  await tick(); assert.equal(normal.streams[0].body.agentTeam, true);

  const override = fixture(); override.state.config.subagentMaxPerTurn = 1; override.runtime.toggleAgentTeamTurn(); override.state.sessionRelay = null;
  void override.runtime.sendPrompt('/compact'); await tick();
  assert.equal(override.streams[0].body.agentTeam, false);
  override.runtime.activeTurns.clear(); override.state.streaming = false;
  void override.send('normal next'); await tick();
  assert.equal(override.streams[1].body.agentTeam, true);
});

test('clearAll always cancels original session and leaves the new session queue intact', async () => {
  const fx = fixture(); fx.runtime.steerPendingList.push({ text: 'one' }, { text: 'same' });
  const pending = fx.win.cancelSteer('', true);
  fx.choose('B'); const newItem = { text: 'same' }; fx.runtime.steerPendingList.push(newItem);
  fx.response.resolve({ ok: true }); await pending;
  assert.deepEqual(fx.calls.map(call => [call.body.sessionId, call.body.text]), [['A', 'one'], ['A', 'same']]);
  assert.equal(fx.runtime.steerPendingList.length, 1); assert.equal(fx.runtime.steerPendingList[0], newItem);
});

test('single cancellation removes its captured item, not a new equal-text item', async () => {
  const fx = fixture(); fx.runtime.steerPendingList.push({ text: 'same' });
  const pending = fx.win.cancelSteer('same'); fx.choose('B'); fx.choose('A');
  const newItem = { text: 'same' }; fx.runtime.steerPendingList.push(newItem);
  fx.response.resolve({ ok: true }); await pending;
  assert.equal(fx.runtime.steerPendingList[0], newItem);
});

test('normal send preflight also recognizes A→B→A and a selection from empty state', async () => {
  for (const initial of ['A', null]) {
    const fx = fixture(); fx.choose(initial); fx.preflight = deferred();
    const pending = fx.send('original'); fx.choose('B'); if (initial) fx.choose('A');
    fx.preflight.resolve(); await pending;
    assert.equal(fx.streams.length, 0); assert.equal(fx.nodes.promptInput.value, 'original');
  }
});

test('automatic creation superseded by a selection does not send into that selection', async () => {
  const fx = fixture(); fx.choose(null); fx.creation = deferred();
  const pending = fx.send('original'); await tick(); fx.choose('B');
  fx.creation.resolve(null); await pending;
  assert.equal(fx.streams.length, 0); assert.equal(fx.nodes.promptInput.value, 'original');
});

test('a protected image being edited blocks steer without consuming the draft', async () => {
  const fx = fixture();
  fx.state.config.privacyModeV1 = 'basic';
  fx.state.attachments = [{ id: 'image1', name: 'picture.png', imageEditing: true }];
  await fx.send('keep this draft');
  assert.equal(fx.calls.length, 0);
  assert.equal(fx.streams.length, 0);
  assert.equal(fx.nodes.promptInput.value, 'keep this draft');
  assert.equal(fx.state.attachments.length, 1);
  assert.equal(fx.toasts.length, 1);
});

test('selection change during real image preparation prevents the steer request', async () => {
  const imageReply = deferred(), requested = deferred();
  const fx = fixture({ imageApi: () => { requested.resolve(); return imageReply.promise; } });
  fx.state.config.privacyModeV1 = 'basic';
  fx.state.attachments = [{ id: 'image1', name: 'picture.png' }];
  const pending = fx.send('keep this draft');
  await requested.promise;
  fx.choose('B');
  imageReply.resolve({});
  await pending;
  assert.equal(fx.calls.length, 0);
  assert.equal(fx.streams.length, 0);
  assert.equal(fx.nodes.promptInput.value, 'keep this draft');
});

// 155 §3.2 第 4 条:话与附件跟着它们写给的那条线程,不看屏幕上此刻是谁。
const refused = (status, code) => Object.assign(new Error(code), { status, code });
const same = (got, want) => assert.deepEqual(JSON.parse(JSON.stringify(got)), want);
const file = { id: 'f1', name: '说明.txt' };

for (const moved of [false, true]) {
  test(`an accepted steer leaves the draft and the tray of its own thread, ${moved ? 'also when another one is open by then' : 'with the box cleared'}`, async () => {
    const fx = fixture(); fx.state.attachments = [file];
    const pending = fx.send('给 A 的'); await tick();
    if (moved) { fx.choose('B'); fx.nodes.promptInput.value = 'B 的草稿'; }
    fx.response.resolve({ ok: true, channel: 'steer', queued: 1 }); await pending;
    same(fx.gone, [['A', '给 A 的', [file]]]);
    assert.equal(fx.nodes.promptInput.value, moved ? 'B 的草稿' : '');
    assert.equal(fx.rows.length, moved ? 0 : 1);
  });

  test(`a refused turn gives words, files and the team toggle back to its own thread${moved ? ', and says which one' : ''}`, async () => {
    for (const [status, code] of [[409, 'thread.queued'], [409, 'session.turn_busy_elsewhere'], [400, 'request.invalid'], [500, 'whatever'], [403, 'auth.token_invalid']]) {
      const fx = fixture(); fx.choose('A'); fx.state.currentSession.title = '甲线程'; fx.state.attachments = [file];
      fx.state.config.subagentMaxPerTurn = 1; fx.runtime.toggleAgentTeamTurn();
      const pending = fx.send('给 A 的'); await tick();
      assert.equal(fx.streams[0].body.agentTeam, true); assert.equal(fx.streams[0].body.begun, 5, '打的字带着动笔的时候');
      if (moved) { fx.choose('B'); fx.nodes.promptInput.value = 'B 的草稿'; }
      fx.streams[0].reject(refused(status, code)); await pending;
      same(fx.back, [['A', '给 A 的', [file]]]);
      assert.equal(fx.nodes.promptInput.value, moved ? 'B 的草稿' : '', code);
      same(fx.toasts.map(toast => toast[0]), [moved ? 'chat.notSentElsewhere' : code]);
      assert.equal(fx.runtime.activeTurns.size, 0);
      fx.choose('A'); void fx.send('再来一次'); await tick();
      assert.equal(fx.streams[1].body.agentTeam, true, code + ': 「这一回合派小队」还开着');
    }
  });

  test(`the thread was busy after all: the words went in, and are drawn ${moved ? 'only where they belong' : 'once'}`, async () => {
    const fx = fixture(); fx.choose('A');
    const pending = fx.send('给 A 的'); await tick();
    if (moved) fx.choose('B');
    fx.streams[0].resolve({ ok: true, channel: 'steer', queued: 1 }); await pending;
    same(fx.back, []); same(fx.toasts.map(toast => toast[0]), moved ? [] : ['toast.steerQueued']);
  });
}

test('the words of a button say that nobody typed them, and are not put into a draft', async () => {
  const fx = fixture(); void fx.runtime.sendPrompt('请接着做');
  await tick(); assert.equal(fx.calls[0].body.begun, undefined);
  fx.response.resolve({ ok: true, channel: 'turn', started: false }); await tick();
  assert.equal(fx.streams[0].body.begun, undefined);
  fx.streams[0].reject(refused(409, 'thread.waits_answer')); await tick(); await tick();
  same([fx.gone, fx.back, fx.offered], [[], [], [['A', '请接着做', []]]]);
  same(fx.toasts.map(toast => toast[0]), ['thread.waits_answer']);
});

test('no answer at all: the thread itself tells whether the words arrived; if it cannot be read, they are neither lost nor put back twice', async () => {
  for (const [name, stored, back, landed, told] of [['arrived', [{ role: 'user', content: '给 A 的', turnSeq: 1 }], [], 1, []], ['not arrived', [], [['A', '给 A 的', [file]]], 0, ['chat.notSent']]]) {
    const fx = fixture(); fx.choose('A'); fx.state.attachments = [file];
    const pending = fx.send('给 A 的'); await tick(); fx.stored = stored; same(fx.flown.map(row => [row[0], row[1], row[3]]), [['A', '给 A 的', [file]]], 'with its files');
    fx.streams[0].reject(new TypeError('Failed to fetch')); await pending; for (let i = 0; i < 5; i++) await tick();
    same(fx.back, back); same([fx.landed.length, fx.renders], [landed, landed]); same(fx.toasts.map(toast => toast[0]), told, name);
  }
  // The service is away. It may have the words or not: nothing goes into the box, the next look at the thread decides (words-in-flight.js).
  const fx = fixture(); fx.choose('A'); const pending = fx.send('给 A 的'); await tick(); fx.stored = null; fx.streams[0].reject(new TypeError('Failed to fetch')); await pending;
  await new Promise(go => setTimeout(go, 400)); same([fx.back, fx.loosened, fx.toasts], [[], [], []], 'it may be back in a moment');
  fx.ahead = 9000; await new Promise(go => setTimeout(go, 400));
  same([fx.back, fx.landed, fx.loosened], [[], [], [['A', '给 A 的']]]); same(fx.toasts.map(toast => toast[0]), ['chat.sentChecking']); assert.notEqual(fx.drawn[0].removed, true, 'the sentence stays on the screen');
});

test('Stop while the words still wait takes them back, unless they had arrived', async () => {
  for (const arrived of [false, true]) {
    const fx = fixture(); fx.choose('A'); Object.assign(fx.state.currentSession, { turnSeq: 3, messages: [{ role: 'user', content: '早先的', turnSeq: 3 }] });
    const pending = fx.send('给 A 的'); await tick();
    fx.stored = [{ role: 'user', content: '早先的', turnSeq: 3 }, { role: 'user', content: '别处来的一句', turnSeq: 4 }, ...(arrived ? [{ role: 'user', content: '给 A 的', turnSeq: 5 }] : [])];
    let aborted = false; fx.streams[0].signal.addEventListener('abort', () => { aborted = true; fx.streams[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
    if (arrived) fx.busy = { resumable: { live: true } };
    await fx.runtime.stopTurn(); assert.equal(aborted, true); assert.deepEqual(fx.calls, [], '还没有回合，没有什么要服务端停'); await pending; for (let i = 0; i < 5; i++) await tick();
    if (arrived) { fx.busy = {}; await new Promise(go => setTimeout(go, 400)); assert.equal(fx.renders, 1); }
    same(fx.back, arrived ? [] : [['A', '给 A 的', []]]);
    same(fx.toasts.map(toast => toast[0]), [arrived ? 'toast.turnStopped' : 'chat.notSent']); assert.equal(fx.calls.length, arrived ? 1 : 0, '它已经在跑：这时才停得到它');
  }
});

test('while the thread is at work nobody says that the words were not sent: they may be landing at this moment', async () => {
  for (const lands of [true, false]) {
    const fx = fixture(); fx.choose('A'); fx.busy = { resumable: { live: true } };
    const pending = fx.send('给 A 的'); await tick();
    fx.streams[0].signal.addEventListener('abort', () => fx.streams[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    await fx.runtime.stopTurn(); await pending; await new Promise(go => setTimeout(go, 700)); same([fx.back, fx.toasts], [[], []], '还在忙:先不下结论');
    if (lands) fx.stored = [{ role: 'user', content: '给 A 的', turnSeq: 1 }]; else fx.busy = {};
    await new Promise(go => setTimeout(go, 700)); if (lands) { assert.equal(fx.renders, 0, 'the stop is not stored yet'); fx.busy = {}; await new Promise(go => setTimeout(go, 400)); assert.equal(fx.renders, 1); }
    same(fx.back, lands ? [] : [['A', '给 A 的', []]]); same(fx.landed.length > 0, lands); same(fx.toasts.map(toast => toast[0]), [lands ? 'toast.turnStopped' : 'chat.notSent']);
  }
});

test('a thread that waits in the queue takes nothing in: stopped words come back at once', async () => {
  const fx = fixture(); fx.choose('A'); fx.busy = { resumable: { live: true }, relay: { channel: 'queued', wait: { reason: 'slot' } } };
  const pending = fx.send('给 A 的'); await tick(); fx.streams[0].signal.addEventListener('abort', () => fx.streams[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  await fx.runtime.stopTurn(); await pending; for (let i = 0; i < 5; i++) await tick();
  same(fx.back, [['A', '给 A 的', []]]); same(fx.toasts.map(toast => toast[0]), ['chat.notSent']);
});

test('the server has the words and their turn waits in the queue: Stop ends that turn, and nobody says that they were not sent', async () => {
  for (const ended of [true, false]) {
    const fx = fixture(); fx.choose('A'); fx.receipt = ended ? { ok: true, stopped: true, queuedStopped: true } : { ok: false };
    fx.busy = { execution: { serverInstanceId: 's', driverRunId: 'r' }, resumable: { live: true }, relay: { channel: 'queued', wait: { reason: 'slot' } }, accepted: [{ text: '给 A 的', files: [] }] };
    const pending = fx.send('给 A 的'); await tick(); fx.streams[0].signal.addEventListener('abort', () => fx.streams[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    await fx.runtime.stopTurn(); await pending; for (let i = 0; i < 8; i++) await tick();
    same([fx.back, fx.landed], [[], []], 'only the memory of the server has them: they are not let go yet'); same(fx.calls, [{ url: '/api/stop', body: { sessionId: 'A', expectedExecution: { serverInstanceId: 's', driverRunId: 'r' } } }]);
    same(fx.toasts.map(toast => toast[0]), [ended ? 'toast.turnStopped' : 'chat.stopTooLate']);
    fx.busy = {}; fx.stored = [{ role: 'user', content: '给 A 的', turnSeq: 1 }, { role: 'assistant', content: '', source: 'aborted', turnSeq: 1 }]; await new Promise(go => setTimeout(go, 400));
    same([fx.back, fx.landed, fx.renders, fx.calls.length], [[], [['A', '给 A 的']], 1, 1], 'now they stand in the thread');
  }
  // The connection breaks while they wait there. They are on their way, nothing is said; the next look at the thread decides.
  const waits = fixture(); waits.choose('A'); waits.busy = { resumable: { live: true }, relay: { channel: 'queued', wait: { reason: 'slot' } }, accepted: [{ text: '给 A 的', files: [] }] };
  const broken = waits.send('给 A 的'); await tick(); waits.streams[0].reject(new TypeError('Failed to fetch')); await broken; for (let i = 0; i < 5; i++) await tick();
  same([waits.back, waits.landed, waits.loosened, waits.toasts], [[], [], [['A', '给 A 的']], []]);
  // Words of somebody else that wait there are not these.
  const other = fixture(); other.choose('A'); other.busy = { resumable: { live: true }, relay: { channel: 'queued', wait: { reason: 'slot' } }, accepted: [{ text: '别的话', files: [] }] };
  const pending = other.send('给 A 的'); await tick(); other.streams[0].reject(new TypeError('Failed to fetch')); await pending; for (let i = 0; i < 5; i++) await tick();
  same(other.back, [['A', '给 A 的', []]]);
});

const stream = (events, breaks) => { const bytes = new TextEncoder().encode(events.map(event => JSON.stringify(event) + '\n').join('')); let sent = false; return { body: { getReader: () => ({ read: async () => { if (!sent) { sent = true; return { done: false, value: bytes }; } if (breaks) throw new TypeError('network error'); return { done: true }; } }) } }; };
test('the stream breaks: words that an engine has answered are in the thread, the others are looked for', async () => {
  const waiting = [{ type: 'agent_resource', state: 'waiting' }];
  for (const [name, events, stored, back, landed] of [['answered', [{ type: 'assistant_delta', text: 'x' }], [], [], true], ['failed before its first word', [{ type: 'turn_failed', error: 'HTTP 401', errorClass: 'provider_misconfigured' }], [], [], true], ['waiting, and it went on', waiting, [{ role: 'user', content: '给 A 的', turnSeq: 1 }], [], true], ['waiting, and it is gone', waiting, [], [['A', '给 A 的', []]], false]]) {
    const fx = fixture({ handleStreamLine() {} }); fx.choose('A'); const pending = fx.send('给 A 的'); await tick(); fx.stored = stored;
    fx.streams[0].resolve({ stream: stream(events, true) }); await pending; for (let i = 0; i < 8; i++) await tick();
    same(fx.back, back, name); same(fx.landed.length > 0, landed, name);
  }
});

test('the stream ends and the words were never seen in the thread: this page waits no longer, and what the thread says is shown', async () => {
  for (const [returned, gone] of [[[], false], [['给 A 的'], true], [['早先没定论的另一句'], false]]) {
    const fx = fixture({ handleStreamLine() {} }); fx.choose('A'); fx.returned = returned; const pending = fx.send('给 A 的'); await tick();
    fx.streams[0].resolve({ stream: stream([{ type: 'error', error: 'x' }], false) }); await pending; for (let i = 0; i < 5; i++) await tick();
    same(fx.loosened[0], ['A', '给 A 的']); assert.ok(fx.seen.length >= 1); assert.equal(fx.drawn[0].removed === true, gone, 'only when this very sentence is back in the box, the row that looked sent goes away');
  }
});

const abortable = fx => fx.streams[0].signal.addEventListener('abort', () => fx.streams[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
test('Stop, and the sentence is taken back while the turn still ends: it is not put into the box a second time', async () => {
  const fx = fixture(); fx.choose('A'); fx.busy = { resumable: { live: true } }; const pending = fx.send('给 A 的'); await tick(); abortable(fx); fx.stored = [{ role: 'user', content: '给 A 的', turnSeq: 1 }];
  await fx.runtime.stopTurn(); await pending; for (let i = 0; i < 5; i++) await tick(); same(fx.landed, [['A', '给 A 的']]);
  fx.stored = []; fx.busy = {}; await new Promise(go => setTimeout(go, 700)); same([fx.back, fx.loosened], [[], []]); same(fx.toasts.map(toast => toast[0]), ['toast.turnStopped']);
});

test('Stop ends only the turn that carries the sentence', async () => {
  for (const [name, stored, live, calls, told] of [['a turn of somebody else runs by now', [{ role: 'user', content: '给 A 的', turnSeq: 1 }, { role: 'user', content: '别人的', turnSeq: 2 }], true, 0, ['chat.stopTooLate']],
    ['it went into a running turn', [{ role: 'user', content: '给 A 的', turnSeq: 1, steered: true }], true, 0, ['chat.stopTooLate']], ['its turn is over', [{ role: 'user', content: '给 A 的', turnSeq: 1 }], false, 0, []]]) {
    const fx = fixture(); fx.choose('A'); const pending = fx.send('给 A 的'); await tick(); abortable(fx); fx.stored = stored; fx.busy = { resumable: { live } };
    await fx.runtime.stopTurn(); await pending; for (let i = 0; i < 6; i++) await tick(); same([fx.calls.length, fx.back.length], [calls, 0], name); same(fx.toasts.map(toast => toast[0]), told, name); fx.busy = {}; await new Promise(go => setTimeout(go, 350));
  }
});

test('the thread works on and on and shows nothing: typed words stay undecided, the words of a button go back as before', async () => {
  for (const typed of [true, false]) {
    const fx = fixture(); fx.choose('A'); fx.busy = { resumable: { live: true } }; const pending = typed ? fx.send('给 A 的') : fx.runtime.sendPrompt('给 A 的'); await tick(); fx.streams[0].reject(new TypeError('Failed to fetch')); await pending;
    fx.ahead = 9000; await new Promise(go => setTimeout(go, 400));
    same([fx.back, fx.offered.length], [[], typed ? 0 : 1]); same(fx.toasts.map(toast => toast[0]), [typed ? 'chat.sentChecking' : 'chat.sentUnknown']);
  }
});

test('the turn ran and a read after it failed: that is no refusal, the words are not offered again', async () => {
  const fx = fixture({ refreshSessions: async () => { throw refused(503, 'work_data.busy'); } }); fx.choose('A');
  const pending = fx.send('给 A 的'); await tick();
  fx.streams[0].resolve({ stream: { body: { getReader: () => ({ read: async () => ({ done: true }) }) } } }); await pending;
  same(fx.back, []); same(fx.toasts.map(toast => toast[0]), ['toast.error']); same([fx.flown.map(row => row.slice(0, 2)), fx.landed], [[['A', '给 A 的']], []], '流里什么都没有：不当它到了，由线程说'); assert.ok(fx.seen.length >= 1);
});

// 3.2: a backup or a move of the data pauses the program for a moment. What it refuses then reached nobody.
for (const code of ['work_data_setup.busy', 'work_data.maintenance_busy', 'desktop_lifetime.closing', 'thread.waits_permission']) {
  test('a message with a picture that is refused with ' + code + ' comes back whole', async () => {
    const picture = { id: 'file_1', name: 'bild.png', path: 'x' };
    const fx = fixture(); fx.choose('A'); fx.state.attachments = [picture];
    const sent = fx.send('look at this'); await tick(); assert.equal(fx.streams[0].body.attachments.length, 1);
    fx.streams[0].reject(refused(409, code)); await sent;
    same(fx.back, [['A', 'look at this', [picture]]]); assert.equal(fx.paused.length, 1, 'the message box is told, so that it can close'); assert.equal(fx.drawn[0].removed, true, 'the row of what was refused');
    // The same when the words were first meant for a running turn that had just ended.
    const late = fixture(); late.state.attachments = [picture]; const first = late.send('and this'); late.response.resolve({ ok: true, channel: 'turn', started: false }); for (let i = 0; i < 3; i++) await tick();
    late.streams[0].reject(refused(409, code)); await first; same(late.back, [['A', 'and this', [picture]]]);
    // "Retry" on an old message brings its files along, into an empty box only.
    for (const free of [true, false]) {
      const retry = fixture(); retry.choose('A'); retry.free = free; const again = retry.runtime.sendPrompt('once more', { attachments: [picture] }); await tick();
      retry.choose('B'); retry.streams[0].reject(refused(409, code)); await again;
      same([retry.back, retry.offered], [[], [['A', 'once more', [picture]]]]);
      same(retry.toasts.map(toast => toast[0]), [free ? 'chat.notSentElsewhere' : 'chat.buttonNotSentElsewhere'], 'what is said about the box is true');
    }
  });
}

// ── 3.2.1: what the page draws of a turn. The rows need a real (small) tree here: they are looked for and taken away again.
class Row {
  constructor(tag, cls = '', text = '') { this.tag = tag; this.className = cls; this.children = []; this.dataset = {}; this.style = {}; this.said = text; const row = this;
    this.classList = { add: name => { if (!this.classList.contains(name)) this.className += ' ' + name; }, remove: (...names) => { this.className = this.className.split(' ').filter(name => !names.includes(name)).join(' '); }, toggle() {}, contains: name => row.className.split(' ').includes(name) }; }
  get isConnected() { return this.root === true || Boolean(this.parent?.isConnected); }
  get parentNode() { return this.parent || null; }
  get textContent() { return this.said + this.children.map(child => child.textContent || '').join(''); } set textContent(text) { this.said = String(text); this.children = []; }
  get childElementCount() { return this.children.length; }
  append(...rows) { for (const row of rows) { if (row.parent) row.remove(); row.parent = this; this.children.push(row); } } appendChild(row) { this.append(row); return row; }
  replaceChildren(...rows) { for (const row of this.children) row.parent = null; this.children = []; this.append(...rows); }
  replaceWith(row) { this.before(row); this.remove(); }
  before(row) { const all = this.parent.children; row.parent = this.parent; all.splice(all.indexOf(this), 0, row); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(row => row !== this); this.parent = null; }
  closest() { return null; } setAttribute() {} removeAttribute() {} addEventListener() {} matches() { return false; } contains(row) { for (let at = row; at; at = at.parent) if (at === this) return true; return false; }
  all() { return this.children.flatMap(row => row.all ? [row, ...row.all()] : []); }
  querySelectorAll(what) { const own = what.startsWith(':scope > '), name = what.replace(':scope > ', ''); return (own ? this.children : this.all()).filter(row => name === '[data-steered="true"]' ? row.dataset.steered === 'true' : row.classList?.contains(name.slice(1))); }
  querySelector(what) { return this.querySelectorAll(what)[0] || null; }
}
const page = (more = {}) => {
  const el = (tag, cls, text) => new Row(tag, cls, text), tools = [];
  const fx = fixture({ el, messageShell: () => { const row = el('div', 'message'), main = el('div', 'main'); row.append(main); return { row, main }; },
    renderStaticMessage: message => { const row = el('div', 'message user'); row.append(el('div', 'bubble', message.content), el('div', 'msg-actions', 'old')); return row; },
    msgActions: message => el('div', 'msg-actions', 'actions of ' + message.role + ': ' + message.content),
    toolCard: ({ input }) => { tools.push(input.n); return { d: el('details'), status: el('span'), statusbar: el('span'), dur: el('span'), resPre: el('pre') }; }, narrativeToolAnchor: () => 'turn-tool-', toolGroupSummaryText: () => '', renderToolResultInto() {}, renderGitDiffInto() {}, safeStringify: String, turnToolIndexCard: () => null, turnSummaryCard: () => null, ...more });
  const box = fx.nodes.messages = new Row('div', 'messages'); box.root = true; fx.nodes.composerHint = new Row('div');
  const waiting = [], lines = [];
  let steerSeq = 0;
  const next = value => waiting.length ? waiting.shift()(value) : lines.push(value);
  return Object.assign(fx, { box, tools, steers: () => box.querySelectorAll('[data-steered="true"]').map(row => row.querySelector('.bubble').textContent),
    // A turn that this page began and that goes on: say(event) is one line of its stream.
    begin: async words => { fx.choose('A'); fx.turn = fx.send(words); await tick(); await tick(); fx.streams.at(-1).resolve({ stream: { body: { getReader: () => ({ read: () => lines.length ? Promise.resolve(lines.shift()) : new Promise(go => waiting.push(go)) }) } } }); await tick(); },
    say: async event => { next({ done: false, value: new TextEncoder().encode(JSON.stringify(event) + '\n') }); await tick(); await tick(); }, end: async (how = { done: true }) => { next(how); await fx.turn; },
    add: async (words, answer = { ok: true, channel: 'steer', queued: 1, steerId: 's' + ++steerSeq }) => { const sent = fx.send(words); await tick(); fx.response.resolve(answer); fx.response = deferred(); await sent; },
    // Another thread is opened and this one again: the page is drawn anew, as openSession does it.
    away: () => { fx.choose('B'); box.replaceChildren(); }, back: () => { fx.choose('A'); box.replaceChildren(); fx.state.streaming = true; fx.runtime.mountActiveTurn('A'); } });
};
const mouse = { detail: 1 }, keyboard = { detail: 0 };

test('a double click on "add" or on Send does not stop the turn; a later click and the keyboard do', async () => {
  const fx = page(); await fx.begin('write the report'); await fx.say({ type: 'session', execution: { serverInstanceId: 's', driverRunId: 'r' } });
  const button = fx.nodes.sendBtn, stops = () => fx.calls.filter(call => call.url === '/api/stop').length;
  fx.nodes.promptInput.value = 'page 4 too'; fx.runtime.updateSendBtn();
  const sent = button.onclick(mouse); await tick(); fx.response.resolve({ ok: true, channel: 'steer', queued: 1 }); await sent;
  assert.equal(fx.nodes.promptInput.value, ''); button.onclick({ detail: 2 }); await tick(); assert.equal(stops(), 0, 'the second click of the same double click');
  fx.runtime.updateSendBtn(); fx.ahead = 700; button.onclick(mouse); await tick(); assert.equal(stops(), 1, 'the button is still a stop button');
  const idle = page(); idle.choose('A'); idle.nodes.promptInput.value = 'write the report'; idle.runtime.updateSendBtn(); const send = idle.nodes.sendBtn;
  void send.onclick(mouse); await tick(); await tick(); send.onclick({ detail: 2 }); assert.equal(idle.streams[0].signal.aborted, false);
  send.onclick(keyboard); assert.equal(idle.streams[0].signal.aborted, true, 'pressed with the keyboard it stops at once');
});

test('"compact" leaves the files in the tray to the message they were attached for', async () => {
  const fx = fixture({ isProviderMode: () => false, agentCliMeta: () => ({ id: 'claude', nativeCompact: 'slash-command' }) }), file = { id: 'f1', name: 'contract.pdf' };
  fx.choose('A'); fx.state.currentSession.messages = [{ role: 'user', content: 'x', turnSeq: 1 }]; fx.state.attachments = [file];
  await fx.runtime.compactContext(); await tick(); await tick();
  const left = fx.state.attachments.slice(); fx.streams[0].reject(refused(409, 'thread.waits_permission')); await tick(); await tick();   // the turn is over, and the clock of its notice with it
  assert.equal(fx.streams[0].body.message, '/compact'); same([fx.streams[0].body.attachments, left], [[], [file]]);
});

test('an addition that still waits is there again after a look at another thread, until the model has taken it', async () => {
  const fx = page(), file = { id: 'f1', name: 'plan.pdf' }; await fx.begin('make the report'); await fx.say({ type: 'tool_use', id: 't1', name: 'x', input: { n: 1 } });
  await fx.add('leave page 4 out'); fx.state.attachments = [file]; await fx.add('and see the plan');
  same([fx.steers(), fx.runtime.steerPendingList.length], [['leave page 4 out', 'and see the plan'], 2]);
  fx.away(); fx.back();
  same(fx.steers(), ['leave page 4 out', 'and see the plan']); same(fx.runtime.steerPendingList.map(item => item.text), ['leave page 4 out', 'and see the plan']);
  // Taken while this page looks elsewhere: the replay has it, the queue has not.
  fx.away(); await fx.say({ type: 'steered', text: 'leave page 4 out', steerId: 's1' }); fx.back();
  same(fx.steers(), ['leave page 4 out', 'and see the plan']); same(fx.runtime.steerPendingList.map(item => item.text), ['and see the plan']);
  // Sent, and the answer comes when another thread is open.
  const late = fx.send('one more'); await tick(); fx.away(); fx.response.resolve({ ok: true, channel: 'steer', queued: 1 }); await late; fx.back();
  same(fx.steers(), ['leave page 4 out', 'and see the plan', 'one more']);
  await fx.say({ type: 'steered', text: 'and see the plan', attachments: [file], steerId: 's2' }); same(fx.runtime.steerPendingList.map(item => item.text), ['one more']); same(fx.steers().length, 3, 'drawn once');
});

const steerCounts = fx => [fx.steers().length, fx.runtime.activeTurns.get('A').queued.length, fx.runtime.steerPendingList.length, fx.runtime.steeredSeen.length];

async function openingThread(waiting = [], history = [], beforeHeader) {
  const { createThreadFollow } = await import('../../ruyi-workbench/app/public/js/thread-follow.js');
  const fx = page(), read = deferred(), { state, runtime, box } = fx;
  let push;
  const body = new ReadableStream({ start(controller) { push = event => controller.enqueue(new TextEncoder().encode(JSON.stringify(event) + '\n')); } });
  const follow = createThreadFollow({ state, activeTurns: runtime.activeTurns, draw: runtime.followed,
    open: async () => ({ status: 200, body }), read: () => read.promise, later() {}, render: () => box.replaceChildren(),
    mount: runtime.mountActiveTurn, sync: () => { state.streaming = runtime.activeTurns.has('A'); } });
  follow.look('A', true);
  if (beforeHeader) await beforeHeader(fx);
  [{ type: 'follow', turnSeq: 1, waiting }, ...history, { type: 'follow_live' }].forEach(push);
  await tick();
  return Object.assign(fx, { echo: async event => { push(event); await tick(); },
    mount: async () => { read.resolve({ session: { id: 'A', turnSeq: 1, messages: [] } }); await tick(); } });
}

for (const receipt of ['before header', 'during read', 'after mount']) test(`equal send between snapshot and header, receipt ${receipt}`, async () => {
  let sent;
  const reply = async fx => { fx.response.resolve({ channel: 'steer', queued: 2, steerId: 'second' }); await sent; };
  const fx = await openingThread([{ text: 'repeat', files: [], steerId: 'first' }], [], async page => {
    sent = page.send('repeat'); await tick();
    if (receipt === 'before header') { await reply(page); await new Promise(resolve => setTimeout(resolve, 5)); }
  });
  if (receipt === 'during read') await reply(fx);
  await fx.mount();
  if (receipt === 'after mount') await reply(fx);
  same(steerCounts(fx), [2, 2, 2, 2]);
  fx.response = deferred();
  const gone = fx.win.cancelSteer('repeat', false, '', 'second');
  fx.response.resolve({ ok: true }); await gone;
  assert.equal(fx.calls.at(-1).body.steerId, 'second');
  same(fx.runtime.steerPendingList.map(item => item.steerId), ['first']);
  await fx.echo({ type: 'steered', text: 'repeat', steerId: 'first' });
  same(steerCounts(fx), [1, 0, 0, 0]);
});

test('the snapshot can already include the send awaiting its receipt and its full attachment', async () => {
  const file = { id: 'f', name: 'report.pdf', path: 'full' };
  let sent;
  const fx = await openingThread([{ text: 'repeat', files: [{ id: 'f', name: file.name }], steerId: 'same' }], [], async page => {
    page.state.attachments = [file]; sent = page.send('repeat'); await tick();
  });
  await fx.mount();
  fx.response.resolve({ channel: 'steer', queued: 1, steerId: 'same' }); await sent;
  same(steerCounts(fx), [1, 1, 1, 1]);
  same(fx.runtime.steerPendingList[0].files, [file]);
});

test('an equal echo from a different send does not confirm a pending send', async () => {
  const fx = await openingThread(), sent = fx.send('repeat'); await tick();
  await fx.echo({ type: 'steered', text: 'repeat', steerId: 'first' });
  await fx.mount();
  fx.response.resolve({ channel: 'steer', queued: 1, steerId: 'second' }); await sent;
  same(steerCounts(fx), [2, 1, 1, 1]);
});

for (const when of ['before', 'after']) test(`a live echo ${when} follower mount beats the receipt of a send begun during the read`, async () => {
  const fx = await openingThread(), sent = fx.send('repeat'); await tick();
  if (when === 'after') await fx.mount();
  await fx.echo({ type: 'steered', text: 'repeat', steerId: 's1' });
  if (when === 'before') await fx.mount();
  same(fx.steers(), ['repeat']);
  fx.response.resolve({ channel: 'steer', queued: 1, steerId: 's1' }); await sent;
  same(steerCounts(fx), [1, 0, 0, 0]);
});

test('a replayed echo leaves a new equal send waiting after the follower mounts', async () => {
  const echo = { type: 'steered', text: 'repeat', steerId: 'old' }, fx = await openingThread([], [echo]);
  const sent = fx.send(echo.text); await tick(); await fx.mount();
  fx.response.resolve({ channel: 'steer', queued: 1, steerId: 's1' }); await sent;
  same(steerCounts(fx), [2, 1, 1, 1]);
  await fx.echo({ ...echo, steerId: 's1' }); same(steerCounts(fx), [2, 0, 0, 0]);
});

test('two equal receipts during the transcript read keep both rows and withdrawal buttons', async () => {
  const fx = await openingThread();
  await fx.add('repeat'); fx.ahead += 2000; await fx.add('repeat');
  same(fx.steers(), ['repeat', 'repeat']);
  await fx.mount();
  same([fx.steers(), fx.runtime.steerPendingList.length], [['repeat', 'repeat'], 2]);
});

test('a new send after the follow header is distinct from an equal message already queued', async () => {
  const fx = await openingThread([{ text: 'repeat', files: [], steerId: 'old' }]);
  await fx.add('repeat'); await fx.mount();
  same(steerCounts(fx), [2, 2, 2, 2]);
  await fx.echo({ type: 'steered', text: 'repeat', steerId: 'old' });
  same(steerCounts(fx), [2, 1, 1, 1]);
});

test('simultaneous withdrawals reserve separate equal messages even when replies arrive in reverse', async () => {
  const fx = page(); await fx.begin('report');
  await fx.add('repeat'); fx.ahead += 2000; await fx.add('repeat');
  await fx.win.cancelSteer('repeat');
  same(fx.toasts.at(-1), ['toast.steerAmbiguous', 'err']);
  same(steerCounts(fx), [2, 2, 2, 2]);
  const response = fx.response, first = fx.win.cancelSteer('repeat', false, '', 's1');
  fx.response = deferred();
  const second = fx.win.cancelSteer('repeat', false, '', 's2');
  fx.response.resolve({ ok: true }); await second;
  response.resolve({ ok: true }); await first;
  same(steerCounts(fx), [0, 0, 0, 0]);
  fx.away(); fx.back(); same(fx.steers(), []);
});

test('clear all reserves its snapshot and releases failed withdrawals for retry', async () => {
  const fx = page(); await fx.begin('report');
  await fx.add('first'); await fx.add('second');
  const clear = fx.win.cancelSteer('', true), single = fx.win.cancelSteer('second');
  fx.response.resolve({ ok: false }); await Promise.all([clear, single]);
  same(fx.calls.filter(call => call.url === '/api/steer').map(call => call.body.text), ['first', 'second']);
  fx.response = deferred();
  const retry = fx.win.cancelSteer('second'); fx.response.resolve({ ok: true }); await retry;
  same(fx.steers(), ['first']);
});

test('an interjection consumed before its receipt has no queued copy on return', async () => {
  const fx = page(); await fx.begin('report');
  const sent = fx.send('preserve original'); await tick();
  await fx.say({ type: 'steered', text: 'preserve original', steerId: 's1' });
  fx.response.resolve({ channel: 'steer', queued: 1, steerId: 's1' }); await sent;
  const live = steerCounts(fx);
  fx.away(); fx.back();
  same([live, steerCounts(fx)], [[1, 0, 0, 0], [1, 0, 0, 0]]);
});

test('two rapid equal sends keep two rows and consume one queued copy per echo', async () => {
  const fx = page(), echo = { type: 'steered', text: 'repeat' }; await fx.begin('report');
  await fx.add(echo.text); await fx.add(echo.text);
  same(steerCounts(fx), [2, 2, 2, 2]);
  await fx.say({ ...echo, steerId: 's2' }); same(steerCounts(fx), [2, 1, 1, 1]);
  same(fx.runtime.steerPendingList.map(item => item.steerId), ['s1']);
  await fx.say({ ...echo, steerId: 's1' }); same(steerCounts(fx), [2, 0, 0, 0]);
  fx.away(); fx.back(); same(steerCounts(fx), [2, 0, 0, 0]);
});

test('an echo while away takes the queued copy before a matching send awaiting its receipt', async () => {
  const fx = page(), echo = { type: 'steered', text: 'repeat' }; await fx.begin('report');
  await fx.add(echo.text);
  const sent = fx.send(echo.text); await tick(); fx.away(); await fx.say({ ...echo, steerId: 's1' });
  fx.response.resolve({ channel: 'steer', queued: 1, steerId: 's2' }); await sent; fx.back();
  same(steerCounts(fx), [2, 1, 1, 1]);
  await fx.say({ ...echo, steerId: 's2' }); same(steerCounts(fx), [2, 0, 0, 0]);
});

test('an early echo matches the files of the send while its thread is away', async () => {
  const fx = page(), file = { id: 'f', name: 'plan.pdf' }; await fx.begin('report');
  await fx.add('repeat'); fx.state.attachments = [file];
  const sent = fx.send('repeat'); await tick(); fx.away();
  await fx.say({ type: 'steered', text: 'repeat', attachments: [file], steerId: 's2' });
  fx.response.resolve({ channel: 'steer', queued: 1, steerId: 's2' }); await sent; fx.back();
  same(steerCounts(fx), [2, 1, 1, 1]);
  same(fx.runtime.steerPendingList[0].files, []);
});

test('the first equal row confirms and the second can still be withdrawn', async () => {
  const fx = page(); await fx.begin('report');
  await fx.add('repeat'); await fx.add('repeat'); fx.away(); fx.back();
  const [first, second] = fx.box.querySelectorAll('[data-steered="true"]');
  await fx.say({ type: 'steered', text: 'repeat', steerId: 's1' });
  assert.equal(first.querySelector('.steered-badge').textContent, 'chat.steerInjectedBadge');
  const gone = fx.win.cancelSteer('repeat'); fx.response.resolve({ ok: true }); await gone;
  same([first.isConnected, second.isConnected], [true, false]);
  same(steerCounts(fx), [1, 0, 0, 0]);
});

test('a withdrawn addition leaves the conversation and goes back into the box; what the server did not give back stays', async () => {
  const fx = page(), file = { id: 'f1', name: 'plan.pdf' }; await fx.begin('make the report');
  await fx.add('do not touch the budget'); fx.state.attachments = [file]; await fx.add('see the plan');
  let gone = fx.win.cancelSteer(encodeURIComponent('see the plan'), false, fx.runtime.steerPendingList[1].attachmentKey); fx.response.resolve({ ok: true }); fx.response = deferred(); await gone;
  same([fx.steers(), fx.offered], [['do not touch the budget'], [['A', 'see the plan', [file]]]]);
  fx.away(); fx.back(); same(fx.steers(), ['do not touch the budget'], 'not back after a look at another thread either');
  gone = fx.win.cancelSteer('', true); fx.response.resolve({ ok: false, error: 'taken' }); fx.response = deferred(); await gone;
  same([fx.steers(), fx.runtime.steerPendingList.length], [['do not touch the budget'], 1], 'the model has it already');
  gone = fx.win.cancelSteer('', true); fx.response.resolve({ ok: true }); fx.response = deferred(); await gone; same([fx.steers(), fx.runtime.steerPendingList.length, fx.runtime.steeredSeen.length], [[], 0, 0]);
});

test('an addition that is drawn again from the list of the server gives its words back too, and its files only where they are whole', async () => {
  const back = async (fx, at) => { const item = fx.runtime.steerPendingList[at], gone = fx.win.cancelSteer(encodeURIComponent(item.text), false, item.attachmentKey); fx.response.resolve({ ok: true }); fx.response = deferred(); await gone; };
  // After a reload and in a second window: the server names the files. That is enough for the row, not for a new message.
  const fx = page(), named = [{ id: 'f1', name: 'plan.pdf' }]; fx.choose('A'); fx.runtime.followed.showWaiting([{ text: 'leave page 4 out', files: [] }, { text: 'and see the plan', files: named }, { text: 'chat.attachmentOnly', files: named }]);
  same(fx.steers(), ['leave page 4 out', 'and see the plan', 'chat.attachmentOnly']);
  await back(fx, 0); same([fx.offered, fx.toasts], [[['A', 'leave page 4 out', []]], []]);
  await back(fx, 0); same([fx.offered.at(-1), fx.toasts.map(toast => toast[0])], [['A', 'and see the plan', []], ['toast.steerFilesNotBack']], 'a file that would be missing in the message is not offered, and that is said');
  await back(fx, 0); same([fx.offered.at(-1), fx.toasts.length], [['A', '', []], 2], 'the line that names the files is not what the person typed'); same([fx.steers(), fx.runtime.steerPendingList.length], [[], 0]);
  fx.free = false; fx.runtime.followed.showWaiting([{ text: 'and see the plan', files: named }]); await back(fx, 0); same(fx.toasts.length, 2, 'the box was in use: nothing went back into it, so nothing is missing there');
  // The window that sent it, back from being hidden: it still has the whole file. Of another thread it says nothing.
  const own = page(), file = { id: 'f1', name: 'plan.pdf', path: 'C:/data/uploads/f1/plan.pdf', size: 12 }; await own.begin('make the report'); own.state.attachments = [file]; await own.add('and see the plan');
  own.runtime.steerPendingList.length = 0; own.toasts.length = 0; own.box.replaceChildren(); own.runtime.followed.showWaiting([{ text: 'and see the plan', files: named, steerId: 's1' }]);
  await back(own, 0); same([own.offered, own.toasts], [[['A', 'and see the plan', [file]]], []]);
  own.choose('B'); own.runtime.followed.showWaiting([{ text: 'and see the plan', files: named }]); await back(own, 0); same(own.offered.at(-1), ['B', 'and see the plan', []]);
});

test('a turn too long to be replayed whole says so, and is drawn whole when it is done', async () => {
  const fx = page(); fx.stored = [{ role: 'user', content: 'long work', turnSeq: 1 }, { role: 'assistant', content: 'done', turnSeq: 1 }]; await fx.begin('long work');
  const work = async (from, to) => { for (let n = from; n <= to; n++) { await fx.say({ type: 'tool_use', id: 't' + n, name: 'x', input: { n } }); await fx.say({ type: 'tool_result', id: 't' + n, content: 'y'.repeat(300000), isError: true }); } };
  const notes = () => fx.box.querySelectorAll('.msg-note').map(row => row.textContent);
  await work(1, 3); fx.away(); fx.back(); same(notes(), [], 'still whole');
  await work(4, 9); fx.away(); fx.tools.length = 0; fx.back(); assert.ok(fx.tools[0] > 1); same(notes(), ['chat.liveTurn.truncated']);
  fx.renders = 0; await fx.end(); assert.equal(fx.renders, 1);
});

test('an answer that has just arrived has its buttons, also after a stop, and only its own', async () => {
  const fx = page(); fx.stored = [{ role: 'user', content: 'before', turnSeq: 1 }, { role: 'assistant', content: 'old answer', turnSeq: 1 }, { role: 'user', content: 'question', turnSeq: 2 }, { role: 'assistant', content: 'the answer', turnSeq: 2 }];
  await fx.begin('question'); await fx.end();
  same(fx.box.querySelectorAll('.msg-actions').map(row => row.textContent), ['actions of user: question', 'actions of assistant: the answer']);
  const stopped = page(); stopped.stored = fx.stored; await stopped.begin('question'); await stopped.end(Promise.reject(Object.assign(new Error('stopped'), { name: 'AbortError' }))); await tick(); await tick();
  same(stopped.box.querySelectorAll('.msg-actions').map(row => row.textContent), ['actions of user: question', 'actions of assistant: the answer']);
  const none = page(); none.stored = fx.stored.slice(0, 3); await none.begin('question'); await none.end();
  same(none.box.querySelectorAll('.msg-actions').map(row => row.textContent), ['actions of user: question'], 'no answer of this turn: not the one before it');
  // The same words as last time, and the thread that was read does not have them yet.
  const again = page(); again.stored = fx.stored; const choose = again.choose; again.choose = id => { choose(id); if (id) again.state.currentSession.turnSeq = 2; };
  await again.begin('question'); await again.end(); assert.ok(!again.box.querySelectorAll('.msg-actions').some(row => row.textContent.includes('the answer')));
});

// The real copy of a message: privacy-export.js on disclosure-source.js, with a clipboard and a server that answer.
function copier(state) {
  const source = ['disclosure-source.js', 'privacy-export.js'].map(name => fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/js', name), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '').replace(/^'use strict';/, '')).join('\n');
  const calls = [], said = [], context = { state, calls, structuredClone, TextEncoder, Blob, crypto: require('node:crypto').webcrypto, t: key => key, toast: text => said.push(text), apiErrorInfo: error => ({ code: error.code || '' }),
    navigator: { clipboard: { write: async ([item]) => { await item.data['text/plain']; } } }, ClipboardItem: class { constructor(data) { this.data = data; } },
    api: async (_url, options) => { const body = JSON.parse(options.body); if (body.op !== 'validate') calls.push(body); return body.op === 'validate' ? {} : { ok: true, content: 'x', proof: 'p', hash: 'h', protected: true }; } };
  context.globalThis = context;
  return Object.assign(vm.runInNewContext(source + '\n({ bindDisclosureSource, disclosureSourceFor, copyDisclosureSource })', context), { calls, said });
}
test('with protection on, a fresh answer and its question can be copied at once: the copy names the stored message', async () => {
  const shared = { get currentSession() { return fx.state.currentSession; }, get config() { return fx.state.config; } }, copy = copier(shared), buttons = {};
  const wired = appWiring('createChatStreamRuntime', { drafts: {}, lines: {}, bindDisclosureSource: copy.bindDisclosureSource, createMemoryBadgeAttacher: () => null, createFolderWait: () => () => {} }).bindDisclosureSource;
  const el = (tag, cls, text) => new Row(tag, cls, text);
  const fx = page({ bindDisclosureSource: wired, msgActions: message => { const bar = el('div', 'msg-actions'), button = buttons[message.role] = el('button', '', 'copy'); bar.append(button); button.press = () => copy.copyDisclosureSource(button, { kind: 'message', localText: () => message.content }); return bar; } });
  fx.state.config = { privacyModeV1: 'enhanced' };
  const before = [{ role: 'user', content: 'before', turnSeq: 1 }, { role: 'assistant', content: 'old answer', turnSeq: 1 }], now = { user: { id: 'm3', role: 'user', content: 'question', createdAt: 'c3', turnSeq: 2 }, assistant: { role: 'assistant', content: 'the answer', createdAt: 'c4', turnSeq: 2 } };
  fx.stored = [...before, now.user, now.assistant]; await fx.begin('question'); await fx.end();
  for (const [role, messageIndex] of [['user', 2], ['assistant', 3]]) {
    copy.calls.length = copy.said.length = 0; await buttons[role].press();
    same(copy.said, ['privacy.copy.protected'], role);
    const { kind, sessionId, slot, messageIndex: at, messageIdentity } = copy.calls[0];
    same([kind, sessionId, slot, at, messageIdentity], ['clipboard-source', 'A', 'content', messageIndex, { id: now[role].id || '', role, createdAt: now[role].createdAt, turnSeq: 2 }]);
  }
  // A code block of the live answer has no source of its own. It must not be taken for the whole answer: with protection off it is copied as it stands.
  const block = el('code', '', 'x = 1'); fx.box.children.at(-1).children[0].append(block); assert.equal(copy.disclosureSourceFor(block), null);
  fx.state.config = { privacyModeV1: 'off' }; copy.calls.length = 0; await copy.copyDisclosureSource(block, { kind: 'code' }); same(copy.calls.map(call => [call.kind, call.text]), [['clipboard-local', 'x = 1']]);
});

test('with protection on, a code block of a fresh answer can be copied at once too: the copy names the part of the stored message', async () => {
  const shared = { get currentSession() { return fx.state.currentSession; }, get config() { return fx.state.config; } }, copy = copier(shared);
  const fx = page({ bindDisclosureSource: copy.bindDisclosureSource }), first = 'Run this:\n```\nx = 1\n```', second = 'and that:\n```\ny = 2\n```';
  const segments = [{ type: 'text', text: first }, { type: 'tool', toolCallId: 't1' }, { type: 'text', text: second }];
  const old = { role: 'assistant', content: 'old answer', turnSeq: 1 }, now = { role: 'assistant', content: first + second, createdAt: 'c4', turnSeq: 2, segments };
  fx.stored = [{ role: 'user', content: 'before', turnSeq: 1 }, old, { role: 'user', content: 'question', turnSeq: 2 }, now];
  await fx.begin('question'); await fx.say({ type: 'assistant_delta', text: first }); await fx.say({ type: 'tool_use', id: 't1', name: 'x', input: { n: 1 } }); await fx.say({ type: 'assistant_delta', text: second }); await fx.end();
  const bubbles = fx.box.children.at(-1).querySelectorAll('.md');
  same(bubbles.length, 2);
  same(bubbles.map(bubble => { const { locator, document } = copy.disclosureSourceFor(bubble) || { locator: {} }; return [locator.slot, locator.segmentIndex, locator.messageIndex, document]; }), [['segment-text', 0, 3, first], ['segment-text', 2, 3, second]]);
  // What was stored otherwise than it was shown has no source: a copy must not take one text for another.
  const other = page({ bindDisclosureSource: copy.bindDisclosureSource }); other.stored = [...fx.stored.slice(0, 3), { ...now, segments: [{ type: 'text', text: 'shortened' }] }];
  await other.begin('question'); await other.say({ type: 'assistant_delta', text: first }); await other.end();
  assert.equal(copy.disclosureSourceFor(other.box.children.at(-1).querySelector('.md')), null);
  // An answer without parts is its own source.
  const plain = page({ bindDisclosureSource: copy.bindDisclosureSource }); plain.stored = [...fx.stored.slice(0, 3), { ...now, segments: undefined, content: first }];
  await plain.begin('question'); await plain.say({ type: 'assistant_delta', text: first }); await plain.end();
  same(copy.disclosureSourceFor(plain.box.children.at(-1).querySelector('.md'))?.locator.slot, 'content');
});

test('while another thread opens nothing stops the turn of the old one: the head says the other name', async () => {
  const fx = fixture(); fx.choose('A'); const pending = fx.send('给 A 的'); await tick(); abortable(fx);
  fx.state.openingThread = { id: 'B' }; await fx.runtime.stopTurn(); assert.equal(fx.streams[0].signal.aborted, false);
  fx.state.openingThread = null; await fx.runtime.stopTurn(); await pending; assert.equal(fx.streams[0].signal.aborted, true);
});
