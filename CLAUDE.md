# CLAUDE.md —— 给 Claude Code(本机与云端)的项目说明

先读 [CONTRIBUTING.md](CONTRIBUTING.md) 的「五条硬约束」:纯离线可用、`server.js` 零 npm 运行时依赖、clean-room、
**Windows 10/11 为一等目标**、行为变更必须带/更新 e2e。下面只写动手时最容易踩的点。

## 代码形状

- 后端运行产物 `ruyi-workbench/app/server.js` 由 `app/build.js` 把 `app/src/*.js`(按 `manifest.json` 顺序)拼接而成。
  **只改 `app/src/`,改完跑 `node ruyi-workbench/app/build.js`**,产物与 manifest 一起提交。
  CI 用 `build.js --check` 拒绝陈旧产物。
- 前端 `ruyi-workbench/app/public/` 无框架、无构建。
- `dev-harness/` 是离线 e2e 与假件;`dev-harness/unit/*.test.js` 是 `node --test` 快通道。
- 新写 e2e 不要再手抄 `ok()`/失败计数/判定行和假 provider:用 `dev-harness/lib/harness.js`(`createRunner`)与
  `dev-harness/lib/fake-openai-provider.js`(`startFakeProvider` + `textFrames`/`toolCallFrames`/`usageFrame`),用法见两个文件头注与 CONTRIBUTING.md。

## 写新代码先找现成的(都有测试钉着,别再手写一份)

- 按 key 串行的写链:`runKeyedChain(map, key, work)`(00-boot)。
- 新的小 JSON 存储(工作台自己拥有的单文件 JSON)用 `DurableJsonStore.create`(01-config):schema、清洗、坏文件隔离、
  容量、串行原子写、进程缓存都在里面;「坏了就当空、不留 .corrupt」的用 `quarantine: false`,async 路径用 `read()`。
  先例:10 的 context-calibration、06d 的两个导入标记;清册 `durable-state-inventory` 要同步登记。
- 接口失败:`apiFailure(code, params, message, status)`;会话两句常见失败 `apiSessionIdInvalid()` / `apiSessionNotFound()`。
  裸串 `json({ ok:false, error:'…' })` 有只减不增的上限(`unit/api-error-helpers.test.js`)。
- 线程五态:有卡片走 `stewardThreadStateFromCard`,只有会话头走 `stewardThreadStateFromHead`(06i),不要手拼证据键。
  改判据要两边同改:06i `STEWARD_THREAD_STATE_RULES` 与 `public/js/mission-state.js` 的 `RULES` 是同 id、同顺序的判定表,
  `unit/thread-state-differential.test.js` 在整张证据网格上逐格比对两边输出。
- 按 agent CLI(Claude Code;Kimi Code 自 3.4 起停用 `retired`:认得、画得出、不启动、不提供)分叉的知识只住三张表:`01f` `AGENT_CLI_TYPES`(标签、路径、装机候选、起进程、MCP 清单同步)、
  `05` `AGENT_CLI_ADAPTERS`(回合骨架与模型清单、原生压缩、上下文探测等能力)、前端 `public/js/agent-cli-registry.js`。
  归一一律 `normalizeAgentCliType`,不要再写 `x === 'kimi' ? 'kimi' : 'claude'`(`unit/agent-cli-registry*.test.js` 会红)。
- 按服务商线协议(`provider.apiStyle`:chat / responses / anthropic)分叉的知识只住两张表:`04i` `PROVIDER_WIRE_PROTOCOLS`(端点、请求头、
  请求体编码、推理强度、工具、流式/非流式解码、用量归一、落历史字段、400 兼容重打)与前端 `public/js/provider-api-styles.js`;
  Anthropic Messages 的编解码纯函数住 `04i-provider-anthropic.js`(假端点 `dev-harness/lib/fake-anthropic-provider.js`)。调用点一律
  `providerWireProtocol(provider).xxx`,归一用 `normalizeProviderApiStyle`,不要再写 `apiStyle === 'responses' ? …`
  (`unit/provider-wire-protocols.test.js` 会红);流式事件语法有整套特征语料锁(`unit/provider-wire-stream.test.js`)。
- 一家服务怎么连(照写地址、网址参数、密钥放哪、请求头合并、哪些值算密码、config.json 里怎么存)只问 `01w` `ProviderConnection`。
  拼地址的函数收整个服务商对象,别只递 `provider.baseUrl`(`unit/provider-request-differential.test.js` 会红);带密钥的请求走 04h `providerFetch`。
- 新增 exec 档内建工具:决定进不进不可逆账(02f `IRREVERSIBLE_NATIVE_KIND`),否则 `unit/tool-metadata-consistency.test.js` 会红。
- 新模块默认挂在依赖环外:需要调用后加载的模块时走 `*Hooks` 延迟绑定(先例 06j / 13t)。
  强连通分量的规模有上限(`module-dependency-graph.static.e2e.js`)。
- 往 `14-main.js` 的 `module.exports` 加名字前先写直调它的测试:每个导出都须被 `dev-harness/` 或 `ruyi-workbench/tools/`
  引用,总数只减不增(`unit/export-surface.test.js`;刻意的公共接口登记进它的 `PUBLIC_API` 并写理由)。
