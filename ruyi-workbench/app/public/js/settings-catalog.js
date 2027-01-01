// 设置补全目录（用户 2026-10-01：「把所有能配置的都放进设置页，且要美观」）。
//
// 修前约 70 个用户可配的 config 键在设置弹窗里没有任何控件，只能手改 config.json —— 其中有几条的提示词与管家文案
// 还明说「只能用户到设置面板改」（allowCommandTools／allowDesktopTools／includeWorkbenchMcp），面板里却没有。
// 本模块是这些键的【唯一】登记处：一行一个键（标签、说明、取值范围、显示单位、挂在哪个页签哪一段），
// 渲染、回填、写盘全部从这张表推出来，不再逐个手抄 HTML 与补丁构造器。
//
// 分层：上半是零 DOM 的纯函数（值换算、补丁构造、依赖判定），unit/settings-catalog.test.js 直接 import 钉；
// 下半是 DOM 渲染，由 provider-settings.js 注入 t／saveConfigPartial／保存后钩子，本模块不 import 任何兄弟模块
// （不进依赖环，也不会因为别的模块挂掉而整条 import 失败）。
//
// 钳位口径与服务端 normalizeConfig（app/src/01-config.js）一致；服务端仍会再钳一次，这里钳是为了界面上回显的值
// 就是落盘的值，不让用户看到一个「存了但其实被改掉」的数。

/* ═══════════════ 目录 ═══════════════ */
// field.type：toggle | number | select | text | textarea | lines | allowRules | tierMap
// number 的 scale：落盘值 = 显示值 × scale（分钟→毫秒 60000、秒→毫秒 1000、百分比→比例 0.01）。
// zeroOff：0 表示「不设／关闭」，不受 min 约束（服务端同样把 0 当关闭）。
// dependsOn：{ key, equals } —— 依赖项不满足时控件置灰（不隐藏：用户要看得见「还有这么一项」）。
// path：嵌套键（如 searchBackend.fallbackToBuiltin），写盘时连同父对象的现值一起回传。
const MIN = 60000;
const SEC = 1000;
const PCT = 0.01;

