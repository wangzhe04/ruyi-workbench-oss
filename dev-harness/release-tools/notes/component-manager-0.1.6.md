> 草稿（2026-12-29）。包已打好，在 `E:/Claude/worktrees/toolbox-0.1.6-release`，来自 `claude/toolbox-next` 的 `ebf02d0`。同样的代码会打出逐字节相同的包；代码再动过就要重打，并改下面的大小和摘要。发布时删掉这一段。

如意组件管理器 0.1.6 · Windows x64
**English version below.**

这一版更新全部四个组件和管理器自己。最要紧的三件：**扫描件里画着线的表格可以做成 Excel 草稿**；**没录完整的录音不再被当成完整的**；**把工具箱搬到别的盘以后，更新和卸载都还能用**。

## 要不要更新

| 你的情况 | 建议 |
|---|---|
| 要把扫描件里的表格变成 Excel | **要** |
| 用本地语音识别或长录音转写 | **要。** 断了一半的录音会直接告诉你 |
| 把工具箱的文件夹搬过地方 | **要** |
| 用如意 3.5，又做动作 | **要。** 和动作引擎 2.4 用同一份显卡排队的规矩 |

## 下载与更新

| 文件 | 大小 | SHA-256 |
|---|---|---|
| `RuyiToolbox-0.1.6-Windows-x64.zip` | 72.8 MB | `2191920fd7095645cff7457393ea5acdf698192099074f9d597c2865fb88bc43` |

1. 关掉如意。语音识别如果是你自己启动的，也要关掉它。
2. 核对 SHA-256，把压缩包整个解压到一个新文件夹。
3. 双击新文件夹里的「组件管理器.cmd」。管理器会换成新的，已经装好的组件不受影响。
4. 选 1，再选要更新的组件。
5. 重新打开如意。

| 包里的组件 | 版本 | 需要的如意 |
|---|---|---|
| 扫描件识字 | 0.3.0 | 3.1.0 起 |
| 本地语音识别 Qwen3-ASR | 0.2.7 | 3.0.0 起 |
| 本地实时语音识别 | 0.2.4 | 3.0.0 起 |
| 长录音转写 | 0.1.4 | 3.1.0 起 |

模型没有变，本机已经有的直接沿用。上一版会留着，不满意可以选 3 回退。

## 扫描件识字 0.3.0：表格草稿

- 对如意说「把送货单.pdf 里的表格做成 Excel 草稿」。每张表一张工作表，旁边铺着原图，由你对照着核对。
- **它是草稿，不是结果。** 拿不准的格子涂黄，并写明为什么。数字只有在读得准时才存成数字，月份、编号、电话和邮编都存成文字。
- 只做画着线的表格。没有线的表格、手写的字不做。哪一页没做、为什么，都会说。
- 不要草稿的时候，和 0.2.0 一样。

## 语音识别和长录音

- WAV 文件里的声音比文件头写的短，说明没录完或没传完。现在会直接说这段录音不完整，不再把前一半当成全部。
- 长录音转写核对完成以后才报告完成，恢复用的临时文件会收拾干净。隔了很久没有声音的地方，章节时间不再错位。
- 只有一张英伟达显卡时，会把别的程序占着的显存也算进去，再决定放不放得下。
- 语音识别以前用管理员身份运行过一次，之后平常运行就用不了显卡排队，只报没有权限。新建的文件夹不再这样，已经遇到的，报错里会写明删掉哪个文件夹。

## 组件管理器 0.1.6

- 工具箱、任务或登记文件夹搬到别的盘，再用链接接回原处，安装、更新、回退和卸载都还能用。指向无关地方的链接照样拒绝。
- 清理下载时断电，下次能接着清。0.1.5 留下的东西也会清掉。清理只删它认得的文件，只算真正腾出来的空间。
- **清理也会删掉已经下完的模型缓存。** 以后重装可能要再下载一次，菜单和帮助里都写了。
- 停用着的组件也认得出来，更新时不会漏掉。

## 已知限制

- 表格草稿出过没有提醒的错，所以一定要对照原图核对。细节见扫描件识字的说明。
- 其余和 0.1.5 一样。

## 测过什么

