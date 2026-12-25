'use strict';
// Which folder a question is about (memory-folder-line.js, and the windows of the library in skills-memory.js): it is fixed when the
// question is asked or the window is opened, not when a button is pressed. Another thread can be open by then.
const { test, before } = require('node:test'), assert = require('node:assert/strict'), { openPage } = require('../lib/page-dom');

const X = { key: 'x'.repeat(16), label: 'Ziel', name: 'Ziel', count: 3, folders: [{ path: 'C:\\ziel' }] };
const about = name => ({ key: name[0].repeat(16), label: name, name, count: 2, folders: [{ path: 'C:\\' + name }] });
const note = id => ({ id, name: id, description: 'd ' + id });
const posts = [], gets = [];
let page, createMemoryFolderLine, state, hint = 'merge', projectCount = 2, slow = null;
const settle = async () => { for (let n = 0; n < 8; n++) await new Promise(go => setImmediate(go)); };
const press = async node => { node.click(); await settle(); };
const nameOf = url => new URL(url, 'http://x').searchParams.get('cwd').slice(3);
before(async () => {
  page = openPage({ api: async (url, options) => {
    if (url.startsWith('/api/memory/folder') && !options?.body) {
      gets.push(nameOf(url));
      if (slow) await slow.gate;
      const project = { ...about(nameOf(url)), count: projectCount };
      return { ok: true, hint, project: { ...project, folders: hint === 'auto' ? [{}, {}] : project.folders }, candidate: X, projects: [X], late: 0, noted: 0, tied: 0 };
    }
    posts.push(options.body);
    if (slow) await slow.gate;
    return options.body.action === 'preview' ? { ok: true, count: 2, similar: [] } : { ok: true, moved: 2, left: 0 };
  } });
  await (await page.load('i18n.js')).setLocale('zh-CN');
  ({ createMemoryFolderLine } = await page.load('memory-folder-line.js')); ({ state } = await page.load('state.js'));
});
function hold() { let release; const gate = new Promise(go => { release = go; }); slow = { gate }; return async () => { slow = null; release(); await settle(); }; }
async function open(kind = 'merge') {
  const { document } = page;
  document.body.replaceChildren(); posts.length = 0; gets.length = 0; hint = kind; projectCount = 2; slow = null;
  const host = page.add('div', 'memoryFolderLine', 'hidden'), lasting = page.add('div', 'memoryFolderPanel', 'hidden'); page.add('div', 'toastTray');
  let cwd = 'C:\\Afold'; state.currentSession = { id: 'sA', messages: [] };
  const line = createMemoryFolderLine({ host, lasting, currentWorkspace: () => cwd });
  await line.refresh();
  // Another thread is open. told: the page has already redrawn its line for it.
  const away = async (told = true) => { slow = null; cwd = 'C:\\Bfold'; state.currentSession = { id: 'sB', messages: [] }; if (told) { await line.refresh(); await settle(); } };
  return { line, host, lasting, away, buttons: () => host.querySelectorAll('button'), modal: () => document.querySelector('.modal'), primary: () => document.querySelector('.modal-foot .primary') };
}
const sent = () => posts.filter(row => row.action !== 'preview' && row.action !== 'dismiss');

test('a preview that comes late does not open its question over another thread', async () => {
  const at = await open(), release = hold();
  await press(at.buttons()[0]); await at.away(); await release();
  assert.equal(at.modal(), null); assert.deepEqual(posts.map(row => [row.action, row.cwd]), [['preview', 'C:\\Afold']]);
});
for (const told of [true, false]) {
  test('"put together" answered after the thread changed moves nothing' + (told ? '' : ' (also before the page has redrawn)'), async () => {
    const at = await open(); await press(at.buttons()[0]); const go = at.primary(); assert.ok(go);
    await at.away(told); await press(go);
    assert.deepEqual(sent(), []); assert.equal(at.modal(), null, 'the question is gone');
  });
  test('"separate" answered after the thread changed separates nothing' + (told ? '' : ' (also before the page has redrawn)'), async () => {
    const at = await open('auto'); await press(at.buttons()[0]); const go = at.primary(); assert.ok(go);
    await at.away(told); await press(go);
    assert.deepEqual(sent(), []); assert.equal(at.modal(), null);
  });
  test('a project chosen for one thread is not used by another' + (told ? '' : ' (also before the page has redrawn)'), async () => {
    const at = await open('new'); projectCount = 0; await at.line.refresh({ again: true });
    await press(at.buttons()[0]); const row = page.document.querySelector('.wp-fav-main'); assert.ok(row);
    await at.away(told); await press(row);
    assert.deepEqual(posts.filter(sending => sending.action !== 'dismiss'), []);
  });
}
test('"separate" that is still being asked when the thread changes is not opened', async () => {
  const at = await open('auto'), release = hold();
  await press(at.buttons()[0]); await at.away(); await release();
  assert.equal(at.modal(), null);
});
test('a late answer to "join" says nothing above another thread', async () => {
  const at = await open('new'); projectCount = 0; await at.line.refresh({ again: true });
  await press(at.buttons()[0]); const release = hold(); await press(page.document.querySelector('.wp-fav-main'));
  hint = ''; await at.away(false); state.currentSession.messages = []; const away = at.line.refresh(); await release(); await away; await settle();
  assert.equal(at.host.classList.contains('hidden'), true, at.host.textContent);
});
test('with the same thread still open the answer goes to the folder of the question', async () => {
  const at = await open(); await press(at.buttons()[0]); await press(at.primary());
  assert.deepEqual(sent().map(({ action, cwd, sessionId }) => [action, cwd, sessionId]), [['merge', 'C:\\Afold', 'sA']]);
});
