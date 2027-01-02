'use strict';

import { inferProviderApiStyleFromUrl, isProviderApiStyle, providerBaseIsLocalOrLan, stripProviderEndpointSuffix } from './provider-api-styles.js';
import { isLocalEndpointUrl, validateApiKeyShape, validateBaseUrlShape } from './onboarding-wizard.js';

// Read data only. Unknown words, two destinations or two keys require review before any test.
// Only field names from our own vocabulary can appear in a diagnostic.
const unquote = value => value.trim().replace(/^(["'])(.*)\1$/s, '$2');
const token = /^(?:(?:sk[-_]|gsk_|hf_|pplx-|r8_|gh[pousr]_|github_pat_|AIza[\w-]{29})[^\s"'<>]+|xai-[a-z\d]{20,}|[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i;
const modelName = /^[\p{L}\p{N}_.:/@+-]+$/u;
const BETWEEN = /[\s/?=&#:"'<>,;|，；、]/;
const keyLike = value => value.split(BETWEEN).some(part => token.test(part) || /^eyJ[\w-]+\.[\w-]+\.[\w-]+/i.test(part));
const plainObject = value => value && typeof value === 'object' && !Array.isArray(value);
const labelOf = name => name.trim().toLowerCase().replace(/[\s_-]/g, '').replace(/^(openai|anthropic|deepseek)/, '');
const labelGroups = {
  baseUrl: ['address', 'baseurl', 'apibase', 'apiurl', 'endpoint', 'url', '地址', '网址', '接口地址', 'api地址', '服务地址'],
  apiKey: ['apikey', 'key', 'token', '密钥', 'api密钥', '令牌'],
  model: ['model', 'modelid', 'modelname', '模型', '模型名', '模型名称'],
};
const headerLabel = /^(?:authorization|x-[\w-]+|content-type|api-key)$/i;
const knownLabels = new Set([...Object.values(labelGroups).flat(), 'apistyle', 'headers', 'extraheaders']);
const takeWord = raw => raw[0] === "'" ? unquote(raw) : unquote(raw).replace(/\\"/g, '"');
function isModelTag(value) {
  if (!modelName.test(value) || value.includes('://')) return false;
  const colon = value.indexOf(':');
  if (colon <= 0 || colon === value.length - 1) return false;
  const name = value.slice(0, colon);
  return !knownLabels.has(labelOf(name)) && !headerLabel.test(name);
}

// 「https://… sk-…」「网址：… 密钥：…」 Address and key are often sent on one line. Such a line is taken apart where its words end, and each part is then read like a line of its own.
// A label stays with what it names. What is not understood still asks for a look (review), and a word without a label is not put anywhere: on such a line nobody can tell what it is, and it may be a part of a key.
function apart(line) {
  const words = line.split(/\s+|[,;|，；、]\s*/).filter(Boolean), named = word => knownLabels.has(labelOf(word.replace(/[=：:]+$/, ''))) || headerLabel.test(word.replace(/[=：:]+$/, ''));
  const together = words.some(word => /(?:^|[=：:"'])https?:\/\//i.test(word)) || words.every(word => token.test(word));
  if (words.length < 2 || !together || /^[^=：:]+?\s*[=：:]\s*(?!\/\/)[^\s,;|，；、]+$/.test(line)) return [line];
  const parts = [];
  while (words.length) {
    let part = words.shift();
    if (/^(?:export|set)$/i.test(part) && words.length) part += ' ' + words.shift();
    if (!named(part) && words.length && !/[=：:]/.test(part) && named(part + ' ' + words[0])) part += ' ' + words.shift();
    if (named(part) && words.length) { if (!/[=：:]$/.test(part)) part += /^[=：:]/.test(words[0]) ? words.shift() : ':'; if (/[=：:]$/.test(part) && words.length) part += words.shift(); }
    if (/(?:^|[=：:]\s*)(?:Bearer|Basic|Token)$/i.test(part) && words.length) part += ' ' + words.shift();
    parts.push(part);
  }
  return parts;
}

function safeModel(p, id) {
  if (typeof id !== 'string' || id.length > 120 || !modelName.test(id) || keyLike(id) || containsSecret(p, id)) return false;
  return !/^[\da-f]{16,}$/i.test(id) && !id.split(/[-.:/@+]/).some(part => part.length >= 24 && /\d/.test(part) && /[a-z]/i.test(part));
}

// Give each property a distinct index until its containing object can check for conflicts.
function serviceJson(text) {
  const names = [];
  const numbered = text.replace(/"(?:[^"\\]|\\.)*"(\s*:)?/g, (word, colon) => {
    if (!colon) return word;
    names.push(JSON.parse(word.slice(0, -colon.length)));
    return '"' + (names.length - 1) + '":';
  });
  return JSON.parse(numbered, (_, value) => {
    if (!plainObject(value)) return value;
    const entries = new Map();
    for (const [index, item] of Object.entries(value)) {
      const name = names[index];
      // An invalid value makes the field require review while keeping unrelated fields editable.
      entries.set(name, entries.has(name) && entries.get(name) !== item ? null : item);
    }
    return Object.fromEntries(entries);
  });
}

function readCurl(text, put, header, review) {
  const words = text.replace(/(?:\\|\^|\x60)\s*\r?\n/g, ' ').match(/"(?:\\.|[^"\\])*"|'[^']*'|[^\s]+/g) || [];
  let index = 0;
  const take = () => takeWord(words[index++] || '');
  take();
  while (index < words.length) {
    const word = take();
    if (/^https?:\/\//i.test(word)) put('baseUrl', word);
    else if (word === '--url') put('baseUrl', take());
    else if (word === '-H' || word === '--header') {
      const pair = take().match(/^([^:]+):\s*(.+)$/);
      if (pair) header(pair[1], pair[2]); else review();
    } else if (['-d', '--data', '--data-raw', '--data-binary', '--json'].includes(word)) {
      try {
        const data = JSON.parse(take());
        if (data.model) put('model', data.model);
        if (Object.keys(data).some(key => !['model', 'messages', 'stream', 'input'].includes(key))) review();
      } catch { review(); }
    } else if (['-k', '--insecure', '--proxy-insecure'].includes(word)) review(word);
    else if (['-x', '--proxy', '--preproxy', '--noproxy', '--proxy-user', '--proxy-header', '--cacert', '--capath', '--cert', '-E', '--key', '--resolve', '--connect-to'].includes(word)) {
      review(word); take();
    } else if (['--max-time', '--connect-timeout', '-m'].includes(word)) {
      const seconds = take();
      review(/^\d{1,4}(?:\.\d{1,3})?$/.test(seconds) ? word + ' ' + seconds : word);
    } else if (word === '-X' || word === '--request') {
      if (take().toUpperCase() !== 'POST') review();
    } else if (!['-s', '-S', '-sS', '--silent', '--show-error'].includes(word)) review();
  }
}

export function readService(source) {
  const text = String(source || '').trim(), fields = {}, headers = new Map(), connection = {};
  let uncertain = false;
  const unused = new Set();
  const review = option => { uncertain = true; if (option && unused.size < 5) unused.add(option); };
  function put(key, raw) {
    if (typeof raw !== 'string' || !raw.trim()) return review();
    const value = unquote(raw);
    if (!value || /[\r\n$<>]|••••/.test(value)) return review();
    if (key === 'apiKey' && value.split(BETWEEN).filter(part => token.test(part)).length > 1) { fields[key] = ''; return review(); }   // two keys in one: nobody can tell which
    if (Object.hasOwn(fields, key) && fields[key] !== value) { fields[key] = ''; return review(); }
    fields[key] = value;
  }
  function header(rawName, value) {
    const name = rawName.trim(), lower = name.toLowerCase();
    if (typeof value !== 'string' || !value.trim() || /[\r\n$<>]/.test(value)) return review();
    if (lower === 'content-type' && /^application\/json\b/i.test(value)) return;
    const basic = lower === 'authorization' && /^Basic\s+[a-z\d+/]+=*$/i.test(value);
    if (lower === 'authorization' && headers.has(lower)) return review();
    if (!basic && ['authorization', 'api-key', 'x-api-key'].includes(lower)) {
      const bearer = lower === 'authorization' && /^Bearer\s+/i.test(value);
      const auth = bearer ? 'bearer' : lower === 'authorization' ? 'header' : lower;
      if (connection.auth && connection.auth !== auth) return review();
      connection.auth = auth;
      if (auth === 'header') connection.authHeader = name;
      put('apiKey', bearer ? value.replace(/^Bearer\s+/i, '') : value);
    } else {
      if (!/^[\w.-]+$/.test(name) || keyLike(name) || headers.has(lower)) return review();
      headers.set(lower, [name, value]);
    }
  }
  function pair(name, value) {
    const label = labelOf(name);
    if (labelGroups.baseUrl.includes(label)) put('baseUrl', value);
    else if (/^api-key$/i.test(name)) header(name, value);
    else if (labelGroups.apiKey.includes(label)) put('apiKey', value);
    else if (label === 'apistyle' && isProviderApiStyle(value)) put('apiStyle', value);
    else if (labelGroups.model.includes(label)) put('model', value);
    else if (['headers', 'extraheaders'].includes(label) && plainObject(value)) Object.entries(value).forEach(entry => header(...entry));
    else if (headerLabel.test(name)) header(name, value);
    else review();
  }
  if (/^curl(?:\.exe)?\s/i.test(text)) readCurl(text, put, header, review);
  else if (text.startsWith('{')) {
    try { Object.entries(serviceJson(text)).forEach(entry => pair(...entry)); } catch { review(); }
  } else {
    for (const [line, alone] of text.split(/\r?\n/).map(s => s.trim()).filter(Boolean).flatMap(one => { const parts = apart(one); return parts.map(part => [part, parts.length === 1]); })) {
      const value = unquote(line), match = line.match(/^(?:export\s+|set\s+)?([^=：:]+?)\s*[=：:]\s*(.+)$/i);
      if (/^https?:\/\//i.test(value)) put('baseUrl', value);
      else if (token.test(value)) put('apiKey', value);
      else if (/^Bearer\s+\S+$/i.test(value)) header('Authorization', value);
      else if (match && !isModelTag(value)) pair(match[1], unquote(match[2]));
      else if (/[a-z]/i.test(value) && /[.\d-]/.test(value) && safeModel({}, value) && alone) put('model', value);
      else review();
    }
  }
  const draft = { baseUrl: '', apiKey: fields.apiKey || '', model: '', connection, extraHeaders: Object.fromEntries(headers.values()) };
  if (headers.size) connection.plainHeaders = [];
  if (headers.has('authorization') && draft.apiKey && !['api-key', 'x-api-key'].includes(connection.auth)) review();
  if (fields.baseUrl) {
    const address = splitAddress(fields.baseUrl);
    if (address) {
      draft.baseUrl = address.baseUrl;
      if (address.query.length) connection.query = address.query;
      if (address.exact) connection.exact = true;
      const style = fields.apiStyle || inferProviderApiStyleFromUrl(draft.baseUrl);
      if (style) draft.apiStyle = style;
    } else review();
  }
  if (fields.model && safeModel(draft, fields.model)) draft.model = fields.model;
  else if (fields.model) review();
  if (addressContainsSecret(draft, draft.baseUrl)) { draft.baseUrl = ''; review(); }
  for (const name of Object.keys(draft.extraHeaders)) {
    if (containsSecret(draft, name)) { delete draft.extraHeaders[name]; review(); }
  }
  if (connection.query?.some(row => containsSecret(draft, row.name))) { delete connection.query; review(); }
  return { draft, unused: [...unused], issue: serviceIssue(draft) || (fields.model?.length > 120 ? 'model' : uncertain || !text ? 'review' : '') };
}

export function splitAddress(value) {
  try {
    const raw = value.replace(/#$/, '');
    if (!validateBaseUrlShape(raw).ok || /[\\#]/.test(raw)) return null;
    const url = new URL(raw), baseUrl = raw.split('?')[0];
    if (url.username || url.password || keyLike(decodeURIComponent(baseUrl))) return null;
    const query = [...url.searchParams].map(([name, data]) => ({ name, value: data }));
    if (query.some(row => !row.name.trim() || keyLike(row.name))) return null;
    return { baseUrl, query, exact: raw !== value || stripProviderEndpointSuffix(baseUrl) !== baseUrl.replace(/\/+$/, '') };
  } catch { return null; }
}

export function serviceTarget(p) {
  const address = splitAddress(p.baseUrl);
  if (!address || addressContainsSecret(p, address.baseUrl)) return null;
  const url = new URL(address.baseUrl), key = p.connection?.auth === 'none' ? '' : p.apiKey;
  const vendor = /^sk-ant-/.test(key) ? 'api.anthropic.com' : /^sk-(?:proj|svcacct)-/.test(key) ? 'api.openai.com' : '';
  const secret = !!(key || Object.keys(p.extraHeaders || {}).length || p.connection?.query?.some(row => !row.plain));
  const insecure = secret && url.protocol === 'http:' && !providerBaseIsLocalOrLan(url.href);
  return { host: url.host, origin: url.origin, secret, insecure, mismatch: !!vendor && url.hostname !== vendor };
}

// A protocol header can match the fixed endpoint suffix, e.g. X-Mode: chat and /chat/completions.
function addressContainsSecret(p, url) {
  if (!containsSecret(p, url)) return false;
  const style = inferProviderApiStyleFromUrl(url);
  if (!style || stripProviderEndpointSuffix(url).includes(style)) return true;
  const extraHeaders = Object.fromEntries(Object.entries(p.extraHeaders || {}).filter(([, value]) => value !== style));
  return containsSecret({ ...p, extraHeaders }, url);
}

export function containsSecret(p, text) {
  if (!text) return false;
  const plain = new Set((p.connection?.plainHeaders || []).map(name => name.toLowerCase()));
  const values = [p.apiKey, ...Object.entries(p.extraHeaders || {}).filter(([name]) => !plain.has(name.toLowerCase())).map(([, value]) => value),
    ...(p.connection?.query || []).filter(row => !row.plain).map(row => row.value)];
  const secrets = values.flatMap(value => [value, /^(?:Bearer|Basic|Token)\s+(.+)$/i.exec(value)?.[1]])
    .filter(value => value?.length >= 4).flatMap(value => [value, encodeURIComponent(value.toWellFormed())]);
  const echoed = data => typeof data === 'string' ? secrets.some(value => data.includes(value))
    : data && typeof data === 'object' && Object.values(data).some(echoed);
  return echoed(text);
}

export function serviceIssue(p, requireKey = true) {
  const address = splitAddress(p.baseUrl);
  if (!address || p.baseUrl.length > 400 || addressContainsSecret(p, address.baseUrl) || p.baseUrl.includes('?')) return 'address';
  if ([...(p.extraBaseUrls || []), p.audioBaseUrl].filter(Boolean).some(url => url.length > 400 || !splitAddress(url) || url.includes('?') || addressContainsSecret(p, url))) return 'address';
  if ((p.model && !safeModel(p, p.model)) || p.models?.some(row => !safeModel(p, row.id))) return 'model';
  if (p.apiKey && [p.label, p.connection?.authHeader, ...Object.keys(p.extraHeaders || {}), ...(p.connection?.query || []).map(row => row.name)]
    .some(value => value?.includes(p.apiKey))) return 'review';
  const optional = !requireKey || p.connection?.auth === 'none' || isLocalEndpointUrl(p.baseUrl) || !!Object.keys(p.extraHeaders || {}).length ||
    p.connection?.query?.some(row => /key|token|auth|sig/i.test(row.name));
  const check = validateApiKeyShape('', p.connection?.auth === 'none' ? '' : p.apiKey, optional);
  return check.ok ? '' : check.code;
}

// A list is useful for choosing a model, never evidence of an answer. single keeps the probe on the chosen protocol.
export async function askFirstService(p, send, otherPlaces = false, secrets = p) {
  const probe = completionOnly => send({ provider: p, single: true, sample: true, otherPlaces, completionOnly });
  let result = await probe(false);
  const models = (result.models || []).filter(row => safeModel(secrets, row?.id) && !containsSecret(secrets, row) && !keyLike(row.label || ''));
  if (!p.model && result.ok && !result.answered && result.models?.length) {
    if (!models.length) return { ok: false, code: 'provider.test_needs_model' };
    p.model = models[0].id;
    result = await probe(true);
  }
  if (!p.model && result.ok && result.answered && safeModel(secrets, result.model)) p.model = result.model;
  const sample = typeof result.sample === 'string' && !containsSecret(secrets, result.sample) && !keyLike(result.sample) ? result.sample : '';
  return { ...result, models, sample };
}
