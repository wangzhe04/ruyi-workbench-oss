# search350.ps1 <product commit P> [-CheckOnly] - the conversation search of 3.5.0 against the formal test of 3.3.0 (26 December 2026, second attempt).
# Three files of the search have changed since then (same-search350.cjs names them), so the results have to be shown to be the same. On the packed program:
#   repeat   the same sealed questions once more: every one of the 700 has to give the same result, and the first group is measured anew (about 35 min)
#   time     the speed, on two processors (about 4 min)       pairs   against 3.2.1 (about 2 min)       memory  the scorer of automatic memory (1 min)
#   module   the whole module of automatic memory (memory-module.cjs, half a minute): 06hc has changed, the gate knows this comparison since 3.4.0
#   receipt  acceptance-<digest>.json. It says passed: False with ONE problem, "automatic memory was not compared": expected, the module answers it.
# MUST BE TRUE BEFORE IT RUNS:
#   - both packages are built; the first round of the acceptance has unpacked the slim one (C:\ry\pack\qa350\slim). Or give RY_PKG another unpacked slim.
#   - a quiet computer for time and pairs: the script writes C:\ry\out\STRICT before them and waits (quiet350.ps1).
# repeat runs from a checkout of the commit of the 3.3.0 test (6a4d649e7), because the test library is filled with the public documents of the checkout
# and two of them are the 3.3.0 notes: from the 3.5.0 tree the library would be another one and hundreds of results would differ.
# The sealed questions are copied by path and never printed. Output that could hold one stays in the log files C:\ry\out\search350-*.log.
param([Parameter(Mandatory)][string]$P, [switch]$CheckOnly)
$ErrorActionPreference = 'Continue'; $Ry = if ($env:RY_ROOT) { $env:RY_ROOT.Replace('/', '\') } else { 'C:\ry' }
foreach ($n in 'SystemRoot','ComSpec') { $v = [Environment]::GetEnvironmentVariable($n); [Environment]::SetEnvironmentVariable($n, $null); [Environment]::SetEnvironmentVariable($n, $v) }
$env:PATH = "$env:WINDIR\System32;$env:WINDIR;$env:WINDIR\System32\WindowsPowerShell\v1.0;$env:PATH"
. "$PSScriptRoot\quiet350.ps1"
$PKG = if ($env:RY_PKG) { $env:RY_PKG } else { "$Ry\pack\qa350\slim" }; $OLD = "$Ry\sg330\before"; $TREE = "$Ry\w35"; $THEN = "$Ry\sg340\measure"
$E = 'docs\optimization-plan\evidence\semantic-retrieval-20261116\v330-search-groups-20261226-second'; $F = "$TREE\$E"; $G = 'dev-harness\search-groups\search-groups.cjs'
function Stop-With($text) { "search350 STOP: $text"; exit 1 }
foreach ($d in $OLD, $F) { if (-not (Test-Path $d)) { Stop-With "$d is missing" } }
if (-not (Test-Path "$THEN\$G")) { & git -C $TREE worktree add -q --detach $THEN 6a4d649e7 }
if ((& git -C $THEN rev-parse HEAD) -ne (& git -C $TREE rev-parse '6a4d649e7^{commit}') -or (& git -C $THEN status --porcelain)) { Stop-With "$THEN is not the clean commit 6a4d649e7" }
if ((& git -C $TREE rev-parse HEAD:ruyi-workbench) -ne (& git -C $TREE rev-parse "${P}:ruyi-workbench")) { Stop-With "w35 does not hold the product of $P" }
if (-not (Test-Path "$F\material.json")) { Copy-Item "$Ry\w33\$E\material.json" "$F\material.json" }   # ignored by git
Set-Location $TREE
$state = & node -e "const f=require('fs'),c=require('crypto'),p=require('path'),m=require('./dev-harness/lib/search-groups-measure.cjs'),d=process.argv[1],z=JSON.parse(f.readFileSync(p.join(d,'freeze.json')));const q=c.createHash('sha256').update(f.readFileSync(p.join(d,'material.json'))).digest('hex')===z.materialSha256,u=z.measureSha256===m.measureDigest();const g=process.argv[2];let k='no package';try{k=f.readFileSync(p.join(g,'app/server.js')).equals(f.readFileSync('ruyi-workbench/app/server.js'))?'package fits':'OTHER PACKAGE'}catch{}console.log([q?'questions fit':'OTHER QUESTIONS',u?'measure fits':'OTHER MEASURE',k,m.productDigest(f.readFileSync('ruyi-workbench/app/server.js','utf8'),f.readFileSync('ruyi-workbench/app/'+m.PAGE_RULES,'utf8')).slice(0,12)].join(', '))" $F $PKG
"$state"
if ($state -match 'OTHER') { Stop-With 'something does not belong together' }
if ($CheckOnly) { 'READY search350'; exit 0 }
if ($state -match 'no package') { Stop-With "no unpacked package in $PKG" }
$short = $state.Split(' ')[-1]
function Step($name, $action) { $w = [Diagnostics.Stopwatch]::StartNew(); & $action *> "$Ry\out\search350-$name.log"; $x = $LASTEXITCODE
  '{0:HH:mm} {1} exit {2}, {3:n0} min' -f (Get-Date), $name, $x, $w.Elapsed.TotalMinutes; if ($x -ne 0 -and $name -ne 'receipt') { Remove-Item "$Ry\out\STRICT" -ErrorAction SilentlyContinue; exit 1 } }
'{0:HH:mm} begin' -f (Get-Date)
Set-Location $THEN; Step 'repeat' { node $G repeat $PKG $F }; Set-Location $TREE
# Told at once whether it was the same: no reason to go on if not.
& node -e "const f=require('fs'),p=require('path'),d=process.argv[1],r=n=>JSON.parse(f.readFileSync(p.join(d,n)));const a=new Map(r('run.json').rows.map(x=>[x.id,x])),b=r('repeat-'+process.argv[2]+'.json');const o=b.rows.filter(x=>{const y=a.get(x.id);return !y||x.error||x.rank!==y.rank||x.related!==y.related||x.digest!==y.digest});console.log(b.rows.length+' questions, '+o.length+' with another result, '+b.passages+' passages (then '+r('run.json').passages+')');process.exit(o.length||b.rows.length!==a.size?1:0)" $F $short
if ($LASTEXITCODE -ne 0) { Stop-With 'not the same results: the 3.3.0 test does not count for this program, new questions are needed' }
Get-Date | Out-File "$Ry\out\STRICT"
try { Wait-Quiet350 } catch { Remove-Item "$Ry\out\STRICT"; Stop-With "$_ (repeat is done; start time, pairs, memory, module, receipt by hand)" }
Step 'time'    { cmd /c start /b /wait /affinity 3 node $G time $PKG $F }
if (-not ((Test-Path "$F\time-$short.json"))) { Remove-Item "$Ry\out\STRICT"; Stop-With "time wrote nothing (start /wait hides its exit code): $Ry\out\search350-time.log" }
Step 'pairs'   { node $G pairs $PKG $OLD $F }
Remove-Item "$Ry\out\STRICT"
Step 'memory'  { node dev-harness\search-groups\search-groups-memory.cjs $PKG $F }
Step 'module'  { node dev-harness\search-groups\memory-module.cjs "$F\memory-module-$short.json" 3000 }
Step 'receipt' { node $G receipt $PKG $F }
$r = Get-Content -Raw "$F\acceptance-$short.json" | ConvertFrom-Json
"receipt: passed $($r.passed); problems: $($r.problems -join ' | ')"
if ($r.passed -or ($r.problems.Count -eq 1 -and $r.problems[0] -eq 'automatic memory was not compared, or decides differently')) { 'SEARCH DONE' } else { Stop-With 'another problem than the expected one' }
