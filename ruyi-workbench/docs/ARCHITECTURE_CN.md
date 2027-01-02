# 如意 Ruyi 架构(原 Win Claude Workbench)

> 核对日期：2026-10-16。版本基线:`CONFIG_SCHEMA 14` / 会话 `SESSION_SCHEMA 1` / 当前树为 **3.0.0**(版本三角 `package.json`／`00-boot.js` 的 `VERSION`／`facts.workbenchVersion` 一致)。**本文里的计数一律以根 `facts.json` 与 `docs/architecture/` 下的生成物为准;括号里的数字只是写作时的读数,不是第二个事实源。**`CONFIG_SCHEMA` 近三次抬升:**12**(2.8.0:126-111b/111d/111e 三个压缩开关翻成默认开,并对 `schema < 12` 的存量配置做一次性迁移 —— 原因:`normalizeConfig` 是 `{ ...defaultConfig(), ...raw }`,光翻默认值对写过一次 `config.json` 的安装完全无效)、**13**(配置改为稀疏落盘,只落「改过的键」,显式键集合记在 `configExplicitKeysV1`,迁移按显式键判;`killOnDisconnect` 缺省翻成 false)、**14**(出厂权限档翻成「智能自动」,只给全新安装;盘上已有配置却没存过档的,迁移钉回当年的 `default`)。**自 v2.5.0 以来的结构性变化,集中在四处**:① 源码从 17 个模块拆到 **72 个**(以 `app/src/manifest.json` 为准;其中 13 号 HTTP 路由与管家一族 21 个文件,见「模块化构建」);② 原生工具 **52 → 119**(`TOOL_HANDLERS` 轴,单一事实源是根 `facts.json` 的 `nativeTools`;非管家注册项 77 个（实际可见工具受引擎、权限与能力门控）,管家会话专用的 `steward_*` 42 个);③ 新增管家(steward)、定时任务调度器、SSE 事件流、语音转写、迁移中心等路由族,路由判定点 **155** 个、`ROUTE_AUTH` 声明 **141** 条(生成物见 `docs/architecture/route-inventory.{json,md}`);④ 前端从「经典布局 ＋ 交办台」改为**一台两视**(工作台视角与管家视角共用同一台工作台,顶栏分段钮切换)。v2.5.0 那一批(WinForms + WebView2 原生桌面壳、面向任务的右栏工具箱、长工具插话与后台子 Agent DAG)仍然有效;`toolLoadingMode:'full'` 保留全部常驻行为。其余架构延续 v2.4 的任务台、v2.1 的安全更新中心与 MCP 运维闭环,以及 v1.5–v2.0 的多引擎、检查点、Agent 工作流、Skills、用量看板和桌面/Office MCP 桥接能力。
>
> **本文是基线与实现沿革的合编**：当前计数与入口按上述日期核对；带 v0.x、波次编号的长段落保留对应阶段的实现背景，不作为当前工具可见性、权限或完整 API 清单。当前工具行为见 [模型工作流规范](MODEL-WORKFLOW-SPEC_CN.md)，API 鉴权以 `01b-route-auth.js` 与生成路由清单为准。逐版本变化看根 `CHANGELOG.md`；下一步管家 3.x 见 [62 号方案](../../docs/optimization-plan/62-steward-3x-iterations.md)，其中待办不表示已交付。
>
> **品牌与兼容(v1.0-S9 发布工程)**:产品名为**如意 Ruyi**(`APP_NAME`,/api/status.app 与启动横幅随之)。目录名已改 `ruyi-workbench/`、可执行文件名已改 `Ruyi.exe`(启动/检测脚本双名兼容旧 `WinClaudeWorkbench.exe`)。**数据目录解析**:`RUYI_HOME` 优先,旧变量 `WIN_CLAUDE_WORKBENCH_HOME` 继续识别(只读);默认目录 `~/.ruyi-workbench`。**3.0 收口**:剩下的存量兼容标识全部改为如意命名 —— 默认数据目录 `~/.win-claude-workbench` → `~/.ruyi-workbench`(00-boot `migrateLegacyDataRoot`:直接运行 serve 时一次性搬移,原处留目录联接;旧目录有活实例或搬不动时本次沿用旧目录)、MCP server id `win-claude-workbench` → `ruyi`(00b-ruyi-names `RUYI_MCP_SERVER_ID`,工具名 `mcp__ruyi__*`;旧 id 只用于清理存量登记与导入保留)、离线插件市场 `win-workbench-offline` → `ruyi-offline`;子进程 MCP 配置注入的是 `RUYI_HOME`(值=已解析 dataRoot)。

## 组件

```mermaid
flowchart LR
  UI["Web UI(原生 JS 三栏)"] --> API["Node 后端 / HTTP API(app/server.js,零 npm 运行时依赖)"]
  API -->|引擎 A| CLI["Agent CLI：Claude"]
  API -->|引擎 B| PROV["Provider：Chat / Responses / Anthropic Messages"]
  API --> FS["会话 / 附件 / 日志存储"]
  CLI --> MCPself["Workbench 自身 MCP(stdio)"]
  CLI --> MCPext["桌面 / 外部 MCP(v0.7d,写进 .mcp.json)"]
  PROV -->|桥接| BRIDGE["进程内 MCP stdio 客户端"]
  BRIDGE --> MCPself
  BRIDGE --> MCPext
  MCPself --> Tools["PowerShell / 文件 / 脚本 / 浏览器 / Office / 截图 / 审计工具"]
  MCPext --> ACC["桌面控制（Ruyi Computer Control）v1.10.0，110 个工具，及其他外部 MCP"]
```

> **界面**:上图 UI 节点标「原生 JS 三栏」为后端视角称谓；当前右侧工作区固定为 7 个页签 `文件|产物|改动|记忆|工作流|用量|记录`（界面文案以 locale 为准）。终端、桌面、MCP、搜索与读取保留为模型能力，不提供手动运行器；连接器运维在设置的「集成 / MCP」，诊断、存储、性能和原始日志集中到「体检」。界面延续青花主题、简易(默认)/专家双模(**新装默认 `uiMode simple`**)与新手起步引导。
> **一台两视(第 121 波起)**:同一台工作台有两个视角 —— **工作台视角**(上面那套三栏)与**管家视角**(管家壳:头像＋状态行、对话流、输入框，右侧线程抽屉，状态行点开是看板)，顶栏一枚分段钮切换，左栏线程索引两边共用，两边读同一份数据。旧的「交办台」已整体退役。管家总开关 `stewardEnabledV1` **出厂默认开**，新装落在管家视角。两个视角的输入框共用同一枚麦克风组件(`public/js/composer-voice.js`：配好语音识别才是录音开关，没配时是一枚点了跳设置页的灰色「待开启」按钮，浏览器录不了音则不出按钮)。细节以 `docs/manuals/{USER-GUIDE_CN,ADMIN-GUIDE_CN}.md` 为准。

## 引擎(v0.5+ 多引擎)

当前 provider 支持 Chat Completions、Responses API 与 Anthropic Messages；Agent CLI 类型支持 Claude Code（Kimi Code 已停用：认得它、不再启动它）。当前子代理启动入口是 `orchestrate_agents`，复用持久化 DAG、角色与资源租约；下文 v0.x 的 `spawn_agent` 说明是演进背景，旧调用仅保留兼容转换。CLI 与 provider 的能力差异以运行时能力矩阵和 [模型工作流规范](MODEL-WORKFLOW-SPEC_CN.md) 为准。

后端围绕一套**引擎无关的事件协议**(`assistant_delta / thinking_delta / tool_use / tool_result / usage / result / permission_request / ask_user`;v0.8-S3 加 `todo` = `{items:[{id,text,status}]}` 与 `turn_summary` = `{turnSeq, filesChanged:[{path,op,revertible,entrySeq?}], commands, artifacts:[]}`,均在 `result` 之前发,**只加不改**;v3.5 加 `turn_failed` = `{error, errorClass, …}`:这一轮为什么没做成,与存下的错误段是同一句,不再混在 `assistant_delta` 里,`result` 里照旧也有;v0.8-S4b:`permission_request` 加 `tier`(read|edit|exec)与 `revertible`(bool,仅 file_write/file_edit/file_delete 为 true)两字段,供权限弹窗渲染风险徽章与可撤销性行;`turn_summary` 的 journal 驱动文件条目加 `entrySeq`,供单文件撤销定位;**v0.8-S5 加 `compact` = `{mode:'evaporate'|'summary', beforeTokens, afterTokens}`**——provider 引擎自动压缩时发,前端复用现有 🗜 system 消息渲染路径;**v0.8-S7 加 `steered` = `{text}`**——provider 引擎在配对安全边界注入用户插话时发,前端渲染带「插话」muted 徽标的 user 消息(本地乐观渲染时按文本+时间窗去重);`result` 事件的 `errorClass` 枚举补 `tool_loop`(循环护栏中止,区别于 `idle_timeout`/`network_down`/`tool_error`);**v0.9-S5 加 `plan` = `{planId, markdown}`**——计划模式真流程(仅 provider 引擎),模型首答以 `PLAN:` 开头且无 tool_call 时发,turn 暂停等待 `POST /api/plan/decision`;approve → 本 turn 闭包解锁执行,reject → 收尾 `result.errorClass='plan_rejected'`;配套 `plan_note = {text}`(带 note 的 approve=修改意见时发,前端渲染一行 muted 注)。**批准解锁是本 turn 闭包标志,绝不改全局 `config.permissionMode`(防一次批准永久放权)**;**v0.9-S6 加 `subagent` = `{id, state:'start'|'end', task, toolTier?, ok?, resultChars?, tookMs?}`**——子代理 spawn_agent(仅 provider 引擎)派子回合时发 start/end 对;**子回合的 `tool_use`/`tool_result` 照发但加 `subagentId` 字段**(UI 据此嵌套渲染,**不据此改协议语义**——纯加法);**子回合的 `assistant_delta` 不转发**(避免污染主气泡,最终结论作为 tool_result 回父);**v0.9-S7 加 `tool_image` = `{toolCallId, note}`**——视觉回路(仅 provider 引擎、`provider.vision===true`)把桥接工具截图剥离进一条 user 图片消息时发(位置在完整 tool 块之后,连续性铁律),UI 可选据此显示缩略(**纯加法,不改协议语义**);**v1.0-S6 加 `failover` = `{type:'failover', providerId, from, to, reason}`**——provider 引擎的 `extraBaseUrls` 备用端点故障转移:候选序列 `[baseUrl, ...extraBaseUrls]`(去重),**仅在预首字节失败**(连接失败 / 502·503·504)时切下一个端点并发此事件并落审计;**401 等鉴权错、SSE 正文已开始后的中断均不切端点**(归因保留 / 防重放),仅 provider 引擎发,**只增不改**)驱动前端;两条引擎路径并存,由 `config.activeProvider` 选择:

