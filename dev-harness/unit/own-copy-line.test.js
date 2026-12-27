'use strict';
// The line above the input box about an own copy (public/js/own-copy.js): what it says, what one button does, and that the words
// and files of a thread that goes on in a new one go with it.
const { test } = require('node:test'), assert = require('node:assert/strict');
const { installPage } = require('../lib/page-dom'), page = installPage();

test('who is at work and one button; the question; the draft goes to the new thread; the place stays', async () => {
  const host = page.add('div', 'ownCopyLine'); host.className = 'hidden'; page.add('div', 'toastTray');
  const { state } = await page.load('state.js'), { createOwnCopy } = await page.load('own-copy.js');
  const asked = [], answers = [], went = [], wrote = [], backed = [];
  page.api = async (url, options) => { const body = JSON.parse(options.body); asked.push(body); const answer = answers.shift(); return answer.code ? new Response(JSON.stringify({ ok: false, error: answer }), { status: 409 }) : { ok: true, ...answer }; };
  const line = createOwnCopy({ apiErrText: () => 'open files', apiErrorInfo: error => ({ code: /copy_uncommitted/.test(error.message) ? 'thread.copy_uncommitted' : '' }),
    moved: (done, from) => { went.push([done.sessionId, from]); if (done.sessionId === from) state.currentSession.cwd = done.cwd; else state.currentSession = { id: done.sessionId, cwd: done.cwd }; },
    drafts: { draftOf: () => 'half a sentence', write: (id, text) => wrote.push([id, text]) }, filesBack: (id, files) => backed.push([id, files.length]), busy: () => false });
  const buttons = () => host.querySelectorAll('button'), words = () => host.textContent;
  state.currentSession = { id: 'sess_a', cwd: 'C:/repo' }; state.attachments = [{ id: 'f1' }];
  answers.push({ offer: null, place: null }); await line.refresh();
  assert.ok(host.classList.contains('hidden')); assert.equal(words(), '');
  answers.push({ offer: { holder: { sessionId: 'sess_b', title: 'B' }, talking: true }, place: null }); await line.refresh();
  assert.ok(!host.classList.contains('hidden')); assert.equal(buttons().length, 1); assert.match(words(), /ownCopy\.offer/);
  answers.push({ code: 'thread.copy_uncommitted', message: 'thread.copy_uncommitted', params: { count: 2 } }); await buttons()[0].onclick(); await page.settle?.();
  assert.equal(buttons().length, 2); assert.match(words(), /open files/);
  answers.push({ offer: { holder: { sessionId: 'sess_b', title: 'B' }, talking: true }, place: null }); await line.refresh();
  assert.equal(buttons().length, 2, 'the question stays while the line is looked at anew');
  answers.push({ moved: true, sessionId: 'sess_new', cwd: 'C:/copy', branch: 'ruyi/x', secondFolderLost: 'kunde' }, { offer: null, place: { branch: 'ruyi/x', folder: 'C:/copy', idle: true } });
  await buttons()[0].onclick();
  assert.equal(asked.at(-2).uncommitted, true); assert.deepEqual(wrote, [['sess_new', 'half a sentence'], ['sess_a', '']]);
  assert.deepEqual([backed, state.attachments, went], [[['sess_new', 1]], [], [['sess_new', 'sess_a']]]);
  assert.match(words(), /ownCopy\.place/); assert.equal(buttons().length, 0);
  assert.match(document.getElementById('toastTray').textContent, /secondFolder\.leftBehind/, 'the second folder that stayed behind is said');
  // The same thread was moved in another window: this one takes the folder over before anything is sent from it.
  state.currentSession = { id: 'sess_c', cwd: 'C:/repo' };
  answers.push({ offer: null, place: { branch: 'ruyi/y', folder: 'C:/copy2', idle: false } }); await line.refresh();
  assert.equal(state.currentSession.cwd, 'C:/repo', 'not while it runs');
  answers.push({ offer: null, place: { branch: 'ruyi/y', folder: 'C:/copy2', idle: true } }); await line.refresh();
  assert.equal(state.currentSession.cwd, 'C:/copy2');
});

