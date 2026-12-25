# 3.5: one drawing of a chat

Read: `<工作台仓库>`, branch `int/3.3`, commit `621c46557` (12-24), and the branch `claude/w33-live` (`3119d1174`, written, not merged when I read it). Nothing in a repository was changed. No test, browser, server or solver was run.
Short names: `js` = `ruyi-workbench/app/public/js`, `src` = `ruyi-workbench/app/src`, `dh` = `dev-harness`.
Stream = `js/chat-stream-runtime.js`, Static = `js/chat-static-renderer.js`, Prim = `js/chat-render-primitives.js`, Exp = `js/session-experience.js`.

- **[drawn]**: I gave the same made-up events to the real modules Stream, Static, Prim, `tool-runtime.js` and `02c`, with a small stand-in for the page (Node only, about one second). The script is `_tmp/render-two-paths.mjs`. It shows structure and words, not looks. Stand-ins: the change card, the error card and the team card. "Stored" there is `02c` plus my copy of what `10b finish` stores.
- **[read]**: seen in the code only.
- **[guess]**: my estimate.

Line numbers move with 3.3 and 3.4. Go by function name.

## 0. Read this first

1. **A turn is drawn in four ways today.** Live (Stream), stored (Static), as a snapshot (Exp `paintLiveTurnNarrative`, which already uses Static), and as a reading copy in the steward's column (`js/thread-transcript.js`, also Static). The steward's own talk is a fifth, but it has other content. So the real split is **Stream against Static**.
2. **After a turn ends the live drawing stays on the screen** (comment in `sendPrompt`, Stream about line 940). It is replaced by the stored one at the next redraw: another thread, "load earlier", another language. So the same answer changes its look for the person without a reason they can see.
3. **I found 18 differences. Five are plain faults** (section 3, A). The worst: a tool that was cut off by Stop can say "运行中…" (running) for ever after the thread is opened again.
4. **No test compares the two drawings.** The plan (155, section 2.3) wants that test in 3.3. I searched `dh` and `docs/optimization-plan`: it is neither there nor planned. `thread-follow.browser` on `claude/w33-live` compares three pairs, but leaves out exactly "own turn at its end" against "own turn after a reload".
5. **The server already has the right data shape**: `02c-turn-segments.js` folds events into segments, and segments are what is stored. The way to one renderer is: the page folds events with **the same function**, and one drawing reads segments, whether they grow or are finished.
6. **`claude/w33-live` must be in first.** It sends turns that started elsewhere through Stream. That makes the live path the main path for every thread, and the snapshot only a fallback.
7. **This work does not help the 136,000 limit.** It is almost all page code. The backend grows by about 60 to 120 lines [guess].
8. Suggested: 11 slices, R0 to R10. R0 to R2 are repairs and can go out in 3.3.x or 3.4.x. **The faults do not need the rebuild.**

## 1. Who draws what

| Way | When the person sees it | Code | Input |
|---|---|---|---|
| **Live** | own turn while it runs, and until the next redraw | Stream `handleStreamLine` (433 lines, 1401), `handleSubagentEvent` (114, 1849), `registerNarrativeTool` / `settleNarrativeTool` (62), `finalizeLive`; plan card `tool-runtime.js` `buildPlanCard`, `handlePlanEvent`; team card `interaction-prompts.js` `handleAgentWorkflowEvent` (676) | events, one by one |
| **Live again** | back in a thread whose own turn still runs | Stream `mountActiveTurn` (426): all remembered events once more, limit 2,000,000 characters | the same events |
| **Stored** | thread opened or redrawn | Static `renderStaticMessage` (649), `renderStaticTurnNarrative` (390) | the message: `segments`, `toolCalls`, `nativeAgents`, `turnSummary`, `usage` |
| **Stored, old** | chats without segments, imported chats | the `else` branch in `renderStaticMessage` and `buildStaticToolGroup` | `thinking`, `content`, `toolCalls` |
| **Snapshot** | a turn that started elsewhere | Exp `buildLiveTurnCard` (1525), `paintLiveTurnCard`, `paintLiveTurnNarrative` -> `renderStaticMessage({readonly, running})`; plain text if there are no segments | `liveTurn`, `liveTail` from `13d` |
| **Reading copy** | steward's column, page "过程" | `thread-transcript.js` `createThreadTranscript` -> `renderStaticMessage({readonly, reading})`; every button that is not on `HARMLESS_BUTTONS` is taken out | stored messages |
| **Steward's talk** | steward view, middle | `steward-conversation.js`: `runSend`, `finishReply` (83 lines) live; `renderHistorySince` (100 lines) stored; `appendSteward`, `paintSay` shared | reply `{say, why, acts, actions}` |
| **Steward's cards** | delivery card, "它最后说" | `fillDeliverable`, `steward-delivery.js`; `steward-drawer.js` `renderLastSay`, `paintQuote`, `renderWorks` | stored message, `liveTail`, `/api/steward/delivery` |
| **Export** | file | `src/13ab-privacy-api.js`, in `prepareOnce`, `body.kind === 'session'` | `role` and `content` only |

