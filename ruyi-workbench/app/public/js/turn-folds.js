// How the steps of a turn are put together. One rule for the stored answer (chat-static-renderer.js), its snapshot and the running
// turn (chat-stream-runtime.js).

// `steps`: the tool cards of one stretch, that is with nothing between them, each with its `status`. What is done and stands side by
// side goes into one fold. A step that failed or still runs is seen: it stays where it is and parts the others.
export function foldSteps(steps) {
  const parts = []; let side = [];
  const flush = () => { if (side.length > 1) parts.push({ fold: true, steps: side }); else for (const step of side) parts.push({ fold: false, steps: [step] }); side = []; };
  for (const step of steps) {
    if (step.apart || step.status === 'error' || step.status === 'running') { flush(); parts.push({ fold: false, steps: [step] }); } else side.push(step);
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

// What the person has marked on the page, or null. Asking the page for it costs a layout, and it is asked for with every step of a turn:
// so only once after each change.
let marked, watched = false;
function markedRange() {
  if (!watched) { watched = true; document.addEventListener?.('selectionchange', () => { marked = undefined; }); }
  if (marked === undefined) { const now = document.getSelection?.(); marked = now?.rangeCount && !now.isCollapsed ? now.getRangeAt(0) : null; }
  return marked && !marked.collapsed ? marked : null;
}
// Words in it are marked.
export const markedIn = node => Boolean(markedRange()?.intersectsNode(node));
// The person is at this node: it is open, words in it are marked, it has the focus or the mouse button is down on it. Then it stays
// where it is. (Taking a node to another place ends all of that, and in a closed fold it would be gone from sight.)
export function personAt(node) {
  return node.isConnected && (node.open === true || node.contains(document.activeElement) || node.matches(':active') || markedIn(node));
}
// A screen reader has read these steps where they stood. While they are put into `node`, it is no part of what is read aloud.
export function quiet(node) {
  clearTimeout(node.quietUntil); node.setAttribute('aria-live', 'off');
  node.quietUntil = setTimeout(() => node.removeAttribute('aria-live'), 500);
}

// The steps of a turn that runs, in `host`. A stretch goes on as long as nothing stands behind its last step. Steps that work side by
// side are put together when the last of them is done: until then each of them stays in its place. `moving` is called before.
export function createLiveSteps(host, { el, label, moving = () => {} }) {
  const all = [], byId = new Map(); let stretch = [];
  const last = node => { for (let at = node; at !== host; at = at.parentNode) if (!at || at.nextElementSibling) return false; return true; };
  function add(id, card, facts = {}) {
    if (!stretch.length || !last(stretch.at(-1).card)) stretch = [];
    const step = { ...facts, card, status: 'running', stretch, fold: null };
    card.dataset.step = String(id); host.append(card); stretch.push(step); all.push(step); byId.set(String(id), step);
    return step;
  }
  function settle(id, status) {
    const step = byId.get(String(id));
    if (!step) return;
    step.status = status;
    if (step.stretch.some(other => other.status === 'running')) return;
    for (const other of step.stretch) if (!other.fold && !other.apart) other.apart = personAt(other.card);
    for (const { fold, steps } of foldSteps(step.stretch)) if (fold) gather(steps);
  }
  // What lies in a fold stays there, and new steps only come behind it.
  function gather(steps) {
    const fresh = steps.filter(step => !step.fold), fold = steps[0].fold || createStepFold({ el, label });
    if (!fresh.length) return;
    moving(); quiet(fold.node);
    if (!steps[0].fold) steps[0].card.before(fold.node);
    fold.add(fresh);
    for (const step of fresh) step.fold = fold;
  }
  return { all, add, settle, close: () => { stretch = []; } };   // close: a round is over, what comes belongs to the next answer
}

// The record around a longer stretch of thoughts and steps: one line in the row, everything of the stretch in it.
export function createStretchRecords({ el, t, tCount, icon }) {
  function isNarrativeProcessNode(node) {
    return Boolean(node && node.nodeType === 1 && (
      node.classList.contains('thinking')
      || node.classList.contains('tool-card')
      || node.classList.contains('tool-group')
      || node.classList.contains('narrative-process-group')
    ));
  }
  function isSettledNarrativeProcessNode(node) {
    return isNarrativeProcessNode(node)
      && !node.querySelector('.thinking-live')
      && !node.querySelector('.tc-statusbar.running');
  }
  const isSettledPermission = node => Boolean(node && node.classList?.contains('narrative-permission') && node.classList.contains('is-settled'));
  function narrativeProcessStats(nodes) {
    let tools = 0, thinking = 0;
    for (const node of nodes || []) {
      tools += node.classList.contains('tool-card') ? 1 : node.querySelectorAll('.tool-card').length;
      thinking += node.classList.contains('thinking') ? 1 : node.querySelectorAll('.thinking').length;
    }
    return { tools, thinking };
  }
  const bodyOf = group => group._processBody || group.querySelector('.narrative-process-body');
  function refreshNarrativeProcessGroup(group, finished = false) {
    if (!group) return;
    const body = bodyOf(group);
    const label = group._processLabel || group.querySelector('.narrative-process-label');
    if (!body || !label) return;
    const count = kind => body.querySelectorAll(kind).length, stats = { tools: count('.tool-card'), thinking: count('.thinking') }, failed = finished ? body.querySelectorAll('.tool-card .tc-status.err').length : 0;
    const words = finished ? tCount('chat.processDone', stats.tools) + (failed ? ' · ' + tCount('chat.processDone.failed', failed) : '') : t('chat.processStage', stats);
    if (label.textContent === words) return;
    if (group.isConnected) quiet(group);   // a number that goes up with every step is not read aloud each time
    label.textContent = words;
  }
  function buildNarrativeProcessGroup(nodes) {
    if (!Array.isArray(nodes) || !nodes.length) return null;
    const group = el('details', 'narrative-process-group');
    const summary = el('summary', 'narrative-process-summary');
    const iconWrap = el('span', 'narrative-process-icon'); iconWrap.appendChild(icon('trace', 13));
    const label = el('span', 'narrative-process-label');
    const caret = el('span', 'narrative-process-caret');
    summary.append(iconWrap, label, caret);
    const body = el('div', 'narrative-process-body');
    group.append(summary, body);
    group._processBody = body;
    group._processLabel = label;
    for (const node of nodes) body.appendChild(node);
    refreshNarrativeProcessGroup(group);
    return group;
  }
  // A model may alternate reasoning and one or two tools for a long time without emitting prose. Keep the
  // current running step visible, but fold settled process-only stretches into one chronological stage row.
  // This rule is engine-neutral, so Claude CLI and OpenAI-compatible streams converge on the same density.
  // finished：这一轮已经说完。连着三步以上的过程（连同中间已答过的权限）收成一行「做了 N 步」，留下的是结论；
  // 还在跑的时候不这么收 —— 那时人要看的正是它在做什么。
  // 只收连在一起的：一步还在跑，它后面做完的就留在它后面等，不越过它收进前面那一行（那样先后就乱了）。人正点开、选着字的也一样留在原处（personAt）。
  // 说完时，挨着的两行「过程记录」（在跑时中间还隔着没答的权限）并成一行，和存好的那份一样；人正点开着的那一行不动。
  // last：只看最后那一段（回合在跑，前面的都收过了）。moving：要挪之前叫一声。
  function compactNarrativeProcessRuns(narrative, { finished = false, last = false, moving = () => {} } = {}) {
    if (!narrative) return;
    let group = null, settled = [];
    const flush = () => {
      const nodes = settled; settled = [];
      if (!nodes.length) { refreshNarrativeProcessGroup(group, finished); return; }   // a step may have joined a fold that lies in it
      if (group) {
        if (group.isConnected) { moving(); quiet(group); }
        for (const node of nodes) bodyOf(group).appendChild(node);
        refreshNarrativeProcessGroup(group, finished);
        return;
      }
      const stats = narrativeProcessStats(nodes);
      if (finished ? stats.tools < 3 : (nodes.length < 5 || stats.tools + stats.thinking < 6 || stats.thinking < 2)) return;
      if (narrative.isConnected) moving();
      const marker = document.createComment('narrative-process-stage');
      nodes[0].before(marker);
      const made = buildNarrativeProcessGroup(nodes);
      if (narrative.isConnected) quiet(made);
      marker.replaceWith(made);
      if (finished) refreshNarrativeProcessGroup(made, true);
    };
    const rows = Array.from(narrative.children); let from = last ? rows.length : 0;
    if (last) { while (from && !isNarrativeProcessNode(rows[from - 1])) from -= 1; while (from && isNarrativeProcessNode(rows[from - 1])) from -= 1; }
    for (const node of rows.slice(from)) {
      if (node.classList.contains('narrative-process-group')) {
        if (finished && (group ? !personAt(group) : settled.length) && !personAt(node)) { settled.push(...bodyOf(node).childNodes); continue; }
        flush(); group = node;
      }
      else if ((isSettledNarrativeProcessNode(node) || (finished && isSettledPermission(node))) && !personAt(node)) settled.push(node);
      else { flush(); group = null; }
    }
    flush();
    if (finished) for (const node of rows) if (node.classList.contains('narrative-process-group') && !bodyOf(node).firstChild) node.remove();   // all of it lies in the one before
  }
  return { compactNarrativeProcessRuns };
}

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
