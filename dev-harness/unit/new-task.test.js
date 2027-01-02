'use strict';
// "New task" in the new look (public/js/new-task.js): the page comes at once, the thread with the first thing that has to be kept in one.
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { installPage } = require('../lib/page-dom');

const page = installPage();
const empty = (id, more = {}) => ({ id, title: 'New session', messageCount: 0, updatedAt: '2027-01-01T08:00:00.000Z', kind: 'quick_ask', ...more });

async function desk(sessions = [], current = null, own = {}) {
  page.api = async url => ({ session: { ...sessions.find(one => url === '/api/sessions/' + one.id), messages: [] } });
  const { state } = await page.load('state.js'), { createNewTask } = await page.load('new-task.js'), did = [];
  Object.assign(state, { sessions, currentSession: current, newTask: false, streaming: false, openingThread: null, sessionRemoval: null, displayTitles: new Map() });
  return { state, did, press: createNewTask({ blank: () => { did.push('blank'); state.currentSession = null; state.newTask = true; }, open: id => { did.push('open ' + id); state.currentSession = { ...sessions.find(one => one.id === id), messages: [] }; }, focus: () => did.push('focus'), openedBy: id => (id === 'his' ? 'steward' : ''), ...own }) };
}

test('pressed three times nothing is made, and no thread is opened in its place', async () => {
  const { did, press } = await desk([empty('a', { messageCount: 4 })], { id: 'a', messages: [{}] });
  await press(); await press(); await press();
  assert.deepEqual(did, ['blank', 'focus', 'focus', 'focus']);
});

test('an empty thread is opened again, the last one of them; in it the press changes nothing', async () => {
  const { did, press } = await desk([empty('old'), empty('last', { updatedAt: '2027-01-01T09:00:00.000Z' }), empty('a', { messageCount: 4 })], { id: 'a', messages: [{}] });
  await press(); await press(); assert.deepEqual(did, ['open last', 'focus', 'focus']);
  const begun = await desk([empty('old')], { id: 'a', messages: [{}] }, { waits: () => true }); await begun.press(); assert.deepEqual(begun.did, ['blank', 'focus'], 'what is written for the new task is not left behind');
});

test('a thread that somebody has named, pinned, planned or opened for the person is not taken for an empty one', async () => {
  const taken = [empty('n', { title: 'Sales' }), empty('p', { pinned: true }), empty('m', { kind: 'mission' }), empty('r', { relatedSessionId: 'x' }), empty('b', { brief: { title: 'x' } }), empty('his'), { ...empty('s'), rawKind: 'steward' }];
  const { did, press, state } = await desk(taken, { id: 'a', messages: [{}] }); await press(); assert.deepEqual(did, ['blank', 'focus']);
  const { untouched } = await page.load('new-task.js'); assert.equal(untouched({ ...empty('q'), messages: [], turnSeq: 1 }), false, 'its first turn runs'); state.displayTitles.set('z', 'Shown name'); assert.equal(untouched(empty('z')), false);
});

test('a thread that was put away, or works in a folder or with memories of its own, is not given to the next task', async () => {
  const rows = [empty('b', { cwd: 'C:\\usual' })], current = { id: 'a', messages: [{}] }, usual = { defaultWorkspace: 'C:/usual/' };
  const press = async (row, whole = {}, folders = []) => { const { did, press, state } = await desk([{ ...rows[0], ...row }], current); state.config = usual; page.api = async url => (url.includes('second-folder') ? { ok: true, folders } : { session: { ...rows[0], ...row, ...whole, messages: [] } }); await press(); return did[0]; };
  assert.equal(await press(), 'open b'); assert.equal(await press({ archived: true }), 'blank'); assert.equal(await press({ cwd: 'C:\\other' }), 'blank', 'the next words would go there');
  // The list does not know everything, and can be old.
  assert.equal(await press({}, { archivedTurnSeq: 0 }), 'blank', 'put away in another window'); assert.equal(await press({}, { cwd: 'C:\\other' }), 'blank'); assert.equal(await press({}, {}, [{ path: 'C:/more' }]), 'blank', 'a folder was added to it');
  assert.equal(await press({}, { memoryPins: [{ id: 'm' }] }), 'blank'); assert.equal(await press({}, { memoriesExplicit: true }), 'blank'); assert.equal(await press({}, { memoryExclusions: [{ id: 'm' }] }), 'blank'); assert.equal(await press({}, { memoryPins: [], memoryExclusions: [] }), 'open b');
});

