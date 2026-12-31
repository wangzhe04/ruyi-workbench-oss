'use strict';
// Plan 167, 接1: how a service is connected (01w ProviderConnection), and everything around it that must never lose or show a value.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-provider-connection-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root; process.env.RUYI_HOME = root;
after(() => fs.rmSync(root, { recursive: true, force: true }));
const { PROVIDER_WIRE_PROTOCOLS: wires, normalizeConfig, maskSecrets, unmaskSecrets, unmaskProviders, maskedSecretConflicts, providerConnectionTestHooks: hooks } = require('../../ruyi-workbench/app/server.js');
const { ProviderConnection, ProviderConnectionCheck, providersAsGiven, providerConnectionRefusal, providerFetch, providerModelPostOnce, providerScrubSecrets, PrivacyGateway, ProviderCheck, maskedSecretConflictMessage } = hooks;
const clone = value => JSON.parse(JSON.stringify(value));
const KEY = 'key-' + 'R3alValue-' + '9911', PARAM = 'par-' + 'S1gned-' + '7722', HEAD = 'hdr-' + 'T0ken-' + '5533';
const service = extra => ({ id: 'corp', label: 'Corp', baseUrl: 'https://ai.corp.example/llm', apiKey: KEY, apiStyle: 'chat',
  extraHeaders: { 'X-Department': 'sales-east', 'X-Gateway-Token': HEAD },
  connection: { auth: 'api-key', plainHeaders: ['X-Department'], query: [{ name: 'api-version', value: '2024-10-21', plain: true }, { name: 'sig', value: PARAM }] }, ...extra });
const saved = extra => normalizeConfig({ providers: [service(extra)] }).config;

test('an address as it is: only the conversation asks it, the parameters go to every request', () => {
  const exact = { baseUrl: 'https://ai.corp.example/llm/gateway/chat/completions', connection: { exact: true, query: [{ name: 'api-version', value: '2024-10-21' }, { name: 'q', value: 'a b&c=中' }] } };
  assert.equal(wires.chat.completionUrl(exact), 'https://ai.corp.example/llm/gateway/chat/completions?api-version=2024-10-21&q=a+b%26c%3D%E4%B8%AD');
  assert.equal(wires.chat.modelsUrl(exact), 'https://ai.corp.example/llm/gateway/v1/models?api-version=2024-10-21&q=a+b%26c%3D%E4%B8%AD');
  assert.equal(wires.chat.endpointBase(exact), 'https://ai.corp.example/llm/gateway/chat/completions', 'names and logs carry no parameters');
  for (const style of ['chat', 'responses', 'anthropic']) assert.equal(wires[style].completionUrl({ baseUrl: 'https://ai.corp.example/one', connection: { exact: true } }), 'https://ai.corp.example/one');
  assert.equal(wires.anthropic.completionUrl({ baseUrl: 'https://ai.corp.example/anthropic', connection: { query: [{ name: 'v', value: '1' }] } }), 'https://ai.corp.example/anthropic/v1/messages?v=1');
  const backup = ProviderConnection.atBackup({ baseUrl: 'https://a.example/x', connection: { exact: true, exactBackups: ['https://b.example/y'] } }, 'https://c.example/z');
  assert.equal(wires.chat.completionUrl(backup), 'https://c.example/z/v1/chat/completions', 'a backup is only taken as it is when that was said of it');
  assert.equal(wires.chat.completionUrl(ProviderConnection.atBackup({ baseUrl: 'https://a.example/x', connection: { exactBackups: ['https://b.example/y'] } }, 'https://b.example/y')), 'https://b.example/y');
});

test('what was typed behind the question mark of a new address becomes parameters', () => {
  const [plain, whole, marked, relay, repeated, own] = providersAsGiven([
    { id: 'a', baseUrl: 'https://ai.corp.example/openai/?api-version=2024-10-21&sig=a%2Bb%3D' },
    { id: 'b', baseUrl: 'https://ai.corp.example/openai/deployments/d/chat/completions?api-version=1' },
    { id: 'c', baseUrl: 'https://ai.corp.example/chat?t=1#' }, { id: 'd', baseUrl: 'https://relay.example/?url=https://api.deepseek.com/v1' },
    { id: 'e', baseUrl: 'https://ai.corp.example/v1?api-version=1', extraBaseUrls: ['https://b.corp.example/v1?api-version=1', 'https://b.corp.example/v1?api-version=2'], audioBaseUrl: 'https://asr.corp.example/v1?api-version=1' },
    { id: 'old', baseUrl: 'https://ai.corp.example/v1?api-version=1' },
  ], { providers: [{ id: 'old', baseUrl: 'https://ai.corp.example/v1?api-version=1' }] });
  assert.equal(plain.baseUrl, 'https://ai.corp.example/openai'); assert.deepEqual(plain.connection.query, [{ name: 'api-version', value: '2024-10-21' }, { name: 'sig', value: 'a+b=' }]); assert.equal(plain.connection.exact, false);
  assert.equal(wires.chat.completionUrl(plain), 'https://ai.corp.example/openai/v1/chat/completions?api-version=2024-10-21&sig=a%2Bb%3D');
  assert.equal(whole.connection.exact, true, 'an address that already names the endpoint is complete'); assert.equal(wires.chat.completionUrl(whole), 'https://ai.corp.example/openai/deployments/d/chat/completions?api-version=1');
  assert.equal(marked.baseUrl, 'https://ai.corp.example/chat?t=1#'); assert.equal(relay.baseUrl, 'https://relay.example/?url=https://api.deepseek.com/v1');
  assert.deepEqual([repeated.extraBaseUrls, repeated.audioBaseUrl], [['https://b.corp.example/v1', 'https://b.corp.example/v1?api-version=2'], 'https://asr.corp.example/v1']);
  assert.deepEqual(ProviderConnectionCheck.problems(repeated, undefined), [{ field: 'extraBaseUrls', code: 'address_parameters', line: 2 }], 'other parameters than the main address are refused, not dropped');
  assert.equal(own.baseUrl, 'https://ai.corp.example/v1?api-version=1', 'a saved address stays as it is until it is changed');
});

