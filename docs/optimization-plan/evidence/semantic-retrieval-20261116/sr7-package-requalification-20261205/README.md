# 12 月 5 日 Windows x64 Slim 和普通 Full 实包复验

产品提交为 `57a29995`，两包显示版本均为 `3.0.1`。在两种 Git 换行设置下分别检出 449 个产品文件，路径、长度和内容摘要一致。逐件读取两个 ZIP，两个包中的应用、Gemma、语义运行时和 Node 四组文件逐字节一致，模型指纹与 12 月 4 日相同。[源码、模型与成品绑定](product-binding.json)

| 实包检查 | Slim | 普通 Full |
| --- | --- | --- |
| 核对 ZIP 与体验测试使用的解压文件 | 985 个 | 18,670 个 |
| 同变体 v3.0.1 升级、恢复、回退 | 55/55 | 55/55 |
| 独立离线包核验 | 8/8 | 9/9，含保护媒体 |
| 服务端体验用例 | 4/4 | 4/4 |
| Edge 与 Chrome 体验用例 | 各 6/6 | 各 6/6 |
| Gemma 冷启、重启、缺权重、恢复 | 首轮四阶段通过 | 首轮冷启超时，第二轮四阶段通过 |

升级复验从同变体的 v3.0.1 官方 ZIP 启动实际 EXE，覆盖会话续写、凭据加密、冷重启，并核对回退的备份。Slim 含 17 个备份文件，普通 Full 含 18 个。[旧包身份与复现方法](upgrade/README.md) · [Slim](upgrade/slim.json) · [普通 Full](upgrade/full.json)

每包的 10 个不同体验用例共执行 16 次，全部首轮通过。四个服务端用例覆盖代理协作、升级逻辑、批量线程和批量记忆。六个浏览器用例各在 Edge 和 Chrome 运行一次，覆盖批量线程、模型切换、同目录协作、记忆卡、撤销和检查点恢复。每个浏览器用例都记录了实际浏览器、临时配置目录及包内 Node 启动的应用服务。使用本地模拟服务商。[执行计数与原始记录摘要](journeys-and-model.json) · [逐次日志、进程绑定与模型探针记录](journeys-and-model.zip)

模型测试期间 Windows 宿主联网，沿用 SR7 的进程级外连拦截探针。普通 Full 首轮在 23.28 秒进入冷却，当时只观察到服务探针。直到 110 秒的就绪检查期限结束，仍未观察到模型工作进程。使用同一包、另一份合成数据目录和相同超时复跑，冷启动 12.84 秒就绪，重启后 4.08 秒就绪。缺权重时关键词查询返回 HTTP 200，恢复权重后的改述搜索命中。两个包在健康阶段都记录到实际模型进程退出。首轮进入冷却的具体原因尚未确定。

普通 Full 的 ACC 初装、复装、正式 MCP 入口、OCR 和媒体处理使用独立解压目录。ACC 重建产生的字节码、wheel 和辅助启动器差异有单独核对记录。[普通 Full 的 ACC 差异、范围与实测](acc/README.md)

## 复验命令

在仓库根目录运行。第一条命令重新读取两份 ZIP 并计算冻结产品的绑定。输出可与 `product-binding.json` 比对。

```powershell
$evidence = 'docs/optimization-plan/evidence/semantic-retrieval-20261116'
$receipts = "$evidence/sr7-package-requalification-20261205"
python "$receipts/verify-bindings.py" 'ruyi-workbench/dist/sr1-20261205-final'
```

将 `$bundle` 指向其中一份成品的独立解压目录。每次更换成品，都将 `$work` 指向同卷的另一份新工作目录，以保留各自的原始日志。浏览器路径按本机安装位置填写。

```powershell
$probes = Join-Path $work 'probes'
python -m zipfile -e "$evidence/sr8-windows-final-20261204/slim/journeys/replay-probes.zip" $probes
$node = Join-Path $bundle 'runtime/node/node.exe'
$api = 'agent-coordination','offline-upgrade-drill','thread-batch','memory-batch-proposal'
$browserCases = 'thread-batch.browser','provider-model-switch.browser','thread-workspace-group.browser','memory-batch-card.browser','turn-undo.browser','checkpoint-reviewed-restore.browser'
& $node "$probes/suite.cjs" . $bundle "$work/api" @api
$env:RUYI_E2E_BROWSER = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
& $node "$probes/suite.cjs" . $bundle "$work/Edge" @browserCases
$env:RUYI_E2E_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
& $node "$probes/suite.cjs" . $bundle "$work/Chrome" @browserCases
```

模型退化与恢复另用一份独立解压目录。按变体选用对应的探针，传入尚未创建的输出路径。Full 使用同卷硬链接构造缺权重副本。

```powershell
node "$evidence/sr7-candidate-20261204/slim/sr7-semantic.cjs" . $slim "$work/slim-model"
node "$evidence/sr7-offline-packages-20261204/full/sr7-semantic.cjs" . $full "$work/full-model" "$work/full-profile"
```
