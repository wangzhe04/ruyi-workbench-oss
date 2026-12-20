# Ruyi 3.1 正式版准备 · 交接（2026-12-17）

> **Windows Preview 4 已完成验收。** 发行候选为 `31b61744`，含视频修复。请先读[发行说明](../../release-notes/v3.1.0-preview.4.md)和[最终证据](../evidence/semantic-retrieval-20261116/preview4-windows-20261217/)。[续接入口](next-session.md)记录了从暂停到验收的变化。下文保留最初交接快照。

> 后续的独立审查、七个分支合并和两项新功能见[续接记录](continuation.md)。下文保留最初交接状态。

本目录记录 2026-12-15 至 12-17 的多 agent 修复轮。分支 `codex/media-reference` 是 3.1 集成线，已推送。
版本号仍是 `3.1.0-preview.2`，没有打标签，也没有发布。

## 一、已经合进集成线的（每项都经过独立审查和复核）

| 分支 | 内容 |
|---|---|
| `codex/ruyi-hyperlink`（快进） | Ruyi HyperLink 三个提交（c0e2bf27、41ab6595、66cd6592） |
| `rel31/hyperlink-fixes` | HyperLink 运行时 13 条审查发现：等待期不持工作区锁、视频回退恢复 overview、选择记录不用硬链接、hyperlink/ 登记进耐久清单与加密普查、项目键区分大小写、代理调用可中断等。**原生模型回合里启用了 HyperLink**（此前每个托管回合都返回 rlink.disabled），`RUYI_HYPERLINK=0`、隐私模式仍可关闭 |
| `rel31/hyperlink-gates` | HyperLink 过发布门：i18n 镜像、工具 schema 预算（改为按需包）、端口审计、复数、工具动词、代理调用摘要 |
| `rel31/e2e-reds` | 8 个红 e2e 全是陈旧测试，无产品缺陷 |
| `rel31/lease-concurrency` | 跨线程整文件覆盖的丢更新、等租约时被看门狗杀、管家工具被工作区锁、挂起成员头阻塞、丢唤醒 |
| `rel31/wizard-refresh` | 向导结束后管家页不刷新；首跑选专用目录后家目录仍全权限 |
| `rel31/wf-editor` | 工作流编辑器草稿保护、运行标题、同角色成员区分、1280×720 按钮被遮、内置模板删除 |
| `rel31/session-missing-body` | 空 body 文件缺失的线程不再被当损坏隐藏 |
| `rel31/media-fixes` | FAT/exFAT 付费结果丢失、Gemini 302、管家代批付费生成、配额退还等 9 条 |
| `rel31/legacy-ports` | 安装包补 LICENSE / THIRD-PARTY-NOTICES / SECURITY / SUPPORT；PowerShell 函数内 `param(` 导致中文乱码 |
| `rel31/steward-scope` | 管家把「严禁调用 X」读成必用 X；新模块 `13l1-steward-resource-scope.js`，文本只能收窄范围 |
| `rel31/auto-delete-gate` | 智能自动档单文件删除、代理/批量删除必问（三轮审查）；SECURITY.md 记已知限制 |
| `rel31/scheduler-outcome` | 定时任务：已产生副作用的不完整回合不再记失败（防三振停用与重跑重复执行），循环停止不再记成功 |
| `rel31/llm-aux-calls` | 过时 LLM 设置：推理模型 temperature 400 自动去掉、辅助调用不再继承 xhigh、Claude 摘要不再卡 8192、陈旧 UI 默认值 |
| `rel31/semantic-first-start` | 全新安装首次 EmbeddingGemma 启动超时与长冷却 |
| 主会话自改 | `36e41ad8` hyperlink_select 归入免工作区锁；`8cd07ef2` HyperLink 按需包只在真的提到 HyperLink 时装载。两处合并冲突解决（06g、09）在合并提交说明里。**这些主会话改动还没经过独立审查，下一步先审。** |

