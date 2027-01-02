// 02c-turn-segments.js - 110-3b: 从 02-session-store.js 搬出的回合分段构建器 createTurnSegmentBuilder(纯搬家,零行为变更)。
// 第54波 EC-D: one ordered narrative ledger for both Claude CLI and OpenAI-compatible turns. The ledger is
// additive: engines still persist content/thinking/toolCalls/turnSummary for old clients, while new clients
// use segments to reconstruct the actual text -> tool -> text sequence after a refresh. Tool payloads stay in
// toolCalls; a tool segment only stores its id/name/status/batch reference, avoiding a second copy of large
// inputs/results in the session JSON.
// 117o-A7(用户第七轮走查,两张截图对照:「为啥这个查看全文,不能像 2.0 那样显示呢?第二张图是 2.0 的」):
// 这份账本【在途】也要能下发一份。117m-A5 只往前端送了一段拼好的纯文本(liveTail.full)＋工具名列表,
// 渲染层再怎么写也画不出思考块 / 过程记录 / 工具卡 —— 差距的根子是数据形状,不是渲染。
// liveSnapshot() 是 snapshot() 的【在途只读】版本:同一份 segments,加三重硬顶,并额外带一份
// toolCalls(只有 id/name/inputPreview/status)供前端复用经典壳的工具卡。
//   · 段数硬顶 LIVE_TURN_SEGMENTS_MAX;单段长文本硬顶 LIVE_TURN_SEGMENT_CHARS;
//     全部文本总预算 LIVE_TURN_TEXT_BUDGET(与 04 的 LIVE_FULL_CHARS 同量级);
//   · 超顶一律从【头部】丢弃并置 truncated:true —— 用户要看的是「它现在在说什么」,
//     砍掉的应该是最早那段;
//   · **工具结果一个字节都不出现在这里**。结果可能是整份文件、可能含密钥,而这条信封是
//     「看一眼它在干嘛」用的,不是审计面。回合一结束真消息落盘,经典壳照常拿到全部。
// snapshot()(落盘那一份)与本函数各走各的:落盘形状一个字节不变。
// What only the page knew until the turn was over is kept here too, so that a thread that is opened again shows the same: how long
// a tool took, and of a helper its task, role, model, state and a short result. `at` is when the event came. It is handed in, this
// file never looks at the clock: a page that goes back to a running turn replays its events in one go, and would measure nothing.
// The page folds its events with a copy of this function: after a change run  node dev-harness/turn-segments-copy.js --write
function createTurnSegmentBuilder() {
  // 这几个常量与这个小函数【故意留在函数体内】:dev-harness/turn-narrative.static.e2e.js 是把
  // createTurnSegmentBuilder 整段抠出来在 vm 沙箱里跑的,挂在模块顶层的东西那边一个也看不见。
  const LIVE_TURN_SEGMENTS_MAX = 200;
  // 单段硬顶与 04 的 LIVE_FULL_CHARS 取同一个数:一段大长文里前端能看到的量,两条路一致。
  const LIVE_TURN_SEGMENT_CHARS = 12000;
  // 总预算取它的两倍 —— 叙事里除了正文还有【思考】段(2.0 那张截图上就是「思考 · 3222 字」),
  // A5 的 full 只攒 assistant_delta,不含思考,所以这里的总量本来就该比它宽一档。
  const LIVE_TURN_TEXT_BUDGET = 24000;
  const LIVE_TURN_PREVIEW_CHARS = 200;
  // Stays out of the snapshot of a running turn: it is there to see what goes on, and results do not leave with it.
  const STORED_ONLY_KEYS = ['durationMs', 'result', 'resultTruncated'];
  // 只有这两个键装得下长文本;其余字段(status/name/planId…)都是短标量,不进预算。
  const LIVE_TURN_LONG_KEYS = ['text', 'markdown'];
  // 工具卡头一行的「参数摘要」挑哪个字段:与前端 chat-render-primitives.js 的 TC_ARG_KEYS 逐字对齐
  // (dev-harness/live-full-text.static.e2e.js 有一条断言把两份列表钉成必须【完全相等】,谁先漂谁当场红)。
  // 这里只做【传输上限】(200 字),真正上屏的中间省略仍由前端那一个 middleEllipsis 做 —— 截断口径只有一处。
  const LIVE_TURN_ARG_KEYS = ['path', 'url', 'command', 'pattern', 'root', 'query', 'title', 'text'];
  const liveTurnInputPreview = input => {
    if (!input || typeof input !== 'object') return '';
    for (const key of LIVE_TURN_ARG_KEYS) {
      const value = input[key];
      if (typeof value === 'string' && value.trim() !== '') {
        return value.replace(/\s+/g, ' ').trim().slice(0, LIVE_TURN_PREVIEW_CHARS);
      }
    }
    return '';
  };
  const segments = [];
  const toolSegments = new Map();
  const toolStarts = new Map();   // when each running tool began
  const steerSegments = new Map(), leftOut = new Set();
  // 117o-A7:工具参数摘要【与段分开存】—— 落盘的 snapshot() 一个字节都拿不到它(段上不加字段),
  // 只有在途的 liveSnapshot() 会去查。有界:条数与段数同顶,超顶丢最早的。
  const toolPreviews = new Map();
  const subagentSegments = new Map();
  const permissionSegments = new Map();
  const questionSegments = new Map();
  const planSegments = new Map();
  const workflowSegments = new Map();
  const missionSegments = new Map();
  let segmentSeq = 0;
  let batchSeq = 0;
  let fallbackBatchId = '';
  let lastEventType = '';
  const nextId = () => `segment-${++segmentSeq}`;
  const createBatchId = engine => `${String(engine || 'turn')}-batch-${++batchSeq}`;
  // 后台 run 的子代理 / 工作流卡(background:true)是「环境卡」:run 与父回合解耦,节点什么时候起(并发上限放行、依赖满足)
  // 不由父回合决定,它们常常在父回合还在写思考的当口到达。思考段不被它们切开 —— 否则同一段连续思考落盘成
  // thinking | subagent | thinking,刷新后画成几块(实时壳里同一段是一块,见 turn-words.js 的 thoughtGoesOn)。
  // 只对思考段生效:正文段仍按事件顺序被卡片隔开(那是用户读得到的位置信息)。
  const isAmbientBackgroundCard = segment => !!segment && segment.background === true
    && (segment.type === 'subagent' || segment.type === 'workflow');
  const appendText = (type, text) => {
    const value = String(text || '');
    if (!value) return;
    let tail = segments.length - 1;
    if (type === 'thinking') while (tail >= 0 && isAmbientBackgroundCard(segments[tail])) tail -= 1;
    const last = tail >= 0 ? segments[tail] : undefined;
    if (last && last.type === type) last.text += value;
    else segments.push({ id: nextId(), type, text: value });
    fallbackBatchId = '';
    lastEventType = type;
  };
  const settleTool = (segment, status, at) => {
    segment.status = status;
    const took = Math.round(at - toolStarts.get(segment.toolCallId));   // not a number without both times
    if (Number.isFinite(took)) segment.durationMs = Math.max(0, took);
    toolStarts.delete(segment.toolCallId);
  };
  const consume = (evt, at) => {
    if (!evt || typeof evt !== 'object') return;
    if (evt.type === 'assistant_delta') { appendText('text', evt.text); return; }
    if (evt.type === 'thinking_delta') { appendText('thinking', evt.text); return; }
    if (evt.type === 'tool_use' && !evt.subagentId) {
      const toolCallId = String(evt.id || '');
      if (!toolCallId || toolSegments.has(toolCallId)) return;
      if (lastEventType !== 'tool_use') fallbackBatchId = '';
      const batchId = String(evt.batchId || fallbackBatchId || createBatchId('turn'));
      fallbackBatchId = batchId;
      const segment = { id: nextId(), type: 'tool', toolCallId, name: String(evt.name || 'tool'), batchId, status: 'running' };
      segments.push(segment);
      toolSegments.set(toolCallId, segment);
      toolStarts.set(toolCallId, at);
      // 117o-A7:参数摘要只进这张【旁挂】表,不进段 —— 落盘形状因此逐字节不变。
      toolPreviews.set(toolCallId, liveTurnInputPreview(evt.input));
      while (toolPreviews.size > LIVE_TURN_SEGMENTS_MAX) toolPreviews.delete(toolPreviews.keys().next().value);
      lastEventType = 'tool_use';
      return;
    }
    if (evt.type === 'tool_result' && !evt.subagentId) {
      const segment = toolSegments.get(String(evt.id || ''));
      if (segment) settleTool(segment, evt.isError ? 'error' : 'done', at);
      fallbackBatchId = '';
      lastEventType = 'tool_result';
      return;
    }
    if (evt.type === 'subagent') {
      const key = String(evt.id || '');
      if (!key) return;
      if (evt.state === 'start' && !subagentSegments.has(key)) {
        const segment = { id: nextId(), type: 'subagent', toolCallId: key, status: 'running', ...helperSegmentFacts(evt) };
        if (evt.background === true) segment.background = true; // 代理模式 v2:后台 run 的节点,回合收尾不标 cancelled
        segments.push(segment); subagentSegments.set(key, segment);
      } else if (subagentSegments.has(key) && (evt.state === 'end' || evt.state === 'background')) {
        // Sent into the background by the engine itself (Kimi Code, Claude Code): unlike `background`, which is a run of our own that
        // reports later, nothing more need come. It was not interrupted, so finalizeAll leaves this state as it is.
        if (evt.state === 'background') subagentSegments.get(key).status = 'background'; else settleHelperSegment(subagentSegments.get(key), evt);
      }
      fallbackBatchId = '';
      lastEventType = 'subagent';
      return;
    }
    if (evt.type === 'permission_request') {
      const requestId = String(evt.requestId || '');
      if (!requestId || permissionSegments.has(requestId)) return;
      const segment = {
        id: nextId(), type: 'permission', requestId,
        toolName: String(evt.toolName || 'tool'), tier: String(evt.tier || 'exec'),
        revertible: evt.revertible === true, status: 'pending',
        ...(evt.job ? { jobKind: String(evt.job.kind || '').slice(0, 20) } : {}),   // which kind of motion job it was: the title of the card in the thread later on
      };
      segments.push(segment); permissionSegments.set(requestId, segment);
      fallbackBatchId = ''; lastEventType = 'permission';
      return;
    }
    if (evt.type === 'permission_paused' || evt.type === 'permission_decision') {
      const segment = permissionSegments.get(String(evt.requestId || ''));
      if (segment) {
        if (evt.type === 'permission_paused') segment.status = 'paused';
        else {
          segment.status = evt.behavior === 'allow' ? 'allowed' : 'denied';
          if (evt.message) segment.note = String(evt.message).slice(0, 500);
        }
      }
      fallbackBatchId = ''; lastEventType = evt.type;
      return;
    }
    if (evt.type === 'plan') {
      const markdown = String(evt.markdown || '');
      const last = segments[segments.length - 1];
      // Provider streaming already emitted the plan as assistant_delta. Replace that duplicate text block with
      // the semantic plan segment so static re-entry renders it once, as a decision point.
      if (last && last.type === 'text' && last.text.trim() === markdown.trim()) segments.pop();
      const segment = { id: nextId(), type: 'plan', planId: String(evt.planId || ''), markdown, status: 'pending' };
      segments.push(segment);
      if (segment.planId) planSegments.set(segment.planId, segment);
      fallbackBatchId = '';
      lastEventType = 'plan';
      return;
    }
    if (evt.type === 'plan_decision') {
      const segment = planSegments.get(String(evt.planId || ''));
      if (segment) {
        segment.status = evt.expired ? 'cancelled' : evt.decision === 'approve' ? 'approved' : 'rejected';
        if (evt.note) segment.note = String(evt.note).slice(0, 2000);
      }
      fallbackBatchId = ''; lastEventType = 'plan_decision';
      return;
    }
    if (evt.type === 'plan_note') { appendText('note', evt.text); return; }
    if (evt.type === 'ask_user') {
      const segment = {
        id: nextId(), type: 'question', questionId: String(evt.questionId || evt.id || ''),
        questions: evt.questions || [], status: 'pending',
      };
      segments.push(segment);
      if (segment.questionId) questionSegments.set(segment.questionId, segment);
      fallbackBatchId = '';
      lastEventType = 'question';
      return;
    }
    if (evt.type === 'question_answer') {
      const segment = questionSegments.get(String(evt.questionId || evt.id || ''));
      if (segment) {
        segment.status = evt.pendingDelivery ? 'unconfirmed' : evt.ok === false ? 'cancelled' : 'answered';
        if (evt.summary) segment.answerSummary = String(evt.summary).slice(0, 500);
        if (evt.to) segment.answeredTo = String(evt.to).slice(0, 80);   // 直接交给那个服务的回答:只记给了谁
      }
      fallbackBatchId = ''; lastEventType = 'question_answer';
      return;
    }
    if (evt.type === 'agent_workflow') {
      const workflowId = String(evt.id || 'workflow');
      let segment = workflowSegments.get(workflowId);
      if (!segment) {
        segment = { id: nextId(), type: 'workflow', workflowId, status: 'running', state: String(evt.state || 'running'), eventCount: 0 };
        segments.push(segment); workflowSegments.set(workflowId, segment);
      }
      noteCrewEvent(segment, evt);
      if (evt.state === 'node_end') judgeHelperSegment(segments.findLast(row => row.type === 'subagent' && row.workflowId === workflowId && row.agentKey === String(evt.nodeId)), evt);
      fallbackBatchId = ''; lastEventType = 'workflow';
      return;
    }
    if (evt.type === 'mission') {
      const mission = evt.mission && typeof evt.mission === 'object' ? evt.mission : {};
      const missionId = String(mission.id || mission.createdAt || 'active');
      let segment = missionSegments.get(missionId);
      if (!segment) {
        segment = { id: nextId(), type: 'mission', missionId, status: 'updated' };
        segments.push(segment); missionSegments.set(missionId, segment);
      }
      const milestones = Array.isArray(mission.milestones) ? mission.milestones : [];
      segment.goal = String(mission.goal || '').slice(0, 500);
      segment.completed = milestones.filter(item => item && item.status === 'done').length;
      segment.total = milestones.length;
      segment.state = String(evt.state || 'updated');
      segment.status = evt.state === 'complete' ? 'done'
        : (evt.state === 'stuck' || evt.state === 'budget_exhausted' ? 'error' : 'updated');
      if (evt.reason) segment.note = String(evt.reason).slice(0, 500);
      fallbackBatchId = ''; lastEventType = 'mission';
      return;
    }
    if (evt.type === 'steered') {
      // EC-D 56b: 插话作为 turn narrative 内的 segment 持久化(与 live 内嵌同源),刷新后静态渲染也内嵌在助手回合内,
      //   不再回退为独立 user 行(消除 live↔静态视觉差异)。位置由事件流顺序决定(注入时机点 = pre 文字之后/post 文字之前)。
      //   空文本守卫与 appendText 一致(API 层已拒空文本,此为防御性兜底,防空 steer 段渲染空 bubble)。
      const steerText = String(evt.text || '');
      if (!steerText.trim() || leftOut.has(evt.steerId)) return;
      segments.push({ id: nextId(), type: 'steer', text: steerText, ...(Array.isArray(evt.attachments) && evt.attachments.length ? { attachments: evt.attachments } : {}) });
      if (evt.steerId) steerSegments.set(evt.steerId, segments.at(-1));
      fallbackBatchId = ''; lastEventType = 'steer';
      return;
    }
    if (evt.type === 'turn_failed' && (evt.error || evt.reason)) {
      segments.push({ id: nextId(), type: 'error', ...errorSegmentFacts(evt) });
      fallbackBatchId = ''; lastEventType = 'error';
    }
  };
  const keepable = segment => segment
    && (segment.type !== 'text' && segment.type !== 'thinking' && segment.type !== 'note' || String(segment.text || '').length);
  const snapshot = () => segments
    .filter(keepable)
    .map(segment => ({ ...segment }));
  // 117o-A7:在途只读快照(见文件头注)。从【尾巴】往回收,收满三重硬顶就停,停下来时前面还有段
  // 就置 truncated:true —— 丢的一定是最早那段。返回的 toolCalls 只有四个键,**没有 result**。
  const liveSnapshot = () => {
    const kept = [];
    let budget = LIVE_TURN_TEXT_BUDGET;
    let truncated = false;
    for (let i = segments.length - 1; i >= 0; i -= 1) {
      const segment = segments[i];
      if (!keepable(segment)) continue;
      if (kept.length >= LIVE_TURN_SEGMENTS_MAX || budget <= 0) { truncated = true; break; }
      const copy = { ...segment };
      for (const key of STORED_ONLY_KEYS) delete copy[key];
      for (const key of LIVE_TURN_LONG_KEYS) {
        const value = typeof copy[key] === 'string' ? copy[key] : '';
        if (!value) continue;
        const room = Math.min(budget, LIVE_TURN_SEGMENT_CHARS);
        if (value.length > room) { copy[key] = value.slice(value.length - room); copy.truncated = true; truncated = true; }
        budget -= String(copy[key]).length;
      }
      kept.push(copy);
    }
    kept.reverse();
    const toolCalls = [];
    for (const segment of kept) {
      if (segment.type !== 'tool') continue;
      const toolCallId = String(segment.toolCallId || '');
      toolCalls.push({
        id: toolCallId,
        name: String(segment.name || 'tool'),
        inputPreview: String(toolPreviews.get(toolCallId) || ''),
        status: String(segment.status || ''),
      });
    }
    return { segments: kept, toolCalls, truncated };
  };
  // 47b/86 修复「工具超时但一直卡在运行中」:回合被 Stop/看门狗/异常中止时,正在执行的 tool/subagent/
  // workflow 段永远拿不到 tool_result/end 事件,会以 status:'running' 落盘并在刷新后永远显示「运行中」。
  // finalizeAll 在回合收尾 snapshot() 之前把这类悬空段诚实标终态 'cancelled'(前端 pill 词汇已有 cancelled),
  // 与 loadSession 的 healStalePendingSegments 同语义 -- 区别是这里在落盘前修,免去重进会话才修复的窗口。
  // 代理模式 v2:后台代理 run(segment.background)与父回合解耦 —— 回合结束它仍在跑,不能标 cancelled;改标 'background'
  // (静态重绘读作「后台运行」,真实终态看代理面板/后台任务条)。
  const finalizeAll = (reason, at) => {
    const note = String(reason || 'turn ended; in-flight tool was interrupted').slice(0, 200);
    let healed = 0;
    for (const seg of segments) {
      if (!seg || typeof seg !== 'object') continue;
      if (seg.background === true && (seg.type === 'subagent' || seg.type === 'workflow')) {
        if (seg.status === 'running' || seg.status === 'paused') seg.status = 'background';
        continue;
      }
      if ((seg.type === 'tool' || seg.type === 'subagent') && seg.status === 'running') {
        if (seg.type === 'tool') settleTool(seg, 'cancelled', at);
        seg.status = 'cancelled'; seg.note = note; healed += 1;
      } else if (seg.type === 'workflow' && (seg.status === 'running' || seg.status === 'paused')) {
        seg.status = 'cancelled'; seg.note = note; healed += 1;
      }
    }
    return healed;
  };
  // What was put in and never read stands by itself in the thread (05b settleWords). Its event may still come.
  const leaveOutSteers = ids => { for (const id of ids) { leftOut.add(id); const at = segments.indexOf(steerSegments.get(id)); if (at >= 0) segments.splice(at, 1); } };
  return { consume, snapshot, liveSnapshot, createBatchId, finalizeAll, leaveOutSteers };
}

