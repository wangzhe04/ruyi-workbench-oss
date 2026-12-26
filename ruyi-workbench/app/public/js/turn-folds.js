// How the steps of a turn are put together. One rule for the stored answer (chat-static-renderer.js), its snapshot and the running turn.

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
export function createStepFold({ el, tCount }) {
  const group = el('details', 'tool-group narrative-tool-batch'), head = el('summary', 'tool-group-sum'), label = el('span', 'tg-label'), body = el('div', 'tool-group-body');
  let count = 0;
  head.append(el('span', 'tg-caret', '▸'), label);
  group.append(head, body);
  function add(steps) {
    for (const step of steps) body.append(step.card);
    count += steps.length; label.textContent = tCount('tool.group.completed', count);
  }
  return { node: group, add };
}