test('in the empty thread that is open the press stays with its folder; once it is put away, a new task comes', async () => {
  const open = { ...empty('b', { cwd: 'C:\\other' }), messages: [] }, { did, press, state } = await desk([empty('b', { cwd: 'C:\\other' })], open), { notePutAway } = await page.load('new-task.js'); state.config = { defaultWorkspace: 'C:\\usual' };
  await press(); assert.deepEqual(did.splice(0), ['focus']); notePutAway(['b'], true); notePutAway(['b'], false); await press(); assert.deepEqual(did.splice(0), ['focus'], 'taken back'); notePutAway(['b'], true); await press(); assert.deepEqual(did, ['blank', 'focus']);
  // In another window, which this page has not heard of; what stands in its box stays where it is.
  let words = true; const there = await desk([empty('b')], { ...empty('b'), messages: [] }, { begun: () => words }); page.api = async () => ({ session: { ...empty('b'), messages: [], archivedTurnSeq: 0 } });
  await there.press(); assert.deepEqual(there.did, ['focus']); words = false; await there.press(); assert.deepEqual(there.did, ['focus', 'focus', 'blank', 'focus']);
});

test('what the list says of a thread can be old: one that has been written in meanwhile is not taken, and neither is one that is being deleted', async () => {
  const rows = [empty('b')], { did, press } = await desk(rows, { id: 'a', messages: [{}] });
  page.api = async () => ({ session: { ...rows[0], messages: [{ role: 'user', content: 'x' }] } }); await press(); assert.deepEqual(did.splice(0), ['blank', 'focus'], 'it is not even opened: what is typed meanwhile is for the new task');
  const away = await desk(rows, { id: 'a', messages: [{}] }); page.api = async () => { throw new Error('404'); }; await away.press(); assert.deepEqual(away.did, ['blank', 'focus'], 'deleted in another window');
  const late = await desk(rows, { id: 'a', messages: [{}] }, { open: async () => { throw new Error('404'); } }); await late.press(); assert.deepEqual(late.did, ['blank', 'focus']);
  const gone = await desk(rows, { id: 'a', messages: [{}] }); gone.state.sessionRemoval = { pending: new Set(['b']), done: new Set() }; await gone.press(); assert.deepEqual(gone.did, ['blank', 'focus']);
  const left = await desk(rows, { id: 'a', messages: [{}] }, { open: () => { left.state.currentSession = { id: 'c', messages: [{}] }; } }); await left.press(); assert.deepEqual(left.did, [], 'another one was chosen meanwhile: the keyboard is left alone');
});

test('pressed while another thread is being opened it stays with the new task', async () => {
  const { did, press, state } = await desk([empty('a', { messageCount: 4 })], { id: 'a', messages: [{}] }); await press(); did.length = 0;
  state.openingThread = { id: 'a' }; await press(); assert.deepEqual(did, ['blank', 'focus']);
});

