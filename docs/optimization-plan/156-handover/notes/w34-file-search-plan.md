# 3.4: a better `file_search` instead of a library (plan, `claude/w34-file-search`)

**Goal:** the saving of the library (an eighth of the tokens) in the tool that is there. No second search, no new tool, no new page.

## What stops it today
1. **Only the first 60 documents.** A search takes the first 60 Word/Excel/PowerPoint/PDF files in folder order. Their text is already kept in memory (32 million characters), but the other files never get their turn, however often the search is repeated.
2. **Full text files push documents out.** If text files alone fill `maxResults`, no document is searched at all.
3. **Every line, in folder order.** `海棠物流|金穗轮胎|违约金` returns each line with any of the three words. The one place with all of them stands somewhere in the middle, or was cut off.

## What changes
| | Now | Afterwards |
|---|---|---|
| Documents per search | the first 60 | all whose text is kept, plus as many new ones as can be read in the same 12 seconds |
| Which are read first | the smallest of the 60 | those whose folder or file name contains a word of the pattern, then small ones |
| Kept text | 32 million characters in memory; gone when size or date changes | the same rule, 96 MB (32 million Chinese characters, or 96 million Latin ones); nothing on the disk |
| Hits in documents | every line, folder order | the best passages first, with file and place, within a fixed amount of text; the rest as a list of files with their number of hits |
| All lines | – | `allLines: true` gives exactly today's form |
| Hits in .md, .txt, .csv | every line | ranked together with the documents, if the folder has documents |
| Hits in code and other text, and folders without documents | every line | unchanged: whoever renames something needs every place |

**Best** means: the parts of the pattern that stand between `|` are counted. A passage with more of them comes first; a rare word counts more than a frequent one; words in the rest of the file and in its path count a little. No model, no index, nothing to keep up to date.

**Privacy protection:** unchanged. While it is on, documents are not searched and no text is kept; switching it on throws the kept text away.

## The answer must not get worse: test without a model
The 120 invented questions on the 10,004 documents of the gate. The patterns are the ones that the model really used in the paid runs (510 searches), replayed against the old and the new tool. For the 60 questions with an answer:
- is the passage with the answer in the result; is the file with the answer named;
- how many tokens does one search return.
**Bar, fixed before the first measurement:** neither of the two counts falls below today's; tokens per search with hits in documents at most half. Cold (first search after the start) and warm are measured apart.

## Slices
1. **This one:** the table above, with the measurement.
2. Reading on in the background after a search, with low priority, so that a large folder is complete after minutes and not after dozens of searches. Needs a decision how long and how loud.
3. Only if 2 is not enough: kept text on the disk. That needs the rules of the library for permission, backup and removal, so not without a decision.

## Not covered by the test
Whether a model asks better or worse with the new results. That needs a paid run and the user's yes.

---
# Result of slice 1 (24 December, `claude/w34-file-search`, tip `d0fa0c519`)

The real tool on the 10,004 invented documents, 60 questions with an answer. "Today" is `int/3.3`.

| | Today | New |
|---|---|---|
| **The searches a model really made** (134): passage with the answer | 17 of 60 | **21** |
| the right file is named | 31 | **56** |
| characters per search | 7,631 | **4,050** (53 %) |
| **One search with the words of the question**: passage with the answer | 0 | **53** |
| the right file is named | 0 | **59** |
| characters per search | 37,988 | **6,330** (17 %) |
| Time per search in this folder, same load | 25 to 32 s | **about 4 s** |

**The bar:** neither count fell, both rose. "At most half as long" is missed by a little in the first case (53 %).

**The first search after a start**, when hardly anything has been read (12 seconds of reading):
| | Passage with the answer, words of the question |
|---|---|
| file names that say what is inside | 27 of 30 |
| names that say nothing ("scan 4327.docx") | **3 of 12** (12 of 12 once everything was read) |

That was the case for slice 2 (below).

- The order alone is not enough: the model mostly asked for company names only, and the passage with the answer does not contain them. The description of the tool now says to join the words of the question with `|`. **Whether models do so has not been tried**; that needs a paid run and the user's yes. The words of the second case come from the library runs, where the same model could ask for words.
- The weights were chosen on one half of the questions and confirmed on the other.

