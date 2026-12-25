# What does it cost to change the look and the structure?

Read: `<工作台仓库>` (3.3 line, d18541db5). Nothing was changed there. 25 December 2026.

- **[measured]**: counted by a script in `cost-tools/`, or seen in a run on a scratch copy.
- **[read]**: seen in the code. **[guess]**: my estimate, no other basis than the sizes and the history in section 7.
- Short names: page = `ruyi-workbench/app/public`. "Tests" = the files in `dev-harness`.

## 0. The answer

1. **The frame is cheap to change, much cheaper than its size suggests.** The page has about 67,000 lines of script and 9,500 lines of style, but left column, head line, right column and input box hang on ids, not on places. I made three changes of the first idea in a scratch copy: the model, permission and engine line down to the input box, the right column from seven tabs to two, the four entries at the lower left behind "more". **Of 137 tests that read the page without a browser, 0, 3 and 0 went red.** In the browser tests that know these parts best, 2 to 4 checks of about 50 to 70 each went red, nearly all of them sentences that describe today's design.
2. **A style sheet of 13 lines, no script and no markup, already takes a good third away.** Same program, same thread, 1440 x 900, light: things to click 36 -> 25, framed boxes 20 -> 12, characters of text 329 -> 200, and the talk starts 49 pixels higher. Pictures: `cost-tools/css-only-simple-classic-before.png` and `-after.png`. It is a proof of cost, not a proposal for the design.
3. **There is no dead weight to throw out.** The sweep of 3.3 removed it. What is left are about 60 lines of remains (section 4). What feels bloated is alive and on the screen.
4. **Colour and type can be changed in one place, space cannot.** Colours: 3 fixed colour values outside the theme files. Type: five sizes, nearly all through variables. Space: of 2,111 declarations of distance only 630 use the scale, 1,169 have raw pixels. "More air" is therefore the most laborious part of a new look.
5. **What must wait for the planned work on the conversation is small**: the inside of the tool card, the plan card, the cards of helpers, folding of steps. **The outside of a message (picture, name, badges, frame, token line) does not have to wait**: it is one function for live and stored already. Only the row of buttons is drawn for stored messages alone until 画10.
6. **A switch between old and new look for a time is possible and cheap for the look, passable for the structure, and wrong as a second page.** Section 6.

## 1. Who draws what

Lines [measured], whole files.