What `claude/w33-live` changes [read]: a turn from elsewhere goes into `activeTurns` and through `handleStreamLine`; the snapshot stays for the case that no connection is free. At the end a **followed** turn is redrawn from storage, an **own** turn is not. The column gets one line of plain text under "过程" (`.thread-live`), no cards.

**Shared already, do not build again** (Prim): `toolCard`, `renderToolResultInto`, `renderToolImageInto`, `thinkingPanel`, `usageLine`, `messageShell`, `highlightIn`. In Static: question card, permission and task card, `compactNarrativeProcessRuns`, `turnToolIndexCard`, `stoppedNote`. Also `memory-check-badge.js`, `turn-works.js`, `turn-error.js`, `turnSummaryCard`, `errorCard`.

## 2. Each kind of content

| Kind | Live | Stored | Snapshot | Column "过程" | Steward's talk | Drawn by |
|---|---|---|---|---|---|---|
| Text | plain while it grows, Markdown when the stretch ends | Markdown | Markdown each time | like stored | Markdown each time | **3 writers**: `sealLiveTextSegment`, `narrativeTextBubble`, `paintSay` |
| Thinking | open, "思考中…", then closed | closed | closed, never "思考中…" | like stored | none | one panel, two ways to split |
| Tool | card, clock, result | same card, no time used | card without result | like stored | names only | one card, **two groupings** |
| Sub-agent | card with its tools and its result | Claude Code: card without tools. **Others: nothing** | nothing | like stored | none | **2 builders** |
| Team of helpers | own card with a row for each helper | state card with results | state card | state card | none | **2 builders** |
| Question | card and window | card | card | card without window | own | one |
| Permission, task | card | card | card, with buttons | card without buttons | own | one |
| Plan | card with three buttons, folds up | another card, no buttons | stored card, no buttons | like stored | none | **2 builders** |
| Kimi's plan | card, updated in place | the same look, built again | stored | stored | none | **2 builders** |
| Notes (compaction, plan note) | in the text | plan note only | plan note only | plan note only | none | 2 places |
| Interjection | in the text | in the text, same function | same | same | none | one |
| Error | card or red block | card or red block | same as stored | like stored, buttons gone | own sentence and buttons | card shared, choice made twice |
| Changes, files, works | card at the end | same card | none | none (own pages) | delivery card | one card; delivery is another |
| Tokens, memory note | row | same row | none | row | none | one |
| Attachments of the user | strip | same strip | - | same strip | live: names; **stored: nothing** | one |
| First message with the steward's addition | - | folded | - | folded, same function | - | one |

## 3. Where the person sees a difference

### A. Faults: one side is wrong. Repair these first

| # | What the person sees | Where | Sure? |
|---|---|---|---|
| A1 | **Stop while a tool runs.** Now: "已停止". After opening the thread again: **"运行中…", for ever**, with "（等待结果）". From four tools on, the list "本轮记录" calls the same tool "完成" | `finalizeAll` stores `cancelled`. `renderStaticTurnNarrative` looks only for `error`; `toolCard` then asks "is there a result" and says running. `turnToolIndexCard` knows only error, running and else | [drawn] for a tool without a result. The list: [read]. How often the engines store no result after Stop: not measured |
| A2 | **After Stop the card with the changed files and "撤销" is missing**, also tokens. They are there after opening the thread again | `stopTurn` closes the stream when Stop is confirmed; `turn_summary` comes later (`10b finish`). `sendPrompt` reads the thread anew after that but does not draw it | [drawn] if the stream ends first. In the real program the summary may win the race: not measured |
| A3 | **With privacy protection on, copying from the answer that was just finished fails** with a message. After a redraw it works | the live drawing never calls `bindDisclosureSource`; `copyDisclosureSource` then needs `knownUsableOff` | [read] |
| A4 | **Sub-agents of a provider thread disappear.** Live: card, its tools, its state. After a reload: nothing, although the segment is stored. In the snapshot never | Static draws a sub-agent only with a `nativeAgents` record, which only `05-claude-engine` writes. `05b` passes none, so Kimi's vanish too | [drawn] for a provider; Kimi [read] |
| A5 | **"No program installed" and "provider not set up"** show a card with a button to the settings. After a reload only a sentence is left | `10b refuse` stores one text segment, no error segment | [read]. My drawing of case 9 used `02c` and so shows a red line, which the real path does not even have |

