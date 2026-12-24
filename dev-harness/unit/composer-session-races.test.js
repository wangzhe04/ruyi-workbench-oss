'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture, deferred } = require('../lib/composer-race-fixture');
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

test('no answer at all: the thread itself tells whether the words arrived; if it cannot be read either, that is what is said', async () => {
  for (const [name, stored, back, told] of [['arrived', [{ role: 'user', content: '给 A 的', turnSeq: 1 }], [], []],
    ['not arrived', [], [['A', '给 A 的', [file]]], ['chat.notSent']], ['nobody knows', null, [['A', '给 A 的', [file]]], ['chat.sentUnknown']]]) {
    const fx = fixture(); fx.choose('A'); fx.state.attachments = [file];
    const pending = fx.send('给 A 的'); await tick(); fx.stored = stored;
    fx.streams[0].reject(new TypeError('Failed to fetch')); await pending; for (let i = 0; i < 5; i++) await tick();
    same(fx.back, back); same(fx.toasts.map(toast => toast[0]), told, name);
  }
});

test('Stop while the words still wait takes them back, unless they had arrived', async () => {
  for (const arrived of [false, true]) {
    const fx = fixture(); fx.choose('A'); Object.assign(fx.state.currentSession, { turnSeq: 3, messages: [{ role: 'user', content: '早先的', turnSeq: 3 }] });
    const pending = fx.send('给 A 的'); await tick();
    fx.stored = [{ role: 'user', content: '早先的', turnSeq: 3 }, { role: 'user', content: '别处来的一句', turnSeq: 4 }, ...(arrived ? [{ role: 'user', content: '给 A 的', turnSeq: 5 }] : [])];
    let aborted = false; fx.streams[0].signal.addEventListener('abort', () => { aborted = true; fx.streams[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
    await fx.runtime.stopTurn(); assert.equal(aborted, true); assert.deepEqual(fx.calls, [], '还没有回合，没有什么要服务端停'); await pending; for (let i = 0; i < 5; i++) await tick();
    same(fx.back, arrived ? [] : [['A', '给 A 的', []]]);
    same(fx.toasts.map(toast => toast[0]), [arrived ? 'chat.stopTooLate' : 'chat.notSent']);
  }
});

test('while the thread is at work nobody says that the words were not sent: they may be landing at this moment', async () => {
  for (const lands of [true, false]) {
    const fx = fixture(); fx.choose('A'); fx.busy = { resumable: { live: true } };
    const pending = fx.send('给 A 的'); await tick();
    fx.streams[0].signal.addEventListener('abort', () => fx.streams[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    await fx.runtime.stopTurn(); await pending; await new Promise(go => setTimeout(go, 700)); same([fx.back, fx.toasts], [[], []], '还在忙:先不下结论');
    if (lands) fx.stored = [{ role: 'user', content: '给 A 的', turnSeq: 1 }]; else fx.busy = {};
    await new Promise(go => setTimeout(go, 700));
    same(fx.back, lands ? [] : [['A', '给 A 的', []]]); same(fx.landed, lands ? [['A', '给 A 的']] : []); same(fx.toasts.map(toast => toast[0]), [lands ? 'chat.stopTooLate' : 'chat.notSent']);
  }
});

test('a thread that waits in the queue takes nothing in: stopped words come back at once', async () => {
  const fx = fixture(); fx.choose('A'); fx.busy = { resumable: { live: true }, relay: { channel: 'queued', wait: { reason: 'slot' } } };
  const pending = fx.send('给 A 的'); await tick(); fx.streams[0].signal.addEventListener('abort', () => fx.streams[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  await fx.runtime.stopTurn(); await pending; for (let i = 0; i < 5; i++) await tick();
  same(fx.back, [['A', '给 A 的', []]]); same(fx.toasts.map(toast => toast[0]), ['chat.notSent']);
});

test('the turn ran and a read after it failed: that is no refusal, the words are not offered again', async () => {
  const fx = fixture({ refreshSessions: async () => { throw refused(503, 'work_data.busy'); } }); fx.choose('A');
  const pending = fx.send('给 A 的'); await tick();
  fx.streams[0].resolve({ stream: { body: { getReader: () => ({ read: async () => ({ done: true }) }) } } }); await pending;
  same(fx.back, []); same(fx.toasts.map(toast => toast[0]), ['toast.error']); same([fx.flown, fx.landed], [[['A', '给 A 的']], [['A', '给 A 的']]], '在路上的那句记在本机，收下了才放手');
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