test('taken as it is, an address with parameters keeps the slash at its end', () => {
  const [ticked, plain, backups] = providersAsGiven([{ id: 'a', baseUrl: 'https://gw.example/chat/?api-version=1', connection: { exact: true } }, { id: 'b', baseUrl: 'https://gw.example/chat/?api-version=1' },
    { id: 'c', baseUrl: 'https://gw.example/chat/?api-version=1', extraBaseUrls: ['https://b.example/chat/?api-version=1', 'https://c.example/chat/?api-version=1'], connection: { exact: true, exactBackups: ['https://b.example/chat/?api-version=1'] } }]);
  assert.deepEqual([ticked.baseUrl, wires.chat.completionUrl(ticked)], ['https://gw.example/chat/', 'https://gw.example/chat/?api-version=1']);
  assert.deepEqual([plain.baseUrl, wires.chat.completionUrl(plain)], ['https://gw.example/chat', 'https://gw.example/chat/v1/chat/completions?api-version=1']);
  assert.deepEqual(backups.extraBaseUrls.map(url => wires.chat.completionUrl(ProviderConnection.atBackup(backups, url))), ['https://b.example/chat/?api-version=1', 'https://c.example/chat/v1/chat/completions?api-version=1']);
});

test('a new service that takes the id of a deleted one starts from nothing', () => {
  const before = { 'no key': { auth: 'none' }, 'a secret parameter': { query: [{ name: 'sig', value: PARAM }] }, 'as it is': { exact: true }, 'another place': { auth: 'api-key' } };
  for (const [what, connection] of Object.entries(before)) {
    const disk = saved({ extraHeaders: {}, connection }), fresh = { id: 'corp', label: 'New', baseUrl: 'https://new.corp.example', apiKey: KEY };
    const stored = given => { const list = providersAsGiven([given], disk); assert.deepEqual(maskedSecretConflicts({ providers: list }, disk), [], what); return normalizeConfig(unmaskSecrets({ providers: list }, disk)).config.providers[0]; };
    // The page says so itself; somebody who does not know the field gets nothing along to an address that the old one did not have.
    for (const given of [{ ...fresh, connection: {} }, { ...fresh, baseUrl: service().baseUrl, connection: {} }, fresh, { ...fresh, baseUrl: service().baseUrl, extraBaseUrls: ['https://new.corp.example'] }]) {
      const now = stored(given); assert.equal(now.connection, undefined, what); assert.equal(wires.chat.requestHeaders(now, {}).authorization, 'Bearer ' + KEY); assert.equal(wires.chat.completionUrl(now), given.baseUrl + '/v1/chat/completions');
    }
    assert.deepEqual(stored({ ...fresh, baseUrl: service().baseUrl, apiKey: '••••9911' }), { ...disk.providers[0], label: 'New' }, what + ': the same service without the field keeps it');
  }
});

test('the place of the key: automatic, three known names, an own name, none', () => {
  const at = (connection, style = 'chat', extraHeaders) => Object.fromEntries(new Headers(wires[style].requestHeaders({ baseUrl: 'https://x.example', apiKey: ' ' + KEY, apiStyle: style, extraHeaders, connection }, {})));
  for (const style of ['chat', 'responses', 'anthropic']) {
    const fixed = style === 'anthropic' ? { 'content-type': 'application/json', 'anthropic-version': '2023-06-01' } : { 'content-type': 'application/json' };
    assert.deepEqual(at({ auth: 'bearer' }, style), { ...fixed, authorization: 'Bearer ' + KEY }); assert.deepEqual(at({ auth: 'x-api-key' }, style), { ...fixed, 'x-api-key': KEY });
    assert.deepEqual(at({ auth: 'api-key' }, style), { ...fixed, 'api-key': KEY }); assert.deepEqual(at({ auth: 'header', authHeader: 'X-Corp-Key' }, style), { ...fixed, 'x-corp-key': KEY });
    assert.deepEqual(at({ auth: 'none' }, style, { 'X-Pass': 'me' }), { ...fixed, 'x-pass': 'me' }, 'no key is sent, even if one is stored');
  }
  assert.equal(at({ auth: 'header', authHeader: 'Authorization' }, 'chat', { AUTHORIZATION: 'mine' }).authorization, 'mine');
  assert.deepEqual(Object.keys(ProviderConnection.headersKeyLast({ apiKey: KEY, extraHeaders: { A: '1' }, connection: { auth: 'api-key' } })), ['A', 'api-key'], 'speech and pictures too');
});

