# quiet350.ps1 - is this computer quiet enough for an acceptance? Dot-source it (. quiet350.ps1), then Wait-Quiet350. Alone it measures once:
#   powershell -NoProfile -ExecutionPolicy Bypass -File quiet350.ps1
# Quiet means: the load of programs at normal priority or above stays below 35 percent (RY_LOAD) of all processors in five looks of four seconds.
# The work of programs that somebody has put below normal priority counts only for a second limit, 60 percent for everything together (RY_LOAD_ALL). Everything that cannot be told
# (a program that came and went between two looks, one of the system) counts as normal. On 26 December 2026 a round of 3.4.0 failed because it
# began at a load of 94: one browser journey hit its limit of 120 s, and a journey that needs a second try makes a round fail.
function Measure-Load350 {
  $cores = [Environment]::ProcessorCount; $worst = 0; $all = 0; $names = @{}
  for ($n = 0; $n -lt 5; $n++) {
    $before = @{}; foreach ($p in Get-Process) { try { $before["$($p.Id)|$($p.StartTime.Ticks)"] = $p.TotalProcessorTime.TotalSeconds } catch {} }
    $watch = [Diagnostics.Stopwatch]::StartNew()
    $total = (Get-Counter '\Processor(_Total)\% Processor Time' -SampleInterval 4 -MaxSamples 1).CounterSamples[0].CookedValue
    $seconds = $watch.Elapsed.TotalSeconds; $low = 0
    foreach ($p in Get-Process) { try {
      $key = "$($p.Id)|$($p.StartTime.Ticks)"; if (-not $before.ContainsKey($key)) { continue }
      $part = 100 * ($p.TotalProcessorTime.TotalSeconds - $before[$key]) / $seconds / $cores
      if ($p.PriorityClass -in 'BelowNormal','Idle') { $low += $part } elseif ($part -ge 1) { $names[$p.ProcessName] = [Math]::Max([double]$names[$p.ProcessName], $part) } } catch {} }
    $counted = [Math]::Max(0, $total - $low); if ($counted -gt $worst) { $worst = $counted }; if ($total -gt $all) { $all = $total }
  }
  [pscustomobject]@{ Counted = [int][Math]::Round($worst); All = [int][Math]::Round($all); Busy = (($names.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 5 | ForEach-Object { '{0} {1:n0}' -f $_.Key, $_.Value }) -join ', ') }
}
# Waits (RY_WAIT minutes, 60 as shipped) and throws when it does not become quiet. It never lets a round begin on a busy computer.
function Wait-Quiet350 {
  $limit = $(if ($env:RY_LOAD) { [int]$env:RY_LOAD } else { 35 }); $all = $(if ($env:RY_LOAD_ALL) { [int]$env:RY_LOAD_ALL } else { 60 }); $until = (Get-Date).AddMinutes($(if ($env:RY_WAIT) { [double]$env:RY_WAIT } else { 60 }))
  while ($true) {
    $m = Measure-Load350
    '{0:HH:mm:ss} load {1} (all programs {2}){3}' -f (Get-Date), $m.Counted, $m.All, $(if ($m.Busy) { ', busiest: ' + $m.Busy })
    # Low-priority work slows a full processor down as well (29 December 2026: a 63 s journey took over 120 s), so all programs together have a limit too.
    if ($m.Counted -lt $limit -and $m.All -lt $all) { return }
    if ((Get-Date) -gt $until) { throw "NOT QUIET: $($m.Counted) percent, the limit is $limit; all programs $($m.All), the limit is $all. Nothing was started." }
    Start-Sleep 15
  }
}
# A second process that writes the load down while a round runs, one line every 24 seconds: a red round can then be told from a busy computer.
function Start-LoadLog350($file) { Start-Process powershell -WindowStyle Hidden -PassThru -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$PSScriptRoot\quiet350.ps1`"",'-LogFile',"`"$file`"",'-Parent',$PID) }
if ($MyInvocation.InvocationName -ne '.') {
  $file = $null; $parent = 0
  for ($i = 0; $i -lt $args.Count; $i++) { if ($args[$i] -eq '-LogFile') { $file = $args[$i + 1] }; if ($args[$i] -eq '-Parent') { $parent = [int]$args[$i + 1] } }
  if (-not $file) { $m = Measure-Load350; 'load {0} (all programs {1}), busiest: {2}' -f $m.Counted, $m.All, $m.Busy; exit $(if ($m.Counted -lt 35) { 0 } else { 1 }) }
  (Get-Process -Id $PID).PriorityClass = 'BelowNormal'
  while (Get-Process -Id $parent -ErrorAction SilentlyContinue) { $m = Measure-Load350; Add-Content -LiteralPath $file -Encoding ascii -Value ('{0:HH:mm:ss} load {1} all {2} busiest {3}' -f (Get-Date), $m.Counted, $m.All, $m.Busy) }
}
