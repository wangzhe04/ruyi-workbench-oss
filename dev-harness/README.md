# dev-harness —— 如意 Ruyi 后端契约验证脚手架

运行 `node dev-harness/native-recordings.e2e.js` 可通过本机模拟端点检查原生音视频附件、主对话和子代理的 `file_read`、按模型开关、拒收降级、隐私切换与临时文件清理。抽帧用合成返回值，解码器测试另见 `unit/media-video-sampling.test.js` 与 `protected-document-video.e2e.js`。

历史一次性迁移和临时复现见 [归档清册](archive/README.md)；这些文件不是当前测试或维护入口。

3.1 新增隐私边界的可行性实验统一放在 [privacy-m1](privacy-m1/README.md)：外发清册、Windows CLI 隔离和本地媒体。它们有独立依赖与证据，不将缺组件或尚未打通的 CLI 闭环计入普通离线回归通过数。

本目录维护工作台(`ruyi-workbench`)与桌面控制(`ai-computer-control`)的**离线 e2e** 与假件(fake)。
纯 Node、零 npm;路径已改为 `__dirname` 相对解析(dev-harness 与两子项目同级),**无需手改 WB 路径**。

当前总数以根目录 [facts.json](../facts.json) 为准，测试范围和维护约定见 [CONTRIBUTING.md](../CONTRIBUTING.md)。下方逐件说明保留历次引入背景和当时参数；当前执行入口、端口分桶和跳过项以 `run-all.js` 及对应测试源码为准。

## 怎么跑

```powershell
# 单件
node dev-harness\openai-engine.e2e.js
# 每件自成一体:spawn 自己的假服务与工作台，断言后用 killOwnTree 清理自己的进程树。
# 静态快通道（先运行单测）
node dev-harness\run-all.js --fast --parallel 4
# 全量回归由 runner 分桶；不要自行并发运行固定端口单件
node dev-harness\run-all.js --parallel 4
```

`media-image-http-lifecycle.e2e.js` 默认验证真实 HTTP 入口取消和缺组件拒绝；`--full-components` 使用显式 `RUYI_MEDIA_LIFECYCLE_ROOT` 资格目录、`RUYI_MEDIA_RUNTIME_ROOT`、`RUYI_MEDIA_SOURCES_ROOT` 和 `RUYI_MEDIA_OCR_LANGUAGE` 验证真实媒体组件。它按票据原始到期时间等待，随后持续四次准备，每次立即核验预览 200 和 PNG 摘要；较早票据可以在后续处理期间自然到期，此时仅接受已到原期限的 `privacy.image_expired`。该门不要求四张票同时有效，不修改产品的 60 秒期限，也不模拟原生处理超时。

远程待决的密封浏览器组合可在 Windows 串行运行 `node dev-harness/external-bots-human-decisions.e2e.js --sealed-browser`，用 `RUYI_C2_EVIDENCE_DIR` 指定全新或空的绝对证据目录。该 opt-in 使用真实 CurrentUser DPAPI、活动加密代与 Edge/Chrome，覆盖飞书签名提问作答、飞书任务池批准及 QQ 本机拒绝后旧 Allow 的三种重放；提问完成后还会等待原服务退出并冷启同一目录，核验浏览器成功刷新后已回答问题不再进入待决、没有该问题的可执行控件，并从实际 HTTP 历史复核原终态及回答。重复回调不得新增执行或发送。平台令牌、回调、模型和外发均为隔离本地合成件，不操作真实账号；缺 DPAPI、浏览器或读取凭证会失败。密文原始字节与生产 reader 的逻辑事实分别核验，观察接口只读，不参与业务写入。默认五种待决九个动作及原 `--stale-browser-offer` 明文门保持，群聊成员版本权限仍不在本件验收范围。同一套三个浏览器动作在普通数据上用 `--browser` 运行；提问完成后和任务池跑完后的两次冷启核验在默认的 HTTP 运行里也会执行，只是不开浏览器。

未认领旧 offer 的加密冷启拒绝另用 `node dev-harness/external-bots-human-decisions.e2e.js --sealed-unclaimed-offer` 单独运行，同样使用全新证据目录。它先从真实原 permission consumer 发布完整已发送的 QQ Allow offer，确认仍为 `offered`、没有 claim 或执行阶段，再等待原服务退出并冷启同一活动加密代。启动正常产生的 `cancelled_restart` 与版本变化单独留证；之后旧代码的首次提交、同消息换事件和新消息复用都须在原期限内同步拒绝，回调前后均记录实际时间并核对原 `expiresAt`，不续期或注入时钟，且不得新增 inbox、claim、模型、发送、文件效应或改写冷启后的密文。真实浏览器还须成功刷新并排除已结算待决。本件证明真实重启后未认领代码不能授权；重启也取消了原 live consumer，因此不单独归因于 boot 绑定检查，也不替代已认领动作的冷启幂等门。

线程接力和定时 Playbook 的加密浏览器组合分别用 `node dev-harness/thread-relay.browser.e2e.js --sealed`、`node dev-harness/scheduled-playbooks.browser.e2e.js --sealed` 串行运行。它们保留默认真实 UI、双语及原有业务断言，另以真实 Windows owner 和 CurrentUser DPAPI 建立活动加密代；原服务退出后，用全新只读生产进程核对完整任务、Playbook 和运行收据，要求密文无业务明文、没有稳定根回退，也不新增模型或文件效应。成功和失败的进程事实均留在输出的资格目录；测试收尾不追认先前的清理未知。

### 实际发布包验收（Windows，按需）

先用 `ruyi-workbench/tools/package-offline.ps1` 分别生成真正包含 EXE 的 Slim 和 Full，保留打包退出码、日志、ZIP 及其同名 stage。Full 需要已验证的 ACC 离线载荷。不要用 `-SkipExeBuild` 的源码运行包代替 EXE 验收。

```powershell
node dev-harness/release-package-acceptance.js --slim <Slim.zip> --full <Full.zip> --output <新的短路径目录>
# 换升级基线：--baseline-tag v3.0.3；再加 --baseline-zip <该版本实际发布的 ZIP> 则用真实下载件产旧数据
```

只对可信发行包使用 `--baseline-zip`。先按发行方公布的校验值核对下载文件的 SHA-256。验收脚本会运行包内的 Node，核对标签版本和 `server.js` 无法验证可执行文件的来源。

脚本验证实际 ZIP 及当前源码字节、随包 Node 和 EXE 的四份全新数据目录、候选特有的隐私保护行为、丢失配置后的两种冷恢复、旧版数据副本升级/重启/续写/备份回退、每包 19 项核心旅程，以及 Full 安装版 Python 的完整性、重复安装、WinSDK OCR 和两个真实 MCP stdio 入口。旧数据默认由 `v3.0.1` 标签源码和随包 Node 生成，不冒充下载的旧发行二进制；`--baseline-tag <tag>` 换基线（该标签树内 `ruyi-workbench/package.json` 的版本须与标签一致，未知或重复参数直接拒绝），`--baseline-zip` 改用该标签实际发布的 ZIP（其 `package.json` 版本与 `app/server.js` 字节须与标签一致，优先用包内 Node）。旧写法 `--baseline-ref v3.0.1` 仍可用，但须与基线标签指向同一提交。`validation.json` 逐项记录结果和来源 SHA-256；失败保留现场，已有输出目录会拒绝复用。测试采用离线 Fake provider，原用户配置及工具箱目录被隔离。桌面窗口的实际启动/操作/关闭仍须另行观察，并核对 GUI 与后台的进程归属。

包内 EXE 的工作数据加密及默认媒体路径另用 `node dev-harness/lib/offline-package-qualification.cjs --stage <绝对目录> --zip <绝对ZIP路径> --output <全新或空的绝对目录> --expected-server-sha <server.js的SHA256>`。它逐项解压读取 ZIP 至 CRC 校验结束，并与完整 stage 双向核对字节；随后在两个全新目录直接启动 `Ruyi.exe`，核验真实模型／原生文件工具回环。加密分支使用真实 CurrentUser DPAPI、独立生产冷读取和密封盘面检查。Full-local 加 `--full-media`，通过 EXE 默认组件与来源路径准备、预览并发送同一受保护 PNG；不会用环境变量重定向到开发组件。归档核验使用宿主 Python 标准库（默认 `py.exe -3`，可用 `--python <绝对exe>`），并非应用运行依赖。该手动入口不进入默认回归，也不替代上面的升级／安装门、桌面 GUI 验收或公开分发来源审核；Full-local 仍仅为本机开发资格包。

隐私规则另有按需真实输入框验证：`node dev-harness/privacy-31/browser-input-validation.js --output=ruyi-workbench/dist/privacy-validation`。它在独立 home 启动真实浏览器，通过聊天与管家输入框填写、点击发送 45 条目录及对抗语料，检查四档位／技术开关、公开负例、未保存草稿和工具代号读写闭环；另用三代自然段验证整段输入、实际文件返回及代号回填，最新一代含 27 个敏感正例、25 个公开或已打码负例，并审计递归 JSON 解码后的完整模型请求。使用本地假模型，不连接用户实例或真实模型。标题截断与策略切换另由 `unit/privacy-thread-brief-boundary.test.js` 验证；用户显示与 HTTP／历史隔离由 `unit/privacy-display.test.js` 和 `unit/privacy-display-http.test.js` 验证。真实端点矩阵为 `privacy-31/live-matrix.js --live --report=<path>`，含 28 个场景（包括第二／三轮六场景正反例、管家自然语言规则管理和类型异常历史续跑），须显式启用并使用合成材料。

`release-dryrun.js --pkg` 另验构建、overlay 和打包器链路；构包非零、ZIP 缺失或清单不完整均失败。普通干跑缺少 Full 载荷时明确 SKIP；`--require-full --acc-offline-source <目录>` 要求 Full 实际通过。此脚本只报告 live 配置状态，不调用真实模型 API。

### 在 Linux / 云端容器里跑(非主战场,但可用)