test('what cannot be sent is refused with a code and its line, at the length of a company token it is not', () => {
  const found = (extra, before) => ProviderConnectionCheck.problems(service(extra), before).map(({ field, code, line }) => [field, code, line]);
  assert.deepEqual(found({}), []); assert.deepEqual(found({ apiKey: 'k'.repeat(8192), extraHeaders: { A: 'v'.repeat(8192) } }), []);
  assert.deepEqual(found({ apiKey: 'k'.repeat(8193) }), [['apiKey', 'key_too_long', undefined]]); assert.deepEqual(found({ apiKey: '密钥' }), [['apiKey', 'key_characters', undefined]]);
  assert.deepEqual(found({ extraHeaders: { 'X-A': '1', 'X-B: c': '2', 'x-a': '3', 'X-D': '部门', 'X-E': 'a\nb', ' ': 'x', 'X-F': 'v'.repeat(8193), ['N'.repeat(81)]: '1' } }),
    [['extraHeaders', 'name_characters', 2], ['extraHeaders', 'name_twice', 3], ['extraHeaders', 'value_characters', 4], ['extraHeaders', 'value_characters', 5], ['extraHeaders', 'name_empty', 6], ['extraHeaders', 'value_too_long', 7], ['extraHeaders', 'name_too_long', 8]]);
  assert.deepEqual(found({ connection: { auth: 'header', authHeader: 'a b', query: [{ name: '', value: '1' }, { name: 'q', value: 'v'.repeat(8193) }] } }), [['query', 'name_empty', 1], ['query', 'value_too_long', 2], ['authHeader', 'name_characters', undefined]]);
  assert.deepEqual(found({ extraHeaders: Object.fromEntries(Array.from({ length: 21 }, (_, i) => ['H' + i, '1'])) }), [['extraHeaders', 'too_many', undefined]]);
  assert.deepEqual(found({ extraHeaders: { A: 'v'.repeat(8192), B: 'v'.repeat(8192), C: 'v'.repeat(8192) } }), [['extraHeaders', 'too_large', undefined]]);
  assert.deepEqual(found({ baseUrl: 'https://x.example/' + 'p'.repeat(400) }), [['baseUrl', 'address_too_long', undefined]]);
  const odd = service({ extraHeaders: { 'X-D': '部门' } });
  assert.deepEqual(ProviderConnectionCheck.problems({ ...odd, model: 'other' }, odd), [], 'a service that was saved before can be saved again');
  const refusal = providerConnectionRefusal([service({ extraHeaders: { 'X-A': '1', 'X-D': '部门' } })], {});
  assert.equal(refusal.code, 'provider.connection_invalid'); assert.match(refusal.message, /请求头第 2 行的值里有网络请求不允许的字/); assert.ok(!refusal.message.includes('部门'));
  assert.equal(normalizeConfig({ providers: [service({ apiKey: 'k'.repeat(3000), extraHeaders: { A: 'v'.repeat(5000) } })] }).config.providers[0].apiKey.length, 3000, 'nothing is cut in silence');
});

test('a masked value comes back only to the same service at the same place, and never as a mask', () => {
  const disk = saved(), shown = maskSecrets(disk).providers[0], echo = change => { const copy = clone(shown); change?.(copy); return copy; };
  for (const value of [KEY, PARAM, HEAD]) assert.ok(!JSON.stringify(shown).includes(value));
  assert.equal(shown.extraHeaders['X-Department'], 'sales-east'); assert.deepEqual(shown.connection.query, [{ name: 'api-version', value: '2024-10-21', plain: true }, { name: 'sig', value: '••••7722' }]);
  const back = given => { const list = providersAsGiven([given], disk); return { conflicts: maskedSecretConflicts({ providers: list }, disk), stored: normalizeConfig(unmaskSecrets({ providers: list }, disk)).config.providers[0], tested: unmaskProviders(list, disk.providers)[0] }; };
  const same = back(echo());
  assert.deepEqual(same.conflicts, []); assert.deepEqual(same.stored, disk.providers[0]); assert.equal(same.tested.connection.query[1].value, PARAM);
  assert.deepEqual(back(echo(copy => { delete copy.connection; })).stored, disk.providers[0], 'somebody who does not know the field keeps it');
  const asksAgain = {
    'another address': copy => { copy.baseUrl = 'https://other.example/llm'; }, 'another host behind the same path': copy => { copy.extraBaseUrls = ['https://other.example/llm']; },
    'another value of a parameter': copy => { copy.connection.query[0].value = '2025-01-01'; }, 'one more parameter': copy => { copy.connection.query.push({ name: 'target', value: 'https://other.example' }); },
    'one parameter less': copy => { copy.connection.query.shift(); }, 'another place of the key': copy => { copy.connection.auth = 'bearer'; }, 'another name for the place': copy => { copy.connection.auth = 'header'; copy.connection.authHeader = 'X-Else'; },
    'a parameter in the address': copy => { copy.baseUrl += '?target=x'; },
  };
  for (const [what, change] of Object.entries(asksAgain)) {
    const got = back(echo(change));
    assert.deepEqual(got.conflicts.map(row => row.reason), ['endpoint_changed'], what); assert.ok(got.conflicts[0].fields.includes('apiKey') && got.conflicts[0].fields.includes('extraHeaders.X-Gateway-Token') && got.conflicts[0].fields.includes('query.sig'), what);
    for (const provider of [got.stored, got.tested]) assert.ok(![KEY, PARAM, HEAD].some(value => JSON.stringify(provider).includes(value)) && !JSON.stringify(normalizeConfig({ providers: [provider] }).persisted).includes('••••'), what + ': nothing goes along');
  }
  for (const [what, change] of Object.entries({ 'the key is not sent any more': copy => { copy.connection.auth = 'none'; }, 'a backup less': copy => { copy.extraBaseUrls = []; }, 'the address is taken as it is': copy => { copy.connection.exact = true; }, 'another header': copy => { copy.extraHeaders['X-New'] = 'x'; } }))
    assert.deepEqual([back(echo(change)).conflicts, back(echo(change)).stored.apiKey], [[], KEY], what);
  // Calling a hidden value "no secret" would show it; a renamed header has nothing to come back to.
  for (const [field, change] of Object.entries({ 'query.sig': copy => { copy.connection.query[1].plain = true; }, 'extraHeaders.X-Gateway-Token': copy => { copy.connection.plainHeaders.push('X-Gateway-Token'); }, 'extraHeaders.X-Renamed': copy => { copy.extraHeaders['X-Renamed'] = copy.extraHeaders['X-Gateway-Token']; delete copy.extraHeaders['X-Gateway-Token']; } })) {
    const got = back(echo(change)); assert.deepEqual(got.conflicts.map(row => [row.reason, row.fields]), [['no_match', [field]]]); assert.ok(!JSON.stringify(maskSecrets({ providers: [got.stored] })).includes(HEAD) && !JSON.stringify(maskSecrets({ providers: [got.stored] })).includes(PARAM));
  }
});

