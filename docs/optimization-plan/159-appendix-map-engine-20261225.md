# 3.4 · Area "engine": what the motion engine offers over MCP, and what it needs to offer for the preflight

Read: workbench `<工作台仓库>` at `047a1f93b` (int/3.3), engine `<动作引擎仓库>` at `b098c11` (release/2.2.0, not released; its slow tests are not run yet). The released engine is 2.1.1.
`04k:596` = `ruyi-workbench/app/src/04k-*.js` line 596. Engine files are in `kimodo/`. Line numbers are of these two commits; go by function names later.
Nothing was run except short imports of engine modules, to measure the tool list and to see what they load (no server, no solver, no file written).
**Guess** marks what I did not read or measure. Everything else was read.

## 0. Ten things to know first

1. The engine has **25 tools, no resources, no prompts** (`plugin.py:1058-1085` answers only initialize, ping, tools/list, tools/call). It has **no preflight**. It has parts of one: refusals before a job, a planner for key poses, and all measuring.
2. The preflight is 2,048 lines in the workbench (`04jya` to `04jyz`). About 1,450 are motion knowledge and can move. The ledger (`04jg`) is already general and stays.
3. **Proposal: one read-only tool, `motion_brief`, that keeps nothing.** The workbench sends the whole state each time and keeps budget, journal, permission and project. The engine answers with the next step, complete.
4. The tool is **shown only to a host that asks for it**. So the list does not grow by one character for anybody else (5.3), and an old workbench never sees it.
5. That is also needed for safety: an old workbench takes the answer of *every* tool with role `info` as news about the graphics card (`04k:545-549`). A new `info` tool without `compute` in its answer makes it forget the queue. Same code in v3.1.0 (525) and v3.2.0 (546).
6. (Passage left out.)
7. Binding: the engine makes one digest of the complete request, the card and the ledger carry it, the engine compares it on arrival and writes it into the receipt. **Only the engine computes it.** Python and JavaScript write the same number differently (`3.0`/`3`, `1e-07`/`1e-7`, `-0.0`/`0`; tried).
8. The digest travels in `params._meta` of the call. That costs nothing in the tool descriptions, the model never sees it, and an old engine ignores it (`plugin.py:1025-1036` reads only `name` and `arguments`).
9. The page checks the reply of a brief strictly (`public/js/hyperlink-brief-model.js`: 9 stages, 43 reason codes). In 3.4 the new answer must be turned into exactly today's reply. The form comes in 3.5.
10. Samples exist already: 55 of 137 tests in `unit/rlink-boundary.test.js` run whole plans against a fake engine, and `fixtures/hyperlink-recorded/` has 26 real answers, 3 of them auditions. They can be recorded without touching the product.

## 1. The engine today

### 1.1 Tools

Sizes in characters, compact JSON, measured: "full" is what everybody gets, "short" is `serve --short`. Sum **162,959 / 76,134**.

| Tool | full | short | role | For |
|---|---:|---:|---|---|
| `motion_keyframe` | 50,661 | 11,504 | submit | motion from key poses |
| `motion_audition` | 13,585 | 8,648 | submit | compare 1 to 12 takes by the same requirements, rank them |
| `motion_scene` | 13,365 | 4,137 | submit | 2 to 6 people |
| `motion_analyze` | 11,367 | 5,032 | submit | measure one take |
| `motion_compose` | 9,308 | 5,665 | submit | cut, join, repair, retime, export |
| `motion_follow` | 8,504 | 3,361 | submit | copy a film |
| `kimodo_generate` | 7,719 | 4,211 | submit, GPU | motion from a sentence |
| `motion_plan` | 7,343 | 4,513 | info | what is missing in a draft of key poses. At once, no job |
| `motion_perform` | 7,238 | 3,114 | submit | style, face, loose parts |
| `kimodo_review` | 6,819 | 4,847 | submit | film, stills, viewer file |
| `motion_loop` | 5,554 | 3,993 | submit | close a loop |
| `motion_fit` | 3,681 | 2,822 | submit | same performance on other cars |
| `motion_asset_import` / `_inspect` / `_ue` | 5,997 | 4,422 | submit | existing animation |
| `motion_editor_import` / `_playback` | 3,234 | 2,343 | submit | **writes into a project**, needs a local grant |
| `kimodo_convert`, `motion_listen`, `kimodo_score` | 5,213 | 3,672 | submit | formats, sound, text score (GPU) |
| `motion_guide` | 1,583 | 1,403 | info | recipes and 35 topics |
| `kimodo_status`, `kimodo_cancel`, `kimodo_info`, `motion_editor_inspect` | 1,788 | 1,542 | status, cancel, info | |

