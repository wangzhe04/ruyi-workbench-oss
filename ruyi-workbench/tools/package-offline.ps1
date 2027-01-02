param(
  [string]$OutputDir = "dist",
  [switch]$SkipExeBuild,
  [switch]$IncludeAcc,
  [switch]$BuildAccOffline,
  [string]$AccOfflineSource = "",
  [string]$MediaSourcesRoot = "",
  [switch]$LocalMediaSources,
  [string]$BuildPython = "",
  [string]$SemanticRuntimeSource = "",
  [Alias('Gemma2CandidateProfile')][string]$Gemma2Profile = "",
  [string]$Variant = "offline"
)

# Wave-23: emits variant offline bundles. Ruyi-<Variant>[.zip].
#   -SkipExeBuild  : skip the pkg exe build; bundle node.exe as a zero-install source runner (offline-native).
#   -IncludeAcc       : bundle RCC source + a verified, pre-hydrated offline runtime (wheel cache + browser).
#                       It refuses to create a misleading "full" package when the hydrated payload is absent.
#                       The checked-in RCC source is overlaid into that runtime and the manifest is
#                       regenerated, so a code-only RCC fix is deployed by --ensure as well.
#   -BuildAccOffline  : build that RCC payload now (requires internet on the packaging machine).
#   -AccOfflineSource : existing RCC build_offline folder; defaults to mcp/ai-computer-control/build_offline.
#   -MediaSourcesRoot : existing corresponding-source sidecar directory; defaults to media-sources beside this package.
#   -LocalMediaSources : use the pinned replacement source set for Full-local developer qualification.
#   -Variant       : label for the stage dir and zip name.

$ErrorActionPreference = "Stop"