- **引擎 A · Claude CLI**(`activeProvider` 为空或 `'claude-cli'`,默认):`runClaudeTurn` spawn 内网 `claude` CLI,走 `--input-format/--output-format stream-json --include-partial-messages`。`engineMode`:`legacy`(stdin 关闭,单向)| `interactive`(stdin 常开,支持 AskUserQuestion / 权限桥接)。MCP 工具由 CLI 原生发现调用。
- **引擎 B · OpenAI 兼容 provider**(`activeProvider` = 某个 `providers[].id`):`runOpenAiTurn` 直连 HTTP + SSE 流式,自带**原生工具循环**(把本机 MCP 工具翻成 OpenAI function-calling,`openaiMaxToolIterations` 默认 100:标准基础预算 1..200,长回合从 200 起;有进展时每次加 50 轮,没有固定总上限)。provider 引擎**无状态**——server.js 维护 `session.providerHistory` 每轮回传;手动上下文压缩走 `/api/provider/compact`(`runProviderCompact`,与自动压缩同序:先写历史快照 → 一级折叠旧工具结果,够用就停在这一级 → 不够才二级摘要重播种,摘要后附「已执行的工具调用」索引)。**v0.8-S5:每次 API 调用前在迭代边界自动检查 `estimateHistoryTokens([system, ...providerHistory])`,超过 `autoCompactThreshold × provider.contextWindow` 即两级自动压缩(一级蒸发老工具结果 → 仍超则二级摘要重播种,与手动 🗜 共用 `providerSummaryCall` 内核),压缩前把 providerHistory 快照写 `checkpoints/<sid>/history-<turnSeq>.json.gz`,发 `compact` 事件 + 追加 🗜 system 消息;蒸发只改 `role:'tool'` content(配对铁律,绝不删消息),两次压缩间保持只追加(上游前缀缓存友好)。** 支持 `reasoning_content` / `reasoning` 推理链。**v0.8-S6:系统提示词由 `buildProviderSystemPrompt` 四层拼装(仅 provider 引擎;Claude CLI 自建提示词、原生读 CLAUDE.md,不可注入)——身份层(钉死 `由 {provider.label} 的 {model} 模型驱动`,产品名永不入)、能力层(能力矩阵摘要 + TOOL_REQUIRES「当前不可用」+ D6 主动检索指令位)、项目层(cwd 的 CLAUDE.md/AGENTS.md ≤16KB 围栏注入)、provider 层(`provider.systemPrompt` 追加)。** **v0.8-S7 循环护栏 + steering(仅 provider 引擎)(v0.8-S7 时;47a 起双引擎,见下文):工具循环按 `sig=name+JSON(args)` 计**连续**相同调用——第 3 次给 tool_result 注 `loopWarning`,第 5 次拒执行并以自成一体的收尾文案(`⚠ 检测到重复调用，已停止本轮。`,**与迭代上限 `已达工具调用上限` 明确区分**)中止本轮、`result.errorClass='tool_loop'`;计数器随 turn 生命周期不跨 turn。steering 经 `POST /api/steer` 入队 `reg.steerQueue`(上限 3),`drainSteerQueue` **只在迭代边界**(每次 API 调用前)消费——**不做批内消费**:多工具批次要求 role:'tool' 应答紧随且**连续**于其 assistant 消息,批内注入 user 消息会拆散 tool 块(严格 provider 硬 400),且插话本就要等下一次 API 调用才被携带,迭代顶已覆盖全部语义;注入 `[用户插话] …` user 消息 + session.messages 打 `steered:true` + 发 `steered` 事件。** **v0.9-S5 计划模式真流程(仅 provider 引擎):`config.permissionMode==='plan'` 时给本 turn `sys` 追加计划提示词(turn-local,不入 `buildProviderSystemPrompt`,故不泄漏进摘要/身份调用或 Claude 引擎);首答经 `looksLikePlan()`(`PLAN:`/`plan:`/`计划:` 容错)判定且无 tool_call → 计划文本入 providerHistory + 发 `plan` 事件 + `requestPlanApproval` 注册 `pendingPlans`(仿 pendingPermissions)并 `await`、超时=`permissionTimeoutMs`→reject;approve → 闭包 `planApproved=true`,工具循环里 `gate==='block' && plan 模式 && planApproved → 'allow'`(计划级批准替代逐工具批准,**不改全局 mode**),带 note 注入 `[计划批准] <note>` 继续;reject → 追加「计划已被拒绝。」+ 注入 `[计划被拒绝]`、`result.errorClass='plan_rejected'`、不跑任何工具、正常收尾;首答不合 PLAN: 格式 → 退回普通 plan 模式(非读工具照旧硬拦截,向后兼容);`planPhase` 一次性只认首答,计数随 turn 不跨 turn。** **v0.9-S6 子代理 spawn_agent(仅 provider 引擎):`spawn_agent{task,toolTier?='read',maxIters?=6,model?}`(tier exec)在工具循环里**特判**(仿 todo_write/bridge,需 provider/session/journal/onEvent 闭包),`toolCall()` 里若被调恒拒(context-free)。`runSubAgent` 起**独立子回合**——独立 `subHistory`(**不共享父 providerHistory**,父的配对铁律天然不破)、身份变体 system(「你是子任务执行体…输出最终结论」)+ 复用 `buildProviderSystemPrompt` 能力/项目/provider 层、工具集经 `buildOpenAiTools(config,caps,{tierFilter,noSpawnAgent})` 按 toolTier 过滤(read=只读/edit=+写/exec=全量+桥接;**子回合不含 spawn_agent**——禁嵌套)、独立迭代预算(钳 1..12)、模型 `model||provider.subagentModel||主 model`;子回合文件工具用**同父 `session.id+turnSeq`** ctx 入 journal(天然同 turnSeq)。**并发与总数由设置项限定**(v0.9-S6 当时的「≤2、`SUBAGENT_FANOUT_MAX`」硬边界已被取代):同一阶段并发由 `config.subagentMaxConcurrent`(出厂 8,钳 1..8)限制;另 `config.subagentMaxPerTurn`(出厂 32,钳 0..64)按**整回合总数**兜底,**0=停用**(`buildOpenAiTools` 不注册)。**禁嵌套双保险**:工具集不含 spawn_agent + 子回合内若收到 spawn_agent 仍拒。事件:`subagent` start/end 对 + 子回合 tool_use/tool_result 加 `subagentId` 字段转发(UI 嵌套渲染);**子回合 assistant_delta 不转发**(`openAiStreamOnce` 传 `onEvent:()=>{}` 吞掉,结论作为 tool_result 回父)。**tier 执行期二次闸**(纵深防御):`tierRank[ntier]>allowed` 直接拒——read 子回合即使 bypass 也写不成文件。`providers[].subagentModel`(sanitizeProvider 透传,空=同主 model)。** **v0.9-S7 视觉回路 + 桌面操控规程(仅 provider 引擎;门=`provider.vision`;D3 拍板两路径分别 robust):**图片附件走 parts**——vision 开且本轮附件含图,则该 user 消息 `providerHistory.content` 升级为 `[{type:'text'},{type:'image_url',data URI}…]`(`buildUserContentParts` 读 `dataRoot/uploads` 文件转 base64,≤5MB/张,超限/失败降文本占位;估算器 S5 已 parts-aware,image 1100/张);vision 关保持纯文本注入。lazy-reseed 从 `session.messages` 重建时**只重建图片附件的文本部分**(不重读图,避历史膨胀)。**工具截图入回路**——桥接工具结果含 `image`/`image_base64`/`screenshot.image`(`extractToolImages`)且 vision 开:tool 消息里图字段剥离为占位 `[截图见随后的图片消息]`(`stripToolImageFields` 浅克隆,保 JSON 精简),**在完整 tool 批次结束后**追加一条 `role:'user'` 图片消息(连续性铁律——批内累积 `pendingToolImages`、批后 flush,绝不插在 tool 块中间;aborted 批不 flush)+ 发 `tool_image` 事件;vision 关则图字段保留在 tool 结果、不转 image 消息(文本模型走 OCR/元素 grounding)。**历史保图 ≤2**(`pruneOldImages`,`HISTORY_IMAGE_KEEP=2`)——每次注入图片消息后把最老的 image_url part 降为文本 `[截图已淘汰:N]`,**只改 user 消息内的 part 不删消息**(配对铁律不破;仿 evaporateHistory,仅新图落地后跑不投机)。**操控规程层**(`buildProviderSystemPrompt` 能力层,仅 `caps.desktopMcp.present` 时注入,两路径分别):vision→「截图→观察→操作→wait→再截图验证,优先 observe」;无 vision→「ocr_find_text/ui_find 拿坐标→操作→wait_for_window_idle→ocr 复核,没有视觉靠元素/OCR 文本」;**视觉门 key 用 LIVE `provider.vision`(与图片回路同字段)而非 60s 缓存的 `caps.provider.vision`**,避免刚切 vision 的一轮注错规程。操控 playbooks 2 个(`desktop-open-app`/`web-form-fill`,`requires:['desktopMcp']`)。** **v0.9-S9 联网检索(D6,tier read,能力矩阵门控):`web_search`/`web_fetch` 经 S6 的 TOOL_REQUIRES 管道门控——`toolRequirementsMet` 新增 `searchBackend` cap 键(读 `config.searchBackend.type!=='none'`,配置事实非探测事实,离线可确定性判);web_search requires `network`+`searchBackend`、web_fetch requires `network`,不满足即 `buildOpenAiTools` 不 offer + 能力层「当前不可用」注明原因。**web_fetch 的 SSRF 硬防御**是本切片安全核心:url 为模型/网页给的**不可信**输入,`ssrfCheck` 按字面 host 拒 loopback/私网/link-local·云元数据/`.local`·`.internal`、仅 http/https、重定向逐跳复验(≤3);**搜索后端 baseUrl 是管理员配的可信端点,出站不过 SSRF**(注释显式区分两类)。正文抽取 `extractMainText` 零依赖自写(剥 head/script/style、block 标签转段落换行、解常见实体)、`dataRoot/webcache/<sha256>.json` 缓存离线复用(`fromCache`,无 TTL,ts 供判新鲜度)。**D6 主动检索指令位**(S6 早埋)因 web_search 首次真被 offer 而点亮:在线且工具在列时能力层渲染「对时效性/外部事实应主动 web_search 后再答」。**apiKey 掩码**抽共享 `maskSecrets`/`unmaskSecrets`,一次覆盖 `providers[].apiKey`+`searchBackend.apiKey`(响应掩 `••••后4`,写盘还原)。**

