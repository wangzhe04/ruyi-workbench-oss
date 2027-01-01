'use strict';
// The line above the input box about whose notes a folder uses (memory-folder-line.js): what it says, that it is asked once,
// and what its buttons send. What the server does with it: memory-projects.test.js.
const { test } = require('node:test'), assert = require('node:assert/strict'), { openPage } = require('../lib/page-dom');

const X = { key: 'x'.repeat(16), label: 'repo', name: 'repo', mark: 'these', count: 3, folders: [{ path: 'C:\\repo' }] }, HERE = { key: 'h'.repeat(16), label: 'neu', name: 'neu', count: 0, folders: [{ path: 'C:\\neu' }] };
test('project menu names all folders, counts unread notes, and checks before clearing', async () => {
  const posts = [], project = { ...X, unread: 1, folders: [{ ...X.folders[0], key: X.key }, { ...HERE.folders[0], key: HERE.key }] }; let refuse = '';
  const page = openPage({ api: (_, options) => {
    if (!options?.body) return { folder: HERE.key, project, projects: [HERE] };
    posts.push(options.body);
    if (refuse) throw new Error(refuse);
    return { ok: true, count: 3, deleted: 4, similar: [] };
  } });
  await (await page.load('i18n.js')).setLocale('zh-CN');
  const { createMemoryFolderLine } = await page.load('memory-folder-line.js'), { state } = await page.load('state.js');
  state.currentSession = { id: 's1' };
  const lasting = page.add('div', 'memoryFolderPanel'); let reloads = 0; const line = createMemoryFolderLine({ lasting, currentWorkspace: () => 'C:\\neu', changed: () => { reloads++; } });
  const tray = page.add('div', 'toastTray');
  const press = async node => { assert.ok(node); node.click(); for (let i = 0; i < 8; i++) await new Promise(go => setImmediate(go)); };
  const find = selector => page.document.querySelector(selector);
  await line.panel();
  const menu = find('.memory-project-menu'), choose = word => {
    menu.open = true;
    return press([...menu.querySelectorAll('button')].find(node => node.textContent.includes(word)));
  };
  assert.match(find('#memoryFolderPanel h4')?.textContent || '', /repo/);
  for (const text of ['C:\\repo', 'C:\\neu', '4 条', '1 条现在读不出来']) assert.ok(lasting.textContent.includes(text), text);
  assert.deepEqual([...lasting.querySelectorAll('.memory-project-path')].filter(row => row.querySelector('b')).map(row => row.textContent), ['C:\\neu当前文件夹'], 'which of them this thread works in');
  menu.open = true; menu.querySelector('summary').focus(); page.fire(menu, 'keydown', { key: 'ArrowDown' }); assert.match(page.document.activeElement.textContent, /改名/);
  page.fire(menu, 'keydown', { key: 'ArrowUp' }); page.fire(menu, 'keydown', { key: 'ArrowUp' }); assert.match(page.document.activeElement.textContent, /删除/, 'round the end');
  page.fire(menu, 'keydown', { key: 'Escape' }); assert.equal(menu.open, false);
  assert.equal(page.document.activeElement, menu.querySelector('summary'));
  await choose('改名');
  const input = find('.modal input'), save = find('.modal-foot .primary');
  assert.equal(input.value, 'repo'); assert.equal(input.maxLength, 80);
  input.value = ' '; page.fire(input, 'input'); assert.ok(save.disabled);
  input.value = ' Books '; page.fire(input, 'input'); refuse = 'no answer'; await press(save); assert.equal(find('.modal input').value, ' Books ', 'not saved: what was typed is still there');
  refuse = ''; await press(save); assert.equal(find('.modal'), null);
  assert.deepEqual(posts.splice(0).map(row => [row.action, row.name, row.projectKey]), [['rename', 'Books', X.key], ['rename', 'Books', X.key]]); posts.push('rename');
  await choose('合在一起'); assert.equal(page.document.activeElement, find('.wp-fav-main'));
  await press(find('.wp-fav-main')); assert.equal(posts.at(-1).action, 'preview', 'merge the whole shared project');
  await press(find('.modal-foot .primary')); assert.equal(posts.at(-1).action, 'merge');
  await choose('删除');
  assert.deepEqual([find('.modal h3').textContent, ...[...find('.modal-body').querySelectorAll('p')].map(row => row.textContent)], ['删除「repo」的全部记忆？', '会删除「repo」现在的 4 条记忆，还有管家为这个项目记下的内容。删除后找不回来。',
    '其中 1 条现在读不出来，也会删除。', '2 个文件夹共用这些记忆，删除后哪个都没有了。', '项目名称、文件夹和里面的文件、全局记忆都不动。']);
  await press(find('.modal-foot button')); assert.equal(posts.length, 3, 'cancel is first');
  await choose('删除'); await press(find('.modal-foot .danger'));
  assert.deepEqual(posts.at(-1), { action: 'delete', expect: 4, mark: X.mark, keepProject: true, projectKey: X.key, sessionId: 's1', cwd: 'C:\\neu' });
  assert.match(tray.textContent, /已删除「repo」的 4 条记忆/);
  refuse = 'one more by now'; const before = reloads; await choose('删除'); await press(find('.modal-foot .danger')); assert.deepEqual([find('.modal'), reloads], [null, before + 1], 'refused: the question goes and the page is read again'); refuse = ''; posts.pop();
  await choose('删除'); state.currentSession = { id: 's2' }; await press(find('.modal-foot .danger'));
  assert.equal(posts.length, 4, 'an old question never clears another thread');
});

