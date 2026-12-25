'use strict';
import { el } from './util.js';

// What a component adds to a conversation by its registration (server: 03d ComponentWords, sent with /api/status): the words
// that call it, its short rules for the model, and the tools it asks to be let through as reading tools. The rules enter the
// context of a model, so the user can read them here. Only the user agrees to a tool; the server decides which can be asked.
const quoted = words => (words || []).join(' · ');

// view: {t, locale, agreed: string[] the user let through before, save(tool, on) → Promise<boolean>}. Nodes for the row of the component, none when it says nothing.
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
      box.type = 'checkbox'; box.dataset.focusKey = tool; box.checked = agreed.has(tool);
      box.onchange = async () => {
        // Not switched off while it saves: that would take the keyboard focus. Only this one change is given on, so quick ticks do not undo each other.
        const on = box.checked, saved = await save(tool, on);
        if (saved) { if (on) agreed.add(tool); else agreed.delete(tool); } else if (box.checked === on) box.checked = agreed.has(tool);
      };
      row.append(box, document.createTextNode(' ' + tool));
      more.appendChild(row);
    }
  }
  parts.push(more);
  return parts;
}

// The list of components is drawn again after every change. Call this before: the function it returns opens what was open and gives the focus back.
export function keepComponentsPlace(block) {
  const owner = node => node.closest('.toolbox-row')?.dataset.id || '', key = node => JSON.stringify([owner(node), node.tagName, node.dataset.focusKey || node.getAttribute('aria-label') || node.textContent]);
  const opened = () => [...block.querySelectorAll('details')], mark = node => key(node.querySelector('summary'));
  const open = new Set(opened().filter(node => node.open).map(mark)), active = block.ownerDocument.activeElement, focused = active && block.contains(active) ? key(active) : '';
  return () => {
    for (const node of opened()) if (open.has(mark(node))) node.open = true;
    if (focused) [...block.querySelectorAll('input,button,summary')].find(node => key(node) === focused)?.focus({ preventScroll: true });
  };
}

export const withName = (names, name, on) => [...(names || []).filter(one => one !== name), ...(on ? [name] : [])];
// Saves config.toolbox. `change` makes the change out of the settings at hand. One after the other: each is worked out on what the
// one before saved, or else a second quick click would bring back the right that the first one took away.
export function toolboxSaver({ state, saveConfigPartial, refreshStatus }) {
  let last = Promise.resolve();
  const list = value => (Array.isArray(value) ? value.slice() : []);
  const save = async change => {
    const current = state.config?.toolbox || {};
    const next = { autoDiscover: current.autoDiscover !== false, disabled: list(current.disabled), seen: list(current.seen), ...(current.readOnly ? { readOnly: current.readOnly } : {}), ...change(current) };
    if (!await saveConfigPartial({ toolbox: next })) return false;
    // The server starts and stops programs only after it has the change, so the state is read again a moment later.
    setTimeout(() => { void refreshStatus().catch(() => {}); }, 2500);
    return true;
  };
  return change => { const saving = last.then(() => save(change)); last = saving.catch(() => {}); return saving; };
}
