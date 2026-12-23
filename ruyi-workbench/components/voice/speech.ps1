# Speech helper of the voice component. One process, one request per line on stdin, one answer per line on stdout, both JSON.
#   {"n":1,"do":"voices"}                                                     -> {"n":1,"ok":true,"voices":[...]}
#   {"n":2,"do":"speak","voice":"<id>","text":"...","markup":false,"rate":0,"speed":1,"semitones":0,"format":18,"file":"C:\\...\\a.wav"}
#                                                                             -> {"n":2,"ok":true}  or with "cues" (WinRT)
# It uses only what Windows 10 and 11 ship: SAPI for both voice stores, WinRT for a voice that SAPI cannot speak.
# SAPI writes the times of words and mouth shapes into the EVNT chunk of the WAV file, on the clock of its samples.
# It ends when stdin closes. This file stays ASCII: PowerShell 5.1 reads scripts without a byte order mark as ANSI.
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$in = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$out.AutoFlush = $true
$voices = $null
$speaker = $null
$modern = $null

function Send($value) { $out.WriteLine((ConvertTo-Json -InputObject $value -Compress -Depth 5)) }

function Culture([string]$language) {
  # SAPI stores hexadecimal language ids, sometimes several: "804;9".
  foreach ($part in $language.Split(';')) {
    try { return [Globalization.CultureInfo]::GetCultureInfo([Convert]::ToInt32($part.Trim(), 16)).Name } catch { }
  }
  return ''
}