- `--short` adds `motion_contract` (whole contract on demand). A client called `ruyi` always gets the full list (`motion_short.py:13` `KNOWS`, `plugin.py:1071`).
- Every entry says its role in `_meta["ruyi.hyperlink/tool"]` (`plugin.py:981-986`).
- Requests are checked against `TOOLS`, the list shows `LISTED` (`motion_listing.shown`). A test demands that both have the same tools and fields (`test_motion_listing.py`).
- One loop on stdio serves all sessions. Only `kimodo_status` with `wait` gets a thread (`plugin.py:1046-1083`). A slow answer blocks everybody.

### 1.2 Versions that exist

| What | Now | Where |
|---|---|---|
| engine | 2.2.0 | `plugin.py:30`, registration (`install.py:110`) |
| MCP | 2024-11-05 to 2025-11-25. `structuredContent` only from 2025-06-18 | `plugin.py:1062-1069` |
| receipt | `ruyi.hyperlink.v1` | `motion_hyperlink.py:9` |
| rules | 3 | `motion_rules.json`, told by `kimodo_info.rules` with file and SHA-256 |
| reports | `ruyi.motion.audition.v1`, `.keys.v1`, `.biomechanics.v1`, `.space.v1`, `.scene.v1`, `.plan.v1`, `.view.v1` | each module |
| abilities | 98 entries and 18 limits | `motion_hyperlink.capabilities()` |
| what it needs from a workbench | **nothing declared**. No `needs`, `storesText`, `sendsOut`, `licences` in the registration | `install.py entries:104` |

### 1.3 Scoring

- `motion_rules.json` is the only place for numbers: 9 categories, lengths, joint ranges, findings, and how an audition orders takes. Old reports are checked by the rules they name (`motion_rules.by`, `.of`).
- `score` always goes by rule 1, `scoreV2` and `passed` by the version in the report.
- An audition orders by status, cue, reference, score less 100 points per metre of sliding feet, cue strength, index (`motion_audition._rank`). The workbench has a copy (`04jt:243-250`). Since 3.1.0 a difference is only a warning, `row.differs` (`04jt reconcile`, 720).
- The table is BSL. The workbench may ask for it at run time, it must not copy it.

### 1.4 Receipts

- `studio/jobs/<id>/`: `request.json` (tool, arguments, `asked` = digest as the caller wrote it, `plugin.py:926-934`), `status.json`, `delivery.json` (digest of the status), `log.txt`, the files.
- Job id = first 32 characters of SHA-256 of `ruyi.hyperlink.v1/motion/` + request key, so the workbench knows it before it sends (`plugin.py:715`).
- `rlink`: operation, sources with SHA-256, files with size and SHA-256, checks, timeline, settings, and the audition or analysis itself (`motion_hyperlink.describe`).
- Every status query hashes all files again (`checked_status`). `source_artifact` hands on facts of a take only if path, digest and delivery fit.
- **Missing: nothing in the receipt says which request was approved.** `asked` is in `request.json` only.

### 1.5 What already behaves like a preflight or a confirmation

