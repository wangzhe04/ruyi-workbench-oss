'use strict';
// A page that is loaded after a switch of the data: the server refuses everything, GET /api/status too, so the settings page
// that knows about the switch is never built. The message boxes and the start card have to say it all the same, and the page
// has to load itself when the switch is taken back. Router, gate and switch are the real ones and run inside this test
// without a port; the page modules are the real files with an invented document.
// The wiring in app.js is looked at in data-backup.browser.e2e.js (F3).
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { Readable } = require('node:stream'), { pathToFileURL } = require('node:url');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 重新载入-')), user = path.join(root, 'user'), usual = path.join(user, '.ruyi-workbench'), target = path.join(root, '恢复的数据'), JS = path.join(__dirname, '../../ruyi-workbench/app/public/js');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(user, usual));
delete process.env.RUYI_HOME; delete process.env.WIN_CLAUDE_WORKBENCH_HOME;     // a place that is set by hand cannot be switched here
for (const dir of [usual, target]) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'config.json'), '{}'); }
const app = require('../lib/server-internals').loadServerInternals(['paths', 'RUNTIME', 'ensureDirs', 'handleApi', 'sendError', 'ServerOwnership', 'WorkDataRootHooks', 'WorkDataMaintenanceHooks', 'DataBackupHost']), TOKEN = 'synthetic-page-token'; let ownership;
const page = file => import(pathToFileURL(path.join(JS, file)).href);

// ── the browser side: as much of a document as the three modules use ────────────────────────────────────────────────────
const make = tag => ({ tag, id: '', className: '', textContent: '', hidden: false, disabled: false, dataset: {}, style: {}, children: [], attributes: {}, parent: null,
  setAttribute(name, value) { this.attributes[name] = String(value); }, getAttribute(name) { return this.attributes[name] ?? null; }, focus() {}, remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); },
  appendChild(node) { node.parent = this; this.children.push(node); return node; }, insertBefore(node) { node.parent = this; this.children.unshift(node); return node; },
  set innerHTML(value) { assert.equal(value, ''); this.children = []; this.textContent = ''; },
  all() { return [this, ...this.children.flatMap(node => node.all())]; }, querySelector(what) { return this.all().slice(1).find(node => node.className.split(' ').includes(what.slice(1))) || null; } });
const body = make('body'), listeners = new Map(), asked = [];
for (const [id, area] of [['promptInput', 'composer'], ['stewardComposerInput', 'steward-composer']]) { const box = make('textarea'), host = body.appendChild(make('section')); box.id = id; host.className = area; host.appendChild(box); box.closest = what => what === '.' + area ? host : null; }
for (const id of ['statusLine', 'toastTray']) body.appendChild(make('div')).id = id;
Object.assign(globalThis, {
  document: { body, documentElement: make('html'), createElement: make, getElementById: id => body.all().find(node => node.id === id) || null },
  window: { addEventListener: (name, fn) => listeners.set(name, [...(listeners.get(name) || []), fn]), dispatchEvent: event => { for (const fn of listeners.get(event.type) || []) fn(event); return true; } },
  sessionStorage: { getItem: () => TOKEN, setItem() {}, removeItem() {} }, localStorage: { getItem: () => null, setItem() {} },
  async fetch(url, options = {}) {
    const at = new URL(url, 'http://127.0.0.1'); if (at.protocol === 'file:') return new Response(fs.readFileSync(at));
    asked.push(at.pathname); const req = Object.assign(Readable.from(options.body ? [Buffer.from(options.body)] : []), { method: options.method || 'GET', url: at.pathname + at.search, headers: { host: '127.0.0.1', ...options.headers }, socket: { remoteAddress: '127.0.0.1' } });
    return new Promise((resolve, reject) => { let head = [200, {}]; const res = { headersSent: false, writableEnded: false, on() {}, once() {}, setHeader() {}, writeHead(...rest) { head = rest; this.headersSent = true; }, end(text) { this.writableEnded = true; resolve(new Response(text, { status: head[0], headers: head[1] })); } };
      app.handleApi(req, res, at.pathname).catch(error => app.sendError(res, error)).catch(reject); });
  },
});
const boxes = () => ['promptInput', 'stewardComposerInput'].map(id => { const box = document.getElementById(id); return { locked: box.disabled, says: box.parent.children.filter(node => node !== box && !node.hidden).map(node => node.textContent).join() }; });
const card = () => { const box = body.querySelector('.boot-failure'); return box && { kind: box.dataset.kind, title: box.querySelector('.boot-failure-title').textContent, lead: box.querySelector('.boot-failure-lead').textContent, reload: Boolean(box.querySelector('.boot-retry')), close: box.querySelector('.boot-dismiss') }; };
const until = async (what, why) => { for (const end = Date.now() + 60000; Date.now() < end;) { const value = await what(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 20)); } assert.fail(why); };
const FREE = [{ locked: false, says: '' }, { locked: false, says: '' }];

