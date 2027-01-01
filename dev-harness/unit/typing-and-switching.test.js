'use strict';
// Typing and going back to a thread (plan 3.5, slices 快5 and 快6). What a person would notice when it breaks:
//   the last words are gone after closing the window; words land in the wrong thread; a thread shown again is an old copy;
//   two quick clicks end on the first one; a click on the head of the new thread changes the old one.
require('../lib/self-isolate-home');
const { test, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { installPage } = require('../lib/page-dom');

const page = installPage();
const tick = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));
const box = () => document.createElement('textarea');
const type = (input, text) => { input.value = text; input.dispatchEvent(new Event('input')); };
const memory = () => { const map = new Map(); return { map, writes: 0, getItem: key => map.get(key) ?? null, setItem(key, value) { this.writes += 1; map.set(key, value); }, removeItem(key) { this.writes += 1; map.delete(key); } }; };
afterEach(t => { if (t.passed === false) process.exitCode = 1; });
after(() => { setImmediate(() => process.exit()); });

async function draftBox(storage = memory(), tooLong, tabStorage = null, cameBack) {
  const { createComposerDrafts } = await page.load('composer-drafts.js');
  const listeners = new Map(), was = globalThis.addEventListener;
  globalThis.addEventListener = (name, run) => { listeners.set(name, run); };
  const doc = document.createElement('div'), input = box(), now = { id: '' };
  let drafts; try { drafts = createComposerDrafts({ input, currentId: () => now.id, storage, tooLong, tabStorage, cameBack, documentRef: doc }); } finally { globalThis.addEventListener = was; }
  const say = (name, detail) => doc.dispatchEvent(Object.assign(new Event(name), { detail }));
  return { drafts, input, storage, now, say, window: name => listeners.get(name)?.(), elsewhere: (value, key = 'wcw.drafts') => listeners.get('storage')({ key, newValue: JSON.stringify(value) }),
    go: (id, created = false) => { now.id = id; say('ruyi:thread-shown', { created }); }, disk: () => JSON.parse(storage.map.get('wcw.drafts') || '{}'), boot: () => storage.map.get('wcw.draft') ?? null };
}

async function reload(f, tab) {
  const next = await draftBox(f.storage, undefined, tab);
  const { createPageStart } = await page.load('page-start.js');
  createPageStart({ box: () => next.input, storage: f.storage, resize() {}, keepers: next.drafts.keepers, takeBox: next.drafts.takeBox }).takeOver();
  return next;
}

test('reload during New keeps A intact and offers the pending text once in the next new thread', async () => {
  const tab = memory(), f = await draftBox(memory(), undefined, tab);
  f.go('A'); type(f.input, 'original'); f.say('ruyi:thread-creating'); type(f.input, 'replacement'); f.window('pagehide');
  const after = await reload(f, tab); after.go('A');
  assert.deepEqual([after.input.value, after.disk().A], ['original', 'original']);
  after.say('ruyi:thread-creating'); after.go('B', true);
  assert.deepEqual([after.input.value, after.disk()], ['replacement', { A: 'original', B: 'replacement' }]);
  const again = await reload(after, tab); again.go('B'); again.say('ruyi:thread-creating'); again.go('C', true);
  assert.equal(again.input.value, '');
});

test('the first sentence of all leaves before the box belongs to its new thread: the box is emptied then, later words stay', async () => {
  for (const [later, stays] of [['', ''], [' and more', 'and more']]) {
    const f = await draftBox(); type(f.input, 'first of all');
    f.say('ruyi:thread-creating'); f.now.id = 'N';
    const draft = { text: 'first of all', attachments: [], work: undefined };
    f.drafts.sending('N', draft); f.drafts.fly('N', draft, 0);
    if (later) type(f.input, 'first of all' + later);
    f.go('N', true); await tick();
    f.window('pagehide'); assert.deepEqual([f.input.value, f.disk().N || ''], [stays, stays]);
  }
});

test('what is written for a new task waits under its own name, and goes into the thread that is made for it, and into no other', async () => {
  const NEW = 'new-task', tab = memory(), f = await draftBox(memory(), undefined, tab);
  f.go('A'); type(f.input, 'for A'); f.go(NEW); assert.equal(f.input.value, ''); type(f.input, 'half a sen');
  f.go('B'); assert.equal(f.input.value, '', 'another thread was opened meanwhile'); f.go(NEW); assert.equal(f.input.value, 'half a sen');
  f.window('pagehide'); const after = await reload(f, tab); after.go(NEW); assert.equal(after.input.value, 'half a sen', 'after a reload');
  const other = await reload(f, tab); other.go('A'); assert.equal(other.input.value, 'for A', 'a reload that ends in another thread does not bring them there'); other.go(NEW); assert.equal(other.input.value, 'half a sen');
  after.say('ruyi:thread-creating'); type(after.input, 'half a sentence'); after.say('ruyi:thread-not-created'); assert.deepEqual([after.input.value, after.disk()[NEW]], ['half a sentence', 'half a sentence'], 'it could not be made');
  after.drafts.choose(NEW, { ref: 'w1' }); after.say('ruyi:thread-creating'); after.go('N', true); after.window('pagehide');
  assert.deepEqual([after.input.value, after.disk().N.text, after.disk().N.work, after.disk()[NEW], after.disk().A], ['half a sentence', 'half a sentence', { ref: 'w1' }, undefined, 'for A']);
  after.go(NEW); assert.equal(after.input.value, '', 'the next new task is empty');
});

test('the first sentence of a new task leaves before the box belongs to its thread', async () => {
  const f = await draftBox(); f.go('A'); f.go('new-task'); type(f.input, 'do it'); const draft = f.drafts.capture('', f.input.value, []);
  f.say('ruyi:thread-creating'); f.now.id = 'N'; f.drafts.goesAlong(); f.drafts.sending('N', draft); f.drafts.fly('N', draft, 0); f.go('N', true); await tick(); f.window('pagehide');
  assert.deepEqual([f.input.value, f.disk()], ['', {}]);
});

test('cancelling New keeps the original draft and the replacement once', async () => {
  for (const replacement of ['new words', '']) {
    const tab = memory(), f = await draftBox(memory(), undefined, tab);
    f.go('A'); type(f.input, 'original'); f.say('ruyi:thread-creating');
    f.input.selectionStart = 0; f.input.selectionEnd = f.input.value.length;
    f.input.dispatchEvent(new Event('beforeinput')); type(f.input, replacement); f.drafts.save();
    f.say('ruyi:thread-not-created');
    const expected = replacement ? 'original\nnew words' : 'original';
    assert.deepEqual([f.input.value, f.disk().A, f.boot()], [expected, expected, expected]);
    assert.equal(tab.map.has('wcw.newDraft'), false);
  }
});

