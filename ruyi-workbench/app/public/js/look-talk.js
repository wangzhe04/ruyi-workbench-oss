'use strict';

import { applyTranslations, t } from './i18n.js';
import { icon } from './icons.js';
import { closePopover, popover } from './popover.js';
import { questions } from './thread-say.js';
import { furnishSide } from './look-side.js';
import { furnishStewardPages } from './look-steward.js';
import { sinceOf, spanOf } from './look-time.js';
import { ROW_WORDS, rowWord } from './rail-rows.js';
import { furnishProgress } from './progress-list.js';
import { onSight, threadBeside } from './beside.js';

// The line above the talk and the box below it in the new look (3.5 面6). As in js/look-places.js nothing is drawn twice: what index.html has is moved, with its id and its listeners.
//   the line     the name with its menu, what the thread is at, for how long and how far (js/progress-list.js), its folder and branch (4.0); at the right 过程
//                and 成果, which open and shut the right side
//   the menu     what one does with the whole thread, and what stood in the three rows of today: the steward's eye on it, the way to him, the folder, the crew
//   the box      add · the words · stop · microphone · send. Nothing in it ever changes its width; what the microphone has to say stands on the upper edge
//   above it     48 px that are always there, for one line at a time
//   below it     which model and how long it thinks, what it asks about (js/quiet-choices.js), and at the end how much of the context is left; then the folders (js/second-folder.js)
const doc = globalThis.document;
const $ = id => doc.getElementById(id);
const RESULTS = ['artifacts', 'changes'];           // the pages of the right side that belong to 成果; all others belong to 过程
let acts = null, live = null, begin = () => {};   // begin: another thread in the same task (the steward does it, js/steward-board.js)

// state: the thread that is open. results: what it has made. The others are what a menu of the thread can do; they are those of the page of today. app.js hands them over once.
export function bindTalk(own) { acts = own; live?.paint(); }
export const SIDE_DRAWER = '(width < 1120px)';
// What is measured is written on the nodes that use it, not on the page: everything below a node inherits it and is worked out again, and beside the steward that would be his whole talk,
// at every thread that is opened.
function measures(later, names, nodes) {
  const on = nodes.filter(Boolean);
  later(() => { for (const node of on) { for (const name of names) node.style.removeProperty(name); if (!node.getAttribute('style')) node.removeAttribute('style'); } });
  return (name, wide) => { for (const node of on) if (node.style.getPropertyValue(name) !== wide) node.style.setProperty(name, wide); };
}
// The right side of a thread lies over its talk: in a narrow window, and always beside the steward.
export const sideLiesOver = () => threadBeside() || Boolean(globalThis.matchMedia?.(SIDE_DRAWER).matches);
// js/thread-head.js: the thread or what is known about it has changed. row: its line in the list on the left, or null.
// state: what the thread is at (needs_you, running, …, js/mission-state.js). room: how much of the context is used, in percent, or null when nobody knows.
export function paintTalk(row = null, another = null, state = '', room = () => null) { if (another) begin = another; live?.paint(row, state, room); }
// js/chat-stream-runtime.js: in the new look the way to stop stands beside the way to send and never takes its place. false: the page of today, one button for both.
export function stopsApart(running, stop) { return live ? live.run(running, stop) : false; }

// js/navigation-controls.js, the menu of the plus: helpers for the next message. The button of the page of today does it.
export function helpersItem(close) {
  const button = $('agentTeamBtn'), on = button.getAttribute('aria-pressed') === 'true', item = doc.createElement('button'), glyph = icon('agents', 16), sign = doc.createElement('i');
  item.type = 'button'; item.className = 'cm-item look-helpers'; item.setAttribute('role', 'menuitemcheckbox'); item.setAttribute('aria-checked', String(on)); item.disabled = button.disabled; item.title = button.title;
  sign.className = 'look-switch'; if (glyph) item.append(glyph); item.append(t('look.box.helpers'), sign);
  item.addEventListener('click', () => { close(); button.click(); });
  return item;
}

