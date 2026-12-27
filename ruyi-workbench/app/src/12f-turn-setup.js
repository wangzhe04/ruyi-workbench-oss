// Provider turn preparation and limits. The loop in 09 calls these through TurnParts.
function createTurnInput({ session, config, provider, message, messageMeta, attachments, driverAuto, workingDir, executionOwner }) {
  const promptTaskContext = buildPromptTaskContext(message, session);
  const fullPrompt = `${message}${buildAttachmentPrompt(attachments)}${buildDeliveryRevisionPrompt(messageMeta)}${stewardAssignmentReceipt(session, (Number(session.turnSeq) || 0) + 1)}`;
  async function save(plannedTurnSeq, activeTraceId) {
    // The API is stateless, so every Claude/workflow message since the previous Provider turn must be mirrored
    // before this request. The cursor prevents duplicates while retaining Provider-native tool protocol rows.
    syncProviderHistoryFromDisplay(session);
    // Bind only the host-loaded prefix. This turn's user input remains strict.
    if (typeof PrivacyGateway !== 'undefined') PrivacyGateway.bindHostHistory(session, session.providerHistory);
    // 上次回合被杀时可能没来得及补 tool 结果。必须在新消息之前原位补齐，否则严格校验的服务每次重发都会报 400。
    const pairingRepaired = repairProviderHistoryPairing(session.providerHistory);
    if (pairingRepaired > 0) {
      logEvent({ kind: 'provider_pairing_repair', sessionId: session.id, repaired: pairingRepaired, turnSeq: (Number(session.turnSeq) || 0) + 1 });
      session.messages.push({ role: 'system', content: `🛠 检测到上次回会在工具执行中中断,已补 ${pairingRepaired} 条丢失的工具结果占位(防 strict provider 400 卡死会话)`, createdAt: nowIso(), source: 'repair' });
      session.providerHistoryCursor = session.messages.length;
    }
    // 流中断留下的半截参数会让 Qwen/DashScope 等每次重发都报 400 invalid_parameter_error。
    // 执行方解析失败时实际用的是 {}，修正后历史与执行一致。
    const toolArgsRepaired = repairProviderHistoryToolArgs(session.providerHistory, session.id);
    if (toolArgsRepaired > 0) {
      session.messages.push({ role: 'system', content: `🛠 检测到上次回会的工具参数被截断(不是合法 JSON),已按实际执行的空参数修正 ${toolArgsRepaired} 处(防 strict provider 400 卡死会话)`, createdAt: nowIso(), source: 'repair' });
      session.providerHistoryCursor = session.messages.length;
    }
    // The turn number ties the first save to checkpoints, rewind and the summary.
    session.turnSeq = plannedTurnSeq;
    // Rewind finds the first message by turnSeq. Persist inbox provenance so a system event cannot become a memory after restart.
    session.messages.push({ role: 'user', content: message, attachments: attachments || [], turnSeq: session.turnSeq, traceId: activeTraceId, createdAt: nowIso(), ...(driverAuto ? { source: 'mission-driver' } : {}), ...(messageMeta && typeof messageMeta === 'object' ? { meta: messageMeta } : {}) });
    session.providerHistoryCursor = session.messages.length;
    // A text-only model gets the attachment prompt without the pixels.
    const visionOn = provider && provider.vision === true;
    const visionHistoryBudget = providerVisionHistoryBudgetBytes(provider);
    // 时间、共用文件夹和撤销提示仅进 providerHistory。这样跨天续聊仍有时间线，显示、分包和自检用的原文不变。
    // 06 的环境说明不带时间戳。提示随本条消息持久化，避免在前缀插入变化的文字，或在下轮删掉临时尾注，破坏前缀缓存。
    // 撤销文件后，模型可能继续依赖已撤回的内容。02 在检查点目录的 reverts.json 里登记待告知的操作。
    // 首存成功后才确认读到的序号，中途失败最多重复告知。普通读取失败不妨碍启动，工作数据保护错误仍上抛。
    const packForTurn = getPromptPack(config && config.locale);
    let revertNotice = '', revertNoticeSeqs = [];
    try {
      const pendingReverts = await journalRevertNoticesPeek(session.id);
      if (pendingReverts.length) {
        revertNotice = packForTurn.revertNotice({ turns: revertNoticeTurns(pendingReverts) });
        revertNoticeSeqs = pendingReverts.map(r => r.seq);
      }
    } catch (error) { if (sessionHeadIsWorkDataError(error)) throw error; revertNotice = ''; revertNoticeSeqs = []; }
    const others = session.kind === 'steward' ? 0 : otherTurnsInFolder(session.id, workingDir, executionOwner);
    const historyPrompt = fullPrompt + '\n\n' + packForTurn.turnTime(localTurnTimeParts(Date.now())) + (others ? '\n' + packForTurn.sharedFolder({ others }) : '') + (revertNotice ? '\n' + revertNotice : '');
    let retiredImages=0;
    if (visionOn && VisualPipeline.hasImageAttachment(attachments, { protectedNative: true })) {
      const parts = await VisualPipeline.buildUserContentParts(historyPrompt, attachments);
      const imageBatchStart = session.providerHistory.length;
      session.providerHistory.push({ role: 'user', content: parts, ...(messageMeta ? { meta: messageMeta } : {}) });
      retiredImages=VisualPipeline.pruneOldImages(session.providerHistory, imageBatchStart, visionHistoryBudget);
    } else {
      // A lower budget selected in Settings can recover a rejected session even
      // when the next user message is text. In-budget history remains untouched.
      if (visionOn) retiredImages=VisualPipeline.pruneOldImages(session.providerHistory, null, visionHistoryBudget);
      session.providerHistory.push({ role: 'user', content: historyPrompt, ...(messageMeta ? { meta: messageMeta } : {}) });
    }
    if (visionOn) await VisualPipeline.fitRetainedImages(session.providerHistory);
    // Pin transient layers to this turn's request, not a later tool screenshot or steer.
    // No history fields, retained image buffers or cross-turn cache of user data.
    const turnPromptAnchors = new WeakSet([session.providerHistory.at(-1)]);
    // 启动任务可能发生在路由读会话与首存之间。写链内合并才能保住刚落盘的账本，等到收尾已无法恢复。
    assertSessionExecutionOwner(session.id, executionOwner);
    await saveSession(session, { mergeMissionFromDisk: true, executionOwner });
    return { visionOn, visionHistoryBudget, turnPromptAnchors, revertNoticeSeqs, retiredImages };
  }
  return { promptTaskContext, fullPrompt, save };
}

