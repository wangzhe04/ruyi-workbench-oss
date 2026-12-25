# 3.4 / 3.5: the motion code of the page, and components that describe themselves

Read: `<工作台仓库>`, branch `int/3.3`, commit `047a1f93b`. Engine: `<动作引擎仓库>`, `release/2.2.0`, commit `b098c11` (its last changes are "not run yet").
Nothing in a repository was changed. No test, browser, solver or server was run. I ran small counting scripts, and called two pure page functions once in Node (marked "called").
`js` = `ruyi-workbench/app/public/js`, `src` = `ruyi-workbench/app/src`, `kimodo` = `<动作引擎仓库>\kimodo`, `dh` = `dev-harness`.
**[read]** = seen in the code. **[guess]** = my estimate or opinion. Line numbers are of the two commits above. After 3.3 go by function name.

## 0. Read this first

1. **34 page files, 10,204 lines, are loaded only for motion** [read, by the import graph]. 9 of them (3,080 lines) are the 3D player and stay. The general window is 15 files, 3,181 lines.
2. Of the other 7,124 lines, about **3,440 are forms**, about **1,975 are measurements**, about **1,710 are the rest** (look, film, compare, range, tags, choose). Of the rest about 1,420 are useful to any component.
3. **The forms cover only motion from a sentence** (`kimodo_generate`, its trial, one repair). Key poses, cars, scenes and performance, the main way of the engine since 2.1, have no form. The page opens on "say what you want" (`hyperlink-brief.js:237`), which needs none of this code. So do not rebuild all forms. Try one, then decide.
4. **The window never shows the verdict of the engine.** `scoreV2`, the worst findings and the craft notes are read nowhere in `04j*`, `04k*` or `hyperlink*.js`. People see only the marks inside `view.json`. A findings list is therefore a gain for users, not only a saving. Do it before the forms.
5. **The engine already has most of the words.** `kimodo/motion_rules.json` names 51 findings with category, unit, limits and a sentence. But the marks it writes drop the name and keep only an English sentence, and the page guesses the meaning with 60 patterns (`motion-stage-words.js`).
6. **Findings must not go inside an artifact of a receipt.** The digest covers the artifacts (`04jc` `compact`). A new field there turns old works into "changed". Beside the artifacts it is safe.
7. **Nothing can be deleted in 3.5 while engines without a description are supported.** The net saving, about 4,400 to 4,800 lines [guess], comes after that. 3.5 itself adds lines.
8. Five faults found on the way, section 3. The first hits every user of scenes and cars today and is a small fix. Do not wait for 3.4.

## 1. What is there

### 1.1 The general window (15 files, 3,181 lines)

| File | Lines | Motion left in it |
|---|---:|---|
| `hyperlink-project.js` | 519 | Default shelf `motion` (47, 98, 111, 115), panel table `rich` (14), `noMotion` (174), tabs brief / plans / studio (120-124, 177), `kimodo_status` as fallback (491). About 60 lines |
| `hyperlink-controls.js` | 104 | List of 19 tool names (11), list of built-in profiles (15) |
| `hyperlink-core.js` | 193 | `checkedManifest` allows four profiles only (138), see fault 3 |
| `hyperlink-cards.js` | 430 | Card, state, listen, look, compare, timeline for any component. **No 3D**: `shown` (13) has audio, video, image, text |
| `hyperlink-timeline.js`, `-alignment`, `-anchors`, `-anchor-model`, `-orchestration` | 364, 243, 246, 136, 283 | `motion.clip` is the only framed layer. `motionIndex` is a saved name, do not rename |
| `hyperlink-transfer.js`, `-files`, `-home`, `-open` | 187, 62, 53, 85 | `home` hides brief and plans by the name `motion` (41, 50) |
| `turn-works.js`, `reference-player.js` | 68, 208 | A work of `motion` opens in the works, others in the record (51). The film preview offers `motion_build` (`media.buildDraft`) |

