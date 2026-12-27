'use strict';
// The right column of the workbench is read again whenever a turn ends. What a person has open there stays: a preview, the
// folders of the file tree, an entry of the activity record, the place they have scrolled to. The real page modules run in a
// small page (lib/page-dom.js), wired the way app.js wires them.
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openPage, PUBLIC } = require('../lib/page-dom');

const page = openPage(), node = id => page.document.getElementById(id);
const tab = name => { for (const button of page.document.querySelectorAll('.tool-pane .tool-tabs button')) button.classList.toggle('active', button.dataset.tab === name); };
const dir = p => ({ path: p, type: 'directory' }), file = p => ({ path: p, type: 'file' });
let nav, server, views, state;
before(async () => {
  page.fromIndex();
  const { setLocale } = await page.load('i18n.js'); await setLocale('zh-CN');
  ({ state } = await page.load('state.js'));
  const api = { files: await page.load('file-browser.js'), changes: await page.load('artifact-changes.js'), record: await page.load('operations-observability.js'), usage: await page.load('usage-dashboard.js') };
  const files = api.files.createFileBrowserDomain({ currentWorkspace: () => state.currentSession?.cwd || '' });
  const changes = api.changes.createArtifactChangesDomain({ renderFilePreviewInto: (box, name) => { box.classList.remove('hidden'); box.textContent = 'preview of ' + name; } });
  const record = api.record.createOperationsObservabilityDomain(), usage = api.usage.createUsageDashboardDomain();
  record.bindOperationsObservability(); usage.bindUsageDashboard(); files.bindFileBrowser();
  views = { files, changes, record, usage };
  nav = (await page.load('navigation-controls.js')).createNavigationControlsDomain({ ...files, ...changes, ...record, ...usage });
});
beforeEach(() => {
  server = { folders: { 'C:\\work': [dir('C:\\work\\sub'), file('C:\\work\\a.txt'), file('C:\\work\\film.mp4')], 'C:\\work\\sub': [file('C:\\work\\sub\\b.txt')] },
    entries: Array.from({ length: 30 }, (_, i) => ({ ts: new Date(1e12 - i * 1000).toISOString(), source: 'workbench', type: 'turn_end', summary: 'n' + i, detail: { ok: true, i } })),
    checkpoints: [{ path: 'C:\\work\\a.txt', op: 'modify', turnSeq: 1, entrySeq: 1 }], turns: 1, down: false };
  state.currentSession = { id: 's1', cwd: 'C:\\work', messages: [{ role: 'assistant', turnSummary: { turnSeq: 1, artifacts: [{ path: 'C:\\work\\film.mp4', kind: 'other' }] } }] };
  page.api = (url, { body } = {}) => {
    if (server.down) return Response.json({ ok: false, error: 'gone' }, { status: 500 });
    if (url === '/api/tools/file_list') return { ok: true, result: server.folders[body.root] ? { ok: true, files: server.folders[body.root] } : { ok: false, code: 'not_found' } };
    if (url.startsWith('/api/sessions/')) return { ok: true, session: { ...state.currentSession } };
    if (url.startsWith('/api/checkpoints/diff')) return server.diff;
    if (url.startsWith('/api/checkpoints')) return { ok: true, entries: server.checkpoints };
    if (url.startsWith('/api/audit')) return { ok: true, sources: { workbench: true, desktop: true }, entries: server.entries };
    if (url.startsWith('/api/usage/summary')) return { ok: true, totals: { inTok: 10 * server.turns, outTok: 1, turns: server.turns, costsByCurrency: {} }, byEngine: [], byProvider: [], byDay: [],
      bySession: Array.from({ length: 20 }, (_, i) => ({ sessionId: 't' + i, title: 'T' + i, inTok: 5, outTok: 5, costsByCurrency: {} })) };
    return { ok: true };
  };
});
const turnEnds = async () => { nav.refreshToolPane(true); await page.wait(20); };
const rows = () => node('fileTree').querySelectorAll('.ftree-name').map(row => row.textContent);

