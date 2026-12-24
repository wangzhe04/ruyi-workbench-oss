'use strict';
// A small in-memory page for unit tests that import the REAL modules of ruyi-workbench/app/public/js and drive them the
// way a person does (click a row, open its menu, type in the search box). It knows nodes, simple selectors, bubbling
// events and focus. It has no style sheets and no layout: what a rule of CSS hides, a test says through `page.style`
// (getComputedStyle) and `page.rect` (getBoundingClientRect).
//
//   const page = installPage({ lang: 'en-US', width: 1440 });   // sets the browser globals of this process, once
//   page.add('ul', 'railList');  const { createStewardBoard } = await page.load('steward-board.js');
//   page.api = (url, options) => ({ ok: true });                // what the server answers (object or Response)
const fs = require('node:fs'), path = require('node:path');
const { pathToFileURL } = require('node:url');
// RUYI_TEST_PUBLIC: like RUYI_TEST_SERVER_JS (server-internals.js), the page of an older commit, to see a new test fail there.
const PUBLIC = path.resolve(process.env.RUYI_TEST_PUBLIC || path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public'));

const splitTop = (text, at) => {
  const out = []; let depth = 0, quote = '', part = '';
  for (const ch of text) {
    if (quote) { part += ch; if (ch === quote) quote = ''; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    else if (ch === at && !depth) { out.push(part); part = ''; continue; }
    part += ch;
  }
  out.push(part);
  return out.map(item => item.trim()).filter(Boolean);
};
const TOKENS = [
  [/^\*/, () => () => true],
  [/^:scope/, () => (node, scope) => node === scope],
  [/^:(disabled|checked)/, m => node => node[m[1]] === true],
  [/^:hover/, () => () => false],
  [/^:not\(((?:[^()]|\([^()]*\))*)\)/, m => (node, scope) => !matches(node, m[1], scope)],
  [/^#([\w-]+)/, m => node => node.id === m[1]],
  [/^\.([\w-]+)/, m => node => node.classList.contains(m[1])],
  [/^\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/, m => { const want = m[2] ?? m[3] ?? m[4]; return node => { const got = node.getAttribute(m[1]); return want === undefined ? got !== null : got === want; }; }],
  [/^[a-zA-Z][\w-]*/, m => node => node.tagName === m[0].toUpperCase()],
];
function compound(text) {
  const tests = [];
  for (let rest = text; rest;) {
    const hit = TOKENS.map(([re, make]) => [re.exec(rest), make]).find(([m]) => m);
    if (!hit) throw new Error('page-in-memory: selector not supported: ' + text);
    tests.push(hit[1](hit[0])); rest = rest.slice(hit[0][0].length);
  }
  return (node, scope) => tests.every(test => test(node, scope));
}
function matchChain(node, steps, scope) {
  const last = steps[steps.length - 1];
  if (!node || node.nodeType !== 1 || !compound(last)(node, scope)) return false;
  if (steps.length === 1) return true;
  if (steps[steps.length - 2] === '>') return matchChain(node.parentNode, steps.slice(0, -2), scope);
  for (let up = node.parentNode; up; up = up.parentNode) if (matchChain(up, steps.slice(0, -1), scope)) return true;
  return false;
}
function matches(node, selector, scope = node) {
  return splitTop(selector, ',').some(one => matchChain(node, splitTop(one.replace(/>/g, ' > '), ' '), scope));
}
const FLAGS = new Set(['hidden', 'disabled', 'checked', 'open', 'selected']);
const dataName = key => 'data-' + key.replace(/[A-Z]/g, ch => '-' + ch.toLowerCase());

function installPage({ lang = 'en-US', width = 1440, height = 900 } = {}) {
  const page = { width, api: () => ({ ok: true }), calls: [], rect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }), style: () => ({ display: 'block' }), confirm: true };
  let active = null;
  const fire = (node, event) => {
    if (!event.target) event.target = node;
    for (let at = node; at; at = event.bubbles && !event.stopped ? at.parentNode : null) {
      for (const run of [...(at.listeners?.[event.type] || [])]) run.call(at, event);
      if (typeof at['on' + event.type] === 'function') at['on' + event.type](event);
    }
    if (event.bubbles && !event.stopped) for (const run of [...(document.listeners[event.type] || [])]) run(event);
    return !event.defaultPrevented;
  };
  class PageEvent {
    constructor(type, init = {}) { Object.assign(this, { type, bubbles: false, detail: null, defaultPrevented: false }, init); }
    preventDefault() { this.defaultPrevented = true; }
    stopPropagation() { this.stopped = true; }
  }
  class Node {
    constructor(tag, nodeType = 1) {
      Object.assign(this, { nodeType, tagName: String(tag).toUpperCase(), childNodes: [], parentNode: null, listeners: {}, attrs: {}, className: '', id: '', value: '', text: '', scrollTop: 0 });
      for (const flag of FLAGS) this[flag] = false;
      const attrs = this.attrs, node = this;
      this.style = { setProperty(key, value) { this[key] = value; }, removeProperty(key) { delete this[key]; } };
      this.dataset = new Proxy({}, {
        get: (_, key) => (typeof key === 'string' ? attrs[dataName(key)] : undefined), set: (_, key, value) => { attrs[dataName(key)] = String(value); return true; },
        deleteProperty: (_, key) => { delete attrs[dataName(key)]; return true; },
        ownKeys: () => Object.keys(attrs).filter(key => key.startsWith('data-')).map(key => key.slice(5).replace(/-([a-z])/g, (m, ch) => ch.toUpperCase())),
        getOwnPropertyDescriptor: (_, key) => ({ enumerable: true, configurable: true, value: attrs[dataName(key)] }),
      });
      const list = () => node.className.split(/\s+/).filter(Boolean);
      this.classList = {
        contains: name => list().includes(name), add: (...names) => { node.className = [...new Set([...list(), ...names])].join(' '); },
        remove: (...names) => { node.className = list().filter(name => !names.includes(name)).join(' '); },
        toggle(name, on = !this.contains(name)) { if (on) this.add(name); else this.remove(name); return on; },
      };
    }
    get ownerDocument() { return document; }
    get children() { return this.childNodes.filter(node => node.nodeType === 1); }
    get options() { return this.querySelectorAll('option'); }
    get firstChild() { return this.childNodes[0] || null; }
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
    get parentElement() { return this.parentNode; }
    get nextSibling() { const all = this.parentNode ? this.parentNode.childNodes : []; return all[all.indexOf(this) + 1] || null; }
    get isConnected() { let node = this; while (node.parentNode) node = node.parentNode; return node === document.documentElement; }
    get offsetParent() { return this.isConnected && page.style(this).display !== 'none' ? this.parentNode : null; }
    get offsetWidth() { return page.rect(this).width; }
    get offsetHeight() { return page.rect(this).height; }
    get textContent() { return this.nodeType === 3 ? this.text : this.childNodes.map(node => node.textContent).join(''); }
    set textContent(value) { this.replaceChildren(); if (value != null && value !== '') this.appendChild(document.createTextNode(value)); }
    get innerHTML() { return ''; }
    set innerHTML(value) { this.replaceChildren(); }
    getAttribute(name) { if (name === 'class') return this.className || null; if (name === 'id') return this.id || null; if (FLAGS.has(name)) return this[name] ? '' : null; return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null; }
    hasAttribute(name) { return this.getAttribute(name) !== null; }
    setAttribute(name, value) { if (name === 'class') this.className = String(value); else if (name === 'id') this.id = String(value); else if (FLAGS.has(name)) this[name] = true; else this.attrs[name] = String(value); }
    removeAttribute(name) { if (FLAGS.has(name)) this[name] = false; else delete this.attrs[name]; }
    insertBefore(child, before) { child.remove(); const at = before ? this.childNodes.indexOf(before) : -1; child.parentNode = this; if (at < 0) this.childNodes.push(child); else this.childNodes.splice(at, 0, child); return child; }
    appendChild(child) { return this.insertBefore(child, null); }
    append(...items) { for (const item of items) this.appendChild(typeof item === 'string' ? document.createTextNode(item) : item); }
    prepend(...items) { for (const item of items.reverse()) this.insertBefore(typeof item === 'string' ? document.createTextNode(item) : item, this.firstChild); }
    before(...items) { for (const item of items) this.parentNode.insertBefore(item, this); }
    after(...items) { const next = this.nextSibling; for (const item of items) this.parentNode.insertBefore(item, next); }
    replaceChildren(...items) { for (const child of [...this.childNodes]) child.remove(); this.append(...items); }
    removeChild(child) { child.remove(); return child; }
    remove() { if (!this.parentNode) return; this.parentNode.childNodes.splice(this.parentNode.childNodes.indexOf(this), 1); this.parentNode = null; if (active && !active.isConnected) active = null; }
    contains(node) { for (; node; node = node.parentNode) if (node === this) return true; return false; }
    matches(selector) { return matches(this, selector); }
    closest(selector) { for (let node = this; node; node = node.parentNode) if (matches(node, selector, this)) return node; return null; }
    querySelectorAll(selector) { const out = [], walk = node => { for (const child of node.children) { if (matches(child, selector, this)) out.push(child); walk(child); } }; walk(this); return out; }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    addEventListener(type, run) { (this.listeners[type] ||= []).push(run); }
    removeEventListener(type, run) { this.listeners[type] = (this.listeners[type] || []).filter(item => item !== run); }
    dispatchEvent(event) { return fire(this, event); }
    click() { if (!this.disabled) fire(this, new PageEvent('click', { bubbles: true })); }
    focus() { if (this.isConnected && !this.disabled && page.style(this).display !== 'none') active = this; }
    blur() { if (active === this) active = null; }
    select() {}
    setSelectionRange(start) { this.selectionStart = start; }
    scrollIntoView() {}
    getClientRects() { return this.offsetParent ? [page.rect(this)] : []; }
    getBoundingClientRect() { return page.rect(this); }
  }
  const document = {
    nodeType: 9, hidden: false, listeners: {}, get activeElement() { return active || document.body; },
    createElement: tag => new Node(tag), createElementNS: (_, tag) => new Node(tag), createDocumentFragment: () => new Node('#fragment'),
    createTextNode: text => Object.assign(new Node('#text', 3), { text: String(text) }),
    getElementById: id => document.documentElement.querySelectorAll('*').find(node => node.id === id) || null,
    querySelector: selector => document.documentElement.querySelector(selector), querySelectorAll: selector => document.documentElement.querySelectorAll(selector),
    addEventListener(type, run) { (document.listeners[type] ||= []).push(run); },
    removeEventListener(type, run) { document.listeners[type] = (document.listeners[type] || []).filter(item => item !== run); },
    dispatchEvent(event) { for (const run of [...(document.listeners[event.type] || [])]) run(event); return true; },
  };
  document.documentElement = new Node('html'); document.documentElement.lang = lang;
  document.body = document.documentElement.appendChild(new Node('body'));
  const storage = () => { const kept = new Map(); return { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => kept.set(key, String(value)), removeItem: key => kept.delete(key) }; };
  const observers = new Set();
  const windowEvents = {};
  const realInterval = globalThis.setInterval;
  const globals = {
    setInterval: (...args) => { const timer = realInterval(...args); timer.unref(); return timer; },   // the polling of a page must not keep the test process alive
    window: globalThis, document, localStorage: storage(), sessionStorage: storage(), CustomEvent: PageEvent, Event: PageEvent, KeyboardEvent: PageEvent, CSS: { escape: String },
    innerWidth: width, innerHeight: height, requestAnimationFrame: run => setTimeout(run, 0), cancelAnimationFrame: clearTimeout, getComputedStyle: node => page.style(node), confirm: () => page.confirm,
    addEventListener: (type, run) => { (windowEvents[type] ||= []).push(run); }, removeEventListener: (type, run) => { windowEvents[type] = (windowEvents[type] || []).filter(item => item !== run); },
    dispatchEvent: event => { for (const run of [...(windowEvents[event.type] || [])]) run(event); return true; },
    matchMedia: query => { const [, side, px] = /(min|max)-width:\s*(\d+)px/.exec(query) || []; return { get matches() { return side === 'min' ? page.width >= px : side === 'max' ? page.width <= px : false; }, addEventListener() {}, removeEventListener() {} }; },
    MutationObserver: class { constructor(run) { this.run = run; } observe(node) { this.node = node; observers.add(this); } disconnect() { observers.delete(this); } },
    fetch: async (url, options = {}) => {
      const href = String(url?.href || url), locale = /locales\/([\w-]+)\.json/.exec(href)?.[1];
      if (locale) return new Response(fs.readFileSync(path.join(PUBLIC, 'locales', locale + '.json')));
      page.calls.push({ url: href, method: options.headers?.['x-http-method'] || options.method || 'GET', body: options.body ? JSON.parse(options.body) : null });
      const answer = await page.api(href, options);
      return answer instanceof Response ? answer : new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  };
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return Object.assign(page, {
    document, Event: PageEvent,
    add: (tag, id, className = '', parent = document.body) => Object.assign(parent.appendChild(document.createElement(tag)), { id, className }),
    load: name => import(pathToFileURL(path.join(PUBLIC, 'js', name)).href),
    // Which of the two views is on the screen. Like the browser, it tells the observers of the attribute.
    lens(mode) { document.documentElement.setAttribute('data-shell-mode', mode); for (const observer of observers) if (observer.node === document.documentElement) observer.run([]); },
    wait: (ms = 0) => new Promise(resolve => setTimeout(resolve, ms)),
  });
}
module.exports = { installPage, PUBLIC };
