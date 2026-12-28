'use strict';

import { getLocale } from './i18n.js';
import { STEWARD_TOOL_LABEL_KEYS, button, byId, el, stewardReadableContent } from './steward-chips.js';
import { stewardModelProblem } from './steward-retry-line.js';
import { threadShownTitle } from './thread-facts.js';
import { fmtMoney, fmtTime, fmtTokens, stewardShortTitle } from './util.js';

// What the person sees when they come back to the steward (plan 170-7 and 170-9): "While you were away", the way to earlier talk, and the line
// that says what the steward itself costs. The numbers and names come from the server (13h1-steward-away.js); the sentences are made here.
const SHOWN = 6;                                            // lines of one part before "N more"

// Which rows of the page stay when a visit is drawn: `stays`, and of an unsure hand-over that stays the row with its words, too. `open`: the box of earlier talk was open.
export function visitRows(rows, stays) {
  const old = rows.filter(row => row.classList.contains('steward-earlier')), keep = new Set(rows.filter(row => !old.includes(row) && stays(row)));
  const attempts = new Set([...keep].map(row => row.dataset.handoffAttempt).filter(Boolean));
  for (const row of rows) if (row.dataset.handoffSaid && attempts.has(row.dataset.handoffSaid)) keep.add(row);
  return { keep, open: old.some(row => row.querySelector('.steward-earlier-rows')?.children.length) };
}

// The same words said a second time, in another window: the row below was answered before that.
export const answeredBefore = (node, at) => node.nextElementSibling?.dataset.createdAt < at;

// { money: { CNY: 1.2 }, tokens } → "¥1.20 + 12K tokens (no price known)". Requests without a price are never told as 0.
export function amountWords(part, t) {
  const words = Object.entries((part && part.money) || {}).filter(([, sum]) => sum > 0).map(([currency, sum]) => fmtMoney(sum, currency));
  if (part && part.tokens > 0) words.push(t('stewardShell.away.tokens', { tokens: fmtTokens(part.tokens) }));
  return words.join(' + ') || '0';
}

// The line that always stands at the head of the page of the steward. There is no limit on cost unless somebody has set one, so it is not hidden in a menu.
let lastSpent, lastT = null;
export function showStewardSpent(today, t = lastT, node = byId('stewardSpent')) {
  lastSpent = today; lastT = t;
  if (!node) return '';
  const text = today === null ? t('stewardShell.away.spentUnknown')   // the ledger cannot be read right now: that is not "nothing"
    : today && (Object.keys(today.money || {}).length || today.tokens) ? t('stewardShell.away.today', { today: amountWords(today, t) }) : '';
  if (node.textContent !== text) node.textContent = text;
  node.hidden = !text;
  return text;
}
try { globalThis.addEventListener('i18n:change', () => { if (lastT) showStewardSpent(lastSpent); }); } catch { /* no window (unit test) */ }

function howLong(from, to, t) {
  const minutes = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60000)), hours = Math.floor(minutes / 60), days = Math.floor(hours / 24);
  if (days) return t('stewardShell.away.days', { days, hours: hours % 24 });
  return hours ? t('stewardShell.away.hours', { hours, minutes: minutes % 60 }) : t('stewardShell.away.minutes', { minutes });
}
// The time alone when it is the day of the return, else with the date.
function when(at, today) {
  const date = new Date(at);
  return date.toDateString() === new Date(today).toDateString() ? date.toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' }) : fmtTime(at);
}
function stillWhy(row, t) {
  if (row.why === 'model') return row.more === 'engine_unavailable' ? t('stewardShell.away.still.noModel') : t(stewardModelProblem(row.more));
  return t('stewardShell.away.still.' + row.why, { limit: row.more || '' });
}
const NOT_RUN = ['missed', 'held', 'full', 'cost', 'busy', 'stewardOff', 'noModel', 'noAnswer', 'failed', 'unknown', 'needsYou'];

const waitingLists = new WeakMap();
export function settleAwayRequest(details, id) {
  const waiting = waitingLists.get(details.querySelector('.steward-away'));
  if (!waiting) return;
  const { rows, box, list, moreText, quiet } = waiting;
  const index = rows.findIndex(row => row.firstChild.dataset.returnTarget === 'request:' + id);
  if (index < 0) return;
  const active = document.activeElement, focused = box.contains(active);
  rows.splice(index, 1)[0].remove();
  if (!rows.length) { box.remove(); quiet(); }
  const more = box.querySelector('.steward-act');
  if (more) {
    if (list.children.length < SHOWN && rows.length >= SHOWN) list.append(rows[SHOWN - 1]);
    if (rows.length <= SHOWN) more.remove();
    else more.textContent = moreText();
  }
  if (focused && !active.isConnected) (list.querySelector('button') || details.querySelector('summary')).focus({ preventScroll: true });
}

