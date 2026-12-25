# The run of steward-guess, as far as it came

The results folder of the one paid run (rule and limits: `../steward-guess.md`). Everything in it is invented text and the replies of the
model to it; no key is in any of these files (the script searches for it after every question).

- `frozen.json` check sums the run began with. `replies.json` one row for every question. `ledger.json` calls and cost.
- `to-read.md` what the readers get. `reader-1.json`, `reader-2.json` their words.

**Going on.** The run belongs to the program of commit `1294e0870`; with another one the script refuses, and that is right. So:

1. Make a plain copy of that commit outside of the repository: `git archive 1294e0870 | tar -x -C <copy>`.
2. Copy `frozen.json`, `ledger.json` and `replies.json` from here into a results folder outside of the repository and of the copy.
3. In `<copy>`, on a quiet computer:
   `node dev-harness/search-groups/steward-guess.cjs run "<key file>" "<results folder>" --yuan 5 --calls 200`

Answered questions are not asked again, and what was spent counts on. The user agreed to about 40 conversations and at most 5 yuan; the
safety stop is 200 requests. Node 24.