test('a preview from the results tab and from the list of changes is still open after the turn', async () => {
  tab('artifacts'); views.changes.renderArtifactsGallery(); await page.wait(20);
  assert.match(node('artifactsList').textContent, /film\.mp4/);
  const preview = node('artifactPreview'); preview.classList.remove('hidden'); preview.textContent = 'a film';
  await turnEnds();
  assert.deepEqual([preview.classList.contains('hidden'), preview.textContent], [false, 'a film']);
  tab('changes'); views.changes.loadChanges(); await page.wait(20);
  const diff = node('changesPreview'); diff.classList.remove('hidden'); diff.textContent = 'a comparison';
  server.checkpoints = [...server.checkpoints, { path: 'C:\\work\\new.txt', op: 'create', turnSeq: 2, entrySeq: 1 }];
  await turnEnds();
  assert.deepEqual([diff.classList.contains('hidden'), diff.textContent], [false, 'a comparison']);
  assert.match(node('changesList').textContent, /new\.txt/, 'the list itself is up to date');
  // a comparison that is drawn here says so when its file was changed again
  globalThis.open = () => null; server.diff = { ok: true, isText: true, op: 'modify', before: 'a', after: 'b' };
  node('changesList').querySelectorAll('.change-view').at(-1).click(); await page.wait(20);
  const since = () => diff.querySelectorAll('.cdiff-since').length;
  await turnEnds(); assert.equal(since(), 0);
  server.checkpoints = [...server.checkpoints, { path: 'C:\\work\\a.txt', op: 'modify', turnSeq: 3, entrySeq: 1 }];
  await turnEnds(); await turnEnds(); assert.equal(since(), 1);
  views.changes.loadChanges(); await page.wait(20);
  assert.equal(diff.textContent, '', 'after an undo and on the refresh button the preview goes, as before');
});

test('the file tree keeps its open folders, the preview and the place, and shows what the turn has made', async () => {
  tab('files'); await views.files.loadFileTree();
  node('fileTree').querySelectorAll('.ftree-row')[0].click(); await page.wait(10);
  assert.deepEqual(rows(), ['sub', 'b.txt', 'a.txt', 'film.mp4']);
  const preview = node('filePreview'); preview.classList.remove('hidden'); preview.textContent = 'words of a.txt';
  const first = node('fileTree').querySelector('.ftree-row');
  await turnEnds();
  assert.ok(node('fileTree').querySelector('.ftree-row') === first, 'nothing has changed: nothing is drawn again');
  server.folders['C:\\work\\sub'] = [...server.folders['C:\\work\\sub'], file('C:\\work\\sub\\made.txt')];
  await turnEnds();
  assert.deepEqual(rows(), ['sub', 'b.txt', 'made.txt', 'a.txt', 'film.mp4']);
  assert.deepEqual([preview.classList.contains('hidden'), preview.textContent], [false, 'words of a.txt']);
  // closed and opened again: read anew, not the rows of the first time
  node('fileTree').querySelector('.ftree-row').click(); server.folders['C:\\work\\sub'] = [file('C:\\work\\sub\\late.txt')];
  node('fileTree').querySelector('.ftree-row').click(); await page.wait(10);
  assert.deepEqual(rows(), ['sub', 'late.txt', 'a.txt', 'film.mp4']);
  // the folder is gone, and then the thread works elsewhere
  server.folders['C:\\work'] = [file('C:\\work\\a.txt')]; delete server.folders['C:\\work\\sub'];
  await turnEnds();
  assert.deepEqual(rows(), ['a.txt']);
  state.currentSession.cwd = 'C:\\other'; server.folders['C:\\other'] = [file('C:\\other\\o.txt')];
  await turnEnds();
  assert.deepEqual([rows(), preview.classList.contains('hidden')], [['o.txt'], true]);
});

test('a folder opened while the tree is being read stays open', async () => {
  tab('files'); await views.files.loadFileTree();
  server.folders['C:\\work'] = [...server.folders['C:\\work'], file('C:\\work\\z.txt')];
  nav.refreshToolPane(true);
  node('fileTree').querySelector('.ftree-row').click();
  await page.wait(40);
  assert.deepEqual(rows(), ['sub', 'b.txt', 'a.txt', 'film.mp4', 'z.txt'], 'and what the turn has made is there as well');
});