// The report as one block, to stand under the greeting. open(sessionId) shows a thread.
export function awayReport(visit, { t, open, previous }) {
  const away = visit.away, block = el('section', 'steward-away'), nameOf = row => threadShownTitle(row, t('session.untitled')), sep = t('common.listSeparator');
  const expanded = new Set(Array.from(previous?.querySelectorAll('[data-away-expanded]') || [], node => node.dataset.awayExpanded));
  const focused = previous?.contains(document.activeElement) && document.activeElement.dataset.returnTarget;
  const line = (...words) => { const node = el('li', 'steward-digest-item'); node.append(...words); return node; };
  const link = row => {
    const name = nameOf(row), node = button('steward-away-thread', stewardShortTitle(name), () => open(row.sessionId, name));
    node.title = name;
    node.dataset.returnTarget = row.interventionId ? 'request:' + row.interventionId : 'thread:' + row.sessionId;
    return node;
  };
  function part(title, rows, note = '') {
    if (!rows.length) return;
    const list = el('ul', 'steward-digest'), box = el('div', 'steward-away-part');
    const all = expanded.has(title) || (focused && rows.slice(SHOWN).some(row => row.querySelector('button')?.dataset.returnTarget === focused));
    if (all) box.dataset.awayExpanded = title;
    list.append(...(all ? rows : rows.slice(0, SHOWN)));
    box.append(el('p', 'steward-away-title', title), list);
    const moreText = () => t('stewardShell.away.more', { count: rows.length - SHOWN });
    if (rows.length > SHOWN && !all) {
      const more = button('steward-act', moreText(), () => {
        box.dataset.awayExpanded = title;
        list.append(...rows.slice(SHOWN)); more.remove(); rows[SHOWN].querySelector('button')?.focus();
      });
      more.dataset.returnTarget = 'more:' + title;
      box.append(more);
    }
    if (note) box.append(el('p', 'muted', note));
    block.append(box);
    return { rows, box, list, moreText };
  }
  if (away) block.append(el('p', 'steward-away-when', t('stewardShell.away.span', { from: when(away.from, away.to), to: when(away.to, away.to), long: howLong(away.from, away.to, t) })));
  const today = visit.spent ? amountWords(visit.spent.today, t) : '0', unread = (away ? away.unread : []).filter(name => name !== 'spent');
  if (visit.spent === null) block.append(el('p', 'steward-away-spent', t('stewardShell.away.spentUnknown')));
  else if (visit.spent && (away || today !== '0')) {
    block.append(el('p', 'steward-away-spent', (visit.spent.away ? t('stewardShell.away.spent', { today, away: amountWords(visit.spent.away, t) }) : t('stewardShell.away.spentToday', { today })) + t('stewardShell.away.spentAside')));
  }
  const waiting = part(t('stewardShell.away.waiting'), (visit.pending || []).filter(row => row && row.sessionId).map(row => line(link(row), ' ' + String(row.summary || ''))));
  const quiet = () => { if (!unread.length && !away?.didUnsigned && !block.querySelector('.steward-away-part')) block.append(el('p', 'steward-say', t('stewardShell.chat.digestNone'))); };
  if (waiting) waitingLists.set(block, { ...waiting, quiet });
  if (!away) { quiet(); return block; }                     // nobody has ever been here before, as far as is known
  part(t('stewardShell.away.threads'), away.threads.map(row => {
    const facts = [row.rounds && t('stewardShell.away.rounds', { count: row.rounds }), row.failed && t('stewardShell.away.failed', { count: row.failed }), t('stewardShell.away.now', { state: t('mission.state.' + row.state) }), row.heldCut && t('stewardShell.away.heldCut')].filter(Boolean);
    const node = line(link(row), ' ' + facts.join(sep));
    if (row.said) node.append(el('p', 'muted steward-away-said', t('stewardShell.away.said', { text: stewardReadableContent(row.said) || row.said })));
    return node;
  }), away.threadsMore ? t('stewardShell.away.threadsMore', { count: away.threadsMore }) : '');
  part(t('stewardShell.away.did'), away.did.map(row => {
    const threads = row.threads.map(one => stewardShortTitle(nameOf(one)) + (one.count > 1 ? ' × ' + one.count : '')).join(sep);
    return line(t(threads ? 'stewardShell.away.didIn' : 'stewardShell.away.didOne', { what: t(STEWARD_TOOL_LABEL_KEYS[row.tool] || 'stewardShell.away.didOther'), count: row.count, threads }));
  }), away.didSince ? t('stewardShell.away.didSince', { time: fmtTime(away.didSince) }) : '');
  part(t('stewardShell.away.stood'), away.still.map(row => line(t(row.to ? 'stewardShell.away.stoodFrom' : 'stewardShell.away.stoodSince', { from: when(row.from, away.to), to: row.to ? when(row.to, away.to) : '', why: stillWhy(row, t) }))));
  part(t('stewardShell.away.tasks'), away.tasks.map(row => line(t('stewardShell.away.task', { title: row.title,
    what: [...NOT_RUN.filter(key => row.counts[key]).map(key => t('stewardShell.away.notRun.' + key, { count: row.counts[key] + (row.atLeast && key === 'missed' ? '+' : '') })), row.off && t('stewardShell.away.taskOff')].filter(Boolean).join(sep) }))));
  quiet();
  if (away.upcoming) block.append(el('p', 'muted', t('stewardShell.away.upcoming', { count: away.upcoming })));
  if (away.didUnsigned) block.append(el('p', 'muted', t('stewardShell.away.didUnsigned', { time: fmtTime(away.didUnsigned) })));
  if (unread.length) block.append(el('p', 'muted', t('stewardShell.away.unread')));
  return block;
}

