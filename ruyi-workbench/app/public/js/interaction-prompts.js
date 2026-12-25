'use strict';

// EC-D：动态模态、AskUser、权限确认、计划决策与工作流事件卡领域。
import { state } from './state.js';
import { api } from './net.js';
import { $, el, toast } from './util.js';
import { bundledToolName, consentLasts, describePermission as describeRequest, isCommandTool, isToolProxy, permissionVerb, permissionPlainSummary, permissionPreviewText, permissionTier, permissionTierMeta } from './permission-summary.js';
import { t } from './i18n.js';
// 32 号文 §4（M2-a）：模态原语（背影／焦点陷阱／焦点归还／__cancel）落在叶子 js/modal.js，
// 3.0 管家壳的危险操作确认与这里共用同一份。
import { buildModal as openModal, focusFirstInteractive, installFocusTrap } from './modal.js';
// 135：多条提问／权限排队 + 右下角「等你处理」小窗（排队、计时、对账都在叶子里，弹窗长相仍归本域）。
import { createPromptQueue } from './prompt-queue.js';
import { questions } from './thread-say.js';
import { createPressGuard } from './prompt-press.js';
import { createConsentWithLines } from './thread-consent.js';
import { createViewingTracker } from './presence-viewing.js';
import { askedBy, askIntro, declineButton, oneAnswer, pageAddress, protectedNotice, questionText } from './direct-question.js';

// 打的字能不能当回答，看动笔之前这一页有没有摆出那道题（thread-say.js）。题摆出来不到一秒就动笔的也不算：那句话是写给上一刻的。
function shownQuestions(queue) {
  questions.shown = (id, begun) => queue.list().filter(item => item.type === 'question' && item.sessionId === id && begun - item.addedAt > 800).map(item => item.id);
  questions.look = () => { void queue.reconcile(); };
}

// 哪一枚麦克风正开着（工作台、管家各一枚；状态写在按钮上，见 composer-voice.js）。
const voiceBusy = () => Boolean(document.querySelector(['starting', 'warming', 'recording', 'transcribing'].map(state => `.composer-voice[data-state="${state}"]`).join()));

// 权限弹窗里动作任务（payload.job）的几块，以及与它共用位置的两行。
function appendJobSentence(body, job) {
  body.appendChild(el('p', 'perm-plain', job.text));
  if (job.facts.length) body.appendChild(el('p', 'perm-facts', job.facts.join(' · ')));
}
// Revertibility line — the decision-moment trust signal (B3). Uses the event's `revertible` field
// (server truth); the front-end does NOT re-implement the tier→revertible table.
function appendRevertLine(body, { revertible, own, job }) {
  const revLine = el('div', `perm-revert ${revertible ? 'yes' : 'no'}`,
    revertible ? t('permission.revertible') : t('permission.notRevertible'));
  if (job?.warning) revLine.textContent += ' ' + job.warning;
  if (!own && !job?.harmless) body.append(revLine);   // 只写组件自己的文件夹：没有要撤销的改动
  else if (job?.warning) body.append(el('div', 'perm-revert no', job.warning));
}
function appendJobWords(body, job, preStyle) {   // 发给引擎的原话，一字不改
  const words = el('pre', 'perm-preview perm-words'); words.style.cssText = preStyle;
  words.textContent = job.words.join('\n');
  body.append(el('div', 'perm-words-label', t('permission.motion.words')), words);
}
function appendTechArgs(tech, { job, input, preStyle }) {
  if (job?.sent) tech.appendChild(el('div', 'perm-words-label', t('permission.motion.sent')));
  const pre = el('pre'); pre.style.cssText = preStyle;
  const raw = job?.sent || input;   // 有最终发出去的那一份就给那一份
  pre.textContent = (() => { try { return typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2); } catch { return String(raw); } })();
  tech.appendChild(pre);
}
function appendLasting(body, sessBox, id) {
  const lasting = el('p', 'perm-lasting', t('permission.motion.lasting'));
  lasting.id = 'permLasting-' + id;
  sessBox.setAttribute('aria-describedby', lasting.id);
  body.appendChild(lasting);
}

