'use strict';

import { markedIn } from './turn-folds.js';
import { offerEarlierTalk } from './steward-away.js';

// His talk on a page that stays open all day. Whoever stands at its end needs the last of it; what is further up leaves the page again, a few rows at a time, behind the same button
// that leads to earlier talk ("Show earlier talk"). The button draws it again from the record as a return to the page does: real rows, with their results and buttons, each in its place.
// What the record does not know is never taken (nothing could bring it back), and neither is what still waits for an answer or what the person is busy with.
export const TALK_KEPT = 60;                                // the rows that always stay
const SPARE = 12, AT_ONCE = 6, PIECE = 30;                  // it begins when so many more could go; so many go at once; about so many come back with one press
const RESTED_MS = 10000, LOOK_MS = 1000, NEXT_MS = 250;     // at the end, and not scrolled for so long

const mine = row => row.classList.contains('steward-msg-user');

// Which rows leave now. rows: oldest first. may(row): nothing holds it. going: it has begun already, so the rest follows, however few they are.
export function rowsToLeave(rows, may, going = false) {
  const older = rows.slice(0, Math.max(0, rows.length - TALK_KEPT)), go = older.map(row => may(row));
  // What the person said goes with the answer to it: the row below, or further down when more sentences waited in line (data-answered-at is the time of the answer).
  const answer = older.map((row, i) => (!mine(row) ? -1 : row.dataset.answeredAt ? older.findIndex(one => one.dataset.createdAt === row.dataset.answeredAt) : i + 1));
  for (let i = older.length - 1; i >= 0; i--) if (mine(older[i])) go[i] &&= go[answer[i]] === true;
  const leave = older.filter((_, i) => go[i]);
  if (leave.length <= (going ? 0 : SPARE)) return [];
  let count = Math.min(AT_ONCE, leave.length);
  for (let i = 0; i < count; i++) if (mine(leave[i])) count = Math.max(count, leave.indexOf(older[answer[older.indexOf(leave[i])]]) + 1);
  return leave.slice(0, count);
}

// What one press brings back of the messages up to `till`, and up to where there is more then ('' = that was all). It begins with a word of the person or of the inbox, so that an answer
// comes with what it answers. Rounds of the clock in which nothing happened are one line together and count as none.
export function pieceOfTalk(messages, from, till) {
  const said = messages.filter(m => m && m.createdAt >= from && m.createdAt <= till);
  let start = said.length, rows = 0;
  while (start > 0 && !(rows >= PIECE && said[start]?.role === 'user')) { start -= 1; const m = said[start]; if (m.role === 'user' ? m.meta?.origin !== 'inbox' : !m.steward?.quiet) rows += 1; }
  return { piece: said.slice(start), till: start ? said[start - 1].createdAt : '' };
}

// The person is at this node: the mouse is over it, the focus is in it, words in it are marked, it is read aloud, or a note of it stands open.
const busyAt = node => node.matches(':hover, :active, :focus-within') || markedIn(node) || Boolean(node.querySelector('.is-reading, .steward-why-pop:not([hidden])'));

// Who speaks several times in a row is one group: where it begins and where it ends, for these rows only, whose neighbours have gone or come. All others stand as they stood.
const beside = nodes => [...new Set(nodes.flatMap(node => (node ? [node.previousElementSibling, node, node.nextElementSibling] : [])))];
function sealGroups(rows) {
  const same = (row, next) => Boolean(next?.classList.contains('steward-msg')) && mine(row) === mine(next);
  for (const row of rows) if (row?.isConnected && row.classList.contains('steward-msg')) { row.classList.toggle('is-group-start', !same(row, row.previousElementSibling)); row.classList.toggle('is-group-end', !same(row, row.nextElementSibling)); }
}