**双进程工具执行(实现时刻牢记)**:引擎 B 的 `toolCall()` 在 **serve 进程内**执行;引擎 A 的工作台工具则跑在 CLI 拉起的**一次性 `node server.js mcp` 子进程**里(`startMcp`,该进程置 `RUNTIME.isMcpChild=true`),两进程不共享内存,只共享 dataRoot 与注入的 env。凡涉及**跨 turn 内存态**的能力必须写明走哪条路径。**v0.8-S2 的持久 shell 会话族即因此为 provider 引擎独占**:会话状态(powershell 子进程 + 环形缓冲)活在 serve 进程的模块级 `shellSessions` Map,一次性 MCP 子进程无法跨回合承载它——所以在 MCP 子进程路径 5 个 `shell_*` 分支返回引导性错误(`shell 会话仅在原生 provider 引擎可用…`,建议改用 `powershell_run`),但 `tools/list` 仍列出这 5 个工具以便 CLI 侧模型看到引导语。若未来要让 CLI 也可用,走 loopback 注册(仿权限桥),v0.8 不做。
- **provider 起点模板**(Settings 可"从预设添加"):**不内置任何厂商预设**(2026-09-27 起),`PROVIDER_PRESETS`(05-claude-engine)只有本机 `ollama`(`127.0.0.1:11434/v1`)、`lmstudio`(`127.0.0.1:1234/v1`,两者免 Key)与一条「自定义 (OpenAI 兼容 / 内网自建)」(Anthropic 兼容网关也走这一条;协议下拉在 Base URL 正下方,按地址推断:`api.anthropic.com`、`/anthropic[/vN]` 或 `/messages` 结尾 → Anthropic Messages,`/chat/completions` → Chat,`/responses` → Responses,手动选过后不再被地址改写);云端 API、one-api 网关、内网 vLLM / Xinference 等一律手填 OpenAI 兼容 baseURL 与密钥。密钥经 `redact()` 脱敏,不明文进日志。

## v0.7d · 桌面 / 外部 MCP 集成

把工作台和用户本机的其它 MCP(包括桌面控制，原名 ai-computer-control)接通,分两条"线":

- **线 1 —— 供给 Claude CLI**:`addExternalMcpServersToMap()` 在生成 `.mcp.json`(全局与 per-session)时,把桌面 MCP(id `ai-computer-control`)和每个启用的 `externalMcpServers` 条目一并写入。什么都没检测到时,输出与 v0.7d 之前**完全一致**(向后兼容)。
- **线 2 —— 供给 provider 引擎**:开关 `bridgeExternalToolsToProvider` 打开时,同一批工具经**进程内 MCP stdio 客户端**(`McpStdioClient`)桥接进原生工具循环,于是非 Claude 引擎也能调用桌面工具。关闭则 provider 只见工作台自身工具。
- **自动探测**:`detectDesktopMcp()` 认 `ai-computer-control` 仓库(存在 `src/ai_computer_control/server.py`),优先读 `AI_COMPUTER_CONTROL_HOME` 环境变量,再搜 `Documents\Claude Code\ai-computer-control`、`%LOCALAPPDATA%\Programs\ai-computer-control`、PATH 上的控制台脚本等;找到即用 `python -X utf8 -m ai_computer_control.server` 启动。config:`desktopMcp { enabled, command, args, cwd, autodetect }`,`command` 留空 + `autodetect` 时才探测,探测不到则优雅缺席。

## 入口

**同一数据根只运行一个 `serve`。** 3.1 起，`serve` 在启动恢复和迁移之前取得数据根的独占锁（`01g-server-ownership`；Windows 上是随进程结束的命名管道）。第二个实例会被拒绝，换端口也一样；第一个实例的待决交互和 runtime 握手不受影响。工作台正常拉起的 `mcp` 子进程共用数据根，不算第二个 `serve`。

- `Ruyi.exe serve --open`:启动前端和 HTTP API。
- `Ruyi.exe mcp`:启动 MCP stdio server,供 Claude CLI 调用。
- `Ruyi.exe mcp-config`:生成可导入 Claude CLI 的 MCP JSON(含 v0.7d 桌面/外部 MCP)。
- `Ruyi.exe install`:尝试自动注册 MCP。
- `Ruyi.exe doctor`:输出本机诊断信息。

## HTTP API