### 1.2 Only for motion, without the player (25 files, 7,124 lines)

| Group | Files (lines) | Sum |
|---|---|---:|
| Forms | `brief` 578, `brief-model` 458, `set` 332, `set-model` 127, `sequence` 438, `sequence-model` 214, `timing` 474, `timing-model` 264, `dialogue` 267, `dialogue-model` 102, `costs` 158, `cost-model` 55 | 3,467 |
| Measurements | `body` 732, `body-model` 350, `library` 459, `evidence` 177, `model` 432 (about 285 of it) | 2,150 |
| Useful to all | `motion` 342, `actions` 373, `look` 217, `playback` 207, `catalog` 142, `watch` 80, `delivery` 79, `inline` 67 | 1,507 |

(All names with `hyperlink-` in front.)

### 1.3 The player (9 files, 3,080 lines)

`motion-stage.js` 793, `-gl` 693, `-body` 616, `-data` 394, `-scene` 296, `-words` 132, `-math` 111, `-poster` 36, `-worker` 9.
It reads `ruyi.motion.view.v1`, or a motion file with one of four skeletons (`parseMotion`), checks every length and writes names as plain text only. It asks no server. It is ready for any component. What is missing is around it: the server hands out a `motion.view` only for the motion module (`04kb` `serves`, `opens`), and the general card has no kind for it.

### 1.4 Outside the window

| Where | What |
|---|---|
| `chat-render-primitives.js:86-198` `LABELLED_CHECKS`, `actorLabels`, `hyperlinkSummary` | About 105 lines: tool names of the engine, names of its checks, labels for the card in the conversation |
| `chat-render-primitives.js:1131-1166` | "Open" button and small pictures, by `profile === 'motion'` |
| `provider-settings.js:1675`, `04f:452` | The settings page knows motion only as the kind "worker" (`motion-reference`). The engine is an ordinary MCP component there. **There are no motion settings on that page**: connection, grants and the scan for old jobs are in the window (`hyperlink-motion.js` `showStudio`, 54 lines) |
| `thread-facts.js:310`, `steward-drawer.js:249`, `interaction-prompts.js:420`, `permission-summary.js:108` | Verbs for `motion_build` and `motion_search`. They follow the decision on those two tools, not this plan |

### 1.5 Texts and CSS

- `hl.*` has 1,825 keys per language. By use [script, about 5% uncertain]: forms only 464, measurements only 412, both 41, rest of the motion panel 171, player and film 194, conversation card 27, general 440, 76 my script could not place (most are built with `a?'x':'y'`). **At most 917 keys can go**, about 35 KB Chinese and 37 KB English.
- `hyperlink.*` 26 keys, all for the conversation card. `media.*` 44, general.
- `css/views/hyperlink.css` 548 lines. 78 are for the player. At most 129 name a class that only forms or measurements use. The new parts will reuse some (`hl-metrics`, `hl-toggle`, `hl-field`).

## 2. How a form works today [read]

1. The page builds a `brief` and checks it with its own copy of the rules (`setParams`, `briefParams`, `sequenceRequest`, `timingRequest`).
2. `POST /api/hyperlink/project`, `action: brief` → `13bq` → `04kb` `actions.brief` → `04jyz`. **The engine is not asked.** The answer comes from the workbench and the records.
3. The page checks the answer again, down to the arithmetic of the budget (`checkedWork`, `checkedSet`, `checkedSequence`, `timingReceipt`).
4. "Let the AI look at it" puts **only the number of the brief** into the message box of the thread (`briefHandoff`, `hyperlink-set.js:31`). Never arguments, paths or tickets. The window starts no job.

Point 4 is right and must stay. It also gives the same logic for both kinds of thread: the window only knows `{id, cwd, draft, stamp}` (`hyperlink-open.js:25-49`) and does not care whether the steward or the person opened it.

