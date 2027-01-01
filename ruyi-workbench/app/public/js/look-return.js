'use strict';

import { inPictures, isPlain, modeOfQuestion, optionsOf, questionsOf } from './ask-words.js';
import { getLocale, t } from './i18n.js';
import { clockOf, spanOf } from './look-time.js';
import { orderQueue, promptDeadline } from './prompt-queue.js';
import { ROW_WORDS } from './rail-rows.js';
import { pendingWords, settleAwayRequest } from './steward-away.js';
import { button, el, stewardReadableContent } from './steward-chips.js';
import { threadShownTitle } from './thread-facts.js';
import { plainMarks } from './util.js';

// A held, interrupted turn can appear done on the rail until another turn actually starts.
function currentRail(row, live) {
  if (!live || live.since < Date.parse(row.updatedAt)) return;
  if (!row.heldCut || live.turn > row.turnSeq || ['run', 'queue', 'wait'].includes(live.state)) return live;
}

// The visit decides membership and order. Between visits new arrivals knock. A prompt belongs to its intervention,
// even if another question with the same words arrives for that thread.
export function returnGroups(visit, list, rows, now = Date.now(), receipts = []) {
  const live = new Map(list.map(item => [item.id, item])), rail = new Map(rows.map(row => [row.sessionId, row]));
  const pending = [], included = new Set(receipts.map(row => row.id));
  const answered = new Map(receipts.map(row => [row.sessionId, null])), closed = new Set();   // closed: what the visit says of these threads is about a request that has its receipt
  const add = row => {
    const id = row?.interventionId, item = live.get(id);
    if (receipts.some(one => one.id === id)) closed.add(row.sessionId);
    if (!id || !row.sessionId || included.has(id) || item && item.sessionId !== row.sessionId) return;
    included.add(id);
    pending.push({ ...row, id, requestedAt: Date.parse(row.requestedAt) || item?.requestedAt || now, deadlineAt: promptDeadline(item?.deadlineAt || row.deadlineAt, now) });
  };
  for (const row of visit.pending || []) add(row);
  // The visit and the queue are read separately. Include requests already on screen at first paint.
  for (const { id, sessionId, type, title } of list) add({ interventionId: id, sessionId, type, title: title || rail.get(sessionId)?.name });
  const waiting = new Set(pending.map(row => row.sessionId)), failed = [], done = [], running = [];
  const threads = new Map((visit.away?.threads || []).filter(row => row.state !== 'dispatching').map(row => [row.sessionId, row]));
  for (const row of visit.threads || []) {
    if (row.state === 'dispatching' || threads.has(row.sessionId)) continue;
    const news = rail.get(row.sessionId)?.mark;
    if (answered.has(row.sessionId) || ['running', 'needs_you'].includes(row.state) || news === 'fail' || news === 'done') threads.set(row.sessionId, row);
  }
  for (const one of rows) {
    if (threads.has(one.sessionId) || waiting.has(one.sessionId) || answered.has(one.sessionId)) continue;
    const state = { run: 'running', queue: 'running', wait: 'needs_you', done: 'done', fail: 'stopped' }[one.mark || one.state];
    if (state && (one.mark || state === 'running')) threads.set(one.sessionId, { sessionId: one.sessionId, title: one.name, state });
  }
  for (const thread of threads.values()) {
    if (waiting.has(thread.sessionId)) continue;
    const one = currentRail(thread, rail.get(thread.sessionId));
    const row = thread.state === 'done' && one?.word === ROW_WORDS.review ? { ...thread, state: 'review' } : thread;
    const mark = row.state === 'stopped' ? (!row.heldCut && one?.state === 'fail' ? 'fail' : '') :
      row.state === 'needs_you' ? 'wait' : row.state === 'running' ? (one?.state === 'queue' ? 'queue' : 'run') :
      ['review', 'done'].includes(row.state) ? 'done' : null;
    if (mark === null) continue;
    if (mark === 'wait') {
      if (closed.has(row.sessionId) && one?.state !== 'wait') continue;
      pending.push({ ...row, id: '', summary: one?.says, requestedAt: Date.parse(row.updatedAt) || one?.since || now });
      continue;
    }
    const result = { ...row, mark, word: row.state === 'review' ? ROW_WORDS.review : ROW_WORDS[mark || 'stopped'], said: row.said ? plainMarks(stewardReadableContent(row.said)) : one?.says };   // what the knock says is plain already
    if (answered.has(row.sessionId)) answered.set(row.sessionId, result);
    else (mark === 'fail' || row.state === 'stopped' ? failed : mark === 'run' || mark === 'queue' ? running : done).push(result);
  }
  // A receipt keeps its place and carries the result instead of adding a second row for the thread.
  const kept = receipts.map(row => ({ ...row, outcome: answered.get(row.sessionId) }));
  return [orderQueue(pending, now).concat(kept), failed, running, done];   // what needs a hand first, what is over last
}

