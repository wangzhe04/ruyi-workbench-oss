'use strict';

// model-choice.js: who answers a thread, when nobody does (plan 167). Two cases: the thread was answered by a program that Ruyi does not
// start any more, or no model is chosen at all. The server decides and refuses (src/02e sessionModelState, 13bw); this file says the same
// about the settings and the thread the page holds, so the line above the input box is there before a sentence is lost. The two are kept
// alike by dev-harness/unit/model-choice.test.js, which asks both about every combination.
//
//   modelStateOf(session, config)   'ready' | 'retired' | 'none'. Without a session: what a new thread would be
//   createModelLine(...)            the line above an input box: the workbench has one, the steward's column has one
//   modelCardBody(...)              the same thing in the list of what waits for the person
//   modelRows(...)                  the rows of Ctrl+K
import { AGENT_CLI_DEFAULT_ID, agentCliMeta, agentCliRetired, agentCliShown, normalizeAgentCliType } from './agent-cli-registry.js';
import { enabledServices, serviceName } from './model-catalog.js';
import { providerModelChoices } from './model-protocol-selection.js';
import { chatProviders, el, stewardChatProviders, stewardModelTarget } from './util.js';

const routeOf = raw => {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.engine === 'openai') return String(raw.providerId || '').trim() ? { engine: 'openai', providerId: String(raw.providerId).trim() } : null;
  return ['agent', 'claude'].includes(raw.engine) ? { engine: 'agent', agentCliType: normalizeAgentCliType(raw.agentCliType) } : null;
};
// An answer that names nobody says nothing about who answered; a program may be named by the source only (02e inferSessionEngineRoute). Nor
// does a start of Claude Code that brought nothing: nobody was signed in, or it was stopped before a word (02e claudeCodeAnswered).
export function answererOf(message) {
  const program = /^kimi-(cli|acp)$/.test(message.source) ? 'kimi' : message.source === 'claude-cli' ? 'claude' : '';
  if (message.engine === 'openai' || message.providerId) return { engine: 'openai', providerId: message.providerId, model: message.model };
  const type = message.agentCliType || program, nothing = message.source === 'aborted' ? !String(message.content || '').trim() : Boolean(message.exitCode);
  if (!message.engine && !type || nothing && normalizeAgentCliType(type) === AGENT_CLI_DEFAULT_ID) return null;
  return { engine: 'agent', agentCliType: type, model: message.model };
}
export function threadRouteOf(session) {
  const own = routeOf(session?.engineRoute); if (own) return own;
  const said = Array.isArray(session?.messages) ? session.messages.filter(message => message?.role === 'assistant') : [];
  for (const message of said.reverse()) {
    const route = routeOf(answererOf(message));
    if (route) return route;
  }
  return null;
}
// Do the settings say who answers? An empty default means Claude Code for who uses it, and nobody for all others (02e modelChoiceOf).
export const settingsChoose = config => { const id = String(config?.activeProvider || '').trim(); return Boolean(id && id !== 'claude-cli') || !agentCliRetired(config?.agentCliType) && Boolean(id || agentCliShown(config)); };
// What new threads begin with when it does not follow the settings: the one model they are fixed to, or the last one used (02e newThreadChoice).
const newThreadChoice = config => (config?.newThreadEngine === 'fixed' ? config.newThreadRoute : config?.newThreadEngine === 'last' ? config.lastUsedEngineRoute : null);
// The route a thread without one goes by: undefined = the settings as they are, null = no model is chosen (02e unroutedThreadRoute).
export function unroutedRoute(config) {
  const chosen = newThreadChoice(config), last = routeOf(chosen);
  if (last && agentCliRetired(last.agentCliType)) return null;
  if (last && (last.engine !== 'openai' || (config?.providers || []).some(item => item?.id === last.providerId))) return { ...last, model: String(chosen.model || '') };
  return settingsChoose(config) ? undefined : null;
}
// "Use this one for new tasks" in the new look, as the settings keep it: never the model for work in the background, which has a row of its own there.
// always: from now on, whatever is used in between. Otherwise it takes the place of the last one used, if that is what new tasks begin with. The old look
// has one model for both (activeProvider), and so has whoever has chosen none for the background yet: null.
export function newTaskPatch(config, route, always = false) {
  if (!settingsChoose(config)) return null;
  return always || config.newThreadEngine !== 'last' ? { newThreadEngine: 'fixed', newThreadRoute: route } : { lastUsedEngineRoute: route };
}
// What answers a thread that the steward or the clock opens, when no model is set for it: { provider, model }, or { said: the key of why nobody can be named }.
// 02 先给新线程选路由，13q 保留可用的对话路由，其余情况才进入 06i 的管家回退顺序。
export function stewardThreadRoute(cfg) {
  const providers = stewardChatProviders(cfg).filter(p => p.id && p.enabled !== false
    && p.id !== 'claude-cli' && !p.id.startsWith('toolbox-'));
  const resolve = route => {
    const provider = route && providers.find(p => p.id === route.providerId);
    if (!provider) return null;
    const { model, nonChat } = stewardModelTarget(provider, route.model);
    return nonChat ? null : { provider, model };
  };
  const inherited = unroutedRoute(cfg);
  const global = resolve({ providerId: cfg.activeProvider });
  const current = inherited === undefined ? global : resolve(inherited);
  const last = cfg.lastUsedEngineRoute;
  const selected = current || resolve({ providerId: cfg.stewardProviderId, model: cfg.stewardModel })
    || global || (last?.engine === 'openai' && resolve(last));
  // 上次用的是 CLI 时，只有服务端知道它还在不在。若两种结果不同，不预告具体服务。
  if (inherited?.engine === 'agent' && global && (selected.provider !== global.provider || selected.model !== global.model)) {
    return { said: 'settings.steward.threadModels.auto' };
  }
  if (!selected && inherited === null) return { said: 'settings.steward.fallback.noPrimary' };
  const target = selected || resolve({ providerId: providers.find(p => !stewardModelTarget(p).nonChat)?.id });
  return target || { said: 'settings.steward.fallback.unavailable' };
}
export function modelStateOf(session, config) {
  const route = threadRouteOf(session);
  if (route) return agentCliRetired(route.agentCliType) ? 'retired' : 'ready';
  return unroutedRoute(config) === null ? 'none' : 'ready';
}
// config.written can arrive before the thread save reply.
// Check the default from before the save and leave a different choice from another window alone.
export function noteFirstChoice(config, route, wasNone = unroutedRoute(config) === null) {
  if (!config || !route || !wasNone) return false;
  if (unroutedRoute(config) !== null) {
    const last = config.lastUsedEngineRoute;
    if (last?.engine !== route.engine || last.providerId !== route.providerId || last.agentCliType !== route.agentCliType || last.model !== route.model) return false;
  }
  config.lastUsedEngineRoute = { ...route };
  if (config.newThreadEngine === 'global' || unroutedRoute(config) === null) {
    if (route.engine === 'openai') {
      config.activeProvider = route.providerId;
      const provider = config.providers?.find(item => item?.id === route.providerId);
      if (provider && route.model) provider.model = route.model;
    } else Object.assign(config, { activeProvider: 'claude-cli', agentCliType: route.agentCliType, model: route.model || '' });
  }
  return true;
}
export const retiredNameOf = session => { const type = threadRouteOf(session)?.agentCliType; return agentCliRetired(type) ? agentCliMeta(type).label : ''; };

