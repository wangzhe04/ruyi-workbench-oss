# M1 外发清册原型：源码审阅与离线变更门

> **2027-01-01：这份是历史记录，不再跟着代码更新。** 现行的外传清单是 [`docs/architecture/privacy-egress-inventory.md`](../../../docs/architecture/privacy-egress-inventory.md)，由 `node dev-harness/egress-inventory.js` 生成，
> 谁收到、收到什么、什么时候写在 `dev-harness/lib/egress-places.js`，`privacy-egress-inventory.static.e2e.js` 逐字核对。这里的做法把 650 份源码的指纹都记进去，改一个字就要人工重审，2026-12-26 起没有人跟得上
> （1354 条待审）；扫描器也漏过两处真的外发：对话回合的模型请求（读到模板串后错位）和发去识别的录音（写在 `? :` 里）。下面的文字、`manifest.json` 与 `--check` 保留作当时的审阅记录；`--write` 已去掉。

日期：2026-10-21。清点器本身不修改产品源码，不实现完整披露策略，不将任何新通道标成 `protected`。M2/A3 产品发送边界收敛及策略切换修复独立验收，本清册同步记录其调用关系。它给后续 M2 接收方合同提供可比较的源码清单；它不是运行时网络监视器或“全部出口已覆盖”的证明。

## 使用

在仓库根目录使用 Node.js 24，仅用 Node 内建模块，不安装包、不启动应用、不加载 Python/CLI/MCP、不读取用户家目录或凭据、不访问网络：

```powershell
node dev-harness/privacy-m1/egress/inventory.js --check
node --test dev-harness/privacy-m1/egress/inventory.test.js
node dev-harness/privacy-m1/egress/inventory.js --write
```

`--check` 对照手工 `manifest.json`，并逐字检查生成 JSON/Markdown。新增/删除源码、源码原字节 SHA-256变化、新增/删除调用、调用指纹变化、缺少/重复/非法分类、无运行证据却标 `protected` 均失败。`--write` 可以输出含 `reviewErrors` 的待审清册，但**不会更新或补齐手工 manifest，发现未分类时仍退出 1**。只运行不带参数的命令检查 manifest，不改文件。

审阅者须先阅读变更源码、接收方及调用链，再手工改 manifest 中相应 `sources`/`entries` 与分类组。不得批量接纳新指纹后宣称完成审阅。分类组的任何文本修改改变 `manifestFingerprint`，旧生成物的 `--check` 随即失败。manifest、脚本与生成物都可被有写权限者一起更改；本门不是抗恶意篡改系统，也没有把手工分类本身认证为正确。

本门保持独立，未接入默认生产 CI，也不要求每次产品开发冻结全部源码。

## 清点范围与计数

当前快照（2026-11-19 3F 复核后，见文末同名节）：387 份第一方源码/声明配置，948 条**候选**；初版（2026-10-21）为 268 份/660 条，其中包含 133 个已审为本地正则的 `RegExp.exec`、同名 UI 回调、传输能力导入、声明配置和动态边界。这些数字不能当作同等次数的实际外网发送，也不能用命中数推导覆盖率。网络、MCP stdio 输入与 stdout 输出、子进程、文件、浏览器委托、包装函数、动态边界及模块能力分别保留 `category`。

扫描仅遍历仓库 `ruyi-workbench/` 与 `mcp/` 的 `.js/.mjs/.cjs/.py/.ps1/.cmd/.bat/.cs/.html/.sh/.json/.toml/.yaml/.yml`。不遍历工作台运行时用户数据目录，不启动这些程序。`app/server.js` 是 `app/src` 拼接产物，排除以免双算；vendor、node_modules、tests/test、build/build_offline、dist、bin/obj、Python runtime/venv/site-packages、locales 与 package-lock 排除。新文件在允许范围内会出现；新增排除目录内部实现不会出现，修改扫描范围必须另行审阅。符号链接拒绝扫描，不跟随到仓库外。

UI 到本机 `/api`、Kimi 本机桥、toolbox 本机探活在清册中标成 `local-only`；它们的后端 onward 调用有独立条目。`local-only` 只说明这一跳，不代表服务自身不能外发。子进程即使是本机 Python、编辑器、Git 或 Office，也没有因此获得网络隔离证明。

清册采用稳定的 `file#symbol#callee#ordinal` 锚。没有源码行号与生成时间。全文件按原字节计算 SHA-256，注释、换行和空白变化也要求人工重审，以覆盖 Python 缩进、JS ASI 和 PowerShell 行继续等有意义差异；候选调用局部使用词法指纹，普通注释不会制造出口；载荷字符串只进入 SHA-256，输出不包含源码摘录、URL 字面量、正文或认证头。分类合同集中存入 `groups`，每条调用用 group 名引用，避免数百份重复长说明。JSON 为机器比较所需，Markdown 是对应人工审阅视图；两者为同一生成器输出，不是两份独立证据。手工 manifest 保留独立审核基线，是检测分类被删改所需的第三份不同职责文件。

## 四个模型正文发送入口

M2/A3 将四处正文 POST 接线收敛到 `04h-provider-http.js / providerModelPostOnce / fetch` 一个物理发送点。以下四个业务入口仍分别登记为 `wrapper`，不因物理调用从四处变为一处而宣称覆盖提升。物理点和四个包装调用均记 `model-only`，**接收方披露策略尚未补齐**。统一边界在既有 `withPolicy` 内执行 `await beforeModelRequest → JSON.stringify → assertPolicyAvailable → fetch`，策略复核后没有其它 await；已有 active scope 复用，无上下文沿用 `auxiliary`，off 仅绑定策略签名而不建立 scope。此绑定也修复无 scope/off 的请求在 prepare await 期间开启保护后仍可能提交的竞态，因此本片包含行为修复。调用方继续负责头、信号、协议、重试和读体。