export const SETTINGS_CATALOG = Object.freeze([
  // ── 基础 ──
  {
    id: 'setcatAppearance', tab: 'basic', titleKey: 'settings.catalog.appearance.title',
    fields: [
      { key: 'theme', type: 'select', level: 'basic', hint: false, options: ['system', 'light', 'dark'], optionKeyPrefix: 'settings.catalog.theme.', fallback: 'system' },
      { key: 'newLook', type: 'toggle', level: 'basic', fallback: false },   // js/look.js, as long as there are two looks
    ],
  },
  {
    id: 'setcatInstructions', tab: 'basic', titleKey: 'settings.catalog.instructions.title', hintKey: 'settings.catalog.instructions.hint',
    fields: [
      { key: 'appendSystemPrompt', type: 'textarea', level: 'basic', maxLength: 8000, rows: 4, fallback: '' },
    ],
  },
  {
    id: 'setcatStewardRoot', tab: 'basic', titleKey: 'settings.catalog.stewardRoot.title',
    fields: [
      { key: 'stewardWorkspaceRoot', type: 'text', maxLength: 400, fallback: '', placeholderKey: 'settings.catalog.stewardWorkspaceRoot.placeholder' },
    ],
  },
  // ── 权限与安全 ──
  {
    id: 'setcatToolGates', tab: 'security', titleKey: 'settings.catalog.toolGates.title', hintKey: 'settings.catalog.toolGates.hint',
    fields: [
      { key: 'allowCommandTools', type: 'toggle', fallback: true },
      { key: 'allowDesktopTools', type: 'toggle', fallback: true },
    ],
  },
  // 3.4:在任何程序里都管用的停止键(服务端 13by,桌面组件 utils/hands.py)。只列核对过、不与 Windows、输入法、读屏软件冲突的几个。
  {
    id: 'setcatDesktopStop', tab: 'security', titleKey: 'settings.catalog.desktopStop.title', hintKey: 'settings.catalog.desktopStop.hint',
    fields: [
      { key: 'desktopStopKey', type: 'select', options: ['ctrl-alt-esc', 'ctrl-alt-backspace', 'pause', 'off'], optionKeyPrefix: 'settings.catalog.stopKey.', fallback: 'ctrl-alt-esc' },
      { key: 'desktopPauseOnPerson', type: 'toggle', fallback: false },
      { key: 'desktopSharing', type: 'toggle', fallback: false },
      { key: 'desktopPresenting', type: 'toggle', fallback: false },
    ],
  },
  {
    id: 'setcatAllowRules', tab: 'security', titleKey: 'settings.catalog.allowRules.title', hintKey: 'settings.catalog.allowRules.hint',
    fields: [{ key: 'toolAllowRules', type: 'allowRules' }],
  },
  {
    id: 'setcatTierMap', tab: 'security', titleKey: 'settings.catalog.tierMap.title', hintKey: 'settings.catalog.tierMap.hint',
    fields: [{ key: 'bridgedToolTiers', type: 'tierMap' }],
  },
  {
    id: 'setcatUnattended', tab: 'security', titleKey: 'settings.catalog.unattended.title',
    fields: [
      { key: 'autonomyPauseOnTimeout', type: 'toggle', fallback: false },
      { key: 'autonomyPauseTtlMs', type: 'number', scale: MIN, min: 5, max: 360, unitKey: 'settings.catalog.unit.minutes', fallback: 2700000,
        dependsOn: { key: 'autonomyPauseOnTimeout', equals: true } },
      { key: 'autonomyAutoResume', type: 'toggle', fallback: false },
      { key: 'keepComputerAwake', type: 'toggle', fallback: true },   // 170-11,服务端 13bz
    ],
  },
  // ── 用量与限额 ──
  {
    id: 'setcatBudgetGuard', tab: 'limits', titleKey: 'settings.catalog.budgetGuard.title', hintKey: 'settings.catalog.budgetGuard.hint',
    fields: [
      { key: 'runtimeBudgetGuardV1', type: 'toggle', fallback: false },
      { key: 'budgetGuardTurnTokensV1', type: 'number', min: 1, max: 10000000, zeroOff: true, step: 1000, unitKey: 'settings.catalog.unit.tokens', fallback: 0,
        dependsOn: { key: 'runtimeBudgetGuardV1', equals: true } },
      { key: 'budgetGuardWarnRatioV1', type: 'number', scale: PCT, min: 10, max: 99, unitKey: 'settings.catalog.unit.percent', fallback: 0.8,
        dependsOn: { key: 'runtimeBudgetGuardV1', equals: true } },
    ],
  },
  {
    id: 'setcatToolTime', tab: 'limits', titleKey: 'settings.catalog.toolTime.title', hintKey: 'settings.catalog.toolTime.hint',
    fields: [
      { key: 'runtimeToolTimeBudgetV1', type: 'toggle', fallback: false },
      { key: 'toolTimeBudgetWarnMsV1', type: 'number', scale: SEC, min: 1, max: 3600, zeroOff: true, unitKey: 'settings.catalog.unit.seconds', fallback: 0,
        dependsOn: { key: 'runtimeToolTimeBudgetV1', equals: true } },
      { key: 'toolTimeBudgetHardMsV1', type: 'number', scale: SEC, min: 5, max: 7200, zeroOff: true, unitKey: 'settings.catalog.unit.seconds', fallback: 0,
        dependsOn: { key: 'runtimeToolTimeBudgetV1', equals: true } },
    ],
  },
  {
    id: 'setcatContext', tab: 'limits', titleKey: 'settings.catalog.context.title',
    fields: [
      { key: 'autoCompactThreshold', type: 'number', scale: PCT, min: 50, max: 95, unitKey: 'settings.catalog.unit.percent', fallback: 0.85 },
      { key: 'autoCompactMaxTokens', type: 'number', min: 20000, max: 2000000, zeroOff: true, unitKey: 'settings.catalog.unit.tokens', fallback: 0 },
      { key: 'shellSessionMax', type: 'number', min: 1, max: 24, fallback: 6 },
    ],
  },
  {
    id: 'setcatTaskPool', tab: 'limits', titleKey: 'settings.catalog.taskPool.title', hintKey: 'settings.catalog.taskPool.hint',
    fields: [
      { key: 'agentTaskPoolPolicy', type: 'select', options: ['manual', 'auto-capped', 'off'], optionKeyPrefix: 'settings.catalog.taskPool.', fallback: 'manual' },
      { key: 'agentTaskPoolAutoCap', type: 'number', min: 0, max: 64, fallback: 3, dependsOn: { key: 'agentTaskPoolPolicy', equals: 'auto-capped' } },
      { key: 'agentAutoModelTiering', type: 'toggle', fallback: false },
      { key: 'agentSubWorkspacesV1', type: 'toggle', fallback: true },
      { key: 'filesPastCommandsV1', type: 'toggle', fallback: true },
      { key: 'folderNewsV1', type: 'toggle', fallback: true },
    ],
  },
  {
    id: 'setcatMemoryCap', tab: 'limits', titleKey: 'settings.catalog.memoryCap.title', hintKey: 'settings.catalog.memoryCap.hint', fold: true,
    fields: [
      { key: 'memoryRelevanceMaxV1', type: 'number', min: 0, max: 256, fallback: 64 },
      { key: 'coreMemoryMaxItemsV1', type: 'number', min: 0, max: 2000, fallback: 200 },
      { key: 'coreMemoryCharBudgetV1', type: 'number', min: 0, max: 200000, step: 1000, unitKey: 'settings.catalog.unit.chars', fallback: 16000 },
      { key: 'memoryFixedSelectionMaxV1', type: 'number', min: 1, max: 1024, fallback: 64 },
      { key: 'memoryIndexCharCapV1', type: 'number', min: 500, max: 100000, step: 500, unitKey: 'settings.catalog.unit.chars', fallback: 16000 },
    ],
  },
  // ── 语音 ──
  {
    id: 'setcatTalk', tab: 'voice', titleKey: 'settings.catalog.talk.title', hintKey: 'settings.catalog.talk.hint',   // js/talk-page.js
    fields: [
      { key: 'liveTalk', type: 'toggle', level: 'basic', fallback: false },
      { key: 'liveTalkWay', type: 'select', level: 'basic', options: ['ask', 'live', 'box'], optionKeyPrefix: 'settings.catalog.talkWay.', fallback: 'ask', dependsOn: { key: 'liveTalk', equals: true } },
      { key: 'liveTalkName', type: 'text', level: 'basic', maxLength: 12, fallback: '如意', dependsOn: { key: 'liveTalk', equals: true } },
      { key: 'liveTalkUnnamed', type: 'select', level: 'basic', options: ['look', 'skip'], optionKeyPrefix: 'settings.catalog.talkUnnamed.', fallback: 'look', dependsOn: { key: 'liveTalk', equals: true } },
      // 只管开口说的活（服务端 13by talks）。桌面控制是旧版、不懂这条规矩时，下面多一句话说明它暂时不管用。
      { key: 'desktopSharingInTalk', type: 'toggle', level: 'basic', fallback: true, dependsOn: { key: 'liveTalk', equals: true }, status: 'desktopHands' },
      { key: 'liveTalkAloud', type: 'select', level: 'basic', options: ['results', 'none'], optionKeyPrefix: 'settings.catalog.talkAloud.', fallback: 'results', dependsOn: { key: 'liveTalk', equals: true } },
      { key: 'liveTalkService', type: 'select', level: 'basic', options: ['off', 'qwen', 'doubao'], optionKeyPrefix: 'settings.catalog.talkService.', fallback: 'off', dependsOn: { key: 'liveTalk', equals: true } },
    ],
  },
  // ── 管家 ──
  {
    id: 'setcatScheduler', tab: 'steward', titleKey: 'settings.catalog.scheduler.title', hintKey: 'settings.catalog.scheduler.hint',
    fields: [
      { key: 'schedulerEnabledV1', type: 'toggle', fallback: true },
      { key: 'schedulerAskWaitMinutes', type: 'number', min: 1, max: 240, unitKey: 'settings.catalog.unit.minutes', fallback: 30,
        dependsOn: { key: 'schedulerEnabledV1', equals: true } },
    ],
  },
  {
    id: 'setcatStewardPace', tab: 'steward', titleKey: 'settings.catalog.stewardPace.title',
    fields: [
      { key: 'stewardNotifyPerHour', type: 'number', min: 1, max: 60, unitKey: 'settings.catalog.unit.perHour', fallback: 6 },
      { key: 'stewardReadBudgetChars', type: 'number', min: 4000, max: 400000, step: 1000, unitKey: 'settings.catalog.unit.chars', fallback: 48000 },
    ],
  },
  // ── 模型分配 ──
  // 这台电脑上的程序（167）：没用过 Claude Code 的人看不到它，这里是把它叫回来的唯一一处；Ctrl+K 里搜它的名字也到这里。
  {
    id: 'setcatPrograms', tab: 'models', titleKey: 'settings.catalog.programs.title',
    fields: [{ key: 'useClaudeCode', type: 'toggle', fallback: true, status: 'claudeCode' }],   // the line below it: js/claude-code-use.js
  },
  // ── Agent CLI ──
  {
    id: 'setcatCliDirs', tab: 'claude', titleKey: 'settings.catalog.cliDirs.title', hintKey: 'settings.catalog.cliDirs.hint',
    fields: [{ key: 'additionalDirectories', type: 'lines', rows: 3, fallback: [] }],
  },
  // ── 联网搜索 ──
  // 设置「网络」:管整个如意的两件事(服务端 11h)。needs:运行的 Node 没有那个函数时这一行不出现(/api/status 的 network)。
  {
    id: 'setcatOutbound', tab: 'network', titleKey: 'settings.catalog.outbound.title', hintKey: 'settings.catalog.outbound.hint', before: 'settingsSecSearch',
    needsKey: 'settings.catalog.outbound.needsNode',
    fields: [
      { key: 'trustSystemCertificates', type: 'toggle', needs: 'certificates', fallback: false },
      { key: 'networkProxyMode', type: 'select', needs: 'proxy', options: ['off', 'system', 'manual'], optionKeyPrefix: 'settings.catalog.proxyMode.', fallback: 'off' },
      { key: 'networkProxyUrl', type: 'text', needs: 'proxy', format: 'proxy', refusedKey: 'settings.catalog.networkProxyUrl.refused', maxLength: 500, fallback: '', placeholderKey: 'settings.catalog.networkProxyUrl.placeholder',
        dependsOn: { key: 'networkProxyMode', equals: 'manual' } },
      { key: 'networkProxyBypass', type: 'text', needs: 'proxy', maxLength: 1000, fallback: '', placeholderKey: 'settings.catalog.networkProxyBypass.placeholder',
        dependsOn: { key: 'networkProxyMode', equals: 'manual' } },
    ],
  },
  {
    id: 'setcatNetworkExtra', tab: 'network', titleKey: 'settings.catalog.networkExtra.title',
    fields: [
      { key: 'searchBackend.fallbackToBuiltin', path: ['searchBackend', 'fallbackToBuiltin'], type: 'toggle', fallback: false },
      { key: 'capabilityProbeUrl', type: 'text', maxLength: 400, fallback: '', placeholderKey: 'settings.catalog.capabilityProbeUrl.placeholder' },
    ],
  },
  // ── 集成与 MCP ──
  {
    id: 'setcatMcpExtra', tab: 'integrations', titleKey: 'settings.catalog.mcpExtra.title', before: 'toolboxSettingsHost',
    fields: [
      { key: 'includeWorkbenchMcp', type: 'toggle', fallback: true, claudeOnly: true },
      { key: 'enableMcpDropIn', type: 'toggle', fallback: true },
      { key: 'toolCatalogCacheTtlMs', type: 'number', scale: SEC, min: 5, max: 600, unitKey: 'settings.catalog.unit.seconds', fallback: 60000 },
    ],
  },
  // ── 高级 ──
  {
    id: 'setcatDiagnostics', tab: 'advanced', titleKey: 'settings.catalog.diagnostics.title',
    fields: [
      { key: 'monitorIncremental', type: 'toggle', fallback: true },
      { key: 'sessionSearchIndexV1', type: 'toggle', fallback: true },
      { key: 'sessionSearchIndexPausedV1', type: 'toggle', fallback: false, dependsOn: { key: 'sessionSearchIndexV1', equals: true } },
      // 150 U10：「记忆语义检索」(runtimeMemoryVectorRecallV1)与「本地语义检索增强」(semanticRetrievalV1)合成这一个开关。
      // 拨它一次两个键一起写(alsoWrites);没拨过的老配置原样生效 —— 只关过记忆那一半的人,状态行如实说「记忆仍只用关键词」
      // (semanticSwitchStatus),不替他悄悄打开。status:'semanticRuntime' = 行内显示模型此刻的状态(/api/status 的同名字段)。
      { key: 'semanticRetrievalV1', type: 'toggle', fallback: true, alsoWrites: ['runtimeMemoryVectorRecallV1'], status: 'semanticRuntime' },
    ],
  },
  {
    id: 'setcatExperiments', tab: 'advanced', titleKey: 'settings.catalog.experiments.title', hintKey: 'settings.catalog.experiments.hint', fold: true,
    fields: [
      { key: 'runtimeSummarySingleShotV1', type: 'toggle', fallback: true },
      { key: 'runtimeSummaryFactTableV1', type: 'toggle', fallback: true },
      { key: 'summaryFactTableMaxSamplesV1', type: 'number', min: 4, max: 64, fallback: 64, dependsOn: { key: 'runtimeSummaryFactTableV1', equals: true } },
      { key: 'runtimeSummaryRefineV1', type: 'toggle', fallback: false },
      { key: 'runtimeSummaryEntityCheckV1', type: 'toggle', fallback: true },
      { key: 'runtimeSummaryPromptI18nV1', type: 'toggle', fallback: true },
      { key: 'runtimeCompactPrefixReuseV1', type: 'toggle', fallback: true },
      { key: 'runtimeSessionNotesV1', type: 'toggle', fallback: true },
      { key: 'runtimeSessionNotesInjectV1', type: 'toggle', fallback: true, dependsOn: { key: 'runtimeSessionNotesV1', equals: true } },
      { key: 'runtimeSessionNotesMergeV1', type: 'toggle', fallback: true, dependsOn: { key: 'runtimeSessionNotesV1', equals: true } },
      { key: 'runtimeObservationReducerV1', type: 'toggle', fallback: true },
      { key: 'runtimeObservationRecallV1', type: 'toggle', fallback: true },
      { key: 'runtimeHistoryReadDedupV1', type: 'toggle', fallback: true },
      { key: 'runtimeReseedTailUnitsV1', type: 'toggle', fallback: true },
      { key: 'runtimeReseedReattachFilesV1', type: 'toggle', fallback: false },
      { key: 'runtimeEvaporateBudgetBoundaryV1', type: 'toggle', fallback: false },
      { key: 'runtimeEstimateBucketsV1', type: 'toggle', fallback: true },
      { key: 'runtimeToolRetrievalV1', type: 'toggle', fallback: false },
      { key: 'runtimeAppendOnlyToolSchemasV1', type: 'toggle', fallback: true },
      { key: 'runtimeVolatileTailLayoutV1', type: 'toggle', fallback: true },
      { key: 'runtimeExecResultCacheV1', type: 'toggle', fallback: true },
      { key: 'execResultCacheMaxEntriesV1', type: 'number', min: 0, max: 2000, fallback: 200, dependsOn: { key: 'runtimeExecResultCacheV1', equals: true } },
      { key: 'boundedReadSchedulerV1', type: 'toggle', fallback: true },
      { key: 'boundedReadConcurrencyV1', type: 'number', min: 1, max: 32, fallback: 8, dependsOn: { key: 'boundedReadSchedulerV1', equals: true } },
      { key: 'metaToolHintsV1', type: 'toggle', fallback: false },
      { key: 'actionArgumentModelViewV1', type: 'toggle', fallback: false },
    ],
  },
  {
    id: 'setcatObservability', tab: 'advanced', titleKey: 'settings.catalog.observability.title', hintKey: 'settings.catalog.observability.hint', fold: true,
    fields: [
      { key: 'runtimeOptimizationShadowV1', type: 'toggle', fallback: true },
      { key: 'toolEconomicsShadowV1', type: 'toggle', fallback: true },
      { key: 'runtimeFailureTelemetryV1', type: 'toggle', fallback: false },
      { key: 'runtimeToolTimeBudgetShadowV1', type: 'toggle', fallback: false },
      { key: 'toolByteBudgetShadowBytesV1', type: 'number', scale: 1024 * 1024, min: 0, max: 100, unitKey: 'settings.catalog.unit.mb', fallback: 0 },
    ],
  },
]);

