# 离线部署说明

## 目标机器要求

- Windows 10/11 或 Windows Server。
- 有一个可用的模型：支持 Chat Completions、Responses API 或 Anthropic Messages 的 provider 端点（如内网 vLLM、本机 Ollama / LM Studio，具体协议按端点能力配置），或本机已装好的 Claude Code / Kimi Code 命令行（也可以装好后再在设置里指定 CLI 路径）。
- 不要求公网。
- 不要求 npm install；发布压缩包固定携带 Node 运行时，`Ruyi.exe` 为可选构建产物。

## 安装

必须先**完整解压**离线包，不能在 ZIP 预览窗口里直接运行脚本。建议解压到 `C:\Ruyi` 等短路径；如果 Windows 提示路径过长，不能选择“跳过”。解压完成后，在包根目录运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\resources\scripts\install-workbench.ps1
```

如果 Claude CLI 不在 PATH：

```powershell
powershell -ExecutionPolicy Bypass -File .\resources\scripts\install-workbench.ps1 -ClaudePath "D:\internal\claude\claude.cmd"
```

启动 UI：

```cmd
Start-Workbench.cmd
```

启动器会先检查 Full/Slim 的关键文件。Full 的桌面控制组件准备失败时，基础工作台仍会继续启动，并在控制台和 `%LOCALAPPDATA%\Ruyi\logs\acc-install-latest.log` 中保留具体原因；启动器窗口会在工作台起来之后再停留 15 秒（按任意键可提前关闭），提示「没有桌面控制」和日志位置。

Full 包的发布契约要求内置 CPython 3.12、固定的 `winsdk==1.0.0b10`
`cp312-win_amd64` wheel，以及能够实际导入 `winsdk.windows.media.ocr` 的 embedded runtime。
打包、完整性清单和目标机安装会分别校验这三项；任何一项缺失都不能作为 Full 包发布或激活。
安装后可调用 ACC 的 `diagnostics`，其中 `optional.ocr` 必须为 `true`。

## Claude CLI 接入

安装脚本会尝试执行：

```powershell
claude mcp add-json ruyi "{...}" -s user
```

> **PowerShell 上的已知问题**：在 PowerShell 中调用 `claude mcp add-json` 时，JSON 字符串中的双引号会被 `.cmd` 文件的 `cmd.exe` 参数解析层吞掉，导致 `Invalid configuration: : Invalid input` 错误。**改用 `claude mcp add`（非 JSON 版）可绕过**：
>
> ```powershell
> claude mcp add ruyi --scope user `
>   -e "RUYI_HOME=$env:USERPROFILE\.ruyi-workbench" `
>   -- "<解压目录>\runtime\node\node.exe" `
>   "<解压目录>\app\server.js" `
>   mcp
> ```
>
> 这只影响在 PowerShell 里手敲 `add-json`：随包的 `install-workbench.ps1` 自己拼命令行、绕开了 PowerShell 的参数改写，工作台的 `install` 子命令走 Node 直接起进程，两者都不受影响。
>
> 详细配置步骤（含第三方 Anthropic 兼容端点接入）见管理员手册 [§2.1.1](manuals/ADMIN-GUIDE_CN.md#211-接入第三方-anthropic-兼容端点)。

如果自动注册失败，手动导入：

```powershell
.\runtime\node\node.exe .\app\server.js mcp-config
```

以上命令在离线包根目录执行；若包内含 `Ruyi.exe`，也可用 `./Ruyi.exe mcp-config`。该命令会打印生成的 MCP JSON 文件路径。把其中 `mcpServers.ruyi` 配置加入 Claude CLI 的 MCP 配置即可；这一条只在如意发起的回合里可用，独立程序要在「设置 → 集成与 MCP」另行生成连接配置(3.0 之前的服务名是 `win-claude-workbench`,旧登记用 `claude mcp remove win-claude-workbench` 删掉,安装脚本会自动做)。

## 插件/技能

包内带本地 marketplace：

```text
resources\plugins\ruyi-offline
```

安装脚本会尝试：

```powershell
claude plugin marketplace add .\resources\plugins\ruyi-offline --scope user
claude plugin install offline-toolkit@ruyi-offline --scope user
```

如果内网 Claude CLI 的插件命令不可用，可以只用 MCP 工具；核心功能不依赖插件。

当前离线插件包 `offline-toolkit` 复刻了常见 Claude Code 插件/skill 的核心工作流，均为本地 clean-room 实现，不需要公网：

- 代码审查与安全检查：`code-review-offline`、`security-guidance`、`offline-code-review` 命令。
- 前端设计与离线资源审计：`frontend-design-craft`、`frontend-audit` 命令。
- 功能开发、代码简化、提交说明：`feature-development`、`code-simplifier`、`commit-workflow`。
- 本地文档上下文：`local-docs-context`，用于替代在线文档检索类插件。
- API/CI/LSP/插件开发：`api-debugger`、`devops-ci-local`、`lsp-local-setup`、`plugin-development`。
- 项目指令维护：`claude-md-management`、`claude-md-audit` 命令。
- 角色提示词：`code-reviewer-offline`、`frontend-offline`、`release-packager`、`windows-operator`。

这些 skill 会调用 Workbench MCP 工具，例如 `dependency_inventory`、`git_status`、`code_review_scan`、`frontend_audit`、`docs_search` 和 `http_request`。目标机器不需要访问 Anthropic 在线插件市场，也不需要运行时下载 npm/pip 包。

## 运行实例与数据目录

一个数据目录只运行一个 `serve` 实例。3.1 起，第二个实例在启动时就会被拒绝，换端口也一样；第一个实例的任务和待决不受影响。测试多实例时分别设置 `RUYI_HOME`，不要复用用户目录。正常 CLI 的 `mcp` 子进程可复用其父服务指定的数据目录。

## 验证

```powershell
.\runtime\node\node.exe .\app\server.js doctor
```

在如意里开一条用 Claude Code 引擎的线程，让它调用 MCP 工具（你自己另开的 Claude 程序会被拒绝并返回 "setup_required"，它要在「设置 → 集成与 MCP」另行生成连接配置），例如：

```text
请使用 ruyi 的 project_snapshot 查看当前项目结构。
```

也可以验证新增离线能力：

```text
请使用 ruyi 的 dependency_inventory 和 code_review_scan 审查当前项目。
```

## 边界

- 本工具不内置 Anthropic 官方 Claude CLI，也不分发官方插件。
- 无公网环境下，Web 搜索、OAuth、在线 marketplace 更新不可用。
- 为避免授权和供应链风险，压缩包不会直接复制第三方公开插件源码；这里提供的是常见能力的本地复刻版和离线提示词。
- 浏览器自动化默认是轻量交接：`system` 模式只把网址交给用户的默认浏览器（新标签页 / 窗口），之后靠桌面截图、UIA、OCR 与键盘操作。需要元素级 DOM 自动化时，在 设置 → 工具与集成 →「集成与 MCP」的浏览器目标里改用 `managed` / `custom` / `cdp`；Full 包随带 Playwright 的 wheel 与 Chromium（`bundled` 才会显式使用其中隔离的 Chrome for Testing）。Slim 包不含桌面控制组件，也就没有这些浏览器模式。
