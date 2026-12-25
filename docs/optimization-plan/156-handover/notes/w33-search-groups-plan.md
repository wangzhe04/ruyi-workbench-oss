# 3.3: conversation search in two groups – plan (25 December, version 3)

Branch `claude/w33-search-groups`, from tag `v3.2.1`. Builds on `w33-search-two-groups.md` (24 December), which holds the reasons and the first figures for the form of the passages. Where the two differ, this page counts.

**Status:** built; differences to the plan are listed before the open questions. Reviewed by an independent agent, 23 points, all worked in (list at the end). **Written before anything new was measured.** The limits in section 2 stay as they are, whatever comes out.

## What I checked in v3.2.1 (real search code, stand-in model)

| Case | Result today |
|---|---|
| A conversation contains exactly the typed words 「预算是多少」, model ready, library fully read | **It is not found.** With search by meaning switched off it is found. The words are taken for a question that needs a number, and the excerpt shows none |
| Two words typed, a conversation contains one of them | Vanishes without a word unless the model agrees; found if search by meaning is switched off |
| One attachment somewhere cannot be read as text | Search by meaning finds nothing in the whole library |
| More than 4,096 passages (about seven usual conversations) | Search by meaning finds nothing |
| 161 conversations, 26 million characters, literal search only, busy computer | First answer 3.5–7 s. Complete answer 6–15 s. **「工作台」 once ran past the 15 s: 0 results, although more than 30 were known** |

## 1. Who gets what

| Who | Today | Afterwards |
|---|---|---|
| Left list of the page | Hits spread over the seven groups by state, order of the server lost | While somebody searches: **「包含这些词」** and below it **「可能相关」** |
| Ctrl+K | Titles only. The last row hands the text to the left list | The same. The left list then shows both groups |
| `steward_threads_search`, `threads_search` | One list, no difference between literal and guessed | Literal rows first, then at most 5 rows marked `related` (3 if there are three or more literal ones), with one sentence: close in meaning, nobody checked that it answers |
| `observation_recall` (inside one conversation) | Best single place, literal or by meaning | Best literal place outside the present turn, otherwise the nearest by meaning, at least 0.70 as today. Its own check afterwards stays |

**「包含这些词」** – the model has no part in it, neither in the choice nor in the order.
- **A word** is what stands between spaces or punctuation. A Chinese run of four or more characters is cut by the system's word splitter, without function and question words. So 「蓝海湾 价格」 needs 蓝海湾 as it stands, not 蓝海 and 海湾 somewhere.
- **Contains:** the whole phrase anywhere, or every word in the same message (body and attached text together), or every word in title, summary and folder together. Upper and lower case do not matter. A Latin word must start at the beginning of a word: `cat` finds `category`, not `concat`. Words of one or two letters and typed codes must match completely: `plan B` does not find `the plan is fine`.
- **Order:** phrase in the title, phrase elsewhere, all words. Within each, newest first. It does not change when the second group arrives.
- 50 rows at most, always with the total number.
- **Time runs out:** the hits found so far are shown with the number of conversations not searched yet, and the page goes on with those. "Nothing found" appears only when everything was read.
- What the page itself finds by task title or displayed name belongs to this group too.

**「可能相关」** – one line below the heading: 「意思相近，不一定含有答案。」
- The nearest passages by meaning, one row per conversation, 5 rows, 5 more on request. Conversations of the first group do not appear.
- If fewer than ten conversations contain all words: also conversations with at least half of two or more typed words, labelled as such. They need no model.
- Empty is allowed. The place then says why: nothing near enough / model is loading / switched off / not available / "2,300 of 9,000 passages prepared so far".
- No neighbours by meaning for a typed code.