test('the message waits for what is being chosen; what could not be saved holds it back once', async () => {
  const { choicesSaved, choosing } = await page.load('new-task.js'), { state } = await page.load('state.js'); Object.assign(state, { currentSession: { id: 'N' }, newTask: false }); assert.equal(await choicesSaved(), true);
  let done; const work = new Promise(yes => { done = yes; }); choosing('N', work); assert.equal(await choicesSaved('other'), true, 'a message to another thread does not wait'); let sent = null; const wait = choicesSaved().then(ok => { sent = ok; }); await new Promise(go => setTimeout(go, 5)); assert.equal(sent, null);
  done({ id: 'N' }); await wait; assert.equal(sent, true); choosing('N', Promise.resolve(null)); assert.equal(await choicesSaved(), false); assert.equal(await choicesSaved(), true);
  await assert.rejects(choosing('N', Promise.reject(new Error('no')))); await new Promise(go => setTimeout(go, 0)); assert.equal(await choicesSaved(), true); state.currentSession = null;
});

test('a choice whose thread was given up for another one does not reach that one', async () => {
  const { createQuickSwitchChips } = await page.load('steward-chips.js'), { choicesSaved, choosing } = await page.load('new-task.js'), asked = [], state = { config: { permissionMode: 'default', providers: [] } }; let give;
  const chips = createQuickSwitchChips({ state, t: key => key, offers: () => 'new-task', choosing, make: () => new Promise(yes => { give = yes; }), api: async (url, options) => { asked.push(url, options?.body); return { ok: true, session: { id: 'B' } }; } });
  const host = page.add('div'), choose = async (made, shown) => {
    chips.setSession(null); chips.open('permission'); host.querySelector('[data-permission-mode="plan"]').click(); chips.setSession(shown); give(made); await new Promise(go => setTimeout(go, 10));
  };
  // Who sends at once asks beforehand: what comes of the choice is known to that message, however fast it fails.
  chips.mount(host); chips.setSession(null); chips.open('permission'); host.querySelector('[data-permission-mode="plan"]').click(); const saved = choicesSaved('new-task'); give(null); assert.equal(await saved, false);
  await choose(null, { id: 'B' }); await choose({ id: 'N' }, { id: 'B' }); assert.deepEqual(asked, []); await choose({ id: 'N' }, { id: 'N' }); assert.equal(asked[0], '/api/sessions/N');
});

test('a folder for the new task waits for the first send and does not change the default', async context => {
  const { createWorkspacePreferencesDomain } = await page.load('workspace-preferences.js'), { bindNewTask, choicesSaved } = await page.load('new-task.js'), { state } = await page.load('state.js'), did = [];
  page.fromIndex(); document.documentElement.dataset.look = 'next'; context.after(() => { delete document.documentElement.dataset.look; });
  Object.assign(state, { config: { defaultWorkspace: 'C:\\usual', workspaces: [{ path: 'C:\\usual' }] }, currentSession: null, newTask: true, openingThread: null, chosenWorkspace: '' }); let patched;
  const { setWorkspace, currentWorkspace } = createWorkspacePreferencesDomain({ saveConfigPartial: async patch => { did.push(patch.defaultWorkspace); return true; }, patchSession: (id, patch) => { did.push(id + ' ' + patch.cwd); return new Promise(yes => { patched = yes; }); } });
  bindNewTask(async () => { did.push('made'); return null; });
  await setWorkspace('C:/other'); assert.deepEqual(did, []); assert.equal(currentWorkspace(), 'C:/other');
  state.currentSession = { id: 'N', cwd: 'C:/usual' }; state.newTask = false; assert.equal(currentWorkspace(), 'C:/usual');
  void setWorkspace('C:\\third'); let later = false; void choicesSaved().then(ok => { later = ok; }); await new Promise(go => setTimeout(go, 10)); assert.equal(later, false, 'the thread is there, the folder is not'); patched({}); await new Promise(go => setTimeout(go, 10)); assert.equal(later, true);
  state.currentSession = null; state.newTask = true; assert.equal(currentWorkspace(), 'C:/other');
  const { createSessionExperienceDomain } = await page.load('session-experience.js');
  const domain = createSessionExperienceDomain({ renderStaticMessage: () => document.createElement('div') });
  let request, fails = true;
  page.api = async (url, options) => {
    if (url === '/api/sessions' && options?.method === 'POST') { request = JSON.parse(options.body); if (fails) throw Error('gone'); return { ok: true, session: { id: 'first', cwd: request.cwd, messages: [] } }; }
    return { sessions: [], grants: [] };
  };
  const input = document.getElementById('promptInput'); input.value = 'keep these words';
  await assert.rejects(domain.newSession()); await page.wait(); assert.deepEqual([state.currentSession, input.value, request.cwd], [null, 'keep these words', 'C:/other']);
  fails = false; await domain.newSession(); await page.wait(); assert.equal(state.currentSession.cwd, 'C:/other');
  await domain.blankTask(); assert.equal(currentWorkspace(), state.config.defaultWorkspace);
});