## 二、未完成（已推送为 WIP 分支，未审查，不要直接合）

各分支的任务简报在 `briefs/<key>.md`，已有的审查结论在 `agent-results/wf_fc2286a7-70c.json`。

| 分支 | 状态 |
|---|---|
| `rel31/local-window` | 实现完成；第一轮审查 changes-required（2 major），修补被打断。本机端点不再被抬到 1M 窗口；小窗口下工具结果上限 |
| `rel31/steward-state-display` | 实现完成；审查 changes-required（1 major），修补被打断。管家卡头状态陈旧、多步任务完成后四处状态不一致、左栏分组 |
| `rel31/search-continuation` | 实现中断。线程搜索续搜 409 destination_changed 清空结果 |
| `rel31/steward-decisions-ui` | 实现中断。事项待决显示原始 id / JSON |
| `rel31/privacy-settings-ux` | 实现中断。隐私设置页脚、试运行文案 |
| `rel31/playbooks-nonblocking` | 实现中断。/api/playbooks 慢、首轮 MCP 挂起 |
| `rel31/release-tooling` | 实现中断。ZIP 完整性门、ACC 导入重试、基线标签；与 legacy-ports 已合的打包改动要兼容 |

做法（每个任务）：读 `briefs/<key>.md` → 在分支上继续实现 → **独立 agent 审查**（CLAUDE.md 要求）→ 修补 → 复核 → 合进 `codex/media-reference`。
生成物冲突（server.js、manifest.json、module-contracts.json、module-dependency-graph.*、route-inventory.*、facts.json、README 计数）取集成线一侧后重建：`node ruyi-workbench/app/build.js`、`node dev-harness/module-dependency-graph.js --write`、`node dev-harness/route-inventory.js`。参考脚本 `merge-fix.sh`。

## 三、用户新提的两件事（还没实现）

### 1. 多 Agent 协作互相卡资源（文件、路径），含 HyperLink 下工具资源的动态分配

已完成两路审计，结果在 `agent-results/wf_48d0d82b-576.json`（`audit:lease-map` 每个工具的锁粒度与持有时长、`audit:hyperlink-compute` toolbox-compute 与 Toolbox 自身 GPU 队列的重复排队）。生命周期/排队审计和实测审计没跑完。
下一步：补完这两路审计，然后出改造计划并实现 P0。方向：
- 锁取最细的正确粒度：脚本不再一律锁整个工作区，CLI 节点不再整个生命周期锁目录，从不碰工作区的桥接工具不走「失败即锁整个工作区」的兜底。
- 能用乐观并发（lease-concurrency 已加的跨线程写回执）就不用悲观锁。
- 只在真正执行时持锁；拿不到时非阻塞返回占用者和预计时间，让模型先做别的。
- HyperLink：toolbox-compute 从全局互斥改为按容量准入（显存/设备/队列深度），异步任务提交后即释放，ASR 与动作分池；把排队位置告诉模型。
- 守住原有保证：不丢更新、脚本不互相踩、桌面/浏览器设备独占、GPU 不爆显存。测试用 `resource-lease-concurrency.test.js`、`thread-workspace-concurrency.e2e.js`、`agent-resource-*`、`ruyi-hyperlink*`。

### 2. 单个节点失败会阻塞下游；希望下游子代理或主会话代理判断是否重跑，并可换 provider/模型重跑

设计 workflow 刚启动就停了，没有结果。现状：`failurePolicy` block|continue|retry、`maxRetries`、`dependencyPolicy: all_settled`、`retryNodeId/retryCascade` 持久重跑都已有，但自动重试只能用同一模型，持久重跑不能改 provider/模型，委派结果提示里写死「重试前先问用户」（09-workflow.js）。
建议方案：失败节点只暂停它的下游分支，唤醒主会话代理（或管家）并给结构化失败原因（瞬时/限流/超窗/能力/工具/权限/任务本身）；提供一个运行动作 `retry_node {nodeId, engine?, provider?, model?, taskAmend?}`，复用 retryNodeId/retryCascade；可选节点级 `fallbackModels` 对瞬时与能力类失败自动换模型。换到付费或 CLI 引擎必须走与首次选择相同的确认；每个节点有重跑预算防循环；台账与崩溃续跑要正确。下游子代理侧：`all_settled` 节点可看到上游错误与部分输出，并能请求上游重跑（转给主会话决定）。

