'use strict';
// Settings, service providers and web search, as somebody uses them. The real page module runs in the elements of
// index.html (lib/page-dom.js), and the server's own rule decides whether a masked key may be saved.
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');
const { maskedSecretConflicts } = loadServerInternals(['maskedSecretConflicts']);
const { openPage } = require('../lib/page-dom');

const page = openPage(), { document } = page, node = id => document.getElementById(id);
const provider = (id, more = {}) => ({ id, label: id, type: 'openai-compat', baseUrl: `https://${id}.example/v1`, apiKey: '••••' + id.slice(-4), model: 'm1', models: [{ id: 'm1', label: 'm1' }], ...more });
let state, domain, t, answers;
before(async () => {
  page.fromIndex();
  ({ state } = await page.load('state.js'));
  state.config = { providers: [], workspaces: [] };
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  domain = (await page.load('provider-settings.js')).createProviderSettingsDomain({ buildEmptyState: () => page.document.createElement('div') });
  node('cfgSearchType').onchange = domain.updateSearchBackendVisibility;   // app.js
});
beforeEach(() => {
  answers = {};
  page.calls.length = 0;
  page.api = (url, { body, method }) => {
    if (url === '/api/provider/test') return new Promise(resolve => { answers[body.provider.id] = resolve; });
    if (url.startsWith('/api/status')) return { ok: true, config: state.config, health: [] };
    if (url !== '/api/config' || method !== 'POST') return { ok: true };
    if (maskedSecretConflicts(body, state.config).length) return Response.json({ ok: false, error: { code: 'config.masked_secret_vector_changed', params: {}, message: 'enter the key again' } }, { status: 409 });
    return { ok: true, config: { ...state.config, ...structuredClone(body) } };
  };
});
function open(config) {
  document.activeElement = document.body;
  state.config = { workspaces: [], providers: [], ...config };
  state.status = { config: state.config, health: [] };
  Object.assign(state, { providersDraft: undefined, providersDraftSeeded: false, providersDraftDirty: false });
  domain.fillSettings();
}

const search = () => state.config.searchBackend, hidden = id => node(id).classList.contains('hidden');
async function choose(type) { page.choose(node('cfgSearchType'), type); await page.wait(20); }
for (const type of ['none', 'builtin', 'searxng', 'custom']) test(`a saved search key does not stand in the way of "${type}"`, async () => {
  open({ searchBackend: { type: 'tavily', baseUrl: '', apiKey: '••••1234' } });
  await choose(type);
  assert.deepEqual([search().type, search().apiKey, hidden('cfgSearchApiKeyRow')], [type, '', true]);
  // Back again: the box is there and empty, as the saved key is, and a new key is taken.
  await choose('tavily');
  assert.deepEqual([search().type, node('cfgSearchApiKey').value, hidden('cfgSearchApiKeyRow')], ['tavily', '', false]);
  page.choose(node('cfgSearchApiKey'), 'tvly-new');
  await page.wait(20);
  assert.equal(search().apiKey, 'tvly-new');
});
test('between two services with a key the old key is still not passed on, and the box to enter one is there', async () => {
  open({ searchBackend: { type: 'tavily', baseUrl: '', apiKey: '••••1234' } });
  await choose('brave');
  assert.deepEqual([search().type, search().apiKey, hidden('cfgSearchApiKeyRow')], ['tavily', '••••1234', false]);
  page.choose(node('cfgSearchApiKey'), 'brave-key');
  await page.wait(20);
  assert.deepEqual([search().type, search().apiKey], ['brave', 'brave-key']);
});
test('a save that fails leaves the saved key alone', async () => {
  open({ searchBackend: { type: 'tavily', baseUrl: '', apiKey: '••••1234' } });
  const { api } = page;
  page.api = () => Response.json({ ok: false, error: 'disk full' }, { status: 500 });
  await choose('none');
  page.api = api;
  await choose('tavily');
  assert.deepEqual([search().type, search().apiKey], ['tavily', '••••1234']);
});