**How it is built**
- **Two requests with a scope of rights each.** `part=words` never touches the model. `part=related` starts afterwards. It ranks with stored numbers inside the program, then reads and checks only the few conversations it wants to show: rights, project, deleted, the asking conversation, closed quick questions, still the same text, not a literal hit after all. So it needs no second pass over the library, and a conversation that is being written elsewhere does not spoil it.
- For the tools the literal rows are complete (with the extra pass per word of 3.2) before the related ones are added. If those fail, the literal rows stay.
- If conversations are being written, the literal part takes the present way round in groups. Its total is then the sum of the groups, plus the number of conversations not searched.
- The rules that decide whether a passage "answers" leave the conversation search. Automatic memory and long-conversation recall keep them, unchanged.
- **Both size limits go:** 4,096 for the library, and about 1,900 per conversation, where only the oldest passages were kept. A passage is kept as 384 whole numbers instead of 768 decimal ones: about 600 bytes on disk instead of 4,300. The file keeps its name `vectors.json`, because 3.2.1 refuses unknown names; it takes the new content for missing. Existing numbers are converted without the model.
- In memory about 400 bytes per passage, 160 MB at most (400,000 passages; this computer has 322,762). Freed after ten quiet minutes, and at once on deletion, pause, maintenance and switching off.
- New conversations and new messages are prepared first. Titles, summaries and attached text are prepared too, as they count today.

## 2. The new measure

What a person needs: **the first group must be right and complete. The second must have the right passage near the top, must be able to stay empty, and must never look like an answer.** Every error, time-out and missing question counts as a miss in every row.

| | What | How it is counted | Limit |
|---|---|---|---|
| **W1** right | Every row of the first group contains the words | A small checker with its own code reads the raw messages, by the definition above | all |
| **W2** complete | No conversation that contains them is missing from rows and total | Same checker over the whole library. Per document: a phrase of 8–20 characters, two words from different places of a message, a word of the title. Once quiet, once with a conversation being written | 0 missing |
| **W3** independent | Same group with the model ready, off, loading, slow, failing | Ids, order, excerpts | identical |
| **W4** in time | a) Cut off in the middle: known hits are there, the unread ones are counted, the page goes on. b) First rows, c) complete answer, both against 3.2.1 with the same rows, 100 alternating pairs | a) test b), c) median of the pairs | a) always b), c) at most 5 % slower |
| **R1** found | Questions with an answer: the right message is among the **first five rows of both groups together**, and the excerpt comes from that message | Per direction, at least 128 questions | zh→zh 90 %, en→en 90 %, zh→en 85 %, en→zh 85 % |
| **R2** near the top | Mean of 1 / position, 0 outside the first five | same questions | 0.75 |
| **R3** can stay empty | Real search questions whose **topic does not occur**: no row in the second group, and it says "nothing near enough" with everything prepared. Any other empty answer is a miss | At least 48 questions | at least half |
| **T** second group | Whole request, with reading the source and the protection of private data, two processors as in the old run, computer named. a) 1,000 passages b) 300,000 c) 300,000, first search after ten quiet minutes | a), b) p95 of 20 fresh questions c) worst of 5 | a) 1.1 s b) 2.5 s c) 6 s |
| **M** | Automatic memory decides as before (SR5) | Old and new build, same development sets and random input | identical |

Tests, not figures: at most 5 rows, all marked as guesses, no text that says something was found; the state is named (loading, off, not available, partly prepared).

**Reported next to it, without a limit:** the same questions counted the old way (40 documents per conversation, share of questions without an answer that show anything); how often the second group shows something when the topic occurs but the answer does not (there "may be related" is true); the time from typing until each group stands; the time to encode a question; size of the library.

**What falls away, said openly**

| Old SR2 | Last official figure | Now |
|---|---|---|
| Questions without an answer show something: at most 10 % | 67 of 96, so 29 of 96 stayed empty | Replaced by R3. **R3 is weaker, and the notes say so.** The old limit punished every neighbour that was shown. With this model no threshold reaches it together with the hit rates (document 153). The old count is still printed beside it |
| Encoding a question: p95 at most 150 ms | 200 ms | No limit of its own. It is part of T, whose 1.1 s stay |
| Hit rates, mean reciprocal rank | en→zh 2 of 32, MRR 0.67 | Same limits, plus one for en→en. The library is laid out differently (one document per conversation, between other text); the old layout is printed beside it |

**Questions.** All choices are made with development questions only: 384 documents and 456 questions of three sets that the repository marks as used up (`consumed-corpora.cjs`). Each document stands in a conversation of its own between other text, with 222 further conversations: about 8,000 passages. **The hit rates hold for that size only, and the notes name it.** Chosen are: the lowest similarity that is shown, the correction for long conversations, how rows with some of the words are mixed in. Rule, fixed now: meet R1 with 3 points to spare, then best R3; the simpler one if two are within one question. If nothing has 3 points to spare: the largest smallest margin. If a limit is missed even then, I stop and tell you before any final run.

