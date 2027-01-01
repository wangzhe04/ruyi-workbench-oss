'use strict';

// One line above the box that knocks for other threads (3.5 面5). It takes the place of the list in the corner (js/prompt-queue.js) and of the small cards (js/quiet-card.js): the same
// things, one seat. The place is 48 px high and always there, so nothing moves when somebody knocks.
//   who    what waits for the person (whoever has less than 30 s left first, then first come, first served), a reminder, what failed, what is done. Of the last two only what
//          happened while this page is open: what is older stands in the list on the left. What stands in front of the person already does not knock
//   count  "等你 3" (4.0): so many wait for the person; behind it stand all of them, each with how long it has waited
//   next   下一件, Ctrl+J: the line goes on to the next one that waits; with the card open the card does. Only one: it is answered
//   away   收起 puts one away. It stays in the list on the left, and it knocks once more when its last 30 seconds begin
// whoKnocks and moreWords: no page, held by unit/knock.test.js.
import { noteOpeners } from './look-fresh.js';
import { closePopover, popover } from './popover.js';
import { t } from './i18n.js';
import { createPressGuard } from './prompt-press.js';
import { cardNews } from './quiet-card.js';
import { rowNews } from './rail-rows.js';
import { stewardAskText, threadShownTitle } from './thread-facts.js';
import { stewardReadableContent } from './steward-chips.js';
import { el, plainMarks } from './util.js';

const SOON = 30000, LAST = 60000, SAID_MS = 2600, FRESH = 5000, ANSWERED = ['question', 'permission'];   // of these two the queue knows more, and it knows them first
const RANK = Object.freeze({ wait: 0, note: 1, fail: 2, done: 3 });

// asks: [{ id, sessionId, name, says, since, until }], what the queue holds. rows: [{ sessionId, name, mark, says, kind, since, news }]; news: it came to this while the page was open.
// cards: [{ key, sessionId, name, kind, says, since }] of js/quiet-card.js. here: the thread one is in. work: the workbench (the steward tells by himself what is done, what stands still
// and what costs too much; a reminder comes in both views).
// → [{ key, mark: wait|note|fail|done, sessionId, name, says, since, left (ms, 0 = no limit), does: answer|go|'', later }]
export function whoKnocks({ asks = [], rows = [], cards = [], here = '', work = true, away = new Set(), now = Date.now() }) {
  const taken = new Set(), out = [];
  // One line for each thread. A reminder is no matter of its thread: it comes also for the one one is in, and two of them are two.
  const add = one => { if (one.sessionId && !one.later) { if (one.sessionId === here || taken.has(one.sessionId)) return; taken.add(one.sessionId); } if (!away.has(one.soon ? one.key + ':soon' : one.key)) out.push(one); };
  for (const ask of asks) { const left = ask.until > 0 ? Math.max(1, ask.until - now) : 0; add({ key: ask.id, mark: 'wait', sessionId: ask.sessionId, name: ask.name, says: ask.says, since: ask.since, until: ask.until, left, soon: left > 0 && left <= SOON, does: 'answer' }); }
  for (const row of rows) if (row.mark === 'wait' && !ANSWERED.includes(row.kind)) add({ key: `wait:${row.sessionId}:${row.says}`, mark: 'wait', sessionId: row.sessionId, name: row.name, says: row.says, since: row.since, left: 0, does: 'go' });
  const failed = new Map(cards.filter(card => card.kind === 'failed').map(card => [card.sessionId, card.says]));
  // "It needs you" reaches the cards before it reaches the queue and the rows. They say it better (an answer on the spot), so the card speaks only when neither of them does.
  const waiting = new Set(rows.filter(row => row.mark === 'wait').map(row => row.sessionId)), spoken = card => card.kind === 'needs_you' && (waiting.has(card.sessionId) || now - card.since < FRESH);
  for (const card of cards) if (card.kind === 'reminder' || work && card.kind !== 'failed' && !spoken(card)) add({ key: card.key, mark: card.kind === 'needs_you' ? 'wait' : 'note', sessionId: card.sessionId, name: card.name, says: card.says, since: card.since, left: 0, does: card.sessionId ? 'go' : '', later: card.kind === 'reminder', card: true });
  if (work) for (const mark of ['fail', 'done']) for (const row of rows) if (row.mark === mark && row.news) add({ key: `${mark}:${row.sessionId}:${row.turn}`, mark, sessionId: row.sessionId, name: row.name, says: mark === 'fail' ? failed.get(row.sessionId) || row.says : row.says, since: row.since, left: 0, does: 'go' });
  return out.sort((a, b) => Number(Boolean(b.soon)) - Number(Boolean(a.soon)) || (a.soon ? a.left - b.left : 0) || RANK[a.mark] - RANK[b.mark] || a.since - b.since);
}
// The number says what it counts: only what waits for the person is counted.
export function moreWords(rest) {
  const waits = rest.filter(one => one.mark === 'wait').length;
  return !rest.length ? null : waits ? ['look.knock.more', waits] : rest.every(one => one.mark === 'done') ? ['look.knock.done', rest.length] : ['look.knock.others', rest.length];
}
export const waitTime = ms => (ms < 60000 ? t('look.ask.seconds', { n: Math.max(0, Math.ceil(ms / 1000)) }) : ms < 5400000 ? t('look.ask.minutes', { n: Math.round(ms / 60000) }) : t('look.knock.hours', { n: Math.round(ms / 3600000) }));
const long = waitTime;

