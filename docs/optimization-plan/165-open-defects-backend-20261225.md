# 165 · Open defects of the server

Date: 2026-12-25 · checked against `6c6efc9c6` of `int/3.3` (the commits after it, up to `d8d7bd5c2`, change none of these points)

This is what is still open from a search for defects in the server and in the parts of the page and the desktop program that belong to it. The search was made on 2026-12-24 on `int/3.3` (`621c46557`); every finding was confirmed by a second reader, and 180 points remained after merging. Most of the first part has been repaired since. For this document each remaining point was compared with the source at the commit above by reading: either the place is unchanged, or the repair is not there. Nothing was run again for it. The numbers are those of the original list, so there are gaps. The list is not complete: points that are handled elsewhere are not in it.

| Part | Open |
|---|---|
| Rest of 3.2.1 | 1 |
| 3.3, part one | 70 |
| 3.3, part two (minor) | 49 |
| Later | 9 |
| **Together** | **129** |

## How to read it

- **Order:** by what it costs the person, the worst first. In the first part of 3.3 the points are also grouped by kind.
- **未核实** in a title: it could not be settled by reading whether, or how far, the point is still open. These are 15, 58, 67, 100, 117, 118, 139.
- **State** says what has been repaired already, if only a part is left. These are 15, 48, 58, 84, 157, 161; 67, 100 and 139 have changed as well.
- **Places:** a file without a folder is in `ruyi-workbench/app/src/`, `js/` is `ruyi-workbench/app/public/js/`. Line numbers are those of `621c46557`. They have moved, so go by the function name.
- **Size** is the program without tests and texts. Changed texts are needed in both languages, in `public/locales` and in `docs/i18n/locales`.
- **Tests** are in `dev-harness/`. "New" means that the file does not exist yet. A new test must fail on the unrepaired `server.js`.
- **Not shown by anybody so far:** 67 and 117 in a browser, 118 with a real subscription, 76 with a real Claude turn.

## Points by file

One person per row can work without meeting the others. Some points need a few lines in a file of another row ("Files" in the point names them).

| Files | Points |
|---|---|
| `02`, `13e`, `13ap`, `13as` | 45, 68, 100, 102, 155 |
| `11`, a few lines in `02` | 46, 61, 78, 79, 120, 124, 125, 132, 133 |
| `12`, `06g`, `13d`, `12b` | 108 |
| `08`, `09` | 57, 58, 63, 64, 69, 71, 80, 97, 121, 122, 123, 142 |
| `10` | 49, 59, 72, 73, 88, 126 |
| `05`, `13af`, `07` | 74, 76, 77, 106, 119, 127, 137, 145 |
| `05b`, `06b` | 44, 75, 87, 128, 134, 135, 136, 174 |
| `04-permission-runtime.js`, `01-config.js`, `04f` | 81, 103, 104, 105, 141, 143, 144 |
| `13i`, `13m`, `13q` | 47, 86, 89, 90, 91, 92, 150 |
| `13k`, `13l`, `13n`, `13o`, `13p` | 52, 65, 66, 93, 95, 118, 129, 147, 149, 151 |
| `13s`, `13t`, `quiet-card.js`, `06x` | 48, 53, 54, 55, 94, 140, 152 |
| `03a`, `01h` | 56, 60, 171, 180 |
| `04i*`, `04h` | 70, 110, 111, 175 |
| `04-visual-pipeline.js`, `11e`, `13b`, `13br`, `13be` | 62, 82, 83, 84, 114, 138, 156, 165, 170 |
| `04k`, `04jg`, `04jy*`, `components/voice` | 115, 116, 166, 167, 168, 169, 177, 178, 179 |
| `06d` | 98, 99, 153 |
| `13-http-router.js`, `06`, `agent-roles.js`, `playbook-reuse.js` | 96, 107, 130, 157, 164, 173 |
| `13u`, `13bo`, `13c`, `Manage-Overlay.ps1`, `RuyiDesktop.cs` | 109, 158, 159, 160, 163, 172, 176 |
| page only | 67, 117, 139, 146, 148, 161 |

## Decisions that are open

| Point | Question | Advice |
|---|---|---|
| 74 | Stop sending old messages again to Claude Code? | Yes. The reason for it does not hold for the installed version: a missing conversation is reported as an error. |
| 76 | May cards appear in Smart auto for Claude Code? | Yes, only for risky actions. Otherwise some models can do nothing at all. |
| 118 | Does an estimated price count against the daily limit? | No. Show it, but do not stop work with it. |

---

# Rest of 3.2.1

### 15. Undo of a file on the card of an imported thread (rest of 15) · 未核实
important
- **State:** The main fault (undo of the last sentence removed most of an imported thread) is repaired.
- **Open:** Undo of a file on an *imported* card should find no entry. This was not run again after the repair.
- **Place:** `02-session-store.js` (`createSession`, `rewindSessionArtifactContents`) · **Test:** `unit/surface-hardening-w2.test.js`

---

# 3.3

## Part one: first

**Something is lost, overwritten or done against your word**

### 44. Kimi destroys é, ü and ß in an older text file and reports success
important
- **Steps:** A Windows-1252 file with "Café Müller, Straße". Kimi changes one number in it. All three letters are gone in the whole file.
- **Place:** `05b-kimi-bridge.js` 1775 (`handleKimiAcpFsRequest` reads everything as UTF-8)
- **Repair:** Read with `FileTextIo`, which knows UTF-16 and GBK. If the text cannot be read without loss, refuse.
- **Test:** `file-text-encoding.e2e.js`: the same files through the Kimi way
- **Size:** 12 lines · **Files:** `05b`

### 45. The pin, the folder and "the steward watches this" are taken back if the turn runs three minutes longer
important
- **Steps:** Pin a thread during a long turn. After the turn the pin is gone. "Clean up history" then deletes the thread.
- **Place:** `02-session-store.js` 2330 (`updateSessionMeta`)
- **Repair:** When the wait ran out, write the same change once more after the turn has ended.
- **Test:** `unit/session-mutate.test.js` with a short wait
- **Size:** 15 lines · **Files:** `02`

### 46. A command goes on after you deleted the thread or took the turn back
important
- **Steps:** A converter runs in the background. Delete the thread, or undo the turn with its files. It goes on writing files, up to 24 hours. After a deletion nothing in Ruyi can stop it.
- **Place:** `02-session-store.js` 2543 and 7431; `11-native-tools.js` (`shellSessions`)
- **Repair:** Store the turn in the shell's entry. Two calls through `EventStreamHooks.backgroundShells`: stop all of a thread, stop those of the turns taken back.
- **Test:** `shell-session.e2e.js`, `rewind.e2e.js`
- **Size:** 25 lines · **Files:** `02`, `11`

### 47. If you write to the steward while it acts, the same event is handled twice and a thread is opened twice
important
- **Steps:** A thread finishes, the steward opens the next one. In that second say something to it. After your answer it handles the event again.
- **Place:** `13q-steward-runner-turn.js` 131 and 306
- **Repair:** Set `entry.committed = true` right after the check in 306. Push events back only if the turn is not committed; the same in `stewardResetConversation`.
- **Test:** `unit/steward-runner-races.test.js`: a sentence during the actions
- **Size:** 5 lines · **Files:** `13q`

### 48. A reminder without an open window, or with the steward off, is never shown (rest)
important
- **State:** Both views show a due reminder, and one that falls into quiet hours is shown afterwards, as long as the page is open.
- **Steps:** Reminder at 15:00, and the window is closed or the steward is off. It is never shown, also not later.
- **Repair:** At the start read the reminders after the last seen number. Write the row also when the steward is off. The same way carries "missed" and "switched off after three failures".
- **Place:** `quiet-card.js`, `13t-steward-schedule.js` 432 (`schedulerInboxAppend`) · **Test:** `scheduler-steward.e2e.js`, `quiet-card.browser.e2e.js` · **Size:** 40 lines · **Files:** these two

### 49. A thread you stopped starts again by itself after a restart
important
- **Steps:** Press Stop. A helper finishes later. Start Ruyi again within 6 hours: the thread begins a new paid turn.
- **Place:** `10-context-governance.js` 5575 (`runAgentWake`)
- **Repair:** At the start, skip a thread whose last turn was stopped (`stewardLastTurn.aborted`, which is on the disk). Keep a mark in the head for turns taken back.
- **Test:** `agent-wake.e2e.js`
- **Size:** 12 lines · **Files:** `10`, `02`