| 业务入口（均调用统一 POST） | 生产调用关系及重试边界 | 当前源码证据与边界 |
|---|---|---|
| `04h-provider-http.js / providerPostJsonOnce / providerModelPostOnce` | `05 providerFixCompletion`、`06 providerRawCompletion` 经共用非流式 helper；更上层摘要/纠错/起草消费者依然需要正确 scope | 统一边界先保护完整正文、编码，再 `assertPolicyAvailable`；headers 的服务认证与模型正文分开；不能据此证明任意调用者 scope 正确 |
| `07-autonomy.js / probeProviderCompletion / providerModelPostOnce` | 模型兼容性探测，协议登记表生成 ping 请求体 | 每次正文发送经过统一边界；探测 URL/认证头另属接收方元数据披露 |
| `07-autonomy.js / openAiStreamOnce / providerModelPostOnce` | `12d-turn-send.js / createTurnSender`（`09-workflow.js / runOpenAiTurn` 的一部分）；`08-agent-runs.js / runSubAgentCore` 的普通与重试调用均使用它；内部 `doFetch` 负责重新发送 | `doFetch` 每发均调用统一边界；流式/非流式、工具拒绝等兼容重发要复用此处，不能只检查第一次业务入口 |
| `10-context-governance.js / singleSummaryCall / providerModelPostOnce` | `providerSummaryCallCore`、摘要/压缩和多轮合并路径；受信号/预算约束 | 每次摘要正文在发送前经过统一边界；历史来源投影与 scope 生命周期不由清册静态证明 |

生成清册同时列出上述 helper 的调用点；包装函数是生产关系证据，不能再当作新的物理 HTTP 出口相加。模型清单探测/HEAD、原始音频 POST、实时 PCM、MCP HTTP、Web 工具和机器人不应混进这四个模型业务入口来声称它们都受保护。

## M2-2 工具历史编码收敛审阅

`08-agent-runs.js` 七处与 `09-workflow.js` 十处历史编码改为调用 `10-context-governance.js:encodeModelToolResult`。完整结果对象原样传给 `modelToolResult`，其映射持久化完成后才 JSON 序列化并调用原 `truncateToolResult`；来源证明、已执行结果扣留回执、错误传播及各调用方事件/历史配对职责保留。未新增实际外发点，本片不补接收方授权，原 `model-only` / `unknown` 分类不变。依赖图仍为621条边、一个强连通分量。此次按已读差异更新三份产品源及构建manifest/module-contracts指纹；测试证据由本批独立记录提供，不把源码收敛写成完整隐私验收。

## M2-3 受限本地原值使用审阅

`prepareExecution` 在释放引用原值前使用宿主确定的本地文件/当前会话字段适配器，注册和工具tier不再授予通用还原。参数/代理归一、权限编辑、等待后的派发及真实文件I/O保留宿主绑定并重验；UNC、映射网络盘、未知介质或链接落点不继承本地授权。未适配脚本、HTTP和MCP收到引用时拒绝恢复；普通不含引用的调用及off语义不因此变成已隔离。该批完成时搜索/HTTP/机器人/独立MCP的完整接收方合同仍待后续批次；后续用户已收窄公开联网范围，见下节裁决。原model-only/unknown/bypassed分类不作通道级升级。

新增六个词法候选逐项审阅：`03/privacyInspectionSegment/run`为短命AsyncLocalStorage检查段，记non-egress；`03a/withExecution/run`为AsyncLocalStorage本地回调，记non-egress；`03b/start/exec`为回复正则，记non-egress；`03b/start/spawn`和`03b/pump/write`为固定DriveInfo本地子进程及仅盘符根字母的stdin，单列privacy-drive-probe/local-only。新增`03b/<transport-import>`为局部node:child_process能力导入，沿用capability/unknown，不用固定调用点推导builtin内部普遍安全。探针仅提供受限介质判据，不是OS隔离；脚本无派生子进程，生命周期只处理仍存活的ChildProcess对象。主/子批准备、DriveType准入及根检查有界；检查缓存只在单次检查段内复用，实际I/O前重新读取实际目标和原词法接收方的介质/链接拓扑并复核权限、策略和引用。原子临时件和移动中间件仅有受限本地清理/恢复路径。这是明确适配器的宿主合同，并非所有文件系统元数据调用都加了新hook，更不是系统强制隔离或抵御同账户恶意程序的证明。最终依赖图为88模块/625边/0重复provides/1强连通分量；顶层冻结循环误识别和broker反向依赖导致的初始图失败由本批证据保留，不放宽政策。最终源码100文件合成搜索单次观察约1.35秒，对照无引用约196毫秒（非统计基准，不含真实DPAPI），剩余成本已记录，不能用盘符探针热查询约0.3毫秒代替整条工具成本。详细产品证据由本批记录承载，不用词法候选数量推导覆盖率。

## 公开联网范围裁决（2026-10-21，M2-3之后）

用户决定普通公开搜索、网页抓取和下载不新增内容脱敏；M2-4只核验公开调用正常通过，以及M2-3现有本地私密代号不自动还原到query/URL/body的轻量边界。M2-5通用HTTP脱敏/披露适配取消，移出发布阻塞项。SSRF、DNS固定、重定向、代理、权限及认证清理等原检查继续保留；机器人、导出、MCP、媒体等范围不变。未实现的完整HTTP保护不因范围调整变成已完成，清册原`bypassed/unknown/model-only`分类及历史证据不作升级；这里只更新后续任务要求。详见86/92。

### 2026-10-21 M2-6a 受管机器人回发

`13w` 的受管 worker 现在在 token 返回后、现有 state 写链内重新核对权威执行结果、attempt、平台/租户/机器人/群或私聊及凭据修订。`03a` 以私有 receipt 绑定策略、完整来源和投影；完整回复先保护，再沿用原平台裁剪。`13x` 在 JSON 字节准备好后、实际 `transport.request` 前同步检查取消、身份与 receipt，不在两者之间 await。超长/容量不足保留业务完成事实，只失败投递；已派发的不确定结果仍为 unknown，不重放业务。OFF 不初始化扫描或映射加密，保留原正文与裁剪。

本批104项真实生成物/权威收发箱/本机官方协议接收端断言连续两遍通过；是 synthetic 凭据与本地传输证据，不是真 QQ/飞书账号验收。物理 `13x:post` 同时承载 token 和消息，裸适配器调用也仍可不带宿主 prepare，因此保留 bots/capability 原分类，不据受管消息子路径升级整个通道；导出与 MCP 仍按后续批次验收。指纹更新经独立逐项审阅，详见本批证据与92交接。

### 2026-10-21 M2-6b1 文本副本出口

会话MD/JSON/HTML、raw NDJSON、记忆JSON改用 `13ab:PrivacyTextExports` 与前端 `privacy-export.js` 的共同准备/校验/Blob下载路径。保护开启时默认投影；OFF沿用既有显示副本，明确单次明文不记录为全局偏好。文件名、title、JSON key/元数据同查；raw来源仅用于扫描，不构成还原授权。记忆逐完整条目按历史来源处理再做全局投影，旧GET保留原gate，经无参数固定记忆能力接同一策略；失败不回原文。映射持久化身份、LRU dirty约束、会话writeSeq、记忆writer epoch与配置代际均在最终提交复验。

