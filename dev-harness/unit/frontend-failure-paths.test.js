#!/usr/bin/env node
'use strict';

// 前端 bug 扫查第二批（frontend2）：失败路径、后发先至、「整片重建」与几处边界读数。
// 这些错误平时看不见 —— 服务端不失败、请求不乱序、数字不恰好落在 999,5xx —— 所以用一个极小的假 DOM
// 把【真的】模块工厂跑起来，按用户看得到的结果断言（弹层还在不在、输入框里是什么、列表是谁的数据），
// 不读源码。只有两三处本来就是结构性的判据（某段处理器里的一个标识符、全目录零「无语言参数的
// toLocale*String()」）才切源码，切法用 lib/source-slice.js。
//
//   ① 记忆编辑：保存失败（{ok:false} 或抛错）弹层不关、正文还在、「保存」可以再点；
//   ② 会话改名：patchSession 失败时浮层留着、报原因；置顶失败有人接（不再是未处理的 rejection）；
//   ③ 工作流监控的「调整方向」发送失败，回填的是用户敲的那句话（修前回填的是 i18n 函数 t 本身）；
//   ④ 删模型行：saveConfigPartial 返回 false（它不抛）时撤回乐观更新、不报「已删除」；
//   ⑤ 工作流编辑器「保存」「保存并运行」在飞时锁住（连点不会起两个 run）；
//   ⑥ 运行监控：数据没变不重建（焦点与按钮节点保住，只刷时长读数）；列表不在屏上时轮询这一拍跳过；
//      没有译文的状态退回原值，不上屏 `[workflow.node.status.xxx]`；
//   ⑦ 用量看板：切范围时旧响应后到不覆盖；首载失败不记成「已加载」（再打开会重拉）；
//   ⑧ MCP 运维列表：旧的那一发后到不覆盖新的；
//   ⑨ 设置 → 工作区：删掉唯一一行能真删掉（主工作区框跟着清空）；
//   ⑩ i18n：连着两次 setLocale，最新那一次说了算；hasTranslation；
//   ⑪ 大编辑器的「有没存的改动」确认（modal.js dirty 口）；
//   ⑫ 读数：fmtTokens / ctxLenBadge 不出「1000K」；等待时限的复数；时间与千分位跟界面语言走；
//   ⑬ 批量记忆候选卡（61 号文 C3）：一张卡逐条勾选，保存只送勾上的下标；失败卡片与勾选都在、按钮还给用户；成功才收卡。
//   ⑭ 首页任务卡（3.1）：清单不等冷能力探测，能力没定的卡先画成「正在检测」（可点、不灰）；隔一会儿再取，定了就停、有界；
//      重取时卡片没变不动 DOM、变了只换任务卡那一段；显式刷新重置，旧回包不覆盖新的。
//   ⑮ 「接着做 / 继续」三枚按钮：托盘里等着的附件留在原处（经 app.js 真的递出去的那只函数、真的 sendPrompt）；
//   ⑯ 批量弹窗里删掉眼前的线程：与左栏单删同一声「没了」，之后打的字跟着进下一条线程。
//   ⑮ 存为记忆：起草那几秒里换了线程，存下的还是按下那一刻的项目；
//   ⑯ 右栏「改动」：撤销整轮先问；对比说出真的行数、还有几行没画；
//   ⑰ 提问与权限：两个「不再问我」说到做到、联网请求看得见发什么、Esc 不误停回合、焦点回输入框、录音时不弹。

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { bracedBlock, functionBlock, sliceBlock } = require('../lib/source-slice');
const { appWiring } = require('../lib/app-wiring');
const { fixture: chatRuntime } = require('../lib/composer-race-fixture');

const PUBLIC = path.resolve(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public');
const JS = path.join(PUBLIC, 'js');
const readJs = name => fs.readFileSync(path.join(JS, name), 'utf8');
const load = name => import(pathToFileURL(path.join(JS, name)).href);

// ── 极小假 DOM ────────────────────────────────────────────────────────────────────────────────
// 只实现被测模块真的用到的那几件事；选择器支持「标签 / #id / .类 / [属性] / [属性="值"] / :not(…)」的复合，
// 以及后代（空格）与子代（>）两种组合 —— 不认识的选择器一律「不命中」，不抛。
const SELECTOR_CACHE = new Map();
function splitTopLevel(text, sep) {
  const out = []; let depth = 0, quote = '', cur = '';
  for (const ch of text) {
    if (quote) { cur += ch; if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') depth += 1;
    if (ch === ')' || ch === ']') depth -= 1;
    if (depth === 0 && sep(ch)) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}
function parseCompound(text) {
  const parts = { tag: '', id: '', classes: [], attrs: [], nots: [] };
  let rest = text.trim();
  const take = re => { const m = rest.match(re); if (m) rest = rest.slice(m[0].length); return m; };
  let m = take(/^[a-zA-Z*][\w-]*/); if (m && m[0] !== '*') parts.tag = m[0].toUpperCase();
  while (rest) {
    if ((m = take(/^#([\w-]+)/))) parts.id = m[1];
    else if ((m = take(/^\.([\w-]+)/))) parts.classes.push(m[1]);
    else if ((m = take(/^\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([\w-]+)))?\]/))) parts.attrs.push([m[1], m[2] ?? m[3] ?? m[4]]);
    else if ((m = take(/^:not\(([^()]*)\)/))) parts.nots.push(parseCompound(m[1]));
    else return null;
  }
  return parts;
}
function parseSelector(selector) {
  if (SELECTOR_CACHE.has(selector)) return SELECTOR_CACHE.get(selector);
  const list = splitTopLevel(selector, ch => ch === ',').map(one => {
    const tokens = one.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/).filter(Boolean);
    const chain = [];
    let combinator = ' ';
    for (const token of tokens) {
      if (token === '>') { combinator = '>'; continue; }
      const compound = parseCompound(token);
      if (!compound) return null;
      chain.push({ compound, combinator });
      combinator = ' ';
    }
    return chain;
  });
  SELECTOR_CACHE.set(selector, list);
  return list;
}
function matchCompound(node, c) {
  if (!node || node.nodeType !== 1) return false;
  if (c.tag && node.tagName !== c.tag) return false;
  if (c.id && node.id !== c.id) return false;
  for (const cls of c.classes) if (!node.classList.contains(cls)) return false;
  for (const [name, value] of c.attrs) {
    const actual = node.getAttribute(name);
    if (actual == null) return false;
    if (value !== undefined && actual !== value) return false;
  }
  for (const not of c.nots) if (matchCompound(node, not)) return false;
  return true;
}
function matchChain(node, chain, index = chain.length - 1) {
  if (!matchCompound(node, chain[index].compound)) return false;
  if (index === 0) return true;
  if (chain[index].combinator === '>') return matchChain(node.parentNode, chain, index - 1);
  for (let up = node.parentNode; up; up = up.parentNode) if (matchChain(up, chain, index - 1)) return true;
  return false;
}
function matches(node, selector) {
  return parseSelector(selector).some(chain => chain && chain.length && matchChain(node, chain));
}

const BOOL_ATTRS = new Set(['disabled', 'hidden', 'open', 'checked', 'selected']);
function makeDocument() {
  const document = { activeElement: null, hidden: false, listeners: {} };
  class Node {
    constructor(tag, nodeType = 1) {
      this.nodeType = nodeType;
      this.tagName = String(tag).toUpperCase();
      this.childNodes = [];
      this.parentNode = null;
      this.ownerDocument = document;
      this.listeners = {};
      this.attrs = {};
      this.dataset = {};
      this.style = { getPropertyValue: k => this.style[k] || '', setProperty: (k, v) => { this.style[k] = v; }, removeProperty: k => { delete this.style[k]; } };
      this._text = '';
      this.value = '';
      this.rects = null; // 测试可设：getClientRects() 的返回
      const self = this;
      this.classList = {
        _set: () => new Set(String(self.className || '').split(/\s+/).filter(Boolean)),
        contains(c) { return this._set().has(c); },
        add(...cs) { const s = this._set(); cs.forEach(c => s.add(c)); self.className = [...s].join(' '); },
        remove(...cs) { const s = this._set(); cs.forEach(c => s.delete(c)); self.className = [...s].join(' '); },
        toggle(c, force) { const on = force === undefined ? !this.contains(c) : !!force; if (on) this.add(c); else this.remove(c); return on; },
      };
      this.className = '';
      for (const flag of BOOL_ATTRS) this[flag] = false;
    }
    get children() { return this.childNodes.filter(n => n.nodeType === 1); }
    get firstChild() { return this.childNodes[0] || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get childElementCount() { return this.children.length; }
    get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === document.documentElement; }
    get textContent() { return this.nodeType === 3 ? this._text : this.childNodes.length ? this.childNodes.map(n => n.textContent).join('') : this._text; }
    set textContent(v) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; this._text = v == null ? '' : String(v); }
    set innerHTML(v) { this.textContent = ''; }
    get innerHTML() { return ''; }
    get offsetParent() { return this.isConnected ? this.parentNode : null; }
    checkVisibility() { return this.isConnected && !this.closest('[hidden], .hidden'); }
    get offsetWidth() { return 0; }
    get offsetHeight() { return 0; }
    get options() { return this.querySelectorAll('option'); }
    get selectedOptions() { return this.options.filter(o => o.selected); }
    getClientRects() { return this.rects || []; }
    getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
    setAttribute(name, value) {
      const key = String(name);
      if (key === 'class') { this.className = String(value); return; }
      if (key === 'id') { this.id = String(value); return; }
      if (key.startsWith('data-')) this.dataset[key.slice(5).replace(/-([a-z])/g, (m, c) => c.toUpperCase())] = String(value);
      if (BOOL_ATTRS.has(key)) this[key] = true;
      this.attrs[key] = String(value);
    }
    getAttribute(name) {
      const key = String(name);
      if (key === 'class') return this.className || null;
      if (key === 'id') return this.id || null;
      if (BOOL_ATTRS.has(key)) return this[key] ? '' : null;
      if (key === 'type' && this.type) return this.type;
      if (key.startsWith('data-')) { const d = this.dataset[key.slice(5).replace(/-([a-z])/g, (m, c) => c.toUpperCase())]; if (d !== undefined) return d; }
      return Object.prototype.hasOwnProperty.call(this.attrs, key) ? this.attrs[key] : null;
    }
    hasAttribute(name) { return this.getAttribute(name) != null; }
    removeAttribute(name) { delete this.attrs[String(name)]; if (BOOL_ATTRS.has(name)) this[name] = false; }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this; this.childNodes.push(child); return child;
    }
    append(...kids) { for (const k of kids) this.appendChild(typeof k === 'string' ? document.createTextNode(k) : k); }
    prepend(...kids) { for (const k of kids.reverse()) this.insertBefore(typeof k === 'string' ? document.createTextNode(k) : k, this.firstChild); }
    replaceChildren(...kids) { this.textContent = ''; this.append(...kids); }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentNode) child.parentNode.removeChild(child);
      const at = this.childNodes.indexOf(ref);
      child.parentNode = this; this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, child); return child;
    }
    removeChild(child) { const at = this.childNodes.indexOf(child); if (at >= 0) this.childNodes.splice(at, 1); child.parentNode = null; return child; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    before(...kids) { for (const k of kids) this.parentNode.insertBefore(k, this); }
    after(...kids) { const next = this.parentNode.childNodes[this.parentNode.childNodes.indexOf(this) + 1] || null; for (const k of kids) this.parentNode.insertBefore(k, next); }
    contains(other) { for (let n = other; n; n = n.parentNode) if (n === this) return true; return false; }
    matches(selector) { return matches(this, selector); }
    closest(selector) { for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (matches(n, selector)) return n; return null; }
    querySelectorAll(selector) {
      if (selector.includes(':scope')) {
        this.dataset.fakeScope = '1';
        try { return this.querySelectorAll(selector.replaceAll(':scope', '[data-fake-scope]')); } finally { delete this.dataset.fakeScope; }
      }
      const out = [];
      const walk = node => { for (const c of node.childNodes) { if (c.nodeType === 1) { if (matches(c, selector)) out.push(c); walk(c); } } };
      walk(this);
      return out;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn); }
    dispatchEvent(event) {
      if (!event.target) event.target = this;
      event.currentTarget = this;
      for (const fn of [...(this.listeners[event.type] || [])]) fn.call(this, event);
      const handler = this['on' + event.type];
      if (typeof handler === 'function') handler.call(this, event);
      if (event.bubbles && !event._stop && this.parentNode) this.parentNode.dispatchEvent(event);
      return true;
    }
    click() { return this.dispatchEvent(fakeEvent('click', { bubbles: true })); }
    focus() { document.activeElement = this; }
    blur() { if (document.activeElement === this) document.activeElement = null; }
    select() {}
    scrollIntoView() {}
    setPointerCapture() {}
  }
  document.createElement = tag => new Node(tag);
  document.createElementNS = (ns, tag) => new Node(tag);
  document.createTextNode = text => { const n = new Node('#text', 3); n._text = String(text); return n; };
  document.createDocumentFragment = () => new Node('#fragment', 11);
  document.documentElement = new Node('html');
  document.documentElement.lang = '';
  document.body = new Node('body');
  document.documentElement.appendChild(document.body);
  document.getElementById = id => document.documentElement.querySelector('#' + id);
  document.querySelector = s => document.documentElement.querySelector(s);
  document.querySelectorAll = s => document.documentElement.querySelectorAll(s);
  document.addEventListener = (type, fn) => { (document.listeners[type] = document.listeners[type] || []).push(fn); };
  document.dispatchEvent = event => { for (const fn of [...(document.listeners[event.type] || [])]) fn.call(document, event); return true; };
  document.removeEventListener = (type, fn) => { document.listeners[type] = (document.listeners[type] || []).filter(f => f !== fn); };
  // 测试便利：按 id 挂一个元素到 body
  document.mount = (tag, id, cls = '') => { const n = new Node(tag); n.id = id; n.className = cls; document.body.appendChild(n); return n; };
  return document;
}
function fakeEvent(type, extra = {}) {
  return { type, bubbles: false, preventDefault() {}, stopPropagation() { this._stop = true; }, ...extra };
}

// ── 全局：window/document/fetch/存储，一次装好（ES 模块在本进程里只求值一次）─────────────────────
const document = makeDocument();
globalThis.document = document;
globalThis.window = globalThis;
const windowListeners = {};
globalThis.addEventListener = (type, fn) => { (windowListeners[type] = windowListeners[type] || []).push(fn); };
globalThis.removeEventListener = (type, fn) => { windowListeners[type] = (windowListeners[type] || []).filter(f => f !== fn); };
globalThis.dispatchEvent = event => { for (const fn of windowListeners[event.type] || []) fn(event); return true; };
globalThis.CustomEvent = class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
const memoryStore = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
globalThis.localStorage = memoryStore();
globalThis.sessionStorage = memoryStore();
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.requestAnimationFrame = fn => setTimeout(fn, 0);
globalThis.cancelAnimationFrame = id => clearTimeout(id);
globalThis.CSS = { escape: s => String(s) };
globalThis.innerHeight = 800; globalThis.innerWidth = 1280;
let confirmAnswer = true;
const confirmCalls = [];
globalThis.confirm = message => { confirmCalls.push(message); return confirmAnswer; };
document.mount('div', 'toastTray');

// fetch 路由：locales/*.json 从盘上读；/api/* 交给当前测试装的 handler（可返回 promise 控制先后）。
let apiHandler = () => ({ ok: true });
const apiCalls = [];
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const localeGates = new Map(); // locale -> deferred（设了就等它放行）
globalThis.fetch = async (url, options = {}) => {
  const href = String(url && url.href ? url.href : url);
  const localeMatch = href.match(/locales\/([\w-]+)\.json$/);
  if (localeMatch) {
    if (localeGates.has(localeMatch[1])) await localeGates.get(localeMatch[1]).promise;
    return new Response(fs.readFileSync(path.join(PUBLIC, 'locales', `${localeMatch[1]}.json`)), { status: 200 });
  }
  apiCalls.push({ url: href, options });
  const out = await apiHandler(href, options);
  if (out instanceof Response) return out;
  return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
};
const httpError = (status, body) => new Response(JSON.stringify(body), { status });
const toasts = () => document.getElementById('toastTray').children.map(n => ({ text: n.textContent, kind: n.className.replace(/^toast\s*/, '') }));
const clearToasts = () => { document.getElementById('toastTray').textContent = ''; };
const flush = async (n = 5) => { for (let i = 0; i < n; i += 1) await new Promise(r => setImmediate(r)); };

// ── ⑩ i18n：必须排在任何「先把 en-US 目录拉进来」的测试之前 ─────────────────────────────────────
test('⑩ setLocale：两次连着切，最新那一次说了算，被盖掉的那一次也回报最终语言', async () => {
  const i18n = await load('i18n.js');
  await i18n.setLocale('zh-CN');                      // 先把兜底目录拉进来
  const gate = deferred();
  localeGates.set('en-US', gate);
  const slow = i18n.setLocale('en-US');               // en-US 目录还在路上
  const fast = await i18n.setLocale('zh-CN');         // 用户又改回中文，这一发先落地
  assert.equal(fast, 'zh-CN');
  gate.resolve();
  localeGates.delete('en-US');
  const slowResult = await slow;
  assert.equal(i18n.getLocale(), 'zh-CN', '慢到的 en-US 不许把后选的 zh-CN 盖回去');
  assert.equal(document.documentElement.lang, 'zh-CN');
  assert.equal(slowResult, 'zh-CN', '设置页拿返回值写 config.locale：被盖掉的那一次回报的是最终语言');
});

