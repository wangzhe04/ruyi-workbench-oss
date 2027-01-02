'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fixture, deferred } = require('../lib/composer-race-fixture');
const tick = () => new Promise(resolve => setImmediate(resolve));

async function realComposer() {
  const { createComposerDrafts } = await import('../../ruyi-workbench/app/public/js/composer-drafts.js');
  const input = Object.assign(new EventTarget(), { value:'' }), storage = require('../lib/page-dom').storage();
  // The stream fixture dispatches its own VM's CustomEvent on this Node input.
  input.dispatchEvent = event => EventTarget.prototype.dispatchEvent.call(input,new Event(event.type));
  const words = createComposerDrafts({ input, currentId:() => fx.state.currentSession.id,
    documentRef:new EventTarget(), storage, tabStorage:storage, pause:0 });
  const fx = fixture({ words });
  fx.nodes.promptInput = input;
  words.show();
  const press = text => { words.write('A',text); return fx.runtime.sendPrompt(); };
  return { fx, words, input, press };
}

test('a refused idle turn leaves the pending steer able to consume its own words', async () => {
  const { fx, input, press } = await realComposer();
  fx.choose('A');
  const first = press('First');
  await tick();
  const second = press('Second');
  await tick();
  assert.equal(fx.calls[0].body.message,'Second');
  fx.streams[0].reject(refused(409,'thread.waits_answer'));
  await first;
  fx.response.resolve({ channel:'turn', started:false });
  await tick();
  assert.equal(fx.streams[1].body.message,'Second');
  fx.streams[1].resolve({ channel:'answer',said:'' });
  await second;
  assert.equal(input.value,'First');
});

test('words that wait apart come back when the box was emptied before the next send arrived', async () => {
  const { fx, input, press } = await realComposer();
  fx.choose('A');
  const first = press('First');
  await tick();
  const second = press('Second');
  await tick();
  fx.streams[0].reject(refused(409,'thread.waits_answer'));
  await first;
  input.value = '';
  input.dispatchEvent(new Event('input'));
  fx.response.resolve({ channel:'turn', started:false });
  await tick();
  fx.streams[1].resolve({ channel:'answer',said:'' });
  await second;
  assert.equal(input.value,'First');
});

for (const order of [[0,1],[1,0]]) test('two idle replies after switching preserve both unsent drafts / '+order, async () => {
  const { fx, words, input, press } = await realComposer();
  const replies = [deferred(),deferred()], sends = [];
  for (const [i,text] of ['Red','Blue'].entries()) {
    fx.response = replies[i];
    sends.push(press(text));
    await tick();
  }
  assert.deepEqual(fx.calls.map(call => call.body.message),['Red','Blue']);
  fx.choose('B');
  words.show();
  for (const i of order) {
    replies[i].resolve({ channel:'turn', started:false });
    await sends[i];
  }
  assert.equal(fx.streams.length,0);
  assert.equal(input.value,'');
  fx.choose('A');
  words.show();
  assert.equal(input.value,'Blue');
  input.value = '';
  input.dispatchEvent(new Event('input'));
  assert.equal(input.value,'Red');
});

for (const late of [false,true]) test('another catalogue cannot restore a deleted pin / late return '+late, async () => {
  const { fx, words, input } = await realComposer();
  const { collectSeries } = await import('../../ruyi-workbench/app/public/js/hyperlink-versions.js');
  const ref = 'rlink:'+'a'.repeat(32)+':0', work = { ref, number:1, version:1, name:'Wave' };
  const catalogue = collectSeries([{ ref, work, at:1, here:true }]).byRef;
  words.catalogue('A',catalogue);
  words.write('A',{ text:'Slower',work });
  assert.deepEqual(words.capture('A',input.value,[]).work,work);
  words.catalogue('A',new Map());
  assert.equal(words.capture('A',input.value,[]).work,undefined);
  if (late) words.write('A','');
  fx.choose('B');
  words.show();
  words.catalogue('B',catalogue);
  if (late) words.handBack('A',{ text:'Slower',work,attachments:[] });
  fx.choose('A');
  words.show();
  const sent = fx.runtime.sendPrompt();
  await tick();
  const body = fx.streams[0].body;
  fx.streams[0].resolve({ channel:'answer',said:'' });
  await sent;
  assert.equal(body.message,'Slower');
  assert.equal(body.workRef,undefined);
});

test('starting an idle turn or retrying a steer keeps the reference from the original press', async () => {
  for (const steering of [false,true]) {
    const fx = fixture(), before = { ref:'a' }, after = { ref:'b' };
    if (!steering) fx.choose('A');
    fx.workReference.read = () => before;
    fx.preflight = deferred();
    const sending = fx.send('this one');
    await tick();
    fx.workReference.read = () => after;
    if (steering) fx.response.resolve({ ok:true, channel:'turn', started:false });
    fx.preflight.resolve();
    await tick();
    const [stream] = fx.streams;
    assert.equal(stream.body.workRef,before);
    assert.equal(fx.rows[0].meta?.workRef,before,'the message actions can restore the reference before reload');
    stream.reject(Object.assign(Error('refused'),{ status:409 }));
    await sending;
  }
});

