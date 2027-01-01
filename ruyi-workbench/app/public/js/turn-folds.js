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

// The fold itself, closed. add(steps) puts them behind those that are in it. recount(): one was taken out of it.
export function createStepFold({ el, label }) {
  const node = el('details', 'tool-group narrative-tool-batch'), head = el('summary', 'tool-group-sum'), words = el('span', 'tg-label'), body = el('div', 'tool-group-body');
  head.append(el('span', 'tg-caret', '▸'), words);
  node.append(head, body); node.recount = () => { words.textContent = label(body.childElementCount); };
  function add(steps) { for (const step of steps) body.append(step.card); node.recount(); }
  return { node, add };
}

// selectionchange is asynchronous. Read the current range before replacing text or closing a plan.
// Only step scans reuse the range to avoid a layout read for every card.
let marked, watched = false;
export function markedIn(node, reuse = false) {
  if (!watched) { watched = true; document.addEventListener?.('selectionchange', () => { marked = undefined; }); }
  if (!reuse || marked === undefined) { const now = document.getSelection?.(); marked = now?.rangeCount && !now.isCollapsed ? now.getRangeAt(0) : null; }
  return Boolean(marked && !marked.collapsed && marked.intersectsNode(node));
}
// The person is at this node: it is open, words in it are marked, it has the focus or the mouse button is down on it. Then it stays
// where it is. (Taking a node to another place ends all of that, and in a closed fold it would be gone from sight.)
export function personAt(node) {
  return node.isConnected && (node.open === true || node.contains(document.activeElement) || node.matches(':active') || markedIn(node, true));
}
// A screen reader has read these steps where they stood. While they are put into `node`, it is no part of what is read aloud.
export function quiet(node) {
  clearTimeout(node.quietUntil); node.setAttribute('aria-live', 'off');
  node.quietUntil = setTimeout(() => node.removeAttribute('aria-live'), 500);
}

// The steps of a turn that runs, in `host`. A stretch goes on as long as nothing stands behind its last step. Steps that work side by
// side are put together when the last of them is done: until then each of them stays in its place. `moving` is called before. apart(card): it goes into no fold
// and no record, and parts the others.
export function createLiveSteps(host, { el, label, moving = () => {}, apart = () => false }) {
  const all = [], byId = new Map(); let stretch = [];
  const last = node => { for (let at = node; at !== host; at = at.parentNode) if (!at || at.nextElementSibling) return false; return true; };
  function add(id, card, facts = {}) {
    if (!stretch.length || !last(stretch.at(-1).card)) stretch = [];
    const step = { ...facts, card, status: 'running', stretch, fold: null, apart: card.apart = apart(card) };
    card.dataset.step = String(id); host.append(card); stretch.push(step); stretch.running = (stretch.running || 0) + 1;
    all.push(step); byId.set(String(id), step);
    return step;
  }
  function settle(id, status) {
    const step = byId.get(String(id));
    if (!step || step.status !== 'running') return;
    step.status = status;
    if (--step.stretch.running) return;
    for (const other of step.stretch) if (!other.fold && !other.apart) other.apart = personAt(other.card);
    for (const { fold, steps } of foldSteps(step.stretch)) if (fold) gather(steps);
    // Only the last step (or its fold) can join the next batch. The index still has every step.
    step.stretch.splice(0, step.stretch.length - 1);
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
  function renew(id, card) { const step = byId.get(String(id)); if (step) { card.apart = step.card.apart; step.card = card; } }   // drawn anew, in the same place
  // A snapshot only carries the tail. Release cards and unfinished steps that have left it.
  function prune() {
    let kept = 0;
    for (const step of all) {
      if (host.contains(step.card)) { all[kept++] = step; continue; }
      const index = step.stretch.indexOf(step);
      if (index >= 0) step.stretch.splice(index, 1);
      if (step.status === 'running') step.stretch.running--;
      byId.delete(step.card.dataset.step);
    }
    all.length = kept;
  }
  return { all, add, settle, renew, prune, close: () => { stretch = []; } };
}

// The record around a longer stretch of thoughts and steps: one line in the row, everything of the stretch in it.
export function createStretchRecords({ el, t, tCount, icon }) {
  function isNarrativeProcessNode(node) {
    return Boolean(node && node.nodeType === 1 && !node.apart && (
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
      if (finished ? stats.tools < 3 : stats.tools + stats.thinking < 6 || stats.thinking < 2) return;   // counted by what lies in them: it does not matter in which order the steps came to an end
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