/* ═══════════════ 自己有位置的表单 ═══════════════ */
// 页面保留页签、段落、标题与说明（index.html），控件与它们的文字从这张表画进 <template data-form="<id>"> 的位置，
// 画出来的元素、id、data-i18n 与手写时一样。一行 = 一个字段，或 { grid: [字段], only, cls }（两列网格）。
// type：select | check | text | password | number | int | digits | lines | wait
//   int    = 整数框：清空或填的不是数 → 写常用值；fallback 按落盘单位，min/max 按界面单位，scale 同上面那张表。
//   wait   = 等待时限下拉，候选与回填在 provider-settings.js（落盘值不在档位里时补一条）。
// group：与同组的字段一起写盘（补丁构造器在 provider-settings.js 的 INSTANT_SETTINGS）；path：回填读哪里。
// level：'basic' = 以后短设置页上常驻的那几项（不必进专家区就该看得到的）；缺省 'all'。现在还不显示。
// 选项的值 = 文案键的最后一段。键整个写出来：unit/locale-keys-used 按字面找每条文案的用处。
const choose = (...keys) => keys.map(key => [key.slice(key.lastIndexOf('.') + 1), key]);
const sub = (group, name, field) => ({ key: `${group}.${name}`, path: [group, name], group, ...field });

export const SETTINGS_FORMS = Object.freeze([
  { id: 'interface', tab: 'basic', rows: [
    { key: 'locale', id: 'cfgLocale', type: 'select', level: 'basic', label: 'settings.language', fallback: 'auto',
      options: [['auto', 'settings.language.auto'], ['zh-CN', 'settings.language.zhCN'], ['en-US', 'settings.language.enUS']] },
    { grid: [
      { key: 'uiMode', id: 'cfgUiMode', type: 'select', label: 'settings.uiMode', fallback: 'pro', options: choose('settings.uiMode.pro', 'settings.uiMode.simple') },
      { key: 'outputStyle', id: 'cfgOutputStyle', type: 'select', label: 'settings.outputStyle', fallback: 'detailed', options: choose('settings.outputStyle.detailed', 'settings.outputStyle.concise') },
    ] },
  ] },
  { id: 'closing', tab: 'basic', rows: [
    { key: 'killOnDisconnect', id: 'cfgKillDisc', type: 'check', label: 'settings.stopTasksOnClose' },
  ] },
  { id: 'wait', tab: 'security', rows: [{ grid: [
    { key: 'permissionTimeoutMs', id: 'cfgPermissionTimeout', type: 'wait', level: 'basic', label: 'settings.security.permissionTimeout', choices: [0, 30000, 60000, 120000, 300000, 600000] },
    { key: 'questionTimeoutMs', id: 'cfgQuestionTimeout', type: 'wait', label: 'settings.security.questionTimeout', choices: [0, 300000, 900000, 1800000, 3600000] },
  ] }] },
  { id: 'bridge', tab: 'security', rows: [
    { key: 'permissionBridge', id: 'cfgPermBridge', type: 'check', label: 'settings.permissionBridge' },
  ] },
  // 兼容模型的起始轮数和进展续增规则。
  { id: 'turns', tab: 'limits', rows: [{ cls: 'settings-expert-only', grid: [
    { key: 'openaiMaxToolIterations', id: 'cfgOpenaiMaxToolIterations', type: 'int', min: 1, max: 200, fallback: 100, label: 'settings.advanced.maxToolIterations', help: 'settings.advanced.maxToolIterations.hint', attrs: { step: 1, placeholder: '100' } },
    { key: 'maxTurns', id: 'cfgMaxTurns', type: 'digits', only: 'claude', label: 'settings.maxTurns', ph: 'settings.maxTurnsPlaceholder' },
  ] }] },
  { id: 'agents', tab: 'limits', rows: [
    { cls: 'settings-expert-only', grid: [
      { key: 'subagentMaxConcurrent', id: 'cfgSubagentMaxConcurrent', type: 'int', min: 1, max: 64, fallback: 16, label: 'settings.advanced.subagentConcurrency', help: 'settings.advanced.subagentConcurrency.hint', attrs: { step: 1, placeholder: '16' } },
      { key: 'subagentMaxPerTurn', id: 'cfgSubagentMaxPerTurn', type: 'int', min: 0, max: 256, fallback: 64, label: 'settings.advanced.subagentPerTurn', help: 'settings.advanced.subagentPerTurn.hint', attrs: { step: 1, placeholder: '64' } },
    ] },
    { key: 'agentAutoWake', id: 'cfgAgentAutoWake', type: 'check', fallback: true, label: 'settings.advanced.agentAutoWake', help: 'settings.advanced.agentAutoWake.hint' },
  ] },
  // turnIdleTimeoutMs：服务端钳 [1, 60] 分钟、出厂 10 分钟（01-config normalizeConfig）。
  { id: 'workflow', tab: 'limits', rows: [
    { grid: [
      { key: 'agentWorkflowMaxNodes', id: 'cfgAgentWorkflowMaxNodes', type: 'int', min: 1, max: 256, fallback: 128, label: 'settings.advanced.workflowMaxNodes', help: 'settings.advanced.workflowMaxNodes.hint', attrs: { step: 1, placeholder: '128' } },
      { key: 'agentNodeWrapUpMs', id: 'cfgAgentNodeWrapUpMinutes', type: 'int', min: 0, max: 120, scale: MIN, fallback: 0, label: 'settings.advanced.agentNodeWrapUp', help: 'settings.advanced.agentNodeWrapUp.hint', attrs: { step: 1, placeholder: '0' } },
    ] },
    { key: 'turnIdleTimeoutMs', id: 'cfgTurnIdleMinutes', type: 'int', min: 1, max: 60, scale: MIN, fallback: 600000, label: 'settings.limits.turnIdle', help: 'settings.limits.turnIdleHint', attrs: { step: 1, placeholder: '10' } },
  ] },
  { id: 'cliEngine', tab: 'claude', rows: [
    { key: 'claudePath', id: 'claudePathInput', type: 'text', cliPath: 'claude', detected: 'detectedClaudePath', label: 'settings.claudePath', ph: 'settings.claudePathPlaceholder' },
    { key: 'includePartialMessages', id: 'cfgPartial', type: 'check', only: 'claude', label: 'settings.partialStreaming' },
    { key: 'autoResumeClaudeSessions', id: 'cfgResume', type: 'check', label: 'settings.resumeAgentCli' },
    { grid: [{ key: 'claudeThinkingEffort', id: 'cfgThinkingEffort', type: 'select', label: 'settings.thinkingEffort', fallback: '',
      options: [['', 'thinkingEffort.default'], ...choose('thinkingEffort.low', 'thinkingEffort.medium', 'thinkingEffort.high', 'thinkingEffort.xhigh', 'thinkingEffort.max')] }] },
    { key: 'extraClaudeArgs', id: 'cfgExtraArgs', type: 'lines', label: 'settings.extraArgs', attrs: { rows: 3, placeholder: '--foo\nbar' } },
    { key: 'engineMode', id: 'cfgEngineMode', type: 'select', only: 'claude', label: 'settings.chatEngine', fallback: 'legacy', options: choose('settings.engineMode.legacy', 'settings.engineMode.interactive') },
  ] },
  { id: 'cliEndpoint', tab: 'claude', rows: [
    { only: 'claude', grid: [
      { key: 'modelsApiBase', id: 'cfgModelsApiBase', group: 'claudeEndpoint', type: 'text', label: 'settings.endpointBaseUrl', attrs: { placeholder: 'https://api.example.com/anthropic' } },
      { key: 'modelsApiKey', id: 'cfgModelsApiKey', group: 'claudeEndpoint', type: 'password', label: 'settings.endpointApiKey', ph: 'settings.endpointApiKeyPlaceholder', attrs: { autocomplete: 'off' } },
      { key: 'claudeAuthMode', id: 'cfgClaudeAuthMode', group: 'claudeEndpoint', type: 'select', label: 'settings.authMode', fallback: 'auto',
        options: [['auto', 'settings.authMode.auto'], ['bearer', 'settings.authMode.bearer'], ['x-api-key', 'settings.authMode.apiKey']] },
    ] },
  ] },
  { id: 'cliModels', tab: 'claude', rows: [
    { key: 'discoverModelsFromProxy', id: 'cfgDiscoverModels', type: 'check', only: 'claude', fallback: true, label: 'settings.discoverModels' },
    { key: 'extraModels', id: 'cfgExtraModels', type: 'lines', label: 'settings.extraModels', ph: 'settings.extraModelsPlaceholder', attrs: { rows: 2 } },
  ] },
  // 交错思维 beta 与 MAX_THINKING_TOKENS 只对不认自适应思考的老模型／老 CLI 有意义，所以住专家段。
  { id: 'cliThinking', tab: 'claude', rows: [
    { key: 'betaInterleavedThinking', id: 'cfgBeta', type: 'check', label: 'settings.betaThinking' },
    { key: 'thinkingBudget', id: 'cfgThinkBudget', type: 'digits', label: 'settings.thinkingBudget', ph: 'settings.thinkingBudgetPlaceholder' },
  ] },
  { id: 'search', tab: 'network', rows: [
    sub('searchBackend', 'type', { id: 'cfgSearchType', type: 'select', level: 'basic', label: 'settings.searchService', fallback: 'builtin',
      options: choose('settings.search.none', 'settings.search.builtin', 'settings.search.searxng', 'settings.search.bing', 'settings.search.brave', 'settings.search.tavily', 'settings.search.bocha', 'settings.search.deepseek', 'settings.search.custom') }),
    sub('searchBackend', 'baseUrl', { id: 'cfgSearchBaseUrl', type: 'text', level: 'basic', wrapId: 'cfgSearchBaseUrlRow', label: 'settings.searchBaseUrl', ph: 'settings.searchBaseUrlPlaceholder' }),
    sub('searchBackend', 'apiKey', { id: 'cfgSearchApiKey', type: 'password', level: 'basic', wrapId: 'cfgSearchApiKeyRow', label: 'settings.apiKey', ph: 'settings.apiKeyPlaceholder', attrs: { autocomplete: 'off' } }),
  ] },
  { id: 'desktopOn', tab: 'integrations', rows: [
    sub('desktopMcp', 'enabled', { id: 'cfgDesktopMcpEnabled', type: 'check', fallback: true, label: 'settings.enableDesktopMcp' }),
  ] },
  { id: 'desktop', tab: 'integrations', rows: [
    sub('desktopMcp', 'command', { id: 'cfgDesktopMcpCommand', type: 'text', label: 'settings.commandOverride', ph: 'settings.commandOverridePlaceholder' }),
    { grid: [
      sub('desktopMcp', 'args', { id: 'cfgDesktopMcpArgs', type: 'lines', label: 'settings.arguments', attrs: { rows: 3, placeholder: '-X\nutf8\n-m\nai_computer_control.server' } }),
      sub('desktopMcp', 'cwd', { id: 'cfgDesktopMcpCwd', type: 'text', label: 'settings.workingDirectory', attrs: { placeholder: 'C:\\Users\\...\\ai-computer-control' } }),
    ] },
  ] },
  { id: 'browser', tab: 'integrations', rows: [
    sub('browserAutomation', 'mode', { id: 'cfgBrowserMode', type: 'select', label: 'settings.browserTarget', help: 'settings.browserTarget.hint', fallback: 'system',
      options: choose('settings.browserTarget.system', 'settings.browserTarget.managed', 'settings.browserTarget.custom', 'settings.browserTarget.cdp', 'settings.browserTarget.bundled') }),
    { grid: [
      sub('browserAutomation', 'executable', { id: 'cfgBrowserExecutable', type: 'text', label: 'settings.browserExecutable', attrs: { placeholder: 'C:\\Program Files\\...\\chrome.exe' } }),
      sub('browserAutomation', 'cdpUrl', { id: 'cfgBrowserCdpUrl', type: 'text', fallback: 'http://127.0.0.1:9222', label: 'settings.browserCdpUrl', attrs: { placeholder: 'http://127.0.0.1:9222' } }),
    ] },
  ] },
  { id: 'mcp', tab: 'integrations', rows: [
    { key: 'bridgeExternalToolsToProvider', id: 'cfgBridgeExternal', type: 'check', fallback: true, label: 'settings.bridgeExternalMcp' },
    { key: 'mcpCommandMode', id: 'cfgMcpMode', type: 'select', label: 'settings.mcpCommandMode', fallback: 'auto', options: [['auto', 'settings.mcpMode.auto'], ['node'], ['exe']] },
  ] },
  { id: 'tools', tab: 'advanced', rows: [
    { key: 'toolLoadingMode', id: 'cfgToolLoadingMode', type: 'select', label: 'settings.advanced.toolLoadingMode', help: 'settings.advanced.toolLoadingMode.hint', fallback: 'auto',
      options: [['auto', 'settings.advanced.toolLoadingAuto'], ['full', 'settings.advanced.toolLoadingFull']] },
    // 105f：摘要单发上限三档（仅「单发优先」开关开启时生效）。
    { key: 'summarySingleShotMaxTokensV1', id: 'cfgSummarySingleShotMax', type: 'select', numeric: true, label: 'settings.advanced.summarySingleShotMax', help: 'settings.advanced.summarySingleShotMax.hint', fallback: '32768',
      options: [['16384', 'settings.advanced.summarySingleShot16'], ['32768', 'settings.advanced.summarySingleShot32'], ['65536', 'settings.advanced.summarySingleShot64']] },
  ] },
]);

