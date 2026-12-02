# SR4 压缩后的原文恢复

本轮在产品提交 `b4d3e831` 的同一份 Slim 包上验证。两次完整 L2 压缩后的原文重读和已测授权边界通过。自然语言改写的首次完整三题均超时，SR4 的语义定位仍待通过。[实测汇总与文件哈希](summary.json)

| 路径 | 观察结果 |
|---|---|
| 同会话工具原文 | 真实 `Ruyi.exe` 接受连续两次 L2 请求。其间新增文件读取回合，压缩估算分别从 3786 降至 435、3554 降至 503 tokens。摘要没有测试值。新回合从恢复索引列出的三个引用中读取第一条，取回工具原值。原先签发的 `history:v2` 引用也可重读。[实包回执](package-observations.json) |
| 同会话消息与跨会话权限 | Gemma 就绪时，关键词检索定位原用户消息，`message:v2` 读取返回正确金额。另一会话使用两类引用均被拒绝。工具快照通过恢复索引定位。该轮快照查询的语义状态为 `unavailable`。[实包日志](package.log) |
| 受管主 CLI | 在本地 Claude stream-json 与 Kimi ACP 模拟客户端下，实际包内 Node、服务及 stdio MCP 完成消息检索和精确重读。回合结束后旧授权被拒绝。该组关闭语义编码，覆盖工作台持有的记录。[Claude](managed-cli-1/claude.json) · [Kimi ACP](managed-cli-1/kimi.json) · [运行绑定](managed-cli-1/bindings.json) |
| 原文与快照边界 | 源码夹具通过 9 项会话及归属检查、38 项消息回读检查、5 项压缩前提交检查和 11 项快照容量检查。覆盖子代理拒绝读取主会话引用、原文改写与隐私规则变化、重启验证和快照缺失。[会话](scope.log) · [消息](messages.log) · [压缩前提交](precompact.log) · [快照](snapshot-cap.log) |

### 语义定位的各轮结果

| 运行 | 结果 |
|---|---|
| 冷启动 | 成功重读值。消息语义状态为 `loading`，最后一次 L2 的输入和输出 token 数相同。[回执](initial-cold/package-observations.json) |
| 暖机与关键词基线 | 两次 L2 确实缩短历史。原消息命中记录 `lexicalScore=3`。[回执](warm-lexical/package-observations.json) |
| 开发探索 | 首条探索短语以 0.7164 纯语义得分命中并重读原值。这条探索短语单独记录。[回执](exploratory-meaning/package-observations.json) |
| 固定三题首轮 | 第一题纯语义得分 0.7827，重读原值正确。探针复用了工具调用 ID，后两题没有收到可计分的工具响应。[固定题及逐题判据](meaning-fixtures.json) · [首轮回执](fixed-first/package-observations.json) |
| 首次完整固定三题 | 按原顺序使用独立工具调用 ID。三次工具调用均返回，三个结果均为 `timeout`、部分覆盖、未命中。该次运行的退出码 0 表示三份响应均已采集。[回执](package-observations.json) · [命令与退出码](package-run.json) |
| 同回合诊断 | 每题在同一回合内连续读取三次。三组各有 27、29、31 条符合条件的消息，9 次均超时且未命中。端到端工具往返耗时 2015–2345 ms。关键词仍可重读原值，断言“消息语义状态为 ready”失败，程序退出码为 1。[回执](budget-diagnostic/package-observations.json) · [日志](budget-diagnostic/package.log) |

这个版本给已提交消息的语义评分设置 1000 ms 截止时间。剩余时间不足以启动编码或超过截止时间时，评分器可返回超时。上述往返时间包含整次工具调度，回执没有单独测量各阶段耗时。

### 核对与重放

在仓库根目录的 PowerShell 中，将 `$pkg` 指向已解压的 Slim 包，用 `$run` 指定一个新目录。校验命令读取归档、Git 中的原始夹具及包内文件。探针使用合成会话和本机回环对话提供方，包内 Gemma 执行向量编码。重放不会复现带随机签名的引用摘要或保证相同耗时。

```powershell
$repo = (Get-Location).Path
$evidence = Join-Path $repo 'docs/optimization-plan/evidence/semantic-retrieval-20261116/sr4-accepted-search-20261202'
$pkg = (Resolve-Path 'path/to/extracted-Slim').Path
$run = Join-Path $env:TEMP ('sr4-replay-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $run | Out-Null
node "$evidence/verify.cjs" $repo $pkg
node "$evidence/package-probe.cjs" $repo $pkg "$run/observations.json" "$evidence/meaning-fixtures.json"
node "$evidence/budget-diagnostic/package-probe.cjs" $repo $pkg "$run/diagnostic.json" "$evidence/meaning-fixtures.json"
node "$evidence/managed-cli-probe.cjs" $repo $pkg "$run/cli"
```

各轮目录保留当次使用的探针、日志、命令和观察回执。复跑历史轮次时，选择对应目录的探针并使用新的输出路径。源码夹具的命令分别记录在 [scope.json](scope.json)、[messages.json](messages.json)、[precompact.json](precompact.json) 和 [snapshot-cap.json](snapshot-cap.json)。
