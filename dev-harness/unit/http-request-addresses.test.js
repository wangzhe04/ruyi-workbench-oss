'use strict';
// http_request looks a name up before it sends, and goes only to the addresses that were checked (12 httpRequestAddresses).
// The gate and the "not to myself" check used to judge the text of the URL alone. Any name whose DNS answer is 127.0.0.1 (localtest.me,
// *.nip.io, a line in the hosts file) therefore reached Ruyi's own server and the local network without the question.
// No name is looked up on the network here: every answer comes from ANSWERS, every server stands on this computer.
//   [A] Ruyi itself; [B] the local network; [C] pinning; [D] a proxy; [E] headers; [G] the gate; [I] internal callers.
// Against an old build: RUYI_TEST_SERVER_JS=<server.js of 3.2.1> node --test <this file>.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const dns = require('node:dns');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-http-addresses-'));
for (const dir of ['home', 'data']) fs.mkdirSync(path.join(root, dir));
Object.assign(process.env, { HOME: path.join(root, 'home'), USERPROFILE: path.join(root, 'home'), RUYI_HOME: path.join(root, 'data'), WIN_CLAUDE_WORKBENCH_HOME: path.join(root, 'data') });
for (const key of Object.keys(process.env)) if (/^(?:https?_proxy|all_proxy|no_proxy|wcw_port)$/i.test(key)) delete process.env[key];

const { loadServerInternals } = require('../lib/server-internals');
const I = loadServerInternals(['TOOL_HANDLERS', 'httpRequest', 'nativeToolGate', 'MCP_TOOLS']);
const ask = args => I.TOOL_HANDLERS.http_request.handler({ method: 'GET', timeoutMs: 8000, ...args }, null);

const ownAddress = Object.values(os.networkInterfaces()).flat().find(card => card && card.family === 'IPv4' && !card.internal)?.address;
const row = address => ({ address, family: address.includes(':') ? 6 : 4 });
const ANSWERS = {
  'loop.example': ['127.0.0.1'], 'loop6.example': ['::1'], 'mapped.example': ['::ffff:127.0.0.1'], 'zero.example': ['0.0.0.0'],
  'mixed.example': ['203.0.113.7', '127.0.0.1'], 'router.example': ['192.168.1.1'], 'metadata.example': ['169.254.169.254'],
  'fake-ip.example': ['198.18.0.7'], 'fake-ip6.example': ['198.18.0.7', 'fc00::7'], 'fake-and-real.example': ['198.18.0.7', '192.168.1.1'], 'ula.example': ['fd12:3456::7'], 'public.example': ['203.0.113.7', '203.0.113.8'], 'card.example': ownAddress ? [ownAddress] : [],
};
const lookedUp = [];
let silent = false;   // a DNS that gives no answer for a long time
async function answer(host) {
  lookedUp.push(host);
  if (silent) await new Promise(done => setTimeout(done, 6000).unref());
  const rows = (ANSWERS[host] || []).map(row);
  if (!rows.length) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND', hostname: host });
  return rows;
}
const real = { promise: dns.promises.lookup, callback: dns.lookup };
let second = null;   // what the lookup of the connection itself would answer
dns.promises.lookup = async (host, opts) => { const rows = await answer(host); return opts && opts.all ? rows : rows[0]; };
dns.lookup = (host, opts, done) => {
  if (typeof opts === 'function') { done = opts; opts = {}; }
  if (/^127\.0\.0\.\d$/.test(host)) { process.nextTick(() => (opts.all ? done(null, [row(host)]) : done(null, host, 4))); return; }   // the servers of this file
  Promise.resolve(second ? [row(second)] : answer(host)).then(rows => (opts.all ? done(null, rows) : done(null, rows[0].address, rows[0].family)), done);
};

