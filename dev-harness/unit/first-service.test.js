'use strict';
const { test, before, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage, tick } = require('../lib/page-dom');
const page = openPage(), { document } = page;
const address = 'https://service.example/v1', key = 'sk-fixture-only';
let readService, askFirstService, offerFirstService, settings, state, t;
before(async () => {
  ({ readService, askFirstService } = await page.load('first-service.js'));
  ({ offerFirstService } = await page.load('look-first.js'));
  ({ state } = await page.load('state.js'));
  const lang = await page.load('i18n.js');
  await lang.setLocale('zh-CN'); t = lang.t;
  settings = (await page.load('provider-settings.js')).createProviderSettingsDomain();
});

test('Chinese and English labels, bare lines, JSON and a full messages endpoint', () => {
  for (const source of [
    [address, key, 'deepseek-chat'].join('\n'),
    ['网址：' + address, '密钥: ' + key, '模型：deepseek-chat'].join('\r\n'),
    ['export OPENAI_BASE_URL="' + address + '"', 'OPENAI_API_KEY=' + key, 'MODEL = deepseek-chat'].join('\n'),
    JSON.stringify({ baseUrl: address, api_key: key, model: 'deepseek-chat' }),
  ]) {
    const { issue, draft } = readService(source);
    assert.equal(issue, '');
    assert.deepEqual([draft.baseUrl, draft.apiKey, draft.model], [address, key, 'deepseek-chat']);
  }
  const { draft } = readService(address + '/messages\n' + key);
  assert.equal(draft.apiStyle, 'anthropic');
  assert.equal(draft.connection.exact, true);
});

test('address and key on one line, as they are sent in a chat', () => {
  for (const source of [`${address} ${key}`, `${key} ${address}`, `${address}, ${key}`, `${address}\t${key}`, `网址：${address} 密钥：${key}`, `网址: ${address}，密钥: ${key}`,
    `Base URL: ${address} API Key: ${key}`, `API 地址 ${address} 密钥 ${key}`, `export OPENAI_BASE_URL=${address}; export OPENAI_API_KEY=${key}`]) {
    const { issue, draft } = readService(source);
    assert.deepEqual([issue, draft.baseUrl, draft.apiKey], ['', address, key], source);
  }
  assert.equal(readService(`${address} Authorization: Bearer ${key}`).draft.connection.auth, 'bearer');
  const named = readService(`${address}，模型：deepseek-chat，密钥：${key}`); assert.deepEqual([named.issue, named.draft.model], ['', 'deepseek-chat']);
  const bare = readService(`${address} deepseek-chat ${key}`); assert.deepEqual([bare.issue, bare.draft.model, bare.draft.apiKey], ['review', '', key], 'a word without a label is put nowhere and asks for a look');
  for (const source of [`${address}?token=header,abc-12345678`, `export OPENAI_BASE_URL = ${address} OPENAI_API_KEY = demo-12345`, `${address} my key is abc-12345678`]) assert.equal(readService(source).draft.model, '', source);
  assert.equal(readService(`hello ${address} ${key}`).issue, 'review', 'a word that is not understood asks for a look');
  assert.equal(readService(`${address} https://other.example/v1 ${key}`).issue, 'address', 'two addresses are none');
  for (const two of [`${address} ${key} sk-another-one`, `${address},${key} sk-another-one`, `${address}\n${key},sk-another-one`, `${address}\n${key};sk-another-one`]) {
    const { issue, draft } = readService(two); assert.ok(issue, two); assert.deepEqual([draft.baseUrl, draft.apiKey], [address, ''], 'two keys are none, and none of them is in the address: ' + two);
  }
  for (const two of [`${address}\nAPI Key: ${key};sk-another-one`, `${address}\nAuthorization: Bearer ${key},sk-another-one`]) { const { issue, draft } = readService(two); assert.ok(issue, two); assert.equal(draft.apiKey, '', two); }
  for (const inside of [JSON.stringify({ baseUrl: `${address},${key}`, api_key: 'sk-another-one' }), `curl ${address},${key} -H "Authorization: Bearer sk-another-one"`]) { const { issue, draft } = readService(inside); assert.ok(issue, inside); assert.ok(!draft.baseUrl.includes(key), 'no key in the address: ' + inside); }
  for (const two of [`${address};https://other.example/v1 ${key}`, `网址：${address},https://other.example/v1 ${key}`]) assert.equal(readService(two).issue, 'address', two);
  const close = readService(`${address},${key}`); assert.deepEqual([close.issue, close.draft.baseUrl, close.draft.apiKey], ['', address, key], 'also without a space between them');
});

test('curl is data. Query values and headers stay secret, unknown options require review', () => {
  const source = 'curl -X POST "' + address + '/chat/completions?api-version=2024&token=opaque" \\\n' +
    ' -H "api-key: ' + key + '" -H "X-Department: east" -H "X-Gateway-Token: another" ' +
    " -d '{\"model\":\"corp-large\",\"messages\":[]}'";
  const { draft, issue } = readService(source);
  assert.equal(issue, '');
  assert.equal(draft.baseUrl, address + '/chat/completions');
  assert.equal(draft.model, 'corp-large');
  assert.equal(draft.connection.auth, 'api-key');
  assert.deepEqual(draft.extraHeaders, { 'X-Department': 'east', 'X-Gateway-Token': 'another' });
  assert.deepEqual(draft.connection.plainHeaders, []);
  assert.deepEqual(draft.connection.query, [{ name: 'api-version', value: '2024' }, { name: 'token', value: 'opaque' }]);
  const ignored = readService(source + ' --max-time 60 --connect-timeout ' + key + ' --unknown ' + key);
  assert.equal(ignored.issue, 'review');
  assert.deepEqual(ignored.unused, ['--max-time 60', '--connect-timeout']);
});

