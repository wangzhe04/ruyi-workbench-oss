# SR6 启动入口与模型退出身份

本机 Windows 上，六种服务启动方式均在旧 Gemma 退出回执不确定时保留了原私有目录与所有权回执。通过设置接口重新启用语义检索后，六次都保留了合成会话的词法命中，语义覆盖均为 `unavailable/partial`。结束原服务并同根启动后，六个后继都重新核实了原服务和 worker 的身份，回收了旧目录和回执，实际搜索恢复为 `ready/complete`。[逐入口 Windows 身份、观测记录和搜索结果](receipt.json)

| 实际启动入口 | 场景 | 提供给产品的最后一次退出观测 |
| --- | --- | --- |
| 包内 `node app/server.js serve` | 显式直启 | 有 PID，缺创建时间 |
| `Start-Workbench.cmd` | 私有包副本缺桌面 EXE，通过 PowerShell 隐藏启动 Node | 查询失败 |
| `Start-Workbench.cmd` | 私有包副本缺桌面 EXE，命令搜索路径上无 PowerShell，批处理直接启动 Node | 有 PID，缺创建时间 |
| `resources/scripts/launch-workbench.ps1` | 启动 `Ruyi.exe` | 查询失败 |
| 同一 PowerShell 启动脚本 | 仅提供兼容名 `WinClaudeWorkbench.exe`，内容与当前包 EXE 一致 | 有 PID，缺创建时间 |
| 同一 PowerShell 启动脚本 | 启动 `Ruyi.exe`，私有副本中移开外置 `app/server.js`，使用内置服务 | 有 PID，缺创建时间 |

每个场景从新的合成数据根开始。真实 Windows 查询给出服务和模型最初的 PID 与原生创建时间，和产品所有权回执逐项比较。只在第一次停用时，用夹具为选定 worker 的最后一次身份查询返回表内结果。另一个独立的 Windows 进程查询确认原 worker 实际已经退出。两种故障均为受控输入，本轮没有造成系统级拒绝访问。两条批处理路径的打开浏览器动作由测试抑制，实际服务进程、模型、配置及认证回环搜索均运行于修正版 Slim。

重新启用和检索期间原服务仍在，原 worker 已退出，没有新的模型身份查询或仍在运行的模型子进程。控件在确认镜像和创建时间后终止自己的原服务。后继启动时移除注入条件，由系统 PowerShell 实际核实原服务和模型已经退出。对照实例全程使用同一模型私有目录父级和独立数据根。逐轮核对其服务与模型身份、目录和四个子目录的 NTFS 标识、所有者标记与回执摘要。六个后继和一个对照实例分别通过真实设置接口正常停用模型，宿主仍提供 `off` 状态，原模型、模型子进程、私有目录与所有权回执均已清空。

另用当前服务源码重跑两项已有验证。旧桌面协议、显式空声明都在发布服务之前以 1 退出；已关闭的真实命名管道保留未开服的宿主，监听端口与模型目录均为零；未声明宿主的对照正常搜索预热并优雅退出。组件侧 28 项覆盖原身份缺失、错误创建时间、PID 复用，以及模拟的跨 provider 路由。包内生产 provider 为 Gemma，此次跨 provider 的切换结论来自组件测试。[宿主预检与组件回执](controls.json)

## 在 Windows 上复跑

使用 SHA-256 为 `cf1aae6b4bf93e20a348c5566bd3935dba847290279ad3685d991583361cf666` 的修正版 Slim。入口脚本核对包内运行文件指纹后，在全新目录中制作自己的副本。实际用户的程序目录与数据根均不参与测试。将下列示例路径换成本机已解压的包目录与尚不存在的输出目录。

```powershell
node dev-harness/bench/sr6-entry-closure.cjs C:/sr6/slim C:/sr6/entries-run
node dev-harness/semantic-owner-observation.e2e.js
$profile = Get-ChildItem -LiteralPath C:/sr6/entries-run/shared-tmp -Directory -Filter ruyi-gemma2-* | Select-Object -First 1
$env:RUYI_TEST_GEMMA2_ROOT = $profile.FullName
node dev-harness/cli-semantic-lifetime.e2e.js --host-bootstrap
```

本轮入口资格适用于上述 Windows 运行文件与启动方式。完整桌面窗口和整机资源趋势由桌面长测单独记录。