for (const order of [[1,2],[2,1]]) test('distinct version steers both survive idle replies in order ' + order, async () => {
  const fx = fixture(), replies = [null,deferred(),deferred()], idle = { channel:'turn', started:false };
  fx.preflight = deferred();
  const send = version => {
    fx.workReference.read = () => ({ ref:'version-' + version });
    fx.response = replies[version];
    return fx.send('slower');
  };
  const one = send(1);
  await tick();
  const two = send(2);
  await send(2);
  await tick();
  assert.deepEqual(fx.calls.map(c => c.body.workRef.ref),['version-1','version-2']);
  replies[order[0]].resolve(idle);
  await tick();
  await send(order[0]);
  assert.equal(fx.calls.length,2,'a repeated press during turn preparation stays suppressed');
  replies[order[1]].resolve(idle);
  await tick();
  fx.response = deferred();
  fx.preflight.resolve();
  await tick();
  assert.equal(fx.streams.length,1);
  assert.equal(fx.streams[0].body.workRef.ref,'version-' + order[0]);
  const next = fx.calls[2]?.body;
  assert.equal(next?.workRef.ref,'version-' + order[1]);
  assert.equal(next.message,'slower');
  assert.equal(next.whenIdle,'tell');
  fx.response.resolve({ channel:'steer', queued:1, steerId:'next' });
  await tick();
  assert.equal(fx.nodes.promptInput.value,'');
  assert.equal(fx.runtime.steerPendingList[0]?.steerId,'next');
  fx.streams[0].reject(Object.assign(Error('refused'),{ status:409 }));
  await Promise.all([one,two]);
});

// What a person sends is what stood there when Enter was pressed.
test('Enter while the new thread is being made: only the words of that moment go out, what was typed or added later stays and the page says so', async () => {
  const old = { id: 'old', name: 'old.pdf' }, late = { id: 'late', name: 'late.pdf' };
  // [at Enter, later in the box, files at Enter, files when it is there] -> sent, told
  for (const [at, later, before, after, sent, told] of [['first', 'first', [], [], ['first'], []], ['first', 'first and a private edit', [], [], [], ['ownCopy.notSent']], ['', 'typed later', [], [], [], []],
    ['first', 'first', [old], [], ['first'], []], ['first', 'first', [old], [late], [], ['ownCopy.notSent']], ['', '', [late], [late], [''], []]]) {
    const making = deferred(); let waiting = true;
    const fx = fixture({ threadBeingCreated: () => waiting ? making.promise : null }); fx.choose('A'); fx.state.attachments = before.slice();
    void fx.send(at); fx.nodes.promptInput.value = later;
    waiting = false; fx.state.currentSession = { id: 'B', messages: [] }; fx.state.attachments = after.slice(); making.resolve({ id: 'B' }); await tick();
    assert.deepEqual(fx.streams.map(stream => [stream.body.sessionId, stream.body.message]), sent.map(words => ['B', words]), JSON.stringify([at, later]));
    assert.deepEqual(fx.toasts.map(toast => toast[0]), told); if (!sent.length) assert.equal(fx.nodes.promptInput.value, later);
  }
  // Pressed again with more in the box: that one counts, and nobody is told that something was not sent.
  const making = deferred(); let waiting = true; const fx = fixture({ threadBeingCreated: () => waiting ? making.promise : null }); fx.choose('A');
  void fx.send('one'); void fx.send('one two'); waiting = false; fx.state.currentSession = { id: 'B', messages: [] }; making.resolve({ id: 'B' }); await tick();
  assert.deepEqual([fx.streams.map(stream => stream.body.message), fx.toasts], [['one two'], []]);
});

test('Enter while a thread is being opened: a file that already waited in its tray is not sent unseen', async () => {
  const hidden = { id: 'h', name: 'private.txt' }, mine = { id: 'm', name: 'for-B.txt' }, ofA = { id: 'a', name: 'of-A.txt' };
  for (const [before, after, sent] of [[[], [hidden], []], [[ofA, mine], [mine], ['hello']], [[ofA], [], ['hello']]]) {
    const opening = deferred(); let waiting = true;
    const fx = fixture({ threadBeingOpened: () => waiting ? opening.promise : null }); fx.runtime.activeTurns.clear(); fx.choose('A'); fx.ahead = 0; fx.wordsAhead = 'hello'; fx.state.attachments = before.slice();
    void fx.send('hello'); waiting = false; fx.state.currentSession = { id: 'B', messages: [] }; fx.state.attachments = after.slice(); opening.resolve(true); await tick();
    assert.deepEqual([fx.streams.map(stream => stream.body.message), fx.toasts.map(toast => toast[0])], [sent, sent.length ? [] : ['ownCopy.notSent']]);
    if (!sent.length) assert.deepEqual([fx.nodes.promptInput.value, fx.state.attachments], ['hello', [hidden]]); else assert.deepEqual(fx.streams.map(stream => [stream.body.sessionId, stream.body.attachments]), [['B', after]]);
  }
  // Only a file, pasted for the thread that opens; the box shows the draft of the last thread until then.
  const opening = deferred(); let waiting = true; const fx = fixture({ threadBeingOpened: () => waiting ? opening.promise : null }); fx.choose('A'); fx.state.attachments = [ofA, mine];
  void fx.send('draft of A'); waiting = false; fx.state.currentSession = { id: 'B', messages: [] }; fx.nodes.promptInput.value = ''; fx.state.attachments = [mine]; opening.resolve(true); await tick();
  assert.deepEqual(fx.streams.map(stream => [stream.body.sessionId, stream.body.message, stream.body.attachments]), [['B', '', [mine]]]);
});

