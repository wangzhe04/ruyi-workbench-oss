// The rows of a thread, and what happens to one when there is something newer to show. It takes that on where it stands: a piece of it
// (turn-pieces.js) that says the same as before is not touched, so it keeps its place, its formatting, what is open or marked in it and the
// place of the keyboard. Only what says something else is drawn anew. Every piece remembers what it was drawn from: `madeFrom`.
//
//   renewPieces  the turn is over, its answer stands in the thread and this row has heard all of it: it becomes the stored one
//   growPieces   a turn that is seen as snapshots: the next one
//   takeOver     what stands around the pieces: who answered and when, the changes, the tokens, the buttons
//   takeAlong    a row that is drawn from the thread after all: the pieces of the old one that say the same are taken along, not drawn again
//   carryOver    ... and what the person has opened in the old one is open in the new one, and the keyboard stays where it was
import { markedIn } from './turn-folds.js';
import { whenLetGo } from './turn-words.js';

const BOX = '.tool-group, .narrative-process-group', STEP = '.tool-card[data-step]';
// The pieces of a row in their order, also those that lie in a fold or in the record of a stretch.
const piecesIn = host => Array.from(host.children).flatMap(node => (node.matches(BOX) ? piecesIn(node.lastElementChild) : [node]));
const same = (node, fresh) => (node.madeFrom === undefined && fresh.madeFrom === undefined ? node.isEqualNode(fresh) : node.madeFrom === fresh.madeFrom);
const kindOf = node => node.className.split(' ', 1)[0];
export function draw(piece) { const node = piece.make(); if (node && piece.from !== undefined) node.madeFrom = piece.from; return node; }
const says = (node, piece) => node.madeFrom !== undefined && node.madeFrom === piece.from && piece.agrees?.(node) !== false;

// A card that is a thing of its own (a plan, a helper, a team: `id`) opens and shuts as the turn goes on, until the person does it. From
// then on it stays as he left it, also when it is drawn anew.
export function ownCard(details, id) {
  details.dataset.card = id; details.firstElementChild.addEventListener('click', () => { details.hisWay = true; });
}
const cardsIn = host => [host, ...host.querySelectorAll('[data-card]')].filter(node => node.matches('[data-card]'));
const noteCards = host => cardsIn(host).map(card => ({ card, open: card.open, hisWay: card.hisWay, focus: card.contains(document.activeElement) }));
// Back comes the new one of the card that has the focus.
function handCards(notes, coming) {
  const fresh = new Map(cardsIn(coming).map(card => [card.dataset.card, card])); let focus = null;
  for (const { card, open, hisWay, focus: has } of notes) {
    if (card.traceId && coming.dataset.answer && card.traceId !== coming.dataset.answer) continue;
    const other = fresh.get(card.dataset.card); if (!other) continue;
    // Nested calls have no stored segments. Keep their cards alongside the stored conclusion.
    if (other !== card && card.matches('.subagent-card:not(.crew-card)')) {
      const tools = Array.from(card.lastElementChild.children).filter(node => node.matches('.tool-card'));
      other.lastElementChild.prepend(...tools);
    }
    if (hisWay) { other.open = open; other.hisWay = true; }
    if (has) focus = other;   // the innermost comes last
  }
  return focus;
}