export function formFields() {
  return SETTINGS_FORMS.flatMap(form => form.rows.flatMap(row => row.grid || [row]).map(field => ({ ...field, tab: form.tab })));
}

const clamp = (n, field) => Math.max(field.min, Math.min(field.max, n));

// config 里的值 → 控件上的值（check 是布尔，其余是字符串）。status.detected…：没填路径时显示探测到的那个。
export function formShown(field, config, status) {
  const value = readPath(config || {}, field);
  switch (field.type) {
    case 'check': return field.fallback ? value !== false : Boolean(value);
    case 'select': {
      const text = String(value ?? '');
      return field.options.some(([option]) => option === text) ? text : field.fallback;
    }
    case 'number': return value === 0 || value ? String(value) : '';
    case 'int': {
      const n = Number(value);
      return String(clamp(Math.round((Number.isFinite(n) && (n || !field.min) ? n : field.fallback) / (field.scale || 1)), field));
    }
    case 'lines': return (value || []).join('\n');
    default: return value || status?.[field.detected] || field.fallback || '';
  }
}

// 控件上的值 → 落盘值（单独写盘的字段用；digits、locale 与各组的补丁在 provider-settings.js）。
export function formStored(field, input) {
  switch (field.type) {
    case 'check': return input === true;
    case 'int': {
      const n = Math.round(Number(input)), scale = field.scale || 1;
      return String(input).trim() !== '' && Number.isFinite(n) ? clamp(n, field) * scale : field.fallback;
    }
    case 'lines': return String(input).split('\n').map(s => s.trim()).filter(Boolean);
    case 'text': return String(input).trim();
    case 'wait': return Math.max(0, Number(input) || 0);
    default: return field.numeric ? Number(input) : input;
  }
}

