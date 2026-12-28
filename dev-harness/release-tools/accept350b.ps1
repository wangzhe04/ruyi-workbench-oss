# MUST BE TRUE BEFORE IT RUNS:
#  - $args[0] is the output file of accept350.ps1 of the same run; its last line is 'ALL DONE'.
#  - C:\ry\publish340\Ruyi-v3.4.0-slim.zip is the published one (this script compares it with the checksums beside it); tag v3.4.0 is in the clone.
#  - C:\ry\pack\qa350b does not exist.
# accept350b.ps1 - after accept350.ps1: the same acceptance, with the published 3.4.0 package as the old version (upgrade and way back).
$Ry = if ($env:RY_ROOT) { $env:RY_ROOT.Replace('/', '\') } else { 'C:\ry' }   # 工作根目录
# Started from Git Bash these names arrive in capitals, and a script that copies the environment does not find them any more.
foreach ($n in 'SystemRoot','ComSpec') { $v = [Environment]::GetEnvironmentVariable($n); [Environment]::SetEnvironmentVariable($n, $null); [Environment]::SetEnvironmentVariable($n, $v) }
$env:PATH = "$env:WINDIR\System32;$env:WINDIR;$env:WINDIR\System32\WindowsPowerShell\v1.0;$env:PATH"
. "$PSScriptRoot\quiet350.ps1"
Set-Location $Ry\pack\wb350
$old = "$Ry\publish340\Ruyi-v3.4.0-slim.zip"
$want = (Select-String -LiteralPath "$Ry\publish340\Ruyi-v3.4.0-SHA256SUMS.txt" -Pattern '^([0-9a-f]{64})\s+Ruyi-v3\.4\.0-slim\.zip$').Matches[0].Groups[1].Value
if ((Get-FileHash -LiteralPath $old).Hash.ToLower() -ne $want) { 'the 3.4.0 package is not the published one'; exit 5 }
if (Test-Path "$Ry\pack\qa350b") { "$Ry\pack\qa350b exists already"; exit 6 }
$dist = "$Ry\pack\wb350\ruyi-workbench\dist"
if ($env:RY_CHECK_ONLY) { 'READY accept350b, old version ' + $want.Substring(0, 12); exit 0 }
if (-not (Select-String -LiteralPath $args[0] -Pattern '^ALL DONE' -Quiet)) { 'the first acceptance did not finish well, nothing started'; exit 4 }
try { Wait-Quiet350 } catch { "$_"; exit 7 }
$log = Start-LoadLog350 "$Ry\pack\load350b.log"
'{0:HH:mm} second acceptance starts' -f (Get-Date)
& node dev-harness\release-package-acceptance.js --slim "$dist\Ruyi-slim.zip" --full "$dist\Ruyi-full.zip" --output $Ry\pack\qa350b --baseline-tag v3.4.0 --baseline-zip $old *> $Ry\pack\accept350b.log
$e = $LASTEXITCODE; Stop-Process -Id $log.Id -ErrorAction SilentlyContinue
'{0:HH:mm} second acceptance exit {1}' -f (Get-Date), $e; Get-Content $Ry\pack\accept350b.log -Tail 4; if ($e -ne 0) { 'the load while it ran: ' + "$Ry\pack\load350b.log" }
exit $e
