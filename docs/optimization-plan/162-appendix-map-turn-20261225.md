# 3.5: the largest functions of the backend, and how to cut `runOpenAiTurn`

Read on 2026-12-24. Workbench `<工作台仓库>`, branch `int/3.3`, commit `621c46557`. Every line of `runOpenAiTurn` was read, very long lines only in their first 240 to 420 characters.
Short names: `09` is `ruyi-workbench/app/src/09-workflow.js`. A bare line number means a line in `09`. 3.3 and 3.4 will move the lines, so search by name.

Marks: **[read]** seen in the code. **[ran]** counted by a small script that only parses the source (`_tmp/turn/`: `scan.js` sizes, `scope.js` variables, `locks.js` tests that quote the text, `aw.js` awaits and exits; run with `node --expose-internals`). **[guess]** my estimate. No test, server or browser was run.

---

## 0. The short version

1. **The function has 2,139 lines of code** (1954-4789, 2,836 with comments and blank lines). The gate `dev-harness/function-size.js` counts code only. **The plan should say that 1,200 means code lines as this gate counts them.** The "3,125" in the overall plan is the older count with comments, before 3.2 and 3.3 took parts out. [ran]
2. **Eight parts are the plan**: usage, statistics, waiting for tools, helpers, prompt, request, sending, one tool call with its gate. The first seven take out 1,064 lines and leave **about 1,183**: under the limit, but 17 lines to spare are used up by one bug fix. With the eighth it is **about 1,040**. [sizes ran, the lines for the new calls are a guess]
3. **No new function may have more than 300 lines**, and a factory counts with everything inside it. Prompt and request together would have 308, so they must be two. [ran]
4. **The hard part is not the size, it is 92 `let` variables shared by 62 inner functions.** 48 of them belong to exactly one part and disappear inside it. 20 more become three small state objects. 24 stay. [ran]
5. **The cut saves no lines.** It adds about 200 to 300 lines to the backend [guess]. The limit of 136,000 has to get them from somewhere else.
6. **The differential test exists only as a habit, not as a program.** The pairing test judges one version. A tool has to be built first that runs the same script through two versions of `server.js` and compares everything that can be seen (section 6). It comes before the first cut.
7. **Tests quote the text of this function: 135 matches in 43 files**, some of them by chance. Some of them run copied pieces with fixed variable names. This is the second piece of work before the first cut (section 7). [ran]
8. Three things found on the way (section 8). One looks like a real defect: a turn that fails while it is being prepared leaves the thread marked as running.

---

## 1. All backend functions over 300 lines

30 functions, 19,483 lines of code together. [ran, equal to `function-size-caps.json`]

**Ten disappear with 3.3** (slices 3 to 9 delete the files; `13u` loses this block) [read in `33/PLAN.md`]: `13u#createMigrationBackupOwner` 2,432, `13au#create` 723, `13aq#create` 605, `01ad#create` 450, `13ak#create` 449 with `executeOperation` 440 inside it, `13am#create` 406, `01ab#create` 374, `13av#create` 336, `13ah#create` 330.

The others:

| Function | Lines | What it is | For 3.5 |
|---|---:|---|---|
| `09#runOpenAiTurn` | 2,139 | the turn of a provider | **this document** |
| `13#handleApi` | 1,147 | a long row of `if (pathname ===)`, only 11 inner functions | waits for the route table (T2 in 3.4) |
| `09#runAgentWorkflow` | 1,002 | a run of helpers | natural seams, not needed for the exit: start 217, two timers 144, task pool and mail 115, loop with `runNode`, end 31. `runNode` (1051-1420) already has **298**, two below the limit |
| `13ap#create` | 905 | full-text index | a module in a wrapper, 162 inner functions, `search` 340. S1 of 3.3 touches it |
| `04kb#RuyiMotionModule` | 749 | the motion module | moves or dies with the motion plan (3.4 and later) |
| `08#runSubAgentCoreBody` | 728 | the turn of a helper | section 5. Do not cut it at the same time as `09` |
| `05#runClaudeTurn` | 719 | Claude Code | `handleNormalized` 119 is the only large part inside |
| `01#normalizeConfig` | 714 | one line for each setting | waits for the table of settings (S4 in 3.3) |
| `04jyz#create`, `decide` | 632, 360 | motion preflight | dies with old engines, after 3.5 |
| `05b#runKimiAcpTurnPrepared` | 553 | Kimi Code | `emitUpdate` 139 |
| `01k#create` | 507 | vault for keys, stays | a module in a wrapper |
| `06hc#create` | 451 | search in memories | `search` 196 |
| `13ap#search`, `11e#generate`, `04k#inspect`, `13d#decideIntervention`, `04k#answerCall`, `10#runSessionTurn`, `13s#schedulerFireOnce` | 340, 359, 352, 334, 326, 319, 302 | each just over the limit | leave them. The gate stops growth |

"A module in a wrapper" is a file, not a long procedure. Cutting it gains little.

---

## 2. The phases of `runOpenAiTurn`

[read] for the content, [ran] for the sizes (code lines).

| Phase | Lines | Size | What happens |
|---|---|---:|---|
| 0 Doors | 1954-1957 | 4 | starts itself again inside the MCP scope and the privacy scope. The first one compares `arguments[0]` **by identity**: the same object must be passed on |
| 1 Facts | 1958-2046 | 70 | wrapped `onEvent` (adds batch and trace, feeds the segments, the live tail and the context gauge), config, folder, wire protocol, model, addresses |
| 2 Words of the user | 2047-2130 | 45 | mirrors other engines' messages, repairs pairs and arguments, adds the user message, images, **first save** |
| 3 Refusal | 2131-2147 | 13 | hook `onTurnStart`; no address or no model |
| 4 Registration | 2149-2198 | 22 | baseline of the folder starts; an older turn is stopped; `reg` goes into `activeChildren` |
| 5 Tools | 2200-2320 | 74 | capabilities, skills, roles, connectors, tool directory, route of the history |
| 6 Prompt | 2321-2531 | 155 | memory check, stable part, layers, notes, budget, refresh of skills and memories |
| 7 Request | 2532-2742 | 153 | session notes, scratchpad, prepared media, `buildBodyWithLayout`, the same request for a summary |
| 8 Start | 2743-2767 | 19 | baseline is awaited, `meta`, log, watchdog |
| 9 Definitions | 2768-3607 | 670 | 40 inner functions and most of the state. **No `await` at this level** |
| 10 Before the loop | 3608-3634 | 24 | shared folder, steps handed over by the steward (`delegationPlan`), endpoint known to have no tools |
| 11 Loop | 3635-4616 | 773 | see below |
| 12 `catch`, `finally` | 4617-4642 | 20 | what was thrown; release of folder, programs, media |
| 13 End | 4644-4789 | 97 | notes, half an answer, class of the error, closing the history, usage row, then `endTurn` in `10b` |

One round of the loop:

| Step | Lines | Size | Leaves the round with |
|---|---|---:|---|
| a. Limit of rounds, interjections, background results | 3636-3659 | 21 | stop |
| b. Refresh memory, resources, skills; compaction; budget | 3660-3737 | 58 | stop (budget) |
| c. Send, with retries | 3738-3853 | 104 | stop (stopped) |
| d. Error: tools refused, too long, final | 3855-3929 | 62 | **again** (three times), stop |
| e. Take over text, ids | 3930-3951 | 19 | stop |
| f. Plan mode | 3952-4018 | 43 | next, stop |
| g. Search done by the service | 4019-4035 | 13 | |
| h. The batch of tools | 4036-4541 | 395 | next, stop |
| i. Answer without tools: limits, missing resources, self-check, waiting words, empty answer | 4542-4616 | 57 | next, stop |

