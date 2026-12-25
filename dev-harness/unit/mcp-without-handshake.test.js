'use strict';
// MCP 2026-07-28 has no handshake and no session (04l). Real clients of the built server.js against a strict fake server
// (lib/fake-mcp-remote.js), over HTTP and as a local program. What must hold:
//   - a server of the old way gets the bytes it always got; once it has accepted the handshake it meets no message it does not know;
//   - no call is carried out twice, and one refused call never takes the running calls of others away;
//   - a server that only speaks the new way can be used; one that is even newer is named with both versions;
//   - a wrong key, silence and a server in trouble are not asked twice.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-mcp-new-')), data = path.join(root, 'data');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, privacyModeV1: 'off', providers: [], externalMcpServers: [], includeWorkbenchMcp: false,
  autoImportClaudeCodeMcp: false, autoImportKimiCodeMcp: false, enableMcpDropIn: false, desktopMcp: { enabled: false, autodetect: false }, schedulerEnabledV1: false, stewardEnabledV1: false }));
const { startFakeMcp, META, NEW, no, say, words } = require('../lib/fake-mcp-remote');
const LIMIT = 'const MCP_CALL_LIMIT_MS = 1800000;';
const app = require('../lib/server-internals').loadServerInternals(['McpProtocol', 'McpHttpClient', 'McpStdioClient', 'ManagedMcp', 'VERSION', 'mcpEventReader', 'mcpClients',
  'killAllMcpClients', 'probeMcpConnector', 'mutateConfig', 'readConfig', 'getBridgedClient', 'flushWorkbenchLogs'], {
  transform(source) { assert.ok(source.includes(LIMIT)); return source.replace(LIMIT, 'const MCP_CALL_LIMIT_MS = 2500;'); },   // half an hour is too long for a test
});
const FAKE = path.join(__dirname, '../lib/fake-mcp-remote.js');
after(async () => {
  app.killAllMcpClients();
  try { await app.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the folder of a program that is still ending */ }
});

async function remote(t, options, entry = {}) {
  const server = await startFakeMcp(options), client = new app.McpHttpClient({ id: 'r', transport: 'http', url: server.url, ...entry });
  t.after(async () => { client.kill(); await server.close(); });
  return { server, client };
}
const methods = server => server.calls.map(row => row.method);
const asked = server => methods(server).filter(name => !name.startsWith('notifications/'));   // a message without an answer may arrive late
const until = async (what, ms = 3000) => { const end = Date.now() + ms; while (!what()) { if (Date.now() > end) assert.fail('waited in vain: ' + what); await new Promise(r => setTimeout(r, 20)); } };

test('an old remote server gets what it always got, byte for byte', async t => {
  const { server, client } = await remote(t, { speaks: 'old' });
  await client.start();
  assert.deepEqual(await client.callTool('echo', { message: 'hi' }), { ok: true, tool: 'echo', got: { message: 'hi' } });
  await until(() => server.calls.length === 4);
  assert.deepEqual(asked(server), ['initialize', 'tools/list', 'tools/call'], 'in this order');
  const about = `{"name":"ruyi","version":"${app.VERSION}"}`;
  assert.deepEqual(server.calls.map(row => row.raw).sort(), [
    `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":${about}}}`,
    '{"jsonrpc":"2.0","method":"notifications/initialized","params":{}}',
    '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}',
    '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"echo","arguments":{"message":"hi"}}}',
  ].sort());
  for (const row of server.calls) {
    const ours = Object.keys(row.headers).filter(name => name.startsWith('mcp-'));
    assert.deepEqual(ours, row.method === 'initialize' ? [] : ['mcp-session-id'], row.method);
  }
});

test('an old local program gets what it always got, byte for byte', async () => {
  const log = path.join(root, 'old.ndjson'), client = new app.McpStdioClient({ id: 'l', command: process.execPath, args: [FAKE, 'old'], env: { FAKE_MCP_LOG: log } });
  await client.start();
  try {
    assert.deepEqual(await client.callTool('echo', { message: 'hi' }), { ok: true, tool: 'echo', got: { message: 'hi' } });
    assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), [
      `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"ruyi","version":"${app.VERSION}"}}}`,
      '{"jsonrpc":"2.0","method":"notifications/initialized","params":{}}',
      '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}',
      '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"echo","arguments":{"message":"hi"}}}',
    ]);
  } finally { client.kill(); }
});

