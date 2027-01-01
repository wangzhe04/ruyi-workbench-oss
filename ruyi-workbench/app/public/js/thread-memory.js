'use strict';

// thread-memory.js: what this thread is given to remember (4.0). The chip under the box says how many go along whatever is said next; it opens the list at
// the top of 过程 → 记忆: who gave each one and why, "not for this thread", "give it back", and "add one". The rules are the server's (00e, 13k1);
// this file shows its answer and never counts by itself. What the steward changes comes in as thread.memory.
import { api } from './net.js';
import { el, toast } from './util.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { state } from './state.js';

const LIST_STEP = 40, FEW = 8;   // choices added at once; lines before "show all" - a thread can have two hundred, and the library stands below them
// Why a memory that was given is not there now; 'given' says who gave it instead.
const WHY_NOT = Object.freeze({ no_room: 'threadMemory.state.noRoom', expired: 'threadMemory.state.expired', gone: 'threadMemory.state.gone', other_project: 'threadMemory.state.otherProject', vetoed: 'threadMemory.state.vetoed',
  steward_off: 'threadMemory.state.stewardOff', sensitive: 'threadMemory.state.sensitive', sealed: 'threadMemory.state.sealed', by_itself: 'threadMemory.state.byItself', resting: 'threadMemory.state.resting', off: 'threadMemory.state.memoryOff' });
const keyOf = row => [row.scope, row.projectKey, row.id, row.state === 'gone' && row.born].filter(Boolean).join(':');   // another note can stand where one is gone
// Each answer says when the server looked (memoryAsOf). The list here and the switches of the library (skills-memory.js) ask for themselves: of all their answers
// the one that was looked up last counts, in whatever order they arrive.
const latest = new Map();   // by thread: an answer for the one before can still be on its way when it is opened again
export function threadMemoryIsNewest(sessionId, fields) {
  const at = Number(fields?.memoryAsOf) || 0; if (at && at < latest.get(sessionId)) return false;   // each one is asked, also one that was overtaken by a later question: it can have looked last
  if (at) latest.set(sessionId, at); return true;
}

// A change made somewhere else on this page (the switches of the library) has brought the whole answer with it: the list and the chip show that one.
let showHere = () => {};
export const showThreadMemory = answer => showHere(answer);

