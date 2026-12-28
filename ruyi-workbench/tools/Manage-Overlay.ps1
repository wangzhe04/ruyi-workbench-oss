<#
  Manage-Overlay.ps1 - apply / rollback / list / verify / precheck / audit a 如意 Ruyi overlay.

  第53波 EC-B 安全更新中心:把已有 apply/rollback/verify 安全原语加固为「先预检、可审计、可幂等」的受测核心。
  GUI/API 只编排这一份脚本,不复制第二套更新实现(roadmap EC-B 规划原则)。

  Layout (inside the extracted overlay package):
    Manage-Overlay.cmd        (thin wrapper -> this script)
    Manage-Overlay.ps1
    APPLY-OVERLAY.md
    payload\                   (the files that land in the deployed folder)
      update-manifest.json     (sha256 of every payload file, relative to deployed root + minHostVersion)
      app\... RuyiDesktop.exe resources\...   (128g: no launcher, no dev tools - those change only with a full package)

  Usage (CLI, backward compatible):
    Manage-Overlay.cmd apply    "C:\path\to\Ruyi-offline"
    Manage-Overlay.cmd rollback "C:\path\to\Ruyi-offline"
    Manage-Overlay.cmd list     "C:\path\to\Ruyi-offline"
    Manage-Overlay.cmd verify   "C:\path\to\Ruyi-offline"

  Usage (EC-B 安全原语,GUI/API 编排用):
    Manage-Overlay.ps1 -Action precheck -OverlayRoot <extracted-pkg> -Target <deploy> [-Json] [-Force]
    Manage-Overlay.ps1 -Action apply     -OverlayRoot <extracted-pkg> -Target <deploy> [-Json] [-Force]
    Manage-Overlay.ps1 -Action rollback  -Target <deploy> [-Json] [-Force]
    Manage-Overlay.ps1 -Action audit     -Target <deploy> [-Json] [-Limit 50]

  输出纪律(-Json 模式):每个 action 向 pipeline 输出【恰好一个】JSON 对象(供 API 解析)。
  因此内部 helper 一律用赋值收集结果、不向 pipeline 散写;Get-ChildItem/New-Item 全 Out-Null;
  自增用 `$x = $x + 1`(赋值)而非 `$x++`(表达式会向 pipeline 吐旧值)。

  Precheck(写入前拒绝)失败类别:
    - path traversal:manifest 条目含 .. / 盘符 / 绝对路径(防 zip-slip 越界写)
    - checksum:payload 文件缺失或 sha256 != manifest(防篡改/缺文件包)
    - version:宿主 package.json version 必须【恰好等于】包的 minHostVersion(128g:覆盖包只打同版本补丁;跨版本用完整包)
    - idempotency:同版本已 apply 且无 -Force(防重复应用,明确拒绝语义)
#>
param(
  [Parameter(Position = 0)][ValidateSet('apply', 'rollback', 'list', 'verify', 'precheck', 'audit')][string]$Action = 'apply',
  [Parameter(Position = 1)][string]$Target = '',
  [string]$OverlayRoot = '',          # 覆盖 $PSCommandPath 所在目录(API 编排已解压 zip 时用)
  [switch]$Json,                       # 机器可读输出(JSON;API 消费)
  [switch]$Force,                      # 跳过 idempotency 拒绝(同版本重 apply)/ rollback 端口拒
  [int]$Limit = 50                     # audit 动作返回条数上限
)
$ErrorActionPreference = 'Stop'
$script:overlayRoot = if ($OverlayRoot) { (Resolve-Path $OverlayRoot).Path } else { Split-Path -Parent $PSCommandPath }
$script:payload = Join-Path $script:overlayRoot 'payload'
$script:manifestPath = Join-Path $script:payload 'update-manifest.json'

function Fail($m) { Write-Host "[overlay] ERROR: $m" -ForegroundColor Red; exit 1 }
function Info($m) { if (-not $Json) { Write-Host "[overlay] $m" } }
function Warn($m) { if (-not $Json) { Write-Warning $m } }

function Resolve-Target {
  param([string]$t)
  if (-not $t) {
    # Try the parent of the overlay folder, then CWD, if they look like a deployment.
    # v1.0-S9 exe 改名 Ruyi.exe;双名兼容(存量部署仍名 WinClaudeWorkbench.exe)。
    foreach ($cand in @((Split-Path -Parent $script:overlayRoot), (Get-Location).Path)) {
      if ($cand -and ((Test-Path (Join-Path $cand 'app\server.js')) -or (Test-Path (Join-Path $cand 'Ruyi.exe')) -or (Test-Path (Join-Path $cand 'WinClaudeWorkbench.exe')))) { return $cand }
    }
    Fail "Target folder not given and could not be auto-detected. Pass the deployed Ruyi-offline folder."
  }
  if (-not (Test-Path $t)) { Fail "Target not found: $t" }
  return (Resolve-Path $t).Path
}

function Assert-Deployment($t) {
  if (-not ((Test-Path (Join-Path $t 'app')) -or (Test-Path (Join-Path $t 'Ruyi.exe')) -or (Test-Path (Join-Path $t 'WinClaudeWorkbench.exe')) -or (Test-Path (Join-Path $t 'runtime\node\node.exe')))) {
    Fail "'$t' does not look like a Ruyi deployment (no app\, exe, or runtime\node)."
  }
}

function Port-Listening($port) {
  try { return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) } catch { return $false }
}

function Get-Manifest { if (-not (Test-Path $script:manifestPath)) { Fail "payload\update-manifest.json missing." }; return Get-Content -Raw -Encoding UTF8 -LiteralPath $script:manifestPath | ConvertFrom-Json }