服务端本身在 Linux 上直接起(`node ruyi-workbench/app/server.js serve`),界面可用。回归套件是 Windows 优先的,
在 Linux 上这样跑能得到最多的有效信号:

```bash
# 以 root 跑的容器里 Chromium 需要 --no-sandbox;界面断言多为中文,让浏览器与进程都用 zh-CN。
printf '#!/bin/sh\nexec /path/to/chromium --no-sandbox --lang=zh-CN "$@"\n' > /tmp/chromium-ruyi && chmod +x /tmp/chromium-ruyi
LANG=zh_CN.UTF-8 RUYI_E2E_BROWSER=/tmp/chromium-ruyi node dev-harness/run-all.js --parallel 4
```

`RUYI_E2E_BROWSER` 不设时依次找 Edge/Chrome/Chromium 的常见安装位置(见 `lib/browser-path.js`)。
2026-09 在 4 核 Linux 容器里实测:402 件里 366 过。其余多数是**按设计只在 Windows 成立**的件(PowerShell 会话、
`.cmd` 启动器、资源管理器、`C:\` 路径、像素基线);root 身份下「只读文件写不进去」一类断言也不成立。
依赖未随开源仓发布的 `realhist-fixtures/` 的件在夹具缺失时打印 `SKIP` 并退出 0(整件或只跳那一节)。Linux 上的红不等于 Windows 回归,以 Windows CI 为准。

第54波的回合叙事视觉门禁可单独运行 `node dev-harness\dom-screenshot.e2e.js`；它调用系统 Edge/Chrome 截取明暗主题，并与 `visual-baselines/workbench-shell-v2.json` 的低分辨率感知网格比较。只有确认视觉变更是预期行为时才使用 `--update` 更新基线。

运行时优化 shadow 有两层无外部依赖测试：`node dev-harness\runtime-shadow-benchmark.js` 用真实 native catalog 跑基础 60 条工具查询、20 条长 observation 与 30 条失败分类样本；`node dev-harness\runtime-shadow-adversarial.js` 再扩为检索误召回/歧义/typo/顺序确定性/1,000 项 catalog 压测、observation 保护误判/非法 JSON/幂等/5 MiB 载荷，以及写操作 transport ambiguity/指纹碰撞。结果分别写到被 git 忽略的 `dev-harness/ab-results/runtime-shadow-latest.json` 与 `runtime-shadow-adversarial-latest.json`。两件都不代表批准主动检索、主动 observation reducer 或自动重试；后者发现产品阻断项时仍可 exit 0，只有 shadow 行为等价、隐私或 fail-safe 不变量破坏才 exit 非零。F1 真实数据用 `node dev-harness\runtime-failure-report.js <RUYI_HOME>` 按最新分类器版本单独过门；分类器升级时可先运行 `node dev-harness\runtime-failure-replay.js <RUYI_HOME>`，它只输出新旧类别聚合和安全计数，不输出或改写原始工具结果。

> **第79–84波（交办台专项门）已于第 121 波 K1 整段退役。** 34 号文 §8.1：交办台壳层（8 个
> `js/preview-*.js`、`css/views/preview-shell.css`、505 个 `previewShell.*` 键）整层删除，钉着它的
> 16 件 `pretender-*.e2e.js` 随之删除；测【后端投影索引】的两件改名保留为
> `mission-index-gate.e2e.js` 与 `mission-index-scale.e2e.js`（后端一行没删 —— 拍板⑤：
> `src/13e-pretender-index.js` 本波不改名）。原文照旧可在 git 历史里查（`1519fd3` 及更早）。
>
> 那几段门里【不随界面消失】的判据已经归位：本机提醒策略层的去重/免打扰/基线（原第83波）搬进
> `dev-harness/unit/notify-policy.test.js`；反悔柄与结果章（原第84/85波）的服务端一侧仍由
> `mission-result.e2e.js` 覆盖；两个视角的显隐、准入与 fail-closed 归 `steward-shell.e2e.js`。

第85波在既有门上扩展收工与提问闭环：`mission-result.e2e.js` 固定结果章 usage/audit，`interactive-question.e2e.js` 固定选项优先、Other 保底与提问前正文 context，`usage-ledger.e2e.js` 用真实 usage details 固定同 Provider 精确模型覆盖与缓存命中计价公式。（本段原来还点了 `pretender-needs-drawer.e2e.js` 与 `pretender-dispatch-home.e2e.js` 两件交办台浏览器门 —— 它们随交办台于 121-K1 退役，见上面那段说明。）ACC `smoke_v19.py` 另复现后台后代继承输出句柄、超时与超大输出，`bridge-cancel-timeout.e2e.js` 固定参数感知的桥截止时间与杀树后重连，`streaming-responsiveness.static.e2e.js` 防工具卡在回合结束后永驻“运行中”。`acc-offline-installer.static.e2e.js` 追加默认 Full/显式 Slim、Full 命名拒绝和增量 WinSDK 自动修复契约，`desktop-mcp-smoke.e2e.js` 则固定 Full 候选优先级，并在本机真实启动 107 工具及 OCR 探针。

**离线件应 ALL PASS**(不含需真端点/真 Python 的 live 件)。每件文件头部注释都列了它断言的边界。
需外部条件的件:`deepseek-live`/`deepseek-tools`(真 DeepSeek 密钥)、`desktop-bridge-live`(真 python 桌面 MCP)、
`desktop-mcp-smoke`(`AI_COMPUTER_CONTROL_HOME` 指向 ACC 仓库)。
`model-tier-probe.js` 是**实弹评测件**(非回归、无 `.e2e.js` 后缀、判定行 DONE 而非 ALL PASS,不进离线回归 grep;见下「实弹/探针」)。

## fake 家族 env 契约

### fake-openai.js —— 假 OpenAI 兼容 SSE 端点

| env | 语义 |
|---|---|
| `FAKE_OPENAI_PORT` | 监听端口(默认 8911;也可 argv[2])。 |
| `FAKE_TOOL_PATH` | 首个带 `tools` 的回合吐 `file_read {path: 此值}` 的单 tool_call;下一回合 echo 该工具结果内容。 |
| `FAKE_TOOL_NAME` | 首个 tools 回合调用此(可带桥接前缀)工具名,args 取 `FAKE_TOOL_ARGS`;下一回合 echo。 |
| `FAKE_TOOL_ARGS` | 配合 `FAKE_TOOL_NAME` 的 JSON 参数对象。 |
| `FAKE_TOOL_SEQUENCE` | JSON 数组 `[{name,args}]`。第 N 个带 tools 请求按 history 里 `role:'tool'` 数吐第 N 个**单** tool_call(id `call_1..call_N`,args 分两 SSE 片段);耗尽后 echo 收尾。**优先于** `FAKE_TOOL_PATH/NAME`。 |
| `FAKE_PARALLEL_TOOLS` | JSON 数组 `[{name,args}]`。首个 tools 请求在**一条** assistant 消息里吐全部 N 个 tool_call(index `0..N-1`);下一请求 echo。 |
| `FAKE_REJECT_TOOLS` | `=1`:**首个**带 tools 的请求回 400(消息含 `tool/function` 命中工作台 tools-rejected 嗅探、但避开 stream_options 正则);后续**无** tools 请求正常流式。驱动 `runOpenAiTurn` 去 tools 重试分支。一次性(首拒后翻标志)。 |
| `FAKE_STREAM_DELAY_MS` | `=N`:每个 SSE 数据帧之间 sleep N ms,把 turn 拉长(≈N×帧数),给 steering/loop 测试留插话窗口。作用于 tool-sequence 与 echo 路径。0=瞬时,零行为变化。 |
| `FAKE_CAPTURE_DIR` | 每个请求体落盘 `<dir>/req-<n>.json`(n 从 1、零填充)。供断言注入的 `system` 消息(身份钉死/项目记忆围栏/「当前不可用」)。 |
| `FAKE_REJECT_TOOLS_WORDING` | (v0.9-S0)覆盖 `FAKE_REJECT_TOOLS` 的 400 文案(默认沿用现文案 `this model does not accept the tools / function calling parameter`)。供注入**旧误判形状**——同时命中 `/tool\|function/i` 与 `/…not\s*support…/i` 的措辞(如 `tools are not supported here`),验证 v0.9-S0 归因收紧后仍走 tools-rejected(因请求带 tools)。 |
| `FAKE_VISION` | (v0.9-S0)`=1`:image-echo 模式。任一请求消息的 `content` 为**数组**且含 `image_url` part → 流式回答文本回显 `SEEN_IMAGE:<hash>`(hash = data URI 的 `<长度>-<前8字符>` 简单指纹);无 image part 时正常聊天/工具应答(该模式无 image 即惰性)。S7 视觉回路测试地基。 |
| `FAKE_DRAFT_JSON` | (v0.9-S2)当设置且请求为**非流式**(`stream:false`)时,fake 扮演「存为 playbook」起草器——直接把该 JSON 字符串作为 assistant 消息 `content` 返回(不做校验)。`draftPlaybookFromSession` 正是发这样一个非流式调用,故此契约让 draft 往返(模型输出→`parsePlaybookDraft`→`normalizePlaybook`)可离线确定性断言。优先级:接管 `stream:false` 分支(否则该分支回定长句)。 |
| `FAKE_PLAN_FIRST` | (v0.9-S5)`=1`:计划模式真流程测试地基。**首个**请求(history 里**无** assistant 消息)流式返回以 `PLAN:` 开头、**不带** tool_call 的纯文本(finish_reason `stop`)——正是 `runOpenAiTurn` 的 plan 暂停所识别的形状;**后续**请求(history 已有 assistant,如工作台记录的计划文本)落到下方普通分支,故可与 `FAKE_TOOL_SEQUENCE` 组合驱动批准后的执行阶段。优先级高于 tool/echo 分支。 |
| `FAKE_PLAN_TEXT` | (v0.9-S5)覆盖 `FAKE_PLAN_FIRST` 的计划正文(默认 `PLAN:\n1. 读取文件\n2. 修改配置`)。 |
| `FAKE_SUBAGENT_SCRIPT` | (v0.9-S6)子代理 `spawn_agent` 测试地基。JSON `{parent:[…],sub:[…],subText?,parentText?}`——按请求 `system` 是否含子代理身份标记「子任务执行体」(`runSubAgent` 前置)**分流**:命中→走 `sub` 剧本(被交办的子回合,可含 `file_write` 等)、否则→ `parent` 剧本(顶层回合,可含 `spawn_agent` tool_call)。每份剧本按请求 role:'tool' 数步进(仿 `FAKE_TOOL_SEQUENCE`):步为 `{name,args}`(吐**一个** tool_call)或 `{text}`(吐最终文本收尾);耗尽 → 吐 `subText`/`parentText`(默认定长句)。子回合工具消息在子的**独立** history,故父的 role:'tool' 计数只反映父的 spawn_agent 结果,互不干扰。优先级高于 tool/echo 分支。 |
| `FAKE_SUBAGENT_PARALLEL` | (v0.9-S6)JSON 数组 `[{name,args}]`(通常 N 个 `spawn_agent`)。**父的首个请求**(history 无 role:'tool'、非子请求)在**一条** assistant 消息里吐全部 N 个 tool_call(单批次扇出上限测试);父的后续请求落 `parent` 剧本收尾。子请求永不走此分支。 |
| `FAKE_SEQUENCE_PRIORITY` | (v0.9-S7)`=1`:令**未耗尽**的 `FAKE_TOOL_SEQUENCE` 优先于 image-echo 分支。默认 image-echo 一见 history 里有 image part 就回显 `SEEN_IMAGE:` 停手;历史图片测试需在图片累积后仍连开截图,故此标志让序列跑完再让 image-echo 恢复(耗尽后最终答仍回显最后一张图,证图到达)。仅在同时设 `FAKE_TOOL_SEQUENCE` 时有意义。 |

### fake-mcp.js —— 假 stdio JSON-RPC MCP server(MCP 2024-11-05)

- `tools/list` 固定 4 工具:`echo{message}`、`add{a,b}`、`screenshot_full`(名字命中桥接 **read** tier,供 default 模式免弹断言)、`diagnostics`(供能力矩阵桌面可选依赖探测)。
- `FAKE_MCP_OPTIONAL`:JSON 覆盖 `diagnostics` 返回的可选模块可用性,如 `{"ocr":true,"uia":true,"cv2":false,"playwright":false}`。

### 其它假件/探针(非 e2e)

- `min_fastmcp.py` —— 最小 FastMCP(诊断 stdio)。
- `diagnose-stdio.js` —— 对照 stdio 工具供给(抓过 0-工具双导入 bug)。
- `deepseek-probe.js` —— 对真 DeepSeek 端点的探针(需密钥)。
- `model-tier-probe.js` —— **实弹分级模型评测件**(v1.0-S6b,**非回归**:无 `.e2e.js` 后缀、不进离线回归 grep、判定行 DONE)。`node model-tier-probe.js <API_KEY> <MODEL> [BASE_URL]`,同一套 agentic 场景(A 多步工具链 / B todo 纪律 / C 抗幻觉 / D 并行格式)打不同档位模型量化对比,为「是否做小模型针对性优化」提供数据;每场景独立临时 HOME + 独立 server,key 只经命令行入进程、finally 连同 HOME 删除、输出不回显 key。留作新模型接入时的验收探针。
- `free-port.js` —— `getFreePort()`/`getFreePorts(n)`(v0.8-S8;见下「端口段」)。

## e2e 模板范式

每个离线 e2e 遵循同一骨架:

1. **临时 HOME**:`HOME = path.join(os.tmpdir(), 'wcw-<slice>-e2e')`,开跑前 `rmSync` 清空重建;spawn workbench 时 env 带 `RUYI_HOME: HOME`(数据隔离,不污染真实数据目录 `~/.ruyi-workbench`)。旧变量名 `WIN_CLAUDE_WORKBENCH_HOME` 服务端仍认(RUYI_HOME 优先),存量件两个都设,不必改。
2. **写 config.json**:`configSchema: 6`、`version: '0.8.0'`、`providers[{...fake...}]`、`activeProvider: 'fake'`,视需要预置 `permissionMode`/`toolAllowRules`/`contextWindow` 等。**注**:范式示例种子里的旧 schema/version 是**有意测试迁移路径**；当前代码基线是 `configSchema 8` / `VERSION 1.6.1`。新写 e2e 若不测试迁移，应直接用当前值；若旧用例需要验证“所有工具常驻”，请显式设 `toolLoadingMode:'full'`。
3. **健康轮询**:`for (i<40) { sleep(150); h = await health(port) }`,`GET /health` 返回 JSON 即视为起来。
4. **token 抓取**(需要 UI-token 门的路由):从 `<HOME>/runtime.json` 读 `token`,或走 body-token 端点(`/api/todo`、`/api/permission/request`)。
5. **taskkill 清理**:`finally { cp.execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F']) }`;spawn fake 与 workbench 都要杀(树杀避免孤儿 powershell 子进程)。
6. `exit(fail ? 1 : 0)`;逐条 `PASS/FAIL <label>`。

## 端口段登记表(878x-899x)

> **第36波(v1.7)起,权威是机制不是本表**:`run-all.js` 启动时对全部 `*.e2e.js` 做端口唯一性审计
> (剥注释后扫 8700-9199 带内数字字面量,跨文件撞车即拒跑,exit 2)。**占用即声明,撞车即红,无需手工登记**
> ——本表从此只承担"每件测什么/端口角色"的描述价值,不再保证完整(此前登记 26/实际 116 的漂移即教训)。
> 第36波已清完全部 12 处真实撞车(含 live 件),串行模型下端口从"约定防撞"变为"断言防撞"。

**每件 e2e 用固定端口串行跑**(确定性 + 失败定位清晰)。多数件同时占一个 **fake-openai 端口**(891x/892x/893x 段)
与一个 **workbench 端口**(879x/88xx 或 895x+ 段);下表登记两者。已用段:

| 端口 | 占用(件·角色) |
|---|---|
| 8792 | port-fallback(占位探测起点) |
| 8793 | openai-engine · WB |
| 8795 | deepseek-live · WB(live,需真密钥) |
| 8796 | openai-tools · WB |
| 8797 | deepseek-tools · WB(live) |
| 8798 | desktop-bridge-live · WB(live) |
| 9144-9145 | source-fields · WB_A/WB_B(第36波自 8797/8798 迁出,消除与两件 live 件的共用) |
| 8799 | mcp-bridge · WB(fake 第36波 8913→9146) |
| 8801/8803/8814/9153 | mcp-config · WB(第36波 8802→9153,消除与 bridged-prefix-tolerance 撞车) |
| 8834 | provider-compact · WB |
| 8911 / 8912 / 8913 / 8921 / 8931 / 9146 | fake-openai 端口:openai-engine / openai-tools / desktop-bridge-live※ / source-fields / provider-compact / mcp-bridge(9146) |
| desktop-mcp-smoke | 无 HTTP 端口(纯 stdio,`node app/server.js mcp` 子进程) |
| 8951-8952 | session-atomic |
| 9149 | resume-dangling(第36波自 8951 迁出,消除与 session-atomic 共用) |
| 8953-8954 | usage-accum(S0) |
| 8955-8958 | bridged-read-noprompt(S0) |
| 8961-8966 | tools-v2(8961-8962) / agent-loop(8963-8966)(S1) |
| 9135-9136 | session-index(第36波自 8966-8967 迁出,消除与 agent-loop/shell-session 撞车) |
| 8967-8969 | shell-session / shell-mcp-guard(S2) |
| 9152 | search-robust(S2fix;第36波自 8971 迁出) |
| 9150-9151 | tools-v3(第36波自 8971/8972 迁出) |
| 8972-8974 | todo-summary / todo-loopback(S3) |
| 8975-8977 | checkpoint / checkpoint-mcpchild(S4a) |
| 8978-8981 | rewind / perm-v2(S4b) |
| 8982-8983 | autocompact(S5) |
| 8984-8985 + 8998[dead] | capabilities(S6) — 8998 是无人监听、未登记的死端口(网络探测=false) |
| 8986-8989 | steering / loop-guard(S7) |
| **8990-8992** | **repo-hygiene(S8)**(8990/8991 = RUYI_HOME 优先级;8992 = F2 apiKey 掩码段) |
| **8993-8994** | **reject-attribution(v0.9-S0)**(8993 = fake-openai;8994 = WB;两场景串行复用同段) |
| **8995-8996** | **uimode-style(v0.9-S1)**(8995 = fake-openai;8996 = WB;config 往返 + outputStyle 注入 + errorClasses) |
| **9001-9002 + 9148[dead]** | **playbooks(v0.9-S2)**(9001 = fake-openai[FAKE_DRAFT_JSON];9002 = WB;9148 = 死端口令 network 探测=false→网络类 playbook 置灰;第36波自 9009 迁出,消除与 subagent 撞车) |
| **9003-9004** | **workspace-resolve(v0.9-S3)**(9003 = fake-openai;9004 = WB;指纹解析唯一/多候选/零命中 + recentWorkspaces LRU + pick-folder 降级 + session cwd PATCH) |
| **9005-9006** | **artifacts(v0.9-S4)**(9005 = fake-openai[FAKE_TOOL_SEQUENCE file_write ×3];9006 = WB;turn_summary.artifacts 分类 + GET session 累计 + /api/file/preview 文本/图片/html/binary + 路径穿越 403 + >1MB 截断) |
| **9007-9008** | **plan-mode(v0.9-S5)**(9007 = fake-openai[FAKE_PLAN_FIRST + FAKE_TOOL_SEQUENCE file_write];9008 = WB;plan 事件→approve 放行执行/reject 收尾 plan_rejected + 无 token 403 + 未知 planId 幂等 + FAKE_PLAN_FIRST 关时非读工具仍硬拦截;fake 按场景在同段串行重启复用) |
| **9009-9010** | **subagent(v0.9-S6)**(9009 = fake-openai[FAKE_SUBAGENT_SCRIPT / FAKE_SUBAGENT_PARALLEL];9010 = WB;基本派生 file_write + subagent start/end 事件对 + 子 tool_use/result 带 subagentId + journal 同父 turnSeq + 父收子结论 · 禁嵌套拒绝 · 单批次扇出上限[第 3 个拒] · read tier 子回合写不成 · subagentMaxPerTurn:0 工具不注册 + 直调 /api/tools 拒) |
| **9011-9012** | **vision-loop(v0.9-S7)**(9011 = fake-openai[FAKE_VISION + FAKE_TOOL_SEQUENCE(fake__screenshot_full) + FAKE_SEQUENCE_PRIORITY];9012 = WB;fake-mcp 桥入令 screenshot_full 可用 + desktopMcp.present=true。(a) vision 路径图片附件走 parts + SEEN_IMAGE 回显 + 视觉规程;(b) 工具截图入回路:tool 图字段剥离占位 + 批后 user 图片消息 + tool_image 事件 + 连续性;(c) 保留连续截图并检查追问中的图片前缀;(d) 无 vision 路径 user content 是字符串 + 文本规程 + 工具图字段保留不转图;(e) 全程配对+连续性。WB 起一次、fake 按场景在同段串行重启复用) |
| **9013-9014** | **audit(v0.9-S8)**(9013 = fake-openai;9014 = WB;跑一 turn → GET /api/audit 断言含 workbench turn_start/end + ts 降序 + summary 人话化 + 无 token 403 + source=workbench 过滤 + desktop unavailable degraded + redact 脱敏[注入 sk- 秘钥断言明文不入响应]+ limit=9999 钳≤500。config `desktopMcp.enabled:false` 令桌面源确定性 unavailable) |
| **9015-9017** | **websearch(v0.9-S9)**(9015 = fake-openai[FAKE_TOOL_SEQUENCE web_search];9016 = WB;9017 = 本地 fake searxng JSON 端点[后端 baseUrl 可信不过 SSRF]。**纯函数直测**:ssrfCheck 逐条拒内网/回环/元数据/协议 + 放行公网、extractMainText 剥 script/style/head·段落换行·实体解、缓存往返 + SSRF 拒不落缓存 + 离线回落 fromCache、webSearch searxng 分流、maskSecrets/unmaskSecrets 覆盖 providers+searchBackend。**live**:type none → web_search 被过滤 + system「当前不可用」;searxng 配好 → web_search/web_fetch 出现 + D6 指令句渲染 + 真调 web_search 结果回流;apiKey `bing-secret-key-123456` → status/config 掩为 `••••3456` + 掩码回存不丢真 key) |
| **9018-9019** | **ssrf-hardening(v0.9 收官修复批)**(**保留登记但实际不用**:每条断言都是纯函数调用[`embeddedIpv4FromV6`/`ssrfCheck`/`isPrivateIpv4`],不开任何 socket) |
| **9020-9022** | **usage-ledger(v1.4-OSS 用量看板)**(9020 = fake-openai[有 usage 帧,配 pricing 的 provider];9022 = fake-openai[`FAKE_NO_USAGE`→估算轮];9021 = WB)。append-only 月账本 `usage/YYYY-MM.jsonl` + `GET /api/usage/summary`:两 priced 轮 + 一估算轮追加 3 行;summary totals/byEngine/byProvider/bySession(标题取自会话索引)分组、成本按币种(CNY)合计、estimatedTurns 计数、range=today/week/month/all 过滤(注入旧月行只入 all)、损坏账本行跳过、第三方 Claude 端点行 `costTrusted:false` 计入 planBasedTurns 且成本不入 costsByCurrency(source 取 CLAUDE_ENDPOINT_PRESETS 标签)、budget.spentThisMonth 当月可信合计、无账本空聚合不 500、无 token 403 |
| **无端口** | **theme(v1.0-S1)**(纯静态:只读解析 `app/public/styles.css` + `index.html`,不起服务不触网。青花令牌键集一致 + 旧赤陶橙隔离 + WCAG 对比度红线 + 空状态无字母 "C" 残留) |
| 8999 | **ia(v1.0-S2)· WB**(顶栏 5+⋯、右侧常驻页签+开发者组、权限安全 chip 四档、新装默认 uiMode simple、非法 uiMode 清洗回 simple[第36波对齐 defaultConfig]) |
| 8997 + 9141 | **onboard(v1.0-S3)· WB**(首跑引导 + 新装三键翻转 permissionMode default/engineMode interactive/permissionBridge true + 联网搜索页签 searchBackend 存续 + provider vision 开关;第二实例 PORT2=9141,第36波自 8998 迁出,保住 capabilities 死端口的"无人监听"语义) |
| **getFreePort()** | **git(v1.0-S4)· WB**(端口动态取:`git_status`/`git_diff`/`git_log`/`git_commit` —— execFile 无 shell、`--output=` 旗标走私被 `--` 挡、仓库外 cwd 拒、diff 上色数据) |
| **9031-9035 + 9039[dead]** | **failover(v1.0-S6)**(9031 = live 备用端点 fake-openai;9032 = WB;9033 = 401-端点 fake;9034 = 半截流[die-midstream] fake;9035 = fake tavily/博查 搜索端点[后端 baseUrl 可信不过 SSRF];9039 = 无人监听的死主端口[①预首字节失败切备用]。extraBaseUrls 故障转移:预首字节失败切下一端点发 `failover` 事件 + 401 不切 + 流中死亡不切 + 会话粘住;normalizeConfig 清洗 extraBaseUrls;webSearch tavily/bocha 分流) |
| 9147 | **perf(v1.0-S7)· WB**(性能专项:`/api/sessions/<id>` 等端点响应时延门限;第36波自 8991 迁出,消除与 repo-hygiene 8990-8992 段撞车) |
| **无端口** | **manuals(v1.0-S8)**(纯文件断言:双手册 `USER-GUIDE_CN.md`/`ADMIN-GUIDE_CN.md` 各 ≥4000 字节 + 关键词齐 + 无 sk- 密钥/无旧品牌名「Win Claude Workbench」空格形[存量兼容标识 `win-claude-workbench` 行豁免]/无 TODO 残留 + README 含两手册链接) |
| **无端口** | **context-governance(第28波 · 上下文与产物治理)**(纯源抽取 + 静态锁,离线 Node 直跑,不起服务)。[S] 静态锁:§28c 两处上游装配点(DAG runNode + spawn_agent)改用 `buildUpstreamContext`、旧 `join.slice(0,32000)` 定长消失;§28b `deriveNodeOutputs` 产 summary/evidence/artifacts;§28a 子代理循环边界调 `maybeCompactSubHistory`、L2 用【原地 splice】、Claude 引擎不引入 subHistory 压缩(有意不对称);§28d `degradedPolicy` 枚举 ≥3 处归一 + resume 回填 + 翻译接缝 + 工具 schema。[P] `buildUpstreamContext` rung 分级(全文→摘要→二分截断,均分预算防靠后依赖被挤掉)、`deriveNodeOutputs`(结构化 summary/verdict、findings→evidence、写族续点→artifacts)。[A] `maybeCompactSubHistory`(new Function 实跑 + 注入真 evaporateHistory/recentTurnsBoundary):未超预算不动、L1 蒸发+配对不破、L2 原地 splice 同一引用+钉 task[0]+记账、L2 内核失败保 L1 不抛) |
| **9041** | **dns-rebind(v1.4.6-S1)· WB**(DNS 重绑定/CSRF:伪造 Host 头[evil.example]命中 POST /api/sessions 被拒 403 + 浏览器 Origin 无 token 被拒 + 同源 Origin+token 放行 + 回环无 Origin 无 token 仍放行[离线 harness 豁免]) |
| **9042** | **file-guard(v1.4.6-S2/S3)· WB**(纯函数:`buildOpenSpawn` 无 cmd.exe/单 argv[命令注入闭合] + `providerIsLocal` 本地/远端判定 + `guardFileToolPath` 策略矩阵[越界写恒拒·越界读仅本地 provider 放行·allowOutsideWorkspace 放行];集成:/api/tools/file_read·file_write 越界拦截[无 provider=远端]+ 翻到本地 provider 后越界读放行) |
| **9043-9044** | **e1-parallel-noindex(E1)**(fake-openai `FAKE_PARALLEL_TOOLS_NOINDEX`:并行多个 tool_call 增量**不带 index**)。断言按-id 聚合槽状态机把两个 file_read 正确分槽、各带正确不同 path(参数不串)、恰好 2 个 tool_use,不再拼成坏 JSON) |
| **9045-9046** | **e4-no-usage(E4)**(fake-openai `FAKE_NO_USAGE`:全程不发 usage 帧)。断言仍产出 `usage` 事件、`estimated===true`、input_tokens/contextTokens>0、calls===0(`estimateHistoryTokens` 兜底),且 `markUsage` 兼容 input_tokens/output_tokens 别名) |
| **9047-9048** | **e5-multiline-sse(E5)**(fake-openai `FAKE_MULTILINE_DATA`:一个 event 跨多行 `data:`)。断言标准 SSE 分帧(空行切 event + 合并多行 data)重组 tool_call 参数完整、内容不丢,兼容单行一 JSON 端点) |
| **9049** | **e2-append-system-prompt(E2)**(`USERPROFILE` 隔离 ~/.claude)。断言 settings.json **不再写** appendSystemPrompt 键(并剥离旧 stale 键)、保留 permissions.defaultMode 与无关既有键、`--append-system-prompt` flag 仍每次 spawn 携带) |
| **9050-9051** | **e3-engine-switch-continuity(E3)**(fake-claude + fake-openai,同进程 Claude→Provider→Claude)。断言切回 Claude 的回合(已 seen sid)仍注入恢复历史、含中间 Provider 轮次、不重复 Turn A;含 E3-fix2:中间夹一条无 engine 的 agent_workflow 总结消息仍不屏蔽 Provider 尾段) |
| **9093-9094** | **agent-workflow-ui-progress(v1.4.6)**(9093 = 内联 fake-openai[子请求按 history 里 role:'tool' 数吐 3 个逐轮延时 tool_call 再吐 schema 结论,把节点拉长];9094 = WB,同时挂 `WCW_FAKE_CLAUDE` + `WCW_FAKE_SCENARIO` 指向 HOME 内 `longtext.jsonl` 长文 fixture)。无聊天流的 UI 按钮/resume/CLI 启动 run 的实时进度:(A)不 await 地 launch OpenAI 慢多步节点 + 并发轮询 `/api/agent-runs`,在节点仍 `running` 时读到中间 `node.progressLog`[start/tool 里程碑],证节流器中途落盘(非仅节点收尾的终态 saveAgentRun);(C)Claude 引擎节点执行期落盘 ≥1 条 subagent_progress「生成中 · N 字」里程碑,且「子 Agent 完成」条目独立追加不覆盖生成中条目) |
| **9095-9096** | **agent-subturn-loop-guard(B3)**(9095 = 内联 fake-openai[子请求每轮吐**同一** `file_read`(同 call id/同参数)];9096 = WB)。子回合 `runSubAgentCore` 移植父回合的「连续 N 次相同工具签名即中止」保护:单节点 DAG 无 maxIters(预算=100),断言 fake 只被调 **5** 次(非 ~100)、节点以「连续 5 次相同工具调用」失败、持久化 `node.iters≤6`/`toolCalls≤5`。防「卡住的子代理烧完 100 预算」) |
| **无端口** | **agent-workflow-monitor-ui(v1.5)**(纯静态:只读聚合前端源码 `app/public/app.js`+`js/**`+`styles.css`,不起服务不触网。§2 编排实时监控重设计的前端契约:聚合头[状态 chip+节点 done/total+已运行时长+成本] · 状态徽标 `.wf-status-badge.st-<status>` 全状态语义色标 · 双引擎徽标 `eng-claude`/`eng-provider`(--wf-claude 青花蓝/--wf-provider 釉里红)· 防御式 rejected 派生[nodeDisplayStatus:后端直发用之,否则从 gateVerdict/verdict==="fail" 派生;failed 红/rejected 琥珀/skipped 灰三分色]· 停滞横幅「疑似停滞」[idleAborted 或等待资源+blocker]+ [查看][停止]· 迭代/预算 mini 进度 · 计时 · 质量门 verdict+置信度 · 资源锁 blocker 高亮 · 一键处置 wire 到 pause/resume/stop/retry_node + 「查看错误」· aria-label 无障碍 · renderAgentRuns 不用 innerHTML[XSS]· 保留 .agent-run-card/.agent-node 基类 + 2s 轮询协议不回归) |
| **9097-9098** | **agent-deadlock-watchdog(B1)**(9097 = 内联 fake-openai[按 user 文本标记 ALPHA/BETA 交叉写对方资源、HANG 挂起不回];9098 = WB,`WCW_RESOURCE_LEASE_TIMEOUT_MS=1500` + `WCW_AGENT_WORKFLOW_IDLE_MS=3000`)。三段:①**进程内**直测 `acquireResourceLease` 阻塞 300ms 后以 `RESOURCE_TIMEOUT` 拒(非永久挂起)、非冲突即时取、释放后无泄漏[进程内 require server.js,靠 fake listener 保活事件循环——租约超时定时器 `.unref()`];②**集成死锁**两并发节点各声明一独占资源、运行中交叉写对方资源→工具级租约超时打破死锁,断言 run **到达终态不永久挂起** + progressLog 有「等待资源」「工具返回 错误」;③**集成 watchdog** provider 永不回的节点被 run 级空闲 watchdog(async 路径)中止,断言 `run.idleAborted===true`) |
| **9099-9100** | **usage-subagent-ledger(v1.4-OSS 用量看板补)**(9099 = fake-openai[plain-chat 带 usage 帧 42/15、非流式补全带 usage 11/7,provider 配 pricing CNY];9100 = WB,清空 `ANTHROPIC_BASE_URL/BASE/AUTH_TOKEN/API_KEY` 环境变量[防 claudeLedgerSource 因开发机残留 env 误判 costTrusted]+挂 `WCW_FAKE_CLAUDE` → fake-claude result 帧带 `total_cost_usd:0.0123`+usage{812/214})。Agent DAG 工作流子代理消耗入月账本 `usage/YYYY-MM.jsonl`:launch 一个双引擎 2 节点工作流(openai 节点 + `engine:'claude'` 节点)跑到终态后断言账本出现 `kind:'subagent'` 行——openai 行 provider/model/cost(按 pricing 精确算)、claude 行 cost=0.0123·currency USD·costTrusted true·estimated false;`GET /api/usage/summary?range=today` 的 `totals.subagentTurns===2`(密闭 HOME 精确值)且 byProvider 两来源含子代理 tokens(精确等值)、bySession 父会话含三行之和;回归:①普通聊天回合仍写 `kind:'turn'`·costTrusted 行不受影响;②混读——手工 append 的无 `kind` 旧格式行计入 `totals.turns` 而不计 subagentTurns/auxCalls(向后兼容);③辅助调用——`POST /api/provider/compact` 触发一次摘要调用,断言恰好新增一行 `kind:'aux'`/`note:'compact'`[11/7 tokens·按 pricing 算]且 `totals.auxCalls===1`) |
| **9103-9104** | **skills-registry(v1 技能体系)**(9103 = fake-openai[FAKE_CAPTURE_DIR 抓请求体 + FAKE_TOOL_SEQUENCE 令模型调 skill_read];9104 = WB,挂 `WCW_FAKE_CLAUDE` + `WCW_FAKE_ARGV_CAPTURE`;临时 HOME + 临时 cwd 项目内置 `.ruyi/skills/demo-skill/SKILL.md`[frontmatter name/description]与 dataRoot `skills/` 用户技能)。统一技能注册表 v1:(a)`GET /api/skills?cwd=` 含四源[内置技能/用户技能/项目技能/命令/Playbook]且 project 覆盖同 id user;(b)`POST /api/session/skills` 启用[合法 id]+ 上限 8[传 10 只留 8]+ 非法/非技能 id[命令/playbook/不存在]拒绝;(c)provider 回合捕获请求体 system 含技能索引行[`[demo-skill]` + 描述标记]、tools 含 `skill_read`;(d)FAKE_TOOL_SEQUENCE 两条令模型先调 `skill_read{id:demo-skill}`[结果 ok + SKILL.md 全文 + 文件清单]再调未启用 id[结果 ok:false,白名单/路径守卫拒];(e)切 `activeProvider:''` 走 Claude 回合,`--append-system-prompt` 合成串同时含 config.appendSystemPrompt 标记与技能索引且总长 ≤8000;(f)回归:未启用技能的会话 provider system 无技能段 + tools 无 `skill_read`) |
| **9101-9102** | **agent-steer-node(v1 定向插话)**(9101 = 内联 fake-openai[子请求逐轮吐**distinct-arg** file_read × ROUNDS 再吐结论文本,每帧 sleep 200ms 把节点拉长;捕获全部请求体供断言插话注入];9102 = WB,挂 `WCW_FAKE_CLAUDE` 令 claude 节点确定性)。运行中 DAG 对**单个模型节点**定向插话(steer_node action):4 节点 DAG `work→{later,claudenext,gate}`,work 运行时 later/claudenext/gate 处 queued(队列断言零竞态)。(a)对运行中 work 插话 `STEER_MARK`→后续 fake 请求体现 `[编排者插话] STEER_MARK`(迭代边界 drain);(b)持久化 work.progressLog 出「插话 · STEER_MARK」里程碑;(c)对 queued Claude 节点插话进入持续 stream-json 输入队列;(d)对已 succeeded 节点(run 仍 live)steer→409「节点已结束」;(e)每节点队列 cap:queued 节点连插 3 成功、第 4 条 409「插话队列已满」;(bonus)3 条 queued 预插按 CAP1→CAP2→CAP3 顺序整批出现在 later 启动后的**同一**请求体里;(f)对 vote 质量门节点(确定性短路,不经过模型)steer→409「确定性质量门…」;(g)伪造 sessionId + 真实 runId→404(run 归属校验,pause/resume/stop/steer_node 共用同一守卫);(h)空文本→400「插话内容不能为空」;(i)不存在的 nodeId→404「节点不存在」;(j)run 到达终态后再 steer→409「工作流当前未运行」) |
| **9105-9106** | **team-pool-mailbox(团队模式 v2 Phase 1+2:共享任务池 + Agent 邮箱)**(9105 = 内联 fake-openai[按 sub-request **自身 task** 里的标记驱动:PROPOSER/AUTOPROP/CHAINROOT/CHAINPROP/SOLO 发 propose_task、SENDER 发 send_to_agent、RECEIVER/SCHEMATARGET/KEEPER 长跑、FAILHELPER 直接 HTTP 400 令节点失败;捕获全部请求体];9106 = WB,挂 `WCW_POOL_GRACE_MS=2000` 缩短宽限窗、config 含白名单角色 `restricted`[openaiTools=['file_read']])。**A5(任务池)**:(1)propose_task→run.taskPool 出 proposed 项、提案者不阻塞;(2)manual 批准→物化并执行(缺省 dependsOn=[提案者])、拒绝→rejected 无节点;(3)auto-capped cap=3 前 3 auto 物化(decidedBy:auto)、总数>8 被拒、链深>2 被拒(CHAIN3 不入池);(4)物化节点 kind:subagent 入账、engine 继承、failurePolicy continue 帮手失败 run 仍 succeeded;(5)收尾竞态:有 proposed→waiting_pool 宽限窗、窗内批准可执行、窗过 expired、run 结束后批准 409「运行已结束…」。**B4(邮箱)**:(1)A→B 请求体含 `[节点 <sender> 消息]` 前缀;(2)双端 progressLog 里程碑(发消息→/收到 消息)+ run.messages 持久化;(3)目标终态→dropped + 将丢弃语义;(4)风暴 cap 逐级(每目标 3、每发送者 8)+ 自发自收拒绝;(5)schema 目标注入体带 JSON 提醒(复用 steerReminder)。**豁免**:白名单角色下 propose_task/send_to_agent 仍被注册(元工具豁免 role.openaiTools)+ 禁嵌套守卫未误杀 spawn_agent 回归) |
| **动态端口** | **workbench-memory(工作台跨会话记忆)**：文件型记忆库 `dataRoot()/memory/{global,project/<projectKey>}/<id>.md`；覆盖起草确认落盘、项目隔离、来源锁定、关系冲突标记、正文/索引预算、伪造围栏中和，以及 Provider/Claude 双引擎真实注入。默认模式每条用户消息轻量扫描当前项目 + 全局元数据、只注入 Top-3，并在零命中时发送机器可读回执；同时验证逐条排除、当前会话关闭、恢复默认、活动流计数与 Claude 最小 `--add-dir` 授权。 |
| **9113-9114** | **mission-driver(第26波b · 任务账本 + until-done 驱动器)**(9113 = 内联 fake[按最后一条 user 消息里第一个未完成里程碑 `[mK]` 驱动:本轮 0 工具→file_write mK.txt、1 工具→mission_update 标 done、≥2→终稿;目标含 STALLMODE 则永回纯文本模拟停滞];9114 = WB,permissionMode bypass)。**A/B** 3 里程碑(file_exists 验收)无人值守跑完:一次 POST /api/chat/stream → mission_complete、3 文件都在、spent.autoTurns==2、自动续跑消息标 source:'mission-driver'、每里程碑有 evidence;**C** 停滞:fake 不推进→连续 3 回合同 digest→state:'stuck'+autoMode='supervised';**D** 预算:maxAutoTurns=2 但 5 里程碑→2 自动回合后 state:'budget_exhausted'+supervised(非报错,进度保留);**E** 非账本会话零行为变化(无 mission 事件、session.mission 仍 null) |
| **9111-9112** | **scheduler-ready-queue(第26波 · 连续就绪队列,去批次屏障)**(9111 = 内联 fake[按任务标记差速:SLOWMARK ~4s / 其余 ~0.25s,纯文本无工具];9112 = WB,concurrency 2)。**A** 判别性中间态:DAG slowA∥fastB→fastC,必须观测到「fastC=succeeded 而 slowA 仍 running」(批次屏障下不可能)+ 总时长≈慢节点而非串行和;**B** 环检测语义保持(a⇄b → run failed + error 含「依赖图存在环」);**C** 静态锁:Promise.all(batch.map) 代码消失、inFlight/raceInFlight 在、环判定门槛为「ready 空且在飞空」 |
| **9118** | **wait-primitive(第28e波 · wait_for 等待原语)**(单 WB 端口,哑 provider 仅过 launch 引擎门,纯 wait DAG 不调用它)。[S] 静态锁:reducer 传 isWaitNode、就绪 wait 节点单列 toArm(不占并发槽)、外壳 arm(queued→waiting+waitStartedAt)/poll(evalWaitCondition)/tick(仅 waiting 时可中断 abortableSleep 防 busy-spin)、wait×worktree 互斥、process 仅信号 0、file 过 guardWorkspacePath、url 过 ssrfCheck+httpGetGuarded、状态文案 waiting:等待条件。[P] normalizeWaitSpec(mode 校验 + timeoutMs[1s,24h]/pollMs[500ms,60s] 夹取 + pid≤1 拒 + 缺 path/url 拒)+ evalWaitCondition 四模式(timer 到点 / file 存在性匹配+护栏拒→failed / process 信号0 存活 / url SSRF 拒→failed·可达→done·连不上→维持等待)。[H] Live:纯 timer wait 节点 arm→waiting→succeeded(零 provider 调用);file wait 中途建文件→succeeded;文件永不建+短 timeout→failed(超时)。reducer 组合锁在 scheduler-reducer.e2e §16(toArm 分拣/anyWaiting 不判环/失败依赖 block/条件 skip) |
| **9116** | **autonomy-grant(第27波 · 自主性授权书)**(单 WB 端口,无 fake provider——授权书路由不触发模型)。三段:**[S] 静态源锁**(/api/autonomy/ 在 header-token 白名单 + 不在 mutating 豁免名单 + 三路由各自 tokenOk 无 body-token 兜底[R-P2-2]、native 消耗点在 gate===block 之前[子集律]、CLI 桥消耗点、runSubAgentCore 无 consumeGrant[R-P1-1]、saveSession/normalizeConfig 不落 autonomyGrants[exec 不持久]、任务账本 digest 无授权字段[不进上下文]、禁 spawn_agent 签发[红线#4]);**[P] 纯逻辑源抽取**(new Function 实跑 grantIssueTierInfo/resolveToolPermissionContext/normalizeGrant/consumeGrant/撤销:tier×entrypoint×path-glob×cmdAllow×net×metachar×scope×TTL×maxUses×revoke×fail-closed 穷举 —— .git/hooks 与 .vscode/tasks.json edit 授权回落[R-P2-1]、文件族空路径 fail-closed[R-P1-2]、前缀边界 buildEVIL 挡粘连、默认禁网 curl 失配、cwd 越界失配、scope=run 隔离);**[H] Live HTTP**(签发主权 body.token===RUNTIME.token 仍 403、exec 无 cmdAllow/spawn_agent 拒收、dry-run 命中文件、grant 不落 session 文件[纯内存]、撤销即时、审计 issued/revoked 留痕) |
| **9120** | **monitor-incremental(第29波 · §29a 增量监控 + §29c 指标)**(单 WB 端口,哑 provider,wait DAG + 手工胖历史快照)。[S] 静态锁:config 键归一、readAgentRunEvents 坏行免疫 + 分页上限、events 路由排在通配 GET 前、node_progress 跳过 gen、digest 视图、run_pool 事件 ≥4 处、单 run GET 内存路径 + 跨会话 404、bumpRunIntervention ≥7 点、failuresByClass 幂等重算、errorClass ≥10 设置点、mission 预算分子/分母落账、intervention logEvent ≥3、ops 端点、两引擎 subagent_usage、前端增量缓存/回落/force 全量/乱序守卫/僵局自愈。[H] Live:digest 字段与瘦身(<20% 全量字节 + 不带 result)、events afterSeq 全量/尾段/幂等重放(断线补播)/越界空/limit+hasMore、坏行注入免疫、三端点无 token 403、错 session 空+404、活跃 run live 叠加、pause 后 digest 即时 paused、run.metrics 干预计数、【验收锁】忠实模拟客户端算法 20 tick(中途触发 settle 制造真实事件流量)增量字节 ≤ 全量 20%(实测 ~11%)、ops 形状 + mission_start 计分母 |
| **9122** | **orchestrate-model-select(第30波 · AI 自主编排按难度选模型)**(单 WB 端口,哑 provider,DAG 物化不执行也能验 node.model)。[S] 静态锁:config agentAutoModelTiering(opt-in)· 三写入点/spawn/池用 resolveNodeModel(带 engine)· propose_task model 通道 · 两引擎注入 buildModelHint(引擎分组)· Claude 钳拆分 · 【不】白名单丢弃(isKnownModelId 已移除)· inherit→空归一 · schema 描述引擎匹配。[P] 纯逻辑:modelCapabilityTier(flash→快/max→强/plus→均衡[对抗轮修]/reasoner→强/标签参与)· resolveNodeModel(显式合法与未列出都尊重原样[消除误杀回归]/inherit→空/角色/tier兜底)· tierModelForNode(引擎感知+池拓 knownModels+排除预设别名,修 provider.models=[] 静默失效)· buildModelHint 引擎分组(Claude 预设别名不进 OpenAI 组)。[H] Live:显式合法/未列出模型原样落盘、inherit→空、省略→空。对抗轮 7 CONFIRMED+6 DOWNGRADED 全修:去白名单丢弃根治回归+假安全+两写入点不一致，引擎分组+钳拆分+tier池拓宽 |
| **9123-9124** | **autonomy-benchmark(第31波 · §5 产品侧三任务基准)**(9123 = 内联 fake[按 session 初始消息任务标记分支:REFACTOR 按 [mK] 驱动 file_write 重构文件+mission_update done;DIGEST file_read 来源->file_write 汇编片段->mission_update done;BUILDFAIL m1 推进后 m2+ 纯文本停滞模拟卡在修复];9124 = WB,permissionMode bypass,mission until-done + budget{maxAutoTurns:12,maxTokens:50000})。**A** REFACTOR 4 里程碑无人值守跑完(mission_complete+4 文件改对);**B** DIGEST 3 里程碑无人值守跑完(3 汇编片段);**C** BUILDFAIL m1 推进后 m2 停滞->state:stuck+autoMode=supervised(无进展自动暂停触发);**§5 产品侧验收** ① 完成率≥2/3(实 2/3) ② 干预≤1次/任务(实 0) ③ 暂停触发率 100%(实 1/1) ④ token 不破预算(autoTurns≤12)。另:autonomy-durability C 段新增 §5 MTTR<30s 时钟断言(实 8647ms) |
| **9125** | **autonomy-shell-sandbox(第31波B · shell 沙箱化 L1)**(单 WB 端口;A 段 require server.js 直接单测 guardFileToolPath 18 断言[全模式 autoexec 拒绝 + 路径变形大小写/尾点/尾空格 + CI 扩展 + `.git/config`/`config.worktree` 的 `core.hooksPath` 绕过封堵 + .gitignore 不误伤/file_edit/delete 对称/只拦写不拦读];B 段起 WB `/api/tools/file_write` 全工具分发验证 6 断言)。L1: `AUTOEXEC_DENYLIST` 从授权书层下沉到 `guardFileToolPath`,bypass/plan/default 全模式覆盖 .git/hooks/.git/config/.github/workflows/.gitlab-ci.yml/Jenkinsfile 等自动执行入口 |
| **9126** | **auth-deny-default(第33波 · 全 GET 面 host 校验 + 声明式 auth 路由表 deny-by-default)**(单 WB 端口,临时 HOME;无 fake provider,直探鉴权门)。A 段顶层 hostAllowed 门(rebinding Host=evil 拦 GET / 与 /api/status 403、body 不含 token、loopback 200);B 段 deny-by-default(未声明 /api/typo -> 403 非 404);C 段 3 个 GET 收紧[agent-roles/agent-workflows/playbooks 原 GET 无 host 门+无 token 门,现 token-browser:浏览器无 token 403/有 token 200/loopback 豁免 200/rebinding+token 仍 403];D 段鉴权级别回归[open(status)/token-browser(sessions,loopback 豁免保持)/token(agent-runs,audit 始终须)/body-token(mission)]。治第29波 backlog #0 + S0 教训 opt-in 名单根因 |
| **9121** | **autonomy-resume(第29波 · §29b 自动恢复分级)**(单 WB 端口,同端口串行 4 次 boot;token 每 boot 重生须重读 runtime.json)。[P] 源抽取 classifyNodeResumeRisk/classifyRunResumeTier:wait/gate(vote|dedupe)/read=safe、exec 一律 manual(worktree 不豁免)、edit 无证据 safe/有 artifacts 或续点写族 ok 步 manual(ok:false 与只读步不算)、run 级任一危险→manual、succeeded 不进 reset 集不拖累、权限面变化→manual、老 run 缺字段跳过该信号。[S] 静态锁:opt-in 默认 false(===true)、boot 挂点在标死之后 fire-and-forget、AUTO_RESUME_MAX=2、崩溃环护栏先落盘 fail-closed、boot 标死写盘防炸、冷 resume/retry 计干预(boot 不计)、resume 清 resumeTier/pendingReview、中断时盖分级戳、permissionModeAtLaunch 存档、run_auto_resume/run_resume_deferred 事件。[H] 三次 boot:①默认关=interrupted 停住只盖戳(零行为变化);②开=安全 run(含上次遗留)自动续跑到 succeeded + autoResumeCount=1 + 事件链,危险 run(exec)停 paused + manual_resume_required(exec_tier) + run_resume_deferred,人工 resume 入口不受限;③autoResumeCount=2 → 降 manual(auto_resume_loop) |
| **9109-9110** | **autonomy-durability(第25波 · 耐久基座:崩溃注入 + 断点续跑 + 幂等写 + 事件日志)**(9109 = fake-openai[FAKE_TOOL_SEQUENCE 三连 file_write + FAKE_STREAM_DELAY_MS 拖慢节点 + FAKE_CAPTURE_DIR 抓续跑提示词];9110 = WB,临时 HOME)。**A** atomicWriteJson 源抽取:20 路并发写同目标→终稿完整 JSON、无 *.tmp 孤儿;**B** 静态锁:原子写调用点 ≥14、全文件手写 tmp 写点=3(白名单豁免:atomicWriteJson 自身/exit 同步 flush/回滚二进制恢复)、persistenceDegraded live 叠加、事件助手 ≥10 发射点、幂等跳过不进变更清单、前端横幅;**C** 杀点1(≥1 工具步骤后 taskkill):重启→run/node=interrupted + interruptedAttempt=1 + continuation 存活→resume→捕获提示词含【断点续跑】+ 首个 file_write 幂等跳过(检查点 a.txt create=1/modify=0)+ run=succeeded + 续点清理 + events seq 严格单调含 run_created/node_start/run_interrupted/run_resumed/node_settled/run_end;**D** 杀点2(node_start 后 0 工具,FAKE_STREAM_DELAY_MS=1500 拉宽窗口):resume 不注入断点标记、照常完成 |
| **9107-9108** | **judge-json-repair(v1.5 · 裁判/质量门 JSON 解析加固 + provider 兜底修复)**(9107 = 内联 fake-openai[按 judge 节点 task 标记分流:JUDGE_BADFIX 吐**精确复刻的生产故障样本**(markdown 表格 + 结尾 ```json 围栏 + summary 含 `未到"fail"级别` 未转义引号 + verdict uncertain)、JUDGE_TRUNC 吐整体截断 JSON、JUDGE_CLEAN 吐干净 JSON、PRO_SIDE/CON_SIDE 吐正反文本;非流式请求 system 含「JSON 修复器」→ 回干净 JSON 并计 GET `/__repairs` 计数];9108 = WB)。**§1 进程内单测**(require server.js 导出 parseStructuredAgentOutput/repairJson):生产故障样本经加固直接解析成功(verdict uncertain·summary 含 fail·findings 存活)+ repairJson 四类各修复(未转义内引号/尾逗号/裸换行/智能引号)+ 幂等 + **合法 JSON 零误伤**(NO-OP;含转义引号与 `"},[]"` 边界内容)+ 整体截断解析层修不动。**§2 集成**(pro/con/judge cross_review DAG 三跑):A) 故障样本 → 解析层已修、**零**修复调用、judge 得确定性 verdict(uncertain→rejected 而非 failed 的解析失败)、run 未被拖垮;B) 截断样本 → **1 次**(bounded)json-repair 修复调用、node.jsonRepaired、judge succeeded、台账 `kind:'aux'`/`note:'json-repair'` 行(11/7 CNY·agentKey=judge);C) 回归干净 JSON → succeeded·零修复调用·台账不新增) |

| **9130-9131** | **interactive-question**(9130 = 内联 OpenAI 兼容 Provider；9131 = WB + fake-claude ask)。双引擎统一 `request_user_input`：Claude 原生兼容事件走文本用户信封并确认送达；Provider 工具调用暂停后收到结构化 `role:tool` 选择再继续；重复回答返回 409；后台提问立即弹出；会话重挂载不重复取消同一问题。 |
| **9132-9133** | **claude-cmdline-guard(cmd8191 防线 · 技能索引顶爆 cmd.exe 8191 事故回归)**(9132 = WB 挂 `WCW_CLAUDE_CMDLINE_BUDGET=4200` 测试缝;9133 = WB 无缝对照;均挂 `WCW_FAKE_CLAUDE`+`WCW_FAKE_ARGV_CAPTURE`,临时 HOME + cwd 项目 4 技能 + ~800 字用户 append + agentTeam)。[A] 单元:`spawnCmdLineLength` 与 `batchSafeSpawn` 真实构造严格同构(等长断言)、`cmdLineBudgetFor` 分档(.cmd 7900/直启 32000/缝覆盖/非 win 0)、`fenceSafeSlice` 栏内切点回退无悬空围栏、`shrinkFencedSection` 栏内截断保闭合/外壳放不下整段丢、`clampAppendWithSkills` 极限压缩围栏配对、`appendTurnPolicies` 政策段恒完整收尾、`classifyClaudeSubagentFailure` 中英文「命令行太长。」→ definitive 不重试;[B] 带缝集成:对抗配置回合正常完成、重建 cmd 整行 ≤ 预算、append 以用户 MARKER 开头 + `</response-language-policy>` 收尾 + 全围栏配对、降级经 stderr「启动守卫」事件 + `meta.cmdlineGuard.degraded` 明细告知、`--agents` 被裁或 JSON 完好;[C] 无缝对照:技能段完整注入、`--agents` 照常、零守卫事件(预算内行为逐字节不变) |
| **动态端口** | **claude-exe-resolve(P1 · cmd8191 根治:npm shim → 真身 claude.exe 解析)**(`getFreePort()` 动态端口,WB 挂 `WCW_FAKE_CLAUDE`,临时 HOME;假 npm 布局 = `claude.cmd` + `node_modules/@anthropic-ai/claude-code/bin/claude.exe`[node.exe 副本,`--version` 探测即过])。[A] 单元:绝对路径 shim 解析出 exe、裸名沿 PATH 解析、无布局/shim 不存在原样返回、非 batch 输入不动、预算 7900→32000 升档(未解析 shim 仍 7900 回退设防)、normalizeConfig 咽喉点替换、memoize 一致;[B] 集成:config.claudePath 指假 shim → /api/status 的 config.claudePath 与健康详情均为 exe(全部消费方经咽喉点一致受益) |
| **动态端口** | **index-dedup(第35波 P2 · 索引去重注入:技能/记忆/编排索引改走 stdin 一次性注入)**(`getFreePort()` 动态端口,WB 挂 `WCW_FAKE_CLAUDE`+`WCW_FAKE_ARGV_CAPTURE`+`WCW_FAKE_STDIN_CAPTURE`+`WCW_FAKE_SID`[resume 保真:回放同一 session id],临时 HOME + 用户技能库 2 技能)。[A] 首轮:stdin `<workbench-context>` 注入技能索引、`meta.indexInjected=true` 带 hash、append 不含技能索引、`<current_user_message>` 定界保留;[B] 次轮同内容:去重跳过(indexInjected=false、hash 不变、stdin 无注入块、recovery history 照常);[C] 启用技能集变化:hash 变→重注(新旧技能都在);[D] 再稳定:恢复跳过;[E] slash 轮:不注入(占首 token)不污染 hash,下轮仍去重 |
| **动态端口** | **agent-node-wrapup(多 Agent 长时运行控制)**。Provider 协作节点在下一迭代边界收到自动 `[编排者插话]` 后正常收尾；忽略指令的长流节点在宽限期后仅自身被中止、并行兄弟继续成功；Claude 工作流节点以持续 `stream-json` stdin 实时收到同一收尾指令并在结果/进度日志/捕获信封三处留证。 |
| **9137-9138** | **agent-workflow-transient-repro**(第36波自 9087/9088 迁出,消除与 agent-workflow-audit-fixes 撞车) |
| **动态端口** | **storage-steward(v1.9 数据管家 · 统一保留策略 + 各仓统计 + sweep)**(A 段 require server.js[临时 RUYI_HOME];B 段 `getFreePort()` 动态端口起 WB)。[A] 单元:normalizeStoragePolicy clamp(越界/非数/缺省)、logs 按文件名日期保留(2020 删/今日留)、真终态 run 事件日志 gzip 归档(原文删+.gz 在+readAgentRunEvents gz 回退全读 3 事件)、paused/新终态不压、webcache 默认不限(尊重"离线无价"设计)/opt-in LRU 删最老、单目标 sweep 不碰它仓、collectStorageStats 各仓 bytes/files、重复 sweep 幂等;[B] 集成:summary 无 token 403/有 token stores 齐、policy 越界 clamp 回显并持久、clean 未知 target 400/无 token 403/target=logs ok |
| **动态端口** | **session-storage-v2(v1.9 第二波 · 会话存储 v2[头+append-only NDJSON 正文]+ 引擎转录 GC)**(A/B 段 require server.js[临时 RUYI_HOME + `WCW_CLAUDE_PROJECTS_DIR` 重定向];C 段 `getFreePort()` 动态端口起 WB)。[A] 存储 v2:legacy 懒迁移(head v2 标记+计数、双正文落盘、v1bak 原文备份)、v2 回读一致+v1bak 自清、快路径 append(前缀字节不动)、零增长 save 不碰正文、前缀改写→全量重写、撕裂尾行物理截断修复(防「焊行」→ corrupt 丢数据回归)、中间行损坏 v1bak 回退/无备份 .corrupt 隔离、**prevbody 慢路径崩溃防线**(收缩中断回滚/增长型中断按计数差异回滚/陈旧快照不恢复顺带清)、deleteSession 全载体清、头是提交点(未提交尾巴按头计数截断)、listSessions 兼容;[B] 转录 GC:dirKey 映射、saveSession 钩子自动登记白名单账本、策略 clamp(负→0/缺省 30)、sweep 全谱(活引用保留/无引用超期删+子代理侧录连带/未超期留/**红线:账本外绝不碰**/账本除名)、0=关不动;[C] 集成:summary 带默认转录策略 30 天、policy 越界 clamp 持久、clean target=engine-transcripts ok |
| **9139-9140** | **artifacts · G 段端口**(第36波自 9007/9008 迁出,消除与 plan-mode 撞车;主段仍 9005-9006) |
| **9142-9143** | **context-window**(第36波自 9021/9022 迁出,消除与 usage-ledger 9020-9022 段撞车) |
| **动态端口** | **boot-resume-parallel(第40波 · boot 中断恢复并发化 + syncRunEventSeq 尾窗化)**(U 段 require server.js[临时 RUYI_HOME];L 段 `getFreePort()` 动态端口起 WB)。[U] 单元:mapPool 保序/全执行/真并发(1<maxInFlight≤limit,wall-clock 反串行证明)、syncRunEventSeq 小文件全读/大文件(>512KB)尾窗==独立全扫/窗内无 seq(巨单行)回落全读/撕裂尾行同旧语义;[L] 集成:6 个 running run(各 ~1MB events)boot 全标 interrupted + run_interrupted 落 seq 1001(大文件尾窗快进精确未错号)、boot 防卡死上界、autoResume(exec-tier→paused+run_resume_deferred / wait-node→autoResumeCount+1 护栏先落盘+run_auto_resume 事件) |
| **动态端口** | **metrics-panel(第40波 · /api/metrics 性能观测面)**(U 段 require server.js[临时 RUYI_HOME];B 段 `getFreePort()` 动态端口起 WB)。[U] 单元:normalizeMetricsPath id 归一化、recordRequestMetric 六桶/环形 300 封顶/slowest ≤8 降序且无会话 id 泄漏、maybeRecordStorageTrend 追点+1h 节流、readStorageTrend 缺文件空史;[B] 集成:无 token 403/有 token 字段齐、buckets 之和==total、/health 不计数(探针不淹没真分布)、storage-trend.json 落盘+再调不追点 |
| **无端口** | **tool-dispatch(第41波 V2.0「立柱」41a/41b · toolCall 表驱动注册表 + guard 声明化行为锁)**(纯 require server.js,不起 WB)。[L1-L5] 行为锁(内省 TOOL_HANDLERS 注册表,非 grep 源码形状):每条目 handler/paths 声明齐整、paths:null 必带 guardNote(忘声明 vs 录在案豁免结构分离)、paths 非 null 的 handler 源必含 guardFileToolPath/guardDownloadDest 调用(archive 漏 guard/desktop_screenshot 越界这类漏审整类收口)、注册表键集===NATIVE_TOOL_PACKS 键集、每键有 tier、edit/exec 级全在册、permission_prompt tier 显式化(原靠 unknown→exec 兜底,行为锁首擒);[B1-B3] 分发行为:未知工具 throw 同形同文、glob 真实分发、远端 provider 越界 file_read 被拒、**project_snapshot 补读闸**(41a 表驱动首擒:file_list 同族都有闸唯独它没有)越界拒/界内照常 |
| **无端口** | **src-reader(第42波 42a · 后端「逻辑全文」统一读取口)**(非测试件,公共 helper)。今天读单体 app/server.js;第43波模块化后自动改读 app/src/manifest.json 清单按序拼接。19 件后端锁测试已迁移(codemod),unit/产品代码零直读残留;盘点与 43 波 go 决策(方案A 有序切片+字节级不变产物)见 docs/STATIC-LOCK-AUDIT.md |
| **LIVE(手工)** | **claude-binary-live(第42波 42b · 真身 claude.exe 冒烟,SKIP 登记手工 node 直跑)**。① resolveClaudeLauncher npm shim→真身 exe;② 直启 --version;③ stream-json 握手(init/result.success/usage/session_id 四要件);④ 权限桥端到端(真 CLI+permissionMode=default→permission_request→逐个批准→tool_result 真 PID 防伪)。**首战擒线上真 bug**:CLI≥2.1 zod union 要 allow 带 updatedInput record,纯批准被 CLI 拒(invalid_union)→ 已修(/api/permission/request 出口回填原始输入,授权书快路径同款) |
| **LIVE(手工)** | **claude-compact-probe-live(第42波 42c · CLI print 模式压缩行为探针,一次性决策件,~$0.5)**。P1:print 模式 /compact 可用(compact_boundary+success);P2+补刀:resume 累积 ~330K 不报错,第三回合 input 仅 294 tokens 且暗号保留 → **CLI print+resume 自管压缩**,44c 缩水为只修子代理重试;haiku 实测窗口 >217K(窗口表按实测不按名义) |
| **动态端口** | **context-compact-v2(第45波 · 上下文压缩 v2)**(fake-openai 扩 FAKE_CONTEXT_400_ONCE/FAKE_RECORD_SUMMARY_DIR;真 WB)。[U] 45d 校准原语(EMA 样本门/clamp/窗口学习只降不升/providerContextWindow 咽喉点);[A] 45a 预算化(小历史单次/超大历史 fit 截断 droppedMiddle/摘要 payload ≤ 预算/fit 不 mutate 调用方/保头保尾);[B] 45b 真回合 400 强压重试(forced_400 事件/回合 ok/重播种落正文/窗口学习落盘);[C] 45c 分类器(over_window 可重试/progress_made 防重放/auth 仍 definitive)。隔离纪律:require 前无条件覆盖 WIN_CLAUDE_WORKBENCH_HOME(本机系统级指向真实根,曾翻车污染) |
| **LIVE(手工)** | **compact-quality-live(第45波45e · 压缩质量评测夹具,SKIP 登记)**。10 事实标记埋入合成历史 → 真调 providerSummaryCall(读真实 config 的 provider 凭据)→ 摘要文本命中计数(确定性,无裁判模型)。验收 ≥8/10。实测基线:deepseek-v4-flash 裸四段式 6/10 → 加保真要求 9/10(prompt 迭代由数据驱动) |
| **基建** | **build.js + app/src/(第43波 V2.0「立柱」· 构建期拼接模块化)**(非测试件)。ruyi-workbench/app/build.js 把 app/src/ 15 个模块按 manifest.json 顺序拼接出 app/server.js 产物(零依赖;tmp+rename 原子写;装载时逐模块首行切点自检)。`--check` = freshness/幂等校验。铁律:声明顺序=原单体、产物无 banner 字节级可复现、切点只许顶层声明边界、运行时永远跑产物。首轮切片 git diff 为空(字节级不变)已证;dev-harness/src-reader.js 逻辑全文 === 产物已证;548 条静态锁零迁移存活。run-all.js 起跑前自动 freshness 检查+重建。发行 overlay 携带 build.js + src/ 保审计面 |

> 第36波前曾有 12 处跨文件端口共用(含 live 件与 dead-port 语义冲突),串行执行下无痛但阻碍未来并行;
> 已全部迁移清零并由 run-all.js 启动审计机械维持。并行化若提上日程:fake 走 env `FAKE_OPENAI_PORT`,
> workbench 走 `--port`,或改用 `free-port.js` 的 `getFreePort()` 动态取端口。

## 新 e2e 检查单

- [ ] 端口取**空闲段**(可用 `node -e` 小脚本或 run-all 审计确认未占用;占用即声明,无需登记)。
- [ ] 临时 `HOME`(tmpdir),开跑清空;spawn env 带数据目录变量。
- [ ] 健康轮询起服务,别裸 sleep 猜时间。
- [ ] 需要 mutating 路由的 UI-token → 从 `runtime.json` 读;body-token 端点走 body。
- [ ] `finally` 里用 `lib/kill-own-tree.js` 的 `killOwnTree` 清理本件 fake + workbench，自有进程身份须可核对，不能按进程名批量终止。
- [ ] 逐条 `PASS/FAIL <label>`;`process.exit(fail?1:0)`。
- [ ] 断言只加不改语义(事件协议纪律);新字段可断言,别断言旧字段被删。
- [ ] 跑两遍确认无端口/临时目录残留导致的偶发。
- [ ] `node dev-harness/run-all.js` 启动时的端口唯一性审计会自动覆盖新件(撞车即红,无需手工登记);端口角色有描述价值时可在上表补一行。