// host()      where the line stands      session()  the thread beside the box, null for none
// choose()    opens the menu of models   connect()  opens the settings of the services     hasModels()  is there one to choose from
// After the choice the line says once what the new model does not know, until it is read, the thread is left or a sentence is sent.
export function createModelLine({ host, t, session, config, choose, connect, hasModels }) {
  let seen = { id: '', state: '' }, told = '';
  const button = (key, run, primary) => { const node = el('button', 'resume-banner-btn' + (primary ? ' primary' : ''), t(key)); node.type = 'button'; node.onclick = run; return node; };
  function paint() {
    const line = host(), thread = session(), id = String(thread?.id || '');
    if (!line) return '';
    const state = id ? modelStateOf(thread, config()) : 'ready';
    if (id !== seen.id) told = '';
    else if (seen.state === 'retired' && state === 'ready') told = id;
    seen = { id, state };
    const say = state !== 'ready' ? state : told ? 'chosen' : '';
    // A command line program gets the latest part of a conversation only (04 buildClaudeRecoveryHistory).
    const chosen = say !== 'chosen' ? '' : threadRouteOf(thread)?.engine === 'agent' ? 'modelChoice.chosenProgram' : 'modelChoice.chosen';
    const key = say && JSON.stringify([say, id, t('modelChoice.choose'), hasModels(), agentCliShown(config()), chosen]);
    line.classList.toggle('hidden', !say); line.hidden = !say;
    if (line.dataset.says === key) return say;
    line.dataset.says = key; line.dataset.state = say;
    if (!say) { line.replaceChildren(); return ''; }
    if (say === 'chosen') { line.replaceChildren(el('span', 'resume-banner-text', t(chosen)), button('common.gotIt', () => { told = ''; paint(); })); return say; }
    const connecting = button('modelChoice.connect', connect, !hasModels()), choosing = button('modelChoice.choose', choose, hasModels());
    line.replaceChildren(el('span', 'resume-banner-text', t(say === 'retired' ? 'modelChoice.retired' : hasModels() || agentCliShown(config()) ? 'modelChoice.none' : 'modelChoice.noService', { engine: retiredNameOf(thread) })), ...(hasModels() ? [choosing] : agentCliShown(config()) ? [connecting, choosing] : [connecting]));
    return say;
  }
  return Object.freeze({ paint, sent() { if (told) { told = ''; paint(); } } });
}

