# The first hours of somebody who is no developer

Looked at on 25 December 2026, line 3.3, commit d18541db5. The person: an office worker or a teacher, reads Chinese, knows WeChat and Word, has never heard of an API.

Two kinds of evidence. Pictures in `shots/` come from the camera (busy sample, expert mode unless they say 精简). Pictures `newcomer-shots/n..` are mine: a really new installation, no settings file, a made-up cloud service, clicked through as such a person would. A new installation starts in the simple mode, so what I saw there IS the simple mode. The answers of the model are made up; I judge the program around them.

## In one minute

1. **They do not get in.** The way to the first answer goes through "API Key", "Base URL" and a model name, and the recommended card leads to a page that shows no cloud service at all. Skip that page and the guide still says 「都配好了」.
2. **What they made gets lost.** In the steward's view 「新对话」 puts the old talk where it "cannot be opened in the app at present". The search does not find what the steward itself answered. The summary was not in the folder they had chosen a minute earlier; that folder showed 「空文件夹」.
3. **They say yes without knowing to what.** The question about deleting old scans shows a PowerShell command. How many files, which ones, and whether they can be got back in the recycle bin is not said.

Behind this the program is better than it looks: the errors speak plainly, the steward asks nothing when all is well, the word 「你回来了」 with three lines is exactly right. The front is the problem, not the heart.

---

## Way 1 · First start until the first answer

Before the program: download page on GitHub, choose "Full" or "Slim", unpack a ZIP into a short path, double-click `Start-Workbench.cmd` (README, installation). Not walked here, but three of these four are already strange to this person.

| # | Step | What they meet | |
|---|---|---|---|
| 1 | Window opens (`01`) | "I have no model yet", one gold button 「接一个模型」. Good, one clear thing. Around it 23 other things to click, among them 事项待决, 行动流水, 体检, 智能自动, a power button | Hesitates |
| 2 | Click it, guide at "2 / 7" (`02-wizard-entry`) | 「选择 AI 引擎」, three cards: 云端 API（推荐）, 自定义 / 本地端点, 命令行工具. The first says: register with "a cloud provider" and bring address, key and model name. **Which provider? Where? Does it cost money?** Not said | **Many stop here** |
| 3 | 下一步 (`02-wizard-3`, `n02`) | Page 「填入 API Key」. They chose "cloud", but the three cards are Ollama, LM Studio and 自定义 (OpenAI 兼容 / 内网自建). None is a cloud service. The blue ring is on Ollama, the blue filling on 自定义: two cards look chosen | **Most of the rest stop here** |
| 4 | Paste the key, 保存 (`n03`) | 「请先填接口地址」. The page said "fill in the key first"; the two fields they still need stand in a box called 高级 | |
| 5 | Address | The address of the website, without https, is refused in good words. Then a model name must be typed or fetched with 测试连接 | |
| 6 | 测试连接 | Only fetches the list of models. My service gives its list without asking for the key, and the answer to a WRONG key was 「连上了，找到 2 个模型」 (`n05`). Services that check the key for the list too will refuse it here | False safety |
| 7 | 管家用哪个模型 | Asks which model a steward should use whom they have never met. "Do not take too small a one" | Presses 下一步 |
| 8 | 文件夹 | Four ways to choose a folder, and a brown warning that the present choice is too wide. The best answer is a button in the warning. 下一步 without reading keeps the whole user folder | |
| 9 | 安全 | Four levels. 「按命令文字认，不是沙箱」, 「推送」. The first is marked | Presses 下一步 |
| 10 | 「都配好了，试一个任务」 | Three cards | Relief |
| 11 | Ask (`n10`) | With the wrong key: 「服务商 不认这把密钥……」 and the buttons 改密钥, 重试. Very good | |
| 12 | 改密钥 (`n12`) | The whole settings window, 28 things to click, cursor in the right field. Type the new key, press the only button at the bottom, 关闭. **The key was not saved.** Nothing says so. 重试 brings the same refusal (`n13`, `n14`). 保存服务商 stands about 530 px below the edge of the window | **Gives up, or thinks the key is bad** |

At best 9 clicks, 3 fields to fill and one visit to a foreign website with registration, payment and "create key". The first screen says 「大约 5 分钟」.

**When the key page is skipped** (the button is there: 「这一步先跳过」):
- The guide ends with 「都配好了」 and later 「引导完成，开始用吧」. Nothing is connected.
- A task card on that last page opens its form as if it could work (`n36`).
- The steward's view is honest and keeps its input closed. The workbench is not: 「当前引擎：Claude Code · 默认」, a field and a blue 发送. On a computer that has Claude Code without a login the answer is **「Not logged in · Please run /login」** twice, in English, without a button, with 「$0.0000」 (`n37`). Where Claude Code is not there, the program has a proper card ("not found, set up a key instead"); I read that one, I did not see it.