### 52. The steward says "handed over", but the sentence is lost because the thread's service was removed
important
- **Place:** `13k-steward-threads.js` 769 (`stewardLaunchTurn`)
- **Steps:** Delete a service. Tell the steward to pass a sentence to a thread that used it. Nothing arrives, and nobody says so.
- **Repair:** Wait for the event after "session" (at most 1.5 s) for every relay, as for your own sentences. Put the error into the answer.
- **Test:** `steward-relay-channels.e2e.js` · **Size:** 8 lines · **Files:** `13k`

### 53. A one-time task is lost when its thread is busy at that minute
important
- **Steps:** "Only once, today 15:00, in this thread." At 15:00 you are talking there. It is skipped, has no next time and never runs. The history says "the next run follows the plan". Run and seen.
- **Place:** `13s-scheduler.js` 1147 and 1187
- **Repair:** If the plan has no next time and the grace period is not over, try again in 5 minutes. After that send the notice "skipped".
- **Test:** `unit/scheduler-review-fixes.test.js` · **Size:** 12 lines · **Files:** `13s`

### 54. A laptop that wakes before its network loses the run, and the task switches itself off on the third morning
important
- **Steps:** Daily task at 09:00. Open the laptop at 10:00; the network needs 8 seconds. The run fails at once and the day is used up. After three such mornings: "switched off after three failures".
- **Place:** `13s-scheduler.js` 1177 to 1187
- **Repair:** For "network_down" without effects, do not count a failure, and try again in 5 minutes within the grace period.
- **Test:** `scheduler.e2e.js` · **Size:** 8 lines · **Files:** `13s`

### 55. If the task file is held when a run ends, the task counts as "running" until Ruyi is restarted
important
- **Steps:** A daily task runs. In the moment it ends, a backup program holds `tasks-v1.json`. From then on the task never starts, and "run now" says "already running".
- **Place:** `13s-scheduler.js` 1172
- **Repair:** Try the closing step again with growing pauses. If it still fails, keep it in memory and let every tick try it.
- **Test:** `scheduler-crash.e2e.js` with a held file · **Size:** 30 lines · **Files:** `13s`

**Threads that no longer answer**

### 56. With protection on, one setting such as `TOKENIZERS_PARALLELISM=false` in a connector stops every message in every thread
important
- **Steps:** A connector, even a switched-off or imported one, has this variable. Every message is refused with "this content …". The connector is not named.
- **Place:** `03a-privacy-gateway.js` 172 (`secrets`)
- **Repair:** Do not learn plain switch words (true, false, none, user, text …) as secrets; `01h` already has the two lists.
- **Test:** `unit/privacy-config-health.test.js` · **Size:** 6 lines · **Files:** `03a`, `01h`

### 57. A refused message refuses all later ones, too
important
- **Steps:** Protection "enhanced", paste 2,600 rows with phone and e-mail: refused. "你好": refused, and so on, until you undo the pasted message. Nothing says that this helps.
- **Place:** `01h-privacy-core.js` 754; the row stays in `providerHistory` (`09`)
- **Repair:** If a turn ends with a limit before its first request, take the row out of `providerHistory` again. It stays on the page.
- **Test:** `unit/refused-then-hello.test.js`: one more kind · **Size:** 10 lines · **Files:** `09`

### 58. With protection on, a thread with an old picture cannot be exported (rest) · 未核实
important
- **State:** Messages go out again: an old picture that may not be sent becomes a line of text (`VisualPipeline.sendWithoutOldPictures`, `unit/refused-then-hello.test.js`).
- **Open:** Export of such a thread as md or html was refused, too. No change was found for the export; not run again.
- **Place:** `13ab`, `03a-privacy-gateway.js` 990 · **Repair:** Replace old raw pictures by the existing line of text (`VisualPipeline.compactMedia`) in the export.
- **Test:** `unit/refused-then-hello.test.js` · **Size:** 8 lines · **Files:** `13ab`

### 59. A long thread with many folder listings is refused, and so is compacting it
important
- **Place:** `03a-privacy-gateway.js` 949; `10-context-governance.js` (`runProviderCompact`, `runAutoCompaction`)
- **Steps:** Protection on, model with a large window, 40 folders of 200 files listed.
- **Repair:** Fold old tool results before the check in the compaction. Compact automatically from 35,000 parts on.
- **Test:** `unit/privacy-history-quarantine.test.js` · **Size:** 20 lines · **Files:** `10`

### 60. After about 7,000 protected values a thread is dead until the restart; the steward has no way out
important
- **Steps:** Protection "enhanced". Let the AI read four customer lists of 1,000 rows in one thread. From the fourth on, every message is refused.
- **Place:** `03a-privacy-gateway.js` 271, `01h-privacy-core.js` (`issue`)
- **Repair:** Count the size of the table and stop with the clear message `mapping_limit` before it can no longer be stored. "New conversation" of the steward starts an empty table.
- **Test:** `unit/privacy-core.test.js` · **Size:** 20 lines · **Files:** `01h`, `03a`, `13q`

### 61. With protection on, the AI can read no more files after 8 MB or 128 files in one turn, and a search fails without a reason
important
- **Steps:** One matching file over 1 MB is enough: "Privacy source scan did not complete."
- **Place:** `11-native-tools.js` 1734, `03a-privacy-gateway.js` 1315
- **Repair:** Skip a file that is too large and name it; return what was found. Do not count the same text twice. Tell the model the limit and what to do.
- **Test:** `unit/privacy-file-read.test.js`, `unit/file-search-partly-read.test.js` · **Size:** 25 lines · **Files:** `11`, `03a`

### 62. One picture that the service refuses blocks the thread
important
- **Steps:** Attach a `.bmp`, an empty `.png` or an iPhone photo named `.jpg`. HTTP 400. "Forget the picture, what is 1+1?" – 400 again.
- **Place:** `04-visual-pipeline.js` 61 (`buildUserContentParts`)
- **Repair:** Send only real PNG, JPEG, GIF and WebP. Turn BMP into PNG with the existing scaler; replace the rest by a line of text. The same check in `fitRetainedImages`, so that blocked threads work again.
- **Test:** `unit/visual-image-payload.test.js` · **Size:** 25 lines · **Files:** `04-visual-pipeline.js`

### 63. After Claude declines one question, every later message is declined
important
- **Steps:** Ask a biology or security question that the safety check declines by mistake. Then "what is 1+1?": declined, too.
- **Place:** `04i-provider-anthropic.js` 671; the row stays in `providerHistory` (`09`)
- **Repair:** If the turn ran no tool, replace the row in the history by a neutral note. Give the case its own text: "left out of the following messages; rephrase it or choose another model".
- **Test:** `unit/provider-wire-anthropic.test.js` · **Size:** 20 lines · **Files:** `09`, texts

### 64. After one short fault of the main address all threads stay on the backup address, even if that one refuses
important
- **Steps:** A service with a backup address. The main one answers 502 once. Later the backup has no such model (404): every message fails, although the main address works.
- **Place:** `09-workflow.js` 3540 (`streamWithFailover`), `07-autonomy.js` 2215
- **Repair:** On 401, 403, 404 or 429 of the remembered address forget it and ask the main one. Forget it after 5 minutes anyway.
- **Test:** `failover.e2e.js`; its case 3 stays · **Size:** 20 lines · **Files:** `07`, `09`

### 65. Five threads that wait for your answer block all others, and the page does not say why
important
- **Steps:** Five threads stop at a question overnight. Write in a sixth: "等待资源：steward:slot", until one of the five is answered.
- **Place:** `13n-steward-arbiter.js` 219 (`stewardArbiterBlocked`)
- **Repair:** Do not count a thread that has an open question or permission. It keeps its folder.
- **Test:** `thread-arbiter.e2e.js` · **Size:** 15 lines · **Files:** `13n`

