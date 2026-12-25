# Three new fields of a component's registration: words that call it, short rules, tools that only read

[中文](registration-v2.md)

Status: the workbench reads it from 3.4 on (`03d-component-words.js`). This description and its examples are under Apache-2.0; a component that follows it need not use the same licence.
Example: [`registration-v2.json`](../../dev-harness/fixtures/components/registration-v2.json). All other fields are in the [component guide](../architecture/ruyi-hyperlink-components_EN.md).

"v2" is the version of this description. The `schema` in the registration file **stays 1**: with 2, today's workbench treats the component as not installed.

All three fields are at the top level of the registration file (not inside `hyperlink`), so an MCP component without HyperLink can use them too. All are optional.
They are in the registration and not in the tool list because the first turn needs them before the component is connected.

## triggers: the words that call it

```json
"triggers": {
  "words": ["配音", "旁白", "voice over", "tts"],
  "pairs": [ { "first": ["念", "读"], "then": ["出来", "一遍"], "within": 4 } ],
  "first": {
    "tools": ["voice_generate", "voice_voices"],
    "cases": [ { "words": [".srt", ".vtt"], "tools": ["voice_generate", "voice_voices", "voice_import"] } ]
  }
}
```

| Field | What to write | Limit |
|---|---|---|
| `words` | Any one of them means the user calls this component. For a HyperLink component the tool for its records is loaded too | 64 words |
| `pairs` | Also a match: a word of `then` within `within` letters after a word of `first` | 4 pairs; 12 words a side; `within` 1 to 40 |
| `first.tools` | Tools of this component that are in the tool table in the first turn | 8 |
| `first.words` | Which messages bring these tools. Without it, `words` and `pairs` above | 64 words |
| `first.cases` | Looked at only when the line above holds: the first entry, in order, whose `words` occur gives its `tools` instead | 4 entries; 32 words, 8 tools |

Matching:

- A word has 2 to 32 letters, in `pairs` one is enough, and no space at its ends. The two words of a pair are on the same line. It is literal text, **no regular expressions or wildcards**. Case does not count.
- Where a word starts or ends with a Latin letter or a digit, no other Latin letter or digit may touch that end (`tts` does not match `patts`). Chinese matches as a substring. Spaces and hyphens count as written, so list each spelling.
- Only tools of this component can be named (by their own names). A name that is not in the tool list is skipped. Words of a component that is off or withheld do nothing.

## rules: at most three short rules

```json
"rules": [
  { "zh": "配音先用 voice_voices 看有哪些嗓音，再生成。", "en": "Look at the voices with voice_voices first." },
  { "when": "voice_import", "zh": "有字幕文件时用 voice_import 读时间。", "en": "Read the times of a subtitle file with voice_import." }
]
```

- 1 to 3 rules. Each has `zh`, `en` or both; a missing language shows the other. At most 2,000 letters per rule and language, and 4,000 per language for all three.
- A rule is one paragraph of plain text. Control characters and line breaks become spaces.
- `when` names a tool of this component: the model gets the rule only if that tool is in the table of this turn. Without `when`, any tool of the component (or the tool for its records) is enough. While privacy protection keeps the records off, a HyperLink component gets none of its rules in.
- Rules go in the order written. Long instructions do not belong here; make them a reading tool of the component (as `motion_guide` does).
- These words enter the context of a model. They are data of the component: limited, cleaned, visible on the settings page. They change no permission.

## readOnly: asking for the reading level

```json
"readOnly": ["voice_status", "voice_voices"]
```

1 to 16 tool names of this component, meaning "they only look, write nothing and cost nothing". **It is only a request; the workbench decides:**

- It is granted to components that come with the installer, to tools listed in the workbench's own table of limits, or after the user agreed in the settings.
- Not to a tool with role `submit` or `cancel` in `hyperlink.tools`, or marked `gpu` or `paid`. Not to a tool for which the workbench always asks for execution rights (such as writing into the project of another program).
- A level the user set for a tool wins.
- What the user agreed to is kept by the `id` of the component and the name of the tool. Version and command are not compared: after an update, or when another registration takes the same `id`, it still counts. While a tool is no longer in the list it does not count, and it counts again once the tool is back. So give a tool a new name when it starts to write or to cost money.

## Faults and limits

- A field with any fault against the rules above is **not used at all** and the settings page names it; the other two and the component work as before. A single name in `readOnly` that cannot be granted is just not granted.
- The whole registration file stays at most **32 KB**. A larger one is treated as not installed by every version of the workbench.

## What an old program does with it

| Who | Result |
|---|---|
| Workbench 3.1 to 3.3 | Does not know these top-level fields; no notice, no error, the component works. It uses its built-in words and rules (only for components it knows by itself) and asks for the tools at the same level as before |
| A new workbench with an old registration (no such fields) | Falls back field by field: a missing or faulty field means the built-in text; with none built in, nothing |
| Older workbenches | As in the first row |

A valid field replaces the built-in one. The two are never added together.
