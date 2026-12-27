// The helpers of a turn. One card for a helper: what it was given, who it is, how it goes, its steps while it works and what it came to.
// The same function draws it while the turn runs and in the thread, from what is stored of a helper (a segment of turn-segments.js: `facts`).
// The card of a team has two drawings yet.
import { helperSegmentFacts, settleHelperSegment } from './turn-segments.js';
import { ownCard } from './turn-folds.js';
import { stewardShortTitle } from './util.js';

const taskWords = task => stewardShortTitle(String(task || '').replace(/\s+/g, ' '), 40);
// Claude Code answers at once when it has sent an agent into the background. That is a receipt, not what the agent came to.
function isNativeClaudeBackgroundAck({ driver, status, result }) {
  if (driver !== 'claude' || status !== 'done' || !result) return false;
  const text = String(result);
  return /\b(?:async|background)\s+(?:agent|task)\b[\s\S]{0,160}\b(?:launched|started|running)\b/i.test(text)
    || /\b(?:agentId|output_file)\s*[:=]/i.test(text)
    || /\b(?:agent|task)\b[\s\S]{0,160}\bworking in the background\b/i.test(text)
    || /(?:后台|异步)(?:代理|任务)?.{0,40}(?:已启动|运行中)/.test(text);
}

function createCrewCards({ el, t, wrapPreWithCopy }) {
  // nameOf(key): how another helper is called, for "waits for".
  function helperCard(facts, { nameOf = String } = {}) {
    const d = el('details', 'subagent-card'), head = el('summary', 'subagent-head'), status = el('span', 'sa-status'), body = el('div', 'subagent-body'), task = taskWords(facts.task);
    let found = [], foundSays = '';
    head.append(el('span', 'sa-icon', '🤖'), el('span', 'sa-title', t('chat.subtask', { desc: task || t('chat.noDescription') })), status);
    d.append(head, body); ownCard(d, `helper:${facts.toolCallId || facts.workflowId + '/' + facts.agentKey}`);
    if (facts.agentKey) { d.dataset.agentKey = facts.agentKey; d.title = facts.agentKey; }   // numbers of ours are for whoever looks closer
    if (facts.background) d.dataset.behind = 'true';   // it comes and ends when it likes, and cuts no thought in two (turn-words.js thoughtGoesOn)
    // Who it is stands behind every word on how it goes.
    function say(words, tone = facts.background ? 'running' : '') {
      status.textContent = [words, facts.role && ` · ${facts.role}`, facts.roleClamped && t('chat.subagent.roleClamped'), facts.model && ` · ${facts.model}`, facts.driver === 'claude' && t('chat.claudeNative'),
        facts.dependsOn?.length && t('chat.subagent.dependsOn', { deps: facts.dependsOn.map(nameOf).join(', ') })].filter(Boolean).join('');
      status.className = `sa-status ${tone}`.trim();
    }
    // over: the turn has ended, so nothing more is heard here of one that the engine has sent into the background.
    function show(over = false) {
      const at = facts.status, sent = isNativeClaudeBackgroundAck(facts), long = Number.isFinite(facts.resultChars) ? ' · ' + t('chat.subagent.resultChars', { chars: facts.resultChars }) : '';
      const [words, tone] = at === 'background' || sent ? over ? [t('chat.helperWentOn'), ''] : [t(sent ? 'chat.subagent.backgroundHandedOff' : 'chat.claudeBackgroundRunning'), 'running']
        : at === 'done' ? [t('chat.subagent.done') + long, 'ok'] : at === 'error' ? [t('status.failed') + long, 'err'] : at === 'cancelled' ? [t('chat.nativeAgentInterrupted'), 'err']
        : facts.background ? [t('chat.agentBackground'), 'running'] : [t('chat.subagent.running'), ''];
      say(words, tone);
      for (const [name, on] of [['sa-ok', tone === 'ok'], ['sa-err', tone === 'err'], ['sa-background', tone === 'running']]) d.classList.toggle(name, on);
      if (at === 'error' && !d.hisWay) d.open = true;
      showFound(t(sent ? 'chat.claudeCliReceipt' : at === 'error' ? 'chat.subtaskError' : 'chat.subtaskConclusion'));
    }
    function showFound(label) {
      const says = JSON.stringify([label, facts.result, facts.resultTruncated]); if (says === foundSays) return;
      for (const node of found) node.remove(); found = []; foundSays = says;
      if (facts.result) {
        const wrap = el('div', 'sa-result'); wrap.append(el('div', 'sa-result-label', label), wrapPreWithCopy(el('pre', 'sa-result-text', String(facts.result))));
        if (facts.resultTruncated) wrap.append(el('div', 'sa-result-note', t('chat.resultTooLong')));
        found.push(wrap);
      }
      body.append(...found);
    }
    return { d, body, facts, say, show };
  }

  return { helperCard };
}