test('another window edits the published addition while B is opening', async () => {
  for (const [earlier, local] of [['', ''], ['before\n', ' today']]) {
    const a = await draftBox(), b = await draftBox(a.storage);
    b.go('B'); a.go('A'); type(a.input, 'own'); if (earlier) a.drafts.write('B', earlier.trim());
    a.say('ruyi:thread-opening', { id: 'B' }); type(a.input, 'own review'); a.drafts.save();
    b.elsewhere(a.disk()); assert.equal(b.input.value, earlier + 'review');
    type(b.input, b.input.value + ' it'); b.drafts.save(); a.elsewhere(b.disk());
    if (local) { type(a.input, a.input.value + local); a.drafts.save(); a.elsewhere(a.disk()); }
    a.go('B');
    const expected = earlier + 'review it' + local;
    assert.deepEqual([a.input.value, a.disk().B], [expected, expected]);
  }
});

for (const reason of ['eviction', 'stale save']) test('keep unsent typing while B opens after ' + reason, async () => {
  const { fixture, deferred } = require('../lib/composer-race-fixture');
  const storage = memory(), opened = deferred(), sent = [];
  if (reason === 'eviction') {
    const all = { B: 'earlier' };
    for (let i = 0; i < 39; i++) all['thread' + i] = 'draft';
    storage.setItem('wcw.drafts', JSON.stringify(all));
  }
  const a = await draftBox(storage), b = await draftBox(storage);
  a.go('A'); a.say('ruyi:thread-opening', { id: 'B' }); type(a.input, 'unsent'); a.drafts.save();
  if (reason === 'eviction') b.elsewhere(a.disk());
  assert.equal(a.disk().B, reason === 'eviction' ? 'earlier\nunsent' : 'unsent');
  let waiting = true;
  const fx = fixture({ words: a.drafts, threadBeingOpened: () => waiting ? opened.promise : null,
    sayToThread: async body => { sent.push(body.message); return { channel: 'steer' }; } });
  const pending = fx.send(a.input.value);
  b.drafts.write('C', 'unrelated'); assert.equal(b.disk().B, undefined); a.elsewhere(b.disk());
  a.go('B'); fx.choose('B'); fx.nodes.promptInput.value = a.input.value;
  waiting = false; opened.resolve(true); await pending;
  assert.deepEqual([a.input.value, a.disk().B, a.disk().C], ['unsent', 'unsent', 'unrelated']);
  assert.deepEqual([sent, fx.toasts], [[], [['ownCopy.notSent']]]);
});

test('a send notice only applies to the published thread and text', async () => {
  for (const [id, text, extra] of [['C', 'run', ''], ['B', 'other', ''], ['B', 'run', ' later']]) {
    const f = await draftBox();
    f.go('A'); f.say('ruyi:thread-opening', { id: 'B' }); type(f.input, 'run'); f.drafts.save();
    f.elsewhere([id, text], 'wcw.draftSent');
    if (extra) { type(f.input, 'run' + extra); f.drafts.save(); }
    f.elsewhere({}); f.go('B');
    assert.equal(f.input.value, extra || 'run');
  }
});

test('sending the published draft elsewhere while B opens consumes it once, even with Enter pending', async () => {
  const { fixture, deferred } = require('../lib/composer-race-fixture');
  for (const [press, more] of [[true, ''], [false, ''], [true, ' again']]) {
    const a = await draftBox(), b = await draftBox(a.storage), opened = deferred(), sent = [];
    let waiting = true;
    const sayToThread = async body => { sent.push([body.sessionId, body.message]); return { channel: 'steer', queued: 1 }; };
    const first = fixture({ words: a.drafts, sayToThread, threadBeingOpened: () => waiting ? opened.promise : null });
    const second = fixture({ words: b.drafts, sayToThread });
    b.go('B'); second.choose('B'); second.state.sessionRelay = { sessionId: 'B', channel: 'steer', live: true };
    a.go('A'); type(a.input, 'own '); a.say('ruyi:thread-opening', { id: 'B' });
    type(a.input, 'own run'); a.drafts.save(); b.elsewhere(a.disk());
    assert.equal(b.input.value, 'run');
    const pending = press && first.send(a.input.value);
    if (more) type(a.input, a.input.value + more);
    const write = b.storage.setItem;
    b.storage.setItem = function (key, value) { write.call(this, key, value); if (key === 'wcw.draftSent') a.elsewhere(JSON.parse(value), key); };
    await second.send(b.input.value); b.drafts.save(); a.elsewhere(b.disk());
    assert.equal(b.storage.map.has('wcw.draftSent'), false);
    assert.deepEqual(b.disk(), { A: 'own ' });
    a.go('B'); first.choose('B'); first.nodes.promptInput.value = a.input.value;
    waiting = false; opened.resolve(true); await pending;
    assert.deepEqual(sent, [['B', 'run']]);
    b.elsewhere(a.disk());
    assert.deepEqual([a.input.value, b.input.value, a.disk().B], [more, more, more || undefined]);
  }
});

test('undoing a replacement while B opens leaves only subsequent typing for Enter', async () => {
  const { fixture, deferred } = require('../lib/composer-race-fixture');
  for (const [initial, more] of [['A only', ' for B'], ['A only', ''], ['A only!', '']]) {
    const f = await draftBox(), opened = deferred(), sent = []; let waiting = true;
    const fx = fixture({ words: f.drafts, threadBeingOpened: () => waiting ? opened.promise : null,
      sayToThread: async body => { sent.push(body.message); return { channel: 'steer' }; } });
    f.go('A'); type(f.input, initial); f.say('ruyi:thread-opening', { id: 'B' });
    if (initial !== 'A only') type(f.input, 'A only');
    f.input.selectionStart = 0; f.input.selectionEnd = f.input.value.length; f.input.dispatchEvent(new Event('beforeinput'));
    type(f.input, 'replacement'); f.drafts.save();
    f.input.value = 'A only'; f.input.dispatchEvent(Object.assign(new Event('input'), { inputType: 'historyUndo' }));
    if (more) type(f.input, f.input.value + more);
    const pending = fx.send(f.input.value); f.go('B'); fx.choose('B'); fx.nodes.promptInput.value = f.input.value;
    waiting = false; opened.resolve(true); await pending;
    assert.deepEqual([sent, f.drafts.draftOf('A')], [more ? ['for B'] : [], 'A only']);
    if (!more) assert.equal(f.input.value, '');
  }
});

test('undoing Ctrl+Backspace after a partial cut keeps the restored word in A when Enter precedes B', async () => {
  const { fixture, deferred } = require('../lib/composer-race-fixture');
  const f = await draftBox(), opened = deferred(), sent = []; let waiting = true;
  const fx = fixture({ words: f.drafts, threadBeingOpened: () => waiting ? opened.promise : null,
    sayToThread: async body => { sent.push([body.sessionId, body.message]); return { channel: 'steer' }; } });
  f.go('A'); type(f.input, 'private note'); f.say('ruyi:thread-opening', { id: 'B' });
  const edit = (inputType, start, end, value) => {
    f.input.selectionStart = start; f.input.selectionEnd = end;
    page.fire(f.input, 'beforeinput', { inputType });
    f.input.value = value; page.fire(f.input, 'input', { inputType });
  };
  edit('deleteByCut', 7, 12, 'private');
  edit('deleteWordBackward', 7, 7, '');
  edit('historyUndo', 0, 0, 'private');
  const pending = fx.send(f.input.value); f.go('B'); fx.choose('B'); fx.nodes.promptInput.value = f.input.value;
  waiting = false; opened.resolve(true); await pending;
  assert.deepEqual([sent, f.input.value, f.disk()], [[], '', { A: 'private' }]);
});