// Keep raw arguments in history. Only completed writes can use the compact projection on a later request.
function recordTurnAction(session, config, tc, resultObj) {
  if (config.actionArgumentModelViewV1 === true && tc && tc.id && !tc.wire && ACTION_VIEW_TOOLS.has(tc.name)) {
    try {
      const e3Raw = String(tc.rawArgs || '');
      if (Buffer.byteLength(e3Raw, 'utf8') >= ACTION_VIEW_MIN_CHARS) {
        if (!Array.isArray(session.actionAudit)) session.actionAudit = [];
        const e3Args = (() => { try { return JSON.parse(e3Raw); } catch { return {}; } })();
        const e3Target = actionTargetMeta(tc.name, e3Args);
        const e3Entry = {
          actionRef: `action-v1:${session.turnSeq}:${tc.id}`,
          toolCallId: String(tc.id), toolName: tc.name, turnSeq: session.turnSeq,
          sha256: crypto.createHash('sha256').update(e3Raw).digest('hex'),
          chars: Buffer.byteLength(e3Raw, 'utf8'),
          status: resultObj?.ok === false ? 'failed' : 'completed',
          target: { ...e3Target, pathHash: crypto.createHash('sha1').update(String(e3Target.basename || '')).digest('hex').slice(0, 12) },
        };
        const e3Idx = session.actionAudit.findIndex(e => e && e.toolCallId === String(tc.id));
        if (e3Idx >= 0) session.actionAudit[e3Idx] = e3Entry; else session.actionAudit.push(e3Entry);
        if (session.actionAudit.length > 200) session.actionAudit.splice(0, session.actionAudit.length - 200);
      }
    } catch { /* E3 audit must never break dispatch */ }
  }
}

