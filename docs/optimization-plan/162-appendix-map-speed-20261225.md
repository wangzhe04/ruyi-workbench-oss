# 3.5: speed as the person feels it

Read: `<工作台仓库>`, branch `int/3.3`, commit `621c46557` (12-24). Nothing in a repository was changed. No test, browser, server or solver was run. I ran two small counting scripts (import graph of the page, size of files) and one snippet with made-up JSON (marked "snippet").
`src` = `ruyi-workbench/app/src`, `js` = `ruyi-workbench/app/public/js`, `dh` = `dev-harness`.
**[read]** = seen in the code. **[recorded]** = a number somebody measured earlier, with its place. **[guess]** = my estimate, or knowledge about Node/Chromium that I did not check here. Line numbers are of this commit; 3.3 and 3.4 will move them, so go by function name.

## 0. Read this first

1. **None of the six moments has a complete measurement today.** There are good pieces (server up, page up with one tiny chat, message to request). Nobody measures "icon clicked to list usable", a long chat in the real window, a key press, or a working day. Slice M comes first; without it no other slice can show that it helped.
2. **Start: the page asks one thing after the other, and the first thing is the slowest.** `bootData` waits for `/api/status`, then the list, then the last chat (`public/app.js:1260-1277`). After `listen`, `/api/status` waits until `claude --version` and `kimi --version` have answered (`readConfig`, `01:2224`), recorded at 0.8 to 4.7 s. The list and the chat do not need that answer.
3. **Start: before the server listens it waits for a PowerShell** that only finds out when our own process began (`13:2175`, `01g:78`, limit 5 s). Nothing before `listen` uses the answer.
4. **Long chat: the page draws at most 120 messages but always fetches and reads all of them** (`js/session-experience.js:364`, limits in `js/state.js:42-44`). The same happens at every switch, also when going back to the chat left a second ago.
5. **First word: every turn on a provider builds a second complete request that is never sent**, only for a log line (`layout_shadow`, `09:3750-3757`; for chats up to 256,000 tokens). The switch is on by default (`toolEconomicsShadowV1`, `01:324`). The cost grows with the chat.
6. **First word: turns about code may wait up to about 2 s for a picture of the folder** that is needed only before the first tool, not before the first request (`09:2744`; limit `02:5772`).
7. **Memory: recorded for one hour, not for a day.** Desktop with everything: 745 MiB, then 819 MiB after 60 minutes. I found no table in the server that can grow without end and matters. On the page one thing does grow: a chat that stays open is never trimmed.
8. All of this can be done without touching what the model is told. The saving in items 5 and 6 must be shown with byte-identical requests.

## 1. Which measurements exist

| Moment | Measurement | What it covers | What it misses |
|---|---|---|---|
| Start | `dh/perf.e2e.js` (limit 7,500 ms) | process start to `/health`, one session | window, page, many sessions. [recorded] 4,229 ms on a quiet computer, 5,506 to 6,282 ms with four lanes (archive `32-handoff-next-cuts.md:218`), older version |
| Start | `dh/boot-listen-budget.e2e.js` (2,500 ms; status 15,000 ms) | `/health` and the first `/api/status` | as above |
| Start | `dh/ec-d-performance.e2e.js` (1,500 ms) | page opened until usable, **server already running**, 3 runs | the fixture has one chat of about 30 messages |
| Start | first `/api/status` | [recorded] middle 2.1 to 2.2 s, worst 3.3 s (151, line 59) | taken on a loaded computer |
| Long chat | `dh/perf.e2e.js` (2,000 ms) | server answer for 400 messages | the page |
| Long chat | `dh/long-context.browser.e2e.js` | 1,600 messages in a browser | it checks content, it has no time limit |
| Long chat | comments at `02:1141` and `13d:302` | [recorded] 2,000 messages: 7.8 to 19 MB, 1.1 to 1.7 s on the main thread of the page; 18 MB: 250 to 350 ms on the server | from before later improvements |
| First word | `dh/experience-gates.js --only G-send,G-first` | message sent until the request reaches the provider, warm and right after start | from the provider's first byte to the screen; long chats; the two command-line engines |
| First word | same, results | [recorded] 200 memories, warm: p95 105.7 ms (151 section 8.6); with the search model 145 ms middle, 162 ms p95 (152, line 513); first message after start before the repairs: 7.1 s | no newer full table for "after start" found |
| Switching | `dh/navigation-latency.browser.e2e.js` | change of view and new thread with 200 **empty** sessions, mostly printed, not limited | switching between two long threads |
| Typing | none | - | everything. `streaming-responsiveness.static` only reads source text |
| Memory | `dh/bench/sr6-desktop-soak.cjs`, `dh/lib/desktop-resource-samples.cjs` | the whole process tree of the desktop program, 60 min of searching in two tiny chats | a working day with turns, long chats, tools |
| Parts | `dh/bench/token-estimate.bench.js`, `dh/bench/index-scale.bench.js` | size estimate of a chat; index of the left list (300 sessions by default, up to what you pass) | - |

