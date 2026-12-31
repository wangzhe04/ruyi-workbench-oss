'use strict';
// 165 point 107: a role whose ID is written in Chinese was thrown away with its text, and the page said "saved".
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-role-id-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, desktopMcp: { enabled: false, autodetect: false } }));
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['handleApi', 'sendError', 'RUNTIME', 'readConfig', 'getAgentRoleLibrary', 'normalizeAgentRole', 'normalizeAgentWorkflow', 'bridgedToolFunctionName']);

test('107: a role named in Chinese is saved with its text, for everything and for one project, and keeps its ID', async () => {
  app.RUNTIME.token = 't';
  const server = http.createServer((req, res) => { app.handleApi(req, res, req.url.split('?')[0]).catch(error => app.sendError(res, error)); });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); Object.assign(app.RUNTIME, { host: '127.0.0.1', port: server.address().port });
  const call = async (method, url, body) => (await fetch('http://127.0.0.1:' + server.address().port + url, { method, headers: { 'content-type': 'application/json', 'x-wcw-token': 't' }, body: body && JSON.stringify(body) })).json();
  const mine = [{ id: '审稿人', label: '审稿人', prompt: '逐句核对数字' }, { id: '翻译', prompt: '译成英文' }, { id: 'My Role', prompt: 'x' }, { id: '校对v2', prompt: '校对' }, { id: '翻译v2', prompt: '翻译' }];
  try {
    for (const scope of ['global', 'project']) {
      const saved = await call('POST', '/api/agent-roles', { scope, cwd: root, roles: mine }); assert.equal(saved.ok, true);
      const list = (await call('GET', '/api/agent-roles?edit=1&cwd=' + encodeURIComponent(root)))[scope + 'Roles'];
      assert.deepEqual(list.map(role => [role.label, role.prompt]), [['审稿人', '逐句核对数字'], ['翻译', '译成英文'], ['my-role', 'x'], ['校对v2', '校对'], ['翻译v2', '翻译']], scope);
      assert.ok(list.every(role => /^[a-z0-9_-]+$/.test(role.id)), 'it is also the name of a file'); assert.equal(new Set(list.map(role => role.id)).size, 5);
      assert.deepEqual(list.map(role => app.normalizeAgentRole(role).id), list.map(role => role.id), 'the same after it is read again');
    }
    assert.equal(app.normalizeAgentRole({ id: 'v2', label: '校对v2' }).id, 'v2', 'what is stored already keeps its ID');
    for (const scope of ['global', 'project']) {
      const twice = await call('POST', '/api/agent-roles', { scope, cwd: root, roles: [{ id: 'C++', prompt: 'a' }, { id: 'c', label: '写 C 的', prompt: 'b' }] });
      assert.equal(twice.ok, false, scope); assert.equal(twice.error.code, 'agent_roles.same_id'); assert.deepEqual([twice.error.params.one, twice.error.params.other], ['c (C++)', '写 C 的 (c)']);
      assert.equal((await call('GET', '/api/agent-roles?edit=1&cwd=' + encodeURIComponent(root)))[scope + 'Roles'].length, 5, 'what was there is still there');
    }
    assert.ok((await app.getAgentRoleLibrary(root, await app.readConfig())).some(role => role.prompt === '逐句核对数字'), 'helpers can be given this role');
    for (const scope of ['global', 'project']) {
      const many = await call('POST', '/api/agent-roles', { scope, cwd: root, roles: Array.from({ length: 33 }, (_, i) => ({ id: 'r' + i, prompt: 'x' })) }); assert.equal(many.ok, true, 'as many as somebody wants');
      assert.equal((await call('GET', '/api/agent-roles?edit=1&cwd=' + encodeURIComponent(root)))[scope + 'Roles'].length, 33, 'all of them are there');
    }
  } finally { server.closeAllConnections(); server.close(); }
});

test('107: the same for workflows, and for the tools of a connector that are named in Chinese', () => {
  const flow = id => app.normalizeAgentWorkflow({ id, title: 't', nodes: [{ id: 'a', task: 'x' }] }), ids = ['校对v2', '翻译v2', '审稿流程'].map(id => flow(id).id);
  assert.equal(new Set(ids).size, 3); assert.ok(ids.every(id => /^[a-z0-9_-]{1,64}$/.test(id))); assert.deepEqual(ids.map(id => flow(id).id), ids); assert.equal(flow('My Flow').id, 'my-flow');
  const cut = flow('a'.repeat(63) + '-b').id; assert.equal(flow(cut).id, cut, 'an ID that was cut to its length stays the same');
  const tool = name => app.bridgedToolFunctionName('mine', name), names = [tool('查询'), tool('删除'), tool('查询' + '很'.repeat(80))];
  assert.equal(new Set(names).size, 3, 'the second one is not lost behind the first'); assert.ok(names.every(name => /^[a-zA-Z0-9_-]{1,64}$/.test(name))); assert.equal(tool('get.it now'), 'mine__get_it_now');
  assert.equal(app.normalizeAgentRole({ id: '校对v2', prompt: 'x' }, { source: 'claude-project' }).id, 'v2', 'a role of Claude Code is called by its own name');
  assert.equal(app.normalizeAgentRole({ id: '校对', prompt: 'x' }, { source: 'claude-project' }), null);
});
