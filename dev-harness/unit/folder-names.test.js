'use strict';
// Two folders with the same last name are told apart wherever folders stand side by side in the new look (public/js/folder-names.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage({ api: () => ({ ok: true }) }), { document } = page;
const A = 'E:\\客户甲\\报价', B = 'E:\\客户乙\\报价', C = 'E:\\合同归档';

test('a folder has its last name, and where another one has the same also the folder it is in', async () => {
  const { folderName } = await page.load('folder-names.js');
  assert.deepEqual([A, B, C].map(path => folderName(path, [A, B, C])), ['客户甲\\报价', '客户乙\\报价', '合同归档']);
  assert.equal(folderName(A, [A, 'e:/客户甲/报价/', C]), '报价', 'the same folder written in another way is no second one');
  assert.equal(folderName('E:\\x\\a\\报价', ['E:\\y\\a\\报价']), 'x\\a\\报价');
  assert.equal(folderName('/home/a/Work', ['/home/b/work']), 'a/Work', 'capital letters do not tell folders apart for the eye');
  assert.equal(folderName('C:\\', []), 'C:'); assert.equal(folderName(C), '合同归档');
});

test('the menu of folders and the page of files call them so in the new look; the old look keeps the last name', async () => {
  page.fromIndex();
  const { state } = await page.load('state.js');
  Object.assign(state, { config: { workspaces: [C, A].map(path => ({ path })), recentWorkspaces: [B], defaultWorkspace: C }, status: {}, currentSession: { id: 's', cwd: A } });
  let menu;
  const domain = (await page.load('workspace-preferences.js')).createWorkspacePreferencesDomain({ popover: (_, draw) => { menu = draw(() => {}); } });
  const names = () => { domain.pickWorkspace(); return [...menu.querySelectorAll('.wp-fav-name')].map(node => node.textContent); };
  const chips = () => { domain.renderWorkspaceFavChips(); return [...document.getElementById('workspaceFavChips').children].map(node => node.textContent); };
  assert.deepEqual([names(), chips()], [['合同归档', '报价', '报价'], ['合同归档', '报价']]);
  document.documentElement.setAttribute('data-look', 'next');
  assert.deepEqual([names(), chips()], [['合同归档', '客户甲\\报价', '客户乙\\报价'], ['合同归档', '客户甲\\报价']]);
});

test('the last threads on the start page say which of the two folders they are in', async () => {
  const { freshPage } = await page.load('look-fresh.js'), at = new Date().toISOString();
  const row = (id, cwd) => ({ id, title: id, cwd, updatedAt: at, recentUserRequest: { text: 'x' } });
  const node = freshPage({ state: { sessions: [row('a', A), row('b', B), row('c', C)], config: { recentWorkspaces: [A, B] } }, open() {}, choose() {} });
  assert.deepEqual([...node.querySelectorAll('.look-fresh-place')].map(one => one.textContent).sort(), ['合同归档', '客户乙\\报价', '客户甲\\报价'].sort());
  assert.deepEqual([...node.querySelectorAll('.look-fresh-folder')].map(one => one.textContent).slice(0, 2), ['客户甲\\报价', '客户乙\\报价']);
});