test('the model and permission picked on the page go with the first sentence', async context => {
  context.after(() => { delete document.documentElement.dataset.look; });
  const { createThreadHead } = await page.load('thread-head.js'), { state } = await page.load('state.js'), { bindNewTask, startTask } = await page.load('new-task.js');
  page.fromIndex(); document.documentElement.dataset.look = 'next'; let made = 0;
  Object.assign(state, { newTask: true, currentSession: null, config: { permissionMode: 'default', activeProvider: 'p', providers: [{ id: 'p', label: 'P', baseUrl: 'https://p.example', model: 'a', models: [{ id: 'a' }, { id: 'b' }] }] } });
  bindNewTask(async () => { made++; return null; });
  const head = createThreadHead({ state }); const host = page.add('div', '', 'look-say'); head.chips.mount(host); head.render();
  head.chips.open('permission'); host.querySelector('[data-permission-mode="plan"]').click();
  await page.wait(); assert.equal(made, 0);
  head.chips.open('model'); host.querySelector('[data-model-id="b"]').click(); head.render();
  let body; await startTask('', async data => { body = data; return { session: {} }; });
  assert.deepEqual([made, body.task.permissionMode, body.task.engineRoute.model], [0, 'plan', 'b']);
  delete document.documentElement.dataset.look;
});

test('on first start the native picker can finish after Enter without a thread, retaining every folder in order', async context => {
  page.fromIndex(); await (await page.load('i18n.js')).setLocale('en-US');
  const { createSessionExperienceDomain } = await page.load('session-experience.js');
  document.documentElement.dataset.look = 'next'; context.after(() => { delete document.documentElement.dataset.look; });
  const { createSecondFolder } = await page.load('second-folder.js'), { state } = await page.load('state.js'), { choicesSaved } = await page.load('new-task.js');
  const before = state.config; context.after(() => { state.config = before; });
  Object.assign(state, { newTask: false, sessions: [], currentSession: null, config: { newLook: true, defaultWorkspace: 'C:/usual' } });
  let made = 0, finish, saved, sent;
  const folders = ['two','three','four'].map(name => ({ path: 'C:/' + name, name, state: 'ok', edit: true }));
  page.api = async (url, opts) => {
    if (url === '/api/session/second-folder' && opts.method === 'POST') return new Promise(done => { finish = done; });
    if (url === '/api/sessions' && opts.method === 'POST') { sent = JSON.parse(opts.body); return { session: { id: 'all', messages: [], cwd: sent.cwd } }; }
    return { sessions: [], grants: [] };
  };
  const host = page.add('div'), reports = [], line = createSecondFolder({ host, report: rows => reports.push(...rows), newSession: () => { made++; } });
  const adding = line.add(); void choicesSaved().then(ok => { saved = ok; }); await page.wait();
  assert.deepEqual([made, saved], [0, undefined]);
  finish({ ok: true, cwd: 'C:/one', folders, draft: 'batch', added: folders.map(f => f.path) });
  await adding; await page.wait(); assert.equal(saved, true); await line.refresh();
  assert.deepEqual([...host.querySelectorAll('.folder-label')].map(n => n.textContent), ['one','two','three','four']);
  const submit = page.api;
  page.api = async () => ({ ok: true, folders, refused: [{ path: 'X:/absent', code: 'gone' }], added: [] });
  const refused = line.add(), send = choicesSaved(); await refused;
  assert.equal(await send, false, 'a partial or failed choice must stop a simultaneous Enter');
  assert.ok(reports[0].includes('X:/absent'));
  page.api = submit;
  await createSessionExperienceDomain({ renderStaticMessage: () => document.createElement('div') }).newSession();
  assert.deepEqual([sent.cwd, sent.task?.draft], ['C:/one', 'batch']);
});

