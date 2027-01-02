// Wave 54: pure helpers for the ordered turn narrative.
// Keeping identity, signatures and scroll anchoring outside app.js lets static re-entry, locale refreshes
// and live mounting share the same rules without importing UI globals into this module.

export function normalizeTurnSegments(message) {
  return message && Array.isArray(message.segments)
    ? message.segments.filter(segment => segment && typeof segment.type === 'string')
    : [];
}

export function turnToolAnchorId(toolCallId, scope) {
  const prefix = String(scope || '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48);
  const call = String(toolCallId || '').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 72);
  return `turn-tool-${prefix ? prefix + '-' : ''}${call}`;
}

export function messageDomKey(message, index, sessionId) {
  const msg = message || {};
  const explicit = String(msg.id || '').trim();
  if (explicit) return `${sessionId || 'session'}:${explicit}`;
  return [
    sessionId || 'session',
    String(msg.turnSeq ?? ''),
    String(msg.role || 'message'),
    String(msg.createdAt || ''),
    String(index ?? ''),
  ].join(':');
}

const messageObjectIds = new WeakMap();
let messageObjectSeq = 0;
export function messageRenderSignature(message, locale) {
  // Persisted message objects are immutable in the UI. Identity therefore gives us an O(1) invalidation
  // key; a server reload creates fresh objects, while a locale change changes the prefix. Never stringify
  // tool results here—one result can be megabytes and would negate incremental rendering.
  if (!message || typeof message !== 'object') return `${locale || ''}:empty`;
  let id = messageObjectIds.get(message);
  if (!id) { id = ++messageObjectSeq; messageObjectIds.set(message, id); }
  return `${locale || ''}:${id}`;
}

// A running turn owns an optimistic user row until the server-side row for THAT turn appears. Looking for
// any equal text is unsafe (a user may send the same prompt twice); compare the newest real user row and the
// turn sequence captured before sending. This helper is shared by static reconciliation and live remounting.
export function activeTurnUserIsPersisted(messages, turn) {
  if (!turn || !Array.isArray(messages)) return false;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (!message || message.role !== 'user' || message.steered) continue;
    // A turn that was started elsewhere has no text of its own here: its number decides.
    const persistedSeq = Number(message.turnSeq), initialSeq = Number(turn.initialTurnSeq);
    if (!turn.following && String(message.content || '') !== String(turn.message || '')) {
      if (persistedSeq > initialSeq) continue;   // a later round of the same run (06e) has words of its own; the ones of the person stand further up
      return false;
    }
    if (Number.isFinite(persistedSeq) && Number.isFinite(initialSeq)) return persistedSeq > initialSeq;
    const created = Date.parse(message.createdAt || '');
    return Number.isFinite(created) && created >= (Number(turn.startedAt) || 0) - 5000;
  }
  return false;
}

// Long-history responsiveness: a window sized only by message count still freezes when a handful of
// messages contain giant tool payloads or answers. Estimate a bounded render weight without serializing
// whole objects (JSON.stringify on a multi-MB tool result would itself be the stall), then keep the fresh
// tail inside both a row cap and a content budget. Explicit "load earlier" still reaches every row.
export const MESSAGE_WINDOW_RENDER_BUDGET = 220_000;
export const MESSAGE_WINDOW_MIN_TAIL = 12;

function boundedValueWeight(value, remaining, depth = 0, seen = new WeakSet()) {
  if (remaining <= 0 || value == null) return 0;
  if (typeof value === 'string') return Math.min(remaining, value.length);
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return Math.min(remaining, 16);
  if (typeof value !== 'object' || depth >= 5) return Math.min(remaining, 32);
  if (seen.has(value)) return 0;
  seen.add(value);
  let total = 0;
  const values = Array.isArray(value) ? value : Object.values(value);
  for (const item of values) {
    const weight = boundedValueWeight(item, remaining - total, depth + 1, seen);
    total += weight;
    if (total >= remaining) break;
  }
  return total;
}

export function estimateMessageRenderWeight(message, cap = MESSAGE_WINDOW_RENDER_BUDGET + 1) {
  return boundedValueWeight(message, Math.max(1, Number(cap) || 1));
}

