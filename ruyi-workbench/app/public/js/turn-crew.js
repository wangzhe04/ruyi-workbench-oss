// The helpers of a turn. One card for a helper: what it was given, who it is, how it goes, its steps while it works and what it came to.
// One card for a team: how its run goes, and in it the cards of its helpers. The same two functions draw them while the turn runs and in
// the thread, from what is stored of a helper and of a run (segments of turn-segments.js: `facts`).
import { crewCounts, helperSegmentFacts, isAgentReceipt, judgeHelperSegment, noteCrewEvent, settleHelperSegment } from './turn-segments.js';
import { personAt } from './turn-folds.js';
import { ownCard } from './turn-row.js';
import { state } from './state.js';
import { modelName } from './model-catalog.js';
import { agentCliMeta } from './agent-cli-registry.js';
import { chatProviders, stewardShortTitle } from './util.js';

const taskWords = task => stewardShortTitle(String(task || '').replace(/\s+/g, ' '), 40), nameOf = facts => facts.role || taskWords(facts.task).slice(0, 20);
// A team names what a helper has made by the beginning of the call that made it (08 deriveNodeOutputs). For the person it is the file in it.
const filesOf = made => [...String(made).matchAll(/"(?:path|file_path|notebook_path|to|dest|destDir)" ?: ?"((?:[^"\\]|\\.)*)"/g)].map(([, path]) => path.replace(/\\(["\\/])/g, '$1')).join(', ') || made;
// The receipt of Claude Code for an agent in the background is not what the agent came to. The server knows it and reports no end; in older
// threads some of them stand as results.
const isNativeClaudeBackgroundAck = ({ driver, status, result }) => driver === 'claude' && status === 'done' && isAgentReceipt(result);

