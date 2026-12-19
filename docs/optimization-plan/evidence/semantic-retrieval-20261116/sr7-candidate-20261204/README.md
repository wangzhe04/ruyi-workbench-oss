# SR7 首轮离线候选验收（2026-12-04）

Windows x64 候选源码为 `5443091cdd27b6a135bdc5093ed5cfdbb3720650`。Slim 已通过。普通 Full 构建缺少历史源码附件，SR7 仍待完成。包内产品版本为 `3.0.1`。[候选与逐件摘要](candidate.json)

以下为首轮归档。后续已重建普通 Full 的源码附件，并用同一冻结提交重新打出、验收两个离线包。[SR7 最终验收](../sr7-offline-packages-20261204/README.md)

## Slim

`Ruyi-slim.zip` 共 254,886,040 字节，SHA-256 为 `72848fdc32a998d3ca1a8e309d0dbee0c4e814fc1b2a3553826504fb109d3268`。逐项解压后，985 个文件的内容与暂存目录一致。新包 EXE 在明文和加密数据目录中均能启动并完成测试。[ZIP 与模型清单](slim/binding.json) · [EXE 验收](slim/qualification.json)

随包 Node 与实际 Gemma 进程在受控网络条件下完成冷启、重启和搜索。移除 174,028,800 字节的模型权重后，服务报告 `assets_missing`，关键词检索仍能返回目标会话。放回权重，改述查询恢复命中。测试在两个进程中拦截并实测了外部连接，Windows 宿主保持联网。[语义与降级实测](slim/semantic.json) · [网络探针记录](slim/network-guard.ndjson)

真实 v3.0.1 EXE 创建的合成会话、文件和记忆经新 EXE 升级续聊、加密和多次重启后可回读。回退到旧 EXE 后核对了 17 个备份文件，迁移与回退共 55 项通过。另有 4 个服务端用例及 6 个分别在 Edge、Chrome 中执行的浏览器用例，16 次执行全部通过。覆盖 Send to Agent、共享工作区写入保护、批量记忆与线程、模型切换时的历史和可折叠变更面板。[实包用例、日志索引和旧版本边界](journeys/package-journeys.json)

## 普通 Full

正式打包入口成功编译主程序与桌面程序，核对了 17,595 个 ACC 文件及其中 4,987 个媒体运行时文件。执行源码附件校验时返回 `media.component_missing`，尚未生成 `Ruyi-full.zip`。ACC 在独立目录通过首次安装、重复安装及两种入口的 MCP stdio 测试，均能列出 108 个工具。[构建与 ACC 验证](full/full-build-and-acc.json) · [构建日志](full/full-package.log)

普通 Full 的锁要求 `opencv-windows-ffmpeg-source-sidecar.zip` 为 19,922,194 字节，SHA-256 为 `09b13acc951b1ca1ed5f0971a51564599daad1bf733d2bf1f02c29d5c124f0d7`。已从上游下载并核验 17 个组件文件，还实际下载了源提交和二进制提交各自的 GitHub 源码 ZIP。上述下载均有独立身份。项目的 GitHub 发行归档、Actions 工件、本地归档、Git LFS 和 Software Heritage 均未提供原附件。[上游逐件下载记录](full/component-downloads.json) · [两个 GitHub 快照](full/upstream-project-zips.json) · [原件下载核查](full/full-source-recovery.json) · [按摘要查询](full/archive-endpoints.json) · [本机归档范围](full/local-archive-inventory.json)

历史成功构建使用的原件位于 `E:/Claude/handoffs/ruyi-3.1-resume-20261025/media-source-sidecar/`。另一个恢复入口是 `E:/Claude/worktrees/q31-c0ab478b/ruyi-workbench/dist/pq-r3/Ruyi-full.zip`，旧包 SHA-256 为 `266505ee1e1d7f2c75833ae5ffdf7268d07585314719472076b73fdd91c4d047`。取出 `resources/media-runtime-sources/opencv-windows-ffmpeg-source-sidecar.zip` 并通过上述摘要校验后，可从同一冻结提交续建，随后复测普通 Full 的安装、升级、重启、搜索降级和回退。