**Rules of the engine that the page has as a copy** (engine BSL 1.1, page Apache-2.0):

| Page | Engine |
|---|---|
| `timeCurve`, `timeSuggestion`, `timeEvidence` (`hyperlink-timing-model.js:23, 187, 216`) | `motion_time_map.py`, `motion_time_suggestion.py` |
| `stepScores`, `stepEvidence` (`hyperlink-sequence-model.js:110-136`) | `motion_step.py`, `motion_rules.json` `audition.step` |
| `cueBounds`, `quality`, `criteriaBounds`, `angleMetrics` (`hyperlink-brief-model.js:13, 78-93`) | `motion_intent.py`, `motion_quality.py`, `motion_biomechanics.py` |
| `phasesValid`, `cueTier`, `styleComparison` (`hyperlink-body-model.js`) | `motion_phases.py`, `motion_audition.py` |

They all disappear with the forms and measurements. Until then: do not update them when the engine changes, and add none. The skeleton tables in `motion-stage-data.js` are names of joints for old files and stay.

## 3. Faults found

| # | What | Proof | Fix |
|---|---|---|---|
| 1 | **The conversation card of `motion_scene`, `motion_fit`, `motion_perform`, `motion_listen` has no label, no pictures and no "open" button.** The person sees raw JSON. The row at the end of the turn still works | `chat-render-primitives.js:125` lists tool names and lacks these four; `controls.js:11` has them. **Called** `hyperlinkSummary`: `[]` for all four, a label for `motion_keyframe` | Ask for `profile` and `schema`, not for the tool name. About 5 lines, test in `unit/hyperlink-modules-panel.test.js`. **3.3 or a 3.2.x** |
| 2 | The marks in `view.json` have no code. `judged()` drops `row["kind"]`, value and limit (`motion_take.py:261, 282`). The page would take a code, but knows 31 of 51 kinds, and refuses capitals (`motion-stage-data.js:122`), so `joint_kneeTurn` would be thrown away | [read], kinds compared by script | Engine writes `code`, `args`, `value`, `limit`, `unit`. Page allows `[A-Za-z_]`. Section 4.4 |
| 3 | A timeline with a file of a declared component, for example the bundled voice, cannot be exported or restored. The page refuses its profile and does not know `durationMs`, `width`, `height` | `hyperlink-core.js:131-139`; the server accepts any profile (`04jw:90`). Not run | Same rule as `04jw:90-91` |
| 4 | The player ignores three things engine 2.2 writes: camera `roll` (the film view is not tilted), `face`, and marks of kind `segment` (shown as "event") | `motion_view.py` `_film`, `_face`, `motion_take.py:327`; no reader in `motion-stage-data.js` | `roll` and `segment`: one small slice. `face`: separate decision, it needs drawing |
| 5 | An engine installed without models still gets the forms for generated motion | The page checks only `available` (`project.js:174`). What the server answers I did not check | Hide forms whose tools or models are missing. Falls out of 4.5 by itself |

## 4. How a component describes itself

### 4.1 Where the description lives

| Way | For | Against |
|---|---|---|
| A. In the registration file | No new path | 32 KB limit for the whole file (`04:2436`) |
| B. A second file beside it | Can be read while the component is off | Every `*.json` there is taken for a registration (`04:2431-2440`), so older workbenches log a fault |
| C. A file in the folder of the component | Simple | Breaks a written rule: the workbench never reads the code folder of a component (comment above `sanitizeToolboxComponent`) |
| D. A tool with role `info` | Works today | One more tool in the list of every model |
| **E. An MCP resource, `ruyi://page/v1`, kept by the workbench** | Standard, no cost in the model context, readable later while the component is off | The engine has no resources yet (`plugin.py`: nothing). The workbench reads resources only inside the privacy gateway (`04:1420` `resource`), so it needs a small direct reader |