test('Send while the copy is made waits for it: it goes on only for the thread that then has the copy, with the same words', async () => {
  const { state } = await page.load('state.js'), { createOwnCopy } = await page.load('own-copy.js');
  const host = document.getElementById('ownCopyLine'), box = page.add('textarea', 'promptInput');
  let release;
  const answers = [], offer = { offer: { holder: { sessionId: 'sess_b', title: 'B' }, talking: false }, place: null };
  page.api = async () => ({ ok: true, ...await answers.shift() });
  const line = createOwnCopy({ apiErrText: () => '', apiErrorInfo: () => ({}), moved: (done, from) => { if (done.sessionId === from) state.currentSession.cwd = done.cwd; else state.currentSession = { id: done.sessionId, cwd: done.cwd }; },
    busy: () => false, drafts: { draftOf: () => box.value, write() {} }, filesBack() {} });
  state.attachments = [];
  const press = async () => {
    answers.push(offer); await line.refresh();
    assert.equal(line.waiting(), null, 'nothing is being made');
    answers.push(new Promise(done => { release = done; }), { offer: null, place: null });
    return { made: host.querySelectorAll('button')[0].onclick() };
  };
  for (const [answer, typedOn, goes] of [[{ moved: true, sessionId: 'sess_e', cwd: 'C:/copy' }, false, true], [{ moved: false, reason: 'alone' }, false, true],
    [{ moved: false, reason: 'began' }, false, false], [{ moved: true, sessionId: 'sess_e', cwd: 'C:/copy' }, true, false]]) {
    state.currentSession = { id: 'sess_e', cwd: 'C:/repo' }; box.value = 'the table';
    const { made } = await press(), sent = line.waiting();
    assert.ok(sent, 'Send has something to wait for'); if (typedOn) box.value = 'the table, and';
    release(answer); await made;
    assert.equal(await sent, goes, JSON.stringify([answer, typedOn]));
  }
});

test('a file that is still being uploaded goes along; pressed twice, only the last press speaks; an empty box promises nothing', async () => {
  const { state } = await page.load('state.js'), { createOwnCopy } = await page.load('own-copy.js');
  const host = document.getElementById('ownCopyLine'), box = document.getElementById('promptInput'), tray = document.getElementById('toastTray'), answers = [], backed = [];
  page.api = async () => ({ ok: true, ...await answers.shift() });
  const slot = {};
  const line = createOwnCopy({ captureUploads: () => state.uploading ? [slot] : [], apiErrText: () => '', apiErrorInfo: () => ({}), moved: done => { state.currentSession = { id: done.sessionId, cwd: done.cwd }; }, busy: () => false,
    drafts: { draftOf: () => box.value, write(id, text) { if (id === 'sess_i') box.value = text; } }, filesBack: (id, files) => { backed.push([id, files.map(file => file.id)]); state.attachments.push(...files); } });
  const press = async () => { answers.push({ offer: { holder: { sessionId: 'sess_b', title: 'B' }, talking: true }, place: null }); await line.refresh();
    answers.push({ moved: true, sessionId: 'sess_i', cwd: 'C:/copy' }, { offer: null, place: null }); return host.querySelectorAll('button')[0].onclick(); };
  const said = key => tray.textContent.split(key).length - 1, before = [said('ownCopy.willSend'), said('ownCopy.notSent')];
  state.currentSession = { id: 'sess_h', cwd: 'C:/repo' }; state.attachments = [{ id: 'there' }]; state.uploading = 1; box.value = 'the table';
  const made = press(); await new Promise(resolve => setTimeout(resolve, 20));
  const first = line.waiting(); box.value = 'the table, and a list'; const second = line.waiting();
  await new Promise(resolve => setTimeout(resolve, 250)); assert.equal(state.currentSession.id, 'sess_h', 'it waits for the file');
  slot.record = { id: 'late' }; state.attachments.push(slot.record); state.uploading = 0; await made;
  assert.deepEqual([await first, await second], [false, true]); assert.deepEqual(backed, [['sess_i', ['there', 'late']]]);
  assert.equal(said('ownCopy.notSent'), before[1], 'nobody says that it was not sent');
  state.currentSession = { id: 'sess_h', cwd: 'C:/repo' }; state.attachments = []; box.value = ''; const promised = said('ownCopy.willSend');
  const again = press(); await new Promise(resolve => setTimeout(resolve, 20)); const empty = line.waiting(); await again; await empty;
  assert.equal(said('ownCopy.willSend'), promised);
  // Put into the tray after Enter: nobody has pressed send for it. The words stay with it, and the page says so.
  state.currentSession = { id: 'sess_h', cwd: 'C:/repo' }; state.attachments = [{ id: 'there' }]; state.uploading = 1; box.value = 'the table';
  const last = press(); await new Promise(resolve => setTimeout(resolve, 20)); const held = line.waiting(), told = said('ownCopy.notSent');
  slot.record = { id: 'on its way' }; state.attachments.push(slot.record, { id: 'later' }); state.uploading = 0; await last; assert.equal(await held, false); assert.equal(said('ownCopy.notSent'), told + 1);
});

