'use strict';
// What becomes of words and of a sentence that were typed and sent while the page was still starting: public/js/early.js notes them,
// public/js/page-start.js decides, public/js/composer-drafts.js knows whose draft it is. The three real files, on a very small page.
// With a real browser: early-clicks.browser.e2e.js.
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { answerPage } = require('../lib/answer-page');

const EARLY = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/js/early.js'), 'utf8');
const turn = () => new Promise(resolve => { setTimeout(resolve, 5); });
const button = id => { const node = page.el('button'); node.id = id; node.click = () => node.onclick?.(); return Object.defineProperty(node, 'isConnected', { value: true }); };
let page, box, send, fresh, drafts, start, sent, said, opened, seq, coming, making;
before(async () => { page = await answerPage(); });
beforeEach(async () => {
  drafts?.save();   // the test before may have typed something that is written a moment later: into the storage of this one
  page.document.heard = []; localStorage.removeItem('wcw.drafts'); localStorage.removeItem('wcw.draft');
  box = Object.defineProperty(page.el('textarea'), 'isConnected', { value: true }); box.id = 'promptInput'; send = button('sendBtn'); fresh = button('newSessionBtn');
  page.document.readyState = 'interactive'; page.document.getElementById = id => ({ promptInput: box, sendBtn: send })[id] || null; page.document.querySelectorAll = () => [send, fresh];
  sent = []; said = 0; opened = ''; seq = 0; coming = false; making = null;
  new Function('window', 'document', EARLY)(globalThis, page.document); page.document.dispatchEvent(new Event('readystatechange'));
});
const does = (type, target, more = {}) => page.document.dispatchEvent({ type, target, preventDefault() {}, ...more });
const type = text => { does('beforeinput', box); box.value += text; does('input', box); };
const enter = () => does('keydown', box, { key: 'Enter' });
const syllable = text => { does('compositionstart', box); type(text); };
const finished = async (from, to) => { box.value = box.value.slice(0, -from.length) + to; does('compositionend', box); box.dispatchEvent(new Event('input')); box.dispatchEvent(new Event('compositionend')); await turn(); };
let meanwhile = () => {};   // what happens while the page waits for its texts: composer-drafts.js is there, nobody has taken over
async function listens() {
  const { createComposerDrafts } = await page.load('composer-drafts.js'), { createPageStart } = await page.load('page-start.js');
  drafts = createComposerDrafts({ input: box, currentId: () => opened, storage: localStorage, tabStorage: null, documentRef: page.document, boxHeld: true });
  meanwhile(); meanwhile = () => {};
  start = createPageStart({ box: () => box, sendButton: () => send, hasFiles: () => false, sendPrompt: () => { sent.push(box.value); }, openThread: () => opened, selection: () => seq,
    threadOnItsWay: () => coming, threadBeingCreated: () => making, keepers: text => drafts.keepers(text), takeBox: () => drafts.takeBox(), notSent: () => { said += 1; }, resize() {}, storage: localStorage });
  start.takeOver();
}
function open(id, created = false) { opened = id; coming = false; page.document.dispatchEvent(new CustomEvent('ruyi:thread-shown', { detail: { created } })); }
const kept = (draft, by) => { localStorage.setItem('wcw.draft', draft); localStorage.setItem('wcw.drafts', JSON.stringify(by)); };
// Typing reaches the disk a moment late (composer-drafts.js); leaving the box or the window writes at once, here save().
const stored = () => { drafts?.save(); return JSON.parse(localStorage.getItem('wcw.drafts') || '{}'); };
const result = () => [sent, said, box.value];

test('no thread at all: the sentence is sent when the start is through, once', async () => {
  type('first words'); enter(); enter(); await listens();
  assert.equal(send.getAttribute('aria-busy'), 'true');
  await start.run(async () => {}); await turn();
  assert.deepEqual(result(), [['first words'], 0, 'first words']);
  assert.equal(send.getAttribute('aria-busy'), null);
});

test('it is not sent when anything else happened meanwhile; the words stay and the page says so', async () => {
  const cases = {
    'the last thread was opened': async () => { open('a'); },
    'the start failed': async () => { throw new Error('broken'); },
    'a thread was clicked and is still coming': async () => { seq += 1; coming = true; },
    'a thread was clicked and could not be opened': async () => { seq += 1; },
    'somebody went on writing': async () => { box.value += ' and'; },
  };
  for (const [name, happens] of Object.entries(cases)) {
    sent = []; said = 0; opened = ''; seq = 0; coming = false; box.value = '';
    await listens(); box.value = 'words';
    await start.run(async () => { start.sendTyped(); await happens(); }).catch(() => {}); await turn();
    assert.deepEqual([sent, said], [[], 1], name);
    assert.ok(box.value.startsWith('words'), name);
  }
});