- 175 `await`, 108 of them at the level of the function itself. 34 places leave a loop by `break` or `continue`. [ran]
- "again" is `iter--; continue` (3861, 3909, 3924): the same round number runs once more. `iter === 0` does something of its own at 3659 and 3751, so this must stay visible to the loop.

---

## 3. The shared state

[ran] for who reads and writes. W is written, R is read.

| Group | Variables | Written in | Read in |
|---|---|---|---|
| **Fixed after phase 5** | `session` `config` `provider` `wire` `model` `workingDir` `ctrl` `reg` `executionOwner` `bridgedRoute` `allTools` `initialTools` `toolLoading` `freezeRoute` `routeScope` `turnSaveOpts` `turnPromptAnchors` ... | - | everywhere. Safe to hand over as values |
| **Fixed, but late** | `agentWorkspace` `parentFiles` `workspaceFiles` | 3609-3611, inside the `try` | 3555, 4079, 4434, 4634. A factory made earlier must not copy them |
| **What was said** | `assistantText` | 14 places | gate and question window (4261, 4367), end |
| | `lastIterationText` `thinkingText` `stepInFlight` | e, sending (3562), end | end |
| | `selfCheckRound` `selfCheckHeld` | a, i, 2775 | sending (3561), e, end |
| | `activeProviderBatchId` | 3948 | `onEvent`, statistics |
| **How it ends** | `ok` `aborted` | 3636, 3823, 3886, 3928, 3950, 3972, 4008, 4093, and `ok` again in the end | h (4508-4517), end |
| | `errorMsg` `incompleteReason` `privacyFailureInfo` `idleAborted` `loopAborted` `steerAborted` `planRejected` `planRejectNote` | the step they belong to | end |
| **Route of this request** | `requestProvider` | 3560 (sending), 3671 (b) | usage, compaction, tool budgets |
| | `lastModelEndpoint`, `triedUrl` | sending | request, media, d |
| **Retry** | `useTools` `toolsRetried` `contextRetried` `skipAutoCompactOnce` `pendingOvershootLearn` `retiredImages` | b, d, e, h | b, c, d, request |
| **Usage** | `usageObj` `previousUsage` `usageCalls` `usageEstimated` `callInFlight` `lastEstBeforeCall`, four `est*`/`lastCtx*` | `markUsage`, `settleCallUsage`, b, c | b, c, end |
| **Prompt** | 22 variables from `sys` to `memorySnapshotInvalid` | phase 6 only, except `currentSkillEntries` (2623) and fields of `cachePrompt` (2713, 2718, 2729), both in the request | request; **outside only `budgetPromptFull`** (3680, 3686, 3896, 3913) |
| **Request** | `sessionNotesText` `scratchpadPrompt` `sessionNotesTeleDone` `cachePromptPrefix` | phase 7 | phase 7 |
| **Plan** | `planPhase` `planApproved` | f | gate, helpers |
| **Helpers** | `subagentTotal` `subagentBudgetRevision` `retryTurnTotal` `crossSessionMailCount` `delegatedRunId` `agentResultsDelivered` | helpers, 3627, 3657, 4204 | helpers, i, end |
| **Decision to end** | `resourceReminderSent` `selfCheckDone` `finalAnswerGiven` | i | i |
| **Statistics** | `econTurnEvents` `econDropped` `activeModelCallId` `econBatchToolMs` | statistics, c | statistics, h, end |

Besides the variables:
- **Shared by all turns of the process**, as maps in `09`: `layoutShadowPrevBySessionMap`, `toolSchemaNamesSentBySession`, `sentPromptPrefixByRoute`, `noToolsToldRoutes`; `failoverStickyBase` in `07`; `summaryRequestBuilders` in `10` (keyed by the session object).
- **Written on the session**: `messages`, `providerHistory`, `providerHistoryCursor`, `turnSeq`, `todos`, `mission`, `actionAudit`, `toolSchemaNames`, `toolSchemaRoutes`, `prefixCache`, `promptLocale`, `autoCompactWatermark`.

---

## 4. What is already shared with the helpers (`08`)