test('replacing a cancelled upload after Enter during copy creation keeps the new file unsent', async () => {
  const { state } = await page.load('state.js'), { createOwnCopy } = await page.load('own-copy.js'), { createAttachmentTray } = await page.load('attachment-tray.js');
  const host = page.add('div', 'attachmentTray'), reader = globalThis.FileReader, api = page.api;
  const tray = createAttachmentTray(), load = [];
  globalThis.FileReader = class { readAsDataURL() { load.push(() => this.onload()); } };
  try {
    state.currentSession = { id: 'original' }; state.attachments = []; document.dispatchEvent(new Event('ruyi:thread-shown'));
    document.getElementById('promptInput').value = 'see file';
    let release;
    page.api = async (url, options) => {
      const body = JSON.parse(options.body);
      if (url.endsWith('/upload')) return { ok: true, file: { id: body.name, name: body.name } };
      if (body.look) return { ok: true, offer: { holder: { title: 'B' } } };
      return new Promise(done => { release = done; });
    };
    const line = createOwnCopy({ captureUploads: tray.captureUploads, busy: () => false, drafts: { draftOf: () => 'see file', write() {} },
      filesBack: (id, files) => state.attachments.push(...files), moved: done => { state.currentSession = { id: done.sessionId }; } });
    await line.refresh(); const making = document.getElementById('ownCopyLine').querySelector('button').onclick();
    const first = tray.uploadFiles([{ name: 'first.txt', size: 3 }]), sent = line.waiting();
    host.querySelector('.attach-x').onclick(); load.shift()(); await first;
    const next = tray.uploadFiles([{ name: 'later.txt', size: 3 }]); load.shift()(); await next;
    release({ ok: true, moved: true, sessionId: 'copy' }); await making;
    assert.deepEqual([state.attachments.map(f => f.name), await sent], [['later.txt'], false]);
  } finally { globalThis.FileReader = reader; page.api = api; }
});

test('a thread that runs by the time the copy is there is not left, and keeps its words', async () => {
  const { state } = await page.load('state.js'), { createOwnCopy } = await page.load('own-copy.js');
  const host = document.getElementById('ownCopyLine'), went = [], wrote = [], answers = [];
  page.api = async () => ({ ok: true, ...answers.shift() });
  const line = createOwnCopy({ apiErrText: () => '', apiErrorInfo: () => ({}), moved: done => went.push(done.sessionId), busy: id => id === 'sess_f',
    drafts: { draftOf: () => 'the table', write: (id, text) => wrote.push([id, text]) }, filesBack() {} });
  state.currentSession = { id: 'sess_f', cwd: 'C:/repo' }; state.attachments = [{ id: 'f2' }];
  answers.push({ offer: { holder: { sessionId: 'sess_b', title: 'B' }, talking: true }, place: null }); await line.refresh();
  answers.push({ moved: true, sessionId: 'sess_g', cwd: 'C:/copy' }, { offer: null, place: null });
  await host.querySelectorAll('button')[0].onclick();
  assert.deepEqual([went, wrote, state.attachments.length, state.currentSession.id], [[], [], 1, 'sess_f']);
});