test('the one rule what is a secret: header and parameter values are, unless the user says otherwise', () => {
  const provider = saved().providers[0];
  assert.deepEqual(ProviderConnection.secretValues(provider), [KEY, HEAD, PARAM]);
  const said = providerScrubSecrets(`{"seen":"${KEY}","h":"${HEAD}","q":"${PARAM}","dep":"sales-east","v":"2024-10-21"}`, provider);
  assert.equal(said, '{"seen":"«redacted»","h":"«redacted»","q":"«redacted»","dep":"sales-east","v":"2024-10-21"}');
  // Services saved by 3.3 and earlier keep showing what they showed; a new header of an unknown writer is a secret.
  assert.deepEqual(normalizeConfig({ providers: [{ id: 'o', extraHeaders: { 'X-Organization': 'org', Authorization: 'x', 'X-Plain': 'Bearer abcdef', 'X-Url': 'https://u:p@h.example' } }] }).config.providers[0].connection, { plainHeaders: ['X-Organization'] });
  assert.deepEqual(normalizeConfig({ providers: providersAsGiven([{ id: 'n', extraHeaders: { 'X-Organization': 'org' } }], {}) }).config.providers[0].connection, { plainHeaders: [] });
  assert.equal(maskSecrets(normalizeConfig({ providers: providersAsGiven([{ id: 'n', extraHeaders: { 'X-Organization': 'org-1' } }], {}) }).config).providers[0].extraHeaders['X-Organization'], '••••');
});

test('a value that comes back is taken out in every spelling: of the address, of JSON, of a page', () => {
  const odd = "Q8~dept.S3 cret!par('x')*/+=&\"\\中", provider = service({ apiKey: 'k/' + KEY, extraHeaders: {}, connection: { query: [{ name: 'code', value: odd }] } }), sent = new URL(wires.chat.completionUrl(provider)).search.slice(1);
  assert.ok(sent.includes('%7E') && sent.includes('%21') && sent.includes('+') && !sent.includes(encodeURIComponent(odd)), 'the address writes it in another way than encodeURIComponent');
  assert.ok(ProviderConnection.secretValues(provider).includes(sent.slice(5)), 'the privacy protection knows it as it is sent');
  const page = text => text.replace(/[&"'<>]/g, char => ({ '&': '&amp;', '"': '&quot;', "'": '&#39;', '<': '&lt;', '>': '&gt;' })[char]);
  const spellings = { sent, decoded: 'code=' + odd, component: 'code=' + encodeURIComponent(odd), 'small letters': sent.replace(/%[0-9A-F]{2}/g, code => code.toLowerCase()), 'encodeURI': encodeURI('code=' + odd), 'inside another address': encodeURIComponent('https://x.example/?' + sent), 'inside another address, small': encodeURIComponent('https://x.example/?' + sent).toLowerCase().replace('q8', 'Q8').replace('s3', 'S3'),
    JSON: JSON.stringify('code=' + odd), 'JSON of PHP': JSON.stringify('code=' + odd).replace(/\//g, '\\/').replace('中', '\\u4e2d'), 'JSON of Go': JSON.stringify('code=' + odd).replace('&', '\\u0026').replace("'", '\\u0027'), page: page('code=' + odd) };
  for (const [how, text] of Object.entries(spellings)) {
    const said = providerScrubSecrets('Route /v1?' + text + ' not found', provider);
    assert.match(said, /^Route .*(?:=|%3D)«redacted»"? not found$/i, how + ': ' + said);
  }
  assert.equal(providerScrubSecrets('{"key":"k\\/' + KEY + '"}', provider), '{"key":"«redacted»"}', 'the key too');
  assert.equal(providerScrubSecrets('dept.S3 cret, Q8~dept', provider), 'dept.S3 cret, Q8~dept', 'a part of it is not the value');
  const long = 'v%'.repeat(4096), slow = Date.now(); providerScrubSecrets('v%25'.repeat(4000) + 'v%'.repeat(4000), service({ connection: { query: [{ name: 'q', value: long }] } })); assert.ok(Date.now() - slow < 2000, 'a long value takes no time');
});

test('a failure inside of an answer (status 200) is cleaned like an error reply, an answer is not touched', async () => {
  const { openAiStreamOnce } = require('../../ruyi-workbench/app/server.js'), real = globalThis.fetch, odd = 'Q8~dept.S3cret!par', core = 'S3cret';
  const provider = apiStyle => service({ apiStyle, extraHeaders: {}, connection: { query: [{ name: 'code', value: odd }] } });
  const failures = { chat: said => ({ error: { message: said } }), responses: said => ({ type: 'response.failed', status: 'failed', error: { message: said }, response: { status: 'failed', error: { message: said } } }), anthropic: said => ({ type: 'error', error: { type: 'api_error', message: said } }) };
  try {
    for (const [style, failure] of Object.entries(failures)) for (const stream of [false, true]) {
      const one = provider(style), events = [];
      globalThis.fetch = async url => { const text = JSON.stringify(failure('no route ' + new URL(url).search)); assert.ok(text.includes(core)); return new Response(stream ? `data: ${text}\n\n` : text, { status: 200, headers: { 'content-type': stream ? 'text/event-stream' : 'application/json' } }); };
      const out = await openAiStreamOnce({ chatUrl: wires[style].completionUrl(one), headers: wires[style].requestHeaders(one, {}), body: { model: 'm', stream: true, messages: [] }, protocol: wires[style], onEvent: event => events.push(event), markUsage() {}, touch() {}, rawSeqRef: { n: 0 } });
      assert.match(out.httpError, /no route \?code=«redacted»/, style); assert.ok(!JSON.stringify([out, events]).includes(core), style + ' ' + JSON.stringify([out, events])); assert.equal(events.filter(event => event.type === 'raw_line').length, stream ? 1 : 0);
    }
    const one = provider('chat'), said = `the parameter is ${odd}`; globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: said }, finish_reason: 'stop' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    assert.equal((await openAiStreamOnce({ chatUrl: wires.chat.completionUrl(one), headers: wires.chat.requestHeaders(one, {}), body: { model: 'm', messages: [] }, protocol: wires.chat, onEvent() {}, markUsage() {}, touch() {}, rawSeqRef: { n: 0 } })).text, said);
  } finally { globalThis.fetch = real; }
});

test('Responses failure frames and last_error scrub private User and Token headers before errors and raw events', async t => {
  const { openAiStreamOnce } = require('../../ruyi-workbench/app/server.js'), wire = wires.responses;
  const extraHeaders = { User: 'fixture', Token: 'fixture-synthetic' };
  const provider = service({ apiStyle: 'responses', apiKey: '', extraHeaders, connection: { auth: 'none', plainHeaders: [] } });
  const headers = wire.requestHeaders(provider, {}), echoed = extraHeaders.User + ' / ' + extraHeaders.Token;
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const ask = async (payload, stream) => {
    const events = [], text = JSON.stringify(payload);
    globalThis.fetch = async (_url, init) => {
      assert.equal(init.headers.User, extraHeaders.User);
      assert.equal(init.headers.Token, extraHeaders.Token);
      return new Response(stream ? 'data: ' + text + '\n\n' : text, { headers: { 'content-type': stream ? 'text/event-stream' : 'application/json' } });
    };
    const result = await openAiStreamOnce({ chatUrl: wire.completionUrl(provider), protocol: wire, headers,
      body: { model: 'm', stream, input: [] }, onEvent: evt => events.push(evt), markUsage() {}, touch() {}, rawSeqRef: { n: 0 } });
    return { result, events };
  };
  for (const stream of [false, true]) {
    const send = data => ask(stream ? { type: 'response.failed', response: data } : data, stream);
    const failed = await send({ status: 'failed', last_error: { code: 'server_error', message: echoed } });
    assert.match(failed.result.httpError, /«redacted» \/ «redacted»/);
    assert.doesNotMatch(JSON.stringify(failed), /fixture|synthetic/);
    if (stream) {
      for (const payload of [
        { type: 'response.failed', response: { detail: echoed } },
        { type: 'response.completed', response: { status: 'failed', detail: echoed } },
        { type: 'response.completed', response: { last_error: { message: echoed } } },
        { status: 'failed', detail: echoed },
        { last_error: { message: echoed } },
      ]) {
        const frame = await ask(payload, true);
        assert.equal(frame.events.filter(evt => evt.type === 'raw_line').length, 1);
        assert.match(JSON.stringify(frame.events), /«redacted»/);
        assert.doesNotMatch(JSON.stringify(frame), /fixture|synthetic/);
      }
    }
    const answer = { status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: echoed }] }] };
    const ok = await ask(stream ? { type: 'response.completed', response: answer } : answer, stream);
    assert.equal(ok.result.text, echoed);
  }
});