## 四、合完之后、发版之前

1. 集成杂务（静态锁现有 5 处红，均为合并造成）：`node dev-harness/facts-generate.js`；README/README_EN 的模块与件数；CSS 载荷锁按 `dev-harness/read-frontend-css.js` 头注流程统一重钉一次；`overlay-payload-lock.static` 登记 `app/src/13l1-steward-resource-scope.js`；`ruyi-hyperlink.e2e.js` 的两处墙钟上界加豁免注释或进独占桶（fixture-home.static）。
2. 对主会话自改与所有合并冲突解决做一次独立集成审查。
3. 安静机器上全量回归：`node dev-harness/run-all.js --parallel 4`（单测阶段对负载敏感）。`work-data-production-restore-encrypted.browser` 在高负载下不稳，必须在安静机器或 Windows CI 上通过一次。
4. 发版：**用 `v3.1.0-preview.4`，不要用 preview.3**——`docs/AGENT-MEDIA-UPDATE.md` 等记录内部宿主已是 3.1.0-preview.3 加 media.5/6/7 叠加包，叠加包按宿主版本精确匹配，同号会让旧叠加包覆盖新文件。完整步骤见 `preview3-runbook.json`（把 3 换成 4）：改版本号（package.json、package-lock 两处、00-boot.js、facts）、`dev-harness/lib/semantic-release-gates.cjs` 的预览版列表与单测、PowerShell 打包（固定 Node v24.14.0 放 PATH 最前、媒体源 sidecar 已备份在 `C:\rp33media`）、`release-package-acceptance.js`、资格证据与 release-gates.json、注释标签、`gh release create --prerelease`。
5. 用户要求的 UX P2 批（`briefs/ux-p2-chat.md`、`briefs/ux-p2-settings.md`）和 LLM 设置第二波（`briefs/llm-wave2.md`：单发摘要上限随窗口、压缩尾部随窗口、产物自检按模型分档）还没开始。

## 五、发布后清理分支（用户要求）

审计结果 `cleanup-audit.json`（每个分支/worktree 的判定与证据，经过对抗核实）。原则：
- 已整合或被取代的 151/SR6/M3/M4/C2 分支与 worktree 可删；脏 worktree 先把未提交改动导出 patch 再删。
- 保留 `origin/macos`（整套 macOS 移植）、`codex/3.2-memory-plan`、唯一的 stash（无关站点源码）。
- `origin/codex/sr6-clean-windows-20261204` 与 `0f629e51`（codex/151-p1-skill-backup）被证据文档引用，删前打 `archive/*` 标签并推送。
- worktree `q31-c0ab478b`（dist/pq-r3 合格安装包，sr7 证据的唯一恢复源）与 `steward-3x-implementation`（dev-harness/ab-results/steward-62）里有被文档引用的被忽略文件，不能 `--force` 删。
- master 是 3.1 线的祖先，可在发版后快进（3.0 时期 master 跟随 preview）。

## 六、工具

- `run-e2e-isolated.js <repo> <outDir> <files...>`：按 run-all 的隔离方式串行跑 e2e，不走单测闸（run-all 每次都先跑全量单测，高负载下会误红）。
- `merge-fix.sh <branch> "<msg>"`：把审查过的修复分支合进集成线，生成物冲突取集成线一侧后重建。
- `agent-results/hyperlink-review.json`：HyperLink 四维审查 19 条（全部核实）。
