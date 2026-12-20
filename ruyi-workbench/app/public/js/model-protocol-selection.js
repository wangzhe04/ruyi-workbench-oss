import { providerModels } from './model-catalog.js';
import { normalizeProviderApiStyle } from './provider-api-styles.js';

const isClaudeModel = id => /claude/i.test(id);
function matchesProtocol(provider, modelId) {
  return !!provider?.baseUrl?.trim() && (normalizeProviderApiStyle(provider.apiStyle) === 'anthropic') === isClaudeModel(modelId);
}

// Keep individual endpoints visible when several support the same ID.
// If none fits, keep the model selectable so the UI can explain what to configure.
export function providerModelChoices(providers) {
  const rows = providers.flatMap(provider => providerModels(provider).map(model => ({ provider, model })));
  const supported = new Set(rows.filter(({ provider, model }) => matchesProtocol(provider, model.id)).map(row => row.model.id));
  return rows.filter(({ provider, model }) => !supported.has(model.id) || matchesProtocol(provider, model.id));
}

export function providerForSelectedModel(providers, preferredId, modelId) {
  const supports = p => matchesProtocol(p, modelId) && providerModels(p).some(model => model.id === modelId);
  const preferred = providers.find(p => p.id === preferredId);
  return { provider: supports(preferred) ? preferred : providers.find(supports),
    protocol: isClaudeModel(modelId) ? 'Anthropic Messages' : 'Responses / Chat Completions' };
}
