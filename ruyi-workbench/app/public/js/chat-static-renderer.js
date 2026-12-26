'use strict';

// 33 号文 §4：子代理卡摘要的截短走 util.js 的【唯一口径】（按码点数，不再 slice 切半代理对）。
// 本模块此前零 import（一切靠 deps 注入，为 vm 直跑留门）；这里只引一个无状态纯字符串函数 ——
// 它是 util.js 里的叶子实现，注入路线需要动 app.js 的 deps 对象，而组合根已无行余量。
import { createPressGuard } from './prompt-press.js';
import { stewardShortTitle } from './util.js';
// 151 阶段 1E：历史消息的记忆尾标与实时回合同一个纯模块（同一样式、同一份文案），同样不经组合根注入。
import { appendStaticMemoryBadge } from './memory-check-badge.js';
import { withReadAloud } from './read-aloud.js';
// A failed tool_call card names the tool that was meant (pure leaf function, no deps).
import { toolCardName } from './chat-render-primitives.js';
import { describePermission } from './permission-summary.js';
import { motionTitle } from './motion-card.js';
import { splitTurnFailure, turnErrorView } from './turn-error.js';
import { givenTo, namedQuestion } from './direct-question.js';
import { planEndedWithTurn, turnTouched } from './turn-narrative.js';
import { unnamedPrivacyFailure } from './privacy-failure.js';
import { folderNoteLine } from './folder-wait.js';

// 回合先没了的计划：没有人驳回过它，卡上写「已取消」和同一句「已失效」（实时那张也是，tool-runtime.js）。
const planAsItStands = (plan, t) => (plan.status === 'rejected' && planEndedWithTurn(plan.note) ? { ...plan, status: 'cancelled', note: t('plan.result.expired') } : plan);

// 卡头上「·」后面那一小段：权限说工具（动作任务说它的标题），工作流说节点数，账本说进度。
function narrativeDetail(type, segment, asked, { t, humanizeToolName }) {
  if (type === 'permission') return asked?.title || (segment.toolName ? humanizeToolName(segment.toolName) : '');
  if (type === 'workflow') {
    const total = Number(segment.nodeCount) || 0;
    return total ? t('narrative.workflowNodes', { count: total }) : '';
  }
  if (type === 'mission') {
    const total = Number(segment.total) || 0;
    return total ? t('narrative.missionProgress', { done: Number(segment.completed) || 0, total }) : (segment.goal || '');
  }
  return '';
}

function createStoredHelpers({ el, t, wrapPreWithCopy, renderStaticNativeAgent }) {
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
  return { crewEnvelope, helperCard };
}

