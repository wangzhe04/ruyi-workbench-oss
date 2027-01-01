'use strict';

import { claudeCodeHidden } from './claude-code-use.js';
import { hasTranslation } from './i18n.js';
import { SETTINGS_SKILLS_SECTIONS } from './settings-skills.js';

// Read names from the mounted forms, even in closed groups. Never index input values, paths,
// rule text, activity, or the names of user-created items. Some tabs load only on entry.
// What a person calls a thing is often not what it is called here: 「夜间模式」 is the theme. Such other names stand in the texts under settings.words.<id>, the id being that of the field,
// of its heading, its key in the catalogue, or its tab (`tab.security`). They are searched and never shown.
const headings = 'h4, h5, legend, summary, .settings-minor-head';
const labels = 'label, button[data-i18n]:not([data-i18n^="common."]), .model-assign-name, select[data-i18n-attr*="aria-label:"]';
const clean = text => String(text || '').replace(/\s+/g, ' ').trim();
const words = text => clean(text).toLowerCase().split(' ');
const caption = node => clean([...node.childNodes].map(child => {
  if (child.nodeType === 3) return child.textContent;
  if (child.classList?.contains('privacy-level-copy')) return child.querySelector('strong')?.textContent;
  if (node.classList.contains('agent-role-field') && child.tagName === 'SPAN') return child.textContent;
  if (child.matches?.('span[data-i18n], .prov-cap-caption, strong[data-i18n], h4')) return child.textContent;
  return '';
}).join(' '));

export function otherNames(t, ...ids) {
  return ids.filter(id => id && hasTranslation('settings.words.' + id)).map(id => t('settings.words.' + id)).join(' ');
}
// 0: the name itself says it; 1: one of its other names does; 2: it stands in the text beside it.
export function rankOf(query, name, others = '', beside = '') {
  const terms = words(query), says = text => terms.every(term => text.toLowerCase().includes(term));
  return says(name) ? 0 : says(name + ' ' + others) ? 1 : says([name, others, beside].join(' ')) ? 2 : -1;
}

// Everything there is to find, in the order of the pages; a name may come twice on one page, for two fields.
export function settingsIndex(doc, t) {
  const all = [];
  for (const button of doc.querySelectorAll('#settingsTabs button[data-stab]')) {
    const tab = button.dataset.stab, title = clean(button.textContent), panel = doc.getElementById('stab-' + tab);
    if (!panel || (claudeCodeHidden() && button.hasAttribute('data-claude-only'))) continue;
    const named = (ids, name, target, ...also) => {
      if (name) all.push({ tab, title, name, target, others: otherNames(t, ...ids), beside: also.join(' ') });
    }, record = (name, target, ...also) => named([], name, target, ...also);
    named(['tab.' + tab], title, panel, panel.querySelector(':scope > .prov-hint[data-i18n]')?.textContent);
    if (tab === 'agents') record(title, panel, ...['role.id', 'role.displayName', 'role.description', 'role.instructions',
      'role.toolTier', 'role.permissions', 'role.color', 'role.isolation', 'role.openaiModel', 'role.openaiIter', 'role.openaiTools', 'role.mcpServiceId'].map(key => t(key)));
    if (tab === 'providers' && !panel.querySelector('.prov-card')) record(t('settings.providers.add'), 'providerPresetSelect', t('provider.apiKey'), t('provider.apiStyle'), t('provider.capabilities'));
    if (tab === 'skills') for (const section of SETTINGS_SKILLS_SECTIONS) record(t(section.titleKey), section.id, t(section.hintKey));
    if (tab === 'security') record(t('settings.catalog.desktopStopKey'), 'setcat_desktopStopKey', t('navigation.shortcuts'));
    for (const node of panel.querySelectorAll(headings + ', ' + labels)) {
      const schedule = node.closest('#cfgStewardScheduleForm');
      if ((!schedule && node.closest('[hidden]')) || node.closest('.settings-jumplist, [style*="display: none"], .steward-schedule-row, #cfgStewardDecisions, #cfgStewardMemoryPanel, .data-backup-list, .privacy-rule-list, .agent-role-edit-head')
          || (claudeCodeHidden() && node.closest('[data-claude-only], [data-agent-cli-only="claude"]'))) continue;
      const owner = node.htmlFor || node.getAttribute('for');
      const field = node.matches('select, button') ? node : node.control || (owner && doc.getElementById(owner)) || node.querySelector('input, textarea, select')
        || node.closest('.field-block')?.querySelector('input, textarea, select');
      if (field?.id === 'cfgUiMode') continue;
      const row = node.closest('.setcat-row, .field-block, .field-row, .prov-cap-field');
      const name = caption(node) || field?.getAttribute('aria-label');
      const choices = field?.matches('select') && (field.id === 'cfgStewardDefaultPermission' || field.matches('.prov-style-select, .prov-effort-select')
        || field.closest('.prov-anthropic-opts'));
      const options = field?.matches('select') ? [...field.options].filter(option => choices || option.dataset.i18n).map(option => option.textContent).join(' ') : '';
      const hint = row?.querySelector('.setcat-hint, .field-help[data-i18n]')?.textContent;
      const target = schedule && node.closest('[hidden]') ? doc.getElementById('cfgStewardGroupSchedule')
        : field?.closest('.hidden') && tab === 'network' ? doc.getElementById('cfgSearchType') : field;
      named([field?.id, row?.dataset.key, node.id], name, target || node, field?.id, row?.dataset.key, hint, options, node.querySelector('.privacy-level-copy span')?.textContent);
    }
  }
  return all;
}

export function findSettings(doc, t, query) {
  const found = new Map();
  for (const { tab, title, name, target, others, beside } of settingsIndex(doc, t)) {
    const rank = rankOf(query, name, others, beside), key = tab + '/' + name;
    if (rank >= 0 && !found.has(key)) found.set(key, { tab, title, name, target, rank });
  }
  return [...found.values()].sort((a, b) => a.rank - b.rank);
}
