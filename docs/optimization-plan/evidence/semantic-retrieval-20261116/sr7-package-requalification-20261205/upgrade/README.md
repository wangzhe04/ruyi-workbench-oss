# Windows x64 升级、恢复与回退复验

2026-12-05，最终 Slim 和普通 Full 各跑一轮，都通过了与 SR8 相同的 55 项迁移检查。每包实际启动 EXE 五次，顺序为旧版建立数据、候选三次启动、旧版打开还原副本。每个进程均核对了双逻辑处理器亲和性，三个阶段覆盖原会话续写、显式启用凭据加密及冷重启后的回读。恢复前逐文件核对备份，Slim 共 17 个文件，普通 Full 共 18 个。试验结束再次确认原备份内容一致。原始数据全部为本轮创建的模拟会话和文件。

55 项来自归档的 `migration.cjs` 和仓内 `release-package-acceptance.js`。另行运行 `offline-package-qualification.cjs`，对每个包核对完整 ZIP 和解压目录、真实 EXE 的工具调用、加密数据的独立冷读取及测试进程退出。普通 Full 加上 `--full-media`。两个入口都使用本地模拟提供方。各包的 JSON 列出迁移检查、实际 EXE 与 Node 摘要、离线包核验结果。

## 复现

在 Windows x64、含 `v3.0.1` 标签的仓库根目录运行。准备 Python 3、最终候选 ZIP，以及与候选同变体的 v3.0.1 发行包。可用 GitHub CLI 下载旧包。[v3.0.1 发行页](https://github.com/wangzhe04/ruyi-workbench-oss/releases/tag/v3.0.1)

```powershell
$work = Join-Path $env:TEMP ("sr7-up-" + [guid]::NewGuid().ToString("N").Substring(0,8))
New-Item -Type Directory -Path $work | Out-Null
$repo = (Get-Location).Path
$evidence = Join-Path $repo 'docs/optimization-plan/evidence/semantic-retrieval-20261116'
$server = '5902ec96ddc6ecf4b47552366b4692cfcedd81f1dc2233b958c27ff6616ba264'
$oldPins = @{ slim='692ebacabecead3c723ae9d329e833293f76301ab8826ea78b419c7d6b7cab3c'; full='b181ccd2b12f74a1948615ee8a0202629b182d5cfd4ad6dac53276c0a792a754' }
$pins = @{ slim='b28ae2eff9d0c7ba2792d5c079b4c4d25e3ea7c29418cee08e6b8712b8d58d87'; full='65a10231fa809d1b6592fd711d88aa4002c1f08223241549982304923b44ec6b' }
$hostProcess = Get-Process -Id $PID
$originalMask = $hostProcess.ProcessorAffinity
try {
  foreach ($v in 'slim','full') {
    gh release download v3.0.1 --repo wangzhe04/ruyi-workbench-oss --pattern "Ruyi-v3.0.1-$v.zip" --dir $work
    $oldZip = Join-Path $work "Ruyi-v3.0.1-$v.zip"
    if ((Get-FileHash -LiteralPath $oldZip).Hash -ne $oldPins[$v]) { throw "Wrong old $v ZIP" }
    $old = Join-Path $work "old-$v"
    python -m zipfile -e $oldZip $old
    if ($LASTEXITCODE) { throw 'Old ZIP extraction failed' }
    $zip = Join-Path $repo "ruyi-workbench/dist/sr1-20261205-final/Ruyi-$v.zip"
    if ((Get-FileHash -LiteralPath $zip).Hash -ne $pins[$v]) { throw "Wrong $v candidate" }
    $installed = Join-Path $work $v
    python -m zipfile -e $zip $installed
    if ($LASTEXITCODE) { throw 'Candidate extraction failed' }
    $probes = Join-Path $work "$v-probes"
    python -m zipfile -e (Join-Path $evidence "sr8-windows-final-20261204/$v/journeys/replay-probes.zip") $probes
    if ($LASTEXITCODE) { throw 'Probe extraction failed' }
    $migration = Join-Path $probes 'migration.cjs'
    if ((Get-FileHash $migration).Hash -ne '8eaa5ccf1ba5a5f81022d2f3338da5f3f175ad120057d7cc492b909598342135') { throw 'Migration probe changed' }
    $driver = Join-Path $installed 'runtime/node/node.exe'
    $mask = if ($v -eq 'slim') { 3 } else { 12 }
    $hostProcess.ProcessorAffinity = [IntPtr]$mask
    & $driver $migration $repo $v $installed $old (Join-Path $work "$v-migration")
    if ($LASTEXITCODE) { throw "$v migration failed" }
    $receipt = Get-Content -Raw (Join-Path $work "$v-migration/migration.json") | ConvertFrom-Json
    if (!$receipt.completed -or $receipt.checkCount -ne 55) { throw "$v migration check count" }
    $hostProcess.ProcessorAffinity = $originalMask
    $media = @()
    if ($v -eq 'full') { $media += '--full-media' }
    & $driver dev-harness/lib/offline-package-qualification.cjs --stage $installed --zip $zip --output (Join-Path $work "$v-qualification") --expected-server-sha $server --python (Get-Command python.exe).Source @media
    if ($LASTEXITCODE) { throw "$v package qualification failed" }
  }
} finally { $hostProcess.ProcessorAffinity = $originalMask }
```

本机给 Slim 和 Full 分别用了亲和性掩码 3 和 12。只有两个可用逻辑处理器的机器可顺序复用掩码 3。各数据目录、备份和本机凭据均在新的试验路径中。

另有一次先行的 v3.0.1 Slim → 最终 Full 演练，55 项均通过。普通 Full 的正式依据使用随后取得的 v3.0.1 Full 旧包，与 SR8 的同变体基线一致。两次 Full 演练使用不同的数据根。