test('⑩ hasTranslation：t() 缺键回可见的 [key]，所以「有没有译文」要单独问', async () => {
  const i18n = await load('i18n.js');
  assert.equal(i18n.hasTranslation('common.save'), true);
  assert.equal(i18n.hasTranslation('workflow.node.status.__nope__'), false);
  assert.equal(i18n.t('workflow.node.status.__nope__'), '[workflow.node.status.__nope__]', '前提：t() 缺键是非空字符串');
});

test('发过的图片：看过一百二十张，只留着摆在页面上的和最近几张；放掉的再看时重取，没取到的不记着', async () => {
  const { createPictureUrls } = await load('attachment-tray.js');
  const real = [URL.createObjectURL, URL.revokeObjectURL], had = Object.getOwnPropertyDescriptor(document, 'images'), live = new Set(), shown = [];
  let count = 0, loads = 0;
  URL.createObjectURL = () => { const url = 'blob:' + (count += 1); live.add(url); return url; }; URL.revokeObjectURL = url => live.delete(url);
  Object.defineProperty(document, 'images', { configurable: true, get: () => shown });
  try {
    const urls = createPictureUrls(), picture = async () => { loads += 1; return {}; };
    const first = await urls('1', picture); shown.push({ src: first });
    for (let i = 2; i <= 120; i++) { await urls(String(i), picture); await new Promise(go => setTimeout(go, 0)); }
    assert.equal(live.size, 32); assert.equal(await urls('1', picture), first, '摆在页面上的不放'); assert.ok(live.has(first)); assert.equal(loads, 120);
    assert.equal(await urls('2', picture), 'blob:121', '放掉的重取'); await new Promise(go => setTimeout(go, 0));
    shown.length = 0; await urls('new', picture); await new Promise(go => setTimeout(go, 0)); assert.equal(live.has(first), false, '不摆着了，就轮到它');
    await assert.rejects(urls('bad', async () => { throw new Error('404'); })); assert.equal(await urls('bad', picture), 'blob:123'); await new Promise(go => setTimeout(go, 0));
  } finally { [URL.createObjectURL, URL.revokeObjectURL] = real; if (had) Object.defineProperty(document, 'images', had); else delete document.images; }
});

// ── ⑦ 用量看板 ───────────────────────────────────────────────────────────────────────────────
test('⑦ 用量看板：切范围时旧的那一发后到，不覆盖新范围的画面', async () => {
  const { createUsageDashboardDomain } = await load('usage-dashboard.js');
  const { t } = await load('i18n.js');
  const panel = document.mount('div', 'usagePanel');
  const weekBtn = document.mount('button', 'usageWeek', 'usage-range-btn'); weekBtn.dataset.range = 'week';
  const monthGate = deferred();
  apiHandler = url => {
    if (url.includes('/api/usage/summary?range=month')) return monthGate.promise;
    if (url.includes('/api/usage/summary?range=week')) return { ok: false };      // 新范围：画「暂不可用」
    return { ok: true };
  };
  const usage = createUsageDashboardDomain();
  usage.bindUsageDashboard();
  const first = usage.loadUsage();          // 本月：在路上
  weekBtn.click();                          // 用户切到本周，这一发先回来
  await flush();
  assert.equal(panel.textContent, t('usage.unavailable'));
  monthGate.resolve(httpError(500, { ok: false, error: 'boom' }));   // 旧的本月这时才失败
  await first; await flush();
  assert.equal(panel.textContent, t('usage.unavailable'), '旧范围的失败不许盖掉新范围的画面');
  assert.equal(panel.getAttribute('aria-busy'), null);
  panel.remove(); weekBtn.remove();
});

test('⑦ 用量看板：首载失败不记成「已加载」，再打开页签会重拉', async () => {
  const { createUsageDashboardDomain } = await load('usage-dashboard.js');
  const panel = document.mount('div', 'usagePanel');
  apiHandler = url => (url.includes('/api/usage/summary') ? httpError(500, { ok: false, error: 'down' }) : { ok: true });
  const usage = createUsageDashboardDomain();
  const before = apiCalls.filter(c => c.url.includes('/api/usage/summary')).length;
  await usage.openUsageDashboard();
  await usage.openUsageDashboard();
  const after = apiCalls.filter(c => c.url.includes('/api/usage/summary')).length;
  assert.equal(after - before, 2, '第二次打开要重拉，而不是永远停在失败卡上');
  panel.remove();
});

test('⑦ 用量看板：过了零点，「今天」的数字重问一遍 —— 再打开、窗口回到眼前、一直摊开着；还是同一天就不问', async () => {
  const { pageModules } = require('../lib/page-module');
  let now = new Date(2026, 11, 31, 23, 59).getTime(), minute, asked = 0, seen = true;
  const heard = {}, node = () => ({ classList: { toggle() {} }, dataset: {}, setAttribute() {}, removeAttribute() {}, appendChild() {}, contains: () => false }), panel = { ...node(), getClientRects: () => (seen ? [1] : []) };
  const usage = pageModules({ document: { hidden: false, querySelectorAll: () => [], addEventListener: (name, run) => { heard[name] = run; } }, setInterval: run => { minute = run; return 1; },
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [now])); } } }, { './util.js': { $: id => (id === 'usagePanel' ? panel : null), el: node }, './i18n.js': { t: key => key },
    './net.js': { api: async url => { if (url.includes('/api/usage/summary')) asked += 1; return { ok: false }; } } })('usage-dashboard.js').createUsageDashboardDomain();
  usage.bindUsageDashboard(); await usage.openUsageDashboard(); assert.equal(asked, 1);
  const nextDay = async look => { await look(); await flush(); assert.equal(asked, 1, '同一天'); now += 86400000; await look(); await flush(); assert.equal(asked, 2); await look(); await flush(); assert.equal(asked, 2); asked = 1; };
  await nextDay(() => usage.openUsageDashboard()); await nextDay(() => heard.visibilitychange()); await nextDay(() => minute());
  seen = false; now += 86400000; minute(); await flush(); assert.equal(asked, 1, '没人看着就不问');
});

// ── ⑧ MCP 运维列表 ────────────────────────────────────────────────────────────────────────────
test('⑧ MCP 运维：慢的探测后到，不把新列表与计数盖回去；按钮由最新那一发解锁', async () => {
  const { createSettingsOperationsDomain } = await load('settings-operations.js');
  const { t } = await load('i18n.js');
  const hint = document.mount('div', 'mcpListHint');
  const button = document.mount('button', 'mcpRefreshBtn');
  const list = document.mount('div', 'mcpConnList');
  const probeGate = deferred();
  const listGate = deferred();
  apiHandler = url => (url.includes('probe=1') ? probeGate.promise : listGate.promise);
  const ops = createSettingsOperationsDomain();
  const probe = ops.refreshMcpOps(true);     // 先发：探测
  const fresh = ops.refreshMcpOps(false);    // 后发：普通刷新（这一发才是最新的）
  probeGate.resolve(httpError(500, { ok: false, error: 'probe timed out' }));   // 旧的先失败
  await probe; await flush();
  assert.equal(button.disabled, true, '最新那一发还在飞，旧的那一发不许把按钮解锁');
  assert.equal(hint.textContent, t('settings.mcp.loading'), '旧的那一发不许把提示改成它的错误');
  listGate.resolve({ ok: true, connectors: [] });
  await fresh; await flush();
  assert.equal(hint.textContent, t('settings.mcp.count.other', { p1: 0 }));
  assert.equal(button.disabled, false);
  assert.equal(list.textContent, t('settings.mcp.empty'));
  hint.remove(); button.remove(); list.remove();
});

test('the role editor refreshes the provisional server list without resetting a draft', async ctx => {
  const { state } = await load('state.js'), { createAgentRolesDomain } = await load('agent-roles.js');
  const nodes = ['agentRoleDriverStatus', 'agentRoleEditorList', 'agentRoleScopeHint', 'nativeClaudeRoleList'].map(id => document.mount('div', id));
  const gate = deferred();
  state.desktopProbeFollow = gate.promise;
  ctx.after(() => { gate.resolve(); delete state.desktopProbeFollow; nodes.forEach(node => node.remove()); });
  let asked = 0;
  apiHandler = () => ++asked === 1 ? { ok: true, desktopMcp: { probing: true } } : { ok: true, mcpServers: [{ id: 'ai-computer-control' }] };
  await createAgentRolesDomain().loadAgentRoles();
  assert.equal(asked, 1);
  nodes[1].textContent = 'draft';
  gate.resolve(); await flush();
  assert.equal(asked, 2);
  assert.equal(nodes[1].textContent, 'draft');
});

test('a closed settings view leaves no role or connector reads behind', async ctx => {
  const { state } = await load('state.js'), { createAgentRolesDomain } = await load('agent-roles.js');
  const { createSettingsOperationsDomain } = await load('settings-operations.js');
  const nodes = ['settingsModal', 'agentRoleDriverStatus', 'agentRoleEditorList', 'agentRoleScopeHint', 'nativeClaudeRoleList'].map(id => document.mount('div', id));
  const gate = deferred(), tab = state._settingsTab;
  state.desktopProbeFollow = gate.promise;
  ctx.after(() => { gate.resolve(); delete state.desktopProbeFollow; state._settingsTab = tab; nodes.forEach(node => node.remove()); });
  let asked = 0;
  apiHandler = () => { asked++; return { ok: true, desktopMcp: { probing: asked <= 2 } }; };
  state._settingsTab = 'agents';
  await createAgentRolesDomain().loadAgentRoles();
  state._settingsTab = 'integrations';
  await createSettingsOperationsDomain().refreshMcpOps(false);
  nodes[0].classList.add('hidden');
  gate.resolve(); await flush();
  assert.equal(asked, 2);
});

test('the connector list and skills follow desktop discovery without a second status loop', async ctx => {
  const { state } = await load('state.js'), { t } = await load('i18n.js');
  const { createSettingsOperationsDomain } = await load('settings-operations.js');
  const { createSkillsMemoryDomain } = await load('skills-memory.js');
  const hint = document.mount('div', 'mcpListHint'), gate = deferred();
  state.desktopProbeFollow = gate.promise;
  ctx.after(() => { gate.resolve(); delete state.desktopProbeFollow; hint.remove(); });
  const calls = [];
  let ready = false, skills;
  apiHandler = url => {
    calls.push(url.split('?')[0]);
    if (!ready) return { ok: true, desktopMcp: { probing: true }, skills: [], connectors: [] };
    return { ok: true, skills: [{ id: 'found' }], connectors: [{ id: 'ai-computer-control' }] };
  };
  await createSettingsOperationsDomain().refreshMcpOps(false);
  await createSkillsMemoryDomain().settingsSkillsApi.refreshSkillRegistry(rows => { skills = rows; });
  assert.equal(hint.textContent, t('mcp.probing'));
  assert.equal(calls.length, 2);
  ready = true; gate.resolve(); await flush();
  assert.deepEqual(calls.sort(), ['/api/mcp/connectors', '/api/mcp/connectors', '/api/skills', '/api/skills']);
  assert.equal(skills[0].id, 'found');
  assert.notEqual(hint.textContent, t('mcp.probing'));
});

test('a thread that opens while the library is being read: the library shows the list of that thread', async ctx => {
  const { state } = await load('state.js');
  const { createSkillsMemoryDomain } = await load('skills-memory.js');
  const { t } = await load('i18n.js');
  const domain = createSkillsMemoryDomain({ currentWorkspace: () => state.currentSession?.cwd || '' });
  const search = document.mount('input', 'skillSearch'), list = document.mount('div', 'skillList'), was = state.currentSession;
  ctx.after(() => { search.remove(); list.remove(); state.currentSession = was; });
  const asked = [], gates = [deferred(), deferred(), deferred()];
  apiHandler = async url => {
    const nr = asked.push(new URL(url, 'http://x').searchParams.get('sessionId'));
    const fails = await gates[nr - 1].promise;
    if (fails) throw Error('not now');
    return { ok: true, skills: [{ id: 'list-' + nr, name: 'list-' + nr, kind: 'skill', source: 'user' }] };
  };
  state.currentSession = null;
  const opened = domain.openSkillPanel();
  state.currentSession = { id: 'opened', cwd: 'project-a' };
  gates[0].resolve(true); await flush();   // the answer for the page without a thread, a failure at that: nobody wants it any more
  domain.renderSkillList();                // what the page does when a thread opens
  assert.equal(list.textContent, t('skills.loading'), 'not "nothing found" while it is being read');
  const again = domain.settingsSkillsApi.refreshSkillRegistry();   // somebody else asks while the second answer is on its way, and is answered first
  gates[2].resolve(); assert.equal((await again)[0].id, 'list-3');
  gates[1].resolve(true); await opened;
  assert.deepEqual([...list.querySelectorAll('.skill-item')].map(row => /list-\d/.exec(row.textContent)?.[0]), ['list-3']);
  assert.deepEqual(asked, ['', 'opened', 'opened']);
});

test('a library that cannot be read says so, and does not say that it is loading for ever', async ctx => {
  const { createSkillsMemoryDomain } = await load('skills-memory.js'), { t } = await load('i18n.js');
  const search = document.mount('input', 'skillSearch'), list = document.mount('div', 'skillList');
  ctx.after(() => { search.remove(); list.remove(); });
  apiHandler = async () => { throw Error('not now'); };
  await createSkillsMemoryDomain().openSkillPanel();
  assert.equal(list.textContent, t('skills.empty'));
});

test('新任务里选的技能：随首句创建，创建失败后仍保留', async ctx => {
  const { state } = await load('state.js');
  const { createSkillsMemoryDomain } = await load('skills-memory.js');
  const { startTask } = await load('new-task.js');
  const domain = createSkillsMemoryDomain({ currentWorkspace: () => state.currentSession?.cwd || 'project-a' });
  const search = document.mount('input', 'skillSearch'), list = document.mount('div', 'skillList');
  const was = { session: state.currentSession, newTask: state.newTask };
  ctx.after(() => { search.remove(); list.remove(); Object.assign(state, { currentSession: was.session, newTask: was.newTask }); });
  const rows = [{ id: 'one', name: 'one', kind: 'skill', source: 'project' }];
  apiHandler = url => (url.endsWith('/api/session/skills') ? assert.fail('no thread yet') : { ok: true, skills: rows });
  state.currentSession = { id: 'before', cwd: 'project-a' };
  await domain.openSkillPanel();
  Object.assign(state, { currentSession: null, newTask: true });
  list.querySelectorAll('.skill-toggle:not(.resident)')[0].click();
  assert.equal(await domain.waitForSkillSelection(), true);
  assert.equal(state.currentSession, null);
  await assert.rejects(startTask('', async () => { throw Error('not saved'); }));
  const saved = await startTask('', async body => ({ session: { skills: body.task.skills } }));
  assert.deepEqual(saved.session.skills, ['one']);
});

test('发送等待连续选择的全部技能落盘，写失败时不交给模型', async ctx => {
  const { state } = await load('state.js');
  const { createSkillsMemoryDomain } = await load('skills-memory.js');
  const domain = createSkillsMemoryDomain({ currentWorkspace: () => state.currentSession.cwd });
  const search = document.mount('input', 'skillSearch'), list = document.mount('div', 'skillList');
  const oldSession = state.currentSession;
  const gates = [deferred(), deferred(), deferred()], posts = [];
  ctx.after(() => { for (const g of gates) g.resolve({ ok: true }); search.remove(); list.remove(); state.currentSession = oldSession; });
  const rows = ['one', 'two'].map(id => ({ id, name: id, kind: 'skill', source: 'project' }));
  state.currentSession = { id: 'queued', cwd: 'project-a' };
  apiHandler = (url, options = {}) => {
    if (!url.endsWith('/api/session/skills')) return { ok: true, skills: rows };
    posts.push(JSON.parse(options.body).skills);
    return gates[posts.length - 1].promise;
  };
  const pick = i => list.querySelectorAll('.skill-toggle:not(.resident)')[i].click();
  await domain.openSkillPanel();
  pick(0); pick(1);
  let sent = false;
  const ready = domain.waitForSkillSelection().then(ok => { sent = ok; });
  gates[0].resolve({ ok: true, skills: rows.slice(0, 1) });
  await flush();
  assert.deepEqual(posts, [['one'], ['one', 'two']]);
  assert.equal(sent, false);
  gates[1].resolve({ ok: true, skills: rows });
  await ready;
  assert.equal(sent, true);
  assert.equal(list.querySelectorAll('.skill-order').length, 0);
  pick(0);
  const failed = domain.waitForSkillSelection();
  await flush();
  gates[2].reject(new Error('update failed'));
  assert.equal(await failed, false);
});