test('a server that only speaks the new way: found after the refused handshake, listed over two pages, called', async t => {
  const { server, client } = await remote(t, { speaks: 'new' });
  server.rule = msg => msg.method === 'initialize' ? { ...no(msg.id, 400, -32602, 'params._meta must be an object'), session: 'stray' } : undefined;   // a number with a refusal means nothing
  await client.start();
  assert.deepEqual(methods(server), ['initialize', 'server/discover', 'tools/list', 'tools/list']);
  assert.equal(server.calls[0].status, 400);
  assert.deepEqual([client.protocolVersion, client.serverInfo.name, client.capabilities.resources.subscribe], [NEW, 'fake-new', false]);
  const names = client.tools.map(tool => tool.name);
  assert.ok(names.includes('echo') && names.includes('名字'));
  assert.ok(!names.includes('unusable'), 'a tool with an invalid mark is left out');
  assert.deepEqual(client.toolsLeftOut, ['unusable']);
  assert.deepEqual(await client.callTool('echo', { message: 'hi' }), { ok: true, tool: 'echo', got: { message: 'hi' } });
  assert.equal((await client.callTool('名字', {})).ok, true);
  for (const row of server.calls.slice(1)) {
    assert.deepEqual(row.params._meta, { [META + 'protocolVersion']: NEW, [META + 'clientCapabilities']: {}, [META + 'clientInfo']: { name: 'ruyi', version: app.VERSION } });
    assert.equal(row.headers['mcp-session-id'], undefined);
  }
  assert.ok(!methods(server).some(name => String(name).startsWith('notifications/')), 'no message without an answer');
});

test('marked arguments stand in the header too, also nested ones and words outside of ASCII', async t => {
  const { server, client } = await remote(t, { speaks: 'new' });
  await client.start();
  const place = async (args, wanted) => {
    const result = await client.callTool('find', args);
    assert.equal(result.ok, true, JSON.stringify(result));   // the server compares header and body itself
    const sent = server.calls.at(-1).headers;
    assert.deepEqual(['mcp-param-place', 'mcp-param-open', 'mcp-param-limit'].map(name => sent[name]), wanted);
  };
  await place({ place: 'Paris', open: false, filter: { limit: 7 } }, ['Paris', 'false', '7']);
  await place({ place: '北京' }, ['=?base64?' + Buffer.from('北京').toString('base64') + '?=', undefined, undefined]);
  await place({ place: ' a\r\nX-Evil: 1' }, ['=?base64?' + Buffer.from(' a\r\nX-Evil: 1').toString('base64') + '?=', undefined, undefined]);
  await place({ place: '=?base64?eA==?=' }, ['=?base64?' + Buffer.from('=?base64?eA==?=').toString('base64') + '?=', undefined, undefined]);
  await place({ place: 'two words' }, ['two words', undefined, undefined]);
  await place({ place: '' }, ['', undefined, undefined]);
  await place({}, [undefined, undefined, undefined]);
});

test('the headers of the new way win over the ones the user configured', async t => {
  const { server, client } = await remote(t, { speaks: 'new' }, { headers: { 'mcp-protocol-version': '2025-03-26', 'mcp-name': 'x', Authorization: 'Bearer k' } });
  await client.start();
  assert.equal((await client.callTool('echo', { message: '1' })).ok, true);
  assert.deepEqual([server.calls.at(-1).headers['mcp-protocol-version'], server.calls.at(-1).headers.authorization], [NEW, 'Bearer k']);
});

test('a local program that only speaks the new way', async () => {
  const log = path.join(root, 'new.ndjson'), client = new app.McpStdioClient({ id: 'n', command: process.execPath, args: [FAKE, 'new'], env: { FAKE_MCP_LOG: log } });
  await client.start();
  try {
    assert.equal(client.protocolVersion, NEW);
    assert.ok(client.tools.some(tool => tool.name === 'unusable'), 'marks only matter where there are headers');
    assert.deepEqual(await client.callTool('echo', { message: 'hi' }), { ok: true, tool: 'echo', got: { message: 'hi' } });
    client._heardAt = 0;
    assert.equal(await client._endIfSilent(10000), false, 'asked whether it is alive, it answers');
    const rows = fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(rows.map(row => row.method), ['initialize', 'server/discover', 'tools/list', 'tools/list', 'tools/call', 'server/discover']);
    assert.ok(rows.slice(1).every(row => row.params._meta[META + 'protocolVersion'] === NEW));
    const sent = [], stdin = client.child.stdin, write = stdin.write;
    stdin.write = function (bytes, ...rest) { sent.push(JSON.parse(bytes)); return write.call(this, bytes, ...rest); };
    const late = await client.callTool('silent', {}, 1000);
    assert.match(late.error, /timed out after 1s/);
    assert.deepEqual(sent.map(row => row.method), ['tools/call', 'notifications/cancelled'], 'over a pipe the message stays');
  } finally { client.kill(); }
});

