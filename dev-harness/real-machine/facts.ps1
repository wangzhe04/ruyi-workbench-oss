# Read-only questions to Windows for the check package (Windows PowerShell 5.1, no administrator rights).
# Every question that fails gives "unknown", never an error text. Nothing is written and nothing is sent.
# Output: one line, Base64 of UTF-8 JSON (the console code page would break Chinese names).
# "private" holds folders that the check program compares and never records.
param([switch]$Sample, [string]$Root = '', [int]$ServerPid = 0)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Get-Fact([scriptblock]$Question) {
  try { $v = & $Question; if ($null -eq $v -or "$v" -eq '') { 'unknown' } else { $v } } catch { 'unknown' }
}
function Send-Json($Value) {
  [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Value -Depth 6 -Compress)))
}

if ($Sample) {
  # Ruyi's own processes: programs below its folder, the server, and everything they started.
  $free = Get-Fact { [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024) }
  $family = @{}; $memory = 'unknown'
  try {
    $all = @(Get-CimInstance Win32_Process)
    $folder = if ($Root) { $Root.TrimEnd('\') + '\' } else { '' }
    foreach ($p in $all) {
      if (($ServerPid -gt 0 -and $p.ProcessId -eq $ServerPid) -or ($folder -and $p.ExecutablePath -and $p.ExecutablePath.StartsWith($folder, [StringComparison]::OrdinalIgnoreCase))) { $family[[int]$p.ProcessId] = $p }
    }
    do {
      $more = $false
      foreach ($p in $all) {
        $id = [int]$p.ProcessId; $up = [int]$p.ParentProcessId
        if (-not $family.ContainsKey($id) -and $family.ContainsKey($up) -and $p.CreationDate -ge $family[$up].CreationDate) { $family[$id] = $p; $more = $true }
      }
    } while ($more)
    $memory = [int](($family.Values | Measure-Object -Property WorkingSetSize -Sum).Sum / 1MB)
    $count = $family.Count
  } catch { $count = 'unknown' }
  Send-Json @{ freeMemoryMb = $free; processes = $count; memoryMb = $memory; pids = @($family.Keys) }
  exit 0
}

$current = Get-Fact { Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' }
$build = Get-Fact { [int]$current.CurrentBuildNumber }
Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
$video = Get-Fact { @(Get-CimInstance Win32_VideoController | Sort-Object { if ($_.PNPDeviceID -like 'PCI*') { 0 } else { 1 } })[0] }
$vcNames = 'msvcp140', 'msvcp140_1', 'msvcp140_atomic_wait', 'vcruntime140', 'vcruntime140_1'
$runtime = [ordered]@{}
foreach ($n in $vcNames) { $runtime[$n] = Get-Fact { Test-Path -LiteralPath (Join-Path $env:SystemRoot "System32\$n.dll") } }
$runtime.vcVersion = Get-Fact { $i = (Get-Item -LiteralPath (Join-Path $env:SystemRoot 'System32\vcruntime140.dll')).VersionInfo; '{0}.{1}.{2}.{3}' -f $i.FileMajorPart, $i.FileMinorPart, $i.FileBuildPart, $i.FilePrivatePart }
$runtime.webview2 = Get-Fact {
  $id = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
  $keys = "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$id", "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$id", "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$id"
  foreach ($k in $keys) { if (Test-Path $k) { (Get-ItemProperty $k).pv; break } }
}
$runtime.dotnet = Get-Fact { [int](Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full').Release }
$runtime.python = Get-Fact { [bool](@(Get-Command python.exe, python3.exe, py.exe -ErrorAction SilentlyContinue | Where-Object { $_.Source -notlike '*\WindowsApps\*' }).Count) }
$voices = Get-Fact { Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $list = @($s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Culture.Name }); $s.Dispose(); , $list }
$runtime.voicesZh = Get-Fact { if ($voices -is [string]) { throw 'none' }; @($voices | Where-Object { $_ -like 'zh*' }).Count }
$runtime.voicesEn = Get-Fact { if ($voices -is [string]) { throw 'none' }; @($voices | Where-Object { $_ -like 'en*' }).Count }
$ocr = Get-Fact { $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]; , @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag }) }
$runtime.ocrZh = Get-Fact { if ($ocr -is [string]) { throw 'none' }; [bool](@($ocr | Where-Object { $_ -like 'zh*' }).Count) }
$runtime.ocrEn = Get-Fact { if ($ocr -is [string]) { throw 'none' }; [bool](@($ocr | Where-Object { $_ -like 'en*' }).Count) }

$desktop = Get-Fact { [Environment]::GetFolderPath('DesktopDirectory') }
$documents = Get-Fact { [Environment]::GetFolderPath('MyDocuments') }
$oneDrive = @($env:OneDrive, $env:OneDriveConsumer, $env:OneDriveCommercial | Where-Object { $_ })
function Test-InOneDrive($Folder) {
  if ($Folder -eq 'unknown') { throw 'no folder' }
  foreach ($o in $oneDrive) { if ($Folder.StartsWith($o.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { return $true } }
  return $false
}
$userFolder = Get-Fact { Split-Path -Leaf $env:USERPROFILE }

Send-Json ([ordered]@{
  system = [ordered]@{
    major = Get-Fact { if ($build -ge 22000) { 11 } else { [int]$current.CurrentMajorVersionNumber } }
    build = $build
    revision = Get-Fact { [int]$current.UBR }
    language = Get-Fact { [Globalization.CultureInfo]::CurrentUICulture.Name }
    scalePercent = Get-Fact { [int]([Math]::Round((Get-ItemProperty 'HKCU:\Control Panel\Desktop\WindowMetrics').AppliedDPI * 100 / 96)) }
    screenWidth = Get-Fact { [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Width }
    screenHeight = Get-Fact { [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Height }
  }
  hardware = [ordered]@{
    memoryMb = Get-Fact { [int]((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1MB) }
    cores = Get-Fact { [Environment]::ProcessorCount }
    cpuName = Get-Fact { @(Get-CimInstance Win32_Processor)[0].Name }
    gpuName = Get-Fact { $video.Name }
    gpuDriver = Get-Fact { $video.DriverVersion }
    gpuMemoryMb = Get-Fact {
      $sizes = @(Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}' -ErrorAction SilentlyContinue |
        ForEach-Object { try { $p = Get-ItemProperty -LiteralPath $_.PSPath; if ($p.DriverDesc -eq $video.Name) { $p.'HardwareInformation.qwMemorySize' } } catch {} } | Where-Object { $_ })
      if ($sizes.Count) { [int64]$sizes[0] / 1MB } else { [int64]$video.AdapterRAM / 1MB }
    }
    diskFreeMb = Get-Fact { [int64]((Get-PSDrive -Name $env:SystemDrive.TrimEnd(':')).Free / 1MB) }
  }
  runtime = $runtime
  places = [ordered]@{
    userNameHasChinese = Get-Fact { if ($userFolder -eq 'unknown') { throw 'none' }; $userFolder -match '[\u3400-\u9fff]' }
    userNameHasSpace = Get-Fact { if ($userFolder -eq 'unknown') { throw 'none' }; $userFolder.Contains(' ') }
    profilePathLength = Get-Fact { $env:USERPROFILE.Length }
    desktopInOneDrive = Get-Fact { Test-InOneDrive $desktop }
    documentsInOneDrive = Get-Fact { Test-InOneDrive $documents }
    tempIsShortName = Get-Fact { $env:TEMP -match '~\d' }
    fileSystem = Get-Fact { (New-Object IO.DriveInfo ([IO.Path]::GetPathRoot($(if ($Root) { $Root } else { $env:SystemDrive + '\' })))).DriveFormat }
  }
  rights = [ordered]@{
    administrator = Get-Fact { ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
    executionPolicy = Get-Fact { "$(Get-ExecutionPolicy)" }
    longPaths = Get-Fact { [bool](Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem').LongPathsEnabled }
  }
  network = [ordered]@{ online = Get-Fact { [Net.NetworkInformation.NetworkInterface]::GetIsNetworkAvailable() } }
  private = [ordered]@{ desktop = $desktop; documents = $documents }
})
