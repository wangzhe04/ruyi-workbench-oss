# 新 Slim 的搜索与原文访问回归

产品提交 `476dcbb3`，ZIP 摘要 `70e7b1eef915ae59115aaee05646a5f286ffd2e74eb4540734880bc30481b238`。所有用例均使用临时目录里的合成记录。[运行命令所需的绑定、测试项计数与日志](manifest.json)

| 检查 | 结果与范围 |
|---|---|
| HTTP、普通 Agent、管家 | 14/14。脚本化本地对话提供方在真实工具回合发出调用，检索由包内 Gemma 执行。三入口均检查来源、隐私范围及附件缺失时的覆盖标记。[逐项结果](raw/consumers.json) |
| 真实侧栏 | 17/17。浏览器经过部分覆盖直到完成，点击后按当前权限重读会话、核对引用，目标原文进入视口。[浏览器记录](raw/sidebar-receipt.json) |
| 搜索启动方式和升级 | 包内 Node、EXE 从各自入口运行，各 43/43。另用包内 Node 和服务验证离线升级，25/25。 |
| 来源与快照 | 9 项作用域和所有者测试、38 项已提交消息断言、5 项压缩前检查、11 项快照容量断言通过；这些受控源码夹具关闭了语义模型。 |
| 受管 Claude 与 Kimi ACP | 真实 stdio MCP、包内服务、模拟协议客户端；关闭语义模型。两端均逐字重读授权原文，回合结束时原授权失效。[Claude](raw/managed-claude.json) · [Kimi ACP](raw/managed-kimi.json) |

## 复跑

在 Windows 上将 `$repo` 设为源码仓绝对路径，`$pkg` 设为已解压的该 Slim 包，`$run` 设为临时目录。Python 3.11 或以上运行检查脚本。浏览器检查使用本机 Edge 或 Chrome。四类运行的输出目录均需为新目录。

```powershell
$script = Join-Path $repo 'docs/optimization-plan/evidence/semantic-retrieval-20261116/sr4-observation-reuse-20261202/guards/qualify.py'
$server = '1c066bb56e26e7a5c784fcaa2e319239638663dd512db1223d5cea162609122b'
foreach ($mode in 'source','managed','model','upgrade') {
    python $script $mode $repo $pkg (Join-Path $run $mode) $server
    if ($LASTEXITCODE -ne 0) { throw "Failed $mode" }
}
```

脚本核对仓库与包内服务摘要。消费者探针副本只将旧版的固定服务摘要换成此次显式指定的摘要。真实侧栏、Node 搜索、EXE 搜索和升级均复用入库的原始脚本。每个压缩日志均保存了原始字节及压缩后的摘要。