function createCrewCards({ el, t, wrapPreWithCopy }) {
  const nodeWords = status => { const key = 'workflow.node.status.' + status, words = t(key); return words && !words.includes(key) ? words : String(status); };   // a state that this page does not know stands as it came
  // called(key): how another helper is called, for "waits for". crewed: it lies in the card of its team.
  function helperCard(facts, { crewed = false, called = String } = {}) {
    const d = el('details', 'subagent-card'), head = el('summary', 'subagent-head'), status = el('span', 'sa-status'), body = el('div', 'subagent-body'), task = taskWords(facts.task);
    const parts = {}, said = {}; Object.defineProperty(d, 'madeFrom', { get: () => JSON.stringify(['helper', d.dataset.card, task, status.textContent, facts.result, !!facts.resultTruncated, facts.error, facts.artifacts]) });
    head.append(el('span', 'sa-icon', '🤖'), el('span', 'sa-title', crewed ? task || facts.role || facts.agentKey || t('chat.noDescription') : t('chat.subtask', { desc: task || t('chat.noDescription') })), status);
    d.append(head, body); ownCard(d, `helper:${facts.toolCallId || facts.workflowId + '/' + facts.agentKey}`);
    if (facts.agentKey) { d.dataset.agentKey = facts.agentKey; d.title = facts.agentKey; }   // numbers of ours are for whoever looks closer
    if (facts.background) d.dataset.behind = 'true';   // it comes and ends when it likes, and cuts no thought in two (turn-words.js thoughtGoesOn)
    // Who it is stands behind every word on how it goes.
    function say(words, tone = facts.background ? 'running' : '') {
      const name = facts.model && modelName(chatProviders(state.config), { ...facts, agentCliLabel: facts.engine === 'claude' ? agentCliMeta('claude').label : '' });
      status.textContent = [words, facts.role && ` · ${facts.role}`, facts.roleClamped && t('chat.subagent.roleClamped'), name && ` · ${name.text}`, facts.driver === 'claude' && t('chat.claudeNative'),
        facts.dependsOn?.length && t('chat.subagent.dependsOn', { deps: facts.dependsOn.map(called).join(', ') })].filter(Boolean).join('');
      if (name) {
        status.title = name.full;
        status.setAttribute('aria-label', status.textContent.replace(name.text, () => name.full));
      }
      status.className = `sa-status ${tone}`.trim();
    }
    // over: the turn has ended, so nothing more is heard here of one that the engine has sent into the background.
    function show(over = false) {
      const at = facts.superseded && facts.status === 'done' ? 'repeated' : facts.status;
      const failed = at === 'error' || at === 'rejected', sent = isNativeClaudeBackgroundAck(facts), long = Number.isFinite(facts.resultChars) ? ' · ' + t('chat.subagent.resultChars', { chars: facts.resultChars }) : '';
      const [words, tone] = at === 'background' || sent ? over ? [t('chat.helperWentOn'), ''] : [t(sent ? 'chat.subagent.backgroundHandedOff' : 'chat.claudeBackgroundRunning'), 'running']
        : at === 'done' ? [t('chat.subagent.done') + long, 'ok'] : failed ? [(at === 'error' ? t('status.failed') : nodeWords(at)) + long, 'err'] : at === 'cancelled' ? [t('chat.nativeAgentInterrupted'), 'err']
        : at !== 'running' ? [nodeWords(at), ''] : facts.background ? [t('chat.agentBackground'), 'running'] : [t('chat.subagent.running'), ''];
      // Keep the attempt's own result on its card. Only the last attempt counts toward progress.
      d.dataset.outcome = facts.superseded ? 'repeated' : sent ? 'background' : at;
      say(words, tone);
      for (const [name, on] of [['sa-ok', tone === 'ok'], ['sa-err', tone === 'err'], ['sa-background', tone === 'running']]) d.classList.toggle(name, on);
      if (failed && !d.hisWay) d.open = true;
      showFound(t(sent ? 'chat.claudeCliReceipt' : failed && !facts.error ? 'chat.subtaskError' : 'chat.subtaskConclusion'));
    }
    // What it came to and what it has made. Each is written once and again only when it changes: he may be reading it.
    function put(name, says, make) {
      if (said[name] === says) return;
      parts[name]?.remove(); said[name] = says; parts[name] = make(); body.append(parts[name]);
    }
    function showFound(label) {
      if (facts.result) put('result', JSON.stringify([label, facts.result, facts.resultTruncated]), () => {
        const wrap = el('div', 'sa-result'); wrap.append(el('div', 'sa-result-label', label), wrapPreWithCopy(el('pre', 'sa-result-text', String(facts.result))));
        if (facts.resultTruncated) wrap.append(el('div', 'sa-result-note', t('chat.resultTooLong')));
        return wrap;
      });
      if (facts.error) put('error', facts.error, () => el('div', 'msg-error', facts.error));   // why the team did not take it
      if (facts.artifacts?.length) put('made', facts.artifacts.join('\n'), () => el('div', 'sa-result-note', t('chat.agentEnvelopeArtifacts', { list: facts.artifacts.map(filesOf).join(', ') })));
    }
    return { d, body, facts, say, show };
  }

  function crewCard(facts) {
    const d = el('details', 'subagent-card crew-card'), head = el('summary', 'subagent-head'), status = el('span', 'sa-status'), body = el('div', 'subagent-body'), helpers = [], asked = new Map();   // asked: the helpers as the call names them
    const note = el('span', 'workflow-note', t('workflow.run.description'));   // background-tray.js puts "who does what" in its place while they work
    head.append(el('span', 'sa-icon', '🕸️'), el('span', 'crew-title', facts.nodeCount ? t('workflow.run.title', { count: facts.nodeCount }) : t('narrative.workflow')), status);
    d.append(head, body); d.open = true; d.dataset.crewRun = facts.workflowId; ownCard(d, 'crew:' + facts.workflowId);
    if (facts.background) d.dataset.behind = 'true';
    Object.defineProperty(d, 'madeFrom', { get: () => JSON.stringify(['team', d.dataset.card, facts.nodeCount, status.textContent, ...helpers.map(one => one.d.madeFrom)]) });
    function say(words, tone = '') { status.textContent = words; status.className = `sa-status ${tone}`.trim(); }
    // Nobody tells this card how a team in the background went on after the turn. So it says what stays true; the lines of the tray stand in it
    // for as long as they work.
    function show(over = false) {
      const at = facts.status === 'running' && facts.background && over ? 'background' : facts.status, ended = Number.isFinite(facts.succeeded);
      const [words, tone] = at === 'done' || at === 'error' ? [ended ? t('workflow.run.ended', { status: t(at === 'done' ? 'workflow.node.succeeded' : facts.succeeded > 0 ? 'workflow.node.status.partial' : 'workflow.node.failed'), succeeded: facts.succeeded, failed: Number(facts.failed) || 0 }) : t('status.' + at), at === 'done' ? 'ok' : 'err']
        : at === 'cancelled' ? [t('narrative.status.cancelled'), 'err'] : at === 'paused' ? [t('narrative.status.paused'), '']
        : at === 'background' ? [t('workflow.run.wentOn'), ''] : facts.background ? [facts.concurrency ? t('workflow.run.background', { count: facts.concurrency }) : t('narrative.status.background'), 'running']
        : [facts.concurrency ? t('workflow.run.running', { count: facts.concurrency }) : t('status.running'), ''];
      const extra = ended && ['done', 'error'].includes(at) ? ['rejected', 'skipped'].filter(key => facts[key] > 0).map(key => t('workflow.run.' + key, { count: facts[key] })) : [];
      // A run can finish under its policy with failed or rejected tasks.
      d.dataset.outcome = at === 'done' && (facts.failed > 0 || facts.rejected > 0) ? 'error' : at;
      say([words, ...extra].join(' / '), tone);
      for (const [name, on] of [['sa-ok', tone === 'ok'], ['sa-err', tone === 'err'], ['sa-background', tone === 'running']]) d.classList.toggle(name, on);
      if (['running', 'paused'].includes(at)) { if (!note.parentNode) body.prepend(note); } else note.remove();
    }
    const last = key => helpers.findLast(one => one.facts.agentKey === String(key));
    // How a helper is called: by its role or its task. The number of ours only stands for one that has no card yet.
    const called = key => { const one = last(key)?.facts; return one && nameOf(one) || String(key || ''); };
    function add(helper) {
      const previous = helper.facts.agentKey && last(helper.facts.agentKey);
      if (previous && !previous.facts.superseded) { previous.facts.superseded = true; previous.show(true); }
      helper.d.hidden = Boolean(body.querySelector(':scope > .bg-helpers'));   // the lines of the tray say who does what: it need not flash up
      helpers.push(helper); body.append(helper.d);
    }
    // The team has judged the work of a helper: one of its events, and once more what it brings back.
    function judge(evt) { const helper = last(evt.nodeId); if (helper) { judgeHelperSegment(helper.facts, evt); helper.show(); } return helper; }
    // What the team brought back: the result of the tool that started it. It names what each helper has made, and those that never began.
    function report({ kind, status: ended, nodes }, input) {
      for (const node of [input?.nodes, input?.arguments?.nodes].find(Array.isArray) || []) asked.set(String(node?.id || ''), node || {});
      if (kind !== 'agent_envelope') return;   // it has only begun, in the background
      // Threads of before counted those that were skipped or not taken as successes. A list that was shortened to be stored counts nobody.
      if (nodes.length && nodes.length >= (facts.nodeCount || 0) && ['succeeded', 'partial', 'failed'].includes(ended)) {
        Object.assign(facts, crewCounts(nodes), { status: ended === 'succeeded' ? 'done' : 'error' });
        show(true);
      }
      if (ended === 'stopped' && facts.status !== 'cancelled') { facts.status = 'cancelled'; show(true); }   // threads of before have it as failed
      const begun = new Set(helpers), stopped = node => (node.error || node.summary) === 'workflow_stopped' || ended === 'stopped' && node.status === 'cancelled';
      for (const node of nodes) if (!last(node.nodeId)) {
        const status = stopped(node) ? 'cancelled' : { succeeded: 'done', failed: 'error', blocked: 'error' }[node.status] || String(node.status || 'done');
        add(helperCard({ type: 'subagent', agentKey: String(node.nodeId || ''), workflowId: facts.workflowId, status, task: asked.get(node.nodeId)?.task, role: node.role }, { crewed: true }));
      }
      const waitedFor = node => [].concat(asked.get(node.nodeId)?.dependsOn || []).filter(key => ['failed', 'blocked', 'cancelled'].includes(nodes.find(one => one.nodeId === key)?.status));
      for (const node of nodes) {
        const helper = last(node.nodeId), his = helper.facts;
        if (begun.has(helper)) judgeHelperSegment(his, node); else if (node.error && !stopped(node) && !sameWords(node.summary, node.error)) his.error = node.error;
        if (!stopped(node) && !(begun.has(helper) && his.status === 'cancelled')) his.result ||= node.status === 'blocked' && waitedFor(node).length ? t('chat.subagent.blockedBy', { names: waitedFor(node).map(called).join(', ') }) : node.summary || node.error;
        if (Array.isArray(node.artifacts)) his.artifacts = node.artifacts;
        helper.show(true);
      }
    }
    return { d, body, facts, helpers, called, say, show, add, judge, report };
  }
  return { helperCard, crewCard, nodeWords };
}
// The team tells the beginning of a text in one line. Is it the beginning of this one?
const sameWords = (one, other) => { const [a, b] = [one, other].map(text => String(text || '').replace(/\s+/g, ' ').replace(/…$/, '').trim()); return a.startsWith(b) || b.startsWith(a); };
// What the result of a tool says about teams: the one that it ran, one that it has sent into the background, or those it was waiting for.
const reports = result => (Array.isArray(result?.runs) ? result.runs.filter(run => run?.live !== true) : [result]).filter(one => one?.runId && Array.isArray(one.nodes) && (one.kind === 'agent_envelope' || one.accepted === true));