本片55项真实API/Edge下载断言最终连续两遍，校验实际文件bytes/filename且默认一点击零弹窗，包括管家设置按钮实际惰性载入下载器。9处旧词法候选收敛成新helper三处候选，另有惰性模块载入一处保守dynamic/unknown；新增`text-export`组保持保守`bypassed`并注明已验子范围，`href`仍为browser-dom/unknown。这不是整体导出保护率或9份完整实现被删除的证明。Mermaid源码/SVG/PNG及其他导出仍按M2-6b2处理，不升级旧export组。浏览器最终校验响应到OS下载之间不是跨进程原子；已下载副本不可撤回。票据仅有界内存、无新秘密库，详见[本批证据](../../../docs/optimization-plan/evidence/privacy-m2-text-export.json)及92。

## 外发链路的重要缺口

| 通道 | 真实边界/生产关系 | 当前事实与 M2 后续要求 |
|---|---|---|
| Web 搜索/抓取/下载/任意 HTTP | `builtinSearch/webSearchViaBackend/deepseekWebRequest/httpRequest/httpGetGuarded` 经 `openHttpRequest`；代理有 CONNECT 与 TLS，DNS 本身也披露目标 | 现有 SSRF、权限、认证清理不等于接收方隐私合同。本批对带引用的未适配输入拒绝还原；普通query/body/header仍无完整接收方策略，通道级保留 `bypassed`；用户已取消通用HTTP适配，后续仅以M2-4核验公开调用直通和私密引用不自动还原，不再把完整适配作为发布门 |
| 受管 MCP | `McpStdioClient.start/_rpc/_notify/_onLine` 与 `McpHttpClient._request/_openSseStream`；HTTP/SSE 的 `lib`、`transport` 别名仍被 `.request` 候选发现 | `model-only` 是宿主模型侧结果投影的有界声明；本批未适配服务的引用参数拒绝恢复；本地 stdio 内部再联网、远程工具/资源/错误、独立消费者的连接级 scope 仍需单独实现/验收 |
| 独立工作台 MCP consumer | `13-http-router.js/startMcp` 只分派给两个 stdio relay,各自的 `output -> process.stdout.write`:`13af InternalMcpRelay.startRelay`(默认内部 MCP)、`13ac McpConsumers` relay(3.1 已删进程内 `sendMcp/sendMcpNotification`)；工具文本/图片、resources、error、progress 均是输出数据 | 专属 `workbench-mcp-output` 合同，记 `unknown`；不同于受管 MCP 客户端和独立 ACC 服务器。工具/资源列表在保护开启时隐藏，工具结果、资源读取和 catch 错误各有条件拒绝检查，但两处 stdout serializer 没有统一的连接级身份/scope/最终披露合同。进度 timer 直接发 progress token/通知，初始化/协议返回与错误行为也不能从工具结果检查推导已覆盖 |
| CLI 与任意子进程 | Claude 主/子任务，Kimi bridge/ACP/terminal，通用 shell、Git、媒体 helper、桌面/脚本启动器 | 现有开启保护时拒绝不支持 CLI，不是已经交付托管保护模式；关闭保护时的 hooks/MCP/plugins/遥测/子进程/缓存出口未知。清册记 `unknown`；无 OS 网络隔离证明 |
| ACC Python | `fetch -> _fetch_once -> opener.open -> _PinnedHTTP(S)Connection -> _pinned_connect`，两处 DNS，browser CDP/launch/goto/evaluate，shell/application/startfile、Office/file save | 固定 IP 与重定向 SSRF 检查不是正文脱敏；独立 ACC MCP consumer 收到原始工具结果/截图的边界未知。不能把“本地 stdio”当成可信不联网计算 |
| QQ/飞书 | delivery `post` 与 discovery `request/probe`，真实 HTTPS 请求与认证 token | 幂等、身份和回执约束已有；回复正文/接收群体没有共同的接收方投影合同，`bypassed`。发现/认证请求与业务回复复用底层 HTTP，不表示数据类别相同 |
| 外部文件与媒体 | 浏览器事件日志/会话/记忆/图表导出；后端/Python/Office 的 file save/copy/write；音频 multipart/JSON 和实时 PCM | 明文导出为 `bypassed`；凭据恢复包单列，不能代表完整工作数据保护；通用文件目标可能是可移动盘/网络共享，静态记 `unknown`。音频增加提交点检查并修复迟到配置发布，但没有接收方合同或本地 ASR，仍为 `unknown` |
| 浏览器加载与导航 | `.src/.href/.innerHTML/.srcdoc/setAttribute`、Markdown 渲染、HTML iframe、桌面 WebView 和外部浏览器 | 词法候选不等于能绕过 CSP。`index.html` 的 `img-src self/data/blob`、`connect-src self` 阻止普通远程图片/脚本 fetch；sanitizeNode 单独允许 http(s) src/href 不足以判断实际请求。用户点击外链、外部浏览器与动态页面的终点仍须审阅，记 `unknown` |

入口还涉及 `external-bot-gateway.js`，它是向已约束本机上游转发 webhook 的**入站中继**，没有被错标为机器人对外回复。桌面 `Process.Start`、安装/更新 PowerShell/batch 和打包下载命令保留为委托进程或动态命令；构建期依赖下载与用户聊天外发是不同目的。

音频事实复核：首版记录了 `transcribeAudioViaProvider` 在 toolbox/配置等待后的 TOCTOU，及迟到 `readConfig` 重新发布旧 off 策略的问题。后续修复在转写及非 DELETE PCM 的 `fetch` 前增加无 await 的当前策略检查，并以配置 generation 阻止旧读与其迁移回写覆盖新提交。真实生成服务器函数和本机接收端回归证明三档切换、迟到 hydration、失败及 DELETE 清理行为，见 `privacy-audio-send-boundary.e2e.js` 和 `unit/privacy-config-publication.test.js`。DELETE 仅保留无正文会话清理；已经提交的请求不能声称撤回。本清册仍不将该通道标为完整 protected：接收方合同、本地转写及原媒体处理尚未实现，详情见 [89 号记录](../../../docs/optimization-plan/89-audio-and-cli-isolation-followup.md)。

## 词法扫描能力和限制

