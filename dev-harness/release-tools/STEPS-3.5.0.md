# 如意工作台 3.5.0 发布步骤

照 3.4.0 的做法。**每一步都要维护者先说了「发布」才走到第 2 步（推 `release/…`）以后。** `<P>` 是冻结的产品提交，`<DAY>` 是 YYYYMMDD，`<DATE>` 是 YYYY-MM-DD，`<E>` 是证据提交。
3.4.0 的文件一个都不改：新东西都叫 350（`qa350`、`qa350b`、`sm350-*`、`publish350`、`wb350`、`sg350`）。

## 和 3.4.0 不一样的地方

1. **搜索这回真的动过三处**：`13ap-session-fulltext-index.js`、`13as-session-fulltext-consumers.js`、页面的 `session-search-state.js`。所以不能再说「逐个文件相同」，要靠「700 题每题结果都一样」。2026-12-28 用 3.5 的试打包答过一遍：**700 题，0 题不同，9,581 段**。冻结后还要在正式包上再答一遍（第 5 步）。
2. `same-search350.cjs` 只列出哪些文件变了，不会拦人；拦人的是第 5 步的比较。
3. 发布分支现在叫 `claude/w35-release`，推它不会触发 GitHub 的全量。发布前想先看 GitHub 会不会红：从它开一个试验分支，把分支名加进 `e2e.yml` 的 `push.branches` 再推，用完删掉（12-29 就是这样提前抓到四处）。
4. `repeat` 仍从 6a4d649e7 的检出里跑（`C:/ry/sg340/measure`），理由同 3.4.0。
5. 第二轮验收的旧版是公开的 3.4.0 slim（`C:/ry/publish340`），脚本自己核对校验和。
6. 电脑忙时不开始，同 3.4.0。

## 0. 冻结之前要有的

- [x]（2026-12-29，`89f54a945`；再动就重来）`claude/w35-collect` 的最后改动已合进 `claude/w35-release`（合并后跑 `release-tools/regen.sh C:/ry/w35 "…"`）。
- [x] 单元、静态、整套流程都绿（各在哪个提交上，见 177 号文第三节）。
- [x] `notes/v3.5.0.checks.md`、`_EN` 看过；`pr-3.5.0.md` 写好（里面有 `@@P@@`、`@@REG@@`、`@@QA@@` 三处）。
- [ ] 只有人能试的（见最后一节）：试过就改说明，没试就照现在写的。

## 1. 冻结 P（约 5 分钟）

```bash
cd C:/ry/w35 && git status --porcelain            # 无输出，分支 claude/w35-release
python C:/ry/release/date350.py C:/ry/w35 <DATE>
node dev-harness/syntax-gate.js && node ruyi-workbench/app/build.js --check && node dev-harness/facts.static.e2e.js | tail -1
node C:/ry/release/same-search350.cjs C:/ry/w35 HEAD | tail -1      # 37 places, 3 changed
git commit -am "docs: the day of 3.5.0"           # 这个提交就是 <P>
```
若 `claude/w35-collect` 又动了：先合并，重算生成物，再从头做这一步。

## 2. 推送，GitHub 全量（约 45 到 60 分钟，和第 3 步同时）

```bash
git push origin claude/w35-release:release/3.5.0
node C:/ry/release/gh-wait.js <P> wangzhe04/ruyi-workbench-oss 90
```
通过条件：`windows-unit`、8 个 `e2e-part`、`linux-static`、`acc-smoke` 全绿；`release-dryrun` 这时是红的，正常（所以它最后打印的不是 ALL GREEN）。

## 3. 打包（约 10 分钟：slim 1.5，full 8.5）

```bash
bash C:/ry/release/build-both350.sh <P> check     # 两行 READY
bash C:/ry/release/build-both350.sh <P>
```
通过条件：两次 `exit 0`，每次有 `DONE` 和 `package sources: … 0 wrong`，日志 `C:/ry/out/build350-*.log` 里有 `The icon stands in Ruyi.exe, RuyiDesktop.exe, RuyiTower.exe`。此后 `ruyi-workbench/` 一个字节都不能改。