### B. Things that are lost or added on the way

| # | Difference | Sure? | Which should win (suggestion) |
|---|---|---|---|
| B1 | Time a tool took ("· 1.2s"): live only. No engine stores it | [drawn] | live: store it |
| B2 | "自动压缩已完成 9000 → 3000" stands in the answer, and splits it in two. Stored: one text without it; some kinds of compaction have a line of their own above the answer (`compactRecord`) | [drawn], the line above [read] | stored place, live words short-lived |
| B3 | The reason why a permission was refused: stored only. Live has it in the event as `message` and does not hand it on | [drawn] | stored |
| B4 | Plan note: live "已按你的补充意见继续：…", stored only the bare words, and twice (in the plan card and below) | [drawn] | live words, once |
| B5 | Button "核对所选更改" under a proposal for several threads: live only (`handleStreamLine`, `tool_result`) | [read] | live, but only while the proposal still waits |
| B6 | Finished live answer has no "复制", "存为 playbook", "存为记忆". Only "朗读" is added (`offerReadAloud`) | [read] | stored |
| B7 | Clock in the head: live = start of the turn, stored = end | [read] | end; while it runs, start |
| B8 | "（无文本输出）" when nothing was said: live only. Stored draws an empty bubble | [drawn] | live |
| B9 | "本次未改动任何文件" on an error card: live only | [read] | live; it can be told from `turnSummary` |

### C. Other order or other look for the same thing

| # | Difference | Sure? | Which should win (suggestion) |
|---|---|---|---|
| C1 | Two batches of two tools: live two groups, stored one group of four | [drawn] | stored |
| C2 | A pair where one failed: live hides the failure **inside** "已完成 2 个工具调用", stored shows both openly | [drawn] | stored |
| C3 | Plan: other heading, other fold, other result line | [drawn] | live |
| C4 | Task update between two thoughts: live two panels, stored one | [drawn] | stored |

The steward's own talk has two of the same kind [read]: the list of tools behind "细节" (`renderTools`) and the names of attachments (`appendAttachLine`) are drawn live only. `renderHistorySince` calls neither.

**Export** [read]: Markdown and HTML hold `role` and `content` and nothing else. No tools, files, works, questions, plan or attachments. HTML shows Markdown signs as they are. An interjection stands before the answer, not inside it. JSON holds everything.

## 4. Tests, and what they hold

**Hold behaviour. Keep them, they are the safety net:**

| Test | Holds |
|---|---|
| `chat-stream-remount.browser` | back to a running turn: one card, no clock left running, Stop note, long text in pieces, selection kept, late answers, side effects not repeated |
| `subagent-thinking-continuity.browser` | number of thinking panels, live **and** after a reload. The only test today that looks at both |
| `tool-result-render.browser` | rich results, stored, and one live case |
| `stale-source-badge.browser` | badge live and after a reload |
| `live-full-text.browser`, `classic-window-live-steer` | snapshot of a turn from elsewhere, talking to it |
| `thread-two-views.browser`, `thread-pages.browser` | same words in workbench and column, no acting button in the column |
| `chat-ux-wave1.browser`, `plan-mode` | plan and attachments; the plan flow on the server |
| `permission-plain.browser`, `turn-summary-collapse.browser`, `turn-summary-text.browser`, `turn-undo.browser`, `hyperlink-works.browser` | permission card, change card, undo, works |
| `steward-conversation`, `steward-deliverable`, `steward-delivery*.browser`, `steward-drawer` | the steward's drawings |
| `thinking-boundary.static`, `unit/memory-check-badge`, `unit/rlink-card-render`, `unit/render-md`, `unit/sanitize` | run the real functions |

**Hold the wording of the source. They turn red when code moves, although nothing is wrong:**