实现先分词、忽略普通注释/字符串伪调用，匹配括号以定位调用及函数符号；用多族调用名称、模块能力、简单赋值/解构/别名链、Python 重命名函数 import、计算调用、动态 import/eval/Function、模板内疑似代码、DOM 资源赋值、非 JS 启动命令相互补充。ESM 重命名或更复杂绑定未完全解析时，模块能力或 first-class transport reference 保留 unknown。

这不是 AST/跨语言解析器，没有控制流、作用域、污点传播、可达性或全调用图证明。简单别名是有上限且作用域不敏感的固定点；同名方法会误报；匿名 arrow/对象 handler 可能落在 `<module>`，需要按调用锚和 manifest 合同阅读源码。模板嵌套、正则歧义、Python raw/f-string、PowerShell here-string/特殊注释、C#/COM 反射、动态模块、环境驱动 URL、native/DLL/第三方库、传入回调、CSS/HTML 自动资源和子进程内部行为均不能宣称静态完整覆盖。

全源码原字节 SHA-256只使允许范围内的未知实现变化触发人工重审；**它不能发现原本漏掉的出口，不能使未识别语法变成已理解，更不能替代 OS 隔离或网络实际字节验收**。二进制依赖与被排除 runtime/vendor 的内部外发必须在独立进程隔离和运行证据阶段补齐。没有从真实网络请求获得本轮证据，也没有读取密钥来“验证认证”。

## 行为测试证据

`inventory.test.js` 在临时目录创建并修改合成源码，不执行夹具代码。当前 14 项 Node test 通过，覆盖：新增 fetch/WebSocket/赋值别名链/解构重命名；计算调用、fetch.bind、动态 import 与模板疑似代码进入 unknown；ESM 别名保留模块能力；Python urllib opener/DNS/subprocess/重命名函数；独立工作台 MCP 两处 stdout serializer 与文本/图片/资源/错误/进度包装调用新增时拒绝未分类，仓库专属合同与受管 MCP/ACC 分开，转写音频保持 unknown/TOCTOU；端点改体/删除/分类删除及非法字段；未知调用形状触发源码重审；新增声明 MCP；生成 server/vendor/包内重复件不重复计数；同字节确定输出及无敏感字面量，注释不制造出口但触发复核，Python 缩进/JS return 换行/PowerShell 行继续变化触发复核；分类合同变化使生成指纹变化、拒绝重复分类和无运行证据的 protected；新增模型 POST wrapper、四个业务入口与唯一物理 fetch 分开记账，新增 wrapper 调用拒绝未分类；仓库四个入口与单发送点及当前 manifest 新鲜度。

M2/A3 产品独立验收：`node dev-harness/privacy-model-send-boundary.e2e.js` 16 项 ALL PASS。真实 PrivacyGateway 与本机接收端覆盖三线协议各四入口、off 原字节且不建 scope/worker/映射密封、无 scope 的 off→三档开启及 on→off/规则切换阻断、无上下文 auxiliary、已有 scope 对象与代号复用、JSON 编码时策略切换、持久化失败、取消，以及兼容重发每次保护和切换后阻止第二次发送。这是该发送边界的证据，不提升搜索、机器人或独立 MCP 的状态。

这些测试证明的是清点器和审阅门的行为，不是被清点产品的隐私性能或真实出口封锁。产品全量 E2E、真实 provider/CLI/MCP/机器人、网络抓包均不在此原型测试结论内。

## 2026-10-23 本轮变更卡文件操作合并的限定源码审阅

本次独立阅读 `public/app.js`、`public/js/session-experience.js`、`public/js/chat-static-renderer.js`、`public/js/chat-stream-runtime.js` 的变更及共同卡片工厂调用关系。产物与 journal 文件按路径合并为一行；journal 保留操作及撤销依据，artifact-only 不获得撤销权限。打开/定位仍调用既有同源 `/api/file/reveal`，撤销仍调用既有同源 `/api/checkpoints/rollback`；卡片所属 sessionId 贯穿确认后的撤销、异步完成后的状态更新及恢复删除后的文件按钮。路径、文件名与操作标签通过文本节点或 DOM 属性设置，没有新增 HTML 执行入口。静态与 live 调用均移除第二条产物 chip，不新增实际外发点或接收方授权。

上述四份源码的候选数依次为 6、12、5、4；与现有手工条目逐项对照，新增、删除及局部调用指纹变化均为 0。仅手工更新这四个 `sources` 原字节指纹；`entries`、分类组及其他源码指纹保持原状。该限定范围的校验为 0 errors，不能据此宣称全局清册通过：其余既存源码 stale、未分类及变更边界仍保留，未刷新生成 JSON/Markdown。源码复现验证路径斜杠合并及跨会话异步绑定；真实 browser 回归由本批独立记录承载，不以清点器代替产品验收，也不提升原 local-only/unknown 分类。

## 2026-10-23 迁移与定时任务存储的限定增量审阅

本片审阅迁移六模块和调度两模块的增量。技能来源记录从迁移 stage 的直接 `writeFile` 改由 `writeSkillImportRecord` 经既有 WorkDataStore/atomic writer 写同一份本地受管记录，移除对应旧候选；`migrationBackup.copyFile` 只增加 `COPYFILE_EXCL`，仍是外部配置相邻的备份文件，保留 `file-boundary` 分类。其余候选新增、删除及局部调用指纹变化均为零；调度器未新增接收方或网络出口。

仅接受此前指纹有效且本片独审过的13u/13s/13t源码，以及上述一个删除和一个备份调用指纹变更。05/09/12/13/13l在本片前已有未审指纹，继续保留，不借本片清零旧债。最终扫描280份源码/配置、688条候选，`--write --check`仍有76项历史审阅错误，退出1；本片增量已核对，但全局清册未闭合，不能当作完整安全验收。生成视图保留这些错误；实际DPAPI及回归证据见 `docs/optimization-plan/evidence/privacy-migration-scheduler-storage.json`。

本片全单测追加发现旧备份退役的完整文件戳碰撞风险。02最小修复复用现有存储读取/认证与本地stat/unlink，无候选新增、删除或调用指纹变化；重建后的manifest配置候选指纹随行区间改变。02及生成manifest既有未审错误均保留，76项错误ID集合不变，不接受旧文件的全量指纹。

## 2026-10-24 辅助日志与调度触发的限定增量审阅

独立全源阅读新增01s及此前指纹有效的13ab/13g/13s：新增边界为宿主指定的内部日志/stage文件句柄、原子归档和本地准入回调，没有新socket、子进程或stdio接收方。只接受这四份源指纹；删除06中已移到共享二进制归档适配器的一个旧gzip writeFile候选，不接受06的既存stale源指纹。分类组保持原状，没有升级protected。

