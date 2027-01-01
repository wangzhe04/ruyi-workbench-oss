'use strict';
// Settings, card of a service: how it is connected (plan 167, 接1), as somebody uses it. The real page modules run in the elements
// of index.html; the address line and the marks come from the server's own functions.
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-connection-page-')); process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
const { maskSecrets, unmaskSecrets, maskedSecretConflicts, normalizeConfig, PROVIDER_WIRE_PROTOCOLS: wires, providerConnectionTestHooks: { ProviderCheck, providersAsGiven } } = require('../../ruyi-workbench/app/server.js');
const { openPage } = require('../lib/page-dom');
const page = openPage(), { document } = page, node = id => document.getElementById(id);
const provider = (more = {}) => ({ id: 'corp', label: 'Corp', type: 'openai-compat', apiStyle: 'chat', baseUrl: 'https://ai.corp.example/llm', apiKey: '••••4411', model: 'm1', models: [{ id: 'm1', label: 'm1' }], extraHeaders: {}, extraBaseUrls: [], ...more });
let state, domain, t, tests, saves, underWay = 0;
before(async () => {
  // Every card counts as on the screen at once (the elements of lib/page-dom have no places).
  globalThis.IntersectionObserver = class { constructor(seen) { this.seen = seen; } observe(target) { queueMicrotask(() => this.seen([{ target, isIntersecting: true }])); } disconnect() {} };
  page.fromIndex();
  ({ state } = await page.load('state.js')); state.config = { providers: [], workspaces: [] };
  const i18n = await page.load('i18n.js'); await i18n.setLocale('zh-CN'); t = i18n.t;
  domain = (await page.load('provider-settings.js')).createProviderSettingsDomain({ buildEmptyState: () => document.createElement('div') });
  await ProviderCheck.address(provider());   // the first reading of the settings makes the data folder
});
beforeEach(() => {
  tests = []; saves = []; page.calls.length = 0;
  const answer = async (url, { body, method }) => {
    if (url === '/api/provider/address') return ProviderCheck.address(structuredClone(body.provider));
    if (url === '/api/provider/test') return tests.length ? tests.shift()(body) : { ok: true, models: [] };
    if (url.startsWith('/api/status')) return { ok: true, config: state.config, health: [] };
    if (url === '/api/config' && method === 'POST') { saves.push(body); state.config = { ...state.config, ...structuredClone(body) }; return { ok: true, config: state.config }; }
    return { ok: true };
  };
  page.api = async (url, request) => { underWay += 1; try { return await answer(url, request); } finally { underWay -= 1; } };
});
// The page asks 250 ms after the last key. Then wait for the answers that are still under way, however long this computer takes.
const settle = async () => { await new Promise(resolve => setTimeout(resolve, 300)); do await new Promise(resolve => setTimeout(resolve, 20)); while (underWay > 0); };
// The settings of the server hold what the page shows, with a value behind every mask.
async function open(one) {
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify(normalizeConfig({ providers: [JSON.parse(JSON.stringify(one).replaceAll('••••', 'hidden-value-'))] }).persisted));
  document.activeElement = document.body; state.config = { workspaces: [], providers: [one] }; state.status = { config: state.config, health: [] };
  Object.assign(state, { providersDraft: undefined, providersDraftSeeded: false, providersDraftDirty: false });
  domain.fillSettings(); await settle();
}
const card = () => document.querySelector('#providersList .prov-card'), draft = () => state.providersDraft[0];
const row = id => [...card().querySelectorAll('.prov-conn-row')].find(one => one.dataset.conn === id), said = id => row(id).querySelector('.prov-conn-value').textContent;
const show = id => { if (row(id).querySelector('.prov-conn-head').getAttribute('aria-expanded') !== 'true') row(id).querySelector('.prov-conn-head').onclick(); return row(id); };
const field = (where, name) => [...where.querySelectorAll('input,select')].filter(one => one.dataset.provField === name);
const type = (input, value) => { input.value = value; input.oninput?.({ target: input }); }, pick = (select, value) => { select.value = value; select.onchange(); };
const asks = () => card().querySelector('.prov-real code').textContent, close = id => { if (row(id).querySelector('.prov-conn-head').getAttribute('aria-expanded') === 'true') row(id).querySelector('.prov-conn-head').onclick(); };

