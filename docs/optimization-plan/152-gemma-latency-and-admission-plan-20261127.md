# 152 · EmbeddingGemma 记忆注入与会话检索：速度与识别质量方案（2026-11-27）

本文是给实现者的工作单。目标分支 `codex/3.1-unified-20261126`，**所有行号以提交 `9c0e1d8f` 为准**（worktree 在 `C:/r31-unified-20261126`，另有 agent 在上面持续提交，动手前先 rebase 并重新核对行号）。上游文档：[151](151-3.1-pre-release-master-plan-20261118.md) §8.40–8.47、[147](147-3.1-semantic-retrieval-and-recovery.md)。

每条事实后面标了来源：**〔证〕** 分支里已有的证据文件，**〔测〕** 本次直接加载包内模型量到的，**〔读〕** 从代码读出来、没有单独跑实验。标〔读〕的结论，实现前先写一个会红的测试把它钉住。

## 0. 结论先行

用户感到慢、感到「认不出」，主要不是模型慢或模型差，是三处结构问题：

1. **Gemma 的文档向量只在用户请求里边查边算，不做后台编码，也不落盘。** 重启即清空。
2. **发送前的记忆预检没有截止时间**，会等全部记忆头编完才发消息；向量缓存又按会话隔离，每个新会话都要重来一遍。
3. **准入只看绝对余弦 ≥0.70**，而这个模型的分数整体挤在高位，无关文本的最高分也能到 0.65–0.76。

第一批（L0–L5）只动管线，不动冻结的 worker、不改准入策略，预期把「首条消息等 16 秒」降到 0.5 秒以内，把「重启后要预热几分钟才有完整语义覆盖」变成后台一次性付清。第二批改准入判据，第三批重新冻结 worker 换线程数，第四批处理规模上限。

## 1. 现状与证据

### 1.1 分支已有的证据

| 项 | 数值 | 出处 |
|---|---|---|
| 记忆预检，128 条短记忆头，向量未缓存 | 16.3–16.7 s（三次） | 〔证〕`evidence/semantic-retrieval-20261116/memory-send-128-full-local-20261127.json` 的 `firstEncodeMs` |
| 同上，向量已缓存（仍要编码查询） | 中位 288 ms，p95 300 ms | 同上 `cachedMs` |
| 会话搜索，1000 片段热缓存，两核 | 中位 778 ms，p95 1003 ms；目标 500 ms | 〔证〕151 §8.47 |
| 热查询构成 | 原文读取与核验 302 ms，扫描索引 122 ms，查询编码 95 ms | 〔证〕151 §8.46 |
| 1000 片段从冷到全缓存 | 约 300 s（靠反复发查询预热） | 〔证〕151 §8.43、§8.45 |
| SR2 盲测 | 136 道正例找回 50；漏掉的 86 道里 66 道是语义超时返回空，其中 64 道在纯向量前五 | 〔证〕151 §8.43 |
| H2b 误召回 | 无关闲聊 0.7275，高于三个正确项 0.7075 / 0.7227 / 0.7232 | 〔证〕151 §8.40–8.41 |

### 1.2 本次直接测模型

方法见附录 A。机器 Ryzen 5 5500（6 核 12 线程），Node 24.14.0，测时整机负载 27–39%，**绝对值偏大，只看相对关系**。

单条推理耗时（中位，物理批量 1）：

| 文本 | token | 1 线程 | 2 线程（现状） | 4 线程 | 6 线程 |
|---|---|---|---|---|---|
| 8 字查询 | 16 | 102 ms | 61 ms | 31 ms | 32 ms |
| 24 字查询 | 28 | 127 ms | 79 ms | 41 ms | 41 ms |
| 96 字分片 | 54 | 201 ms | 125 ms | 63 ms | 57 ms |
| 192 字分片 | 84 | 302 ms | 185 ms | 100 ms | 87 ms |
| 384 字分片 | 160 | 541 ms | 318 ms | 182 ms | 162 ms |
| 768 字分片 | 336 | 1169 ms | 643 ms | 397 ms | 366 ms |

- 2 线程与 4 线程对同一批文本的输出向量**逐位相同**（5 条文本，`maxAbs = 0`）。〔测〕
- 批量推理没有收益：4 条一批每条 112 ms，逐条 114 ms；16 条一批反而更慢。批内与单条的向量一致（余弦 1.000000）。〔测〕
- 16.47 s ÷ 128 ≈ 129 ms/条，与 2 线程 96 字分片的 125 ms 吻合：**首次发送的时间几乎全是推理**，不是回验或 I/O。
- 耗时近似「固定约 35 ms + 每 token 约 1.8 ms」（2 线程）。按有效新字符算：96 字／重叠 16 是 640 字/秒，384 字／重叠 16 是 1157 字/秒。

分数分布（128 条合成记忆头，17 条查询，直接算余弦，**没有走产品路径**，逐条见附录 B）：

| | 最高分 | 最高分相对全池的 z 值 | 第一名减第二名 |
|---|---|---|---|
| 11 条有答案 | 0.755–0.821 | 4.5–7.9 | 0.069–0.177 |
| 6 条无答案 | 0.564–0.764 | 1.7–2.9 | 0.000–0.013 |

无答案的「继续」最高分 0.764、「你好」0.701，都过了 0.70；真命中「忘记登录口令怎么办」只有 0.755。绝对分数分不开，z 值在这个样本上完全分开。另外两个否定结果：记忆头改用 `title: 名称 | text: 描述` 后分数与 z 值都更低；MRL 截到 256 维排序不变但分数整体上移。

### 1.3 从代码读出的事实

| 编号 | 事实 | 位置 |
|---|---|---|
| F1 | 后台编码单元遇到 Gemma 直接标记完成并返回，注释写「Gemma 研究路径不落持久向量」 | `13ap-session-fulltext-index.js:1177` |
| F2 | 请求内取持久向量的开关对 Gemma 关闭 | `13ap:612`（`vectorsOn=…&&!gemmaMethod`）、`06ha-semantic-retrieval.js:96` |
| F3 | 发送预检调 `rank` 时上下文不带 `deadline` | `06d-memory-domain.js:3069-3070` |
| F4 | 自动路径的截止时间取 `Number.MAX_SAFE_INTEGER`，并带 `waitForCompletion:true` | `06hc-memory-semantic.js:247`、`:264` |
| F5 | 记忆路径的 scopeId 含会话 id，文档缓存键含 scopeId；字段 identity 里的 `sourceId` 与 `epoch` 也含 scopeId | `06d:3070`、`06ha:60`、`:92`、`06hc` 的 `identity={sourceId:JSON.stringify([scopeId,key]),…,epoch:scopeId,…}` |
| F6 | 客户端同一时刻只允许一发编码，忙时立即回 `overloaded`；调用方每 25 ms（8 次后 100 ms）轮询重试 | `06hb-semantic-runtime.js:58`、`06ha:127-137` |
| F7 | 客户端编码计时器到点即 `stop('timeout')`，杀 worker 并进冷却（30 s 起倍增） | `06hb:58`、`:40`、`:47`；151 第 57 行已登记为「待做」 |
| F8 | 准入是「按分数取前 K，逐条判 `score >= 0.70`」，没有相对判据；自动路径以 `explicitMemory:true` 走，最多 3 条，合并时再要求与最高分相差不超过 0.035 | `06ha:219`、`:326-336`、`:355`；`06hc:183-196` |
| F9 | 记忆头的语义文本是 `[id, name, description(≤400), coresummary‖description(≤520), type]`，没有 coresummary 时 **description 出现两次** | `06d-memory-domain.js:334-335` |
| F10 | 自动路径只取「前 128 条记忆头里、能整条放进 128 个分片的前缀」 | `06hc:227-240` |
| F11 | Gemma 的语义候选池上限 4096 个窗口；策略评估对超过 4096 行直接抛 `composite.request_invalid` | `13ap:9`、`:612`、`:639`；`06ha:228`、`:390` |
| F12 | worker 线程数、最大 token、分片长度都写在 SPEC 里并进了模型指纹；worker 源码不在工作树，在归档包里 | `resources/gemma2/embeddinggemma2-live-contract.cjs` 的 `SPEC`；`dev-harness/archive/semantic-research-d5d3caff.tar.gz` |
| F13 | 现有会话向量存储按会话落 `vectors.json`（与分片同一 WorkDataStore 载体，加密档同样密封），键含内容修订与窗口坐标，Float32 打包 | `13ap:306-334`、`:229`、`:1124-1167` |
| F14 | 产品里注册的语义后端只有 gemma2 一个；旧的持久向量路径现在只被测试里的假模型走到 | `06hb:94` |

## 2. 根因归纳

| 现象 | 根因 | 对应工作包 |
|---|---|---|
| 首条消息卡十几秒 | F3、F4：预检无上限地等文档编码 | L1 |
| 每个新会话再卡一次 | F5：向量缓存按会话隔离 | L2 |
| 重启后语义「部分覆盖」、要预热几分钟 | F1、F2：不做后台编码、不落盘 | L4 |
| SR2 大面积「超时返回空」 | 同上，叠加 1 秒时间片 | L4 |
| 负载下「语义检索暂不可用」30 秒 | F6、F7：轮询抢占加超时即杀 | L5 |
| 无关记忆被注入、H2b 误召回 | F8：绝对阈值 | Q1–Q3 |
| 记忆多了以后只有前十几条参与语义 | F9、F10 | L3、L2 |
| 编码慢 | 2 线程；96 字分片的固定开销占比高 | W1、W3 |
| 库大了永远凑不齐完整候选池 | F11 | S1、S2 |

## 3. 目标与验收口径

参考机为上面那台，两核受限的口径沿用 151 §8.45 的做法。数值是目标，不是已达成的结果。

| 指标 | 现状 | 第一批后 | 第三批后 |
|---|---|---|---|
| 发送预检，128 条记忆头，向量未就绪 | 16.5 s | ≤ 软上限 + 100 ms（默认软上限 400 ms），退回关键词基线并如实标记 | 同左 |
| 发送预检，向量已就绪 | 288 ms | ≤ 250 ms（L0 量完构成后再定是否压到 150 ms） | 再减约 30 ms |
| 同项目新开会话的首次预检，文档编码次数 | 128 | 0 | 0 |
| 重启后会话搜索达到完整覆盖 | 约 300 s 预热 | 后台编完之后，重启后前 3 次查询内完整，请求内文档编码 0 次 | 同左 |
| 1000 片段后台编码总时长（空闲） | 不做 | 约 3 分钟（按单片耗时推算，未实测） | 约 2 分钟 |
| 因软超时触发的 worker 回收 | 会发生 | 0 | 0 |
| 会话搜索热查询 p95 | 1003 ms | 本方案不保证达到 500 ms，见 §8 | — |

第二批的验收口径在 Q1 里定，不在这里预先写阈值。

## 4. 不能破坏的约束

1. `CLAUDE.md` 与 `CONTRIBUTING.md` 的硬约束照旧：只改 `app/src/`，改完跑 `build.js`；`server.js` 零 npm 运行时依赖；行为变更带 e2e；功能实现后安排独立 agent 做 code review，记录范围、发现和处理结果。
2. **披露前的回验一条不能少。** 本方案新增的后台编码只把向量放进进程内缓存或工作台自己的索引目录，不向任何 provider 披露；每个消费方在使用分数前仍走自己现有的 `check` / `beforeVerify` / `verifyField`。
3. **Gemma 分数证据仍绑定原文。** `sealScoreEvidence` 要求每个有向量的行带 `encodedText` 字符串，`assertScore` 比对它。落盘向量必须在取用时重新拿到原文并校验，不能放宽这两处。
4. 语义关闭时删除落盘向量（`purgeVectorsUnit` 已有）；删会话只清该会话向量；工作数据加密开启时向量文件同样密封。
5. 不引入空闲卸载（`06hb` 的 `stop('idle')` 明确禁止）。
6. V7 R3 题集已消费，只能当开发集。任何准入阈值的验收都要新的冻结题集。
7. 每个并行测试实例用独立数据根并隔离家目录（`dev-harness/lib/fixture-home.js`）；收尾只杀自己 spawn 的进程（`kill-own-tree.js`）。

## 5. 第一批：管线（不动冻结件，不改准入策略）

### L0 先量后改

**做什么**

1. 用真实模型复现 §1.1 的三组基线，存成证据 JSON，作为之后每个包的对照。真实模型的接法见附录 A.2。
2. 给已缓存的记忆预检（288 ms）做一次分段计时：查询编码、`check()` 调用次数与累计耗时、`request.evaluate`、其余。按代码数，一次预检里 `check('finish')` 大约被调 12–15 次（06ha 编码前后、06hb 的 `guard` 前后、`beforeVerify` 的 start／resolved／finish、每个入选字段的 `verifyField`），每次都取一遍 `memorySnapshotToken`（5 个 stat）并做两次执行权复核。〔读〕**这是推断，量完才知道是不是大头。**

**验收**：证据文件含每段的中位与 p95；若 `check()` 累计超过 100 ms，另开 L6（合并相邻回验）并先写设计，不在本批里顺手改。

### L1 发送预检有界

**现状**：F3、F4。

**改法**