| Shared today | Where | Still different, on purpose |
|---|---|---|
| ids of calls, one answer for each call, check of arguments, loop guard, reminders, reads ahead | `06x` | words and limits per kind (`turn`, `subagent`) |
| tool directory, `tool_call`, ignored arguments | `06y` | the helper filters by tier and role first |
| retry frame and what counts as temporary | `04h` `withTransientRetry` | 3 against 6 tries, other pauses |
| compaction after "too long" | `10` `runForcedOverflowCompaction` | main turn saves and writes notes |
| prepared media, size of results, waiting for shared programs | `10` `ToolPreparedMedia`, `encodeModelToolResult`, `06ga` | |
| end of a turn, only for the three engines | `10b` | a helper has its own end |

**Only in the main turn:** `06z` notes, plan mode, several addresses, interjection in the middle of a batch, prompt layers, statistics.

**Written twice and close to each other** [read]. This is where lines could be saved, but every one is a change of behaviour or needs a decision, so **not in the cuts**:

| What | `09` | `08` | The difference |
|---|---|---|---|
| adding up usage | 3197-3252 | 1088-1094, 1235-1244 | `08` estimates without the calibration and knows no cache counters |
| calling a connector | 4316-4359 | 1600-1635 | `09` takes the snapshot inside the awaited part and lets the connector ask the user; `08` takes it before and never asks |
| heartbeat while a tool runs | 3105-3121 | 1048-1062 | one timer for each tool with its time; one for all without |
| card of a search done by the service | 4025-4034 | 1412-1418 | hooks only in `09` |
| pictures of tools as a user message | 4462-4465, 4508-4515 | 1661-1674 | other words, other place of the event |
| mode that counts now | 3339-3364 | 895-900, 1441-1454 | the role comes first in `08` |

After the cut both sides of the connector call are functions of about 40 lines. Then it can be judged whether one is enough.

---

## 5. The cut

### 5.1 Form

- **A cut is a factory with a list of named inputs that returns a few functions.** Its own `let` variables stay `let` variables inside it, with their names. No object that holds everything: then nobody could see any more who writes what.
- **Values that change and are used by several parts** live in three plain objects, made at the start and handed over whole:
  - `said`: `text` `last` `thinking` `step` `batchId` `selfCheck` `held`
  - `end`: `ok` `error` `aborted` `incomplete` `failure` `idle` `looped` `steered` `planRejected` `planNote`
  - `route`: `provider` `lastUrl` `triedUrl`
- **A step of the loop that can leave the round returns a word**: `'go'`, `'next'`, `'again'` or `'stop'`. Only the loop does `break`, `continue` and `iter--`.
- **Where the code goes.** `09` is one of 35 modules that need each other, and 35 is the limit. New modules therefore follow `10b`: nobody names them, they bind themselves to an object that `09` declares (say `const TurnParts = {}`), and all their references point backwards. [read] Three files, all placed after `12b`:
  - `12c-turn-prompt.js`: prompt, request
  - `12d-turn-send.js`: usage, statistics, sending, compaction after an error, class of the error
  - `12e-turn-tools.js`: waiting, helpers, gate, one tool call
  - Checked: everything these parts call is defined in `12` or earlier, with one exception, `buildModelHint` in `13`. `09` already has that edge, so `09` hands the function over. [ran]

### 5.2 The parts

Sizes are what leaves the function today [ran]. Every new function stays under 300.

