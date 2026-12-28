'use strict';

import { t, tCount, getLocale } from './i18n.js';
import { fileBasename, fmtMoney } from './util.js';
import { resultBook, sideFiles } from './look-results.js';

// Count actual calls, including failures. Segments and toolCalls describe the same calls.
export function sideSteps(message) {
  const calls = Array.isArray(message?.toolCalls) ? message.toolCalls.filter(Boolean) : [];
  const byId = new Map(calls.filter(call => call.id).map(call => [call.id, call]));
  const tools = Array.isArray(message?.segments) ? message.segments.filter(step => step?.type === 'tool') : [];
  const used = new Set(tools.map(step => step.toolCallId).filter(Boolean));
  return [...tools, ...calls.filter(call => !used.has(call.id))].map(step => {
    const call = byId.get(step.toolCallId) || step;
    const status = step.status || call.status || '';
    return { name: step.name || call.name, file: fileBasename(call.input?.path || call.input?.file_path || ''),
      status: call.isError && status !== 'cancelled' ? 'error' : status };
  });
}

// Claude Code says it in dollars, a service in the currency of its prices. Nothing is said where no price is known.
export const spentOn = usage => (Number(usage?.costUsd) > 0 ? fmtMoney(usage.costUsd, 'USD') : Number(usage?.cost) > 0 ? fmtMoney(usage.cost, usage.currency) : '');

