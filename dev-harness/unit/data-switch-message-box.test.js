'use strict';
// After a switch of the data nothing is taken in until Ruyi is opened again. The message boxes have to be locked then and say
// so, and they are free again when the switch is taken back. The program runs inside this test; the page part is the module
// of the page with an invented document. The real page is looked at in data-backup.browser.e2e.js.
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 切换-')), user = path.join(root, 'user'), usual = path.join(user, '.ruyi-workbench'), target = path.join(root, '恢复的数据'), PUBLIC = path.join(__dirname, '../../ruyi-workbench/app/public');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(user, usual));
delete process.env.RUYI_HOME; delete process.env.WIN_CLAUDE_WORKBENCH_HOME;     // a place that is set by hand cannot be switched here
for (const dir of [usual, target]) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'config.json'), '{}'); }
const app = require('../lib/server-internals').loadServerInternals(['paths', 'RUNTIME', 'ensureDirs', 'handleApi', 'sendError', 'WorkDataMaintenanceHooks', 'DataBackupHooks']);
const load = file => import('data:text/javascript;base64,' + fs.readFileSync(path.join(PUBLIC, 'js', file)).toString('base64')), TOKEN = 'synthetic-page-token'; let server;

before(async () => {
  assert.equal(path.resolve(app.paths.data).toLowerCase(), usual.toLowerCase(), 'the invented home is not used'); await app.ensureDirs();
  server = http.createServer((req, res) => { app.handleApi(req, res, new URL(req.url, 'http://x').pathname).catch(error => app.sendError(res, error)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); Object.assign(app.RUNTIME, { token: TOKEN, host: '127.0.0.1', port: server.address().port });
});
after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); const lease = app.WorkDataMaintenanceHooks.begin(); await lease.idle(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });

async function call(method, route, body) {
  const res = await fetch('http://127.0.0.1:' + app.RUNTIME.port + route, { method, headers: { 'x-wcw-token': TOKEN, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }), value = await res.json();
  return { status: res.status, value, code: value.error?.code || '' };
}
// What the page has: its two message boxes, each in its own area.
function page() {
  const make = () => ({ id: '', dataset: {}, disabled: false, hidden: false, textContent: '', children: [], setAttribute() {}, insertBefore(node) { this.children.unshift(node); return node; } });
  const areas = { '.composer': make(), '.steward-composer': make() }, boxes = { promptInput: '.composer', stewardComposerInput: '.steward-composer' };
  for (const [id, area] of Object.entries(boxes)) boxes[id] = Object.assign(make(), { id, closest: asked => asked === area ? areas[area] : null });
  const all = () => [...Object.values(boxes), ...Object.values(areas).flatMap(area => area.children)];
  return { doc: { getElementById: id => all().find(node => node.id === id) || null, createElement: make }, look: () => ['promptInput', 'stewardComposerInput'].map((id, at) => ({ locked: boxes[id].disabled, says: Object.values(areas)[at].children.filter(node => !node.hidden).map(node => node.textContent).join() })) };
}

test('after a switch both message boxes are locked and say that Ruyi has to be opened again; taking the switch back frees them', async t => {
  const { createMaintenanceGate, isMaintenanceFailureCode } = await load('work-data-maintenance-gate.js'), asked = [], brief = async () => (await call('GET', '/api/data-backup/status?brief=1')).value;
  const words = Object.fromEntries(['zh-CN', 'en-US'].map(lang => [lang, JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', lang + '.json'), 'utf8'))]));
  const sides = Object.entries(words).map(([lang, texts]) => { const { doc, look } = page(); return { lang, look, gate: createMaintenanceGate({ doc, win: null, pollMs: 1e9, apiErrorInfo: error => error, t: (key, params = {}) => { assert.ok(texts[key], lang + ' has no ' + key); return texts[key].replace(/{{(\w+)}}/g, (all, name) => params[name] ?? all); },
    api: async route => { asked.push(route); const { status, value } = await call('GET', route); if (status !== 200) throw Error('HTTP ' + status); return value; } }) }; });
  t.after(() => { for (const { gate } of sides) gate.apply(null); });     // its timer must not keep this process alive

  const calm = await brief(); assert.deepEqual([calm.maintenance, calm.job, calm.restart], [{ phase: 'open', accepting: true }, null, null]); assert.equal('place' in calm, false, 'the short answer looks at the disk');
  for (const { gate, look } of sides) { assert.equal(await gate.check(), null); assert.deepEqual(look(), [{ locked: false, says: '' }, { locked: false, says: '' }]); }

  const begun = await call('POST', '/api/data-backup/jobs', { kind: 'switch', target }); assert.equal(begun.status, 202, JSON.stringify(begun.value)); let now;
  for (const end = Date.now() + 60000; (now = await brief()).job.state === 'running' && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(now.job.state, 'done', JSON.stringify(now.job.error)); assert.deepEqual(now.restart, { reason: 'switched', target, variable: '', desktop: false }); assert.equal(now.maintenance.accepting, false); assert.notEqual(now.maintenance.phase, 'open');
  assert.deepEqual((await call('GET', '/api/data-backup/status')).value.restart, now.restart, 'the settings page and the message box are told the same');

  // Somebody sends a message now: it is refused, and by that the page finds out.
  const refused = await call('POST', '/api/chat/say', { sessionId: 'sess_synthetic', message: 'los', whenIdle: 'stream' }); assert.equal(refused.status, 409); assert.ok(isMaintenanceFailureCode(refused.code), 'the page does not know why: ' + refused.code);
  for (const { lang, gate, look } of sides) {
    assert.equal(gate.noteFailure({ code: refused.code, message: '' }), true); await gate.check();
    for (const box of look()) { assert.equal(box.locked, true, lang); assert.ok(box.says.includes(target), box.says); assert.match(box.says, lang === 'zh-CN' ? /重新打开如意后生效.*退出如意/ : /when Ruyi is opened again.*Quit Ruyi/); assert.doesNotMatch(box.says, /{{|undefined|自动恢复|comes back/); }
  }
  assert.deepEqual([...new Set(asked)], ['/api/data-backup/status?brief=1'], 'the box asks a route that goes with the old encryption');

  const back = await call('POST', '/api/data-backup/undo-switch', {}); assert.equal(back.status, 200, JSON.stringify(back.value)); assert.deepEqual((({ maintenance, restart }) => ({ maintenance, restart }))(await brief()), { maintenance: { phase: 'open', accepting: true }, restart: null });
  for (const { gate, look } of sides) { assert.equal(await gate.check(), null); assert.deepEqual(look(), [{ locked: false, says: '' }, { locked: false, says: '' }]); }
});
