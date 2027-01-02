'use strict';

import { authHeaders, readNdjsonStream } from './net.js';
import { apiErrorInfo } from './net.js';   // 117 走查：解开 api() 抛出的 JSON 信封（单独一行，J2 锁钉住上一行原样）
// 117j copy-P1-1：工具的人话表。前端【只有这一份】（行动流水与 ※ 浮层共用）。117n-M1 重钉：
// 原来从 steward-settings.js 复用，现在改从 steward-chips.js（它是本波把这张纯常量表搬去的
// 零 import 叶子）——settings.js 接下来要反过来 import 本文件的 stewardErrorText 等函数，
// 不先切断「conversation → settings」这条边就会造出循环 import。表本身一个字没变。
import { STEWARD_TOOL_LABEL_KEYS, permissionLabelKey, resolveEngineRoute, judgesItself, stewardReadableContent, stewardSayFromPartial } from './steward-chips.js';
// 117n-M1：DOM 基础件 doc/byId/el/button 也从 steward-chips.js 复用（六个消费方零本地重复定义）。
import { stewardEscapeStack, doc, byId, el, button, writeNote } from './steward-chips.js';   // 117j UX-F4：※ 浮层与头像菜单进 Esc 栈；33 号文 §4：note 写手也只有那一条
// 32 号文 §4（M2）：※ 浮层与头像菜单的开合（Esc／点外／焦点归还锚点／同一时刻只允许一个浮层）交给
// 两壳共用的浮层原语。它住在 js/popover.js，本模块只取那一套【开合】，把 3.0 自己的 .steward-why-pop
// 与 .steward-menu 经 opts.layer 交给它 —— 容器、类名、role、[hidden] 与挂点一个字不改。
import { popover, closePopover, popoverAnchor } from './popover.js';
// F5b 撤回三态：到期那枚「⇄」与落定那枚「✓」都从【全仓唯一那张】图标词汇表取。F5a 立的规矩是
// 「SVG 路径只许住在 icons.js」——所以本文件一条 path 都不写，只按名字取件（steward-board /
// steward-drawer / steward-settings 三个消费方走的也是这条 import，不是第二份路径常量）。
import { icon } from './icons.js';
import { createOlderTalk } from './steward-older.js';
import { answeredBefore, awayReport, feedPlace, rowsOfPage, visitRows, watchStewardHere } from './steward-away.js';   // 170-7 / 170-9：你不在的时候、看更早的、你在不在、你回来以后在这一页做过的
import { isNextLook, LOOK_EVENT } from './look.js';
import { chosenSoFar, chosenUntil } from './beside.js';
import { presentReturn, refreshReturn, returnInUse } from './look-return.js';
import { attachStewardDeliveryPanel, invalidateStewardDeliveryPanels } from './steward-delivery.js';
// 33 号文 §4：stewardShortTitle 与 STEWARD_TITLE_MAX 搬去 util.js（无状态格式化叶子）—— 两个壳
// 共用同一份截短口径，且 2.0 侧不必为了一个纯字符串函数 import 本模块（1481 行）。函数体逐字未改。
import { stewardShortTitle, keepEndInView, stewardChatProviders, stewardModelTarget, toastKeptCopies, CONFIG_CHANGED_EVENT } from './util.js';
// 121-K6b（34 号文 §13.3 ①）：新任务的验收里程碑生产者。全仓只有这一份（thread-facts.js 是纯函数
// 叶子，零 DOM 零 fetch），本文件只在「这一回合真开出了一条新线程」那一刻调它一次。
import { fmtWallDay } from './util.js';   // 170-6：「说好的事」的日子不带时区
import { dispatchAcceptanceMilestones, focusThreadFor, threadShownTitle } from './thread-facts.js';   // 124 还债④：焦点线程的判据与看板同一份（§8.5 ④）
import { stewardWaitText } from './thread-facts.js';   // W2-F5：等待原因本地化（单开一行：上一行被 J2 类静态锁逐字钉着）
// 107-S1 ④（46 号文 §5 ⑦b H1）：管家给的 confirm 族按钮（改设置／改技能／给线程开桌面）在 POST 之前
// 必须先得到用户明确的「是」。确认件走全仓那一份 confirmDanger（背影／Tab 焦点陷阱／焦点归还／Esc／
// 点背影都在它里面，33 号文 §4 的「四套收一套」），本文件不自己搭第二个模态。
import { confirmDanger } from './confirm-panel.js';
import { privacyFailure } from './privacy-failure.js';
import { apiErrorCopyKey, apiErrorSentence, isForeignChinese, isForeignEnglish, looksLikeRawPayload, WITH_DETAIL } from './api-error-i18n.js';   // 填的值不合规矩时的那句人话，与答题窗口同一份
import { serviceName } from './model-catalog.js';
import { namedProviderId, splitTurnFailure, turnErrorView, turnSentence } from './turn-error.js';   // 服务商报错的人话，与工作台同一份
import { isProviderApiStyle, providerApiStyleMeta } from './provider-api-styles.js';
import { appendMemoryReceipt, appendSettingsReceipt, settingsReceiptOf, settingsReceiptText, refreshSettingsAfterReceipt } from './steward-settings-receipt.js';
import { createHandoffRecoveryStore } from './steward-handoff-recovery.js';
import { drawQuietRound, saidNothing } from './steward-quiet-line.js';   // 170-8：什么都没发生的定时巡检，连着几次只画一行灰字
import { settingsChoose } from './model-choice.js';   // 主端点是「还没选模型」还是命令行引擎
import { stewardExemptCategoryLabel } from './permission-summary.js';
import { setComposerDisabled, reportMaintenanceFailure } from './work-data-maintenance-gate.js';   // 151 阶段 1E：管家输入框接维护闸门

// 第117波 117c：管家对话区（27 号文 §8.4「话＋一行按钮」／§8.9「空状态与首次／每次打开」）。
//
// 这一层只有两种气泡：用户的话、管家的话。**没有卡片盒子**——依据、影响范围、来源全部收进句尾的
// 「※」浮层；默认不展示思维链与工具调用（头像菜单里的「细节」开关才展开本回合工具轨迹，状态记在
// 本机 localStorage，不同步服务端）。管家的话后面【可选】跟一行按钮（≤3 个，主动作只有一个）。
//
// 边界：
//   · 零 innerHTML／insertAdjacentHTML／document.write —— 全部 createElement + textContent；
//   · 后端零改动。到访、历史、递话、撤回全部走 116 已有的路由（/api/steward/{visit,message,act}、
//     /api/sessions/steward、/api/stop、/api/session/rewind）；
//   · 界面不出现「速问」「不立单」「已切到档位」这类系统标签（§8.1 原则 7，静态锁看住）；
//   · 本模块只在管家模式下活动：唯一的后台活动是本模块自己的撤回倒计时（一处 setInterval，见
//     startUndoCountdown/stopUndoCountdown），它只在【一次真实递话之后】起，10 秒到点自己清干净，
//     离开管家壳时 resetConversation() 也会清。117b 的 steward-shell.js 因此仍然「全文件恰好一处
//     setInterval」（C2a 原样通过）。
//
// 为什么 fetch 直调而不是注入的 api()：/api/steward/message 回的是 NDJSON 流（与 /api/chat/stream
// 同形），api() 一次性 res.json() 吃不下流。读流骨架（decoder + 按行切 + 末尾残行补发）自 33 号文 §4
// 起与 2.0 同宗同源：唯一一份在 net.js 的 readNdjsonStream（这里 import 它，不再「照抄」一份）。
// 鉴权头同样复用 net.js 的 authHeaders()，不另起一套 token 读取。

// 与后端 13m 的 STEWARD_ACTS_MAX 同一个数。121-K6b 曾把渲染层单独收到 2、后端仍给 3：多出来的那一枚被悄悄切掉，
// 管家话里说的按钮屏上没有（2026-12-22 用户报「按钮跟说的不对，按钮多的时候尤其」）。现在一枚都不丢，按线程分组画。
export const STEWARD_ACTS_MAX = 6;
// 一枚按钮为什么还要用户点：后端 act.need（被挡下来的原因码）→ 一句话。表外的一律说「点一下才生效」。
const STEWARD_ACT_NEEDS = Object.freeze({
  confirm_required: 'stewardShell.acts.need.confirm_required', self_serve_off: 'stewardShell.acts.need.self_serve_off',
  target_permission: 'stewardShell.acts.need.target_permission', permission_mode: 'stewardShell.acts.need.permission_mode',
  steward_turn_tainted: 'stewardShell.acts.need.steward_turn_tainted', target_stopped: 'stewardShell.acts.need.target_stopped', agreed_hold: 'stewardShell.acts.need.agreed_hold', agreed_unread: 'stewardShell.acts.need.agreed_unread', agreed_wish: 'stewardShell.acts.need.agreed_wish', agreed_step: 'stewardShell.acts.need.agreed_step',
  not_handed_over: 'stewardShell.acts.need.not_handed_over', no_basis: 'stewardShell.acts.need.no_basis',
  note_not_from_user: 'stewardShell.acts.need.note_not_from_user', check_unanswered: 'stewardShell.acts.need.check_unanswered',
  persons_own: 'stewardShell.acts.need.persons_own', shown_in_part: 'stewardShell.acts.need.shown_in_part', changed_meanwhile: 'stewardShell.acts.need.changed_meanwhile',
});
// 服务端起的说法只有中文。页面是别的语言时，这里按工具与参数另说；模型自己写在按钮上的话不动。
const STEWARD_ACT_NAMES = Object.freeze({
  allow: 'stewardShell.acts.name.allow', deny: 'stewardShell.acts.name.deny', approve: 'stewardShell.acts.name.approve', reject: 'stewardShell.acts.name.reject', answer: 'stewardShell.acts.name.answer',
  pause: 'stewardShell.acts.name.pause', resume: 'stewardShell.acts.name.resume', stop: 'stewardShell.acts.name.stop', retry_node: 'stewardShell.acts.name.retry', steer_node: 'stewardShell.acts.name.steer',
  steward_thread_new: 'stewardShell.acts.name.threadNew', steward_thread_continue: 'stewardShell.acts.name.threadContinue', steward_thread_rename: 'stewardShell.acts.name.threadRename',
  steward_thread_workspace: 'stewardShell.acts.name.threadWorkspace', steward_thread_prioritize: 'stewardShell.acts.name.threadPrioritize', steward_thread_stop: 'stewardShell.acts.name.threadStop',
  steward_thread_note: 'stewardShell.acts.name.threadNote', steward_thread_permission: 'stewardShell.acts.name.threadPermission', steward_quick_ask: 'stewardShell.acts.name.quickAsk',
  steward_memory_write: 'stewardShell.acts.name.memoryWrite', steward_memory_veto: 'stewardShell.acts.name.memoryVeto', steward_thread_memory_set: 'stewardShell.acts.name.threadMemory', steward_agreement: 'stewardShell.acts.name.agreement', steward_config_set: 'stewardShell.acts.name.configSet', steward_skill_toggle: 'stewardShell.acts.name.skillToggle',
  steward_schedule_create: 'stewardShell.acts.name.scheduleCreate', steward_schedule_pause: 'stewardShell.acts.name.schedulePause', steward_schedule_resume: 'stewardShell.acts.name.scheduleResume',
  steward_schedule_run_now: 'stewardShell.acts.name.scheduleRunNow', steward_schedule_delete: 'stewardShell.acts.name.scheduleDelete',
});
const STEWARD_SWITCH_NAMES = Object.freeze({ schedulerEnabledV1: 'stewardShell.acts.switch.scheduler', stewardEnabledV1: 'stewardShell.acts.switch.steward', semanticRetrievalV1: 'stewardShell.acts.switch.semantic', bridgeExternalToolsToProvider: 'stewardShell.acts.switch.connectors' });
const HAN = /\p{Script=Han}/u, speaksPage = (text, t) => !HAN.test(text) || HAN.test(t('stewardShell.chat.errNoReason'));
// 改线程权限的那几枚：服务端给的是中文，这里按真正要执行的参数写成界面的语言。认不出就用服务端那句。
function permissionActText(act, state, t) {
  const args = act && act.tool === 'steward_thread_permission' && act.args ? act.args : null, caps = (args && args.capabilities) || {};
  if (!args) return null;
  const id = args.sessionId || act.sessionId;
  const target = id && (state?.currentSession?.id === id ? state.currentSession : state?.sessions?.find(row => row.id === id));
  const route = target?.engineRoute && resolveEngineRoute(target, state.config);
  const mode = args.permissionMode ? permissionLabelKey(args.permissionMode === 'bypassPermissions' ? 'bypass' : args.permissionMode, route) : '';
  if (args.permissionMode && !mode) return null;
  const words = { mode: mode ? t(mode) : '', title: String(act.about || '') }, rows = [];   // 每行 [按钮上的说法, 确认面板里的说法]
  if (caps.watch === true) rows.push([t('stewardShell.acts.permission.watch'), t('stewardShell.acts.permission.watchLine')]);
  if (caps.watch === false) rows.push([t('stewardShell.acts.permission.unwatch'), t('stewardShell.acts.permission.unwatchLine')]);
  if (caps.desktop === true) rows.push([t('stewardShell.acts.permission.desktop'), t('stewardShell.acts.permission.desktopLine')]);
  if (mode) rows.push([t('stewardShell.acts.permission.mode', words), t('stewardShell.acts.permission.modeLine', words)]);
  if (!rows.length) return null;
  const items = rows.map(row => row[1]);
  if (words.title) items.unshift(t('stewardShell.acts.permission.task', words));
  if (args.permissionMode === 'auto') {
    if (!route || route.engine === 'openai') items.push(t('stewardShell.permission.auto.hint'));
    if (!route || judgesItself('auto', route)) items.push(t('look.rights.auto.self.what'));
  }
  if (['bypass', 'bypassPermissions'].includes(args.permissionMode)) items.push(t('stewardShell.permission.bypassConfirm2'));
  return { label: rows[0][0], items };
}

// 改设置的按钮与确认清单：值是服务端遮过密钥的那一份（confirmRows，13o）。
function settingActText(act, t) {
  const rows = act && act.tool === 'steward_config_set' && Array.isArray(act.confirmRows) ? act.confirmRows : [];
  if (!rows.length || speaksPage([act.label, ...(act.confirmItems || [])].join(' '), t)) return null;
  const line = row => `${row.key} = ${row.value || t('settingsReceipt.unset')}`;
  const plain = row => (typeof row.on === 'boolean' && STEWARD_SWITCH_NAMES[row.key] ? t(row.on ? 'stewardShell.acts.switchOn' : 'stewardShell.acts.switchOff', { name: t(STEWARD_SWITCH_NAMES[row.key]) }) : '');
  const first = rows.find(row => row.main) || rows[0], more = rows.length > 1 ? t('stewardShell.acts.settingMore', { count: rows.length }) : '';
  return { label: (plain(first) || t('stewardShell.acts.setting', { line: line(first) })) + more, items: rows.map(row => (plain(row) ? `${plain(row)} (${line(row)})` : line(row))) };
}

// 放行前逐项列出的那份清单（服务端给）。工具那一行给的是内部名，换成界面别处用的同一个人话名，没有才显示原名。
function decideFields(act, humanizeToolName, t) {
  const rows = act && Array.isArray(act.confirmFields) ? act.confirmFields : [];
  return rows.length ? rows.map(row => row && row.labelKey === 'stewardShell.acts.decideField.tool' ? { ...row, value: humanizeToolName(String(row.value || '')) } : row && /\.memoryField\./.test(row.labelKey) ? { ...row, label: '', ...(row.valueKey ? { value: t(row.valueKey) } : {}) } : row) : null;   // what the program says itself is said in the language of the page; the label of the server is for who reads the act without it
}

// History can include older, unsanitized records. Only show names, never raw endpoint or authentication data.
function receiptName(value, t) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) return '';
  const allowed = /^[\p{L}\p{M}\p{N} ._+()·/-]+(?::[\w.-]+)?$/u;
  const address = /\/\/|^\/|(?:^|\s)(?:www\.|localhost\b|(?:\d{1,3}\.){3}\d{1,3}\b)|\.(?:com|net|org|cn|ai|io|dev|cloud|local|example|invalid)(?:\b|\/)/i;
  const secret = /(?:^|[\s/:(])(?:sk[-_]|gsk_|hf_|pplx-|r8_|gh[pousr]_|github_pat_|AIza|AKIA|eyJ[\w-]+\.|bearer\b|basic\s|authorization\b|api[-_ ]?key\b|token\b|password\b|secret\b)|[a-z0-9]{32,}/i;
  return name.length <= 160 && allowed.test(name) && !address.test(name) && !secret.test(name)
    ? name : t('stewardShell.chat.routeHidden');
}

function switchReason(step, t) {
  const status = step?.status, refusal = step?.reason || (status === 402 ? 'credit' : [401, 403].includes(status) ? 'refused' : '');
  if (!Number.isInteger(status) || status < 400 || status > 599) return t('stewardShell.chat.offlineBackup');
  const reason = refusal === 'credit' ? t('stewardShell.chat.backupCredit')
    : refusal === 'refused' ? t('stewardShell.chat.backupRefused')
    : status === 429 ? t('stewardShell.chat.backupRateLimit')
    : status === 408 || status === 504 ? t('stewardShell.chat.backupTimeout')
    : status >= 500 ? t('stewardShell.chat.backupUnavailable') : '';
  return ['HTTP ' + status, reason].filter(Boolean).join(' ');
}

function appendProviderSwitches(row, reply, t, failed = false) {
  if (!row || !Array.isArray(reply?.switches)) return;
  const protocol = id => isProviderApiStyle(id) ? t(providerApiStyleMeta(id).labelKey) : '';
  const trail = reply.switches.slice(0, 8).map(step => ({
    from: receiptName(step?.from, t), to: receiptName(step?.to, t), model: receiptName(step?.model, t),
    fromProtocol: protocol(step?.fromProtocol), protocol: protocol(step?.protocol), why: switchReason(step, t),
  })).filter(step => step.from && step.to);
  const last = trail.at(-1);
  if (!last) return;
  const box = el('details', 'steward-receipt');
  box.dataset.receipt = 'backup';
  const title = t(failed ? 'stewardShell.chat.triedBackup' : 'stewardShell.chat.usedBackup', { provider: last.to, reason: last.why });
  box.appendChild(el('summary', '', [title, last.model, last.protocol].filter(Boolean).join(' · ')));
  for (const step of trail) {
    const source = [step.from, step.fromProtocol, step.why].filter(Boolean).join(' · ');
    const target = [step.to, step.model, step.protocol].filter(Boolean).join(' · ');
    box.appendChild(el('div', '', source + ' → ' + target));
  }
  row.appendChild(box);
}

function uncertainLaunch(tool, result) {
  return (tool === 'steward_thread_new' || tool === 'steward_quick_ask') && result?.ok === false
    && result.reason === 'launch_unconfirmed' && result.created === true && typeof result.sessionId === 'string' && !!result.sessionId;
}

function recordedLaunch(row) {
  const result = row?.result;
  return STEWARD_THREAD_OPENING_TOOLS.includes(row?.tool) && typeof result?.sessionId === 'string'
    && !!result.sessionId && (result.ok === true || uncertainLaunch(row.tool, result));
}

// 一件被挡下来的事，屏上正好画着它自己的那一枚按钮（同一个工具、同样的参数），就只留按钮：再写一行「没有做，要你点」是自相矛盾。
// 拿不准的两样都留着 —— 挡下来的事一件也不能不说：参数不一样的是另一件；没画出来的（超过六枚、本机记不住按过没有）不算有按钮；
// 「去线程里看」不是它的按钮，那一行换一句话说。press：按下去做的不是它刚才想做的那一步（服务端给的，13o1）。answered：按钮他已经按过、答过了，那一行照实说，不再叫他去点；
// unsure：按过了，可没有等来「办成了」（没办成、没回音、页面当时就关了），那一行不能说成答过了。
const plainArgs = args => { const { userQuote, ...rest } = args || {}; return JSON.stringify(rest, (_, value) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value)); };
export function stewardUnofferedActions(actions, drawn, answered = [], unsure = []) {
  const among = (acts, action) => action?.result?.error === 'propose_required' && action.result.reason !== 'permanently_exempt'
    && acts.some(act => act?.kind === 'tool' && act.tool === action.tool && plainArgs(act.args) === plainArgs(action.result.press || action.args));
  return gatherUnoffered((Array.isArray(actions) ? actions : []).filter(action => !among(drawn, action)).map(action => (among(unsure, action) ? { ...action, answered: 'unsure' } : among(answered, action) ? { ...action, answered: true } : action)));
}
// 4.0: there is room for a few buttons only. Of what he proposed beyond them, three have a line each; the rest are counted in one line that names them.
const UNOFFERED_LINES = 3;
function gatherUnoffered(actions) {
  const waits = actions.filter(action => action?.result?.error === 'propose_required' && !action.answered); if (waits.length <= UNOFFERED_LINES + 1) return actions;
  const rest = new Set(waits.slice(UNOFFERED_LINES));
  return actions.filter(action => !rest.has(action)).concat({ tool: 'more', more: [...rest].map(({ tool, args, label, about }) => ({ tool, args, label, about })), result: { ok: false, error: 'propose_required' } });
}
// Which thread a line speaks of, unless it says so itself; and the line for the rest.
function receiptOfThread(row, text, t) { return row.about && !text.includes(row.about) ? t('stewardShell.chat.actionAbout', { text, about: row.about }) : text; }
function moreReceiptText(rows, t) { return t('stewardShell.chat.actionMore', { count: rows.length, list: rows.map(row => receiptOfThread(row, row.label && speaksPage(row.label, t) ? row.label : actName(row.tool, row.args, t) || row.tool, t)).join(t('stewardShell.chat.actionMoreAnd')) }); }
// 一条回复里真画得出来的那几枚：画按钮的（renderActs）和决定哪几行不写的读同一份。
function actsDrawn(acts, reply, visible = () => true) {
  return (Array.isArray(acts) ? acts : []).filter((act, index) => visible(act, index) && !hasLaunchReceipt(reply, act, index)).slice(0, STEWARD_ACTS_MAX);
}

// 落盘的回复里没有「哪一枚按过」，所以由本机记：回复的时刻 → 已经按过的是第几枚（跟着它收起的另一个答案也算）。记两样：n ＝ 办成了、答过了；
// −1−n ＝ 发出去了，没有等来「办成了」。切一次视角、刷新一次页面，没按过的还在，按过的不回来。记不下来就照旧只画「去看线程」那一类 ——
// 宁可少一枚，也不让同一件事被按出第二遍。
function pressedBook(KEY = 'wcw.stewardPressedActs', REPLIES_MAX = 60) {
  let lost = false;
  function read() {
    if (lost) return null;
    try { return JSON.parse(globalThis.localStorage.getItem(KEY)) || {}; } catch { return null; }
  }
  const of = at => read()?.[at] || [];
  return {
    read,
    done: (at, index) => of(at).includes(index),
    was: (at, index) => of(at).includes(index) || of(at).includes(-1 - index),
    // drawn：第几枚 → 它现在怎样（'open' 还按得动，'done' 办成了，别的都是没有着落）。
    note(at, drawn) {
      const all = at ? read() : null;
      if (!all) return;
      const before = all[at] || [], mine = index => drawn.has(index < 0 ? -1 - index : index);
      all[at] = before.filter(index => !mine(index)).concat([...drawn].filter(([, now]) => now !== 'open').map(([index, now]) => (now === 'done' || before.includes(index) ? index : -1 - index)));
      if (!all[at].length) delete all[at];
      for (const old of Object.keys(all).sort().slice(0, -REPLIES_MAX)) delete all[old];
      try { globalThis.localStorage.setItem(KEY, JSON.stringify(all)); } catch { lost = true; }
    },
  };
}

function launchProposal(act) {
  return act?.kind === 'tool' && (act.tool === 'steward_thread_new' || act.tool === 'steward_quick_ask');
}

// The index belongs to the original reply. Filtering dismissed or already answered proposals must not renumber it.
function hasLaunchReceipt(reply, act, index) {
  return launchProposal(act) && Array.isArray(reply?.actions) && reply.actions.some(row =>
    row?.originIndex === index && row.tool === act.tool && recordedLaunch(row));
}

// The dispatch receipt describes just this request. It never certifies the work in the other thread.
function launchReceiptText(tool, result, t) {
  if (!STEWARD_THREAD_OPENING_TOOLS.includes(tool) || result?.ok !== true) return '';
  const accepted = result.dispatch === 'accepted';
  if (!accepted && tool === 'steward_thread_continue') return '';
  const state = t(accepted ? 'stewardShell.chat.dispatchAccepted' : 'stewardShell.chat.dispatchRecorded');
  const tier = result.tier === 'fast' ? t('stewardShell.chat.dispatchFast')
    : result.tier === 'strong' ? t('stewardShell.chat.dispatchStrong') : '';
  return [actName(tool, null, t), state, tier, receiptName(result.engine?.providerId, t), receiptName(result.engine?.model, t)]
    .filter(Boolean).join(' · ');
}

// 分组：一枚按钮要动的是哪一样东西 —— 线程、某条定时任务、某几项设置、某条记忆。说不出是哪样的（比如记一条新的记忆）各自成组。
function actSubject(act, index) {
  const args = (act && act.args && typeof act.args === 'object') ? act.args : {};
  if (act && act.sessionId && (act.about || act.kind === 'tool')) return 'thread:' + act.sessionId;
  if (!act || act.kind !== 'tool') return '';
  const what = args.id || (args.patch && typeof args.patch === 'object' ? Object.keys(args.patch).sort().join() : '') || args.title;
  return what ? String(act.tool || '').split('_')[1] + ':' + what : 'act:' + index;
}
// 落定：哪几枚互为另一个答案 —— 同一条请求的放行与拒绝（或几个答案）、同一项设置的不同值、同一条线程的同一项（名字、目录、权限）。
// 按下其中一枚，它们一起收起；其余的不受影响。
const ONE_VALUE_TOOLS = ['steward_thread_rename', 'steward_thread_workspace', 'steward_skill_toggle'];
function actChoice(act, index) {
  const args = (act && act.args && typeof act.args === 'object') ? act.args : {}, target = args.sessionId || args.missionId || '';
  if (act.kind === 'tool' && (args.interventionId || (act.tool === 'steward_agreement' && args.id))) return 'ask:' + (args.interventionId || args.id);
  if (act.kind === 'tool' && args.patch && typeof args.patch === 'object') return 'set:' + Object.keys(args.patch).sort().join();
  if (act.tool === 'steward_thread_permission') return 'allow:' + target + ':' + [args.permissionMode ? 'mode' : '', ...Object.keys(args.capabilities || {}).sort()].join();
  if (ONE_VALUE_TOOLS.includes(act.tool)) return act.tool + ':' + target;
  return 'act:' + index;
}

function prepareActConfirmation(act, state, t, humanizeToolName) {
  const fullSchedule = act.tool === 'steward_schedule_create' && act.args?.payload?.kind === 'prompt'
    && !act.args?.target?.steward && ['bypass', 'bypassPermissions'].includes(act.args?.permissionMode);
  if (!fullSchedule) {
    const items = (act.confirmItems?.length && (permissionActText(act, state, t) || settingActText(act, t))?.items) || act.confirmItems;
    return { schedule: null, items, fields: decideFields(act, humanizeToolName, t) };
  }
  // 旧提案也按即将提交的任务快照确认，避免面板打开后更换执行内容。
  const schedule = structuredClone(act);
  const args = schedule.args;
  const items = [
    t('settings.steward.schedule.fullAutoAct'), args.title, args.payload.text,
    JSON.stringify(args.schedule), args.cwd, JSON.stringify(args.target), args.tier,
  ].filter(Boolean).map(String);
  return { schedule, items, fields: decideFields(schedule, humanizeToolName, t) };
}

// 按【真会执行的那一件】起名：只有这两个工具的 args.action 是动作，别的工具里多出来的 action 不算。
function actName(tool, args, t) {
  const key = tool === 'steward_decide' || tool === 'steward_run_action' ? String(args?.action || '') : String(tool || '');
  return Object.hasOwn(STEWARD_ACT_NAMES, key) ? t(STEWARD_ACT_NAMES[key]) : '';
}
// 170-6：改用户定下的事的那一枚（13o1 stewardAgreementActs）：放开线程、拿掉要求，或改到哪一天。
function agreedActText(act, t) {
  if (act.tool === 'steward_agreement' && act.args?.action === 'add') return t('stewardShell.acts.name.agreedNote', { text: act.args.kind === 'hold' ? t('stewardShell.acts.name.agreedNoteHold') : clipped(String(act.args.quote || act.args.text || ''), 24) });
  if (act.tool !== 'steward_agreement' || act.args?.action !== 'end' || !['agreed_hold', 'agreed_wish'].includes(act.need)) return '';
  return act.args.until ? t('stewardShell.acts.name.agreedUntil', { when: fmtWallDay(act.args.until, true) }) : t(act.need === 'agreed_wish' ? 'stewardShell.acts.name.agreedWish' : 'stewardShell.acts.name.agreedHold');
}
// 170-6：清单里记下了、改了日子、收掉了哪一条（13o1 stewardAgreementSays）：线程的名字或那句话、到哪天，和怎么拿掉。
const STEWARD_AGREED_SAYS = Object.freeze({ wish: 'stewardShell.agreed.did.wish', promise: 'stewardShell.agreed.did.promise', open: 'stewardShell.agreed.did.open' });
function agreedReceiptText({ kind, title, text, until, ended }, t) {
  const thread = title || t('stewardShell.agreed.threadGone');
  if (kind === 'hold' && ended) return title ? t('stewardShell.agreed.did.freed', { title }) : t('stewardShell.agreed.did.gone');
  const what = kind === 'hold' ? t('stewardShell.agreed.did.hold', { title: thread }) : t(STEWARD_AGREED_SAYS[kind] || STEWARD_AGREED_SAYS.open, { text: clipped(String(text || ''), 60) });
  return ended ? t('stewardShell.agreed.did.ended', { what }) : t('stewardShell.agreed.did.noted', { what, end: until ? t('stewardShell.agreed.until', { when: fmtWallDay(until) }) : t('stewardShell.agreed.noEnd') });
}
// act.named = 字是服务端起的（13o／13p）。答题的按钮上得有那句答案本身：只写「回答」的两枚分不出来。
function serverActText(act, t) {
  const said = String((act && act.label) || '');
  if (!act || !act.named || speaksPage(said, t)) return said;
  if (act.answer) return clipped(t('stewardShell.acts.answerWith', { answer: act.answerShown || act.answer }), 48);
  if (act.kind === 'open_thread') return t('stewardShell.acts.open');
  if (act.kind === 'dismiss') return t('stewardShell.acts.dismiss');
  return settingActText(act, t)?.label || agreedActText(act, t) || actName(act.tool, act.args, t) || said;
}
const clipped = (text, max) => { const chars = [...text]; return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : text; };
// 回执行的名字。替用户放行危险命令的那一行要说清是哪一类、哪条线程（13q 的那句只有中文）。
function serverReceiptText(row, t) {
  // 4.0: what he did by himself with a free hand (13q STEWARD_HIMSELF_SAY says the same in Chinese).
  if (['allow', 'answer', 'folder'].includes(row.result?.byHimself) && !row.result.exemptDelegation) { const at = row.about || /线程「(.+)」$/.exec(String(row.label || ''))?.[1] || ''; return t(`stewardShell.chat.himself.${row.result.byHimself}${at ? 'For' : ''}`, { title: at }); }
  const kinds = row.tool === 'steward_decide' && Array.isArray(row.result?.exemptDelegation?.categories) ? row.result.exemptDelegation.categories.map(one => stewardExemptCategoryLabel(one, t)) : [];
  if (!kinds.length) return actName(row.tool, row.args, t);
  const title = row.about || /线程「(.+)」$/.exec(String(row.label || ''))?.[1] || '';   // 老回执没有 about，标题写在那句话里
  return t(title ? 'stewardShell.chat.delegatedFor' : 'stewardShell.chat.delegated', { kinds: kinds.join(', '), title });
}
// 117l D3（用户第四轮走查⑥「要能让用户连续发消息」）：管家在跑时用户还能接着说，第二句立刻上屏、
// 标「排队中」、按序发。上限 5 条 —— 再多就不是「连着说两句」而是刷屏，超了在输入框旁如实说一句。
export const STEWARD_SEND_QUEUE_MAX = 5;
export const STEWARD_UNDO_WINDOW_MS = 10000;             // §8.12 第 3 条：10 秒撤回窄窗
// F5b（32 号文 §2.2.2，用户对着「每秒把整段文字换成『撤回 9』『撤回 8』」确认了「对，就是这个」）：
// 剩余时间改画成一圈环，**文字恒是「撤回」**。计时器每秒只写这一个自定义属性（0–1 的比例），
// 环怎么画全在 CSS 里 —— 一个字都不重写，按钮宽度因此不跳。名字在 JS 与 CSS 各出现一次，
// 这里导出成常量，静态锁钉「两边是同一个名字」。
export const STEWARD_UNDO_RING_PROP = '--steward-undo-left';
// 122-L1b（36 号文 §2.13，34 号文 §13.14 遗留②）：管家视角的「开始引导」。
// 现状是「首跑那枚『开始引导』只画在工作台空态」，而新装默认落【管家视角】—— 新用户于是只能
// 齿轮 → 帮助 → 重新打开引导才找得到它。这枚 act 的 kind 只在前端流通（后端 13h 不认识它，
// 见 runAct 里那一段头注），文案复用既有的 onboarding.wizard.start，不新起 i18n 键。
export const STEWARD_ONBOARDING_ACT = 'onboarding';
// 「向导还没走完」的判据：只看 config.onboarding 这条记录本身（形状由 01-config 洗净：
// {completedAt, version, skipped}，没走过就是 null）。**不用** onboarding-wizard.js 的
// shouldShowOnboarding —— 那一个还要求「零线程且零工作区」，是给自动弹窗用的更严的门；
// 这里是一枚用户自己点的入口，只要没配完就该在。
export function stewardOnboardingPending(config) {
  const record = config && typeof config === 'object' ? config.onboarding : null;
  if (!record || typeof record !== 'object') return true;
  if (record.completedAt) return false;
  return record.skipped !== true;
}
function stewardChatService(provider) {
  return typeof provider.id === 'string' && provider.id && provider.id !== 'claude-cli' && !provider.id.startsWith('toolbox-')
    && provider.enabled !== false && (!provider.type || String(provider.type).startsWith('openai'));
}

