'use strict';
// A small document for unit tests that import a page module and press its buttons: elements, simple selectors, events with
// capture and bubbling, selects, focus and a made-up layout: every element is 20 px high, a box shows 200 px of what is in it
// (set clientHeight for another height) and says by a scroll event, a moment later, that its place has changed. As in a browser
// a box that only gets higher or lower says nothing, and one with the height 0 (not shown) has no place and takes none.
// No styles, no parser, no browser.
//
//   const { install, make, markup, tick } = require('../lib/page-dom');
//   install();                                  // document, window, localStorage and so on, for this process
//   const box = make('textarea', { id: 'x' });  // appended to body unless `into` says otherwise
//   markup('<form id="f">...</form>');          // the same from a piece of index.html: plain tags, attributes and text only
//   await import(module of the page);
//
// Selectors: tag, #id, .class, [attr], [attr="value"], :not(...), :checked, a descendant space and a comma. Anything else throws.
const PART = /^(?:([a-zA-Z][\w-]*|\*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]|:not\(([^()]*)\)|:(checked|disabled))/;
function matchesOne(node, compound) {
  let rest = compound;
  while (rest) {
    const part = PART.exec(rest);
    if (!part) throw new Error('page-dom: selector not supported: ' + compound);
    rest = rest.slice(part[0].length);
    const [, tag, id, cls, attr, a, b, c, not, flag] = part;
    if (tag && tag !== '*' && node.tagName !== tag.toUpperCase()) return false;
    if (id && node.id !== id) return false;
    if (cls && !node.classList.contains(cls)) return false;
    if (attr) { const value = node.getAttribute(attr), want = a ?? b ?? c; if (value === null || want !== undefined && value !== want) return false; }
    if (not !== undefined && matches(node, not)) return false;
    if (flag && !node[flag]) return false;
  }
  return true;
}
function matches(node, selector) {
  return selector.split(',').some(one => {
    const steps = one.trim().split(/\s+/);
    if (!matchesOne(node, steps.pop())) return false;
    for (let up = node.parentNode; steps.length; up = up.parentNode) {
      if (!up || up.nodeType !== 1) return false;
      if (matchesOne(up, steps.at(-1))) steps.pop();
    }
    return true;
  });
}

