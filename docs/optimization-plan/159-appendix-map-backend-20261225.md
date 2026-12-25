# 3.4: the motion code in the backend of the workbench

Read on 2026-12-24. Workbench `<工作台仓库>`, branch `int/3.3`, commit `047a1f93b` (3.2.0 plus the shared tool batch). Engine `<动作引擎仓库>`, `release/2.2.0`, commit `b098c11` (not released).
File names are short: `04jt` is `ruyi-workbench/app/src/04jt-motion-assessment.js`. Engine files are in `kimodo/`. Line numbers are of these commits.

Marks: **[read]** seen in the code. **[ran]** a small script called pure functions on recorded engine answers, no app, no engine, no test. **[guess]** my estimate.
The scripts are in `本机临时脚本目录(未入库)`: `hooks.js` (which hooks a module overrides), `cmp.js` (tables against the engine), `probe.js` (section 4), `count.js` (line counts of section 8).

---

## 0. The short version

1. **The motion code is an island.** 14 files `04*-motion-*` plus `11f`, together **5,196 lines** (the overall plan says 5,148; the rest came with 3.1 and 3.2). In the dependency graph exactly one edge leads into it from outside: `12` to `11f`. Everything else goes through the module table (`04ja`) and `core.module.<hook>`. [read]
2. **There is no motion code in the steward, in the works or in the delivery.** `13aa`, `13i`, `13j`, `13k`, `06i`, `10b`, `02`, `11g` only use general calls. Threads of the steward and of the person take the same path. Nothing to move there. [read]
3. **Of the 5,196 lines about 790 stay, 2,290 move, 2,120 die** (section 8). "Die" means: the engine already has the same rule or check. Nothing can be deleted in 3.4, because old engines have to go on working.
4. **The tables are still equal to engine 2.2**: 28 criteria, 8 quality limits, the reference weights and share, the cost of sliding feet, the cue limits 70 and 25, the 12 step scores. [ran] So 3.4 can compare old and new on equal rules.
5. **2.2 has these numbers in one file** (`motion_rules.json`) and names it in `kimodo_info.rules`. The workbench reads neither. The file does not contain everything that is copied: request limits, angle names and editor tolerances are only in the Python schemas. [read]
6. **The repair of 3.1.0 covers only the audition and the ranking.** Other harmless changes of the engine still turn a finished job into `invalid` (section 4). [ran] An import into Unity, planned for engine 2.4, is one of them. This has to be fixed in 3.3 or as the first piece of 3.4, before engine 2.4 is out.
7. **The workbench already lags behind 2.2 in three places** (section 5): drafts are shown as failed, the prompts name `pins` where the engine says `fewerPins`, and an installation without models gets a generation proposed.
8. **The preflight works today without a running engine, and in read-only mode.** Both get lost if a model simply calls a new engine tool. The door has to stay `hyperlink action=brief`; the workbench asks the engine behind it (section 6).
9. **Old records survive only if the digest rule changes first.** The digest of a receipt covers fields that these copies compute. The core already has the right rule for declared components ("the same files are the same delivery", `04jc:153-168`).

---

## 1. Who calls what

```
model or page ─ hyperlink action=brief ─ 12:1808 / 13bq ─ 04k inspect (959) ─ 04kb actions.brief (652)
                                                                └ 04jyz create().inspect ─ decide ─ next {tool, arguments, rlinkBrief}
model ─ toolbox_kimodo__<tool> with rlinkBrief ─ 09:4327 or 08:1626 ─ 04k call ─ answerCall
        ├ 04k:630  module.brief.open().submission   ticket checked, step worked out again
        ├ 04k:703  managed.reserve (04jg:131)       budget file written, step worked out a third time under the lock
        ├ engine answers ─ readAnswer (04k:153): module.manifest ─ compact (04jc:249: artifact, receipt, broken) ─ module.finish ─ module.verdict
        └ managed.advance (04jyz:674)               next step in the same reply (returnNext)
```

