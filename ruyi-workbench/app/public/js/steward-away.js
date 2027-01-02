'use strict';

import { getLocale } from './i18n.js';
import { isNextLook } from './look.js';
import { STEWARD_TOOL_LABEL_KEYS, button, byId, el, stewardReadableContent } from './steward-chips.js';
import { stewardModelProblem } from './steward-retry-line.js';
import { threadShownTitle } from './thread-facts.js';
import { fmtTime, fmtTokens, plainMarks, stewardShortTitle } from './util.js';

// What the person sees when they come back to the steward (plan 170-7 and 170-9): "While you were away", the way to earlier talk, and the line
// that says how much the steward itself uses. The numbers and names come from the server (13h1-steward-away.js); the sentences are made here.
const SHOWN = 6;                                            // lines of one part before "N more"

// Which rows of the page stay when a visit is drawn: `stays`, and of an unsure hand-over that stays the row with its words, too. `open`: the box of earlier talk was open.
export function visitRows(rows, stays) {
  const old = rows.filter(row => row.classList.contains('steward-earlier')), keep = new Set(rows.filter(row => !old.includes(row) && stays(row)));
  const attempts = new Set([...keep].map(row => row.dataset.handoffAttempt).filter(Boolean));
  for (const row of rows) if (row.dataset.handoffSaid && attempts.has(row.dataset.handoffSaid)) keep.add(row);
  return { keep, open: old.some(row => row.querySelector('.steward-earlier-rows')?.children.length) };
}

// The same words said a second time, in another window: the row below was answered before that. (Its own answer can stand further down, when more sentences waited in line.)
export const answeredBefore = (node, at) => (node.dataset.answeredAt || node.nextElementSibling?.dataset.createdAt) < at;

