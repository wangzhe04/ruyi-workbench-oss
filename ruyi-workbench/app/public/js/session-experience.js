'use strict';

// EC-D：会话侧栏、任务/授权状态、历史渲染、空态与 Playbook 领域。
import { rememberDisplayTitle, sessionHeadTitle } from './thread-facts.js';
import { state, MSG_WINDOW_STEP, MSG_WINDOW_TAIL, MSG_WINDOW_THRESHOLD } from './state.js';
import { api, apiErrorInfo } from './net.js';
import { invalidateImageOperations } from './protected-image-state.js';
import { validExecutionSnapshot } from './run-health.js';
import { $, el, fileBasename, showShort, toast, toastKeptCopies, undoRecoveryMessage, restoredFileCount, chatProviders, paintSessionMeta, workspaceKey, announceConfigChanged } from './util.js';
// 每个 Agent CLI 的品牌名、路径键、原生用量接口只问这一张登记表（ENGINEERING-SPEC §11.1）。
import { agentCliMeta, agentCliShown, agentCliState, offeredAgentCli } from './agent-cli-registry.js';
import { enabledServices, modelName, serviceName } from './model-catalog.js';
import { modelStateOf } from './model-choice.js';
import { icon } from './icons.js';
import { buildRuyiMark } from './brand-mark.js';
import { getLocale, setLocale, t, tCount } from './i18n.js';
// 118a: 壳无关欢迎向导。经典壳与预览壳引用同一个模块;provider 序列化复用设置页的同一实现。
// 118d: registerOnboardingWizard 把本壳持有的唯一实例登记给帮助菜单复用(同 registerHelpViewer 口径)。
import { judgesItself, resolveEngineRoute } from './steward-chips.js';
import { createOnboardingWizardDomain, registerOnboardingWizard, shouldShowOnboarding, providerKeyOptional, isLocalEndpointUrl } from './onboarding-wizard.js';
// 118a-fix: 应用内手册阅读器。与向导同一口径:模块壳无关,由本壳注入环境依赖后持有唯一实例。
import { createHelpViewerDomain, registerHelpViewer } from './help-viewer.js';
// 118b: 体检项的人话映射(纯函数)。首跑卡的「体检摘要」与设置页的体检行读同一张表。
import { healthSummaryText } from './health-i18n.js';
import { providerDraftFromPreset } from './provider-settings.js'; import { nameNewService } from './service-names.js';
import { normalizeProviderDraftEndpoint, providerTestErrorText } from './provider-settings.js';
import {
  activeTurnUserIsPersisted,
  captureScrollAnchor,
  messageDomKey,
  restoreScrollAnchor,
  turnIsStored, visibleSessionMessageEntries,
  weightedMessageTailStart,
} from './turn-narrative.js';
import { ARTIFACT_KIND_ICON, isTextishPath, absolute, hasEntry, summaryChanges, summaryPath, summaryPathKey, summarySources, remainingOperation, sessionAfterRollback } from './artifact-changes.js';
import { confirmDanger, revertTurnOptions } from './confirm-panel.js';
import { closePopover } from './popover.js';
import { namedProviderId, turnErrorView, turnSentence } from './turn-error.js';
import { unnamedPrivacyFailure } from './privacy-failure.js';
import { createTranscriptRows, decorateCommissionedFirstMessage } from './thread-transcript.js';
import { validWork, worksList } from './turn-works.js';
import { workbenchThread } from './hyperlink-open.js';
import { createThreadCopies } from './thread-copies.js';
import { folderNoteLine, undoLimits } from './folder-wait.js';
import { openAnswer, presentTranscript, rememberSummary, refreshSummary } from './look-answers.js';
import { createThreadOpening, roundsHeld } from './thread-opening.js';
import { isNextLook } from './look.js'; import { NEW_TASK, newTaskOpen } from './new-task.js';
import { freshPage, redrawFresh } from './look-fresh.js';
import { missionRest, paintProgress, takeProgress } from './progress-list.js';   // the two strips below as one list, in the new look
// 121-K2b（34 号文 §6.2）：线上事件名的那一份登记表（与 13r 的显式登记一一对拍，不各写一遍）。
import { EVENT_STREAM_ROW_EVENTS, EVENT_STREAM_LIVE_EVENT, EVENT_STREAM_INSTANCE_EVENT } from './event-stream.js';
// 150 号文 U2／U11：搜索回包怎么并进状态、要不要接着搜、说明说什么 —— 纯函数住那一个文件（单测直接 import）。
import { searchMessageIndex, sessionSearchNotices } from './session-search-state.js';
import { createSessionSearch } from './session-search.js'; import { onSight, workbenchInSight } from './beside.js'; import { createGoneElsewhere } from './gone-elsewhere.js';

// 走查 S-11：run 的终态有 succeeded／failed／timed_out／cancelled／partial／stopped／interrupted 七种，而文案键修前只有前四种 ——
// 其余三种显示成「[chat.background.partial]」，还一律红色。颜色按「这对用户意味着什么」分：成功＝绿、部分完成＝黄（warn）、
// 用户自己停的（stopped／cancelled）＝中性、失败／超时／中断＝红；表外的状态不编文案，回落一句通用的「已结束」。
let turnSummaryBodySeq = 0;

export const BACKGROUND_TOAST_OUTCOMES = Object.freeze({
  succeeded: 'ok', partial: 'warn', stopped: '', cancelled: '', failed: 'err', timed_out: 'err', interrupted: 'err',
});
// A file that this thread stored may be gone (06g). The line is drawn at once; while an answer is being written it waits for the end, so the words
// come as a short message first.
function showNewFolderNote(note, busy, draw) {
  if (busy) toast(folderNoteLine(note, { el, t })?.textContent || '', 'warn'); else draw();
}
export function backgroundToastOutcome(status) {
  const name = String(status || '');
  if (!Object.prototype.hasOwnProperty.call(BACKGROUND_TOAST_OUTCOMES, name)) return { key: 'chat.background.finished', kind: '' };
  return { key: 'chat.background.' + name, kind: BACKGROUND_TOAST_OUTCOMES[name] };
}
// 这次没答上来的是哪一家：调用方给了就是它，原话里点了名的其次，都没有就是此刻用的引擎那一家。发送前保护拦下的话不读原话（raw 传空）。
function failedProvider(providers, { providerId, raw, currentEngineMeta }) {
  const failed = providerId || (raw ? namedProviderId(raw, providers) : '') || currentEngineMeta().providerId || '';
  return { failed, provider: providers.find(p => p && p.id === failed) };
}
function errorDetail(text) {
  const detail = el('details', 'error-card-detail'); detail.append(el('summary', '', t('error.turn.detail')), el('div', 'error-card-raw', text));
  return detail;
}

// 流已经断了的那个回合（按了停止、网断了；或者跟着看的回合说完了）：屏上还是断开那一刻的那张卡，线程里存好的那份还没画过。
//   silent  服务端说线程还活着，可没有正在说的字；runs  有一个还会说话的回合；ask  去问一声；draw  整份重画；
//   assume(id, live)  先当它（不）活着，等下一发读来纠正
export function createCutTurns({ state, runs, silent, ask, draw, assume }) {
  // { id, turn, from, over }；from = 断开时手上的线程，那句话可能还不在里面；over = 回合完了、整份读过了，回答却不在（服务端中途没了、没存进去）：
  // 那张卡就是仅有的一份，留到线程往下走为止。
  let cutOff = null;
  const pending = id => Boolean(cutOff && !cutOff.over && (id === undefined || cutOff.id === id));
  // 停下了、还没写完：它不会再说什么。那张卡先留着，不逐字再看一遍；写完了（refreshLiveTurn）换上存好的那份。服务重启过、还没问到的也是（undefined）。
  function ending() {
    const execution = state.sessionExecution?.execution;
    return Boolean(cutOff && silent() && (execution === undefined || execution?.phase === 'stopping' && execution.driverRunId === cutOff.turn.execution?.driverRunId));
  }
  // 重画时那张卡留不留：它还在屏上，它那句话（跑了几轮的，最后一轮的）还是线程里最新的一句，回答还没进线程，就留着。
  // 断开以后读到的线程里没有那句话，是撤回了；后面又有了别的回合，那张卡也不该再垫在最底下。
  function shell(session) {
    if (cutOff?.id !== session.id || runs() || !cutOff.turn.live?.narrative?.isConnected) return null;
    if (session === cutOff.from) return cutOff.turn;
    const asked = (session.messages || []).filter(message => message?.role === 'user' && !message.steered);
    let seq = cutOff.turn.initialTurnSeq + 1;
    for (const message of asked) if (message.source === 'mission-driver' && Number(message.turnSeq) === seq + 1) seq += 1;
    return Number(asked.at(-1)?.turnSeq) === seq && !turnIsStored(session.messages, seq) ? cutOff.turn : null;
  }
  // 回合的流断了（chat-stream-runtime.js settleTurn）。先当它正在收尾，马上去问一声（跟着看的那条自己会问）：完了就换上存好的那份，
  // 还在说（断的只是网）就接着看。turn.ended = 自己的回合好好地说完了，手上的线程是新的：它那一行当场变成存好的那一行，前一张还没换的也一起换。
  // 那句话还没进线程就断了的不算（归 unsentWords 管），可它在跑的时候推送都不看，前一张可能错过了：替它再问一声。
  function cut(sessionId, turn) {
    if (state.currentSession?.id !== sessionId) return;
    if (!turn.ended && !turn.following && !turn.landed) { if (pending()) ask(sessionId); return; }
    if (turn.ended) {   // 它的回答不在线程里（没能存下）：屏上那张就是仅有的一份，不动它
      const left = pending();
      cutOff = { id: sessionId, turn, from: null, over: true };
      assume(sessionId, false);
      if (!shell(state.currentSession)) cutOff = null;
      if (left || cutOff || turnIsStored(state.currentSession.messages, turn.initialTurnSeq + 1)) draw();
      return;
    }
    cutOff = { id: sessionId, turn, from: state.currentSession, over: false };
    assume(sessionId, true);
    state.sessionExecution = { sessionId, execution: { ...turn.execution, phase: 'stopping' } };
    if (!turn.following) ask(sessionId);
  }
  return Object.freeze({ pending, ending, shell, cut,
    forget: () => { cutOff = null; },
    askAgain: () => { if (pending()) ask(cutOff.id); },
    read: session => { if (cutOff) cutOff = shell(session) && { ...cutOff, over: true }; } });   // 回合完了，整份读过了
}


// Bound the tail by count and weight, respecting the explicit「加载更早」cursor.
function windowStartFor(msgs) {
  const n = Array.isArray(msgs) ? msgs.length : 0;
  const countTailStart = n <= MSG_WINDOW_THRESHOLD ? 0 : Math.max(0, n - MSG_WINDOW_TAIL);
  const weightedTailStart = weightedMessageTailStart(msgs, { maxMessages: MSG_WINDOW_TAIL });
  const tailStart = Math.max(countTailStart, weightedTailStart);
  return Math.max(0, Math.min(state.msgWindowStart ?? tailStart, tailStart));
}

function grantTierOf(tool) {
  if (tool === 'powershell_run' || tool === 'script_run' || tool === 'Bash') return 'exec';
  if (tool === 'file_read' || tool === 'file_list') return 'read';
  return 'edit';
}
function fmtRemain(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  return m >= 60
    ? t('permission.duration.hours', { hours: Math.floor(m / 60), minutes: m % 60 })
    : t('permission.duration.minutes', { minutes: m });
}

function summaryFileButton(className,label,glyph) {
  const button = el('button',className);
  button.type = 'button'; button.title = label; button.setAttribute('aria-label',label);
  const image = icon(glyph,16);
  image.classList.add('ts-action-icon');
  button.append(image,el('span','ts-action-label',label));
  return button;
}
function appendSummaryFileActions(actions, fullPath, sessionId, revealArtifact) {
  for (const [mode, label] of [['open', t('file.open')], ['select', t('file.reveal')]]) {
    const button = summaryFileButton('ts-file-action',label,mode === 'open' ? 'open' : 'folder');
    button.dataset.mode = mode;
    button.onclick = () => revealArtifact(String(fullPath), mode, sessionId);
    actions.append(button);
  }
}
function setSummaryButtonLabel(button,label) {
  const caption = button.querySelector('.ts-action-label');
  if (caption) { caption.textContent = label; button.title = label; button.setAttribute('aria-label',label); }
  else button.textContent = label;
}
function beginRollback(button) {
  if (!button) return () => {};
  const retry = button.textContent, accessible = button.getAttribute('aria-label');
  button.disabled = true;
  setSummaryButtonLabel(button, t('changes.reverting'));
  return () => {
    button.disabled = false;
    setSummaryButtonLabel(button, retry);
    if (accessible) button.setAttribute('aria-label', accessible);
  };
}
function confirmEditOnly(files) {
  return { titleKey: 'changes.revert.edits', bodyKey: 'changes.revert.editOnly', bodyParams: { files }, okKey: 'changes.revert.edits' };
}
function revertFailureReason(reason) {
  if (reason === 'journal_write_error') return t('changes.revert.reason.notSaved');
  if (String(reason || '').startsWith('workspace_file_changed')) return t('changes.revert.reason.peerChanged');
  if (/^(?:unclear|move_kept)/.test(String(reason || ''))) return t(String(reason).startsWith('unclear') ? 'changes.revert.reason.unclear' : 'changes.revert.reason.moveKept');
  return /too large/i.test(String(reason || '')) ? t('changes.revert.reason.tooLarge') : String(reason || t('common.unknown'));
}

function searchNoticeText({ key, params }) {
  return params?.count > 0 && ['session.searchStopped', 'session.searchHalfway'].includes(key) ? tCount(key, params.count) : t(key, params);
}

function confirmTurnUndo(files, limited, t) {
  const confirm = revertTurnOptions(files.filter(f => !f.editOnly || f.partlyReverted));
  if (limited.length) {
    confirm.titleKey = confirm.okKey = 'changes.revert.edits';
    confirm.bodyKey ||= 'changes.revert.limitedTurn';
    confirm.listItems = [...(confirm.listItems || []), ...limited.map(f => t('changes.revert.editOnly', { files: f.path }))];
  }
  return confirm;
}

// 撤掉的那几行就地改成「已撤销」；这张卡上再没有可撤的文件时，「撤销整轮」也收起。
function markSummaryRowsReverted(card, { reverted = [], failed = [] }, revealArtifact) {
  if (!card) return;
  const key = file => summaryPathKey(file,card.dataset.workspace);
  const paths = new Map(reverted.map(x => [key(x.path), x]));
  const partial = new Set(failed.filter(x => x.partial).map(x => key(x.path)));
  const preview = card.querySelector('.ts-diff-preview');
  if (preview && (partial.has(key(preview.dataset.path)) || paths.has(key(preview.dataset.path)))) preview.remove();
  for (const warning of card.querySelectorAll('.turn-summary-warn')) {
    if (partial.has(key(warning.dataset.editOnly))) warning.textContent = t('changes.revert.editOnlyDone', { files: warning.dataset.editOnly });
  }
  for (const row of card.querySelectorAll('.turn-summary-file')) {
    if (partial.has(key(row.dataset.path))) {
      row.querySelector('.ts-diff')?.remove();
      row.querySelector('button.ts-undo')?.replaceWith(el('span', 'ts-undo done', t('changes.revert.partialDone')));
      continue;
    }
    const result = paths.get(key(row.dataset.path));
    if (!result) continue;
    const actions = row.querySelector('.ts-file-actions');
    if (result.partial) {
      const op = remainingOperation(row.dataset.op, result);
      if (op !== row.dataset.op) {
        row.dataset.op = op;
        row.querySelector('.ts-op').replaceWith(el('span', 'ts-op ' + op, t(op === 'delete' ? 'changes.delete' : 'changes.modify')));
        if (op === 'delete') for (const button of row.querySelectorAll('.ts-file-action')) button.remove();
        else appendSummaryFileActions(actions, row.dataset.path, card.dataset.sessionId, revealArtifact);
      }
      continue;
    }
    row.classList.add('reverted');
    row.querySelector('.ts-diff')?.remove();
    if (row.dataset.op === 'create') {
      for (const button of row.querySelectorAll('.ts-file-action')) button.remove();
    } else if (row.dataset.op === 'delete' && actions && !actions.querySelector('.ts-file-action')) {
      appendSummaryFileActions(actions, row.dataset.path, card.dataset.sessionId, revealArtifact);
    }
    const undo = row.querySelector('button.ts-undo');
    if (undo) undo.replaceWith(el('span', 'ts-undo done', t('changes.revert.lastDone')));
  }
  const all = card.querySelector('button.ts-undo-all');
  if (all && !all.disabled && !card.querySelector('button.ts-undo')) {
    const incomplete = failed.length || card.querySelector('.turn-summary-file:not(.reverted) .ts-undo');
    all.replaceWith(el('span', 'ts-undo-all done', t(incomplete ? 'changes.revert.partialDone' : 'changes.revert.summaryDone')));
  }
  refreshSummary(card);
}

// "Current engine: <service> · <model>" of the empty page; the id of the model where its name does not say it.
function engineInWords(route, engine) {
  const name = modelName(chatProviders(state.config), route, t('provider.defaultModel')), words = el('span');
  const shown = t('emptyState.currentEngine', { engine: name.service || engine, model: name.label });
  showShort(words, shown, route.model && route.model !== name.label ? `${shown} · ${route.model}` : shown);
  words.title = name.full;
  return words;
}

// The list of models, opened to try a message again: the one that is chosen gets it, once. Not when another thread is open by then, or anything was said in this one
// since, be it in the same words. The card stands there a moment before its turn is over.
export function tryElsewhere(openList, words, send) {
  const now = () => { const said = (state.currentSession?.messages || []).filter(one => one?.role === 'user'); return JSON.stringify([state.currentSession?.id, said.length, said.at(-1)?.content]); }, then = now();
  const model = () => { const { engine, providerId, agentCliType, model: name } = state.currentSession?.engineRoute || {}; return JSON.stringify([engine, providerId, agentCliType, name]); };
  openList({ words, then: async () => {
    const chosen = model(); while (state.streaming && now() === then) await new Promise(go => setTimeout(go, 100));
    if (now() === then && model() === chosen) send();
  } });
}

// A single thread was not deleted because it is at work, and the page has said so. Who deletes it once more within a minute means it.
const toldNotDeleted = new Map(), toldLately = id => { const at = toldNotDeleted.get(id); toldNotDeleted.delete(id); return Date.now() - at < 60000; };

// 走查 S-04：当前会话没了，在场信号别停在已删的线程上（left）。草稿与附件跟着走（ruyi:thread-gone）。
function tellGone(id, left) {
  if (state.currentSession?.id === id) { state.currentSession = null; left(); }
  document.dispatchEvent(new CustomEvent('ruyi:thread-gone', { detail: { id } }));
}

