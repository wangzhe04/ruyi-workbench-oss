# Six hours a day: what the eyes and the hand do

25 December 2026, 3.3 line (d18541db5), 1440x900, light, sample of 25 threads in 4 tasks. I looked at about 45 of the camera's pictures and walked the program myself with real mouse events: own copy, own data folder, fake model, own pictures in `daily-shots/`, scripts in `daily-tools/`. Every walk begins with the pointer in the input box (640, 861). "px" is the straight way of the pointer. One window width is 1440 px.

## In short

1. **"It is finished" is not said where the person works.** In the workbench a finished thread changes one digit at the top right (1 to 0) and loses its line "运行中…". That is all. The steward says it, in the other view. "Waits for you" is told 13 times in the workbench and 23 times in the steward's view, at the same moment, for two waiting things. The loudness is in the wrong place.
2. **The question itself cannot be answered where it stands, and one Esc throws it away.** In the thread that asks, the card says "等待决定" with no choices and no button; the button is in a pill at the far right. With no dialog open, one Esc stopped the whole job without asking. I lost two jobs that way.
3. **The two views are worth keeping as an idea, but the switch loses your place.** The switch at the top leaves you with a different thread than the one you were on. The buttons "回到管家" and "在工作台打开" do carry it. A person cannot know that. And the steward's right column has grown into a second, smaller workbench.

## The ten most frequent things

Walked, unless marked. "Workbench" starts in another thread than the one concerned where that is the normal case.

| # | Thing | Workbench | Steward's view | What I noticed |
|---|---|---|---|---|
| 1 | Go to another thread | 1 click, 638 px | 1 click, about 680 px | Same click, two results: middle of the window there, a 392 px column here |
| 2 | Answer a question with two choices | **5 clicks, 2131 px** | 5 clicks | Pill, 回答, choice, choice, 提交. Afterwards you are still where you were: good |
| 3 | Allow or refuse from elsewhere | 2 clicks, 793 px; 1 if the small window is open | 2 clicks through "就地回答" | "就地回答" does not answer in place: it opens the thread and puts the cursor into the chat box |
| 4 | Say something more to the open thread | 0 clicks | 1 click into a second, smaller box | Two boxes in one view; the text goes to different readers |
| 5 | Open the file that came back | 2 clicks, 1319 px (产物, 打开) | 3 clicks from another thread, 2069 px | The pill can lie exactly on "预览" and "打开" (picture 24-steward-column-done-artifacts) |
| 6 | Is it finished? | no sign: read the list, then open the thread | 0 clicks, it is told | see finding 1 |
| 7 | New thread in the right folder | 1 click; **3 clicks, 1963 px** with the folder | "另起一件", not walked | It starts in the general folder "工作", not in the folder of the thread you came from |
| 8 | See what was changed | 2 clicks, 1245 px | 2 clicks | also at the end of the answer: 1 click |
| 9 | Change the view | 1 click, 840 px; and often 1 more to find the thread again | the same | finding 3 |
| 10 | Find an old thread | 2 clicks and typing, 1071 px; Ctrl+K: no click | the same | The search word stays: the list then shows 1 thread instead of 25 until it is wiped |

Now and then: rights of a thread 2 clicks (919 px). Record 1 click. Costs 1 click in the workbench. In the steward's view **"体检 · 用量" opens a health page without any costs**; one must change the view first. Timed tasks 1 click, but it opens inside the settings.

**One sample hour** (my guess of a busy hour, not observed): 10 changes of thread, 3 answers, 3 files, 2 looks at changes, 2 journeys to the other view, 1 new thread, 1 search. That gives about 40 clicks and 37,000 px, some 25 window widths, or about 240 clicks in six hours. About a third of the way is the plain list, and nearly a third the right column, whose tabs lie 900 px from the input box.

## Where the same news stands

Two threads wait, two run. Pieces of text on screen that say so, counted by script:

| | Workbench, another thread open | Steward's view |
|---|---|---|
| "waits for you" (small window open) | **13** in 3 places | **23** in 6 places |
| "running" | 3 in 2 places | 6 in 4 places |
| "finished" | 0 for the thread that has just ended | 1, in the talk |

