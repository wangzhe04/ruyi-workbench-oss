'use strict';

import { $, CONFIG_CHANGED_EVENT, el } from './util.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { effortField } from './effort-field.js';
import { settingsChoose, stewardThreadRoute } from './model-choice.js';
import { effortName, providerEffort, thinkingOff } from './thread-effort.js';

// Settings, who uses which model, in the new look: a table (4.0). The rows of index.html stay, with their two lists for service and model and whoever fills and saves them;
// here each gets two more cells, the level and where the choice comes from, and what explains a row goes behind a question mark. All of it is gone when the settings are left.
//   level   of a role that has a model of its own: config.modelEfforts (src/04ic). `main` is the level a new thread begins with, which every thread changes, too
//           whoever follows another one thinks as the service of that one is set, and this stands there to be read. What sums up long threads and mends dictation has levels of its own, step by step: nothing to choose
const slotOf = (config, tier) => config.stewardThreadModels?.[tier] || {};
const ROLES = {
  main: c => (!settingsChoose(c) ? ['', '', ''] : c.activeProvider && c.activeProvider !== 'claude-cli' ? [c.activeProvider, ''] : ['', c.model || '', c.agentCliType]),
  steward: c => [c.stewardProviderId, c.stewardModel], strong: c => [slotOf(c, 'strong').providerId, slotOf(c, 'strong').model], fast: c => [slotOf(c, 'fast').providerId, slotOf(c, 'fast').model],
  subagent: c => [c.subagentPreferredProvider, c.subagentPreferredModel], compact: c => [c.compactProviderId, c.compactModel], asrFix: c => [c.asrFixProviderId, c.asrFixModel],
};
const NO_LEVEL = ['compact', 'asrFix'], main = c => ROLES.main(c), his = c => { const to = stewardThreadRoute(c); return to.provider ? [to.provider.id, to.model] : ['', '']; };
const FOLLOWS = { steward: c => (main(c)[0] ? main(c) : ['', '']), strong: his, fast: his, subagent: main };   // he and his tasks have no use for Claude Code

