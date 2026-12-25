# 3.5: what can still be deleted or merged in the backend

Tree read: `<工作台仓库>`, `int/3.3`, commit `621c46557` (24 December). Nothing in a repository was changed, no test, server or browser was run.
- Files are named by their number: `06hc` = `ruyi-workbench/app/src/06hc-memory-semantic.js`. Line numbers are those of this commit. They will move; find the function by its name.
- Lines = all lines of `app/src/*.js`, comments included. That is how both earlier plans counted.
- **Read** = seen in the code. **Counted** = lines counted. **Estimate** = a guess with a reason. **Not checked** is said where it applies.
- Left out on purpose: everything the plan of 3.3 (slices 2 to 10, S1 to S4, bots) or of 3.4 already takes, and everything appendix DD-18 rejected.

## 0. In short

1. **After 3.3 and 3.4 the backend lands at about 136,200 lines, give or take 1,000.** That is on the limit, not below it, and 3.5 itself will add a few lines. Section 1.
2. **There is no second big block.** I looked for unreachable symbols and for repeated code in what stays. Unreachable: about 150 lines. Repeated, in the loosest comparison: about 2,100 lines, a good part of it in `01-config.js` and already in slice S4. The rest is many small pieces.
3. **About 900 lines can go without costing a function** (sections 2 and 3). About 400 more depend on slice 8, on an estimate, or on a decision (section 4). Together about 1,300. That gives a reserve of roughly 1,000 lines, no more.
4. Best two: the search path for models that are no longer shipped (about 160), and the half-built memory relations (about 225, needs one decision).
5. **Two things look like savings and are not**: moving tables into JSON, and deleting comments. Section 6.
6. The old motion code (about 3,450 lines) and the old-engine readers stay. The plan of 3.4 (section 4) keeps them through 3.5.

## 1. Where the count stands

| Step | Lines | Basis |
|---|---:|---|
| `int/3.3` now, 197 files | 156,456 | counted |
| Bots, branch `claude/w33-remove-bots` as it is now | -2,991 | counted; still being worked on |
| Slices 2 to 9 and S1 to S4 of 3.3 | -20,530 | sum of the table in 33/PLAN.md 1.1, mostly estimates |
| Written, not merged, more than planned: lost head with storage repair +513, gate and data signs +516, unread +82, motion V +125, live text +118 | +1,354 | counted per branch; overlaps between the branches not checked |
| `13y` (299), which the bot note leaves for the encryption slices | -299 | counted. **It is not in the file list of slice 7. Somebody must take it** |
| Search in two groups | +100 | that note: 250 out, 350 in |
| **End of 3.3** | **about 134,100** | |
| 3.4: motion M1 to M5, D1, P1 to P4, library | +2,140 | 34/PLAN.md section 5, estimate |
| **Start of 3.5** | **about 136,200** | |

- If the library is not built (its early gate fails), subtract about 1,090, or 300 to 500 if the cheaper form is built.
- `src/module-contracts.json` must not be counted. `git diff --stat` on `app/src` counts it, and then the bots look like 3,978 lines.
- Splitting `runOpenAiTurn` moves lines; I expect plus 100 to 300 for the state object and the headers (guess).

## 2. Delete

### X1 · The search path for a model that is not shipped · about 160 lines · risk low to medium

**What it is.** Before Gemma, memory search had its own paging and its own reranking. Both still stand beside the present path.

| Where | Lines |
|---|---:|
| `06hc:61-162` `legacyPage`, `searchLegacy`, `searchLegacyPage` | 102 |
| `06hc:204-242`, second half of `rank` after the Gemma branch | 39 |
| `06hc:59-60`, `284`, `314`, `355-359`, `554`: `searchProgress`, `progressGeneration`, three `useGemma` tests | about 8 |
| `06ha:30`, `48-56`, `264`: `searchPolicy`, `assessAdmission` with the model name `synthetic-scalar-model` | about 11 |
| `10:1376` and `10:1482`: the two `else try{…score…}` branches; `06d:1032`, `1036` `progressKey` | about 2, very long lines |