- `GET /api/status`:状态、配置、MCP 路径、工具列表、模型、数据目录;v0.8-S1 加顶层 `binaries:{rg}`(vendor-bin/rg.exe 探测,file_search 快路径开关;S6 能力矩阵接管——`/api/status` 的 `binaries` 保留向后兼容)。
- `POST /api/bootstrap`(open 级,host 门挡 DNS rebinding):浏览器获取 token 的唯一通道。浏览器经 POST /api/bootstrap 换取 token 后存 sessionStorage;HTML 不再明文下发 token;index.html 带 CSP meta(`connect-src 'self'`)。本机非浏览器进程也能调用该握手，因此 token 不提供同机进程隔离。
- `GET /api/capabilities`(v0.8-S6,同源门只读,`?force=1` 清 60s 缓存):能力矩阵 `{network:{online,checkedAt}, provider:{id,vision,visionBy,reasoning}|null, binaries:{git,rg}, desktopMcp:{present,toolCount,optional:{ocr,uia,cv2,playwright}}, engine}`。network 对 provider baseUrl 或 `config.capabilityProbeUrl` 发 HEAD(3s;任何 HTTP 响应=在线,仅传输层失败=离线;无目标=null 未知);desktopMcp.optional 经桥接调用桌面控制的 `diagnostics` 一次。驱动顶栏能力徽章 + provider 引擎的能力层提示词与 TOOL_REQUIRES 工具过滤。
- `GET /api/models`:模型发现(代理 `/v1/models` ∪ 内置 ∪ 用过 ∪ 手动)。
- `GET /api/skills`:离线技能面板数据。
- `POST /api/config`:保存配置(需 UI token)。
- `POST /api/provider/test`:测试某 provider 连接 / 拉模型(需 UI token)。
- `GET/POST /api/sessions`、`/api/sessions/<id>`:会话列表、创建、改名/删除/置顶。
- `POST /api/upload`:保存附件到本地数据目录。
- `POST /api/chat/say`:人对一条线程说话的唯一入口(3.2,`src/13br-thread-say.js`),工作台与管家右栏都用它。话往哪儿走由服务端看线程此刻的状态定:在等回答 → 就是回答,前提是请求的 `asked` 里有那道题的编号(页面摆出过它),没看见题就说的话、按钮替他说的话都不收;在等批准 / 排队 → 不收;在跑 → 插话;空闲 → 新回合(`whenIdle`:`stream` 就在这个响应上流、`run` 自己跑、`tell` 只说它空着)。
- `POST /api/chat/stream`:在这条线程上跑一个回合,返回 NDJSON 事件流(`say` 的下半截;页面不直接用它发话)。
- `POST /api/chat/answer`:回传 AskUserQuestion 的回答(interactive 引擎)。
- `POST /api/stop`:停止当前回合。
- `POST /api/provider/compact`:provider 引擎的**手动**上下文压缩(`runProviderCompact`)。顺序与自动压缩一致:① 先写历史快照(观察缩减开着时带内容哈希,`rawRef` 才能校验);② 一级「蒸发」折叠旧工具结果(免费,原件可经 `observation_recall` 取回),`mode` 不是 `summary` 且一级已把估算压到低水位以下就到此为止(返回 `level:1`);③ 不够、一级无事可做或调用方明确要 `mode:'summary'` 才走二级摘要重播种(复用 `providerSummaryCall` 内核,返回 `level:2`),摘要之后附 `buildCompactionToolIndex` 生成的「已执行的工具调用」索引(能回捞的条目带 `rawRef`)。自动压缩无独立端点——由 `runOpenAiTurn` 迭代边界的 `maybeAutoCompact` 触发。
- `POST /api/permission/request` · `POST /api/permission/decision`:权限桥接握手。
- `POST /api/plan/decision {sessionId, planId, decision:'approve'|'reject', note?}`(v0.9-S5,**需 UI header token**,**仅 provider 引擎的计划模式真流程**):UI 对暂停中计划的批准/否决。查 `pendingPlans[planId]` 并**校验 sessionId 匹配**(否则跨会话决策无效)→ resolve 唤醒暂停的 `runOpenAiTurn`;approve → 本 turn 闭包 `planApproved=true` 解锁非读工具(**不改 `config.permissionMode`**),reject → turn 收尾 `errorClass='plan_rejected'`。无此 planId / sessionId 不匹配 → `{ok:false,error:'no pending plan'}`;**幂等**(已决策/已消费再来 → 同错误)。超时(`permissionTimeoutMs`)与 abort/stop 均由 `clearPendingPlans` 以 reject 语义唤醒,暂停的 turn 绝不悬挂。
- `POST /api/todo`(v0.8-S3):MCP 子进程(Claude 引擎)的 `todo_write` loopback 落盘端点;**body token 门**(与 `/api/permission/request` 同款,不走 header token/同源门,因为调用方是子进程),校验 → `loadSession` → `session.todos=items` → `saveSession` → 若该 session 有活跃 turn 则经其 `onEvent` 发 `todo` 事件。
- `GET /api/checkpoints?sessionId=`(v0.8-S4a):读该会话的检查点 index(只读,同源门即可),返回 `{ok, entries:[index 条目], totalBytes}`。
- `POST /api/checkpoints/rollback {sessionId, turnSeq, entrySeq?}`(v0.8-S4a):文件级回滚(**需 UI header token**)。`entrySeq` 给定=单条回滚,缺省=整 turn(该 turnSeq 全部条目逆序);逆操作 create→删现文件、modify/delete→写回 before;`skipped:true`(>5MB 未存)条目回滚失败并列入 `failed`;成功条目从 index 移除(幂等:再滚同 turn → `{ok:false,error:'no entries'}`);回滚本身不再入 journal(防套娃)。响应 `{ok, reverted:[{path,op}], failed:[{path,reason}]}`。
- `POST /api/session/rewind {sessionId, targetTurnSeq, rollbackFiles?}`(v0.8-S4b,**需 UI header token**):对话级回溯。回到 `targetTurnSeq` **开始之前**——定位该 turn 的首条 user 消息(优先用 user 消息的 `turnSeq` 加字段,老消息回退到「后续 assistant 的 turnSummary.turnSeq」或序数),从该消息(含)起截断 `session.messages`;**`session.providerHistory` 清空 `[]`**(下一 turn 由 provider 引擎的 lazy-reseed 从 messages 重建文本上下文——简单且永远正确,含 compact 之后;代价是丢工具轨迹);`session.turnSeq` **不回拨**(单调性是 journal 主键);`session.todos` **保留**;`claudeSessionId` 置 null(旧 `--resume` 上下文不再匹配)。`rollbackFiles:true` 时对被丢弃的 turnSeq 集合**从新到旧**逐 turn 调 journalRollback。活跃 turn 进行中 → `{ok:false, error:'回合进行中,请先停止'}`。响应 `{ok, removedTurns, lastUserText, filesReverted:[], filesFailed:[]}`(`lastUserText` = 被移除的那条 user 文本,供前端填回 composer)。
- `POST /api/steer {sessionId, text}`(v0.8-S7,**需 UI header token**,**双引擎**,47a 起):流中插话(steering)。Claude(interactive)经 stdin 即时注入(print 模式/提问挂起拒);provider 把 `text` 入队到该会话**活跃 provider turn** 的 `reg.steerQueue`(上限 3),tool 循环在下一个配对安全边界注入为 `[用户插话] …` user 消息。语义:无活跃 turn → `{ok:false, error:'当前没有进行中的回合'}`;Claude print 模式(非 interactive)(`reg.kind !== 'openai'`)→ `{ok:false, error:'Claude print 模式不支持插话'}`;队列满 → `{ok:false, error:'插话队列已满'}`;成功 → `{ok:true, queued:N}`。注入点见「引擎」节 steering 说明。
- `POST /api/tools/<tool>`:从 UI 直接调用本机工具(需 UI token);v0.8-S4a 起可在 body 带 `sessionId`(可选 `turnSeq`)让文件改动工具入 journal。
- `GET /api/playbooks`(v0.9-S2):列出 playbook + 可用性(内置 ∪ 用户覆盖),`{ok, playbooks:[…带 availability]}`。只读,同源门即可。
- `POST /api/playbooks {playbook}`(v0.9-S2,**需 UI header token**):保存用户 playbook。经 `normalizePlaybook` 归一;缺 id/title/promptTemplate → 400 `{ok:false,error:'无效的 playbook(缺 id/title/promptTemplate)'}`;成功 `{ok,playbook}`。
- `POST /api/playbooks/draft {sessionId}`(v0.9-S2,**需 UI header token**):让当前引擎从会话起草一个 playbook 草稿(`draftPlaybookFromSession`);`sessionId` 非法 → 400。**须在通配 `POST /api/playbooks` 之前匹配**(`/draft` 后缀不被吞)。
- `DELETE /api/playbooks/<id>`(v0.9-S2,**需 UI header token**;经 `POST /api/playbooks/<id>` + `x-http-method:DELETE` 走同款约定):删用户 playbook(`id` 走 `path.basename` 防穿越)。内置 id(无用户覆盖文件)→ 403;用户覆盖可删(回退到内置)→ `{ok}`;不存在 → 404。
- `POST /api/workspace/resolve {name, children[]}`(v0.9-S3,**需 UI header token**):按指纹(basename + 一级子项名)定位拖入文件夹的真实绝对路径(`resolveWorkspace`)。永不抛,失败 → `{ok:false,error,matches:[]}`。
- `POST /api/pick-folder`(v0.9-S3,**需 UI header token**):弹原生 Windows 文件夹选择器(STA WinForms,`pickFolder`,120s 超时),返回选择结果。
- `GET /api/file/preview?path=&sessionId=`(v0.9-S4,**需 UI header token**,含文件内容,敏感级同 checkpoints):产物画廊 + 文件树的内容预览。**双闸**:①token 门(GET 不走 mutating auth 块,handler 内显式 `tokenOk` 再查);②**允许根**闸——`path` 必须绝对(否则 400),resolve 后必须落在**该 session 的 cwd ∪ `config.defaultWorkspace` ∪ `config.recentWorkspaces` ∪ `dataRoot()`(生成物/上传/检查点)**之内,否则 403 `{ok:false,error:'path not in an allowed workspace'}`(`pathWithinRoot` 用 `path.relative`+段判定,避开前缀-兄弟子串 bug)。**v0.9 F3**:允许根闸用 **realpath 后的路径**(target 与 roots 均 `fsp.realpath`,ENOENT 回落原路径让 `readFilePreview` 报常规 not found)——关掉「根内符号链接指向根外」的深度防御缺口。按后缀返回:文本类(md/csv/txt/html/json/js/py/…,≤1MB)→ `{ok,kind:'text',content,truncated}`;图片类 → `{ok,kind:'image',dataUri}`(base64+mime,≤5MB,超限 `{ok,kind:'image-toobig',canOpen}`);html → `{ok,kind:'html',content}`(server 只返原文,前端 `<iframe sandbox=\"\">` 全锁渲染);xlsx/docx/pdf/other → `{ok,kind:'binary',canOpen:true}`(前端 office_open;站内 office 预览留 v1.0——server.js 零 npm 不引解析库)。不另开 `/api/file/raw` 字节端点(统一走 preview 的 dataUri,收敛攻击面)。
- `GET /api/audit?limit=&source=&type=`(v0.9-S8,**需 UI header token**,含路径与命令,敏感级同 checkpoints):审计中心只读聚合。**两源合并**——(1) **workbench**:`dataRoot/logs/workbench-<day>.ndjson`(`logEvent` 落的)最近文件尾部 `limit` 条,逐行 parse(坏行跳过),归一化 `{ts, source:'workbench', type=record.kind, summary(人话化:turn_start→开始回合…), detail(经 `redact()` 脱敏后 parse 回对象)}`;(2) **desktop**(桌面控制桥在且 `audit_tail` 工具存在):经 `McpStdioClient` 调 `audit_tail{n:limit}` 归一化 `{ts, source:'desktop', type=动作名, summary, detail(同样 redact)}`,桥不可用/失败 → 跳过 + `sources.desktop='unavailable'`(degraded,不报错)。合并 `ts` 降序、`limit` 钳 `1..500`(默认 100);`source` 过滤单源、`type` 精确过滤。响应 `{ok, entries:[…], sources:{workbench:bool, desktop:bool|'unavailable'}, truncated}`。GET 不走 mutating auth 块,**handler 内显式 `tokenOk` 再查**(真防线;白名单列它作意图声明)。`detail` 全程经 `redact()` —— 秘钥永不进审计响应(**S8 同步修了 `redact()` 的单捕获组回调 bug:旧逻辑把数字 offset 当第 2 组,导致 `sk-`/`ghp_`/JWT 等单组秘钥泄露为 `secret«redacted»`;改为按真实捕获组数分流**)。

