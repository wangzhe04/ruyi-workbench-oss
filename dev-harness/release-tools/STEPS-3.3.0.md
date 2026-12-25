# 如意工作台 3.3.0 发布步骤

写于 2026-12-25，照 3.2.1 的做法（RUNBOOK.md、LEDGER.md）。
2026-12-25 用编出来的数据在 `int/3.3`（3e719195c，删减片 7 尚未合入）上演练过一遍：第 2、9 步和第 12 步里不联网的部分照实跑过，证据脚本、发布门、release-dryrun（本机）通过。
**没有演练**：推送和 GitHub 全量、build330.ps1、两轮验收和冒烟、ci-reg.cjs、正式搜索测试的 run/time/pairs、PR、发布。
标 `PS` 的在 Windows PowerShell 里跑，标 `Bash` 的在 Git Bash 里跑。`<DAY>` = `YYYYMMDD`，`<DATE>` = `YYYY-MM-DD`，`<P>` = 冻结的产品提交，`<E>` = 证据提交。
3.3 的发布树定为 `C:/ry/w33`（分支 `release/3.3.0`），打包树仍是 `C:\ry\pack\wb`。脚本里写死了这两个路径。

## 和 3.2.1 不一样的地方

1. 会话搜索要做一次新的正式测试（第 7 步）。题目在 `<题库文件(不在仓库里,由维护者自己保管并带走)>`，**任何人、任何代理都不要打开**，只把路径交给脚本。
2. `release-gates.json` 多一行 `SR2-groups`；SR2 仍是 `failed`，加 `replacedBy`。**没有例外、没有签字文件**。所以 `prepare-evidence.cjs gates` 不能用，改用 `decision330.cjs`。
3. 发布说明里必须同时出现 `SR2` 和 `SR2-groups`（门按这两个词检查）。门认不出只写了 `SR2-groups` 的说明（里面就含 `SR2` 三个字），所以要人看一眼两份说明确实写着原指标 SR2 没有达到。
4. **组件管理器 0.1.3 和扫描件识字 0.1.0 要先于或同时于 3.3.0 发布**：如意的设置页、手册、README 和发布说明都点了名。
5. 两轮验收的旧版：第一轮默认 v3.0.1 源码，第二轮是公开发布的 3.2.1 slim 包。
6. CHANGELOG 里已有「未发布」一节，`freeze330.py` 用发布说明的内容**整节替换**它。
7. `int/3.3` 里的版本号还是 3.2.0（合并 v3.2.1 时特意保留的），所以脚本打印的是 `version 3.2.0 -> 3.3.0`，末尾「still naming」列的也只是写着 3.2.0 的地方，不用改。

## 0. 开工前（全部满足才往下走）

- [ ] `claude/w33-gate-small`（fbdec155e：发布门与量具的四处小修）经复核并合进 `int/3.3`。它改了量具摘要，**必须在冻结题目之前**。
- [ ] `claude/w33-removal` 已做完（片 7 之前不能发布）、经独立复核，并合进 `int/3.3`。其他要进 3.3 的分支（扫描件提示 `claude/w33-scan-words` 等）已合或明确不进。
- [ ] 合进删减以后，三个记忆相关文件有没有变：
  `Bash: git -C C:/ry/mtest diff --stat v3.2.1 int/3.3 -- ruyi-workbench/app/src/06hc-memory-semantic.js`
  应为空。若有变化，**先**扩 `dev-harness/search-groups/search-groups-memory.cjs` 的比较范围并复核（冻结题目之后再改任何量具文件，题目就作废了）。
- [ ] 发布说明草稿 `notes/v3.3.0.draft.md`、`_EN` 经人看过；两处以上的 `[REMOVAL: check at the end]` 逐段对照合并后的程序核对、删掉标记；另存为 `notes/v3.3.0.md`、`notes/v3.3.0_EN.md`。`[SEARCH FIGURES]`、`@@SLIM@@`、`@@FULL@@`、`@@QA@@` 留着。
- [ ] 组件仓：`component-manager-v0.1.3`（和扫描件识字 0.1.0）的发布包、说明已备好。它们的说明里还有 `@SIZE@`、`@SHA@` 和待补的实测行。
- [ ] C: 至少 20 GB 空闲。

