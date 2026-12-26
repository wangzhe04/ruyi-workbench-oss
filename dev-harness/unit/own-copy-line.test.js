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
    drafts: { draftOf: () => 'half a sentence', write: (id, text) => wrote.push([id, text]) }, filesBack: (id, files) => backed.push([id, files.length]) });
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
  answers.push({ moved: true, sessionId: 'sess_new', cwd: 'C:/copy', branch: 'ruyi/x' }, { offer: null, place: { branch: 'ruyi/x', folder: 'C:/copy', idle: true } });
  await buttons()[0].onclick();
  assert.equal(asked.at(-2).uncommitted, true); assert.deepEqual(wrote, [['sess_new', 'half a sentence'], ['sess_a', '']]);
  assert.deepEqual([backed, state.attachments, went], [[['sess_new', 1]], [], [['sess_new', 'sess_a']]]);
  assert.match(words(), /ownCopy\.place/); assert.equal(buttons().length, 0);
  // The same thread was moved in another window: this one takes the folder over before anything is sent from it.
  state.currentSession = { id: 'sess_c', cwd: 'C:/repo' };
  answers.push({ offer: null, place: { branch: 'ruyi/y', folder: 'C:/copy2', idle: false } }); await line.refresh();
  assert.equal(state.currentSession.cwd, 'C:/repo', 'not while it runs');
  answers.push({ offer: null, place: { branch: 'ruyi/y', folder: 'C:/copy2', idle: true } }); await line.refresh();
  assert.equal(state.currentSession.cwd, 'C:/copy2');
});