| # | Part | From | Leaves | Inputs that are fixed | Inputs that change | What it returns |
|---|---|---|---:|---|---|---|
| 1 | `createTurnUsage` | 1962-1981, 3186-3252, 4736-4750 | 80 | config, provider, model, trace, `downstreamEvent` | `route` | `text(t)`, `base(tokens)`, `mark(u)`, `begin(fn)`, `settle(call)`, `snapshot()`, `observed()`, `result()`, `ledgerRow()` |
| 2 | `createTurnStatistics` with the tool hooks | 2821-2859, 2894-2981, 3743-3783, 3831-3853, 4048-4055, 4520-4538, 4751-4768 | 213 | session, config, provider, model, trace, `onEvent`, `bridgedRoute`, `toolLoading` | `said.batchId`, usage | `toolStart`, `toolEnd`, `sent`, `answered`, `batch`, `phase`, `searchBegan`, `failover`, `totalsRow` |
| 3 | `createToolWaits` | 2992-3180, 3266-3271 | 169 | session, config, owner, `ctrl`, `reg`, `onEvent`, folder, `turnGroup`, idle limit | - | `run(tc, lease, runner, interruptible)`, `lease`, `shared`, `stopped`, `touch`, `detached` |
| 4 | `createTurnHelpers` | 3291-3312, 3365-3515, 4169-4240 | 212 | session, provider, config, model, owner, `ctrl`, `reg`, roles, `bridgedRoute`, `delegationPlan`, `toolCalls` | `planApproved()`, `modeNow()` | `answer(tc, args, window)` gives `{ result, args }`; `launch(args, onEvent, true)`; `delegated()`; `resultsArrived()` |
| 5 | `createTurnPrompt` (async) | 2321-2531 | 155 | session, config, provider, model, wire, folder, `ctrl`, owner, caps, skills, tools, roles, message data, `buildModelHint` | - | `layers` (what the request reads), `budget()`, `refreshPolicy`, `refreshSkills`, `refreshMemory`, `recount`, `lastCheck()` |
| 6 | `createTurnRequest` | 2532-2742 | 153 | session, config, provider, wire, `toolLoading`, media, `temp`, `layers`, `lastCheck` | `route.lastUrl`, `useTools()`, `serverToolItems` | `build(...)`, `refreshScratchpad(phase)`; registers itself for summaries |
| 7 | `createTurnSender` | 3516-3599, 3792-3822 | 82 | provider, wire, addresses, headers, `ctrl`, `reg`, session, media, members | `said`, `route`, `files()` | `send(buildBody, mediaUrl, isTooLong)` |
| 8 | `createToolGate` and `runGatedCall` | 3324-3364, 4244-4314, 4315-4445 | 161 | session, config, provider, folder, `reg`, `ctrl`, owner, `bridgedRoute`, waits, media | `planApproved()`, `said.text`, `files()` | `modeNow()`, `allows(tier, name, args)`; `runGatedCall(tc, args, ...)` gives `{ result, args }` |
| 9 | `recoverTooLong`, `planStep` | 3863-3927, 3952-4018 | 96 | session, config, model, owner, `ctrl`, `reg` | `route`, `retry` flags, `end`, plan state | one of the four words |
| 10 | `afterAnswer`, `providerErrorClass(text)` | 4542-4616, 4692-4716 | 71 | session, config, resources | `said`, `end`, three flags | a word; a class. The second is a pure function |

**What is left** [guess for the calls, error about 40 lines]:

| After part | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Lines left | 2,068 | 1,883 | 1,723 | 1,529 | 1,392 | 1,253 | **1,183** | **1,040** | 962 | 905 |

- **1 to 8 are the plan**, 9 and 10 the reserve.
- `let` at the level of the function: 92 today, 48 leave with parts 1 to 8, 20 become the three objects. **24 stay.** RH-04 asked for at most 25. (Counted with those inside blocks and inner functions there are 135.)
- Further parts if wanted: tools of the turn (2202-2320, 74), words of the user (2047-2130, 45), tools of the directory (4131-4168, 35), budget (3695-3737, 31), record of large arguments (4466-4489, 21).
- S4 of 3.3 will delete about 38 lines in this function first (shadow counting: 2926-2941, 3099-3101, 3116-3118, 3153-3160, 4156-4164). The economy statistics themselves stay (`33/small.md`, line 212).

### 5.3 Order

Each row is released on its own. **Two commits each: first the change in place, then the move of the unchanged text.** The rules for a move are in `docs/ENGINEERING-SPEC.md`, section 4.

