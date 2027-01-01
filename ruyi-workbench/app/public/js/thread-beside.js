'use strict';

import { BESIDE_MARK, threadBeside } from './beside.js';
import { isNextLook, LOOK_EVENT } from './look.js';
import { stayRule } from './steward-drawer.js';
import { talkOnScreen } from './thread-opening.js';
import { captureScrollAnchor, restoreScrollAnchor } from './turn-narrative.js';
import { apiErrText } from './net.js';
import { toast } from './util.js';

// A thread beside the steward in the new look (4.0). It is not a second page of the thread: the workbench itself stands in the column on the right (css/looks/next.css), so the line above
// the talk, the answers, the questions, the box and every word are the same in both views, and what stands there is what the workbench has open. Nothing is moved and nothing is drawn twice.
// This is the drawer (js/steward-drawer.js) to everybody who asks for it: the list, his talk and his cards call the same names in both looks. In the look of today the drawer answers.
//   held      the thread that the board wants to have there (js/steward-board.js pinnedId). A page of his own (js/look-steward.js) stands in its place for a while
//   the keys  Escape shuts what lies on top: a menu, the right side of the thread, then the thread. It gives the keyboard back to where the thread was opened from
const doc = globalThis.document, $ = id => doc.getElementById(id);
const OVER = '.modal-backdrop:not(.hidden), .popover, .look-menu:not([hidden]), .look-queue:not([hidden]), .steward-chip-menu:not([hidden]), .steward-shield-menu:not([hidden]), .steward-target-picker:not([hidden]), #appGearMenu:not([hidden]), .app-frame.rail-open, .app-shell.tools-open, .is-actions-open';
const seen = node => Boolean(node?.isConnected && node.checkVisibility?.({ visibilityProperty: true }));

// The talk is narrower beside him than in the workbench. Who reads in the middle of it stays at the same words; at the end keepEndInView (js/util.js) does it.
function keepPlace(talk, current) {
  if (!talk || typeof ResizeObserver !== 'function') return;
  let place = null, wide = 0, resting = 0;
  talk.addEventListener('scroll', () => { clearTimeout(resting); resting = setTimeout(() => { place = { id: current(), anchor: captureScrollAnchor(talk) }; }, 120); }, { passive: true });
  new ResizeObserver(() => {
    const now = talk.clientWidth, was = wide;
    if (!now || now === was) return;   // 0: out of sight
    wide = now;
    if (was && isNextLook() && place?.id === current() && place.anchor && !place.anchor.atBottom) restoreScrollAnchor(talk, place.anchor);
  }).observe(talk);
}

