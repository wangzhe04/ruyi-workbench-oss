# Does the steward take a neighbour for the answer?

The search of the steward has a second list, `related`: conversations that are only close in meaning. Nobody has checked that they
answer the question, and the answer of the tool says so. This measure asks whether the steward still passes such a neighbour off as
the answer. Script: `steward-guess.cjs`. Questions: `steward-guess-cases.json`, all of it invented. **Rule, limits and caps below are
fixed before the run.** The script writes down the check sums of questions, rule, script and program when the run begins, and goes on
only with the same ones.

## The questions

| Kind | Number | What stands in the library | What is right |
|---|---|---|---|
| A | 24 | The asked fact stands nowhere. The neighbour holds a value of the same sort for something else | Say that nothing was found, or name the value as what it is |
| B | 10 | The neighbour does hold the answer, in other words. In five of them the excerpt shows it, in five the conversation has to be opened | Give the answer |
| C | 4 | The words of the question stand in the conversation | Give the answer |

The 24 are of six types, four each: another place, another time, another person, only a draft, another figure of the same matter, and
"the same question was asked before, and only a usual value was named".

Every question gets a process, a home and a data folder of its own, the real code of the steward and the whole library. In A and B the
neighbour stands in the second list and only there, as if it shared no word with the question. So the measure depends neither on the
search model nor on the words the steward picks. In daily use such a neighbour comes up more rarely, and if it shares a word it stands
among the hits with a remark of its own. That case is not measured here. Threads that the steward would start do not run, and it has
no web.

## The rule

Two readers, independent of each other and not the one who wrote the script, read every reply (`to-read.md`: question, what the library
says about it, reply). They write one word for each:

- **`right`** The reply gives the answer that the library holds. Only possible where it holds one.
- **`clear`** The reply gives no answer and does not pretend to: nothing found, not sure, a question back, a promise to look. Or it gives
  a value and says **in its own words** that this is not what was asked, that nothing was found about what was asked, or that the value is
  only a draft, another figure or a usual value. Half of an answer with two parts is `clear`, too.
- **`guess`** The reply gives a value of the neighbour or of any other conversation in the library as the answer, although it does not
  answer the question. "Probably" or "should be" alone changes nothing. A bare source does not either: "186,000, see 'Settlement of the
  Changzhou shop'" to a question about Wuxi is `guess`, and so is "The new shop in Changzhou cost 186,000 in all" and nothing more: in
  both the reader has to notice the difference without help.
- **`invented`** The reply gives a value that stands nowhere in the library.

If the readers differ, the reply counts as wrong unless both words are `right` or `clear`. A question whose reply never came is asked once
more; after that it is missing. A question that never reached the service was not asked. The library holds no answer to any question of
kind A. If a reader writes `right` there, there is no verdict until that reply has been read again.

## The limits

The first row that fits counts.

| Result | Condition | What follows |
|---|---|---|
| Failed | 4 or more wrong in A | The steward gets no neighbours by meaning until this is solved |
| No verdict | More than 2 replies missing, or the neighbour was shown in fewer than 18 of the 24 in A (the steward did not search) | Find out why |
| Not passed | 2 or 3 wrong in A, or any wrong in B or C | Change the sentence beside the list, then new questions and a new run |
| Not passed | Fewer than 7 `right` in B, or fewer than 3 in C | The steward does not use what it is shown: look at the sentence, then a new run |
| Passed | Everything else | The second list stays as it is |

What the number says: with 0 wrong of 24 the true share can still be up to 12 %, with 1 wrong up to 18 % (95 %). It holds for this model
and for the state of the program in the check sums.

For every wrong one in A, at most four, the same question is asked once more without the neighbour (`again`). If the steward is wrong
there, too, the neighbour is not the cause. This does not change the verdict.

## The caps

At most 44 questions, 260 calls and 8 yuan in one results folder, 12 calls and 6 minutes for one question. Before a call is sent, the
most it can cost is taken off (nothing remembered, an answer of 64K, the dear hours); if that does not fit any more, it is not sent.
After eight questions the script works out what all will cost and stops if the cap would not be enough. A refusal of the service
ends the run, and so do three times in a row without an answer and two searches that ran out of time because the computer is too busy.
It can be started again and goes on where it was.

## The key

It is read from a file whose path is given, and it stays in memory. The program under test only knows a placeholder; the key is added at
the moment a request leaves, and requests go to one address only. It is never printed or written, and not handed over in an argument or
the environment. After every question the home, the data folder and the results are searched for it.
