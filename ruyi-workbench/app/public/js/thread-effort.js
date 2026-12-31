'use strict';

import { normalizeAgentCliType } from './agent-cli-registry.js';
import { providerApiStyleMeta } from './provider-api-styles.js';

// How long a model thinks. Which levels it has is said by the server (src/04ic-effort-levels.js): each service comes with its rules, each program on this computer, too.
// Here they are only looked up. settleEffort says which level is really used and has to give what the server sends: unit/effort-levels.test.js puts every case to both.
export const EFFORT_ORDER = Object.freeze(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']);
const UNKNOWN = Object.freeze({ name: '', levels: Object.freeze(['low', 'high', 'max']), standard: '', native: false, takes: EFFORT_ORDER });

// → { levels, standard: the one used when none is chosen ('' = nobody has written it down), native: the names are those of the service, own: set by the person }
export function effortRow(rules, model, choices = null) {
  const plain = String(model || '').trim().toLowerCase().split('/').at(-1).replace(/^ft:/, '');
  const row = (Array.isArray(rules) ? rules : []).find(one => !one.name || new RegExp(`^(?:${one.name})`).test(plain)) || UNKNOWN, own = choices?.[String(model || '').trim()];
  return Array.isArray(own) ? { ...row, levels: own, standard: own.includes(row.standard) ? row.standard : '', own: true } : row;
}
export function settleEffort(row, wanted) {
  if (!EFFORT_ORDER.includes(wanted) || !row.levels.length) return '';
  if (row.levels.includes(wanted) || !row.own && row.takes?.includes(wanted)) return wanted;
  const at = EFFORT_ORDER.indexOf(wanted), high = EFFORT_ORDER.indexOf('high'), far = level => Math.abs(EFFORT_ORDER.indexOf(level) - at) + Math.abs(EFFORT_ORDER.indexOf(level) - high) / 10;
  return row.levels.filter(level => level !== 'none').sort((a, b) => far(a) - far(b))[0] || '';
}
// The names are never translated: those of the service as it writes them, for all others Low, High, Max.
export const effortName = (row, level) => (row.native ? level : level.charAt(0).toUpperCase() + level.slice(1));

// The levels to choose from, with one that was saved before and that this service may well know.
export const effortLevels = (row, saved = '') => (row.levels.length && saved && !row.levels.includes(saved) && settleEffort(row, saved) === saved ? EFFORT_ORDER.filter(level => row.levels.includes(level) || level === saved) : row.levels);

// What the settings say about one service and one of its models.
export const providerEffort = (provider, model = provider?.model || provider?.models?.[0]?.id || '') => {
  const row = effortRow(provider?.effortRules, model, provider?.effortChoices), current = settleEffort(row, provider?.reasoningEffort || '');
  return { row, levels: effortLevels(row, current), current };
};

// Thinking is switched off at this service: no level is sent, whoever asks.
export const thinkingOff = provider => Boolean(provider?.anthropicThinking === 'off' && providerApiStyleMeta(provider.apiStyle).anthropicOptions);

// Match threadTurnEffort. A saved empty string means the model default even on a service set to high.
// → { off } thinking is switched off at this service, or { row, levels, current: the level that is sent, shown: the level that works (the default of the model, too), refused, providerMode }
export function effortForThread(session, route, config) {
  const providerMode = route.engine === 'openai';
  const provider = providerMode ? config.providers?.find(one => one.id === route.providerId) : null;
  if (thinkingOff(provider)) return { off: true };
  const model = route.model || (providerMode ? provider?.model || provider?.models?.[0]?.id : config.model) || '';
  const row = providerMode ? effortRow(provider?.effortRules, model, provider?.effortChoices) : effortRow(config.agentEffortRules?.[normalizeAgentCliType(route.agentCliType)], model);
  const saved = EFFORT_ORDER.includes(session?.threadEffort) || session?.threadEffort === '' ? session.threadEffort : (providerMode ? provider?.reasoningEffort : config.claudeThinkingEffort) || '';
  const current = settleEffort(row, saved), refused = provider?.effortRefused?.[model]?.includes(current) ? current : '';
  return { row, levels: effortLevels(row, current), current, refused, shown: refused ? row.standard : current || row.standard, providerMode, model };
}
