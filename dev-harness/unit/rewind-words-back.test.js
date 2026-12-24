'use strict';
// 「回溯到此处」 gives the question back to the message box. It must not cost anything that stands there, it belongs to the
// thread it was asked in, and it comes with the files it was sent with. Driven with the page's own dialog and its own drafts.
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { answerPage } = require('../lib/answer-page');

const later = () => { let done; const promise = new Promise(resolve => { done = resolve; }); return { promise, done }; };
const turn = () => new Promise(resolve => { setTimeout(resolve, 5); });
const PLAN = { id: 'f1', name: 'plan.pdf', path: 'C:\\w\\plan.pdf', size: 10, previewUrl: 'blob:old' };
let page, box, drafts, foot, post, reload, trays, rewindFiles;
before(async () => {
  page = await answerPage({
    $: () => box, buildModal: (_title, _body, buttons) => { foot = buttons; return { close() {} }; }, renderAttachments() { trays += 1; },
    api: url => (url === '/api/session/rewind' ? post.promise : reload.promise),
  });
  ({ rewoundAttachments: rewindFiles } = await page.load('chat-render-primitives.js'));
});
beforeEach(async () => {
  box = page.el('textarea'); trays = 0; post = later(); reload = later();
  localStorage.removeItem('wcw.drafts'); page.document.heard = [];
  Object.assign(page.state, { currentSession: null, attachments: [], streaming: false });
  const { createComposerDrafts } = await page.load('composer-drafts.js');
  drafts = createComposerDrafts({ input: box, currentId: () => page.state.currentSession?.id || '', storage: localStorage, tabStorage: null, documentRef: page.document });
});
const question = (more = {}) => ({ role: 'user', content: 'the old question', turnSeq: 1, ...more });
function open(id, messages = []) { page.state.currentSession = { id, messages }; page.document.dispatchEvent(new CustomEvent('ruyi:thread-shown', { detail: {} })); }
function type(text) { box.value = text; box.dispatchEvent(new Event('input')); }
function rewind(msg) {
  page.msgActions(msg).querySelectorAll('button').find(button => button.textContent === page.t('chat.rewindHere')).onclick();
  return foot.children.at(-1).onclick();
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
  post.done({ ok: true, lastUserText: '' }); reload.done({ session: { id: 'A', messages: [] } });
  await rewind(msg);
  assert.equal(box.value, 'half a page');
  assert.deepEqual(page.state.attachments, [{ id: 'f2', name: 'mine.txt' }, { id: 'f1', name: 'plan.pdf', path: 'C:\\w\\plan.pdf', size: 10 }]);
  assert.equal(trays, 1, 'the tray is drawn again');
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

test('another thread is opened while the turns are being taken back: the question waits for its own thread', async () => {
  const msg = question({ attachments: [PLAN] });
  open('B'); type('the draft of B'); open('A', [msg]); type('half a page');
  const over = rewind(msg); await turn();
  open('B'); post.done({ ok: true, lastUserText: msg.content });
  await over;
  assert.equal(box.value, 'the draft of B'); assert.deepEqual(page.state.attachments, []);
  open('C');
  assert.equal(box.value, '');
  open('A');
  assert.equal(box.value, 'the old question\nhalf a page');
  assert.deepEqual(page.state.attachments.map(file => file.name), ['plan.pdf']);
  open('B'); open('A');
  assert.equal(box.value, 'the old question\nhalf a page', 'once, not again');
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
  const edit = page.msgActions(msg).querySelectorAll('button').find(button => button.textContent === page.t('chat.editResend'));
  edit.onclick();
  assert.equal(box.value, 'the old question'); assert.deepEqual(page.state.attachments.map(file => file.name), ['plan.pdf']);
  type('mine'); edit.onclick();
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
