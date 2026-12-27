'use strict';

import { agentCliMeta } from './agent-cli-registry.js';
import { PROVIDER_REASONING_EFFORT_CHOICES } from './provider-api-styles.js';

export const THINK = Object.freeze({ quick: 'low', usual: '', careful: 'high' });
const NEAR = Object.freeze({ none: 'quick', minimal: 'quick', low: 'quick', '': 'usual', medium: 'usual', high: 'careful', xhigh: 'careful', max: 'careful' });
export const thinkOf = effort => NEAR[effort] || 'usual';

// Match threadTurnEffort. A saved empty string means the model default even on a service set to high.
export function effortForThread(session, route, config) {
  const providerMode = route.engine === 'openai';
  const values = providerMode ? PROVIDER_REASONING_EFFORT_CHOICES : agentCliMeta(route.agentCliType).thinkingEfforts;
  const fallback = providerMode ? config.providers?.find(one => one.id === route.providerId)?.reasoningEffort : config.claudeThinkingEffort;
  const effort = PROVIDER_REASONING_EFFORT_CHOICES.includes(session?.threadEffort) ? session.threadEffort : fallback || '';
  const current = values.includes(effort) ? effort : THINK[thinkOf(effort)];
  return { current, providerMode, values };
}
