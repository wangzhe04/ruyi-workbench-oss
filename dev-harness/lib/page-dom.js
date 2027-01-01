'use strict';
// A small page for unit tests that drive the real page modules (ruyi-workbench/app/public/js) in Node, without a browser:
// elements, simple selectors, events with capture and bubbling, focus, selects and forms. An element that is taken out of the
// page loses the focus and cannot capture the pointer, a <select> only holds a value it offers, listeners can be "once" or end
// with a signal. No style sheets. What depends on those belongs into a browser suite.
//
// Three ways in, all to the same page:
//
//   const page = openPage({ api: (url, options) => ({ ok: true }) });   // options.body is parsed already
//   const page = installPage({ lang: 'en-US', width: 1440 });           // page.api gets options.body as it was sent
//     page.add('div', 'toastTray');  const { createX } = await page.load('x.js');  page.calls   // what was asked of the server
//     page.fromIndex() fills the page with the elements of index.html, in their real order.
//   install();  make('textarea', { id: 'x' });  markup('<form id="f">...</form>');  await tick();
//     for tests that bring their own server; install() may be called anew before every test.
//
// What a style sheet or a layout would say, a test says itself: page.style(node) is getComputedStyle, page.rect(node) is
// getBoundingClientRect, page.width is what (min-width) and (max-width) are asked about, page.lens(mode) changes the view and
// tells the observers of <html>, page.canvas is the context of every canvas. Without that every element is shown, 600 px wide
// and 20 px high, and a box shows 200 px of what is in it (set clientHeight for another height). It says by a scroll event, a
// moment later, that its place has changed. As in a browser a box that only gets higher or lower says nothing, and one with
// the height 0 (not shown) has no place and takes none.
// openPage and installPage once per process: the page modules keep their state for as long as it runs.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
// RUYI_TEST_PUBLIC: like RUYI_TEST_SERVER_JS (server-internals.js), the page of an older commit, to see a new test fail there.
const PUBLIC = path.resolve(process.env.RUYI_TEST_PUBLIC || path.join(__dirname, '../../ruyi-workbench/app/public'));
const every = globalThis.setInterval;

let document = null, page = null, windowTarget = null;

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
  disabled: node => !!node.disabled, enabled: node => !node.disabled, checked: node => !!node.checked, invalid: () => false, hover: () => false, active: () => false,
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
    else throw new Error('page-dom: selector not supported: ' + compound);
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

// ── events ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
class PageEvent {
  constructor(type, init = {}) { Object.assign(this, { type, bubbles: false, detail: null, defaultPrevented: false }, init); }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stopped = this.stoppedNow = true; }
}
class Target {
  constructor() { this.listeners = {}; }
  addEventListener(type, listener, options) {
    const capture = options === true || options?.capture === true, rows = this.listeners[type] ||= [];
    if (!listener || rows.some(row => row.listener === listener && row.capture === capture)) return;
    rows.push({ listener, capture, once: options?.once === true });
    options?.signal?.addEventListener?.('abort', () => this.removeEventListener(type, listener, capture));
  }
  removeEventListener(type, listener, options) {
    const capture = options === true || options?.capture === true;
    this.listeners[type] = (this.listeners[type] || []).filter(row => row.listener !== listener || row.capture !== capture);
  }
  // capture: true on the way down, false on the way up, null at the element itself.
  hear(event, capture) {
    event.currentTarget = this;
    for (const row of [...(this.listeners[event.type] || [])]) {
      if (event.stoppedNow) return;
      if (capture !== null && row.capture !== capture) continue;
      if (row.once) this.removeEventListener(event.type, row.listener, row.capture);
      if (typeof row.listener === 'function') row.listener.call(this, event); else row.listener.handleEvent(event);
    }
    if (capture !== true && !event.stoppedNow && typeof this['on' + event.type] === 'function') this['on' + event.type](event);
  }
  dispatchEvent(event) {
    event.target ??= this;
    const above = [];
    for (let up = this.parentNode; up; up = up.parentNode) above.push(up);
    if ((above.at(-1) || this) === document.documentElement) above.push(document);
    if ((above.at(-1) || this) === document) above.push(windowTarget);
    for (const node of [...above].reverse()) { if (event.stopped) break; node.hear(event, true); }
    if (!event.stopped) this.hear(event, null);
    if (event.bubbles) for (const node of above) { if (event.stopped) break; node.hear(event, false); }
    return !event.defaultPrevented;
  }
}