| Existing | Where | Useful for |
|---|---|---|
| Refusal before a job: empty room, contradictory contacts, impossible angles, wrong rig | `motion_quality.generation_preflight:47`, `motion_space.generation_preflight:72`, `motion_biomechanics.check_hard_ranges:59` | `blockers` |
| Validation of audition, phases, retiming, batch, patch | `validate` in `motion_audition`, `motion_phases`, `motion_time_map`, `motion_time_suggestion`, `motion_prompt_batch`; `motion_revise.window` | `compile` |
| Gaps in key poses, method, next | `motion_plan.plan:683` | stays its own tool. It is about poses, not about budget |
| "The project changed since you looked" | `motion_editor`: `expectedRevision`, grant with nonce, `expectedSources` | the pattern for binding |
| Nothing was started | `turned_down` → `{code:"motion.refused", executed:false}` | keep |
| Digest that is the same in both languages | `motion_phases.digest:51` and `04jss:43` (numbers as 8 bytes) | the method for the request digest |

`motion_quality`, `_space`, `_biomechanics`, `_audition`, `_phases`, `_time_map`, `_time_suggestion` and `_plan` load without numpy (tried), so the preflight can run in the stdio process. `motion_revise` loads it at the top: move `window` and `frame_count` out first.

## 2. The preflight today, by owner

| Part | Function | Lines | Goes to |
|---|---|---:|---|
| check fields, fill in defaults, name the wrong field | `04jya compile`, `04jyc compile`, `04jyd compile`, `04jye compile` | about 240, plus 45 of tables | engine |
| impossible demands | `04jya signedGap`, `impossibleCarry`, `blockers`; `04jyd normalized`, `blockers`; `04jyc blockers` | about 165 | engine |
| sentences and arguments for the generator | `guide`, `promptFor`, `generation`, `phrase`, `generate`, `batch` | about 150 | engine |
| repair proposal | `04jya repair`, `04jye begin`, `evidence` | about 80 | engine |
| choose from stock, match takes to roles | `04jyz shortlist`, `04jyc stock`, `assign`, `select` | about 110 | search stays, choosing moves |
| what a take missed before | `04jyz candidate`, `unnamed`, `shortfall`, `owner`, `verifiedPreview`; helpers in `04jy` | about 75 | engine, from its own records |
| next step | `04jyz decide:208`, `04jyc decide:136`, `04jyd notes`, `range`, `supports` | about 600 | engine |
| recheck of measured numbers | `04jyz criteriaPassed:747` | 33 | drops out, the engine measured them |
| ledger, ticket, reservation | `04jg` | 155 | **stays** |
| ref ↔ path, session, prompts by digest, reply, `costs` | `04jyz inspect`, `advance`, `submission`, `compact`; `04jyf` | about 290 | **stays** |
| evidence view for `inspect` | `04jyb` | 112 | stays, not a preflight |

- Ceilings: 3 generations, 12 candidates, 3 repairs, 4 reviews, 8 auditions, 3.6 million frame steps, 18 steps in all. Sets: 1, 7, 0, 0, 14.
- Prompts are never written down, only their digest (`04jya:127`, `04jyd:82`).
- A plan whose step was reserved and never answered ends. That is on purpose.

## 3. How the two find each other

- The workbench announces itself in `tools/list`: `params._meta["ruyi.hyperlink/host"] = {"preflight":[1]}`. Per request, so it also works if a later MCP version has no handshake. Old engines ignore it.
- The engine then adds the entry `motion_brief` with `_meta["ruyi.hyperlink/preflight"] = {"protocols":[1],"digest":true}`. **The live tool list decides**, as it already does for `idempotencyKey` and `expectedSources` (`04jyz refusal:74`). Not the version number.
- `call()` accepts the tool also when it is not listed. That gives `plugin.py cli motion_brief` for tests (`plugin.py:1129`).
- Workbench table (`04kb:16-31`): `motion_brief:{role:'query',host:true}`. `buildBridgedCatalog` (`04:3443`) leaves `host` tools out, so no model sees it. If the user switched the tool off, the old preflight is used.

Why not the alternatives:

| Alternative | Why not |
|---|---|
| MCP resources | read-only by address, no input. Neither side has them |
| A private JSON-RPC method | clean and costs nothing, but no other MCP client could ever use it |
| List it for everybody | 676 characters and a second way to start a motion. Decide later, with a trial |
| The engine keeps the plan | two ledgers. After a crash nobody knows which budget holds |
| Ask the person from the engine (MCP elicitation) | the workbench does not support it, and permission belongs to the workbench |

## 4. The call

