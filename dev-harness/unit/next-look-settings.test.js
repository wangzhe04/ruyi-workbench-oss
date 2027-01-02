'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage(), { document } = page;
const node = id => document.getElementById(id);
const config = { newLook: true, providers: [{ id: 'first', label: 'A', model: 'A1' }, { id: 'other', label: 'B' }],
  activeProvider: 'first', newThreadEngine: 'last', lastUsedEngineRoute: { engine: 'openai', providerId: 'other', model: 'B2' },
  stewardEnabledV1: true, permissionMode: 'default', permissionTimeoutMs: 60000, outputStyle: 'concise',
  workspaces: [{ path: 'C:\\original' }, { path: 'D:\\other' }], theme: 'system', locale: 'zh-CN', privacyModeV1: 'basic' };
let i18n, catalog, findSettings, settingsLines, openLookSettings;
before(async () => {
  page.fromIndex();
  i18n = await page.load('i18n.js');
  catalog = await page.load('settings-catalog.js');
  ({ openLookSettings } = await page.load('look-settings.js'));
  ({ settingsLines } = await page.load('look-settings-lines.js'));
  ({ findSettings } = await page.load('look-settings-search.js'));
  const look = await page.load('look.js');
  document.documentElement.setAttribute('data-look', 'next');
  i18n.setWording({ ...look.LOOK_WORDS, ...look.LEVEL_WORDS });
  await i18n.setLocale('zh-CN');
  catalog.mountSettingsForms({ t: i18n.t });
});
for (const lang of ['zh-CN', 'en-US']) test(lang + ' reads the effective route, waits, budget, privacy and folders', async () => {
  await i18n.setLocale(lang);
  const read = changes => settingsLines({ ...config, ...changes }, { version: '3.5.0' }, { ...i18n, notification: 'OFF', backup: 'OK' });
  const now = read({});
  assert.equal(Object.keys(now).length, 10);
  assert.ok(Object.values(now).every(text => text && !text.includes('{{') && !text.includes('[')));
  assert.match(now.services, /B2/);
  assert.match(read({ newThreadEngine: 'global' }).services, /A1/);
  const fast = { providerId: 'first', model: 'Quick' };
  assert.match(read({ stewardThreadModels: { fast } }).services, /B2.*A.*Quick/);
  assert.doesNotMatch(read({ stewardThreadModels: { fast: { ...fast, providerId: 'removed' } } }).services, /Quick/);
  assert.equal(read({ providers: [] }).services, i18n.t('modelChoice.noneShort'));
  assert.equal(read({ workspaces: [] }).folders, i18n.t('settings.workspacePerm.empty'));
  assert.ok(read({ theme: 'system' }).appearance.includes(i18n.t('look.settings.system')));
  assert.equal(now.privacy, i18n.t('privacy.levelHelp.basic'));
  assert.equal(now.style, i18n.t('look.settings.concise'));
  const self = read({ activeProvider: 'claude-cli', agentCliType: 'claude', newThreadEngine: 'global', permissionMode: 'auto' });
  assert.equal(self.ask, i18n.t('look.settings.level', { level: i18n.t('look.rights.auto.self') }));
  const check = health => settingsLines(config, { version: '3.5.0', health }, i18n).update;
  assert.ok(check([{ id: 'data-writable', ok: true }]).includes(i18n.t('look.settings.healthy')));
  for (const health of [[], undefined, [{ id: 'data-writable', ok: false }]]) assert.ok(!check(health).includes(i18n.t('look.settings.healthy')));
  assert.ok(now.ask.includes(i18n.t('look.rights.default')) && now.ask.includes(i18n.tCount('settings.security.wait.minutes', 1)));
  assert.ok(read({ permissionTimeoutMs: 0 }).ask.includes(i18n.t('settings.security.wait.none')));
  assert.equal(read({ permissionMode: 'bypass' }).ask, i18n.t('look.settings.level', { level: i18n.t('look.rights.bypass') }));
  assert.deepEqual(read({ stewardMaxCostPerDay: 7, stewardGlobalMaxCostPerDay: 22 }), now, 'an old limit on money changes no line');
  assert.equal(read({ stewardEnabledV1: false }).steward, i18n.t('look.settings.off'));
  assert.equal(read({ privacyPolicyRecoveryRequiredV1: true }).privacy, i18n.t('privacy.indicatorPaused'));
  assert.match(now.folders, /original/);
  assert.match(now.update, /3\.5\.0/);
  assert.equal(now.backup, 'OK'); assert.equal(now.reminders, 'OFF');
});
for (const lang of ['zh-CN', 'en-US']) {
  test(lang + ' shows when Claude Code cannot forward approvals', async () => {
    await i18n.setLocale(lang);
    const ask = (permissionBridge, newThreadEngine = 'global') => settingsLines({ ...config, activeProvider: 'claude-cli',
      agentCliType: 'claude', newThreadEngine, permissionBridge }, {}, i18n).ask;
    const wait = i18n.tCount('settings.security.wait.minutes', 1);
    assert.ok(ask(true).includes(wait) && ask(false, 'last').includes(wait));
    assert.ok(!ask(false).includes(wait) && !ask(false).includes(i18n.t('look.rights.default')));
    assert.equal(ask(false), i18n.t('look.settings.forwardingOff'));
  });
  test(lang + ' identifies the language preference used by automatic detection', async () => {
    await i18n.setLocale(lang);
    assert.equal(i18n.detectLocale(['fr', 'en-GB', 'zh-CN']), 'en-US');
    assert.match(i18n.t('settings.language.auto'), /browser|浏览器/i);
  });
  test(lang + ' update search results point to their own actions', async () => {
    await i18n.setLocale(lang);
    for (const id of ['ovPrecheckBtn', 'ovApplyBtn']) {
      const action = node(id);
      assert.equal(findSettings(document, i18n.t, action.textContent)[0].target.id, id);
    }
  });
}
test('the overview keeps the original form, restores controls and follows configuration without losing focus', async () => {
  const state = { config: { ...config }, status: { version: '3.5.0' } };
  const modal = node('settingsModal'), input = node('workspaceAddInput');
  modal.classList.remove('hidden');
  const saves = [];
  catalog.mountSettingsCatalog({ t: i18n.t, onSave: (field, value) => saves.push([field.key, value]) });
  catalog.fillSettingsCatalog({ t: i18n.t, config });
  openLookSettings(modal, state, () => {});
  input.value = 'draft-not-in-index-328';
  const line = name => modal.querySelector('[data-line="' + name + '"]');
  assert.equal(document.activeElement, node('lookSettingsSearch'));
  const group = node('cfgStewardGroupPermission'), parent = group.parentNode;
  const stop = node('cfgStewardStopBtn'), stopParent = stop.parentNode;
  stop.dataset.stopped = 'true';
  line('steward').click();
  assert.equal(line('steward').lastChild.textContent, i18n.t('settings.steward.stateStopped'));
  assert.equal(stop.parentNode, node('lookSettings-steward'));
  line('ask').click(); assert.notEqual(group.parentNode, parent);
  assert.equal(stop.parentNode, stopParent);
  line('appearance').click(); assert.equal(group.parentNode, parent);
  const dark = modal.querySelector('.look-settings-choice [data-value="dark"]');
  dark.focus(); dark.click();
  assert.deepEqual(saves, [['theme', 'dark']]);
  assert.equal(dark.getAttribute('aria-pressed'), 'false');
  state.config.theme = 'dark';
  page.fire(document, 'ruyi:config-changed');
  assert.equal(dark.getAttribute('aria-pressed'), 'true');
  assert.ok(line('appearance').textContent.includes(i18n.t('settings.catalog.theme.dark')));
  assert.equal(document.activeElement, dark);
  page.fire(modal, 'settings:panels');
  assert.equal(node('workspaceAddInput'), input); assert.equal(input.value, 'draft-not-in-index-328');
  page.fire(modal, 'ruyi:modalclosed'); assert.equal(node('lookSettingsSearch'), null);
});
test('a write during a pending read is followed once, and a retry keeps the search and the draft', async () => {
  const modal = node('settingsModal'), state = { config: { ...config } };
  await i18n.setLocale('en-US');
  node('workspaceAddInput').value = 'draft-not-in-index-328';
  let wrote, reads = 0, release, follow;
  const pending = new Promise(done => { release = done; });
  openLookSettings(modal, state, () => {}, fn => { wrote = fn; return () => { wrote = null; }; }, async options => {
    if (++reads === 1) return pending;
    if (reads === 2) { follow = options; throw new Error('unavailable'); }
    state.config.locale = 'zh-CN'; state.config.workspaces = [{ path: 'C:\\nineteen' }];
    page.fire(document, 'ruyi:config-changed', { detail: { source: 'status' } });
  });
  const search = node('lookSettingsSearch'), notice = modal.querySelector('.look-settings-notice');
  page.type(search, i18n.t('look.settings.system'));
  assert.equal(modal.querySelector('.look-settings-results button').textContent, i18n.t('look.settings.appearance'));
  page.type(search, 'no-result-2727');
  assert.equal(modal.querySelector('.look-settings-count').textContent, i18n.t('look.settings.none'));
  wrote(); wrote(); page.fire(document, 'ruyi:config-changed', { detail: { source: 'save' } });
  await page.wait(280);
  assert.equal(reads, 1);
  release(); await page.wait();
  assert.equal(reads, 2); assert.equal(follow.settingsOnly, true); assert.equal(notice.hidden, false);
  const retry = notice.querySelector('button'); retry.focus(); retry.click(); await page.wait();
  assert.equal(notice.hidden, true); assert.equal(document.activeElement, search);
  assert.equal(i18n.getLocale(), 'zh-CN'); assert.equal(search.value, 'no-result-2727');
  assert.equal(node('workspaceAddInput').value, 'draft-not-in-index-328');
  assert.match(modal.querySelector('[data-line="folders"]').textContent, /nineteen/);
  wrote(); page.fire(modal, 'ruyi:modalclosed'); assert.equal(wrote, null);
  await page.wait(280); assert.equal(reads, 3);
});
test('search covers catalogue labels and folded sections in both languages and ignores drafts and the mode switch', async () => {
  for (const lang of ['zh-CN', 'en-US']) {
    await i18n.setLocale(lang);
    const { t } = i18n;
    catalog.mountSettingsCatalog({ t, lang, onSave() {} });
    const search = query => findSettings(document, t, query);
    const entries = search('');
    for (const field of [...catalog.catalogFields(), ...catalog.formFields()]) {
      if (field.key === 'uiMode' || field.type === 'allowRules' || field.type === 'tierMap') continue;
      const name = t(field.label || catalog.catalogLabelKey(field));
      const control = node(field.id || catalog.catalogFieldId(field));
      // A section with a "before" anchor travels with that anchor, including the MCP fields on the toolbox page.
      const panel = control.closest('.settings-tab');
      assert.ok(entries.some(hit => hit.name === name && 'stab-' + hit.tab === panel.id), field.key + ' / ' + name);
    }
    for (const key of ['theme', 'newLook', 'appendSystemPrompt', 'memoryRelevanceMaxV1', 'agentTaskPoolAutoCap']) {
      const name = t('settings.catalog.' + key);
      assert.ok(search(name).some(hit => hit.name === name), name);
    }
    assert.ok(search(t('settings.catalog.theme.dark')).some(hit => hit.name === t('settings.catalog.theme')));
    assert.ok(search(t('navigation.shortcuts')).some(hit => hit.tab === 'security'));
    assert.ok(search(t('settings.skills.section.templates')).some(hit => hit.tab === 'skills'));
    assert.equal(search('draft-not-in-index-328').length, 0);
    assert.ok(search(t('settings.uiMode')).every(hit => hit.target.id !== 'cfgUiMode' && hit.name !== t('settings.uiMode')));
  }
});