**Proposal: E.** Kept with `DurableJsonStore.create`, one file per component, key = id + version + digest, at most 256 KB, replaced when the component is connected in a new version. Old works then keep their words after the component is removed. Register it in `durable-state-inventory`, and in the backup (`13bl`) as something that may be missing.

Sizes, written out as real data: the whole "set" form 2.7 KB, a phrase in two languages about 80 bytes, a finding about 225 bytes. All of it fits easily [guess for the total: 40 to 60 KB].

### 4.2 What it holds

```json
{ "schema": "ruyi.component.page.v1", "revision": 3,
  "phrases": { "clipping": { "zh": "{a} 穿进 {b}", "en": "{a} goes into {b}" } },
  "words":   { "left-hand": { "zh": "左手", "en": "left hand" }, "door": { "zh": "车门", "en": "door" } },
  "groups":  { "clearance": { "zh": "身体和物体", "en": "Body and things" } },
  "wishes":  [ { "zh": "拔剑转身", "en": "Draw a sword and turn" } ],
  "filters": [ ],
  "forms":   [ ] }
```

Rules the workbench enforces, all fail closed:
- Every text is a pair `zh` / `en`, one plain line, at most 300 letters, cleaned with `plain()` (`hyperlink-cards.js:15`). A missing language shows the other one.
- No markup, no address, no script, no icon file, no colour, no layout. An unknown field is ignored and named in the settings, as `odd()` does today (`04ja`).
- One broken form is left out. The rest stays usable.
- A description never raises a permission, never starts a job, and never names a tool that is not in the module table.
- The texts are for the page. They do not go into the context of a model. What models read is `guide` and `triggers` of 3.3.

### 4.3 Results: a list of findings

New field `findings` in the `rlink` of a finished job:

```json
{ "of": 0, "code": "clipping", "group": "clearance", "status": "failed", "frames": [41, 55], "at": 47,
  "value": 0.041, "limit": 0.022, "unit": "m", "args": { "a": "left-hand", "b": "door" },
  "text": "The left hand is 4.1 cm inside the door.", "fix": "Move the left hand 2 cm outward." }
```

- `of` = number of the artifact in this answer, because a scene or a fit has several masters. `status` uses the words of today: `passed`, `failed`, `inconclusive`, `measured`. Clock of `frames` = the clock of the component (`ms` for sound), so voice can use it too.
- Stored on the receipt **beside** `artifacts`, never inside. Limit 64 findings and 24 KB: a receipt has 128 KB (`04jc:98`), and `fitting()` must learn to shorten findings before files.
- `sameFiles` and `differs` (`04jc`) do not look at unknown fields, so a component that finds more later does not break old works [read].
- **Old jobs**: the seal of the engine covers its whole stored status (`motion_hyperlink.py:321, 370`). Findings for old jobs must be added after the seal is checked, when it answers, and never written into the stored file.
- The page draws: summary (number of failed, score if the component sends one as `measured`), groups, one line per finding, click = the player goes to these frames, "let the AI fix this" = a wish with ref, frames and `fix` in the message box. One renderer for take, record, comparison (A beside B) and conversation card.
- The workbench keeps checking files, digests and job numbers. It never recomputes a value.

It replaces 16 kinds of special boxes: body, angles, space, scene, targets, loop, repair, soles, footfalls, path, grip, box, gestures, phases, target rig, playback in the editor.
**What would be lost**: the drawing of the skeleton with the marked joint (`jointMap`, 32 lines), the bar of ground contact (`supportChart`, 45), before / after tables. Keep the bar as a general "stretches" row. The player shows the joint better than the drawing. Before / after = two values in one finding (`before`). [guess, to be confirmed by a walk through both]

### 4.4 Phrases

Order in which the player and the list look for words: phrase of the component in the language of the page → its other language → `text` → the kind of the mark.
- Engine: `mark()` gets `code` and `args`. `judged()` passes them on. The sentences stay as they are, models read them.
- Page: `markText` tries the phrase first. The 60 patterns stay frozen for files of old engines, because old `view.json` files never change. When they go one day, old marks show the English sentence. Nothing breaks.
- The phrases are written in the engine repository. Do not copy `means` out of `motion_rules.json` into the workbench (BSL). At run time they are data, that is fine.