test('what was chosen for the first task of all goes with it, also when another window or the steward opens a thread meanwhile', async () => {
  const { chooseForTask, startTask, taskChoices } = await page.load('new-task.js'), { createSecondFolder } = await page.load('second-folder.js'), { state } = await page.load('state.js'), config = state.config; page.fromIndex();
  const first = () => Object.assign(state, { newTask: false, currentSession: null, openingThread: null, sessions: [], config: { newLook: true, defaultWorkspace: 'C:\\usual' } }), other = () => { state.sessions = [{ id: 'of-another-window' }]; }, sent = async () => { let body; await startTask('', async data => { body = data; return { session: {} }; }); return body.task; };
  first(); chooseForTask({ permissionMode: 'plan' }); other(); assert.ok(taskChoices(), 'it is still the same page'); assert.equal((await sent())?.permissionMode, 'plan');
  first(); let pick; page.api = async () => new Promise(done => { pick = done; }); const line = createSecondFolder({ host: page.add('div') }), adding = line.add(); await page.wait(); other();
  pick({ ok: true, draft: 'picked', folders: [{ path: 'C:\\two', name: 'two', state: 'ok', edit: true }], added: ['C:\\two'] }); await adding; await page.wait(); assert.equal((await sent())?.draft, 'picked');
  Object.assign(state, { config, newTask: false, sessions: [] });
});

test('the person goes to another thread while the first message is on its way: what was chosen stays with the words', async context => {
  const { chooseForTask, taskChoices } = await page.load('new-task.js'), { state } = await page.load('state.js'), { createSessionExperienceDomain } = await page.load('session-experience.js'), wasApi = page.api, config = state.config; page.fromIndex(); document.documentElement.dataset.look = 'next';
  context.after(() => { page.api = wasApi; delete document.documentElement.dataset.look; Object.assign(state, { currentSession: null, newTask: false, sessions: [], config }); });
  Object.assign(state, { newTask: true, currentSession: null, openingThread: null, sessions: [{ id: 'A' }], config: { newLook: true, defaultWorkspace: 'C:\\usual' } });
  let make; page.api = async (url, options) => (url === '/api/sessions' && options?.method === 'POST' ? new Promise(done => { make = () => done({ ok: true, session: { id: 'made', messages: [] } }); })
    : /^\/api\/sessions\/A/.test(url) ? { ok: true, session: { id: 'A', messages: [], turnSeq: 0 } } : { ok: true, sessions: [{ id: 'A' }], grants: [] });
  const domain = createSessionExperienceDomain({ renderStaticMessage: () => document.createElement('div') });
  chooseForTask({ permissionMode: 'plan', cwd: 'C:\\other' }); const making = domain.newSession(); await page.wait(); await domain.openSession('A'); make(); assert.equal(await making, null); assert.equal(state.currentSession.id, 'A');
  await domain.blankTask(); assert.deepEqual([taskChoices()?.permissionMode, taskChoices()?.cwd], ['plan', 'C:\\other']);
  const again = domain.newSession(); await page.wait(); make(); assert.equal((await again).id, 'made'); await domain.blankTask(); assert.deepEqual(taskChoices(), {}, 'it has gone with the message: the next task begins anew');
});