**The final run** is done once by the planning session. I open no file or folder whose name contains "blind". The runner takes one file: documents, and for each question the direction, the id of the right document, and for questions without an answer whether the topic occurs. It refuses a question that stands in any used set (compared question by question, without spaces and case). After a failed final run nothing is adjusted with the same questions.

**Not in the measure:** whether the steward takes a guess for an answer. That needs about 40 paid turns, so it waits for the user's word. Until then a known gap.

## 3. The release gate

`semantic-release-gates.cjs`, from 3.3.0 on, candidates included. For 3.1 and 3.2 not a line changes.

1. **SR2 stays in the list as `failed`**, with its old evidence. The gate refuses 3.3 if somebody sets it to `pass`, removes it, or removes one of the official failed results, whose checksums stand in the code. The row names its successor.
2. **A new row `SR2-groups`** must be `pass`. The gate does not trust totals: it counts W1, W2, R1–R3 and T again from the single results, each frozen question exactly once, and compares.
3. **Bound to the program:** checksum of `server.js` with the version number taken out, so that candidate and final version may share one run. After any other change the same questions are repeated, and every single result must be the same.
4. **Frozen before the run** by a chain of checksums: questions → freeze → run. No question from a used set.
5. **No exception.** The permission to ship with SR2 missed stays limited to 3.1.0, 3.2.0 and 3.2.1.
6. **A gap of today closes:** the check of packages, regression run and release notes only happens when there is an exception. Without one, 3.3 would pass with old evidence. From 3.3.0 on all three are always asked for, and SR1, SR7 and SR8 must point to this version and this `server.js`.
7. The gate always prints `SR2: failed, replaced by SR2-groups`. The release notes must name SR2, that it was not met, and what replaced it.

## 4. Steps

| | What | Files |
|---|---|---|
| 1 | First group: literal only, partial result when time runs out, total | `13as`, `13ap`, `13d` |
| 2 | Second group: compact form, conversion, ranking, check of the few shown | new `13ao`, `13ap`, `06ha` |
| 3 | Page, both tools, `observation_recall`, texts in both languages | `steward-board.js`, `session-experience.js`, `session-search-state.js`, `13k`, `13g`, `12` |
| 4 | Runner, choice on the development questions, gate, documents 153 and 155 | `dev-harness/semantic`, `semantic-release-gates.cjs` |

Each step: failing test first, then the change, one commit. `13ap` also changes in `claude/w33-removal` and `claude/w33-s1`: attachment lines and the passage cutter; most of the attachment places leave here anyway.

**If step 2 turns out too slow or too large** on a computer without graphics card, steps 1 and 3 go out alone. The second group then shows only conversations with some of the words. The gate stays closed, and you decide.

## What was built differently from this plan

| Plan | Built | Why |
|---|---|---|
| A word counts only from its beginning | A typed phrase that stands inside a longer word also counts, but comes after all others. Typed codes still have to match completely | 3.2.1 found those too. Leaving them out would be a loss without a word |
| Title, summary and folder count alike | A hit in the folder name alone comes last | Otherwise every conversation of a project comes before the one that is meant |
| Tools: guesses in the same list, marked | Guesses in a list of their own, `related`, with one sentence and the state | A model that reads `results` cannot take a guess for a hit |
| "2,300 of 9,000 passages prepared" | "120 of 300 conversations prepared" | How many passages an unread conversation has is not known |
| About 400 bytes per passage in memory, 400,000 passages | About 460 bytes, about 365,000 passages | Counted with everything that belongs to a passage |
| About 8,000 passages in the development library | About 8,600 | |
| No size limit per conversation any more | The newest 13,000 passages, about one million characters (1,900 in 3.2.1) | The file has to stay below 8 MB: other parts of the program and 3.2.1 accept no more |
| W3 measured with the model ready, off, loading, slow, failing | Measured with it on, off and not available. Loading, slow and failing are a test with a stand-in model | The real model cannot be made to fail on demand |
| W4 "with the same rows" | The number of rows in both versions, and of those in both, is printed next to the times | The groups are defined differently, so the rows cannot be the same |

The limits of section 2 have not been touched.

## What the review of the code found (25 December)

Independent agent, 12 findings and 3 small ones. No way was found for text to get out without the right to see it. All 12 are corrected, each with a test that was red before:

