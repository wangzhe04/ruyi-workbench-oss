# SR6 隐私网关与加密恢复验证

2026-12-04 在 Windows 10.0.26300 开发机上，用 slim 候选包自带的 Node 24.14.0 完成 11 项定向测试。开始时间为 04:22:23 UTC，结束时间为 04:23:30 UTC。所有输入均为合成数据。语义编码在这组测试中关闭，隐私投影、鉴权、引用加密、模型发送、冷恢复使用实际产品代码。包 SHA-256 为 `cf1aae6b4bf93e20a348c5566bd3935dba847290279ad3685d991583361cf666`。[包与成员摘要](../sr6-slim-soak-20261203/package-binding.json) ｜ [运行记录及逐文件 SHA-256](windows-local/run.json)

| 门项 | 实际观察 | 原始记录 |
| --- | --- | --- |
| sameLengthPinDictionary | 固定两条四位 PIN 分别进入同一条消息模板；两侧查询和回读都得到隐私别名，消息和会话结果中对两种候选内容及行摘要的匹配数均为 0。 | [四条输入](windows-local/projected-pairs.json) |
| sameLengthNameDictionary | 两个二字姓名分别进入同一模板。两侧均提交给真实工具结果网关；同一条消息两次签发了不同的认证密文，发布结果中候选摘要匹配数为 0。 | [四条输入](windows-local/projected-pairs.json) |
| messageQuery | 第一次模型请求触发消息查询，第二次返回可用的 v2 引用及隐私别名，第三次收到该引用的原文投影。 | [实际 HTTP 模型回合](windows-local/provider-message-query.json) |
| sessionSearch | 在 `threads_search` 的模型授权范围检索 13as。四条消息均按其会话和消息标识定位，旧的 `contentRevision` 字段缺席。 | [会话检索和发布结果](windows-local/projected-pairs.json) |
| snapshotQuery | 已提交并压缩的工具历史按原数值查询，v2 快照引用回读得到确切内容。恢复后另以增强隐私网关回读。 | [快照测试](windows-local/observations.log) ｜ [恢复后查询](windows-local/native-restore.json) |
| legacyInputOpaqueOutput | 回读接口接受旧快照引用；文本和 JSON 缩减标记在真实 HTTP 发送前转为密文，原持久历史保持完整。 | [旧引用回读](windows-local/observations.log) ｜ [文本](windows-local/provider-text-reducer.json) ｜ [JSON](windows-local/provider-json-reducer.json) |
| providerReplay | 已存的工具调用参数和结果含旧引用。接收方实际收到两次请求，均无旧引用或合成明文 PIN，且能用新的密文引用读取证据。 | [实际工具重放](windows-local/provider-tool-replay.json) |
| compactionEgress | 向工作台发起手动二级摘要，HTTP 200。回环服务商收到一条非流式摘要请求，含合成公开对照和真实隐私别名，未见私有值和旧引用。一级压缩另观察到只生成密文引用。 | [二级压缩发送](windows-local/compaction-egress.json) ｜ [一级压缩](windows-local/observations.log) |
| tamperDenied | 增强网关拒绝改动后的消息引用；凭据库另外核验密文与认证标签变化均返回解密失败。 | [网关回读](windows-local/messages.log) ｜ [凭据库四项测试](windows-local/vault.log) |
| crossSessionDenied | 在另一条拥有相同明文的会话中，恢复前签发的引用返回 `observation_recall.invalid_ref`。 | [原引用的回读](windows-local/native-restore.json) |
| cancelDenied | 四条已取消的引用回读均返回 `observation_recall.scope_changed`。已有定向用例还验证了异步编码过程中取消。 | [四条输入](windows-local/projected-pairs.json) ｜ [编码中取消](windows-local/observations.log) |
| sourceRewriteDenied | 通过产品的会话保存入口改写被引原话，旧引用返回 `observation_recall.source_changed`。写回原话后，同一引用再次成功。 | [修改与恢复](windows-local/native-restore.json) |
| workDataOff | WorkData 数据加密关闭、增强隐私开启时，两组输入都能签发并回读密文引用。凭据库缺钥的读操作未创建密钥。 | [投影与回读](windows-local/projected-pairs.json) ｜ [磁盘凭据库](windows-local/vault.log) |
| freshProcess | 备份前签发的密文引用，在恢复后的独立 Node 进程内回读到原值投影，第二次重启再读成功。 | [独立进程](windows-local/native-restore.json) |
| portableRestore | 经 13ak 冷恢复和 01ab 完整快照恢复到新数据根，实际 DPAPI CurrentUser 重新保护密钥。工作数据、凭据库的 master/instance 均保留。恢复后先核对加密 provider journal 与 owner 文件的原始字节，再打开备份前的消息引用。 | [原生同账户异根恢复](windows-local/native-restore.json) ｜ [两个合成保护器的差异对照](windows-local/synthetic-restore.json) |

本地 portable 记录覆盖同一 Windows 账户的两个数据根，所有权锁、flush 和 fresh verifier 的调度由夹具提供。公开的 HTTP 模型由回环端点按固定顺序回复。跨机器转移另用下述导出和恢复模式，两端输出的 `expectedSha256` 与 `backupSha256` 应相同，来源和目标的 Windows 身份必须不同。

## 复测

在含该分支源码的 Windows 工作目录运行。传入已解包的 slim 候选，输出目录应尚未创建。日常测试无需联网或安装 npm 包。

```powershell
$pkg = (Resolve-Path '<已解包候选>').Path
& "$pkg/runtime/node/node.exe" dev-harness/semantic/sr6-privacy-qualification.cjs --package $pkg --out '<新输出目录>'
```

独立机器间复测时，源机器运行下列导出命令。将生成的 `portable.ruyi-backup` 和 `expected.json` 交给目标机器，目标机器在同一版本下执行恢复命令。两端各自把 `RUYI_SR6_NATIVE_PACKAGE` 指向本机解包路径。

```powershell
$env:RUYI_SR6_NATIVE_PACKAGE = $pkg
& "$pkg/runtime/node/node.exe" dev-harness/observation-full-restore.e2e.js --handoff-export '<新的移交目录>'
& "$pkg/runtime/node/node.exe" dev-harness/observation-full-restore.e2e.js --handoff-restore '<接收的移交目录>'
```
