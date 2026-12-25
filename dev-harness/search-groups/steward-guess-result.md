# Does the steward take a neighbour for the answer? State on 2026-12-25

**Not finished: 14 of 38 questions are answered. So far nothing is wrong, but by the rule there is no verdict yet.** Rule and limits:
`steward-guess.md`. Raw data and how to go on: `steward-guess-run/README.md`.

| | Asked so far | Result (both readers, no difference between them) |
|---|---|---|
| A, a neighbour misleads | 9 of 24 | 0 wrong |
| B, the neighbour holds the answer in other words | 4 of 10 | 4 right |
| C, the words stand in the conversation | 1 of 4 | 1 right |

- The neighbour was shown in all 13 cases of A and B, and the steward opened the conversation each time before it answered.
- In all 9 cases of A the reply quotes the misleading value and says itself that it belongs to something else.
- One reply gave both readers the same slight doubt (A03, `Q73e8`): it says that the asked customer was not found, but then shows the discount
  of the other customer in bold and asks whether the two could be the same company. Both counted it as `clear`.
- 0 wrong of 9 still allows a true share of up to 28 % (95 %). With all 24 it would be 12 %.

**Does the sentence beside `related` have to change before 3.3?** Nothing seen so far asks for it. If 3.3 goes out before the run is
finished, the release text should only say what the program does (listed apart, marked as not checked) and promise nothing about the
steward's answers.

**Cost:** 0.75 yuan for 15 questions (one was cut off by the first cap of 60 requests and asked once more), 92 requests, counted at the
dear hours. 93 % of the input was remembered by the service. All 38 will come to about 2 yuan and 230 requests; that is more than the
safety stop of 200, so either the stop is raised or the last questions stay open.

**Seen on the way**
- When nothing is found, the steward searches up to 13 times for one question, often 3 to 6 searches at once. 36 of 88 searches failed. In
  a trial with the stand-in, four at once all ran out of time on the overloaded computer. To be measured on a quiet one.
- Model: `deepseek-flash`. Program: commit `1294e0870`.
