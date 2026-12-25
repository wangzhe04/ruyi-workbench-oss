# 3.5: forms that a component describes and the workbench draws

Read: workbench `<工作台仓库>`, branch `int/3.3`, commit `621c46557`. Engine `<动作引擎仓库>`, `release/2.2.0`, commit `e64d511`. Plans 155 (5.4, 6), `34/PLAN.md`, `34/map-page.md`, `34/map-engine.md`.
Nothing in a repository was changed. No test, browser, server or solver was run. Two small Node snippets loaded only the pure module `04m` and fed it sample fields (marked **[called]**).
`src` = `ruyi-workbench/app/src`, `js` = `ruyi-workbench/app/public/js`, `kimodo` = `<动作引擎仓库>/kimodo`. **[read]** = seen in the code. **[guess]** = my estimate or opinion. Without a mark: read, or a proposal where the sentence says "should". Line numbers are of these commits, later go by function names.

## 0. Read this first

1. **There is already a described form in the product: the questions of connectors and of Kimi Code.** Both send JSON Schema, both go through `src/04m-question-form.js` (`read`, `value`, `refusal`). Do not invent a second language for values. Take that one, and add only what it cannot say.
2. **A tool already describes its own values** (`inputSchema`: type, limits, choices). A form should name the arguments and add words and order. Limits are then written once, in the component.
3. **One judge, on the server: `04m value`.** The page draws and never has a copy of a rule. This is the difference to today, where the page holds copies of rules (`hyperlink-set-model.js`, `hyperlink-brief-model.js`).
4. **A form starts nothing.** It ends as a wish in the message box of the thread, as today. This gives one logic for the threads of the steward and of the person without any extra work.
5. **Pilot: `motion_loop`, five fields.** Not the set form that 155 and `34/map-page.md` name. Reasons in section 7.1. The set form comes second.
6. **The first users can come before the engine.** The window for connector and Kimi questions draws a number as a big text box today. The new field drawer helps there at once, and needs nothing from any component.
7. **With protection on, a private word in a form cannot reach a component at all** through the model: the call is refused (`03a prepareExecution`, `execution.bridge` → `disclosure_not_supported`). The form must say so before the wish is written, section 6.
8. The backend may have at most 136,000 lines and `34/PLAN.md` already expects 137,400 to 140,400. So this work gets a limit: **at most +220 backend lines for everything in 3.5**, the rest is page code. Nothing old can be deleted in 3.5.
9. Four traps in `04m` must be closed before it judges more than connector questions, section 2.3.

## 1. What exists today

| Form | Who describes it | Who draws it | Who checks | Where the answer goes |
|---|---|---|---|---|
| Connector question (MCP 2026-07-28) | the service, JSON Schema | `interaction-prompts.js renderAskModal`, `direct-question.js` | `04m` | only to that service (`04 connectorQuestions`) |
| Kimi Code form | Kimi, JSON Schema | the same window | `04m`, called by `05b` 1831-1843 | to Kimi |
| Question of the model | the model, 1 to 3 questions with choices | the same window | `04 normalizeUserQuestions`, `13d` | to the model |
| Settings of the workbench | a table, `js/settings-catalog.js` | `renderRow`, 8 types | `catalogStoredValue` on the page, `normalizeConfig` on the server | `config.json` |
| **Settings of a component** | **nobody** | only a switch on / off (`provider-settings.js` `renderToolboxSettings`), and a choice of model for speech recognition from `provides.models` | – | `config.toolbox` keeps `autoDiscover`, `disabled`, `seen` and drops everything else (`01-config.js` 1216-1223) |
| Motion forms | fixed page code, 12 files, 3,467 lines | themselves | page copy of the rules, then the brief in `04jy*` | number of the brief into the message box |
| Small motion wishes (loop, analysis, range) | fixed buttons with a first and last frame, `hyperlink-actions.js` 280-358 | themselves | range only | a sentence into the message box |