test('a folder that is closed and opened again shows the folders in it as they were', async () => {
  server.folders['C:\\work\\sub'] = [dir('C:\\work\\sub\\deep'), file('C:\\work\\sub\\b.txt')]; server.folders['C:\\work\\sub\\deep'] = [file('C:\\work\\sub\\deep\\d.txt')];
  tab('files'); await views.files.loadFileTree();
  const press = async index => { node('fileTree').querySelectorAll('.ftree-row')[index].click(); await page.wait(10); };
  await press(0); await press(1);
  const all = ['sub', 'deep', 'd.txt', 'b.txt', 'a.txt', 'film.mp4'];
  assert.deepEqual(rows(), all);
  await press(0); await press(0);
  assert.deepEqual(rows(), all);
  const outer = () => node('fileTree').querySelectorAll('.ftree-row')[0];
  outer().click(); outer().click(); outer().click(); outer().click(); await page.wait(20);   // closed again before it was read
  assert.deepEqual(rows(), all);
  await turnEnds();
  assert.deepEqual(rows(), all);
});

test('an open preview of a file that the turn has changed shows the new words', async () => {
  tab('files'); await views.files.loadFileTree();
  let words = 'old words\n'.repeat(80); const asked = () => page.calls.filter(call => call.url.startsWith('/api/file/preview')).length;
  const before = page.api; page.api = (url, options) => (url.startsWith('/api/file/preview') ? (words === null ? Response.json({ ok: false, error: { code: 'x', message: 'gone' } }, { status: 404 }) : { ok: true, kind: 'text', content: words }) : before(url, options));
  const box = node('filePreview'), text = () => box.querySelector('.fp-body').textContent;
  node('fileTree').querySelectorAll('.ftree-row').find(row => row.textContent.includes('a.txt')).click(); await page.wait(10);
  const drawn = box.querySelector('.fp-body');
  await turnEnds();
  assert.ok(box.querySelector('.fp-body') === drawn, 'not changed: not touched');
  words = 'new words\n'.repeat(80);
  await turnEnds();
  assert.match(text(), /^new words/);
  words = null; await turnEnds();
  assert.match(box.textContent, /gone/, 'and a file that is gone is not shown as if it were there');
  words = 'words again'; await turnEnds(); assert.match(text(), /again/);
  const busy = page.api; page.api = (url, options) => (url.startsWith('/api/file/preview') ? Response.json({ ok: false, error: 'busy' }, { status: 503 }) : busy(url, options));
  await turnEnds(); assert.match(text(), /again/, 'a server that is busy for a moment takes nothing away');
  page.api = busy;
  box.classList.add('hidden'); const count = asked(); await turnEnds();
  assert.equal(asked(), count, 'a closed one is not read');
  // closed while it is read again, by another folder: it stays closed
  node('fileTree').querySelectorAll('.ftree-row').find(row => row.textContent.includes('a.txt')).click(); await page.wait(10);
  let answer; page.api = (url, options) => (url.startsWith('/api/file/preview') ? new Promise(resolve => { answer = () => resolve({ ok: true, kind: 'text', content: 'late words' }); }) : busy(url, options));
  nav.refreshToolPane(true); await page.wait(5);
  state.currentSession = { id: 's2', cwd: 'C:\\other', messages: [] }; server.folders['C:\\other'] = [file('C:\\other\\o.txt')];
  await views.files.loadFileTree(); answer(); await page.wait(20);
  assert.deepEqual([rows(), box.classList.contains('hidden')], [['o.txt'], true]);
});