### 4.5 Forms

A form is a list of fields and the name of one check tool. The workbench draws it, keeps the input while the window is open, and hands on a wish.

| Type | Settings | Covers today |
|---|---|---|
| `text`, `long` | limit, example, `latin` | search words, description of a redo |
| `number` | min, max, step, unit, `empty` (text for "automatic") | all number fields |
| `choice` | options, option groups | activity, style, purpose, skeleton, gesture with side |
| `switch` | | lock feet, use this take |
| `work` | type, same length, other than field x | reference A, current, saved (`sourcePicker`, `referenceSource`) |
| `range` | least, most | first / last frame, filled from the player |
| `rows` | least, most, own fields, `of` (fixed rows) or free with up / down / delete | the 7 moves of a set, the 2 to 8 steps of a sequence |
| `group` | folded | budget, checks, more |
| `when` on any field | field equals one of these values | fields that depend on effort or activity |
| `presets` | named sets of values | "five moves of a game", "stock only" |

**On purpose not possible**: formulas, free JSON input, own checks across fields, own controls. A rule that needs more than min, max, step or `when` belongs into the check of the component.

The check answers with: `problems` (`field`, text), `facts` (label, value, unit: frames, steps, cost), `series` (points for one small line chart: replaces route map and time curve without a formula in the page), `items` (rows with status and links to works), `next` (sentence, number to hand on).
- The first check runs when the person presses the button, never on opening: a stopped component would have to start. After that it may follow the input, 400 ms after the last key.
- Late answers are dropped with the ticket counter the forms use today.
- The wish carries only the number that the check returned, as now.
- In 3.4 the check is the preflight tool of the engine. So the data of the forms can only be fixed after 3.4.

What I would **not** rebuild: the time curve editor and the redo editor (738 lines). Picking a stretch in the player and "let the AI change this" is already there (`hyperlink-look.js` `paintBar`) and needs no numbers. The costs panel (213 lines) becomes one table that the ledger `04jg` fills for every component.

## 5. Slices

Each can be released alone. "Old" stays until the slice that removes it. Sizes are guesses.

| # | Version | Slice | Page and server | Engine | Waits for | Proof |
|---|---|---|---|---|---|---|
| 0 | 3.3 | Fault 1, fault 3 | about +10 | | nothing | two unit tests that are red before |
| 1 | 3.4 | **3D for every component.** Declared components may deliver `motion.view` for a master. Card, small picture, conversation, "open" follow the file, not the name `motion` | `04k:1306-1310` (`serves`, `opens`, `playable`), `cards`, `look`, `inline`, `turn-works:51`, `chat-render:1134-1155`. About +150 | | 0 | a fake component with a figure walks through the same steps as `hyperlink-modules.browser`. Old records byte for byte equal (`hyperlink-recorded-receipts`) |
| 2 | 3.4 | **Findings list**, with score and worst findings of the engine. Old boxes stay for answers without `findings` | `04jc` `compact` and `fitting`, new `hyperlink-findings.js`, `motion`, `cards`. About +250 | writes `findings`, also for old jobs when it answers | the field of 3.3 | recorded answers: every failed check of the old boxes is in the list. Car example: same worst finding as the report |
| 3 | 3.4 | **Description by resource, phrases in marks and findings** | reader, store, `modules` answer, `motion-stage-words`. About +220 | resource, `code` and `args` in marks, 51 phrases in two languages, `roll` read by the player | 2 | component off: words are still there. Broken, too large, hostile description: the window works, settings name the fault |
| 4 | 3.4 | **Shell without motion.** Shelf that has works comes first, tabs from what modules offer, `showStudio` becomes a report of the component | `project`, `controls`, `home`, `motion`. About ±0 | connection, grants, scan as findings | 1 to 3 | with only the voice component no word about motion in window or tool list |
| 5 | 3.5 | **Form drawer with the set form**, beside the old one. Which one is shown depends on whether a description is there | new `hyperlink-form.js`, `hyperlink-report.js`. About +450 | description of `set` | preflight in the engine (3.4) | same input in old and new form gives the same `brief`, byte for byte, over a grid of inputs. Steps to the goal not more than before. 320 wide, dark, keyboard, both languages, opened from the steward and from the workbench |
| 6 | 3.5 | **Second real user**: a form of the voice component (text, voice, speed) | about +0 | | 5 | if this needs a new field type, the types were wrong |
| 7 | 3.5 | **Decision, then the single form.** Go on only if 5 passed the walk. Otherwise keep "say what you want" and the player, and stop here | about +50 | description of `single` | 5 | as 5 |
| 8 | after 3.5 | Delete old forms, old boxes, 917 keys, CSS, tests | about -5,700 | | end of support for engines without a description | section 7 |