const cards = () => node('providersList').children;
const check = index => page.button(t('provider.testConnection'), cards()[index]).click();
const line = index => cards()[index].querySelector('.prov-status');
test('an answer of one connection test leaves the other cards alone: the key being typed and the result of the other test', async () => {
  open({ providers: [provider('alpha'), provider('beta'), provider('gamma')] });
  check(1);
  check(0);
  await page.wait();
  const key = cards()[2].querySelector('.prov-key-wrap input');
  key.focus();
  page.type(key, 'sk-hal');
  answers.beta({ ok: false, error: 'the key was refused' });
  await page.wait(20);
  answers.alpha({ ok: true, models: [{ id: 'm1' }, { id: 'm2' }] });
  await page.wait(20);
  assert.deepEqual([key.isConnected, document.activeElement === key, state.providersDraft[2].apiKey], [true, true, 'sk-hal']);
  assert.match(line(1).textContent, /^✗ ./);
  assert.ok(line(1).classList.contains('bad') && line(0).classList.contains('good'), line(0).textContent);
  // What the test found is on its card without a new drawing.
  assert.deepEqual([cards()[0].querySelector('textarea').value, cards()[0].querySelector('.prov-modct').textContent], ['m1\nm2', t('provider.modelCount.other', { count: 2 })]);
  assert.equal(page.button(t('provider.testConnection'), cards()[0]).disabled, false);
});
test('a failed test is shown on the card of its provider, also when the cards were drawn again meanwhile', async () => {
  open({ providers: [provider('alpha'), provider('beta')] });
  check(1);
  await page.wait();
  page.button(t('common.delete'), cards()[0]).click();
  answers.beta({ ok: false, error: 'the key was refused' });
  await page.wait(20);
  assert.equal(cards().length, 1);
  assert.match(line(0).textContent, /^✗ ./);
});

// A person in the manual list: the browser says "focus" again when its window comes back, and "change" before "blur" on leaving.
const ids = models => models.map(model => model.id);
const enter = list => { list.focus(); page.fire(list, 'focus', { bubbles: false }); };
const lookAway = list => { page.fire(list, 'blur', { bubbles: false }); page.fire(list, 'focus', { bubbles: false }); };
const leave = list => { list.blur(); page.fire(list, 'change'); page.fire(list, 'blur', { bubbles: false }); };
for (const [id, name, before, after] of [['delta', 'before the first letter', 'm1', 'm1\nmy-model'], ['epsilon', 'in the middle of a name', 'm1\nmy-', 'm1\nmy-model']]) {
  test(`models that a test finds while somebody is in the manual list are kept: the answer comes ${name}`, async () => {
    open({ providers: [provider(id)] });
    check(0);
    await page.wait();
    const list = cards()[0].querySelector('textarea');
    enter(list);
    if (before !== list.value) page.type(list, before);
    answers[id]({ ok: true, models: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }] });
    await page.wait(20);
    assert.ok(line(0).classList.contains('good'));
    assert.deepEqual([list.value, document.activeElement === list], [before, true], 'nothing changes under the cursor');
    lookAway(list);
    page.type(list, after);
    leave(list);
    const [draft] = state.providersDraft;
    assert.deepEqual([ids(draft.models).sort(), draft.hiddenModels], [['m1', 'm2', 'm3', 'my-model'], undefined]);
    assert.deepEqual(list.value.split('\n').sort(), ids(draft.models).sort(), 'the box shows what will be saved');
    assert.equal(cards()[0].querySelector('.prov-modct').textContent, t('provider.modelCount.other', { count: 4 }));
    // What the person takes out himself still goes away and stays away.
    enter(list);
    page.type(list, 'm1\nmy-model');
    leave(list);
    assert.deepEqual([ids(draft.models), draft.hiddenModels], [['m1', 'my-model'], ['m2', 'm3']]);
  });
}
test('models that come in from elsewhere while somebody is in the manual list are not taken for removed ones', async () => {
  open({ providers: [provider('zeta')] });
  const list = cards()[0].querySelector('textarea'), { publishProviderModels } = await page.load('model-catalog.js');
  enter(list);
  publishProviderModels(state.config.providers[0], [{ id: 'm2' }], state.providersDraft);
  lookAway(list);
  page.type(list, 'm1\nmy-model');
  leave(list);
  assert.equal(state.providersDraft[0].hiddenModels, undefined);
});

test('taking away the price of a model can be saved', async () => {
  open({ providers: [provider('alpha', { pricing: { currency: 'CNY', inputPerM: 1, models: [{ model: 'm1', inputPerM: 9 }] } })] });
  assert.equal(node('saveConfigBtn').disabled, true);
  cards()[0].querySelector('.prov-model-price-remove').click();
  assert.deepEqual([node('saveConfigBtn').disabled, state.providersDraft[0].pricing.models], [false, undefined]);
  await domain.saveSettings();
  assert.equal(state.config.providers[0].pricing.models, undefined);
});
