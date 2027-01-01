'use strict';

import { t, tCount } from './i18n.js';
import { el, fileBasename } from './util.js';
import { icon } from './icons.js';
import { popover, popoverAnchor, closePopover } from './popover.js';
import { createMoves } from './look-moves.js';
import { formatElapsedMs } from './turn-activity.js';
import { personAt } from './turn-folds.js';

// Work only on the transcript. The drawer, search and read-only views use the same renderer.
let box = null, runningBar = null;
const dressed = new WeakMap();
const operations = new WeakMap();
const stopped = '.turn-stopped, .turn-budget-stop, .plan-card .state-cancelled, .plan-card .state-rejected, .subagent-card[data-outcome="cancelled"]';
const crewFailed = '.subagent-card[data-outcome="error"], .subagent-card[data-outcome="rejected"]';
// Nested tools belong to the helper. Only its outcome is kept when the thread is reopened.
const unfinished = [
  stopped, crewFailed, '.msg-error:not([data-outcome="repeated"] *), .error-card, .state-pending, .state-paused',
  '.tc-statusbar.running, .tc-status.err:not(.subagent-card *)',
  '.subagent-card:not(.sa-ok):not([data-outcome="repeated"])',
].join(', ');
let serial = 0;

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

// Words that somebody has chosen are left as they are. Every question to the selection lays the whole page out, so a pass over a whole thread asks once.
let noneChosen = false;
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

// A disclosure for this answer's own steps. Keep their order, IDs and the tool index that jumps to them.
function processLine(main, moves, interrupted) {
  if (main.parentElement.hasAttribute('data-live')) {
    const line = moves.add(el('div', 'look-progress'), main, main.firstChild);
    line.append(mark('run'), t('status.running'));
    return;
  }
  const parts = [...main.children].flatMap(node => node.matches('.turn-narrative') ? [...node.children] : [node])
    .filter(node => node.matches('.thinking, .tool-group, .tool-card, .narrative-process-group, .turn-record'));
  if (!parts.length) return;
  const n = parts.reduce((count, part) => count + (part.matches('.tool-card') ? 1 : part.querySelectorAll('.tool-card').length), 0);
  const failed = parts.reduce((count, part) => count + part.querySelectorAll('.tc-status.err').length, 0);
  const done = n && !failed && !interrupted;
  let words = n ? tCount('chat.processDone', n) : t('chat.thinkingProcess');
  if (done) words = tCount('look.answer.done', n);
  else if (main.querySelector(stopped)) words = n ? tCount('look.answer.stopped', n) : words + ' · ' + t('status.stopped');
  else if (failed) words += ' · ' + tCount('chat.processDone.failed', failed);
  else if (main.querySelector(crewFailed)) words += ' · ' + t('workflow.node.failed');
  const line = moves.add(el('div', 'look-progress'), main, main.firstChild);
  const button = el('button', 'look-word', words);
  button.type = 'button';
  button.title = t('look.side.process');
  button.setAttribute('aria-controls', parts.map(part => {
    if (!part.id) moves.set(part, 'id', 'look-step-' + ++serial);
    return part.id;
  }).join(' '));
  if (done) line.append(mark('done'));
  button.append(icon('caret', 12));
  line.append(button);
  // A tool's raw input is an open nested details even when nobody has opened the tool.
  const open = parts.some(personAt);
  for (const part of parts) moves.set(part, 'data-look-step', '');
  const notices = [];
  // Folder warnings are inserted after the tool card is assembled. Keep the originals in the steps.
  queueMicrotask(() => {
    if (line.parentElement !== main) return;
    const before = line.nextSibling;
    for (const part of parts) for (const warning of part.querySelectorAll('[data-folder-note], .tc-stale[data-stale]')) {
      const note = moves.add(el('div', 'narrative-state-note', warning.textContent), main, before);
      note.title = warning.title;
      note.hidden = button.getAttribute('aria-expanded') === 'true';
      notices.push(note);
    }
  });
  const show = expanded => {
    button.setAttribute('aria-expanded', String(expanded));
    for (const part of parts) part.dataset.lookStep = expanded ? 'open' : 'closed';
    for (const note of notices) note.hidden = expanded;
  };
  show(open);
  button.onclick = () => {
    const expand = button.getAttribute('aria-expanded') !== 'true';
    show(expand);
    // A sticky heading can be a whole screen below the steps it reveals.
    const delta = (expand ? parts[0] : main).getBoundingClientRect().top - box.getBoundingClientRect().top;
    const offset = expand ? line.offsetHeight : 0;
    if (delta < offset || expand && delta >= box.clientHeight) box.scrollTop += delta - offset;
  };
  moves.listen(main, 'keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || popoverAnchor() || button.getAttribute('aria-expanded') !== 'true') return;
    if (event.target !== button && !event.target.closest('[data-look-step]')) return;
    event.preventDefault(); event.stopPropagation();
    // Only Simple mode shows a summary that can reopen the raw input and result.
    const inner = event.target.closest(document.documentElement.dataset.uiMode === 'simple' ? 'details[open]' : 'details[open]:not(.tc-detail)');
    if (inner) { inner.open = false; inner.querySelector('summary')?.focus(); }
    else { show(false); button.focus(); }
  });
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
    for (const node of main.querySelectorAll(':scope > .msg-head, :scope > .usage-line')) {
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
  const rows = [...body.querySelectorAll('.turn-summary-file')];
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
  dressed.get(row)?.();
  dressed.delete(row);
}