## 1. 建发布树

```bash
git -C C:/ry/mtest worktree add -b release/3.3.0 C:/ry/w33 int/3.3
```
通过条件：`git -C C:/ry/w33 status --porcelain` 无输出。

## 2. 版本号和文档，冻结产品提交 P

```bash
cd C:/ry/w33
node C:/ry/release/set-workbench-version.js C:/ry/w33 3.3.0
python C:/ry/release/freeze330.py C:/ry/w33 <DATE>
node dev-harness/module-dependency-graph.js --write
node dev-harness/route-inventory.js
node dev-harness/architecture-contract-snapshots.js --write
node dev-harness/facts-generate.js
```
前两条命令加起来几秒，重算四条约 10 秒。改动应正好是 12 个文件（和 3.2.1 的版本提交同一组）：CHANGELOG、两份 README、两份 docs/README、两份发行说明、facts.json、00-boot.js、server.js、package.json、package-lock.json。

**人要看的**：`git diff CHANGELOG.md`。「未发布」整节被发布说明顶掉，节里有而说明里没有的内容会消失，逐条对一遍。演练用的是早一版草稿，草稿在 11:04 又改过；对新草稿按关键词查，这几条仍找不到：Word 里搜到的字说明在哪个标题下；长 PDF 搜索省内存（600 页的一份 3 GB→100 MB 以内）；「PDF 文本汇总」会读扫描件；读扫描 PDF 时说哪几页没有文字；设置和手册写明组件从哪里下载、怎样安装。要不要写进说明由人定。
另看 README 里「工作数据加密」那一条：删减合入后应是「已取消」。

然后检查：

```bash
node dev-harness/syntax-gate.js
node ruyi-workbench/app/build.js --check
node --test "dev-harness/unit/*.test.js"
node C:/ry/run-suites.js C:/ry/w33 5 600 're:\.static\.e2e\.js$'
git add -A && git commit
```
静态件共 99 组：2 路约 3.5 分钟，其中 `scheduled-playbooks-r6.static` 单跑就要 5 分钟以上（所以超时给 600 秒，不是 60）。全量单测在机器同时有别人跑测试时很慢（演练时 2 路跑了 70 分钟仍没跑完，且出现过红：`auto-exec-egress-gate` 两条超了耗时上限；`media-image-linear-support` 也红过：测试里写死 5 秒期限，机器满载时超时（`privacy.image_expired`），期限放宽后 23 条全过。`walk-tools` 单件要 5 分钟以上）。要在安静机器上跑；红件单独复跑，最终以第 3 步的 `windows-unit` 为准。冻结提交上发布门本身是拒绝的（证据还是 3.2.1 的），属预期。
通过条件：全绿（发布门相关的红要等到第 9 步的证据提交）。提交号就是 `<P>`。

## 3. GitHub 全量

```bash
git -C C:/ry/w33 push origin release/3.3.0
node C:/ry/ci-wait.js <P>
```
通过条件：`windows-unit`、8 个 `e2e-part`、`linux-static`、`acc-smoke` 全绿。`release-dryrun` 在证据提交之前是红的。
改了代码就是新的 P：回到这一步，第 4 步以后全部重做。

## 4. 打包（机器上不要有别的重活）

