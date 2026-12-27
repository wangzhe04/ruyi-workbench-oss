// The helpers of a turn and the teams they work in: their cards while the turn runs, and the ones that are drawn from the thread.
import { stewardShortTitle } from './util.js';

export function createStoredHelpers({ el, t, wrapPreWithCopy, narrativeSemanticCard }) {
  // A helper that has no record of its own (everything but the agents of Claude Code): what its segment says, in the words of the
  // running card (chat-stream-runtime.js handleSubagentEvent). Its single tools are not kept.
  function renderStoredHelper(segment, segments) {
    const status = String(segment.status || ''), ok = status === 'done', failed = status === 'error', behind = status === 'running' && segment.background === true, away = status === 'background';
    const card = el('details', ['subagent-card', ok && 'sa-ok', (failed || status === 'cancelled') && 'sa-err', behind && 'sa-background'].filter(Boolean).join(' '));
    card.open = failed;
    if (segment.agentKey) { card.dataset.agentKey = String(segment.agentKey); card.title = String(segment.agentKey); }
    const said = ok || failed ? `${t(ok ? 'chat.subagent.done' : 'status.failed')} · ${t('chat.subagent.resultChars', { chars: Number(segment.resultChars) || 0 })}`
      : t(behind ? 'chat.agentBackground' : away ? 'chat.helperWentOn' : status === 'running' ? 'chat.subagent.running' : 'chat.nativeAgentInterrupted');
    const who = [segment.role, segment.model].filter(Boolean).map(name => ` · ${name}`), limited = segment.roleClamped ? t('chat.subagent.roleClamped') : '';
    const nameOf = key => { const other = segments.find(one => one.type === 'subagent' && one.agentKey === key && one.workflowId === segment.workflowId); return other && (other.role || helperTask(other.task).slice(0, 20)) || key; };
    const waits = Array.isArray(segment.dependsOn) && segment.dependsOn.length ? t('chat.subagent.dependsOn', { deps: segment.dependsOn.map(nameOf).join(', ') }) : '';
    const head = el('summary', 'subagent-head');
    head.append(el('span', 'sa-icon', '🤖'), el('span', 'sa-title', t('chat.subtask', { desc: helperTask(segment.task) || t('chat.noDescription') })),
      el('span', `sa-status ${ok ? 'ok' : behind ? 'running' : away || status === 'running' ? '' : 'err'}`.trim(), `${said}${segment.role ? who.shift() : ''}${limited}${who.join('')}${segment.driver === 'claude' ? t('chat.claudeNative') : ''}${waits}`));
    const body = el('div', 'subagent-body');
    if (segment.result) {
      const wrap = el('div', 'sa-result');
      wrap.append(el('div', 'sa-result-label', t(ok ? 'chat.subtaskConclusion' : 'chat.subtaskError')), wrapPreWithCopy(el('pre', 'sa-result-text', String(segment.result))));
      if (segment.resultTruncated) wrap.append(el('div', 'sa-result-note', t('chat.resultTooLong')));
      body.append(wrap);
    }
    card.append(head, body);
    return card;
  }
  const helperTask = task => { const words = String(task || '').replace(/\s+/g, ' ').trim(); return words.length > 40 ? words.slice(0, 40) + '…' : words; };
  // What came back from a team of helpers: the result of the tool that started run `runId`, and that call.
  function crewEnvelope(runId, tools) {
    for (const call of (tools ? tools.values() : [])) {
      const r = call && call.result;
      if (r && typeof r === 'object' && r.kind === 'agent_envelope' && String(r.runId || '') === String(runId || '')) return { envelope: r, call };
    }
    return null;
  }
  // Which card a helper gets: its record, its segment, or none. None if the card of its team lists it with its result already, if it
  // went on in the background after its turn (nobody tells this message how that ended, and the card of the team stands for it), and in
  // chats of before, where nothing about it was kept.
  function helperCard(segment, nativeAgents, tools, segments = []) {
    const record = nativeAgents.get(String(segment.toolCallId || ''));
    if (record) return () => renderStaticNativeAgent(record);
    if (typeof segment.task !== 'string' || segment.status === 'background' && segment.workflowId) return null;
    const nodes = segment.workflowId ? crewEnvelope(segment.workflowId, tools)?.envelope.nodes : null;
    return Array.isArray(nodes) && nodes.some(node => segment.agentKey && [node.nodeId, node.agentKey].includes(segment.agentKey)) ? null : () => renderStoredHelper(segment, segments);
  }
  function renderStaticNativeAgent(record) {
    const ok = record && record.ok === true;
    const interrupted = record && (record.interrupted || record.status === 'interrupted');
    const d = el('details', `subagent-card ${ok ? 'sa-ok' : 'sa-err'}`);
    d.open = !ok;
    const sum = el('summary', 'subagent-head');
    const task = String(record && record.task || '').replace(/\s+/g, ' ').trim();
    const taskShort = stewardShortTitle(task, 40);
    const roleTag = record && (record.roleLabel || record.roleId) ? ` · ${record.roleLabel || record.roleId}` : '';
    const driverTag = t('chat.claudeNative');
    sum.append(
      el('span', 'sa-icon', '🤖'),
      el('span', 'sa-title', t('chat.subtask', { desc: taskShort || t('chat.noDescription') })),
      el('span', `sa-status ${ok ? 'ok' : 'err'}`, `${ok ? t('chat.nativeAgentCompleted') : (interrupted ? t('chat.nativeAgentInterrupted') : t('status.failed'))}${roleTag}${driverTag}`),
    );
    d.appendChild(sum);
    const body = el('div', 'subagent-body');
    if (record && record.result) {
      const wrap = el('div', 'sa-result');
      wrap.appendChild(el('div', 'sa-result-label', ok ? t('chat.subtaskConclusion') : t('chat.subtaskError')));
      const pre = el('pre', 'sa-result-text', record.result);
      wrap.appendChild(wrapPreWithCopy(pre));
      if (record.resultTruncated) wrap.appendChild(el('div', 'sa-result-note', t('chat.resultTooLong')));
      body.appendChild(wrap);
    }
    d.appendChild(body);
    return d;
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
  return { helperCard, renderStaticNativeAgent, narrativeWorkflowCard };
}

// A helper that was at work when its turn ended does not go on. One in the background does: that of a team reports later (the card of
// the team, background-tray.js), of one that a command line program sent there nothing more is heard, and its card says so, as after a reload.
export function stopHelpers(live, t) {
  for (const helper of (live?.subCards || new Map()).values()) {
    const away = helper.d.classList.contains('sa-background');
    if (helper.settled || !helper.status || away && !helper.unheard) continue;
    if (away) { helper.settled = true; helper.d.classList.remove('sa-background'); helper.status.classList.remove('running'); }
    const words = t(away ? 'chat.helperWentOn' : 'chat.nativeAgentInterrupted');
    helper.status.textContent = `${words}${helper.roleTag || ''}${helper.tierTag || ''}${helper.modelTag || ''}${helper.driverTag || ''}${helper.dependencyTag || ''}`;
    if (away) continue;
    helper.status.classList.remove('ok', 'running', 'warn'); helper.status.classList.add('err'); helper.d.classList.add('sa-err');
  }
}

export function createLiveCrew({ el, t, wrapPreWithCopy }) {
  function isNativeClaudeBackgroundAck(evt) {
    if (!evt || evt.native !== true || evt.engine !== 'claude' || typeof evt.result !== 'string') return false;
    const text = evt.result;
    return /\b(?:async|background)\s+(?:agent|task)\b[\s\S]{0,160}\b(?:launched|started|running)\b/i.test(text)
      || /\b(?:agentId|output_file)\s*[:=]/i.test(text)
      || /\b(?:agent|task)\b[\s\S]{0,160}\bworking in the background\b/i.test(text)
      || /(?:后台|异步)(?:代理|任务)?.{0,40}(?:已启动|运行中)/.test(text);
  }

  function handleSubagentEvent(evt, live) {
    const id = evt.id || '';
    if (evt.type === 'subagent_progress') {
      // v1.4.6 (C): keyed by subagentId (not id); refresh the sub-card head with the streamed-text milestone
      // so a long tool-less Claude sub-turn shows "生成中 · N 字" instead of a silent stall until the ✓/✗.
      const host = live.subCards.get(evt.subagentId);
      if (host && host.status) host.status.textContent = `${(evt.noteCode && t('chat.subagent.note.' + evt.noteCode, { chars: Number(evt.chars) || 0, secs: Number(evt.secs) || 0, reason: String(evt.reason || '') })) || evt.note || t('chat.subagent.generating', { chars: Number(evt.chars) || 0 })}${host.roleTag || ''}${host.tierTag || ''}${host.modelTag || ''}${host.driverTag || ''}${host.dependencyTag || ''}`;
      return;
    }
    if (evt.type === 'subagent_no_progress' || evt.type === 'adaptive_tool_budget') {
      // 112b: 与 subagent_progress 同一条状态行,同样按 subagentId 定位(不是 id)。
      const host = live.subCards.get(String(evt.subagentId || ''));
      if (!host || !host.status) return;
      const tags = `${host.roleTag || ''}${host.tierTag || ''}${host.modelTag || ''}${host.driverTag || ''}${host.dependencyTag || ''}`;
      if (evt.type === 'subagent_no_progress') {
        host.status.textContent = t('turnActivity.subagent.stalled', { p1: Number(evt.count) || 0 }) + tags;
        host.status.classList.remove('ok', 'err'); host.status.classList.add('warn');
      } else {
        host.status.textContent = t('turnActivity.subagent.budget', { p1: Number(evt.previousLimit) || 0, p2: Number(evt.nextLimit) || 0 }) + tags;
      }
      return;
    }
    if (evt.state === 'start') {
      if (live.subCards.has(id)) return; // idempotent (a duplicate start should never re-open)
      const d = el('details', 'subagent-card'); d.open = false; // collapsed by default (spec)
      const sum = el('summary', 'subagent-head');
      const task = String(evt.task || '').replace(/\s+/g, ' ').trim();
      const taskShort = task.length > 40 ? task.slice(0, 40) + '…' : task;
      // 安全走查 S3:项目角色被线程权限夹过时,卡片显示的是夹后的档位(evt.toolTier 已是夹后值),并如实注明。
      const tierTag = evt.agentKey ? (evt.roleClamped ? t('chat.subagent.roleClamped') : '') : (evt.toolTier ? ` · ${evt.toolTier}` : '') + (evt.roleClamped ? t('chat.subagent.roleClamped') : '');
      const roleTag = (evt.roleLabel || evt.roleId) ? ` · ${evt.roleLabel || evt.roleId}` : '';
      const modelTag = evt.model ? ` · ${evt.model}` : '';
      const driverTag = evt.native && evt.engine === 'claude' ? t('chat.claudeNative') : '';
      // 有角色名就说角色名；编号（[api]）和档位（exec）是内部的词，留在悬停提示里。
      const keyTag = '';
      if (evt.agentKey) { d.dataset.agentKey = String(evt.agentKey); d.title = [evt.agentKey, evt.toolTier].filter(Boolean).join(' · '); }
      const nameOf = key => [...live.subCards.values()].find(card => card.d.dataset.agentKey === String(key))?.name || String(key);
      const dependencyTag = Array.isArray(evt.dependsOn) && evt.dependsOn.length ? t('chat.subagent.dependsOn', { deps: evt.dependsOn.map(nameOf).join(', ') }) : '';
      sum.append(
        el('span', 'sa-icon', '🤖'),
        el('span', 'sa-title', `${keyTag}${t('chat.subtask',{desc:taskShort||t('chat.noDescription')})}`),
        el('span', 'sa-status', `${t('chat.subagent.running')}${roleTag}${tierTag}${modelTag}${driverTag}${dependencyTag}`),
      );
      d.appendChild(sum);
      const body = el('div', 'subagent-body');
      d.appendChild(body);
      live.toolsWrap.appendChild(d);
      live.subCards.set(id, { d, body, status: sum.querySelector('.sa-status'), tierTag, roleTag, modelTag, driverTag, dependencyTag, unheard: evt.native === true && evt.engine !== 'claude', name: String(evt.roleLabel || '') || taskShort.slice(0, 20) });
      if (evt.background === true) {
        // 代理模式 v2:后台 run 的节点 —— 卡片标成后台样式;回合结束它照跑,结果经后台任务条/信封送达。
        d.classList.add('sa-background'); d.dataset.behind = 'true';   // also when it has come to its end (turn-words.js thoughtGoesOn)
        const st = sum.querySelector('.sa-status');
        if (st) { st.textContent = t('chat.agentBackground') + `${roleTag}${tierTag}${modelTag}${driverTag}${dependencyTag}`; st.classList.add('running'); }
      }
      return;
    }
    if (evt.state === 'background') {
      const host = live.subCards.get(id);
      if (host) {
        host.d.classList.add('sa-background');
        if (host.status) {
          host.status.textContent = `${t('chat.claudeBackgroundRunning')}${host.roleTag || ''}${host.tierTag || ''}${host.modelTag || ''}${host.driverTag || ''}${host.dependencyTag || ''}`;
          host.status.classList.remove('ok', 'err');
          host.status.classList.add('running');
        }
      }
      return;
    }
    if (evt.state === 'retry') {
      // v1.4.5: a Claude/CLI sub-agent's transient failure is being retried inline (bounded). Surface it
      // on the card head so the user sees "retrying" rather than a silent stall before the final ✓/✗.
      const host = live.subCards.get(id);
      if (host && host.status) host.status.textContent = t('chat.subagent.retrying', { attempt: evt.attempt || '', max: evt.maxAttempts || '', reason: (String(evt.error || evt.reason || '')).slice(0, 80) });
      return;
    }
    if (evt.state === 'end') {
      const host = live.subCards.get(id);
      if (!host) return;
      const ok = evt.ok === true;
      const backgroundAck = ok && isNativeClaudeBackgroundAck(evt);
      host.settled = true;
      host.d.classList.remove('sa-background', 'sa-ok', 'sa-err');
      host.d.classList.add(backgroundAck ? 'sa-background' : (ok ? 'sa-ok' : 'sa-err'));
      // Native Claude Agent/Task calls do not stream the child's internal tool events through the
      // parent CLI. The tool_result is either a real conclusion or a background-launch receipt.
      // Keep it visible and distinguish those states; textContent preserves the normal XSS boundary.
      if (typeof evt.result === 'string' && evt.result) {
        if (!host.resultWrap) {
          host.resultWrap = el('div', 'sa-result');
          host.resultLabel = el('div', 'sa-result-label');
          host.resultPre = el('pre', 'sa-result-text');
          host.resultWrap.append(host.resultLabel, wrapPreWithCopy(host.resultPre));
          host.body.appendChild(host.resultWrap);
        }
        host.resultLabel.textContent = backgroundAck ? t('chat.claudeCliReceipt') : (ok ? t('chat.subtaskConclusion') : t('chat.subtaskError'));
        host.resultPre.textContent = evt.result;
        if (evt.resultTruncated) {
          const note = el('div', 'sa-result-note', t('chat.resultTooLong'));
          if (host.resultNote) host.resultNote.replaceWith(note);
          else host.resultWrap.appendChild(note);
          host.resultNote = note;
        }
      }
      if (host.status) {
        const chars = Number(evt.resultChars) || 0;
        host.status.textContent = backgroundAck
          ? `${t('chat.subagent.backgroundHandedOff')}${host.roleTag || ''}${host.tierTag}${host.modelTag || ''}${host.driverTag || ''}${host.dependencyTag || ''}`
          : `${ok ? t('chat.subagent.done') : t('status.failed')} · ${t('chat.subagent.resultChars', { chars })}${host.roleTag || ''}${host.tierTag}${host.modelTag || ''}${host.driverTag || ''}${host.dependencyTag || ''}`;
        host.status.classList.remove('running', 'ok', 'err');
        host.status.classList.add(backgroundAck ? 'running' : (ok ? 'ok' : 'err'));
      }
      if (!ok) host.d.open = true; // surface a failed sub-turn automatically
    }
  }
// v0.9-S6 (子代理): render/close the nested sub-agent card. `start` opens a collapsed <details> with an accent
// left bar and a 「🤖 子任务：<task 前 40 字>」head; its `body` hosts the sub-turn's nested tool cards (routed by
// subagentId in the tool_use/tool_result handlers). `end` stamps the head with ✓/✗ + a short conclusion note.
// The card lives in live.toolsWrap so it sits with the turn's other tool activity, and is tracked in
// live.subCards keyed by the subagentId so tool events find their host.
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
    live.toolsWrap.appendChild(d);
    live.workflowCards.set(id, { d, status: sum.querySelector('.sa-status'), done: 0, total: Number(evt.nodeCount) || 0 });
    return;
  }
  const host = live.workflowCards.get(id); if (!host) return;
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
  return { handleSubagentEvent, handleAgentWorkflowEvent };
}
