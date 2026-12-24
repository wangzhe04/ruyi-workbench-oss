'use strict';
// A page small enough to run the diagram code of public/js in Node: it reads and writes markup with the namespaces a
// browser gives (svg, maths, and HTML inside foreignObject), and knows nothing about looks or layout. The markup must be
// well formed; how a browser repairs broken markup is checked in mermaid-viewer.browser.e2e.js.
//
//   const page = createDrawingPage(); page.body.append(...); page.getElementById(id)   // first in page order, like a browser
const NS = { html: 'http://www.w3.org/1999/xhtml', svg: 'http://www.w3.org/2000/svg', math: 'http://www.w3.org/1998/Math/MathML' };
const VOID = new Set(['area', 'br', 'col', 'hr', 'img', 'input', 'wbr']);
const ENTITIES = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&amp;': '&' };
const decode = text => text.replace(/&(?:lt|gt|quot|amp);/g, hit => ENTITIES[hit]);
const encode = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

class Text {
  constructor(data) { this.nodeType = 3; this.textContent = data; this.parentNode = null; }
  get outerHTML() { return encode(this.textContent); }
}
class Element {
  constructor(doc, name, ns = NS.html) {
    Object.assign(this, { nodeType: 1, ownerDocument: doc, localName: name, namespaceURI: ns, parentNode: null, childNodes: [], attributes: [], style: {}, listeners: {}, hidden: false });
    this.tagName = ns === NS.html ? name.toUpperCase() : name;
    const page = this, words = () => page.className.split(/\s+/).filter(Boolean);
    this.classList = {
      contains: word => words().includes(word),
      add: (...more) => { page.className = [...new Set([...words(), ...more])].join(' '); },
      remove: (...gone) => { page.className = words().filter(word => !gone.includes(word)).join(' '); },
      toggle(word, on = !this.contains(word)) { if (on) this.add(word); else this.remove(word); return on; },
    };
    this.dataset = new Proxy({}, {
      get: (_, key) => page.getAttribute(dataName(key)) ?? undefined,
      set: (_, key, value) => { page.setAttribute(dataName(key), value); return true; },
      deleteProperty: (_, key) => { page.removeAttribute(dataName(key)); return true; },
    });
    if (name === 'template' && ns === NS.html) this.content = new Element(doc, '#fragment');
  }
  get id() { return this.getAttribute('id') || ''; }
  set id(value) { this.setAttribute('id', value); }
  get className() { return this.getAttribute('class') || ''; }
  set className(value) { this.setAttribute('class', value); }
  get children() { return this.childNodes.filter(node => node.nodeType === 1); }
  get parentElement() { return this.parentNode; }
  get isConnected() { let top = this; while (top.parentNode) top = top.parentNode; return top === this.ownerDocument.documentElement; }
  getAttribute(name) { const found = this.attributes.find(attr => attr.name === name); return found ? found.value : null; }
  setAttribute(name, value) { const found = this.attributes.find(attr => attr.name === name); if (found) found.value = String(value); else this.attributes.push({ name, value: String(value) }); }
  removeAttribute(name) { this.attributes = this.attributes.filter(attr => attr.name !== name); }
  removeAttributeNode(attr) { this.attributes = this.attributes.filter(one => one !== attr); }
  insertAt(index, nodes) {
    for (const given of nodes) {
      const node = given && given.nodeType ? given : new Text(String(given));
      if (node.parentNode) { const at = node.parentNode === this ? this.childNodes.indexOf(node) : -1; node.parentNode.childNodes = node.parentNode.childNodes.filter(one => one !== node); if (at >= 0 && at < index) index -= 1; }
      node.parentNode = this; this.childNodes.splice(index++, 0, node);
    }
  }
  append(...nodes) { this.insertAt(this.childNodes.length, nodes); }
  appendChild(node) { this.append(node); return node; }
  before(...nodes) { if (this.parentNode) this.parentNode.insertAt(this.parentNode.childNodes.indexOf(this), nodes); }
  replaceWith(...nodes) { if (!this.parentNode) return; this.before(...nodes); this.remove(); }
  replaceChildren(...nodes) { for (const node of [...this.childNodes]) node.remove(); this.append(...nodes); }
  remove() { if (this.parentNode) { this.parentNode.childNodes = this.parentNode.childNodes.filter(node => node !== this); this.parentNode = null; } }
  get textContent() { return this.childNodes.map(node => node.textContent).join(''); }
  set textContent(value) { this.replaceChildren(...(value ? [new Text(String(value))] : [])); }
  get innerHTML() { return (this.content || this).childNodes.map(node => node.outerHTML).join(''); }
  set innerHTML(markup) { const into = this.content || this; into.replaceChildren(); read(this.ownerDocument, into, String(markup)); }
  get outerHTML() {
    const open = '<' + this.localName + this.attributes.map(attr => ` ${attr.name}="${encode(attr.value).replace(/"/g, '&quot;')}"`).join('') + '>';
    return VOID.has(this.localName) && this.namespaceURI === NS.html ? open : `${open}${this.innerHTML}</${this.localName}>`;
  }
  matches(selector) {
    return selector.split(',').some(one => {
      const [, tag, rest] = /^\s*([\w-]+|\*)?((?:[.#][\w-]+|\[[\w-]+(?:="[^"]*")?\])*)\s*$/.exec(one) || [];
      if (rest === undefined) throw new Error('drawing-dom: selector not supported: ' + one);
      return (!tag || tag === '*' || tag.toLowerCase() === this.localName.toLowerCase())
        && (rest.match(/[.#][\w-]+|\[[^\]]*\]/g) || []).every(part => {
          if (part[0] === '.') return this.classList.contains(part.slice(1));
          if (part[0] === '#') return this.id === part.slice(1);
          const [, name, want] = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(part);
          return want === undefined ? this.getAttribute(name) !== null : this.getAttribute(name) === want;
        });
    });
  }
  querySelectorAll(selector) { return this.children.flatMap(node => [...(node.matches(selector) ? [node] : []), ...node.querySelectorAll(selector)]); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) { for (let node = this; node; node = node.parentNode) if (node.matches(selector)) return node; return null; }
  contains(node) { for (; node; node = node.parentNode) if (node === this) return true; return false; }
  addEventListener(type, run) { (this.listeners[type] ||= []).push(run); }
  removeEventListener(type, run) { this.listeners[type] = (this.listeners[type] || []).filter(one => one !== run); }
  focus() { this.ownerDocument.activeElement = this; }
}
const dataName = key => 'data-' + String(key).replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());

function read(doc, into, markup) {
  let at = into, end = 0;
  const token = /<!--[\s\S]*?-->|<\/([\w:-]+)\s*>|<([\w:-]+)((?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/g;
  for (let hit; (hit = token.exec(markup));) {
    if (hit.index > end) at.append(new Text(decode(markup.slice(end, hit.index))));
    end = token.lastIndex;
    if (hit[1]) { for (let up = at; up !== into; up = up.parentNode) if (up.localName.toLowerCase() === hit[1].toLowerCase()) { at = up.parentNode; break; } continue; }
    if (!hit[2]) continue;
    const name = hit[2], html = at.namespaceURI === NS.html || /^(?:foreignObject|title|desc|mtext|mi|mo|mn|ms)$/i.test(at.localName);
    const ns = name === 'svg' || name === 'math' ? NS[name] : html ? NS.html : at.namespaceURI;
    const node = new Element(doc, ns === NS.svg ? name : name.toLowerCase(), ns);
    for (const [, key, a, b, c] of hit[3].matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) node.setAttribute(key, decode(a ?? b ?? c ?? ''));
    at.append(node);
    if (!(ns === NS.html ? VOID.has(node.localName) : hit[4])) at = node;
  }
  if (end < markup.length) at.append(new Text(decode(markup.slice(end))));
}

function createDrawingPage() {
  const doc = { activeElement: null, defaultView: null };
  doc.createElement = name => new Element(doc, name.toLowerCase());
  doc.documentElement = doc.createElement('html'); doc.documentElement.setAttribute('data-theme', 'dark');
  doc.head = doc.createElement('head'); doc.body = doc.createElement('body'); doc.documentElement.append(doc.head, doc.body);
  doc.querySelectorAll = selector => doc.documentElement.querySelectorAll(selector);
  doc.querySelector = selector => doc.documentElement.querySelector(selector);
  doc.getElementById = id => doc.documentElement.querySelectorAll('[id]').find(node => node.id === id) || null;
  return doc;
}
module.exports = { createDrawingPage };
