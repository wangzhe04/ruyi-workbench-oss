'use strict';
// What is let go on the page (public/js/page-drop.js): a folder is for the thread, or for the steward, on whom it was let go; finding it takes a while, and by then another thread can be open.
const { beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const patched = [], adds = [], said = [];
let matches = [], found = null;   // found: the search answers when it is let go
const page = openPage({ api: async url => { if (!/workspace\/resolve/.test(url)) return { ok: true }; if (found) await found.promise; return { ok: true, matches }; } });
const gate = () => { let open; const promise = new Promise(done => { open = done; }); return { promise, open }; };
const $ = id => page.document.getElementById(id), html = () => page.document.documentElement;
const entry = name => ({ isDirectory: true, isFile: false, name, createReader: () => { let given = false; return { readEntries: done => { done(given ? [] : [{ name: 'a.txt' }]); given = true; } }; } });
const letGo = (target, ...names) => drop({ target, dataTransfer: { items: names.map(name => ({ webkitGetAsEntry: () => entry(name) })), files: [] } });
const wait = () => new Promise(done => setTimeout(done, 10));
const question = () => page.document.querySelector('.ws-confirm-q')?.textContent, press = async () => { page.document.querySelector('.ws-confirm').closest('.modal').querySelector('.primary').click(); await wait(); };
let state, drop, t, seen;
const given = [];

beforeEach(async () => {
  page.document.body.replaceChildren(); page.fromIndex(); page.add('div', 'toastTray');
  html().removeAttribute('data-look'); html().setAttribute('data-shell-mode', 'classic');
  for (const list of [patched, adds, said, given]) list.length = 0;
  found = null; matches = [{ path: 'D:\\work\\report', score: 1 }];
  const { createPageDrop } = await page.load('page-drop.js'), { createWorkspacePreferencesDomain } = await page.load('workspace-preferences.js'), { buildModal } = await page.load('modal.js');
  ({ state } = await page.load('state.js')); ({ t } = await page.load('i18n.js')); await (await page.load('i18n.js')).setLocale('zh-CN'); html().setAttribute('data-look', 'next');
  Object.assign(state, { config: { defaultWorkspace: 'C:\\usual', workspaces: [{ path: 'C:\\usual' }] }, newTask: false, openingThread: null, sessions: [{ id: 'A', title: '甲' }, { id: 'B', title: '乙' }], currentSession: { id: 'A', title: '甲' } });
  const { setWorkspace } = createWorkspacePreferencesDomain({ saveConfigPartial: async () => true, patchSession: async (id, patch) => { patched.push([id, patch.cwd]); return {}; } });
  seen = () => state.currentSession?.id || '';
  drop = createPageDrop({ api: (await page.load('net.js')).api, state, apiErrText: String, setWorkspace, pickWorkspace: () => said.push('pick'), uploadFiles: (...what) => given.push(what), openThread: () => seen(),
    buildModal: (title, body, foot) => buildModal({ title, body, foot }),
    secondFolder: { add: (dropped, thread) => { adds.push(thread); } }, shell: () => ({ composer: { addFiles() {} }, drawer: { addFiles() {}, currentSessionId: () => 'D' } }) });
});

test('dropped on A, and B is open by the time the folder is found: it is asked about A by name, and A gets it', async () => {
  found = gate(); const done = letGo($('messages'), 'report'); await wait();
  state.currentSession = { id: 'B', title: '乙' }; found.open(); await done;
  assert.equal(question(), t('workspace.switchConfirmThread', { name: 'report', thread: '甲' }));
  await press(); assert.deepEqual(patched, [['A', 'D:\\work\\report']]);
});

test('the question stands there, another thread comes into its place, then it is answered: still the thread it was asked for', async () => {
  await letGo($('messages'), 'report'); assert.equal(question(), t('workspace.switchConfirmQuestion', { name: 'report' }));
  state.currentSession = { id: 'B' }; await press(); assert.deepEqual(patched, [['A', 'D:\\work\\report']]);
});

test('of two that fit the chosen one goes to the thread it was dropped on', async () => {
  matches = [{ path: 'D:\\one', score: 1 }, { path: 'D:\\two', score: 1 }]; await letGo($('messages'), 'report'); state.currentSession = { id: 'B' };
  page.document.querySelectorAll('.ws-match-item')[1].click(); await wait(); assert.deepEqual(patched, [['A', 'D:\\two']]);
});

test('B is being opened, its name stands there, A is still loaded: dropped now it is for B, one folder and several', async () => {
  const read = gate(); state.openingThread = { id: 'B', done: read.promise };
  await letGo($('messages'), 'one', 'two'); assert.deepEqual(adds, ['B']);
  await letGo($('messages'), 'report'); await press(); assert.deepEqual(patched, [], 'not before it is read: what comes then would still have the folder of before');
  state.currentSession = { id: 'B' }; state.openingThread = null; read.open(true); await wait(); assert.deepEqual(patched, [['B', 'D:\\work\\report']]);
});

test('on the talk of the steward it is named in his box, and no thread changes its folder', async () => {
  html().setAttribute('data-shell-mode', 'steward'); const box = $('stewardComposerInput'); box.value = '整理一下';
  await letGo($('stewardFeed'), 'report'); await wait();
  assert.deepEqual([box.value, question(), patched.length], ['整理一下\nD:\\work\\report', undefined, 0]);
  await letGo($('stewardFeed'), 'one', 'two'); await wait(); assert.deepEqual(adds, [], 'nor does the window for the folders of a thread open');
  matches = []; await letGo($('stewardFeed'), 'deep'); assert.deepEqual(said, [], 'nor the list of the thread');
});

test('beside him it goes to the thread, in the drawer of today to the thread of the drawer', async () => {
  html().setAttribute('data-shell-mode', 'steward'); await letGo($('messages'), 'report'); await press(); assert.deepEqual(patched, [['A', 'D:\\work\\report']]);
  html().removeAttribute('data-look'); seen = () => 'D'; await letGo($('stewardDrawer'), 'report'); await press(); assert.deepEqual(patched.at(-1), ['D', 'D:\\work\\report']);
});

test('dropped on the page of a new task, and a thread is open by then: it does not get the folder', async () => {
  Object.assign(state, { currentSession: null, newTask: true }); found = gate(); const done = letGo($('messages'), 'report'); await wait();
  Object.assign(state, { currentSession: { id: 'B' }, newTask: false }); found.open(); await done;
  assert.equal(question(), undefined); assert.deepEqual(patched, []);
});

test('a folder that cannot be found: the list for its path comes only where it is the list of that thread', async () => {
  matches = []; await letGo($('messages'), 'deep'); assert.deepEqual(said, ['pick']);
  html().removeAttribute('data-look'); html().setAttribute('data-shell-mode', 'steward'); seen = () => 'D';
  await letGo($('stewardDrawer'), 'deep'); assert.deepEqual(said, ['pick'], 'the drawer shows D, the list would change A');
});

test('files the browser does not give at once: their place is taken when they are let go, not when they come', async () => {
  let come; const late = { isFile: true, isDirectory: false, name: 'late.txt', file: done => { come = done; } }, now = { name: 'now.txt', size: 1 };
  void drop({ target: $('messages'), dataTransfer: { items: [{ webkitGetAsEntry: () => ({ isFile: true, name: 'now.txt' }), getAsFile: () => now }, { webkitGetAsEntry: () => late, getAsFile: () => null }], files: [] } });
  assert.equal(given.length, 1); const [files] = given[0]; assert.deepEqual(files.map(file => file.name), ['now.txt', 'late.txt']);
  come({ name: 'late.txt', size: 2 }); assert.equal((await files[1]).size, 2);
});
