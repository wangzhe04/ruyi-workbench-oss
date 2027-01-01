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

// The windows of the library. One domain and one page for all of them; what the page asks the server is written down.
async function library() {
  const sent = [], { document } = page;
  document.body.replaceChildren();
  for (const id of ['memoryList', 'memoryFolderPanel', 'memoryOtherList', 'memoryToolboxList', 'memorySummary', 'memoryCount', 'toastTray']) page.add('div', id);
  let cwd = 'C:\\Afold'; state.currentSession = { id: 'sA', messages: [] };
  const lists = { 'C:\\Afold': { projectKey: 'a'.repeat(16) }, 'C:\\Bfold': { projectKey: 'b'.repeat(16) } };
  const real = page.api;
  page.api = async (url, options) => {
    if (options?.body) { sent.push({ url, ...options.body }); if (url === '/api/memory/draft') { await gate; return { ok: true, draft: { name: 'N', description: 'D', body: 'Text', sourceSessionId: 'sA' } }; } return { ok: true }; }
    if (url.startsWith('/api/memory/folder?')) return { project: { ...about(cwd.slice(3)), key: lists[cwd].projectKey }, projects: [{ ...X, key: 'o'.repeat(16), label: 'alt' }] };
    if (url.startsWith('/api/memory?')) return { ok: true, memories: [], projectKey: lists[cwd].projectKey, otherProjects: [{ projectKey: 'o'.repeat(16), label: 'old name', count: 2, items: [{ id: 'eins', name: 'eins', createdAt: '2026-01-01T00:00:00.000Z' }, { id: 'zwei', name: 'zwei' }] }] };
    return { ok: true };
  };
  let gate = Promise.resolve(), release = () => {};
  const { createSkillsMemoryDomain } = await page.load('skills-memory.js'), { buildModal } = await page.load('modal.js');
  const line = createMemoryFolderLine({ lasting: document.getElementById('memoryFolderPanel'), currentWorkspace: () => cwd });
  const domain = createSkillsMemoryDomain({ folderPanel: line.panel, currentWorkspace: () => cwd, buildModal: (title, body, foot, onCancel, more) => buildModal({ title, body, foot, onCancel, ...more }) });
  await domain.refreshMemoryViews(); await settle();
  const away = () => { cwd = 'C:\\Bfold'; state.currentSession = { id: 'sB', messages: [] }; };
  const byText = async (selector, key) => { const { t } = await page.load('i18n.js'); return [...document.querySelectorAll(selector)].find(node => node.textContent === t(key)); };
  const fill = () => { const fields = [...document.querySelectorAll('.modal .pb-field-input')]; fields[0].value = 'Name'; fields.at(-1).value = 'In Afold'; };
  return { domain, sent, away, byText, fill, restore: () => { page.api = real; }, hold: () => { gate = new Promise(go => { release = go; }); return async () => { release(); await settle(); }; }, saved: () => sent.filter(row => row.url === '/api/memory') };
}

