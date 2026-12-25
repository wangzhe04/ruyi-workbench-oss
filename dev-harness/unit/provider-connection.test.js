'use strict';
// Plan 167, 接1: how a service is connected (01w ProviderConnection), and everything around it that must never lose or show a value.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-provider-connection-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root; process.env.RUYI_HOME = root;
after(() => fs.rmSync(root, { recursive: true, force: true }));
const { PROVIDER_WIRE_PROTOCOLS: wires, normalizeConfig, maskSecrets, unmaskSecrets, unmaskProviders, maskedSecretConflicts, providerConnectionTestHooks: hooks } = require('../../ruyi-workbench/app/server.js');
const { ProviderConnection, ProviderConnectionCheck, providersAsGiven, providerConnectionRefusal, providerFetch, providerModelPostOnce, providerScrubSecrets, PrivacyGateway } = hooks;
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

test('the privacy protection knows the values of headers and parameters', async () => {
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

test('a failed test has a code of its own for each reason, also for a certificate and a proxy', async () => {
  const { ProviderCheck, ProviderCheckHooks } = hooks, real = globalThis.fetch, provider = normalizeConfig({ providers: [service({ baseUrl: 'https://ai.corp.example/v1', model: 'm', extraHeaders: {}, connection: {} })] }).config.providers[0];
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
    for (const text of ['Missing API key', 'Authorization header is required', 'no api-key header', '缺少认证请求头', '未提供密钥']) { replies([401, text]); assert.deepEqual(await got(), ['provider.test_key_place', 'provider_misconfigured', 401], text); }
    replies([200, '{"data":[{"id":"m"}]}'], [404, '{"error":"no route"}']); assert.deepEqual(await got(), ['provider.test_not_found', 'provider_misconfigured', 404]);
    replies([200, '{"data":[{"id":"m"},{"id":"n"}]}'], [404, '{"error":"model m does not exist"}']); const reply = await ProviderCheck.test(provider);
    assert.deepEqual([reply.code, reply.models.map(model => model.id)], ['provider.test_model_rejected', ['m', 'n']], 'the names the service has come along');
    // A list that leads to a page elsewhere says nothing while the model is known: the question to the model decides.
    globalThis.fetch = async url => (String(url).endsWith('/models') ? new Response('', { status: 302, headers: { location: 'https://docs.example/models' } }) : new Response('{"choices":[{"message":{"content":"pong"}}]}', { status: 200 }));
    const works = await ProviderCheck.test(provider); assert.deepEqual([works.ok, works.modelsUnavailable, works.answered], [true, true, true]);
    assert.equal((await ProviderCheck.test({ ...provider, model: '', models: [] })).code, 'provider.test_redirected');
  } finally { globalThis.fetch = real; delete ProviderCheckHooks.computerProxy; }
});