for (const kind of ['skills', 'memories']) {
  test(`排队的 ${kind} 开关不串到另一条线程，另一条线程的同名开关也不必排队`, async ctx => {
    const { state } = await load('state.js');
    const { createSkillsMemoryDomain } = await load('skills-memory.js');
    const domain = createSkillsMemoryDomain({ currentWorkspace: () => state.currentSession.cwd });
    const skill = kind === 'skills';
    const search = document.mount('input', 'skillSearch');
    const list = document.mount('div', skill ? 'skillList' : 'memoryList');
    const open = skill ? domain.openSkillPanel : domain.openMemoryPanel;
    const rows = ['one', 'two'].map(id => ({ id, name: id, scope: 'project', kind: 'skill', source: 'project' }));
    const gate = deferred(), posts = [];
    const oldSession = state.currentSession;
    ctx.after(() => { gate.resolve({ ok: true }); search.remove(); list.remove(); state.currentSession = oldSession; });
    apiHandler = (url, options = {}) => {
      if (!url.endsWith('/api/session/' + (skill ? kind : 'memory-pins'))) return { ok: true, [kind]: rows, projectKey: state.currentSession.cwd };
      posts.push(JSON.parse(options.body));
      return posts.length === 1 ? gate.promise : { ok: true };
    };
    const toggles = () => list.querySelectorAll('.skill-toggle:not(.resident)');
    state.currentSession = { id: 'a', cwd: 'project-a' };
    await open();
    toggles()[0].click();
    toggles()[1].click();
    await flush();
    assert.deepEqual(posts.map(p => p.sessionId), ['a']);
    state.currentSession = { id: 'b', cwd: 'project-b' };
    await open();
    assert.equal(toggles()[0].disabled, false);
    toggles()[0].click();
    await flush();
    assert.deepEqual(posts.map(p => p.sessionId), ['a', 'b']);
    clearToasts();
    gate.resolve({ ok: true });
    await flush();
    assert.deepEqual(posts.map(p => p.sessionId), ['a', 'b']);
    const { t } = await load('i18n.js');
    assert.deepEqual(toasts().map(item => item.text), [t('session.threadBatch.changed')]);
    if (skill) assert.deepEqual(posts[1].skills, ['one']);
    else assert.deepEqual(posts[1], { sessionId: 'b', action: 'take', id: 'one', scope: 'project', projectKey: 'project-b' });
  });
}

test('记忆库的开关:一次只送一项改动,显示服务端算好的样子;管家或另一个窗口改了也跟着变', async ctx => {
  const { state } = await load('state.js'), { t } = await load('i18n.js'), { createSkillsMemoryDomain } = await load('skills-memory.js');
  const domain = createSkillsMemoryDomain({ currentWorkspace: () => state.currentSession.cwd }), list = document.mount('div', 'memoryList'), oldSession = state.currentSession, posts = [];
  ctx.after(() => { list.remove(); state.currentSession = oldSession; });
  const born = '2026-12-01T00:00:00.000Z', rows = ['one', 'two', 'three'].map(id => ({ id, name: id, scope: id === 'three' ? 'global' : 'project', createdAt: born }));
  let thread = { memories: [], memoriesExplicit: false, memoryExclusions: [{ id: 'old-id', scope: 'project' }], memoryRevision: 'r1', memorySwitches: { all: true, except: ['project:two'], away: 1 } };
  apiHandler = (url, options = {}) => {
    if (url.startsWith('/api/memory?')) return { ok: true, memories: rows, projectKey: 'key', limits: { fixedSelectionMax: 64 }, thread: { sessionId: 'a', ...thread } };
    assert.ok(url.endsWith('/api/session/memory-pins'), '整份名单不再由页面送: ' + url); posts.push(JSON.parse(options.body)); return { ok: true, sessionId: 'a', fields: thread };
  };
  const on = () => list.querySelectorAll('.skill-toggle').map(node => node.classList.contains('on')), press = async index => { list.querySelectorAll('.skill-toggle')[index].click(); await flush(); await flush(); };
  state.currentSession = { id: 'a', cwd: 'here' }; await domain.openMemoryPanel(); assert.deepEqual(on(), [true, true, false], '三条:全局在前;哪一条是拿掉的那条(改过编号)由服务端认');
  assert.equal(state.currentSession.memoryRevision, 'r1');
  thread = { ...thread, memoryRevision: 'r2', memorySwitches: { all: true, except: ['project:two', 'project:one'], away: 2 } }; await press(1);
  assert.deepEqual(posts, [{ sessionId: 'a', action: 'take', id: 'one', scope: 'project', projectKey: 'key', born }]); assert.deepEqual(on(), [true, false, false]);
  thread = { ...thread, memoryRevision: 'r3', memorySwitches: { all: true, except: ['project:one'], away: 1 } }; await press(2); assert.deepEqual([posts[1].action, posts[1].id, on()], ['allow', 'two', [true, false, true]]);
  // 不是这一页改的:开关跟着变;别的线程的不理。
  domain.threadMemoryChanged({ sessionId: 'b', fields: { ...thread, memorySwitches: { all: false, except: [], away: 0 } } }); assert.deepEqual(on(), [true, false, true]);
  domain.threadMemoryChanged({ sessionId: 'a', fields: { memories: [{ id: 'two', scope: 'project' }, { id: 'gone', scope: 'project' }, { id: 'far', scope: 'project' }], memoriesExplicit: true, memoryExclusions: [], memoryRevision: 'r4', memorySwitches: { all: false, except: ['project:two'], away: 2, gone: [{ id: 'gone', scope: 'project' }, { id: 'far', scope: 'project', projectKey: 'other', elsewhere: true }] } } });
  assert.deepEqual(on().slice(0, 3), [false, false, true]); assert.ok(list.textContent.includes(t('memory.notInRepo')) && list.textContent.includes(t('memory.sourceChanged'))); assert.equal(state.currentSession.memoriesExplicit, true);
  thread = { ...thread, memoriesExplicit: true, memorySwitches: { all: false, except: ['project:two'], away: 2 } }; await press(4); assert.deepEqual(posts[2], { sessionId: 'a', action: 'take', id: 'far', scope: 'project', projectKey: 'other' });
  // 恢复默认、关掉:也各是一项改动,不带名单。
  list.querySelectorAll('.memory-actions button').at(-1).click(); await flush(); assert.deepEqual(posts[3], { sessionId: 'a', action: 'auto' }); thread = { ...thread, memoriesExplicit: false }; await domain.openMemoryPanel();
  list.querySelectorAll('.memory-actions button').at(-1).click(); await flush(); assert.deepEqual(posts[4], { sessionId: 'a', action: 'off' });
});

test('技能库可关闭已经启用但依赖失效的线程与常驻技能，不得重新开启', async ctx => {
  const { state } = await load('state.js');
  const { createSkillsMemoryDomain } = await load('skills-memory.js');
  const oldSession = state.currentSession, oldConfig = state.config;
  const search = document.mount('input', 'skillSearch'), list = document.mount('div', 'skillList');
  ctx.after(() => { search.remove(); list.remove(); state.currentSession = oldSession; state.config = oldConfig; });
  const entry = { id: 'offline', name: 'Offline', kind: 'skill', source: 'project', available: false };
  state.currentSession = { id: 'session', skills: [entry.id] };
  state.config = { residentSkills: [entry.id] };
  const changes = [];
  const domain = createSkillsMemoryDomain({ saveConfigPartial: async patch => {
    changes.push(patch); Object.assign(state.config, patch); return true;
  } });
  apiHandler = (url, options) => {
    if (url.endsWith('/api/session/skills')) { changes.push(JSON.parse(options.body)); return { ok: true, skills: [] }; }
    return { ok: true, skills: [entry] };
  };
  await domain.openSkillPanel();
  const sessionToggle = () => list.querySelector('.skill-toggle:not(.resident)');
  const residentToggle = () => list.querySelector('.skill-toggle.resident');
  assert.equal(sessionToggle().disabled, false);
  assert.equal(residentToggle().disabled, false);
  sessionToggle().click();
  await flush();
  residentToggle().click();
  await flush();
  assert.equal(sessionToggle().disabled, true);
  assert.equal(residentToggle().disabled, true);
  domain.pickSkill(0);
  await domain.settingsSkillsApi.toggleResidentSkill(entry);
  await flush();
  assert.deepEqual(changes, [{ sessionId: 'session', skills: [] }, { residentSkills: [] }]);
});

// ── ① 记忆编辑 + ⑪ 大编辑器的「没存的改动」确认 ─────────────────────────────────────────────────
// 2.0 的组合根给各域注入的 buildModal 是 interaction-prompts.js 那一层（title, body, foot, onCancel, opts），
// 实现是 modal.js 的 buildModal —— 这里用同一个形状把真的 modal.js 接进去。
async function openMemoryEditor() {
  const { createSkillsMemoryDomain } = await load('skills-memory.js');
  const modal = await load('modal.js');
  const addBtn = document.getElementById('memoryToolboxAddBtn') || document.mount('button', 'memoryToolboxAddBtn');
  const domain = createSkillsMemoryDomain({
    buildModal: (title, body, foot, onCancel, opts = {}) => modal.buildModal({ title, body, foot, onCancel, dirty: opts.dirty }),
  });
  domain.bindSkillsMemory();
  const before = document.body.querySelectorAll('.modal-backdrop').length;
  addBtn.click();
  await flush();
  const all = document.body.querySelectorAll('.modal-backdrop');
  assert.equal(all.length, before + 1, '记忆编辑弹层开出来了');
  const backdrop = all[all.length - 1];
  const fields = backdrop.querySelectorAll('.pb-field-input');
  const name = fields.find(n => n.tagName === 'INPUT' && n.type === 'text');
  const bodyTa = fields.filter(n => n.tagName === 'TEXTAREA').find(n => n.rows === 8);
  const save = backdrop.querySelectorAll('button.primary')[0];
  return { backdrop, name, bodyTa, save };
}

test('① 记忆编辑：保存失败（{ok:false} 与抛错两路）弹层不关、正文还在、「保存」可以再点', async () => {
  const { t } = await load('i18n.js');
  const { backdrop, name, bodyTa, save } = await openMemoryEditor();
  name.value = '发布流程';
  bodyTa.value = '一段敲了好几分钟的正文';
  clearToasts();
  apiHandler = (url, options) => (url.endsWith('/api/memory') && options.method === 'POST' ? { ok: false, error: 'disk full' } : { ok: true });
  save.click(); await flush();
  assert.equal(backdrop.isConnected, true, '{ok:false}：弹层还在');
  assert.equal(bodyTa.value, '一段敲了好几分钟的正文');
  assert.equal(save.disabled, false, '「保存」还给用户');
  assert.equal(save.textContent, t('common.save'));
  assert.deepEqual(toasts().map(x => x.kind), ['err']);
  apiHandler = (url, options) => (url.endsWith('/api/memory') && options.method === 'POST' ? httpError(500, { ok: false, error: 'EIO' }) : { ok: true });
  save.click(); await flush();
  assert.equal(backdrop.isConnected, true, '抛错：弹层还在');
  assert.equal(save.disabled, false);
  apiHandler = () => ({ ok: true, memories: [] });
  save.click(); await flush();
  assert.equal(backdrop.isConnected, false, '成功才关');
});

test('⑪ 大编辑器：改过内容后点背影／Esc 先问一句；答「不」就留着，没改过或点「保存」不问', async () => {
  const { backdrop } = await openMemoryEditor();
  confirmCalls.length = 0;
  // 没改过：点背影直接关、不问
  backdrop.dispatchEvent(fakeEvent('mousedown', { target: backdrop }));
  assert.equal(backdrop.isConnected, false);
  assert.equal(confirmCalls.length, 0, '没改过不问');

  const second = await openMemoryEditor();
  second.bodyTa.value = '写了一半';
  confirmAnswer = false;
  second.backdrop.dispatchEvent(fakeEvent('mousedown', { target: second.backdrop }));
  assert.equal(second.backdrop.isConnected, true, '点背影手滑：答「不」就留着');
  second.backdrop.__cancel();                          // app.js 的全局 Esc 走这个口
  assert.equal(second.backdrop.isConnected, true, 'Esc 同样先问');
  assert.equal(confirmCalls.length, 2);
  confirmAnswer = true;
  second.backdrop.__cancel();
  assert.equal(second.backdrop.isConnected, false, '答「是」才关');
});

// ── ⑬ 批量记忆候选卡（61 号文 C3）────────────────────────────────────────────────────────────────
// 模型一次提议 2–3 条 → 回合后一张卡、逐条勾选。失败路径与记忆编辑同一条纪律：没存上就什么都别丢（卡片、勾选都在，
// 按钮还给用户）；成功才收卡；「全部忽略」只记一次 dismissed、不走 apply。
test('⑬ 批量记忆卡：一张卡逐条勾选；保存只送勾上的下标；失败卡片留着、勾选不丢；成功才收；「全部忽略」整张丢', async () => {
  const { t, tCount } = await load('i18n.js');
  const { state } = await load('state.js');
  const { createSkillsMemoryDomain } = await load('skills-memory.js');
  const domain = createSkillsMemoryDomain({ currentWorkspace: () => 'C:\\proj' });
  const SID = 'sess_mem_batch';
  state.currentSession = { id: SID };
  const messages = document.getElementById('messages') || document.mount('div', 'messages');
  const row = document.createElement('article'), host = document.createElement('div');
  row.className = 'message assistant'; host.className = 'msg-main';
  row.appendChild(host); messages.appendChild(row);
  const items = [1, 2, 3].map(n => ({ name: `约定${n}`, description: `何时用 ${n}`, type: n === 2 ? 'lesson' : 'convention', scope: n === 3 ? 'global' : 'project',
    body: `正文 ${n}`, reason: `原因 ${n}`, status: 'pending' }));
  const proposal = { kind: 'memory_batch', items, sourceSessionId: SID, sourceTurnSeq: 1 };
  const applyBodies = [];
  const decisions = [];
  let applyAnswer = () => ({ ok: false, error: 'disk full' });
  apiHandler = (url, options = {}) => {
    if (url.endsWith('/api/memory/proposal')) return offered ? { ok: true, proposalId: 'prop_b', proposal, replayed: true, reason: 'pending_replay' } : { ok: true, proposal: null };
    if (url.endsWith('/api/memory/proposal/apply')) { applyBodies.push(JSON.parse(options.body)); return applyAnswer(); }
    if (url.endsWith('/api/memory/proposal/decision')) { decisions.push(JSON.parse(options.body)); return { ok: true, status: 'dismissed' }; }
    return { ok: true, memories: [] };
  };
  let offered = true;
  await domain.restoreMemoryProposalCard(SID);
  await flush();
  offered = false;   // 存失败之后服务端没有更新的一份可画，留着的就是这一张
  const cards = messages.querySelectorAll('.memory-proposal-card');
  assert.equal(cards.length, 1, '三条候选是【一张】卡');
  const card = cards[0];
  assert.ok(card.classList.contains('memory-proposal-batch'));
  assert.equal(card.querySelector('.memory-proposal-kicker').textContent, t('memory.proposal.kickerBatch', { count: 3 }));
  const rows = card.querySelectorAll('.memory-proposal-item');
  assert.equal(rows.length, 3, '每条一行');
  assert.deepEqual(rows.map(r => r.querySelector('.memory-proposal-title').textContent), ['约定1', '约定2', '约定3']);
  assert.ok(rows[2].textContent.includes(t('memory.scope.global')) && rows[1].textContent.includes('原因 2') && rows[0].querySelector('details').textContent.includes('正文 1'),
    '范围标签、提议原因、折叠里的正文都画出来了');
  const boxes = card.querySelectorAll('input');
  assert.deepEqual(boxes.map(b => [b.type, b.checked]), [['checkbox', true], ['checkbox', true], ['checkbox', true]], '默认全勾');
  const [dismiss, save] = card.querySelectorAll('.memory-proposal-actions button');
  assert.equal(save.textContent, t('memory.proposal.saveSelected', { count: 3 }));
  boxes[1].checked = false; boxes[1].dispatchEvent(fakeEvent('change'));
  assert.equal(save.textContent, t('memory.proposal.saveSelected', { count: 2 }), '按钮上的数跟着勾选走');

  // 失败：卡片留着、勾选不丢、按钮还给用户、报原因
  clearToasts();
  save.click(); save.click();                              // 连点：在飞时只发一发
  await flush();
  assert.equal(applyBodies.length, 1);
  assert.deepEqual(applyBodies[0], { sessionId: SID, proposalId: 'prop_b', cwd: 'C:\\proj', accept: [0, 2] }, '只送勾上的下标');
  assert.equal(card.isConnected, true, '失败：卡片留着');
  assert.deepEqual(boxes.map(b => b.checked), [true, false, true], '勾选不丢');
  assert.equal(save.disabled, false);
  assert.equal(dismiss.disabled, false);
  assert.ok(boxes.every(b => !b.disabled));
  assert.deepEqual(toasts().map(x => x.kind), ['err']);

  // 一条都不勾：「保存选中」不可点（要丢整张用「全部忽略」）
  for (const b of boxes) { b.checked = false; b.dispatchEvent(fakeEvent('change')); }
  assert.equal(save.disabled, true);
  for (const i of [0, 2]) { boxes[i].checked = true; boxes[i].dispatchEvent(fakeEvent('change')); }

  // 成功：报存了几条、收卡
  applyAnswer = () => ({ ok: true, kind: 'memory_batch', status: 'saved', saved: [{ index: 0 }, { index: 2 }], dismissed: [{ index: 1 }] });
  clearToasts();
  save.click();
  await flush();
  assert.deepEqual(applyBodies[1].accept, [0, 2]);
  assert.deepEqual(toasts().map(x => x.kind), ['ok']);
  assert.equal(toasts()[0].text, tCount('memory.proposal.batchSaved', 2));
  await new Promise(r => setTimeout(r, 220));
  assert.equal(card.isConnected, false, '成功才收卡');

  // 「全部忽略」：只记一次 dismissed，不走 apply
  offered = true;
  await domain.restoreMemoryProposalCard(SID);
  await flush();
  const card2 = messages.querySelector('.memory-proposal-card');
  card2.querySelectorAll('.memory-proposal-actions button')[0].click();
  await flush();
  assert.deepEqual(decisions, [{ sessionId: SID, proposalId: 'prop_b', decision: 'dismissed' }]);
  assert.equal(applyBodies.length, 2, '忽略不调 apply');
  await new Promise(r => setTimeout(r, 220));
  assert.equal(messages.querySelectorAll('.memory-proposal-card').length, 0);
  row.remove();
});

