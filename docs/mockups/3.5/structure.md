# Structure and words

3.3 line, commit d18541db5. 25 December 2026. The map is in `map.md`. Pictures are named by their file in `shots/`.

**How to read the marks**

- **[seen]**: on a picture or in a walk through a new installation that I started myself.
- **[text]**: found in the word files of the page (7,660 entries for each language).
- **[judged]**: my opinion. Nobody was asked and nothing was measured with real people.

---

## 0. The short version

1. **Too many names for too few things.** The program has about 60 nouns. A person needs ten in the first month. Four families do most of the damage: helpers have ten names, results seven, “it waits for you” ten and more, folders four.
2. **The settings are three things in one window**: about 20 real choices, about 100 things the program can decide itself, and places or acts that are not settings at all: seven of the 18 pages, and besides them timed tasks, the log, what it remembers and backup. Of 246 settings I would keep 30 in sight; as a person counts them, that is 20.
3. **Everything has several doors, and the doors lead to different rooms.** One question of a thread shows in up to ten places over both views (seven at once in the workbench) and can be answered in three different forms. The same four files stand in two neighbouring tabs. A preference told to the steward does not reach the threads.

One fact for fairness. Both causes were good decisions:

- On 1 October the maintainer asked for **everything that can be set to be put into the settings** (noted at the top of `settings-catalog.js`). About 70 settings that lived only in a file came in that way. It was right to make them reachable. It was the page that did not change. So nothing below asks to delete what can be set; it asks for **one page 「全部选项」 with a search box**, and a short window in front of it.
- In September the maintainer decided on a short list of words and on a budget of words for each place (plan 34, 2.4 and 2.10.4). **Most of what I propose is that decision, kept again.** Section 3 shows where it was lost.

---

## 1. What the map shows

| Observation | Where |
|---|---|
| 2 views, each in 2 forms (精简, 专家): four programs to learn. The word on the right tab even changes between them: 「Agent 工作流」 becomes 「AI 工作」 | `30-right-agent-runs`, `80-simple-right-agent-runs` |
| 18 pages of settings, 21 windows, 15 menus and pop-ups, 13 tabs | `map.md` |
| Three ways lead out of the lower left corner into the settings: a person clicks 「定时任务」 and stands in 「设置 › 管家」, under a line 「只看「定时任务」」 | `50-pocket-schedule`, `50-pocket-decisions`, `50-pocket-memory` |
| 「体检 · 用量」 promises two things and gives one: in the workbench only the costs, in the steward's view only the health check. In 精简 the costs open **without any tab being marked**, because that tab is hidden there | [seen] `structure-shots/first-start-workbench-simple.png` |
| Three “first steps” on one screen of a new installation: left “connect a model first”, middle “first step: choose a folder”, below it “AI engine is ready: Claude Code”. The guide announces 六步 and has seven | [seen] same picture, `02-wizard-2` |
| Ctrl+K knows the pages of the settings but not what is on them. 朗读, 通知, 深色, 定时, 预算, 备份, 隐私, 加密, 思考强度 find nothing, only the offer to search the threads. There is no search box inside the settings either | [seen] walk |
| Two rules for saving. Most things save at once, but services, privacy, the making of pictures and film, roles, the word list and the keeping of old files each have a save button of their own | [seen] walk; the window itself warns about it at the bottom |

---

## 2. All nouns

**Month 1** = does an ordinary person need the word in the first month? English is what the page says today; where two are given, both are on the screen.

### 2a. The work itself

| 中文 | English | What it is | Overlaps with | Month 1 | Proposal |
|---|---|---|---|---|---|
| 任务 | Task | One matter; holds one or more threads. Heads the left column | 事项, 一件, 线程 | **yes** | **The one word** for a line in the list |
| 线程 | Thread | One conversation with its own model, rights and folder. In 343 entries | 任务, 对话 | no | Appears only when a task has a second one |
| 对话 | Conversation, talk | (a) the tab beside 班组, (b) what one says to the steward (「新对话」), (c) in 「对话余量」 the memory of the model | 线程 | yes | The everyday word for what is inside a task |
| 事项 | Task (decisions) | Only in 「事项待决」 | 任务, 等你 | no | Goes |
| 一件, 另起一件 | Start a task | Tell the steward to begin something new | 新线程 | no | 「新任务」 in both views |
| 交办, 委托书 | Dispatching, commission | What the steward hands to a thread | 任务 | no | Stays inside the steward's column |
| 回合, 轮 | Turn, turn | One question and its answer. 「第 4 轮」 at the right, 「第 3 回合」 at the steward's, 「本轮」 in the talk | each other | no | One word, 「这一次」 or the time of day |
| 收工, 完成, 做完, 交付 | Done, Completed, Finish, Delivered | It is finished | each other | yes | 「做完了」 |
| 验收, 验收项 | Acceptance, review | Points to tick off | 步骤, 待办 | no | “Points to check”, only if there are any |
| 计划, 步骤, 待办 | Plan, step, to-dos | What it wants to do | 只做计划 (a level of rights) | no | One list in the talk |
| 接力, 接力关系 | Relay, related threads | One thread continues with the result of another | 工作流, 任务内自动交接 | no | Out of sight |

### 2b. Who works

| 中文 | English | What it is | Overlaps with | Month 1 | Proposal |
|---|---|---|---|---|---|
| 如意 | Ruyi | The program **and** the steward **and** the assistant in a talk | 管家 | **yes** | The program, and whoever speaks to you |
| 管家 | Steward | The one who watches over the tasks, and the name of a view | 如意 | **yes** | The role only |
| 工作台 | Workbench | A view, and half of the program's full name | 如意工作台 | yes | See section 6 |
| 班组 | Crew | The canvas with the helpers of a thread | all below | no | **帮手** |
| Agent 团队 | Agent team | Button: use helpers for the next message | 班组 | no | Behind 「＋」: “let several work on it” |
| Agent 工作流, AI 工作 | Agent workflows, AI work | A drawn plan for helpers; also the tab with their runs | 班组 | no | Editor in 更多 |
| 助手, 帮手 | Helper | One of them, as the talk and the left column say | 子代理 | no | **帮手**, the only word |
| 子代理, 代理, 临时代理 | Sub-agent, agent, ad-hoc agent | The same one, as the settings say | 助手 | no | 帮手 |
| 成员 | Member | The same one, on the canvas | 助手 | no | 帮手 |
| 节点 | Node | The same one, in the editor. In 83 entries | 助手 | no | Only in the editor |
| Agent 角色 | Agent role | Ten ready-made characters, with English names | 技能 | no | Only in the editor |
| 任务池 | Task pool | New work that helpers propose | 任务 | no | Out of sight |

