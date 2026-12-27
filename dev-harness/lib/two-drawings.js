'use strict';
// One turn, drawn twice by the real page modules: while it runs, from its events, and from what is stored of it. What is stored
// comes from the real 02c and the real end of a turn (10b finish / refuse), not from a copy of them. Structure and words only,
// no looks. unit/turn-parity.test.js holds the turns and the differences that are known, unit/turn-while-it-runs.test.js looks at a
// turn that has not ended yet.
//
//   const two = await openTwoDrawings();
//   const { live, stored, message } = await two.turn([D('Hello.'), U('a', 'file_read'), R('a')], { end: 'ok' });   // lists of lines
//
// An event may carry `after`: how many milliseconds later than the one before it comes (1200 without it). {type:'STOP'} is where the
// person presses Stop and {type:'CUT'} where the connection breaks: the page hears nothing after that, the server goes on to its end.
// {type:'AWAY'}: the person opens another thread and comes back, so the page plays the turn again from what it remembers.
// The clock stands still between two events, so the seconds on the cards do not depend on how busy the computer is.
//
//   const run = await two.begin(D('Hel'));  await run.hear(D('lo.'));  run.lines();  await run.end();   // the page only, by the real clock
//
// openTwoDrawings({ toast, … }): what a test wants to hear of or to bring itself, in place of the stand-ins below. `given`: the same for
// the drawing from the thread.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { installPage, tick } = require('./page-dom');
const { loadServerInternals } = require('./server-internals');
const { releaseEnvironment } = require('./release-checks');

const LATER = 1240;
const WHO = { engine: 'openai', providerId: 'fake', providerLabel: 'Fake', model: 'm1' };

// What a drawing says, one line for each thing in it, indented by its depth.
const BOXES = '.tool-group, .narrative-process-group, .subagent-card, .subagent-body, .tool-group-body, .narrative-process-body';
const words = node => (node ? node.textContent.replace(/\s+/g, ' ').trim() : '');
function outline(host, depth = 0) {
  return host.children.flatMap(node => {
    if (node.matches('.turn-narrative')) return outline(node, depth);
    if (node.matches('.avatar, .msg-head, .msg-actions, summary, .narrative-state-head')) return [];
    const pad = '  '.repeat(depth), name = node.className.split(' ')[0] + (node.tagName === 'DETAILS' && node.open ? ' (open)' : '');
    if (node.matches('.tool-card')) return [`${pad}tool ${words(node.querySelector('.tc-name'))} [${words(node.querySelector('.tc-status'))}] ${words(node.querySelector('.tc-dur'))} -> ${words(node.querySelector('.tc-detail').querySelectorAll('pre').at(-1)).slice(0, 60)}`];
    if (node.matches('.turn-record')) return [`${pad}${name}: ${words(node.querySelector('summary'))}`, ...node.querySelectorAll('.turn-record-tool').map(row => `${pad}  ${words(row.children[0])} ${words(row.children[1])}`)];
    if (node.matches('.thinking')) return [`${pad}${name}: ${words(node.querySelector('.thinking-label'))} | ${words(node.querySelector('.think-body'))}`];
    if (!node.matches(BOXES)) return [`${pad}${name}: ${words(node).slice(0, 160)}`];
    const inside = outline(node, node.matches('.tool-group-body, .narrative-process-body, .subagent-body') ? depth : depth + 1);
    if (node.matches('.tool-group-body, .narrative-process-body, .subagent-body')) return inside;
    return [`${pad}${name}: ${words(node.querySelector('summary'))}`, ...inside];
  });
}
// How the steps of a row are put together, in short: d done, e failed, c stopped, r still running, (…) a fold of steps, […] the record of
// a longer stretch, t a thought, w words, · anything else. `!` stands behind what is open.
const SIGNS = { 完成: 'd', 出错: 'e', 已停止: 'c', '运行中…': 'r' };
function shape(host) {
  return host.children.map(node => {
    const open = node.tagName === 'DETAILS' && node.open ? '!' : '';
    if (node.matches('.turn-narrative')) return shape(node);
    if (node.matches('.tool-card')) return (SIGNS[words(node.querySelector('.tc-status'))] || '?') + open;
    if (node.matches('.tool-group')) return `(${shape(node.querySelector('.tool-group-body'))})${open}`;
    if (node.matches('.narrative-process-group')) return `[${shape(node.querySelector('.narrative-process-body'))}]${open}`;
    if (node.matches('.avatar, .msg-head, .msg-actions, .turn-record, .turn-summary, .usage-line')) return '';
    return (node.matches('.thinking') ? 't' : node.matches('.bubble') ? 'w' : '·') + open;
  }).join('');
}
// The lines of `a` that `b` does not have, marked '-', and the other way round '+', in the order of the page.
function difference(a, b) {
  const table = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && j < b.length && a[i] === b[j]) { i++; j++; }
    else if (j >= b.length || i < a.length && table[i + 1][j] >= table[i][j + 1]) out.push('- ' + a[i++]);
    else out.push('+ ' + b[j++]);
  }
  return out;
}