const say = (key, params) => t('look.return.' + key, params);
const set = (node, words) => { if (node.textContent !== words) node.textContent = words; };
const nameOf = row => threadShownTitle(row, t('session.untitled'));
const sign = mark => { const node = el('i', 'rail-mark'); node.dataset.mark = mark; node.setAttribute('aria-hidden', 'true'); return node; };
const textOf = (cls, words) => { const span = el('span', cls, words); span.title = words; return span; };
const label = (name, word) => t('rail.rowName', { title: name, word });
const count = n => getLocale() === 'zh-CN' && n <= 10 ? say('numbers').split(' ')[n - 1] : String(n);

function greeting(slots, outcomes, incomplete) {
  const pending = slots.filter(slot => !slot.past), counted = new Set(pending.map(slot => slot.row.sessionId));
  const over = outcomes.slice(), wait = pending.length + outcomes.filter(one => one.mark === 'wait').length;
  // Several requests can belong to one thread. Count its result once, after the last request.
  for (const { past, live, row, awaitingState } of slots) {
    if (!past || counted.has(row.sessionId)) continue;
    if (!live) { if (awaitingState) incomplete = true; continue; }
    counted.add(row.sessionId);
    over.push({ mark: live.state, review: live.word === ROW_WORDS.review });
  }
  const n = mark => over.filter(row => row.mark === mark && !row.review).length;
  const parts = [[wait, wait === 1 ? 'one' : 'wait'], [n('fail'), 'fail'], [n('done'), 'done'], [n('run'), 'run']].filter(([k]) => k);
  return [t('stewardShell.chat.greeting') + (getLocale() === 'en-US' ? ' ' : ''), ...(parts.length ? parts.map(([k, key], i) => say(key, { n: count(k) }) + (i < parts.length - 1 ? t('look.knock.comma') : say('end')))
    : [incomplete || over.length ? '' : say('clear')])];
}

// The same card also owns submission, the draft and the press guard for the short choices.
export function rowChoice(item, cards) {
  if (item.type === 'permission') {
    const w = cards.wordsOf(item);
    const input = item.payload.input || {};
    const quick = w.kind === 'read' && item.payload.toolName === 'Read' && item.payload.tier === 'read' && !item.payload.displayTarget && !w.lost && !w.sent && !cards.extended(item)
      && Object.keys(input).length === 1 && typeof input.file_path === 'string' && /^[^:/\\\x00-\x1f]{1,24}$/.test(input.file_path) && w.notes.length === 1 && w.notes[0] === t('look.ask.looks');
    const batch = w.kind === 'delete' && !w.partial && w.names.length > 1 && !(item.payload.displayTarget?.input || input).recursive;
    const words = batch ? t('look.ask.delete.many', { n: w.names.length }) : w.title;
    return { quick, words, risk: w.lostShort, full: words !== w.title, fold: w.names.length > 1 ? say('list') : t('promptQueue.row.details') };
  }
  const all = questionsOf(item.payload), at = cards.step(item), question = all[at], options = optionsOf(question);
  const plain = isPlain(all), pics = plain && inPictures(question);
  const words = plainMarks(cards.inShort(item));
  const short = plain && modeOfQuestion(question) === 'single' && options.length <= 2 && options.every(one => !one.image && [...one.label].length <= 8)
    && [...words].length <= 26 && !String(item.payload.context || '').trim();
  const ambiguous = short && options.length === 2 && new Set(options.map(one => one.label.trim().replace(/\s+/g, ' '))).size === 1;
  return { quick: short && !ambiguous, ambiguous, pics, words, full: !plain, nth: plain && all.length > 1 ? t('look.ask.nth', { n: at + 1, all: all.length }) : '',
    fold: pics ? say('pictures', { n: options.length }) : t('look.knock.answer') };
}

const returnSeat = {};
export function returnInUse(row) {
  const details = row.querySelector('.look-return-more');
  return !!details && (row.contains(document.activeElement) || details.open ||
    !!row.querySelector('.look-return-wait.expanded, .look-return-wait.past'));
}

