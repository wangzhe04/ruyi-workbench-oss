# S · The talk is the axis

One structure out of A, B and C. 25 December 2026. Look: neutral on purpose. Nothing in the repositories was changed.

**The idea.** The talk stands in the middle of the window and never moves. The list and the right side are its two margins. Everything that waits comes to one place beside the hand, and everything else is quiet.

Start with `index.html`, or `01-first-start.html` and go on by clicking. All pages are one small program (`app.js`) in different starting states, so every page goes on from where it stands: menus open, questions are answered, work finishes after five seconds, the view changes, the theme can be switched in the settings.

| File | What it holds |
|---|---|
| `look-neutral.css` | **the look**: 79 variables for colours, sizes, spaces, corners, shadows, fonts, times; light and dark; the places for narrow and wide windows |
| `structure.css` | what stands where. No value of its own; `tools/check.js` looks after that |
| `app.js`, `content.js` | the pages from one state; the example |
| `tools/` | `pages.js` (list of the states), `shoot.js` (pictures and counts), `walk.js` (really clicked), `contrast.js` |

**To lay another look over it:** write a file that sets only the variables you change and open any page with `?look=yours.css`. `?theme=dark` shows dark. `look-probe.css` is only a proof that it works (`22-probe-of-another-look.png`), not a proposal. Two hints: if you change `--left`, `--lane` or `--side`, repeat them inside the three `@media` blocks. YaHei has only the weights 400 and 700; at 600 the Latin letters stand visibly thinner beside it.

## The rules, one sentence each

**Places**
1. The talk stands in the middle of the window and does not move when anything opens, closes, starts or finishes.
2. There is one head line, 48 px, and it stays when one scrolls: which talk, in which folder, 过程, 成果.
3. 过程 and 成果 stand exactly where the right side will have its two halves, so the word is the door, the heading and the way to close it.
4. The right side opens only by a click, belongs to the talk in which it was opened, and is still open when one comes back to that talk.
5. Where the window has no free margin, the right side lies over the talk, but never over the box.
6. In every text column the words begin on one line, and signs hang in the margin before it.

**The list**
7. The same list stands in both views, and a talk never leaves its task and never changes its row because its state changes.
8. Each row says its state in one word on the right, 等你, 在跑, 做完了 or 没做成, and otherwise when it was last used.
9. A sign has one meaning and never stands without its word: dot waits, ring runs, tick is finished and not yet seen, cross has failed.
10. Bold means only that something there is for you.

**What waits**
11. What waits, failed or finished in another talk knocks in one line above the box, one at a time, with its sentence and one word to press.
12. The place of that line is always kept free, so neither the talk nor the box moves when it comes.
13. The order is today's rule: under 30 seconds first, then waiting (the oldest first), then failed, then finished.
14. 回答 opens the card in the place of the line; the card has its own field with the name of its talk, and your own box with your half sentence stays visible below.
15. The box always belongs to the talk on the page and never changes its reader.
16. × only puts the line away; the word in the list stays until the thing is answered or seen.
17. The same question looks the same in its talk, in the card and at the steward's.
18. One click on a choice is the answer; digits count only while a choice has the focus, and never for a permission.

**Permission**
19. The sentence says what will happen, the second whether it can be got back, then come the names, and only behind a word the command.
20. Both answers weigh the same, name the act, and the one that changes nothing comes first.
21. If the program could not work out the files itself, it says so and shows the command (`03e`).
22. A lasting permission is never offered beside a single question.

**The box and its words**
23. Under the box stand two sentences and nothing else: with which model and how long it thinks, and what it may do without you.
24. As long as the steward may say yes for you, the label says so: 危险的才问，管家可代批.
25. Every menu says how far a change reaches: 只改这个对话, 所有用 DeepSeek 的对话会一起改, 以后的新任务都这样.

**Finished and failed**
26. The file stands at the end of the answer with 撤销 and 打开, and 全部撤销 below, always visible.
27. What cannot be undone is said there too: 跑了 1 条命令，命令撤不回.
28. A failure says what happened, what is safe, and goes on from there; the key goes into its own masked field, never into the box.