test('do not guess a destination or publish credentials as a model name or URL', () => {
  const valid = address + '\n' + key;
  for (const extra of ['\nhttps://other.example', '\nsk-other-value', '\nmodel=' + key, '\nother=data']) {
    assert.ok(readService(valid + extra).issue);
  }
  for (const url of ['https://name:secret@service.example', address + '/' + key, 'ftp://service.example']) {
    const result = readService(url + '\n' + key);
    assert.equal(result.issue, 'address');
    assert.equal(result.draft.baseUrl, '');
  }
  assert.equal(readService(address).issue, 'keyEmpty');
  assert.equal(readService(valid + '\nmodel=' + 'a'.repeat(121)).issue, 'model');
  assert.equal(readService('http://127.0.0.1:11434/v1').issue, '');
});

test('curl keeps the service separate from proxy and certificate arguments on all three line endings', () => {
  for (const continuation of ['\\', '^', String.fromCharCode(96)]) {
    const source = ['curl -k --proxy https://proxy.example --cert private-file', '"' + address + '/custom?token=opaque#"',
      '-H "Authorization: Bearer ' + key + '"'].join(' ' + continuation + '\r\n');
    const { draft, issue, unused } = readService(source);
    assert.equal(draft.baseUrl, address + '/custom');
    assert.equal(draft.connection.exact, true);
    assert.deepEqual(draft.connection.query, [{ name: 'token', value: 'opaque' }]);
    assert.equal(draft.apiKey, key);
    assert.equal(issue, 'review');
    assert.deepEqual(unused, ['-k', '--proxy', '--cert']);
  }
  assert.equal(readService(address + '#fragment\n' + key).issue, 'address');
});

test('ambiguous or misplaced private values stay out of visible fields', () => {
  for (const source of [address + '\nhttps://other.example', 'curl ' + address + ' https://other.example']) {
    assert.equal(readService(source + '\n' + key).draft.baseUrl, '');
  }
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJuYW1lIjoiZml4dHVyZSJ9.fake';
  for (const line of [jwt, 'model=' + jwt, 'model=' + key]) {
    assert.equal(readService(address + '\n' + line).draft.model, '');
  }
  const hidden = readService(address + '?token=opaque\n' + key + '\nX-opaque: private');
  assert.ok(hidden.issue);
  assert.ok(!JSON.stringify(Object.keys(hidden.draft.extraHeaders)).includes('opaque'));
});

test('a model list alone never counts as the answer, an echoed key is never chosen', async () => {
  for (const id of ['m', key]) {
    const calls = [], p = readService(address + '\n' + key).draft;
    const result = await askFirstService(p, async ({ provider, single }) => {
      calls.push([provider.model, single]);
      return provider.model ? { ok: true, answered: false } : { ok: true, models: [{ id }] };
    });
    assert.ok(!result.answered);
    assert.deepEqual(calls, id === key ? [['', true]] : [['', true], ['m', true]]);
  }
});

const find = selector => document.querySelector('.look-first ' + selector);
beforeEach(() => document.documentElement.setAttribute('data-look', 'next'));
afterEach(() => document.querySelector('.look-first')?.__cancel());
const press = keyName => page.button(t('look.first.' + keyName), find('.first-page')).click();
function options() {
  state.status = { providerPresets: [{ id: 'openai-compatible', label: 'Custom' }] };
  state.sessions = []; state.currentSession = null;
  state.config = { providers: [], useClaudeCode: false };
  return { state, firstProviderFields: settings.firstProviderFields, saveConfigPartial: async patch => {
    assert.equal(Object.hasOwn(patch, 'activeProvider'), false);
    if (patch.selectFirstChatProvider) state.config.activeProvider = patch.providers[0].id;
    Object.assign(state.config, patch);
    return true;
  }, updated() {} };
}

test('shows the destination while typing, asks before public HTTP or a vendor mismatch and forgets approval on edit', async () => {
  for (const [url, value] of [['http://gateway.example/v1', key], [address, 'sk-ant-fixture'], [address, 'sk-proj-fixture']]) {
    const opts = options(), sent = [];
    page.api = async (path, { body }) => {
      if (path === '/api/provider/address') return { address: url, problems: [] };
      sent.push(body.provider.baseUrl);
      return { ok: true, answered: false };
    };
    offerFirstService(opts, true);
    page.type(find('textarea'), url + '\n' + value + '\nmodel=m');
    assert.ok(find('.first-target')?.textContent.includes(new URL(url).host));
    press('connect'); await tick();
    assert.deepEqual(sent, []);
    assert.ok(find('.first-status').textContent.includes(new URL(url).host));
    assert.ok(!find('.first-page').textContent.includes(value));
    page.choose(find('[data-prov-field=baseUrl]'), 'http://replacement.example/v1');
    press('connect'); await tick();
    assert.deepEqual(sent, []);
    assert.ok(find('.first-status').textContent.includes('replacement.example'));
    press('confirm'); await tick();
    assert.deepEqual(sent, ['http://replacement.example/v1']);
    document.querySelector('.look-first').__cancel();
  }
});