// visit: createMoves() of the visit to the settings (js/look-settings.js). save(patch) → true when it is stored
export function modelTable({ visit, state, save }) {
  const { add, listen, later, set } = visit, list = $('modelAssignList'); if (!list) return () => {};
  const cells = new Map(), marks = [];
  set(list, 'data-table', '');
  const head = add(el('div', 'model-head'), list, list.firstChild); head.setAttribute('aria-hidden', 'true');

  function question(title, about, host) {
    const mark = el('button', 'model-why'); mark.type = 'button'; mark.append(icon('help', 14) || '?'); mark.setAttribute('aria-expanded', 'false');
    set(host, 'data-told', 'no'); mark.onclick = () => { const told = host.dataset.told !== 'yes'; host.dataset.told = told ? 'yes' : 'no'; mark.setAttribute('aria-expanded', String(told)); };
    add(mark, title.parentNode, title.nextSibling); marks.push([mark, title, about]);
  }
  function row(role) {
    const node = list.querySelector(`[data-assign="${role}"]`); if (!node) return null;
    if (cells.get(role)?.node === node) return cells.get(role);
    const provider = {}, from = add(el('span', 'model-from'), node), none = add(el('span', 'model-level-none', '—'), node), service = { level: '' };
    const field = effortField({ provider, model: () => provider.about || '', label: () => t('models.level.of', { name: nameOf(node) }), empty: row => (service.level ? t('models.level.service', { level: effortName(row, service.level) }) : t('provider.reasoningEffort.default')), changed: what => write(role, provider, what) });
    add(field.node, node, from); field.node.classList.add('model-level');
    const cell = { node, provider, service, field, from, none, facts: '' }; cells.set(role, cell);
    const why = node.querySelector('.model-assign-label > .field-help'), title = node.querySelector('.model-assign-label > label'); if (why && title) question(title, why, node);
    return cell;
  }
  const nameOf = node => node.querySelector('.model-assign-label > label')?.textContent.trim() || '';

  function paint() {
    const config = state.config || {}, names = [t('models.col.use'), t('models.col.service'), t('models.col.model'), t('models.col.level'), t('models.col.from')];
    if (head.children.length !== names.length || [...head.children].some((node, at) => node.textContent !== names[at])) head.replaceChildren(...names.map(name => el('span', '', name)));
    for (const role of Object.keys(ROLES)) {
      const cell = row(role); if (!cell || cell.saves) continue;   // what is on its way is newer than what stands in the settings
      const own = role === 'main' || Boolean(ROLES[role](config)[0]), [id, model, cli] = (own ? ROLES[role] : FOLLOWS[role] || ROLES[role])(config), service = id ? (config.providers || []).find(one => one.id === id) : null, known = !NO_LEVEL.includes(role) && Boolean(service || cli), off = thinkingOff(service), asks = own && known && !off;
      cell.from.textContent = t(role === 'main' ? 'models.from.all' : own ? 'models.from.own' : 'models.from.follow');
      const base = service || { effortRules: config.agentEffortRules?.[cli], reasoningEffort: config.claudeThinkingEffort }, about = model || (service ? service.model || service.models?.[0]?.id : '') || '', works = known ? providerEffort(base, about) : null;
      cell.none.hidden = asks; cell.field.node.hidden = !asks; cell.none.textContent = off && known ? t('look.think.off') : works && effortName(works.row, works.current || works.row.standard) || '—'; cell.none.toggleAttribute('data-none', !works); if (!asks) { cell.facts = ''; continue; }
      // '' for the main row: the last thread was told to take no level at all, so the service does not decide either.
      const chosen = (role === 'main' ? config.lastThreadEffort : config.modelEfforts?.[role]) || '', bare = role === 'main' && config.lastThreadEffort === '';
      const facts = JSON.stringify([id, cli, about, base.effortRules, base.effortChoices, base.reasoningEffort, chosen, bare, t('models.col.level')]); if (facts === cell.facts) continue;
      cell.facts = facts; cell.service.level = bare ? '' : works.current;
      Object.assign(cell.provider, { id, about, model: about, effortRules: base.effortRules, reasoningEffort: chosen }); if (base.effortChoices) cell.provider.effortChoices = { ...base.effortChoices }; else delete cell.provider.effortChoices;
      cell.field.fix(!service); cell.field.paint();
    }
    for (const [mark, title, about] of marks) { mark.hidden = !about.textContent.trim() || about.hidden; const says = t('models.why', { name: title.textContent.trim() }); if (mark.title !== says) { mark.title = says; mark.setAttribute('aria-label', says); } }
  }
  async function write(role, provider, what) {
    const patch = what === 'level' ? { modelEfforts: { [role]: provider.reasoningEffort } } : { providerChange: { id: provider.id, fields: { effortChoices: provider.effortChoices || {} } } };
    const cell = cells.get(role); cell.saves = (cell.saves || 0) + 1;
    try { if (!await save(patch)) cell.facts = ''; } finally { cell.saves -= 1; }   // it has said why; what is stored stands here again
    if (!cell.saves && cells.has(role)) paint();
  }
  const engine = list.querySelector('[data-assign="newThread"]'); if (engine) set(engine, 'data-fact', '');   // what "the last one" is stands beside it
  for (const [title, about, host] of [['cfgStewardFallbackTitle', 'cfgStewardFallbackHint', 'cfgStewardFallbacks']]) if ($(title) && $(about)) question($(title), $(about), $(host));
  const group = $('cfgStewardGroupThreadModels'), groupWhy = group?.querySelector(':scope > .field-help'); if (groupWhy) question($('cfgStewardThreadModelsHeading'), groupWhy, group);
  listen(document, CONFIG_CHANGED_EVENT, () => paint()); listen(window, 'i18n:change', () => setTimeout(paint, 0));
  later(() => { cells.clear(); });
  paint(); return paint;
}