test('a depth of thinking chosen in the new look does not stop the first message in the look of today', async () => {
  const { chooseForTask, startTask } = await page.load('new-task.js'), { state } = await page.load('state.js'), config = state.config;
  Object.assign(state, { newTask: true, currentSession: null, config: { newLook: true } }); chooseForTask({ threadEffort: 'high', permissionMode: 'plan' }); state.config = { newLook: false };
  let body; await startTask('', async data => { body = data; return { session: {} }; }); assert.deepEqual(body.task, { permissionMode: 'plan' }); Object.assign(state, { config, newTask: false });
});

test('the keyboard stays in the line of the folders of a new task when one is taken away', async () => {
  const { createSecondFolder } = await page.load('second-folder.js'), { chooseForTask } = await page.load('new-task.js'), { state } = await page.load('state.js'), config = state.config, wasApi = page.api; page.fromIndex();
  Object.assign(state, { newTask: true, currentSession: null, openingThread: null, config: { newLook: true, defaultWorkspace: 'C:\\usual' } });
  const view = name => ({ path: 'C:\\' + name, name, state: 'ok', edit: true }), host = page.add('div'), line = createSecondFolder({ host }); chooseForTask({ draft: 'a', folders: [view('one'), view('two')] }); await line.refresh();
  page.api = async () => ({ ok: true, draft: 'b', folders: [view('two')] });
  const [first] = host.querySelectorAll('.folder-remove'); first.focus(); first.click(); document.activeElement.blur?.(); await page.wait(); assert.equal(document.activeElement.dataset?.folderAction, 'remove:C:\\two');
  page.api = wasApi; const { startTask } = await page.load('new-task.js'); await startTask('', async () => ({ session: {} })); Object.assign(state, { config, newTask: false });
});

test('a message is tried again with the chosen model once its turn is over, and not when anything was said since, be it in the same words', async () => {
  const { tryElsewhere } = await page.load('session-experience.js'), { state } = await page.load('state.js'), said = content => ({ role: 'user', content }); let sent = 0;
  const choose = async (then, meanwhile = () => {}) => { meanwhile(); const over = then(); await new Promise(go => setTimeout(go, 20)); state.streaming = false; await over; return sent; };
  const open = messages => { Object.assign(state, { streaming: false, currentSession: { id: 'A', messages } }); let then; tryElsewhere(own => { then = own.then; }, 'x', () => { sent += 1; }); return then; };
  assert.equal(await choose(open([said('look')])), 1); assert.equal(await choose(open([said('look')]), () => { state.streaming = true; }), 2, 'the card was there before the turn was over');
  assert.equal(await choose(open([said('look')]), () => { state.streaming = true; setTimeout(() => { state.currentSession.engineRoute = { model: 'm3' }; }, 5); }), 2, 'another model was chosen while it waited');
  assert.equal(await choose(open([said('look')]), () => { state.currentSession.messages.push({ role: 'assistant' }, said('look')); }), 2); assert.equal(await choose(open([said('look')]), () => { state.currentSession = { id: 'B', messages: [said('look')] }; }), 2); state.currentSession = null;
});

test('a choice makes the thread, once the new task is on the page; without one nobody makes any', async () => {
  const { state, press } = await desk(), { bindNewTask, draftId, newTaskOpen, threadForTask } = await page.load('new-task.js'); let made = 0;
  bindNewTask(async () => { made += 1; state.newTask = false; return state.currentSession = { id: 'N' }; });
  assert.deepEqual([await threadForTask(), draftId(), made], [null, '', 0], 'a first start, or a thread that was deleted');
  await press(); assert.deepEqual([newTaskOpen(), draftId()], [true, 'new-task']);
  assert.equal((await threadForTask()).id, 'N'); assert.equal((await threadForTask()).id, 'N'); assert.deepEqual([made, draftId(), newTaskOpen()], [1, 'N', false]);
});

