'use strict';
// 165 point 107: a role whose ID is written in Chinese was thrown away with its text, and the page said "saved".
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-role-id-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, desktopMcp: { enabled: false, autodetect: false } }));
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['handleApi', 'sendError', 'RUNTIME', 'readConfig', 'getAgentRoleLibrary', 'normalizeAgentRole']);

test('107: a role named in Chinese is saved with its text, for everything and for one project, and keeps its ID', async () => {
  app.RUNTIME.token = 't';
  const server = http.createServer((req, res) => { app.handleApi(req, res, req.url.split('?')[0]).catch(error => app.sendError(res, error)); });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); Object.assign(app.RUNTIME, { host: '127.0.0.1', port: server.address().port });
  const call = async (method, url, body) => (await fetch('http://127.0.0.1:' + server.address().port + url, { method, headers: { 'content-type': 'application/json', 'x-wcw-token': 't' }, body: body && JSON.stringify(body) })).json();
  const mine = [{ id: '审稿人', label: '审稿人', prompt: '逐句核对数字' }, { id: '翻译', prompt: '译成英文' }, { id: 'My Role', prompt: 'x' }];
  try {
    for (const scope of ['global', 'project']) {
      const saved = await call('POST', '/api/agent-roles', { scope, cwd: root, roles: mine }); assert.equal(saved.ok, true);
      const list = (await call('GET', '/api/agent-roles?edit=1&cwd=' + encodeURIComponent(root)))[scope + 'Roles'];
      assert.deepEqual(list.map(role => [role.label, role.prompt]), [['审稿人', '逐句核对数字'], ['翻译', '译成英文'], ['my-role', 'x']], scope);
      assert.ok(list.every(role => /^[a-z0-9_-]+$/.test(role.id)), 'it is also the name of a file'); assert.equal(new Set(list.map(role => role.id)).size, 3);
      assert.deepEqual(list.map(role => app.normalizeAgentRole(role).id), list.map(role => role.id), 'the same after it is read again');
    }
    assert.ok((await app.getAgentRoleLibrary(root, await app.readConfig())).some(role => role.prompt === '逐句核对数字'), 'helpers can be given this role');
  } finally { server.closeAllConnections(); server.close(); }
});