// The box: everything that is in it keeps its place and its width, whatever happens.
function furnishBox({ later, make, named, word, add, move, set, listen }, own) {
  const composer = doc.querySelector('.chat-pane .composer'), box = composer.querySelector('.composer-box'), input = $('promptInput'), send = $('sendBtn'), buttons = box.querySelector('.composer-actions');
  /* above it: what the page has to say about this thread, one below the other; the place for one line is always there */
  const above = add(make('div', 'look-above'), composer, box), said = node => node.nodeType === 1 && node !== above && node !== box && node.id !== 'dropHint' && (node.compareDocumentPosition(box) & 4);
  for (const node of [...composer.children]) if (said(node)) move(node, above);
  const late = new MutationObserver(() => { for (const node of [...composer.children]) if (said(node)) above.append(node); });   // written by somebody while this look is on
  late.observe(composer, { childList: true });
  later(() => { late.disconnect(); for (const node of [...above.children]) box.before(node); });
  /* in it */
  const plus = own($('composerMoreBtn')); later(() => applyTranslations(plus)); move(plus, box, input); set(plus, 'data-i18n-attr', named('look.box.add'));
  const stop = own(word('talkStopBtn', 'look.box.stop', 'look-stop')), square = icon('stop', 14); stop.replaceChildren(make('span', '', { 'data-i18n': 'look.box.stop' })); stop.removeAttribute('data-i18n'); if (square) stop.prepend(square);
  stop.hidden = true; add(stop, buttons, buttons.querySelector('.composer-voice') || send);
  /* below it */
  const below = add(make('div', 'look-say'), composer, box.nextSibling);
  const left = own(make('button', 'look-word look-room', { type: 'button', id: 'lookRoomBtn', 'data-i18n-attr': 'title:ctx.plain.hint', hidden: '' })); let byHand = false; listen(left, 'click', () => { byHand = true; $('contextMeter').click(); });
  const chips = move($('threadChips'), below), memories = move($('threadMemoryChip'), below), book = icon('book', 14); if (memories && book) add(book, memories, memories.firstChild); move($('agentTeamBtn'), below); move($('contextMeter'), below); below.append(left); set($('contextMeter'), 'tabindex', '-1'); set($('contextMeter'), 'aria-hidden', 'true');
  const seat = first => { const [one, two] = [first, first === 'model' ? 'permission' : 'model'].map(kind => chips.querySelector(`[data-chip="${kind}"]`)?.parentNode); if (one && two && one.nextSibling !== two) chips.insertBefore(one, two); };   // the model is spoken of first here
  later(() => seat('permission'));
  listen($('contextMeter'), 'focus', () => { (byHand && !left.hidden ? left : below.querySelector('[data-chip="model"]'))?.focus(); byHand = false; });   // its window is opened from here or from the menu of the model; when it shuts, the keyboard is there again
  // Cards and menus open upwards from here: how high they may be depends on how many lines the folders take (--look-folders). Said where they are, and to the list in a value
  // that only it reads (--look-rail-clear is not inherited): said to the whole talk and the whole list, both were styled anew each time the line came and went.
  const folders = $('secondFolderLine'), high = measures(later, ['--look-folders'], [composer]), clear = measures(later, ['--look-rail-clear'], [doc.querySelector('.look-rail')]);
  const lines = folders && globalThis.ResizeObserver ? new ResizeObserver(() => { const wide = (folders.offsetHeight && folders.offsetHeight + 8) + 'px'; high('--look-folders', wide); clear('--look-rail-clear', wide); }) : null;
  lines?.observe(folders); later(() => lines?.disconnect());
  // A new task names its folder above, where it is chosen (look-fresh.js); here it would stand a second time.
  const talkBox = $('messages'), namedAbove = () => folders.classList.toggle('is-above', [...talkBox.children].some(node => node.classList.contains('look-fresh') && node.querySelector('.look-fresh-folder')));
  if (talkBox && folders) { const pages = new MutationObserver(namedAbove); pages.observe(talkBox, { childList: true }); namedAbove(); later(() => { pages.disconnect(); folders.classList.remove('is-above'); }); }
  const says = input.getAttribute('data-i18n-attr');
  later(() => { input.setAttribute('data-i18n-attr', says); applyTranslations(input); });
  let begun = false, running = false, order = () => {}, room = () => null;
  listen(doc, 'ruyi:asks', () => words());
  listen(doc, 'ruyi:work-box', () => words());
  const drawer = globalThis.matchMedia?.(SIDE_DRAWER);
  if (drawer) listen(drawer,'change',() => words());
  listen(stop, 'click', () => { input.focus({ preventScroll: true }); order(); });
  const words = () => {
    const work = doc.querySelector('.app-shell.tools-open .look-book.has-works')?.dataset.workBox;
    const key = `placeholder:${questions.box() || (running ? 'look.box.midway' : work || (begun ? 'look.box.more' : 'chat.placeholder'))}`;
    if (input.getAttribute('data-i18n-attr') !== key) { input.setAttribute('data-i18n-attr', key); }
    const text = t(key.slice(12)); if (input.placeholder !== text) input.placeholder = text;
  };
  const folder = new MutationObserver(() => paint(acts?.state.currentSession)); folder.observe($('workspacePicker'), { childList: true, characterData: true, subtree: true }); folder.observe($('contextMeterText'), { childList: true, characterData: true, subtree: true }); later(() => folder.disconnect());
  // The steward's button to send wears the same sign (his box is drawn by js/steward-composer.js, after this).
  const dress = () => { const his = doc.querySelector('.steward-send'), was = his?.querySelector('svg'); if (!was || his.dataset.sign) return; const sign = icon('arrowUp', 16); his.dataset.sign = 'up'; was.replaceWith(sign); later(() => { delete his.dataset.sign; sign.replaceWith(was); }); };
  function paint(talk) {
    dress(); begun = Boolean(talk?.messages?.length); words(); seat('model');
    const used = talk ? room() : null;
    const work = $('secondFolderLine')?.querySelector('.current');
    if (work) work.disabled = running;
    left.hidden = used === null; const rest = used === null ? '' : t('look.room.left', { pct: Math.max(0, 100 - used) }); if (left.textContent !== rest) left.textContent = rest;
    left.classList.toggle('is-low', used !== null && used >= 80);
  }
  return { paint, knows(how) { if (how) room = how; }, run(on, end) {
    order = end;
    if (running !== on) {
      running = on; stop.hidden = !on;
      for (const aside of chips.querySelectorAll('[data-kind="model"] [data-scope]')) {
        aside.textContent = t(`look.${aside.dataset.scope}.${on ? 'scopeNext' : 'scope'}`);
      }
    }
    const mode = $('steerDeliveryMode'); if (mode && mode.parentNode !== below) { move(mode, below); listen(mode, 'change', () => { mode.title = mode.selectedOptions[0].textContent; }); later(() => mode.removeAttribute('title')); }
    if (mode) mode.title = mode.selectedOptions[0].textContent;   // in a narrow window only its first word is in sight
    paint(acts?.state.currentSession); return true;
  } };
}