**Proof (read).**
- The path runs only if `SemanticRuntimeTransportProof.method()` is `null` (`06hc:178-179`, `355`).
- `method()` asks the host (`06hb:278`). The host answers `process.env.RUYI_DISABLE_SEMANTIC !== '1'` (`13:39`). It does not ask whether the model is installed. So the Slim package without the model also takes the Gemma path and gets "unavailable" there.
- With `RUYI_DISABLE_SEMANTIC=1` the selection is off as well (`13:41`), so the old path can only end in "disabled".
- There is one provider, `gemma2` (`06hb:291`). `registerProvider` is called by one test only (`unit/semantic-codec-authority.test.js`).
- I found the variable in `app/src` and in `dev-harness`, not in the manuals, the desktop program or the package scripts.

**Before deleting.**
- `rank` must still answer `disabled` with the unchanged keyword list, and `not-needed` for an empty library or an empty question. Record old and new answers for: search off, variable set, empty library, one hit, 20 hits.
- **These tests hold the dead path.** `unit/memory-semantic.test.js` and `unit/semantic-failure-degrade.test.js` never mention the transport proof, so by the code above they take the old path (inferred, not run). Their rules (a withdrawn right stops the search, a failure falls back to keywords) must be proved on the Gemma path first. Also look at `memory-explicit-semantic.e2e`, `memory-preflight-snapshot.e2e`, `observation-query.e2e`, `unit/fulltext-background-index`, `unit/semantic-production-admission`.
- `13ap:637-638` (`vectorsOn`, `deferEncoding`, `SEMANTIC_ROWS_PERSISTED`) is the same dead case. Leave it to the search work of 3.3, which rewrites these lines. **The vector file itself is live**: Gemma uses it (`storedOn`, `13ap:830`).

### X2 · Memory relations that nobody can see · about 225 lines · risk low · one decision

This is DD-06 of the appendix. Neither plan contains it (`33/small.md:180` says so).

| Where | Lines |
|---|---:|
| Five routes, `13:981-1034`: list, maintenance, propose, confirm, delete | about 53 |
| `06d:2864-2957` `analyzeMemoryMaintenance` | 94 |
| `06d:2835-2862` `extractMemoryRelationProposals` | 28 |
| `06d:2678-2688` `listMemoryRelations` | 11 |
| `09:1332-1345` storing what a quality gate proposes | 14 |
| `08:1877-1894` `memoryRelations` in the answer form of a gate | 18 |
| `01b:201-202` and the prefix rows, exports in `14:1283-1289` | about 6 |

**Proof (read).** No file in `public`, `desktop` or `tools` calls the routes. What a gate proposes is stored with `confirmed:false`. Unconfirmed relations are not used by the search (comments at `06d:2678` and at `buildMemoryConflictMap`), and the only way to confirm a stored one is the route without a page. So the work of the gate has no effect today.

**Must stay.** `proposeMemoryRelation`, `confirmMemoryRelation`, `deleteMemoryRelation` (called at `06d:2383`, `2389`, `2394`): the card in the chat uses them, and that way works. Also the file `_relations.json` with every row in it, and `buildMemoryConflictMap`.

**Decision.** Delete (225 lines), or show the gate's proposals in the existing card (saves about 160, adds a little). If nobody decides: delete. No visible function is lost. The gate then sees a slightly shorter form; its instructions change, so look at one real run.
**Tests that hold it:** `memory-graph-maintenance.e2e` (75) and `memory-graph-auto-proposal.e2e` (141) go; `memory-graph-relations.e2e` (137) must build its data through the functions; `agent-quality-workflow.e2e` and `unit/memory-recall-precision` need a small change.

### X3 · Functions that only tests call · about 100 lines · risk low

Reachability from all start points of the program, with the export list of `14-main.js` not counted as a caller, then searched by name in `public`, `desktop`, `tools`, `converter`, `mcp`.

