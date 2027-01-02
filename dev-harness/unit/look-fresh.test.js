'use strict';
// 4.0: the page of a new task in the new look (public/js/look-fresh.js): what one did last, the folders one works in, and one word for the ready-made tasks.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const { sessionMeta } = require('../lib/server-internals').loadServerInternals(['sessionMeta']);
const page = openPage({ api: () => ({ ok: true }) }), doc = page.document;
beforeEach(() => doc.body.replaceChildren());
const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
const row = (id, minutes, more = {}) => ({ id, title: 'T ' + id, cwd: 'C:\\work\\' + id, updatedAt: ago(minutes), recentUserRequest: { text: 'do it' }, ...more });

test('what one did last: the own threads alone, the latest first, never the one that is open', async () => {
  // GET /api/sessions says nothing of who opened a thread; the rows of the list on the left do.
  const { ownLast, noteOpeners } = await page.load('look-fresh.js'), rows = [row('old', 90), row('here', 0), row('new', 1), row('his', 2), row('clock', 3), row('empty', 4, { recentUserRequest: null }), row('mid', 6)];
  noteOpeners([{ sessionId: 'his', origin: 'steward' }, { sessionId: 'clock', origin: 'schedule' }, { sessionId: 'new', origin: 'user' }]);
  assert.deepEqual(ownLast(rows, 'here').map(one => one.id), ['new', 'mid', 'old']); assert.deepEqual(ownLast(undefined), []);
  assert.equal(ownLast(Array.from({ length: 30 }, (_, at) => row('r' + at, at)), '').length, 10);
  assert.equal('origin' in sessionMeta({ id: 'a', origin: 'steward', messages: [] }), false);
});

test('the folders: each one once however it is written, at most four, and the one of this thread is always among them', async () => {
  const { lastFolders } = await page.load('look-fresh.js'), config = { recentWorkspaces: ['C:\\A', 'C:\\B', 'c:\\a\\'], workspaces: [{ path: 'C:\\C' }, { path: 'C:\\B' }] };
  assert.deepEqual(lastFolders(config, []), ['C:\\A', 'C:\\B', 'C:\\C']); assert.deepEqual(lastFolders(config, [row('x', 1), row('y', 2)]), ['C:\\A', 'C:\\B', 'C:\\C', 'C:\\work\\x']);
  assert.deepEqual(lastFolders(config, [row('x', 1)], 'D:\\else'), ['D:\\else', 'C:\\A', 'C:\\B', 'C:\\C']); assert.deepEqual(lastFolders(config, [], 'C:\\b'), ['C:\\A', 'C:\\B', 'C:\\C']); assert.deepEqual(lastFolders(null, null), []);
});

test('three of them and the rest behind one word; a press opens the thread; a folder counts as chosen when it is', async () => {
  const { freshPage } = await page.load('look-fresh.js'), did = []; let answer = { ok: true };
  const make = () => freshPage({ state: { playbooks: [1], sessions: [1, 2, 3, 4, 5].map(at => row('r' + at, at)), config: { recentWorkspaces: ['C:\\A', 'C:\\B'] }, currentSession: { id: 'now', cwd: 'C:\\A' } }, open: id => did.push('open ' + id), choose: async path => { did.push('folder ' + path); return answer; }, ready: () => did.push('tasks') });
  const node = make(); doc.body.append(node); const shown = () => [...node.querySelectorAll('.look-fresh-row')].filter(one => !one.hidden).map(one => one.dataset.id).join(' '), chosen = () => [...node.querySelectorAll('[aria-pressed="true"]')].map(one => one.dataset.path).join();
  assert.equal(shown(), 'r1 r2 r3'); assert.match(node.querySelector('.look-fresh-row').getAttribute('aria-label'), /^T r1 · r1 · \S+/); node.querySelector('.look-fresh-row').click();
  const [more, tasks] = node.querySelectorAll('.look-fresh-foot button'); assert.equal(more.getAttribute('aria-expanded'), 'false'); more.click(); assert.equal(shown(), 'r1 r2 r3 r4 r5'); assert.equal(make().querySelectorAll('.look-fresh-row')[4].hidden, false, 'drawn anew it stays open'); more.click(); assert.equal(shown(), 'r1 r2 r3'); tasks.click();
  const [, second] = node.querySelectorAll('.look-fresh-folder'); assert.equal(chosen(), 'C:\\A'); answer = { ok: false }; await second.onclick(); assert.equal(chosen(), 'C:\\A', 'refused'); answer = { ok: true }; await second.onclick(); assert.equal(chosen(), 'C:\\B'); await second.onclick();
  assert.deepEqual(did, ['open r1', 'tasks', 'folder C:\\B', 'folder C:\\B']);
});

test('a folder whose name another thread has as well says what it lies in, also when that thread is not among the last ones', async () => {
  const { freshPage } = await page.load('look-fresh.js'), many = Array.from({ length: 11 }, (_, at) => row('r' + at, at + 1)), at = cwd => ({ cwd });
  const node = freshPage({ state: { sessions: [row('one', 0, at('C:\\north\\offer')), ...many, row('far', 900, at('C:\\south\\offer'))], config: {} }, open() {}, choose() {} });
  assert.equal(node.querySelector('.look-fresh-place span').textContent, 'north\\offer'); assert.equal(node.querySelector('[data-id="far"]'), null);
});

