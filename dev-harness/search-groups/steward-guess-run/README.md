# The run of steward-guess: finished

The state of the one paid run of 2026-12-25 (rule and limits: `../steward-guess.md`, result: `../steward-guess-result.md`). Everything in here
is invented text and the replies of the model to it. No key is in any of these files.

`frozen.json` check sums the run began with. `replies.json` one row for every question. `ledger.json` calls and cost. `to-read.md` what the
readers got. `reader-1.json`, `reader-2.json` their words. `result.json` numbers and verdict.

From the root of the repository:

    node dev-harness/search-groups/steward-guess-run/continue.cjs table

works the verdict out again from these files, with a copy of the program of commit `1294e0870` that it makes itself. With the path of a
key file instead of `table` it would go on with an unfinished run; this one is finished, so it asks nothing.
