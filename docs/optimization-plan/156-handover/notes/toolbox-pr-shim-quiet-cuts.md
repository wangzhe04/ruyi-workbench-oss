# Pull request for claude/shim-quiet-cuts (toolbox)

**Title:** asr-shim 0.2.5: cut long recordings where it is quiet

**Text:**

**What changes for people**
- A recording longer than 28 seconds was cut blindly every 28 seconds. In the middle of a sentence the model then added a full stop and sometimes lost a character. A piece now ends at the longest pause between 10 and 28 seconds.
- Very long recordings (from about 45 minutes) keep their time marks: the receipt holds at most 128 segments, so neighbouring windows are recorded as one.

**Measured on synthetic speech**, some noisy, some almost without pauses:

| Model | Recordings | Cuts in the middle of a clause | Characters or words wrong, missing or extra |
|---|---|---|---|
| 0.6B | eight, 25 minutes | 31 of 51 before, 0 of 61 now | 43 before, 19 now, of 5,870 |
| 1.7B | four of them | 13 of 25 before, 0 of 32 now | 6 before, 1 now, of 2,762 |

**Limits**
- A cut at a comma still turns it into a full stop (17 of the 61 cuts).
- A cut can still fall into a word if somebody speaks for more than ten seconds or so without a pause, or if the noise is as loud as the speech.

**Not tested:** long recordings of real people, including real meetings.

All 213 tests pass (1 skipped).

Please squash when merging.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
