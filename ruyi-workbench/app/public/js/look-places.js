'use strict';

import { applyTranslations } from './i18n.js';
import { icon } from './icons.js';
import { createMoves } from './look-moves.js';
import { sayWhole } from './look-cut.js';
import { furnishTalk } from './look-talk.js';
import { furnishAnswers } from './look-answers.js';

// Where things stand on the left in the new look (3.5 面1, 面2). Nothing is drawn twice: the buttons of index.html are MOVED, with their ids, their listeners and their menus, and every
// step is noted, so that the old page comes back exactly as it was (next-look.browser.e2e.js compares the two).
//   top     how many run, wait for the person, stand in line and failed (4.0, rail-rows.js: a number that is pressed shows only these)
//           the two views as words, search, "new task"; the search field takes the place of that line
//   middle  the list (rail-rows.js)
//   foot    what was used today · "stop all" while something runs · the board · More: what stood in the gear menu and at the foot of the list · Settings
//   under the steward's box     the model he answers with (js/look-steward-model.js), and what new tasks may do without asking (it stood in the top line, which is gone)
//   in a window as narrow as a phone the list is a sheet over the talk, opened by one word; "stop all" stands in the top line then
// The line above the talk and the box below it: js/look-talk.js.
const doc = globalThis.document;
const $ = id => doc.getElementById(id);
export const RAIL_REDRAW = 'ruyi:rail';   // the list is to be drawn again
export const USAGE_EVENT = 'ruyi:usage';   // show what was used: that page stands beside a thread, so app.js goes to the workbench first

