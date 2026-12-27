'use strict';
// 165 points 143 and 144: a remote connector was started again. Every call that was under way finds its way back, not only the first; and "Test again"
// really asks again instead of repeating the error of a minute ago.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-connector-back-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['McpHttpClient', 'buildMcpConnectorInventory', 'normalizeConfig', 'killAllMcpClients']);
// A connector over HTTP that numbers its sessions. `restart` forgets them; `together` holds the calls back until so many have come.
async function connector() {
  const state = { session: '', starts: 0, calls: 0, together: 1, held: [] };
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', () => {
      if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
      const { id, method, params } = JSON.parse(body || '{}'), say = (result, more = {}) => { res.writeHead(200, { 'content-type': 'application/json', ...more }); res.end(JSON.stringify({ jsonrpc: '2.0', id, result })); };
      if (method === 'initialize') { state.session = 's' + ++state.starts; return say({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'x', version: '1' } }, { 'mcp-session-id': state.session }); }
      const answer = () => { if (req.headers['mcp-session-id'] !== state.session) { res.writeHead(404); return res.end('no such session'); }
        if (id === undefined) { res.writeHead(202); return res.end(); } if (method === 'tools/list') return say({ tools: [{ name: 'echo', inputSchema: { type: 'object' } }] }); state.calls++; say({ content: [{ type: 'text', text: 'said ' + params.arguments.n }] }); };
      if (method !== 'tools/call') return answer(); state.held.push(answer); if (state.held.length >= state.together) { state.together = 1; for (const go of state.held.splice(0)) go(); }
    });
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); return { state, url: `http://127.0.0.1:${server.address().port}/mcp`, port: server.address().port, close: () => { server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}

test('144: three calls at the same time after a restart of the connector: all three are answered, with one handshake', async () => {
  const remote = await connector(), client = new app.McpHttpClient({ id: 'r', transport: 'http', url: remote.url });
  try {
    await client.start(); const before = remote.state.starts; remote.state.session = 'forgotten'; remote.state.together = 3;
    const said = await Promise.all([1, 2, 3].map(n => client.callTool('echo', { n })));
    assert.deepEqual(said.map((row, i) => [row.ok !== false, JSON.stringify(row).includes('said ' + (i + 1))]), [[true, true], [true, true], [true, true]], JSON.stringify(said).slice(0, 400));
    assert.equal(remote.state.starts - before, 1); assert.equal(remote.state.calls, 3, 'none of them is carried out twice');
  } finally { client.kill(); await remote.close(); }
});

test('143: "Test again" within a minute of a failure asks the connector', async () => {
  const first = await connector(); await first.close();
  const config = app.normalizeConfig({ configSchema: 9, externalMcpServers: [{ id: 'mine', label: 'Mine', enabled: true, transport: 'http', url: first.url }], desktopMcp: { enabled: false } }).config;
  const look = async () => (await app.buildMcpConnectorInventory(config, { probe: true, probeTimeoutMs: 8000 })).find(row => row.id === 'mine').health;
  assert.notEqual((await look()).status, 'ok'); const again = http.createServer((req, res) => { res.writeHead(500); res.end(); }); let asked = 0; again.on('request', () => { asked++; });
  await new Promise(done => again.listen(first.port, '127.0.0.1', done));
  try { await look(); assert.ok(asked > 0, 'it was asked again'); } finally { app.killAllMcpClients(); again.closeAllConnections(); again.close(); }
});

for (const cancel of [false, true]) test('shared recovery covers arrivals during initialize, cancel first = ' + cancel, async () => {
  const client = new app.McpHttpClient({ id: 'r', transport: 'http' }), controller = new AbortController();
  let opened, release, starts = 0;
  const opening = new Promise(resolve => { opened = resolve; }), paused = new Promise(resolve => { release = resolve; });
  client._sessionId = 'old';
  client._initialize = async (ms, signal) => {
    starts++; opened(); await paused;
    if (signal?.aborted) throw Object.assign(new Error('cancelled'), { mcpAborted: true });
    client._sessionId = 'new'; return { protocolVersion: '2025-03-26' };
  };
  client._request = async (verb, url, { id }) => client._sessionId === 'new'
    ? { status: 200, messages: [{ id, result: 'ok' }] } : { status: 404, messages: [] };
  const ask = signal => client._rpcHttp('tools/list', {}, 5000, { signal }).catch(e => e.mcpAborted ? 'stopped' : e.message);
  const a = ask(controller.signal), b = ask(); await opening;
  const c = ask(); if (cancel) controller.abort(); release();
  assert.deepEqual(await Promise.all([a, b, c]), [cancel ? 'stopped' : 'ok', 'ok', 'ok']);
  assert.equal(starts, 1); assert.equal(client.dead, false);
});