export function createSessionExperienceDomain({
  openChangeDiff = null,
  rememberMessagesStamp = () => {}, wordsSeen = () => {}, headSeen = () => {}, follow = { look() {}, leave: () => false, pending: () => false },   // headSeen：手里换了一份线程，线程头与框下面那两句跟着重画（thread-head.js）。 follow：看着别处起的回合（thread-follow.js）。 wordsSeen：读到了线程，还在路上的话由它说了算（words-in-flight.js）
  resetThreadChanges = () => {},
  // 121-K2b（34 号文 §6.2）：组合根那【一条】事件流。工作台视角用它两件事：①「它正在跑」那张卡
  // 改吃 thread.live（3 s 轮询降为断连兜底）；②换会话时报一次新的在场信号（§4.3 —— 服务端只在
  // 连接时读 ?lens=&sessionId=，所以换会话＝重连，这是唯一的写口）。
  eventStream = null,
  privacyFailure = () => null, openPrivacySettings = () => {},
  openSessionEngine = () => {}, openSessionModel = () => {},
  apiErrText = error => String(error && error.message || error || ''),
  // 118a-fix: 手册正文的落 DOM 与高亮。组合根透进来的就是 chat-render-primitives 那一份已消毒管线,
  // 阅读器不另造解析器,也不自己拼 HTML。
  renderMarkdownInto = container => container, highlightIn = () => {},
  openModal = () => {},
  switchSettingsTab = () => {},
  // 「改密钥」：设置开在哪一家上（组合根注入；缺席时只打开服务商那一页）。
  openProviderKey = () => { openModal('settingsModal'); switchSettingsTab('providers'); },
  activeTurns = new Map(),
  openCapPopover = () => {},
  openPermPopover = () => {},
  sendPrompt = async () => {},
  syncStreamingUi = () => {},
  updateSendBtn = () => {},
  messageShell,
  buildModal = () => null,
  renderContextMeter = () => {},
  isProviderMode = () => false,
  activeProviderObj = () => null,
  currentEngineMeta = () => ({}),
  engineVisual = () => ({}),
  engineLabel = () => '',
  currentModelId = () => '',
  openRenamePopover = () => {},
  steerPendingList = [],
  steeredSeen = [],
  resetStickyScroll = () => {},
  releaseSticky = () => {},
  scrollMessagesToBottom = () => {},
  mountActiveTurn = () => false,
  renderWorkspacePicker = () => {},
  updateSkillBadge = () => {},
  updateEngineDependentUI = () => {},
  renderStaticMessage = () => null, renderRunningTurn = () => false,   // renderRunningTurn：别处起的回合，一张一张的快照（chat-static-renderer.js）
  keepPlace = () => {}, followsEnd = () => true,   // 往上翻着读的人：上面的内容变高变矮，他那一行留在原处（chat-scroll.js）
  latestUsage = () => null,
  pickWorkspaceNative = async () => '',
  setWorkspace = async () => {},
  playbookDisplayName = playbook => String(playbook && playbook.title || ''),
  playbookDisplayDescription = playbook => String(playbook && playbook.desc || ''),
  playbookDisplayUnavailableReason = () => '',
  playbookStatusText = () => '', // 127-⑧:状态一句话(skills-memory 那一份);缺席时不出状态行
  playbookInputLabel = (_playbook, input) => String(input && input.label || ''),
  // 121-K7（§8.4）：向导完成页要落在管家视角。组合根注入 js/shell-mode.js 那一个 applyShellMode
  // （唯一写者不变，本域只转手）；缺席时回落成「不切」，向导照常走完。
  applyShellMode = () => 'classic',
  // 128f-⑫（审计 D／E）：右栏打开着的页签（变更、文件、审计…）重读一遍。组合根注入 navigation-controls 那一份。
  refreshToolPane = () => {},
  // 打开线程后把服务端仍待确认的记忆候选卡画回来(js/skills-memory.js;只读回放)。缺席 = 不画,与修前一样。
  restoreMemoryProposalCard = async () => {},
} = {}) {
// 118a: 本壳持有的向导实例。经典壳有原生文件夹选择器与设置页入口,直接注入;向导模块本身壳无关。
// 118a-fix: 手册阅读器实例。向导完成页的「打开手册」落在这里:取 /api/help/doc 的 markdown,
// 用上面这条既有管线渲染在应用内,不再给用户一行路径让他自己去开文件。
// 118b: 建好后立刻登记为全应用共用实例,设置域的体检行「怎么办」经 openSharedHelpDoc() 复用同一个,
// 不再多造一个阅读器,也不用往组合根加接线。
const helpViewer = registerHelpViewer(createHelpViewerDomain({ api, el, t, toast, apiErrText, getLocale, renderMarkdownInto, highlightIn }));
function openHelpViewer(options) { return helpViewer.openHelpViewer(options); }
const onboardingWizard = registerOnboardingWizard(createOnboardingWizardDomain({
  state,
  api,
  el,
  t,
  toast,
  apiErrText,
  getLocale, setLocale, tCount, autoSelf: () => judgesItself('auto', resolveEngineRoute(null, state.config)),
  commandLine: () => { if (!agentCliShown(state.config)) return null; const { label, pathKey, detectedKey } = agentCliMeta(offeredAgentCli(state.config?.agentCliType)); return { label, path: state.config?.[pathKey] || state.status?.[detectedKey] || '' }; },
  providerDraftFromPreset, nameService: nameNewService, serviceName: provider => serviceName(enabledServices(chatProviders(state.config)), provider),
  normalizeProviderDraftEndpoint,
  providerTestErrorText,
  pickWorkspace: opts => pickWorkspaceNative(opts),
  // 走查 P1：向导可以多带一个 replaceHomeDefault（换成专用文件夹时拿掉首跑自动带进来、没人碰过的「整个用户目录」那一行）。
  setWorkspacePath: (dir, opts) => setWorkspace(dir, { ...(opts || {}), alsoDefault: true }),
  openSettings: tab => { openModal('settingsModal'); switchSettingsTab(tab || 'basic', true); },
  openPlaybook: playbook => openPlaybookModal(playbook),
  openHelpViewer: (...args) => openHelpViewer(...args), // 118a-fix: 完成页「打开手册」走应用内阅读器
  // 走查 P0：除了工作台这两面，还要告诉所有依赖 config 的读面「配置换新了」—— 管家「先接一个模型」那道闸就听这一个事件
  // （修前只刷这两面；走完向导时视角本来就是管家，那道闸没人叫醒，输入框一直灰到手动刷新）。
  onConfigChanged: () => { updateEngineDependentUI(); renderWorkspacePicker(); announceConfigChanged('onboarding'); },
  // 121-K7（34 号文 §8.4「完成页落在管家视角」）：走完向导切回管家。转注入组合根那一个
  // applyShellMode（js/shell-mode.js 仍是 data-shell-mode 的唯一写者，这里只是把它递下去）。
  onFinished: () => applyShellMode('steward'),
}));
// 「开始引导」/「重新打开引导」共用的入口。设置页按钮由组合根注入本函数。
function openOnboardingWizard(options) { return onboardingWizard.openOnboardingWizard(options || {}); }   // options.startStep：管家「先接一个模型」卡直达引擎那一步
// 113b: 内容搜索。请求流程与状态住 session-search.js；旧的子串过滤一直是回退路径：端点关闭、请求失败、还没返回时，侧栏看上去就是
// 平时的样子，不会变成空白或报错。
const sessionSearchQuery = () => String($('sessionSearch')?.value || '').trim();
const sessionSearch = createSessionSearch({ api: (...args) => api(...args), queryText: sessionSearchQuery, changed: () => renderSessions({ refresh: false }) });
const scheduleSessionSearch = () => sessionSearch.schedule();

// 121-K4（34 号文 §2.3 末条）：2.0 的会话列表 `#sessionList` 由左栏的【任务索引】取代 ——
// 同一份 DOM 两视角共用，行由 js/steward-board.js 的 renderRail 画（按任务归组、按聚合五态分五组）。
// 本函数因此只剩【一个转接口】：名字与所有调用点一个字没动（开／建／改名／删／搜索之后仍是它被调），
// 但它自己不再画一行 —— 画行的地方全仓只剩那一处，不存在「2.0 一份、管家一份」两套列表。
// 注入的 renderRail 缺席时（组合根没把管家域接进来）就什么都不做：那时左栏本来也没人填。
let railRenderer = null;
function setRailRenderer(render) {
  railRenderer = typeof render === 'function' ? render : null;
  return Boolean(railRenderer);
}
// 137x（用户 2026-09-24）：本页自己起的回合也要有「运行中」的左下角小动效(css/states/chat-live.css
// 挂在 .live-turn 这枚已有类上——与管家开的临时卡共用同一枚类/同一份 CSS，见 buildLiveTurnCard)。
// 那只气泡的壳(createLiveAssistantShell)与收尾(finalizeLive)都在 chat-stream-runtime.js 里
// （本刀纪律：尽量不改那个文件——另一位执行者正并行改它），改从这里的既成事实拿信号：
// renderSessions() 在那个文件里恰好卡在回合起(sendPrompt)/回合中途(会话元信息更新)/回合讫(finally,
// activeTurns.delete 之后)三处都会调一次，够当「回合状态变了」的节拍用，不必另起观察者或计时器。
// openSession() 里 mountActiveTurn 之后再补调一次——那条路径(切回一条仍在跑的会话)不经过
// sendPrompt，回合起点不会自己触发 renderSessions()。
function syncOwnTurnLiveIndicator() {
  const box = $('messages');
  if (!box) return;
  const id = state.currentSession?.id || '';
  const turn = id ? activeTurns.get(id) : null;
  const liveRow = turn && turn.main && typeof turn.main.closest === 'function' ? turn.main.closest('.message') : null;
  for (const row of box.querySelectorAll('.message[data-own-live="1"]')) {
    if (row !== liveRow) { row.classList.remove('live-turn'); delete row.dataset.ownLive; }
  }
  if (liveRow && liveRow.isConnected && !liveRow.classList.contains('live-turn')) {
    liveRow.classList.add('live-turn'); liveRow.dataset.ownLive = '1';
  }
}
// opts.refresh === false：只按手上的行重画、不向服务端复核（搜索框每次按键走这条）。
function renderSessions(opts) {
  const coverageNode = $('sessionSearchCoverage');
  if (coverageNode) {
    // U11:一条按状态互斥的说明(准备中／超时已暂停可继续／部分覆盖可继续／完成),判据在 session-search-state.js。
    // 修前这里几条判据各自 push,于是「先显示关键词结果」与「本次搜索超时」同屏、英文叠成五行压住列表。
    const searchCurrent = sessionSearch.current().query === sessionSearchQuery();
    const lines = searchCurrent ? sessionSearchNotices(sessionSearch.current(), { plain: !isNextLook() }).map(searchNoticeText) : [];
    coverageNode.textContent = lines.join(' ');
    coverageNode.hidden = !lines.length;
  }
  const continueButton = $('sessionSearchContinue');
  if (continueButton) {
    const search = sessionSearch.current();
    continueButton.hidden = search.query !== sessionSearchQuery() || search.loading || !search.canResume;
    continueButton.onclick = () => sessionSearch.resume();
  }
  if (!railRenderer) return false;
  try { railRenderer(opts); } catch { /* 左栏画不出来不该把调用方（开会话／改名／删除）打回去 */ }
  syncOwnTurnLiveIndicator();
  return true;
}
// 113b 的内容搜索结果快照：左栏的过滤要用它（命中的是【正文】，不是标题，所以子串过滤替代不了）。
// 请求、去抖、序号丢弃仍然只在本文件一处 —— 左栏只读这个快照，不发第二发请求。
function sessionSearchSnapshot() {
  return sessionSearch.current();
}

// 121-K4：左栏行上那三枚会话级动作（置顶／重命名／删除）的接线。
// 画按钮的是 js/steward-board.js（左栏那一份渲染），动手的仍然是本文件这三份既有实现 ——
// 一条事件委托把两边接起来，于是「会话怎么改」全仓仍然只有一处，左栏不认识 /api/sessions。
// 委托挂在 #railList 上（不是 document）：左栏重画多少次都不用重新绑，也不会碰到别处的点击。
function bindRailSessionActions() {
  const host = $('railList');
  if (!host) return false;
  host.addEventListener('click', event => {
    const button = event.target && event.target.closest ? event.target.closest('[data-session-action]') : null;
    if (!button) return;
    event.stopPropagation();
    const id = String(button.dataset.sessionId || '');
    if (!id) return;
    const session = state.sessions.find(item => item && String(item.id) === id) || { id };
    const action = String(button.dataset.sessionAction || '');
    // 置顶失败要报出来（修前是一条没人接的 rejection：点了没反应，也不知道为什么）。
    if (action === 'pin') { patchSession(id, { pinned: !(session && session.pinned) }).catch(e => toast(apiErrText(e), 'err')); return; }
    if (action === 'rename') {
      // 从「⋯」菜单里点的：菜单一收，这枚按钮就不在屏上了，拿它定位会把框开在窗口左上角。先收菜单，再以那一行的名字为锚（「⋯」只在悬停或有光标时才在屏上；收菜单时左栏可能重画过，按 id 重找）。
      const inMenu = button.closest('.steward-board-thread.is-actions-open');
      if (inMenu) closePopover();
      const row = inMenu && [...host.querySelectorAll('.steward-board-thread')].find(node => node.dataset.sessionId === id);
      openRenamePopover((row && row.querySelector('.steward-board-thread-title')) || button, session);
      return;
    }
    if (action === 'workspace-group') {
      import('./thread-workspace-group.js').then(({ openThreadWorkspaceGroup }) =>
        openThreadWorkspaceGroup({session, api, t, el, buildModal, toast, apiErrText})).catch(e => toast(apiErrText(e), 'err'));
      return;
    }
    if (action === 'delete' && confirm(t('session.delete.ask', { title: sessionHeadTitle(state.displayTitles, session, '') || t('session.untitled') }))) removeSession(id, button.dataset.resting === undefined ? {} : { resting: true, turnSeq: Number(button.dataset.resting || NaN) });
  });
  return true;
}

// 在场信号(§4.3)读 state.currentSession：凡是改了「当前会话」的动作（打开／新建／删当前）都要调它，服务端的在场门才不会拿旧线程判。
// sync 自己幂等（key 没变就什么都不做）、重连去抖，所以多调无害。
function syncEventStreamPresence() {
  if (eventStream && typeof eventStream.sync === 'function') eventStream.sync();
}

// 后发先至:两次刷新并发时,晚回来的旧列表不许盖掉已经画上的新列表(只认最后一次发出的那一发)。
let refreshSessionsSeq = 0;
async function refreshSessions() {
  const seq = ++refreshSessionsSeq;
  const res = await api('/api/sessions');
  if (seq !== refreshSessionsSeq) return;
  state.sessions = res.sessions || [];
  renderSessions(); redrawFresh();
}
// 128f（c3a3585 全量里 workbench-thread-head 的偶发，负载复现取证）：打开会话【后发先至】。开机那一发 openSession(B)
// 在负载下还没回来，用户已经点了 C；C 先回来、页面画成 C，B 晚到又把 state.currentSession 与标题写回 B ——
// 线程头、chip 从此绑在 B 上，用户以为在改 C 的模型，PATCH 落在 B。修：每一次「换到哪条会话」取一个序号，
// 回来时已经不是最新那一次就整个丢掉（最新的那一次说了算）。newSession 也取号：它一出手，在飞的打开都作废。
// 「最新的说了算」对开机那一发不成立：bootData 的「打开上次那条」要等 /api/status 与 /api/sessions 都回来才发，
// 而左栏行早就点得了 —— 用户先点了 C、它后发，按序号它反倒赢（负载复现 6×2 里 A11 两次红就是这个）。
// 它是缺省，不是选择：opts.restore 为真时，只要此前已经有过一次真的选择（非 restore 的打开／新建）就整个让路；
// 没有的话照常取号，之后用户再点一条仍然盖过它。
let sessionOpenSeq = 0;
let sessionChoices = 0;
let sessionOpenPending = null;
let sessionOpenRefreshPending = false, listOwed = false;   // listOwed：换线程时没取行，等着 presence.ack 来取
const threadCopies = createThreadCopies({ api }), threadOpening = createThreadOpening({ state, repaint: () => { paintSessionTitle(); renderSessions({ refresh: false }); } });
// 右栏那几页（文件／产物／改动）讲的是当前线程：换线程时说一声，由右栏自己重读正开着的那一页（navigation-controls.js）。
function announceThreadShown(created = false) { setTimeout(() => document.dispatchEvent(new CustomEvent('ruyi:thread-shown', { detail: { created } })), 0); }
async function openSession(id, opts = {}) {
  const restore = Boolean(opts && opts.restore === true);
  if (!restore) sessionChoices += 1; else if (sessionChoices > 0) return;
  if (threadBeingCreated() && !threadInMaking.selected) document.dispatchEvent(new CustomEvent('ruyi:thread-not-created'));   // 不等那条新的了：从这一下起写的、加的归刚点的这条
  const seq = ++sessionOpenSeq;
  invalidateImageOperations();
  sessionOpenPending = seq; if (!restore) threadOpening.begin(id, seq);
  try {
    const executionRead = ++sessionExecutionReadSeq;
    const res = await threadCopies.read(id);
    if (seq !== sessionOpenSeq || executionRead !== sessionExecutionReadSeq || res?.session?.id !== id) return;   // 已经有更新的一次「换会话」了，这一发晚到的回包不许再写回去
    const prevId = state.currentSession?.id;
    const switchedSession = prevId !== id; if (switchedSession) threadCopies.keep(state.currentSession);
    state.currentSession = res.session; state.newTask = false;
    rememberDisplayTitle(state.displayTitles, id, res.displayTitle);
    rememberMessagesStamp(res.session.messages, res.messagesStamp);
    currentChangedWhileAway = false;   // 128f-⑫：刚整份读过，「离开期间动过」那一笔作废
    if (switchedSession) cutTurns.forget();   // 那张卡不在屏上了：还没完的，照看别处回合的那条路走
    state.resumable = res.resumable || null; // v0.8-S0 A6: dangling-turn info for the resume banner
    captureLiveTurn(id, res, executionRead); // 117m-A5: 在途回合的活文本跟着同一发 GET 回来，零新请求
    const hitIndex = opts?.searchHit ? searchMessageIndex(res.session, opts.searchHit) : -1;
    state.msgWindowStart = null;
    state.searchMessageWindow = hitIndex >= 0 && hitIndex < windowStartFor(res.session.messages)
      ? { sessionId: id, start: Math.max(0, hitIndex - 1), end: hitIndex + 2 } : null;
    try { localStorage.setItem('wcw.lastSession', id); } catch { /* ignore */ }
    // v1.9.1: 会话切换清空 steer 状态(模块级单例不按会话隔离,否则 A 的插话卡片/steeredSeen 残留到 B;
    //   切到流式会话 setStreaming(true) 不清空 -> B 看到 A 的插话 + ×按钮报错 + steeredSeen 孤儿吞事件)。对抗验证发现。
    if (switchedSession) {
      steerPendingList.length = 0; steeredSeen.length = 0; resetStickyScroll(); // EC-D 57: 切会话 -> 恢复跟随最新
      const h = $('composerHint'); if (h) { h.innerHTML = ''; h.style.display = 'none'; }
    }
    updateEngineDependentUI();
    // 换了线程，在场信号就要重连，服务端的回执（presence.ack）一到左栏自己会再取一次行。连着的时候这里只按手上的行画，不然每次切换都取两遍；没连回来就没有回执，断开那一下补取（bindLiveEventStream）。
    listOwed = Boolean(switchedSession && eventStream?.isConnected?.()); renderSessions({ refresh: !listOwed });
    renderCurrentSession({ resetWindow: true });
    renderResumeBanner();
    syncStreamingUi();
    mountActiveTurn(id);
    const hitKey = hitIndex >= 0 && messageDomKey(res.session.messages[hitIndex], hitIndex, id);
    const box = hitKey && $('messages');
    const row = box && Array.from(box.children).find(child => child.dataset.messageKey === hitKey);
    if (row) {
      releaseSticky();
      const bounds = row.getBoundingClientRect();
      // Scroll the transcript only. Long messages start at the top of its viewport.
      box.scrollTop += bounds.top - box.getBoundingClientRect().top - Math.max(0, (box.clientHeight - bounds.height) / 2);
    } else if (switchedSession && res.session.messages?.length && !openAnswer($('messages'), releaseSticky)) scrollMessagesToBottom();
    syncOwnTurnLiveIndicator(); // 137x：切回一条仍在跑的会话——这条路径不经过 sendPrompt，补一次同步
    syncLivePolling(); // 117m-A5: 唯一的开表入口 —— 该不该开由 liveTurnPollable() 一处判
    if (switchedSession) announceThreadShown();
    if (switchedSession) syncEventStreamPresence(); // 121-K2b: 在场信号改了(§4.3) —— 服务端只在连接时读它,所以换会话就是重连(去抖 300ms)
    // The global status denominator describes the new-session default. Resolve this session's pinned route
    // after every switch so the context meter and model list do not lag behind until the next completed turn.
    api(`/api/status?sessionId=${encodeURIComponent(id)}&view=conversation`).then(fresh => {
      if (seq !== sessionOpenSeq || state.currentSession?.id !== id || !fresh) return;
      if (state.status) {
        state.status.contextWindowResolved = fresh.contextWindowResolved || null;
        if (Array.isArray(fresh.models)) state.status.models = fresh.models;
      }
      updateEngineDependentUI();
      renderContextMeter(latestUsage(state.currentSession));
    }).catch(() => {});
  } finally {
    threadOpening.end(seq);
    if (sessionOpenPending === seq) {
      sessionOpenPending = null;
      if (sessionOpenRefreshPending) { sessionOpenRefreshPending = false; void refreshLiveTurn(); }
    }
  }
}
// v0.8-S0 A6: show a lightweight banner above the composer when the opened session has a dangling
// (interrupted) turn. "继续" resends a prompt asking the model to finish; the banner then hides.
/* ---------------- v0.8-S3: task-list step-bar ---------------- */
// The step-bar shows the current task list. Summary (collapsed) reads "✓ 已完成 j/N · <in-progress text>";
// clicking the head expands the full list (pending ○ / in_progress ◐ / done ●). `todos` is an array of
// {id,text,status}; pass [] (or nothing) to hide the bar entirely.
const STEP_MARK = { done: '●', in_progress: '◐', pending: '○' };
function renderStepBar(todos) {
  const bar = $('stepBar'); paintProgress();
  if (!bar) return;
  const items = Array.isArray(todos) ? todos : [];
  if (!items.length) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  const done = items.filter(t => t && t.status === 'done').length;
  const current = items.find(t => t && t.status === 'in_progress') || items.find(t => t && t.status !== 'done') || items[items.length - 1];
  // No turn runs and the list is not all done: the model stopped updating it. Say so instead of showing
  // "已完成 0/4" with a "current" step as if work went on.
  const id = state.currentSession && state.currentSession.id;
  const idle = !state.streaming && !(id && activeTurns.has(id)) && !liveTurnRuns();
  const stale = idle && done < items.length;
  bar.classList.toggle('stale', stale);
  const sum = $('stepBarSummary');
  if (sum) {
    sum.innerHTML = '';
    sum.append(el('span', 'sb-count', t(stale ? 'stepBar.stale' : 'stepBar.progress', { done, total: items.length })));
    if (!stale && current && current.text) { sum.append(document.createTextNode(' · ')); sum.append(el('span', 'sb-cur', current.text)); }
  }
  const list = $('stepBarList');
  if (list) {
    list.innerHTML = '';
    for (const t of items) {
      if (!t) continue;
      const status = (t.status === 'done' || t.status === 'in_progress') ? t.status : 'pending';
      const li = el('li', stale && status === 'in_progress' ? 'pending' : status);
      li.append(el('span', 'sb-mark', STEP_MARK[stale && status === 'in_progress' ? 'pending' : status] || '○'), el('span', 'sb-text', t.text || ''));
      list.appendChild(li);
    }
  }
}
function toggleStepBar(force) {
  const head = $('stepBarToggle'), list = $('stepBarList');
  if (!head || !list) return;
  const open = force != null ? force : list.classList.contains('hidden');
  list.classList.toggle('hidden', !open);
  head.setAttribute('aria-expanded', open ? 'true' : 'false');
}

// 第26波b: 任务账本进度条。mission=null 或无里程碑 → 隐藏(非账本会话零显示)。
const MISSION_MARK = { done: '●', blocked: '▲', pending: '○' };
function renderMissionBar(mission) {
  const bar = $('missionBar'); paintProgress();
  if (!bar) return;
  const ms = mission && Array.isArray(mission.milestones) ? mission.milestones : [];
  if (!mission || !mission.goal || !ms.length) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  const done = ms.filter(m => m && m.status === 'done').length;
  const sum = $('missionBarSummary');
  if (sum) { sum.innerHTML = ''; sum.append(el('span', 'mb-goal', mission.goal), el('span', 'mb-count', ` · ${done}/${ms.length}`)); }
  const modeEl = $('missionBarMode');
  if (modeEl) {
    const label = mission.autoMode === 'until-done' ? t('mission.autoProgress') : mission.autoMode === 'supervised' ? missionRest(mission) : '';
    modeEl.textContent = label ? '· ' + label + (mission.autoMode === 'until-done' && mission.budget ? ` (${(mission.spent && mission.spent.autoTurns) || 0}/${mission.budget.maxAutoTurns})` : '') : '';
    modeEl.className = 'mission-bar-mode' + (mission.autoMode === 'until-done' ? ' mb-active' : mission.autoMode === 'supervised' ? ' mb-warn' : '');
  }
  const stopBtn = $('missionStopBtn');
  if (stopBtn) stopBtn.classList.toggle('hidden', mission.autoMode !== 'until-done');
  const list = $('missionBarList');
  if (list) {
    list.innerHTML = '';
    for (const m of ms) {
      if (!m) continue;
      const status = (m.status === 'done' || m.status === 'blocked') ? m.status : 'pending';
      const li = el('li', status);
      li.append(el('span', 'mb-mark', MISSION_MARK[status] || '○'), el('span', 'mb-text', m.desc || m.id));
      if (m.evidence) li.title = m.evidence;
      list.appendChild(li);
    }
  }
}
async function stopMission() {
  const s = state.currentSession; if (!s || !s.mission) return;
  try { const r = await api('/api/mission', { method: 'POST', body: JSON.stringify({ sessionId: s.id, action: 'stop' }) }); if (r && r.ok) { const now = state.currentSession?.id === s.id ? state.currentSession : s; now.mission = r.mission; renderMissionBar(r.mission); toast(t('mission.stop.success'), 'ok'); } }
  catch (e) { toast(t('mission.stop.failed', { reason: apiErrText(e) }), 'err'); }
}

/* ---------------- 第27波:自主性授权书 ---------------- */
// 档位色(复用权限徽章语义):read=安全 / edit=可撤 / exec=高危。exec 视觉上必须更重。
function grantTierLabel(tier) {
  return { read: t('permission.read'), edit: t('permission.edit'), exec: t('permission.execute') }[tier] || tier;
}
// 渲染活动授权列表(read-only 展示 + 撤销)。grants 为 listGrantsView 形状。
function renderAutonomyBar(grants) {
  const bar = $('autonomyBar'); if (!bar) return;
  const list = Array.isArray(grants) ? grants : [];
  const ul = $('autonomyBarList');
  const count = $('autonomyBarCount');
  const revokeAll = $('autonomyRevokeAll');
  const formOpen = $('autonomyIssueForm') && !$('autonomyIssueForm').classList.contains('hidden');
  // 有活动授权、或签发表单展开时,抽屉显示。
  if (!list.length && !formOpen) { bar.classList.add('hidden'); }
  else bar.classList.remove('hidden');
  if (count) count.textContent = list.length ? '· ' + t('permission.activeCount', { count: list.length }) : '';
  if (revokeAll) revokeAll.classList.toggle('hidden', list.length < 2);
  if (!ul) return;
  ul.innerHTML = '';
  for (const g of list) {
    const tier = g.tier || grantTierOf(g.tool);
    const li = el('li', 'autonomy-grant tier-' + tier);
    const badge = el('span', 'ag-badge ag-' + tier, grantTierLabel(tier));
    const name = el('span', 'ag-tool', g.tool);
    const scope = el('span', 'ag-scope', g.scope === 'run' ? t('permission.scope.run') : t('permission.scope.session'));
    const detail = el('span', 'ag-detail', tier === 'exec' ? (g.cmdAllow || []).join(' / ') : (g.pathGlob || []).join(' , '));
    if (tier === 'exec' && g.netAllowed) detail.append(el('span', 'ag-net', ' ⚠' + t('permission.network')));
    const uses = el('span', 'ag-uses', t('permission.uses', { used: g.usedCount || 0, max: g.maxUses }));
    const ttl = el('span', 'ag-ttl', t('permission.remaining', { duration: fmtRemain(g.remainingMs) }));
    const x = el('button', 'ag-revoke', '✕'); x.title = t('permission.revoke'); x.onclick = () => revokeOneGrant(g.grantId);
    li.append(badge, name, scope, detail, uses, ttl, x);
    ul.appendChild(li);
  }
}
async function loadAutonomyGrants() {
  const s = state.currentSession; if (!s) { renderAutonomyBar([]); return; }
  // await 期间切到了别的会话:不把 A 的授权画进 B 的授权条(撤销按钮会拿 B 的会话 id 去撤 A 的 grantId,必然失败)。
  try { const r = await api('/api/autonomy/grants?sessionId=' + encodeURIComponent(s.id)); if (state.currentSession?.id !== s.id) return; renderAutonomyBar(r && r.ok ? r.grants : []); }
  catch { if (state.currentSession?.id === s.id) renderAutonomyBar([]); }
}
async function revokeOneGrant(grantId) {
  const s = state.currentSession; if (!s) return;
  try { const r = await api('/api/autonomy/revoke', { method: 'POST', body: JSON.stringify({ sessionId: s.id, grantId }) }); if (r && r.ok) { renderAutonomyBar(r.grants); toast(t('permission.grantRevoked'), 'ok'); } }
  catch (e) { toast(t('permission.revoke.failed', { reason: apiErrText(e) }), 'err'); }
}
async function revokeAllAutonomyGrants() {
  const s = state.currentSession; if (!s) return;
  if (!confirm(t('permission.revokeAll.confirm'))) return;
  try { const r = await api('/api/autonomy/revoke', { method: 'POST', body: JSON.stringify({ sessionId: s.id, all: true }) }); if (r && r.ok) { renderAutonomyBar(r.grants); toast(t('permission.revokeAll.success', { count: r.revoked }), 'ok'); } }
  catch (e) { toast(t('permission.revoke.failed', { reason: apiErrText(e) }), 'err'); }
}
// 签发表单:工具切换 → 联动显示 glob(文件族)或 cmdAllow(exec)。
function autonomyFormSync() {
  const tool = $('agTool') && $('agTool').value;
  const tier = grantTierOf(tool);
  document.querySelectorAll('.ag-file-only').forEach(e => e.classList.toggle('hidden', tier === 'exec'));
  document.querySelectorAll('.ag-exec-only').forEach(e => e.classList.toggle('hidden', tier !== 'exec'));
  const form = $('autonomyIssueForm');
  if (form) form.classList.toggle('is-exec', tier === 'exec');
}
function autonomyIssuePayload() {
  const s = state.currentSession; if (!s) return null;
  const tool = $('agTool').value;
  const tier = grantTierOf(tool);
  const splitList = v => String(v || '').split(',').map(x => x.trim()).filter(Boolean);
  return {
    sessionId: s.id, tool, scope: $('agScope').value,
    pathGlob: tier === 'exec' ? [] : splitList($('agGlob').value),
    cmdAllow: tier === 'exec' ? splitList($('agCmd').value) : [],
    netAllowed: tier === 'exec' && $('agNet') && $('agNet').checked,
    maxUses: Math.max(1, Number($('agMaxUses').value) || 10),
    ttlMs: Number($('agTtl').value) || 3600000,
  };
}
async function previewGrant() {
  const p = autonomyIssuePayload(); if (!p) return;
  const box = $('agDryRun'); if (box) box.textContent = t('permission.preview.loading');
  try {
    const r = await api('/api/autonomy/grant', { method: 'POST', body: JSON.stringify({ ...p, preview: true }) });
    if (r && r.ok) {
      const bits = [];
      if (grantTierOf(p.tool) !== 'exec') bits.push(t('permission.preview.files', { count: r.dryRun ? r.dryRun.count : 0, truncated: r.dryRun && r.dryRun.truncated ? t('permission.preview.truncated') : '' }));
      else bits.push(t('permission.preview.commands', { commands: (r.grant.cmdAllow || []).join(' / ') }));
      if (r.dropped && r.dropped.length) bits.push(t('permission.preview.dropped', { count: r.dropped.length, reasons: r.dropped.map(d => d.reason).join(';') }));
      if (box) box.textContent = bits.join(';');
    } else if (box) box.textContent = t('permission.preview.failed', { reason: apiErrText(r && r.error) || t('common.unknown') });
  } catch (e) { if (box) box.textContent = t('permission.preview.failed', { reason: apiErrText(e) }); }
}
async function submitGrant(ev) {
  if (ev) ev.preventDefault();
  const p = autonomyIssuePayload(); if (!p) return;
  const tier = grantTierOf(p.tool);
  if (tier === 'exec') {
    if (!p.cmdAllow.length) { toast(t('permission.execution.required'), 'err'); return; }
    if (!confirm(t('permission.executionWarning', { tool: p.tool, commands: p.cmdAllow.join(' / '), network: p.netAllowed ? t('common.yes') : t('common.no'), uses: p.maxUses }))) return;
  }
  try {
    const r = await api('/api/autonomy/grant', { method: 'POST', body: JSON.stringify(p) });
    if (r && r.ok) {
      toast(r.dropped && r.dropped.length ? t('permission.grantIssuedWithDrops', { count: r.dropped.length }) : t('permission.grantIssued'), 'ok');
      $('autonomyIssueForm').classList.add('hidden');
      await loadAutonomyGrants();
    } else { toast(t('permission.grant.failed', { reason: apiErrText(r && r.error) || t('common.unknown') }), 'err'); }
  } catch (e) { toast(t('permission.grant.failed', { reason: apiErrText(e) }), 'err'); }
}

/* ---------------- v0.8-S3: 「本轮变更」turn-summary card ---------------- */
// Both stored messages and live turn_summary events use this card.
// 撤销一个文件时按它这一轮的 op 选确认说法：新建 → 撤销＝删除；删除 → 撤销＝找回；其余 → 恢复到改动前。
function revertConfirmName(op, unclear) { return unclear ? 'revertFileUnclear' : op === 'create' ? 'revertFileCreate' : op === 'delete' ? 'revertFileDelete' : 'revertFileModify'; }
// Remember only explicit choices for this domain's session/turn cards, not a global preference.
const turnSummaryExpanded = new Map();
function turnSummaryCard(summary, sessionId = state.currentSession?.id, toolCalls = []) {
  const s = summary || {};
  // The journal owns operation/revert authority; artifacts only supply missing output paths.
  // Keep one row per path without mutating the persisted summary or inventing undo authority.
  const { workspace, sourcePath } = summarySources(s, toolCalls);
  const displayWorkspace = workspace || (sessionId === state.currentSession?.id ? state.currentSession?.cwd : '');
  const workspacePrefix = absolute(displayWorkspace) ? summaryPathKey(displayWorkspace).replace(/\/+$/,'') + '/' : '';
  const artifacts = Array.isArray(s.artifacts) ? s.artifacts : [];
  const pathKey = value => summaryPathKey(sourcePath(value));
  const fileRows = summaryChanges(s.filesChanged, sourcePath);
  for (const [key, file] of fileRows) {
    const creation = file.editOnly && file.op === 'create' && file.lastOp !== 'modify' && !file.partlyReverted;
    fileRows.set(key, { ...file, path: sourcePath(file.path), ...(creation && { editOnly: false, revertible: true }) });
  }
  for (const artifact of artifacts) {
    if (!artifact || !artifact.path || artifact.reverted) continue;
    const fullPath = sourcePath(String(artifact.path));
    const key = pathKey(fullPath);
    const existing = fileRows.get(key);
    if (!existing) fileRows.set(key, { path: fullPath, kind: artifact.kind, artifactOnly: true });
    else if (!hasEntry(existing) && !absolute(existing.path) && absolute(fullPath)) existing.path = fullPath;
  }
  const files = [...fileRows.values()];
  const names = new Set(), duplicateNames = new Set();
  for (const file of files) {
    const name = fileBasename(pathKey(file.path));
    if (names.has(name)) duplicateNames.add(name);
    names.add(name);
  }
  const works = (Array.isArray(s.works) ? s.works : []).filter(validWork);
  const commands = Number(s.commands) || 0;
  const turnSeq = s.turnSeq == null ? NaN : Number(s.turnSeq);
  const limited = files.filter(f => f.editOnly && !f.partlyReverted);
  const hasRevertible = files.some(f => (f.revertible || f.editOnly && !f.partlyReverted) && !f.unclear && !f.reverted && absolute(f.path));
  const partial = files.some(f => f.partlyReverted) || files.some(f => f.reverted) && files.some(f => !f.reverted && f.revertible === false);
  const allReverted = files.every(f => !f.revertible || f.reverted) && files.some(f => f.reverted);
  const card = el('div', 'turn-summary');
  const head = el('div', 'turn-summary-head');
  const bits = [];
  if (files.length) bits.push(tCount('changes.fileCount', files.length));
  if (commands) bits.push(tCount('changes.commandCount', commands));
  const limits = undoLimits(s, { el, t }), onlyWorks = works.length > 0 && !files.length && !commands && !limits.length;   // 只有作品：没有可收起的文件行，标题直接叫「作品」
  if (works.length && !onlyWorks) bits.push(tCount('works.count', works.length));
  const toggle = el('button', 'ts-toggle'); toggle.type = 'button';
  const chevron = el('span', 'ts-disclosure', '▾'); chevron.setAttribute('aria-hidden', 'true');
  toggle.append(chevron, el('span', '', t('changes.title')));
  if (bits.length) toggle.append(el('span', 'turn-summary-cmds', bits.join(' · ')));
  head.append(onlyWorks ? el('span', '', t('works.title')) : toggle);
  // v0.8-S4b: 「撤销整轮」— rolls back every journaled file of this turn (default entrySeq). Only shown when
  // there is at least one revertible file AND we know the turnSeq (static or live event both carry it).
  if (hasRevertible && Number.isFinite(turnSeq)) {
    const undoAll = el('button', 'ts-undo-all', t(limited.length ? 'changes.revert.edits' : 'changes.revertTurn'));
    undoAll.onclick = async () => {
      const confirm = confirmTurnUndo(files, limited, t);
      if (await confirmDanger(confirm)) rollbackTurn(turnSeq, undefined, undoAll, t('changes.turnLabel'), sessionId);
    };
    head.append(undoAll);
  } else if (allReverted || partial) {
    head.append(el('span', 'ts-undo-all done', t(partial ? 'changes.revert.partialDone' : 'changes.revert.summaryDone')));
  }
  card.append(head);
  const body = el('div', 'turn-summary-body');
  body.id = 'turn-summary-body-' + (++turnSummaryBodySeq);
  toggle.setAttribute('aria-controls', body.id);
  if (sessionId) card.dataset.sessionId = sessionId;
  if (Number.isSafeInteger(turnSeq)) card.dataset.turnSeq = String(turnSeq);
  if (workspace) card.dataset.workspace = workspace;
  const choiceKey = sessionId && Number.isFinite(turnSeq) ? JSON.stringify([sessionId, turnSeq]) : '';
  const setExpanded = expanded => {
    body.hidden = !expanded;
    card.classList.toggle('is-collapsed', !expanded);
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.title = t(expanded ? 'changes.collapse' : 'changes.expand');
  };
  let chosen = turnSummaryExpanded.get(choiceKey);
  setExpanded(chosen ?? files.length < 4);
  toggle.onclick = () => {
    chosen = body.hidden;
    setExpanded(chosen);
    if (choiceKey) {
      turnSummaryExpanded.delete(choiceKey); turnSummaryExpanded.set(choiceKey, chosen);
      if (turnSummaryExpanded.size > 128) turnSummaryExpanded.delete(turnSummaryExpanded.keys().next().value);
    }
  };
  // 什么都没改也没跑命令，也没有要说明的：不画这张卡（修前每一句普通回答下面都挂一张「本次未改动任何文件」）。
  if (!files.length && commands === 0 && !works.length && !limits.length) return null;
  for (const f of files) {
    if (!f) continue;
    const row = el('div', 'turn-summary-file');
    row.dataset.path = String(f.path || '');   // rollbackTurn 按它把撤掉的那几行就地改成「已撤销」
    row.setAttribute('role','group'); row.setAttribute('aria-label',f.path);
    const op = (f.op === 'create' || f.op === 'modify' || f.op === 'delete') ? f.op : 'unknown';
    row.dataset.op = op;
    const opLabel = f.artifactOnly ? `${ARTIFACT_KIND_ICON[f.kind] || ARTIFACT_KIND_ICON.other} ${t('tool.artifacts')}`
      : op === 'create' ? t('changes.create') : op === 'modify' ? t('changes.modify') : op === 'delete' ? t('changes.delete') : t('common.unknown');
    // In simple mode duplicate names need a visible directory on touch and keyboard, too.
    let displayPath = f.path;
    if (document.documentElement.getAttribute('data-ui-mode') !== 'pro') {
      if (!duplicateNames.has(fileBasename(pathKey(f.path)))) displayPath = fileBasename(f.path) || f.path;
      else if (workspacePrefix && pathKey(f.path).startsWith(workspacePrefix)) {
        displayPath = summaryPath(f.path,workspace).split('/').slice(workspacePrefix.split('/').length-1).join('/');
      }
    }
    const pathNode = el('span','ts-path',absolute(f.path) ? displayPath : f.path);
    if (f.path) pathNode.title = f.path;
    row.append(el('span', `ts-op ${op}`, opLabel), pathNode);
    const actions = el('div', 'ts-file-actions');
    // A reverted creation or a deletion has no file to open. Restored modifications remain usable.
    if (!absolute(f.path)) actions.append(el('span','muted',t('changes.pathOriginUnknown')));
    else if (op === 'delete' ? f.reverted : !(op === 'create' && f.reverted)) appendSummaryFileActions(actions, f.path, sessionId, revealArtifact);
    // The latest entry identifies the path. The confirmation describes the whole turn.
    if (f.partlyReverted) {
      actions.append(el('span', 'ts-undo done', t('changes.revert.partialDone')));
    } else if (f.reverted) {
      row.classList.add('reverted');
      actions.append(el('span', 'ts-undo done', t('changes.revert.lastDone')));
    } else if ((f.revertible || f.editOnly) && absolute(f.path) && Number.isSafeInteger(turnSeq) && hasEntry(f)) {
      // Changes can undo a single edit while this card stays open.
      const currentEntry = () => {
        const messages = state.currentSession?.id === sessionId && state.currentSession.messages;
        const summary = messages && messages.findLast(m => Number(m?.turnSummary?.turnSeq) === turnSeq)?.turnSummary;
        const entries = (summary?.filesChanged || []).filter(file => file?.path && hasEntry(file) && pathKey(file.path) === pathKey(f.path));
        return entries.length ? Math.max(...entries.map(file => Number(file.entrySeq))) : Number(f.entrySeq);
      };
      if (openChangeDiff && isTextishPath(f.path)) {
        const diff = summaryFileButton('ts-diff',t('changes.viewDiff'),'diff');
        diff.onclick = () => {
          let preview = body.querySelector('.ts-diff-preview');
          if (!preview) { preview = el('section','changes-preview ts-diff-preview hidden'); body.append(preview); }
          preview.dataset.path = f.path;
          openChangeDiff({ ...f, op: row.dataset.op, turnSeq, entrySeq: currentEntry() }, sessionId, preview);
        };
        actions.append(diff);
      }
      const undo = summaryFileButton('ts-undo',t(f.editOnly ? 'changes.revert.edits' : 'changes.revert'),'rewind');
      undo.onclick = async () => {
        const entry = currentEntry(), confirm = f.editOnly ? confirmEditOnly(f.path)
          : { name: revertConfirmName(row.dataset.op, f.unclear), bodyParams: { path: fileBasename(f.path || '') } };
        if (await confirmDanger(confirm)) rollbackTurn(turnSeq, entry, undo, f.path || '', sessionId);
      };
      actions.append(undo);
    } else if (f.revertible === false && absolute(f.path)) actions.append(el('span', 'ts-undo muted', t(f.unsure ? 'changes.unsureLabel' : 'changes.skippedLabel')));
    row.append(actions);
    body.append(row);
  }
  // The command count includes refused calls.
  body.append(...limits);
  // 作品（动作、配音……）不住在工作文件夹里，上面的文件行没有它们。放在折叠区外面：文件多到收起来时，做出来的东西还看得见。
  const list = worksList(works, { thread: () => { const thread = workbenchThread(); return thread && thread.id === sessionId ? thread : { id: sessionId, cwd: workspace }; } });
  if (list) card.append(list);
  if (!onlyWorks) card.append(body);
  return rememberSummary(card, { commands, setExpanded, chosen: () => chosen !== undefined });
}
// v1.0.2 (G2): POST /api/file/reveal {sessionId, path, mode}. 成功时:若响应带 degradedTo(可执行/脚本文件
// 「打开」被降级为「定位」),toast 其 note;否则静默(资源管理器已弹出)。失败(400/403/404/非 win)toast 人话。
async function revealArtifact(fullPath, mode, sessionId, relativeToSession = false) {
  const sid = sessionId || state.currentSession?.id || '';
  try {
    const r = await api('/api/file/reveal', { method: 'POST', body: JSON.stringify({ sessionId: sid, path: fullPath, mode, relativeToSession }) });
    if (!r || !r.ok) { toast(apiErrText(r && r.error) || t('file.open.unavailable'), 'err'); return; }
    if (r.degradedTo) toast(t('file.open.onlyShown'), '');   // 用页面自己的语言说，不用服务端那句中文
  } catch (e) {
    toast(t('file.open.failed', { reason: apiErrText(e) }), 'err');
  }
}
/* ---------------- v0.9-S1 (C6): error human-card ---------------- */
// Known machine classes render through the local catalog. The server's legacy zh/next table is retained only
// for unknown classes from an older/newer server, so it is no longer the UI's sole error-language contract.
const ERROR_CLASS_I18N = {
  provider_misconfigured: { title: 'error.providerMisconfigured', next: 'error.providerMisconfigured.next' },
  provider_error: { title: 'error.providerError', next: 'error.providerError.next' },
  provider_no_credit: { title: 'error.providerNoCredit', next: 'error.providerNoCredit.next' },
  network_down: { title: 'error.networkDown', next: 'error.networkDown.next' },
  permission_denied: { title: 'error.permissionDenied', next: 'error.permissionDenied.next' },
  tool_error: { title: 'error.toolFailed' }, idle_timeout: { title: 'error.idleTimeout' }, tool_loop: { title: 'error.toolLoop' },
  // 命令行程序没有正常结束：说不出类别以外的话，它自己的那句（没有权限、额度用完）才要紧，直接摆出来。
  claude_cli_error: { title: 'error.generic.title' }, kimi_acp_error: { title: 'error.generic.title' }, 'may_have_executed:answer_not_saved': { title: 'error.answerNotSaved', next: 'error.answerNotSaved.next' },
};
const ERROR_CLASSES_LEGACY = {
  provider_misconfigured: { zh: () => t('error.providerMisconfigured'), next: () => t('error.providerMisconfigured.next') },
  provider_error: { zh: () => t('error.providerError'), next: () => t('error.providerError.next') },
  network_down: { zh: () => t('error.networkDown'), next: () => t('error.networkDown.next') },
  permission_denied: { zh: () => t('error.permissionDenied'), next: () => t('error.permissionDenied.next') },
  tool_error: { zh: () => t('error.toolFailed'), next: () => t('error.toolFailed.next') },
  idle_timeout: { zh: () => t('error.idleTimeout'), next: () => t('error.idleTimeout.next') },
  tool_loop: { zh: () => t('error.toolLoop'), next: () => t('error.toolLoop.next') },
};
function errorClassInfo(cls) {
  const local = ERROR_CLASS_I18N[cls];
  if (local) return { title: t(local.title), next: local.next ? t(local.next) : '' };
  const table = (state.status && state.status.errorClasses) || ERROR_CLASSES_LEGACY;
  const legacy = table[cls] || ERROR_CLASSES_LEGACY[cls];
  return legacy ? { title: (typeof legacy.zh === 'function' ? legacy.zh() : legacy.zh), next: (typeof legacy.next === 'function' ? legacy.next() : legacy.next) } : null;
}
// Map an errorClass → a concrete 「下一步」 action (button). Not every class gets a button (tool_loop is
// text-only per spec — there's nothing single-click actionable). Returns {label, run} or null.
function errorClassAction(cls, providerId = '') {
  switch (cls) {
    case 'provider_misconfigured':
      return { label: t('provider.configureApiKey'), run: () => openProviderKey(providerId) };
    case 'network_down':
      return { label: t('capability.view'), run: () => { if (typeof openCapPopover === 'function') openCapPopover(); } };
    case 'permission_denied':
      // v1.0-S2 (IA): 权限收敛为顶栏「安全」chip + 安全弹层；此处打开该弹层并给出人话提示。
      return { label: t('permission.title'), run: () => { if (typeof openPermPopover === 'function') openPermPopover(); toast(t('error.permissionDenied.next'), 'ok'); } };
    default:
      return null; // tool_error / idle_timeout / tool_loop → text-only guidance
  }
}
// 错误卡上的「重试」按的就是最后那句话自己的「重试」钮：带附件、在跑时不当插话，口径只有那一处。
function retryLastTurn() {
  const last = [...document.querySelectorAll('#messages .message.user [data-act="retry"]')].at(-1);
  if (last) last.click();
}
function turnErrorButtons(view, progressed, offer, providerId = '') {
  const buttons = {
    fixKey: { label: t('error.turn.fixKey'), run: () => openProviderKey(providerId) },
    providers: { label: t('error.turn.openProviders'), run: () => { openModal('settingsModal'); switchSettingsTab('providers'); } }, another: { label: t(progressed ? 'error.turn.anotherOn' : 'error.turn.another'), act: 'another', run: () => tryElsewhere(openSessionModel, t(progressed ? 'error.turn.pickOn' : 'error.turn.pick'), () => buttons.retry.run()) },
    // 这一轮已经做过事（跑过工具）就接着做，别把同一句话从头再发一遍。
    retry: progressed
      ? { label: t('error.turn.resume'), act: 'resume', run: () => sendPrompt(t('chat.resume.prompt'), { attachments: [] }) }   // 托盘里的附件是给他正在写的那一条的
      : { label: t('chat.retry'), act: 'retry', run: retryLastTurn },
  };
  const row = el('div', 'error-card-actions');
  view.actions.filter(name => !offer || offer.includes(name)).forEach((name, index) => {
    const spec = buttons[name];
    const button = el('button', index ? 'error-card-btn is-secondary' : 'error-card-btn', spec.label);
    button.type = 'button';
    if (spec.act) button.dataset.act = spec.act;   // 「重试／接着做」只在最后一条消息上露出来（css ui-modes）
    button.onclick = () => { try { spec.run(); } catch { /* ignore */ } };
    row.append(button);
  });
  return row;
}
// Render the human error card. `noFilesChanged` appends the reassurance line 「本次未改动任何文件」 (C6) when
// this turn's turn_summary was empty (a failed turn that touched nothing shouldn't leave the user unsure).
function errorCard(cls, rawError, noFilesChanged, { providerId = '', progressed = false, questionOmitted = false, offer = null } = {}) {   // offer：别处借这张卡时只摆这几枚钮（管家的右栏：不摆「重试」，那按的是工作台中间那条对话）
  const privacy = privacyFailure(rawError) || unnamedPrivacyFailure(rawError);
  const { failed, provider } = failedProvider(state.config?.providers || [], { providerId, raw: privacy ? '' : rawError, currentEngineMeta });
  const view = privacy ? null : turnErrorView({ errorClass: cls, raw: rawError, questionOmitted, local: isLocalEndpointUrl(provider?.baseUrl), another: isNextLook() });
  if (view) {
    const card = el('div', 'error-card turn-error-card');
    card.dataset.kind = view.kind;
    const name = view.provider || provider && serviceName(state.config.providers, provider) || '';
    const head = el('div', 'error-card-head');
    head.append(el('span', 'error-card-icon', '⚠'), el('span', 'error-card-title', turnSentence(t, view.titleKey, name)));
    const body = el('div', 'error-card-body');
    body.append(el('div', 'error-card-next', turnSentence(t, view.nextKey, name)), turnErrorButtons(view, progressed, offer, failed));
    if (view.detail) body.append(errorDetail(view.detail));
    card.append(head, body);
    return card;
  }
  const info = privacy ? { title: t(privacy.titleKey), next: t(privacy.key) } : errorClassInfo(cls);
  const card = el('div', 'error-card');
  const head = el('div', 'error-card-head');
  head.append(el('span', 'error-card-icon', '⚠'), el('span', 'error-card-title', (info && info.title) || t('error.generic.title')));
  card.append(head);
  const body = el('div', 'error-card-body');
  if (info && info.next) body.append(el('div', 'error-card-next', info.next), ...(privacy?.detail || rawError && !privacy ? [errorDetail(privacy?.detail || String(rawError))] : []));
  else body.append(el('div', 'error-card-next', rawError ? String(rawError) : t('error.generic.description')));
  if (privacy?.mayHaveExecuted && privacy.code !== 'privacy.tool_result_withheld') body.append(el('div', 'error-card-next', t('privacy.failure.withheld')));
  const act = privacy ? (privacy.action === 'privacy' ? { label: t('privacy.failure.openSettings'), run: openPrivacySettings } : privacy.action === 'engine' && !offer ? { label: t('privacy.failure.chooseEngine'), run: openSessionEngine } : null) : errorClassAction(cls, failed);
  if (act) {
    const btn = el('button', 'error-card-btn', act.label);
    btn.type = 'button';
    btn.onclick = () => { try { act.run(); } catch { /* ignore */ } };
    body.append(btn);
  }
  if (noFilesChanged && !privacy) body.append(el('div', 'error-card-noop', t('changes.empty')));
  card.append(body);
  return card;
}
// v1.0.2 (F6c): CLI 缺失的友好引导卡。后端契约:聊天错误事件带 code:'cli-missing'(另一 agent 正在实现)。
// 向后兼容:没有 code 字段时走原始错误渲染,不依赖后端已上线 —— 只有 code==='cli-missing' 才走这张卡。
// 主张「推荐直接配置 API 引擎」+ 按钮直达设置 Providers 页签;次链接给「配置 Claude CLI 路径」。
// name：存下来的那一轮当时用的程序（人后来可能换了引擎）；实时那一次就是现在选的。
function cliMissingCard(name = '') {
  const cliName = name || engineLabel() || 'Agent CLI';
  const card = el('div', 'error-card cli-missing-card');
  const head = el('div', 'error-card-head');
  head.append(el('span', 'error-card-icon', '⚠'), el('span', 'error-card-title', t('error.cliMissing.title', { engine: cliName })));
  card.append(head);
  const body = el('div', 'error-card-body');
  body.append(el('div', 'error-card-next', t('error.cliMissing.description', { engine: cliName })));
  const btn = el('button', 'error-card-btn', t('error.cliMissing.configureApi'));
  btn.onclick = () => { openModal('settingsModal'); switchSettingsTab('providers'); };
  body.append(btn);
  const alt = el('button', 'error-card-alt', t('error.cliMissing.configureCli', { engine: cliName }));
  alt.onclick = () => { openModal('settingsModal'); switchSettingsTab('claude', true); };
  body.append(alt);
  card.append(body);
  return card;
}

// The comparison or confirmation can outlive its original card.
function onRollback(sessionId, turnSeq, result) {
  const current = state.currentSession?.id === sessionId;
  if (current) state.currentSession = sessionAfterRollback(state.currentSession, turnSeq, result);
  for (const card of document.querySelectorAll('#messages .turn-summary')) {
    if (card.dataset.sessionId === sessionId && card.dataset.turnSeq === String(turnSeq))
      markSummaryRowsReverted(card, result, revealArtifact);
  }
  if (current) {
    try { refreshToolPane(); } catch { /* The rollback has already succeeded. */ }
  }
}
// v0.8-S4b: roll back a turn (entrySeq omitted) or a single file (entrySeq given). On success the button
// becomes 「已撤销」+ disabled; on failure a toast surfaces the error. Uses api() (carries the UI token).
async function rollbackTurn(turnSeq, entrySeq, btn, label, sessionId) {
  const sid = sessionId || (btn && btn.closest ? btn.closest('.turn-summary')?.dataset.sessionId : '') || state.currentSession?.id;
  if (!sid) { toast(t('error.generic.description'), 'err'); return; }
  const reset = beginRollback(btn);
  try {
    const payload = { sessionId: sid, turnSeq };
    if (entrySeq !== undefined) { payload.entrySeq = entrySeq; payload.wholePath = true; }
    const r = await api('/api/checkpoints/rollback', { method: 'POST', body: JSON.stringify(payload) });
    if (!r || !r.ok) {
      reset();
      if (r?.error?.code === 'checkpoint.nothing_left') {
        toast(apiErrText(r.error));
        if (state.currentSession?.id === sid) await reloadCurrentSessionAfterAway();
        return;
      }
      const reason = undoRecoveryMessage(r?.failed) || (r?.error === 'journal_write_error' ? revertFailureReason(r.error) : apiErrText(r?.error) || revertFailureReason(r?.failed?.[0]?.reason));
      toast(t('changes.revert.failed', { reason }), 'err');
      return;
    }
    // A successful request can include failed entries. Only mark the paths actually reverted.
    const failed = Array.isArray(r.failed) ? r.failed : [], reverted = r.reverted || [];
    const n = restoredFileCount(reverted, failed); toastKeptCopies(reverted);
    if (reverted.some(row => row.partial && Number.isSafeInteger(row.remainingEntrySeq))) reset();
    else if (btn) { setSummaryButtonLabel(btn,failed.length ? t('changes.revert.partialDone') : t('changes.revert.done')); btn.classList.add('done'); btn.disabled = true; }
    onRollback(sid, turnSeq, { reverted, failed });
    if (failed.length) {
      if (!n && failed.every(row => row.partial)) { toast(undoRecoveryMessage(failed), 'err'); return; }
      toast(tCount('changes.revert.partial', n, { reverted: n, failed: restoredFileCount(failed), reason: undoRecoveryMessage(failed) || revertFailureReason(failed[0].reason) }), 'err');
      return;
    }
    toast(t('changes.reverted', { label: `${label}${n ? ` (${tCount('changes.fileCount', n)})` : ''}` }), 'ok');
  } catch (e) {
    reset();
    toast(t('changes.revert.failed', { reason: apiErrText(e) }), 'err');
  }
}

function renderResumeBanner() {
  const box = $('resumeBanner');
  if (!box) return;
  box.innerHTML = '';
  const info = state.resumable;
  if (!info || !info.dangling) { box.classList.add('hidden'); return; }
  const sessionId = state.currentSession && state.currentSession.id;
  const dismissKey = sessionId ? `wcw.resumeDismissed.${sessionId}` : '';
  const fingerprint = `${Number(info.turnSeq) || 0}:${Number(info.historyLength) || 0}:${String(info.kind || '')}`;
  let dismissed = info.dismissed === true;
  try { if (!dismissed && dismissKey) dismissed = localStorage.getItem(dismissKey) === fingerprint; } catch { /* storage unavailable */ }
  // 最后一条已经画着错误卡（自带「重试／接着做」）：不在输入框上面再摆第二条「上次任务未完成」。
  if ([...document.querySelectorAll('#messages > .message')].at(-1)?.querySelector('.error-card [data-act]')) dismissed = true;
  if (dismissed) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const label = el('span', 'resume-banner-text', t('chat.resume.title'));
  const btn = el('button', 'resume-banner-btn', t('chat.resume.action'));
  btn.onclick = () => {
    try { if (dismissKey) localStorage.removeItem(dismissKey); } catch { /* ignore */ }
    state.resumable = null;
    box.classList.add('hidden');
    box.innerHTML = '';
    sendPrompt(t('chat.resume.prompt'), { attachments: [] });
  };
  const dismiss = el('button', 'resume-banner-dismiss', '×');
  dismiss.type = 'button';
  dismiss.title = t('chat.resume.dismiss');
  dismiss.setAttribute('aria-label', dismiss.title);
  dismiss.onclick = () => {
    info.dismissed = true;
    try { if (dismissKey) localStorage.setItem(dismissKey, fingerprint); } catch { /* ignore */ }
    box.classList.add('hidden');
    box.innerHTML = '';
  };
  box.append(label, btn, dismiss);
}

// 正在建、而且还是用户最后选的那条线程：建好得到它，没建成或被后来的选择取代得到 null。没有就是 null。
let threadInMaking = null;
function threadBeingCreated() { return threadInMaking?.seq === sessionOpenSeq ? threadInMaking.done : null; }
function newSession(options = {}) {
  const making = { seq: 0, done: null }, work = createThread(options, making);
  // 等输入框换了手（announceThreadShown 排的那一拍）才算好：在那之前框里的字还记在旧线程名下。
  making.done = work.catch(() => null).then(made => new Promise(resolve => { setTimeout(() => { if (!made && threadBeingCreated() === making.done) document.dispatchEvent(new CustomEvent('ruyi:thread-not-created')); resolve(made); }, 0); })).finally(() => { if (threadInMaking === making) threadInMaking = null; });
  threadInMaking = making;
  return work;
}
async function createThread(options, making) {
  const cwd = options.cwd != null ? String(options.cwd) : state.chosenWorkspace === state.config.defaultWorkspace ? state.chosenWorkspace : undefined;
  const seq = making.seq = ++sessionOpenSeq; sessionChoices += 1;   // 新建与打开共用选择序号，迟到的创建也不能盖过后来的选择。
  threadOpening.drop(); document.dispatchEvent(new CustomEvent('ruyi:thread-creating'));   // 从这一刻起打的字是写给新线程的（composer-drafts.js）
  // 标题留空，首轮结束后自动命名。
  const res = options.blank ? { session: null } : await api('/api/sessions', { method: 'POST', body: JSON.stringify({ title: '', cwd }) });   // blank: the page of a new task, which has no thread yet (new-task.js)
  if (seq !== sessionOpenSeq) return null;
  invalidateImageOperations(); cutTurns.forget(); threadCopies.keep(state.currentSession);
  state.currentSession = res.session; state.newTask = options.blank === true; making.selected = true;
  options.onSelected?.();
  state.resumable = null; // fresh session never dangles
  try { localStorage.setItem('wcw.lastSession', res.session?.id || NEW_TASK); } catch { /* ignore */ }
  syncEventStreamPresence(); // 走查 S-04：新建也换了「坐在哪条线程」，在场信号要跟着重连（openSession 那一路有，这里补）
  resetThreadChanges();
  updateEngineDependentUI();
  renderCurrentSession();
  renderResumeBanner();
  syncStreamingUi();
  announceThreadShown(!options.blank);
  if (options.focus !== false) $('promptInput').focus();
  void refreshSessions().catch(error => toast(apiErrText(error), 'err'));
  return res.session;
}
async function patchSession(id, patch) {
  const saved = await api(`/api/sessions/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-http-method': 'PATCH' }, body: JSON.stringify(patch) });
  if (state.currentSession?.id === id) Object.assign(state.currentSession, patch);
  if (patch && typeof patch.title === 'string') {   // 人起的名字压过一切（与服务端展示名同一规则）
    const named = patch.title.trim();
    if (named) state.displayTitles.set(String(id), named); else state.displayTitles.delete(String(id));
  }
  await refreshSessions();
  renderCurrentSession();
  return saved;
}
// 128f-⑫（用户 2026-09-19「删除线程没有及时的界面反馈，要点别处才刷新消失」）：删除要有三拍反馈 ——
// 点下去这一行立刻变灰（请求在飞）；服务端删完立刻不画（不等 /api/missions）；删不掉就恢复原样并说清原因。
// 修前三拍都没有：请求在飞时行一动不动；删完左栏按旧行重画（管家视角还不补拉）；失败是一个没人接的 rejection。
// 状态记在 state.sessionRemoval（左栏那一份渲染 steward-board.js 读它，见 removalOf 头注）。
function sessionRemoval() {
  if (!state.sessionRemoval || !(state.sessionRemoval.pending instanceof Set) || !(state.sessionRemoval.done instanceof Set)) {
    state.sessionRemoval = { pending: new Set(), done: new Set() };
  }
  return state.sessionRemoval;
}
// After one thread, or several (many), are gone: the lists again, and in the new look a place for the next task where the open one was.
async function afterRemoval() { await refreshSessions(); if (!state.currentSession && isNextLook() && sessionOpenPending !== sessionOpenSeq) await createThread({ blank: true, focus: false }, {}); else renderCurrentSession(); }
// many: one of several (rail-pick.js), whoever asked says what came of it and reads the lists again. resting, turnSeq: only while it rests, and only if it has
// not gone on since this round; the service looks at it again (13cg). → true, or the code of what stood in the way
async function removeSession(id, { many = false, resting = false, turnSeq } = {}) {
  const removal = sessionRemoval();
  removal.pending.add(id);
  renderSessions();
  try {
    await api(`/api/sessions/${encodeURIComponent(id)}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-http-method': 'DELETE' }, body: JSON.stringify(resting && (many || !toldLately(id)) ? { resting, turnSeq } : {}) });
  } catch (e) {
    removal.pending.delete(id);
    renderSessions(); const code = apiErrorInfo(e).code || 'failed', stays = ['session.at_work', 'session.went_on', 'session.unread_now'].includes(code);
    if (!many) { if (stays) toldNotDeleted.set(id, Date.now()); toast(stays ? apiErrText(e) : t('session.delete.failed', { reason: apiErrText(e) }), stays ? '' : 'err'); if (stays) void refreshSessions().catch(() => {}); }
    return code;
  }
  removal.pending.delete(id);
  removal.done.add(id);
  threadGone(id);
  if (!many) await afterRemoval();
  return true;
}
const threadGone = id => tellGone(id, syncEventStreamPresence);
const goneElsewhere = createGoneElsewhere({ here: () => String(state.currentSession?.id || ''), files: () => state.attachments.length + state.uploading > 0, leaving: id => sessionRemoval().pending.has(id) || sessionRemoval().done.has(id),
  name: id => sessionHeadTitle(state.displayTitles, state.currentSession || { id }, t('session.untitled')), close: id => { sessionRemoval().done.add(id); threadGone(id); void afterRemoval().catch(() => {}); } });

async function openThreadBatchModal(proposalId = '', gone = () => {}) {   // gone：点开的那份提案已经处理完，或早就不在了
  const call = payload => api('/api/session/thread-batch', {method:'POST',body:JSON.stringify(payload)});
  const body = el('div','thread-batch'),foot = el('div','thread-batch-footer');
  const close = el('button','',t('common.cancel')),go = el('button','primary',t('session.threadBatch.review'));
  foot.append(close,go);
  const modal=buildModal(t('session.threadBatch.title'),body,foot);
  close.onclick=()=>modal.close();
  const showError = error => toast(apiErrText(error),'err');
  const showPlan = plan => {
    body.replaceChildren();
    const picks = new Map();
    for(const item of plan.items){
      const line=el('label','thread-batch-row'),box=el('input');
      box.type='checkbox';box.checked=true;picks.set(item.sessionId,box);
      const change=item.action==='delete'?t('session.threadBatch.deleteRow',{title:item.oldTitle}):
        t('session.threadBatch.renameRow',{before:item.oldTitle,after:item.title});
      line.append(box,el('span','',change),el('code','muted',item.sessionId));body.append(line);
      box.onchange=()=>{go.disabled=![...picks.values()].some(check=>check.checked);};
    }
    go.textContent=t('common.confirm');go.disabled=false;go.hidden=false;
    go.className=plan.items.some(item=>item.action==='delete')?'danger':'primary';
    go.onclick=async()=>{
      go.disabled=true;
      const selected=[...picks].filter(([,box])=>box.checked).map(([id])=>id), leaving=plan.items.filter(item=>item.action==='delete'&&selected.includes(item.sessionId)).map(item=>item.sessionId);
      for(const id of leaving)sessionRemoval().pending.add(id);
      try {
        const result=await call({operation:'confirm',id:plan.id,selected,confirm:true}); if (plan.id === proposalId) gone();
        body.replaceChildren();
        for(const row of result.results){
          const item=plan.items.find(item=>item.sessionId===row.sessionId);
          const applied=row.status==='applied';
          const reasonKey={'thread_batch.target_busy':'busy','thread_batch.target_changed':'changed','thread_batch.target_unavailable':'unavailable'}[row.reason]||'failed';
          body.append(el('p','',t('session.threadBatch.result',{title:item.oldTitle,status:t('session.threadBatch.'+(applied?'applied':reasonKey))})));
          if(applied&&row.action==='delete'){
            sessionRemoval().done.add(row.sessionId);
            threadGone(row.sessionId);   // 与 removeSession 同一声
          }
        }
        go.remove();close.textContent=t('common.close');
        await refreshSessions();renderCurrentSession();
      } catch(error){go.disabled=false;showError(error);}
      finally { for(const id of leaving)sessionRemoval().pending.delete(id); }
    };
  };
  go.disabled=true;
  try {
    const pending=await call({operation:'pending'});
    if(proposalId){
      const plan=pending.plans.find(plan=>plan.id===proposalId);
      if(plan){showPlan(plan);return;}
      modal.close();toast(t('session.threadBatch.expired'),'');gone();return;
    }
    for(const plan of pending.plans){
      const line=el('div','thread-batch-row');
      const review=el('button','',t('session.threadBatch.pending',{count:plan.items.length}));
      const dismiss=el('button','ghost',t('session.threadBatch.dismiss'));
      review.onclick=()=>showPlan(plan);
      dismiss.onclick=async()=>{try{await call({operation:'dismiss',id:plan.id});line.remove();}catch(error){showError(error);}};
      line.append(review,dismiss);body.append(line);
    }
    if(state.openingThread)await threadOpening.waiting(); const source=state.currentSession;   // 刚点开、还没载入完的那条也算数
    const targets=source?.cwd&&source.kind!=='steward'?state.sessions.filter(row=>row.id!==source.id&&row.kind!=='steward'&&workspaceKey(row.cwd)===workspaceKey(source.cwd)):[];
    if(!targets.length){if(!pending.plans.length)body.append(el('p','muted',t('session.threadBatch.empty')));go.hidden=true;return;}
    const fields=[];
    for(const row of targets){
      const line=el('div','thread-batch-row'),label=el('label'),box=el('input'),op=el('select'),title=el('input');
      const name=sessionHeadTitle(state.displayTitles,row,'');   // 左栏上看到的那个名字
      box.type='checkbox';label.append(box,document.createTextNode(' '+(name||t('session.untitled'))));
      for(const [value,key] of [['rename','session.rename'],['delete','session.delete']]){
        const option=el('option','',t(key));option.value=value;op.append(option);
      }
      op.setAttribute('aria-label',t('session.threadBatch.action'));title.setAttribute('aria-label',t('session.threadBatch.newTitle'));
      title.value=name;title.maxLength=200;title.disabled=op.disabled=true;
      const update=()=>{op.disabled=!box.checked;title.disabled=!box.checked||op.value==='delete';go.disabled=!fields.some(item=>item.box.checked);};
      box.onchange=op.onchange=update;
      line.append(label,op,title);body.append(line);fields.push({row,box,op,title});
    }
    go.onclick=async()=>{
      const items=fields.filter(item=>item.box.checked).map(({row,op,title})=>({sessionId:row.id,action:op.value,...(op.value==='rename'?{title:title.value}:{})}));
      go.disabled=true;
      try{const result=await call({operation:'prepare',sourceId:source.id,items});showPlan(result.plan);}
      catch(error){go.disabled=false;showError(error);}
    };
  }catch(error){modal.close();showError(error);}
}

// Two threads can be "current": the one of the workbench, and in the steward's view the one that the list marks and
// the column shows (state.threadsInUse, steward-board.js, which also names the threads the list calls running).
function threadsToKeep() {
  return [state.currentSession?.id, ...(typeof state.threadsInUse === 'function' ? state.threadsInUse() : [])].filter(Boolean).map(String);
}
async function openBulkCleanupModal() {
  // The server deletes by its own list. Threads opened elsewhere (by the steward, in another window) must be in the number too.
  await refreshSessions().catch(() => {});
  const keep = new Set(threadsToKeep());
  // The server repeats these guards authoritatively. Keeping the preview aligned makes the destructive
  // action legible before the user confirms it.
  const candidates = state.sessions.filter(s => s && !s.pinned && !keep.has(String(s.id)) && !activeTurns.has(s.id));
  if (!candidates.length) { toast(t('session.bulkCleanup.empty'), ''); return; }

  const count = candidates.length;
  const body = el('div');
  body.append(el('p', '', tCount('session.bulkCleanup.description', count)));
  const note = el('p', 'muted', t('session.bulkCleanup.note'));
  body.append(note);
  const purgeLabel = el('label', 'check');
  const purgeBox = document.createElement('input');
  purgeBox.type = 'checkbox'; purgeBox.checked = true;
  purgeLabel.append(purgeBox, document.createTextNode(' ' + t('session.bulkCleanup.purgeAssociated')));
  body.append(purgeLabel);
  body.append(el('p', 'muted', t('session.bulkCleanup.purgeHint')));

  const foot = el('div'); foot.style.cssText = 'display:flex;gap:8px';
  const cancel = el('button', '', t('common.cancel'));
  const go = el('button', 'danger', tCount('session.bulkCleanup.action', count));
  foot.append(cancel, go);
  const modal = buildModal(t('session.bulkCleanup.title'), body, foot);
  cancel.onclick = () => modal.close();
  go.onclick = async () => {
    go.disabled = true; go.textContent = t('common.loading');
    try {
      const r = await api('/api/sessions/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ preserveSessionId: [...new Set([...keep, ...threadsToKeep()])], purgeAssociated: purgeBox.checked }),
      });
      if (!r || !r.ok) throw new Error(apiErrText(r && r.error) || 'unknown error');
      modal.close();
      const removal = sessionRemoval();   // 128f-⑫：删掉的那些立刻不画（同 removeSession）
      for (const deletedId of (Array.isArray(r.deleted) ? r.deleted : [])) removal.done.add(String(deletedId));
      await refreshSessions();
      toast(tCount('session.bulkCleanup.success', r.deletedCount || 0), 'ok');
    } catch (e) {
      go.disabled = false; go.textContent = tCount('session.bulkCleanup.action', count);
      toast(t('session.bulkCleanup.failed', { reason: apiErrText(e) }), 'err');
    }
  };
}

