// 02e-session-engine-route.js - 架构还债批 3·B: 从 02-session-store.js 搬出的会话引擎路由归一与推断(纯函数;123-N2 的「记/读上一次用的引擎」仍在 02;纯搬家,零行为变更)。
// Conversation engine/model selection belongs to the session, not to whichever global selector was
// touched most recently. The global config remains the default for NEW sessions; existing sessions keep
// this compact route descriptor and the turn dispatcher overlays it onto a request-local config copy.
function normalizeSessionEngineRoute(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const model = String(raw.model || '').trim().slice(0, 256);
  if (raw.engine === 'openai') {
    const providerId = String(raw.providerId || '').trim().slice(0, 128);
    return providerId ? { engine: 'openai', providerId, model } : null;
  }
  if (raw.engine === 'agent' || raw.engine === 'claude') {
    // 登记过的 CLI 类型原样保留(停用的那一家也是:换掉它,这条对话以后就再也认不出来),其余归 claude(01f normalizeAgentCliType)。
    const agentCliType = normalizeAgentCliType(raw.agentCliType);
    return { engine: 'agent', agentCliType, model };
  }
  return null;
}

// What answers by default (plan 167, 2.2): the id of a service, 'claude-cli' for Claude Code, '' for "no model chosen".
// Empty is what nobody has chosen. For who uses Claude Code here it goes on meaning Claude Code (useClaudeCode, told apart by 13cc);
// for everybody else it means "none", and so it does beside a retired program, which nothing replaces.
function modelChoiceOf(config) {
  const providerId = String((config && config.activeProvider) || '').trim();
  if (providerId && providerId !== 'claude-cli') return providerId;
  if (agentCliRetired(config && config.agentCliType)) return '';
  return providerId || !config || config.useClaudeCode !== false ? 'claude-cli' : '';
}

// The route the settings give, null while no model is chosen.
function sessionEngineRouteFromConfig(config) {
  const cfg = config && typeof config === 'object' ? config : {};
  const providerId = String(cfg.activeProvider || '').trim();
  if (!modelChoiceOf(cfg)) return null;
  if (providerId && providerId !== 'claude-cli') {
    const provider = (cfg.providers || []).find(item => item && item.id === providerId);
    return normalizeSessionEngineRoute({ engine: 'openai', providerId, model: provider && provider.model });
  }
  return normalizeSessionEngineRoute({ engine: 'agent', agentCliType: cfg.agentCliType, model: cfg.model });
}

// Did Claude Code answer in this message? undefined: the message is somebody else's. false: it was started and brought nothing (nobody was
// signed in, a wrong address, stopped before a word). That says nothing about who answers the thread, nor that anybody uses it (13cc). The
// page leaves the same messages out (public/js/model-choice.js answererOf).
function claudeCodeAnswered(message) {
  if (message?.role !== 'assistant' || message.providerId || message.engine === 'openai' || !message.agentCliType && /^kimi-(cli|acp)$/.test(message.source)) return undefined;
  if (!(message.engine || message.agentCliType || message.source === 'claude-cli') || normalizeAgentCliType(message.agentCliType) !== 'claude') return undefined;
  return message.source === 'aborted' ? Boolean(String(message.content || '').trim()) : !message.exitCode;
}

function inferSessionEngineRoute(session) {
  const explicit = normalizeSessionEngineRoute(session && session.engineRoute);
  if (explicit) return explicit;
  const messages = Array.isArray(session && session.messages) ? session.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (!message || message.role !== 'assistant') continue;
    // An answer that names nobody ('fallback', the summary of a team) says nothing: the one before it does.
    const program = /^kimi-(cli|acp)$/.test(message.source) ? 'kimi' : message.source === 'claude-cli' ? 'claude' : '';
    if (!message.engine && !message.providerId && !message.agentCliType && !program || claudeCodeAnswered(message) === false) continue;
    const inferred = message.engine === 'openai' || message.providerId
      ? normalizeSessionEngineRoute({ engine: 'openai', providerId: message.providerId, model: message.model })
      : normalizeSessionEngineRoute({ engine: 'agent', agentCliType: message.agentCliType || program, model: message.model });
    if (inferred) return inferred;
  }
  return null;
}

// What new threads begin with when it does not follow the settings: the one model they are fixed to (4.0), or the one that was used last.
const newThreadChoice = config => normalizeSessionEngineRoute(config && (config.newThreadEngine === 'fixed' ? config.newThreadRoute
  : config.newThreadEngine === 'last' ? config.lastUsedEngineRoute : null));

