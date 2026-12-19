# 3.1 分支与工作树复核

> 盘点后已合并视频分支的 9a3eceb3，见 55f53e01。下文保留合并前的审计快照。未执行清理。

2026-12-17 02:04 +08:00，基准 `a375d4dd`。通过 `git ls-remote` 只读核对，未 fetch 或修改引用。以下仅供发版后复核，提交被包含不等于整个工作树都能删除。

- 远端 17 个分支头均与本地 tracking 相符，同名本地分支也一致。与交接审计的 6 个远端相比另有 11 个，含集成线、master、HyperLink、7 个 rel31 修复和视频修复分支。远端集成线已从交接点 `db8147ae` 推进到候选。两端 master 均为 `eb6dc7f5`，候选领先 532 个提交。未见远端 preview.4 或 archive 标签。
- 本地 76 个分支，比审计去重后 52 个多 24 个，分别为上述两条主线、HyperLink 及 21 个 rel31 分支。所有新增本地分支、7 个远端 rel31 修复头均在候选祖先链上。剩余 25 个本地和 4 个远端分支头不在祖先链上，其中多处仅被移植或取代，不能按“已合并”批量删除。
- 96 个工作树均有目录，含 32 个 detached。新增的 26 个工作树包括当前主仓、HyperLink、21 个修复及 baseline-p2、hyperlink-check、lease-audit。逐个抽查这些新增树的 tracked 与未忽略文件均无改动。旧审计的 70 个工作树未重扫全部内容，仍应逐一复查暂存、工作区、未跟踪和忽略文件。4 个 detached 头 `6e31c1f8`、`075dcdf8`、`6b4695f1`、`0758a351` 不在候选祖先链上。

## 必须保留或先归档

- 保留 `origin/macos`（`3bce5e22`，独有 109 个提交）、`codex/3.2-memory-plan`（`efdcbbe5`）及其工作树、唯一 stash（`225218e1`）。忽略目录 `q31-c0ab478b/ruyi-workbench/dist/pq-r3` 和 `steward-3x-implementation/dev-harness/ab-results/steward-62` 均存在，两个工作树都要保留。
- 未审计远端 `origin/codex/native-video-auto-20261216` 独有 `9a3eceb3`。候选缺少 compact Files ID 与可选参数修正，待合稿应按最终提交重新核对。保留该远端。`codex/legacy-shell-tool-locale` 的 PowerShell 部分已移植，`0c8604d3` 的目录回执本地化仍独有，保留原分支。`ruyi-3-preview` 仍有 19 条未提交记录，先完整归档。
- 交接 README 点名的 `007fde19`（SR6 Windows）和 `0f629e51`（P1），以及 cleanup-audit.json 补充的 `c2a2ae83`（SR6 CLI 异常）和 `c8815491`（SR6 资源复测）均无归档标签。后两者不在同一祖先链，清理前要分别建立并校验远端可达归档。R8 工作树 `m4-owned-stage-r8-safe-directory-20261101` 仍有 25 条改动，证据所引树对象 `e9c8b0c3` 仍可读，须保留该树或先另存历史锚点与完整文件。
- 发版后再次读取每个远端引用的实际 SHA，发现变化先停清理。普通 diff 不含未跟踪和忽略文件，需单独验证归档内容。