# 宿主版本:部署根 package.json version(无则空 -> 版本预检放行,不阻塞)。
function Get-HostVersion($t) {
  $pkg = Join-Path $t 'package.json'
  if (Test-Path $pkg) {
    try { return [string]((Get-Content -Raw $pkg | ConvertFrom-Json).version) } catch {}
  }
  return $null
}

# 128g (user decision 2026-09-19): overlays are SAME-VERSION PATCHES ONLY. The manifest's minHostVersion is
# the version the overlay was built from (build-overlay.js writes package.json's version); the host must be
# exactly that version. Before 128g this was "current >= min" and unknown versions passed, so a newer host
# would silently take an older overlay's files (a partial downgrade), and a host without package.json was
# never checked. Cross-version upgrades use the full package (see APPLY-OVERLAY.md).
function Test-VersionCompat($min, $current) {
  if (-not $min -or -not $current) { return $false }
  return ([string]$min).Trim() -eq ([string]$current).Trim()
}

# 已应用标记(.overlay-applied.json):记的是【当前部署着的】覆盖包。apply 把上一份标记存进备份,rollback 原样放回;
# 备份里没有(此前没套过覆盖包 / 旧备份)就清掉,免得它还指着刚回滚掉的版本、把同版本重套当成「已应用」拒掉。
function Get-AppliedMarker($t) {
  $p = Join-Path $t '.overlay-applied.json'
  if (Test-Path $p) { try { return Get-Content -Raw $p | ConvertFrom-Json } catch {} }
  return $null
}

# 路径逃逸检测:任何含 .. / 盘符(X:) / 绝对路径(leading \ or /)的 manifest 条目都判越界。
function Test-PathTraversal($rel) {
  if ($rel -match '(^|[/\\])\.\.([/\\]|$)') { return $true }
  if ($rel -match '^[A-Za-z]:') { return $true }
  if ($rel -match '^[\\/]') { return $true }
  return $false
}

# 审计日志:append-only jsonl。每条 {seq,ts,action,version,result,target,fileCount,backup,error}
function Write-Audit($t, $entry) {
  $logPath = Join-Path $t '.overlay-audit.jsonl'
  $seq = 0
  if (Test-Path $logPath) {
    try { $seq = @(Get-Content $logPath -ErrorAction Stop | Where-Object { $_.Trim() }).Count } catch {}
  }
  $rec = [ordered]@{
    seq      = $seq
    ts       = (Get-Date).ToString('o')
    action   = [string]$entry.action
    version  = [string]$entry.version
    result   = [string]$entry.result
    target   = [string]$t
    fileCount= [int]$entry.fileCount
    backup   = [string]$entry.backup
    error    = [string]$entry.error
  }
  try { Add-Content -LiteralPath $logPath -Value ($rec | ConvertTo-Json -Compress) -Encoding UTF8 } catch {}
}

# 依赖无关的 SHA256(治 Get-FileHash 漂移):Get-FileHash 是 PS5.1 Microsoft.PowerShell.Utility 里靠
# PSModulePath 自动加载的【脚本定义】函数——在 PSModulePath 被污染的机器(如 pwsh7 模块路径混入 CI
# runner)上它会消失,而同一模块的编译型 cmdlet 仍正常,极难排查。.NET SHA256 是 BCL 内置、与
# PSModulePath/版本无关,所有 Windows PowerShell 5.1 / pwsh 都可用。签名与 Get-FileHash 语义一致。
function Stop-RestrictedUpdate {
  if ($Json) { Write-Host '{"ok":false,"restricted":true}'; exit 1 }
  Fail '这台电脑限制了更新操作，请改用完整安装包。 / This computer restricts updates. Please use the full installation package.'
}
function Get-Sha256Hex {
  param([string]$Path)
  if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
    try { return (Get-FileHash -LiteralPath $Path -Algorithm SHA256 -ErrorAction Stop).Hash.ToLower() }
    catch { Stop-RestrictedUpdate }
  }
  $stream = [System.IO.File]::OpenRead($Path)
  try {
    $algo = [System.Security.Cryptography.SHA256]::Create()
    try { return ([System.BitConverter]::ToString($algo.ComputeHash($stream))).Replace('-', '').ToLower() }
    finally { $algo.Dispose() }
  } finally { $stream.Dispose() }
}

# 静默 helper:返回 verify 结果对象(不向 pipeline 输出;供 Do-Verify action 与 Do-Apply 内部复用)。
function Get-VerifyResult($t) {
  if (-not (Test-Path $script:manifestPath)) { return @{ ok = $false; error = 'manifest missing'; version = $null; fileCount = 0; mismatches = @() } }
  $m = Get-Manifest
  $bad = @()
  foreach ($f in $m.files) {
    $dst = Join-Path $t $f.path
    if (-not (Test-Path $dst)) { $bad += "$($f.path) [missing]"; continue }
    $sha = Get-Sha256Hex $dst
    if ($sha -ne $f.sha256.ToLower()) { $bad += "$($f.path) [hash mismatch]" }
  }
  return @{ ok = ($bad.Count -eq 0); error = ''; version = [string]$m.version; fileCount = [int]$m.fileCount; mismatches = $bad }
}