// Check rounds before taking queued instructions, then tokens after compaction. The loop drains the queue on either stop.
function createTurnBudget({ session, config, message, driverAuto, agentTeam, activeTraceId, usage, onEvent, notice }) {
  const toolBudget = resolveToolIterationBudget(config.openaiMaxToolIterations, message, {
    driverAuto,
    hasMission: Boolean(session.mission && (
      session.mission.autoMode === 'until-done'
      || (Array.isArray(session.mission.milestones) && session.mission.milestones.some(item => item && item.status !== 'done'))
    )),
    agentTeam,
  });
  // 106 #13a: 预算保护基础层(默认关)—— 判定一次,迭代边界复用;唯一判定点 budgetGuardEnabled。
  const budgetGuardOn = budgetGuardEnabled(config);
  const budgetGuardBudget = budgetGuardTurnTokens(config);
  const budgetGuardWarn = budgetGuardWarnRatio(config);
  let budgetGuardWarned = false;
  const iterations = createToolIterationTracker(toolBudget);
  const markToolProgress = iterations.record;
  const allowRound = iter => {
    const maxIters = iterations.limit;
    if (iter < maxIters) return true;
    if (iterations.extend(iter)) {
      onEvent({ type: 'tool_budget', state: 'extended', mode: toolBudget.mode, from: maxIters, to: iterations.limit, hardLimit: toolBudget.hardLimit });
      return true;
    }
    notice(`\n\n[已达工具调用上限 ${maxIters} 轮，停止]`);
    return false;
  };
  // 实报用量加上压缩后下一发的估算输入。缺 usage 时实报偏小，预留量仍取保守值，在请求边界停下。
  const allowRequest = estBeforeCall => {
    if (!budgetGuardOn) return true;
    const { input, output } = usage.snapshot(), bgSpent = input + output;
    const bgDecision = budgetGuardDecision(bgSpent, estBeforeCall, budgetGuardBudget, budgetGuardWarn);
    if (bgDecision === 'warn' && !budgetGuardWarned) {
      budgetGuardWarned = true;
      onEvent({ type: 'budget_guard', state: 'warning', axis: 'turn_tokens', spent: bgSpent, budget: budgetGuardBudget });
      try { logEvent({ kind: 'budget_guard_warn', traceId: activeTraceId, sessionId: session.id, turnSeq: session.turnSeq, spent: bgSpent, budget: budgetGuardBudget }); } catch { /* never break a turn */ }
    }
    if (bgDecision !== 'trip') return true;
    const note = `\n\n[预算保护:本回合 token 预算 ${budgetGuardBudget} 已用尽(已用 ${bgSpent},下一调用估算 ${estBeforeCall}),已停止新增模型调用。历史与进度完整保留;可调高 budgetGuardTurnTokensV1 或直接发消息继续。]`;
    notice(note);
    onEvent({ type: 'budget_guard', state: 'tripped', axis: 'turn_tokens', spent: bgSpent, reserveEstimate: estBeforeCall, budget: budgetGuardBudget });
    try { logEvent({ kind: 'budget_guard_trip', traceId: activeTraceId, sessionId: session.id, turnSeq: session.turnSeq, spent: bgSpent, reserveEstimate: estBeforeCall, budget: budgetGuardBudget }); } catch { /* */ }
    // 收件箱只看带 seq 的日志，收不到 SSE 和审计行。02 保证每回合最多一条 budget_tripped。
    if (session.mission) {
      recordMissionBudgetTrippedChange(session.id, {
        turnSeq: session.turnSeq, engine: 'openai', axis: 'turn_tokens',
        spent: bgSpent, budget: budgetGuardBudget, reserveEstimate: estBeforeCall,
      });
    }
    // until-done 驱动器与回合共用 HTTP 流，不降档会立即续跑再撞限额。与 06e budget_exhausted 一样保留进度，
    // 通过 mission update 重设 until-done 可恢复。非账本会话发下一条消息即可继续。
    try {
      const m = session.mission;
      if (m && m.autoMode === 'until-done') {
        m.autoMode = 'supervised'; m.updatedAt = nowIso();
        onEvent({ type: 'mission', mission: m, state: 'budget_guard_paused', reason: '回合 token 预算保护触发,已暂停自动推进,等待你的指示' });
      }
    } catch { /* mission pause must never break the turn */ }
    return false;
  };
  return { allowRound, allowRequest, markToolProgress };
}