test('a collapsed duplicate header still blocks a save and can be corrected', async () => {
  const opts = options();
  page.api = async url => url === '/api/status' ? { config: state.config } : { address, problems: [] };
  offerFirstService(opts, true);
  press('company');
  page.choose(find('[data-prov-field=baseUrl]'), address);
  const head = find('[data-conn=extraHeaders] button');
  head.click();
  page.type(find('[data-prov-field=extraHeadersName]'), 'X-Region');
  page.type(find('[data-prov-field=extraHeadersValue]'), 'east');
  page.button(t('provider.connection.add.extraHeaders'), find('.first-fields')).click();
  const names = () => find('.first-fields').querySelectorAll('[data-prov-field=extraHeadersName]');
  page.type(names()[1], 'x-region');
  head.click();
  press('company'); press('company');
  press('save'); await tick();
  assert.equal(state.config.providers.length, 0);
  assert.equal(names()[1].getAttribute('aria-invalid'), 'true');
  assert.equal(head.getAttribute('aria-expanded'), 'true');
  page.type(names()[1], 'X-Group');
  page.type(find('.first-fields').querySelectorAll('[data-prov-field=extraHeadersValue]')[1], 'blue');
  press('save'); await tick();
  assert.deepEqual(state.config.providers[0].extraHeaders, { 'X-Region': 'east', 'X-Group': 'blue' });
});

test('preview, test and save use the protocol selected by hand, even on a familiar endpoint', async () => {
  const opts = options(), calls = [];
  page.api = async (url, { body }) => {
    if (url === '/api/status') return { config: state.config };
    calls.push([url, body.provider.apiStyle || 'chat', body.provider.baseUrl]);
    return url === '/api/provider/address' ? { address, problems: [] } : { ok: true, answered: true };
  };
  offerFirstService(opts, true);
  page.type(find('textarea'), address + '/messages\n' + key + '\nmodel=m');
  press('company');
  page.choose(find('.prov-style-select'), 'chat');
  press('connect'); await tick();
  assert.deepEqual(calls, ['/api/provider/address', '/api/provider/test'].map(url => [url, 'chat', address + '/messages']));
  assert.equal(state.config.providers[0].apiStyle || 'chat', 'chat');
});

test('pasting credentials replaces the raw text with editable masked fields before any request', async () => {
  const opts = options();
  page.calls.length = 0;
  offerFirstService(opts, true); await tick();
  const input = find('.first-box textarea');
  input.value = 'curl "' + address + '?token=private-param" -H "api-key: ' + key + '" -H "X-Office: private-header" -k';
  page.fire(input, 'input', { inputType: 'insertFromPaste' });
  await tick();
  assert.equal(input.value, '');
  assert.equal(find('input[type=password]').value, key);
  assert.ok(find('.first-page').textContent.includes(key.slice(-4)));
  for (const value of [key, 'private-param', 'private-header']) assert.ok(!find('.first-page').textContent.includes(value));
  assert.equal(find('.first-unused').textContent, '-k');
  assert.equal(page.calls.length, 0);
});

test('a boolean response is not an echo of a query value, and a disabled key stays out of the saved service', async () => {
  const opts = options();
  page.api = async url => url === '/api/status' ? { config: state.config }
    : url === '/api/provider/address' ? { address, problems: [] } : { ok: true, answered: true };
  offerFirstService(opts, true);
  page.type(find('textarea'), address + '?enabled=true\n' + key + '\nmodel=m');
  press('company');
  find('[data-conn=place] button').click();
  page.choose(find('[data-prov-field=keyPlace]'), 'none');
  press('connect'); await tick();
  assert.equal(find('h1').textContent, t('look.first.connected'));
  assert.equal(state.config.providers[0].apiKey, '');
});

test('only an empty, new-look first run can open automatically', () => {
  const opts = options();
  document.documentElement.removeAttribute('data-look');
  assert.equal(offerFirstService(opts, true), false);
  document.documentElement.setAttribute('data-look', 'next');
  for (const entry of [{ providers: [{ id: 'corp' }] }, { useClaudeCode: true, claudePath: 'cli' }, { onboarding: { skipped: true } }, { recentWorkspaces: ['folder'] }]) {
    Object.assign(options().state.config, entry);
    assert.equal(offerFirstService(opts, true), false);
  }
});

test('the real form stays local until asked, recovers in place and clears the key after saving', async () => {
  const opts = options();
  let answered = false;
  page.calls.length = 0;
  page.api = async (url, { body }) => {
    if (url === '/api/provider/address') return { address: address + '/chat/completions', problems: [] };
    if (url === '/api/status') return { config: state.config };
    if (url === '/api/provider/test') return { ok: true, answered, model: body.provider.model };
    throw new Error('unexpected request');
  };
  assert.ok(offerFirstService(opts, true));
  await tick();
  const paste = find('textarea');
  page.type(paste, address + '\nmodel=m');
  press('connect');
  assert.ok(find('.first-fields'));
  assert.equal(find('[data-prov-field="baseUrl"]').value, address);
  assert.equal(find('.first-status').textContent, t('look.first.keyEmpty'));
  assert.equal(find('input[type="password"]').getAttribute('aria-invalid'), 'true');
  page.type(find('input[type="password"]'), key);
  await page.wait(300);
  assert.equal(page.calls.length, 0);
  press('connect'); await tick();
  assert.equal(find('.first-status').textContent, t('look.first.silent'));
  assert.equal(state.config.providers.length, 0);
  answered = true;
  press('connect'); await tick();
  assert.equal(find('h1').textContent, t('look.first.connected'));
  assert.equal(state.config.providers[0].id, state.config.activeProvider);
  assert.equal(paste.value, '');
  assert.ok(!find('input') && !find('.first-page').textContent.includes(key));
  press('begin');
  assert.equal(offerFirstService(opts, true), false);
});