| Function | Lines | Held by | Then |
|---|---:|---|---|
| `06:2713-2747` `shrinkFencedSection`, `clampAppendWithSkills` | 35 | `claude-cmdline-guard.e2e` | delete both and their cases. The skill list goes through stdin since wave 35 (`05:508` on). Keep `fenceSafeSlice` and `appendMemorySection`, both used |
| `11:5981-5998` `zipReadEntryData`, `11:5874-5880` `zipWrite` | 25 | `tools-v3.e2e`; `zipWrite` also by at least six unit tests as a tool to make files | delete. The program uses the `Async` pair. Tests use that, or a helper in `dev-harness/lib` |
| `04:662-672` `killOwnProcessTree` | 11 | `unit/kill-own-process-tree` | its own comment says it serves only the test. Move it into the test; `ownTreeKillCommand` stays |
| `06j:457-467` `SCHEDULER_DESCRIBE_KEYS` | 11 | `scheduler-ui.static`, `unit/scheduler-core` | move into the test |
| `02:7546-7551` `collectBridgedWriteTarget`, `04:4188-4193` `parseAgentCliEvent`, `06d:3114-3116` `rankRelevantMemories`, `05:1456` `providerLaunchVectorKey` | about 16 | the test of the same name each | tests call the function behind it |
| `13m:55` `STEWARD_SAY_TARGET`, `06i:2275-2276`, `06i:1812-1815` | about 7 | static tests | delete or move |

- `stewardTurnReadThreads` (`13j:536`) has no caller at all. 33/PLAN.md section 6 no. 8 already asks the author whether a connection is missing. Do not delete it before the answer.
- **Not dead, although a scan reports them:** `00:412-462` (they run while loading), `HyperLinkWake`, the `13ba` to `13bp` modules and similar ones that register themselves, `adoptDataRoot`, `missedDataRoot`. Hooks for tests with a reason (`peekRgProbe`, `usageLedgerCacheStats`, `pretenderIndexTestHooks`) stay.
- `STEWARD_CONFIG_TIER_FORBIDDEN_NOTE` (`06i:2795-2809`, 15 lines) is a written reason, not code. It should become a column of the configuration table.

### X4 · The old way to run Kimi · about 58 lines · risk low

- `05:628` hands a Kimi turn to `runKimiAcpTurnPrepared`, unless the test variable `WCW_FAKE_CLAUDE` is set. Everything after that line is Claude only (read).
- So for Kimi these are never used by a user: `parseEvent` with `parseKimiStreamJsonEvent` (`04:4160-4187`), `watchSideChannel`, `syncPostTurnUsage`, `turnUsageRows`, `isNativeAgentTool`, `isResumeMissingError`, `thinkingEffortLabel`, `buildAgentDefinitions`, `buildEnv`, `beforeSpawn` in `05:172-195`.
- `syncKimiTurnPreferences` (`05b:133-141`) loses its only caller with that. Nothing is lost: on the live way `05b:2305` writes the connectors and `05b:2775-2777` sets mode and thinking effort through the protocol (read).
- `watchKimiWire` and `syncKimiSessionUsage` themselves are live (`05b:2780`, `2870`).
- Tests: `kimi-agent-cli.e2e`, `unit/agent-cli-adapters`. Cases that run Kimi through the fake Claude must use the fake ACP program.

## 3. Written twice

Each of these is its own commit, with a comparison of old and new answers. Lines are net, estimated from the counted copies.

