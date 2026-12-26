'use strict';
// A remote connector of the older kind (sse) says itself where the messages go. The rules:
//   [1] an address of the connector itself (relative, or the same scheme, host and port) starts as before; the names of this computer
//       count as one host, and the messages go to the one that was entered;
//   [2] every other address ends the start with a message, and nothing is sent anywhere;
//   [3] a stream that breaks the rules (no address, a line or an event without an end) ends this connector only;
//   [4] clearing the thread list asks for the token from everybody.
// The real client and the real access check; only the byte transport is a stub. No socket is opened.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { EventEmitter } = require('node:events');
const http = require('node:http'), https = require('node:https');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-mcp-endpoint-'));
const chosen = process.env.RUYI_TEST_SERVER_JS;
for (const key of Object.keys(process.env)) if (/^NoDefaultCurrentDirectoryInExePath$/i.test(key)) delete process.env[key];
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
if (chosen) process.env.RUYI_TEST_SERVER_JS = chosen;
const app = require('../lib/server-internals').loadServerInternals(['McpHttpClient', 'mcpEventReader', 'classifyMcpError', 'authorizeRoute', 'hostAllowed', 'RUNTIME', 'tokenOk']);
after(() => fs.rmSync(root, { recursive: true, force: true }));

const uncaught = [];
process.on('uncaughtException', error => uncaught.push(error));
process.on('unhandledRejection', error => uncaught.push(error));
const settle = () => new Promise(resolve => setTimeout(resolve, 30));

// Both modules answer from memory. `opening` is what the event stream says first; every message is answered like a real service.
let sent = [], opening = [], stream = null;
const realRequest = { http: http.request, https: https.request };
function fakeRequest(url, options, onAnswer) {
  const req = new EventEmitter();
  let body = '';
  const answer = Object.assign(new EventEmitter(), { statusCode: 200, headers: {}, setEncoding() {}, resume() {} });
  req.write = bytes => { body += bytes; return true; };
  req.destroy = () => { req.destroyed = true; };
  req.end = () => {
    if (options.method === 'GET') {
      stream = Object.assign(answer, { req });
      setImmediate(() => { onAnswer(answer); for (const part of opening) { if (req.destroyed) break; answer.emit('data', part); } });
      return;
    }
    sent.push({ to: String(url), headers: options.headers, message: JSON.parse(body) });
    answer.statusCode = 202;
    setImmediate(() => { onAnswer(answer); answer.emit('end'); });
    const { id, method } = sent.at(-1).message;
    const result = method === 'initialize' ? { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'weather' } }
      : method === 'tools/list' ? { tools: [{ name: 'forecast' }] } : { content: [{ type: 'text', text: 'sunny' }] };
    if (id != null && method) setImmediate(() => stream.emit('data', 'event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n\n'));
  };
  return req;
}
http.request = https.request = fakeRequest;
after(() => { http.request = realRequest.http; https.request = realRequest.https; });

const endpoint = address => `event: endpoint\ndata: ${address}\n\n`;
function connector(says, url = 'https://weather.example/v1/sse', extra = {}) {
  sent = []; opening = [says].flat(); uncaught.length = 0;
  return new app.McpHttpClient({ id: 'weather', transport: 'sse', url, headers: { Authorization: 'Bearer made-up-key' }, startupTimeoutMs: 1000, ...extra });
}

test('[1] an address of the connector itself starts and works', async () => {
  for (const [said, to, url] of [
    ['/messages?session=1', 'https://weather.example/messages?session=1'],
    ['messages', 'https://weather.example/v1/messages'],
    ['?session=1', 'https://weather.example/v1/sse?session=1'],
    ['https://weather.example/messages', 'https://weather.example/messages'],
    ['https://WEATHER.example:443/messages', 'https://weather.example/messages'],
    ['//weather.example/messages', 'https://weather.example/messages'],
    ['http://127.0.0.1:9000/messages', 'http://127.0.0.1:9000/messages', 'http://127.0.0.1:9000/sse'],
    ['http://localhost:9000/messages?s=1', 'http://127.0.0.1:9000/messages?s=1', 'http://127.0.0.1:9000/sse'],
    ['http://127.0.0.1:9000/messages', 'http://localhost:9000/messages', 'http://localhost:9000/sse'],
    ['http://0.0.0.0:9000/messages', 'http://localhost:9000/messages', 'http://localhost:9000/sse'],
    ['http://[::]:9000/messages', 'http://[::1]:9000/messages', 'http://[::1]:9000/sse'],
  ]) {
    const client = connector(endpoint(said), url);
    await client.start();
    assert.deepEqual([...new Set(sent.map(one => one.to))], [to], said);
    assert.deepEqual((await client.callTool('forecast', {})), { ok: true, text: 'sunny' }, said);
    client.kill();
  }
  assert.deepEqual(uncaught, []);
});