test('a service echo cannot reach the failure sentence or the copyable report', async () => {
  const opts = options();
  const net = page.add('section', 'setcatOutbound'), home = net.parentNode;
  const result = { ok: false, code: 'provider.test_unauthorized', others: 2,
    request: { method: 'POST', headers: ['Authorization'], address, apiStyle: 'chat', status: 401, reply: key } };
  page.api = async url => url === '/api/provider/address' ? { address, problems: [] } : result;
  offerFirstService(opts, true);
  page.type(find('textarea'), address + '\n' + key + '\nmodel=m');
  press('connect'); await tick();
  assert.ok(!find('.first-page').textContent.includes(key));
  assert.ok(!find('.prov-report'));
  assert.ok(find('#setcatOutbound'));
  result.request.reply = 'Denied';
  press('connect'); await tick();
  assert.equal(find('.first-status').textContent, t('look.first.rejected'));
  assert.ok(find('[data-conn="place"].bad'));
  assert.equal(find('.prov-report').hidden, false);
  assert.equal(find('.prov-real code').textContent, address);
  assert.ok(find('.prov-report').textContent.includes('401'));
  assert.ok(!find('.prov-report').textContent.includes(key));
  document.querySelector('.look-first').__cancel();
  assert.ok(net.parentNode === home);
  assert.equal(state.config.providers.length, 0);
});

test('closing during model discovery cancels the question and the save', async () => {
  let finish, signal, sent = 0;
  const opts = options();
  page.api = (url, options) => { signal = options.signal; sent++; return new Promise(resolve => { finish = resolve; }); };
  offerFirstService(opts, true);
  page.type(find('textarea'), address + '\n' + key);
  press('connect'); press('connect'); await tick();
  document.querySelector('.look-first').__cancel();
  assert.equal(signal.aborted, true);
  finish({ ok: true, models: [{ id: 'fake-model' }] }); await tick();
  assert.equal(sent, 1);
  assert.equal(state.config.providers.length, 0);
});

test('preview and save without testing never ask the service or claim it answered', async () => {
  const opts = options(), urls = [];
  page.api = async (url, { body }) => {
    urls.push(url);
    if (url === '/api/status') return { config: state.config };
    assert.equal(body.provider.baseUrl, address);
    assert.equal(body.provider.connection.query[0].value, 'hidden');
    return { address: address + '?token=••••', problems: [] };
  };
  offerFirstService(opts, true); await tick();
  press('company');
  page.choose(find('[data-prov-field="baseUrl"]'), address + '?token=hidden');
  page.type(find('input[type="password"]'), key);
  press('preview'); await tick();
  assert.ok(!find('.prov-real').textContent.includes('hidden'));
  assert.ok(document.activeElement === find('.prov-real'));
  press('save'); await tick();
  assert.equal(find('h1').textContent, t('look.first.saved'));
  assert.equal(state.config.providers.length, 1);
  assert.ok(!urls.includes('/api/provider/test'));
  document.querySelector('.look-first').__cancel();
});

test('keeps a concurrent service and never treats a late answer as permission to replace it', async () => {
  const opts = options();
  page.api = async url => url === '/api/status' ? { config: { providers: [{ id: 'elsewhere' }] } } : { ok: true, answered: true };
  offerFirstService(opts, true);
  page.type(find('textarea'), address + '\n' + key + '\nmodel=m');
  press('connect'); await tick();
  assert.equal(find('.first-status').textContent, t('look.first.changed'));
  assert.equal(state.config.providers.length, 0);
  document.querySelector('.look-first').__cancel();
});

test('blank input stays editable and overlong destinations cannot be silently truncated', async () => {
  const opts = options();
  page.calls.length = 0;
  offerFirstService(opts, true); await tick();
  page.type(find('textarea'), '   '); press('connect');
  assert.equal(find('.first-status').textContent, t('look.first.empty'));
  assert.equal(document.activeElement, find('textarea'));
  const long = address + '/' + 'a'.repeat(400);
  page.type(find('textarea'), long + '\n' + key); press('connect');
  assert.equal(find('.first-status').textContent, t('look.first.address'));
  assert.equal(find('[data-prov-field="baseUrl"]').value, long);
  assert.equal(page.calls.length, 0);
});

test('company review keeps only safe options, a timeout leaves the model editable, then a real reply is shown', async () => {
  const opts = options(), name = 'm'.repeat(120);
  let count = 0;
  page.api = async (url, { body }) => {
    if (url === '/api/status') return { config: state.config };
    if (url === '/api/provider/address') return { address, problems: [] };
    assert.equal(body.sample, true);
    count++;
    if (count === 1) return { ok: true, models: [{ id: name + 'x' }, { id: name }] };
    assert.equal(body.provider.model, name);
    return count === 2 ? { ok: true, modelSlow: true } : { ok: true, answered: true, sample: 'pong' };
  };
  offerFirstService(opts, true); await tick();
  page.type(find('textarea'), 'curl "' + address + '" -H "api-key: ' + key + '" --max-time 60 --user private-value');
  press('connect');
  assert.equal(find('.first-unused').textContent, '--max-time 60');
  assert.ok(!find('.first-page').textContent.includes('private-value'));
  await tick();
  assert.equal(find('.prov-real code').textContent, address);
  assert.equal(count, 0);
  press('connect'); await tick();
  assert.equal(find('.first-status').textContent, t('look.first.slow'));
  assert.equal(find('input[list]').value, name);
  assert.ok(find('.first-summary.bad').textContent.includes(name));
  assert.equal(state.config.providers.length, 0);
  press('connect'); await tick();
  const receipt = find('.first-receipt').textContent;
  for (const text of [name, 'service.example', key.slice(-4), 'ping', 'pong']) assert.ok(receipt.includes(text));
  assert.ok(!receipt.includes(key));
  assert.ok(!state.config.providers[0].sample);
});