| # | What | Where | Net | Risk |
|---|---|---|---:|---|
| Y1 | The two connector clients: waiting list, time limit, stop, "protected call" wrapper, error answers | `04`: `McpStdioClient._rpc` 1672-1735 and `McpHttpClient._rpcSse`, `_rpc` 2154-2203; `callTool` 1909-1944 and 2326-2351; server lists 2720-2740 and 2745-2762 | -70 | medium. The endings differ on purpose: one kills a process, the other resets a connection. Share the waiting, not the ending |
| Y2 | Booking the cost of a small extra call | `06:1466-1482`, `1833-1850`, `1895-1912`; `06d:1803-1813`, `2012-2025`; `13p1:68-74` | -60 | low. Keep each note and the condition "nothing measured, nothing booked". `10:3352` and `13b:743` estimate, so they stay |
| Y3 | Putting stored keys back behind the mask | `05:1795-1821` inside `unmaskSecrets` and `05:1857-1888` `unmaskProviders` | -24 | low in code, high in effect: this decides whether a key goes to a new address. One function for both is also safer. Table test over all combinations first |
| Y4 | "Find the folder, check the right, does it exist" in the reading code tools | `12:3622-3670` and similar, 10 copies of the same check, 6 to 8 lines each | -45 | low. Privacy options differ per tool, keep them as an argument |
| Y5 | Route openings: the folder from the address (5 copies in `13:752`, `869`, `887`, `988`, `1001`, two go with X2), steward "is it on" (`13h:228-260`), `/api/migration/*` (`13b:24-41`) | | -45 | low. Best together with the route table T2 |
| Y6 | Asking for the token in the handler although the route table has asked | 52 lines in `09c`, `13`, `13aa`, `13c`, `13d`, `13g`, `13h` | -45 | **only after T2**, and only if a route without a level stops the start. The comments call it a deliberate second lock. My advice: leave it unless the lines are needed |
| Y7 | Small pairs: resuming runs at start (`08:640-654`, `687-699`), start of the two compactions (`10:4279-4288`, `4499-4508`), folder and file dialog (`04-desktop-shell:614-628`, `649-661`), overlay routes (`13c:141-151`, `162-172`), two memory proposals (`06d:1563-1576`, `1693-1705`), checksum for PNG three times (`13ba:72`, `13bb:23`, one in `11`) | | -70 | low each. `13ba` and `13bb` are tested alone; the checksum must be handed in |

Total without Y6: about 315. With section 2 (about 545): **about 860; with Y6 about 900.**

Looked at and left: the second permission timer (`07:2104-2125`, `13ae:404-428`) differs on purpose; `providerBaseIsLocalOrLan` and `mediaProtocolFor` are needed by server and page; `file_move` and `file_copy` share a form but not the checkpoint rules.

## 4. Only under a condition

| # | What | Lines | Condition |
|---|---|---:|---|
| Z1 | Three readers of "the end of a plain log": `13i:819-835`, `13s:423-438`, `13j:224-237`. They are handed to `readWindow` as a detour around encrypted lines (`01s:285-296`) | about -50 | After slice 8. Slice 8 keeps them on purpose ("window, full visitor, legacy reader", `33/core.md:99`). When only plain lines exist, `readWindow` can read the end itself. Same bytes for: no file, small, large, a character cut in half |
| Z2 | After slice 8 there are still `DurableJsonStore` (`01:1838`, 158 lines), a thin `WorkDataStore`, `WorkDataJournals`, `WorkDataRecords`, and parts of `01v` and `01z`. One store and one log file are enough | about -200, **guess** | Slices 8 and 9 must exist first; 82 test files use the names (33/PLAN.md section 2). Highest risk of this list: it writes all user data. Not in the same release as anything else here |
| Z3 | The second group of always-on switches. Off code only: `runtimeHistoryReadDedupV1`, `runtimeSessionNotesV1`, `runtimeSessionNotesInjectV1`, `runtimeCompactPrefixReuseV1`, `runtimeSummarySingleShotV1`, `runtimeSummaryFactTableV1`, `runtimeVolatileTailLayoutV1`, `boundedReadSchedulerV1` | about -110, estimate | All are `true` in `defaultConfig` and have one to four callers (read). Appendix DD-10 wants to hear from users of 3.2 first; `33/small.md` keeps them. **Keep** the observation reducer, recall and the result cache as emergency switches. Users who switched one off lose that: say so in the notes |
| Z4 | `runtimeMemoryVectorRecallV1` beside `semanticRetrievalV1`. The page has shown one switch for both since document 150 (`settings-catalog.js:163-166`) | about -10 | Old file with one on and one off: off must win, as today |
| Z5 | Tool search: two orders exist (`07:981` and the newer one), and `runtimeToolRetrievalV1` chooses | -20 if the newer wins | The comparison with a real model that DD-09 asks for. Without a result: leave both |
| Z6 | `toolEconomicsShadowV1`: about 90 lines in `09` and `10` write statistics for every user; only our own scripts read them | about -100 | Needed to measure whether 3.5 made anything worse. Delete **after** the measurements of 3.5, or switch the default to off. It also lies inside `runOpenAiTurn`, so it helps the second exit condition |
| Z7 | `runClaudeSubAgentOnce` (`07:2976-3339`, 364) and `runClaudeTurn` (`05:230-1190`): adding up usage, reading lines, ending a process | about -80, **guess** | Only if the split of the turns touches both anyway. I found no exact copies, only the same steps |