test('a server that speaks both is spoken to in the old way', async t => {
  const { server, client } = await remote(t, { speaks: 'both' });
  await client.start();
  assert.equal((await client.callTool('echo', {})).ok, true);
  assert.ok(!methods(server).includes('server/discover'));
  assert.equal(client.protocolVersion, '2025-03-26');
});

test('a server that is even newer: the message names both versions', async t => {
  const { client } = await remote(t, { speaks: 'later' });
  await assert.rejects(client.start(), error => /2027-03-30/.test(error.message) && error.message.includes(NEW) && /handshake failed/.test(error.message));
  const health = await app.probeMcpConnector({ id: 'later', transport: 'http', url: client.url }, { timeoutMs: 5000 });
  assert.deepEqual([health.status, health.category], ['failed', 'version'], 'and not: maybe no MCP service');
});

test('a wrong key, a server in trouble and silence are not asked a second time', async t => {
  for (const [options, wanted] of [[{ bare: 401 }, /状态 401/], [{ bare: 403 }, /状态 403/], [{ bare: 429 }, /状态 429/], [{ bare: 500 }, /状态 500/], [{ bare: 502 }, /状态 502/], [{ mute: true }, /timed out/]]) {
    const { server, client } = await remote(t, options, { startupTimeoutMs: options.mute ? 1000 : 10000 });
    await assert.rejects(client.start(), wanted);
    assert.deepEqual(methods(server), ['initialize'], JSON.stringify(options));
  }
  // Refused, and not a server of the new way either: the user reads the answer to the handshake, as before.
  const { server, client } = await remote(t, { bare: 404 });
  await assert.rejects(client.start(), /remote mcp handshake failed: mcp http: 响应中无匹配 id\(状态 404\)/);
  assert.deepEqual(methods(server), ['initialize', 'server/discover']);
});

test('the server becomes new, and old again, while we are connected', async t => {
  const { server, client } = await remote(t, { speaks: 'old' });
  await client.start();
  server.speaks = 'new'; server.calls.length = 0;
  assert.equal((await client.callTool('echo', { message: '1' })).ok, true, 'the refused call was not carried out, so it is sent again');
  assert.deepEqual(asked(server), ['tools/call', 'tools/list', 'initialize', 'server/discover', 'tools/call'], 'asked in the old way first, whether that still works');
  server.speaks = 'old';
  const lost = await client.callTool('echo', { message: '2' });
  assert.equal(lost.ok, false); assert.match(lost.error, /服务换了协议版本/);
  assert.equal(client.dead, false, 'the calls of others go on');
  assert.deepEqual(await client.callTool('echo', { message: '3' }), { ok: true, tool: 'echo', got: { message: '3' } });
  assert.equal(client.protocolVersion, '2025-03-26');
  server.speaks = 'later'; client._fitsUntil = 0;
  assert.match((await client.callTool('echo', {})).error, /2027-03-30/);
});

test('several calls while the server becomes new: one question for all of them, and every call is carried out once', async t => {
  const { server, client } = await remote(t, { speaks: 'old' });
  await client.start();
  server.speaks = 'new'; server.calls.length = 0;
  const all = await Promise.all([1, 2, 3, 4].map(n => client.callTool('echo', { message: 'm' + n })));
  assert.deepEqual(all.map(result => result.got?.message), ['m1', 'm2', 'm3', 'm4']);
  assert.equal(methods(server).filter(name => name === 'server/discover').length, 1);
  const done = server.calls.filter(row => row.method === 'tools/call' && row.status === 200).map(row => row.params.arguments.message);
  assert.deepEqual(done.sort(), ['m1', 'm2', 'm3', 'm4']);
});