test('a late conflict at the write keeps the edited service open', async () => {
  const opts = options();
  let attempted;
  state.status.config = state.config;
  opts.saveConfigPartial = settings.saveConfigPartial;
  page.api = async (url, { body }) => {
    if (url === '/api/status') return { config: state.config };
    if (url === '/api/config') {
      attempted = body;
      return Response.json({ ok: false, error: { code: 'config.conflict' } }, { status: 409 });
    }
    return { ok: true, answered: true };
  };
  offerFirstService(opts, true); await tick();
  page.type(find('textarea'), address + '\n' + key + '\nmodel=m'); press('connect'); await tick();
  assert.equal(attempted.addFirstProvider, true);
  assert.equal(attempted.selectFirstChatProvider, true);
  assert.equal(Object.hasOwn(attempted, 'activeProvider'), false);
  assert.equal(find('.first-status').textContent, t('look.first.changed'));
  assert.equal(find('input[type=password]').value, key);
  assert.equal(state.config.providers.length, 0);
});

test('changing local presets starts with the chosen service and no stale credentials', async () => {
  const opts = options();
  const presets = ['ollama', 'lmstudio'].map((id, index) => ({ id, baseUrl: 'http://127.0.0.1:' + (11434 + index) + '/v1', keyOptional: true }));
  state.status.providerPresets.push(...presets);
  offerFirstService(opts, true); await tick();
  press('local');
  page.type(find('input[type=password]'), key);
  page.type(find('input[list]'), 'old-model');
  page.choose(find('select'), presets[1].baseUrl);
  assert.equal(find('[data-prov-field="baseUrl"]').value, presets[1].baseUrl);
  assert.equal(find('input[type=password]').value, '');
  assert.equal(find('input[list]').value, '');
  page.api = async url => url === '/api/status' ? { config: state.config } : { address, problems: [] };
  press('save'); await tick();
  assert.equal(state.config.providers[0].id, 'lmstudio');
  assert.ok(!find('.first-receipt'));
});

const synthetic = 'gsk_FixtureOnly0123456789abcdef';
test('a pasted token goes only into the password field, even with another header', async () => {
  const opts = options(), models = [];
  page.api = async (url, { body }) => {
    if (url === '/api/status') return { config: state.config };
    if (url === '/api/provider/address') return { address, problems: [] };
    models.push(body.provider.model);
    return body.provider.model ? { ok: true, answered: true } : { ok: true, models: [{ id: 'safe' }] };
  };
  offerFirstService(opts, true);
  const input = find('textarea');
  input.value = [address, synthetic, 'X-Department: east'].join('\n');
  page.fire(input, 'input', { inputType: 'insertFromPaste' });
  assert.equal(find('input[list]').value, '');
  assert.equal(find('input[type=password]').value, synthetic);
  assert.ok(!find('.first-page').textContent.includes(synthetic));
  press('connect'); await tick();
  assert.deepEqual(models, ['', 'safe']);
  assert.equal(state.config.providers[0].model, 'safe');
  assert.ok(!find('.first-receipt').textContent.includes(synthetic));
});

test('ambiguous tokens require review and unsafe model ids cannot be discovered or retained', async () => {
  const opaque = 'Abcd1234567890xyzDEFabcdef123456789';
  const parsed = readService([address, opaque, 'X-Department: east'].join('\n'));
  assert.equal(parsed.issue, 'review');
  assert.equal(parsed.draft.model, '');
  const names = [synthetic, opaque, 'hf_fixture123456', 'github_pat_fixture123456', 'AbcDefGhIJkLmNoPqRsTuVwxYZ012345'];
  for (const name of names) assert.equal(readService(address + '\n' + key + '\nmodel=' + name).draft.model, '');
  const p = readService(address + '\n' + key).draft;
  const rows = [...names, 'safe-1'].map(id => ({ id }));
  const result = await askFirstService(p, async ({ provider }) => provider.model
    ? { ok: true, answered: true, models: rows } : { ok: true, models: rows });
  assert.equal(p.model, 'safe-1');
  assert.deepEqual(result.models.map(row => row.id), ['safe-1']);
});

test('JSON conflicts include repeated names, escaped names and nested header names', () => {
  for (const [fields, destination] of [
    ['"baseUrl":"https://other.example","baseUrl":"' + address + '","apiKey":"' + key + '"', ''],
    ['"baseUrl":"' + address + '","apiKey":"sk-first-only","api\\u004bey":"' + key + '"', address],
    ['"baseUrl":"' + address + '","headers":{"Authorization":"Bearer sk-first-only","Authorization":"Bearer ' + key + '"}', address],
  ]) {
    const { draft, issue } = readService('{' + fields + '}');
    assert.ok(issue);
    assert.equal(draft.baseUrl, destination);
    if (destination) assert.equal(draft.apiKey, '');
  }
  assert.equal(readService('{"baseUrl":"' + address + '","apiKey":"' + key + '","apiKey":"' + key + '"}').issue, '');
});