test('the steward column recovers only unreadable queued files, once and without the caption', async t => {
  await (await page.load('i18n.js')).initI18n('en-US');
  const { createThreadComposer } = await page.load('steward-thread-composer.js');
  const picture = { id: 'photo', name: 'picture.png' }, tray = [picture, { id: 'doc', name: 'read.txt' }];
  const f = await draftBox(memory(), undefined, null, (id, files) => { assert.equal(id, 'A'); tray.push(...files); });
  const input = box(), api = page.api;
  t.after(() => { page.api = api; });
  page.api = async () => ({ ok: true, channel: 'steer', queued: 1, queueId: 'q' });
  const column = createThreadComposer({ byId: () => input, id: () => 'A', note() {}, fail: assert.fail, after() {} });
  column.connect({ drafts: f.drafts, trayAt: () => ({ list: () => tray.slice(), render() {}, uploading: () => false }),
    filesGone: () => { tray.length = 0; } });
  input.value = 'caption'; await column.submit();
  assert.deepEqual([input.value, tray], ['', []]);
  const failed = { session: { messages: [{ steered: true, queueId: 'q', failedAttachmentIds: ['photo'] }] } };
  column.seen('A', failed); column.seen('A', failed);
  assert.deepEqual([tray, input.value, f.drafts.draftOf('A')], [[picture], '', '']);
});

test('a key writes nothing to the disk; closing the window a tenth of a second later loses nothing', async () => {
  const f = await draftBox();
  f.go('A'); const before = f.storage.writes;
  type(f.input, 'h'); type(f.input, 'ha'); type(f.input, 'half');
  assert.equal(f.storage.writes, before, 'nothing written while the keys come');
  assert.equal(f.drafts.draftOf('A'), 'half', 'in memory it is there at once');
  await tick(100); f.window('pagehide');
  assert.deepEqual([f.disk(), f.boot()], [{ A: 'half' }, 'half']);
  type(f.input, 'half a'); await tick(450);
  assert.deepEqual([f.disk(), f.boot()], [{ A: 'half a' }, 'half a'], 'after a pause it is written by itself');
  type(f.input, 'left'); f.input.dispatchEvent(new Event('blur'));
  assert.deepEqual(f.disk(), { A: 'left' });
  type(f.input, ''); f.window('beforeunload');
  assert.deepEqual([f.disk(), f.boot()], [{}, null], 'an emptied box does not come back');
});

test('whoever types on and on is written, too; another window does not take the words that are not on the disk yet', async () => {
  const f = await draftBox();
  f.go('A');
  for (let i = 1, end = Date.now() + 1500; Date.now() < end; i += 1) { type(f.input, 'x'.repeat(i)); await tick(60); }
  assert.ok((f.disk().A || '').length > 3, 'written within the longest wait');
  type(f.input, 'mine'); f.elsewhere({ A: 'old', B: 'theirs' }); f.window('pagehide');
  assert.deepEqual(f.disk(), { B: 'theirs', A: 'mine' });
});

test('changing the thread: every draft to its own, written at once', async () => {
  const f = await draftBox();
  f.go('A'); type(f.input, 'for A'); f.go('B');
  assert.deepEqual([f.input.value, f.disk()], ['', { A: 'for A' }]);
  type(f.input, 'for B'); f.go('A');
  assert.deepEqual([f.input.value, f.disk()], ['for A', { A: 'for A', B: 'for B' }]);
  f.drafts.write('C', 'typed in the column', true); assert.equal(f.disk().C, undefined); f.drafts.save(); assert.equal(f.disk().C, 'typed in the column');
});

test('words typed after the click belong to the thread that was clicked', async () => {
  const f = await draftBox();
  f.go('A'); type(f.input, 'for A'); f.go('B'); type(f.input, 'old words of B'); f.go('A');
  f.say('ruyi:thread-opening', { id: 'B' }); type(f.input, 'for A and more'); f.go('B');
  assert.deepEqual([f.input.value, f.disk()], ['old words of B\nand more', { A: 'for A', B: 'old words of B\nand more' }]);
  // Clicked on C, typed, then on D: the words stay with C. D could not be opened: what was typed since goes back to where the page is.
  f.say('ruyi:thread-opening', { id: 'C' }); type(f.input, f.input.value + ' to C'); f.say('ruyi:thread-opening', { id: 'D' });
  assert.deepEqual([f.input.value, f.drafts.draftOf('C')], ['old words of B\nand more', 'to C']);
  type(f.input, 'old words of B\nand more!'); f.say('ruyi:thread-not-created');
  assert.deepEqual([f.input.value, f.drafts.draftOf('B'), f.drafts.draftOf('D')], ['old words of B\nand more!', 'old words of B\nand more!', '']);
  // Nobody typed: only the draft of the other thread is shown.
  f.say('ruyi:thread-opening', { id: 'A' }); f.go('A'); assert.equal(f.input.value, 'for A');
});

test('the page is reloaded while a thread opens: each thread gets back what was written for it', async () => {
  const f = await draftBox();
  f.go('B'); type(f.input, 'earlier'); f.go('A'); type(f.input, 'own');
  f.say('ruyi:thread-opening', { id: 'B' });
  for (const more of ['one', 'one more']) { type(f.input, 'own ' + more); f.window('pagehide'); assert.deepEqual([f.disk(), f.boot()], [{ A: 'own', B: 'earlier\n' + more }, 'own']); }
  const after = await draftBox(f.storage); after.input.value = f.boot(); after.go('A'); assert.equal(after.input.value, 'own'); after.go('B'); assert.equal(after.input.value, 'earlier\none more');
  // No reload, and another window writes meanwhile: once is enough.
  f.elsewhere(f.disk()); f.go('B'); assert.equal(f.input.value, 'earlier\none more');
  // It could not be opened: the words go back to the thread on the screen, on the disk as well.
  f.go('A'); f.say('ruyi:thread-opening', { id: 'B' }); type(f.input, 'own two'); f.window('pagehide'); f.say('ruyi:thread-not-created');
  assert.deepEqual([f.input.value, f.disk(), f.boot()], ['own two', { A: 'own two', B: 'earlier\none more' }, 'own two']);
});

test('a draft saved elsewhere while B opens survives the save of A, with any local addition once', async () => {
  for (const more of ['', ' here']) {
    const f = await draftBox(); f.go('A'); type(f.input, 'own'); f.say('ruyi:thread-opening', { id: 'B' });
    if (more) { type(f.input, 'own' + more); f.drafts.save(); }
    f.elsewhere({ A: 'own', B: 'elsewhere' }); f.go('B');
    const expected = more ? 'elsewhere\nhere' : 'elsewhere';
    assert.deepEqual([f.input.value, f.disk()], [expected, { A: 'own', B: expected }]);
  }
});