// The card "choose a model" in the list of what waits: who wanted to go on there, and the two things that can be done about it.
const WAITED = new Set(['scheduler', 'steward', 'thread_relay', 'agent_wake', 'agent_run']);
export const modelCardSays = (iv, t) => iv.choose !== 'model' ? '' : t(iv.modelState === 'retired' ? 'modelChoice.card.retired' : 'modelChoice.card.none');
export function modelCardBody(iv, { t, openThread, dismiss }) {
  const body = el('div', 'steward-decision-model'), acts = el('div', 'steward-decision-actions');
  const button = (key, run, primary) => { const node = el('button', 'mini' + (primary ? ' primary' : ''), t(key)); node.type = 'button'; node.onclick = run; return node; };
  acts.append(button('modelChoice.later', dismiss), button('modelChoice.choose', openThread, true));
  if (WAITED.has(iv.source)) body.append(el('p', '', t('modelChoice.waited.' + iv.source)));
  body.append(acts);
  return body;
}

// Ctrl+K: every row says what it would change, this thread or, while none is open, what new tasks begin with. Claude Code is among them for who
// uses it, and in a thread that it answers. models: those of the program, as the server lists them; its first one, without a name, is the default.
export function modelRows({ t, config, session, models, now, run }) {
  const key = session?.id ? 'palette.useHere' : 'palette.useForNew', ready = modelStateOf(session, config) === 'ready', program = agentCliMeta(AGENT_CLI_DEFAULT_ID).label;
  const row = (providerId, engine, id, label) => ({ group: 'models', keywords: ['engine model 引擎 模型', providerId, id].join(' '),
    modelId: label && label !== id ? id : '',
    modelTitle: [label || id || t('palette.defaultModel'), engine, label && label !== id && id].filter(Boolean).join(' · '),
    label: t(key, { engine, model: id ? label || id : t('palette.defaultModel') }),
    hint: ready && now.providerId === providerId && now.model === id ? t('palette.current') : '', run: () => run(providerId, id) });
  const own = agentCliShown(config) || ready && threadRouteOf(session)?.engine === 'agent' ? (models?.length ? models : [{ id: '' }]).map(one => row('', program, one.id || '', one.label)) : [];
  const services = enabledServices(chatProviders(config));
  return [...own, ...providerModelChoices(services).map(({ provider, model }) => row(provider.id, serviceName(services, provider), model.id, model.label))];
}