# ── precheck 核心(4 检查:路径逃逸/完整性/版本/幂等;静默返回,不输出) ──────────────
# Invoke-Precheck(action,带预览+输出)与 Invoke-PrecheckInternal(Do-Apply 内联)共用,消除重复(对抗审查 BUG-3)。
function Get-PrecheckCore($t) {
  if (-not (Test-Path $script:manifestPath)) {
    return [ordered]@{ ok = $false; errors = @('payload\update-manifest.json missing'); warnings = @(); version = $null; minHostVersion = $null; hostVersion = $null; fileCount = 0 }
  }
  $m = Get-Manifest
  $errors = @(); $warnings = @()
  if ([string]$m.version -notmatch '^[0-9A-Za-z][0-9A-Za-z._+-]*$') { $errors += '版本号无效。 / Invalid version.' }
  # 1) 路径逃逸(逐条 manifest 条目;越界即整包拒,防 zip-slip 越界写)
  $traversal = @()
  foreach ($f in $m.files) { if (Test-PathTraversal $f.path) { $traversal += $f.path } }
  if ($traversal.Count) { $errors += "path traversal: $($traversal -join ', ')" }
  # 2) 完整性:payload 每文件存在 + sha256 == manifest(防篡改/缺文件)
  $missing = @(); $mismatched = @()
  foreach ($f in $m.files) {
    $src = Join-Path $script:payload $f.path
    if (-not (Test-Path $src)) { $missing += $f.path; continue }
    $sha = Get-Sha256Hex $src
    if ($sha -ne [string]$f.sha256.ToLower()) { $mismatched += $f.path }
  }
  if ($missing.Count) { $errors += "missing files: $($missing -join ', ')" }
  if ($mismatched.Count) { $errors += "checksum mismatch: $($mismatched -join ', ')" }
  # 3) Version gate (128g): the host must be exactly the version this overlay was built from.
  $hostVersion = Get-HostVersion $t
  $minHost = [string]$m.minHostVersion
  if (-not (Test-VersionCompat $minHost $hostVersion)) {
    $errors += "version incompatible: this overlay only patches host $minHost, current host is $(if ($hostVersion) { $hostVersion } else { 'unknown' }). Overlays are same-version patches; upgrade across versions with the full package."
  }
  # 4) 幂等:同版本已 apply 且无 -Force -> 警告(apply 时升格为拒;precheck 只提示)
  $applied = Get-AppliedMarker $t
  if ($applied -and [string]$applied.version -eq [string]$m.version -and -not $Force) {
    $warnings += "version $($m.version) already applied at $($applied.appliedAt); re-apply needs -Force"
  }
  return [ordered]@{
    ok = $errors.Count -eq 0; errors = $errors; warnings = $warnings
    version = [string]$m.version; minHostVersion = $minHost; hostVersion = $hostVersion; fileCount = [int]$m.fileCount
  }
}

# precheck 静默内部版(供 Do-Apply 内联;不输出,只返回 core)。
function Invoke-PrecheckInternal($t) {
  Assert-Deployment $t
  return Get-PrecheckCore $t
}

# ── precheck action:写入前全检 + 变更预览,返回结构化结果(供 -Json 机器消费 / 人读文本) ──
function Invoke-Precheck($t) {
  Assert-Deployment $t
  $core = Get-PrecheckCore $t
  # 变更预览(仅 manifest 在时算;core.fileCount=0 表示 manifest 缺)
  $preview = $null
  if ($core.fileCount -gt 0) {
    $m = Get-Manifest
    $newFiles = @(); $overwritten = @(); $unchanged = @()
    foreach ($f in $m.files) {
      $dst = Join-Path $t $f.path
      if (-not (Test-Path $dst)) { $newFiles += $f.path; continue }
      $dstSha = Get-Sha256Hex $dst
      if ($dstSha -eq [string]$f.sha256.ToLower()) { $unchanged += $f.path } else { $overwritten += $f.path }
    }
    $deleted = @()
    $curMani = Join-Path $t 'update-manifest.json'
    if (Test-Path $curMani) {
      try {
        $old = Get-Content -Raw -Encoding UTF8 -LiteralPath $curMani | ConvertFrom-Json
        $newPaths = @($m.files | ForEach-Object { $_.path })
        foreach ($of in $old.files) { if ($newPaths -notcontains $of.path) { $deleted += $of.path } }
      } catch {}
    }
    $preview = [ordered]@{ new = $newFiles; overwritten = $overwritten; unchanged = $unchanged; deleted = $deleted }
  }
  $result = [ordered]@{
    ok = $core.ok; errors = $core.errors; warnings = $core.warnings
    version = $core.version; minHostVersion = $core.minHostVersion; hostVersion = $core.hostVersion
    fileCount = $core.fileCount; preview = $preview
  }
  if ($Json) { $result | ConvertTo-Json -Depth 6 }
  else {
    foreach ($e in $result.errors) { Write-Host "[overlay] ERROR: $e" -ForegroundColor Red }
    foreach ($w in $result.warnings) { Write-Warning $w }
    if ($preview) { Info "Precheck v$($result.version): new=$($preview.new.Count) overwritten=$($preview.overwritten.Count) unchanged=$($preview.unchanged.Count) deleted=$($preview.deleted.Count) host=$($result.hostVersion) minHost=$($result.minHostVersion)" }
    if (-not $result.ok) { exit 1 }
  }
}