test('a refusal while B opens is restored in A even after an immediate reload', async () => {
  const f = await draftBox(); f.go('A'); type(f.input, 'only A');
  const fx = require('../lib/composer-race-fixture').fixture({ words: f.drafts });
  fx.choose('A'); const pending = fx.send(f.input.value); await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.input.value, ''); f.say('ruyi:thread-opening', { id: 'B' });
  fx.streams[0].reject(Object.assign(new Error('refused'), { status: 409 })); await pending;
  assert.equal(f.storage.map.has('wcw.flight'), false);
  const reload = await draftBox(f.storage); reload.input.value = f.boot() || ''; reload.go('A');
  assert.deepEqual([reload.input.value, reload.drafts.draftOf('B')], ['only A', '']);
});

test('replacing the whole draft while B opens dates the reply from the first keystroke', async t => {
  const { fixture, deferred } = require('../lib/composer-race-fixture');
  const { sayToThread, questions } = await page.load('thread-say.js');
  const { functionBlock } = require('../lib/source-slice'), { PUBLIC } = require('../lib/page-dom');
  const source = require('node:fs').readFileSync(require('node:path').join(PUBLIC, 'js/interaction-prompts.js'), 'utf8');
  const queue = [{ id: 'earlier', sessionId: 'B', type: 'question', addedAt: 8000 }], original = { ...questions }, api = page.api;
  t.after(() => { Object.assign(questions, original); page.api = api; });
  new Function('questions', 'queue', functionBlock(source, 'shownQuestions') + ';shownQuestions(queue);')(questions, { list: () => queue });
  let body; page.api = async (_, options) => { body = JSON.parse(options.body); return { channel: 'answer' }; };
  const f = await draftBox(); f.go('A'); type(f.input, 'own'); f.say('ruyi:thread-opening', { id: 'B' });
  const opened = deferred(); let waiting = true;
  const fx = fixture({ words: f.drafts, sayToThread, threadBeingOpened: () => waiting ? opened.promise : null });
  let now = 9900; t.mock.method(Date, 'now', () => now);
  f.input.selectionStart = 0; f.input.selectionEnd = f.input.value.length; f.input.dispatchEvent(new Event('beforeinput'));
  type(f.input, 'y'); now = 10000; type(f.input, 'yes');
  const pending = fx.send('yes');
  queue.push({ id: 'later', sessionId: 'B', type: 'question', addedAt: 10100 });
  now = 11100; f.go('B'); fx.choose('B'); fx.state.sessionRelay = { sessionId: 'B', channel: 'answer', live: true };
  assert.deepEqual([f.input.value, f.drafts.begun('B')], ['yes', 9900]);
  waiting = false; opened.resolve(true); await pending;
  assert.deepEqual([body.sessionId, body.message, body.asked], ['B', 'yes', ['earlier']]);
});

test('while a thread opens the box still shows the draft of the last one: whoever puts other words in its place writes to the opened one, and the draft stays', async () => {
  const over = (f, text) => { f.input.selectionStart = 0; f.input.selectionEnd = f.input.value.length; f.input.dispatchEvent(new Event('beforeinput')); type(f.input, text); f.input.selectionStart = f.input.selectionEnd = f.input.value.length; };
  const begin = async () => { const f = await draftBox(); f.go('A'); type(f.input, 'draft of A'); f.say('ruyi:thread-opening', { id: 'B' }); return f; };
  let f = await begin(); over(f, 'd'); type(f.input, 'different'); assert.equal(f.drafts.wordsAhead(), 'different', 'selected all and typed');
  f.window('pagehide'); assert.deepEqual([f.disk(), f.boot()], [{ A: 'draft of A', B: 'different' }, 'draft of A']);
  f.go('B'); assert.deepEqual([f.input.value, f.disk()], ['different', { A: 'draft of A', B: 'different' }]);
  f = await begin(); for (const text of ['draft', 'd', '', 'n', 'new']) type(f.input, text); f.go('B'); assert.deepEqual([f.input.value, f.drafts.draftOf('A')], ['new', 'draft of A'], 'emptied key by key');
  f = await begin(); over(f, ''); f.go('B'); assert.deepEqual([f.input.value, f.drafts.draftOf('A')], ['', 'draft of A'], 'only emptied');
  f = await begin(); over(f, ''); f.say('ruyi:thread-opening', { id: 'C' }); f.go('C'); assert.deepEqual([f.input.value, f.drafts.draftOf('A')], ['', 'draft of A'], 'and then another one');
  f = await begin(); over(f, 'new'); f.say('ruyi:thread-not-created'); assert.equal(f.input.value, 'draft of A\nnew', 'not opened: both');
  f = await begin(); type(f.input, 'Draft of A'); f.go('B'); assert.deepEqual([f.input.value, f.drafts.draftOf('A')], ['', 'Draft of A'], 'a word corrected: still that draft');
});

test('reload while B opens keeps its full paste separate from A and the capped thread copy', async () => {
  for (const own of ['', 'own ']) {
    const tab = memory(), f = await draftBox(memory(), undefined, tab);
    const text = 'x'.repeat(99999) + '🌍IMPORTANT TAIL';
    f.go('A'); type(f.input, own); f.say('ruyi:thread-opening', { id: 'B' });
    type(f.input, own + text); f.window('pagehide');
    assert.equal(f.disk().B.length, 99999);
    const after = await reload(f, tab); after.go('A');
    assert.equal(after.input.value, own);
    after.go('B'); assert.equal(after.input.value.length, text.length); assert.ok(after.input.value === text);
    assert.ok(after.boot() === text);
    assert.equal(tab.map.has('wcw.openingDraft'), false);
  }
});

test('the full copy is released when the opening finishes, fails or is superseded', async () => {
  for (const end of ['shown', 'failed', 'superseded']) {
    const tab = memory(), f = await draftBox(memory(), undefined, tab);
    f.go('A'); f.say('ruyi:thread-opening', { id: 'B' });
    type(f.input, 'x'.repeat(100000) + 'tail'); f.drafts.save();
    assert.equal(tab.map.has('wcw.openingDraft'), true);
    if (end === 'shown') f.go('B');
    if (end === 'failed') f.say('ruyi:thread-not-created');
    if (end === 'superseded') f.say('ruyi:thread-opening', { id: 'C' });
    assert.equal(tab.map.has('wcw.openingDraft'), false, end);
    assert.ok(f.drafts.draftOf(end === 'failed' ? 'A' : 'B').endsWith('tail'));
  }
});

test('another window can only consume the part of a long provisional draft that was published', async () => {
  const tab = memory(), f = await draftBox(memory(), undefined, tab);
  f.go('A'); f.drafts.write('B', 'earlier'); f.say('ruyi:thread-opening', { id: 'B' });
  type(f.input, 'x'.repeat(99992) + 'tail'); f.drafts.save();
  assert.equal(f.disk().B.length, 100000);
  f.elsewhere(['B', f.disk().B], 'wcw.draftSent'); f.elsewhere({}); f.go('B');
  assert.equal(f.input.value, 'tail');
});

