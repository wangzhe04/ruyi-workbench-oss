'use strict';

import { t, tCount } from './i18n.js';
import { el, fileBasename } from './util.js';
import { icon } from './icons.js';
import { popover, popoverAnchor, closePopover } from './popover.js';
import { createMoves } from './look-moves.js';
import { formatElapsedMs } from './turn-activity.js';

// Work only on the transcript. The drawer, search and read-only views use the same renderer.
let box = null;
const dressed = new WeakMap();
const operations = new WeakMap();
let serial = 0;

// One short complete sentence. Include the next sentence after a brief opening.
export function openingWords(text) {
  const width = words => [...words].reduce((sum, c) => sum + (c.codePointAt(0) < 256 ? .5 : 1), 0);
  const parts = text.slice(0, 122).match(/.+?(?:[。！？]|[.!?](?=\s|$)|$)/g);
  if (!parts) return '';
  const lead = parts.slice(0, width(parts[0]) < 6 ? 2 : 1).join('');
  return text.startsWith(lead) && width(lead) <= 30 && /[。！？.!?]$/.test(lead) ? lead : '';
}

function lastWords(main) {
  return [...main.querySelectorAll(':scope > .bubble, :scope > .turn-narrative > .bubble')].at(-1);
}

function leadSentence(main, moves) {
  const answer = lastWords(main);
  const first = answer?.firstElementChild;
  if (!first?.matches('p') || first.firstChild?.nodeType !== 3) return;
  const text = first.firstChild, words = openingWords(text.data);
  if (!words || document.getSelection?.()?.containsNode?.(first, true) && !document.getSelection().isCollapsed) return;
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
  const parts = [];
  for (const host of [main, main.querySelector(':scope > .turn-narrative')]) {
    if (host) for (const child of host.children) {
      if (child.matches('.thinking, .tool-group, .tool-card, .narrative-process-group, .turn-record')) parts.push(child);
    }
  }
  if (!parts.length) return;
  const n = parts.reduce((count, part) => count + (part.matches('.tool-card') ? 1 : part.querySelectorAll('.tool-card').length), 0);
  const failed = parts.reduce((count, part) => count + part.querySelectorAll('.tc-status.err').length, 0);
  const stopped = main.querySelector('.turn-stopped');
  const done = n && !failed && !interrupted && !main.querySelector('.msg-error, .error-card, .tc-statusbar.running, .state-pending, .state-paused');
  let words = n ? tCount('chat.processDone', n) : t('chat.thinkingProcess');
  if (stopped && n) words = tCount('look.answer.stopped', n);
  else if (failed) words += ' · ' + tCount('chat.processDone.failed', failed);
  else if (done) words = tCount('look.answer.done', n);
  const line = moves.add(el('div', 'look-progress'), main, main.firstChild);
  const button = el('button', 'look-word', words);
  button.type = 'button';
  button.title = t('look.side.process');
  button.setAttribute('aria-controls', parts.map(part => {
    if (!part.id) moves.set(part, 'id', 'look-step-' + ++serial);
    return part.id;
  }).join(' '));
  if (done && !stopped) line.append(mark('done'));
  button.append(icon('caret', 12));
  line.append(button);
  // A tool's raw input is an open nested details even when nobody has opened the tool.
  const open = parts.some(part => part.open || part.contains(document.activeElement));
  for (const part of parts) moves.set(part, 'data-look-step', '');
  const show = expanded => {
    button.setAttribute('aria-expanded', String(expanded));
    for (const part of parts) part.dataset.lookStep = expanded ? 'open' : 'closed';
  };
  show(open);
  button.onclick = () => show(button.getAttribute('aria-expanded') !== 'true');
  moves.listen(main, 'keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || popoverAnchor() || button.getAttribute('aria-expanded') !== 'true') return;
    if (event.target !== button && !event.target.closest('[data-look-step]')) return;
    event.preventDefault(); event.stopPropagation();
    const inner = event.target.closest('details[open]');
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
      if (!source || source === more || source === copy || source.hidden) continue;
      const item = el('button', 'look-word', source === toggle ? t('changes.title') + ' · ' + source.title : source.textContent);
      if (source === toggle) for (const attr of ['aria-controls', 'aria-expanded']) item.setAttribute(attr, source.getAttribute(attr));
      item.type = 'button';
      item.title = source.title;
      item.disabled = source.disabled;
      item.onclick = () => { close(); source.click(); };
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
export function rememberSummary(card, commands) {
  operations.set(card, commands);
  return card;
}

function presentFiles(card, bar, moves, commands) {
  const head = card.querySelector('.turn-summary-head'), body = card.querySelector('.turn-summary-body');
  if (!body) return; // works alone
  const rows = [...body.querySelectorAll('.turn-summary-file')];
  const made = [], changed = [];
  for (const row of rows) (['create', 'unknown'].includes(row.dataset.op) ? made : changed).push(row);
  const toggle = head.querySelector('.ts-toggle');
  if (body.hidden && rows.length) {
    body.hidden = false;
    card.classList.remove('is-collapsed');
    toggle.setAttribute('aria-expanded', 'true');
    toggle.title = t('changes.collapse');
    // A deliberate click in More belongs to both looks.
    let touched = false;
    moves.listen(toggle, 'click', () => { touched = true; });
    moves.later(() => {
      if (touched) return;
      body.hidden = true;
      card.classList.add('is-collapsed');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.title = t('changes.expand');
    });
  }
  if (bar) {
    moves.move(bar, head, head.firstChild);
    moves.move(head, card); // Keep keyboard order in step with the files and their footer.
  }
  const warning = body.querySelector('.turn-summary-warn');
  if (commands && warning?.textContent === '⚠ ' + t('changes.commandNotRevertible')) {
    const note = moves.add(el('span', 'look-command', tCount('look.answer.commands', commands)), head, toggle);
    note.title = t('changes.commandNotRevertible');
    moves.set(warning, 'hidden', '');
  } else if (commands) moves.add(el('span', 'look-command', tCount('changes.commandCount', commands)), head, toggle);
  const undo = head.querySelector('button.ts-undo-all');
  moves.listen(card, 'focusout', event => {
    // The confirmation gives the keyboard back before rollback disables its button.
    const from = event.target;
    if (!from.disabled || !from.matches('.ts-undo, .ts-undo-all')) return;
    const anchor = from.closest('.turn-summary-file')?.querySelector('.look-filename') || bar?.querySelector('.look-more');
    anchor?.focus({ preventScroll: true });
  });
  if (undo && !undo.disabled && undo.textContent === t('changes.revertTurn')) {
    const original = undo.textContent, shorter = t('look.answer.undo');
    moves.set(undo, 'title', original);
    undo.textContent = shorter;
    moves.later(() => { if (undo.textContent === shorter) undo.textContent = original; });
  }
  if (!rows.length) return;
  const tray = moves.add(el('div', 'look-files'), body, body.firstChild);
  const counts = new Map();
  const nameOf = row => fileBasename(row.dataset.path);
  for (const row of rows) {
    const key = nameOf(row).toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  if (made.length) {
    const grid = el('div', made.length < 3 ? 'look-made' : 'look-rows');
    tray.append(grid);
    for (const row of made) moves.move(row, grid);
  }
  if (changed.length) {
    const list = el('details', 'look-changes'), title = el('summary');
    title.append(el('strong', '', tCount('look.answer.changed', changed.length)),
      el('span', '', changed.map(nameOf).join(t('common.listSeparator'))), el('span', '', t('changes.viewDiff')));
    list.append(title);
    tray.append(list);
    for (const row of changed) moves.move(row, list);
    moves.listen(list, 'keydown', event => {
      if (!list.open || event.key !== 'Escape' || event.isComposing || popoverAnchor()) return;
      event.preventDefault(); event.stopPropagation(); list.open = false; title.focus({ preventScroll: true });
    });
  }
  for (const row of rows) {
    const name = nameOf(row), path = row.dataset.path;
    const op = row.querySelector('.ts-op'), buttons = row.querySelector('.ts-file-actions');
    const ext = name.match(/^.+\.([^.\\/]{1,10})$/)?.[1];
    if (ext) moves.add(el('span', 'look-ext', ext), row, op).setAttribute('aria-hidden', 'true');
    if (op.classList.contains('unknown')) {
      const was = op.textContent;
      if (was !== t('common.unknown')) { op.textContent = t('tool.artifacts'); moves.later(() => { op.textContent = was; }); }
    }
    const display = counts.get(name.toLowerCase()) > 1 ? row.querySelector('.ts-path').textContent : name;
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
    for (const button of buttons.querySelectorAll('button')) {
      moves.set(button, 'aria-label', button.title + ' · ' + path);
    }
    // Rollback removes some commands. Never bring one back when switching looks.
    for (const button of buttons.querySelectorAll('.ts-diff, [data-mode="select"]')) {
      if (row.closest('.look-changes') && button.matches('.ts-diff')) continue;
      const slot = document.createComment('look');
      button.before(slot);
      details.append(button);
      moves.later(() => { if (button.parentNode === details) slot.replaceWith(button); else slot.remove(); });
    }
    moves.listen(row, 'keydown', event => {
      if (event.key !== 'Escape' || event.isComposing || details.hidden || popoverAnchor()) return;
      event.preventDefault(); event.stopPropagation(); title.click(); title.focus({ preventScroll: true });
    });
  }
}

// Run before measuring the transcript, and once on settlement for a streamed row.
export function presentMessage(row, interrupted = false) {
  if (!box || !row?.matches('.message')) return;
  const main = row.querySelector(':scope > .msg-main');
  if (!main) return;
  const bar = main.querySelector(':scope > .msg-actions, :scope > .turn-summary > .turn-summary-head > .msg-actions');
  if (dressed.get(main)?.bar === bar) return;
  dressed.get(main)?.back();
  const moves = createMoves();
  dressed.set(main, { bar, back: moves.back });
  // The provisional question gets its final commands once the message has been saved.
  // A late response after an interruption can also supply a previously missing bar.
  if (!row.dataset.messageKey && (row.matches('.user') || !bar && !row.dataset.live)) {
    const watcher = new MutationObserver(changes => {
      if (main.isConnected && changes.some(change => [...change.addedNodes].some(node => node.matches?.('.msg-actions')))) presentMessage(row, interrupted);
    });
    watcher.observe(main, { childList: true });
    moves.later(() => watcher.disconnect());
  }
  if (bar) actions(main, bar, moves);
  if (row.matches('.assistant')) {
    processLine(main, moves, interrupted);
    if (!main.querySelector('.state-pending, .state-paused, .msg-error, .error-card')) leadSentence(main, moves);
    const card = main.querySelector(':scope > .turn-summary');
    if (card) presentFiles(card, bar, moves, operations.get(card));
  }
}

// The activity bar owns the clock, waits, folder actions and notices. Move it as a whole.
export function placeActivity(bar, main, snapshot, view) {
  if (!box) return;
  const active = snapshot.turnActive && main?.isConnected;
  const parent = active ? main : document.querySelector('.look-above');
  if (parent && bar.parentNode !== parent) parent.prepend(bar);
  const dot = bar.querySelector('.ta-dot');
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
  const row = [...box.children].findLast(node => node.matches('.message.user, .message.assistant'));
  if (!row?.matches('.assistant:not(.live-turn):not([data-turn-of])')) return false;
  // Earlier prose and steers can precede the final answer. Leave space for the sticky line.
  const main = row.querySelector(':scope > .msg-main');
  const words = main && !main.querySelector('.state-pending, .state-paused, .msg-error, .error-card') && lastWords(main);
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
  for (const row of box.children) {
    if (!row.dataset.turnOf || row.dataset.live || row.querySelector(':scope > .msg-main > .msg-actions')) presentMessage(row);
  }
}

export function furnishAnswers(moves) {
  box = document.getElementById('messages');
  if (!box) return;
  presentTranscript(box);
  // Optimistic questions and steers are appended without going through the history window.
  const observer = new MutationObserver(records => {
    for (const change of records) for (const row of change.addedNodes) if (row.nodeType === 1 && row.matches('.user')) presentMessage(row);
    if (popoverAnchor()?.matches('.look-more') && !popoverAnchor().isConnected) closePopover();
  });
  observer.observe(box, { childList: true });
  moves.later(() => {
    observer.disconnect();
    const bar = box.querySelector('#turnActivityBar');
    if (bar) placeActivity(bar, null, {});
    for (const main of box.querySelectorAll('.msg-main')) { dressed.get(main)?.back(); dressed.delete(main); }
    box = null;
  });
}