// ── elements ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const kebab = name => 'data-' + name.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
const camel = name => name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
const FLAGS = new Set(['hidden', 'disabled', 'open', 'multiple']);   // the attribute and the property are one thing
const ENTITIES = { lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' };
const wordsOf = html => html.replace(/<[^>]*>/g, '').replace(/&(lt|gt|quot|#39|amp);/g, (_, name) => ENTITIES[name]);
class Text {
  constructor(text) { this.nodeType = 3; this.data = String(text); this.parentNode = null; }
  get textContent() { return this.data; }
  set textContent(value) { this.data = String(value); }
  get length() { return this.data.length; }
  appendData(more) { this.data += more; }
  deleteData(from, count) { this.data = this.data.slice(0, from) + this.data.slice(from + count); }
  remove() { this.parentNode?.removeChild(this); }
  replaceWith(...nodes) { this.parentNode.insertBefore(nodes[0], this); this.remove(); }
}
class Comment extends Text {
  constructor(text) { super(text); this.nodeType = 8; }
  get textContent() { return ''; }
}
const asNode = node => (node !== null && typeof node === 'object' ? node : new Text(node));
class ClassList {
  constructor() { this.names = new Set(); }
  add(...names) { for (const name of names) if (name) this.names.add(name); }
  remove(...names) { for (const name of names) this.names.delete(name); }
  contains(name) { return this.names.has(name); }
  toggle(name, force) { const on = force === undefined ? !this.names.has(name) : Boolean(force); if (on) this.names.add(name); else this.names.delete(name); return on; }
}
class Element extends Target {
  constructor(tag) {
    super();
    Object.assign(this, { nodeType: 1, tagName: String(tag).toUpperCase(), childNodes: [], parentNode: null, classList: new ClassList(), attributes: {},
      typed: undefined, chosen: undefined, ticked: undefined, picked: false, top: 0, scrollLeft: 0, clientWidth: 600, clientHeight: 200, tabIndex: 0 });
    for (const flag of FLAGS) this[flag] = false;
    this.style = new Proxy({}, {
      get: (kept, name) => name === 'setProperty' ? (key, value) => { kept[key] = value; } : name === 'removeProperty' ? key => { delete kept[key]; } : name === 'getPropertyValue' ? key => kept[key] ?? '' : kept[name] ?? '',
    });
    const attributes = this.attributes;
    this.dataset = new Proxy({}, {
      get: (_, name) => (typeof name === 'string' ? attributes[kebab(name)] : undefined),
      set: (_, name, value) => { attributes[kebab(name)] = String(value); return true; },
      has: (_, name) => kebab(String(name)) in attributes,
      deleteProperty: (_, name) => delete attributes[kebab(name)],
      ownKeys: () => Object.keys(attributes).filter(name => name.startsWith('data-')).map(camel),
      getOwnPropertyDescriptor: (_, name) => (kebab(String(name)) in attributes ? { enumerable: true, configurable: true, value: attributes[kebab(name)] } : undefined),
    });
  }
  get ownerDocument() { return document; }
  get className() { return [...this.classList.names].join(' '); }
  set className(value) { this.classList.names = new Set(String(value).split(/\s+/).filter(Boolean)); }

  get children() { return this.childNodes.filter(node => node.nodeType === 1); }
  get childElementCount() { return this.children.length; }
  get parentElement() { return this.parentNode; }
  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes.at(-1) || null; }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { return this.children.at(-1) || null; }
  get nextSibling() { const all = this.parentNode?.childNodes || []; return all[all.indexOf(this) + 1] || null; }
  get nextElementSibling() { const all = this.parentNode?.children || []; return all[all.indexOf(this) + 1] || null; }
  get previousElementSibling() { const all = this.parentNode?.children || []; return all[all.indexOf(this) - 1] || null; }
  get isConnected() { let node = this; while (node.parentNode) node = node.parentNode; return node === document.documentElement; }
  insertBefore(node, before) {
    node.parentNode?.removeChild(node);
    const at = before ? this.childNodes.indexOf(before) : -1;
    if (at < 0) this.childNodes.push(node); else this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild(node) { return this.insertBefore(node, null); }
  append(...nodes) { for (const node of nodes) this.appendChild(asNode(node)); }
  prepend(...nodes) { const first = this.firstChild; for (const node of nodes) this.insertBefore(asNode(node), first); }
  removeChild(node) {
    const at = this.childNodes.indexOf(node);
    if (at >= 0) { this.childNodes.splice(at, 1); node.parentNode = null; }
    if (!document.activeElement?.isConnected) document.activeElement = document.body;
    return node;
  }
  before(...nodes) { for (const node of nodes) this.parentNode.insertBefore(asNode(node), this); }
  after(...nodes) { const next = this.nextSibling; for (const node of nodes) this.parentNode.insertBefore(asNode(node), next); }
  remove() { this.parentNode?.removeChild(this); }
  replaceChild(node, old) { this.insertBefore(node, old); return this.removeChild(old); }
  replaceWith(...nodes) { if (!this.parentNode) return; this.before(...nodes); this.remove(); }
  replaceChildren(...nodes) { while (this.firstChild) this.removeChild(this.firstChild); this.append(...nodes); }
  contains(node) { for (let up = node; up; up = up.parentNode) if (up === this) return true; return false; }
  isEqualNode(node) {
    if (!node || node.nodeType !== 1 || node.tagName !== this.tagName || node.className !== this.className || node.childNodes.length !== this.childNodes.length || [...FLAGS].some(flag => Boolean(node[flag]) !== Boolean(this[flag]))) return false;
    const names = Object.keys(this.attributes); if (names.length !== Object.keys(node.attributes).length || names.some(name => node.attributes[name] !== this.attributes[name])) return false;
    return this.childNodes.every((child, i) => (child.nodeType === 1 ? child.isEqualNode(node.childNodes[i]) : child.nodeType === node.childNodes[i].nodeType && child.data === node.childNodes[i].data));
  }
  get textContent() { return this.childNodes.map(node => node.textContent).join(''); }
  set textContent(value) { this.replaceChildren(...(value === '' || value == null ? [] : [String(value)])); }
  get outerHTML() {
    const tag = this.tagName.toLowerCase(), names = [this.className && `class="${this.className}"`, ...[...FLAGS].filter(flag => this[flag]), ...Object.keys(this.attributes).sort().map(name => `${name}="${this.attributes[name]}"`)].filter(Boolean);
    return `<${[tag, ...names].join(' ')}>${this.childNodes.map(node => (node.nodeType === 1 ? node.outerHTML : node.data)).join('')}</${tag}>`;
  }
  // No parser: what is assigned stands there as its words, without the elements.
  get innerHTML() { return ''; }
  set innerHTML(value) { this.textContent = wordsOf(String(value ?? '')); }

  getAttribute(name) {
    if (name === 'class') return this.className || null;
    if (FLAGS.has(name)) return this[name] ? '' : null;
    return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null;
  }
  setAttribute(name, value) { if (name === 'class') this.className = value; else if (FLAGS.has(name)) this[name] = true; else this.attributes[name] = String(value); }
  hasAttribute(name) { return this.getAttribute(name) !== null; }
  removeAttribute(name) { if (name === 'class') this.className = ''; else if (FLAGS.has(name)) this[name] = false; else delete this.attributes[name]; }
  toggleAttribute(name, force) { const on = force === undefined ? !this.hasAttribute(name) : force; if (on) this.setAttribute(name, ''); else this.removeAttribute(name); return on; }

  below() { return this.children.flatMap(node => [node, ...node.below()]); }
  matches(selector) { return matches(this, selector); }
  querySelectorAll(selector) { return this.below().filter(node => matches(node, selector, this)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getElementsByClassName(name) { return this.querySelectorAll('.' + name); }
  closest(selector) { for (let up = this; up; up = up.parentNode) if (matches(up, selector, this)) return up; return null; }

  // A select shows the option that was chosen, the first one when nothing was, and nothing for a value no option has.
  get options() { return this.below().filter(node => node.tagName === 'OPTION'); }
  get option() {
    const options = this.options;
    if (this.chosen === null || options.includes(this.chosen)) return this.chosen;
    return options.findLast(option => option.picked || option.hasAttribute('selected')) || (this.multiple ? null : options[0]) || null;
  }
  get selectedOptions() { return this.multiple ? this.options.filter(option => option.picked) : [this.option].filter(Boolean); }
  get selectedIndex() { return this.options.indexOf(this.option); }
  set selectedIndex(index) { this.chosen = this.options[index] || null; }
  get selected() { const select = this.closest('select'); return select && !select.multiple ? select.option === this : this.picked; }
  set selected(on) { this.picked = Boolean(on); const select = this.closest('select'); if (select && on) select.chosen = this; }
  add(option) { this.appendChild(option); }
  get value() {
    if (this.tagName === 'SELECT') return this.option?.value ?? '';
    return this.typed ?? this.attributes.value ?? (this.tagName === 'OPTION' || this.tagName === 'TEXTAREA' ? this.textContent : '');
  }
  set value(value) {
    if (this.tagName === 'SELECT') this.chosen = this.options.find(option => option.value === String(value)) || null;
    else if (this.tagName === 'OPTION' || this.tagName === 'BUTTON') this.attributes.value = String(value);
    else this.typed = value == null ? '' : String(value);
  }
  get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); }
  get checked() { return this.ticked ?? 'checked' in this.attributes; }
  set checked(on) { this.ticked = Boolean(on); }
  get validity() { return { valid: true, badInput: false }; }
  checkValidity() { return true; }
  setCustomValidity() {}
  // A form goes back to what its page says: the `value` and `checked` attributes, the first option.
  reset() { for (const node of this.below()) if (['INPUT', 'TEXTAREA', 'SELECT'].includes(node.tagName)) node.typed = node.chosen = node.ticked = undefined; }
  get elements() { const list = this.querySelectorAll('input, select, textarea, button'); list.namedItem = name => list.find(node => node.name === name) || null; return list; }

  click() { if (!this.disabled) this.dispatchEvent(new PageEvent('click', { bubbles: true, detail: 1 })); }
  focus() {
    if (!this.isConnected || this.disabled || document.activeElement === this || page.style(this)?.display === 'none') return;
    document.activeElement?.blur?.();
    document.activeElement = this;
    this.dispatchEvent(new PageEvent('focus'));
  }
  blur() { if (document.activeElement !== this) return; document.activeElement = document.body; this.dispatchEvent(new PageEvent('blur')); }
  setSelectionRange(start, end = start) { this.selectionStart = start; this.selectionEnd = end; }
  select() {} scrollIntoView() {} scrollTo() {} pause() {} load() {}
  play() { return Promise.resolve(); }
  showModal() { this.open = true; }
  close() { if (!this.open) return; this.open = false; this.dispatchEvent(new PageEvent('close')); }
  getContext() { return page.canvas; }
  setPointerCapture() { if (!this.isConnected) throw new Error('InvalidStateError'); }

  checkVisibility() { return this.isConnected && !this.closest('.hidden') && page.style(this)?.display !== 'none'; }
  get offsetParent() { return this.checkVisibility() ? this.parentNode : null; }
  getClientRects() { return this.checkVisibility() ? [page.rect(this)] : []; }
  getBoundingClientRect() { return page.rect(this); }
  get offsetWidth() { return page.rect(this).width; }
  get offsetHeight() { return page.rect(this).height; }
  get scrollHeight() { return this.clientHeight ? this.below().length * 20 : 0; }
  get scrollTop() { return this.clientHeight ? this.top : 0; }
  set scrollTop(value) {
    const from = this.top;
    if (!this.clientHeight) return;
    this.top = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight));
    if (this.top === from || this.moved) return;
    this.moved = true;
    setTimeout(() => { this.moved = false; this.dispatchEvent(new PageEvent('scroll')); }, 0);
  }
}
for (const name of ['id', 'name', 'type', 'title', 'placeholder']) {
  Object.defineProperty(Element.prototype, name, { get() { return this.attributes[name] || ''; }, set(value) { this.attributes[name] = String(value); } });
}

class Document extends Target {
  constructor() { super(); Object.assign(this, { nodeType: 9, hidden: false, parentNode: null, activeElement: null }); }
  createElement(tag) { return new Element(tag); }
  createElementNS(_, tag) { return new Element(tag); }
  createTextNode(text) { return new Text(text); }
  createComment(text) { return new Comment(text); }
  createDocumentFragment() { return new Element('#fragment'); }
  getElementById(id) {
    const find = at => { for (const node of at.children) { const found = node.attributes.id === id ? node : find(node); if (found) return found; } return null; };
    return find(this.documentElement);
  }
  querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
  querySelector(selector) { return this.documentElement.querySelector(selector); }
  elementFromPoint() { return null; }
  hasFocus() { return true; }
}
function storage() {
  const kept = new Map();
  return { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => { kept.set(key, String(value)); }, removeItem: key => { kept.delete(key); } };
}

// ── the page ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const setGlobals = globals => { for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); };
// document, window, localStorage and so on, for this process. The server is the test's own (globalThis.fetch).
function install({ lang = 'en-US', width = 1440, height = 900 } = {}) {
  document = new Document(); windowTarget = new Target();
  const html = document.documentElement = new Element('html'), target = windowTarget, observers = new Set(), idle = class { observe() {} unobserve() {} disconnect() {} };
  html.lang = lang;
  document.head = new Element('head'); document.body = new Element('body');
  html.append(document.head, document.body);
  document.activeElement = document.body;
  const now = page = { document, width, canvas: null, Event: PageEvent,
    style: () => ({ display: 'block', backgroundColor: 'rgb(10, 10, 10)', getPropertyValue: () => '' }),
    rect: () => ({ left: 0, top: 0, right: 600, bottom: 20, width: 600, height: 20 }),
    // Which of the two views is on the screen. Like the browser, it tells the observers of the attribute.
    lens(mode) { html.setAttribute('data-shell-mode', mode); for (const observer of observers) if (observer.node === html) observer.run([]); },
  };
  setGlobals({ document, window: globalThis, localStorage: storage(), sessionStorage: storage(), innerWidth: width, innerHeight: height, devicePixelRatio: 1,
    addEventListener: (...args) => target.addEventListener(...args), removeEventListener: (...args) => target.removeEventListener(...args), dispatchEvent: event => target.dispatchEvent(event),
    Event: PageEvent, CustomEvent: PageEvent, KeyboardEvent: PageEvent, MouseEvent: PageEvent, HTMLElement: Element, Node: Element, CSS: { escape: String },
    Option: function Option(text, value) { const option = new Element('option'); option.textContent = text; option.value = value ?? text; return option; },
    getComputedStyle: node => now.style(node), requestAnimationFrame: work => setTimeout(() => work(performance.now()), 0), cancelAnimationFrame: id => clearTimeout(id),
    setInterval: (...args) => { const timer = every(...args); timer.unref(); return timer; },   // the polling of a page must not keep the test process alive
    matchMedia: query => { const [, side, px] = /(min|max)-width:\s*(\d+)px/.exec(query) || []; return { get matches() { return side === 'min' ? now.width >= px : side === 'max' ? now.width <= px : false; }, addEventListener() {}, removeEventListener() {} }; },
    MutationObserver: class { constructor(run) { this.run = run; } observe(node) { this.node = node; observers.add(this); } disconnect() { observers.delete(this); } },
    ResizeObserver: idle, IntersectionObserver: idle });
  return document;
}
function make(tag, { into = document.body, cls = '', text = '', ...rest } = {}) {
  const node = new Element(tag);
  Object.assign(node, rest);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  into.appendChild(node);
  return node;
}
// The elements of a piece of index.html, in their real order. Comments, scripts and styles are left out.
const EMPTY = new Set(['area', 'base', 'br', 'col', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
function markup(source, into = document.body) {
  const html = source.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
  let at = into;
  for (const [, end, tag, attributes, text] of html.matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>([^<]*)/g)) {
    if (end) { const opened = at.closest(tag.toLowerCase()); if (opened && opened !== into && into.contains(opened)) at = opened.parentNode; }
    else {
      const node = make(tag, { into: at });
      for (const [, name, double, single] of attributes.matchAll(/([\w:-]+)(?:=(?:"([^"]*)"|'([^']*)'))?/g)) node.setAttribute(name, double ?? single ?? '');
      if (!EMPTY.has(tag.toLowerCase()) && !/\/$/.test(attributes)) at = node;
    }
    if (text.trim()) at.append(text.trim());
  }
  return into.lastElementChild;
}
// `count` rounds of everything that is already on its way: promises, streams, timers of 0 ms.
async function tick(count = 6) { for (let i = 0; i < count; i++) await new Promise(resolve => setTimeout(resolve, 0)); }

function withServer(parsed, { api = () => ({ ok: true }), ...size } = {}) {
  install(size);
  const made = page;
  setGlobals({
    confirm: text => { made.questions.push(text); return made.answer; },
    fetch: async (url, options = {}) => {
      const href = String(url?.href || url), locale = /locales\/([\w-]+)\.json/.exec(href)?.[1];
      if (locale) return new Response(fs.readFileSync(path.join(PUBLIC, 'locales', locale + '.json')));
      const body = typeof options.body === 'string' ? JSON.parse(options.body) : undefined;
      made.calls.push({ url: href, method: options.headers?.['x-http-method'] || options.method || 'GET', body });
      const answer = await made.api(href, parsed ? { ...options, body } : options) ?? { ok: true };
      return answer instanceof Response ? answer : Response.json(answer);
    },
  });
  return Object.assign(made, { api, calls: [], questions: [], answer: true,
    fromIndex() { const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8'); markup(html.slice(html.indexOf('>', html.indexOf('<body')) + 1, html.indexOf('</body>'))); },
    load: name => import(pathToFileURL(path.join(PUBLIC, 'js', name)).href),
    add(tag, id = '', className = '', parent = document.body) { const node = make(tag, { into: parent, cls: className }); if (id) node.id = id; return node; },
    fire(node, type, init = {}) { node.dispatchEvent(new PageEvent(type, { bubbles: true, ...init })); },
    // What a person does in a field: the value changes and the field says so.
    type(node, value) { node.value = value; made.fire(node, 'input'); },
    choose(node, value) { if (typeof value === 'boolean') node.checked = value; else node.value = value; made.fire(node, 'input'); made.fire(node, 'change'); },
    button(name, root = document) { return root.querySelectorAll('button').find(node => (name instanceof RegExp ? name.test(node.textContent.trim()) : node.textContent.trim() === name)) || null; },
    wait: (ms = 5) => new Promise(resolve => { setTimeout(resolve, ms); }),
  });
}
const openPage = options => withServer(true, options), installPage = options => withServer(false, options);

module.exports = { install, openPage, installPage, make, markup, tick, storage, PageEvent, PUBLIC };