test('a very long paste survives reload and the thread copy ends at a character boundary', async () => {
  let told = 0; const text = 'x'.repeat(99999) + '🌍THE END', f = await draftBox(memory(), () => { told += 1; });
  f.go('A'); type(f.input, text); f.window('pagehide'); assert.deepEqual([f.disk().A.length, f.boot().length, told], [99999, text.length, 1]);
  f.go('B'); f.go('A'); assert.ok(f.input.value === text, 'whole after another thread');
  f.go('B'); f.elsewhere({ A: f.disk().A, B: 'other' }); f.go('A'); assert.ok(f.input.value === text, 'whole after another window has written');
  type(f.input, text + '!'); f.drafts.save(); assert.equal(told, 1);
  f.drafts.gone('A', f.drafts.sending('A', f.drafts.snapshot('A'))); assert.deepEqual([f.input.value, f.disk()], ['', { B: 'other' }]);
  type(f.input, text); f.drafts.save(); assert.equal(told, 2, 'the next one is another draft');
  const after = await reload(f); after.go('A'); assert.ok(after.input.value === text, 'after a reload: once');
  const other = await reload(f); other.go('B'); assert.equal(other.input.value, 'other');
});

test('a long active draft before any thread survives startup, with a safe fallback when full', async () => {
  const text = 'x'.repeat(99999) + '🌍THE END', f = await draftBox();
  type(f.input, text); f.window('pagehide'); assert.ok((await reload(f)).input.value === text);
  const write = f.storage.setItem;
  f.storage.setItem = function (key, value) { if (value.length > 100000) throw new Error('quota'); write.call(this, key, value); };
  type(f.input, text + '!'); f.window('pagehide'); assert.ok(f.boot() === 'x'.repeat(99999));
});

test('the height is measured when a line came or went, not at every key; one function for the three boxes', async () => {
  const { growTyped } = await page.load('util.js');
  let measured = 0, height = '';
  const lines = text => text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 10)), 0);
  const ta = { value: '', clientWidth: 100, style: { get height() { return height; }, set height(value) { if (value === 'auto') measured += 1; height = value; } },
    get scrollHeight() { return Math.max(lines(this.value) * 20, parseInt(height, 10) || 0); } };
  const key = text => { const was = measured; ta.value = text; growTyped(ta); return measured - was; };
  key('a');
  assert.deepEqual(['ab', 'abc', 'abXc', 'abXcdefghi'].map(key), [0, 0, 0, 0], 'a key within the line');
  assert.deepEqual([key('abXcdefghij'), height], [1, '40px'], 'a new line');
  assert.deepEqual([key('abXcdefghi'), height], [0, '40px'], 'one letter less: only after a pause');
  await tick(200); assert.deepEqual([measured > 0, height], [true, '20px']);
  key('1\n2\n3'); assert.equal(height, '60px'); key('1'); assert.equal(height, '20px', 'cut away: at once'); key('1\n2\n3'); key(''); assert.equal(height, '20px');
  key('x\n'.repeat(30)); assert.equal(height, '260px'); assert.equal(key('x\n'.repeat(30) + 'more\nand more'), 0, 'at the top there is nothing to measure');
  key('1\n2\n3\n4\n5'); assert.equal(height, '100px'); ta.value = ''; height = ''; key('1\n2\n3\n4\n5'); assert.equal(height, '100px', 'sent, the box emptied by the page, the same words pasted again');
  height = '180px'; key('short'); assert.equal(height, '180px', 'pulled by hand: left alone');
  const fs = require('node:fs'), path = require('node:path'), js = path.join(__dirname, '../../ruyi-workbench/app/public');
  for (const file of ['app.js', 'js/steward-composer.js', 'js/steward-thread-composer.js']) assert.match(fs.readFileSync(path.join(js, file), 'utf8'), /growTyped\((ta|input)\)/, file);
});

test('changed one\'s mind while a thread opens: words and files stay with the thread they were meant for', async () => {
  const { createThreadOpening } = await page.load('thread-opening.js'), { createAttachmentTray } = await page.load('attachment-tray.js'), { state } = await page.load('state.js');
  const wasApi = page.api, wasReader = globalThis.FileReader;
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:'; setTimeout(() => this.onload(), 0); } };
  page.api = async (url, options) => ({ ok: true, file: { id: JSON.parse(options.body).name, name: JSON.parse(options.body).name, size: 3 } });
  try {
    page.fromIndex(); const f = await draftBox(), tray = createAttachmentTray();
    // The page has one document; the drafts of this file listen on their own.
    const say = (name, detail) => { document.dispatchEvent(Object.assign(new Event(name), { detail })); f.say(name, detail); };
    const events = { dispatchEvent: event => say(event.type, event.detail), querySelector: which => document.querySelector(which) };
    Object.assign(state, { config: {}, sessions: [], attachments: [], uploading: 0, openingThread: null, currentSession: null });
    const opener = patience => createThreadOpening({ state, repaint: () => {}, documentRef: events, patience });
    let opening = opener(60000);
    const show = id => { state.currentSession = { id }; document.dispatchEvent(Object.assign(new Event('ruyi:thread-shown'), { detail: {} })); f.go(id); };
    const land = (id, seq) => { show(id); opening.end(seq); };
    const add = (name, id) => tray.uploadFiles([{ name, size: 3 }], id), files = () => state.attachments.map(file => file.name);
    show('A'); type(f.input, 'draft A'); await add('a.pdf');
    // To B, typed and pasted, then back to A: they are with B.
    opening.begin('B', 1); type(f.input, 'draft A for B'); await add('b.pdf'); await add('a2.pdf', 'A'); assert.deepEqual(files(), ['a.pdf', 'b.pdf', 'a2.pdf'], 'seen at once');
    opening.begin('A', 2); assert.deepEqual([f.input.value, f.drafts.draftOf('A'), f.drafts.draftOf('B'), files()], ['draft A', 'draft A', 'for B', ['a.pdf', 'a2.pdf']]);
    // B opens: both are there. One still on its way comes along, too.
    opening.begin('B', 3); const late = add('late.pdf'); land('B', 3); assert.equal(state.uploading, 1); await late; assert.deepEqual([f.input.value, files()], ['for B', ['b.pdf', 'late.pdf']]);
    // To C, pasted, then to D; D cannot be opened: what was pasted for it stays on the screen like the words.
    opening.begin('C', 4); await add('c.pdf'); opening.begin('D', 5); await add('d.pdf'); assert.deepEqual(files(), ['b.pdf', 'late.pdf', 'd.pdf']); opening.end(5);
    assert.deepEqual(files(), ['b.pdf', 'late.pdf', 'd.pdf']); land('C', 6); assert.deepEqual(files(), ['c.pdf']);
    // Enter in the moment between the thread and its box: it is still waited for, and the words are those for it.
    opening.begin('A', 8); type(f.input, f.input.value + '!'); state.currentSession = { id: 'A' }; opening.end(8); assert.deepEqual([state.openingThread, f.drafts.wordsAhead()], [null, '!']);
    const between = opening.waiting(); show('A'); assert.equal(await between, true); assert.equal(opening.waiting(), null); assert.deepEqual([f.input.value, files()], ['draft A\n!', ['a.pdf', 'a2.pdf']]);
    type(f.input, 'draft A'); show('C');
    // The server is silent: after a while the page is that of the old thread again, and the other one still comes when it comes.
    opening = opener(60); opening.begin('A', 7); type(f.input, 'later'); const waited = opening.waiting(), stop = document.querySelector('.composer-actions'); assert.equal(stop ? stop.inert : true, true);
    assert.equal(await waited, false); assert.deepEqual([state.openingThread, stop ? stop.inert : false, f.input.value, f.drafts.draftOf('A')], [null, false, '', 'draft A\nlater']);
    land('A', 7); assert.deepEqual([f.input.value, files()], ['draft A\nlater', ['a.pdf', 'a2.pdf']]);
    // The open thread is taken away, so there is none of before. What is written and pasted while B is on its way is for B all the same, also when C is opened instead.
    opening = opener(60000); const before = f.drafts.draftOf('C'); state.currentSession = null; say('ruyi:thread-gone', { id: 'A' });
    opening.begin('B', 9); type(f.input, f.input.value + ' and for B'); await add('b2.pdf'); opening.begin('C', 10); await tick();
    assert.equal(f.drafts.draftOf('B'), 'for B\nand for B'); assert.ok(!files().includes('b2.pdf'));
    land('C', 10); assert.deepEqual([f.input.value, files()], [before, ['c.pdf']], 'neither that nor the words of the thread that is gone');
    opening.begin('B', 11); land('B', 11); assert.deepEqual([f.input.value, files()], ['for B\nand for B', ['b.pdf', 'late.pdf', 'd.pdf', 'b2.pdf']]);
    // Nobody has gone to another one: it is there when the thread is, and Enter knows which words are meant.
    state.currentSession = null; say('ruyi:thread-gone', { id: 'B' }); type(f.input, ''); opening.begin('C', 12); type(f.input, 'more for C'); await add('c2.pdf'); assert.equal(f.drafts.wordsAhead(), 'more for C');
    land('C', 12); assert.deepEqual([f.input.value, files()], ['more for C', ['c.pdf', 'c2.pdf']]);
  } finally { page.api = wasApi; globalThis.FileReader = wasReader; Object.assign(state, { currentSession: null, attachments: [], uploading: 0, openingThread: null }); }
});