**The two views**
29. There is one current talk for the whole program; changing the view never loses it.
30. In the steward's view you stay with the steward: a talk comes as a guest on the right and shows only what it wants or what it made.
31. The steward's overview is his last message, not a second page: one sentence and at most one action for each thing.

**Beginning, moving, stopping**
32. Without a model there is no list and one field, and "connected" is said only after the model has really answered.
33. A new task begins in the folder of the talk one comes from, and says so under the box.
34. Esc closes what lies on top and never stops work.
35. 停下 stands in the box of a running talk; 全部停下 stands at the foot of the list in both views as long as something runs.
36. Every click changes something at once; what opens comes in 180 ms from the side where it belongs, and with reduced motion without a way.

## Every fact has one place

| Fact | Its place | Elsewhere only |
|---|---|---|
| which talk | head line | the marked row |
| which folder | head line, beside the title | new task: under the box |
| it waits, runs, is finished, failed | the word in the row | the line above the box, for one thing from another talk; at the steward's his sentence |
| what it asks | the end of its talk | the same piece as card or guest, while one answers from elsewhere |
| how many wait besides | 还有 N 件 in the line | |
| how many run | foot of the list, with 全部停下 | |
| how far it is | last line of the running talk | his sentence at the steward's |
| the result | end of the answer | 成果 (with a preview) |
| what was changed, undo | at the file, end of the answer | |
| how it was made: steps, helpers, memory used, time and money, record | 过程 | "做了 6 步" is the same door |
| model and thinking | under the box | its menu |
| engine, protocol, more services | model menu, last line; settings | |
| length of the talk | model menu, in words | the line above the box when it gets short |
| what it may do without you | under the box | settings, for new tasks |
| that the steward may say yes | in the same words | switched in the settings only |
| money of the month | 更多, 用量 | |
| connection to the local program | nowhere, as long as it holds | the line above the box when it is lost |
| who made the answer, when, tokens | 过程 | |

## Counted

`tools/measure.js` of the walkthrough, 1440 x 900. "Today" are the lines of counts.md. My sample has 11 talks in 3 tasks and one round, today's has 25: a part of every difference is the example. `17-many` therefore shows 25 talks, five waiting, and a longer talk.

| | Today: click / words / frames | S |
|---|---|---|
| Finished answer with file | 85 to 97 / 545 to 690 / 43 to 67 | **39 / 371 / 1** |
| the same with 25 talks (`17`) | | 39 / 410 / 2 (the list scrolls) |
| Result open | 85 to 97 / 545 to 690 | 45 / 527 / 2 |
| Question in its talk | 71 / 479 / 34 (dialog closed) | **35 / 280 / 1** |
| Permission in its talk | 68 / 514 / 39 (dialog closed) | **36 / 313 / 1** |
| Running | 62 / 1044 / 28 | **32 / 251 / 1** |
| Steward, busy | 73 / 674 / 27 | **40 / 339 / 1** |
| First start | 24 / 173 / 8 | **7 / 113 / 1** |
| New task | 74 / 566 / 38 | **33 / 216 / 1** |
| Settings, first page | 47 / 217 / 16 (window only) | 33 / 332 / 0 (whole page with the list) |
| 900 x 760 | 31 / 218 / 46 | 39 / 343 / 1, **more to click**: the names stay |
| Menu model + engine + strength + battery | 18 to 32 / up to 224 words | **10 / 93** |
| Menu rights | 6 / 206 | 7 / 187 |
| px above / below the talk | 204 / 85 | **48** / 136 (44 of them are the place kept free) |
| Area of the talk; the text column | 37 %; 32 % | **65 %**, 45 % with the right side open; 37 % |
| Sizes of type / weights / corners | 5 to 6 / 5 / 7 to 9 | **3 to 4 / 2 / 2 to 4** |

**How often it is told** (two wait, two run, one is finished):

