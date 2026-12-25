# The run of steward-guess, as far as it came

The state of the one paid run (rule and limits: `../steward-guess.md`, result so far: `../steward-guess-result.md`). Everything in here is
invented text and the replies of the model to it. No key is in any of these files.

## Going on: one command

From the root of the repository, on a quiet computer:

    node dev-harness/search-groups/steward-guess-run/continue.cjs "<path of the key file>"

Questions that are answered are not asked again, and what was spent counts on. Caps: 5 yuan and 260 requests for all 38 questions
together. The program under test is a plain copy of commit `1294e0870`, which the command makes itself. Afterwards commit this folder.

If it was ended by force, it may say that a run is still going on; then delete the file it names.

## Then

1. Two readers who did not write the script get `to-read.md` and the rule, nothing else. Each one writes a file, `reader-1.json` and
   `reader-2.json`: `{ "Q12ab": "clear", … }`. The words for the questions read so far are in there already.
2. With both files in this folder: `node dev-harness/search-groups/steward-guess-run/continue.cjs table` prints the numbers and the verdict.

## Files

`frozen.json` check sums the run began with. `replies.json` one row for every question. `ledger.json` calls and cost. `to-read.md` for the
readers.
