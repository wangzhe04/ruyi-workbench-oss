'use strict';
// The list of threads on the left, driven the way a person does, with the real modules of the page (lib/page-dom.js):
// cleaning up history, searching, "+ Thread", the menu of a row, and what a click shows in a window of middle or small width.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { installPage } = require('../lib/page-dom');

const page = installPage({ lang: 'en-US' });
const { document } = page;
const old = days => new Date(Date.now() - days * 86400000).toISOString();
const row = (id, over = {}) => ({ sessionId: id, missionId: id, missionTitle: over.title || id, title: over.title || id, displayTitle: over.title || id, origin: 'user', turnSeq: 2, runCount: 0,
  activeTurn: false, queued: false, lastTurn: { ok: true }, updatedAt: new Date().toISOString(), aggregateState: 'done', threadCount: 1, acceptance: { done: 0, total: 0 }, pending: {}, ...over });
const asking = { aggregateState: 'needs_you', pending: { permissions: 1 }, asksYou: { kind: 'permission', toolName: 'file_write', target: 'letter.docx', text: '等你放行:写入文件「letter.docx」' } };
const session = (id, over = {}) => ({ id, title: over.title || id, cwd: 'C:/work', pinned: false, updatedAt: old(1), permissionMode: null, ...over });

let server, state, board, drawer, sent, closed;
const rail = selector => document.querySelector('#railList ' + selector);
const rowOf = id => rail(`li[data-session-id="${id}"]`);
const openMenu = id => rowOf(id).querySelector('.steward-board-more').click();
const seen = node => { for (let at = node; at && at !== document.body; at = at.parentNode) if (at.classList.contains('rail-group') && at.classList.contains('is-collapsed')) return false; return true; };
const search = word => { document.getElementById('sessionSearch').value = word; board.renderRail(); };

async function open({ rows = [], sessions = rows.map(item => session(item.sessionId, { title: item.title })), lens = 'classic', width = 1440, current = null } = {}) {
  const { popoverAnchor, closePopover } = await page.load('popover.js'); if (popoverAnchor()) closePopover();
  const { setLocale, t } = await page.load('i18n.js'); await setLocale('en-US');
  await page.load('mission-state.js');
  document.body.replaceChildren(); document.listeners = {}; page.width = width; page.calls.length = 0; localStorage.removeItem('wcw.stewardSideCollapsed');
  page.style = () => ({ display: 'block' }); page.rect = () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 });
  server = { rows, sessions };
  page.api = (url, options) => {
    if (url.startsWith('/api/missions')) return { ok: true, missions: server.rows };
    if (url.startsWith('/api/steward/arbiter')) return { ok: true, running: [], queue: [], maxParallel: 5 };
    if (url === '/api/sessions/bulk-delete') { const kept = new Set([].concat(JSON.parse(options.body).preserveSessionId)); const deleted = server.sessions.filter(item => !kept.has(item.id)).map(item => item.id); return { ok: true, deleted, deletedCount: deleted.length }; }
    if (url === '/api/sessions') return { ok: true, sessions: server.sessions };
    const one = /^\/api\/sessions\/([^/?]+)$/.exec(url), found = one && server.sessions.find(item => item.id === one[1]);
    const method = options.headers?.['x-http-method'] || options.method;
    if (found && method === 'DELETE') server.sessions = server.sessions.filter(item => item !== found);
    if (found && method === 'PATCH') Object.assign(found, JSON.parse(options.body));
    return { ok: true, session: found ? { ...found } : null };
  };
  page.add('div', 'appFrame', 'app-frame');
  for (const [tag, id, cls] of [['ul', 'railList'], ['input', 'sessionSearch'], ['button', 'newSessionBtn'], ['span', 'newSessionBtnLabel'], ['div', 'stewardSide'], ['div', 'stewardFocus'], ['button', 'stewardSideToggleBtn'], ['button', 'appSideToggleBtn'],
    ['button', 'stewardStatusLine'], ['button', 'stewardStatusNeedsYouBtn'], ['strong', 'sessionTitle'], ['span', 'sessionMeta'], ['div', 'resumeBanner', 'hidden'], ['div', 'messages'], ['div', 'toastTray'], ['div', 'lensSeg'], ['div', 'paletteModal', 'hidden'], ['input', 'paletteInput'], ['div', 'paletteList']]) page.add(tag, id, cls || '');
  const lensButton = page.add('button', '', '', document.getElementById('lensSeg')); lensButton.dataset.lens = 'steward'; lensButton.onclick = () => page.lens('steward');
  document.getElementById('appSideToggleBtn').onclick = () => document.getElementById('appFrame').classList.toggle('side-open');
  sent = []; document.addEventListener('steward:new-thread', event => sent.push(event.detail.missionId));
  ({ state } = await page.load('state.js'));
  Object.assign(state, { config: { stewardEnabledV1: true, permissionMode: 'default', providers: [{ id: 'p', label: 'P', model: 'm', models: ['m'] }], activeProvider: 'p' }, sessions: server.sessions, currentSession: current, resumable: null, sessionRemoval: null, status: {} });
  state.displayTitles.clear();
  let mount = 'overlay', shown = '';
  drawer = { setOnClosed: run => { closed = run; }, mountMode: () => mount, setMount: next => { mount = next; }, currentSessionId: () => shown, isOpen: () => Boolean(shown), openThread: id => { shown = id; }, closeDrawer: () => { shown = ''; }, refreshOnce: async () => {} };
  document.documentElement.setAttribute('data-shell-mode', lens);
  const { createStewardBoard } = await page.load('steward-board.js'), { api } = await page.load('net.js');
  board = createStewardBoard({ api, state, t, drawer, searchState: () => server.search || null, isStewardMode: () => document.documentElement.getAttribute('data-shell-mode') === 'steward', openSession: async id => { sent.push('open ' + id); } });
  board.bindStewardBoard();
  await page.wait(30);
}
async function sessions(extra = {}) {
  const { createSessionExperienceDomain } = await page.load('session-experience.js'), modal = await page.load('modal.js');
  const domain = createSessionExperienceDomain({ buildModal: (title, body, foot) => modal.buildModal({ title, body, foot }), ...extra });
  domain.setRailRenderer(() => board.syncRail()); domain.bindRailSessionActions();
  return domain;
}
beforeEach(() => { page.api = () => ({ ok: true }); });

