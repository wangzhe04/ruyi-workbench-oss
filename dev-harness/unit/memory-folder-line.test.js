'use strict';
// The line above the input box about whose notes a folder uses (memory-folder-line.js): what it says, that it is asked once,
// and what its buttons send. What the server does with it: memory-projects.test.js.
const { test } = require('node:test'), assert = require('node:assert/strict'), { openPage } = require('../lib/page-dom');

const X = { key: 'x'.repeat(16), label: 'repo', name: 'repo', count: 3, folders: [{ path: 'C:\\repo' }] }, HERE = { key: 'h'.repeat(16), label: 'neu', name: 'neu', count: 0, folders: [{ path: 'C:\\neu' }] };
test('one line, once per folder; a message means "leave it"; joining, putting together and separating send what was chosen', async () => {
  let answer = { ok: true, hint: 'new', project: HERE, projects: [X], candidate: null, late: 0, noted: 0, tied: 0 }; const posts = [], note = id => ({ id, name: id, description: 'd ' + id }); let similar = [{ here: note('a'), there: note('b') }], left = 0, sealed = 0;
  const page = openPage({ api: (url, options) => {
    if (!options?.body) return answer;
    posts.push(options.body);
    if (options.body.action === 'preview') return { ok: true, count: 2, similar, ...(sealed ? { sealed } : {}) };
    if (options.body.action === 'join') answer = { ...answer, hint: '', project: X, projects: [] };
    return { ok: true, moved: 2, left };
  } });
  await (await page.load('i18n.js')).setLocale('zh-CN');
  const { createMemoryFolderLine } = await page.load('memory-folder-line.js'), { state } = await page.load('state.js'), { document } = page;
  const host = page.add('div', 'memoryFolderLine', 'hidden'); page.add('div', 'toastTray'); const lasting = page.add('div', 'memoryFolderPanel', 'hidden'); let cwd = 'C:\\neu', changed = 0; state.currentSession = { id: 's1', messages: [] };
  const line = createMemoryFolderLine({ host, lasting, currentWorkspace: () => cwd, changed: () => { changed += 1; } }), buttons = () => host.querySelectorAll('button'), settle = async () => { for (let n = 0; n < 6; n++) await new Promise(go => setImmediate(go)); };
  const press = async node => { node.click(); await settle(); };
  await line.refresh(); assert.equal(host.classList.contains('hidden'), false); assert.equal(buttons().length, 1);

  await press(buttons()[0]); const row = document.querySelector('.wp-pop-browse'); assert.match(row.textContent, /repo.*C:\\repo/, 'name and place together'); await press(row);
  assert.deepEqual(posts.map(({ action, project, cwd: at, sessionId }) => [action, project, at, sessionId]), [['join', X.key, 'C:\\neu', 's1']]); assert.equal(changed, 1); assert.match(host.textContent, /repo/); assert.equal(buttons().length, 1, 'the way back is there');
  line.sent(); await settle(); assert.equal(host.classList.contains('hidden'), true); assert.equal(posts.at(-1).action, 'dismiss');

  answer = { ...answer, hint: 'merge', project: { ...HERE, count: 2 }, candidate: X, projects: [X] }; cwd = 'C:\\b'; await line.refresh(); await press(buttons()[0]);
  const select = document.querySelector('.modal select'); select.value = 'here'; await press(document.querySelector('.modal-foot .primary')); assert.deepEqual([posts.at(-1).action, posts.at(-1).drop], ['merge', [{ side: 'there', id: 'b' }]]);

  similar = [{ here: note('a'), there: note('b') }, { here: note('c'), there: note('b') }]; left = 2; cwd = 'C:\\b2'; await line.refresh(); await press(buttons()[0]); const two = document.querySelectorAll('.modal select'); two[0].value = 'here'; two[1].value = 'there'; await press(document.querySelector('.modal-foot .primary'));
  assert.deepEqual(posts.at(-1).drop, [{ side: 'here', id: 'c' }], 'what one choice keeps no other one throws away'); assert.match(document.getElementById('toastTray').textContent, /还有 2 条/, 'what is held by another program is said'); left = 0;

  answer = { ...answer, hint: '', project: { ...X, folders: [{}, {}] }, projects: [HERE] }; await line.panel(); assert.deepEqual([lasting.classList.contains('hidden'), lasting.querySelectorAll('button').length, /repo/.test(lasting.textContent)], [false, 2, true], 'in the library the way out and the way in stay, long after the line has gone');
  await press(lasting.querySelectorAll('button')[0]); await press(document.querySelector('.modal-foot .primary')); assert.equal(posts.at(-1).action, 'separate'); await press(lasting.querySelectorAll('button')[1]); await press(document.querySelector('.wp-pop-browse')); assert.deepEqual([posts.at(-1).action, posts.at(-1).project], ['join', HERE.key]);
  answer = { ...answer, project: HERE, projects: [] }; await line.panel(); assert.equal(lasting.classList.contains('hidden'), true, 'one project alone needs no choice');

  answer = { ...answer, hint: 'auto', project: { ...X, folders: [{}, {}] }, noted: 2, tied: 1 }; cwd = 'C:\\c'; await line.refresh(); await press(buttons()[0]); await press(document.querySelector('.modal-foot .primary')); assert.deepEqual([posts.at(-1).action, posts.at(-1).take], ['separate', true]);

  // Notes that cannot be read (3.3): the folder is not called empty, and both windows say what stays behind.
  answer = { ...answer, hint: 'new', project: { ...HERE, unread: 1 }, projects: [X] }; sealed = 1; similar = []; cwd = 'C:\\c2'; await line.refresh(); await press(buttons()[0]); await press([...document.querySelectorAll('.wp-pop-browse')].at(-1)); assert.equal(posts.at(-1).action, 'preview', 'not simply joined'); assert.match([...document.querySelectorAll('.modal')].at(-1).textContent, /还有 1 条是加密的/);
  await press([...document.querySelectorAll('.modal-foot .primary')].at(-1)); assert.equal(posts.at(-1).action, 'merge');
  answer = { ...answer, hint: 'auto', project: { ...X, folders: [{}, {}] }, noted: 0, tied: 0, sealed: 2 }; cwd = 'C:\\c3'; await line.refresh(); await press(buttons()[0]); assert.match([...document.querySelectorAll('.modal')].at(-1).textContent, /还有 2 条是加密的/); await press([...document.querySelectorAll('.modal-foot .primary')].at(-1)); assert.deepEqual([posts.at(-1).action, posts.at(-1).take], ['separate', true]);
  answer = { ...answer, sealed: 0 };

  answer = { ...answer, hint: 'replaced' }; cwd = 'C:\\d'; await line.refresh(); const before = posts.length; line.sent(); await settle(); assert.deepEqual([posts.length, host.classList.contains('hidden')], [before, false], 'this question stays until it is answered'); await press(buttons()[1]); assert.equal(posts.at(-1).action, 'fresh');

  answer = { ...answer, hint: 'new' }; state.currentSession = { id: 's2', messages: [{ role: 'user' }] }; await line.refresh(); assert.equal(host.classList.contains('hidden'), true, 'an old conversation is not new here'); cwd = 'C:\\e'; await line.refresh(); assert.equal(host.classList.contains('hidden'), false, 'one that was just moved is');
});
