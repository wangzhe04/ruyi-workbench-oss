'use strict';
// 普通消息直接发给管家。只有用户手选线程或修改交付时才直递。
import { apiErrorWords, stewardEscapeStack, doc, byId, el, isSubmitEnter } from './steward-chips.js';   // 117j UX-F3：候选列表走同一个 Esc 栈；117n-M1：DOM 基础件复用（doc/byId/el 不再本地重复）；33 号文 §4：回车发送的输入法守卫也只有那一条
// 32 号文 §4（M2）：候选列表的开合（Esc／点外／焦点归还／同一时刻只允许一个浮层）交给两壳共用的
// 浮层原语。它住在 js/popover.js，本模块只取那一套【开合】，把 3.0 自己的 .steward-target-picker
// 经 opts.layer 交给它 —— 容器、id、类名、role、[hidden] 与「就地在 .stewardComposer 里」一个字不改。
import { popover, closePopover, popoverAnchor } from './popover.js';
// F5a 收编（33 号文 §4「F5a 漏网图标」）：字形一律走全仓唯一那张 ICONS 表，本文件零 SVG path 字面量。
import { icon } from './icons.js';
import { privacyComposerMenuItem } from './privacy-settings.js';
import { stewardShortTitle } from './util.js';
import { fmtTime } from './util.js'; import { folderName } from './folder-names.js';
import { threadShownTitle } from './thread-facts.js';
import { stewardThreadStateOf } from './steward-drawer.js'; import { isNextLook } from './look.js';
import { autoGrow, fmtBytes, growTyped } from './util.js';   // 133e：输入框随内容长高（与工作台 #promptInput 同一个 autoGrow）；附件 pill 的体积
// 127-⑦（45 号文 §2-quinquies）：输入行里发送键前那枚麦克风。录音计时器、转写与回填全住 composer-voice.js ——
// 本文件「恰好一处 setTimeout、零 setInterval」的纪律（I3/I4）因此一个字不用动。
import { createComposerVoice, composerSent } from './composer-voice.js';
import { privacyFailure, privacyVoiceFailure } from './privacy-failure.js';
import { questions } from './thread-say.js';   // 这一页摆出过哪几道题：没看过的题，打的字不当它的回答
// 151 阶段 1E：管家壳输入框接工作数据维护闸门（与工作台 #promptInput 同一个闸门）。
import { setComposerDisabled, maintenanceBlocked } from './work-data-maintenance-gate.js';
import { pictureWordsNote } from './picture-words.js';

const STEWARD_TARGET_KEYS = Object.freeze({
  new: 'stewardShell.compose.targetNew',
  // 117d：抽屉「＋ 线程」按下后的形态 —— 目标仍是如意（创建经管家、委托书表单归 117e），
  // 但下一句话默认落在【当前事项】下，而不是另起一件。
  missionNew: 'stewardShell.compose.targetMissionNew',
  steward: 'stewardShell.compose.targetSteward',
});

export function stewardTargetKey(kind) {
  return STEWARD_TARGET_KEYS[String(kind || '')] || 'stewardShell.compose.targetSteward';
}

// 等人的排最前，再是在跑的，其余按最近用过。
const pickerRank = state => (state === 'needs_you' ? 0 : state === 'running' || state === 'dispatching' ? 1 : 2);
const usedAt = row => Date.parse(row.updatedAt) || 0;

export const STEWARD_PICKER_TODAY = 8;             // 今天的界面：只给前八条，按送来的次序
// threads: { sessionId, title, displayTitle?, updatedAt, cwd?, state? }。没名字的线程叫 untitled（与左栏同一句）。全部线程都在，不设上限（most）。
export function stewardCandidateRows(threads, { untitled = '', most = Infinity } = {}) {
  const rows = [];
  const seen = new Set();
  const take = row => {
    const sessionId = String((row && row.sessionId) || '');
    if (!sessionId || seen.has(sessionId) || rows.length >= most) return;
    seen.add(sessionId);
    rows.push({ sessionId, title: threadShownTitle(row, untitled || sessionId), updatedAt: String(row.updatedAt || ''), folder: String(row.cwd || ''), rank: pickerRank(row.state) });
  };
  for (const row of (Array.isArray(threads) ? threads : [])) take(row);
  if (most === Infinity) rows.sort((a, b) => a.rank - b.rank || usedAt(b) - usedAt(a));
  // 两个文件夹同一个名字时，连上一级一起说（folder-names.js，与左栏、设置同一个叫法）。
  const folders = [...new Set(rows.map(row => row.folder).filter(Boolean))], called = new Map(folders.map(path => [path, folderName(path, folders)]));
  for (const row of rows) row.folder = called.get(row.folder) || '';
  const counts = new Map();
  for (const row of rows) counts.set(row.title, (counts.get(row.title) || 0) + 1);
  const labelled = rows.map(row => {
    if (counts.get(row.title) < 2) return { ...row, label: row.title };
    // 同名的两条必须看得出区别：本地化时间优先，缺时间退到 sessionId 尾段（可复述、稳定）。
    // 畸形时间串不算时间（否则会把 "Invalid Date" 印进列表）。
    const when = row.updatedAt && Number.isFinite(Date.parse(row.updatedAt)) ? fmtTime(row.updatedAt) : '';
    return { ...row, label: row.title + ' · ' + (when || row.sessionId.slice(-6)) };
  });
  // 时间只到分钟：同一分钟建的两条同名线程会撞成同一个标签 —— 再撞一次就补 sessionId 尾段。
  const labelCounts = new Map();
  for (const row of labelled) labelCounts.set(row.label, (labelCounts.get(row.label) || 0) + 1);
  const tailed = labelled.map(row => labelCounts.get(row.label) > 1 ? { ...row, label: row.label + ' · ' + row.sessionId.slice(-6) } : row);
  // 尾段也可能相撞（自定义/极短的 sessionId）：仍相撞就退回整段 id，保证两行必然不同。
  const tailCounts = new Map();
  for (const row of tailed) tailCounts.set(row.label, (tailCounts.get(row.label) || 0) + 1);
  return tailed.map(row => tailCounts.get(row.label) > 1 ? { ...row, label: row.label + ' · ' + row.sessionId } : row);
}