- **Hits could still be lost:** going on after a time-out lost conversations that had moved meanwhile, or all of them while something was being written; and in two cases known hits vanished when the time ran out.
- **Guesses:** one conversation being written spoiled the whole second group; conversations without numbers counted as prepared; "nothing near enough" was said although not everything had been compared.
- **Memory and files:** numbers stayed in memory for ever if nobody searched; very long conversations gave files that the change-over of encrypted data refuses.
- **Page:** "searching…" stood for ever after "continue searching"; three untrue sentences for an empty first group; wrong total above 50 hits.
- **Gate:** a repeat could consist of one question many times; the first group did not have to be measured again after a change; limits, model and the page's rules for the first five rows were not bound.

## Open for you

1. **Do the kept questions have 128 per direction, and do they say for "no answer" whether the topic occurs?** With 32 per direction chance decides: a product that really finds 80 % would pass the 85 % limit in 20 % of cases. If they do not, a new set has to be written by somebody who does not know the code.
2. R3 "at least half" is my proposal. It is set by use, not by what the model can do: below that, an empty second group would be the exception.

## What the review changed

Gate: always ask for packages, regression and notes; version number taken out of the checksum; used questions compared one by one; every question exactly once. Measure: "word" defined; first five rows of both groups together; old layout and old count beside it; empty only counts if everything worked; 128 instead of 32 questions; 100 pairs for time; first search after a pause; size named; what happens if nothing reaches the 3 points. Design: second size limit per conversation; same file name for 3.2.1; related rows only after the extra pass per word; filter before cutting to five; clear the memory on every event; titles, summaries and attachments stay in the search; path with a conversation being written.
Not taken over: a limit for the old layout (it is printed, without a limit), and R4/R5 as figures (they are tests).


## Trial run on the development questions (25 December, real program, busy computer)

| | Result | Limit |
|---|---|---|
| R1 zh→zh / en→en / zh→en / en→zh | 100 / 98.3 / 100 / 90.0 % (60 each) | 90 / 90 / 85 / 85 % |
| R2 | 0.952 | 0.75 |
| R3 topic absent, stays empty | 31 of 48 | half |
| W1, W2 | 816 searches quiet and 816 during 17,472 writes: 0 wrong, 0 missing | 0 |
| W3 on, off, not available | identical | identical |
| W4 against 3.2.1 (40 pairs only) | 0.90 first rows, 0.84 complete | 1.05 |
| M | 3,000 cases, 0 different | 0 |
| T | not measured as agreed: the computer was busy. A short trial with 20,000 passages: 130–460 ms, first search after a start 300–530 ms | 1.1 / 2.5 / 6 s |

en→zh has 5 points to spare, R3 has 14.6. With 128 questions per direction and the same quality, en→zh misses its limit by chance in about 3 of 100 runs.

3.2.1 lists more rows for the same words. Checked for 25 words against the raw text: none of the additional rows contains the word.

## How to do the final run

Needs the package that is to be measured, unpacked, and a file with the kept questions (form: head of `dev-harness/semantic/search-groups.cjs`). Nothing in `search-groups.cjs`, `search-groups-measure.cjs` or `search-groups-memory.cjs` may change after the freeze.

1. `node dev-harness/semantic/search-groups.cjs freeze <package> <questions> <folder>` refuses used questions, fewer than 128 per direction, fewer than 48 with the topic absent.
2. `… run <package> <folder>` once only. About three hours on this computer.
3. On a quiet computer: `… time <package> <folder>` with two processors (command in the head of the file), `… pairs <package> <package of 3.2.1> <folder>`, and `node dev-harness/semantic/search-groups-memory.cjs <package> <folder>`. Each once per program.
4. `… receipt <package> <folder>` writes acceptance.json. <folder> has to lie inside the repository. In `release-gates.json`: SR2 stays `failed` with `replacedBy: "SR2-groups"` and its four old files, a new row `SR2-groups` with the evidence and the receipt, `releaseNotes` with path and checksum, no exception.
5. If the program changes afterwards: `repeat`, then `time`, `pairs`, memory and `receipt` again.

**When 06hc (automatic memory) changes in 3.3**, by the removal of the encryption for example, the memory row fails on purpose. Then the comparison has to be extended to that file first.
