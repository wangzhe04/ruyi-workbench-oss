# 174 交接：2026-12-27 傍晚

写给接手的人或模型（Claude、Codex 都行）。先读 [CLAUDE.md](../../CLAUDE.md)，再读本页。发布情况：如意 3.4.0、组件管理器 0.1.5、动作引擎 2.3.2 已发布；3.5 目标 2027-01-03 前。

## 停在哪
Claude 额度在 18:00 用满，全部代理已停。每个工作树当时的样子都有快照提交：`claude/wip-1227/<文件夹>`（没做完、没复核，不能直接合并；和分支同名的那条分支才是正式的）。文末有一览。

**集合分支**
- 3.5：`claude/w35-collect`（工作树 ry-35）。已收：画7 与两轮修理、面3、面6、删3、作1、看过没看过、记忆关系、菜单与权限的修理、桌面控制改名 Ruyi Computer Control（1.10.0）、能力刷新。服务端 143,443 行，上限 143,673。
- 动作引擎 2.4：`claude/m24-collect`（工作树 m24/collect）。已收：small、quality（脚站住、改一帧）。
- 工具箱：`claude/toolbox-next` 与 `claude/scan-tables-draft`（扫描表格草稿，已复核完，c258e32）。两条合并有六处冲突，全取 toolbox-next 的版本。

## 怎么收一条线
1. 看该分支的提交和快照有没有没提交的改动；有就先看完、补测试、提交。
2. 另一家复核过才算完（谁写的，另一家看）。
3. 合进集合分支，重算产物（`build.js`、`route-inventory.js`、`module-dependency-graph.js --write`、`facts-generate.js`），跑改到的单元测试和静态检查。不要在别人干活时跑 `run-all.js`，它会关掉别人的测试浏览器。

## 3.5 各条线（按先后收）
| 分支 | 是什么 | 还差什么 |
|---|---|---|
| w35-small-2 | 五处小修 | 复核快完，看提交后可收 |
| w35-fix-draw7 | 画7 第二轮：11 条（助手结果贴错卡、没写成的文件列成做好了） | 复核中 |
| w35-memory-page | 记忆页按项目：改名、合并、分开、删全部 | 浏览器里走过一部分，复核中 |
| w35-h-store | 撤销、回溯、文件：19 条，最要紧 | 修完未复核；重点：不删、不盖人自己的文件 |
| w35-h-page | 发送时的字、附件、草稿：10 条 | 复核中，有提交 |
| w35-h-steward / -context / -wire | 管家与定时、长对话压缩、各家服务 | 复核中，有提交 |
| w35-h-agents / -install | 帮手班组、安装更新 | 修完未复核 |
| w35-h-rcc | 桌面控制的 Excel、Word、浏览器：15 条 | 修完未复核 |
| w35-fix-hands | 桌面控制的键鼠：7 条必须修 | 在修 |
| w35-h-words / -hyper / -speed | 给人看的话 23 条、HyperLink 9 条、让人干等 7 条 | 在修或刚修完，未复核 |
| w35-office | 右边看 Word、Excel、PPT 的字和表格 | 写完，未在浏览器看过 |
| w35-diff | 真正的逐行对比 | 写完，未在浏览器看过 |
| w35-page2 | 只留「以后都不再问」那处；逐行对比那份去掉，以 w35-diff 为准 | 未复核 |
| w35-turn | 回5 复核通过；回7（回合函数）没开始 | 收回5 |
| w35-draw-one | 画8 在做 | 接着做 |
| w35-look-head | 面4 提问放行、面5 敲门 | 在做 |
| w35-works | 作2、作3：成果页的进行中、搜索、名字 | 复核过，在修 |
| w35-safe / -first-use / -vision | 后端会丢活的缺陷、没用过 Claude Code 的人看不到它、自动认得能不能看图 | 复核过，在修 |
| w35-store | 旧加密剩下的空层，约少 2,000 行 | 在做；没有它，别的线合完会超行数 |
| w35-check | 出门检查包 | 要用真的 3.4.0 包走一遍 |

还没开始：面7、面8、面9、面10、面11 到 14、作4、作5、机2、机4、机5，显存让位，按住说话。时间不够先放掉：文件小图、放大看三版、手机宽细修。

## 动作引擎 2.4
| 分支 | 是什么 | 还差什么 |
|---|---|---|
| m24-fix-feet | 脚站住会帮倒忙的 13 条。规矩：**只许减，不许添**；做不到就改回默认不开 | 在修，然后用 274 段真结果重量 |
| m23-room | 两个人一个房间，13 条 | 在修 |
| m24-h-math | 道具、接合、重定时等 12 条 | 修完未复核 |
| m24-short | 短说明书，小模型改前改后对比 | 建好，对比没跑完 |
| m24-import / m24-base | 外来动作导入、在底上改 | 复核过或复核中 |
| m24-ankle | 脚踝方向、抬脚跟 | 在做 |

之后：手和身子穿地、悬空、话里要的东西没做出来，都要直说；有错误就不能写「通过」。真人动作库 32 段先拿掉，导入修好后重打包。引擎和工具箱那一半（同一个 `ruyi_compute.py`）要一起发。

