'use strict';
// 3.5 (快2): the page can be used before its settings are there. Whatever is saved in that time and is built from the settings
// (the limits of all models, the folders, the resident skills) must not replace what is stored and nobody has read yet.
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test'), assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage(), limit = (id, model) => JSON.stringify(['openai', id, model]);
const folder = path => ({ path, read: true, write: true, execute: true });
let state, load, stored, release, broken;
before(async () => { page.fromIndex(); ({ state } = await page.load('state.js')); await (await page.load('i18n.js')).setLocale('en-US'); });
beforeEach(async () => {
  stored = { modelsApiBase: 'https://gateway.example.test/v1', modelsApiKey: 'sk-test', claudePricing: { currency: 'CNY', inputPerM: 2 }, usageBudget: { monthly: 50, currency: 'CNY' }, activeProvider: 'far', providers: [{ id: 'far', label: 'far', model: 'big', models: [{ id: 'big' }] }], contextWindowOverrides: { [limit('far', 'other')]: 64000 },
    workspaces: [folder('C:\\work\\A'), folder('C:\\work\\B')], defaultWorkspace: 'C:\\work\\A', recentWorkspaces: ['C:\\work\\B'], residentSkills: [{ id: 'kept' }], theme: 'dark' };
  Object.assign(state, { status: null, config: {}, currentSession: { id: 's1' } }); localStorage.clear?.(); broken = false; page.calls.length = 0;
  let open; const gate = new Promise(go => { open = go; }); release = open;
  page.document.body.replaceChildren(); page.fromIndex();   // fresh fields: only the page of this test listens to them
  page.api = async (url, { body, method }) => {
    if (url.startsWith('/api/status')) { const answer = structuredClone(stored); await gate; if (broken) throw new TypeError('gone'); return { ok: true, config: answer, health: [] }; }
    if (url === '/api/config' && method === 'POST') { Object.assign(stored, structuredClone(body)); return { ok: true, config: structuredClone(stored) }; }
    return { ok: true };
  };
  const settings = (await page.load('provider-settings.js')).createProviderSettingsDomain({ buildEmptyState: () => page.document.createElement('div') });
  const { agentCliMeta } = await page.load('agent-cli-registry.js'), { api } = await page.load('net.js');
  const mine = () => state.config.providers?.find(item => item.id === state.config.activeProvider);
  load = { settings, limits: (await page.load('chat-render-primitives.js')).createChatRenderPrimitives({ state, api, agentCliMeta, settingsRead: settings.settingsRead,
    currentModelId: () => mine()?.model || '', isProviderMode: () => Boolean(state.config.activeProvider), apiErrText: String }),
    folders: (await page.load('workspace-preferences.js')).createWorkspacePreferencesDomain({ saveConfigPartial: settings.saveConfigPartial, settingsRead: settings.settingsRead }) };
});

