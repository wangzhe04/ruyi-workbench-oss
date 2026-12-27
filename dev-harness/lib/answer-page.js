'use strict';
// The page's own drawing of answers (public/js/chat-render-primitives.js, chat-static-renderer.js) on a very small DOM, for
// unit tests without a browser. It reads HTML the way a browser does where that decides what a person sees: an element that
// is not known swallows its own name, and after <title>, <textarea>, <style> or <script> everything is raw text up to the end tag.
// Selectors: tags, classes, ids, [attribute], :not(…), "a b"; "a > b" is read as "a b".
//   const page = await answerPage(); page.shown(page.renderMarkdown('…', { conversation: true }));
const fs = require('node:fs'), path = require('node:path');
const { pathToFileURL } = require('node:url');
const PUBLIC = path.resolve(__dirname, '../../ruyi-workbench/app/public');

const VOID = new Set(['INPUT', 'BR', 'HR', 'IMG', 'COL', 'WBR', 'SOURCE', 'META', 'LINK']), RAW = new Set(['TITLE', 'TEXTAREA', 'STYLE', 'SCRIPT']);
const decode = text => text.replace(/&(lt|gt|quot|#39|amp);/g, (_, name) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' })[name]);
const encode = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

class Text { constructor(text) { this.nodeType = 3; this.textContent = String(text); this.parentNode = null; } remove() { this.parentNode?.take(this); } }
class Events {
  constructor() { this.heard = []; }
  addEventListener(type, run) { this.heard.push({ type, run }); }
  removeEventListener(type, run) { this.heard = this.heard.filter(row => row.type !== type || row.run !== run); }
  dispatchEvent(event) { for (const row of [...this.heard]) if (row.type === event.type) row.run.call(this, event); return true; }
}
class Element extends Events {
  constructor(tag) {
    super();
    Object.assign(this, { nodeType: 1, tagName: String(tag).toUpperCase(), childNodes: [], attributes: [], parentNode: null, value: '', style: { setProperty() {} } });
    if (this.tagName === 'TEMPLATE') this.content = new Element('fragment');
    this.dataset = new Proxy({}, { get: (_, key) => this.getAttribute(kebab(key)) ?? undefined, set: (_, key, value) => { this.setAttribute(kebab(key), value); return true; } });
    const names = () => this.className.split(/\s+/).filter(Boolean);
    this.classList = {
      contains: name => names().includes(name), add: (...more) => { this.className = [...new Set([...names(), ...more])].join(' '); }, remove: (...less) => { this.className = names().filter(name => !less.includes(name)).join(' '); },
      toggle: (name, on = !names().includes(name)) => { this.classList[on ? 'add' : 'remove'](name); return on; },
    };
  }
  get className() { return this.getAttribute('class') || ''; } set className(value) { this.setAttribute('class', value); }
  get id() { return this.getAttribute('id') || ''; } set id(value) { this.setAttribute('id', value); }
  getAttribute(name) { return this.attributes.find(row => row.name === name)?.value ?? null; }
  setAttribute(name, value) { const row = this.attributes.find(at => at.name === name); if (row) row.value = String(value); else this.attributes.push({ name, value: String(value) }); }
  removeAttribute(name) { this.attributes = this.attributes.filter(row => row.name !== name); }
  hasAttribute(name) { return this.getAttribute(name) !== null; }
  take(node) { this.childNodes = this.childNodes.filter(child => child !== node); node.parentNode = null; }
  insertBefore(node, before) { const child = node.nodeType ? node : new Text(node); child.parentNode?.take(child); const at = this.childNodes.indexOf(before); this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, child); child.parentNode = this; return child; }
  append(...nodes) { for (const node of nodes) this.insertBefore(node, null); }
  appendChild(node) { return this.insertBefore(node, null); }
  before(node) { this.parentNode.insertBefore(node, this); }
  after(node) { this.parentNode.insertBefore(node, this.parentNode.childNodes[this.parentNode.childNodes.indexOf(this) + 1] || null); }
  replaceWith(node) { this.before(node); this.remove(); }
  remove() { this.parentNode?.take(this); }
  get firstChild() { return this.childNodes[0] || null; }
  get firstElementChild() { return this.children[0] || null; }
  get parentElement() { return this.parentNode; }
  get children() { return this.childNodes.filter(node => node.nodeType === 1); }
  get isConnected() { return false; }
  get textContent() { return this.childNodes.map(node => node.textContent).join(''); }
  set textContent(value) { this.childNodes = []; if (value !== '' && value != null) this.append(new Text(value)); }
  get innerHTML() { return (this.content || this).childNodes.map(node => node.nodeType === 3 ? encode(node.textContent) : node.outerHTML).join(''); }
  set innerHTML(html) { const into = this.content || this; into.childNodes = []; read(String(html), into); }
  get outerHTML() { const name = this.tagName.toLowerCase(); return `<${name}${this.attributes.map(row => ` ${row.name}="${encode(row.value).replace(/"/g, '&quot;')}"`).join('')}>` + (VOID.has(this.tagName) ? '' : `${this.innerHTML}</${name}>`); }
  all() { return this.children.flatMap(node => [node, ...node.all()]); }
  matches(selector) { return selector.split(',').some(one => fits(this, one.trim().split(/[\s>]+/))); }
  closest(selector) { for (let at = this; at; at = at.parentNode) if (at.matches(selector)) return at; return null; }
  querySelectorAll(selector) { return this.all().filter(node => node.matches(selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  focus() { document.activeElement = this; }
}
const kebab = key => 'data-' + String(key).replace(/[A-Z]/g, c => '-' + c.toLowerCase());
function fits(node, steps) {
  const [last] = steps.slice(-1);
  const ok = (last.match(/:not\([^)]*\)|\[[^\]]*\]|[.#]?[\w-]+|\*/g) || []).every(part => part.startsWith(':not(') ? !node.matches(part.slice(5, -1)) : part[0] === '[' ? node.hasAttribute(part.slice(1, -1).split('=')[0])
    : part[0] === '.' ? node.classList.contains(part.slice(1)) : part[0] === '#' ? node.id === part.slice(1) : part === '*' || node.tagName === part.toUpperCase());
  if (!ok || steps.length === 1) return ok;
  for (let up = node.parentNode; up; up = up.parentNode) if (fits(up, steps.slice(0, -1))) return true;
  return false;
}
function read(html, root) {
  let at = root;
  for (let i = 0; i < html.length;) {
    const rest = html.slice(i), tag = /^<(\/?)([A-Za-z][^\s>/]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/.exec(rest), comment = /^<(?:!--[\s\S]*?(?:-->|$)|[!?][^>]*>)/.exec(rest);
    if (comment) { i += comment[0].length; continue; }
    if (!tag) { const text = /^<?[^<]*/.exec(rest)[0]; at.append(new Text(decode(text))); i += text.length; continue; }
    i += tag[0].length;
    const name = tag[2].toUpperCase();
    if (tag[1]) { for (let up = at; up !== root; up = up.parentNode) if (up.tagName === name) { at = up.parentNode; break; } continue; }
    const node = new Element(name);
    for (const row of tag[3].matchAll(/([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+)))?/g)) node.setAttribute(row[1].toLowerCase(), decode(row[2] ?? row[3] ?? row[4] ?? ''));
    at.append(node);
    if (RAW.has(name)) { const end = html.toLowerCase().indexOf('</' + tag[2].toLowerCase(), i), stop = end < 0 ? html.length : end; node.append(new Text(html.slice(i, stop))); i = stop; at = node; } else if (!VOID.has(name)) at = node;
  }
}

async function answerPage(more = {}) {
  const document = Object.assign(new Events(), {
    documentElement: new Element('html'), body: new Element('body'), activeElement: null, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag), createTextNode: text => new Text(text), createComment: () => new Element('comment'),
    createTreeWalker(root) { const list = root.all(); let at = 0; return { nextNode: () => list[at++] || null }; },
  });
  const kept = new Map(), storage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, String(value)); }, removeItem: key => { kept.delete(key); } };
  Object.assign(globalThis, { document, window: globalThis, NodeFilter: { SHOW_ELEMENT: 1 }, location: { href: 'http://127.0.0.1:8765/', origin: 'http://127.0.0.1:8765' }, localStorage: storage, sessionStorage: storage, addEventListener() {} });
  const load = name => import(pathToFileURL(path.join(PUBLIC, 'js', name)).href);
  const words = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', 'zh-CN.json'), 'utf8'));
  const t = (key, values = {}) => String(words[key] ?? `[${key}]`).replace(/\{\{(\w+)\}\}/g, (_, name) => values[name] ?? '');
  const tCount = (key, count, values = {}) => t(words[key + '.other'] ? key + '.other' : key, { count, ...values });
  const el = (tag, className = '', text = '') => { const node = new Element(tag); if (className) node.className = className; if (text) node.textContent = text; return node; };
  const { state } = await load('state.js');
  const common = { el, t, tCount, state, icon: () => new Element('svg'), humanizeToolName: name => name, engineVisual: () => ({ label: '', colorVar: '' }), fmtTime: String, isProviderMode: () => false };
  const [{ createChatRenderPrimitives }, { createChatStaticRenderer }, narrative] = await Promise.all(['chat-render-primitives.js', 'chat-static-renderer.js', 'turn-narrative.js'].map(load));
  const primitives = createChatRenderPrimitives({ ...common, agentCliMeta: () => ({ id: 'claude', legacyUsageSources: [] }), escapeHtml: encode, fmtTokens: String, currentEngineMeta: () => ({}), currentModelId: () => '',
    marked: require(path.join(PUBLIC, 'vendor', 'marked.min.js')), toast() {}, apiErrText: String, refreshSessions: async () => {}, renderCurrentSession() {}, renderResumeBanner() {}, ...more });
  const renderer = createChatStaticRenderer({ ...common, ...primitives, highlightIn() {}, normalizeTurnSegments: narrative.normalizeTurnSegments, turnToolAnchorId: narrative.turnToolAnchorId, turnSummaryCard: () => null, buildNarrativeSteerSegment: () => new Element('div'), ...more });
  const drawn = html => { const box = new Element('div'); box.innerHTML = html; return box; };
  return { ...primitives, ...renderer, state, document, load, el, t, drawn, shown: html => drawn(html).textContent };
}
module.exports = { answerPage };