function renderLinks(links, away) {
  links.replaceChildren();
  const link = (name, words) => {
    const target = document.querySelector(`[data-pocket="${name}"]`);
    if (!target) return;
    const entry = button('look-word', words, () => target.click());
    entry.dataset.returnTarget = name;
    links.append(entry);
  };
  if (away?.unread?.includes('threads')) links.append(el('span', 'look-return-note', t('stewardShell.away.unread')));
  if (away?.nods > 0) link('decisions', say(away.nods === 1 ? 'nod' : 'nods', { n: away.nods }));
  if (away?.upcoming) link('schedule', t('stewardShell.away.upcoming', { count: away.upcoming }));
}

export function refreshReturn(row, visit, draw) {
  const links = row.querySelector('.look-return-links'), old = row.querySelector('.steward-away');
  const active = document.activeElement, restore = links.contains(active) || old.contains(active);
  const main = row.querySelector('.look-return').contains(active) && active.closest('[data-thread]');
  const confirmed = returnSeat.confirm(visit);
  const report = typeof draw === 'function' ? draw(confirmed) : draw;
  old.replaceWith(report);
  renderLinks(links, visit.away);
  if (main && !main.isConnected) {
    const entries = [...row.querySelectorAll('.look-return-wait, .look-return-one')];
    const same = entries.find(node => main.dataset.id && node.dataset.id === main.dataset.id) ||
      entries.find(node => node.dataset.thread === main.dataset.thread);
    (same?.querySelector('button') || same || row.querySelector('.look-return-more summary')).focus({ preventScroll: true });
  } else if (restore) {
    const target = [...row.querySelectorAll('[data-return-target]')].find(node => node.dataset.returnTarget === active.dataset.returnTarget);
    (target || row.querySelector('.look-return-more summary')).focus({ preventScroll: true });
  }
  return confirmed;
}

export function presentReturn(row, visit, open, on) {
  const old = row.querySelector('.look-return');
  if (old) {
    const details = row.querySelector('.look-return-more');
    details.firstChild.remove(); details.replaceWith(...details.children); old.remove();
    row.querySelector('.look-return-title').remove();
    row.querySelector('.look-return-links').remove();
    returnSeat.show(null);
  }
  if (!on || !returnSeat.show) return;
  const box = el('section', 'look-return'), title = el('div', 'look-return-title');
  const report = row.querySelector('.steward-away'), details = el('details', 'look-return-more');
  const links = el('div', 'look-return-links');
  renderLinks(links, visit.away);
  details.append(el('summary', '', say('details')), report, ...row.querySelectorAll(':scope > .steward-act-group'));
  details.onkeydown = event => {
    if (event.key !== 'Escape' || !details.open || event.defaultPrevented || event.isComposing) return;
    event.preventDefault(); event.stopPropagation(); details.open = false; details.firstChild.focus();
  };
  row.append(title, box, links, details);
  returnSeat.show({ box, title, details, visit, open, piles: [] });
}