test('an old panel cannot be used while the default folder replaces a thread', async () => {
  const page = openPage({ api: () => ({ project: X, projects: [HERE] }) });
  const { createMemoryFolderLine } = await page.load('memory-folder-line.js'), { state } = await page.load('state.js');
  const section = page.add('section', 'tab-memory', 'tool-section active'), lasting = page.add('div', 'memoryFolderPanel');
  section.append(lasting);
  let reloads = 0;
  const line = createMemoryFolderLine({ lasting, currentWorkspace: () => 'C:\\repo', changed: () => { reloads++; } });
  state.currentSession = { id: 's' }; await line.refresh(); await line.panel();
  const before = reloads;
  state.currentSession = null; await line.refresh();
  assert.equal(reloads, before + 1);
});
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

  await press(buttons()[0]); const row = document.querySelector('.wp-fav-main'); assert.match(row.textContent, /repo.*C:\\repo/, 'name and place together'); await press(row);
  assert.deepEqual(posts.map(({ action, project, cwd: at, sessionId }) => [action, project, at, sessionId]), [['join', X.key, 'C:\\neu', 's1']]); assert.equal(changed, 1); assert.match(host.textContent, /repo/); assert.equal(buttons().length, 1, 'the way back is there');
  line.sent(); await settle(); assert.equal(host.classList.contains('hidden'), true); assert.equal(posts.at(-1).action, 'dismiss');

  answer = { ...answer, hint: 'merge', project: { ...HERE, count: 2 }, candidate: X, projects: [X] }; cwd = 'C:\\b'; await line.refresh(); await press(buttons()[0]);
  const select = document.querySelector('.modal select'); select.value = 'here'; await press(document.querySelector('.modal-foot .primary')); assert.deepEqual([posts.at(-1).action, posts.at(-1).drop], ['merge', [{ side: 'there', id: 'b', pair: similar[0] }]]);

  similar = [{ here: note('a'), there: note('b') }, { here: note('c'), there: note('b') }]; left = 2; cwd = 'C:\\b2'; await line.refresh(); await press(buttons()[0]); const two = document.querySelectorAll('.modal select'); two[0].value = 'here'; two[1].value = 'there'; await press(document.querySelector('.modal-foot .primary'));
  assert.deepEqual(posts.at(-1).drop, [{ side: 'here', id: 'c', pair: similar[1] }], 'what one choice keeps no other one throws away'); assert.match(document.getElementById('toastTray').textContent, /还有 2 条/, 'what is held by another program is said'); left = 0;

  answer = { ...answer, hint: '', project: { ...X, folders: [{}, {}] }, projects: [HERE] }; await line.panel(); assert.deepEqual([lasting.classList.contains('hidden'), !!lasting.querySelector('.memory-project-menu'), /repo/.test(lasting.textContent)], [false, true, true], 'in the library the way out and the way in stay, long after the line has gone');
  const action = word => [...lasting.querySelectorAll('button')].find(node => node.textContent.includes(word));
  await press(action('分开')); await press(document.querySelector('.modal-foot .primary')); assert.equal(posts.at(-1).action, 'separate'); await press(action('改用')); await press(document.querySelector('.wp-fav-main')); assert.deepEqual([posts.at(-1).action, posts.at(-1).project], ['join', HERE.key]);
  answer = { ...answer, project: HERE, projects: [] }; await line.panel(); assert.equal(lasting.classList.contains('hidden'), false, 'a single empty project can still be named');

  answer = { ...answer, hint: 'auto', project: { ...X, folders: [{}, {}] }, noted: 2, tied: 1 }; cwd = 'C:\\c'; await line.refresh(); await press(buttons()[0]); await press(document.querySelector('.modal-foot .primary')); assert.deepEqual([posts.at(-1).action, posts.at(-1).take], ['separate', true]);

  // Notes that cannot be read (3.3): the folder is not called empty, and both windows say what stays behind.
  answer = { ...answer, hint: 'new', project: { ...HERE, unread: 1 }, projects: [X] }; sealed = 1; similar = []; cwd = 'C:\\c2'; await line.refresh(); await press(buttons()[0]); await press([...document.querySelectorAll('.wp-fav-main')].at(-1)); assert.equal(posts.at(-1).action, 'preview', 'not simply joined'); assert.match([...document.querySelectorAll('.modal')].at(-1).textContent, /还有 1 条是加密的/);
  await press([...document.querySelectorAll('.modal-foot .primary')].at(-1)); assert.equal(posts.at(-1).action, 'merge');
  answer = { ...answer, hint: 'auto', project: { ...X, folders: [{}, {}] }, noted: 0, tied: 0, sealed: 2 }; cwd = 'C:\\c3'; await line.refresh(); await press(buttons()[0]); assert.match([...document.querySelectorAll('.modal')].at(-1).textContent, /还有 2 条是加密的/); await press([...document.querySelectorAll('.modal-foot .primary')].at(-1)); assert.deepEqual([posts.at(-1).action, posts.at(-1).take], ['separate', true]);
  answer = { ...answer, sealed: 0 };

  answer = { ...answer, hint: 'replaced' }; cwd = 'C:\\d'; await line.refresh(); const before = posts.length; line.sent(); await settle(); assert.deepEqual([posts.length, host.classList.contains('hidden')], [before, false], 'this question stays until it is answered'); await press(buttons()[1]); assert.equal(posts.at(-1).action, 'fresh');

  answer = { ...answer, hint: 'new' }; state.currentSession = { id: 's2', messages: [{ role: 'user' }] }; await line.refresh(); assert.equal(host.classList.contains('hidden'), true, 'an old conversation is not new here'); cwd = 'C:\\e'; await line.refresh(); assert.equal(host.classList.contains('hidden'), false, 'one that was just moved is');
});