test('Basic authorization stays in a protected header with the scheme intact', () => {
  const basic = 'Basic Zml4dHVyZTpvbmx5';
  const { draft, issue } = readService('curl "' + address + '" -H "Authorization: ' + basic + '"');
  assert.equal(issue, '');
  assert.equal(draft.apiKey, '');
  assert.deepEqual(draft.extraHeaders, { Authorization: basic });
  assert.deepEqual(draft.connection.plainHeaders, []);
  assert.ok(readService(address + '\nAuthorization: ' + basic + '\nAuthorization: Bearer ' + key).issue);
  assert.ok(readService(address + '\n' + key + '\nAuthorization: ' + basic).issue);
  assert.equal(readService(address + '\nAuthorization: ' + basic + '\nmodel=' + basic.slice(6)).draft.model, '');
});

test('a verified reply survives matching metadata and unsafe rows or samples stay hidden', async () => {
  for (const [suffix, header, sample] of [['', '\nX-Mode: chat', 'pong'], ['?api-version=2024', '', 'pong'], ['', '', key], ['', '', synthetic]]) {
    const opts = options();
    page.api = async url => url === '/api/status' ? { config: state.config } : {
      ok: true, answered: true, sample, apiStyle: 'chat', model: 'm',
      models: [{ id: 'gpt-4o-2024-01-25' }, { id: 'm' }, ...(sample === 'pong' ? [] : [{ id: 'bad', label: key }, { id: synthetic }])],
    };
    offerFirstService(opts, true);
    page.type(find('textarea'), address + suffix + '\n' + key + '\nmodel=m' + header);
    press('connect'); await tick();
    assert.equal(find('h1').textContent, t('look.first.connected'));
    assert.deepEqual(state.config.providers[0].models.map(row => row.id), suffix ? ['m'] : ['gpt-4o-2024-01-25', 'm']);
    assert.ok(!find('.first-receipt').textContent.includes(key));
    assert.ok(!find('.first-receipt').textContent.includes(synthetic));
    if (sample === 'pong') assert.ok(find('.first-receipt').textContent.includes(sample));
    document.querySelector('.look-first').__cancel();
  }
});

test('an answered manual fallback names the tested model and rejects a credential as fallback', async () => {
  for (const model of ['custom-a', synthetic]) {
    const opts = options();
    let sent;
    page.api = async (url, { body }) => {
      if (url === '/api/status') return { config: state.config };
      if (url === '/api/provider/address') return { address, problems: [] };
      sent = body.provider;
      return { ok: true, answered: true, model, modelsUnavailable: true };
    };
    offerFirstService(opts, true);
    press('company');
    page.choose(find('[data-prov-field=baseUrl]'), address);
    page.type(find('input[type=password]'), key);
    page.choose(find('[data-prov-field=manualModels]'), 'custom-a');
    page.type(find('input[list]'), '');
    press('connect'); await tick();
    assert.deepEqual([sent.model, sent.models[0].id], ['', 'custom-a']);
    if (model === synthetic) assert.equal(state.config.providers.length, 0);
    else {
      assert.equal(state.config.providers[0]?.model, model);
      assert.ok(find('.first-receipt').textContent.includes(model));
    }
    document.querySelector('.look-first').__cancel();
  }
});

test('collapsing Company keeps the draft until a different paste replaces it', () => {
  offerFirstService(options(), true);
  press('company');
  page.choose(find('[data-prov-field=baseUrl]'), address);
  page.type(find('input[type=password]'), key);
  page.type(find('input[list]'), 'model-1');
  press('company'); press('company');
  assert.deepEqual(['[data-prov-field=baseUrl]', 'input[type=password]', 'input[list]'].map(s => find(s).value), [address, key, 'model-1']);
  press('company');
  page.type(find('textarea'), 'https://other.example');
  press('company');
  assert.equal(find('input[type=password]').value, '');
  assert.equal(find('input[list]').value, '');
});

test('the closed protocol summary follows inference from the address', () => {
  offerFirstService(options(), true);
  page.type(find('textarea'), address + '\n' + key);
  press('company');
  const select = find('.prov-style-select'), shown = select.closest('.first-summary').querySelector('.first-value');
  const original = shown.textContent;
  page.type(find('[data-prov-field=baseUrl]'), address + '/messages');
  assert.equal(select.value, 'anthropic');
  assert.notEqual(shown.textContent, original);
  page.type(find('[data-prov-field=baseUrl]'), address);
  assert.equal(shown.textContent, original);
});