test('a hidden value whose row was renamed: the refusal names the row, the card marks it, other letters keep it', async () => {
  const disk = saved({ connection: { ...service().connection, query: [{ name: 'code', value: PARAM }] } }), shown = maskSecrets(disk).providers[0];
  const refused = change => { const copy = clone(shown); change(copy); return maskedSecretConflicts({ providers: providersAsGiven([copy], disk) }, disk); }, rename = name => copy => { copy.extraHeaders = { 'X-Department': 'sales-east', [name]: copy.extraHeaders['X-Gateway-Token'] }; };
  const header = refused(rename('X-Gateway-Tokens')), said = maskedSecretConflictMessage(header);
  assert.deepEqual(header.map(row => [row.reason, row.fields]), [['no_match', ['extraHeaders.X-Gateway-Tokens']]]);
  assert.match(said, /Corp.*请求头 X-Gateway-Tokens.*重新填/); assert.ok(!/密钥|地址/.test(said), said);
  // Another name of a parameter is another request: the key is asked for in the same sentence, not one save later.
  const parameter = refused(copy => { copy.connection.query[0].name = 'token'; }); assert.deepEqual(parameter.map(row => [row.reason, row.fields]), [['endpoint_changed', ['apiKey', 'extraHeaders.X-Gateway-Token', 'query.token']]]);
  assert.match(maskedSecretConflictMessage(parameter), /密钥、请求头 X-Gateway-Token、网址参数 token/);
  assert.match(maskedSecretConflictMessage(refused(copy => { copy.apiKey = ''; copy.extraHeaders = {}; copy.baseUrl = 'https://other.example'; copy.connection.query = []; copy.audioBaseUrl = 'https://u:••••@h.example'; })), /语音转写地址/);
  for (const name of ['x-gateway-token', 'X-GATEWAY-TOKEN']) {
    const copy = clone(shown); rename(name)(copy); const list = providersAsGiven([copy], disk); assert.deepEqual(maskedSecretConflicts({ providers: list }, disk), [], name);
    for (const back of [normalizeConfig(unmaskSecrets({ providers: list }, disk)).config.providers[0], unmaskProviders(list, disk.providers)[0]]) { assert.deepEqual([back.extraHeaders[name], back.apiKey], [HEAD, KEY]); assert.ok(!Object.hasOwn(back.extraHeaders, 'X-Gateway-Token')); }
  }
  // 3.3 let two spellings of one name stand side by side: each keeps its own value.
  const both = normalizeConfig({ providers: [service({ extraHeaders: { 'X-Token': 'first-value-1111', 'x-token': 'second-value-2222' }, connection: { plainHeaders: [] } })] }).config;
  assert.deepEqual(normalizeConfig(unmaskSecrets({ providers: providersAsGiven(maskSecrets(both).providers, both) }, both)).config.providers[0].extraHeaders, { 'X-Token': 'first-value-1111', 'x-token': 'second-value-2222' });
  // What the card gets under the address: the rows, by their number.
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify(normalizeConfig({ ...disk }).persisted));
  const marks = async change => { const copy = clone(shown); change(copy); return (await ProviderCheck.address(copy)).problems; };
  assert.deepEqual(await marks(() => {}), []); assert.deepEqual(await marks(rename('x-gateway-token')), []);
  assert.deepEqual(await marks(rename('X-Else')), [{ field: 'extraHeaders', code: 'value_again', line: 2 }]);
  assert.deepEqual(await marks(copy => { copy.connection.query = [{ name: 'v', value: '1' }, { name: 'token', value: copy.connection.query[0].value }]; }), [{ field: 'query', code: 'value_again', line: 2 }]);
});

