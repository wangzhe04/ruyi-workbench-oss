'use strict';

import { t, tCount, getLocale } from './i18n.js';
import { aboutStep, createStepList, quietPlans, whyFailed } from './look-steps.js';
import { countSide, resultBook, sideFiles } from './look-results.js';
import { tellsPlan } from './turn-activity.js';
import { putChildren } from './turn-row.js';
import { bindDisclosureSource } from './disclosure-source.js';

// What a step was given and what came back, as a number: the same one for the same content, without writing a large one out at every look. Only what was there
// at the last look (begun with a new `seen`) is kept.
const asText = new WeakMap(); let before = new Map(), seen = before, numbers = 0;
function numberOf(value) {
  if (value && typeof value === 'object') { if (!asText.has(value)) asText.set(value, JSON.stringify(value)); value = asText.get(value); }
  if (typeof value !== 'string') return String(value);
  const number = seen.get(value) ?? before.get(value) ?? ++numbers; seen.set(value, number); return number;
}
// A copy asks the program for what is stored (js/disclosure-source.js), so a card has to know where its words come from, as it does in the answer.
function sourceOf(session, message) {
  let snapshot;
  return call => ({ sessionId: session.id, messageIndex: session.messages.indexOf(message), messageIdentity: { id: message.id || '', role: message.role, createdAt: message.createdAt || '', turnSeq: message.turnSeq ?? null },
    messageSnapshot: snapshot ??= JSON.stringify(message), toolIndex: message.toolCalls.indexOf(call), toolId: call.id, toolName: call.name });
}
const textOf = value => (value === null ? '' : typeof value === 'string' ? value : JSON.stringify(value, null, 2));   // as the card writes it

// How long a thread has to be at rest before its results are counted: the end of a turn changes the talk twice, and who pages through threads does not wait for each.
const REST_MS = 700;

// Count actual calls, including failures. Segments and toolCalls describe the same calls. → [step, call] of each
function callsOf(message) {
  const calls = Array.isArray(message?.toolCalls) ? message.toolCalls.filter(Boolean) : [];
  const byId = new Map(calls.filter(call => call.id).map(call => [call.id, call]));
  const tools = Array.isArray(message?.segments) ? message.segments.filter(step => step?.type === 'tool') : [];
  const used = new Set(tools.map(step => step.toolCallId).filter(Boolean));
  return [...tools, ...calls.filter(call => !used.has(call.id))].map(step => {
    const call = byId.get(step.toolCallId) || step;
    const status = step.status || call.status || '';
    return [{ name: step.name || call.name, file: aboutStep(call.input),
      status: call.isError && status !== 'cancelled' ? 'error' : status }, call];
  });
}
export const sideSteps = message => callsOf(message).map(([step]) => step);

function course(session, turn, snapshot) {
  const live = turn?.live;
  const tail = !turn && !snapshot && session?.messages?.findLast(msg => msg?.role === 'assistant' || msg?.role === 'user');
  const last = tail?.role === 'assistant' ? tail : null;
  const running = Boolean(turn || snapshot);
  // Live cards also cover calls without a trace id. A following window can have just the server snapshot.
  const message = !running ? last : snapshot || (live?.steps?.all?.length
    ? { toolCalls: live.steps.all.map(({ tc, status, card }) => ({ ...tc, ...card?.call, status })) }
    : { segments: Array.from(live?.folds?.values() || []).flatMap(fold => fold.snapshot()) });
  const helpers = live?.helpers?.size ? Array.from(live.helpers.values(), card => card.facts)
    : Array.isArray(message?.segments) ? message.segments.filter(step => step?.type === 'subagent') : [];
  // What its work on a task came to: a running turn has it with its cards.
  const task = live?.semanticData ? [...live.semanticData.values()].findLast(one => one.type === 'mission') : message?.segments?.findLast?.(one => one?.type === 'mission');
  const durationMs = running ? (turn?.startedAt ? Date.now() - turn.startedAt : null) : last?.spent?.durationMs ?? last?.usage?.durationMs;
  return { stored: last?.toolCalls && !running ? last : null, calls: callsOf(message), goals: task ? { done: Number(task.completed) || 0, total: Number(task.total) || 0 } : null, helpers, running, durationMs, truncated: Boolean(snapshot?.truncated || turn?.shortened) };
}