function furnish() {
  const moves = createMoves(doc), { later, make, named, word, add, move, set, listen } = moves, frame = $('appFrame'), rail = $('sidebar');

  // Without this class the rules that make a strip of dots out of the list in a narrow window do not reach it (css/layout.css): here it stays a list.
  rail.classList.replace('task-rail', 'look-rail'); later(() => rail.classList.replace('look-rail', 'task-rail'));

  /* the top of the list */
  const search = rail.querySelector('.search-wrap'), box = $('sessionSearch'), seek = make('button', 'icon-btn look-seek', { type: 'button', id: 'railSeekBtn', 'data-i18n-attr': named('rail.seek') });
  const glass = icon('search', 16); if (glass) seek.append(glass);
  const counts = add(make('div', 'look-counts', { id: 'railCounts', role: 'group', 'data-i18n-attr': 'aria-label:' + 'rail.counts' }), rail, rail.firstChild), nav = add(make('div', 'look-nav'), rail, counts.nextSibling);
  const views = make('div', 'look-views'), begin = make('div', 'look-make'); nav.append(views, begin);
  move($('lensSeg'), views); add(seek, begin); move($('newSessionBtn'), begin);
  // The workbench comes first here: it is where one is most of the time.
  move(views.querySelector('[data-lens="classic"]'), $('lensSeg'), views.querySelector('[data-lens="steward"]'));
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
  listen(counts, 'click', () => seeking(false), true);   // while one looks for something there is no other list
  listen(seek, 'click', () => seeking(true)); listen(shut, 'click', () => seeking(false));
  listen(box, 'keydown', event => { if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); event.stopPropagation(); seeking(false); } });
  listen(search, 'focusout', event => { if (!box.value && event.relatedTarget && !search.contains(event.relatedTarget)) seeking(false); });

  /* the foot */
  const foot = add(make('div', 'look-foot'), rail), stopAll = word('railStopAllBtn', 'rail.stopAll'), live = make('div', 'look-live', { id: 'railLive', hidden: '' }, make('span', '', { id: 'railLiveCount' }), stopAll);
  const used = make('button', 'look-word look-used', { type: 'button', id: 'railUsedBtn', 'data-i18n-attr': 'title:' + 'rail.usedOpen' }, make('span', '', { id: 'railUsedToday' })), bars = icon('chart', 16);
  if (bars) used.prepend(bars);
  stopAll.hidden = true; foot.append(make('div', 'look-use', {}, used, live)); later(() => { live.remove(); stopAll.remove(); });
  listen(used, 'click', () => { sheet(false); doc.dispatchEvent(new Event(USAGE_EVENT)); });   // the sheet first: closing it moves the keyboard
  move($('stewardStopBtn'), foot);
  const doors = make('div', 'look-doors'), gear = $('appGearBtn'), menu = $('appGearMenu'), settings = $('openSettingsBtn'), pocket = $('railPocket'), board = $('railBoardBtn');
  foot.append(doors);
  move(board, doors); move(gear.closest('.app-gear-wrap'), doors); add(make('span', 'look-preview-label', { 'data-i18n': 'app.badge.preview40' }), doors); move(settings, doors); set(settings, 'role', null);
  add(make('span', 'look-word', { 'data-i18n': 'look.board' }), board); for (const name of ['title', 'aria-label']) set(board, name, ''); set(board, 'data-i18n-attr', named('look.board'));
  add(make('span', 'look-word', { 'data-i18n': 'common.more' }), gear);
  for (const name of ['title', 'aria-label']) set(gear, name, '');
  set(gear, 'data-i18n-attr', named('common.more'));
  move(pocket, menu, menu.firstChild); set(pocket, 'role', 'group'); set(pocket, 'data-item-role', 'menuitem');
  for (const item of pocket.children) item.setAttribute('role', 'menuitem');
  later(() => { for (const item of pocket.children) item.removeAttribute('role'); });
  // What was put away from the list (rail-rows.js says how many, and shows them): the way the sample has it, behind 「更多」.
  add(make('button', 'ghost', { type: 'button', id: 'railArchivedBtn', role: 'menuitem', hidden: '' }), menu, $('threadBatchBtn'));
  let wide = frame.classList.contains('rail-board');
  // It takes its new width at once: while it grew, the lines of both sides were broken anew in every picture. (This runs before anything is painted.)
  const settle = on => { frame.classList.toggle('is-turning', on); }, width = new MutationObserver(() => {
    const now = frame.classList.contains('rail-board'); if (now === wide) return;
    wide = now; settle(true); doc.dispatchEvent(new CustomEvent(RAIL_REDRAW)); requestAnimationFrame(() => requestAnimationFrame(() => settle(false)));
  });
  width.observe(frame, { attributes: true, attributeFilter: ['class'] }); later(() => { width.disconnect(); settle(false); });

  /* what stood in the top line */
  const composer = $('stewardComposer'), words = add(make('div', 'look-words', {}, make('span', 'look-steward-model', { hidden: '' }), make('span', '', { 'data-i18n': 'look.newTasks' })), composer.parentNode, composer.nextSibling);
  move($('stewardShieldBtn').closest('.steward-shield-wrap'), words);
  add(make('div', 'look-above', { id: 'stewardAbove' }), composer.parentNode, composer);   // the same place above his box as above that of a thread: always there, for one line at a time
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
  const seat = () => { const inside = stopAll.contains(doc.activeElement); if (narrow?.matches) $('appTopbar').querySelector('.tb-right').append(stopAll); else live.append(stopAll); if (inside) stopAll.focus(); };
  seat();
  if (narrow) listen(narrow, 'change', () => { seat(); if (!narrow.matches) sheet(false); });
  listen(box, 'input', () => { if (box.value) { if (narrow?.matches) sheet(true); seeking(true); } });   // also when the command palette puts a word into it
  listen(opener, 'click', () => sheet(!frame.classList.contains('rail-open')));
  listen($('appStatusChip'), 'click', () => { if (narrow?.matches) sheet(true); });
  listen(doc, 'mousedown', event => { if (![rail, opener, stopAll, $('appStatusChip')].some(node => node.contains(event.target)) && !event.target.closest?.('.popover, .modal-backdrop')) sheet(false); });
  // Esc closes one layer: a menu, a field or a window that lies on the sheet first, then the sheet, and nothing that lies below it.
  listen(doc, 'keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || !frame.classList.contains('rail-open') || rail.classList.contains('is-seeking') || rail.classList.contains('is-picking') || !menu.hidden || doc.querySelector('.modal-backdrop:not(.hidden), .popover, .is-actions-open')) return;
    event.preventDefault(); event.stopImmediatePropagation(); sheet(false);
  }, true);
  // Something was chosen: the talk is what one wants to see now. Menus, headings and the search keep the sheet open.
  listen($('railList'), 'click', event => { if (event.target.closest('li.steward-board-thread:not(.rail-job)') && !event.target.closest('.steward-board-more, .steward-board-actions')) sheet(false); });
  listen(menu, 'click', event => { if (event.target.closest('#railArchivedBtn') && narrow?.matches) sheet(true); });
  listen(rail, 'click', event => { if (event.target.closest('.lens-btn, #newSessionBtn, #openSettingsBtn, .rail-pocket-item')) sheet(false); });

  furnishTalk(moves);
  furnishAnswers(moves);
  sayWhole(moves);
  if (box.value) seeking(true);
  for (const node of [rail, opener, stopAll, words]) applyTranslations(node);
  doc.dispatchEvent(new CustomEvent(RAIL_REDRAW));   // the numbers and the use of today have a place now
  return moves.back;
}

let back = null;
export function placeForLook(next) {
  if (!doc || !$('sidebar') || Boolean(back) === next) return;
  const active = doc.activeElement;
  if (next) back = furnish(); else { back(); back = null; applyTranslations($('sidebar')); applyTranslations($('appTopbar')); }
  if (active?.isConnected && active !== doc.activeElement) active.focus?.({ preventScroll: true });
}
