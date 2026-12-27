// The rows of a thread give way to newer ones, and nothing of what the person is at gets lost on the way: what he has opened, the place of
// the keyboard, the rows that say the same as before.

// A card that is a thing of its own (a plan, a helper, a team: `id`) opens and shuts as the turn goes on, until the person does it. From
// then on it stays as he left it, also when it is drawn anew.
export function ownCard(details, id) {
  details.dataset.card = id; details.firstElementChild.addEventListener('click', () => { details.hisWay = true; });
}
// Back comes the new one of the card that has the focus.
export function handCards(leaving, coming) {
  const fresh = new Map(Array.from(coming.querySelectorAll('[data-card]')).map(card => [card.dataset.card, card])); let focus = null;
  for (const card of leaving.querySelectorAll('[data-card]')) {
    const other = fresh.get(card.dataset.card); if (!other) continue;
    if (card.hisWay) { other.open = card.open; other.hisWay = true; }
    if (card.contains(document.activeElement)) focus = other;   // the innermost comes last
  }
  return focus;
}

// Rows give way to ones that are drawn anew (`leaving`, `coming`): the stored answers of a turn that was stopped, or that was seen from
// elsewhere. What the person has opened in the one is open in the other and in sight, and the focus stays on its step (focusInSight). Called before;
// what it returns is called when the new rows stand there.
// Everything is found again by what it is. A row knows the numbers of its answers (`answers`: one for each round; a card that was drawn
// from a snapshot knows none, it is the last turn), a step its call, a fold and a record the first step in it that is still there. A thought that was drawn
// from a segment knows its number; those of a running turn are counted, from the end: the beginning may be missing in the old row. (The
// steps in the card of a helper are not stored and have no number.)
export function carryOver(leaving, coming) {
  const inSight = node => { for (let up = node.parentElement; up; up = up.parentElement) if (up.tagName === 'DETAILS' && !up.open) return false; return true; };
  const all = (rows, kind) => rows.flatMap(row => Array.from(row.querySelectorAll(kind))), STEP = '.tool-card[data-step]';
  let focus = null;
  const hand = (node, other) => {
    if (!other) return;
    if (node.contains(document.activeElement)) focus = other;   // the innermost comes last
    if (node.open && inSight(node)) for (let up = other; up; up = up.parentElement) if (up.tagName === 'DETAILS') up.open = true;
  };
  for (const row of leaving) {
    const to = row.answers ? coming.filter(other => row.answers.has(other.dataset.answer)) : coming.slice(-1);
    const steps = new Map(all(to, STEP).map(card => [card.dataset.step, card])), same = card => steps.get(card?.dataset.step), thoughts = all(to, '.thinking'), before = all([row], '.thinking');
    for (const kind of ['.narrative-process-group', '.tool-group']) for (const node of all([row], kind)) hand(node, Array.from(node.querySelectorAll(STEP), card => same(card)?.closest(kind)).find(Boolean));
    before.forEach((node, i) => hand(node, node.dataset.segment ? thoughts.find(other => other.dataset.segment === node.dataset.segment) : thoughts[i + thoughts.length - before.length]));
    for (const card of all([row], STEP)) hand(card, same(card));
    for (const answer of to) focus = handCards(row, answer) || focus;
  }
  return () => { if (focus) focusInSight(focus); };
}
// The focus goes to this step. If it lies in a fold that is shut, where nothing can have the focus, the fold gets it: nothing opens for that.
export function focusInSight(step) {
  let at = step; for (let up = step.parentElement; up; up = up.parentElement) if (up.tagName === 'DETAILS' && !up.open) at = up;
  at.querySelector('summary')?.focus({ preventScroll: true });
}

// perf: keep rows that are already in place (never move them through a fragment / replaceChildren, which detaches every reused row
// and makes the engine drop and rebuild its layout). New/moved rows are inserted, stale children removed.
function putChildren(box, wanted) {
  const keep = new Set(wanted);
  let cur = box.firstChild;
  for (const node of wanted) {
    while (cur && cur !== node && !keep.has(cur)) { const next = cur.nextSibling; box.removeChild(cur); cur = next; }
    if (cur === node) cur = cur.nextSibling; else box.insertBefore(node, cur);
  }
  while (cur) { const next = cur.nextSibling; box.removeChild(cur); cur = next; }
}
// The rows of turns that this page has drawn itself (`turnOf`) leave it, their stored answers come: see carryOver. (A card that was drawn from
// a snapshot has no `answers`. While its turn runs a new card comes, and no answer.)
export function putRows(box, nodes, sessionId) {
  const runs = nodes.some(row => row.dataset.turnOf);
  const settle = carryOver(Array.from(box.children).filter(row => row.dataset.turnOf === sessionId && !nodes.includes(row) && (row.answers || !runs)), nodes.filter(row => row.matches('.assistant[data-message-key]') && !row.isConnected));
  putChildren(box, nodes);
  settle();
}
