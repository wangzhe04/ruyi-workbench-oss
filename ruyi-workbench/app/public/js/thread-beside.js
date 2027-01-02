'use strict';

import { BESIDE_MARK, chosenSoFar, onSight, personChose, threadBeside, tight } from './beside.js';
import { isNextLook, LOOK_EVENT } from './look.js';
import { stayRule, STEWARD_NEW_THREAD_EVENT } from './steward-drawer.js';
import { talkOnScreen } from './thread-opening.js';
import { captureScrollAnchor, restoreScrollAnchor } from './turn-narrative.js';
import { apiErrText } from './net.js';
import { t } from './i18n.js';
import { el, toast } from './util.js';

// A thread beside the steward in the new look (4.0). It is not a second page of the thread: the workbench itself stands in the column on the right (css/looks/next.css), so the line above
// the talk, the answers, the questions, the box and every word are the same in both views, and what stands there is what the workbench has open. Nothing is moved and nothing is drawn twice.
// This is the drawer (js/steward-drawer.js) to everybody who asks for it: the list, his talk and his cards call the same names in both looks. In the look of today the drawer answers.
//   held      the thread that the board wants to have there (js/steward-board.js pinnedId). A page of his own (js/look-steward.js) stands in its place for a while
//   the keys  Escape shuts what lies on top: a menu, the right side of the thread, then the thread. It gives the keyboard back to where the thread was opened from
const doc = globalThis.document, $ = id => doc.getElementById(id);
const OVER = '.modal-backdrop:not(.hidden), .popover, .look-menu:not([hidden]), .look-queue:not([hidden]), .steward-chip-menu:not([hidden]), .steward-shield-menu:not([hidden]), .steward-target-picker:not([hidden]), #appGearMenu:not([hidden]), .app-frame.rail-open, .app-shell.tools-open, .is-actions-open';
const seen = node => Boolean(node?.isConnected && node.checkVisibility?.({ visibilityProperty: true }));

// The talk is narrower beside him than in the workbench. Who reads in the middle of it stays at the same words; at the end keepEndInView (js/util.js) does it.
// What comes back holds where the person was last, in which thread.
function keepPlace(talk, current) {
  const last = { place: null }; if (!talk || typeof ResizeObserver !== 'function') return last;
  let wide = 0, resting = 0;
  talk.addEventListener('scroll', () => { clearTimeout(resting); resting = setTimeout(() => { if (talk.clientWidth) last.place = { id: current(), anchor: captureScrollAnchor(talk) }; }, 120); }, { passive: true });
  new ResizeObserver(() => {
    const now = talk.clientWidth, was = wide;
    if (!now || now === was) return;   // 0: out of sight
    wide = now;
    const { place } = last; if (was && isNextLook() && place?.id === current() && place.anchor && !place.anchor.atBottom) restoreScrollAnchor(talk, place.anchor);
  }).observe(talk);
  return last;
}