1. `06d-memory-domain.js:3069` 给 `rank` 的上下文加 `deadline: Date.now() + MEMORY_SEND_SEMANTIC_BUDGET_MS`。常量默认 400，放在 `01c-runtime-flags.js` 的记忆旋钮旁边，是否做成配置键见拍板点 D4。
2. `06hc-memory-semantic.js:247` 去掉 `Number.MAX_SAFE_INTEGER`：自动路径的截止时间取「调用方给的 deadline」，没给时取 `Date.now()+400`，不允许无限。
3. L2 落地后，自动路径传 `maxEncodeDocuments: 0`，请求内只编码查询，文档向量全靠后台（与界面线程搜索的 `deferDocumentEncoding` 同一思路，`13ap:613`、`:809`）。L2 落地前先保留请求内编码，但受上面的截止时间约束。
4. 覆盖不全时沿用现有分支 `if (automaticBaseline && scored.status !== 'ready') return fallback(scored.status)`（`06hc:271`），返回关键词基线并带 `fallback`；同时触发 L2 的后台预编码并把本项目标为优先。

**陷阱**

- `06ha:120` 在 `waitForSend` 时把 `budgetMs` 设为 8000，但传给 06hb 的 `deadline` 是 `finishDeadline`，06hb 取两者较小值做**硬**计时器（`06hb:57`）。截止时间变短以后，一发查询编码越线就会触发 F7 杀 worker。**L1 必须和 L5b 一起合入**，或者在 06ha 里把交给 06hb 的看门狗期限与调用方的软期限分开传。
- `prepare` 的 250 ms 预算不变：模型还在加载时直接退基线。
- 尾标与隐藏回执已有「基础结果」文案（151 第 74 行），确认 `partial`／`timeout` 两种状态都走到它。

**测试**

- `dev-harness/unit/memory-semantic.test.js`：假运行时每条文档编码 130 ms（虚拟时钟写法照 `unit/semantic-budget-progress.test.js` 的 `virtualClock`），128 条未缓存记忆头，断言 `rank` 在软上限 +100 ms 内返回、结果等于基线、`semantic.status` 与 `fallback` 如实。**这条先写，改之前应当红。**
- `dev-harness/memory-preflight-snapshot.e2e.js` 补一条同形断言。
- 现有 `unit/semantic-budget-progress.test.js` 里「send preflight … waits through worker contention and all batches」这条的预期要改：等的是队列里的查询编码，不再是全部文档批次。

### L2 记忆头向量：跨会话共用，后台预编码

**现状**：F5、F10。每个会话各有一份文档向量；没有任何预编码。

**改法**

1. **文档向量键与会话脱钩。**
   - `06ha` 的 `score` 增加可选项 `documentScopeId`：只用于文档缓存键（`:92` 的 `keys`）和文档编码时交给运行时与 `codecProof.verify` 的 scope。查询键、`sealScoreEvidence`、策略的 `windowContext` 仍用每会话的 `scopeId`。
   - `06hc` 给 `request.addField` 传 `identityForWindow`（`06ha:393-394` 已支持），产出与会话无关的编码 identity，例如 `['memory-header-v1', key, memoryVersion, sha256(text), start, end]`。字段 identity（`sourceId`、`epoch`）不动，它们是策略的来源绑定。
   - 记忆路径的 `documentScopeId` 用进程内常量（例如 `'memory-headers'`）。自动注入与显式检索（`06d:995`）共用。
   - 安全论证写进代码注释：缓存键含文本本身，拿不出相同文本的调用方不可能命中；记忆评分器是独立实例（`06hc:324`），不会与会话搜索混用。
2. **抽出共用的分片函数。** 现在 96／16 的切分循环在 `06hc` 里有两份（`:31-38`、`:231-235`），再加后台就是三份。抽成一个 `headerFragments(registry, {maxHeaders, maxFragments})`，自动路径、显式路径、后台预编码共用，保证文本与 identity 逐字一致。
3. **评分器增加只编码不打分的入口。** `SemanticRetrieval.create()` 返回值加 `prime(docs, {documentScopeId, identities, owners, resolveTexts, beforeEncode, signal, deadline, maxEncodeDocuments})`，与 `score` 共用同一段文档编码循环、同一套 `cacheGeneration` 与 codec token 逻辑，返回 `{cached, encoded, total, status}`。把 `score` 里 `:168-194` 的循环提成内部函数即可。
4. **后台预编码驱动。** 新模块（建议 `06hd-memory-semantic-prewarm.js`，挂在依赖环外，对外用 `MemorySemanticHooks.prewarm(cwd, {urgent})`，按 `CLAUDE.md` 的 `*Hooks` 延迟绑定）：
   - 触发点：① `resolveMemoryPreflight` 发现覆盖不全时（urgent）；② 记忆库写入之后（`memoryLibraryWriteGeneration` 递增处，去抖 2 s）；③ 语义运行时预热完成后对 global 范围跑一次（`13-http-router.js:2060` 之后）。
   - 每个 cwd 单飞，用 `runKeyedChain`。
   - 每批 1 条，批间让 50 ms；用 L5 的 `background` 优先级。总量上限 512 个分片。
   - 每批之前复核：语义仍开启（`memoryVectorRecallEnabled(config)` 且 `semanticRetrievalV1 !== false`）、库快照令牌未变（`memorySnapshotToken(cwd,{usage:false}).library`，变了就按新注册表重来）、本批文件 stat 未变（沿用 `memoryStatBaseline` 一类现成工具）。工作数据锁定或隐私准备停止时立即收工，异常走 `SemanticFailurePolicy` 的分类。
   - 不需要会话执行权：它不披露任何东西。
5. **放宽分片上限。** 自动路径的分片上限从 128 提到 512（`06hc:233` 与 `maxRows:128`），记忆头上限仍是 128。理由：请求内不再编码文档，512 个向量的打分是毫秒级；真实记忆头经 L3 去重后平均 2–5 个分片，128 个分片只够十几到几十条。覆盖字段 `fragmentLimit` 同步改。
6. **记忆被删或改写时忘掉旧向量。** `score`／`prime` 传 `owners`（记忆键），删除与改写处调评分器的 `forget(owner)`（`06ha:48` 已有）。

**不做**：记忆头向量不落盘（拍板点 D3）。量小，后台重编一遍 512 个分片在 2 线程下约一分半钟（按单片 125 ms 加批间 50 ms 推算），换来的是不必新增一个持久存储及其加密、清册登记。

**测试**

- 单测：同一评分器、两个不同会话 scope、同一批记忆头，第二个会话的文档编码次数为 0；改一条记忆后只重编那一条的分片；`forget` 后不再命中。
- 单测：`prime` 与 `score` 对同一输入产生相同的缓存键（先 `prime` 再 `score`，文档编码 0 次）。
- 单测：库快照令牌在批间变化时，后台驱动丢弃在途结果并重来；语义关闭时停止。
- `unit/semantic-gemma2-memory-observation.test.js` 与证据里写死的 128 需要跟着改。
- 真实模型：复现 `memory-send-128` 的口径，新增两列——同进程第二个会话的首次预检、预编码完成后的首次预检。

**生成物**：新模块与新的跨模块引用需要重跑 `module-dependency-graph.js --write`、`facts-generate.js`；若往 `14-main.js` 加导出，先写直调它的测试。

### L3 记忆头文本去重

**现状**：F9。没有 `coresummary` 的记忆，description 被拼进去两次，白占分片名额，也让向量偏向重复内容。

**改法**：`06d-memory-domain.js:334-335`，第四段只在 `fm.coresummary` 存在且与 description 不同的时候才加入。词法用的 `memoryRetrievalText` 不动。

**验收**：单测断言无 coresummary 的记忆头文本里 description 只出现一次；用 20 条真实形态的记忆头（name 20 字、description 150–400 字）统计分片数，去重前后各记一个数。

### L4 会话向量：Gemma 后台编码、落盘、请求内取用

**现状**：F1、F2、F13、F14。存储、键、后台调度都已经有，只是对 Gemma 关着。

**改法**

1. **放开后台编码。** 删掉 `13ap:1177` 的提前返回。`encodeSession`（`:1124-1167`）基本可以原样复用：它按分片行的 `contentRevision` 从正文现读原文、编码、`Float32Array.from(vector)` 落盘。Gemma 的向量本来就是 float32 值，转存无损。
2. **后台时间片按编码速度自适应。** `BACKGROUND_SLICE_MS` 是 200 ms（`:11`），Gemma 一条分片约 125 ms，一个时间片只够编一条；而每次 `encodeSession` 都要重读清单与全部分片、扫一遍会话正文、再整份重写 `vectors.json`，等于每编一条付一次整会话的代价。编码单元的时间片改成 `clamp(estimateEncodingBudget('document', 8), 200, 2000)`。批间已有的让路条件（`readers>0`、`yieldRequested()`、`priorityReaders>0`，`:1145`）不动，前台最多等一条分片。改完用体验门 `G-search-first-screen` 确认首屏没有退步。
3. **向量文件带原文摘要。** `VECTOR_SCHEMA` 升到 2，记录增加 `texts: { <窗口键>: sha256(原文片段) }`，与 `entries` 同键。`decodeVectors`（`:314-318`）同时接受 1 和 2；**schema 1 的文件对 Gemma 当作没有向量**。`pruneVectors`（`:330-334`）同步裁 `texts`。
4. **请求内取用并回填原文。**
   - `13ap:612` 拆成两个开关：`storedOn = vectorStoreEnabled && !!semantic`（Gemma 也开，用于传 `stored`）；行数上限仍按是否 Gemma 取 4096 或 32768（F11，S2 再议）。`deferEncoding` 是否对 Gemma 生效见下面第 6 点。
   - `storedVectors`（`:803-804`）的查表函数多返回一个摘要。
   - `06ha:96` 去掉对 Gemma 的排除，改成「回填」预处理：对「有落盘向量、但进程内缓存没有」的行，分块（每块至多 128 行）调 `resolveTexts` 取原文；`sha256(原文) === 摘要` 的，把 `{vector, encodedText: 原文, owner}` 写进 `documents` 缓存并填 `encodedTexts[n]`；取不到原文或摘要不符的，向量作废，该行回到 `missing` 走正常编码。回填不占 `maxEncodeDocuments` 的名额，但受 `finishDeadline` 约束。
   - 落盘向量是 `Float32Array`，而 `scoreEvidenceVector`（`06ha:6`）和 `vector()`（`:61`）都要求 `Array.isArray`：回填时转成普通数组。
   - 回填读的正文就是之后来源核验要读的那一份（`readBodies` → `acceptBody` 会填 `loadedSources`），不会读两遍。〔读〕
5. **绑定论证**（写进注释与评审记录）：窗口键含会话、消息序号、字段、`contentRevision`、窗口坐标与 `windowHash`（`:229`）；`readBodies` 在同一修订与坐标上取原文，不一致就抛 `shard_source_mismatch`（`:748`）；再加第 3 点的摘要比对。三者任一不符都不会用这条向量。
6. **界面线程搜索是否请求内不再编文档**：放开 `storedOn` 后，`deferEncoding` 对 Gemma 也可以生效（左栏搜索只编查询，文档靠后台）。建议生效，但保留工具检索等非界面消费方现有的请求内续算（`:810-823`）。这一点改动了 151 §8.44 的行为，评审时单列。

**信任边界变化**（拍板点 D2）：现在 Gemma 向量只在「当前 worker 传输纪元内产生」时才被信任（`06ha:91` 换 token 即清缓存，`06hb:112` 的 `proof.verify`）。落盘以后，信任来源多了一条「工作台自己的索引目录」。论证：向量只影响已授权来源之间的排序，披露仍由 `verifyField` 与授权复核把关；能改 `vectors.json` 的人同样能改同目录下的分片和会话正文；加密开启时该文件由 WorkDataStore 密封。建议接受，不另加 MAC。

**已知上限**（本批不解决，记进文档）：单会话 `vectors.json` 上限 8 MB，768 维下约 2000 个窗口，超出的窗口不落盘、该会话语义覆盖记为部分（`:1160`）；进程内 `documents` 缓存默认 8192 行（`06ha:44`）。

**测试**

- `unit/fulltext-background-index.test.js`：Gemma 模型下后台编码单元确实编码并落盘；语义关闭后文件被清；删会话只清该会话。
- 新单测：落盘向量加回填后的分数与现场编码的分数逐位相同；摘要不符时该行回退到现场编码；schema 1 文件对 Gemma 无效。
- `unit/fulltext-runtime-encrypted.test.js`：加密开启时 schema 2 文件密封、缺钥匙时当作没有向量。
- `unit/semantic-gemma2-consumers.test.js`、`unit/fulltext-semantic-budget.test.js`：既有 Gemma 断言逐条过一遍，凡依赖「请求内一定编码文档」的要改。
- 真实模型：`dev-harness/semantic/gemma-session-timeout.cjs` 与 `sr2-product-evaluation.cjs` 的口径，新增「后台编完 → 重启 → 发 20 条不同查询」，记录每条的覆盖、请求内文档编码数、端到端耗时。
- `dev-harness/session-search.e2e.js --require-semantic` 全过；H2b 仍应保持现在的结果（本批不改准入）。

### L5 编码排队，以及「超时不等于故障」

**L5a 客户端优先队列**

- 现状：F6。忙时立即 `overloaded`，调用方轮询；后台批与前台查询谁先抢到看运气。
- 改法：`06hb` 的 `encode` 在 `busy` 时不再立即返回，而是进一个有界等待队列（建议上限 16，满了照旧回 `overloaded`）。`options.priority` 取 `query`（role 为 query 时默认）、`interactive`、`background` 三档；释放租约时交给最高档里最早的、且期限未过的等待者。期限已过的等待者以 `overloaded` 返回，**不计故障**。拿到租约后照旧重查 `minimum` 预算，不够就软返回 `timeout`。
- 后台调用方（`13ap:1149`、L2 的驱动）传 `background`，并且**不排队**（`maxWaitMs: 0`），保留它现有的「忙就收工稍后再来」逻辑。
- `06ha:127-137` 的轮询循环保留作兜底（假运行时没有队列）。
- 预期：查询编码最多等一条在编的分片（2 线程约 125 ms）。