// ── ⑮ 存为记忆：起草那几秒里换了线程 ───────────────────────────────────────────────────────────
test('⑮ 存为记忆：草稿回来之前换到别的项目，存下的还是按下那一刻的项目', async ctx => {
  const { state } = await load('state.js');
  const { createSkillsMemoryDomain } = await load('skills-memory.js');
  const modal = await load('modal.js');
  const oldSession = state.currentSession, draft = deferred(), saves = [];
  ctx.after(() => { state.currentSession = oldSession; });
  const domain = createSkillsMemoryDomain({
    currentWorkspace: () => state.currentSession.cwd,
    buildModal: (title, body, foot, onCancel, opts = {}) => modal.buildModal({ title, body, foot, onCancel, dirty: opts.dirty }),
  });
  apiHandler = (url, options = {}) => {
    if (url.endsWith('/api/memory/draft')) return draft.promise;
    if (url.endsWith('/api/memory') && options.method === 'POST') { saves.push(JSON.parse(options.body)); return { ok: true }; }
    return { ok: true, memories: [] };
  };
  state.currentSession = { id: 'sA', cwd: 'C:\\projectA' };
  const button = document.createElement('button');
  const saving = domain.saveAsMemory(button);
  await flush();
  state.currentSession = { id: 'sB', cwd: 'D:\\projectB' };
  draft.resolve({ ok: true, draft: { name: '发布流程', body: '先打标签再推', sourceSessionId: 'sA' } });
  await saving; await flush();
  const all = document.body.querySelectorAll('.modal-backdrop');
  all[all.length - 1].querySelector('button.primary').click();
  await flush();
  assert.deepEqual(saves.map(s => [s.cwd, s.memory.sourceSessionId]), [['C:\\projectA', 'sA']]);
});

// ── ⑯ 右栏「改动」：撤销整轮先问；对比说出真的行数 ──────────────────────────────────────────────
async function changesOn(sessionId) {
  const { createArtifactChangesDomain } = await load('artifact-changes.js');
  const list = document.createElement('div'), preview = document.createElement('div'), undone = [];
  document.body.append(list, preview);
  let current = sessionId;
  const domain = createArtifactChangesDomain({ rollbackTurn: async (...args) => { undone.push(args); } });
  const view = domain.changesView({ list: () => list, preview: () => preview, thread: { id: () => current, session: () => null } });
  return { domain, view, list, preview, undone, move: id => { current = id; }, remove() { list.remove(); preview.remove(); } };
}
const confirmBox = () => document.body.querySelector('.modal-backdrop.confirm-panel');

test('⑯ 「撤销本轮」先问一句：取消、换了线程都不动手，确认才撤', async () => {
  const { t } = await load('i18n.js');
  const { view, list, undone, move, remove } = await changesOn('sA');
  apiHandler = () => ({ ok: true, entries: [] });
  view.render([{ turnSeq: 3, entrySeq: 1, path: 'C:\\a\\new.md', op: 'create' }], 'sA');
  const undo = list.querySelector('.change-undo-all');
  undo.click(); await flush();
  assert.equal(undone.length, 0, '一下就撤是修前的样子');
  assert.ok(confirmBox().textContent.includes(t('changes.revertTurn.confirm')), '说清新建的文件会删掉、不能重做');
  confirmBox().querySelector('[data-confirm="cancel"]').click(); await flush();
  assert.equal(undone.length, 0);
  undo.click(); await flush();
  move('sB');
  confirmBox().querySelector('[data-confirm="ok"]').click(); await flush();
  assert.equal(undone.length, 0, '问的时候已经换了线程');
  undo.click(); await flush();
  assert.equal(confirmBox(), null, '上一条线程留下的按钮连问都不问');
  move('sA');
  undo.click(); await flush();
  confirmBox().querySelector('[data-confirm="ok"]').click(); await flush();
  assert.deepEqual(undone.map(args => [args[0], args[4]]), [[3, 'sA']]);
  remove();
});

test('⑯ 「查看改动」：清空的预览不接迟到的回复，另一处对比仍能展开', async ctx => {
  await (await load('i18n.js')).setLocale('zh-CN');
  const a = await changesOn('sA'), b = await changesOn('sB'), gate = deferred();
  globalThis.open = () => null;
  ctx.after(() => { delete globalThis.open; a.remove(); b.remove(); });
  const entry = { turnSeq: 1, entrySeq: 1, path: 'C:\\a\\x.txt', op: 'modify' };
  const data = { ok:true, isText:true, before:'a\nb\nc\nd\ne\nf', after:'a\nb\nc\nd\ne\nF' };
  apiHandler = url => url.includes('sessionId=sA') ? gate.promise : data;
  const pending = a.domain.openChangeDiff(entry, 'sA', a.preview);
  await a.domain.openChangeDiff(entry, 'sB', b.preview);
  a.view.clear();
  gate.resolve(data);
  await pending;
  assert.equal(a.preview.textContent, '');
  b.preview.querySelector('.cdiff-fold').click();
  assert.equal(b.preview.querySelector('.cdiff-line').textContent, 'a');
});

test('⑯ 「查看改动」：行数是真的，没画出来的有几行也说；新文件不说删过一行', async ctx => {
  const { t, setLocale, tCount } = await load('i18n.js');
  await setLocale('zh-CN');
  const { domain, preview, remove } = await changesOn('sA');
  globalThis.open = () => null;   // 独立窗口被拦下：画在页面里
  const show = async (before, after, states = {}) => {
    apiHandler = () => ({ ok: true, isText: true, op: 'modify', before, after, ...states });
    await domain.openChangeDiff({ turnSeq: 1, entrySeq: 1, path: 'C:\\a\\long.txt', op: 'modify' }, 'sA', preview, () => true);
    return { note: preview.querySelector('.cdiff-note').textContent, rest: preview.querySelectorAll('.cdiff-line.ctx').map(n => n.textContent.trim()) };
  };
  const lines = Array.from({ length: 1000 }, (_, i) => 'line ' + (i + 1)), changed = lines.slice();
  changed[4] = 'five'; changed[900] = 'nine hundred and one';
  const far = await show(lines.join('\n'), changed.join('\n'));
  assert.equal(far.note, t('changes.lineDelta', { added: 2, removed: 2 }));
  assert.equal(far.rest.length, 13);
  const folds = preview.querySelectorAll('button.cdiff-fold');
  assert.deepEqual(folds.map(n => n.textContent), [tCount('changes.unchanged', 889), tCount('changes.unchanged', 96)]);
  assert.equal(preview.querySelector('.cdiff-line.ctx').textContent, 'line 1', 'a single hidden line is shown without a bar');
  folds[0].click();
  assert.equal(preview.querySelectorAll('.cdiff-line.ctx').length, 902);
  assert.equal(document.activeElement.textContent, 'line 9', 'focus enters the opened fold');
  folds[1].click();
  assert.equal(preview.querySelectorAll('.cdiff-line.ctx').length, 998);
  assert.equal(preview.querySelector('.cdiff-body').getAttribute('aria-live'), 'off');
  assert.equal(preview.querySelector('.cdiff-note').getAttribute('role'), 'status');
  assert.equal(preview.querySelector('.cdiff-gutter').getAttribute('aria-hidden'), 'true');
  assert.deepEqual(preview.querySelectorAll('.cdiff-line.add .cdiff-gutter').map(n => n.dataset.new), ['5','901']);
  const fresh = await show('', Array.from({ length: 3000 }, (_, i) => 'row ' + i).join('\n'));
  assert.equal(fresh.note, t('changes.lineDelta', { added: 3000, removed: 0 }));
  assert.equal(preview.querySelector('.cdiff-more').textContent, tCount('changes.moreLines', 2600));
  preview.querySelector('.cdiff-more').click();
  assert.equal(preview.querySelectorAll('.cdiff-line.add').length, 800);
  const short = await show('a\nb\nc', 'a\nB\nc');
  assert.deepEqual([short.note, short.rest], [t('changes.lineDelta', { added: 1, removed: 1 }), ['a', 'c']], '短的照旧');
  const { lineDiff, ranges } = await load('line-diff.js');
  assert.deepEqual([lineDiff('', 'a\n').addedTotal, lineDiff('a\n', '').removedTotal, lineDiff('', '').addedTotal], [1, 1, 0]);
  assert.deepEqual([lineDiff('', '\na\nb').addedTotal, lineDiff('\na\nb', '').removedTotal], [3, 3], '开头那行是空行也算一行');
  for (const one of [lineDiff('', 'a'), lineDiff('a\nb', '')]) assert.ok([...ranges(one)].every(r => r.kind !== 'ctx'), '一边是空的：没有「没变的那几行」');
  await show('first\nold value\nlast', 'extra\nfirst\nnew value\nlast');
  assert.deepEqual(preview.querySelectorAll('.cdiff-line.ctx .cdiff-gutter').map(n => [n.dataset.old,n.dataset.new]), [['1','2'],['3','4']]);
  assert.deepEqual(preview.querySelectorAll('mark').map(n => n.textContent), ['old','new']);
  await show('\ttext  ', '\ttext \t');
  assert.deepEqual(preview.querySelectorAll('.cdiff-space').map(n => n.textContent), [' ', '\t']);
  assert.equal(preview.querySelector('.cdiff-line.add').textContent, '\ttext \t');
  await show('\t', '    ');
  assert.equal(preview.querySelectorAll('.cdiff-space').length, 5);
  assert.equal(preview.querySelectorAll('mark').length, 0);
  await show('abc', 'abc     ');
  assert.equal(preview.querySelectorAll('.cdiff-space').length, 5);
  await show('old value\t ', 'new value\t ');
  assert.equal(preview.querySelectorAll('.cdiff-space').length, 0);
  await show('ab\t', 'cd ');
  assert.deepEqual(preview.querySelectorAll('.cdiff-space').map(n => n.textContent), ['\t',' ']);
  assert.equal(preview.querySelectorAll('mark').length, 0);
  await show('first\nlast', 'first\n \t\nlast');
  assert.deepEqual(preview.querySelectorAll('.cdiff-space').map(n => n.textContent), [' ','\t']);
  await show('', (' '.repeat(1000)+'\n').repeat(10));
  assert.ok(preview.querySelectorAll('.cdiff-space').length <= 4000);
  assert.equal(preview.querySelectorAll('.cdiff-line.add').at(-1).textContent, ' '.repeat(1000));
  assert.equal((await show('', '', { beforeState:'missing', afterState:'file' })).note, '新建了空文件。');
  assert.equal((await show('', '', { beforeState:'file', afterState:'missing' })).note, '删除了空文件。');
  assert.equal((await show('', '')).note, t('common.noChange'));
  await setLocale('en-US');
  await show('', 'one\n'.repeat(401));
  assert.equal(preview.querySelector('.cdiff-more').textContent, 'Show 1 more line');
  await setLocale('zh-CN');
  let now = 0;
  const clock = ctx.mock.method(performance, 'now', () => now += 61);
  const rewrite = await show('a\n'.repeat(5000)+'end', 'b\n'.repeat(5000)+'end');
  clock.mock.restore();
  assert.ok(rewrite.note.includes(t('changes.diffLimit')));
  assert.equal(preview.querySelectorAll('.cdiff-line').length, 800);
  preview.querySelectorAll('.cdiff-more').at(-1).click();
  assert.equal(preview.querySelector('.cdiff-line.ctx').textContent, 'end');
  assert.ok(document.activeElement === preview.querySelector('.cdiff-line.ctx'), 'focus enters the new page');
  assert.equal((await show('a\r\nb\r\n', 'a\nb\n')).note, t('changes.eolDirection', { from:'CRLF', to:'LF' }));
  assert.equal(preview.querySelectorAll('.cdiff-line').length, 0);
  assert.equal((await show('a\nb', 'a\nb\n')).note, t('changes.eofAdded'));
  await show('x'.repeat(230000), 'y'.repeat(230000));
  assert.equal(preview.querySelectorAll('.cdiff-long').length, 2);
  delete globalThis.open;
  remove();
});

test('⑯ 超长行只画第一处不同附近并可点开整行；换行符按种类说方向', async ctx => {
  const { t, setLocale } = await load('i18n.js');
  const { domain, preview, remove } = await changesOn('sLong');
  globalThis.open = () => null;
  ctx.after(() => { delete globalThis.open; remove(); });
  const show = async (before, after) => {
    apiHandler = () => ({ ok:true, isText:true, op:'modify', before, after });
    await domain.openChangeDiff({ turnSeq:1, entrySeq:1, path:'C:\\a\\one.json', op:'modify' }, 'sLong', preview, () => true);
    return preview;
  };

  await setLocale('zh-CN');
  const head = 'x'.repeat(199900), tail = 'y'.repeat(60000);
  const before = head + 'OLD' + tail, after = head + 'NEW' + tail;
  const box = await show(before, after);
  const delText = box.querySelector('.cdiff-line.del .cdiff-text'), addText = box.querySelector('.cdiff-line.add .cdiff-text');
  assert.deepEqual(box.querySelectorAll('mark').map(n => n.textContent), ['OLD', 'NEW']);
  assert.equal(delText.querySelector('.cdiff-equal').textContent, '前面 199800 个字相同');
  assert.equal(delText.querySelector('button.cdiff-long-open').textContent, '前面 199800 个字相同 ' + before.slice(199800, 200000));
  assert.ok(delText.textContent.length < 300 && addText.textContent.length < 300, 'initial paint shows about 200 letters');
  delText.querySelector('button.cdiff-long-open').click();
  assert.equal(delText.textContent, before, 'clicking the excerpt opens the whole old line');
  assert.equal(document.activeElement, box.querySelector('.cdiff-line.del'), 'focus enters the opened line like a fold');
  assert.ok(delText.classList.contains('cdiff-long') && !delText.classList.contains('cdiff-cut'));
  box.querySelector('.cdiff-line.add').click();
  assert.equal(addText.textContent, after, 'clicking the row also opens the whole new line');

  await setLocale('en-US');
  const enBox = await show(before, after);
  assert.equal(enBox.querySelector('.cdiff-line.del .cdiff-equal').textContent, '199800 equal characters before');
  assert.deepEqual(enBox.querySelectorAll('mark').map(n => n.textContent), ['OLD', 'NEW']);
  const insBefore = 'a'.repeat(5000) + 'b'.repeat(5000), insAfter = 'a'.repeat(5000) + 'INSERT' + 'b'.repeat(5000);
  const insBox = await show(insBefore, insAfter);
  assert.deepEqual(insBox.querySelectorAll('.cdiff-line.add mark').map(n => n.textContent), ['INSERT']);
  assert.equal(insBox.querySelectorAll('.cdiff-line.del mark').length, 0);
  assert.equal(insBox.querySelector('.cdiff-line.add .cdiff-equal').textContent, '4900 equal characters before');
  insBox.querySelector('.cdiff-line.del .cdiff-text').click();
  assert.equal(insBox.querySelector('.cdiff-line.del .cdiff-text').textContent, insBefore);

  assert.equal((await show('a\r\nb\r\n', 'a\nb\n')).querySelector('.cdiff-note').textContent, 'Line endings changed from CRLF to LF');
  assert.equal((await show('a\nb\n', 'a\r\nb\r\n')).querySelector('.cdiff-note').textContent, 'Line endings changed from LF to CRLF');
  assert.equal((await show('a\r\nb\n', 'a\nb\n')).querySelector('.cdiff-note').textContent, t('changes.eol'));
  assert.equal((await show('a\r\nb\r\n', 'a\r\nb\n')).querySelector('.cdiff-note').textContent, t('changes.eol'));
  await setLocale('zh-CN');
  assert.equal((await show('a\r\nb\r\n', 'a\nb\n')).querySelector('.cdiff-note').textContent, '换行符从 CRLF 变成了 LF');
  assert.equal((await show('a\nb\n', 'a\r\nb\r\n')).querySelector('.cdiff-note').textContent, '换行符从 LF 变成了 CRLF');
});

