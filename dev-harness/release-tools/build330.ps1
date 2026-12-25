# MUST BE TRUE BEFORE IT RUNS (nothing here is checked for you unless the script says so):
#  - C:\ry\pack\wb is checked out, detached, at the frozen product commit P of 3.3.0; 'git status --porcelain' prints nothing.
#  - C:\ry\pack\gemma-profile and pkg-cache are there; C:\rel-1222\inputs\acc and \media are there (Full).
#  - slim first, then full, never at the same time; 8 GB free on C:; no other heavy work.
#  - the 3.2.1 ZIPs in wb\ruyi-workbench\dist are overwritten (the published copies stay in C:\ry\publish321).
# Builds one workbench package for 3.3.0 from the export in C:\ry\pack\wb. Offline. Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File build330.ps1 -Variant slim|full
param([Parameter(Mandatory)][ValidateSet('slim','full')][string]$Variant, [string]$Base = $(if ($env:REL_ROOT) { $env:REL_ROOT } else { 'C:\rel-1222' }), [string]$Own = $(if ($env:RY_ROOT) { "$env:RY_ROOT\pack" } else { 'C:\ry\pack' }))
$ErrorActionPreference = 'Stop'
$wb = Join-Path $Own 'wb\ruyi-workbench'
$tmp = Join-Path $Own "tmp33-$Variant"
New-Item -ItemType Directory -Force $tmp | Out-Null
$env:TEMP = $tmp; $env:TMP = $tmp
# Git Bash puts its GNU tar first on PATH. The packager needs the Windows bsdtar, which can write ZIP.
$env:PATH = "$env:WINDIR\System32;$env:WINDIR;$env:WINDIR\System32\WindowsPowerShell\v1.0;$env:PATH"
if ((Get-Command tar.exe | Select-Object -First 1).Source -ine "$env:WINDIR\System32\tar.exe") { throw 'Windows tar.exe must come first on PATH' }
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PKG_CACHE_PATH = Join-Path $Own 'pkg-cache'
$env:npm_config_offline = 'true'
if ((Get-PSDrive C).Free -lt 8GB) { throw 'Less than 8 GB free on C:' }
$opts = @{ Variant = $Variant; Gemma2Profile = (Join-Path $Own 'gemma-profile') }
if ($Variant -eq 'full') {
  $opts.IncludeAcc = $true
  # Payload only (python_embed, offline_packages, playwright_browsers, installer inputs, manifest), taken from the
  # published v3.1.0-rc.12 full ZIP. A whole staged ACC folder must not be used here: its old source copies win.
  $opts.AccOfflineSource = Join-Path $Base 'inputs\acc'
  $opts.MediaSourcesRoot = Join-Path $Base 'inputs\media'
}
$watch = [Diagnostics.Stopwatch]::StartNew()
& (Join-Path $wb 'tools\package-offline.ps1') @opts
$zip = Join-Path $wb "dist\Ruyi-$Variant.zip"
if (!(Test-Path -LiteralPath $zip)) { throw 'No ZIP was written' }
$sha = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::OpenRead($zip))).Replace('-', '').ToLowerInvariant()
& node (Join-Path $PSScriptRoot 'check-package-sources.js') (Join-Path $wb '..') (Join-Path $wb "dist\Ruyi-$Variant")
if ($LASTEXITCODE -ne 0) { throw 'The package does not hold the current sources' }
'DONE {0} {1} bytes sha256 {2} in {3:n0} s' -f $zip, (Get-Item -LiteralPath $zip).Length, $sha, $watch.Elapsed.TotalSeconds