// `fresh` is as he left `node`: what is open, how far he has scrolled in it. Called before it takes its place; what it returns, after that,
// for the keyboard.
function handOn(node, fresh) {
  const own = host => [host, ...host.querySelectorAll('details')].filter(one => one.matches('details:not([data-card])')), were = own(node), heads = host => Array.from(host.querySelectorAll('summary, button'));
  own(fresh).forEach((one, i) => { if (were[i] && kindOf(were[i]) === kindOf(one)) one.open = were[i].open; });
  const at = node.contains(document.activeElement) ? heads(node).indexOf(document.activeElement) : -1, down = node.querySelector('.think-body')?.scrollTop;
  handCards(noteCards(node), fresh);
  return () => { const body = down && fresh.querySelector('.think-body'); if (body) body.scrollTop = down; if (at >= 0) (heads(fresh)[at] || heads(fresh)[0])?.focus({ preventScroll: true }); };
}
// Words that he has marked in a piece are his: the newer state comes when he lets go of them. → what stands there now.
function swap(node, fresh, after) {
  if (markedIn(node) || node.matches(':active')) {
    if (!node.newer) whenLetGo(node, () => { const next = node.newer; node.newer = null; next?.(); });
    node.newer = () => swap(node, fresh, after); return node;
  }
  const settle = handOn(node, fresh); node.replaceWith(fresh); settle(); after?.(fresh);
  return fresh;
}

// true: every piece stands there in its order, and says what it says now. false: they are not the same pieces, and nothing was touched.
// How the steps are folded stays as it is: at the end of its turn a row is put together as its stored answer is, but for what he is at.
export function renewPieces(narrative, pieces, prepare) {
  const nodes = narrative ? piecesIn(narrative) : [], newer = [], outside = one => Boolean(one.querySelector('.tc-status.err, .tc-statusbar.running'));
  if (nodes.length !== pieces.length) return false;
  for (const [i, piece] of pieces.entries()) {
    const node = nodes[i]; if (says(node, piece)) continue;
    const fresh = draw(piece);
    if (kindOf(fresh) !== kindOf(node) || fresh.dataset.step !== node.dataset.step || piece.record && outside(fresh) !== outside(node)) return false;
    if (piece.agrees?.(node) === false || !same(node, fresh)) newer.push([i, fresh]);
  }
  for (const [i, fresh] of newer) { prepare?.(fresh); swap(nodes[i], fresh); nodes[i] = null; }
  pieces.forEach((piece, i) => { if (nodes[i]) { nodes[i].newer = null; piece.stored?.(nodes[i]); } });
  return true;
}

// The next snapshot of a turn. A piece is found again by its number (`key`). What is new comes behind the others, and what the server no
// longer sends (it sends the end of a very long turn) goes. steps: turn-folds.js createLiveSteps, compact(): the records of long stretches.
export function growPieces(narrative, pieces, { steps, compact }) {
  const keys = new Set(pieces.map(piece => piece.key)), before = piecesIn(narrative), nodes = []; let done = [];
  for (const node of before) { if (keys.has(node.pieceKey)) nodes.push(node); else takeOut(node); }
  if (nodes.some((node, i) => node.pieceKey !== pieces[i]?.key)) { narrative.replaceChildren(); nodes.length = 0; }
  if (nodes.length !== before.length) steps.prune();
  pieces.forEach((piece, i) => {
    const node = nodes[i], next = pieces[i + 1];
    if (!node || !says(node, piece)) {
      if (node?.panel && piece.renew?.(node)) { node.newer = null; node.madeFrom = piece.from; }
      else {
        const fresh = draw(piece); fresh.pieceKey = piece.key;
        if (!node) { if (piece.record) steps.add(piece.step, fresh); else narrative.append(fresh); }
        else if (piece.agrees?.(node) === false || !same(node, fresh)) swap(node, fresh, piece.record ? card => steps.renew(piece.step, card) : null);
      }
      if (piece.record && piece.status !== 'running') done.push(piece);
    } else node.newer = null;
    // Steps that the model asked for in one go stay in their places until the last of them is done, as while they are heard.
    if (!piece.batch || next?.batch !== piece.batch) { for (const one of done) steps.settle(one.step, one.status); done = []; }
  });
  compact();
}
function takeOut(node) {
  const box = node.parentElement.closest(BOX); node.remove();
  if (box) { if (box.lastElementChild.firstElementChild) box.recount?.(); else takeOut(box); }
}