/* ---------------- message rendering ---------------- */
/* ---------------- 117m-A5：在途回合的临时气泡（用户第六轮走查①「看全文，还是啥也看不到」） ------- */
// 根因：助手消息在【回合收尾】才落盘，而管家派出去的回合没有任何客户端挂在它的流上。用户真机上那条
// 线程跑了 15 分钟、53 次工具调用，sessions/<id>.messages.ndjson 只有那条 user 消息一行；经典壳
// （renderCurrentSession）只渲染已落盘的 messages，所以「看全文」切过来就是一张交办书 ＋ 一片空白。
// 修法不是提前落盘（那会把半截正文写进正文数据面），而是把服务端内存里那份活文本画出来：
// 04 的累加器已经扩成「本回合正文 + 最近工具名」，13d 把它挂在既有 GET /api/sessions/:id 的信封上。
// 三条纪律：
//   ① 这张气泡【不是消息】—— 带 data-live="1"，绝不写进 state.currentSession.messages；
//   ② 只有「当前会话有活回合 && 不是自己的流在跑」才画：自己发起的回合有实时那一张，别画两遍；
//   ③ 回合一结束服务端就不再下发 liveTail，那一拍整份重拉会话，临时气泡换成真消息，不留残影。
// 文案说明：本切片的文件白名单不含 locales 那四份目录（另有切片在改），所以这三句先按经典壳既有
// 惯例（renderStepBar 的「已完成 j/N」同款）写死中文，可复用的既有键（停止/已停止）仍走 t()。
const LIVE_TURN_POLL_MS = 3000;
// Localized fallbacks for engines without a narrative snapshot.
const liveTurnEmpty = () => t('chat.liveTurn.empty');
const liveTurnUsing = () => t('chat.liveTurn.using');
let liveTurnTail = null;      // 最近一次 GET 带回来的 liveTail（服务端没下发就是 null）
// 快照的有序片段和落盘消息共用 turn-pieces.js。
let liveTurnNarrative = null; // 最近一次 GET 带回来的 liveTurn（服务端没下发/这条路没有账本就是 null）
let liveTurnSessionId = '';   // 这份活文本属于哪条会话：切会话立刻作废，别把 A 的正文画到 B 上
let liveTurnLive = false;     // resumable.live —— 服务端对「这条会话有没有活回合」的判定
let liveTurnCardEls = null;   // 挂在 DOM 上的那张气泡的构件（就地刷新，不整份重绘）
let liveTurnTimer = 0;        // 本模块唯一的 setInterval 句柄（见 syncLivePolling）
let liveStreamConnected = false; // 121-K2b：推送连着没有（连着就不开表，见 liveTurnPollable）
let liveTurnPushBusy = false;    // 121-K2b：推送驱动的那一趟在飞（合并、串行；本模块不加第二个计时器）
let liveTurnPushAgain = false;