function course(session, turn, snapshot) {
  const live = turn?.live;
  const tail = !turn && !snapshot && session?.messages?.findLast(msg => msg?.role === 'assistant' || msg?.role === 'user');
  const last = tail?.role === 'assistant' ? tail : null;
  const running = Boolean(turn || snapshot);
  // Live cards also cover calls without a trace id. A following window can have just the server snapshot.
  const message = !running ? last : snapshot || (live?.steps?.all?.length
    ? { toolCalls: live.steps.all.map(({ tc, status }) => ({ ...tc, status })) }
    : { segments: Array.from(live?.folds?.values() || []).flatMap(fold => fold.snapshot()) });
  const helpers = live?.helpers?.size ? Array.from(live.helpers.values(), card => card.facts)
    : Array.isArray(message?.segments) ? message.segments.filter(step => step?.type === 'subagent') : [];
  const durationMs = running ? (turn?.startedAt ? Date.now() - turn.startedAt : null) : last?.spent?.durationMs ?? last?.usage?.durationMs;
  return { steps: sideSteps(message), helpers, running, durationMs, cost: spentOn(message?.spent) || spentOn(message?.usage),
    truncated: Boolean(snapshot?.truncated || turn?.shortened) };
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
  const { make, add, listen, later, set } = moves, doc = pane.ownerDocument;
  const button = (key, run) => {
    const node = make('button', 'look-word', { type: 'button' }, acts() ? t(key) : '');
    node.onclick = run;
    return node;
  };
  const anchor = which => doc.getElementById(which === 'result' ? 'lookResultBtn' : 'lookProcessBtn');
  const origin = () => anchor(half()).getClientRects().length ? anchor(half()) : doc.getElementById('threadNameBtn');
  const detail = tab => { acts().switchTab(tab); back.focus({ preventScroll: true }); };
  const history = make('div', 'look-course'), facts = make('div', 'look-facts');
  const overview = add(make('div', 'look-overview', {}, history, facts), pane, pane.firstChild);
  const back = add(button('look.side.back', () => {
    const which = half(), tab = back.dataset.page;
    show(which, opener);
    (facts.querySelector('[data-page="' + tab + '"]') || book.host.querySelector('.look-side-more') || anchor(which)).focus();
  }), pane, overview);
  back.classList.add('look-back');
  let mode = '', shown = '', owner, language, number, timer, signature, opener, elapsed, helpers = '', latest, cwd;
  const book = resultBook({ make, button, acts, session, detail, count: n => { number = n; paint(); } });
  add(book.host, pane, overview);
  set(pane, 'aria-labelledby', 'lookProcessBtn');
  later(() => { clearInterval(timer); book.destroy(); delete pane.dataset.sideView; });
  const live = () => acts()?.activeTurns.get(session()?.id);
  let wasRunning = false;
  function steps(updateLinks = false) {
    const turn = live();
    const { steps, helpers: crew, running, durationMs, cost, truncated } = course(session(), turn, !turn && acts().sideSnapshot?.());
    wasRunning = running;
    const note = helperSummary(crew);
    if (updateLinks || note !== helpers) { helpers = note; links(); }
    const seconds = Number.isFinite(durationMs) && durationMs >= 0 ? Math.floor(durationMs / 1000) : null;
    const meta = [];
    if (seconds !== null) meta.push(seconds < 60 ? t('look.side.seconds', { seconds })
      : t('look.side.time', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 }));
    if (cost) meta.push(t('usage.cost.prefix') + cost);
    const key = JSON.stringify([steps, running, truncated, Boolean(meta.length)]), time = meta.join(' · ');
    if (signature === key) {
      if (elapsed.textContent !== time) elapsed.textContent = time;
      return;
    }
    signature = key;
    elapsed = make('span', '', {}, time);
    const current = !truncated && steps.findLastIndex(step => step.status === 'running') + 1;
    const summary = running ? (current ? t('look.side.running', { n: current }) : t('rail.group.running'))
      : steps.length ? tCount('chat.processDone', steps.length) : t('look.side.noSteps');
    const list = make('ol', 'look-steps');
    if (steps.length >= 100) list.style.setProperty('--step-width', (String(steps.length).length + 1) + 'ch');
    for (const step of steps) {
      const label = acts().humanizeToolName(step.name);
      const status = !running && step.status === 'running' ? 'cancelled' : step.status;
      const state = { error: 'audit.bit.failed', cancelled: 'narrative.status.cancelled', running: 'rail.group.running' }[status];
      list.append(make('li', status === 'running' ? 'is-running' : '', {}, [label, step.file, state && t(state)].filter(Boolean).join(' ')));
    }
    history.replaceChildren();
    history.append(make('div', 'look-sum', {}, make('strong', '', {}, summary), elapsed));
    if (truncated) history.append(make('p', 'muted', {}, t('chat.liveTurn.truncated')));
    if (steps.length) history.append(list);
  }
  function links() {
    const focus = facts.contains(doc.activeElement) && doc.activeElement.dataset.page;
    facts.replaceChildren();
    const folder = session()?.cwd || acts().state.config?.defaultWorkspace;
    for (const [tab, key, value] of [
      ...(helpers ? [['agent-runs', 'look.side.helpers', helpers]] : []),
      ['files', 'look.side.folder', fileBasename(folder || '') || folder],
      ['memory', 'look.side.memory', t('memory.toolbox.title')],
      ['audit', 'look.side.record', t('look.side.recordHint')],
      ...(!helpers ? [['agent-runs', 'workflow.shortTitle']] : []), ['usage', 'tool.usage'],
    ]) {
      const line = button(key, () => detail(tab));
      line.dataset.page = tab;
      line.replaceChildren(make('span', '', {}, t(key)), make('span', '', {}, value || ''), make('i', '', { 'aria-hidden': 'true' }));
      if (tab === 'files' && folder) line.title = folder;
      facts.append(line);
      if (focus === tab) line.focus({ preventScroll: true });
    }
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
    paint();
  });
  function refresh(event) {
    number = undefined;
    book.invalidate();
    if (shown === 'result') book.load(true, event?.detail?.quiet);
    if (shown === 'process') steps(true);
    paint();
  }
  listen(doc, 'ruyi:side-refresh', refresh);
  listen(doc, 'ruyi:side-restored', event => {
    if (event.detail !== session()?.id) return;
    refresh();
  });
  listen(globalThis, 'focus', () => {
    book.invalidate();
    if (shown === 'result' && session() && !doc.hidden && pane.getClientRects().length) book.load(true, true);
  });
  listen(doc, 'ruyi:thread-shown', paint);
  listen(globalThis, 'i18n:change', paint);
  const returnFocus = () => {
    const to = opener && opener !== doc.body && opener.isConnected && opener.getClientRects().length ? opener : origin();
    (to.disabled ? anchor('result') : to).focus({ preventScroll: true });
    opener = null;
  };
  function tally(talk) {
    return talk && acts() ? sideFiles(talk, acts().results(talk)).length : 0;
  }
  function draw(on, which) {
    const talk = session(), page = on && acts() ? mode || which : '';
    const changed = owner !== talk?.id || language !== getLocale();
    const last = talk?.messages?.at(-1), updated = latest !== last || cwd !== talk?.cwd;
    latest = last; cwd = talk?.cwd;
    if (changed || updated) number = undefined;
    if (pane.getAttribute('aria-labelledby') !== anchor(which).id) pane.setAttribute('aria-labelledby', anchor(which).id);
    if (changed || page !== shown) {
      if (shown === 'result') book.clear();
      clearInterval(timer);
      owner = talk?.id; language = getLocale(); shown = page;
      pane.dataset.sideView = page;
      pane.scrollTop = 0;
      if (page === 'result') book.load();
      if (page === 'process') {
        signature = null;
        steps(true);
        timer = setInterval(() => {
          if (!doc.hidden && (wasRunning || live() || acts().sideSnapshot?.()) && pane.getClientRects().length) steps();
        }, 1000);
      }
      if (page === 'tool') back.textContent = t('look.side.back');
    } else if (updated && page === 'result') book.load(false, true);
    else if (updated && page === 'process') steps(true);
    return number ??= tally(talk);
  }
  return { show, paint: draw, returnFocus, running: book.running };
}