## 4. 两轮验收和冒烟（约 65 分钟：第一轮 32，冒烟 2，第二轮 27）

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\ry\release\quiet350.ps1'     # 现在静不静
bash C:/ry/release/chain350.sh <P>
```
通过条件：退出 0；`C:/ry/out/accept350.final.txt` 末行 `ALL DONE`，`C:/ry/out/accept350b.txt` 有 `second acceptance exit 0`。第二轮的旧版是公开的 3.4.0 slim，脚本自己核对校验和。
**这时电脑上不要有别的活，低优先级的也不行。** 处理器满着时，低优先级的活也会拖慢流程：2026-12-29 试演时旁边跑着低优先级的引擎测试，`privacy-gateway` 平时 63 秒，那次过了 120 秒的上限（每一条检查都过了），整轮算没过。空闲时重跑，两个包各 24 条一次全过。`quiet350.ps1` 现在也看所有程序加起来的占用，超过 60% 就等。
任何一条流程要第二次才过，这一轮就算没过。只有第二轮红：先看 `load350b.log`；把 `C:/ry/pack/qa350b` 改名留着，再 `bash C:/ry/release/chain350.sh <P> second`，说明里写明重跑过。改了产品就是新的 P，从第 1 步重来。

## 5. 搜索（约 45 分钟：repeat 35，计时 4，比快慢 2，其余 2）

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\ry\release\search350.ps1' -P <P> -CheckOnly    # questions fit, measure fits, package fits
powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\ry\release\search350.ps1' -P <P> | tee C:/ry/out/search350.txt
```
要等第一轮验收解开 `qa350/slim`；不要和验收同时跑。
通过条件：`700 questions, 0 with another result, 9581 passages (then 9581)`；末行 `SEARCH DONE`。它前面的 `passed False; problems: automatic memory was not compared…` 是预期的，只许有这一条。
有任何一题不同：停下，不要重跑来碰运气；那就要新题。题目文件只传路径，不要打开，不要提交。

## 6. 回归证据（约 2 分钟，第 2 步绿了以后）

```bash
node C:/ry/release/ci-reg.cjs <P> C:/ry/out/reg350
cd C:/ry/w35 && node C:/ry/release/prepare-evidence.cjs collect --repo C:/ry/w35 --commit <P> --qa C:/ry/pack/qa350 --slim-smoke C:/ry/pack/sm350-slim/summary.json --full-smoke C:/ry/pack/sm350-full/summary.json --reg C:/ry/out/reg350 --out C:/ry/pack/evidence/350
```

## 7. 填说明、绑定、证据提交 E（约 5 分钟）

```bash
cd C:/ry/w35
python C:/ry/release/fill350.py C:/ry/pack/evidence/350 <DAY>
node C:/ry/release/decision350.cjs <P> C:/ry/pack/evidence/350 <DAY>
node dev-harness/lib/semantic-release-gates.cjs                     # "passed":true
git add docs CHANGELOG.md && git diff --cached --name-only | grep material.json      # 必须无输出
git commit -m "release: evidence and final notes of Ruyi 3.5.0"
git diff --stat <P> HEAD -- ruyi-workbench                          # 必须为空
git push origin claude/w35-release:release/3.5.0
```
重跑 fill：先 `git checkout -- docs/release-notes`。重跑 decision：先 `git checkout -- docs/optimization-plan/evidence/semantic-retrieval-20261116/release-gates.json`，删掉它建的 `v350-windows-<DAY>`。两份说明各读一遍再提交。

## 8. 先发组件管理器 0.1.6 和动作引擎 2.4