export function presentMessage(row, interrupted = false, scroll) {
  if (!box || row?.parentElement !== box || dressed.has(row) || !row.matches('.message')) return;
  const main = row.querySelector(':scope > .msg-main');
  if (!main) return;
  const bar = main.querySelector(':scope > .msg-actions');
  scroll?.keepPlace();
  const moves = createMoves();
  dressed.set(row, moves.back);
  if (bar) actions(main, bar, moves);
  if (row.matches('.assistant')) {
    interrupted ||= Boolean(row.dataset.live || main.querySelector(unfinished));
    processLine(main, moves, interrupted);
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
    dot.classList.remove('rail-mark'); delete dot.dataset.mark;
    bar.removeAttribute('title');
    delete bar.querySelector('.ta-parts').dataset.elapsed;
    return;
  }
  dot.classList.add('rail-mark');
  dot.dataset.mark = snapshot.phase === 'waiting_you' ? 'wait' : 'run';
  if (snapshot.phase === 'calling_tool' && snapshot.stepIndex) view.head = t('look.answer.step', { n: snapshot.stepIndex }) + ' ' + view.action;
  bar.title = view.text;
  const clock = bar.querySelector('.ta-parts');
  clock.dataset.elapsed = formatElapsedMs(snapshot.turnElapsedMs);
}

export function openAnswer(messages, release) {
  if (!box || box !== messages) return false;
  if (box.classList.contains('has-ask')) return false;
  const row = [...box.children].findLast(node => node.matches('.message'));
  if (!row?.matches('.assistant:not(.live-turn):not([data-turn-of])')) return false;
  // Earlier prose and steers can precede the final answer. Leave space for the sticky line.
  const main = row.querySelector(':scope > .msg-main');
  if (!main || main.querySelector(unfinished)) return false;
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
export function presentTranscript(messages) {
  if (!box || box !== messages) return;
  // A thread switch removes the live row before the activity renderer looks up its one shared bar.
  if (runningBar && !box.contains(runningBar)) placeActivity(runningBar, null, {});
  noneChosen = document.getSelection?.()?.isCollapsed === true;
  for (const row of box.children) {
    if (!row.dataset.turnOf || row.dataset.live || row.querySelector(':scope > .msg-main > .msg-actions')) presentMessage(row);
  }
  noneChosen = false;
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
    for (const row of box.children) releaseMessage(row);
    box = null;
  });
}
