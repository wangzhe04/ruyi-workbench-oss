'use strict';

import { t, tCount } from './i18n.js';
import { chatProviders, el, fileBasename } from './util.js';
import { state } from './state.js';
import { agentCliMeta } from './agent-cli-registry.js';
import { answererOf } from './model-choice.js';
import { answeredBy, modelName } from './model-catalog.js';
import { momentOf, spanOf } from './look-time.js';
import { icon } from './icons.js';
import { popover, popoverAnchor, closePopover } from './popover.js';
import { createMoves } from './look-moves.js';
import { tellsPlan } from './turn-activity.js';
import { aboutStep, createStepList, planLine, quietPlans, whyFailed } from './look-steps.js';
import { personAt } from './turn-folds.js';
import { turnTouched } from './turn-narrative.js';
import { byMention } from './look-results.js';
import { focusInSight } from './turn-row.js';

// Work only on the transcript. The drawer, search and read-only views use the same renderer.
let box = null, runningBar = null;
const dressed = new WeakMap();
const operations = new WeakMap();
const leaving = new WeakMap(), kept = new WeakMap();   // the steps of a message: what to do before it is drawn anew, and how they stood then
const stopped = '.turn-stopped, .turn-budget-stop, .plan-card .state-cancelled, .plan-card .state-rejected, .subagent-card[data-outcome="cancelled"]';
const crewFailed = '.subagent-card[data-outcome="error"], .subagent-card[data-outcome="rejected"]';
// Nested tools belong to the helper. Only its outcome is kept when the thread is reopened.
const unfinished = [
  stopped, crewFailed, '.msg-error:not([data-outcome="repeated"] *), .error-card, .state-pending, .state-paused',
  '.tc-statusbar.running',
  '.subagent-card:not(.sa-ok):not([data-outcome="repeated"])',
].join(', ');
// A step that failed (a file that is not there, a search without a hit) is of every second turn. The answer that was written after it is an answer like any other.
function brokeOff(main) {
  if (main.querySelector(unfinished)) return true;
  if (!main.querySelector('.tc-status.err')) return false;
  const order = [...main.querySelectorAll('.bubble, .tc-status.err')], answer = order.indexOf(lastWords(main));
  return order.slice(answer + 1).some(node => node.matches('.tc-status.err') && !node.closest('.subagent-card'));
}
let serial = 0;
// The line over an answer stays at the top while one reads below it. Only there has it a lower edge: the answer runs under it.
let edges = null;
function edged(line, moves = null) {
  if (typeof IntersectionObserver !== 'function' || !box) return line;
  edges ||= new IntersectionObserver(seen => { for (const { target, boundingClientRect: at, rootBounds: top, intersectionRatio: whole } of seen) target.classList.toggle('is-held', whole < 1 && Boolean(top) && at.top < top.top); }, { root: box, rootMargin: '-1px 0px 0px 0px', threshold: [1] });
  edges.observe(line); moves?.later(() => edges?.unobserve(line));
  return line;
}