- run or cut Stream as text: `lib/composer-race-fixture.js`, `unit/foreign-turn-composer`, `unit/memory-fallback-ui`, `unit/session-execution-read-epoch`, `dom-contract` (cuts out `isNativeClaudeBackgroundAck`).
- look for text: `turn-narrative.static` (N8 to N10i), `streaming-responsiveness.static`, `live-full-text.static` (D, H, J), `frontend-domains.static`, `progress-events.static`, `kimi-plan-ui.static` (both plan builders), `agent-mode-v2.static`, `copy-path-guard.static`, `unit/ui-walkthrough-fixes`, `unit/session-route-ui`, `agent-team-*`, `kimi-agent-cli`, `rewind`, `memory-auto-proposal`.
- Any change of a style also needs `LEGACY_STYLES_SHA256` in `read-frontend-css.js`.

**Held by nothing I found**: A1, A2, A4 after a reload, A5, B1 to B9, C1 to C4. I searched by file name and by class name, so a test under another word is possible.

## 5. The target

```
events ──> turn-segments (one function, server and page) ──> segments
stored message ──────────────────────────────────────────────> segments
segments ──> layout (pure: groups, folds, order) ──> turn view (one draw function for each kind)
```

1. **One folding function.** `02c createTurnSegmentBuilder` stands alone on purpose: its constants are inside. Let `build.js` write `js/turn-segments.js` from it, with an `export` in front, and let `build.js --check` refuse an old copy. That is better than a second version written by hand with samples to compare, as the appendix (RH-09) proposes: then there is nothing that can drift.
2. **One layout function**, pure: takes segments and `{ running | finished }`, returns groups and folds. It replaces `registerNarrativeTool`, `settleNarrativeTool` and the grouping inside `renderStaticTurnNarrative`.
3. **One view**, `js/turn-view.js`: `createTurnView(host, { mode })` with `update(segments, facts)`. It keeps one node for each segment `id` and changes only what changed. Modes: `own`, `reading` (no acting buttons), later others.
4. **The fast path for growing text stays**: `scheduleRender`, `sealTextTailChunk`, `flushThinkingBuffer`. Only the last open text or thought is appended to. Nothing is parsed again while it grows.
5. **What only the page knows** stays beside the segments, not in them: the running clock, what the person opened, unsent words.
6. **At the end the row becomes the stored row without being drawn again**: it gets its key, its signature, the buttons, the source for copying. This also lets the window of 120 messages work in a chat that stays open (`map-speed.md`, D1).

Not to be merged: the steward's talk has say, reason, buttons and receipts, not segments. It should share leaves only (section 6, R9). The "overview" of the column stays a summary by design.

## 6. Order. Every step can be released

Code is moved and changed in separate commits. Each slice removes its lines from the list of allowed differences; the list may only get shorter.

| Slice | What | Page | Backend | Tests | After | What the person notices |
|---|---|---:|---:|---:|---|---|
| **R0** | **The comparison test.** The same events, drawn live to the end, against drawn from storage. Start from `_tmp/render-two-paths.mjs`: a table of about 20 cases in `unit/turn-parity.test.js` with `lib/page-standin.js`, all present differences listed with a reason. One pair in a real browser: own turn at its end against after a reload | 0 | 0 | +450 | `claude/w33-live` merged | nothing |
| **R1** | **Faults A1, A2, A3, A5 and B3**, each in its own commit. A1: hand the status of the segment to `toolCard`, teach it `cancelled`; the list too. A2: after Stop draw the stored row. A3: bind the source when the thread was read again. A5: `refuse` also stores an error segment | +60 | +10 | +250 | R0 | the five faults are gone |
| **R2** | **Store what gets lost**: time of a tool, and for a sub-agent: name, role, state, a short result with a limit. Old chats have none and are drawn as today | +40 | +60 to +110 | +250 | R0 | A4 and B1 are gone for new turns |
| **R3** | Tests that hang on source text: import the module, or check what is drawn. No product change | 0 | 0 | ±300 | - | nothing |
| **R4** | `js/turn-segments.js` made by `build.js`. The live path fills it **beside** the present drawing; nothing reads it yet. The test checks: page and server have the same segments | +340 made, +30 | +0 (build only) | +150 | R0 | nothing |
| **R5** | **Tools**: the layout function. Stored first (must stay the same, node for node), then live uses it | -60 | 0 | +150 | R3, R4 | C1, C2: failures are visible while the turn runs |
| **R6** | **Text and thinking** through the view, with the fast path of today | -40 | 0 | +150 | R5 | C4; nothing else |
| **R7** | **Plan, sub-agents, team, notes, errors**: one function for each kind, one commit each. `buildPlanCard` stays, the two other plan builders go | -200 | 0 | +200 | R2, R6 | B2, B4, B5, B8, B9, C3 |
| **R8** | **End of the turn**: the live row becomes the stored row. Snapshot and reading copy use the same view; the plain-text fallback goes if every engine has segments while it runs (Kimi has none today: `05b` sets no `liveSegments`, comment in `13j`) | -150 | -30 to +10 | +150 | R7 | B6, B7. No more jump of looks |
| **R9** | **The steward's side**: "过程" shows a running turn with the view in mode `reading` instead of one plain line. In the talk, tools and attachments are also there after a reload | +60 | 0 | +150 | R8 | the column shows what the workbench shows |
| **R10** | **Export** (only if wanted, question 3): Markdown and HTML from the segments: tools by name, files, questions with answers | 0 | +80 | +100 | R2 | a file one can read |