function helperSummary(helpers) {
  if (!helpers.length) return '';
  const states = new Map();
  for (const { status } of helpers) states.set(status, (states.get(status) || 0) + 1);
  const names = { running: 'rail.group.running', done: 'bgTray.helper.done', error: 'audit.bit.failed',
    cancelled: 'narrative.status.cancelled', rejected: 'narrative.status.rejected', background: 'narrative.status.background' };
  return [...states].map(([status, count]) => t('look.side.helperStatus', {
    count, state: Object.hasOwn(names, status) ? t(names[status]) : '',
  }).trim()).join(' · ');
}

export function furnishSide(moves, { pane, session, open, half, acts, paint }) {
  const { make, add, move, listen, later, set } = moves, doc = pane.ownerDocument;
  const button = (key, run) => {
    const node = make('button', 'look-word', { type: 'button' }, acts() ? t(key) : '');
    node.onclick = run;
    return node;
  };
  const anchor = which => doc.getElementById(which === 'result' ? 'lookResultBtn' : 'lookProcessBtn');
  const origin = () => anchor(half()).getClientRects().length ? anchor(half()) : doc.getElementById('threadNameBtn');
  const tabs = pane.querySelector('.tool-tabs'), tabOf = name => tabs?.querySelector('[data-tab="' + name + '"]');
  const detail = tab => { acts().switchTab(tab); (half() === 'process' && tabOf(tab) || back).focus({ preventScroll: true }); };
  const history = make('div', 'look-course'), facts = make('div', 'look-facts');
  const overview = add(make('div', 'look-overview', {}, history, facts), pane, tabs ? tabs.nextSibling : pane.firstChild);
  const back = add(button('look.side.back', () => {
    const which = half(), tab = back.dataset.page;
    show(which, opener);
    (which === 'process' && facts.querySelector('[data-page="' + tab + '"]') || book.host.querySelector('.look-side-more') || anchor(which)).focus();
  }), pane, pane.firstChild);
  back.classList.add('look-back');
  /* 过程 has tabs: the steps, then the pages of the tool pane in their order here. The workflows open from the steps and have a tab only while they are open. */
  const first = make('button', 'look-steps-tab', { type: 'button', role: 'tab', 'data-i18n': 'look.side.steps' }, acts() ? t('look.side.steps') : '');
  const inSight = () => [...tabs.querySelectorAll('button')].filter(node => node.getClientRects().length);
  const select = () => {
    for (const tab of tabs?.querySelectorAll('button') || []) {
      const on = tab === first ? pane.dataset.sideView === 'process' : pane.dataset.sideView === 'tool' && tab.classList.contains('active');
      tab.setAttribute('aria-selected', String(on)); tab.tabIndex = on ? 0 : -1;
    }
  };
  { const about = doc.getElementById('auditIntro'); if (about) move(about, about.parentNode); }   // the list first, then what is in it and what is not
  if (tabs) {
    add(first, tabs, tabs.firstChild);
    for (const name of ['files', 'audit', 'usage', 'memory', 'agent-runs']) if (tabOf(name)) move(tabOf(name), tabs);
    listen(tabs, 'click', event => { if (first.contains(event.target)) { event.stopImmediatePropagation(); show('process', opener || anchor('process')); } }, true);
    listen(tabs, 'keydown', event => {
      const all = inSight(), at = all.indexOf(doc.activeElement), to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[event.key];
      if (to === undefined || at < 0) return;
      event.preventDefault(); const next = all[(to + all.length) % all.length]; next.click(); next.focus();
    });
    later(() => { for (const tab of tabs.querySelectorAll('button')) { tab.removeAttribute('tabindex'); tab.setAttribute('aria-selected', String(tab.classList.contains('active'))); } });
  }
  let mode = '', shown = '', owner, language, number, due = true, counting, timer, signature, opener, elapsed, helpers = '', latest, cwd;
  const book = resultBook({ make, button, acts, session, detail, count: n => { number = n; due = false; counted.delete(owner); paint(); } });   // the list has read it anew (a file was taken back): what was known before is out of date
  const counted = new Map();   // the number of every thread that was counted, and what it looked like then: opening it again asks nothing
  add(book.host, pane, overview);
  set(pane, 'aria-labelledby', 'lookProcessBtn');
  later(() => { clearInterval(timer); clearTimeout(counting); book.destroy(); delete pane.dataset.sideView; });
  const live = () => acts()?.activeTurns.get(session()?.id);
  let wasRunning = false, list = null, listed, from = null;
  function rowOf({ name, file, status: was }, call, i, running, source) {
    const status = !running && was === 'running' ? 'cancelled' : was, own = acts(), lost = status !== 'error' && call.result?.quality_gate === 'fail';   // lost: it ran, and what it made is not good
    // A card that is to say nothing of how it went asks for no status: the card of a stored step finds that out from its result.
    const card = () => [own.toolCard({ ...call, name, isError: status === 'error', ...(call.result === undefined ? { status: status || 'done' } : { status: undefined }) }).d];
    return { key: call.id ? 'id ' + call.id : `${i} ${name} ${file}`, verb: own.humanizeToolName(name), about: file, title: call.input?.path || call.input?.file_path || file, state: lost ? 'error' : status || 'done', said: lost ? t('hl.qualityFail') : '',
      why: status === 'error' ? whyFailed(call.result) : '', cards: own.toolCard ? card : null, signature: [status, call.inputPreview, numberOf(call.input), numberOf(call.result)].join(' '),
      settled: source ? ([node]) => {
        const [input, result] = node.querySelectorAll('.tc-detail > .tc-pre-wrap > pre'), where = source(call);
        if (where.toolIndex < 0) return;
        if (input && call.input !== undefined) bindDisclosureSource(input, { ...where, slot: 'tool-input' }, textOf(call.input));
        if (result && call.result !== undefined) bindDisclosureSource(result, { ...where, slot: 'tool-result' }, textOf(call.result));
      } : undefined,
      call: { ...call, name }, plan: ['error', 'cancelled'].includes(status) ? '' : tellsPlan({ ...call, name }) };
  }
  function steps(updateLinks = false) {
    const turn = live();
    const { stored, calls, goals, helpers: crew, running, durationMs, truncated } = course(session(), turn, !turn && acts().sideSnapshot?.());
    wasRunning = running;
    const note = helperSummary(crew);
    if (updateLinks || note !== helpers) { helpers = note; links(); }
    const seconds = Number.isFinite(durationMs) && durationMs >= 0 ? Math.floor(durationMs / 1000) : null;
    const meta = [];
    if (seconds !== null) meta.push(seconds < 60 ? t('look.side.seconds', { seconds })
      : t('look.side.time', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 }));
    before = seen; seen = new Map();
    const key = JSON.stringify([calls.map(([step, call]) => [step, call.id, call.inputPreview, numberOf(call.input), numberOf(call.result)]), goals, running, truncated, Boolean(meta.length)]), time = meta.join(' · ');
    if (signature === key && from === stored) {
      if (elapsed.textContent !== time) elapsed.textContent = time;
      return;
    }
    signature = key; from = stored; const source = stored && sourceOf(session(), stored);
    elapsed = make('span', '', {}, time);
    const rows = calls.map(([step, call], i) => rowOf(step, call, i, running, source)), work = rows.filter(row => !row.plan), current = !truncated && work.findLastIndex(row => row.state === 'running') + 1;
    const summary = running ? (current ? t('look.side.running', { n: current }) : t('rail.group.running'))
      : work.length ? tCount('chat.processDone', work.length) : rows.length ? t('look.side.steps') : t('look.side.noSteps');
    // The rows stay the same ones: what is open in the list stays open while the turn goes on, and when it has become the stored answer.
    if (listed !== owner + language) { listed = owner + language; list = createStepList(); }
    list.paint(quietPlans(rows, goals));
    putChildren(history, [make('div', 'look-sum', {}, make('strong', '', {}, summary), elapsed),
      ...(truncated ? [make('p', 'muted', {}, t('chat.liveTurn.truncated'))] : []), ...(rows.length ? [list.node] : [])]);
  }
  // Who helped, or where helpers are sent out: the one page that is not among the tabs.
  function links() {
    const line = button('look.side.helpers', () => detail('agent-runs')), focus = facts.contains(doc.activeElement);
    line.dataset.page = 'agent-runs';
    line.replaceChildren(make('span', '', {}, helpers ? t('look.side.helpers') : tabOf('agent-runs')?.textContent.trim() || t('workflow.shortTitle')), make('span', '', {}, helpers), make('i', '', { 'aria-hidden': 'true' }));
    facts.replaceChildren(line);
    if (focus) line.focus({ preventScroll: true });
  }
  function show(which, from = anchor(which)) {
    opener = from;
    acts().switchTab(which === 'result' ? 'artifacts' : 'files', true);
  }
  listen(pane, 'ruyi:side-tab', ({ detail: { overview, tab } }) => {
    mode = overview ? '' : 'tool';
    if (!overview && (!open() || !opener) && !pane.contains(doc.activeElement)) opener = doc.activeElement;
    if (!overview) back.dataset.page = tab;
    pane.scrollTop = 0;
    paint(); select();
  });
  let pendingRefresh;
  function refresh(event) {
    if (!event.detail?.quiet) number = undefined;
    due = true; counted.clear();
    book.invalidate();
    pendingRefresh = event;
    paint();
  }
  listen(doc, 'ruyi:side-refresh', refresh);
  listen(globalThis, 'focus', () => {
    book.invalidate(); counted.clear();   // another window may have taken a file back: that leaves no trace in the talk
    if (shown === 'result' && session() && !doc.hidden && pane.getClientRects().length) book.load(true, true);
  });
  listen(doc, 'ruyi:thread-shown', paint);
  listen(globalThis, 'i18n:change', paint);
  const returnFocus = () => {
    const now = doc.activeElement;   // whoever writes in the talk goes on writing there
    if (now && now !== doc.body && now.getClientRects().length && !pane.contains(now) && !now.closest('#lookSides')) { opener = null; return; }
    const to = opener && opener !== doc.body && opener.isConnected && opener.getClientRects().length ? opener : origin();
    (to.disabled ? anchor('result') : to).focus({ preventScroll: true });
    opener = null;
  };
  function tally(talk) {
    return talk && acts() ? sideFiles(talk, acts().results(talk)).length : 0;
  }
  // While the list is shut the number is read the same way as the list reads it, once, when the thread has come to rest.
  const stampOf = talk => JSON.stringify([talk.updatedAt, talk.messages.length, talk.cwd]);
  function countLater() {
    clearTimeout(counting);
    counting = setTimeout(async () => {
      const talk = session(), own = acts();
      if (!due || !own || !talk?.id || owner !== talk.id || shown === 'result') { counting = 0; return; }
      if (live() || own.sideSnapshot?.()) { countLater(); return; }
      const mine = counting, stamp = stampOf(talk), n = await countSide(own, talk).catch(() => null);
      const still = session();
      if (n === null || mine !== counting || !due || still?.id !== talk.id || stampOf(still) !== stamp) return;   // what changes the talk asks anew
      number = n; due = false;
      counted.set(talk.id, { stamp, n });
      paint();
    }, REST_MS);
  }
  function draw(on, which) {
    const talk = session(), page = on && acts() ? mode || which : '';
    const requested = pendingRefresh;
    pendingRefresh = null;
    const changed = owner !== talk?.id || language !== getLocale();
    const last = talk?.messages?.at(-1), updated = latest !== last || cwd !== talk?.cwd;
    latest = last; cwd = talk?.cwd;
    if (changed) number = undefined;
    if (changed || updated) due = true;
    if (pane.getAttribute('aria-labelledby') !== anchor(which).id) pane.setAttribute('aria-labelledby', anchor(which).id);
    if (changed || page !== shown) {
      if (shown === 'result') book.clear();
      clearInterval(timer);
      owner = talk?.id; language = getLocale(); shown = page;
      pane.dataset.sideView = page;
      if (page) pane.scrollTop = 0;   // shut: nothing to see, and asking would lay out the thread that is being drawn
      if (page === 'result') book.load();
      if (page === 'process') {
        signature = null;
        steps(true);
        timer = setInterval(() => {
          if (!doc.hidden && (wasRunning || live() || acts().sideSnapshot?.()) && pane.getClientRects().length) steps();
        }, 1000);
      }
      if (page === 'tool') back.textContent = t('look.side.back');
      select();
    } else if (requested || updated) {
      if (page === 'result') book.load(Boolean(requested), !requested || requested.detail?.quiet);
      if (page === 'process') steps(true);
    }
    if (due && page !== 'result' && talk?.id && talk.messages?.length && acts()) {
      const known = changed && counted.get(talk.id);
      if (known?.stamp === stampOf(talk)) { number = known.n; due = false; clearTimeout(counting); }
      else if (changed || updated || requested || !counting) countLater();
    }
    // Until it has been counted, what was known last and what the talk itself holds.
    return due ? Math.max(number ?? 0, tally(talk)) : number;
  }
  return { show, paint: draw, returnFocus, running: book.running };
}
