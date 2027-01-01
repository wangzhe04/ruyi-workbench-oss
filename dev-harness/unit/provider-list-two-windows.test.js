'use strict';
// A provider that is missing in a saved list is deleted together with its key. A window that has been open for a while does not
// know what another window added, so an action that changes ONE provider says which one and which fields, and the server puts
// them into the list as it is at that moment. Here the real page modules talk to the real writer of the configuration.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { releaseEnvironment } = require('../lib/release-checks');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-two-windows-'));
Object.assign(process.env, releaseEnvironment(path.join(home, 'home'), path.join(home, 'data')));
fs.mkdirSync(process.env.RUYI_HOME, { recursive: true });
const app = require('../lib/server-internals').loadServerInternals(['ConfigPatchHooks', 'readConfig', 'writeConfig', 'maskProviders', 'flushWorkbenchLogs']);
const { installPage, PUBLIC } = require('../lib/page-dom'), page = installPage();
after(async () => { await app.flushWorkbenchLogs(); fs.rmSync(home, { recursive: true, force: true }); });

const provider = (id, over = {}) => ({ id, label: id, type: 'openai-compat', baseUrl: `https://${id}.example/v1`, apiKey: 'sk-key-of-' + id, model: 'one', models: ['one', 'two'].map(name => ({ id: name, label: name })), ...over });
const onDisk = async id => (await app.readConfig()).providers.find(item => item.id === id);
let posts = [], busy = 0;
async function server(url, options) { busy += 1; try { return await answer(url, options); } finally { busy -= 1; } }
async function answer(url, options) {
  if (url.startsWith('/api/config')) {
    posts.push(JSON.parse(options.body));
    try { return { ok: true, config: app.maskProviders(await app.ConfigPatchHooks.applyConfigPatch(posts.at(-1))) }; }
    catch (error) { return new Response(JSON.stringify({ ok: false, error: { code: 'api.internal_error', message: error.message } }), { status: error.statusCode || 500 }); }
  }
  return url.startsWith('/api/status') ? { ok: true, config: app.maskProviders(await app.readConfig()) } : { ok: true };
}
// Window B is open since before window A added "kimi" and gave "deepseek" another name.
async function windowB() {
  posts = [];
  document.body.replaceChildren();
  for (const [tag, id] of [['div', 'toastTray'], ['input', 'workspaceInput'], ['div', 'contextMeter'], ['div', 'paletteModal'], ['input', 'paletteInput'], ['div', 'paletteList'], ['div', 'stab-voice']]) page.add(tag, id);
  const { state } = await page.load('state.js'), i18n = await page.load('i18n.js'), { api } = await page.load('net.js');
  await i18n.setLocale('en-US');
  await app.writeConfig({ ...(await app.readConfig()), activeProvider: 'deepseek', providers: [provider('deepseek')] });
  Object.assign(state, { currentSession: null, status: {}, config: app.maskProviders(await app.readConfig()) });
  await app.writeConfig({ ...(await app.readConfig()), providers: [provider('deepseek', { label: 'renamed elsewhere' }), provider('kimi')] });
  page.api = server;
  const { createProviderSettingsDomain } = await page.load('provider-settings.js'), { createNavigationControlsDomain } = await page.load('navigation-controls.js'), { createQuickSwitchChips } = await page.load('steward-chips.js');
  const settings = createProviderSettingsDomain();
  const navigation = createNavigationControlsDomain({ saveConfigPartial: settings.saveConfigPartial, isProviderMode: () => true, currentEngineMeta: () => ({ providerId: 'deepseek' }), currentModelId: () => 'one',
    onEngineConfigChanged() {}, updateEngineDependentUI() {}, refreshModels() {}, engineLabel: () => 'DeepSeek', getTemplates: () => [], refreshSessions: async () => {} });
  return { state, settings, navigation,
    effort(value) { const host = document.createElement('div'); navigation.modelMenuExtras.appendTail(host, () => {}); const select = host.querySelector('.mc-effort-select'); select.value = value; return select.onchange(); },
    remove: id => navigation.modelMenuExtras.onDelete(id, { engine: 'openai', providerId: 'deepseek' }),
    async asDefault(model) {
      const host = page.add('div', 'head'), chips = createQuickSwitchChips({ api, t: i18n.t, state });
      chips.mount(host); chips.setSession({ id: 's', title: 's', engineRoute: { engine: 'openai', providerId: 'deepseek', model } });
      host.querySelector('[data-chip="model"]').click(); await page.wait(20);
      host.querySelector('[data-chip-action="setDefault"]').click(); await saved();
    } };
}
// The click has reached the server and its answer the page; how long that takes depends on the computer.
async function saved(count = 1) { for (let i = 0; i < 400 && (posts.length < count || busy); i += 1) await page.wait(25); assert.equal(posts.length, count); await page.wait(10); }
async function kimiIsThere() {
  assert.deepEqual((await app.readConfig()).providers.map(item => [item.id, item.label, item.apiKey]), [['deepseek', 'renamed elsewhere', 'sk-key-of-deepseek'], ['kimi', 'kimi', 'sk-key-of-kimi']]);
  assert.deepEqual(await onDisk('kimi'), { ...(await onDisk('kimi')), model: 'one' });
}