test('xai- model names and host stay usable while xai- keys remain secret', async () => {
  const xaiAddress = 'https://xai-gateway.example.com/v1';
  const xaiKey = 'xai-' + 'a1B2c3D4e5'.repeat(4);
  const shortXaiKey = 'xai-' + 'a'.repeat(20);
  const xaiModels = ['xai-org/grok-4', 'xai-grok-4-fast'];
  for (const model of xaiModels) {
    const bare = readService(model);
    assert.equal(bare.draft.apiKey, '');
    assert.equal(bare.draft.model, model);
    for (const source of [
      [xaiAddress, key, model].join('\n'),
      [xaiAddress, xaiKey, 'model=' + model].join('\n'),
      'curl "' + xaiAddress + '" -H "Authorization: Bearer ' + xaiKey + '" -d \'{"model":"' + model + '","messages":[]}\'',
    ]) {
      const { draft, issue } = readService(source);
      assert.equal(issue, '');
      assert.equal(draft.baseUrl, xaiAddress);
      assert.equal(draft.model, model);
    }
  }
  for (const notKey of ['xai-' + 'a'.repeat(19), 'xai-' + 'a'.repeat(20) + '-tail', 'xai-' + 'a'.repeat(20) + '.example']) {
    assert.equal(readService(notKey).draft.apiKey, '');
  }
  for (const secret of [xaiKey, shortXaiKey]) {
    assert.equal(readService(secret).draft.apiKey, secret);
    assert.equal(readService(secret).draft.model, '');
    assert.equal(readService(xaiAddress + '\n' + secret).issue, '');
    assert.equal(readService(xaiAddress + '\n' + key + '\nmodel=' + secret).draft.model, '');
    assert.equal(readService('curl "' + xaiAddress + '" -H "Authorization: Bearer ' + key + '" -d \'{"model":"' + secret + '","messages":[]}\'').draft.model, '');
    assert.equal(readService('curl "' + xaiAddress + '" -H "Authorization: Bearer ' + secret + '"').draft.apiKey, secret);
    assert.equal(readService(xaiAddress + '/' + secret + '\n' + key).issue, 'address');
    assert.equal(readService(xaiAddress + '/' + secret + '\n' + key).draft.baseUrl, '');
  }
  const p = readService(xaiAddress + '\n' + key).draft;
  const rows = [
    { id: xaiKey },
    { id: shortXaiKey },
    { id: 'bad', label: xaiKey },
    ...xaiModels.map(id => ({ id })),
  ];
  const result = await askFirstService(p, async ({ provider }) => provider.model
    ? { ok: true, answered: true, models: rows, sample: 'echo ' + xaiKey }
    : { ok: true, models: rows });
  assert.equal(p.model, xaiModels[0]);
  assert.deepEqual(result.models.map(row => row.id), xaiModels);
  assert.equal(result.sample, '');
  for (const model of xaiModels) {
    const opts = options();
    page.api = async url => url === '/api/status' ? { config: state.config }
      : url === '/api/provider/address' ? { address: xaiAddress, problems: [] }
      : { ok: true, answered: true, model };
    offerFirstService(opts, true);
    press('company');
    page.choose(find('[data-prov-field=baseUrl]'), xaiAddress);
    page.type(find('input[type=password]'), key);
    page.type(find('input[list]'), model);
    press('connect'); await tick();
    assert.equal(find('h1').textContent, t('look.first.connected'));
    assert.equal(state.config.providers[0].baseUrl, xaiAddress);
    assert.equal(state.config.providers[0].model, model);
    document.querySelector('.look-first').__cancel();
  }
});

test('UUID keys are treated as secrets everywhere and random bare lines stay out of model', async () => {
  const uuid = '0f1e2d3c-4b5a-6789-abcd-ef0123456789';
  const local = 'http://127.0.0.1:11434/v1';
  for (const [url, secret] of [[address, uuid], [local, uuid], [address, uuid.toUpperCase()]]) {
    const parsed = readService(url + '\n' + secret);
    assert.equal(parsed.issue, '');
    assert.equal(parsed.draft.apiKey, secret);
    assert.equal(parsed.draft.model, '');
  }
  assert.equal(readService(address + '\n' + key + '\nmodel=' + uuid).draft.model, '');
  assert.equal(readService(address + '\n' + key + '\nmodel=' + uuid).issue, 'review');
  const conflict = readService(address + '\n' + key + '\n' + uuid);
  assert.ok(conflict.issue);
  assert.equal(conflict.draft.apiKey, '');
  assert.equal(conflict.draft.model, '');
  assert.deepEqual(conflict.unused, []);
  const inUrl = readService(address + '/' + uuid + '\n' + key);
  assert.equal(inUrl.issue, 'address');
  assert.equal(inUrl.draft.baseUrl, '');
  assert.equal(readService(address + '\n' + key + '\nmodel=ft:' + uuid).draft.model, '');
  assert.equal(readService(address + '\n' + key + '\nmodel=ft:' + uuid).issue, 'review');
  const inHeaderName = readService(address + '\n' + uuid + '\nX-' + uuid + ': private');
  assert.equal(inHeaderName.issue, 'review');
  assert.ok(!JSON.stringify(Object.keys(inHeaderName.draft.extraHeaders)).includes(uuid));
  const p = readService(address + '\n' + key).draft;
  const rows = [{ id: uuid }, { id: 'bad', label: uuid }, { id: 'safe-model' }];
  const found = await askFirstService(p, async ({ provider }) => provider.model
    ? { ok: true, answered: true, models: rows, sample: 'echo ' + uuid }
    : { ok: true, models: rows });
  assert.equal(p.model, 'safe-model');
  assert.deepEqual(found.models.map(row => row.id), ['safe-model']);
  assert.equal(found.sample, '');
  for (const random of ['0123456789abcdef0123456789abcdef', 'Abcd1234567890xyzDEFabcdef123456789', 'prefix-a1b2c3d4e5f6g7h8i9j0k1l2']) {
    const withKey = readService([address, key, random].join('\n'));
    assert.equal(withKey.issue, 'review');
    assert.equal(withKey.draft.apiKey, key);
    assert.equal(withKey.draft.model, '');
    assert.deepEqual(withKey.unused, []);
    const onLocal = readService([local, random].join('\n'));
    assert.equal(onLocal.issue, 'review');
    assert.equal(onLocal.draft.model, '');
    assert.deepEqual(onLocal.unused, []);
  }
  for (const model of [
    'gpt-4o-2024-08-06',
    '0f1e2d3c-4b5a-6789-abcd-ef012345678g',
    '0f1e2d3c-4b5a-6789-abcd-ef0123456789-v2',
    '0f1e2d3c-4b5a-6789-abcd-ef012345678',
    'model-a1b2c3d4e5f6g7h8i9j0k1l',
    'model-Abcdefghijklmnopqrstuvwx',
  ]) {
    const parsed = readService([address, key, model].join('\n'));
    assert.equal(parsed.issue, '');
    assert.equal(parsed.draft.apiKey, key);
    assert.equal(parsed.draft.model, model);
  }
});