// What the card of a failed turn needs, from the event that says why (10b).
function errorSegmentFacts(evt) {
  const detail = evt.errorInfo && typeof evt.errorInfo === 'object' ? evt.errorInfo : evt.error && typeof evt.error === 'object' ? evt.error : {};
  const code = evt.code || detail.code;
  return {
    text: String(evt.error || evt.reason || '').slice(0, 4000),
    errorClass: String(evt.errorClass || ''), ...(typeof evt.providerId === 'string' && evt.providerId ? { providerId: evt.providerId.slice(0, 120) } : {}),
    // Keep bounded machine identity and execution uncertainty, never the raw
    // structured error/params/stack, for the same live and history guidance.
    ...(typeof code === 'string' && /^(?:(?:privacy|mcp_consumer)\.[a-z_]{1,80}|cli-missing)$/.test(code) ? { code } : {}),
    ...(evt.operationMayHaveExecuted === true || detail.operationMayHaveExecuted === true ? { operationMayHaveExecuted: true } : {}),
    ...(evt.resultUnavailable === true || detail.resultUnavailable === true ? { resultUnavailable: true } : {}),
  };
}

const HELPER_TASK_CHARS = 200, HELPER_LABEL_CHARS = 120, HELPER_RESULT_CHARS = 4000;
// Who a helper is, from the event that starts it. The agents of Claude Code bring a record of their own (nativeAgents) with the
// result in it, so theirs is not kept twice.
function helperSegmentFacts(evt) {
  const facts = { task: String(evt.task || '').slice(0, HELPER_TASK_CHARS) };
  for (const [key, value] of [['role', evt.roleLabel || evt.roleId], ['agentKey', evt.agentKey], ['workflowId', evt.runId]]) {
    if (value) facts[key] = String(value).slice(0, HELPER_LABEL_CHARS);
  }
  if (evt.model) {
    facts.model = String(evt.model).slice(0, 160);
    if (evt.providerId) facts.providerId = String(evt.providerId).slice(0, 128);
    else if (evt.provider) facts.providerLabel = String(evt.provider).slice(0, HELPER_LABEL_CHARS);
    if (evt.engine === 'claude') facts.engine = 'claude';
  }
  if (evt.roleClamped) facts.roleClamped = true;
  if (Array.isArray(evt.dependsOn) && evt.dependsOn.length) facts.dependsOn = evt.dependsOn.slice(0, 20).map(key => String(key).slice(0, HELPER_LABEL_CHARS));
  if (evt.native === true && evt.engine === 'claude') facts.driver = 'claude';
  return facts;
}
function settleHelperSegment(segment, evt) {
  segment.status = evt.interrupted ? 'cancelled' : evt.ok === false ? 'error' : 'done';
  if (evt.interrupted) return;   // it was stopped, and what it says about that is a word of ours
  if (Number.isFinite(evt.resultChars)) segment.resultChars = evt.resultChars;
  const result = segment.driver === 'claude' || typeof evt.result !== 'string' ? '' : evt.result;
  if (result) segment.result = result.slice(0, HELPER_RESULT_CHARS);
  if (result && (evt.resultTruncated === true || result.length > HELPER_RESULT_CHARS)) segment.resultTruncated = true;
}
// What the team makes of the work of a helper, when it is over for good. It has checks of its own (a gate, a form, steps that were asked
// for), so one that ended well can still not be taken: `error` says why, beside what he brought. One that failed by himself failed for the
// reason that the team gives; his own can be a word of ours.
function judgeHelperSegment(segment, { status, error }) {
  if (!segment || !['failed', 'rejected'].includes(status) || !['done', 'error', 'rejected'].includes(segment.status)) return;
  const why = String(error || '').slice(0, 400), own = segment.status === 'error' && !segment.error;   // as much as the team brings back of it (08 AGENT_ENVELOPE_ERROR_MAX)
  if (!own) { segment.status = status === 'rejected' ? 'rejected' : 'error'; if (why) segment.error = why; }
  else if (why && !String(segment.result || '').startsWith(why)) { segment.result = why; delete segment.resultTruncated; }
}
// Claude Code answers at once when it has sent an agent into the background: "Async agent launched successfully.", the number of the agent
// and, further down, the file to watch. An answer can speak of all that, too, and ends with the number of its agent.
function isAgentReceipt(text) {
  const said = String(text || ''), agent = said.search(/^[ \t]*(?:agentId|agent_id|taskId|task_id)[ \t]*:/im), file = said.search(/^[ \t]*(?:output_file|outputFile)[ \t]*:/im);
  return /^\s*(?:async|background|remote) (?:agent|task) (?:launched|started)(?: successfully)?[.!]?[ \t]*(?:\([^\n]*\))?[ \t]*(?:\r?\n|$)/i.test(said) || agent >= 0 && file > agent;
}
// A run may succeed even when the team skipped a task or declined a result.
function crewCounts(nodes) {
  const counts = { succeeded: 0, failed: 0, rejected: 0, skipped: 0 };
  for (const node of nodes) {
    if (node && Object.hasOwn(counts, node.status)) counts[node.status]++;
    else if (['blocked', 'interrupted', 'cancelled'].includes(node?.status)) counts.failed++;
  }
  return counts;
}
// How the run of a team goes, from one of its events.
function noteCrewEvent(segment, evt) {
  if (evt.background === true) segment.background = true; // 代理模式 v2:后台 run 与父回合解耦
  segment.eventCount += 1;
  if (segment.state !== 'run_paused' || ['run_resumed', 'end', 'start'].includes(evt.state)) segment.state = String(evt.state || segment.state || 'running');
  if (Number.isFinite(Number(evt.nodeCount))) segment.nodeCount = Number(evt.nodeCount);
  if (evt.nodeId != null) segment.lastNodeId = String(evt.nodeId);
  for (const key of ['succeeded', 'failed', 'rejected', 'skipped']) if (Number.isFinite(Number(evt[key]))) segment[key] = Number(evt[key]);
  if (evt.state === 'end') segment.status = evt.status === 'stopped' ? 'cancelled' : ['completed', 'succeeded'].includes(evt.status) || Number(evt.failed) === 0 ? 'done' : 'error';
  else if (segment.state === 'run_paused' || evt.state === 'pool_waiting' || evt.state === 'node_wait') segment.status = 'paused';
  else segment.status = 'running';
}

// 两段文字拼成一份时之间补一个空行:修前直接首尾相接,「我先看一下文件。」+「结论:…」粘成一句。前后任一侧为空不补;
// 两侧已有的换行算数(别在 '\n\n[…提示]' 之后再多补)。
function iterationTextGap(prev, next) {
  if (!String(prev).trim() || !String(next).trim()) return '';
  const have = /\n*$/.exec(String(prev))[0].length + /^\n*/.exec(String(next))[0].length;
  return '\n'.repeat(Math.max(0, 2 - have));
}
// Claude Code / Kimi Code 一整轮只有一份文字:工具前后的两段在页面上隔着卡片,复制、导出的那一份里却粘在一起,后一段开头的
// 标题、表格就不成标题、表格了。做过工具之后的第一句前面补空行;只补进这一份,不发给页面(那里本来就是两段)。
function createToolGap() {
  let seen = 0;
  return (said, text, toolCount) => {
    if (toolCount === seen || !String(text).trim()) return '';
    seen = toolCount;
    return iterationTextGap(said, text);
  };
}