// What a thread without a route of its own goes by. Such a thread was made while no model was chosen, or is older than routes.
// The order is that of new threads (02 newSessionEngineRoute): where they follow the last choice, so does this one.
//   a route     the model that new threads are fixed to, or the one that was chosen last in some thread
//   undefined   the settings, as they are
//   null        no model is chosen: new threads began with a retired program until now, and nobody has chosen another one since
function unroutedThreadRoute(config) {
  const last = newThreadChoice(config);
  if (last && agentCliRetired(last.agentCliType)) return null;
  if (last && (last.engine !== 'openai' || (config.providers || []).some(item => item && item.id === last.providerId))) return last;
  return modelChoiceOf(config) ? undefined : null;
}

// Can this thread be answered? 'ready', 'retired' (its program is not started any more) or 'none' (no model chosen).
// Without a session: what a new thread would be. The page has the same three (public/js/model-choice.js).
function sessionModelState(config, session) {
  const route = inferSessionEngineRoute(session);
  if (route) return agentCliRetired(route.agentCliType) ? 'retired' : 'ready';
  return unroutedThreadRoute(config) === null ? 'none' : 'ready';
}

// The refusal of a turn that has nobody to answer it, null if somebody can. Thrown before anything is registered, so the words stay
// where they were typed. The page has the sentences in both languages (api-error-i18n.js).
function sessionModelRefusal(config, session, state = sessionModelState(config, session)) {
  if (state === 'ready') return null;
  const engine = state === 'retired' ? AGENT_CLI_TYPES[inferSessionEngineRoute(session).agentCliType].label : '';
  const code = state === 'retired' ? 'model.thread_retired' : 'model.not_chosen';
  const message = state === 'retired'
    ? `这条对话以前靠电脑上的 ${engine} 程序回答，如意不再启动那个程序了。对话都在，选一个模型就能接着聊`
    : '还没选模型。先接一个 AI 服务，或者选一个模型';
  return Object.assign(new Error(message), { code, apiCode: code, statusCode: 409, modelState: state, ...(engine ? { apiParams: { engine } } : {}) });
}
const isModelRefusal = error => ['model.thread_retired', 'model.not_chosen'].includes(error && error.code);

const validThreadEffort = value => CLAUDE_THINKING_EFFORTS.includes(value) || value === 'none' || value === 'minimal';
// Snapshot once per turn. Only the main request reads this choice. Helpers keep their own provider and policy.
function threadTurnEffort(config, session, provider) {
  const effort = config.newLook ? session.threadEffort : undefined;
  if (!validThreadEffort(effort)) return undefined;
  return provider || CLAUDE_THINKING_EFFORTS.includes(effort) ? effort : 'low';
}

function configForSessionEngineRoute(config, session) {
  const route = inferSessionEngineRoute(session) || unroutedThreadRoute(config);
  if (route === undefined) return config;
  // Nobody answers: no service, and what makes every reader of this config see it (modelChoiceOf): a retired type, or useClaudeCode.
  if (!route || agentCliRetired(route.agentCliType)) {
    return { ...config, activeProvider: '', agentCliType: route ? route.agentCliType : retiredTypeOf(config) || config.agentCliType, model: route ? route.model : '' };
  }
  if (route.engine === 'openai') {
    const providers = (config.providers || []).map(provider => provider && provider.id === route.providerId
      ? { ...provider, model: route.model || provider.model || '' }
      : provider);
    return { ...config, activeProvider: route.providerId, providers };
  }
  return {
    ...config,
    activeProvider: 'claude-cli',
    agentCliType: route.agentCliType,
    model: route.model,
  };
}
// The thread is answered by a service that is no longer in the settings. Its turn stops there (10); so does a team of that thread,
// started or taken up again: no other service takes its place.
function sessionServiceGone(config, session) {
  const route = inferSessionEngineRoute(session);
  if (!route || route.engine !== 'openai' || (config.providers || []).some(item => item && item.id === route.providerId && item.type === 'openai-compat')) return null;
  return Object.assign(new Error('这条线程用的模型服务已经不在设置里。给它选一个模型再试'), { code: 'model.service_gone', statusCode: 409 });
}
const retiredTypeOf = config => [config.newThreadRoute && config.newThreadRoute.agentCliType, config.lastUsedEngineRoute && config.lastUsedEngineRoute.agentCliType, config.agentCliType].find(agentCliRetired);