扫描器没有枚举FileHandle.write、open、appendFile等调用；四份源的零词法候选不能当作零边界。文件系统路径由本地owner确定，不构成OS或网络盘隔离。完整扫描为281源、687候选，限定增量处理后仍有与基线完全相同的76个错误ID，生成视图明确保留，检查退出1。实际DPAPI、源码故障与回归各自证据见 `docs/optimization-plan/evidence/privacy-aux-journals-and-fires.json`；不据此声称全局清册已通过。

## 2026-10-24 内部 MCP 单写入与活动根选择的限定增量审阅

本批新增 01z/13ae/13af。默认 MCP stdio 进程只转发至固定 `127.0.0.1` 与专用路由，携带按实际主回合或节点尝试签发的能力；serve 在正文读取、嵌套工具调用和结果发回时校验当前执行 owner。13ae 提取原有业务服务，不经回环 HTTP 调用自己；13af 的 `Hooks.run` 是本地回调，尚未接入整机迁移排空，因此不据此宣称所有 writer 已被屏障覆盖。独立 consumer 与只读记忆连接继续使用各自认证与工具表。

新增四个词法候选分别登记固定 execution-capability 回环请求、本地 callback、HTTP 模块能力及 stdio 输出。回环为 local-only；stdio 继续使用原 `workbench-mcp-output` unknown 合同，不把子进程后续外发当作受保护。移除旧 startMcp 十个输出 wrapper 调用后，对应行为在新的 serve dispatch/stdio encoder 中继续存在，并非十个完整外发面消失。01z/13ae 零词法候选也不是零文件边界；活动根与 manifest 模式权威的校验由独立测试承担。

只接受此前源指纹有效的 04-permission-runtime、05c-kimi-search-policy、13ac-mcp-consumer、14-main，以及上述三个新模块；其余旧 stale 源和两个生成配置的旧 changed-boundary 债务保留。扫描为289源、695候选；76个历史错误ID集合逐项完全相同，检查仍退出1。该增量不构成全局隐私、OS 隔离、完整迁移/恢复或所有调用方行为认证；本批精确测试及初次失败记录随集成证据单独保存。

测试工具 fake-claude 仅在原本受测试旗控制的环境捕获数组加入两个 execution-capability 字段，用于断言其没有进入 Claude 父环境；原有三个本地文件写与 stdout 候选指纹逐项未变。该额外测试源码指纹单独接受，不把捕获脚本当生产外发保护。

真实 CLI 组合回归另外发现 .cmd 的动态提示换行截断后续参数；01d仅在原batch动态文本参数清理处折叠真实CR/LF，JSON转义与native参数保持原字节，实际Windows argv/sentinel及原source负控已独审。13af与12恢复内部CLI资源请求的原typed拒绝，在直调、嵌套proxy及已有provider ALS时均先拒绝，目录继续隐藏；新增本地helper未增加词法边界。仅接受此前有效01d及已新审13af的最终指纹，12旧stale债继续保留。289/695与76错误ID集合不变。

## 2026-10-24 完整普通快照、原对象表示转换、维护排空与设置入口的限定增量审阅

本批新增01aa/01ab/13ag/13ah和work-data-settings.js，按源码与调用定义复核。01aa是拥有字节缓冲的全树census/rehash，不是全部NTFS元数据备份；01ab认证已映射carrier和直接DPAPI旁车，输出普通文件恢复包并仅向全新、独占目标写入。未知control/未提交staging与原对象capsule仍事前拒绝，特殊portable adapter尚未完成。固定DPAPI助手是既有LocalSecretCrypto边界；01ab新增writeFile为FileHandle向目标路径写入，仍按file-boundary unknown登记，不能证明网络盘或可移动盘隔离。01aa的open/read等未被词法扫描器枚举；零候选不等于零文件边界。

13u V3把同卷原技能备份objects移至稳定control，以受认证archive/intent和每generation binding转换plain/sealed表示，保留原对象并支持取消和真实业务undo。新增词法exec只解析carrier keyId；新增run是migrationSerial维护准入回调。既有PowerShell broker的spawn/stdio/environment/C#嵌入实现仍属process unknown/capability，分类与指纹未变；本批更新13u源指纹不会把原环境继承、外部child能力或同账户访问声称为安全隔离，也不暗示跨机保原ID或capsule portable已完成。

quiesce、wake与普通HTTP guard新增run候选逐一核到WorkDataMaintenanceHooks、AsyncLocalStorage或原PrivacyGateway/文件ceiling回调。它们是本地callback候选，没有新增直接网络发送；callback内部既有provider/MCP/bot等外发仍保原分类，不因此变成受保护。runSessionTurn与consumer同名run的序号变化已逐项对照，未把旧回调误当消失。13af继续使用实际执行owner的Hooks.run，13ad新增精确owner的有限请求root；原传输、token和工具白名单未放宽。13e私有writeChain、persist/verify与13i/13s新wake路由均保排空；已有carry/adopted继续，未将新业务动作重放。

13ah仅接management token下setup job/status/cancel，真实冷worker/持久receipt/上传下载需由宿主绑定。status中的download词法候选只是typeof worker.download能力布尔值，非下载动作，登记local-callback non-egress。其余新增exec全为本地RegExp；维护run是本地回调。UI的新设置调用只用net.js的same-origin api固定work-data/pick-folder路径；密码只在单次POST中发送并立即清字段，未写storage/clipboard/download。未绑定上传下载为typed unavailable，没有新远端地址或伪完成。词法扫描器未识别该imported api别名；新UI零候选不代表没有传送边界。

13y仅将既有直接DPAPI owner包成固定file/root工厂供快照调用；实际child/stdio/credential字段合同不变。仅接受此前有效的13ac/13ae/13af/13s/13u/13y和五个新源，共11源指纹。01/02/06/09/10/13ad/13e/13i/13q/13w、旧UI和生成配置等历史stale源指纹均不刷新。新增40项分类、修改3项已复核callback指纹，分类组完全不改，未新增protected声明。

完整扫描为294源、735候选；历史76个reviewError ID集合逐项完全相同，清册仍应退出1。该补丁是限定源分类记录，不是全局隐私认证、OS隔离或完整启用/跨机恢复完成证明。源码与既有调用边界的单独验证、V3原生首次夹具OFF ensure误用和修后实际5group等证据由本批checkpoint保留；本清册审阅自身未运行native/direct E2E或修改live。