`motion_brief`: read-only, immediate, no job, no file, no graphics card, no other project. It never looks for takes on its own.

### 4.1 Request

```json
{"protocol":1, "ask":"open",
 "brief":{"activity":"walk","seconds":3,"samples":3,"refs":["jobs/<id>/motion.npz"],"budget":{"generations":1}},
 "words":["A person jogs ahead."]}
```
```json
{"protocol":1, "ask":"next", "plan":{"…":"as returned"}, "words":["…"],
 "takes":[{"path":"jobs/<id>/motion.npz","sha256":"…","named":false,"tags":["walk"]}],
 "done":[{"job":"<32 hex>","tool":"motion_audition","request":"<64 hex>","cost":{"auditions":1},"lost":false}]}
```

| Field | Meaning |
|---|---|
| `brief` | the same fields as today, `phases`, `actions`, `patch`, `timeMap`, `suggestTimeMap` included. Paths instead of `rlink:` refs |
| `words` | the sentences, one or one per phase. Never part of `plan`, never written down by either side. They come back only inside `next.arguments` |
| `plan` | what `open` returned. At most 32 KB, as today (`04jyz:621`) |
| `takes` | what this project may use, chosen by the workbench. At most 40. The engine checks bytes and facts against its own records and says which it leaves out |
| `done` | the paid steps in order. The engine reads state and result from its own job folder. `lost` = reserved and never sent |

### 4.2 Answer

```json
{"schema":"ruyi.motion.preflight.v1","readOnly":true,"engine":"2.4.0","rules":3,
 "plan":{"digest":"<64 hex>","rules":3,"limits":{"generations":1,"candidates":3},"body":{}},
 "stage":"generate","reasons":["no_match"],"used":{},"exhausted":[],
 "next":{"tool":"kimodo_generate","arguments":{},"shown":["segments"],"cost":{"generations":1,"candidates":3,"frameSteps":6480},
         "request":"<64 hex>",
         "say":{"work":"generate","versions":3,"frames":90,"steps":24,"device":"auto","source":null,"writes":"studio"}},
 "takes":[],"candidate":null,"notes":[{"code":"weak_cue","text":"…"}]}
```

- `stage`: today's names (`blocked`, `audition`, `generate`, `repair`, `review`, `compare`, `resume`, `stop`, `ready`, `shortlist`) and one new one, `takes`. Then `wants` says what to look for: `{"skeleton","frames":[90],"words":["walk"],"limit":40,"wider":true}`. The search stays in the workbench because only it knows projects, labels and favourites.
- `next.arguments` is complete. `shown` names the part that goes to the model, so a step costs the model as many tokens as today.
- `say` has facts, no sentence. The workbench writes the sentence in both languages.
- `reasons` and `notes[].code` are stable names. `text` is at most 2,000 characters in all and is treated as data.
- A new plan needs `open` and `next` with takes, then one `next` per finished job and one more right before a submission (5.2, step 4).
- Time: a few file reads and hashes. **Guess**: below 200 ms with 12 takes. Give it a thread like the waiting status call (`plugin.py:1076`).

### 4.3 The request digest

`request` = SHA-256 over the line `ruyi.motion.request.v1`, the tool, the rules version and the arguments. `idempotencyKey` and `priority` are left out, a missing `expectedSources` counts as `{}`, numbers go in as in `motion_phases.digest`, keys sorted. It covers what the caller wrote, before the engine works anything out (the place of `rlink.asked`, `plugin.py:597`).
`asked` stays as it is. Repeated requests of older jobs depend on it.

### 4.4 Errors

As a result with `ok:false`, `executed:false` and a code, so the page can translate it. Never only a sentence.

| Code | When | The workbench |
|---|---|---|
| `motion.brief.field` | wrong value. `rows:[{field,limit}]`, at most 2 | today's sentence "brief.samples must be …" |
| `motion.brief.protocol` | unknown number. `supported:[…]` | old preflight, or "update Ruyi" |
| `motion.brief.take` | a take is gone, changed or not from this studio. `path` | `source_unavailable` |
| `motion.brief.plan` | digest of the plan wrong, or made by other rules | open again. Nothing was spent |
| `motion.brief.history` | the job of step `n` has another request | stop with `scope_changed` |
| `motion.refused`, `why:"request_changed"` | the submission is not the approved one | existing path: step is used up, state `not_submitted` (`04kb:781`, `04k:736`) |