function stewardName(moves) {
  const { later, make, add, move, listen } = moves;
  const narrow = globalThis.matchMedia?.('(max-width: 760px)');
  const header = $('stewardHeader'), anchor = add(make('div', 'look-steward-name'), header, header.firstChild);
  const name = make('button', 'look-name', { type: 'button', 'aria-expanded': 'false', 'aria-haspopup': 'dialog', 'aria-controls': 'lookStewardMenu' }, make('strong', '', { 'data-i18n': 'shell.lens.steward' }));
  const down = icon('caret', 14); if (down) name.append(down);
  const menu = make('div', 'look-menu', { id: 'lookStewardMenu', role: 'dialog', hidden: '', 'data-i18n-attr': 'aria-label:shell.lens.steward' });
  anchor.append(name, menu);
  for (const node of [header.querySelector('.steward-header-text'), $('stewardSpent'), $('stewardDecisionsBtn'), $('stewardNewConversation'), $('stewardOldTalks'), $('stewardUpNext')]) move(node, menu);
  furnishStewardPages(moves, menu);
  const kept = [...menu.children];
  listen(name, 'click', () => popover(name, () => menu.append(...kept), { layer: { mount: anchor, node: menu },
    onOpen: () => { name.setAttribute('aria-expanded', 'true'); $('stewardDecisionsBtn').focus(); }, onClose: () => name.setAttribute('aria-expanded', 'false') }));
  listen(menu, 'click', event => { if (event.target.closest('button')) closePopover(); }, true);
  const place = () => { if (!menu.hidden) closePopover(); if (narrow?.matches) $('railOpenBtn').before(anchor); else header.prepend(anchor); };
  if (narrow) listen(narrow, 'change', () => {
    place();
    const box = $('stewardComposerInput');
    if ([t('look.return.box'), t('look.return.boxShort')].includes(box.placeholder)) box.placeholder = t('stewardShell.compose.placeholder');
  });
  later(() => { if (!menu.hidden) closePopover(); });
  place(); applyTranslations(anchor);
}