Z1 to Z5 and Z7 together: about 450 to 470, of which 280 are guesses. **I count on about 400.**

## 5. Old data: who still needs the reader

| Reader | Lines | Advice |
|---|---:|---|
| `applyAgentWorktree` (`07:2699-2722`) and its branch in `13d:2358-2368` | about 40 | **Keep.** It applies the result of a helper from before 3.1. That is somebody's work, and it exists nowhere else |
| Import of the old ACC memory (`06d:565-650`) | about 85 | **Keep.** It marks "done" even if there was nothing, so most users need it once, but whoever jumps from 2.x needs it exactly then |
| `spawn_agent` as an old name (`09:1617-1625`, `12:3787-3797`, names in seven tables) | about 45 | **Keep.** Old threads show the name to the model, and the model repeats it |
| Print mode of Claude, `engineMode: 'legacy'` | about 15 | **Keep.** It is a choice on the page (`index.html:1835`) |
| `CONFIG_MIGRATIONS`, `migrateLegacyDataRoot`, `actionAudit`, `mission_membership`, old bot rows | small | **Keep**, decided earlier |
| Clean-up of `%TEMP%\ruyi-work-data-upload-*` | about 28 | **Delete in 3.5**, as 33/PLAN.md slice 7 says. Not counted above |

## 6. Not savings

- **Moving tables to JSON** (`13f` 1,776 lines, prompts in `06b` 759, `STEWARD_CONFIG_HELP` 132). The count falls, nothing gets simpler, and the package gets one more file that can be missing. The only table that really shrinks is the configuration (S4).
- **Comments.** 24,958 lines of the files that stay are comments; 481 blocks have eight lines or more. Shortening those blocks to five would take about 3,900 lines. Much of it is history, but it is also the reason why a check exists. **This must not be used silently to reach 136,000.** If the user wants it, name it and count it separately. Some tests read the source text, so it is not free either.
- **Joining lines.** Several modules (`13ap`, `06hb`, `13as`) already have lines of over 1,000 characters. I suggest a rule for 3.5: a deletion slice reports lines *and* bytes.

## 7. Order

1. X3, X4, Y7: small, any time after 3.3. Each file only when no other line is working on it.
2. X1 after the search in two groups, because both change `06ha` and `13ap`. First the tests on the Gemma path, then the deletion.
3. X2 after the decision, together with Y5.
4. Y1, Y2, Y3, Y4: one commit each, by somebody who did not write the split of the turn. Y2 before `runOpenAiTurn` is split if `09` is to use it.
5. Z3 with Z4 as one slice with the notes for users.
6. Z1, then Z2, alone in their release.
7. Z6 last, after the measurements.

After every slice: `node app/build.js --check`, export limit in `unit/export-surface.test.js`, register of settings (`unit/steward-config-tier.test.js`), and the count of lines.

**Stop line.** Count when 3.4 freezes. Below 135,000: do only X1 to X4 and leave the rest. Above 137,500: this list is not enough, and the choice is the library, the time limit for old motion engines, or the number itself.

## 8. Not checked

- No deletion was tried. "Nobody calls it" comes from the syntax tree plus a search by name. A name put together at run time could escape.
- Python under `mcp`, the C# desktop program and the PowerShell scripts were searched for names only, not for dead code of their own.
- Overlaps between the unmerged branches; the real size of slices 7 to 9.
- How many users switched off one of the switches in Z3, have relation files, or have helper results from before 3.1.
- Whether own scripts of users call the relation routes.
- The motion modules (`04j*`, `04k*`), because the plan of 3.4 decides on them.
- Files with "blind" in the name were not opened.
