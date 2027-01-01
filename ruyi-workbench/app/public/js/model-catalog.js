'use strict';

// Discovery is shared by endpoint, while selection remains local to each setting/session.
const catalogs = new Map();
let published = 0;   // counts the changes of catalogs
const selects = new Map();
const providerKey = provider => JSON.stringify([provider?.id || '', String(provider?.baseUrl || '').replace(/\/+$/, ''), provider?.apiKey || '']);

export function mergeModels(...lists) {
  const rows = new Map();
  for (const list of lists) for (const value of Array.isArray(list) ? list : []) {
    const model = typeof value === 'string' ? { id: value, label: value } : value;
    const id = String(model?.id || '').trim();
    if (id) rows.set(id, { ...rows.get(id), ...model, id, label: model.label || rows.get(id)?.label || id });
  }
  return [...rows.values()];
}

export function providerModels(provider) {
  if (!provider) return [];
  const hidden = new Set(provider.hiddenModels || []);
  return mergeModels([provider.model, provider.subagentModel].filter(Boolean),
    catalogs.get(providerKey(provider)), provider.models)
    .filter(model => !hidden.has(model.id));
}

// The names a service offers, kept until one of its lists changes. The left column asks for them once per line, and a service can have hundreds.
const offers = new WeakMap(), NONE = Object.freeze({ labels: new Map(), names: new Set() });
function offerOf(provider) {
  if (!provider) return NONE;
  const now = [published, provider.id, provider.baseUrl, provider.apiKey, provider.model, provider.subagentModel, provider.models, provider.models?.length, provider.hiddenModels, provider.hiddenModels?.length];
  let offer = offers.get(provider);
  if (!offer || offer.now.some((value, i) => value !== now[i])) {
    const rows = providerModels(provider);
    offers.set(provider, offer = { now, labels: new Map(rows.map(m => [m.id, m.label])), names: new Set(rows.map(m => m.label)) });
  }
  return offer;
}

export const enabledServices = providers => providers.filter(p => p?.id && p.enabled !== false && p.id !== 'claude-cli' && !p.id.startsWith('toolbox-'));

// What tells two services of the same name apart: the host of their address (never the rest of it, an address can hold a password),
// or the id where the host is not there or is the same, too.
const plainName = provider => String(provider.label || provider.id).trim();
const hostOf = provider => { try { return new URL(provider.baseUrl).host; } catch { return ''; } };
function serviceMark(providers, provider) {
  const same = providers.filter(p => p && p.id !== provider.id && plainName(p) === plainName(provider)), host = same.length && hostOf(provider);
  return !same.length ? '' : host && !same.some(p => hostOf(p) === host) ? host : provider.id;
}

export function serviceName(providers, provider) {
  const mark = serviceMark(providers, provider);
  return mark ? `${plainName(provider)} (${mark})` : plainName(provider);
}

// The same for an answer that kept the name of its service: a name given since then does not replace it.
export function answeredBy(providers, providerId, kept = '') {
  const provider = (providers || []).find(p => p?.id === providerId);
  return provider && (!kept || kept === plainName(provider)) ? serviceName(providers, provider) : kept || providerId || '';
}

// Another window added, renamed or removed a service: the news (13r config.written) names them all, and this page reads its settings anew. Not at
// once, and only if it still holds other ones then: the answer to a change made here comes a moment after the news of it.
let askingAnew = 0;
export function followServices(config, rows, wait = 600) {
  const said = JSON.stringify((rows || []).map(row => [row[0], row.at(-1)]).sort());
  const stale = () => JSON.stringify((config().providers || []).map(one => [one.id, one.label || '']).sort()) !== said;
  clearTimeout(askingAnew);
  if (rows && stale()) askingAnew = setTimeout(() => { if (stale()) globalThis.dispatchEvent(new Event('ruyi:settings-refresh')); }, wait);
}

// Where there is little room. What does not fit gives up the name first, which both have, and never the very part that tells them apart.
export function shortServiceName(providers, provider, shorten) {
  const full = serviceName(providers, provider);
  if (shorten(full) === full || !serviceMark(providers, provider)) return shorten(full);
  const same = providers.filter(p => p && p.id !== provider.id && plainName(p) === plainName(provider));
  const clear = [p => serviceMark(providers, p), p => p.id].map(say => p => shorten(say(p))).find(say => !same.some(p => say(p) === say(provider)));
  return clear ? clear(provider) : provider.id;
}

// Pass only chat services. Never infer the owner of an old helper event from the current thread.
export function modelName(providers, route, fallback = '') {
  const services = enabledServices(providers);
  const provider = services.find(p => p.id === route.providerId);
  const id = route.model || provider?.model || '';
  const label = offerOf(provider).labels.get(id) || route.modelLabel || id || fallback;
  const service = provider ? serviceName(services, provider) : route.providerLabel || route.providerId || route.agentCliLabel || '';
  const ambiguous = Boolean(service && id && services.some(p => p.id !== route.providerId && offerOf(p).names.has(label)));
  const full = [label, (id || service !== label) && service, id && id !== label && id].filter(Boolean).join(' · ');
  const shortService = shorten => (provider ? shortServiceName(services, provider, shorten) : shorten(service));
  return { label, service, shortService, ambiguous, text: ambiguous ? label + ' · ' + service : label, full };
}