let sessionExecutionReadSeq = 0;
let sessionExecutionNeedsRefresh = false;
let rollbackPendingId = '';
function captureLiveTurn(sessionId, res, executionRead) {
  if (executionRead !== sessionExecutionReadSeq || !res || res.session?.id !== sessionId) return;
  state.sessionExecution = { sessionId, execution: Object.hasOwn(res, 'execution') && validExecutionSnapshot(res.execution) ? res.execution : undefined };
  liveTurnSessionId = String(sessionId || ''); wordsSeen(liveTurnSessionId, res);
  liveTurnTail = res && res.liveTail && typeof res.liveTail === 'object' ? res.liveTail : null;
  liveTurnNarrative = res.liveTurn && typeof res.liveTurn === 'object' ? { ...res.liveTurn, turnSeq: res.session.turnSeq } : null;
  liveTurnLive = Boolean(res && res.resumable && res.resumable.live === true);
  // 117s-G：与 liveTail/liveTurn 同一发 GET 回来的 relay —— 「这条线程此刻该走哪条递话通道」。
  // 服务端空闲时整个键都不下发，这里就归 null（= 走正常回合那条路）。
  state.sessionRelay = res && res.relay && typeof res.relay === 'object'
    ? { sessionId: String(sessionId || ''), live: liveTurnLive && !liveTurnEnding(), channel: String(res.relay.channel || ''), wait: res.relay.wait || null }
    : liveTurnLive && !liveTurnEnding() ? { sessionId: String(sessionId || ''), live: true, channel: '' } : null;   // 已经停下、在收尾的不算：按钮不从「发送」又变回「停止」
  updateSendBtn(); follow.look(liveTurnSessionId, liveTurnRuns());
}
// 该不该画这张气泡。四条都为真才画 —— 任一为否，renderCurrentSession 就当它不存在。
function liveTurnVisible() {
  const id = state.currentSession?.id || '';
  if (!id || liveTurnSessionId !== id) return false; // 手上这份活文本不是当前会话的
  return liveTurnLive && !activeTurns.has(id); // 本窗口已接到实时流时，由实时卡显示。
}
// 流断了的那个回合：它的卡先留着，等存好的那份（createCutTurns，文件开头）。
const cutTurns = createCutTurns({ state, runs: () => liveTurnRuns(), silent: () => liveTurnVisible() && !liveTurnTail && !liveTurnNarrative, ask: id => void pushLiveTurn(id), draw: () => renderCurrentSession(),
  assume: (id, live) => { liveTurnSessionId = id; liveTurnTail = null; liveTurnNarrative = null; liveTurnLive = live; } });