test('curl preserves multiline bodies and backslashes inside single quotes while keeping double-quote escapes', () => {
  for (const eol of ['\n', '\r\n']) {
    const body = ['{', '  "model": "corp-multi",', '  "messages": [{"role":"user","content":"say \\"hi\\""}]', '}'].join(eol);
    const { draft, issue } = readService("curl '" + address + "' -H 'Authorization: Bearer " + key + "' -d '" + body + "'");
    assert.equal(issue, '');
    assert.equal(draft.baseUrl, address);
    assert.equal(draft.apiKey, key);
    assert.equal(draft.model, 'corp-multi');
  }
  const trailing = readService("curl '" + address + "' -H 'api-key: " + key + "' -H 'X-Note: a\\\"b' -d '{\"model\":\"corp-slash\",\"messages\":[{\"role\":\"user\",\"content\":\"dir\\\\\"}]}'");
  assert.equal(trailing.issue, '');
  assert.equal(trailing.draft.model, 'corp-slash');
  assert.equal(trailing.draft.extraHeaders['X-Note'], 'a\\"b');
  const doubleQuoted = readService('curl "' + address + '" -H "api-key: ' + key + '" -d "{\n  \\"model\\": \\"corp-double\\",\n  \\"messages\\": []\n}"');
  assert.equal(doubleQuoted.issue, '');
  assert.equal(doubleQuoted.draft.model, 'corp-double');
  const badSingle = readService("curl '" + address + "' -H 'api-key: " + key + "' -d '{\\\"model\\\":\\\"corp-bad\\\"}'");
  assert.equal(badSingle.issue, 'review');
  assert.equal(badSingle.draft.model, '');
});

test('tagged model lines are models while known labels, headers and spaced pairs keep their meaning', () => {
  for (const model of ['qwen2.5:latest', 'qwen2.5:7b-instruct', 'llama3.1:8b-instruct-q4_K_M', 'deepseek/deepseek-r1:free', 'llama3:8b']) {
    const { draft, issue } = readService([address, key, model].join('\n'));
    assert.equal(issue, '');
    assert.equal(draft.baseUrl, address);
    assert.equal(draft.apiKey, key);
    assert.equal(draft.model, model);
  }
  for (const label of ['address', 'baseurl', 'api_base', 'api_url', 'endpoint', 'url', '地址', '网址', '接口地址', 'api地址', '服务地址']) {
    const { draft, issue } = readService([label + ':' + address, key].join('\n'));
    assert.equal(issue, '');
    assert.equal(draft.baseUrl, address);
    assert.equal(draft.model, '');
  }
  for (const label of ['apikey', 'key', 'token', '密钥', 'API密钥', '令牌']) {
    const { draft, issue } = readService([address, label + ':custom-key-123'].join('\n'));
    assert.equal(issue, '');
    assert.equal(draft.apiKey, 'custom-key-123');
    assert.equal(draft.model, '');
  }
  const apiKeyHeader = readService([address, 'api-key:custom-key-123'].join('\n'));
  assert.equal(apiKeyHeader.issue, '');
  assert.equal(apiKeyHeader.draft.connection.auth, 'api-key');
  assert.equal(apiKeyHeader.draft.apiKey, 'custom-key-123');
  assert.equal(apiKeyHeader.draft.model, '');
  for (const [label, model] of [
    ['model', 'qwen2.5:latest'], ['model_id', 'deepseek-chat'], ['model-name', 'deepseek-chat'],
    ['OPENAI_MODEL', 'qwen2.5:7b-instruct'], ['模型', 'qwen2.5:latest'], ['模型名', 'deepseek-chat'], ['模型名称', 'deepseek-chat'],
  ]) {
    const { draft, issue } = readService([address, key, label + ':' + model].join('\n'));
    assert.equal(issue, '');
    assert.equal(draft.model, model);
  }
  assert.equal(readService([address, key, 'apiStyle:anthropic'].join('\n')).draft.apiStyle, 'anthropic');
  assert.equal(readService([address, key, 'apiStyle:anthropic'].join('\n')).draft.model, '');
  for (const line of ['headers:x-1', 'extraHeaders:x-1', 'apiStyle:invalid-1', 'Region: cn-north', 'Region :cn-north', 'Region：cn-north', 'qwen2.5: latest', 'ftp://service.example']) {
    const parsed = readService([address, key, line].join('\n'));
    assert.equal(parsed.issue, 'review', line);
    assert.equal(parsed.draft.model, '', line);
  }
  for (const [line, value] of [['X-Office: value', 'value'], ['X-Office:east-1', 'east-1']]) {
    const parsed = readService([address, key, line].join('\n'));
    assert.equal(parsed.issue, '', line);
    assert.equal(parsed.draft.model, '', line);
    assert.deepEqual(parsed.draft.extraHeaders, { 'X-Office': value }, line);
  }
  const auth = readService([address, 'Authorization:Bearer ' + key, 'Content-Type:application/json'].join('\n'));
  assert.equal(auth.issue, '');
  assert.equal(auth.draft.apiKey, key);
  assert.equal(auth.draft.connection.auth, 'bearer');
  assert.equal(auth.draft.model, '');
  assert.deepEqual(auth.draft.extraHeaders, {});
});