What to learn from each:
- **Connector and Kimi:** the value rules, "say no", "a form that asks for a password is declined", "a second yes for protected words". At most 3 questions per window (`04 normalizeUserQuestions` `.slice(0, 3)`), 24 fields per call for connectors, 60 for Kimi.
- **Settings catalogue:** unit beside the number, `dependsOn` greys a field out instead of hiding it, one row per field. It is a fixed list of the workbench and stays its own thing. Only its look should be shared.
- **Motion forms:** late answers are dropped with a counter, input is kept while the window is open, a folded group opens when the wrong field is inside it (`hyperlink-set.js renderBriefList`).

## 2. One schema

### 2.1 The idea: three layers

| Layer | Says | Written by | Same for |
|---|---|---|---|
| **Rules** | type, limits, choices, needed or not | JSON Schema of the tool, or of the question | all forms |
| **Words and order** | labels in two languages, unit, groups, "when" | the component, in the form description | component forms. For connector and Kimi questions they are `title` and `description` as sent |
| **Things of the workbench** | "this is a work", "this is a stretch of it", "this is one moment" | the form description | component forms only |

Inside there is one row per field: `key, type, title, about, required, default, limits, choices, unit, group, when, as, of`. Three readers fill it (question of a service, question of Kimi, form of a component). One drawer shows it, one function judges it.

### 2.2 The description

Part `forms` of the page description `ruyi://page/v1` that 3.4 slice P3 fetches and stores (`34/map-page.md` 4.1). This is the pilot in full:

```json
{ "form": 1, "id": "loop", "tool": "motion_loop",
  "title": { "zh": "做成循环", "en": "Make a loop" },
  "about": { "zh": "从这段动作里取一截，让首尾接上。原来的动作不变。", "en": "Takes a stretch of this motion and joins its ends. The motion itself is not changed." },
  "fields": [
    { "arg": "source", "as": "work", "types": ["motion.clip"], "fps": 30,
      "label": { "zh": "动作", "en": "Motion" } },
    { "arg": ["startFrame", "endFrame"], "as": "range", "of": "source", "least": 6,
      "label": { "zh": "哪一段", "en": "Which part" },
      "about": { "zh": "最后一帧最好和第一帧姿势相同。", "en": "The last frame should repeat the pose of the first." } },
    { "arg": "loopMode", "label": { "zh": "位移", "en": "Travel" }, "open": true,
      "names": { "travel": { "zh": "保留前进", "en": "Keep moving" }, "inPlace": { "zh": "原地", "en": "On the spot" } } },
    { "arg": "searchFrames", "start": 12, "unit": "frames",
      "label": { "zh": "两端各可挪动", "en": "Each end may move by" } },
    { "arg": "lockFeet", "start": false,
      "label": { "zh": "把脚固定住", "en": "Hold the feet" },
      "about": { "zh": "滑步、滑冰时不要开。", "en": "Leave off for sliding or skating." } }
  ] }
```

No type, no minimum, no maximum, no list of values stands in it: they come from `inputSchema` of `motion_loop` (`kimodo/plugin.py` 289-301: `searchFrames` 0 to 60, `loopMode` `travel` or `inPlace`). `motion.clip` is the type word of the receipts.

| Key | Meaning |
|---|---|
| `arg` | name of an argument. Two names only for `range` |
| `as` | `work`, `range`, `moment`, `rows`. Left out: the control follows from the type |
| `of` | the `work` field whose length and clock count. In `rows`: the rows are fixed |
| `label`, `about`, `names` | pairs `zh` / `en` |
| `unit` | one word of a fixed list: `frames`, `ms`, `seconds`, `metres`, `cm`, `degrees`, `percent`, `bpm`. The workbench has the words for it. A unit only labels, it converts nothing |
| `start` | what stands there first. Left out: empty = "the component decides" |
| `open` | may stay "let the AI decide", also when the tool needs the argument |
| `group` | `more` = folded |
| `when` | `{"arg":"loopMode","is":["inPlace"]}`. Greyed out, not hidden, and not sent |
| `presets` (on the form) | named sets of values |
| `check` (on the form) | name of a check of the component that starts no work, section 3 |

### 2.3 Traps in `04m` to close first