> **当前鉴权（2026-10-16）**：`01b-route-auth.js` 的 `ROUTE_AUTH` 声明表统一判定 `open`、`token-browser`、`token`、`body-token` 等档位，未登记的 API 默认拒绝；handler 自查作为纵深防御。新增端点必须同步登记，而非修改旧 `needsToken` 白名单。浏览器仅经 `POST /api/bootstrap` 取得 token 并存入 sessionStorage，HTML 不注入 token；bootstrap 拒绝非本机 TCP 对端。token 防跨站网页与 DNS rebinding，不隔离同机进程。上面的早期逐端点条目仅保留功能沿革，具体方法/权限以源码和根 `docs/architecture/route-inventory.md` 为准。

### v2.6–v2.8 新增的路由族(概览;逐条权威口径在 `01b-route-auth.js` 的 `ROUTE_AUTH` 表与 `docs/architecture/route-inventory.md`)

上面那张清单写的是 v2.5 基线。此后新增的**成族**路由不在这里逐条重抄,只记「有哪几族、各在哪一档门」:

| 族 | 鉴权档 | 做什么 |
|---|---|---|
| `/api/steward/*`(约 20 条) | **token**(不给 token-browser) | 管家:起停、状态、收件箱、到访摘要、递话与消息、`act` 动作按钮、仲裁器与插队、记忆面板(读/编辑/否决/恢复/清空/导出)、决策流水 |
| `/api/scheduler/tasks*`(GET/POST/PATCH/DELETE ＋前缀) | **token** | 定时任务 CRUD、`/:id/runs` 执行记录、`/:id/run-now` 立即运行 |
| `GET /api/events/stream` | **token-browser** | 一条 SSE 事件流,替掉原来的 5／15 秒轮询(线程状态、收件箱、任务进度) |
| `POST /api/audio/transcribe` | **token** | 语音转写。**语音转写出网面**:25 MB 专用闸(Content-Length 预检 ＋ 流式累计双道)、120 s 超时、按 `providers[].asrProtocol` 选的协议打 `audioBaseUrl \|\| baseUrl` —— 缺省 `transcriptions`(OpenAI 形 multipart 打 `/audio/transcriptions`),或 `chat-audio`(`/chat/completions` ＋ `input_audio` data URI,MiMo/百炼的文档协议);记账 `kind:'aux', note:'asr'`,上游不报 usage 时保守估算并标 `estimated:true` |
| `GET /api/missions`、`/api/missions/:id`(读)／`POST`、`PATCH`(写) | 读 **token-browser**、写 **token** | 事项容器与验收项的聚合只读投影(验收项的四态来源标签是**现算**的,零新持久字段;唯一的例外是只有机器写得了的 `milestone.lastCheck`) |
| `POST /api/playbooks/service-match` | **token-browser** | 自然语言 → 六类服务的只读匹配,返回 `{service, playbooks, state, guidance(≤1), guidanceDropped}` |
| `GET /api/help/doc` | **token** | 应用内读用户/管理员手册(白名单 id ＋白名单 lang,请求串永不进 `path.join`) |

**`GET /api/status` 的档是 `open`** —— 只有 host 门,不要 UI token。因此它下发的 config **必须逐字段掩码**:`providers[].apiKey`、`searchBackend.apiKey`、`modelsApiKey`,以及 `externalMcpServers[].env`／远程条目 `headers` 的**每一个值**与 `args` 的显示脱敏;保存路径按「同一个启动目标」还原真值,`sanitizeExternalMcpServer` 作最后一道闸保证掩码到不了磁盘与子进程 env。细节与仍未掩的两处见 `docs/manuals/ADMIN-GUIDE_CN.md` §3.4。

## Workbench 自身 MCP 工具

`... mcp` 子命令暴露的 stdio server(`serverInfo.name = ruyi`,3.0 之前是 `win-claude-workbench`)以 **119 个原生工具**(`TOOL_HANDLERS` 派发注册表轴)为当前工具数 —— 这个数字的**单一事实源是根 `facts.json` 的 `nativeTools`**(由 `dev-harness/facts-generate.js` 机械生成、`facts.static.e2e.js` 重算比对),文档里再出现别的数就是漂移。**119 的构成**(`steward-tools.static.e2e.js` ① 钉住):非管家原生注册项 **77**(含语音转写 `audio_transcribe`，实际 offer 受引擎、权限与能力门控) ＋ 只在管家会话可见的 `steward_*` **42**(普通会话与子代理永远看不到)。**历史口径**:向 Claude CLI 曾列 37 个工具(不计内部的 `permission_prompt`;CLI 面 `tools/list` 过滤掉 provider-only 的 `spawn_agent`——它需 serve 进程回合闭包,CLI 侧调只会拒;含 `permission_prompt` = 38),`MCP_TOOLS` 数组本身曾含 39 条(含 `permission_prompt` + `spawn_agent`;不计 `permission_prompt` = 38);**provider 引擎**经 `buildOpenAiTools` offer 的工具数在 `subagentMaxPerTurn>0` 时含 `spawn_agent`(比 CLI 面多一),且 `web_search`/`web_fetch` 受**能力矩阵**门控(离线/无搜索后端时不 offer;见「能力矩阵」)。**S9 增量**:`web_search`+`web_fetch`(+2);**v1.0-S4 增量**:git 工具族新增 `git_diff`/`git_log`/`git_commit`(+3,`git_status` 早已在列);**v1.1+ 增量**:`file_move`+`file_copy`+`archive_zip`+`archive_unzip`+`http_download`(+5)→ `MCP_TOOLS` 数组由 34 增至 39,CLI 面不计 permission_prompt 由 32 增至 37(均为历史口径):

