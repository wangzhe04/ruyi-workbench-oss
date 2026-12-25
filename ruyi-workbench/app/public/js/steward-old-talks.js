'use strict';

import { buildModal } from './modal.js';
import { button, byId, el, stewardReadableContent } from './steward-chips.js';
import { stewardReason } from './steward-conversation.js';
import { fmtTime } from './util.js';

// The talks with the steward that "New conversation" has put away: a list (when, first words), and one of them to read.
// Read only: nothing here writes, sends or deletes. What a row and a talk hold is decided by 13q (stewardTalksList / stewardTalkOpen).
export function bindOldTalks(deps) {
  byId('stewardOldTalks')?.addEventListener('click', () => openOldTalks(deps));
}

export function openOldTalks({ api, t, renderMarkdownInto = null }) {
  const list = el('div', ''), talk = el('div', ''), rows = el('div', 'onboard-wiz-cards'), said = el('div', 'steward-feed');
  const note = el('p', 'muted'), about = el('p', 'muted'), foot = el('span', '');
  note.setAttribute('role', 'status');
  let asked = 0, from = null;   // an answer that comes after another click is not drawn any more
  const older = button('steward-act', t('stewardShell.oldTalks.older'), () => load(older.dataset.before));
  const back = button('steward-act', t('stewardShell.oldTalks.back'), () => { asked += 1; note.textContent = ''; show(false); });
  const show = open => { list.hidden = open; talk.hidden = !open; back.hidden = !open; if (!open) from?.focus(); };
  const ask = async query => {
    const mine = asked += 1;
    note.textContent = t('stewardShell.oldTalks.loading');
    try {
      const answer = await api('/api/steward/talks' + query);
      if (mine !== asked) return null;
      note.textContent = '';
      return answer;
    } catch (error) {
      if (mine === asked) note.textContent = stewardReason(error, t);
      return null;
    }
  };
  async function load(before = '') {
    const answer = await ask(before ? '?before=' + encodeURIComponent(before) : '');
    if (!answer) return;
    for (const row of answer.talks) rows.append(card(row));
    about.textContent = rows.childElementCount ? t('stewardShell.oldTalks.about', { count: answer.keep }) : t('stewardShell.oldTalks.none');
    older.dataset.before = answer.next;
    older.hidden = !answer.next;
  }
  function card(row) {
    const start = fmtTime(row.from), end = fmtTime(row.to);
    const words = row.unreadable ? t('stewardShell.oldTalks.unreadable') : row.large ? t('stewardShell.oldTalks.long') : stewardReadableContent(row.words) || '…';
    const node = button('onboard-wiz-card', null, () => { from = node; void open(row); });
    node.disabled = row.unreadable === true;
    node.append(el('div', 'onboard-wiz-card-title', words), el('div', 'onboard-wiz-card-desc', start === end ? end : start + ' – ' + end));
    return node;
  }
  async function open(row) {
    const answer = await ask('?id=' + encodeURIComponent(row.id));
    if (!answer) return;
    said.replaceChildren();
    if (answer.omitted) said.append(el('p', 'muted', t('stewardShell.oldTalks.omitted', { count: answer.omitted })));
    for (const message of answer.messages) said.append(line(message));
    show(true);
    back.focus();
  }
  function line(message) {
    const mine = message.role === 'user';
    const node = el('div', 'steward-msg ' + (mine ? 'steward-msg-user' : 'steward-msg-ruyi is-group-start is-group-end'));
    const text = mine ? message.text : stewardReadableContent(message.text) || t('stewardShell.chat.unreadable');
    const words = el('div', 'steward-say', text);
    if (!mine && renderMarkdownInto) { try { renderMarkdownInto(words, text, { conversation: true }); words.classList.add('md'); } catch { words.textContent = text; } }
    node.append(el('small', 'muted', (mine ? t('stewardShell.oldTalks.you') : t('stewardShell.oldTalks.steward')) + ' · ' + fmtTime(message.at)), words);
    if (message.cut) node.append(el('small', 'muted', t('stewardShell.oldTalks.cut')));
    return node;
  }
  older.hidden = true;
  list.append(about, rows, older);
  talk.append(said);
  foot.append(back);
  const body = el('div', 'steward-old-talks');
  body.append(note, list, talk);
  const modal = buildModal({ title: t('stewardShell.oldTalks.title'), body, foot, size: '' });
  show(false);
  void load();
  return modal;
}