export function createInteractionPromptsDomain({
  apiErrText = error => String(error && error.message || error || ''),
  engineLabel = () => '',
  activeTurns = new Map(),
  saveConfigPartial = async () => false,
} = {}) {
// 32 号文 §4（M2-a）：模态原语搬进叶子 js/modal.js，3.0 管家壳的危险操作确认（js/confirm-panel.js）
// 与这里共用同一份。本域保留 2.0 自己的调用形状（title/body/foot/onCancel），实现只此一处。
function buildModal(title, bodyEl, footEl, onCancel, { dirty = null } = {}) {
  return openModal({ title, body: bodyEl, foot: footEl, onCancel, dirty });
}
// §4.9 helper 与焦点陷阱（focusFirstInteractive / installFocusTrap）一并搬进 js/modal.js ——
// 静态模态（index.html）的焦点陷阱仍从本域的返回面取（app.js 那处一个字未动）。

// 135：提问与权限都先进队列（去重、排序、最小化、倒计时），轮到它才由下面两个 render* 画弹窗。
// 修前第二条提问到达会把第一条的弹窗 __cancel 掉（=替用户答了一句「取消」），现在两条都留着、依次答。
function sessionTitleOf(sessionId) {
  const id = String(sessionId || '');
  const hit = (state.sessions || []).find(s => s && String(s.id) === id) || (state.currentSession && String(state.currentSession.id) === id ? state.currentSession : null);
  return hit ? String(hit.title || '') : '';
}
// F4:提问弹窗里写了一半的回答。renderAskModal 每次都现建 DOM —— Esc / 点背景 / 「稍后处理」/ 自动收起后从右下角小窗
// 重开,是另建的一份弹窗,选项、「其它」勾选、文字全丢。这里按 qid 记下 { 每道题的选项 / 其它 / 文字 },重开时回填;
// 提交成功(ctx.done)或队列里这条被了结(settle:别处已答、超时、对账撤掉)就删。只在本页内存里,刷新即无(与弹窗同寿)。
const askDrafts = new Map();   // qid -> { [questionId]: { selected: [optionId], otherChecked, otherText, text } }
const promptQueue = createPromptQueue({
  api, t, el,
  onSettled: id => { askDrafts.delete(String(id || '')); },
  onOffered: id => { globalThis.document?.dispatchEvent(new CustomEvent('ruyi:prompt-offered', { detail: { id } })); },
  humanizeToolName: name => humanizeToolName(name),
  sessionTitle: sessionTitleOf,
  onViewChange: () => viewingTracker.check(),
  inView: item => shellIsClassic() && item.sessionId === String(state.currentSession?.id || ''),
  shownInPlace: item => !shellIsClassic() && openDrawerSession() === item.sessionId,
  describe: item => (item.type === 'permission' ? describePermission(item) : null),
  decideItem: (item, behavior) => decidePermission(item.id, behavior), autoAnswer: raw => autoAnswer(raw), busy: voiceBusy,
  openItem: (item, ctx) => (item.type === 'question' ? renderAskModal(item, ctx) : renderPermissionModal(item, ctx)),
  // 批量「都允许」:返回【成功(或已了结)】的 requestId 清单 —— 队列只对这些出队。修前 Promise.all 之后无条件全部出队,
  // 请求失败(网络、503)的那几条也被撤掉,申请永久丢失。
  allowToolForThread: async (sessionId, tool, payloads) => {
    const keep = !isToolProxy(tool);   // 代叫的只放行眼前这几条
    if (keep) payloads.forEach(p => sessionAllowAdd(sessionId, p));
    const results = await Promise.all(payloads.map(async p => ({ id: String(p.requestId || ''), ok: await decide(p.requestId, 'allow', keep ? { scope: 'session' } : undefined) })));
    return results.filter(r => r.ok).map(r => r.id);
  },
});
shownQuestions(promptQueue); setTimeout(() => promptQueue.start(), 1500);   // 首拍对账：刷新前就挂着的、别的页面发起的申请
// 2026-10（用户：「如果用户在看提问、权限，管家被立刻唤醒也不要插手」）：此刻摆在用户面前、而且人在跟前的线程，
// 经事件流的在场信号 viewing 报给服务端（13i 在场门扣住它们的待决、13k 代批工具拒绝动手）。候选三处：开着的
// 权限／提问弹窗、展开的待办小窗（promptQueue 给），以及管家视角里开着的焦点栏 —— 它那条线程正有待决时。
// 「人在不在跟前」归 js/presence-viewing.js 判；接到事件流上在 bindPromptQueueEvents（组合根一行不加）。
const shellIsClassic = () => document.documentElement.getAttribute('data-shell-mode') !== 'steward';
function openDrawerSession() {
  const drawer = document.getElementById('stewardDrawer');
  return drawer && !drawer.hidden && drawer.getClientRects().length ? String(drawer.dataset.sessionId || '') : '';
}
// 小窗、弹窗、对话里的卡说的是同一句（判据住 permission-summary.js describePermission）。
// 页面打开以后才有的线程不在手上的名单里：去问一次它在哪个文件夹，问到之前先照说文件夹。
const learnedFolders = new Map();
let learning = false;
function learnFolder(id) {
  if (!id || learning || learnedFolders.has(id)) return;
  learning = true;
  api('/api/sessions').then(r => { for (const s of r?.sessions || []) learnedFolders.set(String(s.id), String(s.cwd || '')); }).catch(() => {})
    .finally(() => { learning = false; if (!learnedFolders.has(id)) learnedFolders.set(id, ''); promptQueue.refresh(); });
}
function threadFolderOf(sessionId) {
  const id = String(sessionId || '');
  const hit = state.currentSession && String(state.currentSession.id) === id ? state.currentSession : (state.sessions || []).find(s => s && String(s.id) === id);
  if (!hit) learnFolder(id);
  return String(hit ? hit.cwd || '' : learnedFolders.get(id) || '');
}
const describePermission = item => describeRequest(item.payload, { t, humanizeToolName, threadFolder: threadFolderOf(item.sessionId) });
// 别处（对话里的卡、管家右栏）只有编号：问队列这一条是什么、看得全不全；要看全就打开同一个弹窗。
function permissionView(requestId) {
  const item = promptQueue.list().find(row => row.id === String(requestId || ''));
  return item && item.type === 'permission' ? describePermission(item) : null;
}
async function openPrompt(requestId, raw = null) {
  const id = String(requestId || '');
  if (raw && !promptQueue.has(id)) promptQueue.offer({ ...raw, id });
  for (let i = 0; i < 2 && !promptQueue.has(id); i++) await promptQueue.reconcile();   // 正在跑的那一次可能早于这条申请
  if (!promptQueue.has(id)) { toast(t('permission.request.gone'), 'err'); return; }
  promptQueue.openById(id);
}
globalThis.document?.addEventListener('ruyi:open-prompt', event => { void openPrompt(event.detail?.id, event.detail?.raw); });
function viewingCandidates() {
  // 模态覆盖了小窗和焦点栏；只报眼前展开的这一项，避免后台候选挤占既有 viewing 上限。
  const decisionList = document.querySelector('.steward-decisions-modal');
  if (decisionList) return [...decisionList.querySelectorAll('details.steward-decision[open]:not([data-phase=success]):not([data-phase=settled])')].map(row => row.dataset.sessionId);
  const ids = promptQueue.viewingSessionIds();
  const drawer = document.getElementById('stewardDrawer');
  const sid = drawer && !drawer.hidden && document.documentElement.getAttribute('data-shell-mode') === 'steward' ? String(drawer.dataset.sessionId || '') : '';
  if (sid && promptQueue.queuedSessionIds().includes(sid)) ids.push(sid);
  return ids;
}
let viewingStream = null;
const viewingTracker = createViewingTracker({
  candidates: viewingCandidates,
  onChange: () => { if (viewingStream) viewingStream.sync(); },
});
globalThis.document?.addEventListener('steward:decisions-view', () => viewingTracker.check());

// 弹窗头下的一行：这一条已经等了多久／还剩多久，以及后面还排着几条。每秒刷新，弹窗关掉即停。
function attachQueueStatus(modal, item, { time: showTime = true } = {}) {
  const line = el('div', 'prompt-queue-status');
  const time = el('span', 'pq-time');
  const behind = el('span', 'pq-behind');
  line.append(time, behind);
  const bodyWrap = modal.backdrop.querySelector('.modal-body');
  if (bodyWrap) bodyWrap.prepend(line);
  const sync = () => {
    time.textContent = showTime ? promptQueue.timeText(item.id) : '';
    time.hidden = !showTime;
    const n = Math.max(0, promptQueue.size() - 1);
    behind.textContent = n ? t('promptQueue.modal.queued', { count: n }) : '';
    behind.hidden = !n;
    line.hidden = !showTime && !n;
  };
  sync();
  const timer = setInterval(() => { if (!modal.backdrop.isConnected) { clearInterval(timer); return; } sync(); }, 1000);
}
function minimizeButton(ctx, modalRef) {
  const b = el('button', 'ghost prompt-minimize', t('promptQueue.modal.minimize'));
  b.type = 'button';
  b.title = t('promptQueue.modal.minimizeHint');
  b.onclick = () => { ctx.minimize(); if (modalRef.current) modalRef.current.close(); };
  return b;
}

function showAskUserModal(questionId, questions, streamSessionId, context = '', deadlineAt = 0) {
  const sid = streamSessionId || state.currentSession?.id; // pin the session the question belongs to
  const qid = String(questionId || '');
  const turn = sid ? activeTurns.get(sid) : null;
  if (!sid || !qid || turn?.answeredQuestions?.has(qid) || promptQueue.isSettled(qid)) return;
  // 重放同一条 ask_user：队列按 id 去重，不会再弹第二个，也不会替用户发一句取消。
  promptQueue.offer({ id: qid, type: 'question', sessionId: sid, deadlineAt: Number(deadlineAt) || 0, payload: { questions, context } });
}
function renderAskModal(item, ctx) {
  const sid = item.sessionId;
  const qid = item.id;
  const questions = item.payload.questions;
  const context = item.payload.context || '';
  const deadlineAt = item.deadlineAt;
  const list = Array.isArray(questions) ? questions : (questions && questions.questions) || [questions];
  const body = el('div', 'ask-sheet');
  const from = askedBy(list);   // 连接器自己要问的,不是模型(direct-question.js)
  body.appendChild(askIntro(from, engineLabel()));
  // 135：别的线程的提问也会轮到这里,与权限弹窗同一行写清是谁在问。
  const askThreadTitle = sessionTitleOf(sid) || item.title || '';
  if (askThreadTitle && sid !== String(state.currentSession?.id || '')) body.appendChild(el('div', 'perm-thread', t('promptQueue.modal.fromThread', { title: askThreadTitle })));
  if (String(context || '').trim()) {
    const contextBox = el('section', 'ask-context');
    contextBox.append(el('div', 'ask-context-label', t('ask.contextLabel')),
      el('p', 'ask-context-copy', String(context).trim()));
    body.appendChild(contextBox);
  }
  const states = [];
  list.forEach((q, qi) => {
    if (!q) return;
    const options = Array.isArray(q.options) ? q.options : [];
    const requestedMode = String(q.answerMode || '').toLowerCase();
    let mode = ['single', 'multiple', 'text'].includes(requestedMode)
      ? requestedMode
      : (options.length ? (q.multiSelect ? 'multiple' : 'single') : 'text');
    if (!options.length && mode !== 'text') mode = 'text';
    const block = document.createElement('fieldset');
    block.className = 'ask-question-card';
    const legend = document.createElement('legend');
    legend.className = 'ask-question-legend';
    const header = el('span', 'ask-question-kicker', q.header || t('ask.questionLabel', { number: qi + 1 }));
    const modeHint = el('span', 'ask-mode-hint', mode === 'multiple' ? t('ask.chooseMany') : (mode === 'text' ? t('ask.writeAnswer') : t('ask.chooseOne')));
    legend.append(header, modeHint);
    block.appendChild(legend);
    block.appendChild(el('div', 'ask-question-text', questionText(q) || t('ask.questionLabel', { number: qi + 1 })));
    if (q.from?.page) block.appendChild(pageAddress(q.from));
    const state = {
      questionId: String(q.id || `question_${qi + 1}`),
      question: questionText(q) || `q${qi}`,
      mode,
      options: [],
      otherInput: null,
      otherText: null,
      textInput: null,
      block,
    };
    if (options.length && mode !== 'text') {
      const optionList = el('div', 'ask-option-list');
      options.forEach((opt, oi) => {
        const label = typeof opt === 'string' ? opt : (opt.label || opt.value || JSON.stringify(opt));
        const optionId = String((opt && typeof opt === 'object' && opt.id) || `option_${oi + 1}`);
        const description = typeof opt === 'object' ? String(opt.description || '') : '';
        const wrap = el('label', 'ask-option-card');
        const inp = document.createElement('input');
        inp.type = mode === 'multiple' ? 'checkbox' : 'radio';
        inp.name = `ask-${qid}-q${qi}`; inp.value = optionId;
        const indicator = el('span', 'ask-option-indicator'); indicator.setAttribute('aria-hidden', 'true');
        const copy = el('span', 'ask-option-copy');
        copy.appendChild(el('span', 'ask-option-label', label));
        if (description) copy.appendChild(el('span', 'ask-option-description', description));
        wrap.append(inp, indicator, copy);
        optionList.appendChild(wrap);
        state.options.push({ id: optionId, label, input: inp, wrap });
      });
      if (q.allowOther !== false) {
        const other = el('div', 'ask-other-card');
        const choice = el('label', 'ask-option-card ask-other-choice');
        const inp = document.createElement('input');
        inp.type = mode === 'multiple' ? 'checkbox' : 'radio';
        inp.name = `ask-${qid}-q${qi}`; inp.value = '__other__';
        const indicator = el('span', 'ask-option-indicator'); indicator.setAttribute('aria-hidden', 'true');
        const copy = el('span', 'ask-option-copy');
        copy.appendChild(el('span', 'ask-option-label', q.otherLabel || t('ask.other')));
        copy.appendChild(el('span', 'ask-option-description', t('ask.otherDescription')));
        choice.append(inp, indicator, copy);
        const text = document.createElement('textarea');
        text.className = 'ask-text-input ask-other-input';
        text.rows = 2; text.maxLength = 4000;
        text.placeholder = q.otherPlaceholder || t('ask.otherPlaceholder');
        text.setAttribute('aria-label', q.otherLabel || t('ask.other'));
        text.disabled = true;
        other.append(choice, text);
        optionList.appendChild(other);
        state.otherInput = inp; state.otherText = text; state.otherWrap = choice;
      }
      block.appendChild(optionList);
    } else {
      const inp = document.createElement('textarea');
      inp.className = 'ask-text-input'; inp.rows = 3; inp.maxLength = 4000;
      inp.placeholder = q.otherPlaceholder || t('ask.textPlaceholder');
      inp.setAttribute('aria-label', questionText(q) || t('ask.questionLabel', { number: qi + 1 }));
      block.appendChild(inp); state.textInput = inp;
    }
    body.appendChild(block);
    states.push(state);
  });
  const submit = el('button', 'primary ask-submit', t('ask.submit'));
  submit.disabled = true;
  const footHint = el('div', 'ask-foot-hint', t('ask.answerAll'));
  // Server broadcasts deadlineAt on ask_user; while this modal stays open a heartbeat keeps re-arming
  // the timer, so a long answer is never cut short. The countdown makes that window visible.
  let currentDeadline = Number(deadlineAt) || 0;
  const countdown = el('span', 'ask-countdown');
  const formatRemain = ms => {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  };
  const syncCountdown = () => {
    const remain = currentDeadline - Date.now();
    countdown.textContent = t('ask.countdown', { time: formatRemain(remain) });
    countdown.classList.toggle('warn', remain <= 60000);
  };
  const footActions = el('div', 'ask-foot-actions');
  if (currentDeadline > 0) footActions.appendChild(countdown);
  const modalRef = { current: null };
  const decline = from ? [declineButton(() => { void send({ isError: true, declined: true }); })] : [], one = oneAnswer(submit, decline);
  footActions.append(minimizeButton(ctx, modalRef), ...decline, footHint, submit);
  const markAnswered = () => { const active = activeTurns.get(sid); if (active?.answeredQuestions) active.answeredQuestions.add(qid); };
  // 135：Esc／✕／点背影 = 收进右下角小窗，不再替用户答一句「取消」—— 这道题照样挂着，排在队列里等你回来。
  // 真要放弃就在小窗里打开它再答；超时仍按后端原语义（questionTimeoutMs）。
  const modal = buildModal(from ? t('ask.direct.title', { name: from.name }) : t('ask.title'), body, footActions, () => ctx.minimize());
  modalRef.current = modal;
  // F4②:标记为 ask modal(resolveClassicPromptIntervention 据此精确关掉它)。
  modal.backdrop.classList.add('ask-modal', 'prompt-queue-modal');
  modal.backdrop.querySelector('.modal')?.classList.add('ask-question-modal');
  modal.backdrop.dataset.sessionId = sid;
  modal.backdrop.dataset.questionId = qid;
  attachQueueStatus(modal, item, { time: false });
  if (currentDeadline > 0) {
    syncCountdown();
    // 修前两只定时器挂在一个从不触发的 'remove' 事件上(DOM 没有这个事件),弹窗关掉后还一直跑;改成自查在不在屏上。
    const tickTimer = setInterval(() => { if (!modal.backdrop.isConnected) { clearInterval(tickTimer); return; } syncCountdown(); }, 1000);
    const heartbeatTimer = setInterval(() => {
      if (!modal.backdrop.isConnected) { clearInterval(heartbeatTimer); return; }
      api('/api/question/heartbeat', { method: 'POST', body: JSON.stringify({ sessionId: sid, questionId: qid }) })
        .then(r => {
          const next = Number(r && r.deadlineAt) || 0;
          if (next > 0) { currentDeadline = next; item.deadlineAt = next; syncCountdown(); }
        })
        // 只有服务端明确回 4xx(409 = 问题已了结、403 = token 失效)才停;断网、5xx 这类瞬时错误照常下个周期再续 ——
        // 修前任何一次失败都永久停掉心跳,用户还在弹窗里打字,服务端的截止时间就到了,问题被自动取消。
        .catch(e => { const status = Number(e && e.status) || 0; if (status >= 400 && status < 500) clearInterval(heartbeatTimer); });
    }, 30000);
  }
  const collectAnswers = () => states.map(state => {
    const selected = state.options.filter(option => option.input.checked);
    const otherText = state.otherInput?.checked ? String(state.otherText?.value || '').trim() : '';
    const text = state.mode === 'text' ? String(state.textInput?.value || '').trim() : otherText;
    return {
      questionId: state.questionId,
      question: state.question,
      selectedOptionIds: selected.map(option => option.id),
      otherText: text,
      // Legacy field keeps older Workbench servers/clients interoperable during overlay upgrades.
      answer: [...selected.map(option => option.label), ...(text ? [text] : [])],
    };
  });
  const syncState = () => {
    let allAnswered = states.length > 0;
    for (const state of states) {
      for (const option of state.options) option.wrap.classList.toggle('selected', option.input.checked);
      if (state.otherWrap) state.otherWrap.classList.toggle('selected', !!state.otherInput?.checked);
      if (state.otherText) state.otherText.disabled = !state.otherInput?.checked;
      const selectedCount = state.options.filter(option => option.input.checked).length;
      const otherReady = !!state.otherInput?.checked && !!String(state.otherText?.value || '').trim();
      const textReady = !!String(state.textInput?.value || '').trim();
      const otherComplete = !state.otherInput?.checked || otherReady;
      const answered = state.mode === 'text' ? textReady : (selectedCount > 0 || otherReady) && otherComplete;
      state.block.classList.toggle('needs-answer', !answered);
      allAnswered = allAnswered && answered;
    }
    submit.disabled = one.sending || !allAnswered;
    footHint.textContent = allAnswered ? t('ask.ready') : t('ask.answerAll');
    footHint.classList.toggle('ready', allAnswered);
  };
  // F4:草稿回填 / 存档。存档挂在每一个会改答案的控件事件上(change / input),不靠关闭时的回调 ——
  // 「稍后处理」、自动收起走的是 close() 而不是 cancel,没有收尾钩子可挂。
  const saveDraft = () => {
    const draft = {};
    for (const state of states) {
      draft[state.questionId] = {
        selected: state.options.filter(option => option.input.checked).map(option => option.id),
        otherChecked: Boolean(state.otherInput?.checked),
        otherText: String(state.otherText?.value || ''),
        text: String(state.textInput?.value || ''),
      };
    }
    askDrafts.set(qid, draft);
  };
  const restoreDraft = () => {
    const saved = askDrafts.get(qid);
    if (!saved) return;
    for (const state of states) {
      const d = saved[state.questionId];
      if (!d) continue;
      for (const option of state.options) option.input.checked = d.selected.includes(option.id);
      if (state.otherInput) state.otherInput.checked = d.otherChecked;
      if (state.otherText) state.otherText.value = d.otherText;
      if (state.textInput) state.textInput.value = d.text;
    }
  };
  restoreDraft();
  for (const state of states) {
    state.options.forEach(option => option.input.addEventListener('change', () => { syncState(); saveDraft(); }));
    state.otherInput?.addEventListener('change', () => { syncState(); saveDraft(); });
    state.otherText?.addEventListener('input', () => {
      if (String(state.otherText.value || '').trim()) state.otherInput.checked = true;
      syncState();
      saveDraft();
    });
    state.textInput?.addEventListener('input', () => { syncState(); saveDraft(); });
  }
  body.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !submit.disabled) {
      event.preventDefault(); submit.click();
    }
  });
  syncState();
  // F4①:提交按钮点击后禁用 + 「发送中…」,await POST 回来再 close;失败则 toast + 恢复按钮(不 close,让用户重试)。
  submit.onclick = () => { if (!submit.disabled) void send(); };
  async function send(more = {}) {
    if (!sid) { toast(t("toast.sessionEndedNoAnswer"), 'err'); ctx.done(); return; }
    const answers = more.declined ? [] : collectAnswers();   // 「不回答」:填了一半的字不送出去
    const content = answers.map(a => `${a.question}: ${a.answer.join(', ')}`).join('\n');
    if (!one.begin()) return;
    try {
      const r = await api('/api/chat/answer', { method: 'POST', body: JSON.stringify({ sessionId: sid, questionId: qid, window: true, answers, content, ...more }) });
      if (!r?.ok || !r.delivered) throw new Error('answer was not delivered');
      markAnswered();
      ctx.done();   // 出队并关弹窗;队列里还有就轮到下一条
    } catch (e) {
      // 服务端回了 200 却没送达(上面那行 throw):修前经 toast.answerFail 在中文界面上屏成「回答发送失败：answer was not delivered」,
      // 这里给人话。两种失败都把弹窗留着、按钮恢复,可以再点。
      if (!protectedNotice(body, e, () => { void send({ confirmed: true }); })) toast(e?.message === 'answer was not delivered' ? t('toast.answerNotDelivered') : t("toast.answerFail", { p1: apiErrText(e) }), 'err');
      one.failed(); syncState();
    }
  }
  return modal;
}