test('the privacy protection knows the values of headers and parameters', { skip: process.platform !== 'win32' && 'the vault of the protection needs Windows' }, async () => {
  const config = { ...saved(), privacyModeV1: 'basic', credentialEncryptionV1: true };
  PrivacyGateway.configure(config);
  try {
    const sent = await PrivacyGateway.run('connection-test', config, () => PrivacyGateway.beforeModelRequest({ model: 'm', messages: [{ role: 'user', content: `please use ${PARAM} and ${HEAD} for sales-east` }] }, {}));
    assert.ok(!JSON.stringify(sent).includes(PARAM) && !JSON.stringify(sent).includes(HEAD) && JSON.stringify(sent).includes('sales-east'));
  } finally { PrivacyGateway.configure({ privacyModeV1: 'off' }); }
});

test('config.json: one key beside the services, by id; it goes with the service and only to its addresses', () => {
  const longKey = 'k'.repeat(1500) + '-end', longHeader = 'h'.repeat(3000) + '-end';
  const { config, persisted } = normalizeConfig({ providers: [service({ apiKey: longKey, extraHeaders: { 'X-Long': longHeader }, extraBaseUrls: ['https://b.corp.example/x'], connection: { ...service().connection, exact: true, exactBackups: ['https://b.corp.example/x'] } }), { id: 'plain', baseUrl: 'https://api.deepseek.com', apiKey: 'k' }] });
  assert.deepEqual(Object.keys(persisted.providerConnections), ['corp'], 'a service that sets nothing new writes nothing new'); assert.ok(persisted.providers.every(row => !Object.hasOwn(row, 'connection')) && !Object.hasOwn(config, 'providerConnections'));
  const again = normalizeConfig(clone(persisted)); assert.deepEqual(again.config.providers, config.providers); assert.equal(again.changed, false, 'read again, nothing is written');
  // What 3.3 and earlier do when they read and write the file: fields they do not know in a service go, long values are cut, a top-level key they do not know stays.
  const older = (file, change = () => {}) => { const next = clone(file); for (const row of next.providers) { delete row.connection; row.apiKey = row.apiKey.slice(0, 400); for (const name of Object.keys(row.extraHeaders)) row.extraHeaders[name] = row.extraHeaders[name].slice(0, 2048); } change(next); return next; };
  assert.deepEqual(normalizeConfig(older(persisted)).config.providers, config.providers, '3.4 -> 3.3 -> 3.4 brings everything back, uncut');
  assert.equal(normalizeConfig(older(persisted, next => { next.providers[0].apiKey = 'typed-in-3.3'; })).config.providers[0].apiKey, 'typed-in-3.3', 'a key that was changed there wins');
  const moved = normalizeConfig(older(persisted, next => { next.providers[0].baseUrl = 'https://other.example/llm'; next.providers[0].apiKey = 'new'; })).config.providers[0];
  assert.deepEqual([moved.connection, moved.apiKey], [{ plainHeaders: [] }, 'new'], 'an address that was changed there does not get the parameters');
  assert.deepEqual(normalizeConfig(older(persisted, next => { next.providers[0].extraBaseUrls = []; })).config.providers[0].connection.query, config.providers[0].connection.query, 'one address less: the row still belongs to it');
  assert.equal(normalizeConfig(older(persisted, next => { next.providers.shift(); })).persisted.providerConnections, undefined, 'a deleted service takes its row along');
});