- 权限桥接:`permission_prompt`(interactive + 权限桥接时把权限询问路由回 UI)。
- 执行:`powershell_run`(一次性)、`script_run`。
- **持久 shell 会话族(v0.8-S2 新增,provider 引擎独占)**:`shell_start`、`shell_send`、`shell_poll`、`shell_kill`、`shell_list`(见「引擎」节说明)。
- 文件:`file_read`、`file_write`、`file_edit`、`file_delete`(v0.8-S4a 新增,tier edit;删前 journal `before`,可回滚;目录拒删)、`file_move`、`file_copy`、`file_list`、`file_search`、`glob`(v0.8-S1 新增,tier read;`**`/`*`/`?` 匹配,mtime 降序)。
- **打包/解压(v1.1+,tier edit)**:`archive_zip`(文件打包 .zip,deflate,可回滚)、`archive_unzip`(.zip 解压,Zip Slip 防护,可回滚)。
- **下载(v1.1+,tier edit)**:`http_download`(http(s)下载到工作区,SSRF 防护,可回滚)。
- 交接:`browser_open`、`office_open`、`desktop_screenshot`、`keyboard_send_keys`。
- **语音转写(第 127 波新增,tier exec —— 用户文件出网)**:`audio_transcribe{path, language?}`,与 `file_read` 同一道路径闸 → 扩展名白名单 → 25 MB 闸 → 读盘 → 经 `05-claude-engine` 的共享出站体打服务商(协议按 `providers[].asrProtocol`,见上表;送的是用户原文件,不转码)。返回值带 **`untrusted:true`**(转写文本一律不可信);未配置／越界／超限／上游失败一律规整成 `ok:false`,不抛。
- 工程:`project_snapshot`、`git_status`、`git_diff`、`git_log`、`git_commit`(**v1.0-S4 git 工具族**:`git_status`/`git_diff`/`git_log` 为 read 档恒放行零弹窗、`git_commit` 为 exec 档[commit 触发 `.git/hooks` 任意代码];均 `execFile` 无 shell + `--` 防旗标走私)、`dependency_inventory`、`code_review_scan`、`frontend_audit`、`claude_md_audit`、`docs_search`。
- 网络:`http_request`。
- **联网检索(v0.9-S9 新增,tier read,能力矩阵门控)**:`web_search{query,maxResults=5}`(requires `network`+`searchBackend`:离线或 `searchBackend.type==='none'` → 不 offer + 能力层「当前不可用」;`searchBackend.type` 七枚举 `none/searxng/bing/brave/tavily/bocha/custom`,按 `type` 分流(v1.0-S6 增 tavily / 博查 bocha,`baseUrl` 可覆写)→ `{results:[{title,url,snippet}]}`;**搜索后端 baseUrl 是管理员配的可信端点,出站不过 SSRF**)、`web_fetch{url,maxChars=20000}`(requires `network`;http/https GET → 零依赖自写正文抽取 → `dataRoot/webcache` 缓存离线复用[`fromCache`])。**`web_fetch` 的 SSRF 硬防御**:url 是模型/网页给的**不可信**输入,`ssrfCheck` 按字面 host 拒 loopback/私网(`10.`/`172.16-31.`/`192.168.`)/link-local·云元数据(`169.254.169.254`)/IPv6 ULA·link-local/`.local`·`.internal`,仅 http/https,重定向逐跳复验(≤3)。**v0.9 F1**:补 IPv4-mapped/compatible IPv6 字面量(`::ffff:127.0.0.1`、hex 形 `::ffff:7f00:1`、`::ffff:a9fe:a9fe` 等)——`embeddedIpv4FromV6` 抽出内嵌 v4 交 `isPrivateIpv4` 判,私网即拒,公网映射(`::ffff:8.8.8.8`)放行;`64:ff9b::/96` NAT64 前缀整段拒;`::ffff:` 开头但解不出 v4 者按可疑拒。**v0.9 F2**:`httpGetGuarded` 逐跳在发起连接前 `dns.lookup(host,{all:true})`,任一解析地址落私网/回环即拒(reason `解析到内网地址`),关掉 `127.0.0.1.nip.io` 这类 DNS 重绑定(lookup 失败不拦,让后续 fetch 自然失败)。**搜索后端 baseUrl 仍为管理员配的可信端点,不走 DNS 校验**。**D6 主动检索**:web_search 被 offer 且在线时,能力层渲染「对时效性/外部事实应主动检索后再答」。
- **任务清单(v0.8-S3 新增,tier read,双进程路径)**:`todo_write{items:[{id?,text,status:pending|in_progress|done}]}`(全量替换语义,校验 ≤50 条 / text ≤200 字 / status 非法归 pending / id 缺省 t1..tN;见「引擎」节与下文双进程说明)。
- **子代理(v0.9-S6 新增,tier exec,provider 引擎独占)**:`spawn_agent{task, toolTier?='read', maxIters?=6, model?, background?=false}`——每批任务统一创建持久化 Agent Run 并映射为工作台 DAG；默认同步返回 `{ok, result:子结论, iters, toolCalls}`，`background:true` 则立即返回 `{runId,nodeId,status:'running'}`，父 Agent 可继续推进独立工作，之后以 `wait_agents{runIds?}` 汇总结果。**只在 `runOpenAiTurn` 特判**(需回合闭包)，context-free `toolCall()` / CLI 面恒拒；子回合独立 history + 按 toolTier 过滤工具集 + 独立迭代预算，**禁嵌套、同阶段并发由 `subagentMaxConcurrent`(出厂 8)限制、`subagentMaxPerTurn`(出厂 32)兜底(0 停用)**；持久化运行沿用工作台的状态查看、取消与重启恢复能力(详见「引擎」节)。**52x**:`config.subagentPreferredProvider`/`config.subagentPreferredModel` 可跨 provider 指定子代理优先端点与模型。**52a**:`PROMPT_EN` 常量控制子代理系统提示词模板。 **后台代理跑完唤醒主会话**(`10-context-governance` 的 `runAgentWake`):模型以 `background:true` 起的 run 落账交付信封时,若线程空闲,工作台自己以 `source:'agent_wake'` 起一个回合把结果交给模型(防抖 1.5 s,同一批并行代理合成一次);每份信封(按 job id ＋ 完成时刻记账,续跑／重试再交的新信封会再唤醒一次)只唤醒一次,连续唤醒最多 6 次(任何不是唤醒起的回合——用户亲发、管家派、定时任务——都清零);只认模型自己起的 run(`run.launchedByModel` → 账本行 `wakeParent:true`;面板／HTTP 的 `async` 启动同样 `background:true` 但不唤醒);用户 Stop 过回合或撤回(rewind)过对话之后不唤醒(进程内 `agentWakeSuppressed`,下一个非唤醒回合起手清掉;撤回还会停掉被撤回回合里模型起的活后台 run 并不再给它投信封;被拦下的信封仍在账本里,随用户下一句话送达);管家会话与被停止／取消／被重启打断(`interrupted`)的 run 不唤醒;手动压缩进行中不起回合、压完补排;启动时对 6 小时内信封已落账却还没唤醒的会话补排(`scheduleAgentWakesAtBoot`);`config.agentAutoWake:false`(设置 → 用量与限额 → 并发)关闭时,信封照旧在用户下一句话时随回合开头送达。

v0.8-S1 工具增强(纯加法,向后兼容):`file_read` 增行号模式(`lineOffset/lineLimit` → `cat -n` 风格 + `totalLines`,图片/二进制后缀拒读并提示视觉通道);`file_search` 增 `context`(0-5 上下文行)/`glob`(相对路径过滤)/`group`(按文件分组),检测到 `vendor-bin/rg.exe` 时走 `spawn rg --json`(NDJSON)快路径、失败静默回退 JS 扫描;`file_edit` 未命中时返回 `closest`(最相近 ±3 行窗口,自写 Levenshtein 粗排)。

2026-10 原生文件视觉读取更新：`file_read` 现在直接支持 PNG/JPEG/GIF/WebP（按字节识别，改名图片同样可读），BMP/TIFF/ICO 经 Pillow 转换为 PNG；SVG 仍按 XML 文本读取。PDF 返回所选页文字与页面图像（含扫描件）；DOCX/DOCM/DOTX、PPTX/PPTM、XLSX/XLSM、ODT/ODS/ODP 返回文字与容器内嵌图片。文档解析用隔离的只读 Python 子进程，不启动桌面应用、不连接 computer use/MCP；Office/ODF 使用标准库，PDF 使用已有离线依赖 pdfplumber，格式转换使用 Pillow。缺运行时/依赖时返回 `reader_unavailable`，不自动安装。

- 图片/文档默认 `includeImages:true`；文本文件默认不追踪图片链接。Markdown/HTML 显式传 `includeImages:true` 时读取当前文本窗口中的本地图片链接，每个目标重新检查原生路径权限，远程链接不请求。管家读取只支持文件本身和文档内嵌图片，不跟随文本图片链接。
- PDF：`pageOffset` 从 1 开始，`pageLimit` 默认/最多 2；`nextPageOffset` 续页。`offset/nextOffset` 是当前页窗口内的文字偏移。Office 内嵌图片/文本链接：`imageOffset` 从 0 开始，`imageLimit` 默认/最多 2，`nextImageOffset` 续图；Office 文字独立用 `offset/nextOffset` 续读。内嵌媒体的来源字段是容器条目名，不代表它在文档中的版面位置。
- 原生图片与单张嵌入图片最多 4MB，文档最多 50MB；ZIP 条目/累计 XML 预算 8MB/24MB，最多 10000 条目，拒绝 XML 实体声明，解析子进程 30 秒超时且支持取消。PDF 页面图像长边最多 1600 像素。单张图片失败保留 `imageWarnings` 与续读位置。
- 主回合和子任务复用视觉历史通道：工具回复全部配对完成后追加图片消息，保留最近两张图片，base64 从 JSON 工具文字中移除。`vision` 布尔值控制整家服务能否发图。自动识别（省略 `vision`）按模型看清单、名称、收图记录，再尝试随请求发图。带图请求在输出前失败时，13cc 可去图重试。只有一张 PNG 或 JPEG、服务明说不收图、没有相反证据且去图后得到回答，才在 `data/model-sight.json` 里记下拒收（本机和局域网一天，其余 30 天）。未知模型连续两次拒收普通图片但没说清原因，暂停发图 15 分钟。`provider.vision:true` 时 Chat/Responses/Anthropic 分别编码为 `image_url`/`input_image`/base64 image；非视觉模型只收文字/元数据与占位。原生 MCP 返回标准 `ImageContent` 块；`tool_invoke_read`、`steward_file_read` 与 `steward_thread_artifact_read` 共享原生读取实现。管家继续保留工作区、凭据文件与 `tainted` 限制。

调用示例：`file_read {"path":"scan.png"}`、`file_read {"path":"report.pdf","pageOffset":3,"pageLimit":2}`、`file_read {"path":"report.docx","imageOffset":2}`、`file_read {"path":"notes.md","includeImages":true}`。远程图片可先 `http_download` 到工作区，再用 `file_read` 读取保存路径。

v0.8-S2 持久 shell 会话族(**provider 引擎独占**,纯加法):`shell_start{cwd?,name?,shellId?}` spawn 常驻 `powershell -NoLogo -NoProfile`(cwd/变量/后台进程跨调用存活),`shell_send{shellId,input,timeoutMs?}` 写入并 best-effort 捕获稳定输出、`shell_poll{shellId,cursor?}` 按**绝对 cursor(UTF-16 code unit 计,非原始字节)** 增量尾随、`shell_kill`、`shell_list`。环形缓冲 200KB(裁头累加 `baseOffset`,cursor 落入已逐出区间返回 `truncated:true`);并发上限 `config.shellSessionMax`(默认 3,钳 1..8;**只数 running 活会话**,已退出会话不占名额、留在列表可继续 poll);30min 空闲自动回收;serve 进程退出统一 `killAllShellSessions`。tier:`shell_list`=read,其余=exec。**为何 provider-only**:见「引擎」节。