- Main thread `09:4327`, helper `08:1626` and page `13bq` use the same `04k`. Command-line engines (Claude Code, Kimi Code) are `restricted` (`04k:609`): plain answer, a record, no tickets.
- `04k` knows no motion word. `unit/hyperlink-core-boundary.test.js` holds this.
- But its shape was cut for motion: of 45 general hooks 40 are overridden by the motion module, 35 of them by nobody else except the small video-reference module. 24 more fields exist only there (`brief`, `rebuild`, `programs`, `serves`, `guides`, `actions` ...). [ran, `hooks.js`]

---

## 2. The motion files, group by group

"Copy of" names the engine code with the same rule. Tests: B = `unit/rlink-boundary.test.js` (4,806 lines, 136 tests, 54 of them drive a whole brief), P = `unit/hyperlink-project.test.js` (mostly the page), R = `unit/hyperlink-recorded-receipts.test.js` (26 recorded engine answers, byte for byte), D = `unit/hyperlink-assessment-differs.test.js`, S = `unit/hyperlink-scenes-and-kits.test.js`.

### 2.1 Tables and limits

| Function | Decides | Copy of | Called by | Tests |
|---|---|---|---|---|
| `04js` `space` 21, `biomechanics` 39, `carriedBox` 66, `pinKey`/`pinTargets` 78-98, `route` 99, `criteria` 102 | whether a request is well formed | `motion_space.validate`, `motion_biomechanics.SCHEMA`, `motion_carried_box.validate`, `motion_pose_pins.validate`, `motion_trajectory`, `motion_audition.validate` | `04jt`, `04jy`, `04jya`, `04jyc`, `04jyd`, `04jye` | B 1965, 2011 |
| `04js` `criterionBounds` 55 | low and high of 28 criteria | `motion_audition._RULES`, `motion_intent.RULES` | `04jt` 462, 570 | B 1220 |
| `04js` `angles` 35, `bounds` 37, `activities` 30, `styles` 31 | 40 angle names, 10 activities, 3 styles | `motion_biomechanics` METRICS, BOUNDS, ACTIVITIES, STYLES | `04jt`, `04jya`, `04jyb` | B 1398 |
| `04js` `criterionFault` 135, `number`/`whole`/`oneOf`/`rowOf` 10-17 | the sentence "this field must be ..." | none for these tools. The engine has such sentences for its newer tools (`motion_keys.explain`), `motion_audition` raises the plain schema error | `04jya` 98, `04jyd` 61 | B 3933 |
| `04ka` `qualityLimits` 40, `validQuality` 42 | 8 upper limits, retry budgets | `motion_quality.LIMITS`, `quality_policy` | `04jt`, `04jya`, `04kb` | B, P |

The engine publishes all these limits in `tools/list` (the schemas of `motion_audition`, `motion_analyze`, `kimodo_generate`). The workbench has that list in memory (`connected(row)`, `04k:124`) and uses it only to see whether a field exists (`04jyd:225`, `04jye:81`, `04jyz:74`).

### 2.2 Checking the reports of the engine again

