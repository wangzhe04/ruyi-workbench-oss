'use strict';
// The fields of the settings that keep a place of their own come from the catalogue (settings-catalog.js, SETTINGS_FORMS),
// not from index.html. The table below is what a person sees and what is written: it names ids and values only, so it also
// runs against the hand-written page of an older commit (RUYI_TEST_PUBLIC, lib/page-dom.js), and passed there.
require('../lib/self-isolate-home.js');
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openPage, PUBLIC } = require('../lib/page-dom');

const [zh, en] = ['zh-CN', 'en-US'].map(name => JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', name + '.json'), 'utf8')));
const page = openPage(), { document } = page, node = id => document.getElementById(id);
let state, domain, catalog;
const early = [];   // warnings while the domain is created
before(async () => {
  page.fromIndex();
  ({ state } = await page.load('state.js'));
  state.config = { providers: [], workspaces: [] };
  const i18n = await page.load('i18n.js'), { createProviderSettingsDomain } = await page.load('provider-settings.js');
  // In the order of the app: app.js creates the domain while it loads, the language files come later, in boot().
  const warn = console.warn;
  console.warn = (...words) => early.push(words.join(' '));
  try { domain = createProviderSettingsDomain({ buildEmptyState: () => document.createElement('div'), applyUiMode: () => {} }); }
  finally { console.warn = warn; }
  await i18n.setLocale('zh-CN');
  catalog = await page.load('settings-catalog.js');
  page.api = (url, { body, method }) => {
    if (url.startsWith('/api/status')) return { ok: true, config: state.config, health: [] };
    if (url !== '/api/config' || method !== 'POST') return { ok: true };
    return { ok: true, config: { ...state.config, ...structuredClone(body) } };
  };
});
const nest = (key, value) => key.split('.').reduceRight((inner, part) => ({ [part]: inner }), value);
const read = (from, key) => key.split('.').reduce((at, part) => (at === null || at === undefined ? at : at[part]), from);
function open(config) {
  document.activeElement = document.body;
  state.config = { workspaces: [], providers: [], ...config };
  state.status = { config: state.config, health: [], detectedClaudePath: 'C:\\found\\claude.cmd', detectedKimiPath: '' };
  Object.assign(state, { providersDraft: undefined, providersDraftSeeded: false, providersDraftDirty: false });
  domain.fillSettings();
}
const shown = id => (node(id).type === 'checkbox' ? node(id).checked : node(id).value);
async function enter(id, value) { page.calls.length = 0; page.choose(node(id), value); await page.wait(15); return page.calls.filter(call => call.url === '/api/config' && call.method === 'POST').map(call => call.body); }

// [id, key, what is shown when nothing is stored, a stored value, shown for it, entered, written for it, entered to go back, written then]
const ROWS = [
  ['cfgUiMode', 'uiMode', 'pro', 'simple', 'simple', 'simple', 'simple', 'pro', 'pro'],
  ['cfgOutputStyle', 'outputStyle', 'detailed', 'concise', 'concise', 'concise', 'concise', 'detailed', 'detailed'],
  ['cfgKillDisc', 'killOnDisconnect', false, true, true, true, true, false, false],
  ['cfgPermissionTimeout', 'permissionTimeoutMs', '0', 90000, '90000', '60000', 60000, '0', 0],
  ['cfgQuestionTimeout', 'questionTimeoutMs', '0', 900000, '900000', '300000', 300000, '0', 0],
  ['cfgPermBridge', 'permissionBridge', false, true, true, true, true, false, false],
  ['cfgUsageBudgetMonthly', 'usageBudget.monthly', '', 0, '0', '200', 200, '', null, 'usageBudget'],
  ['cfgUsageBudgetCurrency', 'usageBudget.currency', 'CNY', 'USD', 'USD', 'EUR', undefined, 'CNY', undefined],
  ['cfgOpenaiMaxToolIterations', 'openaiMaxToolIterations', '100', 7, '7', '999', 200, '', 100],
  ['cfgMaxTurns', 'maxTurns', '', '12', '12', '30', '30', '', ''],
  ['cfgSubagentMaxConcurrent', 'subagentMaxConcurrent', '16', 3, '3', '99', 64, '', 16],
  ['cfgSubagentMaxPerTurn', 'subagentMaxPerTurn', '64', 0, '0', '999', 256, '', 64],
  ['cfgAgentAutoWake', 'agentAutoWake', true, false, false, false, false, true, true],
  ['cfgAgentWorkflowMaxNodes', 'agentWorkflowMaxNodes', '128', 9, '9', '999', 256, '', 128],
  ['cfgAgentNodeWrapUpMinutes', 'agentNodeWrapUpMs', '0', 300000, '5', '500', 7200000, '', 0],
  ['cfgTurnIdleMinutes', 'turnIdleTimeoutMs', '10', 120000, '2', '99', 3600000, '', 600000],
  ['claudePathInput', 'claudePath', 'C:\\found\\claude.cmd', 'C:\\a\\claude.cmd', 'C:\\a\\claude.cmd', '  C:\\b.cmd ', 'C:\\b.cmd', '', ''],
  ['kimiPathInput', 'kimiPath', '', 'C:\\a\\kimi.exe', 'C:\\a\\kimi.exe', ' k.exe ', 'k.exe', '', ''],
  ['cfgPartial', 'includePartialMessages', false, true, true, true, true, false, false],
  ['cfgResume', 'autoResumeClaudeSessions', false, true, true, true, true, false, false],
  ['cfgThinkingEffort', 'claudeThinkingEffort', '', 'high', 'high', 'max', 'max', '', ''],
  ['cfgExtraArgs', 'extraClaudeArgs', '', ['--a', 'b'], '--a\nb', ' --x \n\n y ', ['--x', 'y'], '', []],
  ['cfgEngineMode', 'engineMode', 'legacy', 'interactive', 'interactive', 'interactive', 'interactive', 'legacy', 'legacy'],
  ['cfgModelsApiBase', 'modelsApiBase', '', 'https://a.example', 'https://a.example', ' https://b.example ', 'https://b.example', '', ''],
  ['cfgModelsApiKey', 'modelsApiKey', '', '••••abcd', '••••abcd', 'sk-new', 'sk-new', '', ''],
  ['cfgClaudeAuthMode', 'claudeAuthMode', 'auto', 'bearer', 'bearer', 'x-api-key', 'x-api-key', 'auto', 'auto'],
  ['cfgClaudePriceIn', 'claudePricing.inputPerM', '', 0, '0', '3', 3, '', null, 'claudePricing'],
  ['cfgClaudePriceOut', 'claudePricing.outputPerM', '', 15, '15', '9', 9, '', null, 'claudePricing'],
  ['cfgClaudePriceCurrency', 'claudePricing.currency', 'CNY', 'JPY', 'JPY', 'GBP', undefined, 'CNY', undefined],
  ['cfgDiscoverModels', 'discoverModelsFromProxy', true, false, false, false, false, true, true],
  ['cfgExtraModels', 'extraModels', '', ['m1', 'm2|M'], 'm1\nm2|M', ' a \n b|B ', ['a', 'b|B'], '', []],
  ['cfgBeta', 'betaInterleavedThinking', false, true, true, true, true, false, false],
  ['cfgThinkBudget', 'thinkingBudget', '', '8000', '8000', '16000', '16000', '', ''],
  ['cfgSearchType', 'searchBackend.type', 'builtin', 'searxng', 'searxng', 'custom', 'custom', 'builtin', 'builtin'],
  ['cfgSearchBaseUrl', 'searchBackend.baseUrl', '', 'http://s', 'http://s', ' http://t ', 'http://t', '', ''],
  ['cfgDesktopMcpEnabled', 'desktopMcp.enabled', true, false, false, false, false, true, true],
  ['cfgDesktopMcpCommand', 'desktopMcp.command', '', 'python', 'python', ' py ', 'py', '', ''],
  ['cfgDesktopMcpArgs', 'desktopMcp.args', '', ['-m', 'x'], '-m\nx', ' -X \nutf8', ['-X', 'utf8'], '', []],
  ['cfgDesktopMcpCwd', 'desktopMcp.cwd', '', 'C:\\acc', 'C:\\acc', ' C:\\d ', 'C:\\d', '', ''],
  ['cfgBrowserMode', 'browserAutomation.mode', 'system', 'cdp', 'cdp', 'managed', 'managed', 'system', 'system'],
  ['cfgBrowserExecutable', 'browserAutomation.executable', '', 'C:\\c.exe', 'C:\\c.exe', ' C:\\e.exe ', 'C:\\e.exe', '', ''],
  ['cfgBrowserCdpUrl', 'browserAutomation.cdpUrl', 'http://127.0.0.1:9222', 'http://127.0.0.1:1', 'http://127.0.0.1:1', ' http://127.0.0.1:2 ', 'http://127.0.0.1:2', '', ''],
  ['cfgBridgeExternal', 'bridgeExternalToolsToProvider', true, false, false, false, false, true, true],
  ['cfgMcpMode', 'mcpCommandMode', 'auto', 'node', 'node', 'exe', 'exe', 'auto', 'auto'],
  ['cfgToolLoadingMode', 'toolLoadingMode', 'auto', 'full', 'full', 'full', 'full', 'auto', 'auto'],
  ['cfgSummarySingleShotMax', 'summarySingleShotMaxTokensV1', '32768', 65536, '65536', '16384', 16384, '32768', 32768],
];
// Written together with others: a price alone has a currency only once there is a price; the budget's currency only with a sum.
const ALONE_NOT_WRITTEN = new Set(['cfgUsageBudgetCurrency', 'cfgClaudePriceCurrency']);

test('nothing stored: every field shows the usual value', () => {
  open({});
  assert.deepEqual(ROWS.map(([id]) => [id, shown(id)]), ROWS.map(([id, , usual]) => [id, usual]));
});

// Every stored value at once.
const merged = () => ROWS.reduce((config, [, key, , stored]) => {
  const [whole, part] = key.split('.');
  config[whole] = part ? { ...config[whole], [part]: stored } : stored;
  return config;
}, {});

test('a stored value is shown again', () => {
  open(merged());
  assert.deepEqual(ROWS.map(([id]) => [id, shown(id)]), ROWS.map(([id, , , , expected]) => [id, expected]));
});

test('with Kimi a stored thinking effort stays in sight, also one that this list does not offer for it', () => {
  for (const effort of ['', 'medium', 'high', 'xhigh']) {
    open({ agentCliType: 'kimi', claudeThinkingEffort: effort });
    assert.equal(shown('cfgThinkingEffort'), effort);
  }
});

test('what is entered is written, and going back to the usual value writes that', async () => {
  open(merged());
  for (const [id, key, , stored, , entered, written, back, writtenBack, group] of ROWS) {
    if (ALONE_NOT_WRITTEN.has(id)) continue;
    if (group) open(nest(key, stored));   // alone in its group, so that emptying it empties the group
    for (const [value, expected, last] of [[entered, written, false], [back, writtenBack, true]]) {
      const bodies = await enter(id, value);
      assert.equal(bodies.length, 1, `${id}: one write for ${JSON.stringify(value)}`);
      const whole = key.split('.')[0];
      // A group whose boxes are all empty is written as null.
      const got = last && expected === null && bodies[0][whole] === null ? null : read(bodies[0], key);
      assert.deepEqual(got, expected, `${id}: ${JSON.stringify(value)}`);
    }
  }
});

test('the currency goes with the sum it belongs to', async () => {
  open({ usageBudget: { monthly: 5, currency: 'CNY' }, claudePricing: { inputPerM: 1, currency: 'CNY' } });
  assert.deepEqual(await enter('cfgUsageBudgetCurrency', 'EUR'), [{ usageBudget: { monthly: 5, currency: 'EUR' } }]);
  assert.deepEqual(await enter('cfgClaudePriceCurrency', 'GBP'), [{ claudePricing: { currency: 'GBP', inputPerM: 1 } }]);
});

test('a number of turns that is no number is not written and the stored one comes back', async () => {
  for (const [id, key] of [['cfgMaxTurns', 'maxTurns'], ['cfgThinkBudget', 'thinkingBudget']]) {
    open({ [key]: '12' });
    assert.deepEqual(await enter(id, 'abc'), [], id);
    assert.equal(shown(id), '12');
  }
});

test('the fields are drawn before any language is loaded, without asking for a text', () => {
  assert.deepEqual(early, []);
});

// What a search of the settings reads, and what a person reads: label, help, choices and placeholder in both languages.
test('every field of the catalogue stands on the page with its words', () => {
  open({});
  const fields = catalog.formFields();
  assert.deepEqual(fields.map(f => f.id).sort(), ROWS.map(row => row[0]).concat('cfgLocale', 'cfgSearchApiKey').sort());
  for (const field of fields) {
    const control = node(field.id), label = field.type === 'check' ? control.closest('label').querySelector('span') : control.closest('.field-block').querySelector('label');
    assert.ok(control.closest('#stab-' + field.tab), `${field.id} on the page ${field.tab}`);
    // The words of the search address are chosen by the search type (updateSearchBackendVisibility).
    assert.deepEqual([label.getAttribute('data-i18n'), label.textContent], [field.label, field.id === 'cfgSearchBaseUrl' ? 'Base URL' : zh[field.label]], field.id);
    for (const key of [field.label, field.help, field.ph, ...(field.options || []).map(option => option[1])].filter(Boolean)) assert.ok(zh[key] && en[key], `${field.id}: ${key}`);
    if (field.help) assert.equal(control.closest('.field-block, .field-row').querySelector(`[data-i18n="${field.help}"]`).textContent, zh[field.help], field.id);
    // The choices of a waiting time are filled by the page, the placeholder of the search address by the search type.
    if (field.ph && field.id !== 'cfgSearchBaseUrl') assert.equal(control.getAttribute('placeholder'), zh[field.ph], field.id);
    for (const [value, key] of field.options || []) assert.equal([...control.options].find(option => option.value === value).textContent, key ? zh[key] : value, field.id);
  }
});

test('the level says what stays in sight when the settings are designed anew', () => {
  const all = [...catalog.formFields(), ...catalog.catalogFields()];
  assert.deepEqual(all.filter(f => !['basic', 'all'].includes(f.level || 'all')), []);
  assert.deepEqual(all.filter(f => f.level === 'basic').map(f => f.key).sort(),
    ['appendSystemPrompt', 'locale', 'permissionTimeoutMs', 'searchBackend.apiKey', 'searchBackend.baseUrl', 'searchBackend.type', 'theme', 'usageBudget.monthly']);
});

// The repository is public and app/ is what a person gets.
test('nothing that is delivered names a folder of the maintainer', () => {
  const root = path.join(__dirname, '../../ruyi-workbench/app');
  const texts = ['public', 'src'].flatMap(dir => fs.readdirSync(path.join(root, dir), { recursive: true }).filter(name => /\.(js|html|css|json)$/.test(name)).map(name => path.join(dir, name)));
  assert.deepEqual(texts.filter(name => /\b[A-Z]:[\\/]+ry[\\/]/i.test(fs.readFileSync(path.join(root, name), 'utf8'))), []);
});