export function createChatStaticRenderer(deps = {}) {
  const {
    attachmentImageUrl,
    buildNarrativeSteerSegment,
    buildStaticToolGroup,
    el,
    highlightIn,
    icon,
    messageShell,
    metaFromMessage,
    msgActions,
    normalizeTurnSegments,
    renderMarkdown,
    t,
    tCount,
    thinkingPanel,
    toolCard,
    turnSummaryCard,
    turnToolAnchorId,
    usageLine,
    wrapPreWithCopy,
    humanizeToolName = name => name,   // 走查 #5/#12:待决权限卡说人话动词、就地给「允许／拒绝」
    decidePermission = null, permissionView = () => null, openPrompt = null,
    bindMermaidDocument = () => {},
    privacyFailure = () => null,
    errorCard = () => null, cliMissingCard = () => null,
    resumeTurn = () => {},
    bindDisclosureSource = () => {},
  } = deps;
  // Formatting is synchronous in marked/sanitizer/highlight.js. Beyond this bounded size, keep the raw
  // source as selectable plain text so one answer cannot monopolize dragging/scrolling at settle/re-entry.
  const MARKDOWN_SYNC_MAX_CHARS = Number(deps.markdownSyncMaxChars) || 48_000;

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

  const { crewEnvelope, helperCard } = createStoredHelpers({ el, t, wrapPreWithCopy, renderStaticNativeAgent });

  // 第54波 EC-D: render one persisted ordered narrative for both engines. `segments` is additive; old
  // sessions keep the legacy content -> toolCalls -> turnSummary path below without guessed chronology.
  function validTurnSegments(msg) {
    return normalizeTurnSegments(msg);
  }
  // 老会话里,后台 run 的子代理段(provider 引擎没有原生记录,静态不画)夹在同一段思考中间落盘成
  // thinking | subagent | thinking —— 画出来是两块紧挨着的思考。隔着「不画的子代理段」的思考并成一块
  // (新落盘的会话由 02c 的账本本身保证不再切开)。只并文本、不动其它段,画得出来的卡片仍是切分点。
  function mergeThinkingAcrossHiddenSubagents(segments, nativeAgents, tools) {
    const hidden = segment => segment.type === 'subagent' && !helperCard(segment, nativeAgents, tools);
    const out = [];
    for (const segment of segments) {
      if (segment.type === 'thinking') {
        let k = out.length - 1;
        while (k >= 0 && hidden(out[k])) k -= 1;
        if (k >= 0 && k < out.length - 1 && out[k].type === 'thinking') {
          out[k] = { ...out[k], text: String(out[k].text || '') + String(segment.text || '') };
          continue;
        }
      }
      out.push(segment);
    }
    return out;
  }
  function narrativeToolAnchor(toolCallId, scope) {
    return turnToolAnchorId(toolCallId, scope);
  }
  function narrativeTextBubble(text, sourceLocator) {
    const bubble = el('div', 'bubble');
    const value = String(text || '');
    if (value.length <= MARKDOWN_SYNC_MAX_CHARS) {
      bubble.classList.add('md'); bubble.innerHTML = renderMarkdown(value);
      if (sourceLocator) bindMermaidDocument(bubble, sourceLocator, value);
      highlightIn(bubble);
    } else { bubble.classList.add('plain'); bubble.textContent = value; }
    return bubble;
  }
  function narrativePlanCard(segment, sourceLocator) {
    const kimiSnapshot = segment && segment.readOnly === true && segment.source === 'kimi-acp';
    const card = el('div', `plan-card narrative-plan${kimiSnapshot ? ' kimi-plan-snapshot' : ''}`);
    if (kimiSnapshot) {
      card.dataset.planId = String(segment.planId || '');
      card.dataset.readOnly = 'true';
      card.dataset.source = 'kimi-acp';
      card.dataset.status = segment.status === 'removed' ? 'removed' : 'snapshot';
      card.classList.toggle('kimi-plan-snapshot-removed', segment.status === 'removed');
    }
    const head = el('div', 'plan-card-head');
    const status = kimiSnapshot
      ? (segment.status === 'removed' ? 'removed' : 'snapshot')
      : segment.status;
    head.append(
      el('span', '', kimiSnapshot ? t('plan.kimiSnapshot.heading') : t('chat.planSegment')),
      narrativeStatePill(status),
    );
    card.append(head);
    const body = el('div', 'plan-card-body md');
    const markdown = String(segment.markdown || '');
    if (markdown.length <= MARKDOWN_SYNC_MAX_CHARS) {
      body.innerHTML = renderMarkdown(markdown);
      if (sourceLocator) bindMermaidDocument(body, sourceLocator, markdown);
      highlightIn(body);
    } else { body.classList.add('plain'); body.textContent = markdown; }
    card.append(body);
    if (kimiSnapshot && segment.path) {
      card.append(el('div', 'narrative-state-note kimi-plan-snapshot-path', t('plan.kimiSnapshot.path', { path: String(segment.path).slice(0, 2000) })));
    } else if (segment.note) card.append(el('div', 'narrative-state-note', segment.note));
    return card;
  }
  function narrativeQuestionCard(segment) {
    const card = el('div', 'msg-note narrative-question narrative-state-card');
    card.dataset.segmentKey = String(segment.questionId || segment.id || '');
    const questions = Array.isArray(segment.questions) ? segment.questions : [];
    const labels = questions.map(q => q && (namedQuestion(q) || q.prompt || q.label)).filter(Boolean);
    const title = el('div', 'narrative-state-head');
    title.append(el('span', '', labels.length ? t('chat.questionSegmentLabeled', { label: t('chat.questionSegment'), questions: labels.join(' / ') }) : t('chat.questionSegment')), narrativeStatePill(segment.status));
    card.append(title);
    const note = segment.answerSummary || givenTo(segment); if (note) card.append(el('div', 'narrative-state-note', note));
    return card;
  }
  function narrativeStateLabel(status) {
    const key = {
      pending: 'narrative.status.pending', paused: 'narrative.status.paused',
      allowed: 'narrative.status.allowed', denied: 'narrative.status.denied',
      approved: 'narrative.status.approved', rejected: 'narrative.status.rejected',
      answered: 'narrative.status.answered', cancelled: 'narrative.status.cancelled',
      running: 'status.running', done: 'status.done', error: 'status.error',
      background: 'narrative.status.background', // 代理模式 v2:后台代理 run(回合收尾不标 cancelled)
      snapshot: 'narrative.status.snapshot', removed: 'narrative.status.removed',
      updated: 'narrative.status.updated',
    }[String(status || '')] || 'narrative.status.updated';
    return t(key);
  }
  function narrativeStatePill(status) {
    const value = String(status || 'updated');
    return el('span', `narrative-state-pill state-${value}`, narrativeStateLabel(value));
  }
  function narrativeSemanticCard(segment, reading = false) {   // reading：只读的那一处（管家右栏「过程」）不画决定按钮，也不等它
    const type = String(segment.type || 'note');
    const settledPermission = type === 'permission' && ['allowed', 'approved'].includes(String(segment.status || ''));
    const card = el('div', `narrative-state-card narrative-${type}${settledPermission ? ' is-settled' : ''}`);
    card.dataset.segmentKey = String(segment.requestId || segment.workflowId || segment.missionId || segment.id || '');
    const titleKey = {
      permission: 'narrative.permission',
      workflow: 'narrative.workflow',
      mission: 'narrative.mission',
    }[type] || 'narrative.event';
    const asked = type === 'permission' && segment.job ? describePermission(segment, { t, tCount }) : null;   // 动作任务：说它的标题，不说工具名
    const detail = narrativeDetail(type, segment, asked, { t, humanizeToolName });
    const head = el('div', 'narrative-state-head');
    head.append(el('span', 'narrative-state-title', `${t(titleKey)}${detail ? ' · ' + detail : ''}`), narrativeStatePill(segment.status));
    card.append(head);
    if (segment.note) card.append(el('div', 'narrative-state-note', narrativeReasonText(segment.note)));
    // 走查 #5：弹窗被关掉之后，对话里只剩一张「等待决定」的折叠卡，要自己去找右下角的小胶囊。待决时就地给两枚按钮，
    // 与弹窗走同一条 decide（结果事件到了，这张卡会被整张重画成「已允许／已拒绝」，按钮随之消失）。
    if (!reading && type === 'permission' && String(segment.status || '') === 'pending' && segment.requestId && typeof decidePermission === 'function') {
      const id = String(segment.requestId), box = el('div', 'narrative-perm'), press = createPressGuard();
      card.append(box);
      // 与小窗同一条判据：整件事都写在这张卡上才给「允许」，否则先点开看。
      const paint = view => {
        const actions = el('div', 'narrative-perm-actions'), allow = el('button', 'primary', t(view?.complete ? 'permission.allow' : 'promptQueue.row.details')), deny = el('button', '', t('permission.deny'));
        allow.type = deny.type = 'button';
        press.watch(allow, id); press.watch(deny, id);
        const decide = behavior => async event => {
          if (!press.accepts(id, event)) return;   // 「看详情」刚换成「允许」的那一下不算
          allow.disabled = true; deny.disabled = true;
          // decidePermission 返回 false = 请求没送达(网络 / 落盘失败),申请还在等:恢复按钮让用户再点。
          // 成功(或已了结)时保持禁用 —— 结果事件到了这张卡会被整张重画。老形状(无返回值)按成功算。
          let ok = true;
          try { ok = await decidePermission(id, behavior); } catch { ok = false; }
          if (ok === false) { allow.disabled = false; deny.disabled = false; }
        };
        allow.addEventListener('click', view?.complete ? decide('allow') : () => { void openPrompt?.(id); });
        deny.addEventListener('click', decide('deny'));
        actions.append(allow, deny);
        box.replaceChildren(...(view ? [view.text, view.brief, view.folder, view.note, view.warning ? '⚠ ' + view.warning : ''] : []).filter(Boolean).map(line => el('div', 'narrative-state-note', line)), actions);
      };
      const known = permissionView(id);
      paint(known || (asked?.title ? asked : null));
      // 这张卡常常比队列先画出来：队列知道了再把话说全。
      if (!known) {
        const learn = event => {
          if (String(event.detail?.id || '') !== id) return;
          document.removeEventListener('ruyi:prompt-offered', learn);
          paint(permissionView(id));
          press.changed();
        };
        document.addEventListener('ruyi:prompt-offered', learn);
      }
    }
    return card;
  }
  // 体验走查 #4：服务端收尾时给待决权限／提问记的原因是英文代号（04 stopSession 的 `turn ${reason}` 等），
  // 修前原样上屏（「已拒绝 · turn disconnected」）。认得的代号换成人话；认不出的照原样（不吞掉信息）。
  function narrativeReasonText(note) {
    const raw = String(note || '').trim();
    const turn = raw.match(/^turn ([a-z_-]+)$/);
    const key = turn ? `narrative.reason.turn.${turn[1]}`
      : raw === 'session ended' ? 'narrative.reason.sessionEnded'
      : raw === 'Ruyi turn cancelled' ? 'narrative.reason.turn.cancelled'
      : /^Kimi cancelled the /.test(raw) ? 'narrative.reason.kimiCancelled' : '';
    if (!key) return raw;
    const text = t(key);
    return text && text !== key && text !== `[${key}]` ? text : raw;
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
  function buildNarrativeToolBatch(items) {
    if (!Array.isArray(items) || items.length < 2 || items.some(item => item.status === 'error')) return null;
    const details = el('details', 'tool-group narrative-tool-batch');
    const sum = el('summary', 'tool-group-sum');
    sum.append(el('span', 'tg-caret', '▸'), el('span', 'tg-label', tCount('tool.group.completed', items.length)));
    details.append(sum);
    const body = el('div', 'tool-group-body');
    for (const item of items) body.append(item.card);
    details.append(body);
    return details;
  }
  function isNarrativeProcessNode(node) {
    return Boolean(node && node.nodeType === 1 && (
      node.classList.contains('thinking')
      || node.classList.contains('tool-card')
      || node.classList.contains('tool-group')
      || node.classList.contains('narrative-process-group')
    ));
  }
  function isSettledNarrativeProcessNode(node) {
    return isNarrativeProcessNode(node)
      && !node.querySelector('.thinking-live')
      && !node.querySelector('.tc-statusbar.running');
  }
  const isSettledPermission = node => Boolean(node && node.classList?.contains('narrative-permission') && node.classList.contains('is-settled'));
  function narrativeProcessStats(nodes) {
    let tools = 0, thinking = 0;
    for (const node of nodes || []) {
      tools += node.classList.contains('tool-card') ? 1 : node.querySelectorAll('.tool-card').length;
      thinking += node.classList.contains('thinking') ? 1 : node.querySelectorAll('.thinking').length;
    }
    return { tools, thinking };
  }
  function refreshNarrativeProcessGroup(group, finished = false) {
    if (!group) return;
    const body = group._processBody || group.querySelector('.narrative-process-body');
    const label = group._processLabel || group.querySelector('.narrative-process-label');
    if (!body || !label) return;
    const stats = narrativeProcessStats(Array.from(body.children));
    if (finished) {
      const failed = body.querySelectorAll('.tool-card .tc-status.err').length;
      label.textContent = tCount('chat.processDone', stats.tools) + (failed ? ' · ' + tCount('chat.processDone.failed', failed) : '');
    } else label.textContent = t('chat.processStage', stats);
  }
  function buildNarrativeProcessGroup(nodes) {
    if (!Array.isArray(nodes) || !nodes.length) return null;
    const group = el('details', 'narrative-process-group');
    const summary = el('summary', 'narrative-process-summary');
    const iconWrap = el('span', 'narrative-process-icon'); iconWrap.appendChild(icon('trace', 13));
    const label = el('span', 'narrative-process-label');
    const caret = el('span', 'narrative-process-caret');
    summary.append(iconWrap, label, caret);
    const body = el('div', 'narrative-process-body');
    group.append(summary, body);
    group._processBody = body;
    group._processLabel = label;
    for (const node of nodes) body.appendChild(node);
    refreshNarrativeProcessGroup(group);
    return group;
  }
  // A model may alternate reasoning and one or two tools for a long time without emitting prose. Keep the
  // current running step visible, but fold settled process-only stretches into one chronological stage row.
  // This rule is engine-neutral, so Claude CLI and OpenAI-compatible streams converge on the same density.
  // finished：这一轮已经说完。连着三步以上的过程（连同中间已答过的权限）收成一行「做了 N 步」，留下的是结论；
  // 还在跑的时候不这么收 —— 那时人要看的正是它在做什么。
  function compactNarrativeProcessRuns(narrative, { finished = false } = {}) {
    if (!narrative) return;
    const flush = block => {
      if (!block.length) return;
      const existing = block.find(node => node.classList.contains('narrative-process-group'));
      const settled = block.filter(node => !node.classList.contains('narrative-process-group')
        && (isSettledNarrativeProcessNode(node) || (finished && isSettledPermission(node))));
      if (existing) {
        const body = existing._processBody || existing.querySelector('.narrative-process-body');
        for (const node of settled) body.appendChild(node);
        refreshNarrativeProcessGroup(existing, finished);
        return;
      }
      const stats = narrativeProcessStats(settled);
      if (finished ? stats.tools < 3 : (settled.length < 5 || stats.tools + stats.thinking < 6 || stats.thinking < 2)) return;
      const marker = document.createComment('narrative-process-stage');
      settled[0].before(marker);
      const group = buildNarrativeProcessGroup(settled);
      marker.replaceWith(group);
      if (finished) refreshNarrativeProcessGroup(group, true);
    };
    let block = [];
    for (const node of Array.from(narrative.children)) {
      if (isNarrativeProcessNode(node) || (finished && isSettledPermission(node))) block.push(node);
      else { flush(block); block = []; }
    }
    flush(block);
  }
  function renderStaticTurnNarrative(msg, host, idScope = '', sourceLocator = null, finished = true, reading = false) {
    const rawSegments = validTurnSegments(msg);
    if (!rawSegments.length) return null;
    const tools = new Map((Array.isArray(msg.toolCalls) ? msg.toolCalls : []).filter(Boolean).map(tc => [String(tc.id || ''), tc]));
    const nativeAgents = new Map((Array.isArray(msg.nativeAgents) ? msg.nativeAgents : []).filter(Boolean).map(record => [String(record.toolUseId || ''), record]));
    const segments = mergeThinkingAcrossHiddenSubagents(rawSegments, nativeAgents, tools);
    const narrative = el('div', 'turn-narrative');
    const toolIndex = [];
    const renderedNative = new Set();
    const kimiPlanCards = new Map();
    for (let i = 0; i < segments.length;) {
      const segment = segments[i];
      if (segment.type === 'tool') {
        const consecutive = [];
        while (i < segments.length && segments[i].type === 'tool') {
          const toolSegment = segments[i++];
          const tc = tools.get(String(toolSegment.toolCallId || '')) || { id: toolSegment.toolCallId, name: toolSegment.name || 'tool' };
          // 按了停止（或进程没了）时还在跑的那一步没有结果，也不会再有：给卡片一个 'cancelled'，不让它一直画成「运行中…」。
          const staticTc = { ...tc, isError: toolSegment.status === 'error' || tc.isError === true, ...(toolSegment.status === 'cancelled' && tc.result === undefined ? { status: 'cancelled' } : {}),
            ...(Number.isFinite(toolSegment.durationMs) ? { durationMs: toolSegment.durationMs } : {}) };
          const card = toolCard(staticTc, sourceLocator && { ...sourceLocator, toolIndex: msg.toolCalls.indexOf(tc), toolId: tc.id, toolName: tc.name }).d;
          const anchorScope = `${idScope ? idScope + '-' : ''}${msg.turnSeq || msg.createdAt || ''}`;
          const anchorId = narrativeToolAnchor(toolSegment.toolCallId || tc.id, anchorScope);
          if (anchorId !== 'turn-tool-') card.id = anchorId;
          consecutive.push({
            card, batchId: String(toolSegment.batchId || ''),
            status: staticTc.status === 'cancelled' ? 'error' : toolSegment.status || (staticTc.isError ? 'error' : 'done'),   // 停在半路的不收进「已完成 N 步」
          });
          toolIndex.push({ tc: staticTc, status: toolSegment.status || (staticTc.isError ? 'error' : 'done'), anchorId });
        }
        if (consecutive.length > 1) {
          // A long tool-only stretch stays constant-height. Failures remain outside and split the completed
          // groups, preserving their chronological position instead of being swallowed by the fold.
          let completed = [];
          const flushCompleted = () => {
            if (!completed.length) return;
            const group = buildNarrativeToolBatch(completed);
            if (group) narrative.append(group); else for (const item of completed) narrative.append(item.card);
            completed = [];
          };
          for (const item of consecutive) {
            if (item.status === 'error' || item.status === 'running') {
              flushCompleted(); narrative.append(item.card);
            } else completed.push(item);
          }
          flushCompleted();
        } else {
          for (let cursor = 0; cursor < consecutive.length;) {
            const batchId = consecutive[cursor].batchId;
            const batch = [];
            while (cursor < consecutive.length && consecutive[cursor].batchId === batchId) batch.push(consecutive[cursor++]);
            const group = buildNarrativeToolBatch(batch);
            if (group) narrative.append(group); else for (const item of batch) narrative.append(item.card);
          }
        }
        continue;
      }
      i += 1;
      if (segment.type === 'text') narrative.append(narrativeTextBubble(segment.text, sourceLocator && { ...sourceLocator, slot: 'segment-text', segmentIndex: msg.segments.indexOf(segment) }));
      else if (segment.type === 'steer') narrative.append(buildNarrativeSteerSegment(segment.text, segment.attachments || [])); // 刷新后插话与附件同源。
      else if (segment.type === 'thinking') narrative.append(thinkingPanel(segment.text || '').d);
      else if (segment.type === 'plan') {
        const isKimiSnapshot = segment.readOnly === true && segment.source === 'kimi-acp';
        const planId = String(segment.planId || '');
        const previous = isKimiSnapshot && planId ? kimiPlanCards.get(planId) : null;
        // A removal/update may carry only planId + status. Merge it with the last snapshot so static replay
        // preserves the same markdown/path that live rendering retained when those fields were omitted.
        const normalizedSegment = previous ? { ...previous.segment, ...segment } : segment;
        const sourceIndex = typeof segment.markdown === 'string' ? msg.segments.indexOf(segment) : previous?.sourceIndex;
        const card = narrativePlanCard(planAsItStands(normalizedSegment, t), sourceLocator && Number.isSafeInteger(sourceIndex) && sourceIndex >= 0 ? { ...sourceLocator, slot: 'segment-markdown', segmentIndex: sourceIndex } : null);
        if (previous) previous.card.replaceWith(card);
        else narrative.append(card);
        if (isKimiSnapshot && planId) kimiPlanCards.set(planId, { card, segment: normalizedSegment, sourceIndex });
      }
      else if (segment.type === 'question') narrative.append(narrativeQuestionCard(segment));
      else if (segment.type === 'workflow') narrative.append(narrativeWorkflowCard(segment, tools)); // 代理模式 v2:工作流卡 + 信封摘要
      else if (segment.type === 'permission' || segment.type === 'mission') narrative.append(narrativeSemanticCard(segment, reading));
      else if (segment.type === 'note') narrative.append(el('div', 'msg-note', segment.text || ''));
      else if (segment.type === 'error') { const card = turnFailureCard(segment, msg); narrative.append(card || el('div', 'msg-error', segment.text || '')); }
      else if (segment.type === 'subagent') {
        const draw = helperCard(segment, nativeAgents, tools, segments);
        if (draw) { narrative.append(draw()); renderedNative.add(String(segment.toolCallId || '')); }
      }
    }
    compactNarrativeProcessRuns(narrative, { finished });
    host.append(narrative);
    return { toolIndex, renderedNative };
  }
  // 落盘的失败与实时那一次画同一张卡：说清出了什么事、给下一步。认不出类别的仍按原文画。
  function turnFailureCard(segment, msg, offer = null) {
    if (privacyFailure(segment) || unnamedPrivacyFailure(segment)) return errorCard(segment.errorClass, segment, false, { offer });
    const untouched = msg.source === 'fallback' || Boolean(msg.turnSummary) && !turnTouched(msg.turnSummary);
    // The turn could not begin. The sentence above says why in plain words, so the card only shows the way to the settings.
    if (segment.code === 'cli-missing') return cliMissingCard(String(segment.text || '').replace(/ CLI not found$/, ''));
    if (msg.source === 'fallback' && segment.errorClass === 'provider_misconfigured') return errorCard(segment.errorClass, '', untouched, { providerId: segment.providerId, offer });
    // 命令行程序没有正常结束:摆出它自己的那句。
    const own = /^(?:claude_cli|kimi_acp)_error$/.test(segment.errorClass) ? splitTurnFailure(segment.text).text : '';
    return own || turnErrorView({ errorClass: segment.errorClass, raw: segment.text }) ? errorCard(segment.errorClass, own || segment.text, untouched, { providerId: msg.providerId, progressed: Array.isArray(msg.toolCalls) && msg.toolCalls.length > 0, offer }) : null;
  }
  function revealNarrativeTarget(target) {
    if (!target) return;
    const ancestors = [];
    for (let node = target.parentElement; node; node = node.parentElement) {
      if (node.tagName === 'DETAILS') ancestors.push(node);
    }
    for (const details of ancestors.reverse()) details.open = true;
    if (target.tagName === 'DETAILS') target.open = true;
    // Opening nested details changes layout. Wait for that layout before scrolling and focusing the tool.
    requestAnimationFrame(() => {
      target.tabIndex = -1;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.focus({ preventScroll: true });
      target.classList.add('narrative-located');
      setTimeout(() => target.classList.remove('narrative-located'), 1400);
    });
  }
  function turnToolIndexCard(items, scopeHost) {
    // 一两步就在上面看得见，不再另列一张索引。
    if (!Array.isArray(items) || items.length < 4) return null;
    const details = el('details', 'turn-record');
    const summary = el('summary', 'turn-record-head', t('chat.turnRecord', { count: items.length }));
    details.append(summary);
    const body = el('div', 'turn-record-body');
    for (const item of items) {
      const row = el('div', 'turn-record-tool');
      const name = String(item.tc && toolCardName(item.tc.name, item.tc.input) || 'tool');
      const status = item.tc?.status === 'cancelled' ? t('status.stopped') : item.status === 'error' ? t('status.error') : (item.status === 'running' ? t('status.running') : t('status.done'));
      row.append(el('span', 'turn-record-tool-name', name), el('span', `turn-record-tool-status ${item.tc?.status === 'cancelled' || item.status === 'error' ? 'err' : 'ok'}`, status));
      if (item.anchorId && item.anchorId !== 'turn-tool-') {
        const jump = el('button', 'turn-record-jump', t('chat.jumpToTool'));
        jump.type = 'button';
        jump.onclick = () => {
          const target = scopeHost
            ? scopeHost.querySelector(`#${CSS.escape(item.anchorId)}`)
            : document.getElementById(item.anchorId);
          revealNarrativeTarget(target);
        };
        row.append(jump);
      }
      body.append(row);
    }
    details.append(body);
    return details;
  }

  // 已发送附件回显:用户消息里展示「发了什么」——图片出缩略图(点击看大图),其余文件出名片。
  // 数据源是持久化的 msg.attachments(两引擎都在 user 消息上存),乐观行与历史重渲染同源。
  const ATTACHMENT_IMAGE_RE = /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i;
  function messageAttachmentStrip(msg) {
    const list = Array.isArray(msg.attachments) ? msg.attachments.filter(a => a && (a.name || a.path)) : [];
    if (!list.length) return null;
    const strip = el('div', 'msg-attachment-strip');
    for (const att of list) {
      const name = String(att.name || att.path || '');
      if (ATTACHMENT_IMAGE_RE.test(name) && typeof attachmentImageUrl === 'function') {
        const btn = el('button', 'msg-attachment-thumb');
        btn.type = 'button';
        btn.title = name;
        btn.setAttribute('aria-label', t('chat.attachmentView', { name }));
        const img = document.createElement('img');
        img.alt = name;
        img.loading = 'lazy';
        btn.appendChild(img);
        let loadedUrl = '';
        attachmentImageUrl(att).then(url => {
          if (!url || !btn.isConnected) return;
          loadedUrl = url;
          img.src = url;
        }).catch(() => {});
        img.addEventListener('error', () => { if (btn.isConnected) btn.replaceWith(attachmentChip(att, name)); });
        btn.onclick = () => { if (loadedUrl) openAttachmentViewer(name, loadedUrl, btn); };
        strip.appendChild(btn);
      } else {
        strip.appendChild(attachmentChip(att, name));
      }
    }
    return strip;
  }
  function attachmentChip(att, name) {
    const chip = el('span', 'msg-attachment-chip');
    chip.appendChild(icon('paperclip', 13));
    chip.appendChild(el('span', 'msg-attachment-name', name));
    chip.title = String(att.path || name);
    return chip;
  }
  function openAttachmentViewer(name, url, trigger) {
    const backdrop = el('div', 'attachment-viewer-backdrop');
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-label', t('chat.attachmentViewerAria'));
    backdrop.tabIndex = -1;   // 打开时把焦点放进来(键盘用户不会还停在背后的缩略图上),关闭时再还给它
    const figure = el('figure', 'attachment-viewer');
    const img = document.createElement('img');
    img.src = url;
    img.alt = name;
    const caption = el('figcaption', 'attachment-viewer-caption', name);
    figure.append(img, caption);
    backdrop.appendChild(figure);
    const opener = trigger || document.activeElement;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      // 焦点还给触发它的缩略图(它可能已随会话重画被换掉,那就不动)。
      if (opener && opener.isConnected && typeof opener.focus === 'function') { try { opener.focus(); } catch { /* ignore */ } }
    };
    // document 捕获相位 + stopPropagation(同 help-viewer):app.js 的全局 Esc 兜底挂在 window 冒泡相位,
    // 修前这里只在冒泡相位听、不拦,按一下 Esc 关大图的同时会把正在跑的回合也停掉。
    const onKey = e => {
      if (e.key === 'Tab') { e.preventDefault(); return; }   // 里面没有别的可聚焦件,别让 Tab 把焦点漏到背后的页面
      if (e.key !== 'Escape') return;
      e.stopPropagation(); e.preventDefault();
      close();
    };
    backdrop.addEventListener('mousedown', e => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(backdrop);
    try { backdrop.focus(); } catch { /* ignore */ }
  }

  // Only Provider markers have this estimate and retention contract. Keep native measurements,
  // external model/reset notices and older plain-text records intact. Never read a model summary.
  function compactRecord(msg) {
    if (msg.source !== 'compact'
        || !['auto', 'provider-manual'].includes(msg.compactKind)) return null;
    const meta = msg.compactMeta;
    const positive = n => Number.isSafeInteger(n) && n > 0;
    if (!positive(meta?.beforeTokens) || !positive(meta.afterTokens)
        || (!positive(meta.evaporated) && meta.reseeded !== true)) return null;
    const details = el('details', 'turn-record compact-record');
    const heading = msg.compactKind === 'auto' ? 'chat.compactRecord.auto' : 'chat.compactRecord.manual';
    const uiLocale = document.documentElement.lang || undefined;
    details.appendChild(el('summary', 'turn-record-head', t(heading, {
      before: meta.beforeTokens.toLocaleString(uiLocale), after: meta.afterTokens.toLocaleString(uiLocale),
    })));
    const body = el('div', 'turn-record-body');
    const add = text => body.appendChild(el('div', 'field-help', text));
    if (positive(meta.passes) && meta.passes > 1) add(t('chat.compactRecord.passes', { count: meta.passes }));
    if (positive(meta.evaporated)) add(tCount('chat.compactRecord.folded', meta.evaporated));
    if (meta.reseeded === true) {
      add(t('chat.compactRecord.summary'));
      if (positive(meta.retainedInstructions)) add(tCount('chat.compactRecord.instructions', meta.retainedInstructions));
      if (positive(meta.retainedToolCalls)) add(tCount('chat.compactRecord.tools', meta.retainedToolCalls));
    }
    if ((meta.todosDone === 0 || positive(meta.todosDone)) && (meta.todosOpen === 0 || positive(meta.todosOpen))
        && (meta.todosDone || meta.todosOpen)) {
      add(t('chat.compactRecord.tasks', { done: meta.todosDone, open: meta.todosOpen }));
    }
    details.appendChild(body);
    return details;
  }

  // 停下来的那一轮在原地说一句，最后一条上带「接着做」（修前只有一闪而过的提示，之后看不出这段话没说完）。
  function stoppedNote(by) {
    const note = el('div', 'msg-note turn-stopped', t(by === 'key' ? 'chat.stoppedByKey' : 'chat.stoppedByYou') + ' ');
    const resume = el('button', 'turn-stopped-resume', t('error.turn.resume'));
    resume.type = 'button';
    resume.dataset.act = 'resume';
    resume.onclick = () => resumeTurn();
    note.append(resume);
    return note;
  }

  function renderStaticMessage(msg, messageKey, renderSignature, options = {}) {
    const sourceLocator = options.sessionId && Number.isSafeInteger(options.messageIndex) && !options.running ? {
      sessionId: options.sessionId, messageIndex: options.messageIndex,
      messageIdentity: { id: msg.id || '', role: msg.role, createdAt: msg.createdAt || '', turnSeq: msg.turnSeq ?? null },
      messageSnapshot: JSON.stringify(msg), shown: options.shown,
    } : null;
    // 后台代理唤醒(服务端 10 scheduleAgentWake):那条 user 消息是工作台替模型起回合的系统通知,不是用户说的话 ——
    // 画成一行系统提示(本地化的短句),不出「编辑重发 / 重试 / 回溯」这些只对用户原话有意义的按钮。
    if (msg.role === 'user' && msg.meta && msg.meta.origin === 'agent_wake') {
      const { row, main } = messageShell('system', msg.createdAt, null);
      row.classList.add('agent-wake');
      const runs = Array.isArray(msg.meta.runIds) ? msg.meta.runIds.length : 0;
      const note = el('div', 'bubble plain', tCount('chat.agentWake', Math.max(1, runs), { n: Math.max(1, runs) }));
      note.title = String(msg.content || '');
      main.appendChild(note);
      if (messageKey) row.dataset.messageKey = messageKey;
      if (renderSignature) row.dataset.renderSignature = renderSignature;
      return row;
    }
    const meta = msg.role === 'assistant' ? metaFromMessage(msg) : null;
    const { row, main } = messageShell(msg.role, msg.createdAt, meta);
    if (options.sessionId) row.dataset.sessionId = options.sessionId;
    if (sourceLocator) bindDisclosureSource(row, { ...sourceLocator, slot: 'content' }, String(msg.content || ''));
    const segments = validTurnSegments(msg);
    // 50d(02 Phase D):插话卡静态重渲染 -- steered:true 消息(刷新/重进会话后从 session.messages 读出)
    //   统一在此加「插话」徽章,与流式期 renderSteeredMessage 同源(后者也传 steered:true 走此路径)。
    // v1.9.1: 同步设 data-steered,让全量重渲染的行也能被 renderSteeredMessage 幂等检查 + steered 事件闪绿匹配覆盖。
    if (msg.steered) main.appendChild(el('span', 'steered-badge', t('chat.steer')));
    if (msg.steered) row.dataset.steered = 'true'; // v1.9.1: 让全量重渲染的行也能被 renderSteeredMessage 幂等检查 + steered 事件闪绿匹配覆盖
    if (msg.steered && msg.attachments?.length) row.dataset.steerAttachments = JSON.stringify(msg.attachments.map(a => [a.id || '', a.name || '']));
    const nativeAgents = Array.isArray(msg.nativeAgents) ? msg.nativeAgents : [];
    const visibleToolCalls = Array.isArray(msg.toolCalls)
      ? msg.toolCalls.filter(tc => !nativeAgents.length || !['Agent', 'Task', 'TaskOutput'].includes(tc && tc.name))
      : [];
    let narrativeResult = null;
    if (msg.role === 'assistant' && segments.length) narrativeResult = renderStaticTurnNarrative(msg, main, options.idScope || '', sourceLocator, !options.running, options.reading);
    else {
      if (msg.thinking) { const { d } = thinkingPanel(msg.thinking); main.appendChild(d); }
      const attachmentStrip = msg.role === 'user' ? messageAttachmentStrip(msg) : null;
      if (attachmentStrip) main.appendChild(attachmentStrip);
      const content = String(msg.content || '');
      const record = msg.role === 'system' ? compactRecord(msg) || folderNoteLine(msg.folderNote, { el, t }) : null;
      if (record) main.appendChild(record);
      else if (content || !attachmentStrip) {
        const bubble = el('div', 'bubble');
        const silent = msg.role === 'assistant' && !content && !options.running && !msg.thinking && !visibleToolCalls.length && !nativeAgents.length;
        if (silent) bubble.textContent = t('chat.noTextOutput');
        else if (msg.role === 'assistant' && content.length <= MARKDOWN_SYNC_MAX_CHARS) {
          bubble.classList.add('md'); bubble.innerHTML = renderMarkdown(content);
          if (sourceLocator) bindMermaidDocument(bubble, { ...sourceLocator, slot: 'content' }, content);
          highlightIn(bubble);
        } else { bubble.classList.add('plain'); bubble.textContent = content; }
        if (!silent || msg.source !== 'aborted') main.appendChild(bubble);   // stopped before it said a word: the note below says that
      }
    }
    if (!narrativeResult && visibleToolCalls.length) {
      // v1.0.2 (G4): >3 top-level tool cards → collapse them all into one <details.tool-group>. ≤3 render flat.
      const cardEls = visibleToolCalls.map(tc => toolCard(tc, sourceLocator && { ...sourceLocator, toolIndex: msg.toolCalls.indexOf(tc), toolId: tc.id, toolName: tc.name }).d);
      const group = buildStaticToolGroup(cardEls);
      if (group) main.appendChild(group);
      else for (const c of cardEls) main.appendChild(c);
    }
    for (const record of nativeAgents) {
      if (!narrativeResult || !narrativeResult.renderedNative.has(String(record && record.toolUseId || ''))) main.appendChild(renderStaticNativeAgent(record));
    }
    // 137x（用户 2026-09-24）：运行中的回合不出这张「本轮记录 · N 次工具调用」——它读着就是「回合结束」的
    // 总结语气，管家开的线程在跑的时候(session-experience.js 的 paintLiveTurnNarrative 传 running:true)
    // 每 3 秒/每条推送重画一次都会把它重画一遍，看着像是回合反复「结束」。回合真结束后(静态重渲染，
    // options.running 缺省为假)照常显示，不影响历史消息。
    if (narrativeResult && !options.running) {
      const record = turnToolIndexCard(narrativeResult.toolIndex, main);
      if (record) main.appendChild(record);
    }
    if (msg.turnSummary && !options.readonly) {
      const changes = turnSummaryCard(msg.turnSummary,options.sessionId,visibleToolCalls);
      if (changes) main.appendChild(changes);
    }
    if (msg.role === 'assistant' && msg.source === 'aborted' && !options.running) main.appendChild(stoppedNote(msg.stoppedBy));
    // 151 阶段 1E：记忆尾标随消息落盘（message.memoryCheck），重载与切语言后的静态重绘照样画出来。
    const usageRow = msg.usage ? usageLine(msg.usage, meta) : null;
    if (usageRow) main.appendChild(usageRow);
    if (msg.role === 'assistant' && msg.memoryCheck) appendStaticMemoryBadge(main, msg, usageRow, { t });
    if (!options.readonly) main.appendChild(msg.role === 'assistant' && messageKey && !options.running ? withReadAloud(msgActions(msg), messageKey) : msgActions(msg));
    if (messageKey) row.dataset.messageKey = messageKey;
    if (renderSignature) row.dataset.renderSignature = renderSignature;
    return row;
  }


  return {
    stoppedNote,
    messageAttachmentStrip,
    compactNarrativeProcessRuns,
    narrativeQuestionCard,
    narrativeSemanticCard,
    narrativeToolAnchor,
    renderStaticMessage, turnFailureCard,
    turnToolIndexCard,
  };
}
