# 3.4 M1: the card says what will really be made (page before the code, third version, 25 Dec)

**Today:** when a motion job asks for permission, a person sees `toolbox_kimodo__kimodo_generate`, "⚠ cannot be reverted" and folded JSON. Number of versions, length and device are filled in *after* the yes.
**Goal:** one sentence that says what will be made, the same in the dialog, the small window, the thread, the steward's right column and the list of open decisions. No new button, no new box.

Checked before the code by two independent readers: one against the code of workbench and engine (11 statements were wrong for some arguments, all changed), one as a user.

## 1. How it looks

```
做新动作                                            ← title (was: the raw tool name)
做 2 版新动作「步行」，每版 4 秒。                    ← the sentence
可能占用显卡 · 已有的动作不变                         ← one quiet line, only what applies, dialog only
英文动作说明  A person walks forward and stops.       ← what is sent to the engine, word for word
▸ 技术详情                                           ← the final arguments: frames, steps, seed, device …
[稍后处理] [拒绝] [允许]
```
- In one line (small window, steward's column) the sentence is followed by the text. These places offer 看详情 / Details, not 允许, as today.
- **Frames and steps are not in the sentence.** Nobody can decide with "24 steps". They stand in the details. (The plan wanted them on the card.)
- The badge 执行 and "⚠ 此操作无法自动撤销" disappear only for a fixed list of jobs that add files in a new folder of their own and touch nothing else. **They stay** for: everything that writes into a project or starts Unreal, stopping a job, a tool or a setting that the workbench does not know, and calls of Claude Code and Kimi Code, where only a name arrives.

## 2. The words

These are the sentences that the written code (branch `wip/confirm-card`) gives out, not a draft. "今天 14:05 的动作（候选 2）" stands for the source; where it comes from, see section 3.

| Job | Title | 中文 | English |
|---|---|---|---|
| New motion (`kimodo_generate`) | 做新动作 | 做 2 版新动作「步行」，每版 4 秒。 | Make 2 versions of a new “Walk” motion, 4 sec each. |
| in parts | 做新动作 | 做 1 版新动作，每版 8 秒，由 3 段接成。 | Make 1 version of a new motion, 8 sec, in 3 parts. |
| several different ones | 做新动作 | 做 3 段不同的新动作，各 1 版，共 12 秒。 | Make 3 different motions, 1 version each, 12 sec in total. |
| only what passes is kept | 做新动作 | 做 4 版新动作，每版 4 秒。只留通过检查的，可能一版都没有。 | Make 4 versions of a new motion, 4 sec each. Only versions that pass the checks are kept, perhaps none. |
| all or nothing | 做新动作 | 做 4 版新动作，每版 4 秒。全部通过检查才保留。 | Make 4 versions of a new motion, 4 sec each. Kept only if every version passes the checks. |
| made again until enough pass | 做新动作 | 做 4 版新动作，每版 4 秒。没通过检查的会重做，最多做 32 版，可能不够数。 | Make 4 versions of a new motion, 4 sec each. Versions that fail the checks are made again, 32 at most. There may be fewer in the end. |
| number not stated | 做新动作 | 做新动作，每版 4 秒，做几版由动作引擎定。 | Make a new motion, 4 sec per version. The motion engine decides how many. |
| Redo a part | 做新动作 | 重做第 1.5–3 秒（右手），其余不变，另存为 2 版新动作。来源：今天 14:05 的动作（候选 2）。 | Redo seconds 1.5–3 (Right hand), keep the rest, and save 2 new versions. Source: the motion from 14:05 today (take 2). |
| Edit (`motion_compose`) | 修改动作 | 修改今天 14:05 的动作（候选 2），另存为新动作，4 秒。 | Edit the motion from 14:05 today (take 2) and save it as a new motion, 4 sec. |
| repair step | 修改动作 | 修正今天 14:05 的动作（候选 2）没通过检查的地方，另存为新动作。 | Fix what failed the checks in the motion from 14:05 today (take 2) and save it as a new motion. |
| speed only | 修改动作 | 只调今天 14:05 的动作（候选 2）的快慢，另存为新动作。 | Change only the speed of the motion from 14:05 today (take 2) and save it as a new motion. |
| several clips | 修改动作 | 把 3 个片段接成一段新动作。做好才知道多长。 | Join 3 clips into a new motion. The length is only known when it is done. |
| other files only | 导出动作 | 重新导出今天 14:05 的动作（候选 2），动作不变。 | Export the motion from 14:05 today (take 2) again. The motion does not change. |
| Loop | 修改动作 | 把今天 14:05 的动作（候选 2）做成循环，另存为新动作。 | Turn the motion from 14:05 today (take 2) into a loop and save it as a new motion. |
| Key poses (`motion_keyframe`) | 做新动作 | 按 6 个关键姿势做一段新动作，4 秒。 | Make a new motion from 6 key poses, 4 sec. |
| draft | 做新动作 | 按 6 个关键姿势做一段新动作，4 秒。只出草稿，不检查。 | Make a new motion from 6 key poses, 4 sec. A draft only, not checked. |
| on an existing one | 修改动作 | 按 6 个关键姿势修改今天 14:05 的动作（候选 2），另存为新动作。 | Change the motion from 14:05 today (take 2) with 6 key poses and save it as a new motion. |
| going on from one | 做新动作 | 接着今天 14:05 的动作（候选 2）往下做一段新动作。做好才知道多长。 | Make a new motion that continues the motion from 14:05 today (take 2). The length is only known when it is done. |
| Several people | 做新动作 | 做一场 2 人的动作，每人一段，6 秒。 | Make a scene with 2 people, one motion each, 6 sec. |
| Fit to things | 修改动作 | 让今天 14:05 的动作（候选 2）适配 4 样东西（车、门），各做一段新动作，有的可能不合适。 | Fit the motion from 14:05 today (take 2) to 4 things (car, door), one new motion each. Some may not fit. |
| Performance | 修改动作 | 调整今天 14:05 的动作（候选 2）的表情、节奏（长度会变），另存为新动作。 | Adjust face, rhythm (this changes the length) in the motion from 14:05 today (take 2) and save it as a new motion. |
| After a video | 做新动作 | 照从视频读出的动作「walk.npz」做一段新动作。 | Make a motion from the video readings “walk.npz”. |
| Preview | 查看动作 | 生成今天 14:05 的动作（候选 2）的预览（第 2–5 秒），动作不变。 | Make a preview of the motion from 14:05 today (take 2) (seconds 2–5). The motion does not change. |
| pictures | 查看动作 | 给今天 14:05 的动作（候选 2）截几张图，动作不变。 | Take a few pictures of the motion from 14:05 today (take 2). The motion does not change. |
| 3D only | 查看动作 | 准备今天 14:05 的动作（候选 2）的 3D 预览，动作不变。 | Prepare a 3D view of the motion from 14:05 today (take 2). The motion does not change. |
| a video as the source | 导入动作 | 从视频「dance.mp4」读出一段粗略的动作，并生成预览。 | Read a rough motion from the video “dance.mp4” and make a preview. |
| Check | 查看动作 | 检查 3 段动作，只出报告。 | Check 3 motions. Report only. |
| compare with a sentence | 查看动作 | 看 3 段动作里哪段最符合这句话，只出报告。 | Check which of 3 motions fits this sentence best. Report only. |
| Look into a file | 查看动作 | 看看「walk.fbx」里有什么，只出报告。 | See what is in “walk.fbx”. Report only. |
| a sound | 查看动作 | 找出「song.wav」的节拍，只出报告。 | Find the beats in “song.wav”. Report only. |
| a project | 查看动作 | 查看工程「hero」的状态，不改动。 | Look at the project “hero”. Nothing is changed. |
| Take from Unreal | 导入动作 | 在后台启动 Unreal，从工程里取出一段动画，工程里的资源不变。 | Start Unreal in the background and take an animation out of the project. Its assets do not change. |
| Import | 导入动作 | 导入「walk.fbx」，转成可以编辑的动作。 | Import “walk.fbx” as a motion you can edit. |
| Convert | 导出动作 | 把今天 14:05 的动作（候选 2）另存为 BVH 文件。 | Save a BVH copy of the motion from 14:05 today (take 2). |
| Into a project | 写入工程 | 往 Godot 工程「hero」写入一段新动画，不覆盖已有的。来源：今天 14:05 的动作（候选 2）。会在后台启动 Godot。 | Add a new animation to the Godot project “hero”. Nothing is overwritten. Source: the motion from 14:05 today (take 2). Starts Godot in the background. |
| into Blender | 写入工程 | 在 Blender 工程「hero」旁边存一份带新动画的副本。来源：今天 14:05 的动作（候选 2）。会在后台启动 Blender。 | Save a copy with the new animation next to the Blender project “hero”. Source: the motion from 14:05 today (take 2). Starts Blender in the background. |
| only check it again | 写入工程 | 核对上次写入工程「hero」的动画，这次不写入。会在后台启动 Godot。 | Check the animation added to “hero” earlier. Nothing is written. Starts Godot in the background. |
| A set | 写入工程 | 往 Godot 工程「hero」写入一组新动画，共 5 个，不覆盖已有的。会在后台启动 Godot。 | Add a set of 5 animations to the Godot project “hero”. Nothing is overwritten. Starts Godot in the background. |
| State | 动作引擎 | 查看动作引擎的状态，不做动作。 | Check the state of the motion engine. No motion is made. |
| Advice | 动作引擎 | 查看做动作的建议，不做动作。 | Look up advice on making motions. No motion is made. |
| Stop | 停止任务 | 停止动作引擎的一个任务，没做完的部分不保留。 | Stop a job of the motion engine. Unfinished work is lost. |
| Not known here | 动作引擎 | 如意不认识动作引擎的这一步「xyz」，不知道它会做什么。 | Ruyi does not know this step of the motion engine, “xyz”, and cannot say what it does. |
| a source without a record | 修改动作 | 把一段没有记录的动作做成循环，另存为新动作。 | Turn a motion without a record into a loop and save it as a new motion. |

**Titles in English:** New motion · Edit a motion · View a motion · Import a motion · Export a motion · Add to a project · Stop a job · Motion engine

**Quiet line, only what applies:** 量很大，会比平时久很多 Large job, takes much longer than usual (from ten times a usual one) · 可能占用显卡 May use the graphics card (会占用显卡 / nothing at all, if it is fixed) · 已有的动作不变 Existing motions stay unchanged

**Beside the ⚠:** 有如意不认识的设置，见技术详情。 Has settings Ruyi does not know, see Technical details.

## 3. What comes from where

| Fact | A step of a plan (the usual way) | The model calls the tool directly |
|---|---|---|
| versions, length, text, part, device | **worked out before the question**, with the same function that prepares the job | what the model wrote. What it left out is not on the card, or named as open (section 4) |
| what kind of motion (步行 …) | the plan | – |
| source: when, which take, how long | the records of the project: 今天 14:05 的动作（候选 2） / the motion from 14:05 today (take 2). "Take" only if there were several; the words are those of the motion page | the same if there is a record, otherwise the file name |
| program and project | – | the call, and the project that the user has granted |

**The promise:** what is sent has the arguments of the card. For a step of a plan this includes the source files, byte for byte. If anything differs after the yes, nothing is sent, the model is told, and the person reads in the thread: 内容刚刚变了，这一步没有开始。 / The details have just changed. This step was not started.

## 4. What is not known, and how that is said

| | 中文 | English |
|---|---|---|
| number of versions | 做新动作，每版 4 秒，做几版由动作引擎定。 | Make a new motion, 4 seconds per version. The motion engine decides how many. |
| length | 做好才知道多长。 | The length is only known when it is done. |
| graphics card | 可能占用显卡 | May use the graphics card |

Not on the card because nobody can promise it: how long it takes (except "much longer than usual"), whether it will be good.

## 5. When there is no card

- **The step of the plan is no longer valid:** no question. The model gets the exact reason, the thread shows 这一步已经失效，没有开始。 / This step is no longer valid. Nothing was started. Today a person agrees first and then nothing happens.
- **While a card waits, its plan is kept.** Today it is forgotten after 15 minutes, or when 64 newer plans exist.
- **The engine is not running:** the card is worked out without starting it.

## 6. "Do not ask again in this thread" (in the modes that ask at all)

The plan (section 8, no. 2) assumes that after one yes later motions are made without asking. **That is no longer so:** since 3.2.1 this tick is not offered for such work, every motion job asks. I leave that. One case remains: a user who set a motion tool to "edit" in the settings gets the tick, for this one tool and until the page is loaded again. There one line says: 几版、多长都不再问。 / This covers any number of versions and any length.

## 7. For the record

Each step in the journal of a plan notes how it was agreed to: on the card, by the steward, by an earlier yes for the thread, or by the mode of the thread without a question. Older versions can read such a journal (the checksum covers the whole line).

## 8. For you to decide (I change nothing here)

**Questions that make nothing.** `kimodo_info`, `kimodo_status` and `motion_editor_inspect` only look, and still ask each time. Whoever is asked five times for nothing stops reading the sixth card. I would let `kimodo_info` and `kimodo_status` through without a question. In threads of the workbench itself `motion_plan` and `motion_guide` already pass (Claude Code and Kimi Code ask by their own rules). That takes a question away, so it needs the user's yes.

## 9. Tests

Every fact on the card equals what the fake engine then receives, for every kind and variant above; the same for a thread opened by the user and one opened by the steward; a changed source, a step used elsewhere, arguments changed after the yes, an engine that is not running, a wait of more than 15 minutes; an unknown tool and an unknown setting keep the warnings; both languages; all places show the same sentence.

## 10. Where the code stands (25 Dec, 17:45)

Done on `claude/w34-confirm-card`, wired into the dialog, the small window, the thread, the status line, the steward's column and the list of open decisions; int/3.3 with the removal line is in it. One independent reader: nothing that had to be fixed; the four other findings are repaired. Seen in a real browser: the dialog for a new motion and for writing into a project (Chinese, dark).

Decided on the way:
- The facts get 4 seconds at most. Without them the old question with its warnings appears, and the call goes out as before.
- Arguments edited together with the yes are worked out again; a different job asks again with a new card.
- If the mode of the thread becomes wider while the facts are worked out, nobody is asked, and what goes out is what was worked out.
- "Steward" in the journal is every decision made through the steward, also when the user presses the steward's own button.

Not done, known:
- Threads of Claude Code and Kimi Code show the old question. For Claude Code the complete arguments do arrive; what is missing is the proof of which server stands behind the name. That would be the next step.
- A helper that works in its own copy of the project would be refused as "changed", because paths are rewritten after the yes. Safe, and unlikely for motion tools.
- The steward's check "did the user ask for this" still sees only the number of the step, not what it makes.
- Section 8 (kimodo_info, kimodo_status without a question) waits for the user.
