'use strict';

// Is the workbench on the screen? In its own view it is, and in the new look also in the view of the steward while a thread stands beside him (js/thread-beside.js): it is the same
// workbench there, one node with one set of ids. Whoever follows a running answer, draws what a thread asks or takes dropped files asks here, not which of the two views is shown.
// The mark stays on <html> when the person goes over to the workbench, so that the way from one view to the other is one change, not two: nothing leaves off in between.
export const BESIDE_MARK = 'data-beside';
const root = () => globalThis.document?.documentElement || null;
const steward = html => html?.getAttribute?.('data-shell-mode') === 'steward';
export const threadBeside = (html = root()) => Boolean(html) && steward(html) && html.hasAttribute?.(BESIDE_MARK) === true;
export const workbenchInSight = (html = root()) => !steward(html) || threadBeside(html);
// Without room for both the thread lies over his talk (css/looks/next.css): then the person is in the workbench, whatever the view is called.
export const tight = globalThis.matchMedia?.('(max-width: 1180px)');
export const stewardInSight = (html = root()) => steward(html) && !(tight?.matches && threadBeside(html));
// How often the person has chosen a thread to look at. What is done for the person takes the number along: when the answer comes and there is a newer one, the person has gone on, and what
// stands beside the steward stays (js/thread-beside.js yields).
// What nobody here has asked for (a report that he goes into by himself, another window) begins at a time: chosenUntil says how many there were by then, undefined where the time is not known.
const chosen = [];
export const chosenSoFar = () => chosen.length;
export const personChose = () => { chosen.push(Date.now()); };
export const chosenUntil = time => (time > 0 ? chosen.filter(at => at <= time).length : undefined);
// Runs when the person has gone to the other view, or a thread has come beside him or gone. Gives back how to leave off.
export function onSight(run, html = root()) {
  if (!html || !globalThis.MutationObserver) return () => {};
  const watch = new MutationObserver(run); watch.observe(html, { attributes: true, attributeFilter: ['data-shell-mode', BESIDE_MARK] });
  return () => watch.disconnect();
}