// v0.8-S4b B3: plain-language tool-name map (人话化). ai_computer_control__ prefixed bridged tools →
// 「桌面操作：<去前缀名>」. shell_* → 终端操作. Unknown → the raw name.
// 第50波(i18n 清零):值改 i18n 键(tools.verb.*),humanizeToolName 经 t() 取文案。
const TOOL_VERB_MAP = {
  threads_batch_propose: 'tools.verb.threads_batch_propose',
  threads_search: 'tools.verb.threads_search', thread_read: 'tools.verb.thread_read', thread_title_update: 'session.rename',
  audio_inspect: 'tools.verb.audio_inspect', media_probe: 'tools.verb.media_probe',
  code_check: 'tools.verb.code_check', acceptance_report: 'tools.verb.acceptance_report',
  file_edit: 'tools.verb.file_edit', file_write: 'tools.verb.file_write', file_delete: 'tools.verb.file_delete',
  file_move: 'tools.verb.file_move', file_copy: 'tools.verb.file_copy', archive_zip: 'tools.verb.archive_zip', archive_unzip: 'tools.verb.archive_unzip', http_download: 'tools.verb.http_download', media_generate: 'tools.verb.media_generate', motion_build: 'tools.verb.motion_build', motion_search: 'tools.verb.motion_search', hyperlink: 'tools.verb.hyperlink', hyperlink_select: 'tools.verb.hyperlink_select',
  powershell_run: 'tools.verb.exec_command', script_run: 'tools.verb.exec_command',
  desktop_screenshot: 'tools.verb.desktop_screenshot', keyboard_send_keys: 'tools.verb.keyboard_send_keys', http_request: 'tools.verb.http_request',
  git_status: 'tools.verb.git_status', git_diff: 'tools.verb.git_diff', git_log: 'tools.verb.git_log', git_commit: 'tools.verb.git_commit',
  // 128d(48 号文 §1,simple-mode.browser S5 查出):这张表当初是给【授权弹窗】写的,只收会弹窗的改/执行类工具;
  // 简易档的工具卡复用同一个函数,于是最常见的读类工具(file_read、web_search……)在出厂默认档里原样显示英文标识。
  // 现在补齐全部原生工具(管家与工作台记忆两族走下面的前缀);tool-verb-coverage.static 钉「每个原生工具都有人话」。
  audio_transcribe: 'tools.verb.audio_transcribe', browser_open: 'tools.verb.browser_open', checkpoint_list: 'tools.verb.checkpoint_list', claude_md_audit: 'tools.verb.claude_md_audit',
  code_review_scan: 'tools.verb.code_review_scan', codebase_symbol_search: 'tools.verb.codebase_symbol_search', data_profile: 'tools.verb.data_profile',
  debug_hypothesis: 'tools.verb.debug_hypothesis', dependency_inventory: 'tools.verb.dependency_inventory', docs_search: 'tools.verb.docs_search',
  file_list: 'tools.verb.file_list', file_read: 'tools.verb.file_read', file_search: 'tools.verb.file_search', frontend_audit: 'tools.verb.frontend_audit',
  agent_result: 'tools.verb.agent_result', // 代理模式 v2:按需读代理产出全文
  glob: 'tools.verb.glob', list_tools: 'tools.verb.list_tools', mcp_configure: 'tools.verb.mcp_configure', mcp_list: 'tools.verb.mcp_list', mcp_resource: 'tools.verb.mcp_resource',
  mission_update: 'tools.verb.mission_update', observation_recall: 'tools.verb.observation_recall', office_open: 'tools.verb.office_open',
  orchestrate_agents: 'tools.verb.orchestrate_agents', permission_prompt: 'tools.verb.permission_prompt', project_snapshot: 'tools.verb.project_snapshot',
  request_user_input: 'tools.verb.request_user_input', skill_read: 'tools.verb.skill_read', spawn_agent: 'tools.verb.spawn_agent',
  playbook_list: 'tools.verb.playbook_list', playbook_read: 'tools.verb.playbook_read', skill_list: 'tools.verb.skill_list', // 61 号文 C1
  scratchpad_write: 'tools.verb.scratchpad_write', // 61 号文 C2:会话草稿本(只在模型服务商会话出现)
  todo_write: 'tools.verb.todo_write', tool_invoke_read: 'tools.verb.tool_invoke', tool_invoke_edit: 'tools.verb.tool_invoke', tool_invoke_exec: 'tools.verb.tool_invoke',
  tool_load: 'tools.verb.tool_load', tool_open: 'tools.verb.tool_open', tool_call: 'tools.verb.tool_invoke', tool_search: 'tools.verb.tool_search', wait_agents: 'tools.verb.wait_agents', web_fetch: 'tools.verb.web_fetch',
  web_search: 'tools.verb.web_search', workbench_self_status: 'tools.verb.workbench_self_status',
};
// 随工作台一起装的组件（本地配音）。
const BUNDLED_VERB_MAP = { voice_generate: 'tools.verb.voice_generate', voice_status: 'tools.verb.voice_status', voice_cancel: 'tools.verb.voice_cancel', voice_voices: 'tools.verb.voice_voices' };
function humanizeToolName(name) {
  const n = String(name || '');
  if (!n) return t('tools.verb.unknown');
  if (TOOL_VERB_MAP[n]) return t(TOOL_VERB_MAP[n]);
  if (n.startsWith('shell_')) return t('tools.verb.shell');
  if (BUNDLED_VERB_MAP[bundledToolName(n)]) return t(BUNDLED_VERB_MAP[bundledToolName(n)]);
  if (n.startsWith('workbench_memory_')) return t('tools.verb.memory');
  if (n.startsWith('steward_')) return t('tools.verb.steward');
  if (n.startsWith('ai_computer_control__')) return t('tools.verb.desktop', { name: n.slice('ai_computer_control__'.length) });
  return n;
}
// 「这条线程里不再问我」：到哪里为止、哪儿收回来，都住 thread-consent.js。对话框上方那一句两个视角各一处。
const { covers: sessionAllowCovers, add: sessionAllowAdd, start: startConsentLines } = createConsentWithLines({ toolName: humanizeToolName, threads: () => [state.currentSession?.id, openDrawerSession()] });