async function prepareTurnTools({ session, config, provider, model, base, apiStyle, wire, workingDir, message, fullPrompt, attachments, onEvent, startPrompt }) {
  // 116f(27 号文 §3.5/§11.3):管家会话的三处分叉 —— 工具面只给 steward pack、不采集桥接工具、
  // 不走按需装载。判定读【原始】 session.kind(sessionKind() 会把 steward 归一成 quick_ask,不能用)。
  const isStewardTurn = session.kind === 'steward';
  // 同时启动无副作用的读，按依赖顺序逐个 await。后面的读先失败也要等前面的检查，避免覆盖 work_data 或隐私错误。
  // 空 catch 只接住因前一步失败而无人等待的拒绝。热态 200 条记忆时，基线、桥接目录、预检、playbook 串行约为 60、15、130、12 ms。
  // 12c 的预检用本回合 ctrl.signal 和 executionOwner 回验，冲突图与取代边依赖它。playbook 只提前读盘，可用性仍看能力矩阵。
  const startEarly = promise => { promise.catch(() => {}); return promise; };
  // 工具过滤与提示共用同一份能力快照。冷缓存短等，热缓存后台刷新，会话满 60 秒才换快照。
  const capsPending = startEarly(capabilitiesForSessionTurn(session.id, config).catch(() => null));
  const agentRolesPending = startEarly(getAgentRoleLibrary(workingDir, config));
  const projectMemoryPending = isStewardTurn ? null : startEarly(readProjectMemory(workingDir, secondFolderOf(session, config)).catch(() => null));
  // 记忆预检会记 usage、发来源变化通知、触发语义重排。等技能和角色确认后才由 12c 启动，仍能与基线、项目记忆和 playbook 读盘重叠。
  const playbooksPending = isStewardTurn ? null : startEarly(loadAllPlaybooks().catch(() => []));
  let caps = await capsPending;
  // 技能体系: 解析本会话启用且可用的技能条目(供系统提示技能层 + 决定是否注册 skill_read 工具)。
  // P2-2: onSourceMismatch —— 某技能的注册表来源与启用时锁定的 source 不一致(换 cwd 被顶替)→ 跳过注入 + 通知一次。
  // 会话级选择授权附带正文，常驻只附带索引。两者有重复 id 时也要能识别取消操作。
  const skillSelectionKey = cfg => JSON.stringify([session.skills, cfg.residentSkills]);
  const skillSelectionAtLoad = skillSelectionKey(config);
  const enabledSkillEntries = await resolveEnabledSkillEntries(session, config, workingDir, caps,
    (id, was, now, reason) => { try { onEvent({ type: 'stderr', text: reason ? `[技能] ${id} 未载入，${reason}。` : `[技能] 技能 ${id} 来源已变化(启用时为 ${was || '未知'},现为 ${now || '未知'}),已暂停注入,请在技能库重新启用。` }); } catch { /* 通知失败不阻断 */ } }
  ).catch(error => { if (String(error?.code || '').startsWith('work_data')) throw error; return []; });
  // 桥接扫描可能启动 MCP 子进程。技能或角色库拒绝时，不应为发不出去的请求启动它。
  const agentRoles = await agentRolesPending;
  // 116f: 管家不持有任何桥接工具(ACC 桌面/Office/浏览器/外部 MCP 都是「动世界」)。这里【不采集】而不是
  // 采集后过滤:采集会为此拉起 MCP 子进程,而管家回合可能每 15 秒被收件箱唤醒一次。
  // 150 S4:同一份目录先用旧值、后台刷新;慢 MCP 只在回合边界补进(collectBridgedToolsForTurn 头注)。
  const resourceUsage = startThreadResourceUsage(session, message);
  const resourcePlan = resourceUsage && (session.stewardQuick || session.brief);
  const bridgedPending = isStewardTurn ? null : startEarly(collectBridgedToolsForTurn(config));
  // 桌面覆盖为 null 时跟随全局 allowDesktopTools。管家工具包没有桌面工具，草稿本仅供普通主回合使用。
  const skillPageOwner = {}; // 仅用于校验本回合续读的说明版本。
  const ownTools = buildOpenAiTools(config, caps, { skillsEnabled: enabledSkillEntries.length > 0 || !isStewardTurn && config.toolLoadingMode !== 'full', desktopOverride: sessionDesktopToolsOf(session), ...(isStewardTurn ? { stewardSession: true } : { scratchpadEnabled: true, sendToAgentEnabled: true }) });
  // The bridge route maps each name to its server and original tool name throughout the turn.
  let bridged = { tools: [], route: {} };
  if (bridgedPending) {
    try { bridged = sessionBridgedCatalog(await bridgedPending, session); } catch { bridged = { tools: [], route: {} }; }
  }
  // 与原生工具共用会话级桌面覆盖。缓存目录不能原地改，保留完整路由才能对强行调用已禁用工具的请求回 tool-disabled。
  const sessionDesktopOverride = sessionDesktopToolsOf(session);
  bridged = { tools: dropPolicyDisabledBridgedTools(bridged.tools, bridged.route, config, sessionDesktopOverride), route: bridged.route };
  // 能力快照确认缺少桌面组件时，等 60 秒快照更新再补工具，以免和提示里的数量冲突。pending 仅表示仍在启动，
  // 此时按本回合已就绪的 ACC 工具重算，避免把组件冻结成不可用。两种情况都保留路由。
  if (caps && caps.desktopMcp && caps.desktopMcp.pending === true) {
    const accTools = bridged.tools.filter(t => (bridged.route[t && t.function && t.function.name] || {}).serverId === 'ai-computer-control').length;
    caps = { ...caps, desktopMcp: { ...caps.desktopMcp, present: accTools > 0, toolCount: accTools } };
  } else if (caps && caps.desktopMcp && caps.desktopMcp.present === false) {
    bridged = { tools: bridged.tools.filter(t => (bridged.route[t && t.function && t.function.name] || {}).serverId !== 'ai-computer-control'), route: bridged.route };
  }
  const allTools = ownTools.concat(bridged.tools);   // catalog is collected once, schemas are injected lazily
  const schemas = createTurnSchemas({ session, config, provider, model, base, apiStyle, wire, fullPrompt, attachments,
    allTools, bridgedRoute: bridged.route, sessionDesktopOverride, resourcePlan, enabledSkillEntries });
  const planMode = config.permissionMode === 'plan';
  const prompt = await startPrompt({ isStewardTurn, planMode, caps, agentRoles, bridgedRoute: bridged.route, toolLoading: schemas.toolLoading, initialTools: schemas.initialTools,
    enabledSkillEntries, skillSelectionKey, skillSelectionAtLoad, resourceUsage, projectMemoryPending, playbooksPending });
  return { isStewardTurn, planMode, agentRoles, resourceUsage, skillPageOwner, ownTools, allTools, bridged, schemas, prompt };
}

