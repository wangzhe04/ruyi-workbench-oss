'use strict';

import { inPictures, isPlain, modeOfQuestion, optionsOf, questionsOf } from './ask-words.js';
import { getLocale, t } from './i18n.js';
import { orderQueue, promptDeadline } from './prompt-queue.js';
import { ROW_WORDS } from './rail-rows.js';
import { button, el, stewardReadableContent } from './steward-chips.js';
import { threadShownTitle } from './thread-facts.js';

// The visit decides membership and order once. New arrivals knock. A prompt belongs to its intervention,
// even if another question with the same words arrives for that thread.
export function returnGroups(visit, list, rows, now = Date.now()) {
  const live = new Map(list.map(item => [item.id, item])), rail = new Map(rows.map(row => [row.sessionId, row]));
  const pending = (visit.pending || []).filter(row => row.sessionId && row.interventionId).map(row => {
    const item = live.get(row.interventionId);
    return { ...row, id: row.interventionId, requestedAt: Date.parse(row.requestedAt) || item?.requestedAt || now, deadlineAt: promptDeadline(item?.deadlineAt ?? row.deadlineAt, now) };
  });
  const waiting = new Set(pending.map(row => row.sessionId)), failed = [], done = [], running = [];
  const threads = new Map((visit.away?.threads || []).map(row => [row.sessionId, row]));
  for (const row of visit.threads || []) {
    const news = rail.get(row.sessionId)?.mark;
    if (!threads.has(row.sessionId) && (['running', 'dispatching', 'needs_you'].includes(row.state) || news === 'fail' || news === 'done')) threads.set(row.sessionId, row);
  }
  for (const thread of threads.values()) {
    if (waiting.has(thread.sessionId)) continue;
    const one = rail.get(thread.sessionId);
    const row = thread.state === 'done' && one?.word === ROW_WORDS.review ? { ...thread, state: 'review' } : thread;
    const mark = row.state === 'stopped' ? (!row.heldCut && one?.state === 'fail' ? 'fail' : '') :
      row.state === 'needs_you' ? 'wait' : row.state === 'dispatching' || row.state === 'running' ? (one?.state === 'queue' ? 'queue' : 'run') :
      ['review', 'done'].includes(row.state) ? 'done' : null;
    if (mark === null) continue;
    if (mark === 'wait') pending.push({ ...row, id: '', summary: one?.says, requestedAt: Date.parse(row.updatedAt) || now });
    else (mark === 'fail' ? failed : mark === 'run' || mark === 'queue' ? running : done).push({ ...row, mark,
      word: row.state === 'review' ? ROW_WORDS.review : ROW_WORDS[mark || 'stopped'], said: row.said || one?.says });
  }
  return [orderQueue(pending, now), [...failed, ...done], running];
}

const say = (key, params) => t('look.return.' + key, params);
const set = (node, words) => { if (node.textContent !== words) node.textContent = words; };
const nameOf = row => threadShownTitle(row, t('session.untitled'));
const sign = mark => { const node = el('i', 'rail-mark'); node.dataset.mark = mark; node.setAttribute('aria-hidden', 'true'); return node; };
const textOf = (cls, words) => { const span = el('span', cls, words); span.title = words; return span; };
const label = (name, word) => t('rail.rowName', { title: name, word });
const count = n => getLocale() === 'zh-CN' && n <= 10 ? say('numbers').split(' ')[n - 1] : String(n);

function greeting(wait, over, running) {
  const n = mark => over.filter(row => row.mark === mark && row.state !== 'review').length;
  const parts = [[wait, wait === 1 ? 'one' : 'wait'], [n('fail'), 'fail'], [n('done'), 'done']].filter(([k]) => k);
  return [t('stewardShell.chat.greeting') + (getLocale() === 'en-US' ? ' ' : ''), ...(parts.length ? parts.map(([k, key], i) => say(key, { n: count(k) }) + (i < parts.length - 1 ? t('look.knock.comma') : say('end')))
    : [running.length ? say('run', { n: count(running.length) }) : over.length ? '' : say('clear')])];
}