export function createThreadMemory({ chip, host, open, apiErrText = error => String(error?.message || error || ''), changed = () => {} } = {}) {   // changed(view): each answer, for the switches of the library below
  let view = null, seq = 0, adding = false, words = '', choices = [], shown = LIST_STEP, busy = false, wants = '', all = false, touched = '';   // wants: where the keyboard goes with the next drawing; touched: the line that was changed last stays in sight
  let composing = false, undrawn = false, late = null, looking = 0;   // looking: how many questions for the choices are on their way. composing: a word is being put together in the search (Chinese input), or an answer is on its way: what comes in meanwhile waits. late: the revisions that were named ('' for something else than this thread)
  const catchUp = () => { const waited = late; late = null; if (waited?.some(rev => rev !== view?.fields?.memoryRevision)) void refresh(); };
  // Stays in the page while the list is drawn anew: a status line that comes and goes with its text in it is not read out.
  const body = el('div', 'thread-memory-body'), said = el('p', 'sr-only'); said.setAttribute('role', 'status'); host?.replaceChildren(body, said);
  const tell = text => { if (said.textContent !== text) said.textContent = text; };
  const thread = () => state.currentSession?.id || '';
  const button = (cls, text, run) => { const node = el('button', cls, text); node.type = 'button'; node.disabled = busy; node.onclick = run; return node; };
  const url = more => '/api/session/memory-view?' + new URLSearchParams({ sessionId: thread(), ...more });

  function take(answer, again = true) {
    if (!threadMemoryIsNewest(answer.sessionId, answer.fields)) return again ? void refresh() : undefined;   // the library knows a newer state by now
    const has = new Set([...answer.rows, ...answer.excluded].map(row => row.scope + ':' + row.id)); for (const row of [...answer.rows, ...answer.excluded, ...(answer.choices || [])]) if (row.scope === 'project') row.home = answer.projectKey;   // another project can have a note of the same id
    view = answer; choices = answer.choices || choices.filter(row => !has.has(row.scope + ':' + row.id)); draw(); changed(answer);
    if (adding && !answer.choices && view.mode !== 'off' && !looking) void refresh();   // newer than the choices that stand here
  }
  async function refresh() {
    const now = thread(), mine = ++seq; late = null;
    if (view && view.sessionId !== now) { composing = false; view = null; adding = false; words = ''; choices = []; shown = LIST_STEP; all = false; touched = ''; tell(''); draw(); }
    if (!now) return draw();
    const whole = adding; if (whole) looking++;
    try { const got = await api(url(whole ? { choices: '1' } : {})).finally(() => { if (whole) looking--; }); if (thread() === now) take(got, mine === seq); } catch (error) { if (mine === seq) { if (error?.status === 404) view = null; draw(); } }   // no line: what was there last stays, and the keyboard in it
  }
  const buttonOf = row => `[data-key="${CSS.escape(keyOf(row))}"] button`;
  // The list is drawn anew with every answer, also while somebody goes through it with the keyboard: the same place in the new one.
  const placeOf = node => (!host.contains(node) ? '' : node.closest('[data-key]') ? `[data-key="${CSS.escape(node.closest('[data-key]').dataset.key)}"] button` : node.closest('.thread-memory-add') ? 'input' : node.closest('.thread-memory-all') ? '.thread-memory-all' : '.thread-memory-plus');
  // focusOn: where the keyboard goes on; the button that was pressed is gone by then.
  async function change(action, row, says, focusOn) {
    const now = thread(); if (busy || !now) return;
    const from = placeOf(document.activeElement); busy = true; draw(); ++seq;
    try {
      const got = await api('/api/session/memory-pins', { method: 'POST', body: JSON.stringify({ sessionId: now, action, id: row.id, scope: row.scope, projectKey: row.projectKey || row.home, born: row.born, choices: adding }) });
      busy = false; if (thread() !== now) return void refresh();
      touched = keyOf(row); wants = focusOn; take(got); tell(says); catchUp();
    } catch (error) { busy = false; wants = from; toast(apiErrText(error), 'err'); void refresh(); }   // nothing was done: the keyboard goes back to where it was
  }

  function line(row, off) {
    const item = el('li', off ? 'is-off' : row.state === 'given' ? '' : 'is-out'), text = el('div', 'thread-memory-text'), title = row.title || t('threadMemory.unnamed'); item.dataset.key = keyOf(row);
    text.append(el(off ? 'del' : 'p', '', title));
    if (row.text && row.text !== row.title && !off) text.append(el('span', 'thread-memory-more', row.text));
    const by = off ? t('threadMemory.off') : row.state !== 'given' ? t(WHY_NOT[row.state === 'resting' && view.mode === 'off' ? 'off' : row.state] || 'threadMemory.state.gone')
      : row.by === 'person' ? t('threadMemory.by.person') : row.by === 'core' ? t('threadMemory.by.core') : row.why ? t('threadMemory.by.stewardWhy', { why: row.why }) : t('threadMemory.by.steward');
    text.append(el('small', '', by)); item.append(text);
    if (off) {
      const back = button('thread-memory-link', t('threadMemory.back'), () => change('give', row, t('threadMemory.said.back', { title }), buttonOf(row)));
      back.setAttribute('aria-label', t('threadMemory.backName', { title })); if (view.mode !== 'off') item.append(back);
    } else {
      const away = button('thread-memory-x', '', () => change('take', row, t('threadMemory.said.taken', { title }), buttonOf(row)));
      away.append(icon('close', 14)); away.title = t('threadMemory.take'); away.setAttribute('aria-label', t('threadMemory.takeName', { title })); item.append(away);
    }
    return item;
  }
  function chooser() {
    const box = el('div', 'thread-memory-add'), search = el('input'), list = el('ul', 'thread-memory-choices');
    search.type = 'search'; search.value = words; search.placeholder = t('threadMemory.search'); search.setAttribute('aria-label', t('threadMemory.search'));
    const fill = () => {
      const parts = words.toLowerCase().split(/\s+/).filter(Boolean), found = choices.filter(row => parts.every(part => (row.find || (row.title + ' ' + row.text).toLowerCase()).includes(part)));   // find: all the words of it, here stands only their beginning
      list.replaceChildren(...found.slice(0, shown).map(row => {
        const item = el('li'); item.dataset.key = keyOf(row); const pick = button('', '', () => change('give', row, t('threadMemory.said.added', { title: row.title }), 'input'));
        pick.append(el('span', '', row.title)); if (row.text && row.text !== row.title) pick.append(el('small', '', row.text)); if (row.scope === 'steward') pick.append(el('small', '', t('threadMemory.fromSteward')));
        item.append(pick); return item;
      }));
      if (!found.length) list.append(el('li', 'muted', t(choices.length ? 'threadMemory.noneFound' : 'threadMemory.noneLeft')));
      else if (found.length > shown) {
        const item = el('li'), from = shown, more = button('thread-memory-link thread-memory-more-found', t('threadMemory.moreFound', { count: found.length - shown }), () => { shown += LIST_STEP; fill(); list.children[from]?.querySelector('button')?.focus({ preventScroll: true }); });
        item.append(more); list.append(item);
      }
    };
    search.oninput = () => { words = search.value; shown = LIST_STEP; fill(); };
    search.addEventListener('compositionstart', () => { composing = true; }); search.addEventListener('compositionend', () => { composing = false; if (undrawn) draw(); catchUp(); });
    box.onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); composing = adding = false; words = ''; shown = LIST_STEP; wants = '.thread-memory-plus'; draw(); catchUp(); } };
    fill(); box.append(search, list); return box;
  }
  function draw() {
    if (composing && document.activeElement?.matches?.('input') && body.contains(document.activeElement)) return void (undrawn = true);   // with each drawing the search is a new one, and half a word would be lost
    composing = undrawn = false;
    if (chip) {
      chip.hidden = !view;
      const label = !view ? '' : view.mode === 'off' ? t('threadMemory.chip.off') : view.count ? t('threadMemory.chip', { count: view.count }) : t('threadMemory.chip.none');
      const says = chip.querySelector('.steward-chip-value'); if (says && says.textContent !== label) says.textContent = label;
      chip.title = !view ? '' : t(view.mode === 'off' ? 'threadMemory.offNote' : 'threadMemory.chipHint');
    }
    if (!host) return;
    host.hidden = !view; if (!view) return body.replaceChildren();
    const active = document.activeElement, free = !active || active === document.body || host.contains(active), held = active ? placeOf(active) : '', typing = held === 'input' && active.matches('input') ? [active.selectionStart, active.selectionEnd] : null;
    const head = el('div', 'thread-memory-head'), title = el('h4', '', t('threadMemory.title')), plus = button('thread-memory-link thread-memory-plus', '', () => { adding = !adding; words = ''; shown = LIST_STEP; wants = adding ? 'input' : '.thread-memory-plus'; if (adding) void refresh(); else draw(); });
    const scrolled = adding && body.querySelector('.thread-memory-choices')?.scrollTop || 0;   // a list of choices is a long one
    title.id = 'threadMemoryTitle'; host.setAttribute('aria-labelledby', title.id); plus.append(icon(adding ? 'close' : 'plus', 14), t(adding ? 'threadMemory.addDone' : 'threadMemory.add')); plus.setAttribute('aria-expanded', String(adding));
    head.append(title); if (view.mode !== 'off') head.append(plus);
    const long = Math.max(view.rows.length, view.excluded.length) > FEW + 2, few = rows => (all || rows.length <= FEW + 2 ? rows : rows.filter((row, i) => i < FEW || keyOf(row) === touched)), rows = few(view.rows), off = few(view.excluded), total = view.rows.length + view.excluded.length;
    const list = el('ul', 'thread-memory-list'); list.append(...rows.map(row => line(row)), ...off.map(row => line(row, true)));
    const more = long ? button('thread-memory-link thread-memory-all', t(all ? 'threadMemory.showFew' : 'threadMemory.showAll', { count: total }), () => { all = !all; wants = '.thread-memory-all'; draw(); }) : null; more?.setAttribute('aria-expanded', String(all));
    const note = view.mode === 'off' ? 'threadMemory.offNote' : view.mode === 'fixed' ? 'threadMemory.fixedNote' : !view.rows.length ? 'threadMemory.emptyNote' : view.lookedUp ? 'threadMemory.moreNote' : '';
    body.replaceChildren(head, ...(adding && view.mode !== 'off' ? [chooser()] : []), ...(list.children.length ? [list] : []), ...(more ? [more] : []), ...(note ? [el('p', 'thread-memory-note', t(note))] : []), ...(view.stillKnows ? [el('p', 'thread-memory-note thread-memory-still-knows', t('threadMemory.stillKnows'))] : []));
    const choosing = scrolled && body.querySelector('.thread-memory-choices'); if (choosing) choosing.scrollTop = scrolled;
    const next = free && !busy && host.querySelector(wants || held || 'input:not(*)'); if (!busy) wants = '';
    if (next) { next.focus({ preventScroll: true }); if (typing && next.matches('input')) next.setSelectionRange(...typing); }
  }

  if (chip) chip.onclick = () => { open(); host?.scrollIntoView?.({ block: 'start' }); host?.querySelector('button')?.focus({ preventScroll: true }); void refresh(); };
  globalThis.addEventListener?.('i18n:change', draw);
  // Without a thread: something in the library or in the steward's memory has changed, and this thread may have it.
  // While an answer is on its way, or a word is put together, it waits. The thread has sent the revision it has now: if the answer brings the same, there is nothing to ask.
  const changedElsewhere = data => {
    if (data?.sessionId && data.sessionId !== thread()) return;
    if (!busy && !composing) return void refresh();
    (late ||= []).push(data?.sessionId && data.rev || '');
  };
  showHere = answer => { if (!answer?.rows || answer.sessionId !== thread()) return; if (busy || composing) (late ||= []).push(answer.fields?.memoryRevision || ''); else take(answer); };
  return Object.freeze({ refresh, follow: events => events.on('thread.memory', changedElsewhere) });
}