| Function | Decides | Copy of | On a mismatch |
|---|---|---|---|
| `04jsa` `curve` 14 | speed curve of a time map, 0 to 2 times, 1 to 16 keys | `motion_time_map.segments` and `curve`, formula by formula | `invalid` (through `settings`) |
| `04jsa` `report` 71, `reconcile` 91 | whether the retiming guard says what its numbers say | `motion_time_map.verify` | `invalid` |
| `04jsa` `suggestion` 131, `conflict` 123 | whether advice for a stop is allowed: 80 % of the end speed, 10 points better, six held frames | `motion_time_suggestion._improved`, `_other_conflict`, `_curves` | advice and report dropped, warning |
| `04jss` `digest` 43, `matches` 80, `verify` 130 | phases belong to this brief, numbers fit their status | `motion_phases.digest`, `verify` | brief stops; in the record a warning |
| `04jss` `stepEvidence` 115, `validGesture` 21 | one step, one gesture | `motion_step.RESULTS`, `motion_gestures.REASONS` | warning |
| `04jt` `space` 19, `summary` 12, `support` 66, `angle` 104, `biomechanics` 124 | every number of a measurement again | `motion_space`, `motion_biomechanics` | **`invalid`** |
| `04jt` `order` 243, `ranking` 251 | order of takes | `motion_audition._rank`, `motion_biomechanics.ranking` | warning `assessment_differs` |
| `04jt` `reference` 277, `comparison` 299 | score against a reference clip: weights .24 .26 .22 .20 .08, share .35 | `motion_reference_profile`, `motion_rules.json` | warning |
| `04jt` pins 355-414, `footClearance` 335 | pose pins, six-point floor check | `motion_pose_pins`, `motion_footprint` | warning |
| `04jt` `audition` 423 | the whole audition: 241 lines | `motion_audition` | warning, evidence dropped |
| `04jt` `bound` 416 | report, sources and hashes belong together | no copy, **the check that matters** | `invalid`, rightly |
| `04jt` `reconcile` 666 | which checks, settings and reports must appear together per tool | `motion_hyperlink.describe` 594-918 | **`invalid`** for everything but audition and ranking |
| `04jt` `rigComparison` 726, `footLock` 754, `cycleClosure` 774 | readback in the editor: 2 mm, 3 cm, 5 degrees, .05 / .01 / .001 degrees | `motion_editor_comparison`, `motion_editor_foot_lock`, `motion_editor_cycle` | **`invalid`** |
| `04jy` `scene` 23, `analysis` 140, `targets` 130, `loop` 123, `playback` 339, `repair` 322 | the same for scene, analysis, targets, loop, Godot playback | `motion_scene`, `motion_quality`, `motion_editor` | **`invalid`** (scene, analysis, playback) |

Read from the engine: `rlink.artifacts[].{space, biomechanics, scene, loop, targets, timeMap, repair, metrics, profile}`, `rlink.{analysis, audition, ranking, editor, settings, quality, seams, timeline}`.
Called by `04kb` `artifact` 34 and `finish` 144 only. The brief uses the results. Tests: B 1158-1430, 1858-2510, 4312-4471, R, D.
The engine checks all of this itself before it seals a job, and hashes the files again on every status call (`motion_hyperlink.checked_status`).

### 2.3 What a check means

`04jy` 224-251: `needs` (six checks and their codes such as `targets_unmet`), `findings` (which check may fail in which tool), `integrity` (names that end a receipt), `missed`, `broken`, `unfamiliar`. Used by `04kb` 268 and 777, `04ka`, `04jyb`, `04jyc`, `04jyz`. Tests: B 982, 1019, 2995, 3419, 3554.
The general core has the same idea with one list from the declaration (`checks.integrity`, `04jc:330`). This group stays, but thin, until the engine names its integrity checks.

`settings` 281 keeps a white list of 23 options of an edit. An option it does not know marks the take `incomplete`: usable, not rebuildable. A known option with an unknown value makes the job `invalid`.

### 2.4 The preflight (`action=brief`)

