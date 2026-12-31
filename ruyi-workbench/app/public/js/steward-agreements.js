'use strict';

import { buildModal } from './modal.js';
import { button, el } from './steward-chips.js';
import { stewardReason } from './steward-conversation.js';
import { fmtTime, fmtWallDay } from './util.js';

// "What we agreed" (plan 170, item 6): what the steward keeps to at every wake - the person's wishes, threads to be left alone, what the steward has
// promised, what is not finished, and what was said when a thread was handed over. To look at and to take off; new entries come from the talk only.
// What a row holds is decided by 13o1 stewardAgreementsPage. It opens from the foot of the left column (rail-pocket.js), in both views.

const KINDS = ['wish', 'hold', 'promise', 'open', 'handover'];

export function openAgreements(own) {
  const { body, load } = agreementsPage(own), modal = buildModal({ title: own.t('stewardShell.agreed.title'), body, size: '' });
  void load();
  return modal;
}

// The list by itself: the new look has it in the column beside his talk (js/look-steward.js). load(said, quiet) reads it again; quiet: it does not say so.
export function agreementsPage({ api, t }) {
  const note = el('p', 'muted'), about = el('p', 'muted'), groups = el('div', ''), body = el('div', 'steward-agreed');
  note.setAttribute('role', 'status');
  const says = key => t('stewardShell.agreed.' + key);
  function draw(entries) {
    groups.replaceChildren();
    about.textContent = says(entries.length ? 'about' : 'none');
    body.classList.toggle('is-empty', !entries.length);
    const add = (title, rows) => {
      if (!rows.length) return;
      const list = el('ul', 'steward-agreed-list');
      list.append(...rows.map(row));
      groups.append(el('h4', 'settings-subhead', title), list);
    };
    for (const kind of KINDS) add(says('kind.' + kind), entries.filter(entry => entry.kind === kind && !entry.over));
    add(says('over'), entries.filter(entry => entry.over));
  }
  function row(entry) {
    const item = el('li', 'steward-agreed-item'), words = el('div', 'steward-agreed-words'), actions = el('div', 'steward-agreed-actions');
    const mine = ['wish', 'hold', 'handover'].includes(entry.kind);   // the person's own sentence, word for word
    const lines = [entry.sessionId && (entry.title ? t('stewardShell.agreed.thread', { title: entry.title }) : says('threadGone')),
      mine && entry.at && t('stewardShell.agreed.said', { when: fmtTime(entry.at) }),
      entry.until ? t('stewardShell.agreed.until', { when: fmtWallDay(entry.until) }) : entry.kind === 'hold' && says('noEnd')].filter(Boolean);
    words.append(el('div', 'steward-agreed-text', mine ? t('stewardShell.agreed.quote', { text: entry.text }) : entry.text));
    if (entry.note) words.append(el('small', 'muted', t('stewardShell.agreed.note', { text: entry.note })));
    if (lines.length) words.append(el('small', 'muted', lines.join(' · ')));
    // His whole message is one wish; what it says about a thread that is free again no longer counts.
    for (const title of entry.freed || []) words.append(el('small', 'muted', title ? t('stewardShell.agreed.freed', { title }) : says('freedGone')));
    const ask = button('btn btn-sm', says('takeOff'), () => {
      const yes = button('btn btn-sm', says('yes'), () => { yes.disabled = true; void takeOff(entry); });
      const no = button('btn btn-sm', says('keep'), () => { actions.replaceChildren(ask); ask.focus(); });
      actions.replaceChildren(el('small', 'muted', says(entry.kind === 'hold' && !entry.over ? 'sureHold' : 'sure')), yes, no);
      no.dataset.confirm = 'cancel';
      yes.focus();
    });
    ask.setAttribute('aria-label', says('takeOff') + ': ' + entry.text);
    actions.append(ask);
    item.append(words, actions);
    return item;
  }
  async function takeOff(entry) {
    let said = says('gone');
    try { await api('/api/steward/agreements/remove', { method: 'POST', body: JSON.stringify({ id: entry.id }) }); }
    catch (error) { said = stewardReason(error, t); }
    await load(said);                                     // also when it did not work: the list shows what is really there
    body.focus();
  }
  async function load(said = '', quiet = false) {
    if (!quiet) note.textContent = said || says('loading');
    try { draw((await api('/api/steward/agreements')).entries); note.textContent = said; }
    catch (error) { note.textContent = stewardReason(error, t); }
  }
  body.tabIndex = -1;
  body.append(note, about, groups);
  return { body, load };
}
