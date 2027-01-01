'use strict';
import { createPressGuard } from './prompt-press.js';
import { namedQuestion } from './direct-question.js';
import { consentSpreads, isToolProxy } from './permission-summary.js';
import { needsFileDetails, reviewedFiles } from './permission-files.js';

// prompt-queue.js — 「等你处理」队列（135，用户 2026-09-23：多条提问／权限同时来时依次排队，
// 最小化到右下角小窗并显示每条的等待时长；要考虑权限申请很多的情况）。
//
// 修前三处毛病（interaction-prompts.js / chat-stream-runtime.js 实测）：
//   ① 第二条提问到达时把第一条的弹窗 __cancel 掉 —— 第一条线程收到一句「用户取消」；
//   ② 权限弹窗无去重无上限地叠在一起，一次 Esc 把叠着的全部拒掉；回到仍在跑的线程时事件重放又弹一遍；
//   ③ 后台线程的权限申请根本不弹，没人看见就在 120 s 后被自动拒绝。
//
// 这个叶子只管【排队、角标、计时、对账】，弹窗长什么样仍归 interaction-prompts.js（openItem 回调）。
// 拍板四条（用户 2026-09-23）：
//   · 打扰：没有别的弹窗、你没把队列最小化、也不在打字时才自动弹队首；否则只进右下角小窗；
//     3.1 收尾走查：弹窗只留给【你正看着的那条线程】。别的线程来要权限时弹窗会盖住你手上的事（两条线程同时等着就连盖两次），
//     改成展开右下角小窗、就地「允许／拒绝」，不挡屏、不抢焦点；
//   · 排序：先来先答；剩余 <30 s 的置顶（按截止时刻），免得静默被拒；
//   · 批量：小窗按线程分组；同一线程同一只读/编辑档工具有 ≥2 条时给「都允许」；
//   · 超时：后端语义不变，小窗里显示已等多久、还剩多久。
// 事实源：本页收到的实时事件（最快）＋ GET /api/interventions（跨会话登记簿，兜住别的页面／
// 定时任务／刷新前就挂着的申请）。登记簿里消失 = 已在别处决定或超时，从队列里撤掉。

const URGENT_MS = 30000;
const RECONCILE_BUSY_MS = 5000;
const RECONCILE_IDLE_MS = 15000;
// 实时事件比登记簿落盘早一拍：新入队的条目在这个窗口内不因「登记簿里还没有」被撤掉。
const RECONCILE_GRACE_MS = 8000;
const TYPING_QUIET_MS = 2500;
const MIN_RECONCILE_GAP_MS = 1000;
const ESCAPE_SETTLE_MS = 1000;
const STEWARD_SESSION_ID = 'steward';
// 2026-09-24(用户:「默认提问/权限改成无限久，超过一段时间之后（管家也没批的话）就自动最小化收起」):
// 后端默认不限时,截止时刻落在 ~24.8 天后(04 PROMPT_WAIT_UNLIMITED_MS)。超过一周的截止时刻不算「真截止」——
// 不显示倒计时、不参与「快超时置顶」。弹出来的那一条若 AUTO_MINIMIZE_MS 内没人碰(管家代批了会直接从队列
// 撤掉,轮不到这一步),就收进右下角小窗,与用户按「稍后处理」同一个效果。
const DEADLINE_HORIZON_MS = 7 * 24 * 3600 * 1000;
const AUTO_MINIMIZE_MS = 120000;
// 小窗在哪些视角里出现。修前只有工作台;用户要求管家视角里也看得到。
const DOCK_SHELL_MODES = Object.freeze(['classic', 'steward']);

// 纯函数:把截止时刻归一 —— 没有、或远在一周之外(不限时)一律当 0。
export function promptDeadline(value, nowMs) {
  const at = Number(value) || 0;
  return at > 0 && at - Number(nowMs) <= DEADLINE_HORIZON_MS ? at : 0;
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.floor(Number(ms) / 1000) || 0);
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

// 纯函数：队列顺序。快超时的（剩余 <30 s 且还没过期）按截止时刻排最前，其余先来先答。
export function orderQueue(items, nowMs) {
  const urgent = [], rest = [];
  for (const item of items) {
    const remain = item.deadlineAt > 0 ? item.deadlineAt - nowMs : Infinity;
    if (remain > 0 && remain <= URGENT_MS) urgent.push(item); else rest.push(item);
  }
  urgent.sort((a, b) => a.deadlineAt - b.deadlineAt);
  rest.sort((a, b) => (a.requestedAt - b.requestedAt) || String(a.id).localeCompare(String(b.id)));
  return urgent.concat(rest);
}

// 纯函数：按线程分组，组的次序跟随组内最靠前那一条。
export function groupQueue(ordered) {
  const groups = new Map();
  for (const item of ordered) {
    if (!groups.has(item.sessionId)) groups.set(item.sessionId, []);
    groups.get(item.sessionId).push(item);
  }
  return [...groups.entries()].map(([sessionId, rows]) => ({ sessionId, rows }));
}