test('a page that has just been opened: what is written and pasted while the first thread is on its way goes to the one that was clicked, also through a reload', async () => {
  const { createAttachmentTray } = await page.load('attachment-tray.js'), { state } = await page.load('state.js'), wasApi = page.api, wasReader = globalThis.FileReader;
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:'; setTimeout(() => this.onload(), 0); } };
  page.api = async (url, options) => ({ ok: true, file: { id: JSON.parse(options.body).name, name: JSON.parse(options.body).name, size: 3 } });
  const storage = memory(), heard = document.listeners; storage.map.set('wcw.draft', 'of last time');
  document.listeners = {};   // the trays of the tests before would take the files, too
  try {
    page.fromIndex(); const f = await reload({ storage }), tray = createAttachmentTray(), files = () => state.attachments.map(file => file.name);
    Object.assign(state, { config: {}, sessions: [], attachments: [], uploading: 0, openingThread: null, currentSession: null });
    const say = (name, detail = {}) => { document.dispatchEvent(Object.assign(new Event(name), { detail })); f.say(name, detail); };
    const add = name => tray.uploadFiles([{ name, size: 3 }]), show = id => { state.currentSession = { id }; document.dispatchEvent(Object.assign(new Event('ruyi:thread-shown'), { detail: {} })); f.go(id); };
    assert.equal(f.input.value, 'of last time'); await add('before.pdf');
    say('ruyi:thread-opening', { id: 'B' }); type(f.input, 'of last time and for B'); await add('b.pdf');
    f.window('pagehide'); assert.deepEqual([f.boot(), f.disk().B], ['of last time', 'and for B'], 'a reload here loses nothing and gives it to B');
    say('ruyi:thread-opening', { id: 'C' }); show('C'); assert.deepEqual([f.input.value, files()], ['of last time', ['before.pdf']]);
    show('B'); assert.deepEqual([f.input.value, files()], ['and for B', ['b.pdf']]);
    // The thread in front was deleted; the page is closed before the next one has come.
    state.currentSession = null; say('ruyi:thread-gone', { id: 'B' }); say('ruyi:thread-opening', { id: 'D' }); type(f.input, f.input.value + ' for D'); f.window('pagehide');
    assert.equal(f.disk().D, 'for D'); type(f.input, 'and for B'); f.window('pagehide'); assert.equal(f.disk().D, undefined, 'taken back');
    // One that cannot be read: the words stay in the box, and only there.
    type(f.input, 'and for B once more'); f.window('pagehide'); assert.equal(f.disk().D, 'once more'); say('ruyi:thread-not-created'); f.window('pagehide'); assert.deepEqual([f.input.value, f.disk().D], ['and for B once more', undefined]);
  } finally { document.listeners = heard; page.api = wasApi; globalThis.FileReader = wasReader; Object.assign(state, { currentSession: null, attachments: [], uploading: 0, openingThread: null }); }
});

test('a thread is pressed on the page of a new task: what stands beside the box chooses nothing until it is there', async () => {
  const { createThreadOpening } = await page.load('thread-opening.js'); page.fromIndex();
  const state = { sessions: [], currentSession: null, newTask: true, openingThread: null }, say = []; const head = document.querySelector('.composer-actions');
  const opening = createThreadOpening({ state, repaint: () => {}, documentRef: { dispatchEvent: event => say.push([event.type, event.detail?.id]), querySelector: which => document.querySelector(which) }, patience: 30 });
  opening.begin('B', 1); assert.equal(head.inert, true); await tick(60);
  assert.deepEqual([head.inert, state.openingThread, say.at(-1)[0]], [false, null, 'ruyi:thread-not-created'], 'it takes long: the new task can be used again');
  Object.assign(state, { newTask: false }); opening.begin('B', 2); assert.equal(head.inert, false, 'nothing at all is open: nothing to press wrongly'); opening.drop();
});

