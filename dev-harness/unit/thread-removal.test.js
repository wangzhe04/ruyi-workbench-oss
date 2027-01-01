'use strict';
// Threads are deleted while the person goes on (public/js/thread-removal.js, session-experience.js): what they have begun meanwhile is theirs, and only the
// service says what is gone.
require('../lib/self-isolate-home');
const { beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage, storage } = require('../lib/page-dom');

const page = openPage({ api: () => ({ ok: true }) }), wait = (ms = 10) => new Promise(done => setTimeout(done, ms)), html = () => page.document.documentElement, box = () => page.document.getElementById('promptInput');
const hears = new Map(), back = () => { for (const run of hears.get('presence.ack')) run({}); }, said = () => page.document.getElementById('toastTray').textContent;
const type = text => { box().value = text; box().dispatchEvent(new Event('input', { bubbles: true })); };
let theTray; const tray = async () => (theTray ||= (await page.load('attachment-tray.js')).createAttachmentTray());   // one, as on the page: all of them would work on the same state
let state, domain, there, gone, made, answer, hold, listFails;
page.document.addEventListener('ruyi:thread-gone', event => gone.push(event.detail.id));

beforeEach(async () => {
  page.document.body.replaceChildren(); page.fromIndex(); page.add('div', 'toastTray'); html().removeAttribute('data-look'); html().setAttribute('data-shell-mode', 'classic'); page.document.hasFocus = () => false;
  hears.clear(); gone = []; made = 0; listFails = false; hold = null; there = ['A', 'B', 'C']; answer = ids => { there = there.filter(id => !ids.includes(id)); return { ok: true, done: ids, left: [] }; };
  page.api = async (url, { method, body } = {}) => {
    if (url === '/api/session/remove') { await hold; return answer(body.threads.map(one => one.sessionId)); }
    if (url === '/api/sessions' && method === 'POST') { await hold; made += 1; there.push('new' + made); return { ok: true, session: { id: 'new' + made, messages: [] } }; }
    if (url === '/api/sessions') { if (listFails) throw new Error('the connection is gone'); return { ok: true, sessions: there.map(id => ({ id, title: id })) }; }
    const one = /^\/api\/sessions\/([^/?]+)/.exec(url)?.[1]; if (one && method) return answer([one]);
    return one ? { ok: true, session: { id: one, title: one, messages: [], turnSeq: 1 } } : { ok: true, sessions: [], grants: [] };
  };
  const { createSessionExperienceDomain } = await page.load('session-experience.js'), { createComposerDrafts } = await page.load('composer-drafts.js'), { draftId } = await page.load('new-task.js'); ({ state } = await page.load('state.js'));
  await (await page.load('i18n.js')).setLocale('en-US');
  Object.assign(state, { config: {}, attachments: [], uploading: 0, sessions: there.map(id => ({ id, title: id })), displayTitles: new Map(), currentSession: null, openingThread: null, sessionRemoval: null, newTask: false });
  domain = createSessionExperienceDomain({ renderStaticMessage: () => page.document.createElement('div'), eventStream: { on: (name, run) => { hears.set(name, [...hears.get(name) || [], run]); }, isConnected: () => true } });
  createComposerDrafts({ input: box(), currentId: draftId, storage: storage(), tabStorage: storage(), documentRef: page.document, pause: 0 });
  html().setAttribute('data-look', 'next'); await domain.openSession('A'); await wait();
});
const remove = (...ids) => domain.removeThreads(ids.map(id => ({ id, turnSeq: 1 })));

test('a new task that was begun while others are deleted keeps its first thread', async () => {
  let go; hold = new Promise(done => { go = done; }); const removal = remove('B', 'C'); await domain.blankTask(); hold = null; let create; hold = new Promise(done => { create = done; });
  const making = domain.newSession({ focus: false }); go(); await removal; await wait(); assert.ok(domain.threadBeingCreated(), 'it is still the one that is being made');
  create(); assert.equal((await making)?.id, 'new1'); assert.deepEqual([state.currentSession?.id, state.newTask, made], ['new1', false, 1]);
});

test('on the page of a new task, or in another thread, the end of a deletion changes nothing', async () => {
  let go; hold = new Promise(done => { go = done; }); let removal = remove('B'); await domain.blankTask(); const at = domain.sessionSelectionSeq(); go(); await removal; await wait();
  assert.deepEqual([state.newTask, domain.sessionSelectionSeq()], [true, at], 'a message on its way goes by this number');
  await domain.openSession('A'); hold = new Promise(done => { go = done; }); removal = remove('C'); const then = domain.sessionSelectionSeq(); go(); await removal; assert.deepEqual([state.currentSession.id, domain.sessionSelectionSeq()], ['A', then]);
});

