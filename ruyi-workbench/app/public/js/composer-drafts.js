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
  // 已经从框里拿走、服务端还没说收下的那句：框里看不见它，本机那份里一直有，这一页这时关掉或刷新也不会丢。
  const flight = new Map();   // 线程 -> 还在路上的那几句，先发的在前
  const watchers = new Set();
  function load(raw) {
    drafts = {};
    try {
      const saved = JSON.parse(raw || '{}');
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        for (const [id, text] of Object.entries(saved)) if (typeof text === 'string' && text) drafts[id] = text;
        for (const [id, texts] of flight) for (const text of texts) if (drafts[id]?.startsWith(text) && !(drafts[id] = drafts[id].slice(text.length).trimStart())) delete drafts[id];
      }
    } catch { drafts = {}; }
  }
  try { load(storage?.getItem(KEY)); } catch { /* 本机存储不可用：只在这一页里记着 */ }
  let owner = '', echo = false;
  // 按下「新建」那一刻：在哪条线程、手上是什么（first）、之后又打过字没有（typed）。typed 之后框里的字归新线程，旧线程的话是 text。
  let creating = null;
  const forNew = id => Boolean(creating?.typed && creating.owner === id);
  // 在飞的那句：它是否还原样摆在草稿开头。被改短、换成别的字之后，到了也不从新写的字里裁。
  const flying = new Map();
  function touch(id, text) { const sent = flying.get(id); if (sent && !String(text || '').trimStart().startsWith(sent)) flying.set(id, ''); }
  // 每条线程这一份是什么时候动笔的：线程问了话，动笔在它之前的那句不是写给它的（thread-say.js begun）。上次留下的算很久以前。
  const started = new Map(Object.keys(drafts).map(id => [id, 0]));
  // 另一个标签页存了草稿：整份是一起写的，先换成它那一份，这边再写就不会把它的抹掉。同一条线程两边都开着、这边又没动过的，跟着换 ——
  // 只在人不在这一页的时候换，也不再存一遍：晚到的回声会把那一页正打着的字盖掉。
  try {
    globalThis.addEventListener?.('storage', event => {
      if (event.key !== KEY) return;
      const before = drafts; load(event.newValue);
      const now = String(drafts[owner] || '');
      if (documentRef?.hasFocus?.()) return;
      if (owner && !creating && now !== String(before[owner] || '') && input.value === String(before[owner] || '')) { echo = true; try { put(now); } finally { echo = false; } }
      for (const id of new Set([...Object.keys(before), ...Object.keys(drafts)])) if (before[id] !== drafts[id]) for (const tell of watchers) tell(id);
    });
  } catch { /* 没有窗口的宿主 */ }

  function keep(id, text) {
    if (!id) return;
    delete drafts[id];                       // 重新放到最后：超出上限时先丢最久没动过的
    const value = String(text || '');
    if (value.trim()) drafts[id] = value.slice(0, MAX_CHARS);
    if (!value.trim()) started.delete(id); else if (!started.has(id)) started.set(id, Date.now());
    const ids = Object.keys(drafts);
    for (const old of ids.slice(0, Math.max(0, ids.length - MAX_THREADS))) delete drafts[old];
    save();
    for (const tell of watchers) tell(id);
  }
  function save() {
    const all = { ...drafts };
    for (const [id, texts] of flight) all[id] = [...texts, ...(drafts[id] ? [drafts[id]] : [])].join('\n');
    try { if (Object.keys(all).length) storage?.setItem(KEY, JSON.stringify(all)); else storage?.removeItem(KEY); } catch { /* 本机存不下就只在这一页里记着 */ }
  }

  // 框里的字由程序换掉：input 事件把高度、发送钮、开机恢复的那一份一起对上，也把草稿记下。
  function put(text) {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    if (creating) Object.assign(creating, { text, first: text, typed: false });   // 这不是「接着打的字」：它仍归这条
  }
  // 新线程没有建成，或者人先去了别处：框里的字归旧线程。这期间旧线程自己的话变过（没递出去的回来了、右栏里接着写了），排在它前面。
  function rejoin() {
    const was = creating, box = String(input.value || '');
    creating = null;
    if (!was?.typed || was.text === was.first) return box;
    const added = was.first && box.startsWith(was.first) ? box.slice(was.first.length) : box;
    return was.text + (was.text.trim() && added.trim() && added === box ? '\n' : '') + added;
  }

  function show(event) {
    const id = String(currentId() || '');
    if (id === owner) return;
    const from = owner, box = String(input.value || '');
    const made = event?.detail?.created && creating?.owner === from ? creating : null;
    const held = made ? box : rejoin();
    owner = id;
    creating = null;
    if (!from && held) {   // 开线程之前写的（或开机恢复的）：跟着进来。开机恢复的那份只认得框里的字，这条线程自己存的更全就用它的
      if (String(drafts[id] || '').endsWith(held)) put(drafts[id]); else keep(id, held);
      return;
    }
    if (made && (made.typed || box !== made.first)) { keep(from, made.text); keep(id, box); return; }   // 插入的引用、模板没有 input 事件，所以也比字
    if (held) keep(from, held);
    const next = id ? String(drafts[id] || '') : '';
    if (next !== box) put(next);
  }

  input.addEventListener('input', () => { if (echo) return; if (creating) creating.typed = true; else touch(owner, input.value); keep(owner, input.value); });
  // 发送之后输入框是被直接清空的，没有 input 事件；在飞时继续写的那几个字仍然算草稿。
  input.addEventListener('ruyi:composer-sent', () => { const id = owner; if (creating) Object.assign(creating, { text: '', first: '', typed: false }); later(() => { if (id === owner) keep(id, input.value); else keep(id, ''); }); });
  const mark = () => { const text = String(input.value || ''); creating = { owner, text, first: text, typed: false }; };
  documentRef.addEventListener('ruyi:thread-creating', () => { if (!forNew(owner)) mark(); });   // 没等建好又按了一次：框里仍是写给新线程的字
  // 手上的话正在交给旧线程（插话在飞、随「盯着」交给管家）：它不是写给新线程的，从此刻重新算起。
  documentRef.addEventListener('ruyi:composer-taken', () => { if (creating) mark(); });
  documentRef.addEventListener('ruyi:thread-shown', show);
  // 输入法正在组字时不动框里的字：那会把拼到一半的音节留下来。先记着，组完再做。
  // 组字的那个框可能没等到收尾就不在了（提问窗口在别处被答掉），所以看它还在不在、光标还在不在它里面，等的时候也自己再看一眼。
  let composing = null, looking = null;
  const waiting = [];
  const busy = () => Boolean(composing && composing.isConnected !== false && (documentRef.activeElement === undefined || documentRef.activeElement === composing));
  function flush() {
    clearTimeout(looking); looking = null;
    while (waiting.length && !busy()) waiting.shift()();
    if (waiting.length) looking = setTimeout(flush, 300);
  }
  documentRef.addEventListener('compositionstart', event => { composing = event.target; });
  documentRef.addEventListener('compositionend', () => { composing = null; later(flush); });
  const settled = work => (...args) => { if (!busy()) work(...args); else { waiting.push(() => work(...args)); if (!looking) looking = setTimeout(flush, 300); } };
  documentRef.addEventListener('ruyi:thread-not-created', settled(() => { if (!creating) return; const text = rejoin(); if (text === input.value) keep(owner, text); else put(text); }));

  // 此刻正摆在这个输入框里的那条，以框里的字为准：模板、引用直接写进框里，没有 input 事件。
  const draftOf = id => String((id && forNew(id) ? creating.text : id && id === owner ? input.value : drafts[String(id || '')]) || '');
  // 别处（管家右栏）写了这条线程的草稿；它此刻正摆在这个输入框里，就跟着换。先换框里的：看着这份草稿的人（onChange）来问时，读到的就是新的。
  function write(id, text) {
    if (!id) return;
    touch(id, text);
    if (forNew(id)) { creating.text = String(text || ''); keep(id, text); return; }   // 框里已经是写给新线程的字了
    if (id !== owner || input.value === text) keep(id, text); else put(text);
  }
  // 发给一条线程的话，都按线程记，不看屏幕上此刻是谁：
  //   sending  在路上，字还摆在框里（插话、右栏）。
  //   fly      在路上，字已经从框里拿走（工作台起一回合）；landed = 服务端收下了。
  //   gone     到了：从那条线程的草稿里拿掉；它后面接着写的字留着。
  //   back     没有递给任何人：放回那条线程的草稿，排在后来写的字前面。
  function sending(id, text) { flying.set(String(id || ''), String(text || '').trim()); }
  const gone = settled((id, text) => {
    const sent = String(text || '').trim(), rest = draftOf(id).trimStart(), whole = !flying.has(id) || flying.get(id) === sent;
    flying.delete(id);
    if (!id || !sent || !rest || !whole) return;
    if (rest.startsWith(sent)) write(id, rest.slice(sent.length).trimStart());
    else if (rest.length >= MAX_CHARS && sent.startsWith(rest)) write(id, '');   // 草稿只存得下前一段
  });
  const back = settled((id, text) => {
    const words = String(text || '').trim(), now = draftOf(id);
    flying.delete(id); settle(id, words);
    if (id && words) { write(id, words + (now.trim() ? '\n' + now : '')); started.set(id, 0); }   // 它是从前写的，不是此刻动笔
  });
  function fly(id, text) {
    const words = String(text || '').trim();
    if (!id || !words) return;
    flight.set(id, [...(flight.get(id) || []), words]); gone(id, words); keep(id, draftOf(id));
  }
  // 只了结它自己那一句：同一条线程可能还有一句在路上。
  function settle(id, words) {
    const texts = flight.get(id) || [], at = texts.indexOf(words);
    if (at < 0) return false;
    if (texts.length === 1) flight.delete(id); else flight.set(id, texts.filter((_, index) => index !== at));
    return true;
  }
  function landed(id, text) { if (settle(id, String(text || '').trim())) save(); }

  // 这一份是什么时候动笔的；没有草稿就是此刻。
  const begun = id => (started.has(id) ? started.get(id) : draftOf(id).trim() ? 0 : Date.now());

  return Object.freeze({ show, write, sending, fly, landed, gone, back, draftOf, begun, forNew: () => forNew(owner), onChange: tell => { watchers.add(tell); } });
}