// The helpers of a message. `flow`: its segments without the helpers that have no place of their own, because they lie in the card of
// their team or because nothing was kept of them. A thought that such a one parts is one thought.
export function createStoredCrew(deps) {
  const { helperCard, crewCard } = createCrewCards(deps);
  // Claude Code keeps a record of its agents, with what they came to.
  const recordCard = record => {
    const card = helperCard({ type: 'subagent', toolCallId: record.toolUseId, driver: 'claude', task: record.task, role: record.roleLabel || record.roleId, result: record.result, resultTruncated: record.resultTruncated, resultChars: record.resultChars,
      status: record.ok === true ? 'done' : record.interrupted || record.status === 'interrupted' ? 'cancelled' : 'error' });
    card.show(true); return card.d;
  };
  function storedCrew({ segments, records, tools, over }) {
    const recorded = new Map(records.map(record => [String(record.toolUseId || ''), record])), teams = new Set(), members = new Map(), away = new Set(), flow = [];
    for (const segment of segments) {
      const team = segment.workflowId;
      if (segment.type === 'workflow') teams.add(team);
      if (segment.type !== 'subagent' || recorded.has(String(segment.toolCallId || ''))) continue;
      // Nobody tells this message how one in the background went on after its turn: the card of the team stands for it.
      if (typeof segment.task !== 'string' || segment.status === 'background' && team) away.add(segment);
      else if (teams.has(team)) { away.add(segment); members.set(team, [...(members.get(team) || []), segment]); }
    }
    for (const segment of segments) {
      const last = flow.at(-1);
      if (away.has(segment)) continue;
      if (segment.type === 'thinking' && last?.type === 'thinking') flow[flow.length - 1] = { ...last, text: String(last.text || '') + String(segment.text || '') }; else flow.push(segment);
    }
    function draw(facts, crewed) {
      const other = key => segments.find(one => one.type === 'subagent' && one.agentKey === key && one.workflowId === facts.workflowId), card = helperCard({ ...facts }, { crewed, called: key => other(key) && nameOf(other(key)) || key }); card.show(over); return card;
    }
    function helper(segment) {
      const record = recorded.get(String(segment.toolCallId || ''));
      return record ? recordCard(record) : draw(segment).d;
    }
    function team(segment) {
      const card = crewCard({ ...segment }); card.show(over);
      // The next try can have no card: it still worked in the background when the turn ended.
      const next = one => segments.findLast(other => other.type === 'subagent' && other.agentKey === one.agentKey && other.workflowId === one.workflowId) !== one;
      for (const one of members.get(segment.workflowId) || []) card.add(draw(one.agentKey && next(one) ? { ...one, superseded: true } : one, true));
      for (const call of tools.values()) for (const one of reports(call.result)) if (String(one.runId) === String(segment.workflowId || '')) card.report(one, call.input);
      return card.d;
    }
    return { flow, helper, team, left: () => { const seen = new Set(flow.filter(segment => segment.type === 'subagent').map(segment => recorded.get(String(segment.toolCallId || '')))); return records.filter(record => !seen.has(record)); } };
  }
  return { storedCrew, recordCard };
}