function createTurnSchemas({ session, config, provider, model, base, apiStyle, wire, fullPrompt, attachments,
  allTools, bridgedRoute, sessionDesktopOverride, resourcePlan, enabledSkillEntries }) {
  // 106 #1 G2: freezeKey = session.id(会话级 schema 冻结,只追加);开关关时该参数不生效。
  // 116f: 管家会话的目录里只有 17 个 steward_*,按需装载的意图分类对它没有意义 —— 收口在
  // createToolLoadingState 内部(目录里有 steward 包就把它置为活跃),本调用点逐字节不变。
  // 2026-10:session.toolSchemaNames = 会话工具表(冻结表)的落盘副本,重启后由 createToolLoadingState 原序恢复;
  // 每次表变了(回合开头 / tool_load / 代理自动装载)就写回会话头,随本回合的 saveSession 落盘。可选字段,老会话没有就是空。
  // A new route starts from the current task, not every tool ever loaded on a different
  // protocol. On return, restore order only. The live catalog still gates every schema.
  const freezeRoute = crypto.createHash('sha256').update(JSON.stringify([provider.id, base, apiStyle, model])).digest('hex');
  const routeScope = JSON.stringify([session.id, freezeRoute]);
  const routes = Array.isArray(session.toolSchemaRoutes) ? session.toolSchemaRoutes.slice(0, 8) : [];
  // 推理和签名只能回放给生成它们的路由。旧会话用上次冻结工具表的路由补记归属。
  // 原文保留，切回原模型时仍可恢复推理链。meta 不会写进协议请求体。
  const bindReplayRoute = (row, key, calls) => {   // calls:这一条回复的工具调用,写进历史时还没并进 row
    if ((historyRowNeedsRoute(row) || calls?.some(tc => tc.extra || !PORTABLE_CALL_ID_RE.test(String(tc.id)))) && !row.meta?.replayRoute) {
      row.meta = { ...row.meta, replayRoute: key };
    }
    return row;
  };
  const replayFields = call => bindReplayRoute(wire.assistantHistoryFields(call), freezeRoute, call.toolCalls);
  const previousRoute = routes[0]?.key;
  if (/^[a-f0-9]{64}$/.test(previousRoute || '')) {
    for (const row of session.providerHistory) if (row?.role === 'assistant') bindReplayRoute(row, previousRoute);
  }
  if (!session.prefixCache) setSessionPrefixCache(session);
  const restoredNames = routes.length ? routes.find(row => row?.key === freezeRoute)?.names : session.toolSchemaNames;
  const toolLoading = createToolLoadingState(config, fullPrompt, attachments, allTools, bridgedRoute, session.id, {
    wide: providerConversationContextWindow(config, provider, model) >= 48000,
    historyTokens: estimateHistoryTokens(session.providerHistory.slice(0, -1), ''),
    freezeRoute, restoredNames, restoredDirectory: session.prefixCache.directory, desktopOverride: sessionDesktopOverride,
    priorityMcp: resourcePlan?.requiredMcpServers?.length ? resourcePlan.requiredMcpServers : resourcePlan?.preferredMcpServers,
    selectedMcp: Array.isArray(session.mcpServers), selectedSkills: enabledSkillEntries.some(entry => entry.sessionSelected), noSkills: !enabledSkillEntries.length,
  });
  const syncSessionToolSchemaNames = () => {
    const names = toolLoading.frozenNames();
    if (!names) return;
    session.toolSchemaNames = names; // active route for compaction estimates and older builds
    session.toolSchemaRoutes = [{ key: freezeRoute, names }, ...routes
      .filter(row => typeof row?.key === 'string' && /^[a-f0-9]{64}$/.test(row.key) && row.key !== freezeRoute)
      .slice(0, 7).map(row => ({ key: row.key, names: sanitizeToolSchemaNames(row.names) }))];
  };
  const initialTools = toolLoading.current();
  // Once per answer: the plan check and the dispatch below must see the same real tools.
  const routed = new WeakSet();
  const routeCalls = call => {
    if (!Array.isArray(call.toolCalls) || routed.has(call)) return;
    routed.add(call);
    call.toolCalls = call.toolCalls.map(tc => !tc || tc.serverSide ? tc   // 写歪的代理壳先还原;61-B2:代理档低报只升不降地改道
      : routeToolCall(retierToolInvokeCall(canonicalToolInvokeCall(tc), toolLoading.catalog, bridgedRoute, config), toolLoading));
  };
  syncSessionToolSchemaNames();
  const settleTools = () => { if (toolLoading.settle().length) syncSessionToolSchemaNames(); };
  const routeChange = () => !routes.length ? 'initial' : routes[0]?.key === freezeRoute ? 'same' : restoredNames ? 'return' : 'switch';
  return { toolLoading, initialTools, freezeRoute, routeScope, replayFields, routeCalls, settleTools, syncSessionToolSchemaNames, routeChange };
}