test('the first New thread of a page, and one that is given up for another thread: files and words go to the thread that was clicked', async () => {
  const { createAttachmentTray } = await page.load('attachment-tray.js'), { createSessionExperienceDomain } = await page.load('session-experience.js'), { state } = await page.load('state.js');
  const { functionBlock } = require('../lib/source-slice'), { PUBLIC } = require('../lib/page-dom');
  const wasApi = page.api, wasReader = globalThis.FileReader, wasStorage = globalThis.addEventListener;
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:'; setTimeout(() => this.onload(), 0); } };
  const f = server(), held = new Map(), hold = name => { let release; held.set(name, { wait: new Promise(yes => { release = yes; }), release }); return () => { held.delete(name); release(); }; };
  let made = 0;
  page.api = async (url, options) => {
    if (url === '/api/upload') return { ok: true, file: { id: JSON.parse(options.body).name, name: JSON.parse(options.body).name, size: 3 } };
    if (url === '/api/sessions' && options?.method === 'POST') { const id = 'new' + (made += 1); f.put(id); await held.get('new')?.wait; return { session: { id, messages: [] } }; }
    const id = /^\/api\/sessions\/([^?]+)\?view=transcript/.exec(url)?.[1];
    if (id) { await held.get(id)?.wait; return f.api(url); }
    return { ok: true, sessions: [], grants: [] };
  };
  try {
    page.fromIndex(); Object.assign(state, { config: {}, sessions: [], attachments: [], uploading: 0, openingThread: null, currentSession: null });
    const input = document.getElementById('promptInput'), tray = createAttachmentTray(), { createComposerDrafts } = await page.load('composer-drafts.js');
    globalThis.addEventListener = () => {};
    const drafts = createComposerDrafts({ input, currentId: () => state.currentSession?.id || '', storage: memory(), tabStorage: null, pause: 0 });
    const domain = createSessionExperienceDomain({ renderStaticMessage: () => document.createElement('div') }), add = name => tray.uploadFiles([{ name, size: 3 }]), files = () => state.attachments.map(file => file.name);
    const app = require('node:fs').readFileSync(require('node:path').join(PUBLIC, 'app.js'), 'utf8');
    const newThread = new Function('$', 'state', 'drafts', 'captureAttachmentCleanup', 'newSession', 'autoGrow', 'toast', 'apiErrText', 'isNextLook', 'hushComposer',
      'let composerEditSequence = 0;' + functionBlock(app, 'startFromRail') + functionBlock(app, 'clearThreadStage') + 'return startFromRail;')(id => document.getElementById(id), state, drafts, tray.captureAttachmentCleanup, domain.newSession, () => {}, () => {}, String, () => false, () => {});
    await newThread(); await tick(); await newThread(); await tick(); assert.equal(state.currentSession.id, 'new2');
    const release = hold('new1'), opened = domain.openSession('new1'); await add('for-1.txt'); release(); await opened; await tick();
    assert.deepEqual([state.currentSession.id, files()], ['new1', ['for-1.txt']], 'pasted while it opened');
    await domain.openSession('new2'); await tick(); assert.deepEqual(files(), []); type(input, 'draft of 2');
    // A new one is asked for; before it is there, thread 1 is clicked. The late answer about the new one changes nothing any more.
    const create = hold('new'), show = hold('new1'), given = newThread(), chosen = domain.openSession('new1');
    type(input, 'draft of 2 and for 1'); await add('b.txt'); create(); await given; await tick(5); assert.equal(input.value, 'draft of 2 and for 1');
    type(input, 'draft of 2 and for 1!'); show(); await chosen; await tick();
    assert.deepEqual([state.currentSession.id, input.value, files()], ['new1', 'and for 1!', ['for-1.txt', 'b.txt']]);
    await domain.openSession('new2'); await tick(); assert.deepEqual([input.value, files()], ['draft of 2', []]);
  } finally { page.api = wasApi; globalThis.FileReader = wasReader; globalThis.addEventListener = wasStorage; Object.assign(state, { currentSession: null, attachments: [], uploading: 0, openingThread: null }); }
});

// A server with threads: it answers the mark as 02 sessionMessagesDelta does, with a stand-in for the hash.
function server() {
  const threads = new Map(), asked = [], stamp = (list, n = list.length) => `m1.${n}.${list.slice(0, n).map(m => m.content).join('/')}`;
  const api = async path => {
    asked.push(path);
    const url = new URL(path, 'http://x'), id = decodeURIComponent(url.pathname.split('/').pop()), one = threads.get(id), from = url.searchParams.get('fromIndex');
    if (!one) throw new Error('gone');
    const head = { id, title: one.title, turnSeq: one.messages.length }, messages = structuredClone(one.messages);
    if (from !== null && url.searchParams.get('prefixStamp') === stamp(one.messages, Number(from))) return { ok: true, session: { ...head, messages: messages.slice(Number(from)) }, messagesFrom: Number(from), messageCount: messages.length, messagesStamp: stamp(one.messages) };
    return { ok: true, session: { ...head, messages }, messagesStamp: stamp(one.messages) };
  };
  const put = (id, ...texts) => threads.set(id, { title: 'thread ' + id, messages: texts.map(content => ({ role: 'user', content })) });
  return { api, asked, threads, put };
}

test('going back asks with the mark: unchanged brings no messages, changed elsewhere brings the new ones, rewritten the whole', async () => {
  const { createThreadCopies } = await page.load('thread-copies.js'), { rememberMessagesStamp } = await page.load('chat-stream-runtime.js');
  const f = server(), copies = createThreadCopies({ api: f.api, documentRef: null, later: run => run(), most: 2, chars: 60 });
  const open = async id => { const res = await copies.read(id); rememberMessagesStamp(res.session.messages, res.messagesStamp); return res.session; };
  const said = session => session.messages.map(m => m.content);
  f.put('A', 'one', 'two'); const first = await open('A'); assert.equal(f.asked[0], '/api/sessions/A?view=transcript');
  copies.keep(first); const again = await open('A');
  assert.match(f.asked.at(-1), /fromIndex=2&prefixStamp=/); assert.deepEqual(said(again), ['one', 'two']); assert.equal(again.messages[0], first.messages[0], 'the same rows');
  f.put('A', 'one', 'two', 'said elsewhere'); f.threads.get('A').title = 'renamed'; const fresh = await open('A');
  assert.deepEqual([said(fresh), fresh.title], [['one', 'two', 'said elsewhere'], 'renamed']);
  f.put('A', 'one', 'changed'); assert.deepEqual(said(await open('A')), ['one', 'changed']);
  first.messages.push({ role: 'system', content: 'put in by the page' }); await open('A'); assert.doesNotMatch(f.asked.at(-1), /fromIndex/, 'a copy the page added to is not asked with');
  // Two are kept, the oldest goes first; one over the size alone stays, with it nothing else.
  for (const id of ['B', 'C', 'D']) { f.put(id, 'x'); copies.keep(await open(id)); } assert.deepEqual(copies.held(), ['C', 'D']);
  f.put('L', 'l'.repeat(200)); copies.keep(await open('L')); assert.deepEqual(copies.held(), ['L']);
});

