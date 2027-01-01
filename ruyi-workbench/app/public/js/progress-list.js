'use strict';

import { t } from './i18n.js';
import { icon } from './icons.js';
import { spanOf } from './look-time.js';
import { closePopover, popover } from './popover.js';

// What a thread works through, as one list (4.0). The page of today has two strips above the talk for it, the milestones of a task (mission_update) and the
// steps that the model plans (todo_write). Here the head of the thread says how far it is, and the whole list opens from there.
//   progressOf      what the list holds, from what is stored with the thread. No page in here; unit/progress-list.test.js
//   takeProgress    news for a thread whose turn runs in another window and is seen only as snapshots (13d, view=live)
//   furnishProgress the word in the head, the list below it, and the same list under 过程. Only in the new look, put in place by js/look-talk.js
//
// Which steps belong to which milestone. The model does not say. The server notes, when the steps are written, which milestone was in work (02 keepTodos):
//   steps of which one is open   stand under the milestone in work: the first that is neither done nor blocked, else the first that is blocked
//   steps that are all done      stay with the milestone they were written for, so that they do not look like those of the next one
//   steps from before the task   are those of an earlier one: not shown with the milestones of this one, and not counted for it
//   steps written after the task was over   are a list of their own; the task is the past
const OLD_MS = 10 * 60000;
const ALL = (list, state) => list.length > 0 && list.every(one => one.state === state);

// Nobody works on by himself any more. Why, as far as the ledger says it: the turns or the tokens for it are used up, or nothing had moved
// for three turns (06e runMissionDriver). If the last turn failed, its answer says so.
export function missionRest(mission) {
  const { budget = {}, spent = {}, stall = {} } = mission, done = Number(spent.autoTurns) || 0;
  if (done >= budget.maxAutoTurns || budget.maxTokens > 0 && spent.tokens >= budget.maxTokens) return t('mission.paused.budget', { done, max: budget.maxAutoTurns });
  return stall.sameCount >= 3 ? t('mission.paused.stuck', { count: stall.sameCount }) : t('mission.waitingConfirmation');
}

// When the steps were written. Threads from before 4.0 did not note it: then it is the end of the round that wrote them.
const WRITES = /(?:^|__)todo_write$/;
function stepsAt(session) {
  if (session.todosAt) return session.todosAt;
  const wrote = message => message?.role === 'assistant' && Array.isArray(message.toolCalls) && message.toolCalls.some(call => WRITES.test(call?.name) || WRITES.test(call?.input?.name));
  return session.messages?.findLast?.(wrote)?.createdAt || '';
}

// → { items: [{ text (may be empty), state: done|now|blocked|open, note, steps: [{ text, state }] }], done, total, over, at, auto: { n, max }|null, rest }
// over: nothing is left to do in it, or the person has ended the task: the head does not speak of it. at: when it was changed last. rest: it has stopped and waits for the person.
export function progressOf(session, running = false) {
  const mission = session?.mission || null, words = value => String(value || '').trim();
  const wroteAt = session?.todos?.length ? stepsAt(session) : '', known = typeof session?.todosFor === 'string', before = Boolean(wroteAt) && wroteAt < String(mission?.createdAt || '');   // before there was this task
  const steps = (before ? [] : session?.todos || []).filter(Boolean).map(one => ({ text: words(one.text), state: one.status === 'done' ? 'done' : one.status === 'in_progress' ? 'now' : 'open' }));
  const goals = (mission?.milestones || []).filter(Boolean).map(one => ({ id: one.id, text: words(one.desc), state: ['done', 'blocked'].includes(one.status) ? one.status : 'open', note: String(one.evidence || ''), steps: [] }));
  const stopped = mission?.result?.status === 'stopped', ended = stopped || ALL(goals, 'done'), finished = ALL(steps, 'done');
  // Written after the task was over? Once it has its end, that says when it was. Until then: the last milestone was ticked, and the steps are noted for none.
  const endedAt = String(mission?.result?.finishedAt || ''), after = endedAt ? wroteAt > endedAt : known ? !session.todosFor : wroteAt > String(mission?.updatedAt || '');
  const auto = mission?.autoMode === 'until-done' && !ended ? { n: Number(mission.spent?.autoTurns) || 0, max: Number(mission.budget?.maxAutoTurns) || 0 } : null, rest = mission?.autoMode === 'supervised' && !ended && !running;
  const alone = !goals.length || ended && steps.length > 0 && after && (stopped || endedAt || !finished);
  if (alone) {
    const done = steps.filter(one => one.state === 'done').length, past = finished || !steps.length || stopped && !after;
    return { items: steps.map(one => ({ ...one, note: '', steps: [] })), done, total: steps.length, over: !auto && !rest && past, at: steps.length ? wroteAt : String(mission?.updatedAt || ''), auto, rest };
  }
  const open = goals.findIndex(one => one.state === 'open'), now = open >= 0 ? open : goals.findIndex(one => one.state === 'blocked');
  if (now >= 0 && goals[now].state === 'open') goals[now].state = 'now';
  const last = goals.findLastIndex((one, at) => one.state === 'done' && (now < 0 || at < now));
  const home = !steps.length ? -1 : !finished ? (now >= 0 ? now : goals.length - 1) : known ? (session.todosFor ? goals.findIndex(one => one.id === session.todosFor) : ended ? goals.length - 1 : -1) : last >= 0 ? last : now;
  if (home >= 0) goals[home].steps = steps;
  const few = goals.length === 1 && goals[0].steps.length > 0, counted = few ? steps : goals;   // 0 of 1 tells nothing: then the steps are counted
  return { items: goals.map(({ id, ...one }) => one), done: counted.filter(one => one.state === 'done').length, total: counted.length, over: ended,
    at: [String(mission.updatedAt || ''), home >= 0 ? wroteAt : ''].sort().at(-1), auto, rest };
}

