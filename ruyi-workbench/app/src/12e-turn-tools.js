// Parts of a provider turn (09 runOpenAiTurn) around its tools: waiting for them, and the helpers that it sends out.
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
    const result = await resumeAgentRunByModel({ sessionId: session.id, runId: args.runId, getPermissionMode: effectivePermissionModeNow, origin: { reg, owner: executionOwner } });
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
    if (resolved.error) return { ok: false, error: resolved.error, startedCount: 0 };
    const plan = planNodeProviders(resolved.nodes, { config, current: provider, providerId: args.providerId || args.provider, roles: agentRoles, userChose: resolved.userChose === true || fromDelegation || (!!resolved.followup && !args.providerId && !args.provider) });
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
    const background = args.background === true;
    const modelNotes = [...(plan.notes || []), ...orchestrateModelNotes(resolved.nodes, plan.home || provider)];   // model 不在服务商清单里:只提示,不拒绝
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
    const failedRun = error => ({ schemaVersion: 4, id: runId, sessionId: session.id, turnSeq: session.turnSeq, kind: 'orchestrate_agents', background, launchedByModel: background, status: 'failed', createdAt: nowIso(), updatedAt: nowIso(), completedAt: nowIso(), error, nodes: [] });
    if (background) {
      backgroundAgentRunIds.add(runId);
      // Initial admission is reserved before the asynchronous launch.
      // 事件只在【本回合】仍是活回合时进父流(关掉的 SSE 不写);run 自己的 progressLog/事件日志与 GET /api/agent-runs 是权威实时面。
      const detachedOnEvent = evt => { if (activeChildren.get(session.id) === reg) onNestedEvent(evt); };
      void runAgentWorkflow({ ...common, launchedByModel: true, onEvent: detachedOnEvent, ctrl: null, onComplete: run => deliverAgentRunEnvelope(session.id, run) })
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
Object.assign(TurnParts, { createToolWaits, createTurnHelpers });