test('a file added while a thread opens is uploaded for that thread: its model decides what becomes of a picture', async () => {
  const { createThreadOpening } = await page.load('thread-opening.js'), { createAttachmentTray } = await page.load('attachment-tray.js'), { state } = await page.load('state.js');
  const wasApi = page.api, wasReader = globalThis.FileReader, sent = [];
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:'; setTimeout(() => this.onload(), 0); } };
  page.api = async (url, options) => { const body = JSON.parse(options.body); sent.push([body.name, body.sessionId]); return { ok: true, file: { id: body.name, name: body.name, size: 3 } }; };
  try {
    page.fromIndex(); const tray = createAttachmentTray();
    Object.assign(state, { config: {}, sessions: [], attachments: [], uploading: 0, openingThread: null, currentSession: null });
    const opening = createThreadOpening({ state, repaint: () => {}, documentRef: { dispatchEvent: event => document.dispatchEvent(event), querySelector: () => null }, patience: 60000 });
    const show = id => { state.currentSession = { id }; document.dispatchEvent(Object.assign(new Event('ruyi:thread-shown'), { detail: {} })); };
    const add = (name, id) => tray.uploadFiles([{ name, size: 3 }], id);
    show('A'); await add('a.pdf');
    opening.begin('B', 1); await add('b.pdf'); await add('named.pdf', 'A'); show('B'); opening.end(1); await add('after.pdf');
    // "new thread" is pressed and the thread is not there yet: its model is the one of a new thread, so none is named.
    const failed = tray.captureAttachmentCleanup; failed(); await add('new.pdf');
    assert.deepEqual(sent, [['a.pdf', 'A'], ['b.pdf', 'B'], ['named.pdf', 'A'], ['after.pdf', 'B'], ['new.pdf', '']]);
  } finally { document.dispatchEvent(new Event('ruyi:thread-not-created')); page.api = wasApi; globalThis.FileReader = wasReader; Object.assign(state, { currentSession: null, attachments: [], uploading: 0, openingThread: null }); }
});

test('the line about a busy folder and the earlier consent take no click while another thread is read', async () => {
  const { createThreadOpening } = await page.load('thread-opening.js');
  const { createChatStreamRuntime } = await page.load('chat-stream-runtime.js'), { createTurnActivity, describeTurnActivity } = await page.load('turn-activity.js');
  page.fromIndex();
  const state = { sessions: [], currentSession: { id: 'A' }, openingThread: null }, $ = id => document.getElementById(id);
  const el = (tag, cls) => { const node = document.createElement(tag); if (cls) node.className = cls; return node; };
  const { followed } = createChatStreamRuntime({ $, el, state, t: key => key, createTurnActivity, describeTurnActivity });
  // Something is heard of the turn, and with the next picture the line about it stands above the input box.
  const ensure = async () => { followed.handleStreamLine('{"type":"steps"}', null, null, 'A'); await tick(5); return $('turnActivityBar'); };
  const opening = createThreadOpening({ state, repaint: () => {}, documentRef: { dispatchEvent() {}, querySelector: which => document.querySelector(which) }, patience: 60000 });
  const bar = await ensure(), held = () => [bar, $('threadConsent'), $('memoryFolderLine'), $('memoryFolderPanel'), $('memoryOtherList')].map(node => node.inert === true);   // whose notes a folder uses belongs to the old thread as well
  opening.begin('B', 1); assert.deepEqual(held(), [true, true, true, true, true]); opening.end(1); assert.deepEqual(held(), [false, false, false, false, false]);
  // The line is made by the first turn there is something to say about: that can be while another thread is read.
  bar.remove(); opening.begin('B', 2); assert.equal((await ensure()).inert, true); opening.drop();
});

test('what Ctrl+K and the menus do is for the thread whose name stands there, or for none', () => {
  const { functionBlock } = require('../lib/source-slice'), { PUBLIC } = require('../lib/page-dom'), read = name => require('node:fs').readFileSync(require('node:path').join(PUBLIC, 'js', name), 'utf8');
  const state = { currentSession: { id: 'A' }, openingThread: { id: 'B' } }, did = [];
  const change = new Function('state', 'toast', 't', 'setEngineModel', functionBlock(read('navigation-controls.js'), 'switchModel') + 'return switchModel;')(state, key => did.push(key), key => key, (...given) => did.push(given));
  const shown = new Function('state', 'isStewardMode', 'beside', functionBlock(read('steward-shell.js'), 'visibleThreadId') + 'return visibleThreadId;')(state, () => false, null);
  change('p', 'm'); assert.deepEqual([did.splice(0), shown()], [['hl.file.loading'], 'B']);
  state.openingThread = null; change('p', 'm'); assert.deepEqual([did, shown()], [[['p', 'm', 'thread']], 'A']);
});

test('a click shows the name and the selection at once; the last of two clicks wins; nothing of the old thread takes a click meanwhile', async () => {
  const { createSessionExperienceDomain } = await page.load('session-experience.js'), { state } = await page.load('state.js');
  const f = server(), waiting = new Map();
  for (const id of ['A', 'B', 'C']) f.put(id, 'words of ' + id);
  page.api = async path => { if (/^\/api\/sessions\/[ABC]\?view=transcript/.test(path)) { const id = path[14]; if (waiting.has(id)) await waiting.get(id).promise; return f.api(path); } return { ok: true, sessions: [], grants: [] }; };
  const hold = id => { let release; const promise = new Promise((yes, no) => { release = bad => (bad ? no(new Error('down')) : yes()); }); waiting.set(id, { promise, release }); };
  page.fromIndex();
  const domain = createSessionExperienceDomain({ renderStaticMessage: (message, key, signature) => { const row = document.createElement('div'); Object.assign(row.dataset, { messageKey: key, renderSignature: signature }); row.textContent = message.content; return row; } }), $ = id => document.getElementById(id), title = () => $('sessionTitle').textContent, held = () => [$('threadHead').inert === true, $('messages').inert === true];
  state.sessions = ['A', 'B', 'C'].map(id => ({ id, title: 'thread ' + id })); const events = []; for (const name of ['ruyi:thread-opening', 'ruyi:thread-shown', 'ruyi:thread-not-created']) document.addEventListener(name, event => events.push(name.slice(12) + (event.detail?.id || '')));
  const a = domain.openSession('A'); assert.deepEqual([title(), held()], ['thread A', [false, false]], 'the first one, too'); await a; await tick(); assert.deepEqual([title(), held(), $('sessionTitle').dataset.threadId], ['thread A', [false, false], 'A']);
  hold('B'); hold('C');
  const b = domain.openSession('B'); assert.deepEqual([title(), state.currentSession.id, state.openingThread.id, held(), $('sessionTitle').dataset.threadId], ['thread B', 'A', 'B', [true, true], 'A']);
  const c = domain.openSession('C'), waited = domain.threadBeingOpened(); assert.equal(title(), 'thread C');
  waiting.get('C').release(); await c; waiting.get('B').release(); await b; assert.equal(await waited, true);
  assert.deepEqual([title(), state.currentSession.id, state.openingThread, held(), $('sessionTitle').dataset.threadId], ['thread C', 'C', null, [false, false], 'C']);
  hold('B'); const broken = domain.openSession('B'), lost = domain.threadBeingOpened(); waiting.get('B').release(true); await assert.rejects(broken); assert.equal(await lost, false);
  assert.deepEqual([title(), state.currentSession.id, held()], ['thread C', 'C', [false, false]], 'not opened: everything is as it was');
  assert.deepEqual(events, ['openingA', 'shown', 'openingB', 'openingC', 'shown', 'openingB', 'not-created']);
});