| File, function | Decides | In the engine today |
|---|---|---|
| `04jya` `compile` 54 | every field of a brief, the first wrong one named with its limit; defaults | limits yes, sentences no |
| `04jya` `blockers` 157 | 13 reasons why the work cannot succeed | six of them: too small or separate boxes, two separate contact points, skeleton without evidence, empty angle range, ground missing, reference among the takes. **Only here**: carried box cannot fit, missing contact or space, route faster than the step limit, contradicting wishes, fixed reach |
| `04jya` `labels`, `hints`, `promptFor`, `generation` 276 | the English sentences sent to the model, seed per round, model name | no |
| `04jya` `repair` 319 | which failed takes can be repaired and how | `motion_audition` names actions, not a request |
| `04jyd` whole file | one take in 2 to 8 phases: windows, sentences, held hands, 24 phase/take pairs, 240-frame films | limits yes (`motion_phases`), sentences no |
| `04jyc` whole file | 2 to 7 independent clips: stock first, best assignment, one batch for the gaps | no |
| `04jye` whole file | one bounded edit of one take, checked afterwards | limits yes |
| `04jyz` `decide` 208 (388 lines) | the next step, when it is finished, when it stops | `motion_plan.plan` answers a neighbouring question (key poses, method) |
| `04jyz` `shortlist` 140 | which own takes are checked first | no. It needs the ledger of the project |
| `04jyz` `shortfall` 110 | what earlier jobs of this take missed | no |
| `04jyz` `criteriaPassed` 747 | recalculates a pass | `motion_audition._gates` |
| `04jyz` `inspect` 596, `submission` 712, `advance` 674, `compact` 780 | the wrapper: resume, ticket, one reply less | general in nature, uses `04jg` |
| `04jyf` `summarize` 11 | total of reserved work and measured time of up to 12 briefs | clocks come from `rlink.timing` |

Called by: `04kb` `openBrief` 648, from there `04k:635` and `04k:962`. Page: `13bq`. The budget ceilings (3 rounds, 12 takes, 3 repairs, 4 films, 8 checks, 3.6 million frame-steps, `04jya:6`) are a policy of the workbench, not a copy.
Tests: B 1667-1965, 2354-2510, 2559-2950, 3209-3420, 3612-4570; `live/hyperlink-provider.js`, `live/hyperlink-economy.js` with a real model, by hand.

### 2.5 Library, rebuild, speech to motion (`04ka`)

| Function | Decides | Note |
|---|---|---|
| `shows` 66, `belongs` 86, `shared` 93, `sceneOf` 63 | which film, viewer file or GLB belongs to which take | rests on `sourceSha256`, which the engine already gives. Stays, could be general |
| `candidates` 174 | the library: filters, newest record, labels, scores, reports beside a take | the general shelf (`04jf:245`) does a third of it |
| `proposal` 97 | request for `motion_compose` from chosen clips | limits of the engine: 24 clips, 3,600 frames, 120 blend |
| `patchPlan` 130 | request for a local new performance | **a second planner beside `04jye`**, with other limits: 4 to 300 frames and two attempts here, 30 to 300 and one attempt there |
| `request`/`made` 378-414, `tasks` 416 | what has to be made again when one take is replaced, and whether a finished job is just that | knows the arguments of `motion_compose` |
| `influenceRanges` 160, `provenEdit` 467 | which later works an edit reaches | |
| `observation` 293 | which frames of a join to look at | |
| `dialogue` 310 | a brief with phases from subtitle or speech times | reads layers of the timeline |

Called by: `04kb`, `04jz` (saved plans), `04jf` (impact, rebuild), `04jw` (moving a choice). Tests: B 238-552, 617, 1043-1110, `unit/rlink-rebuild-acceptance`, `rlink-reuse-acceptance`, `rlink-preview-acceptance`, `hyperlink-portability`, `hyperlink-files-and-notes`.

### 2.6 The module itself (`04kb`)

