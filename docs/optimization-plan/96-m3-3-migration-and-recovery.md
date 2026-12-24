# 96 · M3-3 迁移、恢复包与启用 UI

**2026-11-01 本机最新 M3 组合：** Desktop 生命周期/M3 已在真实 Main2bce 基底重建并经独审。R4 原完整 fast4667 unit（4641 PASS、26 SKIP、0 FAIL）和97 static整轮通过；R3原三失败整轮仍RED。四场景38及合成维护14/恢复26/上传20、runtime限定证据保持原R3B身份，不表示完整迁移/恢复GUI/全部family/非空/index/附件完成。本批已集成 Main，产品提交 5d6ae8b162519d385b2aaa80441c228f3aff3adf；Main 原 syntax、build、EOL 与隔离 repo-hygiene 通过，详见[Main 最终检查证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-main-final-checks-20261101.json)。本机Main为 E:/Claude/worktrees/steward-3x-implementation。详见[最新入口98](98-3.1-current-handoff-20261030.md)、[92 §12.56](92-3.1-implementation-handoff.md#1256--desktop-生命周期与-m3-真实-main-组合2026-11-01已集成)与[有限证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-desktop-lifetime-20261101.json)。下方历史批次与旧首红保持原身份。



**2026-10-30 WT 最新批：** 既有会话接力与定时 Playbook 基础产品批已完成有限验证，已提交 `2bb8bdebaaa2112f1b4743a3940da2bd8a7d1783`；应用版本仍为 3.0.1。原完整 fast 失败与分开静态门均如实保留，不能称完整 fast 全绿。范围、原始结果及未完成边界见 [92 §12.53](92-3.1-implementation-handoff.md) 和[有限证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-workflow-20261030.json)。此前本页把这两项称为候选的导航保留为历史，不代表当前状态。


**2026-10-30 已提交深路径原生批（历史批次）：** Windows 深路径绑定目录原生打开修复及永久完整回归已提交 `5a7596b6`，继承已提交的人工正文回收核心 `6d743968`，版本仍 3.0.1。本批 MAIN 冻结输入连续两遍各14项完整维护旅程通过；原完整 fast 一次自然 exit0：4416项 unit 中4390过、26条件跳过、0失败，82静态全过，7项live跳过；语法1370零错、构建及实际仓库卫生通过。独立源码审查、原结果与提交前元数据复核见[92 §12.52](92-3.1-implementation-handoff.md)、[本批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-bound-directory-20261030.json)和[独立复核](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-bound-directory-20261030-review.json)。仅此新批通过，不证明旧现场唯一根因或Desktop普通关闭；完整M3/M4/M5/M6、实际包和跨机仍未完成。该段为原生批当时状态；W/T 最新见 92 §12.53，M4 图片源批尚未合入。

**2026-10-29 来源补证：** 固定 OpenCV＋字体技术集合的 6909 路径已闭合并经独立审查、Terra 最终数据验证，详见 [92 §12.49](92-3.1-implementation-handoff.md) 和[证据](evidence/m4-source-technical-closure-20261029.json)。它不改变本页 M3 未完成结论，也不代表其他运行时来源、二进制对应、许可或媒体执行已验收。最近产品实现仍为下方 C11 批。

**2026-10-29 C11 批进展：** 最终 150 项执行输入连续两遍各 9 PASS，相关实际回归及独审通过。保留两次完整门首红后，窄修测试自身 pending 批次越过缺 key 探针的时序；产品、原断言、500 rows 与时限均不改。修后原完整 fast 实际 exit0：unit 4371 项中 4345 过、26 条件跳过、0 失败，82 静态全过；最终语法 1362 文件零失败、EOL 2166 文本文件/5 项及仓库卫生 70 项均通过；最终独立元数据复核通过，本批独审与标准门已收口。详见 [92 §12.48](92-3.1-implementation-handoff.md) 和[本批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-completed-intent-20261029.json)。下方保留历史身份；完整 M3/3.1、C10、非空 special、encrypted 浏览器、Desktop/M4/M5/M6 与实际安装跨机仍待。

**2026-10-29 最新进展导航：** 本批实现 source 保守诊断退休及真实浏览器 plain 首片；最终输入上两者分别连续两遍 14/3 PASS，相关回归通过。完整 unit 4319 项中4293过/26条件跳过/0失败；静态元数据修正并独审后，原 runOne 当前82件全量复验0失败。早期完整门首红与原 fast exit1保留，不伪称同一进程全绿。合同、独审修复、首红和剩余项见 [92 §12.47](92-3.1-implementation-handoff.md) 与[本批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-source-browser-20261029.json)。上一批 `7bec048c` 的绿灯仅属于上一批身份；完整 M3/3.1、C10/C11、非空 special、encrypted 浏览器矩阵、cold verifier receipts、完整默认 588、M4/M5/M6、实际安装与跨机仍待，版本 3.0.1。以下历史记录保留原日期与结论。

日期：2026-10-24。基线：`415357604f6465f43b377d1d30ff713464a8fa96`。分支：`codex/3.1-completion-plan`。应用仍为 **3.0.1**。

**2026-10-28 最新进展导航：** 本批已接 completed-owned 完成结果的严格退休，以及恢复设置页的服务端文件预算、目标确认和所选新根正在服务的状态，见 [92 §12.46](92-3.1-implementation-handoff.md) 与[本批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-completed-claim-ui-20261028.json)。新实际故障夹具和设置浏览器各两遍通过，维护/restore/upload/cold/runtime 五件相关回归通过，语法 1352 文件零失败；build --check 新鲜，2026-10-29 完整 unit 为 4297 项（4271 过/26 条件跳过/0 失败），82 静态全过。无完成结果 owned 的恢复、真实浏览器驱动生产 restore 全旅程、自动回收、非空 special 及完整 M3-3/3.1 继续。下方下载与更早批次全部保留原历史身份和当时结论，不能据此宣称完整恢复 kernel 已完成。

**2026-10-28 当前结果恢复包下载批（最新）：** 已接 `GET /api/work-data/results/<48hex>/package` 与设置页一键保存，只读当前 authority/proof 有效的结果绑定备份；发送前在同一 opened handle 上核完整 Buffer 的 dev/ino/size/hash，异常路径清零，成功后才写 200。暖运行时且有当前结果才广告 download，冷监听器 false；encrypted target 的包内历史结果不等于本次 restore result。定向 100 项单测通过；最终同一执行输入摘要 `c1602ee1…` 下，维护 14 项、restore 26 项均连续两遍通过，设置浏览器 27 项两遍通过；完整 unit 4277 项中 4253 过、24 条件跳过、0 失败，fast 的 82 静态全过、0 flaky。完整证据见[本批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-package-download-20261028.json)。恢复 kernel、owned crash 接管、完整 restore UI 与非空 special 未完成，M3-3/3.1 未完成。见 [92 §12.45](92-3.1-implementation-handoff.md)；下方为历史快照。

**2026-10-28 后续启动根偏好批：** activation successor 在 serve-ready 后写入 base 外 `<home>/.ruyi/boot-root-v1.json`，再 CAS 消费一次性 TEMP activation；后续无 `RUYI_HOME`/`WIN_CLAUDE_WORKBENCH_HOME` 的普通 serve 已从 restored target 启动，显式 env 永远优先且相同记录不重写。plain/encrypted 最终真实 E2E 连续两遍各 26 断言通过；`doctor --clear-boot-root` 提供精确 receipt CAS 清除，坏记录/alias/identity 不符回退缺省根且不自动改文件。完整 unit 4268 项中 4244 过、24 条件跳过、0 失败。download、恢复 kernel、完整 restore UI 与非空 special 仍待，M3-3/3.1 未完成。见 [92 §12.44](92-3.1-implementation-handoff.md) 与[本批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-boot-root-preference-20261028.json)；下方为历史快照。

**2026-10-28 私有 activation 批：** restore 的私有 successor 已通过一次性 TEMP activation-v1 收据在独立 target 上真实启动并服务，最终字节 E2E 连续两遍各 24 断言通过。收据绑定 job/nonce/cold PID/target identity+authority/source result proof，ready 后 CAS 消费；普通启动不读不写不删。source 持久 result 仍九字段，内存 restartRoot=source，未加入 B3 根偏好。基线 `beed147c`。独立 reviewer 的 post-verify authority 与防回落等发现均已修复并复审关闭，无新增 P0/P1。`download`/`crashClaim` 仍未实现，后续根偏好、恢复 kernel 与完整 UI 旅程仍待。完整标准门与最终身份见 [92 §12.43](92-3.1-implementation-handoff.md) 和[本批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-activation-20261028.json)；下方各段均为历史快照，不表示完整 M3-3/3.1 完成。

**2026-10-27 上一批收口：** M3-3 生产上传/native/host 接线及审查修复已过本批标准门，基线 `ee2e1190`：完整 unit 4099 项 4075 过/24 跳过/0 失败，82 静态全过；生产上传 14 断言连续两遍通过；独审 P0/P1=0。`worker`/`download`/`crashClaim`/`activation` 仍为 false，真实上传→restore 不可达，持久 claim、恢复 kernel、activation 与完整 UI 旅程仍待。见 [92 §12.40](92-3.1-implementation-handoff.md) 与[该批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-production-upload-20261027.json)；下方 §1–9 及上一条 12.39 状态均为历史，不表示完整迁移恢复完成。

2026-10-27继续实施：前批正常959原七角色、父死亡/cold、normal读取组及alias6结论保持。上传123模块候选首次完整正常serve已实际启动，密封上传和八HTTP拒绝场景通过后在job夹具错误码期待处红灯；原Tool1和现场保留，经独审的固定合成进程清理单独通过，不算整门通过。job合同纠错及CIM/native各自严等候选继续，WinPS5嵌套JSON数组的实际语言探针又拦截新候选，未自动重跑。M4固定诊断/技术清册保持，codeload取件原600秒失败、partial保留，新的40项Python内存解析自测实际通过；均不授完整sourceSet或生产ready。最新证据见[92 §12.39](92-3.1-implementation-handoff.md)和[服务与源码工具检查点](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m3-serve-m4-source-tools-20261027.json)。read959整合、故障矩阵、完整恢复kernel/持久claim/下载/激活等继续，下方历史状态不算完整迁移恢复完成。

用户已授权继续多 agent 实施，按批验证、独审后 commit/push；先前“当天收工”的安排已取消。本记录追踪 M3-3，**不将基础模块通过写成迁移或启用 UI 已完成**。合同继续以 [86 §8](86-3.1-completion-and-privacy-roadmap.md)、[93 §4–5](93-m3-1-encrypted-storage-freeze.md)、[94](94-m3-2-encrypted-storage-adapter.md) 为准。

## 1. 首批基础与修复

| 项目 | 已实现范围 | 仍需生产接入 |
|---|---|---|
| `01t-work-data-recovery.js` | 独立于凭据包的口令快照 codec；固定 scrypt/AES-GCM；版本、文件/目录清单、总字节、逐文件 hash、两类独立 master 引用；严格路径和输入预算；返回 Buffer 释放 | 完整树与真实密钥引用发现、一致快照、直接 DPAPI 凭据的可移植表达、新根恢复、NTFS 元数据及恢复后实链验证 |
| `01o-work-data-keys.js` staging | OFF 时显式生成目标独立密钥；已有 master 用原用途本机 DPAPI 重封并往返校验；不读写活动 store/配置/cache | lifecycle 独占、新根冲突判定、目标 key 文件发布；凭据 master 的独立 portable 生命周期 |
| `01u-work-data-transition.js` | generation 准入能力；等现有任务及嵌套操作完成；取消等待；失效 ALS 续调拒绝；不可取消 commit；歧义失败保持 retired | 逐 owner 的生产准入、排空与路径绑定；后台 timer、删除/保留期、缓存以及内部 MCP 子进程都须覆盖 |
| `01v-work-data-manifest.js` | 唯一活动指针文件；隔离候选；严格目录/manifest/UTF-8 验证；exact previous bytes 与 hash 复核；提交失败保留候选和旧根 | Windows 平台持久发布、完整候选内容验证、跨重启候选认领/取消、启动路径选择与自动接续 |
| 通用配置入口 | 所有显式 `workDataEncryptionV1` 值均以 409 + `work_data.encryption_requires_setup` 拒绝；同时返回 `apiCode` | 唯一的本机 lifecycle 入口及启用/关闭 UI |
| 配置变更审计 | logger 等待配置 mutator 与物理写 owner，配置 revision 变化最多重读三轮；不进入 `readConfig`；坏配置/import/vault 变化拒绝 | 此修复已生产接通；未来 mutator 不得 await audit flush，避免自等 |

`01t/01u/01v` 已进入生成服务，但尚未由启用流程调用。没有打开用户开关、迁移真实数据、创建真实恢复包或发布安装包。

手工产品源码 6 文件，新增 558 / 删除 20，净增 538 行；生成 server、manifest 和架构清册另计。测试、研究表和证据不并入产品逻辑增长。

恢复 codec 的 `keyRefs` 仅验证**调用方声明的引用存在**，不能发现实际密文中未声明的引用。默认 256 MiB 是 v1 整包实现的可配置工程预算，预检超限须保留源数据；不是新的业务数据容量，也不代表固定 RAM 上界。JSON/base64/口令字符串不能承诺清零。真实 Windows 同账户重新包装可验证 native DPAPI 路径，不能冒充真实跨账户/跨机器恢复验收。

## 2. 首次失败与独审修复

1. 准入屏障原先在 durable commit 后检查取消，存在指针已提交却放行旧 writer 的窗口。改为 `owner.commit(next, publish)`：取消只在 publish 前生效，开始发布后成功或失败都退役旧进程的准入；失败结果由新进程读真实 manifest 判定。
2. manifest 生成 stage 名时随机数异常会让本地 busy 永久保持；已纳入 try/finally，并验证同候选显式重试。
3. 发布后收到冻结异常时，不能原位写 `commitUncertain`；现统一创建受控异常封装，保留提交歧义。null/string/undefined 异常同样处理。
4. 首轮 HTTP 新断言发现只有 `code` 没有 `apiCode`，通用 `sendError` 返回了通用内部码；修复后保留精确 409 机器码断言。
5. 旧配置回归中的 provider 缩减/清空审计丢失，在基线原服务 + 原测试同环境复现，未放宽原断言或 300 ms 预算。根因是日志先于物理配置写入链排队，随后发布使样本失效；现在等待包括发布的 mutator，再对合法 owner/revision 变化有限重试。
6. 新 foundation E2E 的 `Object.assign(process.env, isolated)` 未删除隔离器明确移除的旧变量，可能继承 `RUYI_TEST_SERVER_JS`。已按返回环境删除缺失变量，再加载生成运行时；不改机器环境。

审查按文件分别由非作者完成，首失败、负控、修后 SHA 及独立探针保留在本批证据中。原配置回归断言全部保留。

## 3. 后续集成的具体约束

- 活动 manifest 是唯一格式/根提交权威；不能先翻活动 config 为 ON 来调用 `ensure()`。使用独立 staged key 和目标 codec，提交后才派生配置镜像。
- 启动恢复放在 `ServerOwnership.acquire` 之后、`ensureDirs` 和全部 boot consumer 之前。`MigrationHooks.recover` 目前在 ensureDirs 后，不能直接把全局切换塞进去。
- 当前 paths、缓存与异步工作会捕获文件身份。单个内存 barrier 不构成生产屏障；提交后的旧进程必须保持 retired，完整的路径/缓存失效或受控重启仍需实接。
- 等待空闲不能调用现有 stop 方法：它们会 abort 正在运行的任务。需关闭新工作准入并允许旧任务完成，包括其待决权限/提问回答及 stop 操作。
- 覆盖配置两条链、全部会话写/变更/笔记链、去抖索引、audit Writable、记忆、管家、scheduler、外部投递、后台任务、迁移 owner。内部 MCP 默认可直接 `toolCall` 写盘，serve 的 OS 锁不能代表子进程写入已排空。
- 41 族主文件之外，覆盖 `.prevbody`、`.v1bak`、事件 `.gz`、隔离损坏件、未完成 staging 和应用管理备份。gzip 内层日志反迁移需同时解封，不能只解外层 binary envelope。
- 迁移采用固定 binding 的严格文本/二进制转换，避免 `createJson` 的 sanitize/default/quarantine 改写旧数据。对逻辑字节做完整 hash 及认证，不能用 stat 作内容证明。
- NTFS 原对象 capsule 依赖 file ID、ADS、ACL 和短名；普通 `fs.cp` 会破坏恢复协议。必须走专用迁移/portable 恢复，不得为“完成”忽略旧备份或删除唯一副本。
- uploads、用户 skill 内容和其它明确 excluded 的工作台数据可能仍是明文；完整恢复包仍须包含所需内容并准确披露保护范围，不能把 41/41 适配器等同于全部媒体已加密。

Windows Node 24.14.1 在实测目录 handle.sync() 返回 EPERM；当前 manifest 默认 publisher 在 rename **之前**明确拒绝，保留旧权威。需专门平台适配后才可称 Windows 切换可用。微软 [MoveFileExW 文档](https://github.com/MicrosoftDocs/sdk-api/blob/docs/sdk-api-src/content/winbase/nf-winbase-movefileexw.md) 给出 WRITE_THROUGH/REPLACE_EXISTING 语义，[目录句柄文档](https://learn.microsoft.com/en-us/windows/win32/fileio/obtaining-a-handle-to-a-directory) 列出可用操作；这两份文档不能代替实际 native 进程死亡/占用/磁盘故障验证，也不构成物理断电保证。

## 4. 验收状态

本批最终验证见[基础证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-foundation.json)：Node 24 全量 unit **3132 项：3106 通过、26 条件跳过、零失败**（Node 报告执行次数，不当作唯一覆盖数）；相关 unit 104 项通过；配置 HTTP、实际 DPAPI 恢复底层组合、实际 DPAPI audit 各连续两遍通过；语法 1225 文件零错，生成服务新鲜。

81 个静态件首轮 80 过、1 个 facts 失败：新增测试后 README 双语计数尚旧。只同步 579 项 E2E / 默认离线 572 项 / 341 组 unit suite，原 facts 断言不变，单件重跑通过；其余 80 件没有修改，不称首轮全部通过。全量默认 572 个离线 E2E、真实跨账户/跨机器恢复、实际包未跑。

旧 76 项 egress 错误集合逐项不变；本片 4 个新词法候选分别登记真实 DPAPI process、ALS 本地 callback 与文件写边界，不将普通子进程/文件写升级成受保护外发。

[41 族研究表](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-storage-catalog-research.json) 只提供路径和 codec 线索，不是可运行迁移闭合；external-bots 的初稿格式标签已按真实 `chunked:true` owner 改正。独立模块的单测、合成故障探针及生成服务组合件，都不能替代完整首次迁移、后台等待/取消、启用 UI、反向关闭、完整恢复与真实升级旅程。**M3-3 继续进行中**；不标整体完成。

## 5. 第二批：本机发布、凭据 staging 与转换桥（2026-10-24）

基线 `c773068c4904ecb322a3edf112bb53a82d88a9dd`。本节更新第 3 节的 Windows publisher 状态；首批失败记录保留。`01w` 已向 manifest 注入固定 native publisher；Windows 本地 NTFS 的原生目录 `FlushFileBuffers` 实测成功，Node 目录 handle 的 EPERM 不能推断为平台不支持。

| 实现 | 验证范围与限制 |
|---|---|
| `01w-work-data-native-publish.js` | 固定 PowerShell/C# 桥；同卷本地 NTFS、严格路径/文件身份、源文件及祖先 guards、发布前后目录 flush、`MoveFileExW(REPLACE_EXISTING | WRITE_THROUGH)` 与目标身份/hash 回读。真实发布、占用、错误与 helper 生命周期已验证；未证明物理断电或整个 shadow 正文的持久性，也不提供恶意同账户 namespace CAS。 |
| `01v` hook 与错误传播 | publisher 在实例创建时捕获；显式注入优先。helper 仍可能运行时向 host 保留 `helperMayStillRun`，不能先释放维护所有权或恢复旧 writer。 |
| `01k` 恢复 staging | 独立持有 DPAPI 解出的 master，认证所有不可变历史凭据记录及 fingerprint；完整解析状态序列化证明，不借用可被 cache.clear 清零的 master。目标保持 instance/记录，重新 DPAPI 包装，不发布活动配置或 vault。该证明不是 raw 文件 CAS，实际配置引用闭合仍由 host 完成。 |
| `01x-work-data-migration-codecs.js` | 41 项描述中 40 项为 codec-only，NTFS capsule 明确专用 owner。固定真实 binding，严格文本/记录/二进制及 gzip 内层转换，校验逻辑原始字节；不 sanitize、修坏数据或覆盖目标。返回 `domainValidation: host-owner-required`。保留副本、未完成 staging、NTFS 对象和完整目录 census 继续接入。 |

独审发现并修复 Windows 混合大小写技能 ID 的 recordId 绑定错误。原 25 项转换单测沿用了描述表，未发现这一点；现在独立捕获 30 个真实整文件 owner 的 binding，30/30 一致，并增加真实 owner 互读及移除修复即失败的负控。原生发布初稿的目标 guard 导致 Win32 5、timeout 早于实际退出及 kill error 被误判为未启动，均保留首次失败并修正；只有无 PID 的真正 spawn 失败才能报告明确未发布。

最终生成运行时的恢复组合由 5 扩到 10 组，连续两遍通过：工作数据与凭据/privacy 两个独立 master、历史凭据、冷 cache 本机 DPAPI 重封、错误口令/损坏包保留所有源字节、实际 manifest 发布/占用重试，以及四种文件原始字节的加密与反向转换。仅测试指针发布和 codec 组合，**没有执行完整生产迁移或真实跨机恢复**。直接 DPAPI 外部机器人凭据没有第三个 master，正在单独实施 portable auxiliary。

修前完整 unit **3181 项执行，3155 通过、26 条件跳过、零失败**；定向 109 项通过；凭据 HTTP E2E 连续两遍通过；语法 1230 文件零错。81 个静态件首轮 80 过、1 个 NDJSON feeder 锁失败：新 publisher 仍逐块 `toString`。修复为在原 8 KiB 限额内保留 Buffer、close 后统一解码；原静态断言保留。修后 native 7 项 unit、生成运行时组合两遍、原失败静态件及 manifest ranges、源码/生成服务语法和构建新鲜检查通过；其余 79 静态件未改，未重跑完整 unit。全部精确身份、独审和负控见[第二批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-native-and-codecs.json)。新增三组 unit suite 后，清册为 579 E2E / 默认离线 572 / 344 unit suite。旧 76 项 egress 错误逐项保留，6 个新词法候选按真实 process/capability/regex 分类，不升级为受保护外发。

下一批正在实施直接 DPAPI 凭据的 typed auxiliary 与内部 MCP 单一 writer 接入。完整 owner 屏障、启动根选择、完整备份/恢复、NTFS 专用迁移和启用/反向关闭 UI 仍未完成；全量默认离线 E2E 与实际包仍待最后集成验收。

## 6. 第三批：直接 DPAPI 凭据 portable auxiliary（2026-10-24）

基线 `0252dfeb47387bf77a294d9b908db6700bb24cdc`。`13y` 为完整工作数据恢复新增专用 snapshot/staging：在原 vault 写 owner 内逐项读取所有本地 DPAPI 行，覆盖 QQ、飞书全部槽、未被连接引用的行和删除墓碑，保留 binding、持久 revision、present。snapshot 给出原文件 descriptor 字节及完整 hash，不复用受环境变量优先级影响的公开读取/导入入口。目标 staging 在首个 native 操作前验证全部行，逐项 DPAPI protect/unprotect 比较，不读取活动目标 store、不建目标目录、不发布任何状态。

`01t` 新写 v2，v1 严格 reader 保留。typed auxiliary 放在文件/master 名称空间之外，由类型/schema、实际 sourcePath/sourceSha256、独立 size/hash 与整份 manifest 绑定；aux 字节计入既有工程预算，返回的 owned Buffer 在 release/失败时清零。直接 DPAPI 账本没有第三个 master。环境变量**引用**仍在真实 `external-bots/state-v1.json`；不导出环境变量值，目标缺失引用继续明确报缺，不回落本地槽。

transport 不凭同名文件推断业务 owner；普通上传文件也可叫 `external-bot-credentials.json`。是否遗漏任何独立 DPAPI 来源，必须由 host 的可信完整 census 与 mandatory conversion 清单判定；攻击者同时删去包中 aux 声明和 payload，不是 transport 能独自发现的来源事实。新接口与包格式没有替代这一生产闭合。

独审复跑 52 项、真实旧 c773068c writer 的非空 v1 包互读通过，丢墓碑/跳 aux hash/跳 DPAPI roundtrip 三个负控均失败。真实生成运行时的新增 8 组 E2E 连续两遍通过，包含完整账本与真实连接 owner、错误口令/篡改不建目标、全部本机 native staging 先于目标 mkdir、新 Node 冷读取和失败释放；旧机器人凭据 E2E 及既有恢复组合也各两遍通过。仅为同账户 native 重封，不能冒充真实跨机验收。

完整 unit **3201 项执行：3175 通过、26 条件跳过、零失败**；定向 52 项通过；1233 文件语法零错、构建新鲜。静态门及精确身份见[第三批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-portable-auxiliary.json)。清册增为 580 E2E / 默认离线 573 / 346 unit suite；egress 仍 286 sources / 701 candidates，旧 76 error IDs 逐项不变，没有新增词法边界。

首次失败保留：旧负控把 version 改为 2，在 v2 中已是合法值，只把该突变改成 `api.VERSION + 1`，原拒绝/KDF 零调用断言不变；晋升测试路径时遗漏第二个源读取和 `node:path` 导入，修后 52 项通过；新 native fixture 的运行时 helper 在隔离前 require 会捕获旧 override，独审要求改到隔离后 lazy require，顺序负控有效。没有改产品行为或放宽断言来迁就夹具。

生产 MCP relay、启动权威与策略派生、NTFS 稳定备份 owner 正在 TEMP 实作和独审。完整迁移、恢复入口和启用 UI 继续推进，默认选择与应用版本仍未改变。

## 7. 第四批：内部 MCP 单一 writer 与启动根权威（2026-10-24）

基线 `d52b9e1f181fa656c4ed5675a42908d10a452e02`。默认内部 MCP 的 stdio 子进程不再恢复配置、创建数据目录或自行执行工具；它把请求转给持有工作目录所有权的 serve。每个主回合、每次子代理尝试分别签发随机执行能力，绑定实际 ChildProcess、session/execution owner 或 workflow runtime/node/attempt/controller。旧管理 token 和会话 ID 不能独自授权该入口；结束、停止及旧 owner 的迟到调用被拒绝。外部 MCP、只读记忆和独立 consumer 使用各自的配置与权限，不继承完整执行能力。

`13ae` 从原 HTTP adapter 提取待办、任务、权限、提问、代理 launch/wait/result 的共享业务服务，内部转发直接调用同一服务。检查点仍归属父回合，CLI 不获得 provider 主回合草稿本权限；子代理不能控制父回合 UI。保留已有信封结算、完整记忆、图片、进度及拒绝回包。`Hooks.run` 尚未接入全宿主维护排空；该批没有完成全 writer 屏障，也没有开放启用按钮。

`01z` 在稳定 base 的 OS 所有权取得后、任何恢复写入前选择活动 generation。manifest 同时决定数据根与工作数据加密模式，配置开关只是镜像：旧 false 不能让加密根写出明文，旧 true 也不能让 plain 根创建密钥。runtime/host discovery 保留在稳定 base，业务 stores 跟随活动根；doctor/install/mcp-config 同样取得 base 所有权。异常 manifest 在 ensureDirs 和启动错误写入前拒绝。无 manifest 保持原有 OFF 路径与模式，不因只读启动创建密钥或活动指针。新根与保留根的私有数据保护同时覆盖大小写路径、未知控制目录、普通文件冒充 generation 及私有对象硬链接；`refreshReserved(owner)` 只更新保留路径事实，不在暖进程重绑定模式。

独审先后发现并修复停止后的 403 提示兼容、外部子进程能力继承、迟到 UI/信封回执、Windows 私有路径大小写与硬链接边界。实际 Kimi ACP 主回合再启动 Claude 子代理的组合件，进一步暴露原 `.cmd` 动态角色提示换行会截断后续 MCP 参数：仅 batch 动态文本参数折叠真实 CR/LF，原 JSON 转义、路径参数和 native launcher 字节保留。实际命令行负控以原源码复现截断，修后 sentinel 不产生、后续参数完整。内部 CLI 对受管资源的直调和嵌套 proxy 继续返回原类型化 `privacy.mcp_native_turn_required`，不会借已有 provider ALS 取得权限，目录仍隐藏该工具。

新增真实生成服务的 CLI 组合件覆盖 Claude/Kimi 主回合各启动实际 exec 节点、真实 stdio MCP、父检查点、权限/提问、待办/任务/已读回执、70017 字符完整记忆与 PNG，以及回合结束后的能力失效；合计15组通过。启动根组合件7组连续两遍，覆盖真实 DPAPI/manifest 准备、加密与 plain 冷启动、坏配置恢复、重复实例、单次 CLI 及坏权威不落盘。两组只证明各自组合范围，不把合成 generation 的冷启动切换称为完整生产迁移。

完整单测首轮3263项：3231通过、26跳过、6失败。旧夹具补充启动根依赖及真实执行能力，保留权限/图片/角色档位断言；旧 Kimi prompt 夹具在基线已有 await 的源码上用同步 VM 包装，独立复现后只改 async/await。静态首轮81件75过6失败，修正业务提取后的源锚、同总数 saveSession 普查、显式 steward 身份门，以及 EOL 和生成视图；最终81件全部通过。最终完整 unit3266项：3240通过、26条件跳过、零失败；1241份脚本语法零错、构建新鲜。精确源码身份、独审与首失败均见[第四批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-single-writer-and-root.json)。

生成图104模块、723边，最大 SCC 仍31，未提高上限；路由181判定点、167鉴权行。清册582 E2E / 默认575离线 / 348 unit suite。外发清册289源、695词法候选，旧76错误ID逐项不变；新增执行能力回环为 local-only，stdio/子进程继续保持原 unknown 分类。完整默认离线、实际安装包、真实跨机恢复未跑。扩大普查中23种相关E2E至少一遍通过；另有 cross-thread-history 的旧六次调用上限断言失败，使用本批基线原生成服务和同一断言精准复现。3656700cf此前已将该合同改为累计字符预算；本批保留该旧断言与原业务，不把这项已有失配称为通过，后续独立迁移验收合同。

完整快照 host、维护等待/排空与新进程接管、NTFS 备份表示转换及 portable 重建、生产首次迁移/反向关闭/恢复与 UI 继续多 agent 实施。默认开关、版本和真实用户数据不变，**M3-3 仍在进行中**。

## 8. 第五批：普通完整快照、维护排空、同机备份表示与设置页（2026-10-24）

基线 `2a4a7189aa05474f8a6127a57bd1df62dddc1a03`。`01aa` 持有完整默认流 census、私有原对象身份/字节 proof 与可清零 Buffer；`01ab` 在 source OS owner 内收集完整 stable base，认证当前与保留 generations 的独立 master、历史凭据引用、privacy、直接 DPAPI auxiliary、非清册文件和空目录。导出前后重验 source，恢复在创建全新不相交目标前完成口令、引用、codec 与本机密钥重封验证；保留所有源字节和失败目标。BOM 历史配置最初漏引用，独立回归先红后修；逻辑 JSON 只剥初始 BOM，raw bytes 不改变。此 profile 仅普通文件默认流和目录名，未捕获普通原生元数据，且明确拒绝未闭合的技能 capsule/稳定控制 owner；不能以普通包通过宣称全部特殊对象 portable 恢复已完成。

`13ag` 全局屏障现已接实际根入口、内部 MCP/业务服务、scheduler/steward/bot 生产者、私有写链、writer backlog 和有限 HTTP 根。暂停新准入后等待实际 owner 和两次稳定 drain；已有任务不 abort，精确绑定的权限/问题/计划/停止回执继续完成。独审补 pretender 私有 chain、运行中 shell/memory owner、真实 pool 待决身份。完整回归另暴露自主 timer 继承已过期 turn/HTTP ALS 而永久拒绝工作，现以 fresh 根准入启动自主唤醒，关闭期的待唤醒在恢复后重发，原监督业务断言和时间预算不变。

`13u` V3 同机 plain/sealed 表示切换与撤回历史保留原 NTFS 对象；中止转换恢复原 wrapper/载荷，提交后撤回资格绑定实际原对象、当前目标与来源历史。新增实际 DPAPI 夹具 5 组检查原 IDs、DATA/ADS、短名、只读、Basic 四时间、可读 owner/group/DACL、24秒延迟与新 Node 终态历史；它使用明确的 manifest-generation receipt seam，未验证实际 manifest 首迁移、Desktop 接管或 portable 重建。旧同机 V2 原生单测/组合回归保留通过证据。

`13ah` 接唯一 setup/controller，先鉴权再处理 setup，普通 GET 也进入有限维护根；签名内部通路保留各自 owner。POST 返回的排队、ready、handoff 均不是加密完成，提交后失败不重开旧 writer。设置页独立于 privacy 渲染，以完整 authority 预检，明确关闭后产生明文；密码不进入 storage，5xx/解析失败保留结果未知。DOM 14 项、实际浏览器 18 项与 1440/768/390 布局通过，无控制台错误或横向溢出。生产冷 worker 尚未接入，worker/upload/download 能力均不假启用；完整首次迁移/关闭/恢复操作流程仍未完成。

最终完整 unit 3376 项执行，3350 pass/26 skip/0 fail；20种相关实际 E2E 通过；81静态最终全过，1260脚本语法零错、生成服务新鲜。初始完整unit3335项有1个监督失败；误把 `run-all --fast` 当静态入口又与另一完整unit重叠，产生同监督失败及另1个生命周期时间失败，这两轮原日志均保留，不称首轮全绿或断言其根因都是负载。监督问题按实际 ALS 根因修复，最终原完整unit与原生命周期用例均过。静态中途75/81，修正两语术语、路由合同生成物、追加 scoped CSS 的载荷hash、overlay漏发新JS；未删断言。原生夹具最初错误地在 OFF 调 ensure 已改为显式 stageNew，旧首败保留。完整身份、独审、负控、运行日志hash与未跑范围见[第五批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-snapshot-maintenance-ui.json)。

图108模块/768边/67前向边/最大SCC31；路由184判定点/171鉴权行。清册585 E2E/默认578离线/356 unit suite。外发294源/735候选，有限重审新源码/边界与overlay新增资源登记，原76错误 ID集合精确不变；仍不是全局外发审阅通过。UI locale 保留旧格式，只追加49键及术语修正；V3 仅额外删冗余 EOF 空行并核对既有词法边界不变。入索引后 EOL 门另发现新增 V2 owner 测试仍是混合换行、helper 多一个 EOF 空行，均只规范 LF/末尾空白，相关27纯用例及原 EOL 门通过，随后已索引全部81静态重跑全过；原首败和规范化前后 SHA 均保留。

继续接生产冷 worker、持久 intent/完成回执、独立新进程校验与重启、特殊 NTFS 备份 portable 重建和上传下载。下一批普通 host 的 Windows 大小写漏密/会话 intrinsic ID别名问题已有独立原始失败及修候选，仍在 TEMP，不混作本批生产实现。全量默认离线、实际包、新安装/升级/回滚、真实跨机恢复均未执行。用户已取消昨日暂停，目标持续推进；**不在此阶段标记 M3-3 或3.1完成**。

## 9. 第六批：冷维护组合、普通 portable 恢复与辅助进程生命周期（2026-10-24）

基线27b1788d。01ad 在唯一 source owner 下创建独立密钥和完整候选，不先翻 config 开关；01ab/01t/01x/13u 接入普通 portable 表达与 settled 空特殊 store，终态历史仅为 source-history-only，不授予旧机器 native ID 撤回资格。恢复对上传原始字节/hash、严格UTF-8、口令、整包和引用闭合完成认证后才创建备份与目标，原 master 丢失也允许恢复到全新不相交根；旧根未知 intent 不被删除或修复。完整非空原对象 capsule、原始 archive/representation/private intent 和同根终态历史转换继续 typed 拒绝。当前不支持的边界必须保留源及准确提示，不能冒充已闭合。

13ai/13aj/01ae/13ak/13al/13am/13an 分别提供私有进程通道、持久意图、完成回执、操作、有限维护 HTTP、进程组合及一次性原生树。意图与回执均绑定真实 authority、备份身份/hash和私有发行凭证，回执不是启动根选择权威；跨进程认领与恢复内核尚未实现。实际 statfs 的 BigInt 可用字节按 device 聚合，累计备份/目标/回执及工程余量，失败/不足拒绝写入；余量不是原子磁盘 reservation。真实 full snapshot 的特殊 owner/result owner 注入及严格 specialCoverage/backup 关联已接。

辅助进程生命周期改为实际 close 后结算；kill 请求、false返回或throw均不是死亡证明。有界2秒仍未 close 时返回 helperMayStillRun 并设置永久进程 latch，迟到 close 不清除。冷操作在实际密钥 owner清洗异常前捕获 uncertainty，并读取全局 native latch，目标 owner继续持有。原深/循环/函数 cause 漏报及01o清洗原因链的问题均有原首红、原断言修后绿与独立源负控。helper独审59项由生命周期11、独立并发/迟到等7、既有凭据19、原密钥owner1、实际全局latch1、操作/迁移20构成，不包括另外三个runtime cause回归。其中两个实际owner故障回归及另外三个runtime回归已晋升永久测试，根4+1定向通过；模拟 EventEmitter/时钟不作为 Windows kill 时序实证。

永久新增两个 E2E 的边界分别为：

- work-data-cold-operations：使用生成运行时、真实 Windows DPAPI、NTFS directory flush/manifest发布/原生身份、OS owner和完整快照；四组实际启用、导出及新根恢复并独立 Node冷读、关闭、再导出两遍通过。只涵盖 settled 空特殊 store；没有执行生产UI完整旅程、非空capsule portable或真实跨机恢复。
- work-data-maintenance-runtime：四情形使用真实 Node PID死亡、私有IPC、named pipe互斥、同端口 tiny HTTP和回执回读；业务操作/flush显式模拟。后继在worker真实退出后仍活跃，正常Job关闭实际回收；仅删Assign的负控真实报 Successor escaped desktop outer Job，runner exit0表示成功检出预期拒绝、确认两自有PID已死且无成功回执，不能记作被删绑定实现通过。最初12秒自然退出使oracle偏弱，最终Job场景撤销自然退出并加绑定barrier，原日志保留。

修复前完整unit（4文件并发）3558执行、3532pass/26skip/0fail，22项串行E2E及81静态已过；这些只对应辅助进程broker修复前的源码身份。修复后最新完整unit（显式4文件并发）3590项执行，3564pass/26条件skip/0fail；22项串行相关E2E全部通过，语法1289文件零错、生成服务新鲜。真实Windows四组业务与四种进程/Job组合按当前源码各两遍通过，移除Assign负控仍精确拒绝且自有PID均回收。最终静态、EOL和diff逐项结果及日志身份见本批证据。最终身份、独审、source负控与原始日志hash见[第六批证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/privacy-m3-3-cold-maintenance.json)。首轮unit3553执行有3fail（旧VM fixture缺新增namespace），仅补三个context字段后原43项与完整3553均绿；新增五个永久故障测试后再验当前完整集。初始focused220项1fail来自TEMP导出基线依赖，现用HEAD精确bracedBlock摘要；原module.exports字节未变。静态首轮80/81，修双语facts计数；入索引EOL首轮新PS误为LF，只有换行转CRLF，负控再次按最终源执行；持久清册新增两面后加密分类静态另有首红，已明确登记其明文控制元数据并重建视图，原断言保留。没有删失败断言或将未执行门记绿。

完整3558首次重验另有两失败：L2收尾1515ms超过原1500ms断言；大索引原RangeError无精确分配栈，隔离也出现大内存后中断自有exec。只读独审发现前一项sync出口刻意保留的pending/timer串入后一项；强制300ms让出实际得到501行（末项sess_plain）而非500，使用有界诊断避免巨量assert差异格式化，原夹具18pass/1fail，修后19pass。永久测试只在首项排空自己的异步batch，原所有字节/安全断言和生产sync语义不变，原两文件隔离3+19通过；最终完整集显式4文件并发，沿用已有runner并发选项，不改产品或CI默认，不把原RangeError分配位置和L2根因猜测写成已证实。最终81静态重验首轮80/81，process-safety的owner数量快照仍为348，新增runtime E2E实际将其增至349；只同步该数量及来源注释，原禁止广泛杀进程、创建时间判据和CDP闸断言均保留。

当前587 E2E/默认580离线/372 unit suite；图116模块/801边/67前向/最大SCC31，无提高上限；路由184/171；durable与freeze均72面，其中41required/31excluded。intent/result为解锁前控制面，operation/authority/备份路径和身份hash/单独恢复目标为明文，口令/master/恢复正文不写其中；不将它们称作无路径或全加密。普通用户工作区生成文件与用户主动导出仍保持外部可读原格式，不因工作数据开关改成密文；内部托管副本及恢复备份包单独按其政策处理。外发302源/756候选，本片14份源码、21新边界及2处旧callback指纹有限重审，旧76错误ID集合完全相同，全局审阅门仍预期exit1。

仍须完成生产适配器configure、恢复内核、跨崩溃认领/恢复、提交前取消自动回收owned shadow、失钥/坏配置/不可读源的恢复入口、全新目标自动激活及后续启动根选择、上传下载、非空原对象portable、Desktop真窗口和完整用户旅程。持锁或tiny只读HTTP不是恢复完成。M3-4/M4候选未计生产，M5/M6原范围保留。完整580默认离线E2E、实际包/升级/回滚、真实平台与真实跨机恢复未执行；版本3.0.1，M3-3和3.1继续实施。

最终独审另发现13u旧原生broker把error/exit当成actual close，live及下一候选的真实源码VM共6个诊断结果确认该缺口；旧脚本断言BUG发生，不称其修后绿。独立修复改为actual close或明确noPID启动失败才结算，2秒未关闭永久记录uncertainty；冷操作入口和显式release读取全局latch，暖启动/最终交接前再拦截，CLI保留OS owner及ref计时器，不强退释放。16项broker和14项owner纯测试、独立11+4项与旧源合同负例通过，原C#文本和module.exports逐字不变，生产configure仍未绑定。新两永久unit只调整默认读源路径，不依赖TEMP；旧三个CLI VM只补实际helper前缀。整合首轮116有两fixture失败：缺新CLI前缀、以及全局latch已在入口可见而正确早拒为0owner；保原全部断言，仅让旧global故障fixture在target acquire时迟到披露真实01j源码的模拟永久latch，继续证明洗cause后1已持target不释放。另新增crypto/capsule入口已见unknown的两用例，证明0额外owner、0备份写、源不变。先116项全绿，后受影响两文件及新增用例再次通过；修后完整门单独记录，不借用修前绿灯。安全持锁并非完整恢复UI。

辅助进程修复后真实进程首轮另有夹具就绪首红：故障注入标记先于异步权威重读完成，期间实际HTTP按合同返回503/status_unavailable且无job，旧checker直接取job.state产生TypeError。真实13am+13al源码的受控纯VM复现并经独审；仅checker在原7秒预算内等待handoff/精确typed503过渡结束，原最终uncertain/error/backup/cancellable、OS排他、进程存活、无后继/无回执和清理断言逐字保留，异常响应和transport错误仍失败，产品四源未再改动。修正后两遍实际进程组合及Job验收通过，保留原失败、纯复现和窄修复身份。

B2 本批的 source tree 为 `6bf5633a810cae5288e445bc4891ab6f96ed5c17`，版本仍 3.0.1；范围及有限证据见 [§12.54](92-3.1-implementation-handoff.md) 和 [B2 证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/m5-bot-progress-r6-delivery-20261030.json)。R5 原 fullfast 仍 RED；R5 unit 与 R6 97 原 static、EOL/hygiene 是分开结果。真实平台未授权或测试，M3/M4/C1–4、retention sealed-fault、M6 和完整默认 613 E2E 仍待；C0/C1 仅候选。

## 10. C1/C2 R5 私有决定 ledger 与 M3 接口（2026-11-01）

本批schema7、签名私有witness、原consumer/权威terminal+claim+receipt/once与unknown不重放见[92 §12.57](92-3.1-implementation-handoff.md#1257--c1c2-私有人类决定与-r5-有限交付2026-11-01)和[有限索引](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/c2-human-decisions-r5-20261101.json)。R4全9和两次完整CLI是原路径fake/direct/encryptionOFF证据；R5只改单static真registry/withEffect组合和三JS EOL，产品371＋真实宿主20逐项等，保守1739闭包有4测试不同。R5非作者独审已GO，允许限定引用原R4 full9及两次完整CLI原记录；独立AST图18＋2preload共20宿主/26边/0未解，加动态SELF/全产品/合成data读取手审。原路径、Windows主机、Node、argv/env及cleanup身份保持；这不是R5新路径actual、不是1739闭包全同，也不是新平台或加密/群/browser验收。新scheduled/EOL/完整fast已按下段原收据完成并经Root回读接受；Main集成、必要最终检查与真实产品commit另记。

R3人工中止精确known worker后的标准永久RED，R4完整unit4770/4744PASS/0FAIL/26SKIP与static95/2FAIL原自动retry整轮RED分开保留。R5 原scheduled全入口137ms通过；短进程CIM creation和actual image未采到，Root按同heldChildProcess自然0、原8项stream/sink及source/Node前后身份作纯source-slice限定接受。processCimCreationCaptured=false、processCimActualImageCaptured=false保留，原观察HOLD不抹不retrofill、不当native所有权证明。原EOL2298、syntax1438/0、build freshness通过。新原完整fast --fast --parallel4 自然exit/close0、双EOF/sinks齐，425.152s；unit4770（4744PASS、0FAIL、0cancel、26SKIP、0todo），97static全PASS、0known/unexpected/flaky、7liveSKIP，无原runner重试/TIMEOUT/ENOBUFS/自动重建。原CIM PID8236/creation/image与post12051/private/default/tree9fd/Node/guard核对通过。原runOne合并每case stdout/stderr，只有outer streams分别观测；不称所有OS/kernel后代关闭。旧R3人工stop/R4两static自动retry/R7整轮RED仍永久保留；这些新门是R5候选，不改记Main新实际。

M3已提交产品/190归档保持，不以旧C2整树metadata覆盖。直接DPAPI auxiliary、完整family转换/source/key/claim/GUI恢复边界不放宽，volatile payload不从恢复ledger重造。M4 仅收进度与首红：R4 原600000ms首红 media.stage_cleanup_unknown，没有原自然 exit/EOF/owner连续关闭证明；源码诊断指出 primary JSON 缺口和 guard 成本，但唯一 actual 根因未定。受控 teardown 因当前 PID3780/parent67820无原身份匹配而未执行，不能记正常退出或 unknown 恢复；旧 partial 永不 adopt/reuse。M4R5新源修复仍独立候选，不在本批产品晋升。M3 encrypted GUI 源码独审为条件通过，仍待真实 C2 Main 对齐、新freeze及两次actual；N1 非空设计 DESIGN.json 的 SHA-256 为53bbd011ad732456491c68635ac459ae39a4d9e12631c4269d3cf67319cb92e5，八个生产接线缺口、all families/附件/retention等继续，未由本批完成。

本批范围只含 fake 官方协议＋fake 模型、encryption OFF、direct owner。不是 group、DPAPI/加密组合、browser、真实 QQ/飞书平台或真实用户验收；C3/C4、retention sealed-fault 与完整 C/M5 仍未完成，3.1 未完成、未发布。86 的 M3 非空生产迁移/all families/附件/索引/retention、M4 corresponding source/build/notices/legal/ready/三provider preview=final wire/browser Send/Steer/取消超时TTL来源变化/DPAPI备份迁移冷启/PDF/Office/video、M5真实平台、M6安装升级中断恢复回退跨账户跨机与完整默认E2E范围均不减。ASR、严格 CLI/VM/namespace 暂缓，M2-5取消裁决保留。

**Main 已集成更新（2026-11-01）：** 上方准备态null及待集成措辞为晋升前历史记录，原有限CAS快照不改。真实 C2 产品提交 `7715e999b95d1365003e8781ee7d3b77773b20b8`、tree `f8b4c51b0fe1ab54053647fc8da3294f2d9ac563` 已集成并推送。Main 最终原 syntax1438/0、build freshness、EOL2299、隔离 repo-hygiene23525ms 均自然0，outer双EOF/sink齐，Root已回读接受；见[Main最终四门证据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/c2-main-final-checks-20261101.json)。ENOBUFS与ENAMETOOLONG属于自编外层集成工具首红，不是原门失败或重跑。原R5完整fast和限定R4 actual仍保原候选身份，不改记Main新跑。版本仍3.0.1，无formal release；后续以真实Main对齐M3 GUI/M4 R5，各自freeze和actual按Root授权推进。