// 只认已选的主端点。即使备选可用，仍等用户主动确认改用哪一组才放开输入框。
export function stewardEngineReady(config) {
  const cfg = config && typeof config === 'object' ? config : {};
  const id = String(cfg.stewardProviderId || '').trim() || String(cfg.activeProvider || '').trim();
  return stewardChatProviders(cfg).some(p => p.id === id && stewardChatService(p) && !stewardModelTarget(p, cfg.stewardModel).nonChat);
}

// 同设置页的备选顺序和默认模型规则。只读已保存的配置，不探测端点，也不借用失效主端点的模型。
function stewardEngineOffer(config) {
  const providers = stewardChatProviders(config).filter(p => stewardChatService(p) && String(p.baseUrl || '').trim());
  const slots = Array.isArray(config?.stewardFallbacksV1) ? config.stewardFallbacksV1.slice(0, 8) : [];
  const backup = slots.length > 0;
  const choices = backup ? slots : providers.map(p => ({ providerId: p.id }));
  for (const slot of choices) {
    const provider = providers.find(p => p.id === slot?.providerId);
    if (!provider || (backup && provider.type !== 'openai-compat')) continue;
    const { model, nonChat } = stewardModelTarget(provider, slot.model);
    if (!model || nonChat) continue;
    const { id, label, baseUrl } = provider;
    return { id, label, model, baseUrl, backup };
  }
  return null;
}

function stewardEngineButton({ candidate, state, t, actsRow, setStewardProvider, showActProblem, settleRow, retry }) {
  const id = receiptName(candidate.id, t);
  const name = receiptName(candidate.label, t);
  const provider = name && name !== id ? name + ' (' + id + ')' : id;
  const model = receiptName(candidate.model, t);
  const label = candidate.backup ? t('stewardShell.chat.useBackup', { provider, model })
    : t('stewardShell.chat.useProvider', { provider: id });
  const use = button('steward-act', label, async () => {
    if (use.disabled) return;
    if (JSON.stringify(candidate) !== JSON.stringify(stewardEngineOffer(state.config))) {
      showActProblem(actsRow, t('stewardShell.chat.offerChanged'));
      return;
    }
    use.disabled = true;
    let saved = false;
    try {
      saved = await setStewardProvider?.(candidate.id, candidate.backup ? candidate.model : '');
    } catch { /* 不把配置错误原文带进对话。 */ }
    if (!saved) {
      showActProblem(actsRow, t('stewardShell.chat.offerSaveFailed'));
      use.disabled = false;
      return;
    }
    actsRow.parentNode?.querySelector('.steward-act-problem')?.remove();
    const chosen = candidate.backup ? provider + ' · ' + model : id;
    settleRow(actsRow, t('stewardShell.chat.providerSwitched', { provider: chosen }));
    if (typeof retry === 'function') await retry();
  });
  use.classList.add(STEWARD_PRIMARY_CLASS);
  return use;
}
export const STEWARD_OPEN_THREAD_EVENT = 'steward:open-thread';   // 117d 抽屉接这一个
export const STEWARD_FOCUS_THREAD_EVENT = 'steward:focus-thread'; // 117h「现在这一件」接这一个
// 121-K4-3（34 号文 §2.4「频道条退役」）：F2 那条「只看 · 全部 · 各条线程 · 管家本人」的 chip 条
// 整段删除 —— 左栏就是索引，频道条是它的第二遍；它的「只看这条」语义由左栏点击换焦点承接
// （§12 末条：不再有第二个过滤器）。随它一起走的两个常量：STEWARD_PICK_CHANNEL_EVENT（它的唯一
// 生产者是 pickChannelTarget）与 STEWARD_CHANNEL_SELF（「管家本人」那一档）。
// 121-K5：输入区那一侧那份同名常量与它的监听器【也已清掉】（§13.7 登记⑧）—— 生产者一个都没有
// 的监听器不是接口，是让后人以为它还在工作的残留。
export const STEWARD_DETAILS_KEY = 'wcw.stewardDetails';
// 117l-B2 ③（用户第五轮走查 3「为啥点 Avatar，显示面板是在最上面」）：头像菜单与头像之间留的空隙，
// 也是「下方还放不放得下」那个判定的余量。一处常量，两处（定位与判定）读同一个数。
export const STEWARD_MENU_GAP = 8;
// 117e：头像菜单里「细节」之后的项（人话键 → 设置页里要滚到的区块）。顺序即菜单顺序。
// 121-K7（34 号文 §2.3 末段／§2.4／§9 K7 验收「头像菜单只剩『细节』『设置』」）：
// 「记得的关于你」与「行动流水」两项【搬进左栏栏底的口袋】（js/rail-pocket.js）—— §2.3 的原话是
// 「这四样今天藏在头像菜单里，用户找不到」。搬走不是删：口袋里那两枚按钮走的是同一个
// openStewardPanel('memory'／'decisions')，一个入口一处，不留第二份。
// 菜单剩下的两项就是「细节」（本模块自己的开关）与这里的「设置」。
export const STEWARD_MENU_SECTIONS = Object.freeze([
  ['stewardShell.menu.settings', ''],
]);
// 主动作的视觉档只有这一个类名，且只有一处字面量 —— §8.4「主动作只有一个（金色或主色），其余安静」
// 的机械保证：想再造一个「重点按钮」就必须先改这一行，静态锁看得见。
export const STEWARD_PRIMARY_CLASS = 'is-primary';
// 117 走查（用户 2026-09-06）：线程标题常常是用户说的一整句话。CSS 的一行省略号只救了按钮的
// 宽度，读屏念的 aria-label 与灰字回执还是整段。这里在【文案层】就截短，界面与读屏一个口径。
// 117j W2-1（用户 2026-09-06 第二轮走查①）：这三个工具【执行成功】就意味着「有一条线程现在该被看见」。
// 只认已执行的 actions，不认降级成按钮的 acts —— 后者还没发生，自动展示会抢在用户的判断前面。
export const STEWARD_THREAD_OPENING_TOOLS = Object.freeze(['steward_thread_new', 'steward_quick_ask', 'steward_thread_continue']);

// 本回合最后一条真开出来的线程 id（一回合最多动 3 条，取最后一条 = 事情发生的顺序里最新的那条）。
// 纯函数、零 DOM —— dev-harness/unit/steward-focus-thread.test.js 直接跑真值表。
export function executedThreadSessionId(actions) {
  let sessionId = '';
  for (const row of (Array.isArray(actions) ? actions : [])) {
    if (!row || row.told || !STEWARD_THREAD_OPENING_TOOLS.includes(String(row.tool || ''))) continue;   // told (4.0): only a line of what he did
    const result = row.result;
    // ok !== true 一律不算：失败自不必说，propose_required（降级成按钮）也是「还没开」。
    if (!result || result.ok !== true) continue;
    const id = String(result.sessionId || (row.args && row.args.sessionId) || '');
    if (id) sessionId = id;
  }
  return sessionId;
}

// 117s-C（用户第九轮走查⑦「返回消息没有区分」）：收件箱触发的那条回复要标出【它在说哪条会话】。
// 落盘的 `message.steward.trigger` 只有 'user' / 'inbox' 两个字面量（13p stewardStampReply 盖的章
// 就这一个字段，见交付报告里的「发现」），来源会话的 id 与标题只存在于【那一回合的收件箱消息】里
// ——13p stewardEventLine 写的事件行 `会话「标题」(sess_…)`，随 meta.origin==='inbox' 一起落盘。
// 所以这里从那条消息的正文里【只取】第一条事件的会话身份：正则两支（有标题 / 只有 id），
// 取不到就回 null（宁可不加小头，也不编一个来源出来）。纯函数、零 DOM，静态锁直接跑真值表。
//
// 词统一（2026-09，locale 已把界面上的「线程」改叫「会话」）：两支正则都【同时认】老「线程」与新
// 「会话」。理由不是兼容洁癖 —— 这里是在读【已落盘的历史消息】，那些正文里逐字就是「线程」，只认新
// 词等于把老会话的来源小头静默丢掉（丢的是小头，不报错，所以必须靠这条注释留住原因）。同款先例：
// 下面 stewardTriggerInfo 对 trigger 的老字符串 / 新对象两种形状也是都认。
const STEWARD_INBOX_TITLED_RE = /(?:线程|会话)「([^」\n]{1,200})」\(([A-Za-z0-9_-]{1,64})\)/;
const STEWARD_INBOX_BARE_RE = /(?:线程|会话)\s+([A-Za-z0-9_-]{1,64})/;
export function stewardInboxSource(content) {
  const text = String(content == null ? '' : content);
  const titled = STEWARD_INBOX_TITLED_RE.exec(text);
  if (titled) return { sessionId: titled[2], title: titled[1] };
  const bare = STEWARD_INBOX_BARE_RE.exec(text);
  return bare ? { sessionId: bare[1], title: '' } : null;
}

// 117s-H2：同一条收件箱消息里还写着【第几回合】跑完了（13i stewardNormalizeSessionTurn 的
// payload.summary：「会话第 N 回合跑完了 / 失败」）。交付卡要拿它去 GET /api/sessions/<id> 里
// 挑对那一回合的助手话 —— 取不到就回 0，调用方退到「最后一条助手话」（宁可少一层精确，
// 也不去编一个回合号）。与 stewardInboxSource 分开两支：后者的返回形状被静态锁 O2/O3 逐字钉住。
// 【成对改】：这句摘要的生产者是 13i 的 stewardNormalizeSessionTurn，措辞从「线程第 N 回合」改成
// 「会话第 N 回合」时本条正则必须同刀改（那边改了这边不改 = 静默解析失败，会悄悄退到 0）。同样两支
// 都认：历史消息里落盘的是「线程第 N 回合」。
const STEWARD_INBOX_TURN_RE = /(?:线程|会话)第\s*(\d{1,9})\s*回合/;
export function stewardInboxTurnSeq(content) {
  const found = STEWARD_INBOX_TURN_RE.exec(String(content == null ? '' : content));
  const seq = found ? Number(found[1]) : 0;
  return Number.isSafeInteger(seq) && seq > 0 ? seq : 0;
}

// 117s-H4：`message.steward.trigger` 有两种形状，两种都要认 ——
//   · 老回合（H4 之前落盘的）：字符串 'user' / 'inbox'，来源线程与回合号都【不在】里面
//     （117s-C 就是因此才去抠中文事件行的）；
//   · 新回合（H4 之后 13h stewardStampReply 盖的）：对象 { kind, sessionId?, title?, turnSeq? }。
// 归一成同一个形状；对象里有 sessionId 就优先用它（回执是第一手，抠行法是回落）。
// 纯函数、零 DOM，静态锁直接跑真值表。
export function stewardTriggerInfo(stamp) {
  const raw = (stamp && typeof stamp === 'object') ? stamp.trigger : null;
  if (raw && typeof raw === 'object') {
    const seq = Number(raw.turnSeq);
    return {
      kind: String(raw.kind || ''),
      sessionId: String(raw.sessionId || ''),
      title: String(raw.title || ''),
      turnSeq: Number.isSafeInteger(seq) && seq > 0 ? seq : 0,
    };
  }
  if (stamp && stamp.trigger === 'inbox') {
    return { kind: 'inbox', sessionId: '', title: '', turnSeq: 0 };
  }
  return { kind: String(raw || ''), sessionId: '', title: '', turnSeq: 0 };
}

// 117v-V4 ③（用户第十轮再追加②「我看里面还参杂了一些线程推进的原文，也不要有」；27 号文
// §11.16.5 追加⑤）：一条助手消息的 `content` 是这一回合【所有】助手文字的拼接 —— 工具调用之间
// 那几句过程叙述（「我先联网核实最新数据」「搜索后端分词太差，我改用脚本直连…」）本来就在里面。
// 要把「交付」从「过程」里分出来【不需要正则、不需要猜哪句像过程】：仓里已经有一份精确的
// 有序叙事账本 —— 第 54 波 EC-D 的 segments（app/src/02c-turn-segments.js，落盘形状
// `{ id, type: 'text' | 'thinking' | 'tool' | … , text }`，每一条落盘的助手消息上都带着它），
// 而前端本来就在拉整份会话（GET /api/sessions/<id> 下发的就是 session.messages）——
// **所以这是纯前端改动：不动后端、不加路由、不多发一发请求。**
//
// 判据（精确，不是启发式）：
//   · 交付原文 ＝ 【最后一个 type:'tool' 段之后】的所有 type:'text' 段拼接；
//   · type:'thinking' 段一律不进交付（那是思考，不是交付）；
//   · 没有 tool 段时 ＝ 全部 text 段拼接。而 content 本来就是全部 assistant_delta 的拼接
//     （02c 的 appendText 把连续同型段合并，text 段的总和逐字就是 content），所以这一档与今天的
//     content 【逐字相等】—— 静态锁把这条等式钉住，谁把拼接口径改歪了当场红。
// 用户抱怨的那几行恰恰是【夹在工具调用之间】的 text 段，按这条判据自然落在「最后一个工具段之前」。
//
// 边界（写死在这里，不许再回落成别的样子）：
//   · segments 缺席／不是数组／是空数组（EC-D 之前落盘的老会话）→ 回落到 content 整段。
//     **绝不许因为拿不到 segments 就返回空** —— 那是把「读不到」演成「它没交付」。
//   · segments 在场、但最后一个工具段之后一个 text 段都没有（回合以工具调用收尾，没写收口的话）
//     → 这一条消息【没有交付原文】，回空串；由 stewardDeliverableFrom 跳过它继续往前找，
//     一条都找不到时调用方画那句「这一次没取到原文」＋「到 2.0 视窗看全文」。这一档【不】回落到
//     content：回落等于把用户刚说「不要有」的那几句过程叙述原样端回去。
// 纯函数、零 DOM、零请求。
const STEWARD_ANSWER_MIN_CHARS = 120;
export function stewardDeliverableText(message) {
  const content = String((message && message.content) == null ? '' : message.content);
  const segments = (message && Array.isArray(message.segments)) ? message.segments : null;
  if (!segments || !segments.length) return content;   // 老会话：账本缺席就回落整段
  // 117v-V4b（主会话裁决，§11.16.7）：边界从「最后一个 tool 段」扩到「最后一个 tool 或 subagent 段」。
  // V4 严格照原判据只认 tool，并如实把这个缺口登记成债 —— 它做对了（放宽判据是判断题，不该由执行者
  // 顺手改）。裁决理由：**会产生「过程叙述」的活动有两种**，自己调工具、以及派子代理去干；后者同样会
  // 在段与段之间留下「我先派个 agent 去查」这类叙述，而那正是本刀要挡在交付之外的东西。
  // **有意不扩到「所有非 text/thinking 段」**：mission / workflow 这类记账段有可能【尾随】在正文之后，
  // 那样一刀切会把真交付整个切掉、变成一句「这一次没取到原文」—— 把「读得到」演成「没交付」，
  // 比漏掉一句叙述坏得多。宁可判据窄一点、错在少挡，也不错在多挡。
  const ACTIVITY = ['tool', 'subagent'];
  let after = 0;                                       // 最后一个活动段【之后】的下标（没有就是 0）
  for (let i = 0; i < segments.length; i += 1) {
    if (segments[i] && ACTIVITY.includes(segments[i].type)) after = i + 1;
  }
  let text = '';
  for (let i = after; i < segments.length; i += 1) {
    const segment = segments[i];
    if (segment && segment.type === 'text') text += String(segment.text == null ? '' : segment.text);
  }
  if (text.trim()) return text;
  // 写完答案又跑了一次检查才收尾的回合:最后那段正文够长,就是答案本身,不是「我去查一下」这类过程叙述。
  // 修前整条被跳过,侧栏退回上一回合的话,把旧答案当成最新的。
  const said = segments.filter(segment => segment && segment.type === 'text' && String(segment.text || '').trim()).at(-1);
  return said && [...String(said.text).trim()].length >= STEWARD_ANSWER_MIN_CHARS ? String(said.text) : text;
}

// 最后一轮没做成：那一段失败和它所在的消息；最后一句是用户的、或做成了，就没有。
export function lastTurnFailure(session) {
  const message = ((session && session.messages) || []).filter(one => one && ['user', 'assistant'].includes(one.role)).at(-1);
  const segment = message && message.role === 'assistant' && Array.isArray(message.segments) ? message.segments.filter(one => one && one.type === 'error').at(-1) : null;
  return segment ? { segment, message } : null;
}

// 117s-H2：从 `GET /api/sessions/<id>` 的信封里挑出「这一回合交付的原文」。
// 判据：turnSeq 对得上的【最后一条】助手消息（09-workflow 落盘时每条助手消息都带 turnSeq）；
// 不知道回合号、或那一回合没有非空正文时退到整份会话的最后一条非空助手消息。
// 117v-V4 ③：每一条消息取哪一段文字，交给上面那个 stewardDeliverableText（判据只有那一处）。
// 一条都挑不出来就回 null —— 调用方据此画那句「这次没取到」的兜底，绝不留一个空盒子。
// 纯函数、零 DOM、零请求。
export function stewardDeliverableFrom(session, turnSeq) {
  const messages = (session && Array.isArray(session.messages)) ? session.messages : [];
  const want = Number(turnSeq) > 0 ? Number(turnSeq) : 0;
  let matched = null;
  let last = null;
  for (const message of messages) {
    if (!message || message.role !== 'assistant') continue;
    const text = stewardDeliverableText(message);
    if (!text.trim()) continue;
    const seq = Number(message.turnSeq) > 0 ? Number(message.turnSeq) : 0;
    last = { text, turnSeq: seq };
    if (want && seq === want) matched = last;
  }
  return matched || last;
}

// 交付原文超过这么多行就默认折叠（§11.13.3 H2「超 8 行折叠」）。真实版面若在这之内仍然溢出
// （一段长文本换行成十几行），另有一道实测兜底，见 fillDeliverable。
// F4 曾拿这个阈值也折管家自己那段话；117y-S3 把那一路撤了（用户：「显示完吧」），所以这个常量
// 今天【只服务交付卡】一个调用方 —— 名字里的 DELIVERABLE 现在名副其实。
export const STEWARD_DELIVERABLE_LINES = 8;

