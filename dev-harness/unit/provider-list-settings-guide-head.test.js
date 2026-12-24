'use strict';
// The list of providers can only be sent as a whole, and a provider that is missing in it is deleted together with its key.
// A window that has been open for a while does not know what another window added. The four places outside the model menu:
// the main engine and the speech model in the settings, the welcome guide, "default for new tasks" in the head of a thread.
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const page = openPage(), { document } = page, node = id => document.getElementById(id);
const provider = (id, more = {}) => ({ id, label: id, type: 'openai-compat', baseUrl: `https://${id}.example/v1`, apiKey: '••••' + id.slice(-4), model: 'one', models: [{ id: 'one', label: 'one' }, { id: 'two', label: 'two' }], ...more });
// What the server has: "kimi" was added in another window, "alpha" was given another name there.
const stored = () => ({ workspaces: [], activeProvider: 'alpha', providers: [provider('alpha', { label: 'renamed elsewhere' }), provider('kimi')] });
const held = () => ({ workspaces: [], activeProvider: 'alpha', providers: [provider('alpha')] });
let state, t, util, settings, answers;
before(async () => {
  page.fromIndex();
  ({ state } = await page.load('state.js'));
  state.config = held();
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t; util = await page.load('util.js');
  settings = (await page.load('provider-settings.js')).createProviderSettingsDomain({ buildEmptyState: () => document.createElement('div') });
});
beforeEach(() => {
  answers = true; page.calls.length = 0;
  Object.assign(state, { config: held(), status: { health: [], providerPresets: [{ id: 'custom', label: 'Custom', baseUrl: '', defaultModel: '', models: [] }] }, sessions: [], playbooks: [], providersDraft: undefined, providersDraftSeeded: false, providersDraftDirty: false });
  page.api = (url, { body }) => {
    if (url.startsWith('/api/status')) return answers ? { ok: true, config: stored(), health: [] } : Response.json({ ok: false }, { status: 500 });
    return url === '/api/config' ? { ok: true, config: { ...stored(), ...structuredClone(body) } } : { ok: true };
  };
});
const sent = () => page.calls.filter(call => call.url === '/api/config' && call.body.providers).map(call => call.body);

const places = {
  async 'the main engine in the settings'() {
    settings.fillSettings();
    page.choose(node('cfgMainModel'), 'two');
    return { model: 'two' };
  },
  async 'a speech model that is added'() {
    settings.fillSettings();
    const row = document.querySelector('.asr-add');
    page.type(row.querySelector('.asr-add-model'), 'ears');
    row.querySelector('.asr-add-btn').click();
    return { models: [...provider('alpha').models, { id: 'ears', label: 'ears', caps: ['asr'] }] };
  },
  async '"default for new tasks" in the head of a thread'() {
    const { createQuickSwitchChips } = await page.load('steward-chips.js'), { api } = await page.load('net.js'), host = page.add('div');
    const chips = createQuickSwitchChips({ api, t, state });
    chips.mount(host); chips.setSession({ id: 's', engineRoute: { engine: 'openai', providerId: 'alpha', model: 'two' } });
    host.querySelector('[data-chip="model"]').click(); await page.wait(10);
    document.querySelector('[data-chip-action="setDefault"]').click();
    return { model: 'two' };
  },
};
for (const [place, act] of Object.entries(places)) test(place + ' leaves a provider alone that another window added', async () => {
  const changed = await act(); await page.wait(40);
  assert.equal(sent().length, 1);
  assert.deepEqual(sent()[0].providers, [{ ...stored().providers[0], ...changed }, provider('kimi')]);
});

test('the welcome guide adds its provider to the ones that are there now', async () => {
  const { api } = await page.load('net.js'), { createOnboardingWizardDomain } = await page.load('onboarding-wizard.js');
  createOnboardingWizardDomain({ state, api, el: util.el, t, toast: util.toast, doc: document, providerDraftFromPreset: preset => ({ id: 'mine', label: preset.label, baseUrl: '', apiKey: '', model: '', models: [] }) }).openOnboardingWizard({ startStep: 'provider' });
  await page.wait();
  const field = name => document.querySelector('.onboard-wiz-' + name);
  page.type(field('key'), 'abcdefghijklmnop'); page.type(field('baseurl'), 'https://ark.example.com/api/v3'); page.type(field('model'), 'm');
  field('save').click(); await page.wait(40);
  assert.deepEqual(sent()[0].providers.map(item => item.id), ['alpha', 'kimi', 'mine']);
  assert.equal(sent()[0].providers[2].apiKey, 'abcdefghijklmnop');
  document.querySelector('.onboard-wizard-backdrop').__close();
});

test('when the newest list cannot be read, the one at hand is sent as before', async () => {
  answers = false;
  await places['the main engine in the settings'](); await page.wait(40);
  assert.deepEqual(sent()[0].providers.map(item => [item.id, item.model]), [['alpha', 'two']]);
});