// 纯函数：一组里可以「都允许」的工具 —— 只读/编辑档、同一工具 ≥2 条。执行/桌面档、带着大段数据的联网请求、写到工作文件夹外面的永远逐条按。
export function bulkAllowCandidates(rows, describe) {
  const byTool = new Map();
  for (const item of rows) {
    if (item.type !== 'permission') continue;
    if (!consentSpreads(item.payload) || needsFileDetails(reviewedFiles(item.payload))) continue;
    if (describe && !describe(item)?.complete) continue;
    const tool = String(item.payload && item.payload.toolName || '');
    if (!tool) continue;
    if (!byTool.has(tool)) byTool.set(tool, []);
    byTool.get(tool).push(item);
  }
  return [...byTool.entries()].filter(([, list]) => list.length >= 2).map(([tool, list]) => ({ tool, items: list }));
}

// 右下角正好是各处输入框的发送键(真机走查:小窗压住了「发送」):回出浮层底边要让开多高 —— 此刻在屏上的那个
// 输入框(或它上沿挂着的那一枚)之上 8px;没有就是 0。安静卡也用这一份。
export function composerClearance(d, viewportHeight) {
  try {
    // 135c:输入框上沿若挂着「后台任务」那一枚,就再浮到它之上 —— 两枚都在右边,不许叠在一起。
    // (量整个 .bg-tray:它展开时面板也在里面,小窗得浮到面板之上。)
    // 管家视角没有 .chat-pane(藏着,量出来是 0),改量管家自己的输入框;右侧线程抽屉开着时它的底栏
    // (「直接对这条线程说」)正好在小窗底下,先让它。取第一个真在屏上的。
    const candidates = ['.chat-pane .bg-tray:not([hidden])', '.chat-pane .composer-box',
      '.steward-drawer:not([hidden]) .steward-drawer-foot', '#stewardComposer'];
    for (const selector of candidates) {
      const box = d.querySelector(selector);
      const r = box && box.getBoundingClientRect();
      if (r && r.height > 0 && r.width > 0) return Math.max(0, Math.round(viewportHeight - r.top + 8));
    }
  } catch { /* ignore */ }
  return 0;
}

// 登记簿里的一条待决 → 队列认的形状（与本页事件流里来的那一种同形）。
function registerItem(iv, nowMs) {
  return {
    id: String(iv.id),
    type: iv.type,
    sessionId: iv.sessionId,
    title: iv.title || '',
    requestedAt: Date.parse(iv.requestedAt) || nowMs,
    deadlineAt: Number(iv.deadlineAt) || 0,
    payload: iv.type === 'permission'
      ? { requestId: String(iv.id), toolName: iv.toolName, displayTarget: iv.displayTarget, fileImpact: iv.fileImpact, tier: iv.tier, revertible: iv.revertible === true, ownFolder: iv.ownFolder === true, carriesData: iv.carriesData === true, alwaysAsk: iv.alwaysAsk === true, canPersist: iv.canPersist, consentMark: iv.consentMark, exemptCategories: iv.exemptCategories, onlyPerson: iv.onlyPerson === true, input: iv.input || {}, job: iv.job }
      : { questions: Array.isArray(iv.questions) ? iv.questions : [], context: iv.context || '' },
  };
}

// Replay fills gaps. Only the register can change a known deadline.
function refreshPrompt(item, raw, now, registered = false) {
  const next = promptDeadline(raw.deadlineAt, now);
  if (next > 0 && (registered || !item.deadlineAt)) item.deadlineAt = item.type === 'question' ? Math.max(item.deadlineAt || 0, next) : next;
  if (!item.title && raw.title) item.title = String(raw.title);
  if (!registered && raw.payload) item.payload = { ...raw.payload, ...item.payload };
  const incoming = registered ? raw : raw.payload;
  let changed = false;
  if (item.type === 'permission') for (const key of ['fileImpact', 'displayTarget']) {
    if (!incoming?.[key] || item.payload[key]) continue;
    item.payload = { ...item.payload, [key]: incoming[key] };
    changed = true;
  }
  return changed;
}

// 从小窗里点开一条之前，焦点先回到打字的地方：弹窗关掉时把焦点还给「打开它的那一个」，而点的那一行到时已经收起来了。
function focusTypingBox(doc, last) {
  [last, doc.querySelector('#promptInput'), doc.querySelector('#stewardComposerInput')]
    .find(box => box?.getClientRects?.().length)?.focus({ preventScroll: true });
}

// 小窗一行里的正文：一句话、发给引擎的原话的开头（动作任务）、在哪个文件夹。
function appendRowText(main, summary, view, el) {
  main.append(el('span', 'pd-summary', summary));
  if (view.brief) main.append(el('span', 'pd-words', view.brief));
  if (view.folder) main.append(el('span', 'pd-folder', view.folder));
}

