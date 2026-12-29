# release-tools:协调会话用过的发布与合并工具

2026-12-25 从维护者本机搬进仓库,为的是换一台电脑也能出版本。**它们不是测试**:不在任何门里跑,也不进任何发布包。
脚本里没有任何密钥。需要登录 GitHub 的几个(`gh-get.js`、`gh-tail.js`、`ci-reg.cjs`、`merge-pr.js`、`open-pr.js`、`edit-release.js`,
以及调用它们的脚本)运行时向 git 自己的凭据助手要(`git credential fill`),不打印、不落盘。

## 换电脑先设路径

| 环境变量 | 默认 | 是什么 |
|---|---|---|
| `RY_ROOT` | `C:/ry` | 工作根目录:发布工作树 `w33`、打包树 `pack`、产物 `out`、`publish3xx` |
| `REL_ROOT` | `C:/rel-1222` | 打包输入(`inputs/acc`、`inputs/media`、`gemma-profile` 等,清单见 `RUNBOOK.md` 第 2 节;**这些大文件不在仓库里,要另外带走或重新取**) |

除此之外,下面这些是按 3.3.0 / 当时的批次写死的,下一个版本要照改:文件名里的 `330`、版本号、分支名、
`publish-cm013.sh` 与 `publish-motion220.sh` 里的提交和目录、仓库名(`wangzhe04/...`)。正文与注释里出现的 `C:\ry\...` 只是当时的例子。
`publish-*.sh` 调用的发布脚本是仓库里的 `dev-harness/publish-github-release.js`。

## 顺序

出一个工作台版本(细节与每步的前提见 `STEPS-3.3.0.md`;`RUNBOOK.md` 是更早的 RC14 手册,讲打包输入与总流程):

1. **合并**:`merge-line.sh`(合一条完成的线,生成件自动重算)、`merge-many.sh`(连着合几条,末尾推送)、`regen.sh`(只重算生成件并提交)、
   `css-merge.js` + `css-pin.js`(样式指纹冲突时)、`readme-counts.py`(把 facts 的计数写进两份 README)。
2. **冻结前**:`missing.sh`(发布分支漏了哪些提交)、`unit.sh`(单测并给出红件名)、`gh-wait.js` / `gh-get.js`(看 CI)、
   `gh-tail.js`(取某个任务日志末尾)、`unit-fails.py`(从日志里列失败单测)。
3. **改版本号与文档**:`set-workbench-version.js` → `freeze330.py`(发行说明草稿在 `notes/`)。
4. **打包**:`export-worktree.js`(只在试包时用)→ `build330.ps1`(先 slim 后 full,自带 `check-package-sources.js`)→
   `quick-smoke-workbench.js`、`compare-package.py`、`check-cm.py`(查包里有没有个人信息;要拦的词用 `PRIVATE_WORDS`)。
5. **验收**:`chain330.sh <冻结提交>` 依次跑 `accept330.ps1`、`accept330b.ps1`。
6. **证据**:`ci-reg.cjs` → `prepare-evidence.cjs collect` → `fill330.py` → `decision330.cjs`。
7. **发布**:`open-pr.js` → `merge-pr.js` → 打标签 → `publish-github-release.js` → `body330.py` 给出的正文、`edit-release.js` 改已发布正文 →
   `verify-published.js`(公开文件与本地逐字节核对,不需要登录)。

动作引擎与组件管理器:`publish-motion240.sh`、`publish-cm016.sh`(这一次用,先带 `check` 只看不动);`publish-motion220.sh`、`publish-cm013.sh`(以前用过的,作样板);`smoke-motion-package.py` 对解开的引擎包做无模型冒烟。

## 3.5.0 的一套（2026-12-28 加）

步骤在 `STEPS-3.5.0.md`，文件名都带 `350`；PR 正文草稿是 `pr-3.5.0.md`，说明里的检查一节在 `notes/v3.5.0.checks*.md`。
2026-12-28 真跑过的：`build350.ps1`、`build-both350.sh`、`trial-search350.sh`、`chain350.sh <P> check`、`same-search350.cjs`。
2026-12-29 试演过两轮验收和两个负载冒烟（第一轮走 `chain350.sh`，因为电脑忙没过；第二轮直接调用同一个验收程序，全过）。
**没有真跑过的**：`accept350b.ps1` 本身、`fill350.py`、`decision350.cjs`、`public350.ps1`、`body350.py`，第一次用时逐条看输出。

`lanes/` 是在一台电脑上并排跑全部测试的几个脚本，不停别人的程序，红的会自动再跑一次：

| 脚本 | 用法 | 大约要多久（24 线程，没有别的活） |
|---|---|---|
| `units.sh <仓库> <输出> 8` | 全部单元测试 | 10 分钟 |
| `static.sh <仓库> <输出>` | 全部静态检查 | 2 分钟 |
| `e2e-lanes.js` | 全部流程测试，六路并排，最后几件单独跑；用法见文件头 | 60 分钟 |
| `engine-all.py <引擎目录> <输出> 9` | 动作引擎全部测试，低优先级；要设 `MOTION_PYTHON`、`MOTION_TMP` | 30 分钟 |

单元测试要用另一个家目录，`units.sh` 会自己建。流程测试和单元测试不要同时跑，流程测试会因为电脑忙而红。

## 注意

- 12-25 晚上加的四个:`union-merge.py <文件…>`(两边都只是加了行的冲突,如文案清单,两边都留)、`css-now.js [提交…]`(算样式指纹,指出是哪一层变了)、
  `gates34.sh <仓库> [单测名…]`(并排跑快门,只报不绿的)、`remote-check.js <仓库> <分支样式…>`(哪些分支还没上 GitHub,只读)。
- `run-e2e-beside-others.js <仓库> <路数> <输出文件夹> [件名…|re:正则]`（2026-12-26，实际用过两轮）：别人也在这台电脑上干活时跑端到端，不停别人的测试浏览器、不清临时文件夹；红的自动单独再跑一次。
- 这些脚本搬进来时只做了语法检查,改过路径写法后**没有实际跑过**。第一次用时逐条看输出。
- 会话搜索的保密题库不在仓库里,任何人和任何代理都不要打开它;脚本只接收它的路径。

`RUNBOOK.md` 里提到的 `build-motion.sh`、`build-workbench.ps1`、`check-hyperlink-inputs.py` 是更早批次的脚本,没有搬进来。
