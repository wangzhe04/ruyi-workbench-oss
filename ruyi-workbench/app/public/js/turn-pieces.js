// What an answer is made of, piece by piece: words, thoughts, steps, helpers, plans, questions, what the person was asked and what went
// wrong. One list and one way to draw each kind, for the stored answer, for the row of a turn that is over (turn-row.js) and for a turn
// that is seen as snapshots. What a running turn draws from its events (chat-stream-runtime.js) are the same cards.
import { createPressGuard } from './prompt-press.js';
import { describePermission } from './permission-summary.js';
import { motionTitle } from './motion-card.js';
import { givenTo, namedQuestion } from './direct-question.js';
import { wasStopped } from './turn-error.js';
import { createStepFold, foldSteps } from './turn-folds.js';
import { createStoredCrew } from './turn-crew.js';
import { createPlanCard, createStatePill, planSays, remarkOf } from './turn-plan.js';
import { draw } from './turn-row.js';
import { normalizeTurnSegments, sameWords, steerAttachmentKey, turnToolAnchorId } from './turn-narrative.js';

// EC-D 56b: 插话在回合里的那一段。在跑的回合（chat-stream-runtime.js renderSteeredMessage）与存下来的用同一个，两边看起来一样。
// 原文走 textContent（不进 markdown，防 XSS 与引用断裂）。
const steerFrom = (text, attachments) => `steer ${text}${steerAttachmentKey(attachments)}`;
export function createSteerSegment({ el, t, attachmentStrip }) {
  return function buildNarrativeSteerSegment(text, attachments = []) {
    const seg = el('div', 'turn-segment narrative-steer');
    seg.dataset.steerAttachments = steerAttachmentKey(attachments); seg.madeFrom = steerFrom(text, attachments);
    seg.appendChild(el('span', 'steered-badge', t('chat.steer')));
    const bubble = el('div', 'bubble');
    bubble.textContent = String(text || '');
    seg.appendChild(bubble);
    const strip = attachmentStrip({ attachments });
    if (strip) seg.appendChild(strip);
    return seg;
  };
}

// 卡头上「·」后面那一小段：权限说工具（动作任务说它的标题），账本说进度。
function narrativeDetail(type, segment, asked, { t, humanizeToolName }) {
  if (type === 'permission') return asked?.title || (segment.toolName ? humanizeToolName(segment.toolName) : '');
  if (type === 'mission') {
    const total = Number(segment.total) || 0;
    return total ? t('narrative.missionProgress', { done: Number(segment.completed) || 0, total }) : (segment.goal || '');
  }
  return '';
}
// 体验走查 #4：服务端收尾时给待决权限／提问记的原因是英文代号（04 stopSession 的 `turn ${reason}` 等），
// 修前原样上屏（「已拒绝 · turn disconnected」）。认得的代号换成人话；认不出的照原样（不吞掉信息）。
function narrativeReasonText(note, t) {
  const raw = String(note || '').trim();
  const turn = raw.match(/^turn ([a-z_-]+)$/);
  const key = turn ? `narrative.reason.turn.${turn[1]}`
    : raw === 'session ended' ? 'narrative.reason.sessionEnded'
    : raw === 'Ruyi turn cancelled' ? 'narrative.reason.turn.cancelled'
    : raw === 'permission prompt timed out' ? 'narrative.reason.timedOut'
    : raw === 'denied by user' ? 'narrative.reason.denied'
    : /^Kimi cancelled the /.test(raw) ? 'narrative.reason.kimiCancelled' : '';
  if (!key) return raw;
  const text = t(key);
  return text && text !== key && text !== `[${key}]` ? text : raw;
}