export function takeProgress(session, news) {
  if (!session || !news || !Array.isArray(news.todos)) return false;
  const was = JSON.stringify([session.todos, session.todosAt, session.todosFor, session.mission]);
  // A snapshot that was on its way while the page heard of something newer changes nothing.
  const older = (theirs, ours) => !news.messages && String(theirs || '') < String(ours || ''), { mission } = news, old = session.mission, same = Boolean(old && mission) && mission.createdAt === old.createdAt;
  if (!older(news.todosAt, session.todosAt)) { session.todos = news.todos; session.todosAt = news.todosAt; session.todosFor = news.todosFor; }
  // It leaves out what a task came to, in this round and in earlier ones: what is known of it here stays. Of another task nothing does, and a task that began earlier is the past.
  const ends = one => JSON.stringify([one?.status, one?.finishedAt]);
  if (older(mission?.createdAt, old?.createdAt) || (same || !mission) && older(mission?.updatedAt, old?.updatedAt)) { /* as it is */ }
  else session.mission = same && !news.messages ? { ...old, ...mission, result: ends(mission.result) === ends(old.result) ? old.result ?? null : mission.result } : mission || null;
  return was !== JSON.stringify([session.todos, session.todosAt, session.todosFor, session.mission]);
}

/* ═════ the page ═════ */
let show = () => {};
export const paintProgress = () => show();   // the thread, its steps, its milestones or whether it runs have changed

