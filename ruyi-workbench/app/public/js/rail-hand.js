'use strict';
// The person's hand in the list on the left (4.0, the new look): while it is there, nothing moves (rail-list.js draws the lines where they stood and changes
// only what they say), and when it leaves, what has changed meanwhile comes to its place. The keys of the list are here, too.
//   the mouse      as long as it stands in the list
//   the keyboard   as long as the focus is inside, if it came or went on by a key; a press of the mouse gives the focus, too, and that holds nothing
//   the finger     while it touches, and a moment longer
//                  (a touch whose end nobody hears, because the page or another window took it, ends by itself)
const FINGER = 1500, LONGEST = 30000, NOT_A_HAND = ['Control', 'Shift', 'Alt', 'Meta'];
const is = (node, rule) => { try { return node.matches(rule); } catch { return false; } };   // a page of the tests knows no :hover
export const inSight = node => node.checkVisibility?.() !== false;   // not in a part that is shut

export function createHand({ leave = () => {}, now = () => Date.now() } = {}) {
  let host = null, mouse = false, keyed = false, touching = false, finger = 0, drawing = false, timer = null;
  const doc = () => globalThis.document;
  // A list that was closed or covered hears no mouse leaving: then the page says that it does not stand there any more.
  const over = () => mouse && (is(host, ':hover') || !is(host, ':not(:hover)'));
  const on = () => Boolean(host) && !doc()?.hidden && (over() || keyed && host.contains(doc().activeElement) || finger > now());
  const left = (ms = 0) => { clearTimeout(timer); timer = setTimeout(() => { if (!on()) leave(); }, ms); timer?.unref?.(); };
  return {
    on,
    byKey: () => keyed,
    // What the page does to the list while it draws it is not the person's doing.
    draws(run) { drawing = true; try { return run(); } finally { drawing = false; } },
    hear(node) {
      if (host === node || !node?.addEventListener) return;
      const first = !host; host = node;
      const listen = (kind, run) => node.addEventListener(kind, event => { if (!drawing) run(event); }, { passive: true });
      for (const kind of ['pointerenter', 'pointermove']) listen(kind, event => { if (event.pointerType !== 'touch') mouse = true; });
      listen('pointerleave', event => { if (event.pointerType !== 'touch') { mouse = false; left(); } });
      listen('pointerdown', event => { if (event.pointerType === 'touch') { touching = true; finger = now() + LONGEST; left(LONGEST + 20); } else keyed = false; });
      if (first) {
        const ends = () => { if (touching) { touching = false; finger = now() + FINGER; left(FINGER + 20); } };
        for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture', 'visibilitychange']) doc().addEventListener(kind, ends, { passive: true, capture: true });
        globalThis.window?.addEventListener?.('blur', ends);
      }
      listen('keydown', event => { if (!NOT_A_HAND.includes(event.key)) keyed = true; });
      listen('focusin', event => { if (is(event.target, ':focus-visible')) keyed = true; });
      listen('focusout', event => { if (!node.contains(event.relatedTarget)) { keyed = false; left(); } });
    },
  };
}

// The arrows go from item to item of a menu.
export function menuKeys(menu) {
  menu.addEventListener('keydown', event => {
    const all = [...menu.querySelectorAll('button')], n = all.indexOf(event.target), to = { ArrowDown: all[n + 1] || all[0], ArrowUp: all[n - 1] || all.at(-1), Home: all[0], End: all.at(-1) }[event.key];
    if (n >= 0 && to) { event.preventDefault(); to.focus(); }
  });
  return menu;
}

/* ═════ the keys ═════ */
// One line of the list has the Tab key; the arrows go from line to line. Right opens a task, Left folds it (from one of its threads: goes to the task).
// Shift with an arrow and Ctrl with the space bar choose, on the small box the space bar alone (rail-pick.js). Enter does what the press does.
const LINE = '.steward-board-thread-title, .rail-job-fold, .rail-older', INSIDE = 'button, .rail-tick';
export function createKeys({ pick = null, works = () => true } = {}) {
  let at = null, host = null;
  const lines = () => [...host.querySelectorAll(LINE)], lineOf = node => node?.closest?.('li.steward-board-thread'), mainOf = node => (is(node, LINE) ? node : lineOf(node)?.querySelector(LINE) || null);
  const idOf = node => lineOf(node)?.dataset.sessionId || '';
  function seat(node) {
    if (node === at || !node) return;
    const set = (main, index) => { for (const one of lineOf(main)?.querySelectorAll(INSIDE) || [main]) if (!one.closest('.steward-board-actions')) one.tabIndex = index; };
    if (at) set(at, -1);
    at = node; set(at, 0);
  }
  function go(node, event) {
    if (!node) return;
    const from = idOf(at); seat(node); node.focus();
    if (event.shiftKey && pick) pick.reach(from, idOf(node));
  }
  function press(event) {
    const main = works() && mainOf(event.target);
    if (!main || event.isComposing || event.altKey || event.metaKey || event.target.closest('.steward-board-actions')) return;
    const all = lines().filter(one => one === main || inSight(one)), n = all.indexOf(main), open = main.getAttribute('aria-expanded'), { key } = event;
    const to = { ArrowDown: all[n + 1], ArrowUp: all[n - 1], Home: all[0], End: all.at(-1) };
    if (Object.hasOwn(to, key) && !event.ctrlKey) go(to[key], event);
    else if (key === ' ' && (event.ctrlKey || event.target.closest('.rail-tick')) && idOf(main) && pick) { pick.toggle(idOf(main)); if (!inSight(event.target)) main.focus(); }   // the last one was let go: the small boxes go, too
    else if (key === 'ArrowRight' && open !== null && !event.ctrlKey) { if (open === 'true') go(all[n + 1], event); else main.click(); }
    else if (key === 'ArrowLeft' && !event.ctrlKey && (open === 'true' || lineOf(main)?.classList.contains('is-kid'))) { if (open === 'true') main.click(); else go(all.slice(0, n).findLast(one => one.hasAttribute('aria-expanded')), event); }
    else return;
    event.preventDefault(); event.stopPropagation();
  }
  return {
    // After each drawing: one of the lines has the Tab key. rail-list.js makes each of them without it.
    settle(node, selected) {
      if (!node.querySelectorAll) return;
      if (host !== node) { host = node; host.addEventListener('keydown', press); host.addEventListener('focusin', event => { const main = works() && mainOf(event.target); if (main && !event.target.closest('.steward-board-actions')) seat(main); }); }
      const all = lines(), kept = at?.isConnected && host.contains(at) ? at : mainOf(globalThis.document.activeElement?.closest?.('li.steward-board-thread')) || all.find(one => idOf(one) === selected) || all[0];
      if (kept !== at) at = null;
      seat(kept || null);
    },
  };
}
