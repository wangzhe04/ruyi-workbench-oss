'use strict';

// Marks for the style sheets: a class on the element itself that says what is inside it or elsewhere on the page. They stand where a :has() would do the same in one line, because
// a :has() is dear: when it stands on something high up (html, body, the frame), or above a part that only :not(), :first-child or * names, every small change anywhere makes the browser
// style the whole page anew (25 to 45 ms each time, measured with the preview of 4.0). dev-harness/css-whole-page.static.e2e.js keeps such selectors out.
// An observer tells of a change before the next picture is drawn, as :has() would.
// But not in the same step, as :has() would: whoever changes a class that is watched here and then gives the keyboard away or measures, waits for a queueMicrotask (look-talk.js, close).

// What matches `places` above `node` wears `mark` until node is taken out of the page, by whomever. `selector` finds one like it.
export function markAbove(node, mark, places, selector) {
  const above = [], view = globalThis.MutationObserver;
  for (let one = node.parentElement?.closest(places); one; one = one.parentElement?.closest(places)) { one.classList.add(mark); above.push(one); }
  if (!view || !above.length) return;
  const watch = new view(() => {
    if (node.isConnected) return;
    watch.disconnect();
    for (const one of above) if (!one.querySelector(selector)) one.classList.remove(mark);   // another one may stand there by now
  });
  watch.observe(document.body, { childList: true, subtree: true });
}

// Runs `run` now and whenever one of these attributes of one of the nodes changes.
export function follow(nodes, attributeFilter, run) {
  run();
  if (!globalThis.MutationObserver) return () => {};
  const watch = new MutationObserver(run);
  for (const node of nodes) if (node?.nodeType) watch.observe(node, { attributes: true, attributeFilter });
  return () => watch.disconnect();
}

// The state of one part of the frame that changes the look of another: who wears the mark, the mark, who is looked at, when it holds. The parts stand in index.html and stay.
// Three more are set by their owners: has-stop (js/rail-rows.js), has-his (js/look-steward.js), has-hl-dock (js/hyperlink-open.js).
const is = name => node => node.classList.contains(name);
export const MARKS = [
  ['.app-body', 'has-wide', '.app-shell', is('rp-wide')],
  ['.app-body', 'is-resizing', '.app-shell', is('right-resizing')],
  ['.app-body', 'has-tools', '.app-shell', node => !node.classList.contains('tools-collapsed')],
  ['.app-frame', 'has-tools-open', '.app-shell', is('tools-open')],
  ['body', 'has-tools-open', '.app-shell', is('tools-open')],
  ['body', 'has-side-open', '.app-frame', is('side-open')],
  ['.app-body', 'has-side', '.steward-side', node => !node.hidden],
  ['.app-body', 'has-side-strip', '.steward-side', node => node.dataset.collapsed === '1'],
  ['#openSettingsBtn', 'is-here', '#settingsModal', node => node.classList.contains('look-overview') && !node.classList.contains('hidden')],
  ['body', 'has-notice', '#startNoticeBar', node => !node.classList.contains('hidden')],
];
export function bindPageMarks(doc = globalThis.document) {
  for (const source of new Set(MARKS.map(one => one[2]))) {
    const node = doc.querySelector(source); if (!node) continue;
    follow([node], ['class', 'hidden', 'data-collapsed'], () => {
      for (const [wearer, mark, at, holds] of MARKS) if (at === source) doc.querySelector(wearer)?.classList.toggle(mark, holds(node));
    });
  }
}