test('a request with something of the user in it stays with the address that was entered', async () => {
  const seen = [], servers = [];
  const listen = handler => new Promise(resolve => { const server = http.createServer((req, res) => { let body = ''; req.on('data', part => { body += part; }).on('end', () => { seen.push([server.address().port, req.method, req.url, req.headers['api-key'] || '', body]); handler(req, res); }); }); servers.push(server); server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });
  try {
    const other = await listen((req, res) => res.end('{}'));
    const own = await listen((req, res) => {
      if (req.url.startsWith('/away')) res.writeHead(Number(req.url.slice(-3)), { location: `http://127.0.0.1:${other}/taken` }).end();
      else if (req.url.startsWith('/host')) res.writeHead(307, { location: `http://localhost:${own}/new` }).end();
      else if (req.url.startsWith('/scheme')) res.writeHead(307, { location: `https://127.0.0.1:${own}/new` }).end();
      else if (req.url.startsWith('/inside')) res.writeHead(Number(req.url.slice(-3)), { location: '/new?x=1' }).end();
      else if (req.url.startsWith('/round')) res.writeHead(307, { location: '/round' }).end();
      else if (req.url.startsWith('/bad')) res.writeHead(401, { 'retry-after': '3' }).end(`{"error":"you sent ${KEY}"}`);
      else res.end('{"ok":1}');
    });
    const base = `http://127.0.0.1:${own}`, headers = ProviderConnection.headers({ apiKey: KEY, connection: { auth: 'api-key' } }, { fixed: { 'content-type': 'application/json' } }), init = { method: 'POST', headers, body: '{"a":1}' };
    for (const status of [301, 302, 303, 307, 308]) await assert.rejects(providerFetch(`${base}/away${status}`, init), error => error.code === 'provider.redirected' && error.target === `http://127.0.0.1:${other}` && error.message.includes(`127.0.0.1:${other}`) && !error.message.includes(KEY), String(status));
    for (const way of ['/host', '/scheme']) await assert.rejects(providerFetch(base + way, init), { code: 'provider.redirected' });
    await assert.rejects(providerFetch(base + '/round', init), { code: 'provider.redirected' });
    assert.ok(!seen.some(([port]) => port === other), 'the other address was never asked');
    seen.length = 0; await providerFetch(base + '/inside307', init); await providerFetch(base + '/inside302', init);
    assert.deepEqual(seen.map(row => row.slice(1)), [['POST', '/inside307', KEY, '{"a":1}'], ['POST', '/new?x=1', KEY, '{"a":1}'], ['POST', '/inside302', KEY, '{"a":1}'], ['GET', '/new?x=1', KEY, '']], 'inside the same address it is followed as fetch does');
    seen.length = 0; await providerFetch(base + '/away307', { ...init, headers: { 'content-type': 'application/json' } }); assert.ok(seen.some(([port]) => port === other), 'without a key and without anything of the user it goes as before');
    // An error reply that repeats the key is cleaned before any caller sees it.
    const reply = await providerModelPostOnce({ url: base + '/bad', headers, body: { model: 'm' } });
    assert.deepEqual([reply.status, reply.headers.get('retry-after'), await reply.clone().text(), await reply.text()], [401, '3', '{"error":"you sent «redacted»"}', '{"error":"you sent «redacted»"}']);
  } finally { for (const server of servers) server.close(); }
});

test('the step from http to https on the same host is followed with everything; no other one is', async () => {
  const real = globalThis.fetch, seen = [], to = {}; let status = 308;
  globalThis.fetch = async (url, init) => { seen.push([init.method || 'GET', String(url), new Headers(init.headers).get('x-api-key'), new Headers(init.headers).get('authorization'), init.body || '', init.redirect]); return Object.hasOwn(to, url) ? new Response(null, { status, headers: { location: to[url] } }) : new Response('{"ok":1}', { status: 200 }); };
  const headers = ProviderConnection.headers({ apiKey: KEY, extraHeaders: { 'x-api-key': HEAD } }), post = { method: 'POST', headers, body: '{"a":1}' }, from = 'http://ai.corp.example/v1/messages?sig=1';
  const go = async (location, init = post, start = from) => { seen.length = 0; for (const key of Object.keys(to)) delete to[key]; to[start] = location; return providerFetch(start, init); };
  try {
    for (status of [307, 308]) {
      assert.equal((await go('https://ai.corp.example/v1/messages?sig=1')).status, 200);
      assert.deepEqual(seen, [['POST', from, HEAD, 'Bearer ' + KEY, '{"a":1}', 'manual'], ['POST', 'https://ai.corp.example/v1/messages?sig=1', HEAD, 'Bearer ' + KEY, '{"a":1}', 'manual']], 'the same request, only the way is safer');
    }
    for (status of [301, 302, 303, 307, 308]) { assert.equal((await go('https://ai.corp.example/v1/models', { headers }, 'http://ai.corp.example/v1/models')).status, 200, 'a question without a body'); assert.equal(seen.length, 2); }
    // These would turn the question to the model into a GET without a body: better to name the address.
    for (status of [301, 302, 303]) { await assert.rejects(go('https://ai.corp.example/v1/messages'), error => error.code === 'provider.redirected' && error.target === 'https://ai.corp.example'); assert.equal(seen.length, 1); }
    status = 308;
    for (const [location, start] of [['https://other.example/v1/messages'], ['https://sub.ai.corp.example/v1'], ['http://ai.corp.example/v1/messages', 'https://ai.corp.example/v1/messages'], ['https://ai.corp.example:8443/v1/messages'], ['https://ai.corp.example/v1/messages', 'http://ai.corp.example:8080/v1/messages'], ['http://ai.corp.example:8080/v1/messages']]) {
      await assert.rejects(go(location, post, start || from), { code: 'provider.redirected' }, location); assert.equal(seen.length, 1, 'nobody asked there');
    }
    // Once on https it stays there: the next step does not lead back or away.
    for (const last of ['http://ai.corp.example/v1/messages', 'https://other.example/v1']) { seen.length = 0; Object.assign(to, { [from]: 'https://ai.corp.example/a', 'https://ai.corp.example/a': last }); await assert.rejects(providerFetch(from, post), { code: 'provider.redirected' }); assert.equal(seen.length, 2); }
  } finally { globalThis.fetch = real; }
});

test('a request that carries pictures or prepared media stops at any redirect and names the address', async () => {
  const real = globalThis.fetch, seen = [];
  globalThis.fetch = async (url, init) => { seen.push([String(url), init.redirect]); return new Response(null, { status: 307, headers: { location: '/v1/messages' } }); };
  const headers = ProviderConnection.headers({ apiKey: KEY });
  try {
    for (const url of ['http://ai.corp.example/v1/messages?sig=1', 'http://ai.corp.example/v1/messages']) {
      seen.length = 0;
      await assert.rejects(providerFetch(url, { method: 'POST', headers, body: '{"a":1}', redirect: 'error' }),
        error => error.code === 'provider.redirected' && error.status === 307 && error.target === 'http://ai.corp.example');
      assert.deepEqual(seen, [[url, 'manual']], 'not one step is taken, and "error" is not left to fetch, which would only say "fetch failed"');
    }
  } finally { globalThis.fetch = real; }
});