test('a sentence for a thread that is on its way does not go into the running one on the screen, also while an earlier sentence is still being prepared', async () => {
  const saving = deferred(), opening = deferred(), fx = fixture({ waitForSkillSelection: () => saving.promise, threadBeingOpened: () => (fx.state.openingThread ? opening.promise : null) });
  const running = fx.state.sessionRelay; fx.choose('C'); void fx.send('for C'); await tick();
  fx.choose('A'); fx.state.sessionRelay = running; fx.state.openingThread = { id: 'B' }; fx.wordsAhead = 'for B'; void fx.send('for B'); await tick();
  assert.deepEqual([fx.calls, fx.streams], [[], []]); fx.state.openingThread = null; opening.resolve(false); saving.resolve(true); await tick(); assert.deepEqual([fx.calls, fx.streams], [[], []]);
});

test('a file added while the sentence is being prepared goes with the next one', async () => {
  const saving = deferred(), first = { id: 'f', name: 'first.txt' }, next = { id: 'n', name: 'next.txt' }, removed = { id: 'r', name: 'removed.txt' };
  const fx = fixture({ waitForSkillSelection: () => saving.promise }); fx.choose('A'); fx.state.attachments = [first, removed];
  void fx.send('see this'); fx.state.attachments.splice(1, 1); fx.state.attachments.push(next); saving.resolve(true); await tick();
  assert.deepEqual([fx.streams[0].body.attachments, fx.flown[0][3], fx.state.attachments], [[first], [first], [next]]);
});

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

test('sent into a running turn, a look at another thread, back, and Enter again because it still stands in the box: it is said once', async () => {
  for (const reply of [{ ok: true, channel: 'steer', queued: 1 }, { ok: true, channel: 'turn', started: false }]) {
    const fx = fixture(), running = fx.state.sessionRelay; fx.state.attachments = [file];
    const first = fx.send('review once'); await tick(); fx.choose('B'); fx.choose('A'); fx.state.sessionRelay = running; fx.state.attachments = [file];
    const second = fx.send('review once'); await tick(); assert.equal(fx.calls.length, 1);
    fx.response.resolve(reply); await Promise.race([Promise.all([first, second]), tick()]); await tick();
    // The answer belongs to the screen where Enter was pressed again: drawn there, or begun as a turn, once.
    assert.deepEqual([fx.calls.length, fx.streams.map(stream => stream.body.message), fx.rows.length, fx.nodes.promptInput.value], [1, reply.channel === 'turn' ? ['review once'] : [], 1, '']);
  }
  // The turn is over when he comes back, and the first answer is still on its way.
  const fx = fixture(); void fx.send('review once'); await tick(); fx.choose('B'); fx.choose('A'); void fx.send('review once'); await tick();
  assert.deepEqual([fx.calls.length, fx.streams.length], [1, 0]); fx.response.resolve({ ok: true, channel: 'steer', queued: 1 }); await tick(); assert.equal(fx.nodes.promptInput.value, '');
});

test('resetting interrupt to queue on a thread switch does not resend the pending sentence', async () => {
  const fx = fixture(), running = fx.state.sessionRelay;
  fx.nodes.steerDeliveryMode.value = 'interrupt';
  const first = fx.send('only once'); await tick();
  fx.choose('B'); fx.runtime.updateSendBtn(); fx.choose('A'); fx.state.sessionRelay = running; fx.runtime.updateSendBtn();
  assert.equal(fx.nodes.steerDeliveryMode.value, 'queue');
  const second = fx.send('only once'); await tick();
  fx.response.resolve({ ok: true, channel: 'steer', queued: 1 }); await Promise.all([first, second]);
  assert.deepEqual(fx.calls.map(c => c.body.mode), ['interrupt']);
});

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