```powershell
git -C C:\ry\pack\wb fetch origin
git -C C:\ry\pack\wb checkout -f --detach <P>
git -C C:\ry\pack\wb clean -fd
git -C C:\ry\pack\wb status --porcelain      # 必须无输出
powershell -NoProfile -ExecutionPolicy Bypass -File C:\ry\release\build330.ps1 -Variant slim *> C:\ry\out\build330-slim.log
powershell -NoProfile -ExecutionPolicy Bypass -File C:\ry\release\build330.ps1 -Variant full *> C:\ry\out\build330-full.log
```
slim 约 1.5 分钟，full 约 6 分钟（3.2.1 的读数）。日志是 UTF-16，用 `Get-Content C:\ry\out\build330-slim.log -Tail 3` 看。
通过条件：两份日志末尾都有 `DONE`，之前有 `package sources: N files compared, 0 wrong`。此后 `ruyi-workbench/` 一个字节都不能再改。

## 5. 两轮验收和冒烟

```bash
bash C:/ry/release/chain330.sh <P>
```
约 50 分钟（两轮各约 23 分钟，冒烟各半分钟）。脚本现在遇到下面任何一种就打印 `chain330 STOP: ...` 并以 1 退出：没给 `<P>`、打包树不在 `<P>` 或不干净、缺 ZIP、第一轮没有以 `ALL DONE` 结束（原来这种情况第二轮会一直干等）。开始前 `C:\ry\pack\qa330`、`qa330b`、`sm330-slim`、`sm330-full` 都不能存在。
通过条件：命令退出 0；`C:/ry/out/accept330.final.txt` 末行 `ALL DONE`（含两个 load smoke 退出 0）；`C:/ry/out/accept330b.txt` 里 `second acceptance exit 0`。
第二轮之前核对 `C:\ry\publish321\Ruyi-v3.2.1-slim.zip` 与同目录 `SHA256SUMS` 一致。

## 6. 回归证据

```bash
node C:/ry/release/ci-reg.cjs <P> C:/ry/out/reg330
```
通过条件：每个作业都是 success，目录里有 4 个日志和 `source.json`。`C:/ry/out/reg330` 不能已存在。脚本用本机 git 保存的 GitHub 登录读作业日志，由有权限的人运行。

## 7. 会话搜索的正式测试（只跑一次，约 3 小时，另加计时）

前提：被测程序就是 P 打出的包；`search-groups.cjs`、`search-groups-measure.cjs`、`search-groups-memory.cjs` 已定稿；机器安静。
两个包：新包用验收解开的 `C:\ry\pack\qa330\slim`；3.2.1 用公开 slim 包解到 `C:\ry\sg330\before`。公开包里没有外层目录（`app\server.js` 就在顶层），它的 server.js 与量具里钉的 `40f0063f…` 一致（已核对）。

```powershell
New-Item -ItemType Directory C:\ry\sg330\before
tar.exe -xf C:\ry\publish321\Ruyi-v3.2.1-slim.zip -C C:\ry\sg330\before
Set-Location C:\ry\w33
$PKG='C:\ry\pack\qa330\slim'; $OLD='C:\ry\sg330\before'
$F='docs\optimization-plan\evidence\semantic-retrieval-20261116\v330-search-groups-<DAY>'
node dev-harness\search-groups\search-groups.cjs freeze $PKG <题库文件> $F
node dev-harness\search-groups\search-groups.cjs run    $PKG $F
cmd /c start /b /wait /affinity 3 node dev-harness\search-groups\search-groups.cjs time $PKG $F
node dev-harness\search-groups\search-groups.cjs pairs  $PKG $OLD $F
node dev-harness\search-groups\search-groups-memory.cjs $PKG $F
node dev-harness\search-groups\search-groups.cjs receipt $PKG $F
```
| 步 | 通过条件 |
|---|---|
| freeze | 打印 `frozen: N questions`。被拒（题目用过、每个方向少于 128、没聊过的少于 48）就停，找出题人。出错信息可能带出题目原文，不要转贴 |
| run | 退出 0。**只能跑一次**；失败后不能用同一批题调任何东西 |
| time / pairs / memory | 每个程序各一次，不许重测取好看的 |
| receipt | 最后一行 `passed: true`，写出 `$F\acceptance.json`。`claude/w33-gate-small` 合入前**没过时退出码也是 0**（合入后是 1），看这一行和它前面的表 |