v0.8-S3 任务清单(`todo_write`)与回合摘要(`turn_summary`,纯加法,双引擎):
- **双进程路径**:`todo_write` 全量替换 `session.todos`,但 `session.todos` 的落盘方式因进程而异——
  - **provider 引擎(serve 进程)**:`runOpenAiTurn` 工具循环对 `todo_write` **特判**(仿 bridged 特判),直接改闭包里的 `session.todos` 并发 `todo` 事件,产出标准 `{ok,count}` 工具结果;
  - **Claude 引擎(一次性 MCP 子进程)**:子进程**不得直接写 session 文件**(与 serve 进程 `saveSession` 竞态),`toolCall` 的 `todo_write` 分支检测 `RUNTIME.isMcpChild` → loopback `POST /api/todo`(带 `WCW_SESSION_ID/WCW_TOKEN`,超时 5s);env 缺失则返回引导错误(`todo 需要工作台会话上下文` / `独立 MCP 模式不支持`)。`runClaudeTurn` 收尾前**回读磁盘 todos** 再存盘,避免覆盖子进程经端点写入的清单。
- **`turn_summary`**:两引擎 turn 收尾统一发(`result` 之前),并存到本 turn assistant message 的 `message.turnSummary` 字段。数据源 = 工具记录 + **本 turn 检查点 journal 条目**(S4a);journal 条目按 path 合并进 `filesChanged`、用 journal 的 `op`(create/modify/delete,比工具记录准)、且 **`revertible:true`**(`skipped:true` 的仍 false);journal 未覆盖的(如 CLI 原生工具)保持 `revertible:false`。`powershell_run/script_run/shell_send`(claude 引擎另计非 workbench 集合的原生工具)→ `commands` 计数;`artifacts` 恒 `[]`(字段先立,C4/v0.9)。
- **第54波有序回合协议**：Claude CLI 与 OpenAI 兼容引擎共用 `createTurnSegmentBuilder()`，把文字、思考、工具、子代理、计划、询问、权限、工作流、Mission 和错误写入 `message.segments`。工具段只引用 `toolCallId`，大输入/结果仍在 `message.toolCalls`；同一模型响应的工具共享 `batchId`，结果按 id 回填状态。`permission_decision`、`plan_decision` 与 `question_answer` 原位闭合待决片段，因此刷新后仍能复原允许/拒绝、批准/驳回、已回答等终态。兼容期旧字段继续写入；旧会话没有 `segments` 时不猜测历史顺序。
- UI:chat-pane 顶部可收起「步骤条」(`session.todos` 非空或流式收到 `todo` 事件时显示);新界面不画这两条,改由线程头里一个词打开清单(`js/progress-list.js`:里程碑为主,待办在 `session.todosFor` 记下的那条里程碑下面,`todosAt` 是最后改动时刻,两格都由 02 `keepTodos` 写);assistant 回合用单一 `.turn-narrative` 按段渲染，尾部保留工具索引（可定位过程）、「本轮变更」摘要、产物和用量；空变更 + 0 命令显示「本次未改动任何文件」安抚线。静态重进由 `public/js/turn-narrative.js` 提供稳定 key、签名与滚动锚点，复用未变化消息 DOM；消息区以 `role="log"` 只播报新增/变化内容，尾部定位会把键盘焦点移回过程行。连续成功工具从第 4 项起折叠，运行中和失败项始终外露；明暗主题由无依赖浏览器截图网格回归锁定。

v0.8-S4a 检查点 journal 与文件回滚(信任层核心,纯加法,零 npm——gzip 用**内置 zlib** `gzipSync`/`gunzipSync`):
- **目录结构**(见「数据目录」):`dataRoot/checkpoints/<sessionId>/index.json` + `<turnSeq>-<entrySeq>.gz`(before 内容,op:create 无此文件);`history-<turnSeq>.json.gz`(**v0.8-S5 落地**:自动/手动压缩前的 providerHistory 快照,内置 zlib gzip;`writeHistorySnapshot` 写入,失败不阻断——安全网非闸门)。
- **双进程写入前提**:journal 是**文件系统级**共享状态,两引擎写同一目录——provider 引擎在 serve 进程 `toolCall()` 挂钩,Claude 引擎在一次性 MCP 子进程挂钩。**同一会话同一时刻只有一个引擎在跑 turn,天然无并发写**。MCP 子进程**不写 session 文件**(S3 铁律)但**可写 checkpoints 目录**(独立于 session 文件,无竞态)。`turnSeq` 来源:serve 进程取闭包 `session.turnSeq`;MCP 子进程读 session 文件(只读)取 `turnSeq`(`WCW_SESSION_ID` env;读失败/无 env → journal 跳过 + 工具照常)。
- **安全网非闸门**:`journalRecord` 任何失败均 try/catch 吞掉,**不阻断工具执行**(失败时 index 条目也不写)。挂点在 `file_write`(before=既有内容或 null→create/modify)、`file_edit`(before=原内容,modify)、`file_delete`(before,delete)**执行前**;`Buffer.byteLength(before) > 5MB` → 不存内容、条目 `skipped:true`;index.json 走 tmp+rename 原子写。
- **GC**:每次 record 后惰性触发——每会话仅保留最近 20 个 turnSeq 的条目与 `.gz`;全局 `checkpoints/` 超 200MB 时从最老会话(目录 mtime)整目录清。GC 失败静默。
- **回滚**:见 HTTP API 的 `GET /api/checkpoints` 与 `POST /api/checkpoints/rollback`。回滚按 turn(可指定 entry),逆序执行;每 entry 自带 before,GC 老 turn 不影响新 turn 回滚正确性。

另经 `resources/list` + `resources/read` 只读暴露工作台自身 config 文件(限定该文件,防目录穿越)。

## 离线插件包

`resources\plugins\ruyi-offline` 是本地 Claude Code marketplace。它包含:

- `skills\*`:离线工作流,例如代码审查、前端审计、本地文档检索、API 调试、CI 复现和插件开发。
- `commands\*`:高频任务提示词,例如 `/offline-code-review`、`/frontend-audit`、`/commit-message`。
- `agents\*`:角色提示词,例如离线代码审查、离线前端、发布打包。

插件包只依赖本项目 MCP 工具和本机资源,不依赖在线 marketplace。

## 模块化构建

产物为单文件 `app/server.js`;源码在 `app/src/` (模块的权威清单是 `app/src/manifest.json`),`app/build.js` 按依赖顺序拼接。改代码时改 `src/` 下的模块,产物由 `node app/build.js` 重建(`node app/build.js --check` 判新鲜度)。

**模块编号即依赖层序**(前缀数字小的在下层;`module-dependency-policy.json` 声明允许的边,`dev-harness/module-dependency-graph.js --check` 把它钉住;模块、边和环的现有数目见生成物 `docs/architecture/module-dependency-graph.{json,md}`):

- **00–02** 启动与持久层:`00-boot`(常量、`CONFIG_SCHEMA`、`SESSION_SCHEMA`、端口预算)、`01-config`(默认值区与 `normalizeConfig`)、`01b-route-auth`(`ROUTE_AUTH` 声明表,deny-by-default)、`01c-runtime-flags`、`01d-win-cmdline`(`.cmd` 包装与 cmd8191 整行预算)、`01e-permission-modes`(权限档表、三层权限解析与 Agent 角色归一)、`01f-agent-cli-types`(Agent CLI 类型登记表 `AGENT_CLI_TYPES` 与唯一的 CLI 类型归一 `normalizeAgentCliType`)、`02-session-store`、`02c-turn-segments`(有序回合协议)、`02d-session-overrides`(会话级引擎路由/权限档/桌面工具的内存覆盖表)、`02e-session-engine-route`(会话引擎路由的归一与推断)、`02f-turn-effect-kinds`(回合摘要工具分类表与不可逆操作账分类)、`02i-progress-ledger`(谁能写任务账本与计划条:几份会话副本在写链内按一条规则合)。
- **03–04** 闸门与外设:`03-bridge-guard`(附件提示词、执行闸与有效工作目录解析)、`04-permission-runtime`(权限、脱敏表 `REDACT_PATTERNS`、MCP 连接器写口)、`04-desktop-shell`、`04-visual-pipeline`、`04f-toolbox-services`(ruyi-toolbox 服务类组件的拉起、探活与回收)、`04h-provider-http`(OpenAI 兼容服务商 HTTP 路径的原语)、`04i-provider-wire`＋`04i-provider-anthropic`(服务商线协议登记表 `PROVIDER_WIRE_PROTOCOLS` 与 Anthropic Messages 编解码)、`04j-hanzi-pinyin`／`04j-voice-lexicon`／`04j-voice-learn`(语音词库的汉字读音表、词库内核与学词)。
- **05** 引擎 A 与 CLI 桥:`05-claude-engine`(Claude CLI 回合、`maskSecrets`/`unmaskSecrets`、语音转写出站体)、`05b-kimi-bridge`＋`05c-kimi-search-policy`／`05d-kimi-prompt-parts`(Kimi Code CLI 引擎，已停用、起不了回合，代码待删)。
- **06** 引擎 B 与各领域纯函数:`06-provider-engine`(原生工具循环、能力矩阵、`ERROR_CLASSES`、playbook 与服务分类)、`06b-prompt-registry`(两份提示词包)、`06c`–`06h`(Agent 钩子、记忆、事项、授权书、资源租约、检索索引)、`06i-steward-core`(管家纯函数:档位、永久豁免判据、代批闸)、`06j-scheduler-core`(调度器纯函数:计划解析、补跑与崩溃恢复)、`06k-config-patch`(配置补丁的落盘与副作用 `applyConfigPatch`:掩码密钥冲突、toolbox- 服务商归属、服务商缩水备份、CLI/角色/MCP 同步;`POST /api/config` 与管家 `steward_config_set` 经 `ConfigPatchHooks` 共用)。
- **07–12** 回合与工具:`07-autonomy`(工具 tier 与权限门)、`08-agent-runs`、`09-workflow`＋`09b-replan-ledger`／`09d-token-estimation`、`10-context-governance`(两级自动压缩与手动压缩、后台代理跑完唤醒主会话 `runAgentWake`、111 五个开关的判定点)、`11-native-tools`＋`11b-file-text-io`／`11c-file-visual-io`／`11d-media-inspection`、`12-tool-dispatch`(`TOOL_HANDLERS` 派发注册表)。
- **13 族** HTTP 与管家运行器:`13-http-router` 是唯一的请求入口与分派点(含端口监听与被占时的接管 / 顺延),按域委派给 `13b`(API 域路由,含 `POST /api/audio/transcribe`)、`13c`(overlay)、`13d`(核心域)、`13e`(Mission／Intervention 可重建索引,文件名沿用旧称)、`13f`(原生工具 schema)、`13u`(迁移中心);管家一侧从 `13g` 一直排到 `13t`(工具面 `13g`/`13j`/`13k`/`13l`、收件箱 `13i`、运行器 `13h`/`13m`/`13o`/`13p`/`13q`、仲裁器 `13n`、定时任务 `13s`/`13t`),`13r-event-stream` 是那条 SSE 事件流。**这一族是全树最容易长出「同一件事两处判据」的地方**,新增管家动作要同时登记的那几处见 `dev-harness/steward-tools.static.e2e.js` 与 `tool-dispatch.e2e.js` 的计数锁。
- **14-main** 只做导出与入口分派。