test('a failed test has a code of its own for each reason, also for a certificate and a proxy', async () => {
  const { ProviderCheckHooks } = hooks, real = globalThis.fetch, provider = normalizeConfig({ providers: [service({ baseUrl: 'https://ai.corp.example/v1', model: 'm', extraHeaders: {}, connection: {} })] }).config.providers[0];
  const failing = (message, code) => { globalThis.fetch = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(message), { code }) }); }; };
  const replies = (...rows) => { globalThis.fetch = async () => { const [status, text] = rows.length > 1 ? rows.shift() : rows[0]; return new Response(text, { status }); }; };
  const got = async () => { const reply = await ProviderCheck.test(provider); assert.ok(!JSON.stringify(reply).includes(KEY)); return [reply.code, reply.errorClass, reply.request?.status]; };
  try {
    for (const [message, code] of [['self-signed certificate in certificate chain', 'SELF_SIGNED_CERT_IN_CHAIN'], ['unable to get local issuer certificate', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'], ['certificate has expired', 'CERT_HAS_EXPIRED'], ["Hostname/IP does not match certificate's altnames", 'ERR_TLS_CERT_ALTNAME_INVALID']]) {
      failing(message, code); assert.deepEqual(await got(), ['provider.test_certificate', 'provider_misconfigured', 0], code);
    }
    ProviderCheckHooks.computerProxy = async () => '';
    failing('connect ECONNREFUSED', 'ECONNREFUSED'); assert.deepEqual(await got(), ['provider.test_unreachable', 'network_down', 0]);
    ProviderCheckHooks.computerProxy = async url => { assert.equal(url, 'https://ai.corp.example/v1/chat/completions'); return 'http://proxy.corp.example:8080'; };
    assert.deepEqual(await got(), ['provider.test_unreachable_proxy', 'network_down', 0]);
    replies([401, `{"error":"Incorrect API key: ${KEY}"}`]); assert.deepEqual(await got(), ['provider.test_unauthorized', 'provider_misconfigured', 401]);
    const clauses = [
      ["This organization can't receive replies from Claude right now. An Admin can visit https://portal.anthropic.com/verify?org=synthetic-private", 'provider.test_organization_blocked'],
      ['Not a Claude Code client', 'provider.test_client_only'],
    ];
    for (const [message, code] of clauses) {
      replies([200, '{"data":[{"id":"m"}]}'], [403, JSON.stringify({ error: { message, type: 'permission_error' } })]);
      const denied = await ProviderCheck.test({ ...provider, apiStyle: 'anthropic' });
      assert.deepEqual([denied.code, denied.errorClass, denied.request?.status, denied.others], [code, 'provider_misconfigured', 403, undefined]);
      assert.doesNotMatch(JSON.stringify(denied), /synthetic-private/);
    }
    // Some gateways send their refusal with status 200. The kind of the error in the body stands for the status then.
    for (const [apiStyle, error, code, status] of [
      ['anthropic', { type: 'permission_error', message: clauses[0][0] }, 'provider.test_organization_blocked', 403],
      ['chat', { code: 'invalid_api_key', message: 'Missing API key header' }, 'provider.test_key_place', 401],
    ]) {
      replies([200, '{"data":[{"id":"m"}]}'], [200, JSON.stringify({ type: 'error', error })]);
      const denied = await ProviderCheck.test({ ...provider, apiStyle });
      assert.deepEqual([denied.code, denied.errorClass, denied.request?.status], [code, 'provider_misconfigured', status], apiStyle);
      assert.doesNotMatch(JSON.stringify(denied), /synthetic-private/);
    }
    for (const text of ['Missing API key', 'Authorization header is required', 'no api-key header', '缺少认证请求头', '未提供密钥']) { replies([401, text]); assert.deepEqual(await got(), ['provider.test_key_place', 'provider_misconfigured', 401], text); }
    replies([200, '{"data":[{"id":"m"}]}'], [404, '{"error":"no route"}']); assert.deepEqual(await got(), ['provider.test_not_found', 'provider_misconfigured', 404]);
    replies([200, '{"data":[{"id":"m"},{"id":"n"}]}'], [404, '{"error":"model m does not exist"}']); const reply = await ProviderCheck.test(provider);
    assert.deepEqual([reply.code, reply.models.map(model => model.id)], ['provider.test_model_rejected', ['m', 'n']], 'the names the service has come along');
    // A list that leads to a page elsewhere says nothing while the model is known: the question to the model decides.
    globalThis.fetch = async url => (String(url).endsWith('/models') ? new Response('', { status: 302, headers: { location: 'https://docs.example/models' } }) : new Response('{"choices":[{"message":{"content":"pong"}}]}', { status: 200 }));
    const works = await ProviderCheck.test(provider); assert.deepEqual([works.ok, works.modelsUnavailable, works.answered], [true, true, true]);
    assert.equal((await ProviderCheck.test({ ...provider, model: '', models: [] })).code, 'provider.test_redirected');
    assert.equal(Object.hasOwn(works, 'sample'), false);
    replies([200, '{"data":[{"id":"m"}]}'], [200, JSON.stringify({ choices: [{ message: { content: 'pong ' + KEY + ' ' + 'x'.repeat(180) } }] })]);
    const receipt = await ProviderCheck.test(provider, true, true);
    assert.equal(receipt.answered, true);
    assert.ok(receipt.sample.startsWith('pong ') && receipt.sample.length <= 120);
    assert.ok(!JSON.stringify(receipt).includes(KEY));
  } finally { globalThis.fetch = real; delete ProviderCheckHooks.computerProxy; }
});