// One short complete sentence. Include the next sentence after a brief opening.
export function openingWords(text) {
  const abbreviation = /\b(?:[a-z]|e\.g|i\.e|etc|no|vs|dr|mr|mrs|ms|prof|fig|ex|approx)$/i;
  let brief = false;
  for (const end of text.slice(0, 122).matchAll(/([。！？.!?…]+(?:[ \t]+[.。]+)*)[\p{Pe}\p{Pf}"']*/gu)) {
    const at = end.index + end[0].length, marks = end[1];
    if (/…|[.。]\s*[.。]/.test(marks)) continue;
    if (/^[.!?]/.test(marks) && at < text.length && !/\s/.test(text[at])) continue;
    if (/\p{Quotation_Mark}/u.test(end[0]) && /^\s+\p{Ll}/u.test(text.slice(at))) continue;
    if (marks === '.' && abbreviation.test(text.slice(0, end.index))) continue;
    const lead = text.slice(0, at);
    const width = [...lead].reduce((sum, c) => sum + (c.codePointAt(0) < 256 ? .5 : 1), 0);
    if (width > 30 || /[\r\n`]/.test(lead)) return '';
    if (brief || width >= 6 || at === text.length) return lead;
    brief = true;
  }
  return '';
}

function lastWords(main) {
  return [...main.querySelectorAll(':scope > .bubble, :scope > .turn-narrative > .bubble')].at(-1);
}

// Words that somebody has chosen are left as they are. Every question to the selection lays the whole page out, so a pass over a whole thread asks once, and who draws the thread asks
// before he changes it: afterwards that one question costs a layout of the whole new thread, which the next step throws away.
let noneChosen = false;
export const nothingChosen = () => document.getSelection?.()?.isCollapsed === true;
function leadSentence(main, moves) {
  const answer = lastWords(main);
  const first = answer?.firstElementChild;
  if (!first?.matches('p') || first.firstChild?.nodeType !== 3) return;
  const text = first.firstChild, words = openingWords(text.data);
  if (!words || !noneChosen && document.getSelection?.()?.containsNode?.(first, true) && !document.getSelection().isCollapsed) return;
  // Leave links, code, disclosure bindings and the exact text in place.
  const lead = el('span', 'look-lead', words);
  text.deleteData(0, words.length);
  first.insertBefore(lead, text);
  moves.later(() => { text.data = words + text.data; lead.remove(); });
}

function mark(kind) {
  const node = el('span', 'rail-mark');
  node.dataset.mark = kind;
  node.setAttribute('aria-hidden', 'true');
  return node;
}

// The steps in their order, also those that lie in a fold or in the record of a stretch. (The index of the turn names the same ones again.)
const flat = parts => parts.flatMap(part => (part.matches('.turn-record') ? [] : part.matches('.tool-group, .narrative-process-group') ? flat([...part.lastElementChild.children]) : [part]));
const planOf = card => (card.matches('.tool-card') && tellsPlan(card.shown) && !card.querySelector('.tc-status.err') ? tellsPlan(card.shown) : '');   // one that failed is a step like any other
export const standsAlone = card => Boolean(box && planOf(card));   // while the turn runs: the line of the progress is to be seen, and a fold counts the work (turn-folds.js)
const partsOf = main => [...main.children].flatMap(node => (node.matches('.turn-narrative') ? [...node.children] : [node]));
const goalsOf = nodes => nodes.findLast(node => node.goals)?.goals;
// 「先看看文件夹里有什么。」 What was said on the way, before the next step, belongs to the steps: one line among them, and the answer begins with the answer. Only a short remark
// without anything in it that one could look for (a list, a table, code, a link), only when the answer that came after all steps says more, and never in a turn that broke off.
const REMARK = 160;
function remarksOf(main) {
  const nodes = flat(partsOf(main)), answer = lastWords(main), last = nodes.findLastIndex(node => node.matches('.tool-card')), long = answer?.textContent.trim().length || 0;
  if (last < 0 || nodes.indexOf(answer) < last) return [];
  return nodes.slice(0, last).filter(node => { const words = node.matches('.bubble') && !node.querySelector(':not(p, br, strong, em, span)') ? node.textContent.trim().length : 0; return words && words <= REMARK && words < long; });
}
function stepOf(node, key) {
  const step = { key, nodes: [node], state: 'quiet', cards: () => [node], open: node.open === true };
  if (node.matches('.bubble')) return { ...step, verb: node.textContent.trim(), remark: true, cards: null, open: false };
  if (node.matches('.thinking')) {
    const body = node.querySelector('.think-body')?.textContent.trim() || '';
    return { ...step, verb: t('chat.thinkingProcess'), about: body.slice(0, 200).split('\n')[0], title: '' };
  }
  if (node.goals) return { ...step, plan: 'task', cards: null };
  const textOf = kind => node.querySelector(kind)?.textContent || '';
  if (!node.matches('.tool-card')) return { ...step, verb: textOf('.narrative-state-title') || node.textContent, said: textOf('.narrative-state-pill'), cards: null };
  const call = { ...node.shown, ...node.call }, word = node.querySelector('.tc-status.err')?.textContent, { path, file_path: file } = call.input || {};
  const cut = call.status === 'cancelled' || word === t('status.stopped') || Boolean(node.querySelector('.tc-statusbar.running'));
  return { ...step, call, plan: planOf(node), state: cut ? 'cancelled' : word === undefined ? 'done' : 'error', said: cut || word === t('status.error') ? '' : word,
    verb: textOf('.tc-verb') || textOf('.tc-name') || t('tools.verb.unknown'), about: aboutStep(call.input) || textOf('.tc-arg').replace(/^\.$/, ''), title: path || file || node.querySelector('.tc-arg')?.title,
    why: !cut && node.querySelector('.tc-statusbar.err') && call.result?.quality_gate !== 'fail' ? whyFailed(call.result) : '' };
}

// One line for this answer's own steps. Opened, it gives one flat list (look-steps.js). The cards stay where the turn has put them, out of sight, until a row of the list takes one.
function processLine(main, moves, interrupted) {
  const row = main.parentElement;
  if (row.hasAttribute('data-live')) {
    const line = edged(moves.add(el('div', 'look-progress'), main, main.firstChild), moves);
    line.append(mark('run'), t('status.running'));
    return;
  }
  const remarks = interrupted ? [] : remarksOf(main);
  const parts = partsOf(main)
    .filter(node => node.matches('.thinking, .tool-group, .tool-card, .narrative-process-group, .turn-record') || node.goals && !node.querySelector('.state-error') || remarks.includes(node));
  if (!parts.length) return;
  const nodes = flat(parts), goals = goalsOf(nodes), n = nodes.filter(node => node.matches('.tool-card') && !planOf(node)).length;
  const failed = parts.reduce((count, part) => count + part.querySelectorAll('.tc-status.err').length, 0);
  const done = n && !failed && !interrupted;
  let words = n ? tCount('chat.processDone', n) : nodes.some(node => node.matches('.thinking')) ? t('chat.thinkingProcess') : planLine(nodes.filter(planOf).map(node => node.shown), goals).verb;
  if (done) words = tCount('look.answer.done', n);
  else if (main.querySelector(stopped)) words = n ? tCount('look.answer.stopped', n) : words + ' · ' + t('status.stopped');
  else if (failed) words += ' · ' + tCount('chat.processDone.failed', failed);
  else if (main.querySelector(crewFailed)) words += ' · ' + t('workflow.node.failed');
  const line = edged(moves.add(el('div', 'look-progress'), main, main.firstChild), moves);
  for (const part of parts) moves.set(part, 'data-look-step', '');
  for (const node of main.querySelectorAll('[data-look-plan]')) node.removeAttribute('data-look-plan');
  const was = kept.get(row); kept.delete(row);
  if (nodes.every(node => node.goals)) { line.append(words); return; }   // it has done nothing that could be shown
  const button = el('button', 'look-word', words);
  button.type = 'button';
  button.title = t('look.side.process');
  if (done) line.append(mark('done'));
  button.append(icon('caret', 12));
  line.append(button);
  const notices = [];
  // Folder warnings are inserted after the tool card is assembled. Keep the originals in the steps.
  queueMicrotask(() => {
    if (line.parentElement !== main) return;
    for (const node of nodes) for (const warning of node.querySelectorAll('[data-folder-note], .tc-stale[data-stale]')) {
      const note = moves.add(el('div', 'narrative-state-note', warning.textContent), main, (notices.at(-1) || line).nextSibling);
      note.title = warning.title;
      notices.push(note);
    }
  });
  // What the person has open or is at when a turn ends is open in the list as well. So is the list when its message is drawn anew.
  const active = document.activeElement, open = was ? was.open : parts.some(personAt), within = parts.some(part => part.contains(active));
  let list = null, steps = [];
  const show = expanded => {
    button.setAttribute('aria-expanded', String(expanded));
    if (expanded && !list) {
      list = createStepList({ move: moves.move, later: moves.later });
      list.node.id = 'look-steps-' + ++serial;
      const all = nodes.map(stepOf);
      steps = quietPlans(all.some(step => step.plan === 'mission_update') ? all.filter(step => step.plan !== 'task') : all, goals);
      if (steps.length === 1 && !was?.listed) steps[0].open = true;   // nothing to choose from
      for (const step of steps) if (was?.shown.includes(step.key)) step.open = true;
      moves.add(list.node, main, (notices.at(-1) || line).nextSibling);
      list.paint(steps);
      button.setAttribute('aria-controls', list.node.id);
    }
    if (list) list.node.hidden = !expanded;
  };
  show(open);
  if (within && !was?.line) {
    // In what a step shows, the keyboard stays where it is. The heading of a card or of a fold is not to be seen here: its row stands for it.
    const at = steps.find(step => step.nodes.some(node => node.contains(active))) || steps.find(step => step.key === was?.step);
    if (!at?.nodes.some(node => node.contains(active) && active.parentNode !== node) || document.activeElement !== active) (at ? list.row(at.key).head : button).focus({ preventScroll: true });
  } else if (was?.line) button.focus({ preventScroll: true });
  // Before the message is drawn anew its cards go back. The keyboard goes with them, and comes back with them.
  leaving.set(row, () => {
    const at = document.activeElement, step = list && steps.find(one => list.row(one.key).node.contains(at));
    kept.set(row, { open: button.getAttribute('aria-expanded') === 'true', line: at === button, step: step?.key, listed: Boolean(list || was?.listed), shown: list ? steps.filter(one => list.row(one.key).isOpen()).map(one => one.key) : was?.shown || [] });
    return () => {
      if (step && at.isConnected) at.focus({ preventScroll: true });
      if (step && document.activeElement !== at) focusInSight(step.nodes[0]); else if (at === button) focusInSight(parts[0]);
    };
  });
  moves.later(() => leaving.delete(row));
  button.onclick = () => {
    const expand = button.getAttribute('aria-expanded') !== 'true';
    show(expand);
    // A sticky heading can be a whole screen below the steps it reveals.
    const delta = (expand ? list.node : main).getBoundingClientRect().top - box.getBoundingClientRect().top;
    const offset = expand ? line.offsetHeight : 0;
    if (delta < offset || expand && delta >= box.clientHeight) box.scrollTop += delta - offset;
  };
  moves.listen(main, 'keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || popoverAnchor() || button.getAttribute('aria-expanded') !== 'true') return;
    if (event.target !== button && !list.node.contains(event.target)) return;
    event.preventDefault(); event.stopPropagation();
    // First what has been opened inside a step, then the step, then the list.
    const inner = event.target.closest('details[open]:not(.tc-detail)');
    if (inner && inner.parentNode.parentNode !== list.node) { inner.open = false; inner.querySelector('summary')?.focus(); }
    else if (!list.escape(event.target)) { show(false); button.focus(); }
  });
}

// While a turn runs its cards stay where the stream has put them. What they say about the progress is one quiet line where it was said last; the others, and a
// fold that holds nothing else, are out of sight (css/looks/next.css). `seen`: nothing of it has changed since.
let seen = new WeakMap();
export function quietLive(main) {
  if (!box || !main) return;
  const count = kind => main.getElementsByClassName(kind), card = count('narrative-mission')[0], goals = card?.goals, parts = partsOf(main), was = seen.get(main), all = count('tool-card'), ends = [card, all[0], all[all.length - 1]];   // a turn that is seen as snapshots loses its first steps
  liveRefusals(main, count('state-denied'));
  const now = JSON.stringify([parts.length, all.length, count('err').length, count('running').length]);
  for (const kind of ['tool-group', 'narrative-process-group']) for (const fold of count(kind)) {
    const n = fold.lastElementChild.getElementsByClassName('tool-card').length, words = n ? tCount('chat.processDone', n) : t('chat.thinkingProcess'), head = fold.firstElementChild;
    if (head.dataset.lookDone !== words) head.dataset.lookDone = words;
  }
  if (was?.now === now && ends.every((node, i) => node === was.ends[i])) return;
  const told = parts.filter(part => part.goals && !part.querySelector('.state-error') || planOf(part) || part.matches('.tool-group') && flat([part]).every(planOf)), last = told.at(-1);
  seen.set(main, { now, ends, told: told.length });
  if (!told.length && !was?.told) return;
  for (const node of main.querySelectorAll('[data-look-plan]')) if (!told.includes(node.matches('summary, .narrative-state-head') ? node.parentNode : node)) node.removeAttribute('data-look-plan');
  if (!last) return;
  const line = planLine(flat(parts).filter(node => planOf(node) && !node.querySelector('.tc-statusbar.running')).map(node => node.shown), goals), words = [line.verb, line.about].filter(Boolean).join(' · ');
  for (const node of told) {
    if (node !== last && personAt(node)) continue;   // he is reading in it
    node.dataset.lookPlan = node === last ? words : '';
    node.querySelector('summary, .narrative-state-head').dataset.lookPlan = node.dataset.lookPlan;
  }
}

// Copy uses its original disclosure source. The other commands still belong to the message,
// including plain copy (with its own confirmation), retry, rewind, templates and reading aloud.
function actions(main, bar, moves) {
  const more = el('button', 'look-more');
  more.type = 'button';
  more.title = t('common.more');
  more.setAttribute('aria-label', more.title);
  more.setAttribute('aria-expanded', 'false');
  more.append(icon('more', 16));
  const copy = bar.querySelector('.privacy-copy-options')?.previousElementSibling;
  if (copy) {
    moves.set(copy, 'title', t('common.copy'));
    moves.set(copy, 'aria-label', t('common.copy'));
    moves.set(copy, 'data-look-copy', '');
  }
  moves.add(more, bar);
  bar.classList.add('has-look-more'); moves.later(() => bar.classList.remove('has-look-more'));   // css/looks/next.css hides the others by it
  moves.later(() => { if (popoverAnchor() === more) closePopover(); });
  more.onclick = () => popover(more, close => {
    const menu = el('div', 'look-answer-menu');
    for (const node of main.querySelectorAll(main.querySelector('.look-sign') ? ':scope > .usage-line' : ':scope > .msg-head, :scope > .usage-line')) {
      const info = el('div');
      if (node.matches('.msg-head')) info.textContent = [...node.children].map(child => child.textContent).join(' · ');
      else for (const child of node.childNodes) info.append(child.cloneNode(true));
      if (info.textContent) menu.append(info);
    }
    const toggle = main.querySelector('.turn-summary-body > :not([hidden])') && main.querySelector('.ts-toggle');
    for (const source of [...bar.querySelectorAll('button'), toggle]) {
      if (!source || source === more || source === copy || source.hidden || source.matches('.read-aloud.is-reading')) continue;
      const item = el('button', 'look-word', source === toggle ? t('changes.title') + ' · ' + source.title : source.textContent);
      if (source === toggle) for (const attr of ['aria-controls', 'aria-expanded']) item.setAttribute(attr, source.getAttribute(attr));
      item.type = 'button';
      item.title = source.title;
      item.disabled = source.disabled;
      item.onclick = () => {
        if (!item.isConnected) return;
        close();
        if (source.isConnected && !box?.inert && !source.closest('[inert]')) source.click();
      };
      menu.append(item);
    }
    menu.onkeydown = event => {
      const items = [...menu.querySelectorAll('summary, button:not(:disabled)')];
      const at = items.indexOf(document.activeElement);
      const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[event.key];
      if (next === undefined || !items.length) return;
      event.preventDefault(); items[(next + items.length) % items.length].focus();
    };
    return menu;
  }, {
    onOpen: node => {
      more.setAttribute('aria-expanded', 'true');
      node.querySelector('summary, button:not(:disabled)')?.focus({ preventScroll: true });
    },
    onClose: () => more.setAttribute('aria-expanded', 'false'),
  });
}

// Keep the journal's rows, including its decisions about opening, diffing and reverting.
export function rememberSummary(card, state) {
  operations.set(card, state);
  return card;
}

export function refreshSummary(card) {
  operations.get(card)?.refresh?.();
}

function presentFileActions(row, details, moves) {
  for (const button of row.querySelectorAll('.ts-file-actions button')) {
    moves.set(button, 'aria-label', button.title + ' · ' + row.dataset.path);
    const move = button.matches('[data-mode="select"]') || button.matches('.ts-diff') && !row.closest('.look-changes');
    if (!move) continue;
    // Rollback can remove commands. Never bring one back when switching looks.
    const slot = document.createComment('look');
    button.before(slot);
    details.append(button);
    moves.later(() => { if (button.parentNode === details) slot.replaceWith(button); else slot.remove(); });
  }
}

function presentFiles(card, bar, moves, state = {}) {
  const { commands } = state;
  const head = card.querySelector('.turn-summary-head'), body = card.querySelector('.turn-summary-body');
  if (!body) return; // works alone
  const rows = byMention(lastWords(card.closest('.msg-main'))?.textContent, [...body.querySelectorAll('.turn-summary-file')], row => row.dataset.path);
  const made = [], changed = [];
  for (const row of rows) (['create', 'unknown'].includes(row.dataset.op) ? made : changed).push(row);
  const toggle = head.querySelector('.ts-toggle');
  if (body.hidden && rows.length && state.setExpanded && !state.chosen()) {
    state.setExpanded(true);
    moves.later(() => { if (!state.chosen()) state.setExpanded(false); });
  }
  if (bar) {
    moves.move(bar, head, head.firstChild);
    moves.move(head, card); // Keep keyboard order in step with the files and their footer.
  }
  const warning = body.querySelector('.turn-summary-warn');
  if (commands) {
    const limit = t('changes.commandNotRevertible');
    const combined = warning?.textContent === '⚠ ' + limit;
    moves.add(el('span', 'look-command', tCount('changes.commandCount', commands) + (combined ? ' · ' + limit : '')), head, toggle);
    if (combined) moves.set(warning, 'hidden', '');
  }
  const undo = head.querySelector('button.ts-undo-all');
  moves.listen(card, 'focusout', event => {
    // The confirmation gives the keyboard back before rollback disables its button.
    const from = event.target;
    if (!from.disabled || !from.matches('.ts-undo, .ts-undo-all')) return;
    const anchor = from.closest('.turn-summary-file')?.querySelector('.look-filename') || bar?.querySelector('.look-more');
    anchor?.focus({ preventScroll: true });
  });
  if (undo && !undo.disabled && undo.textContent === t('changes.revertTurn') &&
      (rows.some(row => !row.classList.contains('reverted') && !row.querySelector('button.ts-undo')) || body.querySelector('.turn-summary-warn:not([hidden])'))) {
    const original = undo.textContent, label = t('look.answer.undoRecorded');
    undo.textContent = label;
    moves.later(() => { if (undo.textContent === label) undo.textContent = original; });
  }
  if (!rows.length) return;
  const tray = moves.add(el('div', 'look-files'), body, body.firstChild);
  // The journal already disambiguates duplicate filenames and keeps unresolved paths intact.
  const nameOf = row => row.querySelector('.ts-path').textContent;
  if (made.length) {
    const grid = el('div', made.length < 3 ? 'look-made' : 'look-rows');
    tray.append(grid);
    for (const row of made) moves.move(row, grid);
  }
  if (changed.length) {
    const group = el('div', 'look-change-group'), list = el('details', 'look-changes'), title = el('summary');
    const names = el('span'), action = el('button', 'look-word look-first-diff', t('changes.viewDiff'));
    action.type = 'button';
    const count = el('strong');
    title.append(count, names, icon('caret', 12));
    list.append(title);
    group.append(list, action);
    tray.append(group);
    for (const row of changed) moves.move(row, list);
    // Use the same diff and checkpoint as the row. A reverted row loses its button in place.
    state.refresh = () => {
      // Restoring a deleted file adds Open and Reveal to the row.
      for (const select of list.querySelectorAll('.ts-file-actions [data-mode="select"]')) {
        const row = select.closest('.turn-summary-file');
        presentFileActions(row, row.querySelector('.look-file-details'), moves);
      }
      const remaining = changed.filter(row => !row.classList.contains('reverted'));
      const diff = list.querySelector('button.ts-diff');
      count.textContent = remaining.length ? tCount('look.answer.changed', remaining.length) : t('changes.revert.done');
      names.textContent = remaining.map(nameOf).join(t('common.listSeparator'));
      names.title = names.textContent;
      action.hidden = !diff;
      if (diff) {
        action.title = t('changes.viewDiff') + ' · ' + diff.closest('.turn-summary-file').dataset.path;
        action.setAttribute('aria-label', action.title);
      } else {
        action.removeAttribute('title');
        action.removeAttribute('aria-label');
      }
    };
    moves.later(() => { delete state.refresh; });
    action.onclick = () => list.querySelector('button.ts-diff')?.click();
    moves.listen(list, 'keydown', event => {
      if (!list.open || event.key !== 'Escape' || event.isComposing || popoverAnchor()) return;
      event.preventDefault(); event.stopPropagation(); list.open = false; title.focus({ preventScroll: true });
    });
  }
  for (const row of rows) {
    const display = nameOf(row), path = row.dataset.path;
    const op = row.querySelector('.ts-op');
    const ext = fileBasename(path).match(/^.+\.([^.\\/]{1,10})$/)?.[1];
    if (ext) moves.add(el('span', 'look-ext', ext), row, op).setAttribute('aria-hidden', 'true');
    const title = moves.add(el('button', 'look-filename'), row, op);
    const chars = Array.from(display), tail = Math.min(12, Math.max(ext ? ext.length + 1 : 0, chars.length >> 1));
    const end = el('span');
    end.append(el('bdi', '', chars.slice(chars.length - tail).join('')));
    title.append(el('span', '', chars.slice(0, chars.length - tail).join('')), end);
    title.type = 'button';
    title.title = path;
    title.setAttribute('aria-label', path);
    title.setAttribute('aria-expanded', 'false');
    const details = moves.add(el('div', 'look-file-details'), row);
    details.id = 'look-file-' + ++serial;
    details.append(el('span', '', path));
    title.setAttribute('aria-controls', details.id);
    details.hidden = true;
    title.onclick = () => {
      details.hidden = !details.hidden;
      title.setAttribute('aria-expanded', String(!details.hidden));
    };
    presentFileActions(row, details, moves);
    moves.listen(row, 'keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || details.hidden || popoverAnchor()) return;
      event.preventDefault(); event.stopPropagation(); title.click(); title.focus({ preventScroll: true });
    });
  }
  state.refresh?.();
}

// Restore the direct children before takeOver matches them and removes old nodes.
export function releaseMessage(row) {
  clearLiveRefusals(row.querySelector?.(':scope > .msg-main'));
  const settle = leaving.get(row)?.();
  dressed.get(row)?.();
  dressed.delete(row);
  settle?.();
}

// A streaming turn and its snapshots replace individual cards. Keep them in their slots.
const liveGroups = new WeakMap();
function clearLiveRefusals(main) {
  liveGroups.get(main)?.back();
  liveGroups.delete(main);
}
function liveRefusals(main, denied) {
  const was = liveGroups.get(main);
  if (!was && denied.length < 2 || was && was.nodes.length === denied.length && was.nodes.every((node, i) => node === denied[i])) return;
  clearLiveRefusals(main);
  if (denied.length < 2) return;
  const moves = createMoves();
  liveGroups.set(main, { nodes: Array.from(denied), back: moves.back });
  foldRefusals(main, moves, true);
}
function liveDisclosure(moves, nodes, words) {
  const first = nodes[0], button = moves.add(el('button', 'look-word look-live-refusals', words), first, first.firstChild);
  button.type = 'button';
  const show = open => {
    button.setAttribute('aria-expanded', String(open));
    for (const node of nodes) if (open) node.removeAttribute('data-look-refused'); else node.setAttribute('data-look-refused', '');
  };
  show(false);
  moves.listen(button, 'click', () => show(button.getAttribute('aria-expanded') !== 'true'));
  moves.later(() => show(true));
}

// A stored permission may only name the tool. When its call stands just before it in
// the process list, compare that input too. Never group across words or another action.
function foldRefusals(main, moves, live = false) {
  const parts = flat(partsOf(main)), runs = [];
  let previous = '', call;
  for (const [i, node] of parts.entries()) {
    const segment = node.refusal;
    if (node.matches('.tool-card') && node.call?.name && parts[i + 1]?.refusal?.toolName === node.call.name) { call = node.call; continue; }
    if (!segment) { previous = ''; call = null; continue; }
    const key = JSON.stringify([segment.toolName, segment.tier, segment.jobKind, segment.note, segment.input ?? segment.command ?? segment.toolInput ?? call?.input ?? call?.inputPreview, node.textContent]);
    if (key !== previous) runs.push([]);
    runs.at(-1).push(node);
    previous = key; call = null;
  }
  for (const nodes of runs) {
    if (nodes.length < 2) continue;
    const first = nodes[0], title = first.querySelector('.narrative-state-title').textContent;
    const label = first.refusal.note === 'permission prompt timed out' ? 'look.timeouts' : 'look.refusals';
    const words = title + ' · ' + t(label, { n: nodes.length });
    if (live) { liveDisclosure(moves, nodes, words); continue; }
    const group = moves.add(el('details', 'look-refusals'), first.parentNode, first);
    group.append(el('summary', '', words));
    for (const node of nodes) moves.move(node, group);
  }
}

function answered(main, moves) {
  for (const note of main.querySelectorAll('.narrative-question > .is-answer')) {
    const raw = note.textContent;
    if (note.said && note.said !== raw) { note.textContent = note.said; moves.later(() => { note.textContent = raw; }); }
  }
}
export function presentMessage(row, interrupted = false, scroll) {
  if (!box || row?.parentElement !== box || dressed.has(row) || !row.matches('.message')) return;
  const main = row.querySelector(':scope > .msg-main');
  if (!main) return;
  clearLiveRefusals(main);
  const bar = main.querySelector(':scope > .msg-actions');
  scroll?.keepPlace();
  const moves = createMoves();
  dressed.set(row, moves.back);
  if (bar) actions(main, bar, moves);
  if (row.matches('.assistant')) {
    interrupted ||= Boolean(row.dataset.live || brokeOff(main));
    processLine(main, moves, interrupted); answered(main, moves); foldRefusals(main, moves);
    if (!interrupted) leadSentence(main, moves);
    const card = main.querySelector(':scope > .turn-summary');
    if (card) presentFiles(card, bar, moves, operations.get(card));
  }
  scroll?.maybeScrollToBottom();
}

// The activity bar owns the clock, waits, folder actions and notices. Move it as a whole.
export function placeActivity(bar, main, snapshot, view) {
  if (!box) return;
  const active = snapshot.turnActive && main && box.contains(main);
  runningBar = active ? bar : null;
  const parent = active ? main : document.querySelector('.look-above:not(#stewardAbove)');
  if (parent && bar.parentNode !== parent) parent.prepend(bar);
  const dot = bar.querySelector('.ta-dot');
  const text = bar.querySelector('.ta-text'), link = bar.querySelector('.look-running');
  const process = active && !view?.folder && document.getElementById('lookProcessBtn');
  if (link && !process) link.replaceWith(text);
  if (text && process && !link) {
    const go = el('button', 'look-word look-running');
    go.type = 'button';
    go.title = t('look.side.process');
    go.setAttribute('aria-controls', 'toolPane');
    go.onclick = () => process.click();
    text.before(go);
    go.append(text, icon('caret', 12));
  }
  if (!active) {
    edges?.unobserve(bar); bar.classList.remove('is-held');
    dot.classList.remove('rail-mark'); delete dot.dataset.mark;
    bar.removeAttribute('title');
    delete bar.querySelector('.ta-parts').dataset.elapsed;
    return;
  }
  if (!dot.matches('.rail-mark')) edged(bar);
  dot.classList.add('rail-mark');
  dot.dataset.mark = snapshot.phase === 'waiting_you' ? 'wait' : 'run';
  const step = snapshot.workIndex ?? snapshot.stepIndex;
  if (snapshot.phase === 'calling_tool' && step) view.head = t('look.answer.step', { n: step }) + ' ' + view.action;
  bar.title = view.text;
  const clock = bar.querySelector('.ta-parts');
  const seconds = Math.floor(Math.max(0, Number(snapshot.turnElapsedMs) || 0) / 1000);
  clock.dataset.elapsed = seconds < 60 ? t('look.side.seconds', { seconds }) : t('look.side.time', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });   // as at the right (js/look-side.js)
}

export function openAnswer(messages, release) {
  if (!box || box !== messages) return false;
  if (box.classList.contains('has-ask')) return false;
  const row = [...box.children].findLast(node => node.matches('.message'));
  if (!row?.matches('.assistant:not(.live-turn):not([data-turn-of])')) return false;
  // Earlier prose and steers can precede the final answer. Leave space for the sticky line.
  const main = row.querySelector(':scope > .msg-main');
  if (!main || brokeOff(main)) return false;
  const words = lastWords(main);
  const line = main?.querySelector('.look-progress');
  const top = box.scrollTop + (words || row).getBoundingClientRect().top - box.getBoundingClientRect().top
    - (words && line ? line.offsetHeight + 2 : 0) - 4;
  const end = box.scrollHeight - box.clientHeight;
  if (end <= 0 || top >= end && end >= 72) return false;
  release();
  box.scrollTop = top >= end ? 0 : Math.max(0, top);
  return true;
}

// Wait for the transcript to restore open steps and focus, but finish before it restores scroll.
/* the same message, the same failure */
const ONE_TIME = /\breq(?:uest)?[ _-]?id\W*[\w-]+|\breq_\w+|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b|\b[\da-f]{20,}\b|\b\d{10,}\b/gi;
// What an answer failed of, when it holds nothing else: no words, no step of work.
function failureOf(row) {
  const said = row.matches('.assistant') && row.drawn?.message, card = said && row.querySelector('.error-card');
  if (!card || said.toolCalls?.length || said.segments?.some(one => one?.type !== 'error') || turnTouched(said.turnSummary)) return '';
  // What the service said, without the number that each request has.
  return [card.dataset.kind, ...['.error-card-title', '.error-card-next', '.error-card-raw'].map(part => card.querySelector(part)?.textContent.replaceAll(ONE_TIME, ''))].join('\n');
}
const askedIn = row => row?.matches('.user') && row.drawn?.message && !row.drawn.message.steered ? JSON.stringify([row.drawn.message.content, (row.drawn.message.attachments || []).map(one => one?.id || one?.path || one?.name)]) : '';
// A message that was tried again and failed in the same way stands there once, with its last failure, and how often it was tried.
export function stackFailures(host) {
  const rows = [...host.children].filter(row => row.matches('.message')), again = new Set(), past = new Set(), tries = new Map(), latest = rows.findLastIndex(row => row.matches('.user')); let last = null;
  rows.forEach((row, i) => {
    const failure = failureOf(row), asked = failure && askedIn(rows[i - 1]); if (failure && i < latest) past.add(row);
    if (!asked) { if (!row.matches('.user')) last = null; return; }
    const same = last && last.at === i - 2 && last.failure === failure && last.asked === asked;
    if (same) { again.add(rows[i - 3]); again.add(rows[i - 2]); }
    last = { at: i, failure, asked, times: same ? last.times + 1 : 1 }; tries.set(row, last.times); if (same) tries.delete(rows[i - 2]);
  });
  for (const row of rows) {
    if (row.classList.contains('look-again') !== again.has(row)) row.classList.toggle('look-again');
    if (row.classList.contains('look-past') !== past.has(row)) row.classList.toggle('look-past');   // the person has written something since: what went wrong still stands there, what to do about it no longer does
    const times = tries.get(row) || 0, words = times > 1 ? t('error.turn.tries', { n: times }) : ''; let node = row.querySelector('.look-tries');
    if (words && !node) { node = document.createElement('span'); node.className = 'look-tries'; row.querySelector('.error-card-head').append(node); }
    if (!words) node?.remove(); else if (node.textContent !== words) node.textContent = words;
  }
}

/* the grey line under an answer */
// Who answered: the model by its name here, and the service where there is more than one. An answer keeps the name its service had then.
function whoAnswered(message, config) {
  const who = answererOf(message), services = chatProviders(config).filter(one => one.id && one.enabled !== false && one.id !== 'claude-cli' && !one.id.startsWith('toolbox-'));
  if (!who) return [];
  const own = who.engine === 'openai', service = own && services.find(one => one.id === who.providerId), model = own && who.model ? modelName(services, who).label : who.model || '';
  const name = own ? answeredBy(services, who.providerId, message.providerLabel) : agentCliMeta(who.agentCliType).label;
  return [model, (!service || services.length > 1 || !model) && name !== model && name];
}
// Only what is known: when it was there, how long it took, who it was.
export function signOf(message, config, now) {
  const took = message.spent?.durationMs ?? message.usage?.durationMs;
  return [momentOf(message.createdAt, now), took >= 500 && spanOf(took, t), ...whoAnswered(message, config)].filter(Boolean).join(' · ');
}
// One for each answer, also when it lies in several rows: under the last of them.
function signAnswers(host) {
  const rows = [...host.children].filter(row => row.matches('.message.assistant')), turnOf = row => row?.drawn?.message?.turnSeq ?? row?.turnSeq;
  rows.forEach((row, i) => {
    const message = row.drawn?.message, main = row.querySelector('.msg-main'), bar = main?.querySelector('.msg-actions'), goesOn = turnOf(row) !== undefined && turnOf(row) === turnOf(rows[i + 1]);
    const words = message && bar && !goesOn ? signOf(message, state.config) : ''; let node = main?.querySelector('.look-sign');
    if (!words) { node?.remove(); return; }
    if (!node) node = el('div', 'look-sign');
    if (node.parentNode !== bar || node.nextSibling) bar.append(node);   // beside the two buttons of the answer, also where they stand below the files
    if (node.textContent !== words) { node.textContent = words; node.title = words; }
  });
}

export function presentTranscript(messages, unchosen = null) {
  if (!box || box !== messages) return;
  // A thread switch removes the live row before the activity renderer looks up its one shared bar.
  if (runningBar && !box.contains(runningBar)) placeActivity(runningBar, null, {});
  noneChosen = unchosen ?? nothingChosen();
  for (const row of box.children) {
    if (!row.dataset.turnOf || row.dataset.live || row.querySelector(':scope > .msg-main > .msg-actions')) presentMessage(row);
  }
  stackFailures(box); signAnswers(box); noneChosen = false;
}

export function furnishAnswers(moves) {
  box = document.getElementById('messages');
  if (!box) return;
  presentTranscript(box);
  moves.listen(document, 'ruyi:thread-opening', () => {
    if (popoverAnchor()?.matches('.look-more')) closePopover();
  });
  // Optimistic questions and steers are appended without going through the history window.
  const observer = new MutationObserver(records => {
    for (const change of records) {
      for (const row of change.removedNodes) if (!box.contains(row)) releaseMessage(row);
      for (const row of change.addedNodes) if (row.nodeType === 1 && row.matches('.user')) presentMessage(row);
    }
    if (popoverAnchor()?.matches('.look-more') && !popoverAnchor().isConnected) closePopover();
  });
  observer.observe(box, { childList: true });
  moves.later(() => {
    observer.disconnect();
    if (runningBar) placeActivity(runningBar, null, {});
    for (const row of box.children) { releaseMessage(row); row.classList.remove('look-again', 'look-past'); for (const node of row.querySelectorAll('.look-tries, .look-sign')) node.remove(); }
    for (const node of box.querySelectorAll('[data-look-plan], [data-look-done]')) { node.removeAttribute('data-look-plan'); node.removeAttribute('data-look-done'); }
    box = null; seen = new WeakMap(); edges?.disconnect(); edges = null;
  });
}