export const standsFor = node => Object.assign(document.createElement('span'), { stands: node });
// What `make` would draw stands in the row already, among the things around its pieces: → a mark for takeOver, in its place.
export function keepOr(row, from, make) {
  const node = row && Array.from(row.querySelector('.msg-main').children).find(one => one.madeFrom === from);
  return node ? standsFor(node) : draw({ from, make });
}
// `row` stands on the page, `next` is how it would be drawn now. It becomes that, and stays the same row.
export function takeOver(row, next) {
  const main = row.querySelector('.msg-main'), left = Array.from(main.children), settles = [];
  const wanted = Array.from(next.querySelector('.msg-main').children).map(fresh => {
    const at = fresh.stands ? left.indexOf(fresh.stands) : left.findIndex(node => kindOf(node) === kindOf(fresh)), node = at < 0 ? null : left.splice(at, 1)[0];
    if (!node || fresh.stands) return node || fresh;
    // Legacy tool cards have copy sources on their own input and result nodes.
    if (!fresh.matches('.msg-actions, .tool-card, .tool-group') && same(node, fresh)) return node;
    settles.push(handOn(node, fresh)); return fresh;   // buttons look the same and may belong to something else
  });
  putChildren(main, wanted);
  if (!row.firstElementChild.isEqualNode(next.firstElementChild)) row.firstElementChild.replaceWith(next.firstElementChild);
  delete row.dataset.turnOf; delete row.turnSeq; delete row.answers; Object.assign(row.dataset, next.dataset);
  for (const settle of settles) if (!row.contains(document.activeElement)) settle();
  return row;
}

// The pieces of a row that leaves, by what they were drawn from. take(piece): the one that says the same, or nothing.
export function takeAlong(row, traceId) {
  const pool = new Map(), selected = new Map();
  for (const narrative of row.querySelectorAll('.turn-narrative')) for (const node of piecesIn(narrative)) {
    if (node.traceId && node.traceId !== traceId) continue;
    // The end of a snapshot can be a clipped paragraph. Keep the selected text until release,
    // even if the stored message has the whole paragraph or has added its last few words.
    if (node.pieceKey && node.matches('.bubble, .thinking, .tool-card') && markedIn(node)) {
      selected.set(node.pieceKey, node); continue;
    }
    const key = node.madeFrom;
    if (key === undefined) continue;
    if (!pool.has(key)) pool.set(key, []);
    pool.get(key).push(node);
  }
  for (const nodes of pool.values()) nodes.reverse();
  return piece => {
    const marked = selected.get(piece.key);
    if (marked) {
      if (!says(marked, piece)) return swap(marked, draw(piece));
      marked.newer = null; piece.stored?.(marked); return marked;
    }
    const matches = pool.get(piece.from), node = matches?.at(-1);
    if (!node || !says(node, piece)) return null;
    matches.pop(); node.newer = null; piece.stored?.(node); return node;
  };
}