All numbers are guesses, except that `02c` has 338 lines. **Page in total about -300 to -400 written lines, and +340 made ones.** The roadmap's reviewer was right: do not count on a saving.

Can be done side by side: R1, R2, R3. One after the other, same files: R4 to R8. If time runs short, **R0 to R5 already remove every fault and the worst difference**; stop after any slice.

**A slice is done when**: the comparison test is green with a shorter list; the kept browser tests above are green without edits; `streaming-responsiveness` and `chat-stream-remount` are green; and a long answer is not slower (needs the measurement slice M of `map-speed.md`).
**All is done when**: the list is empty except for what section 5 keeps apart, and each kind has one draw function.

## 7. What can go wrong

1. **A jerk at the end of a long answer.** That is why the live drawing stays today. R8 must keep the nodes and only add to them. If a case needs a real redraw, only that segment.
2. **Clicks, open cards and selections lost** when a node is replaced. Rule: a node lives as long as its segment. Buttons of a waiting permission or plan are never rebuilt while they can be pressed (`createPressGuard` exists for that reason).
3. **Something acts in the reading copy.** New buttons must be missing there until they are on `HARMLESS_BUTTONS`. Keep that list.
4. **Protected values.** `03a displaySegments` puts back only the text of `text` and `thinking`. A new field with words (result of a sub-agent, R2) would show the placeholder, so it must be added there. The mode "off" must stay byte for byte the same.
5. **Sizes.** Results of sub-agents may be long. Limit them, and never put them into `liveSnapshot` (`live-full-text.static` G4).
6. **Other readers of segments**: `06i` and `13j` (did outside words come in), `13aa` (fingerprint of a delivery), `13ap` (full-text search reads every `text`), `13p`, `13ab`. New kinds or fields must not change their answers. Segments must not reach the model: I saw no place where they do, but this needs a byte comparison of requests in R2.
7. **Old chats**: no segments, no times, no sub-agents. The old branch in `renderStaticMessage` stays until a small function turns such a message into segments **in memory**. Never write it back.
8. **Work at the same time**: 3.4 changes `Prim` (new cards, V3, P1, P2) and `turn-works.js`; the removal of the bots changes `steward-conversation.js`; `claude/w33-live` changes `sendPrompt`. Therefore R5 to R8 after 3.4 is merged.

## 8. Questions for the user, each with what happens without an answer

1. **Sub-agents after a reload: with their single tools, or only name, state and result?** Default: without the tools. The team page still has them. Storing them would make long chats bigger.
2. **Own turns at the end: same look as after a reload, so also folded as "做了 N 步"?** This is already so today. Default: keep.
3. **Export: should tools, files and answers be in Markdown and HTML?** Default: leave the export as it is in 3.5.
4. **A failed tool inside a pair is shown openly while the turn runs (C2).** Default: yes.

## 9. What I did not check

- No page was opened. Looks, scrolling and speed are not judged. The stand-in has no layout.
- A1 and A2 were not seen in a running program. What each engine stores for a tool that was cut off depends on when Stop comes.
- `steward-conversation.js` and `steward-drawer.js`: I read the drawing functions, not every line. The motion windows, the team page (`agent-workflows.js`) and the background tray draw their own things and are not in this map.
- `claude/w33-live`: I read its change of the page and server and the names of its checks, not its test runs.
- Commits since 09-20 on `int/3.3`: Static 30, Stream 79, both together 21; Stream together with `app.js` 37. Stream takes 95 parts from `app.js`, Prim 43, Static 28 (counted by script).