发布清单后续仅在build-overlay的静态PAYLOAD_FILES中补登记已独审work-data-settings.js。该工具此前源指纹有效，本次另接受这一行源指纹；原四个copy/child/import候选逐项原样，历史76错误ID集合仍精确相同。上述11源/43边界的有限delta未改，另加此工具源为12个接受源。read-frontend-css只是dev-harness兼容CSS载荷散列，不在生产外发扫描范围，未据此刷新任何历史债。

## 2026-10-24 冷维护、完成回执与特殊备份第一层的限定增量审阅

本片逐项核对普通迁移宿主、固定完成回执、冷 worker/control/HTTP/runtime/disposable owner，以及密码恢复包的特殊备份旁车。01ad 的四个 run 是私有串行准入；两个 computed call 只在固定 transform/transformRetained、verify/verifyRetained 中选择本地文件 codec，按 file-boundary unknown 登记；classify 和 13u collectPortable 的三个 exec 均为 RegExp。01ab 的两个 run 延续原本本地准入，仅更新已复核调用指纹。01ad/01ae/13aj/13ak/13u 新 writeFile 是已选目标或独占 stage 的 FileHandle 写入，保留 file-boundary unknown；扫描器没有完整枚举 open、rename、unlink、rm、文件句柄和 C# 内嵌实现，零词法候选不能代替文件系统或原生操作审查。

01w invokeFlush 新 spawn 是固定 Windows PowerShell/.NET 目录刷新助手；13ai spawnCold 是宿主给定的自身维护/后继进程，start 的同名 spawn 是宿主工厂；13ak 的 run wrapper 委托既有 LocalSecretCrypto。上述进程候选均保留 process unknown，新增 import 保留 capability unknown，没有借 stdin-only、继承 Job 或本机 DPAPI 提升为外发保护。01j 的停止流程新增真实 close 等待和永久 helper uncertainty；原 spawn/import 调用指纹未变，其历史 source-unreviewed 债仍保留。14-main 的 run 是固定两种内部角色的本地入口分派，真正进程边界仍单独登记。

13al 的 download 词法候选是 `capabilities.download:false`，没有下载动作；它仅在已取得源根 OS 所有权后绑定原 loopback 地址/端口，提供只读状态，不开放普通业务、上传、导出下载或文件访问。密码包的新 typed auxiliary 绑定全量特殊路径、保留代和原始字节，已支持空 store 与终态 history 的新对象身份恢复；原生 original capsules 和未完成控制仍明确拒绝。历史完成回执的快照 decode 不访问源机器外部备份路径，也不赋予活动根权威。真实原生测试已覆盖空 store 的启用、导出、反向关闭、再次导出和独立冷 Node 验证，不能外推全部原对象 portable 或生产 Desktop/UI 接管。

仅接受14份此前有效或本片新建的源码指纹，逐项新增21个分类、更新2个已存在本地回调指纹，所有分类组原样，无新增 protected 声明。00-boot、01j、13-http-router、生成 manifest/module-contracts 和其他旧 stale 源继续保留历史债。最终扫描302源、756候选，76个历史 reviewError ID 集合逐项完全相同；`--write --check` 应退出1。固定源、测试、初次原生导出接线失败和辅助进程生命周期首败分别由本批集成证据记录，不以清册代替功能、同账户隔离或全局隐私验收。

### 原生broker生命周期复核（2026-10-24）

独审确认并修复旧13u辅助进程生命周期后，仅再次核对13u/13ak/13am/14四源指纹；唯一词法边界变更是migrationCapsuleBroker的stdin write，仍向固定本地PowerShell/C#辅助进程发送JSON命令，分类process不变。新增同步写失败处理、actual close、有界未知状态及持锁/交接/CLI退出约束，不新增接收方或protected声明。302源/756候选与原76错误ID集合精确相同，check仍预期exit1。此前14源、21新边界及2个callback记录保留；此处额外记录1处既有stdio边界指纹复核，不全局刷新历史未审指纹。

## 2026-11-19 151 阶段 3 存量漂移复核（3F，全量刷新）

**起点。** 提交版生成物停在 310 源/768 候选/102 项 reviewError，手工 manifest 停在 297 源/738 条。以基线 `04b31495` 加 3F 第一刀（只改 `13ap-session-fulltext-index.js` 的 state 写盘）为对象现算：387 源、934 候选、459 项 reviewError，即 201 项 source-unreviewed、212 项 unclassified、30 项 changed-boundary、16 项 stale-classification，另有 1 项 generated-inventory-stale。151 号文表中的 385/937/437 来自更早的一次现算，口径相同。

**方法与范围。**（1）242 个新增或变更的候选逐条读调用点、所在函数和接收方，按本文件已有分组口径归类，不新增 `protected`。（2）16 条 stale 逐条核对去向。（3）111 份指纹变化的源，逐份在 git 历史里找到与 manifest 指纹逐字节相同的那一版 blob 作对照基（110 份找到；`public/js/steward-board.js` 没有匹配 blob，以 `0aa09851` 为基，新增 12 行，不含 I/O）。对全部新增行按 I/O 和传输 API 做关键字分诊，包括扫描器不枚举的 `open`/`appendFile`/`rename`/`process.env`/`CreateProcess`，命中行逐条读过。（4）90 份新源逐个按候选审阅，新 UI/后端源里的 URL 字面量全部排查过：除回环地址外只有 `ruyi.invalid` 这种 URL 解析基，没有真实远端。**限定：**变更源的新增行合计约 3 万行，其中生成物 `module-contracts.json`/`manifest.json` 约 1.76 万行，没有逐行通读，所以本次刷新所有源指纹不构成全行认证。按本文件的规则，下一次出现指纹漂移照常要人工重审。

**结论（242 条）。** non-egress 88 条：本地 RegExp 26 条，AsyncLocalStorage、私有串行链、PrivacyGateway.run、维护准入、onnx `session.run`、C# `Thread.Start` 及本地语义策略 `evaluate` 等本地回调 62 条。local-only 26 条，model-only 8 条，unknown 119 条，bypassed 1 条。changed-boundary 的 30 条全部保持原组：
- `04h providerModelPostOnce` 的 fetch 仍在 `withPolicy` 内依次 `await beforeModelRequest`、编码、`assertPolicyAvailable`、`policyGuard`、媒体与派发围栏、`assertRequest`，之后直接 fetch，中间没有 await。
- `07 openAiStreamOnce` 新增的 400 兼容重打递归回到同一个 `doFetch`→`providerModelPostOnce`，单独登记为 `model`。
- `net.js apiRaw` 只增加私有 `noTokenReplay` 选项。
- `05b kimiHttp` 仍只访问固定 `127.0.0.1`。
- `12 workbenchMemoryReadLoopback` 的目标与令牌来源都没有变。