- `$F\material.json` 是题目本身的副本：**不要打开，不要提交**（门不需要它）。`claude/w33-gate-small` 合入前它没有被 `.gitignore` 挡住，`git add docs` 会把它带进去，第 9 步的命令已排除它。
- memory 这一步演练时照实跑过：约 50 秒，3000 例、不同 0、`memoryModuleUnchanged: true`。
- 动手前看一眼计时的启动方式给没给到 2 个处理器：`time.json` 里 `machine.processors` 必须是 2，否则门拒绝，而同一程序不许重测。
- 之后程序若有改动：`repeat` → `time` → `pairs` → memory → `receipt`，结果必须逐条相同。
- 没过：停下报告用户。门没有例外。

## 8. 证据草稿、复核清单、PR 正文

```bash
cd C:/ry/w33
node C:/ry/release/prepare-evidence.cjs collect --repo C:/ry/w33 --commit <P> --qa C:/ry/pack/qa330 --slim-smoke C:/ry/pack/sm330-slim/summary.json --full-smoke C:/ry/pack/sm330-full/summary.json --reg C:/ry/out/reg330 --out C:/ry/pack/evidence/330
```
（输出目录必须是新的，上级目录要在。它顺带写的 `known-limitations.draft.json` 3.3 用不上。）

手写三样：
- `C:/ry/release/notes/v3.3.0.checks.md`、`v3.3.0.checks_EN.md`：复核和手工试过什么，每行以 `- ` 开头。
- `C:/ry/release/pr-3.3.0.md`：照 `pr-3.2.1.md`，只留 `@@P@@`、`@@REG@@`、`@@QA@@` 三处空位。「Known limit」一段要重写（3.3 没有例外，写 SR2 未达到、由 SR2-groups 接替）。

## 9. 填数、绑定、证据提交 E

```bash
cd C:/ry/w33
python C:/ry/release/fill330.py C:/ry/pack/evidence/330 C:/ry/w33/docs/optimization-plan/evidence/semantic-retrieval-20261116/v330-search-groups-<DAY>/acceptance.json <DAY>
node C:/ry/release/decision330.cjs <P> C:/ry/pack/evidence/330 docs/optimization-plan/evidence/semantic-retrieval-20261116/v330-search-groups-<DAY>/acceptance.json <DAY>
node dev-harness/lib/semantic-release-gates.cjs
```
三条各几秒。通过条件：门退出 0，输出含 `"replacedGates":["SR2: failed, replaced by SR2-groups"]`。
`decision330.cjs` 会把 SR2 行自己写在 `acceptance` 里的那份正式结果同时列进该行的 `evidence`：门要求它在那里，`int/3.3` 的 `release-gates.json` 原来没列（演练时原脚本因此被门拒绝），`claude/w33-gate-small` 补上了。
`fill330.py` 要重跑：先 `git checkout -- docs/release-notes`。`decision330.cjs` 要重跑：先 `git checkout -- docs/optimization-plan/evidence/semantic-retrieval-20261116/release-gates.json`，再删掉它建的 `v330-windows-<DAY>`。
读一遍两份最终说明。之后改说明要先还原 `release-gates.json`、删掉 `v330-windows-<DAY>`，再跑 `decision330.cjs`。

```bash
git add CHANGELOG.md docs ':(exclude)**/material.json'
git diff --cached --name-only | grep material.json   # 必须无输出
git commit
git diff --stat <P> HEAD -- ruyi-workbench      # 必须为空
git push origin release/3.3.0
```

（可选）推之前在本机做一遍 `release-dryrun`，约 100 秒。必须在 PowerShell 里跑（Git Bash 的 GNU tar 会让打 ZIP 失败）；把 `USERPROFILE` 换成临时目录，否则它的 A5 一项会读你真实的数据目录配置：