test('a sound that the turn has written anew: the open one goes on, the player says that there is a newer one and loads it on a click', async () => {
  globalThis.customElements = { get: () => class {}, define() {} };
  const create = page.document.createElement.bind(page.document); let broken = false; const freed = [];
  page.document.createElement = tag => tag !== 'audio' ? create(tag) : Object.defineProperty(Object.assign(create(tag), { currentTime: 0, duration: 1 }), 'src',
    { get() { return this.is || ''; }, set(value) { this.is = value; setTimeout(() => (broken ? this.onerror : this.onloadedmetadata)?.(), 1); } });
  const { createObjectURL, revokeObjectURL } = URL; let made = 0; URL.createObjectURL = () => 'blob:' + (++made); URL.revokeObjectURL = url => { freed.push(url); };
  tab('files'); server.folders['C:\\work'] = [file('C:\\work\\song.mp3')]; await views.files.loadFileTree();
  let version = '1-10', asked = [], down = false, refuse = 0;
  const before = page.api; page.api = (url, options) => {
    if (!url.startsWith('/api/file/preview')) return before(url, options);
    const query = new URL(url, 'http://x').searchParams; asked.push(query.get('version') || 'file');
    if (query.get('version')) return down ? Response.json({ ok: false }, { status: 500 }) : { ok: true, version };
    if (refuse) return new Response('{}', { status: refuse });
    return new Response('abc', { headers: { 'content-type': 'audio/mpeg', 'x-file-version': version } });
  };
  node('fileTree').querySelector('.ftree-row').click(); await page.wait(20);
  const box = node('filePreview'), player = box.querySelector('audio'), said = () => box.querySelectorAll('.reference-newer');
  assert.ok(player, box.textContent);
  await turnEnds(); assert.equal(said().length, 0, 'the same file');
  down = true; version = '2-12'; await turnEnds(); assert.equal(said().length, 0, 'nobody knows');
  down = false; await turnEnds(); await turnEnds();
  assert.equal(said().length, 1); assert.ok(box.querySelector('audio') === player, 'not swapped under the eyes');
  assert.match(said()[0].textContent, /之前那一份/);
  // The file on the disk is written over: if the new one is no good, the open one is the last copy and stays.
  const get = () => said()[0].querySelector('button'), kept = why => { assert.ok(box.querySelector('audio') === player, why); assert.deepEqual(freed.filter(url => url === 'blob:1'), [], why); assert.match(said()[0].textContent, /没能载入.*还是之前那一份/, why); assert.equal(get().disabled, false); };
  broken = true; get().click(); assert.equal(get().disabled, true); await page.wait(30); kept('cannot be played'); assert.deepEqual(freed, ['blob:2']);
  broken = false; refuse = 413; get().click(); await page.wait(30); kept('too large or empty');
  refuse = 0; asked = []; get().click(); await page.wait(30);
  assert.deepEqual([said().length, box.querySelector('audio') !== player, asked, freed.includes('blob:1')], [0, true, ['file'], true]);
  await turnEnds(); assert.equal(said().length, 0, 'now it is the newest');
  // It could be opened, but breaks off while it plays (written only in part): the one before can be put back.
  const alive = () => made - new Set(freed).size;
  assert.equal(alive(), 1); box.querySelector('audio').onerror(); assert.equal(box.querySelector('audio'), null);
  asked = []; [...box.querySelectorAll('button')].find(one => /放回之前那一份/.test(one.textContent)).click(); await page.wait(30);
  assert.deepEqual([Boolean(box.querySelector('audio')), asked, alive()], [true, [], 1], 'from memory, the file is not asked for');
  await turnEnds(); assert.equal(said().length, 1, 'and there still is a newer one');
  Object.assign(URL, { createObjectURL, revokeObjectURL });
});

test('a sound does not go on where nobody can stop it: gone with its folder, silent when its page or the workbench is out of sight', async () => {
  const create = page.document.createElement; let stopped = [];
  globalThis.customElements ||= {}; globalThis.customElements.get = () => class {};
  const sound = async folder => {
    tab('files'); server.folders[folder] = [file(folder + '\\song.mp3')]; state.currentSession = { id: folder, cwd: folder, messages: [] }; await views.files.loadFileTree();
    const before = page.api; page.api = (url, options) => (url.startsWith('/api/file/preview') ? new Response('abc', { headers: { 'content-type': 'audio/mpeg' } }) : before(url, options));
    node('fileTree').querySelector('.ftree-row').click(); await page.wait(20);
    const player = node('filePreview').querySelector('audio'); assert.ok(player, node('filePreview').textContent);
    player.paused = false; player.pause = () => { player.paused = true; stopped.push(folder); };
    return player;
  };
  const shown = () => page.document.dispatchEvent(new CustomEvent('ruyi:thread-shown', { detail: {} }));
  // The page of a tab that is not open, and the workbench while the steward's view is there, are not drawn.
  const drawn = page.style; page.style = one => ({ ...drawn(one), display: one.closest?.('.tool-section') && !node('tab-files').classList.contains('active') || document.documentElement.getAttribute('data-shell-mode') === 'steward' ? 'none' : 'block' });
  const { createObjectURL, revokeObjectURL } = URL; URL.createObjectURL = () => 'blob:x'; URL.revokeObjectURL = () => {};
  page.lens('classic'); node('tab-files').classList.add('active');
  try {
    const first = await sound('C:\\one'); shown(); await page.wait(10);
    assert.deepEqual([first.paused, first.isConnected], [false, true], 'another thread in the same folder: the player is there and goes on');
    state.currentSession = { id: 'two', cwd: 'C:\\two', messages: [] }; server.folders['C:\\two'] = []; shown(); await page.wait(20);
    assert.equal(first.isConnected, false, 'another folder: the player goes with its page, and gives up its sound when it goes');
    const second = await sound('C:\\three'); node('tab-files').classList.remove('active'); tab('usage');
    assert.equal(second.paused, false, 'the person who opened another page can go back to it');
    shown(); assert.equal(second.paused, true, 'but the next thread does not hear it');
    node('tab-files').classList.add('active');
    const third = await sound('C:\\four'); page.lens('steward'); assert.equal(third.paused, true, 'nor the view of the steward');
    third.paused = false; page.lens('classic'); assert.equal(third.paused, false, 'and coming back stops nothing');
  } finally { page.style = drawn; page.lens('classic'); node('tab-files').classList.remove('active'); page.document.createElement = create; Object.assign(URL, { createObjectURL, revokeObjectURL }); node('filePreview').replaceChildren(); }
});