// A question, a permission and the ledger of a task.
export function createStateCards({ el, t, tCount, humanizeToolName, decidePermission, permissionView, openPrompt }) {
  const narrativeStatePill = createStatePill({ el, t });
  function narrativeQuestionCard(segment) {
    const card = el('div', 'msg-note narrative-question narrative-state-card');
    card.dataset.segmentKey = String(segment.questionId || segment.id || '');
    const questions = Array.isArray(segment.questions) ? segment.questions : [];
    const labels = questions.map(q => q && (namedQuestion(q) || q.prompt || q.label)).filter(Boolean);
    const title = el('div', 'narrative-state-head');
    title.append(el('span', '', labels.length ? t('chat.questionSegmentLabeled', { label: t('chat.questionSegment'), questions: labels.join(' / ') }) : t('chat.questionSegment')), narrativeStatePill(segment.status));
    card.append(title);
    const given = segment.answerSummary, note = given || givenTo(segment), line = note && el('div', 'narrative-state-note' + (given ? ' is-answer' : ''), note); if (line) card.append(line);
    // 「铜价按哪一天的收盘价算？: 9 月 30 日」 The program joins question and answer with a colon; the new look leaves it out after a question mark (look-answers.js answered).
    if (given) line.said = questions.reduce((words, q) => { const asked = String(q && (namedQuestion(q) || q.prompt || q.label) || '').replace(/\s+/g, ' ').trim(); return /[？?]$/.test(asked) && words.split(asked + ': ').length === 2 ? words.replace(asked + ': ', () => asked + ' ') : words; }, given);
    return card;
  }
  function narrativeSemanticCard(segment, reading = false) {   // reading：只读的那一处（管家右栏「过程」）不画决定按钮，也不等它
    const type = String(segment.type || 'note');
    const settledPermission = type === 'permission' && ['allowed', 'approved'].includes(String(segment.status || ''));
    const card = el('div', `narrative-state-card narrative-${type}${settledPermission ? ' is-settled' : ''}`);
    if (type === 'permission' && segment.status === 'denied') card.refusal = segment;
    card.dataset.segmentKey = String(segment.requestId || segment.missionId || segment.id || ''); if (type === 'mission') card.goals = { done: Number(segment.completed) || 0, total: Number(segment.total) || 0 };   // look-steps.js
    const titleKey = {
      permission: 'narrative.permission',
      mission: 'narrative.mission',
    }[type] || 'narrative.event';
    const asked = type === 'permission' && segment.job ? describePermission(segment, { t, tCount }) : null;   // 动作任务：说它的标题，不说工具名
    const detail = narrativeDetail(type, segment, asked, { t, humanizeToolName });
    const head = el('div', 'narrative-state-head');
    head.append(el('span', 'narrative-state-title', `${t(titleKey)}${detail ? ' · ' + detail : ''}`), narrativeStatePill(segment.status));
    card.append(head);
    if (segment.note) card.append(el('div', 'narrative-state-note', narrativeReasonText(segment.note, t)));
    if (!reading && type === 'permission' && String(segment.status || '') === 'pending' && segment.requestId && typeof decidePermission === 'function') card.append(askHere(String(segment.requestId), asked));
    return card;
  }
  // 走查 #5：弹窗被关掉之后，对话里只剩一张「等待决定」的折叠卡，要自己去找右下角的小胶囊。待决时就地给两枚按钮，
  // 与弹窗走同一条 decide（结果事件到了，这张卡会被整张重画成「已允许／已拒绝」，按钮随之消失）。
  function askHere(id, asked) {
    const box = el('div', 'narrative-perm'), press = createPressGuard();
    // 与小窗同一条判据：整件事都写在这张卡上才给「允许」，否则先点开看。
    const paint = view => {
      const actions = el('div', 'narrative-perm-actions'), allow = el('button', 'primary', t(view?.complete ? 'permission.allow' : 'promptQueue.row.details')), deny = el('button', '', t('permission.deny'));
      allow.type = deny.type = 'button';
      press.watch(allow, id); press.watch(deny, id);
      const decide = behavior => async event => {
        if (!press.accepts(id, event)) return;   // 「看详情」刚换成「允许」的那一下不算
        allow.disabled = true; deny.disabled = true;
        // decidePermission 返回 false = 请求没送达(网络 / 落盘失败),申请还在等:恢复按钮让用户再点。
        // 成功(或已了结)时保持禁用 —— 结果事件到了这张卡会被整张重画。老形状(无返回值)按成功算。
        let ok = true;
        try { ok = await decidePermission(id, behavior); } catch { ok = false; }
        if (ok === false) { allow.disabled = false; deny.disabled = false; }
      };
      allow.addEventListener('click', view?.complete ? decide('allow') : () => { void openPrompt?.(id); });
      deny.addEventListener('click', decide('deny'));
      actions.append(allow, deny);
      box.replaceChildren(...(view ? [view.text, view.brief, view.folder, view.note, view.warning ? '⚠ ' + view.warning : ''] : []).filter(Boolean).map(line => el('div', 'narrative-state-note', line)), actions);
    };
    const known = permissionView(id);
    paint(known || (asked?.title ? asked : null));
    // 这张卡常常比队列先画出来：队列知道了再把话说全。
    if (!known) {
      const learn = event => {
        if (String(event.detail?.id || '') !== id) return;
        document.removeEventListener('ruyi:prompt-offered', learn);
        paint(permissionView(id));
        press.changed();
      };
      document.addEventListener('ruyi:prompt-offered', learn);
    }
    return box;
  }
  return { narrativeQuestionCard, narrativeSemanticCard };
}