新增 8 个分类组（记忆 CLI 的两个已随中继在 3.3 删除，下面是其余 6 个）：
- `desktop-lifetime-ipc`（local-only，13 条）：13ax 桌面宿主命名管道，13-http-router/14-main 的 `DesktopLifetimeHooks.connect` 也在其中。
- `semantic-runtime-child`（unknown，7 条）：语义运行时 worker 与常驻代理的 stdin，携带查询与文档原文。worker 在 import 之前替换 fetch、http(s)、net/tls 的 connect，并设 `allowRemoteModels=false`；启动环境走白名单，并设 `HF_HUB_OFFLINE`/`TRANSFORMERS_OFFLINE`。这只是进程内的尽力隔离，不是 OS 隔离。
- `semantic-resident-control`（local-only，6 条）：常驻代理的停止控制管道。
- `semantic-model-download`（bypassed）：`semantic-runtime/install.cjs` 是开发与打包期的 CLI，向 huggingface.co 拉取钉住的模型文件，同时有 npm ci 子进程。请求不含用户数据，server.js 不调用它，package-offline 拒绝运行时下载。
- `work-data-package-download`（unknown）与 `work-data-package-blob`（local-only）：设置页显式保存工作数据恢复包。

`<browser-download>` 有两个误报：变量名 `download` 与能力布尔 `download:true`，均登记为 local-callback。

**stale 的去向（16 条）。**
- `02 journalRecordManyUnlocked`/`journalRollback` 的 writeFile 并入新的 `journalRollbackContents` writeFile，其余写入改走存储写器。
- `02 saveSession copyFile#3` 移到 `ensureSessionV1Backup`。
- `08 runSubAgentCoreBody openAiStreamOnce#2` 合并为唯一的 `callModel`。
- `10 writeHistorySnapshot` 改经 `journalGzipStore().write`，WorkDataStore 一族未被词法枚举。
- `13aj write` 改为 `publishIntent`。
- `13u representationSnapshot` 删除了那一个 exec。
- `install.py _python_ok` 改名为 `_python_probe`。
- `RuyiDesktop.cs` 8 条：词法失步造成的错位，见下面「清点器修复」。

**清点器修复（同批，只改 dev-harness 工具，不改产品代码）。**
1. **C# 逐字字符串导致词法失步，已修。** `RuyiDesktop.cs` 第 44 行有逐字字符串 `@"\"` 与 `@"\\"`。修前 `lex()` 把反斜杠当转义，此后字符串配对错位，多段源码被吞进伪字符串 token，`OnControllerReady` 的 `NavigateToString`、`MaybeNavigate`/`OnWebMessage` 的 `webView.Navigate`、`TryLaunchSystemUri` 的 `Process.Start` 因此从清册消失。现在对 `.cs` 按 C# 规则处理 `@"…"`、`$@"…"`、`@$"…"`：没有反斜杠转义，`""` 表示引号；字符字面量沿用原有转义处理；`.cs` 中不再把 `/` 当正则起点。重扫后这些调用都作为机器候选出现并已登记：两处 `Navigate` 与 `NavigateToString` 为 unknown，`TryLaunchSystemUri#Start` 为 process，同行 launcher-command 为 dynamic，`Start#Start`（委托 DesktopLifetimeHost 起服务）为 process，第 236/237 行 COM 接口里的 `Navigate`/`NavigateToString` 方法声明登记为 local-callback。修前错位产生的 3 条 `ResolveExplicitRoot` 伪锚已删除。原来的 `Kill#Start`/`Start#Start` 启动调用在 5d6ae8b16 已迁到 `DesktopLifetimeHost.cs`。单元锁：`inventory.test.js` 的「C# verbatim strings…」用例，在修前词法器上为红。
2. **P/Invoke 起进程，已纳入枚举。** `.cs` 中的 `CreateProcess[AsUser|WithLogon|WithToken][A|W]`，extern 声明与每次调用都登记为 process 候选，并带 uncertainty。`desktop/DesktopLifetimeHost.cs` 的声明和 `Start` 调用（node serve，继承句柄、挂起后入 Job 再恢复），以及三份 `semantic-runtime/resident-proxy-host*.cs` 的声明和 `Spawn` 调用，共 8 条，都归 process unknown。
3. `inventory.test.js` 的「repository review retains one physical model POST…」原来要求 13-http-router 仍有 `sendMcp`/`sendMcpNotification` 两个 stdout 候选。这个进程内 server 在 3.1 已经删除，断言改为：13-http-router 没有 stdio-output 候选，13af `startRelay#write` 是唯一的独立 workbench MCP stdout 候选，并属于 `workbench-mcp-output` 组。

**复核结论。** 没有发现「本应经过隐私网关却直连外发」的产品路径。直接外网发送只有开发期的 `install.cjs`（不含用户数据），以及已有的 web/bots/provider-metadata 等原分类。

**结果。** 387 源、948 候选，`--check` 0 errors、退出 0；`inventory.test.js` 16/16 通过。全部 948 条的分布：unknown 513、non-egress 315、local-only 62、bypassed 35、model-only 23。这是源码清点刷新，不是运行时隐私认证、OS 隔离或全部出口已覆盖的证明。并行批次合入后，凡改到扫描范围内源码的提交，都会使本清册重新出现 source-unreviewed/changed-boundary，需要在合入后按本节方法增量复核。

## 2026-12-22 HyperLink 拆成 core 与模块后的复核

**范围。** 只复核 HyperLink 一族：`04ja`–`04jg`、`04ju` `04jw` `04jx` `04jz` 的 `*-hyperlink-*`，`04j*-motion-*`，`04k-hyperlink.js`，`04ka`–`04kc`，以及 `04f-toolbox-services.js`。拆分前 `04k` 的指纹已经和清册不一致，其余多数源码也从 2026-11-19 起没有重新审阅，`--check` 仍不通过。本节不声称那些文件已复核，生成的清册文档也没有重写。

