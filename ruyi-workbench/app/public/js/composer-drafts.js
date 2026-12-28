'use strict';

// composer-drafts.js — 每条线程记着自己没发出去的话。
// 修前全程只有一份草稿：在 A 里写了一半去看 B，那半句跟着人过去，回车就发进了 B。
// 规矩：
//   · 换到哪条线程，输入框里就是那条线程自己的草稿；换走时把手上的留在原处；
//   · 还没有任何线程时写的话，归第一条打开的线程（开机恢复的那份也走这里）；
//   · 发出去的那一刻就忘掉；手动清空也算忘掉。新线程不会把上一条的话带过去，也不会弄丢它；
//   · 按了「新建」、新线程还没建好时接着打的字，是写给新线程的：跟着进去，旧线程留着按下那一刻的话（附件同此）。
//   · 点了另一条线程、它还没读出来时接着打的字，归刚点的那条：线程头已经写着它的名字（thread-opening.js）。盘上也分开记：这时刷新，各回各的。
//     框里那时还是上一条的话：整段换掉或清空了，之后写的也归刚点的那条，上一条的话给它留着；只改了几个字，就还是上一条的。
//   · 管家右栏的输入框用的是同一份（steward-thread-composer.js，经 write）：那边写了一半，这边接着写。
//   · 发出去、线程里还没有的那句不是草稿：它记在 words-in-flight.js，线程说没有它时才回到这里。
//   · 打字时只有【写到盘上】晚一点：手停下 pause 毫秒才写，一直不停手也最多晚 longest 毫秒；离开输入框、换线程、发送、关窗当场写。
//     内存里的这一份从不晚。整扇窗的那一份（wcw.draft，开机恢复用）同此。
// 只存文字，只在本机。原来的两个键照写，工作台另存一份，换端口也能接着写。

import { createWordsInFlight } from './words-in-flight.js';

const KEY = 'wcw.drafts';
const SENT = 'wcw.draftSent';
const MAX_THREADS = 40;
const MAX_CHARS = 100000;   // 分线程的副本有上限，正在写的那一份尽量存全
const prefix = text => text.slice(0, MAX_CHARS).replace(/[\uD800-\uDBFF]$/, '');
const NEW_DRAFT = 'wcw.newDraft';

function draftTimes(storage) {
  try {
    const times = JSON.parse(storage?.getItem('wcw.draftTimes') || '{}');
    return Object.fromEntries(Object.entries(times).filter(([, at]) => Number.isSafeInteger(at) && at > 0));
  } catch { return {}; }
}

function readDrafts(raw) {
  const drafts = {};
  try {
    const saved = JSON.parse(raw || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      for (const [id, text] of Object.entries(saved)) if (typeof text === 'string' && text) drafts[id] = text;
    }
  } catch { /* 本机存储不可用 */ }
  return drafts;
}

// 整份存储覆盖或淘汰旧草稿也会少一条。没收到这句的发送通知就留着字，等打开后再确认发送。
function reconcileOpening(opening, next) {
  if (next?.startsWith(opening.savedAhead)) { opening.shared = opening.published; return; }
  if (!next && !opening.sent) opening.uncertain = true;
  opening.shared = next ? '' : opening.sent;
  opening.savedAhead = null;
}

// 打开途中，wcw.draft 还属于原线程。另存这一页正在写的长草稿，分线程的副本仍只存开头。
function openingDraft(storage, drafts) {
  const key = 'wcw.openingDraft';
  let full, restored = false;
  try {
    const saved = JSON.parse(storage?.getItem(key) || 'null');
    if (typeof saved?.text === 'string' && saved.text.length > MAX_CHARS && drafts[saved.id] === prefix(saved.text)) {
      drafts[saved.id] = saved.text;
      full = saved;
      restored = true;
    } else if (saved) storage.removeItem(key);
  } catch { /* 仍可用分线程的副本 */ }
  return (all, owner, to) => {
    try {
      if (to && all[to]?.length > MAX_CHARS) {
        restored = false;
        full = { id: to, text: all[to] };
        storage?.setItem(key, JSON.stringify(full));
      } else if (full && (!restored || owner === full.id || all[full.id] !== full.text)) {
        storage?.removeItem(key);
        full = null;
      }
    } catch { /* 空间不足 */ }
  };
}