| # | Trap | Proof | Fix |
|---|---|---|---|
| 1 | A nested object counts as text: `{"type":"object"}` with the answer "a" gives the value `"a"` | **[called]** | `read` marks every type it does not know. A component form with such a field is not offered. For a connector: decline with a note |
| 2 | A list of objects becomes a question with no choices, and any answer gives `[]` | **[called]** | as 1 |
| 3 | `0x10` is accepted as 16, and `１２` typed with a Chinese keyboard is refused | **[called]** | `normalize('NFKC')`, then only digits, sign, point and exponent |
| 4 | `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf`, `uniqueItems`, `const` are not looked at | read, `value` | support the first three (about 6 lines). Any other rule keyword: named in the settings page as "checked only by the component" |

The secret rule is also too strict for components: a field whose title is just "Key" or "Pin" counts as a secret **[called]**: `Key` with the name `musicKey` → secret, `Pin` → secret, `Pins`, `Key frames` and `调` → not. For a component the whole form would vanish. Keep the rule, but report "this title reads like a secret, use another word" in the settings page, so that the author sees it. Do not loosen it for connectors.

### 2.4 What it can express, and what not

| Can | Covers today |
|---|---|
| text, long text, number, whole number, switch, one of several, several of several, date, address of a mail or page | all of connector and Kimi forms |
| a work, a stretch of it, one moment in it | reference, source, first and last frame |
| rows: 1 to 12, fixed or free with up / down / remove, one level deep, up to 6 fields each | 7 moves of a set, steps of a sequence, lines of a voice |
| field depends on another one (`when`), presets, folded group | effort, activity, "game" preset |
| "component decides" and "AI decides" as two different empties | "automatic" of today, and a choice that a person cannot judge |

**On purpose not:**
- Formulas, sums, own checks across fields. The only relation is `range` (first before last, `least`, inside the work). Everything else belongs to the check of the component.
- Free JSON, points in space, curves, limb angles. The time curve editor and the redo editor are not rebuilt (`34/map-page.md` 4.5).
- Markup, links, pictures, icons, colours, layout, script. The rule "no component brings panels" (`ruyi-hyperlink-core-modules.md`) stays true: this is a list of words.
- Paths of files. A work is chosen by its reference. A file that is not a work yet must be registered first, as today (`registerMedia`).
- Passwords, keys, card numbers.
- A choice whose list has to be asked for live (installed voices). The voice form needs it, section 8 step 6. Do not add it for the pilot.

HB-06 in the appendix also lists "point in space". I leave it out until a second form needs it.

### 2.5 When a description is accepted

Checked once when it is stored, and again against the live tool list at every connection. All fail closed; one bad form drops only itself, and the settings page says why (the way `04ja` collects `errors` and `warnings`).

- `form` is 1. An unknown `as`, or an unknown `form` number, drops the form: a field that cannot be drawn must not be left out silently.
- `tool` exists in the live list and has role `submit` in the module table. A tool that writes into a project (`motion_editor_import`, `motion_editor_playback`) or costs money (`paid`) is refused.
- Every `arg` exists in `inputSchema`. **Every required argument is on the form**, or belongs to the host (`idempotencyKey`, `expectedSources`, `priority`). Otherwise the form is dropped with "motion_loop also needs …".
- `names` covers exactly the values of the tool. A new value in the tool without words: shown with its raw name, warning for the author.
- At most 12 forms, 24 fields (`FIELDS_MAX` of `04m`), 200 choices, labels 80 letters, other texts 300, 16 KB per form.
- Texts are cut to one plain line and set with `textContent`. They never go into the context of a model, except as described in 4.2.

## 3. Checks of values

1. **While typing:** only what the browser does by itself from the row (`min`, `max`, `step`, `required`, `maxlength`).
2. **On the button:** the page sends `{action:'form', profile, form, values}` to `/api/hyperlink/project` (`13bq`). The server reads the stored description again and runs `04m refusal` over **all** fields. It answers `problems: [{key, need, limit}]`. The words for `need` exist already for connector questions (`value_invalid`, `params.need`).
3. **Work and range:** the server looks up the reference in this project and checks digest, type, `fps`, and that the end lies inside the length. Never trust the length that the page sends.
4. **Check of the component** (only forms with `check`): asked on the button, never on opening, because a stopped component would have to start. For planned kinds this is the entry of today, `hyperlink action=brief`, with the preflight of the engine behind it (`34/PLAN.md` M4). It answers with a number, facts, problems per field, rows with links to works.
5. Whatever the form says, the component checks again when the job arrives. For `motion_loop` a loop that is too short is found only in the running job (`kimodo/motion_edit.py cycle_window`: at least twice the blend, so 6 frames without one). That is why the pilot has `least: 6` and does not offer `blendFrames`.
6. If the description changed while the window was open (another digest), the values stay where name and type still fit, and the form says "the component was updated, please look again".