// Catalogue operations stay in this turn. The loop settles the result before publishing changes for the next request.
function createTurnCatalog({ session, config, activeTraceId, onEvent, statistics, toolLoading, bridgedRoute, syncSessionToolSchemaNames }) {
  const cheapToLoad = () => estimateHistoryTokens(session.providerHistory, '') < TOOL_LOAD_CHEAP_TOKENS;
  // 2026-10 真机复盘:代理调用的目标 100% 是没装载的【原生】工具 —— 分包没命中时,一整个会话 36 次联网全绕 tool_invoke_read,
  // 一次 tool_load 都没调(web 包 schema 合计不到 1K token)。代理调到原生工具时顺手把它装进下一发的工具表(一次隐式 tool_load),
  // 模型下一步就能直调:省掉的是每次都要套一层壳的出错面(套壳出错占代理失败的八成)。
  // 按【包】装,不按单个工具:工具表每变一次,提供方的前缀缓存就整段失效(实测命中率 97%→3%,下一发几乎整段上下文按未缓存计),
  // 而同包工具常常接着用(web_search 之后 web_fetch、file_read 之后 file_list/glob)—— 一次装齐只断一次;native 包最大约 2.3K token。
  // 目标已经在工具表里还走代理的(模型照着历史惯性抄),结果上附一句提醒。桥接工具不提升:100–280 个桥接 schema 才是代理真正省的地方。
  // proxyArgs 已过 canonicalToolInvokeCall;只在代理真的分发了(过了权限闸)之后调。返回原结果或加了 proxyNote 的浅拷贝。
  const promoteProxiedNativeTool = (proxyArgs, result) => {
    const target = proxyArgs && typeof proxyArgs.name === 'string' ? proxyArgs.name.trim() : '';
    if (!target || target.startsWith('tool_invoke_') || !result || typeof result !== 'object' || Array.isArray(result)) return result;
    const item = toolLoading.catalog.find(x => x && x.name === target);
    if (!item || item.bridged) return result;
    // 原生目标的完整说明书此刻(或下一发)就在工具表里:12 随参数错递的 argsGuide 是重复的,拿掉,省得同一份说明书带两遍。
    if (typeof result.argsGuide === 'string') { const { argsGuide, ...rest } = result; result = rest; }
    if (toolLoading.current().some(t => t && t.function && t.function.name === target)) {
      return { ...result, proxyNote: `${target} 已在你的工具表里:下次直接调用 ${target},不要再经 tool_invoke_*` };
    }
    const loaded = toolLoading.load(item.pack ? { packs: [item.pack], tools: [target] } : { tools: [target] }, 'proxy_promote');
    if (!Array.isArray(loaded.loaded) || !loaded.loaded.includes(target)) return result;
    syncSessionToolSchemaNames();
    onEvent({ type: 'tool_catalog', state: 'loaded', source: 'proxy_promote', ...loaded, toolSchemaTokens: estimateToolSchemaTokens(toolLoading.current()) });
    try { logEvent({ kind: 'tool_proxy_promoted', traceId: activeTraceId, sessionId: session.id, turnSeq: session.turnSeq, tool: target, pack: item.pack || '', loaded: loaded.loaded.length }); } catch { /* telemetry must never break a turn */ }
    const siblings = loaded.loaded.filter(n => n !== target);
    return { ...result, proxyNote: `${target} 已装载为直接工具${siblings.length ? `(同包的 ${siblings.slice(0, 6).join('、')}${siblings.length > 6 ? ' 等' : ''} 也已装载)` : ''}:下次直接调用 ${target}(参数就是这次 arguments 里那份),不必再经 tool_invoke_*` };
  };
  const afterToolCall = (name, result) => {
    const done = finishToolCall(name, result, toolLoading, cheapToLoad());
    if (done.loaded.length) {
      syncSessionToolSchemaNames();
      onEvent({ type: 'tool_catalog', state: 'loaded', source: TOOL_CALL_NAME, loaded: done.loaded, toolSchemaTokens: estimateToolSchemaTokens(toolLoading.current()) });
    }
    return done.result;
  };
  const control = (tc, args) => {
    if (tc.problem || tc.name === TOOL_OPEN_NAME || tc.name === TOOL_CALL_NAME) {
      // tool_call only arrives here when its target or its arguments could not be read (06y routeToolCall).
      const cheap = cheapToLoad();
      const resultObj = tc.problem ? afterToolCall(tc.name, tc.problem) : tc.name === TOOL_OPEN_NAME ? toolLoading.open(args, { cheap }) : unresolvedToolCall(args, toolLoading, bridgedRoute);
      return { result: resultObj, settled() {
        syncSessionToolSchemaNames();
        onEvent({ type: 'tool_catalog', state: 'loaded', source: tc.name, loaded: resultObj.direct || [], toolSchemaTokens: estimateToolSchemaTokens(toolLoading.current()) });
      } };
    }
    if (tc.name === 'list_tools' || tc.name === 'tool_search' || tc.name === 'tool_load') {
      if (tc.name === 'tool_search') statistics.searchBegan();
      const resultObj = tc.name === 'list_tools'
        ? toolLoading.list(args)
        : (tc.name === 'tool_search' ? toolLoading.search(args.query, args.limit) : toolLoading.load(args));
      return { result: resultObj, settled() {
        if (tc.name === 'tool_load') { onEvent({ type: 'tool_catalog', state: 'loaded', ...resultObj, toolSchemaTokens: estimateToolSchemaTokens(toolLoading.current()) }); syncSessionToolSchemaNames(); }
        if (tc.name === 'tool_search' && resultObj.retrievalVersion) {
          const retrievalEvent = { type: 'tool_catalog', state: 'searched', retrievalVersion: resultObj.retrievalVersion, queryHash: resultObj.queryHash, resultCount: resultObj.matches.length, topTools: resultObj.matches.slice(0, 5).map(m => m.name), elapsedMs: resultObj.elapsedMs };
          onEvent(retrievalEvent);
          logEvent({ kind: 'tool_retrieval_ranked', traceId: activeTraceId, sessionId: session.id, turnSeq: session.turnSeq, ...retrievalEvent });
        }
        if (tc.name === 'tool_search' && config.runtimeOptimizationShadowV1 === true && config.runtimeToolRetrievalV1 !== true) {
          try {
            const candidate = toolLoading.shadowSearch(args.query, args.limit);
            const comparison = compareToolRetrievalShadow(resultObj, candidate);
            const shadowEvent = { type: 'tool_catalog', state: 'shadow_compared', source: 'runtime-shadow', ...comparison };
            onEvent(shadowEvent);
            logEvent({ kind: 'tool_retrieval_shadow', traceId: activeTraceId, sessionId: session.id, turnSeq: session.turnSeq, ...comparison });
          } catch { /* shadow comparison must never affect the legacy tool result */ }
        }
      } };
    }
    return null;
  };
  return { control, promoteProxiedNativeTool, afterToolCall };
}

Object.assign(TurnParts, { createTurnInput, recordTurnAction, createTurnBudget, prepareTurnTools, createTurnCatalog });