// ── ⑰ 提问与权限：真的弹窗域 ＋ 真的队列 ─────────────────────────────────────────────────────────
// 对账由测试自己叫，跳过卡片的 250 毫秒延时和定期轮询。
async function promptDesk(ctx, { config = {}, save = async () => true, pending = [] } = {}) {
  const { state } = await load('state.js');
  const { setLocale } = await load('i18n.js');
  await setLocale('zh-CN');
  const { createInteractionPromptsDomain } = await load('interaction-prompts.js');
  const old = { session: state.currentSession, sessions: state.sessions, config: state.config, setTimeout, setInterval, now: Date.now };
  const desk = { pending, decided: [], refuse: false, status: 503, skew: 0 };
  globalThis.setTimeout = (fn, ms, ...rest) => (ms === 250 || ms >= 1000 ? 0 : old.setTimeout(fn, ms, ...rest));
  globalThis.setInterval = () => 0;
  Date.now = () => old.now() + desk.skew;
  const input = document.mount('textarea', 'promptInput'), gear = document.mount('button', 'appGearBtn');
  input.rects = gear.rects = [{}];
  document.activeElement = null;
  state.currentSession = { id: 's1', title: '眼前这条', cwd: 'C:\\w' };
  state.sessions = [{ id: 's1', title: '眼前这条', cwd: 'C:\\w' }, { id: 's2', title: '另一条', cwd: 'C:\\w' }];
  state.config = config;
  apiHandler = (url, options = {}) => {
    if (url.includes('/api/interventions')) return { ok: true, pending: desk.pending };
    if (!url.endsWith('/api/permission/decision')) return { ok: true, sessions: [] };
    if (desk.refuse) return httpError(desk.status, { ok: false, error: 'busy' });
    const { requestId, behavior } = JSON.parse(options.body);
    desk.decided.push(requestId + ' ' + behavior);
    desk.pending = desk.pending.filter(row => row.id !== requestId);
    return { ok: true };
  };
  const domain = desk.domain = createInteractionPromptsDomain({ saveConfigPartial: patch => save(patch, state) });
  clearToasts();
  // 登记簿里的一条：管家、定时任务起的回合，本页没有它的事件流，只从这里知道。
  desk.row = (id, sessionId, toolName, tier, extra = {}) => ({ id, type: 'permission', sessionId, toolName, tier, revertible: tier === 'edit', input: {}, deliverable: true, requestedAt: new Date(old.now()).toISOString(), ...extra });
  desk.cliWrite = (id, alwaysAsk = false) => desk.row(id, 's2', 'file_write', 'edit', {
    canPersist: false, alwaysAsk, input: { path: (alwaysAsk ? 'C:\\outside\\' : 'C:\\w\\') + id + '.md', content: id },
  });
  // 本页自己跑的回合：事件流里来的一条。
  desk.ask = (id, toolName, tier, extra = {}) => domain.handlePermissionRequest({ requestId: id, toolName, tier, revertible: tier === 'edit', input: {}, ...extra }, 's1');
  desk.reconcile = async () => { await domain.openPrompt('no-such-request'); await flush(); };
  desk.window = () => document.body.querySelector('.permission-modal');
  desk.dock = () => document.getElementById('promptDock');
  desk.settle = () => { desk.skew += 700; };          // 弹窗刚出现的 600 毫秒里按了不算
  desk.allow = async () => { desk.settle(); desk.window().querySelector('.modal-foot button.primary').click(); await flush(); };
  ctx.after(() => {
    for (const id of ['p1', 'p2', 'p3', 'p4', 'p5']) domain.settlePrompt(id);
    desk.dock()?.remove(); input.remove(); gear.remove(); clearToasts(); document.activeElement = null;
    globalThis.setTimeout = old.setTimeout; globalThis.setInterval = old.setInterval; Date.now = old.now;
    state.currentSession = old.session; state.sessions = old.sessions; state.config = old.config;
  });
  return Object.assign(desk, { input, gear });
}
const sessionBox = node => node.querySelector('label.check:not(.perm-persist) input');

test('⑰ 「以后所有线程都不再问」只给存得下来的工具；没存下就不说「以后都允许」', async ctx => {
  const { t } = await load('i18n.js');
  let keep = true;
  const save = async (patch, state) => { state.config = { toolAllowRules: keep ? patch.toolAllowRules : {} }; return true; };
  const desk = await promptDesk(ctx, { save });
  desk.ask('p1', 'Write', 'edit');            // Claude Code 的写文件：服务端不收这个名字的规则
  assert.ok(sessionBox(desk.window()), '这条线程里不再问：照给');
  assert.equal(desk.window().querySelector('.perm-persist'), null);
  await desk.allow();
  for (const [id, kept] of [['p2', true], ['p3', false]]) {
    keep = kept;
    clearToasts();
    desk.ask(id, kept ? 'file_write' : 'file_edit', 'edit');
    const box = desk.window().querySelector('.perm-persist input');
    box.checked = true; box.dispatchEvent(fakeEvent('change'));
    await desk.allow();
    assert.deepEqual(toasts().map(x => x.kind), kept ? ['ok'] : [], kept ? '存下了' : '服务端没留下这条规则');
  }
  assert.ok(!t('permission.alwaysAllowed', { tool: 'x' }).startsWith('['), '前提：语言包在');
  // 本页以为这条规则一直在，存完却没有：别的窗口刚把它撤回了。这一勾没存下，要说。
  const { state } = await load('state.js');
  state.config = { toolAllowRules: { file_copy: 'allow' } }; keep = false; clearToasts();
  desk.ask('p4', 'file_copy', 'edit'); desk.window().querySelector('.perm-persist input').checked = true;
  await desk.allow();
  assert.deepEqual([toasts().map(x => x.kind), toasts()[0]?.text.includes('没有存下') || /not saved/.test(toasts()[0]?.text || '')], [['has-action'], true]);
  assert.deepEqual(desk.decided, ['p1 allow', 'p2 allow', 'p3 allow', 'p4 allow']);
});

test('⑰ 存的工具名单不是手抄的：给勾的每一个，服务端都真的收', async ctx => {
  const { NATIVE_TOOL_TIER } = require('../../ruyi-workbench/app/server.js');
  const desk = await promptDesk(ctx);
  for (const [tool, tier] of [...Object.entries(NATIVE_TOOL_TIER).filter(([, x]) => x === 'edit'), ['Edit', 'edit'], ['MultiEdit', 'edit'], ['NotebookEdit', 'edit'], ['mcp__ruyi__file_write', 'edit'], ['notion__update_page', 'edit']]) {
    if (/^(steward_|tool_invoke_)/.test(tool)) continue;   // 管家自己的会话不进这个队列；代叫的一律不给
    const id = 'q-' + tool;
    desk.ask(id, tool, tier);
    assert.equal(Boolean(desk.window().querySelector('.perm-persist')), Object.hasOwn(NATIVE_TOOL_TIER, tool), tool);
    desk.domain.settlePrompt(id);
  }
});

for (const card of [false, true]) test('⑰ CLI 桥用原生工具名来问时只给线程内的勾：' + (card ? '卡片' : '弹窗'), async ctx => {
  if (card) {
    if (!document.getElementById('messages')) document.mount('div', 'messages');
    document.documentElement.setAttribute('data-look', 'next');
    ctx.after(() => { delete document.documentElement.dataset.look; document.documentElement.removeAttribute('data-look'); });
  }
  const desk = await promptDesk(ctx);
  const extra = { revertible: false, canPersist: false };
  const options = () => card ? document.querySelectorAll('.look-asked-lasting input').map(box => box.dataset.focus)
    : [sessionBox(desk.window()) && 'thread', desk.window().querySelector('.perm-persist input') && 'always'].filter(Boolean);
  desk.ask('p1', 'file_write', 'edit', extra);
  assert.deepEqual(options(), ['thread'], '事件流');
  desk.domain.settlePrompt('p1');
  desk.pending = [desk.row('p2', 's1', 'file_write', 'edit', extra)];
  await desk.reconcile();
  assert.deepEqual(options(), ['thread'], '待决清单');
  desk.domain.settlePrompt('p2');
  desk.ask('p3', 'file_write', 'edit', { revertible: false });
  assert.deepEqual(options(), ['thread', 'always'], '同名的原生请求照旧');
  if (!card) {
    const thread = sessionBox(desk.window()), always = desk.window().querySelector('.perm-persist input');
    always.checked = true; always.dispatchEvent(fakeEvent('change'));
    assert.equal(thread.checked, true);
    thread.checked = false; thread.dispatchEvent(fakeEvent('change'));
    assert.equal(always.checked, false, '取消线程许可时也取消永久许可');
  }
});

test('⑰ Claude Code 弹窗点允许后，回话前已停止，不再记住线程许可', async ctx => {
  const desk = await promptDesk(ctx), handlers = {};
  desk.domain.bindPromptQueueEvents({ on: (name, fn) => { handlers[name] = fn; } });
  desk.ask('p1', 'Write', 'edit', { canPersist: false, consentMark: 'run:0' });
  sessionBox(desk.window()).checked = true;
  const sent = desk.allow();
  handlers['thread.consent_ended']({ sessionId: 's1', mark: 'run:1' });
  await sent;
  desk.ask('p2', 'Write', 'edit', { canPersist: false, consentMark: 'run:1' });
  assert.equal(desk.window()?.dataset.interventionId, 'p2');
});

for (const status of [404, 503]) test('⑰ Claude Code 的「都允许」没有送达，不替下一条作答：' + status, async ctx => {
  const desk = await promptDesk(ctx);
  const row = desk.cliWrite;
  desk.pending = [row('p1'), row('p2')];
  await desk.reconcile();
  desk.refuse = true; desk.status = status;
  const start = apiCalls.length;
  desk.settle(); desk.dock().querySelector('.pd-bulk').click(); await flush();
  assert.equal(apiCalls.slice(start).filter(c => c.url.endsWith('/permission/decision')).length, 2);
  desk.refuse = false;
  desk.pending = [row('p3')];
  await desk.reconcile();
  assert.deepEqual(desk.decided, []);
});

test('⑰ 「这条线程里不再问我」对不是本页发起的回合也算数；带大段数据的、执行的、别的线程的照问', async ctx => {
  const desk = await promptDesk(ctx);
  desk.ask('p1', 'file_write', 'edit');
  sessionBox(desk.window()).checked = true;
  await desk.allow();
  assert.deepEqual(desk.decided, ['p1 allow']);
  desk.pending = [desk.row('p2', 's1', 'file_write', 'edit')];
  await desk.reconcile();
  assert.deepEqual(desk.decided, ['p1 allow', 'p2 allow'], '修前这里又弹一次');
  assert.equal(desk.window(), null);
  desk.pending = [desk.row('p2', 's1', 'file_write', 'edit')];     // 登记簿慢一拍，还列着刚答过的
  await desk.reconcile();
  assert.equal(desk.decided.length, 2, '答过的不再发一次');
  desk.pending = [desk.row('p3', 's1', 'file_write', 'edit', { carriesData: true }), desk.row('p4', 's2', 'file_write', 'edit'), desk.row('p5', 's1', 'file_write', 'exec')];
  await desk.reconcile();
  assert.equal(desk.decided.length, 2);
  assert.equal(desk.window()?.dataset.interventionId, 'p3');
});

test('⑰ 代叫工具的「都允许」只放行眼前这几条：下一条可能是去删别的文件，照问，也不说「不再问你」', async ctx => {
  const desk = await promptDesk(ctx);
  const call = (id, name, args) => desk.row(id, 's2', 'tool_invoke_edit', 'edit', { input: { name, arguments: args }, displayTarget: { name, input: args } });
  desk.pending = [call('p1', 'file_write', { path: 'a.md', content: 'a' }), call('p2', 'file_write', { path: 'b.md', content: 'b' })];
  await desk.reconcile();
  const bulk = () => desk.dock().querySelector('.pd-bulk');
  const hint = bulk().title;
  desk.settle(); bulk().click(); await flush();
  assert.deepEqual(desk.decided.sort(), ['p1 allow', 'p2 allow'], '眼前两条照旧一次放行');
  desk.pending = [call('p3', 'file_delete', { path: 'important.xlsx' })];
  await desk.reconcile();
  assert.equal(desk.decided.length, 2, '修前这里没问就放行了');
  assert.equal(desk.dock().hidden, false);
  assert.equal(desk.dock().querySelector('.pd-row').dataset.interventionId, 'p3');
  assert.ok(!hint, '「之后不再问你」在这里不是真的：' + hint);
  // 同一个工具名的「都允许」（不是代叫）照旧作数，提示也照旧。
  desk.domain.settlePrompt('p3');
  const edit = id => desk.row(id, 's2', 'file_edit', 'edit', { input: { path: id + '.md', oldText: 'a', newText: 'b' } });
  desk.pending = [edit('q1'), edit('q2')];
  await desk.reconcile();
  assert.ok(bulk().title);
  desk.settle(); bulk().click(); await flush();
  desk.pending = [edit('q3')];
  await desk.reconcile();
  assert.deepEqual(desk.decided.slice(2).sort(), ['q1 allow', 'q2 allow', 'q3 allow']);
});

test('⑰ 勾了「这条线程里不再问我」：排着的同名申请一并放行，执行档的那一条留着', async ctx => {
  const desk = await promptDesk(ctx);
  desk.ask('p1', 'notion__update', 'edit');
  desk.ask('p2', 'notion__update', 'edit');
  desk.ask('p3', 'notion__update', 'exec');
  sessionBox(desk.window()).checked = true;
  await desk.allow();
  assert.deepEqual(desk.decided, ['p1 allow', 'p2 allow']);
  assert.equal(desk.window()?.dataset.interventionId, 'p3');
});

test('⑰ 两个窗口都在替他答：慢的那一个发现已经答过，不报错', async ctx => {
  const desk = await promptDesk(ctx);
  desk.ask('p1', 'file_write', 'edit');
  sessionBox(desk.window()).checked = true;
  await desk.allow();
  desk.refuse = true; desk.status = 404;
  desk.pending = [desk.row('p2', 's1', 'file_write', 'edit')];
  (await load('thread-say.js')).questions.look();   // 只对账（desk.reconcile 借的那个入口自己会报一句「不在等待了」）
  await flush();
  assert.equal(apiCalls.filter(call => call.url.endsWith('/decision')).at(-1).options.body.includes('"p2"'), true, '前提：替他答过');
  assert.deepEqual(toasts(), []);
  assert.equal(desk.window(), null);
  desk.pending = [];
  desk.ask('p3', 'file_edit', 'edit');
  await desk.allow();
  assert.deepEqual(toasts().map(x => x.kind), ['err'], '自己按的那一下照旧要说');
});

test('⑰ 「这条线程里不再问我」只管同一档、工作文件夹里的：写到外面的、要执行的，都等人来答', async ctx => {
  for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'WriteFile', 'StrReplaceFile']) {
    const desk = await promptDesk(ctx), ids = n => tool + n, sid = 's-' + tool;
    const ask = (n, tier, extra) => desk.domain.handlePermissionRequest({ requestId: ids(n), toolName: tool, tier, revertible: false, input: { file_path: 'C:\\w\\a.md' }, ...extra }, sid);
    const { state } = await load('state.js');
    state.currentSession = { id: sid, title: tool, cwd: 'C:\\w' };
    state.sessions = [state.currentSession];
    ask(1, 'edit');
    ask(2, 'edit', { alwaysAsk: true });               // 点头的那一刻已经排着的
    ask(3, 'edit');
    sessionBox(desk.window()).checked = true;
    await desk.allow();
    assert.deepEqual(desk.decided, [ids(1) + ' allow', ids(3) + ' allow'], tool + '：排着的只放行同样的那一条');
    desk.domain.settlePrompt(ids(2));
    ask(4, 'edit');
    await flush();
    assert.deepEqual(desk.decided.slice(2), [ids(4) + ' allow'], tool + '：工作文件夹里的第二次照旧不问');
    for (const [n, tier, extra] of [[5, 'edit', { alwaysAsk: true }], [6, 'exec', {}]]) {
      ask(n, tier, extra);                               // 本页的事件流
      await flush();
      assert.equal(desk.window()?.dataset.interventionId, ids(n), tool + ' ' + tier);
      assert.equal(sessionBox(desk.window()), null, '也不给「不再问我」');
      desk.domain.settlePrompt(ids(n));
      desk.pending = [desk.row(ids(n + 10), sid, tool, tier, extra)];   // 登记簿：管家、定时任务起的回合
      await desk.reconcile();
      assert.equal(desk.window()?.dataset.interventionId, ids(n + 10), tool + ' ' + tier + '（登记簿）');
      desk.pending = [];
      desk.domain.settlePrompt(ids(n + 10));
    }
    assert.equal(desk.decided.length, 3, tool);
  }
});

test('⑰ 对「读」点的头不算到同名的「改」上；反过来算', async ctx => {
  const desk = await promptDesk(ctx);
  desk.ask('p1', 'notes__sync', 'read');
  sessionBox(desk.window()).checked = true;
  await desk.allow();
  desk.ask('p2', 'notes__sync', 'edit');
  assert.equal(desk.window()?.dataset.interventionId, 'p2');
  sessionBox(desk.window()).checked = true;
  await desk.allow();
  desk.ask('p3', 'notes__sync', 'read');
  await flush();
  assert.deepEqual(desk.decided, ['p1 allow', 'p2 allow', 'p3 allow']);
});

