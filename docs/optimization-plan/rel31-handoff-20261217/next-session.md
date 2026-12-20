# Windows 3.1 Preview 4 续接入口

## 2026-12-17 下午验收结果

Windows x64 的最终候选为 [31b61744](https://github.com/wangzhe04/ruyi-workbench-oss/commit/31b617444b31f301cb609b7d83796b389cd12d7a)。回归和打包均使用这个干净提交。发行证据仅改文档。版本、下载和已知限制见[发行说明](../../release-notes/v3.1.0-preview.4.md)。

- `d1fd1076` 补上失败节点重跑事件的登记，修复合并后失效的回归夹具。随后两次改动只涉及验证代码。`a3160497` 区分工具历史压缩创建的本地密钥与凭据加密，继续验证零凭据记录和原始工具结果。`31b61744` 以原始密钥认证恢复后的活动会话索引，允许首次读取后重封且明文逐字节相同，其他文件保持原有比对。
- [完整回归](../evidence/semantic-retrieval-20261116/preview4-windows-20261217/regression.json)保留两项首次失败的记录。任务索引分页、加密恢复在自动重试后通过，随后又单独通过。报告含独立复测时长和日志摘要。
- [双包验收](../evidence/semantic-retrieval-20261116/preview4-windows-20261217/package-qualification.json)共 716 项通过。两包都完成了实际本地语义模型测试。[语义发布门](../evidence/semantic-retrieval-20261116/release-gates.json)保留 SR2、SR5 失败历史，维护者批准的例外仅覆盖此版本的这两个 Windows 包。
- 发布状态以 [GitHub 的预览版页面](https://github.com/wangzhe04/ruyi-workbench-oss/releases/tag/v3.1.0-preview.4)为准。后续 UX P2 和 LLM 设置第二波仍单独排期。

## 早先的暂停记录

更新于 2026-12-17 02:11（北京时间）。**现在从全量回归开始。** 已完成代码整合、独立审查和版本提升。用户要求今天暂停，回归进程已停。没有生成本版本的 Slim 或 Full，没有打标签、公开发布、快进 master 或删除任何分支和工作树。

## 先核对版本

- GitHub 仓库 [wangzhe04/ruyi-workbench-oss](https://github.com/wangzhe04/ruyi-workbench-oss/tree/codex/media-reference)，分支 `codex/media-reference`。本交接提交仅增加文档及工具草稿。最后一个产品提交为 [55f53e01](https://github.com/wangzhe04/ruyi-workbench-oss/commit/55f53e0140023829bbda3cea895576d8749eadce)。
- 版本 `3.1.0-preview.4` 已写入 package、lock 两处、boot、server 和 facts。**不得发布 preview.3**，内部部署的 media.5、media.6、media.7 叠加包与宿主精确匹配，同号会覆盖新文件。
- 产品树 `50c7fdd5d1f7fc50337ebe25528f5f91ca4fb75a`。本机 Windows 构建的 `ruyi-workbench/app/server.js` SHA-256 为 `5ec13869c2af241609dcb659ec98b93a48985e80cc057731da67602e92e6b6fd`。
- 维护者本轮明确同意，**仅限 Windows preview.4 的 Slim 和 Full 可接受 SR2、SR5 两项历史限制，其他检查通过后可发布**。保留两项失败历史，在发行说明中披露。用户另已确认本版要合入 `9a3eceb3`，已完成。
- [原始交接](README.md)中“七个 WIP 未合”“五项静态检查待修”“仍为 preview.2”均为旧状态。详细修补与审查见[续接记录](continuation.md)。

## 进度与可复用的证据

| 范围 | 已完成 | 还要做 |
| --- | --- | --- |
| 独立审查和七个 WIP | `ffb05bad` 处理最初三路复核。七个分支逐一修补、复核、合入，至 `a1d158ee`。七个远端分支也已推到复核后的提交 | 不要再次合入 |
| 代理及 HyperLink | `1fe9c5f3` 加入资源忙回执、受限 Node 脚本读清单、CLI 进程级租约、HyperLink 按能力排队、失败节点换服务商/模型重跑、确认与预算保护。五项静态问题已修，相关专项通过 | 整套回归确认。GPU 测试用模拟组件，未实测真实显存并发 |
| 加密恢复和设置 | 安静环境独立跑过 `work-data-production-restore-encrypted.browser.e2e.js`，140.5 秒。设置页等待范围修正后，`settings-ia.browser.e2e.js` 通过。CLI 临时授权清理断言通过 | 以上发生在最终视频合并之前，最终候选应重新覆盖 |
| 版本和门禁 | `a375d4dd` 提升版本。语义门禁正反例通过，旧回执及 preview.3 例外均拒绝。此提交单测 6,845 通过、33 跳过、0 失败 | 旧候选只作排错参考，不能作为新候选资格 |
| 视频补充合并 | `55f53e01` 通过 32 项视频、协议、工具预算单测，`native-recordings.e2e.js` 和 `facts.static.e2e.js` 通过。补测 WAV 使用的是临时目录的 imageio-ffmpeg 0.6.0，不是 Playwright 自带的精简解码器，未更改发布依赖 | 最后一轮 `run-all.js --parallel 4` 在单测阶段应用户要求停止，**无最终计数**。不要复用旧的 last-unit-run.log 或 last-run.log |
| 资格与发布 | [发行说明草稿](../../release-notes/v3.1.0-preview.4.md)、CHANGELOG 和中英文 README 已更新，原机器已做打包依赖预检 | 两包、验收、真实语义 smoke、五份回执、正式门禁、标签和 GitHub prerelease 全部待做 |

## 换机器先准备

用 Windows x64 干净检出，先读根目录 CLAUDE.md 和 CONTRIBUTING.md。运行时和依赖清单在 [preview3-runbook.json](preview3-runbook.json) 的 `environmentRequirements`。这份运行手册是历史底稿，实际候选版本用 **4**。过时的版本提升、合并说明不用再做。下列原机器本地资产、测试日志、Git stash 和工作树不会随 GitHub 分支同步。

- 测试用 Node v24.14.1。打包须把锁定的 **v24.14.0** 放 PATH 第一位，SHA-256 为 `63c259c81e5d472b5f11c8d506070130cb04a1ecf84b80377a34ed6ec9048088`。Windows PowerShell 打包，使用系统 bsdtar，检查 gcc、csc、pkg 和 pkg-fetch 缓存。
- 原机模型目录 `E:\Claude\semantic-runtime-assets\ruyi-gemma2-5ec62e3b`，含 `node\node.exe` 和 `profile`。另需工作台构建依赖、`mcp/ai-computer-control/build_offline`、匹配的媒体运行时与源码侧包。**原机侧包目录仍叫 `C:\rp33media`**，文件名 `opencv-windows-ffmpeg-source-sidecar.zip`。不要机械换成 34。新机器先恢复或重新准备这些资产并校验哈希。
- 先确认 GitHub 账号有推送及发布权限、`v3.0.1` 基线标签存在。不要导出本机凭据。原机临时日志在 `output/rel31-continue/` 和 `C:\rp34reg\`，已经有中断的日志。下次请用新目录。

## 第一件事，锁定干净提交并完整回归

以下从仓库根执行。用 Git Bash 保留日志原始字节。若分支已更新，先对比 HEAD 产品树和上方哈希。检查发现需要修复时，独立审查、补测、重建并提交，再以最终干净提交为 P。用同一个 P 做回归与打包。

```bash
git status --short --branch
git rev-parse HEAD HEAD:ruyi-workbench
git merge-base --is-ancestor 9a3eceb3 HEAD
node ruyi-workbench/app/build.js --check
node dev-harness/facts.static.e2e.js
# 选一个全新的目录，以下示例仅用一次
set -e
P=$(git rev-parse HEAD)
R=/c/rp34reg-final
mkdir "$R"
printf '%s\n' "$P" > "$R/commit.txt"
node dev-harness/syntax-gate.js > "$R/syntax.log" 2>&1
node dev-harness/run-all.js --parallel 4 > "$R/full.log" 2>&1
cp dev-harness/last-unit-run.log "$R/unit.log"
cp dev-harness/last-run.log "$R/results.log"
grep '^# 汇总' "$R/full.log"
```

当前 facts 为 150 个有序模块、128 个原生工具、599 组单测、688 组 e2e。默认回归含 100 组静态检查在内共 681 组，另有 7 组 live 默认跳过。运行时间较长，避免多个回归、打包和验收同时占机。单测失败时 runner 不会继续跑 e2e，务必核对日志时间。有失败先定位并修复，不能降低断言或混用不同构建的结果。记录不稳定项和重跑结果。

## 然后按顺序发布

1. **分别打包**。参考手册 steps 2、5，用 PowerShell 从 `ruyi-workbench` 顺序打包。Slim 用 `-Variant slim -OutputDir dist\p34s`，Full 用 `-IncludeAcc -Variant full -OutputDir dist\p34f -MediaSourcesRoot C:\rp33media`。两者都传 `-Gemma2Profile <实际 profile 目录>`，确认目录未被占用。保留 ZIP 和同名解压暂存目录。
2. **验收原始 ZIP**。回到仓库根，恢复测试用 Node。先验收，再分别运行两次真实本地语义模型 smoke。输出目录要新建，不能复用旧报告。

```powershell
node dev-harness/release-package-acceptance.js --slim ruyi-workbench/dist/p34s/Ruyi-slim.zip --full ruyi-workbench/dist/p34f/Ruyi-full.zip --baseline-tag v3.0.1 --output C:/qa34
node dev-harness/bench/sr6-packaged-load.cjs C:/qa34/full C:/rp34sm-full --smoke
node dev-harness/bench/sr6-packaged-load.cjs C:/qa34/slim C:/rp34sm-slim --smoke
```

3. **形成证据提交 E**。按步骤 8–11 实测结果生成校验和、`known-limitations.json`、`package-qualification.json`、`regression.json`、`full-smoke.json`、`slim-smoke.json`。存放于 `docs/optimization-plan/evidence/semantic-retrieval-20261116/preview4-windows-YYYYMMDD/`。更新同级 `release-gates.json` 的证据绑定，保留历史。补上发行说明的真实验收数量与链接，按实际发布日修正 CHANGELOG。可参考[临时转换工具说明](preview4-helpers/README.md)，这些工具还没有用本版完整结果实跑。
4. **发布前复核**。先确认 `git diff P E -- ruyi-workbench` 为空（替换成实际提交）、工作树干净，`node dev-harness/lib/semantic-release-gates.cjs` 返回本版本通过，例外仅 SR2、SR5。产品改动后重新回归并重做双包和证据。不可填造数字、提前打标签或用旧版证据。
5. **公开预览版**。按 steps 12–14 推送分支，E 上打注释标签 `v3.1.0-preview.4`，发布 GitHub prerelease（`--verify-tag --prerelease --latest=false`），附件为 Full、Slim 和 SHA256SUMS。复查资产哈希、发布说明、预览状态、稳定版 latest 未改变。

## 最后才清理

依照 [cleanup-audit.json](cleanup-audit.json) 和[本轮只读复核](cleanup-review.md)。复查实际远端 SHA 和每个工作树的未提交、未跟踪及忽略文件。换机器无法核对原机本地工作树和 stash，留到原机处理。

- 保留 `origin/macos`、`codex/3.2-memory-plan` 和唯一 stash `225218e1`。保留 `q31-c0ab478b` 与 `steward-3x-implementation` 的被引用忽略文件。
- `007fde19`、`0f629e51`、`c2a2ae83`、`c8815491` 先打可追溯的 archive 标签并核对远端可达。R8 的 `e9c8b0c3` 是被引用树对象，保留工作树或先建归档锚点并完整保存改动。不要批量强删。
- `codex/legacy-shell-tool-locale` 的目录回执本地化仍独有。视频分支的 `9a3eceb3` 已纳入，清理前再确认远端未移动。
- 原交接另列的 UX P2 和 LLM 设置第二波没有在本轮实现，简报在 `briefs/ux-p2-chat.md`、`briefs/ux-p2-settings.md`、`briefs/llm-wave2.md`。单独排期。
