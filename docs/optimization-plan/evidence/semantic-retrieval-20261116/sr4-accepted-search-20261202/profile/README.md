# SR4 压缩恢复的单模型耗时诊断

连续两次 L2 压缩后，用同一组三个固定问句分别在同回合调用 `observation_recall` 三次。9 次完整消息池检索中，**2 次语义就绪、7 次超时**。按工具返回的引用重读原文、核对准确金额成功 **3 次，涉及 2 个不同问句**。第三次重读发生在完整消息池超时的调用，期间另有一次限定消息序号的检索。工具可以结合多个来源返回引用。[场景回执](package-observations.json) · [逐次汇总](summary.json)

| 问句顺序 | 可见消息片段 | 三次完整池进入时已缓存的文档数 | 实际提交给 worker 的文档数 | 语义就绪次数 | 原文重读正确次数 |
| --- | ---: | --- | --- | ---: | ---: |
| 1 | 19 | 0、0、0 | 19、19、17 | 2 | 2 |
| 2 | 21 | 0、0、0 | 12、16、16 | 0 | 1 |
| 3 | 23 | 0、0、0 | 19、21、21 | 0 | 0 |

完整池共向同一个 Gemma worker 提交了 **160 个文档片段**。每个新问句第一次编码查询，后两次均复用查询向量。每次完整检索能观测到的文档编码用时为 712–886 ms，来源核验总计 34–48 ms。7 次检索累计等待编码资源不足 1 ms，另外两次为 42.5 和 50.3 ms。限定消息序号的一次调用复用了 1 个文档向量，新增提交 0 个，约 10 ms 完成。部分编码响应没有上报 worker 内部时间，汇总逐次列出缺测数。多项计时可重叠。[原始逐次计数](profile.ndjson)

消息检索的缓存键包含调用范围、模型、每条消息的原始及投影摘要、窗口坐标和提交证明的 epoch 与 revision。查询向量只按范围、模型和查询文本复用。这次直接测到了全部完整池的文档缓存初始命中数为 0，采集项未包括每次 epoch 和 revision 的具体值。诊断支持将重复文档编码列为本次消息检索的主要耗时。可对照未插桩的可执行文件回执，其中三个问句分别对应 27、29、31 个消息片段。[独立可执行文件回执](../budget-diagnostic/package-observations.json)

## 采集边界

使用解包的 Slim Node 加载同包 `app/server.js`，在该测试进程内计时。源文件与模型包按 SHA-256 绑定，原文窗口、准入规则、1000 ms 期限和模型参数沿用原场景。包内 Node 启动同一 Gemma，本地脚本化 provider 发出工具调用。场景回执中的 `executableSha256` 标识同包 `Ruyi.exe` 的文件字节，本次服务进程的入口是包内 Node。首份原始日志 SHA-256 为 `83ef316eec96d025df0f9be539f62ec388a48e57c146a2b3a780dff0b7be83d2`。[工具回合日志](profile.log) · [进程内计数挂接](launch.cjs)

窗口计时从进入观测准入函数起算。前置读取、分片、后续当前会话全文索引和 provider 往返落在窗口计时之外。来源检查覆盖该函数传入的异步核验回调，等待时间测量具体作用域的 worker lease，文档提交在实际写入编码请求的代码位置计数。此轮没有工具快照片段进入被计时的准入函数。完整池的片段数随该轮真实消息历史增长，性能复跑可能出现不同的就绪率和引用。

## 复算与复跑

在本目录执行以下命令即可复算首份结果，命令只读取已有回执。第二行验证与入库汇总逐字节一致。

```powershell
node summarize.cjs
node -e "const fs=require('node:fs'),cp=require('node:child_process'),a=require('node:assert/strict');a.deepEqual(cp.execFileSync(process.execPath,['summarize.cjs']),fs.readFileSync('summary.json'))"
```

要重新采样，将前三个参数填为源码仓、已解压的同一 Slim 包和一个新的输出目录。父目录应已存在。启动器先核对原场景脚本、题组、server 和 portable lock 的哈希，随后用包内 Node 启动隔离测试。原始计数写入新目录中的 `profile.ndjson`，provider 场景回执写入 `package-observations.json`。日志默认输出到终端。

```powershell
node run.cjs <repository> <extracted-Slim> <new-output-directory>
node summarize.cjs <new-output-directory>
```