// 返回 true = 这条申请已有结论(决定送达了,或服务端说它早已了结 / 过期 = 404);false = 请求失败(网络、落盘 503……),
// 申请其实还在等。调用方只在 true 时把它从队列撤掉、把卡上的按钮留成已决;false 时留着它、恢复按钮。
// 修前吞成一句 toast 就当没事,调用方照样出队 —— 请求失败的那条申请永久丢失,直到服务端超时自动拒绝。
// quiet：这一发是替他答的。别的窗口抢先答过（404）时没有什么要告诉人的。
async function decide(requestId, behavior, extra, quiet = false) {
  try {
    await api('/api/permission/decision', { method: 'POST', body: JSON.stringify({ requestId, behavior, ...(extra || {}) }) });
    return true;
  } catch (e) {
    if (e && e.status === 404) { if (!quiet) toast(t('permission.request.gone'), 'err'); return true; }
    toast(apiErrText(e), 'err');
    return false;
  }
}
// 135：streamSessionId 是【这条事件所属的会话】。修前取 state.currentSession —— 后台线程的申请一律不经这里,
// 所以两者恒等;现在后台线程的申请也走这里(进队列),必须按事件自己的会话记「本次会话自动允许」。
const autoAllowing = new Set();   // 「本次会话自动允许」正在发的 requestId
function handlePermissionRequest(evt, streamSessionId) {
  const sid = String(streamSessionId || state.currentSession?.id || '');
  const id = String(evt && evt.requestId || '');
  if (!id || promptQueue.isSettled(id)) return;   // 回到线程时事件重放:已决定的不再弹
  const raw = { id, type: 'permission', sessionId: sid, payload: { ...evt, requestId: id } };
  if (!autoAnswer(raw)) promptQueue.offer(raw);
}
// Session-scoped auto-allow: skip the popup entirely for a tool the user already blessed this session. 本页自己的事件流与
// 登记簿(管家、定时任务起的回合,刷新之后还在跑的回合)两条来路都先过这里,返回 true = 已经在替他答。
// 自动允许请求失败(网络、503)时不能当它已经放行:那条申请还在服务端等着,撤了队就再没人看见、直到超时被自动拒绝。
// 所以先等结果:成功才出队;失败就落回普通弹窗 / 小窗,由用户亲手点。在飞期间同一条的重放不再重复发。
function autoAnswer(raw) {
  if (raw.type !== 'permission' || !sessionAllowCovers(raw.sessionId, raw.payload)) return false;
  if (autoAllowing.has(raw.id)) return true;
  autoAllowing.add(raw.id);
  void decide(raw.id, 'allow', { standing: true, consent: 'thread' }, true).then(ok => {   // 记进计划的账:是先前那一句「不再问我」答的
    autoAllowing.delete(raw.id);
    if (ok) promptQueue.settle(raw.id);
    else promptQueue.offer(raw);
  });
  return true;
}
// 事件流里看到了结果(permission_decision / question_answer):不论是谁、在哪儿决定的,出队。
function settlePrompt(id) { promptQueue.settle(id); }
// 对话卡里就地「允许 / 拒绝」(chat-static-renderer 的待决权限卡)。返回 true/false,卡据此决定按钮是留成已决还是恢复:
// 修前 `void decide(); settlePrompt()` 不看结果,请求失败也出队、按钮也禁用,申请永久丢失。
async function decidePermission(requestId, behavior) {
  const ok = await decide(requestId, behavior);
  if (ok) promptQueue.settle(requestId);
  return ok;
}

