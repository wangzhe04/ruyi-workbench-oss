'use strict';
import { el } from './util.js';

// What a component adds to a conversation by its registration (server: 03d ComponentWords, sent with /api/status): the words
// that call it, its short rules for the model, and the tools it asks to be let through as reading tools. The rules enter the
// context of a model, so the user can read them here. Only the user agrees to a tool; the server decides which can be asked.
const quoted = words => (words || []).join(' · ');

// view: {t, locale, agreed: string[] the user let through before, save(agreed: string[]) → Promise<boolean>}. Nodes for the row of the component, none when it says nothing.
export function componentWordsParts(component, { t, locale, agreed: before, save }) {
  const words = component?.words, parts = [];
  if (!words) return parts;
  if (words.faults?.length) parts.push(el('p', 'field-help toolbox-error', t('settings.toolbox.words.faults', { fields: words.faults.join(', ') })));
  const { triggers, rules, readOnly = [] } = words;
  if (!triggers && !rules && !readOnly.length) return parts;
  const more = el('details', 'error-card-detail'), note = text => more.appendChild(el('p', 'field-help muted', text));
  more.appendChild(el('summary', '', t('settings.toolbox.words.title')));
  if (triggers) {
    const pairs = (triggers.pairs || []).map(pair => pair.first.join('/') + ' … ' + pair.then.join('/'));
    note(t('settings.toolbox.words.triggers', { words: quoted([...new Set([...(triggers.words || []), ...pairs, ...(triggers.first?.words || [])])]) }));
  }
  if (rules) {
    const [mine, other] = locale === 'en-US' ? ['en', 'zh'] : ['zh', 'en'];
    note(t('settings.toolbox.words.rules'));
    for (const rule of rules) more.appendChild(el('div', 'error-card-raw', rule[mine] || rule[other]));
  }
  const granted = readOnly.filter(row => row.state === 'granted').map(row => row.tool), agreed = new Set(before || []);
  const fixed = granted.filter(tool => !agreed.has(tool)), refused = readOnly.filter(row => row.state === 'refused').map(row => row.tool);
  if (fixed.length) note(t('settings.toolbox.words.readGranted', { tools: quoted(fixed) }));
  if (refused.length) note(t('settings.toolbox.words.readRefused', { tools: quoted(refused) }));
  const open = readOnly.filter(row => row.state === 'asks' || agreed.has(row.tool));
  if (open.length) {
    note(t('settings.toolbox.words.readAsks'));
    for (const { tool } of open) {
      const row = el('label', 'check'), box = el('input');
      box.type = 'checkbox'; box.checked = agreed.has(tool);
      box.onchange = async () => {
        const next = new Set(agreed);
        if (box.checked) next.add(tool); else next.delete(tool);
        box.disabled = true;
        const saved = await save([...next]);
        box.disabled = false;
        if (saved) { if (box.checked) agreed.add(tool); else agreed.delete(tool); } else box.checked = !box.checked;
      };
      row.append(box, document.createTextNode(' ' + tool));
      more.appendChild(row);
    }
  }
  parts.push(more);
  return parts;
}