## 4. From the form to the work

### 4.1 Two ways to hand on, no third

| | For | In the message box |
|---|---|---|
| **By number** | forms with `check` | the number only, as `briefHandoff` does today. The plan has tickets and paths that must not be shown |
| **In words** | forms without `check`, such as the loop | the values, readable, each with its argument name |

The person sees the words, may change them, and sends them. Nothing is sent by the window.

### 4.2 The wish in words

Written by the workbench in the language of the page. From the component come only the title, the labels and the names of choices (short, plain, seen by the person before sending). `about` is not copied: a component must not slip a sentence to the model under the name of the person.

```
请用 motion_loop 处理 HyperLink 动作 rlink:…，做成循环，另存为新版本，不改原来的。
- 哪一段（startFrame、endFrame）：12、72，右端不含
- 位移（loopMode）：由你决定，先看首尾的支撑和速度
- 两端各可挪动（searchFrames）：12
- 把脚固定住（lockFeet）：否
按这些值提交一次。做不到就先告诉我是哪一项。
```

- Every visible field that is not empty is written, also when it equals the default. An empty one is left out, so the component decides.
- `motion_loop` writes an Unreal package unless told otherwise ("give false when nobody asked for it", `plugin.py` 301). The model knows this from the tool. If the trial shows that it forgets, add the switch to the form. No hidden fixed arguments: what is sent must be visible.
- Limit: 2,000 letters. Rows with long text need a check with a number.

**Better than today, and a risk.** Today "让 AI 做成循环" (`hl.loopDraft`) asks the model to analyse, recommend, and wait for a yes. The form saves that round only if the person already knows the answer. Therefore `loopMode` starts as "let the AI decide", and the sentence tells it what to look at first. The quality must be compared, section 7.3.

### 4.3 Did it do what was asked?

For the loop this can be shown without a model: the receipt holds `settings` (`loopMode`, `searchFrames`, `lockFeet`) and `timeline.ranges` / `requestedRanges` with the frames [read, in `fixtures/hyperlink-recorded/engine-answers.json`, two loops]. The test of the pilot compares these with the form. Showing it to the person can come later.

## 5. The 3D player, sound, and how it is drawn

### 5.1 Player

- The form opens **under the work that is open**, not in a new dialog, so the player stays in sight. `source` is filled with this work.
- `range` and the player show the same stretch. The hooks exist: `mountLook` gives `onRange`, `seek(start,end)`, `stage.loopOver`, `stage.clearRange`; `hyperlink-actions.js` `setRange` already mirrors the range of the player into two number fields.
- `moment` = one number and a button "take this moment", from `stage.frame`.
- The form never opens a player itself, and asks nothing of its insides. If there is no 3D (`canDraw()` false, film only, file too large), the number fields do everything. **They are always there**, the player is only the faster way.
- The result is a new work. It is compared A beside B with the source, which exists.
- After 3.4 slice P2 the same is true for any component that delivers `ruyi.motion.view.v1`.

### 5.2 Sound

- `range` and `moment` work on the clock of the work: `frames` or `ms` (`clock` in the module table). A sound shows seconds, the argument gets whole milliseconds. The page shows the last frame as included (`hl.rangeHint`), the argument `endFrame` is not included, so one is added. This and the rounding (first down, end up) are the only arithmetic. They stand in one function with a test.
- The sound card (`hyperlink-cards.js audioPlayer`) has a play position but no stretch. Needed: "from here" and "until here", about 25 lines [guess]. Not in the pilot.
- Motion and sound together: `hyperlink-watch.js` already plays sound layers on the clock of the 3D player (`follow`, through `onClock`). A form with one motion and one sound should use that. The function is private today, move it out when the first such form comes.