// How a step went, as far as its card says it. The card of a running turn gets the same mark with its result (chat-stream-runtime.js).
export const stepFrom = (id, status, what = 'result') => `step ${id} ${status} ${what}`;

// piece: { key, from, make(), stored(node) }. key: its number in the turn. from: what it is drawn from, where that is known beforehand; what
// says the same is not drawn a second time (turn-row.js), unless its node does not agree with it (`agrees`). stored: what a piece gets that stands on the page already and is now to be found
// in the thread. renew(node): it takes on the newer state itself, if it can. A step has more: its number (`step`), how it went (`status`), with which others it was asked for (`batch`), and its line in
// the record of the turn (`record`).
export function createTurnPieces(deps) {
  const { el, t, tCount, renderMarkdown, highlightIn, wrapPreWithCopy, toolCard, thinkingPanel, settleLiveThinking, safeStringify, metaFromMessage, writeWords, bindMermaidDocument, bindDisclosureSource, questionCard, semanticCard, steerSegment, turnFailureCard, compact } = deps;
  const planCard = createPlanCard({ el, t, renderMarkdown, highlightIn }), { storedCrew, recordCard } = createStoredCrew({ el, t, wrapPreWithCopy });

  // `source`: where the message lies, for what is copied out of it. over: its turn has ended. Second in the answer: the records of agents of
  // Claude Code that have no segment.
  function turnPieces(msg, { idScope = '', source = null, over = true, reading = false } = {}) {
    const tools = new Map(), indices = new Map();
    if (Array.isArray(msg.toolCalls)) msg.toolCalls.forEach((tc, i) => { if (tc) { tools.set(String(tc.id || ''), tc); indices.set(tc, i); } });
    const crew = storedCrew({ segments: normalizeTurnSegments(msg), records: (Array.isArray(msg.nativeAgents) ? msg.nativeAgents : []).filter(Boolean), tools, over }), segments = crew.flow;
    if (source) msg.segments.forEach((segment, i) => indices.set(segment, i));
    const pieces = [], kimiPlans = new Map(), put = (key, make, more) => pieces.push({ key, make, ...more });
    const at = (slot, segmentIndex) => source && { ...source, slot, segmentIndex };
    for (let i = 0; i < segments.length;) {
      const segment = segments[i++], { type } = segment, key = JSON.stringify([type, segment.id || i, segment.toolCallId]), text = String(segment.text || '');
      if (type === 'tool') pieces.push({ key, ...step(msg, segment, tools, { idScope, source, indices }) });
      else if (type === 'text') { const where = at('segment-text', indices.get(segment)); put(key, () => wordsBubble(text, where), { from: `words ${text}`, stored: bubble => where && bindMermaidDocument(bubble, where, text) }); }
      else if (type === 'steer') put(key, () => steerSegment(segment.text, segment.attachments || []), { from: steerFrom(segment.text, segment.attachments || []), stored: node => { node.querySelector('.steered-badge').textContent = t('chat.steer'); } }); // 刷新后插话与附件同源。
      else if (type === 'thinking') pieces.push({ key, ...thought(text, segment.id, !over && i === segments.length) });
      else if (type === 'plan') {
        const kimi = segment.readOnly === true && segment.source === 'kimi-acp' && String(segment.planId || ''), before = kimi ? kimiPlans.get(kimi) : null;
        // A removal/update may carry only planId + status. Merge it with the last snapshot so static replay
        // preserves the same markdown/path that live rendering retained when those fields were omitted.
        const plan = before ? { ...before.plan, ...segment } : segment, remark = remarkOf(segment, segments[i]); if (remark) i += 1;
        const index = typeof segment.markdown === 'string' ? indices.get(segment) : before?.index, bind = source && Number.isSafeInteger(index) ? (body, words) => bindMermaidDocument(body, at('segment-markdown', index), words) : undefined;
        const said = remark ? { ...plan, note: remark } : plan, who = metaFromMessage(msg) || {}, more = { from: planSays(said, who, over), make: () => planCard(said, { who, over, bind }).card, stored: card => bind?.(card.querySelector('.plan-card-body'), String(said.markdown || '')) };
        if (before) Object.assign(before.piece, more); else put(key, more.make, more);   // the newest state stands where the plan first stood
        if (kimi) kimiPlans.set(kimi, { piece: before?.piece || pieces.at(-1), plan, index });
      }
      else if (type === 'question') put(key, () => questionCard(segment), { from: over ? undefined : JSON.stringify(segment) });
      else if (type === 'workflow') put(key, () => crew.team(segment));
      else if (type === 'permission' || type === 'mission') put(key, () => semanticCard(segment, reading), { from: over ? undefined : JSON.stringify(segment) });
      else if (type === 'note') put(key, () => el('div', 'msg-note', t('chat.planNoteContinued', { text })));
      else if (type === 'error') put(key, () => turnFailureCard(segment, msg) || el('div', 'msg-error', text));
      else if (type === 'subagent') put(key, () => crew.helper(segment));
    }
    return { pieces, agentsLeft: crew.left() };
  }
  function wordsBubble(text, source) {
    const bubble = el('div', 'bubble');
    writeWords(bubble, text, source ? () => bindMermaidDocument(bubble, source, text) : undefined);
    return bubble;
  }
  // goesOn: nothing stands behind it yet, so it is still being written: open, and it follows its end. The same panel goes on with it (`renew`)
  // and is shut when it is over, unless he has opened or shut it himself or is at something in it.
  function thought(text, segment, goesOn) {
    const atEnd = body => body.scrollHeight - body.scrollTop - body.clientHeight < 36;
    const make = () => {
      const panel = thinkingPanel(text, goesOn), { d } = panel; d.panel = panel; if (segment) d.dataset.segment = segment;   // segment: see carryOver
      if (goesOn) { d.open = true; panel.summary.addEventListener('click', () => { panel.userToggled = true; }); }
      return d;
    };
    const renew = ({ panel }) => {
      const { body } = panel, said = body.textContent, follows = atEnd(body); if (!text.startsWith(said)) return false;
      if (!follows && panel.d.open) panel.userToggled = true;
      if (text !== said) body.append(text.slice(said.length));
      if (goesOn) panel.setLive(true); else settleLiveThinking({ thinkingPanelObj: panel });
      if (goesOn && follows) body.scrollTop = body.scrollHeight;
      return true;
    };
    return { make, renew, stored: node => { if (segment) node.dataset.segment = segment; }, from: `${goesOn ? 'thinks' : 'thought'} ${text}` };
  }
  function step(msg, segment, tools, { idScope, source, indices }) {
    const tc = tools.get(String(segment.toolCallId || '')) || { id: segment.toolCallId, name: segment.name || 'tool' };
    // 按了停止（或进程没了）时还在跑的那一步没有结果，也不会再有：给卡片一个 'cancelled'，不让它一直画成「运行中…」。
    const shown = { ...tc, isError: segment.status === 'error' || tc.isError === true, ...(segment.status === 'cancelled' && tc.result === undefined ? { status: 'cancelled', why: t(wasStopped(msg) ? 'chat.stoppedByYou' : 'chat.toolCutOff') } : {}),
      ...(Number.isFinite(segment.durationMs) ? { durationMs: segment.durationMs } : {}) };
    const status = segment.status || (shown.isError ? 'error' : 'done'), id = segment.toolCallId || tc.id, anchorId = turnToolAnchorId(id, `${idScope ? idScope + '-' : ''}${msg.turnSeq || msg.createdAt || ''}`);
    const cut = shown.status === 'cancelled', where = source && indices.has(tc) && { ...source, toolIndex: indices.get(tc), toolId: tc.id, toolName: tc.name };
    const make = () => {
      const card = toolCard(shown, where).d;
      if (anchorId !== 'turn-tool-') card.id = anchorId; card.dataset.step = String(id || ''); card.call = tc;   // step, answer: see carryOver
      return card;
    };
    const stored = card => {
      card.id = anchorId; card.call = tc;
      const clock = card.querySelector('.tc-dur'), duration = Number.isFinite(shown.durationMs) ? `· ${(shown.durationMs / 1000).toFixed(1)}s` : '';
      if (clock && clock.textContent !== duration) clock.textContent = duration;
      if (!where) return;
      const [input, result] = card.querySelectorAll('.tc-detail > .tc-pre-wrap > pre');
      if (tc.input !== undefined) bindDisclosureSource(input, { ...where, slot: 'tool-input' }, safeStringify(tc.input));
      if (tc.result !== undefined) bindDisclosureSource(result, { ...where, slot: 'tool-result' }, safeStringify(tc.result));
    };
    const agrees = ({ call }) => call === tc || Boolean(call && call.name === tc.name && sameWords(call.input, tc.input) && sameWords(call.result, tc.result) && call.inputPreview === tc.inputPreview);
    return { step: String(id || ''), batch: segment.batchId, make, stored, agrees, status: cut ? 'error' : status, record: { tc: shown, status, anchorId },   // 停在半路的不收进「已完成 N 步」
      from: cut ? undefined : stepFrom(id, status, tc.result === undefined ? tc.inputPreview || '' : undefined) };
  }
  // All of them, drawn in one go. finished: the turn is over. take(piece): one that stands on the page and says the same.
  function drawPieces(pieces, finished, take = () => null) {
    const narrative = el('div', 'turn-narrative');
    for (let i = 0; i < pieces.length;) {
      if (!pieces[i].record) { const piece = pieces[i++]; narrative.append(take(piece) || draw(piece)); continue; }
      const stretch = [];
      while (pieces[i]?.record) { const piece = pieces[i++]; stretch.push({ card: take(piece) || draw(piece), status: piece.status }); }
      // A long tool-only stretch stays constant-height. Failures remain outside and split the completed
      // groups, preserving their chronological position instead of being swallowed by the fold.
      for (const { fold, steps } of foldSteps(stretch)) {
        if (!fold) { narrative.append(steps[0].card); continue; }
        const group = createStepFold({ el, label: count => tCount('tool.group.completed', count) }); group.add(steps); narrative.append(group.node);
      }
    }
    compact(narrative, { finished });
    return narrative;
  }
  return { turnPieces, drawPieces, recordCard };
}