| Lines | What | Note |
|---|---|---|
| 13-28 | table of 25 tools | the engine says the role itself since 2.1.0 (`_meta`, `plugin.py:986`). **Not** in `_meta`: `grant` (writes to a project), `keeps` (opens no program), `brief` |
| 34-118 | what a receipt keeps | half of it through the copies of 2.2 |
| 82 `digestBefore` | old records without `performer`, `fit`, `characters` | needed as long as records of before 3.1.0-rc.13 exist |
| 122 `manifest` | form of a report | the general one does the same; 127-133 is for engine 1.1 |
| 144 `finish` | 155 lines: facts per tool, one long `if` chain. 15 places set `invalid` | |
| 301 `verdict` | pass, fail or not evaluated | the general one exists |
| 363 `outcome` | words after a failure, hidden hands from `motion_follow` | |
| 401-418 | place in the line in words, white list of stages | The comment says "engines before 2.2", but 2.2 still says it in words (`queued (3 ahead)`). **More than half of the 69 stage texts of 2.2 are unknown** (38 by the script, two or three of them by its own fault) and show as plain "running" [ran] |
| 421-449 | reads `studio/jobs/<id>/status.json` | tells a dead worker from a slow one, needs no connection. Stays |
| 463 `legacyDigest` | hashes masters of engine 1.1 | dies |
| 490 `studioReport` | jobs, grants, reference worker for the panel | the page only |
| 535-606 | short `kimodo_info`, `schemaTool`, shortened descriptions | 2.2 has a short tool list of its own (`motion_short.py`), used only by other hosts |
| 607-645 `guides` | instructions for the model, together about 19,600 characters, read one at a time [ran] | overlaps in part with the engine's 35 files in `guide/` |
| 724-766 | download, films, what may leave the project | stays |

### 2.7 The video reference (`11f`, `12:1812-1902`, module `reference` in `04kb:810`)

`motion_build` starts the Apache component `motion-reference` as a short process, `motion_search` finds its folders. Facing evidence is checked in `04jy:86`. No limits of the engine are copied; its own are in `11f:8-9`.
Tests: `media-generation.e2e.js`, `tool-dispatch.e2e.js`, `unit/bundled-components.test.js`, B 3691, 3723.
It can go when the engine has a tool that reads a video. In 2.2 that is still a command line (`python -m ruyi_motion_reference read`, named in `04kb:563`).

---

## 3. Motion knowledge outside these files

| Where | What | Kind |
|---|---|---|
| `06:2445-2452` | adds up to three rules when `kimodo` is on and version 2 or later | component name in the core |
| `06b:160-162`, `538-540` | the rules, 1,600 characters Chinese, 3,260 English | text about engine tools |
| `07:598`, `632` | `motion_editor_import` and `_playback` always need execution rights, whatever the user set | **safety floor, stays in the workbench** |
| `07:614` | `motion_plan`, `motion_guide` are reading tools | only for the registered component |
| `07:746-749`, `959-960` | search words, words that load the `hyperlink` pack | trigger words |
| `07:1548-1558` | which engine tools the first turn gets | trigger words |
| `07:1594-1599` | planning tools come along with `kimodo_generate` | |
| `07:168,185,186,268,507,686,1210,1557`, `02f:41,56`, `06g:868-869`, `08:2866`, `10:1521` | `motion_build`, `motion_search` by name | go with 2.7; old threads still need the names in `02f` |
| `13f:22-36`, `86-92` | their tool descriptions | same |
| `13f:39-67` | tool `hyperlink`: first sentence "Start motion with brief", about 20 arguments only motion uses (`skeleton`, `loopMode`, `speedMin`, `bodyPart`, `seam`, `unreal`, `stabilizeFeet` ...) | visible also without the engine |
| `04:2275`, `04f:452` | the only allowed worker is `motion-reference` | |
| `06ga:27-33` | program names Unreal, Godot, Blender | general, stays |
| `04k:959`, `13bq:123` | actions `brief`, `compose`, `patch`, `studio` | general door, one user |

**Approvals.** Every engine tool except the two planning tools counts as execution (`07:639`), also `kimodo_status` and `kimodo_info`. `hyperlink` itself is a reading tool (`07:506`). That is why a brief can be planned in read-only mode today. Which project an import opens is asked through `programs` (`04kb:798` to `06ga:269`), leases through `leases` (`04kb:805` to `06g:851`).
Tests: `unit/rlink-view` 58-114, `unit/security-gates-w3`, `unit/tool-loading-cache-aware` 187-225, `unit/hyperlink-tool-offer`, `unit/shared-resources` 361, `ruyi-hyperlink-editors.e2e.js`, B 4213.