**L5b 超时与崩溃分开**（151 第 57 行的待做项）

- 现状：F7。worker 自己会在每条文本前后检查 `deadlineMs` 并回 `EG2_DEADLINE`，但客户端计时器同一时刻到点，先一步杀了进程。
- 改法：客户端看门狗改为 `deadline + grace`，`grace = max(500 ms, 2 × 最近单条文档耗时)`；worker 在宽限内回了超时就是软失败（`unavailable('timeout')`，不 `markFaulted`、不回收）；宽限内仍无应答才按挂死处理，走现有的 `stop('timeout')`。连续 3 次软超时再进冷却。
- 调用方在软期限到点时不必等看门狗：`06ha` 里对「等待编码」和「软期限」做竞速，软期限先到就按 `timeout` 返回，迟到的回包丢弃（查询向量可照常写入 `queries` 缓存）。

**测试**：`unit/semantic-resident-admission.test.js`、`unit/semantic-runtime.test.js`、`unit/semantic-budget-progress.test.js`。新增：后台批在途时查询先于下一批后台拿到租约；队列满回 `overloaded`；软超时不改变 `descriptor().state`、不增加 `stats().kills`；宽限内无应答才回收。`dev-harness/semantic/gemma-session-timeout.cjs` 的负载场景重跑，记录回收次数。

## 6. 第二批：准入质量

本批改的是冻结策略 `embeddinggemma2-global-eligible-k1-cos070-window-v1`，必须出新的策略 id，并用新的冻结题集验收。

### Q1 离线回放量具与开发集

1. 写 `dev-harness/semantic/admission-replay.cjs`：输入「查询 × 候选窗口」的完整余弦矩阵加标注，输出各候选判据在各阈值下的召回、无答案误报、MRR。只做数学，不起服务。
2. 余弦矩阵用现有的 `sr2-encoder-comparison.cjs` 导出（它已经对 324 个窗口、268 题算过每文档最高余弦；需要改成导出整行分数而不是前五）。V7 R3 已消费，可以当开发集。
3. 再补两类现有题集覆盖不足的开发样本：日常短消息（「你好」「好的」「继续」「谢谢」这类）对真实形态的记忆头；同主题聚集的记忆库（例如 128 条里 40 条都讲部署）。
4. 待比较的判据，至少这四个：
   - 现状：绝对余弦 ≥ 0.70。
   - 池内相对：对完整候选池取每字段最高分，用中位数与 MAD 估背景，要求 `z ≥ Z` 且绝对分不低于一个较低的底线。
   - 参照集相对：随包带一小组固定的中性文本（几十条），启动后编码一次，用查询对它们的平均余弦作为这条查询的基线，要求超出量 ≥ Δ。它不受库的大小和主题构成影响。
   - 两者同时满足。
5. 池很小的时候（例如不足 16 个字段）池内统计不可靠，回放里单独报这一档的表现，决定小池时用哪条判据。

**验收**：回放报告进证据目录；选定判据与参数；说明在哪些子集上它不如现状。

### Q2 实现选定判据

- `06ha` 的 `createSemanticCoarsePolicy`：`:329` 的「后续名次」判定与 `:355` 的 `accepted` 判定换成新判据；`CONTRACT` 出新 id；`:363` 的 `policy_mismatch` 自检同步。
- `06hc` 的 `mergeAutomatic`（`:183-196`）：去掉 0.035 的相对窗口，每条补充都要独立满足新判据。
- 若选参照集：参照向量在评分器里按模型指纹缓存，参照文本进仓库并有摘要锁；它们是公开的固定文本，不涉及用户数据。
- 判据需要完整候选池这一点不变。

### Q3 上线顺序

先自动注入路径（它每条消息都跑，误注入的代价最高），再显式记忆检索，最后会话搜索。每一步都要新的冻结题集过门。题集由谁出、是否算暴露，见拍板点 D6。

**过渡期**（拍板点 D1）：151 第 32 行写的是「SR2 未过则自动注入保持 `automatic:null`」，而 `9c0e1d8f` 已让发送时的记忆选择走 Gemma 准入并可补入纯语义命中。在 Q2 过门之前，建议自动路径退回「只对已有关键词候选做重排，不补纯语义命中」。本方案不擅自回退，等拍板。

## 7. 第三批：重新冻结 worker（一次做完）

worker 与契约每改一次，模型指纹就变一次，落盘向量全部作废、SR 相关验收要重跑。所以这一批的改动攒在一起，只冻结一次。需要 Windows、真实模型资产和用户确认（拍板点 D5）。

**流程**：用 `node dev-harness/research-archive.js extract --into <空目录>` 从 `dev-harness/archive/semantic-research-d5d3caff.tar.gz` 取回 `dev-harness/semantic/embeddinggemma2-live-{contract,worker,host,profile-prepare}.cjs`（`dev-harness/archive/README.md` 有说明）→ 修改 → 重新生成 profile 与 `asset-lock.json` → 更新三处钉死的摘要（`semantic-runtime/gemma2-profile-validation.cjs:4`、`06hb:84` 的 `providerPins`、`06ha:3` 与 `:219` 的模型指纹常量）→ `gemma2-provider.cjs:8` 里的 `OMP_NUM_THREADS`、`validateReady`、`validateReply` 同步 → 重新打包 → 重跑 `cli-semantic-lifetime.e2e.js`、`desktop-lifetime.e2e.js --idle --semantic`、`session-search.e2e.js --gemma2-package`。

### W1 线程数

- 2 → 4 线程，单条编码时间减半，输出逐位相同（§1.2，样本只有 5 条）。
- 先把等价性验证做扎实：1／2／3／4／6 线程 × 至少 200 条长短混合的文本，要求 `maxAbs === 0`。成立，就把线程数从 SPEC 与指纹里拿出来，改成启动参数；不成立，就留在指纹里、固定一个值。
- 取值建议：逻辑处理器 ≥ 12 用 4，8–11 用 3，其余用 2。两核受限的验收口径保持 2。
- 4 线程编码时会占满 4 个核。后台编码已经是「每批一条、批间让路」，总 CPU 时间基本不变、单次突发更短；改完用 151 §8.36 的资源口径复测一次空闲与负载下的 CPU。

### W2 向量空间标识

落盘向量与缓存键现在用完整的模型指纹，它包含 Node 摘要、586 个运行时文件清单和实现文件摘要。建议另设一个只含「权重摘要、分词器摘要、前缀、池化方式、维度、ORT 版本」的向量空间标识，专门用于向量的缓存键与落盘键；完整指纹继续用于来源证明。这样以后只换 Node 或实现文件时不用重编全库。

### W3 分片长度（先离线评测，过了再动）

- 收益：384 字分片的有效吞吐约为 96 字的 1.8 倍，叠加 4 线程约 3.2 倍；候选池同样行数能覆盖 4 倍多的文本（缓解 F11）。
- 代价与牵连：
  - 现在的 96 字保证了任何文本都不超过 512 token（worker 对超限直接拒绝整批，`EG2_TOKEN_LIMIT_NO_TRUNCATION`）。加长分片必须同时把 `maxTokens` 提高（模型上下文是 8192），或者在 worker 里做超限再切。
  - 96／16 的切分在仓库里有多份：`06h9:123`（`rawSlices`）、`:133`（`projectedSlices`）、`13ap:225`（`semanticWindows`）、`13ap:661`（元数据行）、`06hc` 两处。要一起改，契约字符串里的 `original96/16` 也要换。
  - 长分片会稀释短事实的匹配，对召回的影响没测。
- 做法：先用 Q1 的回放量具在开发集上比较 96、192、320 三档的纯向量召回与无答案分布，再决定。没有明显不降，就不动。

## 8. 第四批：规模

### S1 先量真实库

写一个只读统计脚本：对一个数据根，数出会话数、分片行数、按 96／16 切出的窗口总数、每会话窗口数分布、记忆头数与每条的分片数。只输出计数，不输出内容。用它回答三个问题：真实库是否普遍超过 4096 个窗口（F11）；有多少会话超过单文件约 2000 个窗口的上限；512 个记忆分片够不够。

### S2 候选池上限（S1 证明需要时再做）

4096 的上限同时卡在 `13ap` 的 `SEMANTIC_ROWS`、`06ha:228` 的策略评估、`:390` 的 `maxRows`。超过上限时候选池按目录顺序截断，「完整候选池」永远不成立，纯语义补充永远不触发。方向是两段式：第一段对全部落盘向量做纯数学的粗排（连续 Float32 矩阵，三万条 768 维是几十毫秒），并用计数证明所有合格窗口都有向量；第二段只为前 N 名和关键词相关字段构造策略行。这要出新的策略版本，先写设计再动。

**关于会话搜索热查询 500 ms 的目标**：本方案只在查询编码上帮它省几十毫秒（L5a 去掉轮询，W1 减半）。剩下的大头是每次查询为构造策略行而回读全部候选会话的正文（302 ms）。把它降下来需要「未入选的行不回读原文」，这同样属于策略结构的改动，归到 S2 一起设计。

## 9. 顺序、依赖与提交粒度

```
L0 ──► L5b ──► L1 ──► L2 ──► L3
        │
        └────► L5a ──► L4
Q1（可与第一批并行，只读）──► D1/D6 拍板 ──► Q2 ──► Q3
W1/W2/W3：第一批合入并稳定后，D5 拍板后一次做完
S1：随时可做；S2 视 S1 结果
```

- L1 必须在 L5b 之后或同一提交里（否则更短的期限会更频繁地杀 worker）。
- L4 落地后再做 W 批，会让已落盘的向量全部重编一次；可以接受，但发版说明里要写。若希望避免，先做 W2。
- `app/src` 的改动在一个 worktree 里串行做，不要多个 agent 并行改同一批文件。
- 每个工作包一个提交：先提交会红的测试，再提交实现；`server.js` 与 `manifest.json` 随实现一起提交；每个包合入前跑 `CLAUDE.md` 的五步快速检查，并附独立评审记录。
- 真实模型的前后对照数字写进 `docs/optimization-plan/evidence/semantic-retrieval-20261116/`，并在 151 §8 追加一节。

## 10. 拍板点

| 编号 | 问题 | 建议 |
|---|---|---|
| D1 | 相对判据过门之前，自动注入是否退回「只重排、不补纯语义命中」 | 退回。SR2 记录为失败，151 第 32 行的既有决定也是这样 |
| D2 | 落盘的 Gemma 向量是否按「与索引分片同级」信任（加原文摘要绑定，加密时密封），不另加 MAC | 接受 |
| D3 | 记忆头向量是否落盘 | 不落盘，只做后台预编码 |
| D4 | 发送预检的软上限 | 400 ms，先做常量；需要时再升配置键 |
| D5 | 是否重新冻结 worker（线程数、最大 token、向量空间标识），以及由此带来的 SR 验收重跑 | 做，放在第一批稳定之后 |
| D6 | 第二批的验收题集由谁出、怎样冻结 | 需要用户定；V7 R3 只当开发集 |

## 附录 A 量具

### A.1 直接量模型（不起服务）

可加载的包内模型在 `C:/r31-gemma-default/final relocated/resources/gemma2`。要点：

```js
const { createRequire } = require('node:module'), path = require('node:path'), fs = require('node:fs');
const root = process.argv[2];                                   // …/resources/gemma2
const rt = createRequire(path.join(root, 'runtime', 'package.json'));
const { Tokenizer } = rt('@huggingface/tokenizers'), ort = rt('onnxruntime-node');
const assets = path.join(root, 'model');
const tk = new Tokenizer(JSON.parse(fs.readFileSync(path.join(assets, 'tokenizer.json'))),
                         JSON.parse(fs.readFileSync(path.join(assets, 'tokenizer_config.json'))));
const session = await ort.InferenceSession.create(path.join(assets, 'onnx', 'model_q4.onnx'),
  { executionProviders: ['cpu'], intraOpNumThreads: 2, interOpNumThreads: 1, logSeverityLevel: 4 });
const empty = () => new ort.Tensor('float32', new Float32Array(0), [0, 512]);
const ids = tk.encode('title: none | text: ' + text, { add_special_tokens: true }).ids;   // 查询前缀：'task: search result | query: '
const out = await session.run({
  input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
  attention_mask: new ort.Tensor('int64', new BigInt64Array(ids.length).fill(1n), [1, ids.length]),
  image_features: empty(), video_features: empty(), audio_features: empty(),
}, ['sentence_embedding']);                                    // [1,768]，已归一化
```

每个配置先跑 3 次预热，再取 12 次的中位数。量之前记一下整机 CPU 负载。

### A.2 用真实模型跑改过的源码

- 开发运行：设 `RUYI_SEMANTIC_GEMMA2_ROOT`（含 `asset-lock.json` 的已校验 profile 目录）与 `RUYI_SEMANTIC_GEMMA2_LOCK_SHA256`，入口在 `13-http-router.js:7-9`。本机现成的一份 profile 在 `C:/r31-gemma-default/exe-tmp/ruyi-gemma2-7edf09ad…/`，用前核对它的锁摘要。
- 夹具接法参考 `dev-harness/lib/desktop-app-lifetime.cjs:60`、`:164`（`RUYI_TEST_GEMMA2_ROOT`）。
- `session-search.e2e.js --gemma2-package <解压包>` 测的是**包里的** `server.js`，不是工作树里改过的，别拿它验证未打包的改动。

