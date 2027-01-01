'use strict';

const cp = require('child_process');

// Chromium may leave breakaway utility processes behind after taskkill /T. Those processes keep the
// temporary profile locked and, across the full suite, eventually prevent new Node/Edge processes from
// starting. Match only Ruyi-owned test profiles; never touch a user's normal browser profile.
// With a folder: every browser on it. Without one: only what nobody drives any more, on the whole computer -
// the test that started the browser is gone (or the browser itself is, and its helpers are left). Several
// worktrees run their tests at the same time, and a run that begins must not close the browsers of another.
// Edge can go on by itself after the process that started it has ended (lib/browser-fixture.js waitForTarget), and then nobody can see
// whether its test lives. So a browser without a parent is left alone for a quarter of an hour: longer than any test runs.
// within: look only at processes that name this folder; grace: those minutes. Both for a test of this choice, which has to leave the computer alone.
function stopRuyiTestBrowsers(profileDir = '', { within = '', grace = 15 } = {}) {
  if (process.platform !== 'win32') return 0;
  const script = [
    "$needle=[Environment]::GetEnvironmentVariable('RUYI_TEST_BROWSER_PROFILE')",
    "$within=[Environment]::GetEnvironmentVariable('RUYI_TEST_BROWSER_WITHIN')",
    "$grace=[double][Environment]::GetEnvironmentVariable('RUYI_TEST_BROWSER_GRACE')",
    // One folder, whatever stands behind it: the browser has the address of the page there, its helpers have not. With a blank in the path
    // the whole argument is in quotes (node writes it so) or only the folder (the browser does, for its helpers).
    "$folder='\"--user-data-dir=([^\"]+)\"|--user-data-dir=\"([^\"]+)\"|--user-data-dir=(\\S+)'",
    "$dir={ if($args[0] -match $folder){ ([string]$Matches[1]+$Matches[2]+$Matches[3]).TrimEnd('\\','/').ToLower() } else { '' } }",
    // The browser itself has no --type=. The folder is left out of the question: its name may hold anything.
    "$helps={ ($args[0] -replace $folder,'') -match '\\s--type=' }",
    '$count=0',
    'for($pass=0;$pass -lt 3;$pass++){',
    '  $all=@(Get-CimInstance Win32_Process)',
    "  $items=@($all | Where-Object { $_.Name -eq 'msedge.exe' -or $_.Name -eq 'chrome.exe' } | Where-Object {",
    '    if(-not $_.CommandLine){ return $false }',
    "    if($needle){ return $_.CommandLine.Contains($needle) }",
    "    if($within -and -not $_.CommandLine.Contains($within)){ return $false }",
    "    return (& $dir $_.CommandLine) -match '[\\\\/](?:ruyi-|wcw-)'",
    '  })',
    '  if(-not $needle -and $items.Count){',
    '    $born=@{}; foreach($p in $all){ $born[[int]$p.ProcessId]=$p.CreationDate }',
    '    $driven=@{}; $drivers=@{}; $late=(Get-Date).AddMinutes(-$grace)',
    // A parent that is younger than it only has the old number again.
    '    foreach($p in $items){ if(-not (& $helps $p.CommandLine)){ $from=$born[[int]$p.ParentProcessId]; if(($from -and $from -le $p.CreationDate) -or $p.CreationDate -gt $late){ $driven[(& $dir $p.CommandLine)]=1; $drivers[[int]$p.ProcessId]=1 } } }',
    // Its helpers: on the same folder, or started by it, should the folder be written in another way there.
    '    $items=@($items | Where-Object { -not $driven.ContainsKey((& $dir $_.CommandLine)) -and -not $drivers.ContainsKey([int]$_.ParentProcessId) })',
    '  }',
    '  if(-not $items.Count){ break }',
    '  $count += $items.Count',
    // The number may belong to another process by now: only the one that was looked at is ended.
    '  foreach($p in $items){ $now=Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue; if($now -and $now.StartTime -and [math]::Abs(($now.StartTime-$p.CreationDate).TotalSeconds) -lt 1){ Stop-Process -InputObject $now -Force -ErrorAction SilentlyContinue } }',
    '  Start-Sleep -Milliseconds 100',
    '}',
    'Write-Output $count',
  ].join(';');
  const result = cp.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    env: { ...process.env, RUYI_TEST_BROWSER_PROFILE: String(profileDir || ''), RUYI_TEST_BROWSER_WITHIN: String(within || ''), RUYI_TEST_BROWSER_GRACE: String(grace) },
  });
  const count = Number.parseInt(String(result.stdout || '').trim(), 10);
  return Number.isFinite(count) ? count : 0;
}

// 107-F9b：只数、不杀。run-all 收工时报一句「本机还剩几个 Ruyi 测试 profile 的浏览器」—— 每件都按自己的
// 临时根收尸之后，这个数应当是 0；不是 0 就说明有夹具的 profile 没落在自己的根里（或它自己没收尸），
// 漏出来的会一路攒到下一轮 run-all 开头的全局收尸。只是个数目：认法比上面粗，不看谁在用。
function countRuyiTestBrowsers() {
  if (process.platform !== 'win32') return 0;
  const script = [
    "$items=@(Get-CimInstance Win32_Process -Filter \"Name='msedge.exe' OR Name='chrome.exe'\" | Where-Object {",
    '  if(-not $_.CommandLine){ return $false }',
    "  return $_.CommandLine -match '--user-data-dir=.*[\\\\/](?:ruyi-|wcw-)'",
    '})',
    'Write-Output $items.Count',
  ].join(';');
  const result = cp.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8', windowsHide: true, timeout: 30000,
  });
  const count = Number.parseInt(String(result.stdout || '').trim(), 10);
  return Number.isFinite(count) ? count : -1;
}

module.exports = { stopRuyiTestBrowsers, countRuyiTestBrowsers };