// A missing id is final. Only compare against a complete snapshot.
async function readPending(api, all) {
  const pending = [], cursors = new Set();
  let cursor = '', complete = true;
  do {
    if (cursors.has(cursor)) return { pending, complete: false };
    const page = await api('/api/interventions?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
    if (!Array.isArray(page?.pending)) return { pending, complete: false };
    if (all && page.index?.degraded?.active) complete = false;
    pending.push(...page.pending); cursors.add(cursor);
    cursor = all && page.nextCursor;
  } while (cursor);
  return { pending, complete };
}

// 体验走查 #5：修前「2.5 s 内按过键」一律当正在打字 —— 用户刚按回车发出一句话、回合马上来要权限，弹窗要白等
// 2.5 s（看起来就是「不弹」）。框里已经空了（发出去了）就不是在打字；框里还有字才让。
function fieldHasText(target) {
  try {
    if (!target) return false;
    if (target.isContentEditable) return String(target.textContent || '').trim() !== '';
    return String(target.value || '').trim() !== '';
  } catch { return false; }
}

export function createPromptQueue({
  api,
  t,
  el,
  openItem,                 // (item, ctx) => { close() } —— ctx: { queuedCount, minimize, done }
  allowToolForThread,       // (sessionId, tool, items) => Promise
  humanizeToolName = name => name,
  sessionTitle = () => '',
  shellMode = () => document.documentElement.dataset.shellMode || 'classic',
  now = () => Date.now(),
  doc = () => document,
  // 2026-10：「摆在用户面前的提问／权限」变了（弹窗开／关、小窗展开／收起、条目进出）就通知一声，
  // 组合根据此重算在场信号里的 viewing（js/presence-viewing.js）—— 用户看着的那几条，管家不插手。
  onViewChange = () => {},
  // 一条被了结(答了 / 批了 / 别处决定了 / 超时 / 对账撤掉)时通知一声 —— 弹窗域据此丢掉那条提问的回答草稿(askDrafts)。
  onSettled = () => {},
  // 新来了一条：对话里的卡可能比队列先画出来，等的就是这一声。
  onOffered = () => {},
  inView = () => true,        // 这一条属于你正看着的线程：可以弹窗
  shownInPlace = () => false, // 屏上已经就地摆着它（管家视角的右栏）：小窗不必再自己展开
  describe = () => null,      // 权限条目的人话：{ text, note, complete } —— complete=这句话已经是全部内容，可以就地放行
  decideItem = null,          // (item, 'allow' | 'deny') => Promise<boolean>
  // autoAnswer(raw)：登记簿里来的一条。true = 用户在这条线程里说过不再问，已经在替他答（没答成会再 offer 回来）。
  // busy()：正在录音。弹窗会盖住麦克风，Esc 也归录音 —— 先只留右下角那一枚（名单也不自己展开），录完再弹。
  autoAnswer = () => false, busy = () => false,
  // seats: the new look (3.5, js/ask-seats.js). While seats.on(), what waits is drawn in its places by seats.paint(list); then there is neither a window nor the list in the corner.
  seats = null,
} = {}) {
  const items = new Map();       // id -> { id, type, sessionId, requestedAt, deadlineAt, payload, addedAt }
  const settled = new Map();     // Keep undeliverable requests distinct from completed decisions.
  let active = null;             // { id, handle }
  let minimized = false;         // 用户按过「稍后处理」：不再自动弹，直到队列清空
  let expanded = false;
  let autoExpandedAt = 0;        // 小窗自己展开的时刻；没人碰就和弹窗一样到点收起
  let dockDismissed = false;     // 用户亲手收起过小窗：队列清空之前不再自己展开
  let dock = null, pill = null, panel = null, list = null, countEl = null, longestEl = null, labelEl = null, headTitle = null, collapseBtn = null;
  let structureSig = '';
  // 手（或焦点）在小窗里时名单不挪位置：新来的先记在标题上，了结的那一行空着。手移开再排。
  const press = createPressGuard({ now });
  let moreBtn = null, held = false, settleTimer = null;
  const timeCells = new Map();   // id -> { row, time }
  let ticker = null, reconcileTimer = null, reconciling = false;
  let lastTypingAt = 0;
  let lastTypingTarget = null;   // 体验走查 #5：刚打过字的那个框 —— 已经发出去（框空了）就不算「正在打字」
  let lastModalActivityAt = 0;   // 弹窗里的点按／键入:有人在处理就不自动收起
  let lastReconcileAt = 0, minimizedAt = -Infinity;

  // 3.0 预览收口(quiet-card-typing D1/D5/D7):粘贴、输入法上屏、Input.insertText 不发 keydown,
  // 只听 keydown 会把正在输入的人当成「空闲」—— input 事件一起算。
  try {
    const markTyping = e => {
      const tag = String(e.target && e.target.tagName || '');
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) { lastTypingAt = now(); lastTypingTarget = e.target; }
    };
    doc().addEventListener('keydown', markTyping, true);
    doc().addEventListener('input', markTyping, true);
    const markModal = e => {
      try {
        if (e.target && e.target.closest && e.target.closest('.prompt-queue-modal')) lastModalActivityAt = now();
        if (autoExpandedAt && dock && dock.contains(e.target)) autoExpandedAt = now();
      } catch { /* ignore */ }
    };
    doc().addEventListener('pointerdown', markModal, true);
    doc().addEventListener('keydown', markModal, true);
    doc().addEventListener('input', markModal, true);
  } catch { /* 无 DOM 的测试环境 */ }

  // J04(36 号文 §2.2「焦点不动…不开弹层」):焦点停在一段没发出去的草稿上,就不算「空闲」——
  // 停笔超过 TYPING_QUIET_MS 也一样。条目留在右下角小窗里,草稿发出去或焦点离开输入框后再自动弹。
  function composingDraft() {
    try {
      const a = doc().activeElement;
      if (!a) return false;
      if (a.isContentEditable) return String(a.textContent || '').trim() !== '';
      const tag = String(a.tagName || '');
      const texty = tag === 'TEXTAREA' || (tag === 'INPUT' && /^(text|search|)$/i.test(String(a.type || '')));
      return texty && String(a.value || '').trim() !== '';
    } catch { return false; }
  }

  function ordered() { return orderQueue([...items.values()], now()); }

  function otherModalOpen() {
    try {
      return [...doc().querySelectorAll('.modal-backdrop')].some(m => !m.classList.contains('hidden') && !m.classList.contains('prompt-queue-modal'));
    } catch { return false; }
  }

  function offer(raw) {
    const id = String(raw && raw.id || '');
    if (!id || settled.has(id)) return false;
    const sessionId = String(raw.sessionId || '');
    if (!sessionId || sessionId === STEWARD_SESSION_ID) return false;
    const existing = items.get(id);
    if (existing) {
      // 同一条又来一次（重放／对账）：只补字段，不重排、不重弹。
      refreshPrompt(existing, raw, now());
      render();
      return false;
    }
    items.set(id, {
      id,
      type: raw.type === 'question' ? 'question' : 'permission',
      sessionId,
      requestedAt: Number(raw.requestedAt) || now(),
      deadlineAt: promptDeadline(raw.deadlineAt, now()),
      payload: raw.payload || {},
      title: String(raw.title || ''),
      addedAt: now(),
    });
    ensureTicker();
    pump();
    announce(items.get(id));
    render();
    pulse(); if (seats?.on() && !raw.deadlineAt) kick();   // the stream does not say until when it waits; the piece does
    try { onOffered(id); } catch { /* 旁路 */ }
    return true;
  }

  // 已经有结果了（答了、批了、拒了、别处决定了、超时了）：撤掉并记住。
  function settle(id, unavailable = false) {
    const key = String(id || '');
    if (!key) return;
    settled.set(key, unavailable);
    try { onSettled(key); } catch { /* 旁路 */ }
    const wasActive = active && active.id === key;
    items.delete(key);
    if (wasActive) {
      const handle = active.handle;
      active = null;
      try { handle && handle.close && handle.close(); } catch { /* 已关 */ }
    }
    if (!items.size) { minimized = false; expanded = false; autoExpandedAt = 0; dockDismissed = false; }
    pump();
    render();
  }
  function isSettled(id) { return settled.has(String(id || '')); }
  function has(id) { return items.has(String(id || '')); }

  function openNow(item) {
    if (!item) return;
    if (active && active.id === item.id) return;
    if (active) minimizeActive(false);
    const id = item.id;
    const ctx = {
      queuedCount: Math.max(0, items.size - 1),
      // 「稍后处理」、✕、点背影、Esc：都只是收起，不替用户做决定。
      minimize: () => { if (active && active.id === id) { active = null; minimized = true; minimizedAt = now(); render(); } },
      done: () => settle(id),
    };
    const handle = openItem(item, ctx);
    if (!handle) { settle(id); return; }
    active = { id, handle, openedAt: now() };
    lastModalActivityAt = 0;
    render();
  }

  function minimizeActive(userAction = true) {
    if (!active) return;
    const handle = active.handle;
    active = null;
    if (userAction) minimized = true;
    try { handle && handle.close && handle.close(); } catch { /* 已关 */ }
    render();
  }

  // 弹出来的那一条放着没人管:收进小窗(= 用户按「稍后处理」),不再抢着挡在屏幕中间。弹窗里有过点按／
  // 键入就从那一刻重新计时;焦点停在一段没发出去的回答草稿上也不收。
  function autoMinimize() {
    if (autoExpandedAt && now() - autoExpandedAt >= AUTO_MINIMIZE_MS) { autoExpandedAt = 0; expanded = false; }
    if (!active) return;
    const since = Math.max(Number(active.openedAt) || 0, lastModalActivityAt);
    if (now() - since < AUTO_MINIMIZE_MS) return;
    if (composingDraft()) return;
    minimizeActive(true);
  }

  function pump() {
    if (active || minimized || !items.size || seats?.on()) return;
    if (otherModalOpen() || busy()) return;
    if (now() - lastTypingAt < TYPING_QUIET_MS && fieldHasText(lastTypingTarget)) return;
    if (composingDraft()) return;
    const head = ordered().find(item => inView(item));
    if (head) openNow(head);
  }
  // 不在眼前的线程来找你：小窗自己展开一次，看得见是谁、要做什么，答不答随你。
  function announce(item) {
    if (!item || active || expanded || dockDismissed || minimized || seats?.on()) return;
    if (inView(item) || shownInPlace(item) || composingDraft() || busy()) return;
    expanded = true;
    autoExpandedAt = now();
  }
  function setExpanded(next) {
    expanded = next;
    autoExpandedAt = 0;
    dockDismissed = !next;
    render();
  }

  // Esc 先归这里。返回 true = 这一下已经用掉了，别再拿去停回合：展开着的小窗收起来；窗口或小窗刚收起来的
  // 那一秒里又来一下（连按两下）也不算「停止」。
  function escape() {
    if (seats?.on()) return seats.escape();
    if (!expanded || !dock || dock.hidden) return now() - minimizedAt < ESCAPE_SETTLE_MS;
    const inside = panel.contains(doc().activeElement);
    setExpanded(false); minimizedAt = now();
    if (inside) pill.focus();
    return true;
  }

  function openById(id) {
    const item = items.get(String(id || ''));
    if (!item) return;
    if (seats?.on()) { seats.open(item); return; }
    if (dock?.contains(doc().activeElement)) focusTypingBox(doc(), lastTypingTarget);
    minimized = false;
    expanded = false;
    openNow(item);
  }

  // ── 对账：跨会话登记簿 ────────────────────────────────────────────────────────────
  // 正在对账时再叫一次：等同一次的结果，不当成已经对过了。
  function reconcile() { return reconciling || (reconciling = reconcileOnce().finally(() => { reconciling = null; })); }
  async function reconcileOnce() {
    if (!api) return;
    // 页面在后台就先不拉,但【照样排下一拍】—— 修前这里直接 return,切走一次对账链就断了。
    try { if (doc().hidden) { scheduleReconcile(); return; } } catch { /* ignore */ }
    lastReconcileAt = now();
    try {
      const missing = new Set(items.keys());   // Live prompts arriving during the fetch are outside this snapshot.
      const all = seats?.on(), reported = new Set(all ? seats.reported?.() : []), { pending, complete } = await readPending(api, all);
      for (const iv of pending) {
        const id = String(iv?.id || ''), listed = reported.delete(id), current = items.get(id);
        // Model choices and saved proposals can still be decided without a live handler.
        if (all && iv?.deliverable === false && iv.choose !== 'model' && ['question', 'permission', 'plan'].includes(iv.type)) {
          if (complete && !settled.has(id) && (current ? missing.has(id) : listed)) settle(id, true);
          continue;
        }
        if (!id || (iv.type !== 'permission' && iv.type !== 'question')) continue;
        missing.delete(id);
        if (current) { if (refreshPrompt(current, iv, now(), true)) render(); continue; }
        if (iv.deliverable === false || settled.has(id)) continue;   // 送不到（回合已经没了）：弹出来也按不动
        const raw = registerItem(iv, now());
        if (!autoAnswer(raw)) offer(raw);   // 说过「不再问我」的，从登记簿里来的也一样不问
      }
      if (!complete) return;
      for (const id of reported) if (!items.has(id) && !settled.has(id)) settle(id);   // a visit can see a request that ended in another window before the first read
      for (const id of missing) {
        const item = items.get(id);
        if (!item || now() - item.addedAt < RECONCILE_GRACE_MS) continue;
        settle(id);
      }
    } catch { /* 对账是兜底，拿不到就等下一拍 */ }
    finally { scheduleReconcile(); }
  }
  function scheduleReconcile() {
    clearTimeout(reconcileTimer);
    reconcileTimer = setTimeout(reconcile, items.size ? RECONCILE_BUSY_MS : RECONCILE_IDLE_MS);
  }

  // ── 计时 ─────────────────────────────────────────────────────────────────────────
  function ensureTicker() {
    if (ticker) return;
    ticker = setInterval(() => {
      if (!items.size) { clearInterval(ticker); ticker = null; return; }
      autoMinimize();
      pump();
      render();
    }, 1000);
  }

  // ── 右下角小窗 ───────────────────────────────────────────────────────────────────
  function ensureDock() {
    if (dock) return;
    const d = doc();
    dock = el('div', 'prompt-dock');
    dock.id = 'promptDock';
    dock.setAttribute('role', 'region');
    dock.setAttribute('aria-label', t('promptQueue.dock.title'));
    pill = el('button', 'prompt-dock-pill');
    pill.type = 'button';
    pill.setAttribute('aria-expanded', 'false');
    const dot = el('span', 'pd-dot'); dot.setAttribute('aria-hidden', 'true');
    countEl = el('b', 'pd-count', '0');
    longestEl = el('span', 'pd-longest', '');
    labelEl = el('span', 'pd-label', t('promptQueue.dock.label'));
    pill.append(dot, labelEl, countEl, longestEl);
    pill.onclick = () => setExpanded(!expanded);
    panel = el('div', 'prompt-dock-panel');
    panel.hidden = true;
    const head = el('div', 'pd-head');
    headTitle = el('span', 'pd-head-title', t('promptQueue.dock.title'));
    head.append(headTitle);
    const collapse = el('button', 'pd-collapse', t('promptQueue.dock.collapse'));
    collapse.type = 'button';
    collapse.onclick = () => { setExpanded(false); try { pill.focus(); } catch { /* ignore */ } };
    head.append(collapse);
    collapseBtn = collapse;
    moreBtn = el('button', 'pd-new', '');
    moreBtn.type = 'button';
    moreBtn.hidden = true;
    moreBtn.onclick = () => { structureSig = ''; render(); };
    head.insertBefore?.(moreBtn, collapse);
    dock.onpointerleave = () => { if (held) render(); };
    dock.onfocusout = () => { if (held) setTimeout(render, 0); };
    list = el('div', 'pd-list');
    panel.append(head, list);
    dock.append(panel, pill);
    d.body.appendChild(dock);
  }

  // 小窗是首次用到时建的，换了语言要跟着换字（修前英文界面里一直是「等你处理」）。
  let labelled = '';
  function relabel() {
    const title = t('promptQueue.dock.title');
    if (labelled === title) return;
    if (labelled) structureSig = '';   // 行里的「允许／拒绝」也要重画
    labelled = title;
    dock.setAttribute('aria-label', title);
    labelEl.textContent = t('promptQueue.dock.label');
    headTitle.textContent = title;
    collapseBtn.textContent = t('promptQueue.dock.collapse');
  }

  // 有可见的输入框就浮到它上沿之上;没有(设置页、管家视角之外的别的视图)就贴底。
  // 只写一个 CSS 变量,安静卡与 toast 在小窗露着时跟着它让位。
  function placeAboveComposer() {
    const bottom = composerClearance(doc(), globalThis.innerHeight);
    const value = bottom ? bottom + 'px' : '';
    if (doc().body.style.getPropertyValue('--prompt-dock-bottom') !== value) {
      if (value) doc().body.style.setProperty('--prompt-dock-bottom', value);
      else doc().body.style.removeProperty('--prompt-dock-bottom');
    }
  }

  function pulse() {
    if (!dock) return;
    dock.classList.remove('pd-pulse');
    void dock.offsetWidth;   // 重启动画
    dock.classList.add('pd-pulse');
  }

  function itemSummary(item) {
    if (item.type === 'question') {
      const qs = Array.isArray(item.payload.questions) ? item.payload.questions : [];
      const first = qs[0] || {};
      return String(namedQuestion(first) || t('promptQueue.row.questionFallback')).replace(/\s+/g, ' ').slice(0, 60);
    }
    return (describe(item) || {}).text || humanizeToolName(item.payload.toolName || '');
  }
  // 小窗里就地答的那一排。命令太长、参数看不全的不给「允许」，先点开看。
  function rowActions(item) {
    const bar = el('div', 'pd-actions');
    const add = (key, cls, run) => {
      const button = el('button', cls, t(key));
      button.type = 'button';
      button.dataset.focusKey = item.id + ':' + key;
      button.onclick = run;
      bar.append(button);
      return button;
    };
    if (item.type === 'question') { add('promptQueue.row.answer', 'pd-allow', () => openById(item.id)); return bar; }
    const decide = async (behavior, event) => {
      if (!press.accepts(item.id, event) || !items.has(item.id)) return;
      for (const button of bar.children) button.disabled = true;
      let ok = false;
      try { ok = await decideItem(item, behavior); } catch { ok = false; }
      if (!ok) for (const button of bar.children) button.disabled = false;
    };
    if ((describe(item) || {}).complete) press.watch(add('permission.allow', 'pd-allow', event => decide('allow', event)), item.id);
    press.watch(add('permission.deny', 'pd-deny', event => decide('deny', event)), item.id);
    add('promptQueue.row.details', 'pd-more', () => openById(item.id));
    return bar;
  }

  function timeText(item, nowMs) {
    const waited = t('promptQueue.row.waited', { time: formatDuration(nowMs - item.requestedAt) });
    if (!(item.deadlineAt > 0)) return waited;
    const remain = item.deadlineAt - nowMs;
    const tail = remain > 0 ? t('promptQueue.row.remain', { time: formatDuration(remain) }) : t('promptQueue.row.expiring');
    return `${waited} · ${tail}`;
  }

  function buildStructure(groups) {
    const active = doc().activeElement, inside = !!active && list.contains(active), focusKey = active?.dataset?.focusKey;
    const at = [...timeCells.values()].findIndex(cell => cell.row === active || cell.actions?.contains(active));
    list.textContent = '';
    timeCells.clear();
    for (const group of groups) {
      const section = el('section', 'pd-group');
      const gh = el('div', 'pd-group-head');
      gh.append(el('span', 'pd-group-title', sessionTitle(group.sessionId) || group.rows[0].title || t('promptQueue.thread.unknown')),
        el('span', 'pd-group-count', String(group.rows.length)));
      section.append(gh);
      for (const item of group.rows) {
        const view = item.type === 'permission' ? describe(item) || {} : {};
        const row = el('button', `pd-row pd-${item.type}`);
        row.type = 'button';
        row.dataset.interventionId = item.id;
        row.dataset.focusKey = item.id;
        const kind = el('span', 'pd-kind', t(item.type === 'question' ? 'promptQueue.row.question' : 'promptQueue.row.permission'));
        const main = el('span', 'pd-row-main');
        const time = el('span', 'pd-time', '');
        const note = [view.note, view.warning ? '⚠ ' + view.warning : ''].filter(Boolean).join(' · ');
        appendRowText(main, itemSummary(item), view, el);
        if (note) main.append(el('span', 'pd-note', note));
        main.append(time);
        row.append(kind, main);
        row.onclick = () => openById(item.id);
        section.append(row);
        const actions = typeof decideItem === 'function' ? rowActions(item) : null;
        if (actions) section.append(actions);
        timeCells.set(item.id, { row, time, actions });
      }
      for (const cand of bulkAllowCandidates(group.rows, describe)) {
        const bulk = el('button', 'pd-bulk', t('promptQueue.group.allowTool', { tool: humanizeToolName(cand.tool), count: cand.items.length }));
        bulk.type = 'button';
        bulk.dataset.focusKey = JSON.stringify([group.sessionId, cand.tool, 'bulk']);
        if (!isToolProxy(cand.tool)) bulk.title = t('promptQueue.group.allowToolHint', { count: cand.items.length });   // 代叫的只放行眼前这几条，下一次照问：不说「不再问你」
        press.watch(bulk, bulk.dataset.focusKey);
        bulk.onclick = async event => {
          const live = cand.items.filter(i => items.has(i.id));
          if (!live.length || !press.accepts(bulk.dataset.focusKey, event)) return;
          bulk.disabled = true;
          try {
            const okIds = await allowToolForThread(group.sessionId, cand.tool, live.map(i => i.payload));
            // 只对成功(或已了结)的那几条出队;请求失败的留在队里、按钮恢复,可以再点或逐条处理。
            // 回调没返回清单(老形状)就按全部成功算,与修前一致。
            const done = Array.isArray(okIds) ? new Set(okIds.map(String)) : null;
            for (const i of live) if (!done || done.has(i.id)) settle(i.id);
            if (done && done.size < live.length) bulk.disabled = false;
          } catch { bulk.disabled = false; }
        };
        section.append(bulk);
      }
      list.append(section);
    }
    if (!inside) return;
    // 焦点那一条已经在别处了结：落到下一条的那一行上（回车只是打开看），绝不落到下一条的「允许」上。
    const same = focusKey && [...list.querySelectorAll('button:not([disabled])')].find(node => node.dataset.focusKey === focusKey);
    const rows = [...list.querySelectorAll('.pd-row')];
    (same || rows[Math.min(Math.max(0, at), rows.length - 1)] || pill)?.focus?.({ preventScroll: true });
  }

  // 名单变了而手还在这里：原来的行一格不动，了结的那一行留着空位，新来的只在标题上报个数。
  function handHere() {
    try { return panel.matches(':hover') || panel.contains(doc().activeElement); } catch { return false; }
  }
  // 焦点所在的那一行刚了结：焦点得有地方去，照常重排（那一下的误按由 press 挡住）。
  function focusLeftWithRow() {
    try {
      const at = doc().activeElement;
      return !panel.matches(':hover') && [...timeCells].some(([id, cell]) => !items.has(id) && (cell.row === at || cell.actions?.contains(at)));
    } catch { return false; }
  }
  function holdStructure(ord) {
    held = true;
    for (const [id, cell] of timeCells) {
      if (items.has(id) || cell.gone) continue;
      cell.gone = true;
      cell.row.classList.add('pd-gone');
      cell.row.disabled = true;
      cell.time.textContent = t('promptQueue.row.settled');
      for (const button of cell.actions?.children || []) button.disabled = true;
    }
    const fresh = ord.filter(item => !timeCells.has(item.id)).length;
    moreBtn.hidden = !fresh;
    moreBtn.textContent = fresh ? t('promptQueue.dock.new', { count: fresh }) : '';
  }
  // 刚换过的那一小会儿按钮是淡的，按了不算；到点自己恢复。
  function showSettling() {
    press.changed();
    list.dataset && (list.dataset.settling = '1');
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { if (list.dataset) delete list.dataset.settling; }, 600);
    settleTimer?.unref?.();
  }

  // 此刻摆在用户面前的那几条所属的线程：开着的那一个弹窗；小窗展开时列表里的全部。
  function viewingSessionIds() {
    if (seats?.on()) return seats.viewing();
    const ids = new Set();
    if (active) { const item = items.get(active.id); if (item) ids.add(item.sessionId); }
    if (expanded && !active) for (const item of items.values()) ids.add(item.sessionId);
    return [...ids];
  }
  let viewSig = '';
  function notifyView() {
    const sig = viewingSessionIds().sort().join(',');
    if (sig === viewSig) return;
    viewSig = sig;
    try { onViewChange(); } catch { /* 旁路 */ }
  }

  function render() {
    const seated = seats?.on() === true;
    if (seated && active) minimizeActive(false);   // the look was changed while a window stood open
    seats?.paint(seated ? ordered() : []);
    if (autoExpandedAt && items.size && [...items.values()].every(item => shownInPlace(item))) { autoExpandedAt = 0; expanded = false; }   // 右栏已经就地摆着同一条：自己展开的那份让位
    notifyView();   // render 是开／关／展开／收起／进出各条路径都会过的那一处
    const show = !seated && items.size > 0 && !active && DOCK_SHELL_MODES.includes(shellMode());
    if (!show) {
      if (!items.size && dock?.contains(doc().activeElement)) doc().querySelector('#promptInput')?.focus();
      if (dock) { dock.hidden = true; doc().body.classList.remove('has-prompt-dock'); }
      structureSig = '';
      held = false;
      return;
    }
    ensureDock();
    relabel();
    dock.hidden = false;
    doc().body.classList.add('has-prompt-dock');
    if (!(expanded && held)) placeAboveComposer();
    const nowMs = now();
    const ord = ordered();
    const groups = groupQueue(ord);
    countEl.textContent = String(items.size);
    const oldest = Math.min(...ord.map(i => i.requestedAt));
    longestEl.textContent = t('promptQueue.dock.longest', { time: formatDuration(nowMs - oldest) });
    const anyUrgent = ord.some(i => i.deadlineAt > 0 && i.deadlineAt - nowMs <= URGENT_MS);
    dock.classList.toggle('pd-urgent', anyUrgent);
    pill.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    pill.setAttribute('aria-label', t('promptQueue.dock.pillLabel', { count: items.size }));
    panel.hidden = !expanded;
    if (!expanded) { structureSig = ''; held = false; return; }
    const sig = groups.map(g => g.sessionId + ':' + g.rows.map(r => r.id + ':' + Number(!!r.payload.displayTarget) + Number(!!r.payload.fileImpact)).join(',')).join('|');
    if (sig !== structureSig) {
      if (structureSig && timeCells.size && handHere() && !focusLeftWithRow()) holdStructure(ord);
      else { structureSig = sig; held = false; moreBtn.hidden = true; buildStructure(groups); showSettling(); }
    } else if (held) { held = false; moreBtn.hidden = true; }
    for (const item of ord) {
      const cell = timeCells.get(item.id);
      if (!cell) continue;
      cell.time.textContent = timeText(item, nowMs);
      cell.row.classList.toggle('pd-warn', item.deadlineAt > 0 && item.deadlineAt - nowMs <= URGENT_MS);
    }
  }

  function start() {
    reconcile();
    // 135c 同一处发现:页面在后台时对账只排不拉,切回前台立刻对一次,别让等你的那条再晚 5～15 s 露面。
    try { doc().addEventListener('visibilitychange', () => { try { if (!doc().hidden) kick(); } catch { /* ignore */ } }); } catch { /* ignore */ }
  }
  // 推送来了(有线程在等你 / 线程状态变了)就尽快对一次账,不必等 5／15 s 的轮询 —— 真机验证:
  // 后台线程的申请只靠空闲轮询要 ~17 s 才露面,而默认 120 s 就自动拒绝。250 ms 合并一串连发的帧。
  // 真机量过:回合跑起来时 thread.state 一秒好几帧,不设下限会把对账打成每秒数发。两次对账至少隔 1 s。
  let kickTimer = null;
  function kick() {
    clearTimeout(kickTimer);
    const wait = Math.max(250, MIN_RECONCILE_GAP_MS - (now() - lastReconcileAt));
    kickTimer = setTimeout(() => { clearTimeout(reconcileTimer); reconcile(); }, wait);
  }
  function bindEventStream(eventStream) {
    if (!eventStream || typeof eventStream.on !== 'function') return false;
    for (const name of ['thread.needs_you', 'thread.state']) {
      try { eventStream.on(name, kick); } catch { /* 推送是旁路,轮询兜底 */ }
    }
    return true;
  }

  return Object.freeze({
    // 一行的说法变了（问到了线程的文件夹）：手不在这儿就重画。
    refresh: () => { if (seats?.on()) { render(); return; } if (!dock || dock.hidden || !expanded || handHere()) return; structureSig = ''; render(); }, redraw: render,
    offer, settle, isSettled, has, openById, minimizeActive, escape, reconcile, start, kick, bindEventStream,
    size: () => items.size, unavailable: id => settled.get(id) === true,
    list: () => ordered(),
    queuedBehind: () => Math.max(0, items.size - (active ? 1 : 0)),
    activeId: () => (active ? active.id : ''),
    viewingSessionIds,
    queuedSessionIds: () => [...new Set([...items.values()].map(item => item.sessionId))],
    timeText: id => { const item = items.get(String(id || '')); return item ? timeText(item, now()) : ''; },
  });
}