The program itself also keeps something: request times by route (`13:2134`, `06:673` `recordRequestMetric`) and `iter_timing` with `llmMs` (`09:4521`). **Neither knows the first word**: `llmMs` is the whole answer, and `iter_timing` is written only when tools ran.

## 2. Start of the program

### 2.1 What runs [read]

Window: `RuyiDesktop.cs` shows a waiting picture and goes to the page when both the server and WebView2 are ready (`MaybeNavigate:975`).

Server, in this order:

| Step | Where | Needed before the window works? |
|---|---|---|
| Node reads `server.js`: 12.0 MB, of which 3.1 MB are lines that hold only a comment | - | yes. [recorded] cold compile 300 to 390 ms (appendix RH-16); process of the `mcp` kind 758 to 815 ms without, 354 to 738 ms with the compile cache of Node (RH-17, noisy) |
| lock of the data folder, twice; inspection twice | `14:237`, `13:1815` | 3.3 removes the first round (33/boot.md) |
| PowerShell for the start time of our own process, **awaited** | `13:2049`, `13:2175` | no. It only goes into `runtime.json` |
| all run records of all threads are read | `08:685` `markInterruptedAgentRuns` | the marking must come before new turns. It reads finished runs too |
| all `.interventions.ndjson` files, **one after the other** | `02:922` `markInterruptedInterventions` | same |
| all session heads (4 at a time) to look for one word | `13:1910` `resetOrphanedMissionDrivers` | same |
| the list index is thrown away on **every** start | `13:2093`, `02:1842` | only after a crash. The comment says so itself |
| import of old memories, files of the Claude CLI, roles, MCP list, instruction files | `13:2097-2125` | no for a person who uses a provider. They are awaited |
| `listen` | `13:2176` | - |
| after 500 ms: Python probe, MCP, capabilities, scheduler, toolbox | `13:1965`, `13:2218` | already moved out of the way |

Each of the three reads goes over the same folder on its own, and the index of the left list (`13e:759`) goes over it a fourth time, the rebuilt list a fifth time (`02:2084`, one file after the other).

Page:

| Step | Where | Remark |
|---|---|---|
| `index.html` 218 KB, 27 style files 651 KB, 2 libraries 157 KB | `public/index.html:20-48, 2287` | - |
| **108 script files, 3.45 MB**, all by static `import` | from `app.js` (import graph) | motion is loaded later already (46 files) |
| everything is sent with `no-store` | `01:4232` `serveStatic` | so a new package works at once. The browser can keep neither the files nor their compiled form [guess: Chromium keeps compiled scripts only with its cache] |
| words of the language, 610 KB, before anything is drawn | `js/i18n.js:64`, `app.js:1221` | - |
| `/api/status`, then `/api/sessions`, then the last chat | `app.js:1262-1267` | strictly one after the other |

`/api/status` also does: checksums of every file in the package at the first call and again whenever the last full check is older than 60 s (`12:4256` `verifyManifest`), a write test, `rg`, and the list of all tools with their descriptions.

### 2.2 What is not needed then