test('invalid arguments are no reason to change the way, also at a server that speaks both, and the call is not repeated', async t => {
  for (const speaks of ['old', 'both']) {
    const { server, client } = await remote(t, { speaks });
    await client.start();
    server.calls.length = 0;
    for (let i = 0; i < 3; i++) assert.deepEqual(await client.callTool('fails', {}), { ok: false, error: 'Invalid arguments' });
    assert.deepEqual(asked(server), ['tools/call', 'tools/list', 'tools/call', 'tools/call'], speaks + ': one question that every server knows, then none for a minute');
    assert.equal((await client.callTool('echo', {})).ok, true);
    assert.deepEqual([client.dead, client.protocolVersion], [false, '2025-03-26']);
  }
});

test('one refused call leaves the running calls of others alone', async t => {
  const server = await startFakeMcp({ speaks: 'new' });
  t.after(async () => { app.killAllMcpClients(); await server.close(); });
  await app.mutateConfig(config => Object.assign(config, { externalMcpServers: [{ id: 'shared', enabled: true, transport: 'http', url: server.url }] }));
  const config = await app.readConfig();
  let answer = null;
  server.rule = msg => msg.params?.arguments?.long ? new Promise(resolve => { answer = resolve; }) : msg.params?.arguments?.status ? { status: msg.params.arguments.status, body: msg.params.arguments.body } : undefined;
  const turn = (id, work) => app.ManagedMcp.runTurn({ sessionId: id }, async () => work(await app.getBridgedClient('shared', config)));
  const paid = turn('sess_a', client => client.callTool('echo', { long: true }));
  await until(() => answer);
  for (const status of [400, 404, 405, 409, 413, 422, 431]) {
    const refused = await turn('sess_b', client => client.callTool('echo', { status }));
    assert.deepEqual([refused.ok, new RegExp('状态 ' + status).test(refused.error)], [false, true], JSON.stringify(refused));
  }
  for (const code of [-32000, -32002, -32022]) assert.match((await turn('sess_b', client => { client._fitsUntil = 0; return client.callTool('echo', { status: 400, body: no(null, 400, code, 'its own trouble').body }); })).error, /its own trouble/);
  const row = server.calls.find(call => call.params?.arguments?.long);
  answer({ status: 200, body: say(row.id, { resultType: 'complete', ...words('the paid result') }) });
  assert.deepEqual(await paid, { ok: true, text: 'the paid result' });
});

test('a turn whose server becomes new: the checks before sending run for the second time too', async t => {
  const server = await startFakeMcp({ speaks: 'old' });
  t.after(async () => { app.killAllMcpClients(); await server.close(); });
  await app.mutateConfig(config => Object.assign(config, { externalMcpServers: [{ id: 'turns', enabled: true, transport: 'http', url: server.url }] }));
  const config = await app.readConfig();
  await app.ManagedMcp.runTurn({ sessionId: 'sess_c' }, async () => {
    const client = await app.getBridgedClient('turns', config), request = client._request, checked = [];
    client._request = function (method, url, payload, ms, headers, options) {
      if (payload.method === 'tools/call') checked.push(typeof options.managedAssert);
      return request.call(this, method, url, payload, ms, headers, options);
    };
    server.speaks = 'new';
    assert.equal((await client.callTool('echo', { message: 'x' })).ok, true);
    assert.deepEqual(checked, ['function', 'function']);
  });
});

test('the question itself fails: the call is not repeated, the session stays, and nobody loses the connection', async t => {
  for (const trouble of [msg => no(msg.id, 200, -32603, 'out of order'), msg => no(msg.id, 503, -32603, 'out of order'), () => ({ status: 404 })]) {
    const { server, client } = await remote(t, { speaks: 'old' });
    await client.start();
    const session = client._sessionId;
    server.calls.length = 0;
    server.rule = msg => msg.method === 'tools/list' ? trouble(msg) : ['initialize', 'server/discover'].includes(msg.method) ? { status: 404 } : undefined;
    assert.deepEqual(await client.callTool('fails', {}), { ok: false, error: 'Invalid arguments' });
    assert.equal(asked(server).filter(name => name === 'tools/call').length, 1);
    assert.deepEqual([client.dead, client._sessionId], [false, session]);
    if (server.calls.some(row => row.method === 'tools/list' && row.status !== 404)) assert.ok(!asked(server).includes('initialize'), 'a server in trouble has not changed its version');
    server.rule = undefined;
    assert.equal((await client.callTool('echo', {})).ok, true);
  }
  // The question is refused and the old handshake works again: still the old way, so nothing is sent a second time.
  const { server, client } = await remote(t, { speaks: 'old' });
  await client.start();
  server.calls.length = 0;
  server.rule = msg => msg.method === 'tools/list' ? no(msg.id, 400, -32600, 'not now') : undefined;
  assert.deepEqual(await client.callTool('fails', {}), { ok: false, error: 'Invalid arguments' });
  assert.deepEqual(asked(server), ['tools/call', 'tools/list', 'initialize']);
});