// 工作台上的那一份（<data>/composer-drafts.json）：换端口、换地址也能接着写。本机两个键照旧，这是多的一份。
function sameDraftFolder(storage, root) {
  try { return !root || !storage || storage.getItem('wcw.draftRoot') === root; }
  catch { return true; }
}
function rememberDraftTimes(storage, stamps) {
  const kept = Object.fromEntries(Object.entries(stamps).sort((a, b) => a[1] - b[1]).slice(-81));
  try { storage?.setItem('wcw.draftTimes', JSON.stringify(kept)); } catch { /* 本机存储已满 */ }
  return kept;
}
// 读回服务上的那一份：本机动笔更晚的留着，服务上多出来的补进来；返回合好的字与要送回去的几条。
async function pullDraftCopy(api, { storage, tabStorage, drafts, boot, pendingNew, readDrafts, openingDraft, prefix }) {
  try {
    const { root, entries } = await api('/api/composer-drafts', { method: 'POST', body: '{}', signal: AbortSignal.timeout(3000) });
    if (!root || !entries) return null;
    const oldRoot = storage?.getItem('wcw.draftRoot'), reset = Boolean(oldRoot && oldRoot !== root);
    if (reset) { drafts = {}; boot = ''; openingDraft(tabStorage, drafts); saveNewDraft(tabStorage, '', ''); }
    else { drafts = readDrafts(storage?.getItem(KEY)); boot = storage?.getItem('wcw.draft') || ''; }
    // 读副本的这段时间，另一扇窗可能又存了字。文字和时间都从本机重读。
    const stamps = oldRoot === root ? draftTimes(storage) : {}, local = { ...drafts, '@box': boot }, missing = {};
    let clock = 0;
    for (const [id, text] of Object.entries(local)) if (text && !Object.hasOwn(entries, id)) missing[id] = text;
    for (const [id, row] of Object.entries(entries)) {
      clock = Math.max(clock, row.at, Number(stamps[id]) || 0);
      if (stamps[id] >= row.at && (local[id] || '') !== row.text) {
        if (prefix(local[id] || '') !== row.text) missing[id] = local[id] || '';
        continue;
      }
      stamps[id] = row.at;
      if (id === '@box') boot = row.text;
      else if (row.text) drafts[id] = row.text;
      else delete drafts[id];
    }
    storage?.setItem('wcw.draftRoot', root);
    if (boot) storage?.setItem('wcw.draft', boot); else storage?.removeItem('wcw.draft');
    if (Object.keys(drafts).length) storage?.setItem(KEY, JSON.stringify(drafts)); else storage?.removeItem(KEY);
    rememberDraftTimes(storage, stamps);
    return { root, clock, drafts, boot, pendingNew: reset ? '' : pendingNew, saveOpening: openingDraft(tabStorage, drafts), missing };
  } catch { /* 服务暂时不可用：保留本机草稿 */ return null; }
}
// 送到服务上的那一份：只发动过的几条，带上本机的时间。
function createDraftMirror(api, storage, prefix, root, from = 0) {
  let clock = from;
  return words => {
    let stamps = draftTimes(storage);
    clock = Math.max(Date.now(), clock + 1, ...Object.values(stamps).map(at => at + 1));
    const changes = Object.fromEntries(Object.entries(words).map(([id, text]) => [id, { at: clock, text: prefix(text) }]));
    for (const id of Object.keys(words)) stamps[id] = clock;
    rememberDraftTimes(storage, stamps);
    const body = JSON.stringify({ root, changes });
    return api('/api/composer-drafts', { method: 'POST', body, keepalive: body.length < 20000 }).catch(() => {});
  };
}
// 分线程的副本有上限：超出就只存开头，并说一次。
function onDiskDraft(id, text, long, tooLong) {
  if (text.length <= MAX_CHARS) { long.delete(id); return text; }
  if (!long.has(id)) { long.add(id); tooLong(); }
  return prefix(text);
}
function saveNewDraft(tabStorage, pendingNew, text) {
  const value = pendingNew && text ? pendingNew + '\n' + text : pendingNew || text;
  try { if (value) tabStorage?.setItem(NEW_DRAFT, value); else tabStorage?.removeItem(NEW_DRAFT); } catch { /* 同上 */ }
}
// 点了 creating.to、它还没打开时接着打的字：框里多出来的那一段。人改的是前面那些字，就还是原来那条的。
function wordsAhead(creating, input) {
  const box = String(input.value || ''), first = creating?.to ? (creating.replaced ? '' : creating.first) : null;
  return first !== null && box.startsWith(first) ? box.slice(first.length).trimStart() : '';
}
// 打开第一条线程时框里已经有字：开机恢复的（boot），也许人又改过、接着写过。
function joinedDraft(drafts, boot, id, box, keepers) {
  const own = String(drafts[id] || '');
  if (boot.length > MAX_CHARS && own === prefix(boot)) return box;
  if (boot && own.endsWith(boot)) return own.slice(0, -boot.length) + box;
  if (boot && box.startsWith(boot) && keepers(boot).some(other => other !== id)) { const typed = box.slice(boot.length).replace(/^\n/, ''); return own + (own && typed ? '\n' : '') + typed; }
  return !own || box.includes(own) ? box : own + '\n' + box;
}
// 输入法正在组字时不动框里的字：那会把拼到一半的音节留下来。组字的框可能没等到收尾就不在了，等的时候也自己再看一眼。
function createSettled(documentRef, later) {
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
  return work => (...args) => { if (!busy()) work(...args); else { waiting.push(() => work(...args)); if (!looking) looking = setTimeout(flush, 300); } };
}

