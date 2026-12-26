# Read-only questions to Windows for the check package (Windows PowerShell 5.1, no administrator rights).
# Every question that fails gives "unknown", never an error text. Nothing is written and nothing is sent.
# Output: one line, Base64 of UTF-8 JSON (the console code page would break Chinese names).
# "private" holds folders that the check program compares and never records.
# The check program keeps one PowerShell open and hands it this text through its input, which a policy that forbids script
# files does not stop. Then it writes one question per line (Base64 of JSON) and reads one answer per line.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Get-Fact([scriptblock]$Question) {
  try { $v = & $Question; if ($null -eq $v -or "$v" -eq '') { 'unknown' } else { $v } } catch { 'unknown' }
}
# Windows says itself whether the internet is reached (an adapter that is only up does not count). Asking sends nothing.
function Test-Online { [bool]([Activator]::CreateInstance([Type]::GetTypeFromCLSID([Guid]'DCB00C01-570F-4A9B-8D69-199FDBA5723B'))).IsConnectedToInternet }
function Send-Json($Value) {
  [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $Value -Depth 6 -Compress)))
}

# A browser or mail program of the person, or anything else the window program opens through Windows, is not Ruyi's.
function Test-Personal($Process, $Parent, $Folder) {
  if ($Folder -and $Process.ExecutablePath -and $Process.ExecutablePath.StartsWith($Folder, [StringComparison]::OrdinalIgnoreCase)) { return $false }
  $name = [IO.Path]::GetFileNameWithoutExtension("$($Process.Name)")
  $known = 'msedge', 'chrome', 'firefox', 'brave', 'opera', 'iexplore', '360se', '360chrome', 'qqbrowser', 'explorer', 'outlook', 'thunderbird', 'foxmail'
  if ($known -contains $name -and "$($Process.CommandLine)" -notmatch '--headless|--remote-debugging') { return $true }
  return ($Parent.Name -eq 'RuyiDesktop.exe' -and @('msedgewebview2', 'node', 'cmd', 'conhost', 'powershell') -notcontains $name)
}