test('the open thread makes room at once, and not where another one is on its way or is being made', async () => {
  let go; const list = page.api; page.api = async (url, options) => { if (url === '/api/sessions' && !options?.method) await hold; return list(url, options); };
  hold = null; answer = ids => { hold = new Promise(done => { go = done; }); return { ok: true, done: ids, left: [] }; }; const removal = remove('A', 'B'); await wait(); assert.deepEqual([state.currentSession, state.newTask, gone], [null, true, ['A', 'B']], 'before the list has come: what is written now is for the new task');
  go(); await removal; page.api = list; hold = null; answer = ids => ({ ok: true, done: ids, left: [] });
  await domain.openSession('C'); await wait(); let show; const slow = new Promise(done => { show = done; }); page.api = async (url, options) => { if (/\/api\/sessions\/A\?/.test(url)) await slow; return list(url, options); };
  const opening = domain.openSession('A'); await remove('C'); assert.equal(state.newTask, false); show(); await opening; assert.equal(state.currentSession.id, 'A'); page.api = list;
  let create; hold = new Promise(done => { create = done; }); const making = domain.newSession({ focus: false }); const last = domain.removeSession('A'); await last; assert.equal(state.newTask, false); create(); await making; assert.equal(state.currentSession.id, 'new1');
});

test('what is written in a thread after "delete" was pressed stays in the box; what stood there before goes with it', async () => {
  let go; type('before'); hold = new Promise(done => { go = done; }); let removal = remove('A'); go(); await removal; await wait(); assert.equal(box().value, '');
  await domain.openSession('B'); await wait(); hold = new Promise(done => { go = done; }); removal = remove('B'); type('the next sentence'); go(); await removal; await wait(); assert.deepEqual([state.newTask, box().value], [true, 'the next sentence']);
});

test('what is written or added for a thread that goes, and left there for another one, waits for the next task', async () => {
  const was = globalThis.FileReader; globalThis.FileReader = class { readAsDataURL() { this.result = 'data:'; setTimeout(() => this.onload(), 0); } }; const names = () => state.attachments.map(file => file.name);
  try {
    const files = await tray(), add = name => files.uploadFiles([{ name, size: 3 }]), list = page.api; page.api = async (url, options) => (url === '/api/upload' ? { ok: true, file: { id: options.body.name, name: options.body.name, size: 3 } } : list(url, options));
    await domain.openSession('B'); await wait(); type('before'); await add('old.txt'); let go; hold = new Promise(done => { go = done; }); let removal = remove('B'); type('the next sentence'); await add('next.txt');
    await domain.openSession('A'); await wait(); assert.deepEqual([box().value, names()], ['', []]); go(); await removal; await wait(); assert.deepEqual([state.currentSession.id, box().value, names()], ['A', '', []]);
    await domain.blankTask(); await wait(); assert.deepEqual([box().value, names()], ['the next sentence', ['next.txt']]); type(''); state.attachments.length = 0;
    // The open one: its page goes, what was added since stays.
    await domain.openSession('C'); await wait(); await add('old.txt'); hold = new Promise(done => { go = done; }); removal = remove('C'); await add('next.txt'); go(); await removal; await wait(); assert.deepEqual([state.newTask, names()], [true, ['next.txt']]);
  } finally { globalThis.FileReader = was; }
});

test('another thread is on its way when the open one goes: what was written and added since is not for that one', async () => {
  const was = globalThis.FileReader; globalThis.FileReader = class { readAsDataURL() { this.result = 'data:'; setTimeout(() => this.onload(), 0); } }; const names = () => state.attachments.map(file => file.name);
  try {
    const files = await tray(), add = name => files.uploadFiles([{ name, size: 3 }]), list = page.api; let show; const slow = new Promise(done => { show = done; });
    page.api = async (url, options) => { if (url === '/api/upload') return { ok: true, file: { id: options.body.name, name: options.body.name, size: 3 } }; if (/\/api\/sessions\/B\?/.test(url)) await slow; return list(url, options); };
    await domain.openSession('C'); await wait(); await domain.openSession('A'); await wait(); let go; hold = new Promise(done => { go = done; }); const removal = remove('A'); type('the next sentence'); await add('next.txt');
    const opening = domain.openSession('B'); type('the next sentence for B'); await add('for B.txt'); go(); await removal; await wait(); show(); await opening; await wait(); assert.deepEqual([state.currentSession.id, box().value, names()], ['B', 'for B', ['for B.txt']]);
    await domain.blankTask(); await wait(); assert.deepEqual([box().value, names()], ['the next sentence', ['next.txt']]);
  } finally { globalThis.FileReader = was; }
});