### 2c. Where, and what comes out

| 中文 | English | What it is | Overlaps with | Month 1 | Proposal |
|---|---|---|---|---|---|
| 工作文件夹 | Workspace folder, working folder, workspace | The folder a task works in | next two | **yes** | **文件夹** |
| 工作区 | Workspace | The same folder, once it is in the list with rights. Also a small blue label over the right column | 工作文件夹 | no | 文件夹 |
| 项目 | Project | For the memory: the same folder. In 「项目与进度」: the right column. In HyperLink: a work | 工作区 | no | 文件夹 |
| 文件 | Files | The tree of the folder | 产物 | yes | Second part of the column, 「文件夹」 |
| 产物 | Artifacts | Files made in this thread | 改动, 作品, 交付 | **yes** | **成果** |
| 改动, 变更 | Changes | Files made or altered in this thread, with undo | 产物 | yes | 成果 |
| 交付, 它交付的原文 | Delivery, what it delivered | The last answer, sometimes with files | 产物 | no | 成果 |
| 作品, HyperLink 作品 | Works, library, HyperLink project | Movements, voices and transcripts made by the add-on | 产物 | no | A kind of 成果 |
| 现场 | Worksite | Heading over two buttons in the steward's column | 改动, 作品 | no | Goes |
| 检查点 | Checkpoint | What undo is made from | 改动 | no | Never on screen |

### 2d. Ready-made ways of doing things

| 中文 | English | What it is | Overlaps with | Month 1 | Proposal |
|---|---|---|---|---|---|
| 一键任务 | Playbooks **and** one-click tasks | A form that starts a job (16 built in) | 命令, 模板 | **yes** | Keep, with one English name |
| 技能 | Skills **and** skills / commands | Written advice that the model reads (20 built in) | 一键任务 | no | Chosen by the program; list in the library |
| 命令 | Command | (a) 13 texts called with “/”, (b) something run in the terminal | 一键任务 | no | (a) becomes 一键任务 |
| 提示词模板 | Prompt template | A text of one's own, saved **only in this browser** | 一键任务 | no | Becomes 一键任务, and so survives a move |
| 工作流模板 | Workflow template | A ready drawing for helpers | 一键任务 | no | Only in the editor |
| 定时任务 | Scheduled task | A task at a time | 任务 | **yes** | Keep. A page of its own |

### 2e. What it knows

| 中文 | English | What it is | Overlaps with | Month 1 | Proposal |
|---|---|---|---|---|---|
| 记忆, 工作台记忆, 记忆库 | Memory, workbench memory, library | Notes given to threads, 全局 or 当前项目 | next ones | **yes** | **「它记得的」**, one page |
| 核心记忆 (生效, 候补, 席位) | Core memory | Notes that go along every time | 记忆 | no | A pin: “always take along” |
| 管家记得的关于你 | What the steward remembers about you | Notes only for the steward | 记忆 | yes | Same page, mark “only for the steward” |
| 线程笔记 | Thread notes | The program's own notes when it shortens a talk | 记忆 | no | Out of sight |
| 自定义指令 | Custom instructions | A text for every thread | 核心记忆, 口吻 | no | Card 「怎么跟我说话」 |
| 语音词库 | Voice word list | Names and terms | 记忆 | no | Same page as 它记得的, own part |

### 2f. What it runs on, and what it may do

| 中文 | English | What it is | Overlaps with | Month 1 | Proposal |
|---|---|---|---|---|---|
| 模型 | Model | | | **yes** | Keep |
| 服务商, Provider, 端点 | Provider, endpoint | Who runs the model | 引擎 | once | **服务**, only when connecting |
| 引擎 | Engine | Which service and which protocol: 「DeepSeek · Chat Completions」. Also “motion engine” | 服务商 | no | Goes from the screen; 「Claude Code」 stands in the list of models |
| Agent CLI, 命令行引擎 | Agent CLI | Claude Code or Kimi Code on this computer | 引擎 | no | “Claude Code on this computer” |
| 主模型, 强模型, 快速模型 | Main, strong, fast model | Who does what | each other | once | Two: 主力, 省事 |
| 思考强度, 推理强度 | Thinking effort | Two names on two pages | each other | later | With the model |
| 上下文, 对话余量, 压缩 | Context, compact | How much of the talk the model still sees | 记忆 | no | Shown only when it gets short |
| token, 令牌 | tokens, tokens | Two names | 用量 | no | Only in 用量 |
| 权限 (five levels) | Permission | Does it ask first | next ones | **yes** | Keep, in words: 「动手前问我」 |
| 能力总闸, 总是允许, 外部工具的权限档, 工作区 读写执行 | Main switches, always allow, tiers, folder rights | Four more layers of the same | 权限 | no | One page for those who look for it |
| 自主性授权书 | Autonomy grants | Leave given for unattended work, a bar over the talk | 权限 | no | A line in the talk: “may go on alone until …” |
| 工具, 连接器, MCP, 组件, 模块, 插件 | Tool, connector, MCP, component, module | Things that extend the program | each other, 技能 | no | **扩展**, one list |

### 2g. What happened

| 中文 | English | What it is | Overlaps with | Month 1 | Proposal |
|---|---|---|---|---|---|
| 行动流水 | Action log | What the steward did, with undo | 记录 | no | **「做过的事」**, for steward and threads |
| 记录 = 审计时间线 | Activity = audit timeline | Every step of the program, in its inner names (`steward_contract_unparsed`, `econ_call_totals`) | 日志 | no | To 体检, for experts |
| 日志, 调试记录 | Logs, debug logs | For finding faults | 记录 | no | To 体检 |
| 用量, 花费, 成本 | Usage, spending, cost | Three names | each other | later | **用量** |
| 体检 | Diagnostics, health, health check | Does everything work | 能力矩阵 | no | Keep; tell only when something is wrong |
| 能力矩阵 | Capability matrix | What the chosen model and this computer can do | 体检 | no | Goes into 体检 |