test('a turn that watches a resource ends while the server became new: the connection stays for the others', async t => {
  const server = await startFakeMcp({ speaks: 'old' });
  t.after(async () => { app.killAllMcpClients(); await server.close(); });
  const old = { 'resources/list': { resources: [{ uri: 'note://one', name: 'one' }] }, 'resources/read': { contents: [{ uri: 'note://one', text: 'the note' }] }, 'resources/subscribe': {} };
  server.rule = msg => msg.method === 'initialize' && server.speaks === 'old' ? { status: 200, session: 'session-1', body: say(msg.id, { protocolVersion: '2025-03-26', capabilities: { resources: { subscribe: true } } }) }
    : server.speaks === 'old' && old[msg.method] ? { status: 200, body: say(msg.id, old[msg.method]) } : undefined;
  await app.mutateConfig(config => Object.assign(config, { externalMcpServers: [{ id: 'watch', enabled: true, transport: 'http', url: server.url }] }));
  const config = await app.readConfig();
  let client;
  await app.ManagedMcp.runTurn({ sessionId: 'sess_d' }, async () => {
    client = await app.getBridgedClient('watch', config);
    const listed = await app.ManagedMcp.resource({ serverId: 'watch', operation: 'list' }, {});
    assert.equal((await app.ManagedMcp.resource({ serverId: 'watch', operation: 'read', resourceId: listed.resources[0].resourceId }, {})).ok, true);
    assert.ok(asked(server).includes('resources/subscribe'));
    server.speaks = 'new';
    assert.equal((await client.callTool('echo', {})).ok, true);
  });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(client.dead, false);
  assert.ok(!asked(server).includes('resources/unsubscribe'), 'and the address of the resource does not go to the changed connection');
});

test('stopping a call that waits for the question whether the server has changed', async t => {
  const { server, client } = await remote(t, { speaks: 'old' });
  await client.start();
  server.rule = msg => msg.method === 'tools/list' ? null : undefined;
  const stop = new AbortController(), at = Date.now(), call = client.callTool('fails', {}, 20000, { signal: stop.signal });
  await until(() => asked(server).length === 4);   // handshake, list, the call, and the question
  stop.abort();
  assert.equal((await call).steerInterrupted, true);
  assert.ok(Date.now() - at < 5000);
});

test('an error of a tool that has run is not taken for refused headers', async t => {
  const { server, client } = await remote(t, { speaks: 'new' });
  await client.start();
  server.calls.length = 0;
  server.rule = msg => {
    if (msg.method !== 'tools/call') return undefined;
    // From now on the list would ask for a header, so only the status says that this call has been carried out.
    server.tools = [{ name: 'echo', inputSchema: { type: 'object', properties: { message: { type: 'string', 'x-mcp-header': 'Message' } } } }];
    return { status: 200, body: no(msg.id, 200, -32020, 'written, then failed').body };
  };
  assert.deepEqual(await client.callTool('echo', { message: 'x' }), { ok: false, error: 'written, then failed' });
  assert.deepEqual(asked(server), ['tools/call']);
  server.rule = msg => msg.method === 'tools/call' ? no(msg.id, 400, -32020, 'headers differ') : undefined;
  assert.deepEqual(await client.callTool('echo', {}), { ok: false, error: 'headers differ' });
  assert.equal(methods(server).filter(name => name === 'tools/call').length, 2, 'sent again only if the headers change');
});

test('the server wants another header than the list said: the list is read again, then the call goes once more', async t => {
  const { server, client } = await remote(t, { speaks: 'new' });
  await client.start();
  server.tools = [{ name: 'echo', inputSchema: { type: 'object', properties: { message: { type: 'string', 'x-mcp-header': 'Message' } } } }];
  server.calls.length = 0;
  assert.equal((await client.callTool('echo', { message: 'hi' })).ok, true);
  assert.deepEqual(methods(server), ['tools/call', 'tools/list', 'tools/list', 'tools/call']);
  assert.equal(server.calls.at(-1).headers['mcp-param-message'], 'hi');
});