Order of value for users: 0, 2, 1, 3. Slices 5 to 7 save maintenance and give other components forms. They bring motion users little [guess].

## 6. Registers and locks that change with it

- New page file: `tools/build-overlay.js` list, `overlay-payload-lock.static`, `facts.json`. CSS: fingerprint in `dh/read-frontend-css.js` with a line in its PIN-HISTORY.
- `unit/hyperlink-modules-panel.test.js`: names the core files, `motion: () => import(...)`, and fails if a file is not reachable from the opener.
- `unit/hyperlink-core-boundary.test.js`: the word "motion" is forbidden in core files of `src`. So the general part must name the file type through the module table, not in the core.
- `unit/hyperlink-project.test.js:1487`: ties about 45 lists of words of the page to the language files. It shrinks with every list that goes.
- `copy-path-guard.static.e2e.js:170-187`: reads `projectCopyText` inside `hyperlink-brief-model.js`. Move the function and the lock before deleting the file.
- `function-size-caps.json`: `renderSingle` 305, `mountProject` 446, `mountStage` 643. A new function must stay below 300 lines.
- `docs/i18n/locales` is a second copy of the language files. Slice 5 of 3.3 deletes it. Until then every text is written four times.
- Documents in two languages: `ruyi-hyperlink-components.md` (author guide: new fields), `ruyi-hyperlink-core-modules.md` ("no third-party panels" stays true: say why a described form is not one), `ruyi-hyperlink-project.md` (356 lines, about half explains the forms).
- `LICENSING.md` of the engine: `ruyi.motion.view.v1` is still not in the list of Apache-2.0 parts. Add it and the new page schema before other components are invited to use them.

## 7. The table

Lines are counted, except where "about" stands. Tests: `P` = `unit/hyperlink-project.test.js` (1,895 lines, 73 tests), `B` = `hyperlink-project.browser.e2e.js` (1,863 lines, 294 checks).

