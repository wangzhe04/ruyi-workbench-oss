'use strict';

import { applyTranslations } from './i18n.js';

// Where things stand on the left in the new look (3.5 面1, 面2). Nothing is drawn twice: the buttons of index.html are MOVED, with their ids, their listeners and their menus, and every
// step is noted, so that the old page comes back exactly as it was (next-look.browser.e2e.js compares the two).
//   top     the two views as words, "new task", and one word that becomes the search field
//   middle  the list (rail-rows.js)
//   foot    how many run and "stop all" · More: what stood in the gear menu and at the foot of the list · Settings
//   under the steward's box     what new tasks may do without asking (it stood in the top line, which is gone)
//   in a window as narrow as a phone the list is a sheet over the talk, opened by one word; "stop all" stands in the top line then
const doc = globalThis.document;
const $ = id => doc.getElementById(id);
export const RAIL_REDRAW = 'ruyi:rail';   // the list is to be drawn again

function furnish() {
  const undo = [], frame = $('appFrame'), rail = $('sidebar');
  const later = step => undo.push(step);
  const make = (tag, className, attributes = {}, ...children) => {
    const node = doc.createElement(tag); node.className = className;
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children); return node;
  };
  const named = key => `title:${key};aria-label:${key}`;
  const word = (id, key, className = 'look-word') => make('button', className, { type: 'button', id, 'data-i18n': key });
  const add = (node, parent, before = null) => { parent.insertBefore(node, before); later(() => node.remove()); return node; };
  const move = (node, parent, before = null) => { const mark = doc.createComment('look'); node.before(mark); parent.insertBefore(node, before); later(() => mark.replaceWith(node)); return node; };
  const set = (node, name, value) => { const was = node.getAttribute(name); if (value === null) node.removeAttribute(name); else node.setAttribute(name, value); later(() => { if (was === null) node.removeAttribute(name); else node.setAttribute(name, was); }); };
  const listen = (node, kind, run, first = false) => { node.addEventListener(kind, run, first); later(() => node.removeEventListener(kind, run, first)); };

  // Without this class the rules that make a strip of dots out of the list in a narrow window do not reach it (css/layout.css): here it stays a list.
  rail.classList.replace('task-rail', 'look-rail'); later(() => rail.classList.replace('look-rail', 'task-rail'));

  /* the top of the list */
  const search = rail.querySelector('.search-wrap'), box = $('sessionSearch'), seek = word('railSeekBtn', 'rail.seek');
  const views = add(make('div', 'look-views'), rail, rail.firstChild), begin = add(make('div', 'look-make'), rail, views.nextSibling);
  move($('lensSeg'), views); move($('newSessionBtn'), begin); add(seek, begin);
  const shut = add(make('button', 'icon-btn look-shut', { type: 'button', id: 'railSeekCloseBtn', 'data-i18n-attr': named('rail.seekClose') }, '×'), search, box.nextSibling);
  const seeking = open => {
    if (rail.classList.contains('is-seeking') === open) return;
    rail.classList.toggle('is-seeking', open);
    if (open) { box.focus(); return; }
    const inside = search.contains(doc.activeElement);
    if (box.value) { box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); }
    if (inside) seek.focus();
  };
  later(() => rail.classList.remove('is-seeking'));
  listen(seek, 'click', () => seeking(true)); listen(shut, 'click', () => seeking(false));
  listen(box, 'keydown', event => { if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); event.stopPropagation(); seeking(false); } });
  listen(search, 'focusout', event => { if (!box.value && event.relatedTarget && !search.contains(event.relatedTarget)) seeking(false); });

  /* the foot */
  const foot = add(make('div', 'look-foot'), rail), stopAll = word('railStopAllBtn', 'rail.stopAll'), live = make('div', 'look-live', { id: 'railLive', hidden: '' }, make('span', '', { id: 'railLiveCount' }), stopAll, make('small', '', { 'data-i18n': 'rail.quitStops' }));
  stopAll.hidden = true; foot.append(live); later(() => { live.remove(); stopAll.remove(); });
  move($('stewardStopBtn'), foot);
  const doors = make('div', 'look-doors'), gear = $('appGearBtn'), menu = $('appGearMenu'), settings = $('openSettingsBtn'), pocket = $('railPocket'), board = $('railBoardBtn');
  foot.append(doors);
  move(gear.closest('.app-gear-wrap'), doors); move(settings, doors); set(settings, 'role', null);
  add(make('span', 'look-word', { 'data-i18n': 'common.more' }), gear);
  for (const name of ['title', 'aria-label']) set(gear, name, '');
  set(gear, 'data-i18n-attr', named('common.more'));
  move(pocket, menu, menu.firstChild); set(pocket, 'role', 'group'); set(pocket, 'data-item-role', 'menuitem');
  for (const item of pocket.children) item.setAttribute('role', 'menuitem');
  later(() => { for (const item of pocket.children) item.removeAttribute('role'); });
  move(board, menu, pocket.nextSibling); set(board, 'data-i18n-attr', named('look.board')); set(board, 'role', 'menuitemcheckbox'); set(board, 'aria-checked', board.getAttribute('aria-pressed') || 'false'); set(board, 'aria-pressed', null);
  later(() => board.setAttribute('aria-pressed', String(frame.classList.contains('rail-board'))));
  let wide = frame.classList.contains('rail-board');
  const width = new MutationObserver(() => { const now = frame.classList.contains('rail-board'); if (now !== wide) { wide = now; doc.dispatchEvent(new CustomEvent(RAIL_REDRAW)); } });
  width.observe(frame, { attributes: true, attributeFilter: ['class'] }); later(() => width.disconnect());

  /* what stood in the top line */
  const composer = $('stewardComposer'), words = add(make('div', 'look-words', {}, make('span', '', { 'data-i18n': 'look.newTasks' })), composer.parentNode, composer.nextSibling);
  move($('stewardShieldBtn').closest('.steward-shield-wrap'), words);
  move($('appSideToggleBtn'), $('stewardHeader'));

  /* a window as narrow as a phone */
  const opener = add(make('button', 'look-word look-open', { type: 'button', id: 'railOpenBtn', 'data-i18n': 'rail.open', 'aria-controls': 'sidebar', 'aria-expanded': 'false' }), $('appTopbar').querySelector('.tb-left'));
  const main = $('appViews'), sheet = open => {
    if (frame.classList.contains('rail-open') === open) return;
    const inside = rail.contains(doc.activeElement);
    frame.classList.toggle('rail-open', open); main.inert = open; opener.setAttribute('aria-expanded', String(open));
    if (open) (rail.querySelector('[aria-current="true"]') || $('newSessionBtn')).focus(); else if (inside) opener.focus();
  };
  later(() => sheet(false));
  const narrow = globalThis.matchMedia?.('(max-width: 760px)');
  // While something runs, the word that stops it is in sight: here the foot of the list is not, so it stands beside the count above.
  const seat = () => { const inside = stopAll.contains(doc.activeElement); if (narrow?.matches) $('appTopbar').querySelector('.tb-right').append(stopAll); else live.insertBefore(stopAll, live.lastElementChild); if (inside) stopAll.focus(); };
  seat();
  if (narrow) listen(narrow, 'change', () => { seat(); if (!narrow.matches) sheet(false); });
  listen(box, 'input', () => { if (box.value) { if (narrow?.matches) sheet(true); seeking(true); } });   // also when the command palette puts a word into it
  listen(opener, 'click', () => sheet(!frame.classList.contains('rail-open')));
  listen($('appStatusChip'), 'click', () => { if (narrow?.matches) sheet(true); });
  listen(doc, 'mousedown', event => { if (![rail, opener, stopAll, $('appStatusChip')].some(node => node.contains(event.target)) && !event.target.closest?.('.popover, .modal-backdrop')) sheet(false); });
  // Esc closes one layer: a menu, a field or a window that lies on the sheet first, then the sheet, and nothing that lies below it.
  listen(doc, 'keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || !frame.classList.contains('rail-open') || rail.classList.contains('is-seeking') || !menu.hidden || doc.querySelector('.modal-backdrop:not(.hidden), .popover, .is-actions-open')) return;
    event.preventDefault(); event.stopImmediatePropagation(); sheet(false);
  }, true);
  // Something was chosen: the talk is what one wants to see now. Menus, headings and the search keep the sheet open.
  listen($('railList'), 'click', event => { if (event.target.closest('li.steward-board-thread') && !event.target.closest('.steward-board-more, .steward-board-actions')) sheet(false); });
  listen(rail, 'click', event => { if (event.target.closest('.lens-btn, #newSessionBtn, #openSettingsBtn, .rail-pocket-item')) sheet(false); });

  if (box.value) seeking(true);
  for (const node of [rail, opener, stopAll, words]) applyTranslations(node);
  return () => { while (undo.length) undo.pop()(); };
}

let back = null;
export function placeForLook(next) {
  if (!doc || !$('sidebar') || Boolean(back) === next) return;
  const active = doc.activeElement;
  if (next) back = furnish(); else { back(); back = null; applyTranslations($('sidebar')); applyTranslations($('appTopbar')); }
  if (active?.isConnected && active !== doc.activeElement) active.focus?.({ preventScroll: true });
}