- 各组件、管理器和安装脚本的测试共 1,059 条过，7 条按条件跳过。
- 用做好的压缩包在三个新建的假用户里走了一遍，51 项全过，全程断网：先装公开的 0.1.5，再升到 0.1.6，三个组件一起更新，扫描件识字退回 0.2.0 再升上来，停用、修复、卸载，脚本装的语音识别接管后再更新和回退。这一遍的模型是假的，只为核对程序。
- 在这一遍里，画着线的表格做出了 Excel 草稿，断了一半的录音写明了不完整。
- 真显卡（RTX 5080 笔记本，16 GB）、真的语音模型，旁边由替身照规矩占显存并计算：8 次计算里语音模型只装一次，一句话单独 0.16 秒，旁边在算时 0.19 秒。
- 同一张卡上，真的语音模型和真的动作引擎 2.4 同时用：60 句话的结果字字相同，没有一次失败，三个生成任务都完成，显存最多用到 7.6 GB。当时电脑很忙，一句话的中位数是 0.95 秒（单独时 0.73 秒），最慢 2.7 秒。

# English

Ruyi Component Manager 0.1.6 · Windows x64

This release updates all four components and the manager itself. The three that matter most: **ruled tables in scans can become an Excel draft**, **a recording that is cut short is no longer taken for a complete one**, and **updating and removing still work after the toolbox has moved to another drive**.

## Should you update?

| Your situation | Advice |
|---|---|
| You want tables from scans in Excel | **Yes** |
| You use local speech recognition or long recordings | **Yes.** A recording that is cut short is reported |
| You have moved the toolbox folder | **Yes** |
| You use Ruyi 3.5 and make motions | **Yes.** It shares the rules for the graphics card with Motion Engine 2.4 |

## Download and update

1. Close Ruyi, and the speech service if you started it yourself.
2. Check the SHA-256 and extract the whole archive to a new folder.
3. Double-click `组件管理器.cmd` in the new folder. The manager replaces itself. Installed components stay as they are.
4. Choose 1, then the components to update.
5. Open Ruyi again.

Models have not changed and are used as they are. The previous version is kept. Choose 3 to go back.

## Scan Text 0.3.0: table drafts

- Ask Ruyi to “make an Excel draft of the tables in delivery.pdf”. Each table gets its own sheet with the scan beside it, for you to compare.
- **It is a draft and not a result.** Uncertain cells are yellow, with the reason. A figure is stored as a number only when the reading is certain. Months, codes, phone numbers and postcodes stay text.
- Only ruled tables are made. Tables without lines and handwriting are not. Pages that were left out are named, with the reason.
- Without the draft, everything works as in 0.2.0.

## Speech and long recordings

- A WAV file with less sound than its header says was not recorded or sent completely. This is now reported, and the first half is no longer passed off as the whole.
- Long recordings are reported as finished only after they have been checked, and temporary files are removed. Chapter times stay right after a long silence.
- With exactly one NVIDIA card, memory held by other programs counts when Ruyi decides whether there is room.
- After speech recognition had run as administrator once, normal runs could not use the graphics card queue and only said that access was denied. New folders no longer have this fault. For an old one the error now names the folder to delete.

## Component Manager 0.1.6

- When the toolbox, its jobs or its registrations have moved to another drive and a link stands in the old place, installing, updating, going back and removing still work. Links to unrelated places are refused as before.
- If the power fails during a clean-up, the next one goes on from there. It also removes what 0.1.5 left. Only files that it knows are deleted, and only space that was really freed is counted.
- **Cleaning up also deletes completed model downloads.** Reinstalling may download them again. The menu and the help say so.
- Disabled components are recognised and are no longer left out of updates.

## What was tested

- The tests of the components, the manager and the installers: 1,059 passed, 7 skipped because of their conditions.
- The finished archive in three invented user profiles without a network, all 51 checks passed: install the published 0.1.5, update to 0.1.6, update three components together, take Scan Text back to 0.2.0 and forward again, switch off, repair, remove, and take over a speech service that was installed by script. The models in this run were stand-ins that only check the program.
- In this run a ruled table became an Excel draft, and a recording that was cut in half was reported as incomplete.
- A real card (RTX 5080 laptop, 16 GB) and the real speech model, beside a stand-in that follows the rules, holds memory and computes: the speech model was loaded once in 8 jobs. One sentence took 0.16 s alone and 0.19 s beside a job.
- The real speech model and the real Motion Engine 2.4 on the same card at the same time: 60 sentences came out identical, none failed, all three generation jobs finished, and at most 7.6 GB of graphics memory was used. The computer was busy: the median sentence took 0.95 s (0.73 s alone) and the slowest 2.7 s.

## Known limits

- Table drafts have had mistakes without a mark. Always compare them with the scan.
- Everything else is as in 0.1.5.
