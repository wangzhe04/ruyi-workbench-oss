param(
  [Parameter(Mandatory)][string] $Package,
  [Parameter(Mandatory)][string] $SmokeOutput
)
# Run alongside sr6-packaged-load.cjs --smoke, using its fresh private output directory.
$ErrorActionPreference = 'Stop'
$pkg = (Resolve-Path -LiteralPath $Package).Path
$trace = Join-Path $SmokeOutput 'worker.jsonl'
$node = Join-Path $pkg 'runtime/node/node.exe'
$lockPath = Join-Path $pkg 'resources/gemma2/portable-lock.json'
$lock = Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json
$bindingDir = 'onnxruntime-node/bin/napi-v6/win32/x64'
$native = @('onnxruntime.dll', 'onnxruntime_binding.node')
$crt = @('msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_atomic_wait.dll', 'vcruntime140.dll', 'vcruntime140_1.dll')
$deadline = [DateTime]::UtcNow.AddSeconds(120)
while ([DateTime]::UtcNow -lt $deadline) {
  Start-Sleep -Milliseconds 100
  if (!(Test-Path -LiteralPath $trace)) { continue }
  # The harness appends this event before piping any model replies into the trace.
  $line = Get-Content -LiteralPath $trace -TotalCount 1
  if (!$line -or !$line.EndsWith('}')) { continue }
  $worker = $line | ConvertFrom-Json
  if ($worker.event -ne 'start') { throw 'Expected a fresh smoke trace beginning with a worker start.' }
  $proc = Get-Process -Id $worker.pid
  if ($proc.Path -ine $node) { throw 'The observed PID is not running the candidate Node executable.' }
  $created = $proc.StartTime.ToUniversalTime()
  # The trace timestamp uses milliseconds, whereas the kernel timestamps use 100 ns.
  $started = ([DateTimeOffset]$worker.at).UtcDateTime
  if ($created -gt $started.AddMilliseconds(1)) { throw 'The trace PID has been reused since launch.' }
  $modules = @($proc.Modules | Where-Object { $_.ModuleName -in ($native + $crt) })
  if ($modules.Count -ne ($native.Count + $crt.Count)) { continue }
  $rows = foreach ($name in $native + $crt) {
    $loaded = @($modules | Where-Object { $_.ModuleName -ieq $name })
    if ($loaded.Count -ne 1) { throw "Expected exactly one loaded $name" }
    $file = $loaded[0].FileName
    $digest = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($name -in $native) {
      $relative = "$bindingDir/$name"
      $expected = @($lock.runtimeInventory | Where-Object { $_.path -ceq $relative })
      $location = "$($lock.runtimeRoot)/node_modules/$relative"
      if ($expected.Count -ne 1 -or $digest -cne $expected[0].sha256 -or
          $file -ine [IO.Path]::GetFullPath((Join-Path $pkg $location))) { throw "Unbound package module: $name" }
    } else {
      if ($file -ine (Join-Path ([Environment]::SystemDirectory) $name)) { throw "Unexpected host module location: $file" }
      $location = "%SystemRoot%/System32/$name"
    }
    [ordered]@{ name = $name; path = $location; sha256 = $digest; version = $loaded[0].FileVersionInfo.FileVersion }
  }
  [ordered]@{
    probe = 'live module snapshot during packaged Gemma CPU search on this host'
    osVersion = [Environment]::OSVersion.Version.ToString()
    workerPid = $proc.Id
    traceStartUtc = $worker.at
    processCreatedUtc = $created.ToString('o')
    observedUtc = [DateTime]::UtcNow.ToString('o')
    portableLockSha256 = (Get-FileHash -LiteralPath $lockPath).Hash.ToLowerInvariant()
    modules = @($rows)
  } | ConvertTo-Json -Depth 4
  exit 0
}
throw 'Timed out waiting for the packaged worker to load its ONNX and Visual C++ modules.'