// The words the server adds to a step that was cut off. They are for its own books: on the page they are not shown. The page says why a
// step has no result from the way its answer ended (turn-error.js wasStopped), in the language of the person.
const withoutNote = segments => segments.map(({ note, ...row }) => (row.status === 'cancelled' || note === undefined ? row : { ...row, note }));

async function openTwoDrawings({ renderMarkdown = text => String(text), setComposerHint = () => {}, decidePlan, bindMermaidDocument, icon, openThreadBatch, given = {}, ...own } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-two-drawings-')), work = path.join(root, 'work');
  for (const name of ['work', 'data']) fs.mkdirSync(path.join(root, name));
  Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { PATH: '' });   // no program is looked for and asked its version
  fs.writeFileSync(path.join(root, 'data', 'config.json'), JSON.stringify({ privacyModeV1: 'off', defaultWorkspace: work, autoImportClaudeCodeMcp: false, autoImportMcpServers: false }));
  const app = loadServerInternals(['createTurnSegmentBuilder', 'nativeClaudeAgentResultInfo', 'SessionExecutionHooks', 'createSession', 'saveSession', 'turnSettlers', 'flushWorkbenchLogs']);

  const page = installPage({ lang: 'zh-CN' });
  // The page asks the server every 15 seconds what waits for the person. That must not keep the test process alive.
  const later = globalThis.setTimeout;
  globalThis.setTimeout = (run, ms, ...rest) => { const timer = later(run, ms, ...rest); if (ms >= 5000) timer.unref(); return timer; };
  for (const id of ['messages', 'promptInput', 'sendBtn', 'composerHint', 'modelChip', 'toastTray']) page.add(id === 'promptInput' ? 'textarea' : 'div', id);
  const load = name => page.load(name + '.js'), i18n = await load('i18n'), { t, tCount } = i18n;
  await i18n.setLocale('zh-CN');
  const { $, el, fmtTokens, escapeHtml } = await load('util'), { state } = await load('state'), narrative = await load('turn-narrative'), { turnErrorView } = await load('turn-error');
  const P = await load('chat-render-primitives'), S = await load('chat-static-renderer'), L = await load('chat-stream-runtime'), T = await load('tool-runtime'), { createTurnActivity, describeTurnActivity } = await load('turn-activity');
  Object.assign(state, { config: { providers: [], subagentMaxPerTurn: 0 }, streaming: false, attachments: [], sessions: [] });
  let chosen = 'fake';   // the provider the page would use now
  icon ||= name => el('i', 'icon-' + name);
  const nothing = () => {}, meta = () => ({ engine: 'openai', providerId: chosen, model: 'm1' }), highlightIn = nothing, privacyFailure = () => null;

  // Stand-ins, shared by both drawings: the card of the changes, the card of an error (which one, with what in it), the way to the settings.
  const turnSummaryCard = summary => ((summary?.filesChanged?.length || summary?.artifacts?.length) ? el('div', 'turn-summary', 'files changed') : null);
  const errorCard = (cls, raw, noFiles, { progressed = false, providerId } = {}) => {
    const view = turnErrorView({ errorClass: cls, raw });
    return el('div', 'error-card', [view?.kind || cls || 'error', 'of ' + (providerId || meta().providerId), view ? view.detail : raw, progressed && 'goes on', noFiles && 'no files changed'].filter(Boolean).join(' | '));
  };
  const cliMissingCard = (name = 'Claude Code') => el('div', 'cli-missing-card', 'no program ' + name);
  const calls = { drawnAgain: 0 };

  const prims = P.createChatRenderPrimitives({ $, el, t, tCount, state, icon, escapeHtml, fmtTime: () => 'time', fmtTokens, humanizeToolName: name => name, engineVisual: () => ({ label: 'E', colorVar: '' }),
    currentEngineMeta: meta, currentModelId: () => '', isProviderMode: () => true, privacyFailure, toast: nothing, api: async () => ({}), openThreadBatch });
  let live;
  const statics = S.createChatStaticRenderer({ ...prims, el, t, tCount, icon, highlightIn, renderMarkdown, privacyFailure, normalizeTurnSegments: narrative.normalizeTurnSegments, turnToolAnchorId: narrative.turnToolAnchorId,
    turnSummaryCard, errorCard, cliMissingCard, ...given, buildNarrativeSteerSegment: (...args) => live.buildNarrativeSteerSegment(...args), humanizeToolName: name => name, bindMermaidDocument });
  const tools = T.createToolRuntimeDomain({ setComposerHint, decidePlan, maybeScrollToBottom: own.maybeScrollToBottom, renderMarkdown, highlightIn, sealLiveTextSegment: (...args) => live.sealLiveTextSegment(...args) });
  const box = $('messages'), none = new Proxy({}, { get: () => () => [] });
  let feed = null, clock = 0;
  const api = async url => (url === '/api/stop' ? { ok: true, stopped: true } : { session: feed.session });
  live = L.createChatStreamRuntime({ ...prims, ...statics, $, el, t, state, api, apiErrText: error => String(error?.message || error), privacyFailure, agentCliMeta: () => ({ id: 'claude', alwaysInteractive: true }), currentEngineMeta: meta, currentWorkspace: () => work,
    openThreadBatch, cliMissingCard, errorCard, turnSummaryCard, fmtTokens, createTurnActivity, describeTurnActivity, handlePermissionRequest: nothing, handlePlanEvent: tools.handlePlanEvent, resolvePlanIntervention: tools.resolveClassicPlanIntervention,
    expirePendingPlanCards: tools.expirePendingPlanCards, humanizeToolName: name => name, highlightIn, renderMarkdown, iconTextBtn: nothing, isProviderMode: () => true, isUntitledTitle: () => false, latestUsage: () => null, loadAutonomyGrants: nothing,
    activeTurnUserIsPersisted: narrative.activeTurnUserIsPersisted, maybeScrollToBottom: nothing, pushRawEvent: nothing, refreshSessions: async () => {}, renderAttachments: nothing, renderAutonomyBar: nothing, renderContextMeter: nothing,
    renderCurrentSession: () => { calls.drawnAgain += 1; }, renderMissionBar: nothing, renderResumeBanner: nothing, renderSessions: nothing, renderStepBar: nothing, updateContextMeter: nothing, updateJumpLatest: nothing, scrollMessagesToBottom: nothing,
    showAskUserModal: nothing, switchSettingsTab: nothing, toast: nothing, autoGrow: nothing, appendToolOutput: nothing, openModal: nothing, wbNativeClaudeFinalize: nothing, wbNativeClaudeOnSubagent: nothing, newSession: nothing, words: none,
    sayToThread: async (_, { signal }) => { feed.signal = signal; return { stream: { body: feed.rows } }; },
    readNdjsonStream: async (rows, hear) => {
      if (feed.over) { feed.hear = hear; await feed.over; return; }
      for (const { event, at } of rows) {
        clock = at;
        if (event.type === 'STOP') { await live.stopTurn(); throw Object.assign(new Error('stopped'), { name: 'AbortError' }); }
        if (event.type === 'CUT') throw new Error('the connection broke');
        if (event.type === 'AWAY') { feed.away(); continue; }
        hear(JSON.stringify(event)); feed.hearing();
        if (event.type === 'result') { await tick(2); feed.ended(); }
      }
    }, ...own });

  // The time as both sides see it, while they work on a turn.
  async function atOwnTime(work) {
    const real = Date.now, now = performance.now;
    Date.now = () => clock; performance.now = () => clock;
    try { return await work(); } finally { Date.now = real; performance.now = now; }
  }

  // The turn as the server has it: every event through 02c, then the end. `rows` is what goes out to the page.
  async function onTheServer(script, { end = 'ok', error, errorClass, usage, nativeAgents, refused, exitCode, printed = '', idleMs, stoppedBy, toolCalls: recorded } = {}) {
    clock = Date.parse('2026-12-24T01:00:00Z');
    const session = await app.createSession({ cwd: work }), owner = stoppedBy === 'key' ? { stopReason: 'stop_key' } : {}, rows = [], segments = app.createTurnSegmentBuilder(), traceId = 'trace';
    app.turnSettlers.set(session.id, owner);
    session.turnSeq = 1; session.messages.push({ role: 'user', content: 'Go.', turnSeq: 1, createdAt: new Date(clock).toISOString() });
    let cut = false;
    const toPage = event => { if (!cut) rows.push({ event, at: clock }); };
    const onEvent = event => { segments.consume(event, clock); toPage({ ...event, traceId }); };   // as the wrapper of an engine does (05, 09)
    if (!refused) toPage({ type: 'meta', engine: WHO.engine, providerLabel: WHO.providerLabel, traceId });
    const toolCalls = [], say = type => script.filter(e => e.type === type).map(e => e.text).join('');
    for (const { after = LATER, ...event } of script) {
      clock += after;
      if (['STOP', 'CUT', 'AWAY'].includes(event.type)) { toPage(event); cut ||= event.type !== 'AWAY'; continue; }
      onEvent(event);
      if (event.subagentId) continue;
      if (event.type === 'tool_use') toolCalls.push({ id: event.id, name: event.name, input: event.input });
      if (event.type === 'tool_result') toolCalls.find(call => call.id === event.id).result = event.content;
    }
    if (end !== 'stop') clock += LATER;
    const turn = { session, executionOwner: owner, onEvent, startedAt: clock, traceId, who: WHO };
    const over = () => (refused ? app.SessionExecutionHooks.refuseTurn({ ...turn, ...refused })
      : app.SessionExecutionHooks.endTurn({ ...turn, segments, workingDir: work, writer: 'test', source: 'provider:fake', text: say('assistant_delta') || printed, unheard: !!printed, thinking: say('thinking_delta'), toolCalls: recorded ?? toolCalls, usage, nativeAgents,
        ok: end === 'ok', stopped: end === 'stop', error, errorClass, exitCode, idleMs }));
    await over(); app.turnSettlers.delete(session.id);
    return { rows, session: JSON.parse(JSON.stringify(session)) };
  }
  // What the page has heard, folded as the server folds it.
  function folded(rows) {
    const builder = app.createTurnSegmentBuilder(); let at = 0;
    for (const row of rows) { at = row.at; if (row.event.traceId) builder.consume(row.event, at); }
    builder.finalizeAll('', at);
    return withoutNote(builder.snapshot());
  }
  function drawStored(message, options = {}) { return statics.renderStaticMessage(message, 'key', 'signature', { sessionId: 'x', messageIndex: 1, ...options }); }
  const main = row => row.querySelector('.msg-main');

  // `read`: what a screen reader would say from the moment the turn has ended (nodes that come into a list that is spoken).
  async function turn(script, options = {}) {
    return atOwnTime(async () => {
      const { rows, session } = await onTheServer(script, options);
      const read = []; let watch = false;
      const insert = box.constructor.prototype.insertBefore;
      let shell = null;   // what the page keeps of the turn while it runs
      feed = { rows, session, ended: () => { watch = true; }, hearing: () => { shell = live.activeTurns.get(session.id).live; }, away: () => {
        const id = state.currentSession.id, held = state.currentSession;
        state.currentSession = { id: 'elsewhere', messages: [], turnSeq: 0 }; box.replaceChildren();
        state.currentSession = held; live.mountActiveTurn(id);
      } };
      state.currentSession = { id: session.id, messages: [], turnSeq: 0 }; calls.drawnAgain = 0; chosen = 'fake';
      box.setAttribute('aria-live', 'polite'); box.replaceChildren();
      box.constructor.prototype.insertBefore = function (node, before) { const put = insert.call(this, node, before); if (watch && box.contains(this) && (node.closest ? node : this).closest('[aria-live]').getAttribute('aria-live') !== 'off' && words(node)) read.push((node.className || 'text').split(' ')[0]); return put; };
      try { await live.sendPrompt('Go.', { attachments: [] }); await tick(4); } finally { box.constructor.prototype.insertBefore = insert; }
      const message = session.messages.findLast(row => row.role === 'assistant'), row = box.children.filter(node => node.matches('.assistant')).at(-1);
      const atEnd = outline(main(row));
      chosen = 'another';   // the thread is opened again, and the person has changed the provider since
      return { live: atEnd, stored: outline(main(drawStored(message))), message, session, rows, folds: [...(shell?.folds || [])].map(([traceId, fold]) => [traceId, withoutNote(fold.snapshot())]), read, drawnAgain: calls.drawnAgain, row };
    });
  }
  // A turn that still runs. The page has heard `events` and hears more with `hear` (or `now`, without waiting for the next picture);
  // `end` is where its stream ends.
  let running = null;
  async function begin(...events) {
    await running?.end();   // of a test that broke off
    let over; const session = { id: 'sess_runs', messages: [], turnSeq: 0 };
    feed = { session, over: new Promise(done => { over = done; }) };
    state.currentSession = { ...session }; calls.drawnAgain = 0; chosen = 'fake'; box.replaceChildren();
    const sent = live.sendPrompt('Go.', { attachments: [] }); await tick(2);
    const turn = live.activeTurns.get(session.id), now = (...more) => { for (const event of more) feed.hear(JSON.stringify(event)); };
    const hear = async (...more) => { now(...more); await tick(2); };
    running = { turn, now, hear, box, get row() { return turn.main; }, lines: () => outline(turn.main), end: async () => { running = null; over(); await sent; } };
    await hear(...events);
    return running;
  }
  async function close() { await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
  return { turn, begin, close, folded, runtime: live, drawStored: (message, options) => outline(main(drawStored(message, options))), rowOf: drawStored, renderStaticMessage: statics.renderStaticMessage, messageShell: prims.messageShell, state, page, app, t };
}

module.exports = { openTwoDrawings, outline, shape, difference, withoutNote };