**Routes.** `/api/hyperlink/project`, `/preview`, `/master` (`13b:49-51`), one handler in `13bq`. No motion route.

**Works, delivery, steward.** `04jh:50` `work` asks `module.makes` and keeps `ref`, `role`, `type`; `02:3829` builds the row, `13aa:155` refreshes it through `worksNow`. The title is the tool name (`motion_compose`), translated on the page. The steward has one rule of its own, for paid tools (`06i:625`), which is general.

---

## 4. What still ends a finished job

One harmless change in a recorded answer, read by the functions of 3.2.0. [ran, `probe.js`]

| Change of the engine | Result |
|---|---|
| one more check, also a failed one | done |
| one more file of a new type | done; `invalid` for audition, import, playback |
| audition: other order, pick, score, words | done with a warning (repair of 3.1.0) |
| joint report of a generated batch: new action word, new angle in a highlight, new activity, score above 100, fifth highlight, schema v2 | **`invalid`**, each |
| analysis: a new limit, or a finding with a new action | **`invalid`** |
| space: a new reason. Scene: schema v2 | **`invalid`** |
| settings: a known option with a wider range, a new word for `rootMotion` | **`invalid`** |
| settings: a new option | done; `invalid` if the edit has a time map |
| import with 3,700 frames | **`invalid`** |
| **import into Unity** (`04kb:178` knows ue, blender, godot) | **`invalid`** |

- The document `ruyi-hyperlink-core-modules.md` says only checks of the files themselves end a receipt. The code does not keep that.
- Engine 2.4 plans Unity and one convention for the root motion. Both are in this table.
- A take whose measured fields were dropped keeps another digest. After an update of the workbench it probably stays `invalid`, because `differs` (`04jc:164`) compares the digest. [guess, from reading]

---

## 5. Where 3.2.0 already differs from 2.2

1. **A draft is shown as a failure.** `motion_keyframe` with `draft: true` reports three checks as `not_verified`. `missed` (`04jy:233`) takes everything that is not `passed` as missed. Result: delivery `targets_unmet`, three misses, verdict `fail`. [ran, on a recorded answer changed by hand]
2. **`pins` or `fewerPins`.** 2.2 tells the model to pass `result.keys.fewerPins`, "not every pose: then nothing is left for the model to do" (`motion_plan.py:586`). The workbench says `pins` in `06b:161`, `06b:539` and `04jyz:42`. The two instructions contradict each other. The effect on quality was not measured. [read]
3. **Installation without models** (new in 2.2). `kimodo_generate` stays in the list and refuses. The brief only asks whether the tool exists (`04jyz:74`), so it proposes a generation, and the refusal uses up the step (`04k:740`). The note `installation` of `kimodo_info` is dropped in `infoView` (`04kb:552`). [read]
4. Many stage texts are unknown (2.6).

The first three are small and belong into 3.3, before engine 2.2 reaches many users.

---

## 6. What has to be true before code can go

### 6.1 What the engine has to say

| Field or tool | Replaces | Today |
|---|---|---|
| `motion_brief`: brief, prompt, own takes, earlier jobs, budget left; answers stage, reasons, next tool with full arguments and cost | 2.4 | nothing. Only `briefId` is passed through (`motion_audition.py:113`) |
| list of findings per job: title code, value, unit, status, frames, which take | 2.2, `04jyb`, `joins`, `observation` | spread over ten report forms |
| names of integrity checks | 2.3, `manifest` | declaration field exists (`checks.integrity`), the built-in module does not use it |
| `replay`: tool and arguments that make this take again, and the ranges it used | `settings`, `request`, `made`, `influenceRanges` | `rlink.settings`, `timeline.ranges` |
| "belongs to" for films and side files | part of `04ka` | `sourceSha256`, enough for a general rule |
| guide, trigger words, reading tools | `guides`, `06b`, `07` | planned for 3.3. I found it in no `w33` branch today |
| effects: writes to a project, opens a program | `grant`, `keeps`, `programs` | not in `_meta` |
| facets for the library: speed, loop, support, activity | filters in `candidates` | in `profile`, `loop`, `biomechanics` |
| stage without file names, place in the line as a number | 401-418 | in words, also in 2.2. `04kb` can already read a number (`queuePosition`), no engine sends it |