// place: where the person is in the talk (steward-away.js). holds(row): it waits for an answer, or the page needs it. read(): all messages of the record, null when this talk is over.
// draw(messages): draws them, each in its place, and gives the new rows. settle(): the edges of the cards of the threads.
export function createOlderTalk({ feedEl, place, holds, read, draw, settle, offer }) {
  let from = '', till = '', before = false, timer = 0, going = false, reading = false;   // from: where this page's talk begins. till: up to there it has left the page. before: there are earlier visits
  const rows = () => [...feedEl().children].filter(row => row.classList.contains('steward-msg')), known = () => feedEl().querySelector(':scope > .steward-earlier');
  const later = (ms = LOOK_MS) => { timer ||= setTimeout(() => { timer = 0; (globalThis.requestIdleCallback || setTimeout)(look, { timeout: 2000 }); }, ms); };

  function button() {                                       // the button stands where something is missing: before the oldest row that came after it
    const feed = feedEl(), old = known(), focused = old?.contains(document.activeElement);
    const at = till ? rows().find(row => row.dataset.createdAt > till || !row.dataset.createdAt && row.dataset.sentAt > till) || null : feed.firstChild;
    const box = !till && !before ? null : old || offerEarlierTalk(feed, from, { ...offer, own: bring });
    if (!box) { old?.remove(); return; }
    if (at !== box && box.nextElementSibling !== at) feed.insertBefore(box, at);
    if (focused && !box.contains(document.activeElement)) box.querySelector('button')?.focus({ preventScroll: true });
  }

  function look() {
    const feed = feedEl(), was = going;
    going = false;
    if (!feed || reading || !place.standsAtEnd()) return;   // the next scroll or the next row asks again
    const lines = known()?.querySelector('.steward-earlier-rows').children.length || 0, all = rows(), many = all.length + lines > TALK_KEPT + SPARE;
    if (!many && !was) return;
    if (!place.standsAtEnd(RESTED_MS) || feed.matches(':active')) { later(); return; }
    const shown = feed.clientHeight, edge = feed.getBoundingClientRect().top - shown;   // at least one window further up than what is in sight
    const free = node => !busyAt(node) && (!shown || node.getBoundingClientRect().bottom < edge);
    if (lines && !free(known())) return;                    // earlier visits that the person has opened go first, all of them: the button begins anew
    const leave = rowsToLeave(all, row => Boolean(row.dataset.createdAt || row.dataset.answeredAt) && !holds(row) && free(row), was);
    if (!leave.length && !lines) return;
    place.hold(() => {
      const near = beside([...leave, known()]);
      if (lines) { known().remove(); before = true; }
      for (const row of leave) row.remove();
      for (const { dataset } of leave) if (dataset.createdAt > till) till = dataset.createdAt;   // one that somebody was busy with leaves later than younger ones
      button(); sealGroups([...near, ...beside([known()])]); settle();
    }, known);
    going = true; later(NEXT_MS);
  }

  // The next piece of what has left. Gives the last of its rows, or nothing when all of it stands on the page: then the button leads to the visits before this one.
  async function bring() {
    if (!till) return null;
    let messages; reading = true;
    try { messages = await read(); } finally { reading = false; }   // nothing leaves that this answer may not have yet
    if (!messages) return { last: null };
    const { piece, till: rest } = pieceOfTalk(messages, from, till), feed = feedEl(), live = feed.getAttribute('aria-live');
    till = rest;
    feed.setAttribute('aria-live', 'off');                  // thirty rows at once are not read aloud
    try {
      const near = beside([known()]), back = piece.length ? draw(piece) : [];
      button(); sealGroups([...near, ...beside([...back, known()])]); settle();
      return back.length ? { last: back.at(-1) } : bring();   // nothing of it can be shown (it went into the archive): on to what was before
    } finally { queueMicrotask(() => { if (live) feed.setAttribute('aria-live', live); else feed.removeAttribute('aria-live'); }); }
  }

  return Object.freeze({
    watch() { const feed = feedEl(); if (!feed) return; new MutationObserver(() => later()).observe(feed, { childList: true }); feed.addEventListener('scroll', () => later(), { passive: true }); },
    // The page is drawn anew, for the talk since `start`: what has left of the same visit stays away.
    begins(start) { from = start; before = false; if (till < start) till = ''; },
    since: () => (till ? new Date(Date.parse(till) + 1).toISOString() : from),
    offer(earlier) { before = earlier; known()?.remove(); if (before || till) button(); return known(); },
  });
}
