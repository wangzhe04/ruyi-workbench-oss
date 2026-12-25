# MUST BE TRUE BEFORE IT RUNS:
#  - $args[0] is the output file of accept330.ps1 of the same run (it waits for 'ALL DONE' there).
#  - C:\ry\publish321\Ruyi-v3.2.1-slim.zip is the published one (compare with Ruyi-v3.2.1-SHA256SUMS.txt); tag v3.2.1 is in the clone.
#  - C:\ry\pack\qa330b does not exist.
# accept330b.ps1 - after accept330.ps1: the same acceptance, with the published 3.2.1 package as the old version (upgrade and way back).
# Started from Git Bash these names arrive in capitals, and a script that copies the environment does not find them any more.
$Ry = if ($env:RY_ROOT) { $env:RY_ROOT.Replace('/', '\') } else { 'C:\ry' }   # 工作根目录
foreach ($n in 'SystemRoot','ComSpec') { $v = [Environment]::GetEnvironmentVariable($n); [Environment]::SetEnvironmentVariable($n, $null); [Environment]::SetEnvironmentVariable($n, $v) }
$env:PATH = "$env:WINDIR\System32;$env:WINDIR;$env:WINDIR\System32\WindowsPowerShell\v1.0;$env:PATH"
Set-Location $Ry\pack\wb
$first = $args[0]
while (-not (Select-String -LiteralPath $first -Pattern 'ALL DONE','script exit' -Quiet)) { Start-Sleep 10 }
if (-not (Select-String -LiteralPath $first -Pattern 'ALL DONE' -Quiet)) { 'the first acceptance did not finish well, nothing started'; exit 4 }
$dist = "$Ry\pack\wb\ruyi-workbench\dist"
for ($i = 0; $i -lt 60; $i++) { $m = [int]((Get-Counter '\Processor(_Total)\% Processor Time' -SampleInterval 4 -MaxSamples 5).CounterSamples | Measure-Object CookedValue -Maximum).Maximum; if ($m -lt 35) { break }; Start-Sleep 15 }
'{0:HH:mm} second acceptance starts, load {1}' -f (Get-Date), $m
& node dev-harness\release-package-acceptance.js --slim "$dist\Ruyi-slim.zip" --full "$dist\Ruyi-full.zip" --output $Ry\pack\qa330b --baseline-tag v3.2.1 --baseline-zip $Ry\publish321\Ruyi-v3.2.1-slim.zip *> $Ry\pack\accept330b.log
$e = $LASTEXITCODE; '{0:HH:mm} second acceptance exit {1}' -f (Get-Date), $e; Get-Content $Ry\pack\accept330b.log -Tail 4
exit $e
