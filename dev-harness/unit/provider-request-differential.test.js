'use strict';
// Plan 167, 接1: a service that sets nothing new sends the same request as before. The functions of 3.3 stand unchanged in
// lib/provider-requests-3.3.js; both sides are asked over a grid of addresses, protocols, keys and headers and every address,
// every header, its spelling and its place must be equal. The differences that are wanted have their own tests below the grid.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-request-differential-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root; process.env.RUYI_HOME = root;
after(() => fs.rmSync(root, { recursive: true, force: true }));
const srv = require('../../ruyi-workbench/app/server.js');
const old = require('../lib/provider-requests-3.3.js');
const { PROVIDER_WIRE_PROTOCOLS, normalizeConfig, providerConnectionTestHooks: { ProviderConnection, providerServiceUrl, speechService } } = srv;

const ADDRESSES = [undefined, '', '   ', 'https://api.deepseek.com', 'https://api.deepseek.com/', ' https://api.deepseek.com/v1/ ', 'https://api.openai.com', 'https://api.openai.com/v1',
  'https://dashscope.aliyuncs.com/compatible-mode/v1', 'https://ark.cn-beijing.volces.com/api/v3', 'https://generativelanguage.googleapis.com', 'https://generativelanguage.googleapis.com/v1beta/openai',
  'https://us-central1-aiplatform.googleapis.com/v1beta1/projects/p/locations/l/endpoints/openapi', 'http://127.0.0.1:11434/v1', 'localhost:11434/v1', 'https://api.anthropic.com', 'https://api.anthropic.com/v1/messages',
  'https://gw.example/anthropic', 'https://gw.example/anthropic/v1/messages/', 'https://gw.example/v1/chat/completions', 'https://gw.example/v1/responses', 'https://user:word@gw.example/v1',
  // An address that ends with '#' is asked as it stands, for every request; so are the other shapes that work today.
  'https://gw.example/llm/chat#', 'https://gw.example/llm/chat?tenant=a#', 'https://gw.example/llm/chat#note', 'https://gw.example/llm/chat?', 'https://relay.example/?url=https://api.deepseek.com/v1',
  'https://gw.example/openai?api-version=2024-10-21', 'https://gw.example/v1?key=abcdef'];
const KEYS = [undefined, '', 'sk-abc', ' sk-abc ', 'x'.repeat(400)];
const HEADERS = [undefined, {}, { 'X-Organization': 'org-1' }, { 'X-A': '1', 'x-b': 'two', Token: 'tok-123456' }, { authorization: 'Token abc' }, { 'x-api-key': 'mine' }, { 'content-type': 'application/json; charset=utf-8' }, { 'anthropic-beta': 'own-beta' }];
const MODELS = ['', 'gpt-5', 'claude-opus-5-5', 'claude-sonnet-4-5'];

test('addresses, headers and their order are those of 3.3 for every service that sets nothing new', () => {
  let compared = 0;
  for (const [style, wire] of Object.entries(PROVIDER_WIRE_PROTOCOLS)) for (const baseUrl of ADDRESSES) {
    for (const name of ['completionUrl', 'modelsUrl', 'endpointBase']) assert.equal(wire[name]({ baseUrl, apiStyle: style }), old[style][name](baseUrl), `${style} ${name} ${baseUrl}`);
    for (const apiKey of KEYS) for (const extraHeaders of HEADERS) for (const anthropicAuth of ['', 'bearer', 'x-api-key']) for (const model of MODELS) {
      const provider = { baseUrl, apiKey, extraHeaders, anthropicAuth, apiStyle: style };
      assert.deepEqual(Object.entries(wire.requestHeaders(provider, { model })), Object.entries(old[style].requestHeaders(provider, { model })), JSON.stringify([style, baseUrl, extraHeaders, anthropicAuth, model]));
      compared++;
    }
  }
  assert.ok(compared > 30000, 'the grid is the whole grid: ' + compared);
});