const liveTurnEnding = () => cutTurns.ending();
// 有没有一个还会说话的回合。只有后台代理在干活时服务端也说 live，可上一回合的回答已经完整（execution === null：服务端明说没有回合）。
function liveTurnRuns() { return liveTurnVisible() && !liveTurnEnding() && Boolean(liveTurnTail || liveTurnNarrative || state.sessionExecution?.execution !== null); }
// 该不该开表。在 liveTurnVisible 之上再加两道「零后台活动」的门：页面不可见不轮询；不在经典壳里
// 不轮询（管家壳有它自己的节拍，这张气泡那时根本不在屏幕上）。
// 121-K2b（§6.2）：第四道门 —— 事件流连着就【不开表】。这张卡的每一次变化都有一帧 thread.live
// （§6.1 每会话 ≥500 ms 一条）或 thread.state／done 打头，推送到达时走的是同一个 refreshLiveTurn()，
// 所以表在连接期间纯属白烧（而且它比推送慢：3 s 一拍 vs ≤1 s）。断连即回到 3 s，一个字没变。
function liveTurnPollable() {
  if (!liveTurnVisible()) return false;
  if (liveStreamConnected) return false;
  const doc = globalThis.document || null;
  if (!doc || doc.hidden) return false;
  return workbenchInSight();
}
// 全模块唯一的 setInterval／clearInterval 都在这里（抄 steward-drawer.js 的 syncPolling 写法）：
// 开关只有一处，条件只有 liveTurnPollable() 一条，别处一律只调这个函数。
function syncLivePolling() {
  const want = liveTurnPollable();
  if (want && !liveTurnTimer) liveTurnTimer = setInterval(() => { refreshLiveTurn(); }, LIVE_TURN_POLL_MS);
  else if (!want && liveTurnTimer) { clearInterval(liveTurnTimer); liveTurnTimer = 0; }
}
// 121-K2b（§6.2）：推送驱动的那一拍。**走的就是上面那个 refreshLiveTurn()**，不写第二套刷新路径 ——
// 推送改的只是「什么时候拉」（它真动了才拉，而不是每 3 秒猜一次）。三道门：
//   · 只认当前会话（别把 A 的活文本画到 B 上，与 liveTurnVisible 同一条判据）；
//   · 自己的流在跑时不拉（实时那一张已经在画了，与 liveTurnVisible 第三条同源）；
//   · 只在工作台视角里拉（管家视角这张卡根本不在屏幕上，与 liveTurnPollable 第三条同源）。
// 合并用「在飞 + 还要再来一趟」两个位，不加计时器（live-full-text.static C1/C2 钉着本模块
// 恰好一处 setInterval／clearInterval，而那一对是 syncLivePolling 的）。
// 128f-⑫（审计 E）：管家视角里动了当前这条线程（整单回退、撤回、行动流水「撤销」、递话之后它跑完……），推送来了，
// 可中栏那条对话与右栏页签在管家视角下不在屏上，本函数照旧不拉（见上面第二条）。修前切回工作台，看到的仍是切走之前
// 那一份，要换一次会话才重读。现在记一笔「离开期间它动过」，切回工作台那一刻重读一次（reloadCurrentSessionAfterAway）。
let currentChangedWhileAway = false;
async function pushLiveTurn(sessionId, missed = false) {
  const id = String(state.currentSession?.id || '');
  if (!id || String(sessionId || '') !== id) return false;
  if (!workbenchInSight()) { currentChangedWhileAway = true; return false; }
  if (activeTurns.has(id) || state.streaming) return false;
  if (liveTurnPushBusy) { liveTurnPushAgain = true; return false; }
  liveTurnPushBusy = true;
  try { await refreshLiveTurn(missed); } finally { liveTurnPushBusy = false; }
  if (liveTurnPushAgain) { liveTurnPushAgain = false; return pushLiveTurn(id); }
  return true;
}
function bindLiveEventStream() {
  if (!eventStream || typeof eventStream.on !== 'function') return false;
  eventStream.on(EVENT_STREAM_INSTANCE_EVENT, () => {
    sessionExecutionReadSeq += 1;
    state.sessionExecution = undefined;
    sessionExecutionNeedsRefresh = true;
  });
  eventStream.on('presence.ack', () => {
    listOwed = false; if (sessionExecutionNeedsRefresh) { sessionExecutionNeedsRefresh = false; void refreshLiveTurn(); }
  });
  // Undo in another window changes an existing answer without advancing the turn.
  eventStream.on('thread.removed', goneElsewhere);
  eventStream.on('thread.rollback', async data => {
    if (state.openingThread) await threadOpening.waiting();
    if (!data?.sessionId || data.sessionId !== state.currentSession?.id) return;
    rollbackPendingId = data.sessionId;
    return reloadCurrentSessionAfterAway();
  });
  // 别处起的回合（管家、另一个页面）收尾后有了待确认的记忆候选：开着这条线程就画出来。自己的回合还没收完时不抢，流收完会取。
  eventStream.on('memory.proposal', data => { if (data && !activeTurns.has(data.sessionId)) void restoreMemoryProposalCard(data.sessionId); });
  eventStream.on('background.completed', data => {
    if (!data || !data.sessionId) return;
    const outcome = data.kind === 'folder_note' ? null : backgroundToastOutcome(data.status);   // a line in the conversation, no finished work
    if (outcome) toast(t(outcome.key), outcome.kind);
    // Fetch only on completion push, never a polling timer. Do not replace a streaming message tree.
    void (async () => {
      const id = data.sessionId; if (state.currentSession?.id !== id) return;
      const response = await api(`/api/sessions/${encodeURIComponent(id)}?view=transcript`);
      if (!response?.ok || state.currentSession?.id !== id) return;
      const fresh = (response.session.messages || []).filter(m => m.backgroundJobId);
      // D2 (live-full-text): the client message array is the on-disk plane; a session view without it
      // gets the receipts through the next openSession merge instead of a local reassignment here.
      const current = Array.isArray(state.currentSession.messages) ? state.currentSession.messages : null;
      if (!current) return;
      const known = new Set(current.map(m => m.backgroundJobId).filter(Boolean));
      for (const message of fresh) {
        if (known.has(message.backgroundJobId)) continue;
        current.push(message); known.add(message.backgroundJobId); if (message.folderNote) showNewFolderNote(message.folderNote, state.streaming || activeTurns.has(id), renderCurrentSession);
        // 2026-09-24:回执只进数据面、不进对话流(同 visibleSessionMessageEntries 那道滤网),屏上没有东西要重画。
      }
    })().catch(() => { /* durable receipt is restored when the session is opened again */ });
  });
  liveStreamConnected = typeof eventStream.isConnected === 'function' ? eventStream.isConnected() === true : false;
  eventStream.on('connection', payload => {
    liveStreamConnected = Boolean(payload && payload.connected);
    syncLivePolling();   // 断连即回到 3 s 那一档；连上即停表（唯一的开关表入口仍然只有它）
    if (liveStreamConnected) cutTurns.askAgain(); else if (listOwed) { listOwed = false; renderSessions(); }   // 网回来了：断开的那个回合可能早完了，它的推送也错过了。没连回来：欠着的那一趟行现在取
  });
  for (const name of [EVENT_STREAM_LIVE_EVENT, ...EVENT_STREAM_ROW_EVENTS]) {
    eventStream.on(name, data => {
      if (name === 'thread.state' && data && typeof data.title === 'string') {
        // frame.title 是服务端 displayTitle（13r eventStreamEmitThreadState），不是会话头的 title 原话 —— 修前它被写进
        // state.currentSession.title，把原话盖掉、且占位 'New session' 会把线程头打回「未命名线程」。现在进展示名表，
        // 占位不覆盖已有的好名字；名字一到线程头当场换（不重画消息树，左栏那一行由它自己的订阅者刷）。
        if (rememberDisplayTitle(state.displayTitles, data.sessionId, data.title) && data.sessionId === state.currentSession?.id) paintSessionTitle();
      }
      void pushLiveTurn(data && data.sessionId);
    });
  }
  onSight(() => {
      if (!workbenchInSight()) { if (follow.leave()) currentChangedWhileAway = true; return; } if (!currentChangedWhileAway) return;
      currentChangedWhileAway = false;
      void reloadCurrentSessionAfterAway();
  });
  return true;
}
// 切回工作台时重读当前会话（只在离开期间真的来过它的推送时才走到这里）。自己的流在跑就不动：那一张正在实时画。
async function reloadCurrentSessionAfterAway() {
  if (sessionOpenPending === sessionOpenSeq) { sessionOpenRefreshPending = true; return false; }
  const held = state.currentSession, id = String(held?.id || '');
  if (!id || activeTurns.has(id) || state.streaming) return false;
  const executionRead = ++sessionExecutionReadSeq;
  let res = null;
  try { res = await api(`/api/sessions/${encodeURIComponent(id)}?view=transcript`); } catch { res = null; }
  if (executionRead !== sessionExecutionReadSeq || !res?.ok || res.session?.id !== id || state.currentSession !== held || activeTurns.has(id) || state.streaming) return false;
  state.currentSession = res.session;
  rollbackPendingId = '';
  rememberDisplayTitle(state.displayTitles, id, res.displayTitle);
  rememberMessagesStamp(res.session.messages, res.messagesStamp);
  state.resumable = res.resumable || null;
  captureLiveTurn(id, res, executionRead);
  liveTurnCardEls = null;
  try { refreshToolPane(); } catch { /* 页签重读失败不该把中栏打回去 */ }
  renderCurrentSession();
  renderResumeBanner();
  syncLivePolling();
  return true;
}
bindLiveEventStream(); document.addEventListener('ruyi:talk-missed', event => void pushLiveTurn(event.detail?.id, true));
// #sessionTitle 带 data-i18n(没有会话时的「未命名线程」占位),applyTranslations 每次都会把它改回占位文案;开机第二次
// setLocale(changed:false)不重画会话,于是刷新后线程头一直写着「未命名线程」(真浏览器走查实测)。标题是数据,事件到了就写回。
window.addEventListener('i18n:change', () => {
  paintSessionTitle();
});
// 一拍：重取信封 → 还在跑就只刷这张气泡（整份重绘会抹掉阅读位置，长会话还很贵）；
// 已经跑完就把服务端刚落盘的正文整份换上来，临时气泡随之消失。
// missed：左栏说有一轮做完了、这里还没有它（推送断过，没看见它在跑）：读回来的那份多了就换上。平时不这么换：屏上可能还留着没存的那一句说明。
async function refreshLiveTurn(missed = false) {
  // A push for the previous session must not invalidate the user's in-flight selection read.
  // Coalesce it into one refresh after that selection settles; instance changes still invalidate it.
  if (sessionOpenPending === sessionOpenSeq) { sessionOpenRefreshPending = true; return; }
  const id = state.currentSession?.id || '';
  if (!id) { syncLivePolling(); return; }
  let res = null;
  const executionRead = ++sessionExecutionReadSeq;
  // 条件 GET:这一拍每 3 s(直播回合、推送断开时)/ 每条 thread.live·thread.state 推送各来一发,服务端每次装载整份会话。
  // 带 If-None-Match:没变就是 304,net.js 回上一次那份解析结果(res.notModified === true),下面照常吃信封。
  // ?view=live:回合还在跑时服务端只回在跑部分(不带历史);回合已收尾就回整份会话,下面「换上来」那一支正好用它。
  try { res = await (typeof api.conditional === 'function' ? api.conditional : api)(`/api/sessions/${encodeURIComponent(id)}?view=live`); } catch { res = null; }
  if (executionRead !== sessionExecutionReadSeq || !res || !res.ok || res.session?.id !== id || state.currentSession?.id !== id) { syncLivePolling(); return; }
  const wasLive = liveTurnRuns(), wasThere = liveTurnVisible();
  // This read can supersede a rollback transcript even when the turn number stays the same.
  const refreshSide = rollbackPendingId === id || cutTurns.pending(id);
  if (rememberDisplayTitle(state.displayTitles, id, res.displayTitle)) paintSessionTitle();
  captureLiveTurn(id, res, executionRead); if (isNextLook() && takeProgress(state.currentSession, res.progress || res.session)) paintProgress();
  if (liveTurnRuns()) {
    if (!follow.pending(id) && !paintLiveTurnCard()) renderCurrentSession(); // 气泡不在 DOM 上（刚切回来）才重绘一次；马上要逐字看着它的（follow）先不画
  } else if (!liveTurnEnding() && (wasLive || wasThere && !liveTurnVisible() || refreshSide || missed && roundsHeld(res.session, res.resumable) > roundsHeld(state.currentSession, state.resumable)) && !state.streaming && !activeTurns.has(id)) {   // 回合完了读一次；代理也都完了再读一次（「上次没做完」、记忆卡、第一次没读到的）
    // 要把整份会话换上来的这一支必须拿【刚读的】那份:304 回的 res.session 是上一拍的旧引用(期间可能被本地改过/换过),
    // 与信封无关,信封才是 304 保证「没变」的那部分。所以撞上 304 就无条件重读一发;轻量信封(view:'live')里没有会话本身,同理。
    if (res.notModified || res.view === 'live') {
      try { res = await api(`/api/sessions/${encodeURIComponent(id)}?view=transcript`); } catch { res = null; }
      if (executionRead !== sessionExecutionReadSeq || !res || !res.ok || res.session?.id !== id || state.currentSession?.id !== id || state.streaming || activeTurns.has(id)) { syncLivePolling(); return; }
    }
    state.currentSession = res.session; rememberMessagesStamp(res.session.messages, res.messagesStamp);
    rememberDisplayTitle(state.displayTitles, id, res.displayTitle);
    state.resumable = res.resumable || null;
    if (refreshSide) {
      rollbackPendingId = '';
      try { refreshToolPane(true); } catch { /* Keep the saved answer visible if a tab fails. */ }
    }
    liveTurnCardEls = null; cutTurns.read(state.currentSession);
    renderCurrentSession(); if (missed) renderSessions({ refresh: false });   // the list looks whether it has been seen now
    renderResumeBanner();
  }
  syncLivePolling();
}
// 屏上那张还是它的（整份重画时）：接着用，内容当场跟上。
function standingLiveTurnCard(sessionId) {
  const els = liveTurnCardEls;
  return els?.row.isConnected && els.row.dataset.turnOf === sessionId && els.locale === getLocale() && paintLiveTurnCard({ mounted: false }) ? els.row : null;
}
function buildLiveTurnCard() {
  const { row, main } = messageShell('assistant', undefined, currentEngineMeta());
  row.classList.add('live-turn');
  row.dataset.live = '1'; row.dataset.turnOf = state.currentSession?.id || '';
  // 117o-A7：截断提示。服务端砍的是【头部】（用户要看的是它现在在说什么），所以这句话在最上面。
  const cut = el('div', 'live-turn-truncated');
  row.drawn = { whole: false, locale: getLocale() }; row.turnSeq = liveTurnNarrative?.turnSeq ?? state.currentSession?.turnSeq;
  const narrative = el('div', 'live-turn-narrative');
  // 没有片段的引擎仍用纯文本。
  const body = el('div', 'live-turn-body');
  const tool = el('div', 'live-turn-tool');
  main.append(cut, narrative, body, tool);
  liveTurnCardEls = { row, cut, narrative, body, tool, locale: getLocale() };
  // 117m-A6（审查报回 P2）：这一刻 row 还没被 append 进文档，isConnected 恒为 false。
  // 不带 mounted 地调会被那道守卫直接退回去，于是首帧正文区一片空白（连空态文案都没有），
  // 要等 3 秒后下一拍才自愈。首次填内容明确告诉它「现在还没挂上去」。
  paintLiveTurnCard({ mounted: false });
  return row;
}
// 就地把手上这份活文本写进气泡。返回 false = 气泡不在 DOM 上（调用方据此决定要不要重绘）。
function paintLiveTurnCard(opts) {
  const els = liveTurnCardEls;
  if (!els || liveTurnNarrative?.turnSeq != null && liveTurnNarrative.turnSeq !== els.row.turnSeq) return false;
  // mounted:false = 调用方自己知道气泡还没挂上去（刚造出来），跳过这道守卫。
  // 守卫本身不能去：它是「气泡被整份重绘换掉了」的判据，返回 false 让调用方去重绘。
  if (!(opts && opts.mounted === false) && !els.row.isConnected) return false;
  // 同一拍也会改动截断提示和纯文本，整张卡一起保留阅读位置。
  const box = els.row.isConnected ? $('messages') : null;
  const scroll = box ? captureScrollAnchor(box, followsEnd()) : null;
  const turn = liveTurnNarrative, segments = Array.isArray(turn?.segments) ? turn.segments.filter(Boolean) : [];
  if (box) keepPlace();
  const narrated = segments.length > 0 && renderRunningTurn(els.narrative, { role: 'assistant', ...currentEngineMeta(), segments, toolCalls: turn.toolCalls }, keepPlace);
  const show = (node, text, hidden = false) => {
    const was = node.textContent;
    if (was !== text) { if (was && text.startsWith(was)) node.append(text.slice(was.length)); else node.textContent = text; }
    node.hidden = hidden || !text;
  };
  els.narrative.hidden = !narrated;
  if (!narrated) els.narrative.replaceChildren();
  show(els.cut, narrated && turn.truncated ? t('chat.liveTurn.truncated') : '');
  const tail = liveTurnTail, full = tail?.full, last = Array.isArray(tail?.tools) && tail.tools.at(-1);
  show(els.body, full ? (tail.truncated ? `…${full}` : String(full)) : liveTurnEmpty(), narrated);
  els.body.classList.toggle('is-empty', !full);
  show(els.tool, last?.name ? `${liveTurnUsing()}${last.name}${last.status === 'running' ? '' : ' ✓'}` : '', narrated);
  // 这张气泡没有 data-message-key，keyed 那条路找不到自己的锚点，会落到「在底部就贴底 / 不在底部
  // 就按数值 scrollTop 复位」两条兜底 —— 本场景（内容只在页尾长出来）够用。
  if (box) restoreScrollAnchor(box, scroll);
  // 正文是在文档外画好再换上来的,代码块走的是懒高亮(IntersectionObserver 回调晚于这一帧的绘制);
  // 布局刚被 restoreScrollAnchor 算过,把视口附近的当场高亮,免得每次重画都闪一帧没着色的代码(审查轮)。
  if (box) highlightIn(els.row, { nearView: true });
  return true;
}
// 线程头的名字只在这一处写：与左栏、管家抽屉同一个 threadShownTitle（见 thread-facts.js sessionHeadTitle）。
// 121-K8（§13.7 ⑤）：未命名线程的回落不再是 navigation.workbench「工作台」——那是视角名，印在线程标题上等于说「这条线程叫工作台」。
function paintSessionTitle(session = state.currentSession) {
  const node = $('sessionTitle');
  if (!node) return;
  const opening = state.openingThread; if (opening && opening.id !== state.currentSession?.id) session = opening.row;
  const shown = sessionHeadTitle(state.displayTitles, session, t(newTaskOpen() && !session ? 'rail.newOne' : 'session.untitled'));   // 没有线程（刚删掉）时也回到「未命名线程」，不留着上一条的名字
  if (node.textContent !== shown) node.textContent = shown;
  node.title = session ? shown : ''; const id = String(state.currentSession?.id || ''); if (node.dataset && node.dataset.threadId !== id) node.dataset.threadId = id;
}
let mountedTail = null;
function renderCurrentSession({ fromTop = false, resetWindow = false } = {}) {
  const session = state.currentSession;
  state.shownUsage = null;
  if (!session && state.resumable) { state.resumable = null; renderResumeBanner(); }   // 「上次任务未完成 · 接着做」说的是刚删掉的那条
  paintSessionTitle(session); // 121-K8（§13.7 ⑤）：未命名线程的回落不再是 navigation.workbench「工作台」——那是视角名，印在线程标题上等于说「这条线程叫工作台」
  paintSessionMeta($('sessionMeta'), session); headSeen();
  renderWorkspacePicker(); // v0.9-S3 (C3): keep the top-bar picker in sync with this session's cwd
  updateSkillBadge(); // v1 技能体系: 会话切换时刷新 composer 技能徽标(已启用技能数)
  renderStepBar(session && session.todos); // v0.8-S3: show the task-list bar if this session has todos
  renderMissionBar(session && session.mission); // 第26波b: 会话切换时刷新账本进度条(无账本→隐藏)
  loadAutonomyGrants(); // 第27波: 会话切换时拉取活动授权书(无授权→隐藏抽屉)
  const box = $('messages'), following = !fromTop && followsEnd();
  const anchor = fromTop ? { scrollTop: 0 } : captureScrollAnchor(box, following);
  const previousLive = box.getAttribute('aria-live') || 'polite';
  box.setAttribute('aria-live', 'off'); // static reconciliation must not make a screen reader replay history
  box.setAttribute('aria-busy', 'true');
  const settleLog = () => {
    presentTranscript(box);
    box.setAttribute('aria-busy', 'false');
    queueMicrotask(() => box.setAttribute('aria-live', previousLive === 'off' ? 'polite' : previousLive));
  };
  const liveForSession = session ? activeTurns.get(session.id) || cutTurns.shell(session) : null;
  // 117m-A5：一条【别处起的】回合可能一条落盘消息都没有（管家新建线程 → 交办书还没写完就开跑），
  // 那时也不能落空态 —— 空态会把「它正在跑」这张气泡整个吞掉。
  if (!session || (!session.messages?.length && !liveForSession && !liveTurnRuns())) {
    mountedTail = null;
    box.replaceChildren(buildEmptyState());
    releaseSticky(); box.scrollTop = 0;   // 起始页从头看起；「跟着最新一条」只属于有消息的线程（修前新线程一开就停在任务卡中间）
    settleLog();
    renderContextMeter(null);
    return;
  }
  // A growing answer can move the tail past the scroll anchor. Keep the mounted tail until following resumes.
  const msgs = Array.isArray(session.messages) ? session.messages : [];
  let tailStart = windowStartFor(msgs);
  if (!resetWindow && !following && mountedTail && mountedTail.id === session.id) tailStart = Math.min(tailStart, mountedTail.start);
  mountedTail = msgs.length ? { id: session.id, start: tailStart } : null;
  const history = state.searchMessageWindow?.sessionId === session.id && state.searchMessageWindow.start < tailStart
    ? state.searchMessageWindow : null;
  const start = history ? history.start : tailStart;
  const gap = history && history.end < tailStart ? { start: history.end, end: tailStart } : null;
  // When windowed (start > 0), prepend a「加载更早的 N 条」button that reveals MSG_WINDOW_STEP more per click
  // (repeatable to full). It sits above the first rendered message so earlier turns become reachable — this
  // is what keeps rewind/checkpoint targets on off-screen messages recoverable (click up until they render).
  const heirs = createTranscriptRows(box, session, renderStaticMessage, { running: liveTurnRuns() }), nodes = [];
  if (heirs.any && !fromTop) keepPlace();
  if (start > 0) nodes.push(buildLoadEarlierButton(start, history));
  // EC-D 56/56b: 插话已作为 segment 内嵌在助手回合 narrative 内时,跳过其独立 user 行防重复。
  //   ① 活动 live turn(已内嵌 live;turn 结束 activeTurns.delete 后 liveForSession 空 -> 此条失效);
  //   ② 助手回合 segments 已含 steer 段(刷新后静态内嵌,56b)-> 跳过独立行。
  //   旧会话(无 steer segment)不命中 ② -> 仍按独立行渲染(向后兼容)。steered 行恒在助手回合之前(push 顺序),
  //   故 steered 行在窗口内(i>=start)时其助手回合必也在窗口内(j>i>=start),跳过不会丢内容。
  const visibleEntries = visibleSessionMessageEntries(msgs, start, {
    activeTurnSeq: session.turnSeq,
    hasLiveTurn: Boolean(liveForSession),
    liveFrom: liveForSession ? (Number(liveForSession.initialTurnSeq) || 0) + 1 : 0,   // 这几回合由实时壳画，存下来的那份先不画
    gap,
  });
  let gapButton = gap && buildSearchHistoryGap(history, gap.end - gap.start);
  for (const { message: m, index: i } of visibleEntries) {
    if (gapButton && i >= gap.end) { nodes.push(gapButton); gapButton = null; }
    const row = heirs.draw(m, i);
    // 132a（53 号文 §1.2）：委托书线程的【第一条】消息 —— 气泡正文只印用户原话，管家补充收进一个折叠块（见 decorateCommissionedFirstMessage）。
    // 行是按 renderSignature 复用的，所以这一步必须幂等；改的是显示层，消息本身一个字没动。
    decorateCommissionedFirstMessage(row, m, i, session);
    nodes.push(row);
  }
  if (gapButton) nodes.push(gapButton);
  const optimisticPersisted = activeTurnUserIsPersisted(msgs, liveForSession);
  if (liveForSession?.optimisticUserRow && !optimisticPersisted) nodes.push(liveForSession.optimisticUserRow);
  // Locale/config refreshes may legitimately call this while the current turn is streaming. Keep its live
  // keyed shell attached instead of reproducing the old "innerHTML clears the answer in progress" failure.
  const activeRow = liveForSession?.live?.narrative?.closest('.message');
  if (activeRow && activeRow.isConnected) nodes.push(activeRow);
  // 117m-A5：在途回合的临时气泡挂在会话末尾。它不是消息，上面那一圈窗口化／签名复用逻辑一个字没改，
  // state.currentSession.messages 也一个字没多 —— 回合结束后 liveTurnRuns() 转假，它就自己不见了。
  if (liveTurnRuns() && !follow.pending(session.id)) nodes.push(standingLiveTurnCard(session.id) || buildLiveTurnCard());
  else liveTurnCardEls = null;
  heirs.put(nodes);
  settleLog();
  restoreScrollAnchor(box, anchor || { atBottom: true });
  // 新建的行在文档外画好、刚挂上:布局已被 restoreScrollAnchor 算过,视口附近的代码块当场高亮(懒高亮的回调晚一帧,会闪一下)。
  highlightIn(box, { nearView: true });
  renderContextMeter(latestUsage(session));
  // 不只在 openSession 回放：开机语言随后切换、外部回合收尾或离开视角后返回，都会重建消息行。
  // 候选仍在服务端 pending 时，重画完也要把卡恢复；同一 proposalId 已在页面上时恢复器会去重。
  // 自己或别处的回合仍在跑时不画，等最终正文落到这个渲染入口再恢复。
  if (session.id && !activeTurns.has(session.id) && !state.streaming && !liveTurnRuns()) {
    Promise.resolve(restoreMemoryProposalCard(session.id)).catch(() => {});
  }
}
// v1.0-S7 (perf): the「加载更早」control. Shows how many earlier messages are hidden; clicking reveals MSG_WINDOW_STEP more
// (or all remaining, whichever is smaller) by moving the window cursor up and re-rendering, and shows them from their start.
function buildLoadEarlierButton(start, history) {
  const wrap = el('div', 'load-earlier-wrap');
  const step = Math.min(MSG_WINDOW_STEP, start);
  const btn = el('button', 'load-earlier', t('chat.loadEarlier', { count: step, remaining: start }));
  btn.type = 'button';
  // 回合在跑时也行：重画会留着正在说的那一张（activeRow）。先松开「跟着最新一条」，不然下一个字一到又被拉回底部。
  btn.onclick = () => {
    releaseSticky(); if (history) history.start = start - step;
    else state.msgWindowStart = start - step;
    renderCurrentSession({ fromTop: true });
  };
  wrap.appendChild(btn);
  // 「展开全部」— one-click full expand (also the reachable path exercising expandMessageWindowFully, the
  // designated fallback for any future jump-to-message/search flow that must reach an off-screen message).
  const all = el('button', 'load-earlier load-all', t('chat.expandAll'));
  all.type = 'button';
  all.onclick = () => { releaseSticky(); expandMessageWindowFully(); };
  wrap.appendChild(all);
  return wrap;
}
// Keep the live tail mounted alongside an old search hit. Open the intervening history a page at a time.
function buildSearchHistoryGap(history, remaining) {
  const wrap = el('div', 'load-earlier-wrap'), step = Math.min(MSG_WINDOW_STEP, remaining);
  const more = el('button', 'load-earlier', t('chat.loadNewer', { count: step, remaining }));
  more.type = 'button';
  more.onclick = () => {
    if (state.searchMessageWindow !== history || state.currentSession?.id !== history.sessionId) return;
    const preceding = wrap.previousElementSibling;
    const bottom = preceding?.getBoundingClientRect().bottom;
    history.end += step;
    renderCurrentSession();
    if (preceding?.isConnected) $('messages').scrollTop += preceding.getBoundingClientRect().bottom - bottom;
  };
  const latest = el('button', 'load-earlier', t('chat.jumpLatest'));
  latest.type = 'button';
  latest.onclick = () => {
    if (state.searchMessageWindow !== history || state.currentSession?.id !== history.sessionId) return;
    state.searchMessageWindow = null;
    renderCurrentSession({ resetWindow: true });
    scrollMessagesToBottom();
  };
  wrap.append(more, latest);
  return wrap;
}
// v1.0-S7 (perf): fully expand the window (render every message). Used as the fallback for jump-to-message /
// search flows so a target on an off-screen message is guaranteed reachable. Idempotent; re-renders once.
function expandMessageWindowFully() {
  state.msgWindowStart = 0;
  state.searchMessageWindow = null;
  renderCurrentSession({ fromTop: true });
}
// v1.0-S3 (A): 首跑引导触发条件 —— 会话列表为空 && config.recentWorkspaces 为空数组。纯派生状态，无持久化
// 标记；一旦选了文件夹（recentWorkspaces 非空）或建了会话，条件不再满足，自动回到常规空状态。
function isFirstRun() {
  const noSessions = !(state.sessions && state.sessions.length);
  const rw = state.config && state.config.recentWorkspaces;
  const noWorkspaces = !(Array.isArray(rw) && rw.length);
  return noSessions && noWorkspaces;
}
// v1.0-S3 (A3): 从 state 派生「AI 引擎是否就绪」。就绪来源二选一：所选 Agent CLI 被检出/已配置路径，或已配置任一 provider。
// 返回 { ready, name } —— name 是就绪引擎的人话名（供绿点行显示）。做成小函数，不嵌进模板。
function engineReadiness() {
  const cli = agentCliMeta(offeredAgentCli(state.config?.agentCliType)), nobody = modelStateOf(state.currentSession, state.config) !== 'ready';
  const cliReady = !nobody && !!(state.config?.[cli.pathKey] || state.status?.[cli.detectedKey]);
  const cliLabel = cli.label;
  const providers = chatProviders(state.config);   // 「已经有对话引擎了吗」:自动接入的本地语音识别不算
  const providerReady = providers.length > 0;
  if (isProviderMode()) {
    const p = activeProviderObj();
    if (p) return { ready: true, name: serviceName(providers, p) };
  }
  if (cliReady) return { ready: true, name: cliLabel };
  if (providerReady && !nobody) { const p = providers[0]; return { ready: true, name: (p && serviceName(providers, p)) || t('onboarding.engine.providerFallback') }; }
  return { ready: false, name: '' };
}
// v1.0-S3 (A2): 大拖放引导区 —— 点击走既有 pickWorkspace()；拖拽走既有的 shell 级 drop 处理（v0.9-S3 已实现，
// 这里只把心智可视化，不重做 drop 逻辑）。hover/dragover 用 --accent 描边 + --accent-soft 底（同 dropHint 心智）。
function buildOnboardDropZone() {
  const zone = el('button', 'onboard-drop');
  zone.type = 'button';
  zone.appendChild(el('div', 'onboard-drop-icon', '📁'));
  zone.appendChild(el('div', 'onboard-drop-title', t('onboarding.drop.title')));
  zone.appendChild(el('div', 'onboard-drop-sub', t('onboarding.drop.description')));
  // v1.0.2 (G6): 引导区「点击选择」保持一键直开原生选择器(不弹粘贴 popover —— 引导区语义即「点击选择」)。
  zone.onclick = () => pickWorkspaceNative();
  // dragover 视觉反馈：加 .dragging 类（CSS 用 --accent 描边 + --accent-soft 底）。真正的落盘解析仍由 shell
  // 级 drop 监听器处理——这里 preventDefault 让浏览器允许 drop 冒泡到 shell。
  zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('dragging'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('dragging'));
  zone.addEventListener('drop', () => zone.classList.remove('dragging'));
  return zone;
}
// v1.0-S3 (A3): 引擎状态一眼判断卡。就绪 → 绿点 + 「AI 引擎已就绪：<引擎名>」；不可用 → 暖提示卡 + 「去设置」
// 按钮（打开设置 modal 的 Providers 页签）。
function buildOnboardEngine() {
  const r = engineReadiness();
  if (r.ready) {
    const line = el('div', 'onboard-engine ready');
    line.appendChild(el('span', 'onboard-eng-dot'));
    line.appendChild(el('span', '', t('onboarding.engine.readyWithName', { name: r.name })));
    return line;
  }
  // v1.0.2 (F6a):无可用引擎时 —— API 引擎优先。主卡片推荐配 API Key(DeepSeek 注册即得免费额度),
  // 「去配置」直达设置 Providers 页签;Claude CLI 收进折叠的次要入口(details),不再与 API 并列抢注意力。
  if (agentCliState(state.config, state.status, state.config?.agentCliType) === 'searching') return el('div', 'onboard-engine', t('status.agentCliSearching', { engine: agentCliMeta(offeredAgentCli(state.config?.agentCliType)).label }));
  const card = el('div', 'onboard-engine warn');
  card.appendChild(el('div', 'onboard-eng-warn-title', t('onboarding.engine.configureKey.title')));
  card.appendChild(el('div', 'onboard-eng-sub', t('onboarding.engine.configureKey.description')));
  const btn = el('button', 'primary', t('onboarding.engine.configureKey.action'));
  btn.type = 'button';
  btn.onclick = () => { openModal('settingsModal'); switchSettingsTab('providers'); };
  card.appendChild(btn);
  // 次要入口:我有 Claude CLI（折叠）。展开后给一个直达 Claude CLI 设置页签的链接式按钮。
  const adv = document.createElement('details'); adv.className = 'onboard-eng-adv';
  const sum = document.createElement('summary'); sum.textContent = t('onboarding.engine.advancedClaude');
  adv.appendChild(sum);
  const advBtn = el('button', 'ghost onboard-eng-adv-btn', t('onboarding.engine.configureClaude'));
  advBtn.type = 'button';
  advBtn.onclick = () => { openModal('settingsModal'); switchSettingsTab('claude', true); };
  adv.appendChild(advBtn);
  if (agentCliShown(state.config)) card.appendChild(adv);
  return card;
}
// 118b: 体检摘要红点。没有任何待办时返回 null -- 一个恒亮的「一切正常」徽标只会变成噪音,用户很快
// 就不再看它;只有真有事时才出现,出现就是可点的真动作(直接打开体检页,不是提示用户「去设置里找找」)。
function buildHealthSummaryChip() {
  const summary = healthSummaryText((state.status && state.status.health) || [], t);
  if (!summary) return null;
  const chip = el('button', `health-summary-chip tone-${summary.tone}`);
  chip.type = 'button';
  chip.append(el('span', 'health-summary-dot', '●'), el('span', 'health-summary-text', summary.text));
  chip.append(el('span', 'health-summary-go', t('health.summary.open')));
  chip.onclick = () => { openModal('settingsModal'); switchSettingsTab('doctor', true); };
  return chip;
}
// 空状态、首跑与开页时的如意标。图形与 index.html 静态版同源（js/brand-mark.js 与那一份都由 dev-harness/brand-generate.js 写入）。
function buildRuyiLogo() {
  const svg = buildRuyiMark(48, 'var(--brand-qh)');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', t('brand.name'));
  const box = el('div', 'empty-logo'); box.setAttribute('aria-hidden', 'true'); box.appendChild(svg);
  return box;
}
function buildEmptyState() {
  // 配置还没到：不能拿空配置当「还没设置过」—— 修前每次打开都先闪一屏「第一步…去配置 API Key」再换掉。
  if (!state.status) {
    const opening = el('div', 'empty-state is-opening');
    opening.append(buildRuyiLogo(), el('p', 'muted', t('common.loading')));
    return opening;
  }
  // v1.0-S3 (A): 首跑引导变体 —— 会话空 && 无最近工作区时渲染，否则走常规空状态。
  // 引导走完了就不再说「第一步」：还没开过线程也直接给平常的起始页。
  if (isFirstRun() && !state.config?.onboarding?.completedAt) return buildFirstRunState();
  if (isNextLook()) return freshPage({ state, first: buildEmptyCTA, choose: setWorkspace, ready: () => $('skillBtn')?.click(), open: id => openSession(id).catch(error => { toast(apiErrText(error), 'err'); void refreshSessions(); }) });
  const wrap = el('div', 'empty-state');
  wrap.append(buildRuyiLogo(), el('h2', '', t('emptyState.title')));
  // Engine line: "当前引擎：{engineLabel} · {model}" with a colored engine dot.
  const meta = currentEngineMeta();
  const vis = engineVisual(meta);
  const engLine = el('div', 'empty-engine');
  const dot = el('span', 'empty-eng-dot'); dot.style.background = vis.colorVar;
  engLine.append(dot, engineInWords({ ...meta, model: currentModelId() }, engineLabel()));
  wrap.appendChild(engLine);
  const folder = fileBasename(state.currentSession?.cwd || state.config?.defaultWorkspace || '');
  wrap.appendChild(el('p', '', folder ? t('emptyState.descriptionIn', { folder }) : t('emptyState.description')));
  // Conditional CTA (at most one). Claude + CLI not detected -> set path; provider + no key -> fill key.
  const cta = buildEmptyCTA();
  if (cta) wrap.appendChild(cta);
  // v0.9-S2 (C2): playbook card grid. In simple mode the cards are the primary entry (starters区 hidden by
  // [data-ui-mode]); pro mode keeps both. Unavailable cards render greyed + a one-line reason (never hidden).
  const pbSection = buildPlaybookSection();
  if (pbSection) wrap.appendChild(pbSection);
  return wrap;
}
// v1.0-S3 (A): 首跑引导变体。自上而下：如意标（buildRuyiLogo，与 index.html 静态版同参）；大拖放引导区；
// 引擎状态一眼判断；任务卡（既有 playbook 首页渲染，保留在引导变体下方，不动其逻辑）。DOM 全走
// createElement/textContent（禁 innerHTML）。
function buildFirstRunState() {
  const wrap = el('div', 'empty-state onboard');
  wrap.append(buildRuyiLogo(), el('h2', '', t('onboarding.title')));
  wrap.appendChild(el('p', '', t('onboarding.description')));
  // 118a: 首跑卡的主行动是走一遍向导(语言/引擎/密钥/文件夹/安全档/试跑),拖放区与引擎卡留作老手直达路径。
  const guideBtn = el('button', 'primary onboard-start-guide', t('onboarding.wizard.start'));
  guideBtn.type = 'button';
  guideBtn.onclick = () => openOnboardingWizard();
  wrap.appendChild(guideBtn);
  if (shouldShowOnboarding(state.config, state.sessions)) wrap.appendChild(el('p', 'onboard-start-hint muted', t('onboarding.wizard.startHint')));
  // 118b: 体检摘要红点。首跑用户根本不知道设置里藏着一页体检,所以把「有几项要处理」直接摆在首屏,
  // 一点就打开体检页(force=true:体检本来就在简易模式白名单里,这里只是不让页签收敛把人弹回基础页)。
  const healthSummary = buildHealthSummaryChip();
  if (healthSummary) wrap.appendChild(healthSummary);
  wrap.appendChild(buildOnboardDropZone());
  wrap.appendChild(buildOnboardEngine());
  // 任务卡（既有 playbook 首页渲染，不动其逻辑）。
  const pbSection = buildPlaybookSection();
  if (pbSection) wrap.appendChild(pbSection);
  return wrap;
}