```powershell
Set-Location C:\ry\w33
Copy-Item -Recurse C:\ry\pack\wb\ruyi-workbench\node_modules ruyi-workbench\
$env:PATH="$env:WINDIR\System32;$env:WINDIR\System32\WindowsPowerShell\v1.0;$env:PATH"
$env:USERPROFILE="$env:TEMP\dryrun-home"; New-Item -ItemType Directory -Force $env:USERPROFILE | Out-Null
$env:PKG_CACHE_PATH='C:\ry\pack\pkg-cache'; $env:npm_config_offline='true'
node dev-harness\release-dryrun.js --pkg --gemma2-profile C:\ry\pack\gemma-profile
```
通过条件：`RELEASE-DRYRUN: ALL PASS`（`A1 Full: SKIP` 正常）。做完关掉这个窗口（环境变量改过了）。

## 10. 先发组件

组件管理器 0.1.3（含扫描件识字 0.1.0）由组件仓按它自己的做法发布。通过条件：
```bash
node C:/ry/release/verify-published.js wangzhe04/ruyi-toolbox component-manager-v0.1.3 <zip> <其他发布文件>
```
扫描件识字是否另有自己的标签和发布页，发布前和组件线确认（如意的说明只链接到 ruyi-toolbox 的发布页）。

## 11. PR、合并、标签

```bash
node C:/rel-1222/offline/open-pr.js wangzhe04/ruyi-workbench-oss release/3.3.0 master "Ruyi 3.3.0" C:/ry/release/pr-3.3.0.filled.md
node C:/ry/ci-wait.js <E>
node C:/ry/merge-pr.js wangzhe04/ruyi-workbench-oss <PR号> <E> e2e,linux-static,acc-smoke,release-dryrun
git -C C:/ry/w33 fetch origin
git -C C:/ry/w33 tag -a v3.3.0 -m "Ruyi 3.3.0" origin/master
git -C C:/ry/w33 push origin v3.3.0
```
通过条件：四项必过全绿，且第二轮验收已通过；合并用 merge commit（证据点名 P，不能 squash）。

## 12. 发布和核对

```powershell
New-Item -ItemType Directory C:\ry\publish330
foreach($k in 'full','slim'){ Copy-Item "C:\ry\pack\wb\ruyi-workbench\dist\Ruyi-$k.zip" "C:\ry\publish330\Ruyi-v3.3.0-$k.zip" }
Get-ChildItem C:\ry\publish330\*.zip | Sort-Object Name | % { "$((Get-FileHash $_).Hash.ToLower())  $($_.Name)" } | Set-Content -Encoding ascii C:\ry\publish330\Ruyi-v3.3.0-SHA256SUMS.txt
python C:\ry\release\body330.py
```
`body330.py` 拿校验和与第二轮验收 `qa330b\validation.json` 里的比。然后先试后发：
```bash
cd C:/ry/w33
node dev-harness/publish-github-release.js --dry-run --tag v3.3.0 --title "如意 Ruyi 3.3.0" --notes C:/ry/release/body-3.3.0.md --asset C:/ry/publish330/Ruyi-v3.3.0-SHA256SUMS.txt --asset C:/ry/publish330/Ruyi-v3.3.0-slim.zip --asset C:/ry/publish330/Ruyi-v3.3.0-full.zip
# --dry-run 要求标签已在远端；核对它打印的提交和三个文件大小，再去掉 --dry-run 跑一次
node C:/ry/release/verify-published.js wangzhe04/ruyi-workbench-oss v3.3.0 C:/ry/publish330/Ruyi-v3.3.0-slim.zip C:/ry/publish330/Ruyi-v3.3.0-full.zip C:/ry/publish330/Ruyi-v3.3.0-SHA256SUMS.txt
```
通过条件：三行都是 `OK`。标题照 3.2.1 发布页的写法核对一下。

## 13. 收尾

`int/3.3` 并回 `master`；记台账；清掉 `C:\ry\sg330\before` 和不用的检出。