test('a file that is still on its way to a thread counts as something that nobody has received', async () => {
  const { createComposerDrafts } = await page.load('composer-drafts.js'), drafts = createComposerDrafts({ input: page.document.createElement('textarea'), filesWaiting: id => (id === 'A' ? 1 : 0), storage: storage(), tabStorage: storage(), documentRef: page.document });
  assert.deepEqual([drafts.unsent('A'), drafts.unsent('B')], [true, false]);
});

test('in the look of today what is written in a thread that goes still goes with it', async () => {
  html().removeAttribute('data-look'); let go; hold = new Promise(done => { go = done; }); const removal = remove('A'); type('for A'); go(); await removal; await domain.openSession('B'); await wait(); assert.deepEqual([state.currentSession.id, box().value], ['B', '']);
});

test('the thread that was to come instead does not come: then the page of a new task does', async () => {
  const list = page.api; let fail; const slow = new Promise((done, no) => { fail = no; }); page.api = async (url, options) => { if (/\/api\/sessions\/B\?/.test(url)) await slow; return list(url, options); };
  const opening = domain.openSession('B').catch(() => 'failed'); await remove('A'); assert.deepEqual([state.currentSession, state.newTask], [null, false]); fail(new Error('the connection is gone')); assert.equal(await opening, 'failed'); await wait(); assert.deepEqual([state.currentSession, state.newTask], [null, true]);
  await domain.openSession('C'); await wait(); page.api = async (url, options) => { if (/\/api\/sessions\/B\?/.test(url)) throw new Error('no'); return list(url, options); }; await domain.openSession('B').catch(() => {}); await wait(); assert.equal(state.currentSession.id, 'C', 'nothing has gone here');
});

test('the answer got lost: the open thread leaves the page when the list of the service says that it is gone', async () => {
  const lost = () => { throw new Error('the connection is gone'); };
  answer = ids => { there = there.filter(id => !ids.includes(id)); return lost(); }; assert.deepEqual(await remove('A', 'B'), { gone: ['A', 'B'], stays: [] }); await wait(); assert.deepEqual([state.currentSession, state.newTask, gone], [null, true, ['A', 'B']]);
  await domain.openSession('C'); assert.equal(await domain.removeSession('C'), true); assert.deepEqual([state.currentSession, gone.at(-1), said()], [null, 'C', '']);
});

test('a list that did not come proves nothing; both are asked for when the connection is back', async () => {
  answer = ids => { there = there.filter(id => !ids.includes(id)); listFails = true; throw new Error('the connection is gone'); };
  state.sessions = [{ id: 'A' }, { id: 'B' }, { id: 'C' }]; assert.deepEqual(await remove('A', 'B'), { gone: [], stays: [{ id: 'A', reason: 'failed' }, { id: 'B', reason: 'failed' }] });
  assert.deepEqual([state.currentSession.id, gone, state.sessionRemoval.pending.size], ['A', [], 0]); back(); await wait(); assert.deepEqual(gone, [], 'still no list');
  listFails = false; back(); await wait(); assert.deepEqual([state.currentSession, gone.sort()], [null, ['A', 'B']]); assert.match(said(), /A” has been deleted/);
  there = ['C']; await domain.openSession('C'); listFails = true; answer = ids => { for (const run of hears.get('thread.removed')) run({ sessionId: 'C' }); throw new Error('the connection is gone'); }; assert.equal(await domain.removeSession('C'), true, 'its news came'); listFails = false;
  await domain.openSession('C'); answer = () => { throw new Error('the connection is gone'); }; const list = page.api; page.api = async (url, options) => { if (url === '/api/sessions') for (const run of hears.get('thread.removed')) run({ sessionId: 'C' }); return list(url, options); }; assert.equal(await domain.removeSession('C'), true, 'it came while the list was asked for'); page.api = list;
  await domain.openSession('C'); answer = () => { throw new Error('the connection is gone'); }; assert.equal(await domain.removeSession('C'), 'failed', 'it is there'); assert.equal(state.currentSession.id, 'C'); back(); await wait(); assert.equal(state.currentSession.id, 'C');
});

test('the answer and the list got lost: what was written since is there when the thread turns out to be gone', async () => {
  let go; type('before'); hold = new Promise(done => { go = done; }); answer = ids => { there = there.filter(id => !ids.includes(id)); listFails = true; throw new Error('the connection is gone'); };
  const removal = remove('A'); type('the next sentence'); await domain.openSession('B'); await wait(); go(); await removal; listFails = false; back(); await wait(); assert.deepEqual([gone, state.currentSession.id, box().value], [['A'], 'B', '']);
  await domain.blankTask(); await wait(); assert.equal(box().value, 'the next sentence');
});

test('a thread that the list never had is not taken for a deleted one', async () => {
  state.sessions = [{ id: 'A' }]; answer = () => { throw new Error('no'); }; assert.deepEqual((await remove('damaged')).stays, [{ id: 'damaged', reason: 'failed' }]); assert.deepEqual(gone, []);
});