# Windows registers the Chinese voice Kangkang (a man) with the sound data of Yaoyao (a woman). SAPI believes that entry,
# WinRT does not. The data file carries the name of its voice, such as M2052Yaoyao, so the mistake can be seen.
function Test-OwnSound($token) {
  try {
    $data = [string][Microsoft.Win32.Registry]::GetValue($token.Id, 'VoicePath', '')
    $leaf = $data.Substring($data.LastIndexOf('\') + 1)
    if ($leaf -match '^M\d+([A-Za-z]+)$') { return $token.Id.IndexOf($Matches[1], [StringComparison]::OrdinalIgnoreCase) -ge 0 }
  } catch { }
  return $true
}

function Load-Voices {
  $script:voices = New-Object System.Collections.Specialized.OrderedDictionary
  $stores = @(
    @('onecore', 'HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech_OneCore\Voices'),
    @('onecore', 'HKEY_CURRENT_USER\SOFTWARE\Microsoft\Speech_OneCore\Voices'),
    @('desktop', 'HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Speech\Voices'),
    @('desktop', 'HKEY_CURRENT_USER\SOFTWARE\Microsoft\Speech\Voices'))
  $script:trouble = ''
  foreach ($store in $stores) {
    try {
      $category = New-Object -ComObject SAPI.SpObjectTokenCategory
      $category.SetId($store[1], $false)
      $tokens = $category.EnumerateTokens()
    } catch {
      if ($store[1] -eq $stores[2][1]) { $script:trouble = [string]$_.Exception.Message }
      continue
    }
    for ($i = 0; $i -lt $tokens.Count; $i++) {
      try {
        $token = $tokens.Item($i)
        $key = $store[0] + ':' + $token.Id.Substring($token.Id.LastIndexOf('\') + 1)
        if ($script:voices.Contains($key)) { continue }
        $name = ''; $gender = ''; $vendor = ''; $language = ''
        try { $name = $token.GetAttribute('Name') } catch { }
        try { $gender = $token.GetAttribute('Gender') } catch { }
        try { $vendor = $token.GetAttribute('Vendor') } catch { }
        try { $language = Culture $token.GetAttribute('Language') } catch { }
        if (-not $name) { $name = $token.GetDescription() }
        if ($store[0] -eq 'onecore' -and -not (Test-OwnSound $token)) { continue }
        $script:voices.Add($key, @{ route = 'sapi'; token = $token; info = [ordered]@{
          id = $key; name = [string]$name; language = [string]$language; gender = ([string]$gender).ToLowerInvariant(); vendor = [string]$vendor; route = 'sapi' } })
      } catch { }
    }
  }
  try {
    [void][Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
    # PowerShell remembers how it read .Id from the SAPI objects above and then finds nothing here. Reflection does not.
    $readId = [Windows.Media.SpeechSynthesis.VoiceInformation].GetProperty('Id')
    foreach ($voice in [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices) {
      $id = [string]$readId.GetValue($voice, $null)
      $leaf = $id.Substring($id.LastIndexOf('\') + 1)
      if ($script:voices.Contains('onecore:' + $leaf)) { continue }
      $key = 'winrt:' + $leaf
      $script:voices.Add($key, @{ route = 'winrt'; token = $voice; info = [ordered]@{
        id = $key; name = [string]$voice.DisplayName; language = [string]$voice.Language; gender = ([string]$voice.Gender).ToLowerInvariant(); vendor = ''; route = 'winrt' } })
    }
  } catch { if (-not $script:trouble) { $script:trouble = [string]$_.Exception.Message } }
}

function Speak-Sapi($voice, $q) {
  if (-not $script:speaker) { $script:speaker = New-Object -ComObject SAPI.SpVoice }
  $file = New-Object -ComObject SAPI.SpFileStream
  $file.Format.Type = [int]$q.format
  # 3 = create for write, true = keep the events in the file.
  $file.Open([string]$q.file, 3, $true)
  try {
    $script:speaker.Voice = $voice.token
    $script:speaker.Rate = [int]$q.rate
    $script:speaker.Volume = 100
    $script:speaker.AudioOutputStream = $file
    # 8 = the text is SAPI XML, 16 = plain text in which < and & are characters.
    $flags = 16
    if ($q.markup) { $flags = 8 }
    [void]$script:speaker.Speak([string]$q.text, $flags)
  } finally { $file.Close() }
  Send ([ordered]@{ n = $q.n; ok = $true })
}

function Wait-For($operation, $type) {
  if (-not $script:asTask) {
    $script:asTask = @([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
  }
  $task = $script:asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  [void]$task.Wait(-1)
  return $task.Result
}

function Speak-Modern($voice, $q) {
  if (-not $script:modern) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $script:modern = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
    $script:modern.Options.IncludeWordBoundaryMetadata = $true
  }
  $script:modern.Voice = $voice.token
  $script:modern.Options.SpeakingRate = [Math]::Max(0.5, [Math]::Min(6, [double]$q.speed))
  $script:modern.Options.AudioPitch = [Math]::Max(0, [Math]::Min(2, [Math]::Pow(2, [double]$q.semitones / 12)))
  if ($q.markup) { $operation = $script:modern.SynthesizeSsmlToStreamAsync([string]$q.text) }
  else { $operation = $script:modern.SynthesizeTextToStreamAsync([string]$q.text) }
  $stream = Wait-For $operation ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
  [void](Wait-For ($reader.LoadAsync([uint32]$stream.Size)) ([uint32]))
  $bytes = New-Object byte[] $stream.Size
  $reader.ReadBytes($bytes)
  [IO.File]::WriteAllBytes([string]$q.file, $bytes)
  $cues = New-Object System.Collections.ArrayList
  foreach ($track in $stream.TimedMetadataTracks) {
    foreach ($cue in $track.Cues) { [void]$cues.Add(@([Math]::Round($cue.StartTime.TotalMilliseconds, 3), [int]$cue.StartPositionInInput, [int]$cue.EndPositionInInput)) }
  }
  Send ([ordered]@{ n = $q.n; ok = $true; cues = $cues })
}

while ($null -ne ($line = $in.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $q = $null
  try {
    $q = ConvertFrom-Json -InputObject $line
    if ($q.do -eq 'voices') {
      Load-Voices
      $list = @($script:voices.Values | ForEach-Object { $_.info })
      Send ([ordered]@{ n = $q.n; ok = $true; voices = $list; trouble = $script:trouble })
    } elseif ($q.do -eq 'speak') {
      if (-not $script:voices) { Load-Voices }
      $voice = $script:voices[[string]$q.voice]
      if (-not $voice) { Send ([ordered]@{ n = $q.n; ok = $false; code = 'voice_missing'; error = 'This voice is not installed any more.' }) }
      elseif ($voice.route -eq 'winrt') { Speak-Modern $voice $q }
      else { Speak-Sapi $voice $q }
    } else { Send ([ordered]@{ n = $q.n; ok = $false; code = 'request'; error = 'Unknown request.' }) }
  } catch {
    $n = 0
    if ($q) { $n = $q.n }
    Send ([ordered]@{ n = $n; ok = $false; code = 'speech_failed'; error = ([string]$_.Exception.Message) })
  }
}
