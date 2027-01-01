'use strict';
// 直跑真的 composer-voice.js + composer-drafts.js 的轻量页面：一个输入框、一枚麦克风、几条线程。语音识别由测试给回包
// （script：每送一块声音回哪一句），不开服务、不碰真麦克风。globalThis 上的桩在 close() 时撤掉。
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const PUBLIC_JS = path.resolve(__dirname, '../../ruyi-workbench/app/public/js');
const load = name => import(pathToFileURL(path.join(PUBLIC_JS, name)).href);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

class Node extends EventTarget {
  constructor(tag) { super(); this.tagName = String(tag).toUpperCase(); this.childNodes = []; this.dataset = {}; this.style = {}; this.attrs = {}; this.textContent = ''; this.isConnected = true; this.classList = { add() {}, remove() {}, toggle() {} }; }
  setAttribute(key, value) { this.attrs[key] = value; }
  appendChild(node) { node.parentNode = this; this.childNodes.push(node); return node; }
  insertBefore(node, before) { node.parentNode = this; this.childNodes.splice(Math.max(0, this.childNodes.indexOf(before)), 0, node); return node; }
  get nextSibling() { const all = this.parentNode ? this.parentNode.childNodes : []; return all[all.indexOf(this) + 1] || null; }
  checkVisibility() { return true; }
  remove() {}
  click() { this.dispatchEvent(new Event('click')); }
  focus() { globalThis.document.activeElement = this; }
  // 冒泡只到 document：发送事件是在那里听的。
  dispatchEvent(event) {
    const kept = super.dispatchEvent(event);
    if (event.bubbles && this !== globalThis.document) { const up = new CustomEvent(event.type, { detail: event.detail }); Object.defineProperty(up, 'target', { value: this }); globalThis.document.dispatchEvent(up); }
    return kept;
  }
}
// 与浏览器同一条规矩：换上不同的字，光标就到末尾。
class Box extends Node {
  constructor() { super('textarea'); this.text = ''; this.selectionStart = 0; this.selectionEnd = 0; }
  get value() { return this.text; }
  set value(next) { if (this.text === String(next)) return; this.text = String(next); this.selectionStart = this.selectionEnd = this.text.length; }
  setSelectionRange(from, to) { this.selectionStart = Math.min(from, this.text.length); this.selectionEnd = Math.min(to, this.text.length); }
  type(words) { const at = this.selectionStart; this.text = this.text.slice(0, at) + words + this.text.slice(this.selectionEnd); this.selectionStart = this.selectionEnd = at + words.length; this.dispatchEvent(new Event('input', { bubbles: true })); }
}

const LIVE = { asrProviderId: 'p', asrModel: 'm', asrStreamProviderId: 's', asrStreamModel: 'm', asrFixMode: 'off' };
const PAUSED = { asrProviderId: 'p', asrModel: 'm' };

// transcript：按停顿切段那一路转写回来的字；correct(text)：第二遍；transcribed / corrected / microphone：等到放行才回（deferred）。
async function voicePage({ config = LIVE, script = [], finish = [], transcript = '', correct = text => text, transcribed = null, corrected = null, microphone = null } = {}) {
  const kept = new Map(), set = (key, value) => { kept.set(key, Object.getOwnPropertyDescriptor(globalThis, key)); Object.defineProperty(globalThis, key, { configurable: true, writable: true, value }); };
  const doc = new Node('#document'); doc.body = new Node('body'); doc.activeElement = doc.body; doc.visibilityState = 'visible'; doc.hasFocus = () => true;
  doc.createElement = tag => new Node(tag); doc.createElementNS = (_ns, tag) => new Node(tag); doc.getElementById = () => null; doc.querySelector = () => null; doc.documentElement = new Node('html');
  const track = Object.assign(new EventTarget(), { stop() {} }), media = { getTracks: () => [track], getAudioTracks: () => [track] };
  let processor = null, clock = 0;
  set('document', doc);
  set('isSecureContext', true);
  set('navigator', { mediaDevices: { getUserMedia: async () => { if (microphone) await microphone; return media; } }, language: 'zh-CN' });
  set('MediaRecorder', class extends EventTarget { static isTypeSupported() { return true; } start() {} stop() { queueMicrotask(() => { const data = new Event('dataavailable'); data.data = new Blob(['x'.repeat(100)]); this.dispatchEvent(data); this.dispatchEvent(new Event('stop')); }); } });
  set('AudioContext', class {
    constructor() { this.sampleRate = 16000; this.state = 'running'; this.destination = {}; }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createScriptProcessor() { processor = { connect() {}, disconnect() {}, onaudioprocess: null }; return processor; }
    createAnalyser() { return { connect() {}, getFloatTimeDomainData(samples) { samples.fill(0.5); } }; }
    async close() {}
  });
  const real = globalThis.performance;
  set('performance', { now: () => real.now() + clock });
  const window_ = new EventTarget();
  for (const key of ['addEventListener', 'removeEventListener']) set(key, window_[key].bind(window_));
  const store = new Map(), storage = { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: key => store.delete(key) };

  const { createComposerDrafts } = await load('composer-drafts.js'), { createComposerVoice } = await load('composer-voice.js');
  const box = new Box(), bar = new Node('div'), send = bar.appendChild(new Node('button')), page = { id: '' }, toasts = [], calls = [];
  const json = body => new Response(JSON.stringify(body));
  let block = 0;
  const drafts = createComposerDrafts({ input: box, currentId: () => page.id, storage, tabStorage: storage, documentRef: doc });
  const voice = createComposerVoice({ state: { config }, id: 'mic' + Math.random(), input: () => box, anchor: () => send, notify: text => toasts.push(text), request: async (url, options) => {
    calls.push(url);
    if (url.endsWith('/sessions')) return json({ ok: true, id: 'a'.repeat(32) });
    if (url.endsWith('/audio')) return json({ ok: true, partial: '', finals: [], ...(script[block++] || {}) });
    if (url.endsWith('/finish')) return json({ ok: true, finals: finish });
    if (url === '/api/audio/correct') { if (corrected) await corrected; return json({ ok: true, text: correct(JSON.parse(options.body).text) }); }
    if (url.startsWith('/api/audio/transcribe')) { if (transcribed) await transcribed; return json({ ok: true, text: transcript }); }
    return json({ ok: true });
  } });
  voice.sync();
  const mic = bar.childNodes[0], tell = (type, detail) => doc.dispatchEvent(new CustomEvent(type, { detail }));
  return {
    box, mic, voice, drafts, page, doc, toasts, calls, track, Node, sleep, tell,
    show: (id, created = false) => { page.id = id; tell('ruyi:thread-shown', { created }); },
    click: async () => { mic.focus(); mic.click(); await sleep(30); },
    // 送一块声音，等它的回包落进框里（每 250 ms 送一次）。
    hear: async () => { const heard = block; processor.onaudioprocess({ inputBuffer: { getChannelData: () => new Float32Array(8000).fill(0.1) } }); for (let i = 0; i < 400 && block === heard; i++) await sleep(10); await sleep(20); },
    until: async test => { for (let i = 0; i < 100 && !test(); i++) await sleep(20); return Boolean(test()); },
    later: ms => { clock += ms; },
    sent: text => { box.dispatchEvent(new CustomEvent('ruyi:composer-sent', { bubbles: true, detail: { text } })); box.value = ''; },
    close: () => { voice.cancel(); for (const [key, was] of kept) if (was) Object.defineProperty(globalThis, key, was); else delete globalThis[key]; },
  };
}
module.exports = { voicePage, LIVE, PAUSED, sleep };
