'use strict';

import { getLocale } from './i18n.js';

// One line under the talk while the model of the steward does not answer: how often it was tried and when it tries next.
// An attempt that failed no longer stands in the talk, so without this line nobody sees that the steward is stuck.
// `retry` is that of GET /api/steward/state (13q stewardRetryState): { at, tries, refused? }, null while all is well; at '' = trying now.
export function stewardRetryWords(retry, locale = getLocale()) {
  const tries = Number(retry && retry.tries) || 0;
  if (!tries) return null;
  const at = Date.parse(retry.at), what = retry.refused === true ? 'refused' : 'down';
  if (!Number.isFinite(at)) return { key: `stewardShell.retry.${what}Now`, params: { tries } };
  return { key: `stewardShell.retry.${what}`, params: { tries, time: new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) } };
}

// The node also holds the sentence of a view that could not open (steward-shell.js recoverStewardShell): only the own line is taken away.
// A reader hears what is written into it, so it is written only when it says something else.
export function showStewardRetry(retry, t, node = globalThis.document?.getElementById('stewardStatus')) {
  const words = stewardRetryWords(retry);
  if (!node || (!words && node.dataset.retry !== 'true')) return '';
  const text = words ? t(words.key, words.params) : '';
  if (node.textContent !== text) node.textContent = text;
  if (words) node.dataset.retry = 'true'; else delete node.dataset.retry;
  return text;
}