## 附录 B 小样本分数（开发样本，不是盲测）

128 条合成记忆头：8 条主题头（番茄、密码重置、数据库回滚预案、航班取消、自行车、automobile、myocardial infarction、vacation policy）加 120 条运维类填充。文档文本为 `title: none | text: {名称} {描述}`。

| 查询 | 应命中 | 最高分 | 第二名 | 池均值 | z |
|---|---|---|---|---|---|
| 西红柿 | 番茄 | 0.803 | 0.684 | 0.635 | 6.3 |
| heart attack | myocardial infarction | 0.821 | 0.644 | 0.585 | 7.0 |
| paid time off | vacation policy | 0.776 | 0.650 | 0.589 | 6.8 |
| 骑脚踏车 | 自行车 | 0.771 | 0.663 | 0.621 | 6.0 |
| bicycle | 自行车 | 0.759 | 0.690 | 0.603 | 5.3 |
| tomato | 番茄 | 0.776 | 0.646 | 0.600 | 6.3 |
| 心肌梗死 | myocardial infarction | 0.763 | 0.622 | 0.588 | 7.9 |
| annual leave | vacation policy | 0.788 | 0.649 | 0.590 | 7.1 |
| 忘记登录口令怎么办 | 密码重置 | 0.755 | 0.677 | 0.637 | 4.5 |
| flight got cancelled | 航班取消 | 0.800 | 0.644 | 0.559 | 6.1 |
| car | automobile | 0.771 | 0.685 | 0.614 | 7.0 |
| how to bake sourdough bread | 无 | 0.575 | 0.571 | 0.523 | 2.0 |
| 今天天气怎么样 | 无 | 0.648 | 0.640 | 0.609 | 2.4 |
| 帮我写一首关于秋天的诗 | 无 | 0.627 | 0.626 | 0.553 | 2.9 |
| what is the capital of France | 无 | 0.564 | 0.559 | 0.526 | 2.0 |
| 你好 | 无 | 0.701 | 0.700 | 0.672 | 1.7 |
| 继续 | 无 | 0.764 | 0.751 | 0.709 | 2.2 |

说明：产品里「继续」这类续接词会先被 `buildPromptTaskContext`（`06-provider-engine.js:1918`）拼上最近的上下文再当查询，只有会话里没有前文时才会以原词进入；「你好」这类会以原词进入。

## 附录 C 尚未验证、实现前要先钉住的事

1. 「每个新会话首次预检都会重编全部记忆头」是从缓存键读出来的（F5），没有跑两个会话实测。L2 的第一条单测就是它。
2. 已缓存预检的 288 ms 里 `check()` 占多少，没有量（L0）。
3. 回填时读的正文与来源核验读的是同一份、不会读两遍，是从 `acceptBody` 的结构读出来的（L4）。
4. 线程数不影响输出只验证了 5 条文本（W1）。
5. 后台编码吞吐是按单片耗时推算的，没有在真实后台调度下量过（L4）。
6. 分数分布的结论只来自 17 条查询、128 条合成记忆头，且没有走产品的准入路径（Q1）。
7. 真实库的窗口数是否普遍超过 4096，没有量（S1）。

## 11. 2026-11-27 接手记录

D1、D2 已由维护者确认。自动发送只重排已有关键词候选。工作台可复用与原文摘要一致的本机索引向量，加密工作数据时沿用同一密封存储。D6 由独立评测者出题并冻结。D5 已获条件授权，第一批合入且稳定后再更换 worker 指纹并重跑发布验收。

### 第一批实现评审

| 范围 | 独立评审发现 | 处理与验证 |
|---|---|---|
| L1–L3 | 冷发送仍编文档，预热批次没有逐文件和密钥复核 | 发送时文档编码额度设为零。后台解析与工作进程提交均复核来源，变更后按原选择的键重新读取版本。单测覆盖原地改写、密钥锁定和跨会话复用。预检端到端测试验证关键词次序与 partial 回执。 |
| L4 | 向量容量溢出会反复编码相同前缀，阻塞后续会话。重启时会重复扫描已回填来源。 | 按实际持久化容量裁剪 Gemma 可写窗口，跳过已读取的来源，再以回归件核对后续会话进度、扫描次数和 Float32 分值。停用语义时唤醒后台清理，同时停用两个开关也清理已有向量。 |
| L5 | 交接时可能把租约发给过期请求，三个连续软超时未触发冷却。 | 租约交接时剔除到期者。客户端与 worker 主动报超时共用连续计数，第三次触发 30 秒准入冷却；成功、重启后清零。队列、过期、FIFO、恢复测试通过。 |

UI 的 Gemma 检索保留有界的前台续算。曾试验禁止 UI 为普通正文现场编码，在后台忙或源码读取耗时的情形，五项原有查询进度测试失败。落盘完整的窗口仍优先回填，摘要不符的窗口重新取源。此处保留 151 §8.44 的可用性约定。

### L0 分段实测与 L6 设计

同一量具在基线提交 9c0e1d8f 上对 128 条合成短记忆头进行了计时。一次冷发送 9.73 秒，第二个会话的首发 9.88 秒，两次各编 128 个文档分片。八次暖查询的总时长中位 213 ms、p95 224 ms。其中回验中位 138 ms、p95 148 ms，每次暖查询都记录到 525 次 check。历史发布包的 16.3–16.7 秒来自另一轮负载与夹具，两组原始读数分别保留。[当前源码基线](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-memory-baseline.json)

回验已超过 L0 约定的 100 ms，单独登记 L6。先用量具区分一次源检查、每字段验证、最终披露三个调用点，再验证能否在同一阶段将同一个来源的重复文件检查合为一批。任何跨越异步授权边界、配置更新、密钥变化、文件版本变化或时间边界的复核均须重新执行。候选实现须有独立设计和审查，验证相同大小与 mtime 的外部改写、密钥在批次中撤回、选项过期和取消，最后再测冷暖两条路径。

L6 原型限定为 D1 自动重排。先在同一请求内只去重底层文件复核，分别保留每个原文所有者、字段修订、窗口与用途；由 `06d` 一次接收该集合，用现有有界并行文件检查核对每一项。原型可在同一同步计算段内，复用这个批次已核实的字段，只做分数和候选身份运算。批次起止均检查取消、执行所有者、排除项、配置世代、密钥、到期边界和本次观察的所有文件。批次绑定请求、范围、查询和模型生命周期，逐行执行原 `assertPool`、`assertScore` 和 `assertSource`。原有异步 `resolve`、`verifyField` 仍然会让出执行权，已兑现的 Promise 亦然。只有另设无回调且无 await 的同步段才可复用文件复核；让出执行权后，重新核对批次、执行所有者与到期边界。最终披露仍执行原有独立回验。沿用现有异常分流。数据过期从当前库无语义重算最多一次；取消抛出 AbortError，会话、轮次或执行者失效时返回空，密钥、权限与守卫异常按原错误传播。覆盖缺项或超时仍需在当前授权下返回。

最先验证三种失败时序：一是批次首尾之间原地同尺寸改写并恢复 mtime，二是最后一个字段校验时撤权或换钥，三是排名完成后、披露前用户改变排除项。所有时序都要比较旧路径与原型的条目身份、排序、覆盖回执以及是否允许披露。用同一两核量具比较 8 个暖查询的完成数与耗时；在满足回验等价之前，原型不接入主路径。

### 开发集与容量观测

20 个合成记忆头的名称各 20 字、描述从 150 至 400 字，去重后窗口总数从 155 降至 84。[逐条计数](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-header-fragments.json)

S1 只读统计了本机一个数据根。167 个合法会话头中有 1 个管家会话，余下 166 个均能读取其已提交文本。按产品的消息过滤、字段投影、分块和语义切窗推算，共 21,337 个分片行、322,762 个窗口；单会话中位 576、p95 8,233、最大 21,676。40 个会话超过单文件约 1,938 窗，25 个单独就超过全池 4,096 窗。该根未建会话索引，结果不含附件解包后的文本，也未应用每次请求的会话授权或项目筛选。23 个可读记忆头共 49 窗，5 个项目含全局记忆后最多 33 窗。[仅含计数的结果](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-library-counts.json)

### S2 设计草案

1. 将一个会话的向量按已发布的索引代际分片保存。每页标明来源修订、模型指纹、窗口范围与摘要，沿用工作数据加密。完整清单最后原子发布。换代中断时继续使用可验证的旧代际；删除和停用须清理各页。
2. 第一次遍历只接收本次调用获准访问的会话，逐页做 Float32 余弦计算，按字段归并，并登记每个合格窗口的覆盖。目录顺序不能改变排名。授权和来源依然有效但向量页缺失时，可返回部分覆盖及当前词法结果。访问范围、密钥或来源代际变化时，作废本请求所有排名、词法结果、摘录和覆盖计数；仅在重新获取授权范围并重新核验后才能返回结果。
3. 第二次仅为排名靠前的字段和词法候选构造策略行，保留投影前后的授权检查和最终出口核验，涵盖本次观察过的所有来源。对每个拟披露字段另行核对原文摘要、坐标和当前权限。全池所需的资格过滤（含实体标识）必须在截排名之前生效。按新策略编号发布，若候选首轮窗口在回验中失效，不得用旧分数递补。
4. 原型先与同一批授权窗口的穷举计算核对前五、平分顺序和空结果，再测超 1,938、超 4,096 窗、查询中换代与撤权、部分页缺失、重启及两核热查询。S1 样本支持会话向量分页和全池计算，记忆头 512 窗的上限保持现值。

### Q1 开发与独立验收

Q1 的工作矩阵比较了 48 组判据。128 字段开发库的闲聊误报从 6/16 降到 0/16，但 V7 的中文同语种前五命中从 20/24 降至 17/24。缺数值与错实体两组仍各误报 12/12。随后在同一开发集补查保留原绝对底线的区间。0.70 加参照差值 ≥ 0.070 保留了中文前五 20/24、V7 整体前五 126/136，V7 无答案误报从 42 降至 39，记忆池闲聊仍为 0/16。无人值守发送继续执行 D1。[Q1 开发集报告](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-admission-dev/README.md)

D6 已独立冻结一份 112 题的小池补充集，四种语言组合各 28 题。在中文开发题召回恢复后，独立评测者一次性执行了预登记对照。两条规则首位命中均为 77/80，前五均为 80/80。中文同语种首位 19/20、前五 20/20。无答案误报从 28/32 减至 26/32，改善均来自中查英的闲聊。中文同语种 8 道空题全部误报，所有语言的近主题空题仍误报 25/26。该判据达到继续研究的预登记条件，未到产品放行阶段。此题集已消费，Q3 各阶段仍需新的独立冻结题和产品链路验收。[独立验收协议与分组结果](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-independent-admission/README.md) 清单 SHA-256 为 `1c7cff34316678f109efee82d1968118d32b46afd3fd7b8dbc2feae97d7c57c9`。

### 真实模型和串行产品路径

串行冷发送 98 ms，暖查询中位 209 ms、p95 228 ms；同项目跨会话复用时文档编码为零。25 个加密会话的 1,000 个窗口在 131.5 秒内完成后台建索引和编码；重启后首查完整，20/20 查询按时完成，p95 484 ms（未限制 CPU 核数）。同时运行全量回归时，发送预检 936 ms，会话查询 14/20 完整。关键词首屏三轮中的两轮满足 500 ms 目标，同机基线三轮中的一轮满足。逐次数据与基线比较见 [151 §8.48](151-3.1-pre-release-master-plan-20261118.md)。

L4 补测跨进程停用：新服务启动后尚未进行任何搜索，在正常配置入口同时关闭索引与语义，已持久化的向量被删除，词法清单保留。修复前该用例会稳定留下文件。

### 第一批合并门与两核复测

第一批已于 2026-11-27 快进合入本机 3.1 统一分支，产品和测试提交截至 `9ddd6df9`。Node 24 快速门共运行 6,215 个单测，6,179 通过、36 跳过、0 失败；100 个静态检查全部通过。Windows 迁移历史、工具描述与统一分支陈旧的静态契约均单独修复。与本批相关的源码服务会话检索、发送预检、生成物和语法检查通过。

同机把进程亲和性限制为两个逻辑处理器，各量具串行运行。冷发送 183 ms、前台文档编码 0 次。后台预热后八次暖查询只有一次完成重排，七次部分覆盖；总耗时中位 423 ms、p95 432 ms，超过 250 ms 目标。回验合计中位 296 ms，其中每次查询中位有 250 次字段取源检查（158 ms）和 250 次字段解析后的策略检查（127 ms），最终披露仅约 0.8 ms。各阶段已计入回验总时长。L6 优先调查相邻的字段检查；最终披露继续独立回验。[逐次计时](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-memory-two-logical-cpus.json)

同样的两核限制下，25 个加密会话在 172.2 秒内完成 1,000 个窗口的后台编码。重启首查完整，20 次查询全部发送了一个查询向量请求、零个文档向量请求，worker 回收 0 次。后续 4 次超时，整组 16/20 完整，中位 768.5 ms，p95 5,416 ms。计时使用索引检索入口。首轮完整及文档复用达标，两核暖预检和重启查询的尾延迟尚未稳定，D5 保持原 worker 指纹。[重启明细与工作进程计数](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-restart-two-logical-cpus.json)