# 依赖无关的 SHA256(治 Get-FileHash 漂移):Get-FileHash 是 PS5.1 Microsoft.PowerShell.Utility 里靠
# PSModulePath 自动加载的【脚本定义】函数——在 PSModulePath 被污染的机器(如 pwsh7 模块路径混入 CI
# runner)上它会消失,而同一模块的编译型 cmdlet 仍正常。.NET SHA256 是 BCL 内置、与 PSModulePath 无关。
function Get-Sha256Hex {
  param([string]$Path)
  $stream = [System.IO.File]::OpenRead($Path)
  try {
    $algo = [System.Security.Cryptography.SHA256]::Create()
    try { return ([System.BitConverter]::ToString($algo.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
    finally { $algo.Dispose() }
  } finally { $stream.Dispose() }
}

$variantLooksFull = $Variant -match '(^|[-_])full($|[-_])'
if ($LocalMediaSources -and (-not $IncludeAcc -or $Variant -cne 'full-local' -or -not $MediaSourcesRoot)) {
  throw "Replacement media sources require -IncludeAcc -Variant full-local and an explicit -MediaSourcesRoot."
}
if ($Variant -ieq 'full-local' -and -not $LocalMediaSources) {
  throw "The full-local variant requires explicit -LocalMediaSources."
}
if ($variantLooksFull -and -not $IncludeAcc) {
  throw "A package named Full must use -IncludeAcc; refusing to emit a Full ZIP without RCC/winsdk."
}
$root = (Resolve-Path (Join-Path (Split-Path -Parent $PSCommandPath) "..")).Path
$repoRoot = (Resolve-Path (Join-Path $root "..")).Path
$dist = Join-Path $root $OutputDir
$stage = Join-Path $dist "Ruyi-$Variant"

function Copy-LongTree([string]$Source, [string]$Destination, [switch]$ExcludePythonBytecode) {
  New-Item -ItemType Directory -Force -Path $Destination | Out-Null
  $robocopy = Get-Command robocopy.exe -ErrorAction SilentlyContinue
  if ($robocopy) {
    $exclusions = @()
    if ($ExcludePythonBytecode) { $exclusions = @('/XD', '__pycache__', '/XF', '*.pyc') }
    & $robocopy.Source $Source $Destination /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP @exclusions
    $copyCode = $LASTEXITCODE
    if ($copyCode -gt 7) { throw "Long-path copy failed with robocopy exit code ${copyCode}: '$Source' -> '$Destination'." }
    return
  }
  if ($ExcludePythonBytecode) {
    Get-ChildItem -LiteralPath $Source -Force | Where-Object { $_.Name -ne '__pycache__' -and $_.Extension -ne '.pyc' } | ForEach-Object {
      if ($_.PSIsContainer) { Copy-LongTree $_.FullName (Join-Path $Destination $_.Name) -ExcludePythonBytecode }
      else { Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $Destination $_.Name) -Force }
    }
  } else { Copy-Item (Join-Path $Source "*") $Destination -Recurse -Force }
}

function Remove-LongTree([string]$Target, [string]$AllowedRoot) {
  $targetFull = [IO.Path]::GetFullPath($Target).TrimEnd('\')
  $allowedFull = [IO.Path]::GetFullPath($AllowedRoot).TrimEnd('\')
  if (-not $targetFull.StartsWith($allowedFull + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to remove path outside package output root: '$targetFull'."
  }
  if (-not (Test-Path -LiteralPath $targetFull)) { return }
  $empty = Join-Path $allowedFull ".ruyi-empty-for-long-path-cleanup"
  New-Item -ItemType Directory -Force -Path $empty | Out-Null
  $robocopy = Get-Command robocopy.exe -ErrorAction SilentlyContinue
  if ($robocopy) {
    & $robocopy.Source $empty $targetFull /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NP *>$null
    $cleanCode = $LASTEXITCODE
    if ($cleanCode -gt 7) { throw "Long-path cleanup failed with robocopy exit code ${cleanCode}: '$targetFull'." }
  }
  Remove-Item -LiteralPath $targetFull -Recurse -Force
  Remove-Item -LiteralPath $empty -Recurse -Force -ErrorAction SilentlyContinue
}

function Sync-AccReleaseRuntime([string]$AccSource, [string]$AccDestination, [string]$StageRoot) {
  # The offline runtime is intentionally cached between Full builds, but its embedded wheel can be
  # older than the checked-in RCC code.  Ruyi launches the installed embedded runtime, not src/,
  # so copy the current source into site-packages before creating the release manifest.
  $sourcePackage = Join-Path $AccSource "src\ai_computer_control"
  $runtimePackage = Join-Path $AccDestination "python_embed\Lib\site-packages\ai_computer_control"
  if (-not (Test-Path -LiteralPath $sourcePackage -PathType Container)) {
    throw "RCC source package is missing: $sourcePackage"
  }
  if (-not (Test-Path -LiteralPath (Split-Path -Parent $runtimePackage) -PathType Container)) {
    throw "RCC embedded runtime is missing its site-packages directory."
  }
  if (Test-Path -LiteralPath $runtimePackage) {
    Remove-LongTree $runtimePackage $StageRoot
  }
  # Exclude caches during copying. Removing deep bytecode paths afterwards exceeds PS5.1's
  # path limit in managed worktrees and can leave a partially staged release.
  Copy-LongTree $sourcePackage $runtimePackage -ExcludePythonBytecode | Out-Null

  # Copy the installer inputs after the cached offline payload, otherwise its older copies win.
  foreach ($name in @('install.py', 'install.bat', 'mcp_config_template.json')) {
    $source = Join-Path $AccSource "installer\$name"
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "RCC installer input is missing: $source" }
    Copy-Item -LiteralPath $source -Destination (Join-Path $AccDestination $name) -Force
  }
  $requirements = Join-Path $AccSource 'requirements_offline.txt'
  if (-not (Test-Path -LiteralPath $requirements -PathType Leaf)) { throw "RCC requirements are missing: $requirements" }
  Copy-Item -LiteralPath $requirements -Destination (Join-Path $AccDestination 'requirements_offline.txt') -Force
  return $sourcePackage
}

function Write-AccReleaseManifest([string]$AccDestination, [string]$SourcePackage) {
  # Keep the verified cached payload entries, replacing only the runtime code and installer inputs
  # with their release-stage hashes.  The changed manifest digest makes --ensure upgrade an older
  # installed runtime instead of merely refreshing its MCP registration.
  $manifestPath = Join-Path $AccDestination 'offline-manifest.json'
  if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    throw "RCC offline manifest is missing: $manifestPath"
  }
  $base = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
  $changed = @{}
  foreach ($name in @('install.py', 'install.bat', 'mcp_config_template.json', 'requirements_offline.txt')) {
    $changed[$name] = $true
  }
  $runtimePrefix = 'python_embed/Lib/site-packages/ai_computer_control/'
  Get-ChildItem -LiteralPath $SourcePackage -Recurse -Force | Where-Object {
    -not $_.PSIsContainer -and $_.Extension -ne '.pyc' -and $_.FullName -notmatch '\\__pycache__(\\|$)'
  } | ForEach-Object {
    $relative = $_.FullName.Substring($SourcePackage.Length).TrimStart('\').Replace('\', '/')
    $changed[$runtimePrefix + $relative] = $true
  }

  $files = New-Object System.Collections.Generic.List[object]
  foreach ($entry in @($base.files)) {
    $path = [string]$entry.path
    # The folder of the program was replaced as a whole: its old entries go, also those of files that it no longer has.
    if (-not $changed.ContainsKey($path) -and -not $path.StartsWith($runtimePrefix, [StringComparison]::Ordinal)) {
      $files.Add([ordered]@{ path = [string]$entry.path; bytes = [int64]$entry.bytes; sha256 = [string]$entry.sha256 })
    }
  }
  foreach ($relative in @($changed.Keys | Sort-Object)) {
    $full = Join-Path $AccDestination ($relative.Replace('/', '\'))
    if (-not (Test-Path -LiteralPath $full -PathType Leaf)) { throw "RCC manifest input is missing: $relative" }
    $item = Get-Item -LiteralPath $full
    $files.Add([ordered]@{
      path = $relative
      bytes = [int64]$item.Length
      sha256 = (Get-Sha256Hex -Path $full)
    })
  }
  $sortedFiles = @($files | Sort-Object { [string]$_.path })
  $manifest = [ordered]@{
    schema = [int]$base.schema
    name = [string]$base.name
    pythonVersion = [string]$base.pythonVersion
    wheelOnly = $true
    requiredImports = @(
      'mcp.server.fastmcp',
      'ai_computer_control.server',
      'pyautogui',
      'playwright',
      'openpyxl',
      'xlsxwriter',
      'docx',
      'pptx',
      'pdfplumber',
      'reportlab',
      'numpy',
      'PIL',
      'pandas',
      'pypdf',
      'PyPDF2',
      'requests',
      'bs4',
      'winsdk.windows.media.ocr',
      'winsdk.windows.graphics.imaging',
      'winsdk.windows.storage.streams',
      'winsdk.windows.globalization'
    )
    fileCount = $sortedFiles.Count
    files = $sortedFiles
  }
  $json = $manifest | ConvertTo-Json -Depth 5
  [System.IO.File]::WriteAllText($manifestPath, $json + [Environment]::NewLine, (New-Object System.Text.UTF8Encoding($false)))
}

function Assert-FullAccOcrPayload([string]$PayloadRoot, [string]$PythonExe, [switch]$RequireReleaseManifest) {
  $requiredVersion = '1.0.0b10'
  $wheel = Join-Path $PayloadRoot "offline_packages\winsdk-$requiredVersion-cp312-cp312-win_amd64.whl"
  if (-not (Test-Path -LiteralPath $wheel -PathType Leaf)) {
    throw "Full package is missing the required cp312 WinSDK wheel: $wheel"
  }
  if (-not (Test-Path -LiteralPath $PythonExe -PathType Leaf)) {
    throw "Full package embedded Python is missing: $PythonExe"
  }
  & $PythonExe -I -B -X utf8 -c "import ai_computer_control.server; import openpyxl; import xlsxwriter; import docx; import pptx; import pdfplumber; import reportlab; import numpy; import PIL; import pandas; import pypdf; import PyPDF2; import requests; import bs4; import winsdk.windows.media.ocr; import winsdk.windows.graphics.imaging; import winsdk.windows.storage.streams; import winsdk.windows.globalization"
  if ($LASTEXITCODE -ne 0) {
    throw "Full package embedded runtime cannot import winsdk Windows.Media.Ocr and its required WinRT projections."
  }
  if ($RequireReleaseManifest) {
    $requirements = Join-Path $PayloadRoot 'requirements_offline.txt'
    if (-not (Test-Path -LiteralPath $requirements -PathType Leaf) -or
        -not (Select-String -LiteralPath $requirements -Pattern '^winsdk==1\.0\.0b10$' -Quiet)) {
      throw "Full package requires the exact offline OCR dependency winsdk==$requiredVersion."
    }
    $manifestPath = Join-Path $PayloadRoot 'offline-manifest.json'
    $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    $manifestPaths = @($manifest.files | ForEach-Object { [string]$_.path })
    $requiredImports = @($manifest.requiredImports | ForEach-Object { [string]$_ })
    foreach ($requiredImport in @(
      'winsdk.windows.media.ocr',
      'winsdk.windows.graphics.imaging',
      'winsdk.windows.storage.streams',
      'winsdk.windows.globalization'
    )) {
      if ($requiredImport -notin $requiredImports) {
        throw "Full package manifest is missing required import contract: $requiredImport"
      }
    }
    foreach ($requiredPath in @(
      "offline_packages/winsdk-$requiredVersion-cp312-cp312-win_amd64.whl",
      'python_embed/Lib/site-packages/winsdk/_winrt.pyd',
      'python_embed/Lib/site-packages/winsdk/windows/media/ocr/__init__.py'
    )) {
      if ($requiredPath -notin $manifestPaths) {
        throw "Full package manifest does not integrity-cover required OCR payload: $requiredPath"
      }
    }
  }
}

# Release gate: validate the generated server before removing the previous stage.
& node (Join-Path $root "app\build.js") --check
if ($LASTEXITCODE -ne 0) { throw "app/server.js is stale; run node app/build.js before packaging." }

if (Test-Path $stage) {
  Remove-LongTree $stage $dist
}
New-Item -ItemType Directory -Force -Path $stage | Out-Null

if (-not $SkipExeBuild) {
  Push-Location $root
  try {
    if (-not (Test-Path "node_modules\.bin\pkg.cmd")) {
      & npm.cmd install
      if ($LASTEXITCODE -ne 0) { throw "Packaging dependencies failed to install (exit $LASTEXITCODE)." }
    }
    # pkg, started from a copy of the Node program that already carries the icon of Ruyi (see the script).
    & node (Join-Path $root "tools\build-ruyi-exe.cjs") --output (Join-Path $dist "Ruyi.exe")
    if ($LASTEXITCODE -ne 0) { throw "Ruyi.exe build failed (exit $LASTEXITCODE); refusing to package a previous executable." }
  } finally {
    Pop-Location
  }
}

$exe = Join-Path $dist "Ruyi.exe"
if (-not $SkipExeBuild -and -not (Test-Path -LiteralPath $exe -PathType Leaf)) {
  throw "Ruyi.exe build produced no executable."
}
if (-not $SkipExeBuild -and (Test-Path $exe)) {
  Copy-Item $exe (Join-Path $stage "Ruyi.exe")
} else {
  Write-Warning "EXE build skipped or unavailable. Packaging source-runner + bundled node.exe (zero-install offline)."
}

# 桌面外壳：自有窗口 + 右上三键、关闭即回收进程树；缺失时启动器自动回落 node + 浏览器路径。
$desktopBuilder = Join-Path $root "desktop\build-desktop.ps1"
if (Test-Path $desktopBuilder) {
  try {
    & powershell -ExecutionPolicy Bypass -File $desktopBuilder
    if ($LASTEXITCODE -ne 0) { throw "Desktop shell build failed (exit $LASTEXITCODE)." }
  } catch {
    throw "Desktop shell build failed; refusing to package a previous executable: $_"
  }
}
foreach ($desktopFile in @("RuyiDesktop.exe", "RuyiTower.exe", "RuyiTower-Private.cmd", "WebView2Loader.dll")) {
  $desktopSrc = Join-Path $root $desktopFile
  if (Test-Path $desktopSrc) { Copy-Item $desktopSrc (Join-Path $stage $desktopFile) -Force }
}
# Every program of the package shows the icon of Ruyi: not the hexagon of Node.js, not the picture Windows gives to a program without one.
$programs = @("Ruyi.exe", "RuyiDesktop.exe", "RuyiTower.exe" | ForEach-Object { Join-Path $stage $_ } | Where-Object { Test-Path -LiteralPath $_ })
if ($programs.Count -gt 0) {
  & node (Join-Path $root "tools\build-ruyi-exe.cjs") --check-icon @programs
  if ($LASTEXITCODE -ne 0) { throw "A program of the package does not carry the icon of Ruyi." }
}

Copy-Item (Join-Path $root "app") (Join-Path $stage "app") -Recurse

# Ship the CPU Q4 runtime only. Legacy runtime sources have a different layout.
if (-not $Gemma2Profile) { $Gemma2Profile = $env:RUYI_SEMANTIC_GEMMA2_ROOT }
if (-not $Gemma2Profile -and $SemanticRuntimeSource -and (Test-Path -LiteralPath (Join-Path $SemanticRuntimeSource 'asset-lock.json'))) {
  $Gemma2Profile = $SemanticRuntimeSource
}
if (-not $Gemma2Profile) { throw 'Supply -Gemma2Profile with the verified EmbeddingGemma offline profile.' }
$semanticTarget = Join-Path $stage "semantic-runtime"
New-Item -ItemType Directory -Force -Path $semanticTarget | Out-Null
foreach ($file in @('gemma2-provider.cjs','gemma2-profile-validation.cjs','gemma2-resident-homes.cjs')) {
  Copy-Item -LiteralPath (Join-Path $root "semantic-runtime/$file") -Destination $semanticTarget
}

# Only the tools that users start. Do not copy developer tools.
New-Item -ItemType Directory -Force -Path (Join-Path $stage "tools") | Out-Null
Copy-Item -LiteralPath (Join-Path $root "Motion-Studio.cmd") -Destination (Join-Path $stage "Motion-Studio.cmd") -Force
Copy-Item -LiteralPath (Join-Path $root "tools\motion-studio.js") -Destination (Join-Path $stage "tools\motion-studio.js") -Force
# The update center (app/src/13c) starts this copy only, never the one inside an update ZIP.
Copy-Item -LiteralPath (Join-Path $root "tools\Manage-Overlay.ps1") -Destination (Join-Path $stage "tools\Manage-Overlay.ps1") -Force

# Optional vendor payloads. The whole app/ tree copy above already carries them for EVERY variant
# (slim and full alike); this block only checks and reports:
#   app/public/vendor/mermaid.min.js -- mermaid diagrams in chat (lazy-loaded; absent = code block)
#   app/vendor-bin/rg.exe            -- ripgrep: file_search fast path, and prepended to the server's
#                                       PATH at boot so model shells can run rg (absent = JS scanner)
# Both degrade gracefully when missing, so this warns instead of failing.
foreach ($optionalVendor in @("app\public\vendor\mermaid.min.js", "app\vendor-bin\rg.exe")) {
  if (Test-Path -LiteralPath (Join-Path $stage $optionalVendor) -PathType Leaf) {
    Write-Host "Optional vendor payload included: $optionalVendor"
  } else {
    Write-Warning "Optional vendor payload missing from package ${Variant}: $optionalVendor (feature degrades gracefully)"
  }
}
Copy-Item (Join-Path $root "resources") (Join-Path $stage "resources") -Recurse
& (Join-Path $root "tools/build-fbx.ps1") -Destination (Join-Path $stage "resources/native-fbx")
# Components that ship with the workbench (04 bundledComponents): each folder has its own component.json.
# Only the kinds of files a component consists of. A run on this computer may have left a cache or a sound file beside them.
$componentsRoot = (Resolve-Path -LiteralPath (Join-Path $root "components")).ProviderPath.TrimEnd('\')
foreach ($componentFile in Get-ChildItem -LiteralPath $componentsRoot -Recurse -File) {
  $componentPath = $componentFile.FullName.Substring($componentsRoot.Length + 1)
  if ($componentPath -cnotmatch '^[a-z0-9-]+\\(component\.json|README\.md|([a-z0-9-]+\\)*[a-z0-9-]+\.(js|ps1))$') {
    Write-Warning "Not packaged, it does not belong to a component: components\$componentPath"
    continue
  }
  $componentTarget = Join-Path (Join-Path $stage "components") $componentPath
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $componentTarget) | Out-Null
  Copy-Item -LiteralPath $componentFile.FullName -Destination $componentTarget -Force
}
Copy-Item (Join-Path $root "config") (Join-Path $stage "config") -Recurse
# The way out of the withdrawn encryption. Every package has it, also later ones: offline users often skip versions.
Copy-Item (Join-Path $root "converter") (Join-Path $stage "converter") -Recurse
Copy-Item -LiteralPath (Join-Path $root "Convert-Encrypted-Data.cmd") -Destination (Join-Path $stage "Convert-Encrypted-Data.cmd") -Force
Copy-Item (Join-Path $root "docs") (Join-Path $stage "docs") -Recurse
Copy-Item (Join-Path $root "package.json") (Join-Path $stage "package.json")
Copy-Item (Join-Path $root "README-START-HERE.txt") (Join-Path $stage "README-START-HERE.txt")
# A preview can stand beside the installed version: a launcher with a data folder of its own, named first in the start file.
# Only for a version that says "-preview."; every other package has neither. Start-Workbench.cmd is the same everywhere.
$packagedVersion = [string](Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $root "package.json") | ConvertFrom-Json).version
if ($packagedVersion -match '-preview\.\d+$') {
  Copy-Item -LiteralPath (Join-Path $root "tools\preview\Start-Preview.cmd") -Destination (Join-Path $stage "Start-Preview.cmd") -Force
  $startHere = Join-Path $stage "README-START-HERE.txt"
  $startHereText = [IO.File]::ReadAllText((Join-Path $root "tools\preview\START-HERE-PREVIEW.txt")) + [IO.File]::ReadAllText($startHere)
  [IO.File]::WriteAllText($startHere, $startHereText, (New-Object System.Text.UTF8Encoding($false)))
}
# End of the preview launcher.
# Release documents: every redistributed package (Slim and Full alike) carries the repo-root Apache-2.0 LICENSE,
# the third-party notices and the security/support policies. A missing document fails the build instead of shipping without it.
foreach ($releaseDocument in @('LICENSE', 'THIRD-PARTY-NOTICES.md', 'SECURITY.md', 'SUPPORT.md')) {
  $documentSource = Join-Path $repoRoot $releaseDocument
  if (-not (Test-Path -LiteralPath $documentSource -PathType Leaf)) {
    throw "Required release document is missing: $documentSource"
  }
  Copy-Item -LiteralPath $documentSource -Destination (Join-Path $stage $releaseDocument) -Force
}

# M4 inventory is a packaging prerequisite, not media processing or egress authority.
function Assert-MediaArtifactInventory([string]$WorkbenchRoot, [string]$AccRoot, [string]$SourceRoot, [switch]$LocalSources) {
  $mediaNode = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $mediaNode) { throw "Node.js is required to verify the frozen media artifact inventory." }
  $mediaTools = @{
    "media-runtime-lock.cjs" = "aa1b2e1be25775d2469a4b7e2b3e9fe7281e754ccae9dfe92060c1f6f13f4c6e"
    "verify-media-artifacts.cjs" = "eb28d1ace4479e2a3d900e6e3819ec47416e8271eec739dc149a0442065cd4b6"
  }
  foreach ($entry in $mediaTools.GetEnumerator()) {
    $tool = Join-Path $WorkbenchRoot ("tools\" + $entry.Key)
    if (-not (Test-Path -LiteralPath $tool -PathType Leaf) -or (Get-Sha256Hex $tool) -cne $entry.Value) {
      throw "Media inventory verifier is absent or differs from its reviewed source: $($entry.Key)."
    }
  }
  $verifier = Join-Path $WorkbenchRoot "tools\verify-media-artifacts.cjs"
  $mediaOutput = & $mediaNode.Source $verifier $AccRoot $SourceRoot
  if ($LASTEXITCODE -ne 0) { throw "Media dependency or corresponding-source artifact verification failed; refusing this Full payload." }
  $inventory = ConvertFrom-Json -InputObject ([string]::Join([Environment]::NewLine, @($mediaOutput)))
  if ($inventory.schema -ne 1 -or $inventory.verificationKind -cne "offline-artifact-inventory") { throw "Invalid media inventory receipt." }
  $expectedProfile = if ($LocalSources) { 'local-full-v2' } else { 'upstream-full-v1' }
  if ($inventory.sourceProfile -cne $expectedProfile) { throw "Media source profile does not match the requested package variant." }
  foreach ($field in @("dependencyFilesVerified", "sourceArchiveVerified")) {
    if ($inventory.$field -isnot [bool] -or $inventory.$field -ne $true) { throw "Unconfirmed media inventory receipt." }
  }
  foreach ($field in @("installsPerformed", "mediaProcessingEnabled", "mediaEgressEnabled")) {
    if ($inventory.$field -isnot [bool] -or $inventory.$field -ne $false) { throw "Media inventory cannot install, process or authorize egress." }
  }
  Write-Host "Media dependency and source subset verified; processing and egress remain disabled."
}

$accSummary = "(no RCC)"
if ($IncludeAcc) {
  $accSrc = Join-Path $repoRoot "mcp\ai-computer-control"
  if (Test-Path $accSrc) {
    if ($BuildAccOffline) {
      $builder = Join-Path $accSrc "installer\build_offline_package.py"
      $builderPython = (Get-Command python.exe -ErrorAction SilentlyContinue)
      if (-not $builderPython) { throw "Python is required on the packaging machine to build the RCC offline runtime." }
      & $builderPython.Source $builder --keep-build
      if ($LASTEXITCODE -ne 0) { throw "RCC offline runtime build failed." }
    }
    $offlineSrc = if ($AccOfflineSource) { (Resolve-Path -LiteralPath $AccOfflineSource).Path } else { Join-Path $accSrc "build_offline" }
    $manifest = Join-Path $offlineSrc "offline-manifest.json"
    if (-not (Test-Path -LiteralPath $manifest)) {
      throw "Verified RCC offline payload not found at '$offlineSrc'. Run with -BuildAccOffline or pass -AccOfflineSource. Refusing to create a source-only package labeled full/offline."
    }
    $manifestJson = Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
    if ($manifestJson.wheelOnly -ne $true -or -not (Test-Path -LiteralPath (Join-Path $offlineSrc "python_embed\python.exe"))) {
      throw "RCC offline payload is invalid: it must be wheel-only and include python_embed\python.exe."
    }
    $mediaSources = if ($MediaSourcesRoot) { (Resolve-Path -LiteralPath $MediaSourcesRoot).Path } else { Join-Path $root "media-sources" }
    foreach ($mediaTool in @("media-runtime-lock.cjs", "verify-media-artifacts.cjs")) {
      Copy-Item -LiteralPath (Join-Path $root ("tools\" + $mediaTool)) -Destination (Join-Path $stage ("tools\" + $mediaTool)) -Force
    }
    if ($LocalMediaSources) {
      Copy-Item -LiteralPath (Join-Path $root 'tools\media-runtime-sources-local-full.json') -Destination (Join-Path $stage 'resources\media-runtime-sources.json') -Force
      Assert-MediaArtifactInventory $stage $offlineSrc $mediaSources -LocalSources
      Set-Content -LiteralPath (Join-Path $stage 'LOCAL-MEDIA-QUALIFICATION.txt') -Encoding ASCII -Value @(
        'Full-local developer qualification. The exact alternative source inventory passed the package gate.',
        'Public distribution review and exact upstream build-environment attestation remain pending.'
      )
    } else {
      Assert-MediaArtifactInventory $root $offlineSrc $mediaSources
    }
    Assert-FullAccOcrPayload $offlineSrc (Join-Path $offlineSrc "python_embed\python.exe")
    $accDst = Join-Path $stage "mcp\ai-computer-control"
    New-Item -ItemType Directory -Force -Path $accDst | Out-Null
    # Copy checked-in source without recursively nesting local build products into the release.
    $excludedAccEntries = @("build", "build_offline", "dist", ".venv", "venv", "__pycache__", ".pytest_cache")
    Get-ChildItem -LiteralPath $accSrc -Force | Where-Object {
      $_.Name -notin $excludedAccEntries -and ($_.PSIsContainer -or $_.Extension -ne '.zip')
    } | ForEach-Object {
      Copy-Item -LiteralPath $_.FullName -Destination $accDst -Recurse -Force
    }
    Get-ChildItem -LiteralPath $accDst -Recurse -Force -Directory -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -in @('__pycache__', '.venv', '.pytest_cache') } |
      ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
    Get-ChildItem -LiteralPath $accDst -Recurse -Force -File -Filter *.pyc -ErrorAction SilentlyContinue |
      ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
    # Chromium contains paths beyond the legacy Win32 260-character limit.
    Copy-LongTree $offlineSrc $accDst
    $releaseSourcePackage = Sync-AccReleaseRuntime $accSrc $accDst $stage
    Write-AccReleaseManifest $accDst $releaseSourcePackage
    $accPython = Join-Path $accDst "python_embed\python.exe"
    $mediaDestination = Join-Path $stage "resources\media-runtime-sources"
    New-Item -ItemType Directory -Force -Path $mediaDestination | Out-Null
    if ($LocalMediaSources) {
      if (-not $BuildPython) { throw 'BuildPython required for Full-local source supplement validation.' }
      $supplementValidator = Join-Path $root 'tools\validate-openh264-supplement.py'
      $supplementLock = Join-Path $root 'tools\openh264-supplement.lock.json'
      . (Join-Path $root 'tools\invoke-supplement-validator.ps1')
      Invoke-SupplementValidator $BuildPython @($supplementValidator, $supplementLock, $mediaSources, $mediaSources)
      foreach ($file in @('opencv-windows-ffmpeg-sources-v2-local.zip', 'opencv_python_headless-5.0.0.93.tar.gz', 'openh264-headers-v2.5.0-supplement.tar.xz')) {
        Copy-Item -LiteralPath (Join-Path $mediaSources $file) -Destination $mediaDestination -Force
      }
    } else {
      Copy-Item -LiteralPath (Join-Path $mediaSources "opencv-windows-ffmpeg-source-sidecar.zip") -Destination $mediaDestination -Force
    }
    if ($LocalMediaSources) {
      Copy-Item -LiteralPath $supplementLock -Destination (Join-Path $mediaDestination 'openh264-supplement.lock.json') -Force
      Invoke-SupplementValidator $BuildPython @($supplementValidator, (Join-Path $mediaDestination 'openh264-supplement.lock.json'), $mediaDestination, $mediaDestination)
    }
    Assert-MediaArtifactInventory $stage $accDst $mediaDestination -LocalSources:$LocalMediaSources
    Assert-FullAccOcrPayload $accDst $accPython -RequireReleaseManifest
    $oldPythonPath = $env:PYTHONPATH
    try {
      $env:PYTHONPATH = Join-Path $accDst "src"
      # Embedded Python can refresh stale .pyc files during startup, invalidating its own signed payload
      # before install.py verifies it. -B keeps the release payload immutable, and the manifest probe makes
      # the packager enforce the exact same integrity gate that a clean target machine runs first.
      $accInstaller = (Join-Path $accDst "install.py").Replace('\', '\\').Replace("'", "\'")
      & $accPython -I -B -X utf8 -c "import runpy; m=runpy.run_path('$accInstaller'); assert m['verify_offline_payload']()"
      if ($LASTEXITCODE -ne 0) { throw "RCC staged manifest verification failed." }
      & $accPython -I -B -X utf8 -c "from mcp.server.fastmcp import FastMCP; import ai_computer_control.server; import winsdk.windows.media.ocr; import winsdk.windows.graphics.imaging; import winsdk.windows.storage.streams; import winsdk.windows.globalization"
      if ($LASTEXITCODE -ne 0) { throw "RCC/winsdk OCR bundled runtime import verification failed after staging." }
    } finally { $env:PYTHONPATH = $oldPythonPath }
    $sourceArchives = @(Get-ChildItem -LiteralPath (Join-Path $accDst "offline_packages") -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -ne '.whl' })
    if ($sourceArchives.Count -gt 0) { throw "RCC staged wheel cache contains non-wheel artifacts: $($sourceArchives.Name -join ', ')" }
    $accSummary = "(Ruyi Computer Control source + verified embedded Python + wheel-only cache + Chromium bundled)"
  } else {
    throw "IncludeAcc set but RCC source not found: $accSrc"
  }
}

$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) {
  throw "Node.js was not found on the packaging machine. Refusing to create a package without runtime\node\node.exe."
}
# runtime\node\node.exe is the runtime of the whole package, so check what is about to be copied. Node 20+ is what
# package.json engines asks for, and the file must be a real Node binary: Volta / nvm-windows / fnm leave tiny launcher
# shims on PATH that only work next to their manager's own files, so a copy would not start on the target machine.
# `process.execPath` names the binary that actually runs (the real node.exe behind a shim), so prefer it.
$nodeSource = $node.Source
$nodeRealPath = (@(& $nodeSource -p "process.execPath" 2>$null) | Select-Object -First 1)
if ($LASTEXITCODE -ne 0) { throw "Could not run '$nodeSource' to read its version. Fix the Node.js install on the packaging machine." }
if ($nodeRealPath -and (Test-Path -LiteralPath ([string]$nodeRealPath).Trim() -PathType Leaf)) { $nodeSource = ([string]$nodeRealPath).Trim() }
$nodeVersionText = (@(& $nodeSource -p "process.version" 2>$null) | Select-Object -First 1)
if ($LASTEXITCODE -ne 0 -or ([string]$nodeVersionText).Trim() -notmatch '^v(\d+)\.') {
  throw "Could not read the version of '$nodeSource' (got '$nodeVersionText')."
}
if ([int]$Matches[1] -lt 20) {
  throw "node.exe on the packaging machine is $(([string]$nodeVersionText).Trim()); Ruyi needs Node 20 or newer (package.json engines). Refusing to bundle it as runtime\node\node.exe."
}
$nodeBytes = (Get-Item -LiteralPath $nodeSource).Length
if ($nodeBytes -lt 20MB) {
  throw "'$nodeSource' is only $([math]::Round($nodeBytes / 1MB, 1)) MB: that is a version-manager shim, not a Node runtime. Put a real node.exe first on PATH (or run the packager from a shell where it is)."
}
New-Item -ItemType Directory -Force -Path (Join-Path $stage "runtime\node") | Out-Null
& $nodeSource (Join-Path $root "tools\node-license-materials.cjs") $nodeSource (Join-Path $root "runtime\node") (Join-Path $stage "runtime\node")
if ($LASTEXITCODE -ne 0) { throw "Node runtime or its complete license/source materials failed verification; refusing this package." }
Write-Host "Bundled Node runtime: $(([string]$nodeVersionText).Trim()) from $nodeSource"

$accPreflight = ""
$accBootstrap = ""
if ($IncludeAcc) {
  $accPreflight = @"
if not exist "%RUYI_ROOT%mcp\ai-computer-control\install.py" (
  set "RUYI_MISSING=mcp\ai-computer-control\install.py"
  goto :package_incomplete
)
if not exist "%RUYI_ROOT%mcp\ai-computer-control\offline-manifest.json" (
  set "RUYI_MISSING=mcp\ai-computer-control\offline-manifest.json"
  goto :package_incomplete
)
if not exist "%RUYI_ROOT%mcp\ai-computer-control\python_embed\python.exe" (
  set "RUYI_MISSING=mcp\ai-computer-control\python_embed\python.exe"
  goto :package_incomplete
)
"@
$accBootstrap = @"
set "ACC_ROOT=%RUYI_ROOT%mcp\ai-computer-control"
set "RUYI_BUNDLED_PYTHON=%ACC_ROOT%\python_embed\python.exe"
set "PYTHON=%RUYI_BUNDLED_PYTHON%"
set "PYTHONUTF8=1"
set "PYTHONDONTWRITEBYTECODE=1"
set "PATH=%ACC_ROOT%\python_embed;%PATH%"
echo [Ruyi] Ensuring Ruyi Computer Control is installed and registered...
"%ACC_ROOT%\python_embed\python.exe" -u -B -X utf8 "%ACC_ROOT%\install.py" --ensure
if errorlevel 1 (
  set "RUYI_ACC_FAILED=1"
  echo.
  echo [Ruyi] Ruyi Computer Control setup failed. The base Workbench will still start.
  echo [Ruyi] Review the specific error and recovery hint above, then run this launcher again.
  echo.
)
"@
}

$launcher = @"
@echo off
chcp 65001 >nul 2>&1
setlocal EnableExtensions DisableDelayedExpansion
set "RUYI_ROOT=%~dp0"
cd /d "%RUYI_ROOT%" 2>nul
if errorlevel 1 (
  set "RUYI_MISSING=package directory"
  goto :package_incomplete
)
if not exist "%RUYI_ROOT%package.json" (
  set "RUYI_MISSING=package.json"
  goto :package_incomplete
)
if not exist "%RUYI_ROOT%app\server.js" (
  set "RUYI_MISSING=app\server.js"
  goto :package_incomplete
)
if not exist "%RUYI_ROOT%runtime\node\node.exe" (
  set "RUYI_MISSING=runtime\node\node.exe"
  goto :package_incomplete
)
$accPreflight
$accBootstrap
if exist "%RUYI_ROOT%RuyiDesktop.exe" if exist "%RUYI_ROOT%WebView2Loader.dll" (
  start "" "%RUYI_ROOT%RuyiDesktop.exe"
  call :acc_notice
  exit /b 0
)
REM 118c: no black console window on the node fallback path any more. PowerShell starts node.exe
REM hidden and detached, then this launcher exits immediately, so the transient cmd window closes
REM at once instead of staying open for the whole session (and no pause on failure).
REM Paths travel through environment variables, never inline quoting, so a folder name with spaces,
REM single quotes or ampersands cannot break the command line. -ArgumentList is ONE string with the server
REM path already wrapped in quotes: Windows PowerShell 5.1 joins an array form with plain spaces and does not
REM quote elements that contain spaces, which split C:\Program Files\... into two arguments for node.
REM Startup failures are not printed here: the server writes a plain-language last-start-error.json
REM into its data folder and the next successful launch shows it in the in-app notice bar.
set "RUYI_NODE=%RUYI_ROOT%runtime\node\node.exe"
set "RUYI_SERVER=%RUYI_ROOT%app\server.js"
powershell -NoLogo -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath `$env:RUYI_NODE -ArgumentList ('{0}{1}{0} serve --open' -f ([char]34),`$env:RUYI_SERVER) -WindowStyle Hidden"
if not errorlevel 1 (
  call :acc_notice
  exit /b 0
)

REM PowerShell unavailable (removed, or blocked by policy): start node directly so the workbench still
REM runs. This degraded path keeps one console window, which is better than not starting at all.
"%RUYI_NODE%" "%RUYI_SERVER%" serve --open
exit /b %ERRORLEVEL%

:acc_notice
REM Only reached after the workbench or desktop shell was started. When the Full launcher's desktop-control setup
REM failed, this launcher window used to close at once and the message above was never readable. Keep it up for
REM a few seconds (any key skips the wait) and say where the details are. A no-op when setup succeeded or on Slim.
if not defined RUYI_ACC_FAILED exit /b 0
echo.
echo [Ruyi] The workbench is starting WITHOUT Ruyi Computer Control.
echo [Ruyi] Details: %LOCALAPPDATA%\Ruyi\logs\acc-install-latest.log
echo [Ruyi] This window closes in 15 seconds; press any key to close it now.
timeout /t 15
exit /b 0

:package_incomplete
echo.
echo [Ruyi] PACKAGE INCOMPLETE - missing: %RUYI_MISSING%
echo.
echo Do not run Start-Workbench.cmd from inside the ZIP preview.
echo Right-click the downloaded ZIP, choose "Extract All", and then run
echo Start-Workbench.cmd from the extracted folder.
echo.
echo Recommended location: "%USERPROFILE%\RuyiApp"
echo Not directly below C:\ - other users of this computer can change files there.
echo Avoid deep OneDrive/Desktop paths. Never choose "Skip" during extraction.
echo See README-START-HERE.txt for Chinese and English instructions.
echo.
pause
exit /b 2
"@
Set-Content -LiteralPath (Join-Path $stage "Start-Workbench.cmd") -Value $launcher -Encoding ASCII

$archiveBase = "Ruyi-$Variant"
$zip = Join-Path $dist "$archiveBase.zip"

# Explorer's built-in ZIP handler applies its legacy path limit to a virtual/temporary extraction path,
# not only to the final destination. Keep enough headroom for a normal Downloads folder. Chromium and
# winsdk contain deep paths, so a verbose release asset name can make Explorer silently skip files even
# when the final visible path looks shorter than MAX_PATH.
$explorerDefaultPathBudget = 200
# Node's Unicode filesystem APIs can enumerate deep Chromium resources even when PS5.1's
# Get-ChildItem fails before the relative-path budget can be measured. Do not skip unreadable paths.
& $nodeSource (Join-Path $root 'tools/bundle-gemma2.cjs') $stage $Gemma2Profile
if ($LASTEXITCODE -ne 0) { throw "EmbeddingGemma bundle verification failed." }

$measurePaths = @'
const fs=require('node:fs'),path=require('node:path');let longest=0;function walk(dir,prefix){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const relative=prefix?prefix+'/'+entry.name:entry.name;if(entry.isDirectory())walk(path.join(dir,entry.name),relative);else longest=Math.max(longest,relative.length);}}walk(process.argv[1],'');process.stdout.write(String(longest));
'@
$longestStagedRelativePath = & node -e $measurePaths $stage
if ($LASTEXITCODE -ne 0) { throw "Cannot enumerate the complete staged package for the Explorer path budget." }
$projectedExplorerPath = $archiveBase.Length + 1 + [int]$longestStagedRelativePath
if ($projectedExplorerPath -gt $explorerDefaultPathBudget) {
  throw "Windows Explorer extraction path budget exceeded ($projectedExplorerPath > $explorerDefaultPathBudget). Use a shorter -Variant (for example 'v1.6.5-full') and tell users not to skip files during extraction."
}

if (Test-Path $zip) { Remove-Item -LiteralPath $zip -Force }
if (Test-Path -LiteralPath "$zip.incomplete") { Remove-Item -LiteralPath "$zip.incomplete" -Force }
$tar = Get-Command tar.exe -ErrorAction SilentlyContinue
if ($tar) {
  # Windows bsdtar is long-path aware and chooses ZIP from the output suffix. Pass the stage's children
  # instead of ".": archives whose every entry starts with "./" appear empty to Explorer's ZIP shell.
  $archiveRoots = @(Get-ChildItem -LiteralPath $stage -Force | Sort-Object Name | ForEach-Object { $_.Name })
  if ($archiveRoots.Count -eq 0) { throw "Refusing to create an empty offline ZIP from '$stage'." }
  & $tar.Source -a -c -f $zip -C $stage @archiveRoots
  if ($LASTEXITCODE -ne 0) { throw "Long-path ZIP creation failed with tar exit code $LASTEXITCODE." }
} else {
  Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zip -Force
}

# Archive completeness gate. RC1's first Full ZIP silently omitted one staged file although bsdtar exited 0, so the
# archiver's exit code is not evidence of a complete package. Compare every staged file (relative '/' path + byte size,
# long-path safe) with the ZIP central directory, case-insensitively: any missing, extra or size-mismatched entry fails
# the build, and the ZIP is set aside under a non-.zip name so it cannot be published by mistake.
$zipVerifier = Join-Path $root 'tools\verify-offline-zip.cjs'
& $nodeSource $zipVerifier $stage $zip
$zipVerifyCode = $LASTEXITCODE
if ($zipVerifyCode -ne 0) {
  $rejectedZip = "$zip.incomplete"
  if (Test-Path -LiteralPath $rejectedZip) { Remove-Item -LiteralPath $rejectedZip -Force }
  if (Test-Path -LiteralPath $zip) { Move-Item -LiteralPath $zip -Destination $rejectedZip }
  throw "ZIP completeness verification failed (exit $zipVerifyCode): the archive does not contain exactly the staged files (see the report above). It was moved to '$rejectedZip'; rebuild the package instead of publishing it."
}
# End of archive completeness gate.

# Reject structurally unreadable output and the Explorer-incompatible "./" layout before release.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::OpenRead($zip)
try {
  if ($archive.Entries.Count -eq 0) { throw "ZIP verification failed: archive is empty." }
  $badEntries = @($archive.Entries | Where-Object {
    $_.FullName -eq "." -or $_.FullName.StartsWith("./", [StringComparison]::Ordinal) -or
    $_.FullName.StartsWith("/", [StringComparison]::Ordinal) -or $_.FullName.Contains("../")
  })
  if ($badEntries.Count -gt 0) {
    throw "ZIP verification failed: Explorer-incompatible or unsafe entry '$($badEntries[0].FullName)'."
  }
  $buffer = New-Object byte[] (1MB)
  foreach ($entry in $archive.Entries) {
    if ($entry.FullName.EndsWith("/", [StringComparison]::Ordinal)) { continue }
    $stream = $entry.Open()
    try {
      while ($stream.Read($buffer, 0, $buffer.Length) -gt 0) { }
    } finally {
      $stream.Dispose()
    }
  }
} finally {
  $archive.Dispose()
}
$zipMB = [math]::Round((Get-Item $zip).Length / 1MB, 2)
Write-Host "Created $zip  ($zipMB MB)  $accSummary"
