# 开发题质量复核

## 基线与运行环境

基线为问句分流版 `a8306ff0`。先从该提交的实际工作树载入加密索引、会话搜索与隐私投影夹具，使用同提交对应的开发包和包内 Node 重跑三个布局，96 次查询全部完整。原始回执与上轮开发布局按字节比对相同，SHA-256 为 `998d76fdad5757a29dc2d4ad97f420db4cc7772f0e6835184abb7f6096bd02fd`。[基线布局回执](../152-hybrid-layout-20261202/natural-question-layouts.json) · [基线 268 题开发回执](../sr2-natural-question-route-dev-20261202/development.json.gz)

各候选使用独立工作树、对应的包和单独的临时数据目录。开跑前检查 `app/build.js --check` 和包内 `app/server.js` 与工作树生成物的 SHA-256。量具从候选工作树解析索引代码、消费者和夹具。结束后再次核对生成物、两个关键切片、夹具、开发回放程序、Node 与模型锁，逐次摘要位于各自的 `quality-summary.json`。质量回放并发运行，性能数据应参阅单独的热搜索测试。

## 评分口径

布局开发集包含 32 个问句，每个问句配一段可回答的消息和一段同主题缺事实的消息。分会话测试放入全部 64 段，每段一个会话；同会话测试放入相同的 64 段，每对一个会话，正确消息在首尾交替出现。两者均检查前五结果中是否含正确的具体消息引用。第三种布局只放 32 段缺事实的消息，返回任意结果即计为误报。各布局请求取十条，评分看前五条。原始回执的 `unchanged` 表示直接评估实际返回；`unknownVeto` 和 `regroupedAfterProjection` 是研究用后处理结果。

268 题是已消费的 V7 R3 开发集。用真实模型和已启用加密的会话搜索 UI 路径检索，一题一评，136 道正例计前五命中和 MRR，132 道空题计误报。对比摘要包含结果 ID、消息引用、摘录及匹配模式。每次仍只有一个文档占一个会话，因此 268 题主要衡量原查询路径是否发生连带变化。下一次正式资格验证需要新的独立材料。

### 复跑

从候选工作树根目录运行。将 [布局量具](../../../../../dev-harness/semantic/session-evidence-layout-dev.cjs) 的原始字节复制到该工作树的 `dev-harness/semantic` 目录，保证相对依赖落到同一版本。每个输出使用新的文件名。

```powershell
& "$Pkg/runtime/node/node.exe" dev-harness/semantic/session-evidence-layout-dev.cjs $Pkg $LayoutOutput
& "$Pkg/runtime/node/node.exe" dev-harness/semantic/sr2-product-evaluation.cjs quality-warm $Pkg $QuestionsOutput $ConsumedV7R3
```

两项量具固定的输入摘要分别为 `22c72de33d79c26d8121df5ed64288ae48e7b12e37db4f4a99ed60a092e7d1a2` 和 `63a03095d788dbf4cb0275037145cb6584cb971501f42ccd9999456d55e89dc3`。[双摘录 v4](dual/quality-summary.json) · [按子句核对 v5](dual-clause/quality-summary.json) · [查询状态匹配 v6](status-intent/quality-summary.json)

## v6 缺事实题的误报来源

保持同一产品服务、模型、32 个缺事实会话和 32 个问句，仅在开发量具临时副本中记录实际披露结果前五条的会话序号。序号与题号相同表示该题原配的同主题干扰消息，其他序号代表同一空题池的其他会话。32/32 完整，每道题的返回条数均与原布局回执吻合。

| 实际前五结果 | 题数 |
|---|---:|
| 仅配对干扰 | 4 |
| 仅其他会话 | 2 |
| 配对干扰及其他会话 | 21 |
| 空结果 | 5 |

81 条错误引用中有 25 条来自配对干扰，56 条来自其他会话。在固定的已披露前五中，即使移除所有配对干扰，仍有 23/32 道题返回错误引用；这里没有模拟后续候选递补。复算时对布局量具单独复制的副本应用补丁，运行相同的开发包和工作树。逐题数据只保存索引和题型。[匿名序号与计数](status-intent/negative-origin.json) · [量具观测补丁](status-intent/negative-origin.patch)