function renderPermissionModal(item, ctx) {
  const evt = item.payload;
  const sid = item.sessionId;
  const tool = evt.toolName || 'unknown';
  const display = evt.displayTarget || { name: tool, input: evt.input };
  const tier = permissionTier(evt.tier);
  const tierMeta = permissionTierMeta(tier, t);
  const revertible = evt.revertible === true;

  const body = el('div');
  // 135：后台线程的申请也会轮到这里,得写清是哪条线程在要权限。
  const threadTitle = sessionTitleOf(sid) || item.title || '';
  if (threadTitle && sid !== String(state.currentSession?.id || '')) body.appendChild(el('div', 'perm-thread', t('promptQueue.modal.fromThread', { title: threadTitle })));
  // Humanized title + raw tool name (mono, secondary) so power users still see exactly what runs.
  const titleRow = el('div', 'perm-title-row');
  const own = evt.ownFolder === true, verb = permissionVerb(display.name, { humanizeToolName, ownFolder: own });
  const view = describePermission(item), job = view.title ? view : null;   // 动作任务：标题和这一句代替工具名与参数
  if (!job) titleRow.append(el('span', 'perm-verb', verb));
  const badge = el('span', `perm-tier ${tierMeta.cls}`);
  badge.append(el('span', 'perm-tier-dot'), el('span', '', tierMeta.label));
  if (!own && !job?.harmless) titleRow.append(badge);   // 「修改」说的是项目里的文件，这次一个都不碰
  // 为什么停下来问(删数据 / 关程序 / 往外发一大段数据 …),与管家「事项待决」同一份说法。
  if (view.note) titleRow.append(el('span', 'steward-decision-category', view.note));
  if (titleRow.childNodes.length) body.append(titleRow);
  const plain = job ? null : permissionPlainSummary(display.name, display.input, { t, humanizeToolName, ownFolder: own });
  if (plain) body.appendChild(el('p', 'perm-plain', plain.text));
  if (job) appendJobSentence(body, job);
  if (view.folder) body.appendChild(el('p', 'perm-folder', view.folder));
  appendRevertLine(body, { revertible, own, job });
  const preStyle = 'background:var(--code-bg);border-radius:6px;padding:8px;max-height:200px;overflow:auto;font-family:var(--mono);font-size:var(--fs-sm);white-space:pre-wrap;word-break:break-word';
  if (plain && plain.preview) {
    const preview = el('pre', 'perm-preview'); preview.style.cssText = preStyle;
    preview.textContent = permissionPreviewText(plain.preview, t, { whole: isCommandTool(display.name) });
    body.appendChild(preview);
  }
  if (job?.words.length) appendJobWords(body, job, preStyle);
  const tech = document.createElement('details');
  tech.className = 'perm-tech';
  // 认得的动作：人话已经说清，技术详情收起。带着大段数据往外发、又认不出的：直接摊开，不让人只看着一个动词按「允许」。
  tech.open = !job && !plain && (evt.carriesData === true || document.documentElement.getAttribute('data-ui-mode') === 'pro');
  tech.appendChild(el('summary', '', t('permission.plain.techDetails')));
  tech.appendChild(el('div', 's-title perm-rawname', tool));
  appendTechArgs(tech, { job, input: evt.input, preStyle });
  body.appendChild(tech);
  // "本次线程自动允许" 与 "永久" 两个勾选都只给 read/edit 档(与收件坞「都允许」、永久规则同一条线)。
  // 执行档(命令/脚本/桌面)不给:按工具名放行等于这条线程里之后任何【不同】的命令都静默执行。
  const sessBox = document.createElement('input'); sessBox.type = 'checkbox';
  let permBox = null;
  // A persistent grant on a proxy would include unrelated targets of the same tier.
  // Neither does one yes to a web request that carries data answer for the next one.
  if (consentLasts(evt)) {
    const sessWrap = el('label', 'check');
    sessWrap.append(sessBox, document.createTextNode(' ' + t('permission.allowSession')));
    body.appendChild(sessWrap);
    if (job) appendLasting(body, sessBox, item.id);
    const permWrap = el('label', 'check perm-persist');
    permBox = document.createElement('input'); permBox.type = 'checkbox';
    permWrap.append(permBox, document.createTextNode(' ' + t('permission.allowPersistent')));
    // 存得下来的才给这个勾:服务端只收原生工具的规则(01-config),Claude Code 的 Write / Edit、Kimi 与连接器的工具存了也会被丢掉。
    if (Object.hasOwn(TOOL_VERB_MAP, tool)) body.appendChild(permWrap);
    // Ticking 永久 implies the session box (superset); keep them consistent.
    permBox.addEventListener('change', () => { if (permBox.checked) sessBox.checked = true; });
  }

  const foot = el('div'); foot.style.cssText = 'display:flex;gap:8px';
  const deny = el('button', 'danger', t('permission.deny'));
  const allow = el('button', 'primary', t('permission.allow'));
  const modalRef = { current: null };
  foot.append(minimizeButton(ctx, modalRef), deny, allow);
  // 135：Esc／✕／点背影 = 收进右下角小窗。修前是「取消即拒绝」,叠着几个弹窗时一次 Esc 全部拒掉。
  // 拒绝只剩那枚明确的「拒绝」按钮;没人管的申请仍按后端超时自动拒绝(小窗里有倒计时)。
  const modal = buildModal(job ? job.title : t('permission.request.title', { action: verb }), body, foot, () => ctx.minimize());
  modalRef.current = modal;
  modal.backdrop.classList.add('permission-modal', 'prompt-queue-modal');
  modal.backdrop.dataset.sessionId = sid;
  modal.backdrop.dataset.interventionId = String(evt.requestId || '');
  attachQueueStatus(modal, item);
  // 等后端回话再关:修前点了就关,申请其实已超时(404)也像是成功了。已经不在等待 → 说清楚再关;
  // 其它失败(网络、落盘失败 503)→ 弹窗留着、按钮恢复,可以再点。
  let deciding = false;
  // 弹窗是自己冒出来的，可能正好顶在手底下：刚打开的那一小会儿按了不算。
  const press = createPressGuard(); press.changed();
  press.watch(allow, item.id); press.watch(deny, item.id);
  const submit = async (behavior, extra) => {
    if (deciding) return false;
    deciding = true; deny.disabled = true; allow.disabled = true;
    try {
      await api('/api/permission/decision', { method: 'POST', body: JSON.stringify({ requestId: evt.requestId, behavior, ...(extra || {}) }) });
      ctx.done();
      return true;
    } catch (e) {
      if (e && e.status === 404) { toast(t('permission.request.gone'), 'err'); ctx.done(); return false; }
      toast(apiErrText(e), 'err');
      deciding = false; deny.disabled = false; allow.disabled = false;
      return false;
    }
  };
  deny.onclick = event => { if (press.accepts(item.id, event)) void submit('deny', { message: t('permission.request.denied') }); };
  allow.onclick = async event => {
    if (!press.accepts(item.id, event)) return;
    if (!await submit('allow', sessBox.checked ? { scope: 'session' } : undefined)) return;
    if (sessBox.checked) {
      sessionAllowAdd(sid, evt);
      // 同一线程里已经排着的同一工具申请:勾了「本次会话自动允许」就一并放行,不再一个个弹。
      for (const queued of promptQueue.list()) {
        if (queued.id === item.id || queued.type !== 'permission' || queued.sessionId !== sid) continue;
        if (String(queued.payload.toolName || '') !== tool || !sessionAllowCovers(sid, queued.payload)) continue;
        void decide(queued.id, 'allow', { scope: 'session', standing: true }).then(ok => { if (ok) promptQueue.settle(queued.id); });   // 失败的留在队里,不替它出队
      }
    }
    if (permBox && permBox.checked) {
      // Persist a read/edit allow rule. normalizeConfig will drop it server-side if the tier disqualifies
      // it, so this is safe even if the tier badge and the server disagree. 真存下了才说「以后都允许」。
      // 本页以为早就记着(had)、存完却没有：别的窗口刚把它撤回了,撤回的作数(util.js rebaseSettings)。这一勾没有存下,要说出来。
      const rule = () => state.config.toolAllowRules?.[tool] === 'allow', had = rule(), saved = await saveConfigPartial({ toolAllowRules: { ...(state.config.toolAllowRules || {}), [tool]: 'allow' } });
      if (saved && (rule() || had)) toast(t(rule() ? 'permission.alwaysAllowed' : 'permission.alwaysTakenBack', { tool: humanizeToolName(tool) }), rule() ? 'ok' : '', rule() ? undefined : { label: t('common.gotIt'), onClick() {} });
    }
  };
  return modal;
}