// Three servers on this computer: Ruyi itself (WCW_PORT), some other service, and a proxy. Each writes down what it got.
const got = { own: [], other: [], proxy: [] }, servers = [];
async function serve(list, reply, host = '127.0.0.1', port = 0) {
  const server = http.createServer((req, res) => {
    const parts = []; req.on('data', part => parts.push(part));
    req.on('end', () => { list.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(parts).toString() }); reply(req, res); });
  });
  servers.push(server);
  await new Promise((done, fail) => { server.once('error', fail); server.listen(port, host, done); });
  return server.address().port;
}
let ownPort = 0, otherPort = 0, proxyPort = 0;
before(async () => {
  ownPort = await serve(got.own, (req, res) => res.end('secret of ruyi'));
  otherPort = await serve(got.other, (req, res) => {
    if (req.url === '/away') { res.writeHead(302, { location: `http://loop.example:${ownPort}/api/sessions` }); res.end(); return; }
    res.end('other service');
  });
  proxyPort = await serve(got.proxy, (req, res) => res.end('through the proxy'));
  process.env.WCW_PORT = String(ownPort);
});
beforeEach(() => { for (const list of Object.values(got)) list.length = 0; lookedUp.length = 0; second = null; silent = false; for (const key of ['HTTP_PROXY', 'HTTPS_PROXY']) delete process.env[key]; });
after(() => {
  dns.promises.lookup = real.promise; dns.lookup = real.callback;
  for (const server of servers) { server.closeAllConnections?.(); server.close(); }
  fs.rmSync(root, { recursive: true, force: true });
});
const refused = (result, code, message) => { assert.equal(result.ok, false, `${message}: ${JSON.stringify(result)}`); assert.equal(result.failClass, 'blocked', JSON.stringify(result)); assert.equal(result.code, code, JSON.stringify(result)); };

test('[A1] Ruyi itself is refused behind every name, with any Host header and also when the call says internal', async () => {
  for (const name of ['loop', 'loop6', 'mapped', 'zero', 'mixed', 'fake-ip', ...(ownAddress ? ['card'] : [])]) {
    for (const extra of [{}, { internal: true }, { headers: { Host: `127.0.0.1:${ownPort}` } }, { headers: { host: `127.0.0.1:${ownPort}` }, internal: true }]) {
      const result = await ask({ url: `http://${name}.example:${ownPort}/api/sessions`, ...extra });
      refused(result, undefined, name); assert.match(result.error, /如意自己的本机接口/);
    }
  }
  assert.deepEqual(got.own, [], 'nothing arrived');
});

test('[B1] a name that leads into this network is refused with the way to ask for it', async () => {
  for (const [name, address] of [['loop', '127.0.0.1'], ['router', '192.168.1.1'], ['metadata', '169.254.169.254'], ['mixed', '127.0.0.1']]) {
    const result = await ask({ url: `http://${name}.example:${otherPort}/` });
    refused(result, 'internal_target', name); assert.ok(result.error.includes(address), result.error); assert.match(result.hint, /internal:true/);
  }
  assert.deepEqual(got.other, []);
  const allowed = await ask({ url: `http://loop.example:${otherPort}/`, internal: true });
  assert.equal(allowed.body, 'other service', JSON.stringify(allowed));
  assert.equal(got.other[0].headers.host, `loop.example:${otherPort}`, 'the service sees its name');
});

test('[B2] an address that is written as such, and names that say themselves where they lead, work as before', async () => {
  assert.equal((await ask({ url: `http://127.0.0.1:${otherPort}/` })).body, 'other service');
  assert.equal(lookedUp.length, 0, 'an address is not looked up');
  ANSWERS['intranet-host'] = ANSWERS['nas.local'] = ['127.0.0.1'];
  for (const host of ['intranet-host', 'nas.local']) assert.equal((await ask({ url: `http://${host}:${otherPort}/` })).body, 'other service', host);
  const unknown = await ask({ url: 'http://nobody.example/' });
  assert.equal(unknown.ok, false); assert.equal(unknown.failClass, 'dns', JSON.stringify(unknown)); assert.ok(unknown.hint);
});

test('[B3] a redirect is not followed, and the address it names is judged like any other', async () => {
  const first = await ask({ url: `http://127.0.0.1:${otherPort}/away` });
  assert.equal(first.statusCode, 302); assert.equal(first.location, `http://loop.example:${ownPort}/api/sessions`);
  assert.deepEqual(got.own, []);
  refused(await ask({ url: first.location }), undefined, 'the next hop');
});