# 把 payload 文件写到目标。运行中的 RuyiDesktop.exe / 已加载的 WebView2Loader.dll 不能被覆盖(共享冲突),但 NTFS 允许
# 把正在用的映像【改名】:失败且目标是 .exe/.dll 时,先把旧文件改名挪开(<name>.old-<时间戳>),再把新文件放回原名;
# 桌面壳下次启动才会载入新文件。仍写不进去就把原错误抛出去(行为同修前:这次 apply 记为 failed,可回滚)。
# 返回 $true = 走了「改名挪开」(调用方据此提示重启桌面壳)。
function Copy-OverlayFile($src, $dst, $stamp) {
  try {
    Copy-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop
    return $false
  } catch {
    $original = $_
    if (($dst -match '\.(exe|dll)$') -and (Test-Path -LiteralPath $dst -PathType Leaf)) {
      $aside = "$dst.old-$stamp"
      try {
        Move-Item -LiteralPath $dst -Destination $aside -Force -ErrorAction Stop
        Copy-Item -LiteralPath $src -Destination $dst -Force -ErrorAction Stop
        return $true
      } catch {
        if ((Test-Path -LiteralPath $aside -PathType Leaf) -and -not (Test-Path -LiteralPath $dst -PathType Leaf)) {
          try { Move-Item -LiteralPath $aside -Destination $dst -Force -ErrorAction Stop } catch {}
        }
      }
    }
    throw $original
  }
}

# 清掉以往 apply 留下的 *.old-* 旁路文件(那时还被占用,现在多半已释放);仍被占用的留着,下次再清。
function Remove-OverlayAsideFiles($t) {
  foreach ($name in @('RuyiDesktop.exe', 'WebView2Loader.dll')) {
    Get-ChildItem -LiteralPath $t -Filter "$name.old-*" -File -ErrorAction SilentlyContinue |
      ForEach-Object { try { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop } catch {} }
  }
}

# 被中途杀掉的 apply(超时 / 关窗)会留下半份 .overlay-pending-<时间>。锁在自己手里时没有别人在写它:先清掉,
# 免得它留在程序文件夹顶层,让这个旧版本整份进不了回收站(13u migrationForeignInPackage)。
function Remove-StalePending($t) {
  Get-ChildItem -LiteralPath $t -Directory -Force -Filter '.overlay-pending-*' -ErrorAction SilentlyContinue |
    ForEach-Object { try { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction Stop } catch {} }
}

# Inspect program bytes only. Never load a candidate module or inspect the user's data/home.
# A fixed, isolated Node auditor parses syntax and removes JS literals/comments before matching
# privacy candidates. A candidate's complete server hash must match the installed server;
# names alone never establish data compatibility, and no candidate module executes.
function Get-ServerPrivacyCapability($t, $file) {
  $node = Join-Path $t 'runtime\node\node.exe'
  if (-not (Test-Path -LiteralPath $node -PathType Leaf)) { return 'unknown' }
  if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return 'unknown' }
  $audit = @'