3.5.0 的说明点了名的组件，要先于或同时于 3.5.0 发出去。两边共用同一个 `ruyi_compute.py`，一起发。包都打好了，两个脚本各自走完：推发布分支、开 PR、等检查、合并、打标签、上传、逐个文件比对。哪一步不对就停在哪一步。
```bash
# 先只看不动，两行都要 READY
bash C:/ry/release/publish-cm016.sh check
bash C:/ry/release/publish-motion240.sh check
# 再真的发
bash C:/ry/release/publish-cm016.sh
bash C:/ry/release/publish-motion240.sh
```
要 `C:/ry/w35`（第 1 步的检出）里的 `publish-github-release.js`；放在别处就设 `RY_TREE`。引擎的代码再动过，就要照 `dev/release/build-motion.sh` 重新打包，并把提交号写进输出目录的 `COMMIT.txt`。

## 9. PR、合并、标签（E 的全量约 45 到 60 分钟，其余 5 分钟）

```bash
node C:/ry/release/open-pr.js wangzhe04/ruyi-workbench-oss release/3.5.0 master "Ruyi 3.5.0" C:/ry/release/pr-3.5.0.filled.md
node C:/ry/release/gh-wait.js <E> wangzhe04/ruyi-workbench-oss 90
node C:/ry/release/merge-pr.js wangzhe04/ruyi-workbench-oss <PR号> <E> e2e,linux-static,acc-smoke,release-dryrun
git fetch origin && git tag -a v3.5.0 -m "Ruyi 3.5.0" origin/master && git push origin v3.5.0
```
用 merge commit，不能 squash：证据点名 P。

## 10. 发布和核对（约 10 分钟，看上传速度）

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\ry\release\public350.ps1'
python C:/ry/release/body350.py
cd C:/ry/w35; A=C:/ry/publish350/Ruyi-v3.5.0
node dev-harness/publish-github-release.js --dry-run --tag v3.5.0 --title "如意 Ruyi 3.5.0" --notes C:/ry/release/body-3.5.0.md --asset $A-SHA256SUMS.txt --asset $A-slim.zip --asset $A-full.zip
# 核对它打印的提交和三个大小，去掉 --dry-run 再跑一次
node C:/ry/release/verify-published.js wangzhe04/ruyi-workbench-oss v3.5.0 $A-slim.zip $A-full.zip $A-SHA256SUMS.txt
```
通过条件：三行 `OK`。

## 11. 收尾

`master` 并回之后的开发线；记台账。以后可删：`C:/ry/pack/try350`、`C:/ry/w350-check`、`C:/ry/sg350`、`C:/ry/pack/tmp350-*`（检出用 `git worktree remove`）。

## 只有人能试的

用打好的 Full 包，解到一个新文件夹，在 PowerShell 里：`$env:RUYI_HOME="$env:TEMP\ruyi-try350"; .\Start-Workbench.cmd`。数据是另一份，不碰现在用的如意；但桌面组件会更新成 3.5 的，这台电脑上别的如意也用它。

**停止键（约 5 分钟）**
1. 打开记事本，让如意「在记事本里打一段 500 字的文字」。
2. 它打字时，记事本在最前面，按 Ctrl+Alt+Esc。
3. 应当：马上停手；如意页面上方出现「让它继续」；线程里写着「你按了停止键」；Ctrl、Alt 没有卡住（随便打几个字看看）；剪贴板还是原来的内容。
4. 点「让它继续」，再让它打一句，应当又能动。

**两块屏幕（约 10 分钟，缩放不同最好，例如 150% 和 100%）**
1. 把计算器放到副屏，让如意「点计算器上的 7、加、5、等于」。应当点中，显示 12，没有多点。
2. 把副屏排到主屏左边，再做一遍。
3. 让如意截副屏的图，图里应当就是副屏。
4. 它动手前改一下副屏的缩放，它应当先重新看，不会点错地方。

试过以后要改的地方：两份发行说明的「已知限制」第 1 条和「没有覆盖」一行，README 两份的「3.5 的已知限制」，`notes/v3.5.0.checks*.md`，`pr-3.5.0.md` 的 Not tested。要在第 1 步之前改。
