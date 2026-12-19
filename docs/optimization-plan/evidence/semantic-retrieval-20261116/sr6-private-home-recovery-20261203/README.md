# SR6 双实例强退后的模型目录回收

在 Windows 用重新打包的 Slim 连续运行两组双实例测试。共 4 次强退 A，再用原数据根重启 A。每次都先观察到旧服务及模型进程退出、原目录仍在，再确认新模型就绪时原目录已回收。B 始终使用原服务和模型。[结果摘要与文件摘要](summary.json)

| 每组实测 | 第一组 | 第二组 |
|---|---:|---:|
| A 强退后，同根重启回收的旧目录 | 2/2 | 2/2 |
| 重启后仍保持原进程、目录和就绪状态的 B | 2/2 | 2/2 |
| 正常关闭替代实例和 B 后，测试实例遗留的目录 | 0 | 0 |
| 正常关闭后保留的旧版对照目录 | 1/1 | 1/1 |

A 与 B 共用一个模型 profile，各有独立的工作数据根。每次重启和关闭 A 后都向 B 的原监听端口请求模型状态，核对服务与模型的 PID 及创建时间、私有目录的 NTFS 身份、所有权文件身份与摘要，以及四个子目录的身份。每组另放入一个带旧版所有权文件和四个空子目录的对照。逐项复核确认它的目录、子项身份及内容均保持原样。检查点中用 A0、A1、A2、B 和 legacy-control 表示各组目录。[逐轮检查点与模型就绪记录](checkpoints.json.gz)

同一包另行通过明文工作数据的严格导出移交。后继服务在原端口提供下载，8,453 字节与落盘文件逐字节相同。旧服务、旧模型及其私有目录已回收，后继正常退出后也没有遗留模型目录。[导出回执](summary.json)

三次运行分别使用全新的合成数据根。隐藏控制台夹具从产品源码编译 Windows ServerHost，调用从新 Slim ZIP 解压的 Node、服务和默认 EmbeddingGemma 2。ZIP 的 SHA-256 为 `cf1aae6b4bf93e20a348c5566bd3935dba847290279ad3685d991583361cf666`。逐个比对了全部 982 个解压文件和打包暂存文件，另对 281 个应用及运行时文件核对了当前产品源码。[包内文件与夹具绑定](summary.json)

复跑时将 `$pkg` 设为新 Slim 的解压目录，然后在 Windows 仓库根目录执行以下命令。每次调用会建立独立的临时测试场景。

```powershell
1..2 | ForEach-Object {
  node dev-harness/desktop-lifetime.e2e.js --idle --semantic --dual --owner-exit --restart --gemma2-package $pkg
  if ($LASTEXITCODE -ne 0) { throw "双实例复测失败" }
}
node dev-harness/desktop-lifetime.e2e.js --idle --semantic --handoff --require-export --gemma2-package $pkg
```

独立复核覆盖了回执写入失败后进程退出、进程号复用、跨实例回执混用、目录被替换、两个后继同时清理和清理中断后再次启动。复核中发现的回执失败后无法重试及并发回滚问题均已修复，并用定向单测复现和验证。整树回归通过 6,246 项单测及 100 项快速端到端检查，分别跳过 36 项和 7 项。[回归计数与复跑命令](regression.json)