### 66. A thread in a network folder that does not answer freezes all of Ruyi for 21 seconds
important
- **Steps:** A thread works on `\\server\share\…`, the VPN is off. Send a message. For 21 seconds nothing works in any thread, not even Stop.
- **Place:** `13n-steward-arbiter.js` 113, `02-session-store.js` 5947 (two synchronous `realpathSync.native`)
- **Repair:** One shared helper: for `\\…` compare the text of the path only; for others an awaited `realpath` with 1.5 s, before the turn is registered.
- **Test:** `unit/unc-and-traversal-gates.test.js` · **Size:** 25 lines · **Files:** `13n`, `02`

### 67. Five threads started in one window use up the browser's connections: Stop and Allow no longer leave the page · 未核实
important · **read only.** Settle it with one look at five slow turns.
- **State:** `js/long-connections.js` now counts the long connections over all windows, and a turn that is only followed waits for a free one. A turn that is started in the window still opens its own connection in any case and keeps it to the end.
- **Steps:** Start five long turns in one window. In a sixth press Stop, or Allow. The request does not leave the page until one turn ends.
- **Place:** `js/chat-stream-runtime.js` (`holdLine`), `js/long-connections.js` (`hold`)
- **Repair:** Keep the stream only for the thread on the screen and one or two others; follow the rest over the event stream. As a first step, `stopTurn` ends its own stream before it asks.
- **Test:** new browser case with six threads · **Size:** 60 lines · **Files:** `chat-stream-runtime.js`

### 68. A permission request vanishes when its file is held for a moment, and the thread waits for ever
important
- **Steps:** A thread waits for a permission. A scan program holds its file for 0.4 s while you press Allow: "no longer waiting", and the card is gone for good.
- **Place:** `02-session-store.js` 761 (`readInterventionsWithMeta`), `13d` (`decideIntervention`), `13e`
- **Repair:** Pass read errors on instead of an empty list; answer 503, the page already keeps the card then. Do not store the empty slice as good.
- **Test:** `interventions-persist.e2e.js` · **Size:** 25 lines · **Files:** `02`, `13d`, `13e`

**Paid work is lost, or a wrong statement is made**

### 69. After sleep, every running turn and every helper is ended as "silent for 600 seconds"
important
- **Steps:** Close the laptop for more than ten minutes during a build.
- **Place:** `05-claude-engine.js` 769, `05b` 2632, `09-workflow.js` 640, 582, 909 and 2754
- **Repair:** One small helper that notices a late tick and adds the gap to the last sign of life; use it in all places. In wait nodes, look at the condition first and at the limit after it.
- **Test:** `agent-deadlock-watchdog.e2e.js`, `unit/idle-cut-is-failure.test.js`, clock one hour ahead · **Size:** 35 lines · **Files:** `00` or `07`, `05`, `05b`, `09`