**Waits for you**

| Place | Workbench | Steward |
|---|---|---|
| Counter at the top right | yes. A click only scrolls the list | yes |
| Group title with number, left | yes | yes |
| Line under the task name | yes | yes |
| Badge and line of the thread | yes | yes |
| Pill, or its open window | yes, over the right column | yes; opened by itself, it covers the question in the column (d-steward.png) |
| Two small cards above the pill | yes, for the same two things | no |
| Word in the thread's head | if it is the open one | yes |
| Card in the talk | if it is the open one | the steward's own sentence |
| Dialog | if it is the open one | from the button |
| Strip above the input box | if it is the open one | no |
| Status line, "去处理", "事项待决" | no | three neighbours |
| Cards of the other threads, right | no | yes |

With the permission thread open and its dialog up, one permission stands in **nine places with two pairs of "允许 / 拒绝"** (picture 13-permission-dialog).

It also has **eleven names**: 等你, 等你处理, 等你确认, 等你同意, 等你拍板, 需要你, 它在问你, 它等你放行, 等待决定, 等待你的回答, 事项待决. The way to it has five more: 去处理, 去看, 回答, 就地回答, 在窗口里回答.

**Running.** The counter says "1 在跑" while the opened list says "在跑 3" (picture 51): the second counts occupied places, waiting threads included. The running thread sits under the heading "等你" when a sister thread waits.

**Results.** The same Word file stands in the text, in "本轮变更", and under 产物, 改动 and 文件. The steward adds a card of the original text, 查看交付, and its own 产物 and 改动. It is well supplied. But nothing says *which file is new since I last looked*.

## Findings

### Heavy

**1. Finished work goes by unseen.** See above (d-run-finished.png). System notices are off at first, and by the September rule finished work never makes a small card. So the person looks around, or changes the view to ask. *Idea:* a third sign in the list beside waiting and running: finished, not yet seen. It goes when the thread is opened.

**2. The asking thread cannot be answered in place.** The permission card in the talk has buttons. The question card has none, and does not name the choices. A dialog comes only if the question arises while you watch and you have not put the queue aside. Typing the answer does work, and a note says "已当作那道提问的答案递过去了": excellent, but the box says "说你想做什么" and the button says "插话". *Idea:* the choices stand in the card itself; the box says "or write your answer".

**3. Esc has two meanings, one of them destructive.** The first press closes the dialog, the next stops the job. The thread then says "已取消", "出错", "这一轮停在了这里". It happened to me with a question and with a permission. *Idea:* Esc closes things and never ends work, or asks first while something waits.

**4. The switch loses the thread.** Walked in both directions. From "三张销售表合成周报" to the steward: the column shows "首页大图定稿". In the steward's view I chose "扫描件改名", then pressed 工作台: "三张销售表合成周报" was open. *Idea:* one current thread for the whole program.

**5. The list moves under the hand.** Order follows the state of the *task*. I answered one question: the task "官网改版" went from first to second place, 312 px further down. I refused one permission: "合同归档" went from first to second and folded itself. When the open thread finished, its task folded over it, so the open thread was no longer in the list by name (d-q-esc2.png). The next click lands on something else, and memory of places never forms. With 21 rows open (task lines included) it shows 8. For this person's ten threads in three tasks it needs about 730 px (calculated from measured rows) and has 555. *Idea:* tasks keep their places; waiting ones are marked, or repeated in one short strip on top.

### Medium

**6. The same news everywhere, under eleven names.** The eye learns to skip gold. *Idea:* one sign in the list, one place to answer, one word.

**7. The pill and its cards lie on the work.** In the right column of both views, at another height each time (y 513, 610, 660, 810). At 1100 px it lies on the steward's text. It counts seconds all the time. *Idea:* give it a fixed place of its own.

**8. The colour of the dot has two meanings.** In the list the dot is the colour of the *task*. "官网改版" is brick red, so five healthy threads look broken, and the one that waits looks the same as the finished ones. In the steward's column, dots of the same size show the *state* (gold, blue, green). In the narrow list at 900 px a gold or blue ring shows the state: the better idea is already there. *Idea:* dot for state only, everywhere.