test('the answer is taken as soon as it is there; closing the connection is how a call is stopped', { timeout: 60000 }, async t => {
  const { server, client } = await remote(t, { speaks: 'new' });
  await client.start();
  let at = Date.now();
  assert.deepEqual(await client.callTool('open', {}, 20000), { ok: true, text: 'still here' });
  assert.ok(Date.now() - at < 5000, 'did not wait for the server to hang up');
  await until(() => server.calls.at(-1).closed);

  const stop = new AbortController(), stopped = client.callTool('silent', {}, 20000, { signal: stop.signal });
  await until(() => server.calls.at(-1).params?.name === 'silent');
  stop.abort();
  assert.equal((await stopped).steerInterrupted, true);
  await until(() => server.calls.at(-1).closed);

  assert.match((await client.callTool('silent', {}, 1000)).error, /timed out after 1s/);
  await until(() => server.calls.at(-1).closed);
  at = Date.now();
  assert.match((await client.callTool('busy', {}, 1500)).error, /timed out/, 'progress keeps a call alive, but not for ever');
  assert.ok(Date.now() - at >= 2000, 'progress did keep it alive for a while');
  assert.equal(client.dead, false, 'the others go on using it');
  assert.equal((await client.callTool('echo', {})).ok, true);
  assert.ok(!methods(server).includes('notifications/cancelled'));
});

test('the old way: a server that answers and leaves its stream open holds nobody up, and one that never answers not for ever', { timeout: 60000 }, async t => {
  const { server, client } = await remote(t, { speaks: 'old' });
  // What the server says after the handshake comes in a stream. `after`: what it does with the stream then.
  let after = { chatty: true }, answers = true;
  server.rule = (msg, headers) => {
    if (msg.id === undefined || headers['mcp-session-id'] !== 'session-1') return undefined;
    const result = msg.method === 'tools/list' ? { tools: [{ name: 'echo' }] } : words('done');
    // An error without a number belongs to nobody in the old way; the answer may still follow.
    return { stream: answers ? [{ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'not for you' } }, say(msg.id, result)] : [], ...after };
  };
  const quick = async (work, what) => { const at = Date.now(), got = await work(); assert.ok(Date.now() - at < 1500, what); return got; };
  await quick(() => client.start(), 'the list of tools does not wait for the end of its stream');
  for (after of [{ chatty: true }, { open: true }, {}]) assert.deepEqual(await quick(() => client.callTool('echo', {}, 20000), JSON.stringify(after)), { ok: true, text: 'done' });
  for (const row of server.calls.slice(1)) assert.equal(row.headers['mcp-session-id'], 'session-1', row.method + ' carries the number of the session');
  await until(() => server.calls.filter(row => row.method === 'tools/call').slice(0, 2).every(row => row.closed), 5000);

  answers = false; after = { chatty: true };
  assert.match((await client.callTool('echo', {}, 1000)).error, /timed out/, 'signs of life keep a call alive, but not for ever');
  await until(() => methods(server).includes('notifications/cancelled'));
  answers = true;
  const other = new app.McpHttpClient({ id: 'r2', transport: 'http', url: server.url });
  t.after(() => other.kill());
  await other.start(); answers = false;
  const at = Date.now();
  await assert.rejects(other.refreshTools(1000), /timed out/);
  assert.ok(Date.now() - at < 2000, 'a list has the time that was given to it, whatever the server writes meanwhile');
});

test('an answer that is too large is named as such, as one piece and as a stream', async t => {
  const { client } = await remote(t, { speaks: 'new' });
  await client.start();
  for (const stream of [false, true]) assert.match((await client.callTool('big', { stream }, 20000)).error, /超过 8 MB/);
  assert.equal((await client.callTool('echo', {})).ok, true);
});

test('a server that wants something from the user is not taken for a finished call', async t => {
  const { client } = await remote(t, { speaks: 'new' });
  await client.start();
  const result = await client.callTool('asks', {});
  assert.deepEqual([result.ok, result.code], [false, 'mcp.needs_person']);
});

