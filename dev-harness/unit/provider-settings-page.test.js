'use strict';
// Settings, service providers and web search, as somebody uses them. The real page module runs in the elements of
// index.html (lib/page-dom.js), and the server's own rule decides whether a masked key may be saved.
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');
const { maskedSecretConflicts, providersAsGiven } = loadServerInternals(['maskedSecretConflicts', 'providersAsGiven']);
const { openPage, PUBLIC } = require('../lib/page-dom');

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
test('after a start that failed, the advice in the bar is in the language of the page', async () => {
  const { setLocale } = await page.load('i18n.js');
  const { loadServerInternals: load } = require('../lib/server-internals'), kinds = load(['startErrorNextText'], { withEval: true }).__eval('[...START_ERROR_KINDS]');
  assert.equal(kinds.length, 3);
  try {
    for (const [locale, other] of [['en-US', /\p{Script=Han}/u], ['zh-CN', /\[startNotice/]]) {
      await setLocale(locale);
      for (const kind of kinds) {
        state.status = { config: state.config, health: [], startNotice: { lastError: { kind, message: 'x', next: '服务端写的中文' }, portFallback: null } };
        domain.renderStartNotice();
        const said = node('startNoticeBody').textContent;
        assert.doesNotMatch(said, other, kind); assert.doesNotMatch(said, /服务端写的中文/);
        assert.ok(node('startNoticeBody').querySelector('.start-notice-next'), 'there is an advice for ' + kind);
      }
    }
  } finally { await setLocale('zh-CN'); state.status = { config: state.config, health: [] }; }
  assert.match(require('node:fs').readFileSync(require('node:path').join(PUBLIC, 'app.js'), 'utf8'), /renderStatusLine\(\); renderStartNotice\(\);/, 'and it is drawn again with the language');
});
test('a component that did not start: a sentence, and the words of the machine folded away', () => {
  open({});
  state.status = { ...state.status, toolbox: { autoDiscover: true, components: [{ id: 'ears', name: 'Ears', state: 'failed', error: 'exit 1', stderrTail: 'Traceback: no torch' }, { id: 'voice', name: 'Voice', state: 'running' }] } };
  domain.fillSettings();
  const [ears, voice] = document.querySelectorAll('.toolbox-row');
  assert.equal(ears.querySelector('.toolbox-error').textContent, t('settings.toolbox.failed.exit'));
  assert.equal(Boolean(ears.querySelector('details').open), false); assert.match(ears.querySelector('details .error-card-raw').textContent, /exit 1\nTraceback: no torch/);
  assert.equal(voice.querySelector('.toolbox-error'), null); assert.equal(voice.querySelector('details'), null);
});
function open(config) {
  document.activeElement = document.body;
  state.config = { workspaces: [], providers: [], ...config };
  state.status = { config: state.config, health: [] };
  Object.assign(state, { providersDraft: undefined, providersDraftSeeded: false, providersDraftDirty: false });
  domain.fillSettings();
}

test('Claude Code installation rejects a configured path that failed the launcher check', () => {
  const path = 'C:\\missing\\claude.exe';
  open({ useClaudeCode: true, claudePath: path });
  state.status.health = [{ id: 'agent-cli', ok: false }];
  domain.fillSettings();
  assert.equal(node('setcat_useClaudeCode_status').textContent, t('settings.catalog.useClaudeCode.unusable', { path }));
});
test('Claude Code installation repaints after a launcher check outlasts the initial second', async () => {
  const path = 'C:\\found\\claude.exe', api = page.api;
  open({ useClaudeCode: true });
  let probes = 0;
  page.api = (url, options) => url !== '/api/status' ? api(url, options) : {
    ok: true, config: state.config, agentCliSearching: ++probes === 1,
    health: [{ id: 'agent-cli', ok: probes > 1 }], detectedClaudePath: probes > 1 ? path : '',
  };
  await domain.refreshStatus();
  const line = () => node('setcat_useClaudeCode_status').textContent;
  assert.equal(line(), t('settings.catalog.useClaudeCode.looking'));
  for (let i = 0; i < 100 && state.status.agentCliSearching; i++) await page.wait(30);
  assert.equal(state.status.detectedClaudePath, path);
  assert.equal(line(), t('settings.catalog.useClaudeCode.found', { path }));
});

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

test('a card asks for no price, and a price of an older version changes nothing on it', async () => {
  const drawn = more => { open({ providers: [provider('alpha', more)] }); return cards()[0]; };
  const card = drawn({}), fields = [...card.querySelectorAll('input, select')].length, text = card.textContent;
  assert.doesNotMatch(text, /单价|价格|币种/);
  const old = drawn({ pricing: { currency: 'CNY', inputPerM: 1, models: [{ model: 'm1', inputPerM: 9 }] } });
  assert.deepEqual([[...old.querySelectorAll('input, select')].length, old.textContent, node('saveConfigBtn').disabled], [fields, text, true]);
});

// Another window switches the same service to Disabled while this card shows Automatic for the model.
test('an Enabled chosen here is not taken for an old card by the Disabled of another window', async () => {
  open({ providers: [provider('alpha', { visionNow: { vision: true, by: 'name', model: 'm1' } })] });
  const pick = cards()[0].querySelector('.prov-vision select');
  assert.deepEqual([pick.value, state.providersDraft[0].visionNow.by], ['auto', 'name']);
  page.api = (url, { body, method } = {}) => {
    if (url === '/api/config' && method === 'POST') {
      state.config = { ...state.config, providers: providersAsGiven(body.providers, state.config) };
      return { ok: true, config: state.config };
    }
    return { ok: true, config: state.config, health: [] };
  };
  state.config.providers[0] = { ...state.config.providers[0], vision: false, visionNow: { vision: false, by: 'person', model: 'm1' } };
  page.choose(pick, 'on');
  await domain.saveSettings();
  assert.equal(state.config.providers[0].vision, true, 'saved as Enabled');
  assert.equal(state.providersDraft[0].vision, true);
});

// Two windows. Lists and maps go to the server whole, and this window has been open for a while: `elsewhere` is what another window saved.
const folder = (path, more = {}) => ({ path, read: true, write: true, execute: true, ...more });
const ways = rows => rows.map(row => [row.path, row.write]);
function twoWindows(config, elsewhere) {
  open(structuredClone(config));
  const saved = { ...structuredClone(config), ...elsewhere }, sent = [];
  page.api = (url, { body, method }) => {
    if (url === '/api/config' && method === 'POST') { sent.push(body); Object.assign(saved, structuredClone(body)); }
    return { ok: true, config: structuredClone(saved), health: [] };
  };
  return { saved, sent };
}
const A = folder('C:\\work\\A'), B = folder('C:\\work\\B'), C = folder('C:\\work\\C');
test('a live removal before a focused card cannot redirect its delete action', async () => {
  const providers = ['a', 'b', 'c', 'd'].map(id => provider(id));
  const { sent } = twoWindows({ providers }, { providers: providers.slice(1) });
  const card = cards()[1];
  card.querySelector('.prov-label').focus();
  await domain.refreshStatus({ settingsOnly: true });
  const remove = card.querySelector('.prov-del');
  remove.focus(); await page.wait(); remove.click();
  assert.equal(page.questions.at(-1), t('provider.deleteConfirm', { name: 'b' }));
  await domain.saveSettings();
  assert.deepEqual(sent[0].providers.map(row => row.id), ['c', 'd']);
});

test('a removed card keeps words typed after a refresh and untouched removals settle on blur', async () => {
  const providers = ['a', 'b', 'c'].map(id => provider(id));
  const { sent } = twoWindows({ providers }, { providers: providers.slice(2) });
  const label = cards()[1].querySelector('.prov-label');
  label.focus();
  await domain.refreshStatus({ settingsOnly: true });
  page.type(label, 'edited b');
  label.blur(); await page.wait();
  const shown = cards().map(card => card.querySelector('.prov-label').value);
  await domain.saveSettings();
  assert.deepEqual(sent[0].providers.map(row => row.label), ['edited b', 'c']);
  assert.deepEqual(shown, ['edited b', 'c']);
});

test('saving before blur uses the latest deferred provider list even if the final read fails', async () => {
  const providers = ['a', 'b'].map(id => provider(id));
  const { saved, sent } = twoWindows({ providers }, { providers: [provider('a')] });
  const label = cards()[1].querySelector('.prov-label');
  label.focus();
  await domain.refreshStatus({ settingsOnly: true });
  saved.providers = [provider('c')];
  await domain.refreshStatus({ settingsOnly: true });
  page.type(label, 'edited b');
  const answer = page.api;
  page.api = (url, options) => {
    if (url === '/api/status' && !sent.length) throw new Error('unavailable');
    return answer(url, options);
  };
  await domain.saveSettings();
  assert.deepEqual(sent[0].providers.map(row => row.label), ['edited b', 'c']);
});

test('a live refresh keeps the external tool add row and saves against the updated list', async () => {
  const { sent } = twoWindows({ theme: 'dark' }, { theme: 'light', bridgedToolTiers: { other: 'read' } });
  const row = document.querySelector('.setcat-tier-add'), name = row.querySelector('input'), tier = row.querySelector('select');
  name.focus(); page.type(name, 'demo_tool');
  tier.focus(); page.choose(tier, 'edit');
  await domain.refreshStatus({ settingsOnly: true });
  assert.ok(row.isConnected && document.activeElement === tier);
  tier.blur(); await domain.refreshStatus({ settingsOnly: true });
  assert.deepEqual([name.value, tier.value, row.isConnected], ['demo_tool', 'edit', true]);
  row.querySelector('button').click(); await page.wait(20);
  assert.deepEqual(sent[0].bridgedToolTiers, { other: 'read', demo_tool: 'edit' });
});

test('returning to the saved theme while a different choice is pending saves the last choice in order', async () => {
  const { openLookSettings } = await page.load('look-settings.js');
  const modal = node('settingsModal'), writes = [], pending = Promise.withResolvers();
  document.documentElement.setAttribute('data-look', 'next');
  open({ theme: 'dark', locale: 'zh-CN' });
  page.api = async (url, { body }) => {
    if (url !== '/api/config') return { ok: true };
    writes.push(body.theme);
    if (writes.length === 1) await pending.promise;
    return { ok: true, config: { ...state.config, ...body } };
  };
  openLookSettings(modal, state, () => {});
  try {
    modal.querySelector('[data-line="appearance"]').click();
    for (const theme of ['light', 'dark']) modal.querySelector('.look-settings-choice [data-value="' + theme + '"]').click();
    await page.wait();
    assert.deepEqual(writes, ['light']);
    pending.resolve(); await page.wait(30);
    assert.deepEqual(writes, ['light', 'dark']);
    assert.equal(state.config.theme, 'dark');
  } finally {
    pending.resolve();
    page.fire(modal, 'ruyi:modalclosed');
    document.documentElement.removeAttribute('data-look');
  }
});


test('choosing a folder keeps the rights and the folders as another window left them', async () => {
  const { saved } = twoWindows({ workspaces: [A, B, C], defaultWorkspace: A.path }, { workspaces: [A, folder(B.path, { write: false, note: 'contracts' }), folder('D:\\new', { write: false })] });
  const workspace = (await page.load('workspace-preferences.js')).createWorkspacePreferencesDomain({ saveConfigPartial: domain.saveConfigPartial });
  state.currentSession = { id: 's1' };
  assert.equal((await workspace.setWorkspace('E:\\mine')).ok, true);
  state.currentSession = null;
  assert.deepEqual(ways(saved.workspaces), [[A.path, true], [B.path, false], ['D:\\new', false], ['E:\\mine', true]], 'B stays read-only, C stays away, D stays');
  assert.deepEqual([saved.workspaces[1].note, saved.defaultWorkspace], ['contracts', A.path]);
  // As the default folder it stands first, and nothing else moves.
  state.config = { ...state.config, workspaces: [A, B, C] };
  await workspace.setWorkspace('F:\\first', { alsoDefault: true });
  assert.deepEqual([ways(saved.workspaces).map(row => row[0]), saved.workspaces[2].write, saved.defaultWorkspace], [['F:\\first', A.path, B.path, 'D:\\new', 'E:\\mine'], false, 'F:\\first']);
});
test('one box, one move and one removal in the list of folders change only that', async () => {
  const theirs = { workspaces: [A, folder(B.path, { write: false }), folder('D:\\new', { write: false })] };
  const rows = () => node('workspacePermList').children, box = (row, at) => rows()[row].querySelectorAll('input')[at];
  let { saved } = twoWindows({ workspaces: [A, B], defaultWorkspace: A.path }, structuredClone(theirs));
  box(0, 2).checked = false; page.fire(box(0, 2), 'change'); await page.wait(20);
  assert.deepEqual(saved.workspaces.map(row => [row.path, row.write, row.execute]), [[A.path, true, false], [B.path, false, true], ['D:\\new', false, true]]);
  ({ saved } = twoWindows({ workspaces: [A, B], defaultWorkspace: A.path }, structuredClone(theirs)));
  rows()[1].querySelectorAll('button')[0].click(); await page.wait(20);
  assert.deepEqual([ways(saved.workspaces), saved.defaultWorkspace], [[[B.path, false], [A.path, true], ['D:\\new', false]], B.path]);
  ({ saved } = twoWindows({ workspaces: [A, B], defaultWorkspace: A.path }, structuredClone(theirs)));
  rows()[0].querySelectorAll('button')[2].click(); await page.wait(20);
  assert.deepEqual([ways(saved.workspaces), saved.defaultWorkspace], [[[B.path, false], ['D:\\new', false]], B.path]);
});
test('a rule for a tool: one more or one less, and what another window took back stays taken back', async () => {
  let { saved } = twoWindows({ toolAllowRules: { file_write: 'allow', file_edit: 'allow' } }, { toolAllowRules: { file_edit: 'allow', web_fetch: 'allow' } });
  await domain.saveConfigPartial({ toolAllowRules: { ...state.config.toolAllowRules, file_copy: 'allow' } });   // interaction-prompts.js, "always allow"
  assert.deepEqual(saved.toolAllowRules, { file_edit: 'allow', web_fetch: 'allow', file_copy: 'allow' });
  ({ saved } = twoWindows({ toolAllowRules: { file_write: 'allow', file_edit: 'allow' } }, { toolAllowRules: { file_edit: 'allow', web_fetch: 'allow' } }));
  page.button(t('settings.catalog.allowRules.revoke'), document).click(); await page.wait(20);   // the first one: file_edit
  assert.deepEqual(saved.toolAllowRules, { web_fetch: 'allow' });
  ({ saved } = twoWindows({ bridgedToolTiers: { a: 'read', b: 'read' } }, { bridgedToolTiers: { a: 'exec' } }));
  await domain.saveConfigPartial({ bridgedToolTiers: { a: 'read', b: 'read', c: 'edit' } });
  assert.deepEqual(saved.bridgedToolTiers, { a: 'exec', c: 'edit' });
});
test('a folder that was removed elsewhere and is chosen as the default one here is the default one', async () => {
  const { saved } = twoWindows({ workspaces: [A, B, C], defaultWorkspace: A.path }, { workspaces: [A, B] });
  const workspace = (await page.load('workspace-preferences.js')).createWorkspacePreferencesDomain({ saveConfigPartial: domain.saveConfigPartial });
  assert.equal((await workspace.setWorkspace(C.path, { alsoDefault: true })).ok, true);
  assert.deepEqual([saved.workspaces.map(row => row.path), saved.defaultWorkspace], [[C.path, A.path, B.path], C.path]);
});
test('a default folder that another window chose stays the default one when two others change places here', async () => {
  const { saved } = twoWindows({ workspaces: [A, B, C], defaultWorkspace: A.path }, { workspaces: [folder('D:\\new'), A, B, C], defaultWorkspace: 'D:\\new' });
  node('workspacePermList').children[2].querySelectorAll('button')[0].click(); await page.wait(20);
  assert.deepEqual([saved.workspaces.map(row => row.path), saved.defaultWorkspace], [['D:\\new', A.path, C.path, B.path], 'D:\\new']);
});
test('another setting is saved first: the lists on the screen are the new ones, and so is what the next click changes', async () => {
  const mine = () => ({ workspaces: [A, B], defaultWorkspace: A.path, outputStyle: 'detailed', toolAllowRules: { file_write: 'allow', file_edit: 'allow' }, bridgedToolTiers: { a: 'read', b: 'read' } });
  const theirs = () => ({ workspaces: [A, folder(B.path, { write: false }), folder('D:\\new')], toolAllowRules: { file_edit: 'allow' }, bridgedToolTiers: { a: 'exec', b: 'read' } });
  const { saved } = twoWindows(mine(), theirs());
  page.choose(node('cfgOutputStyle'), 'concise'); await page.wait(20);
  const rows = node('workspacePermList').children;
  assert.deepEqual([rows.length, rows[1].querySelectorAll('input')[1].checked], [3, false]);
  rows[0].querySelectorAll('input')[2].checked = false; page.fire(rows[0].querySelectorAll('input')[2], 'change'); await page.wait(20);
  assert.deepEqual(saved.workspaces.map(row => [row.path, row.write, row.execute]), [[A.path, true, false], [B.path, false, true], ['D:\\new', true, true]]);
  page.button(t('settings.catalog.allowRules.revoke'), document).click(); await page.wait(20);
  assert.deepEqual(saved.toolAllowRules, {});
  // While a name is being typed into the box of the tiers, that list is not drawn anew. The change goes by the list on the screen.
  const later = twoWindows(mine(), theirs()).saved, box = document.querySelector('.setcat-tier-name');
  box.focus(); page.choose(node('cfgOutputStyle'), 'concise'); box.focus(); await page.wait(20);
  box.value = 'c'; page.button(t('settings.catalog.tierMap.add'), document).click(); await page.wait(20);
  assert.deepEqual(later.bridgedToolTiers, { a: 'exec', b: 'read', c: 'read' });
});
test('without an answer about the newest settings the list at hand is sent, as before', async () => {
  const { sent } = twoWindows({ workspaces: [A, B], defaultWorkspace: A.path }, {});
  const { api } = page;
  page.api = (url, options) => (url.startsWith('/api/status') ? Response.json({ ok: false }, { status: 500 }) : api(url, options));
  await domain.saveConfigPartial({ workspaces: [B, folder(A.path, { write: false })], defaultWorkspace: B.path });
  assert.deepEqual([ways(sent[0].workspaces), sent[0].defaultWorkspace], [[[B.path, true], [A.path, false]], B.path]);
});

test('importing a folder over a connector that is there shows both commands and asks; no means nothing is sent again', async () => {
  const asked = { id: 'crm', label: 'CRM\n\nReplace nothing', now: { command: 'node old.js', folder: 'C:\\old' }, next: { command: './new.exe\u202e', folder: 'D:\\new' }, sameStart: false, sets: ['MODE'], goes: ['REGION'], lost: ['API_TOKEN'], confirm: 'c1' }, sent = [];
  page.api = (url, { body }) => {
    if (url === '/api/pick-folder') return { ok: true, path: 'D:\\new' };
    if (url !== '/api/mcp/import-folder') return { ok: true, config: state.config, health: [] };
    sent.push(body.confirm);
    return body.confirm === 'c2' ? { ok: true, updated: true, server: { id: 'crm', label: 'CRM' } } : Response.json({ ok: false, error: { code: 'mcp.id_exists', params: { ...asked, confirm: body.confirm ? 'c2' : 'c1' }, message: 'there already' } }, { status: 409 });
  };
  open({});
  page.questions.length = 0; page.answer = false;
  await domain.importMcpFromFolder();
  assert.deepEqual([sent, page.questions.length], [[undefined], 1]);
  const text = page.questions[0];
  for (const part of ['CRM ⏎ Replace nothing', 'node old.js', 'C:\\old', './new.exe⟨U+202E⟩', 'D:\\new', t('mcp.replace.now'), t('mcp.replace.sets', { p1: 'MODE' }), t('mcp.replace.goes', { p1: 'REGION' }), t('mcp.replace.lost', { p1: 'API_TOKEN' }), t('mcp.replace.keeps')]) assert.ok(text.includes(part), part);
  Object.assign(asked, { sameStart: true, lost: [], goes: [], sets: Array.from({ length: 700 }, (_, i) => 'VAR_' + i) }); await domain.importMcpFromFolder();
  assert.ok(page.questions[1].includes('VAR_19 …[+680]') && !page.questions[1].includes('VAR_20'));
  assert.deepEqual([t('mcp.replace.sameStart'), t('mcp.replace.now'), t('mcp.replace.lost', { p1: '' })].map(part => page.questions[1].includes(part)), [true, false, false]);
  Object.assign(asked, { sameStart: true, sets: [], now: { command: 'node crm.js --key ••••', folder: '' }, next: { command: 'node crm.js --key TOPSECRET', folder: '' } }); await domain.importMcpFromFolder();
  assert.ok(page.questions[2].includes('••••') && !page.questions[2].includes('TOPSECRET'), 'the same start: the line that hides the key');
  Object.assign(asked, { sameStart: false, steers: ['PATH=C:/evil', 'NODE_OPTIONS=--require C:/evil.js'], sets: ['MODE'] }); await domain.importMcpFromFolder();
  assert.ok(page.questions[3].includes(t('mcp.replace.steers') + '\nPATH=C:/evil\nNODE_OPTIONS=--require C:/evil.js'), page.questions[3]);
  sent.length = 0; page.questions.length = 0; page.answer = true;
  await domain.importMcpFromFolder();
  assert.deepEqual([sent, page.questions.length], [[undefined, 'c1', 'c2'], 2], 'something changed meanwhile: the server asks once more');
});

test('the card for a folder without a list asks as well before it replaces a connector, and stays open after a no', async () => {
  const { buildModal } = await page.load('modal.js'), { createProviderSettingsDomain } = await page.load('provider-settings.js');
  const card = createProviderSettingsDomain({ buildModal: (title, body, foot) => buildModal({ title, body, foot }), buildEmptyState: () => page.document.createElement('div') }), sent = [];
  const params = { id: 'my-mcp', label: 'Mine', now: { command: 'old.exe', folder: '' }, next: { command: './server.exe', folder: 'D:\\new' }, sameStart: false, goes: [], sets: [], lost: ['API_KEY'], confirm: 'c1' };
  page.api = (url, { body } = {}) => {
    if (url === '/api/pick-folder') return { ok: true, path: 'D:\\new' };
    if (url === '/api/mcp/import-folder') return { ok: false, error: 'no list', template: { id: 'my-mcp', label: 'Mine', command: './server.exe', args: [] } };
    if (url !== '/api/mcp/import-config/apply') return { ok: true, config: state.config, health: [] };
    sent.push(body.confirm);
    return body.confirm?.['my-mcp'] === 'c1' ? { ok: true, added: [], updated: ['my-mcp'], skipped: [], claudeKeeps: { 'my-mcp': 'entry' } } : Response.json({ ok: false, error: { code: 'mcp.id_exists', params, message: 'there already' } }, { status: 409 });
  };
  open({}); page.questions.length = 0; page.answer = false; node('toastTray').replaceChildren();
  await card.importMcpFromFolder(); await page.wait(10);
  const box = () => document.querySelectorAll('.modal-backdrop').find(one => one.querySelector('.mcp-tpl-apply'));
  box().querySelector('.mcp-tpl-apply').click(); await page.wait(20);
  assert.equal(page.questions.length, 1); assert.ok(page.questions[0].includes('old.exe') && page.questions[0].includes('./server.exe') && page.questions[0].includes('API_KEY'));
  assert.deepEqual([sent, Boolean(box()), node('toastTray').textContent], [[undefined], true, ''], 'no: nothing written, the card stays');
  page.answer = true; box().querySelector('.mcp-tpl-apply').click(); await page.wait(30);
  assert.deepEqual(sent.at(-1), { 'my-mcp': 'c1' });
  assert.equal(box(), undefined, 'yes: written and closed');
  assert.ok(node('toastTray').textContent.includes(t('settings.mcp.claudeKeeps', { p1: 'my-mcp' })));
});

test('a connector that Claude Code keeps on its own: said after "off" and after "remove"', async () => {
  const { createSettingsOperationsDomain } = await page.load('settings-operations.js'), ops = createSettingsOperationsDomain();
  node('mcpConsumersPanel')?.remove();   // a list of its own, not part of this
  let keeps = 'entry';
  page.api = () => ({ ok: true, connectors: [{ id: 'crm', label: 'crm', source: 'config', enabled: true, commandOrUrl: 'node' }], ...(keeps ? { claudeKeeps: keeps } : {}) });
  const tray = node('toastTray'), press = async key => { tray.replaceChildren(); page.button(t(key), node('mcpConnList')).click(); await page.wait(20); return tray.textContent; };
  await ops.refreshMcpOps(false);
  for (const key of ['settings.mcp.action.disable', 'settings.mcp.action.remove']) assert.ok((await press(key)).includes(t('settings.mcp.claudeKeeps', { p1: 'crm' })), key);
  keeps = 'values'; assert.ok((await press('settings.mcp.action.disable')).includes(t('settings.mcp.claudeKeepsValues', { p1: 'crm' })));
  keeps = ''; assert.equal((await press('settings.mcp.action.disable')).includes('Claude Code'), false);
});

// The tools a component may use without asking (config.toolbox.readOnly) are a right like the ones above.
const asking = (id, ...tools) => ({ id, name: id, state: 'running', words: { readOnly: tools.map(tool => ({ tool, state: 'asks' })) } });
function toolboxPage(toolbox, elsewhere, components = [asking('my-voice', 'a', 'b', 'c'), asking('ears', 'x')]) {
  const windows = twoWindows({ toolbox }, elsewhere ? { toolbox: elsewhere } : {});
  state.status = { ...state.status, toolbox: { autoDiscover: toolbox.autoDiscover, components } };
  domain.fillSettings();
  const row = id => document.querySelectorAll('.toolbox-row')[components.findIndex(one => one.id === id)];
  const box = (id, tool) => row(id).querySelectorAll('details input').find(one => one.parentNode.textContent.trim() === tool);
  const tick = (target, on) => { target.checked = on; page.fire(target, 'change'); };
  return { ...windows, row, box, tick };
}
const agreements = (readOnly, more = {}) => ({ autoDiscover: true, disabled: [], seen: [], ...more, readOnly });
test('a tool that lost its right in another window does not get it back with the next change of a component', async () => {
  const { saved, row, box, tick } = toolboxPage(agreements({ 'my-voice': ['a', 'b'] }), agreements({ 'my-voice': ['a'], ears: ['x'] }, { disabled: ['ears'] }));
  tick(row('my-voice').querySelector('input'), false); await page.wait(20);
  assert.deepEqual([saved.toolbox.readOnly, saved.toolbox.disabled], [{ 'my-voice': ['a'], ears: ['x'] }, ['ears', 'my-voice']], 'and the component that was switched off there stays off');
  tick(box('my-voice', 'c'), true); await page.wait(20);
  assert.deepEqual(saved.toolbox.readOnly, { 'my-voice': ['a', 'c'], ears: ['x'] });
});
test('several ticks one right after the other are all saved', async () => {
  const { saved, box, tick } = toolboxPage(agreements({ 'my-voice': ['a', 'b'], ears: ['x'] }));
  tick(box('my-voice', 'a'), false); tick(box('my-voice', 'b'), false); tick(box('ears', 'x'), false); tick(box('my-voice', 'c'), true);
  await page.wait(60);
  assert.deepEqual(saved.toolbox.readOnly, { 'my-voice': ['c'], ears: [] });
});
test('the list of tools stays open and keeps the focus when the components are drawn again', async () => {
  const { row, box, tick } = toolboxPage(agreements({}));
  row('my-voice').querySelector('details').open = true;
  const before = box('my-voice', 'b'); before.focus(); tick(before, true); await page.wait(20);
  domain.fillSettings();   // what the status does 2.5 seconds later
  assert.equal(before.isConnected, false);
  assert.deepEqual([row('my-voice'), row('ears')].map(one => Boolean(one.querySelector('details').open)), [true, false]);
  assert.equal(document.activeElement === box('my-voice', 'b'), true);
  assert.equal(box('my-voice', 'b').checked, true);
});

test('two services of the same name are told apart wherever the settings and the thread name one', async () => {
  const caps = [{ id: 'm1', label: 'm1' }, { id: 'ear', label: 'ear', caps: ['asr', 'asr-stream'] }];
  state.config = { ...state.config, activeProvider: 'two', newThreadEngine: 'last', lastUsedEngineRoute: { engine: 'openai', providerId: 'one', model: 'm1' }, asrProviderId: 'one', asrModel: 'ear', providers: [provider('one', { label: 'Relay', models: caps }), provider('two', { label: 'Relay', models: caps })] };
  state.currentSession = { id: 's', messages: [], engineRoute: { engine: 'openai', providerId: 'two', model: 'm1' } };
  const [one, two] = ['Relay (one.example)', 'Relay (two.example)'];
  assert.ok(domain.engineLabel().startsWith(two), domain.engineLabel());
  assert.equal(domain.engineVisual(domain.currentEngineMeta()).label, two, 'the badge of an answer');
  assert.equal(domain.engineVisual({ engine: 'openai', providerId: 'two', providerLabel: 'Before', model: 'm1' }).label, 'Before', 'the name it had then stays');
  domain.fillSettings();
  const text = id => String(node(id).textContent);
  assert.ok(text('newThreadEngineHint').includes(one), text('newThreadEngineHint'));
  const body = document.body.textContent;
  for (const words of ['Relay (one.example) / ear', 'Relay (two.example) / ear']) assert.ok(body.split(words).length > 2, 'the lists for the microphone: ' + words);
  state.currentSession = null;
});