function renderFormControl(doc, field, t) {
  const node = doc.createElement(field.type === 'select' || field.type === 'wait' ? 'select' : field.type === 'lines' ? 'textarea' : 'input');
  node.id = field.id;
  if (node.tagName === 'INPUT') node.setAttribute('type', field.type === 'check' ? 'checkbox' : field.type === 'password' ? 'password' : field.type === 'number' || field.type === 'int' ? 'number' : 'text');
  if (field.type === 'int') { node.setAttribute('min', String(field.min)); node.setAttribute('max', String(field.max)); }
  for (const [name, value] of Object.entries(field.attrs || {})) node.setAttribute(name, String(value));
  if (field.ph) { node.setAttribute('placeholder', t(field.ph)); node.setAttribute('data-i18n-attr', 'placeholder:' + field.ph); }
  for (const [value, key] of field.options || []) {
    const option = make(doc, 'option', '', key ? t(key) : value);
    option.value = value;
    if (key) option.setAttribute('data-i18n', key);
    node.appendChild(option);
  }
  return node;
}

function renderFormRow(doc, row, t) {
  if (row.grid) {
    const grid = make(doc, 'div', 'field-grid' + (row.cls ? ' ' + row.cls : ''));
    if (row.only) grid.setAttribute('data-agent-cli-only', row.only);
    for (const field of row.grid) grid.appendChild(renderFormRow(doc, field, t));
    return grid;
  }
  const words = (tag, cls, key) => { const node = make(doc, tag, cls, t(key)); node.setAttribute('data-i18n', key); return node; };
  const wrap = make(doc, 'div', row.type === 'check' ? 'field-row' : 'field-block');
  if (row.wrapId) wrap.id = row.wrapId;
  if (row.only) wrap.setAttribute('data-agent-cli-only', row.only);
  if (row.cliPath) wrap.setAttribute('data-agent-cli-path', row.cliPath);
  const control = renderFormControl(doc, row, t);
  if (row.type === 'check') {
    const label = make(doc, 'label', 'check');
    label.append(control, ' ', words('span', '', row.label));
    wrap.appendChild(label);
  } else {
    const label = words('label', '', row.label);
    label.setAttribute('for', row.id);
    wrap.append(label, control);
  }
  if (row.help) wrap.appendChild(words('p', 'field-help muted', row.help));
  return wrap;
}

// 只画一次：占位换成字段，之后换语言走页面自己的 data-i18n。要在任何人给这些 id 接线之前调用。
export function mountSettingsForms({ doc = document, t }) {
  for (const form of SETTINGS_FORMS) doc.querySelector(`[data-form="${form.id}"]`)?.replaceWith(...form.rows.map(row => renderFormRow(doc, row, t)));
}

// 回填。wait 下拉由调用方按 choices 填。
export function fillSettingsForms({ doc = document, config, status = null }) {
  for (const field of formFields()) {
    const node = field.type === 'wait' ? null : doc.getElementById(field.id);
    if (!node) continue;
    node[field.type === 'check' ? 'checked' : 'value'] = formShown(field, config, status);
  }
}

/* ═══════════════ 纯函数层 ═══════════════ */

export function catalogFields() {
  const out = [];
  for (const section of SETTINGS_CATALOG) for (const field of section.fields) out.push({ ...field, section: section.id, tab: section.tab });
  return out;
}

export function catalogFieldId(field) {
  return 'setcat_' + String(field.key).replace(/[^A-Za-z0-9]+/g, '_');
}