test('cleaning up history keeps the thread in the column, the one of the workbench and those the list calls running', async () => {
  await open({ lens: 'steward', rows: [row('bench'), row('column'), row('crew', { healthRuns: [{ id: 'r', status: 'running', live: true, paused: false, health: { persistenceDegraded: false, idleAborted: false, idleNodeId: '', resourceBlockedNodeId: '', resourceBlockedCount: 0 } }] }), row('waiting', { queued: true }), row('done')], current: session('bench') });
  const domain = await sessions();
  rowOf('column').querySelector('.steward-board-thread-title').click(); await page.wait(10);
  assert.equal(board.focusThreadId(), 'column');
  server.sessions = [...server.sessions, session('opened by the steward')];   // this page has not heard of it yet
  await domain.openBulkCleanupModal();
  const go = document.querySelector('button.danger');
  assert.match(go.textContent, /2/, 'the number says what will go: ' + go.textContent);
  go.click(); await page.wait(30);
  const { body } = page.calls.find(call => call.url === '/api/sessions/bulk-delete');
  assert.deepEqual(new Set(body.preserveSessionId), new Set(['bench', 'column', 'crew', 'waiting']));
  assert.equal(rowOf('done'), null);
  assert.ok(rowOf('column'));
});

test('a search shows one row per thread in groups of its own, and leaves the usual list alone', async () => {
  await open({ rows: [row('today'), row('lease', { title: 'Lease contract', updatedAt: old(4) }), row('letter', { title: 'Lease letter', missionId: 'flat', missionTitle: 'Flat', threadCount: 2, updatedAt: old(5) }), row('photos', { title: 'Photos', missionId: 'flat', missionTitle: 'Flat', threadCount: 2, updatedAt: old(5) })] });
  const heading = key => rail(`[data-group="${key}"] .rail-gh-toggle`);
  assert.equal(seen(rowOf('lease')), false, 'without a search older threads are folded away');
  search('lease');
  assert.equal(rowOf('today'), null);
  assert.equal(rail('[data-group="earlier"]'), null, 'the groups by state give way');
  assert.equal(seen(rowOf('lease')), true); assert.equal(heading('searchWords').getAttribute('aria-expanded'), 'true');
  assert.match(rowOf('letter').textContent, /Task: Flat/, 'a thread of a task with several threads stands alone and names its task');
  assert.equal(rail('li.rail-task'), null);
  heading('searchWords').click();
  assert.equal(seen(rowOf('lease')), false, 'closing by hand still works');
  search('leas');
  assert.equal(seen(rowOf('lease')), true, 'another word starts anew');
  search('');
  assert.equal(seen(rowOf('lease')), false, 'the usual state is back');
  heading('earlier').click();
  assert.equal(seen(rowOf('lease')), true);
  assert.equal(rail('.rail-threads[data-mission-id="flat"]').classList.contains('is-open'), false);
});