---

## 3. The September decision, and today

Plan 34 settled the words and the space. This is what became of it.

| Decided in September | Today |
|---|---|
| Words for state: only 等你, 在跑, 排队, 已收工, 失败 (and paused) | For **waiting** I count, on the pictures alone: 等你 · 等你处理 · 需要你 · 它在问你 · 它等你放行 · 等你确认 · 等你拍板 · 等你同意 · 等待决定 · 事项待决 · 模型提问 · 需要你的选择. For **running**: 在跑, 进行中, 运行中 |
| Buttons for yes and no | 允许／拒绝, 允许这一次／拒绝这一次, 放行 [text], 就地回答, 在窗口里回答, 回答, 去看, 去处理 |
| One control for one thing: rights, model and engine of a thread once in each view | Kept for the thread. But the rights stand in the top line too, and the model again in every answer |
| The steward does not explain his machinery (no 收件箱, 回合) | 行动流水: 「第 7 条收件箱事件 · 自理动作 · steward-retry」 and a target named `sess_67a9bb53098b20ab`. Over each delivery: 「第 3 回合」 |
| A number only where it changes what one does | 任务 13, 官网改版 5, 上线前检查 ↻1, 更早 9, 本轮变更 1, 29K / 131K · 22%, ↑65.5K ↓642 |
| 班组 as the one word for the panel | On one screen today: 班组, Agent 团队, Agent 工作流 (`11-workbench-chat-end`); in the talk below it 助手, in the left column 帮手, in the settings 子代理 |

**Two numbers that contradict each other.** `51-board`: the top line says 「1 在跑」, the board below it says 「在跑 3」. The board counts the waiting ones as running. Both are right in their way, and the reader can only think that one is wrong.

**A colour that says two things.** In the left column the dot is the colour of the *task*: 官网改版 is brick red, 合同归档 is green. In the steward's right column the same dot is the *state*. So five threads carry a red mark and nothing is wrong with them (`21-steward-busy`).

---

## 4. In more than one place

