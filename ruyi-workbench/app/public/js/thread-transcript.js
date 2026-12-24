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
import { messageDomKey, messageRenderSignature, visibleSessionMessageEntries, weightedMessageTailStart } from './turn-narrative.js';

export const HARMLESS_BUTTONS = Object.freeze(['.copy-code', '.chat-file-link', '.hl-card-open', '.turn-record-jump', '.msg-attachment-thumb', '.diff-expand',
  '.tc-res-more', '.tool-image-toggle', '.load-earlier', '.privacy-copy-options > button', '.reference-start']);

// A reload brings every message as a new object. What a row was drawn from is compared by its words: no copy, no text of a
// large result written out, and the first difference ends it.
function sameWords(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameWords(a[key], b[key]));
}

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
  let shownFor = '', from = null, host = null, drawnFrom = new Map(), current = null;
  const rows = () => new Map([...(host?.children || [])].filter(node => node.dataset.messageKey).map(node => [node.dataset.messageKey, node]));
  // A window over a long thread: the end of it, and more on request.
  function windowStart(messages) {
    const tail = Math.max(0, messages.length - MSG_WINDOW_TAIL, weightedMessageTailStart(messages, { maxMessages: MSG_WINDOW_TAIL }));
    return from === null ? tail : Math.min(from, tail);
  }
  function earlier(start, again) {
    const step = Math.min(MSG_WINDOW_STEP, start), more = el('button', 'load-earlier', t('chat.loadEarlier', { count: step, remaining: start }));
    more.type = 'button';
    more.onclick = () => { from = start - step; again(); };
    return more;
  }
  function drawn(message, index, session, key, signature) {
    const row = renderStaticMessage(message, key, signature, { sessionId: session.id, messageIndex: index, readonly: true, reading: true, idScope: 'reading', shown: () => current });
    for (const button of row.querySelectorAll('button')) if (!button.matches(HARMLESS_BUTTONS.join())) button.remove();
    decorateCommissionedFirstMessage(row, message, index, session);
    return row;
  }
  // `running`: the turn that is being worked on is not among the messages yet. A line says so.
  function paint(target, session, { running = false } = {}) {
    if (host !== target || shownFor !== session.id) { host = target; shownFor = session.id; from = null; drawnFrom = new Map(); host.replaceChildren(); }
    host.dataset.reading = '';
    current = session;
    const messages = Array.isArray(session.messages) ? session.messages : [], start = windowStart(messages), known = rows(), nodes = [], words = new Map();
    if (start > 0) nodes.push(earlier(start, () => paint(target, session, { running })));
    for (const { message: fresh, index } of visibleSessionMessageEntries(messages, start, { activeTurnSeq: session.turnSeq, hasLiveTurn: false, gap: null })) {
      const key = messageDomKey(fresh, index, session.id), was = drawnFrom.get(key), message = was && sameWords(was, fresh) ? was : fresh;
      words.set(key, message);
      const signature = messageRenderSignature(message, getLocale()), old = known.get(key);
      nodes.push(old && old.dataset.renderSignature === signature ? old : drawn(message, index, session, key, signature));
    }
    drawnFrom = words;
    if (!messages.length && !running) nodes.push(el('p', 'transcript-note muted', t('threadProcess.empty')));
    if (running) nodes.push(el('p', 'transcript-note muted', t('threadProcess.running')));
    // Rows that stay are not taken out: a selection and an opened card survive a new answer below them.
    const wanted = new Set(nodes);
    for (const node of [...host.children]) if (!wanted.has(node)) node.remove();
    nodes.forEach((node, i) => { if (host.children[i] !== node) host.insertBefore(node, host.children[i] || null); });
    highlightIn(host);
  }
  // Another thread, or this one could not be read: nothing of the thread before stays on the screen.
  function clear(target, text = '') {
    host = target; shownFor = ''; current = null; drawnFrom = new Map();
    host?.replaceChildren(...(text ? [el('p', 'transcript-note muted', text)] : []));
  }
  return Object.freeze({ paint, clear });
}