// attach: files for the message of a thread (app.js uploadFiles through the tray of the drawer). openSession: the workbench shows a thread.
export function createThreadBeside({ drawer, state, isStewardMode, openSession }) {
  const shell = doc?.querySelector('.app-shell'), ask = () => doc.querySelector('#messages > .look-asking .look-asked'), box = () => $('promptInput');
  let opener = null, wanted = '', drafts = null, closed = () => {}, moved = () => {};
  const current = () => String(wanted || state.openingThread?.id || state.currentSession?.id || '');
  const mark = on => { if (doc.documentElement.hasAttribute(BESIDE_MARK) !== on) doc.documentElement.toggleAttribute(BESIDE_MARK, on); if (!on && isStewardMode()) shell?.classList.remove('tools-open'); };
  const veil = on => { const talk = $('messages'); if (talk) talk.style.opacity = on ? '0' : ''; };   // the thread that the workbench had before was not in sight: it does not flash up
  const writes = () => { const at = doc.activeElement; return Boolean(shell?.contains(at) && /^(INPUT|TEXTAREA)$/.test(at.tagName) && at.value); };
  const { staysPut, yields } = stayRule(threadBeside, () => (ask() ? 'question' : ''), writes);

  // The keyboard goes to the name of the thread when it has nowhere to be: the button that opened it is gone, or lies under the thread. In the list it stays on its line.
  const land = () => { const at = doc.activeElement; if (!seen(at) || at === doc.body || $('stewardShell').contains(at)) $('threadNameBtn')?.focus({ preventScroll: true }); };
  // focus: somebody asked for it. Without it the thread only comes back, after a page of his or from the workbench.
  function openThread(sessionId, { focus = true } = {}) {
    const id = String(sessionId || ''), came = !threadBeside(), at = doc.activeElement;
    if (!id || !isStewardMode()) return Promise.resolve(false);
    if (came && focus && !shell.contains(at)) opener = at?.tabIndex >= 0 ? [at, at.closest('#railList li[data-session-id]')?.dataset.sessionId] : null;
    const there = current() === id;
    if (!there) { wanted = id; if (came) veil(true); }
    mark(true);
    if (there) { if (came && focus) land(); return Promise.resolve(true); }
    return Promise.resolve().then(() => openSession(id)).then(() => true, error => { toast(apiErrText(error), 'err'); return false; }).then(ok => {
      if (wanted !== id) return false;   // another one was asked for meanwhile
      wanted = ''; veil(false);
      if (!ok) moved(came ? '' : current()); else if (focus && threadBeside()) land();
      return ok;
    });
  }
  function closeDrawer({ focusComposer = false } = {}) {
    if (!threadBeside()) return false;
    const at = doc.activeElement, inside = !at || at === doc.body || shell.contains(at), [was, line] = opener || []; opener = null;
    mark(false); closed('docked');
    const back = seen(was) || !line ? was : doc.querySelector(`#railList li[data-session-id="${CSS.escape(line)}"] .steward-board-thread-title`);   // the list has drawn its line again meanwhile
    if (inside || focusComposer && !seen(at)) (seen(back) ? back : seen($('railOpenBtn')) ? $('railOpenBtn') : $('stewardComposerInput'))?.focus({ preventScroll: true });
    return true;
  }
  const focusOn = node => { node?.focus({ preventScroll: true }); return Boolean(node) && doc.activeElement === node; };
  const next = {
    openThread, closeDrawer, staysPut, yields, isOpen: threadBeside,
    away: () => mark(false),   // for a page of his: the thread comes back afterwards, as it was
    currentSessionId: () => (threadBeside() ? current() : ''), drawnTalk: () => (threadBeside() ? talkOnScreen(state) : null),
    node: () => shell, mountMode: () => 'docked', setMount: () => {}, holdsWords: () => false, refreshOnce: async () => false, columnShown: () => {},   // the workbench reads what has changed by itself
    focusComposer: () => focusOn(box()),
    focusAsk() { const piece = state.openingThread ? null : ask(); piece?.scrollIntoView({ block: 'nearest' }); return focusOn(piece); },
    // What a result or a page of his talk has to say to a thread: into the draft of that thread, and the thread beside him.
    worksThread: id => ({ id, cwd: state.currentSession?.id === id ? String(state.currentSession.cwd || '') : '', attach: drawer.worksThread(id).attach,
      draft(text) { const had = drafts?.draftOf(id) || ''; drafts?.write(id, had + (had ? '\n' : '') + text); doc.dispatchEvent(new CustomEvent('steward:open-thread', { detail: { sessionId: id } })); return box(); } }),
  };
  if (!doc || !shell) return drawer;

  keepPlace($('messages'), current);
  const follow = () => { if (!wanted && !state.openingThread) moved(current()); };   // the workbench has gone over to another thread, or has none any more
  doc.addEventListener('ruyi:thread-shown', follow);
  doc.addEventListener('ruyi:thread-gone', () => { const was = isNextLook() && threadBeside(); follow(); if (was && !threadBeside() && (doc.activeElement === doc.body || !seen(doc.activeElement))) $('stewardComposerInput')?.focus({ preventScroll: true }); });
  doc.addEventListener('ruyi:thread-not-created', () => veil(false));   // it takes too long: what the workbench had is there again (js/thread-opening.js)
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
