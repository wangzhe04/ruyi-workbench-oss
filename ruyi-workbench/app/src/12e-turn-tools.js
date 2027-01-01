// Parts of a provider turn (09 runOpenAiTurn) around its tools: whether a call may run, running it, waiting for it, and the helpers that the turn sends out.
// Nobody calls this file by name: it binds its parts to TurnParts (09), and so stays outside the ring of modules.
// Waiting for tools: for a folder or a program that somebody else uses, and for a tool while it runs. The page and the watchdog hear meanwhile that
// the turn is alive; Stop and words of the user end a wait.
//   lease(tc, resources), shared(tc, name, input, bridge, recheck)    in line for a folder, for a program that serves one at a time
//   run(tc, lease, runner, interruptible)                             runs the tool and gives the lease back afterwards
//   interruptible(name), stopped(), touch()                           may the user interrupt it; the answer of a call after Stop; a sign of life
//   detached                                                          tools that Stop has left behind and that still run
function createToolWaits({ session, config, executionOwner, ctrl, reg, onEvent, workingDir, turnGroup, idleLimitMs, recover }) {
  const touch = () => { reg.lastEventAt = Date.now(); };
  const detached = new Set();
  // 106 #13a-t: 长命令时间预算(默认关)—— 软/硬阈值与 shadow 判定一次;逐工具挂钩在 observeProviderTool。
  const ttbEnforce = toolTimeBudgetEnabled(config);
  const ttbShadow = !ttbEnforce && toolTimeBudgetShadowEnabled(config);
  const ttbWarnMs = toolTimeBudgetWarnMs(config);
  const ttbHardMs = toolTimeBudgetHardMs(config);
  const ttbByteShadowBytes = toolByteBudgetShadowBytes(config);
  // Long tool calls used to look completely idle to both the HTTP stream and the turn watchdog. Keep their
  // wait alive with a small elapsed-time event; this is transport/UI activity only and never starts another
  // model iteration, so a ten-minute tool consumes zero additional model tokens. Interruptible runners also
  // install an event-driven steer hook: /api/steer aborts the tool, its paired tool_result is written, and the
  // already-queued user instruction is consumed at the next normal iteration boundary.
  const toolHeartbeatMs = Math.max(250, Number(process.env.WCW_TOOL_HEARTBEAT_MS)
    || Math.min(15000, Math.max(1000, Math.floor(idleLimitMs / 3))));
  // A tool queued behind another thread's lease (a long script holding the workspace, a CLI crew member's
  // directory lease) is waiting, not idle. While the wait lasts, feed the watchdog and tick the tool card the
  // way a running tool does; the agent_resource waiting event already names the blocker. The lease's own
  // backstop (RESOURCE_TIMEOUT) still bounds the wait, and a Stop still aborts it through the turn signal.
  const beatWhileWaiting = async (tc, start, onWaiting) => {
    const startedAt = Date.now();
    let beat = null;
    const forward = evt => {
      if (evt && evt.type === 'agent_resource' && evt.state === 'waiting' && !beat) {
        touch();
        onWaiting?.();
        beat = setInterval(() => {
          if (reg.exited || reg.state !== 'running') return;
          touch();
          onEvent({ type: 'tool_progress', id: tc.id, name: tc.name, state: 'waiting', resourceWait: true, elapsedMs: Date.now() - startedAt });
        }, toolHeartbeatMs);
        if (beat.unref) beat.unref();
      }
      onEvent(evt);
    };
    try { return await start(forward); }
    finally { if (beat) { clearInterval(beat); touch(); } }
  };
  // 等别人用完一个程序(06ga)或让出一个文件夹(06g)可能要几分钟:停止照旧立刻生效,用户插话也不必等它轮到。几个只读调用可以同时在等。
  // 正在排队的、正在跑又能中断的(shell_poll、命令)登记在一处:用户插话时一起叫醒,谁也不会因为后登记的那个而漏掉。
  const wakers = new Set(), wakeAll = () => { for (const wake of [...wakers]) wake(); };
  const onInterject = wake => { wakers.add(wake); reg.interruptToolWait = wakeAll; };
  const offInterject = wake => { wakers.delete(wake); if (!wakers.size && reg.interruptToolWait === wakeAll) reg.interruptToolWait = null; };
  const queueForTurn = async (tc, types, begin) => {
    const wait = new AbortController(), turnSignal = ctrl && ctrl.signal;
    const stop = () => wait.abort();
    let steered = false;
    const steer = () => { steered = true; stop(); };
    turnSignal?.addEventListener('abort', stop, { once: true });
    if (turnSignal?.aborted) stop();
    try {
      return await beatWhileWaiting(tc, forward => begin(wait.signal, forward),
        () => { onInterject(steer); if (hasInterruptingSteer(reg)) steer(); });
    } catch (error) {
      if (!steered || error?.name !== 'AbortError' || turnSignal?.aborted) throw error;
      const answer = { ok: false, code: 'resource_busy', executed: false, retryable: true, resourceTypes: types, steerInterrupted: true, error: '轮到它之前用户插话了,这次调用没有发出' };
      throw Object.assign(new Error(answer.error), { code: 'resource_busy', resourceBusy: answer });
    } finally {
      offInterject(steer);
      turnSignal?.removeEventListener('abort', stop);
    }
  };
  const lease = (tc, toolResources) => queueForTurn(tc, [...new Set(toolResources.map(spec => spec.type))], async (signal, forward) => {
    if (recover && toolResources.some(r => ['file', 'workspace', 'office'].includes(r.type)) && !await recover(signal))
      throw Object.assign(Error('workspace_file_busy'), { toolFailure: { code: 'workspace_file_busy' } });
    return acquireToolResourceLease(turnGroup, toolResources, signal, forward, {}, undefined, true);
  });
  const shared = (tc, name, input, bridge, recheck) => queueForTurn(tc, ['shared'], (signal, forward) =>
    SharedResources.enter({ group: turnGroup, name, args: input, bridge, config, cwd: workingDir, signal, onEvent: forward, recheck }));
  // shell_poll 的长轮询必须能被插话和停止打断。
  const INTERRUPTIBLE_NATIVE_TOOLS = new Set(['powershell_run', 'script_run', 'shell_poll']), interruptible = name => INTERRUPTIBLE_NATIVE_TOOLS.has(name);
  const stopped = () => ({ ok: false, aborted: true, error: '回合已被停止，工具未执行' });
  // Stop ends the conversation's wait, not an already running file operation. Transfer ownership only
  // on that path. Normal completion, a failed permission recheck and a pre-cancelled call all release here.
  const run = async (tc, lease, runner, interruptible = false) => {   // lease: a token, or the one that a call holds and may give away for a while (leaseAside)
    let leftBehind; const held = () => lease && typeof lease === 'object' ? lease.token : lease, owns = Boolean(held());
    try {
      return await observeProviderTool(tc, runner, interruptible, running => { leftBehind = running; });
    } finally {
      if (owns && leftBehind) {
        detached.add(leftBehind);
        const release = () => { detached.delete(leftBehind); releaseResourceLease(held()); };
        void leftBehind.then(release, release);
      } else releaseResourceLease(held());
    }
  };
  const observeProviderTool = async (tc, runner, interruptible, detach) => {
    if (executionOwner && executionOwner.authority) await revalidateSessionExecutionPermission(session.id, executionOwner);
    const startedAt = Date.now();
    const toolAbort = interruptible ? new AbortController() : null;
    const turnSignal = ctrl && ctrl.signal;
    let turnAbortHandler = null, interrupted = false;
    const interrupt = () => {
      if (!toolAbort || toolAbort.signal.aborted) return;
      interrupted = true;
      toolAbort.abort('user_steer');
    };
    if (interruptible) onInterject(interrupt);
    if (toolAbort && turnSignal) {
      turnAbortHandler = () => toolAbort.abort('turn_stopped');
      turnSignal.addEventListener('abort', turnAbortHandler, { once: true });
      if (turnSignal.aborted) turnAbortHandler();
    }
    // 106 #13a-t: 长命令时间预算(默认关;仅 interruptible 工具)—— 软警告经心跳发有界告警;硬终态
    // 用独立计时器保证精度,沿既有 steer/turn 取消路径杀树(toolAbort),配对 tool_result 照常写,
    // 回合继续。shadow 模式只落脱敏「本应触发」事件,不动作。双双关闭时零定时器、零事件。
    const ttbActive = interruptible && (ttbEnforce || ttbShadow);
    let ttbWarned = false, ttbHardTimer = null;
    if (ttbActive && ttbHardMs > 0) {
      ttbHardTimer = setTimeout(() => {
        const elapsedMs = Date.now() - startedAt;
        if (ttbEnforce) {
          try { logEvent({ kind: 'tool_time_budget', mode: 'enforce', state: 'hard_kill', sessionId: session.id, turnSeq: session.turnSeq, tool: tc.name, deadlineMs: ttbHardMs, elapsedMs }); } catch { /* telemetry must never break a tool call */ }
          onEvent({ type: 'tool_progress', id: tc.id, name: tc.name, state: 'budget_hard', elapsedMs, deadlineMs: ttbHardMs });
          if (toolAbort && !toolAbort.signal.aborted) toolAbort.abort('tool_time_budget');
        } else {
          try { logEvent({ kind: 'tool_time_budget', mode: 'shadow', state: 'would_hard_kill', sessionId: session.id, turnSeq: session.turnSeq, tool: tc.name, deadlineMs: ttbHardMs, elapsedMs }); } catch { /* */ }
        }
      }, ttbHardMs);
      if (ttbHardTimer.unref) ttbHardTimer.unref();
    }
    const heartbeat = setInterval(() => {
      if (reg.exited || reg.state !== 'running') return;
      touch();
      const elapsedMs = Date.now() - startedAt;
      onEvent({ type: 'tool_progress', id: tc.id, name: tc.name, state: 'waiting', elapsedMs });
      // 13a-t 软警告:每工具一次(有界);shadow 只记日志,不发用户面事件。
      if (ttbActive && ttbWarnMs > 0 && !ttbWarned && elapsedMs >= ttbWarnMs) {
        ttbWarned = true;
        if (ttbEnforce) {
          onEvent({ type: 'tool_progress', id: tc.id, name: tc.name, state: 'budget_soft', elapsedMs, warnMs: ttbWarnMs });
          try { logEvent({ kind: 'tool_time_budget', mode: 'enforce', state: 'soft_warning', sessionId: session.id, turnSeq: session.turnSeq, tool: tc.name, warnMs: ttbWarnMs, elapsedMs }); } catch { /* */ }
        } else {
          try { logEvent({ kind: 'tool_time_budget', mode: 'shadow', state: 'would_soft_warning', sessionId: session.id, turnSeq: session.turnSeq, tool: tc.name, warnMs: ttbWarnMs, elapsedMs }); } catch { /* */ }
        }
      }
    }, toolHeartbeatMs);
    if (heartbeat && heartbeat.unref) heartbeat.unref();
    // A steer can land after the provider emitted tool_calls but before execution reaches this item.
    if (interruptible && hasInterruptingSteer(reg)) interrupt();
    try {
      // 不可中断的工具(http_request、文件类、桥接 MCP……)拿不到中止信号,修前 Stop 要等它自己跑完(审计 t3:
      // 挂住的 http_request 让停止晚了 14 s)。现在与回合的中止信号赛跑:回合被停时立刻给一条配对的「已停止」
      // 结果(历史里每个 tool_call 照样有回复),工具本身可能还在后台跑,它晚到的结果丢弃、不写回会话。
      // 回合在进这里之前就已停止时不再启动工具。
      if (!interruptible && turnSignal) {
        const stoppedResult = () => ({ ok: false, aborted: true, error: '回合已被停止;该工具不支持中断,可能仍在后台跑完,其结果不会写回本会话' });
        if (turnSignal.aborted) return stopped();
        const STOPPED = Symbol('turn_stopped');
        let onTurnStop = null;
        const turnStopped = new Promise(resolve => { onTurnStop = () => resolve(STOPPED); turnSignal.addEventListener('abort', onTurnStop, { once: true }); });
        const running = Promise.resolve().then(async () => {
          if (executionOwner && executionOwner.authority) await revalidateSessionExecutionPermission(session.id, executionOwner);
          if (turnSignal.aborted) return stopped();
          return runner(null);
        });
        let raced;
        try { raced = await Promise.race([running, turnStopped]); }
        finally { turnSignal.removeEventListener('abort', onTurnStop); }
        if (raced === STOPPED) {
          detach(running); // Promise.race already observes any late rejection.
          try { logEvent({ kind: 'tool_abandoned_on_stop', sessionId: session.id, turnSeq: session.turnSeq, tool: tc.name, elapsedMs: Date.now() - startedAt }); } catch { /* telemetry must never break a tool call */ }
          return stoppedResult();
        }
        return raced;
      }
      if (executionOwner && executionOwner.authority) await revalidateSessionExecutionPermission(session.id, executionOwner);
      if (turnSignal?.aborted) return stopped();
      const result = await runner(toolAbort && toolAbort.signal);
      // 13a-t 字节轴【只计数,不改写】(20-C1 三个 High 阻断未解除,不做结果引用改写)。
      if (interruptible && ttbByteShadowBytes > 0 && result && typeof result === 'object') {
        const bb = (typeof result.stdout === 'string' ? Buffer.byteLength(result.stdout, 'utf8') : 0)
          + (typeof result.stderr === 'string' ? Buffer.byteLength(result.stderr, 'utf8') : 0);
        if (bb > ttbByteShadowBytes) {
          try { logEvent({ kind: 'tool_byte_budget_shadow', sessionId: session.id, turnSeq: session.turnSeq, tool: tc.name, bytes: bb, thresholdBytes: ttbByteShadowBytes, elapsedMs: Date.now() - startedAt }); } catch { /* */ }
        }
      }
      // 13a-t 硬终态落地(范围红线:不静默吞掉预算触发的失败)—— 模型可见原因 + 已捕获字节数。
      if (result && typeof result === 'object' && result.budgetKilled === true) {
        const capBytes = (typeof result.stdout === 'string' ? Buffer.byteLength(result.stdout, 'utf8') : 0)
          + (typeof result.stderr === 'string' ? Buffer.byteLength(result.stderr, 'utf8') : 0);
        result.timeBudgetInterrupted = true;
        if (!result.error) result.error = `工具已触发时间预算硬上限 ${ttbHardMs}ms(实际运行 ${Date.now() - startedAt}ms,已捕获输出 ${capBytes} 字节),进程树已回收。请改用更小步长或更短超时的命令继续。`;
      }
      if (interrupted && result && typeof result === 'object' && result.ok === false && !result.steerInterrupted) {
        result.steerInterrupted = true;
        if (!result.error) result.error = '工具已因用户插话中断，模型将立即处理新指令';
      }
      return result;
    } finally {
      clearInterval(heartbeat);
      if (ttbHardTimer) clearTimeout(ttbHardTimer);
      offInterject(interrupt);
      if (turnSignal && turnAbortHandler) turnSignal.removeEventListener('abort', turnAbortHandler);
      touch();
    }
  };
  return { run, lease, shared, interruptible, stopped, touch, detached };
}
// The helpers that a turn sends out: starting, stopping, resuming and trying again, the mail between threads, and what comes back.
//   answer(tc, args, contextWindow)      runs one of the five tools for it and gives { result, args }: an address may have been completed
//   launch(args, onEvent, handedOver)    the only way in to start some; handedOver: the plan that the steward gave with the first message
//   delegated()                          has work of this turn gone to helpers? resultsArrived(): results of an earlier turn have come
// planApproved() and effectivePermissionModeNow() are asked each time: both change while the turn runs.
function createTurnHelpers({ session, config, provider, model, executionOwner, ctrl, reg, agentRoles, bridgedRoute, delegationPlan, toolCalls, resourceUsage, turnGroup, isStewardTurn, isProviderPlanMode,
  planApproved, effectivePermissionModeNow, onEvent, onNestedEvent, touch, recover }) {
  // 本回合把活派给了子代理(管家提交的委派计划,或模型自己调起的 orchestrate_agents / spawn_agent):Claude CLI 等节点直接
  // 调用的 MCP 不经 recordThreadResource 记账。这时再催协调者「请实际使用」,只会让它把可能带副作用的调用重做一遍 ——
  // 不催;收尾判定照样记下缺口,但写明是「子代理执行、无法核验」,不说成「没做」。
  // 「派出去了」看有没有节点真的起跑:交付信封(跑完,成败都算 —— 失败的 run 里也可能有节点已经调过)、后台已受理、
  // startedCount > 0。启动前就被拒的派发(startedCount:0、无信封)不算。
  // 「继续」续办的回合里,上一回合派出的后台子代理结果到了(迭代边界注入的完成信封、wait_agents 取到的 run、agent_result
  // 读到的产出),同样是子代理做的活,同样不催。
  // 一旦认定派出去了,就记在这份交办的使用记录上(resourceUsage.delegated,随会话落盘)。后台 run 的结果默认由「自动唤醒」回合
  // 收走(那一回合不是续办,不核验),用户之后再说「继续补做」时,本回合既没派发也没收件 —— 仍不能催协调者把子代理可能做过的
  // 调用重做一遍。
  let agentResultsDelivered = false;
  const delegated = () => {
    if (resourceUsage?.delegated === true) return true;
    const handedOn = !!delegationPlan || agentResultsDelivered
      || toolCalls.some(tc => tc && tc.result && typeof tc.result === 'object' && (
        ((tc.name === 'orchestrate_agents' || tc.name === 'spawn_agent')
          && (tc.result.kind === 'agent_envelope' || tc.result.accepted === true || Number(tc.result.startedCount) > 0))
        || (tc.name === 'wait_agents' && Array.isArray(tc.result.runs) && tc.result.runs.some(run => run && run.status !== 'not_found'))
        || (tc.name === 'agent_result' && tc.result.ok === true)));
    if (handedOn && resourceUsage) resourceUsage.delegated = true;
    return handedOn;
  };
  // 代理模式 v2 turn-local state。`subagentTotal` = 本回合接纳的初始节点及以后经审批物化的节点数(重试不另计),上限
  // config.subagentMaxPerTurn(旧 spawn_agent 的「每回合扇出预算」语义平移到 orchestrate;0 = 功能关 → 工具不 offer,
  // 此路径不可达)。并发仍由 run.concurrency(= subagentMaxConcurrent)在工作流运行时内约束。
  let subagentTotal = 0, subagentBudgetRevision = 0;
  let crossSessionMailCount = 0;
  const subagentTurnCap = Math.max(0, Number(config.subagentMaxPerTurn) || 0);
  // Background runs survive the parent model's next iterations (and even the end of this chat turn)
  // because their source of truth is the persisted Agent workflow. This turn-local index only supplies the
  // convenient wait_agents{} default when the model omits explicit runIds.
  const backgroundAgentRunIds = new Set();
  let delegatedRunId = '';
  // A retry reuses existing nodes. Limit accepted retries across historic runs separately from new admissions.
  let retryTurnTotal = 0;
  async function retryFromTurn(args) {
    if (!subagentTurnCap || isStewardTurn || (isProviderPlanMode && !planApproved()))
      return retryNodeProblem('agent_delegation_disabled', '当前回合不能重试代理节点。');
    if (delegationPlan && (!delegatedRunId || args.runId !== delegatedRunId))
      return retryNodeProblem('delegation_scope', '此回合只能重试本次交办中的失败节点。');
    const { runId, nodeId, engine, provider, model, taskAmend, expectedAttempt } = args;
    if (Object.keys(args).some(key => !['action','runId','nodeId','engine','provider','model','taskAmend','expectedAttempt'].includes(key))
        || !Number.isSafeInteger(expectedAttempt) || expectedAttempt < 1) {
      return retryNodeProblem('invalid_retry', '重试只能指定运行、失败节点、尝试序号、引擎、服务商、模型和任务补充。');
    }
    if (retryTurnTotal >= subagentTurnCap) return retryNodeProblem('turn_budget_exhausted', '本回合重试次数已达上限。');
    let admitted = false;
    retryTurnTotal++;
    try {
      const result = await retryFailedAgentNode({ sessionId:session.id, runId, nodeId, engine, provider, model, taskAmend,
        expectedAttempt, onEvent, current:provider, getPermissionMode:effectivePermissionModeNow, origin:{ reg, owner:executionOwner }, signal:ctrl.signal });
      if (result.ok && result.accepted) { admitted = true; backgroundAgentRunIds.add(runId); }
      return result;
    } catch (error) {
      if (ctrl.signal.aborted) return retryNodeProblem('stopped','已停止。');
      return retryNodeProblem('retry_not_started','重试失败，请检查运行记录。');
    } finally { if (!admitted) retryTurnTotal--; }
  }
  async function resumeFromTurn(args) {
    if (!subagentTurnCap || isStewardTurn || delegationPlan || (isProviderPlanMode && !planApproved())) return retryNodeProblem('agent_delegation_disabled', '当前回合不能续跑代理。');
    const result = await resumeAgentRunByModel({ sessionId: session.id, runId: args.runId, getPermissionMode: effectivePermissionModeNow, signal: ctrl?.signal, origin: { reg, owner: executionOwner } });
    if (result.ok) backgroundAgentRunIds.add(args.runId);
    return result.ok ? { ...result, background: true, note: '从断点接着跑;完成后交付信封会自动送达。' } : result;
  }
  // 停一个后台运行:与面板的停止同一条路。随后等它真正收尾、把信封当场交回 —— 不等的话,本回合结束后还会为自己停掉的运行再被叫醒一次。
  async function stopFromTurn(args) {
    const stopped = await EventStreamHooks.agentRunAction({ sessionId: session.id, runId: args.runId, action: 'stop', by: 'assistant' });
    if (stopped.status === 400) return retryNodeProblem('invalid_stop', '停止运行需要 runId(启动回执里的那个)。');
    const out = settleWaitEnvelopes(session, await waitForAgentRunResults(session.id, [args.runId], AGENT_STOP_WAIT_MS, ctrl.signal, touch));
    if (!out.ok) return out;
    return { ...out, stopped: stopped.body.ok === true, ...(stopped.body.ok ? out.settled ? {} : { note: '已要求停止,它还在收尾;结束后信封会照常送到。' } : { note: '它此前已经结束,没有什么要停的。' }) };
  }
  // 助手留在自己文件夹里、没合进项目的改动:再合一次,或者丢掉。会改项目里的文件,所以和编辑类工具过同一道权限。
  async function keptChangesFromTurn(args) {
    if (!subagentTurnCap || isStewardTurn || (isProviderPlanMode && !planApproved())) return retryNodeProblem('agent_delegation_disabled', '当前回合不能处理代理的改动。');
    const gate = nativeToolGate(effectivePermissionModeNow(), 'edit', 'file_write', {});
    if (gate !== 'allow') return retryNodeProblem('permission_denied', '当前权限模式下请用户在代理卡片上处理。');
    try { return await SubWorkspaceHooks.action({ sessionId: session.id, runId: safeSessionId(args.runId), nodeId: String(args.nodeId || ''), action: args.action, session, config, signal: ctrl.signal }); }
    catch (error) { if (ctrl.signal.aborted) return retryNodeProblem('stopped', '已停止。'); return { ok: false, error: String(error && (error.gitStderr || error.message) || error).slice(0, 1000) }; }
  }
  // 代理模式 v2:回合内的单一启动入口。同步 → 阻塞到 run 结束,返回交付信封;background:true → 立即回执,run 与本
  // 回合 abort 解耦(不传 ctrl)、事件只在本回合仍活着时转发(run 自己的事件日志始终落盘),完成信封经后台任务账本
  // 恰好投递一次(下一迭代边界或下一回合开头)。
  const launchOrchestrateFromTurn = async (args, onNestedEvent, fromDelegation = false) => {
    if (delegationPlan && !fromDelegation) return { ok: false, error: 'delegation_already_submitted', startedCount: 0 };
    if (subagentTurnCap === 0) return { ok: false, reason: 'agent_delegation_disabled', error: 'agent_delegation_disabled', startedCount: 0 };
    // 助手按线程【此刻】的档跑。方案批准过、线程还停在 plan 的这一回合除外:那时放行的是整份方案。
    const subPermMode = () => { const now = effectivePermissionModeNow(); return isProviderPlanMode && planApproved() && now === 'plan' ? 'bypass' : now; };
    if (args.poolPolicy != null && !['off', 'manual'].includes(args.poolPolicy)) return { ok: false, reason: 'pool_policy_invalid', error: 'poolPolicy must be off or manual', startedCount: 0 };
    const problem = orchestrateArgsProblem(args);
    if (problem) return { ok: false, error: problem, startedCount: 0 };
    if (recover && !await recover(ctrl.signal)) return { ok: false, error: 'workspace_file_busy', startedCount: 0 };
    const cwd = normalizeCwd(session.cwd, config.defaultWorkspace);
    const resolved = args.followup != null ? await resolveOrchestrateFollowup(args, session, cwd, config) : await resolveOrchestrateNodes(args, cwd);
    if (ctrl?.signal.aborted) return { ok: false, error: 'stopped', startedCount: 0 };
    if (resolved.error) return { ok: false, error: resolved.error, startedCount: 0 };
    const plan = planNodeProviders(resolved.nodes, { config, workflowId: resolved.nodes === args.nodes ? '' : resolved.workflowId, picked: resolved.picked, current: provider, providerId: args.providerId || args.provider, roles: agentRoles, userChose: resolved.userChose === true || fromDelegation || (!!resolved.followup && !args.providerId && !args.provider) });
    if (plan.error) return { ok: false, reason: 'provider_unavailable', error: plan.error, startedCount: 0 };
    resolved.nodes = plan.nodes;
    // 先看用不用得上、再问 toolTier 写没写:反过来模型会照着补上 exec,然后再被拒一次。交办节点能走协调方的权限通道问人,不在此列。
    const modeProblem = fromDelegation ? null : orchestrateModeProblem(resolved.nodes, agentRoles, subPermMode());
    if (modeProblem) return { ok: false, reason: 'permission_mode', error: modeProblem, startedCount: 0 };
    const tierProblem = args.followup == null && !args.workflowId ? orchestrateTierProblem(args, connectorsBeyondRead(bridgedRoute, config)) : null;
    if (tierProblem) return { ok: false, reason: 'tool_tier_missing', error: tierProblem, startedCount: 0 };
    const nodeCount = Array.isArray(resolved.nodes) ? resolved.nodes.length : 0;
    if (subagentTurnCap > 0 && subagentTotal + nodeCount > subagentTurnCap) {
      return { ok: false, error: `本回合代理数已达上限(${subagentTurnCap}):已启动 ${subagentTotal},本次请求 ${nodeCount}`, startedCount: 0 };
    }
    const refused = await confirmNodeProviders(plan, session, config, subPermMode(), onNestedEvent, ctrl && ctrl.signal, { reg, owner: executionOwner });
    if (refused) return refused;
    if (ctrl?.signal.aborted) return { ok: false, error: 'stopped', startedCount: 0 };
    const background = args.background === true;
    const modelNotes = [...(resolved.notes || []), ...(plan.notes || []), ...orchestrateModelNotes(resolved.nodes, plan.home || provider, config)];   // model 不在服务商清单里:只提示,不拒绝
    const runId = makeId('run');
    let registered = false, refunded = false;
    const refundAdmission = () => { if (!registered && !refunded) { subagentTotal -= nodeCount; subagentBudgetRevision++; refunded = true; } };
    subagentTotal += nodeCount; subagentBudgetRevision++; // Admit each initial node once; retries do not create agents.
    const common = {
      parentSession: session, provider, nodes: resolved.nodes, parentEngine: 'openai', parentModel: model,
      ...helperLaunch(session, config, subPermMode()),   // 上面可能停下来问过人,这里再读一次
      // 第23波(修 bug): 回合内 orchestrate 的【节点数上限】用 agentWorkflowMaxNodes(DAG 节点上限);每回合累计预算见上面 subagentTurnCap。
      maxNodes: Math.max(0, Number(config.agentWorkflowMaxNodes) || 0), contextText: String(args.context || '').trim(),
      // 模型调用默认关闭任务池；显式 manual 复用审批/宽限窗，物化仍扣原回合预算。
      poolPolicy: args.poolPolicy === 'manual' ? 'manual' : 'off', runIdOverride: runId, background,
      originTurnAgentCap: subagentTurnCap, followup: resolved.followup,
      ...(fromDelegation ? { runKind: 'steward_delegation', runTitle: session.title, startedBy: 'steward' } : { runWorkflowId: resolved.workflowId, ...(resolved.workflowTitle ? { runTitle: resolved.workflowTitle } : {}) }),
      admitPoolNode: consume => {
        if (subagentTurnCap > 0 && subagentTotal >= subagentTurnCap) return { ok: false, reason: 'turn_budget_exhausted' };
        if (consume) { subagentTotal++; subagentBudgetRevision++; }
        return { ok: true, reason: 'ok' };
      },
      poolDecisionBudget: () => {
        const revision = subagentBudgetRevision, total = subagentTotal;
        return { material: [subagentTurnCap, total, revision], assert: () => {
          if (revision !== subagentBudgetRevision || total !== subagentTotal) throw Object.assign(new Error('original pool budget changed'), { code: 'intervention.pool_budget_changed' });
        } };
      },
      onRegistered: () => { registered = true; },
    };
    const failedRun = error => ({ schemaVersion: 4, id: runId, sessionId: session.id, turnSeq: session.turnSeq, kind: 'orchestrate_agents', background, launchedByModel: background, status: !registered && ctrl?.signal.aborted ? 'stopped' : 'failed', createdAt: nowIso(), updatedAt: nowIso(), completedAt: nowIso(), error, nodes: [] });
    if (background) {
      backgroundAgentRunIds.add(runId);
      // Initial admission is reserved before the asynchronous launch.
      // 事件只在【本回合】仍是活回合时进父流(关掉的 SSE 不写);run 自己的 progressLog/事件日志与 GET /api/agent-runs 是权威实时面。
      const detachedOnEvent = evt => { if (activeChildren.get(session.id) === reg) onNestedEvent(evt); };
      void runAgentWorkflow({ ...common, launchedByModel: true, admissionSignal: ctrl?.signal, onEvent: detachedOnEvent, ctrl: null, onComplete: run => deliverAgentRunEnvelope(session.id, run) })
        .then(async res => {
          refundAdmission();
          // 启动期被拒(校验失败等)时 run 文件不存在 → 补一份失败 run 并投递失败信封,wait_agents 才不会 not_found。
          if (res && res.ok === false && !(Number(res.startedCount) > 0) && !activeAgentRuns.has(runId)) {
            const rec = await readAgentRunRecord(session.id, runId);
            if (!rec) { const fr = failedRun(String(res.error || '代理启动失败')); await saveAgentRun(fr).catch(() => {}); await deliverAgentRunEnvelope(session.id, fr); }
          }
        })
        .catch(async e => {
          refundAdmission();
          activeAgentRuns.delete(runId);
          const fr = failedRun((e && e.message) ? e.message : String(e));
          await saveAgentRun(fr).catch(() => {});
          await deliverAgentRunEnvelope(session.id, fr);
        });
      return {
        ok: true, accepted: true, background: true, status: 'running', runId, nodes: resolved.nodes.map(n => n && n.id).filter(Boolean),
        capabilities: activeAgentRuns.has(runId) ? agentRunCapabilities(activeAgentRuns.get(runId).run) : { poolPolicy: common.poolPolicy, live: false, registrationPending: true, canMaterialize: false, materializeReason: 'registration_pending', nodes: [] },
        ...(resolved.followup ? { followup: resolved.followup } : {}),
        note: '代理已在后台运行;本回合可继续推进。完成后交付信封会自动送达一次(也可 wait_agents 收件);全文用 agent_result 取。',
        ...(modelNotes.length ? { notes: modelNotes } : {}),
      };
    }
    let completedRun = null;
    let res;
    try { res = await runAgentWorkflow({ ...common, onEvent: onNestedEvent, ctrl, onComplete: async run => { completedRun = run; } }); }
    finally { refundAdmission(); }
    if (!completedRun) return { ok: false, error: (res && res.error) || '代理启动失败', runId: (res && res.runId) || runId, startedCount: 0 };
    const envelope = buildAgentRunEnvelope(completedRun);
    return modelNotes.length && envelope && typeof envelope === 'object' ? { ...envelope, notes: modelNotes } : envelope;
  };
  const launch = async (args, onNestedEvent, handedOver = false) => {
    const envelope = await launchOrchestrateFromTurn(args, onNestedEvent, handedOver);
    if (handedOver) delegatedRunId = envelope.runId || '';
    return envelope;
  };
  async function answer(tc, args, contextWindow) {
    let resultObj;
    // 活交给了代理,主线自己站着等:它占着的程序马上让出来,代理不必先等上一分钟。
    if (tc.name === 'spawn_agent' || tc.name === 'orchestrate_agents' || tc.name === 'wait_agents') SharedResources.release(turnGroup);
    if (tc.name === 'send_to_agent') {
      const address = resolveAgentMailAddress(args, session.id);
      if (address.ok) args = address.args;
      if (!address.ok) resultObj = address;
      else if (args.action === 'list') {
        if (args.runId != null) {
          const record = await readAgentRunRecord(session.id, args.runId);
          resultObj = record ? { ok: true, snapshot: true, runs: [agentRunRoster(record.run, false, args.offset)] } : { ok: false, reason: 'run_not_found', error: 'run not found in current session' };
        } else resultObj = { ok: true, snapshot: true, runs: [...activeAgentRuns.values()]
          .filter(r => r.run.sessionId === session.id && !AGENT_RUN_TERMINAL.has(r.run.status)).map(r => agentRunRoster(r.run)) };
      } else if (args.action === 'status') {
        if (args.targetSessionId != null) {
          resultObj = EventStreamHooks.agentMessageStatus ? await EventStreamHooks.agentMessageStatus(session.id, args.targetSessionId, args.messageId) : { ok: false, status: 'not_found', reason: 'receipt_unavailable' };
        } else {
          const record = await readAgentRunRecord(session.id, args.runId);
          resultObj = record ? await ownAgentMessageReceipt(record.run, 'parent', args.messageId) : { ok: false, status: 'not_found', reason: 'receipt_unavailable' };
        }
      } else if (args.targetSessionId != null) {
        const targetId = safeSessionId(String(args.targetSessionId || '').trim());
        const text = String(args.message || '').trim();
        const target = targetId ? await loadSession(targetId).catch(error => { if (String(error && error.code || '').startsWith('work_data')) throw error; return null; }) : null;
        const reason = !targetId ? 'invalid_session_id' : !target ? 'session_not_found'
          : target.id === session.id ? 'self_target' : target.kind === 'steward' ? 'unsupported_session'
          : !text ? 'empty_message' : text.length > MAIL_TEXT_MAX ? 'message_too_long' : crossSessionMailCount >= CROSS_SESSION_MAIL_MAX ? 'sender_limit' : '';
        if (reason) resultObj = { ok: false, status: 'undeliverable', reason, error: reason };
        else {
          const messageId = makeId('msg').replace('_', '-');
          const queued = EventStreamHooks.notifyAgentMessage && await EventStreamHooks.notifyAgentMessage({ sessionId: target.id, sourceSessionId: session.id, messageId, text });
          if (queued) crossSessionMailCount++;
          resultObj = { ok: !!queued, messageId, status: queued ? 'queued' : 'undeliverable', ...(queued ? {} : { reason: 'queue_rejected' }), delivered: false, note: queued ? '已入队，目标下次模型调用前投递；不会自动唤醒目标或更改其任务。' : '消息未能入队。' };
        }
      } else {
        const runtime = activeAgentRuns.get(String(args.runId || ''));
        resultObj = runtime && runtime.run.sessionId === session.id && typeof runtime.sendToAgent === 'function'
          ? await runtime.sendToAgent(args)
          : { ok: false, status: 'undeliverable', reason: 'run_unavailable', error: '请用 action:list 查看当前会话的运行，并填写同一行的 runId 和 targetNodeKey。已结束的任务可另行续派。' };
      }
    } else if (tc.name === 'orchestrate_agents' && args.action != null) {
      if (recover && ['merge', 'retry_node', 'resume'].includes(args.action) && !await recover(ctrl.signal))
        resultObj = { ok: false, error: 'workspace_file_busy', startedCount: 0 };
      else resultObj = args.action === 'retry_node' ? await retryFromTurn(args) : args.action === 'stop' ? await stopFromTurn(args) : args.action === 'resume' ? await resumeFromTurn(args)
        : ['merge', 'discard'].includes(args.action) ? await keptChangesFromTurn(args)
        : retryNodeProblem('unknown_action', 'action 只有 stop(停止一个后台运行,给 runId)、resume(续跑被重启打断的运行,给 runId)、retry_node(重试失败的节点)、merge 和 discard(处理一个助手没合进项目的改动,给 runId 和 nodeId)。要启动代理就不要写 action。');
    } else if (tc.name === 'wait_agents') {
      const requestedRunIds = Array.isArray(args.runIds) && args.runIds.length ? args.runIds : [...backgroundAgentRunIds];
      resultObj = settleWaitEnvelopes(session, await waitForAgentRunResults(session.id, requestedRunIds, resolveWaitAgentsMs(args.timeoutMs), ctrl && ctrl.signal, touch));
    } else if (tc.name === 'agent_result') {
      resultObj = await agentRunResultSlice({ sessionId: session.id, runId: args.runId, nodeId: args.nodeId, maxChars: args.maxChars, offset: args.offset, resultCap: toolResultBudgetChars(contextWindow) });
      if (resultObj && resultObj.ok && resultObj.live !== true && AGENT_RUN_TERMINAL.has(String(resultObj.runStatus)) && EventStreamHooks.markAgentEnvelopeDelivered) EventStreamHooks.markAgentEnvelopeDelivered(session, resultObj.runId);
    } else {
      const legacy = tc.name === 'spawn_agent';
      resultObj = await launchOrchestrateFromTurn(legacy ? legacySpawnToOrchestrateArgs(args) : args, onNestedEvent);
      if (legacy && resultObj && typeof resultObj === 'object') {
        // 没起来就别说「已按单节点代理执行」(修前 startedCount:0 也配这句)。
        const started = resultObj.ok !== false && !(Number(resultObj.startedCount) === 0);
        const lead = started ? LEGACY_SPAWN_NOTE : 'spawn_agent 已并入 orchestrate_agents,这次没有启动任何代理(见 error)。请改调 orchestrate_agents({task, role?, background?})。';
        resultObj.note = lead + (resultObj.note ? ' ' + resultObj.note : '');
      }
    }
    return { result: resultObj, args };
  }
  return { answer, launch, delegated, resultsArrived: () => { agentResultsDelivered = true; } };
}
// What the permission mode of the thread says about a call. The mode of this moment counts, not the one that the turn began with: the user may
// change it at any time.
//   allows(tier, name, input)    'allow', 'ask' or 'block'
//   modeNow(), configNow()       that mode, and the settings of the turn with it. The steward asks modeNow as well, through the registration
function createToolGate({ session, config, reg, bridgedRoute }) {
  // 117m-A1(用户第六轮走查②;27 号文 §3.3/§8.6「点开即换、立即生效」):活回合中途改档要对【这个】
  // 回合生效。config.permissionMode 是 10 在这一回合开工前解析出来的;线程的档从那时起变没变,由 02d permissionModeNow 比。
  // 不经 10 直接进来的调用没有 basis,就以此刻为准。
  const permissionBasis = config.permissionModeBasis || permissionModeBasisOf(session.permissionMode);
  let permissionModeLiveLogged = false;
  // 127 波 2-quater B2(45 号文 §2-quater.2 闸 2):「这个回合此刻真正按哪一档在跑」抽成一个函数,闸门与
  // 管家代批读同一份。修前这段判断只长在 gateWithLiveMode 里面;管家那边能拿到的只有会话头 / 全局
  // (13j stewardThreadPermissionMode),而定时任务与请求级 permissionMode 的回合走的是请求级
  // (13s:501 → 10 resolvePermissionMode),两者可以不一致 —— 代批要看的恰恰是这一个。
  const effectivePermissionModeNow = () => permissionModeNow(session.id, config, permissionBasis);
  const callConfig = () => configWithModeNow(session.id, config, permissionBasis);
  // 挂到活回合登记表上(只读的一个函数引用,零新增状态):13k stewardExemptLiveTurn 经 activeChildren 调它。
  // Claude CLI / Kimi 的登记表上没有它 —— 管家那一侧读不到就按「判不出档位」拦下(那两个引擎在 auto 档
  // 本来就不经这道闸问人,45 号文 §2-quater.1 取证 10)。
  reg.effectivePermissionMode = effectivePermissionModeNow;
  const gateWithLiveMode = (gateTier, gateToolName, gateInput) => {
    const snapshotGate = nativeToolGate(config.permissionMode, gateTier, gateToolName, gateInput, name => resolveBridge(bridgedRoute, name), turnWasSpoken(session));
    const effectiveMode = effectivePermissionModeNow();
    // 实效档与快照档相同 = 判定必然相同(同一个纯函数同一组入参),直接用快照的判定 —— 与修前
    // 「请求级 / 没改过 → 快照」以及「改过但改回同一档 → 判定不变、不记事件」两条路逐字等价。
    if (effectiveMode === config.permissionMode) return snapshotGate;
    const liveGate = nativeToolGate(effectiveMode, gateTier, gateToolName, gateInput, name => resolveBridge(bridgedRoute, name), turnWasSpoken(session));
    // 只在换档【真的改变了这一步的判定】时记一条观测事件,每回合最多一条(方便下次对账,不刷屏)。
    if (liveGate !== snapshotGate && !permissionModeLiveLogged) {
      permissionModeLiveLogged = true;
      try { logEvent({ kind: 'permission_mode_live', sessionId: session.id, from: config.permissionMode, to: effectiveMode }); } catch { /* 遥测绝不阻断 */ }
    }
    return liveGate;
  };
  return { allows: gateWithLiveMode, modeNow: effectivePermissionModeNow, configNow: callConfig };
}
// A connector may ask the user something in the middle of its call (04 connectorQuestions). The folder that the call holds is free
// meanwhile and is taken again before the answer goes out: whoever thinks overnight keeps nobody from writing. hold.token is the
// lease. A call that keeps a copy of a file from before holds on to it (03 journalBridgedWrite), and a program that serves one at a
// time stays taken (06ga), for it is in the middle of something.
function leaseAside(hold, checkpoint, again, work) {
  if (checkpoint && !checkpoint.aside) return work();
  const free = async () => {
    releaseResourceLease(hold.token); hold.token = '';
    const result = await work();
    try { hold.token = await again(); }
    catch (error) { throw error?.name === 'AbortError' ? error : new Error('这一问已经结束,但这次调用没有继续:' + (error?.message || error) + '。没有再发东西给服务,调用没有完成;再调用一次会重新问用户'); }
    return result;
  };
  return checkpoint ? checkpoint.aside(free) : free();
}
// 此刻的开关对这个工具说什么('' = 没关);管家的回合不判。
async function toolSwitchedOffNow(isStewardTurn, name, config, session, bridge) {
  return isStewardTurn ? '' : toolDisabledByPolicy(name, await configAtCall(config, session), sessionDesktopToolsOf(session), bridge);
}
// 一次调用等过人、等过共用的程序之后:now 是此刻的判定,before 是等之前的。这期间收紧了就不发出去;方案已经批准的那一回合,plan 的 block 不算。
function refuseIfTightened(now, before, planLifted, mode) {
  if (now === 'block' && !planLifted || now === 'ask' && before === 'allow')
    throw new Error(`等待期间权限模式变成了 '${mode}',这次调用没有发出;仍然需要就再调用一次`);
}
// 第27f波:仅【无人值守(driverAuto)+ 用户 opt-in】时启用超时→存档暂停;否则维持"超时即拒杀"安全默认。
function unattendedPause({ config, driverAuto, reg, session, saveOpts, tool, tier }) {
  return (config.autonomyPauseOnTimeout && driverAuto) ? {
    enabled: true, ttlMs: config.autonomyPauseTtlMs,
    // 存档暂停开始:置 reg.pausePending 令 idle 看门狗豁免(否则 TTL 内先杀回合)。reg 是这一回合的登记(runOpenAiTurn)。
    onPause: rid => { reg.pausePending = true; try { logEvent({ kind: 'permission_paused', sessionId: session.id, tool, tier, requestId: rid }); } catch { /* ignore */ } saveSession(session, saveOpts).catch(() => {}); },
  } : null;
}
// One call of a tool: may it run, and what comes out of it.
//   runGatedCall(tc, args, { textReadMax, contextWindow, early })    gives { result, args }. The card and the thread show these args: the user may
//     have changed them in the question, and the protection may have filled something in. early: reads of the batch that have run already (06x)
// Whether it may run is said by the mode, an approved plan, a rule "always", a grant and the switches in the settings; where they leave it open, the
// user is asked. Then it goes to a connector, to the user (a question of the model), to the list of steps or the task of the thread, or to the tools of
// the workbench. The mode is looked at again right before the tool starts, for a connector the switches as well: the call may have waited long.
// `hold` is the lease of the call, not its token: while a connector asks the user something, the folder is given away and taken again.
// planApproved(), files() and said.text are read at that moment, because they change while the turn runs.
function createGatedCall({ session, config, provider, execution, executionOwner, ctrl, reg, workingDir, driverAuto, delegationPlan, isStewardTurn, isProviderPlanMode, bridgedRoute, allTools, turnGroup, turnSaveOpts, skillPageOwner,
  gate: { allows, modeNow, configNow }, waits, recover, preparedToolMedia, said, planApproved, files, onEvent, promoteProxiedNativeTool }) {
  async function runGatedCall(tc, args, { textReadMax, contextWindow, early }) {
    let resultObj;
    // v0.7d: bridged (external/desktop MCP) tools carry a serverId__tool prefix; route them to the
    // MCP stdio client. v0.8-S0: their tier now comes from BRIDGED_TOOL_TIERS (keyed by the
    // unprefixed bridge.toolName) so ACC's read-only family auto-allows in 'default' mode.
    const bridge = resolveBridge(bridgedRoute, tc.name), late = await keptToolArrives(bridgedRoute, tc.name, args, config, ctrl?.signal);   // 组件还在起:等它来了再判档、再问人
    const tier = bridge ? bridgedToolTier(bridge, config, args) : nativeToolTier(tc.name);   // 审计 A③:按本次入参抬档
    // 116f(§3.5 末段):管家会话用独立权限模式 'steward'(不进 PERMISSION_MODES)—— steward_* 一律
    // allow(read/edit/exec 都不弹权限窗:真正的边界由 13g 工具内部的 stewardMayAct、永久豁免清单与
    // 自理清单执行,那是按【目标线程】权限判的,不是按管家自己的档);非管家工具在管家会话里根本
    // 不会被 offer(07 的 stewardSession 分支),真被调到只可能是伪造/回放,直接 block(防御纵深)。
    let gate = isStewardTurn
      ? (isStewardToolName(tc.name) ? 'allow' : 'block')
      : late ? 'block' : allows(tier, tc.name, args);
    // 等共用的程序可能等上几分钟:这期间档位收紧了,就不能照等之前的判定执行。
    const gateBefore = gate;
    let shared; const hold = {}, stopped = () => Boolean(ctrl?.signal?.aborted);
    const recheckAfterWait = () => {
      if (isStewardTurn) return;   // 管家的工具不按线程的档判(上面的 gate)
      refuseIfTightened(allows(tier, tc.name, args), gateBefore, isProviderPlanMode && planApproved(), modeNow());
    };
    const asksFor = (resources, signal = ctrl?.signal) => (client, checkpoint) => connectorQuestions(client, { session, config, owner: executionOwner, attended: !driverAuto, signal, onEvent, context: said.text, id: tc.id, open: openWebAddress,
      meanwhile: work => leaseAside(hold, checkpoint, async () => { const token = await acquireToolResourceLease(turnGroup, resources, signal, onEvent); try { recheckAfterWait(); return token; } catch (error) { releaseResourceLease(token); throw error; } }, work) });
    // v0.9-S5 (真流程 plan mode): once the user APPROVED this turn's plan, plan mode's blanket block on
    // mutating tools is lifted for THIS turn only (planApproved is a turn-local closure flag — it does
    // NOT change config.permissionMode, so the next turn re-blocks until a fresh plan is approved). We
    // set 'allow' rather than 'ask': the user already reviewed the whole plan and approved it, so a
    // per-tool popup on top of that would be redundant double-prompting (计划级批准替代逐工具批准).
    // Only fires for the block that plan mode itself produced (gate==='block' && plan mode); a
    // 'block' from any other source is untouched (defensive — plan mode is the only block source today).
    if (gate === 'block' && isProviderPlanMode && planApproved()) gate = 'allow';
    if (delegationPlan && tier !== 'read') gate = 'block'; // this coordinator turn only reads and summarizes its submitted run
    // v0.8-S4b B3: a persistent fine-grained allow rule (config.toolAllowRules) short-circuits a
    // gate:'ask' to 'allow' WITHOUT prompting. This is the finer-grained cousin of bypass mode: it
    // only applies to native tools (bridged tools aren't in the rule table) and normalizeConfig has
    // already guaranteed only read/edit-tier names can be persisted, so an exec tool can never land
    // here even if a rule was smuggled into the file.
    // F5 (安全·自防御): re-check the native tier at the decision point — do NOT rely on normalizeConfig
    // having cleansed the rule table upstream. Only read/edit-tier native tools may be auto-allowed by a
    // persistent rule; an exec/desktop rule (however it got into the file) can never short-circuit here.
    // 安全走查 S1:联网请求带疑似载荷时的这一问,不被「始终允许」规则短路 —— 否则用户对一次长网址点过「始终允许」,保护就对所有后续请求永久失效。
    if (gate === 'ask' && !bridge && (await configAtCall(config)).toolAllowRules?.[tc.name] === 'allow'
        && (nativeToolTier(tc.name) === 'read' || nativeToolTier(tc.name) === 'edit') && !webPayloadReason(tc.name, args)) gate = 'allow';
    // 第27波:自主性授权书消耗点(native 主 gate)。仅在 gate==='ask' 且 !bridge 时介入(子集律:只 ask→allow);
    // 命中 → 就地降 allow + 计数 + 事件。exec/edit/read 全档可授,但均受 grant 的路径 glob / cmdAllow / TTL / 次数约束,
    // 且真正执行仍过 guardFileToolPath/SSRF/journal。子代理有独立 gate(runSubAgentCore),【不】走此处 → 不消耗父授权(R-P1-1)。
    if (gate === 'ask' && !bridge) {
      const grantHit = consumeGrant(session, tc.name, args, 'native', workingDir);
      if (grantHit) { gate = 'allow'; onEvent({ type: 'autonomy_grant_consumed', grantId: grantHit.grantId, tool: grantHit.tool, tier: grantHit.tier, remaining: grantHit.remaining }); }
    }
    let agreed = { how: gateBefore === 'ask' && gate === 'allow' ? 'thread' : 'mode' };   // nobody is asked: an earlier yes (rule, grant), or the mode. A question below says more
    // 审计 N4:设置里关掉的命令/桌面工具在分发点拒绝(不弹权限窗、不执行;offer 面只是藏 schema,bypass/auto 下 gate 恒放行)。
    // 2026-10:桥接目标同样判(内置桌面 MCP 的命令族 / 桌面族 / 转调器,见 07 toolDisabledByPolicy;外部 MCP 恒放行)。
    // 管家回合不判:它的工具面只有 steward_*,非管家工具在上面的 gate 里已经一律 block。
    const policyOff = await toolSwitchedOffNow(isStewardTurn, tc.name, config, session, bridge);   // 此刻的开关,不是回合开头的
    if (late || policyOff) {
      resultObj = late || toolDisabledResult(tc.name, policyOff);
    } else if (gate === 'block') {
      resultObj = { ok: false, error: `blocked by permission mode '${modeNow()}' (${tier} tool)` };
    } else {
      if (gate === 'ask' && !bridge) resultObj = (await preflightWriteBoundary(tc.name, args, { session, config: configNow(), workingDir })) || undefined;   // 走查 U5:越界的写不弹窗
      if (gate === 'ask' && !resultObj) {
        const pauseOpts = unattendedPause({ config, driverAuto, reg, session, saveOpts: turnSaveOpts, tool: tc.name, tier });
        const asked = await askAboutCall(args, callQuestion({ name: tc.name, bridge, ctx: { session, config, workingDir }, configNow, stopped,
          routeOf: name => resolveBridge(bridgedRoute, name), gateNow: given => allows(tier, tc.name, given),
          put: async (given, origin) => requestNativePermission(session.id, tc.name, given, onEvent, permissionWaitMs(session.id, config, session), tier, pauseOpts,
            { ...await origin(), owner: executionOwner }) }));
        reg.pausePending = false; // 决定/TTL-deny/clearPending 任一使 await 返回 → 解除暂停豁免;并把看门狗时钟重置(暂停不算空闲)
        reg.lastEventAt = Date.now();
        resultObj = callNotAllowed(asked);
        if (!resultObj) ({ args, agreed } = asked);
      }
      if (!resultObj) {
        if (bridge) {
          const client = await getBridgedClient(bridge.serverId, config); // 47b:死/缺自动重连(超时杀后自愈)
          if (!client) resultObj = { ok: false, error: bridgedServerUnavailableMessage(bridge.serverId) };
          else {
            // v1.2: Office 软闸(工具层)——终端命令内联手写 Office 在分发前拦截(force 泄压)。
            const gateRefusal = bridgedOfficeScriptGate(tc.name, args)
              || await bridgedReadPathGate(tc.name, args, { sessionId: session.id, session, config, workingDir });   // 审计 A②:桥接读文件过读边界
            const relArg = gateRefusal ? null : bridgedWriteRelativePathArg(tc.name, args); // v1.4.1 audit #9
            if (gateRefusal) { resultObj = gateRefusal; }
            else if (relArg) { resultObj = { ok: false, error: `桌面控制写文件必须用【绝对路径】。参数「${relArg}」是相对路径,无法建立检查点/回撤(会变成不可撤销的写)。请用完整绝对路径(如 盘符:\\文件夹\\文件.xlsx)重试。` }; }
            else {
              // v1.5-W1.5 (T3): ACC 写族工具动文件之前先存 before 快照进 checkpoint journal —— 分发执行
              // 之前(callTool 之前)插入。失败静默(不阻断工具)。gate 已通过 → 快照 gate 通过后、真正调用前。
              try {
                shared = await waits.shared(tc, tc.name, args, bridge, recheckAfterWait);
                const toolResources = inferToolResources(tc.name, args, bridge, workingDir, tier, config, '', session).concat(shared.specs);
                hold.token = await waits.lease(tc, toolResources);
                shared.begin();
                resultObj = await waits.run(
                  tc, hold,
                  async signal => {
                    recheckAfterWait(); const off = await toolSwitchedOffNow(isStewardTurn, tc.name, config, session, bridge); if (off) return toolDisabledResult(tc.name, off);   // 问人、排队都可能等上很久
                    const checkpoint = await journalBridgedWrite(tc.name, args, session, config, { sessionId: session.id, turnSeq: session.turnSeq });
                    try {
                      if (typeof PrivacyGateway !== 'undefined') args = await PrivacyGateway.revalidateExecution(tc.name, args, { bridge, session, config, workingDir, signal });
                      if (executionOwner && executionOwner.authority) await revalidateSessionExecutionPermission(session.id, executionOwner);
                      if (ctrl?.signal?.aborted) return waits.stopped();
                      const result = await RuyiHyperLink.call(client, bridge, args, {
                        session, config, workingDir, signal, stopped, agreed, ask: asksFor(toolResources, signal)(client, checkpoint),
                        canPoll: (cfg = config) => TOOL_TIER_RANK[tier] >= TOOL_TIER_RANK[bridgedToolTier({ ...bridge, toolName: RuyiHyperLink.statusToolOf(bridge.serverId) || bridge.toolName }, cfg, {})],
                        recheck: async () => {
                          if (executionOwner?.authority) await revalidateSessionExecutionPermission(session.id, executionOwner);
                        }
                      });
                      recordThreadResource(session, 'mcpServers', bridge.serverId, result);
                      await checkpoint?.complete(result);
                      return result;
                    } finally { checkpoint?.release(); }
                  },
                  true,
                );
              } catch (e) { resultObj = toolFailureResult(e); }
              finally { if (shared) resultObj = shared.leave(resultObj); }
            }
          }
        } else if (tc.name === 'request_user_input') {
          if (typeof PrivacyGateway !== 'undefined') args = await PrivacyGateway.revalidateExecution(tc.name, args, { sessionId: session.id, session, config, workingDir, signal: ctrl && ctrl.signal, mainTurn: true });
          if (executionOwner && executionOwner.authority) await revalidateSessionExecutionPermission(session.id, executionOwner);
          if (typeof PrivacyGateway !== 'undefined') PrivacyGateway.assertExecution(tc.name, args, { sessionId: session.id, session, config, workingDir, signal: ctrl && ctrl.signal, mainTurn: true });
          // A Provider function call pauses this tool iteration until the matching UI answer arrives.
          // Its structured result is appended as the normal role:'tool' reply below, so every
          // OpenAI-compatible backend sees the choice in the protocol shape it already understands.
          const answer = await requestUserQuestion(session.id, tc.id, args.questions, onEvent, config.questionTimeoutMs, said.text);
          resultObj = answer && answer.ok
            ? { ok: true, answers: answer.answers, content: answer.content }
            : { ok: false, error: (answer && (answer.error || answer.content)) || 'question cancelled' };
        } else if ((tc.name === 'todo_write' || tc.name === 'mission_update' || tc.name === 'request_user_input')
            && validateNativeToolArgs(tc.name, normalizeMetaToolArgs(tc.name, args))) {
          // 闭包特例不经 toolCall,修前也就跳过了 13f 的入参校验:todo_write {} / {items:'a, b'} 回 ok:true 并把计划清空。
          // 先过同一道校验(先认同义词),不合格就把校验信封原样交回,让模型照提示重调。
          resultObj = validateNativeToolArgs(tc.name, normalizeMetaToolArgs(tc.name, args));
        } else if (tc.name === 'todo_write') {
          if (typeof PrivacyGateway !== 'undefined') args = await PrivacyGateway.revalidateExecution(tc.name, args, { sessionId: session.id, session, config, workingDir, signal: ctrl && ctrl.signal, mainTurn: true });
          if (executionOwner && executionOwner.authority) await revalidateSessionExecutionPermission(session.id, executionOwner);
          if (typeof PrivacyGateway !== 'undefined') PrivacyGateway.assertExecution(tc.name, args, { sessionId: session.id, session, config, workingDir, signal: ctrl && ctrl.signal, mainTurn: true });
          // v0.8-S3 provider-engine special-case: unlike other tools, todo_write must persist to the
          // session (session.todos) and drive the UI step-bar. This closure holds the session + onEvent,
          // so handle it here (mirrors the bridge special-case) rather than in the context-free toolCall().
          // 21-E5 (metaToolHintsV1): 内容哈希去重 —— 相同 normalize 结果且无状态变化的重复写入拒绝
          // 落盘并返回 unchanged,省掉孤立 meta 往返;配对铁律不变(每个调用仍返回一个 result)。
          const items = normalizeTodoItems(args.items);
          const sameAsCurrent = items.length > 0 && JSON.stringify(items) === JSON.stringify(session.todos || []);
          const dedupe = config.metaToolHintsV1 === true && sameAsCurrent;
          if (!dedupe) {
            onEvent({ type: 'todo', ...keepTodos(session, items) });
          }
          resultObj = dedupe
            ? { ok: true, count: items.length, unchanged: true, note: '任务清单与当前状态一致,跳过重复写入' }
            : { ok: true, count: items.length };
        } else if (tc.name === 'mission_update') {
          if (typeof PrivacyGateway !== 'undefined') args = await PrivacyGateway.revalidateExecution(tc.name, args, { sessionId: session.id, session, config, workingDir, signal: ctrl && ctrl.signal, mainTurn: true });
          if (executionOwner && executionOwner.authority) await revalidateSessionExecutionPermission(session.id, executionOwner);
          if (typeof PrivacyGateway !== 'undefined') PrivacyGateway.assertExecution(tc.name, args, { sessionId: session.id, session, config, workingDir, signal: ctrl && ctrl.signal, mainTurn: true });
          // 第26波b provider-engine 特例:in-process 合并进 session.mission(闭包持 session + onEvent)。
          if (session.mission) {
            // 对抗轮 P1: 模型路径 trusted=false —— 不能设 check.cmd、不能把 done 回退 pending。
            session.mission = applyMissionUpdate(session.mission, { milestones: args.milestones, goal: args.goal }, false); rearmMission(session.mission);
            // 第72波:complete 章【推迟到回合收尾】盖(见 10b finish) —— 此刻本回合
            // 的 turnSummary 尚未入 session.messages,立即盖章会让结果快照漏算完成它的这个回合。
            Object.defineProperty(session, '__missionFinalizeHow', { value: 'update', writable: true, configurable: true, enumerable: false });
            onEvent({ type: 'mission', mission: session.mission });
            resultObj = { ok: true, milestones: session.mission.milestones.length };
          } else {
            resultObj = { ok: false, error: '当前会话没有活动任务账本(Mission);简单任务无需 mission_update' };
          }
        } else {
          // hb360 C1: read-tier 并行批命中 → 直接取预执行结果(等价于原 toolCall 路径,见 09 的 readAhead)
          if (early.results.has(tc)) {
            resultObj = early.results.get(tc);
          } else {
          // v0.8-S4a: pass the live checkpoint-journal context so file_write/file_edit/file_delete
          // record a `before` snapshot under this session's current turnSeq (serve process path).
          // v1.1-W2 (T1): also thread session+config so http_download can guard its落盘 dest against the
          // session's allowed workspace roots (guardDownloadDest → guardFileToolPath write guard).
          try {
            // A tool_invoke_* proxy to a bridged tool takes that tool's own leases. A HyperLink component
            // also gets the direct route's interruptible wait: a HyperLink resume may wait minutes, so it
            // never holds the workspace and steer/stop end it. RuyiHyperLink.call only stops waiting on that
            // signal and never ends the engine process; other proxied bridged targets keep their behaviour.
            // Command classification can read Git settings or scripts synchronously, even for a command that takes no lease.
            if (recover && TURN_FILE_COMMAND_TOOLS.has(unwrapToolInvokeCall({ name: tc.name, input: args }).name) && !await recover(ctrl.signal))
              throw Object.assign(Error('workspace_file_busy'), { toolFailure: { code: 'workspace_file_busy' } });
            const target = providerToolLease(tc.name, args, bridgedRoute, workingDir, tier, config, session);
            shared = await waits.shared(tc, target.name, target.args, target.bridge, recheckAfterWait);
            const resources = target.resources.concat(shared.specs); hold.token = await waits.lease(tc, resources);
            shared.begin();
            resultObj = await waits.run(
              tc, hold,
              // mainTurn:会话自己的主回合标记(08 子代理、MCP 子进程、/api/tools 都不带)。只写本会话旁车的工具(C2 scratchpad_write)
              // 据此 fail-closed;代理 tool_invoke_* 把同一个 ctx 原样转给目标(12 invokeAdaptiveMcpTool)。
              async signal => recheckAfterWait() || toolCall(tc.name, args, preparedToolMedia.bind({ resourceLease: hold.token, stopped, agreed, asks: asksFor(resources, signal || undefined), sessionId: session.id, turnSeq: session.turnSeq, session, config: configNow(), provider, execution, workingDir, signal, mainTurn: true, executionOwner, workspaceFiles: files(), textReadMax, contextWindow, skillPageOwner })),
              // 审计 N1:tool_invoke_* 代理的目标是 powershell_run/script_run 时同样可被 steer/stop 中断(信号经 ctx 一路转发到目标)。
              waits.interruptible(target.name) || RuyiHyperLink.speaks(target.bridge?.serverId),
            ); // P3-4: workingDir 单一真源(skill_read 优先用它)
          }
          catch (e) { resultObj = toolFailureResult(e, allTools.map(t => t.function && t.function.name)); } // 审计 N5:未知工具附 did-you-mean
          finally { if (shared) resultObj = shared.leave(resultObj); }
          }
          if (tc.name.startsWith('tool_invoke_')) resultObj = preparedToolMedia.transfer(resultObj, promoteProxiedNativeTool(args, resultObj));   // 代理到原生工具 → 装进下一发的工具表
        }
      }
    }
    return { result: resultObj, args };
  }
  return { runGatedCall };
}
Object.assign(TurnParts, { createToolWaits, createTurnHelpers, createToolGate, createGatedCall });
