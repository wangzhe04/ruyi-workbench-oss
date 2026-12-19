# Preview 4 证据转换工具草稿

三个 `.cjs.txt` 是本轮留下的本地转换工具快照。没有运行完整的 Preview 4 验收，也没有产生本版资格证据。先审查再用，尤其是验收报告字段、固定检查清单、smoke 身份和产品提交。手册、仓库正式门禁和真实原始报告优先。不要通过修改检查值把失败转换成成功。

这些工具依赖运行位置。请从仓库根把副本放在 Git 忽略的 `output/rel31-continue/`，不要直接在此目录执行。P 是完整回归和打包使用的干净提交。本次最后的产品改动是 `55f53e01`，文档提交后 P 会变化。只在已确认实际 HEAD、产品树及报告来源相符后调整临时副本中的 `CANDIDATE`，不要改历史报告。

```powershell
$P = git rev-parse HEAD
$src = 'docs/optimization-plan/rel31-handoff-20261217/preview4-helpers'
$out = 'output/rel31-continue'
New-Item -ItemType Directory -Force -Path $out | Out-Null
foreach ($name in 'prepare-regression','prepare-qualification','prepare-gates') {
    $target = Join-Path $out "$name.cjs"
    if (Test-Path -LiteralPath $target) { throw "先核对已有副本 $target" }
    Copy-Item -LiteralPath "$src/$name.cjs.txt" -Destination $target
    node --check $target
}
```

在双包、两次 smoke 及回归确实全部完成后执行。每次输出使用新名字，先核对 ZIP 实际 SHA-256。请保留验收目录内每个变体的浏览器汇总和全部命令日志。示例中的 `C:/rp34reg-final` 应包含 `unit.log`、`results.log`、`full.log` 和 `syntax.log`。

```powershell
$full = 'ruyi-workbench/dist/p34f/Ruyi-full.zip'
$slim = 'ruyi-workbench/dist/p34s/Ruyi-slim.zip'
$fullHash = (Get-FileHash -LiteralPath $full).Hash.ToLowerInvariant()
$slimHash = (Get-FileHash -LiteralPath $slim).Hash.ToLowerInvariant()
node "$out/prepare-qualification.cjs" --validation C:/qa34/validation.json --full-smoke C:/rp34sm-full/summary.json --slim-smoke C:/rp34sm-slim/summary.json --out review1 --full-sha256 $fullHash --slim-sha256 $slimHash
node "$out/prepare-regression.cjs" C:/rp34reg-final $P "$out/review1"
```

人工复核上述四份输出。按运行手册 gateChanges 及本轮维护者授权，在临时目录内另写 `known-limitations.json`。填写实际日期、版本、两包 SHA、server SHA 和仅限本次 Windows Preview 4 的 SR2、SR5 决定。以下命令使用该回执的实际日期。

```powershell
$date = (Get-Content -Raw "$out/review1/known-limitations.json" | ConvertFrom-Json).date
node "$out/prepare-gates.cjs" --stage "$out/review1" --product $P --date $date --out "$out/gates-preview4-draft.json" --logs C:/rp34reg-final --full-zip $full --slim-zip $slim
```

逐项审查临时结果、差异和实际哈希，再按[续接入口](../next-session.md)的步骤准备证据提交。三个工具不执行打包、打标签或发布。