### 4.5 Versions

- `protocol` is a whole number. New optional fields in an answer do not raise it. A new stage, a new tool in `next` or another meaning does.
- The workbench treats an unknown stage as a stop and says which program to update.
- The engine keeps protocol 1 for as long as a supported workbench speaks it.
- `rules` is inside plan and digest. If the engine is updated between proposal and yes, the yes no longer counts and the person is asked again.
- Publish the contract as `docs/ruyi-motion-preflight-v1.schema.json` with a text in both languages, **Apache-2.0**, next to `ruyi-hyperlink-v1.schema.json`. The workbench implements this and nothing else.

### 4.6 Size of the descriptions (5.3)

| | now | rule for 2.4 |
|---|---:|---|
| usual list | 162,959 | must not grow |
| list with `--short` | 76,134 (`motion_keyframe` 11,504) | at most 90,000 and 22,000. Reached already |
| `motion_brief`, only on request | – | at most 900. The draft has 676: top-level fields without prose |

- The help text goes into `motion_guide` topics (`brief`, `brief-phases`, `brief-actions`, `brief-edits`), read on demand.
- A test holds all three numbers. New 2.4 fields for sets and Unity have to fit too.
- Making the short list the default is another question and needs the trial of 5.3. The preflight does not depend on it.

## 5. What the person confirms, and how it is bound

### 5.1 What

| Moment | Asked today | In 3.4 |
|---|---|---|
| Making or continuing a plan | no, read-only | no |
| A generation, audition, repair or film | by permission mode: asked in `default` and `acceptEdits`, not in `auto` and `bypass`, blocked in `plan` and `dontAsk` (`07:1951`) | same rule, but the card shows `say` |
| More than the ceilings | new plan with a new budget, so new cards | same |
| Writing into a project | always `exec` (`07:598`, `07:632`), plus the engine's grant and revision | unchanged. **A proposal may never name an editor tool.** The workbench accepts only the four tools with `brief:true` in its own table |

- The engine can make the workbench ask, never spare a question. As with declarations (`04ja`, head of the file).
- The workbench keeps its own ceilings. A plan with higher limits is refused, whatever the engine says.
- Both kinds of thread use the same call (`RuyiHyperLink.call`) and the same card. Put `say` into `permissionCardFacts` (`07:2045`) and into the registered item, then page, small window and steward see the same.

### 5.2 The chain

1. Engine proposes and returns `request`.
2. The ticket signature covers plan id, step, previous step, tool and `request` (`04jg propose:92`).
3. The card shows `say`. A yes belongs to the call that carries this ticket. Changed arguments no longer fit and nothing is sent (`04jg mismatch:110`).
4. Before the reservation the workbench asks the engine again. Another `request` = nothing sent.
5. The step is written to the ledger with `request` and how it was allowed: this card, an earlier "allow in this thread", or the mode. Only then the call goes out, with `params._meta["ruyi.hyperlink/job"] = {"request":"…"}`.
6. The engine computes the digest of what arrived. Different → refused, no job. The same check comes before an existing job is returned for a repeated key (`plugin.py:687-705`).
7. The receipt carries `rlink.request`. A finished job with another digest does not count as this step.

(Passage left out.)

### 5.3

(Passage left out.)

## 6. Old and new together

HyperLink and the brief exist since 3.1.0. A 3.0.x workbench sees only MCP tools.

| | Engine 2.0 to 2.3 | Engine 2.4 |
|---|---|---|
| **Workbench 3.1 to 3.3** | as today | as today. It does not announce itself, so it sees no new tool. Its own preflight goes on |
| **Workbench 3.4** | no `motion_brief` in the list → own preflight, unchanged, no message | engine preflight. Digest checked on both sides |