export function catalogLabelKey(field) { return `settings.catalog.${field.key}`; }
export function catalogHintKey(field) { return field.hint === false ? null : `settings.catalog.${field.key}.hint`; }

function readPath(config, field) {
  const path = field.path || [field.key];
  let node = config;
  for (const part of path) {
    if (!node || typeof node !== 'object') return undefined;
    node = node[part];
  }
  return node;
}

// 落盘值（config 里的）→ 控件上显示的值。
export function catalogDisplayValue(field, config) {
  const raw = readPath(config || {}, field);
  const value = raw === undefined || raw === null ? field.fallback : raw;
  switch (field.type) {
    case 'toggle': return value === true;
    case 'number': {
      const n = Number(value);
      if (!Number.isFinite(n)) return '';
      const shown = n / (field.scale || 1);
      return String(Math.round(shown * 100) / 100);
    }
    case 'select': return (field.options || []).includes(value) ? value : field.fallback;
    case 'lines': return Array.isArray(value) ? value.join('\n') : '';
    case 'text':
    case 'textarea': return typeof value === 'string' ? value : '';
    default: return value;
  }
}

// 控件上的值 → 落盘值；返回 undefined 表示「这次输入无效，不写盘、回显旧值」。
export function catalogStoredValue(field, input) {
  switch (field.type) {
    case 'toggle': return input === true;
    case 'number': {
      const text = String(input === undefined || input === null ? '' : input).trim();
      if (text === '') return undefined;
      const n = Number(text);
      if (!Number.isFinite(n)) return undefined;
      if (field.zeroOff && n <= 0) return 0;
      const clamped = Math.min(field.max, Math.max(field.min, n));
      const stored = clamped * (field.scale || 1);
      return field.scale && field.scale < 1 ? Math.round(stored * 100) / 100 : Math.round(stored);
    }
    case 'select': return (field.options || []).includes(input) ? input : field.fallback;
    case 'lines': {
      const items = String(input || '').split('\n').map(s => s.trim()).filter(Boolean);
      return [...new Set(items)];
    }
    case 'text':
    case 'textarea': {
      const text = String(input || '').trim().slice(0, field.maxLength || 4000);
      // 代理地址只收 http(s) 的「主机:端口」(可带 用户名:密码@);认不出的不写盘,回显旧值。
      return field.format === 'proxy' && text && !/^(?:https?:\/\/)?(?:[^\s/]*@)?(?:\[[0-9a-f:.]+\]|[^\s/:@[\]]+):\d{1,5}\/?$/i.test(text) ? undefined : text;
    }
    default: return input;
  }
}

// 一次写盘的补丁。嵌套键连同父对象现值一起回传（POST /api/config 是顶层浅合并，只送子键会把兄弟字段冲掉）。
export function catalogPatch(field, stored, config) {
  if (!field.path || field.path.length < 2) {
    const patch = { [field.key]: stored };
    for (const key of Array.isArray(field.alsoWrites) ? field.alsoWrites : []) patch[key] = stored;   // 150 U10：合并开关
    return patch;
  }
  const [parent, child] = field.path;
  const current = config && config[parent] && typeof config[parent] === 'object' ? config[parent] : {};
  return { [parent]: { ...current, [child]: stored } };
}

// 150 U10：语义开关那一行的状态句。runtime 是 /api/status 的 semanticRuntime（13-http-router 的 semanticRuntimeStatusView：
// off / loading / ready / cooldown / unavailable，外加可选 reason）。返回 { key, extraKey }：key 是状态句（缺 VC++ 运行库那一句另带 params.files），extraKey 是
// 「只关过记忆那一半」的老配置的补充说明（没有就是空串）。开关关着时不看运行时（关着就是关着）。
export const SEMANTIC_RUNTIME_STATES = Object.freeze(['off', 'loading', 'ready', 'cooldown', 'unavailable']);
export function semanticSwitchStatus(config, runtime) {
  const cfg = config && typeof config === 'object' ? config : {};
  const base = 'settings.catalog.semanticRetrievalV1.status.';
  const on = cfg.semanticRetrievalV1 !== false;
  const extraKey = on && cfg.runtimeMemoryVectorRecallV1 === false ? base + 'memoryKeywordOnly' : '';
  if (!on) return { state: 'off', key: base + 'off', extraKey: '' };
  const view = runtime && typeof runtime === 'object' ? runtime : null;
  const state = view && SEMANTIC_RUNTIME_STATES.includes(view.state) ? view.state : '';
  if (!state) return { state: 'unknown', key: base + 'unknown', extraKey };
  if (state === 'off') return { state, key: base + 'disabledByHost', extraKey };   // 开关开着、宿主却报关（RUYI_DISABLE_SEMANTIC）
  if ((state === 'cooldown' || state === 'unavailable') && view.reason === 'runtime_missing') return { state, key: base + 'runtimeMissing', params: { files: (Array.isArray(view.missing) ? view.missing : []).join(', ') }, extraKey };
  if ((state === 'cooldown' || state === 'unavailable') && view.reason === 'assets_mismatch') return { state, key: base + 'assetsMismatch', extraKey };
  if ((state === 'cooldown' || state === 'unavailable') && view.reason === 'assets_missing') return { state, key: base + 'assetsMissing', extraKey };
  return { state, key: base + state, extraKey };
}

// 只写语义开关那一行的状态句（fillSettingsCatalog 与下面的跟随共用；不碰别的控件）。
export function paintSemanticStatus({ doc = document, t, config, status }) {
  const field = catalogFields().find(f => f.status === 'semanticRuntime');
  const line = field ? doc.getElementById(catalogFieldId(field) + '_status') : null;
  if (!line) return null;
  const view = semanticSwitchStatus(config, status && status.semanticRuntime);
  line.dataset.state = view.state;
  line.textContent = t(view.key, view.params) + (view.extraKey ? ' ' + t(view.extraKey) : '');
  return view;
}

// 150 U10：「加载中／冷却中」会自己变 —— 打开「高级」页签那一次（一次访问）有界地跟几拍：每 3 s 一次、最多 10 次，
// 变成就绪/不可用/关闭、页签切走或设置关掉就停。【只读 GET /api/status、只改 status.semanticRuntime 与这一行】——
// 不走整份 refreshStatus（它会刷模型清单：GET /api/models 现拉用户远端服务商的 /models、带着用户的密钥；4C 审查应改 1）。
// 边界按访问计：只有再次打开这个页签（navigation-controls 的 switchSettingsTab('advanced')）才重新起算，
// 其它地方的 refreshStatus/fillSettings 不会把它重新挂起。依赖全注入，Node 里可直接跑（unit/semantic-switch-merge.test.js）。
export const SEMANTIC_STATUS_FOLLOW = Object.freeze({ intervalMs: 3000, maxFetches: 10 });
let semanticFollowVisit = 0;
export function followSemanticRuntimeStatus({ fetchStatus, getConfig, setRuntime, visible, paint, schedule = setTimeout,
  intervalMs = SEMANTIC_STATUS_FOLLOW.intervalMs, maxFetches = SEMANTIC_STATUS_FOLLOW.maxFetches }) {
  const visit = ++semanticFollowVisit;
  let fetches = 0;
  const live = () => visit === semanticFollowVisit && visible();
  const step = async () => {
    if (!live() || fetches >= maxFetches) return;
    fetches += 1;
    let runtime = null;
    try { const status = await fetchStatus(); runtime = status && typeof status === 'object' ? status.semanticRuntime || null : null; }
    catch {
      // A single failed /api/status read must not freeze the line on "loading"/"cooldown" for the
      // rest of the visit: try again on the next tick, still within the per-visit fetch budget.
      if (live() && fetches < maxFetches) schedule(() => { void step(); }, intervalMs);
      return;
    }
    if (!live()) return;
    setRuntime(runtime);
    paint();
    const config = getConfig() || {};
    const moving = runtime && (runtime.state === 'loading' || runtime.state === 'cooldown') && config.semanticRetrievalV1 !== false;
    if (moving && fetches < maxFetches) schedule(() => { void step(); }, intervalMs);
  };
  void step();
  return { visit, fetches: () => fetches };
}