| What | Places [seen] | Where it should live |
|---|---|---|
| **It waits for you** | Top line; group; line under the task; chip and line at the thread; quiet card; pill; steward's sentence, 「去处理」, 「事项待决」, his column; Windows notice. On `11-workbench-chat-end` seven at once | Left column on top, and in the talk. One pop-up, only for what is **not** on screen |
| **Answering it** | Window 等你同意 or 模型提问; window 事项待决; card in the steward's column; card in the talk; the open pill | One form, opened from anywhere |
| **Files of the task** | 文件, 产物, 改动, card 本轮变更, links in the text; again 产物 and 改动 at the steward's. In the example four of the five results are also the four changes | 成果 |
| **Rights** | Top line, line over the talk, settings, wizard; for the steward one more list | At the input box; the rule for new tasks in the settings |
| **Model and service** | Two chips over the talk, two marks on each answer, under each answer, pill on the start page, steward's column | At the input box. At an answer only if it was another one |
| **Choosing a model for something** | 模型分配, 服务商 (子代理), 语音识别, Agent CLI, Agent 角色, the battery, wizard, Ctrl+K, chip | Two choices in the settings, the rest at the input box |
| **Timed tasks** | Lower left; 「接下来」; two groups on the page 管家, one switch in a third group, one wait time | A page of its own |
| **How long to wait for you** | Five settings on two pages: 权限请求, 提问, 先暂停, 暂停最多保留, 定时任务遇到提问 | One |
| **Go on after a restart** | 权限与安全 and 管家. The second one's first choice reads 「跟随线程的自动续跑设置」 | One |
| **The desktop** | 能力总闸, 桌面 MCP, and at the thread | One switch |
| **Folders** | 默认工作文件夹, 工作区 list, 如意自己开的文件夹, 额外可访问的目录, folder button, tabs in 文件 | One list |
| **How it speaks** | 输出风格, 自定义指令, 管家口吻, and as a note in the memory | One card |
| **Usage** | Tab, line under each answer, lower left, crew foot, 用量与限额 | One page; at an answer only on demand |
| **Theme, help, export, compacting** | Gear or thread, settings, Ctrl+K | Fine: Ctrl+K may repeat everything |
| **Changing the view** | Switch, Ctrl+`, 「回到管家」, 「在工作台打开」, 「切到管家界面」 in the settings, Ctrl+K | Switch and 「在工作台打开」 |

Ctrl+K repeating things is good. The rule is only for what stands on the screen without being asked.

---

## 5. What could be merged or put out of sight

In the order of gain. Every one says what is lost.

### 1. 任务, and 线程 only when there are two
Today the column is called 任务 and counts tasks, the search in it looks for 线程, and the button makes a 线程 or 「一件」.
**After:** one line is a 任务. The button is 「新任务」 in both views. If a task has several talks, they are shown under it, as now, and there the word 线程 may stand.
**Lost:** a precise word in the everyday place; the maintainer uses 「线程」 daily and would have to agree. 343 entries and the manual would be looked through. The data stays.

### 2. One word for helpers: 帮手
Ten names today. **After:** 「帮手」 everywhere a person reads. The tab 班组 is there only once there are helpers. 「Agent 团队」 goes behind 「＋」. Editor, templates, roles and relay stand together behind 更多.
**Lost:** the quick way to prepare a workflow before a task has any helpers; one click more for people who press 「Agent 团队」 daily. Their button could stay once it was used a few times — [judged], risky, because things that move by themselves are hard to find. Better: they can pin it.

### 3. 成果 instead of 产物, 改动, 交付, 作品
**After:** the column has **成果** (each file once: open, show in folder, see what changed, undo) and **过程** (steps, helpers, the folder, usage). It opens when there is something. A HyperLink work is a result with a player.
**Lost:** the list of *all* changes of a thread in the order of the turns, which people who write programs need: keep it as a way of sorting 成果. The door to works of other tasks: an entry 「作品库」 in 更多, only if the add-on is installed.

### 4. One page 「它记得的」
Two memories today, and the page of the steward says: 「这些只进管家自己的提示词，不会进普通线程」. The made-up example of the camera shows what this leads to: both hold nearly the same sentence, “conclusion first”. Said to the one, it does not count for the other.
**After:** one page, a list of sentences. Each has two marks: *where* (everywhere, or only in this folder) and *for whom* (all, or only the steward). “Always take along” is a pin. Capacity, seats and candidates are gone from sight.
**Watch out:** private notes to the steward must not silently begin to go to threads, and through them to other services. Old ones keep the mark “only the steward”; the page asks once.
**Also:** 「当前项目」 in the memory is nothing but the folder. Nobody can know this from the screen. If it says 「只在「销售周报」里用」, one sees why a new folder does not know anything, and there is a natural place for “use it in this folder too”.

### 5. 「文件夹」 for 工作区, 工作文件夹, 项目
**Lost:** nothing for people. The technical word may stay in the manual for administrators.

### 6. 引擎 disappears behind 模型
**After:** one label at the input box with model and strength of thinking. Claude Code and Kimi Code stand in the list like a model, with 「在这台电脑上」. The protocol (Chat Completions) is never shown.
**Lost:** seeing at a glance over which protocol it goes, which helps in finding faults: into 体检 and into the details of an answer.

### 7. One library: 一键任务 first, 技能 second
Commands and prompt templates turn into 一键任务. Skills are picked by the program; who wants one always, marks it there.
**Lost:** the difference between “starts at once” and “fills the box”. Each card says it in its button: 「开始」 or 「放进输入框」.

### 8. 「做过的事」 for people, everything else to 体检
The tab 记录 shows ordinary people inner names of the program. **After:** a list in sentences (“sent …”, “deleted 23 files”, “went on by itself”) with undo, for the steward and for all tasks. The raw list, logs and debug records go to 体检.
**Lost:** one click more for whoever looks for faults.

### 9. 精简 and 专家 become one
The camera measured that 精简 takes away about a tenth. It renames things, hides two tabs, and nobody can say beforehand what it does. New installations start in 精简, so **people who have used it for months and new people do not see the same program**.
**After:** one form. Good parts of 精简 become the rule: 「在「销售周报」里干活」 instead of the path, 「对话已用 22%」 instead of 29K / 131K, file name instead of full path.
**Lost:** those who want paths and numbers always visible: one switch 「总是显示路径和用量」 in 全部选项.

### 10. Names for the steward
The view is called 管家, its head says 如意, the box says 「跟如意说点什么」, and beside it 「不经管家」. In the workbench a hint says 「告诉 Ruyi」, meaning another one.
**After:** the program is 如意. Who speaks to you is 如意, in both views. 管家 is what she is *doing* when she watches over tasks.
**Lost:** nothing, if the view keeps its name.

### What I would not merge
- **Rights for tasks and 「管家可以按规则替我批」.** It looks like one more level, but it is another question: who may say yes in my place. It has to stand on its own.
- **定时任务** into anything. A clear thing with a clear name.
- **Undo** must stay as visible as today, wherever 改动 goes.

---

## 6. The two views

**Kept as decided.** I found no evidence against looking at the same work in two ways, and `others.md` finds none either. Three things that blur them are cheap to mend:

| Blur | Mend |
|---|---|
| The view can be changed in six ways, and 「回到管家」 stands in the head line of the threads although the switch is always there | Remove that button. 「交给管家盯」 stays; it is something else |
| The big button means something different in each view | Same word, 「新任务」. In the steward's view one goes on talking to him |
| The steward's column holds a second workbench: tabs, second input box, model, rights, stop | Keep answer, result and 「在工作台打开」. A talk with the thread belongs to the workbench |

The last one costs something: people who never want to leave the steward can write to a thread directly there today. Ask the maintainer how often he does it.

---

## 7. All settings

246 different settings, as the camera counted them. I went through each on a new installation.

- **Who**: everyone / heavy user / keeper (whoever looks after the computer or the services) / maker (whoever builds Ruyi).
- **How often** a person who needs it changes it: never / once / now and then. All of this is [judged].

| Verdict | Meaning | Number |
|---|---|---:|
| **KEEP** | stays in the short settings | 30 |
| **BESIDE** | goes to the thing it is about | 41 |
| **MERGE** | becomes part of another one | 17 |
| **AUTO** | the program decides; still reachable in 「全部选项」 | 99 |
| **EXPERT** | needed by some; in 「全部选项」, in a readable group | 56 |
| **GO** | can go | 3 |

- **198 of 246** I would expect a person never to touch. **146** the program could decide itself, **49** more in part.
- Only **47** are for everyone, and 15 of those belong beside the thing.
- The page 高级 has 37 settings; 36 of them are questions only a maker asks. The text of its largest group says itself: touch these only when looking for faults or comparing.

### The short window: 5 pages, 20 choices

The 30 of KEEP make 20 choices: four levels of hiding are one choice, service and model go together, and the fields of a service are one card.

| Page | What is on it |
|---|---|
| **模型** | The connected services (choose one, key, address if it is your own, model) · main model · light model for small things · web search |
| **动手与安全** | Does it ask first (new tasks) · how long it waits for you · what is hidden before sending · keep keys encrypted · default folder and list of folders |
| **管家与提醒** | On or off · name · how far it may go by itself · may it say yes in your place · notices · quiet hours · stop at so much per day · budget per month |
| **外观与说话** | Language · light or dark · how it speaks to me |
| **这台电脑** | Three acts, no switches: back up and restore · update · health check |

Under it **「全部选项」**: one long page, by groups, **with a search box**, in which each line says what it does, what it is set to, and “back to the usual”. Changed ones first. What the maintainer asked for in October stays true: everything can be reached.

**Out of the settings altogether:** 定时任务, 做过的事, 它记得的, 技能库 with 一键任务, 扩展 (components, connectors, migration), backup.

### Every single one

#### 基础 (18)  —  KEEP 7, BESIDE 5, MERGE 2, EXPERT 2, GO 1, AUTO 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 语言 | everyone | once | yes | **KEEP** | follows Windows; stays as a choice |
| 界面模式（精简／专家） | everyone | once | yes | **GO** | replaced by things that appear when they are used. Lost: the one-click way back to “everything on” |
| 输出风格（详细／简洁） | everyone | once | part | **MERGE** | one card 「怎么跟我说话」 together with the free text and the steward's tone |
| 启动默认视角 | everyone | never | yes | **AUTO** | open where one was last time |
| 默认工作文件夹 | everyone | once | part | **KEEP** |  |
| 添加工作区 | everyone | now and then | no | **BESIDE** | the folder menu already has “browse” and “paste a path” |
| 每个文件夹的 读／写／执行 | heavy user | once | no | **EXPERT** | on the row of the folder, behind “more” |
| 允许工作区外读写 | heavy user | once | no | **EXPERT** | beside the folders; one sentence instead of 210 characters |
| 开启本机通知 | everyone | once | no | **KEEP** | also ask once, when something waits for the first time |
| 免打扰开始 | everyone | once | part | **KEEP** | one line “quiet from … to …” |
| 免打扰结束 | everyone | once | part | **KEEP** |  |
| 安静卡「稍后」推迟多久 | everyone | never | yes | **BESIDE** | the button 「稍后」 offers half an hour / tonight / tomorrow |
| 关闭页面时同时结束正在运行的任务 | everyone | never | no | **BESIDE** | ask on closing, only while something runs |
| 界面主题 | everyone | once | yes | **KEEP** | once; today also in the gear menu and the palette |
| 自定义指令 · 给每条线程的话 | everyone | once | no | **KEEP** | heart of the card 「怎么跟我说话」 |
| 如意自己开的文件夹 · 根目录 | heavy user | never | yes | **MERGE** | a folder inside the default work folder |
| 朗读声音 | everyone | once | yes | **BESIDE** | at the read-aloud button of an answer |
| 朗读语速 | everyone | once | no | **BESIDE** | same place |

#### 权限与安全 (32)  —  BESIDE 11, EXPERT 9, KEEP 7, MERGE 4, AUTO 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 脱敏：关闭 | everyone | once | no | **KEEP** | the four together are one choice; also reachable at the input box (「隐私保护」) |
| 脱敏：密钥保护 | everyone | once | no | **KEEP** | same choice |
| 脱敏：个人信息保护 | everyone | once | no | **KEEP** | same choice |
| 脱敏：保密内容保护 | heavy user | once | no | **KEEP** | same choice |
| 同时隐藏路径、网址 | heavy user | never | part | **EXPERT** |  |
| 加密保存本地凭据 | heavy user | once | part | **KEEP** | could be on for new installations if the move to a new computer is told clearly |
| 自定义规则 · 类型 | keeper | never | no | **EXPERT** | own window “own rules”, opened from the choice above |
| 自定义规则 · 类别 | keeper | never | part | **EXPERT** | same window |
| 自定义规则 · 内容 | keeper | never | no | **EXPERT** | same window |
| 自定义规则（JSON） | keeper | never | no | **EXPERT** | same window |
| 试验 · 合成样本 | keeper | never | yes | **EXPERT** | same window |
| 试验样本 | keeper | never | no | **EXPERT** | same window |
| 凭据恢复包密码 | heavy user | never | no | **BESIDE** | asked while exporting; the pack itself is one more kind of backup |
| 备份 · 存到哪个文件夹 | everyone | now and then | part | **BESIDE** | “back up” is an act, not a setting: its own small window |
| 备份 · 用口令保护 | everyone | now and then | no | **BESIDE** | same window |
| 备份 · 也含网页缓存 | heavy user | never | yes | **BESIDE** | same window, behind “more” |
| 备份 · 也含代理的工作副本 | heavy user | never | yes | **BESIDE** | same window, behind “more” |
| 恢复 · 备份文件 | everyone | never | no | **BESIDE** | same window |
| 恢复 · 口令 | everyone | never | no | **BESIDE** | asked only if the file has one |
| 恢复 · 新文件夹 | everyone | never | yes | **BESIDE** | same window |
| 恢复后先停用定时任务 | heavy user | never | yes | **BESIDE** | same window |
| 新线程默认权限 | everyone | once | no | **KEEP** | today also in the top line and in the wizard |
| 权限请求等多久 | heavy user | never | part | **KEEP** | becomes the one question “how long do I wait for you” |
| 提问等多久 | heavy user | never | part | **MERGE** | into the one above |
| 命令行引擎的权限弹窗桥接 | keeper | never | yes | **AUTO** | always on; off makes the program unsafe without saying so |
| 能力总闸 · 允许执行命令 | keeper | never | no | **EXPERT** | main switches for careful houses |
| 能力总闸 · 允许操作桌面 | keeper | never | no | **EXPERT** | the one switch for the desktop (see 集成) |
| 外部工具的权限档 · 工具名 | keeper | never | no | **BESIDE** | on the row of the connector |
| 外部工具的权限档 · 档位 | keeper | never | part | **BESIDE** | same |
| 等不到答复时先暂停 | heavy user | never | yes | **MERGE** | into “how long do I wait”: afterwards it always keeps the step and pauses |
| 暂停最多保留 | keeper | never | yes | **MERGE** | same |
| 重启后自动续跑 | heavy user | never | part | **MERGE** | same thing as the steward's 「重启后自动续跑」 |

#### 用量与限额 (34)  —  AUTO 22, EXPERT 4, MERGE 3, BESIDE 3, KEEP 2

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 每月预算金额 | everyone | once | no | **KEEP** | or beside the monthly sum |
| 币种 | everyone | never | yes | **MERGE** | part of the amount |
| 管家每天最多花 | heavy user | never | part | **MERGE** | into one daily stop |
| 全部线程每天最多花 | heavy user | once | part | **KEEP** | the one daily stop |
| 管家每小时最多几个回合 | keeper | never | yes | **AUTO** | a fuse against running wild; the program shows it only when it blows |
| 全部线程每小时最多几个回合 | keeper | never | yes | **AUTO** | same |
| 工具调用起始轮数 | maker | never | yes | **AUTO** |  |
| 最大轮次 --max-turns | maker | never | yes | **EXPERT** | line-command engine only |
| 同时最多跑几条线程 | heavy user | never | yes | **BESIDE** | already stands at the top of the board |
| 允许同一工作区并行 | keeper | never | yes | **AUTO** |  |
| 子代理每阶段并发数 | maker | never | yes | **AUTO** | follow the limits the service answers with |
| 子代理每回合总数 | maker | never | yes | **AUTO** |  |
| 后台任务跑完后自动唤醒对话 | heavy user | never | yes | **AUTO** |  |
| 工作流节点数上限 | maker | never | yes | **AUTO** |  |
| 节点自动收尾 | maker | never | yes | **AUTO** |  |
| 多久没动静算卡住 | maker | never | yes | **AUTO** |  |
| 启用回合预算 | keeper | never | part | **EXPERT** |  |
| 每回合 token 上限 | keeper | never | part | **EXPERT** |  |
| 提前提醒（%） | maker | never | yes | **AUTO** |  |
| 启用长命令时间预算 | maker | never | yes | **AUTO** |  |
| 跑多久提醒 | maker | never | yes | **AUTO** |  |
| 跑多久结束 | maker | never | yes | **AUTO** |  |
| 上下文用到多少自动压缩 | maker | never | yes | **AUTO** |  |
| 对话到多少 token 自动压缩 | heavy user | never | no | **EXPERT** | a real choice between money and quality, but for few |
| 同时保持的命令行窗口 | maker | never | yes | **AUTO** |  |
| 工作流新任务要不要你批 | keeper | never | part | **BESIDE** | asked when a workflow starts |
| 自动批准上限 | keeper | never | yes | **BESIDE** | same |
| 按工作量自动选模型 | heavy user | never | yes | **MERGE** | into the pair “main model / light model” |
| 助手各用各的文件夹 | maker | never | yes | **AUTO** |  |
| 每回合带几条相关记忆 | maker | never | yes | **AUTO** |  |
| 核心记忆最多几条 | maker | never | yes | **AUTO** |  |
| 核心记忆字数上限 | maker | never | yes | **AUTO** |  |
| 线程里固定选用的记忆 | maker | never | yes | **AUTO** |  |
| 相关记忆索引字数上限 | maker | never | yes | **AUTO** |  |

#### 管家 (25)  —  AUTO 8, EXPERT 7, KEEP 4, BESIDE 4, MERGE 2

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 打开管家 | everyone | never | no | **KEEP** |  |
| 管家的名字 | everyone | once | no | **KEEP** | fun, cheap, personal |
| 口吻偏好 | everyone | once | no | **MERGE** | card 「怎么跟我说话」 |
| 失败自动重试一次 | heavy user | never | yes | **EXPERT** | one of eight behind a single choice “how far may it go” |
| 重启后自动续跑 | heavy user | never | part | **EXPERT** | same |
| 任务内自动交接 | heavy user | never | yes | **EXPERT** | same |
| 需要时自己新开线程 | heavy user | never | yes | **EXPERT** | same |
| 定时任务先由管家安排 | heavy user | never | yes | **EXPERT** | same |
| 没做完时让线程接着做 | heavy user | never | part | **EXPERT** | same |
| 管家可以替你回答提问 | everyone | once | no | **KEEP** | turns into the single choice: watch only / carry on / also decide small things |
| 管家可以按规则替我批 | everyone | once | no | **KEEP** | a matter of safety: must stay in sight on its own |
| 多久看一次收件箱 | maker | never | yes | **AUTO** |  |
| 多久没动算一次新到访 | maker | never | yes | **AUTO** |  |
| 和管家的对话保留多久 | heavy user | never | part | **EXPERT** | a matter of privacy for some |
| 管家上下文预算 | maker | never | yes | **AUTO** |  |
| 用到几成触发压缩 | maker | never | yes | **AUTO** |  |
| 自动给每条线程起名字 | heavy user | never | yes | **AUTO** |  |
| 左栏最近保留多少条线程 | heavy user | never | yes | **AUTO** | “earlier” plus search do the same |
| 记得的关于你 · 改这一条 | everyone | now and then | no | **BESIDE** | a place of its own (section 5, merge 4), not a page of settings |
| 行动流水 · 按线程 | heavy user | now and then | no | **BESIDE** | a filter of the log, not a setting |
| 行动流水 · 按日期 | heavy user | now and then | no | **BESIDE** | same |
| 运行定时任务 | heavy user | never | no | **BESIDE** | “pause all” on the page of timed tasks |
| 定时任务遇到提问等多久 | heavy user | never | part | **MERGE** | “how long do I wait for you” |
| 每小时最多主动叫你几次 | heavy user | never | yes | **AUTO** |  |
| 每次到访最多读多少字 | maker | never | yes | **AUTO** |  |

#### 模型分配 (25)  —  EXPERT 8, BESIDE 8, KEEP 4, MERGE 3, AUTO 2

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 对话主模型 · 服务商 | everyone | now and then | no | **KEEP** | main model; also changeable at the input box |
| 对话主模型 · 模型 | everyone | now and then | no | **KEEP** |  |
| 新线程默认引擎 | heavy user | never | yes | **MERGE** | “last used” is the right rule and needs no switch |
| 管家用的服务商 | heavy user | never | yes | **EXPERT** | default: light model if there is one, else main |
| 管家用的模型 | heavy user | never | yes | **EXPERT** |  |
| 强模型 · 服务商 | heavy user | never | yes | **MERGE** | = main model |
| 强模型 | heavy user | never | yes | **MERGE** | = main model |
| 快速模型 · 服务商 | heavy user | once | part | **KEEP** | the second and last choice: “light model for small things” |
| 快速模型 | heavy user | once | part | **KEEP** |  |
| 子代理用的服务商 | heavy user | never | yes | **EXPERT** |  |
| 子代理用的模型 | heavy user | never | yes | **EXPERT** |  |
| 压缩用的服务商 | maker | never | yes | **EXPERT** | today also behind the battery |
| 压缩模型 | maker | never | yes | **EXPERT** |  |
| 改字用的大模型 · 服务商 | heavy user | never | yes | **EXPERT** |  |
| 改字用的大模型 | heavy user | never | yes | **EXPERT** |  |
| 参考视频 | heavy user | never | part | **BESIDE** | all ten: on the card of the service that can do it, or asked when somebody first wants a picture, film, voice or sound |
| 参考视频 · 模型 ID | heavy user | never | part | **BESIDE** | same |
| 参考视频 · 生成接口 | keeper | never | yes | **AUTO** | follows from service and model |
| 参考图 | heavy user | never | part | **BESIDE** | same |
| 参考图 · 模型 ID | heavy user | never | part | **BESIDE** | same |
| 参考图 · 生成接口 | keeper | never | yes | **AUTO** | follows from service and model |
| 配音 | heavy user | never | part | **BESIDE** | same |
| 配音 · 模型 ID | heavy user | never | part | **BESIDE** | same |
| 音效 | heavy user | never | part | **BESIDE** | same |
| 音效 · 模型 ID | heavy user | never | part | **BESIDE** | same |

#### 模型服务商 (20)  —  AUTO 10, KEEP 5, EXPERT 3, BESIDE 1, MERGE 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 选一家服务商（模板） | everyone | once | no | **KEEP** |  |
| 名称 | everyone | never | yes | **AUTO** | from the template, can be renamed on the card |
| 接口地址 | everyone | once | part | **KEEP** | only for own or local services |
| API 密钥（示例一） | everyone | once | no | **KEEP** | the one thing nobody else can fill in |
| API 密钥（示例二） | everyone | once | no | **KEEP** | the same field of a second service, counted twice by the camera |
| 默认模型 | everyone | once | part | **KEEP** |  |
| 模型清单 | heavy user | never | yes | **AUTO** | fetched from the service |
| 接口类型（Chat／Responses／Anthropic） | keeper | never | yes | **AUTO** | try it out when testing the connection |
| 推理强度 | everyone | now and then | part | **BESIDE** | with the model at the input box |
| 语音接口类型 | keeper | never | yes | **AUTO** |  |
| 给子代理用 | heavy user | never | yes | **MERGE** | same as 模型分配 · 子代理 |
| 按模型设置原生媒体输入（示例一） | keeper | never | yes | **AUTO** | known from the model list or by one trial |
| 按模型设置原生媒体输入（示例二） | keeper | never | yes | **AUTO** | same field, second service |
| 音频输入 | keeper | never | yes | **AUTO** |  |
| 视频输入 | keeper | never | yes | **AUTO** |  |
| 上下文窗口 | keeper | never | yes | **AUTO** | today also behind the battery, there as ten buttons |
| 视觉历史预算 | maker | never | yes | **AUTO** |  |
| 采样温度 | keeper | never | yes | **EXPERT** |  |
| 备用端点 | keeper | never | no | **EXPERT** |  |
| 额外请求头 | keeper | never | no | **EXPERT** |  |

#### 语音识别 (7)  —  EXPERT 3, AUTO 3, BESIDE 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 添加识别模型 · 服务商 | heavy user | once | part | **EXPERT** | behind the four plain levels 轻度 / 标准 / 重度 / 关闭, which are good |
| 添加识别模型 · 模型名 | heavy user | once | part | **EXPERT** |  |
| 添加识别模型 · 接口类型 | keeper | never | yes | **AUTO** |  |
| 句尾改错 | heavy user | never | yes | **EXPERT** | the level decides it |
| 语音词库 | everyone | now and then | part | **BESIDE** | with “what it remembers”: names and words |
| 从我的修改里学 | everyone | never | yes | **AUTO** |  |
| 同时用内置常用词表 | everyone | never | yes | **AUTO** |  |

#### Agent CLI (18)  —  EXPERT 9, AUTO 5, GO 2, BESIDE 1, MERGE 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| Claude CLI 路径 | keeper | never | yes | **EXPERT** | found by itself |
| 实时流式 | maker | never | yes | **AUTO** |  |
| 自动续接会话 | maker | never | yes | **AUTO** |  |
| 思考强度 --effort | everyone | now and then | part | **BESIDE** | with the model at the input box |
| 额外 CLI 参数 | maker | never | no | **EXPERT** |  |
| 对话引擎 legacy／interactive | maker | never | yes | **AUTO** |  |
| 第三方端点 · 预设 | keeper | never | no | **EXPERT** | better: one more template in the list of services |
| 端点 Base URL | keeper | never | no | **EXPERT** |  |
| 端点密钥 | keeper | never | no | **EXPERT** |  |
| 鉴权方式 | keeper | never | yes | **AUTO** |  |
| 输入单价 | keeper | never | part | **EXPERT** |  |
| 输出单价 | keeper | never | part | **EXPERT** |  |
| 币种 | keeper | never | yes | **EXPERT** |  |
| 自动拉取可用模型 | maker | never | yes | **AUTO** |  |
| 自定义模型 | keeper | never | part | **EXPERT** |  |
| 交错思维 beta | maker | never | yes | **GO** | the page itself says: do not tick for new models. Lost: help for very old CLI versions, which 额外 CLI 参数 can still give |
| 思考预算 MAX_THINKING_TOKENS | maker | never | yes | **GO** | same |
| 额外可访问的目录 | heavy user | never | part | **MERGE** | into the one list of folders |

#### Agent 角色 (2)  —  BESIDE 2

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 编辑范围 | maker | never | yes | **BESIDE** | with the workflow editor |
| 角色卡（每个角色 15 项：ID、名字、说明、指令、工具级别、权限、颜色、隔离、模型×2、轮数×2、工具名单×2、MCP） | maker | never | yes | **BESIDE** | with the workflow editor; ten built-in roles need nobody |

#### 联网搜索 (3)  —  EXPERT 2, KEEP 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 搜索服务 | everyone | once | part | **KEEP** |  |
| 失败时改用内置搜索 | heavy user | never | no | **EXPERT** | sends the words to the public net, so not silently |
| 联网探测地址 | keeper | never | part | **EXPERT** | closed networks |

#### 集成与 MCP (12)  —  EXPERT 8, AUTO 3, MERGE 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 启用桌面 MCP | heavy user | never | yes | **MERGE** | one switch 「允许操作桌面」 |
| 命令覆盖 | maker | never | yes | **EXPERT** |  |
| 参数 | maker | never | yes | **EXPERT** |  |
| 工作目录 | maker | never | yes | **EXPERT** |  |
| 浏览器目标 | heavy user | never | part | **EXPERT** |  |
| 自定义浏览器路径 | keeper | never | part | **EXPERT** |  |
| CDP 地址 | maker | never | part | **EXPERT** |  |
| 连接器 · 一次只给一个代理用 | maker | never | yes | **AUTO** | or on the row of the connector |
| 独立应用 · 接收应用名称 | keeper | never | no | **EXPERT** |  |
| 独立应用 · 允许文件写工具 | keeper | never | no | **EXPERT** |  |
| 外部 MCP 也给原生引擎用 | maker | never | yes | **AUTO** |  |
| MCP 命令模式 | maker | never | yes | **AUTO** |  |

#### 扩展组件 (3)  —  AUTO 3

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 把如意的工具提供给命令行引擎 | maker | never | yes | **AUTO** |  |
| 自动发现 mcp 文件夹里的连接器 | maker | never | yes | **AUTO** |  |
| 外部工具清单缓存 | maker | never | yes | **AUTO** |  |

#### 技能与模板 (1)  —  BESIDE 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 技能 · 常驻 | heavy user | once | yes | **BESIDE** | in the library, where the same button stands already |

#### 迁移中心 (2)  —  BESIDE 2

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 启动时自动导入别的工具的全局指令 | heavy user | never | no | **BESIDE** | ask once when something is found, instead of a standing switch |
| 启动时自动导入别的工具里的 MCP | heavy user | never | no | **BESIDE** | same |

#### 体检 (1)  —  AUTO 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 调试记录 · 跟随 | maker | never | yes | **AUTO** |  |

#### 存储与数据 (5)  —  AUTO 4, BESIDE 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 导出当前线程 · 格式 | everyone | now and then | no | **BESIDE** | at the menu of the thread |
| 日志保留天数 | keeper | never | yes | **AUTO** |  |
| 事件日志压缩天数 | keeper | never | yes | **AUTO** |  |
| 网页缓存条目上限 | keeper | never | yes | **AUTO** |  |
| 引擎转录保留天数 | keeper | never | yes | **AUTO** |  |

#### 高级 (37)  —  AUTO 36, EXPERT 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 工具提示词装载 | maker | never | yes | **AUTO** |  |
| 摘要单发输入上限 | maker | never | yes | **AUTO** |  |
| 增量刷新界面 | maker | never | yes | **AUTO** |  |
| 线程正文搜索索引 | maker | never | yes | **AUTO** |  |
| 暂停构建搜索索引 | maker | never | yes | **AUTO** |  |
| 按意思检索（本地语义模型） | heavy user | never | part | **EXPERT** | costs memory on a small computer |
| 摘要单发优先 | maker | never | yes | **AUTO** |  |
| 分块摘要共享事实表 | maker | never | yes | **AUTO** |  |
| 事实表最多几条 | maker | never | yes | **AUTO** |  |
| 少量分块时逐块精修 | maker | never | yes | **AUTO** |  |
| 摘要关键名词抽检 | maker | never | yes | **AUTO** |  |
| 摘要跟随界面语言 | maker | never | yes | **AUTO** |  |
| 压缩摘要复用缓存 | maker | never | yes | **AUTO** |  |
| 线程笔记 | maker | never | yes | **AUTO** |  |
| 笔记带进每回合 | maker | never | yes | **AUTO** |  |
| 笔记增量合并 | maker | never | yes | **AUTO** |  |
| 压缩工具输出 | maker | never | yes | **AUTO** |  |
| 允许回看原始输出 | maker | never | yes | **AUTO** |  |
| 重复读取去重 | maker | never | yes | **AUTO** |  |
| 压缩后按整段保留结尾 | maker | never | yes | **AUTO** |  |
| 压缩后重新附上最近的文件 | maker | never | yes | **AUTO** |  |
| 按 token 预算淘汰旧内容 | maker | never | yes | **AUTO** |  |
| 分类估算 token | maker | never | yes | **AUTO** |  |
| 按需检索工具定义 | maker | never | yes | **AUTO** |  |
| 工具定义只追加不改写 | maker | never | yes | **AUTO** |  |
| 易变内容放在提示词末尾 | maker | never | yes | **AUTO** |  |
| 缓存读取结果 | maker | never | yes | **AUTO** |  |
| 每条线程缓存几条 | maker | never | yes | **AUTO** |  |
| 并发读取限流 | maker | never | yes | **AUTO** |  |
| 同时读取数 | maker | never | yes | **AUTO** |  |
| 精简工具搜索提示 | maker | never | yes | **AUTO** |  |
| 精简历史里的动作参数 | maker | never | yes | **AUTO** |  |
| 优化效果计量 | maker | never | yes | **AUTO** |  |
| 工具成本账本 | maker | never | yes | **AUTO** |  |
| 失败记录 | maker | never | yes | **AUTO** |  |
| 命令耗时计量 | maker | never | yes | **AUTO** |  |
| 大输出计数阈值 | maker | never | yes | **AUTO** |  |

#### 更新中心 (1)  —  BESIDE 1

| Setting | Who | How often | Program could decide | Verdict | Where, or what is lost |
|---|---|---|---|---|---|
| 强制重装 | keeper | never | part | **BESIDE** | offered only when the check before the update says no |

### Not in the 246

Shown only after another choice, or only when filled, so the camera did not count them: address and key of a search service, prices per model, the list of 「总是允许」, the fields of a connector, the fields of the timed task. The first, second and fourth belong to KEEP or EXPERT with their parent; the third and the last belong beside the thing.

---

## 8. If only five things can be done

| | What | What a person notices | Size [judged] |
|---|---|---|---|
| 1 | One word for waiting, one for helpers, one for results, one for folder | “Now I understand what it says” | small: words, plus the tests that quote them |
| 2 | One place for a waiting question besides the talk, one form to answer it | Nothing lies on top of the buttons any more | middle |
| 3 | Take timed tasks, log, memory and backup out of the settings | Everyday things have a door of their own | middle |
| 4 | Short settings, and 「全部选项」 with search | 5 pages instead of 18 | middle; about 70 of the rows are drawn from one table already |
| 5 | 成果 for 产物 and 改动 | Each file once | middle |

**A lock, so that it lasts.** The September words were lost because nothing checked them. A small list of permitted words for *waiting, running, done, helper, folder, result*, tested against the word files like other lists in this project, would have caught every example in section 3.

---

## 9. What I did not check

- No real person was watched. “Who needs it” and “how often” are my judgement; the maintainer's own `config.json` would show which settings he ever changed. I did not look at it.
- English only in the word files, not on the screen.
- The example data are made up. In real life there may be more or fewer results that are also changes.
- Names are proposals. 成果, 帮手, 它记得的 and 做过的事 should be read aloud by two or three people who do not know the program.
- How the parts would look, and what it costs to build, are the subjects of others (`cost.md`).
