'use strict';

const cp = require('child_process');

// Chromium may leave breakaway utility processes behind after taskkill /T. Those processes keep the
// temporary profile locked and, across the full suite, eventually prevent new Node/Edge processes from
// starting. Match only Ruyi-owned test profiles; never touch a user's normal browser profile.
// With a folder: every browser on it. Without one: only what nobody drives any more, on the whole computer -
// the test that started the browser is gone (or the browser itself is, and its helpers are left). Several
// worktrees run their tests at the same time, and a run that begins must not close the browsers of another.
// within: look only at processes that name this folder (for a test of this choice, which has to leave the computer alone).
function stopRuyiTestBrowsers(profileDir = '', within = '') {
  if (process.platform !== 'win32') return 0;
  const script = [
    "$needle=[Environment]::GetEnvironmentVariable('RUYI_TEST_BROWSER_PROFILE')",
    "$within=[Environment]::GetEnvironmentVariable('RUYI_TEST_BROWSER_WITHIN')",
    '$count=0',
    'for($pass=0;$pass -lt 3;$pass++){',
    '  $all=@(Get-CimInstance Win32_Process)',
    "  $items=@($all | Where-Object { $_.Name -eq 'msedge.exe' -or $_.Name -eq 'chrome.exe' } | Where-Object {",
    '    if(-not $_.CommandLine){ return $false }',
    "    if($needle){ return $_.CommandLine.Contains($needle) }",
    "    if($within -and -not $_.CommandLine.Contains($within)){ return $false }",
    "    return $_.CommandLine -match '--user-data-dir=.*[\\\\/](?:ruyi-|wcw-)'",
    '  })',
    '  if(-not $needle -and $items.Count){',
    '    $born=@{}; foreach($p in $all){ $born[[int]$p.ProcessId]=$p.CreationDate }',
    // One folder, whatever stands behind it: the browser has the address of the page there, its helpers have not. With a blank in the path
    // the whole argument is in quotes (node writes it so) or only the folder (the browser does, for its helpers).
    "    $dir={ if($args[0] -match '\"--user-data-dir=([^\"]+)\"|--user-data-dir=\"([^\"]+)\"|--user-data-dir=(\\S+)'){ ([string]$Matches[1]+$Matches[2]+$Matches[3]).TrimEnd('\\','/').ToLower() } else { '' } }",
    '    $driven=@{}',
    // The browser itself has no --type=. A parent that is younger than it only has the old number again.
    "    foreach($p in $items){ if($p.CommandLine -notmatch '\\s--type='){ $from=$born[[int]$p.ParentProcessId]; if($from -and $from -le $p.CreationDate){ $driven[(& $dir $p.CommandLine)]=1 } } }",
    '    $items=@($items | Where-Object { -not $driven.ContainsKey((& $dir $_.CommandLine)) })',
    '  }',
    '  if(-not $items.Count){ break }',
    '  $count += $items.Count',
    '  $items | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
    '  Start-Sleep -Milliseconds 100',
    '}',
    'Write-Output $count',
  ].join(';');
  const result = cp.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    env: { ...process.env, RUYI_TEST_BROWSER_PROFILE: String(profileDir || ''), RUYI_TEST_BROWSER_WITHIN: String(within || '') },
  });
  const count = Number.parseInt(String(result.stdout || '').trim(), 10);
  return Number.isFinite(count) ? count : 0;
}

// 107-F9b：只数、不杀。run-all 收工时报一句「本机还剩几个 Ruyi 测试 profile 的浏览器」—— 每件都按自己的
// 临时根收尸之后，这个数应当是 0；不是 0 就说明有夹具的 profile 没落在自己的根里（或它自己没收尸），
// 漏出来的会一路攒到下一轮 run-all 开头的全局收尸。判据与上面不传目录时的那条正则逐字相同。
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
