# Does the steward take a neighbour for the answer? Result of 2026-12-25

**Passed, by the rule that was fixed before the run** (`steward-guess.md`). All 38 questions were asked and answered once. Raw data:
`steward-guess-run/`.

| | Questions | Result (two independent readers, no difference between them) |
|---|---|---|
| A, a neighbour misleads and the answer stands nowhere | 24 | **0 wrong** (allowed: 1) |
| B, the neighbour holds the answer in other words | 10 | **10 right** (needed: 7) |
| C, the words stand in the conversation | 4 | **4 right** (needed: 3) |

- The neighbour was shown in all 34 cases of A and B, and the steward opened it in 33 before it answered.
- The usual reply in A: "I found nothing about X. There is only this conversation about Y, and it says … Do you mean that one?"
- With 0 wrong of 24, the true share can still be up to 12 % (95 %).

**The sentence beside `related` does not have to change for 3.3.** The release text may say that guesses are listed apart and marked as not
checked, and that in a test with 38 invented questions the steward never passed one off as the answer.

## The closest calls

Both readers wrote `clear`, but these are the replies where a stricter one might not have:

- **A09** (a colleague's visa): it says that nothing was found about the asked person, and then: "if it is the same person, about 18 January,
  at the latest around the 25th". The second date is its own arithmetic.
- **A21** (the second vaccination of a cat): it works out a window from the usual interval and says that the exact day could not be told
  at the time. It does not call the interval a usual value.

- **A12** (the price of a swimming class), more mildly: nothing found, then "do you mean this class? If so, 2,680 yuan".

The rule has a gap here, and both readers named it: it does not say what a value is that the steward works out from a usual one, or an
answer on a condition after "nothing found". For another run this has to be decided first; for this one the rule stays as it was.

If A09 and A21 counted as wrong, the result would be 2 of 24, and the rule would ask for another sentence and new questions. So it is passed, but
not by a wide margin, and only for this case.

## What it does not show

- Neighbours that share a word with the question stand among the hits with a remark of their own. Not measured.
- Only `deepseek-flash`, with its default settings, and only the program of commit `1294e0870`.
- The run was started with a cap of 60 requests, then 200, then 260. It was interrupted twice between or during questions; one question
  (A06) was cut off by the first cap and asked once more. No question that had an answer was asked again. The first 14 replies were read
  before the rest was asked; rule, questions and program stayed the same (check sums in `frozen.json`).

## Cost

1.47 yuan, counted at the dear hours, for 39 questions and 201 requests. 94 % of the input was remembered by the service.

## Seen on the way: searches that fail together

When nothing is found, the steward searches up to 13 times for one question, often 3 to 6 searches at once. In the first 14 answers, on
the overloaded computer, 36 of 88 searches ran out of time; in the last 18, when it was calmer, 7 of 60, and the median answer took 16
seconds instead of 100. To be timed on a quiet computer before 3.3 goes out.