// at: what the thread is at and for how long (js/look-talk.js writes it); the word about the list takes it in, so that there is one thing to press.
export function furnishProgress(moves, { at, stands, overview, name, acts }) {
  const { later, make, add, listen } = moves, doc = at.ownerDocument;
  const count = make('span', 'look-progress-count'), rest = make('span', 'look-rest');
  const word = add(make('button', 'look-word look-progress-btn', { type: 'button', id: 'lookProgressBtn', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', hidden: '' }, rest, make('span', 'look-sep', {}, ' · '), count), stands.parentNode, stands);
  const down = icon('caret', 14); if (down) word.append(down);
  const said = add(make('span', 'look-goals-said', { role: 'status' }), stands.parentNode, stands);

  const title = make('h4', '', { id: 'lookGoalsTitle' }), old = make('small', 'muted'), shut = make('button', 'icon-btn look-goals-shut', { type: 'button' }), list = make('ol', 'look-goals-list', { tabindex: '-1', 'aria-labelledby': 'lookGoalsTitle' });
  const cross = icon('close', 16); shut.append(cross || '×');
  const why = make('span', ''), stop = make('button', 'look-goals-stop', { type: 'button', id: 'lookProgressStop' }), foot = make('div', 'look-goals-foot', {}, why, stop);
  const body = make('div', 'look-goals', {}, make('div', 'look-goals-head', {}, title, old, shut), list, foot);
  const foldTitle = make('b', ''), foldOld = make('small', 'muted'), foldList = make('ol', 'look-goals-list');
  const fold = add(make('details', 'look-goals look-goals-fold', { hidden: '' }, make('summary', '', {}, foldTitle, foldOld), foldList), overview, overview.firstChild);

  let popped = false, owner = '', drawn = '', told = '', saying = 0, coming = '', ran = '';
  const session = () => acts()?.state.currentSession || null;
  const runs = id => Boolean(acts() && (acts().state.streaming || acts().activeTurns.has(id) || acts().sideSnapshot?.()));
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const named = (one, n) => one.text || t('look.progress.unnamed', { n: n + 1 });
  const hush = () => { clearTimeout(saying); coming = ''; };
  // A list that does not fit is a stop of the Tab key: the arrow keys move it then.
  const reach = () => { list.tabIndex = list.scrollHeight > list.clientHeight ? 0 : -1; };

  function row(one, n, running) {
    const mark = { done: 'done', blocked: 'fail', now: running ? 'run' : '' }[one.state] || '';
    const words = make('span', 'look-goal-text', {}, named(one, n));
    const line = make('div', 'look-goal', {}, make('i', 'rail-mark', { 'data-mark': mark, 'aria-hidden': 'true' }), words);
    if (one.state === 'done') words.append(make('span', 'look-goals-said', {}, ' ' + t('rail.word.done')));
    if (one.state === 'blocked') words.append(make('small', '', {}, [t('look.progress.blocked'), one.note].filter(Boolean).join(' · ')));
    else if (one.note) line.title = one.note;
    const item = make('li', `is-${one.state}`, one.state === 'now' ? { 'aria-current': 'step' } : {}, line);
    if (one.steps?.length) item.append(make('ol', '', {}, ...one.steps.map((step, at) => row(step, at, running))));
    return item;
  }

  function open() {
    if (popped) { closePopover(); return; }
    paint();
    popover(word, () => body, { placement: 'bottom-start', onOpen: node => {
      popped = true; word.setAttribute('aria-expanded', 'true');
      node.setAttribute('role', 'dialog'); node.setAttribute('aria-labelledby', 'lookGoalsTitle');
      shut.focus({ preventScroll: true }); reach();
      const now = list.querySelector(':scope ol .is-now') || list.querySelector('.is-now');   // a long list opens where the work is: at the step, or at a milestone without steps
      if (now) list.scrollTop = now.offsetTop - (list.clientHeight - now.offsetHeight) / 2;
    }, onClose: () => { popped = false; word.setAttribute('aria-expanded', 'false'); paint(); } });
  }

  function paint() {
    const talk = session(), id = String(talk?.id || '');
    if (popped && owner !== id) closePopover();
    const waits = at.dataset.mark === 'wait', running = runs(id); ran = id + running; stands.classList.toggle('is-waiting', waits);   // without a list it stays there, in a narrow window as well
    const view = progressOf(talk, running), turns = running && !waits, has = view.items.length > 0 || Boolean(view.auto) || view.rest;
    if (popped && !has) closePopover();
    const all = view.total ? t('look.progress.title', { done: view.done, total: view.total }) : t('look.progress.name');
    // The head: one thing to press with all of it, or only what the thread is at. An open list keeps its word until it is shut.
    const shown = has && (!view.over || popped), held = word.contains(doc.activeElement);
    if (shown !== (at.parentNode === word)) (shown ? word : stands).prepend(at);
    word.hidden = !shown; if (held && !shown) name.focus({ preventScroll: true });
    write(count, view.total ? `${view.done}/${view.total}` : t('look.progress.name')); word.title = t('look.progress.name');
    write(rest, view.rest && !waits ? t('rail.word.wait') : '');
    // Not beside 等你: 停下了. Not beside a list with something open: 做完了, which is only the round; 待验收 is said.
    word.classList.toggle('no-state', Boolean(rest.textContent) || (!view.over && at.textContent.startsWith(t('rail.word.done'))));
    // Told when it has moved, not when another thread is opened; that one may run through all that it did in this turn first, so it is told when it has come to rest.
    const now = view.items.findIndex(one => one.state === 'now'), news = [all, now >= 0 ? named(view.items[now], now) : ''].filter(Boolean).join(' · ');
    if (owner !== id) { hush(); said.textContent = ''; told = has ? all : ''; }
    else if (!has || told === all) hush();
    else if (coming !== news) { hush(); coming = news; saying = setTimeout(() => { if (told) said.textContent = news; told = all; coming = ''; }, 400); }
    owner = id;
    // The list, here and under 过程
    write(title, all); write(foldTitle, all); fold.hidden = !view.items.length;
    const gone = Date.now() - (Date.parse(view.at) || Date.now()), when = gone > OLD_MS ? t('look.progress.old', { time: spanOf(gone, t) }) : '';
    write(old, when); write(foldOld, when);
    const key = JSON.stringify([id, view.items, turns, t('rail.word.done')]);
    if (drawn !== key) { drawn = key; for (const host of [list, foldList]) { const top = host.scrollTop; host.replaceChildren(...view.items.map((one, n) => row(one, n, turns))); host.scrollTop = top; } if (popped) reach(); }
    const inside = foot.contains(doc.activeElement);
    write(why, view.auto ? t(view.auto.n ? 'look.progress.auto' : 'look.progress.autoFirst', view.auto) : view.rest ? missionRest(talk.mission) : '');
    foot.hidden = !view.auto && !view.rest; foot.classList.toggle('is-rest', view.rest); stop.hidden = !view.auto;
    write(stop, t('look.progress.stop')); stop.title = t('mission.stop.title'); shut.title = t('look.side.shut'); shut.setAttribute('aria-label', shut.title);
    if (inside && stop.hidden) shut.focus({ preventScroll: true });
  }

  listen(word, 'click', open); listen(shut, 'click', closePopover);
  // Not `disabled` meanwhile: that would take the keyboard away from it.
  listen(stop, 'click', async () => { if (stop.ariaBusy === 'true') return; stop.ariaBusy = 'true'; try { await acts().stopMission(); } finally { stop.ariaBusy = null; } });
  listen(globalThis, 'i18n:change', paint);
  show = paint;
  const sizes = globalThis.ResizeObserver ? new ResizeObserver(() => { if (popped) reach(); }) : null; sizes?.observe(list);   // a smaller window, a line more below it
  later(() => { sizes?.disconnect(); hush(); show = () => {}; if (popped) closePopover(); });
  // The box asks at every key whether the thread runs (chat-stream-runtime): only a change of that is news here.
  return { paint, runs: () => { const id = String(session()?.id || ''); if (ran !== id + runs(id)) paint(); } };
}