// attach: files for the message of a thread (app.js uploadFiles through the tray of the drawer). openSession: the workbench shows a thread.
export function createThreadBeside({ drawer, state, isStewardMode, openSession }) {
  const shell = doc?.querySelector('.app-shell'), ask = () => doc.querySelector('#messages > .look-asking .look-asked'), box = () => $('promptInput');
  // wanted: asked for here and not read yet. stood: the thread that stood there before it, '' when there was none. person: it stands there because somebody asked for it.
  // under: such a thread, while a page of his has taken its place.
  // late: one that took too long and was given up may still come.
  let opener = null, wanted = '', stood = '', under = '', turn = 0, person = false, late = false, drafts = null, closed = () => {}, moved = () => {};
  const open = () => String(state.currentSession?.id || ''), current = () => String(wanted || state.openingThread?.id || open());
  // The thread that the workbench had before was not in sight: it does not flash up, and its rows are not laid out for the narrow column only to be thrown away.
  // When it has to stay after all (the other one cannot be read) the person finds it where he left it.
  const last = keepPlace(doc && $('messages'), current); let veiled = null;
  const veil = on => {
    const talk = $('messages'); if (!on) doc.querySelector('.look-coming')?.remove();
    if (!talk || on === Boolean(veiled)) return;
    talk.style.opacity = on ? '0' : '';
    if (on) veiled = { place: last.place, rows: [...talk.children] };
    const { place, rows } = veiled; for (const row of rows) row.style.contentVisibility = on ? 'hidden' : '';
    if (on) return;
    veiled = null; if (!rows.some(row => row.parentNode === talk) || place?.id !== open()) return;
    last.place = place; restoreScrollAnchor(talk, place.anchor); talk.dispatchEvent(new Event('scroll'));   // whoever keeps the end in view has taken the folded rows for the end, and the column may be gone before the browser says that it moved
  };
  const mark = on => {
    if (!on) { wanted = ''; veil(false); }   // as long as it is in sight: what is out of sight cannot be scrolled
    if (doc.documentElement.hasAttribute(BESIDE_MARK) !== on) doc.documentElement.toggleAttribute(BESIDE_MARK, on);
    if (!on) { if (isStewardMode()) shell?.classList.remove('tools-open'); }
  };

  // Somebody is at the thread: words typed since it came here, a file on its way, or the cursor in a field where something stands or was pressed a moment ago. Neither an old draft nor the
  // cursor that is left in an empty box holds the place for ever.
  let pressed = 0, typed = '', picking = '';   // the thread for which words were typed here, or for which a file is being chosen
  const field = node => /^(INPUT|TEXTAREA)$/.test(node?.tagName || '') && !/^(file|checkbox|radio|range|button)$/.test(node.type);
  const writes = () => { const at = doc.activeElement, id = current(); if (!box()?.value) typed = '';
    return Boolean(id && (picking === id || typed === id) || state.uploading || shell?.contains(at) && field(at) && (at.value || Date.now() - pressed < 60000)); };
  for (const name of ['input', 'pointerdown', 'keyup', 'click', 'change', 'cancel']) shell?.addEventListener(name, ({ target, placed }) => {
    if (placed) return;   // composer-drafts.js has put a draft back: nobody is writing
    if (target?.type === 'file') picking = name === 'click' ? current() : '';
    else if (field(target) && !['click', 'change'].includes(name)) { pressed = Date.now(); if (name === 'input' && target === box() && threadBeside()) typed = current(); }
  }, true);
  const { staysPut, yields: busy } = stayRule(threadBeside, () => (ask() ? 'question' : ''), writes);
  // since: the number that what comes now left with. The person has chosen another thread in the meantime: that one stays, also when nobody writes in it, when a page of his stands in its
  // place for a while, and when the person has gone over to the workbench with it.
  const yields = detail => busy(detail) || Boolean(detail?.auto && (under || doc.documentElement.hasAttribute(BESIDE_MARK)) && detail.since !== undefined && detail.since !== chosenSoFar());

  // The keyboard goes to the name of the thread when it has nowhere to be: the button that opened it is gone, or lies under the thread. In the list it stays on its line, and whoever has
  // gone on to another place or writes somewhere meanwhile stays there. from: where it was when the thread was asked for.
  const land = from => { const at = doc.activeElement; if (!seen(at) || at === doc.body || at === from && !field(at) && $('stewardShell').contains(at)) $('threadNameBtn')?.focus({ preventScroll: true }); };
  // focus: somebody asked for it. Without it the steward puts it there or the window has room again: then it never comes to lie over his talk. It does come back after a page of his that took its place.
  function openThread(sessionId, { focus = true } = {}) {
    const id = String(sessionId || ''), came = !threadBeside(), at = doc.activeElement;
    if (!id || !isStewardMode() || came && !focus && tight?.matches && under !== id) return Promise.resolve(false);
    const back = came && under === id; under = '';
    if (focus) { person = true; personChose(); if (!shell.contains(at)) opener = at?.tabIndex >= 0 ? [at, at.closest('#railList li[data-session-id]')?.dataset.sessionId] : null; }
    else if (came ? !back : current() !== id) person = false;
    if (came) stood = ''; else if (!wanted) stood = open();
    // It may be on its way already: pressed, sent away and pressed again, or opened in the workbench a moment ago. Then that one is waited for.
    const opening = state.openingThread, coming = !wanted && opening?.id === id ? opening.done : null, there = wanted ? wanted === id : !opening && open() === id;
    const mine = there ? turn : ++turn;   // b, c, b: what comes back for the first b says nothing about the last one
    if (!there) { wanted = id; typed = ''; late = false; if (!stood) veil(true); }
    mark(true);
    if (there) {
      if (late && focus && !wanted) void Promise.resolve().then(() => openSession(id)).catch(() => {});   // somebody wants this one: the late one does not take its place any more
      if (came && focus) land(at); return Promise.resolve(true);
    }
    return Promise.resolve().then(() => coming || openSession(id)).then(() => open() === id, error => { toast(apiErrText(error), 'err'); return false; }).then(ok => {
      if (mine !== turn || wanted !== id) return false;   // another one was asked for meanwhile
      wanted = ''; veil(false);
      if (!ok) moved(stood && stood === open() ? stood : ''); else if (focus && threadBeside()) land(at);
      return ok;
    });
  }
  function closeDrawer({ focusComposer = false } = {}) {
    if (!threadBeside()) return false;
    const at = doc.activeElement, inside = !at || at === doc.body || shell.contains(at), [was, line] = opener || []; opener = null;
    mark(false); under = ''; closed('docked');
    const back = seen(was) || !line ? was : doc.querySelector(`#railList li[data-session-id="${CSS.escape(line)}"] .steward-board-thread-title`);   // the list has drawn its line again meanwhile
    if (inside || focusComposer && !seen(at)) (seen(back) ? back : seen($('railOpenBtn')) ? $('railOpenBtn') : $('stewardComposerInput'))?.focus({ preventScroll: true });
    return true;
  }
  const focusOn = node => { node?.focus({ preventScroll: true }); return Boolean(node) && doc.activeElement === node; };
  const next = {
    openThread, closeDrawer, staysPut, yields, isOpen: threadBeside,
    // For a page of his: the thread comes back afterwards, as it was. held: the page was opened from the workbench and is there before the thread could come to stand beside him.
    away: held => { if (threadBeside()) under = person ? current() : ''; else if (held && person && !tight?.matches) under = String(held); mark(false); },
    currentSessionId: () => (threadBeside() ? current() : ''), drawnTalk() { const talk = threadBeside() ? talkOnScreen(state) : null; return talk?.id === current() ? talk : null; },
    node: () => shell, mountMode: () => 'docked', setMount: () => {}, holdsWords: () => false, refreshOnce: async () => false, columnShown: () => {},   // the workbench reads what has changed by itself
    focusComposer: () => focusOn(box()),
    focusAsk() { const piece = wanted || state.openingThread ? null : ask(); piece?.scrollIntoView({ block: 'nearest' }); return focusOn(piece); },
    // What a result or a page of his talk has to say to a thread: into the draft of that thread, and the thread beside him.
    worksThread: id => ({ id, cwd: state.currentSession?.id === id ? String(state.currentSession.cwd || '') : '', attach: drawer.worksThread(id).attach,
      draft(text) { const had = drafts?.draftOf(id) || ''; drafts?.write(id, had + (had ? '\n' : '') + text); doc.dispatchEvent(new CustomEvent('steward:open-thread', { detail: { sessionId: id } })); return box(); } }),
  };
  if (!doc || !shell) return drawer;

  const follow = () => { if (!wanted && !state.openingThread) moved(current()); };   // the workbench has gone over to another thread, or has none any more
  for (const name of ['ruyi:thread-shown', 'ruyi:thread-not-created']) doc.addEventListener(name, follow);
  doc.addEventListener('ruyi:thread-gone', () => { const was = isNextLook() && threadBeside(); follow(); if (was && !threadBeside() && (doc.activeElement === doc.body || !seen(doc.activeElement))) $('stewardComposerInput')?.focus({ preventScroll: true }); });
  // js/thread-opening.js. Another thread is opened from elsewhere, or one has taken too long and the workbench goes back to the one before: the one asked for here is not waited for any more.
  // Where none stood before there is nothing to go back to: its name stays, and it is waited for.
  const letGo = () => { typed = ''; if (wanted) { wanted = ''; veil(false); } };
  doc.addEventListener('ruyi:thread-creating', () => { const was = wanted; personChose(); letGo(); if (was) moved(open()); });   // the board does not hold it any more, either
  doc.addEventListener('ruyi:thread-shown', () => { late = false; });
  doc.addEventListener('ruyi:thread-opening', ({ detail }) => { const id = String(detail?.id || ''); if (!isNextLook() || id === wanted) return; personChose(); letGo(); if (id && state.openingThread?.id === id) moved(id); });
  doc.addEventListener('ruyi:thread-slow', event => {
    if (!wanted || stood || !threadBeside()) { late = true; return; }
    event.preventDefault(); if (doc.querySelector('.look-coming')) return;
    const line = el('p', 'look-coming'); line.textContent = t('hl.file.loading'); line.setAttribute('role', 'status'); $('messages').before(line);
  });
  // Without room for both it lies over his talk. Who goes over to him, or begins something new with him, wants him; and in a window that gets narrower it goes unless the person is at it.
  let his = isStewardMode(); const away = () => { if (tight?.matches && isNextLook() && threadBeside()) mark(false); };
  // js/shell-mode.js has put the keyboard on his page while the thread still lay over it, where nothing takes it: once more.
  const regain = () => { const over = tight?.matches && isNextLook() && threadBeside(); away(); const at = doc.activeElement; if (over && (!at || at === doc.body || !seen(at))) $('stewardShell')?.focus(); };
  onSight(() => { const now = isStewardMode(); if (now && !his) regain(); if (now !== his) under = typed = picking = ''; his = now; if (!threadBeside()) veil(false); else if (wanted && !stood) veil(true); });
  doc.addEventListener(STEWARD_NEW_THREAD_EVENT, away, true);
  doc.addEventListener('click', ({ target }) => { if (isStewardMode() && target?.closest?.('#lensSeg [data-lens="steward"]')) { away(); under = ''; } }, true);   // his word is pressed while a thread lies over his talk
  tight?.addEventListener?.('change', () => { const at = doc.activeElement; if (!shell.contains(at) && (!person || $('stewardShell').contains(at))) away(); });
  doc.addEventListener(LOOK_EVENT, () => { wanted = ''; veil(false); if (isNextLook()) { if (drawer.isOpen()) drawer.closeDrawer(); } else mark(false); });
  doc.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 || !isNextLook() || !threadBeside() || doc.querySelector(OVER)) return;
    if (event.target?.tagName === 'INPUT' && !shell.contains(event.target)) return;   // the search of the list has an Escape of its own
    event.preventDefault(); event.stopPropagation(); closeDrawer({ focusComposer: true });
  });
  const both = Object.fromEntries(Object.keys(next).map(name => [name, (...given) => (isNextLook() ? next : drawer)[name]?.(...given)]));
  return Object.freeze({ ...drawer, ...both, node: () => (isNextLook() ? shell : null),
    connectThread: parts => { drafts = parts.drafts || drafts; return drawer.connectThread(parts); },
    setOpenGate: open => drawer.setOpenGate(() => !isNextLook() && open()),   // the drawer hears the same two events: in this look it stays shut
    setOnClosed: told => { closed = told; drawer.setOnClosed(mount => { if (!isNextLook()) told(mount); }); },
    setMoved: told => { moved = told; },   // the workbench shows another thread, or none any more
  });
}