| Code | Lines | Stays | Described by the component | Dies | Tests |
|---|---:|---|---|---|---|
| Player `motion-stage*` without words | 2,948 | **all**, for all components | | | `unit/motion-stage.test.js` 301, `hyperlink-playback.browser` 211, `hyperlink-modules.browser` 208: stay |
| `motion-stage-words.js` | 132 | `markText`, about 35 | phrases, words of the body and of things | 60 patterns, frozen first, gone with support for old `view.json` | one test in `motion-stage.test.js` |
| General window, 15 files | 3,181 | **all**, about 60 lines of motion taken out | which tabs, shelf and filters there are | tool name lists | `hyperlink-modules-panel` 192, `hyperlink-page.e2e` 177, `-works.browser` 220, `-voice-component.e2e` 202: stay |
| `look`, `inline`, `watch`, `playback` | 571 | **all**, for every take | marks (from findings) | `stageMarks`, 14 | `P` 4 tests, `rlink-preview-acceptance` 289: stay |
| `actions` (compare, choose, stretch) | 373 | about 330 | values in the comparison | table `comparisons`, 44 | about 40 checks of `B`: stay |
| `catalog` | 142 | about 125, for every component | filters | speed and loop filter, 15 | `P` 1 test: stays |
| `motion`, `delivery` | 421 | about 200, becomes the card for 3D works | connection report | about 220 | part of `B` |
| `model` | 432 | about 147 (take, cast, film, choose, tags) | | about 285 (checks of measurements, filter) | `P`: about 12 tests, 207 lines die |
| `body`, `body-model`, `library`, `evidence` | 1,718 | about 25 (title of a take) | **findings, groups, phrases** | about 1,690 | `P`: 15 tests, 320 lines die. `B`: 66 checks become about 15. `hyperlink-assessment-differs` 119: page part changes |
| Forms, 12 files | 3,467 | "say what you want", about 31 | **`set` first, then `single`; `sequence` only if both hold** | about 3,436. Time curve, redo and costs are not rebuilt | `P`: 30 tests, 940 lines die. `B`: 87 checks become about 25. `live/hyperlink-set.browser` 177, `-edits.browser` 186 die |
| New: findings, form, report, reader | about 900 to 1,300 | | | | new unit tests, about 40 browser checks |
| `chat-render-primitives` part | about 105 | "open", pictures | labels from findings | tool names, check names, about 80 | `rlink-card-render` 169, `rlink-view` 174: change |
| Texts `hl.*`, per language | 1,825 keys | about 900 | about 250 move to the engine | up to 917 (the 250 are a guess) | language lock in `P:1487` shrinks |
| `hyperlink.css` | 548 | about 420 | | up to 129 | fingerprint |

Sum: about **5,700 lines of page code can die**, 900 to 1,300 come new, so 4,400 to 4,800 net [guess on the new part]. HB-06 says 2,000 to 2,350 because it books the 1,568 lines of the `*-model` files under HB-03, and leaves out `library` and `model`. It is the same code, do not add the two numbers.

`unit/rlink-boundary.test.js` (4,807 lines) belongs to the server. Only 6 of its 135 tests (288 lines) load page files (`panel(...)`, line 3191). They must be cut loose before the page files go.

## 8. To decide

1. **Old engines.** The dead code can only go when an engine without a description is no longer supported. Suggestion: when 3.5 is out, say that the release after it needs engine 2.5. Works made before stay visible: name, 3D, film, saving and tags do not depend on the engine.
2. **Is `set` the right first form?** 155 says yes, and it is the smallest that has everything (rows, presets, groups, items with links): 459 lines. But nobody knows whether anyone uses it. Asking the maintainer costs nothing.
3. **Scores in the window** (slice 2): `scoreV2` as one number, or only the findings? The engine says itself that `score` and `scoreV2` differ by version. I would show the number with the version of the rules.
4. **Resource or file** (4.1). E is my proposal. If the engine should not get resources, D with a tool that is left out of the model list is second best.

## 9. Not checked

- No part of the page was opened. Loss of detail in the findings list is judged from the code only.
- Which texts are used was found by a script that looks for quoted names. 76 keys were not placed.
- The split of `B` into forms, measurements and rest goes by the selectors in each check, not by reading all 294.
- What the server answers to a form when the engine has no models (fault 5).
- What the branches of 3.3 will still add. Checked by file name: none of the 14 `claude/w33-*` branches changes `hyperlink*`, `motion-stage*`, `turn-works`, `chat-render-primitives`, `04j*`, `04k*` or `hyperlink.css`. So nobody has started `guide`, `triggers` or `findings` there.
- How long a check in the engine takes from a cold start. If it is more than 2 seconds, "check while typing" must go.
- Release 2.2.0 of the engine was still changing while I read it.
