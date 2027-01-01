'use strict';
// "New task" in the new look (public/js/new-task.js): the page comes at once, the thread with the first thing that has to be kept in one.
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { installPage } = require('../lib/page-dom');

const page = installPage();
const empty = (id, more = {}) => ({ id, title: 'New session', messageCount: 0, updatedAt: '2027-01-01T08:00:00.000Z', kind: 'quick_ask', ...more });

async function desk(sessions = [], current = null, own = {}) {
  const { state } = await page.load('state.js'), { createNewTask } = await page.load('new-task.js'), did = [];
  Object.assign(state, { sessions, currentSession: current, newTask: false, streaming: false, displayTitles: new Map() });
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
    const showNew = async () => { await domain.blankTask(); await tick(); }, openA = async () => { await domain.openSession('A'); await tick(); };
    await openA(); await add('for-A.txt'); await showNew(); assert.deepEqual([state.currentSession, state.newTask, files()], [null, true, []]); await add('for-new.txt');
    await openA(); assert.deepEqual([state.newTask, files()], [false, ['for-A.txt']]); await showNew(); assert.deepEqual(files(), ['for-new.txt']);
    fails = true; await domain.newSession({ focus: false }).catch(() => {}); await tick(); assert.deepEqual([state.currentSession, files()], [null, ['for-new.txt']], 'it could not be made'); fails = false;
    await domain.newSession({ focus: false }); await tick(); assert.deepEqual([state.currentSession.id, state.newTask, files()], ['new1', false, ['for-new.txt']]);
    await showNew(); assert.deepEqual(files(), [], 'the next new task is empty'); await add('b.txt'); await domain.newSession(); tray.trayGoesTo('new2'); assert.deepEqual(files(), ['b.txt'], 'the first sentence takes them before the page has changed');
    await tick(); assert.deepEqual(files(), ['b.txt']); assert.equal(await domain.blankTask({ restore: true }), null, 'the page comes up late: what was chosen meanwhile stays'); assert.equal(state.currentSession.id, 'new2');
    await domain.removeSession('new2'); await tick(); assert.deepEqual([state.currentSession, state.newTask], [null, false], 'the page of today after a deletion: as it was');
    await openA(); document.documentElement.dataset.look = 'next'; await domain.removeSession('A'); await tick(); assert.deepEqual([state.currentSession, state.newTask], [null, true], 'in the new look a new task, which one can choose a model for');
  } finally { page.api = wasApi; globalThis.FileReader = wasReader; }
});