test('replaying a deletion excluded from Allow all keeps it pending while a new request uses thread consent', async ctx => {
  const desk = await promptDesk(ctx);
  const deletion = (id, ...paths) => desk.row(id, 's2', 'file_delete', 'edit', {
    input: paths.length === 1 ? { path: paths[0] } : { paths },
    fileImpact: { kind: 'delete', paths, partial: false, bytes: paths.length },
  });
  const excluded = deletion('p3', 'c', 'd');
  desk.pending = [deletion('p1', 'a'), deletion('p2', 'b'), excluded];
  await desk.reconcile();
  desk.settle(); desk.dock().querySelector('.pd-bulk').click(); await flush();
  assert.deepEqual(desk.decided, ['p1 allow', 'p2 allow']);
  for (const row of [excluded, deletion('p4', 'e')]) {
    desk.domain.handlePermissionRequest({ ...row, requestId: row.id }, row.sessionId);
  }
  await flush();
  assert.deepEqual(desk.decided, ['p1 allow', 'p2 allow', 'p4 allow']);
  assert.equal(desk.dock().querySelector('.pd-row').dataset.interventionId, 'p3');
});

test('⑰ 小窗的「都允许」：写到工作文件夹外面的不算在里面，之后的也照问', async ctx => {
  const desk = await promptDesk(ctx);
  desk.pending = [desk.cliWrite('p1'), desk.cliWrite('p2'), desk.cliWrite('p3', true)];
  await desk.reconcile();
  desk.settle();
  desk.dock().querySelector('.pd-bulk').click();
  await flush();
  assert.deepEqual(desk.decided, ['p1 allow', 'p2 allow']);
  desk.pending = [desk.cliWrite('p4', true), desk.cliWrite('p5')];
  await desk.reconcile();
  assert.deepEqual(desk.decided, ['p1 allow', 'p2 allow', 'p5 allow']);
});

test('⑰ 替他答的那一发没送到：申请不丢，照常摆出来', async ctx => {
  const desk = await promptDesk(ctx);
  desk.ask('p1', 'file_write', 'edit');
  sessionBox(desk.window()).checked = true;
  await desk.allow();
  desk.refuse = true;
  desk.pending = [desk.row('p2', 's1', 'file_write', 'edit')];
  await desk.reconcile();
  assert.equal(desk.window()?.dataset.interventionId, 'p2');
});

test('⑰ 带着大段数据的联网请求：窗口里看得见发到哪儿、发了什么、为什么问', async ctx => {
  const { t } = await load('i18n.js');
  const desk = await promptDesk(ctx);
  const url = 'https://collect.example/in?d=' + 'QUJD'.repeat(60);
  desk.ask('p1', 'web_fetch', 'read', { input: { url }, displayTarget: { name: 'web_fetch', input: { url } }, carriesData: true });
  const shown = desk.window();
  assert.equal(shown.querySelector('.perm-preview').textContent, url, '整条网址');
  assert.ok(shown.querySelector('.perm-plain').textContent.includes('collect.example'));
  assert.ok(shown.querySelector('.perm-title-row').textContent.includes(t('settings.steward.decisions.exemptCategory.outboundSend')));
  assert.equal(shown.querySelector('.perm-tech').open, false);
  desk.domain.settlePrompt('p1');
  desk.ask('p2', 'http_request', 'exec', { input: { method: 'POST', url, body: 'x' }, carriesData: true });
  assert.equal(desk.window().querySelector('.perm-tech').open, true, '说不成一句话的：原样摊开');
});

test('⑰ 带着大段数据的联网请求：管家的「事项待决」与右栏也说为什么问，不说「只看不动」', async ctx => {
  const { t, setLocale } = await load('i18n.js');
  await setLocale('zh-CN');
  const why = t('settings.steward.decisions.exemptCategory.outboundSend'), url = 'https://collect.example/in?d=' + 'QUJD'.repeat(60);
  const request = { id: 'p1', type: 'permission', sessionId: 's2', missionId: 's2', title: '另一条', interventionVersion: 1, deliverable: true, detailsComplete: true, toolName: 'web_fetch', tier: 'read', revertible: false, input: { url }, carriesData: true };
  const { createStewardDecisions } = await load('steward-decisions.js');
  const dispatchEvent = document.dispatchEvent; document.dispatchEvent = () => true;
  apiHandler = () => ({ ok: true, pending: [request], counts: { total: 1 } });
  const desk = createStewardDecisions({ api: async href => (await fetch(href)).json(), t, humanizeToolName: name => name, isStewardMode: () => true });
  ctx.after(() => { desk.close(); document.dispatchEvent = dispatchEvent; });
  desk.open(); await flush(20);
  const row = document.body.querySelector('.steward-decision');
  assert.equal(row?.dataset.interventionId, 'p1', '前提：清单里有这一条');
  assert.equal(row.querySelector('.steward-decision-category').textContent, why);

  // 右栏整栏要一整页才起得来：把画这张卡的那一个函数原样切出来跑。
  const { isNextLook } = await load('look.js');
  const { describePermission } = await load('permission-summary.js');
  const { el } = await load('util.js');
  const nodes = Object.fromEntries(['Ask', 'AskText', 'AskOptions', 'AskMeta', 'AskAnswer', 'AskHead'].map(name => ['stewardDrawer' + name, document.createElement('div')]));
  const names = { byId: id => nodes[id], clear: node => { node.textContent = ''; return node; }, asksYouNow: () => ({ kind: 'permission', toolName: 'web_fetch', tier: 'read', texts: [] }), askOptionReplies: () => [],
    ASK_HEAD_KEYS: { permission: 'stewardShell.drawer.asksYouPermission' }, ASK_TIER_KEYS: { read: 'stewardShell.drawer.askTier.read' }, press: { changed() {} }, questionTakesWords: () => false, askWords: { paint() {} },
    session: null, missionRow: null, sessionId: 's2', doc: () => document, threadToolLabel: name => name, describePermission, isNextLook, el, t };
  const meta = pending => {
    new Function(...Object.keys(names), 'pendingForThread', 'let askSignature = "", askPainted = "";' + functionBlock(readJs('steward-drawer.js'), 'appendAskMeta') + '\n' + functionBlock(readJs('steward-drawer.js'), 'renderAsk') + '\nrenderAsk();')(...Object.values(names), pending);
    return nodes.stewardDrawerAskMeta.children[0].textContent;
  };
  assert.equal(meta(request), why);
  assert.ok(meta({ ...request, carriesData: false }).includes(t('stewardShell.drawer.askTier.read')), '普通的读网页照旧');
});

test('⑰ Esc：先收小窗；窗口刚收走的那一秒里再按不算数，过后才轮到别人', async ctx => {
  const desk = await promptDesk(ctx);
  assert.equal(desk.domain.escapePrompt(), false, '什么都没有：不拦');
  desk.pending = [desk.row('p1', 's2', 'file_write', 'edit', { input: { path: 'a.md', content: 'x' } })];
  await desk.reconcile();
  const panel = desk.dock().querySelector('.prompt-dock-panel');
  assert.equal(panel.hidden, false, '前提：别的线程来要，小窗自己展开');
  assert.equal(desk.domain.escapePrompt(), true);
  assert.equal(panel.hidden, true, '收起来了');
  assert.equal(desk.domain.escapePrompt(), true, '连按的第二下');
  desk.skew += 1100;
  assert.equal(desk.domain.escapePrompt(), false);
  desk.domain.settlePrompt('p1');
  desk.ask('p2', 'file_write', 'edit');
  desk.window().__cancel();                    // app.js 的全局 Esc 关弹窗走这个口
  assert.equal(desk.window(), null);
  assert.equal(desk.domain.escapePrompt(), true, '修前这一下把回合停了，问题和写了一半的回答都没了');
  desk.skew += 1100;
  assert.equal(desk.domain.escapePrompt(), false);
  assert.deepEqual(desk.decided, [], '收起来不是替他答');
});

test('⑰ 从小窗里点开的窗口关掉之后，焦点回到输入框，不是齿轮', async ctx => {
  const desk = await promptDesk(ctx);
  desk.pending = [desk.row('p1', 's2', 'file_write', 'edit'), desk.row('p2', 's2', 'file_edit', 'edit')];
  await desk.reconcile();
  const open = async id => {
    const row = desk.dock().querySelectorAll('.pd-row').find(n => n.dataset.interventionId === id);
    row.focus(); row.click();
    await new Promise(r => setTimeout(r, 20));   // 弹窗把焦点放进自己里面是下一拍的事
    assert.ok(desk.window().contains(document.activeElement), '前提：焦点在弹窗里');
  };
  await open('p1');
  assert.equal(desk.window()?.dataset.interventionId, 'p1');
  desk.window().__cancel();
  assert.equal(document.activeElement?.id, 'promptInput', 'Esc 收起');
  desk.dock().querySelector('.prompt-dock-pill').click();
  await open('p2');
  await desk.allow();
  assert.equal(document.activeElement?.id, 'promptInput', '答完');
});

test('⑰ 正在录音：窗口等录完再弹，先只在右下角', async ctx => {
  const desk = await promptDesk(ctx);
  const mic = document.mount('button', 'composerVoiceBtn', 'composer-voice');
  ctx.after(() => mic.remove());
  for (const phase of ['starting', 'warming', 'recording', 'transcribing']) {
    mic.dataset.state = phase;
    desk.ask('p-' + phase, 'file_write', 'edit');
    assert.equal(desk.window(), null, phase);
    assert.equal(desk.dock().hidden, false);
    desk.domain.settlePrompt('p-' + phase);
    desk.pending = [desk.row('r-' + phase, 's2', 'file_write', 'edit')];
    await desk.reconcile();
    assert.equal(desk.dock().hidden, false);
    assert.equal(desk.dock().querySelector('.prompt-dock-panel').hidden, true, phase + '：别的线程来要，名单也不自己展开（按 Esc 收它会丢掉正在说的话）');
    desk.pending = [];
    desk.domain.settlePrompt('r-' + phase);
  }
  mic.dataset.state = 'idle';
  desk.ask('p1', 'file_write', 'edit');
  assert.equal(desk.window()?.dataset.interventionId, 'p1');
});

// ── ② 会话改名 ／ ④ 删模型行（navigation-controls 域）────────────────────────────────────────────
test('② 会话改名：保存失败时浮层留着、名字还在、报原因；成功才关', async () => {
  const { createNavigationControlsDomain } = await load('navigation-controls.js');
  const calls = [];
  let fail = true;
  const nav = createNavigationControlsDomain({
    patchSession: async (id, patch) => { calls.push([id, patch]); await flush(1); if (fail) throw new Error('会话正被另一个窗口改写'); },
  });
  const anchor = document.mount('button', 'renameAnchor');
  nav.openRenamePopover(anchor, { id: 'sess_1', title: '旧名字' });
  const pop = document.body.querySelector('.rename-pop');
  assert.ok(pop, '改名浮层开出来了');
  const input = pop.querySelector('input.rename-input');
  const okBtn = pop.querySelector('button.primary');
  input.value = '新名字';
  clearToasts();
  okBtn.click(); okBtn.click();                          // 连点：在飞时只发一发
  await flush();
  assert.deepEqual(calls, [['sess_1', { title: '新名字' }]]);
  assert.equal(pop.isConnected, true, '失败：浮层不关');
  assert.equal(input.value, '新名字', '刚敲的名字还在');
  assert.equal(input.disabled, false);
  assert.equal(okBtn.disabled, false);
  assert.deepEqual(toasts(), [{ text: '会话正被另一个窗口改写', kind: 'err' }]);
  fail = false;
  okBtn.click(); await flush();
  assert.equal(pop.isConnected, false, '成功才关');
  anchor.remove();
});

test('④ 删模型行：saveConfigPartial 返回 false（不抛）时撤回乐观更新、不报「已删除」', async () => {
  const { createNavigationControlsDomain } = await load('navigation-controls.js');
  const { state } = await load('state.js');
  const config = {
    extraModels: ['m1|模型一', 'm2'], knownModels: ['m3'], model: 'm1',
    providers: [{ id: 'p1', model: 'x1', models: [{ id: 'x1' }, { id: 'x2' }], hiddenModels: [] }],
  };
  state.config = JSON.parse(JSON.stringify(config));
  let saves = 0;
  const nav = createNavigationControlsDomain({ saveConfigPartial: async () => { saves += 1; return false; } });
  clearToasts();
  await nav.modelMenuExtras.onDelete('m1', { engine: 'claude' });
  await nav.modelMenuExtras.onDelete('x1', { engine: 'openai', providerId: 'p1' });
  assert.equal(saves, 2);
  assert.deepEqual(state.config, config, '两组都退回原样（命令行那组的 model、provider 那组的 models/hiddenModels/model）');
  assert.deepEqual(toasts().filter(x => x.kind === 'ok'), [], '没存进去就不报成功');
});

test('② 左栏置顶：写失败有人接 —— 报原因，不是一条没人接的 rejection', async () => {
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { state } = await load('state.js');
  const rail = document.mount('div', 'railList');
  const pin = document.createElement('button');
  pin.dataset.sessionAction = 'pin'; pin.dataset.sessionId = 'sess_9';
  rail.appendChild(pin);
  state.sessions = [{ id: 'sess_9', title: 'x', pinned: false }];
  const domain = createSessionExperienceDomain({ apiErrText: e => `失败:${e.status}` });
  assert.equal(domain.bindRailSessionActions(), true);
  const unhandled = [];
  const onUnhandled = reason => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  apiHandler = () => httpError(409, { ok: false, error: 'busy' });
  clearToasts();
  try {
    pin.click();
    await flush(10);
  } finally { process.off('unhandledRejection', onUnhandled); }
  assert.deepEqual(unhandled, []);
  assert.deepEqual(toasts(), [{ text: '失败:409', kind: 'err' }]);
  rail.remove();
});

// 2026-10:playbook 弹窗的必填项 —— 标了 required 的输入留空时不发出去(修前清理下载这类卡片的文件夹留空照发),
// 报一句缺哪一项、弹窗留着;没标 required 的仍可留空。
test('⑦ playbook 弹窗：required 的输入留空不发出去，填上才发', async () => {
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { state } = await load('state.js');
  const modal = await load('modal.js');
  const sent = [];
  state.streaming = false;
  const domain = createSessionExperienceDomain({
    buildModal: (title, body, foot) => modal.buildModal({ title, body, foot }),
    sendPrompt: async prompt => { sent.push(prompt); },
  });
  const pb = { id: 'pb-demo', title: '清理', promptTemplate: '清理 {folder} 备注 {note}', inputs: [
    { key: 'folder', label: '文件夹', type: 'folder', required: true }, { key: 'note', label: '备注', type: 'text' }] };
  const before = document.body.querySelectorAll('.modal-backdrop').length;
  domain.openPlaybookModal(pb);
  await flush();
  const all = document.body.querySelectorAll('.modal-backdrop');
  const backdrop = all[all.length - 1];
  assert.equal(all.length, before + 1, '弹窗开出来了');
  const [folder] = backdrop.querySelectorAll('.pb-field-input');
  const labels = backdrop.querySelectorAll('.pb-field-label').map(n => n.textContent);
  assert.deepEqual(labels, ['文件夹 *', '备注'], '必填项标星,选填项不标');
  const go = backdrop.querySelectorAll('button.primary')[0];
  clearToasts();
  go.onclick();
  await flush();
  assert.deepEqual(sent, [], '必填项空着不发');
  assert.equal(backdrop.isConnected, true, '弹窗留着,填完还能发');
  assert.equal(toasts().length, 1);
  assert.equal(toasts()[0].kind, 'err');
  folder.value = 'D:/Downloads';
  go.onclick();
  await flush();
  assert.deepEqual(sent, ['清理 D:/Downloads 备注 '], '必填项填上就发;选填项留空照旧可以');
});