### 后续完整 SR2 冻结件

独立评测者已在仓外封存完整规模题库。1,000 条不同消息，中英各 500 条，按 96/80 静态估算为 1,865 窗。224 道原创查询包含四个语言方向各 32 个正例，另有 96 道无答案题。96 条消息为原创工作笔记，904 条为有来源定位的公开文章摘录，公开文章可能出现在模型训练材料中。评测者完成了来源、金标和重复项的静态核对，未运行模型。清单 SHA-256 为 `3b75af49ef24527d46124c5aefd7ce20ab1bedcad9786d27b05bf2244902bd98`，主件 SHA-256 为 `d9a7f65997772cc247edcbc5e43538282b3ceace044dca289c2cbce2f7e175c4`。正式使用前须冻结候选策略、兼容此题数与格式的产品量具，以及一次性运行协议。151 的无答案误报上限仍为 5%。

### Q2 原文证据开发实验

维护者同意先用开发集验证数值、实体和属性证据。经过独立复核的原型在全池重新排前五时，把 V7 空题误报从 39/132 降至 14/132，编号错配从 12/12 降到 0/12，缺数值从 12/12 降到 4/12。中文同语种前五维持 20/24，整体维持 126/136，但中查英和混合查英各少命中一题。固定原首窗且不补位时，首位命中从 91/136 降至 90/136。独立编写的 16 组开发对照中，首版仅有 4 组同时正确保留真证据和排除近似反例。原文出现数字仍不足以判断它属于哪个对象。保留现有自动发送策略和完整冻结题；下一轮研究需验证问题、属性与数值在原文中的归属关系及否定范围。[规则、消融与限制](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-admission-dev/README.md)

### L6 两核复测与后台编码故障