## 团队模式 v2 与 Skills / 记忆 / 用量(历史引入:v1.4→v1.5;当前 v2.0.0)

### 多 Agent 编排 + 团队模式

`runAgentWorkflow` 是 DAG 调度器:批次同步(取就绪批 → `Promise.all` 执行 → 边界重算),节点经 `runSubAgent`(OpenAI 引擎 `runSubAgentCore` / Claude 引擎 `runClaudeSubAgentOnce`)执行,配资源租约(`acquireResourceLease` + `wouldDeadlock` 等待图环检测)、质量门(JSON Schema 校验 / 投票 / 去重)、Git worktree 隔离。B8 状态语义区分 `rejected`(质量门否决)/`failed`(执行错)/`skipped`(条件不满足)。

v1.5 团队模式(历史引入:v1.5;当前 v2.0.0)

- **共享任务池**:子代理 `propose_task`(经 `runSubAgent` 闭包分发,`META_TOOLS` 豁免角色白名单)提案 → 审批(`manual`/`auto-capped`/`off`)→ `materializePoolItem` 走 `normalizeAgentWorkflow` 同款清洗 append 进 `run.nodes`。收尾竞态防线:`runtime.closing` 原子门 + 宽限窗(`waiting_pool` 状态,`WCW_POOL_GRACE_MS`)+ `pool_approve` 物化前同步复检(闭合 TOCTOU)。链深 ≤2、每 run 提案 ≤8。
- **Agent 邮箱**:`send_to_agent` 用 `runtime.mailQueues`(与用户 `steerQueues` **分池**),迭代边界先 drain steer 再 drain mail;资格判定 `nodeDeliveryEligibility` 与 `steer_node` 共用;`deliveredAt`/`dropped` 全生命周期回标。
- **定向插话**:`POST /api/agent-runs/<runId>` 的 `steer_node` action,per-node 队列,迭代边界注入;仅 OpenAI 引擎节点(Claude 单发进程不支持)。

### Skills 体系 v1

`loadSkillRegistry(cwd, config)` 合并四源(内置 toolkit / 用户 `dataRoot/skills` / 项目 `.ruyi/skills/<id>/SKILL.md` / Playbook 并入,优先级 project>user>builtin)。会话级 `session.skills=[{id,source}]`(上限 8)。渐进注入:`buildSkillsPromptSection` 只把紧凑索引进 system prompt(不可信参考带 + `<skill-index>` 围栏),provider 引擎经 `skill_read` 只读工具按需拉全文(白名单 + `path.relative` 目录守卫),Claude 引擎经 stdin 的回合前言带索引,自带 Read 展开。 另有三个只读发现工具(`skills` 包,不进起手工具):`playbook_list` / `playbook_read`(填好参数的步骤,缺参回缺哪些、不可用回原因,正文围栏 + 尖括号经 06 `neutralizeAuthoredText` 中和,照做须用户点名或明确同意)与 `skill_list`(全部已装技能 + 本会话是否启用);`skill_read` 仍只读已启用技能。

### 跨会话工作台记忆

`loadMemoryRegistry(cwd)` 读 `dataRoot/memory/{global,project/<projectKey>}/<id>.md`(frontmatter + 正文),`projectKey`=sha256(win32 小写化 resolve cwd)截 16 + 组 `meta.json` 反查。写入 `draftMemoryFromSession` 镜像 playbook 起草(`providerRawCompletion` + `kind:'aux'` 台账),起草-确认才落盘。注入同 Skills:`<workbench-memory>` 围栏渐进注入,`{id,scope,projectKey}` 来源锁定;Claude 引擎按启用组追加最小 `--add-dir`。

### 用量台账

`appendUsageLedger` append-only 落 `dataRoot/usage/YYYY-MM.jsonl`(单 promise 链串行化防交错),`kind` 三值 `turn`/`subagent`/`aux`。`buildUsageSummary` 聚合成 `/api/usage/summary`:只有 token 与回合数,没有金额。

## 数据目录

默认位于:

```text
%USERPROFILE%\.ruyi-workbench
```

(3.0 之前是 `%USERPROFILE%\.win-claude-workbench`,直接运行 serve 且满足迁移条件时迁移，成功后原处留目录联接。)

包含:

- `config.json`(读坏时先另存为 `config.json.corrupt`,再从 `config.json.prev` 恢复)
- `sessions/*.json`(v0.8-S0 原子写:先写 `<id>.json.tmp` 再 `rename` 覆盖;载入 parse 失败的文件改名 `<id>.json.corrupt` 隔离而非删除,列表/读取不再因单个截断文件 500;每个会话对象带 `schemaVersion`/`turnSeq`)
- `uploads/*`
- `generated/*`(含生成的 `.mcp.json`)
- `logs/*`
- `checkpoints/<sessionId>/*`(v0.8-S4a 文件检查点 journal:`index.json` + `<turnSeq>-<entrySeq>.gz`(内置 zlib gzip 的改前内容);每会话留最近 20 turn,全局 200MB 上限惰性 GC;**v0.8-S5** 同目录另有 `history-<turnSeq>.json.gz`——压缩/回溯前的 providerHistory 快照)
- `playbooks/*.json`(v0.9-S2 用户自定义 playbook;内置集只读随 `resources/playbooks/` 发)
- `webcache/<sha256(url)>.json`(v0.9-S9 `web_fetch` 正文缓存 `{url,title,text,ts}`,tmp+rename 落盘;离线时回落复用,无 TTL——`ts` 供模型判新鲜度)
- `agent-runs/<sessionId>/run_*.json`(多 Agent 工作流运行记录:节点状态 / 进度 / 任务池 `taskPool` / 邮箱 `messages`,2s 轮询驱动 UI)
- `usage/YYYY-MM.jsonl`(v1.5 用量台账 append-only:每回合 / 子代理 / 辅助调用一行 `{engine,provider,model,inTok,outTok,cachedInTok,estimated,kind}`)
- `skills/<id>/SKILL.md`(v1.5 用户级技能;项目级在 `<cwd>/.ruyi/skills/`;内置随 `resources/plugins/.../offline-toolkit/skills/` 发)
- `memory/{global,project/<projectKey>}/<id>.md`(v1.5 跨会话工作台记忆:frontmatter + 正文;组 `meta.json` 存明文路径反查)
- `steward/*`(管家自己的持久面:`memory-v1.json` 是「管家记得的关于你」——条目带 `expiresAt`／`scope`;`decisions-v1.ndjson` 是行动流水,每行带依据与撤销指针 `undoRef`;`agreements-v1.json`(3.4)是「说好的事」,3.3 不读也不动它。**降级到 2.7.0 会丢 `expiresAt`／`scope`**,备份步骤见 ADMIN-GUIDE §7.5)
- `scheduler/*`(定时任务:`tasks-v1.json` 即承诺本体、带 `revision`;`fires-v1.ndjson` 即每次执行的回执,带 `occurrenceKey`／`executionGeneration`／`phase`／`outcome`。删任务不删历史回执;崩溃后看见无终态的 `inFlightRunId` 即记 `outcome:'unknown'`,不默认成功也不盲目重发)

可通过环境变量覆盖:

```powershell
$env:RUYI_HOME = "D:\workbench-data"   # 旧变量名 WIN_CLAUDE_WORKBENCH_HOME 仍可读
```