## 工具箱
`claude/tb-hunt`：10 条在修（目录联接、半截录音当整段等）。完了和上面两条合成 0.1.6。

## 发布前一定要做的
只有维护者说「发布」才发布；不直接推 `master`，走 PR；不动已发布的标签；付费模型和下载先问。

## 快照一览
```
m23-room | claude/m23-room | 5fc9324 | open 10 | snapshot d1cf9a7be
m24-ankle | claude/m24-ankle | 437f2a4 | clean
m24-base | claude/m24-base | 1b96312 | clean
m24-collect | claude/m24-collect | f83013d | clean
m24-fixfeet | claude/m24-fix-feet | f83013d | open 6 | snapshot eb0637c13
m24-h-math | claude/m24-h-math | 360b9ba | open 16 | snapshot c5bdcd49c
m24-import | claude/m24-import | 7ef786e | clean
m24-quality | claude/m24-quality | a39d39c | clean
m24-short | claude/m24-short | 94280d8 | clean
m24-small | claude/m24-small | b9066e6 | clean
ry-35 | claude/w35-collect | 3fdcd9431 | clean
ry-35-cap | claude/w35-cap-stale | b678d03d4 | clean
ry-35-check | claude/w35-check | f31e58f3c | clean
ry-35-diff | claude/w35-diff | aa1474b07 | open 13 | snapshot dd3677e8b
ry-35-draw | claude/w35-draw-one | 23509e2e6 | open 23 | snapshot fa509884a
ry-35-eyes | claude/w35-vision | c2e83c3f3 | clean
ry-35-first | claude/w35-first-use | df4e41234 | open 13 | snapshot ef1496129
ry-35-fixdraw | claude/w35-fix-draw | 7567ca068 | clean
ry-35-fixdraw7 | claude/w35-fix-draw7 | 6f3180f6a | clean
ry-35-fixhands | claude/w35-fix-hands | bd9da0017 | open 12 | snapshot 5c5cf09f2
ry-35-fixlook | claude/w35-fix-look | 6b80198c0 | clean
ry-35-fixseen | claude/w35-fix-seen | f28aba327 | clean
ry-35-h-agents | claude/w35-h-agents | 513531e0b | open 28 | snapshot 88e46e14a
ry-35-h-context | claude/w35-h-context | c78154978 | clean
ry-35-h-hyper | claude/w35-h-hyper | edc6e4dfa | open 18 | snapshot b0ba94a78
ry-35-h-install | claude/w35-h-install | 513531e0b | open 39 | snapshot 63f52ec59
ry-35-h-page | HEAD | 8ee20b232 | clean
ry-35-h-rcc | claude/w35-h-rcc | edc6e4dfa | open 17 | snapshot 7a43d1884
ry-35-h-speed | claude/w35-h-speed | edc6e4dfa | open 21 | snapshot b4cb3c7a9
ry-35-h-steward | claude/w35-h-steward | d6371cb8e | open 3 | snapshot 82153fcdf
ry-35-h-store | claude/w35-h-store | 513531e0b | open 34 | snapshot fc06938fb
ry-35-h-wire | HEAD | 6813699b1 | clean
ry-35-h-words | claude/w35-h-words | edc6e4dfa | open 41 | snapshot f287cc0ef
ry-35-hands | claude/w35-hands | d3e94579b | clean
ry-35-head | claude/w35-look-head | 286a8b220 | clean
ry-35-less | claude/w35-less | 0a53f3122 | clean
ry-35-look | claude/w35-look | 03d110336 | clean
ry-35-loop | claude/w35-loop-fields | 456fdbbcd | clean
ry-35-machine | claude/w35-machines | e7f3aef2e | clean
ry-35-mem | claude/w35-memory-page | e7c1e8e6c | clean
ry-35-office | claude/w35-office | aa1474b07 | open 29 | snapshot 66db820e1
ry-35-page2 | claude/w35-page2 | aa1474b07 | open 14 | snapshot 81a0a1b63
ry-35-rcc | claude/w35-rcc-name | 45192e626 | clean
ry-35-safe | claude/w35-safe | 3b0046a32 | clean
ry-35-seen | claude/w35-look-seen | 718d41498 | clean
ry-35-small | claude/w35-small-2 | b48daef8d | clean
ry-35-store | claude/w35-store | 44f5ffc8e | clean
ry-35-store-base | HEAD | 5cd592751 | open 4 | snapshot aa7fe28c8
ry-35-tail | claude/w35-log-tail | 72440cf36 | clean
ry-35-turn | claude/w35-turn | 52cf276a8 | open 2 | snapshot f1eebd74f
ry-35-works | claude/w35-works | 65f898457 | clean
tb-beside | claude/asr-beside-motion | 45829e4 | clean
tb-hunt | claude/tb-hunt | 0a066de | open 53 | snapshot 25bed8022
tb-next | claude/toolbox-next | 0a066de | clean
tb-tables | claude/scan-tables-draft | c258e32 | clean
tb-turn | claude/asr-turn | a4f3e35 | clean
```