// The helpers of a turn that runs, in the row `live`: live.helpers and live.crews, by the number of the helper and of the run.
export function createLiveCrew(deps) {
  const { helperCard, crewCard, nodeWords } = createCrewCards(deps), { t, keepPlace = () => {} } = deps;   // keepPlace: before a card changes its height, for who reads below it (chat-scroll.js)
  const PROGRESS = {
    subagent_progress: evt => [evt.noteCode && t('chat.subagent.note.' + evt.noteCode, { chars: Number(evt.chars) || 0, secs: Number(evt.secs) || 0, reason: String(evt.reason || '') }) || evt.note || t('chat.subagent.generating', { chars: Number(evt.chars) || 0 })],
    subagent_no_progress: evt => [t('turnActivity.subagent.stalled', { p1: Number(evt.count) || 0 }), 'warn'],
    adaptive_tool_budget: evt => [t('turnActivity.subagent.budget', { p1: Number(evt.previousLimit) || 0, p2: Number(evt.nextLimit) || 0 })],
    compact: evt => [t(evt.phase === 'failed' ? 'chat.agentCompactFailed' : evt.afterTokens != null ? 'chat.agentCompacted' : 'chat.agentCompacting')],
  };
  // A new round can use the same call or workflow id again.
  const restarts = (card, evt) => evt.state === 'start' && card?.d.traceId && evt.traceId && card.d.traceId !== evt.traceId;
  function handleSubagentEvent(evt, live) {
    const id = String(evt.type === 'subagent' ? evt.id || '' : evt.subagentId || ''), helper = live.helpers.get(id);
    if (PROGRESS[evt.type]) { if (['running', 'background'].includes(helper?.facts.status)) { keepPlace(); helper.say(...PROGRESS[evt.type](evt)); } return; }
    keepPlace();
    if (evt.state === 'start') {
      if (helper && !restarts(helper, evt)) return;
      const facts = { type: 'subagent', toolCallId: id, status: 'running', ...helperSegmentFacts(evt), ...(evt.background === true ? { background: true } : {}) }, team = live.crews.get(facts.workflowId);
      const other = key => [...live.helpers.values()].find(one => one.facts.agentKey === key && one.facts.workflowId === facts.workflowId)?.facts;
      const card = helperCard(facts, { crewed: Boolean(team), called: key => other(key) && nameOf(other(key)) || key }); card.show();
      card.d.traceId = evt.traceId || team?.d.traceId;
      if (team) team.add(card); else live.narrative.append(card.d);
      live.helpers.set(id, card);
    } else if (!helper) return;
    else if (evt.state === 'background') { helper.facts.status = 'background'; helper.show(); }
    else if (evt.state === 'retry') helper.say(t('chat.subagent.retrying', { attempt: evt.attempt || '', max: evt.maxAttempts || '', reason: String(evt.error || evt.reason || '').slice(0, 80) }));
    else if (evt.state === 'end') {
      const { facts } = helper; settleHelperSegment(facts, evt);
      if (facts.driver === 'claude') { facts.result = evt.result; facts.resultTruncated = evt.resultTruncated; }   // the thread has it in the record of the agent
      helper.show();
    }
  }
  const CREW = {
    heartbeat: (evt, crew) => t('workflow.run.heartbeat', { done: crew.done, total: Number(evt.totalNodes) || crew.facts.nodeCount || 0, seconds: Math.max(1, Math.round((Number(evt.elapsedMs) || 0) / 1000)) }),   // who does what stand the lines in the card
    node_wrapup_requested: (evt, crew) => t('workflow.run.wrapUpRequested', { nodeId: crew.called(evt.nodeId) }),
    node_wrapup_forced: (evt, crew) => t({ hard_cap: 'workflow.run.wrapUpForcedCap', quiet: 'workflow.run.wrapUpForcedQuiet' }[evt.reason] || 'workflow.run.wrapUpForced', { nodeId: crew.called(evt.nodeId) }),   // which limit it was; older events do not say it
    node_retry: (evt, crew) => t('workflow.run.retry', { nodeId: crew.called(evt.nodeId), attempt: evt.attempt || 0, maxRetries: evt.maxRetries || 0 }),
    node_loop: (evt, crew) => t('workflow.run.loop', { nodeId: crew.called(evt.nodeId), iteration: evt.iteration || 0, maxIterations: evt.maxIterations || 0, count: evt.noProgressCount || 0 }),
    node_end: (evt, crew) => t('workflow.run.progress', { done: crew.done, total: Number(evt.totalNodes) || crew.facts.nodeCount || 0, nodeId: crew.called(evt.nodeId), status: evt.status ? nodeWords(evt.status) : t('workflow.run.endedDefault') }),
  };
  function handleAgentWorkflowEvent(evt, live) {
    keepPlace();
    const id = String(evt.id || 'workflow'), previous = live.crews.get(id), known = restarts(previous, evt) ? null : previous;
    const facts = known?.facts || { type: 'workflow', workflowId: id, status: 'running', eventCount: 0, concurrency: Number(evt.concurrency) || 0 };
    noteCrewEvent(facts, evt);
    const crew = known || Object.assign(crewCard(facts), { done: 0, settled: new Set() });   // also one that began in an earlier turn and is heard of again: the thread has a card for it
    if (!known) { crew.d.traceId = evt.traceId; live.crews.set(id, crew); live.narrative.append(crew.d); }
    const judged = evt.state === 'node_end' ? crew.judge(evt) : null;
    if (evt.state === 'node_end') crew.settled.add(evt.nodeId);
    crew.done = Math.max(crew.done, crew.settled.size, Number(evt.completedNodes) || 0);
    if (!known || facts.state === 'run_paused' || ['run_resumed', 'end'].includes(evt.state)) crew.show(); else if (judged?.facts.status === 'cancelled') return;   // he has stopped it: in a moment the card says so
    else if (CREW[evt.state]) crew.say(CREW[evt.state](evt, crew), facts.background ? 'running' : '');
  }
  // The turn (or one round of it) is over. Nobody works on for it, except in the background, and of that the card of the team tells.
  function endCrew(live) {
    if (live.helpers.size || live.crews.size) keepPlace();
    for (const helper of live.helpers.values()) {
      if (helper.over) continue;
      helper.over = true;
      if (helper.facts.status !== 'running') helper.show(true);
      else if (!helper.facts.background) { helper.facts.status = 'cancelled'; helper.show(true); }
      else if (live.crews.has(helper.facts.workflowId) && !personAt(helper.d)) helper.d.remove();
      else { helper.facts.status = 'background'; helper.show(true); }
    }
    for (const crew of live.crews.values()) if (['running', 'paused'].includes(crew.facts.status)) { crew.facts.status = crew.facts.background ? 'background' : 'cancelled'; crew.show(true); }
  }
  function reportCrew(live, result, input) { for (const one of reports(result)) { keepPlace(); live.crews.get(String(one.runId))?.report(one, input); } }
  return { handleSubagentEvent, handleAgentWorkflowEvent, endCrew, reportCrew };
}