test('the thinking effort', async () => {
  const b = await windowB(); await b.effort('high');
  await kimiIsThere(); assert.equal((await onDisk('deepseek')).reasoningEffort, 'high');
});
test('a model taken off the list', async () => {
  const b = await windowB(); await b.remove('one');
  await kimiIsThere(); const now = await onDisk('deepseek');
  assert.deepEqual([now.models.map(item => item.id), now.hiddenModels, now.model], [['two'], ['one'], 'two']);
});
test('"use as default for new tasks" in the menu of a thread', async () => {
  const b = await windowB(); await b.asDefault('two');
  await kimiIsThere(); assert.equal((await onDisk('deepseek')).model, 'two');
  assert.equal(b.state.config.providers.length, 2, 'this window knows the other provider now');
});
test('an engine chosen with Ctrl+K', async () => {
  const b = await windowB();
  document.getElementById('paletteInput').value = 'two'; b.navigation.renderPalette();
  document.querySelectorAll('.palette-item').find(item => /deepseek.*two/.test(item.textContent)).click(); await saved();
  await kimiIsThere(); assert.equal((await onDisk('deepseek')).model, 'two');
});
test('a speech model added in the settings', async () => {
  const b = await windowB(); b.settings.focusAsrSettings();
  document.querySelector('.asr-add-provider').value = 'deepseek'; document.querySelector('.asr-add-model').value = 'whisper-1'; document.querySelector('.asr-add-protocol').value = 'chat-audio';
  document.querySelector('.asr-add-btn').click(); await saved();
  await kimiIsThere(); const now = await onDisk('deepseek');
  assert.deepEqual([now.models.at(-1), now.asrProtocol, (await app.readConfig()).asrModel], [{ id: 'whisper-1', label: 'whisper-1', caps: ['asr'] }, 'chat-audio', 'whisper-1']);
});
test('the main model chosen in the settings', async () => {
  const b = await windowB();
  for (const [, tag, id] of fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').matchAll(/<(input|select|textarea|button|div|section|span|p|label)\b[^>]*?\sid="([\w-]+)"/g)) if (!/^(privacy|dataBackup|workData|mediaGeneration)/i.test(id) && !document.getElementById(id)) page.add(tag, id);   // those build panels of their own
  b.settings.fillSettings();
  const model = document.getElementById('cfgMainModel'); model.value = 'two'; await model.onchange(); await saved();
  await kimiIsThere(); assert.equal((await onDisk('deepseek')).model, 'two');
});
test('a service added with the welcome guide', async () => {
  const b = await windowB(), { api } = await page.load('net.js'), { el, toast } = await page.load('util.js'), { t } = await page.load('i18n.js');
  const { createOnboardingWizardDomain } = await page.load('onboarding-wizard.js');
  b.state.status = { providerPresets: [{ id: 'kimi', label: 'Kimi', baseUrl: 'https://other.example/v1', defaultModel: 'one', models: [] }] };
  createOnboardingWizardDomain({ state: b.state, api, el, t, toast, doc: document,
    providerDraftFromPreset: (preset, taken) => ({ ...provider(taken.includes(preset.id) ? preset.id + '-2' : preset.id, { baseUrl: preset.baseUrl, apiKey: '' }) }) }).openOnboardingWizard({ startStep: 'provider' });
  await page.wait(10);
  const key = document.querySelector('.onboard-wiz-key'); key.value = 'sk-new-key-of-this-window'; key.oninput?.();
  document.querySelector('.onboard-wiz-save').click(); await saved();
  assert.deepEqual((await app.readConfig()).providers.map(item => [item.id, item.apiKey]), [['deepseek', 'sk-key-of-deepseek'], ['kimi', 'sk-key-of-kimi'], ['kimi-2', 'sk-new-key-of-this-window']]);
});
test('two quick changes: the second does not undo the first', async () => {
  const b = await windowB();
  await Promise.all([b.effort('high'), b.remove('one')]);
  await kimiIsThere(); const now = await onDisk('deepseek');
  assert.deepEqual([now.reasoningEffort, now.hiddenModels, now.model], ['high', ['one'], 'two']);
  assert.deepEqual([b.state.config.providers[0].reasoningEffort, b.state.config.providers[0].hiddenModels], ['high', ['one']], 'and the window shows both');
});
test('a provider that is gone is not brought back, and the change is not called saved', async () => {
  const b = await windowB();
  await app.writeConfig({ ...(await app.readConfig()), activeProvider: 'kimi', providers: [provider('kimi')] });
  assert.equal(await b.effort('high'), undefined);
  assert.deepEqual((await app.readConfig()).providers.map(item => item.id), ['kimi']);
  assert.match(document.getElementById('toastTray').textContent, /no longer in the settings/);
  assert.doesNotMatch(document.getElementById('toastTray').textContent, /high/i);
});
test('an older window that sends all it has does not free the id of a removed service', async () => {
  const before = (await app.readConfig()).usedProviderIds; assert.ok(before.includes('deepseek') && before.includes('kimi'));
  const next = await app.ConfigPatchHooks.applyConfigPatch({ theme: 'dark', usedProviderIds: [] });
  assert.deepEqual(next.usedProviderIds, before);
});

test('only the named fields are taken, never a key or an address', async () => {
  await windowB();
  const next = await app.ConfigPatchHooks.applyConfigPatch({ providerChange: { id: 'kimi', fields: { model: 'two', apiKey: 'other', baseUrl: 'https://elsewhere.example', id: 'x' } } });
  assert.deepEqual(next.providers[1], { ...(await onDisk('kimi')), id: 'kimi', model: 'two', apiKey: 'sk-key-of-kimi', baseUrl: 'https://kimi.example/v1' });
  assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(path.join(process.env.RUYI_HOME, 'config.json'), 'utf8')), 'providerChange'), false);
});
