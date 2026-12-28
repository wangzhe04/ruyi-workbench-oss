'use strict';

import { t, tCount, getLocale } from './i18n.js';
import { fileBasename } from './util.js';
import { resultBook, sideFiles } from './look-results.js';

// Count actual calls, including failures. Segments and toolCalls describe the same calls.
export function sideSteps(message) {
  const calls = Array.isArray(message?.toolCalls) ? message.toolCalls.filter(Boolean) : [];
  const byId = new Map(calls.filter(call => call.id).map(call => [call.id, call]));
  const tools = Array.isArray(message?.segments) ? message.segments.filter(step => step?.type === 'tool') : [];
  const used = new Set(tools.map(step => step.toolCallId));
  return [...tools, ...calls.filter(call => !used.has(call.id))].map(step => {
    const call = byId.get(step.toolCallId) || step;
    return { name: step.name || call.name, file: fileBasename(call.input?.path || call.input?.file_path || ''),
      status: call.isError ? 'error' : step.status || call.status || '' };
  });
}

function course(session, turn) {
  if (turn) {
    const steps = [];
    for (const fold of turn.live?.folds?.values() || []) steps.push(...sideSteps({ segments: fold.snapshot() }));
    return { steps, live: true, durationMs: turn.startedAt ? Date.now() - turn.startedAt : null };
  }
  const last = session?.messages?.findLast(msg => msg?.role === 'assistant');
  return { steps: sideSteps(last), durationMs: last?.usage?.durationMs, costUsd: last?.usage?.costUsd };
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
    (facts.querySelector('[data-page="' + tab + '"]') || book.host.querySelector('.look-more') || anchor(which)).focus();
  }), pane, overview);
  back.classList.add('look-back');
  let mode = '', shown = '', owner, language, number, timer, signature, opener, elapsed;
  const book = resultBook({ make, button, acts, session, detail, count: n => { number = n; paint(); } });
  add(book.host, pane, overview);
  set(pane, 'aria-labelledby', 'lookProcessBtn');
  later(() => { clearInterval(timer); book.destroy(); delete pane.dataset.sideView; });
  const live = () => acts()?.activeTurns.get(session()?.id);
  function steps() {
    const { steps, live: running, durationMs, costUsd } = course(session(), live());
    const seconds = Number.isFinite(durationMs) && durationMs >= 0 ? Math.floor(durationMs / 1000) : null;
    const meta = [];
    if (seconds !== null) meta.push(seconds < 60 ? t('look.side.seconds', { seconds })
      : t('look.side.time', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 }));
    if (Number.isFinite(costUsd)) meta.push('$' + costUsd.toFixed(4));
    const key = JSON.stringify([steps, running, Boolean(meta.length)]), time = meta.join(' · ');
    if (signature === key) {
      if (elapsed.textContent !== time) elapsed.textContent = time;
      return;
    }
    signature = key;
    elapsed = make('span', '', {}, time);
    const current = steps.findLastIndex(step => step.status === 'running') + 1;
    const summary = running ? (current ? t('look.side.running', { n: current }) : t('rail.group.running'))
      : steps.length ? tCount('chat.processDone', steps.length) : '';
    const list = make('ol', 'look-steps');
    for (const step of steps) {
      const label = acts().humanizeToolName(step.name);
      const state = { error: 'audit.bit.failed', cancelled: 'narrative.status.cancelled', running: 'rail.group.running' }[step.status];
      list.append(make('li', '', {}, [label, step.file, state && t(state)].filter(Boolean).join(' ')));
    }
    history.replaceChildren();
    if (steps.length || running || meta.length) history.append(make('div', 'look-sum', {},
      make('strong', '', {}, summary), elapsed), list);
  }
  function links() {
    const focus = facts.contains(doc.activeElement) && doc.activeElement.dataset.page;
    facts.replaceChildren();
    const folder = session()?.cwd || acts().state.config?.defaultWorkspace;
    const n = number ?? tally(session());
    for (const [tab, key, value] of [
      ['files', 'look.side.folder', [fileBasename(folder || ''), n && tCount('changes.fileCount', n)].filter(Boolean).join(' · ')],
      ['memory', 'look.side.memory', t('memory.toolbox.title')],
      ['audit', 'look.side.record', t('look.side.recordHint')],
      ['agent-runs', 'workflow.shortTitle'], ['usage', 'tool.usage'],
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
    if (shown === 'result') book.load(true, event?.detail?.quiet);
    if (shown === 'process') { steps(); links(); }
    paint();
  }
  listen(doc, 'ruyi:side-refresh', refresh);
  listen(doc, 'ruyi:side-restored', event => { if (event.detail === session()?.id) refresh(); });
  listen(doc, 'ruyi:thread-shown', paint);
  listen(globalThis, 'i18n:change', paint);
  const returnFocus = () => {
    const to = opener && opener !== doc.body && opener.isConnected && opener.getClientRects().length ? opener : origin();
    (to.disabled ? anchor('result') : to).focus({ preventScroll: true });
    opener = null;
  };
  function tally(talk) {
    return talk && acts() ? sideFiles(acts().pathKey, talk, acts().results(talk)).length : 0;
  }
  function draw(on, which) {
    const talk = session(), page = on && acts() ? mode || which : '';
    const changed = owner !== talk?.id || language !== getLocale();
    if (pane.getAttribute('aria-labelledby') !== anchor(which).id) pane.setAttribute('aria-labelledby', anchor(which).id);
    if (changed || page !== shown) {
      if (changed) number = undefined;
      if (shown === 'result') book.clear();
      clearInterval(timer);
      owner = talk?.id; language = getLocale(); shown = page;
      pane.dataset.sideView = page;
      pane.scrollTop = 0;
      if (page === 'result') book.load();
      if (page === 'process') {
        signature = null;
        steps(); links();
        timer = setInterval(steps, 1000);
      }
      if (page === 'tool') back.textContent = t('look.side.back');
    }
    return number ?? tally(talk);
  }
  return { show, paint: draw, returnFocus, running: book.running };
}