export function weightedMessageTailStart(messages, options = {}) {
  const rows = Array.isArray(messages) ? messages : [];
  const maxMessages = Math.max(1, Number(options.maxMessages) || 120);
  const minMessages = Math.min(maxMessages, Math.max(1, Number(options.minMessages) || MESSAGE_WINDOW_MIN_TAIL));
  const budget = Math.max(1, Number(options.budget) || MESSAGE_WINDOW_RENDER_BUDGET);
  const countFloor = Math.max(0, rows.length - maxMessages);
  let start = rows.length;
  let weight = 0;
  for (let index = rows.length - 1; index >= countFloor; index--) {
    const next = estimateMessageRenderWeight(rows[index], budget - weight + 1);
    const included = rows.length - index;
    if (included > minMessages && weight + next > budget) break;
    weight += next;
    start = index;
  }
  return Math.max(countFloor, start);
}

// How many messages before `start` come with one press on "earlier": `most` of them, and no more than three times what the end of the thread is allowed to weigh. 120 long answers at once held the page for more than half a second.
export const earlierStep = (messages, start, most) => start - weightedMessageTailStart((Array.isArray(messages) ? messages : []).slice(0, start), { maxMessages: most, budget: 3 * MESSAGE_WINDOW_RENDER_BUDGET });

// Whoever stands at the end of a thread no longer needs what he had opened further up (`opened`: from which message on; null: nothing). Each time the thread is drawn a piece of it goes
// back behind "earlier": else a thread would keep all of it, and every turn that comes, for as long as it stays open.
export const openedLess = (opened, tail, step) => opened === null || opened + step >= tail ? null : opened + step;

// The answer of turn `turnSeq` stands in the thread. (An answer without a number, of a turn that could not begin, counts by its place.)
export function turnIsStored(messages, turnSeq) {
  const rows = Array.isArray(messages) ? messages : [], from = turnSeq > 0 ? rows.findIndex(row => Number(row?.turnSeq) >= turnSeq) : -1;
  return from >= 0 && rows.slice(from).some(row => row?.role === 'assistant');
}

// Did the turn change a file, leave something behind or run a command? An error card says so when it did not.
export function turnTouched(summary) {
  return (Array.isArray(summary?.filesChanged) && summary.filesChanged.length > 0)
    || (Array.isArray(summary?.artifacts) && summary.artifacts.some(artifact => artifact && artifact.path && !artifact.reverted))
    || (Number(summary?.commands) || 0) > 0;
}

// What the card of the changes says, whether it is told by the turn at its end or stands in the thread (turn-row.js `madeFrom`).
export const changesFrom = ({ type, traceId, ...summary }) => 'changes ' + JSON.stringify(summary);

// A thread that is read again brings every message as a new object. Is it the one of before? No copy, no text of a large result written out,
// and the first difference ends it.
export function sameWords(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  // Copy validation compares the serialized source, including property order.
  const keys = Object.keys(a), other = Object.keys(b);
  return keys.length === other.length && keys.every((key, i) => key === other[i] && sameWords(a[key], b[key]));
}

// What the server notes on a plan whose turn ended before anybody decided it (04 clearPendingPlans, 07 requestPlanApproval). Nobody
// turned it down, and its card says so (turn-plan.js).
export const planEndedWithTurn = note => /^(?:turn [a-z_-]+|Ruyi turn cancelled|session ended|plan approval timed out)$/.test(String(note || ''));

