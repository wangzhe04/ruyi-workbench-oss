'use strict';

import { t } from './i18n.js';
import { el } from './util.js';
import { EFFORT_ORDER, effortName, providerEffort } from './thread-effort.js';

// How long one model of a service thinks, and which levels it has: a list to choose from and, behind a button, the seven names there are, each to be ticked.
// The service (a draft of the settings) is changed in place: reasoningEffort, and effortChoices[model] once a person has said which levels there are.
//   model() → the model it is about now; changed(what) after each change: 'level' or 'levels'
//   saved() → the same service as it is saved. The levels were given for that address and protocol: as long as the draft has others the common three stand
//             here, and which levels a model has cannot be said yet
const AIMED = ['baseUrl', 'apiStyle', 'anthropicThinking'];
export function effortField({ provider, saved = () => provider, model = () => provider.model || provider.models?.[0]?.id || '', changed = () => {} }) {
  const node = el('div', 'effort-field'), pick = el('select', 'prov-effort-select'), none = el('span', 'effort-none muted'), open = el('button', 'file-label effort-open'), edit = el('div', 'effort-edit');
  pick.setAttribute('aria-label', t('provider.reasoningEffort')); open.type = 'button'; edit.hidden = true; edit.setAttribute('role', 'group');
  let off = false;
  function paint() {
    const id = model(), was = saved(), sure = Boolean(was) && AIMED.every(key => (provider[key] || '') === (was[key] || '')), { row, levels, current } = providerEffort(sure ? provider : { ...provider, effortRules: null }, id);
    pick.replaceChildren(...['', ...levels].map(value => { const one = el('option', '', value ? effortName(row, value) : t('provider.reasoningEffort.default')); one.value = value; return one; }));
    pick.value = current; pick.disabled = off; pick.hidden = !levels.length; none.hidden = Boolean(levels.length); none.textContent = t('effort.none');
    open.textContent = t('effort.edit'); open.hidden = !id || !sure; open.setAttribute('aria-expanded', String(!edit.hidden)); if (open.hidden) edit.hidden = true;
    if (edit.hidden) return;
    edit.setAttribute('aria-label', t('effort.which', { model: id }));
    const focus = edit.contains(document.activeElement) ? document.activeElement.dataset.level ?? 'auto' : null;
    const auto = el('button', 'file-label effort-auto', t('effort.auto')); auto.type = 'button'; auto.disabled = !row.own;
    auto.onclick = () => { const { [id]: gone, ...rest } = provider.effortChoices || {}; put(rest); };
    edit.replaceChildren(el('span', 'effort-which', id), ...EFFORT_ORDER.map(level => {
      const label = el('label', 'effort-one'), box = el('input'); box.type = 'checkbox'; box.checked = levels.includes(level); box.dataset.level = level;
      box.onchange = () => put({ ...provider.effortChoices, [id]: EFFORT_ORDER.filter(one => (one === level ? box.checked : levels.includes(one))) });
      label.append(box, effortName(row, level)); return label;
    }), auto);
    if (focus !== null) (edit.querySelector(`[data-level="${focus}"]`) || edit.querySelector('input')).focus();
  }
  function put(choices) {
    if (Object.keys(choices).length) provider.effortChoices = choices; else delete provider.effortChoices;
    paint(); changed('levels');
  }
  pick.onchange = () => { provider.reasoningEffort = pick.value; changed('level'); };
  open.onclick = () => { edit.hidden = !edit.hidden; paint(); if (!edit.hidden) edit.querySelector('input').focus(); };
  node.append(pick, none, open, edit); paint();
  return { node, paint, enable(on) { off = !on; pick.disabled = off; } };
}