- 静态锁先断言运行时的值(`require(server.js)` / `import()` public/js 模块 / `require` tools 脚本),只有结构性判据才读源码,
  读时用 `dev-harness/lib/source-slice.js` 的 `constBlock`/`functionBlock`/`bracedBlock`/`sliceBlock`,别手写 `[\s\S]*?` 切片
  (清册与分类见 `docs/architecture/source-text-locks.md`)。

## 提交前的快速检查(与 CI 同序)

功能实现后必须安排独立 agent 做 code review，修复发现的问题并完成相关验证后再提交。后续功能沿用此流程；复核须记录范围、发现和处理结果，不以实现者自查代替。

开发检查使用 Node.js 24（与 CI 和单体 exe 构建目标一致）；Node.js ≥20 仅是应用运行最低版本。

```bash
node dev-harness/syntax-gate.js
node ruyi-workbench/app/build.js --check
node --test "dev-harness/unit/*.test.js"
node dev-harness/run-all.js --fast            # .static 纯静态锁,秒级
node dev-harness/<改动相关>.e2e.js             # 单件:末行 ... E2E: ALL PASS,exit 0
```

## 生成物:改了源码要重算、不要手改

| 生成物 | 重算 | 对应静态门 |
|---|---|---|
| `docs/architecture/route-inventory.{json,md}` | `node dev-harness/route-inventory.js` | `route-inventory.static.e2e.js` |
| `docs/architecture/module-dependency-graph.{json,md}`、`app/src/module-contracts.json` | `node dev-harness/module-dependency-graph.js --write` | `module-dependency-graph.static.e2e.js` |
| `docs/architecture/privacy-egress-inventory.{json,md}`（新加往外连的调用，先在 `dev-harness/lib/egress-places.js` 写明谁收到什么） | `node dev-harness/egress-inventory.js` | `privacy-egress-inventory.static.e2e.js` |
| `facts.json` | `node dev-harness/facts-generate.js` | `facts.static.e2e.js` |

生成物**不记 `app/src` 行号**(锚是模块/符号/路由/所在顶层函数名),增删注释或空行不会让它们漂移,放心加注释;
只有符号、跨模块引用、路由/鉴权或 handler 归属真变了才需要重算(`unit/generated-artifacts-line-stable.test.js` 钉着这条)。
`route-inventory` 与 `facts` 在内容不变时沿用旧 `generatedAt`,重跑不会产生纯时间戳 diff。

## 在云端(Linux 容器)开发

`.claude/hooks/session-start.sh` 在云端会话启动时检查 Node ≥ 20,并把 Chromium 包装成
`--no-sandbox --lang=zh-CN`,通过 `RUYI_E2E_BROWSER` 交给浏览器件(`dev-harness/lib/browser-path.js`)。

- 起服务看界面:`node ruyi-workbench/app/server.js serve`(只监听 127.0.0.1,默认 8765,被占自动顺延)。
  用 `HOME=<临时目录>` 起可避免污染数据目录。页面带 SSE 长连接,Playwright 等 `load` 而不是 `networkidle`。
- 全量回归:`LANG=zh_CN.UTF-8 node dev-harness/run-all.js --parallel 4`(4 核约 25–30 分钟,放后台跑)。
- **Linux 上的历史全量读数不能当作当前豁免清单。** 2026-09 曾实测 402 件约 366 过；这是当时的快照，当前件数以 `facts.json` 为准。当时未过的主要是:
  PowerShell 会话、`.cmd` 启动器、资源管理器、`C:\` 路径、像素基线;root 身份下「只读文件写不进去」一类断言。
  依赖未随开源仓发布的 `realhist-fixtures/` 的件(`observation-recall-*`、`session-notes` 的 [H] 等)缺夹具时 SKIP、不红。**判断回归要和改动前的同环境基线比**,
  须逐条确认是否属于同一环境限制，不要把新失败自动归为平台问题；最终以 Windows CI(`.github/workflows/e2e.yml` 的 `e2e` job)为准。
- 桌面控制（Ruyi Computer Control）位于 `mcp/ai-computer-control`，依赖 pywin32/pyautogui 与真桌面,云端装不上、测不了,改它只能靠 Windows CI。
- 发布打包(`package:offline*`、`build:desktop`)是 PowerShell 脚本,只在 Windows 上跑。
- 本地服务测试还须隔离用户家目录与两个 AppData 位置（`dev-harness/lib/fixture-home.js`）；只设 `RUYI_HOME` 不能隔离全局 CLI 配置。
- 2026-10-16 已在本实施分支修复同一数据根重复 `serve` 干扰待决的问题：第二实例在恢复前明确拒绝，详见 [63 号验收记录](docs/archive/optimization-plan/63-steward-startup-read-contracts.md)。每个并行测试实例仍须使用独立数据根，除非正在专门验证所有权竞争；源码修复不表示安装包已经发布。

## 平台相关代码的写法

- 模型/用户给的路径按 **Windows 形**处理:取文件名用 `path.win32.basename`(它同时认 `\` 与 `/`),
  不要用宿主相关的 `path.basename`。
- 测试收尾杀进程走 `dev-harness/lib/kill-own-tree.js` 的 `killOwnTree`(Windows 按创建时间认子孙,Linux 读 `/proc`),
  不要写 `taskkill /T` 或裸 `child.kill()`。
- 只在非 Windows 执行的断言(`if (process.platform !== 'win32')`)不会被 Windows CI 跑到,改接口形状时要记得同步。