### 5.3 Accessibility

- Every control has a real `label`. Groups and rows are `fieldset` with `legend`, fold with `details`.
- A wrong field gets `aria-invalid` and its sentence by `aria-describedby`. After a refused button the focus goes to the first wrong field, and a folded group around it opens. The list of problems has `role="alert"`, a finished check `role="status"`.
- Everything works by keyboard. Rows move with two buttons, not only by dragging. Enter in a long text makes a new line.
- A greyed field says why (`about` plus "only with …"). Never colour alone.
- The mouse wheel must not change a number field that has the focus while somebody scrolls.
- 320 wide without scrolling sideways, light and dark, no movement with `prefers-reduced-motion`. No new colours: `hl-field`, `hl-toggle`, `hl-group` exist.

### 5.4 Two languages

- Component texts are pairs. One missing: the other one is shown, with its `lang` attribute so that a screen reader speaks it correctly, and the settings page tells the author.
- Texts of a connector come in one language and are shown as sent.
- Words of the workbench (units, problems, buttons, the sentences of the wish) are in our language files. At most 40 new keys [guess].
- Changing the language while the form is open redraws it and keeps the values (`i18n:change`).

### 5.5 Drawing

New page file `form-fields.js`, about 300 lines [guess], no function above 300. Input: rows and values. Output: `{node, read(), show(problems), focus()}`. It knows no component, no HyperLink and no route; `work`, `range` and `moment` are handed in by whoever opens it. Then the question window can use it too.

## 6. With protection on, and with encryption

| Case | What happens today [read] | What the form should do |
|---|---|---|
| Wish in the message box | goes through the gateway like every message | nothing new |
| A private word in the wish, for a component | the model sees a code word. If it puts that into the call, the call is refused: no adapter for MCP (`03a` `prepareExecution`) | ask `PrivacyGateway.recognize` (used by `04` for connectors) for typed text **before** writing the wish. Name the field and the kind: "the component will not receive this word". Offer to change it. No "send anyway", because there is no way that works |
| Check of the component, asked by the page | the page has no such direct call today | with protection on: only if the component states `sendsOut: false`. Otherwise recognised words need the second yes of `04m fill`, for exactly these words |
| Numbers, choices, references | not private | pass |
| Bundled component that keeps words (`storesText`), protection or encryption on | not offered at all (`04 componentWithheld`) | no form |
| Encrypted work data | history closed (`04k inspect`: `protected`) | no form |
| What was typed | connector answers are in no file (tested, `connector-questions.test.js` 289) | component forms: only in the memory of the open window. No `localStorage`, no log, no audit text |

Recognising words is a help, not a wall. Say so in the text for authors.
`hyperlink` references are 32 hex letters. I did not check whether the gateway ever takes one for a key. The drafts of today have the same question.

## 7. The pilot

### 7.1 Which tool

| Tool | For | Against |
|---|---|---|
| **`motion_loop`** | Works on every take, by hand or generated. No graphics card, no model, no plan. In every engine since 2.0.0 (git tags). A button for it exists, so old and new can be compared. Needs work, range, choice, number, switch: one of each. The receipt shows what was used | No rows, no check |
| `set` (brief) | Rows, presets, check, links to works. 459 page lines to replace | Needs engine 2.4 with the planner for sets (E4), models installed, and nobody knows if it is used. Too much at once for a first test |
| `motion_fit` | Useful for cars | `kits` are nested objects, needs new types |
| `motion_listen` | Sound | Source is a `.wav` in the inbox of the engine, not a work |
| `kimodo_review` | Many use films | The player shows a take without a film. Little gain |
| `kimodo_generate` | Main tool for sentences | "Say what you want" is better than any form |

155 says "pilot with the set form". I propose the loop first and the set second, because the loop tests drawing, range, wish and protection without waiting for the planner. If the loop fails, the set need not be started.

### 7.2 What is built