test('other words typed while the first thread is being prepared stay whole, also when they begin like the ones that leave', async () => {
  const { createComposerDrafts } = await import('../../ruyi-workbench/app/public/js/composer-drafts.js');
  const input = Object.assign(new EventTarget(), { value:'' }), storage = require('../lib/page-dom').storage(), page = new EventTarget(), slow = deferred(); let asked = 0;
  input.dispatchEvent = event => EventTarget.prototype.dispatchEvent.call(input,new Event(event.type));
  const words = createComposerDrafts({ input, currentId:() => fx.state.currentSession?.id || '', documentRef:page, storage, tabStorage:storage, pause:0 });
  const fx = fixture({ words, waitForSkillSelection:() => (asked++ ? slow.promise : Promise.resolve(true)) });
  const say = (name, detail) => page.dispatchEvent(Object.assign(new Event(name),{ detail })), type = text => { input.value = text; input.dispatchEvent(new Event('input')); };
  fx.nodes.promptInput = input; fx.choose(null); fx.creation = deferred(); type('look');
  const pending = fx.runtime.sendPrompt(); await tick();
  say('ruyi:thread-creating'); fx.state.currentSession = { id:'N', messages:[] }; fx.creation.resolve({ id:'N' }); await tick(); say('ruyi:thread-shown',{ created:true });
  type(''); type('look again'); slow.resolve(true); await tick(); await tick();
  assert.deepEqual([fx.streams.length,fx.streams[0]?.body.message,input.value],[1,'look','look again']);
  fx.streams[0].resolve({ channel:'answer',said:'' }); await pending;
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
  for (const [name, stored, back, landed, told] of [['arrived', [{ role: 'user', content: '给 A 的', turnSeq: 1, attachments: [file] }], [], 1, []], ['not arrived', [], [['A', '给 A 的', [file]]], 0, ['chat.notSent']]]) {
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

const ownExecution = fx => ({ sendId: fx.streams[0].body.sendId, execution: { serverInstanceId: 's', driverRunId: 'r' }, resumable: { live: true } });
test('Stop while the words still wait takes them back, unless they had arrived', async () => {
  for (const arrived of [false, true]) {
    const fx = fixture(); fx.choose('A'); Object.assign(fx.state.currentSession, { turnSeq: 3, messages: [{ role: 'user', content: '早先的', turnSeq: 3 }] });
    const pending = fx.send('给 A 的'); await tick();
    fx.stored = [{ role: 'user', content: '早先的', turnSeq: 3 }, { role: 'user', content: '别处来的一句', turnSeq: 4 }, ...(arrived ? [{ role: 'user', content: '给 A 的', turnSeq: 5 }] : [])];
    let aborted = false; fx.streams[0].signal.addEventListener('abort', () => { aborted = true; fx.streams[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
    if (arrived) fx.busy = ownExecution(fx);
    await fx.runtime.stopTurn(); assert.equal(aborted, true); assert.deepEqual(fx.calls, [], '还没有回合，没有什么要服务端停'); await pending; for (let i = 0; i < 5; i++) await tick();
    if (arrived) { fx.busy = {}; await new Promise(go => setTimeout(go, 400)); assert.equal(fx.renders, 1); }
    same(fx.back, arrived ? [] : [['A', '给 A 的', []]]);
    same(fx.toasts.map(toast => toast[0]), [arrived ? 'toast.turnStopped' : 'chat.notSent']); assert.equal(fx.calls.length, arrived ? 1 : 0, '它已经在跑：这时才停得到它');
  }
});

test('while the thread is at work nobody says that the words were not sent: they may be landing at this moment', async () => {
  for (const lands of [true, false]) {
    const fx = fixture(); fx.choose('A');
    const pending = fx.send('给 A 的'); await tick(); fx.busy = ownExecution(fx);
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
    const pending = fx.send('给 A 的'); await tick(); fx.streams[0].signal.addEventListener('abort', () => fx.streams[0].reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    fx.busy = { ...ownExecution(fx), relay: { channel: 'queued', wait: { reason: 'slot' } }, accepted: [{ text: '给 A 的', files: [] }] };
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
test('Stop leaves an identical send with a different ID alone and keeps our flight until resolved', async () => {
  for (const stored of [true, false]) {
    const fx = fixture(); fx.choose('A');
    const pending = fx.send('yes'); await tick(); abortable(fx);
    fx.busy = { ...ownExecution(fx), sendId: 'elsewhere' };
    if (stored) fx.stored = [{ role: 'user', content: 'yes', turnSeq: 1 }];
    else fx.busy.accepted = [{ text: 'yes', files: [] }];
    await fx.runtime.stopTurn(); await pending; await tick();
    const during = [fx.calls.length, fx.landed.length, fx.toasts.length];
    fx.busy = {}; fx.stored = [{ role: 'user', content: 'yes', turnSeq: 1, sendId: 'elsewhere' }];
    await new Promise(go => setTimeout(go, 350));
    same(during, [0, 0, 0]); same([fx.landed, fx.back], [[], [['A', 'yes', []]]]);
  }
});

test('a live send ID and a stored send ID distinguish identical words on reload', async () => {
  const { createWordsInFlight } = await import('../../ruyi-workbench/app/public/js/words-in-flight.js');
  const words = createWordsInFlight({ storage: null, tabStorage: null });
  const key = words.leave('A', { text: 'yes' }, 0); words.loose('A', key);
  const other = { role: 'user', content: 'yes', turnSeq: 1 }, session = { turnSeq: 1, messages: [other] };
  words.seen('A', { session, sendId: 'elsewhere', resumable: { live: true } });
  assert.ok(words.open('A'));
  words.seen('A', { session: { messages: [other] }, sendId: 'elsewhere', resumable: { live: true } });
  assert.ok(words.open('A'));
  other.sendId = 'elsewhere';
  assert.deepEqual(words.seen('A', { session }).back, [{ text: 'yes', files: [] }]);
  const mine = words.leave('A', { text: 'yes' }, 0); words.loose('A', mine);
  session.messages.push({ ...other, turnSeq: 2, sendId: mine });
  assert.deepEqual(words.seen('A', { session }).back, []);
});

function expiredAttachmentDrain() {
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
  const { functionBlock } = require('../lib/source-slice');
  const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/07-autonomy.js'), 'utf8');
  const store = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/02-session-store.js'), 'utf8');
  return vm.runInNewContext(functionBlock(store, 'conversationSpeaker') + '\n' + functionBlock(store, 'steerPrefix') + '\n(' + functionBlock(source, 'drainSteerQueue') + ')', {
    buildAttachmentPrompt() { throw new Error('expired'); }, nowIso: () => '', logEvent() {},
  });
}

test('an acknowledged queue entry returns unreadable files once on injection or reload, without repeating the words', async () => {
  const { createComposerDrafts } = await import('../../ruyi-workbench/app/public/js/composer-drafts.js');
  for (const reload of [false, true]) {
    const data = new Map(), storage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
    const returned = [], input = Object.assign(new EventTarget(), { value: '' });
    const load = () => createComposerDrafts({ input, documentRef: new EventTarget(), currentId: () => 'A', storage, tabStorage: storage,
      cameBack: (...args) => returned.push(args) });
    const drafts = load(); drafts.show();
    const fx = page({ words: { ...drafts, gone(id, draft) { drafts.gone(id, draft); fx.state.attachments = fx.state.attachments.filter(file => !draft.attachments.includes(file)); } } });
    await fx.begin('start'); await fx.say({ type: 'assistant_delta', text: 'working' });
    const text = 'only once', image = { id: 'pic', name: 'protected.png' }, queueId = 'entry1';
    fx.state.attachments = [image]; await fx.add(text, { ok: true, channel: 'steer', queued: 1, queueId });
    same([fx.calls.at(-1).body.whenIdle, fx.state.attachments], ['tell', []]);
    const events = [], session = { id: 'A', turnSeq: 1, messages: [], providerHistory: [] };
    await expiredAttachmentDrain()({ steerQueue: [{ text, attachments: [image], queueId }] }, session, event => events.push(event), false);
    const read = reload ? load() : drafts;
    read.show(); read.write('A', 'new draft');
    read.seen('A', { view: 'live', session: { messages: [{ ...session.messages[0], queueId: 'other' }] } });
    same(returned, []);
    if (reload) read.seen('A', { session });
    else await fx.say(events.find(event => event.type === 'steered'));
    same(returned, [['A', [image], true]]);
    if (!reload) same([fx.steers(), fx.runtime.steerPendingList.length], [[text], 0]);
    read.seen('A', { session }); same([returned.length, input.value, data.has('wcw.flight')], [1, 'new draft', false]);
  }
});

test('successful and withdrawn queue entries release the recovery record without returning files twice', async () => {
  const { createWordsInFlight } = await import('../../ruyi-workbench/app/public/js/words-in-flight.js');
  const flight = createWordsInFlight({ storage: null, tabStorage: null });
  const image = { id: 'pic', name: 'picture.png' };
  for (const queueId of ['sent', 'cancelled']) flight.leave('A', { text: '', attachments: [image] }, 0, queueId);
  same(flight.seen('A', { type: 'steered', queueId: 'sent', attachments: [image] }).back, []);
  assert.equal(flight.open('A'), true);
  flight.landed('A', 'cancelled');
  assert.equal(flight.open('A'), false);
  same(flight.seen('A', { type: 'steered', queueId: 'sent', failedAttachmentIds: ['pic'] }).back, []);
});

test('a queued instruction with an expired attachment returns only the file after reload or a lost response', async () => {
  const drain = expiredAttachmentDrain();
  const text = 'do work once', image = { id: 'image1', name: 'protected.png' };
  const session = { id: 'A', turnSeq: 1, messages: [], providerHistory: [] };
  await drain({ steerQueue: [{ text, attachments: [image] }] }, session, () => {}, false);
  assert.ok(session.providerHistory[0].content.includes(text)); assert.equal(session.messages[0].content, text);
  assert.equal(session.messages[0].attachments, undefined);
  const { createWordsInFlight } = await import('../../ruyi-workbench/app/public/js/words-in-flight.js');
  const data = new Map(), storage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
  const load = () => createWordsInFlight({ storage, tabStorage: storage });
  load().leave('A', { text, attachments: [image] }, 0);
  const restored = load().seen('A', { session }).back;
  assert.deepEqual(restored.map(row => [row.text, row.files]), [['', [image]]]);
  assert.equal(load().open('A'), false);
  load().leave('A', { text, attachments: [{ ...image, id: 'other' }] }, 0);
  assert.equal(load().seen('A', { session }).back[0].text, text);
  const { createComposerDrafts } = await import('../../ruyi-workbench/app/public/js/composer-drafts.js');
  const returned = [], input = Object.assign(new EventTarget(), { value: '' });
  const drafts = createComposerDrafts({ input, documentRef: new EventTarget(), currentId: () => 'A', storage, tabStorage: storage,
    cameBack: (...args) => returned.push(args) });
  drafts.show();
  const fx = fixture({ words: drafts });
  fx.choose('A'); fx.state.attachments = [image];
  const pending = fx.send(text); await tick(); fx.stored = session.messages;
  fx.streams[0].reject(new TypeError('lost')); await pending; await tick();
  same([input.value, returned, load().open('A')], ['', [['A', [image], true]], false]);
});

for (const stored of [false, true]) for (const [text, otherId] of [['', 'second'], ['yes', 'second'], ['yes', 'first']]) {
  test(`Stop leaves a different ${stored ? 'stored' : 'accepted'} send alone (text "${text}", upload ${otherId})`, async () => {
    const fx = fixture(), mine = { id: 'first', name: 'image.png' };
    fx.choose('A'); fx.state.attachments = [mine]; const pending = fx.send(text); await tick(); abortable(fx);
    fx.busy = { resumable: { live: true }, execution: { serverInstanceId: 's', driverRunId: 'other' }, sendId: 'elsewhere' };
    if (stored) fx.stored = [{ role: 'user', content: text, turnSeq: 1, attachments: [{ ...mine, id: otherId }] }];
    else Object.assign(fx.busy, { relay: { wait: {} }, accepted: [{ text, files: [mine.name], fileIds: [otherId] }] });
    await fx.runtime.stopTurn(); await pending; await tick(); fx.busy = {};
    assert.deepEqual(fx.calls, []);
    if (otherId !== mine.id) {
      await new Promise(go => setTimeout(go, 350));
      same([fx.landed, fx.back], [[], [['A', text, [mine]]]]);
    }
  });
}

test('only a file or a short word was sent, and stopped before the answer came: a turn that somebody else began in the thread is left alone, and the file comes back', async () => {
  // Another window began it: without a file, or with another picture of the same name.
  for (const [ours, theirs] of [['', []], ['', [{ id: 'f2', name: file.name }]], ['run', []]]) {
    const fx = fixture(); fx.choose('A'); fx.state.attachments = [file];
    const pending = fx.send(ours); await tick(); abortable(fx);
    fx.stored = [{ role: 'user', turnSeq: 1, content: 'run the build', attachments: theirs }];
    fx.busy = { resumable: { live: true }, execution: { serverInstanceId: 's', driverRunId: 'OTHER' } };
    await fx.runtime.stopTurn(); await pending; await tick(); fx.busy = {};
    same([fx.calls, fx.landed], [[], []], 'neither stopped nor taken for this one');
    await new Promise(go => setTimeout(go, 350)); same(fx.back, [['A', ours, [file]]]);
  }
  // Both stored and waiting turns identify the file.
  for (const own of [{ stored: [{ role: 'user', turnSeq: 1, content: '', attachments: [{ ...file }] }], busy: {} }, { stored: [], busy: { accepted: [{ text: '', files: [file.name], fileIds: [file.id] }] } }]) {
    const fx = fixture(); fx.choose('A'); fx.state.attachments = [file];
    const pending = fx.send(''); await tick(); abortable(fx);
    fx.stored = own.stored; fx.busy = { ...ownExecution(fx), ...own.busy };
    await fx.runtime.stopTurn(); await pending; for (let i = 0; i < 5; i++) await tick();
    same([fx.calls.map(call => call.url), fx.back], [['/api/stop'], []]);
    fx.busy = {}; fx.stored = [{ role: 'user', turnSeq: 1, content: '', attachments: [file] }]; await new Promise(go => setTimeout(go, 350));
  }
});

test('Stop, and the sentence is taken back while the turn still ends: it is not put into the box a second time', async () => {
  const fx = fixture(); fx.choose('A'); const pending = fx.send('给 A 的'); await tick(); fx.busy = ownExecution(fx); abortable(fx); fx.stored = [{ role: 'user', content: '给 A 的', turnSeq: 1 }];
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
  after(row) { const all = this.parent.children; row.parent?.children.splice(row.parent.children.indexOf(row), 1); row.parent = this.parent; all.splice(all.indexOf(this) + 1, 0, row); }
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
    buildNarrativeSteerSegment: (text, files = []) => { const row = el('div', 'narrative-steer'); row.dataset.steerAttachments = files.length ? JSON.stringify(files.map(file => [file.id, file.name])) : ''; row.append(el('div', 'bubble', text)); return row; },
    toolCard: ({ input }) => { tools.push(input.n); return { d: el('details'), status: el('span'), statusbar: el('span'), dur: el('span'), resPre: el('pre') }; }, toolGroupSummaryText: () => '', renderToolResultInto() {}, renderGitDiffInto() {}, safeStringify: String, turnToolIndexCard: () => null, turnSummaryCard: () => null, ...more });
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

for (const stopped of [true, false]) test((stopped ? 'Stop' : 'Stream failure') + ' leaves the redraw to the live-session read', async () => {
  const read = deferred(), seen = [];
  const fx = page({ api: url => url === '/api/stop' ? Promise.resolve(fx.receipt) : read.promise,
    turnCut: (id, turn) => seen.push([id, turn.landed, turn.ended, fx.runtime.activeTurns.has(id)]),
    refreshToolPane: () => seen.push('early refresh') });
  await fx.begin('save the report');
  fx.runtime.activeTurns.get('A').initialTurnSeq = 1;
  fx.state.currentSession.messages.push({ role: 'assistant', turnSeq: 1 });
  await fx.say({ type: 'tool_use', id: 'w', name: 'file_write', input: { path: 'report.md' } });
  if (stopped) { await fx.runtime.stopTurn(); assert.equal(fx.streams[0].signal.aborted, true); }
  const error = Object.assign(Error('stream interrupted'), { name: stopped ? 'AbortError' : 'TypeError' });
  await fx.end(Promise.reject(error));
  assert.deepEqual(seen, [['A', true, false, false]]);
  read.resolve({ session: { id: 'A', messages: [{ role: 'assistant', turnSeq: 2, turnSummary: {
    turnSeq: 2, filesChanged: [{ path: 'report.md', op: 'create' }] } }] } });
  await tick();
  assert.equal(fx.state.currentSession.messages.at(-1).turnSeq, 2);
  assert.deepEqual(seen, [['A', true, false, false]]);
  assert.equal(fx.renders, 0);
});

for (const reopen of [true, false]) test('A late read after Stop ignores ' +
  (reopen ? 'a newly opened copy of the same thread' : 'a reply for a different thread'), async () => {
  const read = deferred(), seen = [];
  const fx = page({ api: () => read.promise, refreshToolPane: () => seen.push(fx.state.currentSession) });
  await fx.begin('save the report');
  await fx.say({ type: 'assistant_delta', text: 'starting' });
  await fx.end(Promise.reject(Object.assign(Error('aborted'), { name: 'AbortError' })));
  if (reopen) { fx.choose('B'); fx.choose('A'); }
  const held = fx.state.currentSession;
  read.resolve({ session: { id: reopen ? 'A' : 'B', messages: [{ role: 'assistant', turnSeq: 1 }] } });
  await tick();
  assert.equal(fx.state.currentSession, held);
  assert.deepEqual(seen, []);
});

test('the final read of a superseded turn cannot replace the next session frame', async () => {
  const first = deferred(), reading = deferred();
  const fx = page({ api: () => { reading.resolve(); return first.promise; } });
  await fx.begin('one');
  const done = fx.end(); await reading.promise;
  const next = fx.runtime.sendPrompt('two', { skipSteer: true });
  await tick(); await tick();
  const newer = fx.state.currentSession = { id: 'A', turnSeq: 2, messages: [] };
  first.resolve({ session: { id: 'A', turnSeq: 1, messages: [] } });
  await done;
  const kept = fx.state.currentSession === newer;
  fx.streams[1].reject(refused(409, 'thread.waits_answer')); await next;
  assert.ok(kept);
});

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

test('while another thread is being opened "compact" touches neither: its name stands there, the one of before is still loaded', async () => {
  for (const engine of ['claude', 'service']) {
    const fx = fixture({ isProviderMode: () => engine === 'service', agentCliMeta: () => ({ id: 'claude', nativeCompact: 'slash-command' }) });
    fx.choose('A'); fx.state.currentSession.messages = [{ role: 'user', content: 'x', turnSeq: 1 }]; fx.state.openingThread = { id: 'B' };
    await fx.runtime.compactContext(); await tick();
    same([fx.streams.length, fx.calls.map(call => call.url), fx.toasts.map(toast => toast[0])], [0, [], ['hl.file.loading']]);
  }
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

test('replay shows both deliveries when two expired attachments leave identical text', async () => {
  const fx = page(), delivered = { type: 'steered', text: 'read' };
  await fx.begin('go'); fx.away();
  await fx.say(delivered); await fx.say(delivered); fx.back();
  same(fx.steers(), ['read', 'read']);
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

test('identical queued files disappear separately after following the thread again', async () => {
  const fx = page(), text = 'see the plan', files = [{ id: 'f1', name: 'plan.pdf' }];
  await fx.begin('make the report');
  for (const queueId of ['one', 'two']) {
    fx.state.attachments = files.slice();
    await fx.add(text, { ok: true, channel: 'steer', queued: 1, queueId });
  }
  const own = fx.runtime.followed.takeOwnSaid(0);
  same(own.map(item => item.queueId), ['one', 'two']);
  fx.away(); fx.choose('A'); fx.state.streaming = true;
  const show = rows => fx.runtime.followed.showWaiting(rows.map(queueId => ({ text, files, queueId })));
  const ids = () => fx.runtime.steerPendingList.map(item => item.queueId);
  show(['two', 'other', 'one']);
  same(ids(), ['two', 'other', 'one']);
  same(fx.runtime.steerPendingList.map(item => item.files.length), [1, 0, 1]);
  fx.away(); fx.choose('A'); fx.state.streaming = true;
  show([undefined, undefined]);
  same(fx.runtime.steerPendingList.map(item => item.files.length), [0, 0]);
  await fx.say({ type: 'steered', text, attachments: files, queueId: 'one' });
  await fx.say({ type: 'steered', text, attachments: files, queueId: 'two' });
  same(ids(), []);
  show(['other', 'last']);
  same(ids(), ['other', 'last']);
  await fx.say({ type: 'steered', text, attachments: files, queueId: 'last' });
  same(ids(), ['other']);
  await fx.end();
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

test('a turn too long to be replayed whole says so, and its row is not taken for the whole answer when it is done', async () => {
  let ended = null; const fx = page({ turnCut: (id, turn) => { ended = turn; } }); fx.stored = [{ role: 'user', content: 'long work', turnSeq: 1 }, { role: 'assistant', content: 'done', turnSeq: 1 }]; await fx.begin('long work');
  const work = async (from, to) => { for (let n = from; n <= to; n++) { await fx.say({ type: 'tool_use', id: 't' + n, name: 'x', input: { n } }); await fx.say({ type: 'tool_result', id: 't' + n, content: 'y'.repeat(300000), isError: true }); } };
  const notes = () => fx.box.querySelectorAll('.msg-note').map(row => row.textContent);
  const whole = () => fx.box.children.at(-1).drawn.whole; await work(1, 3); fx.away(); fx.back(); same([notes(), whole()], [[], true], 'still whole');
  await work(4, 9); fx.away(); fx.tools.length = 0; fx.back(); assert.ok(fx.tools[0] > 1); same(notes(), ['chat.liveTurn.truncated']);
  await fx.end(); same([ended.ended, ended.main === fx.box.children.at(-1).children[0], whole()], [true, true, false], 'the thread view is told, and draws it from the thread (unit/turn-parity.test.js)');
});

test('while another thread opens nothing stops the turn of the old one: the head says the other name', async () => {
  const fx = fixture(); fx.choose('A'); const pending = fx.send('给 A 的'); await tick(); abortable(fx);
  fx.state.openingThread = { id: 'B' }; await fx.runtime.stopTurn(); assert.equal(fx.streams[0].signal.aborted, false);
  fx.state.openingThread = null; await fx.runtime.stopTurn(); await pending; assert.equal(fx.streams[0].signal.aborted, true);
});

test('a message that waits for the model of its new thread is not sent to another one, be it in the same words', async () => {
  const saved = deferred(); let making = Promise.resolve({ id: 'N' }); const fx = fixture({ threadBeingCreated: () => making, choicesSaved: () => saved.promise }); fx.choose('N'); const sent = fx.send('go on'); making = null; await tick();
  fx.choose('B'); fx.nodes.promptInput.value = 'go on'; saved.resolve(true); await sent; await tick(); assert.deepEqual([fx.streams.length, fx.nodes.promptInput.value], [0, 'go on']);
  making = Promise.resolve({ id: 'N' }); fx.choose('N'); const again = fx.send('go on'); making = null; await tick(); await tick(); assert.equal(fx.streams[0]?.body.sessionId, 'N'); fx.streams[0].resolve({ channel: 'answer', said: '' }); await again;
});

test('a folder of the new task that cannot be opened is named, and the words stay', async () => {
  const fx = fixture(); fx.choose(null); fx.creation = deferred();
  const sent = fx.send('sum it up'); await tick(); fx.creation.reject({ ok: false, error: { code: 'second_folder.gone', message: 'gone', params: { path: 'C:\\two' } } }); await sent;
  assert.match(fx.toasts.at(-1)[0], /^C:\\two · /); assert.equal(fx.nodes.promptInput.value, 'sum it up'); assert.equal(fx.streams.length, 0);
});