export function furnishTalk(moves) {
  const { later, make, word, add, move, set, listen } = moves, shell = doc.querySelector('.app-shell'), frame = $('appFrame'), pane = $('toolPane'), head = $('threadHead'), title = $('sessionTitle');
  if (!shell || !pane || !head || !title) return;
  const translated = [], own = node => { translated.push(node); return node; };
  stewardName(moves);

  /* the name, and its menu */
  const name = own(add(make('button', 'look-name', { type: 'button', id: 'threadNameBtn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-controls': 'threadMenu' }), head.querySelector('.topbar-title'), head.querySelector('.th-crumb')));
  move(title, name);
  const down = icon('caret', 14); if (down) name.append(down);
  /* beside it: what the thread is at, for how long; in which folder, on which branch */
  const stands = own(add(make('div', 'look-here'), head.querySelector('.th-row-main'), head.querySelector('.topbar-title').nextSibling));
  const at = make('span', 'look-state'), home = make('button', 'look-word look-fact', { type: 'button', id: 'lookFolderBtn' }, make('span', '')), tree = make('span', 'look-fact', { id: 'lookBranch', hidden: '' }, make('span', ''));
  for (const [node, sign] of [[home, 'folder'], [tree, 'branch']]) { const glyph = icon(sign, 14); if (glyph) node.prepend(glyph); }
  stands.append(at, home, tree);
  listen(home, 'click', () => { if (acts && id()) acts.api('/api/open-path', { method: 'POST', body: JSON.stringify({ target: 'workspace', sessionId: id() }) }).catch(acts.sorry); });
  let phase = '', branchOf = '', clock = null;
  later(() => clearInterval(clock));
  function facts() {
    const talk = session(); stands.hidden = !talk; if (!talk) return;
    const { mark, word } = rowWord(row || {}, phase, false), going = ['run', 'wait', 'queue'].includes(mark), last = mark === 'done' ? [...(talk.messages || [])].reverse().find(one => one?.role === 'assistant') : null;
    const took = last?.spent?.durationMs ?? last?.usage?.durationMs, time = going ? sinceOf(row?.since, t) : took >= 0 ? spanOf(took, t) : '';
    const says = [word && t(word), time].filter(Boolean).join(word === ROW_WORDS.done ? ' · ' : ' '); if (at.textContent !== says) at.textContent = says; if (at.dataset.mark !== mark) at.dataset.mark = mark;
    const place = $('workspacePicker'), name = place.querySelector('.wp-name').textContent; if (home.lastChild.textContent !== name) home.lastChild.textContent = name; home.title = t('look.thread.openFolder') + ' · ' + place.title;
    clearInterval(clock); if (going) { clock = setInterval(facts, 30000); clock?.unref?.(); }
    // The branch is read again when another thread, another folder or a new round stands here, and when a round has ended: git may have been used in it.
    const now = [id(), place.title, talk.turnSeq, going].join('\n'); if (branchOf === now || !acts) return;
    branchOf = now; const asked = id();
    Promise.resolve(acts.api('/api/session/branch?sessionId=' + encodeURIComponent(asked))).then(got => got?.branch || '', () => '').then(branch => { if (asked !== id()) return; tree.hidden = !branch; tree.lastChild.textContent = branch; tree.title = branch && t('look.thread.branch', { name: branch }); });
  }
  const wrap = head.querySelector('.th-row-main'), menu = own(add(make('div', 'look-menu', { id: 'threadMenu', role: 'menu', 'data-i18n-attr': 'aria-label:' + 'look.thread.menu' }), wrap)); menu.hidden = true;
  let row = null, known = null;
  const session = () => acts?.state.currentSession || null, id = () => String(session()?.id || '');
  const item = (key, run, what) => { const button = make('button', 'look-item', { type: 'button', role: 'menuitem', 'data-act': what }, make('span', '', { 'data-i18n': key })); button.addEventListener('click', () => { closePopover(); if (acts && id()) run(button); }); return button; };
  const line = () => make('hr', '');
  const full = make('p', 'look-full'), pin = item('look.thread.pin', () => acts.patch(id(), { pinned: !session().pinned }).catch(acts.sorry), 'pin');
  const folder = item('look.thread.openFolder', () => acts.api('/api/open-path', { method: 'POST', body: JSON.stringify({ target: 'workspace', sessionId: id() }) }).catch(acts.sorry), 'folder'), where = make('span', 'look-aside'); folder.append(where);
  const another = item('look.thread.another', () => begin(String(row?.missionId || '')), 'another');
  const remove = item('look.thread.remove', () => { if (globalThis.confirm(t('session.delete.ask', { title: title.textContent.trim() || t('session.untitled') }))) acts.remove(id()); }, 'remove'); remove.classList.add('is-lost');
  menu.append(full, item('look.thread.rename', () => acts.rename(name, session()), 'rename'), pin);
  move($('threadStewardBand'), menu);
  const watch = $('threadStewardWatch'), watched = own(watch.nextElementSibling); later(() => applyTranslations(watched)); set(watch, 'role', 'menuitemcheckbox'); set(watched, 'data-i18n', 'look.thread.watch');
  menu.append(item('stewardShell.chat.openInWorkbench', () => doc.querySelector('#lensSeg [data-lens="classic"]').click(), 'workbench'), line(),
    another, folder, item('look.thread.changeFolder', () => $('workspacePicker').onclick(name), 'changeFolder'), item('navigation.crew', () => $('mainViewTabCanvas').click(), 'crew'), item('look.side.process', () => toggle('process'), 'process'), line(),
    item('look.thread.save', () => acts.save('md'), 'save'), remove);
  const kept = [...menu.childNodes];
  // Is all of the name there above? Asked only for the open menu that says it again: asking makes the browser lay out the page, and this was asked three times for every thread that is opened.
  const fits = () => { full.hidden = title.scrollWidth <= title.clientWidth && title.textContent.length <= 14; };
  listen(name, 'click', () => {
    if (!menu.hidden) { closePopover(); return; }
    paint(row); fits();
    popover(name, () => { menu.append(...kept); return null; }, { layer: { mount: wrap, node: menu },
      onOpen: () => { name.setAttribute('aria-expanded', 'true'); menu.querySelector('[data-act="rename"]').focus(); }, onClose: () => name.setAttribute('aria-expanded', 'false') });
  });
  listen(menu, 'keydown', event => {
    const all = [...menu.querySelectorAll('button, input')].filter(node => node.getClientRects().length), at = all.indexOf(doc.activeElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key];
    if (next === undefined || !all.length) return;
    event.preventDefault(); all[(next + all.length) % all.length].focus();
  });
  listen(menu, 'click', event => { if (event.target.closest('.th-back-steward')) closePopover(); });
  later(() => { if (!menu.hidden) closePopover(); menu.replaceChildren(...kept); });   // closing gives the keyboard back; the pieces that were moved into the menu are in it again

  /* 过程 and 成果: they stand where the right side begins, open or shut */
  const process = word('lookProcessBtn', 'look.side.process', 'look-word look-side'), result = make('button', 'look-word look-side', { type: 'button', id: 'lookResultBtn' }), shut = word('lookShutBtn', 'look.side.shut');
  const sides = own(add(make('div', 'look-sides', { id: 'lookSides' }, process, result, shut), shell, pane)), tabs = pane.querySelector('.tool-tabs');
  for (const node of [process, result]) node.setAttribute('aria-controls', 'toolPane');
  const narrow = globalThis.matchMedia?.(SIDE_DRAWER);
  const open = () => shell.classList.contains('tools-open') || !sideLiesOver() && !shell.classList.contains('tools-collapsed');
  const page = () => tabs.querySelector('button.active')?.dataset.tab || '', half = () => (RESULTS.includes(page()) ? 'result' : 'process');
  const side = furnishSide(moves, { pane, session, open, half, acts: () => acts, paint: () => paintSides() });
  const progress = furnishProgress(moves, { at, stands, overview: pane.querySelector('.look-overview'), name, acts: () => acts });
  // One moment later: in a narrow window the top line comes back into sight only when the marks of page-marks.js are set, and what is hidden takes no keyboard.
  const close = () => { $('closeToolPaneBtn').click(); queueMicrotask(() => side.returnFocus()); };
  const toggle = which => {
    if (open() && half() === which) { close(); return; }
    side.show(which, which === 'process' && !process.getClientRects().length ? name : undefined);
    if (!open()) $('toggleToolsBtn').click();
    (which === 'result' ? result : process).focus({ preventScroll: true });
  };
  listen(process, 'click', () => toggle('process')); listen(result, 'click', () => toggle('result')); listen(shut, 'click', () => { if (open()) close(); else $('stewardSideToggleBtn').click(); });   // beside the steward the same word then shuts the thread itself
  // Measured, for the name and the top line of a narrow window have to end before them, in every language.
  const measured = measures(later, ['--look-sides', '--look-stop'], [doc.querySelector('.topbar.thread-head'), doc.querySelector('.app-topbar')]);
  const sizes = globalThis.ResizeObserver ? new ResizeObserver(() => { paintSides(); measure(); }) : null;
  let wasOpen = false;
  const paintSides = () => {
    const on = open(), now = half(); shut.hidden = !on && !threadBeside(); sides.classList.toggle('is-open', on);
    if (shell.dataset.half !== now) shell.dataset.half = now;
    process.setAttribute('aria-expanded', String(on && now === 'process')); result.setAttribute('aria-expanded', String(on && now === 'result'));
    const n = side.paint(on, now), says = n ? t('look.side.results', { n }) : t('look.side.result');
    if (result.textContent !== says) result.textContent = says;
    if (!sizes || wasOpen && !on) measure(); wasOpen = on;
  };
  // How much of the line they take. Asked when one of the words has another size and not each time something is painted: in the middle of a change of threads it lays out the whole new thread once more.
  const measure = () => {
    const end = shut.hidden ? result : shut, wide = `${end.offsetLeft + end.offsetWidth}px`; if (!open()) measured('--look-sides', wide);
    const stop = doc.querySelector('.app-topbar #railStopAllBtn'); if (stop) measured('--look-stop', `${stop.offsetWidth}px`);
  };
  const look = new MutationObserver(paintSides); look.observe(shell, { attributes: true, attributeFilter: ['class'] }); look.observe(tabs, { attributes: true, attributeFilter: ['class'], subtree: true });
  for (const node of [process, result, shut, doc.querySelector('#railStopAllBtn')]) if (node) sizes?.observe(node, { box: 'border-box' });
  later(() => { look.disconnect(); sizes?.disconnect(); delete shell.dataset.half; });
  const settle = () => { if (!sideLiesOver()) shell.classList.remove('tools-open'); paintSides(); };
  if (narrow) listen(narrow, 'change', settle);
  later(onSight(() => { if (!sideLiesOver() && shell.classList.contains('tools-open')) shell.classList.remove('tools-collapsed'); settle(); }));   // open beside the steward: open in the workbench as well

  function paint(now = null) {
    row = now || (row && String(row.sessionId || '') === id() ? row : null);
    const talk = session(), words = title.textContent;
    name.disabled = !talk; if (full.textContent !== words) full.textContent = words; if (!menu.hidden) fits();
    const says = t(talk?.pinned ? 'look.thread.unpin' : 'look.thread.pin'); if (pin.firstChild.textContent !== says) { pin.firstChild.dataset.i18n = talk?.pinned ? 'look.thread.unpin' : 'look.thread.pin'; pin.firstChild.textContent = says; }
    another.hidden = !row?.missionId; where.textContent = $('workspacePicker').querySelector('.wp-name').textContent; folder.title = $('workspacePicker').title;
    if (known !== id()) { known = id(); tree.hidden = true; if (!menu.hidden) closePopover(); }
    facts(); progress.paint(); paintSides();
  }
  const box = furnishBox(moves, own);
  live = { paint: (now, state, room) => { if (state !== undefined) phase = state; box.knows(room); paint(now); box.paint(session()); }, run: (on, stop) => { side.running(on); progress.runs(); return box.run(on, stop); } };
  later(() => { live = null; });
  for (const node of translated) if (node !== name) applyTranslations(node);
  if (acts) paint();
}