The floor in `07:598` and `632` stays in the workbench. A component may ask for less trust, never for more.

### 6.2 Conditions for the move of the preflight

1. **Same input, same answer.** `decide` runs up to three times per step, the last time under the lock, and the results must be equal (`04jg:135`). No clock, no random number, no waiting job in it.
2. **The door stays `hyperlink action=brief`.** A direct engine tool would need execution rights and would be blocked in read-only mode.
3. **The page must not start an engine by itself** (`13b:47`). Today it plans without one (`04jyz:664`). With the logic in the engine, a brief needs a connection. Somebody has to decide: start it on "check", or show "engine is not running". This is a visible change.
4. **Budgets and tickets stay here** (`04jg`, 155 lines, no motion word). The engine proposes a cost, the workbench holds the ceiling.
5. **The workbench passes takes and job numbers, the engine reads its own reports.** Then `audition` and `phases` need no second reading here. The ledger, the labels and the question "may this project see it" stay here.
6. **The prompt is not stored.** Today only its hash is written (`04jya:127`). A reading tool must not write it into a job folder either. The engine does store the text of a submitted job (`request.json`).
7. **Open journals.** A step file contains the compiled plan of today (`04jg:129`). Briefs that were started before go on with the old code. After it is gone they can be shown and not continued.
8. **Old records.** Switch the comparison for motion to the bytes rule before any field is dropped. The flag for it is `words`, which also allows titles and reasons in the ledger, so it needs a flag of its own.
9. **No formula of the engine in the new adapter.** The engine is BSL. `motion_rules.json` is BSL too, it is not in the list of exceptions in `LICENSING.md`. Reading it at run time is fine, a copy in the repository is not. [my reading, not legal advice]

### 6.3 How to compare old and new

- Input: the 26 recorded answers, `scene-answers.json`, and new recordings of briefs. There is no recorded brief yet; the 54 brief tests in B use a fake client.
- Equal must be: stage, reasons, tool, arguments, cost. The words may differ.
- The prompts and guides change what a model does. `live/hyperlink-provider.js` and `live/hyperlink-economy.js` measure that with a real model.

---

## 7. Duplicates inside the workbench

Can be cleaned at any time, without the engine:
- "equal, whatever the order of the keys": `04jg:14`, `04jy:316`, `04jyc:6`.
- `finite`, `integer`, joint names: `04js:4`, `04jy:5`.
- body parts: `04jye:6`, `04ka:6`.
- model names: `04jya:277`, `04jye:7`, `04ka:143`.
- two planners for a local new performance (2.5).
- request rules for `scene`: `04jy:11`; for `space`: `04js:21`.

---

## 8. The end table

Every line of the 15 files is in exactly one column, by the line ranges in `_tmp/count.js`. The ranges are my judgement; expect about 150 lines either way.

- **Stays**: ledger, tickets, files, library, a thin adapter. Part of it can become general for every component.
- **Moves**: the engine has to provide it first. The workbench keeps the old version as long as old engines are supported.
- **Dies**: the engine already has it, or it serves engines 1.1 to 2.x or the old video component.