| | Today, workbench / steward | S, workbench / steward |
|---|---|---|
| waits for you | 13 pieces in 3 places / 23 in 6 | 4 in 2 (two rows; the line and its number) / 2 rows, his heading, his two sentences |
| names for it | 11 | 1: 等你 |
| finished | 0 / 1 | 1 / 2 |
| model | 4 / 3 | 1 / 1 |
| rights | 2 to 3 / 2 | 1 / 1 |

**The ten most frequent things**, really clicked by `tools/walk.js`, the pointer starting in the box, straight ways:

| | Today | S | |
|---|---|---|---|
| 1 another talk | 1, 638 px | 1, **889 px** | longer; Alt+← for the last one |
| 2 answer | 5 (two questions), 2131 px | **2, 584 px** from elsewhere; 1 in its talk or at the steward's | mine is one question; a second one costs one click more |
| 3 allow or refuse | 2, 793 px | 2, 861 px from elsewhere; **1, 503 px** in its talk; 2, 689 px at the steward's | |
| 4 say more | 0; steward 1 | 0; at the steward's 1 (在工作台打开) or @ | |
| 5 open the file | 2, 1319 px; steward 3 | **1, 410 px**; steward 1, 702 px; from another talk 2 | Ctrl+O |
| 6 is it finished? | no sign | **0**; 1 to go there, 279 px | |
| 7 new task, right folder | 3, 1963 px | **1, 1021 px** | |
| 8 what was changed | 2, 1245 px | **1** (打开 at a changed file, or 成果) | |
| 9 change the view | 1, 840 px, often 1 more | 1, 1061 px, never more | Ctrl+` |
| 10 find an old one | 2 and typing | 1 and typing, 911 px; Ctrl+K | the word is wiped on closing |
| rights / strength / model / undo | 2 / 2 or more / 2 / 1 | 2, 474 px / 2, 690 px / 2, 488 px / 1, 372 px | |

**Also checked by script:** title, table, files, box and rows stay on the same pixel when the right side opens, changes its half and closes, at 1360, 1440, 1920 and 900 px. All rows keep their places when a question is answered and when work finishes. A 3 typed in the box answers nothing. Digits do nothing on a permission. Two Esc stop nothing. The half sentence is still there after an answer from elsewhere. From the paste to the first opened file: 4 clicks. Contrast of text is at least 4.6 : 1, light and dark. The page is redrawn 3 to 7 ms after a click; that says something about these drawings only, not about the program.

## The words

One word for one thing: **任务** is the heading in the list, **对话** is a row in it. 线程 is gone from the page.

- **List:** 管家 · 工作台 · 新任务 · 搜索 · 等你 · 在跑 · 做完了 · 没做成 · 更早，14 件 · 2 件在跑 · 全部停下 · 更多 · 设置. Empty: 交代的事排在这里，办好的也收在这里。
- **Head:** title · folder · 过程 · 成果 2
- **Line above the box:** name, sentence, 等了 12 分钟 / 还剩 28 秒 · 还有 2 件 · 回答 (question) / 看看 (permission) / 去看 (finished, failed)
- **Box:** 接着说 · 说你想做什么 (new) · 想到什么就补一句，它会接着听 (runs) · 或者写你自己的回答 (asks) · 或者说怎么改，比如：先挪到一个文件夹里 (permission) · 跟管家说，@ 可以直接交给一个对话 · 停下
- **Under it:** DeepSeek V3 · 一般 · 危险的才问，管家可代批. Steward: 新任务：危险的才问，管家可代批. New task: 放在「销售周报」里
- **Model menu:** 想多久: 快, 一般, 仔细. 越仔细越慢，用量也越多。所有用 DeepSeek 的对话会一起改。 用哪个模型, 只改这个对话: 平常用它, 能看图, 在这台电脑上，不花钱. 更多模型、Claude Code、Kimi Code. 这个对话还很宽裕, 整理一下
- **Rights menu,** from least to most: 先出计划，不动手 (看完计划，你点头了再做。) · 每步都问 (改文件、跑命令之前都问你。只是看，不问。) · 改文件不问 (跑命令、往外发东西，还是问你。) · 危险的才问 (改文件、跑命令直接做，做完告诉你。付款、关机、改系统设置、发邮件，还有看不懂的命令，一定等你。删文件、装卸软件、关程序、往外发也会停下，不过管家可以按规则替你点头，每次写下理由。) · 什么都不问 (连付款、关机、发邮件也直接做，没人把关。选了会再问你一遍。). Below: 管家可代批，在设置里开着, 去改 · 只改这个对话, 新任务也这样
- **Permission:** 要删掉「扫描件」里的 23 个文件 · 不进回收站，删了找不回来。 · 都是两年没动过的，一共 412 MB。 · 看全部 23 个 · 看原命令 · 不删 · 删掉这 23 个. Not known: 我说不准这条命令会动到哪些文件 · 它要跑起来才知道。命令跑过就撤不回，拿不准就先不跑。 · 不跑 · 照样跑
- **Result:** 两页，新做的 · 撤销 · 放回来 · 打开 · 开着 · 跑了 1 条命令，命令撤不回 · 全部撤销 · 用 Word 打开 · 在文件夹里看 · 放大
- **Failed:** 没做成：DeepSeek 不认这段密钥 · 改好的 13 处都在。接上之后，从第 14 处接着改。 · 接上，接着做 · 换一个模型接着做 · 看原话
- **Steward:** 你离开了 3 小时 · 你回来了。两件等你，一件做完了。 · 看三版 · 看名单 · 去看 · 接下来：明早 9 点看一眼合同进度 · 在工作台打开
- **First start:** 先接一个 AI 服务，我才能干活 · 把服务网站给你的那几行整段贴进来，密钥、网址和模型我自己认。 · 接上 · 接上之后我会真问它一句，答上来才算好。密钥只存在这台电脑上，费用由那家服务收。 · 不知道去哪儿拿密钥？ · 自己填 · 用 Claude Code 或 Kimi Code · 请同事帮我接 · 这台电脑上已经有 Qwen 8B，不花钱，慢一些。就用它 (only when true) · 没认出密钥。 · 接上了
- **更多:** 定时任务 · 做过的事 · 它记得的 · 用量 · 一键任务和技能 · 帮手怎么分工 · 作品 · 扩展 · 看板 · 整理和清理 · 帮助
- **＋:** 添加文件 · 一键任务和技能 · 请帮手一起做 · 发出去之前藏起密钥
- **At the title and at a row:** 改名 · 置顶 · 请管家盯着 · 在这个任务里再开一个 · 交给另一个对话接着做 · 打开文件夹 · 导出 · 用量 · 删除…
- **Settings, eleven sentences:** AI 服务 · 问不问我 · 管家 · 花钱 · 提醒 · 怎么跟我说话 · 文件夹 · 隐私 · 外观和语言 · 备份 · 更新和检查 · 全部选项

## What a person of today finds where

| Today | In S |
|---|---|
| Switch 管家 / 工作台 in the top middle | the two words on top of the list; Ctrl+` |
| "2 在跑 · 2 等你", floating pill, small cards, 事项待决, 去处理 | the word in the row; the line above the box; 还有 N 件 opens all of them |
| Dialogs for question and permission | end of the talk, or the card above the box |
| Shield 智能自动 at the top | words under the box; for new tasks under the steward's box and in the settings |
| 权限 跟随全局 · 智能自动 · 只做计划 · 全自动 | 危险的才问 · 先出计划，不动手 · 什么都不问, all in one menu. "As usual" is what a new task begins with |
| 模型, 引擎, thinking, battery | the first words under the box; one menu |
| Chat Completions and other protocols | settings, AI 服务 |
| Power sign, 一键停机 | 全部停下 at the foot of the list, both views, while something runs |
| Gear menu | 设置, 更多 |
| 定时任务, 行动流水, 记得的关于你, 体检 · 用量 | 更多: 定时任务, 做过的事, 它记得的, 用量; 体检 is 更新和检查 in the settings |
| 看板, 线程操作, 清理历史 | 更多: 看板, 整理和清理 |
| Coloured bars, dots and numbers of the tasks | gone |
| Path, folder button, briefcase | folder beside the title; menu at the title |
| 交给管家盯, 回到管家 | menu at the title: 请管家盯着; the word 管家 |
| 已收工, 已连上本地服务 | the row; the connection speaks only when it is lost |
| Tabs 对话 / 班组, Agent 团队, Agent 工作流 | ＋ 请帮手一起做; 过程, 帮手, 看分工图; 更多, 帮手怎么分工 |
| Bar with steps above the talk | "做了 6 步" at the answer; while it runs its last line |
| Right side: 文件, 产物, 改动 | 成果, each file once; the folder in 过程 and in the menu at the title |
| Right side: 记忆, 用量, 记录 | 过程 for this talk; 更多 for everything |
| 技能, clip, 隐私保护 | ＋; "/" and dragging as today |
| Name, badge, model, time, tokens under every answer | 过程; ⋯ at the answer |
| 本轮变更 with 撤销 | at the files, end of the answer |
| Steward's right column with tabs, chips, second box | the slim guest: what it wants or made, 在工作台打开; direct words to a talk by @ |
| 接下来 at the steward's | last line of his overview; 更多, 定时任务 |
| 新对话 with the steward | menu at the title 管家: 从头说起…, asks first, and only once old talks can be opened again |
| 精简 / 专家 | gone; what 专家 showed is in 过程 and 全部选项 |
| 18 pages of settings | eleven sentences, search, 全部选项 |