// Under the two capability switches: the component entry of Claude Code that Ruyi wrote while one of them was off lacks tools
// (server: claudeDesktopEntryGap). One sentence and one button; without a click nothing is written. Asked anew on every visit of the page
// and after a switch was turned; an answer that comes late to a newer question is dropped.
let componentEntryAsk = 0;
export async function showComponentEntryGap({ doc = document, t, tCount, api, toast, errText = String }) {
  const mine = ++componentEntryAsk, host = () => doc.getElementById('setcatToolGates');
  let missing = [];
  try { missing = (await api('/api/mcp/claude-component')).missing || []; } catch { /* the line is an extra: no answer, no line */ }
  if (mine !== componentEntryAsk || !host()) return;
  doc.getElementById('componentEntryGap')?.remove();
  if (!missing.length) return;
  const row = make(doc, 'div', 'setcat-row'), text = make(doc, 'div', 'setcat-text'), cell = make(doc, 'div', 'setcat-control');
  row.id = 'componentEntryGap';
  text.appendChild(make(doc, 'p', 'setcat-hint', tCount('settings.componentEntry.missing', missing.length, { names: missing.slice(0, 3).join(', ') + (missing.length > 3 ? ' …' : '') })));
  const button = make(doc, 'button', 'secondary', t('settings.componentEntry.write'));
  button.type = 'button';
  button.title = missing.join(', ');
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { if ((await api('/api/mcp/claude-component', { method: 'POST', body: '{}' })).written) toast(t('settings.componentEntry.done')); }
    catch (error) { toast(errText(error), 'err'); }
    await showComponentEntryGap({ doc, t, tCount, api, toast, errText });
  });
  cell.appendChild(button);
  row.append(text, cell);
  host().appendChild(row);
}

export function catalogDependencyMet(field, config) {
  if (!field.dependsOn) return true;
  const dep = catalogFields().find(f => f.key === field.dependsOn.key);
  const value = dep ? catalogDisplayValue(dep, config) : (config || {})[field.dependsOn.key];
  return value === field.dependsOn.equals;
}

/* ═══════════════ DOM 层 ═══════════════ */

const TIERS = ['read', 'edit', 'exec'];

function make(doc, tag, cls, text) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function catalogText(doc, tag, cls, key, t) {
  const node = make(doc, tag, cls, key ? t(key) : '');
  if (key) node.dataset.i18n = key;
  return node;
}

function renderValueControl(doc, field, t) {
  const id = catalogFieldId(field);
  switch (field.type) {
    case 'toggle': {
      const input = make(doc, 'input', 'setcat-switch');
      input.type = 'checkbox';
      input.id = id;
      input.setAttribute('role', 'switch');
      return input;
    }
    case 'number': {
      const wrap = make(doc, 'div', 'setcat-number');
      const input = make(doc, 'input');
      input.type = 'number';
      input.id = id;
      input.min = String(field.zeroOff ? 0 : field.min);
      input.max = String(field.max);
      input.step = String(field.step || (field.scale && field.scale < 1 ? 1 : 1));
      input.inputMode = 'numeric';
      wrap.appendChild(input);
      // 单位格恒在（没有单位也占位），一段里的数字框右缘才对得齐。
      wrap.appendChild(catalogText(doc, 'span', 'setcat-unit', field.unitKey, t));
      return wrap;
    }
    case 'select': {
      const select = make(doc, 'select');
      select.id = id;
      for (const value of field.options) {
        const option = catalogText(doc, 'option', '', field.optionKeyPrefix + value, t);
        option.value = value;
        select.appendChild(option);
      }
      return select;
    }
    case 'text': {
      const input = make(doc, 'input');
      input.type = 'text';
      input.id = id;
      input.maxLength = field.maxLength || 400;
      input.spellcheck = false;
      if (field.placeholderKey) input.placeholder = t(field.placeholderKey);
      return input;
    }
    case 'textarea':
    case 'lines': {
      const area = make(doc, 'textarea');
      area.id = id;
      area.rows = field.rows || 3;
      area.spellcheck = false;
      if (field.maxLength) area.maxLength = field.maxLength;
      return area;
    }
    default: return null;
  }
}

function renderRow(doc, field, t) {
  const wide = field.type === 'textarea' || field.type === 'lines' || field.type === 'text';
  const row = make(doc, 'div', 'setcat-row' + (wide ? ' setcat-row-wide' : ''));
  row.dataset.key = field.key; if (field.claudeOnly) row.dataset.claudeOnly = '';
  const text = make(doc, 'div', 'setcat-text');
  const label = catalogText(doc, 'label', 'setcat-label', catalogLabelKey(field), t);
  label.htmlFor = catalogFieldId(field);
  text.appendChild(label);
  const hint = catalogHintKey(field);
  if (hint) text.appendChild(catalogText(doc, 'p', 'setcat-hint', hint, t));
  if (field.status) {
    // 150 U10：行内状态句（文案由 fillSettingsCatalog 按 status 写；role=status 让读屏听得见「加载中 → 就绪」）。
    const line = make(doc, 'p', 'setcat-status');
    line.id = catalogFieldId(field) + '_status';
    line.setAttribute('role', 'status');
    line.setAttribute('aria-live', 'polite');
    text.appendChild(line);
  }
  row.appendChild(text);
  const control = renderValueControl(doc, field, t);
  if (control) {
    const cell = make(doc, 'div', 'setcat-control');
    cell.appendChild(control);
    row.appendChild(cell);
  }
  return row;
}

function renderSection(doc, section, t) {
  const node = make(doc, 'section', 'settings-section setcat-section');
  node.id = section.id;
  node.dataset.catalog = section.tab;
  const headingId = `${section.id}Heading`;
  node.setAttribute('aria-labelledby', headingId);
  const heading = catalogText(doc, 'h4', 'settings-subhead', section.titleKey, t);
  heading.id = headingId;
  let body = node;
  if (section.fold) {
    const fold = make(doc, 'details', 'settings-fold setcat-fold');
    const summary = make(doc, 'summary');
    summary.appendChild(heading);
    fold.appendChild(summary);
    node.appendChild(fold);
    body = fold;
  } else {
    node.appendChild(heading);
  }
  if (section.hintKey) body.appendChild(catalogText(doc, 'p', 'muted prov-hint', section.hintKey, t));
  if (section.needsKey) {
    const note = catalogText(doc, 'p', 'muted prov-hint', section.needsKey, t);
    note.id = `${section.id}Needs`;
    note.hidden = true;
    body.appendChild(note);
  }
  const list = make(doc, 'div', 'setcat-list');
  for (const field of section.fields) {
    if (field.type === 'allowRules' || field.type === 'tierMap') {
      const host = make(doc, 'div', 'setcat-map');
      host.id = catalogFieldId(field);
      host.dataset.key = field.key;
      list.appendChild(host);
    } else {
      list.appendChild(renderRow(doc, { ...field, tab: section.tab }, t));
    }
  }
  body.appendChild(list);
  return node;
}

// A language or look change can arrive mid-edit. Keep the controls, their focus and open folds.
export function mountSettingsCatalog({ doc = document, t, onSave, lang }) {
  const langNow = String(lang !== undefined ? lang : (doc.documentElement && doc.documentElement.lang) || '');
  let mounted = 0;
  for (const section of SETTINGS_CATALOG) {
    const existing = doc.getElementById(section.id);
    if (existing && existing.dataset.lang === langNow) continue;
    if (existing) {
      for (const text of existing.querySelectorAll('[data-i18n]')) text.textContent = t(text.dataset.i18n);
      for (const field of section.fields) if (field.placeholderKey) doc.getElementById(catalogFieldId(field)).placeholder = t(field.placeholderKey);
      existing.dataset.lang = langNow;
      continue;
    }
    const panel = doc.getElementById(`stab-${section.tab}`);
    if (!panel) continue;
    const node = renderSection(doc, section, t);
    node.dataset.lang = langNow;
    const anchor = section.before ? doc.getElementById(section.before) : null;
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(node, anchor);
    else panel.appendChild(node);
    for (const field of section.fields) wireField(doc, field, onSave);
    mounted += 1;
  }
  return mounted;
}