// One sentence of an earlier talk, to read: who, when, the words. No buttons: what stood there to be pressed is over.
export function talkLine(message, { t, renderMarkdownInto = null }) {
  const mine = message.role === 'user';
  const node = el('div', 'steward-msg ' + (mine ? 'steward-msg-user' : 'steward-msg-ruyi is-group-start is-group-end'));
  const text = mine ? message.text : stewardReadableContent(message.text) || t('stewardShell.chat.unreadable');
  const words = el('div', 'steward-say', text);
  if (!mine && renderMarkdownInto) { try { renderMarkdownInto(words, text, { conversation: true }); words.classList.add('md'); } catch { words.textContent = text; } }
  node.append(el('small', 'muted', (mine ? t('stewardShell.oldTalks.you') : t('stewardShell.oldTalks.steward')) + ' · ' + fmtTime(message.at)), words);
  if (message.cut) node.append(el('small', 'muted', t('stewardShell.oldTalks.cut')));
  return node;
}

// "Show earlier talk" at the top of the feed: what was said before this visit, a piece at a time.
export function offerEarlierTalk(feed, before, { api, t, renderMarkdownInto = null, reason = String }) {
  const box = el('div', 'steward-earlier'), rows = el('div', 'steward-earlier-rows'), note = el('p', 'muted', '');
  box.setAttribute('aria-live', 'off');                     // thirty sentences at once are not read aloud
  note.setAttribute('role', 'status');
  const more = button('steward-act', t('stewardShell.away.earlier'), async () => {
    more.disabled = true;
    note.textContent = t('stewardShell.oldTalks.loading');
    try {
      const answer = await api('/api/steward/talks?upTo=' + encodeURIComponent(before)), first = rows.firstChild;
      note.textContent = '';
      for (const message of answer.messages) rows.insertBefore(talkLine(message, { t, renderMarkdownInto }), first);
      if (answer.messages.length) before = answer.messages[0].at;
      if (!answer.more) more.remove();
      (first ? first.previousElementSibling : rows.lastElementChild)?.scrollIntoView({ block: 'center' });   // the end of the new piece, with what followed it below
    } catch (error) { note.textContent = reason(error, t); }
    more.disabled = false;
  });
  box.append(more, note, rows);
  feed.insertBefore(box, feed.firstChild);
  return box;
}

// The person is here while the page of the steward is in front of them and they move: told once a minute at most. A page that is only open does not count -
// it stays open all night. onHere may answer a promise; one at a time.
export const STEWARD_HERE_MS = 60000;
export function watchStewardHere({ isOpen, onHere, now = () => Date.now(), doc = globalThis.document, win = globalThis }) {
  let last = now(), busy = false;                           // opening the page has told it already
  const moved = async () => {
    if (busy || now() - last < STEWARD_HERE_MS || doc.hidden || !doc.hasFocus() || !isOpen()) return;
    last = now(); busy = true;
    try { if (await onHere() === false) last = 0; } catch { /* the next movement tells it again */ } finally { busy = false; }
  };
  for (const name of ['pointermove', 'pointerdown', 'wheel', 'keydown']) doc.addEventListener(name, moved, { capture: true, passive: true });
  doc.addEventListener('visibilitychange', moved);
  win.addEventListener('focus', moved);
  return moved;
}

// ── What the person did on this page since they came back is never taken off it ──────────────────────────────────────────────
// In whatever order things come: the first visit is slow or fails, or the talk before goes into the archive after they have written or pressed something.
// So the page knows of every row when it came, and when somebody last pressed something in it. Rows of the record carry their own time (data-created-at).
export function rowsOfPage() {
  const came = new WeakMap(), pressed = new WeakMap();
  return {
    rowCame: row => { came.set(row, Date.now()); },
    rowPressed: (row, at = Date.now()) => { if (row) pressed.set(row, at); },
    // Away from ten in the evening until eight: what was done before three belongs to the evening, what was done after it to the return. The first
    // thing somebody does can come a little before the server has noted them, and what they had begun before they left can end a little after.
    sinceReturn(row, visit) {
      const half = visit.away ? (Date.parse(visit.away.from) + Date.parse(visit.away.to)) / 2 : 0, at = row.dataset.createdAt;
      return pressed.get(row) > half || (at ? at >= visit.visit.startedAt : came.get(row) > half);
    },
    // Before which of the rows that stay something from the record belongs.
    placeAmong: (rows, at) => rows.find(row => (Date.parse(row.dataset.createdAt) || came.get(row)) > Date.parse(at)) || null,
  };
}