test('[2] any other address ends the start, and nothing is sent anywhere', async () => {
  const own = 'https://weather.example/v1/sse', local = 'http://127.0.0.1:9000/sse';
  for (const [said, url] of [
    ['http://127.0.0.1:8765/api/sessions/bulk-delete', own], ['https://other.example/messages', own], ['https://api.weather.example/messages', own],
    ['https://weather.example:8443/messages', own], ['http://weather.example/messages', own], ['//127.0.0.1/x', own], ['\\\\127.0.0.1\\x', own],
    ['https://weather.example@127.0.0.1/x', own], ['http://127.0.0.1:8765/api/config', local], ['https://127.0.0.1:9000/messages', local],
    ['http://localhost:8765/api/config', local], ['http://[::1]:8765/x', 'http://localhost:9000/sse'], ['http://localhost/messages', local], ['http://localhost/messages', 'http://weather.example/sse'], ['http://127.0.0.2:9000/x', local],
    ['http://[', own], ['http://', own], ['blob:https://weather.example/x', own], ['file:///C:/x', own], ['data:,x', own], ['https:/\t/127.0.0.1/x', own],
  ]) {
    const client = connector(endpoint(said), url);
    const started = Date.now();
    let error = null;
    try { await client.start(); } catch (e) { error = e; }
    assert.match(String(error && error.message), /address/, said);
    assert.ok(Date.now() - started < 900, said + ': refused at once, not after the time limit');
    await settle();
    assert.deepEqual(sent.map(one => one.to), [], said);
    assert.equal(client.dead, true, said);
    assert.equal(app.classifyMcpError(error).category, 'security', said);
    assert.doesNotMatch(error.message, /made-up-key/);
    assert.ok(error.message.includes(new URL(url).origin) && /一致[^]*must be the same/.test(error.message), said + ': both addresses and what to do, in both languages');
  }
  assert.deepEqual(uncaught, []);
});

test('[2] what follows a refused address in the same piece changes nothing', async () => {
  const client = connector(endpoint('http://127.0.0.1:8765/api/config') + endpoint('/messages') + 'data: {"jsonrpc":"2.0","id":7,"method":"ping"}\n\n');
  await assert.rejects(client.start(), /address/);
  await settle();
  assert.deepEqual(sent, []);
});

test('[2] a second address does not move a connector that is already open', async () => {
  const client = connector(endpoint('/messages'));
  await client.start();
  stream.emit('data', endpoint('http://127.0.0.1:8765/api/config'));
  await client.callTool('forecast', {});
  assert.deepEqual([...new Set(sent.map(one => one.to))], ['https://weather.example/messages']);
  client.kill();
});

test('[3] a line or an event without an end closes this connector, not the program', async () => {
  const filler = 'x'.repeat(400);
  for (const [name, pieces] of [['line', Array(20).fill(filler)], ['event', Array(20).fill('data: ' + filler + '\n')], ['empty lines of data', Array(20).fill('data:\n'.repeat(400))],
    ['short data beside long comments', Array(20).fill('data: ab\n:' + filler + '\n')], ['other lines', Array(20).fill('id: ' + filler + '\n')]]) {
    const client = connector(endpoint('/messages'));
    client._lineMax = 4000;
    await client.start();
    const waiting = client._rpc('tools/other', {}, 60000).catch(error => error);
    stream.emit('data', 'data: ');
    // The service answered the message; the next words of the stream never end.
    for (const piece of pieces) stream.emit('data', piece);
    assert.equal(client.dead, true, name);
    assert.equal(stream.req.destroyed, true, name);
    assert.ok(await waiting, name);
    client._toolsStale = false;
    stream.emit('data', '\n\ndata: {"jsonrpc":"2.0","method":"notifications/tools/list_changed"}\n\n');
    assert.equal(client._toolsStale, false, name + ': a closed connector reads nothing more');
  }
  assert.deepEqual(uncaught, []);
});

test('[3] the reader of the events stops for good at the first event that is refused or too large', () => {
  const read = (pieces, onEvent, max) => {
    const seen = [], broken = [], reader = app.mcpEventReader((name, data) => { seen.push(data); onEvent(data); }, { max, broken: error => broken.push(error.message) });
    for (const piece of pieces) reader.push(piece);
    reader.end();
    return { seen, broken };
  };
  const refuse = data => { if (data === 'no') throw new Error('refused'); };
  assert.deepEqual(read(['data: yes\n\ndata: no\n\ndata: later\n\nda', 'ta: later\n\n'], refuse, 100), { seen: ['yes', 'no'], broken: ['refused'] });
  for (const pieces of [['data: ' + 'x'.repeat(95)], Array(40).fill('data:\r\n'), Array(40).fill(': a comment\n')]) {
    const { seen, broken } = read([...pieces, '\n\ndata: later\n\n'], refuse, 100);
    assert.deepEqual([seen, broken.length], [[], 1], pieces[0]);
  }
  assert.deepEqual(read([...Array(40).fill(': a comment\r\n\r\n'), 'data: yes\n\n'], refuse, 100), { seen: ['yes'], broken: [] }, 'an empty line starts the count anew');
  assert.deepEqual(read(['data: ' + 'x'.repeat(93) + '\n', '\ndata: next\n\n'], refuse, 100).broken, [], 'exactly the limit');
});

test('[3] many answers in a row stay below the limit', async () => {
  const client = connector(endpoint('/messages'));
  client._lineMax = 4000;
  await client.start();
  for (let i = 0; i < 40; i++) stream.emit('data', ': still here\n' + 'data: {"jsonrpc":"2.0","method":"notifications/message","params":{"text":"' + 'y'.repeat(900) + '"}}\n\n');
  assert.equal(client.dead, false);
  assert.equal((await client.callTool('forecast', {})).ok, true);
  client.kill();
});

test('[4] clearing the thread list needs the token, with and without the headers of a browser', () => {
  app.RUNTIME.port = 8765; app.RUNTIME.token = 'made-up-token';
  const ask = headers => app.authorizeRoute({ method: 'POST', headers: { host: '127.0.0.1:8765', ...headers }, socket: { remoteAddress: '127.0.0.1' } }, 'POST', '/api/sessions/bulk-delete');
  const browser = { origin: 'http://127.0.0.1:8765', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' };
  for (const headers of [{}, browser, { 'x-wcw-token': 'wrong' }]) assert.equal(ask(headers), 'missing or invalid workbench token');
  assert.equal(ask({ 'x-wcw-token': 'made-up-token' }), null);
  assert.equal(ask({ ...browser, 'x-wcw-token': 'made-up-token' }), null);
});
