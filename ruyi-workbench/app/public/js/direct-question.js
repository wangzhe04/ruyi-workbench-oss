'use strict';

// A question that a connector asks, not the model (server: 04 `direct`, 04m). The answer goes to that service and nowhere else, so
// the window says who gets it, does not pretend that the model asks, can say no, and asks once more before words leave that
// protection would hide. Only this window may answer such a question: other cards show a way to it (`askedBy`).
import { el } from './util.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { apiErrorInfo } from './net.js';

// { name, address, says, page } of the service that asks, or null for a question of the model.
export const askedBy = questions => (Array.isArray(questions) ? questions : []).find(question => question && question.from)?.from || null;

// What a card or the window shows as the question. For a service the server keeps its words apart (from.says): the text of the
// question itself is what the steward and the bots read, and says only who asks.
export const questionText = question => String(question?.from?.says || question?.question || question?.header || question?.title || '');
// The same outside the window. Nothing there says who is speaking, so the name of the service stands before its words. It comes
// first, because a place that cuts a long text cuts its end.
export const namedQuestion = question => question?.from?.says ? t('ask.direct.named', { name: question.from.name, words: question.from.says }) : questionText(question);

// The page that a service wants to open, in full: nothing is opened before the click (server 04m visit).
export function pageAddress(from) {
  const box = el('div', 'ask-direct-page');
  box.append(el('div', 'ask-context-label', t('ask.direct.page')), el('div', 'ask-direct-address', from.page));
  let host = ''; try { host = new URL(from.page).hostname; } catch { /* shown as it came */ }
  if (/(?:^|\.)xn--/.test(host)) box.append(el('div', 'ask-direct-secrets', t('ask.direct.oddAddress')));
  return box;
}

export function askIntro(from, engine) {
  const intro = el('div', 'ask-intro'), mark = el('div', 'ask-intro-mark'), copy = el('div', 'ask-intro-copy');
  mark.appendChild(icon('sparkles', 18));
  copy.append(el('div', 'ask-intro-title', from ? t('ask.direct.introTitle', { name: from.name }) : t('ask.introTitle')),
    el('div', 'ask-intro-detail', from ? t('ask.direct.introDetail', { address: from.address || from.name }) : t('ask.introDetail', { engine })));
  if (from) copy.append(el('div', 'ask-intro-detail ask-direct-secrets', t('ask.direct.noSecrets')));
  intro.append(mark, copy);
  return intro;
}

export function declineButton(decline) {
  const button = el('button', 'ghost ask-direct-decline', t('ask.direct.decline'));
  button.type = 'button';
  button.onclick = () => decline(button);
  return button;
}

// The answer was not sent, because protection found something in it. Says what, and offers to send it as it is. true = shown.
export function protectedNotice(body, error, send) {
  body.querySelector('.ask-direct-protected')?.remove();
  const info = apiErrorInfo(error);
  if (info.code !== 'question.value_protected') return false;
  const kinds = (Array.isArray(info.params?.kinds) ? info.params.kinds : []).map(kind => t('privacy.category.' + kind));
  const box = el('div', 'ask-direct-protected'), button = el('button', 'mini', t('ask.direct.sendAnyway'));
  box.setAttribute('role', 'alert');
  button.type = 'button';
  button.onclick = () => { box.remove(); send(); };
  box.append(el('p', '', t('ask.direct.protected', { kinds: [...new Set(kinds)].join(t('ask.direct.comma')) })), button);
  // What was found belongs to these words. Other words are looked at again.
  body.addEventListener('input', () => box.remove(), { once: true });
  body.append(box);
  box.scrollIntoView?.({ block: 'nearest' });
  return true;
}

// The note under an answered question of a service. A question that nobody answered has none: it would speak of "your answer".
export const givenTo = ({ status, answeredTo } = {}) => answeredTo && status === 'answered' ? t('ask.direct.given', { name: answeredTo }) : '';