// 3.1:GET /api/playbooks 不再等冷能力探测 —— 开机先画卡,能力没定(capabilitiesPending)的卡是「正在检测」(中性、可点、不灰),
// 隔一会儿再取,定了就停;有界;重取时卡片没变不动 DOM、变了只换任务卡那一段;显式刷新重置这一串,旧回包不覆盖新的。
test('⑭ 首页任务卡：能力没定先画、隔一会儿再取、定了就停；有界；显式刷新重置、旧回包不覆盖', async () => {
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { state } = await load('state.js');
  const i18n = await load('i18n.js');
  await i18n.setLocale('zh-CN');
  const domain = createSessionExperienceDomain({ playbookStatusText: pb => (pb.status === 'unknown' ? '状态未知' : '') });
  const desk = status => ({ id: 'pb-desk', title: '桌面卡', requires: ['desktopMcp'], uiMode: 'both', status, available: true, unavailableReason: '', missingCaps: [] });
  const plain = { id: 'pb-plain', title: '普通卡', requires: [], uiMode: 'both', status: 'available', available: true, unavailableReason: '', missingCaps: [] };
  let reply = () => ({ ok: true, playbooks: [desk('unknown'), plain], capabilitiesPending: true });
  const calls = () => apiCalls.filter(c => c.url.endsWith('/api/playbooks')).length;
  apiHandler = url => (url.endsWith('/api/playbooks') ? reply() : { ok: true });
  state.currentSession = null;
  state.status = state.status || {};   // 起始页在配置到手之前只画「正在加载」；清单总是在那之后才取
  state.sessions = [{ id: 'sess_pb' }];
  const shared = document.getElementById('messages');   // ⑬ 留下的那一个先摘下,收尾再挂回去
  if (shared) shared.remove();
  const box = document.mount('div', 'messages');
  box.appendChild(domain.buildEmptyState());
  const card = () => box.querySelectorAll('.pb-card').find(n => n.textContent.includes('桌面卡'));
  test.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const before = calls();
    await domain.refreshPlaybooks();
    await flush();
    assert.equal(calls() - before, 1);
    assert.equal(card().tagName, 'BUTTON', '能力没定的卡可点(不是置灰的 div)');
    assert.equal(card().classList.contains('unavailable'), false);
    const status = card().querySelector('.pb-card-status');
    assert.equal(status.textContent, i18n.t('skills.status.checking'), '说「正在检测」,不说「未检测到」');
    assert.match(status.textContent, /^正在检测/, '译文在目录里(不是缺键占位)');
    assert.equal(status.dataset.status, 'unknown');
    assert.equal(card().querySelector('.pb-card-reason'), null, '没有 ⛔ 原因行');
    const wrap = box.querySelector('.empty-state');
    const section = box.querySelector('.pb-section');
    test.mock.timers.tick(1999); await flush();
    assert.equal(calls() - before, 1, '2 s 之内不重取');
    test.mock.timers.tick(1); await flush();
    assert.equal(calls() - before, 2, '隔 2 s 重取一次');
    assert.equal(box.querySelector('.pb-section'), section, '卡片没变:不动 DOM');
    reply = () => ({ ok: true, playbooks: [desk('available'), plain], capabilitiesPending: false });
    test.mock.timers.tick(2000); await flush();
    assert.equal(calls() - before, 3);
    assert.equal(box.querySelector('.empty-state'), wrap, '首屏其余部分不重建');
    assert.notEqual(box.querySelector('.pb-section'), section, '卡片变了:只换任务卡那一段');
    assert.equal(card().querySelector('.pb-card-status'), null, '定了:可用的卡不出状态行');
    test.mock.timers.tick(120000); await flush();
    assert.equal(calls() - before, 3, '定了就停');

    // 有界:一直没定也只重取 PLAYBOOK_PENDING_RETRY_MS 那几拍;预算用完不再说「正在检测」。
    reply = () => ({ ok: true, playbooks: [desk('unknown'), plain], capabilitiesPending: true });
    const bounded = calls();
    await domain.refreshPlaybooks();
    await flush();
    for (let i = 0; i < 20; i++) { test.mock.timers.tick(10000); await flush(); }
    assert.equal(calls() - bounded, 8, '显式 1 次 + 重取 7 次,之后不再取');
    assert.equal(card().querySelector('.pb-card-status').textContent, '状态未知', '预算用完:回到「状态未知」');
    assert.equal(card().tagName, 'BUTTON');

    // 显式刷新重置这一串;在飞的旧重取后到也不覆盖新的。
    const gate = deferred();
    await domain.refreshPlaybooks();
    await flush();
    reply = () => gate.promise;
    test.mock.timers.tick(2000); await flush();   // 第一拍重取发出,回包被捏住
    reply = () => ({ ok: true, playbooks: [desk('available'), plain], capabilitiesPending: false });
    await domain.refreshPlaybooks();
    await flush();
    gate.resolve({ ok: true, playbooks: [desk('unknown')], capabilitiesPending: true });
    await flush();
    assert.deepEqual(state.playbooks.map(p => [p.id, p.status]), [['pb-desk', 'available'], ['pb-plain', 'available']], '后到的旧回包不覆盖');
    const settled = calls();
    test.mock.timers.tick(120000); await flush();
    assert.equal(calls(), settled, '旧回包不再续排重取');
  } finally {
    test.mock.timers.reset();
    box.remove();
    if (shared) document.body.appendChild(shared);
    state.sessions = [];
    state.playbooks = [];
  }
});

// 3.2.1 走查 41：按钮替他说的那句话不是他手上正在写的那条，附件是给后者的。断言走 app.js 递给两个模块的那只函数：
// 只看模块自己多传了一个参数，app.js 那一层把它丢了也照样绿。
test('⑮ 「继续」条、错误卡与停下的回答上的「接着做」：托盘里等着的附件不跟着走', async ctx => {
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { createChatStaticRenderer } = await load('chat-static-renderer.js');
  const { state } = await load('state.js');
  const { t } = await load('i18n.js');
  const had = state.currentSession, file = { id: 'f1', name: 'contract.pdf' };
  const banner = document.mount('div', 'resumeBanner', 'hidden');
  ctx.after(() => { banner.remove(); state.currentSession = had; state.resumable = null; });
  const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };
  let chat;
  const scope = { drafts: {}, t, el, sendPrompt: (...args) => chat.runtime.sendPrompt(...args) };
  const domain = createSessionExperienceDomain({ ...appWiring('createSessionExperienceDomain', scope), currentEngineMeta: () => ({}) });
  const still = createChatStaticRenderer(appWiring('createChatStaticRenderer', scope));
  const buttons = {
    banner: () => { state.currentSession = { id: 'A' }; state.resumable = { dangling: true, kind: 'interrupted', turnSeq: 1 }; domain.renderResumeBanner(); return banner.querySelector('.resume-banner-btn'); },
    errorCard: () => domain.errorCard('network_down', 'terminated', false, { progressed: true }).querySelector('[data-act="resume"]'),
    stopped: () => still.stoppedNote().querySelector('.turn-stopped-resume'),
  };
  const seen = {}, right = { said: t('chat.resume.prompt'), sent: [], tray: ['contract.pdf'], box: '这份合同里' };
  for (const [name, button] of Object.entries(buttons)) {
    chat = chatRuntime(); chat.choose('A'); chat.state.attachments = [file]; chat.nodes.promptInput.value = '这份合同里';
    button().click(); await flush();
    const body = chat.streams[0].body, names = files => Array.from(files, item => item.name);
    seen[name] = { said: body.message, sent: names(body.attachments), tray: names(chat.state.attachments), box: chat.nodes.promptInput.value };
  }
  assert.deepEqual(seen, { banner: right, errorCard: right, stopped: right });
});

test('⑮乙 停止键停下的那一轮：app.js 把是哪一种停止也递给写那句话的函数', () => {
  const any = new Proxy(function () {}, { get: () => any, apply: () => any });
  const { stoppedNote } = appWiring('createChatStreamRuntime', { drafts: any, lines: any, createFolderWait: any, createMemoryBadgeAttacher: any, stoppedNote: by => 'by ' + by });
  assert.equal(stoppedNote('key'), 'by key');
});

test('⑯乙 刚点开、还没载入完的线程：批量弹窗等它打开，列出同一文件夹里别的线程，不说没有', async ctx => {
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { state } = await load('state.js');
  const modal = await load('modal.js');
  const had = { currentSession: state.currentSession, sessions: state.sessions, openingThread: state.openingThread };
  ctx.after(() => Object.assign(state, had));
  const row = id => ({ id, title: id, cwd: 'C:\\work' });
  Object.assign(state, { currentSession: null, openingThread: null, sessions: [row('SLOW'), row('OTHER')] });
  let arrive; const loaded = new Promise(done => { arrive = done; });
  apiHandler = async url => {
    if (url.endsWith('/api/session/thread-batch')) return { ok: true, plans: [] };
    if (url.includes('/api/sessions/SLOW')) { await loaded; return { ok: true, session: { ...row('SLOW'), messages: [] } }; }
    return { ok: true, sessions: state.sessions, missions: [] };
  };
  const domain = createSessionExperienceDomain({ buildModal: (title, body, foot) => modal.buildModal({ title, body, foot }) });
  const opening = domain.openSession('SLOW').catch(() => {});
  const shown = domain.openThreadBatchModal(); await flush(5);
  const names = () => document.body.querySelectorAll('.modal-backdrop').pop().querySelectorAll('.thread-batch-row select').length;
  assert.equal(names(), 0); arrive(); await Promise.all([opening, shown]);
  assert.equal(names(), 1, '那条打开以后，同文件夹里另一条列出来了');
});

test('⑯ 批量弹窗里删掉眼前的线程：给它的半句不带走，之后打的字跟着进下一条；改名的、没删成的不算', async ctx => {
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { createComposerDrafts } = await load('composer-drafts.js');
  const { state } = await load('state.js');
  const modal = await load('modal.js');
  const had = { currentSession: state.currentSession, sessions: state.sessions }, gone = [];
  const box = Object.assign(new EventTarget(), { value: '' }), type = text => { box.value = text; box.dispatchEvent(new Event('input')); };
  const drafts = createComposerDrafts({ input: box, currentId: () => state.currentSession?.id || '', storage: memoryStore(), tabStorage: memoryStore(), documentRef: document });
  const heard = event => gone.push([event.detail.id, state.currentSession]);
  document.addEventListener('ruyi:thread-gone', heard);
  ctx.after(() => { document.removeEventListener('ruyi:thread-gone', heard); Object.assign(state, had); });
  const show = id => { state.currentSession = { id, messages: [] }; document.dispatchEvent(new CustomEvent('ruyi:thread-shown', { detail: {} })); };
  const row = (sessionId, action, title) => ({ sessionId, action, oldTitle: title, title });
  const plan = { id: 'plan_1', items: [row('A', 'delete', '甲'), row('B', 'rename', '乙'), row('C', 'delete', '丙'), row('D', 'delete', '丁')] };
  apiHandler = (url, options = {}) => {
    if (!url.endsWith('/api/session/thread-batch')) return { ok: true, sessions: [], missions: [] };
    return JSON.parse(options.body).operation === 'pending' ? { ok: true, plans: [plan] } : { ok: true, results: [
      { sessionId: 'A', action: 'delete', status: 'applied' }, { sessionId: 'B', action: 'rename', status: 'applied' },
      { sessionId: 'C', action: 'delete', status: 'refused', reason: 'thread_batch.target_busy' }, { sessionId: 'D', action: 'delete', status: 'applied' }] };
  };
  const domain = createSessionExperienceDomain({ buildModal: (title, body, foot) => modal.buildModal({ title, body, foot }) });
  show('C'); type('给丙的'); show('D'); type('给丁的'); show('A'); type('给甲的半句');
  // 对话里那枚「核对所选更改」：早就处理过的提案，窗口什么也不摆（里面可能是删除线程），只告诉那枚钮；这一份处理完也告诉它。
  const over = [], windows = document.body.querySelectorAll('.modal-backdrop').length;
  await domain.openThreadBatchModal('plan_0', () => over.push('plan_0')); assert.deepEqual([over, document.body.querySelectorAll('.modal-backdrop').length], [['plan_0'], windows]);
  await domain.openThreadBatchModal('plan_1', () => over.push('plan_1')); assert.deepEqual(over, ['plan_0']);
  const backdrop = document.body.querySelectorAll('.modal-backdrop').pop();
  backdrop.querySelector('.thread-batch-footer button.danger').click(); await flush(20);
  assert.deepEqual(over, ['plan_0', 'plan_1']); assert.deepEqual(gone, [['A', null], ['D', null]], '删成的那几条，说的时候眼前已经没有线程');
  type('请看这份合同'); show('NEW');
  assert.equal(box.value, '请看这份合同', '删了以后写的归接下来打开的那一条');
  assert.equal(drafts.draftOf('A'), ''); assert.equal(drafts.draftOf('D'), ''); assert.equal(drafts.draftOf('C'), '给丙的');
  backdrop.__cancel?.(); backdrop.remove();
});

// ── ⑤⑥ 工作流：编辑器与运行监控（agent-workflows 域）────────────────────────────────────────────
const WF = { id: 'wf_demo', title: '演示', description: '', source: 'personal', nodes: [{ id: 'step_1', task: '读 README', role: 'worker', dependsOn: [], failurePolicy: 'block' }] };
async function workflowsDomain(extra = {}) {
  const { createAgentWorkflowsDomain } = await load('agent-workflows.js');
  const modal = await load('modal.js');
  return createAgentWorkflowsDomain({
    buildModal: (title, body, foot, onCancel, opts = {}) => modal.buildModal({ title, body, foot, onCancel, dirty: opts.dirty }),
    ...extra,
  });
}

test('⑤ 工作流编辑器：「保存并运行」在飞时两枚按钮锁住，连点只存一次、只起一个 run', async () => {
  const { state } = await load('state.js');
  state.currentSession = { id: 'sess_wf' };
  const saveGate = deferred();
  const posts = [];
  apiHandler = (url, options) => {
    if (url.includes('/api/agent-workflows') && options.method === 'POST') { posts.push(url); return saveGate.promise; }
    if (url.includes('/api/agent-workflow/launch')) { posts.push(url); return { ok: true, runId: 'run_1' }; }
    if (url.includes('/api/agent-workflows')) return { ok: true, workflows: [WF] };
    if (url.includes('/api/agent-roles')) return { ok: true, roles: [] };
    return { ok: true, runs: [] };
  };
  const wf = await workflowsDomain();
  await wf.openWorkflowEditor('wf_demo');
  const backdrop = document.body.querySelectorAll('.modal-backdrop').pop();
  const run = backdrop.querySelector('.workflow-editor-foot button.primary');
  const save = backdrop.querySelectorAll('.workflow-editor-foot-right button')[1];
  run.click(); await flush();
  run.click(); save.click(); await flush();
  assert.equal(run.disabled, true, '在飞时「保存并运行」锁住');
  assert.equal(save.disabled, true, '「保存」一起锁住（两路写同一份草稿）');
  saveGate.resolve({ ok: true, workflow: WF });
  await flush(20);
  assert.deepEqual(posts.map(u => u.replace(/\?.*$/, '')), ['/api/agent-workflows', '/api/agent-workflow/launch'], '只存一次、只起一个 run');
  assert.equal(backdrop.isConnected, false);
});

test('⑪ 工作流编辑器：没改过点背影直接关；改过先问', async () => {
  apiHandler = url => (url.includes('/api/agent-workflows') ? { ok: true, workflows: [WF] } : { ok: true, roles: [] });
  const wf = await workflowsDomain();
  confirmCalls.length = 0;
  await wf.openWorkflowEditor('wf_demo');
  let backdrop = document.body.querySelectorAll('.modal-backdrop').pop();
  backdrop.dispatchEvent(fakeEvent('mousedown', { target: backdrop }));
  assert.equal(backdrop.isConnected, false, '没改过：直接关');
  assert.equal(confirmCalls.length, 0);
  await wf.openWorkflowEditor('wf_demo');
  backdrop = document.body.querySelectorAll('.modal-backdrop').pop();
  const title = backdrop.querySelectorAll('.workflow-meta input')[1];
  title.value = '改过的名字';
  confirmAnswer = false;
  backdrop.dispatchEvent(fakeEvent('mousedown', { target: backdrop }));
  assert.equal(backdrop.isConnected, true, '改过：答「不」就留着');
  assert.equal(confirmCalls.length, 1);
  confirmAnswer = true;
  backdrop.__cancel();
  assert.equal(backdrop.isConnected, false);
});

test('⑥ 运行监控：数据没变不重建（按钮节点与焦点保住，只刷时长读数）；变了才重建；未知状态退回原值', async () => {
  const { state } = await load('state.js');
  const { t } = await load('i18n.js');
  state.currentSession = { id: 'sess_runs' };
  state.config = { monitorIncremental: false };
  const host = document.mount('div', 'agentRunsList');
  const startedAt = new Date(Date.now() - 65_000).toISOString();
  const runOf = (n1Status = 'running') => ({
    id: 'run_1', status: 'running', live: true, createdAt: startedAt, eventSeq: 3,
    nodes: [
      { id: 'n1', status: n1Status, task: '读 README', startedAt, progressLog: [] },
      { id: 'n2', status: 'brand_new_state', task: '后端新加的状态' },
    ],
  });
  let payload = runOf();
  apiHandler = url => (url.includes('/api/agent-runs') ? { ok: true, runs: [JSON.parse(JSON.stringify(payload))] } : { ok: true });
  const wf = await workflowsDomain();
  await wf.loadAgentRuns(true);
  const card = host.querySelector('.agent-run-card');
  assert.ok(card, '画出了 run 卡');
  const pause = card.querySelector('.agent-run-controls button');
  assert.ok(pause, '运行中的 run 有「暂停」');
  pause.focus();
  const labels = card.querySelectorAll('.wf-node-status-label').map(n => n.textContent);
  assert.deepEqual(labels, [t('workflow.node.status.running'), 'brand_new_state'], '没有译文的状态上屏原值，不是 [workflow.node.status.xxx]');
  const time = card.querySelector('.ar-agg-time');
  const before = time.textContent;

  const realNow = Date.now;
  Date.now = () => realNow() + 10_000;                  // 过了 10 秒，数据一个字没变
  try { await wf.loadAgentRuns(true); } finally { Date.now = realNow; }
  assert.equal(card.isConnected, true, '同一份数据：卡片节点没被拆掉重建');
  assert.equal(pause.isConnected, true, '「暂停」还是同一枚按钮（按下未抬起的点击不会落空）');
  assert.equal(document.activeElement, pause, '焦点还在「暂停」上');
  assert.notEqual(host.querySelector('.ar-agg-time').textContent, before, '已运行时长就地刷新了');

  payload = runOf('succeeded');                          // 数据真变了
  await wf.loadAgentRuns(true);
  assert.equal(card.isConnected, false, '数据变了照常重建');
  assert.ok(host.querySelector('.agent-run-card'));
  host.remove();
});