- Engine (2.5 or a 2.4.x): the JSON of 2.2 in its page description. No Python logic.
- Workbench: reading and accepting forms, the route action, `form-fields.js`, and the button. `hyperlink-actions.js` line 357 shows "Make a loop…" when a form for `motion_loop` is stored, otherwise the button of today with its sentence. It stays hidden for a take with reverted time (as now), for one performer of a scene, and for takes that are not 30 fps (`searchFrames` needs 30 fps).
- Way back: without a description everything is as in 3.4. Switch in `01c` to ignore descriptions.

### 7.3 It passes when

1. **Values arrive exactly.** Fake provider: 200 random fillings, the wish names every value, and a script that follows the wish gives arguments that `04m` accepts. Real model: 10 fillings, both languages, 10 of 10 calls have exactly the values of the form. One wrong value = look for the cause, do not average.
2. **Not worse than today.** Three takes, old button and form, 5 runs each with the same model. Compare the closure numbers of the receipt, before and after, and how often the job fails. The form must not be worse on any of the three.
3. **Not more steps.** From the open take to the sent message: at most the clicks of today plus one for each field that the person changes. Messages until the loop exists: not more.
4. Browser test: 320 wide, dark, keyboard only, both languages, language changed while open, no 3D, opened from the steward's column and from the workbench with the same text as result.
5. Component off, updated while open, broken description, hostile description (script in a label, 10,000 fields, label of 1 MB): the window works, the settings page names the fault, nothing hangs.
6. Protection on: a made-up name in a text field of the fake component is named before the wish, and is in no request to the component.
7. Engines 2.1.1, 2.2, 2.3 without a description: page and tool list are the same as before.
8. The maintainer uses it on own takes and says keep or drop. **Drop is an allowed result.** Then keep step 2 of section 8, and the big motion forms stay "say what you want" plus the player.

Condition 1 with a real model and condition 2 cost money for a model. Ask first.

## 8. Slices

Each can be released alone. Moving code and changing it are two commits. Lines are guesses.

| # | Slice | Backend | Page | Tests | Waits for |
|---|---|---:|---:|---:|---|
| 1 | **Close the traps in `04m`** (2.3) | +25 | 0 | +90 | nothing. Could go into 3.3.x, connectors profit at once |
| 2 | **`form-fields.js`, used by the question window** for connectors and Kimi: number, date, list with search, switch instead of the text box. The answer keeps its shape (`otherText`, `selectedOptionIds`), so `13d`, steward and bots do not change | +35 | +330 | +200 | 1 |
| 3 | **Text for authors and the schema**, both languages, with samples: good ones, and one per refusal. Apache-2.0, in both repositories | 0 | 0 | +60 | the user, question 1 |
| 4 | **Descriptions are read, accepted, stored**, answered by `modules`, checked by `action:'form'`. First user is `dev-harness/lib/fake-voice-component.js` | +130 | +20 | +260 | 3, and P3 of 3.4 |
| 5 | **Pilot loop** | 0 | +130 | +200 | 2, 4, engine with the description |
| – | *Decision by 7.3* | | | | |
| 6 | Second user: voice (lines as rows, voice as a list that is asked for, speed) or the set form with a check. If this needs a third new kind of field, the schema is wrong: stop and rethink | +30 | +150 | +200 | 5 passed. Set: engine E4 |
| 7 | Settings of a component, section 9 | +60 | +60 | +150 | a component that really needs it |

- Slices 1 to 5: about +190 backend, +480 page. Without P3 of 3.4 slice 4 grows by about 200 backend lines, which breaks the limit of section 0. **So P3 must be done first; it is the first thing 3.4 would push out** (`34/PLAN.md` 1.2).
- Only after engines without a description are no longer supported can the old forms go: about 3,436 page lines (`34/map-page.md` 7), minus what slices 5 and 6 added.

Details for slice 2, because it touches live windows:
- `normalizeUserQuestions` drops fields it does not know. Add one cleaned key for the rows of `04m`. For connectors it must sit beside `from.says`, because the plain text of a question also reaches the steward, its model and the bots (comment in `04 registerUserQuestion`).
- Keep 3 per window for now. All fields in one window is a separate change of the contract in `13d` (`rows.length > 3`).
- `createInteractionPromptsDomain` is at 632 lines in `function-size-caps.json` and may only shrink. The drawer replaces lines there.
- The right column of the steward and the small window go on pointing to the full window (`questionNeedsCard`). F16 of the appendix (four places that answer) stays its own work.

