'use strict';

// composer-drafts.js — 每条线程记着自己没发出去的话。
// 修前全程只有一份草稿：在 A 里写了一半去看 B，那半句跟着人过去，回车就发进了 B。
// 规矩：
//   · 换到哪条线程，输入框里就是那条线程自己的草稿；换走时把手上的留在原处；
//   · 还没有任何线程时写的话，归第一条打开的线程（开机恢复的那份也走这里）；
//   · 发出去的那一刻就忘掉；手动清空也算忘掉。新线程不会把上一条的话带过去，也不会弄丢它；
//   · 按了「新建」、新线程还没建好时接着打的字，是写给新线程的：跟着进去，旧线程留着按下那一刻的话（附件同此）。
//   · 管家右栏的输入框用的是同一份（steward-thread-composer.js，经 write）：那边写了一半，这边接着写。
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
  const watchers = new Set();
  function load(raw) {
    drafts = {};
    try {
      const saved = JSON.parse(raw || '{}');
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        for (const [id, text] of Object.entries(saved)) if (typeof text === 'string' && text) drafts[id] = text;
      }
    } catch { drafts = {}; }
  }
  try { load(storage?.getItem(KEY)); } catch { /* 本机存储不可用：只在这一页里记着 */ }
  // 另一个标签页存了草稿：整份是一起写的，先换成它那一份，这边再写就不会把它的抹掉。
  try { globalThis.addEventListener?.('storage', event => { if (event.key === KEY) load(event.newValue); }); } catch { /* 没有窗口的宿主 */ }
  let owner = '';
  let creating = null;   // 按下「新建」那一刻：在哪条线程、手上是什么、之后又打过字没有

  function keep(id, text) {
    if (!id) return;
    delete drafts[id];                       // 重新放到最后：超出上限时先丢最久没动过的
    const value = String(text || '');
    if (value.trim()) drafts[id] = value.slice(0, MAX_CHARS);
    const ids = Object.keys(drafts);
    for (const old of ids.slice(0, Math.max(0, ids.length - MAX_THREADS))) delete drafts[old];
    try { if (Object.keys(drafts).length) storage?.setItem(KEY, JSON.stringify(drafts)); else storage?.removeItem(KEY); } catch { /* 本机存不下就只在这一页里记着 */ }
    for (const tell of watchers) tell(id);
  }

  function show(event) {
    const id = String(currentId() || '');
    if (id === owner) return;
    const held = String(input.value || '');
    const from = owner;
    const made = event?.detail?.created && creating?.owner === from ? creating : null;
    owner = id;
    creating = null;
    if (!from && held) { keep(id, held); return; }   // 开线程之前写的（或开机恢复的）：跟着进来
    if (made && (made.typed || held !== made.text)) { keep(from, made.text); keep(id, held); return; }   // 插入的引用、模板没有 input 事件，所以也比字
    if (held) keep(from, held);
    const next = id ? String(drafts[id] || '') : '';
    if (next === held) return;
    input.value = next;
    input.dispatchEvent(new Event('input', { bubbles: true }));   // 高度、发送钮、开机恢复的那一份一起对上
  }

  input.addEventListener('input', () => { if (creating) creating.typed = true; keep(owner, input.value); });
  // 发送之后输入框是被直接清空的，没有 input 事件；在飞时继续写的那几个字仍然算草稿。
  input.addEventListener('ruyi:composer-sent', () => { const id = owner; if (creating) { creating.text = ''; creating.typed = false; } later(() => { if (id === owner) keep(id, input.value); else keep(id, ''); }); });
  const mark = () => { creating = { owner, text: String(input.value || ''), typed: false }; };
  documentRef.addEventListener('ruyi:thread-creating', mark);
  // 手上的话正在交给旧线程（插话在飞、随「盯着」交给管家）：它不是写给新线程的，从此刻重新算起。
  documentRef.addEventListener('ruyi:composer-taken', () => { if (creating) mark(); });
  documentRef.addEventListener('ruyi:thread-shown', show);

  // 此刻正摆在这个输入框里的那条，以框里的字为准：模板、引用直接写进框里，没有 input 事件。
  const draftOf = id => String((id && id === owner ? input.value : drafts[String(id || '')]) || '');
  // 别处写了这条线程的草稿；它此刻正摆在这个输入框里，就跟着换（input 事件把高度、发送钮、开机恢复的那一份一起对上）。
  // 正在新建线程时这不是「接着打的字」：它仍归这条，不跟去新线程。
  function write(id, text) {
    if (!id || id !== owner || input.value === text) { keep(String(id || ''), text); return; }
    if (creating?.typed) { creating.text = text; return; }   // 框里已经是写给新线程的字了
    input.value = text;   // 先换框里的：看着这份草稿的人（onChange）问 draftOf 时，读到的就是新的
    input.dispatchEvent(new Event('input', { bubbles: true }));   // 连草稿一起记下
    if (creating) { creating.text = text; creating.typed = false; }
  }
  // 发给一条线程的话有两种下场，都按线程记，不看屏幕上此刻是谁：
  //   gone  到了：从那条线程的草稿里拿掉；它后面接着写的字留着。
  //   back  没有递给任何人：放回那条线程的草稿，排在后来写的字前面。
  const held = id => (creating?.typed && creating.owner === id ? creating.text : draftOf(id));
  function gone(id, text) {
    const sent = String(text || '').trim(), rest = held(id).trimStart();
    if (!id || !sent || !rest) return;
    if (rest.startsWith(sent)) write(id, rest.slice(sent.length).trimStart());
    else if (rest.length >= MAX_CHARS && sent.startsWith(rest)) write(id, '');   // 草稿只存得下前一段
  }
  function back(id, text) {
    const words = String(text || '').trim(), now = held(id);
    if (!id || !words) return;
    write(id, words + (now.trim() ? '\n' + now : ''));
  }

  return Object.freeze({ show, write, gone, back, draftOf, onChange: tell => { watchers.add(tell); } });
}