// The overview and the full form share these selects. A save can refill their
// values, so keep the last choice separately until the earlier write finishes.
export function bindSettingChange(node, save) {
  if (!['setcat_theme', 'cfgLocale', 'cfgOutputStyle'].includes(node.id)) {
    node.addEventListener('change', save);
    return;
  }
  let pending;
  node.addEventListener('change', async () => {
    if (node.hasAttribute('aria-busy')) { pending = node.value; return; }
    node.setAttribute('aria-busy', 'true');
    try {
      for (;;) {
        const choice = node.value;
        await save();
        if (pending === undefined || pending === choice) break;
        node.value = pending;
        pending = undefined;
      }
    } finally {
      pending = undefined;
      node.removeAttribute('aria-busy');
    }
  });
}

function wireField(doc, field, onSave) {
  if (field.type === 'allowRules' || field.type === 'tierMap') return;   // 这两种在 fill 时整块重画、按钮各自接线
  const node = doc.getElementById(catalogFieldId(field));
  if (!node) return;
  bindSettingChange(node, () => {
    const input = field.type === 'toggle' ? node.checked : node.value;
    const stored = catalogStoredValue(field, input);
    // 数字框被钳位/取整后,框里要显示真正落盘的那个数(否则用户看到 9999、盘上是 600)。
    if (field.type === 'number' && stored !== undefined) node.value = catalogDisplayValue(field, catalogPatch(field, stored, {}));
    return onSave(field, stored);
  });
}

// 运行的 Node 没有这项功能:整行收起,段里说一句要哪个版本。
function showNeeded(doc, field, node, status) {
  const missing = status?.network?.[field.needs] === false, row = node.closest?.('.setcat-row');
  if (row) row.style.display = missing ? 'none' : '';
  const note = doc.getElementById(`${field.section}Needs`);
  if (note && missing) note.hidden = false;
}

// 回填：按 config 写每个控件的值与置灰态；正在打字的那一格不动。
export function fillSettingsCatalog({ doc = document, t, config, onSave, status = null }) {
  const focused = doc.activeElement;
  for (const field of catalogFields()) {
    if (field.type === 'allowRules') { renderAllowRules(doc, field, t, config, onSave); continue; }
    if (field.type === 'tierMap') { renderTierMap(doc, field, t, config, onSave); continue; }
    const node = doc.getElementById(catalogFieldId(field));
    if (!node) continue;
    if (field.status === 'semanticRuntime') paintSemanticStatus({ doc, t, config, status });
    if (field.status === 'desktopHands') { const line = doc.getElementById(catalogFieldId(field) + '_status'), old = status?.desktopHands?.share?.old === true; if (line) { line.hidden = !old; line.textContent = old ? t('settings.catalog.desktopSharingInTalk.old') : ''; } }
    if (field.needs) showNeeded(doc, field, node, status);
    const met = catalogDependencyMet(field, config);
    node.disabled = !met;
    const row = node.closest ? node.closest('.setcat-row') : null;
    if (row) row.classList.toggle('is-off', !met);
    if (node === focused && field.type !== 'toggle') continue;
    const shown = catalogDisplayValue(field, config);
    if (field.type === 'toggle') node.checked = shown === true;
    else node.value = shown;
  }
}

function emptyNote(doc, text) {
  return make(doc, 'p', 'setcat-empty muted', text);
}

function renderAllowRules(doc, field, t, config, onSave) {
  const host = doc.getElementById(catalogFieldId(field));
  if (!host) return;
  const rules = (config && config.toolAllowRules && typeof config.toolAllowRules === 'object') ? config.toolAllowRules : {};
  const names = Object.keys(rules).filter(name => rules[name] === 'allow').sort();
  host.replaceChildren();
  if (!names.length) { host.appendChild(emptyNote(doc, t('settings.catalog.allowRules.empty'))); return; }
  const list = make(doc, 'ul', 'setcat-chips');
  for (const name of names) {
    const item = make(doc, 'li', 'setcat-chip');
    item.appendChild(make(doc, 'code', '', name));
    const revoke = make(doc, 'button', 'setcat-chip-btn', t('settings.catalog.allowRules.revoke'));
    revoke.type = 'button';
    revoke.dataset.tool = name;
    revoke.setAttribute('aria-label', t('settings.catalog.allowRules.revokeLabel', { tool: name }));
    revoke.addEventListener('click', () => {
      const next = { ...rules };
      delete next[name];
      void onSave(field, next, rules);
    });
    item.appendChild(revoke);
    list.appendChild(item);
  }
  host.appendChild(list);
}

function tierSelect(doc, t, value) {
  const select = make(doc, 'select', 'setcat-tier');
  for (const tier of TIERS) {
    const option = make(doc, 'option', '', t(`settings.catalog.tier.${tier}`));
    option.value = tier;
    select.appendChild(option);
  }
  select.value = TIERS.includes(value) ? value : 'exec';
  return select;
}

function renderTierMap(doc, field, t, config, onSave) {
  const host = doc.getElementById(catalogFieldId(field));
  if (!host) return;
  const tiers = (config && config.bridgedToolTiers && typeof config.bridgedToolTiers === 'object') ? config.bridgedToolTiers : {};
  const names = Object.keys(tiers).sort();
  // Only replace the saved list. The add row owns both the name and the tier.
  host.querySelector('.setcat-tier-list, .setcat-empty')?.remove();
  if (!names.length) host.prepend(emptyNote(doc, t('settings.catalog.tierMap.empty')));
  else {
    const list = make(doc, 'ul', 'setcat-tier-list');
    for (const name of names) {
      const item = make(doc, 'li', 'setcat-tier-row');
      item.appendChild(make(doc, 'code', 'setcat-tier-tool', name));
      const select = tierSelect(doc, t, tiers[name]);
      select.setAttribute('aria-label', t('settings.catalog.tierMap.tierLabel', { tool: name }));
      select.addEventListener('change', () => { void onSave(field, { ...tiers, [name]: select.value }, tiers); });
      item.appendChild(select);
      const remove = make(doc, 'button', 'setcat-chip-btn', t('settings.catalog.tierMap.remove'));
      remove.type = 'button';
      remove.addEventListener('click', () => {
        const next = { ...tiers };
        delete next[name];
        void onSave(field, next, tiers);
      });
      item.appendChild(remove);
      list.appendChild(item);
    }
    host.prepend(list);
  }
  const add = host.querySelector('.setcat-tier-add') || make(doc, 'div', 'setcat-tier-add');
  const nameInput = add.querySelector('input') || make(doc, 'input', 'setcat-tier-name');
  nameInput.type = 'text';
  nameInput.spellcheck = false;
  nameInput.placeholder = t('settings.catalog.tierMap.namePlaceholder');
  nameInput.setAttribute('aria-label', t('settings.catalog.tierMap.namePlaceholder'));
  const select = add.querySelector('select') || tierSelect(doc, t, 'read');
  for (const option of select.options) option.textContent = t(`settings.catalog.tier.${option.value}`);
  const button = add.querySelector('button') || make(doc, 'button', 'btn btn-sm');
  button.textContent = t('settings.catalog.tierMap.add');
  button.type = 'button';
  button.onclick = () => {
    const name = nameInput.value.trim();
    if (!name) { nameInput.focus(); return; }
    void onSave(field, { ...tiers, [name]: select.value }, tiers);
    nameInput.value = '';
    select.value = 'read';
  };
  if (!add.parentNode) {
    add.append(nameInput, select, button);
    host.appendChild(add);
  }
}