## 9. Settings of a component (design only, not for the pilot)

There is no real need today. What the recognisers can set (`RUYI_ASR_DEVICE`, `RUYI_ASR_DTYPE`, `RUYI_ASR_IDLE_UNLOAD_SEC`, `RUYI_ASR_STREAM_THREADS` and so on) stands in their registration and is written by their installer.

If it comes: the same schema with `"for": "settings"` instead of `tool`. Here the rules must stand in the description itself, because no tool has them.
- Only switch, number, one of several. No text, no path: today no HTTP request can influence how a component is started (comment above `sanitizeToolboxComponent`), and text would open that door.
- Kept in `config.toolbox.settings[id]`. **An older workbench drops this key** when it cleans the settings (`01-config.js` 1220). The component then uses its defaults; write it into the release notes.
- Given to the component as one fixed environment variable with JSON, at its next start. Never as an argument.
- Saved by the normal path (`06k applyConfigPatch`), the same as every setting. The steward may not change `toolbox` at all today (`06i` `STEWARD_CONFIG_TIER_FORBIDDEN_NOTE`). Leave it so: only the person fills in this form.

## 10. Registers and locks that change

- New page file: list in `ruyi-workbench/tools/build-overlay.js`, `overlay-payload-lock.static`, `facts.json`. CSS: fingerprint in `dev-harness/read-frontend-css.js`.
- `unit/hyperlink-core-boundary.test.js`: no core file may say "motion", "loop of feet", `.npz`. All such words stay in the description.
- `unit/hyperlink-modules-panel.test.js`: the new file must be reachable from the opener.
- `13bq`: the list of actions, and `form` in `looking` only if a limited thread may fill in forms. Proposal: no, it may only look.
- If a new `src` file is made: `manifest.json`, dependency graph, contracts. I would put the reader of forms into a new `04n-component-form.js` and leave `04m` with questions and values. `04n` uses `04m` and `04ja`; `04k` hands it on.
- `LICENSING.md` of the engine: name the schema as Apache-2.0.

## 11. Risks

| Risk | Answer |
|---|---|
| A general form is clumsier than a made one | Condition 3 and 8 of 7.3. "Drop" is allowed |
| The schema grows with every wish | A new kind of field needs two real forms that use it |
| The model copies a value wrongly | Argument names stand beside the values; condition 1; the receipt shows it |
| The form skips the analysis and loops get worse | "Let the AI decide" is the start value; condition 2 |
| Slice 2 breaks a window that works | The shape of the answer does not change; `connector-questions` tests and browser test stay as they are and must pass unchanged |
| Backend lines | Limit 220, slices 6 and 7 only if there is room |

## 12. For the user to decide

1. Loop as the first pilot instead of the set form? Proposal: yes.
2. Slice 1 and 2 without waiting for the rest? They help connector and Kimi questions, not motion. Proposal: yes, 1 already in 3.3.x.
3. Licence of the schema and the samples: Apache-2.0? Same question as number 4 in `34/PLAN.md` section 8.
4. Money for the real-model comparison: about 10 + 30 short runs [guess].

## 13. Not checked

- No page was opened. That the question window is clumsy for numbers is read from `renderAskModal`, which only has a text box and choices.
- P3 of 3.4 (reading and storing `ruyi://page/v1`) does not exist yet. Its size and shape are from the plan.
- Whether 30 fps, type name and "one performer of a scene" can all be told from a library row on the server. The page has `castOf` and `revertedTime`.
- How often anyone uses the loop button, or any motion form. No data.
- That Claude Code and Kimi Code threads act on the wish as well as a provider thread does. The buttons of today send the same kind of sentence.
- `inputSchema` of the engine was read in the source, not from a live list. `--short` may hide or shorten arguments; a client called `ruyi` gets the full list (`34/map-engine.md` 1.1).
- All line counts of new code.
