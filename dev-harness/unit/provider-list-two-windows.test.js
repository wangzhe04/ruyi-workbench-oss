'use strict';
// The list of providers can only be sent as a whole, and a provider that is missing in it is deleted together with its key.
// A window that has been open for a while does not know what another window added, so it asks before it sends.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { installPage } = require('../lib/page-in-memory');

const page = installPage();
const provider = (id, over = {}) => ({ id, label: id, type: 'openai-compat', baseUrl: `https://${id}.example/v1`, apiKey: '••••' + id, model: 'one', models: ['one', 'two'], ...over });

async function open(answer) {
  for (const [tag, id] of [['div', 'toastTray'], ['div', 'contextMeter'], ['div', 'paletteModal'], ['input', 'paletteInput'], ['div', 'paletteList']]) if (!page.document.getElementById(id)) page.add(tag, id);
  const { state } = await page.load('state.js'), { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  await (await page.load('i18n.js')).setLocale('en-US');
  Object.assign(state, { currentSession: null, status: {}, config: { activeProvider: 'deepseek', providers: [provider('deepseek')] } });
  page.api = url => (url.startsWith('/api/status') ? answer() : { ok: true });
  const sent = [];
  const navigation = createNavigationControlsDomain({
    saveConfigPartial: async patch => { sent.push(patch); return true; }, isProviderMode: () => true, currentEngineMeta: () => ({ providerId: 'deepseek' }), currentModelId: () => 'one',
    onEngineConfigChanged() {}, updateEngineDependentUI() {}, refreshModels() {}, engineLabel: () => 'DeepSeek', getTemplates: () => [], refreshSessions: async () => {},
  });
  return { sent, navigation };
}
const newer = () => ({ ok: true, config: { providers: [provider('deepseek', { label: 'renamed elsewhere' }), provider('kimi')] } });
const effort = async navigation => {
  const host = page.document.createElement('div'); navigation.modelMenuExtras.appendTail(host, () => {});
  const select = host.querySelector('.mc-effort-select'); select.value = 'high'; await select.onchange();
};

test('thinking effort, a removed model and the default model leave a provider alone that another window added', async () => {
  const { sent, navigation } = await open(newer);
  await effort(navigation);
  await navigation.modelMenuExtras.onDelete('one', { engine: 'openai', providerId: 'deepseek' });
  page.document.getElementById('paletteInput').value = 'two'; navigation.renderPalette();   // Ctrl+K, "engine → deepseek · two"
  page.document.querySelectorAll('.palette-item').find(item => /deepseek.*two/.test(item.textContent)).click(); await page.wait(30);
  assert.equal(sent.length, 3);
  for (const { providers } of sent) {
    assert.deepEqual(providers.map(item => item.id), ['deepseek', 'kimi']);
    assert.deepEqual(providers[1], provider('kimi'));
    assert.equal(providers[0].label, 'renamed elsewhere', 'only the fields that were changed here are sent anew');
  }
  assert.equal(sent[0].providers[0].reasoningEffort, 'high');
  assert.deepEqual([sent[1].providers[0].hiddenModels, sent[1].providers[0].model], [['one'], 'two']);
  assert.equal(sent[2].providers[0].model, 'two');
});

test('when the newest list cannot be read, the one at hand is sent as before', async () => {
  const { sent, navigation } = await open(() => new Response('{"ok":false}', { status: 500 }));
  await effort(navigation);
  assert.deepEqual(sent.map(patch => patch.providers.map(item => [item.id, item.reasoningEffort])), [[['deepseek', 'high']]]);
});