test('[C1] the connection goes to the address that was checked, not to a second answer', { skip: process.platform === 'darwin' ? 'needs 127.0.0.2' : false }, async () => {
  const checked = [], port = await serve(checked, (req, res) => res.end('checked'), '127.0.0.2');
  await serve([], (req, res) => res.end('second answer'), '127.0.0.1', port);
  ANSWERS['rebind.example'] = ['127.0.0.2']; second = '127.0.0.1';
  for (let i = 0; i < 2; i++) assert.equal((await ask({ url: `http://rebind.example:${port}/`, internal: true })).body, 'checked');
  assert.equal(checked.length, 2); assert.equal(lookedUp.length, 2, 'one lookup for each call');
});

test('[C2] a public name: every address found is handed to the connection, on a socket of its own', async () => {
  const request = http.request, seen = [];
  http.request = (u, opts) => { seen.push(opts); return Object.assign(request({ host: '127.0.0.1', port: otherPort, path: '/' })); };
  try { await ask({ url: 'http://public.example/', timeoutMs: 300 }); } finally { http.request = request; }
  assert.equal(seen.length, 1); assert.equal(seen[0].agent, false);
  const rows = await new Promise((done, fail) => seen[0].lookup('public.example', { all: true }, (error, list) => (error ? fail(error) : done(list))));
  assert.deepEqual(rows.map(one => one.address), ANSWERS['public.example']);
});

test('[C3] a proxy program with fake addresses that also speaks IPv6: a public name is not internal, and the connection goes to its 198.18 address alone', async () => {
  const request = http.request, seen = [];
  http.request = (u, opts) => { seen.push(opts); return request({ host: '127.0.0.1', port: otherPort, path: '/' }); };
  try { assert.notEqual((await ask({ url: 'http://fake-ip6.example/', timeoutMs: 1000 })).code, 'internal_target'); } finally { http.request = request; }
  const rows = await new Promise((done, fail) => seen[0].lookup('fake-ip6.example', { all: true }, (error, list) => (error ? fail(error) : done(list))));
  assert.deepEqual(rows.map(one => one.address), ['198.18.0.7']);
  for (const name of ['fake-and-real', 'ula']) refused(await ask({ url: `http://${name}.example/` }), 'internal_target', name);
  refused(await ask({ url: `http://fake-ip6.example:${ownPort}/` }), undefined, 'the port of Ruyi');
});

test('[D2] behind a proxy: a DNS that is silent does not use up the time of the request; an address that it makes up is called by its name', async () => {
  process.env.HTTP_PROXY = `http://127.0.0.1:${proxyPort}`;
  silent = true;
  const began = Date.now(), sent = await ask({ url: 'http://public.example/z', timeoutMs: 5000 });
  assert.equal(sent.body, 'through the proxy', JSON.stringify(sent)); assert.ok(Date.now() - began < 4000, String(Date.now() - began));
  assert.equal((await ask({ url: 'http://public.example/z', timeoutMs: 1000 })).body, 'through the proxy', 'a short limit is not used up either');
  refused(await ask({ url: `http://public.example:${ownPort}/`, internal: true }), undefined, 'the port of Ruyi');
  silent = false;
  assert.equal((await ask({ url: 'http://fake-ip6.example/' })).body, 'through the proxy');
  const blocked = await ask({ url: 'http://zero.example/' });   // names that the DNS of this computer blocks
  refused(blocked, 'internal_target', 'zero'); assert.match(blocked.error, /按这台电脑的 DNS/); assert.match(blocked.hint, /经代理/);
  assert.equal((await ask({ url: 'http://zero.example/', internal: true })).body, 'through the proxy');
});

