'use strict';
// A small page for unit tests that drive the real page modules (ruyi-workbench/app/public/js) in Node, without a browser.
// It keeps the parts of the browser that the tests are about: an element that is taken out of the page loses the focus and
// cannot capture the pointer, listeners can be "once" or end with a signal, a <select> only holds a value it offers.
// It has no layout and no style sheets. What depends on those belongs into a browser suite.
//
//   const { openPage } = require('../lib/page-dom-modules');
//   const page = openPage({ api: (url, options) => ({ ok: true }) });
//   page.add('div', 'toastTray');
//   const { createX } = await page.load('x.js');
//
// page.fromIndex() fills the page with the elements of index.html, in their real order.
// page.canvas is what every canvas gives as its context: nothing, unless a test puts something there.
// One page per process: the page modules keep their state for as long as the process runs.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PUBLIC = path.resolve(__dirname, '../../ruyi-workbench/app/public');
const kebab = key => 'data-' + key.replace(/[A-Z]/g, c => '-' + c.toLowerCase());

// ── selectors: tag, #id, .class, [attribute], [attribute="value"] (also ^= $= *=), :not(…), a few states, "a b", "a > b", "a, b" ─────────
function splitTop(text, separator) {
  const out = [];
  let depth = 0, quote = '', part = '';
  for (const c of text) {
    if (quote) { part += c; if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") quote = c;
    if (c === '(' || c === '[') depth += 1;
    if (c === ')' || c === ']') depth -= 1;
    if (!depth && !quote && separator.test(c)) { if (part.trim()) out.push(part.trim()); part = ''; continue; }
    part += c;
  }
  if (part.trim()) out.push(part.trim());
  return out;
}
const STATES = {
  disabled: node => !!node.disabled, enabled: node => !node.disabled, checked: node => !!node.checked, invalid: () => false,
  scope: (node, root) => node === root, 'last-child': node => node.parentNode?.children.at(-1) === node,
};
function fits(node, compound, root) {
  let rest = compound;
  while (rest) {
    let m, ok;
    if ((m = /^\*/.exec(rest))) ok = true;
    else if ((m = /^#([\w-]+)/.exec(rest))) ok = node.id === m[1];
    else if ((m = /^\.([\w-]+)/.exec(rest))) ok = node.classList.contains(m[1]);
    else if ((m = /^\[([\w-]+)(?:([\^$*]?)=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest))) {
      const want = m[3] ?? m[4] ?? m[5], value = node.getAttribute(m[1]);
      ok = value !== null && (want === undefined || { '': value === want, '^': value.startsWith(want), $: value.endsWith(want), '*': value.includes(want) }[m[2] || '']);
    } else if ((m = /^:not\(((?:[^()]|\([^()]*\))*)\)/.exec(rest))) ok = !matches(node, m[1], root);
    else if ((m = /^:([\w-]+)/.exec(rest)) && STATES[m[1]]) ok = STATES[m[1]](node, root);
    else if ((m = /^[a-zA-Z][\w-]*/.exec(rest))) ok = node.tagName === m[0].toUpperCase();
    else throw new Error('page-dom-modules.js does not know the selector ' + compound);
    if (!ok) return false;
    rest = rest.slice(m[0].length);
  }
  return true;
}
function matches(node, selector, root = node) {
  return splitTop(selector, /,/).some(one => {
    const steps = splitTop(one.replace(/\s*>\s*(?![^([]*[)\]])/g, ' > '), /\s/);
    const climb = (at, index) => {
      if (!at || at.nodeType !== 1 || !fits(at, steps[index], root)) return false;
      if (!index) return true;
      if (steps[index - 1] === '>') return climb(at.parentNode, index - 2);
      for (let up = at.parentNode; up; up = up.parentNode) if (climb(up, index - 1)) return true;
      return false;
    };
    return climb(node, steps.length - 1);
  });
}

class PageEvent {
  constructor(type, init = {}) { this.type = type; Object.assign(this, init); this.defaultPrevented = false; }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stopped = true; }
}
class Target {
  constructor() { this.heard = {}; }
  addEventListener(type, handler, options) {
    if (typeof handler !== 'function') return;
    (this.heard[type] ??= []).push({ handler, once: options?.once === true });
    options?.signal?.addEventListener?.('abort', () => this.removeEventListener(type, handler));
  }
  removeEventListener(type, handler) { this.heard[type] = (this.heard[type] || []).filter(row => row.handler !== handler); }
  dispatchEvent(event) {
    event.target ??= this;
    for (let at = this; at; at = event.bubbles ? at.parentNode : null) {
      event.currentTarget = at;
      if (typeof at['on' + event.type] === 'function') at['on' + event.type](event);
      for (const row of [...(at.heard[event.type] || [])]) {
        if (row.once) at.removeEventListener(event.type, row.handler);
        row.handler.call(at, event);
      }
      if (event.stopped) break;
    }
    return !event.defaultPrevented;
  }
}

function openPage({ api = () => ({ ok: true }) } = {}) {
  const document = new Target(), window = new Target();
  const page = { document, api, calls: [], questions: [], answer: true, canvas: null };
  const leave = () => { if (document.activeElement && !document.activeElement.isConnected) document.activeElement = document.body; };

  class Text {
    constructor(value) { this.nodeType = 3; this.data = String(value); this.parentNode = null; }
    get textContent() { return this.data; }
    remove() { this.parentNode?.removeChild(this); }
  }
  class Element extends Target {
    constructor(tag) {
      super();
      Object.assign(this, { nodeType: 1, tagName: String(tag).toUpperCase(), childNodes: [], parentNode: null, attributes_: {}, value_: undefined,
        hidden: false, disabled: false, checked: false, selected: false, open: false, title: '', type: '', scrollTop: 0, scrollLeft: 0,
        clientWidth: 600, clientHeight: 400, scrollHeight: 400, tabIndex: 0 });
      this.style = new Proxy({}, {
        get: (store, key) => key === 'setProperty' ? (name, value) => { store[name] = value; } : key === 'removeProperty' ? name => { delete store[name]; } : store[key] ?? '',
        set: (store, key, value) => { store[key] = value; return true; },
      });
      this.dataset = new Proxy({}, {
        get: (_, key) => typeof key === 'string' ? this.attributes_[kebab(key)] : undefined,
        set: (_, key, value) => { this.attributes_[kebab(key)] = String(value); return true; },
        deleteProperty: (_, key) => { delete this.attributes_[kebab(key)]; return true; },
      });
      const names = () => this.className.split(/\s+/).filter(Boolean), write = list => { this.className = [...new Set(list)].join(' '); };
      this.classList = {
        contains: name => names().includes(name), add: (...more) => write([...names(), ...more]), remove: (...less) => write(names().filter(name => !less.includes(name))),
        toggle: (name, on = !names().includes(name)) => { write(on ? [...names(), name] : names().filter(other => other !== name)); return !!on; },
      };
    }
    get className() { return this.attributes_.class || ''; }
    set className(value) { this.attributes_.class = String(value); }
    get id() { return this.attributes_.id || ''; }
    set id(value) { this.attributes_.id = String(value); }
    get name() { return this.attributes_.name || ''; }
    set name(value) { this.attributes_.name = String(value); }
    get ownerDocument() { return document; }
    get children() { return this.childNodes.filter(node => node.nodeType === 1); }
    get childElementCount() { return this.children.length; }
    get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
    get firstChild() { return this.childNodes[0] || null; }
    get lastChild() { return this.childNodes.at(-1) || null; }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children.at(-1) || null; }
    get isConnected() { let at = this; while (at.parentNode) at = at.parentNode; return at === document.documentElement; }
    get offsetParent() { return this.isConnected ? document.body : null; }
    get textContent() { return this.childNodes.map(node => node.textContent).join(''); }
    set textContent(value) { this.replaceChildren(...(value === '' || value == null ? [] : [String(value)])); }
    get innerHTML() { return ''; }
    set innerHTML(value) { if (value) throw new Error('page-dom-modules.js has no HTML parser'); this.replaceChildren(); }
    adopt(node) { const child = node && node.nodeType ? node : new Text(node); child.parentNode?.removeChild(child); child.parentNode = this; return child; }
    append(...nodes) { for (const node of nodes) { const child = this.adopt(node); this.childNodes.push(child); } }
    appendChild(node) { this.append(node); return node; }
    prepend(...nodes) { for (const node of nodes.reverse()) this.insertBefore(node, this.firstChild); }
    insertBefore(node, before) {
      const child = this.adopt(node), at = before ? this.childNodes.indexOf(before) : -1;
      this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, child);
      return child;
    }
    before(...nodes) { for (const node of nodes) this.parentNode.insertBefore(node, this); }
    after(...nodes) { const next = this.parentNode.childNodes[this.parentNode.childNodes.indexOf(this) + 1] || null; for (const node of nodes) this.parentNode.insertBefore(node, next); }
    replaceWith(...nodes) { this.after(...nodes); this.remove(); }
    replaceChildren(...nodes) { for (const child of this.childNodes) child.parentNode = null; this.childNodes = []; leave(); this.append(...nodes); }
    removeChild(node) { this.childNodes = this.childNodes.filter(child => child !== node); node.parentNode = null; leave(); return node; }
    remove() { this.parentNode?.removeChild(this); }
    contains(node) { for (let at = node; at; at = at.parentNode) if (at === this) return true; return false; }
    getAttribute(name) { if (name === 'type' && this.type) return this.type; return this.attributes_[name] ?? null; }
    setAttribute(name, value) { this.attributes_[name] = String(value); }
    removeAttribute(name) { delete this.attributes_[name]; }
    hasAttribute(name) { return name in this.attributes_; }
    matches(selector) { return matches(this, selector); }
    closest(selector) { for (let at = this; at && at.nodeType === 1; at = at.parentNode) if (at.matches(selector)) return at; return null; }
    querySelectorAll(selector) {
      const found = [], walk = node => { for (const child of node.children) { if (matches(child, selector, this)) found.push(child); walk(child); } };
      walk(this);
      return found;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    get options() { return this.querySelectorAll('option'); }
    get selectedOptions() { return this.options.filter(option => option.selected); }
    get value() {
      if (this.tagName !== 'SELECT') return this.value_ ?? (this.tagName === 'OPTION' ? this.textContent : '');
      const options = this.options;
      return (options.find(option => option.value === this.value_) || (this.value_ === undefined || this.multiple ? options[0] : null))?.value ?? '';
    }
    set value(value) { this.value_ = value == null ? '' : String(value); if (this.tagName === 'OPTION') this.attributes_.value = this.value_; }
    get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); }
    get validity() { return { valid: true, badInput: false }; }
    checkValidity() { return true; }
    add(option) { this.append(option); }
    get elements() { const list = this.querySelectorAll('input, select, textarea, button'); list.namedItem = name => list.find(node => node.name === name) || null; return list; }
    focus() { if (!this.disabled && this.isConnected) document.activeElement = this; }
    blur() { if (document.activeElement === this) document.activeElement = document.body; }
    select() {} setSelectionRange() {} scrollIntoView() {} scrollTo() {} pause() {} load() {}
    play() { return Promise.resolve(); }
    getContext() { return page.canvas; }
    checkVisibility() { return this.isConnected && !this.closest('.hidden'); }
    getClientRects() { return this.checkVisibility() ? [{}] : []; }
    getBoundingClientRect() { return { left: 0, top: 0, right: 600, bottom: 30, width: 600, height: 30 }; }
    setPointerCapture() { if (!this.isConnected) throw new Error('InvalidStateError'); }
    click() { if (!this.disabled) this.dispatchEvent(new PageEvent('click', { bubbles: true })); }
  }

  const make = tag => new Element(tag);
  Object.assign(document, {
    nodeType: 9, hidden: false, parentNode: null, documentElement: make('html'), head: make('head'), body: make('body'),
    createElement: make, createElementNS: (_, tag) => make(tag), createTextNode: text => new Text(text), createDocumentFragment: () => make('fragment'),
    getElementById(id) {
      const find = at => { for (const node of at.childNodes) { if (node.nodeType !== 1) continue; const found = node.attributes_.id === id ? node : find(node); if (found) return found; } return null; };
      return find(document.documentElement);
    },
    querySelector: selector => document.documentElement.querySelector(selector), querySelectorAll: selector => document.documentElement.querySelectorAll(selector),
    elementFromPoint: () => null,
  });
  document.documentElement.append(document.head, document.body);
  document.activeElement = document.body;

  const store = () => { const kept = new Map(); return { getItem: key => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, String(value)); }, removeItem: key => { kept.delete(key); } }; };
  const media = Object.assign(new Target(), { matches: false }), idle = class { observe() {} unobserve() {} disconnect() {} };
  Object.assign(globalThis, {
    document, window: globalThis, localStorage: store(), sessionStorage: store(), Event: PageEvent, CustomEvent: PageEvent,
    addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    matchMedia: () => media, MutationObserver: idle, ResizeObserver: idle, IntersectionObserver: idle, CSS: { escape: String },
    requestAnimationFrame: work => setTimeout(() => work(performance.now()), 0), cancelAnimationFrame: clearTimeout,
    getComputedStyle: () => ({ backgroundColor: 'rgb(10, 10, 10)', getPropertyValue: () => '' }), devicePixelRatio: 1,
    Option: function Option(text, value) { const option = make('option'); option.textContent = text; option.value = value ?? text; return option; },
    confirm: text => { page.questions.push(text); return page.answer; },
    fetch: async (url, options = {}) => {
      const href = String(url?.href || url), locale = /locales\/([\w-]+)\.json/.exec(href);
      if (locale) return new Response(fs.readFileSync(path.join(PUBLIC, 'locales', locale[1] + '.json')));
      const body = typeof options.body === 'string' ? JSON.parse(options.body) : undefined;
      page.calls.push({ url: href, method: options.method || 'GET', body });
      const answer = await page.api(href, { ...options, body }) ?? { ok: true };
      return answer instanceof Response ? answer : Response.json(answer);
    },
  });

  const EMPTY = new Set(['area', 'base', 'br', 'col', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
  const FLAGS = new Set(['hidden', 'disabled', 'checked', 'open', 'multiple']);
  function fromIndex() {
    const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
    let at = document.body;
    for (const [, end, tag, attributes, text] of html.slice(html.indexOf('>', html.indexOf('<body')) + 1).matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>([^<]*)/g)) {
      if (end) at = at.closest(tag.toLowerCase())?.parentNode || at;
      else {
        const node = make(tag);
        for (const [, name, double, single] of attributes.matchAll(/([\w:-]+)(?:=(?:"([^"]*)"|'([^']*)'))?/g)) {
          const value = double ?? single ?? '';
          if (FLAGS.has(name)) node[name] = true;
          else if (name === 'value' || name === 'type' || name === 'title') node[name] = value;
          else node.setAttribute(name, value);
          if (name === 'selected') at.closest('select').value_ = node;
        }
        at.append(node);
        if (!EMPTY.has(tag.toLowerCase()) && !/\/$/.test(attributes)) at = node;
      }
      if (text.trim()) at.append(text.trim());
    }
    for (const select of document.querySelectorAll('select')) if (typeof select.value_ === 'object') select.value_ = select.value_.value;
  }

  return Object.assign(page, {
    fromIndex,
    load: name => import(pathToFileURL(path.join(PUBLIC, 'js', name)).href),
    add(tag, id = '', className = '', parent = document.body) { const node = make(tag); if (id) node.id = id; if (className) node.className = className; parent.append(node); return node; },
    fire(node, type, init = {}) { node.dispatchEvent(new PageEvent(type, { bubbles: true, ...init })); },
    // What a person does in a field: the value changes and the field says so.
    type(node, value) { node.value = value; page.fire(node, 'input'); },
    choose(node, value) { if (typeof value === 'boolean') node.checked = value; else node.value = value; page.fire(node, 'input'); page.fire(node, 'change'); },
    button(name, root = document) { return root.querySelectorAll('button').find(node => (name instanceof RegExp ? name.test(node.textContent.trim()) : node.textContent.trim() === name)) || null; },
    wait: (ms = 5) => new Promise(resolve => { setTimeout(resolve, ms); }),
  });
}

module.exports = { openPage };