test('a limit that is set early waits, goes to the model of the settings, and leaves the other limits alone', async () => {
  const start = load.settings.refreshStatus(), save = load.limits.setCtxWindowManual(128000);
  await page.wait(20); assert.deepEqual(Object.keys(stored.contextWindowOverrides), [limit('far', 'other')], 'nothing is sent yet');
  release(); await Promise.all([start, save]);
  assert.deepEqual(stored.contextWindowOverrides, { [limit('far', 'other')]: 64000, [limit('far', 'big')]: 128000 });
});
test('settings that cannot be read: the limit is refused, and nothing is lost', async () => {
  broken = true; const save = load.limits.setCtxWindowManual(128000); release();
  await assert.rejects(save); assert.deepEqual(stored.contextWindowOverrides, { [limit('far', 'other')]: 64000 });
});
test('a folder that is chosen early joins the others', async () => {
  const choice = load.folders.setWorkspace('D:\\new'); await page.wait(20); release();
  assert.equal((await choice).ok, true);
  assert.deepEqual([stored.workspaces.map(row => row.path), stored.recentWorkspaces, stored.defaultWorkspace], [['C:\\work\\A', 'C:\\work\\B', 'D:\\new'], ['D:\\new', 'C:\\work\\B'], 'C:\\work\\A']);
});
test('a whole list built from nothing is refused; a single value is saved, and does not empty the settings that arrive', async () => {
  assert.equal(await load.settings.saveConfigPartial({ residentSkills: [{ id: 'new' }] }), false);
  assert.deepEqual(stored.residentSkills, [{ id: 'kept' }]);
  const start = load.settings.refreshStatus(), real = page.api; let answer;
  page.api = (url, options) => (url === '/api/config' ? new Promise(go => { answer = () => go(real(url, options)); }) : real(url, options));
  const save = load.settings.saveConfigPartial({ theme: 'light' });   // its answer comes after the settings
  release(); await start; assert.equal(state.config.activeProvider, 'far', 'the settings are there');
  answer(); page.api = real; assert.equal(await save, true); assert.equal(state.config.theme, 'light');
  assert.equal(await load.settings.saveConfigPartial({ residentSkills: [{ id: 'kept' }, { id: 'new' }] }), true);
});
// Some settings are written as a group of fields. Before the settings are read the other fields of the group are still empty.
for (const [name, id, value, kept] of [['the gateway address and key', 'cfgClaudeAuthMode', 'bearer', 'modelsApiBase'],
  ['the prices', 'cfgClaudePriceCurrency', 'USD', 'claudePricing'], ['the budget', 'cfgUsageBudgetCurrency', 'USD', 'usageBudget']]) {
  test(`one field of a group changed before the settings are read does not wipe ${name}`, async () => {
    const before = structuredClone(stored);
    load.settings.fillSettings();   // the settings are opened while the status is still on its way
    const node = page.document.getElementById(id); node.value = value; node.dispatchEvent(new Event('change'));
    await page.wait(20); release(); await page.wait(20);
    assert.deepEqual(stored[kept], before[kept]); assert.equal(stored.modelsApiKey, 'sk-test');
  });
}
// One single value saved before the settings are read ends nothing: the page was drawn empty and its groups still are.
for (const [name, id, value, neighbour] of [['the gateway address and key', 'cfgClaudeAuthMode', 'bearer', config => [config.modelsApiBase, config.modelsApiKey]],
  ['the prices', 'cfgClaudePriceCurrency', 'USD', config => config.claudePricing?.inputPerM], ['the budget', 'cfgUsageBudgetCurrency', 'USD', config => config.usageBudget?.monthly],
  ['the search service', 'cfgSearchType', '', config => config.searchBackend?.baseUrl]]) {
  test(`after another value was saved while the settings were on their way, a change in a group does not wipe ${name}`, async () => {
    stored.searchBackend = { type: 'searxng', baseUrl: 'https://search.example.test', apiKey: '' };
    const before = neighbour(structuredClone(stored));
    const start = load.settings.refreshStatus(); load.settings.fillSettings();
    assert.equal(await load.settings.saveConfigPartial({ theme: 'light' }), true);
    const node = page.document.getElementById(id); if (value) node.value = value; node.dispatchEvent(new Event('change'));
    await page.wait(20);
    assert.deepEqual(neighbour(stored), before); assert.equal(stored.modelsApiKey, 'sk-test');
    release(); await start;
  });
}
test('once the page has been filled from the settings a group is saved again', async () => {
  load.settings.fillSettings(); const start = load.settings.refreshStatus(); release(); await start;
  const node = page.document.getElementById('cfgClaudeAuthMode'); node.value = 'bearer'; node.dispatchEvent(new Event('change'));
  await page.wait(20); assert.deepEqual([stored.claudeAuthMode, stored.modelsApiBase, stored.modelsApiKey], ['bearer', 'https://gateway.example.test/v1', 'sk-test']);
});
test('if drawing the page failed once, a group is refused only until the page has been drawn', async () => {
  const field = page.document.getElementById('workspaceInput'), parent = field.parentNode, warn = console.warn; field.remove(); console.warn = () => {};
  try { assert.equal(await load.settings.saveConfigPartial({ theme: 'light' }), true); } finally { console.warn = warn; parent.appendChild(field); }
  const node = page.document.getElementById('cfgClaudeAuthMode'), choose = async () => { node.value = 'bearer'; node.dispatchEvent(new Event('change')); await page.wait(20); };
  await choose(); await choose();
  assert.deepEqual([stored.claudeAuthMode, stored.modelsApiBase], ['bearer', 'https://gateway.example.test/v1']);
});