两次真实模型测量的暖发送均在 250 ms 内完成八次重排，加密索引重启后的 40 次查询全部完整。最终披露保留独立来源和权限核验；同时间戳等长改写、密钥轮换及临披露撤权的服务端回归通过。建库耗时在两轮间从 224 秒变为 425 秒，后一轮有两次强制回收。[151 §8.49 的口径及逐次回执](151-3.1-pre-release-master-plan-20261118.md#849-两核暖预检和加密会话复测2026-11-27)

单独复现了两种故障。其一，工作进程已按时向管道写入回包，但宿主线程停顿到硬期限后，定时器可能先于读取回包执行。现在回收前让管道获得一次处理机会，并再次比对请求和进程。其二，单条文档编码的成本估计超过 1 秒时，固定 1 秒的后台预算会让请求在写入之前不断失败。后台现在按测得成本为一个不可再分的窗口留出预算，最多 8 秒，仍然不排队。前台可以在两批之间优先取得 worker；若单窗推理已开始，前台仍可能在自己的期限内降级。独立评审复跑队列和后台索引测试 35/35 通过，补丁合计相关测试 60/60 通过。

两项修复一起运行时，两个独立进程分别在 189 和 187 秒内写完 25 个加密会话的 1,000 窗。首轮发生一次软超时且成功重试，第二轮无超时；两个后台 worker 均只启动一次，强制回收为零。再次重启后，两轮各 20/20 次查询从首查起完整，查询进程也均无超时或回收，文档重编为零。各轮查询 p95 仍为 1,063、846 ms，超过 500 ms 的热查询目标。两核亲和性与 L6 相同。[首轮超时事件和计数](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-background-retry-two-cpus-1.json) · [第二轮](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-background-retry-two-cpus-2.json)

同一成品的首次补测出现暖发送退化。128 头中 3/8 次完成重排，总时长中位 195 ms、p95 539 ms；5 个超时中有 3 个甚至未进入运行时查询编码调用。两核冷发送 189 ms，全部前台文档编码及强制回收均为零。先前两轮 8/8 成功使用的是 L6 刚合成的服务端。此次计时在全量语法检查结束后、下一轮单测开始前单独运行。[逐次计时与状态](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-background-retry-memory-two-cpus.json)

同机两核交替执行当前版、L6 对照版、当前版，每次从新进程开始，同时记录来源检查与 worker 写入、回包及推理时间。三轮各 8/8 次暖发送完成重排，总时长 p95 依次为 166、164、179 ms。实际回包在写入后 74–112 ms 内返回。首次补测出现的超时未在这三轮复现，原有记录不足以区分当时的宿主停顿和工作进程延迟。[当前版首轮](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-memory-crossover-candidate-1.json) · [L6 对照](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-memory-crossover-control.json) · [当前版第二轮](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-memory-crossover-candidate-2.json)

Node 24.14.0 全量单测共 6,218 项，6,182 通过、36 跳过、0 失败；快速门 100/100 通过，语法门检查 1,652 个文件，生成物一致性和两项服务端端到端验收通过。已单独修复两项受宿主计时或端口竞争影响的测试。慢单窗前台续编测试显式拒绝后台预编码，防止预热掩盖它要验证的冷缓存条件；慢单窗后台索引另有落盘测试。

关闭额外事件标记，按先对照再当前版的顺序复测，两版也是 8/8，总时长 p95 为 165、166 ms。将当前版的首次补测、交替两轮及这一轮全部计入，32 次中 27 次完成重排，29 次总耗时不超过 250 ms，中位 149 ms，按最近秩计算的合并 p95 为 396 ms。三个后续成功样本组没有解释首次出现的五次超时。D5 的稳定性条件仍待验证。[对照](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-memory-plain-control.json) · [当前版](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-memory-plain-candidate.json)

为复现异常轮的运行顺序，重新串行检查 1,652 个文件的语法，随后立即限制为两核，重启进程运行同一组暖发送并记录分段。8/8 完成重排，p95 155 ms。当前产品的五轮共 40 次暖发送，35 次完成重排，37 次在 250 ms 内返回，中位 149 ms、合并 p95 288 ms，强制回收 0 次。四轮成功无法定位异常轮的五次超时；单凭语法门在前的运行顺序未能复现。保留原 worker 指纹，以逐次估计、派发、回包和核验计时捕获再次出现的超时。[运行顺序复验](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-memory-post-syntax-two-cpus.json)

### 两核暖发送的预算归因与修复

历史失败位于第 3、4、5、6、8 发。第 3、4 发在运行时编码入口分别花费 406、45 ms；第 5、6、8 发的编码调用数均为零。旧量具没有逐笔记录写入和回包，无法追溯首个超时发生在派发、推理或宿主调度的哪一步。

在生产评分器上用虚拟时钟复现了连续拒绝。一次 405 ms 超时令本地成本估计触及 250 ms 上限，再加安全余量，后续请求至少需剩 329 ms。此时即使常驻编码器测得只需 125 ms、请求还剩 280 ms，评分器也会拒绝提交。修复后，仅对已有可信 codec 且文档全命中的自动发送查询，以运行时编码估计预留预算，保留 64 ms 下限。若估计为 350 ms，剩 280 ms 仍拒绝派发。全链路用例覆盖一次超时后下一次发送恢复重排，并继续核验关键词及最终披露。历史末三次与该机制相容。独立评审复核了修前失败、修后通过以及计时证据的归因边界。

使用同一模型和两核亲和性，预定连续五个新进程，每轮八个不同查询。40/40 全部完成重排，轮内 p95 依次为 156、165、167、163、171 ms，合并中位 145 ms、p95 165 ms；前台文档编码、软超时、worker 回收均为零。250 ms 验收通过，300 ms 备选未使用。[第一轮](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-warm-query-budget-1.json) · [第二轮](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-warm-query-budget-2.json) · [第三轮](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-warm-query-budget-3.json) · [第四轮](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-warm-query-budget-4.json) · [第五轮](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-warm-query-budget-5.json)

### Q2 数值归属和否定范围的复验结果

同分句关系规则使已消费开发集的误报从 14/132 降至 10/132，中文前五仍为 20/24。独立评测者另写了 32 对只有证据归属或否定关系不同的短句；三种规则均未能在任意一对上同时保留正例并排除反例。当前规则不足以启用新的产品准入。自动发送继续只重排关键词候选，完整 224 题保持封存。[逐对结果与可复现的开发矩阵](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-admission-dev/README.md)

### D5 线程、向量空间与分片复核（2026-11-27）

旧图、分词器和输出校验固定后，在五个新进程分别使用 1、2、3、4、6 个线程。96 条文档与 112 条查询共 208 条样本，长度 16–397 token，五组 float32 输出逐字节相同。两线程单条推理中位 83.49 ms、p95 121.67 ms，四线程为 50.69、71.77 ms。新 worker 随可用逻辑核数选择线程，少于 8 核用 2，8–11 核用 3，12 核及以上用 4。宿主同时校验 ready 和编码回包中的线程数及向量空间。[逐线程对照](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-threads.json)

当前冻结版本的模型指纹为 `sha256:1e27f73137a2b2a0b92582d1755352952bcd296da4648d6c99017ca110d56e73`，向量空间为 `sha256:e761ff886bb020cf113fd75b6ce37d0a9f3ec1bd9824db788597d6d8830e8f64`。持久化格式 3 绑定空间、768 维和原文摘要。旧版本写出的向量由后台重新编码一次。以后经验证且映射到同一空间的 worker 可以复用格式 3；运行时来源证明继续校验完整模型指纹。冻结工具重新核验图、依赖清单、源码和许可证。独立复核覆盖旧指纹、错误空间、缺失或重复许可证及 Windows 盘符大小写。

在已消费的 V7-R3 上比较三种分片。96、192、320 字的前五命中都是 126/136，首位分别命中 91、89、90 道。中查英前五从 24 降为 23、23，无答案误报从 42/132 降为 40/132、39/132。保留 96 字窗口、16 字重叠及 512 token 上限。此次比较只用于分片选择，独立 224 题继续封存。[按语种与题型的回放](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-geometry.json)

最终冻结件再次限定到两个逻辑处理器。五个独立进程每轮八次暖发送，40/40 完成重排，轮内 p95 分别为 152.85、164.83、161.95、165.43、157.85 ms。合并中位 145.18 ms、最近秩 p95 161.95 ms、最大 165.43 ms，软超时、前台文档编码和 worker 回收均为零。[轮一](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-warm-1.json) · [轮二](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-warm-2.json) · [轮三](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-warm-3.json) · [轮四](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-warm-4.json) · [轮五](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-warm-5.json)

Full-local ZIP 在带空格的新目录解压后，包内 Node 和 EXE 的会话搜索分别通过 42/42。桌面 Job 的关闭回收、生产 CLI 正常退出和 Ctrl+C、打包 EXE 维护退出及 Ctrl+C 均通过。直接 CLI 首轮两种退出场景均在冷启动时报 unavailable，同一最终 profile 重跑后均通过；首轮没有足以区分校验和加载的分段计时。显式指定无效的开发 profile 时有四项包内模型断言失败，清除该覆盖并走正常产品入口后，两种入口均通过。[发布回执及 ZIP 摘要](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-release.json)

共享主机上，25 个加密会话、1,000 个窗口在 177.39 秒内完成后台建库。重启后首查完整，20/20 完整，前台文档编码和 worker 回收均为零。另一次按 151 §8.36 采样，249 次串行 HTTP 搜索逐条对应原 worker 的 768 维回包；空闲段 67.83 秒和恢复段 67.19 秒均无编码。资源采集器曾把首份 CPU 快照前的两次启动回填计入空闲；审计以相同首末快照窗口对齐 CPU 和请求计数。负载窗口的 HTTP 搜索 p95 为 259.47 ms。[重启逐笔记录](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-stored-restart.json) · [资源审计](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-resources.json)

旧 V7-R3 的产品入口回放完成 268/268，256 次 ready/complete、12 次 empty/partial，无执行异常。正例命中 97/136，无答案题仍有 30/132 返回结果。现行关键词重排策略保留，独立冻结的 224 题等待后续准入评测。[产品逐题回执](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-sr2-replay.json)

**2026-11-27 交接。** 暖发送修复已合入 3.1 统一分支 `b50917d4`，其全量单测 6,182 项通过、36 项跳过，静态门 100/100。D5 已提交到 `codex/3.1-gemma-d5`，构建新鲜度和语法门（1,653 个文件）通过。D5 的全量合并门尚待取回结果。第一次误把真实模型 profile 传给普通单测，三个无关夹具各自保留了常驻 worker；已终止该轮，在标准环境从头运行。下次先查本机 `%TEMP%/ruyi152-warm-gate-r1/d5-clean-fast.log` 的单测及静态汇总，另查 D5 工作树 `dev-harness/last-unit-run.log`。若中途退出或没有最终汇总，在 D5 工作树的干净终端执行 `node dev-harness/run-all.js --fast --parallel 4`，不要给该单测命令设置真实 Gemma profile。通过后再将 D5 快进合入统一分支。

### Windows 原生备份与 D5 全量回归（2026-11-30）

在事务锁定源根目录期间，新建的 VSS 快照仍能按原路径读取两个目录和两个文件。创建、访问、写入和变更时间逐项精确一致。产品读取器接受与活动源一致的清单，并拒绝文件正文、文件备用数据流、目录备用数据流的等长改动，以及相差 100 纳秒的访问时间。快照均已释放。[验证及回归回执](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-d5-windows-backup-gate.json)

清理和替换前继续独立复核活动源。目录身份查询已改用只读句柄，过期的父目录或源目录身份会在清理前被拦住。中断恢复先探测封存清单中仍存在的路径，再核对整棵源树。实测快照后改动的文件保留下来。

当前阻塞在未修改的非空目录。普通权限下，清理在 `retire-capture` 报 `metadata_changed`，文件仍在，但源目录及其上一级目录的访问时间发生变化。单独的事务移动回滚实验中，源树内部四个时间值均保持一致，上一级目录的访问、写入和变更时间发生变化。事务期间其他进程仍可创建同级文件，直接写回上一级目录的旧时间可能覆盖真实的外部修改。

运行 `node dev-harness/run-all.js --parallel 4`，6,230 项单测中 6,196 项通过、5 项失败、29 项跳过。失败项涉及目录读取共享、精确元数据发布、已提交源目录清理、超过 10,000 项的普查和旧数据根冷启动普查。单测门禁拦住了随后选中的 657 项端到端测试。下一步先验证未修改目录能正常清理、晚失败回滚能保住上一级目录四个时间值，并复测并发外部修改。D5 全量回归通过后再合入 3.1 统一分支。

### D5 原子移走与提交后清理（2026-11-30 复测）

新的延迟备份转换先记录暂存目录身份，再按句柄将源目录整树移入同卷暂存位置，禁止覆盖。移动成功就是原路径的提交点。此后清理中断，恢复从密封记录定位暂存树，核验剩余对象、内容和数据流后继续。遇到未知文件、替换的暂存目录或被重新占用的原路径时保留现场。已有 `retiring` 记录继续走原恢复路径。

普通权限 Windows NTFS 实测通过了带只读文件和备用数据流的清理、提交后中断再恢复，以及清理遇到嵌套目录读者时保留源和父目录时间戳。故障注入覆盖了移动前失败、移动成功但回执丢失、部分删除后重试和外部文件保留。之前记录的五个失败用例在本轮全量单测中均通过。

`node dev-harness/run-all.js --parallel 4` 实跑 6,230 项单测，6,194 项通过、36 项跳过、0 项失败。657 项 E2E 中 645 项通过（含 7 项重跑通过）、12 项失败，另有 7 项 live 用例按配置跳过。恢复一个工作树文件的 LF 后，换行检查单独通过。更新原生代码校验值后，短文件名 E2E 在原 120 秒预算内单独通过。剩余 10 项为 `privacy-clipboard-copy`、`rail-session-search.browser`、`context-governance`、`goal-evolution`、`session-search`、`steward-tools`、`store-walkthrough-w1`、`prefix-layout`、`steward-multistep.browser` 和 `autonomy-durability`。本轮未达到合入统一分支的全量通过条件。

### D5 端到端复核与合入验证

原列 10 项 E2E 在同一轮全量中全部通过。管家委派的子任务现在持有源回合的维护许可，直至启动结果写入会话。语义搜索分别验证了缺少模型时的精确匹配，以及用 D5 实际模型运行 `session-search.e2e.js --require-semantic` 时的弱相关召回。其余用例继续验证真实剪贴板、候选文件读取、提示词前缀、上下文压缩和持久化故障恢复。

独立复核覆盖了原生目录移动、重启恢复、管家后台提交和改动的测试。根据复核意见，密封退休记录在移动前重试同步，旧记录恢复仅容纳本事务删除子项引起的直接父目录时间变化。两个操作系统剪贴板用例进入独占阶段。后台 DAG 用真实工具回执驱动父子并行，要求父回合成功写入一项待办。G15 在共享模拟时钟上验证真实前台重试与后台批间间隔，保留编码冲突、有效分数和 250 ms 截止时间断言，连续 12 次定向运行通过。

Windows、Node.js 24.14.0，`node dev-harness/run-all.js --parallel 3` 最终退出码为 0。6,231 项单测中 6,195 项通过、36 项跳过。657 项 E2E 全部通过，另有 7 项 live 按配置跳过，结束时残留测试浏览器为 0。653 项首次通过；`agent-coordination`、`steward-settings`、`event-stream-client.browser` 和 `work-data-bound-directory-deep-path` 首跑失败、按仓库规则自动重跑通过。全量结束后，上述 4 项各自在全新夹具中单独串行复跑一次，均通过。原列 10 项在此轮均首次通过。构建产物及模块依赖图的一致性检查通过。

### 自动发送时的纯语义记忆召回（2026-12-01 设计交接）

**待评估的问题。** 当关键词和轻量向量都漏掉一条适用记忆时，Gemma 能否把它补进本轮提示词，同时在库里没有适用记忆时选择零条？以统一分支 `d10ffad0` 为对照。当前默认先融合关键词排名与轻量向量排名，再由 Gemma 重排已有候选；自动路径的 `AUTOMATIC_SEMANTIC_ADDITIONS` 为 `false`。显式记忆搜索已经能补入纯语义候选。本节记录供后续评估的方案，候选数量、判别方法和上线决定均待验证。[基础召回](../../ruyi-workbench/app/src/06d-memory-domain.js) · [自动重排与显式搜索](../../ruyi-workbench/app/src/06hc-memory-semantic.js)

**已有实测。** 三组实验分别量了候选数量、独立题上的误放，以及原文过滤的效果。

| 实验 | 观测 | 对自动注入的启示 |
|---|---|---|
| 解压发布包，显式搜索 7 条合成记忆 | 3 个双答案问题从命中 3/6 提高到 6/6，2 个无答案问题均返回空。 | 多提名有机会找全相关项；这个规模不足以估计自动发送的误注入率。[发布包实测](151-3.1-pre-release-master-plan-20261118.md#842-默认-embeddinggemma-与显式记忆多条召回2026-11-26) |
| 独立冻结的 112 道小池题，真实 Gemma 离线评分 | 80 道正例有 77 道排第一、80 道进前五。绝对余弦 0.70 再加中性参照差值 0.070，空题误放仅从 28/32 降至 26/32，近主题空题仍误放 25/26。 | 单靠相似度很难排除“主题相同、所问事实缺失”。这些数字衡量字段放行，实际提示词需单独验收。[独立准入报告](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-independent-admission/README.md) |
| 已消费 V7-R3 开发矩阵及另编正反例 | 加入原文证据及分句规则后，空题误报从 39/132 降至 14/132，再降至 10/132，前五命中维持 126/136。另编的 32 对短句只测原文过滤，三种规则各自同时答对正反两侧的都是 0/32。 | 开发集上的改善尚不足以启用自动注入。后续重点检验主体、属性、数量归属和否定范围。[开发回放与对照](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-admission-dev/README.md) |

**拟评估的发送流程**

1. **独立提名。** 从本会话有权使用的全局及当前项目记忆头部中，让 Gemma 按语义分提名少量条目。提名可以发生在关键词零命中时。候选与现有名单按作用域和 ID 去重；固定选择、显式关闭、排除、过期和已确认的取代关系沿用现行规则。复用后台准备好的向量，评分、核验或缓存覆盖在现有发送预算内无法完成时，沿用基础结果。
2. **核对原文。** 用“本轮任务＋候选的原始记忆头部”判断这条事实或偏好是否适用于本轮，允许全拒。比如“我平时坐地铁上班”支持“我通常怎么去公司”，但没有回答“我每月通勤花多少钱”。比较成对判别、现有余弦与中性参照规则、原文过滤三种方案，特别检查换实体、换单位和反转否定的近似反例。成对判别的实现方式、准确度和本机开销都是评估项。
3. **有界注入。** 初版实验每轮最多补一条纯语义索引，仍按既有条数和字符预算渲染；候选名额已满时，分别评估仅用空位与替换末位的影响。披露前继续校验来源、版本和权限。先在隔离评测中记录本来会补什么，再检查实际发给模型的请求是否包含该索引、是否挤掉原先正确的记忆。默认发送策略的变更另行决定。

**如何决定是否值得实现。** 在同一批开发查询上并排跑现行基线、Gemma 独立提名、提名加原文判别。分别记录候选榜和最终请求；重点报告原基线漏掉的正确记忆补回多少、无答案回合误注入多少、正确基线项被挤掉多少，以及新增发送延迟和超时回退次数。无答案误注入率的分母是无答案回合数，分子是实际发出至少一条不适用的纯语义新增项的回合数；另报整条路径的无答案误召回，避免把两种口径混用。开发样本应覆盖无共同词的改写、中英跨语、短续问、近主题错事实和不同库大小。

先用开发集选方案并预登记参数、评分口径和一次性运行协议，再交独立评测者使用已封存的 224 题。该集有四个语言方向各 32 道正例及 96 道无答案题；按现有 SR2 无答案误召回 ≤5% 的要求，96 道最多误放 4 道，同时核对分语种召回和延迟。后续评估应给出相对基线的增益、仍会误注入的例子，以及是否具备启用条件。[冻结件交接](#后续完整-sr2-冻结件) · [3.1 发布判据](151-3.1-pre-release-master-plan-20261118.md#4-310-发布判据)

### 纯语义自动召回的开发集评估（2026-12-01）

按上一节流程，在统一分支 `fdd091be` 上用真实 D5 Gemma 和真实发送预检并排跑了 11 个臂。语料是 36、64、128 条三种记忆库上的 151 道开发题，其中 83 道有答案、68 道无答案；语料由实现者编写，经过独立标注复核。封存的 224 题未使用。以 128 条库为例：

- **召回。** 打开现有补入开关、每轮最多补一条（B-top1）时，有答案命中从 43/83 升到 72/83，没有挤掉基线原有的正确记忆。补回集中在跨语种：英问中从 4/21 升到 16/21，中问英从 4/17 升到 14/17。
- **误注入。** 同一配置的无答案误注入为 24/68。加中性参照差值 ≥0.070 后降到 14/68，召回不变，降下来的主要是闲聊和无主题短续问。再加原文关系规则降到 12/68，但少补回 3 题。
- **近主题缺事实。** 「女儿/儿子」「游泳日期/游泳时长」这类题，三种基于余弦或原文的判别都区分不了。
- **整条路径。** 现行基线自己就在 40/68 道无答案题上放出关键词命中的记忆，几乎都在近主题题目上。

打开开关后，产品把整批回验改为逐字段回验，每次发送多花 85–150 ms，p95 约 200 ms。保持整批回验、只改补入规则时，延迟与基线相同。另有 4 道题 Gemma 已把目标排第一，但因记忆段预算检查或 partial 回退没补进。

成对判别只做了离线测量：本机 Ollama 的 gemma4 e2b 跑在 GPU 上，单次 71 ms，适用对保住 31/33，不适用对拦下 168/181。合成「提名 3 条 → 参照差值 → 成对判别」后，128 条库的无答案误注入为 3/68，召回不降。这是开发集上唯一低于 5% 的组合，但产品不带生成模型，合成结果也没有计入预算回退。

**结论。** 现有任何不依赖生成模型的方案都达不到自动启用的条件。启用前要先拍板三件事：

1. 是否以及如何内置成对判别模型，含 CPU 机器上的耗时预算；
2. 补入时能否保持整批回验；
3. SR2 的 ≤5% 是否覆盖整条路径。若覆盖，现行基线的关键词误召回要先处理。

三件事定下后再预登记参数，交给独立评测者使用封存题。[量具、逐题结果与限制](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-auto-recall-dev/README.md)

### 拍板后的评估：整批回验、参照差值与专用门槛（2026-12-01）

**维护者拍板。** 不内置成对判别模型。另交两项评估：补入时能否保持整批回验；SR2 的口径和门槛，允许结合收益适当放宽。

**整批回验可以保留。** 整批回验在准入首尾两个边界对全部候选做文件复核，中间的选择是同步的，披露前的逐文件复核也不变，因此 stat 的文件只多不少。补入打开后，用逐字段和整批两种模式跑同一组改动，两种模式全部拦住，包括同尺寸改写、披露前改写、删除、会话排除和加密换钥匙。回验次数从 23 次降到 11 次，真实链路上 128 条库的发送耗时 p95 与基线相当（36.0 ms 对 35.9 ms）。请求内编码期间的改动还没有覆盖，上线时要补上。

**参照差值建议预登记 0.11。** 在整批回验下比较 6 个档位：

- 128 条库：有答案命中 43 → 68/83，挤掉 0，有答案错补 1/83，无答案误注入 5/68；
- 其中无主题题 0/20，近主题 5/48；
- 0.11 与 0.10 补回相同，错补更少，也离 0.09 → 0.10 的误注入断崖（11 → 5）多一档余量。

这是在本开发集上调出来的值，须由独立验收集检验。

**剩下的误注入集中在跨语种。** 5 次中有 4 次是跨语种近主题题（英问中 2/6、中问英 2/5），参照差值提到 0.12 也压不下来。跨语种恰好又是补回最多的方向。

**建议另加一道自动语义补入专用门槛，会话搜索的 SR2 仍须通过。** 这道门槛有三个特点：

- 只计实际发出的纯语义新增；
- 按比率、按组分别设限：近主题、无主题、有答案错补、收益、延迟、回退；
- 整路径误召回照常报告，不作门槛。关键词基线的误召回另立工作项。

维护者 2026-12-01 拍板：跨语种近主题误注入的上限放宽到约三分之一，换取跨语种召回。门槛据此改为：近主题总体 ≤15%，同语种每个方向 ≤25%，跨语种两个方向合计 ≤1/3。开发集跨语种读数 4/11（36%），略高于 1/3，但样本只有 11 题，以独立验收集为准（跨语种合计 ≥20 道，最多允许 6 道）。

**验收不用封存的 224 题。** 它是会话搜索的消息语料，只能用一次，SR2 还要靠它。上一节「交独立评测者使用已封存的 224 题」的安排，对这条路径改为：另冻结一套记忆形态的验收集，按语种方向、近主题/无主题、库大小和约定/偏好多少分层，构成见证据页。

**落地清单。** 产品实现等维护者确认后再做：

1. 打开补入；
2. 整批回验的启用条件与补入开关解耦；
3. 每轮最多补一条，已在名单里的条目（含规则补位）不再提名；
4. 参照差值 0.11，32 条参照向量按模型指纹缓存；
5. 竞态组（补上请求内编码）和补入质量转成常规测试。

[门槛表、逐项读数与复核记录](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-auto-recall-dev/README.md#第三轮维护者拍板后的两项评估2026-12-01)

### 纯语义自动补入的产品实现（2026-12-01，默认关）

按上一节的落地清单实现：

- 新增配置键 `memoryAutoSemanticAdditionsV1`，默认关；
- 自动发送一律整批回验；
- 每轮至多补一条，且不提名本轮名单里已有的条目；
- 参照差值 0.11，参照向量只在后台预编码；
- 补入超预算时只放弃补入那一条。

用真实 Gemma 在三种库上复现第三轮 0.11 档的读数。128 条库：有答案命中 43 → 68/83，挤掉 0，有答案错补 1，无答案误注入 5/68，回退次数与基线持平，发送延迟 p95 比基线多 9.7 ms。新增常规 e2e 覆盖开关、参照缓存、选择规则、预算和六种改动竞态。

打开默认值之前，仍须由独立出题者冻结记忆形态验收集，按上一节的专用门槛一次性验收。[实现说明与复现数据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-auto-recall-dev/README.md#产品实现2026-12-01)

### 默认开启与本机实测（2026-12-01）

**维护者拍板：纯语义自动补入默认开启**，不等独立验收集；显式 false 可关闭。

用维护者本机的真实记忆库（23 条）和最近 150 条真实用户消息回放发送预检，结果如下：

- 有补入的回合 3 次（2%），没有挤掉原有记忆；
- 发送延迟比关闭时中位多 0.9 ms、p95 多 3.8 ms；
- 3 次补入里 2 次明显无关、1 次勉强相关。样本太少，不足以估计比例，记忆形态验收集仍建议冻结，用于事后核对。

回放还暴露一个与开关无关的已有问题：同一条 876 字消息连续 3 次查询编码超时后，语义层约 30 秒内都报 `overloaded`，期间的发送全部退回基线；单条长消息本身也超出 400 ms 发送预算。前一个问题已在下一节修复，长消息预算仍待定。[实测方法与读数](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-auto-recall-dev/README.md#默认开启与本机实测2026-12-01)

### 长消息连续软超时后语义层 30 秒 overloaded（2026-12-01 修复）

**现象。** 自动召回本机回放里，开关开或关都有 34/150 次发送在一条长消息超时后连续返回 `overloaded`。用 D5 Gemma 在隔离家目录复现：128 条合成记忆头，同一会话连发 3 次单条查询编码约 430 ms 的长消息（发送预算 400 ms，查询写入 worker 时只剩约 335–386 ms），随后每 0.5 s 发一条短消息。3 次 `timeout` 之后 37 次短消息全是 `overloaded`，每次白等约 285 ms 才退回关键词基线；最后一次在第一条长消息后 30.6 s，31.4 s 才恢复重排。只超时 1 次时下一条短消息立即重排。全程 worker 回收为 0。[修前](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-soft-timeout-breaker-before.json)

**根因。** 来自 L5b 的软超时断路器（`06hb`）：连续 3 次软超时后固定暂停准入 30 s，暂停期间一发都不放行。长消息的超时是请求体量超过发送预算，每次都会确定性复现，并不说明 worker 变慢；但断路器分不出这两种情况，暂停期间又没有任何请求能证明 worker 健康，只能干等 30 s。worker 本身没有卡住：被放弃的长查询约 430 ms 内编完并释放租约，下一条请求在前一条软超时后约 60 ms 就发出了。`06ha` 的 `overloaded` 轮询在暂停期间一直重试到发送期限，所以每次发送多等约 285 ms。`callMsPerText`/暖查询预算与本问题无关：358e5a14 之后，暖发送查询只看运行时估计，长消息超时不会抬高后续短消息的预算。

**修法。** 断路器改为半开。连续 3 次软超时后只暂停 `softTimeoutProbeMs`（默认 1 s），之后照常放行，租约仍保证一次只有一发。第一次成功即合闸；合闸前每再软超时一次，暂停翻倍，上限仍是 `softTimeoutCooldownMs`（30 s），所以持续变慢时仍会收敛到原来的 30 s 保护。暂停中的 `overloaded` 带 `retryAfterMs`：`06ha` 在剩余预算内等得到就等到暂停结束再试一次，等不到就立即退回基线，不再空转。独立复核又补了三处：worker 意外退出时，继任 worker 从合闸状态开始；半开状态闲置超过一个封顶暂停后自动合闸，闲置时间从请求准入时算起，探测请求自身的耗时不算闲置；等待加 5 ms 余量。同一复现序列修后只有 2 次短消息落在 1 s 暂停内（各 14–27 ms 即返回），第一条长消息后 2.3 s 恢复重排；单次超时仍不暂停。[修后](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-soft-timeout-breaker-after.json) · [单次超时](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-soft-timeout-breaker-after-once.json) · 复现脚本 `dev-harness/semantic/gemma-soft-timeout-breaker.cjs`（AMD Ryzen 5 5500，12 逻辑核；`--long-chars` 须按机器选到单条约 420 ms 且不超 512 token）

**测试。** `unit/semantic-lease-queue.test.js` 新增 5 件：请求体量超时只暂停探测间隔、首个短请求合闸；失败探测翻倍到封顶，成功后连同三振计数清零；意外退出后继任 worker 合闸；闲置超过封顶自动合闸；探测耗时超过封顶仍不被宽恕。`unit/semantic-budget-progress.test.js` 新增 1 件：暂停超出期限立即放弃，在期限内则等到恢复后重试一次。6 件在修前源码上均为红。两轮独立复核未发现缺陷，第一轮提出的 3 项风险与 1 项细节、第二轮提出的 1 项配置相关风险均已修复并补测。

**长消息本身仍拿不到语义重排（未改，待定）。** 本机混合中英文，单条查询编码约 0.33 ms/字：300 字 105 ms，876 字 302 ms，1,100 字 361 ms，1,400 字 474 ms；约 1,800 字超过 512 token，worker 以 `EG2_TOKEN_LIMIT_NO_TRUNCATION` 拒绝，状态报成 `unavailable`。纯中文每字约一个 token，876 字已约 420 ms。在 400 ms 发送预算内，约 1,000 字以上的消息在这台机器上每次都超时，两核机器门槛更低。可选的三条路：

1. **截断查询。** 与现行策略相冲突：查询被模型截断时状态记 `truncated`，不做重排。准入阈值是在整条查询上标定的；长指令里与记忆相关的内容未必在开头，截断后的向量会系统性偏向开头。不建议在没有评测时采用。
2. **长消息按长度另给预算。** 要用按长度的耗时估计（固定开销加上按 token 计的单位耗时，从回包学习），并设总上限（如 1.2 s）。只有长消息变慢 0.3–0.8 s，用户写一条千字消息的时间远大于此。这会改变 L1 的「发送前最多 400 ms」约定，需要维护者拍板。**推荐此项。**
3. **维持现状。** 修复后长消息只是自己退回关键词基线，不再连累后续消息。

另外，超过 512 token 的拒绝目前报 `unavailable`，容易被读成运行时故障。改报 `truncated` 要同步所有 `runtime.encode` 调用方，单列为后续项。

**独立复核。** 复核范围是 `06hb` 半开断路器、`06ha` 的 `retryAfterMs` 重试和新增单测，结论是没有中高等级问题：

- **租约仍限一发。** 软超时的请求要等 worker 回包才释放租约，持续变慢时不会比修改前放行更多请求。
- **旧成功不会误合闸。** 跨越暂停的旧请求，其成功回包不会合闸。
- **故障退避照旧。** 硬超时、强制回收与故障退避的交接与修改前相同。
- **重试有界。** 重试循环不忙等，也不越过期限。
- **测试有效。** 新增单测在旧的固定 30 秒实现上都会失败。

低等级记录：worker 意外退出时，若在退出观测完成前恰好触发软超时，会给继任 worker 记一次超时。这一竞态在修改前就存在，本次不改。另外三处测试缺口（软超时后迟到的成功回包、排队者在失败试探后拿到租约、预热成功不改断路器状态）列为后续补测。

### 长消息按长度另给发送预算（2026-12-01 维护者拍板后实现）

**拍板。** 维护者选上一节的第 2 项，原话「长消息按长度另给预算」。L1 的「发送前最多 400 ms」改为：短消息仍是 400 ms，长消息按查询长度加预算，总上限 1.2 s。

**实测依据。** 用 D5 Gemma 对四类文本（纯中文、英文、代码、中英混合）各取 10–1,700 字，读 worker 回包里的 `tokenCounts` 与 `metrics.workerEncodeMs`。
- **耗时。** 四类文本落在同一条线上：约 15 ms 固定开销加每 token 1.07 ms，512 token 约 0.55 s。
- **字数折 token。** 中文约 0.76 token/字，英文约 0.19，代码约 0.32，混合文本介于其间。纯中文约 670 字就超过 512 token，worker 拒绝编码；上一节「纯中文每字约一个 token、876 字约 420 ms」的说法不准，以此为准。

**做法。**
- **发送预算（`06hc`、`06d`、`01c`）。** 预算 = 查询编码估计（含 1.3 倍余量与 20 ms）+ 150 ms 固定开销，下限 400 ms，上限 1,200 ms；拿不到估计就按 400 ms。
  - `06d` 只传 `sendStartedAt`，不再自己算期限。`06hc` 在确定要跑语义层之后（开关、长度、库非空都过了）才按长度估计，计时仍从发送开始算。语义关闭的用户不会为估计而拉起运行时。
  - 记忆头准入和纯语义补入的参照打分都在同一个期限内完成，不另加时间。
  - 常量在 `01c`：`MEMORY_SEND_SEMANTIC_BUDGET_MS`（400，短消息预算兼下限）、`MEMORY_SEND_SEMANTIC_BUDGET_MAX_MS`（1200）、`MEMORY_SEND_SEMANTIC_OVERHEAD_MS`（150）。
- **按 token 学耗时（`06hb`）。** 常驻编码器从查询回包学「固定开销 + 每 token 耗时」。
  - **分两组拟合。** 短回包（预测 <128 token）定固定开销，长回包定每 token 耗时，都取中位数，交替 4 轮。
  - **钳位。** 固定开销 ≤ 300 ms，每 token 耗时在参照值 1.1 ms 的 0.5–5 倍之间。
  - **样本过期。** 环形缓冲 16 个；回包样本 5 分钟过期，超时下界 2 分钟过期。
  - **预测 token。** 发送前按字数预估：中日韩字 0.85、其他 0.34、另加 10，宁多勿少，封顶 512（worker 拒绝更长的查询）。另学一个「实际/预测」比值，只会调高预测，不会调低。
  - **接口。** `estimateEncodingBudget('query', n, texts)` 按文本给估计；不带文本的旧调用和文档仍用原来的每条均值。
- **超时下界（`06hb`）。** 现行 Gemma worker 过了期限才答 `EG2_DEADLINE`，不带 token 数与耗时，所以超时本身只能记为下界。
  - **只记长查询。** 只对预测 ≥128 token 的查询记。短查询只要几十毫秒，它的超时都是卡顿，不说明长度。
  - **取值。** 1.25 × min（实际经过时间，该请求的预算，为它预留的估计，1000 ms）。
  - **生效方式。** 下界不进中位数拟合，拟合之后作为该长度及以上的下限（按 token 比例缩放）。所以同时有普通长回包在时，它也不会被投票压掉。
  - **替换。** 同一预测长度的新下界替换更低的旧下界；该请求迟到的成功回包真记下样本时，删掉这个下界。
- **`06ha`。** 查询的预算提示带上查询文本，包括文档回填与进度预留两处。有按文本的提示时，不再取本地按调用均值作下限：那个均值同样会被长消息抬高。

**保证。** 不论样本如何，预测 ≤89 token 的查询估计 ≤ (300 + 5.5×89)×1.3 + 20 = 1,047 ms，加 150 ms 开销仍在 1.2 s 上限内，所以一定会发出，模型一直有新样本。学到的 token 比值在最大值时，89 token 约合 35 个英文字符或 14 个汉字；平常比值下远多于此。其他长度的查询被估计挡在发送之前，最长持续到样本过期（5 分钟）。

**已知局限。**
- 若短回包持续很慢（每条 ≥230 ms，持续卡顿或很慢的 CPU），而 5 分钟内又没有长回包，512 token 的消息估计约 1,065 ms，超过上限，会一直退回关键词基线。它实际约 0.8 s 本来放得下，是 1.3 倍余量把它推过了上限。修前所有长消息都退回基线，所以这不是退化。
- 发送仍要等 worker 租约。后台文档批次占着租约时，发送照旧返回 `overloaded`。

**修掉的一处连带问题。** 按条均值的查询估计会被长消息抬高。修前长消息都超时，均值学不到；预算放宽后长消息成功回包，均值随之上涨。6 条约 1.3 s 的长消息之后，短查询估计到 1,650 ms，超过它自己的 400 ms 预算，会在发给 worker 之前就判 `timeout`。

**真实 Gemma 复测。** 隔离家目录，128 条合成记忆头。300/876/1,100/1,400 字混合消息各发 5 次，每条长消息后跟一条短消息（共 20 条），每条尾部都不同，不命中查询缓存。脚本 `dev-harness/semantic/gemma-send-length-budget.cjs`（AMD Ryzen 5 5500，12 逻辑核）。修前是 a2b54db6 的 `server.js`，修后是本次最终产物。

| 消息 | 修前状态（预算 400 ms） | 修后状态 | 修后预算 | 修后耗时中位数 / 最大 |
|---|---|---|---|---|
| 300 字 | 5/5 重排 | 5/5 重排 | 400–440 ms | 179 / 191 ms |
| 876 字 | 1/5 重排，4 次 `timeout` | 5/5 重排 | 692–870 ms | 417 / 445 ms |
| 1,100 字 | 0/5，全部 `timeout` | 5/5 重排 | 975–1,015 ms | 511 / 520 ms |
| 1,400 字 | 0/5，全部 `timeout` | 5/5 重排 | 1,130–1,166 ms | 651 / 673 ms |
| 短消息 | 20/20 重排，88 / 129 ms | 20/20 重排，81 / 90 ms | 400 ms | — |

修前整段 14 次软超时，修后 0 次；两边 worker 回收都是 0。预算是上限而不是固定等待：1,400 字的预算接近上限，实际耗时约为预算的 57%。[修前](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-send-length-budget-before.json) · [修后](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-send-length-budget-after.json)

**测试。**
- 新增 `unit/semantic-query-length-budget.test.js`，18 件。假 worker 按 token 报耗时，并且和现行 worker 一样，过了期限只答 `EG2_DEADLINE`。覆盖：
  - 估计随长度增长，到 512 token 封顶；
  - 从不同长度的回包学出两项耗时；
  - 长消息之后短查询照常发出，排队时也按自己的估计等租约；
  - 固定开销高的机器长消息仍在上限内；
  - token 被低估的长消息超时一次后放得下，包括有普通长回包同时在的情况；
  - 短查询超时不学；
  - 下界的过期、预留时间封顶、被自己的迟到回包取代、不记样本的迟到回包不删下界、同长度只留最高；
  - 慢回包（含单个慢长回包）不挡短发送与中等长度发送；
  - 最坏样本加最大 token 比值时短消息仍能发出；
  - 回包样本过期。

  在修前的 `06hb` 上 18 件中 17 件红（唯一的绿件钉的是修前本就成立的「固定开销高的机器」情形）。另做逐条变异：逐一撤掉以下每项，都至少有一件红。
  - 各钳位；
  - 中位数（改成均值）；
  - 两种过期；
  - 预留时间封顶；
  - 同长度替换；
  - 短超时不学；
  - 迟到回包删下界及其样本条件；
  - 下界改回参与投票。
- `unit/memory-send-budget.test.js`：
  - 06d 调用点改为只传 `sendStartedAt`；
  - 钉住三个常量与预算公式；
  - 按长度的发送：500 ms 编码的长查询在 400 ms 期限内拿不到重排、在按长度的期限内拿得到；
  - 短消息预算保持 400 ms，不带期限的默认路径也按长度计算；
  - 预算从 `sendStartedAt` 起算；
  - 语义关闭时不估计。
- `unit/semantic-lease-queue.test.js`：一件断路器测试把超大请求改为 `document`。原因是：查询软超时后会抬高自己的估计，同样预算的同一查询会在发送前被挡下，到不了断路器。断路器本身的语义不变，这件测试在修前与修后的 `06hb` 上都是绿。

**独立复核（五轮）。** 范围都是本次改动（`01c`/`06d`/`06ha`/`06hb`/`06hc` 与新增测试、复测脚本）。
1. **第一轮。** 一项中等：现行 worker 超时不回 token 数，迟到回包学不到东西，预算一旦给短永远学不到。另有若干低等级项：拟合会卡住、预测误差学不到、语义关闭时也估计、`06ha` 本地均值被抬高、测试缺口。全部修复并补测。
2. **第二轮。** 一项高：一次卡住的短查询记下的墙钟下界，可让所有估计超过上限且永不恢复。改为只记长查询、按预算封顶、加过期、被迟到成功回包取代。
3. **第三轮。** 一项中高：几次真慢的回包（例如检索时的 CPU 争用）把基于均值的固定开销推到上限，所有短发送被挡且无法自愈。另有中等长度卡顿与墙钟回退两项低等级问题。改为稳健拟合，修正注释。
4. **第四轮。** 两项高：一个慢的长回包让短发送永久被挡；短样本扎堆时 Theil–Sen 失效。另有一项测试钉不住稳健拟合。改为上述两组中位数加钳位，回包样本也过期，并补齐逐条变异测试。
5. **第五轮。** 确认保证与收敛。一项中等：下界作为中位数里的一票会被普通长回包压掉，改为拟合后的下限。两项低：保证的前提应写成「预测 token」并放宽到 89，已改写并补测；迟到回包没记下样本却删了下界，已修。修正失实注释。剩余一项低（持续慢时 512 token 消息可能一直超上限）记入上面的已知局限。

超过 512 token 的拒绝仍报 `unavailable`；改报 `truncated` 仍是后续项，本次不改。

### 完整 SR2 的运行与计分（2026-12-02）

完整题库使用 1,000 条消息、224 道查询。量具按原顺序将每 40 条消息装入一个会话，以 (sessionId, messageId) 精确回溯来源。实际索引和搜索仅收到消息正文及当次问句。题库与复核表各自按封存摘要校验。四组正例各 32 题，96 道空题一律进入分母；摘要另报每组命中、错误、完整覆盖及审核类别。逐题输出记录查询摘要与结果摘要，不写出问题或原文。来源引用异常会计为该题错误。

独立评测者在候选确定后使用同一工作树、离线包和 Node 完成下列步骤。收据目录使用仓库中的新目录。三个运行入口以排他创建方式保留原始回执。正式运行须登记执行环境和两核计时配置；千片段暖性能和质量各自使用单独进程。

1. 运行 `node dev-harness/semantic/sr2-product-evaluation.cjs freeze <解包目录> <收据目录>/freeze.json`。冻结服务、源码切片、夹具、模型、运行时锁、Node 和评分程序的摘要。
2. 在两个逻辑处理器上运行 `node dev-harness/semantic/sr2-product-evaluation.cjs hot <解包目录> <收据目录>/hot.json`。预热 1,000 片段，再测 20 条不同问句，保留每条端到端耗时、查询编码耗时和覆盖状态。
3. 由保管方执行一次 `node dev-harness/semantic/sr2-product-evaluation.cjs quality-full <解包目录> <收据目录>/quality-once.json <封存目录>/corpus.json <封存目录>/review.json`。预热使用固定的非题库问句，最多十分钟；随后的 224 次测量保留超时、部分结果和错误。运行中断时保留现有回执并登记已暴露范围。
4. 运行 `node dev-harness/semantic/sr2-product-summary.cjs <收据目录>`。两次运行必须绑定同一冻结文件。按 151 §8.51 的 10% 与 1,100 ms 计分，其他指标沿用发布检查。开发回放和冻结演练另存。

### 开发候选与冻结决定（2026-12-02）

十字段候选在已消费 V7 R3 的正例前五从 97/136 提高到 126/136，空题误报从 30/132 降至 13/132。另用同主题、不同事实的 32 对既有开发对照，同一候选在空题池仍误报 27/32，两侧同时正确 0/32。本轮保留实验结果，正式题继续封存。两核 1,000 窗的当前产品端到端 p95 为 840 ms，查询编码 p95 为 188 ms。编号错配的 12 次空结果覆盖状态已单独修复并复测。[开发协议、分组结果及原始回执](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-sr2-development-20261202/README.md)

### 十字段搜索候选的冻结与一次性验收（2026-12-02）

维护者选定十字段策略作为 3.1 搜索候选。提交 1b000f05 的 Slim 包完成冻结，正式题由本轮实现者在本机执行一次。224/224 完整，正例前五 91/128，MRR 0.6702。中查中、英查英各 30/32，中查英 29/32，英查中 2/32。空题误报 67/96（69.8%）。双核千片段 20/20 完整，端到端 p95 827.3 ms，编码 p95 200.3 ms。SR2 未通过。题库已登记消费，后续策略验收需要新题。[冻结、质量与性能回执](evidence/semantic-retrieval-20261116/sr2-ten-field-20261202/summary.json)

### 关键词分流与混合检索开发实验（2026-12-02）

短关键词走单字段，带有明确约束的查询及自然问句走十字段。在已消费的 268 道开发题上，分流版与冻结候选的结果摘要逐题一致，前五命中 126/136、空题误报 13/132。修正版 Slim 的开发副本使用重新编译的 EXE，包内 Node 与 EXE 各通过 43 项搜索断言，覆盖原六项回归。[路由差异、包内回执与复现方法](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/sr2-natural-question-route-dev-20261202/README.md)

八种离线组合中，十字段加中性参照分差把普通开发集的空题误报降至 10/132，前五仍为 126/136；32 道同主题缺事实题的误报仍为 27/32。冻结候选在同一批文本的不同布局下，正确消息引用从分开会话的 24/32 降至同一会话的 13/32。下一轮优先比较在同一会话内复核两处摘录再选引用，按问句的对象、属性和状态评分。3.1 的 SR2 保留既有正式判定。[八种组合对照](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/sr2-hybrid-fields-dev-20261202/README.md) · [同一会话的引用和拒答实验](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-hybrid-layout-20261202/README.md)

### 同会话双摘录的产品验证（2026-12-02）

在授权与隐私投影的原预算内，为同一会话比较最多两条消息，仍向用户显示一条引用。问句分流对照、整段确认状态、按属性子句、按已定或待定意图四版的同会话正确引用分别为 13、16、13、14 道（共 32 道），混合属性正确引用分别为 12、10、14、12 道（共 16 道）。两组指标的收益没有集中在同一版。独立中英状态对照中，问句分流、子句和意图三版均为 29/32，逐题相同。三个实验版本的常规开发回放均保留原结果，近主题空题仍误报 27/32。已生成子句和意图两个 Slim 开发 ZIP 并经解包验证。冻结候选保留原状。[完整结果、分支及包验证](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/152-two-source-20261202/README.md)

### 单模型弱匹配过滤（2026-12-02）

按维护者决定，显式会话搜索沿用包内已有 Gemma，避免独立重排模型的下载、装载和常驻开销。开发候选 `6f8d22f3` 在已有查询向量上增加一次固定参照点积，弱匹配低于门槛时从结果列表滤去。268 题实测从 13/132 道空题误报降到 10/132，正例仍命中 126/136，逐题查询编码调用数相同；32 道同主题缺事实题仍误报 27 道。Slim 开发包搜索和升级演练通过，普通主动搜索 P95 794 ms，查询编码 P95 192 ms。正式候选与发布判定保留既有记录。[实现、资源与可复算数据](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/sr2-answer-support-20261202/centroid-product.md)

维护者随后接受这版显式搜索的当前表现。3.1 本地集成沿用该单模型实现，已完成 SR3 四入口验收，并进入连续压缩后的原文恢复测试。[3.1 总计划 §8.54–8.56](151-3.1-pre-release-master-plan-20261118.md#854-接受单模型显式搜索进入-sr32026-12-02)

### 自动补入独立实包验收（2026-12-02）

独立记忆题集现已消费。四库合计增量误注入 20/288 个无答案回合。36 条和 128 条稀疏库的近主题误注入分别为 25.0% 和 16.7%，两种稠密库的命中收益均为零。按本计划分库判门，当前默认补入未通过 SR5。[首次出站证据与专用门槛](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/sr5-independent-wire-20261202/README.md)

### 修正版与旧包在新题上的配对复测（2026-12-03）

修正版按真实可见记忆头检查可识别的事实提问，并给真实命中和新增行保留发送空间。稠密库的正确命中由 74/160 提升至 127/160，稠密库误注入也从 1/144 增至 25/144。稀疏库误注入从 30/144 降至 25/144。当前改动未通过预登记门槛，保留为单独候选。后续准入仍须区分同主题的不同属性、对象与角色。[同题实包结果与出站行](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/sr5-independent-wire-20261203/README.md)

### 跨语言属性核验的独立复测（2026-12-03）

修正分支的 `6013d1a4` 按所问属性及其取值核验可见记忆。在另外 152 道独立新题的 2,432 次首次发送中，相对同分支上一版，跨语言近主题误注入从 54/96 降到 29/96，有答案命中从 274/320 降到 242/320。少掉的 25 次跨语错补中，11 次在预检中明确记为缺少所问事实，14 次发生在检索回退期间。新版 36 条稀疏库默认臂回退 147/152 次，另三库仍超过近主题门槛。SR5 未通过，修正版留在原分支。[复测、出站实例和回退分析](https://github.com/wangzhe04/ruyi-workbench-oss/blob/v3.1.0/docs/optimization-plan/evidence/semantic-retrieval-20261116/sr5-attribute-wire-20261203/README.md)

维护者在这轮独立实测后接受 `6013d1a4` 的当前表现，作为 3.1 的默认自动补入实现。集成提交为 `ce81e385`。原有验收门槛和回退记录继续保留，下一项为 SR6。[3.1 总计划 §8.63](151-3.1-pre-release-master-plan-20261118.md#863-接受-sr5-当前表现进入-sr62026-12-03)