// A select value is local to the editor. Saved data keeps the two strings separate.
export function readServiceModel(value) {
  if (value?.startsWith('[')) {
    try {
      const [providerId, model] = JSON.parse(value);
      if (typeof model === 'string' && typeof providerId === 'string') return { providerId, model };
    } catch { /* older plain model id */ }
  }
  return { providerId: '', model: String(value || '').trim() };
}

export function fillServiceModels(select, providers, saved, empty, t) {
  const services = enabledServices(providers);
  const option = (value, label, title = label) => {
    const node = select.ownerDocument.createElement('option');
    node.value = value; node.textContent = label; node.title = title; node.setAttribute('aria-label', title);
    return node;
  };
  const selected = saved.model || saved.providerId ? JSON.stringify([saved.providerId || '', saved.model || '']) : '';
  const rows = [option('', empty)];
  let found = !selected;
  for (const provider of services) {
    const models = providerModels(provider);
    if (!models.length) continue;
    const group = select.ownerDocument.createElement('optgroup');
    group.label = serviceName(services, provider);
    for (const { id, label } of models) {
      const value = JSON.stringify([provider.id, id]);
      const text = label + ' · ' + group.label;
      group.appendChild(option(value, text, label === id ? text : text + ' · ' + id));
      if (value === selected) found = true;
    }
    rows.push(group);
  }
  if (!found) {
    const name = modelName(services, saved);
    rows.push(option(selected, saved.providerId ? name.full : t('modelMenu.followsService', { model: saved.model })));
  }
  select.replaceChildren(...rows);
  select.value = selected;
}

export function agentModels(type, fallback = []) {
  return catalogs.get('agent:' + type) || mergeModels(fallback);
}

export function refreshModelSelects() {
  for (const [select, options] of selects) {
    if (select.isConnected === false) { selects.delete(select); continue; }
    fillModelSelect(select, options, select.value);
    options.onRefresh?.();
  }
}

export function publishProviderModels(provider, models, peers = []) {
  const key = providerKey(provider);
  const fresh = mergeModels(providerModels(provider), models);
  catalogs.set(key, fresh); published += 1;
  for (const entry of new Set([provider, ...peers])) {
    if (entry && providerKey(entry) === key) {
      // Preserve capability annotations and unsaved edits on each local provider entry.
      entry.models = mergeModels(fresh, entry.models).filter(model => !(entry.hiddenModels || []).includes(model.id));
    }
  }
  refreshModelSelects();
}

export function publishAgentModels(type, models) {
  catalogs.set('agent:' + type, mergeModels(models));
  refreshModelSelects();
}

function fillModelSelect(select, options, value) {
  if (options.services) return fillServiceModels(select, options.services(), readServiceModel(value), options.emptyLabel(), options.t);
  const models = options.models ? options.models() : providerModels(options.provider?.());
  const selected = String(value || '');
  const empty = String(options.emptyValue || '');
  const rows = mergeModels(models);
  // Existing custom/saved IDs remain selectable; a refresh must never change a setting.
  if (selected && selected !== empty && !rows.some(model => model.id === selected)) rows.unshift({ id: selected, label: selected });
  const option = (id, label) => {
    const node = select.ownerDocument.createElement('option');
    node.value = id; node.textContent = label; return node;
  };
  select.replaceChildren(option(empty, typeof options.emptyLabel === 'function' ? options.emptyLabel() : (options.emptyLabel || '—')),
    ...rows.filter(model => model.id !== empty).map(model => option(model.id, options.labelOnly || model.label === model.id ? model.label : `${model.label} · ${model.id}`)));
  select.value = selected;
}

export function bindModelSelect(select, options = {}) {
  if (!select) return;
  selects.set(select, options);
  fillModelSelect(select, options, options.value ?? select.value);
}

// W6 设置重组：「模型分配」每一行左边那枚「服务商」下拉的【唯一】选项构建器（修前同一件事被写了四份：
// 基础页主端点、管家三枚、子代理、句尾改错）。右边那枚模型下拉仍是上面的 bindModelSelect。
//   providers  候选服务商（调用方按这一行的口径筛过：对话端点、非 toolbox- …）
//   follow     首项「跟随…」的文案（给了才有这一项，值恒为 ''）
//   lead       排在候选之前的固定项 [{ value, label }]（主模型那一行的命令行引擎）
//   value      落盘值；不在候选里又非空时补一条「保存的值」占位（savedLabel 给文案）—— 绝不静默改写用户的盘
export function fillProviderSelect(select, { providers = [], value = '', follow = null, lead = [], savedLabel = saved => saved } = {}) {
  if (!select) return;
  const doc = select.ownerDocument;
  const option = (id, label) => {
    const node = doc.createElement('option');
    node.value = id; node.textContent = label; return node;
  };
  const nodes = [];
  const known = new Set();
  if (follow != null) { nodes.push(option('', typeof follow === 'function' ? follow() : String(follow))); known.add(''); }
  for (const item of Array.isArray(lead) ? lead : []) {
    if (!item) continue;
    nodes.push(option(String(item.value), String(item.label)));
    known.add(String(item.value));
  }
  for (const provider of Array.isArray(providers) ? providers : []) {
    if (!provider || !provider.id || known.has(String(provider.id))) continue;
    nodes.push(option(String(provider.id), serviceName(providers, provider)));
    known.add(String(provider.id));
  }
  const saved = String(value || '');
  if (saved && !known.has(saved)) nodes.push(option(saved, savedLabel(saved)));
  select.replaceChildren(...nodes);
  select.value = saved;
  if (select.value !== saved && select.options.length) select.value = select.options[0].value;
}
