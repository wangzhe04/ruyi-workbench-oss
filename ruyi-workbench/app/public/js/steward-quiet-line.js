'use strict';

import { getLocale } from './i18n.js';

// An answer without words that has no stamp yet, or never got one: somebody spoke just when it was written, and the round is done again.
export const saidNothing = content => /^\s*\{\s*"say"\s*:\s*""/.test(String(content || ''));

// Scheduled rounds in which nothing happened (13q puts `quiet` on the answer: how many rounds it was about): the steward said nothing, so there is
// nothing to read. One grey line for all of them in a row tells that it was at work. It has a row of the talk to itself, with the time of the
// last round as its createdAt, so that a round which is loaded twice is not counted twice.
// before: the row in front of which the next one goes, while the page is drawn again around what the person has already done on it (layVisit); else the end.
export function drawQuietRound(feed, at, rounds, { appendRow, t, before = null }) {
  const there = before && [...feed.children].find(row => row.dataset.quietFrom <= at && at <= row.dataset.createdAt);
  if (there) return there;                                  // it is counted in a line that has stayed on the page
  const end = before ? before.previousElementSibling : feed?.lastElementChild, more = end?.dataset.quiet ? end : null;
  if (more && at <= more.dataset.createdAt) return more;
  const row = more || appendRow('ruyi');
  if (!row) return null;
  row.dataset.quietFrom ||= at;
  row.dataset.quiet = String((Number(row.dataset.quiet) || 0) + rounds); row.dataset.createdAt = at;
  const line = row.querySelector('.steward-receipt') || row.appendChild(Object.assign(document.createElement('p'), { className: 'steward-receipt' }));
  line.textContent = t('stewardShell.chat.quietRounds', { count: row.dataset.quiet,
    time: new Date(at).toLocaleString(getLocale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) });
  return row;
}
