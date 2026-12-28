'use strict';
const { test, before, afterEach } = require('node:test');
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
  assert.equal(readService(source + ' --max-time 60').issue, 'review');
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
  assert.equal(readService('http://127.0.0.1:11434/v1').issue, '');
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
afterEach(() => document.querySelector('.look-first')?.__cancel());
const press = keyName => page.button(t('look.first.' + keyName), find('.first-page')).click();
function options() {
  state.status = { providerPresets: [{ id: 'openai-compatible', label: 'Custom' }] };
  state.sessions = []; state.currentSession = null;
  state.config = { providers: [], useClaudeCode: false };
  return { state, firstProviderFields: settings.firstProviderFields, saveConfigPartial: async patch => { Object.assign(state.config, patch); return true; }, updated() {} };
}
test('only an empty, new-look first run can open automatically', () => {
  const opts = options();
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
  assert.ok(find('.prov-report').textContent.includes('401'));
  assert.ok(!find('.prov-report').textContent.includes(key));
  document.querySelector('.look-first').__cancel();
  assert.ok(net.parentNode === home);
  assert.equal(state.config.providers.length, 0);
});

test('closing during model discovery cancels the question and the save', async () => {
  let finish, sent = 0;
  const opts = options();
  page.api = () => { sent++; return new Promise(resolve => { finish = resolve; }); };
  offerFirstService(opts, true);
  page.type(find('textarea'), address + '\n' + key);
  press('connect'); press('connect'); await tick();
  document.querySelector('.look-first').__cancel();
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
