// A thread as it was said and done, drawn by the message renderer of the workbench, for reading (155, 3.2). The steward's
// column shows it as its page "process"; the workbench draws its own list (session-experience.js), message by message with
// the same function, so both say the same words.
//
// Reading means: nothing here changes a thread, answers for the user or sends anything. A message can contain buttons that
// do (retry, go on, allow, rewind ...), and they act on the thread the workbench has open, which is another one. So only
// the buttons that are known to be harmless stay. One that is added later is not here until somebody puts it on this list.
import { state, MSG_WINDOW_STEP, MSG_WINDOW_TAIL } from './state.js';
import { el } from './util.js';
import { getLocale, t } from './i18n.js';
import { earlierStep, messageDomKey, messageRenderSignature, openedLess, sameWords, visibleSessionMessageEntries, weightedMessageTailStart } from './turn-narrative.js';
import { carryOver, holdMarked, putChildren } from './turn-row.js';
import { nothingChosen, releaseMessage } from './look-answers.js';

export const HARMLESS_BUTTONS = Object.freeze(['.copy-code', '.chat-file-link', '.hl-card-open', '.turn-record-jump', '.msg-attachment-thumb', '.diff-expand',
  '.tc-res-more', '.tool-image-toggle', '.load-earlier', '.privacy-copy-options > button', '.reference-start']);

// 132a（53 号文 §1；用户 2026-09-21 反馈后重设计）：委托书线程的【第一条】消息 ——
// 气泡正文只印【用户原话】（它本来就是用户说的话），管家补充收进气泡里一个 <details>，
// `<steward-brief …>` 围栏标签不上屏。开合按线程记在内存，刷新回默认合上。
// 三条纪律：① 只认 session.brief（用户自己开的线程没有委托书，一个字不动）；② 幂等（行按 renderSignature 复用）；
// ③ 改的是显示不是数据 —— session.messages[0].content 仍是整段原件，回退／检查点／复制读的都是它。
// （2026-09-22：线程头下那条委托书横幅已按用户拍板整条退役 —— 委托内容本就留在历史第一条消息里，
// 这个折叠块就是它现在的唯一界面形态。3.2 起两个视角都画它，所以住在这里。）
const COMMISSION_FENCE_OPEN = '<steward-brief added-by="steward">';
const originalOpenIn = new Set();   // 哪几条线程上用户把管家补充展开着（sessionId 表，不是单个游标）
function threadCommissionOriginalText(session) {
  const brief = (session && session.brief && typeof session.brief === 'object') ? session.brief : null;
  return String((brief && brief.userText) || '').trim();
}
function commissionedFirstMessage(message, index, session) {
  if (index !== 0 || !message || message.role !== 'user') return null;
  const userText = threadCommissionOriginalText(session);
  const content = String(message.content || '');
  if (!userText || !content.startsWith(userText) || !content.includes(COMMISSION_FENCE_OPEN)) return null;
  const brief = session.brief;
  const fields = (brief && brief.fields && typeof brief.fields === 'object') ? brief.fields : null;
  const count = fields ? ['acceptance', 'context', 'preferences', 'constraints'].reduce((n, k) => n + (Array.isArray(fields[k]) ? fields[k].length : 0), 0) : 0;
  return { userText, supplement: String(brief.supplement || ''), count };
}
export function decorateCommissionedFirstMessage(row, message, index, session) {
  const info = commissionedFirstMessage(message, index, session);
  const bubble = row && row.querySelector('.bubble');
  if (!info || !bubble) return false;
  const open = originalOpenIn.has(String((session && session.id) || ''));
  let fence = bubble.querySelector('details.brief-fence');
  if (!fence) {
    bubble.textContent = info.userText;
    fence = document.createElement('details');
    fence.className = 'brief-fence';
    const summary = document.createElement('summary');
    summary.textContent = info.count ? t('threadCommission.fenceSummary', { count: info.count }) : t('threadCommission.fenceSummaryPlain');
    const pre = document.createElement('pre');
    pre.className = 'brief-fence-body';
    pre.textContent = info.supplement;
    fence.append(summary, pre);
    fence.addEventListener('toggle', () => {
      const id = String(row.dataset.sessionId || (state.currentSession && state.currentSession.id) || '');
      if (fence.open) originalOpenIn.add(id); else originalOpenIn.delete(id);
    });
    bubble.appendChild(fence);
    row.classList.add('is-commissioned');
  }
  if (fence.open !== open) fence.open = open;
  return true;
}