// 「@」后面到光标为止的那几个字。这些不是在找谁，回 null：「@」后面先空了一格（9 点 @ 3）、中间换了行；「@」紧跟在英文字母、数字后面，
// 或者紧跟着别的字、后头又写成了网址的样子（发到张三@qq.com）。
export function stewardPickerQuery(value, caret) {
  const head = String(value || '').slice(0, caret);
  const start = head.lastIndexOf('@'), before = head[start - 1] || '', query = head.slice(start + 1);
  if (start < 0 || /[A-Za-z0-9._-]/.test(before) || /^\s|\n/.test(query)) return null;
  return /\S/.test(before) && /^[\w-]+\.\w/.test(query) ? null : { start, end: head.length, query };
}

// 几个词，顺序不限；每个都要在名字或文件夹名里。
const searchText = row => (row.title + ' ' + row.folder).toLowerCase();
export function stewardFilterRows(rows, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter(row => { const text = row.text || searchText(row); return words.every(word => text.includes(word)); });
}

// 候选列表开着时的那几样：「@」在话里的位置（mention）、标着的第几行。焦点留在输入框，读屏靠 aria-activedescendant 听到标着的那一行。
// 标着的就是回车要拿的，一行都没标时回车照常发送：打的字不会不声不响地少掉，也不会换了收信的人。自己会标上一行的只有「@」后面紧跟着
// 的那几个字；打过空格就当是在往下写话，要用上下键挑一行才算。点按钮打开的，标着现在的收信人。
const ROWS_AT_ONCE = 100;      // 几千条线程也只先画这么多，卷到下面再接着画
function createTargetList({ byId, t, rows: allRows, picked, select }) {
  let mention = null, options = [], marked = -1, chosen = false, fromInput = false;
  let known = null, refused = null, spent = null;   // 这一次打开算好的全部候选；人关掉的是第几个「@」；哪个「@」后面已经是一句话了
  const isOpen = () => popoverAnchor() === byId('stewardTarget') && Boolean(popoverAnchor());
  const input = () => byId('stewardComposerInput'), list = () => byId('stewardTargetPicker');
  const caret = box => box.selectionStart ?? box.value.length;
  const all = () => (known ||= allRows().map(row => ({ ...row, text: searchText(row) })));
  const marks = text => text.split('@').length - 1;
  const announce = text => { const live = byId('stewardTargetStatus'); if (live && live.textContent !== text) live.textContent = text; };

  function optionNode(row, index) {
    const node = el('button', 'steward-target-option'), name = row.label || row.title;   // 重名的带区分后缀
    node.type = 'button'; node.tabIndex = -1;
    node.id = 'stewardTargetOption' + index;
    node.title = row.folder ? name + ' · ' + row.folder : name;
    for (const [key, value] of Object.entries({ role: 'option', 'aria-selected': 'false', 'aria-setsize': options.length, 'aria-posinset': index + 1 })) node.setAttribute(key, String(value));
    node.append(el('span', 'steward-target-name', name));
    if (row.folder) node.append(el('span', 'steward-target-folder', row.folder));
    return node;
  }
  const nodeAt = index => byId('stewardTargetOption' + index);
  const drawn = picker => picker.querySelectorAll('.steward-target-option').length;
  function draw(picker, upTo) {
    for (let index = drawn(picker); index < Math.min(options.length, upTo); index++) picker.append(optionNode(options[index], index));
  }
  function mark(index) {
    const picker = list(), old = nodeAt(marked);
    marked = index;
    draw(picker, index + 1);
    const node = nodeAt(marked);
    old?.setAttribute('aria-selected', 'false'); node?.setAttribute('aria-selected', 'true');
    for (const holder of [input(), byId('stewardTarget')]) {
      if (node) holder?.setAttribute('aria-activedescendant', node.id); else holder?.removeAttribute('aria-activedescendant');
    }
    if (!node) return;
    // 只卷列表自己，不让整页跟着动。
    if (node.offsetTop < picker.scrollTop) picker.scrollTop = node.offsetTop;
    else if (node.offsetTop + node.offsetHeight > picker.scrollTop + picker.clientHeight) picker.scrollTop = node.offsetTop + node.offsetHeight - picker.clientHeight;
  }
  function firstMark(query) {
    if (/\s/.test(query)) return -1;
    if (mention) return options.findIndex(row => row.sessionId);
    return Math.max(0, options.findIndex(row => row.sessionId === (picked()?.sessionId || '')));
  }
  function take(index) {
    const { sessionId, title, label, folder } = options[index];
    select(sessionId ? { sessionId, title, ...(label && label !== title ? { label } : {}), ...(folder ? { folder } : {}) } : null);
  }

  return {
    isOpen,
    // 输入区装配时接一次：列表里点的、卷的，还有念给读屏听的那一行。
    bind(composer, picker) {
      const live = el('span', 'sr-only'); live.id = 'stewardTargetStatus'; live.setAttribute('role', 'status');
      composer.append(live);
      picker.addEventListener('mousedown', event => event.preventDefault());   // 焦点不离开输入框
      picker.addEventListener('click', event => { const node = event.target.closest('.steward-target-option'); if (node) take(Number(node.getAttribute('aria-posinset')) - 1); });
      picker.addEventListener('scroll', () => { if (picker.scrollTop + picker.clientHeight > picker.scrollHeight - 400) draw(picker, drawn(picker) + ROWS_AT_ONCE); }, { passive: true });
    },
    // 话里又敲了字。回「@」后面那几个字，列表该为它开着；回 null 就该关着。
    heard(box) {
      const typed = stewardPickerQuery(box.value, caret(box)), nth = typed ? marks(box.value.slice(0, typed.start)) : -1;
      if (marks(box.value) <= refused) refused = null;   // 那个「@」删掉了
      if (!typed || nth === refused) return null;
      if (spent?.nth === nth && typed.query.startsWith(spent.query)) return null;
      spent = null;
      if (/\s/.test(typed.query) && !stewardFilterRows(all(), typed.query).length) {
        spent = { nth, query: typed.query };
        if (!isOpen()) known = null;
        return null;
      }
      return { ...typed, nth };
    },
    // 打开（或已经开着、话里又敲了字）：inInput = 焦点在话里。
    begin(typed, inInput) { mention = typed; fromInput = fromInput || Boolean(inInput); },
    // 候选内容的写手：每敲一个字由它重画一遍。fresh：新读到的线程来了 —— 标着的还是那一条，不在了就一行都不标；眼睛正看着的那一段也不动。
    // 回 false = 没有什么可给的了，该收起来。
    fill(picker, fresh = false) {
      const was = options[marked], place = picker.scrollTop, before = drawn(picker), query = mention ? mention.query : '';
      if (fresh) known = null;
      const rows = stewardFilterRows(all(), query);
      options = query ? rows : [{ sessionId: '', title: t('stewardShell.compose.targetSteward') }, ...rows];
      marked = -1;
      picker.replaceChildren();
      draw(picker, fresh ? Math.max(before, ROWS_AT_ONCE) : ROWS_AT_ONCE);
      if (!rows.length && query) { const none = el('p', 'muted', t('stewardShell.compose.noMatch')); none.setAttribute('aria-hidden', 'true'); picker.append(none); }
      announce(!rows.length && query ? t('stewardShell.compose.noMatch') : '');
      const kept = was && (chosen || fresh) ? options.findIndex(row => row.sessionId === was.sessionId) : -1;
      if (kept < 0 && !fresh) chosen = false;
      mark(kept >= 0 || (was && fresh) ? kept : firstMark(query));
      if (fresh) picker.scrollTop = place;
      const box = input();
      if (box && fromInput) for (const [key, value] of Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-haspopup': 'listbox', 'aria-expanded': 'true', 'aria-controls': picker.id })) box.setAttribute(key, value);
      return Boolean(rows.length) || !/\s/.test(query);
    },
    // 上下、回车、Tab。回 true = 这个键归列表了；'left' = 列表不要它，人也要离开这张列表了。
    key(event, enter) {
      if (!isOpen() || event.isComposing || event.keyCode === 229) return false;
      const move = options.length && { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (move) {
        chosen = true;
        mark(marked < 0 ? (move > 0 ? 0 : options.length - 1) : (marked + move + options.length) % options.length);
      } else if (options[marked] && (enter || (event.key === 'Tab' && !event.shiftKey && (chosen || mention)))) take(marked);
      else return event.key === 'Tab' ? 'left' : false;
      event.preventDefault();
      return true;
    },
    // 用「@」挑的：那几个字只是找线程用的，挑中了就从话里拿掉。位置现算 —— 列表开着时前面可能插进过别的字。
    dropMention() {
      const box = input(), now = box && mention && isOpen() ? stewardPickerQuery(box.value, caret(box)) : null;
      if (!now || now.query !== mention.query) return;
      box.value = box.value.slice(0, now.start) + box.value.slice(now.end);
      box.setSelectionRange?.(now.start, now.start);
      autoGrow(box);
    },
    // 框清空了，里面那些「@」也就都没了。
    clear() { refused = spent = null; },
    // 列表收起来了。byPerson：人自己关的（Esc、点别处、Tab）—— 这个「@」不再自己打开，直到它被删掉。
    forget(byPerson) {
      if (byPerson && mention) refused = mention.nth;
      mention = null; options = []; marked = -1; chosen = false; known = null;
      announce('');
      const box = input();
      byId('stewardTarget')?.removeAttribute('aria-activedescendant');
      for (const name of ['role', 'aria-autocomplete', 'aria-haspopup', 'aria-expanded', 'aria-controls', 'aria-activedescendant']) box?.removeAttribute(name);
      if (fromInput) { fromInput = false; box?.focus({ preventScroll: true }); }   // 在话里打开的，收起后焦点回到话里
    },
  };
}

// 名字与状态取左栏那一份（/api/missions），全部线程与文件夹取 /api/sessions。读不到回 null，列表保持原样。
async function readPickerThreads(api) {
  const read = url => Promise.resolve(api(url)).catch(() => null);
  const [result, missions] = await Promise.all([read('/api/sessions'), read('/api/missions?limit=200')]);
  if (!Array.isArray(result?.sessions)) return null;
  const cards = new Map((Array.isArray(missions?.missions) ? missions.missions : []).map(row => [row.sessionId, row]));
  return result.sessions.filter(s => s.kind !== 'steward' && !s.archived).map(s => {
    const card = cards.get(s.id);
    return { sessionId: s.id, title: s.title, displayTitle: card?.displayTitle || s.displayTitle, updatedAt: s.updatedAt, cwd: s.cwd, state: card ? stewardThreadStateOf(card) : '' };
  });
}

export function createStewardComposer({
  isProtectedImage = () => true,
  api = async () => null,
  state = null,
  t = key => key,
  isStewardMode = () => false,
  conversation = null,
} = {}) {
  // 117n-M1：doc/byId/el 从 steward-chips.js import（六个消费方零本地重复定义）。

  // 117i：输入框右侧两枚圆键的线条图标（原型 .ic）。
  // F5a 收编（33 号文 §4「F5a 漏网图标」）：本文件不再自带图标构造器、也不再存 path 字面量 —— 字形
  // 一律取自 icons.js 的 ICONS 表（全仓唯一词汇表；「零 innerHTML」那条纪律由它内部的
  // createElementNS 承担）。steward-icon 这个 class 仍由本文件打上：steward-conversation.css 那枚
  // 1em 尺寸规则按它命中（本轮不碰 CSS），字形尺寸/描边因此与收编前逐像素同。
  function paintGlyph(node, name) {
    const svg = icon(name, 16);
    if (!svg) return;                       // 未知名子只 console.warn，这里不塞空节点
    svg.classList.add('steward-icon');
    node.appendChild(svg);
  }
  let routeKind = 'steward';
  let picked = null;             // { sessionId, title } —— 用户手选的目标
  let newTarget = false;       // 只有用户明选的新建目标才保持到发送/取消。
  let newMission = '';         // 「＋ 线程」按在哪个任务上；「另起一件」是空的
  let begunAt = 0;             // 框里这句话什么时候动的笔（thread-say.js questions.shown）
  const voice = createComposerVoice({ state, t, privacyFailure, privacyVoiceFailure, id: 'stewardComposerVoice', input: () => byId('stewardComposerInput'), anchor: () => byId('stewardComposerSend') });

  function currentTarget() {
    return picked;
  }
  function creatingNew() { return newTarget; }
  function cancelTarget() {
    closePicker();
    newTarget = false;
    picked = null; routeKind = 'steward';
    const input = byId('stewardComposerInput');
    if (input) { input.placeholder = t('stewardShell.compose.placeholder'); input.focus({ preventScroll: true }); }
    note(t('stewardShell.compose.targetCancelled')); renderChip();
  }
  function selectTarget(target) {
    const input = byId('stewardComposerInput');
    targetList.dropMention();
    closePicker();
    if (creatingNew()) { routeKind = 'steward'; }
    newTarget = false; picked = target;
    if (input) { input.placeholder = t('stewardShell.compose.placeholder'); input.focus(); }
    note(''); renderChip();
  }

  function renderChip() {
    const chip = byId('stewardTarget');
    if (!chip) return;
    const label = chip.querySelector('.steward-target-label');
    const clear = chip.querySelector('.steward-target-clear');
    const target = currentTarget();
    const revision = Boolean(target && target.deliverySource);
    const explicitMode = revision || creatingNew();
    // A delivery reference cannot be moved to another thread through the ordinary picker.
    chip.disabled = revision;
    const cancel = byId('stewardComposerCancelTarget');
    if (cancel) {
      cancel.hidden = !explicitMode;
      cancel.classList.toggle('hidden', !explicitMode);
      cancel.textContent = t(revision ? 'delivery.cancelRevision' : 'stewardShell.compose.cancelNew');
      cancel.setAttribute('aria-label', cancel.textContent);
    }
    const active = Boolean(target);
    chip.classList.toggle('is-thread', active);
    chip.classList.toggle('is-picked', Boolean(picked));
    chip.classList.toggle('is-quiet', !active && stewardTargetKey(routeKind) === 'stewardShell.compose.targetSteward');
    if (clear) clear.hidden = !active || explicitMode;
    if (!label) return;
    // 名字短了的、与别人重名的：整个名字、区分的那一截和文件夹都在悬停提示里。
    if (target) chip.title = [target.label || target.title, target.folder].filter(Boolean).join(' · '); else chip.removeAttribute('title');
    if (target && target.deliverySource) label.textContent = t('delivery.target', { title: stewardShortTitle(target.title), seq: target.deliverySource.turnSeq });
    else if (target) label.textContent = t('stewardShell.compose.targetThread', { title: stewardShortTitle(target.title) + String(target.label || '').slice(target.title.length) });
    else label.textContent = t(stewardTargetKey(routeKind));
    settleOwed();
  }
  function hasDraft() { return Boolean(String(byId('stewardComposerInput')?.value || '').trim() || attachments.length || pendingUploads || (picked && picked.deliverySource)); }
  // 没发出去的、撤回来的话和附件回到框里，排在已经写着的前面。框里那份是写给某条线程的（或要另起一件），就等它发走、取消了再放（回 false）。
  // 只挑好了递给谁、还一个字没写的不算一份：话这就放进去，递给刚挑的那条。
  const owed = [];
  function giveBack(words) { owed.push(words); settleOwed(!hasDraft()); return !owed.length; }
  function settleOwed(untouched = false) {
    const input = byId('stewardComposerInput');
    if (!owed.length || !input || ((picked || newTarget) && !untouched)) return;
    const back = owed.splice(0, owed.length);
    const startNew = back.length === 1 && !picked && !hasDraft() ? back[0].startNew : null;   // 只有这一句，它又是「另起一件」写的：照旧另起
    input.value = [...back.map(words => words.text), String(input.value || '')].filter(Boolean).join('\n');
    attachments.unshift(...back.flatMap(words => words.attachments || []));
    autoGrow(input); renderTray(); note(back.at(-1).note);
    if (startNew) { newTarget = true; newMission = startNew.missionId; routeKind = newMission ? 'missionNew' : 'new'; renderChip(); }
  }
  // ── 候选列表（点 chip／输入 @／Tab 循环共用同一份候选）────────────────────────
  // 117j W2-2 曾按标题去重（「同一件事开过好几条线程，三四行一模一样的字」）。62 号第三轮 E04 推翻了
  // 这条判据：同名但不同 session 是两件事，折成一行等于用户没法选。现在只按 sessionId 保留身份，
  // 重名的行追加一个区分后缀（本地化时间；缺时间用 sessionId 尾段）—— 后缀只进列表显示，
  // picked 里存的仍是原话标题，chip 与 handOff 的既有口径不变。
  function candidates() {
    return stewardCandidateRows(refreshedThreads || conversation?.pickerThreads?.(), { untitled: t('session.untitled'), ...(isNextLook() ? {} : { most: STEWARD_PICKER_TODAY }) });
  }

  const targetList = createTargetList({ byId, t, rows: candidates, picked: () => picked, select: target => selectTarget(target) });
  // 一处读回车：列表开着时归列表，框里的就发送。
  function keyTaken(event) {
    const enter = isSubmitEnter(event);
    const taken = isNextLook() && targetList.key(event, enter);   // 今天的界面：回车就是发送，列表只用鼠标点
    if (taken === 'left') closePicker(true);   // 焦点照常往下走
    else if (taken) return true;
    if (!enter || event.target !== byId('stewardComposerInput')) return false;
    event.preventDefault(); submit(); return true;
  }

  // 117j UX-F3：候选列表也进 Esc 栈。输入框那条 keydown 保留（焦点在里面时的近路），
  // 但焦点跑到别处（比如刚点完 chip）时，只有栈这一路收得到。
  let releasePickerEscape = null;
  // 32 号文 §4（M2）：开合本身（Esc／点外／焦点归还／同一时刻只允许一个浮层）交给两壳共用的
  // js/popover.js。这里只留【3.0 自己的那一份事实】—— 列表是就地节点（.steward-target-picker 靠
  // .stewardComposer 定位、靠自己的 [hidden] 开合），所以走 opts.layer：不新建 .popover、不外挂
  // body、关闭只 hidden 不 remove。本函数仍是「关掉我这张列表」的唯一入口（submit／resetComposer／
  // 选项点击都调它），列表正开着（原语记的锚点就是那枚 chip）才动手，不会误关别人的浮层。
  // 焦点归还照旧：popover 归还给它收到的锚点，也就是那枚 chip。
  // byPerson：人自己要关的（Esc、Tab、再点一下 chip）。浮层原语自己关掉的（Esc、点外）也算；我们替他关的不算。
  let closing = false;
  function closePicker(byPerson = false) {
    if (popoverAnchor() !== byId('stewardTarget')) return false;
    closing = !byPerson;
    try { closePopover(); } finally { closing = false; }
    return true;
  }

  // 任何一条关闭路径（Esc／点外／自己 close／被下一个浮层顶掉）都到这里：摘 aria、注销 Esc 层。
  // 列表本身的 hidden 由 popover 按 layer 语义做（只藏不 remove），不必在这里再来一次。
  let pickerGeneration = 0, refreshedThreads = null;
  function forgetOpenPicker() {
    pickerGeneration++;
    targetList.forget(!closing);
    const chip = byId('stewardTarget');
    if (chip) chip.setAttribute('aria-expanded', 'false');
    if (releasePickerEscape) { releasePickerEscape(); releasePickerEscape = null; }
  }

  function openPicker(typed = null) {
    if (picked && picked.deliverySource) return;
    const picker = byId('stewardTargetPicker');
    const chip = byId('stewardTarget');
    if (!picker || !chip) return;
    // 已经开着（比如话里连着打了个「@」）：只重画候选，不麻烦原语 —— 原语那一下是 toggle 语义，
    // 锚点相同就当成「再点一次」，会把列表关掉；而这里要的是「还在挑目标，候选刷新一遍」。
    const paint = inInput => { targetList.begin(typed, inInput); targetList.fill(picker); };
    if (popoverAnchor() === chip) { paint(typed); return; }
    popover(chip, () => { paint(typed || doc().activeElement === byId('stewardComposerInput')); }, {
      layer: { mount: picker.parentNode, node: picker }, stays: () => doc().activeElement === byId('stewardComposerInput'),
      onOpen: () => {
        chip.setAttribute('aria-expanded', 'true');
        chip.setAttribute('aria-controls', 'stewardTargetPicker');
        // Only refresh on explicit open. The draft is never part of this request.
        const generation = ++pickerGeneration;
        readPickerThreads(api).then(next => {
          if (generation !== pickerGeneration || popoverAnchor() !== chip || !next?.length) return;
          refreshedThreads = next;
          if (!targetList.fill(picker, true)) closePicker();
        });
        // 117j UX-F3：管家壳的 Esc 只有 steward-shell.js 那一处监听（走 stewardEscapeStack），
        // 所以这张列表照旧要 push 自己那一个关闭器 + owns —— 改走 popover 之后这条接线【不能省】：
        // 少了它就「Esc 关不掉」，或者两路各关一层。
        releasePickerEscape = stewardEscapeStack.push(() => {
          if (popoverAnchor() !== chip) return false;
          closePicker(true);
          return true;
        // 117k：候选列表本来就有自己那条 document 监听（W2-2 加的），这里补上同款判据是为了
        // 让「所有浮层点别处就收回」这件事在【一个地方】说得清；两路都关是幂等的。
        }, node => {
          const own = byId('stewardTargetPicker');
          const trigger = byId('stewardTarget');
          return Boolean(node && ((own && own.contains(node)) || (trigger && trigger.contains(node))));
        });
      },
      onClose: forgetOpenPicker,
    });
  }

  // Tab 在「如意 → 各候选线程」间循环（§8.8）。只在已经手选目标或列表开着时才接管，Shift+Tab 永远是正常的
  // 反向焦点移动 —— 键盘用户必须能离开输入框。
  function cycleTarget() {
    if ((picked && picked.deliverySource) || creatingNew() || !picked && (isNextLook() || !targetList.isOpen())) return false;
    const rows = candidates();
    if (!rows.length) return false;
    const ring = [null, ...rows];
    const index = ring.findIndex(row => (row ? (picked && picked.sessionId === row.sessionId) : !picked));
    selectTarget(ring[(index + 1) % ring.length]);
    return true;
  }

  // ── 发送 ────────────────────────────────────────────────────────────────────
  // 117l D3：这里【没有】「上一句还没发完就不许再发」的闸。修前那道 `sending` 守卫与
  // conversation 里的 `streaming` 守卫叠在一起，用户连着说两句时第二句被无声丢弃（走查⑥）。
  // 清空输入框仍然是发送的第一步 —— 它同时也是天然的重入保护：第二次 submit 拿到的是空串。
  async function submit() {
    const input = byId('stewardComposerInput');
    if (!input || !conversation) return;
    const text = String(input.value || '').trim();
    if (!text) return;
    // 151 阶段 1E：维护期间不发（发送键不归闸门管 —— 与工作台同口径），话原样留在输入框里，原因在输入区顶上的说明条。
    if (maintenanceBlocked(input)) return;
    if (pendingUploads) { renderTray(true); return; }
    if (attachments.length > STEWARD_ATTACH_MAX) { note(t('stewardShell.compose.attachMax', { n: STEWARD_ATTACH_MAX })); return; }   // 回来的附件加在一起可能超过
    const target = currentTarget();
    const startNew = newTarget && !target ? { missionId: newMission } : null;
    // 受保护图片必须在接收线程内准备，管家的接收目标尚未绑定。保留原话和附件，允许移除图片后继续。
    if ((state?.config?.privacyModeV1 || 'off') !== 'off' && attachments.some(isProtectedImage)) {
      note(t('stewardShell.compose.imagePrivacy'));
      return;
    }
    // 走查 S-13：两种「发不出去」都要在【清空输入框之前】拦下，话与附件原样留着（修前先清后发，那句话既不上屏也不保留）：
    // 管家那条路上一句还在跑、排队已满时不能把话吞掉。直递附件由服务端按目标通道校验。
    if (!target && typeof conversation.sendQueueFull === 'function' && conversation.sendQueueFull()) {
      note(t('stewardShell.chat.queueFull'));
      return;
    }
    const prepared = target && conversation.prepareHandOff?.({ sessionId: target.sessionId, title: target.title, message: text, attachments: attachments.slice(), deliverySource: target.deliverySource, asked: [...questions.shown(target.sessionId, begunAt), ...(target.asked || [])] });
    if (prepared?.error) { note(prepared.error); return; }
    const files = attachments.splice(0, attachments.length);   // 133e：这一句带走托盘里全部附件，托盘随即清空
    note('');
    renderTray();
    composerSent(input, text);                                 // 59 号文 §6：麦克风拿这次机器写的几句与发出去的字去学改字
    input.value = ''; begunAt = 0;
    input.style.height = '';                                   // 133e：发完收回一行高
    input.placeholder = t('stewardShell.compose.placeholder');
    // 手选的收信人、「另起一件」都只管这一句（§8.12 第 4 条），随这一句一起拿走：等回执的这会儿写的下一句是给如意的，
    // 收信人也不在人写到一半时换掉。递话失败要找回的那一份在 prepared 里。
    if (target || startNew) { picked = null; newTarget = false; routeKind = 'steward'; renderChip(); }
    closePicker(); targetList.clear();
    try {
      if (target) await conversation.handOff({ sessionId: target.sessionId, title: target.title, message: text, attachments: files, prepared, ...(target.deliverySource ? { deliverySource: { ...target.deliverySource } } : {}) })
        .then(said => { if (said && said.waits) questions.look(); });   // 它在等的那道题，这一页可能还没摆出来
      else await conversation.sendToSteward(text, files.length || startNew ? { ...(files.length ? { attachments: files } : {}), ...(startNew ? { startNew } : {}) } : {});
    } finally {
      renderChip();
    }
  }

  // ── 133e 附件托盘：与工作台 uploadFiles 同一条路（dataURL → /api/upload），记录形状同 04 makeAttachmentRecord ──
  const attachments = [];
  let uploadGeneration = 0;
  let pendingUploads = 0;
  const STEWARD_ATTACH_MAX_BYTES = 90 * 1048576;
  const STEWARD_ATTACH_MAX = 12;
  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
  }
  function renderTray(waitingToSend = false) {
    const tray = byId('stewardAttachTray');
    if (!tray) return;
    tray.textContent = '';
    attachments.forEach((f, i) => {
      const pill = el('span', 'attachment-pill');
      pill.append(el('span', '', `${f.name} · ${fmtBytes(f.size)}`), pictureWordsNote(f) || '');
      const x = el('button', 'attach-x'); x.type = 'button'; x.appendChild(icon('close', 12));
      x.setAttribute('aria-label', t('chat.attachRemoveAria')); x.title = t('common.remove');
      x.onclick = () => {
        attachments.splice(i, 1);
        if (!attachments.some(isProtectedImage) && byId('stewardComposerNote')?.textContent === t('stewardShell.compose.imagePrivacy')) note('');
        renderTray();
      };
      pill.appendChild(x);
      tray.appendChild(pill);
    });
    if (pendingUploads) {
      const waiting = el('span', 'attachment-pill uploading', waitingToSend ? t('toast.uploadInProgress') : t('chat.attachmentUploading'));
      waiting.setAttribute('aria-busy', 'true');
      tray.appendChild(waiting);
    }
  }
  function note(text) { const n = byId('stewardComposerNote'); if (n) n.textContent = String(text || ''); }
  async function addFiles(files) {
    const input = byId('stewardComposerInput');
    if (!input || !isStewardMode() || maintenanceBlocked(input) || !files.length) return;
    const generation = uploadGeneration;
    note('');
    for (const file of files) {
      if (attachments.length + pendingUploads >= STEWARD_ATTACH_MAX) { note(t('stewardShell.compose.attachMax', { n: STEWARD_ATTACH_MAX })); break; }
      if (file.size > STEWARD_ATTACH_MAX_BYTES) { note(t('toast.fileTooLarge', { p1: file.name })); continue; }
      pendingUploads += 1;
      renderTray();
      try {
        const data = await fileToDataUrl(file);
        if (generation !== uploadGeneration || maintenanceBlocked(input)) return;
        const res = await api('/api/upload', { method: 'POST', body: JSON.stringify({ name: file.name, data, sessionId: picked?.sessionId || (creatingNew() ? '' : 'steward') }) });
        if (generation !== uploadGeneration) return;
        if (res && res.file) attachments.push(res.file);
      } catch (e) {
        if (generation !== uploadGeneration) return;
        note(t('toast.uploadFail', { p1: apiErrorWords(e, t) }));   // 与工作台同一句（修前是整段 JSON）
      } finally {
        if (generation === uploadGeneration) {
          pendingUploads -= 1;
          renderTray();
        }
      }
    }
    if (isStewardMode()) input.focus();
  }

  function beginDeliveryRevision(source) {
    const input = byId('stewardComposerInput');
    if (!input || !isStewardMode()) return { ok: false };
    if (String(input.value || '').length || attachments.length || pendingUploads || picked || creatingNew() || ['starting', 'warming', 'recording', 'transcribing'].includes(voice.phase())) return { ok: false, reason: 'draftBusy' };
    if (!source || !source.sessionId || !(source.turnSeq > 0)) return { ok: false };
    closePicker();
    newTarget = false;
    picked = { sessionId: source.sessionId, title: source.title, deliverySource: { turnSeq: source.turnSeq, latestTurnSeq: source.latestTurnSeq, sourceStamp: source.sourceStamp, fileStamp: source.fileStamp } };
    routeKind = 'steward';
    input.placeholder = t('delivery.revisionPlaceholder');
    note(t('delivery.revisionReady')); renderChip(); input.focus({ preventScroll: true });
    return { ok: true };
  }
  function restoreHandOffDraft(attempt) {
    const input = byId('stewardComposerInput');
    if (!input || !isStewardMode() || input.value || attachments.length || pendingUploads || picked || creatingNew() || ['starting', 'warming', 'recording', 'transcribing'].includes(voice.phase())) return { ok: false };
    closePicker();
    newTarget = false;
    // asked：写这句话时看过的题，和退回来时说给他听的那一道。取回来的还是那句话，照样算数 —— 不然每发一次都被退一次。
    picked = { sessionId: attempt.sessionId, title: attempt.title, asked: attempt.asked || [], ...(attempt.deliverySource ? { deliverySource: { ...attempt.deliverySource } } : {}) };
    routeKind = 'steward';
    input.value = attempt.text; autoGrow(input); attachments.push(...attempt.attachments.map(file => ({ ...file })));
    input.placeholder = t(attempt.deliverySource ? 'delivery.revisionPlaceholder' : 'stewardShell.compose.placeholder');
    renderTray(); renderChip(); input.focus({ preventScroll: true }); return { ok: true };
  }

  // U14/U16 走查：chip／picker／「+」／发送键这几处的 aria-label／title 都是 buildComposer()
  // 建这枚节点【那一次】用 t() 焊死的静态文案（不像 renderChip() 里那句会跟着 target/picked 状态
  // 变——它们本身就不依赖状态，纯粹是控件的固定无障碍名/提示）。买家早的那一拍如果还没等到
  // setLocale(en-US) 落定（冷启动就是 en-US，或运行时切语言不刷新页面），就会一直停在建它那一刻
  // 的语言。抽成一个可重复调用的函数，buildComposer() 建完调一次，i18n:change 来了再调一次
  // （见文件尾的监听），不必假装这几处「反正状态一变就会重画」。
  function relabelComposerChrome() {
    const input = byId('stewardComposerInput');
    if (input) {
      const needsModel = input.disabled && input.getAttribute('data-i18n-attr') === 'placeholder:stewardShell.compose.needModel';
      input.placeholder = t(needsModel ? 'stewardShell.compose.needModel'
        : picked && picked.deliverySource ? 'delivery.revisionPlaceholder' : 'stewardShell.compose.placeholder');
    }
    const chip = byId('stewardTarget');
    if (chip) chip.setAttribute('aria-label', t('stewardShell.compose.targetLabel'));
    const picker = byId('stewardTargetPicker');
    if (picker) picker.setAttribute('aria-label', t('stewardShell.compose.pick'));
    const plus = byId('stewardComposerPlus');
    if (plus) { plus.title = t('stewardShell.compose.plus'); plus.setAttribute('aria-label', t('stewardShell.compose.plus')); }
    const send = byId('stewardComposerSend');
    if (send) { send.title = t('stewardShell.compose.send'); send.setAttribute('aria-label', t('stewardShell.compose.send')); }
  }
  try { globalThis.addEventListener('i18n:change', () => { relabelComposerChrome(); renderChip(); }); } catch { /* ignore */ }

  // ── 装配：chip / picker / 「+」浮层 / 附件托盘，全部 createElement，零 innerHTML ─────────
  function buildComposer() {
    const composer = byId('stewardComposer');
    const input = byId('stewardComposerInput');
    if (!composer || !input || byId('stewardTarget')) return false;

    const chip = el('button', 'steward-target');
    chip.type = 'button';
    chip.id = 'stewardTarget';
    chip.setAttribute('aria-haspopup', 'listbox');
    chip.setAttribute('aria-expanded', 'false');
    chip.setAttribute('aria-label', t('stewardShell.compose.targetLabel'));
    // W4b：默认态露出的那一枚「@」（is-quiet 时样式层显它、收 label）。纯装饰，可访问名在 chip 的 aria-label 上。
    const at = el('span', 'steward-target-at', '@');
    at.setAttribute('aria-hidden', 'true');
    chip.appendChild(at);
    chip.appendChild(el('span', 'steward-target-label', t('stewardShell.compose.targetSteward')));
    const clear = el('span', 'steward-target-clear', '×');
    clear.hidden = true;
    chip.appendChild(clear);
    chip.addEventListener('keydown', keyTaken);
    chip.addEventListener('click', event => {
      if (event.target === clear) {
        cancelTarget();
        return;
      }
      const picker = byId('stewardTargetPicker');
      if (picker && !picker.hidden) closePicker(true); else openPicker();
    });

    const cancel = el('button', 'steward-act hidden');
    cancel.id = 'stewardComposerCancelTarget'; cancel.type = 'button'; cancel.hidden = true;
    cancel.addEventListener('click', cancelTarget);

    const picker = el('div', 'steward-target-picker');
    picker.id = 'stewardTargetPicker';
    picker.setAttribute('role', 'listbox');
    picker.setAttribute('aria-label', t('stewardShell.compose.pick'));
    picker.hidden = true;

    // 133e（用户 2026-09-21「管家层这个加号点不了，修一下，最好复用线台类似的东西」）：「＋」不再是占位 ——
    // 与工作台 #composerMoreBtn 同款的小浮层（同一个 popover 原语、同一套 .composer-more-pop/.cm-item 样式），两项：
    //   · 添加文件：与工作台同一条路（本地读成 dataURL → POST /api/upload → 记录进附件托盘），发送时随这句话一起给
    //     /api/steward/message，服务端把它们原样交给管家回合（runSessionTurn 的 attachments，与工作台回合同一条管线）；
    //   · 另起一件：把 chip 摆成「→ 如意 · 另起一件」（就是抽屉「＋ 线程」那条路 markNewInMission('')）。
    // 技能库／压缩不进来：前者是 CLI 概念（管家线程只走 OpenAI 端点），后者管家会话自己有节流。
    const plus = el('button', 'steward-plus');
    plus.type = 'button';
    plus.id = 'stewardComposerPlus';
    plus.title = t('stewardShell.compose.plus');
    plus.setAttribute('aria-label', t('stewardShell.compose.plus'));
    plus.setAttribute('aria-haspopup', 'menu');
    paintGlyph(plus, 'plus');
    const fileInput = doc().createElement('input');
    fileInput.type = 'file';
    fileInput.multiple = true;
    fileInput.id = 'stewardComposerFile';
    fileInput.hidden = true;
    fileInput.addEventListener('change', () => { const files = [...(fileInput.files || [])]; fileInput.value = ''; void addFiles(files); });
    plus.addEventListener('click', () => {
      popover(plus, close => {
        const wrap = el('div', 'composer-more-pop');
        const attach = el('button', 'cm-item'); attach.type = 'button';
        attach.append(icon('paperclip', 16), doc().createTextNode(t('composer.attachFile')));
        attach.onclick = () => { close(); fileInput.click(); };
        const fresh = el('button', 'cm-item'); fresh.type = 'button';
        fresh.append(icon('plus', 16), doc().createTextNode(t('rail.newTask')));
        fresh.onclick = () => { close(); composerApi.markNewInMission(''); };   // 点击时 composerApi 早已建好（下面 return 的那份）
        wrap.append(attach, fresh);
        wrap.append(privacyComposerMenuItem('stewardPrivacyIndicator', close));
        return wrap;
      }, { placement: 'top-start' });
    });

    // 117i：圆形发送键（原型 .send）。Enter 一直是主路径，这枚键只是把同一个 submit() 摆到
    // 手指够得着的地方 —— 触屏与「不知道按什么」的第一次都需要一个看得见的出口。
    const send = el('button', 'steward-send');
    send.type = 'button';
    send.id = 'stewardComposerSend';
    send.title = t('stewardShell.compose.send');
    send.setAttribute('aria-label', t('stewardShell.compose.send'));
    paintGlyph(send, 'send');   // 121-K8（§2.10.1 一套词汇表）：与工作台那枚发送同一个字形
    send.addEventListener('click', () => { submit(); });

    // 117r-D3 ②（用户第八轮走查②「最好不要和输入框放同一行，会把输入框内容挤没，要不放在输入框
    // 上面」）：chip 独占一行，挪到输入框上面；input/plus/send 三个一起挪进一个新的行容器
    // .steward-composer-row。picker 仍然是 .stewardComposer 的直接子节点、紧跟在 chip 后面——
    // 它是 position:absolute; bottom:100%（steward-conversation.css），锚点是 .steward-composer
    // 自己的 position:relative，不是 chip；新加的 inputRow【不】设 position，不会抢那个定位基准。
    const inputRow = el('div', 'steward-composer-row');
    composer.insertBefore(inputRow, input);
    composer.insertBefore(chip, inputRow);
    composer.insertBefore(cancel, inputRow);
    composer.insertBefore(picker, inputRow);
    targetList.bind(composer, picker);
    // 133e：附件托盘独占一行、在输入行上面（与工作台 #attachmentTray 同一套 pill 样式）；没附件时 :empty 收掉高度。
    const tray = el('div', 'attachment-tray steward-attach-tray');
    tray.id = 'stewardAttachTray';
    composer.insertBefore(tray, inputRow);
    composer.appendChild(fileInput);
    inputRow.appendChild(input);
    inputRow.appendChild(plus);
    inputRow.appendChild(send);
    voice.sync();   // 127-⑦：此刻 config 多半还没到，不建；到了由组合根的 syncComposerVoices() 再判

    setComposerDisabled(input, false);   // 151 阶段 1E：维护闸门关着时只记下意愿，不提前放开
    input.placeholder = t('stewardShell.compose.placeholder');
    input.addEventListener('input', () => {
      begunAt = String(input.value || '').trim() ? begunAt || Date.now() : 0;
      growTyped(input);                                       // 133e：多打几行就长高（上限在 CSS max-height），不再只见一行
      if (!isNextLook()) { if (!picked && !creatingNew() && input.value.endsWith('@')) openPicker(); return; }
      const typed = picked || creatingNew() ? null : targetList.heard(input);
      if (typed) openPicker(typed); else closePicker();
    });
    // 117j W2-2 那条「点列表【外】任意处收起」不再自己挂 document 监听（32 号文 §4 M2）：这件事现在
    // 归两处、共用本层下面 push 的那一份 owns 判据 —— popover 原语的捕获阶段 mousedown，以及
    // steward-shell.js 那处捕获阶段 click（stewardEscapeStack.handleOutsideClick）。两条都幂等，而且
    // 都天然满足 W2-2 那条次序要求：撤回之后的「换一条」在【别的按钮的 click 处理器里】打开列表，
    // 而那一刻（mousedown 已成过去、栈里还没有这一层）谁都还没动手，目标处理器随后才把它打开 ——
    // 不会刚开就被自己关掉（实测 G2a 曾经退化成 0 项，就是这个次序问题）。
    input.addEventListener('keydown', event => {
      const open = targetList.isOpen();
      if (keyTaken(event)) return;
      // 33 号文 §4：回车发送的判据（Enter ＋ 非 Shift ＋ 非输入法组合中）全仓只有 steward-chips.js
      // 一份；这个监听器还兼管 Esc 与 Tab，所以读判据、不换整框接线。
      if (event.key === 'Escape') { closePicker(true); return; }
      if (event.key === 'Tab' && !event.shiftKey && (!open || !isNextLook()) && cycleTarget()) event.preventDefault();
    });
    renderChip();
    return true;
  }

  // 离开管家壳：收起候选列表、停掉录音。写了一半的草稿整份留着 —— 字、递给谁、附件（在途的也照样挂上来）；只留字的话，
  // 回来按下回车，写给线程的那句就去了管家、还少了附件。框里什么都没有时，挑过的目标照旧放开。
  function resetComposer() {
    refreshedThreads = null;
    voice.cancel();   // 127-⑦：离开管家壳时还在录的那一段直接丢弃（不转写、不回填）
    closePicker();
    if (hasDraft()) return;
    newTarget = false;
    picked = null;
    routeKind = 'steward';
    relabelComposerChrome(); note('');
    renderChip();
  }

  function bindStewardComposer() {
    return buildComposer();
  }

  const composerApi = Object.freeze({
    bindStewardComposer,
    addFiles,
    resetComposer,
    beginDeliveryRevision,
    restoreHandOffDraft,
    giveBack,
    submit,
    // 117c：撤回／换一条之后由对话流回调，把候选列表就地打开 ——「那递给谁？」问完就得让用户
    // 能立刻挑，而不是让他自己再去点 chip（§8.12 第 3 条「改递时同样先回退再递」）。
    openPicker: () => { byId('stewardComposerInput')?.focus(); openPicker(); },
    // 117d：抽屉的「＋ 线程」把输入区 chip 置为「→ 如意 · 在事项下新开」并记住目标事项。
    // 只改 chip 形态，不发请求 —— 真正的创建仍要用户说一句话、由管家的委托书完成。
    markNewInMission: missionId => {
      if (picked && picked.deliverySource) {
        note(t('delivery.cancelBeforeNew'));
        byId('stewardComposerInput')?.focus();
        return null;
      }
      closePicker();
      newTarget = true;
      newMission = String(missionId || '');
      picked = null;
      // 117l-B2 ②：看板空态那枚「＋ 线程」没有事项可挂（一条线程都还没有），派来的 missionId 是空串。
      // 这种时候 chip 说「在事项下新开」是句假话 —— 没有那个「事项」。空 id 一律落到「另起一件」。
      routeKind = missionId ? 'missionNew' : 'new';
      relabelComposerChrome(); note(t('stewardShell.compose.newReady'));
      renderChip();
      const input = byId('stewardComposerInput');
      if (input && typeof input.focus === 'function') input.focus();
      return String(missionId || '');
    },
    routeState: () => ({ kind: routeKind, picked: picked ? { ...picked } : null }),
  });
  return composerApi;
}