test('its files wait for it while another thread is read, and go along into the thread that is made for it', async () => {
  const { createAttachmentTray } = await page.load('attachment-tray.js'), { createSessionExperienceDomain } = await page.load('session-experience.js'), { state } = await page.load('state.js');
  const wasApi = page.api, wasReader = globalThis.FileReader, tick = (ms = 5) => new Promise(go => setTimeout(go, ms)); let made = 0, fails = false;
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:'; setTimeout(() => this.onload(), 0); } };
  page.api = async (url, options) => {
    if (url === '/api/upload') return { ok: true, file: { id: JSON.parse(options.body).name, name: JSON.parse(options.body).name, size: 3 } };
    if (url === '/api/sessions' && options?.method === 'POST') { if (fails) throw new Error('no'); return { session: { id: 'new' + (made += 1), messages: [] } }; }
    const id = /^\/api\/sessions\/([^?]+)\?view=transcript/.exec(url)?.[1];
    return id ? { ok: true, session: { id, messages: [], turnSeq: 0 } } : { ok: true, sessions: [], grants: [] };
  };
  try {
    page.fromIndex(); Object.assign(state, { config: {}, sessions: [], attachments: [], uploading: 0, openingThread: null, currentSession: null, newTask: false });
    const tray = createAttachmentTray(), domain = createSessionExperienceDomain({ renderStaticMessage: () => document.createElement('div') }), add = name => tray.uploadFiles([{ name, size: 3 }]), files = () => state.attachments.map(file => file.name);
    const showNew = async () => { Object.assign(state, { openingThread: null }); await domain.blankTask(); await tick(); }, openA = async () => { await domain.openSession('A'); await tick(); };
    await openA(); await add('for-A.txt'); await showNew(); assert.deepEqual([state.currentSession, state.newTask, files()], [null, true, []]); await add('for-new.txt');
    await openA(); assert.deepEqual([state.newTask, files()], [false, ['for-A.txt']]); await showNew(); assert.deepEqual(files(), ['for-new.txt']);
    // A file added after another thread was clicked is for that one, as the words are; the others stay.
    let show; const slow = new Promise(yes => { show = yes; }), read = page.api; page.api = async (url, options) => { if (/\/api\/sessions\/A\?/.test(url)) await slow; return read(url, options); };
    const opened = domain.openSession('A'); await add('later-for-A.txt'); show(); await opened; await tick(); page.api = read; assert.deepEqual([state.currentSession.id, files(), tray.filesWaiting('new-task')], ['A', ['for-A.txt', 'later-for-A.txt'], 1]);
    await showNew(); assert.deepEqual([files(), tray.filesWaiting('new-task')], [['for-new.txt'], 1]);
    fails = true; await domain.newSession({ focus: false }).catch(() => {}); await tick(); assert.deepEqual([state.currentSession, files()], [null, ['for-new.txt']], 'it could not be made'); fails = false;
    await domain.newSession({ focus: false }); await tick(); assert.deepEqual([state.currentSession.id, state.newTask, files()], ['new1', false, ['for-new.txt']]);
    await showNew(); assert.deepEqual(files(), [], 'the next new task is empty'); await add('b.txt'); await domain.newSession(); tray.trayGoesTo('new2'); assert.deepEqual(files(), ['b.txt'], 'the first sentence takes them before the page has changed');
    await tick(); assert.deepEqual(files(), ['b.txt']); assert.equal(await domain.blankTask({ restore: true }), null, 'the page comes up late: what was chosen meanwhile stays'); assert.equal(state.currentSession.id, 'new2');
    await domain.removeSession('new2'); await tick(); assert.deepEqual([state.currentSession, state.newTask], [null, false], 'the page of today after a deletion: as it was');
    await openA(); document.documentElement.dataset.look = 'next'; await domain.removeSession('A'); await tick(); assert.deepEqual([state.currentSession, state.newTask], [null, true], 'in the new look a new task, which one can choose a model for');
  } finally { page.api = wasApi; globalThis.FileReader = wasReader; }
});
