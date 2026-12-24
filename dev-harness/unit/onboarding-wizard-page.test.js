'use strict';
// The welcome guide as somebody uses it: the way to the settings and back, and the model name that was typed.
// The real page module runs in a small page (lib/page-dom-modules.js).
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom-modules');

const page = openPage(), { document } = page;
let make, t, el, toast, settings;
before(async () => {
  page.add('div', 'toastTray');
  settings = page.add('div', 'settingsModal', 'modal-backdrop hidden');
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  ({ el, toast } = await page.load('util.js'));
  make = (await page.load('onboarding-wizard.js')).createOnboardingWizardDomain;
});
beforeEach(() => { document.querySelectorAll('.onboard-wizard-backdrop').forEach(node => node.__close()); settings.className = 'modal-backdrop hidden'; });

// openModal / closeModal of navigation-controls.js, as far as the guide can notice them.
const openSettings = () => settings.classList.remove('hidden');
const closeSettings = () => { settings.classList.add('hidden'); page.fire(settings, 'ruyi:modalclosed', { bubbles: false }); };
// Esc in app.js: the uppermost window that is not hidden.
const escape = () => { const top = document.querySelectorAll('.modal-backdrop:not(.hidden)').at(-1); if (top.__cancel) top.__cancel(); else closeSettings(); };

async function guide(answer = { ok: true }, startStep = '') {
  const calls = [], state = { sessions: [], playbooks: [], config: { locale: 'zh-CN', permissionMode: 'auto', providers: [] },
    status: { providerPresets: [{ id: 'openai-compatible', label: 'Custom', baseUrl: '', defaultModel: '', models: [] }] } };
  const api = async (url, options) => {
    const body = options?.body ? JSON.parse(options.body) : null;
    calls.push({ url, body });
    if (url === '/api/config') { Object.assign(state.config, body); return { ok: true, config: state.config }; }
    if (url === '/api/status' && answer.elsewhere) return { ok: true, config: { ...state.config, providers: answer.elsewhere } };
    return url === '/api/provider/test' ? answer : { ok: true };
  };
  const domain = make({ state, api, el, t, toast, doc: document, openSettings,
    providerDraftFromPreset: preset => ({ id: preset.id, label: preset.label, baseUrl: '', apiKey: '', model: preset.defaultModel, models: [] }) });
  domain.openOnboardingWizard({ startStep });
  await page.wait();
  return { state, calls, domain };
}
const wizard = () => document.querySelector('.onboard-wizard-backdrop');
const field = name => document.querySelector('.onboard-wiz-' + name);

async function toSettings() {
  const g = await guide({ ok: true }, 'engine');
  page.button(t('onboarding.wizard.engine.cli.action')).click();
  return g;
}
test('the settings opened from the guide are the window on top, and the guide is there again afterwards', async () => {
  const { state } = await toSettings();
  assert.deepEqual(document.querySelectorAll('.modal-backdrop:not(.hidden)').map(node => node.id), ['settingsModal']);
  escape();
  await page.wait();
  assert.equal(settings.classList.contains('hidden'), true);
  assert.deepEqual([wizard()?.classList.contains('hidden'), state.config.onboarding], [false, undefined]);
  assert.ok(wizard().contains(document.activeElement), 'the keyboard is in the guide again');
  // Later visits to the settings have nothing to do with the guide.
  escape();
  await page.wait();
  assert.deepEqual([wizard(), state.config.onboarding.skipped], [null, true]);
  openSettings();
  closeSettings();
  assert.equal(wizard(), null);
});
test('the guide can be called from the settings while it waits behind them', async () => {
  const { domain } = await toSettings();
  domain.openOnboardingWizard();
  assert.equal(wizard().classList.contains('hidden'), false);
  assert.equal(document.querySelectorAll('.onboard-wizard-backdrop').length, 1);
});

async function tested(models, typed, elsewhere) {
  const g = await guide({ ok: true, models, elsewhere }, 'provider');
  page.type(field('key'), 'abcdefghijklmnop');
  page.type(field('baseurl'), 'https://ark.example.com/api/v3');
  page.type(field('model'), typed);
  field('test').click();
  await page.wait(20);
  return g;
}
const listed = [{ id: 'list-a' }, { id: 'list-b' }];
test('the typed model that passed the test stays selected and is saved, also when the service does not list it', async () => {
  const { state, calls } = await tested(listed, 'ep-my-endpoint');
  assert.equal(calls.find(call => call.url === '/api/provider/test').body.provider.model, 'ep-my-endpoint');
  assert.deepEqual([field('model').tagName, field('model').value], ['SELECT', 'ep-my-endpoint']);
  assert.deepEqual(field('model').options.map(option => option.value), ['ep-my-endpoint', 'list-a', 'list-b']);
  field('save').click();
  await page.wait(20);
  assert.equal(state.config.providers[0].model, 'ep-my-endpoint');
});
test('saving the first service keeps one that another window added meanwhile', async () => {
  const { state } = await tested(listed, 'list-a', [{ id: 'beta', apiKey: '••••beta' }]);
  field('save').click();
  await page.wait(20);
  assert.deepEqual([state.config.providers.length, state.config.providers[0]], [2, { id: 'beta', apiKey: '••••beta' }]);
});
test('a listed name and an empty field choose from the list as before', async () => {
  await tested(listed, 'list-b');
  assert.deepEqual([field('model').value, field('model').options.length], ['list-b', 2]);
  wizard().__close();
  await tested(listed, '');
  assert.deepEqual([field('model').value, field('model').options.length], ['list-a', 2]);
});