| File | Lines | Stays | Moves | Dies | What stays |
|---|---:|---:|---:|---:|---|
| `04js` policy | 150 | 0 | 27 | 123 | |
| `04jsa` timing | 167 | 0 | 0 | 167 | |
| `04jss` phases | 198 | 0 | 13 | 185 | |
| `04jt` assessment | 795 | 8 | 0 | 787 | `bound` |
| `04jy` evidence | 384 | 45 | 62 | 277 | meaning of checks, `sameSettings`, `timing` |
| `04jya` intent | 347 | 0 | 347 | 0 | |
| `04jyb` coach | 112 | 0 | 112 | 0 | |
| `04jyc` set | 314 | 0 | 314 | 0 | |
| `04jyd` sequence | 244 | 0 | 244 | 0 | |
| `04jye` revision | 143 | 0 | 143 | 0 | |
| `04jyf` costs | 87 | 62 | 25 | 0 | adding up tickets and clocks |
| `04jyz` brief | 801 | 177 | 582 | 42 | finding own takes and films, resume, ticket |
| `04ka` library | 474 | 238 | 184 | 52 | library, film to take, rebuild list |
| `04kb` module | 843 | 264 | 232 | 347 | studio, status file, downloads, module object |
| `11f` reference | 137 | 0 | 0 | 137 | after the comparison with `motion_follow` |
| **Sum** | **5,196** | **794** | **2,285** | **2,117** | |

Outside, counted by hand:

| Place | Stays | Moves | Dies |
|---|---:|---:|---:|
| `06:2445-2452`, `06b` six long lines | about 6 (general rule "add the guide of the component") | 14 | 0 |
| `07` | 2 (floor) | about 27 | about 8 partial lines |
| `12:1754`, `1812-1902` | 0 | 0 | 92 |
| `13f` | the tool `hyperlink` | about 20 arguments into one `options` | 22 |
| `02f`, `04`, `04f`, `06g`, `08`, `10` | names in `02f` for old threads | 0 | about 8 |

General already, not counted as motion: 12 core files `04j*-hyperlink-*` and `04k`, with `11g`, `13bq` and `04kc` 4,217 lines. `04jg` tickets is general by design and has one user, the motion brief.

**What this means for the size of the backend** [guess]
- 3.4 adds code: an adapter of 150 to 250 lines, a general list of findings, new declaration fields. I would plan 400 to 600 lines. After 3.3 the backend is planned at about 134,500 lines, the limit for 3.5 is 136,000.
- After the end of support for old engines: minus 4,400 lines of the island and about 120 outside, less the adapter. The plan says "about 3,000"; that is on the safe side.
- The moved 2,300 lines come back as Python in the engine. For the user it is not less code.

---

## 9. Order that I would suggest

1. In 3.3, or first in 3.4: only files, sources and job number end a job; every other mismatch is a warning, for all tools (section 4). Drafts, `fewerPins`, installation without models (section 5). Must be out **before** engine 2.4.
2. Comparison of old records by bytes, with its own flag. Test: every recorded receipt is still accepted after a field is left out.
3. Integrity names, findings, belongs-to, replay from the engine. The new path for engines that have them, the old one for the rest.
4. Guide, trigger words and reading tools from the registration. Text moved word for word, compared by a snapshot of prompt and tool table.
5. Recordings of briefs, then `motion_brief` in the engine, single clip first, then phases, edits, sets. The workbench runs both and compares, the old one decides.
6. The new one decides, once all recordings and the three live tasks are equal.

Each step can be released by itself. Steps 1, 2 and 4 are useful even if the move of the preflight is stopped.

---

## 10. Not checked

- Nothing was run except the four small scripts. No engine, no app, no test.
- `probe.js` calls the module functions. It does not go through `04k` and the ledger. That a dropped field keeps a job `invalid` for ever is from reading.
- The front end is not part of this map. It has a third copy of several rules (155 appendix, HB-03 and HB-06).
- How long a call into the engine takes for a brief is not known. A step needs up to three.
- How often users have open journals or records of engine 1.1 is not known.
- `motion_craft`, `motion_interaction` and scores of `keys` reach the model in the plain answer and are not kept in the ledger. I did not look at whether they should be.
- The equality in 2.1 was checked by script for criteria, quality limits, weights and step scores. Angle names, space, scene, pins, time map and editor tolerances were compared by reading.
