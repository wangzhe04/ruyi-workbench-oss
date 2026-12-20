# SR3 显式会话搜索验收

Slim 产品提交为 `b4d3e831`。解压后使用包内 Node、已编译的服务、真实本地 Gemma 和合成会话。普通 Agent 与管家的对话提供方只负责在本地发起指定工具调用。浏览器用真实侧栏输入查询并点击结果。[包指纹与差异](package.json) · [逐项证据及哈希](manifest.json)

| 场景 | 实测 |
|---|---|
| HTTP、普通 Agent、管家 | 14/14。引用精确到 UTF-16 字符，排除管家私有会话与测试密钥。原文改写或附件缺失时，撤销旧命中或报告部分覆盖。[三入口原始回执](consumers.json) |
| 工作台侧栏 | 17/17。索引进度从部分覆盖到 18/18 完整。点击后按当前授权重读会话，首条命中原文进入视口。[修复前](sidebar-original.json) · [修复后](sidebar-integrated.json) |
| 长历史 | 一万条消息中按 Enter 定位旧原文，初次挂载 123 行，继续加载一页为 243 行，返回最新恢复为 120 行。[浏览器与单元检查](sidebar-source/summary.json) |
| 来源和版本边界 | 34 项定向测试及 44 项跨会话断言通过。旧索引、旧向量空间和竞态使用受控夹具。[检查输入、结果与边界](boundaries/summary.json) |
| 模型缺失、精确命中 | 在没有模型资源的集成源码树中运行同一服务和包内 Node，42/42。强词法命中可用，缺少证据的查询返回空，并标记语义覆盖为部分。[回退记录](lexical-fallback.log) |

## 复跑

在仓库根目录运行以下 PowerShell 命令。将 `$pkg` 设为已解压的 Slim 根目录，`$run` 设为新的临时输出目录。两个探针依次使用包内 Gemma。浏览器探针需要本机 Edge 或 Chrome。

```powershell
$repo = (Get-Location).Path
$evidence = Join-Path $repo 'docs/optimization-plan/evidence/semantic-retrieval-20261116/sr3-accepted-search-20261202'
$node = Join-Path $pkg 'runtime/node/node.exe'
& $node (Join-Path $evidence 'consumer-probe.cjs') $pkg $repo (Join-Path $run 'consumers')
& $node (Join-Path $evidence 'sidebar-probe.cjs') $repo $pkg (Join-Path $run 'sidebar')
& $node dev-harness/session-search.e2e.js --gemma2-package $pkg
& $node dev-harness/session-search.e2e.js --gemma2-package $pkg --package-exe
```
