// How the steps of a turn are put together. One rule for the stored answer (chat-static-renderer.js), its snapshot and the running
// turn (chat-stream-runtime.js).

// `steps`: the tool cards of one stretch, that is with nothing between them, each with its `status`. What is done and stands side by
// side goes into one fold. A step that failed or still runs is seen: it stays where it is and parts the others.
export function foldSteps(steps) {
  const parts = []; let side = [];
  const flush = () => { if (side.length > 1) parts.push({ fold: true, steps: side }); else for (const step of side) parts.push({ fold: false, steps: [step] }); side = []; };
  for (const step of steps) {
    if (step.status === 'error' || step.status === 'running') { flush(); parts.push({ fold: false, steps: [step] }); } else side.push(step);
  }
  flush();
  return parts;
}

// The fold itself, closed. add(steps) puts them behind those that are in it.
export function createStepFold({ el, label }) {
  const node = el('details', 'tool-group narrative-tool-batch'), head = el('summary', 'tool-group-sum'), words = el('span', 'tg-label'), body = el('div', 'tool-group-body');
  let count = 0;
  head.append(el('span', 'tg-caret', '▸'), words);
  node.append(head, body);
  function add(steps) {
    for (const step of steps) body.append(step.card);
    count += steps.length; words.textContent = label(count);
  }
  return { node, add };
}

// The steps of a turn that runs, in `host`. A stretch goes on as long as nothing stands behind its last step. Steps that work side by
// side are put together when the last of them is done: until then each of them stays in its place.
export function createLiveSteps(host, { el, label }) {
  const all = [], byId = new Map(); let stretch = [];
  const last = node => { for (let at = node; at !== host; at = at.parentNode) if (!at || at.nextElementSibling) return false; return true; };
  function add(id, card, facts = {}) {
    if (!stretch.length || !last(stretch.at(-1).card)) stretch = [];
    const step = { ...facts, card, status: 'running', stretch, fold: null };
    host.append(card); stretch.push(step); all.push(step); byId.set(String(id), step);
    return step;
  }
  function settle(id, status) {
    const step = byId.get(String(id));
    if (!step) return;
    step.status = status;
    if (step.stretch.some(other => other.status === 'running')) return;
    for (const { fold, steps } of foldSteps(step.stretch)) if (fold) gather(steps);
  }
  // What lies in a fold stays there, and new steps only come behind it.
  function gather(steps) {
    const fold = steps[0].fold || createStepFold({ el, label }), fresh = steps.filter(step => !step.fold);
    if (!steps[0].fold) steps[0].card.before(fold.node);
    if (fresh.length) fold.add(fresh);
    for (const step of fresh) step.fold = fold;
  }
  return { all, add, settle };
}
