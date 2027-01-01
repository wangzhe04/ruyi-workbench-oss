'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { sliceBlock } = require('../lib/source-slice');

// Run the route and both transports with only in-memory settings and responses.
const source = name => readFileSync(join(__dirname, '../../ruyi-workbench/app/src', name), 'utf8');
const probes = sliceBlock(source('07-autonomy.js'), 'function providerLooksLikeOllama', 'const AGENT_TOOL_NAMES');
const route = source('13bv-provider-check.js');
const draft = () => ({ id: 'fixture', baseUrl: 'https://service.example/v1', apiKey: 'sk-fixture-only', model: '', models: [] });
function transport(reply) {
  const requests = [], responses = [], hooks = {};
  const same = value => value;
  const request = (method, signal) => {
    requests.push({ method, signal });
    return reply(method, responses.at(-1), requests.length);
  };
  const wire = {
    id: 'chat', modelsUrl: p => p.baseUrl + '/models', completionUrl: p => p.baseUrl + '/chat/completions',
    requestHeaders: p => ({ [p.connection?.authHeader || p.connection?.auth || 'bearer']: p.apiKey }),
    encodeQuick: same, decodeCompletion: same, normalizeUsage: same,
  };
  runInNewContext(probes + '\n' + route, {
    AbortController, AbortSignal, setTimeout, clearTimeout, URL, ProviderCheckHooks: hooks, ServiceStateHooks: {},
    readJsonBody: req => req.body, json: same, send: (res, data) => { res.sent = data; },
    readConfig: () => ({ providers: [] }), providersAsGiven: same, unmaskProviders: same, sanitizeProvider: same,
    maskedSecretConflicts: () => [], providerConnectionRefusal: () => null,
    ProviderConnection: { MASK: '••••', withoutQuery: same, shownQuery: () => '' },
    providerWireProtocol: () => wire, normalizeProviderApiStyle: () => wire.id, providerOutOfCredit: () => false,
    safeUrlForDisplay: same, redact: same, providerScrubSecrets: same, providerCleanFailure: same,
    fetch: assert.fail, providerFetch: (_, init) => request('GET', init.signal),
    providerModelPostOnce: init => request('POST', init.signal),
  });
  async function send(body) {
    const res = new EventEmitter();
    responses.push(res);
    await hooks.handleApiRoutes({ method: 'POST', body }, res, '/api/provider/test');
    return res.sent;
  }
  return { send, requests, responses };
}

test('automatic selection reuses the first list even if a second GET would be rate limited', async () => {
  const { askFirstService } = await import('../../ruyi-workbench/app/public/js/first-service.js');
  const { send, requests } = transport((method, res, n) => method === 'POST' ? Response.json({ text: 'pong' })
    : n === 1 ? Response.json(['m', 'n']) : new Response('', { status: 429 }));
  const result = await askFirstService(draft(), send);
  assert.deepEqual(requests.map(row => row.method), ['GET', 'POST']);
  assert.equal(result.answered, true);
  assert.deepEqual(Array.from(result.models, row => row.id), ['m', 'n']);
});

test('a discovery 401 asks for a model before suggesting different key placement', async () => {
  const { send } = transport(() => new Response('Missing API key', { status: 401 }));
  const provider = draft();
  const result = await send({ provider, single: true });
  assert.equal(result.code, 'provider.test_needs_model');
  assert.ok(!result.others);
  provider.model = 'm';
  assert.ok((await send({ provider, single: true })).others > 0);
});

test('a discovery 401 or 403 for a rejected key says unauthorized with no retry without a model', async () => {
  for (const [status, body] of [[401, 'Incorrect API key'], [403, 'Forbidden']]) {
    const { send } = transport(() => new Response(body, { status }));
    const provider = draft();
    const result = await send({ provider, single: true });
    assert.equal(result.code, 'provider.test_unauthorized');
    assert.equal(result.others, 0);
    provider.model = 'm';
    const withModel = await send({ provider, single: true });
    assert.equal(withModel.code, 'provider.test_unauthorized');
    assert.ok(withModel.others > 0);
  }
  const { send } = transport(() => new Response('Authorization header is required', { status: 403 }));
  const missing = await send({ provider: draft(), single: true });
  assert.equal(missing.code, 'provider.test_needs_model');
  assert.ok(!missing.others);
});

for (const phase of ['discovery', 'completion', 'alternative']) {
  test('closing the response during ' + phase + ' aborts the request and stops further probes', async () => {
    const { send, requests, responses } = transport((method, res) => {
      if (phase === 'completion' && method === 'GET') return Response.json(['m']);
      res.emit('close');
      return method === 'GET' ? Response.json(['m']) : new Response('Denied', { status: 401 });
    });
    await send({ provider: { ...draft(), model: 'm' }, single: true, otherPlaces: phase === 'alternative' });
    assert.deepEqual(requests.map(row => row.method), phase === 'completion' ? ['GET', 'POST'] : [phase === 'discovery' ? 'GET' : 'POST']);
    assert.equal(requests.at(-1).signal.aborted, true);
    assert.equal(responses[0].sent, undefined);
  });
}