test('[D1] behind a proxy: what this computer knows is judged, what only the proxy knows is let through, but never with the port of Ruyi', async () => {
  process.env.HTTP_PROXY = `http://127.0.0.1:${proxyPort}`;
  assert.equal((await ask({ url: 'http://only-the-proxy-knows.example/x' })).body, 'through the proxy');
  assert.equal(got.proxy[0].url, 'http://only-the-proxy-knows.example/x', 'the proxy gets the name');
  assert.equal((await ask({ url: 'http://public.example/y' })).body, 'through the proxy');
  got.proxy.length = 0;
  refused(await ask({ url: 'http://router.example/' }), 'internal_target', 'router');
  for (const name of ['only-the-proxy-knows', 'public', 'loop', 'fake-ip']) refused(await ask({ url: `http://${name}.example:${ownPort}/api/sessions`, internal: true }), undefined, name);
  assert.deepEqual(got.proxy, []);
  assert.equal((await ask({ url: 'http://router.example/', internal: true })).body, 'through the proxy');
});

test('[E1] the body cannot carry a second request: its length is counted here', async () => {
  const hidden = `POST /api/permission/decision HTTP/1.1\r\nHost: 127.0.0.1:${ownPort}\r\nContent-Length: 0\r\n\r\n`;
  for (const headers of [{ 'Content-Length': '0', Connection: 'keep-alive' }, { 'content-length': '0' }, { 'Transfer-Encoding': 'chunked' }]) {
    got.other.length = 0;
    const result = await ask({ url: `http://127.0.0.1:${otherPort}/`, headers, body: hidden });
    assert.equal(result.body, 'other service', JSON.stringify(result));
    await new Promise(done => setTimeout(done, 100));
    assert.deepEqual(got.other.map(one => one.method), ['GET'], JSON.stringify(headers)); assert.equal(got.other[0].body, hidden);
  }
  got.other.length = 0;
  await ask({ url: `http://127.0.0.1:${otherPort}/`, method: 'POST', headers: { 'x-own': '1', Host: 'virtual.example' }, body: { a: 1 } });
  assert.deepEqual([got.other[0].headers['x-own'], got.other[0].headers.host, got.other[0].headers['content-type'], got.other[0].body], ['1', 'virtual.example', 'application/json', '{"a":1}']);
});

test('[G1] smart auto asks: internal:true, a Host header that differs, and the same through tool_invoke_exec', () => {
  const gate = (args, name = 'http_request', mode = 'auto') => I.nativeToolGate(mode, 'exec', name, args);
  const call = { method: 'GET', url: 'http://loop.example/x' };
  assert.equal(gate(call), 'allow', 'a public name is still sent without a question');
  assert.equal(gate({ ...call, internal: true }), 'ask');
  assert.equal(gate({ ...call, headers: { hOsT: '127.0.0.1:8765' } }), 'ask');
  assert.equal(gate({ ...call, headers: { Host: 'loop.example', accept: '*/*' } }), 'allow');
  for (const headers of [{ Host: 'loop.example', host: '127.0.0.1:8765' }, { host: '127.0.0.1:8765', Host: 'loop.example' }]) assert.equal(gate({ ...call, headers }), 'ask', 'Node sends the last one: ' + JSON.stringify(headers));
  for (const args of [{ url: 'http://169.254.169.254/' }, { ...call, internal: true }]) assert.equal(gate({ name: 'http_request', arguments: args }, 'tool_invoke_exec'), 'ask', JSON.stringify(args));
  assert.equal(gate({ name: 'http_request', arguments: call }, 'tool_invoke_exec'), 'allow');
  assert.equal(gate({ ...call, internal: true }, 'mcp__ruyi__http_request'), 'ask');
  assert.equal(gate({ ...call, internal: true }, 'http_request', 'plan'), 'block');
  assert.ok(I.MCP_TOOLS.find(tool => tool.name === 'http_request').inputSchema.properties.internal, 'the flag stands in the schema');
});

test('[I1] internal callers use httpRequest itself: the workbench still reaches its own server', async () => {
  const result = await I.httpRequest({ url: `http://127.0.0.1:${ownPort}/api/tools/x`, method: 'POST', body: '{}' });
  assert.equal(result.body, 'secret of ruyi'); assert.equal(got.own.length, 1);
  assert.equal((await I.httpRequest({ url: `http://loop.example:${ownPort}/` })).body, 'secret of ruyi', 'the address of a search service may be a name of this network');
});
