'use strict';
// How 3.3 built the address and the headers of a request, copied from release/3.4-check b553243c3 and not touched since. Only for
// the comparison in unit/provider-request-differential.test.js: a service that sets nothing new must send the same bytes.
const ANTHROPIC_API_VERSION = '2023-06-01';
const ANTHROPIC_BETA_THINKING_BINDING = 'thinking-binding-controls-2026-08-01';
const ANTHROPIC_BETA_FALLBACK = 'server-side-fallback-2026-07-01';
const ANTHROPIC_AUTH_MODES = new Set(['x-api-key', 'bearer']);
const ANTHROPIC_FALLBACK_MODES = new Set(['off']);
function providerBaseWithV1(baseUrl) {
  const b = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!b) return '';
  // Google 的 OpenAI 兼容地址不以 /vN 结尾(…/v1beta/openai、Vertex 的 …/endpoints/openapi):修前后面被多拼一段 /v1,每个请求都是 404。
  if (/^https:\/\/generativelanguage\.googleapis\.com(?:\/v1(?:beta)?)?$/i.test(b)) return 'https://generativelanguage.googleapis.com/v1beta/openai';
  if (/\/v\d+(?:(?:alpha|beta)\d*)?(?:\/openai|\/projects\/.+\/endpoints\/[^/]+)?$/i.test(b)) return b;
  return b + '/v1';
}
function providerResponsesBase(baseUrl) {
  const b = String(baseUrl || '').trim().replace(/\/+$/, '');
  return /^https?:\/\/api\.openai\.com$/i.test(b) ? b + '/v1' : b;
}
function providerApiBase(baseUrl, responses) {
  return responses ? providerResponsesBase(baseUrl) : providerBaseWithV1(baseUrl);
}
function providerCompletionUrl(baseUrl, responses) {
  const base = providerApiBase(baseUrl, responses);
  return base ? base + (responses ? '/responses' : '/chat/completions') : '';
}
function providerRequestHeaders(provider) {
  const headers = { 'content-type': 'application/json' };
  const key = String((provider && provider.apiKey) || '').trim();
  if (key) headers['authorization'] = 'Bearer ' + key;
  if (provider && provider.extraHeaders) Object.assign(headers, provider.extraHeaders);
  return headers;
}
function providerWireModelsUrl(baseUrl) {
  const base = providerBaseWithV1(baseUrl);
  return base ? base + '/models' : '';
}
function normalizeAnthropicAuth(value) {
  return typeof value === 'string' && ANTHROPIC_AUTH_MODES.has(value) ? value : '';
}
function normalizeAnthropicFallbacks(value) {
  return typeof value === 'string' && ANTHROPIC_FALLBACK_MODES.has(value) ? value : '';
}
function anthropicOfficialHost(baseUrl) {
  const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/?#]*@)?([^:/?#]+)/i.exec(String(baseUrl || '').trim());
  return Boolean(m && m[1].toLowerCase() === 'api.anthropic.com');
}
function anthropicBaseUrl(baseUrl) {
  return String(baseUrl || '').trim().replace(/\/+$/, '').replace(/(?:\/v\d+)?\/messages$/i, '');
}
function anthropicApiBase(baseUrl) {
  return providerBaseWithV1(anthropicBaseUrl(baseUrl));
}
function anthropicMessagesUrl(baseUrl) {
  const base = anthropicApiBase(baseUrl);
  return base ? base + '/messages' : '';
}
function anthropicModelsUrl(baseUrl) {
  const base = anthropicApiBase(baseUrl);
  return base ? base + '/models' : '';
}
function anthropicModelTraits(model) {
  const m = /(?:^|[^a-z])claude-(opus|sonnet|fable|mythos|haiku)-(\d{1,2})(?:[-.](\d{1,2}))?(?![\d])/i.exec(String(model || ''));
  if (!m) return { claude: false, adaptive: false, noSampling: false, off: 'disabled', offHighest: false, fallbacks: false, effort: false };
  const family = m[1].toLowerCase();
  const version = Number(m[2]) + (m[3] != null ? Number(m[3]) / 10 : 0);
  const atLeast = v => version >= v - 1e-9;
  const is = v => Math.abs(version - v) < 1e-9;
  const frontier = family === 'fable' || family === 'mythos';
  const off = family === 'sonnet' && is(5.5) ? 'between_tools'
    : ((family === 'opus' || family === 'sonnet') && is(5)) || (family === 'haiku' && atLeast(5)) ? 'disabled' : '';
  return {
    claude: true,
    adaptive: frontier || (family === 'haiku' ? atLeast(5) : atLeast(4.6)),
    noSampling: frontier || (family === 'opus' && atLeast(4.7)) || (family === 'sonnet' && atLeast(5)) || (family === 'haiku' && atLeast(5)),
    off, offHighest: Boolean(off) && !(family === 'sonnet' && is(5)),
    fallbacks: (family === 'opus' && atLeast(5)) || (family === 'sonnet' && atLeast(5.5)) || family === 'fable' || (family === 'mythos' && atLeast(5.1)),
    effort: frontier || (family === 'opus' && atLeast(4.5)) || (family === 'sonnet' && atLeast(4.6)) || (family === 'haiku' && atLeast(5)),
  };
}
function anthropicOfficialFeatures(provider, model) {
  const official = anthropicOfficialHost(provider && provider.baseUrl);
  const traits = anthropicModelTraits(model);
  return {
    thinkingBinding: official && traits.adaptive,
    fallbacks: official && traits.fallbacks && normalizeAnthropicFallbacks(provider && provider.anthropicFallbacks) !== 'off',
  };
}
function anthropicRequestHeaders(provider, opts) {
  const headers = { 'content-type': 'application/json', 'anthropic-version': ANTHROPIC_API_VERSION };
  const key = String((provider && provider.apiKey) || '').trim();
  if (key) {
    const mode = normalizeAnthropicAuth(provider && provider.anthropicAuth);
    const official = anthropicOfficialHost(provider && provider.baseUrl);
    if (mode !== 'bearer') headers['x-api-key'] = key;
    if (mode === 'bearer' || (!mode && !official)) headers['authorization'] = 'Bearer ' + key;
  }
  const features = anthropicOfficialFeatures(provider, opts && opts.model);
  const betas = [features.thinkingBinding ? ANTHROPIC_BETA_THINKING_BINDING : '', features.fallbacks ? ANTHROPIC_BETA_FALLBACK : ''].filter(Boolean);
  if (betas.length) headers['anthropic-beta'] = betas.join(',');
  if (provider && provider.extraHeaders) Object.assign(headers, provider.extraHeaders);
  return headers;
}
// 05 transcribeAudioViaProvider and 11e request().
function speechHeaders(provider) {
  const headers = { ...(provider.extraHeaders || {}) };
  if (provider.apiKey) headers.authorization = `Bearer ${provider.apiKey}`;
  return headers;
}
function mediaHeaders(provider, { sound = false, isGoogle = false } = {}) {
  const headers = new Headers(provider.extraHeaders || {});
  const key = String(provider.apiKey || '').trim();
  if (key) {
    if (sound) headers.set('xi-api-key', key);
    else if (isGoogle) headers.set('x-goog-api-key', key);
    else if (!headers.has('authorization')) headers.set('authorization', 'Bearer ' + key);
  }
  return headers;
}
module.exports = {
  providerBaseWithV1, speechHeaders, mediaHeaders,
  chat: { completionUrl: url => providerCompletionUrl(url, false), modelsUrl: providerWireModelsUrl, endpointBase: url => providerApiBase(url, false), requestHeaders: providerRequestHeaders },
  responses: { completionUrl: url => providerCompletionUrl(url, true), modelsUrl: providerWireModelsUrl, endpointBase: url => providerApiBase(url, true), requestHeaders: providerRequestHeaders },
  anthropic: { completionUrl: anthropicMessagesUrl, modelsUrl: anthropicModelsUrl, endpointBase: anthropicApiBase, requestHeaders: anthropicRequestHeaders },
};