test('an ordinary service: one line for each row, no controls, and the address that will be asked', async () => {
  await open(provider());
  assert.deepEqual([...card().querySelectorAll('.prov-conn-row')].map(one => one.dataset.conn), ['place', 'extraHeaders', 'query', 'extraBaseUrls']);
  assert.deepEqual(['place', 'extraHeaders', 'query', 'extraBaseUrls'].map(said), ['自动', '没有', '没有', '没有']);
  assert.equal(card().querySelectorAll('.prov-conn input').length, 0); assert.equal(asks(), 'https://ai.corp.example/llm/v1/chat/completions');
  assert.equal(state.providersDraftDirty, false, 'only looking changes nothing'); assert.equal(Object.hasOwn(draft(), 'connection'), false);
});
test('use this address as it is: the line below says so at once; an old "#" counts as ticked and can be taken away', async () => {
  await open(provider());
  const exact = () => field(card(), 'exact')[0];
  exact().checked = true; exact().onchange(); await settle();
  assert.equal(asks(), 'https://ai.corp.example/llm'); assert.equal(draft().connection.exact, true); assert.equal(state.providersDraftDirty, true);
  const url = field(card(), 'baseUrl')[0]; type(url, 'https://ai.corp.example/llm/chat/completions'); url.onchange(); await settle();
  assert.equal(draft().baseUrl, 'https://ai.corp.example/llm/chat/completions', 'nothing is cut off an address that is taken as it is');
  type(url, 'https://ai.corp.example/chat/?v=1'); url.onchange(); await settle();
  assert.deepEqual([url.value, asks()], ['https://ai.corp.example/chat/', 'https://ai.corp.example/chat/?v=••••'], 'nor the slash at its end, when parameters are moved out');
  await open(provider({ baseUrl: 'https://ai.corp.example/raw#' }));
  assert.deepEqual([exact().checked, asks()], [true, 'https://ai.corp.example/raw']);
  exact().checked = false; exact().onchange(); await settle();
  assert.deepEqual([draft().baseUrl, asks()], ['https://ai.corp.example/raw', 'https://ai.corp.example/raw/v1/chat/completions']);
});
test('parameters typed behind the address move into their row', async () => {
  await open(provider({ apiKey: '' }));
  const url = field(card(), 'baseUrl')[0]; type(url, 'https://ai.corp.example/openai/v1?api-version=2024-10-21&sig=abc'); url.onchange(); await settle();
  assert.equal(draft().baseUrl, 'https://ai.corp.example/openai/v1'); assert.equal(url.value, 'https://ai.corp.example/openai/v1');
  assert.deepEqual(draft().connection.query, [{ name: 'api-version', value: '2024-10-21' }, { name: 'sig', value: 'abc' }]);
  assert.equal(said('query'), 'api-version=••••、sig=••••'); assert.equal(asks(), 'https://ai.corp.example/openai/v1/chat/completions?api-version=••••&sig=••••');
  const line = show('query').querySelector('.prov-conn-pair'), check = line.querySelector('input[type="checkbox"]'); check.checked = false; check.onchange(); await settle();
  assert.equal(said('query'), 'api-version=2024-10-21、sig=••••'); assert.match(asks(), /api-version=2024-10-21&sig=••••$/); close('query');
});
test('they move also when the server is slow and other questions come in between', async () => {
  await open(provider({ apiKey: '' })); const { api } = page; let slow = 3;
  page.api = async (url, request) => { if (url === '/api/provider/address' && slow-- > 0) { underWay += 1; try { await new Promise(resolve => setTimeout(resolve, 400)); } finally { underWay -= 1; } } return api(url, request); };
  const url = field(card(), 'baseUrl')[0], label = card().querySelector('.prov-label'); type(url, 'https://ai.corp.example/openai/v1?api-version=2024-10-21'); url.onchange(); url.onchange(); label.oninput(); pick(field(show('place'), 'keyPlace')[0], 'api-key'); await settle();
  assert.deepEqual([url.value, draft().baseUrl, said('query'), said('place')], ['https://ai.corp.example/openai/v1', 'https://ai.corp.example/openai/v1', 'api-version=••••', '放在 api-key']); assert.ok(page.calls.filter(call => String(call.url || call[0]).includes('/api/provider/address')).length < 12); close('place');
});
test('headers: a wrong line is marked with its number and cannot be saved; lines from a document can be pasted', async () => {
  await open(provider({ extraHeaders: { 'X-Department': 'sales', 'X-Token': '••••9911' }, connection: { plainHeaders: ['X-Department'] } }));
  assert.equal(said('extraHeaders'), '2 个：X-Department、X-Token');
  const names = () => field(show('extraHeaders'), 'extraHeadersName'), values = () => field(show('extraHeaders'), 'extraHeadersValue'), bad = () => [...row('extraHeaders').querySelectorAll('.prov-conn-bad')].filter(one => !one.hidden).map(one => one.textContent);
  assert.deepEqual(values().map(one => one.type), ['text', 'password']);
  type(values()[0], '销售部'); await settle();
  assert.deepEqual(bad(), ['请求头第 1 行的值里有网络请求不允许的字，例如中文或换行。']); assert.equal(values()[0].getAttribute('aria-invalid'), 'true');
  await domain.saveSettings(); assert.equal(saves.length, 0, 'it is not sent');
  type(values()[0], 'sales-east'); await settle(); assert.deepEqual(bad(), []);
  type(names()[0], 'x-token'); assert.deepEqual(bad(), ['请求头第 2 行和上面某一行的名称相同。']); await domain.saveSettings(); assert.equal(saves.length, 0); type(names()[0], 'X-Department');
  row('extraHeaders').querySelector('.prov-conn-pairs').children.at(-1).onclick();   // one more line
  names().at(-1).onpaste({ clipboardData: { getData: () => 'X-Team: finance\nX-Lost value\n' }, preventDefault() {} }); await settle();
  assert.deepEqual(names().map(one => one.value), ['X-Department', 'X-Token', 'X-Team', 'X-Lost value']); assert.deepEqual(bad(), ['请求头第 4 行没有冒号。一行写成“名称: 值”。']);
  const drop = [...row('extraHeaders').querySelectorAll('.prov-conn-pair')].at(-1).querySelector('button'); drop.onclick(); await settle();
  assert.deepEqual(draft().extraHeaders, { 'X-Department': 'sales-east', 'X-Token': '••••9911', 'X-Team': 'finance' }); assert.deepEqual(draft().connection.plainHeaders, ['X-Department'], 'a new one is a secret');
  // A hidden value is not shown by unticking: it has to be typed again.
  const second = [...row('extraHeaders').querySelectorAll('.prov-conn-pair')][1], tick = second.querySelector('input[type="checkbox"]'); tick.checked = false; tick.onchange();
  assert.equal(draft().extraHeaders['X-Token'], ''); type(values()[1], 'open'); await domain.saveSettings();
  assert.deepEqual([saves.length, saves[0].providers[0].extraHeaders['X-Token'], saves[0].providers[0].connection.plainHeaders], [1, 'open', ['X-Department', 'X-Token']]); close('extraHeaders');
});
test('a hidden value belongs to its name: under another name the row asks for it, the old name brings it back', async () => {
  for (const [kind, line, other, more] of [['extraHeaders', 1, 'X-Department', 'x-DEPT'], ['query', 0, 'token', null]]) {
    await open(provider({ extraHeaders: { 'X-Team': 'finance', 'X-Dept': '••••4422' }, connection: { plainHeaders: ['X-Team'], query: [{ name: 'code', value: '••••4433' }] } })); show(kind); await settle();
    const name = () => field(row(kind), kind + 'Name')[line], value = () => field(row(kind), kind + 'Value')[line], bad = () => [...row(kind).querySelectorAll('.prov-conn-bad')].filter(one => !one.hidden).map(one => one.textContent), was = name().value, hidden = value().value;
    assert.match(hidden, /^••••44/); assert.deepEqual(bad(), []);
    type(name(), other); await settle();
    assert.deepEqual([value().value, value().getAttribute('aria-invalid'), name().getAttribute('aria-invalid')], ['', 'true', 'false']); assert.deepEqual(bad(), [t('provider.connection.field.' + kind) + '第 ' + (line + 1) + ' 行的值要重新填一次：藏起来的旧值只跟着原来的名称。']);
    await domain.saveSettings(); assert.equal(saves.length, 0, 'it is not sent, and nothing is saved empty');
    close(kind); type(field(card(), 'baseUrl')[0], 'https://ai.corp.example/llm'); await settle(); assert.equal(row(kind).querySelector('.prov-conn-head').getAttribute('aria-expanded'), 'true', 'a closed row opens again'); assert.equal(bad().length, 1);
    type(name(), was); await settle(); assert.deepEqual([value().value, bad()], [hidden, []], 'the old name again');
    if (more) { type(name(), more); await settle(); assert.deepEqual([value().value, bad()], [hidden, []], 'only other letters: the same header'); }
    type(name(), other); await settle(); type(value(), 'typed-again-1'); await settle(); assert.deepEqual([value().value, bad()], ['typed-again-1', []]);
    await domain.saveSettings(); assert.equal(saves.length, 1); saves = []; close(kind);
  }
});
test('a service is deleted and added again with the same id in one save: the new one starts from nothing', async () => {
  const { providerDraftFromPreset } = await page.load('provider-settings.js'), preset = { id: 'openai-compatible', label: 'Own', baseUrl: '', models: [] }, confirmed = globalThis.confirm;
  globalThis.confirm = () => true;
  try {
    for (const [what, connection] of Object.entries({ 'no key': { auth: 'none' }, 'as it is': { exact: true }, 'a plain parameter': { query: [{ name: 'v', value: '1', plain: true }] }, 'a secret parameter': { query: [{ name: 'code', value: 'par-secret-4433' }] } })) {
      const disk = normalizeConfig({ providers: [provider({ id: 'openai-compatible', apiKey: 'corp-key-4411', connection })] }).config;
      await open(maskSecrets(disk).providers[0]); state.status.providerPresets = [preset];
      card().querySelector('.prov-del').onclick(); domain.addProviderFromPreset(); await settle();
      assert.equal(draft().id, 'openai-compatible', 'a page that does not know of a removed one gives the free id'); assert.deepEqual(['place', 'extraHeaders', 'query', 'extraBaseUrls'].map(said), ['自动', '没有', '没有', '没有']);
      const url = field(card(), 'baseUrl')[0], key = card().querySelector('.prov-key-wrap input'); type(url, 'https://ai.corp.example/llm'); url.onchange(); type(key, 'typed-key-7788'); await settle(); await domain.saveSettings();
      const sent = { providers: providersAsGiven(saves.at(-1).providers, disk) }; assert.deepEqual(maskedSecretConflicts(sent, disk), [], what);
      const [now] = normalizeConfig(unmaskSecrets(sent, disk)).config.providers;
      assert.deepEqual([wires.chat.completionUrl(now), wires.chat.requestHeaders(now, {}).authorization], ['https://ai.corp.example/llm/v1/chat/completions', 'Bearer typed-key-7788'], what);
    }
  } finally { globalThis.confirm = confirmed; }
  assert.deepEqual(providerDraftFromPreset(preset, []).connection, {}, 'the first-start guide takes the same draft');
});
test('the id of a removed service is not given to a new one, on the page and in the file', async () => {
  const { providerDraftFromPreset } = await page.load('provider-settings.js'), preset = { id: 'openai-compatible', label: 'Own', baseUrl: '', models: [] };
  const used = config => normalizeConfig(config).config, one = used({ providers: [provider({ id: 'openai-compatible' })] });
  const none = used({ ...one, providers: [] });
  assert.deepEqual([one.usedProviderIds, none.providers, none.usedProviderIds], [['openai-compatible'], [], ['openai-compatible']]);
  const ids = []; let now = none;
  for (let i = 0; i < 3; i++) { const next = providerDraftFromPreset(preset, now.providers.map(row => row.id), now.usedProviderIds); ids.push(next.id); now = used({ ...now, providers: [provider({ id: next.id })] }); }
  assert.deepEqual(ids, ['openai-compatible-2', 'openai-compatible-3', 'openai-compatible-4'], 'each replaced the one before');
  const local = { id: 'ollama', label: 'Ollama', baseUrl: 'http://127.0.0.1:11434/v1', models: [] };
  assert.equal(providerDraftFromPreset(local, [], ['ollama']).id, 'ollama', 'the same program on this computer is the same service again');
  await open(provider({ id: 'openai-compatible' })); state.config.usedProviderIds = ['openai-compatible', 'openai-compatible-2']; state.status.providerPresets = [preset];
  const confirmed = globalThis.confirm; globalThis.confirm = () => true;
  try { card().querySelector('.prov-del').onclick(); domain.addProviderFromPreset(); await settle(); } finally { globalThis.confirm = confirmed; }
  assert.equal(draft().id, 'openai-compatible-3', 'the settings ask for it'); delete state.config.usedProviderIds;
});
test('where the key goes: a name of one\'s own, or no key at all', async () => {
  await open(provider());
  pick(field(show('place'), 'keyPlace')[0], 'header'); await settle();
  assert.equal([...row('place').querySelectorAll('.prov-conn-bad')].find(one => !one.hidden).textContent, '放密钥的请求头没有写名称。');
  type(field(row('place'), 'keyPlaceName')[0], 'X-Corp-Key'); await settle();
  assert.deepEqual(draft().connection, { auth: 'header', authHeader: 'X-Corp-Key' }); assert.equal(said('place'), '放在 X-Corp-Key');
  pick(field(row('place'), 'keyPlace')[0], 'none'); assert.equal(said('place'), '不用密钥（只靠请求头）'); assert.equal(card().querySelector('.prov-key-wrap input').disabled, true);
  pick(field(row('place'), 'keyPlace')[0], 'auto'); assert.deepEqual([draft().connection, card().querySelector('.prov-key-wrap input').disabled], [{}, false]); close('place');
  await open(provider({ apiStyle: 'anthropic', anthropicAuth: 'bearer' })); assert.equal(said('place'), '放在 Authorization: Bearer', 'what 3.3 saved is shown here');
  pick(field(show('place'), 'keyPlace')[0], 'auto'); assert.equal(Object.hasOwn(draft(), 'anthropicAuth'), false); close('place');
});
test('a failed test puts the next step beside the sentence, and a text for the IT without secrets', async () => {
  await open(provider());
  const status = () => card().querySelector('.prov-status'), press = fix => [...status().querySelectorAll('button')].find(one => one.dataset.fix === fix);
  const request = { method: 'POST', address: 'https://ai.corp.example/llm/v1/chat/completions', apiStyle: 'chat', headers: ['content-type', 'authorization'], status: 404, reply: '{"error":"no route"}' };
  tests.push(() => ({ ok: false, code: 'provider.test_not_found', apiStyle: 'chat', detail: 'HTTP 404', address: request.address, canBeExact: true, request }), body => { assert.equal(body.provider.connection.exact, true); return { ok: false, code: 'provider.test_key_place', detail: 'HTTP 401', others: 5, request }; },
    body => { assert.equal(body.otherPlaces, true); return { ok: true, auth: 'api-key', asked: 2, remembered: false }; });
  card().querySelector('.prov-head button').onclick(); await settle();
  assert.match(status().textContent, /实际请求的是 https:\/\/ai\.corp\.example\/llm\/v1\/chat\/completions/);
  press('report').onclick(); const report = status().querySelector('.prov-report'); assert.equal(report.hidden, false);
  assert.match(report.querySelector('pre').textContent, /地址：https:.*\n方式：POST, Chat Completions\n请求头（只写名字）：content-type、authorization\n对方回的：404 \{"error":"no route"\}/);
  press('exact').onclick(); await settle(); assert.equal(asks(), 'https://ai.corp.example/llm'); assert.match(status().textContent, /它要的可能不是这种给法/);
  assert.match(press('place').textContent, /最多会问 5 句话/); press('place').onclick(); await settle();
  assert.equal(status().textContent, '接上了（放在 api-key）。保存后就一直这样给。'); assert.equal(draft().connection.auth, 'api-key'); assert.equal(said('place'), '放在 api-key');
});
test('a wrong model name: the names the service has are said and can be chosen at once', async () => {
  await open(provider({ model: 'corp-lagre', models: [{ id: 'corp-lagre', label: 'corp-lagre' }] }));
  tests.push(() => ({ ok: false, code: 'provider.test_model_rejected', detail: 'HTTP 404: model not found', models: [{ id: 'corp-large' }, { id: 'corp-small' }] }));
  card().querySelector('.prov-head button').onclick(); await settle();
  assert.match(card().querySelector('.prov-status').textContent, /它那里有：corp-large、corp-small。/);
  assert.ok(draft().models.some(model => model.id === 'corp-large'));
});
test('the first-start guide takes a long company token, and no key where the service already has a header', async () => {
  const { validateApiKeyShape: shape } = await page.load('onboarding-wizard.js');
  assert.deepEqual(['k'.repeat(8192), 'k'.repeat(8193), ''].map(key => shape('openai-compatible', key).code), ['', 'keyTooLong', 'keyEmpty']);
  assert.equal(shape('openai-compatible', '', true).ok, true);
});
