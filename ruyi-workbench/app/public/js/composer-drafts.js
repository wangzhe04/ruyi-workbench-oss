'use strict';

// Each thread owns its words and decision. The tray owns live uploads and previews.
// Disk copies omit the tray. In-flight records keep the uploaded files as well.
import { createWordsInFlight, sameFiles } from './words-in-flight.js';
import { sharedWork, workFor } from './work-reference.js';
import { workLine } from './look-work-line.js';
import { NEW_TASK } from './new-task.js';

const record = (text = '', work, attachments = []) => ({ text, attachments, work });
const unpack = row => typeof row === 'string' ? record(row) : record(row?.text, row?.work);
function saveDrafts(storage, all, shorten = (_, text) => text) {
  const rows = Object.entries(all).filter(([, row]) => row.text).map(([id, row]) => {
    const text = shorten(id, row.text);
    return [id, row.work === undefined ? text : { text, work: row.work }];
  });
  if (rows.length) storage?.setItem(KEY, JSON.stringify(Object.fromEntries(rows))); else storage?.removeItem(KEY);
}
const same = (a, b) => a?.text === b?.text && (a?.work?.ref ?? a?.work) === (b?.work?.ref ?? b?.work);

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
      for (const [id, value] of Object.entries(saved)) {
        const row = unpack(value);
        if (typeof row.text === 'string' && row.text) drafts[id] = row;
      }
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
    if (typeof saved?.text === 'string' && saved.text.length > MAX_CHARS && drafts[saved.id]?.text === prefix(saved.text)) {
      drafts[saved.id].text = saved.text;
      full = saved;
      restored = true;
    } else if (saved) storage.removeItem(key);
  } catch { /* 仍可用分线程的副本 */ }
  return (all, owner, to) => {
    try {
      if (to && all[to]?.text.length > MAX_CHARS) {
        restored = false;
        full = { id: to, text: all[to].text };
        storage?.setItem(key, JSON.stringify(full));
      } else if (full && (!restored || owner === full.id || all[full.id]?.text !== full.text)) {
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
    const stamps = oldRoot === root ? draftTimes(storage) : {}, local = { ...drafts, '@box': record(boot) }, missing = {};
    let clock = 0;
    for (const [id, row] of Object.entries(local)) if (row.text && !Object.hasOwn(entries, id)) missing[id] = row;
    for (const [id, row] of Object.entries(entries)) {
      clock = Math.max(clock, row.at, Number(stamps[id]) || 0);
      if (stamps[id] >= row.at) {
        const here = local[id] || record();
        if (!same(record(prefix(here.text), here.work), row)) missing[id] = here;
        continue;
      }
      stamps[id] = row.at;
      if (id === '@box') boot = row.text;
      else if (row.text) drafts[id] = unpack(row);
      else delete drafts[id];
    }
    storage?.setItem('wcw.draftRoot', root);
    if (boot) storage?.setItem('wcw.draft', boot); else storage?.removeItem('wcw.draft');
    saveDrafts(storage, drafts);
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
    const changes = Object.fromEntries(Object.entries(words).map(([id, { text, work }]) => [id, { at: clock, text: prefix(text), work }]));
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
  const own = drafts[id]?.text || '';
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
const composer = Symbol('composer');
export const draftsOf = box => box?.[composer] || null;

// A returned draft may arrive after its shelf closes. Prefer evicting unpinned catalogues.
function rememberCatalogue(entries, id, byRef, drafts) {
  entries.delete(id);
  entries.set(id, byRef);
  if (entries.size > MAX_THREADS) {
    const oldest = [...entries.keys()].find(key => key !== id && !drafts[key]?.work);
    if (oldest !== undefined) entries.delete(oldest);
  }
}

export function createComposerDrafts({
  input,
  currentId = () => '',
  storage = globalThis.localStorage,
  tabStorage = globalThis.sessionStorage,
  documentRef = globalThis.document,
  later = run => setTimeout(run, 0),
  filesOf = () => [], filesWaiting = id => filesOf(id).length, filesBack = () => {}, filesGone = () => {},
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
  const flying = new Map(), refusals = createRefusals();
  function touch(id, text) {
    const sent = flying.get(id);
    if (sent && !text.trimStart().startsWith(sent.draft.text.trim())) sent.edited = true;
  }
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
      const echoAhead = to && creating.savedAhead && drafts[to]?.text === creating.savedAhead;
      for (const id of echoAhead ? [...unsaved, to] : unsaved) if (before[id]) drafts[id] = before[id]; else delete drafts[id];
      if (to && creating.savedAhead && !echoAhead) reconcileOpening(creating, drafts[to]?.text);
      if (to) creating.sent = '';
      for (const [id, { text }] of Object.entries(before)) if (text.length > MAX_CHARS && drafts[id]?.text === prefix(text)) drafts[id].text = text;
      const now = drafts[owner]?.text || '';
      const focused = documentRef?.hasFocus?.() && (input.value || Date.now() - flownAt < 2000);
      if (focused && owner && input.value) drafts[owner] = before[owner] || record(input.value);
      for (const id of flying.keys()) if (!same(before[id], drafts[id])) flying.delete(id);
      if (focused) return;
      if (owner && !creating && !same(drafts[owner], before[owner]) && input.value === (before[owner]?.text || '')) { echo = true; try { put(now); } finally { echo = false; } }
      for (const id of new Set([...Object.keys(before), ...Object.keys(drafts)])) if (!same(before[id], drafts[id])) for (const tell of watchers) tell(id);
    });
  } catch { /* 没有窗口的宿主 */ }

  // 还没写到盘上的：哪几条线程，框里的字（wcw.draft）算不算。
  const unsaved = new Set();
  let boxUnsaved = false, aheadUnsaved = false, saving = null, since = 0, held = boxHeld;   // aheadUnsaved：手上没有线程时，替刚点的那条记着的字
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
    const all = ahead ? { ...drafts, [creating.to]: record(joinTo(creating.to, ahead, creating.shared), drafts[creating.to]?.work) } : drafts;
    const boxChanged = boxUnsaved && !held;
    const mine = ownerText(ahead), box = left && mine === left ? '' : mine;
    const writes = unsaved.size || aheadUnsaved; aheadUnsaved = false; if (mirror && (boxChanged || writes)) {
      const words = Object.fromEntries([...unsaved].map(id => [id, all[id] || record()]));
      if (writes && (ahead || creating?.savedAhead)) words[creating.to] = all[creating.to] || record();
      if (boxChanged) words['@box'] = record(box);
      void mirror(words);
    }
    if (boxChanged) {
      boxUnsaved = false;
      if (making()) saveNew(input.value);
      try { if (box) storage?.setItem('wcw.draft', box); else storage?.removeItem('wcw.draft'); }
      catch { if (box.length > MAX_CHARS) try { storage?.setItem('wcw.draft', onDiskDraft(owner, box, long, tooLong)); } catch { /* 同下 */ } }
    }
    if (!writes) return;
    unsaved.clear();
    try {
      saveDrafts(storage, all, (id, text) => onDiskDraft(id, text, long, tooLong));
      saveOpening(all, owner, ahead && creating.to);
      if (creating?.to) {
        creating.savedAhead = ahead ? prefix(all[creating.to].text) : null;
        // 超过分线程上限的尾巴没发给别的窗口，不能跟着清掉。
        const missing = ahead ? all[creating.to].text.length - creating.savedAhead.length : 0;
        creating.published = ahead.slice(0, Math.max(0, ahead.length - missing));
      }
    } catch { /* 本机存不下就只在这一页里记着 */ }
  }
  function saveSoon() {
    if (!pause) { save(); return; }
    if (saving) clearTimeout(saving); else since = Date.now();
    saving = setTimeout(save, Math.max(0, Math.min(pause, since + longest - Date.now())));
  }
  function keep(id, text, typing = false, { work } = drafts[id] || {}) {
    if (!id) return;
    delete drafts[id];                       // 重新放到最后：超出上限时先丢最久没动过的
    const value = String(text || '');
    const row = record(value.trim() ? value : '', work);
    if (!same(handed.get(id)?.now, row)) handed.delete(id);
    if (row.text || work !== undefined) drafts[id] = row;
    if (!row.text) { started.delete(id); long.delete(id); } else if (!started.has(id)) started.set(id, Date.now());
    const ids = Object.keys(drafts).filter(key => drafts[key].text);
    for (const old of ids.slice(0, Math.max(0, ids.length - MAX_THREADS))) { delete drafts[old]; unsaved.add(old); }
    unsaved.add(id);
    if (typing) saveSoon(); else save();
    for (const tell of watchers) tell(id);
  }

  // 框里的字由程序换掉：input 事件把高度、发送钮、开机恢复的那一份一起对上，也把草稿记下。
  let placing = false;
  function put(text, typing = false, row = drafts[owner]) {
    if (row) drafts[owner] = row;
    input.value = text;
    if (creating) Object.assign(creating, { text, first: text, typed: false, replaced: false, begun: undefined });
    placing = true;
    try { input.dispatchEvent(Object.assign(new Event('input', { bubbles: true }), { placed: true })); } finally { placing = false; }   // placed：不是人在写（thread-beside.js）
    if (!typing) save();
  }
  // 新线程没有建成，或者人先去了别处：框里的字归旧线程。这期间旧线程自己的话变过（没递出去的回来了、右栏里接着写了），排在它前面。
  function rejoin() {
    const was = creating, box = String(input.value || '');
    creating = null;
    if (was?.owner && !was.to) saveNew('');
    if (!was?.typed || !was.owner && was.to || !was.replaced && was.text === was.first) return box;
    const added = !was.replaced && was.first && box.startsWith(was.first) ? box.slice(was.first.length) : box;
    return was.text + (was.text.trim() && added.trim() && added === box ? '\n' : '') + added;
  }

  function checkAhead() {
    const opening = creating;
    return () => !opening?.uncertain;
  }
  function joinTo(id, words, shared) {
    const own = drafts[id]?.text || '';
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
    // 手上没有线程时，开线程之前写的也跟着进来（下面那条路），只有给已删那条的（left）不跟。
    const ahead = creating?.to === id && (creating.owner || left && creating.text === left) ? wordsAhead(creating, input) : '';
    if (ahead) { const was = creating; creating = null; left = ''; keep(owner, was.text); owner = id; put(takeAhead(was, ahead)); return; }
    let from = owner; const box = String(input.value || '');
    const made = event?.detail?.created && creating?.owner === from ? creating : null;
    const held = made ? box : rejoin(), task = made && from === NEW_TASK ? drafts[from] || record() : null;   // the new task gets its thread: what was written for it goes along
    if (task) { keep(from, '', false, {}); from = ''; if (task.work !== undefined) drafts[id] = record(drafts[id]?.text, task.work); } owner = id;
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
    const next = drafts[id]?.text || '';
    if (next !== box || !same(drafts[from], drafts[id])) put(next);
  }

  function beforeInput(id, box) {
    if (!box.value || box.selectionStart !== 0 || box.selectionEnd !== box.value.length) return;
    if (drafts[id]?.work) drafts[id].work = undefined;
    flying.delete(id);
  }
  input.addEventListener('beforeinput', () => {
    if (!placing && !creating) beforeInput(owner,input);
    if (placing || !creating?.first || creating.replaced || !input.value) return;
    // 按词删除也可能清空输入框。撤销时认的是删除前的字，可能已经改过。
    creating.beforeReplace = input.value;
    if (input.selectionStart === 0 && input.selectionEnd === input.value.length) creating.replaced = true;
  });
  input.addEventListener('input', event => {
    boxUnsaved = true; if (creating?.to && !owner) aheadUnsaved = true;
    if (!placing && creating?.first && !input.value) creating.replaced = true;
    if (creating?.replaced && event.inputType === 'historyUndo' && (input.value === creating.beforeReplace || input.value.startsWith(creating.first))) creating.replaced = false;
    if (!echo) {
      const ahead = wordsAhead(creating, input);
      if (creating) {
        creating.typed = !placing;
        creating.begun = ahead ? creating.begun ?? Date.now() : undefined;
      } else touch(owner, input.value);
      keep(owner, ownerText(ahead), true, !placing && !creating && !input.value ? {} : drafts[owner]);
    }
    if (!placing) {
      saveSoon();
      if (!creating && !input.value && refusals.has(owner)) retry(owner);
    }
  });
  input.addEventListener('blur', save);
  documentRef.addEventListener('visibilitychange', save);   // 切走、最小化、关窗；下面那两件是关窗时没有这一件的宿主
  try { for (const name of ['pagehide', 'beforeunload']) globalThis.addEventListener?.(name, save); } catch { /* 没有窗口的宿主 */ }
  const mark = () => { const text = String(input.value || ''); creating = { owner, text, first: text, typed: false }; };
  // 一条线程被删了：它的草稿、还没有定论的话跟着走。它若正在眼前，框里此刻的字（left）是写给它的，不带进下一条；人在这之后又接着写，才归接下来打开的那一条。
  documentRef.addEventListener('ruyi:thread-gone', event => { const id = event.detail?.id; if (id && id === owner) { owner = ''; left = String(input.value || ''); boxUnsaved = true; } flight.drop(id); flying.delete(id); refusals.delete(id); catalogues.delete(id); keep(id, '', false, {}); });
  documentRef.addEventListener('ruyi:thread-opening', event => {
    leaveAhead();
    const to = String(event.detail?.id || '');
    if (to && to !== owner && !creating) { mark(); creating.to = to; }   // 正在新建的，仍照「新建」的规矩。手上没有线程（刚开页、刚删了一条）也一样：刚点的是哪条，接着打的就是给哪条的；框里原来的字归第一条打开的
    save();
  });
  documentRef.addEventListener('ruyi:thread-creating', () => { leaveAhead(); if (!forNew(owner)) mark(); save(); });   // 没等建好又按了一次：框里仍是写给新线程的字
  // 手上的话正在交给旧线程（插话在飞、随「盯着」交给管家）：它不是写给新线程的，从此刻重新算起。
  documentRef.addEventListener('ruyi:composer-taken', () => {
    if (creating) { const { to } = creating; if (!to) saveNew(''); mark(); if (to) creating.to = to; keep(owner, input.value); }   // 点了另一条、还没打开：接着打的仍是给它的
    save();
  });
  // 刚打开的线程先换上它的草稿，再把没到的那几句放到前面：反过来，开机恢复的字会把它们盖掉。
  let afterShow = [];
  documentRef.addEventListener('ruyi:thread-shown', event => { show(event); const work = afterShow; afterShow = []; for (const run of work) run(); });
  const settled = createSettled(documentRef, later);
  documentRef.addEventListener('ruyi:thread-not-created', settled(() => { if (!creating) return; boxUnsaved = true; if (creating.savedAhead && !owner) aheadUnsaved = true; const text = rejoin(); if (text === input.value) keep(owner, text); else put(text); }));

  // 此刻正摆在这个输入框里的那条，以框里的字为准：模板、引用直接写进框里，没有 input 事件。
  const draftOf = id => String((id && forNew(id) ? creating.text : id && id === owner ? input.value : drafts[String(id || '')]?.text) || '');
  const snapshot = (id, attachments = filesOf(id).slice()) => record(draftOf(id), drafts[id]?.work, attachments);
  const catalogues = new Map();
  function catalogue(id, byRef) {
    rememberCatalogue(catalogues, id, byRef, drafts);
    const pinned = drafts[id]?.work, text = draftOf(id);
    if (pinned) keep(id,text,true,{ work:resolve(id,text).work || pinned });
  }
  function resolve(id, text, shelf, pinned = drafts[id]?.work) {
    return workFor(text, { ...shelf, pinned, removed:pinned === null, byRef:catalogues.get(id) });
  }
  function capture(id, text, attachments, source = line) {
    const pin = drafts[id ||= owner === NEW_TASK ? owner : id]?.work;
    return record(text.trim(), pin === null ? null : source?.read(id,text) ?? (pin && resolve(id,text).work), attachments);
  }
  function choose(id, work) {
    if (!same(drafts[id], record(draftOf(id), work))) flying.delete(id);
    keep(id, draftOf(id), false, { work });
  }
  function write(id, value, typing = false) {
    if (!id) return;
    const row = typeof value === 'string' ? record(value, value ? drafts[id]?.work : undefined) : value;
    const { text } = row;
    touch(id, text);
    if (forNew(id)) creating.text = text;
    if (holds(id) && (input.value !== text || !same(drafts[id], row))) put(text, typing, row);
    else keep(id, text, typing, row);
  }

  const speaksFor = () => (creating ? '' : owner), holds = id => id === owner && !forNew(id);
  const { retry, ...receipts } = draftReceipts({ input, storage, flying, refusals, handed, started, settled, flight, filesBack, filesGone,
    draftOf, snapshot, write, choose, holds });
  function fly(id, draft, seq) {
    if (!id || !draft.text && !draft.attachments.length) return '';
    const key = flight.leave(id, draft, seq), empty = () => { receipts.gone(id, draft); keep(id, draftOf(id)); };
    flownAt = Date.now();
    // 一条线程都没有时的第一句：线程刚建好，框和托盘要到它摆出来那一拍才归它；两处都换过手再清。
    if (id === String(currentId() || '') && id !== owner) afterShow.push(() => { void Promise.resolve().then(empty); }); else empty();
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
  function queued(id, queueId, { attachments, work }) {
    if (queueId && attachments.length) { flight.leave(id, record('', work, attachments), 0, queueId); lookLater(id, 10000); }
  }
  function seen(id, answer) {
    if (id === String(currentId() || '') && id !== owner) { afterShow.push(() => seen(id, answer)); return []; }
    const { back: rows, again } = flight.seen(id, answer);
    for (const row of rows.slice().reverse()) receipts.back(id, row.partial ? row : record(row.text, row.work, row.files));
    if (rows.length) cameBack(id, rows.flatMap(row => row.files), rows.every(row => row.partial));
    if (again) lookLater(id, again + 200);
    return rows.filter(row => !row.partial).map(row => row.text);
  }

  // 这一份是什么时候动笔的；没有草稿就是此刻。
  const begun = id => (started.has(id) ? started.get(id) : draftOf(id).trim() ? 0 : Date.now());

  // 哪几条线程存着的草稿以这段字收尾。
  const keepers = text => Object.entries(drafts).filter(([, { text: kept }]) => kept.endsWith(text) || text.length > MAX_CHARS && kept === prefix(text)).map(([id]) => id);
  const takeBox = () => { held = false; save(); };
  const line = input.closest?.('.composer') && workLine(input,speaksFor,{ resolve, choose, onChange: tell => watchers.add(tell) });
  const own = Object.freeze({ coming: () => creating?.to || '', keepers, takeBox, restore, show, write, save, goesAlong: () => { left = ''; }, wordsAhead: () => wordsAhead(creating, input), checkAhead, capture, snapshot, choose, resolve, beforeInput, catalogue, line, ...receipts, fly, landed, loose, queued, seen, draftOf, unsent: id => anythingUnsent(id, { storage, draft: draftOf(id), pinned: drafts[id]?.work, files: filesWaiting(id), ahead: creating?.to === id && wordsAhead(creating, input), flight, flying, refusals }), begun, speaksFor, holds, forNew: () => forNew(owner), onChange: tell => { watchers.add(tell); } });
  input[composer] = own;
  return own;
}

// Is there anything for this thread that nobody has received: words, files, a sentence on its way or one that came back. What other windows of this browser keep
// is on the disk, so that is read, too. Whoever deletes several threads at once leaves such a one alone (rail-pick.js).
function anythingUnsent(id, { storage, draft, pinned, files, ahead, flight, flying, refusals }) {
  let kept = {}; try { kept = readDrafts(storage?.getItem(KEY)); } catch { /* 只有这一页的 */ }
  return Boolean(draft.trim() || pinned || kept[id]?.text.trim() || files || ahead || flight.open(id) || flying.has(id) || refusals.has(id));
}

// Reserve one waiting refusal at press time. An equal send already in flight
// cannot consume a later refusal, and a draft from the stack is already out of it.
function createRefusals() {
  const threads = new Map();
  const matches = (a, b) => same(a, b) && sameFiles(a.attachments, b.attachments);
  function add(id, draft) {
    if (!threads.has(id)) threads.set(id, { waiting: [] });
    threads.get(id).waiting.push({ draft });
  }
  function take(id) {
    const group = threads.get(id), at = group?.waiting.findLastIndex(row => !row.retry);
    if (!group || at < 0) return;
    const [{ draft }] = group.waiting.splice(at, 1);
    if (!group.waiting.length) threads.delete(id);
    else group.shown = draft;
    return draft;
  }
  function reserve(id, draft) {
    const group = threads.get(id);
    if (!group) return;
    const shown = group.shown;
    group.shown = undefined;
    if (shown && matches(shown, draft)) return;
    const row = group.waiting.findLast(row => !row.retry && matches(row.draft, draft));
    if (row) row.retry = draft;
  }
  function finish(id, draft, { cancelled, shown } = {}) {
    const group = threads.get(id);
    if (!group) return;
    // A refused retry left in the box still represents the same copy.
    if (shown) group.shown = draft;
    const at = group.waiting.findIndex(row => row.retry === draft);
    if (at < 0) return;
    if (cancelled) group.waiting[at].retry = undefined;
    else group.waiting.splice(at, 1);
    if (!group.waiting.length) threads.delete(id);
  }
  return { add, take, reserve, finish, has:id => threads.has(id), delete:id => threads.delete(id) };
}

// Each receipt consumes its files. Only the current send may cut a prefix from the box.
function draftReceipts({ input, storage, flying, refusals, handed, started, settled, flight, filesBack, filesGone,
  draftOf, snapshot, write, choose, holds }) {
  function sending(id, draft) {
    refusals.reserve(id, draft);
    flying.set(id, { draft });
    return draft;
  }
  const owns = (id, draft) => flying.get(id)?.draft === draft;
  function free(id) {
    const was = snapshot(id);
    return !flying.has(id) && !was.text && !was.attachments.length && was.work === undefined;
  }
  // Keep overlapping refusals separate. Offer the most recent one when the box is free.
  const retry = settled(id => {
    if (!free(id)) return;
    const draft = refusals.take(id);
    if (!draft) return;
    write(id,record(draft.text,draft.work));
    filesBack(id,draft.attachments,{ refused:true });
    started.set(id,0);
  });
  function release(id, draft, refused = false, superseded = false) {
    const current = flying.get(id), mine = owns(id, draft);
    refusals.finish(id, draft, { cancelled: !refused, shown: mine && refused });
    if (!mine) {
      if (!refused || !current && !superseded) return;
      refusals.add(id, draft);
      if (!current) retry(id);
      return;
    }
    flying.delete(id);
    if (!refused) return;
    if (draft.work && !current.edited && draftOf(id).trim() === draft.text) choose(id,draft.work);
    // A different send can still have a receipt coming for these same objects.
    if (draft.attachments.length) {
      filesGone(id,draft.attachments);
      filesBack(id,draft.attachments,{ refused:true });
    }
  }
  const gone = settled((id, draft, remove = filesGone) => {
    refusals.finish(id, draft);
    if (id && draft.attachments) remove(id, draft.attachments);
    if (!id || !owns(id, draft)) return;
    const sent = draft.text.trim(), rest = draftOf(id).trimStart(), current = flying.get(id);
    flying.delete(id);
    if (current.edited || !rest.startsWith(sent)) choose(id,undefined);
    else {
      try { storage?.setItem(SENT, JSON.stringify([id, sent])); storage?.removeItem(SENT); } catch { /* 留给另一页确认 */ }
      write(id, record(rest.slice(sent.length).trimStart()));
    }
    if (refusals.has(id)) retry(id);
  });
  function prepend(id, row, replace = false) {
    const was = snapshot(id), text = row.text.trim(), joined = was.text.trim() && !replace;
    const work = was.text.trim() || was.attachments.length && was.work !== undefined ? sharedWork([row, was]) : row.work;
    flying.delete(id);
    write(id, record(!text || replace ? was.text : text + (joined ? '\n' + was.text : ''), work));
    filesBack(id, row.attachments);
    started.set(id, 0);
  }
  const failedFiles = settled((id, { files, work }) => {
    if (work !== undefined && free(id)) choose(id,work);
    filesBack(id,files);
  });
  const handBack = settled((id, row) => {
    const last = handed.get(id);
    if (last && same(last.now, snapshot(id))) { filesGone(id, last.attachments); write(id, last.was); }
    const was = snapshot(id);
    prepend(id, row, !!row.text.trim() && was.text.trimStart().startsWith(row.text.trim()));
    handed.set(id, { was, now: snapshot(id), attachments: row.attachments });
    if (holds(id)) input.focus?.();
  });
  // Returning an older turn must not displace a pending send from the start of the box.
  const inFront = settled((id, row) => flying.has(id) ? refusals.add(id, row) : prepend(id, row));
  function back(id, draft, key) {
    if (key && !flight.landed(id, key)) return false;
    if (id && draft.partial) failedFiles(id,draft);
    else if (id) inFront(id, typeof draft === 'string' ? record(draft) : draft);
    return true;
  }
  const offer = (id, draft) => !draftOf(id).trim() && back(id, draft);
  return { sending, owns, release, retry, pending:id => flying.has(id), gone, back, offer, handBack };
}
