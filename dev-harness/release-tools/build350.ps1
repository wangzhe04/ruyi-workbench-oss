# MUST BE TRUE BEFORE IT RUNS (nothing here is checked for you unless the script says so):
#  - C:\ry\pack\wb350 is checked out, detached, at the frozen product commit P of 3.5.0 (this script refuses another version and a changed tree).
#  - C:\ry\pack\gemma-profile and pkg-cache are there; C:\ry\rel\inputs\acc and \media are there (Full). REL_ROOT=C:\ry\rel.
#  - the first node on PATH is the one that goes into the package: C:\ry\publish-src\runtime\node (24.14.0). build-both350.sh sees to both.
#  - slim first, then full, never at the same time; 8 GB free on C:; no other heavy work.
# Builds one workbench package of 3.5.0. Offline. Usage: powershell -NoProfile -ExecutionPolicy Bypass -File build350.ps1 -Variant slim|full [-CheckOnly]
# New since 3.3: Ruyi.exe is made by tools\build-ruyi-exe.cjs from a copy of the Node program with the icon of Ruyi. It writes into TEMP and needs PowerShell.
param([Parameter(Mandatory)][ValidateSet('slim','full')][string]$Variant, [switch]$CheckOnly, [string]$Base = $(if ($env:REL_ROOT) { $env:REL_ROOT } else { 'C:\ry\rel' }), [string]$Own = $(if ($env:RY_ROOT) { "$env:RY_ROOT\pack" } else { 'C:\ry\pack' }))
$ErrorActionPreference = 'Stop'
$tree = Join-Path $Own 'wb350'; $wb = Join-Path $tree 'ruyi-workbench'
$tmp = Join-Path $Own "tmp350-$Variant"
New-Item -ItemType Directory -Force $tmp | Out-Null
$env:TEMP = $tmp; $env:TMP = $tmp
# Git Bash puts its GNU tar first on PATH. The packager needs the Windows bsdtar, which can write ZIP.
$env:PATH = "$env:WINDIR\System32;$env:WINDIR;$env:WINDIR\System32\WindowsPowerShell\v1.0;$env:PATH"
if ((Get-Command tar.exe | Select-Object -First 1).Source -ine "$env:WINDIR\System32\tar.exe") { throw 'Windows tar.exe must come first on PATH' }
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PKG_CACHE_PATH = Join-Path $Own 'pkg-cache'
$env:npm_config_offline = 'true'
if ((Get-PSDrive C).Free -lt 8GB) { throw 'Less than 8 GB free on C:' }
$version = (Get-Content -Raw -Encoding utf8 (Join-Path $wb 'package.json') | ConvertFrom-Json).version
if ($version -ne '3.5.0' -and -not $env:RY_TRIAL) { throw "wb350 holds version $version" }
if (& git -C $tree status --porcelain) { throw 'wb350 has changed files' }
if (-not (Test-Path (Join-Path $wb 'node_modules\.bin\pkg.cmd'))) { throw 'node_modules with pkg is missing in wb350: copy it from C:\ry\pack\wb\ruyi-workbench' }
$node = (& node --version); if ($node -ne 'v24.14.0') { throw "the first node on PATH is $node, the package has carried v24.14.0" }
$opts = @{ Variant = $Variant; Gemma2Profile = (Join-Path $Own 'gemma-profile') }
if (-not (Test-Path (Join-Path $Own 'gemma-profile\asset-lock.json'))) { throw 'gemma-profile is missing' }
if ($Variant -eq 'full') {
  $opts.IncludeAcc = $true
  # Payload only (python_embed, offline_packages, playwright_browsers, installer inputs, manifest), taken from a published
  # full package. A whole staged ACC folder must not be used here: its old source copies win.
  $opts.AccOfflineSource = Join-Path $Base 'inputs\acc'
  $opts.MediaSourcesRoot = Join-Path $Base 'inputs\media'
  foreach ($d in $opts.AccOfflineSource, $opts.MediaSourcesRoot) { if (-not (Test-Path $d)) { throw "$d is missing" } }
}
if ($CheckOnly) { 'READY {0} {1} from {2}, node {3}' -f $Variant, $version, (& git -C $tree rev-parse --short HEAD), $node; exit 0 }
$watch = [Diagnostics.Stopwatch]::StartNew()
& (Join-Path $wb 'tools\package-offline.ps1') @opts
$zip = Join-Path $wb "dist\Ruyi-$Variant.zip"
if (!(Test-Path -LiteralPath $zip)) { throw 'No ZIP was written' }
$sha = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::OpenRead($zip))).Replace('-', '').ToLowerInvariant()
& node (Join-Path $PSScriptRoot 'check-package-sources.js') $tree (Join-Path $wb "dist\Ruyi-$Variant")
if ($LASTEXITCODE -ne 0) { throw 'The package does not hold the current sources' }
'DONE {0} {1} bytes sha256 {2} in {3:n0} s' -f $zip, (Get-Item -LiteralPath $zip).Length, $sha, $watch.Elapsed.TotalSeconds
