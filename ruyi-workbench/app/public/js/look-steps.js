'use strict';

import { t } from './i18n.js';
import { el, fileBasename } from './util.js';
import { icon } from './icons.js';
import { apiErrorSentence, humanizeEmbeddedPayload } from './api-error-i18n.js';
import { privacyFailure, unnamedPrivacyFailure } from './privacy-failure.js';

// What was done, as one flat list, in the new look: in the answer below 「做了 17 步」 (js/look-answers.js) and at the right under 过程
// (js/look-side.js). A press on a row opens what the step was given and what came back; a step that failed says why in its row.
// What is opened is the card of the step. It is only drawn, or taken out of its fold, when somebody asks for it.

// What tells two steps of one kind apart, in one line: the file, else what it was told to do, else the folder.
const inWords = input => String([input?.description, input?.command, input?.query, input?.pattern, input?.url].find(one => typeof one === 'string' && one.trim()) || '').trim().split('\n')[0].slice(0, 200);
const nameOf = path => fileBasename(path || '').replace(/^\.$/, '');   // 「.」 is the folder of the thread: nobody needs to be told
export const aboutStep = input => nameOf(input?.path || input?.file_path) || inWords(input) || nameOf(input?.root || input?.cwd);

const LONG = 20000, MAX_WHY = 240;
const REASONS = ['error', 'message', 'reason', 'stderr', 'text', 'content', 'output', 'stdout'];
const PRELUDE = /^(?:#<|<Objs)/, TRACE = /^Traceback \(most recent/;   // what PowerShell and Python say before the sentence
const words = value => typeof value === 'string' && value.trim() !== '';
// Why a step failed, in one line, out of its result: a text, a list of texts, or an object with the reason in one of a few fields. What the protection of private
// things has stopped gets its sentence: the card does not show what was in it, and neither does the row.
export function whyFailed(result) {
  let at = result;
  for (let deep = 0; deep < 8 && at; deep++) {
    const kept = privacyFailure(at) || unnamedPrivacyFailure(at); if (kept) return t(kept.key);
    if (Array.isArray(at)) at = at.find(one => words(one) || words(one?.text));
    else if (typeof at === 'object') {
      const code = [at.code, at.error?.code, at.error].find(words);
      const said = code && apiErrorSentence({ code, params: at.params || at.error?.params }, t);
      if (said) { at = said; break; }
      const field = REASONS.find(name => words(at[name]) || at[name] && typeof at[name] === 'object');
      at = field && at[field];
    } else if (typeof at === 'string' && /^\s*[{[]/.test(at)) {
      try { at = JSON.parse(at); } catch { at = /"(?:error|message)"\s*:\s*"((?:[^"\\\n]|\\.)+)/.exec(at.slice(0, LONG))?.[1] || at; break; }
    } else break;
  }
  if (typeof at !== 'string') return '';
  const text = at.slice(0, LONG).replaceAll(/\u001b\[[0-9;]*[A-Za-z]/g, '').trim();
  const lines = (/^HTTP \d/.test(text) ? humanizeEmbeddedPayload(text) : text).split('\n').map(line => line.trim()).filter(Boolean);
  const signs = Array.from((TRACE.test(lines[0]) ? lines.at(-1) : lines.find(line => !PRELUDE.test(line))) || '');
  return signs.slice(0, MAX_WHY).join('') + (signs.length > MAX_WHY ? '…' : '');
}

// What is planned and how far it is stands beside the name of the thread (progress-list.js). Among the steps it is one quiet line, 「进度 1/4」, however
// many calls in a row it took, and no step of the work. A call that failed is a step like any other.
// calls: those of one line that are done. goals: { done, total } of the milestones after them; null: the turn works on a task, and nobody has kept what they were then; undefined: no task,
// then what is planned is counted.
const plannedIn = call => { const input = /tool_invoke_/.test(call?.name) ? call.input?.arguments : call?.input, items = input?.items || input?.todos; return Array.isArray(items) ? items.filter(Boolean) : null; };
export function planLine(calls, goals) {
  const items = plannedIn(calls.findLast(plannedIn)) || [], are = words => items.filter(one => words.test(String(one.status || '')));
  const count = goals || (goals === undefined && items.length ? { done: are(/^(?:done|completed?|finished)$/i).length, total: items.length } : null), [now] = are(/^(?:in[_ -]?progress|doing|active)$/i);
  return { verb: count ? t('look.progress.title', count) : t('look.progress.name'), about: String(now?.text || now?.content || now?.title || '').slice(0, 200) };
}
// step.plan: which of the two tools it was (js/turn-activity.js tellsPlan), if it did not fail.
export function quietPlans(steps, goals = null) {
  const task = Boolean(goals?.total), last = task && (steps.findLast(step => step.plan === 'mission_update') || steps.findLast(step => step.plan)), rows = [];
  for (const step of steps) {
    if (!step.plan) rows.push(step);
    else if (rows.at(-1)?.plans) rows.at(-1).plans.push(step);
    else rows.push({ plans: [step] });
  }
  return rows.map(row => {
    if (!row.plans) return row;
    const { plans } = row, able = plans.filter(step => step.cards);
    return { key: 'plan ' + plans[0].key, state: 'quiet', ...planLine(plans.filter(step => step.state !== 'running').map(step => step.call), !task ? undefined : plans.includes(last) ? goals : null), nodes: plans.flatMap(step => step.nodes || []), open: able.some(step => step.open),
      signature: plans.map(step => step.signature).join(), cards: able.length ? () => able.flatMap(step => step.cards()) : null, settled: cards => able.forEach((step, i) => step.settled?.([cards[i]])) };
  });
}

// A very long text in a small box is laid out as a whole, and the page waits for that. Its beginning is enough until somebody asks for the rest.
// One field of a result is a box of its own; if it has many lines it has a button of its own.
const asked = new WeakSet();
function shorten(card, later) {
  for (const pre of card.querySelectorAll('pre, .tc-res-text')) {
    const whole = pre.textContent;
    if (whole.length <= LONG || asked.has(pre) || pre.firstElementChild || pre.nextElementSibling?.matches('.tc-res-more')) continue;
    const before = pre.copyText, more = el('button', 'tc-res-more', t('chat.expandAll'));
    const rest = () => { if (!more.parentNode) return; more.remove(); pre.textContent = whole; pre.copyText = before; };
    pre.copyText = () => (before ? before() : whole);
    pre.textContent = whole.slice(0, LONG) + '\n…';
    more.type = 'button'; more.onclick = () => { rest(); asked.add(pre); };
    (pre.closest('.tc-pre-wrap') || pre).after(more);
    later(rest);
  }
}

// Taking a node to another place ends what the person has there: the keyboard, the words that are marked, how far a box has been scrolled.
function undisturbed(node, work) {
  const active = node.contains(document.activeElement) ? document.activeElement : null, now = document.getSelection?.();
  const { anchorNode, anchorOffset, focusNode, focusOffset } = now || {};
  const marked = now?.rangeCount && !now.isCollapsed && node.contains(anchorNode) && node.contains(focusNode);
  const down = [...node.querySelectorAll('pre, .tc-res-text, .think-body')].filter(box => box.scrollTop).map(box => [box, box.scrollTop]);
  work();
  for (const [box, top] of down) box.scrollTop = top;
  if (marked) now.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
  if (active && active !== document.activeElement) active.focus({ preventScroll: true });
}

// The same for a card that another one takes the place of, when the step has come to its end: what is marked, held or scrolled in the one is so in the other.
function handOver(old, fresh) {
  const spots = cards => cards.flatMap(card => [...card.querySelectorAll('pre, .copy-code')]), from = spots(old), to = spots(fresh), down = from.map(box => box.scrollTop);
  const now = document.getSelection?.(), held = from.indexOf(document.activeElement), { anchorOffset, focusOffset } = now || {};
  const marked = now?.rangeCount && !now.isCollapsed && now.anchorNode === now.focusNode ? from.findIndex(box => box.firstChild && box.firstChild === now.anchorNode) : -1, said = from[marked]?.textContent;
  from.forEach((box, i) => { if (asked.has(box) && to[i]?.textContent === box.textContent) asked.add(to[i]); });   // all of it was asked for
  return () => {
    to.forEach((box, i) => { if (down[i]) box.scrollTop = down[i]; });
    if (marked >= 0 && to[marked]?.textContent === said) now.setBaseAndExtent(to[marked].firstChild, anchorOffset, to[marked].firstChild, focusOffset);
    to[held]?.focus({ preventScroll: true });
  };
}

const STATES = Object.freeze({ error: ['fail', 'audit.bit.failed'], cancelled: ['', 'narrative.status.cancelled'], running: ['run', 'rail.group.running'], quiet: [''] });
let serial = 0;

// step: { key, verb, about, title, state, said, why, cards, signature, open, settled }
//   said       what the state is called, where the usual word does not fit. why: for a step that failed
//   cards()    the `details` that show all of it; null: there is no more to say. When `signature` differs, they are asked for again
//   open       it is open from the beginning
//   settled(cards)  its cards stand there, and how it went is known
//   remark     words that were said on the way: they are shown whole
function createRow({ later, move }) {
  const node = el('li'), head = el('button', 'look-step');
  let step, drawn = '', cards = null, made;
  node.id = 'look-step-' + ++serial;
  head.type = 'button';
  node.append(head);
  const isOpen = () => head.getAttribute('aria-expanded') === 'true';
  function fill() {
    if (cards && made === step.signature) return;
    const fresh = step.cards(), gone = (cards || []).filter(old => !fresh.includes(old)), give = gone.length ? handOver(gone, fresh) : null;
    made = step.signature;
    for (const old of gone) old.remove();
    cards = fresh;
    for (const card of cards) {
      if (card.parentNode !== node) undisturbed(card, () => move(card, node));
      shorten(card, later);
      card.open = true;
      // The heading of this part is not to be seen here, so it cannot stay shut.
      const inner = card.querySelector('.tc-detail'); if (inner && !inner.open) { inner.open = true; later(() => { inner.open = false; }); }
    }
    give?.();
  }
  function show(on) {
    if (!step.cards) return;
    if (on) { fill(); step.settled?.(cards); }
    head.setAttribute('aria-expanded', String(on));
    for (const card of cards || []) card.open = on;
  }
  head.onclick = () => show(!isOpen());
  function update(next) {
    step = next;
    const { verb, about = '', title = about, state, why = '' } = step;
    const [mark, word] = STATES[state] || ['done'], said = step.said || (word ? t(word) : '');
    const now = JSON.stringify([verb, about, title, state, said, why, Boolean(step.cards)]);
    if (now !== drawn) {
      drawn = now;
      const part = (tag, cls, text, tip = '') => { const one = el(tag, cls, text); if (tip) one.title = tip; head.append(' ', one); };
      const sign = el('i', 'rail-mark');
      sign.dataset.mark = mark; sign.setAttribute('aria-hidden', 'true');
      head.replaceChildren(sign, el('b', '', verb));
      if (about) part('span', '', about, title);
      if (said) part('small', mark === 'fail' ? 'is-lost' : '', said);
      if (step.cards) head.append(icon('caret', 12));
      if (why) part('em', '', why, why);
      node.classList.toggle('is-running', state === 'running'); node.classList.toggle('is-quiet', state === 'quiet'); node.classList.toggle('is-remark', step.remark === true);
      head.disabled = !step.cards;
      if (step.cards) { head.setAttribute('aria-controls', node.id); head.setAttribute('aria-expanded', String(isOpen())); }
    }
    if (isOpen() && step.cards) fill();
    if (cards && made === step.signature) step.settled?.(cards);   // those of a row that is shut can be older
  }
  return { node, head, update, show, isOpen };
}

// The list keeps its rows: what is open in one stays open, and the keyboard stays where it is, while the others come and change.
// move(card, row): puts a card there. later(step): what gives back what was changed in a card, for whoever takes the card back.
export function createStepList({ later = () => {}, move = (card, row) => row.append(card) } = {}) {
  const node = el('ol', 'look-steps'), rows = new Map();
  function paint(steps) {
    const gone = new Map(rows), used = new Map();
    let at = node.firstChild;
    for (const step of steps) {
      // Some services give every round the same numbers.
      const times = used.get(step.key) || 0, key = times ? `${step.key} (${times})` : step.key, known = rows.get(key), row = known || createRow({ later, move });
      used.set(step.key, times + 1); rows.set(key, row); gone.delete(key);
      row.update(step);
      if (!known && step.open) row.show(true);
      if (row.node === at) at = at.nextSibling; else node.insertBefore(row.node, at);
    }
    for (const [key, row] of gone) { row.node.remove(); rows.delete(key); }
  }
  // Escape shuts the step that the keyboard is in. → whether one was open.
  function escape(target) {
    const row = [...rows.values()].find(one => one.isOpen() && one.node.contains(target));
    if (!row) return false;
    row.show(false); row.head.focus({ preventScroll: true });
    return true;
  }
  return { node, paint, escape, row: key => rows.get(key) };
}