| Part of the screen | Drawn by | Script | Style | Markup | How tangled |
|---|---|---:|---:|---:|---|
| Frame, top line, change of view | `app-frame.js`, `shell-mode.js`, `layout.css`; shield and stop key in `steward-settings.js` | 594 | 666 | 90 | **loose**. Column widths are three variables (`--rail-w`, `--right-w`, `--rail-board-w`) |
| Left column | `steward-board.js`, `rail-search.js`, `rail-pocket.js`, `session-search-state.js`, `steward-board.css` | 3,193 | 827 | 42 | **tangled**: `steward-board.js` draws the list, the pill "waits for you" in the top line, the numbers of the board, and the rest of the threads in the steward's right column |
| Head of the thread | `thread-head.js`, `steward-chips.js` | 1,610 | in `chat-shell.css`, `steward-drawer.css` | 64 | **loose**. The three chips are one factory that is told into which element to draw. Its menu can already open upwards (`.is-flip-up`) |
| Tabs "talk / crew" | `workbench.js` | in crew | in crew | 7 | loose |
| Three bars (task, permit, steps) | `session-experience.js` 357 to 560 | about 200 | about 65 | 83 | loose. **No test looks at the task bar or the permit bar on the page** |
| Conversation | `chat-stream-runtime.js`, `chat-static-renderer.js`, `chat-render-primitives.js`, `session-experience.js`, `tool-runtime.js` and three small ones | 8,215 | 1,162 | 17 | **the most tangled**, four ways to draw one turn. This is what 3.5 rebuilds |
| Input box | `app.js` (wiring), `composer-voice.js`, `composer-drafts.js`, `attachment-tray.js` | 2,381 with the two of the steward | 223 | 33 | **three input boxes** (workbench, steward, steward's column), shared for growing, voice, attachments, drafts |
| Crew canvas | `workbench.js` | 1,114 | 427 | 13 | independent |
| Right column of the workbench | tabs in `navigation-controls.js`; pages in `file-browser.js`, `artifact-changes.js`, `skills-memory.js`, `agent-workflows.js`, `operations-observability.js`, `usage-dashboard.js` | 4,530 | 1,059 | 172 | **pages independent**, the row of tabs is about 60 lines |
| Steward: talk, right column | `steward-conversation.js`, `steward-drawer.js`, `steward-shell.js` and four small ones | 7,202 | 2,119 | 330 | tangled with the left column, loose from the workbench |
| Settings | `provider-settings.js`, `steward-settings.js`, `settings-catalog.js` and seven more | 8,594 | 1,317 | 1,192 | **a big block of its own**. 343 of the 602 ids of the page, 2,319 of 3,348 elements |
| First start, help | `onboarding-wizard.js`, `help-*.js` | 1,886 | 268 | 0 | independent |
| Floating things (questions, quiet card, background) | `prompt-queue.js`, `interaction-prompts.js`, `quiet-card.js`, `background-tray.js` | 2,651 | 562 | 5 | rather loose |
| Windows for motion works | `hyperlink-*.js`, `motion-stage*.js` | 13,131 | 549 | 0 | independent, own windows |

Of the 602 ids in `index.html`, 431 are used by one script, 47 by two, 32 by three or more, 92 by none [measured]. That is why moving is cheap. The exceptions are `promptInput` (16 files) and `messages` (up to 14).

## 2. The same thing in several places

| Thing | Where it stands today | One piece of code or several |
|---|---|---|
| A turn of the conversation | live, stored, snapshot, reading copy in the steward's column | **two drawings** (3.5 makes one) |
| "Waits for you" | pill in the top line, group in the list, state on the row, state in the head, question in the steward's column, floating queue, quiet card | one rule for the state, **about seven places that show it** |
| Model or service | chips "model" and "engine" in the head; badge and name on each answer; service again in the token line; steward's column; board | one factory for the chips, three hosts; the message has its own |
| Permission | shield in the top line, chip in the head, chip in the steward's column, settings | shield and chip are two scripts |
| Memory | right column, window "memory", settings of the steward, line in the steward's column | **three scripts** (`skills-memory.js` draws two of them) |
| Skills | window at the input box, page in the settings | two scripts |
| Usage | right column, strip under the crew canvas, entry at the lower left | two scripts |
| Works and changes | right column of the workbench, column of the steward | one, used twice. Good |
| Input box | three | shared parts, three wirings |

Removing a place costs little, because the rule behind it stays. Merging two scripts into one costs the middle amount.

## 3. What holds the page

1,461 test files. Files that know the page [measured]: 136 to 140 drive a browser, 99 are static, about 135 unit tests read page files.

| What is held | How much | What it means |
|---|---|---|
| The fingerprint of all styles | 1 value, 2 tests (`frontend-domains` D51, `live-full-text` F3) | **every** change of a style turns both red. New value and a note each time. 97 commits have touched that file since 1 October. Two branches that both change styles always collide there |
| Pictures | 4 (steward and workbench, dark and light) | every visible change needs new pictures, looked at by a person |
| Checks on the wording of styles, markup or page script | several hundred in 30 static files (my simple count: 580); most in `steward-conversation.static` | the real brake for a new look. Six of these files are the look of July (`ui-v3-*`, `ui-v4-glass`: 899 lines, about 320 checks), with things like "watermark is 7 %" or "the card rises 2 pixels" |
| Ids | 306 of 602 named in tests; `railList` in 57 files, `promptInput` 44, `messages` 38 | keep the ids, move the elements |
| Class names | about 990 named; `steward-board-thread` in 41 to 46 files | do not rename. Nobody sees a class name |
| Sizes | 38 browser files compare a size with a number, 8 of them exactly (46, 268, 900, 56 pixels) | a change of the widths costs one hour, not one week |
| Words | 107 browser files contain Chinese text; about 500 of the 7,660 texts of the program stand word for word in browser tests | see the trial below |
| Limits for long functions | 35 functions of the page over 300 lines are listed and may only shrink | new parts go into new files. `createStewardBoard` 1,504, `createProviderSettingsDomain` 2,409 cannot take more |
| Lists of files | `build-overlay.js`, `read-frontend-css.js`, `index.html` | three entries for a new style sheet |

**One gap matters for ordinary people: 58 of the tests that run the program set the page to "expert", about 8 choose the simple page, which is what a new user gets.** [measured by the setting they start with] A new look should be tested as it is delivered.

### Trials in a scratch copy [measured]

137 quick tests that read the page (static and unit), all green before. Each change done the shortest way.

| Change | Red | Which |
|---|---:|---|
| Other colours, corners, no blur (variables only) | 3 | the fingerprint twice, "three steps of blur" |
| A new style sheet behind an attribute, not registered | 2 | the two lists of files |
| Model, permission, engine, context meter down to the input box | **0** | - |
| Right column: heading gone, seven tabs -> two | 3 | "memory is a tab of its own"; the two tests of the texts (one asks to delete those nobody uses any more) |
| Lower left and board button behind "more" | **0** | - |
| Two groups of the settings exchanged | 1 | "the order of the pages is ..." |
| Twenty texts exchanged in both languages | 7, then 1 | six only compare the copy of the texts in `docs/i18n` (a new text goes into four files, not two); the seventh (`i18n.static`) holds single English words such as "Artifacts" for `tool.artifacts`; it stops at the first, so there may be more. Browser tests were not run with other words |
| The class of the row in the left list renamed | 4 | fingerprint twice, `steward-board`, `ui-v4-glass`. More than 40 browser files would follow; not run |

Browser tests on a copy with the three structural changes together, one after the other:

| Test | Passed | Red | What turned red |
|---|---:|---:|---|
| `workbench-thread-head` | 52 | 4 | "the head has two rows" (four times) |
| `one-workbench-frame` | 67 | 3 | "not one word in the narrow left column" (my "more" has no narrow form): **a real fault of my change, rightly found** |
| `simple-mode` | 49 | 2 | which tabs the simple page hides |
| `rail-pocket` | 58 | 4 | the four entries can be reached at once; row of tabs; "usage" at the lower left leads to its tab |
| `walkthrough-round1` | 48 | 2 | the board button is folded away |
| `provider-model-switch` | 13 | 0 | choice of the model works in its new place |

The five files with something red were run again on the untouched copy: four were green. `walkthrough-round1` had one other red check there (E4, menu in the left list), which was green in the trial, so it is unsteady on a busy computer.

So: **a move turns red only what says "this must stand here"**. Expect for each move 0 to 5 quick tests and, in 3 to 10 browser files, 2 to 6 checks each [guess from these six files]. That is an afternoon of rewriting, not an obstacle.

Browser files that know a part (how many to look through):

| Part | Files, all kinds | of these browser |
|---|---:|---:|
| Chips model, permission, engine | 45 | 22 |
| Context meter | 9 | 6 |
| Tabs of the right column | 31 | 19 |
| Entries at the lower left | 15 | 4 |
| Board button and numbers | 9 | 5 |
| Tabs "talk / crew" | 8 | 5 |
| Row in the left list | 62 | 56 |
| Pill in the top line | 4 | 2 |
| Floating queue of questions | 7 | 5 |
| Buttons in the input box | 9 | 4 |
| Settings pages | 44 | 27 |
| Steward's right column | 74 | 35 |
| Task bar, permit bar | **0** | 0 |

## 4. Dead or nearly unused

- Five rules for tabs that no longer exist (`powershell`, `desktop`, `mcp`, `debug`, `storage`) and one for a separator, in `themes/ui-modes.css` [measured]. Two empty lists and the code around them (`DEV_TABS`, `TOOLOUT_TABS`) in `navigation-controls.js`. A hidden output box `#toolOutput` that is never shown. `settings-expert-only` on seven sections, which no rule reads. An empty sheet `views/chat.css` for old addresses. **Together about 60 lines.**
- Text keys: a test proves that each of the 7,660 has a user. 137 looked unused to my simple search; they are put together while the program runs.
- Styles: no class without a user found. 94 looked unused to a simple search; all are states put together while it runs.
- Alive, but probably rarely used (use was **not** measured, no such numbers exist): the board density of the left column, the third width "full screen" of the right column, the crew canvas, the permit bar with its trial run, the raw activity list with a filter for event names such as `turn_start`.
- **Settings: 18 pages, 185 fields and buttons in the markup, 72 more from the catalogue, 35 of those on one page "Advanced".** Nothing there is dead; each was asked for once. The way out is showing few, not deleting.
- "Simple / expert" changes little today: +1 pixel of type, two tabs hidden, other words on tool cards. It does not make the page simple.

## 5. What can be done: cheap, middle, deep

All sizes are **guesses**, made from section 1 and checked against section 7. "Tests" = lines changed there. Page lines are added / removed.

### Cheap and visible

| # | Change | Page | Tests | Files | Shared with planned work |
|---|---|---:|---:|---:|---|
| C1 | Fewer frames and shadows: about 295 full frames, 156 single lines and 150 shadows go through a few variables | +200 / -300 | 60 | 10 styles | none; one branch at a time because of the fingerprint |
| C2 | One quiet line at the input box: model, permission in words, context only when it gets tight. Second row of the head goes | +180 / -120 | 150 | `index.html`, `thread-head.js`, `steward-chips.js`, 2 styles, about 8 tests | after 快5 (typing), which works on the same three boxes |
| C3 | Right column closed until there is something; heading and explanations gone; two groups instead of seven tabs, the pages stay as they are | +160 / -90 | 180 | `index.html`, `navigation-controls.js`, `tool-pane.css`, about 12 tests | 3.4 P1 (list of findings) uses a page, not the tabs |
| C4 | Lower left: four entries behind one "more", with a narrow form; board button in there too | +70 / -40 | 80 | `index.html`, `rail-pocket.js`, `layout.css`, about 6 tests | none |
| C5 | Tabs "talk / crew" only when there is a crew; task, permit and step bar become one line | +90 / -80 | 120, mostly new, today there are none | `workbench.js`, `session-experience.js` | 快6 changes `session-experience.js` |
| C6 | Outside of a message: name, badges, frame, token line; the row of buttons with 画10 | +60 / -60, styles +120 / -120 | 60 | `chat-render-primitives.js` (`messageShell`, `usageLine`), `chat-shell.css` | **now or with 画10**, never twice, because both drawings use these functions |
| C7 | "Waits for you" only once besides the list | +40 / -120 | 80 | `steward-board.js`, `prompt-queue.js`, `quiet-card.js` | needs a decision which one stays |
| C8 | Shorter texts, both languages | 0, about 100 texts | see trial | 2 | none |

C1 to C8 together: about **+920 / -930 lines of the page and 700 to 800 of tests**. The page does not grow. This is the whole first idea of the brief.

### Middle

| # | Change | Page | Tests | Remark |
|---|---|---:|---:|---|
| M1 | One menu for model, engine, strength of thinking, size of the context | +350 / -450 | 300 | the strength already hangs at the end of the model menu (`appendEffortControl`), the engine is a second menu of the same factory. Watch: the strength is saved with the **service**, so it changes every thread that uses it, while the model above it changes only **this** thread (`setProviderReasoningEffort`, `setClaudeThinkingEffort`). One menu has to say so, or the strength moves to the thread, which also needs a change in the backend |
| M2 | Space on one scale: 1,169 raw values to the six steps | about 900 lines changed in 27 styles | 100 | dull, can be cut by area. Do it with the area that is being redrawn, not as one job |
| M3 | Settings: one short page for everybody, the rest by search; 18 pages -> about 7 | +500 / -400 | 400 | **after T3 of 3.4**, which moves the hand-written forms into the catalogue (-300 to -450). Otherwise the same forms are touched twice. Use the fields of 单2 (`form-fields.js`) |
| M4 | "Results": files, works, changes as one list | +400 / -300 | 300 | after C3. `artifact-changes.js` is already one code for two places |
| M5 | One surface for memory, one for skills, one for usage | +200 / -450 | 250 | after C3 and M3 |
| M6 | Retire the switch "simple / expert" | +40 / -160 | 58 files lose a word | about 14 places in the script. Only when the new page is simple by itself |
| M7 | Clean the six files with the look of July | 0 | -500 to -700 | **first of all**. Keep what protects people (contrast, less movement, size of targets, narrow windows), drop the taste |

### Deep

| # | Change | Size | Advice |
|---|---|---|---|
| D1 | One drawing of the conversation | 画3 to 画8 in the plan of 3.5: page about +640 with 340 copied, tests +1,000 | already planned. Do not plan it again |
| D2 | Take `steward-board.js` (2,425) and `steward-drawer.js` (2,438) apart: list, row, numbers, right column | moves 3,000 lines, +200 | only when a new row for threads is wanted in all places. 62 and 74 test files know them |
| D3 | One view instead of steward and workbench | touches about 10,000 lines of script, 270 classes, more than 90 test files | no evidence in the code that asks for it. Most of the gain comes from showing less in both |
| D4 | A framework or a build step | everything | no. Against a rule of the project, and nothing here needs it |

## 6. Old and new look side by side

| Way | What it costs | Advice |
|---|---|---|
| **A. Attribute and one more sheet** (`data-look="next"`, `css/looks/next.css`) | 4 entries (page, two lists, fingerprint), about 10 lines in the script that runs before the first paint (the same pattern as theme and "simple"), 4 more pictures. While it lives, each change of style is looked at twice. The extra sheet has to outweigh 3,900 rules: in my trial two of the hidden things came back because an older rule was stronger | **good for choosing between looks.** The three proposals for the look can run in the real program this way, within days, without touching a line of the old page |
| **B. The same, plus moving 5 to 8 elements at the start** (chips, context meter, lower left, tabs) | about 150 lines in a new `js/look.js`; ids stay, so all other scripts go on working. Some 15 browser files run in both looks | **good for the structure**, for one release at most |
| **C. A second page** (`index-next.html`, second `app.js`) | 2,235 lines of markup and 1,273 of wiring twice; every change of the next months twice; 1,461 tests know only one | no |

Rules if A or B is used: the end is fixed on the first day (one release), the new look is the standard from the first public build, the old one is a line in the gear menu, and the sheet is melted into the real sheets when the old one goes. That melting is work: about 400 to 800 lines [guess]. **Without the end date this becomes a third mode beside "simple / expert" and two views**, and that is how the page became what it is.

## 7. What earlier changes of this kind really cost [measured]

| Change | Page: script | Style | Markup | Tests |
|---|---:|---:|---:|---:|
| 11 September: new frame and top line (`69a505b12`) | +224 / -83 | +298 / -172 | +126 / -75 | 13 files, +181 / -63 |
| left list for both views (`87a0d2f95`) | +625 / -213 | +201 / -136 | +37 / -38 | 15 files, +361 / -208 |
| head of the thread (`6233939b3`) | +571 / -466 | +88 / -9 | +61 / -45 | 20 files, +816 / -511 |
| steward's column (`967e51e87`) | +282 / -102 | +50 / -7 | +56 / -23 | 8 files, +291 / -107 |
| entries at the lower left (`6109aa11e`) | +320 / -5 | +34 / -1 | +38 / -1 | in the next commits |
| type and capsule (`1506a0538`) | +1 / -1 | +130 / -49 | +7 / -4 | 1 file |
| settings window (`4befe5ed0`) | +92 / -0 | +259 / -23 | +67 / -35 | 2 files |

The whole frame of September was built on 11 and 12 September. **In the three days from 12 to 14 September followed 19 commits that repair something on the page.** So plan as much time for walking through and repairing as for building. Tests cost as many lines as the script, or a little more.

## 8. What fits with 3.4 and 3.5, so that nothing is done twice

| Planned | Meets | So |
|---|---|---|
| 快0 (measuring program) | "smooth under the hand" | add three numbers there: jumps of the layout, time from click to first answer, frames while text grows. One program, not two |
| 快5 (typing, three input boxes) | C2 | 快5 first, C2 right after, same branch owner |
| 快6 (going back to a thread: title and mark at once, then the content) | C2, C5, left row | agree on the new head first: 快6 draws title and mark at once in the **new** head |
| 画1, 画2, 画10 (repairs) | C6 | C6 before or after, in one branch at a time. 画10 draws the finished row with the same `messageShell`, so the new outside comes for free |
| 画0 (compares live with stored) | every new look | no conflict: it compares the two drawings with each other, not with yesterday |
| 画5 (tool card), 画7 (plan, helpers, notes, errors) | inner look of the cards | **the designers finish the form of these cards before 画5 starts; the new form is built inside 画5 and 画7.** Restyling them earlier with more than colours is thrown away |
| 画9 (steward sees the process) | steward's column | after the new form of the cards |
| 单2 (fields for number, date, list, switch) | M3, question window | settings use these fields |
| 3.4 T3 (settings forms into the catalogue) | M3 | T3 first. If T3 is moved back, move M3 back too |
| 3.4 P1 (list of findings), P2 (3D for all) | C3, M4 | P1 draws into a page of the right column; the two groups do not disturb it |

**Order I would take**

1. M7, then way A of section 6. The proposals for the look are seen in the real program.
2. C1, C3, C4, C8 (no contact with the planned work). Can go out with 3.4.x.
3. 快5 -> C2; 画10 with C6; 快6 with C5; C7.
4. 3.5.0: 画5 to 画8 with the new form of the cards; M1.
5. After 3.4 T3: M3. Then M4, M5, M6. Space (M2) goes along with each area.

At most two branches at a time may touch styles, and one person renews the fingerprint after joining.

## 9. What would break if the frame is changed

- **Left list**: 57 test files find a thread through `#railList`. Keep that id and `data-` marks, then the row may look as it likes. The narrow form (56 pixels, not one word) is easily forgotten; the test finds it.
- **Head**: `thread-head.js` paints into ten ids. If one is gone it is mostly skipped without a word [read], so a missing element shows no error; only a look at the page does.
- **Right column**: `switchTab` and about eight callers name the tabs. Links such as "show usage" from the lower left need a target when the tab is gone. Width, full screen, closed or open are remembered on the computer (`wcw.toolsCollapsed`, `wcw.rightWidth`): **someone who has the column open keeps it open after the update**. In the desktop program a new user already starts with the column closed (`restoreToolsCollapsed`) [read]; what is missing is that it opens by itself when there is a result, and that its first page then shows it. No browser test looks at this state.
- **Input box**: `promptInput` is known to 16 scripts. New things around it are harmless, a new box is not.
- **Settings**: 27 browser files click through pages by name (`data-stab`). Exchange of groups is harmless, joining pages is not.
- **Both views**: the left list is one and the same for both. What is tidied there is tidied in both.

## 10. Not checked

- How often people use what. There are no numbers, so "rarely used" is an opinion.
- The three slowest static tests and one unit test (`scheduled-playbooks-r5`, `-r6`, `steward-tools`, `agent-worktree-git-file`) did not finish within three minutes on the busy computer, also on the untouched copy, and are left out. Ten more slow ones were left out of the trials. Unit tests that start a server were not run.
- Only a few of the 136 to 140 browser files were run. The number of red files for the others is taken from which parts they name.
- The trial changes were made by the shortest way. Whether they are good is not said here.
- In the trial with only styles, the steward's right column showed a brown box "service was restarted, checking again" three times over, although nothing had been restarted (`css-only-simple-steward-before.png`). Seen once, on a busy computer; somebody should look at it.
- Dark theme, English, 125 and 150 % scaling, screen reader: no trial.
- The branches of 3.3 that are still being joined; sizes will move a little.

Tools: `docs/mockups/3.5/cost-tools/` (`measure.js`, `surfaces.js`, `brief.js`, `mutate.js`, `run-page-tests.js`, `browser-loop.sh`, `css-only.js`; results `out.json`, `surfaces.json`, `css-only.json`).
