'use strict';
// The open thread is deleted in another window, or by the steward (public/js/gone-elsewhere.js): it makes room, and where somebody writes to it nothing moves under the hands.
const { beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const page = openPage({ api: () => ({ ok: true, sessions: [{ id: 'B', title: '乙' }], missions: [] }) }), html = () => page.document.documentElement;
const wait = () => new Promise(done => setTimeout(done, 20)), box = () => page.document.getElementById('promptInput');
const hears = new Map(), removed = id => { for (const run of hears.get('thread.removed')) run({ sessionId: id }); };
let state, gone, said, t;
page.document.addEventListener('ruyi:thread-gone', event => gone.push(event.detail.id));

beforeEach(async () => {
  page.document.body.replaceChildren(); page.fromIndex(); page.add('div', 'toastTray'); html().removeAttribute('data-look'); html().setAttribute('data-shell-mode', 'classic');
  gone = []; hears.clear(); page.document.hasFocus = () => true;
  const { createSessionExperienceDomain } = await page.load('session-experience.js'); ({ state } = await page.load('state.js')); ({ t } = await page.load('i18n.js')); await (await page.load('i18n.js')).setLocale('zh-CN');
  Object.assign(state, { config: {}, sessions: [{ id: 'A', title: '甲' }, { id: 'B', title: '乙' }], displayTitles: new Map(), currentSession: { id: 'A', title: '甲', messages: [] }, openingThread: null, sessionRemoval: null, newTask: false });
  createSessionExperienceDomain({ renderStaticMessage: () => page.document.createElement('div'), eventStream: { on: (name, run) => { hears.set(name, [...hears.get(name) || [], run]); }, isConnected: () => true } });
  html().setAttribute('data-look', 'next');
  said = () => page.document.getElementById('toastTray').textContent;
});

test('nobody is at it: it goes, the page says so, and another thread is left alone', async () => {
  removed('B'); await wait(); assert.deepEqual([state.currentSession.id, gone], ['A', []]);
  removed('A'); await wait(); assert.deepEqual([state.currentSession, gone], [null, ['A']]);
  assert.ok(said().includes(t('session.goneElsewhere', { thread: '甲' })));
});

test('words stand in its box, or the cursor is in it: everything stays where it is, and the page says so', async () => {
  box().value = 'half a sentence'; removed('A'); await wait();
  assert.deepEqual([state.currentSession.id, box().value, gone], ['A', 'half a sentence', []]); assert.ok(said().includes(t('session.goneElsewhere.words', { thread: '甲' })));
  box().value = ''; box().focus(); removed('A'); await wait(); assert.equal(state.currentSession.id, 'A', 'the next key would go to somebody else');
  page.document.hasFocus = () => false; removed('A'); await wait(); assert.equal(state.currentSession, null, 'the person is in the other window');
});

test('words or files are taken along, and the person goes on elsewhere: then it makes room', async () => {
  box().value = 'half a sentence'; removed('A'); await wait(); box().focus(); box().value = ''; box().dispatchEvent(new Event('input', { bubbles: true })); await wait(); assert.equal(state.currentSession.id, 'A', 'the cursor is still in it');
  box().blur(); box().dispatchEvent(new Event('focusout', { bubbles: true })); await wait(); assert.deepEqual([state.currentSession, gone], [null, ['A']]);
  Object.assign(state, { currentSession: { id: 'B', title: '乙' }, attachments: [{ id: 'f' }] }); page.document.hasFocus = () => false; removed('B'); await wait(); assert.equal(state.currentSession.id, 'B', 'a file that is not sent stands there');
  state.attachments = []; page.document.body.dispatchEvent(new Event('click', { bubbles: true })); await wait(); assert.equal(state.currentSession, null);
});

test('deleted from this page, or in the look of today: as before', async () => {
  state.sessionRemoval = { pending: new Set(['A']), done: new Set() }; removed('A'); await wait(); assert.deepEqual([state.currentSession.id, gone], ['A', []], 'the one who deletes it looks after it');
  state.sessionRemoval = null; html().removeAttribute('data-look'); removed('A'); await wait(); assert.deepEqual([state.currentSession.id, gone, said()], ['A', [], '']);
});
