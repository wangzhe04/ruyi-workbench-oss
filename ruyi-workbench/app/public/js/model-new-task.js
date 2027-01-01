'use strict';
// Settings, who uses which model: what a new task begins with (4.0). In the new look this is the first line of the table, one sentence that can be changed:
// 「新任务用：上次用的（本机 Ollama · qwen3-32b）」, or one service and one of its models from now on. What is kept: config.newThreadEngine and newThreadRoute (src/02e).
// The old look has its own line for it in index.html (#cfgNewThreadEngine, two choices); it stays there, and only says so when a model was fixed in the new look.
import { agentCliMeta, offeredAgentCliIds } from './agent-cli-registry.js';
import { bindModelSelect, enabledServices, fillProviderSelect, serviceName } from './model-catalog.js';
import { unroutedRoute } from './model-choice.js';
import { chatProviders, el } from './util.js';

const LAST = 'last', SAME = 'global', CLI = 'cli:', SERVICE = 'of:';   // values of the list: how it is chosen, a program, a service

// The one that answers, as the page says it everywhere: the service first, then the model.
export function routeSays(config, route, t) {
  if (!route) return t('modelChoice.noneShort');
  const services = enabledServices(chatProviders(config)), provider = services.find(one => one.id === route.providerId);
  const service = route.engine === 'openai' ? (provider ? serviceName(services, provider) : route.providerId) : agentCliMeta(route.agentCliType).label;
  return [service, route.model || provider?.model].filter(Boolean).join(' · ');
}
// What the settings themselves name: the model for work in the background.
export function backgroundRoute(config) {
  const id = String(config?.activeProvider || '');
  if (id && id !== 'claude-cli') return { engine: 'openai', providerId: id, model: '' };
  return unroutedRoute({ ...config, newThreadEngine: SAME }) === null ? null : { engine: 'agent', agentCliType: config?.agentCliType, model: config?.model || '' };
}
// What a new task begins with, for this way of choosing it.
export function newTaskRoute(config, how = config?.newThreadEngine) {
  const route = unroutedRoute({ ...config, newThreadEngine: how });
  return route === undefined ? backgroundRoute(config) : route;
}

// The line of the old look. Nothing there can fix a model; if one is fixed, it says which, until another choice is made.
export function fillNewThreadEngine(select, config, t) {
  if (!select) return;
  const fixed = config.newThreadEngine === 'fixed', mine = [...select.options].find(one => one.value === 'fixed');
  if (!fixed) mine?.remove();
  else { const option = mine || el('option'); option.value = 'fixed'; option.textContent = routeSays(config, config.newThreadRoute, t); if (!mine) select.append(option); }
  select.value = fixed ? 'fixed' : config.newThreadEngine === SAME ? SAME : LAST;
}

// row: the row in index.html; visit: createMoves() of the visit to the settings; save(patch) → true when it is stored
export function newTaskRow({ row, visit, state, save, t }) {
  const { add, set } = visit, was = row.querySelector('.model-assign-pick'), title = row.querySelector('.model-assign-label > label');
  const pick = el('div', 'model-assign-pick'), how = el('select'), model = el('select');
  how.id = 'modelNewTask'; pick.append(how, model); set(was, 'hidden', ''); add(pick, row, was); if (title) set(title, 'for', how.id);

  function paint() {
    const config = state.config || {}, fixed = config.newThreadEngine === 'fixed' && config.newThreadRoute || null, services = chatProviders(config).filter(one => one.enabled !== false);
    const lead = [{ value: LAST, label: t('models.new.last', { name: routeSays(config, newTaskRoute(config, LAST), t) }) }];
    if (config.newThreadEngine === SAME) lead.push({ value: SAME, label: t('models.new.same', { name: routeSays(config, backgroundRoute(config), t) }) });
    for (const type of offeredAgentCliIds(config)) lead.push({ value: CLI + type, label: agentCliMeta(type).label });
    const value = !fixed ? (config.newThreadEngine === SAME ? SAME : LAST) : fixed.engine === 'openai' ? SERVICE + fixed.providerId : CLI + fixed.agentCliType;
    fillProviderSelect(how, { lead: [...lead, ...services.map(one => ({ value: SERVICE + one.id, label: serviceName(services, one) }))], value, savedLabel: () => routeSays(config, fixed, t) });
    how.title = how.selectedOptions?.[0]?.textContent || ''; how.setAttribute('aria-label', t('models.new.service')); model.setAttribute('aria-label', t('models.new.model'));
    pick.toggleAttribute('data-one', !fixed); model.hidden = !fixed;
    if (fixed) bindModelSelect(model, { ...(fixed.engine === 'openai' ? { provider: () => (state.config?.providers || []).find(one => one.id === fixed.providerId) } : { models: () => state.status?.models || [] }),
      value: fixed.model || '', emptyLabel: () => (fixed.engine === 'openai' ? t('settings.models.providerDefault') : t('settings.mainEngine.defaultModel', { name: agentCliMeta(fixed.agentCliType).label })) });
  }
  async function store(patch) {
    how.disabled = model.disabled = true;
    try { await save(patch); } finally { how.disabled = model.disabled = false; }
    paint();   // also when it was not stored: then what holds stands here again
  }
  how.onchange = () => {
    const value = how.value, config = state.config || {};
    if (value === LAST || value === SAME) return store({ newThreadEngine: value });
    const id = value.slice(value.indexOf(':') + 1), service = (config.providers || []).find(one => one.id === id);
    return store({ newThreadEngine: 'fixed', newThreadRoute: value.startsWith(CLI) ? { engine: 'agent', agentCliType: id, model: '' } : { engine: 'openai', providerId: id, model: service?.model || service?.models?.[0]?.id || '' } });
  };
  model.onchange = () => store({ newThreadEngine: 'fixed', newThreadRoute: { ...state.config.newThreadRoute, model: model.value } });
  paint(); return paint;
}