// The same card also owns submission, the draft and the press guard for the short choices.
export function rowChoice(item, cards) {
  if (item.type === 'permission') {
    const w = cards.wordsOf(item);
    const input = item.payload.input || {};
    const quick = w.kind === 'read' && item.payload.toolName === 'Read' && item.payload.tier === 'read' && !item.payload.displayTarget && !w.lost && !w.sent && !cards.extended(item)
      && Object.keys(input).length === 1 && typeof input.file_path === 'string' && /^[^:/\\\x00-\x1f]{1,24}$/.test(input.file_path) && w.notes.length === 1 && w.notes[0] === t('look.ask.looks');
    return { quick, words: w.title, risk: w.lostShort, fold: w.names.length > 1 ? say('list') : t('promptQueue.row.details') };
  }
  const all = questionsOf(item.payload), at = cards.step(item), question = all[at], options = optionsOf(question);
  const plain = isPlain(all), pics = plain && inPictures(question);
  const words = cards.inShort(item);
  const quick = plain && modeOfQuestion(question) === 'single' && options.length <= 2 && options.every(one => !one.image && [...one.label].length <= 8)
    && [...words].length <= 26 && !String(item.payload.context || '').trim();
  return { quick, pics, words, form: !plain, nth: plain && all.length > 1 ? t('look.ask.nth', { n: at + 1, all: all.length }) : '',
    fold: pics ? say('pictures', { n: options.length }) : t('look.knock.answer') };
}

const returnSeat = {};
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
  const away = visit.away;
  const link = (name, words) => {
    const target = document.querySelector(`[data-pocket="${name}"]`);
    if (target) links.append(button('look-word', words, () => target.click()));
  };
  if (away?.nods > 0) link('decisions', say(away.nods === 1 ? 'nod' : 'nods', { n: away.nods }));
  if (away?.upcoming) link('schedule', t('stewardShell.away.upcoming', { count: away.upcoming }));
  details.append(el('summary', '', say('details')), report, ...row.querySelectorAll(':scope > .steward-act-group'));
  details.onkeydown = event => {
    if (event.key !== 'Escape' || !details.open || event.defaultPrevented || event.isComposing) return;
    event.preventDefault(); event.stopPropagation(); details.open = false; details.firstChild.focus();
  };
  row.append(title, box, links, details);
  returnSeat.show({ box, title, visit, open });
}

