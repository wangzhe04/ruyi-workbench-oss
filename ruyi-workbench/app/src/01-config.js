// 浏览器目标的合法模式(normalizeConfig 清洗与 mcp_configure set-browser 的入口校验共用一份,别再各抄一个数组)。
const BROWSER_AUTOMATION_MODES = ['system', 'managed', 'custom', 'cdp', 'bundled'];

function normalizeVisionHistoryBudgetMiB(value) {
  if (!(typeof value === 'number' || typeof value === 'string' && value.trim())) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(8, Math.min(96, Math.round(number))) : undefined;
}
function providerVisionHistoryBudgetBytes(provider) {
  const configured = normalizeVisionHistoryBudgetMiB(provider?.visionHistoryBudgetMiB);
  if (configured !== undefined) return configured * 1048576;
  // Keep enough room for text, tools, and model-specific limits. An
  // unclassified fallback may receive the same body after a primary fails.
  const bases = [provider?.baseUrl, ...(provider?.extraBaseUrls || [])];
  const budgets = bases.map(base => {
    try {
      const { origin } = new URL(base);
      if (origin === 'https://api.openai.com') return 96;
      if (origin === 'https://api.anthropic.com') return 80;
    } catch { /* same conservative default as unknown gateways */ }
    return 24;
  });
  return Math.min(...budgets) * 1048576;
}

function defaultConfig() {
  return {
    configSchema: CONFIG_SCHEMA,
    // 128a(48 号文 §2):用户(或产品代用户)真正改过的键。盘上只落这些键 ＋ 簿记键 ＋ 本版不认识的键,
    // 没碰过的设置跟随产品当前默认 —— 否则装过一次的机器上每个默认值都会被冻在盘上(见 normalizeConfig 头注)。
    configExplicitKeysV1: [],
    privacyModeV1: 'off',
    privacyTechnicalV1: false,
    privacyRulesV1: [],
    privacyPolicyRecoveryRequiredV1: false,
    credentialEncryptionV1: false, // Opt-in DPAPI storage. Existing encrypted references retain their explicit enabled state.
    version: VERSION,
    agentCliType: 'claude',       // which command line program (01f). 'kimi' is retired: beside an empty activeProvider it means "no model chosen" (02e)
    useClaudeCode: null,          // null: not looked yet, everything as always. true: it is used here. false: it is not, so nothing offers it (13cc)
    // 123-N2(用户 2026-09-13 真机:「新开线程会默认开 Kimi code cli,我希望改成默认上一次用的」):
    // 新线程的缺省引擎【不再写死跟全局】。'last' = 跟「上一次用的」(见 lastUsedEngineRoute),
    // 'global' = 老行为(跟 activeProvider / agentCliType / model 那三项全局设置)。默认 'last'。
    // 'fixed' (4.0) = always the one in newThreadRoute, whatever a thread has used since and whatever the settings name for work in the background.
    newThreadEngine: 'last', newThreadRoute: null,      // last | global | fixed
    // 「上一次用的引擎路由」。**只记用户自己的选择与用户自己发起的回合**(线程头切引擎 = 02 的
    // applySessionMetaPatch;工作台发起的回合 = 10 的 runSessionTurn source==='http'),管家/调度器
    // 派出去的回合一概不记 —— 那不是用户的意思表示。形状与会话头上的 engineRoute 逐字一致
    // ({engine:'openai',providerId,model} | {engine:'agent',agentCliType,model});没有记录时是 null。
    lastUsedEngineRoute: null, lastThreadEffort: null,
    claudePath: detectClaudePath(),
    defaultWorkspace: os.homedir(),
    // 2026-10 拍板:出厂档是「智能自动」。只管没有存过档的新配置 —— 老用户 config.json 里已有的档原样保留;
    // 「切到」智能自动 / 全自动仍要二次确认(01e PERMISSION_MODES_REQUIRING_CONFIRM),那道门防的是被悄悄放开,
    // 出厂值不是谁替用户切的。存了一个不认识的档时下面仍回落最保守的 'default',不回落到这里。
    permissionMode: 'auto',
    includeWorkbenchMcp: true,
    autoResumeClaudeSessions: true,
    model: '',
    // Universal compaction model. Empty provider/model means "follow the current engine": Claude Code uses
    // its native compactor, while an OpenAI-compatible provider uses its active model.
    compactProviderId: '',
    compactModel: '',
    modelEfforts: {},   // 4.0: { steward | strong | fast | subagent: level }, only for a role with a model of its own (04ic)
    // Conversation limits are route/model scoped; never use the selected summarizer's window here.
    contextWindowOverrides: {},
    maxTurns: '',
    extraClaudeArgs: [],
    allowCommandTools: true,
    allowDesktopTools: true,
    desktopStopKey: 'ctrl-alt-esc',   // stops mouse and keyboard in every program (13by): ctrl-alt-esc | ctrl-alt-backspace | pause | off
    desktopPauseOnPerson: false,      // the component also lets go when the person moves the mouse or presses a key (13by)
    desktopSharing: false,            // 4.0: windows, mouse and keyboard are the person's until they hand them over (13by; utils/sharing.py of the component)
    desktopSharingInTalk: true,       // ... and with live talk switched on they are for as long as a turn runs in which the person has spoken (13by talks)
    desktopPresenting: false,         // 4.0: others may see the screen: nothing comes up, sounds or moves there
    // --- v0.3 additions ---
    theme: 'system',   // 体验走查 #17:新装跟随系统(修前强制深色;存过 dark/light 的老用户不受影响)
    // UI language preference. `auto` is resolved to the browser language on first successful UI boot,
    // then persisted as a concrete supported locale so later launches do not unexpectedly change language.
    locale: 'auto',
    includePartialMessages: true, // real-time token streaming via --include-partial-messages
    thinkingBudget: '',           // sets MAX_THINKING_TOKENS when non-empty
    claudeThinkingEffort: '',     // '' inherits the CLI config; otherwise passed via --effort
    betaInterleavedThinking: false, // adds --betas interleaved-thinking (probe first; may be rejected by older CLI)
    mcpCommandMode: 'auto',       // auto | node | exe — which command the generated MCP config points at
    killOnDisconnect: false,      // 体验走查 #4:刷新／关窗／断网不再结束回合(待决的权限与提问留在服务端,页面回来接着等;停止走「停止」键)
    // --- v0.4 additions (interactive engine + permission bridge) ---
    engineMode: 'interactive',    // legacy (stdin closed, safe) | interactive (stdin kept open: AskUserQuestion + permission bridge)
    permissionBridge: true,       // route tool-permission prompts to the UI via --permission-prompt-tool (needs a non-bypass permission mode)
    // 2026-09-24 用户拍板:提问/权限默认【不限时】(0)—— 一直挂着等人处理,弹窗过一会儿自己收进右下角小窗。
    // >0 为毫秒上限,到时权限按拒绝、提问按取消(老语义);定时任务派的无人值守回合另有自己的等待表(07)。
    permissionTimeoutMs: 0,       // 0 = no limit; >0 = ms before a permission prompt auto-denies
    questionTimeoutMs: 0,         // 0 = no limit; >0 = ms a request_user_input question waits (UI heartbeat extends it while open)
    // 第27f波:权限超时→存档暂停(opt-in,默认 false=保持"超时即拒杀"的安全默认,零行为变化)。开启后:无人值守(driverAuto)
    // 回合里权限弹窗超时【不再立即拒杀】,而是打检查点 + 通知 + 延长到 autonomyPauseTtlMs 的有界窗口等人决定;窗口内无决定
    // 则回落 deny(fail-closed,防通知未达时无声僵尸挂起)。改的是【超时默认路径】,故 security-sensitive、默认关。
    autonomyPauseOnTimeout: false,
    autonomyPauseTtlMs: 2700000,  // 暂停等待上界(默认 45min;clamp [5min, 6h])——超时后 fail-closed deny
    // 第29波(§29 监控与运营):增量监控总开关(默认开——纯传输优化,快照仍是唯一权威状态源;关闭则前端
    // 回到 2s 全量轮询)。autonomyAutoResume 是 boot 自动恢复(opt-in,默认 false=重启只诚实标死、零行为
    // 变化;开启后仅 auto_resumable 的 run 自动续跑,含 exec/已确认写副作用的 run 停在暂停态等人,见
    // classifyRunResumeTier)。
    monitorIncremental: true,
    autonomyAutoResume: false,
    keepComputerAwake: true,          // Windows does not go to sleep by itself while threads run (13bz; the maintainer decided on 2026-12-26: on)
    // 第30波(编排按难度选模型):后端按 toolTier 自动为【未指定 model 的节点】兜底挑档位(read→快/edit→均衡/
    // exec→强)。默认关=零行为变化(未指定即继承)。AI 编排者【显式】设的 model 始终优先且不受此开关影响 ——
    // 本开关只管"AI 没设时后端要不要替它按 tier 挑一个"。
    agentAutoModelTiering: false,
    // v1.9 数据管家: 保留策略(专家界面「存储」页签可配)。默认保守:logs 按文件名日期保 30 天;
    // 真终态 run 的事件日志 14 天后 gzip(仍可读,体积 ÷~10);webcache 默认【不】自动清 —— v0.9-S9
    // 的设计承诺是"离线无价,旧副本仍有用",条目上限留作用户 opt-in(0=不限)。
    storagePolicy: { logsKeepDays: 30, agentRunEventsCompressDays: 14, webcacheMaxEntries: 0, engineTranscriptDays: 30 },
    turnIdleTimeoutMs: 600000,    // watchdog: kill a turn idle (no events) longer than this
    // --- v0.4.4: model list discovery ---
    knownModels: [],              // models actually selected/used — remembered so they stay in the list
    extraModels: [],              // manual entries, each "id" or "id|Label"
    discoverModelsFromProxy: true,// best-effort GET {base}/v1/models to list live models (falls back offline)
    modelsApiBase: '',            // base URL override (else ANTHROPIC_BASE_URL / ANTHROPIC_BASE env) — also
                                   // drives the ACTUAL Claude CLI child's ANTHROPIC_BASE_URL (buildClaudeCliEnv)
    modelsApiKey: '',             // auth override (else ANTHROPIC_AUTH_TOKEN / ANTHROPIC_API_KEY env) — ditto
    claudeAuthMode: 'auto',       // 'auto' | 'bearer' (ANTHROPIC_AUTH_TOKEN, 第三方 Coding Plan 常用) | 'x-api-key'
                                   // (ANTHROPIC_API_KEY, Anthropic official) — see buildClaudeCliEnv
    // --- v0.5: multi-provider engine (native OpenAI-compatible: DeepSeek / DashScope / local vLLM/Ollama) ---
    activeProvider: '',           // a providers[].id -> native engine; 'claude-cli' -> Claude Code, chosen by name; '' -> nobody chose (02e modelChoiceOf)
    providers: [],                // [{ id,label,type:'openai-compat',baseUrl,apiKey,model,models,reasoning,systemPrompt,temperature,extraHeaders,connection }]
    // 114a(45 号文 §7): 语音识别(ASR)端点选择 —— provider id + 模型 id。两值皆非空才算「已配置」
    // (26 号文冻结边界:未配置=麦克风不可见)。纯增量 + normalizeConfig 消毒形状,CONFIG_SCHEMA 故意
    // 不 bump(45 号文 §6.1 对 26 号文的显式改判:无旧值要改写,读回空串即「未配置」)。
    mediaGeneration: {},
    mediaProtocolProfiles: [],
    asrProviderId: '',
    asrModel: '',
    // 130(51 号文):实时识别(流式小模型,边说边出字)。与上面那对同口径:两个都非空才算「已配置」;
    // 上面那对从此兼任「第二遍校正」—— 两遍都可选,各自独立。
    asrStreamProviderId: '',
    asrStreamModel: '',
    // 131b(52 号文 §5;用户 2026-09-21 拍板「加进设置里可以配置,重新设计选项方式」):句尾改错的方式与「大模型改字」用哪个端点。
    //   asrFixMode:'auto'(有整段识别就重听、再有大模型就合成 —— 评测里两者合成最好)| 'audio'(只重听)| 'llm'(只让大模型改字)| 'off'
    //   asrFixProviderId:'' = 跟随对话主端点(activeProvider;只认 OpenAI 兼容端点,claude-cli 不算);asrFixModel:'' = 该端点的缺省模型。
    asrFixMode: 'auto',
    asrFixProviderId: '',
    asrFixModel: '',
    // Live talk (4.0; 13ce, public/js/talk.js), in the new look only. liveTalkWay: what the microphone does ('ask' on the first press | 'box': writes into the
    // box, as today | 'live': goes on listening). liveTalkUnnamed: what was said without the name ('look': a model looks whether it is for Ruyi | 'skip').
    // liveTalkAloud: what is read aloud ('results' | 'none').
    liveTalk: false, liveTalkWay: 'ask', liveTalkName: '如意', liveTalkUnnamed: 'look', liveTalkAloud: 'results',
    // 13cf: a service that answers at once ('off' | 'qwen' | 'doubao'). '' = its key is that of the service with its address, its usual model and voice.
    liveTalkService: 'off', liveTalkProviderId: '', liveTalkModel: '', liveTalkVoice: '',
    openaiMaxToolIterations: 100, // 起始工具检查点；持续有进展时按批扩展，不设固定总次数
    // --- v0.7d: external / desktop MCP integration ---
    // Convenience entry for the user's own ai-computer-control desktop MCP (Windows control). When
    // enabled + command empty + autodetect, detectDesktopMcp() locates it; blank command => absent => graceful.
    desktopMcp: { enabled: true, command: '', args: [], cwd: '', autodetect: true },
    // Browser target shared with ai-computer-control. `system` opens the user's configured browser and
    // continues via screenshot/UIA/OCR; Playwright-owned Chrome for Testing is an explicit `bundled` choice.
    browserAutomation: { mode: 'system', executable: '', cdpUrl: 'http://127.0.0.1:9222' },
    // Extra user-defined stdio MCP servers: [{ id,label,command,args:[],cwd,env:{},enabled }]. As many as the person wants.
    externalMcpServers: [],
    // 启动时自动把本机 Claude Code(~/.claude.json 的 mcpServers)中 Ruyi 还没有的 stdio/远程条目映射进
    // externalMcpServers。默认开;关掉则完全不扫。dismissedMcpIds 记录用户已从 Ruyi 删除的 id,自动导入跳过
    // 它们(避免「删了又自动回来」的循环);用户经 import-config/apply 显式再导入会从 dismissed 移除。
    // W2 迁移中心:键名保留(存量兼容),语义扩为「启动时从本机 Agent CLI 自动导入 MCP」——
    // Claude Code(~/.claude.json)、Codex(~/.codex/config.toml)、Kimi Code(~/.kimi-code/mcp.json)三源同一开关。
    autoImportClaudeCodeMcp: true,
    dismissedMcpIds: [],
    // W2 迁移中心:启动时把本机其它 Agent CLI 的全局指令文件(~/.claude/CLAUDE.md、~/.codex/AGENTS.md、
    // ~/.kimi-code/AGENTS.md、~/.gemini/GEMINI.md)同步成工作台全局核心记忆(06d syncAgentInstructionImports)。
    // 关掉 = 启动时不再扫;迁移中心里的手动「导入」照常可用。
    importAgentInstructions: true,
    // W2 迁移中心:首启提示卡「看过了」的记账 —— 用户看过的候选键(来源:条目)。出现不在这里的新候选才再提示。
    migrationSeenKeys: [],
    // Master switch for line 2: also expose external/desktop MCP tools to the NATIVE provider tool loop
    // (bridged via an in-process MCP stdio client). Off => providers see only the workbench's own tools.
    bridgeExternalToolsToProvider: true,
    // Adaptive tool loading keeps only task-relevant schemas in the model context. `full` is the
    // compatibility escape hatch; `auto` pre-routes common packs and exposes compact discovery tools.
    toolLoadingMode: 'auto',       // auto | full
    toolCatalogCacheTtlMs: 60000,  // bridged catalog reuse; clamp 5s..10min
    // 20-T1/20-C1/20-F1 runtime-optimization slices. The master shadow flag is on by default: it evaluates
    // candidates and emits redacted comparison metrics, but never changes a tool result, history content,
    // retry, permission, or memory decision. Tool retrieval remains opt-in; the reducer/recall pair passed
    // real-history adoption gates and defaults on, with explicit false preserving the legacy behavior.
    runtimeOptimizationShadowV1: true,
    runtimeToolRetrievalV1: false,
    runtimeObservationReducerV1: true,
    // 126-111a(25 号文 §1.2): L1 蒸发的边界从「倒数第 2 条 assistant」改为【token 预算】。
    // 默认关;显式 false / 缺省 = 逐字节等价今天的 assistantsSeen===2 边界。
    runtimeEvaporateBudgetBoundaryV1: false,
    // 126-111e(25 号文 §1.2): 历史内重复读取去重 —— 同一份文件内容在受保护的尾部里躺着好几份
    // 全文时,较早那几份换成指针(指向后文那一条,并带 rawRef 可回查原件),最新一次留全文。
    // 107-T1(46 号文 §5)起【默认开】:真模型配对 A/B 里 L1 单趟释放 token +70.0%/+40.8%,
    // B 类非劣 12/12。**缺省不再等价旧行为** —— 只有【显式 false】才回到零改写;而且 schema<12
    // 的存量配置会被 normalizeConfig 里那段一次性迁移把显式 false 翻成 true(2.8.0 之后再关的不动)。
    runtimeHistoryReadDedupV1: true,
    // 126-111d(25 号文 §1.2): 摘要 prompt 双语。开关开且 locale 是 en-US 时用英文那份
    // (判据与 06b 的 getPromptPack 同一条,不另立第二套语言口径)。
    // 107-T1(46 号文 §5)起【默认开】:关臂 6/6 给英文界面发中文摘要,开臂 6/6 英文。
    // **缺省不再等价旧行为** —— 只有【显式 false】才逐字节仍是中文;schema<12 的存量配置里
    // 显式的 false 会被 normalizeConfig 那段一次性迁移翻成 true。locale=auto/zh-CN 逐字节不变。
    runtimeSummaryPromptI18nV1: true,
    // 126-111b(25 号文 §1.2): L2 尾部按【单元】保留 —— 最新一整个 user 回合放不下时,不再一条不留,
    // 而是按「assistant(tool_calls)＋其全部 tool 回复」这样的完整单元从尾部装;保留段以 assistant
    // 打头时插一条桥接 user 消息。
    // 107-T1(46 号文 §5)起【默认开】:空尾重播种 11 次 → 0 次(门 −80%,实测 −100%);
    // 代价是 L2 次数 1.83 → 3.50、摘要费用 +60%,已写进 2.8.0 发行说明。
    // **缺省不再等价旧行为** —— 只有【显式 false】才回到「装不下就 kept=[]」;schema<12 的存量
    // 配置里显式的 false 会被 normalizeConfig 那段一次性迁移翻成 true。
    runtimeReseedTailUnitsV1: true,
    // 126-111c(25 号文 §1.2): 重播种后把【最近读过的文件】有界地重附回去。默认关;
    // 显式 false / 缺省 = reseed 结果逐字节不变(零注入)。
    runtimeReseedReattachFilesV1: false,
    // 105a: observation_recall 工具外壳 —— 让模型按缩减视图内嵌的 rawRef 回读原始工具结果。
    // 仅在 runtimeObservationReducerV1 同时开启时生效(rawRef 只由 reducer 产生);真实历史门后默认开启。
    runtimeObservationRecallV1: true,
    // 105b: session-notes.md 状态外置 —— L2 摘要成功后把【已确认的决定】/【未完成事项】/
    // 【关键文件与上下文】三节确定性切出,整写到 sessions/<id>.session-notes.md 旁车副本。
    // 摘要保留叙事职责;回注上下文由 105d 的 runtimeSessionNotesInjectV1 单独把门(它自 105d 起默认开)。
    // 105b 真实历史门通过后默认开启，仍可显式关闭。
    runtimeSessionNotesV1: true,
    // 105d-A: session notes 回注 —— 开关开时每回合读一次旁车 notes,有界、非持久地贴到最后一条
    // user 消息(去重守门:历史首条 user 已含压缩摘要时跳过)。真实历史+端到端采用门通过后默认开启;
    // 显式 false = 零注入、零文件读取,完整回退到 105b 只写不回注。
    runtimeSessionNotesInjectV1: true,
    // 105d-B: session notes 增量合并 —— 开关开时 L2 成功后 read→merge→write(决定/关键文件并集
    // 去重、未完成事项以最新摘要为准),而非每次整体重写。真实历史+端到端采用门通过后默认开启;
    // 显式 false = 105b 整体重写语义逐字节不变。
    runtimeSessionNotesMergeV1: true,
    // 105c: 摘要实体确定性抽检 —— L2 摘要产出后对路径/版本/带量级数字/日期/代号做确定性抽检,
    // 摘要漏掉的原文由代码在末尾补一行(不再付第二次模型调用)。真实历史+DeepSeek 门通过后默认开启;
    // 显式 false 可回退到零检查、零追加、零事件的旧行为。
    runtimeSummaryEntityCheckV1: true,
    // 自动压缩写摘要时接着上一次请求往下问:工具表、系统提示、历史都不变,只在末尾多一条指令,前面那一大截按缓存价计。
    // 拼不出同一个前缀、模型不照做时自动退回另起一次请求的摘要。显式 false = 始终另起。
    runtimeCompactPrefixReuseV1: true,
    // 105e: 估算因子分桶 —— 开关开时 estimateTextTokens 先按 JSON/代码/散文分类再套桶因子
    // (json ÷2.8、code ÷3.2、text 维持 ÷3.6;CJK 各桶恒 ÷1.5),因子与阈值由
    // context-governance-rules.json 的 estimation 块持有。A/B 回放 + 夹具修复后默认开启;
    // 显式 false 回退两桶(行为逐字节不变)。EMA 校准回路(noteEstimateSample)不变。
    runtimeEstimateBucketsV1: true,
    // 105f: 摘要单发优先 —— 开关开时摘要输入预算由「窗口 × 50%」改为「窗口 − reserve」(reserve =
    // system＋摘要 prompt＋预期输出＋校准误差上界,分量在 rules 的 summary.singleShotReserve),估算 ≤
    // 单发上限(summarySingleShotMaxTokensV1)时先单发,仅当返回可识别的上下文超窗 400 才自动降级到
    // 现有 map-reduce。历史派生的 20–28K 配对模拟与 400 降级门通过后默认开启;
    // 显式 false = 45a/22-S0 现状逐字节不变。
    runtimeSummarySingleShotV1: true,
    // 105f: 单发估算上限 —— UI 三档 16K/32K/64K(默认 32K,22-S0 实测 60K 输入 p50≈45–51s,远程摘要
    // 超时 180s,64K 档贴近超时线);可按 provider/模型/引擎覆盖(summarySingleShotMaxOverridesV1),
    // sanitize 钳位 [8192, 131072]。不提供无限档,不自动改远程超时。仅 runtimeSummarySingleShotV1 开时生效。
    summarySingleShotMaxTokensV1: 32768,
    summarySingleShotMaxOverridesV1: {},
    // 105g(4.3 首项): map-reduce 全局事实表 —— 开关开且真实分块(chunks>1)时,从完整历史确定性
    // 抽取全局实体表(复用 105c 抽取器,零新增 LLM 调用),作为一条 user 消息注入每个分段摘要与
    // 各轮汇总调用,缓解跨块约束丢失。真实 history-24 配对 A/B 门通过(实体保留 18.8%→75.0%,
    // 调用数零增加)后默认开启;显式 false = 分段与汇总请求体逐字节回退现状。
    runtimeSummaryFactTableV1: true,
    // 事实表条数甜点位实验参数。超长 history-24 真实门显示 64 条在可接受成本/延迟内
    // 仍有净收益;运行时钳位 [4,64],仅在 fact-table 开启时生效。
    summaryFactTableMaxSamplesV1: 64,
    // 105h(4.3 第二项): <=4 块顺序 refine —— 用首块摘要作为累计状态,后续块逐次修订;
    // 任一步请求或五节结构校验失败,整条从原始历史回退现有 map-reduce。105 总门无净收益,默认关;
    // 显式 false = 105g 现状请求序列与请求体逐字节不变。
    runtimeSummaryRefineV1: false,
    // 106 #13a: 预算保护基础层 —— 开关开且 budgetGuardTurnTokensV1 >0 时,对每个原生回合的累计
    // token(provider 实报 usage 逐调用累加)把门:预警(达 budgetGuardWarnRatioV1 一次性提示)、
    // 预留(发起下一次模型调用前把该调用估算输入计入在途额度,花不下就不再发起)、停止新增调用
    // (触顶即结束回合,历史/进度完整保留;until-done 任务降为 supervised 等指示,不自动降模型、
    // 不激进摘要)。106 波逐项取证纪律:默认关;显式 false / 缺省 / 预算 0 = 零判定零事件。
    runtimeBudgetGuardV1: false,
    budgetGuardTurnTokensV1: 0,
    budgetGuardWarnRatioV1: 0.8,
    // 106 #13a-t: 长命令时间预算 —— 仅作用于 INTERRUPTIBLE_NATIVE_TOOLS(powershell_run/script_run,
    // 已有 steer 中断与进程树回收路径,不造第二套控制器)。shadow 开关只统计「本应触发」的脱敏
    // 事件(零行为变化,上线前校准阈值用);主动开关 = 软警告(tool_progress 有界告警)+ 硬终态
    // (沿既有取消路径杀树、写合法配对 tool_result、回合继续)。两开关独立、默认关。
    runtimeToolTimeBudgetShadowV1: false,
    runtimeToolTimeBudgetV1: false,
    // 13a-t: 软警告/硬终态毫秒 —— 0 = 该级不启用;非零时 warn 钳位 [1000,3600000]、hard 钳位
    // [5000,7200000]。不动 MCP 第三方工具的既有超时契约(范围红线)。
    toolTimeBudgetWarnMsV1: 0,
    toolTimeBudgetHardMsV1: 0,
    // 13a-t 字节轴【只计数,不改写】:interruptible 工具的 stdout+stderr 超过本阈值时落一条脱敏
    // 计数事件,供校准未来的截断预算;20-C1 三个 High 阻断解除前不做任何结果引用改写。0 = 不计数。
    toolByteBudgetShadowBytesV1: 0,
    // Keep transient prompt data off the oldest user message. Explicit false retains the legacy layout.
    runtimeVolatileTailLayoutV1: true,
    // 106 #1 G2: tools schema 冻结+只追加(21-E4 §7.2)—— DeepSeek v4-pro Responses 真实 A/B
    // cached-input 提升约 23.9pp、质量 4/4，故默认开；显式 false 仍回退现状。会话首个回合冻结 schema 顺序,之后
    // tool_load/pack 重分类引入的新工具只追加尾部,既有条目不因分类变化重排或移除(探针 S5:
    // tools 计入缓存前缀,中间插入全前缀命中归零、尾部追加保留 ~77%)。catalog 缺失(MCP 离线/
    // 撤权)时保留名义位置、记 cache break 原因。显式 false = catalog 序过滤现状。
    runtimeAppendOnlyToolSchemasV1: true,
    // 106 #2a: 受限执行结果缓存(22 号文 §6.1)—— 白名单(首批仅 file_read)只读结果的按会话缓存:
    // 身份 = 工具+规范化参数+解析后绝对路径;资源版本 = mtimeMs+size(读取前后双 stat 夹逼,
    // 命中时重新 stat 比对,不一致即 miss+失效;外部写入/删除/重建/重命名由此覆盖)。权限守卫
    // 在缓存查找之前先跑,命中仍重新验权。命中结果带 cacheHit 诚实标记(不冒称重新执行);
    // 错误/中断/读写竞态结果不缓存。4×2MB 文件、12 次真实重复读取的 DeepSeek v4-flash
    // A/B 中命中 8 次、工具阶段耗时约 311ms→112ms、12/12 正确，故默认开；显式 false
    // 仍回退现状。
    runtimeExecResultCacheV1: true,
    // #2a: 每会话缓存条数上限(LRU 淘汰),钳位 [0,2000];0 = 不缓存(开关双门的第二道)。
    execResultCacheMaxEntriesV1: 200,
    runtimeFailureTelemetryV1: false,
    // 113a: 记忆召回的离线向量层（特征哈希 + TF-IDF + 余弦）与词法层的 RRF 融合。
    // 合成门实测 Recall@3 90% -> 95%（+5pp），未达 25 号预设的 +10pp 自动翻默认条件；
    // 2026-09-04 用户明确拍板默认打开（证据是正收益且无回归，门槛是自动翻牌线、不是否决线）。
    // 显式 false = 回到纯词法排序（词法层本身随走查 #8 收紧过，不再与开关引入前逐字节相同）。
    // 走查 记忆 B #7 之后的口径:向量层只当【重排器】—— 候选准入归词法层(含 ≤1 编辑距离的拼写容错),向量独有的候选要余弦 ≥ 0.25
    // 且 ≥ 0.6×向量第一名才进。修前向量一路无精度下限(余弦噪声 0.12–0.20 与真命中 0.10–0.29 重叠),16 条混合库上 12 句无关问句有 10 句
    // 被塞进无关条目,默认开的证据(Recall@3 +5pp)只量了召回没量误报。+5pp 里唯一的那一条(拼写漂移 canry→canary)现在由词法层的编辑距离拿下,
    // 所以 memory-recall-quality 里融合与词法同为 19/20;向量层在这批夹具上不再多拿召回,它的价值是并列时重排与偶发的高分补漏。
    // 是否继续默认开交给用户裁决(这里只给诚实的数字;关掉也不会丢掉任何召回)。
    runtimeMemoryVectorRecallV1: true,
    // 152 文末：无人值守发送时补入至多一条纯语义记忆（过中性参照核验）。2026-12-01 维护者拍板默认开（先于独立验收集）；
    // 显式 false 关闭。只认 JSON 布尔：手改成 "false"/"true" 之类的串一律归一（见下方布尔归一表）。
    memoryAutoSemanticAdditionsV1: true,
    // 以下四条是记忆容量的真正治理旋钮（2026-09-04 用户：「记忆数量上限才 24…拓展到尽可能大」）。
    // 原本全是模块常量，现在可配且默认大幅抬高。成本实话：核心胶囊走【易变层】，不进前缀缓存，
    // 每一回合都按实际字数付输入 token——但它只装用户【主动标为 core】的条目，没标就不花钱，
    // 所以把天花板抬高本身是安全的，真正的闸门是字符预算。
    coreMemoryMaxItemsV1: 200,      // 核心胶囊席位数（旧常量 24）;钳位 [0, 2000]
    coreMemoryCharBudgetV1: 16000,  // 核心胶囊字符预算（旧常量 4200）;钳位 [0, 200000]
    memoryRelevanceMaxV1: 64,       // 相关记忆条数上限；按命中与索引预算选取
    memoryFixedSelectionMaxV1: 64,  // 会话固定选择上限（旧常量 12）;钳位 [1, 1024]
    memoryIndexCharCapV1: 16000,     // 相关记忆索引整段字符上限（旧常量 2600）;钳位 [500, 100000]
    // 113b: 会话内容搜索索引。侧栏搜索此前只能模 title/summary/cwd 三个字段的子串，
    // 搜不到正文——“我上周让它改过那个文件”这类回忆式查找完全无法完成。
    // 默认开：新能力，旧子串过滤作为回退保留；显式 false 即整条路径关闭（回到今天）。
    sessionSearchIndexV1: true,
    sessionSearchIndexPausedV1: false,
    semanticRetrievalV1: true,
    // 保留工作数据加密标记。启动前要看它（01v DataSigns），打开之后总是 false（01z mode）；设置补丁改不了它（06k）。
    workDataEncryptionV1: false,
    // 21-E0/E1: 三层调用账本(modelCallId → assistantBatchId → toolCallId)与工具经济性 shadow。
    // 只追加脱敏观测事件(model_call_started/completed、assistant_tool_batch、tool_call_completed、
    // tool_phase_completed),不改 prompt/调度/history。默认开但带采样与每回合事件上限;false 则零事件。
    toolEconomicsShadowV1: true,
    // Only prefetch safe reads before the first write or other barrier.
    boundedReadSchedulerV1: true,
    boundedReadConcurrencyV1: 8,
    // 21-E5: 元工具链收敛 —— tool_search 紧凑调用提示(requiredArgs/callHint/state)、todo_write 内容
    // 去重(unchanged 语义)、discoverySeq 链路关联。默认 false(行为零变化);false 时只有 E0 账本照常,
    // 不加 hint 字段、todo 重复写入照常。discoverySeq 观测字段跟随 toolEconomicsShadowV1。
    metaToolHintsV1: false,
    // 21-E3: 已执行动作的参数历史双视图 —— 完整参数只用于执行与审计(session.actionAudit),后续请求的
    // model view 投影为紧凑 action envelope(_ruyiActionRef/target/payload/status),大参数不再重复携带。
    // 默认 false(行为零变化);投影只对 status=completed 且 sha256 可校验的动作生效,失败/中断/待审批
    // 不瘦身;原始 arguments 保留在 providerHistory 原消息与 audit 中,可还原、零证据损失。
    actionArgumentModelViewV1: false,
    // v1.1-W2 (T2): auto-scan drop-in MCP connectors from <repo>/mcp/*/ruyi-mcp.json and
    // <dataRoot>/mcp/*/ruyi-mcp.json and runtime-merge them (never written to config; delete the folder to
    // uninstall). Default on. Off => only config.externalMcpServers + desktopMcp are used.
    enableMcpDropIn: true,
    // ruyi-toolbox 组件自动发现(用户 2026-09-21:「开箱即用」)。登记文件住 ~/.ruyi-toolbox/components/(04 scanToolboxComponents)。
    //   autoDiscover —— 总开关,缺省开;关掉 = 一个登记的组件都不拉起、不接入。
    //   disabled     —— 逐个停用的组件 id(停用是如意一侧的事,不删登记文件;卸载才删)。
    //   seen         —— 已经接入过的组件 id。只用来保证「自动选成语音识别端点」对每个组件【只发生一次】:
    //                   用户后来手动关掉或换走,下次启动绝不再替他选回来。
    // 这三项都【不含命令】:命令只来自磁盘上的登记文件,API 改得了的只有「接不接」。
    toolbox: { autoDiscover: true, disabled: [], seen: [] },
    // v0.8-S0: per-tool permission-tier overrides for BRIDGED (external/desktop MCP) tools, keyed by the
    // UNPREFIXED tool name. Merges over BRIDGED_TOOL_TIERS defaults. Values: 'read' | 'edit' | 'exec'.
    bridgedToolTiers: {},
    // v0.8-S2: max concurrent persistent shell sessions (shell_start). Clamped 1..24 in normalizeConfig.
    // Sessions live ONLY in the serve process (provider engine); the MCP child path returns a guiding error.
    shellSessionMax: 6,
    // v0.8-S4b B3: persistent fine-grained allow rules for NATIVE tools, {toolName:'allow'}. Consulted by
    // the provider tool loop BEFORE prompting (a gate:'ask' that matches → allow). normalizeConfig cleanses
    // this HARD: only tools whose native tier is 'read' or 'edit' survive — exec/desktop tools can NEVER be
    // persistently allowed (only session-scoped, held in the front-end). A bad entry is dropped silently.
    toolAllowRules: {},
    // v0.8-S5: auto-compaction trigger — when est(history) >= autoCompactThreshold × provider.contextWindow
    // at an iteration boundary, the two-level compactor runs (evaporate → summary). Clamped 0.5..0.95.
    autoCompactThreshold: 0.85,
    // 历史到这么多 token 也压缩,不等占满窗口的比例(0 = 不另设)。1M 窗口下按比例要到 85 万才压,每次请求都带着整段历史。
    autoCompactMaxTokens: 0,
    // v0.8-S6: network-probe target for the capability matrix (§7.2). '' = probe the active provider's
    // baseUrl (HEAD, 3s, cached 60s). A non-empty value overrides it (useful when no provider is set, or
    // for an air-gapped intranet health endpoint). normalizeConfig trims + length-caps it.
    capabilityProbeUrl: '',
    // Settings 「网络」 (11h): for all of Ruyi's own requests. Off / off = as before these settings.
    trustSystemCertificates: false,
    networkProxyMode: 'off',       // off | system (of this computer) | manual
    networkProxyUrl: '',           // manual only; may carry a password: masked on the way out, encrypted by the vault
    networkProxyBypass: '',        // manual only; more addresses that go direct
    // v0.9-S1 (C1): UI density mode. 'pro' = full three-pane developer surface; 'simple' = the 人人可用
    // surface (debug/mcp tabs + composer advanced buttons hidden via CSS, humanized tool cards, +1px font).
    // Front-end drives it via document.documentElement[data-ui-mode]; normalizeConfig cleanses to the enum.
    uiMode: 'simple', newLook: true,   // newLook: the page of 4.0 (public/js/look.js). false is only ever a choice of the person: 3.5 wrote this key for nobody else
    newLookSince: '',              // the page has changed under somebody who had the old one and never chose, and a line says so for a day (public/js/look-note.js): 'due' until a page has shown it, then when that was. '': nothing to say
    // v0.9-S1 (C1): reply verbosity style, injected as a prompt style layer (buildProviderSystemPrompt).
    // 'detailed' = current behavior (no injection); 'concise' = ask the model for short, direct answers.
    outputStyle: 'detailed',
    // Skills that are available in every chat without requiring a per-session toggle. Entries keep the
    // source lock used by session.skills so a project skill cannot silently replace a resident built-in.
    // Empty by default: the UI highlights suitable built-ins, while the user decides what deserves the
    // small always-on prompt cost for their own work.
    residentSkills: [],
    // v0.9-S3 (C3): most-recently-used working folders (absolute paths, ≤10 LRU). Front-inserted on a
    // successful workspace switch (top-bar picker / folder-drag resolve). Also seeds the /api/workspace/
    // resolve candidate roots so a folder the user has worked in before is found even if it lives off the
    // drive-root/home fingerprint set. normalizeConfig cleanses to a de-duped string array truncated to 10.
    recentWorkspaces: [],
    // 118a: welcome-wizard completion record. null = never finished and never skipped (the wizard may
    // still be offered). Shape once written: { completedAt: ISO|null, version: <int>, skipped: bool }.
    // Purely additive: normalizeConfig sanitizes the shape and CONFIG_SCHEMA is deliberately NOT bumped,
    // so an older config simply reads back null and the wizard stays available.
    onboarding: null,
    // v2.7 (workspace permissions): trusted workspaces with per-workspace read/write/execute flags.
    // Priority = array order (index 0 = primary/current default). Each entry { path, read, write, execute },
    // all defaulting to true. Seeded from defaultWorkspace + recentWorkspaces on first load so existing
    // users keep full access. defaultWorkspace stays in sync with workspaces[0].path (backward compat).
    workspaces: [],
    // v2.7: escape hatch for the file-tool workspace boundary. true = the native file tools may read AND
    // write outside any configured workspace (still audit-logged; sensitive control-plane paths stay denied).
    allowOutsideWorkspace: false,
    // Sub-agent orchestration limits. maxConcurrent controls one parallel stage; maxPerTurn controls all
    // stages combined (an ad hoc spawn_agent/orchestrate_agents fan-out WITHIN one chat turn — NOT the
    // same budget as a persisted Agent 工作流 DAG's node count, see agentWorkflowMaxNodes below).
    // Zero disables in-turn delegation. Existing explicit budgets remain in effect.
    subagentMaxConcurrent: AGENT_LIMITS.defaultConcurrency,
    subagentMaxPerTurn: AGENT_LIMITS.defaultPerTurn,
    // 后台代理(orchestrate_agents{background:true})跑完时主回合已经结束 → 工作台自己起一个回合把交付信封送给模型
    // (10 scheduleAgentWake)。false = 旧行为:信封等用户下一句话时才随回合开头送达。
    agentAutoWake: true,
    // 会话里几个助手同时要跑命令时各用一份自己的项目文件夹，做完自动合回(12b)。关掉就照旧共用一个文件夹、排队跑。
    agentSubWorkspacesV1: true,
    // 3.4 (plan 171): a command that has run for five seconds lets other threads store files by name and begin commands of their own, except Git,
    // installing and building (06g letFilesPast, 02h). Off: they wait for its end.
    filesPastCommandsV1: true,
    // 3.4 (plan 171): threads that work in one folder hear with their next request which files another one has just changed (03aa hear). Paths only.
    folderNewsV1: true,
    // 52x: 子 agent 优先端点+模型。spawn_agent/orchestrate 的 openai 节点默认用此 provider+model(可跨 provider);
    //   模型仍可经 spawn_agent.model 参数选同端点下别的模型(如 Pro 版),或 omit 继承默认。未配置 -> fallback 主 provider + provider.subagentModel。
    subagentPreferredProvider: '',
    subagentPreferredModel: '',
    // 第 116 波 116a(27 号文 §11.3):管家总开关。第 121 波 K0(34 号文 §8.4 拍板③)默认关→开:管家视角成为默认入口。
    stewardEnabledV1: true,
    // 第 116 波 116a(27 号文 §11.3):管家专用端点/模型,空值="跟随主端点"(照抄 subagentPreferredProvider/Model)。
    stewardProviderId: '',
    stewardModel: '',
    stewardFallbacksV1: [],
    // 第 116 波 116-5a(27 号文 §11.8「线程自动摘要」):每开一条新线程自动生成一个 ≤24 字的名字与
    // 一句 ≤80 字的概括,写进会话头 threadBrief。**默认开,且【不】随 stewardEnabledV1**(用户
    // 2026-09-07 拍板,§11.8.10 第 1 条):消费面一半在经典壳(侧栏会话列表、113b 会话搜索),
    // 管家关着也该有名字。关掉 = 零调用、零字段、零记账。
    stewardThreadBriefV1: true,
    // 第 127 波 2-quater B2(45 号文 §2-quater.2 B2 / §2-quater.3 拍板 2):管家代批。「智能自动」档里线程因为命令
    // 正文命中永久豁免而停下来问时,管家在十道闸(06i stewardExemptDelegationVerdict)全过、并写下理由的前提下
    // 替用户放行。**默认开**(用户拍板),设置页可关;管家自己改不了(06i 的 forbidden 档,不是 confirm)。
    stewardExemptDelegationV1: true,
    // 4.0: how far the steward may go: careful / usual / free. 'usual' is what he did before there was a choice. Only the person changes it (06k, 06i).
    stewardRightsV1: 'usual',
    // The single switches that the person has switched off since choosing 'free'. The switches themselves keep what was chosen for 'usual'; 06k keeps this list.
    stewardRightsOffV1: [],
    // 第 117 波 117l(27 号文 §11.9 D7;用户 2026-09-07 走查第 7 条「设置的管家页里可以默认配置新开线程
    // 的端点和模型:一个针对复杂任务的强模型、一个简单任务的快速模型」):管家新开线程时按 tier 选端点。
    // 两档都留空 = 全部跟随全局主端点(= 116a 起的既有行为,存量用户零变化)。判定单点在 06i 的
    // stewardThreadEngineRoute;**这两个键不进 steward_config_set 白名单**(模型不能自己换模型)。
    stewardThreadModels: { strong: { providerId: '', model: '' }, fast: { providerId: '', model: '' } },
    // 第 117 波 117w-W1 提交②(27 号文 §11.19.2/§11.19.5 推荐 A):Ruyi 默认工作区【根】。
    // 管家开线程时若省略 cwd,工作台在这个根下派生一条属于那个线程自己的子工作区(<root>/<slug(标题)>)
    // 并把它登记进 workspaces[]。放 ~/Ruyi 而不是 <dataRoot>/workspace 的理由(§11.19.5):这些目录里
    // 放的是【用户的工作产物】(报告、抓下来的数据),不是 Ruyi 的运行数据 —— 用户要在资源管理器里
    // 一眼找得到。它是主目录的【子目录】,不是主目录本身,所以 03 的 cwdWarning 对它静默。
    // 围栏类键:按 06i 的 fail-closed 语义自动落 forbidden(管家改不了它,用户在设置里能改)。
    stewardWorkspaceRoot: path.join(os.homedir(), 'Ruyi'),
    // W7(用户 2026-09-24「如意自己开的工作区,默认不显示在常用工作区中,不要让用户自己感知到」):
    // 如意为任务自己开的文件夹登记在这张表里,【不再】追加进 workspaces[](那张表就是界面上的「常用工作区」,
    // 设置页与顶栏选择器都读它)。形状 [{ path, at, adopted? }]:adopted:true = 用户后来亲手把它加进了常用,
    // 从此它归用户(以用户为准,见清洗块的「收编」一支)。管家的工作区清单与 cwd 校验把两张表合起来看。
    stewardManagedWorkspaces: [],
    // 第 116 波 116a(27 号文 §11.3):管家收件箱轮询间隔(ms),clamp [5000,120000]。
    stewardPollMs: 5000,
    // 第 121 波 K3(34 号文 §4.1/§4.2「噪音用窗口解决,不用能力解决」):任务索引的「最近 N 条」窗口。
    // 一条既不在途、今天也没动静、管家也不盯的旧线程,只有排在最近 N 条里才进索引 —— 几百条存量
    // 普通会话因此不会把左栏淹掉,但它们仍在搜索里找得到。clamp [10,200],判据单点在 06i 的
    // threadVisible(三个数也定在那里:THREAD_INDEX_RECENT_DEFAULT/MIN/MAX)。
    threadIndexRecent: THREAD_INDEX_RECENT_DEFAULT,
    // 第 116 波 116a(27 号文 §11.3):管家每小时最多替用户执行的回合数,clamp [1,120]。
    // 117m-A1:12 → 30。12 是 116a 拍脑袋的保守值,真机上被「代批风暴」15 分钟吃光(见 13h
    // stewardCircuitCheck 的注释)。**不迁移存量配置** —— normalizeConfig 早已把 12 显式写进老用户的
    // config.json,静默抬高别人的上限不合适;只改默认,老用户在设置·管家页自己调。
    stewardMaxTurnsPerHour: 30,
    // 第 116 波 116a(27 号文 §11.3):管家「可以自己做的事」自理清单;resume:null=跟随 autonomyAutoResume。
    // 136(用户 2026-09-23「管家不够省心」):relay 默认 false → true —— 把用户的话递给对的线程是管家的
    // 本职,默认只提议等于每句话都多问一遍。answer(代答)仍默认关:那是唯一【替用户说话】的一格(129g)。
    // 不迁移存量:config.json 里已显式落 relay:false 的老用户原样保留(与 117m-A1 同一条纪律)。
    // continueUnfinished(用户 2026-10「像这种情况,管家要能自主让线程恢复啊」):回合正常收了、但任务没做完
    // (「上次任务未完成」横幅同一判据 / 计划还有没勾完的步骤)时,管家自己给线程续一轮;默认开,有上限(13m)。
    stewardAutoActions: { retry: true, resume: null, relay: true, newThread: true, answer: true, continueUnfinished: true, schedule: true },
    // 第 116 波 116a(27 号文 §11.3):一次到访内管家上下文预算(token),clamp [16000,2000000]。
    stewardContextBudgetTokens: 1000000,
    // 136(同上「上下文太紧」):预算的几成触发 L2 压缩,clamp [0.3,0.95],非法回默认 0.6。
    // 大窗口模型(百万级)下 0.6 偏保守,可调高;代价是管家每回合更贵、压缩更少触发。
    // 管家自己改不了它:confirm 档(会花钱),只能递按钮等用户按;tokens 键则撞密钥正则仍 forbidden。
    stewardContextBudgetRatio: 0.6,
    // 第 116 波 116a(27 号文 §11.3):管家按需深读单次到访合计字符预算,clamp [4000,400000]。
    stewardReadBudgetChars: 48000,
    // 129f(31 号文 §2.4):管家一小时最多主动叫你几次。6 次是原文定的数 —— 一小时六次已经是
    // 「有事就说」的上限,再多就是噪音。静默时段与总开关复用既有的通知设置,不在这里另开一套。
    stewardNotifyPerHour: 6,
    // 第 116 波 116a(27 号文 §11.3):判定「一次到访」结束的静默分钟数,clamp [5,1440]。
    stewardVisitIdleMinutes: 60,
    // 第 116 波 116a(27 号文 §11.3):管家会话历史保留策略,visit|24h|forever。
    // 默认长期保留对话；上下文按 token 预算压缩，监工委托另随线程持久保存。
    stewardConversationRetention: 'forever',
    // 136(同上「言行不够拟人」):管家人设。两键皆空 = 用 stable 层的默认自称「如意」与默认口吻。
    // 名字 ≤20 字、口吻偏好 ≤200 字(01-config 归一截断);进提示词的【易变层】(13o 的 personaBlock),
    // 不进 stable —— 用户级变量,进了稳定层就破前缀缓存纪律。free 档:改错了一眼看得见、一键清空。
    stewardPersonaName: '',
    stewardPersonaStyle: '',
    // 第 123 波 M2(37 号文 §3.5):安静卡「稍后」推迟多少分钟,clamp [1,1440]。
    // 它建的是一条【真的】 once reminder(而不是把卡藏起来),所以这个数就是「多久之后再提醒我」;
    // 上限 24 小时:再长就不该由一枚「稍后」来表达了,那是一条新的定时任务。
    quietCardSnoozeMinutes: 30,
    // 第 116 波 116h(27 号文 §3.1 116h 行 / §8.10「并发上限就地可调」;用户 2026-09-03 拍板默认 5):
    // 线程间仲裁的两个全局闸。**只在 stewardEnabledV1 开时生效**(关时 runSessionTurn 根本不问仲裁器),
    // 121 波 K0 之前总开关默认关,所以对存量用户(配置里已显式落 false)仍是纯形状扩张;新装默认开即生效。
    //   stewardMaxParallelThreads —— 同时最多几条线程在跑回合,clamp [1,32];
    //   stewardGlobalMaxTurnsPerHour —— 全部线程合计每小时可开始的自动回合数,clamp [1,2000];
    // 与 stewardMaxTurnsPerHour 的区别:那个只管【管家自己】的回合
    // (熔断,见 13h stewardCircuitCheck),这两个管【全部线程】(排队,不拒绝)。
    stewardMaxParallelThreads: 5,
    stewardWorkspaceParallelV1: true, // Provider tools take resource leases. CLI turns retain the exclusive directory slot.
    stewardGlobalMaxTurnsPerHour: 120,
    // 第 123 波 M1(37 号文 §3.2/§3.4;设计权威 29 号文 §4「开关」):定时任务调度器总开关。
    // 默认【开】,但**没有任何任务时零开销**:13s 的 startScheduler 在零任务时不起 interval,
    // 关掉(显式 false)时更是一个字节都不写 —— 不建 <data>/scheduler/ 目录、不读盘、六条路由一律 409。
    schedulerEnabledV1: true,
    // 第 123 波 M1 §3.2「无人值守的 ask」:定时任务派出去的回合遇到要人批准的动作时等多久(分钟),
    // clamp [1,240]。它【只】换掉决定窗口的长度,不改判定 —— 到时仍然是拒(29 号文 §10 红线二:
    // 无人值守遇 ask 绝不自动放行),本次记 needs_you,用户回来「立即运行」重跑。
    schedulerAskWaitMinutes: 30,
    // A workflow has a separate node budget, including materialized proposals.
    agentWorkflowMaxNodes: AGENT_LIMITS.defaultNodes,
    // Long-running model nodes receive one bounded "wrap up now" instruction after this duration. Separate
    // workflow heartbeats keep the parent turn informed while the node works. 0 disables automatic wrap-up.
    // 出厂 0 = 不按总时长催(更早的出厂值是 8 分钟、后来 30 分钟;归一时只把没亲手设过的 30 分钟迁成 0,存着的 8 分钟保持原样)。用户设了正数时,催收尾之后
    // 节点只在「宽限期内没有任何进展」或「总时长达到硬上限(= 本值的 2 倍)」时才被中止 —— 见 09 workflowControlTimer 的头注。
    agentNodeWrapUpMs: 0,
    // 团队模式 v2 (A2): 共享任务池审批策略。manual=UI 运行卡逐条批准(默认);auto-capped=自动批准直到 poolAutoCap
    // 用尽后转 manual;off=不注册 propose_task 工具。物化仍受 agentWorkflowMaxNodes复检(见 materializePoolItem)。
    agentTaskPoolPolicy: 'manual',
    agentTaskPoolAutoCap: 3,
    // Global role overrides/custom roles. Built-ins are merged at read time; project roles live in
    // <workspace>/.ruyi/agents.json so the same definition works with Claude CLI and OpenAI providers.
    agentRoleOverrides: [],
    // v0.9-S9 (D6): web-search backend for the web_search tool. baseUrl = the searxng/custom endpoint (an
    // admin-configured, TRUSTED endpoint — its outbound request is exempt from the SSRF check; only
    // web_fetch's model-supplied url is untrusted). apiKey goes through the SAME mask/unmask体系 as
    // providers[].apiKey (never emitted plaintext).
    // v1.1-W1a (T3): default is now 'builtin' — a ZERO-config, no-key HTML search (Bing CN → 百度 fallback)
    // so a fresh install can search out of the box without anyone applying for an API key. Users who want a
    // proper API (searxng/bing/tavily/…) still pick it in 设置. NOTE: per the T3 migration policy, a stored
    // 'none' is folded to 'builtin' on load (it was only ever the *historical* default, never an active
    // choice) — so search is ON out of the box for both fresh and upgraded installs.
    searchBackend: { type: 'builtin', baseUrl: '', apiKey: '' },
    // --- v1.4.3 additions (CLI capability alignment) ---
    appendSystemPrompt: '',       // non-empty -> --append-system-prompt flag to Claude CLI
    additionalDirectories: [],    // extra dirs passed via multiple --add-dir flags
  };
}

// 架构还债批 3·B: 权限档表(PERMISSION_MODES 等)、resolvePermissionMode 与 Agent 角色归一抽至 01e-permission-modes.js。

// Windows Explorer's "Copy as path" includes wrapping quotes. The picker already strips them for new UI
// input, but older configs can retain both C:\\x and "C:\\x" as distinct recent/favorite entries. Clean at
// the persistence boundary as well so every client and upgraded install converges on one canonical string.
// 117w-W1 提交②(27 号文 §11.19.2):workspaces[].note 的字数上限。备注是给管家的候选表投影用的
// 一句话标签(「股票资料」「客户合同」),不是说明文档 —— 80 字够写清楚,又不至于把到访层撑爆。
const WORKSPACE_NOTE_MAX = 80;
// workspaces[] 不限行数。以前先后有过 20 和 64 两道帽子,超出的行在下一次 normalizeConfig 时悄悄没了,而目录和线程都还在 ——
// 用户 2026-12-31:自己的东西不要写死个数。给模型看的候选表另有自己的行数(06i STEWARD_WORKSPACE_TABLE_MAX),超出的折叠成一句「…另有 N 个」。
// W7:如意自己开的文件夹那张表(stewardManagedWorkspaces)的行数上限。满了从【最老】的那一行起丢 ——
// 不像 workspaces[] 那样拒开线程:这张表用户在界面上看不见、也清不了,拒只会让管家卡死。被挤掉的
// 目录还在磁盘上,线程照常能用,只是不再出现在管家的已知工作区清单里。
const STEWARD_MANAGED_WORKSPACES_CAP = 200;
// 117w-W1 提交② 起派生行写进 workspaces[] 时带的备注。W7 起派生不再写 workspaces[],这个字面量只剩
// 一个用处:认出【老版本】追加进常用工作区的那些行,把它们挪回如意自己那张表(清洗块的「迁出」一支)。
const STEWARD_WORKSPACE_LEGACY_NOTE = 'Ruyi 自动开的';

// 第 121 波 K3(34 号文 §4.1/§4.2):任务索引「最近 N 条」窗口的缺省与钳位区间。三个数只有这一份,
// defaultConfig() 与下面的清洗块都读它们(stewardPollMs 那种「默认表与清洗块各写一遍字面量」的
// 写法是本仓的旧账,新键不再复制)。判据本体在 06i 的 threadVisible —— 它只收一个算好的布尔,
// N 在 13e 建索引时用(01 拼在 06i/13e 之前,数字放这里不制造任何前向边)。
const THREAD_INDEX_RECENT_DEFAULT = 30;
const THREAD_INDEX_RECENT_MIN = 10;
const THREAD_INDEX_RECENT_MAX = 200;

function normalizeWorkspacePathString(value) {
  let s = String(value == null ? '' : value).trim();
  const pairs = [['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']];
  for (let guard = 0; guard < 3; guard++) {
    const pair = pairs.find(([open, close]) => s.length >= 2 && s.startsWith(open) && s.endsWith(close));
    if (!pair) break;
    s = s.slice(pair[0].length, s.length - pair[1].length).trim();
  }
  // 代码走查 C14:去掉结尾分隔符(盘符根 C:\ 与单独的 / 保留)—— 修前带不带结尾「\」存成两条常用文件夹。
  const stripped = s.replace(/[\\/]+$/, '');
  if (stripped && !/^[A-Za-z]:$/.test(stripped)) s = stripped;
  else if (s) s = s.slice(0, stripped.length + 1);
  return s.slice(0, 1000);
}

// W7:如意自己开的文件夹那张表(stewardManagedWorkspaces)的清洗,外加它与常用工作区 workspaces[] 之间
// 的两条迁移。只在 normalizeConfig 的工作区清洗块里调一次;wsRows 是那一块刚清洗完的常用工作区行。
// 返回 { kept, managed }:kept 是留在常用工作区里的行(顺序不变),managed 是清洗后的如意那张表。
//   · 迁出 —— 老版本(117w-W1 ② 起)把派生目录追加进了常用工作区,用户在「常用工作区」里看到一串
//     自己没开过的文件夹(真机 2026-09-24:两条股票分析线程各留下一行)。认法两条,满足其一即挪回如意那张表:
//     ① 行上还带着老备注「Ruyi 自动开的」;② 备注已经被前端保存时剥掉(顶栏与设置页存工作区只写
//     path/read/write/execute 四个字段,真机那两行就是这样),但它是【出厂 Ruyi 根】的直接子目录。
//     第 ② 条只在 stewardWorkspaceRoot 仍是出厂值时认 —— 用户把根改到自己的项目父目录时,那下面的
//     子目录多半是他自己的项目,不能按路径猜。第 0 行(默认工作区)永远不动:用户把它设成了默认,就是他的。
//   · 收编(以用户为准)—— 一个如意目录又出现在常用工作区里 = 用户亲手把它加了回去(W7 起工作台自己
//     不再往常用工作区写任何一行),这一行留下,如意那张表里对应的条目标 adopted:true。迁出只认
//     「不在如意那张表里」的行,所以收编过的行下一次读配置不会再被挪走(否则两条迁移会来回拉锯)。
function stewardManagedWorkspaceKey(value) {
  return String(value == null ? '' : value).replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
}
function normalizeStewardManagedWorkspaces(config, wsRows) {
  const rawList = Array.isArray(config.stewardManagedWorkspaces) ? config.stewardManagedWorkspaces : [];
  const managed = [];
  const byKey = new Map();
  for (const raw of rawList) {
    const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : (typeof raw === 'string' ? { path: raw } : null);
    if (!src) continue;
    const p = normalizeWorkspacePathString(src.path);
    if (!p || !path.isAbsolute(p)) continue;
    const key = stewardManagedWorkspaceKey(p);
    const prev = byKey.get(key);
    if (prev) { if (src.adopted === true) prev.adopted = true; continue; }
    const entry = { path: p, at: typeof src.at === 'string' ? src.at.trim().slice(0, 40) : '' };
    if (src.adopted === true) entry.adopted = true;
    managed.push(entry);
    byKey.set(key, entry);
  }
  const factoryRoot = path.join(os.homedir(), 'Ruyi');
  const rootRaw = normalizeWorkspacePathString(config.stewardWorkspaceRoot);
  const rootIsFactory = !rootRaw || !path.isAbsolute(rootRaw) || stewardManagedWorkspaceKey(rootRaw) === stewardManagedWorkspaceKey(factoryRoot);
  const kept = [];
  (Array.isArray(wsRows) ? wsRows : []).forEach((row, index) => {
    const key = stewardManagedWorkspaceKey(row.path);
    const known = byKey.get(key);
    if (known) { known.adopted = true; kept.push(row); return; }
    const underFactoryRoot = rootIsFactory && stewardManagedWorkspaceKey(path.dirname(row.path)) === stewardManagedWorkspaceKey(factoryRoot);
    const legacy = index > 0 && path.isAbsolute(row.path) && (row.note === STEWARD_WORKSPACE_LEGACY_NOTE || underFactoryRoot);
    if (!legacy) { kept.push(row); return; }
    const entry = { path: row.path, at: '' };
    managed.push(entry);
    byKey.set(key, entry);
  });
  return { kept, managed: managed.slice(-STEWARD_MANAGED_WORKSPACES_CAP) };
}

// 123-N2:config.lastUsedEngineRoute 的【形状】清洗。见 normalizeConfig 里调用点上方那段头注 ——
// 语义判据(providerId 还在不在、CLI 还检得到吗)不在这里,那是 02 读侧的事。
// 参数名 rawRoute 而不是 raw/route:纪律 12(依赖图把裸参数名当跨模块符号,撞上更早模块的顶层
// 符号会凭空生出一条前向边并把本模块拽进 SCC)。
function sanitizeLastUsedEngineRoute(rawRoute) {
  if (!rawRoute || typeof rawRoute !== 'object' || Array.isArray(rawRoute)) return null;
  const model = String(rawRoute.model || '').trim().slice(0, 256);
  if (rawRoute.engine === 'openai') {
    const providerId = String(rawRoute.providerId || '').trim().slice(0, 128);
    return providerId ? { engine: 'openai', providerId, model } : null;
  }
  if (rawRoute.engine === 'agent' || rawRoute.engine === 'claude') {
    return { engine: 'agent', agentCliType: normalizeAgentCliType(rawRoute.agentCliType), model };
  }
  return null;
}

// The model that new threads are fixed to. A service that is gone, a retired program or one that was put away cannot answer them: then they begin
// with the last one used again, as if nothing had been fixed. A model that was taken off the list of its service gives way to the one the service has now.
// A version before 4.0 does not know 'fixed': it writes 'last' and leaves the route where it is. Here whoever chooses 'last' takes the route away with it
// (06k settleNewTaskModel), so the two together mean that the person has been back in such a version, and the choice holds again.
function settleNewThreadRoute(config) {
  const was = JSON.stringify([config.newThreadEngine, config.newThreadRoute ?? null]);
  if (config.newThreadEngine === 'last' && config.newThreadRoute) config.newThreadEngine = 'fixed';
  const fixed = config.newThreadEngine === 'fixed' ? sanitizeLastUsedEngineRoute(config.newThreadRoute) : null;
  const service = fixed?.engine === 'openai' ? config.providers.find(p => p.id === fixed.providerId) : null, gone = service?.hiddenModels || [];
  if (fixed?.model && gone.includes(fixed.model)) fixed.model = gone.includes(service.model) ? '' : service.model || '';
  const there = fixed && (fixed.engine === 'openai' ? Boolean(service)
    : !agentCliRetired(fixed.agentCliType) && !(config.useClaudeCode === false && isClaudeCodeRoute(fixed)));
  config.newThreadRoute = there ? fixed : null;
  if (config.newThreadEngine === 'fixed' && !there) config.newThreadEngine = 'last';
  return JSON.stringify([config.newThreadEngine, config.newThreadRoute]) !== was;
}

// ── 128a(48 号文 §2):配置只落「改过的键」 ─────────────────────────────────────────────────────
// 修前 normalizeConfig 是 { ...defaultConfig(), ...raw },而任一次写盘都把【整份合并配置】落下去 ⇒ 装过一次的
// 机器上每个键都写着当年的默认值,此后产品改任何默认值,存量安装一个也吃不到(107-T1 只能靠一次性迁移补三个键;
// P1 又测出降级再升级会把用户关掉的开关重新打开)。现在:
//   · 显式键集合 configExplicitKeysV1 ＝ 被改过的键(经 mutateConfig 的写入里值变了的;读盘时盘上出现且不等于
//     当前默认的 —— 手改 config.json 与旧版本写下的整份配置都走这条);
//   · 落盘投影 ＝ 簿记键 ＋ 显式键 ＋ 本版不认识的键(更新的版本写下的键,降级时不能被我们抹掉);
//   · 迁移按显式键判:用户明确设过的键,schema 号被旧版写回去之后也不会再被迁移改掉。
// 内存视图照旧是整份(defaults ＋ 盘上),消费方零改动。
const CONFIG_BOOKKEEPING_KEYS = Object.freeze(['configSchema', 'version', 'configExplicitKeysV1']);
const CONFIG_EXPLICIT_KEY_MAX = 400;
// Settings of the versions before 4.0 that were about money. They are dropped unread, whatever is in them.
const CONFIG_MONEY_KEYS = Object.freeze(['stewardMaxCostPerDay', 'stewardGlobalMaxCostPerDay', 'usageBudget', 'claudePricing']);
// claudePath 的「用户给的值」:normalizeConfig 会把 npm shim 解析成真身 exe(下面 P1 那段),而落盘与「是否被改过」
// 都必须按用户给的原值判 —— 否则真身路径被写进盘,exe 以后消失时就回落不了 shim。Symbol 键:JSON 永不序列化它,
// 对象展开({ ...current })会带上它。
const CONFIG_GIVEN_CLAUDE_PATH = Symbol('configGivenClaudePath');
function configCanonicalJson(value) {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(configCanonicalJson).join(',') + ']';
  return '{' + Object.keys(value).filter(k => value[k] !== undefined).sort()
    .map(k => JSON.stringify(k) + ':' + configCanonicalJson(value[k])).join(',') + '}';
}
function configValueEquals(a, b) { return configCanonicalJson(a) === configCanonicalJson(b); }
function configExplicitKeysOf(raw) {
  const list = raw && typeof raw === 'object' && Array.isArray(raw.configExplicitKeysV1) ? raw.configExplicitKeysV1 : [];
  return new Set(list.filter(k => typeof k === 'string' && k && k.length <= 120 && !CONFIG_BOOKKEEPING_KEYS.includes(k)));
}
// 「这个键此刻的值」—— 判是否被改过、以及落盘时用。唯一的特例是 claudePath(见 CONFIG_GIVEN_CLAUDE_PATH)。
function configComparableValue(config, key) {
  if (key === 'claudePath' && typeof config[CONFIG_GIVEN_CLAUDE_PATH] === 'string') return config[CONFIG_GIVEN_CLAUDE_PATH];
  return config[key];
}
// 落盘投影:唯一的写口(readConfig 的迁移回写、writeConfig)都写它。
function persistableConfig(config, base) {
  const explicit = new Set(Array.isArray(config.configExplicitKeysV1) ? config.configExplicitKeysV1 : []);
  const out = {};
  for (const key of Object.keys(config)) {
    if (CONFIG_BOOKKEEPING_KEYS.includes(key)) out[key] = config[key];
    else if (explicit.has(key) || !Object.prototype.hasOwnProperty.call(base, key)) out[key] = configComparableValue(config, key);
  }
  if (typeof WorkDataRootHooks !== 'undefined' && WorkDataRootHooks.guarded?.())
    out.workDataEncryptionV1 = WorkDataRootHooks.mode(config.workDataEncryptionV1);
  out.configSchema = CONFIG_SCHEMA;
  out.version = VERSION;
  return ProviderConnection.split(out);
}
function finalizeConfigExplicitKeys(config, explicit) {
  config.configExplicitKeysV1 = [...explicit]
    .filter(k => Object.prototype.hasOwnProperty.call(config, k) && !CONFIG_BOOKKEEPING_KEYS.includes(k))
    .sort()
    .slice(0, CONFIG_EXPLICIT_KEY_MAX);
}

// ── 一次性 schema 迁移表(架构还债批 2 B1) ─────────────────────────────────────────────────────────
// normalizeConfig 里按读进来的 configSchema 判的一次性迁移,原先与字段级校验交错在同一个函数体里;现在按 to
// 升序登记在这张表里,由 normalizeConfig 在【唯一一个固定点】调 applyConfigMigrations(对 fromSchema < to 的逐条
// 按表序执行)。那个点的位置由迁移的输入决定,移动它之前逐条核对下面每条的「读」:
//   · 在它之前:迁移读到的键都已做完字段级校验 —— engineMode 的 print→legacy 别名与枚举兜底、严格布尔循环
//     (字符串 "false" 这类脏值先被压成 false 再迁)、defaultWorkspace(恒非空)与 recentWorkspaces 的清洗;
//   · 在它之后:工作区表那一段(to:10 把种子行放进 config.workspaces,由那一段统一清洗、去重、截断、拆出
//     如意自管文件夹),以及落盘前的显式键推断(旧格式读看全部键 —— 迁移造出的值必须在那一次落盘)。
// 每条都守 128a 的规矩:ctx.rawExplicit 里的键是用户明确设过的,不迁 —— schema 号可能被旧版写回去过,显式键集合
// 活得过降级。apply 只改 config,返回「动了没有」;normalizeConfig 末尾按「落盘投影 ≠ raw」重算 changed。
// 不在表里的「迁移」:subagentBudgetMigrated / searchBackendMigrated 两条按各自的标记键判(不看 schema 号),
// permissionMode 别名与停用引擎旁边的模型名是每读必过的幂等改写 —— 它们留在 normalizeConfig 原处。
// unit/config-migrations.test.js 钉:to 严格升序且各出现一次、不超过 CONFIG_SCHEMA、函数体里不再有 `< N` 阶梯。
const CONFIG_MIGRATIONS = Object.freeze([
  Object.freeze({
    to: 9,
    // Schema 9 makes interactive the effective default for upgraded installs too. Older configs could
    // indefinitely retain legacy/print even though new installs already defaulted to interactive, leaving the
    // composer advertising a steer action that the live CLI process could not accept. Migrate once; after the
    // schema stamp, a user may still explicitly switch back to legacy from Settings and that choice is retained.
    // 读:engineMode(已过校验:'print' 已折成 'legacy',野值已兜成 'interactive' —— 所以原先「raw 为 legacy/print」
    // 在这里恰好等价于「此刻为 legacy」;名单仍写两个,与迁移的原意同形)。
    apply(config, ctx) {
      if (ctx.rawExplicit.has('engineMode') || !['legacy', 'print'].includes(config.engineMode)) return false;
      config.engineMode = 'interactive';
      return true;
    },
  }),
  Object.freeze({
    to: 10,
    // v2.7 工作区权限:清洗后一条可用工作区都没有的老配置,从 defaultWorkspace + recentWorkspaces 播种,
    // 让存量安装对它已经信任的每个文件夹保持读/写/执行。读:workspaces(原始行)、defaultWorkspace、
    // recentWorkspaces(后两者已清洗)。「可用」与工作区表那一段 pushWs 的收录条件同一口径(非数组对象且
    // path 规整后非空);一条都没有时原始行本来就一条也进不了表,整张换成种子行,由那一段按原样去重、截断。
    apply(config) {
      const rows = Array.isArray(config.workspaces) ? config.workspaces : [];
      if (rows.some(r => r && typeof r === 'object' && !Array.isArray(r) && normalizeWorkspacePathString(r.path))) return false;
      const seed = [];
      if (typeof config.defaultWorkspace === 'string' && config.defaultWorkspace.trim()) seed.push(config.defaultWorkspace);
      for (const w of (Array.isArray(config.recentWorkspaces) ? config.recentWorkspaces : [])) if (typeof w === 'string') seed.push(w);
      config.workspaces = seed.map(s => ({ path: s }));
      return true;
    },
  }),
  Object.freeze({
    to: 12,
    // 107-T1(46 号文 §5): 126-111b/111d/111e 三个开关在 2.8.0 翻成默认开 —— 但【光翻 defaultConfig 没用】。
    // normalizeConfig 是 { ...defaultConfig(), ...raw },raw 永远赢;而旧版 readConfig 只要 changed 为真就把【整份
    // 合并后的配置】落盘,于是当年那批默认值被原样冻在盘上 —— 所有写过一次 config.json 的安装(= 全部
    // 存量用户)盘上都实打实写着 false,新默认一个也吃不到。故走 schema 阶梯做一次性迁移。
    // 【必须写 = true,不能 delete】:delete 之后 normalizeConfig 这一趟返回的 config 里这三个键是 undefined,
    // 而判定函数一律是 `=== true` —— 当前这条命的进程里三个开关全是关的(要等下一次读配置才生效)。
    // 判据在 unit/config-schema-12-migration.test.js 的 [A],它断的是 === true,delete 当场红。
    // 读:三个开关(已过严格布尔循环:非布尔脏值比如字符串 "false" 先被压成 false,再统一迁移)。
    // 只迁一次 —— 落盘时 configSchema 被盖成当前值,用户在 2.8.0 之后自己关掉的那些,升级不会再动。
    // 128a(Brief §4.2 第 24 条,P1 实测):降级到 2.7.0 会把 configSchema 写回 11,回来时这道迁移又跑一遍,
    // 把用户在新版里显式关掉的开关重新打开。2.7.0 保留不认识的顶层键 ⇒ configExplicitKeysV1 活过降级,schema 号
    // 活不过 —— 所以按显式键判:在集合里的键是用户明确设过的,不迁。
    apply(config, ctx) {
      let moved = false;
      for (const key of ['runtimeHistoryReadDedupV1', 'runtimeSummaryPromptI18nV1', 'runtimeReseedTailUnitsV1']) {
        if (config[key] === false && !ctx.rawExplicit.has(key)) { config[key] = true; moved = true; }
      }
      return moved;
    },
  }),
  Object.freeze({
    to: 13,
    // 体验走查 #4:killOnDisconnect 缺省翻成 false(刷新／关窗不再结束回合)。schema 13 的稀疏文件里没碰过它的
    // 用户本来就不存这个键,自动吃到新默认;只有 <13 的整份老文件盘上写着当年的默认 true,落盘前的显式键推断会把它
    // 当成「用户改过」冻住。老文件里的 true 就是当年的默认,不是选择 —— 这里按默认处理。显式键照旧不动。
    // 读:killOnDisconnect(没有字段级校验,只认 === true)。
    apply(config, ctx) {
      if (config.killOnDisconnect !== true || ctx.rawExplicit.has('killOnDisconnect')) return false;
      config.killOnDisconnect = false;
      return true;
    },
  }),
  Object.freeze({
    to: 14,
    // 2026-10 拍板:出厂权限档 'default' → 'auto'(智能自动)。新默认只给全新安装:稀疏文件(13)里没碰过档的用户
    // 本来不存这个键,光翻 defaultConfig 会让他们升级后被悄悄放成智能自动 —— 而「切到」智能自动按 01e 是要二次
    // 确认的。所以盘上已有配置、却没有 permissionMode 的,钉回当年的默认 'default';下面的显式键推断(迁移读看全部键)
    // 会因它不等于新默认把它记成显式、落盘,之后不再跑。盘上本来就写着档的(<13 整份老文件、手改)原样保留,
    // 不学 to:13 把旧默认当「没选」—— 权限只收紧不放开。全新安装(无文件 / 空文件)不动,吃到 'auto'。
    // 读:ctx.rawKeys(盘上原始键)、ctx.rawExplicit。
    apply(config, ctx) {
      if (!ctx.rawKeys.size || ctx.rawKeys.has('permissionMode') || ctx.rawExplicit.has('permissionMode')) return false;
      config.permissionMode = 'default';
      return true;
    },
  }),
  Object.freeze({
    to: 15,
    // Keep the existing text-only default for saved providers. Reads: providers.
    apply(config) {
      const missing = config.providers.filter(p => p.vision === undefined);
      for (const p of missing) p.vision = false;
      return missing.length > 0;
    },
  }),
  Object.freeze({
    to: 16,
    // 4.0: the new look is what everybody gets who never chose. Since schema 13 the file holds only what somebody has set, so "never chose" is a file without the key, and
    // a false in it is the word of the person (on once, then off): it stays, and nobody is told anything. Who had Ruyi before (its file carries a version) finds another
    // page one morning: that is noted, and the page says for a day how to go back. The day begins with the first page that is open, not with a start in the background. Reads: ctx.rawKeys, ctx.rawExplicit.
    apply(config, ctx) {
      if (!ctx.rawKeys.has('version') || ['newLook', 'newLookSince'].some(key => ctx.rawKeys.has(key) || ctx.rawExplicit.has(key))) return false;   // the second: told before, and 3.5 was there in between
      config.newLookSince = 'due';
      return true;
    },
  }),
]);
// ctx = { fromSchema: 读进来的 configSchema(缺/坏为 0), rawExplicit: raw 里的显式键集合, rawKeys: raw 的顶层键集合
// (无文件 / 空文件为空集) }。返回是否有迁移动过 config。
function applyConfigMigrations(config, ctx) {
  let moved = false;
  for (const migration of CONFIG_MIGRATIONS) {
    if (ctx.fromSchema < migration.to && migration.apply(config, ctx)) moved = true;
  }
  return moved;
}

// toolbox.readOnly: {组件 id: [工具名]} —— 用户在设置页同意按「只读」对待的工具(07 componentReadRequest)。没有就不写这个键。
function componentReadAgreements(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const rows = Object.entries(raw).filter(([id, names]) => /^[a-z0-9][a-z0-9-]{0,39}$/.test(id) && Array.isArray(names)).slice(0, 50)
    .map(([id, names]) => [id, [...new Set(names.filter(name => typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(name)))].slice(0, 16)]).filter(([, names]) => names.length);
  return rows.length ? { readOnly: Object.fromEntries(rows) } : {};
}

// The settings of the network: the probe address of the capability matrix (§7.2), certificates and proxy (11h). Returns "changed".
function normalizeNetworkSettings(config) {
  let changed = false;
  const set = (key, value) => { if (config[key] !== value) { config[key] = value; changed = true; } };
  const text = (key, max) => (typeof config[key] === 'string' ? config[key].trim().slice(0, max) : '');
  // '' = probe the active provider's baseUrl. No scheme check here: getCapabilities guards the HEAD itself.
  set('capabilityProbeUrl', text('capabilityProbeUrl', 400));
  set('trustSystemCertificates', config.trustSystemCertificates === true);
  set('networkProxyMode', ['system', 'manual'].includes(config.networkProxyMode) ? config.networkProxyMode : 'off');
  set('networkProxyUrl', configUrlOrCleared(text('networkProxyUrl', 500)));   // a mask is never written
  set('networkProxyBypass', text('networkProxyBypass', 1000).split(/[\s,;，；、]+/).filter(Boolean).join(','));   // the commas people type
  return changed;
}

// What the settings say beside a program that is not started any more (plan 167). True when something had to be put right.
// `explicit` is the set of keys somebody has set (configExplicitKeysOf: whatever shape the list on disk has).
function settleRetiredDefaults(config, explicit) {
  let changed = false;
  // Settings that were never touched, and a retired program as the last choice of a thread (3.3): the empty setting beside it would
  // mean Claude Code as soon as that last choice no longer counts (its service added and removed again, or new threads switched to
  // follow the settings). Nobody chose that: the settings name the retired program, and so mean "no model chosen" (02e).
  if (config.newThreadEngine === 'last' && config.lastUsedEngineRoute && agentCliRetired(config.lastUsedEngineRoute.agentCliType)
    && !config.activeProvider && !config.model && !agentCliRetired(config.agentCliType)
    && !['activeProvider', 'agentCliType', 'model'].some(key => explicit.has(key))) {
    // Files of 3.0 to 3.3 do not hold agentCliType when nobody touched it: without its mark it would be in memory only.
    config.agentCliType = config.lastUsedEngineRoute.agentCliType; explicit.add('agentCliType'); changed = true;
  }
  // The command line programs share this one model name. Beside a retired program it is one of that program's names, which says
  // nothing to another one: it goes, and syncClaudeCliSettings then takes the same value out of ~/.claude/settings.json, if its
  // record says that Ruyi wrote it. By the value and not once, so a stay in an older version is cleaned up the same way.
  if (agentCliRetired(config.agentCliType) && config.model) {
    config.model = '';
    changed = true;
  }
  // Chosen by name while it was put away (by a script, by an earlier version): it is used. The last choice of a person names it: an earlier
  // version, which knows nothing of this key, has worked here since. Then it is looked at again (13cc).
  const use = config.useClaudeCode === false && config.activeProvider === 'claude-cli' ? true
    : config.useClaudeCode === false && isClaudeCodeRoute(config.lastUsedEngineRoute) || typeof config.useClaudeCode !== 'boolean' ? null : config.useClaudeCode;
  if (use !== config.useClaudeCode) { config.useClaudeCode = use; if (use) explicit.add('useClaudeCode'); changed = true; }
  return changed;
}

// What makes Ruyi let go of mouse and keyboard (13by). The names of the keys are those of the desktop component (utils/hands.py KEYS).
function normalizeDesktopStop(config) {
  const key = ['ctrl-alt-esc', 'ctrl-alt-backspace', 'pause', 'off'].includes(config.desktopStopKey) ? config.desktopStopKey : 'ctrl-alt-esc';
  const clean = { desktopStopKey: key, ...Object.fromEntries(['desktopPauseOnPerson', 'desktopSharing', 'desktopPresenting'].map(name => [name, config[name] === true])), desktopSharingInTalk: config.desktopSharingInTalk !== false };
  if (Object.keys(clean).every(name => config[name] === clean[name])) return false;
  Object.assign(config, clean);
  return true;
}

function normalizeLiveTalk(config) {
  const oneOf = (value, all) => (all.includes(value) ? value : all[0]);
  const name = typeof config.liveTalkName === 'string' ? config.liveTalkName.replace(/[^\p{L}\p{N} ]/gu, '').trim().slice(0, 12) : '';
  const want = { liveTalk: config.liveTalk === true, liveTalkWay: oneOf(config.liveTalkWay, ['ask', 'box', 'live']), liveTalkName: name || '如意',
    liveTalkUnnamed: oneOf(config.liveTalkUnnamed, ['look', 'skip']), liveTalkAloud: oneOf(config.liveTalkAloud, ['results', 'none']),
    liveTalkService: oneOf(config.liveTalkService, ['off', 'qwen', 'doubao']), ...Object.fromEntries(['liveTalkProviderId', 'liveTalkModel', 'liveTalkVoice'].map(key => [key, typeof config[key] === 'string' ? config[key].trim().slice(0, 120) : ''])) };
  if (Object.keys(want).every(key => config[key] === want[key])) return false;
  Object.assign(config, want);
  return true;
}

function normalizeStewardFallbacks(config) {
  // Only user-selected service/model pairs. Never carry credentials, URLs or arbitrary fields.
  const backups = [], seen = new Set();
  for (const item of Array.isArray(config.stewardFallbacksV1) ? config.stewardFallbacksV1 : []) {
    if (typeof item?.providerId !== 'string' || item.model != null && typeof item.model !== 'string') continue;
    const providerId = item.providerId.trim(), model = (item.model || '').trim();
    const key = JSON.stringify([providerId, model]);
    if (!providerId || providerId.length > 120 || model.length > 160 || seen.has(key)) continue;
    backups.push({ providerId, model }); seen.add(key);
    if (backups.length === 8) break;
  }
  if (JSON.stringify(config.stewardFallbacksV1) !== JSON.stringify(backups)) { config.stewardFallbacksV1 = backups; return true; }
  return false;
}

function normalizeStewardServices(config) {
  let changed = normalizeStewardFallbacks(config);
  for (const [key, length] of [['stewardProviderId', 120], ['stewardModel', 160]]) {
    const value = String(config[key] || '').trim().slice(0, length);
    if (config[key] !== value) { config[key] = value; changed = true; }
  }
  return changed;
}

// Fold older config files onto the current schema. Returns { config, changed, persisted }.
//   config    —— 整份内存视图(defaults ＋ 盘上),全部消费方读它;
//   persisted —— 该落盘的投影(128a);changed ＝ 投影与传进来的 raw 不同(＝该写盘)。
//   opts.inferExplicit(缺省 true):把 raw 里「不等于当前默认」的已知键记成显式 —— 读盘的语义。
//     writeConfig 传 false:它手上是整份内存视图,显式与否由它按「这次写入里值变了没有」自己判。
function normalizeConfig(raw, opts = {}) {
  workFoldersOfSettings(raw); const base = defaultConfig();   // first: the defaults look for programs, and those of a work folder do not count (00c)
  const config = { ...base, ...(raw && typeof raw === 'object' ? raw : {}) };
  for (const key of CONFIG_MONEY_KEYS) delete config[key];
  const incomingConfigSchema = Number(raw && raw.configSchema) || 0;
  const rawExplicit = configExplicitKeysOf(raw);
  let changed = !raw || raw.configSchema !== CONFIG_SCHEMA;
  if (!['off', 'basic', 'enhanced', 'strict'].includes(config.privacyModeV1)) { config.privacyModeV1 = 'off'; config.privacyPolicyRecoveryRequiredV1 = true; changed = true; }
  if (typeof config.privacyTechnicalV1 !== 'boolean') { config.privacyTechnicalV1 = false; config.privacyPolicyRecoveryRequiredV1 = true; changed = true; }
  if (!Array.isArray(config.privacyRulesV1)) { config.privacyRulesV1 = []; config.privacyPolicyRecoveryRequiredV1 = true; changed = true; }
  if (typeof config.privacyPolicyRecoveryRequiredV1 !== 'boolean') { config.privacyPolicyRecoveryRequiredV1 = true; changed = true; }
  if (typeof PrivacyCore !== 'undefined') PrivacyCore.createDetector({ rules: config.privacyRulesV1 });
  // 150 P17: optional per-rule switches of the built-in catalog ({ ruleId: boolean }). Absent means none;
  // an invalid value is dropped and the privacy policy waits for confirmation, as for the other keys.
  if (Object.hasOwn(config, 'privacyRuleOverridesV1')) {
    let valid = !!config.privacyRuleOverridesV1 && typeof config.privacyRuleOverridesV1 === 'object' && !Array.isArray(config.privacyRuleOverridesV1);
    if (valid && typeof PrivacyCore !== 'undefined') { try { PrivacyCore.createDetector({ ruleOverrides: config.privacyRuleOverridesV1 }); } catch { valid = false; } }
    if (!valid) { delete config.privacyRuleOverridesV1; config.privacyPolicyRecoveryRequiredV1 = true; changed = true; }
  }
  if (typeof config.credentialEncryptionV1 !== 'boolean') { config.credentialEncryptionV1 = base.credentialEncryptionV1; changed = true; }
  // Earlier defaults could omit the encryption flag while privacy was selected. Do not
  // initialize a vault without consent under the new opt-in default. Hydrated references
  // have already retained their explicit enabled state before normalization reaches here.
  if (config.privacyModeV1 !== 'off' && config.credentialEncryptionV1 !== true && config.privacyPolicyRecoveryRequiredV1 !== true) {
    config.privacyPolicyRecoveryRequiredV1 = true; changed = true;
  }
  // P1(cmd8191 根治): npm shim(claude.cmd)→ 真身 claude.exe 的运行时解析(见 resolveClaudeLauncher)。
  // 收拢在这一个咽喉点 = 全部消费方(runClaudeTurn/子代理/mcp add-json/doctor)一致受益。不置 changed:
  // 解析是纯运行时升级,配置里保留用户原值,exe 消失时下一次解析自动回落 shim。结果 memoize,热路径零探测。
  // 128a:传进来的若是一份已经解析过的内存视图(它带着 CONFIG_GIVEN_CLAUDE_PATH),且 claudePath 没被改过
  // (仍等于原值的解析结果),原值沿用那份;否则 claudePath 本身就是新的原值。
  {
    const carried = raw && typeof raw === 'object' ? raw[CONFIG_GIVEN_CLAUDE_PATH] : undefined;
    const given = typeof carried === 'string' && config.claudePath === resolveClaudeLauncher(carried) ? carried : config.claudePath;
    config[CONFIG_GIVEN_CLAUDE_PATH] = given;
    config.claudePath = resolveClaudeLauncher(given);
  }
  if (!isAgentCliType(config.agentCliType)) {
    config.agentCliType = AGENT_CLI_DEFAULT_TYPE;
    changed = true;
  }
  // 123-N2:新线程缺省引擎的两个字段。
  if (!['last', 'global', 'fixed'].includes(config.newThreadEngine)) {
    config.newThreadEngine = 'last';
    changed = true;
  }
  {
    // 01 够不着 02 的 normalizeSessionEngineRoute(那是后面的模块,本仓是拼接单作用域但依赖图按
    // 声明序判前向边),所以这里只做【形状】清洗:非对象/野 engine/超长字符串一律回落 null。
    // 【语义】清洗仍在 02 的读侧(createSession 用 normalizeSessionEngineRoute 再过一遍),
    // 两边不一致时以 02 为准 —— 它才是回合路由的判据。写侧(02 rememberLastUsedEngineRoute)
    // 落盘前也已经过了同一个归一器,所以这一段在正常路径上是恒等的,它防的是手改配置文件。
    const clean = sanitizeLastUsedEngineRoute(config.lastUsedEngineRoute);
    if (JSON.stringify(clean) !== JSON.stringify(config.lastUsedEngineRoute ?? null)) {
      config.lastUsedEngineRoute = clean;
      changed = true;
    }
  }
  {
    const cleanDefaultWorkspace = normalizeWorkspacePathString(config.defaultWorkspace) || os.homedir();
    if (cleanDefaultWorkspace !== config.defaultWorkspace) { config.defaultWorkspace = cleanDefaultWorkspace; changed = true; }
  }
  if (settleRetiredDefaults(config, rawExplicit)) changed = true;
  // v1.4.3: accept CLI-native mode name 'bypassPermissions' as alias for 'bypass'
  if (PERMISSION_MODE_ALIASES[config.permissionMode]) {
    config.permissionMode = PERMISSION_MODE_ALIASES[config.permissionMode];
    changed = true;
  }
  if (!PERMISSION_MODES.includes(config.permissionMode)) {
    config.permissionMode = 'default';
    changed = true;
  }
  if (!['auto', 'zh-CN', 'en-US'].includes(config.locale)) {
    config.locale = 'auto';
    changed = true;
  }
  // engineMode 字段级校验。schema<9 的「legacy/print → interactive」一次性迁移在 CONFIG_MIGRATIONS(to:9)。
  if (config.engineMode === 'print') {
    config.engineMode = 'legacy'; // tolerate the historical internal alias
    changed = true;
  } else if (!['legacy', 'interactive'].includes(config.engineMode)) {
    config.engineMode = 'interactive';
    changed = true;
  }
  // Only string args reach cp.spawn — filter out anything else (prevents a spawn TypeError/DoS and
  // stops a config-injection from smuggling non-string payloads).
  if (!Array.isArray(config.extraClaudeArgs) || config.extraClaudeArgs.some(a => typeof a !== 'string')) {
    config.extraClaudeArgs = Array.isArray(config.extraClaudeArgs) ? config.extraClaudeArgs.filter(a => typeof a === 'string') : [];
    changed = true;
  }
  // Claude CLI owns the concrete effort semantics. Keep the workbench value to the CLI's documented
  // enum so a malformed config can never turn into an invalid spawn argument.
  if (!CLAUDE_THINKING_EFFORTS.includes(config.claudeThinkingEffort)) {
    config.claudeThinkingEffort = '';
    changed = true;
  }
  // Clamp numeric timeouts to sane ranges (a non-numeric value must never disable the watchdog).
  const pt = Number(config.permissionTimeoutMs);
  config.permissionTimeoutMs = Number.isFinite(pt) && pt > 0 ? Math.min(600000, Math.max(5000, pt)) : 0;   // 0 = 不限时
  const qt = Number(config.questionTimeoutMs);
  config.questionTimeoutMs = Number.isFinite(qt) && qt > 0 ? Math.min(3600000, Math.max(60000, qt)) : 0;   // 0 = 不限时
  const it = Number(config.turnIdleTimeoutMs);
  config.turnIdleTimeoutMs = Number.isFinite(it) ? Math.min(3600000, Math.max(60000, it)) : 600000;
  const aw = Number(config.agentNodeWrapUpMs);
  // 迁移未显式设置的旧出厂时限；保留用户自己选定的时限。
  config.agentNodeWrapUpMs = opts.inferExplicit !== false && aw === 1800000 && !rawExplicit.has('agentNodeWrapUpMs')
    ? 0 : Number.isFinite(aw) ? (aw <= 0 ? 0 : Math.min(7200000, Math.max(60000, aw))) : 0;
  if (config.agentNodeWrapUpMs !== aw) changed = true;
  // 第27f波:autonomyPauseOnTimeout 布尔(默认 false=安全默认);autonomyPauseTtlMs clamp [5min, 6h] 默认 45min。
  config.autonomyPauseOnTimeout = config.autonomyPauseOnTimeout === true;
  const apt = Number(config.autonomyPauseTtlMs);
  config.autonomyPauseTtlMs = Number.isFinite(apt) ? Math.min(6 * 3600000, Math.max(300000, apt)) : 2700000;
  // 第29波:monitorIncremental 默认 true(!==false 归一,纯传输优化);autonomyAutoResume 默认 false(===true
  // 归一,安全默认——boot 自动续跑消耗 token 且无人在场,必须显式开启)。
  config.monitorIncremental = config.monitorIncremental !== false;
  config.autonomyAutoResume = config.autonomyAutoResume === true; config.keepComputerAwake = config.keepComputerAwake !== false; config.newLook = config.newLook !== false && config.newLook !== 'false'; config.newLookSince = typeof config.newLookSince === 'string' && (config.newLookSince === 'due' || Number.isFinite(Date.parse(config.newLookSince))) ? config.newLookSince : '';
  config.agentAutoModelTiering = config.agentAutoModelTiering === true; // 第30波:后端按 tier 兜底挑模型(opt-in,默认关)
  // v1.9 数据管家: 保留策略归一(逐项 clamp,见 normalizeStoragePolicy)。
  {
    const sp = normalizeStoragePolicy(config.storagePolicy);
    if (JSON.stringify(sp) !== JSON.stringify(config.storagePolicy)) { config.storagePolicy = sp; changed = true; }
    else config.storagePolicy = sp;
  }
  // Model lists must be arrays of strings; knownModels is capped so it can't grow unbounded.
  for (const k of ['knownModels', 'extraModels']) {
    if (!Array.isArray(config[k]) || config[k].some(a => typeof a !== 'string')) {
      config[k] = Array.isArray(config[k]) ? config[k].filter(a => typeof a === 'string') : [];
      changed = true;
    }
  }
  if (config.knownModels.length > 50) { config.knownModels = config.knownModels.slice(-50); changed = true; }
  if (typeof config.modelsApiBase !== 'string') { config.modelsApiBase = ''; changed = true; }
  else if (config.modelsApiBase.length > 500) { config.modelsApiBase = config.modelsApiBase.slice(0, 500); changed = true; }
  if (typeof config.modelsApiKey !== 'string') { config.modelsApiKey = ''; changed = true; }
  else if (config.modelsApiKey.length > 500) { config.modelsApiKey = config.modelsApiKey.slice(0, 500); changed = true; }
  // 107-S2 最后一道闸:走到这里还带着掩码的不是真值(能还原的 unmaskSecrets 已经还原,写口另有
  // maskedSecretConflicts 整份拒绝)。与 sanitizeProvider 的同名两个 helper 是同一条规则,清空而不是留着。
  if (configUrlOrCleared(config.modelsApiBase) !== config.modelsApiBase) { config.modelsApiBase = ''; changed = true; }
  if (configSecretValueOrCleared(config.modelsApiKey) !== config.modelsApiKey) { config.modelsApiKey = ''; changed = true; }
  if (!['auto', 'bearer', 'x-api-key'].includes(config.claudeAuthMode)) { config.claudeAuthMode = 'auto'; changed = true; }
  config.discoverModelsFromProxy = config.discoverModelsFromProxy !== false;
  // 3.1 精简:killPortOnStart(启动时接管旧实例占用的端口)随端口接管链退役 —— 62 号所有权闸起启动只顺延端口,
  // 这个开关早已不起作用。落盘投影会原样保留「本版不认识的键」(给更新的版本留),这一个是我们自己退役的:
  // 旧配置里残留时在这里剥掉,不报错、也不被「设置保存」写回(投影与盘面不同 → 读盘那次落一遍清理后的配置)。
  if (Object.prototype.hasOwnProperty.call(config, 'killPortOnStart')) delete config.killPortOnStart;
  if (Object.hasOwn(config, 'agentEffortRules')) delete config.agentEffortRules;   // made for the page (05 configForPage), sent back by one that posts all it has
  // v0.5: providers (native OpenAI-compatible engines). Sanitize each, drop malformed, dedupe by id. As many as the person has: a count that cuts the list loses their keys.
  {
    const rawArr = ProviderConnection.join(config);   // providers[].connection from the row beside it (01w)
    const seen = new Set();
    const clean = [];
    for (const p of rawArr) {
      const sp = sanitizeProvider(p);
      if (sp && !seen.has(sp.id)) { seen.add(sp.id); clean.push(sp); }
    }
    config.providers = clean;
    if (!Array.isArray(raw && raw.providers) || JSON.stringify(config.providers) !== JSON.stringify(raw.providers)) changed = true;
    // The id of a removed service is not free: a role, a template, a thread or a run that chose it would go to whatever service gets that id next,
    // without a word. The page leaves these out when it names a new service (public/js/provider-settings.js providerDraftFromPreset).
    const before = Array.isArray(config.usedProviderIds) ? config.usedProviderIds.filter(id => id && typeof id === 'string') : [];
    const used = [...new Set([...before, ...clean.map(p => p.id).filter(id => !id.startsWith('toolbox-'))])];
    if (used.length > before.length) changed = true;
    if (used.length) config.usedProviderIds = used; else delete config.usedProviderIds;   // a record of the program, not a setting: it is in no list of defaults
  }
  if (typeof config.activeProvider !== 'string') { config.activeProvider = ''; changed = true; }
  if (config.activeProvider && config.activeProvider !== 'claude-cli' && !config.providers.some(p => p.id === config.activeProvider)) {
    config.activeProvider = ''; changed = true;
  }
  if (settleNewThreadRoute(config)) changed = true;
  // Generation is opt-in. A missing endpoint never falls back to the chat provider.
  {
    const routes = {}, profiles = new Map();
    const protocols = { video: ['chat','responses','gemini','videos','wan','ark','tokenhub','tower','tower-web'], image: ['chat','responses','gemini','images','tower','tower-web'] };
    const valid = (item, kind) => {
      const model = typeof item?.model === 'string' ? item.model.trim() : '';
      if (!model || model.length > 160 || !config.providers.some(p => p?.type === 'openai-compat' && p.id === item.providerId)) return;
      if (item.protocol && !protocols[kind]?.includes(item.protocol)) return;
      return { providerId: item.providerId, model, ...(item.protocol ? { protocol: item.protocol } : {}) };
    };
    const remember = (kind, item) => {
      const key = JSON.stringify([kind, item.providerId, item.model]);
      profiles.delete(key);
      if (item.protocol) profiles.set(key, { kind, ...item });
    };
    // Presets retain only protocol names, never a second copy of credentials or endpoint URLs.
    if (Array.isArray(config.mediaProtocolProfiles)) {
      for (const saved of config.mediaProtocolProfiles.slice(-256)) {
        if (!['video','image'].includes(saved?.kind)) continue;
        const item = valid(saved, saved.kind);
        if (item) remember(saved.kind, item);
      }
    }
    for (const kind of ['video', 'image', 'speech', 'sound']) {
      const item = valid(config.mediaGeneration?.[kind], kind);
      if (!item) continue;
      // Automatic billing is an explicit grant for the active Tower route only, never a reusable model preset.
      const limit = config.mediaGeneration[kind].autoLimit;
      routes[kind] = item.protocol === 'tower-web' && [1,2,3,5].includes(limit) ? {...item, autoLimit:limit} : item;
      remember(kind, item);
    }
    const saved = [...profiles.values()].slice(-256);
    if (JSON.stringify(config.mediaProtocolProfiles) !== JSON.stringify(saved)) { config.mediaProtocolProfiles = saved; changed = true; }
    if (JSON.stringify(config.mediaGeneration) !== JSON.stringify(routes)) { config.mediaGeneration = routes; changed = true; }
  }
  // 114a(45 号文 §7): asrProviderId/asrModel —— 与 compactProviderId 同口径(下方 :914-925 那段):
  // 字符串形状消毒(trim + 截 400);指向的 provider 没了就清成「未配置」(两个都空 = 麦克风不可见),
  // 不静默改指别的端点。单有 asrModel 没有 asrProviderId 时保留原值(惰性,不构成「已配置」)。
  for (const key of ['asrProviderId', 'asrModel', 'asrStreamProviderId', 'asrStreamModel', 'asrFixProviderId', 'asrFixModel']) {
    const clean = typeof config[key] === 'string' ? config[key].trim().slice(0, 400) : '';
    if (clean !== config[key]) { config[key] = clean; changed = true; }
  }
  // 131b:句尾改错方式只认四个值;别的一律回 'auto'(缺省)。指着的大模型端点没了就清成「跟随主端点」。
  if (!['auto', 'audio', 'llm', 'off'].includes(config.asrFixMode)) { config.asrFixMode = 'auto'; changed = true; }
  if (config.asrFixProviderId && !config.providers.some(p => p && p.id === config.asrFixProviderId)) {
    config.asrFixProviderId = '';
    config.asrFixModel = '';
    changed = true;
  }
  if (config.asrProviderId && !config.providers.some(p => p && p.id === config.asrProviderId)) {
    config.asrProviderId = '';
    config.asrModel = '';
    changed = true;
  }
  // 130:实时识别那一对同一条清洗 —— 指着的服务商没了就清成「未配置」(麦克风退回按停顿切段那条路)。
  if (config.asrStreamProviderId && !config.providers.some(p => p && p.id === config.asrStreamProviderId)) {
    config.asrStreamProviderId = '';
    config.asrStreamModel = '';
    changed = true;
  }
  {
    const mi = Number(config.openaiMaxToolIterations);
    const clamped = Number.isFinite(mi) ? Math.min(200, Math.max(1, Math.round(mi))) : 100;
    if (clamped !== config.openaiMaxToolIterations) { config.openaiMaxToolIterations = clamped; changed = true; }
  }
  // v0.7d: desktopMcp — coerce field types; a malformed/absent value falls back to the enabled+autodetect default.
  {
    const raw0 = (config.desktopMcp && typeof config.desktopMcp === 'object') ? config.desktopMcp : {};
    const d = {
      enabled: raw0.enabled !== false,
      command: typeof raw0.command === 'string' ? raw0.command.slice(0, 1000) : '',
      args: Array.isArray(raw0.args) ? raw0.args.filter(a => typeof a === 'string').slice(0, 50) : [],
      cwd: typeof raw0.cwd === 'string' ? raw0.cwd.slice(0, 1000) : '',
      autodetect: raw0.autodetect !== false,
    };
    if (JSON.stringify(d) !== JSON.stringify(config.desktopMcp)) { config.desktopMcp = d; changed = true; }
    else config.desktopMcp = d;
  }
  {
    const raw0 = (config.browserAutomation && typeof config.browserAutomation === 'object' && !Array.isArray(config.browserAutomation)) ? config.browserAutomation : {};
    const b = {
      mode: BROWSER_AUTOMATION_MODES.includes(raw0.mode) ? raw0.mode : 'system',
      executable: typeof raw0.executable === 'string' ? raw0.executable.trim().slice(0, 1000) : '',
      cdpUrl: typeof raw0.cdpUrl === 'string' && raw0.cdpUrl.trim() ? raw0.cdpUrl.trim().slice(0, 1000) : 'http://127.0.0.1:9222',
    };
    if (JSON.stringify(b) !== JSON.stringify(config.browserAutomation)) { config.browserAutomation = b; changed = true; }
    else config.browserAutomation = b;
  }
  // v0.7d: externalMcpServers — sanitize each, drop malformed, dedupe by id. No count.
  {
    const rawArr = Array.isArray(config.externalMcpServers) ? config.externalMcpServers : [];
    const seen = new Set();
    const clean = [];
    for (const s of rawArr) {
      const ss = sanitizeExternalMcpServer(s);
      if (ss && !seen.has(ss.id)) { seen.add(ss.id); clean.push(ss); }
    }
    config.externalMcpServers = clean;
    if (!Array.isArray(raw && raw.externalMcpServers) || JSON.stringify(config.externalMcpServers) !== JSON.stringify(raw.externalMcpServers)) changed = true;
  }
  // autoImportClaudeCodeMcp: 布尔,默认 true(显式 !== false 才为 true)。dismissedMcpIds: 字符串数组,去重 + 截 50。
  {
    const b = config.autoImportClaudeCodeMcp !== false;
    if (b !== config.autoImportClaudeCodeMcp) { config.autoImportClaudeCodeMcp = b; changed = true; }
    const rawArr = Array.isArray(config.dismissedMcpIds) ? config.dismissedMcpIds : [];
    const seen = new Set(); const cleanIds = [];
    for (const x of rawArr) {
      const s = String(typeof x === 'string' ? x : (x && x.id) || '').trim().slice(0, 64);
      if (s && !seen.has(s)) { seen.add(s); cleanIds.push(s); }
    }
    config.dismissedMcpIds = cleanIds;
    if (!Array.isArray(raw && raw.dismissedMcpIds) || JSON.stringify(config.dismissedMcpIds) !== JSON.stringify(raw.dismissedMcpIds)) changed = true;
  }
  // W2 迁移中心:importAgentInstructions 布尔(显式 !== false 才为 true);migrationSeenKeys 字符串数组,去重 + 每条截 200 + 留最新 300。
  {
    const b = config.importAgentInstructions !== false;
    if (b !== config.importAgentInstructions) { config.importAgentInstructions = b; changed = true; }
    const rawArr = Array.isArray(config.migrationSeenKeys) ? config.migrationSeenKeys : [];
    const seen = new Set(); const cleanKeys = [];
    for (const x of rawArr) {
      const s = String(typeof x === 'string' ? x : '').trim().slice(0, 200);
      if (s && !seen.has(s)) { seen.add(s); cleanKeys.push(s); }
    }
    config.migrationSeenKeys = cleanKeys.slice(-300);
    if (!Array.isArray(raw && raw.migrationSeenKeys) || JSON.stringify(config.migrationSeenKeys) !== JSON.stringify(raw.migrationSeenKeys)) changed = true;
  }
  if (config.bridgeExternalToolsToProvider !== false) config.bridgeExternalToolsToProvider = true;
  else config.bridgeExternalToolsToProvider = false;
  if (!['auto', 'full'].includes(config.toolLoadingMode)) { config.toolLoadingMode = 'auto'; changed = true; }
  // Runtime-optimization flags accept only JSON booleans. A truthy string such as "true" must not silently
  // enable either shadow telemetry or active behavior in a hand-edited config file.
  for (const key of ['runtimeOptimizationShadowV1', 'runtimeToolRetrievalV1', 'runtimeObservationReducerV1', 'runtimeEvaporateBudgetBoundaryV1', 'runtimeHistoryReadDedupV1', 'runtimeSummaryPromptI18nV1', 'runtimeReseedTailUnitsV1', 'runtimeReseedReattachFilesV1', 'runtimeCompactPrefixReuseV1', 'runtimeObservationRecallV1', 'runtimeSessionNotesV1', 'runtimeSummaryEntityCheckV1', 'runtimeSessionNotesInjectV1', 'runtimeSessionNotesMergeV1', 'runtimeEstimateBucketsV1', 'runtimeSummarySingleShotV1', 'runtimeSummaryFactTableV1', 'runtimeSummaryRefineV1', 'runtimeBudgetGuardV1', 'runtimeToolTimeBudgetShadowV1', 'runtimeToolTimeBudgetV1', 'runtimeVolatileTailLayoutV1', 'runtimeAppendOnlyToolSchemasV1', 'runtimeExecResultCacheV1', 'runtimeFailureTelemetryV1', 'runtimeMemoryVectorRecallV1', 'memoryAutoSemanticAdditionsV1', 'semanticRetrievalV1', 'sessionSearchIndexV1', 'boundedReadSchedulerV1', 'metaToolHintsV1', 'actionArgumentModelViewV1', 'workDataEncryptionV1']) {
    const b = config[key] === true;
    if (b !== config[key]) { config[key] = b; changed = true; }
  }
  if (typeof config.sessionSearchIndexPausedV1 !== 'boolean') {
    config.sessionSearchIndexPausedV1 = false;
    changed = true;
  }
  if (typeof WorkDataRootHooks !== 'undefined' && WorkDataRootHooks.mode) {
    const enabled = WorkDataRootHooks.mode(config.workDataEncryptionV1);
    if (enabled !== config.workDataEncryptionV1) { config.workDataEncryptionV1 = enabled; changed = true; }
  }
  // schema<12 的三开关翻开(107-T1)与 schema<13 的 killOnDisconnect 翻关在 CONFIG_MIGRATIONS(to:12 / to:13),
  // 它们在上面这个严格布尔循环【之后】跑(脏值先压成 false 再迁),见 applyConfigMigrations 的调用点。
  { // 105f: 单发估算上限 —— JSON number,clamp [8192, 131072],缺省 32768(与 rules singleShotCap 同界)。
    const n = Number(config.summarySingleShotMaxTokensV1);
    const clamped = Number.isFinite(n) ? Math.min(131072, Math.max(8192, Math.round(n))) : 32768;
    if (clamped !== config.summarySingleShotMaxTokensV1) { config.summarySingleShotMaxTokensV1 = clamped; changed = true; }
    // 覆盖表:{ "providerId" | "providerId/model" | "style:chat|responses" → tokens };非法键/值整条丢弃,
    // 坏覆盖绝不静默放宽上限。
    const rawOv = (config.summarySingleShotMaxOverridesV1 && typeof config.summarySingleShotMaxOverridesV1 === 'object' && !Array.isArray(config.summarySingleShotMaxOverridesV1)) ? config.summarySingleShotMaxOverridesV1 : {};
    const cleanOv = {};
    for (const [k, v] of Object.entries(rawOv)) {
      const key = String(k || '').trim().slice(0, 160);
      const val = Number(v);
      if (key && Number.isFinite(val)) cleanOv[key] = Math.min(131072, Math.max(8192, Math.round(val)));
    }
    if (JSON.stringify(cleanOv) !== JSON.stringify(config.summarySingleShotMaxOverridesV1)) { config.summarySingleShotMaxOverridesV1 = cleanOv; changed = true; }
  }
  { // 105g: 事实表条数上限 —— JSON number,clamp [4,64],缺省 64;坏值不放宽请求体。
    const n = Number(config.summaryFactTableMaxSamplesV1);
    const clamped = Number.isFinite(n) ? Math.min(64, Math.max(4, Math.round(n))) : 64;
    if (clamped !== config.summaryFactTableMaxSamplesV1) { config.summaryFactTableMaxSamplesV1 = clamped; changed = true; }
  }
  { // 106 #13a: 回合 token 预算 —— 0 = 不设(不开门);非零钳位 [1, 10000000];坏值落回 0(关门),
    // 绝不因手抖配置静默放宽。warn 比例钳位 [0.1, 0.99],缺省 0.8。
    const n = Number(config.budgetGuardTurnTokensV1);
    const clamped = Number.isFinite(n) ? (n <= 0 ? 0 : Math.min(10000000, Math.round(n))) : 0;
    if (clamped !== config.budgetGuardTurnTokensV1) { config.budgetGuardTurnTokensV1 = clamped; changed = true; }
    const r = Number(config.budgetGuardWarnRatioV1);
    const rc = Number.isFinite(r) ? Math.min(0.99, Math.max(0.1, r)) : 0.8;
    if (rc !== config.budgetGuardWarnRatioV1) { config.budgetGuardWarnRatioV1 = rc; changed = true; }
  }
  { // 106 #13a-t: 工具时间预算毫秒 —— 0 = 该级关闭;非零时 warn 钳位 [1000, 3600000]、
    // hard 钳位 [5000, 7200000];坏值落回 0(该级关闭)。字节计数阈值 0 = 不计数,上限 100MB。
    const w = Number(config.toolTimeBudgetWarnMsV1);
    const wc = Number.isFinite(w) ? (w <= 0 ? 0 : Math.min(3600000, Math.max(1000, Math.round(w)))) : 0;
    if (wc !== config.toolTimeBudgetWarnMsV1) { config.toolTimeBudgetWarnMsV1 = wc; changed = true; }
    const h = Number(config.toolTimeBudgetHardMsV1);
    const hc = Number.isFinite(h) ? (h <= 0 ? 0 : Math.min(7200000, Math.max(5000, Math.round(h)))) : 0;
    if (hc !== config.toolTimeBudgetHardMsV1) { config.toolTimeBudgetHardMsV1 = hc; changed = true; }
    const b = Number(config.toolByteBudgetShadowBytesV1);
    const bc = Number.isFinite(b) ? (b <= 0 ? 0 : Math.min(104857600, Math.round(b))) : 0;
    if (bc !== config.toolByteBudgetShadowBytesV1) { config.toolByteBudgetShadowBytesV1 = bc; changed = true; }
  }
  { // 113a-后续(2026-09-04 用户拍板): 记忆容量五旋钮统一钳位。坏值/非数字一律落回默认。
    const clampInt = (value, lo, hi, fallback) => {
      const n = Number(value);
      return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
    };
    for (const [key, lo, hi, fallback] of [
      ['coreMemoryMaxItemsV1', 0, 2000, 200],
      ['coreMemoryCharBudgetV1', 0, 200000, 16000],
      ['memoryRelevanceMaxV1', 0, 256, 64],
      ['memoryFixedSelectionMaxV1', 1, 1024, 64],
      ['memoryIndexCharCapV1', 500, 100000, 16000],
    ]) {
      const next = clampInt(config[key], lo, hi, fallback);
      if (next !== config[key]) { config[key] = next; changed = true; }
    }
  }
  { // 106 #2a: 执行结果缓存每会话条数上限 —— 0 = 不缓存;钳位 [0, 2000],坏值落回默认 200。
    const n = Number(config.execResultCacheMaxEntriesV1);
    const nc = Number.isFinite(n) ? (n <= 0 ? 0 : Math.min(2000, Math.round(n))) : 200;
    if (nc !== config.execResultCacheMaxEntriesV1) { config.execResultCacheMaxEntriesV1 = nc; changed = true; }
  }
  { // 21-E2: bounded read concurrency — JSON number, clamp 1..32.
    const n = Number(config.boundedReadConcurrencyV1);
    const clamped = Number.isFinite(n) ? Math.min(32, Math.max(1, Math.round(n))) : base.boundedReadConcurrencyV1;
    if (clamped !== config.boundedReadConcurrencyV1) { config.boundedReadConcurrencyV1 = clamped; changed = true; }
  }
  {
    const ttl = Number(config.toolCatalogCacheTtlMs);
    const clamped = Number.isFinite(ttl) ? Math.min(600000, Math.max(5000, Math.round(ttl))) : 60000;
    if (clamped !== config.toolCatalogCacheTtlMs) { config.toolCatalogCacheTtlMs = clamped; changed = true; }
  }
  // toolbox:形状清洗。id 只认登记约定里的那个字符集,各自去重、封顶 50。
  {
    const raw0 = (config.toolbox && typeof config.toolbox === 'object' && !Array.isArray(config.toolbox)) ? config.toolbox : {};
    const ids = v => [...new Set((Array.isArray(v) ? v : []).map(x => String(x || '')).filter(x => /^[a-z0-9][a-z0-9-]{0,39}$/.test(x)))].slice(0, 50);
    const tb = { autoDiscover: raw0.autoDiscover !== false, disabled: ids(raw0.disabled), seen: ids(raw0.seen), ...componentReadAgreements(raw0.readOnly) };
    if (JSON.stringify(tb) !== JSON.stringify(config.toolbox)) { config.toolbox = tb; changed = true; }
    else config.toolbox = tb;
  }
  // v1.1-W2 (T2): enableMcpDropIn — boolean, default true unless explicitly false (mirror bridge switch).
  { const b = config.enableMcpDropIn !== false; if (b !== config.enableMcpDropIn) { config.enableMcpDropIn = b; changed = true; } }
  // v0.8-S0: bridgedToolTiers — object of {unprefixedToolName: 'read'|'edit'|'exec'}. Drop any non-object
  // input and any entry whose value isn't a valid tier (a bad override must never widen permissions silently).
  {
    const raw0 = (config.bridgedToolTiers && typeof config.bridgedToolTiers === 'object' && !Array.isArray(config.bridgedToolTiers)) ? config.bridgedToolTiers : {};
    const clean = {};
    for (const [k, v] of Object.entries(raw0)) {
      if (typeof k === 'string' && k && (v === 'read' || v === 'edit' || v === 'exec')) clean[k] = v;
    }
    if (JSON.stringify(clean) !== JSON.stringify(config.bridgedToolTiers)) { config.bridgedToolTiers = clean; changed = true; }
    else config.bridgedToolTiers = clean;
  }
  {
    const sm = Number(config.shellSessionMax);
    const clamped = Number.isFinite(sm) ? Math.min(24, Math.max(1, Math.round(sm))) : base.shellSessionMax;
    if (clamped !== config.shellSessionMax) { config.shellSessionMax = clamped; changed = true; }
  }
  // v0.8-S4b: toolAllowRules — {nativeToolName:'allow'} persistent fine-grained allowlist. HARD cleanse:
  //  - value must be exactly 'allow';
  //  - the tool's NATIVE tier must be 'read' or 'edit' — exec/desktop tools are NEVER persistable (a
  //    persistent auto-allow on powershell_run / a desktop action is exactly the class of blanket grant
  //    this feature must not enable; those get session-scoped allow in the front-end only).
  // Any entry failing either check is dropped silently (a bad rule must never widen permissions).
  {
    const raw0 = (config.toolAllowRules && typeof config.toolAllowRules === 'object' && !Array.isArray(config.toolAllowRules)) ? config.toolAllowRules : {};
    const clean = {};
    for (const [k, v] of Object.entries(raw0)) {
      if (typeof k !== 'string' || !k || v !== 'allow') continue;
      const tier = nativeToolTier(k);
      if (tier === 'read' || tier === 'edit') clean[k] = 'allow';
    }
    if (JSON.stringify(clean) !== JSON.stringify(config.toolAllowRules)) { config.toolAllowRules = clean; changed = true; }
    else config.toolAllowRules = clean;
  }
  // v0.8-S5: autoCompactThreshold — fraction of the context window that triggers auto-compaction. Clamp
  // 0.5..0.95; a missing or invalid value uses the default.
  {
    const at = config.autoCompactThreshold == null ? NaN : Number(config.autoCompactThreshold);
    const clamped = Number.isFinite(at) ? Math.min(0.95, Math.max(0.5, at)) : base.autoCompactThreshold;
    if (clamped !== config.autoCompactThreshold) { config.autoCompactThreshold = clamped; changed = true; }
    // 下限两万:再低连系统提示和工具表都装不下,只会空转。
    const cap = Math.round(Number(config.autoCompactMaxTokens));
    const capped = cap > 0 ? Math.min(2000000, Math.max(20000, cap)) : 0;
    if (capped !== config.autoCompactMaxTokens) { config.autoCompactMaxTokens = capped; changed = true; }
  }
  // Persist the meter's manual limits for server-side auto-compaction. Zero explicitly selects Auto.
  {
    const raw = config.contextWindowOverrides;
    const clean = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [key, value] of Object.entries(raw).slice(-200)) {
        let route; try { route = JSON.parse(key); } catch { continue; }
        if (!Array.isArray(route) || route.length !== 3 || !['agent', 'openai'].includes(route[0])
          || route.some(v => typeof v !== 'string' || v.length > 400) || !route[1]) continue;
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue;
        clean[JSON.stringify(route)] = value === 0 ? 0 : Math.round(Math.min(10000000, Math.max(8000, value)));
      }
    }
    if (JSON.stringify(raw) !== JSON.stringify(clean)) changed = true;
    config.contextWindowOverrides = clean;
  }
  // The selected compactor is deliberately independent from activeProvider/model so switching chat
  // engines does not silently change a user's preferred local summarizer. Missing providers are retained
  // as an empty/default selection instead of guessing another endpoint.
  { const clean = cleanModelEfforts(config.modelEfforts); if (JSON.stringify(clean) !== JSON.stringify(config.modelEfforts)) { config.modelEfforts = clean; changed = true; } }
  for (const key of ['compactProviderId', 'compactModel']) {
    const clean = typeof config[key] === 'string' ? config[key].trim().slice(0, 400) : '';
    if (clean !== config[key]) { config[key] = clean; changed = true; }
  }
  if (config.compactProviderId && !(config.providers || []).some(p => p && p.id === config.compactProviderId)) {
    config.compactProviderId = '';
    config.compactModel = '';
    changed = true;
  }
  if (normalizeNetworkSettings(config)) changed = true; if (normalizeDesktopStop(config)) changed = true; if (normalizeLiveTalk(config)) changed = true;
  // v0.9-S1 (C1): uiMode / outputStyle — cleanse to their enums. An unknown value falls back to the
  // default ('simple' / 'detailed') so a corrupt config can never leave the UI in an undefined density/style.
  // 第36波(v1.7): uiMode 回退值与 defaultConfig 对齐('simple' = 人人可用面是产品默认;此前回退 'pro' 与
  // defaultConfig 的 'simple' 两处默认不一致,损坏配置会把普通用户扔进开发者面)。
  { const v = (config.uiMode === 'simple' || config.uiMode === 'pro') ? config.uiMode : 'simple'; if (v !== config.uiMode) { config.uiMode = v; changed = true; } }
  { const v = (config.outputStyle === 'concise' || config.outputStyle === 'detailed') ? config.outputStyle : 'detailed'; if (v !== config.outputStyle) { config.outputStyle = v; changed = true; } }
  // Resident skills are a small, source-locked global set. Existence and capability are checked against
  // the current workspace registry at use time; normalization only protects the config shape.
  {
    const rawArr = Array.isArray(config.residentSkills) ? config.residentSkills : [];
    const seen = new Set(), clean = [];
    for (const rawSkill of rawArr) {
      const id = String(typeof rawSkill === 'string' ? rawSkill : (rawSkill && rawSkill.id) || '').trim();
      const source = String(typeof rawSkill === 'object' && rawSkill ? rawSkill.source || '' : '').trim();
      if (!SKILL_ID_RE.test(id) || seen.has(id)) continue;
      seen.add(id); clean.push({ id, source: ['builtin', 'user', 'project', 'claude-code', 'claude-plugin', 'kimi', 'codex', 'second-folder'].includes(source) ? source : '' });   // every origin of 12 loadSkillRegistry
    }
    if (JSON.stringify(clean) !== JSON.stringify(config.residentSkills)) { config.residentSkills = clean; changed = true; }
    else config.residentSkills = clean;
  }
  // v0.9-S3 (C3): recentWorkspaces — de-duped array of non-empty absolute-path strings, ≤10 (LRU: the
  // front is most-recent). Drop non-strings/empties; a duplicate (case-insensitive) keeps only the first
  // occurrence (so the front-inserted entry wins). A non-array coerces to []. Never widens anything.
  {
    const rawArr = Array.isArray(config.recentWorkspaces) ? config.recentWorkspaces : [];
    const seen = new Set();
    const clean = [];
    for (const w of rawArr) {
      if (typeof w !== 'string') continue;
      const s = normalizeWorkspacePathString(w);
      if (!s) continue;
      const key = s.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      clean.push(s);
      if (clean.length >= 10) break;
    }
    if (JSON.stringify(clean) !== JSON.stringify(config.recentWorkspaces)) { config.recentWorkspaces = clean; changed = true; }
    else config.recentWorkspaces = clean;
  }
  // 118a: onboarding, the welcome-wizard completion record. Additive default null; any non-object (or array)
  // collapses back to null. A written record is cleansed to exactly three fields so a hand-edited config
  // cannot smuggle extra keys into the UI. Fields: completedAt (trimmed ISO-ish string or null), version (integer
  // 0..1000) and skipped (strict boolean). Nothing here widens behavior: the record only decides whether
  // the wizard offers itself again.
  {
    const rawOnboarding = config.onboarding;
    let clean = null;
    if (rawOnboarding && typeof rawOnboarding === 'object' && !Array.isArray(rawOnboarding)) {
      const completedAtRaw = typeof rawOnboarding.completedAt === 'string' ? rawOnboarding.completedAt.trim() : '';
      const versionNumber = Number(rawOnboarding.version);
      clean = {
        completedAt: completedAtRaw ? completedAtRaw.slice(0, 64) : null,
        version: Number.isFinite(versionNumber) ? Math.max(0, Math.min(1000, Math.round(versionNumber))) : 0,
        skipped: rawOnboarding.skipped === true,
      };
    }
    if (JSON.stringify(clean) !== JSON.stringify(config.onboarding)) { config.onboarding = clean; changed = true; }
    else config.onboarding = clean;
  }
  // 一次性 schema 迁移的唯一调用点(见 CONFIG_MIGRATIONS 头注):被迁移读到的键到这里都已完成字段级校验,
  // 而下面的工作区表那一段要消费 to:10 播进来的种子。
  const rawKeys = new Set(raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.keys(raw) : []);
  if (applyConfigMigrations(config, { fromSchema: incomingConfigSchema, rawExplicit, rawKeys })) changed = true;
  // v2.7 (workspace permissions): workspaces — priority-ordered array of {path, read, write, execute}; all
  // flags default true (read !== false / write !== false / execute !== false). One-time seed (schema < 10)
  // from defaultWorkspace + recentWorkspaces lives in CONFIG_MIGRATIONS (to:10), which runs just above and
  // leaves the seed rows in config.workspaces for this block to cleanse. Cleanse: trimmed string path (≤1000), boolean flags, case-insensitive de-dupe,
  // no limit on the number of rows (see the note after WORKSPACE_NOTE_MAX).
  // defaultWorkspace is kept in sync with the highest-priority (first) workspace for backward compat.
  {
    const rawArr = Array.isArray(config.workspaces) ? config.workspaces : [];
    const seen = new Set();
    const clean = [];
    const pushWs = (raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
      const p = normalizeWorkspacePathString(raw.path);
      if (!p) return;
      const key = p.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const entry = { path: p, read: raw.read !== false, write: raw.write !== false, execute: raw.execute !== false };
      // 117w-W1 提交②(§11.19.2):可选备注 —— 用户在设置里给工作区写一句「股票资料」之类,管家的
      // 候选表投影按「末段名 + 备注」渲染(见 13o stewardWorkspaceTableBlock)。空/非字符串一律【不写字段】
      // (缺省不写而不是写空串:老配置逐字节不变,JSON.stringify 比较不会因为多一个 "" 就判成 changed)。
      const note = typeof raw.note === 'string' ? raw.note.trim().slice(0, WORKSPACE_NOTE_MAX) : '';
      if (note) entry.note = note;
      clean.push(entry);
    };
    for (const e of rawArr) pushWs(e);
    // W7:如意自己开的文件夹不留在常用工作区里(迁出),用户亲手加回去的算他的(收编)。见 normalizeStewardManagedWorkspaces。
    {
      const split = normalizeStewardManagedWorkspaces(config, clean);
      clean.splice(0, clean.length, ...split.kept);
      if (JSON.stringify(split.managed) !== JSON.stringify(config.stewardManagedWorkspaces)) { config.stewardManagedWorkspaces = split.managed; changed = true; }
      else config.stewardManagedWorkspaces = split.managed;
    }
    if (JSON.stringify(clean) !== JSON.stringify(config.workspaces)) { config.workspaces = clean; changed = true; }
    else config.workspaces = clean;
    const primary = clean.length ? clean[0].path : (typeof config.defaultWorkspace === 'string' && config.defaultWorkspace.trim() ? config.defaultWorkspace : os.homedir());
    if (config.defaultWorkspace !== primary) { config.defaultWorkspace = primary; changed = true; }
    const ab = config.allowOutsideWorkspace === true;
    if (ab !== config.allowOutsideWorkspace) { config.allowOutsideWorkspace = ab; changed = true; }
    // 117w-W1 提交②(§11.19.2):Ruyi 根。清洗与 defaultWorkspace 同一口径(剥「复制为路径」的引号 +
    // trim + 截 1000),外加两条:必须是【绝对路径】(相对路径会被 path.resolve 按服务进程的 cwd 补全,
    // 那是一条无声的越权路),空/非绝对一律回落出厂默认 ~/Ruyi。这里【不】做 path.resolve —— 与
    // normalizeWorkspacePathString 处理 workspaces[].path 时同形(表里存的就是用户敲进去的原样),
    // resolve 由消费侧(13k stewardCanonWorkspacePath)统一补。
    const rootRaw = normalizeWorkspacePathString(config.stewardWorkspaceRoot);
    const root = (rootRaw && path.isAbsolute(rootRaw)) ? rootRaw : path.join(os.homedir(), 'Ruyi');
    if (root !== config.stewardWorkspaceRoot) { config.stewardWorkspaceRoot = root; changed = true; }
  }
  // Sub-agent limits: concurrency is configurable but bounded; total 0 disables the feature.
  // v1.4.4: fallback defaults raised to the top of each range (8 / 32) — see defaultConfig() note.
  {
    // 后台代理完成自动唤醒:只有显式 false 才关(缺省 / 非布尔一律按开)。
    const aw = config.agentAutoWake !== false;
    if (aw !== config.agentAutoWake) { config.agentAutoWake = aw; changed = true; }
    const sw = config.agentSubWorkspacesV1 !== false;
    if (sw !== config.agentSubWorkspacesV1) { config.agentSubWorkspacesV1 = sw; changed = true; } for (const key of ['filesPastCommandsV1', 'folderNewsV1']) if (typeof config[key] !== 'boolean') { config[key] = true; changed = true; }
  }
  {
    const sc = Number(config.subagentMaxConcurrent);
    const clamped = Number.isFinite(sc) ? Math.min(AGENT_LIMITS.concurrency, Math.max(1, Math.round(sc))) : AGENT_LIMITS.defaultConcurrency;
    if (clamped !== config.subagentMaxConcurrent) { config.subagentMaxConcurrent = clamped; changed = true; }
  }
  {
    let sm = Number(config.subagentMaxPerTurn);
    // 第23波: 一次性迁移旧默认 4 → 新默认 32(v1.4.4 已把默认调到 32,但存量配置里的 4 从不被上调,导致回合内多代理
    // 扇出/编排被卡在 4)。仅迁移【恰为旧默认 4】的值;显式设成别的低值(1/2/3)视为用户有意,不动。flag 防重复迁移
    // (置位后用户再设 4 会被尊重)。上限从 32 放宽到 64。
    if (config.subagentBudgetMigrated !== true && sm === 4) sm = 32;
    const clamped = Number.isFinite(sm) ? Math.min(AGENT_LIMITS.perTurn, Math.max(0, Math.round(sm))) : AGENT_LIMITS.defaultPerTurn;
    if (clamped !== config.subagentMaxPerTurn) { config.subagentMaxPerTurn = clamped; changed = true; }
  }
  if (config.subagentBudgetMigrated !== true) { config.subagentBudgetMigrated = true; changed = true; }
  // 52x: 子 agent 优先端点+模型规范化(字符串 trim + 长度截断,与 UI 保存口径一致)
  {
    const sp = String(config.subagentPreferredProvider || '').trim().slice(0, 120);
    if (sp !== config.subagentPreferredProvider) { config.subagentPreferredProvider = sp; changed = true; }
    const sm = String(config.subagentPreferredModel || '').trim().slice(0, 160);
    if (sm !== config.subagentPreferredModel) { config.subagentPreferredModel = sm; changed = true; }
  }
  // 第 116 波 116a(27 号文 §11.3):管家总开关,严格布尔(=== true),防手改配置文件把垃圾值当成开(121 波 K0 只改默认值,不改这条归一)。
  {
    const b = config.stewardEnabledV1 === true;
    if (b !== config.stewardEnabledV1) { config.stewardEnabledV1 = b; changed = true; }
  }
  // 第 116 波 116a(27 号文 §11.3):管家专用端点/模型,规范化口径与 subagentPreferredProvider/Model 一致
  // (trim + 截断),空值="跟随主端点"。
  if (normalizeStewardServices(config)) changed = true;
  // 第 116 波 116-5a(27 号文 §11.8):线程自动摘要开关。它一直默认【开】(121 波 K0 后总开关也默认开,
  // 但两者的严格布尔方向仍相反):只有显式写 false 才算关(!== false),别的垃圾值一律归一成 true ——
  // 这样手改坏了配置文件不会静默丢掉一个默认开的能力。
  {
    const b = config.stewardThreadBriefV1 !== false;
    if (b !== config.stewardThreadBriefV1) { config.stewardThreadBriefV1 = b; changed = true; }
  }
  // 第 127 波 2-quater B2:代批开关。默认开,与 stewardThreadBriefV1 同方向的严格布尔(!== false):只有显式写
  // false 才算关,垃圾值一律归一成 true —— 规范化之后恒为布尔,13l 那一侧按 === true 判(读到非布尔就当关,fail-closed)。
  {
    const b = config.stewardExemptDelegationV1 !== false;
    if (b !== config.stewardExemptDelegationV1) { config.stewardExemptDelegationV1 = b; changed = true; }
  }
  // 4.0: a level nobody knows is 'usual', never 'free'. The list belongs to 'free' alone.
  {
    const level = STEWARD_RIGHTS_LEVELS.includes(config.stewardRightsV1) ? config.stewardRightsV1 : 'usual';
    if (level !== config.stewardRightsV1) { config.stewardRightsV1 = level; changed = true; }
    const given = level === 'free' && Array.isArray(config.stewardRightsOffV1) ? config.stewardRightsOffV1 : [];
    const off = STEWARD_RIGHTS_SWITCHES.filter(name => given.includes(name));
    if (JSON.stringify(off) !== JSON.stringify(config.stewardRightsOffV1)) { config.stewardRightsOffV1 = off; changed = true; }
  }
  // 第 117 波 117l(27 号文 §11.9 D7):新开线程的两档端点/模型。形状归一 —— 缺键补空、非对象整体回默认、
  // 未知键丢弃;providerId ≤120、model ≤160(与 stewardProviderId/stewardModel 同一口径),两者都 trim。
  // 这里【不】校验 provider 是否真的存在:设置页可能先配 id 后建端点,存在性由 06i 的
  // stewardThreadEngineRoute 在用的那一刻判(不存在就回落全局并记一条审计),不在这里静默清空用户输入。
  {
    const DEF_TM = { strong: { providerId: '', model: '' }, fast: { providerId: '', model: '' } };
    const rawTm = (config.stewardThreadModels && typeof config.stewardThreadModels === 'object' && !Array.isArray(config.stewardThreadModels)) ? config.stewardThreadModels : null;
    const slot = raw => {
      const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
      return { providerId: String(s.providerId || '').trim().slice(0, 120), model: String(s.model || '').trim().slice(0, 160) };
    };
    const tm = rawTm ? { strong: slot(rawTm.strong), fast: slot(rawTm.fast) } : { ...DEF_TM };
    if (JSON.stringify(tm) !== JSON.stringify(config.stewardThreadModels)) { config.stewardThreadModels = tm; changed = true; }
    else config.stewardThreadModels = tm;
  }
  // 第 116 波 116a(27 号文 §11.3):管家收件箱轮询间隔(ms),非法值(非有限数)回默认 5000,clamp [5000,120000]。
  {
    const n = Number(config.stewardPollMs);
    const clamped = Number.isFinite(n) ? Math.min(120000, Math.max(5000, Math.round(n))) : 5000;
    if (clamped !== config.stewardPollMs) { config.stewardPollMs = clamped; changed = true; }
  }
  // 第 121 波 K3(34 号文 §4.1):任务索引「最近 N 条」窗口,非法值(非有限数)回默认 30,
  // clamp [10,200]。三个数都取自上面那组常量,不在这里重写字面量。
  {
    const n = Number(config.threadIndexRecent);
    const clamped = Number.isFinite(n)
      ? Math.min(THREAD_INDEX_RECENT_MAX, Math.max(THREAD_INDEX_RECENT_MIN, Math.round(n)))
      : THREAD_INDEX_RECENT_DEFAULT;
    if (clamped !== config.threadIndexRecent) { config.threadIndexRecent = clamped; changed = true; }
  }
  // 第 116 波 116a(27 号文 §11.3):管家每小时最多替用户执行的回合数,clamp [1,120],非法回默认 30
  // (117m-A1 把默认值 12 → 30,这里的兜底值与默认表同步;clamp 区间一字未动)。
  {
    const n = Number(config.stewardMaxTurnsPerHour);
    const clamped = Number.isFinite(n) ? Math.min(120, Math.max(1, Math.round(n))) : 30;
    if (clamped !== config.stewardMaxTurnsPerHour) { config.stewardMaxTurnsPerHour = clamped; changed = true; }
  }
  // 第 116 波 116a(27 号文 §11.3):管家「可以自己做的事」自理清单——retry/relay/newThread/answer 严格布尔
  // (非布尔值回该键自身默认);resume 三态 true/false/null(null=跟随 autonomyAutoResume,非三态值回 null);
  // 未知键丢弃;整体非对象回全部默认。
  // 129g(31 号文 §2.5):answer =「线程停下来问用户话时,管家替他答」。2026-12-22 起默认开(用户拍板「给它足够的自主权」),仍是独立一格 ——
  // 修前它搭在 relay 上:用户勾「事项内自动交接」是要让上一条线程的结论流到下一条,顺带却把
  // 「替我回答」也给了出去。一格两权,用户按的时候看不出第二个。
  {
    const DEF_AA = { retry: true, resume: null, relay: true, newThread: true, answer: true, continueUnfinished: true, schedule: true };   // 136:relay 默认开,与默认表同值(两处必须同值,否则缺省与填垃圾落到不同行为)
    const raw0 = (config.stewardAutoActions && typeof config.stewardAutoActions === 'object' && !Array.isArray(config.stewardAutoActions)) ? config.stewardAutoActions : null;
    const aa = raw0 ? {
      retry: typeof raw0.retry === 'boolean' ? raw0.retry : DEF_AA.retry,
      resume: (raw0.resume === true || raw0.resume === false || raw0.resume === null) ? raw0.resume : DEF_AA.resume,
      relay: typeof raw0.relay === 'boolean' ? raw0.relay : DEF_AA.relay,
      newThread: typeof raw0.newThread === 'boolean' ? raw0.newThread : DEF_AA.newThread,
      answer: typeof raw0.answer === 'boolean' ? raw0.answer : DEF_AA.answer,
      continueUnfinished: typeof raw0.continueUnfinished === 'boolean' ? raw0.continueUnfinished : DEF_AA.continueUnfinished,
      schedule: typeof raw0.schedule === 'boolean' ? raw0.schedule : DEF_AA.schedule,   // 到点的定时任务先叫醒管家,由它定在哪条线程做
    } : { ...DEF_AA };
    if (JSON.stringify(aa) !== JSON.stringify(config.stewardAutoActions)) { config.stewardAutoActions = aa; changed = true; }
    else config.stewardAutoActions = aa;
  }
  // 第 116 波 116a(27 号文 §11.3):一次到访内管家上下文预算(token),clamp [16000,2000000],非法回默认 1000000。
  {
    const n = Number(config.stewardContextBudgetTokens);
    const oldDefault = opts.inferExplicit !== false && n === 200000 && !rawExplicit.has('stewardContextBudgetTokens');
    const clamped = oldDefault ? 1000000 : Number.isFinite(n) ? Math.min(2000000, Math.max(16000, Math.round(n))) : 1000000;
    if (clamped !== config.stewardContextBudgetTokens) { config.stewardContextBudgetTokens = clamped; changed = true; }
  }
  // 136(用户 2026-09-23「上下文太紧」):压缩触发线系数,clamp [0.3,0.95],非法回默认 0.6
  // (允许小数、不取整 —— 0.65 是合法值)。
  {
    const n = Number(config.stewardContextBudgetRatio);
    const clamped = Number.isFinite(n) ? Math.min(0.95, Math.max(0.3, n)) : 0.6;
    if (clamped !== config.stewardContextBudgetRatio) { config.stewardContextBudgetRatio = clamped; changed = true; }
  }
  // 第 116 波 116a(27 号文 §11.3):管家按需深读(steward_thread_read 等)单次到访合计字符预算,clamp [4000,400000],
  // 非法回默认 48000。
  {
    const n = Number(config.stewardReadBudgetChars);
    const clamped = Number.isFinite(n) ? Math.min(400000, Math.max(4000, Math.round(n))) : 48000;
    if (clamped !== config.stewardReadBudgetChars) { config.stewardReadBudgetChars = clamped; changed = true; }
  }
  {
    // 129f:一小时叫人次数上限。1..60 —— 0 不是「不叫」(那是通知总开关的事),下限 1 才讲得通。
    const n = Number(config.stewardNotifyPerHour);
    const clamped = Number.isFinite(n) ? Math.min(60, Math.max(1, Math.round(n))) : 6;
    if (clamped !== config.stewardNotifyPerHour) { config.stewardNotifyPerHour = clamped; changed = true; }
  }
  // 第 116 波 116a(27 号文 §11.3):判定「一次到访」结束的静默分钟数,clamp [5,1440],非法回默认 60。
  {
    const n = Number(config.stewardVisitIdleMinutes);
    const clamped = Number.isFinite(n) ? Math.min(1440, Math.max(5, Math.round(n))) : 60;
    if (clamped !== config.stewardVisitIdleMinutes) { config.stewardVisitIdleMinutes = clamped; changed = true; }
  }
  // 第 123 波 M2(37 号文 §3.5):安静卡「稍后」的推迟分钟数,clamp [1,1440],非法回默认 30。
  {
    const n = Number(config.quietCardSnoozeMinutes);
    const clamped = Number.isFinite(n) ? Math.min(1440, Math.max(1, Math.round(n))) : 30;
    if (clamped !== config.quietCardSnoozeMinutes) { config.quietCardSnoozeMinutes = clamped; changed = true; }
  }
  // 第 116 波 116a(27 号文 §11.3):管家会话历史保留策略,枚举 visit|24h|forever,非法回默认。
  // 136:默认 visit → 24h,兜底同步改(两处必须同一个值,否则缺省与填垃圾落到不同策略)。
  {
    const oldDefault = opts.inferExplicit !== false && config.stewardConversationRetention === '24h' && !rawExplicit.has('stewardConversationRetention');
    const norm = oldDefault ? 'forever' : ['visit', '24h', 'forever'].includes(config.stewardConversationRetention) ? config.stewardConversationRetention : 'forever';
    if (norm !== config.stewardConversationRetention) { config.stewardConversationRetention = norm; changed = true; }
  }
  // 136(用户 2026-09-23「言行不够拟人」):管家人设两个字符串键 —— trim + 上限截断(名字 20 字 /
  // 口吻 200 字),与 stewardModel 同一口径(非字符串先 String(),未知类型不留原值)。
  {
    const name = String(config.stewardPersonaName || '').trim().slice(0, 20);
    if (name !== config.stewardPersonaName) { config.stewardPersonaName = name; changed = true; }
    const style = String(config.stewardPersonaStyle || '').trim().slice(0, 200);
    if (style !== config.stewardPersonaStyle) { config.stewardPersonaStyle = style; changed = true; }
  }
  // 第 116 波 116h(27 号文 §3.1 116h 行 / §8.10):线程间仲裁的两个全局闸。夹取口径与上面 116a 的
  // 各键一致(非有限数回该键自身默认;取整)。
  {
    if (typeof config.stewardWorkspaceParallelV1 !== 'boolean') { config.stewardWorkspaceParallelV1 = false; changed = true; }
    const n = Number(config.stewardMaxParallelThreads);
    const clamped = Number.isFinite(n) ? Math.min(32, Math.max(1, Math.round(n))) : 5;
    if (clamped !== config.stewardMaxParallelThreads) { config.stewardMaxParallelThreads = clamped; changed = true; }
  }
  {
    const n = Number(config.stewardGlobalMaxTurnsPerHour);
    const clamped = Number.isFinite(n) ? Math.min(2000, Math.max(1, Math.round(n))) : 120;
    if (clamped !== config.stewardGlobalMaxTurnsPerHour) { config.stewardGlobalMaxTurnsPerHour = clamped; changed = true; }
  }
  // 第 123 波 M1:调度器总开关。与 stewardThreadBriefV1 同方向的严格布尔(!== false)——
  // 它默认【开】,只有显式写 false 才算关;别的垃圾值一律归一成 true,这样手改坏了配置文件
  // 不会静默丢掉一个默认开的能力。(stewardEnabledV1 那条是 === true 方向,两者刻意不同,见各自注释。)
  {
    const b = config.schedulerEnabledV1 !== false;
    if (b !== config.schedulerEnabledV1) { config.schedulerEnabledV1 = b; changed = true; }
  }
  // 第 123 波 M1 §3.2:无人值守 ask 的等待窗口(分钟),clamp [1,240],非法回默认 30。
  // 区间上下界与默认值的单一事实源是 06j 的 SCHEDULER_LIMITS —— 但 06j 拼在 01 【之后】,
  // 这里引用它会是一条前向边,所以这三个数在这里写成字面量,并由 unit/scheduler-core.test.js
  // 与 scheduler-api.e2e.js 两头对账(任何一边改了数,另一边当场红)。
  {
    const n = Number(config.schedulerAskWaitMinutes);
    const clamped = Number.isFinite(n) ? Math.min(240, Math.max(1, Math.round(n))) : 30;
    if (clamped !== config.schedulerAskWaitMinutes) { config.schedulerAskWaitMinutes = clamped; changed = true; }
  }
  // v1.4.4: agentWorkflowMaxNodes — persisted Agent 工作流 DAG node-count ceiling (see defaultConfig())。第23波上限 32→64。
  {
    const am = Number(config.agentWorkflowMaxNodes);
    const clamped = Number.isFinite(am) ? Math.min(AGENT_LIMITS.nodes, Math.max(1, Math.round(am))) : AGENT_LIMITS.defaultNodes;
    if (clamped !== config.agentWorkflowMaxNodes) { config.agentWorkflowMaxNodes = clamped; changed = true; }
  }
  {
    // 团队模式 v2 (A2): 清洗任务池策略与 auto cap。
    const pp = String(config.agentTaskPoolPolicy || '').trim();
    const normPp = ['manual', 'auto-capped', 'off'].includes(pp) ? pp : 'manual';
    if (normPp !== config.agentTaskPoolPolicy) { config.agentTaskPoolPolicy = normPp; changed = true; }
    const cap = Number(config.agentTaskPoolAutoCap);
    const capN = Number.isFinite(cap) ? Math.min(AGENT_LIMITS.proposals, Math.max(0, Math.round(cap))) : 3;
    if (capN !== config.agentTaskPoolAutoCap) { config.agentTaskPoolAutoCap = capN; changed = true; }
  }
  {
    const rawRoles = Array.isArray(config.agentRoleOverrides) ? config.agentRoleOverrides : [];
    const seen = new Set(), clean = [];
    for (const rawRole of rawRoles) {
      const role = normalizeAgentRole(rawRole, { source: 'global' });
      if (!role || seen.has(role.id)) continue;
      seen.add(role.id); clean.push(role);
    }
    if (JSON.stringify(clean) !== JSON.stringify(config.agentRoleOverrides)) { config.agentRoleOverrides = clean; changed = true; }
    else config.agentRoleOverrides = clean;
  }
  // v0.9-S9 (D6): searchBackend — {type,baseUrl,apiKey}. Cleanse type to the enum (unknown → 'none'), and
  // baseUrl/apiKey to length-capped strings. An unknown/absent value falls back to a disabled backend so a
  // corrupt config can never leave web_search pointing at garbage. apiKey is masked on the way OUT (see
  // maskSecrets) and unmasked on SAVE (unmaskSecrets), same as providers[].apiKey.
  {
    const raw0 = (config.searchBackend && typeof config.searchBackend === 'object' && !Array.isArray(config.searchBackend)) ? config.searchBackend : {};
    // v1.0-S6 (A): +tavily +bocha. v1.1-W1a (T3): +builtin. New枚举 values are OPTIONAL/缺省安全 — an
    // absent/unknown type still falls back to 'builtin' (the zero-config default), so configSchema stays 7.
    let type = ['none', 'builtin', 'searxng', 'bing', 'brave', 'tavily', 'bocha', 'deepseek', 'custom'].includes(raw0.type) ? raw0.type : 'builtin';
    // v1.1-W1a (T3): MIGRATE存量 'none' → 'builtin'. Rationale: 'none' was the *historical default* (nobody
    // ever actively chose "disable search" — the old default just left web_search off). Folding it to the new
    // zero-config backend turns search ON for every upgraded install, matching the 开箱即用 decision.
    // 审计 P2 (修 v1.1-W1a 的过度折叠): 旧版【无条件】折叠 'none'→'builtin' → UI 新增的「不启用」选项永不生效(每次
    // load 又被折回 builtin),对气隙产品是「联网关不掉」的合规缺陷。改为【一次性】迁移:仅当从未迁移过
    // (searchBackendMigrated 缺失,即老配置/新装首读)才折叠;置位后用户显式选择的 'none' 正常持久化。只折 'none',
    // 其它 backend 从不改动。迁移标记随 readConfig 首次即写回磁盘,并经 POST /api/config 的 {...current,...body}
    // 合并稳定存活(current 恒含 true),故保存往返不会重新折叠。
    if (raw0.type === 'none' && config.searchBackendMigrated !== true) { type = 'builtin'; }
    if (config.searchBackendMigrated !== true) { config.searchBackendMigrated = true; changed = true; }
    const sb = {
      type,
      // 107-S2 最后一道闸(同 sanitizeProvider):掩码永不落盘。
      baseUrl: typeof raw0.baseUrl === 'string' ? configUrlOrCleared(raw0.baseUrl.trim().slice(0, 1000)) : '',
      apiKey: typeof raw0.apiKey === 'string' ? configSecretValueOrCleared(raw0.apiKey.slice(0, 2048)) : '',
      // 配置的 API-key 后端失败时是否回退到公网内置搜索(会外发查询词)。缺省 = 关;只在为 true 时落盘,老配置字节不变。
      ...(raw0.fallbackToBuiltin === true ? { fallbackToBuiltin: true } : {}),
    };
    if (JSON.stringify(sb) !== JSON.stringify(config.searchBackend)) { config.searchBackend = sb; changed = true; }
    else config.searchBackend = sb;
  }
  config.configSchema = CONFIG_SCHEMA;
  config.version = VERSION;
  // v1.4.3: sanitize new config fields
  if (typeof config.appendSystemPrompt !== 'string') { config.appendSystemPrompt = ''; changed = true; }
  else if (config.appendSystemPrompt.length > 8000) { config.appendSystemPrompt = config.appendSystemPrompt.slice(0, 8000); changed = true; }
  if (!Array.isArray(config.additionalDirectories) || config.additionalDirectories.some(a => typeof a !== 'string')) {
    config.additionalDirectories = Array.isArray(config.additionalDirectories) ? config.additionalDirectories.filter(a => typeof a === 'string') : [];
    changed = true;
  }
  // 128a:显式键集合与落盘投影。读盘语义下,raw 里出现、归一化后不等于当前默认的已知键 = 显式
  // (手改 config.json、旧版本写下的整份配置)。等于默认又不在集合里的键不落盘 —— 而且第一次读就清掉,
  // 否则下次默认一变,它们会被这条规则误认成「手改」、又冻住。
  // 旧格式(schema < 当前,含全新安装与降级往返)那一次读要看【全部】键,不只看 raw 里出现过的:上面那些
  // CONFIG_MIGRATIONS 里的一次性迁移会给 raw 里【没有】的键造出值(例如 to:10 从 defaultWorkspace 给工作区表
  // 播种),而 schema 一抬到当前,它们再也不会跑 —— 这一次不落盘,造出来的值就永远丢了(128a 第一轮全量逮到:
  // 工作区表被清空,管家开线程一律 invalid_request)。当前格式的文件只看 raw 里的键(手改)。
  const explicit = new Set(rawExplicit);
  if (opts.inferExplicit !== false) {
    const migrationRead = incomingConfigSchema < CONFIG_SCHEMA;
    const candidates = migrationRead ? Object.keys(config) : (raw && typeof raw === 'object' ? Object.keys(raw) : []);
    for (const key of candidates) {
      if (CONFIG_BOOKKEEPING_KEYS.includes(key) || !Object.prototype.hasOwnProperty.call(base, key)) continue;
      if (!configValueEquals(configComparableValue(config, key), base[key])) explicit.add(key);
    }
  }
  finalizeConfigExplicitKeys(config, explicit);
  const persisted = persistableConfig(config, base);
  // 是否写盘 = 投影与盘上内容是否不同(不再看归一化途中的内部标记):派生值(比如没设工作区时 defaultWorkspace
  // 取家目录)每次读都重算、但不在投影里,不会造成每读必写。
  changed = !raw || typeof raw !== 'object' || !configValueEquals(persisted, raw);
  return { config, changed, persisted };
}

// 110-2b: 运行时开关判定函数抽至 01c-runtime-flags.js。

// 本进程落进 sessions 目录【本层】的原子写次数(会话头、会话索引、搜索索引……)。13e 投影索引据此区分
// 「目录 mtime 变了是自己写的」还是外部改动(外部改动当次做全量比对,自己写的只比名单)。写前、写后各记一次:
// 临时文件落下与 rename 各改一次目录 mtime,两次之间来的读也得认得出是自己。
let sessionsDirOwnWriteSeq = 0;
function noteSessionsDirOwnWrite(file) {
  if (paths && paths.sessions && path.dirname(String(file || '')) === paths.sessions) sessionsDirOwnWriteSeq += 1;
}

// ============================================================================
// 第25波 25.1(AUTONOMY-PLAN §4):原子 JSON 写【统一入口】。此前四种手写变体各缺一角——
// saveSession/writeConfigAtomic 无 rename 重试、saveAgentRun 的 tmp 名无随机、journalWriteIndex/
// saveUserPlaybook 用固定 '.tmp' 名——全部收编到这里,一处修对处处对:
//   ① 唯一 tmp 名(pid+随机):固定名下两个并发写者写同一临时文件、交错字节 → rename 出损坏 JSON;
//   ② rename 瞬时锁重试:Windows 上并发读者/杀软/备份持目标句柄致 EPERM/EBUSY/EACCES/EEXIST,毫秒级即释,
//      重试 8 次(15→155ms 退避)——saveAgentRun 实战验证过的参数,推广到所有 JSON 落盘;
//   ③ 最终失败必 unlink tmp:唯一名没有"下次覆写自愈"路径,不清会无界累积孤儿;
//   ④ value 传字符串视为已序列化(saveSession 需要同步快照语义:序列化与索引快照同一 tick)。
//   ⑤ opts.mode(安全走查 S11):新建临时文件时的权限位(POSIX 生效,Windows 忽略)。rename 之后目标就是这个权限,
//      所以密钥文件(config.json / runtime.json)传 0o600,只有属主可读写;不传保持原样(进程 umask,通常 0644)。
async function atomicWriteJson(finalPath, value, opts = {}) {
  // typeof 守卫:本函数体会被 autonomy-durability 单独抽取执行(那里没有这个钩子)。
  const noteOwn = typeof noteSessionsDirOwnWrite === 'function' ? noteSessionsDirOwnWrite : () => {};
  noteOwn(finalPath);
  try {
    let payload;
    if (opts.stream === true) {
      // Opt-in encrypted large-record writers pass a replayable factory. writeFile consumes it once;
      // rename retries reuse the completed temp file and never rerun the encoder or other side effects.
      if (typeof value !== 'function') throw new TypeError('stream writer requires an iterable factory');
      payload = value();
      if (!payload || typeof payload[Symbol.asyncIterator] !== 'function') throw new TypeError('stream factory requires an async iterable');
    } else payload = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    const tmpPath = finalPath + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
    // 对抗轮修(第25波): writeFile 自身失败(ENOSPC 典型——目录项已建、写入失败)同样必须清 tmp,否则
    // 节流重试每 1.5s 造一个新孤儿(唯一名无覆写自愈路径)。不变量③对 write 与 rename 两个失败点都成立。
    const durableFile = opts.syncBeforeRename === true ? await fsp.open(tmpPath, 'wx', opts.mode) : null;
    try {
      if (durableFile) {
        try {
          await durableFile.writeFile(payload, 'utf8');
          await durableFile.sync();
        } finally { await durableFile.close(); }
      } else await fsp.writeFile(tmpPath, payload, Number.isInteger(opts.mode) ? { encoding: 'utf8', mode: opts.mode } : 'utf8');
    }
    catch (e) {
      if (durableFile || opts.stream === true) { try { await fsp.unlink(tmpPath); } catch { /* best effort */ } }
      else fsp.unlink(tmpPath).catch(() => {});
      throw e;
    }
    const retries = Number.isFinite(opts.retries) ? opts.retries : 8;
    for (let attempt = 0; ; attempt++) {
      try { await fsp.rename(tmpPath, finalPath); return; }
      catch (e) {
        const transient = e && (e.code === 'EPERM' || e.code === 'EBUSY' || e.code === 'EACCES' || e.code === 'EEXIST');
        if (transient && attempt < retries) { await new Promise(r => setTimeout(r, 15 + attempt * 20)); continue; }
        try { await fsp.unlink(tmpPath); } catch { /* best-effort tmp cleanup */ }
        throw e;
      }
    }
  } finally { noteOwn(finalPath); }
}

// 117q-B6(30 号文 P2-10):「读文件末尾 N 字节」原语【统一入口】。此前四处独立手写同一套动作
// (stat 拿 size -> 算尾窗起点 -> open -> 分配 buffer -> read -> finally 关 fd):02-session-store.js 的
// repairMissionChangeTornTail/repairInterventionTornTail 两处【不检查 bytesRead】——直接对整段已分配
// buffer 取最后一字节 / lastIndexOf,若 fd.read 实际读到的字节数少于请求量(stat 与 read 之间文件被
// 截短等罕见竞态),就会对 buffer 里未被写入的那一截(未初始化或陈旧内存)算截断点——而这个截断点
// 会被直接拿去 fsp.truncate()。算错就是真的截错数据。08-agent-runs.js/13g-steward.js 的两处已经在
// 检查 bytesRead,行为不变,只是把手写的 open/alloc/read/close 换成本函数。
// 返回 { buf, bytesRead, size }：size < 0 表示文件不存在(或 stat 失败,与原四处"stat 出错即当无文件"
// 同口径)；buf.length === 请求要读的字节数(= min(maxBytes, size) 且已 clamp 到 >=0),但【只有
// buf[0..bytesRead) 是本次 read 实际写入的有效数据】——调用方必须按 bytesRead 定界(取最后一个有效
// 字节要用 buf[bytesRead-1],扫 \n 要把 lastIndexOf 的搜索起点钉在 bytesRead-1),不能假设 bytesRead
// === buf.length。空文件(size===0)与「尾窗一字节都不用读」的退化情形直接返回 bytesRead:0,不开 fd。
async function readFileTail(file, maxBytes) {
  let size = -1;
  try { size = (await fsp.stat(file)).size; } catch { return { buf: Buffer.alloc(0), bytesRead: 0, size: -1 }; }
  const max = Math.max(0, Math.floor(Number(maxBytes) || 0));
  const start = Math.max(0, size - max);
  const want = size - start;
  if (!want) return { buf: Buffer.alloc(0), bytesRead: 0, size };
  let fh = null;
  try {
    fh = await fsp.open(file, 'r');
    const buf = Buffer.alloc(want);
    const { bytesRead } = await fh.read(buf, 0, want, start);
    return { buf, bytesRead, size };
  } finally { if (fh) await fh.close().catch(() => {}); }
}

// 13i/13s/13j 明文日志共用的 legacyRead：小文件整读，大文件只读尾窗；不存在或读错一律回空。
async function readPlainTail(file, fullBytes, tailBytes) {
  let size = -1;
  try { size = (await fsp.stat(file)).size; } catch { return { text: '', droppedHead: false }; }
  if (size <= fullBytes) {
    try { return { text: await fsp.readFile(file, 'utf8'), droppedHead: false }; } catch { return { text: '', droppedHead: false }; }
  }
  let fh = null;
  try {
    fh = await fsp.open(file, 'r');
    const buf = Buffer.alloc(tailBytes);
    const { bytesRead } = await fh.read(buf, 0, tailBytes, size - tailBytes);
    return { text: buf.toString('utf8', 0, bytesRead), droppedHead: true };
  } catch { return { text: '', droppedHead: false }; }
  finally { if (fh) await fh.close().catch(() => {}); }
}

// 3.3「读 → 改 → 写回」的共同规则:【读失败是错误,绝不当成空】。修前十几处把「这一刻读不了」当成「里面什么都没有」,
// 接着把新的一条写回去:原来的内容没了,还回 ok:true。现在只有三种结果:
//   · 没有这个文件(或是空文件)→ undefined,调用方从空的开始;
//   · 这一刻读不了(别的程序开着它)→ 等一小会儿再读几次,还不行就抛 storage.read_failed:这次不保存,原来的一个字节都没动;
//   · 读得到但内容坏了 → 程序自己的文件先原样另存一份 .corrupt 再从空的开始;用户自己写的文件(damaged:'refuse')抛
//     storage.file_damaged,请他先改好 —— 多一个逗号就丢掉其余全部内容,另存一份也太重了。
// 只给人看的读取(列表、面板)不归这条管:读不到时照旧显示成空,因为它不会写回去。
// read:正文怎么读,缺省直接读文件;走存储适配器的传它自己的 read。work_data_* 是存储层自己的错误,原样往上抛。
const STORAGE_READ_TRANSIENT = new Set(['EBUSY', 'EPERM', 'EACCES', 'EMFILE', 'ENFILE', 'EAGAIN']);
const STORAGE_FAILURES = Object.freeze({
  'storage.read_failed': [503, name => `现在读不了 ${name}，可能有别的程序正开着它。这一步没有完成，这个文件也没有改动；请过一会儿再试。`],
  'storage.file_damaged': [409, name => `${name} 里有写错的地方，读不懂。为了不盖掉里面原有的内容，没有保存；请先改好这个文件，再保存一次。`],
  'storage.delete_failed': [409, name => `删不掉 ${name}，可能有别的程序正开着它。请先关掉那个程序，再删一次。`],
});
function storageFailure(code, file, cause) {
  const name = path.basename(String(file || '')), [statusCode, text] = STORAGE_FAILURES[code];
  return Object.assign(new Error(text(name)), { code, apiCode: code, apiParams: { file: name }, statusCode, cause });
}
const isStorageFailure = error => String((error && error.code) || '').startsWith('storage.');
async function readForUpdate(file, read = () => fsp.readFile(file, 'utf8')) {
  for (let attempt = 0; ; attempt++) {
    try { return await read(); }
    catch (error) {
      const code = String((error && error.code) || '');
      if (code === 'ENOENT') return undefined;
      if (code.startsWith('work_data') || isStorageFailure(error)) throw error;
      if (!STORAGE_READ_TRANSIENT.has(code) || attempt >= 4) throw storageFailure('storage.read_failed', file, error);
      await new Promise(resolve => setTimeout(resolve, 20 + attempt * 40));
    }
  }
}
// 坏文件原样另存一份。早先存过的那份不盖掉:内容一样就用它,不一样就另起一个名字(后面的数字由内容算出来,同一份坏内容读多少次都只有一份)。
// 存不下来就抛 —— 没有留底不许覆盖。
async function keepDamagedCopy(file) {
  const temp = file + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  try {
    const bytes = await fsp.readFile(file), same = name => fsp.readFile(name).then(kept => kept.equals(bytes), error => { if (error.code === 'ENOENT') return null; throw error; });
    let copy = file + '.corrupt', there = await same(copy);
    if (there === false) { copy += '-' + parseInt(crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12), 16); there = await same(copy); }
    if (there) return copy;
    await fsp.writeFile(temp, bytes, { flag: 'wx' });
    for (let attempt = 0; ; attempt++) { try { await fsp.rename(temp, copy); break; } catch (error) { if (!STORAGE_READ_TRANSIENT.has(error.code) || attempt >= 6) throw error; await new Promise(resolve => setTimeout(resolve, 20 + attempt * 40)); } }   // 刚写下的文件常被杀毒软件拿住一下
    return copy;
  } catch (error) {
    await fsp.unlink(temp).catch(() => {});
    throw storageFailure('storage.read_failed', file, error);
  }
}
// 这份内容要彻底删掉时(删会话),它的坏副本一起删。
async function dropDamagedCopies(file) {
  const base = path.basename(file) + '.corrupt';
  for (const name of await fsp.readdir(path.dirname(file)).catch(() => [])) if (name.startsWith(base)) await fsp.unlink(path.join(path.dirname(file), name)).catch(() => {});
}
async function readJsonForUpdate(file, valid, { read, damaged = 'copy' } = {}) {
  const body = await readForUpdate(file, read);
  if (body === undefined || !String(body).trim()) return undefined;
  const value = safeJsonParse(String(body), null);
  if (value !== null && valid(value)) return value;
  if (damaged === 'refuse') throw storageFailure('storage.file_damaged', file);
  await keepDamagedCopy(file);
  return undefined;
}

// ── 103c: composable lifecycle for small durable JSON state ──────────────────
// This is deliberately narrower than a database abstraction. NDJSON append logs, session v2 bodies,
// exit-time synchronous snapshots and externally-owned files keep their dedicated protocols. The helper
// below only centralizes the lifecycle that small workbench-owned JSON stores were independently rebuilding:
// schema admission, sanitization, corruption quarantine, bounded collections, serialized atomic writes and
// an explicit process cache/invalidation contract.
// 架构还债批 2 B3:新写的小 JSON 存储一律用它(不再各自手写 read/parse/schema/隔离/原子写那一套)。两个可选项
// 让「坏了就当空」一族的存量存储能逐字节不变地迁进来:
//   quarantine: false —— 坏文件/读不动/错 schema 静默回落默认值,原文件留在原处、不复制成 .corrupt(onCorrupt 仍照常调,corruptPath 为空串);
//   read()           —— readSync 的异步版(fsp.readFile),同一套 prepare/回落/缓存规则,给本来就在 async 路径上的存储用。
const DurableJsonStore = ((fsModule, fspModule, pathModule, atomicWriteFn) => {
  function cloneJson(value) {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value));
  }

  function storeError(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }

  function resolvePath(root, dottedPath) {
    let value = root;
    for (const key of String(dottedPath || '').split('.').filter(Boolean)) {
      if (!value || typeof value !== 'object') return null;
      value = value[key];
    }
    return value;
  }

  function applyCapacity(value, rules) {
    for (const rule of Array.isArray(rules) ? rules : []) {
      const target = resolvePath(value, rule && rule.path);
      const max = Math.max(0, Math.floor(Number(rule && rule.max) || 0));
      if (!target || !max) continue;
      if (Array.isArray(target) && target.length > max) target.splice(0, target.length - max);
      else if (typeof target === 'object') {
        const keys = Object.keys(target);
        for (const key of keys.slice(0, Math.max(0, keys.length - max))) delete target[key];
      }
    }
    return value;
  }

  function create(options = {}) {
    if (!options.file) throw new TypeError('durable JSON store requires file');
    const id = String(options.id || 'durable-json');
    const schemaKey = String(options.schemaKey || 'schema');
    const schemaVersion = Number.isFinite(options.schemaVersion) ? options.schemaVersion : null;
    const cacheEnabled = options.cache !== false;
    const quarantineEnabled = options.quarantine !== false;
    let cached = null;
    let hasCache = false;
    let writeChain = Promise.resolve();

    const filePath = () => String(typeof options.file === 'function' ? options.file() : options.file);
    const fallback = () => cloneJson(typeof options.defaultValue === 'function' ? options.defaultValue() : options.defaultValue);

    function prepare(raw, forWrite) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw storeError('EDURABLE_SHAPE', id + ': root must be an object');
      }
      const actualSchema = raw[schemaKey];
      if (schemaVersion !== null && actualSchema !== schemaVersion && (options.strictRead === true || actualSchema !== undefined)) {
        throw storeError('EDURABLE_SCHEMA', id + ': unsupported ' + schemaKey + ' ' + String(actualSchema));
      }
      let value = cloneJson(raw);
      if (typeof options.sanitize === 'function') value = options.sanitize(value);
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw storeError('EDURABLE_SANITIZE', id + ': sanitizer returned a non-object');
      }
      if (schemaVersion !== null) value[schemaKey] = schemaVersion;
      applyCapacity(value, options.capacity);
      if (typeof options.validate === 'function' && options.validate(value) !== true) {
        throw storeError('EDURABLE_VALIDATE', id + ': validation failed');
      }
      return value;
    }

    function freshDefault() {
      const value = fallback();
      return prepare(value && typeof value === 'object' ? value : {}, false);
    }

    function quarantine(error) {
      const file = filePath();
      const corruptPath = quarantineEnabled ? file + '.corrupt' : ''; // '' = quarantine:false, nothing was copied
      if (quarantineEnabled) { try { fsModule.copyFileSync(file, corruptPath); } catch { /* best effort: original remains untouched */ } }
      if (typeof options.onCorrupt === 'function') {
        try { options.onCorrupt(error, { id, file, corruptPath }); } catch { /* diagnostics never block recovery */ }
      }
    }

    function readSync() {
      if (cacheEnabled && hasCache) return cached;
      let value;
      try {
        value = prepare(JSON.parse(fsModule.readFileSync(filePath(), 'utf8')), false);
      } catch (error) {
        if (options.strictRead === true && error?.code !== 'ENOENT') throw error;
        if (!readErrorIsSettled(error)) return freshDefault();   // hunt2-P8:瞬时读失败不隔离、不进缓存
        value = recover(error);
      }
      if (cacheEnabled) { cached = value; hasCache = true; }
      return value;
    }

    // hunt2-P8:什么样的读失败算「已定论」—— 文件不存在(ENOENT)、内容坏(JSON 语法错)、形状/版本/清洗/校验
    // 不过(EDURABLE_*)。只有这些才隔离 + 用默认值 + 进缓存。EBUSY/EACCES/EMFILE 这类是【这一次】没读到,
    // 不是文件坏了:修前也当损坏处理,拷一份 .corrupt、把默认值钉进进程缓存 —— 此后本进程每次读都拿默认值,
    // 下一次写再把默认值落盘,好好的文件就这么被一次瞬时锁冲掉了。现在只给本次调用一份默认值,下次照常读盘。
    function readErrorIsSettled(error) {
      const code = String((error && error.code) || '');
      return code === 'ENOENT' || code.startsWith('EDURABLE_') || error instanceof SyntaxError;
    }

    function recover(error) {
      if (!(error && error.code === 'ENOENT')) quarantine(error);
      return freshDefault();
    }

    async function read() {
      if (cacheEnabled && hasCache) return cached;
      let value;
      try {
        value = prepare(JSON.parse(await fspModule.readFile(filePath(), 'utf8')), false);
      } catch (error) {
        if (options.strictRead === true && error?.code !== 'ENOENT') throw error;
        if (!readErrorIsSettled(error)) return freshDefault();   // hunt2-P8:同 readSync
        value = recover(error);
      }
      if (cacheEnabled) {
        // A write that was enqueued while this read awaited the disk already advanced the cache: keep the newer value.
        if (hasCache) return cached;
        cached = value; hasCache = true;
      }
      return value;
    }

    function write(value) {
      let snapshot;
      try { snapshot = prepare(value, true); }
      catch (error) { return Promise.reject(error); }
      // Advance the write-through cache at enqueue time. Updating it on I/O completion lets an older queued
      // write temporarily replace newer in-memory state while the next atomic write is still awaiting disk.
      if (cacheEnabled) { cached = snapshot; hasCache = true; }
      const pending = writeChain.catch(() => {}).then(async () => {
        const file = filePath();
        await fspModule.mkdir(pathModule.dirname(file), { recursive: true });
        await atomicWriteFn(file, snapshot);
        return snapshot;
      });
      writeChain = pending;
      if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.track) WorkDataMaintenanceHooks.track(pending, id);
      return pending;
    }

    function invalidate() {
      cached = null;
      hasCache = false;
    }

    return { id, readSync, read, write, invalidate, filePath };
  }

  return { create, applyCapacity };
})(fs, fsp, path, atomicWriteJson);


// v1.4.1 (audit #4): config.json 原子写 —— 此前用裸 fsp.writeFile,崩溃/断电中途会留下截断文件,下次读
// safeJsonParse→null → normalizeConfig 把【整份用户配置静默重置为默认】(密钥/服务商/工作区全丢)。
// 第25波 25.1: 写体收编进 atomicWriteJson;对抗轮修: 全局写链串行化并发 config 写(同 saveSession 理由——
// 重试窗口下旧载荷不得迟到覆写新载荷)。
let configWriteChain = Promise.resolve();
let configReadGeneration = 0;
function configReadFence() {
  const generation = configReadGeneration;
  const stamp = () => { try { const st = fs.statSync(paths.config, { bigint: true }); return [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(':'); } catch (error) { if (error.code === 'ENOENT') return 'missing'; throw error; } };
  const captured = stamp();
  return () => { if (generation !== configReadGeneration || stamp() !== captured) throw Object.assign(new Error('thread_relay.permission_changed'), { code: 'thread_relay.permission_changed', statusCode: 409 }); };
}
function invalidateConfigReads() { configReadGeneration++; configReadCache = null; }
// Serialize desktop and CLI vault writers. Windows releases the pipe on process exit.
async function withCredentialWriteLock(work) {
  if (process.platform !== 'win32') return work();
  const root = (await fsp.realpath(paths.data)).toLowerCase();
  const name = '\\\\.\\pipe\\ruyi-credential-write-' + crypto.createHash('sha256').update(root).digest('hex');
  const deadline = Date.now() + 20000;
  for (;;) {
    const lock = require('node:net').createServer(socket => socket.destroy());
    try { await new Promise((resolve, reject) => { lock.once('error', reject); lock.listen(name, resolve); }); }
    catch (error) {
      if (error.code !== 'EADDRINUSE' || Date.now() >= deadline) throw error;
      await new Promise(resolve => setTimeout(resolve, 50));
      continue;
    }
    try { return await work(); } finally { await new Promise(resolve => lock.close(resolve)); }
  }
}
async function writeConfigAtomic(data, options = {}) {
  if (typeof WorkDataRootHooks !== 'undefined' && WorkDataRootHooks.guarded?.()) {
    const raw = safeJsonParse(data, null);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Object.assign(new Error('work_data_root.config_invalid'), { code: 'work_data_root.config_invalid' });
    data = JSON.stringify({ ...raw, workDataEncryptionV1: WorkDataRootHooks.mode(raw.workDataEncryptionV1) }, null, 2);
  }
  // Only read-derived migration/recovery writes may be superseded. Ordinary
  // writes retain their existing ordered persistence and never silently disappear.
  const conditionalRead = options.expectedReadGeneration !== undefined;
  if (conditionalRead && options.expectedReadGeneration !== configReadGeneration) return { saved: false };
  invalidateConfigReads();
  const generation = configReadGeneration;
  const superseded = () => conditionalRead && generation !== configReadGeneration;
  const save = async () => {
    if (superseded()) return { saved: false };
    // 81-P1: encrypt a serialized persistence copy; never pass runtime plaintext to the disk writer.
    if (typeof PrivacyCore !== 'undefined' && PrivacyCore.configHooks.protectConfig) {
      let previousText = null;
      try { previousText = await fsp.readFile(paths.config, 'utf8'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (options.expectedCredentialSource !== undefined && previousText !== options.expectedCredentialSource) {
        return { saved: false };
      }
      const previous = safeJsonParse(previousText, null);
      if (options.credentialBefore) {
        const encrypted = previous && (previous.credentialRefsV1 || previous.credentialEncryptionV1 === true);
        const live = encrypted && await PrivacyCore.configHooks.hydrateConfig(previous);
        // A warm reader can repair malformed JSON from its last good snapshot.
        // Bind that exception to the exact corrupt file and vault observed during this read.
        const repair = !previous && options.credentialRepairStamp && (await configFileStamp())?.key === options.credentialRepairStamp;
        if (!repair && (!live || !PrivacyCore.configHooks.sameCredentialSlots(normalizeConfig(live.raw).config, options.credentialBefore))) {
          throw Object.assign(new Error('credential_vault.config_changed'), { code: 'credential_vault.config_changed', statusCode: 409 });
        }
      }
      const alreadyPlaintext = previous && typeof previous === 'object' && !Array.isArray(previous) && !previous.credentialRefsV1 && previous.credentialEncryptionV1 !== true;
      data = await PrivacyCore.configHooks.protectConfig(data, { allowPlaintext: options.credentialEncryptionDisable === true || !!alreadyPlaintext });
    }
    // Validate historical backups before rotating .prev. A collision in a .bak file
    // must not destroy the last known good recovery point on a failed upgrade.
    let migratedBackups = false;
    // 2026-09-06 对抗审查 P2-1：覆盖前把即将被替换的那份原样留成 config.json.prev（只留最近一份）。
    // 这是 readConfig 在文件丢失/写坏时的第一恢复源；首次写入或旧文件不可读时跳过，失败不阻塞。
    // hunt2-P7:只在当前那份【读得出、是 JSON 对象】时才刷新 .prev。修前无条件拷:config.json 被写坏时
    // readConfig 从 .prev 恢复、随即经本函数落盘 —— 第一步就把坏文件拷到 .prev 上,唯一的好备份被坏文件盖掉。
    try {
      const current = safeJsonParse(await fsp.readFile(paths.config, 'utf8'), null);   // safeJsonParse 认带 BOM 的文件(与 readConfig 同口径)
      if (current && typeof current === 'object' && !Array.isArray(current)) {
        if (typeof PrivacyCore !== 'undefined' && PrivacyCore.configHooks.protectBackup) {
          const backup = await PrivacyCore.configHooks.protectBackup(JSON.stringify(current), data);
          if (PrivacyCore.configHooks.migrateBackups) {
            await PrivacyCore.configHooks.migrateBackups(data, { replacingPrevious: true });
            migratedBackups = true;
          }
          if (superseded()) return { saved: false };
          await atomicWriteJson(`${paths.config}.prev`, backup, { mode: 0o600 });
        } else await fsp.copyFile(paths.config, `${paths.config}.prev`);
        // 安全走查 S11:.prev 是 readConfig 的第一恢复源,里面是真 apiKey,不能脱敏;只收紧权限。copyFile 带的是【旧】config.json 的权限位
        // (升级前落的盘是 0644),所以复制完显式再收一次;Windows 上 chmod 只动只读位,无害。
        await fsp.chmod(`${paths.config}.prev`, 0o600).catch(() => {});
      }
    } catch (error) {
      if (String(error?.code || '').startsWith('credential_vault.')) throw error;
      if (error?.code !== 'ENOENT' && safeJsonParse(data, null)?.credentialRefsV1) throw Object.assign(new Error('credential_vault.backup_unavailable'), { code: 'credential_vault.backup_unavailable' });
    }
    if (superseded()) return { saved: false };
    if (!migratedBackups && typeof PrivacyCore !== 'undefined' && PrivacyCore.configHooks.migrateBackups) await PrivacyCore.configHooks.migrateBackups(data);
    if (superseded()) return { saved: false };
    await atomicWriteJson(paths.config, data, { mode: 0o600 });   // 安全走查 S11:密钥落盘文件只给属主读写
    return { saved: true };
  };
  const nextConfig = safeJsonParse(data, null);
  const encrypted = options.credentialBefore || nextConfig?.credentialEncryptionV1 === true || nextConfig?.credentialRefsV1;
  const thisWrite = configWriteChain.catch(() => {}).then(() => encrypted ? withCredentialWriteLock(save) : save());
  configWriteChain = thisWrite;
  try { return await thisWrite; }
  finally { configReadCache = null; }   // 写在飞的这段时间里别的读者可能按旧戳填过缓存:落盘之后再清一次
}
async function readConfigPrev() {
  try {
    const parsed = safeJsonParse(await fsp.readFile(`${paths.config}.prev`, 'utf8'), null);
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : null;
  } catch { return null; }
}
// 2026-09-06 对抗审查 P0-2：此前 readConfig 把「任何读失败」都当「全新安装」并立刻把默认配置写回磁盘——
// 杀毒/备份软件短暂锁文件、瞬时 I/O 错误、外部写坏 JSON，任何一次背景 GET /api/status 都能把用户的密钥/
// 服务商/工作区静默冲成默认值。现在：只有 ENOENT（文件确实不存在）且没有 .prev 可恢复时才算全新安装；
// 其它读失败与 JSON 损坏一律不写盘，先用上一次读成功的内存副本，没有就进入【降级】：读到默认值只用于
// 本次请求，writeConfig 在降级期间拒绝落盘（config.read_degraded），直到某次读成功为止。
let configDegraded = false;
let lastGoodConfig = null;
// Do not let a caller holding the mutable last-good object forge a committed choice.
let lastGoodCredentialEncryptionV1 = null;
// 48b(P1) readConfig 内存缓存 -- 经对抗验证【回退】。根因:5 件 e2e(usage-ledger/skills-registry/
// workbench-memory/vision-loop/subagent)直接 fs 写 config.json 切换 provider/配置,依赖 readConfig 每次
// 读盘拾取(usage-ledger:137 注释明述"readConfig is uncached -> picked up");缓存让这些直接写不可见。
// 生产环境 config 变更走 POST /api/config(writeConfig 可失效缓存)故缓存对生产正确,但测试直接写是合法
// 提速捷径,且 mutate 别名隐患(structuredClone 仅治标),perf 收益(小 config + OS 已缓存磁盘读)不抵
// 5 件回归 + 风险。05 方案 P1 留作后续:若重做须先把 e2e 改用 POST /api/config(镜像生产)或加 mtime 失效。
// (后续:已按上面「加 mtime 失效」重做,见下方 configReadCache —— 文件戳失效 + 近期改动不入缓存 + 命中给深拷贝。)
// hunt2-P10:readConfig 全仓 ~135 处调用,修前每一次都 ensureDirs()(14 个 mkdir)。目录只需在每个数据根上
// 建一次:按 paths.data 记一笔,换根(测试 / 迁移)时重建。只省 readConfig 这一处 —— saveSession、writeConfig
// 等写口仍然各自 ensureDirs(),运行中目录被删也能在下一次写时补回来。建目录失败不记,下次再试。
let configDirsEnsuredFor = '';
async function ensureDirsForConfigRead() {
  const root = String(paths.data || '');
  if (root && configDirsEnsuredFor === root) return;
  await ensureDirs();
  configDirsEnsuredFor = root;
}
// readConfig 读缓存(perf):~45 个调用点、85 KB 的配置每次 ~10 ms(parse + normalizeConfig 占大头,读盘本身很快),
// 而配置几乎从不变。【上一版缓存被回退】的原因见上面 48b 那段:e2e 直接写 config.json 拿不到、别名被调用方改脏。
// 这一版把两条根因都堵上,而不是绕开:
//   · 失效靠【文件戳】而不是「只有 writeConfig 才失效」:key = 路径 + size + mtimeNs + ino(+ 家目录,归一化会用到)。
//     e2e 或用户手改 config.json → 戳变 → 下一次读就重读重归一化;进程内写(writeConfigAtomic)前后再显式清一次。
//   · 文件系统时间戳有粗粒度(Windows/FAT 十几 ms 到 2 s),同尺寸的原地改写可能撞戳 —— 所以【刚改过的文件不入缓存】
//     (git 的 racy-timestamp 同款):读的这一刻 mtime 距今不足 CONFIG_CACHE_MIN_AGE_MS 就只读不存。配置在这段窗口里
//     照旧每次重读(与修前逐字节同),窗口过后才开始命中;窗口之后再发生的改写,mtime 必然比戳老的那一刻新,不会撞。
//   · 戳要在读盘【之前】取:取戳与读之间文件被换掉,存下的是「旧戳 + 新内容」,下次戳对不上 → 只会多读一次;反过来取会
//     存成「新戳 + 旧内容」= 陈旧命中。
//   · 归一化的输出里还有【运行时输入】不在文件里:detectClaudePath 的探测结果(60 s 过期后台重探)、
//     resolveClaudeLauncher 的解析结果(Windows 上 claude.cmd → claude.exe)。命中时重取这三样,与填缓存时不一致就当未命中
//     (顺带保住「每次读配置都会碰一下探测记忆、过期则触发后台重探」这个旧副作用)。
//   · 调用方会就地改返回值(mutateConfig 的 mutator 就是),所以缓存里只放一份没人拿过的快照,每次命中给一份深拷贝
//     (structuredClone + 手补 Symbol 键 CONFIG_GIVEN_CLAUDE_PATH,structuredClone 不带 Symbol)。拷贝失败一律当未命中。
//   · 只缓存「干净读」:读盘成功、JSON 合法、不是从 .prev 恢复、归一化没有要回写的迁移(changed=false)。降级/恢复/迁移
//     路径全部照旧走完整流程(它们有写盘或降级状态副作用)。
const CONFIG_CACHE_MIN_AGE_MS = 2500;
let configReadCache = null;   // { key, claudeProbe, snapshot }
const configRepairStamps = new WeakMap();
async function configFileStamp() {
  try {
    const st = await fsp.stat(paths.config, { bigint: true });
    const vaultStamp = typeof PrivacyCore !== 'undefined' && PrivacyCore.configHooks.stateStamp ? await PrivacyCore.configHooks.stateStamp() : '';
    // ctimeNs:任何内容写入都会推它、utimes 改不回去 —— 「同尺寸改写后把 mtime 还原」(cp -p、rsync -t、robocopy /COPY:DAT)也认得出(审查轮)
    return { key: `${paths.config}|${os.homedir()}|${st.size}|${st.mtimeNs}|${st.ctimeNs}|${st.ino}|${vaultStamp}`, mtimeMs: Number(st.mtimeMs), vaultStamp };
  } catch { return null; }
}
function cloneConfigSnapshot(config) {
  const copy = structuredClone(config);
  copy[CONFIG_GIVEN_CLAUDE_PATH] = config[CONFIG_GIVEN_CLAUDE_PATH];
  return copy;
}
function configReadCacheLookup(stamp) {
  const cache = configReadCache;
  if (!cache || !stamp || cache.key !== stamp.key) return null;
  try {
    if (detectClaudePath() !== cache.claudeProbe) return null;
    if (resolveClaudeLauncher(cache.snapshot[CONFIG_GIVEN_CLAUDE_PATH]) !== cache.snapshot.claudePath) return null;
    return cloneConfigSnapshot(cache.snapshot);
  } catch { configReadCache = null; return null; }
}
function configReadCacheStore(stamp, config) {
  configReadCache = null;
  if (!stamp || (Date.now() - stamp.mtimeMs) < CONFIG_CACHE_MIN_AGE_MS) return;   // 刚改过(或时钟在未来):不信戳
  try {
    configReadCache = { key: stamp.key, claudeProbe: detectClaudePath(), snapshot: cloneConfigSnapshot(config) };
  } catch { configReadCache = null; }
}
function configRecoveryCredentialChoice(raw, lastChoice, hasNonemptyVault) {
  if (raw?.credentialRefsV1) return true;
  if (typeof raw?.credentialEncryptionV1 === 'boolean') return raw.credentialEncryptionV1;
  if (typeof lastChoice === 'boolean') return lastChoice;
  return hasNonemptyVault ? true : null;
}
// 150 S17:开机首批 CLI 路径探测(本机实测 0.8–4.7 s)期间,provider 回合的发送前阶段不等它 —— provider 回合用不到 CLI 路径。
// 做法是一个「CLI 路径暂按开机视图」的作用域(10 runSessionTurn 在探测未落定时开、判出走 CLI 引擎或 provider 回合发出第一次
// 模型请求时关;关是改共享令牌,作用域里起跑的后台任务也一并跟着关)。作用域内的 readConfig 不等探测:claudePath / kimiPath
// 先按开机视图(用户手填的路径原样;自动探测的那一格暂为空),其余字段与正常读逐字节相同 —— 回合入口一路上那些只看
// 别的字段的读(记忆库、日志……)都不必逐个改。缓存照常:读缓存键里带着探测结果,
// 探测落定后下一次读自然换新。显式参数优先于作用域:readConfig({ cliPaths: 'wait' }) 在作用域内也照旧等(要按 CLI 路径做
// 决定的那几处,如 02 createSession 的「上一次用的 CLI」);readConfig({ cliPaths: 'provisional' }) 在作用域外也不等。
// 不传参数且不在作用域内(所有既有调用点)= 修前行为:开机期间等首批探测落定。
const cliPathsProvisionalScope = new (require('node:async_hooks').AsyncLocalStorage)();
function runWithProvisionalCliPaths(work) {
  const token = { provisional: true };
  return cliPathsProvisionalScope.run(token, work);
}
function endProvisionalCliPaths() {
  const token = cliPathsProvisionalScope.getStore();
  if (token) token.provisional = false;
}
function cliPathsScopeEntered() { return !!cliPathsProvisionalScope.getStore(); }
function cliPathsProvisionalActive() {
  const token = cliPathsProvisionalScope.getStore();
  return !!(token && token.provisional);
}
// 150 P15: the withheld-credential positions last logged (dedupes the log across config re-reads).
let credentialWithheldLogged = '';
async function readConfig(options) {
  let generation = configReadGeneration;
  const current = () => generation === configReadGeneration;
  try {
  // Boot may use provisional discovery defaults before listen; API/turn callers must
  // observe the completed first CLI checks, without blocking /health's event loop.
  const cliPaths = options && options.cliPaths;
  const skipCliWait = cliPaths === 'provisional' || (cliPaths !== 'wait' && cliPathsProvisionalActive());
  if (bootCliPathProbes && !bootCliPathProbes.beforeListen && bootCliPathProbes.pending.size && !skipCliWait) {
    await waitForBootCliPathProbes();
  }
  await ensureDirsForConfigRead();
  if (typeof PrivacyCore !== 'undefined' && PrivacyCore.configHooks.recoverPending && await PrivacyCore.configHooks.recoverPending()) { invalidateConfigReads(); lastGoodConfig = null; generation = configReadGeneration; }
  const stamp = await configFileStamp();   // 必须在读盘之前取(见 configReadCache 头注)
  const cached = configReadCacheLookup(stamp);
  if (cached) { if (current()) { configDegraded = false; if (typeof PrivacyCore !== 'undefined') PrivacyCore.configHooks.configurePrivacy?.(cached); } return cached; }
  let text = null; let readError = null;
  try { text = await fsp.readFile(paths.config, 'utf8'); } catch (e) { readError = e; }
  let raw = null; let recoveredFrom = '';
  const degrade = code => {
    if (current() && typeof PrivacyCore !== 'undefined') PrivacyCore.configHooks.markPrivacyUnavailable?.();
    try { logEvent({ kind: 'config_read_failed', code, degraded: !lastGoodConfig }); } catch { /* 日志是旁路 */ }
    if (lastGoodConfig) {
      const snapshot = { ...lastGoodConfig, privacyPolicyRecoveryRequiredV1: true };
      if (code === 'EJSON' && stamp?.vaultStamp && stamp.vaultStamp !== 'absent') configRepairStamps.set(snapshot, stamp.key);
      return snapshot;
    }
    if (current()) configDegraded = true;
    // 只供本次请求使用，绝不落盘。权限档钉最保守的 'default':读不出用户配置时不该按出厂的智能自动放权。
    return { ...normalizeConfig(null).config, permissionMode: 'default', privacyPolicyRecoveryRequiredV1: true };
  };
  if (readError) {
    if (readError.code !== 'ENOENT') return degrade(String(readError.code || 'EREAD'));
    // 文件确实不存在：有上一版就恢复它，没有才是全新安装。
    const prev = await readConfigPrev();
    if (prev) { raw = prev; recoveredFrom = 'prev'; }
  } else {
    raw = safeJsonParse(text, null);
    if (raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) raw = null;
    // 3.0 收口走查(第四波):0 字节 / 全空白的 config.json 同样先从 .prev 恢复。修前只有「文件不存在」与「非空但不是合法 JSON」
    // 两支读 .prev,空文件被当成全新安装 —— 断电后 rename 已落盘而数据没落盘就是这个样子(全仓无 fsync);用户随后存一次设置写下
    // 无服务商的新配置,再存一次 writeConfigAtomic 就把它拷进 .prev,含密钥的唯一好备份被覆盖,服务商与 key 永久丢失。
    // 空文件里没有任何东西可留底,不另存 .corrupt;没有 .prev 时行为不变(下面 rawEmpty 那一支照旧判断是不是用过的安装)。
    if (raw === null && !String(text).replace(/^﻿/, '').trim()) {
      const prev = await readConfigPrev();
      if (prev) { raw = prev; recoveredFrom = 'prev'; }
    } else if (raw === null && String(text).trim()) {
      // 文件在但不是合法 JSON（截断/被外部写坏）：不覆盖它；能从 .prev 恢复就恢复，否则降级。
      // (UTF-8 BOM 已由 safeJsonParse 剥掉,记事本另存的合法 JSON 不会走到这里。)
      const prev = await readConfigPrev();
      if (prev) {
        raw = prev; recoveredFrom = 'prev';
        // 恢复会把 .prev 落盘覆盖掉这份坏文件(用户可能是手改写坏的):覆盖前把原文件另存成 config.json.corrupt 留底。
        if (typeof PrivacyCore !== 'undefined' && PrivacyCore.configHooks.protectCorrupt) {
          const enabled = !!prev.credentialRefsV1 || prev.credentialEncryptionV1 === true;
          const backup = await PrivacyCore.configHooks.protectCorrupt(text, 'config.json.corrupt', enabled);
          if (current()) await atomicWriteJson(`${paths.config}.corrupt`, backup, { mode: 0o600 });
        } else if (current()) await fsp.copyFile(paths.config, `${paths.config}.corrupt`).catch(() => {});
        await fsp.chmod(`${paths.config}.corrupt`, 0o600).catch(() => {});   // S11:坏文件的留底里同样可能有真 key
      }
      else return degrade('EJSON');
    }
  }
  // 2026-10:没有可用配置(文件缺失 / 空文件 / {},且没有 .prev)不一定是全新安装 —— 数据目录里已经有会话,说明是一份
  // 用过的安装丢了配置。这时不给出厂的智能自动,钉回最保守的 'default'(显式键,落盘后不再走这里)。
  const rawEmpty = !raw || (typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length === 0);
  const recoveringSource = rawEmpty || recoveredFrom === 'prev';
  const vaultStat = recoveringSource ? await fsp.lstat(path.join(paths.data, 'credential-vault-v1.json')).catch(() => null) : null;
  const hasNonemptyVault = !!vaultStat && vaultStat.isFile() && !vaultStat.isSymbolicLink() && vaultStat.size > 0;
  const recoveryChoice = recoveringSource ? configRecoveryCredentialChoice(raw, lastGoodConfig ? lastGoodCredentialEncryptionV1 : null, hasNonemptyVault) : null;
  // Only an actual off choice from a committed recovery source/snapshot preserves plaintext.
  // Defaults do not grant this exception; unknown nonempty vaults remain encrypted and paused.
  const preserveKnownPlaintext = recoveringSource && recoveryChoice === false && !raw?.credentialRefsV1;
  if (rawEmpty && (lastGoodConfig || (await fsp.readdir(paths.sessions).catch(() => [])).length > 0 || vaultStat || await fsp.stat(path.join(paths.data, 'privacy-scopes')).then(() => true, () => false))) {
    raw = { permissionMode: 'default', privacyPolicyRecoveryRequiredV1: true,
      ...(recoveryChoice !== null ? { credentialEncryptionV1: recoveryChoice } : {}),
      configExplicitKeysV1: ['permissionMode', 'privacyPolicyRecoveryRequiredV1', ...(recoveryChoice !== null ? ['credentialEncryptionV1'] : [])] };
  } else if (recoveredFrom === 'prev' && recoveryChoice !== null) {
    raw = { ...raw, credentialEncryptionV1: recoveryChoice,
      ...(Array.isArray(raw.configExplicitKeysV1) ? { configExplicitKeysV1: [...new Set([...raw.configExplicitKeysV1, 'credentialEncryptionV1'])] } : {}) };
  }
  const credentialChoiceTrusted = typeof raw?.credentialEncryptionV1 === 'boolean' || !!raw?.credentialRefsV1;
  if (recoveredFrom) raw = { ...raw, privacyPolicyRecoveryRequiredV1: true };
  if (current() && raw?.privacyPolicyRecoveryRequiredV1 === true && typeof PrivacyCore !== 'undefined') PrivacyCore.configHooks.markPrivacyUnavailable?.();
  let credentialsNeedMigration = false;
  let normalized;
  try {
  if (typeof PrivacyCore !== 'undefined' && PrivacyCore.configHooks.hydrateConfig) {
    const hydrated = await PrivacyCore.configHooks.hydrateConfig(raw);
    raw = hydrated.raw; credentialsNeedMigration = hydrated.needsMigration;
    // 150 P15: a credential whose provider/server settings were edited by hand is withheld, not a startup
    // failure. The log names positions only; the privacy status lists them for the settings page.
    const withheldPointers = Array.isArray(hydrated.withheld) ? hydrated.withheld.map(row => row.pointer).slice(0, 16) : [];
    if (current() && withheldPointers.length && withheldPointers.join('\n') !== credentialWithheldLogged) {
      credentialWithheldLogged = withheldPointers.join('\n');
      try { logEvent({ kind: 'credential_withheld', count: hydrated.withheld.length, pointers: withheldPointers }); } catch { /* 日志是旁路 */ }
    }
  }
    normalized = normalizeConfig(raw);
  } catch (error) {
    if (recoveredFrom === 'prev' && error?.code === 'credential_vault.reference_collision') error.historicalBackup = true;
    if (current() && typeof PrivacyCore !== 'undefined') PrivacyCore.configHooks.markPrivacyUnavailable?.();
    throw error;
  }
  const { config, changed, persisted } = normalized;
  if (current()) configDegraded = false;
  if (recoveredFrom) { try { logEvent({ kind: 'config_recovered', from: recoveredFrom }); } catch { /* 日志是旁路 */ } }
  // Only rewrite when a migration actually mutated the file (avoid racy write-on-every-read)；恢复自 .prev 时也落盘。
  // 128a:写的是投影(显式键 ＋ 簿记键 ＋ 不认识的键),不是整份内存视图。
  if (changed || recoveredFrom || credentialsNeedMigration) {
    if (!current()) return config;
    const writing = writeConfigAtomic(JSON.stringify(persisted, null, 2), { credentialEncryptionDisable: preserveKnownPlaintext, expectedReadGeneration: generation,
      ...(config.credentialEncryptionV1 === true ? { expectedCredentialSource: text } : {}) });
    generation = configReadGeneration; // This read's own migration reserved a generation synchronously.
    const written = await writing.catch(error => {
      if (config.privacyPolicyRecoveryRequiredV1 === true || String(error?.code || '').startsWith('credential_vault.')) throw error;
    });
    if (written?.saved === false) return config;
  } else if (!readError && current()) configReadCacheStore(stamp, config);
  // An old snapshot may still serve its reader, but cannot replace a newer
  // committed policy, cache, or recovery facts after an asynchronous read/hydration.
  if (current()) {
    if (typeof PrivacyCore !== 'undefined') PrivacyCore.configHooks.configurePrivacy?.(config);
    lastGoodConfig = cloneConfigSnapshot(config);
    lastGoodCredentialEncryptionV1 = credentialChoiceTrusted ? config.credentialEncryptionV1 : null;
  }
  return config;
  } catch (error) { if (current() && typeof PrivacyCore !== 'undefined') PrivacyCore.configHooks.markPrivacyUnavailable?.(); throw error; }
}

// 配置落盘之后在进程内总线(00-boot 的 RUYI_EVENTS)上派一声 'config.written'。载荷只带调度开关与权限档(改之前的也带),
// 【不带整份配置】(里面有服务商密钥;总线纪律③:它只是一条线,不承载正文;13r 只转发它认得的名字,这一声不出进程)。
// 订阅者:13s 的调度器 —— 启动那一刻 schedulerEnabledV1 关着就没起(红线⑤:关着零开销、零写入),修前用户之后在设置里
// 打开要重启才生效;现在听到这一声当场补起。零订阅者时 emit 是 no-op。
function configEmitWritten(config) {
  if (typeof PrivacyCore !== 'undefined' && PrivacyCore.configHooks.deferConfigWritten?.(config)) return;
  invalidateConfigReads(); // Publication invalidates readers which started during the physical write.
  if (typeof config?.credentialEncryptionV1 === 'boolean') lastGoodCredentialEncryptionV1 = config.credentialEncryptionV1;
  if (typeof PrivacyCore !== 'undefined') PrivacyCore.configHooks.configurePrivacy?.(config);
  if (config?.semanticRetrievalV1 === false && lastGoodConfig?.semanticRetrievalV1 !== false && typeof SessionFullTextHooks !== 'undefined') {
    SessionFullTextHooks.semanticDisabled?.();
  }
  const permissionModeBefore = String(lastGoodConfig?.permissionMode || '');   // '' = 这个进程还没读过设置
  lastGoodConfig = cloneConfigSnapshot(config);
  RUYI_EVENTS.emit('config.written', { schedulerEnabledV1: !!(config && config.schedulerEnabledV1 === true), permissionMode: String(config && config.permissionMode || 'default'), permissionModeBefore });
}

// 128a:before ＝ 这次写入之前的内存视图(mutateConfig 在 mutator 动手前拍的快照)。next 里归一化后值与它
// 不同的键记成显式 —— 「被改过」的唯一口径,设置页、API、管家改设置、产品代用户记的状态一视同仁。
// 没有 before 的调用(只剩单测)退回读盘语义:next 里不等于默认的键都算显式。
async function writeConfig(next, before = null, options = {}) {
  const semanticBefore = before || lastGoodConfig;
  await ensureDirs();
  if (configDegraded) {
    // 读失败/JSON 损坏期间拿到的「当前配置」是默认值：在它上面合并再落盘 = 把用户配置冲成默认。拒绝。
    const err = new Error('config.read_degraded: config.json 当前读不出来，拒绝在默认值之上落盘');
    err.code = 'config.read_degraded';
    throw err;
  }
  if (!before) {
    const { config, persisted } = normalizeConfig(next);
    await writeConfigAtomic(JSON.stringify(persisted, null, 2), options);
    configEmitWritten(config);
    if (typeof SemanticRuntimeHooks !== 'undefined' && typeof SemanticRuntimeHooks.configChanged === 'function') await SemanticRuntimeHooks.configChanged(semanticBefore, config);
    return config;
  }
  const { config } = normalizeConfig(next, { inferExplicit: false });
  const explicit = new Set([...configExplicitKeysOf(before), ...configExplicitKeysOf(config)]);
  const base = defaultConfig();
  for (const key of Object.keys(config)) {
    if (CONFIG_BOOKKEEPING_KEYS.includes(key)) continue;
    // next 上被 delete 掉的已知键 = 「恢复默认」:从显式集合里拿掉,回到跟随产品默认。
    if (Object.prototype.hasOwnProperty.call(base, key) && !Object.prototype.hasOwnProperty.call(next, key)) { explicit.delete(key); continue; }
    if (!configValueEquals(configComparableValue(config, key), configComparableValue(before, key))) explicit.add(key);
  }
  finalizeConfigExplicitKeys(config, explicit);
  await writeConfigAtomic(JSON.stringify(persistableConfig(config, base), null, 2),
    before.credentialEncryptionV1 === true ? { ...options, credentialBefore: before } : options);
  configEmitWritten(config);
  if (typeof SemanticRuntimeHooks !== 'undefined' && typeof SemanticRuntimeHooks.configChanged === 'function') await SemanticRuntimeHooks.configChanged(semanticBefore, config);
  return config;
}

// ── 117n-M2:配置「读-改-写」的唯一临界区 ────────────────────────────────────────────────────
// writeConfigAtomic 的 configWriteChain(上面)只串行化【物理写】,不保护「读-改」:两个并发请求
// 各自 readConfig() 读到同一份旧值、各自 merge 后 writeConfig,后写者会静默吞掉先写者的字段
// (真机形态:一边保存设置一边启停连接器,其中一次的改动凭空消失)。此前有 9 处这样的裸
// read-modify-write 绕过了 applyConfigPatch;mutateConfig 把「读 -> mutator -> writeConfig」整段
// 占住一条队列,丢失更新在这里根除。
// 为什么另开 configMutateChain 而不复用 configWriteChain:readConfig 自己在迁移/从 .prev 恢复时会
// 调 writeConfigAtomic,复用同一条队列会自锁。两条队列职责不同,物理写仍由 configWriteChain 串行。
//
// mutator(current) 在锁内执行,current 是刚从盘上读到并归一化的配置(可就地改)。返回值形状:
//   undefined / {}   -> 落盘 current
//   { next }         -> 落盘 next(调用方自己拼了新对象,而不是就地改)
//   { value }        -> 随行数据,原样回给调用方
//   { abort: X }     -> 不落盘(校验没过/没什么可写),结果 { ok:false, config: current, value: X }
// 结果统一为 { ok, config, value }:ok=true 时 config 是 writeConfig 之后已归一化的 next。
// mutator 抛出的异常照常向调用方冒泡(与此前直接 await writeConfig 抛出等价),且不毒化队列。
let configMutateChain = Promise.resolve();
function mutateConfig(mutator, options = {}) {
  const run = configMutateChain.catch(() => {}).then(async () => {
    const current = await readConfig();
    // 128a:mutator 可以就地改 current,所以「改之前」必须先深拷一份(Symbol 键 structuredClone 不带,手补)。
    const before = structuredClone(current);
    before[CONFIG_GIVEN_CLAUDE_PATH] = current[CONFIG_GIVEN_CLAUDE_PATH];
    const decision = await mutator(current);
    const d = (decision && typeof decision === 'object') ? decision : {};
    if (Object.prototype.hasOwnProperty.call(d, 'abort')) return { ok: false, config: current, value: d.abort };
    const repairStamp = configRepairStamps.get(current);
    const next = await writeConfig(Object.prototype.hasOwnProperty.call(d, 'next') ? d.next : current, before,
      repairStamp ? { ...options, credentialRepairStamp: repairStamp } : options);
    ServiceStateHooks.saved?.(before, next);
    ActivityHooks.settingsChanged(before, next, options.by || 'ruyi');   // by: who wants it, when it is not Ruyi by itself
    return { ok: true, config: next, value: d.value };
  });
  configMutateChain = run.then(() => {}, () => {});
  return run;
}

// 架构还债批 2 B2:配置补丁的落盘与副作用 applyConfigPatch 住在 06k-config-patch.js(它要调 02 / 05 / 06i 的
// 同步原语,放在 01 里会造出 01->02、01->06i 两条新前向边)。两个调用方(13 的 POST /api/config、13l 的
// steward_config_set)经这个命名空间调,不直接引用 06k 的符号 —— 否则 06k 会被卷进唯一的大 SCC。
//   applyConfigPatch(rawBody) -> Promise<next>(06k 加载时填入;契约见 06k 里那个函数的头注)
const ConfigPatchHooks = {};

// 读-改-写用户自己的 JSON 配置(~/.claude/settings.json、$KIMI_CODE_HOME/mcp.json)前的「读」。修前把【任何】读失败 /
// 解析失败都当成空对象继续合并、再原子写回 —— 用户手写的文件多一个尾逗号、被别的程序占着(EBUSY/EPERM)、被编辑器
// 存成带 BOM,整份内容就被工作台的那几个键覆盖掉(丢数据)。现在只有三种情形允许往下走:
//   · 文件不存在(ENOENT/ENOTDIR)—— 真的是「空」,合并后新建;
//   · 全空白(0 字节 / 只有换行)—— 没有任何用户内容可丢;
//   · 解析成功且根是普通对象(UTF-8 BOM 先剥掉:Windows 记事本存的 JSON 常带 BOM)。
// 其余(非法 JSON、根不是对象、EBUSY / EPERM / EACCES 等读错误)一律返回 { ok:false, reason },调用方记一条事件、
// 本次同步整个跳过(不写),把文件原样留给用户。
async function readUserJsonObjectForMerge(file) {
  let raw;
  try { raw = await fsp.readFile(file, 'utf8'); }
  catch (error) {
    const code = error && error.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { ok: true, value: {}, existed: false };
    return { ok: false, reason: `read-failed:${code || (error && error.message) || 'unknown'}` };
  }
  const text = raw.replace(/^\uFEFF/, '');
  if (!text.trim()) return { ok: true, value: {}, existed: true };
  let parsed;
  try { parsed = JSON.parse(text); }
  catch (error) { return { ok: false, reason: `invalid-json:${(error && error.message) || 'parse error'}` }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, reason: 'root-not-object' };
  return { ok: true, value: parsed, existed: true };
}

// v1.4.3: Sync workbench settings to ~/.claude/settings.json so the Claude CLI's own config stays
// aligned with what the user selected in the Ruyi UI. This is a MERGE: existing keys are preserved.
// Covers: permissionMode, model, thinkingBudget, appendSystemPrompt.
// 读不动 / 不合法的 settings.json 不碰(整次跳过),见上面的 readUserJsonObjectForMerge。
// Where it is not used, its folder is none of our business; nor as long as that is being looked for (13cc). The end of the search writes then (13).
const claudeFolderIsOurs = config => config.useClaudeCode === true || config.useClaudeCode !== false && !MigrationHooks.claudeCodeSought?.();
async function syncClaudeCliSettings(config, takeBack = false) {
  if (!claudeFolderIsOurs(config)) return;
  return runKeyedChain(claudeMcpSyncChains, 'settings', () => syncClaudeCliSettingsNow(config, takeBack));
}
async function syncClaudeCliSettingsNow(config, takeBack) {
  try {
    const claudeDir = path.join(os.homedir(), '.claude');
    const settingsPath = path.join(claudeDir, 'settings.json');
    const read = await readUserJsonObjectForMerge(settingsPath);
    if (!read.ok) {
      // 用户的 settings.json 读不动 / 不合法:不碰它(写回会把用户内容整份覆盖掉)。CLI 回合另有 --permission-mode 等命令行参数兜底。
      logEvent({ kind: 'claude_settings_sync_skipped', file: settingsPath, reason: read.reason });
      return;
    }
    const settings = read.value;

    // 1. Permission mode —— 只在用户【选过】档位时同步(显式键)。2026-10 出厂档改成智能自动后,修前全新安装一启动就把
    // 用户自己的 ~/.claude/settings.json 写成 defaultMode:auto,单独用 claude 的人被悄悄放宽、没经过任何确认。
    // 出厂值不代表用户的意思,不碰它;存量用户经 to:14 迁移钉成显式 default,照旧同步。
    const explicitMode = Array.isArray(config.configExplicitKeysV1) && config.configExplicitKeysV1.includes('permissionMode');
    // 安全走查 S9:如意档位是 bypass(全自动)时【不】把 permissions.defaultMode 写成 bypassPermissions。如意自己的 Claude 回合每回合都带
    // --permission-mode(05),这个全局键只会波及【脱离如意的独立 claude 会话】—— 它们被无声放宽成免问,直到用户手动改回。
    // 其余档位的同步行为不变(照旧写)。权属 / 撤回:与下面的 model / MAX_THINKING_TOKENS 同一套 sidecar 纪律 —— sidecar 记「上次我们写进去的值」
    // (defaultMode)与「写之前用户自己的值」(defaultModePrior,null = 当时没有这个键);切到 bypass 时,若 settings 里的值仍等于我们上次写的,
    // 就撤回成 prior(没有 prior 就删掉这个键);不等于(用户后来自己改过)或 sidecar 没记(老版本写的,分不出是谁写的)一律原样不碰。
    const sidecarPath = path.join(paths.data, 'claude-settings-sync.json');
    let prevSyncedModel = null;
    let prevSyncedThinking = null;
    let prevSyncedDefaultMode = null;
    let prevDefaultModePrior = null;
    // 这份记录决定哪些值是我们写的、可以撤回。读不了就整次跳过(外层 catch):当成「没有记录」会把它重写成别的归属。
    const sc = await readJsonForUpdate(sidecarPath, value => typeof value === 'object' && !Array.isArray(value));
    if (sc && typeof sc.model === 'string') prevSyncedModel = sc.model;
    if (sc && typeof sc.maxThinkingTokens === 'string') prevSyncedThinking = sc.maxThinkingTokens;
    if (sc && typeof sc.defaultMode === 'string') { prevSyncedDefaultMode = sc.defaultMode; prevDefaultModePrior = typeof sc.defaultModePrior === 'string' ? sc.defaultModePrior : null; }
    const permsNow = (settings.permissions && typeof settings.permissions === 'object' && !Array.isArray(settings.permissions)) ? settings.permissions : null;
    const currentDefaultMode = permsNow && typeof permsNow.defaultMode === 'string' ? permsNow.defaultMode : null;
    const ownsDefaultMode = prevSyncedDefaultMode !== null && currentDefaultMode === prevSyncedDefaultMode;
    let nextDefaultMode = null;        // 本次同步后 settings.permissions.defaultMode 里【由我们写的】那个值(null = 我们不拥有它)
    let nextDefaultModePrior = null;
    if (explicitMode) {
      const cliMode = CLAUDE_PERMISSION_MODE_MAP[config.permissionMode] || config.permissionMode;
      if (cliMode === 'bypassPermissions') {
        if (ownsDefaultMode) {
          const rest = { ...permsNow };
          // prior 本身是 bypassPermissions(老版本留下的,或用户原先自己设的)也不在 bypass 档下写回去 —— 写回就等于又放宽了独立 claude 会话。
          if (prevDefaultModePrior !== null && prevDefaultModePrior !== 'bypassPermissions') rest.defaultMode = prevDefaultModePrior; else delete rest.defaultMode;
          if (Object.keys(rest).length) settings.permissions = rest; else delete settings.permissions;
        }
      } else {
        nextDefaultModePrior = ownsDefaultMode ? prevDefaultModePrior : currentDefaultMode;
        nextDefaultMode = cliMode;
        settings.permissions = { ...(settings.permissions || {}), defaultMode: cliMode };
      }
    } else if (ownsDefaultMode) {
      nextDefaultMode = prevSyncedDefaultMode; nextDefaultModePrior = prevDefaultModePrior;   // 用户没选过档位:不碰,只把已有的权属记录带下去
    }
    // 2–3. 只撤回仍是我们写的值。原值不存在时 prior 不落盘,与原值为 null 区分。
    const ownsModel = prevSyncedModel !== null && settings.model === prevSyncedModel;
    const ownsThinking = prevSyncedThinking !== null && settings.env?.MAX_THINKING_TOKENS === prevSyncedThinking;
    const modelPrior = ownsModel ? sc.modelPrior : settings.model;
    const maxThinkingTokensPrior = ownsThinking ? sc.maxThinkingTokensPrior : settings.env?.MAX_THINKING_TOKENS;
    const model = config.model && typeof config.model === 'string' ? config.model : null;
    if (model) settings.model = model;
    else if (ownsModel) {
      if (modelPrior === undefined) delete settings.model;
      else settings.model = modelPrior;
    }
    if (config.thinkingBudget) {
      settings.env = { ...(settings.env && typeof settings.env === 'object' ? settings.env : {}), MAX_THINKING_TOKENS: String(config.thinkingBudget) };
    } else if (ownsThinking) {
      if (maxThinkingTokensPrior === undefined) delete settings.env.MAX_THINKING_TOKENS;
      else settings.env.MAX_THINKING_TOKENS = maxThinkingTokensPrior;
    }
    // 4. Append-system-prompt: intentionally NOT written to settings.json (E2). The official Claude Code
    // settings schema has no top-level `appendSystemPrompt` key, so writing it was a dead config at best and
    // a double-injection risk at worst (it is already, reliably, passed as the --append-system-prompt spawn
    // flag on every runClaudeTurn). Keep the flag as the single channel and actively strip any stale key a
    // prior workbench version may have written.
    if (!takeBack) delete settings.appendSystemPrompt;   // cleanup only removes recorded values

    await fsp.mkdir(claudeDir, { recursive: true }).catch(() => {});
    await atomicWriteJson(settingsPath, JSON.stringify(settings, null, 2));   // 25.1 收编
    // 第36波: 记录本次同步的 model 权属(见上方 "2. Model");null 表示本工作台当前无 model 可声明。
    await atomicWriteJson(sidecarPath, JSON.stringify({
      model, modelPrior: model ? modelPrior : undefined,
      maxThinkingTokens: config.thinkingBudget ? String(config.thinkingBudget) : null,
      maxThinkingTokensPrior: config.thinkingBudget ? maxThinkingTokensPrior : undefined,
      defaultMode: nextDefaultMode,                                                       // 安全走查 S9:见 "1. Permission mode"
      defaultModePrior: nextDefaultMode !== null ? nextDefaultModePrior : null,
    })).catch(() => {});
  } catch { /* non-fatal: CLI flag --permission-mode is the primary mechanism */ }
}

// v1.4.3: Write workbench-managed agent roles to ~/.claude/agents/*.md so they are available
// when running `claude` directly (not just via the workbench's --agents flag).
//
// 所有权:~/.claude/agents 是用户自己的目录(reviewer.md / planner.md 这类同名子代理文件很常见)。修前启动时无条件整文件覆盖、
// 无备份。现在只覆盖【自己写的】文件 —— 写出的文件在 frontmatter 之后第一行带标记注释(HTML 注释:不进 frontmatter,
// 不影响 Claude Code 对 frontmatter 的解析;只多一行进子代理提示词),目标已存在时:
//   · 带标记 → 自家文件,照常更新(内容相同就不写);
//   · 无标记但内容与「老版本(无标记)会为当前角色生成的内容」逐字相同 → 老版本写的、用户没动过,认作自家,升级成带标记的;
//   · 其余(用户自己的同名文件 / 老版本写的但用户或后来的角色配置改过 / 读不动)→ 保守跳过,记一条审计事件。
//     想接管某个角色:删掉标记行即可,之后不再被覆盖。
const RUYI_AGENT_FILE_MARKER = '<!-- ruyi-managed: 由如意工作台同步生成,会被后续同步覆盖;删掉本行即改由你自己维护 -->';
const RUYI_AGENT_FILE_MARKER_RE = /^---\n[\s\S]*?\n---\n\s*<!-- ruyi-managed\b/;
async function syncAgentRolesToClaude(cwd, config) {
  if (!claudeFolderIsOurs(config)) return;
  try {
    const claudeDir = path.join(os.homedir(), '.claude');
    const agentsDir = path.join(claudeDir, 'agents');
    await fsp.mkdir(agentsDir, { recursive: true }).catch(() => {});
    const roles = await getAgentRoleLibrary(cwd, config);
    const skipped = [];
    for (const role of roles) {
      if (role.nativeClaude) continue;
      // 安全走查 S3:项目来源的角色(仓库作者写的)不把自己声明的权限档写进用户全局 ~/.claude/agents —— 那是跨项目、用户自己的目录,
      // 一句 permissionMode:bypassPermissions 写进去就让所有独立的 claude 会话里同名子代理都免问。该角色的档位留给起跑时按线程档夹。
      const cliMode = agentRoleIsUntrusted(role) ? undefined : claudePermissionMode(role.permissionMode);
      var fm = ['---'];
      fm.push('description: ' + JSON.stringify(role.description || role.label));
      if (cliMode) fm.push('permissionMode: ' + cliMode);
      if (role.models && role.models.claude && role.models.claude !== 'inherit') fm.push('model: ' + role.models.claude);
      if (role.claudeTools && role.claudeTools.length) fm.push('tools: ' + JSON.stringify(role.claudeTools));
      fm.push('---');
      var body = role.prompt || role.description || role.label;
      const legacyMd = fm.join('\n') + '\n\n' + body + '\n';   // 老版本(无标记)的写法
      // 3.0 收口走查(第四波):preview.3 及更早【不分来源】都写 permissionMode(S3 之前,项目角色声明的 bypassPermissions 也写进全局目录)。
      // S3 之后上面的 fm 对项目角色不再带这一行,于是那份老文件与 legacyMd 逐字对不上、被当成用户自己的文件跳过,免问档永远留在
      // ~/.claude/agents 里(独立 claude 会话照样生效)。按老写法再拼一份:逐字相同就认作自家旧文件,覆盖成现在这份(不再带免问档)。
      const legacyCliMode = claudePermissionMode(role.permissionMode);
      const legacyUntrustedMd = (!cliMode && legacyCliMode)
        ? [fm[0], fm[1], 'permissionMode: ' + legacyCliMode, ...fm.slice(2)].join('\n') + '\n\n' + body + '\n'
        : null;
      var md = fm.join('\n') + '\n\n' + RUYI_AGENT_FILE_MARKER + '\n\n' + body + '\n';
      var file = path.join(agentsDir, role.id + '.md');
      let existing = null;
      try { existing = await fsp.readFile(file, 'utf8'); }
      catch (error) {
        if (!(error && (error.code === 'ENOENT' || error.code === 'ENOTDIR'))) { skipped.push({ id: role.id, reason: `read-failed:${(error && error.code) || 'unknown'}` }); continue; }
      }
      if (existing !== null) {
        const text = existing.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
        if (!RUYI_AGENT_FILE_MARKER_RE.test(text) && text !== legacyMd && text !== legacyUntrustedMd) { skipped.push({ id: role.id, reason: 'user-file' }); continue; }
        if (text === md) continue;   // 已是最新,不重写
      }
      await atomicWriteJson(file, md);   // 25.1 收编(md 字符串直接透传)
    }
    if (skipped.length) logEvent({ kind: 'claude_agent_sync_skipped', dir: agentsDir, skipped });
  } catch { /* non-fatal */ }
}

// v1.4.3: Sync external MCP servers to Claude CLI's user-level config so they are available
// when running `claude` directly. Uses `claude mcp add-json`, which refuses a name that it already has.
// One start of that program takes about 1.5 s, and saving a connector used to wait for one start for EVERY connector, nearly all of
// them refused. So: nobody waits, an entry that is there as we would write it starts nothing, and hand-overs run one at a time.
// The settings are read when the work begins, not when it is asked for: at the start of Ruyi they may be seconds old by then.
// Whoever asks later takes over the rest, and a closing Ruyi leaves it to the next start.
const claudeMcpSyncChains = new Map();
let claudeMcpSyncAsked = 0;
function syncMcpServersToClaude(config) {
  const mine = ++claudeMcpSyncAsked, over = () => mine !== claudeMcpSyncAsked || DesktopLifetimeHooks.closing?.() === true;
  return runKeyedChain(claudeMcpSyncChains, 'user', async () => { await MigrationHooks.claudeCodeSought?.(); if (!over()) await syncMcpServersToClaudeNow(await readConfig().catch(() => config), over); });
}
// The connectors Claude Code has for this user: { file, servers }. Not readable, or kept in the older place (.config.json, which its
// program prefers): no file and none known, then the program is asked as before and nothing can be proven.
async function claudeUserMcpServers() {
  const dir = String(process.env.CLAUDE_CONFIG_DIR || '').trim(), homes = agentCliHomes(), file = dir ? path.join(dir, '.claude.json') : homes.claudeJson;
  try {
    if (fs.existsSync(path.join(dir || homes.claude, '.config.json'))) return { servers: {} };
    return { file, servers: Object(JSON.parse(await fsp.readFile(file, 'utf8')).mcpServers) };
  } catch (error) { return error.code === 'ENOENT' ? { file, servers: {} } : { servers: {} }; }
}
// What Ruyi itself has put into Claude Code's settings: for each connector a digest of the entry as it was there afterwards, no values.
// Only such an entry, and only while it is still exactly that, is taken out or replaced. One that just looks like ours can be the user's
// own (imported from there, or typed twice): it stays, and whoever switches the connector off here is told so (claudeKeepsConnector).
// `place`: this computer and this file. A backup leaves the record out (13bl): what was true once proves nothing after a restore.
const claudeHandoverStore = DurableJsonStore.create({
  id: 'claude-mcp-sync', file: () => path.join(paths.data, 'claude-mcp-sync.json'), schemaVersion: 1, quarantine: false, cache: false,
  defaultValue: () => ({ schema: 1, place: '', entries: {} }),
  sanitize: value => ({ schema: 1, place: String(value.place || ''), entries: Object.fromEntries(Object.entries(Object(value.entries)).filter(([, mark]) => /^[0-9a-f]{64}$/.test(mark))) }),
});
const claudeHandoverMark = value => crypto.createHash('sha256').update(JSON.stringify(value ?? null)).digest('hex');
const claudeHandoverPlace = file => claudeHandoverMark([os.hostname(), path.resolve(file)]);
async function claudeHandoverMarks(file) {
  const book = file ? await claudeHandoverStore.read() : null;
  return book && book.place === claudeHandoverPlace(file) ? book.entries : {};
}
const claudeHandingOver = new Set();   // ids that are being added right now and are not in the record yet
// Does Claude Code go on with something of this name that Ruyi leaves alone? 'entry': it is off or gone here, but there. 'values': it is on
// here, and there it is another one (another command, a former key). '' = nothing to tell.
async function claudeKeepsConnector(config, id) {
  if (claudeHandingOver.has(id)) return '';
  const { file, servers } = await claudeUserMcpServers();
  // Without the program (not found, not set up), or while the settings wait for a decision after a recovery, nobody takes out even our own.
  if (!Object.hasOwn(servers, id) || config.claudePath && config.privacyPolicyRecoveryRequiredV1 !== true && (await claudeHandoverMarks(file))[id] === claudeHandoverMark(servers[id])) return '';
  const mine = (Array.isArray(config.externalMcpServers) ? config.externalMcpServers : []).find(item => item && item.id === id && item.enabled !== false);
  if (!mine) return 'entry';
  return mine.origin && mine.origin !== 'ruyi' || sameMcpEntry(servers[id], { command: mine.command, args: mine.args || [], env: mine.env || {}, cwd: mine.cwd }) ? '' : 'values';
}
// The program drops the working folder when it stores an entry (seen with 2.1.202), so a missing one says nothing.
const sameMcpEntry = (have, want) => have?.command === want.command && (!have.cwd || have.cwd === want.cwd)
  && require('node:util').isDeepStrictEqual([have.args || [], have.env || {}], [want.args, want.env]);
async function syncMcpServersToClaudeNow(config, over, takeAllOut = false) {
  try {
    // Settings that could not be read come as empty ones: they say nothing about what was removed.
    if (!config.claudePath || configDegraded || config.privacyPolicyRecoveryRequiredV1 === true) return;
    const waiting = await restoreClaudeDesktopEntry(config);
    if (!takeAllOut) await awaitDesktopMcpKnown(config);
    var servers = (takeAllOut ? [] : resolveExternalMcpServers(config)).filter(s => !(waiting && s.id === DESKTOP_MCP_SERVER_ID));
    // v2.7.1 (boot fix): claude mcp add-json 每次最多 10s,10 个串行可达 100s。加总预算(15s):超预算的余量丢弃,
    // 下次启动或保存自动补齐。启动与保存都不等它;只有命令行的 install 等(同样有预算兜底)。
    const SYNC_BUDGET_MS = 15000;
    // 122-§2.6:从 Claude Code 导进来的条目【不再同步回 Claude Code】。判据取自 config.externalMcpServers
    // 上的 origin(resolveExternalMcpServers 的输出不带这个字段,故按 id 回查),缺省视为 'ruyi'。
    // 桌面内置连接器与 drop-in 没有 origin,照旧同步 —— 它们不是从 Claude Code 来的,不构成「删了又回来」的闭环。
    const fromClaudeCode = new Set((Array.isArray(config.externalMcpServers) ? config.externalMcpServers : [])
      .filter(item => item && item.origin === 'claude-code').map(item => String(item.id)));
    // W2 迁移中心:从 Codex / Kimi 导进来的条目同样不外溢进 Claude Code 的用户级配置 —— 如意自己的 Claude
    // 引擎经 --mcp-config 拿全部 externalMcpServers,不靠 ~/.claude.json;把一个工具的连接器喷进另一个工具,
    // 用户在那边删掉后又会被写回来(与 claude-code 来源同一个闭环)。
    const fromOtherCli = new Set((Array.isArray(config.externalMcpServers) ? config.externalMcpServers : [])
      .filter(item => item && (item.origin === 'codex' || item.origin === 'kimi')).map(item => String(item.id)));
    const skippedIds = [], missing = [], stays = new Set(takeAllOut ? [] : [DESKTOP_MCP_SERVER_ID]), { file, servers: known } = await claudeUserMcpServers();   // keep the desktop entry except on explicit cleanup
    for (var s of servers) {
      if (!s.id || !s.command) continue;
      if (fromClaudeCode.has(String(s.id)) || fromOtherCli.has(String(s.id))) stays.add(String(s.id));
      if (fromClaudeCode.has(String(s.id))) { skippedIds.push(String(s.id)); continue; }
      if (fromOtherCli.has(String(s.id))) { skippedIds.push(String(s.id)); continue; }
      // ruyi-toolbox 登记的 MCP 组件只在如意运行时存在(04:绝不写回 config),也不写进 Claude CLI 的用户级配置 ——
      // 写过去,下次启动就会被下面的自动导入当成「Claude Code 里的连接器」导回来、固化进 externalMcpServers,
      // 于是删掉登记文件／关掉总开关都撤不走它(toolbox-discovery.e2e F3 实测抓到的闭环)。
      if (s._toolbox) continue;
      // 2026-10 能力总闸:如意的 Claude 引擎起 CLI 时不带 --strict-mcp-config,这里写进 ~/.claude.json 的用户级条目在 Claude
      // 线程里同样会被 CLI 加载(adaptive 模式也一样)—— 直挂 ACC 的条目同样带上被关掉的工具名(全局口径,见 desktopMcpPolicyEnv)。
      var sc = { type: 'stdio', command: s.command, args: s.args || [], env: { ...(s.env || {}), ...desktopMcpPolicyEnv(s.id, config) } };
      if (s.cwd) sc.cwd = s.cwd;
      if (config.useClaudeCode !== false && (!Object.hasOwn(known, s.id) || !sameMcpEntry(known[s.id], sc))) missing.push([s.id, sc]); else stays.add(s.id);
    }
    // 跳过了谁要能查:否则「为什么这个连接器没同步过去」在真机上无从定位。
    if (skippedIds.length) logEvent({ kind: 'mcp_sync_skip_origin', origin: 'claude-code', ids: skippedIds.filter(id => fromClaudeCode.has(id)), otherCli: skippedIds.filter(id => fromOtherCli.has(id)) });
    // Switched off, removed or changed here, and still exactly what Ruyi wrote: take it out first. The program refuses a name that it has.
    const written = { ...await claudeHandoverMarks(file) }, keep = () => claudeHandoverStore.write({ schema: 1, place: claudeHandoverPlace(file), entries: written });
    // What the user has removed or changed there is not ours any more, also if the same entry comes back later.
    const past = file ? Object.keys(written).filter(id => !Object.hasOwn(known, id) || written[id] !== claudeHandoverMark(known[id])) : [];
    for (const id of past) delete written[id];
    if (past.length) await keep();
    const gone = Object.keys(written).filter(id => !stays.has(id));
    if (!missing.length && !gone.length || !(await existsExecutableAsync(config.claudePath))) return;   // 这一问也要起一次程序,没有要交的就不问
    const t0 = Date.now(), run = async (...args) => {
      const remain = SYNC_BUDGET_MS - (Date.now() - t0);
      if (remain <= 0 || over()) return null;
      try { return await DesktopShell.runProcess(config.claudePath, ['mcp', ...args, '-s', 'user'], { timeoutMs: Math.min(remain, 10000) }); } catch { return {}; }
    };
    for (const id of gone) {
      const { servers: live } = await claudeUserMcpServers();   // look again: every start of the program takes a second or two
      if (Object.hasOwn(live, id) && claudeHandoverMark(live[id]) === written[id] && !await run('remove', id)) break;
    }
    // Ours is what the program took from us (it refuses a name that it has) and what is there afterwards.
    const asked = [];
    for (const [id, entry] of missing) {
      if (!stays.has(id) && (!Object.hasOwn(known, id) || gone.includes(id))) claudeHandingOver.add(id);   // not one of the user's, which the program will refuse
      const done = await run('add-json', id, JSON.stringify(entry));
      if (!done) break;
      if (done.ok && !stays.has(id)) asked.push([id, entry]);
    }
    const { file: same, servers: now } = await claudeUserMcpServers();
    if (!file || !same) return;
    for (const id of Object.keys(written)) if (!Object.hasOwn(now, id)) delete written[id];
    for (const [id, entry] of asked) if (Object.hasOwn(now, id) && sameMcpEntry(now[id], entry)) written[id] = claudeHandoverMark(now[id]);
    await keep();
  } catch { /* non-fatal */ } finally { claudeHandingOver.clear(); }
}
// An entry of the component that Ruyi wrote while a switch was off names the tools that the component has to leave out, and nobody changes
// it afterwards: Claude Code lacks them for good, in Ruyi's own Claude threads too. The settings say so, and one click gives them back;
// without the click nothing is touched. Only what is missing comes back: every other value of the entry, and tools hidden by hand, stay.
// An entry with fields that Ruyi never writes was changed by hand and is left alone; so is a list without the two tools that call others:
// Ruyi always names both.
async function claudeDesktopEntryGap(config) {
  const have = config?.claudePath && (await claudeUserMcpServers()).servers[DESKTOP_MCP_SERVER_ID];
  if (!have?.command || Object.keys(have).some(key => !['type', 'command', 'args', 'env'].includes(key))) return null;
  const left = String(have.env?.ACC_HIDE_TOOLS || '').split(',').map(name => name.trim()).filter(Boolean);
  const off = accPolicyHiddenToolNames(config), known = accPolicyHiddenToolNames({ allowCommandTools: false, allowDesktopTools: false });
  const missing = left.filter(name => known.includes(name) && !off.includes(name));
  if (!missing.length || !['batch_actions', 'macro_run'].every(name => left.includes(name))) return null;
  const { ACC_HIDE_TOOLS, ...env } = have.env, keep = left.filter(name => !missing.includes(name));
  return { missing, have, want: { ...have, args: have.args || [], env: { ...env, ...(keep.length ? { ACC_HIDE_TOOLS: keep.join(',') } : {}) } } };
}
// Claude's program does it, not Ruyi: that file is open in every Claude Code that runs. It refuses a name that is there, so the old entry
// goes first. Until one of the two is there again, the new one lies in Ruyi's data: if Ruyi or the computer stops in between, the next
// start brings it back (restoreClaudeDesktopEntry). Returns { written } or { failed: code }.
const claudeDesktopEntryFile = () => path.join(paths.generated, 'claude-component-entry.json');
const claudeDesktopEntryStored = async want => sameMcpEntry((await claudeUserMcpServers()).servers[DESKTOP_MCP_SERVER_ID], want);
async function writeClaudeDesktopEntry(config, want) {
  await DesktopShell.runProcess(config.claudePath, ['mcp', 'add-json', DESKTOP_MCP_SERVER_ID, JSON.stringify(want), '-s', 'user'], { timeoutMs: 20000 }).catch(() => null);
  return claudeDesktopEntryStored(want);
}
function rewriteClaudeDesktopEntry() {
  return runKeyedChain(claudeMcpSyncChains, 'user', async () => {
    const config = await readConfig(), gap = await claudeDesktopEntryGap(config);
    if (!gap) return { written: false };
    // Through a .cmd, Windows would put the value of a variable in the place of %NAME%.
    if (startsBatchFile(config.claudePath) && /%[^%]+%/.test(JSON.stringify(gap.want))) return { failed: 'component_entry.unchanged' };
    await ensureDirs(); await atomicWriteJson(claudeDesktopEntryFile(), gap.want);
    await DesktopShell.runProcess(config.claudePath, ['mcp', 'remove', DESKTOP_MCP_SERVER_ID, '-s', 'user'], { timeoutMs: 20000 }).catch(() => null);
    const old = { ...gap.have, args: gap.have.args || [] }, written = await writeClaudeDesktopEntry(config, gap.want);
    if (!written && !await claudeDesktopEntryStored(old) && !await writeClaudeDesktopEntry(config, old)) return { failed: 'component_entry.lost' };
    await fsp.rm(claudeDesktopEntryFile(), { force: true });
    return written ? { written } : { failed: 'component_entry.unchanged' };
  });
}
// true: the entry of an interrupted attempt still waits. Nothing else may take its place then, or the user's own values are lost.
async function restoreClaudeDesktopEntry(config) {
  let text; try { text = await readForUpdate(claudeDesktopEntryFile()); } catch { return true; }   // there, but not readable at the moment
  const want = safeJsonParse(text || '', null);
  if (!want?.command) return false;
  if (!(await claudeUserMcpServers()).servers[DESKTOP_MCP_SERVER_ID] && !await writeClaudeDesktopEntry(config, want)) return true;
  await fsp.rm(claudeDesktopEntryFile(), { force: true });
  return false;
}

// A connector was added, changed, switched, removed or imported: Claude Code's own settings follow at once, for it also starts the
// connector when it is used without Ruyi. Nobody has to wait for it (one start of its program for every new entry).
async function connectorsToClis(config) {
  void syncMcpServersToClaude(config).catch(() => {});
}

// What takes back the entries that earlier versions wrote into the settings file of Kimi Code (13bx) runs one at a time on this.
const connectorFileChains = new Map();

// 启动时自动映射本机 Claude Code 的 MCP(读 ~/.claude.json 的 mcpServers)进 Ruyi 的 externalMcpServers。
// 与 syncMcpServersToClaude(把 Ruyi 的同步到 Claude)互为逆方向:这里是把 Claude 原生注册的拉回 Ruyi。
// 安全约束:① 只加 missing(已存在 id 跳过,不覆盖用户在 Ruyi 里的显式配置);② dismissedMcpIds 里的 id 跳过
// (用户已从 Ruyi 删除,不自动回来);③ unsupported 条目跳过;④ 全程 try/catch,失败仅审计不阻断 boot。
// 幂等:第二次启动时已导入的 id 都成 conflict -> 跳过,零写入。
async function autoImportClaudeCodeMcp(config) {
  try {
    if (!config || config.autoImportClaudeCodeMcp === false) return { added: 0, config };
    // W2 迁移中心:来源从「只认 ~/.claude.json」扩到 Claude Code / Codex / Kimi Code 三家(agentMcpImportSources,
    // 顺序即优先级:同 id 先到先得)。逐条判定与迁移中心的「可导入/已导入/已忽略」同一个函数
    // (classifyAgentMcpCandidate):保留 id、toolbox- 前缀、dismissed、如意自己的入口、Kimi 里如意自己
    // 同步过去的条目,一律不导。
    const sources = agentMcpImportSources();
    const managedKimi = await kimiMcpManagedIds();
    // 117n-M2:扫描 + 合并 + 落盘整段进 mutateConfig 的临界区(此前是裸 readConfig 之外的
    // read-modify-write:boot 期这一写与并发的 /api/config 保存互相吞字段)。conflict/dismissed
    // 的判据一律用锁内刚读到的 current,不用调用方传进来的可能已陈旧的 config。
    const r = await mutateConfig(async (current) => {
      const list = Array.isArray(current.externalMcpServers) ? current.externalMcpServers.slice() : [];
      const view = { externalMcpServers: list, dismissedMcpIds: Array.isArray(current.dismissedMcpIds) ? current.dismissedMcpIds : [] };
      const added = [];
      const bySource = [];
      for (const src of sources) {
        const { servers, errors } = await scanMcpSources([src.file], view);
        // scanMcpSources 把"文件不存在/无 mcpServers 字段"也作为 error 返回 -- 这两者是预期情况
        // (用户没装该工具或没配 MCP),静默合理。但"文件过大(>256KB)/JSON 解析失败"是真问题,
        // 静默吞掉会让自动导入不工作且零诊断(重度用户的 ~/.claude.json projects 字段可超 256KB)。
        // 故:非预期 error 走审计,让用户/开发者能定位"为什么没自动导入"。
        if (Array.isArray(errors)) {
          for (const e of errors) {
            const msg = String((e && e.error) || '');
            if (!msg || msg.includes('文件不存在') || msg.includes('未找到 mcpServers') || msg.includes('未知格式')) continue; // 预期,跳过
            try { logEvent({ kind: 'mcp_auto_import_scan_error', origin: src.origin, path: String((e && e.path) || src.file), error: msg }); } catch { /* logging must never re-throw */ }
          }
        }
        const ids = [];
        for (const raw of servers) {
          if (classifyAgentMcpCandidate(raw, src.origin, view, managedKimi).status !== 'importable') continue;
          // 122-§2.6:打来源标记。这一条是「从 Claude Code(或 Codex / Kimi)导进来的」,反向同步据此跳过它 ——
          // 否则用户在那边删掉一个连接器,下次启动 Ruyi 又把它写回去(§13.17 真机 ~/.claude.json 被夹具污染三次,
          // 病根就是这条闭环)。import-folder / import-config 是用户主动导,不打标。
          const srv = sanitizeExternalMcpServer({ ...raw, origin: src.origin });
          if (!srv) continue;
          list.push(srv); added.push(srv.id); ids.push(srv.id);
        }
        if (ids.length) bySource.push({ origin: src.origin, source: src.file, ids });
      }
      if (!added.length) return { abort: null }; // 零新增 -> 不落盘(与修前 return 前不写盘等价)
      current.externalMcpServers = list;
      return { value: { added, bySource } };
    });
    if (!r.ok) return { added: 0, config: r.config };
    const next = r.config; const { added, bySource } = r.value;
    // 122-§2.5:这里原本 `await generateMcpConfig(next.mcpCommandMode)` —— 它内部 resolveExternalMcpServers
    // → detectDesktopMcp → pickPython 会在【listen 之前】付一整轮探针(冷缓存本机实测 ~2 s),而本函数是 boot
    // 唯一被 await 的调用点。已挪到 13-http-router 的 listen 之后那个 setImmediate 段里统一重生成;
    // 其余调用方(/api/status、/api/mcp、起 claude 前)本来就各自现调 generateMcpConfig,不依赖这一发。
    for (const row of bySource) logEvent({ kind: 'mcp_auto_import', origin: row.origin, source: row.source, added: row.ids.length, ids: row.ids });
    return { added: added.length, ids: added, bySource, config: next };
  } catch (e) {
    try { logEvent({ kind: 'mcp_auto_import_error', error: (e && e.message) || String(e) }); } catch { /* logging must never re-throw */ }
    return { added: 0, error: (e && e.message) || String(e), config };
  }
}

// W2 迁移中心:MCP 自动导入的三个来源(顺序即优先级)。路径一律经 agentCliHomes() 现算,测试隔离家即生效。
function agentMcpImportSources() {
  const homes = agentCliHomes();
  return [
    { origin: 'claude-code', label: 'Claude Code', file: homes.claudeJson },
    { origin: 'codex', label: 'Codex', file: path.join(homes.codex, 'config.toml') },
    { origin: 'kimi', label: 'Kimi Code', file: path.join(homes.kimi, 'mcp.json') },
  ];
}
// Kimi 的 mcp.json 里有一部分是如意(3.3 及更早)自己写过去的(所有权记在 <data>/kimi-mcp-sync.json)。
// 那些不是「Kimi 的连接器」,导回来就是如意连如意的回环 —— 一律排除。
async function kimiMcpManagedIds() {
  try {
    const sc = safeJsonParse(await fsp.readFile(path.join(paths.data, 'kimi-mcp-sync.json'), 'utf8'), null);
    return new Set(sc && Array.isArray(sc.managedIds) ? sc.managedIds.map(String) : []);
  } catch { return new Set(); }
}
// 别的 CLI 里登记的「如意自己」(权限桥 / MCP 入口):命令或参数指向某个如意包的 app/server.js,或命令就是
// Ruyi.exe。导进来等于如意连自己,一律跳过。
function looksLikeRuyiSelfMcp(raw) {
  const parts = [raw && raw.command, ...((raw && Array.isArray(raw.args)) ? raw.args : [])].map(x => String(x || '').trim());
  for (const p of parts) {
    if (/(^|[\\/])ruyi(-workbench)?\.exe$/i.test(p)) return true;
    if (/[\\/]app[\\/]server\.js$/i.test(p) && path.isAbsolute(p) && findRuyiPackageRootFor(p)) return true;
  }
  return false;
}
// 一条外部候选的判定(自动导入与迁移中心的逐项状态共用一个判据,两边不会说两套话)。
//   status: 'importable' 可导入 | 'imported' 如意里已有同 id | 'dismissed' 用户删过 | 'skipped' 不该导(reason 说为什么)
// view = { externalMcpServers, dismissedMcpIds };managedKimi = kimiMcpManagedIds() 的结果(只对 kimi 来源有意义)。
function classifyAgentMcpCandidate(raw, origin, view, managedKimi) {
  const id = String((raw && raw.id) || '');
  if (!raw || !id) return { status: 'skipped', reason: 'invalid' };
  // Ruyi 保留 id:绝不能作为外部服务器导入(否则与内部桥/桌面内置连接器同 id 冲突)。
  //   ruyi(3.0 前叫 win-claude-workbench)= 工作台自有权限桥(generateMcpConfig 永远单独注入,不在 externalMcpServers);
  //   ai-computer-control   = 桌面控制内置连接器(detectDesktopMcp 单独探测,mcpConnectorMutateError 视为 builtin)。
  if (isRuyiMcpServerId(id) || id === 'ai-computer-control') return { status: 'skipped', reason: 'reserved' };
  if (isToolboxServerId(id)) return { status: 'skipped', reason: 'toolbox' }; // toolbox- 前缀归自动发现所有:老版本同步过去的残留不导回来
  if (origin === 'kimi' && managedKimi && managedKimi.has(id)) return { status: 'skipped', reason: 'ruyi-managed' };
  const list = view && Array.isArray(view.externalMcpServers) ? view.externalMcpServers : [];
  if (list.some(s => s && s.id === id)) return { status: 'imported', reason: '' }; // 已在 config -> 不覆盖
  if (raw.unsupported) return { status: 'skipped', reason: 'unsupported' }; // 远程缺 url 等无效条目
  if (looksLikeRuyiSelfMcp(raw)) return { status: 'skipped', reason: 'ruyi-self' };
  const dismissed = view && Array.isArray(view.dismissedMcpIds) ? view.dismissedMcpIds : [];
  if (dismissed.includes(id)) return { status: 'dismissed', reason: '' }; // 用户已删 -> 不自动回来
  return { status: 'importable', reason: '' };
}

// 架构还债批 3·B: .cmd/.bat 包装(batchSafeSpawn)与 cmd8191 整行预算抽至 01d-win-cmdline.js。
programsOfRuyi([RUYI_VENDOR_BIN_ON_PATH, BUNDLED_PYTHON_RUNTIME && path.dirname(BUNDLED_PYTHON_RUNTIME)]);   // 00c: these stay usable when the package itself is the work folder

// ============================================================================
// P1(cmd8191 根治): npm 版 Claude Code 的 claude.cmd 只是 4 行 shim —— 内容即转发到同目录
// node_modules/@anthropic-ai/claude-code/bin/claude.exe(真身,Bun 单文件原生二进制)。经 cmd.exe
// 启动有 8191 字符整行硬上限(技能索引事故根因);直启 exe 走 CreateProcess(32767,4 倍余量),
// 且 %VAR%/! 延迟展开被 cmd 吃掉、cmd 层 GBK 错误面、taskkill 多一层遗孤窗口整类消失(实测:
// 事故规模 11K append 直启逐字回传 %USERPROFILE%/!DELAYED! 未展开;同参 cmd 包装 25ms 内复现
// 「命令行太长。」)。凡是要 spawn 的 claude 启动器,若指向可解析的 npm shim 就换成真身 exe;
// 解析不出(老布局/非 npm 安装/探测失败)原样返回 —— 行为逐字节不变,纯升级。cmdLineBudgetFor
// 按扩展名分档,解析到 .exe 后整行预算自动 7900 → 32000,cmdlineGuard 降级阶梯自然近乎不再触发。
// 运行时解析,调用方不改写持久化配置:配置里仍是 claude.cmd,exe 消失时下次解析自动回落 shim,
// 不留死配置。结果按启动器字符串 memoize(与 detectClaudePath 同 TTL),normalizeConfig 热路径零探测。
const CLAUDE_NPM_EXE_REL = path.join('node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
let _launcherResolveCache = new Map(); // launcher 字符串 → { at, value }
// 定位 shim 同目录下的真身 claude.exe(纯文件系统,不起进程):含目录分隔符的按路径 resolve;裸名字(claude.cmd)
// 沿 PATH 逐目录找。找不到返回空串。
function claudeShimExeFor(p) {
  let shim = '';
  if (/[\\/]/.test(p) || path.isAbsolute(p)) {
    shim = path.resolve(p);
  } else {
    for (const dir of programFolders({ everywhere: true })) {
      const cand = path.join(dir, p);
      if (fs.existsSync(cand)) { shim = cand; break; }
    }
  }
  if (!shim || !fs.existsSync(shim)) return '';
  const exe = path.join(path.dirname(shim), CLAUDE_NPM_EXE_REL);
  return fs.existsSync(exe) ? exe : '';
}
function rememberClaudeLauncher(p, value) {
  if (_launcherResolveCache.size > 32) _launcherResolveCache = new Map(); // 防无界(实际路径集合极小)
  _launcherResolveCache.set(p, { at: Date.now(), value });
}
function resolveClaudeLauncher(launcher) {
  const p = String(launcher || '').trim();
  if (!p || process.platform !== 'win32' || !isBatchLauncher(p)) return launcher;
  const hit = _launcherResolveCache.get(p);
  if (hit) {
    // 128f-⑬:过期【不再当场重探】—— normalizeConfig 在每一次 readConfig 里都走到这里,当场 spawnSync 就是把整个
    // 服务钉住一发「claude.exe --version」。先答上一次的结果,后台重探,探完换上(见 detectClaudePath 头注)。
    if ((Date.now() - hit.at) >= CLAUDEPATH_CACHE_MS) refreshInBackground('launcher:' + p, () => resolveClaudeLauncherAsync(launcher, { force: true }));
    return hit.value;
  }
  if (bootCliPathProbes) {
    // A running server never starts the check here. Preserve the configured launcher until its real
    // executable check completes; config reads that follow wait for the async check.
    rememberClaudeLauncher(p, launcher);
    queueBootCliPathProbe(() => resolveClaudeLauncherAsync(launcher, { force: true }));
    return launcher;
  }
  let value = launcher; // 默认:原样返回(解析不出 = 保持现状)
  try {
    const exe = claudeShimExeFor(p);
    if (exe) {
      // 真身探测:--version 能跑通才接管(防半截 npm 安装留下坏 exe);失败保持 shim 回退。
      const ok = cp.spawnSync(exe, ['--version'], { stdio: 'ignore', windowsHide: true, timeout: 4000 });
      if (!ok.error && ok.status !== null) value = exe;
    }
  } catch { /* 解析失败 = 保持原启动器 */ }
  rememberClaudeLauncher(p, value);
  return value;
}
// 同一件事的异步版(后台重探用):判据逐字相同,只是「--version」那一发不占事件循环。
async function resolveClaudeLauncherAsync(launcher, { force = false } = {}) {
  const p = String(launcher || '').trim();
  if (!p || process.platform !== 'win32' || !isBatchLauncher(p)) return launcher;
  const hit = _launcherResolveCache.get(p);
  if (hit && !force && (Date.now() - hit.at) < CLAUDEPATH_CACHE_MS) return hit.value;
  const generation = _cliProbeGeneration;
  let value = launcher;
  try {
    const exe = claudeShimExeFor(p);
    if (exe) {
      const ok = await spawnProbeAsync(exe, ['--version']);
      if (!ok.error && ok.status !== null) value = exe;
    }
  } catch { /* 同上 */ }
  if (generation === _cliProbeGeneration) rememberClaudeLauncher(p, value);
  return value;
}

function claudeInstallCandidates() {
  const home = os.homedir();
  const env = process.env;
  const dirs = [
    env.APPDATA && path.join(env.APPDATA, 'npm'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'claude'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'claude-code'),
    env.ProgramFiles && path.join(env.ProgramFiles, 'Claude'),
    env.ProgramFiles && path.join(env.ProgramFiles, 'nodejs'),
    home && path.join(home, '.claude', 'local'),
    home && path.join(home, 'AppData', 'Roaming', 'npm'),
  ].filter(Boolean);
  const names = ['claude.cmd', 'claude.exe', 'claude.bat', 'claude'];
  const out = [];
  for (const dir of dirs) {
    for (const n of names) out.push(path.join(dir, n));
  }
  return out;
}

// v1.0-S7 (perf): detectClaudePath spawnSync-probes for `claude` (up to several launches, each with a 4s
// timeout). It was called from defaultConfig(), which normalizeConfig() spreads on EVERY readConfig() — so
// the (blocking) probe ran repeatedly, twice per startup (readConfig + generateMcpConfig) and on every
// config read thereafter. The RESULT is stable within a process run, so memoize it. This collapses the
// startup cost to a single probe and makes all later readConfig() calls probe-free. A short TTL lets a
// long-lived server re-detect a claude installed after boot without ever re-probing on the hot path.
// (baseline S7: ~27ms/call on this machine where claude.cmd resolves; the worst case — a hung claude.cmd —
// would otherwise cost up to ~4s PER readConfig; memoization bounds it to once per TTL window.)
//
// 128f-⑬(mission-index-scale (e)/(f) 取证时 CPU 剖面挖出来的;用户 2026-09-19「删除线程没有及时的界面反馈」那一刻
// 真机上也撞见了它 —— DELETE 与同时在飞的四发请求一起卡了 1.9 s):上面那句「once per TTL window」就是毛病所在。
// 过期之后的第一次 readConfig 仍然【同步】探一整轮(claude 与 kimi 两支,每个候选一次 node 冷启动,最多 4 s),
// 这期间事件循环被整个占住 —— 于是【大约每分钟一次】,赶上的那个请求以及同时在飞的所有请求、推送、计时器一起等。
// 修法:只有进程里还没有任何结果时同步探(启动那一次;设置里改了 CLI 路径之后那一次 —— 两处都要当场的答案);
// 过期之后先答旧值,后台异步重探(spawnProbeAsync,判据与同步那支逐字相同),探完换上。后台重探每一支同时只有一发,
// 探的途中又被「作废」(invalidate)了的那一发,结果不许回写(_cliProbeGeneration)。
// 测试口 WCW_TEST_CLI_PROBE_TTL_MS 把记忆期缩短(cli-probe-stall.e2e);产品里恒为 60 s。
let _claudePathProbe = null; // { at:number, value:string }
const CLAUDEPATH_CACHE_MS = (() => {
  const raw = Number(process.env.WCW_TEST_CLI_PROBE_TTL_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 60000;
})();
let _cliProbeGeneration = 0;   // 每次作废 +1;后台重探回来时代数变了就丢掉结果
const _cliProbeRefreshing = new Set();   // 正在后台重探的键(同一个键同时只有一发)
function refreshInBackground(key, probe) {
  if (_cliProbeRefreshing.has(key)) return false;
  _cliProbeRefreshing.add(key);
  Promise.resolve().then(probe).catch(() => {}).finally(() => { _cliProbeRefreshing.delete(key); });
  return true;
}
// 异步版的「跑一发 <cmd> --version 看退出码」:与各处 spawnSync 同一组参数(stdio 全忽略、隐藏窗口、超时即杀
// 直接子进程),回同形 { error, status } —— 超时被杀时 status 为 null,与 spawnSync 超时同判。
function spawnProbeAsync(command, args, spawnOpts = {}, timeout = 4000) {
  return new Promise(resolve => {
    let settled = false;
    const done = result => { if (!settled) { settled = true; resolve(result); } };
    let child = null;
    try {
      child = cp.spawn(programToStart(command, { everywhere: true }), args, { stdio: 'ignore', windowsHide: true, timeout, ...spawnOpts });
    } catch (error) { done({ error, status: null }); return; }
    child.once('error', error => done({ error, status: null }));
    child.once('close', code => done({ error: null, status: code }));
  });
}
function claudeProbeCandidates() {
  // 先 PATH 上的裸名(快、常见),再常见安装位置(必须真的存在才探)。
  const onPath = [process.env.CLAUDE_CLI_PATH, 'claude.cmd', 'claude.exe', 'claude'].filter(Boolean).map(command => ({ command, mustExist: false }));
  return [...onPath, ...claudeInstallCandidates().map(command => ({ command, mustExist: true }))];
}
// 慢不等于没有:文件在、「--version」在时限里没答上来(电脑正忙、杀软在扫),别的候选也都不行,就认它。修前当成没装,新线程就从收费的服务上开始。
const cliAnsweredLate = (command, mustExist, probed) => agentCliProbeVerdict(probed) === 'slow' && (mustExist || fs.existsSync(programToStart(command, { everywhere: true })));
function detectClaudePathUncached() {
  let late = '';
  for (const { command, mustExist } of claudeProbeCandidates()) {
    try {
      if (mustExist && !fs.existsSync(command)) continue;
      const s = batchSafeSpawn(command, ['--version'], { everywhere: true });
      const ok = cp.spawnSync(s.command, s.args, { stdio: 'ignore', windowsHide: true, timeout: 4000, ...launchOptions(s) });
      // 61-C6:批处理启动器(claude.cmd)经 cmd.exe 探,没装时 cmd 也有退出码(1 / 9009)—— 修前「有退出码就算探到」,
      // 没装 Claude Code 的机器也报「Claude Code: claude.cmd」。批处理要求退出码 0;直启的 exe 仍是有退出码即可。
      // 按【真正被启动的那个文件】判:裸名 claude 也会找到 claude.cmd,一个残留的坏启动器不能换个名字就算数。
      const found = !ok.error && ok.status !== null && (!startsBatchFile(command, { everywhere: true }) || ok.status === 0);
      // P1: shim(claude.cmd)命中时优先解析出真身 claude.exe(绕过 cmd.exe 8191 上限);解析不出原样返回。
      if (found) return resolveClaudeLauncher(command);
      if (!late && cliAnsweredLate(command, mustExist, ok)) late = command;
    } catch {
      // keep scanning
    }
  }
  return late && resolveClaudeLauncher(late);
}
async function detectClaudePathUncachedAsync() {
  let late = '';
  for (const { command, mustExist } of claudeProbeCandidates()) {
    try {
      if (mustExist && !fs.existsSync(command)) continue;
      const s = batchSafeSpawn(command, ['--version'], { everywhere: true });
      const ok = await spawnProbeAsync(s.command, s.args, launchOptions(s));
      // 判据与同步版逐字相同(61-C6:批处理启动器要求退出码 0)。
      if (!ok.error && ok.status !== null && (!startsBatchFile(command, { everywhere: true }) || ok.status === 0)) return await resolveClaudeLauncherAsync(command);
      if (!late && cliAnsweredLate(command, mustExist, ok)) late = command;
    } catch {
      // keep scanning
    }
  }
  return late && await resolveClaudeLauncherAsync(late);
}
function detectClaudePath() {
  if (_claudePathProbe) {
    if ((Date.now() - _claudePathProbe.at) >= CLAUDEPATH_CACHE_MS) {
      refreshInBackground('claude', async () => {
        const generation = _cliProbeGeneration;
        const value = await detectClaudePathUncachedAsync();
        if (generation === _cliProbeGeneration) _claudePathProbe = { at: Date.now(), value };
      });
    }
    return _claudePathProbe.value;
  }
  const value = detectClaudePathUncached();
  _claudePathProbe = { at: Date.now(), value };
  return value;
}
// v1.0-S7: let a settings save / explicit "re-detect CLI" action force a fresh probe (e.g. the user just
// installed the CLI). Exported for the doctor/status path — a no-op if never called.
function invalidateClaudePathCache() { _claudePathProbe = null; _cliProbeGeneration += 1; }
// 服务在跑时的「重新找一遍」:找的途中别人照旧拿到上一次的结果,找完换上。清成 null 会让下一次读配置同步地起一轮 CLI。
async function redetectClaudePath() {
  const generation = ++_cliProbeGeneration;
  if (_claudePathProbe) _claudePathProbe.at = Date.now();   // 找的途中不再另起一趟过期重探
  const value = await detectClaudePathUncachedAsync();
  if (generation === _cliProbeGeneration) _claudePathProbe = { at: Date.now(), value };
}

// Agent CLI 类型登记表 AGENT_CLI_TYPES 与归一 normalizeAgentCliType / isAgentCliType 在 01f-agent-cli-types.js(零出边,
// 02e 也要用)。登记项里要用本模块实现的钩子,经下面这个宿主拿 —— 01f 自己不引用 01 的符号。
const AGENT_CLI_HOST = Object.freeze({
  detectClaudePath: () => detectClaudePath(),
});

let bootCliPathProbes = null; // Only initialized by a real serve startup, never by config reads.
function queueBootCliPathProbe(probe) {
  const state = bootCliPathProbes;
  const job = Promise.resolve().then(probe).catch(() => {}).finally(() => state.pending.delete(job));
  state.pending.add(job);
}
function beginBootCliPathProbes() {
  if (bootCliPathProbes) return;
  bootCliPathProbes = { beforeListen: true, pending: new Set() };
  try { workFoldersOfSettings(safeJsonParse(fs.readFileSync(paths.config, 'utf8'), null)); } catch { /* no settings yet */ }   // the probes start before the first readConfig
  const generation = _cliProbeGeneration;
  if (!_claudePathProbe) {
    _claudePathProbe = { at: Date.now(), value: '' };
    queueBootCliPathProbe(async () => {
      const value = await detectClaudePathUncachedAsync();
      if (generation === _cliProbeGeneration) _claudePathProbe = { at: Date.now(), value };
    });
  }
}
function finishBootCliPathProbes() {
  if (bootCliPathProbes) bootCliPathProbes.beforeListen = false;
}
// 150 S17:开机首批 CLI 路径探测(含探测途中追加的启动器核验)是否还在飞。只在 listen 之后才有意义 ——
// listen 之前的读本来就不等(开机视图)。readConfig({ cliPaths: 'provisional' }) 的调用方据此决定拿到的是不是开机视图。
function bootCliPathProbesPending() {
  return !!(bootCliPathProbes && !bootCliPathProbes.beforeListen && bootCliPathProbes.pending.size);
}
async function waitForBootCliPathProbes() {
  // Launcher verification discovered during a boot read can add another job while
  // the first checks are in flight. Wait for the whole set, not just one snapshot.
  while (bootCliPathProbes?.pending.size) await Promise.all([...bootCliPathProbes.pending]);
}

function agentCliProbeSpawn(command) {
  const isScript = /\.cjs$/i.test(command);
  return isScript ? { command: process.execPath, args: [command, '--version'], opts: {} } : batchSafeSpawn(command, ['--version'], { everywhere: true });
}
// 探测结果三态('ok' | 'missing' | 'slow')。spawnProbeAsync 带 timeout 选项:到点 Node 杀掉子进程,close 事件给
// status=null 且【没有 error】—— 与「启动器根本起不来」(spawn 的 'error':ENOENT/EACCES…)、「--version 退出码非 0」
// (装坏了/不是 CLI)都区分得开。慢(CLI 冷启动、杀软扫描、网络盘)不等于不存在,回合入口不能因此报「未检测到 CLI」。
function agentCliProbeVerdict(result) {
  if (result && result.error) return result.error.code === 'ETIMEDOUT' ? 'slow' : 'missing';
  if (result && result.status === 0) return 'ok';
  if (result && result.status === null) return 'slow';
  return 'missing';
}
async function probeAgentCliLauncherVerdictAsync(command) {
  if (!command) return 'missing';
  try {
    const s = agentCliProbeSpawn(command);
    return agentCliProbeVerdict(await spawnProbeAsync(s.command, s.args, launchOptions(s)));
  } catch { return 'missing'; }
}
async function probeAgentCliLauncherAsync(command) {   // 128f-⑬:后台重探用(只有 'ok' 为真)
  return (await probeAgentCliLauncherVerdictAsync(command)) === 'ok';
}
function selectedAgentCli(config) {
  const meta = AGENT_CLI_TYPES[normalizeAgentCliType(config && config.agentCliType)];
  const detected = meta.detectPath(AGENT_CLI_HOST);
  return { ...meta, path: meta.retired ? '' : String(config && config[meta.pathKey] || detected || ''), detected };   // a path typed in for a retired program starts nothing
}
// 未登记的类型同 selectedAgentCli 口径归到 claude(即 batchSafeSpawn)。
function prepareAgentCliSpawn(type, command, args, at) {
  const argv = Array.isArray(args) ? args : [];
  return AGENT_CLI_TYPES[normalizeAgentCliType(type)].prepareSpawn(AGENT_CLI_HOST, command, argv, at);
}
// 128f-⑬:健康检查那一项「选中的 CLI 起不起得来」。修前 computeHealth 每一次都【同步】跑一遍「<cli> --version」、不记忆 ——
// 而 /api/status 每换一次线程就调一次(session-experience openSession),于是换线程这个动作每次都把整个服务钉住一次
// CLI 冷启动。改成异步、按启动器记 60 s(与路径探测同一个记忆期、同一个作废口)。
const _agentCliLauncherOk = new Map();   // command -> { at, value }
async function probeAgentCliLauncherRemembered(command) {
  const generation = _cliProbeGeneration;
  const value = await probeAgentCliLauncherAsync(command);
  if (generation === _cliProbeGeneration) {
    if (_agentCliLauncherOk.size > 32) _agentCliLauncherOk.clear();
    _agentCliLauncherOk.set(command, { at: Date.now(), value });
  }
  return value;
}
async function agentCliLauncherOk(command) {
  if (!command) return false;
  const hit = _agentCliLauncherOk.get(command);
  if (hit) {
    // 过期同样先答上一次的结果、后台重探(与路径探测同一条纪律):/api/status 自己也不该每分钟慢一次 CLI 冷启动。
    if (Date.now() - hit.at >= CLAUDEPATH_CACHE_MS) refreshInBackground('launcher-ok:' + command, () => probeAgentCliLauncherRemembered(command));
    return hit.value;
  }
  return probeAgentCliLauncherRemembered(command);
}
// The same question for the page (/api/status), which must not wait for a program that takes its time: null = still looking.
// One look at a time per launcher; a program that answers within AGENT_CLI_STATUS_WAIT_MS is reported at the first asking.
const AGENT_CLI_STATUS_WAIT_MS = 1000;
const _agentCliLauncherLooks = new Map();   // command -> promise of the look that runs now
async function agentCliLauncherOkSoon(command) {
  if (!command || _agentCliLauncherOk.has(command)) return agentCliLauncherOk(command);
  let look = _agentCliLauncherLooks.get(command);
  if (!look) {
    look = probeAgentCliLauncherRemembered(command).catch(() => false).finally(() => _agentCliLauncherLooks.delete(command));
    _agentCliLauncherLooks.set(command, look);
  }
  let timer;
  try { return await Promise.race([look, new Promise(resolve => { timer = setTimeout(() => resolve(null), AGENT_CLI_STATUS_WAIT_MS); })]); }
  finally { clearTimeout(timer); }
}
// 回合入口(05 runClaudeTurn)问「选中的 CLI 启动器能不能用」。修前直接 spawnSync「<cli> --version」
// (最长 4 s):每个回合都把整个事件循环钉住一次,超时还被当成「未检测到 CLI」把用户的输入挡在门外。现在:
//   · 异步探(不钉事件循环);
//   · 只有判定「缺失」(起不来 / 退出码非 0)才拒绝回合,超时算「在,只是慢」放行 —— 真起不来,后面的 spawn 自己会报;
//   · 「在」(含慢)的结果按 60 s 记忆(与路径探测同一个记忆期与作废口);【缺失不记】,用户刚装好 CLI 要立刻就能用。
const _agentCliLauncherPresent = new Map();   // command -> 记下「在」的时刻
async function agentCliLauncherUsable(command) {
  if (!command) return false;
  const at = _agentCliLauncherPresent.get(command);
  if (at !== undefined && Date.now() - at < CLAUDEPATH_CACHE_MS) return true;
  const generation = _cliProbeGeneration;
  const verdict = await probeAgentCliLauncherVerdictAsync(command);
  if (verdict === 'missing') { _agentCliLauncherPresent.delete(command); return false; }
  if (generation === _cliProbeGeneration) {
    if (_agentCliLauncherPresent.size > 32) _agentCliLauncherPresent.clear();
    _agentCliLauncherPresent.set(command, Date.now());
  }
  return true;
}
function invalidateAgentCliPathCaches() { invalidateClaudePathCache(); _agentCliLauncherOk.clear(); _agentCliLauncherPresent.clear(); }
async function refreshAgentCliPaths() { _agentCliLauncherOk.clear(); _agentCliLauncherPresent.clear(); await redetectClaudePath(); }

// Claude Code normally writes UTF-8, but its Windows launcher can forward a local
// command failure in the active ANSI code page.  Decode GB18030 only after UTF-8
// proves invalid; this keeps normal CLI diagnostics byte-for-byte unchanged while
// making the actionable error readable for Chinese Windows installs.
//
// hunt2-engines#8:按块独立解码会把「块边界切在一个汉字中间」的正常 UTF-8 误判成非法,再按 GB18030 解出一串乱码。
// 子进程的一条流(stderr)请传同一个状态对象 stream(调用方给一个 {} 即可):UTF-8 走 StringDecoder(被切开的尾字节
// 留到下一块再解);只有 UTF-8 真的非法时才整流切到 GB18030(同样是流式解码器)。流结束时传 chunk=null 冲出残字节。
// 不传 stream 时行为与修前逐字节相同(一次性整段解码的调用点)。
function decodeClaudeCliText(chunk, stream) {
  if (stream && typeof stream === 'object') return decodeClaudeCliStream(chunk, stream);
  const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk || '');
  if (!bytes.length) return '';
  const utf8 = bytes.toString('utf8');
  if (!utf8.includes('\uFFFD')) return utf8;
  try {
    const decoded = new TextDecoder('gb18030', { fatal: true }).decode(bytes);
    return decoded || utf8;
  } catch {
    return utf8;
  }
}

function decodeClaudeCliStream(chunk, stream) {
  if (!stream.utf8) stream.utf8 = new StringDecoder('utf8');
  if (chunk === null) {
    const rest = stream.gb ? stream.gb.decode() : stream.utf8.end();
    stream.gb = null;
    return rest;
  }
  const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk || '');
  if (!bytes.length) return '';
  if (stream.gb) {
    try { return stream.gb.decode(bytes, { stream: true }); } catch { stream.gb = null; return bytes.toString('utf8'); }
  }
  const utf8 = stream.utf8.write(bytes);
  if (!utf8.includes('\uFFFD')) return utf8;
  try {
    const gb = new TextDecoder('gb18030', { fatal: true });
    const decoded = gb.decode(bytes, { stream: true });
    stream.gb = gb;
    return decoded || utf8;
  } catch {
    return utf8;
  }
}

// Kimi's official Claude Code setup uses the /coding/ endpoint (including its trailing
// slash) and requires Claude's internal role aliases to resolve to a Kimi model.  Do
// not apply this to generic Anthropic-compatible endpoints: their aliases can have
// vendor-specific meanings.
function isKimiCodingEndpoint(base) {
  try {
    const url = new URL(String(base || '').trim());
    return url.hostname.toLowerCase() === 'api.kimi.com' && url.pathname.replace(/\/+$/, '') === '/coding';
  } catch {
    return false;
  }
}

// Third-party Anthropic-compatible endpoint (e.g. a vendor Coding Plan) config → env overrides.
// Only returns keys the user actually configured in modelsApiBase/modelsApiKey/model — an unconfigured
// field leaves whatever the OS/shell env already has untouched, so an install with no third-party setup
// behaves exactly as before. Config wins over a stale inherited env var so a hot model/endpoint switch in
// the UI can't be silently shadowed by an old `setx`-set value (previously these fields only fed the
// model-LIST discovery probe, never the actually-spawned CLI child — this is the fix for that gap).
// authMode picks which auth header the CLI sees: 'bearer' -> ANTHROPIC_AUTH_TOKEN only (required by Ark
// Coding Plan), 'x-api-key' -> ANTHROPIC_API_KEY only (Anthropic official protocol), 'auto' sets both (a
// safe hedge for an unspecified vendor, matching this function's pre-existing dual-header behavior). When
// a key is configured, the OTHER header is force-cleared — per this project's own admin guide, having both
// present at once makes the CLI pick the wrong auth scheme.
function buildClaudeCliEnv(config) {
  const env = {};
  // Preserve a trailing slash: Kimi's documented Claude Code endpoint is /coding/.
  const base = String((config && config.modelsApiBase) || '').trim();
  const kimiCoding = isKimiCodingEndpoint(base);
  if (base) {
    env.ANTHROPIC_BASE_URL = base;
    // A custom endpoint is moot if the CLI is routed to Bedrock/Vertex instead — both ignore
    // ANTHROPIC_BASE_URL entirely. Clear them so a configured third-party endpoint always wins.
    env.CLAUDE_CODE_USE_BEDROCK = '';
    env.CLAUDE_CODE_USE_VERTEX = '';
  }
  const key = String((config && config.modelsApiKey) || '').trim();
  if (key) {
    const configuredMode = ['bearer', 'x-api-key'].includes(config && config.claudeAuthMode) ? config.claudeAuthMode : 'auto';
    // Kimi documents ANTHROPIC_API_KEY; sending a second auth scheme can make a
    // newer Claude CLI pick a credential path the proxy does not expect.
    const mode = kimiCoding && configuredMode === 'auto' ? 'x-api-key' : configuredMode;
    if (mode === 'bearer') { env.ANTHROPIC_AUTH_TOKEN = key; env.ANTHROPIC_API_KEY = ''; }
    else if (mode === 'x-api-key') { env.ANTHROPIC_API_KEY = key; env.ANTHROPIC_AUTH_TOKEN = ''; }
    else { env.ANTHROPIC_AUTH_TOKEN = key; env.ANTHROPIC_API_KEY = key; }
  }
  const model = String((config && config.model) || '').trim();
  if (model) {
    env.ANTHROPIC_MODEL = model;
    if (kimiCoding) {
      // A native Agent may ask Claude Code for a fast/default family even when the
      // primary model is overridden.  Route every family to the user's selected
      // entitled Kimi model instead of falling back to an unavailable Claude id.
      env.ANTHROPIC_DEFAULT_FABLE_MODEL = model;
      env.ANTHROPIC_DEFAULT_OPUS_MODEL = model;
      env.ANTHROPIC_DEFAULT_SONNET_MODEL = model;
      env.ANTHROPIC_DEFAULT_HAIKU_MODEL = model;
      env.ANTHROPIC_SMALL_FAST_MODEL = model;
      env.CLAUDE_CODE_SUBAGENT_MODEL = model;
    }
  }
  return env;
}
// The full env a Claude CLI child (or the model-discovery probe) should see: the process's own env,
// overlaid with the config-driven overrides above. Single source of truth so runClaudeTurn (the real
// spawn) and fetchProxyModels (the model-list probe) can never drift apart on which endpoint is "live".
function effectiveAnthropicEnv(config) {
  return { ...process.env, ...buildClaudeCliEnv(config) };
}

function externalServerJs() {
  const p = path.join(externalRoot(), 'app', 'server.js');
  return fs.existsSync(p) ? p : '';
}

function bundledNodeExe() {
  const p = path.join(externalRoot(), 'runtime', 'node', 'node.exe');
  if (fs.existsSync(p)) return p;
  // When we are already running under node (not the pkg exe), process.execPath IS a node binary.
  if (!isPkg()) return process.execPath;
  return '';
}

// Decide which command a spawned "mcp" stdio server should use. Preferring the node runtime +
// external server.js keeps the MCP server on the *overlaid* source, so new tools (e.g. the
// permission bridge) work without rebuilding the baked exe. mode: auto | node | exe.
function commandForSelfMcp(mode = 'auto') {
  const serverJs = externalServerJs();
  const nodeExe = bundledNodeExe();
  const canNode = Boolean(serverJs && nodeExe);
  if (mode === 'node' && canNode) return { command: nodeExe, args: [serverJs, 'mcp'], via: 'node' };
  if (mode === 'exe') {
    if (isPkg()) return { command: process.execPath, args: ['mcp'], via: 'exe' };
    return { command: process.execPath, args: [path.resolve(__filename), 'mcp'], via: 'node' };
  }
  // auto: prefer node+server.js overlay, then baked exe, then this script under node.
  if (canNode) return { command: nodeExe, args: [serverJs, 'mcp'], via: 'node' };
  if (isPkg()) return { command: process.execPath, args: ['mcp'], via: 'exe' };
  return { command: process.execPath, args: [path.resolve(__filename), 'mcp'], via: 'node' };
}

// --- v0.7d: locate the user's ai-computer-control desktop MCP (Windows control FastMCP). ---
// A python.exe merely existing is not enough: older offline bundles can contain a raw embedded interpreter
// without the MCP package. Verify imports once, cache the result, and prefer a Full runtime whose WinSDK
// OCR projections really import. A core-only source environment remains a last-resort degraded fallback.
const DESKTOP_PYTHON_PROBE_TIMEOUT_MS = 5000;
const DESKTOP_PYTHON_OK_CACHE_MS = 5 * 60 * 1000;
const DESKTOP_PYTHON_MISS_CACHE_MS = 15000;
const DESKTOP_PYTHON_IMPORT_PROBE = [
  'from mcp.server.fastmcp import FastMCP',
  'import ai_computer_control.server',
  'full = True',
  'try:',
  ' import winsdk.windows.media.ocr',
  ' import winsdk.windows.graphics.imaging',
  ' import winsdk.windows.storage.streams',
  ' import winsdk.windows.globalization',
  'except Exception:',
  ' full = False',
  "print('__RUYI_ACC_FULL__' if full else '__RUYI_ACC_CORE__')",
].join('\n');
const desktopPythonCache = new Map(); // repo/root -> { at, value:{command,args,source}|null }
// 128f-③:pickPython 的「只读缓存」模式(深度计数,可嵌套)与「这一轮遇到过未命中」位 —— 见 desktopMcpDetectionPending。
let desktopMcpCacheOnlyDepth = 0;
let desktopMcpCacheMissed = false;
// 121 换机器实测(34 号文 §13.8/§13.10):上面这张表只活在【本进程】。这台机器 python / python3 / py -3
// 三个候选每个要 ~1.7 s 才答得出来(系统 Python 起得慢),而本函数为了优先选 Full 会把候选【全部】探完
// (前两个 miss、第三个 core),于是每个新进程首启都同步阻塞 ~5 s 在 listen 之前;e2e 每件各起一个服务
// 就每件各付 5 s,8 路并发下更慢,66 件在启动预算内起不来。这里把整轮的结果(选中了谁,或整轮没有)
// 跨进程记到 os.tmpdir() 的一个小 JSON,TTL 与进程内那张表同一对数字(肯定 5 分钟、否定 10 分钟——
// 否定放长一点是因为「没装」比「刚装好」常见得多,进程内 15 s 的 miss TTL 到期后会再来读一次磁盘,
// 磁盘条目过期才真探)。肯定结果只在命令是绝对路径且仍存在时才信(被卸载了就当没缓存)。
// 键里带 PATH / PYTHON 环境、根目录、PYTHONPATH、候选清单与探针脚本原文——任何一样变了都是新键。
// 读写都是 best-effort,坏文件/并发写丢条目的后果只是多探一次。
// 测试口(options.probe / options.noCache)一律绕过,与进程内那张表同一条规则。
const DESKTOP_PYTHON_DISK_MISS_CACHE_MS = 10 * 60 * 1000;
const DESKTOP_PYTHON_DISK_CACHE_FILE = 'ruyi-desktop-python-probe.v1.json';
function desktopPythonDiskCachePath() {
  return path.join(os.tmpdir(), DESKTOP_PYTHON_DISK_CACHE_FILE);
}
function desktopPythonDiskCacheId(root, desktopEnv, candidates) {
  const digest = crypto.createHash('sha1');
  digest.update(JSON.stringify([
    String(root || ''),
    String((desktopEnv && desktopEnv.PYTHONPATH) || ''),
    String(process.env.PATH || ''),
    String(process.env.PYTHON || ''),
    DESKTOP_PYTHON_IMPORT_PROBE,
    (Array.isArray(candidates) ? candidates : []).map(candidate => [
      String((candidate && candidate.command) || ''),
      Array.isArray(candidate && candidate.args) ? candidate.args.map(String) : [],
    ]),
  ]));
  return digest.digest('hex');
}
function desktopPythonDiskEntryFresh(entry, nowMs) {
  if (!entry || typeof entry !== 'object') return false;
  const at = Number(entry.at);
  if (!Number.isFinite(at)) return false;
  const ttl = entry.value ? DESKTOP_PYTHON_OK_CACHE_MS : DESKTOP_PYTHON_DISK_MISS_CACHE_MS;
  return (nowMs - at) < ttl;
}
function readDesktopPythonDiskEntries() {
  try {
    const parsed = JSON.parse(fs.readFileSync(desktopPythonDiskCachePath(), 'utf8'));
    return parsed && parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : {};
  } catch { return {}; }
}
// 返回 { value } 表示命中(value 可以是 null=整轮没有),返回 null 表示没有可信的缓存。
function readDesktopPythonDiskEntry(cacheId) {
  if (!cacheId) return null;
  const entry = readDesktopPythonDiskEntries()[cacheId];
  if (!desktopPythonDiskEntryFresh(entry, Date.now())) return null;
  const value = entry.value && typeof entry.value === 'object' ? entry.value : null;
  if (value) {
    const command = String(value.command || '');
    if (!command) return null;
    try { if (path.isAbsolute(command) && !fs.existsSync(command)) return null; } catch { return null; }
    return { value: { command, args: Array.isArray(value.args) ? value.args.map(String) : [], source: String(value.source || 'unknown'), capability: value.capability === 'full' ? 'full' : 'core' } };
  }
  return { value: null };
}
function writeDesktopPythonDiskEntry(cacheId, value) {
  if (!cacheId) return false;
  try {
    const file = desktopPythonDiskCachePath();
    const entries = readDesktopPythonDiskEntries();
    const nowMs = Date.now();
    for (const id of Object.keys(entries)) {
      if (!desktopPythonDiskEntryFresh(entries[id], nowMs)) delete entries[id];
    }
    entries[cacheId] = { at: nowMs, value: value ? { command: value.command, args: value.args, source: value.source, capability: value.capability } : null };
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, entries }));
    fs.renameSync(tmp, file);
    return true;
  } catch { return false; }
}

function desktopPythonCandidates(root) {
  const candidates = [];
  const seen = new Set();
  const addPath = (command, source) => {
    const key = path.resolve(String(command || '')).toLowerCase();
    if (!command || seen.has(key)) return;
    seen.add(key);
    candidates.push({ command, args: [], source, requireExisting: true });
  };
  if (root) {
    // Distribution invariant: a portable Full package must use the CPython 3.12 runtime shipped beside
    // ACC by default. Machine-local venvs/runtimes are compatibility fallbacks, never prerequisites for
    // a package copied to a clean target computer.
    addPath(path.join(root, 'python_embed', 'python.exe'), 'offline-embedded-runtime');
    addPath(path.join(root, 'runtime', 'python', 'python.exe'), 'bundled-runtime');
    addPath(path.join(root, '.venv', 'Scripts', 'python.exe'), 'repo-venv');
    addPath(path.join(root, 'venv', 'Scripts', 'python.exe'), 'installed-venv');
    addPath(path.join(root, 'py-embed', 'python.exe'), 'embedded-runtime');
    addPath(path.join(root, 'python', 'python.exe'), 'repo-python');
  }
  // Source checkouts normally do not carry a Python runtime. Reuse the verified Full installer runtime
  // with PYTHONPATH pointed at the checkout, so development still runs current code without silently
  // dropping OCR just because an unrelated system Python happens to import the core ACC package.
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const installedRoot = path.join(process.env.LOCALAPPDATA, 'ai-computer-control');
    addPath(path.join(installedRoot, 'runtime', 'python', 'python.exe'), 'installed-full-runtime');
    addPath(path.join(installedRoot, 'venv', 'Scripts', 'python.exe'), 'installed-full-venv');
  }
  const envPython = String(process.env.PYTHON || '').trim();
  if (envPython) candidates.push({ command: envPython, args: [], source: 'PYTHON', requireExisting: path.isAbsolute(envPython) });
  if (process.platform === 'win32') {
    candidates.push(
      { command: 'python', args: [], source: 'system-path', requireExisting: false },
      { command: 'python3', args: [], source: 'system-path', requireExisting: false },
      { command: 'py', args: ['-3'], source: 'python-launcher', requireExisting: false },
    );
  } else {
    candidates.push(
      { command: 'python3', args: [], source: 'system-path', requireExisting: false },
      { command: 'python', args: [], source: 'system-path', requireExisting: false },
    );
  }
  return candidates;
}

function probeDesktopPython(candidate, cwd, desktopEnv) {
  try {
    const result = cp.spawnSync(programToStart(candidate.command, { cwd, own: foldersOfConnector(cwd), everywhere: true }), [...(candidate.args || []), '-X', 'utf8', '-c', DESKTOP_PYTHON_IMPORT_PROBE], {
      cwd: cwd || undefined,
      env: { ...process.env, ...(desktopEnv || {}) },
      windowsHide: true,
      timeout: DESKTOP_PYTHON_PROBE_TIMEOUT_MS,
      encoding: 'utf8',
      maxBuffer: 64 * 1024,
    });
    if (result?.error?.code === 'ETIMEDOUT') return 'slow';
    if (!result || result.error || result.status !== 0) return '';
    return String(result.stdout || '').includes('__RUYI_ACC_FULL__') ? 'full' : 'core';
  } catch { return ''; }
}

// 39 号文:同步探针的异步孪生 —— 同一发 python、同一套超时/解析口径,只是不占住事件循环。
// 用 execFile 而不是 spawn:它与上面那发 spawnSync 一样【不过 shell】(Windows 上对 PATH 里的 .cmd
// 同样 ENOENT,两条路的答案不会分家),而且原生支持 timeout/maxBuffer/encoding,三个口径逐字对齐。
function probeDesktopPythonAsync(candidate, cwd, desktopEnv) {
  return new Promise(resolve => {
    let settled = false;
    const finish = probed => { if (!settled) { settled = true; resolve(probed); } };
    try {
      cp.execFile(programToStart(candidate.command, { cwd, own: foldersOfConnector(cwd), everywhere: true }), [...(candidate.args || []), '-X', 'utf8', '-c', DESKTOP_PYTHON_IMPORT_PROBE], {
        cwd: cwd || undefined,
        env: { ...process.env, ...(desktopEnv || {}) },
        windowsHide: true,
        timeout: candidate.source === 'offline-embedded-runtime' ? 30000 : DESKTOP_PYTHON_PROBE_TIMEOUT_MS,   // 随包的那一份一定在:刚解压、杀软在扫时要等它
        encoding: 'utf8',
        maxBuffer: 64 * 1024,
      }, (err, stdout) => {
        if (err) return finish(err.killed ? 'slow' : '');            // 非 0 退出/超时/ENOENT —— 与 spawnSync 那支同判
        finish(String(stdout || '').includes('__RUYI_ACC_FULL__') ? 'full' : 'core');
      });
    } catch { finish(''); }
  });
}

// 下面三件是同步/异步两条选路【共用】的判断,单独抽出来是为了不让两条路在语义上悄悄分家
// (33 号文的老主题:第二份实现迟早与第一份不一样)。
// ① 候选归一 + 「要求存在」那道门;返回 null 表示这个候选直接跳过。
function normalizeDesktopPythonCandidate(raw) {
  const candidate = raw && typeof raw === 'object' ? raw : { command: String(raw || ''), args: [], source: 'unknown', requireExisting: true };
  if (!candidate.command) return null;
  if (candidate.requireExisting !== false) {
    try { if (!fs.existsSync(candidate.command)) return null; } catch { return null; }
  }
  return candidate;
}
// ② 「优先 Full、core 兜底、拿到 Full 就收工」这条挑人规则的唯一实现。offer 返回 true = 可以收工。
// last: the one that this program found last. Too slow to answer is not "not there": when it only had no time it stays, until it answers that it
// cannot do it or its file is gone. Another program in its place would end the component that runs, so the others are not even asked then. Only
// when it could not do everything (core), one that can is better.
const sameDesktopPython = (a, b) => Boolean(a && b) && a.command === b.command && JSON.stringify(a.args || []) === JSON.stringify(b.args || []);
function desktopPythonPicker(last = null) {
  let selected = null, kept = null;
  let coreFallback = null, slow = false;
  return {
    slow: () => slow && !selected,
    offer(candidate, probed) {
      if (probed === 'slow') { slow = true; if (sameDesktopPython(candidate, last)) kept = last; return kept?.capability === 'full'; }
      const capability = probed === 'core' ? 'core' : (probed ? 'full' : '');
      if (!capability) return false;
      const match = { command: candidate.command, args: Array.isArray(candidate.args) ? candidate.args : [], source: candidate.source || 'unknown', capability };
      if (capability === 'full') { selected = match; return true; }
      if (!coreFallback) coreFallback = match;
      return false;
    },
    result() { return selected || kept || coreFallback; },
  };
}
// ③ 两张缓存的读(命中就不必探)与写。跨进程那张见 DESKTOP_PYTHON_DISK_MISS_CACHE_MS 头注:上一轮
// (本进程或别的进程)探过同一把键且还在 TTL 内,就照那一轮的答案;命中也写进进程内表,15 s/5 min
// 内连磁盘都不用读。测试口(options.probe / options.noCache)一律绕过两张表。
// What another program wrote down is not taken when this one holds a different Python, nor while it is looking itself: then its own answer counts.
function desktopPythonSelectionPlan(repoRoot, desktopEnv, options = {}) {
  const root = String(repoRoot || '');
  const bypassCache = options.noCache === true || typeof options.probe === 'function';
  const cacheKey = root + '\n' + String((desktopEnv && desktopEnv.PYTHONPATH) || '');
  const cached = !bypassCache && desktopPythonCache.get(cacheKey);
  const now = Date.now();
  const ttl = cached && cached.value ? DESKTOP_PYTHON_OK_CACHE_MS : DESKTOP_PYTHON_MISS_CACHE_MS;
  if (cached && (now - cached.at) < ttl) return { hit: true, value: cached.value };

  const candidates = Array.isArray(options.candidates) ? options.candidates : desktopPythonCandidates(root);
  const diskCacheId = bypassCache ? '' : desktopPythonDiskCacheId(root, desktopEnv, candidates);
  const diskHit = diskCacheId && !desktopPythonSearches.has(cacheKey) ? readDesktopPythonDiskEntry(diskCacheId) : null, last = cached ? cached.value : null;
  if (diskHit && (!last || sameDesktopPython(last, diskHit.value))) {
    desktopPythonCache.set(cacheKey, { at: now, value: diskHit.value });
    return { hit: true, value: diskHit.value };
  }
  return { hit: false, value: null, last, root, candidates, cacheKey, diskCacheId, bypassCache, at: now };
}
function desktopPythonSelectionStore(selectionPlan, picker) {
  const selected = picker.result();
  if (selectionPlan.bypassCache) return selected;
  // 有候选没来得及答:这不是「没有」。只在内存里记一分钟,不写进跨进程的那张表 —— 修前「没有」一记十分钟,重启也不再看。
  // 一直这么慢的电脑:下一次隔两倍的时间再看,最长还是十分钟;手里有一个可用的,最长五分钟,与平常找到的一样。
  if (picker.slow()) { const slow = (desktopPythonCache.get(selectionPlan.cacheKey)?.slow || 0) + 1, wait = Math.min(selected ? DESKTOP_PYTHON_OK_CACHE_MS : DESKTOP_PYTHON_DISK_MISS_CACHE_MS, 30000 * 2 ** slow);
    desktopPythonCache.set(selectionPlan.cacheKey, { at: Date.now() + wait - (selected ? DESKTOP_PYTHON_OK_CACHE_MS : DESKTOP_PYTHON_MISS_CACHE_MS), value: selected, slow }); return selected; }
  desktopPythonCache.set(selectionPlan.cacheKey, { at: selectionPlan.at, value: selected });
  writeDesktopPythonDiskEntry(selectionPlan.diskCacheId, selected);
  return selected;
}

// Returns the first Full candidate; if none exists, returns the first candidate that can at least import
// the FastMCP server. `options.probe` is a deterministic test seam and may return true/false or full/core.
function pickPython(repoRoot, desktopEnv, options = {}) {
  const selectionPlan = desktopPythonSelectionPlan(repoRoot, desktopEnv, options);
  if (selectionPlan.hit) return selectionPlan.value;
  // 128f-③:「只读缓存」模式(desktopMcpDetectionPending)下缓存未命中只记一笔、不探 —— 调用方据此知道「探测还在飞」。
  if (desktopMcpCacheOnlyDepth > 0) { desktopMcpCacheMissed = true; return null; }
  // 在跑着的服务里这一支永远不自己探(spawnSync 每个候选最长 5 s,整个服务跟着停):交给后台那一趟,先答上一次的结果;
  // 一次都还没找完就记一笔「还在找」。要当场答案的调用方先 await ensureDesktopMcpWarm。
  if (bootCliPathProbes && !selectionPlan.bypassCache) {
    void pickPythonAsync(repoRoot, desktopEnv, options).catch(() => {});
    const last = desktopPythonCache.get(selectionPlan.cacheKey);
    if (!last) desktopMcpCacheMissed = true;
    return last ? last.value : null;
  }
  const probe = typeof options.probe === 'function' ? options.probe : probeDesktopPython;
  const picker = desktopPythonPicker(selectionPlan.last);
  for (const raw of selectionPlan.candidates) {
    const candidate = normalizeDesktopPythonCandidate(raw);
    if (!candidate) continue;
    if (picker.offer(candidate, probe(candidate, selectionPlan.root, desktopEnv))) break;
  }
  return desktopPythonSelectionStore(selectionPlan, picker);
}
// 与 pickPython 逐行同形的异步版:同一张计划、同一个 picker、同一处写缓存,只有「怎么问那发 python」
// 不同。写进的缓存就是同步那支读的那两张,所以预热一趟之后同步调用者一发探针都不用付。
const desktopPythonSearches = new Map();   // cacheKey -> 正在找的那一趟:同时来问的几方共用它
async function pickPythonAsync(repoRoot, desktopEnv, options = {}) {
  const selectionPlan = desktopPythonSelectionPlan(repoRoot, desktopEnv, options);
  if (selectionPlan.hit) return selectionPlan.value;
  if (selectionPlan.bypassCache) return searchDesktopPython(selectionPlan, desktopEnv, options);
  let search = desktopPythonSearches.get(selectionPlan.cacheKey);
  if (!search) {
    search = searchDesktopPython(selectionPlan, desktopEnv, options).finally(() => desktopPythonSearches.delete(selectionPlan.cacheKey));
    desktopPythonSearches.set(selectionPlan.cacheKey, search);
  }
  return search;
}
// Keep the bundled and explicitly configured runtimes first. Only the final PATH alternatives
// overlap on a cold start. Consume answers in plan order, even if py -3 answers first.
async function probeDesktopCandidates(plan, desktopEnv, probe, picker) {
  const asked = [], fallback = [];
  for (const raw of plan.candidates) {
    const candidate = normalizeDesktopPythonCandidate(raw);
    if (!candidate) continue;
    const system = candidate.source === 'system-path' || candidate.source === 'python-launcher';
    if ((system || candidate.source === 'PYTHON') && asked.some(previous => sameDesktopPython(previous, candidate))) continue;
    asked.push(candidate);
    const answer = probe(candidate, plan.root, desktopEnv);
    if (system && !plan.last) fallback.push({ candidate, answer: Promise.resolve(answer).catch(() => '') });
    else if (picker.offer(candidate, await answer)) return;
  }
  for (const { candidate, answer } of fallback) if (picker.offer(candidate, await answer)) return;
}
async function searchDesktopPython(selectionPlan, desktopEnv, options) {
  // TEST HOOK(128f-③):env WCW_TEST_DESKTOP_PROBE_DELAY_MS 只在【真要探】(缓存未命中)时先等一段 —— 「探测在飞」的窗口
  // 因此确定性地存在,而缓存热时照旧零开销(与真机同形:热缓存的预热是瞬时的)。desktop-probe-status／-follow 两件用它;
  // 件里另把 TMP 指到新目录绕开跨进程磁盘缓存。不设即零开销。
  const testDelay = Number(process.env.WCW_TEST_DESKTOP_PROBE_DELAY_MS) || 0;
  if (testDelay > 0) await new Promise(resolve => setTimeout(resolve, Math.min(testDelay, 60000)));
  const probe = typeof options.probe === 'function' ? options.probe : probeDesktopPythonAsync;
  const picker = desktopPythonPicker(selectionPlan.last);
  await probeDesktopCandidates(selectionPlan, desktopEnv, probe, picker);
  return desktopPythonSelectionStore(selectionPlan, picker);
}
// True when a directory looks like the ai-computer-control repo (has the src package).
function isDesktopMcpRepo(dir) {
  try { return !!dir && fs.existsSync(path.join(dir, 'src', 'ai_computer_control', 'server.py')); }
  catch { return false; }
}
// 环境与产出形状同样是同步/异步共用的单一 owner(见 normalizeDesktopPythonCandidate 头注)。
function desktopMcpRepoEnv(repoRoot) {
  const desktopEnv = { PYTHONPATH: path.join(repoRoot, 'src'), PYTHONUTF8: '1' };
  // Offline releases keep Playwright's browser payload beside the embedded Python runtime. Without
  // this variable Playwright falls back to the user's cache and reports Chromium missing even though
  // the package contains it.
  const bundledBrowsers = path.join(repoRoot, 'playwright_browsers');
  try { if (fs.existsSync(bundledBrowsers)) desktopEnv.PLAYWRIGHT_BROWSERS_PATH = bundledBrowsers; }
  catch { /* optional payload; browser tools will degrade gracefully */ }
  return desktopEnv;
}
function desktopMcpEntryFor(selected, cwd, desktopEnv) {
  if (!selected) return null;
  return {
    command: selected.command,
    args: [...selected.args, '-X', 'utf8', '-m', 'ai_computer_control.server'],
    cwd,
    env: desktopEnv,
    via: 'python-module',
    pythonSource: selected.source,
    pythonCapability: selected.capability || 'core',
  };
}
function desktopMcpFromRepo(repoRoot) {
  const desktopEnv = desktopMcpRepoEnv(repoRoot);
  return desktopMcpEntryFor(pickPython(repoRoot, desktopEnv), repoRoot, desktopEnv);
}
async function desktopMcpFromRepoAsync(repoRoot) {
  const desktopEnv = desktopMcpRepoEnv(repoRoot);
  return desktopMcpEntryFor(await pickPythonAsync(repoRoot, desktopEnv), repoRoot, desktopEnv);
}

// The bundled ACC installer writes this layout to %LOCALAPPDATA%\ai-computer-control. It contains an
// installed package rather than a checkout with src/, so it needs its own recognizer.
function desktopMcpInstalledEnv(root) {
  const desktopEnv = { PYTHONUTF8: '1' };
  const bundledBrowsers = path.join(root, 'playwright_browsers');
  try { if (fs.existsSync(bundledBrowsers)) desktopEnv.PLAYWRIGHT_BROWSERS_PATH = bundledBrowsers; }
  catch { /* optional payload; browser tools will degrade gracefully */ }
  return desktopEnv;
}
function desktopMcpInstalledPickOptions(root, options) {
  const installedCandidates = [
    { command: path.join(root, 'runtime', 'python', 'python.exe'), args: [], source: 'installed-runtime', requireExisting: true },
    { command: path.join(root, 'venv', 'Scripts', 'python.exe'), args: [], source: 'installed-venv', requireExisting: true },
  ];
  return {
    candidates: Array.isArray(options.candidates) ? options.candidates : installedCandidates,
    probe: typeof options.probe === 'function' ? options.probe : undefined,
    noCache: options.noCache === true,
  };
}
function desktopMcpFromInstalledRoot(installRoot, options = {}) {
  const root = String(installRoot || '').trim();
  if (!root) return null;
  const desktopEnv = desktopMcpInstalledEnv(root);
  return desktopMcpEntryFor(pickPython(root, desktopEnv, desktopMcpInstalledPickOptions(root, options)), root, desktopEnv);
}
async function desktopMcpFromInstalledRootAsync(installRoot, options = {}) {
  const root = String(installRoot || '').trim();
  if (!root) return null;
  const desktopEnv = desktopMcpInstalledEnv(root);
  return desktopMcpEntryFor(await pickPythonAsync(root, desktopEnv, desktopMcpInstalledPickOptions(root, options)), root, desktopEnv);
}
// Where the program itself brings the desktop component: in its own folder (externalRoot() is the folder of Ruyi.exe or of app/), and in a
// checkout of the source also in the repository. The health item (12 desktopControlComponentOnDisk) asks the same list.
function desktopMcpProductRoots() {
  const roots = [path.join(externalRoot(), 'mcp', 'ai-computer-control')];
  if (isSourceCheckout()) roots.push(path.join(appRoot(), '..', 'mcp', 'ai-computer-control'));
  return roots;
}
// 39 号文:(a)(b)(c) 三段【看哪些根目录、按什么顺序看】—— 纯枚举,只碰 fs.existsSync,一发探针都不放。
// 同步 detectDesktopMcp 与异步孪生 detectDesktopMcpAsync 走同一份,免得两条路在「先看谁」上分家:
// 预热那趟暖热的必须正好是同步那趟会问的那几把缓存键,否则预热白做。
function desktopMcpRootPlan() {
  const steps = [];
  try {
    const env = process.env;
    const home = os.homedir();
    // (a) explicit env override.
    const envHome = env.AI_COMPUTER_CONTROL_HOME && String(env.AI_COMPUTER_CONTROL_HOME).trim();
    if (envHome) {
      const root = path.resolve(envHome);
      if (isDesktopMcpRepo(root)) steps.push({ kind: 'repo', root });
      steps.push({ kind: 'installed', root });
    }
    // (b) common repo locations. Bundled monorepo copies come first (release layout ships the MCP
    // at <repo>/mcp/ai-computer-control with python_embed beside it and the app at
    // <repo>/ruyi-workbench/app, or flattened with app/ at the package root), so the portable runtime
    // beats both a stale user checkout and any machine-local Python on a clean distribution target.
    const repoCandidates = [
      ...desktopMcpProductRoots(),
      home && path.join(home, 'Documents', 'Claude Code', 'ai-computer-control'),
      home && path.join(home, 'Documents', 'ai-computer-control'),
      home && path.join(home, 'ai-computer-control'),
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'ai-computer-control'),
      env.USERPROFILE && path.join(env.USERPROFILE, 'Documents', 'Claude Code', 'ai-computer-control'),
    ].filter(Boolean);
    for (const dir of repoCandidates) {
      if (!isDesktopMcpRepo(dir)) continue;
      steps.push({ kind: 'repo', root: path.resolve(dir) });
    }
    // (c) ACC's verified offline installer writes runtime\python; older releases used venv\Scripts.
    const installedRoots = [
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'ai-computer-control'),
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'ai-computer-control'),
    ].filter(Boolean);
    for (const root of installedRoots) steps.push({ kind: 'installed', root });
  } catch { /* never throw */ }
  return steps;
}

// (d) 最后一段:PATH 与常见安装目录里的控制台脚本(不需要 checkout)。纯 fs,同步/异步共用。
function desktopMcpConsoleScript() {
  try {
    const env = process.env;
    const home = os.homedir();
    // (d) a console script on PATH or common install dirs (no repo checkout needed).
    const scriptDirs = [
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'ai-computer-control'),
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'Python', 'Scripts'),
      env.APPDATA && path.join(env.APPDATA, 'Python', 'Scripts'),
      home && path.join(home, '.local', 'bin'),
    ].filter(Boolean);
    // Also honor PATH entries.
    const pathDirs = programFolders({ everywhere: true });
    const scriptNames = ['ai-computer-control.exe', 'ai-computer-control.cmd', 'ai-computer-control.bat', 'ai-computer-control'];
    for (const dir of [...scriptDirs, ...pathDirs]) {
      for (const n of scriptNames) {
        const full = path.join(dir, n);
        try { if (fs.existsSync(full)) return { command: full, args: [], cwd: undefined, env: { PYTHONUTF8: '1' }, via: 'console-script' }; }
        catch { /* keep scanning */ }
      }
    }
  } catch { /* never throw */ }
  return null;
}

// 同步签名【保留】(39 号文 §2 的拍板):它的调用方是 resolveExternalMcpServers 一族,那一族散在 8 个模块
// 12 处、连静态件都同步调,全改 async 是一次跨模块大手术,而要治的病(探针占住事件循环)靠「预热走异步、
// 同步这支只吃缓存」就治得掉。冷缓存时它仍会同步探一轮 —— 那是兜底路径,不是正常路径。
function detectDesktopMcp() {
  try {
    if (!desktopMcpCacheOnlyDepth) desktopMcpCacheMissed = false;
    for (const step of desktopMcpRootPlan()) {
      const detected = step.kind === 'repo' ? desktopMcpFromRepo(step.root) : desktopMcpFromInstalledRoot(step.root);
      if (detected) return detected;
      // 服务里这一处还没找完:不往后面的位置落,免得拿一个次选顶上。
      if (bootCliPathProbes && !desktopMcpCacheOnlyDepth && desktopMcpCacheMissed) return null;
    }
    return desktopMcpConsoleScript();
  } catch { /* never throw */ }
  return null;
}
// 异步孪生:同一份根目录计划、同一套挑人规则,只是每发探针都让出事件循环。它写进的两张缓存
// 正是同步那支要读的,所以预热跑完之后,同步调用者一发 spawnSync 都不用付。
async function detectDesktopMcpAsync() {
  try {
    for (const step of desktopMcpRootPlan()) {
      const detected = step.kind === 'repo' ? await desktopMcpFromRepoAsync(step.root) : await desktopMcpFromInstalledRootAsync(step.root);
      if (detected) return detected;
    }
    return desktopMcpConsoleScript();
  } catch { /* never throw */ }
  return null;
}
// 只有「会走 autodetect」的配置才值得预热:显式 command 覆盖、或整块停用时,两条读路
// (resolveExternalMcpServers 与 buildMcpConnectorInventory)本来就一发探针都不放 ——
// 预热更不该放(04 的 55a 注释:「禁用时不应阻塞 GET 清单」)。两条读路的门一严一松
// (一处 `dm.enabled`、一处 `dm.enabled !== false`),这里取松的那个,才不会漏热。
function desktopMcpAutodetectWanted(config) {
  const dm = config && config.desktopMcp;
  if (!dm || dm.enabled === false) return false;
  if (String(dm.command || '').trim()) return false;
  return !!dm.autodetect;
}
// 唯一一处「主动去探」的入口。并发调用共用同一趟(启动预热与首个 /api/status 常常撞在一起)。
// 缓存还热时它连 spawn 都不会发生,所以可以随手 await,不必自己判「该不该预热了」。
// 拿不到 config 时一律不预热:退回旧的同步兜底,绝不因为「没人告诉我」就多探一轮。
let desktopMcpWarmInFlight = null;
function ensureDesktopMcpWarm(config) {
  if (!desktopMcpAutodetectWanted(config)) return Promise.resolve(null);
  if (desktopMcpWarmInFlight) return desktopMcpWarmInFlight;
  desktopMcpWarmInFlight = detectDesktopMcpAsync()
    .catch(() => null)
    .then(detected => { desktopMcpWarmInFlight = null; return detected; });
  return desktopMcpWarmInFlight;
}
// 要用桌面条目的请求／回合走这里:还没找到过才等;找到过(哪怕记忆期过了)就用上一次的答案,后台那一趟照样去找。
// glance:只是翻看记录的人不等,「没有」也照用上一次的(第一次还没找完才等)。没装桌面组件的电脑上,修前记忆期一过,打开动作记录就要等完一趟。
async function awaitDesktopMcpKnown(config, { glance = false } = {}) {
  if (!desktopMcpAutodetectWanted(config)) return;
  // 上一次找到了就用它;上一次没找到而记忆期已过,要等这一趟(刚装好的不能再报一遍「没有」;记忆期内这一问不花时间)。
  if (bootCliPathProbes && (detectDesktopMcp() || glance && !desktopMcpCacheMissed)) return;
  await ensureDesktopMcpWarm(config);
}
// 128f-③(48 号文 §2-c):「桌面组件的 Python 探测此刻还在飞吗」—— 不另写一套判据,就用同一个 detectDesktopMcp()
// 在【只读缓存】模式下跑一遍:pickPython 遇到缓存未命中只记一笔、不探(见它开头那两行)。记到了 = 在飞(缓存冷),
// 顺手踢一脚预热(幂等,与启动那一趟共用同一个 Promise)。/api/status 据此不等、也不走同步探针 ——
// 修前它三处 await 预热,Full 包里那一趟是内嵌 Python 导入 FastMCP,整个界面跟着等 3–9 s(隔 5 分钟以上的每次启动都要付)。
function desktopMcpDetectionPending(config) {
  if (!desktopMcpAutodetectWanted(config)) return false;
  desktopMcpCacheOnlyDepth += 1;
  desktopMcpCacheMissed = false;
  try { detectDesktopMcp(); }
  finally { desktopMcpCacheOnlyDepth -= 1; }
  const pending = desktopMcpCacheMissed;
  desktopMcpCacheMissed = false;
  if (pending) void ensureDesktopMcpWarm(config);
  return pending;
}
// Only a view. Never save a provisional command or pass the reduced configuration to a turn. When what was found is looked for again (every five
// minutes), the last answer stands meanwhile, as in awaitDesktopMcpKnown.
function desktopListing(config) {
  if (!desktopMcpDetectionPending(config) || bootCliPathProbes && detectDesktopMcp()) return { config };
  return { config: { ...config, desktopMcp: null }, pending: { desktopMcp: { probing: true } } };
}

// Runtime coordinates for loopback callbacks (permission bridge). Set in startServer().
// v0.8-S2: isMcpChild is set true only in startMcp() — the one-shot MCP subprocess the Claude CLI spawns.
// Shell-session tools guard on it: their state lives in the serve process, so the child cannot serve them.
const RUNTIME = { port: DEFAULT_PORT, host: '127.0.0.1', token: '', isMcpChild: false };

// 安全修复(审计 A①)的判据:桥接 MCP 服务器(ACC 桌面控制、第三方 stdio MCP)不得从启动它的进程继承工作台凭据。
// 去掉所有 WCW_*(工作台内部键:回环令牌 / 端口 / 会话号等;唯一例外 WCW_DATA_DIR —— ACC paths.py 认的数据目录覆盖,
// 由用户/测试设置,不是凭据),以及工作台按配置注入 CLI 环境的模型凭据 ANTHROPIC_AUTH_TOKEN / ANTHROPIC_API_KEY
// (buildClaudeCliEnv;桌面/文档类 MCP 用不到)。两处共用这一个判据:
//   · 工作台自己 spawn 桥接服务器(04 bridgedServerSpawnEnv:直接从继承环境里删);
//   · 交给 agent CLI 去 spawn(下面 bridgedCliServerEnv:写进 --mcp-config / Kimi mcp.json 的条目 env 块)。
const BRIDGED_ENV_KEEP = new Set(['WCW_DATA_DIR']);
const BRIDGED_ENV_DROP = new Set(['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'RUYI_INTERNAL_MCP_CAP', 'RUYI_INTERNAL_MCP_PORT']);
function bridgedEnvKeyStripped(key) {
  const up = String(key).toUpperCase();
  if (BRIDGED_ENV_KEEP.has(up)) return false;
  return up.startsWith('WCW_') || BRIDGED_ENV_DROP.has(up);
}
// 后续补漏(审计 A① 的 CLI 直挂面):toolLoadingMode:'full' 的会话与 exec 档 Claude DAG 节点把桥接服务器直接写进
// --mcp-config,由 Claude CLI 自己 spawn —— 子进程环境 = CLI 的环境叠条目 env。CLI 的环境里有工作台注入的模型密钥
// (buildClaudeCliEnv),
// 修前 ACC 的 get_environment_variable 一问就拿到。配置文件只能【加/盖】变量、不能删,所以把这些键在条目 env 块里
// 盖成空串:固定一组已知凭据键,再加本进程环境里此刻存在的其它 WCW_*(被别的如意回合拉起时继承来的)。
// 条目自己声明的 env 叠在最后,照常生效(与 04 同口径)。
const BRIDGED_CLI_ENV_BLANK_KEYS = Object.freeze(['WCW_TOKEN', 'WCW_PORT', 'WCW_HOST', 'WCW_SESSION_ID', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'RUYI_INTERNAL_MCP_CAP', 'RUYI_INTERNAL_MCP_PORT']);
function bridgedCliServerEnv(ownEnv, baseEnv = process.env) {
  const blanks = {};
  for (const k of BRIDGED_CLI_ENV_BLANK_KEYS) blanks[k] = '';
  for (const k of Object.keys(baseEnv || {}).sort()) if (bridgedEnvKeyStripped(k)) blanks[k] = '';
  return { ...blanks, ...(ownEnv && typeof ownEnv === 'object' ? ownEnv : {}) };
}

// 2026-10 能力总闸的 CLI 直挂面:交给 agent CLI 自己 spawn、自己调的 ACC 不经工作台的分发点(09/08/12),唯一能插手的是它的
// 启动环境 —— 把 07 toolDisabledByPolicy 判下来被关掉的 ACC 工具名(accPolicyHiddenToolNames,与分发面同一张表)经
// ACC_HIDE_TOOLS 交给 ACC,它在注册表里摘掉:tools/list 里没有,batch_actions / macro_run 也转调不到。只给内置桌面 MCP
// 条目;一个都没关时不加这个键(生成的配置与修前逐字节相同)。旧版 ACC 不认这个变量 —— 那时只剩 13d 权限桥那道纵深。
// Claude 线程不靠它:用户级条目写过一次就不再变,靠的是每回合的 --disallowedTools(07 claudeSwitchedOffTools)。
function desktopMcpPolicyEnv(entryId, config, desktopOverride = null) {
  if (entryId !== DESKTOP_MCP_SERVER_ID || !config) return {};
  const hidden = accPolicyHiddenToolNames(config, desktopOverride);
  return hidden.length ? { ACC_HIDE_TOOLS: hidden.join(',') } : {};
}

// v0.7d: mutate an mcpServers map in place, adding the desktop MCP (id 'ai-computer-control') and every
// enabled user externalMcpServers entry. Back-compat: when nothing is detected/configured, the map is
// left exactly as it was, so the generated config equals the pre-0.7d output.
// stdio 条目一律带 env 块(bridgedCliServerEnv:置空工作台凭据 + 条目自己的 env);远程(sse/http)条目没有子进程。
// opts.desktopOverride:会话级 desktopTools(null = 跟随全局;只有按会话生成的配置才传,见 generateSessionMcpConfig)。
function addExternalMcpServersToMap(mcpServers, config, opts) {
  if (!config) return;
  const desktopOverride = (opts && opts.desktopOverride != null) ? opts.desktopOverride : null;
  try {
    for (const entry of resolveExternalMcpServers(config)) {
      if (mcpServers[entry.id]) continue;    // never clobber Ruyi's own server (id 'ruyi') or an earlier entry
      // 有付费工具的组件不交给命令行引擎自己起:它在智能自动下不来问人。模型照样能经如意的 tool_invoke_exec 调到它,那里会问(13af)。
      if (RuyiHyperLink.paidComponent?.(entry.id)) continue;
      let server;
      if (entry.transport === 'sse' || entry.transport === 'http') {
        server = { type: entry.transport, url: entry.url };
        if (entry.headers && Object.keys(entry.headers).length) server.headers = entry.headers;
        if (entry.bearerTokenEnvVar) server.bearerTokenEnvVar = entry.bearerTokenEnvVar;
      } else {
        server = { type: 'stdio', command: entry.command, args: entry.args || [] };
        if (entry.cwd) server.cwd = entry.cwd;
        server.env = { ...bridgedCliServerEnv(entry.env), ...desktopMcpPolicyEnv(entry.id, config, desktopOverride) };
      }
      mcpServers[entry.id] = server;
    }
  } catch { /* detection must never break config generation */ }
}

// 生成的 MCP 配置文件路径(唯一一处拼它)。128f-③:探测在飞时 /api/status 只回这条路径、不重新生成。
function mcpConfigFilePath() { return path.join(paths.generated, 'workbench.mcp.json'); }
let mcpConfigGeneration = Promise.resolve();
function generateMcpConfig(mode) {
  const task = mcpConfigGeneration.then(() => writeGeneratedMcpConfig(mode));
  mcpConfigGeneration = task.catch(() => { logEvent({ kind: 'mcp_config_generation_failed' }); });
  return task;
}
async function writeGeneratedMcpConfig(mode) {
  await ensureDirs();
  const cfg = await readConfig();
  // 39 号文:本函数下面 addExternalMcpServersToMap → resolveExternalMcpServers → detectDesktopMcp 是
  // 【同步】的,冷缓存时会把整个进程钉住一轮探针。它自己是 async,所以先等那趟异步预热——
  // 实测就是这一处:只在 /api/status 的 desktopMcp 那一段等预热不够,mcpConfigPath 排在它【前面】,
  // 同一个响应里先被这一处堵住(boot-listen-budget 的「探针在飞时 /health 秒答」因此偶红)。
  // 排在 readConfig 之后,是因为「该不该预热」要看 config(停用/显式覆盖时一发都不放)。
  await ensureDesktopMcpWarm(cfg);
  if (!mode) mode = cfg?.mcpCommandMode || 'auto';
  const self = commandForSelfMcp(mode);
  const configPath = mcpConfigFilePath();
  const mcp = {
    mcpServers: {
      // 3.0 收口:server id 由 'win-claude-workbench' 改为 'ruyi'(RUYI_MCP_SERVER_ID;存量登记的清理见 00-boot 注释)。
      [RUYI_MCP_SERVER_ID]: {
        type: 'stdio',
        command: self.command,
        args: self.args,
        env: {
          // MCP 子进程的数据根 = 父进程已解析的 dataRoot(3.0 起只写 RUYI_HOME;旧变量名 WIN_CLAUDE_WORKBENCH_HOME 只读兼容)。
          RUYI_HOME: dataRoot(),
          // Intent marker only, not authentication. Kimi inherits actual run
          // credentials; the host verifies the live CLI owner on every RPC.
          RUYI_MCP_INTERNAL_ONLY: '1',
        },
      },
    },
  };
  addExternalMcpServersToMap(mcp.mcpServers, cfg);
  await atomicWriteJson(configPath, mcp);
  return configPath;
}

// hunt2-P9:每会话 / 每子代理节点的 MCP 配置(workbench.mcp.<id>.json)里有 loopback token 与外部 MCP 的 env,
// 修前从不删除 —— 删会话只删会话本身,子代理节点那一份更是跑完就没人管,generated/ 里无界堆积带密钥的文件。
// 删会话时 02 deleteSession 顺手删对应那份;这里再按年龄兜底:每次起引擎都会重写自己那份(mtime 刷新),
// 超过 SESSION_MCP_CONFIG_MAX_AGE_MS 没被重写的就是没人再用的。每进程只扫一次,失败静默(旁路清理)。
// workbench.memory-mcp.<id>.json 是 3.1(和还没转换的 3.2)在工作数据加密时给助手写的,中断后会留下,里面同样有外部 MCP 的 env;3.3 起没有人再写它。
const SESSION_MCP_CONFIG_MAX_AGE_MS = 7 * 24 * 3600 * 1000;
let sessionMcpConfigSweepDone = false;
async function sweepStaleSessionMcpConfigs(nowMs = Date.now()) {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.run && !WorkDataMaintenanceHooks.entered('mcp-cleanup')) return WorkDataMaintenanceHooks.run('mcp-cleanup', () => sweepStaleSessionMcpConfigs(...arguments));
  let removed = 0;
  let names = [];
  try { names = await fsp.readdir(paths.generated); } catch { return removed; }
  for (const name of names) {
    // 只认 workbench.mcp.<id>.json 与旧的 workbench.memory-mcp.<id>.json;共享的 workbench.mcp.json 不在此列。
    if (!/^workbench\.(?:memory-)?mcp\.[A-Za-z0-9_-]{1,64}\.json$/.test(name)) continue;
    const file = path.join(paths.generated, name);
    try {
      const st = await fsp.stat(file);
      if (st.isFile() && nowMs - st.mtimeMs > SESSION_MCP_CONFIG_MAX_AGE_MS) { await fsp.unlink(file); removed += 1; }
    } catch { /* 并发删除 / 一时被锁:下个进程再扫 */ }
  }
  return removed;
}

// 走查 W1·F10:script_run 把脚本明文落在 <generated>/scripts/,正常路径执行完立刻删(12 script_run 的 finally);进程被强杀 / 杀毒占着删不掉时
// 会留下孤儿 —— 里面可能有模型嵌进去的密钥。这里按龄兜底:启动时扫一次(13 起服务处调),超过 SCRIPT_FILE_MAX_AGE_MS 没动过的删。
// 脚本最长跑 30 分钟(timeoutMs 上限 1800000),一天的余量足够不碰在跑的。只删 scripts/ 下的普通文件,失败静默(旁路清理)。
// screenshot-*.png 不在此列:聊天里的工具图片卡片经 /api/file/preview 按路径回读它们,清掉会让历史对话里的截图变成裂图。
const SCRIPT_FILE_MAX_AGE_MS = 24 * 3600 * 1000;
async function sweepStaleScriptFiles(nowMs = Date.now()) {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.run && !WorkDataMaintenanceHooks.entered('script-cleanup')) return WorkDataMaintenanceHooks.run('script-cleanup', () => sweepStaleScriptFiles(...arguments));
  const dir = path.join(paths.generated, 'scripts');
  let names = [];
  try { names = await fsp.readdir(dir); } catch { return 0; }
  let removed = 0;
  for (const name of names) {
    const file = path.join(dir, name);
    try {
      const st = await fsp.lstat(file);
      if (st.isFile() && nowMs - st.mtimeMs > SCRIPT_FILE_MAX_AGE_MS) { await fsp.unlink(file); removed += 1; }
    } catch { /* 并发删除 / 一时被锁:下个进程再扫 */ }
  }
  return removed;
}

// Per-session MCP config that injects the session id + loopback port/token into the MCP child's env,
// so the permission-bridge tool (running in that child) can call back and be routed to the right UI stream.
// opts.desktopOverride:这条线程的会话级 desktopTools(05 Claude 引擎按会话头传;子代理节点不传 = 跟随全局),只影响直挂 ACC
// 条目的 ACC_HIDE_TOOLS(见 desktopMcpPolicyEnv)。
async function generateSessionMcpConfig(sessionId, mode, toolPacks, opts) {
  await ensureDirs();
  if (!sessionMcpConfigSweepDone) { sessionMcpConfigSweepDone = true; void sweepStaleSessionMcpConfigs().catch(() => {}); }
  const cfg = await readConfig().catch(() => null);
  if (!mode) mode = cfg?.mcpCommandMode || 'auto';
  const self = commandForSelfMcp(mode);
  const configPath = path.join(paths.generated, `workbench.mcp.${sessionId}.json`);
  const mcp = {
    mcpServers: {
      // 同 generateMcpConfig:server id 是 RUYI_MCP_SERVER_ID。
      [RUYI_MCP_SERVER_ID]: {
        type: 'stdio',
        command: self.command,
        args: self.args,
        env: {
          RUYI_HOME: dataRoot(),
          WCW_SESSION_ID: sessionId,
          WCW_PORT: String(RUNTIME.port),
          WCW_HOST: RUNTIME.host,
          WCW_TOKEN: RUNTIME.token,
          WCW_TOOL_LOADING_MODE: cfg?.toolLoadingMode || 'auto',
          WCW_TOOL_PACKS: Array.isArray(toolPacks) ? toolPacks.join(',') : '',
        },
      },
    },
  };
  // A generated config without a live grant remains setup-only; shared API tokens grant no default RPC authority.
  const own = mcp.mcpServers[RUYI_MCP_SERVER_ID];
  if (opts?.internalMcpGrant) own.env = InternalMcpHooks.launchEnv(opts.internalMcpGrant);
  else own.env = { RUYI_HOME: dataRoot(), WCW_TOKEN: '', WCW_SESSION_ID: '', WCW_PORT: '', WCW_HOST: '', RUYI_INTERNAL_MCP_CAP: '', RUYI_INTERNAL_MCP_PORT: '' };
  // In adaptive mode external schemas stay behind the typed invoke proxies, so a simple Claude turn
  // does not ingest an entire desktop/Office catalog. Full mode retains the historical direct servers.
  if (!cfg || cfg.toolLoadingMode === 'full') { await awaitDesktopMcpKnown(cfg); addExternalMcpServersToMap(mcp.mcpServers, cfg, { desktopOverride: opts && opts.desktopOverride }); }
  await atomicWriteJson(configPath, mcp);
  return configPath;
}

// The rules for the additional folders of a thread that are only read (03ab forClaude) stand on the command line of Claude Code. With many of them the line
// gets too long, and Claude Code does not start: then they go into a file that it is given with --settings. Tried with Claude Code 2.1.201 and 200 folders: they
// hold in the same way, in full auto too. The file is named like the one above, so whoever cleans up or makes a backup knows it.
// It reads the file again while it runs, so the file itself is held as well: in full auto it could write other rules into it.
// So do rules with a sign that cmd.exe changes on the way (03ab loose).
// Of two --settings Claude Code takes the last one: with one in the user's own arguments (extra) the rules stay on the line, or nothing starts.
async function claudeFolderRules(second, id, budget, extra = []) {
  const length = second.deny.join(',').length, line = budget > 0 && budget <= CMD_EXE_LINE_LIMIT ? second.deny.map(SecondFolderHooks.loose) : second.deny;
  if (!budget || length <= budget / 8 && line.every((rule, i) => rule === second.deny[i])) return { ...second, line: second.deny, args: [] };
  if (extra.some(arg => /^--settings(?:=|$)/.test(arg.trim()))) {
    if (length <= budget / 4) return { ...second, line, args: [] };
    throw Error(`Claude Code 没有启动：这条对话有 ${second.deny.length} 处设成了只看，启动命令放不下。请减少只看的文件夹，或者去掉设置「额外 CLI 参数」里的 --settings，再发一次。`
      + ` / Claude Code was not started: this conversation has ${second.deny.length} places that are read only, too many for the command that starts it. Use fewer read only folders, or remove --settings from the extra CLI arguments in Settings, and send again.`);
  }
  const file = path.join(paths.generated, `workbench.mcp.${id}-folders.json`);
  const held = new Set([paths.generated, await fsp.realpath(paths.generated).catch(() => paths.generated)]);
  await atomicWriteJson(file, { permissions: { deny: [...second.deny, ...[...held].map(at => SecondFolderHooks.rule('Edit', at))] } });
  return { ...second, line: [], args: ['--settings', file] };
}

// One-shot analog of generateSessionMcpConfig for a DAG node's Claude-engine spawn (runClaudeSubAgentOnce)
// — same content, keyed by subagentId instead of a session id. When allowedServerIds is a non-empty array
// (role.mcpServers) the config is narrowed to just those server ids, mirroring the OpenAI subagent path's
// own rule (runSubAgentCore): an explicit mcpServers list restricts which bridged servers a node can reach;
// leaving it unset/empty means "everything the workbench has configured" for exec-tier nodes.
async function generateAgentNodeMcpConfig(subagentId, mode, allowedServerIds, threadServers) {
  const configPath = await generateSessionMcpConfig(subagentId, mode, Object.keys(TOOL_PACK_DESCRIPTIONS));
  try {
    const raw = JSON.parse(await fsp.readFile(configPath, 'utf8'));
    const own = raw.mcpServers && raw.mcpServers[RUYI_MCP_SERVER_ID];
    if (own) own.env = { ...(own.env || {}), WCW_DISABLE_USER_INPUT: '1' };
    // This helper is used only for exec-tier Claude nodes. Preserve their explicit direct-MCP contract;
    // the main interactive Claude path uses adaptive proxies instead.
    const nodeConfig = await readConfig().catch(() => null);
    await awaitDesktopMcpKnown(nodeConfig);
    addExternalMcpServersToMap(raw.mcpServers, nodeConfig);
    if (Array.isArray(allowedServerIds) && allowedServerIds.length) {
      const allowed = new Set(allowedServerIds.map(canonicalRuyiMcpServerId)); // 3.0:未经清洗的角色(.md 前言)里的旧 id 也认
      raw.mcpServers = Object.fromEntries(Object.entries(raw.mcpServers || {}).filter(([id]) => allowed.has(id)));
    }
    if (Array.isArray(threadServers)) {
      raw.mcpServers = Object.fromEntries(Object.entries(raw.mcpServers || {})
        .filter(([id]) => id === RUYI_MCP_SERVER_ID || threadServers.includes(id)));
    }
    await atomicWriteJson(configPath, raw);
  } catch (error) {
    if (Array.isArray(threadServers)) throw error; // 不得回退到未按线程裁剪的配置。
  }
  return configPath;
}

// --- Interactive stream-json envelopes (defensive; exact shapes are underdocumented). ---
function buildUserEnvelope(text) {
  return { type: 'user', message: { role: 'user', content: [{ type: 'text', text: String(text || '') }] } };
}
// Only this write gets the current memory update. The queue keeps the original parts for the next attempt.
function claudeEnvelopeWithMemory(envelope, news) {
  if (!news) return envelope;
  const { message } = envelope;
  return { ...envelope, message: { ...message, content: [...message.content, { type: 'text', text: news.text }] } };
}
function writeToChild(sessionId, obj) {
  const reg = activeChildren.get(sessionId);
  if (!reg || !reg.child || !reg.child.stdin.writable) return false;
  // reg.early: the first message still waits for the check of a read only folder (05), and nothing may overtake it. reg.tookMessage: its input is not to end now.
  if (reg.early && obj?.type === 'user') return reg.early.push(obj) > 0;
  try {
    if (typeof PrivacyCore !== 'undefined') PrivacyCore.configHooks.assertCliAllowed?.();
    reg.child.stdin.write(JSON.stringify(obj) + '\n', 'utf8'); if (obj?.type === 'user') reg.tookMessage?.(); return true;
  } catch { return false; }
}
// Tools the workbench OWNS the interactive answer for (never intercept tools the CLI runs itself).
function isAskUserTool(name) {
  return typeof name === 'string' && name.replace(/[^a-z]/gi, '').toLowerCase().includes('askuserquestion');
}

async function readBody(req) {
  // 声明长度已超总闸就不必先缓冲 128 MB 再拒(同 readAudioBody 的预检);提前回 413 后客户端可能还在续传,
  // 连接随即被拆,req 上迟到的 error/aborted 挂空接吞掉。apiCode 让 413 不再被 sendError 报成 api.internal_error。
  req.on('error', () => {});
  if (Number(req.headers && req.headers['content-length'] || 0) > MAX_BODY_BYTES) {
    throw Object.assign(new Error('Request body too large'), { statusCode: 413, apiCode: 'api.body_too_large' });
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const err = new Error('Request body too large');
      err.statusCode = 413;
      err.apiCode = 'api.body_too_large';
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// A handler that has read the body to choose the next one hands it on: the request itself can be read only once.
const keptJsonBodies = new WeakMap();
const keepJsonBody = (req, body) => { keptJsonBodies.set(req, body); };

async function readJsonBody(req) {
  if (keptJsonBodies.has(req)) return keptJsonBodies.get(req);
  if (typeof WorkDataSetupHooks !== 'undefined' && WorkDataSetupHooks.cachedBody) { const body = WorkDataSetupHooks.cachedBody(req); if (body) return body; }
  const raw = await readBody(req);
  if (!raw.trim()) return {};
  let value;
  try { value = JSON.parse(raw); }
  catch { throw Object.assign(new Error('request body is not valid JSON'), { statusCode: 400, apiCode: 'api.bad_json' }); }   // C17:客户端的错,回 400 不回 500
  // 合法 JSON 但不是对象(null / 数组 / 字符串 / 数字):按空体处理。约 30 个 handler 直接读 body.xxx,
  // 请求体是 `null` 时就是 TypeError → 500 + http_unhandled 日志;没有任何路由收顶层数组或标量。
  return (value && typeof value === 'object' && !Array.isArray(value)) ? value : {};
}

function send(res, response) {
  res.writeHead(response.status || 200, response.headers || {});
  res.end(response.body || '');
}

function sendError(res, err) {
  const status = err.statusCode || 500;
  send(res, apiFailure(err.apiCode || 'api.internal_error', err.apiParams || {}, err.message || String(err), status));
}

function contentTypeFor(file) {
  const ext = path.extname(file).toLowerCase();
  return {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.ico': 'image/x-icon',
    '.svg': 'image/svg+xml',
  }[ext] || 'application/octet-stream';
}

function staticBase() {
  const ext = path.join(externalRoot(), 'app', 'public');
  if (fs.existsSync(ext)) return ext;
  return path.join(__dirname, 'public');
}

async function serveStatic(urlPath, req) {
  const base = staticBase();
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const full = path.normalize(path.join(base, rel));
  // 第36波(v1.7): 改用 pathWithinRoot 的段比较 —— 此前 startsWith 前缀判定与 pathWithinRoot 注释里批评的
  // classic prefix bug 同款(public-evil/ 这类同级兄弟目录可越界)。
  if (!pathWithinRoot(full, path.normalize(base))) return text('Forbidden', 403);
  try {
    // Inject the per-server token into the HTML shell so the UI can authenticate its /api calls.
    if (full.toLowerCase().endsWith('index.html')) {
      // 47c(S1):浏览器导航不再随 HTML 明文下发 token(token 只在内存 + sessionStorage,view-source/
      // 缓存/抓包 HTML 均不可得)—— 改 bootstrap 握手(app.js 启动时 POST /api/bootstrap 换取)。
      // 非浏览器调用方(curl/node e2e/MCP child:无 Sec-Fetch、无 Origin、非 Mozilla UA)保持 meta
      // 注入兼容。浏览器导航信号任一命中即判浏览器:Sec-Fetch-Dest / Origin / Mozilla UA。
      const h = (req && req.headers) || {};
      const browserNav = Boolean(h['sec-fetch-dest']) || Boolean(h.origin) || /mozilla/i.test(String(h['user-agent'] || ''));
      // 安全走查 S13:非本机对端(--allow-remote 绑了非回环地址)任何情况下都不下发 token,哪怕它没带浏览器信号。
      const remotePeer = !requestIsLoopback(req);
      // The mark of the look comes with the page, so that the first thing painted is already the right one: in any window, on any port, before a single script has run.
      const old = await readConfig({ cliPaths: 'provisional' }).then(config => config.newLook === false, () => false);
      const html = (await fsp.readFile(full, 'utf8')).replace(' data-look="next"', old ? '' : ' data-look="next"').replace('__WCW_TOKEN__', browserNav ? '' : (remotePeer ? '' : (RUNTIME.token || '')));
      return { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }, body: html };
    }
    const body = await fsp.readFile(full);
    // v1.0.2 返修二:静态资产此前【零缓存头】—— 浏览器可能沿用缓存的旧 app.js/styles.css,用户换了新包
    // 却仍跑旧前端,一切修复"看起来都没修"(真机反馈坐实的怀疑路径)。产品模型是 overlay 增量更新,
    // 静态资产必须即时生效:与 index.html 一致,一律 no-store(本地回环,重取零网络成本)。
    return { status: 200, headers: { 'content-type': contentTypeFor(full), 'cache-control': 'no-store' }, body };
  } catch {
    return text('Not found', 404);
  }
}

// CSRF/local-RCE defense. Same-origin browser requests carry a matching Origin; cross-site pages
// carry a foreign Origin (reject). Non-browser callers (curl, the MCP child) carry no Origin.
// v1.4.6-S1 (DNS-rebinding defense): the Host header MUST be exactly this local server's loopback
// authority. A DNS-rebinding page reaches us with Host = attacker-domain:port (its own Origin would then
// "self-match" that Host, which is why the old self-consistency check let it through). By pinning Host to
// 127.0.0.1/localhost/[::1] : RUNTIME.port we reject any rebound name outright. Node/CLI callers connect
// straight to 127.0.0.1:port, so their Host header already matches — no legitimate caller is affected.
function listenerUrl(host, port) {
  return 'http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + port + '/';
}
function hostAllowed(req) {
  const host = String(req.headers.host || '').toLowerCase();
  const p = RUNTIME.port;
  if (host === `127.0.0.1:${p}` || host === `localhost:${p}` || host === `[::1]:${p}`) return true;
  return isLoopbackBindHost(RUNTIME.host) && host === new URL(listenerUrl(RUNTIME.host, p)).host;
}
// 安全走查 S13:Host 头是客户端自己写的,挡不住「绑了非回环地址 + 远端把 Host 写成 127.0.0.1:PORT」。
// 所以再加一层看【TCP 对端地址】(req.socket.remoteAddress,内核给的,改不了):127.0.0.0/8、::1、::ffff:127.x 才算本机。
// `--host` 绑非回环本来就要显式 `--allow-remote`(见 13 的 resolveBindHost);即使放行,非本机对端也拿不到 token
// (/api/bootstrap 与页面里的 token 注入都拒),其余接口一律要带头 token。没有 socket 的测试替身按本机算;
// 有 socket 却读不出对端地址(连接已断)按非本机算,偏安全。
function isLoopbackAddress(addr) {
  const a = String(addr == null ? '' : addr).trim().toLowerCase();
  if (!a) return false;
  if (a === '::1' || a === '[::1]' || a === 'localhost') return true;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(a);
  const v4 = mapped ? mapped[1] : a;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v4);
  return Boolean(m) && Number(m[1]) === 127 && [m[2], m[3], m[4]].every(n => Number(n) <= 255);
}
function requestIsLoopback(req) {
  if (!req || !req.socket) return true;
  return isLoopbackAddress(req.socket.remoteAddress);
}
// 绑定地址是不是回环:只认字面的 127.0.0.0/8、::1、localhost。0.0.0.0 / :: / 局域网 IP / 任意主机名都算非回环。
function isLoopbackBindHost(host) {
  const h = String(host == null ? '' : host).trim().toLowerCase();
  if (h === 'localhost') return true;
  return isLoopbackAddress(h.replace(/^\[|\]$/g, ''));
}
function originOk(req) {
  // Host allowlist FIRST — this is the DNS-rebinding gate and applies even when no Origin is present.
  if (!hostAllowed(req)) return false;
  const origin = req.headers.origin;
  if (!origin) return true; // no Origin => not a browser cross-site request
  const host = req.headers.host || `${RUNTIME.host}:${RUNTIME.port}`;
  try { return new URL(origin).host === host; } catch { return false; }
}
// 代码走查 C16:比较 token 用定长时间比较(=== 在第一个不同字符处就返回,理论上可逐字符测时)。
function tokenMatches(candidate) {
  if (!RUNTIME.token || typeof candidate !== 'string') return false;
  const a = Buffer.from(candidate, 'utf8'), b = Buffer.from(String(RUNTIME.token), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function tokenOk(req) {
  return tokenMatches(req.headers['x-wcw-token']);
}
// 第33波:声明式 auth 路由表 + deny-by-default(治 S0 教训 opt-in 名单根因 + 第29波 backlog #0 GET 面)。
// authorizeRoute 对 handleApi 每个路由按 ROUTE_AUTH first-match 判定鉴权级别;未匹配 -> 拒(403)。
// 级别:open(低敏读)/origin(同源或 loopback 非浏览器)/token(始终 tokenOk)/
//      token-browser(浏览器须 token,loopback 须同源,与 v1.4.6-S1 纪律一致)/body-token(handler 自查 body token)。
// 14 处 handler 内 tokenOk 自查保留作纵深(表为主、自查兜底误分类);Host 门在 HTTP handler 顶层 hostAllowed(全请求)。
// 110-2a: ROUTE_AUTH 路由鉴权表抽至 01b-route-auth.js。
function authorizeRoute(req, method, pathname) {
  const m = method === 'HEAD' ? 'GET' : method;
  const browser = Boolean(req.headers.origin) || Boolean(req.headers['sec-fetch-site']) || Boolean(req.headers['sec-fetch-mode']);
  // 安全走查 S13:非本机对端(只可能出现在显式 --allow-remote 绑了非回环地址时)——bootstrap 一律拒(不给它 token),
  // 其余 open / origin / token-browser 级路由也一律要头 token(它们对本机放行的前提是「对端在本机」,对远端不成立)。
  const remote = !requestIsLoopback(req);
  for (const r of ROUTE_AUTH) {
    if (r.m !== '*' && r.m !== m) continue;
    const match = r.prefix ? pathname.startsWith(r.p) : pathname === r.p;
    if (!match) continue;
    // Consumer transport precheck grants no management authority. The exact
    // owner authenticates the token hash before reading its bounded body.
    if (r.auth === 'internal-mcp') {
      return m === 'POST' && !r.prefix && pathname === '/api/mcp/internal/request' && !remote && !browser
        && !req.headers.origin && !req.headers['sec-fetch-site'] && !req.headers['sec-fetch-mode']
        && typeof req.headers['x-ruyi-internal-mcp-cap'] === 'string' && /^[a-f0-9]{64}$/.test(req.headers['x-ruyi-internal-mcp-cap'])
        && (!req.headers['content-length'] || /^\d{1,9}$/.test(req.headers['content-length']) && Number(req.headers['content-length']) <= MAX_BODY_BYTES)
        ? null : 'internal relay request not authorized';
    }
    if (r.auth === 'mcp-consumer') {
      return m === 'POST' && !r.prefix && pathname === '/api/mcp/consumer' && !remote && !browser
        && typeof req.headers['x-ruyi-mcp-consumer'] === 'string'
        && /^[a-f0-9]{64}$/.test(req.headers['x-ruyi-mcp-consumer'])
        && (!req.headers['content-length'] || /^\d{1,7}$/.test(req.headers['content-length']) && Number(req.headers['content-length']) <= 1048576)
        ? null : 'consumer request not authorized';
    }
    if (remote && r.auth !== 'body-token') {
      if (pathname === '/api/bootstrap') return 'remote client not allowed';
      return tokenOk(req) ? null : 'missing or invalid workbench token';
    }
    switch (r.auth) {
      case 'open': return null;
      case 'origin': return originOk(req) ? null : 'cross-origin request rejected';
      case 'token': return tokenOk(req) ? null : 'missing or invalid workbench token';
      case 'token-browser':
        if (browser) return tokenOk(req) ? null : 'missing or invalid workbench token';
        return originOk(req) ? null : 'cross-origin request rejected';
      // 3.0 收口走查(第四波):body-token 的 token 在请求体里,handler 要先把体读完(上限 128MB)才验得了 —— 修前这一档对所有请求放行,
      // 任意网页 `fetch(…, {mode:'no-cors', body: 'a'.repeat(1e8)})`(简单请求,无预检)就能让工作台每请求缓冲约 100MB(实测 RSS
      // 106→297MB),并发几发足以压垮进程。合法调用方(MCP 子进程的 node 回环)不带 Origin / Sec-Fetch-*;
      // 浏览器发来的只放同源,跨站在读体之前就拒。
      case 'body-token': {
        const secSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
        return (browser && (!originOk(req) || secSite === 'cross-site' || secSite === 'same-site')) ? 'cross-origin request rejected' : null;
      }
      default: return 'unknown auth level';
    }
  }
  return 'route not authorized';
}
// F4 (安全·消毒): accept only a well-formed session id. Returns the id unchanged when it matches the
// canonical shape (letters/digits/_/-, 1..64), else null. Real ids look like `session_<hex>` → pass
// naturally. Callers treat null as a 400. Blocks path-ish / oversized / control-char ids from ever
// reaching loadSession / journal / activeChildren lookups.
// 会话目录里还住着不是会话的 .json:侧栏索引 index.json、内容搜索索引 _search-index-v1.json(13d)。它们的文件名
// 本身形状合法,修前 GET /api/sessions/_search-index-v1 会把搜索索引当成 v1 会话「懒迁移」(头被改写、旁边长出
// 两个正文),DELETE /api/sessions/index 直接 unlink 侧栏索引。所以保留名一律不是会话 id:`index`,以及任何以
// `_` 开头的名字(工作台自己往会话目录里放的旁车文件都用这个前缀,以后新加的也照此起名)。真会话 id 的形状是
// makeId('sess') 的 `sess_<16 hex>`、管家会话的 `steward`,都不受影响。
// 同一张表里还有 Windows 的保留设备名:`CON.json` / `NUL.json` 在 Win32 路径语义下指向设备而不是文件
// (大小写不敏感,所以比对前先转小写 —— `INDEX.json` 在 NTFS 上也就是 index.json)。
const RESERVED_SESSION_FILE_IDS = new Set([
  'index', 'con', 'prn', 'aux', 'nul',
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);
function safeSessionId(raw) {
  const s = String(raw == null ? '' : raw);
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(s)) return null;
  if (s.startsWith('_') || RESERVED_SESSION_FILE_IDS.has(s.toLowerCase())) return null;
  return s;
}

// 会话 id 拼成文件名的咽喉点:不合形的 id 在这里就拒掉(抛错),不靠每个调用方记得先 safeSessionId ——
// 修前有几条路由(/api/chat/stream、/api/session/skills、/api/session/memories、工具上下文)直接拿请求体里的
// sessionId 拼路径,`../config` 就读到了 <数据根>/config.json(连同服务商密钥)当会话回显出去。
function assertSessionIdForPath(id) {
  if (safeSessionId(id) === null) throw new Error('invalid session id');
  return String(id);
}
function sessionPath(id) {
  return path.join(paths.sessions, `${assertSessionIdForPath(id)}.json`);
}
// 第25波对抗轮: per-session 写链(见 saveSession)—— 与 agentRunWriteChains 同范式。
const sessionWriteChains = new Map();