- **S1. The list and the last chat in parallel with the status.** They need the language, not the status. One catch [read]: after the forced rebuild the list saves its index, and `writeSessionIndex` calls `readConfig` (`02:1816`), which waits for the same two CLI probes. Both calls have to use the reading that does not wait, `readConfig({ cliPaths: 'provisional' })`, which `/api/playbooks` already uses (`13:456`).
- **S2. `/api/status` answers at once** and says "still looking" for the two CLI programs. The words for that exist (`12:4353`), and the page already follows up for the desktop part (`followDesktopMcpProbe`). Wrong here would be: the page says "Claude not found" for a few seconds. So the test must pin the third state.
- **S3. The start time of our own process after `listen`.** Write `runtime.json` first without it, then once more with it. Risk: if the program dies in between, the next start uses the older, stricter check (`01g:117`) and may refuse longer. Alternative without risk: ask for it at the same moment, but do not wait more than what `listen` needs. `dev-harness/server-ownership.e2e.js:87` expects the field.
- **S4. The list index is thrown away only after a crash.** The exit already saves it (`flushSessionIndexSync`). A mark "closed properly", removed at start, is enough. **Danger:** programs that change session files while Ruyi is closed; the check by names does not see a changed title. Compare the date of each file with the index instead of reading every file.
- **S5. One pass over the session folder instead of five.** Larger, touches recovery after a crash. Only if the measurement with 2,000 sessions says it matters.
- **S6. Compile cache of Node** (`NODE_COMPILE_CACHE`) for the server and for the `mcp` child processes. Nothing in the code uses it today. RH-17 already demands 20 runs first. `Ruyi.exe` (packed) has to be tried separately.
- **S7. Files of the page with a version in the address and allowed to be kept.** The reason for `no-store` was real: people kept running an old page after an update. The address must therefore change with the content. The rule "replace files in the folder and it works" must keep working. Only if the measurement shows that loading the page is a large part.
- **S8. Settings, first-start guide, migration, roles, workflows load when opened**, as motion does. `provider-settings.js` (209 KB), `steward-settings.js`, `agent-workflows.js`, `skills-memory.js`, `onboarding-wizard.js`, `work-data-settings.js`, `external-bots.js`, `migration-center.js` together are about 730 KB. `provider-settings.js` cannot go as a whole: it holds `refreshStatus`. 3.3 deletes two of them (encryption, bots).

## 3. Opening a long chat, and switching

### 3.1 What runs at every switch [read]

1. `GET /api/sessions/:id?view=transcript` (`js/session-experience.js:364`). The server reads the head and all messages. **The first time in a process it also reads the whole history kept for the model**, because the short way needs a record from an earlier read (`02:4341` `readSessionBodiesOmittingProvider`).
2. The server hashes all messages for the mark that later allows sending only the tail (`13d:417`, `02:1156`), copies labels, and writes the answer **indented** (`00:520`, `JSON.stringify(…, null, 2)`). Every answer of the server is indented. Snippet, 2,000 made-up messages: 9.3 MB instead of 6.6 MB; writing 47 instead of 31 ms, reading 47 instead of 16 ms of processor time. The last 120 of them are 0.4 MB.
3. The page reads everything, then draws at most 120 messages or 220,000 units of weight (`js/turn-narrative.js:63, 87`).
4. Four more requests: grants (`loadAutonomyGrants:555`), status of this chat (`:406`), memory proposal (`:1760`), background tray; and the event connection is opened anew (`:403`).
5. The chat left behind is forgotten. Going back starts at 1. `openSession` does not use `api.conditional`, although the server answers "unchanged" cheaply (`13d:342`). That memory holds two entries and is shared with the right side of the steward.

The person sees nothing of the new chat until step 3 is finished: `openSession` waits with title, list mark and messages for the whole answer.

### 3.2 What is not needed then