/* ---------------- v0.9-S2: Playbooks (§7.8 / §4 C2) ---------------- */
// Fetch the playbook list (built-in ∪ user, each with availability) into state, then re-render the empty
// state if it's currently showing. Best-effort — a failure leaves the cards absent, never throws to boot.
// 3.1:清单路由不再等冷能力探测 —— 开机先拿到卡片,能力还没定的卡是「未知」(不灰)。回包带 capabilitiesPending:true 时
// 隔一会儿再取一次,定了就停;有界(PLAYBOOK_PENDING_RETRY_MS 那几拍,合计约 30 s):桌面组件真起不来时探针自己会落定成
// 「需要配置」,不靠前端无限轮询。显式刷新(保存 / 删除之后)重置这一串;后发先至的旧回包不覆盖新的。
const PLAYBOOK_PENDING_RETRY_MS = Object.freeze([2000, 2000, 3000, 4000, 5000, 6000, 8000]);
let playbookLoadSeq = 0;
let playbookRetryTimer = null;
let playbookRetryAttempt = 0;
let playbooksPending = false;   // 最近一份清单的能力矩阵还没定:未知的卡说「正在检测」
async function refreshPlaybooks() {
  if (playbookRetryTimer) { clearTimeout(playbookRetryTimer); playbookRetryTimer = null; }
  playbookRetryAttempt = 0;
  return loadPlaybooks(false);
}
async function loadPlaybooks(isRetry) {
  const seq = ++playbookLoadSeq;
  let playbooks = null, pending = false;
  try { const r = await api('/api/playbooks'); playbooks = (r && r.playbooks) || []; pending = !!(r && r.capabilitiesPending); }
  catch { playbooks = isRetry ? null : []; pending = isRetry; }   // 重取失败:留着手上那份卡,照常排下一拍
  if (seq !== playbookLoadSeq) return;
  const before = isRetry ? JSON.stringify([state.playbooks, playbooksPending]) : '';
  if (playbooks) { state.playbooks = playbooks; playbooksPending = pending; }
  if (pending && playbookRetryAttempt < PLAYBOOK_PENDING_RETRY_MS.length) {
    playbookRetryTimer = setTimeout(() => { playbookRetryTimer = null; void loadPlaybooks(true); }, PLAYBOOK_PENDING_RETRY_MS[playbookRetryAttempt++]);
  } else if (pending) playbooksPending = false;   // 预算用完:不再说「正在检测」,未知的卡回到「状态未知」
  // If the empty state is on screen, refresh it so the freshly-loaded cards appear.
  const box = $('messages');
  if (!(box && box.querySelector('.empty-state') && (!state.currentSession || !(state.currentSession.messages || []).length))) return;
  if (!isRetry) { box.innerHTML = ''; box.appendChild(buildEmptyState()); return; }
  // 重取:卡片没变就不动 DOM;变了只换任务卡那一段(首屏其余部分与焦点不跟着重建)。
  if (JSON.stringify([state.playbooks, playbooksPending]) === before) return;
  const wrap = box.querySelector('.empty-state');
  if (redrawFresh()) return;
  const old = wrap.querySelector('.pb-section');
  const next = buildPlaybookSection();
  if (old && next) { old.parentNode.insertBefore(next, old); old.remove(); }
  else if (old) old.remove();
  else if (next) wrap.appendChild(next);
}
// Build the playbook card grid section, filtered by the current uiMode (a card's uiMode:'simple'|'pro'|'both'
// gates where it shows). Returns null when there are no cards to show. XSS discipline: all playbook text goes
// through el()/textContent — never innerHTML.
const PLAYBOOK_FIRST_SCREEN = 6;
let playbooksExpanded = false;
function buildPlaybookSection() {
  const mode = document.documentElement.getAttribute('data-ui-mode') === 'simple' ? 'simple' : 'pro';
  const cards = (state.playbooks || []).filter(pb => pb && (document.documentElement.getAttribute('data-look') === 'next' || pb.uiMode === 'both' || pb.uiMode === mode || !pb.uiMode));
  if (!cards.length) return null;
  const sec = el('div', 'pb-section');
  sec.appendChild(el('div', 'pb-section-title', t('skills.group.playbooks')));
  const grid = el('div', 'pb-grid');
  // 体验走查 #19：用不了（需要配置／离线）的卡不隐藏（C2：给一行原因），但排到能用的后面 —— 首屏留给点了就能跑的。
  const ordered = [...cards.filter(pb => pb.available !== false), ...cards.filter(pb => pb.available === false)];
  // 首屏只摆前六张能用的，其余（含要先配置的）收在「更多」后面：起始页是给人开口用的，不是目录。
  const shown = Math.min(PLAYBOOK_FIRST_SCREEN, ordered.filter(pb => pb.available !== false).length || PLAYBOOK_FIRST_SCREEN);
  ordered.forEach((pb, index) => { const card = buildPlaybookCard(pb); if (index >= shown) card.classList.add('pb-card-more'); grid.appendChild(card); });
  sec.appendChild(grid);
  const extra = ordered.length - shown;
  if (extra > 0) {
    grid.classList.toggle('is-short', !playbooksExpanded);
    const more = el('button', 'pb-more', t(playbooksExpanded ? 'emptyState.fewerTasks' : 'emptyState.moreTasks', { count: extra }));
    more.type = 'button';
    more.setAttribute('aria-expanded', String(playbooksExpanded));
    more.onclick = () => {
      playbooksExpanded = !playbooksExpanded;
      grid.classList.toggle('is-short', !playbooksExpanded);
      more.setAttribute('aria-expanded', String(playbooksExpanded));
      more.textContent = t(playbooksExpanded ? 'emptyState.fewerTasks' : 'emptyState.moreTasks', { count: extra });
    };
    sec.appendChild(more);
  }
  return sec;
}
// A single playbook card. Available → clickable (opens the input form modal). Unavailable → greyed +
// a one-line reason (C2: 不隐藏,给一行原因), not clickable.
function buildPlaybookCard(pb) {
  const available = pb.available !== false;
  const card = el(available ? 'button' : 'div', 'pb-card' + (available ? '' : ' unavailable'));
  const head = el('div', 'pb-card-head');
  head.append(el('span', 'pb-card-icon', pb.icon || '📄'), el('span', 'pb-card-title', playbookDisplayName(pb)));
  card.appendChild(head);
  const description = playbookDisplayDescription(pb);
  if (description) card.appendChild(el('div', 'pb-card-desc', description));
  // 127-⑧:未知/需配置/离线降级一句话(可用 → 不建节点);离线那句已含原因,不再叠 ⛔ 原因行。
  // 3.1:能力矩阵还没定(开机探测在飞、桌面组件还在起)时,未知的卡说「正在检测」—— 中性的过渡态,不是坏了。
  const statusText = pb.status === 'unknown' && playbooksPending ? t('skills.status.checking') : playbookStatusText(pb);
  if (statusText) card.appendChild(el('div', 'muted pb-card-status', statusText)).dataset.status = pb.status || 'unknown';
  if (!available && !(statusText && pb.status === 'unavailable')) card.appendChild(el('div', 'pb-card-reason', playbookDisplayUnavailableReason(pb) || t('skills.unavailable')));
  if (available) card.onclick = () => openPlaybookModal(pb);
  return card;
}
// Open the input form modal for a playbook. Renders one field per input (folder type = textbox + a hint that
// visual选择 arrives in v0.9-S3). On confirm, assemble the prompt by substituting {key} placeholders and
// call sendPrompt. XSS-safe: labels/hints via el()/textContent.
function openPlaybookModal(pb) {
  const body = el('div', 'pb-form');
  if (pb.reuse) {
    body.append(el('p', 'pb-form-desc', t('playbook.reuse.unverified')));
    const list = el('ol', 'pb-guide-text'); for (const check of pb.reuse.checks) list.append(el('li', '', check)); body.append(list);
  }
  const description = playbookDisplayDescription(pb);
  if (description) body.appendChild(el('p', 'pb-form-desc', description));
  const fields = new Map(); // key -> input element
  for (const inp of (pb.inputs || [])) {
    const field = el('div', 'pb-field');
    field.appendChild(el('label', 'pb-field-label', playbookInputLabel(pb, inp) + (inp.required ? ' *' : '')));
    const ta = el('textarea', 'pb-field-input');
    if (inp.required) ta.setAttribute('aria-required', 'true');
    ta.rows = (inp.type === 'text') ? 3 : 1;
    ta.placeholder = inp.type === 'folder' ? t('skills.playbook.folderPlaceholder') : (inp.type === 'file' ? t('skills.playbook.filePlaceholder') : '');
    // v0.9-S3 (C3): folder inputs get a 📁 button that pops the native picker and fills the field.
    if (inp.type === 'folder') {
      const row = el('div', 'pb-field-folder');
      const pick = el('button', 'file-label pb-pick', t('skills.playbook.pickFolder'));
      pick.onclick = async () => {
        let r;
        // 3.0 收口:框里已经有一个绝对路径就从它打开(服务端只认本机盘符绝对路径,别的忽略)。
        try { r = await api('/api/pick-folder', { method: 'POST', body: JSON.stringify({ initialDir: String(ta.value || '').trim() }) }); }
        catch (e) { toast(t('skills.playbook.pickerError', { reason: apiErrText(e) }), 'err'); return; }
        if (r && r.ok && r.path) { ta.value = r.path; }
        else if (r && !r.ok) toast(t('skills.playbook.pickerUnavailable', { reason: apiErrText(r.error) || t('common.unknown') }), 'err');
      };
      row.append(ta, pick);
      field.appendChild(row);
    } else {
      field.appendChild(ta);
    }
    fields.set(inp.key, ta);
    body.appendChild(field);
  }
  if (pb.promptTemplate) {
    const guide = el('details', 'pb-guide');
    guide.appendChild(el('summary', '', t('skills.playbook.viewGuide')));
    guide.appendChild(el('pre', 'pb-guide-text', pb.promptTemplate));
    body.appendChild(guide);
  }
  const foot = el('div'); foot.style.cssText = 'display:flex;gap:8px';
  const cancel = el('button', '', t('common.cancel'));
  const go = el('button', 'primary', t('skills.playbook.start'));
  if (pb.reuse) go.textContent = t('playbook.reuse.verify');
  foot.append(cancel, go);
  const modal = buildModal(playbookDisplayName(pb) || t('skills.group.playbooks'), body, foot);
  cancel.onclick = () => modal.close();
  if (pb.reuse && !pb.builtin) {
    foot.style.flexWrap = 'wrap';
    const copy = el('button', '', t('playbook.reuse.editCopy')); foot.append(copy);
    copy.onclick = async () => {
      try { const { createPlaybookReuseUi } = await import('./playbook-reuse.js'); if (!body.isConnected) return; modal.close(); createPlaybookReuseUi({ api, apiErrText, el, buildModal, t, toast, refreshPlaybooks }).edit(pb, true); }
      catch (error) { toast(apiErrText(error), 'err'); }
    };
  }
  go.onclick = () => {
    const values = {};
    for (const [key, ta] of fields) values[key] = ta.value.trim();
    // 2026-10:标了 required 的输入不许空着发出去 —— 修前清理下载、批量重命名这类卡片的文件夹留空也照发,
    // 模型只能对着一句「请清理文件夹 。」猜。其余输入照旧可以留空(留空是用户的选择)。
    const missing = (pb.inputs || []).find(inp => inp.required && !values[inp.key]);
    if (missing) {
      toast(t('skills.playbook.inputRequired', { label: playbookInputLabel(pb, missing) }), 'err');
      const ta = fields.get(missing.key); if (ta) ta.focus();
      return;
    }
    const prompt = assemblePlaybookPrompt(pb, values);
    // 走查 S-13：先判「这会儿能不能发」再关表单 —— 修前先 modal.close() 再判 streaming，当前回合还在跑时表单没了、
    // 刚填好的几段话也跟着丢了。现在被拦下时表单原样留着，等回合收尾再点「开始」。
    if (state.streaming) { toast(t('chat.waitCurrentTurn'), ''); return; }
    modal.close();
    sendPrompt(prompt);
  };
}
// Pure placeholder substitution: replace every {key} in the template with the user's value (missing values
// become an empty string). Extracted so the e2e can drive the same assembly logic deterministically. Only
// keys the playbook declares are substituted (a stray {foo} in the template is left as-is).
// 2026-10:单遍替换(与服务端 06i stewardAssemblePlaybookPrompt 逐字同义):只扫模板一遍,填进去的值不再被扫描 ——
// 修前按 key 逐个 split/join,用户在会议记录里写的「{output}」会被后一轮替换成文件名。
function assemblePlaybookPrompt(pb, values) {
  const template = String(pb.promptTemplate || '');
  const declared = new Set((pb.inputs || []).map(inp => String((inp && inp.key) || '')).filter(Boolean));
  return template.replace(/\{([^{}]+)\}/g, (whole, key) => (declared.has(key) ? ((values && values[key] != null) ? String(values[key]) : '') : whole));
}
// The single conditional call-to-action for the empty state (§4.7), or null when everything's healthy.
function buildEmptyCTA() {
  if (modelStateOf(state.currentSession, state.config) !== 'ready') return null;   // the line above the input box says what to do (model-choice.js)
  if (!isProviderMode()) {
    if (agentCliState(state.config, state.status, state.config?.agentCliType) === 'missing') {
      const b = el('button', 'primary empty-cta', t('emptyState.configureClaude'));
      b.onclick = () => { openModal('settingsModal'); switchSettingsTab('claude', true); };
      return b;
    }
  } else {
    const p = activeProviderObj();
    if (p && !(p.apiKey && String(p.apiKey).trim()) && !providerKeyOptional(p)) {   // 本地端点（ollama／lmstudio／127.0.0.1…）本来就不要密钥：不催
      const b = el('button', 'primary empty-cta', t('emptyState.configureProviderKey', { provider: serviceName(state.config.providers, p) }));
      b.onclick = () => { openModal('settingsModal'); switchSettingsTab('providers'); };
      return b;
    }
  }
  return null;
}
// meta (optional, assistant only): engine identity used to render the source badge + colored avatar
// so a multi-engine session shows WHICH engine/model produced each reply (A4/§4.4).
  // 117m-A5：页面藏起来／回到前台就重判一次表。挂在本域内，组合根零改动（app.js 不在本切片白名单）。
  try { globalThis.document.addEventListener('visibilitychange', () => syncLivePolling()); }
  catch { /* 非浏览器宿主（静态件 import 本模块时）：没有表可开 */ }
  globalThis.addEventListener?.('pagehide', () => sessionSearch.cancel());
  return Object.freeze({
    autonomyFormSync,
    buildEmptyState,
    cliMissingCard,
    errorCard,
    isFirstRun,
    noteDisplayTitle: (id, title) => rememberDisplayTitle(state.displayTitles, id, title),
    loadAutonomyGrants,
    newSession, blankTask: options => (options?.restore && sessionChoices ? null : newTaskOpen() && state.openingThread ? (sessionOpenSeq += 1, threadOpening.begin(undefined)) : createThread({ focus: false, ...options, blank: true }, {})),
    threadBeingCreated, threadBeingOpened: threadOpening.waiting,
    sessionSelectionSeq: () => sessionOpenSeq, threadOnItsWay: () => sessionOpenPending === sessionOpenSeq,   // chosen, not here yet
    onboardingStepsFor: onboardingWizard.onboardingStepsFor,
    openBulkCleanupModal,
    openThreadBatchModal,
    openOnboardingWizard,
    openPlaybookModal,
    openSession,
    patchSession, removeSession, afterRemoval, pushLiveTurn, turnCut: cutTurns.cut,
    sideSnapshot: () => liveTurnRuns() ? liveTurnNarrative || { toolCalls: liveTurnTail?.tools, truncated: liveTurnTail?.truncated } : null,
    previewGrant,
    refreshPlaybooks,
    refreshSessions,
    renderAutonomyBar,
    renderCurrentSession,
    renderMissionBar,
    revealArtifact,
    renderResumeBanner,
    renderSessions,
    renderStepBar,
    // 121-K4：左栏是两视角共用的那一份 DOM。组合根在管家域构造好之后把「重画左栏」的口递进来
    // （迟绑定：session-experience 比 steward-shell 先构造），本文件因此不 import 任何管家侧模块。
    bindRailSessionActions, // 121-K4：左栏行上三枚会话级动作的委托（组合根绑一次）
    setRailRenderer,
    sessionSearchSnapshot, // 121-K4：左栏搜索读它（113b 的结果快照）
    scheduleSessionSearch, // 113b
    revokeAllAutonomyGrants,
    rollbackTurn, onRollback,
    stopMission,
    submitGrant,
    syncLivePolling, // 117m-A5: 在途回合气泡的唯一开关表入口
    toggleStepBar,
    turnSummaryCard,
  });
}