// Rows give way to ones that are drawn from the thread (`leaving`, `coming`). What the person has opened in the one is open in the other and
// in sight, and the focus stays on its step (focusInSight). In three goes: before anything is drawn, when the new rows are made, and when
// they stand there.   const hand = carryOver(leaving); ... const settle = hand(coming); ... settle();
// Everything is found again by what it is. A row knows the numbers of its answers (`answers`: one for each round; a card that was drawn
// from a snapshot knows none, it is the last turn), a step its call, a fold and a record the first step in it that is still there. A thought that was drawn
// from a segment knows its number; those of a running turn are counted, from the end: the beginning may be missing in the old row. (The
// steps in the card of a helper are not stored and have no number.)
export function carryOver(leaving) {
  const inSight = node => { for (let up = node.parentElement; up; up = up.parentElement) if (up.tagName === 'DETAILS' && !up.open) return false; return true; };
  const active = document.activeElement;
  const all = (rows, kind) => rows.flatMap(row => Array.from(row.querySelectorAll(kind))), note = (node, more) => ({ ...more, open: node.open && inSight(node), focus: node.contains(active) });
  const left = leaving.map(row => ({ answers: row.answers, cards: noteCards(row),
    boxes: ['.narrative-process-group', '.tool-group'].flatMap(kind => all([row], kind).map(node => note(node, { kind, steps: Array.from(node.querySelectorAll(STEP)) }))),
    thoughts: all([row], '.thinking').map(node => note(node, { segment: node.dataset.segment })), steps: all([row], STEP).map(card => note(card, { card })) }));
  return coming => {
    let focus = null;
    const hand = (was, other) => {
      if (!other) return;
      if (was.focus) focus = other;   // the innermost comes last
      if (was.open) for (let up = other; up; up = up.parentElement) if (up.tagName === 'DETAILS') up.open = true;
    };
    for (const row of left) {
      const to = row.answers ? coming.filter(other => row.answers.has(other.dataset.answer)) : coming.slice(-1);
      // Different rounds can use the same call id, even when the saved result changes.
      const key = (card, trace = card.traceId) => row.answers?.size > 1 ? JSON.stringify([trace, card.dataset.step]) : card.dataset.step;
      const steps = new Map(to.flatMap(answer => all([answer], STEP).map(card => [key(card, answer.dataset.answer), card]))), thoughts = all(to, '.thinking');
      const stepFor = card => steps.get(key(card));
      for (const box of row.boxes) hand(box, box.steps.map(card => stepFor(card)?.closest(box.kind)).find(Boolean));
      row.thoughts.forEach((was, i) => hand(was, was.segment ? thoughts.find(other => other.dataset.segment === was.segment) : thoughts[i + thoughts.length - row.thoughts.length]));
      for (const was of row.steps) hand(was, stepFor(was.card));
      for (const answer of to) focus = handCards(row.cards, answer) || focus;
    }
    return () => {
      if (!focus || focus.contains(document.activeElement)) return;
      if (focus.contains(active) && inSight(focus)) active.focus({ preventScroll: true });
      if (!focus.contains(document.activeElement)) focusInSight(focus);
    };
  };
}
// The focus goes to this step. If it lies in a fold that is shut, where nothing can have the focus, the fold gets it: nothing opens for that.
export function focusInSight(step) {
  let at = step; for (let up = step.parentElement; up; up = up.parentElement) if (up.tagName === 'DETAILS' && !up.open) at = up;
  at.querySelector('summary')?.focus({ preventScroll: true });
}
// Words that he has marked and that are taken along into another row are marked there as well.
export function holdMarked(box) {
  const now = document.getSelection?.(), { anchorNode, anchorOffset, focusNode, focusOffset } = now || {};
  if (!now?.rangeCount || now.isCollapsed || !box.contains(anchorNode) || !box.contains(focusNode)) return () => {};
  return () => {
    if (now.anchorNode === anchorNode && now.focusNode === focusNode && now.anchorOffset === anchorOffset && now.focusOffset === focusOffset) return;
    const valid = (node, offset) => box.contains(node) && offset <= (node.length ?? node.childNodes.length);
    if (valid(anchorNode, anchorOffset) && valid(focusNode, focusOffset)) now.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
  };
}

// perf: keep rows that are already in place (never move them through a fragment / replaceChildren, which detaches every reused row
// and makes the engine drop and rebuild its layout). New/moved rows are inserted, stale children removed.
export function putChildren(box, wanted) {
  const keep = new Set(wanted);
  let cur = box.firstChild;
  for (const node of wanted) {
    while (cur && cur !== node && !keep.has(cur)) { const next = cur.nextSibling; box.removeChild(cur); cur = next; }
    if (cur === node) cur = cur.nextSibling; else box.insertBefore(node, cur);
  }
  while (cur) { const next = cur.nextSibling; box.removeChild(cur); cur = next; }
}