**Plans already running**
- The first ledger entry says who plans: `planner:{by:"engine",protocol:1}`. Without it, it is the old one.
- A plan stays with its planner to the end. No change in the middle, no reset of a budget.
- Engine went back to 2.3: a plan of the engine stops with "made with engine 2.4". Its takes stay usable.
- Workbench went back to 3.3: it does not accept the new entry, because the plan id does not fit (`04jg records:74`), and says there is no complete brief. Nothing is spent twice.

**What engine 2.4 must not do to a workbench 3.1 to 3.3**
1. Show it a new tool with role `info` (section 0, point 5).
2. Put new issue names, actions, cues or status words into an audition that did not ask for them. The workbench then drops the whole report (`04jt:683`), and the plan ends with `scope_changed` (`04jyz:337-340`). The job itself stays done.
3. More than 128 files, 24 checks or 8 candidates per generation (`04kb:125-136`).
4. Require `_meta` or the digest from anybody.

Proof: record answers of 2.4 like `engine-answers.json` and read them with the `server.js` of v3.1.0, v3.2.0 and 3.3. For 3.4 also run a fake engine of 2.1.1 and 2.3.

Order: workbench first, engine second. 3.4 must work alone with engine 2.3, and engine 2.4 alone with workbench 3.3.

## 7. Both preflights on the same samples

### 7.1 Samples

One file format, `ruyi.motion.preflight.sample.v1`: brief, sentences (made up, never of a user), takes, then per step the job records and the expected answer.

| Group | From | About |
|---|---|---:|
| A fields and defaults | the table in "a rejected brief names the first wrong value", all published examples, both ends of every range | 400 |
| B impossible demands | each reason code three times: clearly fine, just fine, just not | 100 |
| C whole plans | the 55 `controlled` tests: single, phases, sets, `showAll`, patch, retiming, stop advice, reference, pins, failed and lost jobs, resume | 55 plans |
| D real answers | `fixtures/hyperlink-recorded` as history. Only 3 auditions, so record more with 2.3 | 26 now |
| E random | 5,000 briefs with a fixed seed, a third of them slightly wrong | 5,000 |

Counts of A, B and E are proposals.

- **Recording needs no change in the product.** Input is `inspect({action:'brief'})`, the engine's answers go through `client.callTool`, and the state lies on disk (`storeOf(project)` in the test). A test helper copies all three before and after each step.
- Recorded by the workbench's own code, so the samples are Apache-2.0 and may lie in both repositories, with the same SHA-256 pinned in both.
- Not taken over: tests with a forged report (for example "six-point authorization uses the declared ground even if the candidate is marked passed"). The engine reads its own checked records. Their file and digest part stays a workbench test. Write each one down with the reason.

### 7.2 Where they run

- Workbench: old code against the samples (proves that the recording is right), and the adapter against a fake engine that plays recorded answers.
- Engine: `test_motion_brief.py` builds a small studio from the job records and compares. No model, no graphics card, no numpy.
- Both together with the real engine: one script, by hand before a release, through `plugin.py cli motion_brief`.

### 7.3 What must be equal

| Class | Fields | Rule |
|---|---|---|
| hard | accepted or refused, first wrong field, plan with defaults, stage, reasons, tool, complete arguments **including the built-in English sentences**, cost, limits, chosen take, versions and their misses | equal, numbers by value |
| words | notes, limits in words, guide | reported. Keep them the same in 3.4, because they steer the model. Better wording later, on its own |
| allowed | a list in the repository, one line and one reason each | everything else fails |

Differences I expect, for that list:
1. The old plan inserts `kimodo_status` when a film was not checked lately (`04jyz recheck:426`). The engine checks the bytes itself, so the step disappears.
2. Two rooms that touch exactly: the workbench allows 1e-9 m (`04jya blockers`), the engine twice that (`motion_space:72`). Take the engine's.
3. "Made with settings this workbench does not know" (`04jyz unclear`) hardly occurs, the engine knows its settings.
4. `scope_changed` for contradictory reports cannot come up any more.

### 7.4 In the product