- **L1. Answers without indentation.** One line. Some test may compare text; the person never sees these answers. Smallest gain per line of all, and it helps everything.
- **L2. Go back without fetching.** Ask with `api.conditional` and keep the last few chats. Set a limit by size, not by number: one large chat is tens of MB on the page. Rule: "unchanged" may only be believed with the mark of the server.
- **L3. The tail first.** Ask for the window the page draws, show it, fetch the rest afterwards. **Not free:** these need all messages: list of works and changes (`js/artifact-changes.js:38, 96`), retry and going back to a message (`js/chat-render-primitives.js:1400, 1613, 1629`), a search hit (`js/session-search-state.js:24`), "send only the tail" (`knownMessagesFor`, which needs count and mark), and the right side of the steward. So: tail first, whole chat right after it in the background, and the listed functions wait for it. **One path for both views** (rule of the user): the right side reads the same address (`js/steward-drawer.js:637`), so the change belongs in the shared reader, best together with the merged chat drawing of 3.5 (RH-09), not before it.
- **L4. Nine places in seven files still fetch the full chat including the history for the model**, which the page never reads: `js/agent-workflows.js:914`, `js/artifact-changes.js:698`, `js/chat-render-primitives.js:1652`, `js/chat-stream-runtime.js:753, 1426`, `js/session-experience.js:1421, 1513`, `js/steward-conversation.js:1632`, and `js/steward-board.js:931`. The last one fetches a whole chat to learn the permission mode and the model, and keeps it (`sessionCache`, never emptied). Add `view=transcript`; for the board a small answer is enough. The answers with `view=transcript` also carry the mark, so the next message sends only the tail again.
- **L5. Mark and title at the click**, before the answer. Costs nothing and is felt. Care: the thread head must not take clicks for the old chat (that was a real fault, comment at `js/session-experience.js:341`).

## 4. First word of an answer

### 4.1 Provider engine, in order [read]

| Step | Where | Grows with | Needed before the request? |
|---|---|---|---|
| address `thread say` decides where the words go, then `runSessionTurn` | `13br`, `10:4873` | - | yes |
| whole chat read from the disk, also the history for the model | `10:4895` | chat | yes |
| mark over all messages, first line to the page | `10:5215-5222` | chat | yes, it is what lets the server send only the tail |
| place in the queue of the folder | `13n`, `acquireTurnSlot` | other threads | yes, wanted |
| save the message: every row of the chat is compared | `02:1455`, `02:4707` | chat | yes: words must not be lost |
| memory, roles, skills, playbooks, tools | `09:2199-2350` | memories | yes; made parallel in 151 phase 2 |
| **the same things once more** when the model has layered prompts (Claude by the Anthropic protocol) | `09:2466` `refreshCachePromptScope`, called at `09:3663` in every round, the first too | - | read twice within milliseconds. The rule "one current state per round" is wanted, but the first round could use what was just read |
| **picture of the folder** for turns about code | `09:2153`, awaited at `09:2744`, up to 2 s | folder, git | before the first **tool**, not before the request |
| **summary of an old chat** when it is full: a whole model call | `10:4766` `maybeAutoCompact`, called at `09:3680` | chat | yes when full. It is the longest wait of all [guess: many seconds] |
| estimate of the size | `09:3688` | chat | yes; cached |
| **second request, never sent** | `09:3750-3757` | chat | **no** |
| request built, written once more only to count bytes | `09:3760-3768` | chat | **no** |
| request sent; the pieces are collected for 50 ms | `10:5597` `flushDeltas` | - | the first piece could go at once |

Command-line engines: each turn starts a program (`05:738`), and that program starts `server.js mcp` as a child, which compiles 12 MB again. The picture of the folder is awaited before the start (`05:370`) and **must** be: that program writes files by itself. It could run beside the other preparations.

### 4.2 What to do

- **W1. No second request in the turn of the person.** Who reads `layout_shadow`? Two test programs (`dh/prefix-layout.e2e.js`, `dh/prefix-layout-real-live.js`); the steward leaves it out on purpose (`13l:228`). The other counts of `toolEconomicsShadowV1` have readers (33/small.md, line 212) and stay. Either delete this one, or keep it behind its own switch that is off. The byte count can come from the request that is sent anyway.
- **W2. Wait for the folder before the first tool.** Every way to a tool must wait: the normal loop, reads that run ahead (`09:4068`), and a plan started before the first request (`09:3614`). The end of the turn uses it too (`09:4770`). If the picture is taken late, files changed by the tool would look old: this is the undo function, so it needs its own test per way.
- **W3. The first piece at once**, collect only from the second. Up to 50 ms, once per block of text. Small and safe.
- **W4. The first round uses what was read a moment ago.** Requests must stay byte-identical, also when a skill is switched off in exactly that moment.
- **W5. Make the summary earlier, not at the next message.** Would remove the longest wait. **Not now:** it costs a call that may never be used, and the kept prefix of the provider changes. By the rule of the user it needs a comparison with a real model. Decision, not a repair.
- **W6. Say what is going on.** While a summary or a queue runs, the person should read that. Part of it exists (events `context`, `agent_resource`); I did not check every case.