// Wave 81: a decision made in the Preview global inbox must retire an already-open classic prompt
// without firing that prompt's cancel path (the authoritative command has already been delivered).
function resolveClassicPromptIntervention({ sessionId, interventionId, type } = {}) {
  const sid = String(sessionId || ''), id = String(interventionId || '');
  if (!id) return false;
  if (type === 'question') {
    const turn = sid ? activeTurns.get(sid) : null;
    if (turn?.answeredQuestions) turn.answeredQuestions.add(id);
  }
  // 135：先出队(队列持有的弹窗由它自己关,不走 cancel 路径);下面照旧兜住队列之外的老弹窗。
  const queued = promptQueue.has(id);
  promptQueue.settle(id);
  if (queued) return true;
  const selector = type === 'question' ? '.modal-backdrop.ask-modal' : '.modal-backdrop.permission-modal';
  const backdrop = [...document.querySelectorAll(selector)].find(node => {
    if (node.dataset.sessionId !== sid) return false;
    return type === 'question' ? node.dataset.questionId === id : node.dataset.interventionId === id;
  });
  if (!backdrop) return false;
  if (typeof backdrop.__close === 'function') backdrop.__close();
  else backdrop.remove();
  return true;
}

/* ---------------- v0.9-S5 (真流程 plan mode): plan approval card ---------------- */
// Set/clear the composer hint shown while the turn is paused awaiting a plan decision.
function setComposerHint(text) {
  const h = $('composerHint');
  if (h) h.textContent = text || '';
}
// POST the plan decision. approve (optionally with a note = 修改意见) or reject. Returns the parsed response.
function decidePlan(planId, decision, note) {
  const sid = state.currentSession?.id || '';
  return api('/api/plan/decision', { method: 'POST', body: JSON.stringify({ sessionId: sid, planId, decision, note: note || '' }) })
    .catch(e => { toast(t('plan.decision.failed', { reason: apiErrText(e) }), 'err'); return null; });
}
// v0.9-S6 (子代理): render/close the nested sub-agent card. `start` opens a collapsed <details> with an accent
// left bar and a 「🤖 子任务：<task 前 40 字>」head; its `body` hosts the sub-turn's nested tool cards (routed by
// subagentId in the tool_use/tool_result handlers). `end` stamps the head with ✓/✗ + a short conclusion note.
// The card lives in live.toolsWrap so it sits with the turn's other tool activity, and is tracked in
// live.subCards keyed by the subagentId so tool events find their host.
function workflowStatusLabel(status) {
  const key = {
    running: 'workflow.node.running',
    succeeded: 'workflow.node.succeeded',
    failed: 'workflow.node.failed',
    waiting: 'workflow.node.waiting',
  }[status];
  return key ? t(key) : (status || t('workflow.run.endedDefault'));
}

