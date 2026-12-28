'use strict';

import { claudeCodeHidden } from './claude-code-use.js';
import { SETTINGS_SKILLS_SECTIONS } from './settings-skills.js';

// Read names from the mounted forms, even in closed groups. Never index input values, paths,
// rule text, activity, or the names of user-created items. Some tabs load only on entry.
const headings = 'h4, h5, legend, summary, .settings-minor-head';
const labels = 'label, button[data-i18n], .model-assign-name, select[data-i18n-attr*="aria-label:"]';
const clean = text => String(text || '').replace(/\s+/g, ' ').trim();
const words = text => clean(text).toLowerCase().split(' ');
const caption = node => clean([...node.childNodes].map(child => {
  if (child.nodeType === 3) return child.textContent;
  if (child.classList?.contains('privacy-level-copy')) return child.querySelector('strong')?.textContent;
  if (node.classList.contains('agent-role-field') && child.tagName === 'SPAN') return child.textContent;
  if (child.matches?.('span[data-i18n], .prov-cap-caption, .prov-pricing-cap, strong[data-i18n], h4')) return child.textContent;
  return '';
}).join(' '));

export function findSettings(doc, t, query) {
  const terms = words(query), found = new Map();
  for (const button of doc.querySelectorAll('#settingsTabs button[data-stab]')) {
    const tab = button.dataset.stab, title = clean(button.textContent), panel = doc.getElementById('stab-' + tab);
    if (!panel || (claudeCodeHidden() && button.hasAttribute('data-claude-only'))) continue;
    const record = (name, target, ...also) => {
      if (!name) return;
      const haystack = [name, ...also].join(' ').toLowerCase();
      if (!terms.every(term => haystack.includes(term))) return;
      const key = tab + '/' + name;
      if (!found.has(key)) found.set(key, { tab, title, name, target });
    };
    record(title, panel, panel.querySelector(':scope > .prov-hint[data-i18n]')?.textContent);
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
        || field.closest('.prov-anthropic-opts, .prov-pricing-cell'));
      const options = field?.matches('select') ? [...field.options].filter(option => choices || option.dataset.i18n).map(option => option.textContent).join(' ') : '';
      const hint = row?.querySelector('.setcat-hint, .field-help[data-i18n]')?.textContent;
      const target = schedule && node.closest('[hidden]') ? doc.getElementById('cfgStewardGroupSchedule')
        : field?.closest('.hidden') && tab === 'network' ? doc.getElementById('cfgSearchType') : field;
      record(name, target || node, field?.id, row?.dataset.key, hint, options, node.querySelector('.privacy-level-copy span')?.textContent);
    }
  }
  return [...found.values()].sort((a, b) => Number(!a.name.toLowerCase().includes(terms[0])) - Number(!b.name.toLowerCase().includes(terms[0])));
}