### 70. A slow local model is broken off after 5 minutes, asked four times and called "network down"
important
- **Steps:** Ollama on an ordinary computer, long thread, silence limit set to 60 minutes. After 5 minutes: "连接中断", four times the same request, then an error.
- **Place:** `04h-provider-http.js` 94 (plain `fetch` with undici's 300 s)
- **Repair:** Give the request its own dispatcher without these two limits, so that the setting for silence counts. Do not repeat `UND_ERR_HEADERS_TIMEOUT`.
- **Test:** `unit/transient-retry.test.js` · **Size:** 15 lines · **Files:** `04h`, `07`

### 71. The hidden self-check after an answer makes a good turn fail, asks for a refused write, or hides that the answer was cut off
important (parts of it minor)
- **Steps:** (a) A report is written and shown; the hidden extra request gets a 402: the turn counts as failed. (b) You refuse a write; a second card asks for it again. (c) An answer stops in the middle; the list shows "自检通过。"
- **Place:** `09-workflow.js` 4573 to 4607 and 4728
- **Repair:** If its request fails, end the turn as good and take its order out of the history. Do not start it when the answer was incomplete, or when nothing was really written (refused calls, `todo_write`, `scratchpad_write`, reading tools).
- **Test:** `self-check.e2e.js`, three cases · **Size:** 25 lines · **Files:** `09`

### 72. The first long message of a thread is replaced by a summary, and its question is not sent
important
- **Steps:** Local model, paste 29,000 characters with a question at the end.
- **Place:** `10-context-governance.js` 4128 (`CompactionPlan.create`)
- **Repair:** Never drop the last user row. If it still fits, do not compact. Otherwise end with its beginning and its end.
- **Test:** `unit/context-governance-fallback.test.js` · **Size:** 20 lines · **Files:** `10`

### 73. "Compact" throws away what Claude Code did since the last turn of the service
important
- **Steps:** Some turns with a service, some with Claude Code, back to the service, press "compact". The next answer knows nothing of what Claude Code did.
- **Place:** `10-context-governance.js` 4748 (`runProviderCompact`)
- **Repair:** Copy the missing turns into the history first (`syncProviderHistoryFromDisplay`), and set the mark to what was copied.
- **Test:** `provider-compact.e2e.js`, `e3-engine-switch-continuity.e2e.js` · **Size:** 12 lines · **Files:** `10`

### 74. Claude Code forgets the conversation after a turn with another service, and sends 24,000 old characters again in every other turn
important. Do both together.
- **Steps:** (a) Claude Code, one turn with DeepSeek, back to another Claude model: it has forgotten the beginning. (b) Any long Claude Code thread: from turn 7 on each message carries about 24,000 old characters.
- **Place:** `05-claude-engine.js` 297 to 316 and 1155
- **Repair:** Send the short tail only if `--resume` is really used; otherwise the whole conversation. If it is used and no other engine came between, send no copy. The retry builds the text anew. If Claude reports another session, send the copy next time. `claude-context-continuity.e2e.js` 111 to 117 pins the copy.
- **Test:** that file and `e3-engine-switch-continuity.e2e.js` · **Size:** 30 lines · **Files:** `05`

### 75. A command that Claude Code or Kimi Code leaves running ends with the answer, although the answer says it goes on
important
- **Steps:** "Start the dev server." "It runs at localhost:5173." Nothing is there. With Kimi the command sometimes goes on without an owner.
- **Place:** `05-claude-engine.js` 1071 and 464, `05b-kimi-bridge.js` 2858, `06b-prompt-registry.js`
- **Repair:** First the truth: both engines are told that such a command ends with the turn. For Kimi add a visible note with the commands that were ended. Later: let `shell_start` work for both.
- **Test:** `engine-env-brief.static.e2e.js`, `kimi-agent-cli.e2e.js` · **Size:** 30 lines · **Files:** `06b`, `05b`

### 76. In Smart auto, Claude Code with Haiku 4.5, Sonnet 4.5 or Opus 4.5 refuses every write, and no card appears
important
- **Steps:** New installation, Claude Code with Haiku 4.5. "Change this file." Claude says it needs permission, and no card ever comes.
- **Place:** `05-claude-engine.js` 66 (`buildArgs`)
- **Repair:** Pass the permission tool in this mode, too. The service behind it already lets harmless actions through without a card.
- **Test:** `unit/agent-cli-adapters.test.js` (pins the old arguments), `claude-permission-bridge-mode.e2e.js` · **Size:** 3 lines · **Files:** `05`

### 77. A tool of Ruyi that works longer than ten minutes ends the Claude Code turn
important
- **Steps:** Claude Code calls a component that converts for 12 minutes. After 10 minutes: "no progress for 600 seconds". The work is lost.
- **Place:** `13af-internal-mcp-relay.js` (`dispatch`), `05-claude-engine.js` 769
- **Repair:** While the call runs, mark the turn as active every 15 seconds. Each tool keeps its own limit.
- **Test:** `long-tool-liveness-steer.e2e.js` · **Size:** 8 lines · **Files:** `13af`, `07`

### 78. A background command with `2>&1` stops at the first warning and counts as failed; robocopy always counts as failed
important (parts of it minor)
- **Steps:** "Run the training in the background with a log." Python prints one warning to stderr, and the job is dead.
- **Place:** `11-native-tools.js` 491 (`shellStart`)
- **Repair:** Run it the way `powershell_run` does: a temporary `.ps1` with BOM, `-File`, and the same ending. Setting "Continue" alone is not enough; the error texts then get lost.
- **Test:** `shell-session.e2e.js`; `unit/console-output-decoding.test.js` 137 pins the old line · **Size:** 35 lines · **Files:** `11`

### 79. A program in an interactive shell is ended after 30 minutes, although it works
important
- **Place:** `11-native-tools.js` 819 · **Steps:** Training or ssh in a shell, nobody asks for 30 minutes.
- **Repair:** Skip entries that `SharedResources.shellBusy` calls busy. · **Test:** `shell-session.e2e.js` · **Size:** 2 lines · **Files:** `11`

### 80. A correction you give a running helper is forgotten when the helper starts again
important
- **Steps:** Give a running helper a correction. Confirmed. The service answers 503 a few times. The helper recovers and works without the correction.
- **Place:** `08-agent-runs.js` 1336 (`drainInbox`, save point)
- **Repair:** Keep the sentences since the last save point and add them after a restore. Keep your own sentences on the helper for a new attempt.
- **Test:** `unit/subagent-savepoint-fidelity.test.js`, `agent-steer-node.e2e.js` · **Size:** 25 lines · **Files:** `08`, `09`

### 81. After Stop during a connector's call, the thread says "interrupted by your new words", not "may have happened"
important
- **Place:** `04-permission-runtime.js` 2339 and 1935 · **Steps:** Stop while a mail is being sent through a remote connector, then "go on".
- **Repair:** Change both sentences: the request was sent and may have been carried out; check first. · **Test:** `unit/mcp-managed-cancellation.test.js` · **Size:** 4 lines · **Files:** `04`

### 82. Stop loses the number of a paid video job
important
- **Steps:** Ask for a video that takes longer than a minute. Press Stop within the first minute, then "go on". A second paid job is sent; the first is never fetched.
- **Place:** `11e-media-generation.js` 533 (`videoJob`), `09-workflow.js` 3130
- **Repair:** `11e` reports the number as soon as it has it; `09` writes it into the stopped row, with "fetch it with taskId".
- **Test:** `media-generation.e2e.js` · **Size:** 25 lines · **Files:** `11e`, `09`

### 83. A finished, paid picture is thrown away when its download fails once
important
- **Steps:** The picture service answers with a link, and the connection to its storage drops once. "generation_failed": no picture, no link, but paid.
- **Place:** `11e-media-generation.js` 361 (`readAsset`)
- **Repair:** Try three times. Then say "the picture was made and billed", and write the link into a small file beside the target.
- **Test:** `media-generation.e2e.js` · **Size:** 25 lines · **Files:** `11e`, `12`

### 84. The transcript of a recording is kept only up to 12,000 characters (rest)
important
- **State:** The model is now told that the transcript was cut, and when a recording could not be transcribed.
- **Steps:** 15 minutes of English talk, "write the minutes". The last part of the transcript is kept nowhere.
- **Place:** `13b-api-domain-routes.js` (`attachmentHead(said, 12000)`)
- **Repair:** Write the whole text beside the recording and name the file to the model.
- **Test:** `asr-transcribe.e2e.js` · **Size:** 10 lines · **Files:** `13b`, `03`

### 86. The small card answers a question with several choices by one click
important
- **Steps:** "Which folders shall I keep?" with several answers allowed. The card in the corner shows four of them. One click on "photos" sends "photos" as the whole answer.
- **Place:** `13i-steward-inbox.js` 350, `js/quiet-card.js` 209
- **Repair:** Offer buttons only for a single choice with at most four options; otherwise "去看".
- **Test:** `quiet-card.browser.e2e.js` · **Size:** 4 lines · **Files:** `13i`

### 87. Kimi's question disappears after ten minutes
important
- **Steps:** Kimi asks through `request_user_input`, or a helper's permission is settled meanwhile. Go to lunch. After ten minutes the turn is ended and the question is gone.
- **Place:** `05b-kimi-bridge.js` 1167 · **Repair:** Add the check for an open question, as `05` and `09` have it. · **Test:** `kimi-agent-cli.e2e.js` · **Size:** 3 lines · **Files:** `05b`

### 88. Saving a key ends all running turns while protection is on
important (parts of it minor)
- **Steps:** Add a provider with its key while a thread works. "privacy.policy_changed". If the turn was just being prepared, the thread stays "running" until the restart and later sentences are swallowed.
- **Place:** `03a-privacy-gateway.js` 202 (`options`, `configure`); `09-workflow.js` 2196
- **Repair:** Do not end running turns only because a key was added. For the second part: in the `finally` of `runSessionTurn` release the entry of a turn that never began.
- **Test:** `unit/privacy-config-publication.test.js`, `unit/turn-end.test.js` · **Size:** 30 lines · **Files:** `03a`, `10`

**The steward and its lists**

### 89. What the steward has not yet told is lost when it is switched off or Ruyi closes
important (parts of it minor)
- **Steps:** (a) A thread asks for a permission; within that second switch the steward off and on. (b) Two threads finish; close Ruyi before the steward has spoken. It never comes back to them.
- **Place:** `13m-steward-runner-base.js` 249 (`stewardStopRunner`), `13i-steward-inbox.js` 1492
- **Repair:** Keep the numbers of the waiting rows in `cursor-v1.json`; read them again at the start and after "on", without settled requests.
- **Test:** `steward-inbox-integrity.e2e.js` · **Size:** 40 lines · **Files:** `13i`, `13m`

### 90. If `cursor-v1.json` is held for a second, the steward never hears of a finished thread
important
- **Steps:** A thread finishes while a sync program holds `cursor-v1.json` for about a second. The steward says nothing, not even later.
- **Place:** `13i-steward-inbox.js` 1475 · **Repair:** Catch the error of this one save, log it and go on, as the line below it does. The next round writes it again. · **Test:** `steward-inbox-integrity.e2e.js` · **Size:** 4 lines · **Files:** `13i`

### 91. A thread that leaves a server running is not reported, not even when its turn failed
important
- **Steps:** "Start a preview server." It runs for up to 24 hours. The report comes when the server has ended. A failed turn is not reported either.
- **Place:** `13i-steward-inbox.js` 1190 · **Repair:** Report a failure at once. If only commands are still running, report after a few minutes and say so. · **Test:** `steward-background-hold.e2e.js` · **Size:** 12 lines · **Files:** `13i`

### 92. Without network the steward stores the same notice up to 30 times and uses up its hour
important
- **Steps:** The network is gone for half an hour while one notice waits. Afterwards the notice stands 30 times in the steward's thread, and it does nothing by itself for an hour.
- **Place:** `13q-steward-runner-turn.js` 513 · **Repair:** Take back the rows and the count of a failed inbox turn before it is queued again. · **Test:** `unit/steward-queue-robustness.test.js` · **Size:** 20 lines · **Files:** `13q`

### 93. The steward's button "续跑" can never work and sends you to the settings
important
- **Steps:** A crew was writing files when Ruyi ended. Start again, press "续跑": "confirm it yourself in the settings". There is nothing to confirm.
- **Place:** `13l-steward-ops.js` 754 (`stewardImplRunAction`) · **Repair:** Count the press as the confirmation. · **Test:** `steward-guardrails.e2e.js`, C1 stays · **Size:** 3 lines · **Files:** `13l`

### 94. "Run it now" keeps the steward busy until the run is over
important
- **Steps:** "Run the weekly report now." It takes 20 minutes. Whatever you say meanwhile is refused after 5 minutes.
- **Place:** `13t-steward-schedule.js` 285 · **Repair:** Answer "started" after ten seconds at the latest. The result comes to the inbox anyway. · **Test:** `scheduler-steward.e2e.js` · **Size:** 12 lines · **Files:** `13t`

### 95. "Moved to the other folder", but the waiting thread works in the old one
important
- **Steps:** A thread waits because another one writes in the folder. "Move it to folder two." "Done." It then writes in folder one.
- **Place:** `13k-steward-threads.js` 1543 · **Repair:** Refuse with a reason when a turn waits or starts (`turnSettlers`). · **Test:** `steward-thread-workspace.e2e.js` · **Size:** 4 lines · **Files:** `13k`

**Memory, search, settings**

### 96. In a thread whose folder the steward made, no project memory can be saved, and the list shows another folder's
important
- **Steps:** Own default folder, for example `<own folder>`. Give the steward a task without a folder. In the new thread save the card "worth remembering?": refused every time.
- **Place:** `13-http-router.js` 970 and the other `/api/memory` routes · **Repair:** On these routes also allow the folders of `stewardManagedWorkspaces`. Leave `fileAllowedRoots` itself alone. · **Test:** `thread-memory.browser.e2e.js`, `workbench-memory.e2e.js` · **Size:** 12 lines · **Files:** `13-http-router.js`

### 97. Changing one memory takes all memories away from a running thread
important
- **Steps:** A long turn runs. Press the star on any memory. From the next request on, the thread has none of its memories any more.
- **Place:** `09-workflow.js` 2520 (`refreshMemoryPromptScope`) · **Repair:** Keep the entries that are still current; empty the list only when the selection changed. · **Test:** `memory-active-scope.e2e.js` · **Size:** 20 lines · **Files:** `09`

### 98. "记住 …" is lost when you go on writing before the check is done
important
- **Steps:** "记住:周报用三列表格." "OK." Send the next question at once. No card ever appears.
- **Place:** `06d-memory-domain.js` 2113 · **Repair:** When you asked for it in words, wait until the thread is idle, then store the card. A second request waits behind the first. · **Test:** `memory-auto-proposal.e2e.js` · **Size:** 30 lines · **Files:** `06d`

### 99. "Move to the current project" loses the links between memories; a replaced rule is back
important
- **Steps:** Rename a project folder and move its memories. The old rule stands first again, although you had confirmed that the new one replaces it.
- **Place:** `06d-memory-domain.js` 1730 (`migrateMemory`) · **Repair:** Move the relations whose two ends are there; report the others. · **Test:** `memory-graph-relations.e2e.js` · **Size:** 25 lines · **Files:** `06d`

### 100. One unreadable thread stops the search in all threads · 未核实
important
- **State:** The search was rebuilt since (words first, in groups of threads; what could not be searched is counted). Whether one unreadable thread still takes its group or the whole search with it was not run.
- **Steps:** Copy of a sync program in the folder, empty head after a power cut.
- **Place:** `13as-session-fulltext-consumers.js` (`authorize`, `metadata`) · **Repair:** Leave out the thread that cannot be read, and say "could not be read", not "is running". · **Test:** `unit/fulltext-consumer-first.test.js` · **Size:** 25 lines · **Files:** `13as`

### 102. After "Clean up history" the left column is empty, although the pinned threads are there; its size setting does nothing
important (parts of it minor)
- **Steps:** 60 threads, 5 old ones pinned, first start after an update. "清理历史": the left column is empty.
- **Place:** `13e-pretender-index.js` 553 and 317 · **Repair:** Build the card of every thread that comes into the window; pinned ones always have one. Build anew when the number was changed. · **Test:** `thread-index-visibility.e2e.js` · **Size:** 25 lines · **Files:** `13e`, `06i`

### 103. On a busy computer Ruyi forgets that Claude Code is installed, and new threads start on a paid service
important
- **Steps:** The computer is busy, `claude --version` takes 6 seconds. "Claude Code not detected"; a new thread starts on the paid default service.
- **Place:** `01-config.js` 3082 · **Repair:** "Slow" is not "missing": keep the last good path. · **Test:** `cli-probe-stall.e2e.js` · **Size:** 15 lines · **Files:** `01`

### 104. If Python is slow once, desktop control is missing for ten minutes, also after a restart
important
- **Steps:** First start after unpacking, the check takes more than 5 seconds. Desktop, Excel and Word tools are missing for ten minutes.
- **Place:** `01-config.js` 3446 · **Repair:** Do not store "missing" after a timeout. 30 s for the bundled Python. · **Test:** `unit/capability-probe-stall.test.js` · **Size:** 12 lines · **Files:** `01`

### 105. Choosing a Kimi model writes its name into Claude Code's own settings
important
- **Steps:** `settings.json` of Claude says "opus". Choose Kimi k3 as main model. The file now says "kimi-code/k3", also for Claude outside Ruyi. Going back deletes the line.
- **Place:** `01-config.js` 2527 (`syncClaudeCliSettings`) · **Repair:** Only for a Claude model. Keep the former value and put it back. · **Test:** `unit/user-config-sync-safety.test.js` · **Size:** 12 lines · **Files:** `01`

### 106. With "Offer Ruyi's tools" switched off, Claude Code ends at the first tool
important
- **Steps:** Switch it off, mode "ask every time", Claude Code: the first tool ends the turn with an English error about a missing permission tool.
- **Place:** `05-claude-engine.js` 66 · **Repair:** Always hand over at least the permission tool. · **Test:** `unit/agent-cli-adapters.test.js` · **Size:** 20 lines · **Files:** `05`, `13af`

### 107. A new role with a Chinese ID is thrown away, and the page says "saved"
important
- **Steps:** Settings, roles, add a role with the ID 审稿人, write its text, save. "Saved". The role and its text are gone.
- **Place:** `13-http-router.js` 628 · **Repair:** Refuse with the name of the role; a hint at the field. · **Test:** `agent-roles.e2e.js` · **Size:** 12 lines · **Files:** `13-http-router.js`, `agent-roles.js`

### 108. Copying a skill to Ruyi switches it off in every thread that uses it
important
- **Steps:** A Claude Code skill is on in a thread. Migration center, "copy to Ruyi". The library still shows "on", but the model no longer gets the skill.
- **Place:** `12-tool-dispatch.js` 4824 · **Repair:** Accept Ruyi's copy for the source it was copied from. · **Test:** `skills-registry.e2e.js` · **Size:** 8 lines · **Files:** `12`

### 109. "Change all to the new version" makes Codex's `config.toml` unreadable, or changes nothing without saying so
important (parts of it minor)
- **Steps:** `config.toml` holds `"<old version>/tools/x.js"`. Press the button. Codex can no longer read the file.
- **Place:** `13u-migration-center.js` 245 and 4451 · **Repair:** Let `migrationTomlReplace` do the quoting for both kinds of quotes. Report an entry that was not changed. · **Test:** `unit/migration-center-w1-fixes.test.js` · **Size:** 20 lines · **Files:** `13u`, `migration-center.js`

**Services, connectors, media, usage**

### 110. "Test connection" calls a working gpt-5 setup wrong
important
- **Steps:** Add OpenAI by hand with a gpt-5 model and press "Test": "the model name may be wrong". A real message works.
- **Place:** `04i-provider-wire.js` 1173 · **Repair:** Repeat with `max_completion_tokens` when the 400 names it, and remember it. · **Test:** `unit/provider-wire-protocols.test.js` · **Size:** 25 lines · **Files:** `04i-provider-wire.js`, `07`

### 111. Responses protocol: a rate limit ends the turn at once and is shown as "HTTP 400"
important
- **Steps:** A long task; the service sends `response.failed` with `rate_limit_exceeded`. The turn ends, although the same fault in another form is tried again.
- **Place:** `04i-provider-wire.js` 472 · **Repair:** Use the code of the error first; then the usual retries apply. · **Test:** `unit/provider-wire-protocols.test.js`, its line 389 changes · **Size:** 12 lines · **Files:** `04i-provider-wire.js`

### 114. Two videos in one question: the second is refused with an untrue reason. On a busy computer a video takes minutes and "the Full package is missing"
important
- **Steps:** "Compare 片段1.mp4 and 片段2.mp4": the second is refused. On a slow disk one video takes five minutes and then "the Full package is needed".
- **Place:** `13be-media-image-host.js` 205 and 228 · **Repair:** Wait for the place instead of failing. Check the 4,987 files once in the life of the program. Tell "took too long" from "missing". · **Test:** `unit/media-image-host-lifecycle.test.js` · **Size:** 40 lines · **Files:** `13be`

### 115. A motion described in words gives back an old, unrelated take as "ready"
important
- **Steps:** The project holds a king's walk. "An exhausted soldier drags his feet": the king's walk comes back as "ready".
- **Place:** `04jyz-motion-brief.js` 148 · **Repair:** With a prompt, match the library only for named takes or a search word. · **Test:** `unit/skill-motion-feedback.test.js` · **Size:** 3 lines · **Files:** `04jyz`

### 116. When a step of a brief fails, the engine's reason is thrown away
important
- **Steps:** Generate while a game holds the graphics memory. The answer says only "stopped"; the engine had said "CUDA out of memory".
- **Place:** `04k-hyperlink.js`, `04jyz` 784 · **Repair:** Copy error and code (up to 800 characters) into the receipt. · **Test:** `unit/hyperlink-ended-jobs.test.js` · **Size:** 5 lines · **Files:** `04k`

### 117. "查看改动" does nothing in the desktop window · 未核实
important · **read only**; one click in the real window settles it
- **Steps:** Desktop window, let a text file be changed, press "查看改动". Nothing happens.
- **Place:** `js/artifact-changes.js` 550 to 570, `RuyiDesktop.cs` (`NewWinHandler`) · **Repair:** In the desktop window always draw the comparison in the page. · **Test:** `unit/frontend-failure-paths.test.js` · **Size:** 3 lines · **Files:** `artifact-changes.js`

### 118. With a Claude subscription a made-up price stops all threads at 50 dollars a day · 未核实
important · the claim that Claude Code reports a price with a subscription was not tested
- **Steps:** Claude Code with a subscription and no own price. On a heavy day the estimate reaches 50 dollars, and all threads wait until midnight.
- **Place:** `00-boot.js` (`claudeLedgerSource`), `13n` 157 · **Repair:** Do not count amounts that are only Claude Code's own estimate. · **Test:** `usage-claude-cached.e2e.js` · **Size:** 12 lines · **Files:** `00`, `13n`

### 119. With an own price for Claude, cached input counts as free
important
- **Steps:** Enter an own price for Claude. A turn with 2.4 million cached tokens costs 0.14 instead of 7.70 dollars.
- **Place:** `05-claude-engine.js` (`turnUsageRows`), `07` 3324 · **Repair:** Hand over the whole input and the cached part. A field for the cache price. · **Test:** `unit/agent-cli-adapters.test.js`, row `sess_u7` changes · **Size:** 20 lines · **Files:** `05`, `07`, `00`

## Part two: small ones, best done by whoever has the file open

All of them are minor.

### 120. A slow POST is reported with "try again later", although it may have arrived
- **Steps:** `http_request` sends a report, the answer comes after 20 s. The model is told to repeat. In full auto it goes out twice.
- **Place:** `11-native-tools.js` 5562 · **Repair:** After sending, for anything but GET and HEAD: "may have been carried out, check first", with a mark that `toolResultReachedTarget` (`02`) counts. · **Test:** `unit/http-request-search-robustness.test.js` · **Size:** 10 lines · **Files:** `11`, `02`

### 121. A finished report of a helper is thrown away when a late message starts one more round and that one fails
- **Steps:** Add a sentence while the helper writes its last answer; the service then answers 503.
- **Place:** `08-agent-runs.js` 1695 · **Repair:** Keep the finished text and put it in front. · **Test:** `agent-final-mailbox.e2e.js` · **Size:** 8 lines · **Files:** `08`

### 122. After one idle stop a run says "aborted" although its retry succeeded, and a second hang is not noticed
- **Steps:** Helper with `failurePolicy: retry`, first try hangs.
- **Place:** `09-workflow.js` 1429 · **Repair:** `delete node.idleAborted` beside the other two. · **Test:** `agent-deadlock-watchdog.e2e.js` · **Size:** 1 line · **Files:** `09`

### 123. With "继续" after a restart on, the thread never hears that its helpers were cut off
- **Steps:** Helpers with exec in the background, Ruyi ends, start again.
- **Place:** `08-agent-runs.js` 747 · **Repair:** Leave the message out only if the run really continues by itself. · **Test:** `autonomy-resume.e2e.js` · **Size:** 4 lines · **Files:** `08`

### 124. A background command that ran when Ruyi ended vanishes without a word
- **Steps:** "I will tell you when it is finished", power cut, start again.
- **Place:** `11-native-tools.js` 809 · **Repair:** Write a row "running" at the start of the command; the next start turns it into "interrupted". Readers skip "running". · **Test:** `background-completion.e2e.js` · **Size:** 30 lines · **Files:** `11`

### 125. Undo of a later turn removes the result of an earlier background command
- **Steps:** Turn 1 starts a build, turn 2 is something else, the build fails, undo turn 2. The error is gone.
- **Place:** `02-session-store.js` 7367, `11` (`rewindBackgroundJobs`) · **Repair:** Give the row its turn and keep rows of turns that stay. · **Test:** `rewind.e2e.js` · **Size:** 8 lines · **Files:** `02`, `11`

### 126. Paid background calls whose answer cannot be used are booked nowhere
- **Steps:** Compact a long thread; one of nine parts gets a 429. 492,000 paid tokens, no row on the usage page.
- **Place:** `10-context-governance.js` 3125, 3277, 4727; `06` (`providerRawCompletion`) · **Repair:** Keep the numbers in failed answers, and book them. · **Test:** `usage-ledger.e2e.js` · **Size:** 30 lines · **Files:** `10`, `06`

### 127. A stopped Claude Code turn is booked with almost nothing
- **Steps:** 60 model calls, then Stop: "6 input tokens" instead of 6.3 million.
- **Place:** `05-claude-engine.js` 155 · **Repair:** Add up per message ID, cache included; mark it as an estimate. · **Test:** `unit/agent-cli-adapters.test.js` · **Size:** 25 lines · **Files:** `05`, `07`

### 128. Turns of Kimi Code never appear on the usage page
- **Place:** `05b-kimi-bridge.js` 2885 · **Steps:** Work with Kimi for a day: "还没有用量记录".
- **Repair:** One row from `state.turnUsage`, without a price; if Kimi sends no numbers, say so on the page. · **Test:** `kimi-agent-cli.e2e.js` · **Size:** 20 lines · **Files:** `05b`

### 129. The steward's own compactions are not in its daily limit
- **Place:** `13p-steward-runner-actions.js` 762, `13l` · **Steps:** One long conversation with the steward.
- **Repair:** Count rows "compact" of its own thread in both places. · **Test:** `steward-tools.e2e.js` · **Size:** 4 lines · **Files:** `13p`, `13l`

### 130. If the usage file is held, the page shows "0 of 50"
- **Place:** `13-http-router.js` 1202, `00-boot.js` · **Steps:** Backup program holds this month's file.
- **Repair:** Keep the last numbers; if there are none, answer with an error. The page has a card for it. · **Test:** `unit/usage-ledger-cache.test.js` · **Size:** 15 lines · **Files:** `00`, `13-http-router.js`

### 132. The built-in search says "both engines found nothing" when neither could be asked
- **Place:** `11-native-tools.js` 5346 · **Steps:** Bing blocked, Baidu shows its check page.
- **Repair:** Treat a redirect as blocked and name the engine. The hint names a settings page that does not exist. · **Test:** `unit/builtin-search-quality.test.js` · **Size:** 8 lines · **Files:** `11`

### 133. Chinese addresses in redirects end in "404", and Chinese file names of downloads are unreadable
- **Place:** `11-native-tools.js` 4840 and 6024 · **Steps:** A site that sends `Location: /公告/…` or `filename="年度报告.pdf"` as plain UTF-8.
- **Repair:** Read these header bytes as UTF-8, else GB18030; decode `%XX`. · **Test:** `unit/http-request-search-robustness.test.js` · **Size:** 20 lines · **Files:** `11`

### 134. Kimi and you see garbage in the output of Windows commands
- **Steps:** Chinese Windows, "what is my IP address".
- **Place:** `05b-kimi-bridge.js` 1704 · **Repair:** Decode line by line with `decodeConsoleText`. · **Test:** `unit/console-output-decoding.test.js` · **Size:** 15 lines · **Files:** `05b`

### 135. A program opened by Kimi keeps the command "running"
- **Place:** `05b-kimi-bridge.js` 1713 · **Steps:** "Open this file in my editor."
- **Repair:** Listen to "exit" as well and give the output 300 ms. · **Test:** `kimi-agent-cli.e2e.js` · **Size:** 6 lines · **Files:** `05b`

### 136. `/compact` typed in a Kimi thread does nothing, but says that it began
- **Place:** `05b-kimi-bridge.js` 2859 · **Repair:** Treat it like the button. · **Test:** `kimi-agent-cli.e2e.js` · **Size:** 10 lines · **Files:** `05b`
- **Steps:** Type `/compact` in a long Kimi thread. "Compaction started". One second later Ruyi closes the session; nothing was compacted.

### 137. When your own limit of turns is reached, the thread only says "Claude Code CLI failed"
- **Place:** `05-claude-engine.js` 1087 · **Steps:** Set a maximum number of turns, give a longer task.
- **Repair:** Read `errors`; for `error_max_turns` name the setting. · **Test:** `unit/agent-cli-turn-hardening.test.js` · **Size:** 6 lines · **Files:** `05`, texts

### 138. A sentence sent while Claude Code is closing is refused at once
- **Place:** `13br-thread-say.js` 101, `13b` · **Repair:** An own code, "still closing", in `DECIDE_AGAIN`; then the loop waits and starts a turn. · **Steps:** Send within the seconds after the answer. · **Test:** `steering-claude.e2e.js` · **Size:** 5 lines · **Files:** `13b`, `13br`

### 139. Words that were accepted are gone if Ruyi ends suddenly before they are used · 未核实
minor
- **State:** Words of a waiting addition come back after a reload of the page. A sudden end of the program was not checked again.
- **Steps:** Add a sentence to a running turn, then a crash or power cut.
- **Place:** `js/steward-thread-composer.js`, `js/words-in-flight.js` · **Repair:** Use the page's own safety net (`words.fly`) for these two ways. · **Test:** `thread-say-in-flight.browser.e2e.js` · **Size:** 15 lines · **Files:** these two

### 140. Enter pressed five times in a dialog counts as an endless loop
- **Place:** `06x-tool-batch.js` 120 · **Steps:** `npm init` in a shell.
- **Repair:** For `shell_send`, count only equal results. "This call was not carried out" instead of "本轮已停止". · **Test:** `unit/tool-batch.test.js` · **Size:** 6 lines · **Files:** `06x`

### 141. The speech component loses the chosen model, or is switched on again, when its registration cannot be read once
- **Place:** `04f-toolbox-services.js` 308 · **Repair:** Treat "cannot be read now" like "waiting"; remember the last choice. · **Steps:** File held at the start. · **Test:** `toolbox-discovery.e2e.js` · **Size:** 20 lines · **Files:** `04f`

### 142. Stop in one thread makes the waiting call of another fail, "because of privacy protection"
- **Place:** `09-workflow.js` 4317, `08` 1602 · **Steps:** Two threads wait for desktop control.
- **Repair:** After waiting, fetch the connection again if it is dead. · **Test:** `unit/shared-resources.test.js` · **Size:** 4 lines · **Files:** `09`, `08`

### 143. "Test again" repeats the old error for a minute
- **Place:** `04-permission-runtime.js` 3248 · **Repair:** Forget the stored failure before a test you asked for. · **Steps:** Start the service, press it within 60 s. · **Test:** `mcp-ops-closure.e2e.js` · **Size:** 2 lines · **Files:** `04`

### 144. After a restart of a remote service only the first of several calls recovers
- **Place:** `04-permission-runtime.js` 2094 · **Repair:** Decide by the number the call was sent with; share one handshake. · **Steps:** Two threads use it at the same time. · **Test:** `mcp-remote-transport.e2e.js` · **Size:** 10 lines · **Files:** `04`

### 145. Kimi gives up after 15 minutes, but the card stays, and a late "Allow" starts the paid job
- **Place:** `13af-internal-mcp-relay.js` · **Repair:** On `notifications/cancelled` end the call it names; the card then goes. · **Steps:** Kimi asks for a paid picture, you come back after 20 minutes. · **Test:** `unit/internal-mcp-relay.test.js` · **Size:** 12 lines · **Files:** `13af`, `13ae`

### 146. One damaged row in any thread makes the steward's list "waiting for you" unusable
- **Place:** `js/steward-decisions.js` 273 · **Repair:** Show the rows, with one line that some may be missing. Cut off half rows at the start. · **Steps:** Power cut while a card is written. · **Test:** `steward-decisions.e2e.js` · **Size:** 8 lines · **Files:** `steward-decisions.js`, `02`

### 147. The steward stops helping a thread after two retries, although both helped
- **Place:** `13p-steward-runner-actions.js` 418 · **Repair:** Set the count back when a turn of this thread ended well. · **Steps:** A daily thread fails on Monday, Tuesday and Wednesday. · **Test:** `unit/steward-supervision.test.js` · **Size:** 6 lines · **Files:** `13p`

### 148. A message to a thread that waits for an approval: "confirm it in the settings"
- **Place:** `js/steward-conversation.js` 572 · **Repair:** Look at the reason first; say "it waits for your approval" and link the thread. · **Test:** `unit/steward-act-buttons.test.js` · **Size:** 10 lines · **Files:** `steward-conversation.js`
- **Steps:** A thread waits for permission to run a command. Press "go on" for it in the steward's view.

### 149. Expired notes fill the steward's memory until "remember this" is refused
- **Place:** `13l-steward-ops.js` 990 · **Repair:** When it is full, drop the oldest expired note first. · **Steps:** Months of use. · **Test:** `steward-memory.e2e.js` · **Size:** 6 lines · **Files:** `13l`

### 150. After every start the steward counts 30 days of old events as "while you were away"
- **Place:** `13q-steward-runner-turn.js` 951 · **Repair:** Store the last seen number; count threads, not rows, and only requests that still wait. · **Test:** `unit/personal-visits-work-data.test.js` · **Size:** 20 lines · **Files:** `13q`, `13m`, `13i`
- **Steps:** Answer everything, close Ruyi, start it: "3 threads wait for your decision, 40 are finished", and nothing waits.

### 151. A good answer of the steward that begins with a link or a bracket becomes "my answer came out garbled"
- **Place:** `13o-steward-runner-prompt.js` 679 · **Repair:** Count it as internal format only if it holds one of its field names. · **Test:** `unit/steward-reply-salvage.test.js` · **Size:** 4 lines · **Files:** `13o`
- **Steps:** A small model answers in plain text and begins with "[周报.docx](…)" or "[x]".

### 152. A clock that was wrong for a moment, or a new time zone, moves the next run of a task
- **Place:** `13s-scheduler.js` 467 and 1335 · **Repair:** If the plan gives an earlier next time than the stored one, take it. For zone "local" compute it anew at the start. · **Steps:** Clock one year ahead for a minute; or fly to Berlin. · **Test:** `unit/scheduler-core.test.js` · **Size:** 12 lines · **Files:** `13s`

### 153. What was once ignored cannot be remembered again in the same thread
- **Place:** `06d-memory-domain.js` 1947 · **Repair:** Skip rows that were only pushed aside; skip all when you ask for it in words. · **Test:** `memory-auto-proposal.e2e.js` · **Size:** 8 lines · **Files:** `06d`
- **Steps:** Press "ignore" by mistake, then write "remember it after all": "already reviewed", and no card.

### 155. A thread whose file was held while the list was built is missing for good
- **Place:** `13e-pretender-index.js` 529 · **Repair:** Forget its stamp, as the other way through the code does. · **Steps:** First start after an update. · **Test:** `unit/pretender-index-incremental.test.js` · **Size:** 3 lines · **Files:** `13e`

### 156. Attached pictures are prepared for the default service, not for the thread's
- **Place:** `13b-api-domain-routes.js` 1001 and 1020 · **Steps:** Default is text only, the thread can see; attach a photo over 5 MB.
- **Repair:** Send the thread's ID with the upload. · **Test:** `attachment-http-roundtrip.e2e.js` · **Size:** 15 lines · **Files:** `13b`, page

### 157. "Deleted" of a skill that is open elsewhere can leave half of it (rest)
minor
- **State:** Deleting a template now answers with an error if the file could not be removed.
- **Steps:** A file of a skill is open in an editor. Delete the skill: some of its files are gone, the rest stays, and the error comes with HTTP 200.
- **Place:** `13-http-router.js` (`DELETE /api/skills`) · **Repair:** Rename the skill's folder first, then delete it; answer 500 on failure. · **Test:** `skills-registry.e2e.js` · **Size:** 10 lines · **Files:** `13-http-router.js`

### 158. "Cancel" while old copies are deleted does nothing
- **Place:** `13bo-data-home.js` 126 · **Repair:** Look at the signal before each folder. · **Test:** `unit/data-home.test.js` · **Size:** 2 lines · **Files:** `13bo`
- **Steps:** Tick four old copies, "delete for good", press Cancel after the first. All four are gone.

### 159. The update centre opens a black window; closing it stops the update half way
- **Place:** `13c-overlay-routes.js` 70 · **Repair:** `windowsHide: true`. · **Test:** `overlay-update-core.e2e.js` · **Size:** 1 line · **Files:** `13c`
- **Steps:** Desktop program, update centre, choose a zip, press "预检". Close the empty black window that appears.

### 160. Updates are impossible when the program folder has square brackets
- **Place:** `tools/Manage-Overlay.ps1` 64 and about 35 more lines · **Repair:** `-LiteralPath` everywhere; pass the real reason on. · **Steps:** `[软件]Ruyi`. · **Test:** `overlay-update-core.e2e.js` · **Size:** 40 lines · **Files:** `Manage-Overlay.ps1`

### 161. On another port than 8765, templates and unsent texts are out of sight (rest)
minor
- **State:** The sentence "功能不受影响" is gone from the notice.
- **Steps:** Another program holds 8765. Start Ruyi on another port: your templates and unsent texts are not in the list, because the browser keeps them per address.
- **Place:** page storage · **Repair:** Keep templates in the data folder. · **Test:** `unit/start-notice-data-place.test.js` · **Files:** page, `13-http-router.js`

### 163. Undo of a skill copy leaves a wrong copy when the skill came from two programs
- **Place:** `13u-migration-center.js` 4612 · **Repair:** Go through the list backwards. · **Test:** `unit/migration-center-w1-fixes.test.js` · **Size:** 1 line · **Files:** `13u`
- **Steps:** The skill "pdf" is in the folders of Codex and Claude Code. Select all, copy, undo.

### 164. Saving a one-click task is refused with a wrong reason
- **Place:** `13-http-router.js` 480, `js/playbook-reuse.js` · **Steps:** An input that is not used in the text.
- **Repair:** Check in the page and name the culprit. · **Test:** `playbook-reuse.browser.e2e.js` · **Size:** 20 lines · **Files:** `playbook-reuse.js`, `13-http-router.js`

### 165. With protection on, one failed start of the picture check blocks every picture until the restart
- **Place:** `13be-media-image-host.js` 51 · **Repair:** Forget the failed attempt, unless a worker may still run. · **Test:** `unit/media-image-host-lifecycle.test.js` · **Size:** 3 lines · **Files:** `13be`
- **Steps:** Attach a picture while a virus scanner holds one of the runtime files. Later everything is free, but every picture is refused.

### 166. Protection switched on for a moment: a component's finished job is never reported
- **Place:** `04k-hyperlink.js` 431 · **Repair:** Answer "paused", not "gone". · **Test:** `unit/hyperlink-wake.test.js` · **Size:** 6 lines · **Files:** `04k`, `11g`
- **Steps:** Hand a long job to the engine, switch protection on for half a minute and off again. The job ends, the thread hears nothing.

### 167. A brief whose step never reached the engine asks for it for ever, and "start a new brief" brings the old one back
- **Place:** `04jyz-motion-brief.js` 315, `04k-hyperlink.js` 711 and 740 · **Repair:** Mark a job that the engine does not know and stop there. Correct both sentences: change something, for example the seed. · **Test:** `unit/hyperlink-ended-jobs.test.js` · **Size:** 15 lines · **Files:** `04jyz`, `04jyc`, `04k`
- **Steps:** The connector restarts in the moment a step is sent. "Go on" asks for a job that does not exist, again and again.

### 168. If only the preview breaks, the finished takes are no longer named
- **Place:** `04jyz-motion-brief.js` 322 · **Repair:** Name them, with "continue with these". · **Test:** `unit/skill-motion-feedback.test.js` · **Size:** 12 lines · **Files:** `04jyz`, `04jyc`
- **Steps:** Three versions of a run are made, then the film of the preview fails. The brief says "stopped" and names none of them.

### 169. A full disk leaves an empty journal, and the whole brief is unreadable
- **Place:** `04jg-hyperlink-tickets.js` 147 · **Repair:** Remove the empty file and name the reason. · **Test:** `unit/hyperlink-recorded-receipts.test.js` · **Size:** 5 lines · **Files:** `04jg`
- **Steps:** The drive is full when a step begins. Free some space and go on: "no accessible brief".

### 170. A video behind a junction or with a second hard link counts as damaged
- **Place:** `13be-media-image-host.js` 72 and 104 · **Repair:** With protection off take the real path; give the reasons their own words. · **Test:** `unit/media-video-sampling.test.js` · **Size:** 15 lines · **Files:** `13be`, `12`
- **Steps:** The project was moved, the old place is a junction (`mklink /J`). Ask for a look at a video there.

### 171. Codes of the protection expire 365 days after their first use
- **Repair before the end of 2027:** from then on the steward refuses every turn with such a word.
- **Steps:** Use a word of your own rules for a year, for example the company name in a thread's title.
- **Place:** `01h-privacy-core.js` 638 (`issue`) · **Repair:** Renew the time when the value is used. · **Test:** `unit/privacy-core.test.js`, clock 366 days ahead · **Size:** 8 lines · **Files:** `01h`

---

# Later

They are rare, need a decision, or need a look at something real first.

| No. | What | Steps | Place | Repair | Test | Lines | Why later |
|---|---|---|---|---|---|---|---|
| 172 | If the WebView2 process ends, the window stays empty while the title says "已连接" | End `msedgewebview2.exe` in the Task Manager. | `RuyiDesktop.cs` 807 | Handle `ProcessFailed`: make the view again or load the page again | by hand | 40 | rare, needs the real window |
| 173 | Ctrl+C on `serve` leaves programs of running commands behind | `Ruyi.exe serve` in a console, a command runs, press Ctrl+C. | `13-http-router.js` 2246 | Wait for the ending scripts, up to 10 s | `process-safety.static.e2e.js` | 20 | only in a console |
| 174 | Two Kimi threads compact at once; the first waits for minutes | Two long Kimi threads reach their limit together. | `05b-kimi-bridge.js` 285 | One after the other with `runKeyedChain` | `kimi-agent-cli.e2e.js` | 10 | rare |
| 175 | MiniMax: "empty reply" instead of "no balance" | MiniMax account without balance, send a message. | `04i-provider-wire.js` 334 | Read `base_resp` | `unit/provider-wire-protocols.test.js` | 15 | ask the real service once first |
| 176 | "Move back to the usual place" is refused because of links of a helper's copy | Data in a restored folder, a helper's changes still wait, press the button. | `13bo-data-home.js` 59 | An own text: merge or discard the helper's changes first | `unit/data-home.test.js` | 8 | the refusal itself is wanted |
| 177 | A voice job that never began stays "being made" | Order speech, Ruyi is killed in the same second. | `components/voice/lib/jobs.js` 218, 272 | Use the code `unknown_job` | `unit/voice-component-real.test.js` | 4 | needs a crash within a second |
| 178 | A half turn in a set of motions is ordered as "ninety degrees" | Ask for a set with idle and a turn of 180 degrees. | `04jyc-motion-set.js` 24 | Build the sentence from the numbers | `unit/skill-motion-feedback.test.js` | 15 | the check finds it, the guide says it |
| 179 | In Claude Code and Kimi threads a brief hands out steps that are refused | Claude Code thread, ask for an animation. | `04k-hyperlink.js` 596 | Say "only in Ruyi's own engine" and give no next step | `unit/hyperlink-modules.test.js` | 8 | the limit is wanted, only the text is wrong |
| 180 | If the model misspells a code of the protection, the code itself lands in the file | Protection "enhanced", "write the phone number into the file". | `03a-privacy-gateway.js` 2087 | Accept known spellings of codes that exist | `unit/privacy-reference-fragments.test.js` | 12 | not seen with a real model |

---

**已修** (on `int/3.3`): 1–14, 16–43, 112, 131, 162. Repaired in their main part, rest above: 15, 48, 58, 84, 157, 161.
