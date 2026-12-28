'use strict';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage(), { document } = page;
const node = id => document.getElementById(id);
const config = { newLook: true, providers: [{ id: 'first', label: 'A', model: 'A1' }, { id: 'other', label: 'B' }],
  activeProvider: 'first', newThreadEngine: 'last', lastUsedEngineRoute: { engine: 'openai', providerId: 'other', model: 'B2' },
  stewardEnabledV1: true, stewardMaxCostPerDay: 7, permissionMode: 'default', permissionTimeoutMs: 60000, outputStyle: 'concise',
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
  assert.equal(Object.keys(now).length, 11);
  assert.ok(Object.values(now).every(text => text && !text.includes('{{') && !text.includes('[')));
  assert.match(now.services, /B2/);
  assert.match(read({ newThreadEngine: 'global' }).services, /A1/);
  assert.ok(now.ask.includes(i18n.t('look.rights.default')) && now.ask.includes(i18n.tCount('settings.security.wait.minutes', 1)));
  assert.ok(read({ permissionTimeoutMs: 0 }).ask.includes(i18n.t('settings.security.wait.none')));
  assert.match(now.cost, /7/);
  assert.equal(read({ stewardMaxCostPerDay: 0 }).cost, i18n.t('look.settings.noCap'));
  assert.equal(read({ stewardEnabledV1: false }).steward, i18n.t('look.settings.off'));
  assert.equal(read({ privacyPolicyRecoveryRequiredV1: true }).privacy, i18n.t('privacy.indicatorPaused'));
  assert.match(now.folders, /original/);
  assert.match(now.update, /3\.5\.0/);
  assert.equal(now.backup, 'OK'); assert.equal(now.reminders, 'OFF');
});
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
  line('ask').click(); assert.notEqual(group.parentNode, parent);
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
