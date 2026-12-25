'use strict';
// The line above the input box about whose notes a folder uses (memory-folder-line.js): what it says, that it is asked once,
// and what its buttons send. What the server does with it: memory-projects.test.js.
const { test } = require('node:test'), assert = require('node:assert/strict'), { openPage } = require('../lib/page-dom');

const X = { key: 'x'.repeat(16), label: 'repo', name: 'repo', count: 3, folders: [{ path: 'C:\\repo' }] }, HERE = { key: 'h'.repeat(16), label: 'neu', name: 'neu', count: 0, folders: [{ path: 'C:\\neu' }] };
test('one line, once per folder; a message means "leave it"; joining, putting together and separating send what was chosen', async () => {
  let answer = { ok: true, hint: 'new', project: HERE, projects: [X], candidate: null, late: 0, noted: 0, tied: 0 }; const posts = [];
  const page = openPage({ api: (url, options) => {
    if (!options?.body) return answer;
    posts.push(options.body);
    if (options.body.action === 'preview') return { ok: true, count: 2, similar: [{ here: { id: 'a', name: 'A', description: 'd' }, there: { id: 'b', name: 'B', description: 'e' }, }] };
    if (options.body.action === 'join') answer = { ...answer, hint: '', project: X, projects: [] };
    return { ok: true, moved: 2 };
  } });
  await (await page.load('i18n.js')).setLocale('zh-CN');
  const { createMemoryFolderLine } = await page.load('memory-folder-line.js'), { state } = await page.load('state.js'), { document } = page;
  const host = page.add('div', 'memoryFolderLine', 'hidden'); page.add('div', 'toastTray'); let cwd = 'C:\\neu', changed = 0; state.currentSession = { id: 's1', messages: [] };
  const line = createMemoryFolderLine({ host, currentWorkspace: () => cwd, changed: () => { changed += 1; } }), buttons = () => host.querySelectorAll('button'), settle = async () => { for (let n = 0; n < 6; n++) await new Promise(go => setImmediate(go)); };
  const press = async node => { node.click(); await settle(); };
  await line.refresh(); assert.equal(host.classList.contains('hidden'), false); assert.equal(buttons().length, 1);

  await press(buttons()[0]); const row = document.querySelector('.wp-pop-browse'); assert.match(row.textContent, /repo.*C:\\repo/, 'name and place together'); await press(row);
  assert.deepEqual(posts.map(({ action, project, cwd: at, sessionId }) => [action, project, at, sessionId]), [['join', X.key, 'C:\\neu', 's1']]); assert.equal(changed, 1); assert.match(host.textContent, /repo/); assert.equal(buttons().length, 1, 'the way back is there');
  line.sent(); await settle(); assert.equal(host.classList.contains('hidden'), true); assert.equal(posts.at(-1).action, 'dismiss');

  answer = { ...answer, hint: 'merge', project: { ...HERE, count: 2 }, candidate: X, projects: [X] }; cwd = 'C:\\b'; await line.refresh(); await press(buttons()[0]);
  const select = document.querySelector('.modal select'); select.value = 'here'; await press(document.querySelector('.modal-foot .primary')); assert.deepEqual([posts.at(-1).action, posts.at(-1).drop], ['merge', [{ side: 'there', id: 'b' }]]);

  answer = { ...answer, hint: 'auto', project: { ...X, folders: [{}, {}] }, noted: 2, tied: 1 }; cwd = 'C:\\c'; await line.refresh(); await press(buttons()[0]); await press(document.querySelector('.modal-foot .primary')); assert.deepEqual([posts.at(-1).action, posts.at(-1).take], ['separate', true]);

  answer = { ...answer, hint: 'replaced' }; cwd = 'C:\\d'; await line.refresh(); const before = posts.length; line.sent(); await settle(); assert.deepEqual([posts.length, host.classList.contains('hidden')], [before, false], 'this question stays until it is answered'); await press(buttons()[1]); assert.equal(posts.at(-1).action, 'fresh');

  answer = { ...answer, hint: 'new' }; state.currentSession = { id: 's2', messages: [{ role: 'user' }] }; await line.refresh(); assert.equal(host.classList.contains('hidden'), true, 'an old conversation is not new here'); cwd = 'C:\\e'; await line.refresh(); assert.equal(host.classList.contains('hidden'), false, 'one that was just moved is');
});