// 听写用（composer-voice.js）：话说给哪条线程，在开口那一刻就定了，字到的时候人可能已经去了别处。不分线程的框（管家）没有这一份。
const byBox = new WeakMap();
export const draftsOf = box => byBox.get(box) || null;

export function createComposerDrafts({
  input,
  currentId = () => '',
  storage = globalThis.localStorage,
  tabStorage = globalThis.sessionStorage,
  documentRef = globalThis.document,
  later = run => setTimeout(run, 0),
  cameBack = () => {},      // (id, files)：一句没有人收下的话回到了草稿里，它的附件归调用方放回去
  lookAgain = () => {},     // (id)：过一会儿再读一次这条线程
  tooLong = () => {},       // 这份草稿盘上只存得下前一段：每份说一次
  pause = 300, longest = 1000,   // pause 为 0：每个键都写
  boxHeld = false,          // 页面还没接手（page-start.js takeBox 之前）：wcw.draft 里还是上次的草稿，它要和刚打的字接在一起，先不写它
} = {}) {
  let drafts = {};
  const flight = createWordsInFlight({ storage, tabStorage });
  let flownAt = 0, left = '';
  const watchers = new Set();
  try { drafts = readDrafts(storage?.getItem(KEY)); } catch { /* 本机存储不可用：只在这一页里记着 */ }
  let saveOpening = openingDraft(tabStorage, drafts);
  let owner = '', echo = false;
  let boot = ''; try { boot = storage?.getItem('wcw.draft') || ''; } catch { /* 同上 */ }   // 上次关掉时框里的字，整扇窗只有这一份
  // 按下「新建」那一刻：在哪条线程、手上是什么（first）、之后又打过字没有（typed）。typed 之后框里的字归新线程，旧线程的话是 text。
  let creating = null;
  // 新建还没完成就刷新了：原线程照常恢复，另存的字等本页新建成功再放回。
  let pendingNew = '';
  try { pendingNew = tabStorage?.getItem(NEW_DRAFT) || ''; } catch { /* 仅在本页保留 */ }
  const withPending = text => pendingNew && text ? pendingNew + '\n' + text : pendingNew || text;
  const saveNew = text => saveNewDraft(tabStorage, pendingNew, text);
  const forNew = id => Boolean(creating?.typed && creating.owner === id);
  const making = () => owner && forNew(owner) && !creating.to;
  const ownerText = ahead => making() || ahead || creating?.replaced ? creating.text : String(input.value || '');
  // 在飞的那句：它是否还原样摆在草稿开头。被改短、换成别的字之后，到了也不从新写的字里裁。
  const flying = new Map();
  function touch(id, text) { const sent = flying.get(id); if (sent && !String(text || '').trimStart().startsWith(sent)) flying.set(id, ''); }
  // 每条线程这一份是什么时候动笔的：线程问了话，动笔在它之前的那句不是写给它的（thread-say.js begun）。上次留下的算很久以前。
  const started = new Map(Object.keys(drafts).map(id => [id, 0]));
  // 从线程里还回来的那句（handBack）：还回来之后草稿是什么样（now）、之前是什么样（was）、带来哪几个附件（files）。草稿一变就不作数。
  const handed = new Map();
  // 另一个标签页存了草稿：整份是一起写的，先换成它那一份，这边再写就不会把它的抹掉。同一条线程两边都开着、这边又没动过的，跟着换 ——
  // 只在人不在这一页的时候换，也不再存一遍：晚到的回声会把那一页正打着的字盖掉。
  try {
    globalThis.addEventListener?.('storage', event => {
      if ((event.key !== KEY && event.key !== SENT) || !sameDraftFolder(storage, draftRoot)) return;
      const to = creating?.to;
      if (event.key === SENT && to && creating.savedAhead && event.newValue) {
        creating.sent = event.newValue === JSON.stringify([to, creating.savedAhead.trim()]) ? creating.published : '';
      }
      if (event.key !== KEY) return;
      const before = drafts; drafts = readDrafts(event.newValue);
      const echoAhead = to && creating.savedAhead && drafts[to] === creating.savedAhead;
      for (const id of echoAhead ? [...unsaved, to] : unsaved) if (before[id]) drafts[id] = before[id]; else delete drafts[id];
      if (to && creating.savedAhead && !echoAhead) reconcileOpening(creating, drafts[to]);
      if (to) creating.sent = '';
      for (const [id, text] of Object.entries(before)) if (text.length > MAX_CHARS && drafts[id] === prefix(text)) drafts[id] = text;
      const now = String(drafts[owner] || '');
      if (documentRef?.hasFocus?.() && (input.value || Date.now() - flownAt < 2000)) return;   // 框空着、也不是刚发出去：没人收下的那句由另一扇窗放回来，这边要看得见
      if (owner && !creating && now !== String(before[owner] || '') && input.value === String(before[owner] || '')) { echo = true; try { put(now); } finally { echo = false; } }
      for (const id of new Set([...Object.keys(before), ...Object.keys(drafts)])) if (before[id] !== drafts[id]) for (const tell of watchers) tell(id);
    });
  } catch { /* 没有窗口的宿主 */ }

  // 还没写到盘上的：哪几条线程，框里的字（wcw.draft）算不算。
  const unsaved = new Set();
  let boxUnsaved = false, saving = null, since = 0, held = boxHeld;
  let mirror, draftRoot;
  async function restore(api) {
    const copy = await pullDraftCopy(api, { storage, tabStorage, drafts, boot, pendingNew, readDrafts, openingDraft, prefix });
    if (!copy) return;
    ({ drafts, boot, pendingNew, saveOpening } = copy);
    draftRoot = copy.root;
    started.clear();
    for (const id of Object.keys(drafts)) started.set(id, 0);
    mirror = createDraftMirror(api, storage, prefix, draftRoot, copy.clock);
    if (Object.keys(copy.missing).length) void mirror(copy.missing);
  }
  const long = new Set();
  function save() {
    clearTimeout(saving); saving = null;
    if (!sameDraftFolder(storage, draftRoot)) return;
    const ahead = wordsAhead(creating, input);
    const all = ahead ? { ...drafts, [creating.to]: joinTo(creating.to, ahead, creating.shared) } : drafts;
    const boxChanged = boxUnsaved && !held;
    const box = left && input.value === left ? '' : ownerText(ahead);
    if (mirror && (boxChanged || unsaved.size)) {
      const words = Object.fromEntries([...unsaved].map(id => [id, all[id] || '']));
      if (unsaved.size && (ahead || creating?.savedAhead)) words[creating.to] = all[creating.to] || '';
      if (boxChanged) words['@box'] = box;
      void mirror(words);
    }
    if (boxChanged) {
      boxUnsaved = false;
      if (making()) saveNew(input.value);
      try { if (box) storage?.setItem('wcw.draft', box); else storage?.removeItem('wcw.draft'); }
      catch { if (box.length > MAX_CHARS) try { storage?.setItem('wcw.draft', onDiskDraft(owner, box, long, tooLong)); } catch { /* 同下 */ } }
    }
    if (!unsaved.size) return;
    unsaved.clear();
    try {
      if (Object.keys(all).length) storage?.setItem(KEY, JSON.stringify(all, (id, text) => (typeof text === 'string' ? onDiskDraft(id, text, long, tooLong) : text))); else storage?.removeItem(KEY);
      saveOpening(all, owner, ahead && creating.to);
      if (creating?.to) {
        creating.savedAhead = ahead ? prefix(all[creating.to]) : null;
        // 超过分线程上限的尾巴没发给别的窗口，不能跟着清掉。
        const missing = ahead ? all[creating.to].length - creating.savedAhead.length : 0;
        creating.published = ahead.slice(0, Math.max(0, ahead.length - missing));
      }
    } catch { /* 本机存不下就只在这一页里记着 */ }
  }
  function saveSoon() {
    if (!pause) { save(); return; }
    if (saving) clearTimeout(saving); else since = Date.now();
    saving = setTimeout(save, Math.max(0, Math.min(pause, since + longest - Date.now())));
  }
  function keep(id, text, typing = false) {
    if (!id) return;
    delete drafts[id];                       // 重新放到最后：超出上限时先丢最久没动过的
    const value = String(text || '');
    if (handed.get(id)?.now !== value) handed.delete(id);
    if (value.trim()) drafts[id] = value;
    if (!value.trim()) { started.delete(id); long.delete(id); } else if (!started.has(id)) started.set(id, Date.now());
    const ids = Object.keys(drafts);
    for (const old of ids.slice(0, Math.max(0, ids.length - MAX_THREADS))) { delete drafts[old]; unsaved.add(old); }
    unsaved.add(id);
    if (typing) saveSoon(); else save();
    for (const tell of watchers) tell(id);
  }

  // 框里的字由程序换掉：input 事件把高度、发送钮、开机恢复的那一份一起对上，也把草稿记下。
  let placing = false;
  function put(text, typing = false) {
    input.value = text;
    if (creating) Object.assign(creating, { text, first: text, typed: false, replaced: false, begun: undefined });
    placing = true;
    try { input.dispatchEvent(new Event('input', { bubbles: true })); } finally { placing = false; }
    if (!typing) save();
  }
  // 新线程没有建成，或者人先去了别处：框里的字归旧线程。这期间旧线程自己的话变过（没递出去的回来了、右栏里接着写了），排在它前面。
  function rejoin() {
    const was = creating, box = String(input.value || '');
    creating = null;
    if (was?.owner && !was.to) saveNew('');
    if (!was?.typed || !was.replaced && was.text === was.first) return box;
    const added = !was.replaced && was.first && box.startsWith(was.first) ? box.slice(was.first.length) : box;
    return was.text + (was.text.trim() && added.trim() && added === box ? '\n' : '') + added;
  }

  function checkAhead() {
    const opening = creating;
    return () => !opening?.uncertain;
  }
  function joinTo(id, words, shared) {
    const own = String(drafts[id] || '');
    if (shared && words.startsWith(shared)) return own + words.slice(shared.length);
    return own + (own ? '\n' : '') + words;
  }
  function takeAhead(was, words) {
    const id = was.to, at = was.begun ?? 0;
    started.set(id, drafts[id] ? Math.min(started.get(id) ?? 0, at) : at);
    return joinTo(id, words, was.shared);
  }
  // 还没等到它，又去点了别的：那几个字先记到它名下，框里换回原来那条的话。
  function leaveAhead() {
    if (!creating?.to) return;
    const was = creating, words = wordsAhead(creating, input);
    creating = null;
    if (words) keep(was.to, takeAhead(was, words));
    if (words || was.replaced) put(was.text);
  }
  function show(event) {
    const id = String(currentId() || '');
    if (id === owner) return;
    const ahead = creating?.to === id ? wordsAhead(creating, input) : '';
    if (ahead) { const was = creating; creating = null; keep(owner, was.text); owner = id; put(takeAhead(was, ahead)); return; }
    const from = owner, box = String(input.value || '');
    const made = event?.detail?.created && creating?.owner === from ? creating : null;
    const held = made ? box : rejoin();
    owner = id;
    creating = null;
    const stale = left && held === left; left = '';
    if (!from && held && !stale) { const text = joinedDraft(drafts, boot, id, held, keepers); boot = ''; if (text === held) keep(id, held); else put(text); return; }   // 开线程之前写的（或开机恢复的）：跟着进来
    if (made && from) {
      const typed = made.typed || box !== made.first;   // 插入的引用、模板没有 input 事件
      if (pendingNew || typed) {
        const next = withPending(typed ? box : '');
        keep(from, made.text);
        if (next === box) { boxUnsaved = true; keep(id, box); } else put(next);
        pendingNew = ''; saveNew(''); return;
      }
    }
    if (held) keep(from, held);
    const next = id ? String(drafts[id] || '') : '';
    if (next !== box) put(next);
  }

  input.addEventListener('beforeinput', () => {
    if (placing || !creating?.first || creating.replaced || !input.value) return;
    // 按词删除也可能清空输入框。撤销时认的是删除前的字，可能已经改过。
    creating.beforeReplace = input.value;
    if (input.selectionStart === 0 && input.selectionEnd === input.value.length) creating.replaced = true;
  });
  input.addEventListener('input', event => {
    boxUnsaved = true;
    if (!placing && creating?.first && !input.value) creating.replaced = true;
    if (creating?.replaced && event.inputType === 'historyUndo' && (input.value === creating.beforeReplace || input.value.startsWith(creating.first))) creating.replaced = false;
    if (!echo) {
      const ahead = wordsAhead(creating, input);
      if (creating) {
        creating.typed = !placing;
        creating.begun = ahead ? creating.begun ?? Date.now() : undefined;
      } else touch(owner, input.value);
      keep(owner, ownerText(ahead), true);
    }
    if (!placing) saveSoon();
  });
  input.addEventListener('blur', save);
  documentRef.addEventListener('visibilitychange', save);   // 切走、最小化、关窗；下面那两件是关窗时没有这一件的宿主
  try { for (const name of ['pagehide', 'beforeunload']) globalThis.addEventListener?.(name, save); } catch { /* 没有窗口的宿主 */ }
  // 发送之后输入框是被直接清空的，没有 input 事件；在飞时继续写的那几个字仍然算草稿。
  input.addEventListener('ruyi:composer-sent', () => {
    const id = owner;
    boxUnsaved = true;
    if (making()) saveNew('');
    if (creating) Object.assign(creating, { text: '', first: '', typed: false, replaced: false });
    later(() => { keep(id, id === owner ? input.value : ''); save(); });
  });
  const mark = () => { const text = String(input.value || ''); creating = { owner, text, first: text, typed: false }; };
  // 一条线程被删了：它的草稿、还没有定论的话跟着走。它若正在眼前，框里此刻的字（left）是写给它的，不带进下一条；人在这之后又接着写，才归接下来打开的那一条。
  documentRef.addEventListener('ruyi:thread-gone', event => { const id = event.detail?.id; if (id && id === owner) { owner = ''; left = String(input.value || ''); boxUnsaved = true; } flight.drop(id); keep(id, ''); });
  documentRef.addEventListener('ruyi:thread-opening', event => {
    leaveAhead();
    const to = String(event.detail?.id || '');
    if (owner && to && to !== owner && !creating) { mark(); creating.to = to; }   // 正在新建的，仍照「新建」的规矩
    save();
  });
  documentRef.addEventListener('ruyi:thread-creating', () => { leaveAhead(); if (!forNew(owner)) mark(); save(); });   // 没等建好又按了一次：框里仍是写给新线程的字
  // 手上的话正在交给旧线程（插话在飞、随「盯着」交给管家）：它不是写给新线程的，从此刻重新算起。
  documentRef.addEventListener('ruyi:composer-taken', () => {
    if (creating) { if (!creating.to) saveNew(''); mark(); keep(owner, input.value); }
    save();
  });
  // 刚打开的线程先换上它的草稿，再把没到的那几句放到前面：反过来，开机恢复的字会把它们盖掉。
  let afterShow = [];
  documentRef.addEventListener('ruyi:thread-shown', event => { show(event); const work = afterShow; afterShow = []; for (const run of work) run(); });
  const settled = createSettled(documentRef, later);
  documentRef.addEventListener('ruyi:thread-not-created', settled(() => { if (!creating) return; boxUnsaved = true; const text = rejoin(); if (text === input.value) keep(owner, text); else put(text); }));

  // 此刻正摆在这个输入框里的那条，以框里的字为准：模板、引用直接写进框里，没有 input 事件。
  const draftOf = id => String((id && forNew(id) ? creating.text : id && id === owner ? input.value : drafts[String(id || '')]) || '');
  // 别处（管家右栏）写了这条线程的草稿；它此刻正摆在这个输入框里，就跟着换。先换框里的：看着这份草稿的人（onChange）来问时，读到的就是新的。
  // typing：右栏那个框里正在打字，盘上那一份和这边一样晚一点写。
  function write(id, text, typing = false) {
    if (!id) return;
    touch(id, text);
    if (forNew(id)) { creating.text = String(text || ''); keep(id, text, typing); return; }   // 框里已经是写给新线程的字了
    if (id !== owner || input.value === text) keep(id, text, typing); else put(text, typing);
  }
  // 发给一条线程的话，都按线程记，不看屏幕上此刻是谁：
  //   sending  在路上，字还摆在框里（插话、右栏）。
  //   fly      在路上，字已经从框里拿走（工作台起一回合）。landed = 线程里有了；loose = 这一页不等了，也不知道到了没有；
  //            seen = 读到了线程，由它说了算，回的是回到框里的那几句（words-in-flight.js）。
  //   gone     到了：从那条线程的草稿里拿掉；它后面接着写的字留着。
  //   back     没有递给任何人：放回那条线程的草稿，排在后来写的字前面。
  function sending(id, text) { flying.set(String(id || ''), String(text || '').trim()); }
  const gone = settled((id, text) => {
    const sent = String(text || '').trim(), rest = draftOf(id).trimStart(), whole = !flying.has(id) || flying.get(id) === sent;
    flying.delete(id);
    if (!id || !sent || !whole) return;
    // 先通知正在打开这条线程的窗口，通知不留在本机。
    try { storage?.setItem(SENT, JSON.stringify([id, sent])); storage?.removeItem(SENT); } catch { /* 留给另一页确认 */ }
    if (rest.startsWith(sent)) write(id, rest.slice(sent.length).trimStart());
  });
  const inFront = settled((id, text) => {
    const words = String(text || '').trim(), now = draftOf(id);
    flying.delete(id);
    if (id && words) { write(id, words + (now.trim() ? '\n' + now : '')); started.set(id, 0); }   // 它是从前写的，不是此刻动笔
  });
  // 「回溯到此处」「编辑重发」把发过的一句连附件还给它的线程，人在不在那条线程都一样。上次还回来的原样没动过，就换成这一句：一步步往回退，
  // 不攒成一摞；自己写的那些留着。草稿开头已经是它（还回来之后又接着改的），不再放一遍。place(gone)：附件归调用方放，gone 是上次带来、该先拿走的。
  const handBack = settled((id, text, files, place) => {
    const last = handed.get(id), same = last?.now === draftOf(id);
    if (same) write(id, last.was);
    const was = draftOf(id);
    if (!was.trimStart().startsWith(String(text || '').trim())) inFront(id, text);
    handed.set(id, { was, now: draftOf(id), files });
    place(same ? last.files : []);
  });
  // key = 它从 fly 得来的编号。已经由别的一次读取放回去、或者已经到了的，不再来一遍。
  function back(id, text, key) { if (key && !flight.landed(id, key)) return false; inFront(id, text); return true; }
  function fly(id, text, seq, files = []) {
    const words = String(text || '').trim();
    if (!id || !words && !files.length) return '';
    const key = flight.leave(id, words, seq, files); gone(id, words); flownAt = Date.now();
    keep(id, draftOf(id));   // 盘上那一份当场也不留它：这时刷新，它只从 words-in-flight.js 回来，不会成了两遍
    return key;
  }
  const landed = (id, key) => flight.landed(id, key);
  // 还没有定论的，隔一会儿自己再读一次线程：不靠别处正好来读。
  const looks = new Map();
  function lookLater(id, ms) {
    if (looks.has(id)) return;
    const timer = setTimeout(async () => { looks.delete(id); if (!flight.open(id)) return; await lookAgain(id); if (flight.open(id)) lookLater(id, 30000); }, ms);
    timer?.unref?.(); looks.set(id, timer);
  }
  function loose(id, key) { const known = Boolean(key) && flight.loose(id, key); if (known) lookLater(id, 10000); return known; }
  function queued(id, queueId, files) {
    if (queueId && files.length) { flight.leave(id, '', 0, files, queueId); lookLater(id, 10000); }
  }
  function seen(id, answer) {
    if (id === String(currentId() || '') && id !== owner) { afterShow.push(() => seen(id, answer)); return []; }
    const { back: rows, again } = flight.seen(id, answer);
    for (const row of rows.slice().reverse()) if (!row.partial) inFront(id, row.text);
    if (rows.length) cameBack(id, rows.flatMap(row => row.files), rows.every(row => row.partial));
    if (again) lookLater(id, again + 200);
    return rows.filter(row => !row.partial).map(row => row.text);
  }

  // 这一份是什么时候动笔的；没有草稿就是此刻。
  const begun = id => (started.has(id) ? started.get(id) : draftOf(id).trim() ? 0 : Date.now());

  // 此刻起说的话归谁（'' = 归接下来打开的那一条）；框里此刻是不是这条线程自己的草稿。
  const speaksFor = () => (creating ? '' : owner), holds = id => id === owner && !forNew(id);
  // 哪几条线程存着的草稿以这段字收尾。
  const keepers = text => Object.entries(drafts).filter(([, kept]) => kept.endsWith(text) || text.length > MAX_CHARS && kept === prefix(text)).map(([id]) => id);
  const takeBox = () => { held = false; save(); };
  const own = Object.freeze({ keepers, takeBox, restore, show, write, save, wordsAhead: () => wordsAhead(creating, input), checkAhead, sending, fly, landed, loose, queued, seen, gone, back, handBack, draftOf, begun, speaksFor, holds, forNew: () => forNew(owner), onChange: tell => { watchers.add(tell); } });
  byBox.set(input, own);
  return own;
}
