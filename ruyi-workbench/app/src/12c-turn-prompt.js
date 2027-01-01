// Parts of a provider turn (09 runOpenAiTurn) that make a request: what the model is told besides the conversation, and the request itself.
// Nobody calls this file by name: it binds its parts to TurnParts (09), and so stays outside the ring of modules.
// 每条「线程 + 路由」最近一发的请求前缀指纹(只给分层提示的 Claude 用,见 createTurnRequest):{ messageCount, fingerprint }。
const sentPromptPrefixByRoute = new Map();
// What the model is told besides the conversation: the stable part, and the layers that may change while the turn runs (skills, memories, project notes,
// rules, the state of the task).
//   lastCheck()                                      the last look at skills and memories before a request, and all layers as they are then. There is no other way to
//                                                    them: whoever took them earlier would send a skill that was just switched off. No await from here to the finished request
//   refreshMemory(), refreshSkills(), refreshPolicy()  at the start of a round, before the budgets. budget(): the size of it, for createTurnRequest. recount(): after a compaction
//   memoryCheck, cacheLayers                         what the search for memories found; whether the layers are sent for the cache of the service (Claude)
async function createTurnPrompt({ session, config, provider, model, wire, workingDir, projectDir = workingDir, inGit, ctrl, executionOwner, onEvent, message, messageMeta, attachments, promptTaskContext, isStewardTurn, planMode, agentTeam,
  caps, agentRoles, bridgedRoute, toolLoading, initialTools, enabledSkillEntries, skillSelectionKey, skillSelectionAtLoad, resourceUsage, projectMemoryPending, playbooksPending, buildModelHint }) {
  const agentRoleMap = new Map(agentRoles.map(role => [role.id, role]));
  // v0.8-S6 layered system prompt (§7.6, PROVIDER-ONLY). Identity is pinned to provider.label + model (the
  // product name never enters the prompt). The project-memory layer reads cwd's CLAUDE.md/AGENTS.md (≤16KB,
  // fenced as untrusted reference). provider.systemPrompt is APPENDED as the provider层 (was: it replaced the
  // whole default — now it is one layer among four, so the identity pin + capability block always ship).
  // 116-2b(§11.6「116f 登记」):管家回合装配短路 —— 管家的提示词整段由 StewardHooks.buildSystemPrompt
  // 换掉(见下方 turnVolatile 的分叉),项目记忆 / 工作台记忆预检 / playbook 索引这三份东西装配完
  // 【一个字都不会进管家的 prompt】,却各自要跑一遍全量磁盘扫描。按 session.kind 分叉在这里短路,
  // v1 技能体系: 主回合传入 identityOnly=false + 已启用技能条目 → 技能层注入(能力层与操控规程层之间)。
  // 工作台记忆:每条消息用 name/description/id 做轻量元数据检索；默认扫描当前项目 + 全局并只注入 Top-3。
  // P3-3: 传 onSourceMismatch —— project 记忆的锁定 projectKey 与当前 cwd 不符(换了项目目录)→ 跳过注入 + 通知一次。
  // 短路时给出与 catch 回落【同形】的空结果:memoryPreflight.status 下游还要进 meta 事件与
  // turn_start 审计行(mode:'unavailable' 如实表示"这一回合没有跑记忆检索"),不能给 undefined。
  // 预检从这里开始，与基线、项目记忆和 playbook 读盘并行。见 12f prepareTurnTools。
  // 项目记忆的结果在预检之后取(它不抛错,取的先后不影响错误传播)。
  // What the thread is given to remember is taken down before the search, as it is now: a turn can have waited long for its folder, and what is taken away while
  // the search runs is then noticed by every check below.
  const memorySelectionNow = () => memorySelectionSignature(applyThreadMemory(session), workingDir) + JSON.stringify(session.memoryPins || []);
  let memorySnapshotSelection = memorySelectionNow();
  const memoryPreflight = isStewardTurn
    ? { entries: [], coreEntries: [], status: { mode: 'unavailable', enabled: true, checked: false, candidateCount: 0, matchCount: 0, projectMatches: 0, globalMatches: 0, excludedCount: 0, coreActiveCount: 0 } }
    : await resolveMemoryPreflight(session, workingDir, promptTaskContext,
      (id, was, now) => { try { onEvent({ type: 'stderr', text: `[记忆] 记忆 ${id} 来源项目已变化(启用时项目组 ${was || '未知'},当前 ${now || '未知'}),已暂停注入,请在记忆库重新启用。` }); } catch { /* 通知失败不阻断 */ } },
      config, // 113a: 召回层开关的唯一数据源；不传则 06d 会自己再读一次配置文件
      { signal: ctrl?.signal || executionOwner?.signal, executionOwner, executionOwnerCurrent: () => !executionOwner || turnSettlers.get(session.id) === executionOwner, executionOwnerRevalidate: () => revalidateSessionExecutionPermission(session.id, executionOwner) },
    ).catch(error => { if (memoryPreflightMustPropagate(error)) throw error; return { entries: [], coreEntries: [], status: { mode: 'unavailable', enabled: true, checked: false, candidateCount: 0, matchCount: 0, projectMatches: 0, globalMatches: 0, excludedCount: 0, coreActiveCount: 0 } }; });
  const projectMemory = isStewardTurn ? null : await projectMemoryPending;
  let enabledMemoryEntries = [...(memoryPreflight.coreEntries || []), ...(memoryPreflight.entries || [])];
  // R4-S1:主 Provider 回合把 confirmed contradicts 传进真实 volatile prompt；此前只在单测直调时生效。
  const enabledMemoryConflicts = enabledMemoryEntries.length ? await buildMemoryConflictMap(workingDir).catch(() => new Map()) : null;
  // The folder differs per session. In front, it would keep new sessions from reusing the cached prompt and tools.
  const keepsNotes = !isStewardTurn && (volatileTailLayoutEnabled(config) || wire.preferVolatileTail(model));
  // 内置提示词用哪种语言,会话第一次发送时定下,之后切界面语言不换:换一次,系统提示和工具名录变了,整段会话按原价重读。
  // 回答用什么语言不靠它:<response-language-policy> 让模型跟着用户的话走,界面语言只是判不出来时的后备,那一条(uiLocale)照常更新。
  const promptLocale = isStewardTurn ? config.locale : (session.promptLocale = String(session.promptLocale || config.locale || 'auto'));
  const promptConfig = () => ({ ...config, locale: promptLocale, uiLocale: config.locale });
  let sys = buildStableSystemPrompt(provider, model, keepsNotes ? '' : workingDir, initialTools, false, promptConfig()); // 51d C1b: 只稳定层(prefix-cache 友好),易变层走 turnVolatile
  let catalogReferences = '', parallelRules = '';
  let volatileExtras = ''; // 52c(51d C2): 920-945 附加提示移 user 侧(与 turnVolatile 合并),sys 纯稳定(prefix-cache 完整命中)
  if (agentRoleMap.size && initialTools.some(t => t.function && t.function.name === 'orchestrate_agents')) {
    // 角色的 description 来自项目目录(.claude/agents/*.md、.ruyi/agents.json 随仓库走)—— 外来文本,与 08 buildOrchestrateHint 对工作流模板
    // 同口径:压成单行、中和尖括号、截到 80 字再进易变层,不让一份角色文件用换行 / 伪造标签冒充一段指令。内置角色的说明都在 25 字内,不受影响。
    const roleHintText = v => neutralizeAuthoredText(String(v || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim()).slice(0, 80);
    volatileExtras += '\n\n可用 Agent 角色：' + [...agentRoleMap.values()].map(r => `${r.id}(${roleHintText(r.description || r.label)})`).join('；') + '。派发任务或 DAG 节点时优先填写 role，角色会约束模型、工具、MCP、权限与迭代预算。';
  }
  // v1.4.4: list saved/built-in workflow templates so orchestrate_agents' workflowId can actually be used
  // — the model has no other way to discover which ids exist. Only relevant when the tool is offered.
  // 第23波: 提示升级为意图触发(buildOrchestrateHint,与 Claude 引擎共用),不再仅"形状匹配时"被动复用。
  if (initialTools.some(t => t.function && t.function.name === 'orchestrate_agents')) {
    const workflows = await getAgentWorkflows(projectDir).catch(() => []);
    volatileExtras += buildOrchestrateHint(workflows);
  }
  // 第30波:编排可用时注入"可选模型 + 能力档位 + 按难度选型指引",让 AI 自主为不同节点选模型。数据取 offlineModelList,零网络。
  if (initialTools.some(t => t.function && t.function.name === 'orchestrate_agents')) {
    volatileExtras += await buildModelHint(config, provider); // 引擎分组:provider 供 openai 组模型
    // 代理模式 v2:后台规则 + 信封契约(只改这段子代理/后台文字)。
    parallelRules = '\n\n代理并行规则：当主线还有不依赖代理结果的工作可做时，orchestrate_agents 设置 background:true 立即拿到 runId 继续主线；代理完成后交付信封会自动注入一次（也可 wait_agents 收件，可省略 runIds）；届时本对话若已空闲，工作台会自己起一个新回合把信封送来，所以主线做完就可以结束本回合（告诉用户代理还在后台跑），不必空等。只有必须立刻取得结果时才同步等待。你收到的只是信封（每节点摘要与产物路径），需要全文时用 agent_result({runId, nodeId?})。单个代理直接写顶层 {task, role?, toolTier?, background?, providerId?, model?}。用户指定服务和模型时一起填写，沿用角色设置时两项都省略。send_to_agent({action:"list",runId?}) 查询本会话活组或指定组的节点实时资格；queued 表示可排队，名单不保证随后送达。协作任务放在同一组，在各自的 task 里写清负责哪些文件，有依赖时用 dependsOn。跨节点同步接口或阻塞信息可用 send_to_agent({action:"broadcast",runId,targetNodeKeys?,message})，省略名单则发全组。消息是参考通信，不会重启终态节点；明确续派用 orchestrate_agents({followup:{previousRunId,previousNodeId,task}}) 新建独立 run。任务池默认 off；显式 poolPolicy:"manual" 仅开放待审批提案，审批物化仍受原发起回合预算约束，不会自动扩展。节点失败时核实原因与已有副作用。可在运行结束后用 orchestrate_agents({action:"retry_node",runId,nodeId,expectedAttempt:failure.attempt,provider?,model?}) 重跑失败节点与被阻塞分支。智能自动和全自动下直接重跑，换到用户没选过的服务商时回执的 notes 会写明，答复里要说一句；其他权限档可能先问用户，被拒绝后不要再次请求。';
    // 接着只开一份的程序时才加这一句(06ga);别的会话一个字也不多。
    if (projectDir) await SharedResources.loadProject(projectDir);
    const programs = SharedResources.programsOf(bridgedRoute, config, workingDir);
    if (programs.length) parallelRules += '\n' + getPromptPack(config.locale).capability.sharedPrograms({ list: programs.join(', ') });
    volatileExtras += parallelRules;
  }
  catalogReferences = parallelRules ? volatileExtras.slice(0, -parallelRules.length) : volatileExtras;
  // v0.9-S5 (真流程 plan mode): when permissionMode==='plan' on the provider engine, append a TURN-LOCAL plan
  // instruction (not baked into buildProviderSystemPrompt — kept here so it never leaks into summary/identity
  // calls or the Claude engine). The model must first emit a PLAN: message and stop; approval unlocks tools
  // for THIS turn only. If the model ignores the format, the turn falls back to the legacy hard-block behavior.
  if (planMode) {
    volatileExtras += '\n\n' + getPromptPack(promptLocale).planMode;
  }
  // Keep this final: dynamic role/workflow/model/plan layers may be in Chinese, but must not decide
  // the language of an English (or otherwise non-Chinese) user conversation.
  const beforeResourcePolicy = volatileExtras;
  let turnPolicyExtras, currentResourceNote;
  function refreshResourcePolicy() {
    // 这份交办此前已派给子代理(resourceUsage.delegated,见 12e delegated):常驻的「通过指定 MCP 完成任务」
    // 之外先让协调者核对子代理结果 —— 子代理直接调用的资源不进使用记录,照着「必用」再调一遍可能重复副作用。
    // 只给协调者;08 发给子代理节点的那份 threadResourceInstruction 不带这句。
    const baseResourceNote = resourceUsage ? threadResourceInstruction(session) : '', secondFolder = isStewardTurn ? '' : SecondFolderHooks.note(session, config, getPromptPack(promptLocale).toolProtocol);
    let resourceNote = baseResourceNote && resourceUsage.delegated === true
      ? baseResourceNote + '\n这份交办此前已交给子代理执行，子代理直接调用的资源不计入使用记录：先用 wait_agents / agent_result 核对子代理结果，确认确实没做再自己调用，避免重复产生副作用。'
      : baseResourceNote;
    resourceNote = [resourceNote, secondFolder].filter(Boolean).join('\n\n'); if (resourceNote === currentResourceNote) return false;
    currentResourceNote = resourceNote;
    const suffix = resourceNote ? '\n\n' + resourceNote : '';
    volatileExtras = beforeResourcePolicy + suffix;
    volatileExtras = appendTurnPolicies(volatileExtras, promptConfig(), agentTeam, 0, false, promptTaskContext);
    turnPolicyExtras = appendTurnPolicies((planMode ? '\n\n' + getPromptPack(promptLocale).planMode : '') + suffix, promptConfig(), agentTeam, 0, false, promptTaskContext);
    return true;
  }
  refreshResourcePolicy();
  // 51d C1b: 易变层前缀(每回合动态,buildBody 注入第一条 user 消息[经 findIndex 动态定位],不持久化避 854 参数未初始化)
  // 108b: Playbook 精简索引只在主回合注入(子代理不与用户对话,08 走 buildProviderSystemPrompt 不传该参数)。
  // 直接调 06 的 loadAllPlaybooks(后向边)而不是再跑一次 loadSkillRegistry: 后者为了拿 pb: 条目会连技能四源
  // 和命令目录一起重扫一遍,多出一次全量磁盘扫描;可用性用本回合已探测的 caps 现算,不再触发第二次能力探测。
  const playbookEntries = isStewardTurn ? [] : (await playbooksPending)
    .map(pb => ({ id: pb.id, title: pb.title || pb.id, description: pb.desc || '', ...evalPlaybookAvailability(pb, caps) }));
  // 116f: 管家会话【整段】换掉普通提示词包(稳定层=06b steward.stable;易变层=记忆块+线程总览,
  // 与普通会话的 turnVolatile 同一投放位置)。经 06i 的 StewardHooks 延迟绑定拿(09 → 06i 是后向边;
  // 直接写 13h 的函数名会是前向边)。钩子未填充或抛错时回落普通装配,管家最差退化成一个没有总览的
  // 普通回合,而不是回合直接失败。
  let stewardPrompt = null;
  if (isStewardTurn && typeof StewardHooks.buildSystemPrompt === 'function') {
    try { stewardPrompt = await StewardHooks.buildSystemPrompt(session, config, { tools: initialTools, provider, model, workingDir, attachments, task: messageMeta?.origin === 'inbox' ? '' : message }); } catch { stewardPrompt = null; }
  }
  if (stewardPrompt && typeof stewardPrompt.stable === 'string' && stewardPrompt.stable) sys = stewardPrompt.stable;
  else { const directory = toolLoading.directory(promptLocale); if (directory) sys += '\n' + directory; session.prefixCache.directory = toolLoading.savedDirectory(); }
  // #9: 随每条消息变化的那一半记忆(检索回执 + 相关索引)不再前插首条 user —— 召回一变,首条 user 就变,provider 的前缀缓存从 messages[1]
  // 起整段作废(实测两回合 matches="1"→"2"、related 列表一变,其后全部历史按未缓存计)。它改投末条 user 尾部(buildBody 里,与 recall/notes 同位);
  // 前插的这一层只留跨回合稳定的核心胶囊 + 指南。管家回合整段换了提示词(不用工作台记忆),不拆。
  const stewardVolatile = !!(stewardPrompt && typeof stewardPrompt.volatile === 'string');
  const useCachePromptLayers = !stewardVolatile && wire.preferVolatileTail(model);
  let cachePrompt = null;
  let cacheSkillConfig = config, cacheSkillSelection = skillSelectionAtLoad;
  const skillChars = Math.min(24000, Math.floor(providerConversationContextWindow(config, provider, model) * 0.12));
  let currentProjectMemory = projectMemory, currentSkillEntries = enabledSkillEntries, currentPlaybookEntries = playbookEntries;
  let promptMemoryEntries = enabledMemoryEntries, promptMemoryConflicts = enabledMemoryConflicts, promptMemoryStatus = memoryPreflight.status;
  const firstTail = stewardVolatile ? { text: '', left: [] } : renderMemoryTurn(enabledMemoryEntries, 'openai', config, enabledMemoryConflicts, memoryPreflight.status), memoryCheck = memoryCheckFitted(memoryPreflight.status, enabledMemoryEntries, firstTail.left);
  let memoryTurnTail = firstTail.text;
  let turnVolatile, budgetPrompt, budgetPromptFull, stateNotes = [];
  const countKeptNotes = () => {
    const own = memoryTurnTail ? budgetPrompt + '\n\n' + memoryTurnTail : budgetPrompt;
    budgetPromptFull = [own, keptTurnNotesText(session.id, session.providerHistory, own, stateNotes)].filter(Boolean).join('\n\n');
  };
  const renderPromptLayers = () => {
    const parts = stewardVolatile ? null : buildVolatileParts(provider, initialTools, caps, promptConfig(), currentProjectMemory,
      currentSkillEntries, promptMemoryEntries, session.mission, promptMemoryConflicts, promptMemoryStatus,
      currentPlaybookEntries, { session }, { memoryTurnTail: true, cacheLayers: useCachePromptLayers, skillChars, notes: true });
    if (useCachePromptLayers) {
      const references = [parts.references, catalogReferences].filter(Boolean).join('\n\n');
      const rules = [parts.rules, parallelRules].filter(Boolean).join('\n\n');
      const unchanged = !cachePrompt || cachePrompt.references === references && cachePrompt.rules === rules;
      cachePrompt = { rules, references, replayThinking: unchanged && (!cachePrompt || cachePrompt.replayThinking) };
    }
    turnVolatile = (stewardVolatile ? stewardPrompt.volatile : useCachePromptLayers ? parts.turn : parts.full)
      + ((useCachePromptLayers ? turnPolicyExtras : volatileExtras) ? '\n\n' + (useCachePromptLayers ? turnPolicyExtras : volatileExtras) : '');
    // Only applies to work on code. It stays where it was sent.
    const passing = text => text.startsWith('<software-engineering-policy>') && {};
    stateNotes = keepsNotes && parts ? [getPromptPack(promptLocale).toolProtocol.turnFolder + workingDir + (inGit ? '' : getPromptPack(promptLocale).toolProtocol.turnFolderNoGit), ...parts.notes,
      ...String(useCachePromptLayers ? turnPolicyExtras : volatileExtras).split(/\n{2,}/)].map(text => turnNote(text, passing(text), turnNoteSubject(text))) : [];
    budgetPrompt = [sys, cachePrompt && cachePrompt.rules, cachePrompt && cachePrompt.references, turnVolatile].filter(Boolean).join('\n\n');
    budgetPromptFull = memoryTurnTail ? budgetPrompt + '\n\n' + memoryTurnTail : budgetPrompt;
    if (keepsNotes) countKeptNotes();
  };
  if (keepsNotes) restoreTurnNotes(session);
  renderPromptLayers();
  // Capture one current reference generation per iteration, before compaction and budget gates.
  // Budget, media preview, send and transport retries share it; never refresh to a larger body after budgeting.
  const refreshCachePromptScope = async () => {
    if (stewardVolatile) return;
    if (!useCachePromptLayers && skillSelectionKey(config) === cacheSkillSelection) return;
    const currentConfig = await readConfig();
    cacheSkillConfig = currentConfig;
    cacheSkillSelection = skillSelectionKey(currentConfig);
    if (useCachePromptLayers) currentProjectMemory = await readProjectMemory(projectDir, secondFolderOf(session, currentConfig)).catch(() => null);
    currentSkillEntries = await resolveEnabledSkillEntries(session, currentConfig, projectDir, caps)
      .catch(error => { if (String(error?.code || '').startsWith('work_data')) throw error; return []; });
    if (!useCachePromptLayers) { renderPromptLayers(); return; }
    currentPlaybookEntries = (await loadAllPlaybooks().catch(() => []))
      .map(pb => ({ id: pb.id, title: pb.title || pb.id, description: pb.desc || '', ...evalPlaybookAvailability(pb, caps) }));
    catalogReferences = '';
    if (initialTools.some(t => t.function && t.function.name === 'orchestrate_agents')) {
      const roles = await getAgentRoleLibrary(projectDir, currentConfig).catch(() => []);
      const roleText = v => neutralizeAuthoredText(String(v || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim()).slice(0, 80);
      if (roles.length) catalogReferences += '\n\n可用 Agent 角色：' + roles.map(r => `${r.id}(${roleText(r.description || r.label)})`).join('；') + '。派发任务或 DAG 节点时优先填写 role，角色会约束模型、工具、MCP、权限与迭代预算。';
      catalogReferences += buildOrchestrateHint(await getAgentWorkflows(projectDir).catch(() => []));
      const currentProvider = (currentConfig.providers || []).find(p => p.id === provider.id);
      if (currentProvider) catalogReferences += await buildModelHint(currentConfig, currentProvider);
    }
    if (skillSelectionKey(currentConfig) !== cacheSkillSelection) currentSkillEntries = [];
    renderPromptLayers();
  };
  // Context governance budgets every layer regardless of wire placement (legacy user prefix or Claude layers).
  // References can contain a 16KB project memory plus skill/catalogue indexes; omitting them delays
  // compaction until the provider rejects the request. renderPromptLayers maintains the complete snapshot.
  // 记忆回合尾部也要计预算(它最多一整个索引上限,默认 6000 字符,可配到 10 万)。上下文治理一律用 budgetPromptFull。
  const memoryRelationsNow = async () => enabledMemoryEntries.length ? JSON.stringify(await readConfirmedSupersedeEdges(workingDir).catch(() => [])) : '';
  let memorySnapshotRelations = await memoryRelationsNow(), memorySnapshotInvalid = !isStewardTurn && !memoryPreflight.library && !memoryPreflight.status.checked;   // nothing could be looked up: once more before the first request
  // Selection of memories a note was made for. Without the turn number, unlike memorySelectionSignature.
  const memoryNoteScope = () => 'memory:' + JSON.stringify([normalizeCwd(session.cwd || workingDir), session.memoriesExplicit === true, session.memories || [], session.memoryExclusions || []]);
  // May the thread have them as it is now? Whatever it was given by: on purpose, as a core memory, or found by the words. What was taken back goes out of the
  // request, and out of the older messages that quoted it.
  let memoryLibrary = memoryPreflight.library || memoryLibraryFor([], workingDir), memorySnapshotLibrary = memoryLibrary;
  const memoryGate = () => threadMemoryGate(applyThreadMemory(session), memoryLibrary);
  const memoryValid = entries => entries.every(e => !memoryIsExpired(e) && (e.scope !== 'project' || path.dirname(e.file) === memoryProjectDir(workingDir))) && entries.every(memoryGate());
  const memorySourcesCurrent = async ({ entries, relations }) => {
    if (!memoryValid(entries)) return false;
    if (entries.some(entry => entry.scope === 'steward') && !await ThreadMemoryHooks.stewardCurrent?.(entries.filter(entry => entry.scope === 'steward'), workingDir)) return false;
    const current = await Promise.all(entries.filter(entry => entry.scope !== 'steward').map(async entry => {
      try { const stat = await fsp.stat(entry.file); return stat.isFile() && `${stat.size}:${stat.mtimeMs}` === entry.memoryVersion; }
      catch { return false; }
    }));
    if (!current.every(Boolean)) return false;
    const edges = await readConfirmedSupersedeEdges(workingDir).catch(() => null);
    return !!edges && JSON.stringify(edges) === relations;
  };
  // After the answer, which can take minutes (a summary of the conversation with these in front of it): has the thread all of them still? Other words of one are no matter.
  const memoryStays = async () => {
    const all = [...enabledMemoryEntries, ...(keepsNotes ? keptTurnNoteEntries(session.id) : [])], his = all.filter(entry => entry.scope === 'steward');   // and those that an older message of it still quotes
    return memoryValid(all) && (await Promise.all(all.map(entry => entry.scope === 'steward' || fsp.access(entry.file).then(() => true, () => false)))).every(Boolean) && (!his.length || await ThreadMemoryHooks.stewardCurrent?.(his, workingDir) !== false);
  };
  // without: this request goes without any memory (13k2 sendWith).
  const refreshMemoryPromptScope = async (without = false) => {
    if (stewardVolatile) return;
    memoryLibrary = without ? ThreadMemoryHooks.libraryUnread(workingDir) : await ThreadMemoryHooks.libraryNow(memoryLibrary, workingDir, session.providerHistory); applyThreadMemory(session);
    if (keepsNotes) { await dropStaleTurnNotes(session.id, memorySourcesCurrent); countKeptNotes(); }
    if (memoryLibrary.unread) return invalidateMemoryPromptScope();
    let changed = memorySnapshotInvalid || memoryLibrary !== memorySnapshotLibrary || memorySelectionNow() !== memorySnapshotSelection || await ThreadMemoryHooks.lentNow(session, memoryLibrary, workingDir) !== ThreadMemoryHooks.lentOf(enabledMemoryEntries);
    if (!changed && enabledMemoryEntries.length) changed = !await memorySourcesCurrent({ entries: enabledMemoryEntries, relations: memorySnapshotRelations });
    if (!changed && memorySelectionNow() === memorySnapshotSelection) return;
    // What the thread has for sure is looked up again, and what was found for this message stays as far as it may (13k2). No new search by its words.
    const selection = memorySelectionNow(), again = await ThreadMemoryHooks.selectedAgain({ session, cwd: workingDir, config, from: memorySnapshotLibrary, asked: memoryLibrary.asked, signal: ctrl?.signal || executionOwner?.signal });
    if (!again) { memoryLibrary = ThreadMemoryHooks.libraryUnread(workingDir); return invalidateMemoryPromptScope(); }
    const entries = [...again.coreEntries, ...again.entries], relations = entries.length ? JSON.stringify(await readConfirmedSupersedeEdges(workingDir).catch(() => [])) : '', same = !memorySnapshotInvalid && relations === memorySnapshotRelations && ThreadMemoryHooks.selectedSame(entries, enabledMemoryEntries, again.status, promptMemoryStatus);
    memoryLibrary = memorySnapshotLibrary = again.library; memorySnapshotSelection = selection;
    if (same) return;   // somebody has written something else into the library: what stands here stays as it is, to the letter
    // Thinking of earlier answers is left out only when something that had been given may be gone: a look-up that came too late gave nothing.
    const had = enabledMemoryEntries.length;
    enabledMemoryEntries = entries; memorySnapshotRelations = relations;
    promptMemoryEntries = enabledMemoryEntries; promptMemoryConflicts = enabledMemoryEntries.length ? await buildMemoryConflictMap(workingDir).catch(() => new Map()) : null; promptMemoryStatus = again.status;
    memorySnapshotInvalid = false;
    memoryTurnTail = buildMemoryTurnSection(promptMemoryEntries, 'openai', config, promptMemoryConflicts, promptMemoryStatus);
    if (cachePrompt && had) cachePrompt.replayThinking = false;
    renderPromptLayers();
  };
  const invalidateMemoryPromptScope = () => {
    memorySnapshotInvalid = true;
    const disabled = session.memoriesExplicit === true && !(session.memories || []).length;
    // Do not report a new search from old counts. Active tools may query the current permitted set.
    const status = { mode: disabled ? 'disabled' : 'unavailable', enabled: !disabled, checked: false,
      candidateCount: 0, matchCount: 0, ruleFillCount: 0, projectMatches: 0, globalMatches: 0,
      excludedCount: memoryExclusionSet(session, workingDir).size, coreActiveCount: 0 };
    memoryTurnTail = buildMemoryTurnSection([], 'openai', config, null, status);
    promptMemoryEntries = []; promptMemoryConflicts = null; promptMemoryStatus = status;
    if (cachePrompt && enabledMemoryEntries.length) cachePrompt.replayThinking = false;
    renderPromptLayers();
  };
  const lastCheck = () => {
    if (!stewardVolatile && skillSelectionKey(cacheSkillConfig) !== cacheSkillSelection) {
      currentSkillEntries = [];
      renderPromptLayers();
    }
    if (!stewardVolatile && (memorySelectionNow() !== memorySnapshotSelection || !memoryValid(enabledMemoryEntries))) invalidateMemoryPromptScope();
    return { sys, cachePrompt, turnVolatile, memoryTurnTail, stateNotes, memoryNoteScope, memoryValid, memoryLibrary,
      // 只有回执(条数)、没有引用任何记忆正文时没有来源可失效,重启后也能原样接上(06z saveTurnNotes)。
      memorySources: () => enabledMemoryEntries.length && !memorySnapshotInvalid && !/<\/workbench-memory-check>\s*$/.test(memoryTurnTail) ? { entries: enabledMemoryEntries, relations: memorySnapshotRelations } : null };
  };
  const memoryNotes = () => [...memoryLibrary.byKey.values(), ...enabledMemoryEntries];   // those that can stand in a request, for who looks whether one has run out (13k2 memoryWatch)
  return { lastCheck, memoryNotes, memoryStays, refreshMemory: refreshMemoryPromptScope, refreshSkills: refreshCachePromptScope, refreshPolicy: () => { if (resourceUsage && refreshResourcePolicy()) renderPromptLayers(); },
    budget: () => budgetPromptFull, recount: () => { if (keepsNotes) countKeptNotes(); }, memoryCheck, cacheLayers: useCachePromptLayers };
}
// The request itself: the conversation with everything that belongs to it, in the words of the protocol.
//   build(withTools, …)             the body of one request. It asks the prompt for its layers only after its last await
//   refreshNotes(phase)             reads the notes and the scratchpad of the thread again: at the start, and when a compaction has rewritten the conversation
//   budget()                        the text that the budgets count, besides the conversation
//   forSummaries(useTools, …)       a summary goes on asking behind the last request, so it is built here as well (10 summaryRequestBuilders)
// media(): what tools have prepared to be sent as media (10 ToolPreparedMedia); it is made later than this.
function createTurnRequest({ session, turnEffort, config, provider, model, wire, traceId, route, prompt, toolLoading, freezeRoute, routeScope, serverToolItems, scratchpadOffered, media }) {
  // Session notes are read at turn start and refreshed after compaction writes finish.
  // 开关关 = 零文件读取;读取失败得 null 即跳过(notes 是旁车副本,缺文件不是错误)。
  // 子代理不走 runOpenAiTurn(独立 runSubAgentCore 回合),天然不注入(子会话无持久化权属,同 105b 纪律)。
  let notesView = '', sessionNotesTeleDone = false;
  // C2(61 号文):会话草稿本回注 —— 与 session notes 同一个通道:贴在 user 消息尾部,只改本次请求体副本,
  // 不写 providerHistory(落盘历史里没有它),有界(10 buildSessionScratchpadInjectPrompt 硬顶),空草稿本零注入。
  // 缓存账:
  //   · 跨回合:走随条说明(06z)。没变就留在第一次发送的那条消息上;变了就在新消息上发新的一份,注明取代旧的。
  //     没有随条说明的布局(前插首条 user)照旧贴末条 user。
  //   · 回合内:快照在回合开头读一次,只在本回合发生压缩之后重读(L2 整段重播种;L1 蒸发最早的工具结果,通常紧跟在末条 user
  //     之后 —— 缓存本来就从那附近断开,这时换快照几乎不多花)。回合中途的写入【不】立刻
  //     刷新注入块:否则每写一次末条 user 就变一次,本回合已累积的工具往返整段重新按未缓存计。模型在本回合里看得到自己那次
  //     写入的工具结果(结果里带当前 key 清单),块头也写明了「本回合后来的写入结果更新、优先」。
  //   · 预算口径同 session notes:在 buildBody 内追加,不进 budgetPrompt(整块 ≤ 约 5K 字符),由下面的 budget() 计入。
  let scratchpadView = '';
  const observationReferenceCache = new Map(), converted = new Map();
  const outboundReferences = async (prepareBudget = false) => {
    const rows = session.providerHistory;
    const projected = typeof PrivacyGateway !== 'undefined' ? PrivacyGateway.projectHostHistory(session, rows) : rows;
    const sealed = await sealObservationHistoryReferences(session.id, projected, observationReferenceCache);
    if (prepareBudget) sealed.forEach((row, i) => { if (row !== projected[i]) converted.set(rows[i], { sourceContent: rows[i].content, row }); });
    return sealed;
  };
  // Level 1 shortens tool results in place. Count only unchanged copies and always recheck privacy before sending.
  const budgetRows = (rows = session.providerHistory) => {
    if (!converted.size && !rows.some(row => row?.meta?.folderNews?.length)) return rows;
    const kept = workspaceNewsBySession.get(workspaceNewsKey(session));
    return rows.map(row => {
      const cached = converted.get(row);
      const view = cached && cached.sourceContent === row.content ? cached.row : row;
      const news = folderNewsOf(view);
      if (!news.length) return view;
      const folderNews = news.filter(n => typeof n === 'string' || kept?.has(n?.workspace));
      return folderNews.length === news.length ? view : { ...view, meta: { ...view.meta, folderNews } };
    });
  };
  const refreshNotes = async phase => {
    converted.clear();
    const inject = sessionNotesInjectEnabled(config), notes = inject ? await readSessionNotes(session.id) : null;
    const needsHistory = notes || session.providerHistory.some(m => typeof m?.content === 'string' && /history:\d+:/.test(m.content)
      || Array.isArray(m?.tool_calls) && m.tool_calls.some(c => c?.function?.name === 'observation_recall'));
    const history = needsHistory ? await outboundReferences(true) : session.providerHistory;
    // Filter against the latest summary, then count and send the same converted text.
    if (inject) {
      notesView = await sealObservationRuntimeText(session.id, buildSessionNotesInjectPrompt(notes, config, history), observationReferenceCache);
      if (!sessionNotesTeleDone) {
        sessionNotesTeleDone = true;
        const skipped = notesView ? undefined : notes ? 'empty_or_unparsed' : 'no_notes';
        try { logEvent({ kind: 'session_notes_inject', traceId, sessionId: session.id, turnSeq: session.turnSeq, chars: notesView.length, skipped }); } catch { /* 遥测绝不阻断 */ }
      }
    }
    if (!scratchpadOffered) return;
    const entries = await readSessionScratchpad(session.id);
    scratchpadView = await sealObservationRuntimeText(session.id, buildSessionScratchpadInjectPrompt(entries), observationReferenceCache);
    if (scratchpadView) {
      try { logEvent({ kind: 'session_scratchpad_inject', traceId, sessionId: session.id, turnSeq: session.turnSeq, phase, notes: entries.length, chars: scratchpadView.length }); } catch { /* 遥测绝不阻断 */ }
    }
  };
  // The text that the budgets count. What is put beside the message (recovery index, notes, scratchpad) is in the layers of the prompt only from the
  // second round on, when the history knows it.
  const budget = () => {
    prompt.recount();
    const own = prompt.budget(), history = budgetRows();
    const beside = [buildObservationRecallPrompt(history, config), notesView, scratchpadView];
    return [own, ...beside.filter(text => text && !own.includes(text.trim()))].join('\n\n');
  };
  const temp = (provider.temperature !== '' && provider.temperature != null && Number.isFinite(Number(provider.temperature))) ? Number(provider.temperature) : undefined;
  const appendRecallPrompt = (msgs, history) => {
    const recallPrompt = buildObservationRecallPrompt(history, config);
    if (!recallPrompt) return;
    const lastUserIndex = msgs.findLastIndex(entry => entry && entry.role === 'user');
    if (lastUserIndex < 0) return;
    const lastUser = msgs[lastUserIndex];
    if (typeof lastUser.content === 'string') {
      msgs[lastUserIndex] = { ...lastUser, content: lastUser.content + '\n\n' + recallPrompt };
      return;
    }
    if (Array.isArray(lastUser.content)) {
      msgs[lastUserIndex] = { ...lastUser, content: [...lastUser.content, { type: 'text', text: recallPrompt }] };
    }
  };
  const useVolatileTail = volatileTailLayoutEnabled(config) || wire.preferVolatileTail(model);
  let cachePromptPrefix = null;
  // 106 #1 G1: 布局看开关或协议缓存布局(useVolatileTail)。Claude 的 Anthropic 请求默认使用尾部；开关开时其它模型也从「前插历史首条 user」
  // 改为追加在本轮发起请求的 user 末尾。中途插话和工具截图不移动已发送的提示。
  // summary({ instruction, upto }):压缩摘要接着这条会话往下问的那一发(见下面 forSummaries)。
  const messagesAnchor = session.providerHistory?.at(-1);
  const build = async (withTools, includePreparedMedia = false, readNews, cacheEndpoint, anchors, summary) => {
    // Self-checks, steering and plan approval are also user rows. They belong to
    // this tool loop. Never backfill older rows when compaction removes the anchor.
    if (!summary && freezeRoute && messagesAnchor?.meta?.messagesRoute === freezeRoute) {
      const start = session.providerHistory.lastIndexOf(messagesAnchor);
      if (start >= 0) for (let i = start + 1; i < session.providerHistory.length; i++) {
        const row = session.providerHistory[i];
        if (row?.role === 'user' && !row.meta?.messagesRoute) row.meta = { ...row.meta, messagesRoute: freezeRoute };
      }
    }
    // 21-E3 (actionArgumentModelViewV1): model view 投影 —— 开关开时,构建请求前把命中 audit 的已成功
    // 大参数动作投影为紧凑 envelope(原始 arguments 仍在 providerHistory 原消息,仅发送端换视图)。
    const actionAuditMap = (config.actionArgumentModelViewV1 === true && Array.isArray(session.actionAudit))
      ? new Map(session.actionAudit.map(e => e && e.toolCallId ? [e.toolCallId, e] : null).filter(Boolean))
      : new Map();
    const references = await outboundReferences();
    // Complete reference crypto before the final synchronous selection guards.
    // A revoked skill or memory selection must not survive an intervening await.
    const { sys, cachePrompt, turnVolatile, memoryTurnTail, stateNotes, memoryNoteScope, memorySources, memoryValid, memoryLibrary } = prompt.lastCheck();
    const referenceHistory = ThreadMemoryHooks.sendable(session, memoryLibrary, references, session.providerHistory);   // what a memory tool gave back, too (13k2)
    const actionHistory = actionAuditMap.size ? projectActionModelView(referenceHistory, actionAuditMap).history : referenceHistory;
    const viewHistory = route.pictures?.view(actionHistory, cacheEndpoint || route.lastUrl, summary) ?? VisualPipeline.textOnlyHistory(actionHistory);
    // 请求体(58 号批 1):消息视图(volatile 布局、recall、session notes)只构建一份,协议差异只剩登记表的
    // encodeMessages / applyTools —— chat 发 messages(+stream_options),Responses 发 instructions + input 项
    // (v1.8:服务端工具项 serverToolItems 接在翻译后的历史之后,DeepSeek 在服务端恢复搜索结果)。
    // Locate the original user in raw history, but read every byte from the current projected view.
    // Compaction can remove the anchor. Rebase on a surviving user without restoring pruned history.
    let anchorIndex = -1;
    if (useVolatileTail && anchors && session.providerHistory.length === viewHistory.length) {
      anchorIndex = session.providerHistory.findLastIndex((entry, i) =>
        entry?.role === 'user' && anchors.has(entry) && viewHistory[i]?.role === 'user');
      if (anchorIndex < 0) {
        anchorIndex = viewHistory.findLastIndex(entry => entry?.role === 'user');
        if (session.providerHistory[anchorIndex]?.role === 'user') anchors.add(session.providerHistory[anchorIndex]);
      }
    }
    const limit = anchorIndex < 0 ? viewHistory.length : anchorIndex + 1;
    const sentHistory = showFolderNews(viewHistory, session.providerHistory, readNews), msgs = [{ role: 'system', content: sys }, ...sentHistory.slice(0,limit)];   // 06z
    // 51d C1b 现状(开关关): volatile 前插历史第一条 user,不持久化(每回合动态)。Do not assume
    // messages[1] or parts[0] is text: compacted/imported histories and multimodal providers may use
    // another shape. 106 #1 G1(开关开): 追加在本轮起始 user 末尾 —— 跨回合不重写既有消息,前缀缓存不再从
    // messages[1] 断裂;同一回合内两种布局都稳定(volatile 每回合只构建一次)。
    const placed = useVolatileTail && stateNotes.length > 0;
    if (placed) {
      const at = anchorIndex < 0 ? viewHistory.findLastIndex(m => m?.role === 'user') : anchorIndex;
      const scope = memoryNoteScope(), turn = `${session.turnSeq}:${Number(session.rewindGen) || 0}`;
      const memoryNote = turnNote(memoryTurnTail, { scope,
        once: memoryTurnTail.length > TURN_NOTE_KEEP_CHARS || providerConversationContextWindow(config, provider, model) < 48000 ? turn : '',
        sources: memorySources() });
      const rows = placeTurnNotes({ sessionId: session.id, history: summary ? session.providerHistory.map(m => ({ ...m })) : session.providerHistory,
        view: sentHistory, at, scope, turn,
        // 回捞索引、会话笔记、草稿本也走随条说明:内容没变就留在第一次发送的那条消息上。修前它们跟着末条 user 走,每发一条新消息,
        // 上一条就少了尾巴,整个上一回合按未缓存重读(实测一句「谢谢」多付 1.9 万 token,草稿本自己才 270)。
        notes: [...stateNotes, memoryNote, ...[buildObservationRecallPrompt(viewHistory, config), notesView, scratchpadView].map(text => turnNote(text, null, turnNoteSubject(text)))],
        valid: n => !n.sources || memoryValid(n.sources.entries), append: appendPromptToLastUserMessage, route: freezeRoute, was: session.prefixCache.notesRoute });
      msgs.splice(1, limit, ...rows.slice(0, limit));
      if (!summary) { saveTurnNotes(session); session.prefixCache.notesRoute = freezeRoute; }
    } else if (turnVolatile && useVolatileTail) appendPromptToLastUserMessage(msgs, turnVolatile);
    else if (turnVolatile) {
      const firstUserIndex = msgs.findIndex((entry, index) => index > 0 && entry && entry.role === 'user');
      if (firstUserIndex > 0) {
        const firstUser = msgs[firstUserIndex];
        if (typeof firstUser.content === 'string') {
          msgs[firstUserIndex] = { ...firstUser, content: turnVolatile + '\n\n' + firstUser.content };
        } else if (Array.isArray(firstUser.content)) {
          const textPartIndex = firstUser.content.findIndex(part => part && part.type === 'text');
          if (textPartIndex >= 0) {
            const content = firstUser.content.slice();
            content[textPartIndex] = { ...content[textPartIndex], text: turnVolatile + '\n\n' + String(content[textPartIndex].text || '') };
            msgs[firstUserIndex] = { ...firstUser, content };
          }
        }
      }
    }
    const keptUserPrefix = placed ? msgs.findLast(m => m?.role === 'user')?.content : undefined;
    if (memoryTurnTail && !placed) appendPromptToLastUserMessage(msgs, memoryTurnTail); // #9: 每回合变化的记忆回执 + 相关索引,贴末条 user,非持久
    if (!placed) {
      appendRecallPrompt(msgs, viewHistory);
      if (notesView) appendPromptToLastUserMessage(msgs, notesView); // 105d-A: 贴最后一条 user,非持久
      if (scratchpadView) appendPromptToLastUserMessage(msgs, scratchpadView); // C2: 会话草稿本快照,贴在最末
    }
    // Keep assistant calls, their complete result batches and subsequent user input in wire order.
    let cacheUserOffset = 0;
    for (let i = limit; i < viewHistory.length; i++) {
      if (viewHistory[i]?.role === 'user') cacheUserOffset++;
      msgs.push(sentHistory[i]);
    }
    // 只处理最终请求副本，保留审计视图中的参数及工具配对。
    fitHistoryRows(msgs, freezeRoute, typeof PrivacyGateway !== 'undefined' && !!PrivacyGateway.active());   // 别家的签名、思考、怪编号不带到这一家(04ha)
    if (includePreparedMedia && provider.vision) {
      // Check the original reply identities before adding the samples. News makes copies of the replies.
      const batch = viewHistory.slice(); media().append(batch); msgs.push(...batch.slice(viewHistory.length));
    }
    if (summary) msgs.splice(1 + summary.upto, msgs.length, { role: 'user', content: summary.instruction });
    const loadedTools = toolLoading.current();
    const hasTools = Boolean(withTools && loadedTools.length);
    if (prompt.cacheLayers && !summary) {
      // Compare the entire previous request prefix after every user-tail sidecar
      // is applied. Appending normal assistant/tool replies preserves it; edits
      // to mission/notes/recall/scratchpad, tools or earlier tool results do not.
      // Check the old prefix while hashing the new request once. Each message
      // is framed separately so we don't materialize a second copy of history.
      // 新回合第一发拿上一回合最后一发比:草稿本、召回这类贴在上一条 user 上的临时内容撤走了,前缀一样是变了。
      cachePromptPrefix ||= sentPromptPrefixByRoute.get(routeScope) || null;
      const hash = crypto.createHash('sha256').update(JSON.stringify([
        cachePrompt.rules, cachePrompt.references, hasTools ? loadedTools : [],
      ]));
      if (cachePromptPrefix && msgs.length < cachePromptPrefix.messageCount) cachePrompt.replayThinking = false;
      for (let i = 0; i < msgs.length; i++) {
        // meta is not sent. The ids of turn notes appear there after the first request.
        hash.update('\n').update(JSON.stringify(msgs[i] && { ...msgs[i], meta: undefined, providerBlocks: undefined }) ?? 'null');
        if (i + 1 === cachePromptPrefix?.messageCount && hash.copy().digest('hex') !== cachePromptPrefix.fingerprint) {
          cachePrompt.replayThinking = false;
        }
      }
      cachePromptPrefix = { messageCount: msgs.length, fingerprint: hash.digest('hex') };
      sentPromptPrefixByRoute.delete(routeScope);
      sentPromptPrefixByRoute.set(routeScope, cachePromptPrefix);
      if (sentPromptPrefixByRoute.size > 200) sentPromptPrefixByRoute.delete(sentPromptPrefixByRoute.keys().next().value);
    }
    const cacheUserPrefix = keptUserPrefix !== undefined ? keptUserPrefix : (anchorIndex < 0 ? sentHistory.findLast(m => m?.role === 'user') : sentHistory[anchorIndex])?.content;
    const b = wire.encodeMessages({ model, historyRoute: freezeRoute, messages: msgs, stream: !summary, instructions: sys, serverItems: serverToolItems, provider, hasTools, cacheUserPrefix, cacheUserOffset, cachePrompt: cachePrompt && { ...cachePrompt, userIndex: anchorIndex }, cacheEndpoint, cacheScope: cacheEndpoint && routeScope });
    // 旧前缀上的思考块这一发没带,历史里也一起去掉;从下一条回复起的思考块绑定的是新前缀,照常回放。摘要请求不动历史。
    if (cachePrompt && !cachePrompt.replayThinking && !summary) { forgetReplayBlocks(session.providerHistory, !wire.thinkingBoundToPrefix(model), freezeRoute); cachePrompt.replayThinking = true; }
    // url:这一发实际的端点 —— 推理模型拒收采样参数是按「端点 + 模型」记住的(04i)。failover 候选会传进来;媒体路径为了不带缓存提示
    // 不传,它钉的是上一次成功的端点(preparedToolMedia 的 endpoint 同一个 route.lastUrl),而且不做兼容重打 —— 学到的拒收必须在这里就生效。
    wire.applyTemperature(b, temp, { url: cacheEndpoint || route.lastUrl });
    if (!config.newLook || !wire.thinkingOff(provider)) applyProviderReasoningEffort(b, turnEffort === undefined ? provider : { ...provider, reasoningEffort: turnEffort }, wire.id);
    // v1.8.2: 服务端 web_search 映射只在服务商显式开启(serverWebSearch:true)且协议支持时发生;否则 web_search 仍是本地工具。
    if (hasTools) wire.applyTools(b, loadedTools, { serverWebSearch: provider.serverWebSearch === true });
    return b;
  };
  // 自动压缩要写摘要时,接着上一次请求往下问:工具表、系统提示、历史、推理档都不变,只在末尾多一条指令,服务商按缓存价计前面那一大截
  // (10 prefixSummaryCall)。服务端搜索项、单独提交的媒体不在历史里,拼不出同一个前缀,返回 null 走原来的摘要。
  // Since the last request somebody can have deleted a memory: what it is given is looked up again here too. moved: for who sends it, right before that (13k2).
  const forSummaries = (useTools, headers, anchors) => summaryRequestBuilders.set(session, async summary => {
    if (serverToolItems.length || media().endpoint()) return null;
    const moved = ThreadMemoryHooks.watch(session, prompt.memoryNotes); await prompt.refreshMemory();
    return { url: route.lastUrl, headers, body: await build(useTools(), false, null, route.lastUrl, anchors, summary), moved, stays: prompt.memoryStays };
  });
  return { build, refreshNotes, budget, budgetRows, forSummaries };
}
Object.assign(TurnParts, { createTurnPrompt, createTurnRequest });