// What is drawn of a folded result: a good deal more than the eight lines that can be seen, and not all of it. A day of long answers otherwise stands in his talk as tens of thousands of
// nodes that nobody sees, and each change to his page lays them all out. Cut where a line ends; a block of code (also one in a list or a quotation) is taken whole or left out.
const FOLDED_LINES = 20, FOLDED_CHARS = 900;
export function stewardFoldedText(text) {
  const all = String(text == null ? '' : text), links = [], quotes = mark => mark[1].split('>').length;
  let at = 0, cut = -1, lines = 0, fence = null, list = false, named = false;
  while (at < all.length) {
    const end = all.indexOf('\n', at), line = all.slice(at, end < 0 ? all.length : end).trimEnd(), inner = line.replace(/^(?: {0,3}>)+ ?/, ''), item = /^ *(?:[-*+]|\d+[.)])(?: |$)/.test(inner);
    if (!fence && line) list = item || list && /^ /.test(inner);
    // [1] what stands before it, [2] the fence, [3] behind it. Four spaces in are code already, except in a list.
    const mark = /^([ >]*(?:(?:[-*+]|\d+[.)]) +)*)(`{3,}|~{3,})(.*)$/.exec(line), near = mark && (list || !/ {4}$/.test(mark[1])), opens = near && !fence;
    if (cut < 0 && (!fence && lines >= FOLDED_LINES && at >= FOLDED_CHARS || opens && lines >= FOLDED_LINES / 2 && at >= FOLDED_CHARS / 2)) cut = at;
    // Behind the cut only the addresses of links are of interest: one that is used above may be named at the very end, its address on the next line. Not those in an example.
    if (cut >= 0 && !fence && !opens) { const name = /^ {0,3}\[[^\]]+\]:(.*)$/.exec(line); if (name || named && line) links.push(line); named = Boolean(name) && !name[1].trim(); }
    if (opens) fence = mark;
    else if (near && fence && mark[2][0] === fence[2][0] && mark[2].length >= fence[2].length && !mark[3].trim() && /^[ >]*$/.test(mark[1]) && quotes(mark) === quotes(fence)) fence = null;
    if (line) lines += 1;
    at = end < 0 ? all.length : end + 1;
  }
  return cut < 0 || all.length - cut < FOLDED_CHARS ? all : all.slice(0, cut) + '\n' + links.join('\n');
}

// ── F1 线程卡（27 号文 §11.13.1「线程即频道」；设计稿画板「宽屏 · 线程即频道」）────────────
// 连续几条【属于同一条线程】的管家消息合成一张卡：3px 色条 ＋ 一行卡头（线程名 · 五态药丸 ·
// 最后动静 · 模型 · 打开）。管家【本人】说的话（没有来源线程）不进卡、不画色条 —— 色条只表示
// 「这是哪条线程」，不表示状态（27 号文 §11.13 F 追加：两套信号不混用）。
//
// 四色按【首次询问顺序】分配并循环；同一条线程在整页生命期里恒用同一色（stewardThreadHues 那张
// 表只增不清 —— 进壳重画历史时顺序不变，颜色因此也不变）。取值不写在这里：色相/饱和度/明度全是
// steward-conversation.css 里的自定义属性（--thread-hue-1..4 ＋ --thread-sat/--thread-light），
// 本文件只负责把「第几号」写进 data-thread-hue，主题层可以整组覆盖。
export const STEWARD_THREAD_HUES = 4;
export function stewardThreadHue(order) {
  const n = Number(order);
  return (Number.isSafeInteger(n) && n >= 0 ? n % STEWARD_THREAD_HUES : 0) + 1;
}

// 117u-G1（27 号文 §11.15.2 病 1「同一条线程有三副面孔」）：这张【登记表】从
// createStewardConversation 的实例闭包提到模块级。修前它住在闭包里，抽屉与看板根本够不着，于是
// F1 自己立的「同一条线程在所有面恒用同一色」只在对话流与频道条兑现。提上来之后三面调同一个
// 函数、拿同一个号 —— 分配仍按【首次询问顺序】（谁先问谁先占号，不是「谁先在对话流出现」），
// 只增不清，同 id 恒同色。纯登记：不碰 DOM、不写颜色（颜色仍只由样式层那一条 hsl() 算）。
// stewardThreadHue(order) 那个纯函数与 STEWARD_THREAD_HUES 一个字没动，本函数只是给它记住顺序。
// 121-K6b（34 号文 §5「色号按任务」）：这张表的【键从 sessionId 换成 missionId】——「色号按任务
// 分配，线程继承任务色」。单线程任务的 missionId 逐字等于 sessionId（mission-state.js／K3 §4.1 的
// 口径），所以绝大多数行的号一个都没变；多线程任务的两条线程从此同色（靠线程名与色点区分，
// 不靠颜色，§5 原话）。
//   · 号的分配器换成一个显式计数器（原来读 Map.size）—— 下面的归并会删掉临时键，size 会倒退，
//     再拿它当序号就会发出重号。计数器只增不减，发号顺序与修前逐字相同（首次询问顺序）。
//   · 谁来登记「这条线程属于哪个任务」：steward-board.js 那一处 /api/missions 取数（全仓唯一的
//     行主人）。登记之前问到的号按 sessionId 临时发一个，登记那一刻【归并】到任务键上（见
//     stewardRegisterThreadMission），所以「先画后登记」也不会留下两个号。
const stewardThreadHues = new Map();
let stewardHueSeq = 0;
// sessionId -> { missionId, missionTitle, threadCount, state }。同一张登记表顺带把「任务 › 线程」面包屑
// 要的两件事记住：对话流的卡头够不着 /api/missions（它只读 GET /api/sessions/:id 那个信封），
// 而看板本来就 import 本模块 —— 一份登记，两处消费，不新开第二张表、不反向 import 看板。
// 3.1 走查（卡头 16 分钟后还说「进行中」，左右栏早就「已停工」）：state 是看板对这一行算好的那个显示态
// （steward-drawer.js stewardThreadStateOf 的返回值 —— 左栏行、右栏、工作台线程头读的同一个），
// 登记表因此也是卡头的【活】状态源：值一变就通知订阅者（stewardOnThreadFacts），卡头就地改药丸。
const stewardThreadMissions = new Map();
const stewardThreadFactListeners = new Set();

function stewardHueNext() {
  const hue = stewardThreadHue(stewardHueSeq);
  stewardHueSeq += 1;
  return hue;
}

export function stewardThreadMissionOf(sessionId) {
  const id = String(sessionId || '');
  return (id && stewardThreadMissions.get(id)) || null;
}

// 登记一条线程的归属。归并规则（这是「先画后登记」不留双号的全部机关）：
//   ① 任务键已经有号 → 把这条线程临时占的那个号删掉，它此后读任务键；
//   ② 任务键还没有号、线程键有 → 把线程那个号【搬】到任务键上（任务色 = 领头线程色，与 K4 左栏
//      任务行今天的表现逐字一致），再删线程键。
// 两条都只搬不发新号，所以登记本身永远不会让任何一面变色（除了多线程任务的后来者跟上领头色）。
export function stewardRegisterThreadMission(sessionId, info) {
  const id = String(sessionId || '');
  if (!id) return null;
  const missionId = String((info && info.missionId) || '') || id;
  const previous = stewardThreadMissions.get(id) || null;
  const next = {
    missionId,
    missionTitle: String((info && info.missionTitle) || ''),
    threadCount: Math.max(1, Number(info && info.threadCount) || 1), updatedAt: String((info && info.updatedAt) || ''),   // 时间天天在变，不算「真变了」，订阅者自己来取
    // 没带 state 的登记（老调用点、只登记归属的测试）不抹掉上一拍的态：态只由看板的取数那一处写。
    state: info && Object.prototype.hasOwnProperty.call(info, 'state') ? String(info.state || '') : (previous ? previous.state : ''),
  };
  stewardThreadMissions.set(id, next);
  if (missionId !== id && stewardThreadHues.has(id)) {
    if (!stewardThreadHues.has(missionId)) stewardThreadHues.set(missionId, stewardThreadHues.get(id));
    stewardThreadHues.delete(id);
  }
  const changed = !previous || previous.state !== next.state || previous.missionTitle !== next.missionTitle
    || previous.threadCount !== next.threadCount || previous.missionId !== next.missionId;
  if (changed) {
    for (const listener of [...stewardThreadFactListeners]) {
      try { listener(id, next); } catch { /* 订阅者自己的毛病不许打断看板的登记 */ }
    }
  }
  return next;
}

// 登记表变了（态／任务名／线程数）就叫一声。返回退订函数。只通知【真变了】的那一条：看板每取一批行会把
// 两百条都登记一遍，没变的那些不该让卡头重画。纯订阅，零 DOM。
export function stewardOnThreadFacts(listener) {
  if (typeof listener !== 'function') return () => {};
  stewardThreadFactListeners.add(listener);
  return () => { stewardThreadFactListeners.delete(listener); };
}

// 色号：显式传 missionId 的（看板行手上就有）直接用，没传的问登记表，都没有就退回 sessionId
// （单线程任务本来就相等；行还没到的那一帧也只是暂时按自己的 id 发号，登记那一刻归并）。
export function stewardThreadHueFor(sessionId, missionId) {
  const id = String(sessionId || '');
  if (!id) return 0;
  const known = stewardThreadMissionOf(id);
  const key = String(missionId || (known && known.missionId) || '') || id;
  if (!stewardThreadHues.has(key)) stewardThreadHues.set(key, stewardHueNext());
  return stewardThreadHues.get(key);
}

// 卡头上的五态药丸用【全仓既有的那组人话键】，不新开一套词。
// 「排队」在 mission.state.* 里没有对应枚举（五态里没有它），复用管家壳自己那句「排队中」。
// 117u-G1：导出这一份 ＋ 一个纯派生（stewardThreadStateKey），三面共用 —— 本仓已经四次栽在
// 「第二份枚举」上，抽屉要药丸文案就来查这张表，不许自己再抄一张。
export const STEWARD_THREAD_STATE_KEYS = Object.freeze({
  needs_you: 'mission.state.needs_you',
  queued: 'stewardShell.chat.queued',
  running: 'mission.state.running',
  stopped: 'mission.state.stopped',
  done: 'mission.state.done',
  // 3.1 走查：收工了、验收还没齐（thread-facts threadAwaitingReview；看板经登记表把这一档递给卡头）。
  review: 'mission.state.review',
});
// 查得到就回那一条键，查不到回空串（调用方据此决定「不出药丸」还是回落到自己的口径）——
// 绝不回一个猜出来的键。纯函数、零 DOM。
export function stewardThreadStateKey(state) {
  const key = String(state == null ? '' : state);
  return Object.prototype.hasOwnProperty.call(STEWARD_THREAD_STATE_KEYS, key) ? STEWARD_THREAD_STATE_KEYS[key] : '';
}

// 卡头要的四件事全部从【已经在取的那个信封】里读：GET /api/sessions/<id>（13d:343 那一条，
// 交付卡 117s-H2 已经在发它了，本刀零新增请求、零新增路由）。判据只取【权威字段】，取不到就
// 不说（§8.1 原则 2 诚实优先）：
//   · 线程名 = 信封上的 displayTitle（02 sessionDisplayTitle 一处判定，前端只读结果）；
//   · 五态   = relay.channel（13h stewardRelayChannelFor，全仓递话唯一那处判定，13d 投影到信封上）
//             ＞ resumable.live（抽屉 isLive() 读的就是它）＞ 会话头的 stewardLastTurn / turnSeq
//             （13d 投影卡片时读的也是这两个）。**这不是 mission-state.js 的五态判据**——那一支要
//             mission 账本与待决计数，只有 /api/missions 的卡片上才有，本模块够不着（J1 只许调
//             116 已有的那几条路由）。所以这里只在信封说得死的那几种情形上说话，其余一律不出药丸。
//   · 最后动静 = 会话头的 updatedAt；· 模型 = 会话头的 engineRoute.model，缺席时回落到最后一条
//     助手消息上的 model（02 inferSessionEngineRoute 用的是同两个来源）。
// 纯函数、零 DOM、零请求。
export function stewardThreadFacts(payload) {
  const envelope = (payload && typeof payload === 'object') ? payload : {};
  const session = (envelope.session && typeof envelope.session === 'object') ? envelope.session : {};
  const relay = (envelope.relay && typeof envelope.relay === 'object') ? envelope.relay : null;
  const channel = relay ? String(relay.channel || '') : '';
  const live = Boolean(envelope.resumable && envelope.resumable.live === true);
  const lastTurn = (session.stewardLastTurn && typeof session.stewardLastTurn === 'object') ? session.stewardLastTurn : null;
  const turnSeq = Number(session.turnSeq) > 0 ? Number(session.turnSeq) : 0;
  let state = '';
  if (channel === 'answer' || channel === 'permission') state = 'needs_you';
  else if (channel === 'queued') state = 'queued';
  else if (live || channel === 'steer') state = 'running';
  else if (lastTurn && lastTurn.ok === false) state = 'stopped';
  else if (turnSeq > 0) state = 'done';
  const route = (session.engineRoute && typeof session.engineRoute === 'object') ? session.engineRoute : null;
  let model = route ? String(route.model || '') : '';
  if (!model) {
    const messages = Array.isArray(session.messages) ? session.messages : [];
    for (let i = messages.length - 1; i >= 0 && !model; i--) {
      const message = messages[i];
      if (message && message.role === 'assistant' && message.model) model = String(message.model);
    }
  }
  return {
    title: String(envelope.displayTitle || ''),
    state,
    stateKey: stewardThreadStateKey(state),
    updatedAt: String(session.updatedAt || ''),
    model,
  };
}

// 走查 S-12：loadDeliverable 的缓存修前存的是整份 GET /api/sessions/:id 信封（含全部 messages，一条长线程动辄几 MB），
// 而且永不淘汰 —— 对话流里每出现一条新线程就多押一份。卡头只需要 stewardThreadFacts 读的那几样，交付卡只需要
// stewardDeliverableFrom 挑出来的那一段文字，所以缓存里只留这两样：这里把信封瘦成「喂给 stewardThreadFacts 能得到同一份事实」
// 的最小形状（displayTitle／relay.channel／resumable.live／session 上的 stewardLastTurn.ok、turnSeq、updatedAt、
// engineRoute.model —— 模型缺席时的「最后一条助手消息的 model」回落在这里就地算掉，不留 messages）。
// 纯函数、零 DOM。dev-harness/unit/steward-shell-wave1.test.js 钉「瘦身前后 stewardThreadFacts 的输出逐字相同」。
export function stewardThreadEnvelopeLite(payload) {
  const envelope = (payload && typeof payload === 'object') ? payload : {};
  const session = (envelope.session && typeof envelope.session === 'object') ? envelope.session : {};
  const relay = (envelope.relay && typeof envelope.relay === 'object') ? envelope.relay : null;
  const lastTurn = (session.stewardLastTurn && typeof session.stewardLastTurn === 'object') ? session.stewardLastTurn : null;
  const model = stewardThreadFacts(envelope).model;
  return {
    displayTitle: String(envelope.displayTitle || ''),
    relay: relay ? { channel: String(relay.channel || '') } : null,
    resumable: { live: Boolean(envelope.resumable && envelope.resumable.live === true) },
    session: {
      updatedAt: String(session.updatedAt || ''),
      turnSeq: Number(session.turnSeq) > 0 ? Number(session.turnSeq) : 0,
      ...(lastTurn ? { stewardLastTurn: { ok: lastTurn.ok } } : {}),
      engineRoute: { model },
    },
  };
}

// 「最后动静」= 相对时间。**不自己写一套人话**：只算出 Intl.RelativeTimeFormat 要的
// (value, unit) 两个数，人话交给平台按 documentElement.lang 去说（skills-memory.js:659 用
// Intl.DateTimeFormat 是同一个先例）—— 于是零新增 i18n 键，也不去抄 thread-facts.js 的那一支
// 时长格式化（它出的是【时长】「3m 20s」，不是「3 分钟前」，两码事）。
// 拿不到时间、或时间在未来，一律回 null —— 不猜。纯函数、零 DOM。
export function stewardAgoParts(iso, nowMs) {
  const at = Date.parse(String(iso == null ? '' : iso));
  const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  if (!Number.isFinite(at) || at > now + 60000) return null;
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return { value: -seconds, unit: 'second' };
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return { value: -minutes, unit: 'minute' };
  const hours = Math.round(minutes / 60);
  if (hours < 24) return { value: -hours, unit: 'hour' };
  return { value: -Math.round(hours / 24), unit: 'day' };
}

// 117u-G1：把「(value, unit) → 人话」这一步也提到模块级并导出，抽屉的卡头因此与对话流的卡头
// 说【同一句】「3 分钟前」，而不是各自 new 一个 Intl（那就是第二处实现）。算不出来一律回空串，
// 调用方据此整段不说 —— 与 stewardAgoParts 回 null 是同一条纪律。
// 性能(前端):格式化器按语言缓存 —— 修前左栏每一行都 new 一个 Intl.RelativeTimeFormat(实测占左栏重画 ~12%)。
const stewardAgoFormatters = new Map();
export function stewardAgoLabel(iso, lang) {
  const parts = stewardAgoParts(iso, Date.now());
  if (!parts) return '';
  try {
    const key = String(lang || '');
    let formatter = stewardAgoFormatters.get(key);
    if (!formatter) { formatter = new Intl.RelativeTimeFormat(key || undefined, { numeric: 'auto' }); stewardAgoFormatters.set(key, formatter); }
    return formatter.format(parts.value, parts.unit);
  } catch { return ''; }   // 没有 Intl.RelativeTimeFormat 的宿主：不说，而不是吐一个英文串
}

// 33 号文 §4：STEWARD_TITLE_MAX / stewardShortTitle 已搬 util.js（无状态格式化叶子），本文件 import 使用。

// 124-P3（40 号文 §2 ③ A01）：**一条 action 的回执是哪一态。** 纯函数、零 DOM、零 i18n ——
// dev-harness/unit/steward-action-receipts.test.js 直接 import 跑真值表。
// 判据只看 `result`，`say` 里那句话一个字都不看（38 号文 §7 ④ 的裁决：下一档不是关键词表，
// 而是让「我做了什么」结构化到 actions 里再判）。第三态是本刀补出来的那一格，见下面调用点的头注。
export const STEWARD_RECEIPT_STATES = Object.freeze(['done', 'failed', 'no_receipt']);

// A stop acknowledgement confirms that cancellation was requested, not that the process exited.
// Both direct controls and live/history tool receipts use this exact contract.
export function stewardStopReceiptOf(response) {
  if (response && response.ok === false && stewardErrorCode(response.error) === 'not_running') return { ok: true, outcome: 'noop' };
  if (response && response.ok === false) return { ok: false, outcome: 'failed', error: response.error || 'stop_failed' };
  if (response && response.ok === true) {
    if (response.stopped === true || response.queuedStopped === true) return { ok: true, outcome: 'accepted' };
    if (response.stopped === false && (response.queuedStopped === undefined || response.queuedStopped === false)) {
      return { ok: true, outcome: 'noop' };
    }
  }
  return { ok: false, outcome: 'unknown' };
}

export function stewardStopReceiptText(receipt, translate) {
  const outcome = receipt && receipt.outcome;
  if (outcome === 'failed') return stewardActErrorMessage(receipt.error, translate)
    || translate('stewardShell.stop.failed', { error: stewardReason(receipt.error, translate) });
  const keys = { accepted: 'stewardShell.stop.accepted', noop: 'stewardShell.stop.noop',
    pending: 'stewardShell.stop.pending', unknown: 'stewardShell.stop.unknown' };
  return translate(keys[outcome] || keys.unknown);
}
export function stewardActionReceiptState(result) {
  if (result && result.ok === true) return 'done';
  if (result && result.ok === false) return 'failed';
  return 'no_receipt';
}

// 工具稳定信封 → i18n 人话键（§8.4 按钮落定：result.ok===false 时按 result.error 说人话，
// 按钮行保留可重试）。表外的一律落到 errGeneric：人话原样带出去，内部代号不给用户看（stewardPlainReason）。
const STEWARD_ACT_ERROR_KEYS = Object.freeze({
  'config.conflict': 'settingsReceipt.conflict',
  'scope_requires_thread': 'settingsReceipt.threadEntry',
  invalid_request: 'stewardShell.chat.errInvalidAct',
  not_allowed: 'stewardShell.chat.errUnavailableAct',
  payload_forbidden_key: 'stewardShell.chat.errUnavailableAct',
  propose_required: 'stewardShell.chat.errProposeRequired',
  not_found: 'stewardShell.chat.errNotFound',
  'steward.busy': 'stewardShell.chat.errBusy',
  // 117l-B2 ⑤（A1-fix commit 56f8c2b 给递话加的第五条通道）：目标线程还排在仲裁器队列里
  // （等锁／等预算／等并发位）时递话 → 409 `steward.queued`。它【不是】 steward.busy ——
  // 「忙」是「在跑，这一步插不进去」，「排队」是「还没轮到它开跑」，用户该做的事也不同
  // （前者等它停，后者等它开跑）。表外落到 errGeneric 时用户看到的是后端那句原文，能懂但不成体系。
  'steward.queued': 'stewardShell.chat.errQueued',
  version_conflict: 'stewardShell.chat.errConflict', memory_changed: 'stewardShell.chat.errMemoryChanged',   // 4.0: a button is bound to the notes and the thread as they were shown (13k1)
  agreement_changed: 'stewardShell.chat.errAgreedChanged', agreements_unavailable: 'stewardShell.chat.errAgreedUnavailable', needs_person: 'stewardShell.chat.errAgreedNeedsYou', read_from_outside: 'stewardShell.chat.errAgreedOutside', other_thread: 'stewardShell.chat.errAgreedWhich',
  execution_identity_required: 'stewardShell.chat.errConflict',
  execution_identity_unavailable: 'stewardShell.chat.errConflict',
  execution_changed: 'stewardShell.chat.errConflict',
  session_execution_locked: 'stewardShell.chat.errConflict',
  rewind_in_progress: 'stewardShell.chat.errConflict',
  delivery_changed: 'stewardShell.chat.errConflict',
  delivery_busy: 'stewardShell.chat.errBusy',
  delivery_not_found: 'stewardShell.chat.errNotFound',
  invalid_target: 'stewardShell.chat.errNotFound',
  'steward.forbidden': 'stewardShell.chat.errUnavailableAct',
  seated_by_user: 'stewardShell.chat.errSeated',
  'steward.cancelled': 'stewardShell.chat.errCancelled',
  'steward.disabled': 'stewardShell.chat.errOff',
  'scheduler.disabled': 'stewardShell.chat.errOff',
  quota_exceeded: 'stewardShell.chat.errLimit',
  capacity_exceeded: 'stewardShell.chat.errLimit',
  'scheduler.capacity_exceeded': 'stewardShell.chat.errLimit',
  budget_exceeded: 'stewardShell.chat.errLimit',
  hourly_cap: 'stewardShell.chat.errLimit',
  outside_workspace: 'stewardShell.chat.errFolder',
  already_sent: 'stewardShell.chat.errAlreadySent',
  attempt_unknown: 'stewardShell.chat.errUnsureSent',
  relay_failed: 'stewardShell.chat.errUnsureSent',
  choose_by_option: 'stewardShell.chat.errChooseOnCard',
  question_changed: 'stewardShell.chat.errAskChanged', 'thread.waits_answer': 'error.code.threadWaitsAnswer',   // 4.0: a button answers the question that it was made for, or nothing
  // 一条待决的决定没有被接受(13d decideIntervention 的 reason；HTTP 那一面在前面加 intervention.，见 stewardRefusalOf)。
  delivery_unavailable: 'stewardShell.chat.errNotWaiting',
  pool_item_unavailable: 'stewardShell.chat.errHandled',
  replan_patch_unavailable: 'stewardShell.chat.errHandled',
  invalid_session: 'stewardShell.chat.errNotFound',
  'steward.failed': 'stewardShell.chat.errNoReason',
  run_state_changed: 'stewardShell.chat.errConflict',
  idempotency_conflict: 'stewardShell.chat.errConflict',
  run_not_live: 'stewardShell.chat.errNotRunning',
  run_not_found: 'stewardShell.chat.errNotRunning',
  run_stopping: 'stewardShell.chat.errNotRunning',
  run_paused: 'stewardShell.chat.errRunPaused',
  authorization_revoked: 'stewardShell.chat.errRevoked',
  rewind_settle_timeout: 'stewardShell.chat.errStillStopping',
  choose_on_card: 'stewardShell.chat.errChooseOnCard',
  action_invalid: 'stewardShell.chat.errUnavailableAct',
  payload_invalid: 'stewardShell.chat.errUnavailableAct',
  type_unsupported: 'stewardShell.chat.errUnavailableAct',
  text_too_long: 'stewardShell.chat.errTextTooLong',
  // 管家的工具没有照做，服务端那句话是写给模型看的。
  source_not_user: 'stewardShell.chat.errNotYourWords',
  source_not_activity: 'stewardShell.chat.errNoRecord',
  quote_unrelated: 'stewardShell.chat.errNoRecord',
  unavailable: 'stewardShell.chat.errUnavailableAct',
  read_disabled: 'stewardShell.chat.errReadOff',
  sensitive_path: 'stewardShell.chat.errSecretFile',
  ambiguous_path: 'stewardShell.chat.errManyFiles',
  not_in_artifacts: 'stewardShell.chat.errNotFound',
  already_terminal: 'stewardShell.chat.errHandled',
  expired: 'stewardShell.chat.errHandled',
  not_pending: 'stewardShell.chat.errHandled',
  'question.not_pending': 'stewardShell.chat.errHandled',
  persist_failed: 'stewardShell.chat.errNotSaved',
  not_running: 'stewardShell.chat.errNotRunning',
  no_agent_run: 'stewardShell.chat.errNotRunning',
  'steward.no_active_turn': 'stewardShell.chat.errNotRunning',
  not_changed: 'stewardShell.chat.errNoChange',
  vetoed_duplicate: 'stewardShell.chat.errVetoed',
  sensitive_rejected: 'stewardShell.chat.errSecret',
  attachment_missing: 'stewardShell.chat.errAttachment',
  attachment_protected: 'stewardShell.chat.errAttachment',
  attachment_channel_unsupported: 'stewardShell.chat.errAttachment',
});

// 117e 第 0 步（117d 登记项 ②）：后端的失败信封有两种形状 —— 域层的裸串 `error:'not_found'`，
// 和路由层 normalizeApiErrorPayload 归一出来的结构化对象 `error:{code,message,params}`（net.js 抛出的
// Error 也是第三种）。原来这两个函数一律 `String(error)`，结构化那一支于是在界面上显示成
// 「[object Object]」。现在分两条：
//   · stewardErrorCode(error) —— 取【机器码】去查人话表（对象走 code / error，不走 message）；
//   · stewardErrorText(error) —— 取【给人看的那一段】：message ‖ error ‖ code，一层对象再递归一次
//     （`{error:{code,message}}` 这种套娃形状同样能落到 message 上），到底也拿不出字符串就回空串。
// 铁律：任何 error 值进 i18n 之前都必须过这两个之一，全模块零 `String(<error 值>)`（静态锁看住）。
export function stewardErrorCode(error) {
  if (error == null) return '';
  if (typeof error === 'string') return error;
  // 117 走查（用户 2026-09-06）：api() 抛出的 Error 把整个 JSON 信封放在 message 里，此前直接落到
  // 对话流成了「没做成：{ "ok": false, … }」。Error 实例一律先经 net.js 的 apiErrorInfo 解开。
  if (error instanceof Error) return String(apiErrorInfo(error).code || '');
  if (typeof error === 'object') return String(error.code || (typeof error.error === 'string' ? error.error : '') || '');
  return String(error);
}

export function stewardErrorText(error) {
  if (error == null) return '';
  if (typeof error === 'string') return error;
  if (error instanceof Error) return String(apiErrorInfo(error).message || error.message || '');
  if (typeof error === 'object') {
    const raw = error.message || error.error || error.code;
    if (raw && typeof raw === 'object') return stewardErrorText(raw);
    return raw ? String(raw) : '';
  }
  return String(error);
}

// 要给用户看的那半句：人话原样放过；下面几种换成一句「原因不清楚」——
//   · 一个词连着写的内部代号（seated_by_user、steward.xxx）；
//   · 后端写给管家看的话（「把它作为提议交给用户，不要重试」）与程序自己的报错。
// 与页面不是同一种语言的句子（两个方向都一样）：说明它是一句中文／英文的原因，原话留着；forModel（工具的结果，写给模型看的）就不留。
// 界面上凡是把原因填进句子的地方都过它 —— 后端多一个码、表里还没登记时，用户看到的也不是这些。
const STEWARD_NOT_FOR_USER = /steward_|userQuote|不要重试|不用重试|告诉用户|交给(?:他|用户)|\bdo not retry\b|\btell the user\b|\b(?:Type|Reference|Range|Syntax)Error\b|\b(?:undefined|not a function|not iterable)\b|\b(?:EPERM|EBUSY|ENOENT|EACCES)\b/i;
// 发送前保护拦下的有自己的一句（与工作台同一份 js/privacy-failure.js）：说清是保护不支持、该换什么，不叫人「再试一次」。
export function stewardPlainReason(text, translate, { forModel = false } = {}) {
  const privacy = privacyFailure(String(text == null ? '' : text).trim());
  if (privacy) return translate(privacy.key);
  const said = String(text == null ? '' : text).trim(), otherwise = translate('stewardShell.chat.errNoReason');
  if (!said || /^[A-Za-z][\w.:-]*$/.test(said) || STEWARD_NOT_FOR_USER.test(said) || looksLikeRawPayload(said)) return otherwise;
  const other = isForeignChinese(said, translate) ? 'error.api.chineseDetail' : isForeignEnglish(said, translate) ? 'error.api.englishDetail' : '';
  return !other ? said : forModel ? otherwise : translate(other, { detail: said });
}
// 一次被拒绝：错误信封（HTTP、api() 抛的 Error）、工具结果（{ok:false,error:'码',message}）、裸码或裸句，都读成 { code, message, params }。
// intervention.xxx 是同一个原因码的 HTTP 写法（13d interventionCommandFailure）；它有自己的一句时照旧按全名查。
function stewardRefusalOf(refusal) {
  if (refusal instanceof Error) return apiErrorInfo(refusal);
  if (!refusal || typeof refusal !== 'object') return { code: String(refusal || ''), message: String(refusal || ''), params: {} };
  const inner = refusal.error && typeof refusal.error === 'object' ? refusal.error : refusal;
  return { code: stewardErrorCode(inner), message: stewardErrorText(refusal.message || inner), params: inner.params || refusal.params || {} };
}
// 有自己的一句、后面还要带上这一次的原因的。
const STEWARD_ERRORS_WITH_REASON = Object.freeze({ pool_materialize_rejected: 'stewardShell.chat.errPoolRejected', pool_materialize_failed: 'stewardShell.chat.errPoolRejected', pool_off: 'stewardShell.chat.errPoolRejected',
  turn_budget_exhausted: 'stewardShell.chat.errPoolRejected', turn_budget_unavailable: 'stewardShell.chat.errPoolRejected', replan_changes_pending: 'stewardShell.chat.errPlanChange', replan_apply_failed: 'stewardShell.chat.errPlanChange',
  run_action_failed: 'stewardShell.chat.errRunAction', search_failed: 'stewardShell.chat.errSearchFailed', fetch_failed: 'stewardShell.chat.errFetchFailed', draft_failed: 'stewardShell.chat.errDraftFailed',
  'steward.turn_failed': 'stewardShell.chat.errTurnFailed' });
// 「没成」后面的那半句，右栏、看板、对话流、设置页共用。先按码：对话流自己的表，再是整页那张（api-error-i18n.js）；
// 码只是个兜底的（json() 给裸句派的那一枚），就看那句话本身是不是一个码。两张表都没有，才轮到服务端那句话。
export function stewardReason(refusal, translate, options = {}) {
  const { code, message, params } = stewardRefusalOf(refusal);
  const name = !code || /^api\.(?:request_failed|internal_error)$/.test(code) ? message : code, bare = name.replace(/^intervention\./, '');
  const privacy = privacyFailure(name);
  if (privacy) return translate(privacy.key);
  const listed = [name, 'intervention.' + bare].find(one => apiErrorCopyKey(one));
  const said = stewardPlainReason(message, translate, options), none = said === translate('stewardShell.chat.errNoReason');
  // 请求本身不对：服务端说得出是哪里不对，而且是页面的语言，就用它那句（工具的结果除外，那是写给模型看的）。
  if (bare === 'invalid_request' && !options.forModel && !none && sayable(message, translate)) return said;
  const own = stewardActErrorMessage({ code: bare, params }, translate) || (listed ? apiErrorSentence({ code: listed, params }, translate) : '');
  if (own && !WITH_DETAIL.has(listed)) return own;
  const sentence = own || (STEWARD_ERRORS_WITH_REASON[bare] ? translate(STEWARD_ERRORS_WITH_REASON[bare]) : '');
  if (!sentence) return said;
  return none ? sentence : translate('error.code.withDetail', { text: sentence, detail: said });
}
// 服务端那句与页面不是同一种语言：不端出来，由调用方换成按码的那一句。
const sayable = (text, t) => (isForeignChinese(text, t) || isForeignEnglish(text, t) ? '' : text);
export const stewardResultReason = (result, translate) => stewardReason(result, translate, { forModel: true });

export function stewardActErrorKey(error) {
  return STEWARD_ACT_ERROR_KEYS[stewardErrorCode(error)] || '';
}

// 117l-B2 ⑤：`steward.queued` 那条人话要说清「在等什么」。等待原因由服务端一处算出
// （`wait.label`，与看板行、抽屉、steward_thread_status 逐字同源），这里【只取不编】：
// 结构化信封的三种落点都找一遍（error.params.wait / error.wait / 再套一层的 error.error.*），
// 一个都取不到就回空串，由调用方落到不带括号的那一句 —— 宁可少说一句，不许编一个等待原因出来。
// W2-F5：wait 带结构化字段（reason＋pending／blockedBy／axis·spent·limit／ahead）时按本地化键说（英文界面不印服务端中文 label），
// 缺字段退回 label。translate 由调用方递（看板／抽屉的 failNote 递自己的 t，stewardActErrorMessage 递它的 say）；
// 不递就只回 label（本文件零 i18n import，P10 的 import 白名单不动）。
export function stewardQueuedWaitLabel(error, translate = null) {
  if (error == null) return '';
  const info = (error instanceof Error) ? apiErrorInfo(error) : error;
  if (!info || typeof info !== 'object') return '';
  const nested = (info.error && typeof info.error === 'object') ? info.error : null;
  const wait = (info.params && info.params.wait)
    || info.wait
    || (nested && ((nested.params && nested.params.wait) || nested.wait))
    || null;
  if (!wait || typeof wait !== 'object') return '';
  return stewardWaitText(wait, translate) || (wait.label ? String(wait.label) : '');
}

// 稳定码 → 一句人话。除 `steward.queued` 之外都是「查表 + t(key)」；那一条要把 wait.label 插进去，
// 取不到就换成不带括号的那一句。表外一律回空串，由调用方落到 errGeneric（后端给的人话原样带出去，
// 只有一个内部代号时过 stewardPlainReason）。抽屉那一头（POST /api/chat/say 的 409）读的是同两个键，见 steward-drawer.js。
export function stewardActErrorMessage(error, translate) {
  const say = typeof translate === 'function' ? translate : (key => key);
  const key = stewardActErrorKey(error);
  if (!key) return '';
  if (key !== 'stewardShell.chat.errQueued') return say(key, (error && typeof error === 'object' && error.params) || {});
  const wait = stewardQueuedWaitLabel(error, say);
  return wait ? say(key, { wait }) : say('stewardShell.chat.errQueuedPlain');
}

// 流事件里算「在动手」的那几类（presence 的 phase 由它切到 calling_tool，§8.3 working 态）。
const STEWARD_TOOL_EVENT_TYPES = Object.freeze(['tool_use', 'tool_progress', 'tool_result']);

// The recorded attempt wins over today's settings. Old failures have only a name in the error segment.
function stewardFailureView(errorClass, raw, config, receipt) {
  const cfg = config || {}, providers = Array.isArray(cfg.providers) ? cfg.providers : [];
  const last = Array.isArray(receipt?.switches) ? receipt.switches.slice(0, 8).at(-1) : null;
  const id = [receipt?.providerId, last?.providerId].find(value => typeof value === 'string' && value.trim())?.trim();
  const split = splitTurnFailure(raw);
  const status = /^HTTP ([45]\d\d)\b/i.exec(split.text)?.[1] || '';
  const codes = isNextLook(); let view = turnErrorView({ errorClass, raw, codes });
  if (view?.kind !== 'clientOnly' && (last || receipt?.error === 'steward.turn_failed' || /^provider_/.test(errorClass || ''))) {
    if (['401', '403', '404'].includes(status)) view = turnErrorView({ errorClass: 'provider_misconfigured', raw, codes });
    else if (status === '429') view = turnErrorView({ errorClass: 'rate_limited', raw, codes });
    if (!view) view = turnErrorView({ errorClass: 'provider_error', raw, codes });
  }
  if (!view) return null;
  const label = typeof last?.to === 'string' && (!id || !last.providerId || last.providerId === id) ? last.to : '';
  const matches = label ? providers.filter(p => p && (p.id === label || p.label === label)) : [];
  const providerId = id || (last ? (matches.length === 1 ? matches[0].id : '') : namedProviderId(raw, providers)
    || (!split.provider ? cfg.stewardProviderId || cfg.activeProvider : '')) || '';
  const known = providers.find(p => p && p.id === id), provider = label || (known ? serviceName(providers, known) : id || split.provider);   // the name the person gave it, not its id
  return { ...view, providerId, provider, status, signature: JSON.stringify([view.kind, providerId || provider, status]) };
}

function failureSentence(view, t, dispatched) {
  const name = receiptName(view.provider, t);
  const next = dispatched ? 'stewardShell.chat.checkDispatch'
    : view.kind === 'rejected' ? 'stewardShell.chat.failedProviderNext' : view.nextKey;
  const code = view.status ? ' (HTTP ' + view.status + ')' : '';
  return turnSentence(t, view.titleKey, name) + code + t('common.sentenceStop') + turnSentence(t, next, name);
}

function storedFailureView(message, config) {
  const segment = (Array.isArray(message.segments) ? message.segments : []).findLast(item => item && item.type === 'error');
  const routed = message.switches?.length || message.stewardReceipts?.length;
  if (!segment && !routed) return null;
  return stewardFailureView(segment?.errorClass, segment?.text || message.content, config, {
    providerId: message.providerId || segment?.providerId, switches: message.switches, error: routed ? 'steward.turn_failed' : '',
  });
}

function visitFocusOf(visit) { return focusThreadFor(visit?.threads); }

function renderDigestActs(row, visit, t, onboarding, renderActs) {
  const since = visit.away?.from, lead = visitFocusOf(visit);
  const stopped = since && (visit.threads || []).find(one => one?.state === 'stopped' && String(one.updatedAt || '') > since);
  const focus = lead?.state === 'needs_you' ? lead : stopped || lead;
  const previous = row.querySelector('.steward-act-group'), receipt = previous?.querySelector('.steward-receipt');
  const active = document.activeElement, restore = previous?.contains(active);
  const acts = [];
  if (focus?.sessionId) {
    const sessionTitle = threadShownTitle(focus, t('session.untitled'));
    acts.push({ kind: 'open_thread', sessionId: String(focus.sessionId), primary: true, sessionTitle,
      label: t('stewardShell.chat.openFocus', { title: stewardShortTitle(sessionTitle) }) });
  }
  acts.push(...onboarding);
  if (!receipt) acts.push({ kind: 'dismiss', label: t('stewardShell.chat.gotIt') });
  const buttons = renderActs(row, acts);
  if (!previous) return;
  if (buttons) {
    if (receipt) buttons.before(receipt);
    previous.replaceWith(buttons.parentNode);
  } else previous.querySelector('.steward-acts')?.remove();
  if (restore) {
    const target = [...(buttons?.children || [])].find(button => active.classList.contains(STEWARD_PRIMARY_CLASS)
      ? button.classList.contains(STEWARD_PRIMARY_CLASS) : button.textContent === active.textContent);
    (target || row.querySelector('.look-return-more summary')).focus({ preventScroll: true });
  }
}

function previewMotionId(state) {
  const status = state?.status, id = status?.previewMotionThread;
  return isNextLook() && status?.previewChannel === '4.0' && typeof id === 'string' && /^sess_[a-f0-9]{16}$/.test(id) ? id : '';
}

// A return can leave the earlier welcome in place. Keep just one invitation, outside the folded report.
function createMotionOffer(state, t, openClassicWindow, isStewardMode) {
  let active, thread;
  return row => {
    if (!row?.isConnected || typeof openClassicWindow !== 'function') return;
    const id = previewMotionId(state);
    if (active?.parentNode === row && thread === id) return;
    active?.remove();
    thread = id;
    active = id ? motionPreview(id, state, t, openClassicWindow, isStewardMode) : null;
    if (active) row.insertBefore(active, row.querySelector('.look-return-more'));
  };
}

// The view transition, the selected thread and its lazy shelf can finish in any order.
// A new user action takes priority over bringing the gallery to the front.
function motionPreview(id, state, t, openClassicWindow, isStewardMode) {
  const trial = el('div', 'look-motion-trial');
  const hint = t('look.shelf.trialHint', { drag: t('hl.drag.start') });
  const note = el('p', '', hint);
  note.setAttribute('role', 'status');
  const open = button('steward-act', t('look.shelf.trialOpen'), async () => {
    if (open.disabled || !open.isConnected || !isStewardMode() || previewMotionId(state) !== id) return;
    open.disabled = true;
    note.textContent = hint;
    const page = doc(), root = page.documentElement, pane = byId('toolPane'), results = byId('lookResultBtn');
    const request = new AbortController(), stop = () => request.abort();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15000)]);
    let loaded = false, switched = false, requested = false;
    function reveal() {
      if (signal.aborted) return;
      if (!open.isConnected || previewMotionId(state) !== id) return stop();
      if (root.getAttribute('data-shell-mode') !== 'classic') {
        if (switched) stop();
        return;
      }
      switched = true;
      if (!loaded) return;
      if (state.currentSession?.id !== id || !results?.isConnected || !pane?.isConnected) return stop();
      if (!requested) {
        requested = true;
        if (results.getAttribute('aria-expanded') !== 'true') results.click();
      }
      if (pane.dataset.sideView !== 'result' || results.getAttribute('aria-expanded') !== 'true') return;
      const expand = pane.querySelector('.look-shelf-expand');
      if (!expand || expand.closest('.look-works')?.dataset.sessionId !== id || expand.closest('[hidden]')) return;
      stop();
      expand.focus({ preventScroll: true });
      expand.click();
    }
    const observer = new MutationObserver(reveal);
    if (pane) observer.observe(pane, { childList: true, subtree: true, attributeFilter: ['data-side-view', 'hidden'] });
    if (results) observer.observe(results, { attributeFilter: ['aria-expanded'] });
    observer.observe(root, { attributeFilter: ['data-shell-mode', 'data-look'] });
    const takeOver = event => { if (event.target !== open) stop(); };
    for (const event of ['pointerdown', 'keydown', 'ruyi:thread-gone']) page.addEventListener(event, takeOver, { capture: true, signal });
    page.addEventListener('ruyi:thread-shown', reveal, { signal });
    signal.addEventListener('abort', () => { observer.disconnect(); open.disabled = false; }, { once: true });
    try {
      await openClassicWindow(id);
      loaded = true;
      reveal();
    } catch {
      if (!signal.aborted && isStewardMode()) note.textContent = t('look.work.unavailable');
      stop();
    }
  });
  trial.append(note, open);
  return trial;
}

// 117j UX-F2：引擎问题不写死一句话。后端对这两种情形早就各给了各自的人话（13h stewardResolveRoute：
// 「管家端点 X 不在 Provider 列表里，请到设置里改」／「管家本版只支持 OpenAI 兼容端点，当前主端点是 X」），
// 而前端此前把它们统统折成同一句 engineUnsupported —— 用户看不出该去改哪一个。
// 口径：**后端给了 message 就原文照登**（它比前端更知道是哪一种）；没给、或者不是页面的语言，才按
// 「管家端点配没配、配的那个在不在 Provider 列表里、有没有能用的端点」来说。
function engineProblemSay(info, state, t) {
  const message = sayable(String((info && info.message) || '').trim(), t);
  if (message) return message;
  const cfg = (state && state.config) || {};
  const configured = String(cfg.stewardProviderId || '').trim();
  const listed = (Array.isArray(cfg.providers) ? cfg.providers : []).some(p => p && p.id === configured);
  if (configured && !listed) return t('stewardShell.chat.engineNotListed', { provider: configured });
  if (configured) return t('stewardShell.chat.engineNotCompatible', { provider: configured });
  return !stewardEngineOffer(cfg) ? t('stewardShell.chat.needModel') : t(settingsChoose(cfg) ? 'stewardShell.chat.engineUnsupported' : 'stewardShell.chat.chooseModel');
}

export function createStewardConversation({
  api = async () => null,
  state = null,
  t = key => key,
  tCount = (key, count) => t(key + '.other', { count }),
  presence = null,
  // 117 走查：「改用『某端点』」按钮写 stewardProviderId 走这条注入回调（设置域的 saveConfigPartial），
  // 本模块因此不碰 /api/config（J1 锁：只调 116 已有路由）。缺席时按钮照样出现但会如实报「去设置」。
  setStewardProvider = null,
  isStewardMode = () => false,
  // 117e：头像菜单的「设置／记忆／行动流水」三项。本模块只负责【调用】——切页签、滚动、取数
  // 全在 steward-settings.js 里（对话区不认识设置页的任何 id，也不多一条 /api 路由）。
  openStewardPanel = null,
  // 121-K4（§2.2／§2.4）：头像菜单末项「整体切到 2.0」退役 —— 视角切换只在外框顶栏的分段钮
  // 一处（§2.4 原话「不再有『整体切到 2.0』『经典模式』两个钮」）。注入随之撤掉。
  // 117s-H2：交付卡上的「看全文」——与焦点栏标题旁那一枚走【同一个】入口：
  // openClassicWindow(sessionId)。121-K5：那个入口的正身是 js/shell-mode.js 的 openInWorkbench
  // （切视角 ＋ 打开该会话；117g 的返回标记与返回带整段退役）。抽屉拿到它是 steward-shell.js 的
  // drawer.setClassicWindow 那一行；本模块同样【只负责调用】，自己不 import 那两个模块
  // （不长出第二条切视角通道）。
  // **缺席时**（组合根还没接这根线，或 Node 里 await import 本模块）退到既有的
  // steward:open-thread —— 抽屉／「现在这一件」把那条线程打开，「看全文」就在它的标题旁边。
  openClassicWindow = null,
  // 117s-C（用户第九轮走查⑦「输出要支持 markdown、制图」）：管家的 say 用【全仓唯一】那条
  // markdown＋净化路径渲染 —— chat-render-primitives.js 的 renderMarkdownInto（trusted innerHTML
  // 只住在它里面）＋ highlightIn（代码高亮＋mermaid 懒加载，就是用户说的「制图显示」）。
  // 走【注入】不走 import：本模块因此仍然零 innerHTML、零新增 import（A1/A2 原样通过），
  // 且与经典壳六个消费面拿的是同一份渲染器（同一条净化口径，不长出第二个 markdown 通道）。
  // 缺席时全线回落 textContent —— 静态锁在 Node 里 await import 本模块（无 DOM、无渲染器），
  // 那条路必须照常走得通。
  renderMarkdownInto = null,
  highlightIn = null,
  humanizeToolName = name => name,   // 工具内部名 → 人话；与权限弹窗、事项待决同一个，由组合根注入
  // 122-L1b（36 号文 §2.13）：首跑向导。**走注入不走 import** —— 全仓唯一那个入口是
  // session-experience.js 的 openOnboardingWizard（工作台空态那枚「开始引导」点的也是它），
  // 由 steward-shell.js 从组合根手里转下来；本模块因此不新增一条 import（A2 锁：本域内相对路径）。
  // 缺席时那枚按钮照样不画（下面 onboardingActs 会一起判），Node 里 await import 本模块不受影响。
  openOnboardingWizard = null,
  renderFilePreviewInto = null,
  prepareDeliveryRevision = null,
} = {}) {
  const feedEl = () => byId('stewardFeed');
  const setPresence = patch => { try { presence && presence.set && presence.set(patch); } catch { /* presence 是旁路 */ } };
  // 117n-M1：doc/byId/el/button 从 steward-chips.js import（六个消费方零本地重复定义）。

  // ── 细节开关（头像菜单内；本机偏好，不同步服务端）────────────────────────────
  let detailsOn = false;
  try { detailsOn = localStorage.getItem(STEWARD_DETAILS_KEY) === '1'; } catch { detailsOn = false; }
  function setDetails(on) {
    detailsOn = on === true;
    try { localStorage.setItem(STEWARD_DETAILS_KEY, detailsOn ? '1' : '0'); } catch { /* 本机偏好不可用时只影响本次 */ }
    const feed = feedEl();
    if (feed) for (const node of feed.querySelectorAll('.steward-tools')) node.hidden = !detailsOn;
    return detailsOn;
  }

  // ── 117j W2-3：头像跟着话走（用户 2026-09-06 第二轮走查③，推翻 2026-09-05 §8.x「固定顶部」）──
  // 搬的是【同一个】 #stewardAvatar 节点，不复制 SVG —— 所以 117b 那套 presence 渲染
  // （data-state ＋ .pulse/.shake ＋ aria-live 文字）一个字都不用改，它写的还是同一个元素。
  // 历史管家消息左边留一个静态小圆点：由 CSS 的 .steward-avslot:empty::before 画，零 DOM、零 SVG 复制。
  //
  // **搬走之前必须先送回头部**：feed 一清（clearFeed）或某一行被移除（流失败的两处 removeChild）时，
  // 头像若还在那一行里就会跟着被销毁 —— 之后 byId('stewardAvatar') 恒 null，presence 再也画不出来。
  // 这是本条改动唯一的真陷阱，所以 park 在每个销毁点各调一次(clearFeed、流失败的两处、首跑那一行随语言重画)。
  function parkAvatar() {
    const avatar = byId('stewardAvatar');
    const header = byId('stewardHeader');
    if (!avatar || !header || avatar.parentNode === header) return false;
    header.insertBefore(avatar, header.firstChild);
    return true;
  }
  function moveAvatarTo(row) {
    const avatar = byId('stewardAvatar');
    if (!avatar || !row) return false;
    const slot = row.querySelector('.steward-avslot');
    if (!slot || avatar.parentNode === slot) return false;
    slot.appendChild(avatar);
    markStale(row);
    return true;
  }

  // 117l-B2 ④（用户第五轮走查 4「Ruyi 说的话…尤其是边边那个点」的后半条）：只有【最新】那一条
  // 管家消息是「现在这一句」，更早的几条是历史。历史行加 .is-stale，样式层把它们那一行按钮降成
  // 幽灵档 —— 行为一个字不改（仍然可点、仍然走同一个 runAct），只是不再和最新一条抢眼。
  // 判据就是「头像在谁那儿」：头像永远被 moveAvatarTo 搬到最新一条管家的话上，所以这里一处维护。
  function markStale(current) {
    const feed = feedEl();
    if (!feed) return 0;
    let count = 0;
    for (const row of feed.querySelectorAll('.steward-msg-ruyi')) {
      const stale = row !== current;
      row.classList.toggle('is-stale', stale);
      if (stale) count += 1;
    }
    return count;
  }

  // ── 气泡 ──────────────────────────────────────────────────────────────────────
  // 117l-B2 ④：把连续同一发言者的行标成一「组」。判据只看【前一行】是谁说的 —— 对话流是追加式
  // 渲染，天然只需要知道前面那一行，不用回头重排整条流。
  //   .is-group-start  这一行是本组第一行（组与组之间留 --sp-3，组内只留 feed 的 --sp-1）
  //   .is-group-end    这一行【目前】是本组最后一行；下一行同角色时由那一行把上一行的这个类摘掉
  // 组的左侧那道淡竖线画在哪几行、哪一组不画（头像所在的最新组），全由样式层按这两个类判，
  // 本函数不掺第三种状态。
  function markGroup(row, kind) {
    const previous = row.previousElementSibling;
    const sameSpeaker = Boolean(previous && previous.classList
      && previous.classList.contains(`steward-msg-${kind}`));
    row.classList.add('is-group-end');
    if (sameSpeaker) previous.classList.remove('is-group-end');
    else row.classList.add('is-group-start');
    return row;
  }

  // 流失败时那一行会被就地移除（本模块有两处）。移掉的永远是【末尾】那一行，所以补一句：把
  // 现在的最后一行重新封成组尾 —— 不补的话上一行会保留「我后面还有同伴」的状态，左侧那道锚线
  // 会往下多探出一个 gap 的空档。
  function resealGroups() {
    const feed = feedEl();
    const last = feed ? feed.lastElementChild : null;
    if (last && last.classList) last.classList.add('is-group-end');
    // F1：线程卡的「这一段到此为止」是同一件事的另一层（色条要不要向下多探一个 gap 靠它判），
    // 所以同一处一起封口 —— 少封这一刀，被移除那一行留下的色条会往下探进空档里。
    if (last && last.classList && last.classList.contains('is-thread')) last.classList.add('is-thread-end');
    return Boolean(last);
  }

  // 117s-C：把【管家的】一句话画进一个节点。有渲染器就走 markdown（标题／粗体／列表／表格／
  // 代码围栏／mermaid 都在这一条路上），没有就 textContent —— 两条路都不在本模块里碰 innerHTML。
  //   · `md` 类名是【经典壳同一套排版规则】（chat-narrative.css 的 .md 一族）：复用规则本体，
  //     而不是把取值抄第二份，这就是 27 号文 §11.13 D5 说的「同源取值」；
  //   · highlight=false 用在流式那一路：say 每来一段就整段重写（renderMarkdown 有 LRU 缓存，
  //     重画便宜），但代码高亮＋mermaid 只在【终态】跑一次，不必每个分片都来一遍。
  // 用户气泡、※ 里的依据与行动行【不】走这里：它们是用户原话与机器回执，被 markdown 吃掉就变形了。
  //   · 117s-H2：交付卡的正文（线程自己产出的那段话）也走这一个口 —— 它同样是模型写的、同样
  //     不可信，必须过【同一条】净化器；本模块因此仍然只有这一处渲染入口，不长出第二套。
  function paintSay(node, text, { highlight = true } = {}) {
    if (!node) return node;
    const say = String(text == null ? '' : text);
    if (typeof renderMarkdownInto !== 'function') { node.textContent = say; return node; }
    try {
      renderMarkdownInto(node, say, { conversation: true });
      if (node.classList) node.classList.add('md');
      if (highlight && typeof highlightIn === 'function') highlightIn(node);
    } catch { node.textContent = say; }   // 渲染器抛了也得把话说出来（诚实优先，§8.1 原则 2）
    return node;
  }

  // ── 折叠：一处实现，【只有交付卡一个调用方】（117s-H2）───────────────────────────────
  // 117s-H2 把折叠写在 fillDeliverable/deliverableActs 里；F4 曾把它抽出来给管家正文也用一次，
  // 117y-S3 又把管家正文那一路撤了（用户第十一轮拍板②）。抽出来的这份实现【原样留着】：判据
  // （行数 ＋ 一道实测溢出兜底）、类名（is-clamped）、按钮（.steward-deliverable-more，展开/
  // 收起两句话）全部仍然只有这一处，只是今天只有 fillDeliverable 在调它。
  // 折叠阈值仍是那个常量，样式层的高度仍是那个自定义属性（--steward-clamp-h）。
  function clampIfLong(node, text) {
    if (!node) return false;
    node.classList.add('is-clamped');
    const longEnough = String(text == null ? '' : text).split('\n').length > STEWARD_DELIVERABLE_LINES
      || (Number(node.scrollHeight) || 0) > (Number(node.clientHeight) || 0) + 2;
    if (!longEnough) node.classList.remove('is-clamped');
    return longEnough;
  }
  // whole: draws what was left out while it was folded, once, when somebody unfolds it.
  function collapseToggle(node, collapsible, whole = null) {
    let expanded = false;
    const more = button('steward-deliverable-more', t('stewardShell.chat.deliverableExpand'), () => {
      expanded = !expanded;
      if (whole) { whole(); whole = null; }
      node.classList.toggle('is-clamped', !expanded && collapsible);
      more.dataset.i18n = expanded ? 'stewardShell.chat.deliverableCollapse' : 'stewardShell.chat.deliverableExpand';
      more.textContent = t(more.dataset.i18n);
      more.setAttribute('aria-expanded', String(expanded));
      node.dispatchEvent(new CustomEvent('delivery:expand', { bubbles: true, detail: { expanded } }));
    });
    more.setAttribute('aria-expanded', 'false');
    more.dataset.i18n = 'stewardShell.chat.deliverableExpand';
    return more;
  }

  // ── F4 回复定型（设计稿画板「一条回复的解剖」的 2 与 4）────────────────────────────────
  // ② 首句即结论 —— 提示词层（06b）本来就要求这么写，所以渲染层只做【呈现】：给正文的第一个
  //    段落加 .is-lead，样式层把它抬成一行醒目的引子。**一个字都不改、一块都不挪**：不切句、
  //    不拆文本节点、不重排 markdown 块（第一块本来就是标题时不加 —— 它已经够重了）。
  // ④ 【117y-S3 撤掉】原来「正文超 8 行折起来 ＋ 一枚展开按钮」这一路没了。用户第十一轮拍板②：
  //    「管家的话最好不要用展开的二级菜单了，显示完吧」。话本来就是完整的，折叠只是逼用户为
  //    看完它多点一次；「让它少说」是提示词的事（同波 S2 在 06b 加了那条规矩），不是运行期把
  //    已经说出口的话再藏起来。所以这个函数现在【只做首句抬引子】，连正文长度都不看了
  //    （text 参数因此去掉 —— 想把折叠加回来的人得先把它加回来，改不动是故意的）。
  //    **交付卡的折叠保留**：那是线程自己写的交付【原文】（117s-H2 实测量到 2687 字），整段
  //    摊开会把管家的按语挤出屏幕。折叠那一处实现（clampIfLong／collapseToggle）一个字没动，
  //    只是从两个调用方减到 fillDeliverable 一个。「用户说的『管家的话』不含交付卡」是主会话
  //    替用户做的判断，写在这里好让下一刀能看见并推翻它。
  function finishSay(row, node) {
    if (!row || !node) return null;
    const lead = node.firstElementChild;
    if (lead && lead.tagName === 'P') lead.classList.add('is-lead');
    return null;
  }

  const place = feedPlace({ feedEl, t }), { toEnd, follow } = place;   // 人在对话流的哪儿、离开时停在哪、回来时底下有没有新的话（steward-away.js）

  const { rowCame, rowPressed, sinceReturn, placeAmong, inHand } = rowsOfPage();
  let feedRowRevision = 0, around = [], rowPlace = null;   // around：重画时留在屏上的几行；rowPlace：下一行排在谁前面（平时都空着，排在最后）
  function appendRow(kind) {
    const feed = feedEl();
    if (!feed) return null;
    const row = el('div', `steward-msg steward-msg-${kind}`);
    // 管家的每一行都留一个 36px 的槽：最新那一行装真头像。117l-B2 ④ 之前历史行的空槽由 CSS 的
    // :empty::before 画一个 8px 灰点 —— 十几轮之后左边就是一列点（用户第五轮走查 4 说的正是它）。
    // 现在空槽什么都不画，槽位（绝对定位的 36px）与行的 44px 左内边距原样保留，文字左缘不动。
    if (kind === 'ruyi') row.appendChild(el('span', 'steward-avslot'));
    feed.insertBefore(row, rowPlace); rowCame(row);
    feedRowRevision += 1;
    markGroup(row, kind);
    follow();   // 正在往上读的人不被新的一行拽走；自己发话的地方另外调 toEnd
    return row;
  }

  function appendUser(text) {
    const row = appendRow('user');
    if (!row) return null;
    row.appendChild(el('p', 'steward-say', String(text || '')));
    return row;
  }
  // 133e：这句话带的附件，名字列一行（真内容在管家回合里，与工作台的附件 pill 同一口径：只说带了什么）。
  // 单独一个函数、气泡正文那一行一字不动（用户原话仍是 textContent）。
  function appendAttachLine(row, attachments) {
    if (!row) return row;
    const names = (Array.isArray(attachments) ? attachments : []).map(a => String((a && a.name) || '')).filter(Boolean);
    if (names.length) row.appendChild(el('p', 'steward-attach-line', t('stewardShell.chat.attached', { names: names.join(t('stewardShell.chat.listSeparator')) })));
    return row;
  }

  // 「※」= 依据／影响范围／来源的浮层。默认收起；aria-expanded 跟着开合走，浮层本身是
  // role="dialog"（§8.4「依据收进句尾 ※」＋ §8.8 键盘可达）。
  // 117l D5（用户第四轮走查④「管家回复的※号没有正确的标明标题」）：浮层里原来是一串没头没尾的
  // 句子 —— 第一行是模型给的「依据」，后面几行是本回合【已经做掉】的动作回执，读者分不出哪句是哪。
  // 现在分两段各带一个小标题；两个小标题都只在对应内容非空时才渲染（没有的段落连标题一起不出现）。
  //   whyLines —— 依据（模型的 why ＋ 调用方补的同类说明，比如「其它候选：A、B」）
  //   doneLines —— 已办（actionWhyLines：本回合执行过的工具回执）
  function attachWhy(sayNode, why, doneLines, extraWhyLines) {
    const clean = list => (Array.isArray(list) ? list : []).map(line => String(line || '').trim()).filter(Boolean);
    const whyLines = clean([String(why || ''), ...(Array.isArray(extraWhyLines) ? extraWhyLines : [])]);
    const doneRows = clean(doneLines);
    const trigger = button('steward-why-btn', '※');
    trigger.setAttribute('aria-expanded', 'false');
    // §2.4 文字预算：屏幕上【只有一个 ※ 圆钮】（长相由 .steward-why-btn 那条 border-radius:50% 说），
    // 「依据与回执（N）」那几个字不上屏 —— N 进悬停文案与可访问名，读屏与鼠标都问得到，
    // 一屏的字却不多一个。浮层内容与 §8.4 的口径一个字没改。
    const whyCount = whyLines.length + doneRows.length;
    const whyLabel = whyCount
      ? t('stewardShell.chat.whyLabelCount', { label: t('stewardShell.chat.whyLabel'), n: whyCount })
      : t('stewardShell.chat.whyLabel');
    trigger.title = whyLabel;
    trigger.setAttribute('aria-label', whyLabel);
    const pop = el('div', 'steward-why-pop');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', t('stewardShell.chat.whyLabel'));
    pop.hidden = true;
    // 浮层内容的写手。32 号文 §4（M2）：开合交给两壳共用的 js/popover.js 之后，layer 模式会在开之前
    // 清空容器，所以内容得「随叫随写」；建的时候先写一遍 —— 收着的浮层里也照样是那些行（真机 e2e 的
    // lastWhy 就是「不管开着还是收着都读」），之后每一次开再由原语写一遍。
    function fillWhy() {
      while (pop.firstChild) pop.removeChild(pop.firstChild);
      if (!whyLines.length && !doneRows.length) pop.appendChild(el('p', 'steward-why-line', t('stewardShell.chat.whyEmpty')));
      if (whyLines.length) {
        pop.appendChild(el('h4', 'steward-why-h', t('stewardShell.chat.whyHeading')));
        for (const line of whyLines) pop.appendChild(el('p', 'steward-why-line', line));
      }
      if (doneRows.length) {
        pop.appendChild(el('h4', 'steward-why-h', t('stewardShell.chat.whyDone')));
        for (const line of doneRows) pop.appendChild(el('p', 'steward-why-line', line));
      }
    }
    fillWhy();
    // 32 号文 §4（M2）：开合本身（Esc／点外／焦点归还锚点／同一时刻只允许一个浮层）交给两壳共用的
    // js/popover.js。※ 是【就地节点】（.steward-why-pop 靠 .steward-msg-ruyi 那套已定的 CSS、靠节点
    // 自己的 [hidden] 开合），所以传 opts.layer：不新建 .popover、不外挂 body、关闭只 [hidden] = true
    // 不 remove —— 容器、类名、role、aria 一个字不改。117j UX-F4 那条「点开后焦点还在触发按钮上，
    // 挂在浮层自己身上的 Esc 形同虚设」由原语的 document 捕获监听接管；锚点就是这枚 ※，所以三条关闭
    // 路径（Esc／点外／再点一次）焦点都照旧还给句尾那枚按钮，不在这里再来一次。
    let releaseWhyEscape = null;
    const closeWhy = () => {
      if (popoverAnchor() !== trigger) return false;   // 这一张 ※ 没开着（开着的是别人的浮层）
      closePopover();
      return true;
    };
    // 任何一条关闭路径（Esc／点外／自己关／被下一个浮层顶掉）都到这里：摘 aria、注销 Esc 层。
    const forgetOpenWhy = () => {
      trigger.setAttribute('aria-expanded', 'false');
      if (releaseWhyEscape) { releaseWhyEscape(); releaseWhyEscape = null; }
    };
    trigger.addEventListener('click', () => {
      const mount = pop.parentNode;   // 就地浮层：调用方把返回值挂进那一行之后才可能有人点它
      if (!mount) return;
      popover(trigger, () => { fillWhy(); }, {
        layer: { mount, node: pop },
        onOpen: () => {
          trigger.setAttribute('aria-expanded', 'true');
          // 117j UX-F4：管家壳的 Esc 只有 steward-shell.js 那一处监听（走 stewardEscapeStack），
          // 所以这张浮层照旧要 push 自己那一个关闭器 + owns —— 改走 popover 之后这条接线【不能省】：
          // 少了它就「Esc 关不掉」，或者两路各关一层。
          releaseWhyEscape = stewardEscapeStack.push(closeWhy,
            node => Boolean(node && (pop.contains(node) || trigger.contains(node))));   // 117k：点别处收回
        },
        onClose: forgetOpenWhy,
      });
    });
    // 117s-C：markdown 渲染之后 sayNode 里装的是块级元素，※ 直接挂在 sayNode 上会掉到新的一行。
    // 挂进最后那个 <p> 里（句尾原位，与纯文本时代逐像素一致）；最后一块不是段落（代码块、表格、
    // 图）时不硬塞，让它老老实实另起一行。
    const tail = sayNode.lastElementChild;
    if (tail && tail.tagName === 'P') tail.appendChild(trigger);
    else sayNode.appendChild(trigger);
    return pop;
  }

  function appendSteward(say, why, doneLines, extraWhyLines) {
    const row = appendRow('ruyi');
    if (!row) return null;
    moveAvatarTo(row);   // W2-3：头像永远在【最新】一条管家的话旁边
    const sayNode = el('p', 'steward-say', '');
    row.appendChild(sayNode);
    paintSay(sayNode, say);   // 117s-C：先渲染再挂 ※（renderMarkdownInto 会整段重写这个节点）
    finishSay(row, sayNode);   // F4：首句抬成引子（在挂 ※ 之前，※ 仍在句尾）；117y-S3 之后不再折叠
    row.appendChild(attachWhy(sayNode, why, doneLines, extraWhyLines));
    follow();
    return row;
  }

  // 灰字回执：整行按钮换成一句话（§8.4「按钮落定后」列）。
  // F5b：第三个可选参数是一枚字形名（撤回落定那一句用 done 的对勾 = 设计稿里的「✓ 已撤回」）。
  // 不传就还是原来那句纯灰字 —— 其余两个调用方（dismiss 回执、换 Provider 回执）一个字没动。
  // 图标插在文字【前面】且 icon() 自带 aria-hidden，所以这一行的 textContent 逐字不变。
  function settleRow(actsRow, text, glyph) {
    if (!actsRow || !actsRow.parentNode) return;
    const receipt = el('p', 'steward-receipt', text);
    const mark = glyph ? icon(glyph, 12) : null;
    if (mark) receipt.insertBefore(mark, receipt.firstChild);
    const need = [...actsRow.parentNode.children].find(node => node.classList.contains('steward-act-need'));
    if (need) need.remove();   // 「要你点一下才生效」：已经点过了，留着会和回执打架
    actsRow.parentNode.replaceChild(receipt, actsRow);
    return receipt;
  }

  // 123-P1 ①（38 号文；用户 2026-09-14 真机取证）：契约不完整那一轮的**系统回执**。
  // 后端 13o/13q 判出「模型没给必填的 why」时在回执与落盘章上盖 contractIncomplete，这里把它
  // 说给用户听：那一轮它一个动作都没做，话里「我已经递过去了／按钮就在下面」全部不作数。
  // 形状用既有的 .steward-receipt（settleRow 那一族的同一件灰字），**不是按钮**——用户此刻没有
  // 任何可点的东西，给一枚按钮反而是第二次撒谎。与 settleRow 的区别只有一个：它替换的是一整行
  // 按钮，而这里压根没有按钮行可替换，所以是直接追加。
  function appendContractReceipt(row) {
    if (!row) return null;
    const receipt = el('p', 'steward-receipt', t('stewardShell.chat.contractIncomplete'));
    receipt.dataset.receipt = 'contract';   // 判据面：与「点完落定」那种回执分得开
    row.appendChild(receipt);
    return receipt;
  }

  // ── 按钮（按线程分组，主动作唯一）──────────────────────────────────────────────
  function captureStopAct(act) {
    if (!act || act.tool !== 'steward_thread_stop') return act;
    const args = { ...(act.args || {}) };
    if (args.expectedExecution && typeof args.expectedExecution === 'object') args.expectedExecution = { ...args.expectedExecution };
    return { ...act, args };
  }
  const actButtons = new WeakMap();   // 按钮 → { choice, need, stays }；stays = 去看线程、开引导这类按不完的
  // 落定一枚：它和它的另一个答案收起，换成一行回执。整排都没有要做的事了才整排换掉；「去线程里看」始终留着。
  function settleAct(actsRow, btn, text, done = true) {
    const mine = actButtons.get(btn), box = actsRow && actsRow.parentNode;
    if (!box) return;
    if (!mine) return settleRow(actsRow, text);
    const left = () => [...actsRow.children].filter(node => actButtons.has(node));
    for (const node of left()) if (actButtons.get(node).choice === mine.choice) { actButtons.get(node).done = done; node.remove(); }
    // 事情都办完了，剩下的「知道了 / 先不用」没有什么好答的了。
    if (!left().some(node => !actButtons.get(node).stays && !actButtons.get(node).dismiss)) for (const node of left()) if (actButtons.get(node).dismiss) node.remove();
    if (!actsRow.children.length) return settleRow(actsRow, text);
    if (!left().some(node => actButtons.get(node).need)) [...box.children].find(node => node.classList.contains('steward-act-need'))?.remove();
    return box.insertBefore(el('p', 'steward-receipt', text), actsRow);
  }
  const pressed = pressedBook();
  // 同一条回复也可能画在另一个窗口里：按下去的这一刻再看一眼记录，在那边按过的，这里不再办第二遍。
  function pressedElsewhere(row, btn) {
    for (const other of row.querySelectorAll('.steward-act')) {
      if (actButtons.has(other) && pressed.was(row.dataset.createdAt, actButtons.get(other).at)) { other.disabled = true; other.classList.remove(STEWARD_PRIMARY_CLASS); }
    }
    return btn.disabled;
  }
  const notePressed = (row, drawn) => pressed.note(row.dataset.createdAt, new Map([...drawn].map(([at, btn]) => [at, actButtons.get(btn).done ? 'done' : btn.isConnected && !btn.disabled ? 'open' : ''])));
  const actLabel = act => { const own = permissionActText(act, state, t); return own ? own.label : serverActText(act, t); };
  function renderActs(row, acts, onSettled, visible = () => true, reply = null) {
    const said = Array.isArray(acts) ? acts : [], list = actsDrawn(said, reply, visible);
    if (!row || !list.length) return null;
    const drawn = new Map();   // 第几枚 → 它的按钮
    // 每样东西一组：线程的组头写明是哪条，按下一枚只落定这一组，别的组留着。只有一枚、又只是去看线程时不加组头。
    const groups = new Map();
    list.forEach((act, index) => { const key = actSubject(act, index); groups.set(key, [...(groups.get(key) || []), act]); });
    // 「知道了 / 先不用」这类只表态的：只有一道选择时就是它的另一个答案，并进那一组。
    if (groups.size === 2 && groups.get('')?.every(act => act.kind === 'dismiss')) { const [choice] = [...groups.keys()].filter(Boolean); groups.set(choice, [...groups.get(choice), ...groups.get('')]); groups.delete(''); }
    const named = list.length > 1 || (list[0].kind === 'tool' && Boolean(list[0].about));
    const choices = new Map(list.map((act, index) => [act, actChoice(act || {}, index)])), stays = act => isNavigationAct(act) || (act && act.kind === STEWARD_ONBOARDING_ACT);
    const things = new Set(list.filter(act => act && act.kind !== 'dismiss' && !stays(act)).map(act => choices.get(act)));
    if (things.size === 1) for (const act of list) if (act && act.kind === 'dismiss') choices.set(act, [...things][0]);
    let primaryTaken = false, lastRow = null;
    for (const group of groups.values()) lastRow = renderActGroup(group);
    return lastRow;
    function renderActGroup(group) {
    const about = named ? String((group[0] && group[0].about) || '') : '';
    const box = el('div', 'steward-act-group');
    if (about) box.appendChild(el('p', 'steward-act-about', about));
    const needs = group.map(act => act && act.need).filter(Boolean), need = needs.find(one => one !== 'agreed_step') || needs[0];   // 170-6：「只做这一步」不能盖住「现在就放开」那一枚
    const actsRow = el('div', 'steward-acts');
    // 只差他点一下、也只有这一件：一行问句加按钮（「重试「论文第四章翻译」？ [重试]」），不再另解释。别的原因照旧说一句。
    const choicesHere = group.filter(act => act && act.kind !== 'dismiss');
    if (about && ['confirm_required', 'self_serve_off'].includes(need) && choicesHere.length === 1 && choicesHere[0].kind === 'tool') {
      box.querySelector('.steward-act-about').remove();
      actsRow.appendChild(el('span', 'steward-act-ask', t('stewardShell.acts.ask', { action: actLabel(choicesHere[0]) || t('stewardShell.acts.open'), about })));
    } else if (need) box.appendChild(el('p', 'steward-act-need', t(STEWARD_ACT_NEEDS[need] || STEWARD_ACT_NEEDS.confirm_required)));
    for (const original of group) {
      const act = captureStopAct(original);
      const at = said.indexOf(original);
      const origin = reply && row.dataset.createdAt && launchProposal(act) ? { createdAt: row.dataset.createdAt, index: at } : null;
      const label = actLabel(act) || t('stewardShell.acts.open');
      const btn = button('steward-act', label, () => {
        if (pressedElsewhere(row, btn)) { showActProblem(actsRow, t('stewardShell.chat.errHandled')); return; }
        rowPressed(row, Infinity);   // 还没落定（也许正等着确认）：这一行谁也不拿走
        // 真的发出去的那一刻才记：确认面板开着时关掉页面，这一枚没有按成，回来还要在。面板开着的工夫别的窗口也许已经办了，再看一眼。
        const goes = () => { const free = !pressed.was(row.dataset.createdAt, at); if (free) notePressed(row, drawn); return free; };
        void runAct(act, actsRow, btn, onSettled, origin, goes).finally(() => { rowPressed(row); notePressed(row, drawn); });
      });
      if (act?.kind === 'tool') drawn.set(at, btn);
      actButtons.set(btn, { at, choice: choices.get(original), need: act && act.need, stays: stays(act), dismiss: act?.kind === 'dismiss' });
      // 主动作只有一个（后端已归一过 primary；这里再守一道，防手工构造的 acts 出现第二个金色按钮）。
      if (act && act.primary === true && !primaryTaken) { btn.classList.add(STEWARD_PRIMARY_CLASS); primaryTaken = true; }
      if (act && (act.answer || act.about)) btn.title = act.answer || act.about;   // 答案太长时按钮上只有一段，整句在这里和确认面板里
      actsRow.appendChild(btn);
    }
    box.appendChild(actsRow);
    row.appendChild(box);
    return actsRow;
    }
  }

  // 「改一下」不出表单：只把焦点交回输入框并换 placeholder（§8.4 提议行末列）。
  function isChangeAct(act) {
    const label = String((act && act.label) || '');
    return label === t('stewardShell.acts.change') || label === '改一下' || label === 'Change it';
  }
  function focusComposerForChange() {
    const input = byId('stewardComposerInput');
    if (!input) return;
    input.placeholder = t('stewardShell.compose.placeholderChange');
    input.focus();
  }

  // 117v-V1 ②（用户第十轮走查②「在会话中点开这些线程后，那个按钮就失效了，但是从 2.0 返回又会
  // 出现」）：**导航不是表态**。「知道了」这类表态是一次性的 —— 点完落成灰字回执，再点一次没有
  // 意义；而「打开线程」没有任何副作用，从 2.0 视窗回来还要再点同一枚按钮，它本来就该反复点。
  function isNavigationAct(act) {
    return Boolean(act) && act.kind === 'open_thread';
  }

  function launchLink(sessionId) {
    return button('steward-act', t('stewardShell.chat.openThread'), () => openThread(sessionId));
  }
  async function runAct(act, actsRow, btn, onSettled, origin, goes = () => true) {
    if (!act || typeof act !== 'object') return;
    act = captureStopAct(act); // Freeze the observed target before the asynchronous confirmation.
    if (act.kind === 'dismiss' && isChangeAct(act)) { focusComposerForChange(); return; }
    // 122-L1b（36 号文 §2.13）：STEWARD_ONBOARDING_ACT 是【纯前端】的一枚 —— 后端 13h stewardRunAct
    // 只认 open_thread／dismiss／tool 三种 kind，把它发过去只会换回一条 unknown_act。所以在这里就地
    // 落定：开向导（组合根注入的那一个，与工作台空态那枚「开始引导」是同一个入口），不发请求、
    // 不落回执 —— 向导自己就是回执，关掉之后按钮该还在（没配完就还该有）。
    if (act.kind === STEWARD_ONBOARDING_ACT) {
      try { openOnboardingWizard && openOnboardingWizard(stewardEngineReady(state && state.config) ? {} : { startStep: 'engine' }); } catch { /* 向导打不开不该掀翻对话流 */ }   // 还没接模型：直接从「用哪种引擎」那一步开始
      return;
    }
    // 107-S1 ④（46 号文 §5 ⑦b H1）：**confirm 族按下去之前先问一次**。判据是服务端挂的
    // act.confirmItems（13o／13p 由 06i stewardActConfirmSpec 派生，模型碰不到它）——
    // 不是按 label 文字、也不是按工具名在前端另立一张表。清单是纯文本，面板只 textContent。
    // 取消／✕／Esc／点背影一律回 false：**一个请求都不发**（这一枚按钮就是 confirm 档的钥匙）。
    // 先置灰再问：面板开着的时候这一枚不该还能再按出第二张面板；取消后恢复可点（用户可以再想想）。
    if (btn) btn.disabled = true;
    // act.confirm === 'decide' 的（放行一步、替用户答一道题）一律先问，服务端没给明细也问。
    const { schedule, items, fields } = prepareActConfirmation(act, state, t, humanizeToolName);
    if (act.confirm === 'decide' || (Array.isArray(items) && items.length)) {
      const agreed = await confirmDanger({ name: act.confirm !== 'decide' ? 'stewardActConfirm' : act.args?.action === 'answer' || act.tool === 'steward_thread_continue' ? 'stewardAnswerConfirm' : 'stewardDecideConfirm', fields, listItems: items });
      if (!agreed) { if (btn) btn.disabled = false; return; }
    }
    if (!goes()) { showActProblem(actsRow, t('stewardShell.chat.errHandled')); return; }
    try {
      const payload = { act: schedule ? { ...schedule, scheduleFullAutoConfirmed: true } : act };
      if (origin) payload.origin = origin;
      const response = await api('/api/steward/act', { method: 'POST', body: JSON.stringify(payload) });
      const result = response && response.result;
      const stopReceipt = act.tool === 'steward_thread_stop' ? stewardStopReceiptOf(result) : null;
      if (stopReceipt && stopReceipt.outcome === 'unknown') {
        showActProblem(actsRow, stewardStopReceiptText(stopReceipt, t));
        if (btn) { btn.disabled = true; btn.classList.remove(STEWARD_PRIMARY_CLASS); }
        return;
      }
      if (!response || response.ok !== true || (act.kind === 'tool' && (!result || typeof result.ok !== 'boolean'))) {
        showActProblem(actsRow, t('stewardShell.chat.actUnconfirmed'));
        // A lost receipt may follow a successful write: do not invite duplicates.
        // 导航（open_thread）不写任何东西，没有「重复执行」可言 —— 按 117v-V1 ② 保持可点，让用户再试一次。
        if (btn) { if (isNavigationAct(act)) btn.disabled = false; else { btn.disabled = true; btn.classList.remove(STEWARD_PRIMARY_CLASS); } }
        return;
      }
      if (uncertainLaunch(act.tool, result)) {
        // 会话已写入，原派发按钮不能再发一次请求，用户仍可反复打开它核对。
        showActProblem(actsRow, t('stewardShell.chat.launchUnconfirmed'));
        if (btn) btn.replaceWith(launchLink(result.sessionId));
        return;
      }
      if (result && result.ok === false && (!stopReceipt || stopReceipt.outcome !== 'noop')) {
        // 117l-B2 ⑤：查表那一步搬进 stewardActErrorMessage（多一条 steward.queued 要插 wait.label），
        // 表外仍然落到 errGeneric 并把原始 error 原样带出去。
        const message = (stewardErrorCode(result.error) === 'invalid_request' ? sayable(stewardErrorText(result.message), t) : stewardErrorCode(result.error) === 'value_invalid' ? apiErrorSentence({ code: 'question.value_invalid', params: result.params }, t) : '') || stewardActErrorMessage(result.error, t)
          || t('stewardShell.chat.errGeneric', { error: stewardResultReason(result, t) });
        // 这条请求别处已经答过、或者过期了：再按多少次都一样，把它的按钮收起来。
        if (['stewardShell.chat.errHandled', 'stewardShell.chat.errAskChanged'].includes(stewardActErrorKey(result.error))) { actsRow?.parentNode?.querySelector('.steward-act-problem')?.remove(); settleAct(actsRow, btn, message, false); return; }
        showActProblem(actsRow, message); if (btn && ['choose_by_option', 'thread.waits_answer'].includes(stewardErrorCode(result.error))) { btn.replaceWith(launchLink(result.sessionId)); return; }   // 这句话再按也递不进去：那张卡在线程里
        if (btn) {
          btn.disabled = ['invalid_request', 'not_allowed', 'not_found', 'payload_forbidden_key', 'config.conflict', 'scope_requires_thread', 'agreement_changed', 'memory_changed'].includes(result.error);
          if (btn.disabled) btn.classList.remove(STEWARD_PRIMARY_CLASS);
        }
        return;
      }
      // ② 纯导航：**不落回执、不消费按钮行**，把这一枚恢复成可点的（下次还要再点）。
      // 其余 kind 照旧一次性落定成灰字回执。
      actsRow?.parentNode?.querySelector('.steward-act-problem')?.remove();
      const receiptHost = actsRow?.parentNode;
      if (origin && result?.dispatch === 'accepted' && recordedLaunch({ tool: act.tool, result })) {
        const line = settleAct(actsRow, btn, receiptFor(act, result));
        if (line) {
          line.dataset.receipt = 'action';
          line.dataset.receiptState = stewardActionReceiptState(result);
          line.dataset.dispatch = 'accepted';
          line.append(' ', launchLink(result.sessionId));
        }
        onSettled?.(act, response);
        return;
      }
      if (isNavigationAct(act)) {
        if (btn) btn.disabled = false;
        if (act.sessionId) openThread(act.sessionId);
      } else {
        settleAct(actsRow, btn, stopReceipt ? stewardStopReceiptText(stopReceipt, t) : receiptFor(act, result));
      }
      if (!isNavigationAct(act) && settingsReceiptOf(result)) {
        appendSettingsReceipt(receiptHost, result, { t, api });
        refreshSettingsAfterReceipt();
      }
      if (typeof onSettled === 'function') onSettled(act, response);
    } catch (error) {
      const info = apiErrorInfo(error);
      const code = stewardErrorCode(info || error);
      const invalid = ['invalid_request', 'not_allowed', 'not_found', 'payload_forbidden_key', 'config.conflict', 'scope_requires_thread'].includes(code);
      showActProblem(actsRow, invalid ? (code === 'invalid_request' ? sayable(stewardErrorText(info || error), t) : '') || stewardActErrorMessage(code, t) || t('stewardShell.chat.errUnavailableAct')
        : t('stewardShell.chat.actUnconfirmed'));
      if (btn) { if (isNavigationAct(act) && !invalid) btn.disabled = false; else { btn.disabled = true; btn.classList.remove(STEWARD_PRIMARY_CLASS); } }
    }
  }

  // 117 走查（用户 2026-09-06）：管家「跟随主端点」而主端点是命令行引擎时，每一句都被 409 挡回；
  // 之前把 JSON 信封原样打进对话流，用户以为管家坏了。现在识别这一个稳定码，给一句人话和两个按钮：
  // 「改用『某端点』」（用户确认并保存管家专用的端点、模型后重试）与「去设置」。
  function engineProblemInfo(error) {
    const info = apiErrorInfo(error);
    return (info && info.code === 'steward.unsupported_engine') ? info : null;
  }
  // 管家这一回合没答上来，是服务商那边的原因：说清是什么事，给下一步。修前屏上是一段「HTTP 401: {"error":…}」，
  // 刷新之后又变成「这条回答没有写完，读不出来」。
  function paintFailure(row, node, view, retry, actions) {
    const say = node || row.querySelector('.steward-say') || row.appendChild(el('p', 'steward-say', ''));
    const dispatched = Array.isArray(actions) && actions.some(recordedLaunch);
    const why = say.querySelector('.steward-why-btn');
    say.textContent = failureSentence(view, t, dispatched);
    if (why) say.appendChild(why);
    const actsRow = el('div', 'steward-acts');
    for (const action of view.actions) {
      const settings = action !== 'retry';
      if (!settings && (!retry || dispatched)) continue;
      if (settings && typeof openStewardPanel !== 'function') continue;
      const act = button('steward-act' + (settings ? '' : ' is-retry'), t(action === 'retry' ? 'stewardShell.chat.retry' : action === 'fixKey' ? 'error.turn.fixKey' : 'error.turn.openProviders'), () => {
        if (settings) { openStewardPanel('providers', view.providerId); return; }
        if (resetBusy) return;
        actsRow.remove();
        retry();
      });
      if (!actsRow.childElementCount) act.classList.add(STEWARD_PRIMARY_CLASS);
      actsRow.appendChild(act);
    }
    if (actsRow.childElementCount) row.appendChild(actsRow);
  }

  function showEngineProblem(retry, info) {
    const row = appendSteward(engineProblemSay(info, state, t), '');
    if (!row) return null;
    const actsRow = el('div', 'steward-acts');
    const candidate = stewardEngineOffer(state?.config);
    if (candidate) actsRow.appendChild(stewardEngineButton({ candidate, state, t, actsRow, setStewardProvider, showActProblem, settleRow, retry }));
    if (typeof openStewardPanel === 'function') {
      actsRow.appendChild(button('steward-act', t('stewardShell.chat.openSettings'), () => openStewardPanel('')));
    }
    row.appendChild(actsRow);
    return row;
  }

  function showActProblem(actsRow, message) {
    if (!actsRow) return;
    let note = actsRow.parentNode && actsRow.parentNode.querySelector('.steward-act-problem');
    if (!note) {
      note = el('p', 'steward-act-problem');
      if (actsRow.parentNode) actsRow.parentNode.insertBefore(note, actsRow);
    }
    note.textContent = message;
  }

  function receiptFor(act, result = null) {
    if (!act) return t('stewardShell.chat.acked');
    if (act.kind === 'dismiss') return t('stewardShell.chat.acked');
    // 117j UX-F5：回执要说【线程的名字】，不是按钮上那句话。act.label 是「打开「X」」，直接套进
    // 「打开了…」就成了「打开了「打开「X」」」。构造 act 的两处（renderDigest / renderPending）现在
    // 顺手带上 sessionTitle，这里优先读它；老载荷没有就仍然回落到 label（不比修前更差）。
    // 117v-V1 ② 起【runAct 不再为 open_thread 要回执】（导航可反复点，见 isNavigationAct），
    // 所以这一支目前没有调用方。本函数是 act→回执文案的全表，缺一支比留一支更容易误导下一个人：
    // 哪天再有别的面要为「打开了哪条线程」写一句话，口径就在这里，不必重新想一遍。
    if (act.kind === 'open_thread') return t('stewardShell.chat.opened', { title: stewardShortTitle(act.sessionTitle || act.label || act.sessionId) });
    const launch = launchReceiptText(act.tool, result, t);
    if (launch) return launch;
    if (act.kind === 'tool' && act.tool === 'steward_thread_continue') {
      return t('stewardShell.chat.handedOff', { title: stewardShortTitle(act.about || (act.args && act.args.sessionId) || act.sessionId) });
    }
    const done = t('stewardShell.chat.actDone', { label: actLabel(act) });
    // 换了工作文件夹、旧文件夹里有 HyperLink 作品（服务端 worksStayedIn）：说一句它们留在那边。
    return result && result.worksStayedIn ? done + ' ' + t('workspace.switch.worksStay', { directory: String(result.worksStayedIn) }) : done;
  }

  // 2026-09-24（用户：「打开线程点击了会像没有反应一样……有按钮的话默认直接打开工作台里的对应线程」）：
  // 用户按下的「打开」＝去工作台看这条线程（组合根注入的 openInWorkbench：切视角 ＋ openSession）。
  // 修前它只派 steward:open-thread → 右栏换焦点；而管家回合一结束右栏早就停在这条上了（finishReply
  // 的 focusThread），再点一次屏幕上什么都不动。事件路仍在：注入缺席时回落它（右栏／覆盖式抽屉接）。
  // 管家【自己】换焦点走的仍是 focusThread（派 steward:focus-thread），不进工作台。
  function openThread(sessionId) {
    const id = String(sessionId || '');
    if (!id) return '';
    if (typeof openClassicWindow === 'function') {
      try { void openClassicWindow(id); return id; } catch { /* 掉到下面那条既有通道 */ }
    }
    try { doc().dispatchEvent(new CustomEvent(STEWARD_OPEN_THREAD_EVENT, { detail: { sessionId: id } })); } catch { /* 无 CustomEvent 的宿主 */ }
    return id;
  }
  // auto：不是人点的，是管家这一轮开／续了它。人正在别的线程里写字或做决定时，右栏不跟过去（steward-drawer.js yields），卡头上有「打开」。
  // asked：人点了要看这一条，右栏是滑出层的宽度（1000–1180）里看板替他滑出来；把话交给线程也走这里，那不是要看它，不带。
  // since：这件事交出去时人选到第几条了（beside.js chosenSoFar）。回来时人已经另选了一条，眼前那条不换。
  let chosenThen = 0;
  function focusThread(sessionId, auto = false, asked = false, since = undefined) {
    const detail = { sessionId: String(sessionId || ''), auto, asked, since };
    try { doc().dispatchEvent(new CustomEvent(STEWARD_FOCUS_THREAD_EVENT, { detail })); } catch { /* 同上 */ }
  }

  // 117s-C（用户第九轮走查⑦「返回消息没有区分」）：收件箱触发的那一条回复，在话的【上面】加一枚
  // 「来自线程『X』」的小头 —— 用户自己问的那条什么都不加（不加噪音就是最好的区分）。
  // 点它 = steward:focus-thread，与「打开」按钮走同一个事件，不新增第二条聚焦通道。
  function attachSource(row, source) {
    if (!row || !source || !source.sessionId) return null;
    const label = t('stewardShell.chat.fromThread', { title: stewardShortTitle(source.title || source.sessionId) });
    const chip = button('steward-source', label, () => focusThread(source.sessionId, false, true));
    chip.setAttribute('aria-label', label);
    chip.dataset.sessionId = source.sessionId;
    const say = row.querySelector('.steward-say');
    if (say) row.insertBefore(chip, say);
    else row.appendChild(chip);
    return chip;
  }

  // ── F1 线程卡（27 号文 §11.13.1「线程即频道」）──────────────────────────────────────────
  // 「一张卡」不是一个新盒子：对话流仍然是一列平铺的 .steward-msg（§8.1「少一个盒子」，也是
  // 117s-H2 的交付卡定的调子）。合成靠三个类＋一个色号，和 117l-B2 ④ 的分组一模一样的追加式做法：
  //   .is-thread        这一行属于某条线程（画 3px 色条；管家本人的话没有这个类，也就没有色条）
  //   .is-thread-start  这一段的第一行 —— 卡头只长在它身上
  //   .is-thread-end    这一段【目前】的最后一行；下一行还是同一条线程时由那一行把它摘掉
  // 与既有分组规则的关系（本刀必须交代清楚的那一条）：**分组照旧，色条更强**。
  //   · 间距完全不动：组间 --sp-3 ＋ 组内 --sp-1 仍由 markGroup 的 is-group-start/end 说了算；
  //   · 那道淡竖线在 .is-thread 的行上【让位】给色条（样式层一条 content:none）—— 一行只能有
  //     一个锚：头像所在的最新那一组不画竖线是同一条道理（117l-B2 ④ 的原话「再来一道竖线就是
  //     两个锚」）。线程段永远落在同一个说话人的组【之内】，所以两者不会互相撕开。
  // 117u-G1：色号登记搬到模块级的 stewardThreadHueFor（见文件头那一段）——本闭包不再自持一张表，
  // 抽屉与看板问同一个函数拿同一个号，同一条线程三面同色。这里【只读不算】。
  function markThread(row, sessionId) {
    const id = String(sessionId || '');
    if (!row || !id) return null;
    row.dataset.thread = id;
    row.dataset.threadHue = String(stewardThreadHueFor(id));
    row.classList.add('is-thread');
    row.classList.add('is-thread-end');
    const previous = row.previousElementSibling;
    const sameThread = Boolean(previous && previous.classList && previous.classList.contains('is-thread')
      && previous.dataset && previous.dataset.thread === id);
    if (sameThread) previous.classList.remove('is-thread-end');
    else row.classList.add('is-thread-start');
    return row;
  }

  // 相对时间的人话交给平台（见 stewardAgoParts 的头注）：算不出来就整段不说。
  // 60 秒以内说「刚刚」，与左栏行、右栏同一条界线。
  function agoLabel(iso) {
    return Date.now() - Date.parse(String(iso || '')) < 60000 ? t('rail.justNow') : stewardAgoLabel(iso, doc() && doc().documentElement ? doc().documentElement.lang : '');
  }

  // 卡头（占位先上屏，事实随后填）。121-K6b 按 §2.4 文字预算收成五样，一样不多：
  //   色点 · 任务名（多线程任务时「任务 › 线程」）· 五态药丸 · 相对时间 · 一枚图标钮「在工作台打开」。
  // **去掉的是模型名**（原来「最后动静 · 模型」拼在一起）—— 那是配置，不是叙事（§2.4 原话）；
  // 它在工作台线程头的 chip 行里有唯一那一处，卡头不印第二遍。
  // 面包屑只在【多线程任务】时出现（与 K5 的工作台线程头同一条判据：row.threadCount > 1），
  // 事实来自 steward-board.js 登记的那张表 —— 本模块不发第二发 /api/missions。
  // 药丸、面包屑、相对时间默认 hidden —— 说不死的那几样宁可不出现，也不留空壳。
  function attachThreadHead(row, source) {
    if (!row || !row.classList.contains('is-thread-start')) return null;
    const head = el('div', 'steward-thread-head');
    head.appendChild(el('span', 'steward-thread-dot'));
    const crumb = el('span', 'steward-thread-crumb');
    crumb.hidden = true;
    head.appendChild(crumb);
    const name = el('span', 'steward-thread-name', stewardShortTitle(source.title || source.sessionId));
    head.appendChild(name);
    const state = el('span', 'steward-thread-state');
    state.hidden = true;
    head.appendChild(state);
    const meta = el('span', 'steward-thread-meta');
    meta.hidden = true;
    head.appendChild(meta);
    // §2.4：卡头那一枚是【图标钮「在工作台打开」】（悬停出字），走的是 K5 收成一处的
    // openInWorkbench（这里的 fullTextOf 就是它的调用点，注入缺席时回落到「打开焦点」）。
    const openLabel = t('stewardShell.chat.openInWorkbench');
    const open = button('steward-thread-open', '', () => fullTextOf(source.sessionId));
    open.appendChild(icon('lensWork', 13));
    open.title = openLabel;
    open.setAttribute('aria-label', openLabel);
    head.appendChild(open);
    const anchor = row.querySelector('.steward-source') || row.querySelector('.steward-say');
    if (anchor && anchor.parentNode === row) row.insertBefore(head, anchor);
    else row.appendChild(head);
    // 3.1 走查：卡头记住自己是哪条线程，登记表一变（stewardOnThreadFacts）按它找到这一枚就地重画。
    head.dataset.sessionId = String(source.sessionId || '');
    paintThreadHeadFacts(head);   // 看板已经登记过这条线程时，药丸与面包屑当场就对，不等信封
    void fillThreadHead(head, { name, state, meta, crumb }, source)
      .catch(() => { /* 卡头绝不把异常丢回对话流 */ });
    return head;
  }

  // 3.1 走查（卡头 16 分钟后还说「进行中」，左右两栏早就「已停工」）：卡头的五态药丸修前只在挂上时
  // 按信封【填一次】，而信封又按 sessionId|turnSeq 缓存 —— 线程后来收工了，卡头永远停在挂上那一刻。
  // 修法不是再轮询一遍信封，而是读左栏用的【同一个活来源】：看板每取一批行都把 threadStateOf(row)
  // 登记进 stewardRegisterThreadMission 那张表（左栏行、右栏、工作台线程头读的就是这个值），卡头先问它；
  // 登记表里还没有这条线程（看板还没取到／不在那一批里）才回落到信封派生的那一格（stewardThreadFacts）。
  // 返回登记表说得出的那一档（'' = 说不出，调用方自己回落）。
  function registryThreadState(sessionId) {
    const known = stewardThreadMissionOf(sessionId);
    const value = known ? String(known.state || '') : '';
    return stewardThreadStateKey(value) ? value : '';
  }
  function paintThreadStatePill(node, value) {
    const key = stewardThreadStateKey(value);
    if (!node || !key) return false;
    node.textContent = t(key);
    node.dataset.state = value;
    node.hidden = false;
    return true;
  }
  // 卡头里只读登记表的那两样（五态药丸、多线程任务的面包屑）。挂上时与登记表变动时各调一次。
  function paintThreadHeadFacts(head) {
    if (!head) return false;
    const sessionId = String(head.dataset.sessionId || '');
    if (!sessionId) return false;
    const painted = paintThreadStatePill(head.querySelector('.steward-thread-state'), registryThreadState(sessionId)); paintAge(head.querySelector('.steward-thread-meta'));
    const crumb = head.querySelector('.steward-thread-crumb');
    if (crumb) {
      const known = stewardThreadMissionOf(sessionId);
      const many = Boolean(known) && Number(known.threadCount || 0) > 1 && Boolean(known.missionTitle);
      crumb.textContent = many ? stewardShortTitle(known.missionTitle) : '';
      crumb.hidden = !many;
    }
    return painted;
  }
  // 登记表只在【真变了】的那一条上叫（见 stewardOnThreadFacts）；对话流里同一条线程可能有好几张卡，
  // 逐张重画。卡头数量有界（一屏对话流），不按选择器拼 id（id 不进选择器，免转义）。
  stewardOnThreadFacts(sessionId => {
    const feed = feedEl();
    if (!feed) return;
    for (const head of feed.querySelectorAll('.steward-thread-head')) {
      if (head.dataset.sessionId === sessionId) paintThreadHeadFacts(head);
    }
  });

  // 卡头上的「多久以前」会过时：壳层每一拍叫一次 renewAges，字没变就不动它。修前只写一次，几分钟后还是「3 秒钟前」。
  // 看板手上有这条线程时以它那一格为准（与左栏同一个时间；在跑的不印），没有才用挂上那一刻的。
  function paintAge(node) { const known = stewardThreadMissionOf(node.parentNode?.dataset?.sessionId), ago = known && known.state === 'running' ? '' : agoLabel(known && known.updatedAt || node.dataset.at); if (node.textContent !== ago) node.textContent = ago; node.hidden = !ago; }
  async function fillThreadHead(head, parts, source) {
    let facts = null;
    try { const got = await loadDeliverable(source.sessionId, source.turnSeq); facts = stewardThreadFacts(got && got.envelope); }
    catch { facts = null; }   // 取不到信封就保持占位（名字来自事件行/回执），不编一个状态出来
    if (!facts || !head.isConnected && head.parentNode === null) return null;   // 后一种：这一行已经被清屏收走了
    if (facts.title) parts.name.textContent = stewardShortTitle(facts.title);
    // 3.1 走查：登记表（左栏同源的活来源）说得出就以它为准；信封那一格是挂上那一刻的快照，只在登记表
    // 还没有这条线程时补位 —— 之后登记表一到，订阅那一路会把它改成活的。
    if (!paintThreadHeadFacts(head)) paintThreadStatePill(parts.state, facts.state);
    // §2.4：只剩相对时间一样（模型名已退出卡头，见 attachThreadHead 的头注）。
    parts.meta.dataset.at = String(facts.updatedAt || ''); paintAge(parts.meta);
    return head;
  }

  const cardSources = new WeakMap();
  function attachThreadCard(row, source) {
    if (!row || !source || !source.sessionId) return null;
    cardSources.set(row, source); markThread(row, source.sessionId);
    // F2：过滤开着的时候新来一行，它的「上一行」可能是一行藏起来的别家线程 —— markThread 只看得见
    // 兄弟、看不见可见性，所以紧接着按【可见的上一行】重封一次段首段尾，卡头才长在对的那一行上。
    // 没开过滤时这一趟算出来与 markThread 逐字相同（同一条判据、同一组兄弟），是空转。
    resealThreads();
    const head = attachThreadHead(row, source);
    return head;
  }

  // ── 121-K4-3：F2 频道条整段退役（34 号文 §2.4／§12 末条）────────────────────────────
  // 原来这里是「只看 · 全部 · 各条线程 · 管家本人 …… 全部线程→看板」那一排 chip（约 160 行：
  // channelList／channelChip／paintChannels／syncChannels／toggleChannel／setChannel／applyChannel／
  // pickChannelTarget ＋ 它那两个模块级状态）。删的理由不是它写坏了（那三条纪律都守住了），而是
  // 它是【第二遍索引】：左栏常开、按任务归组、点一行就换焦点，「只看这条」在那儿是一次点击。
  // 一份数据一处控件（§2.1 第 10 条）。
  // 唯一留下来的是 resealThreads —— 它不属于频道条：线程卡的「一段连成一张卡」（is-thread-start/
  // -end）是【追加时看上一行】算出来的，appendThread 之后要按同一条规则重封一次。过滤那一层没了，
  // 它现在只是把那条规则原样跑一遍（同一组兄弟、同一条判据）。
  function resealThreads() {
    const feed = feedEl();
    if (!feed) return 0;
    let previous = null;
    let sealed = 0;
    for (const row of feed.querySelectorAll('.steward-msg')) {
      if (row.classList.contains('is-thread')) {
        const id = String(row.dataset.thread || '');
        const sameThread = Boolean(previous && previous.classList.contains('is-thread')
          && previous.dataset.thread === id && row.previousElementSibling === previous);   // 「看更早的」立在中间时，下面那一行自己带卡头
        row.classList.add('is-thread-end');
        row.classList.toggle('is-thread-start', !sameThread);
        if (sameThread) previous.classList.remove('is-thread-end');
        sealed += 1;
      }
      previous = row;
    }
    return sealed;
  }

  // ── 117s-H2 交付卡（27 号文 §11.13.3 H2）────────────────────────────────────
  // 用户第三轮回话「线程的交付管家能不能看全」。摸底结论：管家【读了】、时机也对，但它转述的是
  // 二手货 —— say 硬切 600 字，2687 字的交付被压成 407 字。所以收件箱触发的那条回复不再只有
  // 「管家的话」：线程自己的交付原文嵌在同一张卡里，管家的话退成它【上面】的一两句按语。
  // 用户看的是原件，管家只加批注 ——「看不全」从此不依赖模型自觉。
  //
  // 数据：**零新增路由**。GET /api/sessions/<id> 是既有信封（13d:345 那一条：{ ok, session,
  // resumable, displayTitle, … }，session.messages 就是整份消息，不需要任何 ?full 参数），
  // 挑出该回合最后一条助手话（stewardDeliverableFrom）。三条纪律：
  //   · **懒**：只有收件箱触发的那一行才发这一发；用户自己问的那条一个请求都不多发；
  //   · **缓存**：按 sessionId|turnSeq 记在本实例里（同一条线程反复出现在对话流里只取一次），
  //     失败不进缓存，下次进壳还能再试；
  //   · **绝不把异常抛回对话流**：取不到就画一句兜底，永远不留一个空盒子。
  const deliverableCache = new Map();
  // 走查 S-12：缓存只留瘦身后的事实（stewardThreadEnvelopeLite）＋ 交付原文，并按最近使用淘汰（Map 的插入序当 LRU），
  // 上限 50 条 —— 修前存整份会话信封（含全部 messages）且永不淘汰。
  const DELIVERABLE_CACHE_MAX = 50;
  function loadDeliverable(sessionId, turnSeq) {
    const key = String(sessionId) + '|' + String(turnSeq || 0);
    if (deliverableCache.has(key)) {
      const hit = deliverableCache.get(key);
      deliverableCache.delete(key); deliverableCache.set(key, hit);   // 命中＝挪到最新
      return hit;
    }
    // F1：卡头（线程名/五态/最后动静/模型）与交付原文来自【同一个信封】，所以这一处解出来的是
    // { envelope, deliverable } 两样 —— 两个消费方 await 的是同一个 promise，请求仍然只发一发。
    const task = (async () => {
      // Only the messages of that turn: the whole of a long thread is some ten megabytes, read anew for each result that stands in his talk.
      const payload = await api('/api/sessions/' + encodeURIComponent(sessionId) + '?view=transcript' + (Number(turnSeq) > 0 ? '&turnSeq=' + Number(turnSeq) : ''));
      const original = payload && payload.session;
      const messages = ((original && original.messages) || []).filter(row => Number(row.turnSeq) === Number(turnSeq));
      const hasArtifacts = messages.some(row => row.turnSummary && ((row.turnSummary.artifacts || []).length || (row.turnSummary.filesChanged || []).length || (row.turnSummary.works || []).length));
      return { envelope: payload, hasArtifacts, deliverable: stewardDeliverableFrom({ messages }, turnSeq) };
    })().then(got => ({ envelope: stewardThreadEnvelopeLite(got.envelope), deliverable: got.deliverable, hasArtifacts: got.hasArtifacts }));   // 整份信封到此为止，不进缓存
    deliverableCache.set(key, task);
    while (deliverableCache.size > DELIVERABLE_CACHE_MAX) deliverableCache.delete(deliverableCache.keys().next().value);
    task.catch(() => { deliverableCache.delete(key); });   // 失败不留在缓存里（下次还能再试）
    return task;
  }

  // 「看全文」与卡头那枚图标钮：与「打开」同一个去处（openThread 里那一支 openClassicWindow，
  // 缺席时回落抽屉／「现在这一件」，「看全文」就在标题旁边）。
  function fullTextOf(sessionId) {
    const id = String(sessionId || '');
    if (!id) return '';
    openThread(id);
    return id;
  }

  async function fillDeliverable(block, head, body, source) {
    let found = null;
    let fetched = false;
    let hasArtifacts = false;
    try { const got = await loadDeliverable(source.sessionId, source.turnSeq); found = got ? got.deliverable : null; hasArtifacts = !!(got && got.hasArtifacts); fetched = true; }
    catch { found = null; }   // 取不到：画兜底一句，原件不在这儿，去 2.0 视窗看
    if (!block.isConnected && block.parentNode === null) return null;   // 这一行已经被清屏收走了
    // 2026-09-24（用户：「每次带上『它交付的原文』『这一次没取到原文』，体验很差」）：信封取到了、
    // 但这一回合没有可交付的正文（以工具调用收尾、还在等后台活儿）—— 那就是【没有交付】，不是
    // 「没取到」。整块撤掉，不再垫一句道歉；线程卡上的「打开」仍在。取不到信封才画兜底。
    if (fetched && !hasArtifacts && (!found || !found.text.trim())) { block.remove(); return null; }
    const seq = (found && found.turnSeq) || source.turnSeq || 0;
    head.textContent = seq
      ? t('stewardShell.chat.deliverableHead', { seq })
      : t('stewardShell.chat.deliverableHeadPlain');
    if (!found || !found.text.trim()) {
      body.textContent = t('stewardShell.chat.deliverableMissing');
      if (hasArtifacts) paintSay(body, t('delivery.noNarrative'));
      block.appendChild(deliverableActs(body, source, false, hasArtifacts));
      if (hasArtifacts) attachStewardDeliveryPanel(block, source, { api, t, renderFilePreviewInto, prepareRevision: prepareDeliveryRevision, threadOf: threadOfWorks });
      return null;
    }
    const folded = stewardFoldedText(found.text);
    paintSay(body, folded);   // 与管家的话【同一条】渲染＋净化路径（highlightIn 只在这里跑一次）
    // 折叠：行数超顶就折（判据不依赖版面，Node/隐藏容器里也成立），另加一道真实溢出的兜底。
    // F4 之后这一段搬进 clampIfLong；117y-S3 撤掉管家正文那一路之后，这里是它【唯一】的调用方。
    const longEnough = clampIfLong(body, found.text); body.classList.toggle('is-long', longEnough);
    block.appendChild(deliverableActs(body, source, longEnough, true, folded === found.text ? null : () => paintSay(body, found.text)));
    attachStewardDeliveryPanel(block, source, { api, t, renderFilePreviewInto, prepareRevision: prepareDeliveryRevision, threadOf: threadOfWorks });
    return body;
  }

  function deliverableActs(body, source, collapsible, readable = true, whole = null) {
    const acts = el('div', 'steward-deliverable-acts');
    // 短正文也有同一个全文入口；它同时展开原轮产物和检查，不再用低频菜单承担阅读主路径。
    if (readable) acts.appendChild(collapseToggle(body, collapsible, whole));
    // 117v-V1 ⑨（用户第十轮走查⑨「管家的回复看全文是打开 2.0，看英伟达分析全文是打开线程，
    // 这个 UX 体验就很迷」）：这一枚与抽屉那一枚确实还是同一个动作（两边都调 openClassicWindow），
    // 但**同一屏上还有第二枚「看…全文」**——管家写的 open_thread act（琥珀色那一枚）点下去是
    // 打开线程，不是跳 2.0。两个去处共用一个泛泛的「看全文」，用户就只能靠猜。
    // 所以这一枚**自己一个键**，文案里把去处写出来（「到 2.0 视窗看全文」）；抽屉那一枚不动
    // （它旁边没有第二个「看全文」，那里的短词是对的）。原来那句「同一个词、同一个动作，所以
    // 共用同一个键」是本刀之前的注释：动作那半句今天仍然成立，**「共用一个词」这半句已经不成立**。
    acts.appendChild(button('steward-deliverable-full', t('stewardShell.chat.deliverableFull'),
      () => fullTextOf(source.sessionId)));
    return acts;
  }

  // 卡片就位（占位先上屏，正文随后填）：来源小头 → 管家的按语 → 交付卡 → ※ → 按钮行。
  // ※ 仍然挂在按语最后那一段的句尾（117s-C 的 S3c 钉着这条），浮层节点排在交付卡之后。
  function attachDeliverable(row, source) {
    if (!row || !source || !source.sessionId) return null;
    // 2026-09-24：只有「某一回合跑完了」这类事件才有交付可言。交接、待决、班组收工这些事件没有回合号，
    // 修前会退到「整条线程最后一条助手话」—— 把旧回合的话当成这一次的交付端上来，或者垫一句「没取到」。
    if (!(Number(source.turnSeq) > 0)) return null;
    const block = el('div', 'steward-deliverable');
    block.dataset.sessionId = source.sessionId;
    if (source.turnSeq) block.dataset.turnSeq = String(source.turnSeq);
    const head = el('p', 'steward-deliverable-head', t('stewardShell.chat.deliverableLoading'));
    const body = el('div', 'steward-deliverable-body');
    block.appendChild(head);
    block.appendChild(body);
    const say = row.querySelector('.steward-say');
    if (say && say.parentNode === row) row.insertBefore(block, say.nextSibling);
    else row.appendChild(block);
    void fillDeliverable(block, head, body, source).catch(() => { /* 交付卡绝不把异常丢回对话流 */ }).then(() => { if (!row.dataset.deliveryHistory) place.filled(); });   // 人自己翻出来的旧交付停在它的开头
    return block;
  }

  // ── 「···」占位与流式文字 ────────────────────────────────────────────────────
  function appendTyping() {
    const row = appendRow('ruyi');
    if (!row) return null;
    moveAvatarTo(row);   // W2-3：「···」占位一出现，头像先搬过去（它就是这一回合管家所在的位置）
    const dots = el('div', 'steward-typing');
    dots.setAttribute('aria-label', t('stewardShell.chat.thinking'));
    for (let i = 0; i < 3; i++) dots.appendChild(el('span', 'steward-typing-dot', '·'));
    row.appendChild(dots);
    return row;
  }

  // 本回合工具轨迹：默认整段 hidden（不是不渲染——「细节」开关一开就得看得见，不必重跑回合）。
  function renderTools(row, tools) {
    if (!row || !tools.length) return;
    const box = el('details', 'steward-tools');
    box.hidden = !detailsOn;
    const summary = el('summary', 'steward-tools-summary', tCount('stewardShell.chat.tools', tools.length));
    box.appendChild(summary);
    const list = el('ul', 'steward-tools-list');
    for (const name of tools) list.appendChild(el('li', 'steward-tools-item', name));
    box.appendChild(list);
    row.appendChild(box);
  }

  // ── 发给如意：POST /api/steward/message 的 NDJSON 流 ─────────────────────────
  // 117l D3（用户第四轮走查⑥）：修前这里是 `if (!message || streaming) return null;` —— 管家还在流
  // 的时候用户再说一句，那句话【无声无息地消失】：不上屏、不排队、不报错，用户只看见自己敲的字被
  // 清空了。现在改成队列：第二句立刻上屏并标「排队中」，当前这条流收尾时按序发下一条。
  let streaming = false;
  let conversationGeneration = 0;
  let resetBusy = false;
  let activeStreamController = null;
  let activeStreamRow = null;
  const sendQueue = [];

  // 输入框旁那行小字（队列满时说「先等一等」）。它与抽屉的 note 落在两个不同的区域，但写法是
  // 同一份（33 号文 §4「note()×5 收一」）：写手只在 steward-chips.js 里定义一次。
  function composerNote(text) {
    writeNote('stewardComposerNote', text);
  }

  // 排队中的那一行：淡一点 ＋ 右下角一枚「排队中」小标。用真节点而不是 CSS ::after —— 生成内容
  // 在部分读屏里读不到，而这句话恰恰是「你的话没丢，只是还没轮到」的唯一凭据。
  function markQueued(row, on) {
    if (!row) return;
    row.classList.toggle('is-queued', on === true);
    const existing = row.querySelector('.steward-queued');
    if (on !== true) { if (existing && existing.parentNode) existing.parentNode.removeChild(existing); return; }
    if (existing) return;
    const tag = el('span', 'steward-queued', t('stewardShell.chat.queued'));
    tag.setAttribute('aria-label', t('stewardShell.chat.queued'));
    row.appendChild(tag);
  }

  function drainQueue() {
    const next = sendQueue.shift();
    if (!next) return;
    // 人已经走了（切壳／关管家）就别替他把排队的话发出去。resetConversation 那一头【不】动 ——
    // 它的函数体被 steward-conversation.static I7/I9 逐字钉着，而这道判据放在出口这里更准：
    // 离开壳时正在跑的那条流仍会走到 finally，于是清队列恰好发生在它收尾的那一刻。
    if (!isStewardMode()) {
      // 连同还排在后面的那几行一起摘掉「排队中」—— 它们永远不会被发出去了，留着那枚小标是撒谎。
      // What was said to him from the page of a thread (js/talk.js) still goes: whoever said it was never in this view, and was told that he has it.
      const all = [next, ...sendQueue], spoken = all.filter(item => item.opts?.spoken), unsent = all.filter(item => !item.opts?.spoken);
      for (const item of unsent) markQueued(item.row, false);
      sendQueue.length = 0;
      takeBack(unsent);
      if (!spoken.length) return;
      sendQueue.push(...spoken.slice(1)); markQueued(spoken[0].row, false);
      void runSend(spoken[0].message, spoken[0].opts, spoken[0].row);
      return;
    }
    markQueued(next.row, false);
    void runSend(next.message, next.opts, next.row, next.since);
  }

  // 没发出去的话不留在对话里装作发过：话和附件回到输入框，看得见、改得了、发得出去。框里正写着给某条线程的草稿，它就先等着，并说一声。
  function takeBack(unsent) {
    if (!unsent.length) return false;
    for (const item of unsent) {
      item.back = true; item.row?.remove();
      if (item.failed) { parkAvatar(); item.failed.remove(); }
    }
    resealGroups();
    const inBox = giveBack({ text: unsent.map(item => item.message).join('\n'), attachments: unsent.flatMap(item => item.opts.attachments || []),
      startNew: unsent.length === 1 ? unsent[0].opts.startNew : null, note: t('chat.notSent') });
    if (!inBox) composerNote(t('stewardShell.chat.handOffDraftBusy'));
    return inBox;
  }
  // 没送到服务端的一句，只剩对话里带「重试」的那几行：记下来，「新对话」清屏时才还得回去。已经回到输入框的，重试不再发第二遍。
  const undelivered = new Set();
  function keepUndelivered(message, opts, row) {
    const item = { message, opts: opts || {}, row };
    item.again = () => { if (item.back) return null; undelivered.delete(item); return sendToSteward(message, opts); };
    undelivered.add(item);
    return item;
  }
  // 「重试」是【纯前端】的重发，不是一个 act —— 所以这一行按钮手工搭，不走 renderActs（那条路
  // 会把它当 act 送去 POST /api/steward/act，白白记一条 dismiss 日志）。
  function offerRetry(failRow, again) {
    const retryRow = el('div', 'steward-acts');
    const retryBtn = button('steward-act', t('stewardShell.chat.retry'), () => {
      if (resetBusy) return;   // 新对话正在开，这会儿发不出去：按钮留着
      parkAvatar();
      failRow.remove(); resealGroups();
      again();
    });
    retryBtn.classList.add(STEWARD_PRIMARY_CLASS);
    retryRow.appendChild(retryBtn);
    failRow.appendChild(retryRow);
  }
  // 没进到回合就被退回的一句（对话文件正被占着、管家还忙着、到了上限）：服务端没有存它，与没送到的一样留着。
  function keepRefused(row, reply, message, opts, said) {
    const code = stewardErrorCode(reply.error);
    if (!reply.circuit && code !== 'steward.busy' && !code.startsWith('storage.')) return;
    const item = keepUndelivered(message, opts, said);
    item.failed = row;
    offerRetry(row, item.again);
  }
  // 离开过一次、对话重画的时候：没送到的几句回输入框。断线的那句其实已经存下的（历史里有），就不再还，免得说两遍，「没送到」那一行也不留。还留在屏上的（goes 说不走）连同「重试」一起留着。
  function giveBackUndelivered(messages, goes) {
    const stored = item => messages.some(m => m && m.role === 'user' && String(m.createdAt || '') >= (item.row?.dataset.sentAt || '')
      && String(m.content || '').trim() === item.message);
    const known = [...undelivered].filter(stored), unsent = [...undelivered].filter(item => !known.includes(item) && (!item.row || goes(item.row)));
    for (const item of known) { item.back = true; item.failed?.remove(); }
    for (const item of [...known, ...unsent]) undelivered.delete(item);
    takeBack(unsent);
  }

  // 走查 S-13：「这一句现在会不会被拒收」（回合在跑且排队已满）。输入区在清空输入框之前先问它，被拒就留着那句话。
  function sendQueueFull() {
    return streaming && sendQueue.length >= STEWARD_SEND_QUEUE_MAX;
  }

  async function sendToSteward(text, opts = {}) {
    const message = String(text || '').trim();
    if (!message || resetBusy) return false;   // false: not taken. null: it did not arrive, and its own line says so
    if (streaming) {
      if (sendQueue.length >= STEWARD_SEND_QUEUE_MAX) { composerNote(t('stewardShell.chat.queueFull')); return false; }
      const row = appendUser(message);
      markQueued(row, true);
      sendQueue.push({ message, opts: opts || {}, row, since: chosenSoFar() });
      toEnd();
      appendAttachLine(row, opts && opts.attachments);
      return { queued: true };
    }
    return runSend(message, opts, null);
  }

  async function runSend(message, opts, queuedRow, since = chosenSoFar()) {
    const generation = conversationGeneration; chosenThen = since;
    const controller = new AbortController();
    activeStreamController = controller;
    composerNote('');
    const said = queuedRow || appendAttachLine(appendUser(message), opts && opts.attachments);
    if (said) said.dataset.sentAt = new Date().toISOString();
    streaming = true;
    setPresence({ streaming: true, phase: 'thinking' });
    const row = appendTyping();
    activeStreamRow = row;
    toEnd();   // 自己刚说完一句：连附件那一行和「···」一起露出来
    let sayNode = null;
    const tools = [];
    let reply = null, heard = false;   // heard：服务端已经接手这一句（它在存下来的对话里）
    // 117o：攒的是【原始信封】，上屏的只有 say 的当前值（判据在 steward-chips 的 stewardSayFromPartial）。
    let rawEnvelope = '';
    const applyDelta = chunk => {
      if (!row) return;
      rawEnvelope += chunk;
      const say = stewardSayFromPartial(rawEnvelope);
      if (!say) return;                       // 还没吐到 say：停在「···」，不端半截 JSON 给用户
      if (!sayNode) {
        const dots = row.querySelector('.steward-typing');
        if (dots) row.removeChild(dots);
        sayNode = el('p', 'steward-say', '');
        row.appendChild(sayNode);
      }
      // 整段重写：半截信封里的 say 是会长的。117s-C：这里也走 markdown（分片渲染的结果就是
      // 用户边看边成形的标题与列表），但高亮／mermaid 留到 finishReply 的终态跑一次。
      paintSay(sayNode, say, { highlight: false });
      follow();
    };
    try {
      // 133e：附件（/api/upload 的记录）随这句话一起走，服务端交给管家回合（与工作台 /api/chat/stream 的 attachments 同一条管线）。
      const atts = (opts && Array.isArray(opts.attachments) && opts.attachments.length) ? opts.attachments : null;
      await beforeSend(); const res = await fetch('/api/steward/message', {
        signal: controller.signal, method: 'POST', headers: authHeaders(), body: JSON.stringify({ message, ...(atts ? { attachments: atts } : {}), ...(opts && opts.startNew ? { startNew: opts.startNew } : {}), ...(opts && opts.spoken ? { spoken: true } : {}) }),
      });
      if (!res.ok || !res.body) throw new Error(await res.text());
      const takeLine = line => {
        if (generation !== conversationGeneration) return;
        const trimmed = String(line || '').trim();
        if (!trimmed) return;
        let evt = null;
        try { evt = JSON.parse(trimmed); } catch { return; }
        if (!evt || typeof evt !== 'object') return;
        if (!heard) opts?.taken?.();
        heard = true;
        if (evt.type === 'assistant_delta') applyDelta(String(evt.text || ''));
        else if (STEWARD_TOOL_EVENT_TYPES.includes(evt.type)) {
          setPresence({ phase: 'calling_tool' });
          if (evt.type === 'tool_use') tools.push(String(evt.name || ''));
        } else if (evt.type === 'steward_reply') reply = evt;
      };
      // 读流骨架唯一一份在 net.js（33 号文 §4）；尾行由它按「非空白才补发」的规矩交给 takeLine
      // —— 与原来那个 takeLine(buf) 等价（空白尾行本来就被 takeLine 自己丢掉）。
      await readNdjsonStream(res.body, takeLine);
      if (generation !== conversationGeneration) return null;
      if (!reply) throw new Error('stream ended without steward_reply');
      finishReply(row, sayNode, reply, tools, message, opts, said);
      follow();   // 回执与按钮排在话的后面，也要看得见
      return reply;
    } catch (error) {
      if (generation !== conversationGeneration) return null;
      reportMaintenanceFailure(error);   // 151 阶段 1E：维护族失败码让闸门主动复查一次（与工作台发送失败同口径）
      parkAvatar();   // W2-3 陷阱：这一行马上要被移除，头像若还在里面会一起没
      if (row && row.parentNode) { row.parentNode.removeChild(row); resealGroups(); }
      // 引擎不支持（409 的 JSON 信封在 error.message 里）：一句人话＋「改用某端点／去设置」，改完自动重发。
      const engineInfo = engineProblemInfo(error);
      if (engineInfo) {
        const item = keepUndelivered(message, opts, said);
        item.failed = showEngineProblem(item.again, engineInfo);
        return null;
      }
      const failRow = appendSteward(t('stewardShell.chat.streamFailed'), '');
      if (failRow) {
        const item = heard ? null : keepUndelivered(message, opts, said);
        if (item) item.failed = failRow;
        offerRetry(failRow, item ? item.again : () => sendToSteward(message, opts));
      }
      return null;
    } finally {
      if (generation !== conversationGeneration) return;
      activeStreamController = null;
      activeStreamRow = null;
      streaming = false;
      setPresence({ streaming: false, phase: 'idle' });
      // 117l D3：这一条收尾了才轮到排队的下一条（按序发；不 await —— finally 里等下一条跑完
      // 会把本次调用方一直挂住）。队列空时 drainQueue 立刻返回，老路径逐字不变。
      drainQueue();
    }
  }

  function finishReply(row, sayNode, reply, tools, sourceMessage, opts, said) {   // opts：这句话带的附件与「＋ 线程」，重试时照样带上；said：它在对话里的那一行
    if (!row) return;
    // 123-N1 ①（34 号文；用户 2026-09-13 真机走查「同一段对话出现两遍」）：**用户自己发的回合
    // 也要推水位**。修前水位只在 renderHistorySince（进壳画历史）里推高，runSend → appendUser /
    // finishReply 这条路直接上屏、从不推水位 —— 于是下一条收件箱回合到达时，壳层调
    // appendSince(lastRenderedAt || visitStartedAt) 会从到访起点重拉，把屏上已有的回合再画一遍。
    // reply.createdAt 是 13q 回执新带的「这条助手消息落盘的时刻」，与 ?since= 同一把尺（服务端那边
    // 是【严格大于】，所以水位停在本回合末尾正好把两条消息一起盖住）。
    const stampedAt = String((reply && reply.createdAt) || '');
    if (stampedAt) {
      if (stampedAt > lastRenderedAt) lastRenderedAt = stampedAt;
      row.dataset.createdAt = stampedAt; if (said) said.dataset.answeredAt = stampedAt;   // ③ 的另一半：这一行也带上身份，回放那条路才认得出它
    } else {
      // 老回执（升级前的服务端）或读不到落盘时刻：退到「对齐一发」—— 只推水位，不画任何东西。
      void alignWatermark();
    }
    const say = String(reply.say || '');
    // 117s-C：终态这一次带高亮（代码块的 hljs ＋ mermaid 懒加载都在 highlightIn 里，只跑这一次）。
    if (sayNode) { if (say) paintSay(sayNode, say); }
    else {
      const dots = row.querySelector('.steward-typing');
      if (dots) row.removeChild(dots);
      const fresh = el('p', 'steward-say', '');
      row.appendChild(fresh);          // 先进文档再渲染：mermaid 懒加载量的是真实版面
      paintSay(fresh, say);
    }
    const node = row.querySelector('.steward-say');
    finishSay(row, node);   // F4：与 appendSteward 同一处定型（流式那一路只在终态跑这一次）
    const actions = reply.circuit || reply.error ? gatherUnoffered(reply.actions || []) : stewardUnofferedActions(reply.actions, actsDrawn(reply.acts, reply));
    if (node) row.appendChild(attachWhy(node, reply.why, actionWhyLines(actions)));
    // 124-P3：回执上可见层。排在 ※ 之后、按钮行之前 —— 它说的是【已经发生的事】，
    // 按钮说的是【你还可以做的事】，先读完发生了什么再看还能做什么。
    appendProviderSwitches(row, reply, t, !!reply.error);
    appendActionReceipts(row, actions, !!reply.error);
    if ((reply.actions || []).some(action => settingsReceiptOf(action?.result))) refreshSettingsAfterReceipt();
    renderTools(row, tools);
    // 熔断或错误：只有话，没有按钮（后端已把人话放进 say；presence 走 error）。
    if (reply.circuit || reply.error) {
      setPresence({ lastError: stewardErrorText(reply.error) || String((reply.circuit && reply.circuit.kind) || 'circuit') });
      // 117 走查（用户 2026-09-06）：回合层的失败也走这条 200 流（say 为空、error 带稳定码），此前只画出
      // 一个空行和 ※。引擎不支持 → 换成人话＋「改用某端点／去设置」并可自动重发；其它错误至少把后端
      // 给的人话（message）放进 say，绝不留空行。
      if (stewardErrorCode(reply.error) === 'steward.unsupported_engine') {
        parkAvatar();   // W2-3 陷阱：同上
        if (row.parentNode) { row.parentNode.removeChild(row); resealGroups(); }
        // 回合层的失败走的是 200 流，不是抛出来的信封 —— 自己拼一个同形的 info 喂给同一处文案。
        const item = keepUndelivered(sourceMessage, opts, said);   // 没有模型可用的这一句，服务端没有存
        item.failed = showEngineProblem(item.again,
          { code: 'steward.unsupported_engine', params: {}, message: String(reply.message || '') });
        return;
      }
      const failure = stewardFailureView(reply.errorClass, reply.message, state && state.config, reply);
      if (failure) { paintFailure(row, node, failure, () => sendToSteward(sourceMessage, opts), reply.actions); return; }
      if (!say && node) { const said = stewardErrorText(reply.message || reply.error); node.textContent = said ? stewardReason(reply, t) : t('stewardShell.chat.streamFailed'); }
      keepRefused(row, reply, sourceMessage, opts, said);
      return;
    }
    setPresence({ lastError: '' });
    renderActs(row, reply.acts, null, undefined, reply);
    // 123-P1 ①：live 那条路的灰字系统回执（回放那条路在 renderHistorySince 里，同一句话）。
    // 排在按钮之后：契约不完整时 acts 本来就是空的，万一模型给了 acts 又漏了 why，回执也该
    // 收在最后一行，而不是插在话与按钮中间。
    if (reply && reply.contractIncomplete === true) appendContractReceipt(row);
    // W2-1：回合结束即展示管家刚开的那条线程（宽屏切「现在这一件」，窄屏开抽屉——两者都接
    // steward:focus-thread）。管家的话后面仍然保留「打开」按钮，只是不必再点了。
    const opened = executedThreadSessionId(reply.actions);
    if (opened) {
      // 117v-V1 ③ 的另一半：「**当场**长出线程卡」说的就是这一轮 —— 用户问、管家开线程，人还看着
      // 屏幕。回放那条路（renderHistorySince）要等下一次进壳或下一条收件箱增量才走得到，只改那边
      // 等于「刷新一下才看得见」。同一条判据（executedThreadSessionId）、同一处挂法
      // （attachThreadCard 里 markThread → 卡头），不新造第二套。
      // 121-K4-3：频道条退役后，这一轮的可见回执是【左栏那一行】与对话流里这张卡。
      // 标题留空是诚实的：这一刻前端手上只有 id，线程的显示名由卡头自己去信封里取（fillThreadHead）。
      attachThreadCard(row, { sessionId: opened, title: '' });
      focusThread(opened, true, false, chosenThen);
      // 121-K6b（34 号文 §13.3 ①「里程碑不丢」）：`dispatchAcceptanceMilestones` 的接线点。
      // 它是【前端唯一】的验收里程碑生产者（thread-facts.js 的头注写着「真正的接线点是新任务」），
      // 121-K1 删交办台时把它唯一那个调用点（派单输入框）一起带走了，此后管家新开的线程账本恒空 ——
      // 抽屉的验收块与看板的验收计数对它们永远显示「没有验收项」。
      // 为什么落在这一处而不是别处：`executedThreadSessionId` 是全仓唯一那条「这一回合【真的】
      // 开出了一条新线程」的判据（它只认 ok===true 的 steward_thread_new / quick_ask /
      // thread_continue），而**用户那句原话**此刻就在手上（sourceMessage）—— 那正是
      // dispatchAcceptanceMilestones 要的入参。后端 13k stewardImplThreadNew 只写 kind='mission'、
      // 不建账本（本刀零后端，不去改它）。
      void ensureAcceptanceLedger(opened, sourceMessage);
    }
  }

  // 只在【账本真的空着】时才立一本（先 GET 再决定）：POST /api/mission {action:'start'} 是全量
  // 新建，撞上已有账本会把里程碑整表换掉 —— 管家自己后来 mission_update 写进去的进度不能被这一发
  // 抹掉。失败一律沉默：立不起账本不该在对话流里冒一句红字（用户没做错任何事，账本也不是他要的）。
  //
  // **写完要回读**（真机与 e2e 都逮到过的一个竞争，写在这里免得下一个人再花一小时）：管家开线程
  // 之后【立刻】就给它派了第一回合（13k stewardImplThreadNew 末尾的 stewardLaunchTurn）。我们这一发
  // 落盘时，那个回合往往还没进 activeChildren —— 于是 13-http-router 那段「把 mission 同步进在飞
  // 回合的内存副本」（C4/75a-3）够不着它，回合收尾时的 saveSession 用一份【建账本之前】读进内存的
  // session 把磁盘盖回去，账本整份消失。实测：同一件 e2e 两跑一红一绿。
  // 修法是【回读 ＋ 有界重试】而不是「等回合结束再写」：后者要为此新开一路轮询去问 resumable.live，
  // 而这件事本来就该由服务端把写口串起来（那是 src 的地界，本刀零后端 —— 登记成产品债）。
  // 三次、每次 1.2 s：足够跨过一个短回合的收尾，又不会在真的写不进去时无限打转。
  const ACCEPTANCE_LEDGER_TRIES = 3;
  const ACCEPTANCE_LEDGER_RETRY_MS = 1200;
  async function ensureAcceptanceLedger(sessionId, prompt) {
    const id = String(sessionId || '');
    const goal = String(prompt || '').trim();
    if (!id || !goal) return false;
    const read = async () => {
      const got = await api(`/api/mission?sessionId=${encodeURIComponent(id)}`);
      return (got && got.mission && Array.isArray(got.mission.milestones)) ? got.mission.milestones : [];
    };
    for (let attempt = 0; attempt < ACCEPTANCE_LEDGER_TRIES; attempt++) {
      try {
        if ((await read()).length) return attempt > 0;
        await api('/api/mission', {
          method: 'POST',
          body: JSON.stringify({ sessionId: id, action: 'start', goal, milestones: dispatchAcceptanceMilestones(goal) }),
        });
        if ((await read()).length) return true;
      } catch { return false; }
      await new Promise(resolve => setTimeout(resolve, ACCEPTANCE_LEDGER_RETRY_MS));
    }
    return false;
  }

  // actions 已由后端执行或降级：不渲染为按钮，但把 executed 的回执放进 ※ 里（§8.4 表头脚注）
  // **以及 124-P3 之后的那条可见灰字**（见下面 appendActionReceipts）。两处读的是同一份
  // actionReceipts()，不是两份判据。
  function actionWhyLines(actions) {
    return actionReceipts(actions).map(receipt => receipt.text);
  }

  // 124-P3（40 号文 §2 ③ A01「它说已安排／已发送，真发了吗？」）：**回执才算数。**
  //
  // 判据表（只看 `row.result`，`say` 里那句话一个字都不看 —— 38 号文 §7 ④ 已经裁决过：
  // 下一档不该是关键词表，而是让「我做了什么」结构化到 actions 里再判）：
  //   · `result.ok === true`  → done        「做成了」
  //   · `result.ok === false` → failed      那句错误人话（含 propose_required：降级成按钮＝还没做）
  //   · 其余（result 缺席／不是对象）→ no_receipt 「我发起了，但没拿到回执」
  //
  // **修前这里是两值的**：`okFlag = !(result && result.ok === false)` —— 第三格被算进了「做成了」。
  // 那正是 A01 要挡的那种谎：系统手上没有任何回执，牌子却替模型把话说圆了。
  // 第三格今天在【在途回合】里走不到（13p 的两处 executed.push 都保证给 row.result 赋值），
  // 它是给**回放**留的：落盘的章是历史数据，老回合／被截断的行都可能没有这个键，而回放那条路
  // 与 live 走同一个渲染入口。宁可在那一格说「没拿到回执」，也不许默认说成功。
  function actionReceipts(actions) {
    const out = [];
    for (const row of (Array.isArray(actions) ? actions : [])) {
      if (!row || !row.tool) continue;
      const stopReceipt = row.tool === 'steward_thread_stop' ? stewardStopReceiptOf(row.result) : null;
      const state = stopReceipt ? (stopReceipt.ok ? 'done' : (stopReceipt.outcome === 'failed' ? 'failed' : 'no_receipt'))
        : stewardActionReceiptState(row.result);
      out.push({ state: row.answered === 'unsure' ? 'no_receipt' : row.answered ? 'answered' : state, text: row.more ? moreReceiptText(row.more, t) : receiptOfThread(row, receiptText(row, state), t), ...(stopReceipt ? { stopOutcome: stopReceipt.outcome } : {}) });
    }
    return out;
  }
  function receiptText(row, state) {
    const result = row.result;
    if (uncertainLaunch(row.tool, result)) return t('stewardShell.chat.launchUnconfirmed');
    const launch = launchReceiptText(row.tool, result, t);
    if (launch) return launch;
    if (row.answered) return t(row.answered === 'unsure' ? 'stewardShell.chat.actionUnsure' : 'stewardShell.chat.actionAnswered', { tool: toolLabelOf(row) });
    if (settingsReceiptOf(result)) return settingsReceiptText(result.receipt, t); if (row.tool === 'steward_agreement' && state === 'done' && result.kind) return agreedReceiptText(result, t);
    // 三态各自的那半句。failed 那一档仍然把后端的错误人话原样带出来（诚实优先，不归一成一句）。
    const stateText = row.tool === 'steward_thread_stop' ? stewardStopReceiptText(stewardStopReceiptOf(result), t)
      : state === 'done' ? t('stewardShell.chat.actionDone')
      : state === 'failed' ? (result?.error === 'propose_required' && result.reason === 'permanently_exempt' ? t('stewardShell.chat.errInThread')
        : result?.error === 'propose_required' && STEWARD_ACT_NEEDS[result.reason] ? t(STEWARD_ACT_NEEDS[result.reason]) : stewardActErrorMessage(result && result.error, t) || stewardResultReason(result, t))   // 要你按的,说清是为什么,不是一律「去设置里确认」
        : t('stewardShell.chat.actionNoReceipt');
    return t(state === 'failed' ? 'stewardShell.chat.actionNotDoneLine' : 'stewardShell.chat.actionLine', {
      // 116-3 copy P1-1（§8.1 原则 7）：优先用后端给的人话标签（13h 的 stewardActLabel，与「行动流水」
      // 同一批口径）。117j 补上第二道：后端没给 label 时（116-3 之前落盘的历史回合就没有），
      // 回落到【前端那份 i18n 表】而不是工具 id —— 界面上永远不该出现 `steward_thread_continue`
      // 这种内部标识符。两道都落空（表外的新工具）才用 id，那是最后的诚实兜底。
      tool: toolLabelOf(row),
      state: stateText,
    });
  }

  // 124-P3：回执上【可见层】。修前它只住在 ※ 浮层里（默认收起），于是屏幕上唯一说「已经发给
  // 你同事了」的仍然是模型那句话 —— 系统手上明明有回执，却不肯把它说出口。
  // 形状沿用 .steward-receipt，有撤回凭据的设置和记忆另带按钮。
  // `data-receipt-state` 让判据面能逐条读三态而不必去抠文案。
  // **零 actions 就一行都不画** —— 模型只说不做的那一轮，界面上不该有任何系统背书（§5 的 P3 判据）。
  function appendActionReceipts(row, actions, failed = false) {
    const receipts = actionReceipts(actions);
    if (!row || !receipts.length) return 0;
    let index = 0;
    for (const receipt of receipts) {
      const action = (Array.isArray(actions) ? actions : []).filter(item => item && item.tool)[index++];
      if (settingsReceiptOf(action?.result)) { appendSettingsReceipt(row, action.result, { t, api }); continue; }
      if (appendMemoryReceipt(row, action, { t, api }) && action.tool === 'steward_thread_memory_set') continue;
      const line = el('p', 'steward-receipt', receipt.text);
      Object.assign(line.dataset, { receipt: 'action', receiptState: receipt.state });
      if (receipt.state === 'done' && action.result?.dispatch === 'accepted' && STEWARD_THREAD_OPENING_TOOLS.includes(action.tool)) line.dataset.dispatch = 'accepted';
      if (receipt.stopOutcome) line.dataset.stopOutcome = receipt.stopOutcome;
      if (uncertainLaunch(action?.tool, action?.result) || ((failed || Number.isInteger(action?.originIndex)) && recordedLaunch(action))) line.append(' ', launchLink(action.result.sessionId));
      row.appendChild(line);
    }
    return receipts.length;
  }

  // 117j copy-P1-1：一条 action 在 ※ 里该显示什么名字。后端标签（是页面的语言才用）> 前端 i18n 表 > 工具 id。
  function toolLabelOf(row) {
    const backend = String((row && row.label) || '').trim();
    if (backend && speaksPage(backend, t)) return backend;
    const key = STEWARD_TOOL_LABEL_KEYS[String((row && row.tool) || '')];
    return backend && (permissionActText(row, state, t)?.label || serverReceiptText(row, t)) || (key ? String(t(key)) : backend || String((row && row.tool) || ''));
  }

  // ── §8.12 递话：Enter 直接递给线程，不经管家回合 ─────────────────────────────
  // 「换一条」与撤回后的「那递给谁？」都要把候选列表就地打开，而候选列表住在输入区模块里。
  // 迟绑定一个回调（组合根在两个子域都建好之后注入），避免 conversation ↔ composer 互相 import。
  let pickTarget = () => {};
  function setPickTargetHandler(handler) { if (typeof handler === 'function') pickTarget = handler; }
  // 交付卡「作品」行打开的窗口要一条明确的线程（编号、文件夹、把话写到哪个输入框）——那是右栏的事，迟绑定。
  let worksThread = null;
  const threadOfWorks = id => (worksThread ? worksThread(id) : { id, cwd: '' });
  function setWorksThread(handler) { worksThread = typeof handler === 'function' ? handler : null; }
  let visitSettledHandler = null;
  function setVisitSettledHandler(handler) { visitSettledHandler = typeof handler === 'function' ? handler : null; }
  const handoffRecovery = createHandoffRecoveryStore();
  let restoreHandoffDraft = () => ({ ok: false });
  function setHandOffDraftHandler(handler) { if (typeof handler === 'function') restoreHandoffDraft = handler; }
  let giveBack = () => false;   // 没递给任何人的话放回输入框（那一侧的 giveBack）；框里正写着别的，它就先等着，回 false
  function setGiveBackHandler(handler) { if (typeof handler === 'function') giveBack = handler; }  let beforeSend = async () => {}; const setBeforeSend = handler => { beforeSend = handler; };   // steward-rest.js
  function forgetHandOff(attempt) { try { handoffRecovery.remove(attempt.attemptId); } catch { /* A retained row can still be checked, never automatically replayed. */ } }
  function prepareHandOff({ sessionId, title, message, attachments, deliverySource, asked = [] }) {
    const attempt = { attemptId: handOffAttemptId(), sessionId: String(sessionId || ''), title, text: String(message || '').trim(), attachments: (attachments || []).map(file => ({ ...file })), deliverySource, asked, createdAt: Date.now() };
    try { handoffRecovery.put(attempt); return attempt; }
    catch { return { error: t('stewardShell.chat.handOffCacheFailed') }; }
  }

  let undoTimer = 0;
  function stopUndoCountdown() {
    if (!undoTimer) return;
    clearInterval(undoTimer);
    undoTimer = 0;
  }
  // 唯一的 setInterval：撤回窄窗倒计时。只在一次真实递话之后起，倒计时归零即自清（见 tick 里的
  // stopUndoCountdown），离开管家壳时 resetConversation() 也会清 —— 不存在「没递话却在跑的计时器」。
  // 117j copy-P2-2：倒计时数字每秒变一次，而这枚按钮就在 #stewardFeed 里 —— 那是个
  // role="log" aria-live="polite" 的区。读屏于是把「撤回（9）」「撤回（8）」…一路念下去，
  // 把真正的新消息全淹掉。数字放进 aria-hidden 的 span，按钮自己的 aria-label 固定成「撤回」：
  // 看得见的仍然在跳，念出来的只有一句。
  //
  // F5b 改的是【看得见的那一半】：那个 span 不再放数字，而是一圈随秒消退的环。它每秒只被写一个
  // 0–1 的比例（STEWARD_UNDO_RING_PROP），环怎么画全在 CSS 里；按钮的文字自始至终是建它时那句
  // 「撤回」，一个字都没重写过 —— 位数从 10 变 9 时按钮宽度跳一下的毛病，根子就在那次重写。
  // 秒数仍然留给鼠标用户：写进这个 aria-hidden 元素的 title（整棵子树都不在无障碍树里，
  // 所以 copy-P2-2 那条「读屏不许每秒念一遍」的纪律照旧成立）。
  function paintUndoRing(face, left, total) {
    const ratio = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
    face.style.setProperty(STEWARD_UNDO_RING_PROP, String(ratio));
    face.title = t('stewardShell.chat.undoCountdown', { seconds: left });
  }
  function startUndoCountdown(btn, onExpire) {
    stopUndoCountdown();
    let left = Math.round(STEWARD_UNDO_WINDOW_MS / 1000);
    const total = left;
    btn.setAttribute('aria-label', t('stewardShell.chat.undo'));
    const face = el('span', 'steward-undo-face');
    face.setAttribute('aria-hidden', 'true');
    paintUndoRing(face, left, total);
    btn.insertBefore(face, btn.firstChild);
    undoTimer = setInterval(() => {
      left -= 1;
      if (left > 0) { paintUndoRing(face, left, total); return; }
      stopUndoCountdown();
      onExpire();
    }, 1000);
  }

  // 62 号第三轮 P1：一次递话 = 一个 attemptId。网络失败/超时不再只是一句「失败」——原话、目标与
  // 这一次的 attemptId 都留在提示行上；「核对」只读服务端回执，「重发」带同一个 attemptId，服务端据此
  // 只执行一次（13q stewardRunAct），所以就算上一次其实已经落地也不会重复执行。
  function handOffAttemptId() {
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID().replace(/-/g, '');
    return String(Date.now()) + Math.random().toString(36).slice(2, 10);
  }

  async function handOff({ sessionId, title, message, attachments, deliverySource, prepared }) {
    const sid = String(sessionId || '');
    const text = String(message || '').trim();
    if (!sid || !text) return null;
    const files = Array.isArray(attachments) ? attachments.map(file => ({ ...file })) : [];
    const said = appendAttachLine(appendUser(text), files), attempt = prepared || prepareHandOff({ sessionId: sid, title, message: text, attachments: files, deliverySource });
    if (said) said.dataset.handoffSaid = attempt.attemptId || '';
    if (attempt.error) { appendSteward(attempt.error, ''); return null; }
    return deliverHandOff(attempt);
  }

  async function deliverHandOff(attempt, options = {}) {
    const sid = attempt.sessionId, since = chosenSoFar();
    const generation = conversationGeneration;
    const pending = failure => generation === conversationGeneration && !options.silentPending
      ? renderHandOffPending(attempt, failure) : { sessionId: sid, pending: true, row: null, actsRow: null };
    // 有 pending 行要写的时候，失败文案写进那一行；否则才写进当前 feed（避免切线程写错视图）。
    const reportFailure = text => { if (typeof options.report === 'function') options.report(text); else if (generation === conversationGeneration) appendSteward(text, ''); };
    let response = null;
    try {
      if (!attempt.window) {
        if (options.silentPending || attempt.recovered) return { sessionId: sid, pending: true, row: null, actsRow: null };
        const check = await api('/api/steward/act', { method: 'POST', body: JSON.stringify({ checkAttempt: true, attemptId: attempt.attemptId }) });
        if (!check?.ok || !check.window?.serverInstanceId) return pending();
        attempt.window = check.window;
        handoffRecovery.put(attempt); // Persist the server window before the first executable request.
      }
      response = await api('/api/steward/act', { method: 'POST', body: JSON.stringify({
        act: { kind: 'tool', tool: 'steward_thread_continue', typed: true, asked: attempt.asked || [], args: { sessionId: sid, message: attempt.text, ...(attempt.attachments.length ? { attachments: attempt.attachments } : {}), ...(attempt.deliverySource ? { deliverySource: attempt.deliverySource } : {}) } },
        attemptId: attempt.attemptId, attemptWindow: attempt.window }) });
    } catch (error) {
      // HTTP 给了明确回应时不是「未知」：4xx 是服务端明确拒绝（这一发没有执行），照旧显示真实错误；
      // 5xx / 没有状态码的网络异常才可能已经执行 —— 那才需要「未确认 + 核对」。
      const status = Number(error && error.status);
      if (Number.isInteger(status) && status >= 400 && status < 500) {
        if (stewardErrorCode(error) === 'attempt_unknown') return pending();
        attempt.failure = stewardReason(error, t); try { handoffRecovery.put(attempt); } catch { /* Keep the earlier recovery record. */ }
        if ((attempt.attachments.length || attempt.deliverySource) && !options.silentPending) return pending(attempt.failure);
        reportFailure(t('stewardShell.chat.errGeneric', { error: stewardReason(error, t) }));
        return null;
      }
      if (options.silentPending) return { sessionId: sid, pending: true, row: null, actsRow: null };
      return pending();
    }
    const result = response && response.result;
    if (result && result.ok === false) {
      // 它正等着回答，而那道题这一页还没摆出来过：话没有递，也没有丢。看过之后再发同一句，就算是回答。
      const waits = stewardErrorCode(result.error) === 'thread.waits_answer';
      if (waits) attempt.asked = [...(attempt.asked || []), String(result.questionId || '')];
      const known = waits ? apiErrorSentence({ code: 'thread.waits_answer' }, t) : stewardActErrorMessage(result, t);   // 带上「在等什么」;修前直接 t(key),用户看到的是 {{wait}} 这个占位符
      attempt.failure = known || stewardResultReason(result, t); try { handoffRecovery.put(attempt); } catch { /* Keep the earlier recovery record. */ }
      if (waits && !options.silentPending) { const kept = pending(attempt.failure); kept.actsRow?.append(launchLink(sid)); toEnd(); return { ...kept, waits }; }
      if ((attempt.attachments.length || attempt.deliverySource) && !options.silentPending) return pending(attempt.failure);
      reportFailure(known || t('stewardShell.chat.errGeneric', { error: stewardResultReason(result, t) }));
      return null;
    }
    if (!result || result.ok !== true) return pending();
    forgetHandOff(attempt);
    let settledRecovery = false;
    for (const row of feedEl()?.querySelectorAll('[data-handoff-attempt]') || []) {
      if (row.dataset.handoffAttempt === attempt.attemptId && (generation !== conversationGeneration || row.dataset.recovered === 'true')) { row.settleHandoff?.(t('stewardShell.chat.handOffLanded')); settledRecovery = true; }
    }
    if (generation !== conversationGeneration || settledRecovery || !isStewardMode()) return { sessionId: sid, replayed: true, row: null, actsRow: null };
    // 重放只说明「上一次已经执行过」：不再追加第二条回执行，也不重挂第二枚撤回按钮。
    if (result && result.ok === true) invalidateStewardDeliveryPanels(feedEl(), sid, t);
    if (response.replayed === true || result.replayed === true) return { sessionId: sid, replayed: true, row: null, actsRow: null };
    const title = attempt.title;
    const label = stewardShortTitle(title || sid);
    const row = appendSteward(t('stewardShell.chat.handedOff', { title: label }), '', [], []);
    focusThread(sid, isNextLook(), false, since);   // 新界面：回执晚到也不换掉人后来选的、正在写的那条
    const undoRef = (result && result.undoRef) || null;
    // 只有带着显式回退锚点(新开的那一回合)的递话才给「撤回」:答提问 / 插话落在已有回合里,回退会删错东西。
    if (!handOffRewindTarget(undoRef)) {
      return { sessionId: sid, undoRef, row, actsRow: null };
    }
    const actsRow = el('div', 'steward-acts');
    const handedAt = Date.now();
    const undoBtn = button('steward-act', t('stewardShell.chat.undo'), async () => {
      // 过了那十秒，它可能已经答完、改过文件：撤回会把这些一起收走，先问一声。看钟，不看倒计时走没走完 —— 又递了一句、离开过这个视角，
      // 倒计时都会半路停下。
      if (Date.now() - handedAt >= STEWARD_UNDO_WINDOW_MS && !await confirmDanger({ titleKey: 'chat.rewindModalTitle', bodyKey: 'chat.rewindConfirm.one', bodyParams: { turns: 1 }, listKeys: ['changes.revertTurn.confirm'], okKey: 'stewardShell.chat.undo' })) return;
      stopUndoCountdown();
      undoHandOff({ sessionId: sid, undoRef, actsRow, attempt });
    });
    actsRow.appendChild(undoBtn);
    if (row) row.appendChild(actsRow);
    toEnd();
    // 10 秒到点：同一个按钮改称「换一条」。行为仍是「先回退再递」——点它 = 撤回 + 追问
    // 「那递给谁？」+ 就地打开候选列表（§8.12 第 3 条）。候选列表就是输入区 chip 的那一份
    // 手选列表沿用到访时已有的线程，输入内容不参与排序。
    // 事项视图一起到位。
    startUndoCountdown(undoBtn, () => {
      // 窄窗到点：整枚按钮换成「换一条」——文字与 aria-label 一起换（倒计时那个 span 随之被丢掉）。
      undoBtn.textContent = t('stewardShell.chat.switchTarget');
      undoBtn.setAttribute('aria-label', t('stewardShell.chat.switchTarget'));
      undoBtn.classList.add('steward-act-switch');
      // F5b：环没了、换上一枚「⇄」——【图标这一下变化】就是这次改口的过渡。改前是文字无声地换掉，
      // 用户根本注意不到按钮已经不是那个意思了。赋 textContent 顺手把环那个 span 也丢掉了，
      // 所以这里是从零重挂，不会出现「环 + 换一条」这种半截态。
      const switchMark = icon('swap', 12);   // F5b 收尾:换目标不是重试(见 icons.js 的 swap 头注)
      if (switchMark) undoBtn.insertBefore(switchMark, undoBtn.firstChild);
    });
    return { sessionId: sid, undoRef, row, actsRow };
  }

  // 未确认的递送：一行提示 + 两枚按钮。核对只读回执；重发带同一个 attemptId（服务端只执行一次）。
  // 所有结果都写回【这一行自己的】备注节点，不 append 到当前 feed —— 核对期间切换线程不会写错视图。
  function renderHandOffPending(attempt, failure = '') {
    const row = appendSteward(t(failure ? 'stewardShell.chat.handOffRejected' : 'stewardShell.chat.handOffUnknown', { title: stewardShortTitle(attempt.title || attempt.sessionId) }), '');
    appendAttachLine(row, attempt.attachments);
    const note = el('p', 'muted');
    if (row) row.appendChild(note);
    if (row) row.dataset.handoffAttempt = attempt.attemptId;
    const say = text => { if (note) note.textContent = text; };
    if (failure) say(failure);
    const actsRow = el('div', 'steward-acts');
    if (row) {
      row.dataset.recovered = String(!!attempt.recovered);
      row.settleHandoff = text => {
        if (feedEl()?.contains(row)) feedRowRevision += 1;
        row.dataset.handoffState = 'applied'; row.querySelector('.steward-say').textContent = text; say(''); settleRow(actsRow, text, 'done');
      };
    }
    const checkBtn = button('steward-act', t('stewardShell.chat.handOffCheck'), async () => {
      if (checkBtn.disabled) return;
      checkBtn.disabled = true; retryBtn.disabled = true;
      let response = null;
      try {
        response = await api('/api/steward/act', { method: 'POST', body: JSON.stringify({ checkAttempt: true, attemptId: attempt.attemptId, attemptWindow: attempt.window }) });
      } catch { response = null; }
      if (response && response.ok === true && response.applied === true) {
        forgetHandOff(attempt);
        say('');
        row?.settleHandoff(t('stewardShell.chat.handOffLanded'));
        return;
      }
      if (response && response.ok === true && response.state === 'not_applied') say(t('stewardShell.chat.handOffAbsent'));
      else say(t('stewardShell.chat.handOffCheckUnknown'));
      checkBtn.disabled = false; retryBtn.disabled = attempt.recovered || !['not_applied', 'applied', 'inflight'].includes(response?.state);
    });
    const retryBtn = button('steward-act', t('stewardShell.chat.handOffRetry'), async () => {
      if (retryBtn.disabled) return;
      checkBtn.disabled = true; retryBtn.disabled = true;
      // 原话已经上屏一次，重发不再 appendUser；服务端按 attemptId 重放时也不会执行第二次。
      // 重发失败的文案写回这一行（不写当前 feed），并明确说「仍未确认」。
      const outcome = await deliverHandOff(attempt, { silentPending: true, report: text => say(text) });
      if (outcome && outcome.pending) { say(t('stewardShell.chat.handOffRetryUnconfirmed')); checkBtn.disabled = false; retryBtn.disabled = false; return; }
      if (!outcome) { checkBtn.disabled = false; retryBtn.disabled = false; return; }   // 明确失败：错误已经印在这一行上
      say('');
      row?.settleHandoff(t('stewardShell.chat.handOffRetried'));
    });
    actsRow.append(checkBtn);
    if (!attempt.recovered) actsRow.append(retryBtn);
    const restore = button('steward-act', t('stewardShell.chat.handOffRestore'), () => {
      const restored = restoreHandoffDraft(attempt);
      say(t(restored?.ok ? 'stewardShell.chat.handOffDraftRestored' : 'stewardShell.chat.handOffDraftBusy'));
    });
    actsRow.append(restore);
    if (attempt.recovered) actsRow.append(button('steward-act', t('stewardShell.chat.handOffForget'), () => { forgetHandOff(attempt); row?.remove(); }));
    if (row) row.appendChild(actsRow);
    toEnd();
    return { sessionId: attempt.sessionId, undoRef: null, row, actsRow, pending: true };
  }

  function restoreHandOffs() {
    let rows = []; try { rows = handoffRecovery.list(); } catch { appendSteward(t('stewardShell.chat.handOffCacheReadFailed'), ''); return; }
    for (const attempt of rows) {
      if ([...(feedEl()?.children || [])].some(row => [row.dataset.handoffAttempt, row.dataset.handoffSaid].includes(attempt.attemptId))) continue;   // 那句话还在屏上：不说第二遍
      appendAttachLine(appendUser(attempt.text), attempt.attachments);
      renderHandOffPending({ ...attempt, recovered: true }, attempt.failure || '');
    }
  }

  // 撤回锚点：只认后端 117d 第 0 步补出的 undoRef.rewindTargetTurnSeq（= 被递那一回合将拥有的 seq，与 09-workflow
  // 的 plannedTurnSeq 同口径）。修前缺省时回落到「undoRef.turnSeq + 1」，没有 turnSeq 就是 0 + 1 —— 答提问那一支
  // 交回的 undoRef 恰好两样都没有，「撤回」把整条线程从第 1 回合起删光。没有显式锚点就不给撤回。
  function handOffRewindTarget(undoRef) {
    if (!undoRef || typeof undoRef !== 'object' || undoRef.kind === 'none') return 0;
    const explicit = Number(undoRef.rewindTargetTurnSeq);
    return Number.isFinite(explicit) && explicit > 0 ? explicit : 0;
  }

  // One guarded request owns stop, settlement and rewind, so a new execution cannot enter between them.
  async function undoHandOff({ sessionId, undoRef, actsRow, attempt }) {
    const sid = String(sessionId || '');
    let outcome;
    const target = handOffRewindTarget(undoRef);
    if (!target) return false;   // 没有锚点:连 stop 都不发(不能停掉用户自己那一回合)
    if (!Object.prototype.hasOwnProperty.call(undoRef, 'execution')) {
      showActProblem(actsRow, stewardActErrorMessage('execution_identity_required', t));
      return false;
    }
    try {
      const rewound = await api('/api/session/rewind', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, targetTurnSeq: target, rollbackFiles: true, guardExecution: true, expectedExecution: undoRef.execution }),
      });
      // 回退没成真就不许说「已撤回」（§8.1 原则 2 诚实优先）：按钮行留着，用户可以再点一次。
      if (!rewound || rewound.ok !== true) {
        showActProblem(actsRow, stewardActErrorMessage(rewound && rewound.error, t)
          || t('stewardShell.chat.errGeneric', { error: stewardReason(rewound && rewound.error, t) }));
        return false;
      }
      outcome = rewound.filesFailed?.length || rewound.filesNotRestored?.length ? 'stewardShell.chat.undoIncomplete'
        : rewound.filesReverted?.length ? 'stewardShell.chat.undone' : 'stewardShell.chat.undoneFilesKept';
      toastKeptCopies(rewound.filesReverted, rewound.filesFailed);
    } catch (error) {
      showActProblem(actsRow, stewardActErrorMessage(error, t) || t('stewardShell.chat.errGeneric', { error: stewardReason(error, t) }));
      return false;
    }
    // 引擎没有检查点时 rewind 只回消息不回文件——如实标注，不假装全撤了（§8.1 原则 2「诚实优先」）。
    // F5b 第三态：整行按钮退成一句安静的「✓ 已撤回」（设计稿「图标集」画板第二行末格）。
    settleRow(actsRow, t(outcome), 'done');
    // 递给别人的就是这句：连同附件回到框里，不用重打。框里正写着别的，它就等那份发走再来，也不问递给谁 —— 那张列表改的是框里那份的去处。
    if (!giveBack({ text: attempt.text, attachments: attempt.attachments.map(file => ({ ...file })) })) { composerNote(t('stewardShell.chat.handOffDraftBusy')); return true; }
    appendSteward(t('stewardShell.chat.whoInstead'), '');
    try { pickTarget(); } catch { /* 候选列表打不开不影响撤回本身已经完成 */ }
    return true;
  }

  // ── §8.9 每次打开只汇报本次 ─────────────────────────────────────────────────
  let visitRevision = 0, activeVisit = null, visitStartedAt = '', pickerThreads = []; const setActiveVisit = request => { activeVisit = request; feedEl()?.setAttribute('aria-busy', String(!!request)); }, openReturnThread = id => (globalThis.matchMedia?.('(max-width: 760px)').matches ? openThread(id) : focusThread(id, false, true));
  let lastRenderedAt = '';   // 117j W2-4：对话流已经画到哪一条（createdAt 水位）。进壳渲染历史时一路推高，收件箱增量以它为界。

  function clearFeed(goes = () => true) {
    parkAvatar();   // W2-3 陷阱：不先送回头部，头像会跟着被清掉的那一行一起消失
    for (const row of [...(feedEl()?.children || [])]) if (goes(row)) row.remove();
  }

  // 问候 ＋「你不在的时候」（170-9；事实由服务端从记录里拼，不调模型）＋ 一行按钮。等你回答的几件也在里面，不另外各画一行。
  function renderDigest(visit) {
    const row = appendSteward(t('stewardShell.chat.greeting'), '');
    if (!row) return; if (isNextLook() && digestRow?.isConnected) presentReturn(digestRow, digestVisit, null, false);
    digestRow = row; digestVisit = visit;
    row.appendChild(awayReport(visit, { t, open: openThread }));
    renderDigestActs(row, visit, t, onboardingActs(), renderActs);
    if (isNextLook()) presentReturn(row, visit, openReturnThread, true);
    showMotionPreview(row);
  }

  // 「开始引导」那一枚（零到一枚）。两个入口共用同一份判据与同一份文案：
  // 号文只点了 renderDigest，但**真正的新用户走的是 renderFirstRun** —— 全新 HOME 第一次进壳时
  // 没有待决、没有焦点、摘要也是空的，enterVisit 的 `nothing` 分支画的是首跑那条自我介绍
  // （renderDigest 一次都不会跑）。只钉 renderDigest 等于这枚按钮对新装的人不存在，
  // 所以两处都挂（执行者证伪，见交付报告；32 号文 §4 纪律 1）。
  function onboardingActs() {
    if (typeof openOnboardingWizard !== 'function') return [];
    if (!stewardOnboardingPending(state && state.config)) return [];
    return [{ kind: STEWARD_ONBOARDING_ACT, label: t('onboarding.wizard.start') }];
  }

  // 首次：一句自我介绍 ＋ 三个可点例子（点了即填入输入框，不自动发送，§8.9 第一条）。
  // 走查 U14：到访可能早于 setLocale(config.locale) 落定（Windows 上实测），这一段就停在默认语言。
  // 它还是对话里最后一行时，语言一变就原样重画一遍；对话已经往下走了就不动（不改历史）。
  let firstRunRow = null;
  // 到访问候(「Welcome back.」＋摘要)同理:它还是最后一行时,语言一变就用同一份到访数据原样重画。
  let digestRow = null, digestVisit = null, cardRow = null;   // cardRow：「先接一个模型」那张卡，接上以后它说的就不对了，重画时不留
  const showMotionPreview = createMotionOffer(state, t, openClassicWindow, isStewardMode);
  const syncWelcomePreview = () => showMotionPreview(digestRow?.isConnected ? digestRow : firstRunRow);
  try {
    globalThis.addEventListener('i18n:change', () => {
      const lastRow = row => row && row.isConnected && row.parentNode.lastElementChild === row;
      const redraw = (row, draw) => {
        parkAvatar();   // W2-3 陷阱：头像此刻就住在这一行里，不先送回头部会跟着被删(第四个销毁点)
        row.remove();
        // Translating the same welcome row is not new conversation activity.
        const before = feedRowRevision;
        try { draw(); } finally { feedRowRevision = before; }
      };
      if (engineGated && lastRow(cardRow) && isStewardMode() && (previewMotionId(state) || cardRow.querySelector('.look-motion-trial'))) {
        renderEngineGate();
      } else if (lastRow(firstRunRow)) {
        const row = firstRunRow;
        firstRunRow = null;
        redraw(row, () => renderFirstRun());
      } else if (lastRow(digestRow) && digestVisit) {
        const row = digestRow;
        digestRow = null;
        redraw(row, () => renderDigest(digestVisit));
      }
    });
  } catch { /* 无 window（单测）时不挂 */ }
  function renderFirstRun() {
    const row = appendSteward(t('stewardShell.chat.intro'), '');
    if (!row) return;
    firstRunRow = row;
    const box = el('div', 'steward-examples');
    for (const key of ['stewardShell.chat.example1', 'stewardShell.chat.example2', 'stewardShell.chat.example3']) {
      const text = t(key);
      box.appendChild(button('steward-example', text, () => {
        const input = byId('stewardComposerInput');
        if (!input) return;
        input.value = text;
        input.focus();
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }));
    }
    row.appendChild(box);
    // 122-L1b（§2.13）：全新一台机器第一次进管家壳走的就是这一支 —— 引导入口必须在这里，
    // 否则「新装默认落管家视角」的人一辈子看不见它（见 onboardingActs 的头注）。
    const acts = renderActs(row, onboardingActs());
    // 引导走完的那一刻收掉这枚「开始引导」（修前它一直留到下次打开）。
    if (acts) {
      const settled = () => {
        if (stewardOnboardingPending(state && state.config)) return;
        document.removeEventListener(CONFIG_CHANGED_EVENT, settled);
        acts.closest('.steward-act-group')?.remove();
      };
      document.addEventListener(CONFIG_CHANGED_EVENT, settled);
    }
    showMotionPreview(row);
  }

  // 只渲染 at >= visit.startedAt 的回合（§8.9「上次对话不显示，已归档进行动流水」）。会话消息带
  // createdAt（02-session-store 的既有字段），助手消息上的 steward 字段是该回合的结构化回复。
  function renderHistorySince(messages, startedAt) {
    const cut = Date.parse(String(startedAt || ''));
    const floor = Number.isFinite(cut) ? cut : 0;
    let rendered = 0;
    // 117s-C：上一条【收件箱】系统消息里写着这一回合是被哪条线程叫醒的（stewardEventLine 的
    // 「线程「X」(id)」）。它自己不上屏，但它的来源要跟着下一条管家回复走。
    let inboxSource = null;
    // 117s-H2：同一条消息里还写着「线程第 N 回合跑完了」——交付卡据此挑对那一回合的原文。
    let inboxTurnSeq = 0;
    let lastFailureKind = '';
    for (const message of (Array.isArray(messages) ? messages : [])) {
      if (!message || (message.role !== 'user' && message.role !== 'assistant')) continue;
      const at = Date.parse(String(message.createdAt || ''));
      if (Number.isFinite(at) && at < floor) continue;
      // 117j W2-4：记住「已经画到哪一条」的水位。ISO 8601 是定长 UTC 串，字典序即时间序。
      const stampAt = String(message.createdAt || '');
      if (stampAt && stampAt > lastRenderedAt) lastRenderedAt = stampAt;
      // 123-N1 ③ 防御：同一条消息（按 createdAt 认身份）在屏上只画一次。水位是【第一道】闸，
      // 这是第二道 —— 水位万一没推上去（老回执、对齐那一发也失败、两处增量抢跑），这里兜住，
      // 不至于整段历史再来一遍（用户 2026-09-13 看到的就是这个）。
      if (stampAt && feedHasCreatedAt(stampAt, message)) { if (message.meta?.origin !== 'inbox' && !message.steward?.quiet) lastFailureKind = (message.role === 'assistant' && !message.steward && storedFailureView(message, state?.config)?.signature) || ''; continue; }   // 不重画，可它是为什么没成的要记着：后面同一个原因的照旧只说一遍
      rowPlace = placeAmong(around, stampAt);
      if (message.role === 'user') {
        // 收件箱触发的回合没有「用户的话」：那条 user 消息是系统事件，落盘在 meta.origin='inbox'
        // 上（09-workflow 的 messageMeta），不是用户本人说的，不该在对话流里冒充成用户气泡。
        if (message.meta && message.meta.origin === 'inbox') {
          inboxSource = stewardInboxSource(String(message.content || ''));   // 117s-C：只取来源，正文照旧不上屏
          inboxTurnSeq = stewardInboxTurnSeq(String(message.content || ''));   // 117s-H2：顺手取回合号
          continue;
        }
        lastFailureKind = '';
        const userRow = appendUser(String(message.content || ''));
        if (userRow && stampAt) userRow.dataset.createdAt = stampAt;   // 123-N1 ③：给这一行盖上身份
        rendered += 1;
        continue;
      }
      const stamp = (message.steward && typeof message.steward === 'object') ? message.steward : null;
      const failedLaunches = !stamp && Array.isArray(message.stewardReceipts) ? gatherUnoffered(message.stewardReceipts.filter(one => one?.tool)) : [];
      if (stamp ? stamp.quiet : !failedLaunches.length && !message.switches?.length && saidNothing(message.content)) { inboxSource = null; inboxTurnSeq = 0; if (stamp && drawQuietRound(feedEl(), stampAt, Number(stamp.quiet), { appendRow, t, before: rowPlace })) rendered += 1; continue; }
      const failure = stamp ? null : storedFailureView(message, state?.config);
      // 同一个原因连着失败几次（密钥不对时每条线程收工都会试一次）只说一遍。
      if (!failedLaunches.length && failure && failure.signature === lastFailureKind) { inboxSource = null; inboxTurnSeq = 0; continue; }
      lastFailureKind = failure ? failure.signature : '';
      // 落盘的按钮哪几枚还画：见下面 renderActs 那一段。
      const kept = stamp ? pressed.read() : null, over = (act, index) => pressed.was(stampAt, index) || hasLaunchReceipt(stamp, act, index), done = (act, index) => pressed.done(stampAt, index) || hasLaunchReceipt(stamp, act, index);
      const open = (act, index) => isNavigationAct(act) || Boolean(kept && act && act.kind === 'tool' && !over(act, index)), among = which => (Array.isArray(stamp.acts) ? stamp.acts.filter(which) : []);
      const actions = stamp ? stewardUnofferedActions(stamp.actions, actsDrawn(stamp.acts, stamp, open), among(done), among((act, index) => over(act, index) && !done(act, index))) : failedLaunches;
      const row = appendSteward(failure ? '' : String((stamp && stamp.say) || stewardReadableContent(message.content) || (stamp ? '' : t('stewardShell.chat.unreadable'))), stamp ? stamp.why : '',
        actionWhyLines(actions));
      // 124-P3：回放这条路也要有可见回执 —— 刷新一次页面就看不见「它到底做成了没有」，
      // 等于兜底只兜了一半（与 123-P1 ① 那条 contractIncomplete 回执同一条纪律）。
      // 落盘的章正是第三态 no_receipt 的用武之地：老回合／被截断的行可能压根没有 result。
      appendProviderSwitches(row, stamp || message, t, !!failure);
      if (failedLaunches.length) appendActionReceipts(row, failedLaunches, true);
      if (failure && row) paintFailure(row, null, failure, null, failedLaunches);
      if (stamp) appendActionReceipts(row, actions);
      if (row && stampAt) row.dataset.createdAt = stampAt;   // 123-N1 ③：给这一行盖上身份
      // 117s-C：只有 trigger==='inbox' 的回合才加小头。落盘的 stamp 里【没有】来源线程 id
      // （13h 只盖了 'user'/'inbox' 这一个字面量），所以来源取自上一条收件箱消息；它也没有时
      // 退到「本回合真开／真续的那条线程」（executedThreadSessionId）；两个都没有就不加。
      // 117s-H4：新回合的 stamp.trigger 是对象 { kind, sessionId?, title?, turnSeq? }，老回合是
      // 'user'/'inbox' 字符串；stewardTriggerInfo 把两种都归一（回执优先，抠行法留作老回合的回落）。
      const trigger = stewardTriggerInfo(stamp);
      // 117v-V1 ③（用户第十轮走查③「为啥最上面那不像设计图那样，一个一个小胶囊代表一个个线程」）：
      // executedThreadSessionId 认的是【这一回合真执行成功的开线程工具】，它对 inbox 与 user 两种
      // 回合一样成立 —— 117s-C 却把它连同线程卡一起关在 inbox 这一支里。于是「用户问一句、管家
      // 当场开了一条线程」那一轮长不出线程卡（121-K4-3 之前，线程卡还是频道条 chip 的唯一来源；
      // 频道条退役之后，它仍然是「这一轮到底开了哪条线程」在对话流里的唯一回执）。这里把它放出来：
      // 来源仍按「回执 > 收件箱事件行 > 本回合真开的那条」的老次序取，只是最后那一档不再限于 inbox。
      const executed = stamp ? executedThreadSessionId(stamp.actions) : '';
      const executedSource = executed ? { sessionId: executed, title: '' } : null;
      const opening = trigger.kind === 'inbox'
        ? ((trigger.sessionId ? { sessionId: trigger.sessionId, title: trigger.title } : null)
          || inboxSource || executedSource)
        : executedSource;
      if (opening) {
        attachSource(row, opening);
        // F1：线程卡。同一条线程连着的几条合成一张（色条＋卡头），管家本人的话不进这一支。
        // 排在交付卡【之前】：卡头要插在来源小头前面，而交付卡是插在话后面的，两者互不挤位。
        attachThreadCard(row, { ...opening, turnSeq: trigger.turnSeq || inboxTurnSeq });
        // 117s-H2 的交付卡【不】跟着放出来 —— 边界就钉在这一行：交付卡说的是「它交付的原文」，
        // 而管家刚开的那条线程这一回合还没跑完、根本没有交付，放出来只会给每一条用户回合垫一句
        // 「这一次没取到原文」。（顺带纠一处口径：它并不多发请求 —— 卡头与交付卡 await 的是
        // loadDeliverable 同一个被缓存的 promise，键是 sessionId|turnSeq，V9 钉着这件事。所以
        // 拦住它的理由是【没有可显示的东西】，不是省一发请求。）
        if (trigger.kind === 'inbox') attachDeliverable(row, { ...opening, turnSeq: trigger.turnSeq || inboxTurnSeq });
      }
      inboxSource = null; inboxTurnSeq = 0;
      // 123-P1 ②（38 号文；与 ① 同一次真机走查翻出来的伴生 bug，独立存在）：回放**只画导航类**。
      // 修前这里是 `renderActs(row, stamp.acts)` —— 落盘的 acts 整份重画。而落盘的章里【没有】
      // 「这一枚点过没有」的记录，于是「知道了」这类表态、以及 tool 那种一次性动作，用户点完
      // 已经落成灰字回执了，刷新一次页面或切一次视角，它们全部原样复活，看上去像从没点过。
      // 裁决出处是 117v-V1 ②（上面 isNavigationAct 的头注，用户第十轮走查②）：**导航不是表态**
      // —— open_thread 没有任何副作用、从 2.0 视窗回来还要再点同一枚，它本来就该反复点；
      // dismiss／tool 是一次性的，点完这一枚就该消失。同一条裁决在 runAct 里管「点完落不落回执」，
      // 在这里管「回放要不要重画」，判据是同一个 isNavigationAct，不新造第二张表。
      // 3.2.1：要你按一下才办的那几枚（tool）也回来 —— 管家先开口的那条、离开看了一眼工作台再回来的那条，字还写着「按一下」，
      // 按钮却没了。按过没有由 pressedBook 记着；「知道了」这类表态照旧不重画。
      if (stamp) renderActs(row, stamp.acts, null, open, stamp);
      // 123-P1 ①：契约不完整那一轮的灰字系统回执，回放这条路也要有（live 在 finishReply 里）。
      // 用户刷新一次页面就看不见「这一轮它什么都没做」，等于兜底只兜了一半。
      if (stamp && stamp.contractIncomplete === true) appendContractReceipt(row);
      rendered += 1;
    }
    if (rendered) follow();   // 最后一行的回执与按钮是滚到底之后才排上去的
    return rendered;
  }

  // 117j W2-4（用户走查⑤「收件箱触发的回复不进对话流」）：线程跑完 → 收件箱唤醒管家 → 管家回了一句，
  // 而屏幕上一个字都不变 —— 那条回复只落在会话文件里，对话流却只在【进壳】那一刻渲染过一次历史。
  // 这里按 116-4 新加的 「?since=」 拉增量（整份拉一条长会话是几百 KB 的重复载荷），只画比已画过的
  // 最后一条更新的那些。去重口径是 createdAt：「?since=」 在服务端已按它过滤，这里只需记住水位。
  // 123-N1 ③：这条 createdAt 的消息是不是【已经在屏上】。逐行比 dataset 而不是拼一条属性选择器
  // ——  createdAt 是从服务端来的字符串，拼进选择器就是一处 CSS 注入面；行数本来就有界，逐行比更便宜
  // 也更诚实。data-created-at 由 renderHistorySince 与 finishReply 两处唯一地盖上。
  function feedHasCreatedAt(stampAt, message) {
    if (!stampAt) return false;
    for (const node of feedEl()?.querySelectorAll('.steward-msg') || []) {
      if (node.dataset && node.dataset.createdAt === stampAt) return true;
      // 你刚在这一页说的那一句，画的时候还不知道记录里的时刻：认出来，盖上。后面那行答复更早，说明它早已答过，同话是另一个窗口新说的。
      if (message.role === 'user' && !node.dataset.createdAt && node.dataset.sentAt <= stampAt && !answeredBefore(node, stampAt)
        && node.querySelector('.steward-say')?.textContent === String(message.content || '').trim()) { node.dataset.createdAt = stampAt; return true; }
    }
    return false;
  }

  // 123-N1 ①的退路：回执没带 createdAt（老服务端、或落盘时刻读不到）时，拉一发与 appendSince
  // 【同一条】增量，但**只推水位不画**——本回合的话此刻就在屏上（finishReply 刚画完），再画一遍
  // 正是要治的那个病。失败一律沉默：对不齐水位最坏只是下一次增量多画一遍，而 ③ 那道防御还在。
  async function alignWatermark() {
    const generation = conversationGeneration;
    const since = String(lastRenderedAt || visitStartedAt || '');
    if (!since) return;
    let payload = null;
    try { payload = await api('/api/sessions/steward?since=' + encodeURIComponent(since) + '&view=transcript'); } catch { return; }
    if (generation !== conversationGeneration || resetBusy) return 0;
    const messages = (payload && payload.session && Array.isArray(payload.session.messages)) ? payload.session.messages : [];
    for (const message of messages) {
      const stampAt = String((message && message.createdAt) || '');
      if (stampAt && stampAt > lastRenderedAt) lastRenderedAt = stampAt;
    }
  }

  // 用户主动重开旧交付：只展示已有回合，不伪造一轮管家回复，也不推进历史水位。
  function openDelivery(source) {
    const id = String(source?.sessionId || '');
    const seq = Number(source?.turnSeq);
    const feed = feedEl();
    if (!feed || resetBusy || !id || !Number.isInteger(seq) || seq <= 0) return false;
    const existing = Array.from(feed.querySelectorAll('.steward-deliverable')).find(node =>
      node.dataset.sessionId === id && Number(node.dataset.turnSeq) === seq);
    if (existing) { existing.scrollIntoView({ block: 'start', behavior: 'smooth' }); return true; }
    const row = appendRow('ruyi');
    if (!row) return false;
    row.dataset.deliveryHistory = 'true';
    const origin = { sessionId: id, turnSeq: seq, title: String(source.title || '') };
    attachThreadCard(row, origin);
    const block = attachDeliverable(row, origin);
    if (block) block.scrollIntoView({ block: 'start', behavior: 'smooth' });
    return !!block;
  }

  async function appendSince(sinceIso) {
    const generation = conversationGeneration;
    const since = String(sinceIso || lastRenderedAt || visitStartedAt || '');
    if (!since) return 0;
    let payload = null;
    try { payload = await api('/api/sessions/steward?since=' + encodeURIComponent(since) + '&view=transcript'); } catch { return 0; }
    if (generation !== conversationGeneration || resetBusy) return 0;
    const messages = (payload && payload.session && Array.isArray(payload.session.messages)) ? payload.session.messages : [];
    if (!messages.length) return 0;
    const rendered = renderHistorySince(messages, since);
    if (!rendered) return 0;
    place.came(since);
    // W2-1 同款：这一轮里管家自己开／续的线程，追加完就直接展示（收件箱回合尤其需要 ——
    // 用户根本没在跟管家说话，屏幕上得自己把结果摆出来）。
    let lastStamp = null, begun = 0, asked = 0;   // begun：这一轮从什么时候起。不是这一页问的，没有「交出去时」可记
    for (const message of messages) {
      if (message?.role === 'user') asked = Date.parse(message.createdAt);
      if (message && message.role === 'assistant' && message.steward && typeof message.steward === 'object') { lastStamp = message.steward; begun = asked; }
    }
    const opened = lastStamp ? executedThreadSessionId(lastStamp.actions) : '';
    if (opened) focusThread(opened, true, false, chosenUntil(begun));
    return rendered;
  }

  let lain = '';   // 这一页画过的那次到访

  // 这一次到访的页面：「你不在的时候」在最上面，这一次说过的话接在下面，最上头是看更早的。stays 说哪几行不拿走：记录里的话按时间排在它们之间。
  function layVisit(visit, messages, stays, keepReport = false, lastSeen = '') {
    const feed = feedEl(), pending = Array.isArray(visit.pending) ? visit.pending : [], { keep, open } = visitRows([...feed.children], row => ![digestRow, firstRunRow, cardRow].includes(row) && !(row.dataset.quiet && messages.some(m => m?.createdAt === row.dataset.createdAt)) && stays(row)), goes = row => !keep.has(row) && !(keepReport && row === digestRow);   // 巡检那行灰字一行顶记录里的好几条：记录里有的就整行重画，不留着再数一遍
    older.begins(visitStartedAt = String((visit.visit && visit.visit.startedAt) || ''));   // 画上了才算：没画成的，下一次一动再来
    lastSeen ||= place.back();
    const held = lain && lain === visitStartedAt ? place.now() : null;
    lain = visitStartedAt;
    pickerThreads = Array.isArray(visit.threads) ? visit.threads : []; setPresence({ pendingCount: pending.length });
    clearFeed(goes); giveBackUndelivered(messages, goes); resealThreads();
    // 走查 #2：一条线程、一件事都没有（全新安装、走完向导回来）时不说「你回来了。没有新事」，仍是首跑那条自我介绍 ＋ 示例 ＋ 引导入口。
    const nothing = !pending.length && !visitFocusOf(visit) && !visit.away, kept = [...feed.children];
    const speaking = streaming && kept.findLast(row => row.dataset.sentAt)?.dataset.sentAt;   // 正在回的那一句由这一页自己画完
    let rendered = 0; around = kept; rowPlace = kept[0] || null;
    try {
      // 170-9：「你不在的时候」在这一次到访里一直在最上面，刷新、切一次视角都不丢；这一次说过的话接在它下面。
      if (!keepReport && (visit.away || visit.newVisit === true || (isNextLook() && pending.length))) { if (!nothing) renderDigest(visit); else if (!kept.length) renderFirstRun(); }
      rendered = renderHistorySince(speaking ? messages.filter(m => !(String(m?.createdAt || '') >= speaking)) : messages, older.since());
    } finally { around = []; rowPlace = null; }
    if (!rendered && !kept.length) {
      if (nothing && !firstRunRow?.isConnected) renderFirstRun(); else if (!digestRow?.isConnected && !nothing) renderDigest(visit);
    }
    const box = older.offer(Boolean(visit.earlier)); if (open) box?.querySelector('button')?.click();   // 刚按开过：新框直接展开，不让人再按一次
    moveAvatarTo([...feed.querySelectorAll('.steward-msg-ruyi')].at(-1));
    restoreHandOffs();
    place.drawn([digestRow, firstRunRow].find(row => row?.isConnected), held);
    place.came(held ? lastSeen : '');
  }

  async function enterVisit() {
    const generation = conversationGeneration, rowRevision = feedRowRevision, hadActiveSend = streaming || sendQueue.length > 0;
    const preserveFeed = () => hadActiveSend || feedRowRevision !== rowRevision;
    // 配置还没到（开机头一拍就在管家视角）：这一次不算到访过，配置到了那一拍再来（steward-shell.js syncStewardShellAvailability）。
    if (!(state && state.config && state.config.stewardEnabledV1 === true)) { entered = false; return null; }
    if (!syncEngineGate()) { renderEngineGate(); return null; }
    const lastSeen = place.back(), request = ++visitRevision, stale = () => activeVisit !== request || generation !== conversationGeneration || resetBusy; setActiveVisit(request);   // a return can overtake the visit before it: only the latest request owns the report
    try {
      // 页面自己打开的（窗口没有焦点）：照样画，但不算你来过；你一动，下面的 cameBack 会再报一次。
      const visit = await api('/api/steward/visit', { method: 'POST', body: JSON.stringify(doc().hasFocus() ? {} : { here: false }) });
      if (stale() || !visit || visit.ok !== true) return null;
      // 117j classic-4：刚开始的一次到访还一句话都没有，**不必去拉历史**（第一次进壳时管家会话还没落盘，必然 404）。你先开口、页面后来的那种不算 newVisit，照常去拿。
      let history = null;
      if (visit.newVisit !== true) { try { history = await api('/api/sessions/steward' + '?view=transcript'); } catch (error) { if (feedEl()?.children.length && Number(error?.status) !== 404) throw error; } }   // 这一刻拿不到说过的话：屏上有的就不清
      if (stale()) return null;
      // 切一次视角回来：屏上留着回来以后做的，与记录对得上号的不重画；等回答的这一会儿有人说了话，就什么都不动。A late arrival must not detach rows added or settled while it was loading.
      if (visitStartedAt && preserveFeed()) { restoreHandOffs(); return visit; }
      const messages = (history && history.session && Array.isArray(history.session.messages)) ? history.session.messages : [];
      lastRenderedAt = '';   // 117j W2-4：整屏重画,水位跟着归零——renderHistorySince 会把它重新推上去
      layVisit(visit, messages, row => sinceReturn(row, visit), false, lastSeen);   // 每次画都留住回来以后做的；记录里已有的行由 createdAt 认，不画两遍
      return visit;
    } catch (error) {
      if (stale() || preserveFeed()) return null;
      // 引擎不支持是唯一要当场说清楚的失败（否则用户以为管家坏了）；其它失败保持沉默，下次进壳再试。
      if (engineProblemInfo(error)) cardRow = showEngineProblem(enterVisit, engineProblemInfo(error));
      return null;   // 到访失败不该让管家壳白屏：状态区已有 117a 的兜底，下次进壳再试
    } finally {
      if (activeVisit === request) setActiveVisit(null);
      // 150 U8（4C 审查建议 4）：一次到访不管成败都告诉壳层「对话流这一拍定形了」—— 到访失败时一行都没有，
      // 首屏定形闸不能只等「第一行」。迟绑定（与 setPickTargetHandler 同纪律），缺席即无事。
      try { if (!activeVisit && visitSettledHandler) visitSettledHandler(); } catch { /* 旁路 */ }
    }
  }

  // What is far above the end of his talk leaves the page while it stays open, and comes back from the record (steward-older.js).
  const older = createOlderTalk({ feedEl, place, offer: { api, t, renderMarkdownInto, reason: error => stewardReason(error, t) },
    settle() {                                              // the first row of a thread that is left carries its heading now
      resealThreads();
      for (const row of feedEl().querySelectorAll(':scope > .is-thread-start')) if (cardSources.has(row) && !row.querySelector(':scope > .steward-thread-head')) attachThreadHead(row, cardSources.get(row));
    },
    holds: row => [digestRow, firstRunRow, cardRow].includes(row) || inHand(row) || [...row.querySelectorAll('.steward-act:not(:disabled)')].some(btn => { const act = actButtons.get(btn); return act ? !act.stays && !act.dismiss : btn.matches('.is-retry'); }),
    async read() {
      const generation = conversationGeneration, got = await api('/api/sessions/steward?view=transcript');
      return generation !== conversationGeneration || resetBusy ? null : got?.session?.messages || [];
    },
    draw(messages) {
      const feed = feedEl(), had = new Set(feed.children), face = byId('stewardAvatar')?.closest('.steward-msg');
      around = [...had].filter(row => row !== digestRow);
      try { renderHistorySince(messages, messages[0].createdAt); } finally { around = []; rowPlace = null; }
      moveAvatarTo(face);                                   // it stays with his latest word
      return [...feed.children].filter(row => !had.has(row));
    } });
  // 170-7：页面一直开着，人走了又回来（一动就报到，每分钟最多一次；steward-away.js）。服务端已经是另一次到访 —— 离开得够久，或者你先开了口、
  // 先在别的窗口里来过 —— 这一页就接着说「你不在的时候」，屏上的话不动。旧话刚按设置归档了：只拿走你回来以前的，回来以后说的、按的都留着。
  async function cameBack() {
    const generation = conversationGeneration, revision = visitRevision, end = feedEl()?.lastElementChild;
    const visit = await api('/api/steward/visit', { method: 'POST', body: JSON.stringify({ seen: true, startedAt: visitStartedAt }) });
    if (generation !== conversationGeneration || (isNextLook() && revision !== visitRevision) || resetBusy || !visit?.visit || visit.visit.startedAt === visitStartedAt) return;
    // Confirming the same absence must leave the interactive report mounted, even during archival.
    const feed = feedEl(), place = feed.scrollTop, same = digestRow?.isConnected && String(digestVisit?.away?.from || '') === visit.away?.from, keepReport = same && isNextLook() && returnInUse(digestRow);
    if (keepReport) {
      digestVisit = refreshReturn(digestRow, visit, v => awayReport(v, { t, open: openThread, previous: digestRow }));
      renderDigestActs(digestRow, digestVisit, t, onboardingActs(), renderActs);
    }
    if (visit.archive?.archived > 0) { layVisit(visit, [], row => sinceReturn(row, visit), keepReport); if (same) feed.scrollTop = place; return; }
    visitStartedAt = String(visit.visit.startedAt || ''); pickerThreads = visit.threads || [];
    if (lain) lain = visitStartedAt;   // 这一页接着说的那次到访，回来时照样停在原地
    if (!visit.away || keepReport) return;
    const old = digestRow?.isConnected && (same || digestRow === end) ? digestRow : null, next = (old || (end?.isConnected ? end : null))?.nextElementSibling;
    if (old) { parkAvatar(); old.remove(); } renderDigest(visit);
    if (next) { feed.insertBefore(digestRow, next); moveAvatarTo([...feed.querySelectorAll('.steward-msg-ruyi')].at(-1)); }   // 等回答的这一会儿他已经开口了：放在他那句前面，不打断
    resealGroups(); if (same) feed.scrollTop = place; else if (!next) digestRow.scrollIntoView({ block: 'start' });
  }

  // 一次「进壳」只到访一次。config 每次刷新都会重跑准入判定（provider-settings 的 fillSettings →
  // syncStewardShellAvailability），若那条路径直接调 enterVisit()，正在进行的对话会被反复清屏重画。
  let entered = false;
  // 走查 #1：没有能回话的模型时，到访之前先挡一道 —— 画「先接一个模型」卡、输入框置灰说明原因（enterVisit 开头）。
  // 每次 config 刷新 steward-shell 的 syncConversation 都先调一次 syncEngineGate：接上了就把「已到访」复位，
  // 紧接着那一句 ensureVisit 重新到访（ensureVisit／resetConversation 两个函数体一字不动，I7／I9 锁）。
  let engineGated = false;
  // 设置里调整了备选顺序、默认模型或地址时要重画卡片。配置不变时保留卡上的保存错误提示。
  let engineGateKind = '';
  const currentEngineGateKind = () => JSON.stringify([stewardEngineOffer(state?.config), Boolean(state?.config?.stewardFallbacksV1?.length), previewMotionId(state)]);
  function syncEngineGate() {
    // 服务端洗过的 config 恒带 providers 数组；没有这一项＝config 还没到（或宿主只给了一份最小 config）→ 不知道，就不挡
    // （挡错了比不挡更糟：输入框被锁死。真没模型时服务端那句兜底照样说人话）。
    const cfg = state && state.config;
    const ready = !(cfg && Array.isArray(cfg.providers)) || stewardEngineReady(cfg);
    const input = byId('stewardComposerInput');
    if (input) {
      setComposerDisabled(input, !ready);   // 151 阶段 1E：维护闸门关着时只记下意愿，闸门放开时按它恢复
      const key = ready ? 'stewardShell.compose.placeholder' : 'stewardShell.compose.needModel';
      input.placeholder = t(key);
      input.setAttribute('data-i18n-attr', 'placeholder:' + key);   // 语言包晚到、重新套用 data-i18n-attr 时不把「先接模型」写回默认句（N2 偶发的根）
    }
    const send = byId('stewardComposerSend');
    if (send) send.disabled = !ready;
    if (ready && engineGated) { engineGated = false; entered = false; }   // 接上了：下面那一拍重新到访
    if (!ready && entered && !engineGated) entered = false;   // 代码走查 C15：看着的时候掉线 → 下一拍重进，画「先接模型」卡（engineGated 随之置上，接上后才会重新到访）
    if (!ready && engineGated && engineGateKind !== currentEngineGateKind()) entered = false;   // 走查 P0：闸还关着但理由变了 → 下一拍重画那张卡
    if (ready) syncWelcomePreview();
    return ready;
  }
  function renderEngineGate() {
    engineGated = true;
    engineGateKind = currentEngineGateKind();
    // 这一拍的到访就是画这张卡：画完即「已到访」。enterVisit 开头那一句 syncEngineGate 还拿着画之前的状态（上一种卡、
    // 或 C15 那条「看着的时候掉线」），会把 entered 顺手拨回 false —— 不在这里拨正，下一个配置事件就会 clearFeed 再画一遍，
    // 把「改用 X」按钮失败时 showActProblem 写进卡里的那句原因一并抹掉（审查发现）。
    // 卡片随后该不该重画只看 syncEngineGate：接上了（engineGated 复位）或理由变了（engineGateKind 不同）才拨回 false。
    entered = true;
    clearFeed(row => [digestRow, firstRunRow, cardRow].includes(row) || !sinceReturn(row, { visit: { startedAt: visitStartedAt } }));
    giveBackUndelivered([], () => true);   // 换模型之前没送到的那句：回输入框
    const offer = stewardEngineOffer(state?.config);
    if (offer || state?.config?.stewardFallbacksV1?.length) {
      const message = t(!offer ? 'stewardShell.chat.noValidBackup' : offer.backup ? 'stewardShell.chat.backupOffer' : 'stewardShell.chat.engineNeedsOpenAi');
      cardRow = showEngineProblem(async () => { syncEngineGate(); await ensureVisit(); }, { message });
      return;
    }
    const row = cardRow = appendSteward(t('stewardShell.chat.needModel'), '');
    if (!row) return;
    row.appendChild(el('p', 'steward-say', t('stewardShell.chat.needModelHow')));
    renderActs(row, [{ kind: STEWARD_ONBOARDING_ACT, label: t('stewardShell.chat.connectModel'), primary: true }]);
    showMotionPreview(row);
  }
  function ensureVisit() {
    if (entered) return null;
    entered = true;
    return enterVisit();
  }

  // 离开管家壳：清倒计时（唯一的后台活动）并把「已到访」复位——下次进壳重新汇报本次。
  function resetConversation() {
    entered = false;
    stopUndoCountdown();
  }

  async function startNewConversation() {
    if (resetBusy) return;
    resetBusy = true;
    conversationGeneration += 1;
    activeStreamController?.abort();
    activeStreamController = null;
    if (activeStreamRow?.parentNode) { parkAvatar(); activeStreamRow.parentNode.removeChild(activeStreamRow); resealGroups(); }
    activeStreamRow = null;
    const unsent = [...undelivered, ...sendQueue.splice(0, sendQueue.length)];   // 没送到的和还在排队的几句不属于旧聊天，也不扔掉
    undelivered.clear();
    const waits = unsent.length > 0 && !takeBack(unsent);
    streaming = false;
    setActiveVisit(null);
    stopUndoCountdown();
    const control = byId('stewardNewConversation');
    if (control) control.disabled = true;
    const input = byId('stewardComposerInput');
    const send = byId('stewardComposerSend');
    if (input) input.disabled = true;
    if (send) send.disabled = true;
    setPresence({ streaming: false, phase: 'idle' });
    try {
      const result = await api('/api/steward/reset', { method: 'POST', body: '{}' });
      if (!result?.ok) throw new Error(JSON.stringify({ ok: false, error: result?.error }));   // 与 api() 抛的同形：码留着
      clearFeed();
      older.begins(lain = visitStartedAt = String(result.startedAt || ''));
      lastRenderedAt = visitStartedAt;
      entered = true;
      appendSteward(t('stewardShell.chat.newConversationDone'), ''); place.came('');
      if (!unsent.length) composerNote('');
    } catch (error) {
      composerNote(t('stewardShell.chat.newConversationFailed') + ' ' + stewardReason(error, t) + (waits ? ' ' + t('stewardShell.chat.handOffDraftBusy') : ''));
    } finally {
      resetBusy = false;
      if (control) control.disabled = false;
      syncEngineGate();
      input?.focus();
    }
  }

  function bindStewardConversation() {
    byId('stewardNewConversation')?.addEventListener('click', startNewConversation);
    doc()?.addEventListener(LOOK_EVENT, () => {
      if (digestRow?.isConnected && digestVisit) presentReturn(digestRow, digestVisit, openReturnThread, isNextLook());
      if (!engineGated) syncWelcomePreview();
    });
    older.watch(); feedEl()?.addEventListener('scroll', place.scrolled, { passive: true }); keepEndInView(feedEl(), place.resized);
    feedEl()?.addEventListener('click', event => { if (event.target.closest?.('button')) rowPressed(event.target.closest('.steward-msg')); }, true);   // 哪一枚都算：回执里的「撤回」、交付卡上的也是
    const avatar = byId('stewardAvatar');
    if (avatar) {
      const menu = el('div', 'steward-menu');
      menu.setAttribute('role', 'dialog');
      menu.setAttribute('aria-label', t('stewardShell.chat.detailsToggle'));
      menu.hidden = true;
      // 菜单内容的写手。32 号文 §4（M2）：开合交给两壳共用的 js/popover.js 之后，Layer 模式会在开
      // 之前清空容器，所以内容得是「随叫随写」的；建菜单时先写一遍（收着的时候那些项也在 DOM 里，
      // 与改之前一致），之后每一次开由原语再写一遍 —— 顺带让「细节」那一项的 aria-pressed 每次都按
      // 当时的 detailsOn 落笔。
      function fillMenu() {
        const toggle = button('steward-menu-item', t('stewardShell.chat.detailsToggle'), () => {
          setDetails(!detailsOn);
          toggle.setAttribute('aria-pressed', detailsOn ? 'true' : 'false');
        });
        toggle.setAttribute('aria-pressed', detailsOn ? 'true' : 'false');
        menu.appendChild(toggle);
        // 117e：这一项只是「打开设置的管家页签」。注入缺席时（依赖没接上）整段不出现，
        // 菜单退回 117c 的只有「细节」。
        // 121-K7：§8.2 那句「头像本身是管家的口袋」自此由【真的口袋】兑现 —— 左栏栏底那四枚
        // （js/rail-pocket.js）。头像菜单只剩「细节」「设置」两项（§2.4／§9 K7），
        // 表在 STEWARD_MENU_SECTIONS 一处，循环一个字不改。
        if (typeof openStewardPanel === 'function') {
          for (const [labelKey, section] of STEWARD_MENU_SECTIONS) {
            menu.appendChild(button('steward-menu-item', t(labelKey), () => {
              closeMenu();   // 32 号文 §4（M2）：关菜单只有这一个入口（hidden／aria／焦点／Esc 层一起收）
              openStewardPanel(section);
            }));
          }
        }
      }
      fillMenu();
      // 117l-B2 ③（用户第五轮走查 3「为啥点 Avatar，显示面板是在最上面，怎么也得要么在下面
      // 要么在上面吧」）：117k 把菜单锚在【顶栏】下沿（.steward-menu 的 top:100%/left:0），可
      // 117j W2-3 之后头像跟着最新一条管家的话走 —— 头像在屏幕下半截、菜单还钉在最上面。
      // 现在按【头像自己】的 rect 定位（见 placeMenu），position 因此从 absolute 改成 fixed。
      // 挂点必须是 #stewardShell 而不是 #stewardHeader／body：
      //   · #stewardStage（头栏的父节点）有 backdrop-filter ＋ overflow:hidden —— 前者会给 fixed
      //     后代造出新的包含块（定位就不再相对视口了），后者会把开在舞台外的菜单直接切掉；
      //   · body 上没有管家壳的主题上下文（玻璃令牌挂在壳上），挂过去颜色会不对。
      const menuHost = byId('stewardShell');
      if (menuHost) menuHost.appendChild(menu);
      const feedForMenu = byId('stewardFeed');
      // 开的时候量一次头像的 rect：下方放得下（视口底 − 头像底 ≥ 菜单高 + 空隙）就开在头像【下方】、
      // 左缘对齐头像；放不下就开在【上方】、底缘贴住头像顶。量之前菜单必须已经不是 hidden，
      // 否则 offsetHeight 恒 0（display:none 的元素没有盒子）。
      function placeMenu() {
        const rect = avatar.getBoundingClientRect();
        const viewport = globalThis.innerHeight
          || (doc() && doc().documentElement ? doc().documentElement.clientHeight : 0) || 0;
        const height = menu.offsetHeight || 0;
        const below = (viewport - rect.bottom) >= (height + STEWARD_MENU_GAP);
        menu.style.left = `${Math.round(rect.left)}px`;
        if (below) {
          menu.style.top = `${Math.round(rect.bottom + STEWARD_MENU_GAP)}px`;
          menu.style.bottom = 'auto';
        } else {
          menu.style.top = 'auto';
          menu.style.bottom = `${Math.round(viewport - rect.top + STEWARD_MENU_GAP)}px`;
        }
        menu.dataset.place = below ? 'below' : 'above';
        return menu.dataset.place;
      }
      // 117j copy-P2-5：头像菜单加 Esc（进栈）＋ aria-controls ＋ 关掉时焦点还给头像。
      menu.id = 'stewardAvatarMenu';
      avatar.setAttribute('aria-controls', menu.id);
      avatar.setAttribute('aria-haspopup', 'menu');
      // 32 号文 §4（M2）：开合本身（Esc／点外／焦点归还锚点／同一时刻只允许一个浮层）交给两壳共用的
      // js/popover.js。菜单是【就地节点】（.steward-menu 的 fixed 定位与 [hidden] 都住在
      // steward-conversation.css 里、挂点必须是 #stewardShell），所以传 opts.layer：不新建 .popover、
      // 不外挂 body、关闭只 [hidden] = true 不 remove —— 容器、id、类名、role 一个字不改。
      // 本函数仍是「关掉我这张菜单」的唯一入口（菜单项、视口变化都调它），而且只在自己那张真开着
      // （原语记的锚点就是头像）时才动手，不会误关别人的浮层。
      let releaseMenuEscape = null;
      const closeMenu = () => {
        if (popoverAnchor() !== avatar) return false;
        closePopover();
        return true;
      };
      // 任何一条关闭路径（Esc／点外／自己关／被下一个浮层顶掉）都到这里：摘 aria、注销 Esc 层。
      // 焦点归还由原语自己做（锚点就是头像，仍是「关掉时焦点还给触发它的控件」），不在这里再来一次。
      const forgetOpenMenu = () => {
        avatar.setAttribute('aria-expanded', 'false');
        if (releaseMenuEscape) { releaseMenuEscape(); releaseMenuEscape = null; }
      };
      avatar.addEventListener('click', () => {
        if (!menuHost) return;
        popover(avatar, () => { fillMenu(); }, {
          layer: { mount: menuHost, node: menu },
          onOpen: () => {
            placeMenu();   // 117l-B2 ③：先取消 hidden 再量，量的是头像【此刻】在哪
            avatar.setAttribute('aria-expanded', 'true');
            // 117j copy-P2-4/5：管家壳的 Esc 只有 steward-shell.js 那一处监听（走 stewardEscapeStack），
            // 所以菜单照旧要 push 自己那一个关闭器 + owns —— 改走 popover 之后这条接线【不能省】：
            // 少了它就「Esc 关不掉」，或者两路各关一层。
            releaseMenuEscape = stewardEscapeStack.push(closeMenu,
              node => Boolean(node && (menu.contains(node) || avatar.contains(node))));   // 117k：点别处收回
          },
          onClose: forgetOpenMenu,
        });
      });
      // 117l-B2 ③：菜单开着时窗口大小变了、或对话流滚了一下，头像就不在原地了 —— 直接关掉，
      // 不跟着重算（跟着算要么每帧量一次，要么就会飘在离头像很远的地方）。两个监听都先看
      // menu.hidden：关着的时候它们一件事都不做（与 steward-composer 的 B2b 同一条纪律）。
      const closeMenuOnViewportChange = () => { if (!menu.hidden) closeMenu(); };
      if (globalThis.addEventListener) globalThis.addEventListener('resize', closeMenuOnViewportChange);
      if (feedForMenu) feedForMenu.addEventListener('scroll', closeMenuOnViewportChange);
      avatar.setAttribute('aria-expanded', 'false');
    }
    if (isStewardMode()) ensureVisit();
    watchStewardHere({ isOpen: () => entered && !engineGated && !activeVisit && !resetBusy && !streaming && !sendQueue.length && isStewardMode(), onHere: () => (visitStartedAt ? cameBack() : enterVisit()) });   // 第一次没到访成（那一刻服务端答不了）：再来一次
    return true;
  }

  return Object.freeze({
    bindStewardConversation,
    setPickTargetHandler,
    setWorksThread,
    setVisitSettledHandler,   // 150 U8：首屏定形闸（steward-shell.js armStewardBoot）
    setHandOffDraftHandler,
    setGiveBackHandler, setBeforeSend,
    prepareHandOff,
    enterVisit,
    ensureVisit,
    syncEngineGate,   // 走查 #1：config 每次刷新由 steward-shell 先调它，再调 ensureVisit
    resetConversation: () => { place.leave(lastRenderedAt); resetConversation(); },
    sendToSteward,
    streaming: () => streaming,   // 这一页自己正画着一条回话：steward-shell.js 就不再从记录里补
    sendQueueFull,   // 走查 S-13
    handOff,
    appendUser,
    appendSteward,
    renderActs,
    setDetails,
    // 117j W2-4：壳层的状态轮询发现 lastReply 变了且 trigger==='inbox' 时调它（对话流的写口只有
    // 本模块，壳层不碰 feed 的 DOM）。
    appendSince,
    openDelivery, renewAges: () => (feedEl()?.querySelectorAll('.steward-thread-meta') || []).forEach(paintAge),
    conversationGeneration: () => conversationGeneration,
    resetInProgress: () => resetBusy,
    detailsEnabled: () => detailsOn,
    visitStartedAt: () => visitStartedAt,
    pickerThreads: () => pickerThreads,
  });
}