The second request is made only once per turn, not once per round.

Order with the split of `runOpenAiTurn` (RH-04): W1, W2 and W4 lie inside this function. **First move, then change.** W1 alone can go before, because it only takes away about 25 lines [guess] and helps the limit of 1,200.

## 5. Typing in a long chat

Per key press [read]:

1. `autoGrow` sets the height to `auto` and reads `scrollHeight` (`js/util.js:288`). This forces the browser to compute the layout at once. In a chat with 120 drawn messages that may be the whole page: neither the messages nor the input are kept apart in the styles (I found `contain` only on the text of the reasoning, `chat-live.css:31`).
2. The text is written into `localStorage` twice: `wcw.draft` (`app.js:1089`) and **all drafts of all threads together** (`js/composer-drafts.js:67` `keep`; up to 40 threads of 100,000 characters). Writing is synchronous.
3. `updateSendBtn` sets words and icon of the button and of a hidden choice anew, also when nothing changed (`js/chat-stream-runtime.js:522`).
4. Three small listeners of the question window (`js/prompt-queue.js:138-148`). Cheap.

While an answer runs, one drawing per frame and the scroll reading come on top (`js/chat-stream-runtime.js:1287`). That path is careful already: it only appends.

- **T1.** Measure the height only when the text got a line more or less, or keep the input apart from the messages (`contain` on both). A `contain` on the messages can cut off menus and break the jump to a message; needs a look by eye in both views.
- **T2.** Save drafts a moment after the last key (about 300 ms), and at once when leaving the field, the thread or the window. **Danger:** a lost draft. The rules for drafts were hard-won (`composer-drafts.js`), so only the writing to disk is delayed, not the memory.
- **T3.** Touch the button only when its state changes.
- **T4.** The input of the steward and of the right side (`js/steward-composer.js:544`, `js/steward-thread-composer.js:94`) follow the same rules, one function for all.

I expect the first point to matter most and the rest to be hardly felt with short drafts [guess].

## 6. Memory after a day

[recorded] 60 minutes, only searching, other programs running: whole desktop 745 to 819 MiB (151, line 767). Server alone at rest 98, 239, 241 MiB in rounds 1, 2 and 6: it rises once and then stays. Search model 300 to 305 MiB, **it stays in memory**: the older version left after 60 s, the present one has no such limit (`06hb`; no idle timer found). MCP programs, toolbox components and the browser part come on top.

Server [read]: the large caches have limits: rows of chats 32 M characters and 128 chats (`02:1225`), text pieces 32 MB and 120 s (`13ap:135`), privacy 64 MB (`03a:41`). Without a limit are small tables with one entry per thread (`threadBriefDone`, `sessionDiskWriteSeq`, `agentWakeAttempted`, `sessionFullTextHeadWriteSeq`): some hundred bytes per thread. Not worth a slice.

Page [read]:
- **D1. A chat that stays open grows without end.** After a turn the drawn answer stays, on purpose, to avoid a jerk (`js/chat-stream-runtime.js:940`). The window of 120 messages is applied only when the chat is drawn anew. A day in one chat means every message and tool card stays. Trim above the visible part when the person is at the bottom and nothing runs, with the existing "load earlier" button. This helps typing too.
- **D2.** `sessionCache` in `js/steward-board.js:254` keeps whole chats, see L4.
- **D3.** The debug list holds 2,000 lines (`js/tool-runtime.js:328`) **by number, not by size**; a line can be large.
- **D4.** Leave the search model after a long rest (for example 30 minutes)? Saves 300 MB, costs a slower first search and first message: about 4.7 s to load [recorded, 147 line 786]. By the rule of the user this is a choice, not a default. Leave it.

## 7. Slices

Order by "felt per risk". Sizes are guesses. M must be done before any other.