**9. Your place in a long answer is lost.** I read at 200 px from the top, went to another thread and back, and stood at the end (1944). Someone with ten threads does this all day. *Idea:* return to the same line, with a small "new below" sign if there is something.

**10. The "@" menu of the steward cannot be read.** Nine rows, each 17 px high with 33 px of content: the names are cut in half (d-at.png, 27-steward-target). It is the only way there to hand a sentence straight to a thread without leaving the box. A plain defect.

**11. No keys for the frequent things.** Eight shortcuts are listed. None goes to the next waiting thing, allows or refuses, opens the newest result, or returns to the previous thread. For six hours a day this is the cheapest relief of all.

**12. The right column is far from the hand and forgetful of what matters.** 196 px of title, explanation and tabs before anything useful. The tab stays the same when the thread changes: after one look at the record, every thread shows the record.

### Light

**13. Buttons that promise more than they do.** "N 在跑 · M 等你" only scrolls the list. "就地回答" leads to a second click. "体检 · 用量" means two things in two views. "上次任务未完成 继续" stayed above the box while the next round was already running.

## Near but rare, far but frequent

| Always in view, needed once a month | Needed all day, but far or absent |
|---|---|
| Engine and its protocol "DeepSeek · Chat Completions" (head, column) | "Finished, not seen" |
| Full path of the folder | Next waiting thing without a journey to the corner |
| "已连上本地服务" | The choices of a question in its own thread |
| Tabs 班组, Agent 工作流, 记忆, 记录 | The newest result file |
| Tokens under every answer | The previous thread |
| "HyperLink 作品", as wide as the column, above the results | New thread in *this* task (exists: ⋯, ＋ 线程) |
| Pills of five other folders; the tip card about files; a "刷新" on nearly every tab | Costs, when in the steward's view |

## Is the difference between the two views clear, and worth its price?

**The idea: yes.** One place where somebody else keeps the overview, one place where you work yourself. The steward's sentences ("三张表合好了，合肥和南京掉得最多") are the best summary in the program and the only place that says "done".

**As built: only half.**

- *It is not clear*, because each view contains much of the other. The steward's column has the thread's tabs, its rights, model, engine, stop button and its own input box: 22 to 29 things to click. The workbench has the steward in the head of every thread.
- *One click means two things.* A row on the left opens in the middle in one view and in a narrow column in the other.
- *The price* is 840 px and one click for each journey, plus finding the thread again.
- *It cannot be avoided.* Finished work, 事项待决 and the talk with the steward are on one side. Costs, files, memory and the full steps are on the other.

**My advice.** Do not remove the steward. Remove the reasons to travel:

1. One current thread, shared by both.
2. "Finished" and "waiting" visible and answerable the same way in both.
3. Then choose: either the steward's column becomes truly slim (what it wants, what it made, open), or the steward becomes the first, fixed row of the one list, and the switch at the top is no longer needed. The second would be simpler, but it touches a decision of the maintainer. I have evidence for the lost thread and the doubled column, **not** that people want one view. Try it with a few people first.

## What this person would hate to lose

- Answering from the small window without leaving the thread, and the wait time in it.
- The half-written sentence that is still there when you return to a thread (tested).
- The typed answer that is taken as the answer.
- One list for both views, grouped by task; pin, stop, priority, ＋ 线程 in the row's menu.
- Ctrl+K with the waiting ones on top.
- "本轮变更" at the end of an answer, with open, show, compare, undo, and honest words when there is no undo.
- The steward's one-sentence reports, and that it holds back while you are looking at a question.
- Stop by thread; the warning "此操作无法自动撤销" before deleting.
- Costs that stay out of the way.

## Not checked

- No real person, no real model: the frequencies of the sample hour are my guess. Some of the steward's repeated lines come from the fake model or from my starting the same jobs twice, so I did not count them.
- Speed was not judged: the computer was fully loaded.
- "另起一件", voice, the crew and HyperLink were not walked. Windows' own notices were read in the program text only (off at first).
- The dark theme and the English interface were not walked.