## How it works now
- `rg` alone finds the hits in .md/.txt/.csv; documents are searched in a thread of their own that reports as it goes. The user's pattern never runs in the main program, and names are compared as plain words.
- Private files of Ruyi go before anything is read, put in order or counted (`03 withoutSensitivePaths`). Until now every file was asked one by one; that took most of the time.
- Kept text: 96 MB in memory, thrown away when a file changes and when protection is switched on.
- A folder without documents: 928 random searches, all the same as before.

## Review
Twice by an independent agent, 19 points. All are repaired except one small one that 3.3 has, too.

## Not covered
- Real documents of an office. All of these are invented, short and clear.
- Real long PDFs over several searches.
- A paid run with a model.

---
# Slice 2: reading on in the background (25 December, tip `afc58b00c`)

**What happens now:** what a search had no time for is read after the turn, into the same memory. After a restart the memory is empty; when a thread is opened that searched documents before, its folder is read before anybody asks. The code is one module of its own, `13bs-document-reading.js`.

**What it is good for:** the first search after a start, in the folder whose file names say nothing (12 questions, 6,336 documents):

| Read before the question | Passage with the answer |
|---|---|
| nothing (until now) | 3 of 12 |
| 1,000 | 4 |
| 3,000 | 6 |
| 4,500 and more | **12** |

On a free computer it reads about 18 documents a second (measured as processor time: 528 documents in 28.8 s). So 1,000 documents take about a minute, 4,500 four to five. A folder with a few hundred is ready before the user has typed the question.

**The limits, as they were asked for:**

| Asked for | How it is |
|---|---|
| only folders the thread may read | only the folder that the thread searched; asked again before every batch with the thread's settings and model of that moment; private files of Ruyi are sorted out again each time |
| never while a turn or a backup runs | not during any turn, team run, scheduled task, work of the steward, request of an outside program, backup, restore or move; what begins stops it within 0.2 s |
| stops with the program | yes; also after a hard kill the reader is gone at once |
| gives way when the computer is busy | waits while more than half of the processors are at work or less than 1 GB of memory is free; the reader has the lowest priority. At 100 % load it did not even begin (80 s watched) |
| a size limit | the 96 MB of text as before; it never pushes out text that was used in the last half hour. At most 2 GB and 20,000 files per folder |
| nothing outside of memory | nothing. The log has one line with numbers, no names |

**Decided myself:** nothing is read under privacy protection. A file that is only in the cloud (OneDrive) is not touched, because reading would download it. A file is read in one go and closed, and on Windows it can be renamed meanwhile, so saving in Word is not held up. There is no switch and no display; both can be added.

**Slice 3 (text on the disk) is not needed for this.** It would only help in folders with many thousands of documents, in the first minutes after a start.

**Not tried:** a real OneDrive folder, a real network drive, a computer on battery (the program cannot see that).

## The paid run, for the user's list
1. **Cost:** about 4 to 8 yuan with deepseek-flash for the 60 questions, once. (Today's tool cost about 4 yuan for 30 questions; a search now returns about half.) It needs a new key, the old one is not used any more. Only invented documents are sent.
2. **What it shows:** whether a model really asks with the words of the question, as the description of the tool now says. If it does, one search finds the answer in 53 of 60 cases instead of 21, and whole answers cost less. If not, the description has to change before 3.4.

## Review of slice 2
By an independent agent, in two rounds, 17 points; all repaired. The most serious ones: privacy protection did not stop the background, because the question that the search asks only has an answer inside a turn; and the checksum of the document reader in `13be` was the old one, so documents could not have been read under protection. For most limits a script took the limit out of the code, and the tests noticed it.

Two of the repairs help the ordinary search, too: documents with a path of 260 characters and more are read, and a file that another program holds for a moment is not remembered as unreadable.

## When merging
`int/3.3` up to `59d9112f3` is merged into the branch. One rule of 3.2.1 had to be carried over: an `rg.exe` or `python.exe` that lies in the work folder is not started, also not by the ranked search and the background. Later: regenerate the lists, put the numbers of `facts.json` into both READMEs. A change to `native-file-read.py` needs its new checksum in `13be` (`unit/local-helper-digest.test.js` says so). The descriptions of all tools together are just below their limit (`unit/tool-schema-budget.test.js`).
