'use strict';

import { getLocale } from './i18n.js';

// One line under the talk while the model of the steward does not answer: how often it was tried and when it tries next.
// An attempt that failed no longer stands in the talk, so without this line nobody sees that the steward is stuck.
// `retry` is that of GET /api/steward/state (13q stewardRetryState): { at, tries, why }, null while all is well; at '' = trying now.
// `why` is 'refused' or the error class of the last attempt: a wrong key or an empty account is not a line that is down, a person has to act.
const WHY = { refused: 'refused', provider_misconfigured: 'key', provider_no_credit: 'credit', rate_limited: 'busy', provider_error: 'error', launch_error: 'unsaved', may_have_executed: 'unsaved' };
export const stewardModelProblem = why => `stewardShell.retry.${WHY[String(why || '').split(':')[0]] || 'down'}`;   // the sentence for it; also for the night that is told in the morning (steward-away.js)
export function stewardRetryWords(retry, locale = getLocale()) {
  const tries = Number(retry && retry.tries) || 0;
  if (!tries) return null;
  const at = Date.parse(retry.at), why = stewardModelProblem(retry.why);
  if (!Number.isFinite(at)) return { why, key: 'stewardShell.retry.now', params: { tries } };
  return { why, key: 'stewardShell.retry.next', params: { tries, time: new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) } };
}

// The node also holds the sentence of a view that could not open (steward-shell.js recoverStewardShell), which may be written over this line:
// only what still reads as it was written here is taken away.
// A reader hears what is written into it, so it is written only when it says something else.
export function showStewardRetry(retry, t, node = globalThis.document?.getElementById('stewardStatus')) {
  const words = stewardRetryWords(retry);
  if (!node) return '';
  const text = words ? t(words.key, { ...words.params, why: t(words.why) }) : '';
  if (node.textContent !== text && (words || node.textContent === node.dataset.retry)) node.textContent = text;
  if (words) node.dataset.retry = text; else delete node.dataset.retry;
  return text;
}