function Get-Sample($Root, [int]$ServerPid, $Remembered) {
  # Ruyi's own processes: programs below its folder, the server, everything they started, and those seen before that still run.
  $free = Get-Fact { [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024) }
  $online = Get-Fact { Test-Online }
  $family = @{}; $memory = 'unknown'; $count = 'unknown'; $shell = 'unknown'; $serverFolder = ''; $members = ''
  try {
    $known = @{}
    foreach ($k in ("$Remembered" -split ',')) { if ($k) { $a = $k -split ':'; $known[[int]$a[0]] = [long]$a[1] } }
    function Get-Start($p) { ([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds() }
    $all = @(Get-CimInstance Win32_Process)
    $folder = if ($Root) { $Root.TrimEnd('\') + '\' } else { '' }
    foreach ($p in $all) {
      $id = [int]$p.ProcessId
      $launcher = $folder -and $p.Name -eq 'cmd.exe' -and "$($p.CommandLine)".IndexOf($folder + 'Start-Workbench.cmd', [StringComparison]::OrdinalIgnoreCase) -ge 0
      if ($launcher -or ($ServerPid -gt 0 -and $id -eq $ServerPid) -or ($folder -and $p.ExecutablePath -and $p.ExecutablePath.StartsWith($folder, [StringComparison]::OrdinalIgnoreCase)) -or ($known.ContainsKey($id) -and $p.CreationDate -and (Get-Start $p) -eq $known[$id])) { $family[$id] = $p }
      if ($ServerPid -gt 0 -and $id -eq $ServerPid) {
        if ("$($p.CommandLine)" -match '([A-Za-z]:\\[^"]*?)\\app\\server\.js') { $serverFolder = $Matches[1] }
        elseif ("$($p.ExecutablePath)" -match '^(.*)\\runtime\\node\\node\.exe$') { $serverFolder = $Matches[1] }
      }
    }
    do {
      $more = $false
      foreach ($p in $all) {
        $id = [int]$p.ProcessId; $up = [int]$p.ParentProcessId
        if (-not $family.ContainsKey($id) -and $family.ContainsKey($up) -and $p.CreationDate -ge $family[$up].CreationDate -and -not (Test-Personal $p $family[$up] $folder)) { $family[$id] = $p; $more = $true }
      }
    } while ($more)
    # With no folder to look in and no server, "none found" means that nothing was looked for.
    if ($folder -or $ServerPid -gt 0 -or $family.Count) {
      $count = $family.Count
      $memory = [int](($family.Values | Measure-Object -Property WorkingSetSize -Sum).Sum / 1MB)
    }
    $members = @($family.Values | ForEach-Object { '{0}:{1}:{2}' -f $_.ProcessId, (Get-Start $_), [int]($_.ProcessId -eq $ServerPid -or $_.Name -eq 'RuyiDesktop.exe' -or ($_.ParentProcessId -eq $ServerPid -and $_.Name -match '^(node|python|pythonw)\.exe$')) }) -join ','
    if ($folder) {
      # "window" only for the window program with a window of its own and WebView2 in it.
      $desktop = @($family.Values | Where-Object { $_.Name -eq 'RuyiDesktop.exe' })
      if ($desktop.Count) {
        $shell = 'browser'
        foreach ($d in $desktop) {
          $view = @($all | Where-Object { $_.ParentProcessId -eq $d.ProcessId -and $_.Name -eq 'msedgewebview2.exe' }).Count
          if ($view -and (Get-Process -Id $d.ProcessId).MainWindowHandle -ne 0) { $shell = 'window' }
        }
      } elseif ($family.Count) { $shell = 'browser' }
    }
  } catch { $count = 'unknown' }
  return @{ freeMemoryMb = $free; processes = $count; memoryMb = $memory; members = $members; shell = $shell; online = $online; serverFolder = $serverFolder }
}

function Get-Machine($Root) {
$current = Get-Fact { Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' }
$build = Get-Fact { [int]$current.CurrentBuildNumber }
Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
# Every graphics card, those on the PCI bus and with the most memory first: a computer may list the built-in one before the other.
$gpus = @()
try {
  $registry = @(Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}' -ErrorAction SilentlyContinue | ForEach-Object { try { Get-ItemProperty -LiteralPath $_.PSPath } catch {} })
  $gpus = @(foreach ($c in @(Get-CimInstance Win32_VideoController)) {
    $size = @($registry | Where-Object { $_.DriverDesc -eq $c.Name } | ForEach-Object { $_.'HardwareInformation.qwMemorySize' } | Where-Object { $_ })
    $mb = if ($size.Count) { [int64]($size[0] / 1MB) } else { [int64]($c.AdapterRAM / 1MB) }
    @{ name = "$($c.Name)"; driver = "$($c.DriverVersion)"; memoryMb = $mb; pci = [int]("$($c.PNPDeviceID)" -like 'PCI*') }
  })
  $gpus = @($gpus | Sort-Object -Property @{ Expression = { $_.pci }; Descending = $true }, @{ Expression = { $_.memoryMb }; Descending = $true } | Select-Object -First 4)
} catch {}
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
# The languages as one text: a list of one would turn into a text by itself, and an empty one into nothing.
$voices = Get-Fact { Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $list = @($s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Culture.Name }); $s.Dispose(); 'l:' + ($list -join ',') }
$runtime.voicesZh = Get-Fact { if ($voices -eq 'unknown') { throw 'none' }; @($voices.Substring(2) -split ',' | Where-Object { $_ -like 'zh*' }).Count }
$runtime.voicesEn = Get-Fact { if ($voices -eq 'unknown') { throw 'none' }; @($voices.Substring(2) -split ',' | Where-Object { $_ -like 'en*' }).Count }
$ocr = Get-Fact { $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]; 'l:' + (@([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag }) -join ',') }
$runtime.ocrZh = Get-Fact { if ($ocr -eq 'unknown') { throw 'none' }; [bool](@($ocr.Substring(2) -split ',' | Where-Object { $_ -like 'zh*' }).Count) }
$runtime.ocrEn = Get-Fact { if ($ocr -eq 'unknown') { throw 'none' }; [bool](@($ocr.Substring(2) -split ',' | Where-Object { $_ -like 'en*' }).Count) }

$desktop = Get-Fact { [Environment]::GetFolderPath('DesktopDirectory') }
$documents = Get-Fact { [Environment]::GetFolderPath('MyDocuments') }
$oneDrive = @($env:OneDrive, $env:OneDriveConsumer, $env:OneDriveCommercial | Where-Object { $_ })
function Test-InOneDrive($Folder) {
  if ($Folder -eq 'unknown') { throw 'no folder' }
  foreach ($o in $oneDrive) { if ($Folder.StartsWith($o.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { return $true } }
  return $false
}
$userFolder = Get-Fact { Split-Path -Leaf $env:USERPROFILE }

return ([ordered]@{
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
    gpus = $gpus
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
    elevated = Get-Fact { ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) }
    administratorAccount = Get-Fact { [bool]@([Security.Principal.WindowsIdentity]::GetCurrent().Claims | Where-Object { $_.Value -eq 'S-1-5-32-544' }).Count }
    # The policy of the computer, without the one of this process, which whoever starts it may set.
    executionPolicy = Get-Fact {
      $listed = Get-ExecutionPolicy -List; $policy = 'Restricted'
      foreach ($scope in 'MachinePolicy', 'UserPolicy', 'CurrentUser', 'LocalMachine') { $v = "$((@($listed | Where-Object { "$($_.Scope)" -eq $scope })[0]).ExecutionPolicy)"; if ($v -and $v -ne 'Undefined') { $policy = $v; break } }
      $policy
    }
    longPaths = Get-Fact { [bool](Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem').LongPathsEnabled }
  }
  network = [ordered]@{ online = Get-Fact { Test-Online } }
  private = [ordered]@{ desktop = $desktop; documents = $documents }
})
}

# A text for the person to paste. "dry" only says what arrived (the tests leave the clipboard alone).
function Set-Paste($Text, $Dry) {
  if ($Dry) { return @{ copied = $false; text = $Text } }
  try { Set-Clipboard -Value $Text; return @{ copied = $true } } catch { return @{ copied = $false } }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $answer = @{}
  try {
    $ask = ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)))
    $answer = if ($null -ne $ask.clip) { Set-Paste "$($ask.clip)" $ask.dry } elseif ($ask.sample) { Get-Sample "$($ask.root)" ([int]$ask.serverPid) "$($ask.known)" } else { Get-Machine "$($ask.root)" }
  } catch {}
  [Console]::Out.WriteLine((Send-Json $answer))
}