Setting `motionPreflight`: `workbench`, `compare`, `engine`.
- `compare`: the old one decides. The new one gets the same input afterwards, in the background. A difference writes only field names, codes and digests into the local log. No sentence, no path, nothing leaves the computer. The settings page shows "214 plans, 2 differ".
- `engine`: the new one decides. The old one is asked only in tests.
- An error or a time limit of the new one in `compare` changes nothing for the user.

### 7.5 When to switch

1. No hard difference in groups A to E.
2. No unexplained difference in `compare` on the maintainer's computer over real work (**guess**: two weeks or 50 plans).
3. With a real model: "two steps and stop", "carry a box through a narrow passage", "five separate actions". Each at least 5 times per side with the same model. Finished plans and number of submissions not worse. Measure the spread of the old one first.
4. Not reached: 3.4 ships with `compare`. That is a complete, releasable state.

## 8. Slices

Each can be released alone. W = workbench, E = engine.

| # | Slice | Needs |
|---|---|---|
| W1 | Card and steward list show the real job for a planned step, with the **old** preflight. Ledger notes how it was allowed | – |
| E1 | Request digest: compute, compare if `_meta` has one, write into the receipt. Registration gets `needs`, `storesText`, `sendsOut`, `licences` | – |
| W2 | Cut `04jyz` into host part and planner (`open`, `next`). Same behaviour. Recorder and samples | – |
| E2 | `motion_brief` with `open` for single clips: fields, defaults, impossible demands. Hidden. Groups A, B, E. Schema published | W2 |
| E3 | `next` for single clips, repair, films, `showAll` | E2 |
| E4 | phases; then sets | E3 |
| E5 | patch, retiming, stop advice, reference, pins | E3 |
| W3 | Announce, adapter to today's reply, `compare` mode | E2 |
| W4 | `engine` as default if 7.5 holds | E3 to E5, W3 |
| later | delete the old one when engine 2.3 is no longer supported (after 3.5) | W4 |

- **Guess** at size: about 1,300 lines of Python, 250 to 350 lines in the workbench. No lines disappear in 3.4: the backend grows.
- New engine files must be added to `runtime_payload.RUNTIME`, or the package lacks them.
- From W2 on, `04js`, `04jsa`, `04jss`, `04jt`, `04jya` to `04jyz` are frozen: repairs only, no new rule.

## 9. Traps

1. `solves_next` (`plugin.py:966`) starts a solver process after every tool whose name begins with `motion_`, if the warm worker is on. Except `motion_brief`.
2. `test_every_tool_says_how_it_is_used` and the size test need a third set: host-only tools.
3. The engine must not return a take the workbench did not name. Its studio holds jobs of all projects.
4. Do not send "all jobs of this project" as history, only those of this plan's ledger.
5. `kimodo/test_workbench.cjs` cuts workbench source between two markers. The piece now calls `ComponentRules` and `PublishedComponents`, which the test does not supply, so it should fail with 3.2 and later (read, not run). Use the real `server.js` instead.
6. Command-line threads (Claude Code, Kimi Code) cannot use planned steps at all: `restricted` refuses the ticket (`04k:596`, `12:344`). The new preflight does not change that. It should be named in the 3.4 plan, or solved there for both preflights at once.
7. Licence: the Python version is a rewrite of Apache code from the workbench. Simplest is to put `motion_brief.py` and its samples under Apache-2.0 in `LICENSING.md`. Nothing goes the other way. No legal advice.

## 10. For the plan to decide

| # | Question | Suggestion |
|---|---|---|
| 1 | Default of 3.4.0 | `engine` only if 7.5 holds, otherwise `compare` |
| 2 | Licence of `motion_brief.py` | Apache-2.0 |
| 3 | Does "allow in this thread" cover later generations of a plan? | leave it, record it, ask the user |
| 4 | Planned steps in command-line threads | own slice, after W3 |
| 5 | Show `motion_brief` to other MCP programs | not in 2.4 |

**Not checked:** engine 2.3 and 2.4 do not exist yet, so everything about them is a plan. No preflight was run on either side. `test_motion_*` of 2.2 have not been run by their authors on this commit. Line counts in section 2 are by function, rounded. Whether the MCP branch for 3.3 changes how `_meta` can be sent was not visible (nothing committed).