// The line that always stands at the head of the page of the steward: the tokens of today.
let lastSpent, lastT = null;
export function showStewardSpent(today, t = lastT, node = byId('stewardSpent')) {
  lastSpent = today; lastT = t;
  if (!node) return '';
  const text = today === null ? t('stewardShell.away.spentUnknown')   // the ledger cannot be read right now: that is not "nothing"
    : today > 0 ? t('stewardShell.away.today', { today: fmtTokens(today) }) : '';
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
const NOT_RUN = ['missed', 'held', 'full', 'busy', 'stewardOff', 'noModel', 'noAnswer', 'failed', 'unknown', 'needsYou'];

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

// What waits for the person, in one line of the visit. A request names the file or the command as it is; only what a model wrote loses the marks of Markdown
// (without a type the words come from the knock, which did that already).
export const pendingWords = row => (!row.type || row.type === 'permission' ? String(row.summary || '') : plainMarks(row.summary));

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
  const spent = visit.spent, unread = (away ? away.unread : []).filter(name => name !== 'spent');
  if (spent === null) block.append(el('p', 'steward-away-spent', t('stewardShell.away.spentUnknown')));
  else if (spent && (away || spent.today > 0)) {
    const today = fmtTokens(spent.today);
    block.append(el('p', 'steward-away-spent', (spent.away > 0 ? t('stewardShell.away.spent', { today, away: fmtTokens(spent.away) }) : t('stewardShell.away.spentToday', { today })) + t('stewardShell.away.spentAside')));
  }
  const waiting = part(t('stewardShell.away.waiting'), (visit.pending || []).filter(row => row && row.sessionId).map(row => line(link(row), ' ' + pendingWords(row))));
  const quiet = () => { if (!unread.length && !away?.didUnsigned && !block.querySelector('.steward-away-part')) block.append(el('p', 'steward-say', t('stewardShell.chat.digestNone'))); };
  if (waiting) waitingLists.set(block, { ...waiting, quiet });
  if (!away) { quiet(); return block; }                     // nobody has ever been here before, as far as is known
  part(t('stewardShell.away.threads'), away.threads.map(row => {
    const facts = [row.rounds && t('stewardShell.away.rounds', { count: row.rounds }), row.failed && t('stewardShell.away.failed', { count: row.failed }), t('stewardShell.away.now', { state: t('mission.state.' + row.state) }), row.heldCut && t('stewardShell.away.heldCut')].filter(Boolean);
    const node = line(link(row), ' ' + facts.join(sep));
    if (row.said) node.append(el('p', 'muted steward-away-said', t('stewardShell.away.said', { text: plainMarks(stewardReadableContent(row.said) || row.said) })));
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

// "Show earlier talk" at the top of the feed: what was said before this visit, a piece at a time. own(): first what has left this page during the visit (steward-older.js).
export function offerEarlierTalk(feed, before, { api, t, renderMarkdownInto = null, reason = String, own = null }) {
  const box = el('div', 'steward-earlier'), rows = el('div', 'steward-earlier-rows'), note = el('p', 'muted', '');
  box.setAttribute('aria-live', 'off');                     // thirty sentences at once are not read aloud
  note.setAttribute('role', 'status');
  const more = button('steward-act', t('stewardShell.away.earlier'), async event => {
    const keys = event?.detail === 0 && document.activeElement === more;   // pressed on the keyboard, which a disabled button loses
    const again = (other = null) => { more.disabled = false; if (keys && [more, document.body, null].includes(document.activeElement)) (more.isConnected ? more : other?.querySelector('button'))?.focus({ preventScroll: true }); };
    more.disabled = true;
    note.textContent = t('stewardShell.oldTalks.loading');
    try {
      const back = await own?.();
      if (back) { note.textContent = ''; back.last?.scrollIntoView({ block: 'center' }); again(back.last); return; }
      const answer = await api('/api/steward/talks?upTo=' + encodeURIComponent(before)), first = rows.firstChild;
      note.textContent = '';
      for (const message of answer.messages) rows.insertBefore(talkLine(message, { t, renderMarkdownInto }), first);
      if (answer.messages.length) before = answer.messages[0].at;
      if (!answer.more) more.remove();
      (first ? first.previousElementSibling : rows.lastElementChild)?.scrollIntoView({ block: 'center' });   // the end of the new piece, with what followed it below
    } catch (error) { note.textContent = reason(error, t); }
    again();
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
    inHand: row => pressed.get(row) === Infinity,             // a button of it is pressed and not settled yet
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

// ── Where the person is in the talk ─────────────────────────────────────────────────────────────────────────────────────────
// Whoever is at the end goes along with what is added; whoever reads further up stays there. Only the scrolling of the feed itself tells which: when the box
// below grows by some lines the feed gets lower without a scroll event, and measured then it would look as if they had gone up.
// Back from the workbench they are where they were, and when something came meanwhile that is out of sight, a word at the lower edge says so and leads to it.
export function feedPlace({ feedEl, t }) {
  let atEnd = true, seen = 0, moved = 0;   // moved: when the person scrolled last
  let greeted = false;           // they have come, the greeting is in front of them, and nothing has moved since
  let report = false;            // the greeting says what waits. (The one of the very first visit only introduces him.)
  let left = null;               // where they were when they left. A hidden feed has no place, so it is noted at that moment and used up by the return
  let news = null, mark = '', sign = null;   // the first new row they have not seen; the time of the last one before it
  const rest = () => { const feed = feedEl(); return feed.scrollHeight - feed.scrollTop - feed.clientHeight; };
  // The new look also says so while only a line or two of a longer row are in sight.
  const below = row => { const { top, bottom } = row.getBoundingClientRect(), edge = feedEl().getBoundingClientRect().bottom; return top > edge - 24 || isNextLook() && top > edge - 64 && bottom > edge + 8; };
  // Under the greeting "at the end" means that all of it is in sight. That ends when the report grows after it was drawn (what waits is read a moment later), and nobody scrolls then.
  const measure = () => { if (greeted) atEnd = rest() < 40; }, grows = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
  function toEnd() {
    const feed = feedEl();
    if (!feed) return;
    feed.scrollTop = feed.scrollHeight;
    atEnd = true; greeted = false; seen = feed.scrollTop;
  }
  function goTo(top) { const feed = feedEl(); feed.scrollTop = top; seen = feed.scrollTop; }
  function show() {
    if (!news?.isConnected || !below(news)) { news = null; mark = ''; sign?.remove(); return; }
    sign ||= button('steward-new-below', t('stewardShell.chat.newBelow'), () => {
      if (news) goTo(feedEl().scrollTop + news.getBoundingClientRect().top - feedEl().getBoundingClientRect().top - 12);
      atEnd = rest() < 40; greeted = false;
      show(); byId('stewardComposerInput')?.focus({ preventScroll: true });
    });
    sign.dataset.i18n = 'stewardShell.chat.newBelow';
    if (!sign.isConnected) { sign.textContent = t('stewardShell.chat.newBelow'); feedEl().after(sign); }   // the language may have changed while it was away
  }
  let filling = 0;
  // Under the greeting nobody has asked for what comes: if it does not fit below the report, the report stays and a word says that there is more (came).
  function follow() { if (greeted && report && isNextLook() && rest() > 0) { atEnd = false; return; } if (!atEnd) return; const first = greeted; toEnd(); greeted = first && !seen; }   // the report was only drawn once more, all of it in sight: still the greeting
  return {
    toEnd, follow,
    // The result of a thread comes a moment after the row it stands in and makes it higher: whoever is at the end is there afterwards, too. Once for all that come before the next picture.
    filled() { filling ||= (globalThis.requestAnimationFrame || setTimeout)(() => { filling = 0; if (feedEl()?.clientHeight) follow(); }); },
    // The feed has got lower or narrower and its end was in sight (util.js keepEndInView). Under the greeting that is no wish to see the end.
    resized() { if (greeted) measure(); else toEnd(); },
    scrolled() {
      const feed = feedEl();
      if (feed.scrollTop !== seen) {   // the same place: that was the page itself, which has said already whether it is the end
        greeted = false; moved = Date.now();
        if (feed.scrollTop < seen && rest() > 1) atEnd = false;
        else if (rest() < 40) atEnd = true;
        seen = feed.scrollTop;
      }
      if (news) show();
    },
    // last: the time of the newest row on the page. Told again and again while they are away; the first time counts.
    leave(last) { left ||= { atEnd, place: seen, last: mark || last }; },
    // They are here again, before anything is asked of the server: from now on only what is on the screen counts, for they may scroll at once.
    back() {
      const was = left;
      if (!was || !feedEl()?.clientHeight) return '';
      left = null; atEnd = was.atEnd; greeted &&= !was.place;
      if (atEnd && !greeted) toEnd(); else goTo(was.place);   // at the greeting still, also when it was drawn while they were away. Whoever has begun to talk goes along with the answer, also when all of the talk was in sight
      measure();
      return was.last;
    },
    now: () => ({ atEnd, greeted, place: feedEl().scrollTop }),
    // They stand at the end, and have for so long not scrolled. While they are away that is where they left it.
    standsAtEnd: (ms = 0) => (left ? left.atEnd : atEnd && rest() < 40) && !greeted && Date.now() - moved >= ms,
    // Rows far above go: what is in sight stays where it is. Scrolling goes by whole pixels of the screen and rows are not as high as that, so what is left of a pixel is given to
    // spare(), something above what is in sight.
    hold(change, spare) {
      const feed = feedEl(), line = feed.clientHeight ? feed.lastElementChild : null, top = line?.getBoundingClientRect().top, off = () => line.getBoundingClientRect().top - top;
      change();
      if (!line) return;
      goTo(feed.scrollTop + off());
      const room = spare();
      for (let i = 0; room && off() && i < 3; i++) {
        const more = (parseFloat(room.style.marginBottom) || 0) - off(), whole = Math.trunc(more);
        room.style.marginBottom = more - whole + 'px';
        if (whole) goTo(feed.scrollTop - whole);
      }
    },
    // A visit has been drawn. held: it is the one they were in, and where. Else the greeting comes first, what waits stands right below it.
    drawn(greeting, held) {
      const feed = feedEl();
      if (held?.atEnd && !held.greeted) { toEnd(); return; }
      if (held) feed.scrollTop = held.place;
      else if (!greeting || [...feed.children].some(row => row.classList.contains('steward-msg-user') && row.dataset.sentAt)) return;   // no greeting, or they have begun to talk
      else if (feed.querySelector('.steward-msg') === greeting) feed.scrollTop = 0;   // above it stands only "earlier talk": that is in sight, too
      else greeting.scrollIntoView({ block: 'start' });
      greeted = !held || held.place === 0; report = Boolean(greeting) && !greeting.querySelector?.('.steward-examples'); atEnd = rest() < 40; seen = feed.scrollTop;
      grows?.disconnect(); if (greeted && greeting) grows?.observe(greeting);
    },
    // Something was added, or all of it was taken away ('' then). since: the time of the last row they had.
    came(since) {
      mark ||= since || '';
      if (mark && !news?.isConnected) news = [...feedEl().children].find(row => row.classList.contains('steward-msg-ruyi') && !row.dataset.quiet && String(row.dataset.createdAt || '') > mark) || null;   // the grey line of a round in which he had nothing to say is no news
      show();
    },
  };
}