function handleAgentWorkflowEvent(evt, live) {
  var shouldAutoFocus = evt.action === 'start' || evt.action === 'resume';
  if (evt && evt.runId && typeof syncAgentRunsPolling === 'function') {
    // A provider-side orchestrate_agents run is a separate persisted run; focus it as soon as the stream announces it.
    if (shouldAutoFocus) {
      if (typeof wbState !== 'undefined' && wbState) {
        wbState.selectedRunId = String(evt.runId);
        wbState.selectedNodeId = null;
      }
    }
    syncAgentRunsPolling().then(function () {
      if (shouldAutoFocus && typeof wbSelectRun === 'function') wbSelectRun(String(evt.runId));
    }).catch(function () {});
  }
  const id = evt.id || '';
  if (evt.state === 'start') {
    const d = el('details', 'subagent-card'); d.open = true;
    const sum = el('summary', 'subagent-head');
    const background = evt.background === true; // 代理模式 v2:后台 run —— 本回合不等待,卡片标后台样式
    sum.append(el('span', 'sa-icon', '🕸️'), el('span', 'sa-title', t('workflow.run.title', { count: evt.nodeCount || 0 })), el('span', 'sa-status', background ? t('workflow.run.background', { count: evt.concurrency || 1 }) : t('workflow.run.running', { count: evt.concurrency || 1 })));
    if (background) { d.classList.add('sa-background'); d.open = false; }
    d.appendChild(sum);
    // 正文先放一句说明；background-tray.js paintCrewCards 按 runId 认出这张卡，把它换成「一人一行：在做什么」。
    const body = el('div', 'subagent-body'); body.append(el('span', 'workflow-note', t('workflow.run.description'))); d.appendChild(body);
    if (id) d.dataset.crewRun = String(id);
    live.toolsWrap.appendChild(d);
    live.workflowCards.set(id, { d, status: sum.querySelector('.sa-status'), done: 0, total: Number(evt.nodeCount) || 0 });
    return;
  }
  const host = live.workflowCards.get(id); if (!host) return;
  if (evt.state === 'heartbeat') {
    host.done = Math.max(host.done, Number(evt.completedNodes) || 0);
    host.status.textContent = t('workflow.run.heartbeat', {
      done: host.done, total: Number(evt.totalNodes) || host.total,
      seconds: Math.max(1, Math.round((Number(evt.elapsedMs) || 0) / 1000)),   // 谁在做什么由正文那几行说
    });
  } else if (evt.state === 'node_wrapup_requested') {
    host.status.textContent = t('workflow.run.wrapUpRequested', { nodeId: evt.nodeId || '' });
  } else if (evt.state === 'node_wrapup_forced') {
    host.status.textContent = t(evt.reason === 'hard_cap' ? 'workflow.run.wrapUpForcedCap' : (evt.reason === 'quiet' ? 'workflow.run.wrapUpForcedQuiet' : 'workflow.run.wrapUpForced'), { nodeId: evt.nodeId || '' });   // 说清是哪一种时限(总时长硬上限 / 收尾后没进展);老事件没有 reason 走原文案
  } else if (evt.state === 'node_retry') {
    host.status.textContent = t('workflow.run.retry', { nodeId: evt.nodeId || '', attempt: evt.attempt || 0, maxRetries: evt.maxRetries || 0 });
  } else if (evt.state === 'node_loop') {
    host.status.textContent = t('workflow.run.loop', { nodeId: evt.nodeId || '', iteration: evt.iteration || 0, maxIterations: evt.maxIterations || 0, count: evt.noProgressCount || 0 });
  } else if (evt.state === 'node_end') {
    host.done += 1;
    host.status.textContent = t('workflow.run.progress', { done: host.done, total: host.total, nodeId: evt.nodeId || '', status: workflowStatusLabel(evt.status) });
  } else if (evt.state === 'end') {
    const ok = evt.status === 'succeeded';
    host.d.classList.add(ok ? 'sa-ok' : 'sa-err');
    host.status.textContent = t('workflow.run.ended', { status: ok ? t('workflow.node.succeeded') : workflowStatusLabel(evt.status), succeeded: evt.succeeded || 0, failed: evt.failed || 0 });
    host.status.classList.add(ok ? 'ok' : 'err');
    if (ok) host.d.open = false;
  }
}
  return Object.freeze({
    buildModal,
    decide,
    decidePermission,
    permissionView,
    openPrompt,
    decidePlan,
    focusFirstInteractive,
    handleAgentWorkflowEvent,
    handlePermissionRequest,
    humanizeToolName,
    installFocusTrap,
    resolveClassicPromptIntervention,
    setComposerHint,
    settlePrompt, escapePrompt: () => promptQueue.escape(), promptWaiting: id => promptQueue.list().some(item => String(item.sessionId) === id) || Boolean(document.querySelector('.plan-card:not(.narrative-plan):not(.decided)')),   // 这条线程有提问、权限或计划在等
    showAskUserModal,
    // 135:组合根把那一条共用的事件流交进来(app.js 里事件流建在本域之后)。
    bindPromptQueueEvents: eventStream => {
      if (eventStream && typeof eventStream.setViewingProvider === 'function') {
        viewingStream = eventStream;
        eventStream.setViewingProvider(() => viewingTracker.current());
        viewingTracker.start();
      }
      startConsentLines(eventStream); return promptQueue.bindEventStream(eventStream);
    },
  });
}
