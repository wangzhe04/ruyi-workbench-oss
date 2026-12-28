> 草稿（2026-12-29）。发布前要填：`@@SIZE@@`、`@@SHA@@`、`@@DAY@@`，把「测过什么」照实写完，删掉这一段。版本号已在工具箱的 `claude/toolbox-next` 里改好。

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
| `RuyiToolbox-0.1.6-Windows-x64.zip` | @@SIZE@@ | `@@SHA@@` |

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

## 组件管理器 0.1.6

- 工具箱、任务或登记文件夹搬到别的盘，再用链接接回原处，安装、更新、回退和卸载都还能用。指向无关地方的链接照样拒绝。
- 清理下载时断电，下次能接着清。0.1.5 留下的东西也会清掉。清理只删它认得的文件，只算真正腾出来的空间。
- **清理也会删掉已经下完的模型缓存。** 以后重装可能要再下载一次，菜单和帮助里都写了。
- 停用着的组件也认得出来，更新时不会漏掉。

## 已知限制

- 表格草稿出过没有提醒的错，所以一定要对照原图核对。细节见扫描件识字的说明。
- 其余和 0.1.5 一样。

## 测过什么

（发布时填：各组件测试条数；从 0.1.5 装好再升上来；真的显卡和真的动作引擎有没有一起试过。）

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

## Component Manager 0.1.6

- When the toolbox, its jobs or its registrations have moved to another drive and a link stands in the old place, installing, updating, going back and removing still work. Links to unrelated places are refused as before.
- If the power fails during a clean-up, the next one goes on from there. It also removes what 0.1.5 left. Only files that it knows are deleted, and only space that was really freed is counted.
- **Cleaning up also deletes completed model downloads.** Reinstalling may download them again. The menu and the help say so.
- Disabled components are recognised and are no longer left out of updates.

## Known limits

- Table drafts have had mistakes without a mark. Always compare them with the scan.
- Everything else is as in 0.1.5.
