# MUST BE TRUE BEFORE IT RUNS:
#  - wb350 is at the frozen commit P with nothing changed; both ZIPs in wb350\ruyi-workbench\dist were built from P by build350.ps1.
#  - none of C:\ry\pack\qa350, sm350-slim, sm350-full exists; about 5 GB free; no other agents or test runs on this computer, not even below normal priority.
#  - baseline of this round is the default (v3.0.1 tag source); the tags must be in the clone.
# accept350.ps1 - waits for a quiet computer (quiet350.ps1), then the acceptance of both 3.5.0 packages and both load smokes. One line per step.
$ErrorActionPreference = 'Continue'
$Ry = if ($env:RY_ROOT) { $env:RY_ROOT.Replace('/', '\') } else { 'C:\ry' }   # 工作根目录
# Started from Git Bash these names arrive in capitals, and a script that copies the environment does not find them any more.
foreach ($n in 'SystemRoot','ComSpec') { $v = [Environment]::GetEnvironmentVariable($n); [Environment]::SetEnvironmentVariable($n, $null); [Environment]::SetEnvironmentVariable($n, $v) }
$env:PATH = "$env:WINDIR\System32;$env:WINDIR;$env:WINDIR\System32\WindowsPowerShell\v1.0;$env:PATH"
. "$PSScriptRoot\quiet350.ps1"
Set-Location $Ry\pack\wb350
$dist = "$Ry\pack\wb350\ruyi-workbench\dist"
foreach ($d in 'qa350','sm350-slim','sm350-full') { if (Test-Path "$Ry\pack\$d") { throw "$Ry\pack\$d exists already" } }
foreach ($v in 'slim','full') { if (-not (Test-Path "$dist\Ruyi-$v.zip")) { throw "no Ruyi-$v.zip" } }
if ($env:RY_CHECK_ONLY) { 'READY accept350'; exit 0 }
Wait-Quiet350
$log = Start-LoadLog350 "$Ry\pack\load350.log"
'{0:HH:mm} acceptance starts' -f (Get-Date)
& node dev-harness\release-package-acceptance.js --slim "$dist\Ruyi-slim.zip" --full "$dist\Ruyi-full.zip" --output $Ry\pack\qa350 *> $Ry\pack\accept350.log
$e = $LASTEXITCODE; Stop-Process -Id $log.Id -ErrorAction SilentlyContinue
'{0:HH:mm} acceptance exit {1}' -f (Get-Date), $e; Get-Content $Ry\pack\accept350.log -Tail 4; if ($e -ne 0) { 'the load while it ran: ' + "$Ry\pack\load350.log"; exit $e }
foreach ($v in 'slim','full') {
  Wait-Quiet350
  & node dev-harness\bench\sr6-packaged-load.cjs "$Ry\pack\qa350\$v" "$Ry\pack\sm350-$v" --smoke *> "$Ry\pack\sm350-$v.log"
  $e = $LASTEXITCODE; '{0:HH:mm} load smoke {1} exit {2}' -f (Get-Date), $v, $e; if ($e -ne 0) { Get-Content "$Ry\pack\sm350-$v.log" -Tail 6; exit $e }
}
'ALL DONE'