before(async () => {
  assert.equal(path.resolve(app.paths.data).toLowerCase(), usual.toLowerCase(), 'the invented home is not used');
  ownership = await app.ServerOwnership.acquire([usual]); await app.WorkDataRootHooks.bind(ownership); await app.ensureDirs(); app.RUNTIME.token = TOKEN;     // as startServer does it
});
after(async () => {
  if (app.DataBackupHost.home.restart()) await app.DataBackupHost.home.undoSwitch();     // a test that failed half way must not hold the locks
  const lease = app.WorkDataMaintenanceHooks.begin(); await lease.idle(); await ownership.release(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

test('a page loaded after a switch locks its message boxes, says what to do, and loads itself when the switch is taken back', async t => {
  const { api, apiErrorInfo, apiErrText } = await page('net.js'), i18n = await page('i18n.js'), { createMaintenanceGate } = await page('work-data-maintenance-gate.js'), { createBootFailure } = await page('boot-failure.js');
  const gate = createMaintenanceGate({ api, apiErrorInfo, t: i18n.t, pollMs: 1e9 }); t.after(() => gate.apply(null));     // its timer must not keep this process alive
  let loaded = 0, first = '/api/status';
  // The first step of bootData in app.js. When the switch was taken back a cheap route stands in for it: only that it is answered counts.
  const load = async () => { await boot.bootStep('refreshStatus · GET /api/status', () => api(first)); loaded += 1; };
  const boot = createBootFailure({ apiErrText, closedWhy: (error, again) => gate.noteStartFailure(error, again), bootData: load });
  await i18n.setLocale('zh-CN'); t.mock.method(console, 'error', () => {});

  const { job } = await api('/api/data-backup/jobs', { method: 'POST', body: JSON.stringify({ kind: 'switch', target }) }); assert.equal(job.kind, 'switch');
  const switched = await until(async () => { const now = await api('/api/data-backup/status'); return now.job.state !== 'running' && now; }, 'the switch does not end'); assert.equal(switched.restart?.reason, 'switched', JSON.stringify(switched.job.error));
  assert.deepEqual(boxes(), FREE, 'nobody has told this page yet');

  // What the server answers the page with. The browser test puts the same answer in by hand.
  await assert.rejects(api('/api/status'), error => { const info = apiErrorInfo(error); assert.deepEqual([error.status, info.code, info.message], [409, 'work_data_setup.busy', 'work_data_setup.busy']); return true; });
  for (const lang of ['zh-CN', 'en-US']) {
    await i18n.setLocale(lang); await load().catch(boot.renderBootFailure); const shown = await until(card, 'no card'), words = i18n.t('dataBackup.restart.switched', { target }) + ' ' + i18n.t('maintenance.composer.restartBrowser');
    assert.ok(words.includes(target)); assert.deepEqual(boxes(), [{ locked: true, says: words }, { locked: true, says: words }]);
    assert.deepEqual([shown.kind, shown.title, shown.lead, shown.reload], ['restart', i18n.t('bootFailure.restartTitle'), words, false], 'the card must not advise what cannot help'); assert.equal(document.getElementById('statusLine').textContent, shown.title);
    shown.close.onclick(); assert.equal(card(), null, 'the button that ends Ruyi is in the settings, below the card'); assert.ok(boxes().every(box => box.locked));
  }

  first = '/api/data-backup/status'; assert.equal((await api('/api/data-backup/undo-switch', { method: 'POST', body: '{}' })).ok, true); assert.equal(loaded, 0);
  const free = () => window.dispatchEvent(new CustomEvent('workdata:status', { detail: { maintenance: { phase: 'open' }, restart: null } }));     // as data-backup-settings.js sends it
  free(); assert.deepEqual(boxes(), FREE); await until(() => loaded, 'the page stays empty'); free(); await new Promise(setImmediate); assert.equal(loaded, 1, 'once is enough');
});

test('a start that fails for another reason, or while messages are taken in, keeps its card with "Reload" and is not tried in a circle', async t => {
  const { api, apiErrorInfo, apiErrText } = await page('net.js'), i18n = await page('i18n.js'), { createMaintenanceGate } = await page('work-data-maintenance-gate.js'), { createBootFailure } = await page('boot-failure.js');
  listeners.clear(); await i18n.setLocale('zh-CN'); t.mock.method(console, 'error', () => {});
  const refusal = code => Object.assign(Error(JSON.stringify({ ok: false, error: { code, params: {}, message: code } })), { status: 409 });
  const gate = createMaintenanceGate({ api, apiErrorInfo, t: i18n.t, pollMs: 1e9 }); t.after(() => gate.apply(null)); let tries = 0;
  for (const [code, asks] of [['config.read_degraded', 0], ['work_data_setup.busy', 1]]) {
    body.querySelector('.boot-failure')?.remove(); asked.length = 0;
    const boot = createBootFailure({ apiErrText, closedWhy: (error, again) => gate.noteStartFailure(error, again), bootData: async () => { tries += 1; throw refusal(code); } });
    boot.renderBootFailure(refusal(code)); const shown = await until(card, 'no card'); assert.deepEqual([shown.kind, shown.reload], ['step', true], code);
    await new Promise(resolve => setTimeout(resolve, 100)); assert.equal(asked.length, asks, code + ': ' + asked); assert.equal(tries, 0, 'nobody asked for another try'); assert.deepEqual(boxes(), FREE);
  }
});