## Where it follows a judgement, and where not

- Base B with the two words of 08b, the head line, the slim steward column and the feet of A, the failed state, small pictures and honest words of C, today's queue rules. All as asked.
- **The white side at 1440.** Not filled and not shifted by eye: the talk stands in the middle of the *window*, not of the rest. List and right side are margins of 384 px each, so the page is balanced empty and full. Compare `02` and `07`.
- **No second line in waiting rows.** The question stands in the line above the box; a row that grows would move the others.
- **过程 before 成果.** 过程 is always there, 成果 joins it later without moving it.
- **管家可代批 is shown, not switched, in the rights menu**, because it holds for the whole program.
- **都允许** follows today's rule: only several like requests to read or edit from one talk ("3 个都可以", or one by one), not across talks.

## Before building

1. "Finished, not seen" must be kept for each talk, for both views.
2. Number, size and names in a permission may only come from the program itself. Until it can do that, `03e` is the normal case for commands.
3. Strength of thinking belongs to the service today; the menu says so.
4. The sentences about the rights were set against the present texts in the locale file, not against the code. Somebody who knows the rules must check them, also "没填价钱的服务，这条管不住" in the settings.
5. Ctrl+J, Ctrl+O and Alt+← may be taken by the desktop window (WebView2). Not tried.
6. The sentence on cost in the first-start help ("几分钱到几毛钱") is my estimate and must be checked or go.
7. "May I close the window while it runs?" has no answer on the page, because I do not know the true one for ordinary talks.

## Weak points

1. The way to the list is longer than today (889 against 638 px), also to the switch and to a permission from elsewhere. Keys help only those who learn them.
2. At 900 px there is more to click than today, and an open result covers the right half of the answer.
3. The place kept free costs 44 px of height all the time.
4. One line for all news: with eight things waiting, seven are only a number until one presses it.
5. In the list with 25 talks, waiting rows can lie below the edge. Only the line above the box tells of them.
6. In the steward's view a click on a row opens the guest, in the workbench the talk. This is still one click with two results, though now in one rule: who is in the middle stays in the middle.
7. The right side is 360 px at 1440: enough to check a page, too narrow for a wide table. 放大 covers the talk.
8. Not drawn: 全部选项, the picture of the helpers, voice, windows below 900 px, several questions in one card, the talk that gets too long. English was tried on two pages for length only. No person has used it.
