# MUST BE TRUE BEFORE IT RUNS:
#  - wb is at the frozen commit P with nothing changed; both ZIPs in wb\ruyi-workbench\dist were built from P by build330.ps1.
#  - none of C:\ry\pack\qa330, sm330-slim, sm330-full exists; about 5 GB free; no other agents or test runs on this computer.
#  - baseline of this round is the default (v3.0.1 tag source); the tags must be in the clone.
# accept330.ps1 - waits for a quiet computer, then the acceptance of both 3.3.0 packages and both load smokes. One line per step.
$ErrorActionPreference = 'Continue'
$Ry = if ($env:RY_ROOT) { $env:RY_ROOT.Replace('/', '\') } else { 'C:\ry' }   # 工作根目录
# Started from Git Bash these names arrive in capitals, and a script that copies the environment does not find them any more.
foreach ($n in 'SystemRoot','ComSpec') { $v = [Environment]::GetEnvironmentVariable($n); [Environment]::SetEnvironmentVariable($n, $null); [Environment]::SetEnvironmentVariable($n, $v) }
$env:PATH = "$env:WINDIR\System32;$env:WINDIR;$env:WINDIR\System32\WindowsPowerShell\v1.0;$env:PATH"
Set-Location $Ry\pack\wb
$dist = "$Ry\pack\wb\ruyi-workbench\dist"
function Wait-Quiet { for ($i = 0; $i -lt 60; $i++) {
  $m = [int]((Get-Counter '\Processor(_Total)\% Processor Time' -SampleInterval 4 -MaxSamples 5).CounterSamples | Measure-Object CookedValue -Maximum).Maximum
  '{0:HH:mm:ss} highest load {1}' -f (Get-Date), $m; if ($m -lt 35) { return }; Start-Sleep 15 }; throw 'NOT QUIET' }
foreach ($d in 'qa330','sm330-slim','sm330-full') { if (Test-Path "$Ry\pack\$d") { throw "$Ry\pack\$d exists already" } }
Wait-Quiet
'{0:HH:mm} acceptance starts' -f (Get-Date)
& node dev-harness\release-package-acceptance.js --slim "$dist\Ruyi-slim.zip" --full "$dist\Ruyi-full.zip" --output $Ry\pack\qa330 *> $Ry\pack\accept330.log
$e = $LASTEXITCODE; '{0:HH:mm} acceptance exit {1}' -f (Get-Date), $e; Get-Content $Ry\pack\accept330.log -Tail 4; if ($e -ne 0) { exit $e }
foreach ($v in 'slim','full') {
  Wait-Quiet
  & node dev-harness\bench\sr6-packaged-load.cjs "$Ry\pack\qa330\$v" "$Ry\pack\sm330-$v" --smoke *> "$Ry\pack\sm330-$v.log"
  $e = $LASTEXITCODE; '{0:HH:mm} load smoke {1} exit {2}' -f (Get-Date), $v, $e; if ($e -ne 0) { Get-Content "$Ry\pack\sm330-$v.log" -Tail 6; exit $e }
}
'ALL DONE'
