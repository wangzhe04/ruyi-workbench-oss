'use strict';
// 直跑完整 chat runtime 的轻量 DOM 桩。发送请求由测试控制，不启动 provider 或后台服务。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// The attachment tray re-exports this production image state function.
function imageBindings(state, api = async () => { throw Error('unexpected image API'); }) {
  const file = path.resolve(__dirname, '../../ruyi-workbench/app/public/js/protected-image-state.js');
  const source = fs.readFileSync(file, 'utf8');
  const imports = source.match(/^import .*;$/gm) || [];
  const expected = ["import { state } from './state.js';", "import { api, apiRaw } from './net.js';", "import { t } from './i18n.js';"];
  if (JSON.stringify(imports.map(line => line.trim())) !== JSON.stringify(expected)) throw Error('image state imports changed');
  const tray = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/attachment-tray.js'), 'utf8');
  if (!tray.includes("export { prepareProtectedImages } from './protected-image-state.js';")) throw Error('image re-export changed');
  const context = vm.createContext({ state, api, apiRaw: api, t: key => key, AbortController, URL, TextEncoder, crypto: require('node:crypto').webcrypto });
  const script = source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  return vm.runInContext(script + '\n({ prepareProtectedImages, invalidateImageOperations })', context);
}

// The one reader of streams (net.js), as it is there.
const net = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/net.js'), 'utf8');
const readNdjsonStream = vm.runInNewContext(net.slice(net.indexOf('export async function readNdjsonStream'), net.indexOf('\n}\n', net.indexOf('export async function readNdjsonStream')) + 2).replace('export ', '') + '\nreadNdjsonStream', { TextDecoder });

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function fixture({ imageApi, waitForSkillSelection, ...more } = {}) {
  class Element {
    constructor() { this.value = ''; this.children = []; this.dataset = {}; this.style = {}; this.events = []; this.isConnected = true; this.classList = { add() {}, remove() {}, toggle() {} }; }
    append(...items) { this.children.push(...items); }
    appendChild(item) { this.append(item); return item; }
    replaceChildren(...items) { this.children = items; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    addEventListener() {}
    setAttribute() {}
    dispatchEvent(event) { this.events.push({ type: event.type, text: event.detail?.text, before: this.value, bubbles: event.bubbles }); }
    focus() {}
    remove() { this.removed = true; this.isConnected = false; }
    closest() { return null; }
  }
  const nodes = { promptInput: new Element(), messages: new Element(), sendBtn: new Element(), steerDeliveryMode: new Element(), composerHint: new Element() };
  const state = { currentSession: { id: 'A', messages: [] }, config: {}, attachments: [], streaming: false, sessionRelay: { sessionId: 'A', channel: 'steer', live: true } };
  const calls = [], streams = [], toasts = [], rows = [], store = new Map();
  const win = {};
  const context = {
    document: { activeElement: null, querySelector: () => null, createTextNode: () => Object.assign(new Element(), { data: '', appendData(text) { this.data += text; } }) }, window: win,
    Event: class { constructor(type, options) { this.type = type; Object.assign(this, options); } },
    CustomEvent: class { constructor(type, options) { this.type = type; Object.assign(this, options); } },
    localStorage: { removeItem: key => store.delete(key) },
    Date: class extends Date { static now() { return Date.now() + fx.ahead; } },   // fx.ahead: so much later it is for the page
    AbortController, TextDecoder, setTimeout, clearTimeout, setInterval: (...args) => setInterval(...args).unref(), clearInterval, performance, requestAnimationFrame: run => setTimeout(run, 0), cancelAnimationFrame: clearTimeout,
    prepareProtectedImages: imageBindings(state, imageApi).prepareProtectedImages,
  };
  const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/chat-stream-runtime.js'), 'utf8');
  const importLine = "import { prepareProtectedImages } from './attachment-tray.js';";
  if (!source.includes(importLine)) throw Error('image preparation import changed');
  const create = vm.runInNewContext(source.replace(importLine, '').replace(/^export /gm, '') + '\ncreateChatStreamRuntime', context);
  const fx = { state, nodes, calls, streams, toasts, rows, store, sending: [], flown: [], landed: [], loosened: [], seen: [], returned: [], renders: 0, ahead: 0, gone: [], back: [], offered: [], free: true, stored: [], busy: {}, receipt: { ok: true, stopped: true }, paused: [], drawn: [], seq: 0, response: deferred(), preflight: null, creation: null, win };
  fx.choose = id => { fx.seq += 1; state.currentSession = id ? { id, messages: [] } : null; state.sessionRelay = null; fx.runtime.steerPendingList.length = 0; fx.runtime.steeredSeen.length = 0; };
  fx.runtime = create({
    state, $: id => nodes[id] || null, sessionSelectionSeq: () => fx.seq,
    t: key => key, toast: (...args) => toasts.push(args), apiErrText: error => String(error?.message || error),
    // 读线程(没有 body)立刻回盘上那份:fx.stored = messages
    api: (url, options) => { if (!options?.body) return fx.stored ? Promise.resolve({ session: { id: 'A', messages: fx.stored, turnSeq: Number(fx.stored.at(-1)?.turnSeq) || 0 }, ...fx.busy }) : Promise.reject(new TypeError('Failed to fetch')); calls.push({ url, body: JSON.parse(options.body) }); return url === '/api/stop' ? Promise.resolve(fx.receipt) : fx.response.promise; },
    // 唯一的发话入口(js/thread-say.js):开流的那种挂着不回,先问一声的那种由测试给回包。
    sayToThread: (words, { signal } = {}) => {
      if (words.whenIdle === 'stream') { const stream = { body: words, signal, ...deferred() }; streams.push(stream); return stream.promise; }   // stream.reject(拒绝) = 服务端没收
      calls.push({ say: true, body: words }); return fx.response.promise;
    },
    words: { begun: () => 5, fly: (...args) => { fx.flown.push(args); return args[1]; }, landed: (...args) => fx.landed.push(args), loose: (id, key) => { fx.loosened.push([id, key]); return Boolean(key); }, seen: (...args) => { fx.seen.push(args); return fx.returned; }, sending: (...args) => fx.sending.push(args), gone: (id, text, files) => { fx.gone.push([id, text, files]); if (state.currentSession?.id === id) state.attachments = state.attachments.filter(file => !files.includes(file)); }, back: (id, text, files) => fx.back.push([id, text, files]), offer: (...args) => { fx.offered.push(args); return fx.free; } },   // 按线程动草稿与附件:记下是哪一条的
    waitForSkillSelection, readNdjsonStream,
    syncContextWindowManual: () => fx.preflight ? fx.preflight.promise : Promise.resolve(),
    newSession: () => fx.creation.promise,
    el: () => new Element(), autoGrow() {}, isProviderMode: () => true,
    agentCliMeta: () => ({ id: 'claude' }), currentEngineMeta: () => ({}), currentWorkspace: () => '',
    iconTextBtn() {}, authHeaders: () => ({}), updateJumpLatest() {}, renderSessions() {}, renderAttachments() {}, scrollMessagesToBottom() {}, maybeScrollToBottom() {}, compactNarrativeProcessRuns() {},
    messageShell: () => ({ row: new Element(), main: new Element() }),
    renderStaticMessage: message => { rows.push(message); const row = new Element(); fx.drawn.push(row); return row; },
    // 一回合收尾要用到的
    settleLiveThinking() {}, highlightIn() {}, renderMarkdown() {}, renderStepBar() {}, renderContextMeter() {}, latestUsage: () => null, refreshSessions: async () => {}, noteMaintenanceFailure: (...args) => fx.paused.push(args), renderMissionBar() {}, noteDisplayTitle() {}, renderResumeBanner() {}, renderCurrentSession: () => { fx.renders += 1; }, ...more,
  });
  fx.send = text => { nodes.promptInput.value = text; store.set('wcw.draft', text); return fx.runtime.sendPrompt(); };
  return fx;
}

module.exports = { fixture, deferred, imageBindings };