// The helpers of a message. `flow`: its segments without the helpers that are not drawn. A thought that such a one parts is one thought.
export function createStoredCrew(deps) {
  const { helperCard } = createCrewCards(deps), { el, t, narrativeSemanticCard } = deps;
  // Claude Code keeps a record of its agents, with what they came to.
  const recordCard = record => {
    const card = helperCard({ type: 'subagent', toolCallId: record.toolUseId, driver: 'claude', task: record.task, role: record.roleLabel || record.roleId, result: record.result, resultTruncated: record.resultTruncated, resultChars: record.resultChars,
      status: record.ok === true ? 'done' : record.interrupted || record.status === 'interrupted' ? 'cancelled' : 'error' });
    card.show(true); return card.d;
  };
  // What came back from a team of helpers: the result of the tool that started run `runId`, and that call.
  function crewEnvelope(runId, tools) {
    for (const call of (tools ? tools.values() : [])) {
      const r = call && call.result;
      if (r && typeof r === 'object' && r.kind === 'agent_envelope' && String(r.runId || '') === String(runId || '')) return { envelope: r, call };
    }
    return null;
  }
  // 代理模式 v2:provider 编排的静态重绘 —— 工作流状态卡下挂交付信封(从同回合 toolCalls 里按 runId 找
  // orchestrate_agents 的结果,信封是持久化进消息的唯一形状),每个节点一张折叠小卡:摘要 + 产物路径 + 错误。
  function narrativeWorkflowCard(segment, tools) {
    const card = narrativeSemanticCard(segment);
    const { envelope, call } = crewEnvelope(segment.workflowId, tools) || {};
    if (!envelope || !Array.isArray(envelope.nodes) || !envelope.nodes.length) return card;
    const input = Array.isArray(call.input?.nodes) ? call.input : call.input?.arguments;   // 派活时写的任务：信封里只有编号
    const asked = new Map((Array.isArray(input?.nodes) ? input.nodes : []).map(n => [String(n?.id || ''), n]));
    const list = el('div', 'subagent-body');
    for (const node of envelope.nodes) {
      const ok = node.status === 'succeeded';
      const bad = node.status === 'failed' || node.status === 'rejected' || node.status === 'blocked';
      const d = el('details', `subagent-card ${ok ? 'sa-ok' : (bad ? 'sa-err' : '')}`);
      d.open = bad;
      const sum = el('summary', 'subagent-head');
      // 说人：角色名，没有就用任务的开头；内部编号留在悬停提示里。
      const task = String(asked.get(String(node.nodeId || ''))?.task || '').replace(/\s+/g, ' ').trim();
      d.title = String(node.nodeId || node.agentKey || '');
      sum.append(
        el('span', 'sa-icon', '🤖'),
        el('span', 'sa-title', (task.length > 40 ? task.slice(0, 40) + '…' : task) || String(node.role || node.nodeId || node.agentKey || '')),
        el('span', `sa-status ${ok ? 'ok' : (bad ? 'err' : '')}`, ok ? t('status.done') : (bad ? t('status.error') : String(node.status || ''))),
      );
      d.appendChild(sum);
      const body = el('div', 'subagent-body');
      if (node.summary) {
        const wrap = el('div', 'sa-result');
        wrap.appendChild(el('div', 'sa-result-label', t('chat.agentEnvelopeSummary')));
        wrap.appendChild(el('pre', 'sa-result-text', String(node.summary)));
        body.appendChild(wrap);
      }
      if (Array.isArray(node.artifacts) && node.artifacts.length) body.appendChild(el('div', 'sa-result-note', t('chat.agentEnvelopeArtifacts', { list: node.artifacts.join(', ') })));
      if (node.error) body.appendChild(el('div', 'msg-error', String(node.error)));
      d.appendChild(body);
      list.appendChild(d);
    }
    card.appendChild(list);
    return card;
  }
  function storedCrew({ segments, records, tools, over }) {
    const recorded = new Map(records.map(record => [String(record.toolUseId || ''), record])), away = new Set(), drawn = new Set(), flow = [];
    for (const segment of segments) {
      const team = segment.workflowId;
      if (segment.type !== 'subagent' || recorded.has(String(segment.toolCallId || ''))) continue;
      // Not one whose team lists it with its result already, and not one in the background: nobody tells this message how it went on
      // after its turn, and the card of the team stands for it.
      const nodes = team ? crewEnvelope(team, tools)?.envelope.nodes : null, listed = Array.isArray(nodes) && nodes.some(node => segment.agentKey && [node.nodeId, node.agentKey].includes(segment.agentKey));
      if (typeof segment.task !== 'string' || segment.status === 'background' && team || listed) away.add(segment);
    }
    for (const segment of segments) {
      const last = flow.at(-1);
      if (away.has(segment)) continue;
      if (segment.type === 'thinking' && last?.type === 'thinking') flow[flow.length - 1] = { ...last, text: String(last.text || '') + String(segment.text || '') }; else flow.push(segment);
    }
    function draw(facts) {
      const nameOf = key => { const other = segments.find(one => one.type === 'subagent' && one.agentKey === key && one.workflowId === facts.workflowId); return other && (other.role || taskWords(other.task).slice(0, 20)) || key; };
      const card = helperCard({ ...facts }, { nameOf }); card.show(over); return card;
    }
    function helper(segment) {
      const record = recorded.get(String(segment.toolCallId || '')); drawn.add(record);
      return record ? recordCard(record) : draw(segment).d;
    }
    return { flow, helper, team: segment => narrativeWorkflowCard(segment, tools), left: () => records.filter(record => !drawn.has(record)) };
  }
  return { storedCrew, recordCard };
}