// on(): the new look. place() → where the line stands now, or null. answer(id): the card above the box. open(sessionId). redraw(): paint again.
export function createKnock({ on, place, answer, open, redraw, focusComposer, uncover }) {
  const press = createPressGuard(), away = new Set(), before = new Map(), line = el('div', 'look-knock'), list = el('div', 'look-queue');
  let rows = [], cards = [], actCard = () => {}, said = '', quiet = null, fresh = null, drawn = '', shown = [], first = true, every = [], cursor = '', passed = '', inCard = '';
  line.setAttribute('role', 'status'); list.hidden = true; list.setAttribute('role', 'group');

  // What a model wrote loses the marks of Markdown, here and only here. What is asked for (a file, a command) and what the page says itself stay as they are.
  const askWords = asks => { const text = stewardAskText(asks, t); return asks?.kind === 'permission' ? text : plainMarks(text); };
  // What a thread has come to: known since the page opened, or news.
  rowNews.hear = (all, wordOf) => {
    if (!on()) { first = true; return; }
    rows = all.map(row => {
      const { mark, need, word, activity } = wordOf(row), id = String(row.sessionId), turn = `${mark}:${Math.max(0, Number(row.turnSeq) || 0)}`, was = before.get(id);
      const news = first || was === undefined && !need ? false : was === turn ? Boolean(before.get(id + ' news')) : true; before.set(id, turn); before.set(id + ' news', news);
      return { sessionId: id, origin: String(row.origin || ''), name: threadShownTitle(row, t('session.untitled')), mark: need || mark === 'wait' ? mark : '', kind: String(row.asksYou?.kind || ''), news, turn: Math.max(0, Number(row.turnSeq) || 0), since: Date.parse(row.updatedAt) || 0, began: Date.parse(row.since) || 0,
        state: mark, word, says: mark === 'wait' ? askWords(row.asksYou) : mark === 'done' ? plainMarks(stewardReadableContent(row.lastSay || '')) : activity || '' };
    });
    noteOpeners(rows); if (rows.length) first = false; redraw();   // an empty list is one that has not been read yet
  };
  cardNews.hear = (all, act) => {
    cards = all; actCard = act; if (!on()) return;
    redraw(); if (all.some(card => card.kind === 'needs_you' && Date.now() - card.since < FRESH)) { clearTimeout(fresh); fresh = setTimeout(redraw, FRESH + 100); fresh?.unref?.(); }
  };

  const button = (words, cls, key, run) => { const node = el('button', `look-word ${cls}`.trim(), words); node.type = 'button'; node.dataset.focus = key; press.watch(node, key); node.onclick = event => { if (press.accepts(key, event)) run(node); }; return node; };
  const sign = mark => { const node = el('i', 'rail-mark'); node.dataset.mark = mark === 'note' ? '' : mark; node.setAttribute('aria-hidden', 'true'); return node; };
  const sentence = one => (one.mark === 'done' ? [t('look.knock.isDone'), one.says].filter(Boolean).join(t('look.knock.comma')) : one.mark === 'fail' ? [t('look.knock.failed'), one.says].filter(Boolean).join(t('look.knock.comma')) : one.says || t('look.knock.waits'));
  const act = one => (one.does === 'answer' ? button(t('look.knock.answer'), 'act', 'do:' + one.key, () => { closePopover(); answer(one.key); })
    : one.does === 'go' ? button(t('look.knock.go'), 'act', 'do:' + one.key, () => { closePopover(); if (one.card) actCard(one.key, 'go'); else open(one.sessionId); }) : null);
  const later = one => (one.later ? button(t('quietCard.later'), '', 'later:' + one.key, () => { actCard(one.key, 'later'); }) : null);
  function shut(one) { if (one.card) actCard(one.key, 'close'); else away.add(one.soon ? one.key + ':soon' : one.key); redraw(); focusComposer(); }
  const words = (cls, text) => { const node = el('span', cls, text); node.title = text; return node; };
  // The name gives way before the question does, but seven signs of it stay (a Latin letter is half a sign wide).
  const named = text => { const node = words('look-knock-name', text), wide = [...text].reduce((sum, one) => sum + (one.charCodeAt(0) < 256 ? .5 : 1), .1); node.style.minWidth = `min(100%, ${Math.min(7, wide).toFixed(1)}em)`; return node; };

  function openList(anchor) {
    press.changed();
    popover(anchor, () => { fillList(); return null; }, { layer: { mount: place(), node: list }, onOpen: () => { anchor.setAttribute('aria-expanded', 'true'); list.querySelector('button')?.focus(); }, onClose: () => { anchor.setAttribute('aria-expanded', 'false'); press.changed(); uncover?.(); } });
  }
  function fillList() {
    const active = list.contains(document.activeElement) ? document.activeElement.dataset.focus : '', now = Date.now(); list.replaceChildren(); list.setAttribute('aria-label', t('promptQueue.dock.title'));
    for (const [at, one] of shown.entries()) {
      if (at && one.mark !== 'wait' && shown[at - 1].mark === 'wait') list.append(el('hr'));
      const row = el('div', 'look-queue-row'), when = el('span', 'look-queue-when' + (one.left && one.left <= LAST ? ' is-soon' : ''), one.left ? t('look.knock.left', { time: long(one.left) }) : one.mark === 'wait' && one.since ? t('look.knock.waited', { time: long(Math.max(0, now - one.since)) }) : one.mark === 'done' ? t('look.knock.isDone') : '');
      if (one.left) when.dataset.until = String(one.until);
      const action = act(one) || (one.later ? button(t('look.side.shut'), '', 'shut:' + one.key, () => { closePopover(); shut(one); }) : null);
      row.append(...[sign(one.mark), words('look-queue-name', one.name), words('look-queue-says', one.mark === 'done' ? one.says : sentence(one)), when, later(one), action].filter(Boolean)); list.append(row);
    }
    if (active) (list.querySelector(`[data-focus="${CSS.escape(active)}"]`) || list.querySelector('button'))?.focus({ preventScroll: true });
  }

  // who: what whoKnocks gave. card: the one that stands in the card just now, it does not knock; the row above it has the number of the others (moreButton).
  function paint(who, card = '') {
    const seat = place(); if (!seat) { line.remove(); return; }
    if (line.parentNode !== seat) { if (!list.hidden) closePopover(); seat.append(line); drawn = ''; }
    every = who; inCard = card; shown = who.filter(one => one.key !== card); if (!shown.some(one => one.key === cursor) || shown[0]?.soon && shown[0].key !== passed) cursor = '';   // whoever has only seconds left goes before, unless the person has gone on from there
    const top = card ? null : shown.find(one => one.key === cursor) || shown[0], waits = shown.filter(one => one.mark === 'wait').length, asks = top?.mark === 'wait', count = asks ? null : moreWords(card ? shown : shown.slice(1)), facts = JSON.stringify([said, document.documentElement.lang, card, top?.key, shown.map(one => [one.key, one.name, one.says, one.mark, one.does, one.until, one.left > 0 && one.left <= LAST])]);
    if (facts !== drawn) {
      const active = line.contains(document.activeElement) ? document.activeElement.dataset.focus : ''; drawn = facts; line.replaceChildren(); line.classList.toggle('is-empty', !said && !top); press.changed();
      if (said) line.append(el('span', 'look-knock-says', said));
      else if (top) {
        // Only the last minute is spoken of here; the list says it of all of them. Nobody wants to hear every second.
        const left = top.left && top.left <= LAST ? el('span', 'look-knock-left') : null; if (left) { left.dataset.until = String(top.until); left.setAttribute('aria-hidden', 'true'); }
        line.append(...[sign(top.mark), asks ? waiting(waits) : null, named(top.name), words('look-knock-says', sentence(top)), left, moreButton(count), later(top), act(top), asks && waits > 1 ? nextButton() : null, button(t('look.side.shut'), 'look-knock-shut', 'shut', () => shut(top))].filter(Boolean));
        line.lastChild.title = t(top.card ? 'look.side.shut' : 'look.knock.shutHint');
      }
      if (active) {
        const again = line.querySelector(`[data-focus="${CSS.escape(active)}"]`);
        if (again) again.focus({ preventScroll: true }); else focusComposer();
      }
      if (!list.hidden) { if (shown.length) fillList(); else closePopover(); }
    }
    for (const node of [line, list]) for (const one of node.querySelectorAll('[data-until]')) { const text = t('look.knock.left', { time: long(Number(one.dataset.until) - Date.now()) }); if (one.textContent !== text) one.textContent = text; }
  }
  // How many wait. With others behind it one can open them; alone it is only said.
  function waiting(n) { const words = t('look.knock.waiting', { n }); if (shown.length < 2) return el('span', 'look-knock-count', words); const node = moreButton(['look.knock.waiting', n]); node.classList.add('look-knock-count'); return node; }
  // Leafing does nothing that has to be guarded against a press too much: it takes every one, also right after the line has changed.
  function nextButton() { const node = button(t('look.knock.next'), 'look-knock-next', 'next', () => {}); node.onclick = () => { next(); }; node.append(el('kbd', '', 'Ctrl+J')); node.setAttribute('aria-keyshortcuts', 'Control+J'); return node; }
  // → true: something was done.
  function next() {
    const all = every.filter(one => one.mark === 'wait'); if (!all.length) return false;
    const now = inCard || cursor || all[0].key, from = all.findIndex(one => one.key === now) + 1, others = [...all.slice(from), ...all.slice(0, from)].filter(one => one.key !== now), after = others[0] || all[0], go = one => { closePopover(); if (one.does === 'answer') answer(one.key); else if (one.card) actCard(one.key, 'go'); else open(one.sessionId); };
    // A card is open: the next one that can be answered in its place, else the next one is opened.
    if (inCard) { if (!others.length) return false; go(others.find(one => one.does === 'answer') || after); return true; }
    if (all.length === 1) { go(all[0]); return true; }
    passed = shown[0]?.soon ? shown[0].key : ''; cursor = after.key; redraw(); line.querySelector('.look-word.act')?.focus({ preventScroll: true }); return true;
  }
  function moreButton(count = moreWords(shown)) { if (!count) return null; const node = button(t(count[0], { n: count[1] }), 'look-knock-more', 'more', openList); node.setAttribute('aria-haspopup', 'true'); node.setAttribute('aria-expanded', String(!list.hidden)); return node; }

  return Object.freeze({
    paint, moreButton, next, rows: () => rows,
    // A card without a thread: the person's own reminder, or a word of the steward.
    who: (asks, here, work) => whoKnocks({ asks, rows, cards: cards.map(card => (card.sessionId ? card : { ...card, name: t(card.kind === 'reminder' ? 'look.knock.reminder' : 'shell.lens.steward') })), here, work, away }),
    origin: id => rows.find(row => row.sessionId === id)?.origin || '',
    // What came of an answer that was given for another thread: for a moment, in the same place.
    say(text) { said = text; clearTimeout(quiet); quiet = setTimeout(() => { said = ''; redraw(); }, SAID_MS); quiet?.unref?.(); redraw(); },
    leave() { if (!list.hidden) closePopover(); line.remove(); },
  });
}