| # | What | Size | Risk | Shown by |
|---|---|---|---|---|
| M | `dh/speed-moments.js`: one program for the six moments, plus one stamp "first word" in the log | +350 lines in tests, +10 in the server | none for people | itself |
| A | L1 answers without indentation; L4 no more history for the model to the page; W3 first piece at once | ±30 | low | M, `session-get-etag.e2e` |
| B | S1 and S2: list and chat do not wait for the CLI programs | about +60 | middle: first start, empty data, damaged settings | M, `boot-failure-kind.browser`, `ec-d-performance` |
| C | S3 PowerShell after `listen` | about +15 | middle: lock of the data folder | `server-ownership.e2e` |
| D | W1 no second request | about -25 | low; requests byte-identical | `prefix-layout.e2e`, G-send |
| E | T1 to T4 typing | about +40 | middle: drafts | M, `quiet-card-typing.browser` |
| F | D1 trim the open chat; L2 go back without fetching; L5 mark at the click | about +120 | middle: jumping, going back | M, `long-context.browser`, `navigation-integrity.browser` |
| G | W2 folder before the first tool; W4 | about +30, after RH-04 | **high: undo** | undo tests for every way to a tool |
| H | L3 tail first | about +200, after RH-09 | high: four functions need the whole chat | paired tests for both views |
| I | S4, S6, S7, S8 | open | open | only when M says so |

A to D fit before the big moves of 3.5 and each can be released alone. The server grows by about 100 lines [guess], which the limit of 136,000 lines must carry; slice D gives a little back.

## 8. What to measure on a quiet computer before anything is changed

Conditions for all: nothing else running, power plan and virus scanner as people have them, the **packed** program and not only the source folder, each value at least 20 times (start: 10 cold after a restart of Windows, 20 warm), middle and p95, old and new in turn. Same three computers as the acceptance of 3.5, so one visit gives both.

| # | Question | How | Decides |
|---|---|---|---|
| 1 | Click on the icon until the list can be used and until the last chat is there: 1, 200 and 2,000 sessions; Claude and Kimi installed or not | time stamps in the server log and in the page; packed program | B, C, S4 to S8 |
| 2 | Where the start goes: compile, lock, PowerShell, the three reads, rebuild of the list, page scripts, words | same run, one stamp per step | which of S3 to S8 is worth it |
| 3 | Open a chat of 100, 1,600 and 5,000 messages, first time and again; switch back | `long-context` data, clock from click to drawn | A, F, H |
| 4 | Message until request, until first byte, until first word on the screen: short and long chat; turn about code in a small and in a very large folder with git; provider and both command-line engines | local fake provider with a known delay (`lib/fake-openai-provider.js`) | D, G, W3 |
| 5 | The same with `toolEconomicsShadowV1` off, nothing else changed | switch exists | D, today, without new code |
| 6 | Key press until drawn with 0, 120 and 400 drawn messages, at rest and while an answer runs; draft of 20 and of 20,000 characters | event timing of the browser | E |
| 7 | Eight hours: 100 turns in one chat, 40 switches, tools, search; every 5 minutes the memory of every process, and the number of drawn elements | `desktop-resource-samples.cjs` exists; new script in place of the searching one | D1, D4 |

Proposed limits, to be fixed after the first run and not before: list usable 2.5 s warm; long chat 500 ms the first time and 150 ms when going back; key press 50 ms at p95; message to request 150 ms with 1,600 messages. These are wishes, not results.

## 9. What must not happen

- No saving by telling the model less. Requests before and after D and G are compared byte by byte.
- No draft, message or decision of the person may be written later than today, except the draft text by a fraction of a second (T2).
- Recovery after a crash stays before the first turn. Only its cost may change.
- Both views use the same reader and the same input function. Nothing here gets a version for the steward and one for the person.

## 10. Not checked

- No time in this file is mine except the snippet. The computer was busy, and the snippet used made-up data.
- Whether Chromium in WebView2 really keeps no compiled scripts with `no-store`.
- How much of the start is the virus scanner. Reading thousands of small files suggests much [guess].
- Whether some test or outside script needs the indented answers.
- How many people have thousands of sessions or very long chats. No data.
- The start of the packed `Ruyi.exe` was not read in detail.
