# Handover of the "core" line (file search, document reading, confirmation card), 25 Dec 2026, 18:10

Written for somebody on another computer who knows nothing of it. Everything is committed; no work lies outside Git. Nothing here was pushed by this line.

## 1. Branches

| Branch | Tip | State |
|---|---|---|
| `claude/w34-file-search` | `100789980` | **Ready for 3.4.** Contains `claude/w33-file-truth` and an int/3.3 with the removal line (about 17:00) |
| `claude/w34-confirm-card` | `13d0bb4ec` | **Ready for 3.4.** Contains int/3.3 of 17:40. Merges into int/3.3 `011ba5e87` without a conflict |
| `wip/core-tools` | on top of the card | Not for a release. Helper scripts in `dev-harness/wip-core/` with a README: source of the card's sentences, a look at the dialog in a browser, tests on a full computer |
| `claude/w33-file-truth`, `claude/w33-kimi-switch`, `claude/w33-desktop-switch` | `9e1814361`, `c264448fe`, `b26401f1b` | Done, all three are in int/3.3 |
| `wip/ask-model`, `wip/confirm-card` | `b63dda673`, `8974dcf1f` | Superseded by the two branches above. Can be deleted, need not be pushed |

Neither 3.4 branch contains the other. Only generated files meet: README.md, README_EN.md, facts.json, docs/architecture/module-dependency-graph.*, docs/architecture/route-inventory.*, server.js.

## 2. What the two branches do

**File search.** Every document of a folder is searched, not the first 60; the best passages come first; texts that were read stay in memory; what time did not suffice for is read on in the background. What was not searched is named with the reason. A word with brackets or signs, such as `金额(元)` or `$100`, is searched both as a regex and as it stands, in documents, tables, text and code. Nothing in a result (numbers, "there is more", notes) tells of a protected file.

**Paid run with a real model: done, nothing to continue.** 48 of 48 right, 0 of 12 invented, 1.76 yuan. The passage with the answer came back from a search for 25 of 42 only; 32 were the rule. By the rule it may ship after the description of the tool is changed. That is done (`3bc3e8fd8`), but the new description has not been measured with a real model. Result, conclusion and the numbers of every question: `dev-harness/file-search/paid-run-2026-12-25.md`; rules and how to repeat it: `README.md` beside it.

**Confirmation card (M1).** Before a motion job a person reads one sentence about what will really be made; after the yes exactly that is sent, or nothing. Plan, words and decisions: `notes/w34-confirm-card-plan.md`. Main places: `07` `askAboutCall`, `04k` `describe` and `answerCall`, `04jyg` facts, page `motion-card.js` through `describePermission`.

## 3. Next steps, in this order

1. **Take both branches into the 3.4 line.** After each merge, by hand only: the counts in both READMEs (from facts.json). Then:
   ```
   node ruyi-workbench/app/build.js
   node dev-harness/module-dependency-graph.js --write
   node dev-harness/route-inventory.js
   node dev-harness/facts-generate.js
   node dev-harness/architecture-contract-snapshots.js --write
   ```
   and the static tests facts, module-dependency-graph, route-inventory, frontend-domains, live-full-text.
2. **Complete run on GitHub.** Neither branch had one. Look first at the tests in section 4.
3. **Decisions of the user:**
   - May `kimodo_info` and `kimodo_status` run without a question? They only look. Recommendation: yes.
   - A second paid run (about 2 yuan) to measure the new description of the search? Not a condition for shipping. The earlier yes was for one run only.
   - Disable the API key of the paid runs, once the other paid run is over, too.
4. **Card in threads of Claude Code and Kimi Code** (not begun). For Claude Code the complete arguments arrive; what is missing is the proof of which server stands behind the name of the tool. Until then the old question with its warnings appears there.

## 4. Tests: what was red, and why

**On the quiet computer at 18:05 every test named here ran green on the final tips, as it is, with nothing lengthened** (except walk-tools, and the two single cases named below). Red they were only while the computer stood at 100 % for hours:

| Test | What happened |
|---|---|
| `unit/privacy-file-read` | 3 red: the check of the drive has 5 seconds, an empty PowerShell took 6 to 10 to start. With only that limit lengthened in a copy: 12 of 12 |
| `unit/document-reading` | 7 red: the background reader runs at the lowest priority and got no turn (0.4 s became more than 40 s). With `node --require dev-harness/wip-core/noprio.cjs` (branch wip/core-tools): 18 of 18 |
| `unit/file-search-partly-read`, single cases of `file-reading-truth` | The search has 5 or 12 seconds for documents and said so correctly. Green in the repeat |
| `unit/steward-column-kept` | One case red once among 14 files, 6 of 6 alone |
| `unit/bundled-components` | Seen red by a helper while the server code was changing under the run. 15 of 15 on the final card branch |
| One smart-auto delete case, one regex timing case (names not noted) | Seen red in the same run. **Not looked into.** Watch them on GitHub |
| `unit/walk-tools` | Never finished here (it wrote 65,534 files). Not run on either branch |