test('the activity record keeps the open entry, its focus and the place', async () => {
  tab('audit'); node('auditSourceFilter').value = 'workbench'; views.record.openAuditTab(); await page.wait(10);
  const list = node('auditList'), row = list.querySelectorAll('.audit-row')[5];
  row.querySelector('.audit-head').click(); row.querySelector('.audit-head').focus();
  list.scrollTop = 120;
  server.entries = [{ ts: new Date(1e12 + 5000).toISOString(), source: 'workbench', type: 'turn_end', summary: 'newest', detail: { ok: true } }, ...server.entries.slice(0, 29)];
  await turnEnds();
  assert.equal(list.querySelectorAll('.audit-row').length, 30);
  assert.ok(list.querySelectorAll('.audit-row')[6] === row, 'the same row, one further down');
  assert.deepEqual([row.classList.contains('open'), Boolean(row.querySelector('.audit-detail')), page.document.activeElement === row.querySelector('.audit-head'), list.scrollTop], [true, true, true, 120]);
  server.down = true; await turnEnds();
  assert.equal(list.querySelectorAll('.audit-row').length, 30, 'a reading that failed takes nothing away');
  server.down = false; server.entries = [{ ts: new Date(1e12 + 9000).toISOString(), source: 'workbench', type: 'turn_end', summary: 'later', detail: { ok: true } }, ...server.entries.slice(0, 29)];
  views.record.openAuditTab(); await page.wait(10);
  assert.ok(list.querySelectorAll('.audit-row')[0].textContent !== '' && list.querySelectorAll('.audit-row')[7] === row, 'and the page is read again when it is opened again');
});

test('usage keeps its numbers and the place until the new ones are there', async () => {
  tab('usage'); await views.usage.loadUsage();
  const panel = node('usagePanel'); panel.scrollTop = 150;
  const place = panel.scrollTop; assert.ok(place > 0);
  server.turns = 2;
  nav.refreshToolPane(true);
  assert.ok(panel.querySelector('.usage-agg'), 'not replaced by "loading"');
  await page.wait(20);
  assert.match(panel.textContent, /20/);
  assert.equal(panel.scrollTop, place);
  const row = panel.querySelectorAll('.usage-bar-row.clickable')[3], name = row.textContent; row.focus();
  server.turns = 3; await turnEnds();
  assert.equal(page.document.activeElement.textContent, name, 'the keyboard stays on its line');
  node('usageRefreshBtn').click(); views.usage.openUsageDashboard();   // another tab and back before the answer
  assert.doesNotMatch(panel.textContent, /拿不到/, 'loading is no failure');
  await page.wait(20);
  assert.ok(panel.querySelector('.usage-agg'));
  server.down = true; await turnEnds();
  assert.ok(panel.querySelector('.usage-agg'));
});