test('two groups: the literal hits first, untouched when the related ones arrive, each group with its own line', async () => {
  const ids = ['w1', 'w2', 'n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'half'];
  await open({ rows: ids.map((id, n) => row(id, { title: 'thread ' + id, updatedAt: old(n + 1) })) });
  const hit = (id, match, snippet, extra = {}) => ({ id, match, snippet, ...extra }), group = key => rail(`[data-group="${key}"]`), listed = key => [...group(key).querySelectorAll('li.steward-board-thread')].map(item => item.dataset.sessionId);
  const long = 'x'.repeat(60) + ' green lamp stands here', words = [hit('w2', 'words', long, { reference: { snippetStart: 0, matchStart: 61 } }), hit('w1', 'words', 'a green lamp')], coverage = { complete: true, sessions: 9, indexedSessions: 9, pendingSessions: 0 };
  server.search = { query: 'green lamp', results: words, total: 2, coverage, related: { state: 'asking', results: [] } };
  search('green lamp');
  assert.deepEqual(listed('searchWords'), ['w2', 'w1'], 'in the order of the server'); assert.match(rowOf('w2').textContent, /…x+ green lamp stands here/);
  assert.match(group('searchRelated').textContent, /Searching by meaning/);
  const kept = rowOf('w1'), title = kept.querySelector('.steward-board-thread-title'); title.focus();
  server.search = { ...server.search, some: [hit('half', 'some', 'a green chair')], related: { state: 'ready', count: { prepared: 9, sessions: 9 }, results: ['n1', 'w1', 'n2', 'n3', 'n4', 'n5', 'n6'].map(id => hit(id, 'related', 'near ' + id)) } };
  board.renderRail();
  assert.equal(rowOf('w1'), kept, 'the rows of the first group are the same nodes'); assert.equal(document.activeElement, title);
  assert.deepEqual(listed('searchWords'), ['w2', 'w1']); assert.deepEqual(listed('searchRelated'), ['n1', 'half', 'n2', 'n3', 'n4']);
  assert.match(group('searchRelated').textContent, /It may not contain the answer/); assert.match(rowOf('half').textContent, /Some of the words/); assert.doesNotMatch(rowOf('n1').textContent, /Some of the words/);
  group('searchRelated').querySelector('.rail-search-more').click();
  assert.deepEqual(listed('searchRelated'), ['n1', 'half', 'n2', 'n3', 'n4', 'n5', 'n6']); assert.equal(group('searchRelated').querySelector('.rail-search-more'), null);
  rowOf('n1').querySelector('.steward-board-thread-title').click(); assert.ok(sent.includes('open n1'));
  server.search = { query: 'nothing', results: [], total: 0, coverage: { ...coverage, complete: false, pendingSessions: 3 }, related: { state: 'loading', results: [] } };
  search('nothing'); assert.match(group('searchWords').textContent, /No matches yet\. Threads left to check \(3\)/); assert.match(group('searchRelated').textContent, /model .* is loading/);
  server.search = { ...server.search, coverage }; board.renderRail(); assert.match(group('searchWords').textContent, /No thread contains these words/);
});

test('"+ Thread" in the workbench does something: the empty list opens a thread, a menu hands the task to the steward', async () => {
  await open();
  let made = 0; document.getElementById('newSessionBtn').onclick = () => { made += 1; };
  rail('[data-new-thread]').click();
  assert.equal(made, 1);
  await open({ rows: [row('a', { missionId: 'task' })] });
  openMenu('a'); rowOf('a').querySelector('[data-new-thread]').click(); await page.wait(10);
  assert.equal(document.documentElement.getAttribute('data-shell-mode'), 'steward');
  assert.deepEqual(sent, ['task']);
  await open({ rows: [row('a', { missionId: 'task' })] });
  document.querySelector('#lensSeg [data-lens="steward"]').onclick = null;   // the steward is off: the switch says so itself
  openMenu('a'); rowOf('a').querySelector('[data-new-thread]').click();
  page.lens('steward'); await page.wait(10);
  assert.deepEqual(sent, [], 'nothing is kept for a later switch');
});

test('the menu of a thread knows its pin and its permission although the list holds an older copy', async () => {
  await open({ rows: [row('a')] });
  const { createQuickSwitchChips } = await page.load('steward-chips.js'), { api } = await page.load('net.js'), { t } = await page.load('i18n.js');
  const domain = await sessions(), head = page.add('div', 'head'), chips = createQuickSwitchChips({ api, t, state });
  chips.mount(head); chips.setSession(state.sessions[0]);
  server.sessions[0].updatedAt = new Date().toISOString();
  head.querySelector('[data-chip="permission"]').click(); await page.wait(10);
  head.querySelector('[data-permission-mode="acceptEdits"]').click(); await page.wait(10);
  await domain.refreshSessions();
  const shown = () => rowOf('a').querySelector('.steward-board-chips')?.textContent || '';
  const label = () => rowOf('a').querySelector('[data-session-action="pin"]').textContent;
  const before = shown();
  assert.notEqual(before, '');
  assert.equal(label(), 'Pin');
  rowOf('a').querySelector('[data-session-action="pin"]').click(); await page.wait(10);
  assert.equal(server.sessions[0].pinned, true);
  assert.equal(label(), 'Unpin');
  Object.assign(server.sessions[0], { permissionMode: 'plan', updatedAt: new Date(Date.now() + 5000).toISOString() });   // the steward or another window
  await domain.refreshSessions(); board.renderRail();
  assert.notEqual(shown(), before);
  assert.equal(label(), 'Unpin');
});

test('Rename opens at the row, holds the name shown in the list, and gives the focus back', async () => {
  await open({ rows: [row('a', { title: 'please put the PDFs into folders by month', displayTitle: 'Invoices' })] });
  const { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  const saved = [], navigation = createNavigationControlsDomain({ patchSession: async (id, patch) => { saved.push(patch); } });
  await sessions({ openRenamePopover: navigation.openRenamePopover });
  // As in steward-board.css: a button inside a closed menu has no place on the page, and the three dots only while the row holds the focus.
  const hidden = node => { const row = node.closest('li.steward-board-thread'), open = Boolean(row && row.classList.contains('is-actions-open'));
    return Boolean(node.closest('.steward-board-actions')) ? !open : node.classList.contains('steward-board-more') && !open && !row.contains(document.activeElement); };
  page.style = node => ({ display: hidden(node) ? 'none' : 'block' });
  page.rect = node => (hidden(node) ? { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } : { top: 500, bottom: 522, left: 40, right: 140, width: 100, height: 22 });
  openMenu('a'); rowOf('a').querySelector('[data-session-action="rename"]').click();
  const box = document.querySelector('.popover');
  assert.notDeepEqual([box.style.top, box.style.left], ['8px', '8px'], 'not in the corner of the window');
  assert.equal(box.style.left, '40px');
  await page.wait(5);
  const input = box.querySelector('.rename-input');
  assert.deepEqual([input.value, document.activeElement === input], ['Invoices', true]);
  window.dispatchEvent(new globalThis.Event('scroll'));
  assert.equal(box.style.left, '40px', 'it stays at the row when the list is scrolled');
  box.querySelector('button.primary').click(); await page.wait(5);
  assert.deepEqual(saved, [], 'an unchanged name is not written');
  assert.equal(document.querySelector('.popover'), null);
  assert.equal(document.activeElement, rowOf('a').querySelector('.steward-board-thread-title'));
});

test('Ctrl+K finds a thread by the name shown in the list', async () => {
  await open({ rows: [row('a', { title: 'please put the PDFs into folders by month', displayTitle: 'Invoices' })] });
  const { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  const navigation = createNavigationControlsDomain({ refreshSessions: async () => {}, getTemplates: () => [], openSession: id => sent.push('open ' + id) });
  document.getElementById('paletteInput').value = 'invoices'; navigation.renderPalette();
  const hit = document.querySelectorAll('.palette-item').find(item => item.querySelector('.p-label').textContent === 'Invoices');
  assert.ok(hit); hit.click();
  assert.deepEqual(sent, ['open a']);
});

test('deleting the open thread takes its name and its "unfinished" bar away', async () => {
  await open({ rows: [row('a', { title: 'Letter' })], current: { ...session('a', { title: 'Letter' }), messages: [] } });
  const domain = await sessions();
  state.resumable = { dangling: true, kind: 'interrupted', turnSeq: 2 };
  domain.renderCurrentSession(); domain.renderResumeBanner();
  const title = document.getElementById('sessionTitle'), bar = document.getElementById('resumeBanner');
  assert.equal(title.textContent, 'Letter'); assert.equal(bar.classList.contains('hidden'), false);
  rowOf('a').querySelector('[data-session-action="delete"]').click(); await page.wait(30);
  const { t } = await page.load('i18n.js');
  assert.deepEqual([title.textContent, title.title, state.resumable], [t('session.untitled'), '', null]);
  assert.equal(bar.classList.contains('hidden'), true);
});

test('1000 to 1180 px: asking for a thread slides the column in, its own button slides it out and saves nothing', async () => {
  await open({ lens: 'steward', width: 1100, rows: [row('a'), row('b', asking)] });
  const slid = () => document.getElementById('appFrame').classList.contains('side-open'), toggle = document.getElementById('stewardSideToggleBtn');
  assert.equal(slid(), false, 'the steward choosing a thread does not open it');
  document.dispatchEvent(new CustomEvent('steward:focus-thread', { detail: { sessionId: 'a', auto: true } })); await page.wait(10);
  assert.equal(slid(), false);
  document.getElementById('stewardStatusNeedsYouBtn').click();
  assert.deepEqual([slid(), drawer.currentSessionId()], [true, 'b']);
  toggle.click();
  assert.deepEqual([slid(), localStorage.getItem('wcw.stewardSideCollapsed')], [false, null]);
  rowOf('a').querySelector('.steward-board-thread-title').click();
  assert.deepEqual([slid(), drawer.currentSessionId()], [true, 'a']);
  rowOf('b').querySelector('.steward-board-thread-title').click();
  assert.equal(slid(), true, 'a second thread does not close it again');
  closed('docked');
  assert.equal(slid(), false, 'closing the thread in it (x, Esc) slides it out too');
  rowOf('b').querySelector('.steward-board-thread-title').click();
  page.lens('classic');
  assert.equal(slid(), false, 'it does not stay over the conversation of the workbench');
  page.lens('steward'); page.width = 1440; toggle.click();
  assert.equal(localStorage.getItem('wcw.stewardSideCollapsed'), '1', 'in a wide window the button folds the column as before');
});

test('1000 to 1180 px: the chip "from thread X" above an answer shows that thread; words handed to a thread do not open it', async () => {
  await open({ lens: 'steward', width: 1100, rows: [row('a'), row('b')] });
  const slid = () => document.getElementById('appFrame').classList.contains('side-open');
  document.dispatchEvent(new CustomEvent('steward:focus-thread', { detail: { sessionId: 'a', auto: false } })); await page.wait(10);   // what handOff sends
  assert.equal(slid(), false);
  page.add('div', 'stewardFeed');
  const { createStewardConversation } = await page.load('steward-conversation.js'), { t } = await page.load('i18n.js'), now = new Date().toISOString();
  const answer = { role: 'assistant', content: 'The letter is done.', createdAt: now, steward: { say: 'The letter is done.', why: '', acts: [], actions: [], trigger: { kind: 'inbox', sessionId: 'b', title: 'Letter' } } };
  const talk = createStewardConversation({ state, t, isStewardMode: () => true, api: async url => (url.startsWith('/api/sessions/steward') ? { ok: true, session: { messages: [answer] } } : { ok: true }) });
  assert.equal(await talk.appendSince(old(1)), 1);
  document.querySelector('#stewardFeed .steward-source').click();
  assert.deepEqual([slid(), drawer.currentSessionId()], [true, 'b']);
});

test('a column that slid in does not stay when the window gets another width', async () => {
  await open({ lens: 'steward', width: 1100, rows: [row('a')] });
  const slid = () => document.getElementById('appFrame').classList.contains('side-open'), show = () => rowOf('a').querySelector('.steward-board-thread-title').click();
  for (const width of [960, 1440]) {
    page.width = 1100; page.lens('steward'); show(); assert.equal(slid(), true);
    page.width = width; page.lens('classic');
    assert.equal(slid(), false, `${width} px: the mark would lay the tools over the conversation`);
  }
  page.width = 1100; page.lens('steward'); show(); page.width = 1440;
  document.getElementById('stewardSideToggleBtn').click();
  assert.equal(localStorage.getItem('wcw.stewardSideCollapsed'), '1', 'the button of a wide window folds the column at the first press');
});

test('up to 980 px: a task with several threads opens the first of them, and a search does not outlive the next Ctrl+K', async () => {
  await open({ width: 960, rows: [row('ask', { missionId: 'm', missionTitle: 'Flat', threadCount: 2, ...asking }), row('other', { missionId: 'm', missionTitle: 'Flat', threadCount: 2, aggregateState: 'needs_you' })] });
  rail('li.rail-task .steward-board-thread-title').click();
  assert.deepEqual(sent, [], 'where the list of its threads can be seen, a click opens and closes that list');
  // What css/layout.css says up to 980 px: no search box, and the threads of a task only while it is open.
  page.style = node => ({ display: (node.classList.contains('rail-threads') && !node.classList.contains('is-open')) || node.id === 'sessionSearch' ? 'none' : 'block' });
  const unfolded = () => document.querySelector('#railList .rail-threads').classList.contains('is-open');
  assert.equal(unfolded(), false);
  rail('li.rail-task').click();
  assert.deepEqual([sent, unfolded()], [['open ask'], true], 'the first one opens, and the dots of all of them are there');
  rail('li.rail-task').click();
  assert.deepEqual([sent, unfolded()], [['open ask', 'open ask'], true], 'also when the dots are there already, as for a task that waits or runs');
  rail('.rail-threads li[data-session-id="other"] .steward-board-thread-title').click();
  assert.deepEqual(sent.slice(2), ['open other'], 'each can be opened');
  state.currentSession = session('other');
  rail('li.rail-task .steward-board-thread-title').click();
  assert.deepEqual([sent.length, unfolded()], [3, false], 'one of them is on the screen: pressed again, it folds');
  const { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  const navigation = createNavigationControlsDomain({ refreshSessions: async () => {}, getTemplates: () => [] });
  const box = document.getElementById('sessionSearch'); box.oninput = () => board.renderRail();
  search('nothing like it'); assert.equal(rowOf('ask'), null);
  navigation.openPalette();
  assert.equal(box.value, ''); assert.ok(rowOf('ask'));
  // "Search all threads" of the list of commands: what it hides is said, and the button brings it back; an opened thread does too.
  const searchAll = async word => { document.getElementById('toastTray').replaceChildren(); document.getElementById('paletteInput').value = word; navigation.renderPalette(); state._paletteActs.find(action => action.group === 'search').run(); await page.wait(5); };
  await searchAll('nothing like it');
  assert.equal(rowOf('ask'), null);
  assert.match(document.getElementById('toastTray').textContent, /nothing like it/);
  document.getElementById('toastTray').querySelector('button').click();
  assert.equal(box.value, ''); assert.ok(rowOf('ask'));
  await searchAll('ask'); rail('li[data-session-id="ask"] .steward-board-thread-title').click();
  assert.equal(box.value, '', 'the search ends with the thread that was found');
  page.style = () => ({ display: 'block' }); box.value = 'flat'; navigation.openPalette();
  assert.equal(box.value, 'flat', 'a word in a box that can be seen stays');
});

test('up to 980 px in the view of the steward: a click on the dot of a task opens its first thread, also when the steward has picked it already', async () => {
  for (const state_ of ['needs_you', 'running', 'done']) {
    await open({ lens: 'steward', width: 960, rows: [row('one', { missionId: 'm', missionTitle: 'Flat', threadCount: 2, ...(state_ === 'needs_you' ? asking : {}), aggregateState: state_, activeTurn: state_ === 'running' }), row('two', { missionId: 'm', missionTitle: 'Flat', threadCount: 2, aggregateState: state_ })] });
    page.style = node => ({ display: (node.classList.contains('rail-threads') && !node.classList.contains('is-open')) || node.id === 'sessionSearch' ? 'none' : 'block' });
    drawer.closeDrawer();
    const first = document.querySelector('#railList .rail-threads li').dataset.sessionId;
    rail('li.rail-task').click(); await page.wait(5);
    assert.deepEqual([drawer.currentSessionId(), document.querySelector('#railList .rail-threads').classList.contains('is-open')], [first, true], state_);
    rail('li.rail-task').click(); await page.wait(5);
    assert.equal(document.querySelector('#railList .rail-threads').classList.contains('is-open'), false, 'and folds when it is on the screen');
  }
});

test('the small rows of the column speak the language of the page', async () => {
  await open({ lens: 'steward', rows: [row('a'), row('b', { title: 'Letter', ...asking })] });
  rowOf('a').querySelector('.steward-board-thread-title').click(); await page.wait(10);
  const say = document.querySelector('.steward-now-thread[data-session-id="b"] .steward-now-thread-say').textContent;
  assert.match(say, /letter\.docx/); assert.doesNotMatch(say, /[\u4e00-\u9fff]/);
});

test('a repaint looks up a model name only for the lines that print it', async () => {
  await open({ rows: ['a', 'b', 'c'].map(id => row(id)) });
  let asked = 0;
  const models = [{ id: 'm', label: 'Model M' }], provider = { id: 'p', label: 'P', model: 'm', get models() { asked += 1; return models; } };
  state.config = { ...state.config, providers: [provider] };
  board.renderRail();
  assert.deepEqual([asked, rail('[data-chip="model"]')], [0, null]);
  state.sessions = state.sessions.map(one => (one.id === 'b' ? { ...one, permissionMode: 'plan', updatedAt: new Date().toISOString() } : one));
  board.renderRail();
  assert.ok(asked > 0);
  assert.match(rowOf('b').querySelector('[data-chip="model"]').textContent, /Model M/, 'a line with a choice of its own says it');
  assert.equal(rowOf('a').querySelector('[data-chip="model"]'), null);
});

// The new look leaves many threads out of the list (folded, older). What goes on in one of them is no reason to draw all the others again, twice a second;
// and the session of a row is looked up, not searched for in all the sessions.
test('new look: a thread without a line that says something does not draw the whole list each time; one drawing reads each session a few times', async () => {
  const heard = [], says = (sessionId, iterations) => heard.forEach(work => work({ sessionId, tool: 'bash', iterations }));
  document.documentElement.setAttribute('data-look', 'next'); page.add('button', 'railArchivedBtn'); let reads = 0; const N = 120;
  try {
    const rows = Array.from({ length: N }, (_, at) => row('s' + at, { seenTurnSeq: 2, updatedAt: old(at) }));
    const sessions = rows.map(item => { const one = session(item.sessionId, { title: item.title }); delete one.id; return Object.defineProperty(one, 'id', { enumerable: true, get() { reads += 1; return item.sessionId; } }); });
    await open({ rows, sessions }); board.setEventStream({ on: (name, work) => { if (name === 'thread.live') heard.push(work); } }); assert.ok(rowOf('s0')); assert.equal(rowOf('s100'), null, 'older, and not asked for'); assert.ok(heard.length);
    document.dispatchEvent(new globalThis.CustomEvent('ruyi:rail')); await page.wait(5); reads = 0; board.syncRail(); board.renderRail(); const once = reads; assert.ok(once <= N * 8, `${once} reads for ${N} sessions`);
    says('s100', 1); await page.wait(20); says('s100', 1); reads = 0; for (let n = 2; n < 12; n += 1) says('s100', n); assert.equal(reads, 0, `${reads} reads for ten words`);
  } finally { document.documentElement.removeAttribute('data-look'); }
});

// The list does not change while a menu is open. So a thread may have begun to run although its line says that it rests: "delete" is then meant for a resting one.
test('"Delete" means the thread as its line shows it: one at rest is deleted only if it still rests, and once more if the person insists', async () => {
  await open({ rows: [row('a', { title: 'Letter' }), row('b', { activeTurn: true, aggregateState: 'running' })] }); const domain = await sessions(); void domain;
  const answer = page.api, asked = () => page.calls.filter(one => one.method === 'DELETE').map(one => [one.url.split('/').pop(), one.body]), remove = async id => { openMenu(id); rowOf(id).querySelector('[data-session-action="delete"]').click(); await page.wait(30); document.body.click(); await page.wait(10); };
  page.api = (url, options) => { const body = JSON.parse(options.body || '{}'); return options.headers?.['x-http-method'] === 'DELETE' && body.resting ? new Response(JSON.stringify({ ok: false, error: { code: 'session.at_work', params: {}, message: 'at work' } }), { status: 409, headers: { 'content-type': 'application/json' } }) : answer(url, options); };
  openMenu('a'); server.rows = [row('a', { title: 'Letter', activeTurn: true, aggregateState: 'running' }), server.rows[1]]; await board.refreshBoard(); await page.wait(10);
  rowOf('a').querySelector('[data-session-action="delete"]').click(); await page.wait(30);
  assert.deepEqual(asked(), [['a', { resting: true, turnSeq: 2 }]]); assert.ok(rowOf('a')); assert.match(document.getElementById('toastTray').textContent, /session.at_work/);
  document.body.click(); await page.wait(10); await remove('b'); assert.deepEqual(asked().at(-1), ['b', {}], 'this one is shown running: it is meant');
  await remove('a'); assert.deepEqual(asked().at(-1), ['a', {}], 'the person was told, and insists');
});

test('a thread that went on, or that cannot be read, is looked at again with each press; a second press while the first is on its way does nothing', async () => {
  await open({ rows: [row('went', { title: 'Letter' })] }); const domain = await sessions(), bodies = () => page.calls.filter(one => one.method === 'DELETE').map(one => one.body), answer = page.api; let code = 'session.unread_now', go = null;
  page.api = (url, options) => (options.headers?.['x-http-method'] === 'DELETE' ? (code ? new Response(JSON.stringify({ ok: false, error: { code, params: {}, message: 'no' } }), { status: 409, headers: { 'content-type': 'application/json' } }) : new Promise(done => { go = () => done({ ok: true }); })) : answer(url, options));
  const press = () => domain.removeSession('went', { resting: true, turnSeq: 2 });
  assert.equal(await press(), 'session.unread_now'); code = 'session.went_on'; assert.equal(await press(), 'session.went_on'); code = 'session.at_work'; assert.equal(await press(), 'session.at_work');
  assert.deepEqual(bodies(), Array.from({ length: 3 }, () => ({ resting: true, turnSeq: 2 })), 'none of them is meant as "whatever it does"');
  code = ''; const first = press(); await page.wait(5); assert.equal(await press(), 'pending'); assert.deepEqual(bodies().slice(3), [{}], 'the person was told that it is at work, and insists'); go(); assert.equal(await first, true);
});

test('several at once: one request, each thread is gone for itself, and without an answer the list says which are', async () => {
  const ids = Array.from({ length: 60 }, (_, n) => 't' + n); await open({ rows: ids.map(id => row(id)) }); const domain = await sessions(), gone = [], answer = page.api, heard = event => gone.push(event.detail.id); document.addEventListener('ruyi:thread-gone', heard); let parts = 0;
  page.api = (url, options) => { if (url !== '/api/session/remove') return answer(url, options); parts += 1; const asked = JSON.parse(options.body).threads.map(one => one.sessionId); server.sessions = server.sessions.filter(one => one.id === 't3' || one.id === 't55' || !asked.includes(one.id)); if (parts === 2) throw new Error('cut off'); return { ok: true, done: asked.filter(id => id !== 't3'), left: [{ sessionId: 't3', reason: 'unseen' }] }; };
  const got = await domain.removeThreads(ids.map(id => ({ id, turnSeq: 2 }))); document.removeEventListener?.('ruyi:thread-gone', heard);
  assert.equal(parts, 2); assert.equal(got.gone.length, 58); assert.deepEqual(got.stays, [{ id: 't3', reason: 'unseen' }, { id: 't55', reason: 'failed' }]); assert.deepEqual(new Set(gone), new Set(got.gone)); assert.equal(state.sessionRemoval.pending.size, 0);
});