| Slice | Content | Why here |
|---|---|---|
| T0 | the comparison tool (section 6); helper for tests that quote text (section 7) | nothing is safe without it |
| T1 | in place: `said`, `end`, `route`; `useTools` readable by a function. No text moves | renames only, about 250 places [guess]. All later moves are then plain |
| T2 | parts 1, 2 | little contact with the rest, no effect on the request |
| T3 | parts 3, 4 | no effect on the request; time and stopping are the risk |
| T4 | parts 5, 6 | **the request itself**. Byte for byte |
| T5 | parts 7, 8 | sending and permissions. A separate person reviews permissions |
| T6 | parts 9, 10, if wanted | |

- T2 and T3 can be done by two people, since they touch different lines. T4 and T5 must follow each other, because sending calls the memory refresh and the request builder that T4 makes.
- **Start when the 3.4 branches are in.** M1 and L3 of 3.4 change `09` too. Of the open 3.3 branches only `w33-unread` and `w33-words-wip` change `09`, both outside this function (1712-1737). [ran, `git diff`]
- Do not touch `08` in the same slices.

### 5.4 What breaks silently

All [read]. Each line is a rule for the reviewer.

1. **`session.providerHistory` is replaced, not only changed** (3889, and `10:4805` in `maybeAutoCompact`). Never keep it in a constant of a factory. `createToolBatchLedger` may, because it lives for one batch.
2. **`requestProvider` is read when the usage arrives**, not when the request starts: `streamWithFailover` sets it at 3560 for each address. Usage gets `route`, never a copy.
3. **The size for the estimate is a function on purpose** (3691, 3785). Compaction changes rows in place. `settleCallUsage` (3827) must stay before `runForcedOverflowCompaction` (3875).
4. **In the request there is no `await` after line 2619.** The last check of skills and memories (2622-2627) must happen in the same breath as the building. An `await` in between could send a skill that the user has just switched off.
5. **From 2157 to 2196 there is no `await` either**: an older turn is stopped and this one registered in one go. The order "the user message is saved, then registered" (2129, 2196) is the other half.
6. **What starts early is awaited in the old order** (2203-2220). The first step that fails decides the error. Memory check starts only after skills and roles, because it writes.
7. **`stepInFlight` must survive an exception.** A stream that breaks throws, and the end keeps half the answer (4667). It cannot be a return value of `send`.
8. **`args` changes during a call**: input edited in the permission window (4313), privacy (4339, 4361, 4377, 4397), address of a message (4178). The card shows the changed ones. So `{ result, args }`.
9. **The lease can change hands while a connector asks the user** (`hold`, 4255, 4262). Pass the object, not the token. The mode is judged again after waiting (4256).
10. **Order inside `settleToolCall`** (2984-2990): card, result, list, hook, then the row in the history.
11. **Some variables are used by functions that stand above them**: `serverToolItems` (2806) and `useTools` (3281) in the request (2727, 2741), `lastEstBeforeCall` (3284) in `markUsage` (3220), the `ttb*` values (3267) at 3090. In a factory they would be read too early.
12. **`onEvent` is replaced at 1985.** Everything gets the new one, except the context gauge and `toPage` at the end, which use `downstreamEvent`.
13. **`finally` has an order** (4631-4641): the folder is released only after abandoned tools have ended, then programs, then media. A failure of the media can still turn `ok` to `false`.
14. **The four maps of the process** (section 3) stay in `09` or move together with their only user. Two copies would mean a wrong memory of what was sent last.

---

## 6. Holding each step: old against new

### 6.1 What exists

