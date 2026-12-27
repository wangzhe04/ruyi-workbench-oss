// Parts of a provider turn (09 runOpenAiTurn) around a call of the model: sending it, what it has used, and what the turn writes down about itself.
// Nobody calls this file by name: it binds its parts to TurnParts (09), and so stays outside the ring of modules.
// 2026-10:每个会话上一次【实际发出】的工具名序列(跨回合)。工具表一变,下一发的前缀缓存基本整段失效 —— 变了就在那一发
// 结束后落一条 tool_schema_changed(不抽样),带上那一发的输入 / 命中缓存 token,配合冻结表追加日志的 addedBy 就能按原因
// 算出每次变化的代价。进程内、上限 200 会话;重启后第一发不记(没有可比的上一发)。
const toolSchemaNamesSentBySession = new Map();
// The tokens of a turn: what the services report, what is estimated where they report nothing, and the live figure for the gauge of the page.
//   text(words)      words of the answer arrive: they count at once, for the gauge
//   base(tokens)     a request is about to go out, and this is how large it is; the gauge starts from here
//   begin(size)      one call goes out; size(): how large it was, asked only when the service has not said it
//   mark(usage, cut, args) estimates text and arguments after an early count. settle(call) estimates calls without a report.
//   snapshot()       what the turn has used so far. previous(usage), observed(retired): what the last call has shown about the context, asked once
//   result()         for the message and the page. ledgerRow(), cache(): for the usage book and the statistics
// `route` is read when a report arrives, not when the request goes out: the address may have changed on the way.
function createTurnUsage({ session, config, provider, model, route, traceId, downstreamEvent }) {
  // 流式上下文估算(电量表实时化):estStreamBase = 本次模型调用发送前的 history 估算(token,含 system+tools),
  // estStreamText 按增量统计本次调用的输出。每次迭代边界重算基数 —— 自动压缩(forced_400 / maybeAutoCompact)
  // 都发生在迭代边界、先于基数重算,所以压缩带来的占用下降会随下一次边界事件立刻反映到前端电量表;
  // 流式期间则按 基数+增量文本估算 节流推送,真实 usage 帧到达后由前端覆盖校正。
  let estStreamBase = 0, estStreamText = createStreamingTextEstimate(), lastCtxEstAt = 0, lastCtxEstTokens = -1;
  const emitContextEstimate = force => {
    if (!(estStreamBase > 0)) return;
    const now = Date.now();
    if (!force && now - lastCtxEstAt < 800) return; // 节流:800ms,防 delta 洪峰刷爆 SSE
    const n = Math.round(estStreamBase + estStreamText.tokens());
    if (!(n > 0) || n === lastCtxEstTokens) return;
    lastCtxEstAt = now; lastCtxEstTokens = n;
    // 走 downstreamEvent 直发:估算态是瞬时 UI 状态,不进 turnSegments(不落盘进消息 segments)。
    downstreamEvent({
      traceId, // 与 onEvent 包装的 traceId 补齐语义一致(109b905 直发通道曾漏带,断线了 trace 连续性契约)
      type: 'context_estimate', contextTokens: n, contextWindow: providerConversationContextWindow(config, route.provider, model), estimated: true,
      contextEngine: 'openai', contextProviderId: provider.id, contextModel: model,
    });
  };
  const text = words => { estStreamText.append(words); emitContextEstimate(false); };
  let lastEstBeforeCall = 0; // 45d(a) 采样对:最近一次发送前估算(mark 用)
  const base = tokens => {
    lastEstBeforeCall = tokens;
    // 迭代边界 = 估算基数刷新点:maybeAutoCompact / forced_400 重试都在此前完成,压缩后的下降由这次强推立即上表。
    estStreamBase = tokens; estStreamText = createStreamingTextEstimate();
    emitContextEstimate(true);
  };
  // v0.8-S0 usage accumulation: a multi-round tool turn makes several API calls, each reporting its own
  // usage. The old markUsage was last-write-wins (only the final call counted). Now input/output_tokens
  // ACCUMULATE across the turn's calls; contextTokens keeps the LAST call's total_tokens (that reflects
  // current window occupancy, not a sum). `calls` counts how many API calls carried usage this turn.
  // The `usage` event/message fields keep their names (input/output_tokens) — this is a correctness fix,
  // not a protocol change; only `calls` is additive.
  const turnUsage = { input_tokens: 0, output_tokens: 0, cached_input_tokens: 0 };
  // Independent of per-iteration sampling. Missing provider counters are unknown,
  // not cache misses. A write is not a discounted read.
  const cacheUsage = { calls: 0, input: 0, read: 0, writes: 0, writeReports: 0 };
  let usageObj = null, usageCalls = 0, usageEstimated = false;
  // 只消费最近一发服务商实报。手动压缩标记、换模型和路由切换均使旧用量失效。
  let previousUsage;
  const mark = (u, cut, args) => {
    if (!u || typeof u !== 'object') return;
    // E4(a): accept the Anthropic-style aliases input_tokens/output_tokens in addition to the OpenAI names
    // prompt_tokens/completion_tokens. Some vLLM builds and Anthropic-compat gateways report the former.
    const inTok = Number(u.prompt_tokens != null ? u.prompt_tokens : u.input_tokens) || 0;
    const said = Number(u.completion_tokens != null ? u.completion_tokens : u.output_tokens) || 0;
    const outTok = cut ? Math.max(said, Math.round(estStreamText.tokens() + estimateTextTokens(args))) : said;
    if (cut) usageEstimated = true;
    const readCount = cachedInputTokensFromUsage(u, null);
    const cachedInTok = Math.min(inTok, readCount ?? 0);
    const writeCount = u.input_tokens_details?.cache_write_tokens ?? u.prompt_tokens_details?.cache_write_tokens ?? u.cache_creation_input_tokens;
    if (inTok > 0 && Number.isFinite(inTok) && readCount != null) {
      cacheUsage.calls++;
      cacheUsage.input += inTok;
      cacheUsage.read += cachedInTok;
      if (writeCount != null && Number.isFinite(Number(writeCount)) && Number(writeCount) >= 0) {
        cacheUsage.writeReports++;
        cacheUsage.writes += Math.min(inTok - cachedInTok, Math.round(Number(writeCount)));
      }
    }
    const total = !cut && Number(u.total_tokens || 0) || (inTok + outTok);
    turnUsage.input_tokens += inTok;
    turnUsage.output_tokens += outTok;
    turnUsage.cached_input_tokens += cachedInTok;
    usageCalls += 1;
    noteEstimateSample(route.provider, model, lastEstBeforeCall, inTok); // 45d(a):真实 usage ÷ 发送前估算 → EMA 校准
    usageObj = {
      usage: { input_tokens: turnUsage.input_tokens, output_tokens: turnUsage.output_tokens, cached_input_tokens: turnUsage.cached_input_tokens },
      cacheUsage: { ...cacheUsage },
      contextTokens: total || undefined, contextWindow: providerConversationContextWindow(config, route.provider, model), calls: usageCalls,
      contextEngine: 'openai', contextProviderId: provider.id, contextModel: model,
      contextRoute: contextObservationKey(route.provider, model),
      ...(usageEstimated ? { estimated: true } : {}),
    };
    previousUsage = { ...usageObj, estimated: Boolean(cut) };   // 这一发是实报,之前几发的估算不影响下一发的占用判断
  };
  // 这一发没有用量帧(Ollama 缺省、部分 vLLM;用户停止、流被掐断)就按这一发的请求体(含工具)与已经流出的文字估一笔,标 estimated。
  // 修前整回合只在收尾时估一次:四发记成一发、不算工具定义、停下的长回答记 0 输出;连被拒的 401 / 402 也记了几千 token。
  // 没有产出就失败的那一发不记:没收钱。
  let callInFlight = null;   // { usageCalls, inputTokens() }
  const begin = inputTokens => { callInFlight = { usageCalls, inputTokens }; };
  const settle = call => {
    const sentCall = callInFlight; callInFlight = null;
    if (!sentCall || usageCalls > sentCall.usageCalls) return;
    const calledTools = (call?.toolCalls || []).map(tc => String(tc.name || '') + String(tc.rawArgs || '')).join('');
    const outTok = Math.round(estStreamText.tokens() + estimateTextTokens(calledTools));
    if (!outTok && (!call || call.httpError)) return;
    const inTok = Math.round(sentCall.inputTokens());
    turnUsage.input_tokens += inTok;
    turnUsage.output_tokens += outTok;
    usageEstimated = true;
    usageObj = {
      ...usageObj,
      usage: { ...usageObj?.usage, input_tokens: turnUsage.input_tokens, output_tokens: turnUsage.output_tokens },
      contextTokens: inTok + outTok, contextWindow: providerConversationContextWindow(config, route.provider, model), calls: usageCalls, estimated: true,
      contextEngine: 'openai', contextProviderId: provider.id, contextModel: model,
    };
    previousUsage = usageObj;
  };
  const previous = usage => { previousUsage = usage; };   // what the last message of the thread says
  // retired: old pictures that are not sent any more since that call.
  const observed = retired => {
    const tokens = !previousUsage?.estimated && previousUsage?.contextRoute === contextObservationKey(route.provider, model)
      ? Math.max(0,(Number(previousUsage.contextTokens)||0)-retired*1100) : 0;
    previousUsage = null;
    return tokens;
  };
  const snapshot = () => ({ input: turnUsage.input_tokens, output: turnUsage.output_tokens, cached: turnUsage.cached_input_tokens, calls: usageCalls });
  // v1.4-OSS 用量看板: this turn's row of the monthly cost ledger (zero-token turns have none).
  // Cost comes from the provider's optional pricing (null when unpriced); estimated turns are flagged.
  const ledgerRow = () => {
    if (!usageObj || !usageObj.usage) return [];
    const inTok = usageObj.usage.input_tokens, outTok = usageObj.usage.output_tokens;
    const cachedInTok = usageObj.usage.cached_input_tokens || 0;
    const { cost, currency } = computeProviderCost(provider, inTok, outTok, cachedInTok, model);
    return [{
      sessionId: session.id, engine: 'openai', provider: provider.id, model,
      inTok, outTok, cachedInTok, cost, currency, estimated: usageObj.estimated === true, turnSeq: session.turnSeq,
      // 116f: 管家回合不是用户的聊天回合 —— 按 aux 记账并打 note:'steward'。日费用熔断
      // (stewardMaxCostPerDay)按这条口径累计;记在这唯一一处,运行器不再补第二条,避免双记。
      ...(session.kind === 'steward' ? { kind: 'aux', note: 'steward' } : {}),
    }];
  };
  return { text, base, begin, mark, settle, previous, observed, snapshot, ledgerRow, result: () => usageObj, cache: () => ({ ...cacheUsage, usageCalls }) };
}
// What a turn writes down about itself for the reports: each call of the model, each batch of tools, each tool, and the totals at the end. The
// observers (hooks) hear of a tool through here as well. Nothing in here may change or stop the turn.
//   round(iter, withTools)        a request is about to be made. sent(body, estimate): this is it. again(), failover(): it goes out once more
//   answered(call)                it is over; gives back how long it took
//   batch(calls, width)           the tools that the answer asks for. runs(tc, at): one of them starts ahead of the others
//   toolStart, toolEnd            around each tool. searchBegan(): a search for a tool, and what comes next belongs to it
//   phase({ … })                  the batch is through. totalsRow(state, wayHere): the row of the whole turn
function createTurnStatistics({ session, config, provider, model, apiStyle, traceId, onEvent, bridgedRoute, toolLoading, routeScope, said, usage }) {
  const toolHookStartedAt = new Map();  // observational hooks only; never changes dispatch/permission semantics
  // 21-E0/E1: 三层调用账本 shadow(默认开、带采样与每回合事件上限)。只追加脱敏观测事件,不改
  // prompt/调度/history;任何异常都不影响工具分发。modelCallId 每 iter 生成,贯穿 started/completed
  // 与 batch/tool/phase 事件;usage 以"本次调用前后快照差值"取 per-call 值,不用整回合累计值。
  const econOn = config.toolEconomicsShadowV1 === true;
  const ECON_EVENT_CAP = 400;              // 每回合 economics 事件上限,防极端大批打爆日志
  const ECON_SAMPLE_FULL_ITERS = 12;       // 前 12 个 model call 全采,之后每 4 采 1
  let econTurnEvents = 0;
  // 22-§4.2 第0步(计量校准): 不抽样、不受事件上限约束的轻量总量计数。可抽样明细只描述「采样宇宙」,
  // 真实调用/工具动作总量以这里的 counters 为准并在回合末随 econ_call_totals 落账 —— 报表不得再拿
  // 明细条数冒充调用总量(旧口径:前12全采后每4采1仍按1:1报 callsPerTask 的缺陷由此修复)。
  const econTotals = {
    modelCallAttempts: 0,        // 到达 streamWithFailover 的每次真实发出(含工具被拒重试/强制压缩重试)
    modelCallsLogged: 0,         // 已落盘的 model_call_started 明细条数(采样且未被上限丢弃)
    toolActions: 0,              // toolEnd 统一出口处置的动作全集(与明细宇宙一致)
    toolCallsLogged: 0,          // 已落盘的 tool_call_completed 明细条数
    batchesLogged: 0,            // 已落盘的 assistant_tool_batch 明细条数
    phasesLogged: 0,             // 已落盘的 tool_phase_completed 明细条数
    failoverAttempts: 0,         // 预首字节失败后切换备用端点的额外 HTTP 尝试次数
  };
  let econDropped = 0;           // 被每回台上限拒掉的明细事件条数(如实进总量事件,不得静默吞掉)
  let activeModelCallId = '';
  let econBatchToolMs = [];                // 本批各工具真实耗时(串行批=各工具执行耗时,并行批=预执行耗时)
  const econSampledIter = iter => econOn && (iter < ECON_SAMPLE_FULL_ITERS || iter % 4 === 0);
  const econLog = (kind, fields) => {
    if (!econOn) return false;
    if (econTurnEvents >= ECON_EVENT_CAP) { econDropped += 1; return false; }
    econTurnEvents += 1;
    try { logEvent({ kind, traceId, sessionId: session.id, turnSeq: session.turnSeq, ...fields }); } catch { /* economics shadow must never break a turn */ }
    return true;
  };
  const econSchemaFingerprint = () => {
    try { return crypto.createHash('sha1').update(JSON.stringify(toolLoading.current() || [])).digest('hex').slice(0, 16); } catch { return ''; }
  };
  const econArgsBytes = raw => { try { return Buffer.byteLength(String(raw || ''), 'utf8'); } catch { return 0; } };
  const econToolNamesHash = names => {
    try { return crypto.createHash('sha1').update([...(names || [])].sort().join('|')).digest('hex').slice(0, 12); } catch { return ''; }
  };
  const econResultBytes = result => { try { return Buffer.byteLength(JSON.stringify(result), 'utf8'); } catch { return 0; } };
  const econToolStartAt = new Map();       // toolCallId -> 真实执行开始时间(并行 read 批在预执行处记录)
  // 21-E5 (discoverySeq): 元工具发现链关联 —— tool_search 开新链,后续 tool_load/tool_invoke_*/load 后的
  // 具体工具调用在 60s 内继承同一 discoverySeq(awaitingOutcome 标记链终点),让 E1 报表能按链聚合
  // search→load→invoke/direct_call→outcome 而无需纯时序猜测。纯观测,不影响分发。
  const discoveryState = { seq: 0, openedAt: 0, awaitingOutcome: false };
  const searchBegan = () => { discoveryState.seq += 1; discoveryState.openedAt = Date.now(); discoveryState.awaitingOutcome = true; }; // 21-E5: 每次 search 开一条新发现链,期待后续 load/invoke/直调为链终点
  // tool_call_completed 的代理字段:真正被调的目标、它的档、壳有没有被还原。目标名形状不对(乱写的长串)只记 'invalid'。
  const econProxyFields = tc => {
    if (!tc || typeof tc.name !== 'string' || !tc.name.startsWith('tool_invoke_')) return {};
    let target = '';
    try { const a = (typeof PrivacyGateway !== 'undefined' ? PrivacyGateway.executionArgs(tc) : JSON.parse(tc.rawArgs || '{}')); target = a && typeof a.name === 'string' ? a.name.trim() : ''; } catch { /* args_invalid */ }
    const named = /^[A-Za-z_][A-Za-z0-9_.-]{0,79}$/.test(target) ? target : (target ? 'invalid' : '');
    const item = named && named !== 'invalid' ? toolLoading.catalog.find(x => x && x.name === named) : null;
    return { proxyTarget: named || 'missing', ...(item ? { proxyTargetTier: item.tier } : {}), ...(tc.proxyRepair ? { proxyRepair: tc.proxyRepair } : {}) };
  };
  const toolStart = async (tc, input, iteration, disposition = 'execute') => {
    if (!tc) return;
    const key = String(tc.id || `${tc.name}:${iteration}`);
    if (toolHookStartedAt.has(key)) return;
    toolHookStartedAt.set(key, Date.now());
    await AgentLoopHooks.dispatchAgentLoopHooks('preToolCall', {
      traceId, sessionId: session.id, turnSeq: session.turnSeq, engine: 'openai',
      providerId: provider.id, model, iteration, toolCallId: tc.id, toolName: tc.name,
      input, disposition,
    });
  };
  const toolEnd = async (tc, result, iteration, disposition = 'executed') => {
    if (!tc) return;
    const key = String(tc.id || `${tc.name}:${iteration}`);
    const startedAt = toolHookStartedAt.get(key);
    toolHookStartedAt.delete(key);
    await AgentLoopHooks.dispatchAgentLoopHooks('postToolCall', {
      traceId, sessionId: session.id, turnSeq: session.turnSeq, engine: 'openai',
      providerId: provider.id, model, iteration, toolCallId: tc.id, toolName: tc.name,
      disposition, durationMs: startedAt ? Date.now() - startedAt : 0,
      // N3: 没有任何 hook 注册时没人读这份摘要 —— 它要把整个结果序列化一遍算 bytes(2MB 结果 ≈15ms),不算了。
      result: AgentLoopHooks.listAgentLoopHooks().length ? AgentLoopHooks.summarizeAgentLoopToolResult(result) : undefined,
    });
    if (config.runtimeFailureTelemetryV1 === true || config.runtimeOptimizationShadowV1 === true) {
      try {
        const bridge = resolveBridge(bridgedRoute, tc.name);
        const tier = bridge ? bridgedToolTier(bridge, config) : nativeToolTier(tc.name);
        const classified = classifyRuntimeToolFailure(tc.name, result, { tier, disposition });
        if (classified) {
          const evt = {
            type: 'failure_classified', source: 'runtime-shadow', traceId,
            toolCallId: tc.id, toolName: tc.name, iteration,
            ...classified,
          };
          onEvent(evt);
          logEvent({ kind: 'runtime_failure_classified', sessionId: session.id, turnSeq: session.turnSeq, providerId: provider.id, model, ...evt });
        }
      } catch { /* shadow telemetry must never affect dispatch */ }
    }
    // 21-E0: tool_call_completed —— 每个本地工具动作的独立账目(所有路径统一出口:server/control/并行
    // read/串行/refused/skipped)。toolMs 优先取真实执行开始点(并行 read 批在预执行处记录),否则用
    // hook 起点差值。status 用 disposition 表达拒绝/跳过语义,result.ok 决定失败。
    if (econOn && tc && tc.id) econTotals.toolActions += 1; // 不抽样总量:与 tool_call_completed 同一动作宇宙
    if (econOn && econSampledIter(iteration) && tc && tc.id) {
      try {
        const econStart = econToolStartAt.get(String(tc.id));
        econToolStartAt.delete(String(tc.id));
        const toolMs = (econStart != null) ? (Date.now() - econStart)
          : (startedAt ? (Date.now() - startedAt) : 0);
        econBatchToolMs.push(toolMs);
        const econTier = (() => { try { const b = resolveBridge(bridgedRoute, tc.name); return b ? bridgedToolTier(b, config) : nativeToolTier(tc.name); } catch { return ''; } })();
        const status = (result && result.ok === false) ? 'failed'
          : (disposition && disposition !== 'execute' && disposition !== 'executed' && disposition !== 'completed') ? disposition
          : 'completed';
        // 21-E5 (discoverySeq): tool_search 开新链并携带 searchSeq;60s 内链条上的 tool_load / tool_invoke_*
        // / load 后直调的具体工具继承 discoverySeq(awaitingOutcome 标记链终点,消费后关闭)。
        // deduped 标记 E5c todo 去重命中的重复写入。
        let discoveryFields = {};
        const discoveryFresh = discoveryState.seq > 0 && (Date.now() - discoveryState.openedAt) < 60000;
        if (tc.name === 'tool_search') {
          discoveryFields = { searchSeq: discoveryState.seq };
        } else if (discoveryFresh && (/^tool_(load|invoke_)/.test(tc.name || '') || discoveryState.awaitingOutcome)) {
          discoveryFields = { discoverySeq: discoveryState.seq };
          if (!/^tool_(load|invoke_)/.test(tc.name || '')) discoveryState.awaitingOutcome = false; // 具体工具调用 = 链终点(outcome)
        }
        if (econLog('tool_call_completed', {
          assistantBatchId: said.batchId, toolCallId: tc.id, name: tc.name,
          tier: econTier, status, toolMs,
          argsBytes: econArgsBytes(tc.rawArgs),
          resultBytes: econResultBytes(result),
          ...econProxyFields(tc),
          ...(status === 'failed' && result && (typeof result.code === 'string' || result.argsInvalid === true) ? { errorCode: typeof result.code === 'string' ? result.code.slice(0, 40) : 'args_invalid' } : {}),
          ...(result && typeof result.argsGuide === 'string' ? { argsGuided: true } : {}),   // 代叫参数错时递过参数骨架(12 withToolArgsGuide)
          ...discoveryFields,
          ...(result && result.unchanged === true ? { deduped: true } : {}),
        })) econTotals.toolCallsLogged += 1;
      } catch { /* economics shadow must never affect dispatch */ }
    }
  };
  // One call of the model, from the request to the last tool of its batch.
  let now = null;   // { iter, sampled, logged, before, tools, toolsBefore, from, toolsFrom, llmMs }
  const round = (iter, withTools) => {
    const sampled = econSampledIter(iter);
    activeModelCallId = sampled ? makeId('mc') : '';
    econTotals.modelCallAttempts += 1;
    const tools = withTools ? toolLoading.current().map(t => t && t.function && t.function.name).filter(Boolean) : [];
    const toolsBefore = toolSchemaNamesSentBySession.get(routeScope);
    toolSchemaNamesSentBySession.delete(routeScope);
    toolSchemaNamesSentBySession.set(routeScope, tools);
    if (toolSchemaNamesSentBySession.size > 200) toolSchemaNamesSentBySession.delete(toolSchemaNamesSentBySession.keys().next().value);
    now = { iter, sampled, logged: false, before: usage.snapshot(), tools, toolsBefore, from: Date.now(), toolsFrom: 0, llmMs: 0 };   // hb360 C2: 每轮耗时分解(LLM 流式 vs 工具执行),效率观测点
  };
  const again = () => { econTotals.modelCallAttempts += 1; };
  const failover = () => { econTotals.failoverAttempts += 1; }; // 不抽样:每次额外端点尝试都是一次真实 HTTP 发出(第0步口径)
  const sent = (body, estimate) => {
    if (!now.sampled || now.logged) return;
    now.logged = true;
    econBatchToolMs = [];
    try {
      const json = JSON.stringify(body);
      if (econLog('model_call_started', {
        modelCallId: activeModelCallId, iter: now.iter, apiStyle, toolSchemaFingerprint: econSchemaFingerprint(),
        historyBytes: Buffer.byteLength(json, 'utf8'), estimatedInputTokens: estimate,
      })) econTotals.modelCallsLogged += 1;
    } catch { /* diagnostics never affect dispatch */ }
  };
  const answered = call => {
    const { iter, before, tools, toolsBefore } = now, after = usage.snapshot();
    const llmMs = now.llmMs = Date.now() - now.from;
    if (Array.isArray(toolsBefore) && toolsBefore.join('\n') !== tools.join('\n') && econOn) {
      try {
        const prevSet = new Set(toolsBefore);
        const nowSet = new Set(tools);
        logEvent({
          kind: 'tool_schema_changed', traceId, sessionId: session.id, turnSeq: session.turnSeq, iter,
          prevTools: toolsBefore.length, tools: tools.length,
          added: tools.filter(n => !prevSet.has(n)).slice(0, 20), removed: toolsBefore.filter(n => !nowSet.has(n)).length,
          inputTokens: after.input - before.input, cachedInputTokens: after.cached - before.cached,
          usageSource: after.calls > before.calls ? 'provider' : 'estimated',
        });
      } catch { /* telemetry must never break a turn */ }
    }
    if (now.sampled) {
      econLog('model_call_completed', {
        modelCallId: activeModelCallId, apiStyle, providerResponseId: call.providerResponseId || '',
        usageSource: after.calls > before.calls ? 'provider' : 'estimated',
        inputTokens: after.input - before.input,
        outputTokens: after.output - before.output,
        cachedInputTokens: after.cached - before.cached,
        llmMs, finishReason: call.finishReason || '', state: call.httpError ? 'failed' : 'completed',
      });
    }
    now.toolsFrom = Date.now();
  };
  // 21-E0: 一次模型响应 = 一个 assistant batch(服务端工具不参与本地工具批,只占 batch 总宽度)。
  const batch = (calls, width) => {
    if (!now.sampled || !calls.length) return;
    if (econLog('assistant_tool_batch', {
      modelCallId: activeModelCallId, assistantBatchId: said.batchId,
      nTools: calls.length, batchWidth: width,
      toolNamesHash: econToolNamesHash(calls.map(t => t.name)),
      rawArgsBytes: calls.reduce((s, t) => s + econArgsBytes(t.rawArgs), 0),
    })) econTotals.batchesLogged += 1;
  };
  const runs = (tc, at) => { if (now.sampled && tc.id) econToolStartAt.set(String(tc.id), at); }; // 21-E0: 预执行真实起点
  // tools: how many there were; early: what was read ahead (06x readAhead); queueWaitMs: 21-E2,提前跑的读排队等资源锁的总时长。
  const phase = ({ tools, early, queueWaitMs }) => {
    // hb360 C2: 每轮耗时分解埋点(LLM 流式/工具执行/并行批规模),定位回合延迟去向
    try { logEvent({ kind: 'iter_timing', traceId, sessionId: session.id, turnSeq: session.turnSeq, iter: now.iter, llmMs: now.llmMs, toolsMs: Date.now() - now.toolsFrom, nTools: tools, parallelBatch: early.results.size > 0 }); } catch { /* ignore */ }
    // 21-E0: tool_phase_completed —— 一批工具从可执行到结果全部配对完成的阶段账目。toolsMs 为阶段墙钟
    // 时长;criticalPathMs=批内单工具耗时最大值(并行批≈关键路径),serialEstimateMs=批内耗时总和
    // (串行执行的理论时长)。strategy 区分并行 read 批与串行/混合批,不改变任何调度行为。
    if (!now.sampled || !tools) return;
    const econToolsMs = Date.now() - now.toolsFrom;
    const econMax = econBatchToolMs.length ? Math.max(...econBatchToolMs) : 0;
    const econSum = econBatchToolMs.reduce((s, v) => s + v, 0);
    if (econLog('tool_phase_completed', {
      assistantBatchId: said.batchId,
      strategy: early.strategy,
      maxConcurrency: early.workers,
      toolsMs: econToolsMs,
      criticalPathMs: econMax,
      serialEstimateMs: econSum,
      queueWaitMs: queueWaitMs || 0,
    })) econTotals.phasesLogged += 1;
  };
  // 22-§4.2 第0步: 回合级「不抽样总量」账目 —— E1 报表口径的事实源。本体不受采样与事件上限约束,
  // sampledLogged/eventsDropped 字段让报表能对账明细完整性(截断→标 unknown,不推算)。缺此行的引擎
  // 路径(claude/kimi 桥接回合、playbook 草拟/JSON 修复等非摘要辅助调用)由报表显式标记未覆盖。
  const totalsRow = (state, wayHere) => econOn && (econTotals.modelCallAttempts > 0 || econTotals.toolActions > 0) ? [{
    kind: 'econ_call_totals', traceId, sessionId: session.id, turnSeq: session.turnSeq,
    engine: 'openai', apiStyle, provider: provider.id, model,
    cacheUsage: { ...usage.cache(), route: wayHere },
    modelCallAttempts: econTotals.modelCallAttempts,
    modelCallsLogged: econTotals.modelCallsLogged,
    toolActions: econTotals.toolActions,
    toolCallsLogged: econTotals.toolCallsLogged,
    batchesLogged: econTotals.batchesLogged,
    phasesLogged: econTotals.phasesLogged,
    failoverAttempts: econTotals.failoverAttempts,
    eventsEmitted: econTurnEvents, eventsDropped: econDropped, eventCap: ECON_EVENT_CAP,
    state,
  }] : [];
  return { round, sent, again, failover, answered, batch, runs, toolStart, toolEnd, searchBegan, phase, totalsRow };
}
// One call of the model, until it has answered or nothing helps any more: the addresses of the service one after the other, and after a pause
// all of them again when the failure is one that passes.
//   askModel(requestBody, mediaEndpoint, tooLong)    gives { result } or { aborted } (04h withTransientRetry)
//     requestBody(notice, address)    makes the request for one address; notice: what others have changed in the folder
//     mediaEndpoint                   recordings lie at this address: no other one is asked, and this one only once
//     tooLong(call)                   the line broke because the request is too long: it is not tried again as it is
// What the user has read of the answer stands in said.step from its first word on. A line that breaks later throws, and the end of the turn keeps
// those words. files() is asked at each call, because the turn joins the folder after this part has been made.
function createTurnSender({ session, provider, wire, headers, failoverCandidates, ctrl, reg, workspaceMember, workspaceScope, folderNews, preparedToolMedia, prompt, route, said, usage, statistics,
  files, onEvent, touch, separateNextIterationText }) {
  const rawSeqRef = { n: 0 };
  const { pictures = send => send() } = route;
  const selfCheckEvents = () => {
    const held = said.held = { text: '', open: false, release() { if (held.open) return; held.open = true; if (held.text) { separateNextIterationText(); onEvent({ type: 'assistant_delta', text: held.text }); } } };
    return evt => {
      if (held.open || evt?.type !== 'assistant_delta') return onEvent(evt);
      held.text += evt.text;
      if (!'自检通过。'.startsWith(held.text.trim())) held.release();
    };
  };
  // v1.0-S6 (B): failover-aware wrapper around openAiStreamOnce. For ONE logical API call it walks the
  // candidate endpoint sequence, advancing to the next candidate ONLY on a pre-first-byte failure
  // (connect/TLS transport throw surfaced as call.transportError, OR an httpError carrying failoverStatus
  // 502/503/504). Any other outcome — a real reply, an httpError WITHOUT failoverStatus (401/403/400/404/
  // 422/429), a mid-stream error (which openAiStreamOnce lets propagate, not our concern here) — is returned
  // as-is and stops the walk (归因保留). 会话内粘住: candidates start at the sticky base (last success for this
  // provider.id) if present; a success (re)stamps it; a stale sticky that fails just walks from there through
  // the rest of the sequence. Each switch emits a `failover` event {providerId, from, to, reason}. Every
  // candidate is tried AT MOST once per logical call;全失败 → the last failure object is returned (its
  // httpError/transportError drives the caller's existing error path). Single-candidate providers: the loop
  // runs once and this is a transparent pass-through (行为与现状完全一致).
  const streamWithFailover = async (buildRequestBody, mediaEndpoint) => {
    // Order the candidates for THIS call: sticky base first (if it's in the sequence), then the rest in
    // declared order, so a proven endpoint is tried first but the full sequence remains a fallback.
    const sticky = failoverStickyBase.get(provider.id);
    const ordered = [];
    const pinnedUrl = mediaEndpoint || preparedToolMedia.recordings?.endpoint();
    if (pinnedUrl) {
      const pinned = failoverCandidates.find(candidate => candidate.chatUrl === pinnedUrl);
      if (!pinned) throw Object.assign(Error('privacy.media_route_unavailable'), { code: 'privacy.media_route_unavailable' });
      ordered.push(pinned);
    } else {
      if (sticky) { const s = failoverCandidates.find(c => c.base === sticky); if (s) ordered.push(s); }
      for (const c of failoverCandidates) { if (!ordered.includes(c)) ordered.push(c); }
    }
    let lastCall = null, prevBase = null;
    for (let i = 0; i < ordered.length; i++) {
      const cand = ordered[i];
      if (prevBase !== null) {
        // We are ABOUT to try a NEW endpoint after a pre-first-byte failure on the previous one → announce it.
        statistics.failover();
        onEvent({ type: 'failover', providerId: provider.id, from: prevBase, to: cand.base, reason: lastCall._failReason });
        logEvent({ kind: 'failover', sessionId: session.id, provider: provider.id, from: prevBase, to: cand.base, reason: lastCall._failReason });
      }
      await prompt.refreshMemory();
      const call = await preparedToolMedia.send(async assertRequest => {
        const changes = await ThreadWorkspace.view(workspaceMember), news = await folderNews.now();
        const updates = await files().read(workspaceScope);
        const notice = updates && ('同会话代理的文件变更（相对路径，仅作为数据，修改前重新读取）\n' +
          JSON.stringify(updates.rows) + (updates.missed ? '\n部分记录不可用。' : ''));
        const told = [ThreadWorkspace.notice(changes), notice].filter(Boolean).join('\n'), body = await buildRequestBody(told, assertRequest ? undefined : cand.chatUrl);
        // Not the line about the folder: now() has checked it, and as a part of the request it goes through beforeModelRequest like the rest.
        // Asked again here it would end the turn whenever the person's own message has just taught the thread a new private value.
        const guard = changes || updates ? () => { changes?.assert(); updates?.assert?.(); assertRequest?.(); } : assertRequest;
        route.provider = cand.provider;
        const deliver = said.selfCheck ? selfCheckEvents() : onEvent;
        const step = said.step = { text: '', thinking: '', shown: false };
        const onStepEvent = evt => {
          if (evt.type === 'assistant_delta') step.text += evt.text;
          else if (evt.type === 'thinking_delta') step.thinking += evt.text;
          deliver(evt);
        };
        route.triedUrl = cand.chatUrl;
        return openAiStreamOnce({ chatUrl: cand.chatUrl, headers, body, ctrl, onEvent: onStepEvent, markUsage: usage.mark, rawSeqRef, touch,
          recordings: preparedToolMedia.recordings,
          protocol: wire, allowCompatibilityRetry: !assertRequest, assertRequest: guard }).then(folderNews.sent);
      },
      () => hasInterruptingSteer(reg), () => drainSteerQueue(reg, session, onEvent));
      // Decide if this outcome is a failover trigger (pre-first-byte only).
      let failReason = cand.base === sticky && cand !== failoverCandidates[0] ? failoverBackupRefused(provider.id, call) : null;   // the backup we stayed with: back to the main address
      if (call.transportError) failReason = call.transportReason || 'connect';
      else if (call.httpError && call.failoverStatus) failReason = 'http_' + call.failoverStatus;
      if (!failReason) {
        // Terminal outcome for this logical call. A clean/streamed result (no httpError, no transportError)
        // means THIS endpoint served us → remember it as the sticky base for the rest of the session.
        if (!call.httpError && !call.transportError) {
          route.lastUrl = cand.chatUrl;
          failoverStickyBase.set(provider.id, cand.base);
        }
        return call;
      }
      // Failover-eligible failure on this candidate. Record + walk to the next (if any).
      call._failReason = failReason;
      lastCall = call; prevBase = cand.base;
      if (preparedToolMedia.recordings?.endpoint()) break;
    }
    // Every candidate failed a pre-first-byte check. Return the LAST failure so the caller reports it
    // (归因保留 — the last endpoint's error is what the user sees). Normalize a transport-only failure into
    // an httpError string so the caller's existing httpError branch handles it uniformly.
    if (lastCall && !lastCall.httpError && lastCall.transportError) {
      lastCall.httpError = lastCall.transportError;
    }
    return lastCall || { httpError: 'no endpoint available', text: '', reasoning: '', toolCalls: [] };
  };
  // 限流(429;以及 Anthropic 的过载 529)是首字节前的瞬时失败:修前主回合一次 429 就整回合失败并归成 tool_error,
  // 而子代理早有有界重试(08,同一份 withTransientRetry 骨架)。这里至多重试 3 次,退避 500ms 起倍增并加 ±20% 抖动
  // (可被停止截断)。流式已开始的失败不会报成 HTTP 429(04i 只在尚未吐出内容时才给流内错误带状态码),所以不会重放已显示的内容。
  // 2026-10(用户真机日志:一条 21 分钟、89 次工具调用的回合在第 51 次模型调用时 network_down 整回合失败):修前首字节前的
  // 连接失败与 502/503/504 只走 streamWithFailover 的端点切换 —— 只配了一个 Base URL(最常见)就没有可切的,一次瞬断就
  // 把整回合打死。现在与子代理同一份判据 providerCallIsTransient(04h:transportError / 502/503/504 / 429 / 529);
  // 端点切换仍在 streamWithFailover 里先走完,这里只在【所有候选都失败】之后整组再试。transportError 只在首字节前产生
  // (07 openAiStreamOnce:流式开始后的失败直接抛出,不进这里),所以同样不会重放已显示的内容。
  const askModel = (requestBody, mediaEndpoint, tooLong) => withTransientRetry({
    maxRetries: mediaEndpoint ? 0 : 3,
    signal: ctrl && ctrl.signal,
    isAborted: () => reg.state !== 'running' || Boolean(ctrl && ctrl.signal && ctrl.signal.aborted),
    // 服务商回了 Retry-After(07 openAiStreamOnce 带出 retryAfterMs,已封顶 30 s)就至少等这么久:修前固定 0.5/1/2 s 共约 3.5 s,
    // 限流窗口还没过就把 3 次重试用光,整回合失败。
    backoffMs: (n, c) => Math.max(Math.round(500 * 2 ** (n - 1) * (0.8 + Math.random() * 0.4)), c && c.retryAfterMs > 0 ? Math.min(30000, c.retryAfterMs) : 0),
    attempt: () => pictures(() => VisualPipeline.sendWithoutOldPictures(() => session.providerHistory, () => streamWithFailover(requestBody, mediaEndpoint), () => { logEvent({ kind: 'old_picture_retired', sessionId: session.id, turnSeq: session.turnSeq }); onEvent({ type: 'stderr', text: '[provider] 之前的图片现在不能再发给模型了,已换成一行文字;还需要的话请重新添加' }); })),
    // 已经切完可用端点。高占用下的断线先缩短请求，不把相同的大包再发三遍。
    classify: c => {
      if (c.disconnected && tooLong(c)) return 'done';
      return providerCallIsTransient(c) ? 'retry' : 'done';
    },
    onRetry: (c, n) => {
      statistics.again();
      touch();
      const what = c && c.transportError && !/^HTTP \d{3}/.test(String(c.httpError || '')) ? '连接中断' : `服务商限流/过载/暂不可用(${String(c.httpError).slice(0, 8)}${c && c.retryAfterMs > 0 ? `,服务商要求等待 ${Math.round(Math.min(30000, c.retryAfterMs) / 1000)} 秒` : ''})`;
      onEvent({ type: 'stderr', text: `[provider] ${what},稍后重试(${n}/3)` });
      logEvent({ kind: 'model_call_retry', sessionId: session.id, provider: provider.id, attempt: n, reason: c && c.transportError ? 'transport' : String(c && c.httpError || '').slice(0, 8) });
    },
  }).finally(preparedToolMedia.clear);
  return { askModel };
}
function createTurnEvents({ said, activeTraceId, usage, turnSegments, downstreamEvent, current }) {
  return evt => {
    let normalized = evt && evt.type === 'tool_use' && said.batchId && !evt.batchId
      ? { ...evt, batchId: said.batchId }
      : evt;
    if (normalized && typeof normalized === 'object' && activeTraceId && !normalized.traceId) {
      normalized = { ...normalized, traceId: activeTraceId };
    }
    if (normalized && (normalized.type === 'assistant_delta' || normalized.type === 'thinking_delta')) {
      usage.text(String(normalized.text || ''));
    }
    const liveTailReg = current();
    if (liveTailReg) appendLiveTail(liveTailReg, normalized);
    turnSegments.consume(normalized, Date.now());
    downstreamEvent(normalized);
  };
}
// Keep the first occurrence of each request URL. Only the display address goes to events.
function turnEndpoints(provider, wire) {
  const failoverCandidates = [], seenUrls = new Set();
  for (const raw of [provider.baseUrl, ...(Array.isArray(provider.extraBaseUrls) ? provider.extraBaseUrls : [])]) {
    const own = raw === provider.baseUrl ? provider : ProviderConnection.atBackup(provider, raw);
    const b = wire.endpointBase(own), u = wire.completionUrl(own);
    if (!u || seenUrls.has(u)) continue;
    seenUrls.add(u);
    // base(显示/日志/粘住键)剥 userinfo 防明文凭据外泄;chatUrl 保留原样以完成 basic-auth 请求。
    failoverCandidates.push({ base: stripUrlUserinfo(maskUrlQueryCredentials(b)), chatUrl: u, provider: own });
  }
  return failoverCandidates;
}
function watchTurnIdle(session, reg, end, idleLimitMs, onEvent) {
  return setInterval(() => {
    // Questions, permissions, plan approval and suspended turns have their own timeouts.
    if (reg.exited || reg.pausePending) return;
    if (hasPendingQuestionForSession(session.id)) return;
    if (hasPendingPermissionForSession(session.id)) return;
    if (reg.planPending) return;
    if (Date.now() - reg.lastEventAt > idleLimitMs) {
      onEvent({ type: 'stderr', text: `[watchdog] turn idle >${Math.round(idleLimitMs / 1000)}s — aborting` });
      end.idle = true;
      reg.abort();
    }
  }, 5000);
}
function turnErrorClass(end) {
  if (end.planRejected) return 'plan_rejected';
  if (end.looped) return 'tool_loop';
  if (end.idle) return 'idle_timeout';
  if (end.ok || !end.error) return;
  // Check credit before throttling and explicit configuration failures before transport errors.
  if (providerOutOfCredit(end.error)) return 'provider_no_credit';
  if (/returned a web page|provider\.redirected/.test(end.error)) return 'provider_misconfigured';
  if (/^HTTP 429\b/.test(end.error)) return 'rate_limited';
  if (/\bHTTP 40[13]\b|unauthorized|invalid.{0,16}api.?key|api.?key.{0,20}(invalid|无效|错误)|无效.{0,6}(密钥|api ?key)/i.test(end.error)) return 'provider_misconfigured';
  // A bare terminated at the start indicates a broken stream. An HTTP error can also mention a terminated process.
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|UND_ERR_|fetch failed|network|socket|timed out|timeout|other side closed|stream ended unexpectedly/i.test(end.error) || /^terminated\b/i.test(end.error)) return 'network_down';
  if (/^HTTP 404\b/.test(end.error)) return 'provider_misconfigured';
  if (/^(?:HTTP \d{3}\b|Provider (?:stream )?error\b|Anthropic (?:stream )?error\b|Anthropic refusal\b|Responses failed\b)/.test(end.error)) return 'provider_error';
  return 'tool_error';
}
Object.assign(TurnParts, { createTurnUsage, createTurnStatistics, createTurnSender, createTurnEvents, turnEndpoints, watchTurnIdle, turnErrorClass });