export function createThreadTranscript({ renderStaticMessage, highlightIn = () => {} }) {
  let shownFor = '', from = null, host = null, current = null;
  // Also check replacements that wait for a text selection to be released.
  function prepare(node) {
    for (const button of node.querySelectorAll('button')) if (!button.matches(HARMLESS_BUTTONS.join())) button.remove();
  }
  // A window over a long thread: the end of it, and more on request.
  function windowStart(messages, atEnd) {
    const tail = Math.max(0, messages.length - MSG_WINDOW_TAIL, weightedMessageTailStart(messages, { maxMessages: MSG_WINDOW_TAIL }));
    if (from !== null && atEnd && nothingChosen() && !host.querySelector(':focus')) from = openedLess(from, tail, MSG_WINDOW_STEP);
    return from === null ? tail : Math.min(from, tail);
  }
  function earlier(start, again) {
    const step = earlierStep(current.messages, start, MSG_WINDOW_STEP), more = el('button', 'load-earlier', t('chat.loadEarlier', { count: step, remaining: start }));
    more.type = 'button';
    more.onclick = () => { from = start - step; again(); };
    return more;
  }
  // `running`: the turn that is being worked on is not among the messages yet. A line says so.
  // `atEnd`: the person stands at the end of it.
  function paint(target, session, { running = false, atEnd = false } = {}) {
    if (host !== target || shownFor !== session.id) { host = target; shownFor = session.id; from = null; host.replaceChildren(); }
    host.dataset.reading = '';
    current = session;
    const messages = Array.isArray(session.messages) ? session.messages : [], start = windowStart(messages, atEnd), nodes = [];
    const rows = createTranscriptRows(host, session, renderStaticMessage, { readonly: true, reading: true, running, prepare, idScope: 'reading', shown: () => current });
    if (start > 0) nodes.push(earlier(start, () => paint(target, session, { running })));
    for (const { message, index } of visibleSessionMessageEntries(messages, start)) {
      const row = rows.draw(message, index);
      decorateCommissionedFirstMessage(row, message, index, session);
      nodes.push(row);
    }
    if (!messages.length && !running) nodes.push(el('p', 'transcript-note muted', t('threadProcess.empty')));
    if (running) nodes.push(el('p', 'transcript-note muted', t('threadProcess.running')));
    rows.put(nodes);
    highlightIn(host);
  }
  // Another thread, or this one could not be read: nothing of the thread before stays on the screen.
  function clear(target, text = '') {
    host = target; shownFor = ''; current = null;
    host?.replaceChildren(...(text ? [el('p', 'transcript-note muted', text)] : []));
  }
  return Object.freeze({ paint, clear });
}

// Both views update the rows in place. A stream identifies its answers by trace, a snapshot by turn number.
export function createTranscriptRows(box, session, render, options = {}) {
  const standing = Array.from(box.children), marked = holdMarked(box), settles = [];
  const known = new Map(standing.filter(row => row.dataset.messageKey).map(row => [row.dataset.messageKey, row]));
  const leaving = standing.filter(row => row.dataset.turnOf === session.id), hands = new Map();
  const said = standing.filter(row => row.matches('.message.user:not([data-message-key]):not([data-steered])') && row.dataset.sessionId === session.id);
  const snapshot = !options.running && leaving.find(row => !row.answers);
  const last = snapshot && session.messages?.findLast(message => message?.role === 'assistant' && message.turnSeq === snapshot.turnSeq);
  function liveRow(message) {
    if (!message) return;
    if (message.role === 'assistant') return message === last ? snapshot : leaving.find(row => row.answers?.has(message.traceId));
    if (message.role === 'user' && !message.steered && !message.overtaken) return said.find(row => row.drawn?.message.content === message.content && row.turnSeq === message.turnSeq);
  }
  function draw(message, index) {
    const key = messageDomKey(message, index, session.id), old = known.get(key), held = old?.drawn?.message;
    if (held && held !== message && sameWords(held, message)) {
      message = held;
      if (!options.reading) session.messages[index] = held;   // action handlers still refer to this object
    }
    const signature = messageRenderSignature(message, getLocale()) + (message?.unheard && !options.running ? ':unread' : '');   // while a turn runs nobody can say so
    if (old?.dataset.renderSignature === signature && (!held || old.drawn.index === index)) return old;
    const before = old || liveRow(message);
    if (before) releaseMessage(before);
    if (before && !hands.has(before)) hands.set(before, { hand: carryOver([before]), replacements: [] });
    const row = render(message, key, signature, { ...options, sessionId: session.id, messageIndex: index, row: before });
    options.prepare?.(row);
    if (before && row !== before) hands.get(before).replacements.push(row);
    return row;
  }
  function put(nodes) {
    for (const { hand, replacements } of hands.values()) if (replacements.length) settles.push(hand(replacements));
    putChildren(box, nodes); marked();
    for (const settle of settles) settle();
  }
  return { draw, put, any: leaving.length > 0 };
}