test('a deep link, a nested confirmation and a draft return focus through the real navigation handlers', async () => {
  const { state } = await page.load('state.js');
  const { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  const modal = node('settingsModal'), opener = node('openSettingsBtn');
  modal.classList.add('hidden'); opener.focus();
  state.config = config; state.status = { version: '3.5.0' };
  let active = false;
  const nav = createNavigationControlsDomain({ onSettingsWritten: () => { active = true; return () => { active = false; }; } });
  nav.openModal('settingsModal'); assert.ok(active);
  const esc = () => page.fire(document.activeElement, 'keydown', { key: 'Escape' });
  nav.switchSettingsTab('providers');
  assert.ok(!modal.classList.contains('look-overview'));
  node('providerPresetSelect').focus(); esc();
  assert.ok(modal.classList.contains('look-overview'));
  modal.querySelector('[data-line="services"]').click();
  const link = () => modal.querySelector('.look-settings-links button');
  link().focus(); link().click(); esc();
  assert.equal(document.activeElement, link());
  esc();
  const ask = modal.querySelector('[data-line="ask"]');
  ask.focus(); ask.click();
  const confirm = node('cfgStewardPermissionConfirm'), cancel = node('cfgStewardPermissionCancel');
  confirm.hidden = false; cancel.onclick = () => { confirm.hidden = true; }; cancel.focus(); esc();
  assert.ok(confirm.hidden); assert.equal(document.activeElement, node('cfgStewardDefaultPermission'));
  esc(); assert.equal(document.activeElement, ask); assert.equal(ask.getAttribute('aria-expanded'), 'false');
  nav.switchSettingsTab('basic');
  const field = node('workspaceAddInput'); field.value = ''; field.focus(); page.fire(field, 'focusin');
  page.type(field, 'in progress'); esc();
  assert.equal(nav.closeModal('settingsModal'), false);
  document.querySelectorAll('.modal-backdrop:not(.hidden)').at(-1).__cancel();
  assert.equal(document.activeElement, field); assert.equal(field.value, 'in progress');
  page.type(field, ''); nav.closeModal('settingsModal');
  assert.equal(document.activeElement, opener); assert.equal(active, false);
});

test('reopening Settings needs a fresh read even when the old visit has not finished', async () => {
  const { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  node('settingsModal').classList.add('hidden');
  const pending = [];
  const nav = createNavigationControlsDomain({ refreshStatus: () => new Promise(resolve => pending.push(resolve)) });
  nav.openModal('settingsModal'); nav.closeModal('settingsModal');
  nav.openModal('settingsModal');
  try { assert.equal(pending.length, 2); }
  finally { for (const finish of pending) finish(); nav.closeModal('settingsModal'); await page.wait(); }
});

test('an open panel changes look in place, keeping the field, scroll and one visit', async () => {
  const { LOOK_EVENT } = await page.load('look.js'), { state } = await page.load('state.js');
  const { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  const modal = node('settingsModal'), root = document.documentElement, body = node('settingsBody'), field = node('workspaceAddInput');
  const change = next => { if (next) root.setAttribute('data-look', 'next'); else root.removeAttribute('data-look'); page.fire(document, LOOK_EVENT); };
  let filled = 0, reading = 0, follows = 0;
  state.config = config; modal.classList.add('hidden'); root.removeAttribute('data-look');
  const nav = createNavigationControlsDomain({ fillSettings: () => filled++, refreshStatus: async () => { reading++; }, onSettingsWritten: () => { follows++; return () => { follows--; }; } });
  try {
    nav.openModal('settingsModal'); nav.switchSettingsTab('basic');
    field.focus(); page.fire(field, 'focusin'); page.type(field, 'unfinished'); body.scrollTop = 183;
    for (const next of [true, false, true]) {
      change(next); await page.wait();
      assert.equal(modal.querySelectorAll('.look-settings').length, Number(next));
      assert.equal(modal.classList.contains('look-overview'), false);
      assert.ok(node('stab-basic').classList.contains('active'));
      assert.equal(node('workspaceAddInput'), field); assert.equal(document.activeElement, field);
      assert.deepEqual([body.scrollTop, field.value, filled, reading, follows], [183, 'unfinished', 1, 1, Number(next)]);
    }
  } finally { page.type(field, ''); nav.closeModal('settingsModal'); root.setAttribute('data-look', 'next'); }
  assert.equal(follows, 0);
});

test('changing language while reading results and switching back to the original look keep focus in Settings', async () => {
  const { LOOK_EVENT } = await page.load('look.js');
  const modal = node('settingsModal'), root = document.documentElement;
  modal.classList.remove('hidden');
  let tab;
  openLookSettings(modal, { config }, name => { tab = name; });
  try {
    const search = node('lookSettingsSearch');
    page.type(search, i18n.t('look.settings.appearance'));
    modal.querySelector('.look-settings-results button').focus();
    await i18n.setLocale(i18n.getLocale() === 'en-US' ? 'zh-CN' : 'en-US');
    assert.ok(document.activeElement === search);
    page.type(search, ''); modal.querySelector('[data-line="ask"]').click();
    root.removeAttribute('data-look'); page.fire(document, LOOK_EVENT);
    assert.equal(node('lookSettingsSearch'), null);
    assert.equal(tab, 'basic'); assert.equal(document.activeElement.dataset.stab, 'basic');
    assert.ok(node('stab-security').contains(node('cfgStewardDefaultPermission')));
  } finally { root.setAttribute('data-look', 'next'); page.fire(modal, 'ruyi:modalclosed'); }
});

let providers;
async function providerSettings() {
  if (!providers) {
    const { createProviderSettingsDomain } = await page.load('provider-settings.js');
    providers = createProviderSettingsDomain({ buildEmptyState: () => document.createElement('div') });
  }
  return providers;
}

test('saving the language switches only on success, including the detected browser language', async () => {
  const { state } = await page.load('state.js');
  await i18n.setLocale('zh-CN');
  state.config = { ...config, providers: [], workspaces: [] };
  state.status = { config: state.config, health: [] };
  let accept = false;
  page.api = (url, { body }) => {
    if (url !== '/api/config') return { ok: true };
    if (!accept) throw new Error('unavailable');
    return { ok: true, config: { ...state.config, ...body } };
  };
  const domain = await providerSettings();
  domain.fillSettings();
  const field = node('cfgLocale');
  page.choose(field, 'en-US'); await page.wait(20);
  assert.deepEqual([field.value, i18n.getLocale()], ['zh-CN', 'zh-CN']);
  accept = true;
  page.choose(field, 'en-US'); await page.wait(20);
  assert.deepEqual([field.value, i18n.getLocale()], ['en-US', 'en-US']);
  page.choose(field, 'auto'); await page.wait(20);
  assert.equal(state.config.locale, i18n.detectLocale());
  assert.equal(field.value, i18n.getLocale());
});

test('a language change keeps the active catalogue control and translates its label and choices', async () => {
  await i18n.setLocale('en-US');
  (await providerSettings()).fillSettings();
  const field = node('setcat_appendSystemPrompt');
  field.focus(); page.type(field, 'unfinished instructions');
  await i18n.setLocale('zh-CN');
  assert.equal(node(field.id) === field && document.activeElement === field, true);
  assert.equal(field.value, 'unfinished instructions');
  assert.equal(field.closest('.setcat-row').querySelector('label').textContent, i18n.t('settings.catalog.appendSystemPrompt'));
  assert.equal([...node('setcat_theme').options].find(option => option.value === 'dark').textContent, i18n.t('settings.catalog.theme.dark'));
  field.blur();
});

test('the global default explains the CLI exception only when relevant, and speech only describes a selected model', async () => {
  const { state } = await page.load('state.js');
  const domain = await providerSettings(), root = document.documentElement;
  const before = state.config, attribute = root.getAttribute('data-claude-code');
  try {
    state.config = { ...config, newThreadEngine: 'global', providers: [{ id: 'first', label: 'A', models: [{ id: 'speech', caps: ['asr'] }] }] };
    root.setAttribute('data-claude-code', 'off');
    domain.fillSettings();
    const hint = node('mainEngineHint');
    assert.equal(hint.hidden, true);
    assert.equal(hint.textContent, '');
    const speechHint = () => document.querySelector('.asr-select').nextElementSibling;
    assert.equal(speechHint().hidden, true);
    root.removeAttribute('data-claude-code');
    Object.assign(state.config, { asrProviderId: 'first', asrModel: 'speech' });
    domain.fillSettings();
    assert.equal(hint.hidden, false);
    assert.equal(hint.textContent, i18n.t('settings.mainEngine.hintGlobal'));
    assert.equal(speechHint().hidden, false);
    assert.equal(speechHint().textContent, i18n.t('settings.asr.hintSet'));
    root.setAttribute('data-claude-code', 'off');
    state.config.newThreadEngine = 'last';
    domain.fillSettings();
    assert.equal(hint.hidden, false);
    assert.equal(hint.textContent, i18n.t('settings.mainEngine.hintLast'));
  } finally {
    if (attribute === null) root.removeAttribute('data-claude-code'); else root.setAttribute('data-claude-code', attribute);
    state.config = before;
    domain.fillSettings();
  }
});

test('search finds static choices, no price field, and export format without indexing the model list', async () => {
  const { state } = await page.load('state.js');
  state.config = { ...config, providers: [{ id: 'first', label: 'private-name', model: 'private-model', models: [{ id: 'private-model' }] }] };
  const domain = await providerSettings();
  domain.fillSettings();
  const search = key => findSettings(document, i18n.t, i18n.t(key));
  for (const own of ['private-model', 'private-name']) assert.deepEqual(findSettings(document, i18n.t, own).map(hit => hit.name), [], own);   // the line of a service carries the name the person gave it
  for (const word of ['单价', '价格', '预算金额', '币种']) assert.deepEqual(findSettings(document, i18n.t, word).map(hit => hit.name), [], word);
  assert.ok(search('settings.storage.exportFormat').some(hit => hit.target.id === 'settingsExportFormat'));
  const style = document.querySelector('.prov-style select');
  assert.ok(findSettings(document, i18n.t, style.options[0].textContent).some(hit => hit.target === style));
  const modal = node('settingsModal');
  modal.classList.remove('hidden'); openLookSettings(modal, state, () => {});
  try {
    page.type(node('lookSettingsSearch'), i18n.t('provider.apiStyle'));
    const result = modal.querySelector('.look-settings-results button');
    result.focus(); domain.renderProviders(); result.click();
    assert.ok(document.activeElement.closest('.prov-style'));
  } finally { page.fire(modal, 'ruyi:modalclosed'); }
});

test('a permission confirmation cannot survive leaving the page or choosing a different level', async () => {
  const { state } = await page.load('state.js');
  state.config = { ...config };
  const { createStewardSettingsDomain } = await page.load('steward-settings.js');
  const steward = createStewardSettingsDomain({ state, t: i18n.t, saveConfigPartial: async () => true });
  steward.bindStewardSettings(); steward.fillStewardSettings();
  const modal = node('settingsModal'), level = node('cfgStewardDefaultPermission'), question = node('cfgStewardPermissionConfirm');
  modal.classList.remove('hidden'); openLookSettings(modal, state, () => {});
  try {
    modal.querySelector('[data-line="ask"]').click();
    page.choose(level, 'bypass'); assert.equal(question.hidden, false);
    page.choose(level, 'default'); assert.equal(question.hidden, true);
    page.choose(level, 'bypass'); page.fire(modal, 'settings:panels');
    assert.equal(question.hidden, true);
    page.choose(level, 'bypass'); modal.querySelector('.look-settings-back').click();
    assert.equal(question.hidden, true);
    modal.querySelector('[data-line="ask"]').click();
    page.choose(level, 'bypass'); modal.classList.add('hidden');
  } finally { page.fire(modal, 'ruyi:modalclosed'); }
  assert.equal(question.hidden, true);
});

test('a settings update skips model discovery and a late or incomplete status cannot undo it', async () => {
  const { state } = await page.load('state.js');
  const domain = await providerSettings();
  const original = page.api, status = amount => ({ config: { ...config, providers: [], stewardMaxTurnsPerHour: amount }, health: [] });
  let release, probes = 0;
  try {
    page.api = url => {
      if (url.startsWith('/api/models')) probes++;
      if (url !== '/api/status') return { ok: true };
      return release ? status(26) : new Promise(resolve => { release = resolve; });
    };
    const old = domain.refreshStatus();
    await page.wait();
    await domain.refreshStatus({ settingsOnly: true });
    assert.equal(state.config.stewardMaxTurnsPerHour, 26);
    assert.equal(probes, 0);
    release(status(5)); await old;
    assert.equal(state.config.stewardMaxTurnsPerHour, 26);
    page.api = url => url === '/api/config' ? new Promise(resolve => { release = resolve; }) : url === '/api/status' ? status(37) : { ok: true };
    const save = domain.saveConfigPartial({ theme: 'dark' });
    await page.wait();
    const update = domain.refreshStatus({ settingsOnly: true });
    await page.wait();
    release(status(26)); await Promise.all([save, update]);
    assert.equal(state.config.stewardMaxTurnsPerHour, 37, 'a later change elsewhere survives a delayed local save reply');
    page.api = () => ({ ok: true });
    await assert.rejects(domain.refreshStatus());
    assert.equal(state.config.stewardMaxTurnsPerHour, 37);
  } finally { page.api = original; }
});

test('notification summaries follow permission, equal quiet times and clearing preferences in another window', async () => {
  const { bindNotifySettings, NOTIFY_POLICY_STORAGE_KEY: key } = await page.load('notify-policy.js');
  const notificationApi = { permission: 'default' };
  localStorage.setItem(key, JSON.stringify({ enabled: true, quietStart: '09:00', quietEnd: '09:00' }));
  bindNotifySettings({ notificationApi, t: i18n.t });
  const status = node('notifyStatus');
  assert.equal(status.dataset.summary, i18n.t('look.settings.notifyPermission'));
  notificationApi.permission = 'granted'; page.fire(window, 'storage', { key });
  assert.equal(status.textContent, i18n.t('look.settings.notify'));
  assert.equal(status.dataset.summary, status.textContent);
  localStorage.removeItem(key); page.fire(window, 'storage', { key: null });
  assert.equal(status.dataset.summary, i18n.t('notify.off'));
  assert.equal(node('cfgNotifyEnabled').checked, false);
});

test('Escape steps back the same from the body, the dialog itself or inside it, and yields to a dialog above', async () => {
  const modal = node('settingsModal'), above = node('helpModal');
  const confirm = node('cfgStewardPermissionConfirm'), cancel = node('cfgStewardPermissionCancel');
  const prevCancel = cancel.onclick, reachedWindow = [];
  const spy = event => { if (event.key === 'Escape') reachedWindow.push(event.defaultPrevented); };
  const esc = target => {
    const event = new page.Event('keydown', { key: 'Escape', bubbles: true });
    target.dispatchEvent(event);
    return event;
  };
  modal.classList.remove('hidden'); above.classList.add('hidden');
  window.addEventListener('keydown', spy);
  openLookSettings(modal, { config: { ...config } }, () => {});
  try {
    const ask = modal.querySelector('[data-line="ask"]'), search = node('lookSettingsSearch');
    ask.click();
    document.activeElement = document.body;
    assert.equal(esc(document.body).defaultPrevented, true);
    assert.equal(ask.getAttribute('aria-expanded'), 'false');
    assert.equal(document.activeElement, ask);

    ask.click();
    confirm.hidden = false; cancel.onclick = () => { confirm.hidden = true; };
    document.activeElement = document.body;
    assert.equal(esc(document.body).defaultPrevented, true);
    assert.equal(confirm.hidden, true);
    assert.equal(document.activeElement, node('cfgStewardDefaultPermission'));

    page.type(search, i18n.t('look.settings.appearance'));
    document.activeElement = modal;
    assert.equal(esc(modal).defaultPrevented, true);
    assert.equal(search.value, '');

    page.type(search, i18n.t('look.settings.appearance'));
    document.activeElement = document.body;
    assert.equal(esc(document.body).defaultPrevented, true);
    assert.equal(search.value, '');

    page.fire(modal, 'settings:panels');
    assert.equal(modal.classList.contains('look-overview'), false);
    document.activeElement = document.body;
    assert.equal(esc(document.body).defaultPrevented, true);
    assert.equal(modal.classList.contains('look-overview'), true);
    assert.deepEqual(reachedWindow, []);

    assert.equal(esc(document.body).defaultPrevented, false);
    assert.deepEqual(reachedWindow, [false]);

    ask.click();
    above.classList.remove('hidden');
    document.activeElement = document.body;
    assert.equal(esc(document.body).defaultPrevented, false);
    assert.equal(ask.getAttribute('aria-expanded'), 'true');
    assert.equal(esc(above).defaultPrevented, false);
    assert.equal(ask.getAttribute('aria-expanded'), 'true');
    above.classList.add('hidden');

    const own = page.add('button', '', '', node('lookSettings-ask'));
    own.addEventListener('keydown', event => { if (event.key === 'Escape') event.preventDefault(); });
    own.focus();
    assert.equal(esc(own).defaultPrevented, true);
    assert.equal(ask.getAttribute('aria-expanded'), 'true');
    own.remove();
  } finally {
    window.removeEventListener('keydown', spy);
    above.classList.add('hidden');
    confirm.hidden = true;
    cancel.onclick = prevCancel;
    page.fire(modal, 'ruyi:modalclosed');
    modal.classList.add('hidden');
    document.activeElement = document.body;
  }
});

test('failing Save in the unsaved-changes prompt leaves the overview and shows the providers tab', async () => {
  const { createSettingsUnsaved } = await page.load('settings-unsaved.js');
  const modal = node('settingsModal'), list = node('providersList'), bar = node('providersSaveBar');
  const saveBtn = node('saveConfigBtn'), status = node('settingsStatus');
  const prevDirty = bar.dataset.dirty, prevSave = saveBtn.onclick, prevDisabled = saveBtn.disabled, prevStatus = status.textContent;
  const switched = [], activeBefore = [...modal.querySelectorAll('.settings-tab.active')];
  const holds = createSettingsUnsaved({ showTab: name => {
    switched.push(name);
    modal.classList.remove('look-overview');
    for (const tab of modal.querySelectorAll('.settings-tab')) tab.classList.toggle('active', tab.id === 'stab-' + name);
  } });
  const first = page.add('input', '', '', list), second = page.add('input', '', '', list);
  const saveFromPrompt = async () => {
    let closed = false;
    assert.equal(holds(() => { closed = true; }), true);
    await page.wait(10);
    page.button(i18n.t('settings.unsaved.save'), document.querySelectorAll('.modal-backdrop:not(.hidden)').at(-1)).click();
    await page.wait(20);
    return closed;
  };
  modal.classList.remove('hidden');
  saveBtn.disabled = false;
  try {
    first.focus(); page.fire(first, 'focusin'); page.type(first, 'https://invalid.example');
    bar.dataset.dirty = 'true';
    modal.classList.add('look-overview');
    for (const tab of modal.querySelectorAll('.settings-tab')) tab.classList.toggle('active', tab.id === 'stab-basic');
    saveBtn.onclick = async () => { status.textContent = 're-enter key'; return false; };
    assert.equal(await saveFromPrompt(), false);
    assert.equal(modal.classList.contains('look-overview'), false);
    assert.deepEqual(switched, ['providers']);
    assert.equal(node('stab-providers').classList.contains('active'), true);
    assert.equal(status.textContent, 're-enter key');
    assert.equal(document.activeElement, first);

    switched.length = 0;
    saveBtn.onclick = async () => { second.focus(); return false; };
    assert.equal(await saveFromPrompt(), false);
    assert.deepEqual(switched, []);
    assert.equal(document.activeElement, second);

    first.remove(); second.remove();
    modal.classList.add('look-overview');
    for (const tab of modal.querySelectorAll('.settings-tab')) tab.classList.toggle('active', tab.id === 'stab-basic');
    saveBtn.onclick = async () => { status.textContent = 're-enter key'; return false; };
    assert.equal(await saveFromPrompt(), false);
    assert.equal(modal.classList.contains('look-overview'), false);
    assert.deepEqual(switched, ['providers']);
    assert.equal(document.activeElement, list);
  } finally {
    first.remove(); second.remove();
    for (const dynamic of document.querySelectorAll('.modal-backdrop.dynamic')) dynamic.remove();
    if (prevDirty === undefined) delete bar.dataset.dirty; else bar.dataset.dirty = prevDirty;
    saveBtn.onclick = prevSave; saveBtn.disabled = prevDisabled; status.textContent = prevStatus;
    modal.classList.remove('look-overview'); modal.classList.add('hidden');
    for (const tab of modal.querySelectorAll('.settings-tab')) tab.classList.toggle('active', activeBefore.includes(tab));
    document.activeElement = document.body;
  }
});

test('the new look offers only 简体中文 and English and shows the active language for auto', async () => {
  const modal = node('settingsModal'), savedLocale = i18n.getLocale();
  modal.classList.remove('hidden');
  try {
    for (const lang of ['zh-CN', 'en-US']) {
      await i18n.setLocale(lang);
      const line = settingsLines({ ...config, locale: 'auto' }, { version: '3.5.0' }, { ...i18n, notification: 'OFF', backup: 'OK' }).appearance;
      assert.ok(line.includes(i18n.t(lang === 'zh-CN' ? 'settings.language.zhCN' : 'settings.language.enUS')));
      assert.ok(!line.includes(i18n.t('settings.language.auto')));
      openLookSettings(modal, { config: { ...config, locale: 'auto' } }, () => {});
      modal.querySelector('[data-line="appearance"]').click();
      const picks = [...modal.querySelectorAll('.look-settings-choice .look-seg')[1].children];
      assert.deepEqual(picks.map(btn => btn.dataset.value), ['zh-CN', 'en-US']);
      assert.equal(picks.find(btn => btn.dataset.value === lang).getAttribute('aria-pressed'), 'true');
      assert.equal(picks.find(btn => btn.dataset.value !== lang).getAttribute('aria-pressed'), 'false');
      assert.deepEqual([...node('cfgLocale').options].map(option => option.value), ['auto', 'zh-CN', 'en-US']);
      page.fire(modal, 'ruyi:modalclosed');
    }
  } finally {
    page.fire(modal, 'ruyi:modalclosed');
    modal.classList.add('hidden');
    await i18n.setLocale(savedLocale);
  }
});

test('a failed outputStyle save restores #cfgOutputStyle so retrying works', async () => {
  const { state } = await page.load('state.js');
  const modal = node('settingsModal'), original = page.api;
  state.config = { ...config, outputStyle: 'detailed', providers: [], workspaces: [] };
  state.status = { config: state.config, health: [] };
  (await providerSettings()).fillSettings();
  modal.classList.remove('hidden');
  openLookSettings(modal, state, () => {});
  try {
    page.api = url => {
      if (url === '/api/config') throw new Error('unavailable');
      return { ok: true };
    };
    modal.querySelector('[data-line="style"]').click();
    const concise = modal.querySelector('.look-settings-choice [data-value="concise"]');
    const detailed = modal.querySelector('.look-settings-choice [data-value="detailed"]');
    concise.click(); await page.wait(20);
    assert.equal(node('cfgOutputStyle').value, 'detailed');
    assert.deepEqual([detailed.getAttribute('aria-pressed'), concise.getAttribute('aria-pressed')], ['true', 'false']);
    page.api = (url, { body }) => (url === '/api/config' ? { ok: true, config: { ...state.config, ...body } } : { ok: true });
    page.choose(node('cfgOutputStyle'), 'concise'); await page.wait(20);
    assert.deepEqual([state.config.outputStyle, node('cfgOutputStyle').value], ['concise', 'concise']);
  } finally {
    page.api = original;
    page.fire(modal, 'ruyi:modalclosed');
    modal.classList.add('hidden');
  }
});

test('a search typed before late-mounted backup fields unhide refreshes when loading finishes', () => {
  const modal = node('settingsModal'), host = node('dataBackupSettings');
  const confirm = node('cfgStewardPermissionConfirm'), cancel = node('cfgStewardPermissionCancel');
  const createdRestore = !node('dataBackupRestore');
  const restore = node('dataBackupRestore') || page.add('div', 'dataBackupRestore', '', host);
  const createdHeading = !restore.querySelector('h5');
  const heading = restore.querySelector('h5') || page.add('h5', '', '', restore);
  const prevHidden = restore.hidden, prevText = heading.textContent, prevSummary = host.dataset.summary;
  const prevCancel = cancel.onclick, OriginalObserver = globalThis.MutationObserver;
  const observed = [], label = 'late-backup-field-9091';
  globalThis.MutationObserver = class {
    constructor(run) { this.run = run; }
    observe(target) { observed.push({ target, run: this.run }); }
    disconnect() {}
  };
  heading.textContent = label;
  modal.classList.remove('hidden');
  openLookSettings(modal, { config: { ...config } }, () => {});
  globalThis.MutationObserver = OriginalObserver;
  try {
    const search = node('lookSettingsSearch'), count = modal.querySelector('.look-settings-count');
    restore.hidden = true;
    page.type(search, label);
    assert.equal(count.textContent, i18n.t('look.settings.none'));

    restore.hidden = false;
    host.dataset.summary = 'look.settings.backup';
    const watcher = observed.find(item => item.target === host);
    assert.ok(watcher);
    watcher.run([]);
    assert.ok(modal.querySelector('.look-settings-results button')?.textContent.startsWith(label));
    assert.notEqual(count.textContent, i18n.t('look.settings.none'));

    page.type(search, i18n.t('look.settings.appearance'));
    const first = modal.querySelector('.look-settings-results button');
    first.focus();
    watcher.run([]);
    assert.equal(document.activeElement.textContent, first.textContent);
    assert.ok(modal.querySelector('.look-settings-results').contains(document.activeElement));

    restore.hidden = true;
    page.type(search, label);
    assert.equal(count.textContent, i18n.t('look.settings.none'));
    restore.hidden = false;
    page.fire(document, 'ruyi:config-changed', { detail: { source: 'status' } });
    assert.ok(modal.querySelector('.look-settings-results button')?.textContent.startsWith(label));

    page.fire(modal, 'settings:panels');
    confirm.hidden = false; cancel.onclick = () => { confirm.hidden = true; };
    watcher.run([]);
    page.fire(document, 'ruyi:config-changed', { detail: { source: 'status' } });
    assert.equal(confirm.hidden, false);
  } finally {
    globalThis.MutationObserver = OriginalObserver;
    if (createdRestore) restore.remove();
    else {
      restore.hidden = prevHidden;
      if (createdHeading) heading.remove(); else heading.textContent = prevText;
    }
    if (prevSummary === undefined) delete host.dataset.summary; else host.dataset.summary = prevSummary;
    confirm.hidden = true; cancel.onclick = prevCancel;
    page.fire(modal, 'ruyi:modalclosed');
    modal.classList.add('hidden');
    document.activeElement = document.body;
  }
});

test('the line of the services tells two of the same name apart', () => {
  const at = id => ({ id, label: 'Relay', baseUrl: `https://${id}.example/v1`, type: 'openai-compat', model: 'm', models: [{ id: 'm' }] });
  const { services } = settingsLines({ ...config, newThreadEngine: 'global', activeProvider: 'two', providers: [at('one'), at('two')] }, { version: '3.5.0' }, { ...i18n, notification: 'OFF', backup: 'OK' });
  assert.ok(services.includes('Relay (two.example)') && !services.includes('one.example'), services);
});