export function createReturnSeat({ cards, redraw, rows, waitTime, settled, select }) {
  let page, slots = [], over, running;
  const active = () => page?.box.isConnected;
  const open = (row, from) => {
    from.focus({ preventScroll: true });
    select(row.id || '');
    page.open(row.sessionId);
    redraw();
  };
  const visible = slot => {
    if (page.box.closest('[inert]')) return false;
    const r = slot.node.getBoundingClientRect(), box = page.box.closest('.steward-feed').getBoundingClientRect();
    return r.width > 0 && r.bottom > box.top && r.top < box.bottom;
  };
  function addWait(group, row) {
    const name = nameOf(row), node = el('div', 'look-return-wait'), head = el('div', 'look-return-head'), dot = sign('wait');
    const title = button('look-return-name', name, () => open(row, title)), time = el('span', 'look-return-time'), line = el('div', 'look-return-line');
    title.title = name; title.setAttribute('aria-label', label(name, t('rail.word.wait')));
    node.dataset.thread = row.sessionId; node.dataset.id = row.id;
    node.setAttribute('role', 'group'); node.setAttribute('aria-label', name);
    const slot = { node, title, time, line, row, dot };
    const fold = button('look-word', '', () => {
      if (!slot.item || slot.past) { open(row, fold); return; }
      slot.expanded = !slot.expanded; cards.uncover(); redraw();
      if (!slot.expanded) fold.focus({ preventScroll: true });
    });
    slot.fold = fold; head.append(dot, title, time); time.setAttribute('aria-live', 'off');
    line.setAttribute('role', 'status'); node.append(head, line, fold); group.append(node);
    node.onkeydown = event => {
      if (event.key !== 'Escape' || !slot.expanded || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
      event.stopPropagation(); event.preventDefault(); fold.click();
    };
    return slot;
  }

  function mount(list) {
    const { visit, box, title } = page, groups = returnGroups(visit, list, rows());
    [, over, running] = groups;
    box.classList.toggle('few', groups[0].length <= 3);
    for (const [index, group] of groups.entries()) {
      if (!group.length) continue;
      const pile = el('div', 'look-return-group');
      pile.setAttribute('role', 'group'); pile.setAttribute('aria-label', t(['stewardShell.away.waiting', 'stewardShell.away.threads', 'mission.state.running'][index]));
      box.append(pile);
      if (!index) { slots = group.map(row => addWait(pile, row)); continue; }
      for (const row of group) {
        const name = nameOf(row), word = t(row.word);
        const one = button('look-return-one', '', () => open(row, one)), words = row.mark && row.state !== 'review' && stewardReadableContent(row.said || '') || word;
        one.dataset.thread = row.sessionId; one.dataset.mark = row.mark; one.setAttribute('aria-label', label(name, word) + (words === word ? '' : ' ' + words));
        one.append(sign(row.mark), textOf('look-return-name', name), textOf('look-return-line', words));
        if (index === 1) one.append(el('span', 'look-return-go', t('look.knock.go')));
        pile.append(one);
      }
    }
    title.setAttribute('role', 'heading'); title.setAttribute('aria-level', '2');
  }

  function settle(slot, receipt) {
    const { node, title, time, line, fold, dot, row } = slot;
    if (!slot.past) {
      const focus = node.contains(document.activeElement);
      node.style.minHeight = node.getBoundingClientRect().height + 'px';
      slot.past = true; node.classList.remove('compact', 'expanded'); node.classList.add('past'); slot.card?.remove(); slot.card = null;
      dot.dataset.mark = ''; time.remove(); fold.hidden = false; fold.removeAttribute('aria-expanded');
      set(fold, t('look.knock.go')); fold.setAttribute('aria-label', label(nameOf(row), fold.textContent));
      title.setAttribute('aria-label', nameOf(row));
      if (focus) {
        const next = slots.slice(slots.indexOf(slot) + 1).find(one => !one.past) || slots.find(one => !one.past);
        (next && visible(next) ? next.title : title).focus({ preventScroll: true });
      }
    }
    const words = receipt?.said && !receipt.gone ? say('said', { answer: receipt.said }) : t('promptQueue.row.settled');
    set(line, words); line.title = words;
    slot.expanded = false;
  }

  function paint(list) {
    if (!active()) return;
    if (!over) mount(list);
    const live = new Map(list.map(item => [item.id, item]));
    for (const slot of slots) {
      const { node, row, line, time, fold } = slot;
      if (slot.past) continue;
      const candidate = live.get(row.id), item = candidate?.sessionId === row.sessionId ? candidate : null;
      if (!item && (slot.item || row.id && settled(row.id))) { settle(slot); continue; }
      slot.item = item;
      const now = Date.now(), left = (item?.deadlineAt ?? row.deadlineAt) - now, soon = left > 0 && left <= 30000;
      time.classList.toggle('soon', soon);
      set(time, t(soon ? 'look.knock.left' : 'look.knock.waited', { time: waitTime(soon ? left : Math.max(0, now - row.requestedAt)) }));
      const info = item ? rowChoice(item, cards) : { words: row.summary, fold: t('look.knock.go') };
      if (item && slot.expanded == null) slot.expanded = Boolean(info.pics && slots.length <= 3 && slot === slots[0]);
      if (slot.wasQuick && !info.quick && item) slot.expanded = true;
      const compact = info.quick && !slot.expanded;
      slot.wasQuick = compact;
      const words = info.words || t('look.knock.waits'), detail = info.risk || info.nth || '';
      const text = [words, detail].filter(Boolean).join(' ');
      if (line.title !== text) {
        line.title = text; line.replaceChildren(textOf('', words));
        if (detail) line.append(el('span', info.risk ? 'look-return-risk' : 'look-return-time', detail));
      }
      node.classList.toggle('compact', Boolean(compact)); node.classList.toggle('expanded', !!slot.expanded);
      fold.hidden = !!compact;
      set(fold, slot.expanded ? t('look.side.shut') : info.fold);
      fold.setAttribute('aria-label', label(nameOf(row), fold.textContent));
      if (item) fold.setAttribute('aria-expanded', String(!!slot.expanded));
      if (item && (compact || slot.expanded)) {
        const piece = cards.draw(slot.card, item, 'row');
        if (piece !== slot.card) { slot.card = piece; node.append(piece); cards.cut(piece); }
        node.classList.toggle('full-question', !!info.form || line.firstChild.scrollWidth > line.firstChild.clientWidth);
        if (compact) for (const b of piece.querySelectorAll('.look-choice')) {
          if (b.title !== b.textContent) { b.title = b.textContent; b.setAttribute('aria-label', b.title); }
        }
      } else if (slot.card) { slot.card.remove(); slot.card = null; }
    }
    const parts = greeting(slots.filter(s => !s.past).length, over, running);
    if (page.title.textContent !== parts.join('')) {
      const height = page.title.getBoundingClientRect().height;
      if (page.title.childElementCount && height) page.title.style.minHeight = height + 'px';
      page.title.replaceChildren(...parts.map(part => el('span', '', part)));
    }
  }
  returnSeat.show = next => { page = next; slots = []; over = null; if (next) redraw(); };
  return {
    paint,
    answered(item, receipt) {
      if (!active()) return;
      const slot = slots.find(one => one.row.id === item.id && one.row.sessionId === item.sessionId);
      if (slot) settle(slot, receipt);
    },
    visible: () => active() ? slots.filter(slot => !slot.past && visible(slot)) : [],
    cards: () => active() ? slots.flatMap(slot => slot.card ? [slot.card] : []) : [],
  };
}