- `unit/tool-batch-pairing.test.js` [read]: random batches with a seed (size, kind of call, repeated or missing ids, loop, interjection, Stop), a service in the same process, and a strict judge of every request. **It checks one version against a rule. It does not compare two versions**, and it looks only at requests and doubled cards.
- `lib/server-internals.js` loads any `server.js` with its inner names. `RUYI_TEST_SERVER_JS` points it to another file, and `transform` replaces the text while the file name, and with it the folder for resources, stays.
- `unit/turn-end.test.js` records the steps of an end in their order. Its `plain()` shows how times and ids are taken out.
- In 3.3 the comparison of old and new was done by hand and found two real defects that more than 60 tests had missed (note `ruyi-refactor-old-new-differential`). The program was not kept in the repository. I looked for it by name and in the history. [ran]

### 6.2 What to build (T0): `dev-harness/turn-differential.js`

1. Take the old product with `git show <commit>:ruyi-workbench/app/server.js` and load it through `transform`. **One child process for each version**, because `server.js` keeps state in the process. Data folders with names of the same length, since the length of a path counts in the estimates.
2. Play the same script on both: the generator of the pairing test, moved to `lib/`, plus the fields in 6.3.
3. Record, in order: **the raw bytes of every request**, its address and headers; every event; every hook; every `logEvent`; every permission and question; the saved session; the usage row; changed files.
4. Take out only what must differ: time, port, folder, and random ids. **Ids are renamed in the order of their first appearance**, so a swapped or doubled id still shows. Compare log rows of reads that run at the same time without their order.
5. Fix the clock and `Math.random` in the child. The user message contains the minute (2108). Let the clock advance at each request, not at each call of `Date.now()`: a cut may ask for the time more or less often. [guess that all waits accept this; try it first]
6. Print the seed, the first difference and the script.

Three checks of the tool itself, before it is trusted:
- **Old against old: no difference** in 500 cases. Otherwise something random is left.
- **Spoiled copies must be caught**: one extra space in the prompt; history row before hook; `requestProvider` copied at the start; an `await` before the last skill check together with a revoked skill; `iter--` left out; one estimate after instead of before compaction. Six copies, six findings.
- **Coverage**: measure in the old version (`node:inspector`, precise coverage) that the lines being moved were run. **A line that no case has run is not held by this test.** List such lines in the commit.

### 6.3 What the scripts need, for each part

The pairing test uses only the chat protocol, full permissions and a plain thread.

| Part | Extra cases | Tests that stay responsible for time and stopping |
|---|---|---|
| 1 Usage | with and without usage frame, Anthropic names, cache counters, stop in the middle, two addresses | `economics-report`, `provider-turn-failure-surface` |
| 2 Statistics | more than 12 rounds (sampling), more than 400 events, search then load then call | `economics-shadow.e2e`, `unit/econ-calibration` |
| 3 Waits | tool that hangs, interjection and Stop while waiting for a lease | `long-tool-liveness-steer`, `steer-interrupt`, `turn-stop-supersede`, `shared-resources`, `thread-workspace-concurrency`, `budget-guard`. The comparison cannot judge timers |
| 4 Helpers | run in front and in background, limit per turn, every refusal, `stop`, `resume`, `retry_node`, `merge`, mail between threads, `delegationPlan` | `agent-mode-v2`, `thread-relay-nested` |
| 5, 6 Prompt, request | **3 protocols x 2 layouts x thread of the person and of the steward**; memories, one of them changed or expired during the turn; skill switched off during the turn; notes, scratchpad; vision on and off; compaction in the middle; interjection; second turn; change of model and back; two languages; privacy on | `prefix-layout`, `session-notes-inject`, `session-scratchpad`, `provider-wire-anthropic` |
| 7 Sending | two addresses, 429 with a waiting time, 503, broken connection before and after the first word, web page instead of an answer | `failover.e2e`, `stream-idle-recovery` |
| 8 Gate, call | every mode, allow, deny, changed input, mode changed while waiting, rule "always", grant used up, tool switched off, question to the user, false connector with a question, relative path | `session-permission-mode`, `permission-mode-change-settles`, `autonomy-pause` |
| 9, 10 | too long at once and after a large result, plan approved with and without a note, plan refused, self-check, missing resource, empty answer, cut answer | `context-recovery`, `plan-mode`, `self-check` |