const fs = require('node:fs'), vm = require('node:vm'), crypto = require('node:crypto');
try {
  const file = process.argv[2], stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1024 || stat.size > 64 * 1024 * 1024) throw Error();
  const bytes = fs.readFileSync(file), source = bytes.toString('utf8');
  new vm.Script(source); // Compile only: no candidate code executes.
  const preceders = new Set('(,=:[!&|?{};+-*%<>~^');
  function skip(i, previous, depth = 0) {
    if (depth > 128) throw Error();
    const c = source[i], n = source[i + 1];
    if (c === '/' && n === '/') { const e = source.indexOf('\n', i); return e < 0 ? source.length : e; }
    if (c === '/' && n === '*') { const e = source.indexOf('*/', i + 2); if (e < 0) throw Error(); return e + 2; }
    if (c === "'" || c === '"') {
      for (let j = i + 1; j < source.length; j++) { if (source[j] === '\\') j++; else if (source[j] === c) return j + 1; }
      throw Error();
    }
    if (c === '`') {
      for (let j = i + 1; j < source.length; j++) {
        if (source[j] === '\\') j++;
        else if (source[j] === '`') return j + 1;
        else if (source[j] === '$' && source[j + 1] === '{') {
          let braces = 1, prev = '{'; j += 2;
          for (; j < source.length && braces; j++) {
            if (/\s/.test(source[j])) continue;
            const end = skip(j, prev, depth + 1);
            if (end >= 0) { prev = 'x'; j = end - 1; continue; }
            if (source[j] === '{') braces++; else if (source[j] === '}') braces--;
            prev = source[j];
          }
          if (braces) throw Error(); j--;
        }
      }
      throw Error();
    }
    if (c === '/' && (!previous || preceders.has(previous) || /(?:^|[^\w$])(?:return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/.test(source.slice(Math.max(0, i - 16), i).trimEnd()))) {
      let inClass = false;
      for (let j = i + 1; j < source.length; j++) {
        if (source[j] === '\\') j++;
        else if (source[j] === '\n') return -1;
        else if (source[j] === '[') inClass = true;
        else if (source[j] === ']') inClass = false;
        else if (source[j] === '/' && !inClass) { let end = j + 1; while (/[a-z]/i.test(source[end] || '')) end++; return end; }
      }
    }
    return -1;
  }
  const parts = []; let from = 0, previous = '';
  for (let i = 0; i < source.length; i++) {
    if (/\s/.test(source[i])) continue;
    const end = skip(i, previous);
    if (end >= 0) { parts.push(source.slice(from, i), '\n'); if (!(source[i] === '/' && ['/', '*'].includes(source[i + 1]))) previous = 'x'; i = end - 1; from = end; }
    else previous = source[i];
  }
  parts.push(source.slice(from)); const code = parts.join('');
  const base = /^function defaultConfig\s*\(/m.test(code) && /^async function readConfig\s*\(/m.test(code) && /^async function main\s*\(/m.test(code) && /^module\.exports\s*=\s*\{/m.test(code);
  const signatures = [
    /^const PrivacyCore\s*=\s*\(\(cryptoApi,\s*ruleCatalog\)\s*=>\s*\{/m,
    /^const CredentialVault\s*=\s*\(\(cryptoApi\)\s*=>\s*\{/m,
    /^const PrivacyGateway\s*=\s*\(\(cryptoApi,\s*fileApi,\s*pathApi,\s*AsyncLocalStorage,\s*core,\s*UrlApi\)\s*=>\s*\{/m,
    /^Object\.assign\(PrivacyCore\.configHooks,\s*CredentialVault\.create\(\{/m,
    /^PrivacyCore\.configHooks\.configurePrivacy\s*=\s*PrivacyGateway\.configure\s*;/m,
  ].map(pattern => pattern.test(code));
  // Deliberately conservative: source-name matches only identify a privacy candidate.
  // Only identical complete server bytes can establish compatibility with the installed reader.
  // Hashing the whole program also covers config code and host bindings outside the namespaces.
  process.stdout.write(base && signatures.every(Boolean) ? 'privacy-v1:' + crypto.createHash('sha256').update(bytes).digest('hex') : base && signatures.every(value => !value) ? 'legacy' : 'unknown');
} catch { process.stdout.write('unknown'); }
'@
  $process = $null
  try {
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = $node
    $start.Arguments = '- "' + $file + '"'
    $start.UseShellExecute = $false; $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true; $start.RedirectStandardOutput = $true; $start.RedirectStandardError = $true
    $start.EnvironmentVariables.Clear()
    foreach ($name in @('SystemRoot', 'WINDIR', 'TEMP', 'TMP')) { if ([Environment]::GetEnvironmentVariable($name)) { $start.EnvironmentVariables[$name] = [Environment]::GetEnvironmentVariable($name) } }
    $process = New-Object System.Diagnostics.Process
    $process.StartInfo = $start
    $null = $process.Start()
    $output = $process.StandardOutput.ReadToEndAsync(); $errors = $process.StandardError.ReadToEndAsync()
    $process.StandardInput.Write($audit); $process.StandardInput.Close()
    if (-not $process.WaitForExit(10000)) { $process.Kill(); return 'unknown' }
    $result = $output.GetAwaiter().GetResult().Trim()
    $null = $errors.GetAwaiter().GetResult()
    if ($process.ExitCode -eq 0 -and ($result -eq 'legacy' -or $result -match '^privacy-v1:[a-f0-9]{64}$')) { return $result }
  } catch { } finally { if ($process) { $process.Dispose() } }
  return 'unknown'
}

function Test-RollbackDataCompatible($t, $backup) {
  $savedServer = Join-Path $backup 'app\server.js'
  $touchesServer = Test-Path -LiteralPath $savedServer
  foreach ($bookkeeping in @((Join-Path $backup '.overlay-added.json'), (Join-Path $t 'update-manifest.json'))) {
    if (-not (Test-Path -LiteralPath $bookkeeping)) { continue }
    try {
      $value = Get-Content -Raw -Encoding UTF8 -LiteralPath $bookkeeping | ConvertFrom-Json
      $paths = if ($bookkeeping.EndsWith('.overlay-added.json')) { @($value) } else { @($value.files | ForEach-Object { $_.path }) }
      if (@($paths | Where-Object { ([string]$_).Replace('\', '/') -ieq 'app/server.js' }).Count) { $touchesServer = $true }
    } catch { return $false }
  }
  if (-not $touchesServer) { return $true } # Frontend-only patch: the current server stays installed.
  $current = Get-ServerPrivacyCapability $t (Join-Path $t 'app\server.js')
  $saved = Get-ServerPrivacyCapability $t $savedServer
  if ($current -eq 'unknown' -or $saved -eq 'unknown') { return $false }
  return $current -eq 'legacy' -or $current -eq $saved
}

function Do-Apply($t) {
  Assert-Deployment $t
  # EC-B:apply 前先跑 precheck 全检(路径逃逸/完整性/版本/幂等);失败不覆盖程序文件。
  $check = Invoke-PrecheckInternal $t
  $applyResult = $null
  if (-not $check.ok) {
    $msg = ($check.errors -join '; ')
    Write-Audit $t @{ action='apply'; version=$check.version; result='rejected'; fileCount=$check.fileCount; backup=''; error=$msg }
    $applyResult = [ordered]@{ ok = $false; rejected = $true; errors = $check.errors; warnings = $check.warnings; version = $check.version }
  } elseif ($check.warnings.Count -and -not $Force) {
    # 幂等:同版本已 apply 且无 -Force -> 明确拒绝(precheck 只警告,apply 升格拒)
    $idemMsg = ($check.warnings -join '; ')
    Write-Audit $t @{ action='apply'; version=$check.version; result='idempotent_rejected'; fileCount=$check.fileCount; backup=''; error=$idemMsg }
    $applyResult = [ordered]@{ ok = $false; idempotent = $true; warnings = $check.warnings; version = $check.version }
  } else {
    $m = Get-Manifest
    Info "Applying overlay v$($m.version) ($($m.fileCount) files) -> $t"
    if ((Port-Listening 8765) -or (Port-Listening 8799)) { Warn "A workbench server may be running. Close it before restarting so the new server.js loads." }
    $ts = Get-Date -Format 'yyyyMMdd-HHmmssfff'
    $backup = Join-Path $t ".overlay-pending-$ts"
    $complete = $null
    try {
      New-Item -ItemType Directory -Path $backup | Out-Null
      # 1) Back up any existing counterpart of each payload file; remember the ones this apply ADDS
      #    (128g: rollback deletes exactly those - before 128g they were left behind).
      $added = @()
      foreach ($f in $m.files) {
        $dst = Join-Path $t $f.path
        if (Test-Path $dst) {
          $bdst = Join-Path $backup $f.path
          New-Item -ItemType Directory -Force -Path (Split-Path -Parent $bdst) | Out-Null
          Copy-Item -LiteralPath $dst -Destination $bdst -Force
        } else {
          $added += [string]$f.path
        }
      }
      ConvertTo-Json -InputObject @($added) | Set-Content -LiteralPath (Join-Path $backup '.overlay-added.json') -Encoding UTF8
      $curMani = Join-Path $t 'update-manifest.json'
      if (Test-Path $curMani) { Copy-Item $curMani (Join-Path $backup 'update-manifest.json') -Force }
      # 上一份「已应用」标记一并备份:rollback 的通用还原会把它放回原处(见 Get-AppliedMarker 上方的说明)。
      $curMarker = Join-Path $t '.overlay-applied.json'
      if (Test-Path -LiteralPath $curMarker) { Copy-Item -LiteralPath $curMarker -Destination (Join-Path $backup '.overlay-applied.json') -Force }
      # Only a complete backup can become the target of rollback, even after an interrupted copy.
      $ready = Join-Path $t '.overlay-backups'
      New-Item -ItemType Directory -Force -Path $ready | Out-Null
      $complete = Join-Path $ready "$($m.version)-$ts"
      [IO.Directory]::Move($backup, $complete)
      $backup = $complete
      Info "Backed up existing files -> $backup"
      # 2) Copy payload over the target. A running desktop shell holds RuyiDesktop.exe / WebView2Loader.dll open:
      #    those are moved aside and replaced (Copy-OverlayFile), and take effect when the shell is restarted.
      if (Test-Path -LiteralPath $curMarker) { Remove-Item -LiteralPath $curMarker -Force }
      Remove-OverlayAsideFiles $t
      $replacedInUse = @()
      foreach ($f in $m.files) {
        $src = Join-Path $script:payload $f.path
        $dst = Join-Path $t $f.path
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
        if (Copy-OverlayFile $src $dst $ts) { $replacedInUse += [string]$f.path }
      }
      # post-apply verify(静默取结果,不向 pipeline 散写)。对抗审查 BUG-2:verify 结果决定顶层 ok/审计 result,
      # 不再硬编码 ok -- copy 成功但写入损坏(磁盘位翻转/杀毒改写)时 verify 抓得到,审计如实记 verify_failed。
      $vr = Get-VerifyResult $t
      $applyOk = [bool]$vr.ok
      if ($applyOk) {
        Copy-Item -LiteralPath $script:manifestPath -Destination $curMani -Force
        # 3) Marker + prune old backups (keep newest 5).
        @{ version = $m.version; overlay = $m.overlay; appliedAt = (Get-Date).ToString('o'); backup = $backup } |
          ConvertTo-Json | Set-Content -LiteralPath (Join-Path $t '.overlay-applied.json') -Encoding UTF8
        $backups = @(Get-ChildItem (Join-Path $t '.overlay-backups') -Directory -ErrorAction SilentlyContinue | Sort-Object CreationTime -Descending)
        if ($backups.Count -gt 5) { $backups | Select-Object -Skip 5 | Remove-Item -Recurse -Force }
      }
      $resultLabel = if ($applyOk) { 'ok' } else { 'verify_failed' }
      Write-Audit $t @{ action='apply'; version=$m.version; result=$resultLabel; fileCount=$m.fileCount; backup=$backup; error=$(if ($applyOk) { '' } else { ($vr.mismatches -join ', ') }) }
      $applyResult = [ordered]@{ ok = $applyOk; version = $m.version; backup = $backup; fileCount = $m.fileCount; restartNeeded = $true; replacedInUse = @($replacedInUse); verify = $vr }
      if (-not $Json) {
        if ($replacedInUse.Count) { Info "In use while applying, replaced by renaming the running file aside (new version loads when the desktop shell restarts): $($replacedInUse -join ', ')" }
        if ($applyOk) { Info "DONE. Restart with Start-Workbench.cmd, then check /health and the 体检 (Doctor) tab." }
        else { Warn "VERIFY FAILED after apply: $($vr.mismatches.Count) mismatch(es). Backup at $backup. Consider rollback." }
      }
    } catch {
      $err = [string]($_.Exception.Message)
      # A backup that never became whole is no backup: take it away again, so nothing of ours stays at the top of the folder.
      if ($backup -ne $complete) {
        Remove-Item -LiteralPath (Join-Path $t ".overlay-pending-$ts") -Recurse -Force -ErrorAction SilentlyContinue
        $backup = ''
      }
      Write-Audit $t @{ action='apply'; version=$m.version; result='failed'; fileCount=$m.fileCount; backup=$backup; error=$err }
      $applyResult = [ordered]@{ ok = $false; failed = $true; error = $err; backup = $backup }
      if (-not $Json) { Fail "apply failed: $err $(if ($backup) { "(backup at $backup)" })" }
    }
  }
  if ($Json) {
    $applyResult | ConvertTo-Json -Depth 6
    if ($applyResult.failed -or ($applyResult.verify -and -not $applyResult.ok)) { exit 1 }
  }
  else {
    if ($applyResult.ok -eq $false) {
      if ($applyResult.rejected) { Fail "precheck rejected: $(($applyResult.errors) -join '; ')" }
      elseif ($applyResult.idempotent) { Fail "idempotent: $(($applyResult.warnings) -join '; ') (use -Force to reapply)" }
      elseif ($applyResult.verify) { Fail "verify failed: $(($applyResult.verify.mismatches) -join '; ')" }
      elseif ($applyResult.failed) { Fail "apply failed: $($applyResult.error)" }
    }
  }
}

function Do-Rollback($t) {
  Assert-Deployment $t
  $rbResult = $null
  # EC-B:rollback 默认拒(服务在跑别覆盖);-Force 跳过(API 路径自动带 -Force,因 API 本就跑在服务内,
  # 文件覆写后需 restart 才加载恢复的旧文件 -- 与 apply 同语义)。CLI 默认保留安全拒(向后兼容)。
  $portUp = (Port-Listening 8765) -or (Port-Listening 8799)
  if ($portUp -and -not $Force) {
    $rbResult = [ordered]@{ ok = $false; error = 'A workbench server is running. Stop it before rolling back, or use -Force.' }
    if (-not $Json) { Fail $rbResult.error }
  } else {
    if ($portUp) { Warn "A workbench server may be running; rolling back files anyway (-Force). Restart after to load restored files." }
    $root = Join-Path $t '.overlay-backups'
    if (-not (Test-Path $root)) {
      Write-Audit $t @{ action='rollback'; version=''; result='no_backups'; fileCount=0; backup=''; error='no .overlay-backups' }
      $rbResult = [ordered]@{ ok = $false; error = "No backups found under $root" }
      if (-not $Json) { Fail $rbResult.error }
    } else {
      $latest = Get-ChildItem $root -Directory | Sort-Object CreationTime -Descending | Select-Object -First 1
      if (-not $latest) {
        Write-Audit $t @{ action='rollback'; version=''; result='no_backups'; fileCount=0; backup=''; error='empty backups dir' }
        $rbResult = [ordered]@{ ok = $false; error = "No backups found." }
        if (-not $Json) { Fail $rbResult.error }
      } else {
        if (-not (Test-RollbackDataCompatible $t $latest.FullName)) {
          $message = 'Rollback refused: cannot verify storage compatibility for a different privacy server implementation or an incomplete fingerprint. Automatic program-only rollback requires identical server bytes, even when the privacy switch is off; -Force cannot bypass this boundary. To use a different release, stop Ruyi and restore the complete pre-upgrade data backup with that release; a credential recovery package does not restore conversation history.'
          Write-Audit $t @{ action='rollback'; version=$latest.Name; result='storage_compatibility_rejected'; fileCount=0; backup=$latest.FullName; error=$message }
          $rbResult = [ordered]@{ ok = $false; rejected = $true; code = 'overlay.rollback_storage_compatibility_unverified'; error = $message }
          if ($Json) { $rbResult | ConvertTo-Json -Depth 5; return }
          Fail $message
        }
        Info "Restoring backup $($latest.Name) -> $t"
        $restored = 0; $removed = 0; $failed = @(); $addedPaths = @()
        $marker = Join-Path $t '.overlay-applied.json'
        $previous = Join-Path $latest.FullName '.overlay-applied.json'
        $addedList = Join-Path $latest.FullName '.overlay-added.json'
        # 顺序:在需要的东西全能打开之前,不删任何文件、不动标记。中途哪一个失败就点它的名;标记仍照实说装着哪一版;
        # 再回滚一次从停下的地方接着做(备份和新增清单都没动过)。
        try {
          foreach ($file in @(Get-ChildItem -LiteralPath $latest.FullName -Recurse -File)) {
            $rel = $file.FullName.Substring($latest.FullName.Length).TrimStart('\')
            if ($rel -in @('.overlay-added.json', '.overlay-applied.json')) { continue }
            try { $null = [IO.File]::OpenRead($file.FullName).Dispose() } catch { $failed += "$rel [cannot be opened]: $([string]($_.Exception.Message))" }
          }
        } catch { $failed += "$($latest.Name) [backup cannot be listed]: $([string]($_.Exception.Message))" }
        $addedRaw = ''
        if (Test-Path -LiteralPath $previous) { try { $null = Get-Content -Raw -LiteralPath $previous } catch { $failed += ".overlay-applied.json [cannot be opened]: $([string]($_.Exception.Message))" } }
        if (Test-Path -LiteralPath $addedList) { try { $addedRaw = [string](Get-Content -Raw -LiteralPath $addedList) } catch { $failed += ".overlay-added.json [cannot be opened]: $([string]($_.Exception.Message))" } }
        if ($addedRaw.Trim()) { try { $addedPaths = @($addedRaw | ConvertFrom-Json) } catch { $failed += ".overlay-added.json [cannot be opened]: $([string]($_.Exception.Message))" } }
        if (-not $failed.Count) {
          Get-ChildItem -LiteralPath $latest.FullName -Recurse -File | ForEach-Object {
            $rel = $_.FullName.Substring($latest.FullName.Length).TrimStart('\')
            if ($rel -in @('.overlay-added.json', '.overlay-applied.json')) { return }
            $dst = Join-Path $t $rel
            try {
              New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
              # 对抗审查 BUG-1:$restored++ 是表达式,会向 pipeline 吐旧值(0,1,2...)破坏 -Json 单对象输出。
              # 改赋值式(无 pipeline 输出)。
              $null = Copy-OverlayFile $_.FullName $dst (Get-Date -Format 'yyyyMMdd-HHmmss')
              $restored = $restored + 1
            } catch { $failed += "$rel [cannot be restored]: $([string]($_.Exception.Message))" }
          }
          # 128g: delete the files this apply ADDED (recorded at apply time). Backups made before 128g have no
          # list; for those the added files stay, as before. Every listed path passes the same traversal check
          # as the manifest, so a tampered list cannot reach outside the deployment.
          foreach ($ap in $addedPaths) {
            $apPath = [string]$ap
            if (-not $apPath -or (Test-PathTraversal $apPath)) { continue }
            $apDst = Join-Path $t $apPath
            if (Test-Path -LiteralPath $apDst -PathType Leaf) {
              try { Remove-Item -LiteralPath $apDst -Force -ErrorAction Stop; $removed = $removed + 1 }
              catch { $failed += "$apPath [cannot be deleted]: $([string]($_.Exception.Message))" }
            }
          }
        }
        if (-not $failed.Count) {
          if (-not (Test-Path (Join-Path $latest.FullName 'update-manifest.json'))) {
            Remove-Item -LiteralPath (Join-Path $t 'update-manifest.json') -Force -ErrorAction SilentlyContinue
          }
          try {
            if (-not (Test-Path -LiteralPath $previous)) {
              if (Test-Path -LiteralPath $marker) { Remove-Item -LiteralPath $marker -Force -ErrorAction Stop }
            } else { Copy-Item -LiteralPath $previous -Destination $marker -Force -ErrorAction Stop }
          } catch { $failed += ".overlay-applied.json [cannot be written]: $([string]($_.Exception.Message))" }
        }
        if ($failed.Count) {
          $errText = $failed -join '; '
          Write-Audit $t @{ action='rollback'; version=$latest.Name; result='failed'; fileCount=$restored; backup=$latest.FullName; error=$errText }
          $rbResult = [ordered]@{ ok = $false; failed = $true; error = "Rollback did not finish; the applied marker stays as it was. Close the named file, then run Rollback again: $errText"; restored = $restored; removed = $removed; backup = $latest.Name }
          if (-not $Json) { Fail "rollback did not finish: $errText" }
        } else {
          Write-Audit $t @{ action='rollback'; version=$latest.Name; result='ok'; fileCount=$restored; backup=$latest.FullName; error='' }
          $rbResult = [ordered]@{ ok = $true; restored = $restored; removed = $removed; backup = $latest.Name }
          if (-not $Json) { Info "Rollback complete ($restored files restored, $removed added files removed)." }
        }
      }
    }
  }
  if ($Json) {
    $rbResult | ConvertTo-Json -Depth 5
    if (-not $rbResult.ok) { exit 1 }
  }
}

function Do-List($t) {
  $root = Join-Path $t '.overlay-backups'
  $items = @()
  if (Test-Path $root) {
    $items = @(Get-ChildItem $root -Directory | Sort-Object Name -Descending | ForEach-Object {
      $n = (Get-ChildItem $_.FullName -Recurse -File | Measure-Object).Count
      [ordered]@{ name = $_.Name; fileCount = $n; createdAt = $_.CreationTime.ToString('o') }
    })
  }
  if ($Json) { [ordered]@{ ok = $true; backups = $items } | ConvertTo-Json -Depth 4 }
  else {
    if (-not $items.Count) { Info "No backups." }
    else { foreach ($i in $items) { Info "$($i.name)  ($($i.fileCount) files)" } }
  }
}

function Do-Verify($t) {
  $vr = Get-VerifyResult $t
  if ($Json) { $vr | ConvertTo-Json -Depth 4 }
  else {
    if ($vr.ok) { Info "VERIFY OK: all $($vr.fileCount) files match v$($vr.version)." }
    else { Write-Warning "VERIFY: $($vr.mismatches.Count) mismatch(es):`n  $([string]::Join("`n  ", $vr.mismatches))" }
  }
}

function Do-Audit($t) {
  $logPath = Join-Path $t '.overlay-audit.jsonl'
  $entries = @()
  if (Test-Path $logPath) {
    try {
      $all = @(Get-Content $logPath -ErrorAction Stop | Where-Object { $_.Trim() })
      $tail = $all | Select-Object -Last $Limit
      foreach ($line in $tail) { try { $entries += ($line | ConvertFrom-Json) } catch {} }
    } catch {}
  }
  if ($Json) { [ordered]@{ ok = $true; count = $entries.Count; entries = $entries } | ConvertTo-Json -Depth 5 }
  else {
    if (-not $entries.Count) { Info "No audit entries." }
    else { foreach ($e in $entries) { Info "#$($e.seq) $($e.ts) $($e.action) v$($e.version) -> $($e.result)$(if($e.error){' ('+$e.error+')'})" } }
  }
}

if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
  $env:PSModulePath = Join-Path $PSHOME 'Modules'
  if ($Action -in @('apply','rollback') -or ($Action -in @('precheck', 'verify') -and -not (Get-Command Get-FileHash -ErrorAction SilentlyContinue))) { Stop-RestrictedUpdate }
}
$t = Resolve-Target $Target
if ($Action -in @('apply','rollback')) {
  Assert-Deployment $t
  # The OS releases this handle on exit, including a timeout or a crash.
  try { $lock = [IO.File]::Open((Join-Path $t '.overlay.lock'), 'OpenOrCreate', 'Write', 'None') }
  catch [IO.IOException] {
    if ($Json) { Write-Host '{"ok":false,"locked":true}'; exit 1 }
    Fail '无法锁定程序文件夹。请稍后重试。 / Cannot lock the program folder. Try again later.'
  }
  try {
    Remove-StalePending $t
    if ($Action -eq 'apply') { Do-Apply $t } else { Do-Rollback $t }
  } finally {
    $lock.Dispose()
    # A run that ended leaves nothing of its own at the top: the folder can still become an old version and go to the recycle bin.
    Remove-Item -LiteralPath (Join-Path $t '.overlay.lock') -Force -ErrorAction SilentlyContinue
  }
  return
}
switch ($Action) {
  'precheck' { Invoke-Precheck $t }
  'list'     { Do-List $t }
  'verify'   { Do-Verify $t }
  'audit'    { Do-Audit $t }
}