export function createReturnSeat({ cards, redraw, rows, waitTime, settled, unavailable, select }) {
  let page, slots = [], outcomes = [], mounted = false, lastRows, snapshot;
  const visits = new WeakMap();
  const active = () => page?.box.isConnected;
  const open = (row, from) => {
    from.focus({ preventScroll: true });
    select(row.id || '');
    page.open(row.sessionId);
    redraw();
  };
  const visible = (forKnock = false) => {
    if (!active() || page.box.closest('[inert]')) return [];
    const box = page.box.closest('.steward-feed').getBoundingClientRect();
    const intersects = node => {
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.bottom > box.top && r.top < box.bottom;
    };
    if (forKnock && !intersects(page.box)) return [];
    return slots.filter(slot => {
      if (slot.past) return false;
      return (forKnock && !slot.soon) || intersects(slot.node);
    });
  };
  function addWait(group, row) {
    const node = el('div', 'look-return-wait'), head = el('div', 'look-return-head'), dot = sign('wait');
    const title = button('look-return-name', '', () => open(row, title)), time = el('span', 'look-return-time'), line = el('div', 'look-return-line');
    node.dataset.thread = row.sessionId; node.dataset.id = row.id;
    node.setAttribute('role', 'group');
    const slot = { node, title, time, line, row, dot };
    const fold = button('look-word', '', () => {
      if (!slot.item || slot.past) { open(row, fold); return; }
      slot.expanded = !slot.expanded; snapshot.folds.set(row.id, slot.expanded); cards.uncover(); redraw();
      if (!slot.expanded) (fold.hidden ? line.firstChild : fold).focus({ preventScroll: true });
    });
    slot.fold = fold; head.append(dot, title, time); time.setAttribute('aria-live', 'off');
    line.setAttribute('role', 'status'); node.append(head, line, fold); group.append(node);
    node.onkeydown = event => {
      if (event.key !== 'Escape' || !slot.expanded || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      event.stopPropagation(); event.preventDefault(); fold.click();
    };
    return slot;
  }

  function addOutcome(group, row) {
    const one = button('look-return-one', '', () => open(row, one));
    one.dataset.thread = row.sessionId;
    group.append(one);
    return { row, node: one };
  }

  function mount(list) {
    const { visit, box, title, piles } = page;
    if (!visits.has(visit)) visits.set(visit, { groups: returnGroups(visit, list, rows()), receipts: new Map(), folds: new Map() });
    snapshot = visits.get(visit);
    const { groups } = snapshot;
    mounted = true;
    box.classList.toggle('few', groups[0].length <= 3);
    for (const [index, group] of groups.entries()) {
      if (!group.length) { piles[index]?.node.remove(); piles[index] = null; continue; }
      if (!piles[index]) {
        const node = el('div', 'look-return-group');
        node.setAttribute('role', 'group'); node.setAttribute('aria-label', t(['stewardShell.away.waiting', 'rail.word.stopped', 'mission.state.running', 'stewardShell.away.threads'][index]));
        box.insertBefore(node, piles.slice(index + 1).find(Boolean)?.node || null);
        piles[index] = { node, entries: [] };
      }
      // Keep existing controls in place and append new decisions in the confirmed order.
      const pile = piles[index], key = row => row.id ? 'request:' + row.id : 'thread:' + row.sessionId;
      const fresh = new Map(group.map(row => [key(row), row]));
      pile.entries = pile.entries.filter(entry => {
        const id = key(entry.row), row = fresh.get(id);
        if (!row || row.sessionId !== entry.row.sessionId) { entry.node.remove(); return false; }
        fresh.delete(id);
        entry.row = row;
        return true;
      });
      for (const row of fresh.values()) pile.entries.push(index ? addOutcome(pile.node, row) : addWait(pile.node, row));
      groups[index] = pile.entries.map(entry => entry.row);
    }
    slots = piles[0]?.entries || [];
    for (const { row, node, title, past } of slots) {
      if (past) continue;
      const name = nameOf(row);
      set(title, name); title.title = name; title.setAttribute('aria-label', label(name, t('rail.word.wait')));
      node.setAttribute('aria-label', name);
    }
    outcomes = piles.slice(1).flatMap(pile => pile?.entries || []);
    title.setAttribute('role', 'heading'); title.setAttribute('aria-level', '2');
  }

  // Keep each thread in its original position when the rail arrives late or a turn ends.
  function updateThreads(all) {
    const rail = new Map(all.map(row => [row.sessionId, row]));
    for (const outcome of outcomes) {
      const { row, node: one } = outcome, live = currentRail(row, rail.get(row.sessionId));
      const current = live?.word;
      const mark = current ? live.state : row.mark, key = current ? live.word : row.word;
      const word = t(key), name = current && live.name || nameOf(row);
      const said = current ? live.says || (mark === row.mark ? row.said : '') : row.said;
      const words = mark === 'done' && key !== ROW_WORDS.review && said ||
        (mark === 'wait' && said) || (current && ['run', 'queue'].includes(mark) && live.says) || word;
      const description = label(name, word) + (words === word ? '' : ' ' + words);
      outcome.mark = mark; outcome.review = key === ROW_WORDS.review; outcome.since = ['run', 'queue'].includes(mark) ? live?.began || 0 : current && live.since || Date.parse(row.updatedAt) || 0;
      if (one.getAttribute('aria-label') === description && one.dataset.mark === mark) continue;
      one.dataset.mark = mark; one.setAttribute('aria-label', description);
      one.replaceChildren(sign(mark), textOf('look-return-name', name), textOf('look-return-line', words), outcome.at = el('span', 'look-return-at'));
      if (mark !== 'run' && mark !== 'queue') one.append(el('span', 'look-return-go', t('look.knock.go')));
    }
    // A line keeps its place when its thread goes on or is over: from then on the group is no longer what it was called.
    for (const [index, marks, name] of [[1, ['fail', ''], 'rail.word.stopped'], [2, ['run', 'queue'], 'mission.state.running']]) {
      const pile = page?.piles[index];
      if (pile) pile.node.setAttribute('aria-label', t(pile.entries.every(one => marks.includes(one.mark || '')) ? name : 'stewardShell.away.threads'));
    }
    for (const slot of slots) {
      const { outcome, sessionId, requestedAt } = slot.row;
      let live = rail.get(sessionId);
      if (!live?.word || live.since < requestedAt) live = null;
      if (outcome && !currentRail(outcome, live)) live = { state: outcome.mark, word: outcome.word };
      if (!live) continue;
      if (!slot.row.id && !slot.past && live.state !== 'wait') settle(slot);
      slot.live = live;
      if (slot.past) slot.dot.dataset.mark = live.state === 'wait' ? '' : live.state;
    }
  }

  // At the end of each line: how long it has been going on, or when it was over.
  function updateTimes(now) {
    for (const { at, mark, since, node } of outcomes) {
      if (!at) continue;
      set(at, !since ? '' : !['run', 'queue'].includes(mark) ? clockOf(since, now) : now - since < 60000 ? '' : spanOf(now - since, t));
      if (node.getAttribute('aria-description') !== at.textContent) node.setAttribute('aria-description', at.textContent);
    }
  }

  function settle(slot, receipt) {
    const { node, title, time, line, fold, dot, row } = slot;
    if (!slot.past) {
      const focus = node.contains(document.activeElement);
      node.style.minHeight = node.getBoundingClientRect().height + 'px';
      // The stream can settle a request before the reply identifies the chosen picture.
      const pictures = slot.card?.querySelector('.look-choices.is-pics');
      if (pictures) {
        for (const choice of pictures.children) { choice.disabled = true; choice.onclick = choice.onpointerdown = null; }
        slot.pictures = pictures;
      }
      slot.past = true; node.classList.remove('compact', 'expanded'); node.classList.add('past'); slot.card?.remove(); slot.card = null;
      dot.dataset.mark = slot.live?.state === 'wait' ? '' : slot.live?.state || ''; time.remove(); fold.hidden = false; fold.removeAttribute('aria-expanded');
      set(fold, t('look.knock.go')); fold.setAttribute('aria-label', label(nameOf(row), fold.textContent));
      title.setAttribute('aria-label', nameOf(row));
      if (row.id) settleAwayRequest(page.details, row.id);
      if (focus) {
        const remaining = visible();
        const next = remaining.find(one => slots.indexOf(one) > slots.indexOf(slot)) || remaining[0];
        (next?.title || title).focus({ preventScroll: true });
      }
    }
    const words = receipt?.unavailable ? say('unavailable') : receipt?.said && !receipt.gone ? say('said', { answer: receipt.said }) : t('promptQueue.row.settled');
    set(line, words); line.title = words;
    const pictures = receipt?.pictures || slot.pictures;
    if (pictures && !receipt?.gone && receipt?.selected?.length) {
      pictures.dataset.gone = '1';
      for (const choice of pictures.children) choice.classList.toggle('taken', receipt.selected.includes(choice.dataset.option));
      node.append(pictures);
      receipt = { ...receipt, pictures };
    }
    slot.awaitingState = receipt?.answered || receipt?.unavailable;
    if (row.id) snapshot.receipts.set(row.id, receipt || {});
    slot.expanded = false;
  }

  // there: the request that stands in the thread beside him. It is answered there; its line here says so much less, and has its answers back when that thread goes.
  function paint(list, there = '') {
    if (!active()) return;
    if (!mounted) mount(list);
    const all = rows();
    if (lastRows !== all) { lastRows = all; updateThreads(all); }
    updateTimes(Date.now());
    const live = new Map(list.map(item => [item.id, item])), deadlines = new Map();
    for (const slot of slots) {
      const { node, row, line, time, fold } = slot;
      if (slot.past) continue;
      if (snapshot.receipts.has(row.id)) { settle(slot, snapshot.receipts.get(row.id)); continue; }
      const candidate = live.get(row.id), item = candidate?.sessionId === row.sessionId ? candidate : null;
      if (!item && (slot.item || row.id && settled(row.id))) { settle(slot, { unavailable: unavailable?.(row.id) }); continue; }
      slot.item = item;
      const now = Date.now(), left = (item?.deadlineAt || row.deadlineAt) - now, soon = left > 0 && left <= 30000;
      if (item && !item.deadlineAt && row.deadlineAt) deadlines.set(item.id, row.deadlineAt);
      slot.soon = soon;
      time.classList.toggle('soon', soon);
      set(time, t(soon ? 'look.knock.left' : 'look.knock.waited', { time: waitTime(soon ? left : Math.max(0, now - row.requestedAt)) }));
      const info = item ? rowChoice(item, cards) : { words: pendingWords(row), fold: t('look.knock.go') };
      if (item && slot.expanded == null) slot.expanded = snapshot.folds.get(row.id) ?? Boolean(info.ambiguous || info.pics && slots.length <= 3 && slot === slots[0]);
      if (slot.compact && !info.quick && item) slot.expanded = true;
      const once = Boolean(item) && item.id === there, compact = info.quick && !slot.expanded && !once;
      const words = info.words || t('look.knock.waits'), detail = info.risk || info.nth || '';
      const text = [words, detail].filter(Boolean).join(' ');
      if (line.title !== text || slot.compact !== compact) {
        slot.compact = compact;
        const summary = compact ? button('look-return-expand', words, () => { fold.click(); fold.focus({ preventScroll: true }); }) : textOf('', words);
        if (compact) {
          summary.title = t('promptQueue.row.details');
          summary.setAttribute('aria-expanded', 'false');
          summary.setAttribute('aria-label', label(words, summary.title));
        }
        line.title = text; line.replaceChildren(summary);
        if (detail) line.append(el('span', info.risk ? 'look-return-risk' : 'look-return-time', detail));
      }
      node.classList.toggle('compact', Boolean(compact)); node.classList.toggle('expanded', !!slot.expanded && !once);
      fold.hidden = !!compact || once;
      set(fold, slot.expanded ? t('look.side.shut') : info.fold);
      fold.setAttribute('aria-label', label(nameOf(row), fold.textContent));
      if (item) fold.setAttribute('aria-expanded', String(!!slot.expanded));
      if (item && !once && (compact || slot.expanded)) {
        const piece = cards.draw(slot.card, item, 'row');
        if (piece !== slot.card) { slot.card = piece; node.append(piece); cards.cut(piece); }
        node.classList.toggle('full-question', !!info.full);
        if (compact) for (const b of piece.querySelectorAll('.look-choice')) {
          if (b.title !== b.textContent) { b.title = b.textContent; b.setAttribute('aria-label', b.title); }
        }
      } else if (slot.card) { if (slot.card.contains(document.activeElement)) slot.title.focus({ preventScroll: true }); slot.card.remove(); slot.card = null; }
    }
    // A later request knocks outside this report. Don't say everything is clear while it waits.
    const parts = greeting(slots, outcomes, list.length || all.some(row => row.mark === 'wait') || page.visit.away?.unread?.includes('threads'));
    if (page.title.textContent !== parts.join('')) {
      const height = page.title.getBoundingClientRect().height;
      if (page.title.childElementCount && height) page.title.style.minHeight = height + 'px';
      page.title.replaceChildren(...parts.map(part => el('span', '', part)));
    }
    return deadlines;
  }
  returnSeat.show = next => { page = next; slots = []; outcomes = []; mounted = false; lastRows = null; if (next) redraw(); };
  returnSeat.confirm = visit => {
    if (mounted) {
      // Confirmation can move a reused control without redrawing its card.
      if (slots.some(s => s.card)) cards.uncover();
      const keep = slots.filter(s => s.row.id && s.item && !s.past).map(s => s.row);
      const past = slots.filter(s => s.row.id && s.past).map(s => s.row);
      visits.set(visit, { ...snapshot, groups: returnGroups(visit, keep, rows(), Date.now(), past) });
      mounted = false; lastRows = null;
    }
    page.visit = visit;
    redraw();
    if (!mounted) return visit;
    const confirmed = { ...visit, pending: slots.filter(s => s.row.id && !s.past).map(s => s.row) };
    visits.set(confirmed, snapshot);
    return confirmed;
  };
  return {
    paint,
    answered(item, receipt) {
      if (!active()) return;
      const slot = slots.find(one => one.row.id === item.id && one.row.sessionId === item.sessionId);
      if (slot) settle(slot, { ...receipt, answered: !receipt?.gone });
    },
    visible,
    reported: () => active() ? slots.filter(s => s.row.id && !s.past && !s.item).map(s => s.row.id) : [],
    cards: () => active() ? slots.flatMap(slot => slot.card ? [slot.card] : []) : [],
  };
}
