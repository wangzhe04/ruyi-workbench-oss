'use strict';
// 「回溯到此处」 gives the question back to the message box. It must not cost anything that stands there, it belongs to the
// thread it was asked in, and it comes with the files it was sent with. Driven with the page's own dialog, its own drafts, its
// own tray of files and the line of app.js that joins them.
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { answerPage } = require('../lib/answer-page');

const later = () => { let done; const promise = new Promise(resolve => { done = resolve; }); return { promise, done }; };
const turn = () => new Promise(resolve => { setTimeout(resolve, 5); });
const PLAN = { id: 'f1', name: 'plan.pdf', path: 'C:\\w\\plan.pdf', size: 10, previewUrl: 'blob:old' };
const JOIN = /^ {2}handBack: (\(id, text, files\) => .+),   \/\/ F9/m.exec(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/app.js'), 'utf8'))[1];
let page, box, drafts, preview, foot, post, reload, trays, rewindFiles, handBack;
before(async () => {
  page = await answerPage({
    $: () => box, buildModal: (_title, _body, buttons) => { preview = _body; foot = buttons; return { close() {} }; }, handBack: (...args) => handBack(...args),
    api: url => url.endsWith('?view=live')
      ? Promise.resolve({ execution: null, executionObservation: { serverInstanceId: 'test', lastDriverRunId: null, evictionGeneration: 0 } })
      : (url === '/api/session/rewind' ? post.promise : reload.promise),
  });
  ({ rewoundAttachments: rewindFiles } = await page.load('chat-render-primitives.js'));
});
beforeEach(async () => {
  box = Object.defineProperty(page.el('textarea'), 'isConnected', { value: true }); trays = 0; post = later(); reload = later();
  localStorage.removeItem('wcw.drafts'); page.document.heard = [];
  Object.assign(page.state, { currentSession: null, attachments: [], streaming: false });
  const { createComposerDrafts } = await page.load('composer-drafts.js');
  drafts = createComposerDrafts({ input: box, currentId: () => page.state.currentSession?.id || '', storage: localStorage, tabStorage: null, documentRef: page.document, pause: 0 });
  const { filesGone, filesBack } = (await page.load('attachment-tray.js')).createAttachmentTray({ onChange: () => { trays += 1; } });
  handBack = new Function('drafts', 'filesGone', 'filesBack', 'state', '$', `return ${JOIN};`)(drafts, filesGone, filesBack, page.state, () => box);
});
const question = (more = {}) => ({ role: 'user', content: 'the old question', turnSeq: 1, ...more });
function open(id, messages = [], detail = {}) { page.state.currentSession = { id, messages }; page.document.dispatchEvent(new CustomEvent('ruyi:thread-shown', { detail })); }
const tray = () => page.state.attachments.map(file => file.name), stored = () => JSON.parse(localStorage.getItem('wcw.drafts') || '{}');
function type(text) { box.value = text; box.dispatchEvent(new Event('input')); }
const press = (msg, key) => page.msgActions(msg).querySelectorAll('button').find(button => button.textContent === page.t(key)).onclick();
function rewind(msg) { press(msg, 'chat.rewindHere'); return foot.children.at(-1).onclick(); }
// The whole way: asked for, taken back on the server, read again.
function rewound(msg) {
  post = later(); reload = later();
  post.done({ ok: true, lastUserText: msg.content }); reload.done({ session: page.state.currentSession });
  return rewind(msg);
}

test('what is typed and not sent stays: the question stands in front of it', async () => {
  const msg = question();
  open('A', [msg]); type('half a page I am writing');
  post.done({ ok: true, lastUserText: msg.content }); reload.done({ session: { id: 'A', messages: [] } });
  await rewind(msg);
  assert.equal(box.value, 'the old question\nhalf a page I am writing');
  open('B'); open('A');
  assert.equal(box.value, 'the old question\nhalf a page I am writing', 'and it is the draft of this thread');
});

test('an empty box gets the question, as before', async () => {
  const msg = question();
  open('A', [msg]);
  post.done({ ok: true, lastUserText: msg.content }); reload.done({ session: { id: 'A', messages: [] } });
  await rewind(msg);
  assert.equal(box.value, 'the old question');
  assert.equal(page.document.activeElement, box);
});

test('the files of the question come back with it; a question of only a picture does not empty the box', async () => {
  const msg = question({ content: '', attachments: [PLAN] });
  open('A', [msg]); type('half a page'); page.state.attachments.push({ id: 'f2', name: 'mine.txt' });
  const drawn = trays;
  post.done({ ok: true, lastUserText: '' }); reload.done({ session: { id: 'A', messages: [] } });
  await rewind(msg);
  assert.equal(box.value, 'half a page');
  assert.deepEqual(page.state.attachments, [{ id: 'f1', name: 'plan.pdf', path: 'C:\\w\\plan.pdf', size: 10 }, { id: 'f2', name: 'mine.txt' }]);
  assert.ok(trays > drawn, 'the tray is drawn again');
});

test('another thread is opened while this one is read again: its box is its own', async () => {
  const msg = question();
  open('B'); type('the draft of B'); open('A', [msg]);
  const over = rewind(msg);
  post.done({ ok: true, lastUserText: msg.content }); await turn();
  open('B'); reload.done({ session: { id: 'A', messages: [] } });
  await over;
  assert.equal(box.value, 'the draft of B');
  open('A');
  assert.equal(box.value, 'the old question');
});

test('another thread is opened while the turns are being taken back: the question is with its own thread at once', async () => {
  const msg = question({ attachments: [PLAN] });
  open('B'); type('the draft of B'); open('A', [msg]); type('half a page');
  const over = rewind(msg); await turn();
  open('B'); post.done({ ok: true, lastUserText: msg.content });
  await over;
  assert.equal(box.value, 'the draft of B'); assert.deepEqual(page.state.attachments, []);
  assert.equal(stored().A, 'the old question\nhalf a page', 'the thread has it no more: a reload must not lose it');
  open('C');
  assert.equal(box.value, '');
  open('A');
  assert.equal(box.value, 'the old question\nhalf a page');
  assert.deepEqual(page.state.attachments.map(file => file.name), ['plan.pdf']);
  open('B'); open('A');
  assert.equal(box.value, 'the old question\nhalf a page', 'once, not again');
});

test('a new thread is asked for while the turns are being taken back: the question stays with the old one', async () => {
  const msg = question({ attachments: [PLAN] });
  open('A', [msg]); type('half a page');
  const over = rewind(msg); await turn();
  page.document.dispatchEvent(new CustomEvent('ruyi:thread-creating'));
  post.done({ ok: true, lastUserText: msg.content }); reload.done({ session: page.state.currentSession }); await over;
  open('NEW', [], { created: true });
  assert.equal(box.value, ''); assert.deepEqual(tray(), []);
  open('A');
  assert.equal(box.value, 'the old question\nhalf a page'); assert.deepEqual(tray(), ['plan.pdf']);
});

test('nothing is put into the box while an input method composes in it', async () => {
  const msg = question();
  open('A', [msg]); type('half');
  box.focus(); page.document.dispatchEvent(Object.defineProperty(new Event('compositionstart'), 'target', { value: box }));
  assert.equal(page.document.activeElement, box);
  const over = rewind(msg);
  post.done({ ok: true, lastUserText: msg.content }); reload.done({ session: page.state.currentSession }); await over;
  assert.equal(box.value, 'half');
  type('half done'); page.document.dispatchEvent(new Event('compositionend')); await turn();
  assert.equal(box.value, 'the old question\nhalf done');
});

test('"Edit & resend" and then "Rewind to here" on the same row: the question and its files are there once', async () => {
  const msg = question({ attachments: [PLAN] });
  open('A', [msg]);
  press(msg, 'chat.editResend'); await rewound(msg);
  assert.equal(box.value, 'the old question'); assert.deepEqual(tray(), ['plan.pdf']);
  type('the old question, said better'); await rewound(msg);
  assert.equal(box.value, 'the old question, said better'); assert.deepEqual(tray(), ['plan.pdf']);
});

test('going back turn by turn does not pile the questions up; what the person wrote stays', async () => {
  const one = question({ content: 'first', attachments: [{ id: 'a1', name: 'a1' }] }), two = question({ content: 'second', turnSeq: 2, attachments: [{ id: 'a2', name: 'a2' }] });
  open('A', [one, two]);
  await rewound(two); await rewound(one);
  assert.equal(box.value, 'first'); assert.deepEqual(tray(), ['a1']);
  type('half a page'); page.state.attachments.length = 0; page.state.attachments.push({ id: 'm', name: 'mine' });
  await rewound(two); await rewound(one);
  assert.equal(box.value, 'first\nhalf a page'); assert.deepEqual(tray(), ['a1', 'mine']);
  type('first, and more'); await rewound(two);
  assert.equal(box.value, 'second\nfirst, and more', 'a question that was worked on is his own text now'); assert.deepEqual(tray(), ['a2', 'a1', 'mine']);
});

test('a refused rewind leaves the box alone', async () => {
  const msg = question();
  open('A', [msg]); type('half a page');
  post.done({ ok: false, error: 'x' });
  await rewind(msg);
  assert.equal(box.value, 'half a page');
});

test('"Edit & resend" still brings text and files, and still refuses when something is typed', () => {
  const msg = question({ attachments: [PLAN] });
  open('A', [msg]);
  press(msg, 'chat.editResend');
  assert.equal(box.value, 'the old question'); assert.deepEqual(page.state.attachments.map(file => file.name), ['plan.pdf']);
  type('mine'); press(msg, 'chat.editResend');
  assert.equal(box.value, 'mine'); assert.equal(page.state.attachments.length, 1);
});

test('the files are those of the words that the server gives back', () => {
  const ask = (name, more) => ({ role: 'user', turnSeq: 2, attachments: [{ name }], ...more }), names = (rows, row) => rewindFiles(rows, row, 2).map(file => file.name);
  const other = { role: 'user', turnSeq: 1, attachments: [{ name: 'earlier' }] };
  const steered = [other, ask('asked'), { role: 'assistant', turnSeq: 2 }, ask('put in later', { steered: true })];
  assert.deepEqual(names(steered, steered[3]), ['asked'], 'the turn goes, its question comes back');
  const overtaken = [ask('one', { overtaken: true }), ask('two', { overtaken: true }), ask('three'), ask('put in later', { steered: true })];
  assert.deepEqual(names(overtaken, overtaken[2]), ['one', 'two', 'three']);
  const old = { role: 'user', attachments: [{ name: 'old' }] };
  assert.deepEqual(names([old], old), ['old'], 'an old message has no turn number');
});

test('W2 preview from either message includes the whole turn once', () => {
  const first = question({ content: 'overtaken', overtaken: true }), second = question({ content: 'follow-up' });
  open('s', [first, second, question({ turnSeq: 2 })]);
  for (const msg of [second, first]) {
    press(msg, 'chat.rewindHere');
    assert.match(preview.textContent, /overtaken[\s\S]*follow-up/);
    assert.ok(preview.textContent.includes(page.t('chat.rewindConfirm.other', { turns: 2 })));
  }
});