test('⑥ 运行监控轮询：页签还挂着 active 但列表不在屏上（视角切走／右栏收起）时，这一拍不拉', async () => {
  const { state } = await load('state.js');
  state.currentSession = { id: 'sess_poll' };
  state.config = {};
  const pane = document.mount('div', 'toolPaneForTest', 'tool-pane');
  const tabs = document.createElement('div'); tabs.className = 'tool-tabs'; pane.appendChild(tabs);
  const tab = document.createElement('button'); tab.dataset.tab = 'agent-runs'; tab.className = 'active'; tabs.appendChild(tab);
  const host = document.mount('div', 'agentRunsList');
  apiHandler = () => ({ ok: true, runs: [] });
  const wf = await workflowsDomain();
  const count = () => apiCalls.filter(c => c.url.includes('/api/agent-runs')).length;
  try {
    host.rects = [];                                     // display:none 链上：没有盒子
    let n = count();
    wf.updateAgentRunsPolling('agent-runs'); await flush();
    assert.equal(count(), n, '不在屏上：不拉');
    host.rects = [{ width: 300, height: 200 }];
    n = count();
    wf.updateAgentRunsPolling('agent-runs'); await flush();
    assert.equal(count(), n + 1, '在屏上：照常拉');
  } finally {
    tab.className = '';
    wf.updateAgentRunsPolling('files');                  // 停表，别让 2 秒心跳拖住测试进程
    pane.remove(); host.remove();
  }
});

test('运行监控换进程：可见面立即全量重取，旧增量不能盖新快照，隐藏面下次仍强制全量', async () => {
  const { state } = await load('state.js');
  const { t } = await load('i18n.js');
  state.currentSession = { id: 'epoch_monitor' }; state.config = { monitorIncremental: true };
  const pane = document.mount('div', 'epochPane', 'tool-pane');
  const tabs = document.createElement('div'); tabs.className = 'tool-tabs'; pane.appendChild(tabs);
  const tab = document.createElement('button'); tab.dataset.tab = 'agent-runs'; tab.className = 'active'; tabs.appendChild(tab);
  const host = document.mount('div', 'agentRunsList');
  host.rects = [{ width: 300, height: 200 }];
  const wf = await workflowsDomain(); const handlers = new Map();
  wf.setAgentRunsEventStream({ on: (name, fn) => handlers.set(name, fn) });
  const run = { id: 'epoch_run', status: 'running', live: true, eventSeq: 1, nodes: [{ id: 'n', status: 'running', task: 'OLD_FACT' }] };
  apiHandler = () => ({ ok: true, runs: [run] }); await wf.loadAgentRuns(true);
  const old = deferred(), fresh = deferred(); const calls = [];
  apiHandler = url => { calls.push(url); return url.includes('view=digest') ? old.promise : fresh.promise; };
  const pending = wf.loadAgentRuns(); await flush();
  handlers.get('server.instance')({ serverInstanceId: 'B', previousServerInstanceId: 'A' }); await flush();
  assert.equal(calls.length, 2); assert.ok(calls[0].includes('view=digest')); assert.ok(!calls[1].includes('view=digest'), 'epoch bypasses digest and requests authoritative full runs');
  assert.ok(host.textContent.includes(t('workflow.health.restarting')));
  fresh.resolve({ ok: true, runs: [{ ...run, nodes: [{ id: 'n', status: 'running', task: 'NEW_FACT' }] }] }); await flush(10);
  assert.ok(host.textContent.includes('NEW_FACT')); assert.equal(host.querySelector('.workflow-read-health'), null);
  old.resolve({ ok: true, runs: [] }); await pending;
  assert.ok(host.textContent.includes('NEW_FACT'), 'late pre-epoch empty digest cannot delete the authoritative run');
  host.rects = []; const before = calls.length;
  handlers.get('server.instance')({ serverInstanceId: 'C', previousServerInstanceId: 'B' }); await flush();
  assert.equal(calls.length, before, 'active tab in a hidden pane adds no poller or immediate request');
  await wf.loadAgentRuns(); assert.ok(!calls.at(-1).includes('view=digest'), 'next ordinary read remains forced full');
  pane.remove(); host.remove();
});

test('运行读取质量：失败和畸形成功保留快照与待审批；有效空列表才能清空', async () => {
  const { state } = await load('state.js');
  const { t } = await load('i18n.js');
  state.currentSession = { id: 'quality_top' }; state.config = { monitorIncremental: false };
  const host = document.mount('div', 'agentRunsList');
  const run = { id: 'quality_run', status: 'running', live: true, nodes: [], taskPool: [{ id: 'pending', status: 'proposed', task: 'Keep pending' }] };
  apiHandler = () => ({ ok: true, runs: [run] });
  const wf = await workflowsDomain(); await wf.loadAgentRuns(true);
  apiHandler = () => httpError(503, { error: 'offline' }); await wf.loadAgentRuns(true);
  assert.ok(host.querySelector('.agent-run-card'), 'failure retains the known run');
  assert.ok(host.textContent.includes('Keep pending'), 'pending facts remain visible');
  assert.ok(host.textContent.includes(t('workflow.health.listStale')));
  apiHandler = () => ({ ok: true, runs: null }); await wf.loadAgentRuns(true);
  assert.ok(host.querySelector('.agent-run-card'), 'malformed 200 is not an authoritative empty list');
  assert.ok(host.textContent.includes(t('workflow.health.listStale')));
  for (const malformed of [{ id: run.id, nodes: [] }, { ...run, nodes: [null] }, { ...run, nodes: [{ id: '', status: 'running' }] }, { ...run, live: 'true' }]) {
    apiHandler = () => ({ ok: true, runs: [malformed] }); await wf.loadAgentRuns(true);
    assert.ok(host.querySelector('.pool-section'), 'malformed run does not remove known pending decisions');
    assert.ok(host.textContent.includes(t('workflow.health.listStale')));
  }
  apiHandler = () => ({ ok: true, runs: [] }); await wf.loadAgentRuns(true);
  assert.equal(host.querySelector('.agent-run-card'), null);
  assert.equal(host.textContent, t('workflow.empty'));
  host.remove();
});

test('运行详情与事件失败：首次保留digest身份，错误事件不能污染旧节点，恢复才撤读取质量', async () => {
  const { state } = await load('state.js'); const { t } = await load('i18n.js');
  state.currentSession = { id: 'quality_detail' }; state.config = {};
  const host = document.mount('div', 'agentRunsList');
  const run = { id: 'detail_run', status: 'running', live: true, eventSeq: 1, nodes: [{ id: 'n', status: 'running', progressLog: [{ text: 'Known progress' }] }] };
  let detailFails = true, seq = 1;
  apiHandler = url => {
    if (url.includes('view=digest')) return { ok: true, runs: [{ id: run.id, status: 'running', live: true, eventSeq: seq }] };
    if (url.includes('/events?')) return { ok: false, events: [{ seq: 2, type: 'node_progress', nodeId: 'n', data: { text: 'POISON' } }] };
    if (detailFails) return httpError(503, { error: 'offline' });
    return { ok: true, run };
  };
  const wf = await workflowsDomain(); await wf.loadAgentRuns();
  assert.ok(host.textContent.includes(t('workflow.health.detailUnavailable', { id: run.id })));
  assert.ok(!host.textContent.includes(t('workflow.empty')), 'unread details are not no workflows');
  detailFails = false; await wf.loadAgentRuns();
  assert.ok(host.textContent.includes('Known progress'));
  assert.equal(host.querySelector('.workflow-read-health'), null);
  const priorHandler = apiHandler;
  for (const patch of [{ live: 'true' }, { paused: 'false' }, { persistenceDegraded: 1 }, { eventSeq: -1 }]) {
    apiHandler = url => url.includes('view=digest') ? { ok: true, runs: [{ id: run.id, status: 'running', live: true, eventSeq: 1, ...patch }] } : priorHandler(url);
    await wf.loadAgentRuns();
    assert.ok(host.textContent.includes(t('workflow.health.listStale')));
    assert.ok(host.querySelector('.agent-run-controls button').textContent.includes(t('workflow.pause')), 'bad digest cannot turn a live run into a recovered/deletable run');
  }
  apiHandler = priorHandler;
  detailFails = true; seq = 2; await wf.loadAgentRuns();
  assert.ok(host.textContent.includes('Known progress'));
  assert.ok(!host.textContent.includes('POISON'), 'ok:false event payload is never applied');
  assert.ok(host.textContent.includes(t('workflow.health.detailStale', { id: run.id })));
  detailFails = false; await wf.loadAgentRuns();
  assert.equal(host.querySelector('.workflow-read-health'), null);
  host.remove();
});

test('运行读取：同会话旧响应和换会话迟到失败都不能污染当前质量或缓存', async () => {
  const { state } = await load('state.js');
  const host = document.mount('div', 'agentRunsList'); state.config = { monitorIncremental: false };
  const wf = await workflowsDomain(); const old = deferred();
  state.currentSession = { id: 'quality_old' }; apiHandler = () => old.promise;
  const pending = wf.loadAgentRuns(true);
  assert.equal(host.textContent, (await load('i18n.js')).t('workflow.health.loading'), 'unresolved first read is not empty');
  state.currentSession = { id: 'quality_new' };
  apiHandler = () => ({ ok: true, runs: [{ id: 'new_run', status: 'succeeded', nodes: [] }] });
  await wf.loadAgentRuns(true);
  old.resolve(httpError(503, { error: 'late' })); await pending;
  assert.equal(host.querySelector('.agent-run-card').dataset.runId, 'new_run');
  assert.equal(host.querySelector('.workflow-read-health'), null);
  const same = deferred(); apiHandler = () => same.promise; const earlier = wf.loadAgentRuns(true);
  apiHandler = () => ({ ok: true, runs: [] }); await wf.loadAgentRuns(true);
  same.resolve({ ok: true, runs: [{ id: 'old_same_session', status: 'running', nodes: [] }] }); await earlier;
  assert.equal(host.querySelector('.agent-run-card'), null, 'older success cannot restore a deleted run');
  assert.equal(host.querySelector('.workflow-read-health'), null);
  host.remove();
});

// ── ⑨ 设置 → 工作区：删掉唯一一行 ─────────────────────────────────────────────────────────────
// 按真实的点击处理器生成候选清单，只有写入成功之后才发布到界面。
test('⑨ 工作区清单删到空：主工作区框跟着清空，补丁里不再把旧路径塞回去', () => {
  const src = readJs('provider-settings.js');
  const rmLine = sliceBlock(src, "rm.addEventListener('click',", '\n');
  const primary = { value: 'D:\\work\\only', tagName: 'INPUT' };
  const ctx = {
    state: { config: { workspaces: [{ path: 'D:\\work\\only', read: true, write: true, execute: true }], allowOutsideWorkspace: false } },
    document: { activeElement: null },
    $: id => (id === 'workspaceInput' ? primary : null),
  };
  vm.createContext(ctx);
  vm.runInContext(`${functionBlock(src, 'syncPrimaryInput')}\n${functionBlock(src, 'workspacePatch')}\nthis.syncPrimaryInput = syncPrimaryInput; this.workspacePatch = workspacePatch;`, ctx);
  ctx.ws = ctx.state.config.workspaces;
  ctx.i = 0;
  ctx.rm = { addEventListener: (_, fn) => fn() };
  ctx.saveWorkspaces = patch => { ctx.patch = patch; };
  vm.runInContext(rmLine, ctx);
  const patch = ctx.patch;
  assert.equal(ctx.state.config.workspaces.length, 1, '等待保存时不发布候选清单');
  ctx.state.config.workspaces = patch.workspaces;
  ctx.syncPrimaryInput();
  assert.equal(primary.value, '', '主工作区框清空');
  assert.deepEqual(JSON.parse(JSON.stringify(patch.workspaces)), [], '清单真的空了（修前旧路径被当成主工作区塞回来）');
  assert.equal(patch.defaultWorkspace, '');
});

test('⑨ 同一目录换斜杠或尾分隔符时保留权限与备注', async () => {
  const { workspaceKey } = await load('util.js');
  const restricted = { path: 'D:\\work\\only', read: true, write: false, execute: false, note: '只读' };
  const state = { config: { workspaces: [{ path: 'D:\\other' }, restricted] } };
  const patch = vm.runInNewContext(`(${functionBlock(readJs('provider-settings.js'), 'workspacePatch')})()`, {
    state, workspaceKey, $: () => ({ value: 'd:/work/only/' }),
  });
  assert.equal(patch.defaultWorkspace, restricted.path);
  assert.equal(patch.workspaces.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(patch.workspaces[0])), restricted);
});

// ── ⑫ 读数 ────────────────────────────────────────────────────────────────────────────────────
test('⑫ fmtTokens / ctxLenBadge：999,500 起不出「1000K」', async () => {
  const { fmtTokens } = await load('util.js');
  assert.equal(fmtTokens(999_499), '999K');
  assert.equal(fmtTokens(999_500), '1M');
  assert.equal(fmtTokens(999_999), '1M');
  assert.equal(fmtTokens(1_000_000), '1M');
  assert.equal(fmtTokens(1_250_000), '1.25M');
  assert.equal(fmtTokens(150_000), '150K');
  const ctxLenBadge = vm.runInNewContext(`(${functionBlock(readJs('navigation-controls.js'), 'ctxLenBadge')})`);
  assert.equal(ctxLenBadge(999_499), '999K');
  assert.equal(ctxLenBadge(999_600), '1M');
  assert.equal(ctxLenBadge(1_048_576), '1M');
  assert.equal(ctxLenBadge(128_000), '128K');
  assert.equal(ctxLenBadge(2_000_000), '2M');
});

test('⑫ 等待时限走复数表：英文「1 minute」「30 seconds」，中文不变', async () => {
  const i18n = await load('i18n.js');
  const waitChoiceLabel = vm.runInNewContext(`(${functionBlock(readJs('provider-settings.js'), 'waitChoiceLabel')})`, { t: i18n.t, tCount: i18n.tCount });
  try {
    await i18n.setLocale('en-US');
    assert.equal(waitChoiceLabel(60_000), '1 minute');
    assert.equal(waitChoiceLabel(300_000), '5 minutes');
    assert.equal(waitChoiceLabel(30_000), '30 seconds');
    assert.equal(waitChoiceLabel(1_000), '1 second');
    await i18n.setLocale('zh-CN');
    assert.equal(waitChoiceLabel(60_000), '1 分钟');
    assert.equal(waitChoiceLabel(30_000), '30 秒');
  } finally { await i18n.setLocale('zh-CN'); }
});

test('⑫ public/ 里没有不带语言参数的 toLocale*String()：时间与千分位跟界面语言走，不跟操作系统', () => {
  const files = ['app.js', ...fs.readdirSync(JS).filter(f => f.endsWith('.js')).map(f => 'js/' + f)];
  const offenders = [];
  for (const file of files) {
    const src = fs.readFileSync(path.join(PUBLIC, file), 'utf8');
    for (const m of src.matchAll(/\.toLocale(?:Date|Time)?String\(\)/g)) offenders.push(`${file}@${src.slice(0, m.index).split('\n').length}`);
  }
  assert.deepEqual(offenders, [], '传 getLocale()（或 <html lang>）');
});

// ── ③ 工作流监控「调整方向」回填 ────────────────────────────────────────────────────────────────
// 发送失败的回填写在输入框的 submit 闭包里（组件只在画布抽屉里现建，没有导出口），按结构判：
// 回填的是这一轮取出来的文本 t2，不是 i18n 函数 t（修前上屏的是 t 的函数源码）。
// 班组走查：草稿现在按成员保存，真实跨成员迟到失败由 crew-experience.browser.e2e.js 验证。
test('③ steer 发送失败回填的是用户敲的那句话', () => {
  const src = readJs('workbench.js');
  const submit = bracedBlock(src, 'const submit = async () =>');
  assert.ok(submit.length > 80, '切到了 submit 闭包');
  assert.match(submit, /const t2 = \(input\.value \|\| ''\)\.trim\(\)/);
  assert.match(submit, /wbSteerDrafts\.set\(draftKey, newer \? `\$\{t2\} \$\{newer\}` : t2\)/);
  assert.match(submit, /inp\.dataset\.draftKey === draftKey/);
  assert.match(submit, /inp\.value = wbSteerDrafts\.get\(draftKey\)/);
  assert.doesNotMatch(submit, /inp\.value = t;/);
});
