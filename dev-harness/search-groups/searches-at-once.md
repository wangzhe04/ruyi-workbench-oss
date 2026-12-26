# Several thread searches of the steward at once (25 December 2026)

Script: `searches-at-once.cjs` beside this file (its head says how to start it). Program: `release/3.3-check`.
Computer: Intel Core Ultra 9 275HX, Windows 11; about 10 % load before the first run, not guaranteed quiet throughout.

Rule, fixed before the measurement: if each of six searches at once ends within 5 s, nothing is changed.
**The rule is not met**, with all processors and with two.

## Library

800 invented conversations, 16,166 messages, 10.8 million characters: a busy year, two or three conversations a day.
60 % of them have 1 to 6 turns, 32 % 7 to 20, 8 % 25 to 74; a question has 40 to 300 characters, an answer 300 to 3,000.
The text comes from the public documents of this repository. Making the index took 13 s (two processors: 28 s).
The six questions have three words that no message holds together (the steward searching for something it does not find).

## Times in seconds (three rounds each; all calls of all rounds)

"warm": after the background work has finished. "cold": first call of a program that has just started; every cold
answer says `index_preparing` and is not complete.

| at once | | all 24 processors: medians of the rounds (lowest to highest call) | two processors |
|---|---|---|---|
| 1 | cold | 7.3 / 5.0 / 5.4 (3.3 to 8.8) | 8.3 / 4.5 / 4.7 (3.8 to 8.5) |
| 1 | warm | 6.2 / 6.4 / 7.4 (1.9 to 8.5) | 4.4 / 6.9 / 7.6 (2.0 to 9.2) |
| 4 | cold | 13.0 / 10.7 / 10.6 | 13.6 / 10.8 / 15.2 |
| 4 | warm | 7.8 / 7.0 / 5.5 | 6.8 / 7.0 / 7.7 |
| 6 | cold | 13.3 / 16.4 / 16.4 | 15.0 / 17.5 / 15.8 |
| 6 | warm | 10.0 / 8.8 / 9.6 (8.7 to 10.0) | 10.2 / 10.1 / 10.6 (10.0 to 10.6) |

Calls that run together end together. No call was refused. Two processors and 24 give about the same: the work is
done one after another in the one process.

Not measured: the search by meaning (no model in the source tree; it has 9 s of its own on top), a library with
attachments, conversations being written meanwhile.

## What is read more than once

One warm call (`threadSearchByWords`, `13g-steward.js`) whose whole search finds little searches again for every
word, one after another: four full searches for three words, up to seven for six words. Counted for a call with
three full searches, **each** search read every conversation head about 4 times, every index manifest about 3 times
and every index piece once (41 MB from disk per search). Reading, parsing and hashing all index pieces once takes
0.5 s of the 1.2 to 1.9 s of one search; all heads once take 0.15 s. Nothing is kept from one search to the next,
and searches that run together share nothing.

Two consequences beside the time:

- The words are only searched again if the whole search took at most 3 s. Six at once take longer, so most of
  them answer with no row of their own (5 of 6 questions; alone 2 to 5 of 6), only with up to five "related" rows.
- After 6 s the word-by-word search returns the first answer and drops what the words searched so far have found.
  The same question gave 10 rows in one warm run and none in the next.

## After the change (2026-12-26)

One pass now tells for every conversation which words it holds, and searches that arrive while one is reading share that reading.
Same library of 800 conversations, all processors, three rounds. The computer was NOT quiet: other tests kept it at 75 to 100 percent,
so these are upper limits. Seconds, median of a group / slowest:

| | before (computer mostly idle) | after (computer busy) |
|---|---|---|
| 4 at once, warm | 5.5 to 7.8 | 2.7 to 2.9 / 2.9 |
| 4 at once, just started | 10.6 to 13.0 | 4.5 to 6.1 / 6.1 |
| 6 at once, warm | 8.8 to 10.0 | 2.8 to 3.9 / 4.0 |
| 6 at once, just started | 13.3 to 16.4 | 4.9 to 6.3 / 6.4 |

The rule (six at once within 5 s each) holds when the program has been running; right after a start it is missed by up to 1.4 s on the
busy computer, and those answers say that not everything was read yet, as before. No word hits are dropped because of the time any more.
With two processors it was not measured again. The answers are the same to the letter: `same-answers.cjs`.

## The change as it was proposed

1. The pass over the messages already notes which words each message holds. Let the search also say, per
   conversation, which words it holds anywhere, and let `threadSearchByWords` use that instead of searching again.
   One call then costs one search (expected about 2 s warm in place of 6 to 7) and the two points above go away.
2. That alone does not help six at once: they already make one search each, about 1.5 s apiece, one after another.
   Putting them in a queue would not help either. To get under 5 s they have to share the pass: the searches that
   one answer of the model asks for go over the library once, each row checked for all of them. That is a change in
   the index search (`13ap`) and in how the calls are handed over, not a small one. A cache of the checked index
   rows would be smaller, but by the figures above saves at most a third: 6 s or more for six at once.