test('a new note is saved into the project of the folder the window was opened for', async () => {
  const at = await library();
  try {
    await press(await at.byText('#memoryList button', 'memory.createNew')); at.away(); at.fill();
    await press(await at.byText('.modal button', 'common.save'));
    assert.deepEqual(at.saved().map(row => [row.cwd, row.sessionId, row.projectKey]), [['C:\\Afold', 'sA', 'a'.repeat(16)]]);
  } finally { at.restore(); }
});
test('a note drafted from a thread is saved with that thread and its folder', async () => {
  const at = await library();
  try {
    const release = at.hold(), drafting = at.domain.saveAsMemory(null); at.away(); await release(); await drafting; await settle();
    await press(await at.byText('.modal button', 'common.save'));
    assert.deepEqual(at.saved().map(row => [row.cwd, row.sessionId]), [['C:\\Afold', 'sA']]);
  } finally { at.restore(); }
});
test('notes taken over from an earlier project all come to the folder they were asked for', async () => {
  const at = await library(), real = page.api;
  globalThis.confirm = () => true;
  page.api = async (url, options) => { const answer = await real(url, options); if (url === '/api/memory/migrate') at.away(); return answer; };
  try {
    const others = page.document.querySelector('#memoryOtherList details');
    assert.ok(others && !others.open && others.textContent.includes('alt'));
    assert.equal(await at.byText('#memoryList button', 'memory.migrateToCurrent'), undefined);
    others.open = true;
    await press(await at.byText('#memoryOtherList button', 'memory.migrateToCurrent'));
    assert.deepEqual(at.sent.filter(row => row.url === '/api/memory/migrate').map(row => [row.id, row.cwd, row.sessionId, row.projectKey]), [['eins', 'C:\\Afold', 'sA', 'a'.repeat(16)], ['zwei', 'C:\\Afold', 'sA', 'a'.repeat(16)]]); assert.deepEqual(at.sent.filter(row => row.url === '/api/memory/migrate').map(row => row.shown), [{ createdAt: '2026-01-01T00:00:00.000Z', name: 'eins' }, { createdAt: '', name: 'zwei' }], 'each as the list had it');
  } finally { page.api = real; at.restore(); }
});
test('taking notes over stops at the first one when the folder uses another project than the question said', async () => {
  const at = await library(), real = page.api; let asked = '';
  globalThis.confirm = text => { asked = text; return true; };
  page.api = async (url, options) => { if (url !== '/api/memory/migrate') return real(url, options); at.sent.push({ url, ...options.body }); throw new Error(JSON.stringify({ ok: false, error: { code: 'memory.folder_moved', message: 'moved' } })); };
  try {
    await press(await at.byText('#memoryOtherList button', 'memory.migrateToCurrent'));
    assert.match(asked, /alt.*Afold/s, 'both projects are named'); assert.equal(at.sent.filter(row => row.url === '/api/memory/migrate').length, 1);
  } finally { page.api = real; at.restore(); }
});
test('memory cannot be switched off for the thread, and the list was drawn anew meanwhile: the keyboard is on the button that stands there now', async () => {
  const at = await library(), { document } = page; globalThis.confirm = () => true; const button = () => document.querySelector('#memoryList .memory-policy'), real = page.api; let fail = null;
  page.api = async (url, options) => { if (!/memory-pins|session\/memories/.test(url)) return real(url, options); await new Promise((_, no) => { fail = () => no(new Error('no line')); }); };
  try { const first = button(); first.focus(); first.click(); await settle(); assert.ok(fail, 'it was asked'); await at.domain.refreshMemoryViews(); await settle(); assert.notEqual(button(), first); document.activeElement?.blur?.(); fail(); await settle(); assert.equal(document.activeElement, button()); } finally { page.api = real; at.restore(); }
});
test('an answer that arrives while a word is being put together in the search of the thread window does not take the word away', async () => {
  const { createThreadMemory } = await page.load('thread-memory.js'), { document } = page, real = page.api; document.body.replaceChildren(); const host = page.add('section', 'threadMemoryHost'), row = id => ({ id, scope: 'project', by: 'person', state: 'given', title: id, text: '' }); state.currentSession = { id: 'sA', messages: [] }; let rev = 1, gate = null;
  page.api = async url => { if (!/memory-(?:view|pins)/.test(url)) return {}; const answer = { ok: true, sessionId: 'sA', mode: 'auto', count: rev, rows: Array.from({ length: rev }, (_, i) => row('n' + i)), excluded: [], choices: [row('choice')], projectKey: 'a'.repeat(16), fields: { memoryRevision: String(rev) } }; if (gate) await gate; return answer; };
  try { const window_ = createThreadMemory({ host }); await window_.refresh(); await settle(); await press(host.querySelector('.thread-memory-plus')); const search = host.querySelector('input'); assert.ok(search);
    const rows = () => [...host.querySelectorAll('.thread-memory-list [data-key]')].length, half = async (work, fails) => { let go; gate = new Promise((done, no) => { go = () => fails ? no(new Error('no line')) : done(); }); const waits = work(); const field = host.querySelector('input'); field.focus(); page.fire(field, 'compositionstart'); field.value = 'ni'; go(); gate = null; await waits; await settle(); assert.equal(host.querySelector('input'), field, 'still the same field'); page.fire(field, 'compositionend'); await settle(); return rows(); };
    rev = 2; assert.equal(await half(() => window_.refresh()), 2, 'what came meanwhile is shown then'); rev = 3; assert.equal(await half(() => window_.refresh(), true), 2); rev = 3; gate = null; assert.equal(await half(async () => { page.fire(host.querySelector('.thread-memory-choices button'), 'click'); }), 3, 'the answer to a press as well');
  } finally { page.api = real; }
});
test('the newest answer about a thread stays, also when it came while an older one was on its way and the question after that fails', async () => {
  const { createThreadMemory, showThreadMemory } = await page.load('thread-memory.js'), { document } = page, real = page.api; document.body.replaceChildren(); const host = page.add('section', 'threadMemoryHost'), chip = page.add('button', 'threadMemoryChip'), value = document.createElement('span'); value.className = 'steward-chip-value'; chip.append(value); state.currentSession = { id: 'sN', messages: [] };
  const answer = (at, left) => ({ ok: true, sessionId: 'sN', mode: 'auto', count: left.length, rows: left.map(id => ({ id, scope: 'project', by: 'person', state: 'given', title: id, text: '' })), excluded: [], projectKey: 'a'.repeat(16), fields: { memoryRevision: 'r' + at, memoryAsOf: at, memorySwitches: {} } }); let go, gate = new Promise(done => { go = done; }), broken = false;
  page.api = async url => { if (/memory-pins/.test(url)) { await gate; return answer(2, ['n1', 'n2']); } if (!/memory-view/.test(url)) return {}; if (broken) throw new Error('no line'); return answer(1, ['n0', 'n1', 'n2']); };
  try { const window_ = createThreadMemory({ chip, host }); await window_.refresh(); await settle(); const keys = () => [...host.querySelectorAll('.thread-memory-list [data-key]')].map(node => node.dataset.key.split(':').at(-1)); assert.deepEqual(keys(), ['n0', 'n1', 'n2']); await press(host.querySelector('.thread-memory-list [data-key] button')); broken = true;
    showThreadMemory(answer(3, ['n2'])); await settle(); go(); await settle(); assert.deepEqual(keys(), ['n2']); assert.match(value.textContent, /1/);
  } finally { page.api = real; }
});
test('a note of all projects is moved into the project of the folder its window was opened for', async () => {
  const at = await library(), real = page.api; let project = 'a'.repeat(16); const note = { id: 'n', scope: 'global', name: 'N', description: 'd', type: 'lesson' };
  page.api = async (url, options) => { if (url.startsWith('/api/memory?')) return { ok: true, memories: [note], projectKey: project, otherProjects: [] }; if (url.startsWith('/api/memory/item?')) return { ok: true, memory: { ...note, body: 'Text' } }; if (url === '/api/memory' && options?.body?.memory.name === 'Again') { at.sent.push({ url, ...options.body }); if (options.body.projectKey !== project) throw new Error(JSON.stringify({ ok: false, error: { code: 'memory.folder_moved', message: 'moved' } })); return { ok: true }; } if (url.startsWith('/api/memory/folder?')) return { ok: true, project: { ...X, key: project }, projects: [] }; return real(url, options); };
  try { await at.domain.refreshMemoryViews(); await settle(); const save = async scope => { await press(await at.byText('#memoryToolboxList button, #memoryList button', 'common.edit')); project = 'z'.repeat(16); await at.domain.refreshMemoryViews(); await settle(); const choice = [...page.document.querySelectorAll('.modal select')].find(node => [...node.options].some(one => one.value === 'global')); choice.value = scope; choice.onchange?.(); await press(await at.byText('.modal button', 'common.save')); project = 'a'.repeat(16); await at.domain.refreshMemoryViews(); await settle(); };
    await save('project'); await save('global'); assert.deepEqual(at.saved().map(row => [row.memory.scope, row.moveFromScope, row.projectKey]), [['project', 'global', 'a'.repeat(16)], ['global', undefined, undefined]]);
    // Refused: the window stays and says which project the folder uses by now, the next press goes there.
    note.name = 'Again'; at.sent.length = 0; await at.domain.refreshMemoryViews(); await settle(); await press(await at.byText('#memoryToolboxList button, #memoryList button', 'common.edit')); project = 'z'.repeat(16); [...page.document.querySelectorAll('.modal select')].find(node => [...node.options].some(one => one.value === 'global')).value = 'project';
    await press(await at.byText('.modal button', 'common.save')); assert.ok(page.document.querySelector('.modal')); assert.match(page.document.getElementById('toastTray').textContent, /Ziel/); await press(await at.byText('.modal button', 'common.save')); assert.deepEqual(at.saved().map(row => row.projectKey), ['a'.repeat(16), 'z'.repeat(16)]); assert.equal(page.document.querySelector('.modal'), null);
  } finally { page.api = real; at.restore(); }
});
test('the two lists agree when a slower read returns after a refresh', async () => {
  const at = await library(), real = page.api;
  let done;
  const wait = new Promise(resolve => { done = resolve; });
  try {
    page.api = async url => url.startsWith('/api/memory?') ? wait : real(url);
    const first = at.domain.refreshMemoryViews(); await settle();
    page.api = real; await at.domain.refreshMemoryViews();
    done({ projectKey: 'z'.repeat(16), memories: [{ scope: 'project', id: 'old', name: 'Old' }] }); await first;
    assert.ok(!page.document.getElementById('memoryList').textContent.includes('Old'));
    assert.ok(await at.byText('#memoryOtherList button', 'memory.migrateToCurrent'));
  } finally { at.restore(); }
});
test('a new note refused because the folder now uses another project keeps its text and goes there at the next press', async () => {
  const at = await library(), real = page.api, lists = []; let project = 'a'.repeat(16);
  page.api = async (url, options) => {
    if (url === '/api/memory' && options?.body) { at.sent.push({ url, ...options.body }); if (options.body.projectKey !== project) throw new Error(JSON.stringify({ ok: false, error: { code: 'memory.folder_moved', message: 'moved' } })); return { ok: true }; }
    if (url.startsWith('/api/memory/folder?')) return { ok: true, project: { ...X, key: project }, projects: [] };
    if (url.startsWith('/api/memory?')) { lists.push(project); return { ok: true, memories: [], projectKey: project, otherProjects: [] }; }
    return real(url, options);
  };
  try {
    await press(await at.byText('#memoryList button', 'memory.createNew')); at.fill(); project = 'z'.repeat(16); const before = lists.length;
    await press(await at.byText('.modal button', 'common.save'));
    assert.ok(page.document.querySelector('.modal'), 'the window stays'); assert.equal([...page.document.querySelectorAll('.modal .pb-field-input')].at(-1).value, 'In Afold');
    assert.match(page.document.getElementById('toastTray').textContent, /Ziel/); assert.ok(lists.length > before, 'the list behind the window is read again');
    await press(await at.byText('.modal button', 'common.save'));
    assert.deepEqual(at.saved().map(row => row.projectKey), ['a'.repeat(16), 'z'.repeat(16)]); assert.equal(page.document.querySelector('.modal'), null);
  } finally { page.api = real; at.restore(); }
});
test('an edit or a delete refused for the same reason reads the list again', async () => {
  const at = await library(), real = page.api; let lists = 0;
  const note = { id: 'n', scope: 'project', name: 'N', description: 'd', type: 'lesson' };
  page.api = async (url, options) => {
    if (options?.body && url.startsWith('/api/memory')) throw new Error(JSON.stringify({ ok: false, error: { code: 'memory.folder_moved', message: 'moved' } }));
    if (url.startsWith('/api/memory?')) { lists += 1; return { ok: true, memories: [note], projectKey: 'a'.repeat(16), otherProjects: [] }; }
    if (url.startsWith('/api/memory/item?')) return { ok: true, memory: { ...note, body: 'Text' } };
    return real(url, options);
  };
  globalThis.confirm = () => true;
  try {
    await at.domain.refreshMemoryViews(); await settle();
    for (const key of ['common.delete', 'common.edit']) {
      let before = lists; await press(await at.byText('#memoryToolboxList button, #memoryList button', key));
      if (key === 'common.edit') { before = lists; await press(await at.byText('.modal button', 'common.save')); }
      assert.ok(lists > before, key);
    }
  } finally { page.api = real; at.restore(); }
});