// Persisted steering is stored as a user row for compatibility and, in newer sessions, also embedded in
// the following assistant narrative. Both classic chat and Preview's raw lens consume this same filter so
// the second shell cannot drift into a duplicate-message interpretation.
export function visibleSessionMessageEntries(messages, start = 0, options = {}) {
  const rows = Array.isArray(messages) ? messages : [];
  const activeTurnSeq = Number(options.activeTurnSeq);
  const hasLiveTurn = options.hasLiveTurn === true;
  const answered = new Set(), inAnswers = new Map(), sentence = (text, attachments) => JSON.stringify([String(text || ''), steerAttachmentKey(attachments || [])]);   // turnSeq -> the sentences that its answer shows
  for (const message of rows) {
    const segments = message?.role === 'assistant' && Array.isArray(message.segments) ? message.segments : [];
    const steers = segments.filter(segment => segment?.type === 'steer');
    for (const segment of segments) if (segment?.type === 'question' && segment.status === 'answered') answered.add(segment.questionId);
    const turnSeq = Number(message?.turnSeq != null ? message.turnSeq : message?.turnSummary && message.turnSummary.turnSeq);
    if (steers.length && Number.isFinite(turnSeq)) inAnswers.set(turnSeq, [...(inAnswers.get(turnSeq) || []), ...steers.map(segment => sentence(segment.text, segment.attachments))]);
  }
  // What the model of its turn has not certainly read stands by itself (05b settleWords): unheard, or heardIn once a later turn has read it. In an older thread the answer may have it all the same.
  const apart = message => message.unheard || message.heardIn;
  const spare = new Map();   // how often the answer has a sentence beyond the rows that were read
  const standsAlone = message => {
    if (!apart(message)) return false;
    const turnSeq = Number(message.turnSeq), its = sentence(message.content, message.attachments), same = key => key === its, key = turnSeq + its;
    if (!spare.has(key)) spare.set(key, inAnswers.get(turnSeq).filter(same).length - rows.filter(row => row?.steered && !apart(row) && Number(row.turnSeq) === turnSeq && same(sentence(row.content, row.attachments))).length);
    spare.set(key, spare.get(key) - 1);
    return spare.get(key) < 0;
  };
  // A turn is drawn once. While a live shell draws the turns from `liveFrom` on, their stored answers wait: an answer is written
  // down before the stream of its turn ends, and whoever reads the thread in between has both.
  const liveStart = options.liveFrom > 0 ? rows.findIndex(row => Number(row?.turnSeq) >= options.liveFrom) : -1;
  const visible = [];
  for (let index = Math.max(0, Number(start) || 0); index < rows.length; index++) {
    if (index === options.gap?.start && index < options.gap.end) {
      index = options.gap.end - 1;
      continue;
    }
    const message = rows[index];
    // 2026-09-24(用户:「后台任务完成后，会话中会多出显示很多内容，不用让用户看到」):后台任务完成回执
    // (backgroundJobId 那条 system 行,带最多 6000 字输出)只留在数据里 —— 模型下一回合照样读得到
    // (09 的 drainBackgroundJobs),完成时的 toast 与后台任务条照旧;对话流里不再画这一行。
    // A file that this thread stored may be gone (06g): that line is meant for the person.
    if (message && message.backgroundJobId && !message.folderNote) continue;
    if (liveStart >= 0 && index >= liveStart && message?.role === 'assistant') continue;
    if (message && message.steered) {
      const turnSeq = Number(message.turnSeq);
      if ((hasLiveTurn && Number.isFinite(activeTurnSeq) && turnSeq === activeTurnSeq)
        || (message.nativeQuestionId ? !message.unheard && answered.has(message.nativeQuestionId)
          : Number.isFinite(turnSeq) && inAnswers.has(turnSeq) && !standsAlone(message))) continue;
    }
    visible.push({ message, index });
  }
  return visible;
}

// Which files came with a sentence that the person has added to a turn. The same words with other files are another sentence.
export function steerAttachmentKey(attachments) {
  return attachments.length ? JSON.stringify(attachments.map(a => [a.id || '', a.name || ''])) : '';
}

// follows: the person follows the end. Whoever has turned up a little is near it, and is not taken there.
export function captureScrollAnchor(container, follows = true) {
  if (!container) return null;
  const atBottom = follows && container.scrollHeight - container.scrollTop - container.clientHeight < 120;
  if (atBottom) return { atBottom: true };
  const top = container.getBoundingClientRect().top;
  const rows = container.querySelectorAll('[data-message-key]');
  for (const row of rows) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom >= top) return { atBottom: false, key: row.dataset.messageKey || '', offset: rect.top - top, scrollTop: container.scrollTop };
  }
  return { atBottom: false, scrollTop: container.scrollTop };
}

export function restoreScrollAnchor(container, anchor) {
  if (!container || !anchor) return;
  if (anchor.atBottom) { container.scrollTop = container.scrollHeight; return; }
  if (anchor.key) {
    const row = Array.from(container.querySelectorAll('[data-message-key]'))
      .find(item => item.dataset.messageKey === anchor.key);
    if (row) {
      const top = container.getBoundingClientRect().top;
      container.scrollTop += row.getBoundingClientRect().top - top - Number(anchor.offset || 0);
      return;
    }
    // keyed 锚点行被窗口化渲染丢弃（长会话重渲染窗口前移）时不再静默 no-op —— 那会让视口
    // 停在 replaceChildren 后的残留位置（常被 clamp 到窗口顶部，即"回退到历史约一半"）。
    // 用捕获时记录的数值 scrollTop 兜底，至少保持原阅读位置附近。
    if (Number.isFinite(anchor.scrollTop)) {
      container.scrollTop = Math.min(anchor.scrollTop, Math.max(0, container.scrollHeight - container.clientHeight));
      return;
    }
    return;
  }
  if (Number.isFinite(anchor.scrollTop)) container.scrollTop = anchor.scrollTop;
}