test('the list of tools is read again when its time is over, behind the back of the one who asks', async t => {
  const { server, client } = await remote(t, { speaks: 'new', ttlMs: 1 });
  await client.start();
  const left = client._toolsUntil - Date.now();
  assert.ok(left > 4 * 60000 && left <= 5 * 60000, 'never more often than every five minutes');
  server.tools = [{ name: 'later', inputSchema: { type: 'object' } }]; server.calls.length = 0;
  await client.listTools();
  assert.equal(server.calls.length, 0);
  client._toolsUntil = 0;
  assert.ok((await client.listTools()).some(tool => tool.name === 'echo'), 'nobody waits for it');
  await until(() => client.tools.some(tool => tool.name === 'later'));
  assert.ok(client._toolsUntil > Date.now());
});

test('resources in a turn: listed and read, and nothing is watched', async t => {
  const server = await startFakeMcp({ speaks: 'new' });
  t.after(async () => { app.killAllMcpClients(); await server.close(); });
  await app.mutateConfig(config => Object.assign(config, { externalMcpServers: [{ id: 'notes', enabled: true, transport: 'http', url: server.url }] }));
  const config = await app.readConfig(), entry = config.externalMcpServers[0];
  const health = await app.probeMcpConnector(entry);
  assert.deepEqual([health.status, health.protocol, health.toolsLeftOut], ['ok', NEW, 1]);
  await app.ManagedMcp.runTurn({ sessionId: 'sess_new_way' }, async () => {
    const listed = await app.ManagedMcp.resource({ serverId: 'notes', operation: 'list' }, {});
    assert.equal(listed.ok, true, JSON.stringify(listed));
    const read = await app.ManagedMcp.resource({ serverId: 'notes', operation: 'read', resourceId: listed.resources[0].resourceId }, {});
    assert.equal(read.contents[0].text, 'the note');
    assert.equal((await (await app.getBridgedClient('notes', config)).callTool('echo', { message: 'in a turn' })).ok, true);
  });
  assert.ok(!methods(server).some(name => /subscribe/.test(name)));
  assert.equal(server.calls.find(row => row.method === 'resources/read').headers['mcp-name'], 'note://one');
});

test('which marks are valid', () => {
  const tool = (properties, more) => ({ name: 't', inputSchema: { type: 'object', properties, ...more } });
  const mark = (type, name = 'A') => ({ ...(type ? { type } : {}), 'x-mcp-header': name });
  const valid = [tool({ a: mark('string') }), tool({ a: mark('integer') }), tool({ a: mark('boolean') }), tool({ a: { type: 'object', properties: { b: mark('string') } } }), tool({}), { name: 'none' },
    tool({ 'x-mcp-header': { type: 'string' } }), tool({ a: { type: 'object', default: { 'x-mcp-header': 1 } } })];
  assert.deepEqual(app.McpProtocol.sortOut(valid), { usable: valid, left: [] });
  let deep = {}; for (let i = 0; i < 200000; i++) deep = { not: deep };
  let nested = mark('string'); for (let i = 0; i < 40; i++) nested = { type: 'object', properties: { a: nested } };
  const many = Object.fromEntries(Array.from({ length: 65 }, (_, i) => ['a' + i, mark('string', 'N' + i)]));
  const invalid = [tool({ a: mark('number') }), tool({ a: mark() }), tool({ a: mark(['string', 'null']) }), tool({ a: mark('string', '') }), tool({ a: mark('string', 'a b') }), tool({ a: mark('string', 'a:b') }), tool({ a: mark('string', 7) }),
    tool({ a: mark('string', 'Same'), b: mark('string', 'same') }), tool({ a: { type: 'array', items: mark('string') } }), tool({ a: { anyOf: [mark('string')] } }), tool({}, { $defs: { a: mark('string') } }),
    { name: 't', inputSchema: mark('string') }, tool({ a: deep }), tool({ a: nested }), tool(many)];
  for (const [i, one] of invalid.entries()) assert.deepEqual(app.McpProtocol.sortOut([one]), { usable: [], left: ['t'] }, 'number ' + i);
  const crowd = Array.from({ length: 100000 }, () => ({ inputSchema: { 'x-mcp-header': 1 } })), at = Date.now();
  assert.equal(app.McpProtocol.sortOut(crowd).left.length, 100000);
  assert.ok(Date.now() - at < 5000, 'a list of 100,000 unusable tools does not stop everything else');
});