// The helpers of a turn that runs, in the row `live`: live.helpers, by the number of the helper.
export function createLiveCrew(deps) {
  const { helperCard } = createCrewCards(deps), { el, t } = deps;
  const PROGRESS = {
    subagent_progress: evt => [evt.noteCode && t('chat.subagent.note.' + evt.noteCode, { chars: Number(evt.chars) || 0, secs: Number(evt.secs) || 0, reason: String(evt.reason || '') }) || evt.note || t('chat.subagent.generating', { chars: Number(evt.chars) || 0 })],
    subagent_no_progress: evt => [t('turnActivity.subagent.stalled', { p1: Number(evt.count) || 0 }), 'warn'],
    adaptive_tool_budget: evt => [t('turnActivity.subagent.budget', { p1: Number(evt.previousLimit) || 0, p2: Number(evt.nextLimit) || 0 })],
    compact: evt => [t(evt.phase === 'failed' ? 'chat.agentCompactFailed' : evt.afterTokens != null ? 'chat.agentCompacted' : 'chat.agentCompacting')],
  };
  function handleSubagentEvent(evt, live) {
    const id = String(evt.type === 'subagent' ? evt.id || '' : evt.subagentId || ''), helper = live.helpers.get(id);
    if (PROGRESS[evt.type]) { if (['running', 'background'].includes(helper?.facts.status)) helper.say(...PROGRESS[evt.type](evt)); return; }
    if (evt.state === 'start') {
      if (helper) return;
      const facts = { type: 'subagent', toolCallId: id, status: 'running', ...helperSegmentFacts(evt), ...(evt.background === true ? { background: true } : {}) };
      const nameOf = key => { const other = [...live.helpers.values()].find(one => one.facts.agentKey === key && one.facts.workflowId === facts.workflowId)?.facts; return other && (other.role || taskWords(other.task).slice(0, 20)) || key; };
      const card = helperCard(facts, { nameOf }); card.show();
      live.narrative.append(card.d);
      live.helpers.set(id, card);
    } else if (!helper) return;
    else if (evt.state === 'background') { helper.facts.status = 'background'; helper.show(); }
    else if (evt.state === 'retry') helper.say(t('chat.subagent.retrying', { attempt: evt.attempt || '', max: evt.maxAttempts || '', reason: String(evt.error || evt.reason || '').slice(0, 80) }));
    else if (evt.state === 'end') {
      const { facts } = helper; settleHelperSegment(facts, evt);
      if (facts.driver === 'claude') { facts.result = evt.result; facts.resultTruncated = evt.resultTruncated; if (evt.interrupted) facts.status = 'cancelled'; }   // the thread has it in the record of the agent
      helper.show();
    }
  }
function workflowStatusLabel(status) {
  const key = {
    running: 'workflow.node.running',
    succeeded: 'workflow.node.succeeded',
    failed: 'workflow.node.failed',
    waiting: 'workflow.node.waiting',
  }[status];
  return key ? t(key) : (status || t('workflow.run.endedDefault'));
}

function handleAgentWorkflowEvent(evt, live) {
  const id = evt.id || '';
  if (evt.state === 'start') {
    const d = el('details', 'subagent-card'); d.open = true;
    const sum = el('summary', 'subagent-head');
    const background = evt.background === true; // 代理模式 v2:后台 run —— 本回合不等待,卡片标后台样式
    sum.append(el('span', 'sa-icon', '🕸️'), el('span', 'sa-title', t('workflow.run.title', { count: evt.nodeCount || 0 })), el('span', 'sa-status', background ? t('workflow.run.background', { count: evt.concurrency || 1 }) : t('workflow.run.running', { count: evt.concurrency || 1 })));
    if (background) { d.classList.add('sa-background'); d.open = false; }
    d.appendChild(sum);
    // 正文先放一句说明；background-tray.js paintCrewCards 按 runId 认出这张卡，把它换成「一人一行：在做什么」。
    const body = el('div', 'subagent-body'); body.append(el('span', 'workflow-note', t('workflow.run.description'))); d.appendChild(body);
    if (id) d.dataset.crewRun = String(id);
    live.narrative.appendChild(d);
    live.crews.set(id, { d, status: sum.querySelector('.sa-status'), done: 0, total: Number(evt.nodeCount) || 0 });
    return;
  }
  const host = live.crews.get(id); if (!host) return;
  if (evt.state === 'heartbeat') {
    host.done = Math.max(host.done, Number(evt.completedNodes) || 0);
    host.status.textContent = t('workflow.run.heartbeat', {
      done: host.done, total: Number(evt.totalNodes) || host.total,
      seconds: Math.max(1, Math.round((Number(evt.elapsedMs) || 0) / 1000)),   // 谁在做什么由正文那几行说
    });
  } else if (evt.state === 'node_wrapup_requested') {
    host.status.textContent = t('workflow.run.wrapUpRequested', { nodeId: evt.nodeId || '' });
  } else if (evt.state === 'node_wrapup_forced') {
    host.status.textContent = t(evt.reason === 'hard_cap' ? 'workflow.run.wrapUpForcedCap' : (evt.reason === 'quiet' ? 'workflow.run.wrapUpForcedQuiet' : 'workflow.run.wrapUpForced'), { nodeId: evt.nodeId || '' });   // 说清是哪一种时限(总时长硬上限 / 收尾后没进展);老事件没有 reason 走原文案
  } else if (evt.state === 'node_retry') {
    host.status.textContent = t('workflow.run.retry', { nodeId: evt.nodeId || '', attempt: evt.attempt || 0, maxRetries: evt.maxRetries || 0 });
  } else if (evt.state === 'node_loop') {
    host.status.textContent = t('workflow.run.loop', { nodeId: evt.nodeId || '', iteration: evt.iteration || 0, maxIterations: evt.maxIterations || 0, count: evt.noProgressCount || 0 });
  } else if (evt.state === 'node_end') {
    host.done += 1;
    host.status.textContent = t('workflow.run.progress', { done: host.done, total: host.total, nodeId: evt.nodeId || '', status: workflowStatusLabel(evt.status) });
  } else if (evt.state === 'end') {
    const ok = evt.status === 'succeeded';
    host.d.classList.add(ok ? 'sa-ok' : 'sa-err');
    host.status.textContent = t('workflow.run.ended', { status: ok ? t('workflow.node.succeeded') : workflowStatusLabel(evt.status), succeeded: evt.succeeded || 0, failed: evt.failed || 0 });
    host.status.classList.add(ok ? 'ok' : 'err');
    if (ok) host.d.open = false;
  }
}
  // The turn (or one round of it) is over. Nobody works on for it, except in the background.
  function endCrew(live) {
    for (const helper of live.helpers.values()) {
      if (helper.over) continue;
      helper.over = true;
      if (helper.facts.status !== 'running') helper.show(true);
      else if (!helper.facts.background) { helper.facts.status = 'cancelled'; helper.show(true); }
    }
  }
  return { handleSubagentEvent, handleAgentWorkflowEvent, endCrew };
}