- **Thread of the steward and of the person run through the same table.** That is the rule of the user, and the function asks `isStewardTurn` in 20 lines.
- Never mentioned in any test today [ran, searched by name]: the skipped rest of a batch (`loop_skipped`), a tool left behind after Stop (`tool_abandoned_on_stop`), a used grant (`autonomy_grant_consumed`; `autonomy-grant.e2e` only reads the text). These need cases before their part moves.

### 6.4 What stays afterwards

The comparison is a tool for whoever makes the cut and for the reviewer, not a gate: the old version is gone after the release. In CI remain the pairing test, `turn-end`, and the new cases as ordinary tests. Each commit says: base, number of cases, seeds, lines not run, differences (must be 0).

---

## 7. Tests that quote the text

[ran] `locks.js` compared the patterns in `dev-harness` with the text of the function: 135 matches in 43 files (general patterns among them match by chance). Three kinds:

1. **Search the whole `server.js`** (`runtime-optimization.static` alone has 38). They survive a move of unchanged text, and break when a name changes. `T1` breaks some: `requestProvider` in `prompt-snapshot.static:146-147`, `local-context-window:495`.
2. **Read only `09` or cut out `runOpenAiTurn`**. They break with the move: `meta-guard` (109-137), `agent-mode-v2.static` (90-102, 169), `unit/local-context-window` (478-495), `unit/session-turn-superseded-save` (126-132), `architecture-contract-snapshots.static:32`, `software-engineering-prompt.static` (96-102), `ec-d-closure.static:64`, `turn-narrative.static:75-76`, `unit/neutralize-fence-tag:104`, `prompt-snapshot.static:128`. `session-save-census` counts `saveSession(` per file: `09` has 10 today.
3. **Cut out a piece and run it with variables of the same names**: `unit/provider-wire-anthropic` (149-200 and 834-900: `renderPromptLayers`, `refreshCachePromptScope`, `buildBodyWithLayout`, `prepareSessionNotesPrompt`, `streamWithFailover`) and `thread-relay-nested.static:33-39` (`launchOrchestrateFromTurn`, cut at the comment `// v1.0-S6` behind it).

For kind 2: a helper `dev-harness/lib/turn-source.js` that returns the function plus the three new files. Do it in T0 with the function alone, so later slices change one list. For kind 3: call the new factories directly instead. That is better than today, because the names are then real inputs.

Also to update with each move: `privacy-m1/egress/manifest.json` and `docs/architecture/privacy-egress-inventory.*` name `runOpenAiTurn` as the place of `openAiStreamOnce` (part 7) and of two harmless `exec` calls; `manifest.json`, the dependency graph, `facts.json`, and `function-size.js --write` so that the cap falls.

**After the last slice set the cap to the real number.** The gate then keeps it there.

---

## 8. Found on the way

None of these belongs in a move. Each is its own small commit.

1. **A turn that fails during preparation probably leaves the thread "running".** `reg` is registered at 2196. The `try` that cleans up begins at 3608. In between, skills (2227), roles (2232) and the memory check (2338) may throw on purpose. `activeChildren` is emptied only at 4718 and in `stopSession` (`04:4017`); `runSessionTurn` empties `turnSettlers`, but not this map. The list of threads and the wake-up of a thread ask `activeChildren` (`13d:64`, `10:5502`), so the thread would look busy until the next message or a Stop. [read, not run: write the test first]
2. `turnTodos` (2991, 4390) is written and never read. [ran]
3. (Passage left out.)

---

## 9. Not known

1. How long the comparison takes, and how many cases are needed. Nothing was run.
2. The number of lines left (5.2) rests on my estimate of the calls. Count after T2 and correct the table.
3. How many lines the backend grows. My 200 to 300 come from ten headers, ten calls and three file heads.
4. Whether a fixed clock is accepted by all waits in the process.
5. Line numbers and some sizes after 3.3 and 3.4. Repeat `scan.js` and `scope.js` at the start; they need only the new file.