test('"Open" on a file that is gone says so', async () => {
  const { createToolRuntimeDomain } = await page.load('tool-runtime.js'), tools = createToolRuntimeDomain(), tray = node('toastTray');
  const said = async answer => { tray.replaceChildren(); page.api = () => ({ ok: true, result: answer }); await tools.runTool('office_open', { path: 'C:\\work\\a.xlsx' }); return tray.textContent; };
  assert.match(await said({ ok: false, code: 'not_found', error: 'x' }), /打开失败.*文件已不存在/);
  assert.match(await said({ ok: false, code: 'not-allowed', error: 'x' }), /打开失败.*不允许访问这个位置/);
  assert.match(await said({ ok: false, error: 'explorer.exe: EPERM' }), /EPERM/);
  assert.equal(await said({ ok: true, opened: 'C:\\work\\a.xlsx' }), '');
  // A program or a script is only shown in its folder: said in the words of the page, not with the sentence of the server.
  const { createSessionExperienceDomain } = await page.load('session-experience.js'), { revealArtifact } = createSessionExperienceDomain();
  page.api = () => ({ ok: true, degradedTo: 'select', note: '服务端的那句' }); tray.replaceChildren(); await revealArtifact('C:\\work\\a.bat', 'open');
  assert.match(tray.textContent, /程序和脚本不会从这里直接打开/); assert.doesNotMatch(tray.textContent, /服务端的那句/);
});

test("a failed compaction from the steward's column and a folder that cannot be opened say why, in the language of the page", async () => {
  const i18n = await page.load('i18n.js'), net = await page.load('net.js'), { createStewardDrawer } = await page.load('steward-drawer.js'), tray = node('toastTray'), { privacyFailure } = await page.load('privacy-failure.js');
  const { createApiErrorPresenter } = await page.load('api-error-i18n.js'), present = createApiErrorPresenter({ t: i18n.t, apiErrorInfo: net.apiErrorInfo, rawApiErrText: net.apiErrText, privacyFailure: () => null });
  let refusal; page.api = url => url.startsWith('/api/sessions/') ? { ok: true, session: { id: 'sess_C', cwd: 'C:\\work', engine: 'openai', engineRoute: { engine: 'openai' }, messages: [{ role: 'user', content: 'x' }] } }
    : /compact|reveal/.test(url) ? refusal() : { ok: true, pending: [] };
  const drawer = createStewardDrawer({ api: net.api, state: { config: { compactProviderId: 'p1' }, status: {} }, t: i18n.t, isStewardMode: () => true });
  await drawer.openThread('sess_C'); await page.wait(20);
  const said = async (code, message, status) => { refusal = () => Response.json({ ok: false, error: { code, params: {}, message } }, { status }); tray.replaceChildren(); await drawer.compactThread(); return tray.textContent; };
  try {
    for (const [lang, chinese] of [['zh-CN', /压缩等待超时/], ['en-US', /only a Chinese note.*压缩等待超时/]]) {
      await i18n.setLocale(lang);
      assert.match(await said('api.request_failed', 'no provider history to compact', 200), /no provider history to compact/);
      assert.match(await said('api.request_failed', 'HTTP 401: {"error":{"message":"Incorrect API key"}}', 200), /Incorrect API key/);
      assert.match(await said('api.internal_error', 'the disk is full', 500), /the disk is full/);
      assert.match(await said('api.request_failed', 'Kimi 压缩等待超时', 400), chinese);
      for (const [code, message] of [['privacy.regex_timeout', 'x'], ['api.request_failed', 'privacy.regex_timeout']]) for (const status of [200, 409])
        assert.ok((await said(code, message, status)).includes(i18n.t(privacyFailure({ code: 'privacy.regex_timeout' }).key)), [lang, code, status, tray.textContent].join(' '));
      refusal = () => ({ ok: false }); tray.replaceChildren(); await drawer.compactThread(); assert.ok(tray.textContent.includes(i18n.t('common.unknownError')), tray.textContent);
      assert.ok((await said('thread.turn_running', '回合进行中，请先停止或等待完成', 409)).includes(i18n.t('error.code.threadTurnRunning')));
      refusal = () => ({ ok: false, error: { code: 'file.explorer_failed', params: {}, message: '无法打开资源管理器' } });
      await assert.rejects(net.openPlace('components'), error => present(error) === i18n.t('error.code.fileExplorerFailed'));
    }
  } finally { await i18n.setLocale('zh-CN'); }
});

test('the end of a turn asks for the quiet way, everybody else does not', () => {
  const read = name => fs.readFileSync(path.join(PUBLIC, name), 'utf8');
  assert.match(read('js/chat-stream-runtime.js'), /refreshToolPane\(true\);/);
  assert.match(read('app.js'), /refreshToolPane: quiet => refreshToolPane\(quiet\),\n  renderResumeBanner/);
});