test('an event stream in any pieces', () => {
  const broken = app.mcpEventReader(() => { throw new Error('bad event'); });
  broken.push('data: 1\n\ndata: 2\n\n'); broken.end();
  const text = ': hello\r\n\r\nevent: endpoint\r\ndata: /x\r\n\r\ndata: {"a":\ndata: "\u2028b"}\n\nevent: message\ndata:none\n\n\n\ndata: last';
  const wanted = [['endpoint', '/x'], ['message', '{"a":\n"\u2028b"}'], ['message', 'none'], ['message', 'last']];
  for (const size of [1, 2, 3, 7, 1000]) {
    const seen = [], reader = app.mcpEventReader((name, data) => seen.push([name, data]));
    for (let at = 0; at < text.length; at += size) reader.push(text.slice(at, at + size));
    reader.end();
    assert.deepEqual(seen, wanted, 'pieces of ' + size);
  }
});

test('odd errors of a local program end the call', async () => {
  for (const error of ['{"code":{"toString":1,"valueOf":1},"message":{"toString":1}}', '{"code":"-32000","message":7}', '[]', 'true']) {
    const client = new app.McpStdioClient({ id: 'odd' });
    const call = new Promise((resolve, reject) => { client._pending.set(1, { resolve, reject, cleanup() {} }); });
    client._onLine('{"jsonrpc":"2.0","id":1,"error":' + error + '}');
    await assert.rejects(call, Error);
  }
});

// Everything above runs against a server by the author of the client. This one was written by somebody else from the text of the
// specification alone (lib/fake-mcp-from-spec.js) and writes down every rule that a client breaks.
const FROM_SPEC = path.join(__dirname, '../lib/fake-mcp-from-spec.js');
async function everything(client) {
  await client.start();
  const said = async (name, args, wanted) => { const result = await client.callTool(name, args, 5000); assert.deepEqual(result, wanted, name + ' ' + JSON.stringify(args)); };
  await said('echo', { text: '北京' }, { ok: true, text: '北京' });
  for (const args of [{ text: 'plain', count: 42, flag: true, place: { city: 'Paris' } }, { text: ' 北京 ', count: -7, flag: false }, { text: '=?base64?eA==?=', count: 0 }, { text: 'tab\there', count: Number.MAX_SAFE_INTEGER }, { text: '' }, {}]) await said('mirror', args, { ok: true, ...args });
  await said('count_slowly', {}, { ok: true, text: 'counted to 3' });
  await said('weather', { city: 'Paris' }, { ok: true, city: 'Paris', degrees: 21.5 });
  assert.equal((await client.callTool('always_fails', {})).ok, false);
  assert.equal((await client.callTool('retry_later', {})).ok, true, 'wants nothing but to be asked again');
  assert.deepEqual([(await client.callTool('book_room', {})).code, (await client.callTool('open_page', {})).code], ['mcp.needs_person', 'mcp.needs_person'], 'nobody is at hand');
}
const objections = problems => problems.filter(row => row.method !== 'initialize').map(row => row.level + ': ' + row.problem);

test('a server written from the specification alone finds nothing wrong but the old handshake: remote', async t => {
  const server = await require(FROM_SPEC).start(), client = new app.McpHttpClient({ id: 's', transport: 'http', url: server.url });
  t.after(async () => { client.kill(); await server.close(); });
  await everything(client);
  assert.deepEqual(client.toolsLeftOut.sort(), ['bad_mark_empty', 'bad_mark_in_choice', 'bad_mark_in_list', 'bad_mark_newline', 'bad_mark_number', 'bad_mark_space', 'bad_mark_twice']);
  const stop = new AbortController(), stopped = client.callTool('wait_forever', {}, 20000, { signal: stop.signal });
  await until(() => server.log.at(-1).body?.params?.name === 'wait_forever');
  stop.abort();
  assert.equal((await stopped).steerInterrupted, true);
  await until(() => server.log.at(-1).clientClosedFirst);
  assert.deepEqual(objections(server.problems), []);
});

test('a server written from the specification alone finds nothing wrong but the old handshake: local program', async () => {
  const file = path.join(root, 'problems.ndjson'), client = new app.McpStdioClient({ id: 's', command: process.execPath, args: [FROM_SPEC, '--stdio'], env: { PROBLEMS_FILE: file } });
  try {
    await everything(client);
    assert.deepEqual(objections(fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(row => JSON.parse(row))), []);
  } finally { client.kill(); }
});