**Words they do not know on this way:** 模型, 接一个模型, Ollama, LM Studio, 密钥, API, API Key, 接口地址, Base URL, OpenAI 兼容, 内网自建, 端点, 引擎, 命令行工具, Claude Code, Kimi Code, 管家盯线程, 线程, 用户目录, 工作区清单, 沙箱, 推送, 智能自动. That is 23 before the first answer.

**Fair:** the built-in list of cloud services was taken out on purpose by the maintainer (27 September). So the proposal must not bring it back. See "Ideas", number 1.

## Way 2 · "Summarise this PDF", and find it again tomorrow

Step by step in the steward's view: 「＋」, 添加文件, choose, type, send. Five steps, or drag. Good; the chip with the name of the file is clear (`n17`).

Then:
- **A short answer stays in the talk.** Next day it is still there if they scroll. But next to it stands 「新对话」. In WeChat and everywhere else that is harmless. Here: 「已开始新对话，对话上下文已清空。旧聊天已存下来，但目前还不能在应用里打开。」 (`n16`). No question before, no way back after. **This is the worst single thing on the whole walk.**
- **The search does not know the steward's talk.** I asked, got the answer with the word 放假, typed 放假 into the only search field: 「没有线程包含这些词」, 「已索引 0 / 0 个线程」, 「按意思搜索现在不可用」 (`n19`). The answer stood beside it on the same screen.
- **A bigger piece becomes a "thread".** It wrote `放假通知总结.md`. Where is it? The guide had said 「AI 在这个文件夹里干活」 and they had chosen 如意工作区. It lies in `…\Ruyi\总结放假通知\`. The chosen folder shows 「（空文件夹）」, under the sentence 「结果会放在「如意工作区」文件夹里」 (`n26`, `n29`). The steward is told to do so for every new matter, so this is the rule, not an accident. My made-up model left the folder out, as that rule asks.
- **The delivery card has no "open".** It has 展开全文 and 继续修改. The file is in the right column, fourth word 产物, there 「第 1 轮」, there 打开 (`n22`). The model may write a link; then it is one click.
- **`.md`** is not a file for this person. Seven of the 16 ready-made tasks ask for a 「……文件名(.md)」 before they start (`n36`). They want Word.
- For PDFs there is a ready-made task, 「PDF 文本汇总」. It is hidden behind 「还有 10 个任务」, in the workbench, and wants a folder, not a file. On the front page stand 清洗 CSV 数据 and 生成文件夹清单表.
- The states on the way of one small job: 交办中, 排队, 在跑, 待验收, 已收工, 验收 0/2, 在听, 正在思考 (`n21`). They need three: 在做, 等你, 做完了.

## Way 3 · The question for permission: do they know what they allow?

**No.** What they see (`13-permission-dialog`, the same in simple mode, `80-simple-permission`):

> 执行命令 · 执行 · 删数据 / 在终端里运行这条命令： / ⚠ 此操作无法自动撤销，请确认 / `Get-ChildItem .\扫描件 -Recurse | Where-Object LastWriteTime -lt (Get-Date).AddYears(-2) | Remove-Item -Force`

What they understand: 删数据, 无法撤销, 允许, 拒绝. What they need: *Delete the files in 扫描件 older than two years. 23 files, here are the names. They do not go to the recycle bin.*

- 「技术详情」 below shows the same command once more with brackets and quotes (`n26`). There is no 「这是什么意思」.
- 允许 is blue, full and last; 拒绝 is a thin red ring. The irreversible thing is the most inviting one.
- For writing, moving and deleting a single file the sentence is already good (「删除文件「…」」, 「写入文件「…」（12 行）」). Only commands are left raw, and those are the dangerous ones.
- The same question stands in the dialog, on a card behind it, over the input, in the list, in the small window, in the steward's column and in 事项待决. The buttons are called 允许/拒绝, 允许这一次/拒绝这一次, 去看/稍后, 就地回答, 稍后处理.
- After 拒绝 (`n27`) the step is marked red 「出错」 and below stands 「本轮变更 1 条命令 ⚠ 命令/终端操作无法自动撤销」. Nothing ran and nothing changed. A careful person who said no is told that something cannot be undone.
- 「智能自动」 is on by default. The explanation in the menu: 「永久豁免的动作和看不出真实意图的拼接、编码命令仍会停下来，其中删文件、推送这类非底线项管家可按规则写明理由替你批」. I had to read it three times. It means that the steward may say yes to a deletion for them. That sentence deserves the plainest words in the program.

What they will do: say 允许 every time, because otherwise it does not go on. After the third time they do not read any more.

## Way 4 · Let it run, do something else, see when it is ready

Started a slow job in one thread and went to a new one. The job ended after about 14 seconds, I watched for more than 22 (`n28`, `n29`):

- **Nothing said that it was ready.** No card, no message, no sound, the title of the window the same 「如意工作台」 all the time. The row moved in the list from one group to another. That is all.
- The small cards exist for "needs you", failed, stalled, budget and reminders. "Done" is not one of them.
- Notices of Windows are off; the switch is 设置 → 基础 → 提醒, and its text says 「使用浏览器接入的本机系统通知；默认关闭，只提醒启用后新出现的待决」. Even switched on, "done" is not announced.
- In the steward's view it is right: the steward says it in one sentence, and later 「你回来了。你不在的这段时间里有 3 件事」 (`20`). This is the best moment of the whole program.
- What they fear and nobody answers: may I close the window? Does it go on when I shut the laptop?

## Way 5 · Find an old conversation

- The field says 「搜索线程」. They look for 聊天 or 对话. 「线程」 is not explained on any of the first screens and they have met it five times by then (搜索线程, ＋ 线程, 替你盯线程, 你没在看的线程, 接着哪条线程做).
- What works: words from the answers of a thread are found, with the line in which they stand (`n33`, search for 值班: 4 hits). Good and quick.
- What does not: the name of the file they gave, 「元旦放假通知」: 0 under 「包含这些词」 (the PDF went to the steward). They remember the document, not the title.
- Between field and result stand 「正在准备搜索索引（已索引 5 / 6 个线程），先显示目前的关键词结果。」 and 「按意思搜索现在不可用。」. They did not ask how it searches. A hit also showed raw marks of the machine: `<steward-brief added-by="steward">`.
- Without search: groups 等你 / 在跑 / 排队 / 新开的 / 今天没做完 / 今天收工 / 更早. 更早 is folded with a number. People look for "last Tuesday".
- Between 清理历史 and a mistake lies one click: 「将删除 21 条…… 不可撤销」, box ticked (`46-bulk-cleanup`). The question is honest. The entry stands in the first menu, beside 帮助.

## Way 6 · Change the model, or see what it costs

- **Change:** 模型 in the head of a thread, list of names (`41-chip-model`). Two clicks, if they are in the workbench. But the list says nothing about which is better, faster, cheaper or can read pictures; it says 「上次用 · 今天 · 共 164 回合」. A small × beside each name takes it away. In the steward's view the steward's own model is only in the settings.
- Beside it 引擎, with the same names again plus Claude Code and Kimi Code, and 「Chat Completions」. Two switches for what is one question to them.
- **Cost:** 「体检 · 用量」 in the left column. In a new installation (`n30`): 「144,370 输入 tokens」, 「成本估算 暂无成本估算（未配置单价或为计划内计费）」, 「预算超支率 0%」, 「近 7 天人工干预 1 次」, 「Provider（原生 API）」. The question was: what did I pay? The answer is: enter prices first.
- And then the safety net has a hole: 「管家每天最多花 5」 counts the recorded cost. Without a price the recorded cost is nothing, so by the source the daily limit in money cannot stop anything. The limit in turns per hour still does. Nobody tells them.
- Under every answer stands 「约↑40.6K ↓837」. A number without unit or meaning.

## Way 7 · Something goes wrong

**The good part, keep it:** wrong key, empty account, service not answering: a title in plain words, one sentence what to do, one button, the original text folded (`n31`, `15`). Better than most programs.

**What is missing:**
- After the button they stand in the settings (way 1, step 12), where the most natural end, 关闭, loses the new key.
- 「自定义 (OpenAI 兼容 / 内网自建) 的余额用完了」: the name of their service is the name of a template. The guide never asks for a name.
- **Help** is: gear, 帮助, five entries: 使用手册, 管理员手册, 重新打开引导, 查看日志, 打开数据目录. No 「我遇到问题」. The manual has about 87,000 characters and no search. 查看日志 opens lines such as `{"ts":"2026-12-25T03:51:27.403Z","kind":"econ_call_totals"…}` and says: copy all this and send it to the support. Who that is, is not said.
- 体检 is well written (正常 / 可以更好 / 怎么办). But with no model connected it was green on 「命令行 AI 引擎」, because a program was found, not because it can answer. It should first check the one thing: can it answer?
- The best helper is there and nobody says so: one could simply ask the steward 「这是怎么回事」.

## Way 8 · Install the component for scans

1. They give it a scan. The model is told to say: there is a component 扫描件识字, 设置 → 工具与集成 → 扩展组件. (Good that it says so; read in the source, not seen.)
2. There (`n38`): one sentence with 「github.com/wangzhe04/ruyi-toolbox/releases」. **It is not a link and cannot be clicked.** No name 扫描件识字 with a button, no size, no price ("free"), no picture. Below it 「把如意的工具提供给命令行引擎」, 「外部工具清单缓存 60 秒」, 「mcp 文件夹」.
3. Copy the address into a browser. GitHub, in English, often slow or not reachable in China. Choose the right file from a list.
4. Unpack all. Double-click 「组件管理器.cmd」. Windows: 「已保护你的电脑」. They have learned to stop here, and rightly; "更多信息 → 仍要运行" is what every course on fraud warns of.
5. A black window with a menu of digits: 1 安装或更新 … 0 退出. Read size, licences, choose where to load the model from.
6. Close 如意 and open it again. Ask again.

At least 10 actions, 4 different windows, 2 warnings. **I expect hardly anybody without help to arrive.** The manager itself is careful work: texts are clear, nothing breaks when the power goes. It has only the wrong face and the wrong door.

---

## The three screens that frighten most

1. **The key page** (`02-wizard-3`, `n03`). It comes in the third minute, asks for three things they do not have, shows two addresses with numbers, and the word 高级 stands over what is required. There is no picture of what a key looks like, no "about how much does it cost", no "ask somebody to do it for you". Everything before the first joy hangs on it.
2. **The permission question** (`13-permission-dialog`). Red, a line of code, "cannot be undone", and the work stands still until they answer. It is the only screen where they can do real harm, and it is the one that explains least.
3. **The first look at the workbench** (`n24`, `04`, then `11`). 55 things to click on the empty one, 85 to 97 in a talk; the talk has 37% of the area. Four bars over the first sentence, a battery, five tabs with 改动 and 记忆, and, if they skipped the folder, their own user folder with `.claude` and `AppData` in it. Nothing is dangerous, but everything looks as if it were.

Close behind: the settings with the provider card (reached by the friendly button 改密钥), and the black window of the component manager.

## What could simply not be there in the first week

Not deleted: it appears when it has something to say, or when it is asked for.

| Not there | Comes when | Now |
|---|---|---|
| The switch 管家 / 工作台, and the whole workbench | They open a piece of work, or look for it | Top of every screen |
| 引擎, 模型 and 权限 in the head | A second model exists; the level was changed | 3 chips in every thread |
| Battery / 对话余量 | Above about 80% | Always |
| Right column | There is a result; then it opens with that result | Always open, 5 tabs |
| 班组, Agent 团队, Agent 工作流, 接力 | Helpers really run | Tab and button from minute one |
| 事项待决 | Something waits | Always |
| One-click stop (power button) | Something runs by itself. The sign looks like "switch off" | Always |
| 行动流水, 体检 · 用量, 定时任务, 记得的关于你 | First entry each; until then in one menu | 4 rows always |
| 能力矩阵, 线程操作, 清理历史, 快捷键 | Under "more" in the settings | 4 of 8 in the first menu |
| 技能 | Asked for. Its first card is 「API 调试」 | In the input |
| 交给管家盯, 回到管家, the path, 已连上本地服务 | Only when not so | In the head |
| ↑40.6K ↓837, 带上了 4 条记忆 · 按关键词找的, 第 3 回合, ※ | Under ⋯ | Every answer |
| 本轮变更 when nothing changed | Something changed | Also after a refusal |
| HyperLink 作品 | A work exists | Over the list of files |
| 14 of the 18 settings pages | Search in the settings, or "show all" | Always |
| Guide: steward's model, safety, 命令行工具 | Good defaults, one line "you can change this" | 3 of 7 steps |

What stays: the talk, the input with ＋ and the microphone when it works, a list of conversations with search, the question when one is needed, the result with 打开, a gear.

## Ideas, in the order in which they help

1. **One field instead of three.** "Paste here what the service gave you." The program finds key, address and model in the pasted text (services show an example of a few lines), says what it found, really asks the model one word, shows the answer, asks for a name. No service is named by us, so the decision of 27 September stands. Beside it "somebody else sets this up": a small file or text a colleague can make, without the key in plain sight where that is possible. And say before: it costs money at that service, usually little; the service shows how much.
2. **「都配好了」 only when a model has answered.** Otherwise the last page says what is missing. The workbench without a model shows the same sentence and button as the steward.
3. **Old talks with the steward open and can be found** like all others. Until then 「新对话」 must ask, or must not be there. Before everything else in this list if only one thing can be done quickly.
4. **One question, in words.** "Delete 23 files in 扫描件 (older than two years)? They cannot be got back." Names under it, the command under 技术详情. What is known for certain is said by the program; where the sentence comes from the model, it is marked as its explanation, because a model can be wrong or be misled. If we do not know: "I cannot say for certain what this does", and 拒绝 is as easy as 允许. For deletion the inviting button is the safe one; still better: to the recycle bin, then most questions are not needed.
5. **"Done" is told**: a quiet card in the workbench, a point or number in the taskbar, the notice of Windows offered at the first long job ("shall I call you?"), with 打开 on it.
6. **Results have one place and an 打开 on the card.** Keep the promise of the chosen folder, or do not make it. Word for texts, unless asked otherwise.
7. **改密钥 is a small window with one field and 保存**, not the settings. And no window with something unsaved closes in silence.
8. **"What did it cost"** in one sentence, or honestly: "I do not know the price. Your service shows it." The same where a daily limit in money cannot work.
9. **Components: a list with a button.** Name, what for, size, "stays on this computer", 安装. The careful manager works behind it. If that has to wait: at least a real link and three pictures.
10. **「帮我看看」** on every error and in the menu: the steward explains it; for the support one button makes a file without keys and without contents.

## Words to change

| Now | For them |
|---|---|
| 线程 | 对话 (and 任务 for the group, or only one of both) |
| 接一个模型 / 引擎 / 服务商 / Provider | AI 服务 |
| API Key, 密钥 | 密钥（一串字符，服务网站给你的） |
| Base URL, 接口地址, 端点 | 服务的网址, better never shown |
| 产物 / 交付 / 作品 | 做好的文件 |
| 改动 | 改过的文件 |
| 待验收, 已收工, 交办中, 排队 | 做完了，看一眼 / 做完了 / 在做 / 在等 |
| 它等你放行 / 等你拍板 / 事项待决 / 等你处理 / 需要你 | 等你 (one word everywhere) |
| 执行命令, 终端 | what it does: 删除, 安装, 移动, 发送 |
| 智能自动 / 改文件不问 / 每步都问 | 危险的才问我 / 改文件不用问 / 每一步都问我 |
| tokens, 输入, 输出 | 用量, with money |
| 工作区, 工作文件夹 | 文件夹 |
| 体检 | 检查一下 |
| 班组, 帮手, Agent 团队, 子代理 | 帮手 |

## Good, must not be lost

- The first screen has one button, and the steward says honestly that it cannot answer yet.
- The errors: title, one sentence, one button, original folded.
- 「你回来了」 with three lines.
- The chip with the name of the attached file; dragging files in.
- 撤销 and 撤销整轮 on changed files, and that the program says where undoing is not possible.
- The search with the line in which the word stands.
- The dedicated folder in one click, and that the whole user folder is taken out of the list.
- No time limit on a question by default: nothing is decided because they went to lunch. (The countdowns on the camera's pictures come from its settings.)
- 体检 and the component manager: careful words, "怎么办" included.
- The question with ready answers and "其他，我想自己填写" (`14-question-dialog`).

## The numbers and how I got them

- 9 clicks and 3 fields to the first answer: counted on my own way, right key, dedicated folder.
- 24 things to click and 173 words on the first screen; 55 and 405 on the empty workbench: `counts.md`.
- 23 unknown words: my own list, made by reading; another reader would count a few more or fewer.
- Save button about 530 px under the visible edge: its top at 1309 px, the visible part ends at 780 (1440 x 900).
- Old key still in the settings file after 关闭: read from the file.
- "Done" not told: window title, messages and cards read nine times in 22 seconds while a job of 14 seconds ended.
- Manual: 87,538 characters, `USER-GUIDE_CN.md`.
- Component: actions counted from the manager's own guide, not carried out.

## Not looked at

- No real person. Everything about "stops here" is judgement, and should be tried with three people before anything big is built.
- Download, unpacking and first start of the real package; the desktop window with its notices in the tray; a computer without Claude Code.
- Installing a component, a real scan, a real model, a real service with its own errors, the microphone.
- What happens after 允许: I did not press it (it would have downloaded something). I pressed 拒绝.
- Closing the program while a job runs; switching off the computer.
- 1100 and 900 px and the dark look only on the camera's pictures; English not at all; screen reader not at all.
