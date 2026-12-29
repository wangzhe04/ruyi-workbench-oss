'use strict';
// 165 point 70: Node gives up on an answer that does not begin, or pauses, for 300 seconds. A model on an ordinary computer needs longer for a long
// thread; the person has a setting for how long silence may last. Here Node's own limit is half a second instead of 300.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), http = require('node:http');
process.env.WCW_TEST_NO_NET_ANCHORS = '1';
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['openAiStreamOnce', 'providerPostJsonOnce', 'providerWireProtocol', 'failoverConnectReason']);
// A newer Node has two of these places, one of them for older libraries. Which one an ordinary request takes is its own affair, so the limit goes into both.
const slots = Object.getOwnPropertySymbols(globalThis).filter(symbol => /^Symbol\(undici\.globalDispatcher\.\d+\)$/.test(String(symbol)));

test('70: a model that is silent for longer than Node waits is waited for, at the beginning and in the middle', { skip: !slots.length && 'this Node keeps its dispatcher elsewhere' }, async () => {
  const usual = slots.map(slot => globalThis[slot]), frame = text => 'data: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\n\n';
  let requests = 0;
  const server = http.createServer((req, res) => {
    requests++; req.resume();
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(frame('slow, '));
      setTimeout(() => res.end(frame('but here') + 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'), 1500);
    }, 1500);
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  slots.forEach((slot, i) => { globalThis[slot] = { dispatch: (options, handler) => usual[i].dispatch({ headersTimeout: 500, bodyTimeout: 500, ...options }, handler) }; });
  const url = 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions';
  try {
    await assert.rejects(fetch(url), 'the limit of this computer holds for an ordinary request'); requests = 0;
    const answer = await app.openAiStreamOnce({ chatUrl: url, headers: { 'content-type': 'application/json' }, body: { model: 'm', messages: [], stream: true }, ctrl: new AbortController(),
      onEvent() {}, markUsage() {}, rawSeqRef: { n: 0 }, touch() {}, protocol: app.providerWireProtocol({ apiStyle: 'chat' }) });
    assert.equal(answer.httpError || answer.transportError, undefined, JSON.stringify(answer).slice(0, 300)); assert.equal(answer.text, 'slow, but here'); assert.equal(requests, 1, 'asked once');
  } finally { slots.forEach((slot, i) => { globalThis[slot] = usual[i]; }); server.closeAllConnections(); server.close(); }
});

test('70: when even that long wait is over, the same request is not sent again', () => {
  const error = Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('Headers Timeout Error'), { code: 'UND_ERR_HEADERS_TIMEOUT' }) });
  assert.equal(app.failoverConnectReason(error), null); assert.equal(app.failoverConnectReason(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })), 'connect');
});