Not done: 6 of 11 planned reverse checks of `unit/rlink-step-card` (asking despite a refusal, second card, comparison of the digest, who agreed, the pending list, a stop before the question). The other 5 turned tests red as they should. The last repairs on both branches were made after the independent review and have tests, but were not reviewed again.

Green on the final tips, for the record: `rlink-step-card` 15, `bundled-components` 15, `privacy-file-read` 12 on both, `rlink-boundary` 145, `motion-card-places` 11, `frontend-failure-paths` 51, `turn-activity` 31 (card); `file-search-best-passages` 18, `document-reading` 18, `file-reading-truth` 15, `file-search-partly-read` 12, tables and attachments 13 (search); 267 checks of `smoke_office_read_v2.py` for the desktop tools.

## 5. Known limits, none of them blocks a release

**Search and reading**
- PDF: columns less than 3 pt apart and raised digits still run together. Web tables: rowspan and colspan. Unstruck text inside a struck paragraph style.
- A search for `C++|Java` finds nothing for "C++": invalid as a regex, taken as one literal text.
- `file_list` refuses the patterns `(?i)…` and `*.pdf|*.docx`; `file_search` knows the first. Small, not begun.
- In protected pictures and in the search index numbers stay joined (106 for 10⁶), because nobody can ask the privacy rules there. On purpose.

**Card**
- A helper that works in its own copy of the project would be refused as "changed": paths are rewritten after the yes. Safe, unlikely for motion tools.
- The steward's check "did the user ask for this" sees the number of a step, not what it makes.
- "1 样东西…各做一段" reads oddly; `kimodo_generate` without a length says 0 seconds (the engine refuses it anyway).
- The dialog was seen in a browser only in Chinese and with made-up facts, not with a running engine.

## 6. Traps

- **Digest of the reader.** `resources/native-file-read.py` is pinned in `app/src/13be-media-image-host.js` (`localHelperHashes`). Renew it after every change, also after a merge, then build. `unit/local-helper-digest` says so.
- **Two readers, one rule.** `plain_paragraph` in `native-file-read.py` and in `mcp/ai-computer-control/…/tools/office_text.py` must behave the same. Change both. Reviews found faults here three times, each time in the repair of the one before: compare line by line.
- **Protected reading.** The reader puts `\x01` before each sign that it adds between numbers; `settleAdded` in `11c-file-visual-io.js` asks the privacy rules and takes signs out. Without that step a struck digit splits a phone number, and the protection misses it.
- **rg.** An exclusion as a glob also shuts out folders with such a name; use file types. Hits come in no fixed order. An `!x/**` works on names below the start folder only.
- **Function sizes only go down** (`dev-harness/function-size-caps.json`). On the card branch nothing is above the limit. On the search branch alone `09-workflow.js#runOpenAiTurn` is one line over (2133 of 2132): that is the older int/3.3 in it, the branch itself does not touch the file. It is gone once the branch is merged with int/3.3 of today, where this is repaired. Several functions of the card stand exactly at the limit. New lines go into functions of their own.
- **Pinned hash of the styles** in `dev-harness/read-frontend-css.js`: after any change or merge of CSS.
- **Tests cut functions out of the source** (`functionBlock`). A new helper function has to be added there: `scheduled-playbooks-permissions.static`, `autonomy-pause`, `frontend-failure-paths`, `steer-attachments`. `chat-stream-runtime.js` and `turn-activity.js` must stay without new imports.
- **`git log` of merges is slow, builds fail quietly on a full disk.** Keep a few GB free; stopped tests leave folders `ruyi-*` in the temp folder.
- **The API key** goes to the paid script as the path of a file only. Never as an argument, not even to a local search for it.
- An untracked folder `ruyi-workbench/Microsoft/` can appear when PowerShell runs in a test. Never commit it.

## 7. To repeat the measurements elsewhere

The big folder of invented documents is not in Git; it is made anew and comes out the same (fixed seed):
```
python dev-harness/file-search/make-corpus.py <folder>
node dev-harness/file-search/make-texts.cjs <folder> <texts.ndjson> --python <python with pdfplumber>
node dev-harness/file-search/ask-model.cjs run <folder> <texts.ndjson> <new work folder> --dry words
```
The dry run costs nothing and must give about 40 of 42 passages and 47 of 48 answers. The ledger that keeps the limits of a paid run lies in the folder of documents: a new folder begins at zero, so a further paid run needs a new yes, not only a new folder.
