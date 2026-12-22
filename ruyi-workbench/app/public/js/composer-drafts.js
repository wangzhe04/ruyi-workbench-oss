'use strict';

// composer-drafts.js — 每条线程记着自己没发出去的话。
// 修前全程只有一份草稿：在 A 里写了一半去看 B，那半句跟着人过去，回车就发进了 B。
// 规矩：
//   · 换到哪条线程，输入框里就是那条线程自己的草稿；换走时把手上的留在原处；
//   · 还没有任何线程时写的话，归第一条打开的线程（开机恢复的那份也走这里）；
//   · 发出去的那一刻就忘掉；手动清空也算忘掉。新线程不会把上一条的话带过去，也不会弄丢它。
// 只存文字，只在本机（localStorage）。

const KEY = 'wcw.drafts';
const MAX_THREADS = 40;
const MAX_CHARS = 100000;

export function createComposerDrafts({
  input,
  currentId = () => '',
  storage = globalThis.localStorage,
  documentRef = globalThis.document,
  later = run => setTimeout(run, 0),
} = {}) {
  let drafts = {};
  try {
    const saved = JSON.parse(storage?.getItem(KEY) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      for (const [id, text] of Object.entries(saved)) if (typeof text === 'string' && text) drafts[id] = text;
    }
  } catch { drafts = {}; }
  let owner = '';

  function keep(id, text) {
    if (!id) return;
    delete drafts[id];                       // 重新放到最后：超出上限时先丢最久没动过的
    const value = String(text || '');
    if (value.trim()) drafts[id] = value.slice(0, MAX_CHARS);
    const ids = Object.keys(drafts);
    for (const old of ids.slice(0, Math.max(0, ids.length - MAX_THREADS))) delete drafts[old];
    try { if (Object.keys(drafts).length) storage?.setItem(KEY, JSON.stringify(drafts)); else storage?.removeItem(KEY); } catch { /* 本机存不下就只在这一页里记着 */ }
  }

  function show() {
    const id = String(currentId() || '');
    if (id === owner) return;
    const held = String(input.value || '');
    const from = owner;
    owner = id;
    if (!from && held) { keep(id, held); return; }   // 开线程之前写的（或开机恢复的）：跟着进来
    if (held) keep(from, held);
    const next = id ? String(drafts[id] || '') : '';
    if (next === held) return;
    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));   // 高度、发送钮、开机恢复的那一份一起对上
  }

  input.addEventListener('input', () => keep(owner, input.value));
  // 发送之后输入框是被直接清空的，没有 input 事件；在飞时继续写的那几个字仍然算草稿。
  input.addEventListener('ruyi:composer-sent', () => { const id = owner; later(() => { if (id === owner) keep(id, input.value); else keep(id, ''); }); });
  documentRef.addEventListener('ruyi:thread-shown', show);

  return Object.freeze({ show, draftOf: id => String(drafts[String(id || '')] || '') });
}