test('behind the last folders stands the way to any other one; it is no folder itself', async () => {
  const { freshPage } = await page.load('look-fresh.js'), asked = [], state = { sessions: [], config: { recentWorkspaces: ['C:\\A', 'C:\\B'] }, currentSession: { id: 'now', cwd: 'C:\\A' } };
  const node = freshPage({ state, open() {}, choose: async () => ({ ok: true }), other: button => asked.push(button) }), last = node.querySelector('.look-fresh-folders').lastChild;
  assert.equal(last.dataset.act, 'other'); assert.equal(last.getAttribute('aria-pressed'), null); last.click(); assert.deepEqual(asked, [last]);
  await node.querySelectorAll('.look-fresh-folder')[1].onclick(); assert.equal(last.getAttribute('aria-pressed'), null);
});

test('another folder is chosen in a menu and the page is drawn anew: the keyboard is back on the button, unless it went elsewhere', async () => {
  const { freshPage } = await page.load('look-fresh.js'), state = { sessions: [], config: { recentWorkspaces: ['C:\\A', 'C:\\B'] }, currentSession: { id: 'now', cwd: 'C:\\A' } };
  const box = doc.createElement('div'), field = doc.createElement('input'), make = () => freshPage({ state, open() {}, choose() {}, other() {} }), other = () => box.querySelector('[data-act="other"]'); doc.body.append(box, field); box.append(make());
  other().focus(); box.replaceChildren(make()); await new Promise(done => setImmediate(done)); assert.equal(doc.activeElement, other());
  const redraw = async () => { box.replaceChildren(make()); await new Promise(done => setImmediate(done)); };
  field.focus(); await redraw(); assert.equal(doc.activeElement, field);
  other().click(); field.focus(); field.blur(); await redraw(); assert.equal(doc.activeElement, other(), 'the menu had the keyboard, and the button it came from is gone'); other().blur(); await redraw(); assert.equal(doc.activeElement, doc.body, 'once');
  other().click(); other().focus(); other().blur(); await redraw(); assert.equal(doc.activeElement, doc.body, 'the menu was closed and gave it back: it is not fetched again later');
  box.remove(); field.remove();
});

test('nothing done yet: the question alone', async () => {
  const { freshPage } = await page.load('look-fresh.js'), node = freshPage({ state: { sessions: [], config: { defaultWorkspace: 'C:\\A' } }, open() {}, choose() {} });
  assert.equal(node.children.length, 1); assert.equal(node.firstChild.tagName, 'H2');
});

test('drawn again when something changes: what had the keyboard keeps it, and nothing is touched without a change', async () => {
  const { freshPage, redrawFresh, noteOpeners } = await page.load('look-fresh.js'), state = { sessions: [row('one', 5, { cwd: 'C:\\c' }), row('two', 6)], config: { recentWorkspaces: ['C:\\a\\docs', 'C:\\b\\docs', 'C:\\c'] }, currentSession: { id: 'now', cwd: 'C:\\c' } };
  assert.equal(redrawFresh(), false, 'no such page');
  doc.body.append(freshPage({ state, open() {}, choose: async () => ({ ok: true }) })); const held = () => doc.querySelector('.look-fresh'), ids = () => held().querySelectorAll('.look-fresh-row').map(one => one.dataset.id).join(' '), was = held();
  assert.deepEqual(held().querySelectorAll('.look-fresh-folder').map(one => one.textContent), ['a\\docs', 'b\\docs', 'c', 'two'], 'two of one name');
  assert.equal(redrawFresh(), true); assert.equal(held(), was);
  state.config.recentWorkspaces = ['C:\\x\\a\\docs\\', 'D:\\y\\a\\docs', 'C:\\c']; redrawFresh(); assert.deepEqual(held().querySelectorAll('.look-fresh-folder').map(one => one.textContent).slice(0, 2), ['x\\a\\docs', 'y\\a\\docs'], 'as far up as it takes');
  held().querySelectorAll('.look-fresh-row')[1].focus(); state.sessions = [row('run', 0, { title: 'New session' }), ...state.sessions]; redrawFresh();
  assert.equal(ids(), 'run one two'); assert.equal(doc.activeElement?.dataset.id, 'two'); assert.equal(held().querySelector('.look-fresh-name').textContent, 'do it', 'no name yet: the words');
  noteOpeners([{ sessionId: 'one', origin: 'steward' }]); assert.equal(ids(), 'run two'); noteOpeners([{ sessionId: 'one', origin: 'user' }]);
});

test('a folder pressed twice is chosen once, and the keyboard stays on it when the thread is drawn anew', async () => {
  const { freshPage } = await page.load('look-fresh.js'), state = { sessions: [], config: { recentWorkspaces: ['C:\\a', 'C:\\b'] }, currentSession: { id: 'now', cwd: 'C:\\a' } }; let times = 0, go;
  const own = { state, open() {}, choose: () => { times += 1; return new Promise(done => { go = done; }); } }, node = freshPage(own); doc.body.append(node);
  const second = node.querySelectorAll('.look-fresh-folder')[1]; second.focus(); const did = second.onclick(); void second.onclick(); assert.equal(times, 1);
  state.currentSession.cwd = 'C:\\b'; doc.body.replaceChildren(freshPage(own)); go({ ok: true }); await did;
  const now = doc.querySelectorAll('.look-fresh-folder')[1]; assert.equal(now.getAttribute('aria-pressed'), 'true'); assert.equal(doc.activeElement, now);
});