test('the same after the service went through the settings: marks of its headers change nothing that is sent', () => {
  for (const [style, wire] of Object.entries(PROVIDER_WIRE_PROTOCOLS)) for (const baseUrl of ADDRESSES.filter(Boolean)) for (const extraHeaders of HEADERS) {
    const [saved] = normalizeConfig({ providers: [{ id: 'one', baseUrl, apiKey: 'sk-abc', extraHeaders, apiStyle: style }] }).config.providers;
    assert.equal(wire.completionUrl(saved), old[style].completionUrl(baseUrl)); assert.equal(wire.modelsUrl(saved), old[style].modelsUrl(baseUrl));
    assert.deepEqual(Object.entries(wire.requestHeaders(saved, {})), Object.entries(old[style].requestHeaders({ baseUrl, apiKey: 'sk-abc', extraHeaders }, {})));
  }
});

test('speech, pictures and films: the same targets and headers', () => {
  for (const baseUrl of ADDRESSES) for (const audioBaseUrl of [undefined, 'https://asr.example/v1', 'https://asr.example/one#']) for (const extraHeaders of HEADERS) {
    if (extraHeaders?.authorization) continue;   // that one is wanted: see below
    const provider = { baseUrl, audioBaseUrl, apiKey: 'sk-abc', extraHeaders }, base = old.providerBaseWithV1(audioBaseUrl || baseUrl);
    assert.equal(providerServiceUrl(speechService(provider), ''), base);
    assert.equal(providerServiceUrl(speechService(provider), '/audio/transcriptions'), base && base + '/audio/transcriptions');
    assert.deepEqual(Object.entries(ProviderConnection.headersKeyLast(provider)), Object.entries(old.speechHeaders(provider)));
    for (const kind of [{}, { sound: true }, { isGoogle: true }]) {
      const auto = key => [kind.sound ? ['xi-api-key', key] : kind.isGoogle ? ['x-goog-api-key', key] : ['authorization', 'Bearer ' + key]];
      assert.deepEqual([...new Headers(ProviderConnection.headersKeyLast(provider, auto))], [...old.mediaHeaders(provider, kind)]);
    }
  }
});

test('wanted differences: the header of the user wins over the one of Ruyi whatever its spelling, once', () => {
  const provider = { baseUrl: 'https://gw.example', apiKey: 'sk-abc', extraHeaders: { Authorization: 'Token abc', 'Content-Type': 'application/json; charset=utf-8' } };
  for (const style of ['chat', 'responses', 'anthropic']) {
    const sent = [...new Headers(PROVIDER_WIRE_PROTOCOLS[style].requestHeaders(provider, {}))];
    assert.equal(sent.find(([name]) => name === 'authorization')[1], 'Token abc'); assert.equal(sent.find(([name]) => name === 'content-type')[1], 'application/json; charset=utf-8');
    assert.match(new Headers(old[style].requestHeaders(provider, {})).get('authorization'), /^Bearer sk-abc, Token abc$/, '3.3 sent both as one line');
  }
  assert.equal(new Headers(ProviderConnection.headersKeyLast(provider)).get('authorization'), 'Token abc');
  assert.equal(new Headers(ProviderConnection.headersKeyLast({ ...provider, extraHeaders: { authorization: 'Token abc' } })).get('authorization'), 'Token abc');
});

test('no caller hands on only the address text of a service', () => {
  const dir = path.join(__dirname, '../../ruyi-workbench/app/src');
  const wrong = fs.readdirSync(dir).filter(name => name.endsWith('.js')).flatMap(name => fs.readFileSync(path.join(dir, name), 'utf8').split('\n')
    .filter(line => /\b(?:completionUrl|modelsUrl|endpointBase|providerServiceUrl|providerCompletionUrl)\([^()]*\.(?:baseUrl|audioBaseUrl)\b/.test(line)).map(line => name + ': ' + line.trim().slice(0, 120)));
  assert.deepEqual(wrong, [], 'an address as it is and the parameters live beside baseUrl (01w): give the whole service');
});
