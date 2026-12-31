'use strict';

// thread-memory.js: what this thread is given to remember (4.0). The chip under the box says how many go along whatever is said next; it opens the list at
// the top of 过程 → 记忆: who gave each one and why, "not for this thread", "give it back", and "add one". The rules are the server's (00e, 13k1);
// this file shows its answer and never counts by itself. What the steward changes comes in as thread.memory.
import { api } from './net.js';
import { el, toast } from './util.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { state } from './state.js';

const LIST_MAX = 40;
// Why a memory that was given is not there now; 'given' says who gave it instead.
const WHY_NOT = Object.freeze({ no_room: 'threadMemory.state.noRoom', expired: 'threadMemory.state.expired', gone: 'threadMemory.state.gone', other_project: 'threadMemory.state.otherProject', vetoed: 'threadMemory.state.vetoed',
  steward_off: 'threadMemory.state.stewardOff', sensitive: 'threadMemory.state.sensitive', sealed: 'threadMemory.state.sealed', resting: 'threadMemory.state.resting' });
const keyOf = row => row.scope + ':' + row.id;

export function createThreadMemory({ chip, host, open, apiErrText = error => String(error?.message || error || ''), changed = () => {} } = {}) {
  let view = null, seq = 0, adding = false, words = '', choices = [], busy = false, told = '', wants = '';   // wants: where the keyboard goes with the next drawing
  const thread = () => state.currentSession?.id || '';
  const button = (cls, text, run) => { const node = el('button', cls, text); node.type = 'button'; node.disabled = busy; node.onclick = run; return node; };
  const url = more => '/api/session/memory-view?' + new URLSearchParams({ sessionId: thread(), ...more });

  function take(answer) {
    view = answer; choices = answer.choices || choices;
    const session = state.currentSession;
    if (session?.id === answer.sessionId && answer.fields) Object.assign(session, answer.fields);   // the library below draws its switches from these
    draw();
  }
  async function refresh() {
    const now = thread(), mine = ++seq;
    if (view && view.sessionId !== now) { view = null; adding = false; words = ''; told = ''; choices = []; draw(); }
    if (!now) return draw();
    try { const got = await api(url(adding ? { choices: '1' } : {})); if (mine === seq && thread() === now) take(got); } catch { if (mine === seq) { view = null; draw(); } }
  }
  const buttonOf = row => `[data-key="${CSS.escape(keyOf(row))}"] button`;
  // The list is drawn anew with every answer, also while somebody goes through it with the keyboard: the same place in the new one.
  const placeOf = node => (!host.contains(node) ? '' : node.closest('.thread-memory-add') ? 'input' : node.closest('[data-key]') ? `[data-key="${CSS.escape(node.closest('[data-key]').dataset.key)}"] button` : '.thread-memory-plus');
  // focusOn: where the keyboard goes on; the button that was pressed is gone by then.
  async function change(action, row, says, focusOn) {
    const now = thread(); if (busy || !now) return;
    busy = true; draw(); const mine = ++seq;
    try {
      const got = await api('/api/session/memory-pins', { method: 'POST', body: JSON.stringify({ sessionId: now, action, id: row.id, scope: row.scope, choices: adding }) });
      busy = false; if (mine !== seq || thread() !== now) return void refresh();
      told = says; wants = focusOn; take(got); changed();
    } catch (error) { busy = false; toast(apiErrText(error), 'err'); void refresh(); return; }
  }

  function line(row, off) {
    const item = el('li', off ? 'is-off' : row.state === 'given' ? '' : 'is-out'), text = el('div', 'thread-memory-text'), title = row.title || t('threadMemory.unnamed'); item.dataset.key = keyOf(row);
    text.append(el(off ? 'del' : 'p', '', title));
    if (row.text && row.text !== row.title && !off) text.append(el('span', 'thread-memory-more', row.text));
    const by = off ? t('threadMemory.off') : row.state !== 'given' ? t(WHY_NOT[row.state] || 'threadMemory.state.gone')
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
      const parts = words.toLowerCase().split(/\s+/).filter(Boolean), found = choices.filter(row => parts.every(part => (row.title + ' ' + row.text).toLowerCase().includes(part)));
      list.replaceChildren(...found.slice(0, LIST_MAX).map(row => {
        const item = el('li'), pick = button('', '', () => change('give', row, t('threadMemory.said.added', { title: row.title }), 'input'));
        pick.append(el('span', '', row.title)); if (row.text && row.text !== row.title) pick.append(el('small', '', row.text)); if (row.scope === 'steward') pick.append(el('small', '', t('threadMemory.fromSteward')));
        item.append(pick); return item;
      }));
      if (!found.length) list.append(el('li', 'muted', t(choices.length ? 'threadMemory.noneFound' : 'threadMemory.noneLeft')));
      else if (found.length > LIST_MAX) list.append(el('li', 'muted', t('threadMemory.moreFound', { count: found.length - LIST_MAX })));
    };
    search.oninput = () => { words = search.value; fill(); };
    box.onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); adding = false; words = ''; wants = '.thread-memory-plus'; draw(); } };
    fill(); box.append(search, list); return box;
  }
  function draw() {
    if (chip) {
      chip.hidden = !view;
      const label = !view ? '' : view.mode === 'off' ? t('threadMemory.chip.off') : view.count ? t('threadMemory.chip', { count: view.count }) : t('threadMemory.chip.none');
      const says = chip.querySelector('.steward-chip-value'); if (says && says.textContent !== label) says.textContent = label;
      chip.title = !view ? '' : t(view.mode === 'off' ? 'threadMemory.offNote' : 'threadMemory.chipHint');
    }
    if (!host) return;
    host.hidden = !view; if (!view) return host.replaceChildren();
    const active = document.activeElement, free = !active || active === document.body || host.contains(active), held = active ? placeOf(active) : '', typing = held === 'input' && active.matches('input') ? [active.selectionStart, active.selectionEnd] : null;
    const head = el('div', 'thread-memory-head'), title = el('h4', '', t('threadMemory.title')), plus = button('thread-memory-link thread-memory-plus', '', () => { adding = !adding; words = ''; wants = adding ? 'input' : '.thread-memory-plus'; if (adding) void refresh(); else draw(); });
    title.id = 'threadMemoryTitle'; host.setAttribute('aria-labelledby', title.id); plus.append(icon(adding ? 'close' : 'plus', 14), t(adding ? 'threadMemory.addDone' : 'threadMemory.add')); plus.setAttribute('aria-expanded', String(adding));
    head.append(title); if (view.mode !== 'off') head.append(plus);
    const list = el('ul', 'thread-memory-list'); list.append(...view.rows.map(row => line(row)), ...view.excluded.map(row => line(row, true)));
    const said = el('p', 'sr-only', told); said.setAttribute('role', 'status');
    const note = view.mode === 'off' ? 'threadMemory.offNote' : view.mode === 'fixed' ? 'threadMemory.fixedNote' : !view.rows.length ? 'threadMemory.emptyNote' : view.lookedUp ? 'threadMemory.moreNote' : '';
    host.replaceChildren(head, ...(adding && view.mode !== 'off' ? [chooser()] : []), ...(list.children.length ? [list] : []), ...(note ? [el('p', 'thread-memory-note', t(note))] : []), said);
    const next = free && !busy && host.querySelector(wants || held || 'input:not(*)'); if (!busy) wants = '';
    if (next) { next.focus({ preventScroll: true }); if (typing && next.matches('input')) next.setSelectionRange(...typing); }
  }

  if (chip) chip.onclick = () => { open(); host?.scrollIntoView?.({ block: 'nearest' }); host?.querySelector('button')?.focus({ preventScroll: true }); void refresh(); };
  globalThis.addEventListener?.('i18n:change', draw);
  return Object.freeze({ refresh, follow: events => events.on('thread.memory', data => { if (data?.sessionId === thread() && !busy) void refresh(); }) });
}
