# The list of conclusions in a receipt: findings

[中文](findings-v1.md)

Status: read and shown by the workbench from 3.4 on. This description and its examples are under Apache-2.0.
Example (one `status` answer): [`findings-v1.json`](../../dev-harness/fixtures/components/findings-v1.json). The rest of a receipt is in the [component guide](../architecture/ruyi-hyperlink-components_EN.md#what-the-tools-answer).

A finished job adds a list `findings` to its `rlink`, **beside `artifacts` and `checks`**. The contract is still `ruyi.hyperlink.v1`.
With it any component can hand "what was measured, where, and what to do" to one page, which need not know the component.

```json
{ "of": 0, "code": "clipping", "group": "level", "status": "failed", "frames": [1250, 1410], "at": 1300,
  "value": 7, "limit": 0, "unit": "samples", "args": { "part": "second-line" },
  "text": "The second line is clipped in 7 places.", "fix": "Lower the gain by 3 dB and speak the second line again." }
```

| Field | Required | Content |
|---|---|---|
| `code` | yes | Name of the conclusion: starts with a lower-case letter, `a-z 0-9 _ . -`, at most 48. The page looks up the component's [phrase](page-v1_EN.md) by it |
| `status` | yes | `passed`, `failed`, `inconclusive` (could not be decided), `measured` (only a number) |
| `text` | yes | One sentence, one line of plain text, at most 300 letters. Shown where there is no phrase |
| `level` | no | Only with `measured`: `warning` (it shows, but breaks no limit) or `note` (said in passing). Without it, an ordinary number |
| `group` | no | Name of a group, written like `code` |
| `of` | no | Number of the file in `artifacts` of this answer, from 0. Without it the whole job is meant |
| `source` | no | Instead of `of` when a file that was handed in is meant: its number in `sources` of this answer, from 0. Never both |
| `frames` | no | `[first, last]`, integers, first ≤ last, in the component's own clock (milliseconds if `clock` says so). Needs `of` or `source` |
| `at` | no | The moment inside `frames` that is most worth seeing |
| `value`, `limit` | no | Finite numbers |
| `before` | no | The same number before a change |
| `unit` | no | At most 12 letters |
| `args` | no | At most 6 entries that fill the places in a phrase. Names written like `code`; values are numbers or text of at most 80 letters |
| `fix` | no | What to do, one line, at most 300 letters. "Let the AI fix this" puts it into the message box; **no job starts by itself** |

A score has no field of its own: write a conclusion with `code: "score"` and `status: "measured"`, and give the version of the rules in `args.rules`.

## Limits

- At most **64 entries** and **24 KB** of JSON in all (UTF-8). The component puts the most important first.
- Beyond that the workbench keeps `failed`, then `inconclusive`, `measured`, `passed`, and the page says that some are left out.
- A receipt is still 128 KB. When it does not fit, **conclusions are shortened before files**.
- A faulty entry (a required field missing, a wrong type) drops only that entry; unknown fields are ignored. A `findings` that is not a list is ignored as a whole.

- When the component has not written everything, **the last entry is `code: "not_everything"`, `status: "inconclusive"`**. It takes no part in the choice above and stays whenever a list is shortened.
- Numbers for programs stand beside it in `rlink.findingsInfo`: `{ "schema": name of the component's own format, "rules": version of the rules, "more": entries not written, "missing": names of the parts that are not complete or could not be read (a list), "complete": true or false }`. Optional; the workbench does not show it.

## Only when asked

The workbench writes `_meta["ruyi.hyperlink/host"] = { "findings": [1] }` (the versions it can read) into the call that asks for the status; only then does the component add the list. Without it the answer must stay the same **byte for byte**, so that command line programs that start the component themselves and older workbenches notice nothing.

## What it is not

- Not a check. However many and however bad, they **never end a receipt**; that the files are intact is still proven by the `integrity` checks in `checks`.
- Not part of the file digest, nor of the comparison of two answers. One more conclusion does not turn an old work into a changed one.
- The workbench only shows them and **recomputes no value**. How many of them a model gets is up to the workbench.
- The words are stored in the open in the project records. No keys and nothing private.

## Components that only later know their conclusions

Same files, no conclusions in the record, conclusions in this answer: they are added. The workbench does not ask about finished jobs by itself: after an update an earlier work has the list only when somebody asks for its status again, and until then the page shows its boxes as before. A later answer with conclusions replaces them; one without leaves what is recorded.
A component that seals its stored status adds the conclusions after checking the seal, when it answers, and does not change the stored file.

## How the workbench asks for it

The list can be as large as the rest of the answer. From 3.4 on the workbench sends `params._meta["ruyi.hyperlink/host"] = {"findings": [1]}` with the `tools/call` of a submission and of `status`.
A component may add the list only when it gets this, or always. One that does not know the word ignores it.

## What an old program does with it

Workbench 3.1 to 3.3 takes only the fields it knows into a record: `findings` is **not stored and not shown**; the answer it gives the model is rewritten from the record and does not have it either. Files, checks and record are as before.
When a command-line thread starts the component itself, its model sees the answer as sent.
A new workbench shows what it showed before for an answer without `findings`.