const kebab = name => 'data-' + name.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
class Text { constructor(text) { this.nodeType = 3; this.textContent = String(text); this.parentNode = null; } remove() { this.parentNode?.removeChild(this); } }
class Listeners {
  constructor() { this.heard = []; }
  addEventListener(type, listener, options) { this.heard.push({ type, listener, capture: options === true || options?.capture === true, once: options?.once === true }); }
  removeEventListener(type, listener) { this.heard = this.heard.filter(row => row.type !== type || row.listener !== listener); }
  hear(event, capture) {
    event.currentTarget = this;
    for (const row of [...this.heard]) {
      if (event.stoppedNow) return;
      if (row.type !== event.type || capture !== null && row.capture !== capture) continue;
      if (row.once) this.removeEventListener(row.type, row.listener);
      (row.listener.handleEvent || row.listener).call(this, event);
    }
    if (capture !== true && !event.stoppedNow && typeof this['on' + event.type] === 'function') this['on' + event.type](event);
  }
}
class PageEvent {
  constructor(type, init = {}) { Object.assign(this, { type, bubbles: false, detail: null, defaultPrevented: false }, init); }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stopped = this.stoppedNow = true; }
}
class ClassList {
  constructor() { this.names = new Set(); }
  add(...names) { for (const name of names) if (name) this.names.add(name); }
  remove(...names) { for (const name of names) this.names.delete(name); }
  contains(name) { return this.names.has(name); }
  toggle(name, force) { const on = force === undefined ? !this.names.has(name) : Boolean(force); if (on) this.names.add(name); else this.names.delete(name); return on; }
}
class Element extends Listeners {
  constructor(tag) {
    super();
    Object.assign(this, { nodeType: 1, tagName: String(tag).toUpperCase(), childNodes: [], parentNode: null, classList: new ClassList(), attributes: {}, id: '', hidden: false, disabled: false, checked: false, title: '', placeholder: '', text: '', top: 0, clientHeight: 200 });
    this.style = { setProperty(name, value) { this[name] = value; }, removeProperty(name) { delete this[name]; } };
    this.dataset = new Proxy({}, {
      get: (_, name) => this.attributes[kebab(String(name))],
      set: (_, name, value) => { this.attributes[kebab(name)] = String(value); return true; },
      has: (_, name) => kebab(name) in this.attributes,
      deleteProperty: (_, name) => delete this.attributes[kebab(name)],
    });
  }
  get ownerDocument() { return document; }
  get className() { return [...this.classList.names].join(' '); }
  set className(value) { this.classList.names = new Set(String(value).split(/\s+/).filter(Boolean)); }
  get children() { return this.childNodes.filter(node => node.nodeType === 1); }
  get childElementCount() { return this.children.length; }
  get parentElement() { return this.parentNode; }
  get firstChild() { return this.childNodes[0] || null; }
  get firstElementChild() { return this.children[0] || null; }
  get lastElementChild() { return this.children.at(-1) || null; }
  get nextSibling() { const all = this.parentNode?.childNodes || []; return all[all.indexOf(this) + 1] || null; }
  get nextElementSibling() { const all = this.parentNode?.children || []; return all[all.indexOf(this) + 1] || null; }
  get previousElementSibling() { const all = this.parentNode?.children || []; return all[all.indexOf(this) - 1] || null; }
  get isConnected() { let node = this; while (node.parentNode) node = node.parentNode; return node === document.documentElement; }
  insertBefore(node, before) {
    if (node.parentNode) node.parentNode.removeChild(node);
    const at = before ? this.childNodes.indexOf(before) : -1;
    if (at < 0) this.childNodes.push(node); else this.childNodes.splice(at, 0, node);
    node.parentNode = this;
    return node;
  }
  appendChild(node) { return this.insertBefore(node, null); }
  append(...nodes) { for (const node of nodes) this.appendChild(typeof node === 'object' ? node : new Text(node)); }
  prepend(...nodes) { const first = this.firstChild; for (const node of nodes) this.insertBefore(typeof node === 'object' ? node : new Text(node), first); }
  removeChild(node) {
    const at = this.childNodes.indexOf(node);
    if (at >= 0) { this.childNodes.splice(at, 1); node.parentNode = null; }
    if (document.activeElement && !document.activeElement.isConnected) document.activeElement = document.body;
    return node;
  }
  before(...nodes) { for (const node of nodes) this.parentNode.insertBefore(node, this); }
  after(...nodes) { const next = this.nextSibling; for (const node of nodes) this.parentNode.insertBefore(node, next); }
  remove() { this.parentNode?.removeChild(this); }
  replaceChild(node, old) { this.insertBefore(node, old); return this.removeChild(old); }
  replaceWith(node) { this.parentNode?.replaceChild(node, this); }
  replaceChildren(...nodes) { while (this.firstChild) this.removeChild(this.firstChild); this.append(...nodes); }
  contains(node) { for (let up = node; up; up = up.parentNode) if (up === this) return true; return false; }
  get textContent() { return this.childNodes.map(node => node.textContent).join(''); }
  set textContent(value) { this.replaceChildren(...(value === '' || value == null ? [] : [String(value)])); }
  setAttribute(name, value) { if (name === 'class') this.className = value; else if (name === 'id') this.id = String(value); else this.attributes[name] = String(value); }
  getAttribute(name) { return name === 'class' ? this.className : name === 'id' ? this.id || null : name in this.attributes ? this.attributes[name] : null; }
  hasAttribute(name) { return this.getAttribute(name) !== null; }
  removeAttribute(name) { delete this.attributes[name]; }
  toggleAttribute(name, force) { const on = force === undefined ? !this.hasAttribute(name) : force; if (on) this.setAttribute(name, ''); else this.removeAttribute(name); return on; }
  below() { return this.children.flatMap(node => [node, ...node.below()]); }
  matches(selector) { return matches(this, selector); }
  querySelectorAll(selector) { return this.below().filter(node => matches(node, selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) { for (let up = this; up; up = up.parentNode) if (matches(up, selector)) return up; return null; }
  // A select shows the option that was chosen, the first one when nothing was, and nothing for a value no option has.
  get options() { return this.children.filter(node => node.tagName === 'OPTION'); }
  get value() {
    if (this.tagName !== 'SELECT') return this.text;
    if (this.chosen === undefined || this.chosen && !this.options.includes(this.chosen)) return (this.options.find(option => option.hasAttribute('selected')) || this.options[0])?.value ?? '';
    return this.chosen ? this.chosen.value : '';
  }
  set value(value) { if (this.tagName !== 'SELECT') this.text = value == null ? '' : String(value); else this.chosen = this.options.find(option => option.value === String(value)) || null; }
  // A form goes back to what its page says: the `value` and `checked` attributes, the first option.
  reset() {
    for (const node of this.below()) {
      if (node.tagName === 'SELECT') node.chosen = undefined;
      else if (node.tagName === 'INPUT' || node.tagName === 'TEXTAREA') { node.text = node.attributes.value || ''; node.checked = 'checked' in node.attributes; }
    }
  }
  dispatchEvent(event) {
    event.target = event.target || this;
    const path = [globalThis.window.page, document];
    for (let up = this, at = 2; up; up = up.parentNode) path.splice(at, 0, up);
    for (const node of path.slice(0, -1)) { if (event.stopped) break; node.hear(event, true); }
    if (!event.stopped) this.hear(event, null);
    if (event.bubbles) for (const node of path.slice(0, -1).reverse()) { if (event.stopped) break; node.hear(event, false); }
    return !event.defaultPrevented;
  }
  click() { if (!this.disabled) this.dispatchEvent(new PageEvent('click', { bubbles: true, detail: 1 })); }
  focus() {
    if (!this.isConnected || document.activeElement === this) return;
    document.activeElement?.blur?.();
    document.activeElement = this;
    this.dispatchEvent(new PageEvent('focus'));
  }
  blur() { if (document.activeElement !== this) return; document.activeElement = document.body; this.dispatchEvent(new PageEvent('blur')); }
  select() {}
  scrollIntoView() {}
  getClientRects() { return this.isConnected ? [{}] : []; }
  getBoundingClientRect() { return { left: 0, top: 0, right: 10, bottom: 10, width: 10, height: 10 }; }
  get offsetWidth() { return 10; }
  get offsetHeight() { return 20; }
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
class Document extends Listeners {
  constructor() { super(); this.nodeType = 9; this.hidden = false; this.activeElement = null; }
  createElement(tag) { return new Element(tag); }
  createElementNS(_, tag) { return new Element(tag); }
  createTextNode(text) { return new Text(text); }
  getElementById(id) { return this.documentElement.below().find(node => node.id === id) || null; }
  querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
  querySelector(selector) { return this.documentElement.querySelector(selector); }
  hasFocus() { return true; }
  dispatchEvent(event) { event.target = event.target || this; for (const node of [this, globalThis.window.page]) if (!event.stopped) node.hear(event, null); return !event.defaultPrevented; }
}
function storage() {
  const kept = new Map();
  return { getItem: key => (kept.has(key) ? kept.get(key) : null), setItem: (key, value) => { kept.set(key, String(value)); }, removeItem: key => { kept.delete(key); } };
}

let document = null;
function install() {
  document = new Document();
  document.documentElement = new Element('html');
  document.body = new Element('body');
  document.documentElement.appendChild(document.body);
  document.activeElement = document.body;
  const page = new Listeners();
  const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  set('document', document); set('window', globalThis); set('page', page);
  set('addEventListener', (...args) => page.addEventListener(...args)); set('removeEventListener', (...args) => page.removeEventListener(...args));
  set('dispatchEvent', event => { page.hear(event, null); return true; });
  set('localStorage', storage()); set('sessionStorage', storage());
  set('Event', PageEvent); set('CustomEvent', PageEvent); set('KeyboardEvent', PageEvent); set('MouseEvent', PageEvent);
  set('HTMLElement', Element); set('Node', Element); set('innerWidth', 1440); set('innerHeight', 900);
  set('requestAnimationFrame', work => setTimeout(work, 0)); set('cancelAnimationFrame', id => clearTimeout(id));
  set('CSS', { escape: value => String(value) });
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
const EMPTY = ['input', 'br', 'img', 'hr'];
function markup(source, into = document.body) {
  const open = [into];
  for (const [, comment, close, tag, attrs, text] of source.matchAll(/(<!--[\s\S]*?-->)|<\/(\w+)>|<(\w+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g)) {
    if (comment || text && !text.trim()) continue;
    if (text) { open.at(-1).append(text.trim()); continue; }
    if (close) { open.pop(); continue; }
    const node = make(tag, { into: open.at(-1) });
    for (const [, name, value = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
      node.setAttribute(name, value);
      if (['hidden', 'disabled', 'checked'].includes(name)) node[name] = true;
      if (name === 'value') node.value = value;
      if (name === 'type') node.type = value;
    }
    if (!EMPTY.includes(tag)) open.push(node);
  }
  return into.lastElementChild;
}
// `count` rounds of everything that is already on its way: promises, streams, timers of 0 ms.
async function tick(count = 6) { for (let i = 0; i < count; i++) await new Promise(resolve => setTimeout(resolve, 0)); }

module.exports = { install, make, markup, tick, storage, PageEvent };