test('first a click on a thread, then the sentence: not sent, also when that thread cannot be opened', async () => {
  await listens(); box.value = 'for whom';
  await start.run(async () => { seq += 1; coming = true; start.sendTyped(); coming = false; }); await turn();
  assert.deepEqual(result(), [[], 1, 'for whom']);
});

test('first "new thread", then the sentence: it goes into that one; the other way round it stays', async () => {
  for (const [first, then, made, want] of [['new', 'enter', 'b', [['words'], 0, 'words']], ['new', 'enter', '', [[], 1, 'words']], ['enter', 'new', 'b', [[], 1, 'words']], ['enter', 'new', '', [[], 1, 'words']]]) {
    page.document.heard = []; new Function('window', 'document', EARLY)(globalThis, page.document); page.document.dispatchEvent(new Event('readystatechange'));
    sent = []; said = 0; opened = ''; box.value = ''; making = null;
    let done; fresh.onclick = () => { seq += 1; making = new Promise(resolve => { done = resolve; }); };
    type('words');
    for (const step of [first, then]) if (step === 'new') does('click', { closest: what => (what.startsWith('button') ? fresh : null) }); else enter();
    await listens(); const all = start.run(async () => {});
    if (made) open(made, true); else making = null;
    done(made ? { id: made } : null); await all; await turn();
    assert.deepEqual(result(), want, `${first}, ${then}, ${made ? 'made' : 'it could not be made'}`);
    assert.equal(send.getAttribute('aria-busy'), null);
  }
});

test('a second press of "send" that goes through takes the first one along', async () => {
  type('words'); enter(); await listens();
  await start.run(async () => { open('a'); start.sendTyped(); box.value = 'the next'; }); await turn();
  assert.deepEqual(result(), [['words'], 0, 'the next']);
});

test('an old draft: in front of the words, and nothing is sent that nobody has seen', async () => {
  kept('old', {}); type('new'); enter(); await listens();
  await start.run(async () => {}); await turn();
  assert.deepEqual(result(), [[], 1, 'old\nnew']);
});

test('the pause after which typed words reach the disk passes before the page takes over: the old draft stays', async () => {
  for (const by of [{ a: 'old' }, {}]) {
    page.document.heard = []; new Function('window', 'document', EARLY)(globalThis, page.document); page.document.dispatchEvent(new Event('readystatechange'));
    box = Object.defineProperty(page.el('textarea'), 'isConnected', { value: true }); box.id = 'promptInput'; opened = '';
    kept('old', by); type('new');
    let onDisk; meanwhile = () => { box.dispatchEvent(new Event('input')); drafts.save(); onDisk = localStorage.getItem('wcw.draft'); };
    await listens(); open('a'); drafts.save();
    assert.deepEqual([onDisk, box.value, localStorage.getItem('wcw.draft'), stored().a], ['old', 'old\nnew', 'old\nnew', 'old\nnew']);
  }
});

test('"new thread" and words: the draft of the old thread stays there, and leaves no empty line', async () => {
  kept('old', { a: 'old' }); type('words'); await listens(); open('n', true);
  assert.deepEqual([box.value, stored().a, stored().n], ['words', 'old', 'words']);
});

test('in the middle of a syllable the box is left alone; the draft joins afterwards, where it belongs', async () => {
  for (const [name, by, comes, want, inA] of [
    ['its own thread is open by then', { a: 'old' }, () => open('a'), 'old\n你', 'old\n你'],
    ['two threads hold the same words', { a: 'old', b: 'very old' }, () => open('a'), 'old\n你', 'old\n你'],
    ['a new thread is open by then', { a: 'old' }, () => open('n', true), '你', 'old'],
    ['no thread holds it', {}, () => open('n', true), 'old\n你', undefined],
  ]) {
    page.document.heard = []; new Function('window', 'document', EARLY)(globalThis, page.document);
    box = Object.defineProperty(page.el('textarea'), 'isConnected', { value: true }); box.id = 'promptInput'; opened = '';
    kept('old', by); syllable('ni'); await listens();
    assert.equal(box.value, 'ni', name);
    comes(); await turn(); await finished('ni', '你');
    assert.equal(box.value, want, name);
    assert.equal(stored().a, inA, name);
  }
});

test('text the browser had put back and somebody changed is the draft now', async () => {
  kept('old draft', {}); box.value = 'old draft';
  does('beforeinput', box); box.value = 'old'; does('input', box); await listens();
  assert.equal(box.value, 'old');
});