**逐条结论（新增或变化 54 条，消失 9 条）。**
- `exec` 12 条都是正则：扩展名、引用、轨道文件名、标签文件名、字幕时间、排队文字、`mcp__<服务器>__<工具>`。没有起进程。归 `regex`。
- `lookup` 与动作集里的局部函数 `audition` 都是本进程内的账本查询或闭包，不是 DNS，也不是起进程。归 `local-callback`。
- `save` 与 `writeFile` 写的是数据目录里的回执、标签、计划票据和一份 `.corrupt` 副本。归 `file-boundary`，与拆分前相同。
- 动态调用 6 条。`04k#call` 按工具名取模块的包装函数，它会再去调用组件，下游由组件决定，归 `dynamic`（unknown）。其余 5 条取的是源码里写死的表：说明书、面板动作、只读草稿、上限文字，归 `local-callback`。
- 消失的 9 条都是搬走：依赖图与引用解析到 `04jf`，登记字幕到 `04kc`，写 `.corrupt` 到 `04jc`。

**这次真正变化的数据流。**
- `/api/hyperlink/preview` 原来只给动作审片，现在也给声音、图片、视频和动作的查看文件。仍然只在本机、要令牌，只认引用和摘要，交出前重新核对字节。
- `hyperlink action=file` 与时间轴的图层会带文件的本机完整路径。它是工具结果，会随对话发给用户选的模型服务商，与 `file_read` 返回路径的情况相同。回执里仍不存本机完整路径和用户文件的名字。
- 带声明的组件可以把文件标题（最多 80 字）、失败原因和未通过检查的原因（各最多 300 字）写进回执。这是新增的明文内容，由组件决定写什么，会出现在面板和 `hyperlink` 的工具结果里。内置模块不写这几项。
- Claude Code、Kimi Code 会话的作业现在会写回执。内容与原来的回执一样。
- 隐私模式、工作数据加密和 `RUYI_HYPERLINK=0` 时，以上全部停用，判断条件没有变。

这是源码审阅，不是运行时隐私认证。

### 2026-12-23 复核意见修改后的补充

只重看了 HyperLink 一族。清册变化是 `04k inspect` 里 `lookup` 的序号后移一位（新增动作 `release`），仍归 `local-callback`。

- 有别的作业想用显卡时，工作台会自己问一次声明过的组件：参数只有作业编号，走已有的本机连接，不经过模型。组件被用户关掉时不问。
- 问到作业已结束时，会补写那条作业的回执。写之前按当时的设置判断，隐私模式和工作数据加密时不写。
- `release` 只清掉内存里的一条占用，不写盘，也不发给组件。
- 动作库的行多了角色名和车型名，都来自引擎的回答。角色名由提交请求的人或模型起。

第二轮复核意见修改后（同日）：HyperLink 一族没有新增调用点，只更新了源码指纹。数据流的变化有三处。

- 命令行引擎在智能自动下提交付费工作时，内部中继会先弹出主线程的权限确认，参数显示在本机页面上，不另外发送。
- 提交中途被停止的作业，等组件回答后会补写回执，内容和普通回执一样，加密和隐私模式下不写。
- 显卡被别的线程占用时，回答里不再有那个作业的编号和停止工具的名字。

## 2026-12-24 常驻代理候选件已删除

`semantic-runtime/` 里 10 个 `resident-proxy*` 和 2 个 `windows-os-bootstrap*` 从未被产品代码引用，已连同测试删除。打包脚本从 11 月 26 日起只复制三个指名的 `gemma2-*` 文件，所以现在的安装包里没有它们。清册少了 12 源、55 候选和 `semantic-resident-control` 组；上文提到它们的地方是当时的记录。没有产品外发路径变化。本节只核对了这 12 个文件，`--check` 的其余差异没有变，仍待全量复核。

同日：图片三个模块里逐字相同的 `tracePhase` 合到 `13ba`，`13bc`、`13bd` 改用它。只把事件交给同一进程里的监听者，没有新的外发点，更新了 `13ba`、`13bd` 两个源码指纹。

同日：已撤下的加密的设置面板 `public/js/work-data-settings.js` 删掉了，`manifest.json` 里它的 1 个源、4 个候选（两种保存恢复包的下载）和 `work-data-package-download`、`work-data-package-blob` 两组也一起去掉。少了一条导出路径，没有新的外发点。

`docs/architecture/privacy-egress-inventory.{json,md}` 仍是 2026-11-19 复核时的那一份，所以还列着上面两类已经不在的文件。现在重跑 `--write` 会把几百处没复核过的源码一起写进去；它等 3.3 的删除做完、清册全量复核时一次重生成（施工计划片 10）。

## 2026-12-25 工作数据加密的主体已删除（3.3 片 7）

28 个模块（`01t`、`01w`、`01x`、`01aa` 到 `01al`、`13ah` 到 `13an`、`13aq`、`13ar`、`13at`、`13au`、`13av`、`13y`）和 `13u` 里管密文旧版本的两大块不在了，`manifest.json` 里少了 36 个源、84 个候选（其中 9 个源、21 个候选是先前删掉的机器人留下的登记），另少 `13u` 的 19 个候选，补上存储修复时漏登的 1 个。少掉的路径：导出和下载完整恢复包、上传恢复包、冷进程与后继进程的管道、`13u` 的原生助手。没有新的外发点。`13ax` 与桌面程序之间的管道还在，只剩服务自己那一条，三句说明已照改。`--check` 新增 3 条，都是这次改过的文件：`01v`（注释）、`13bb`（去掉一行挂接）、`13ax receive`（回应少了两种）；没有更新它们的指纹，留给全量复核。

同日复核后：`13u` 撤回技能更新时多看一处本机文件夹（`.work-data/skill-backups/objects-v1` 里的普通旧版本），一条密文的迁移记录只少它自己，撤回之前先把断在半路的技能放回原处。只读写本机文件，没有新的外发点，更新了 `13u` 的源码指纹。

`int/3.3`（`81f100638`）并入后重跑了 `--write`：新模块 `06h1`、`13ao` 只做词语拆分和本机向量的算术，`05a` 只把改过的权限告诉正在跑的命令行程序，都不联网；`--check` 剩 838 项，多出来的都是那边改过的文件，没有替它们更新指纹。

## 2026-12-26 桌面组件：几块屏幕

`utils/geometry.py` 不在了，它的事由 `utils/screens.py` 和 `utils/pointer.py` 做：向 Windows 问屏幕在哪、把指针移过去。只调用本机的 Windows 函数，没有新的外发点。`manifest.json` 去掉了那一个源，并重跑了 `--write`。`--check` 的其余条目都是先前各次改动留下的，没有替它们更新指纹。
