# How a component describes its page: ruyi://page/v1

[中文](page-v1.md)

Status: the format for 3.4. **No program reads it yet.** This description and its examples are under Apache-2.0.
Example: [`page-v1.json`](../../dev-harness/fixtures/components/page-v1.json).

A component hands the workbench the words that its page needs: phrases in two languages for [conclusions](findings-v1_EN.md) and player marks, single words, names of groups, example wishes.
These words are **for the page only and do not enter the context of a model** (models read the [rules](registration-v2_EN.md) of the registration and the tools of the component).

## How to give it

The MCP server declares the `resources` capability and lists `ruyi://page/v1` in `resources/list`; `resources/read` answers one `application/json` text of at most **256 KB**.
The workbench reads it when it connects the component, keeps a copy by component, version and digest of the content, and replaces it with a new version. Old works keep their words after the component is switched off or removed.

```json
{ "schema": "ruyi.component.page.v1", "revision": 1,
  "phrases": { "clipping": { "zh": "{part}破音了", "en": "{part} is clipped" } },
  "words":   { "second-line": { "zh": "第二句", "en": "The second line" } },
  "groups":  { "level": { "zh": "音量", "en": "Level" } },
  "wishes":  [ { "zh": "把这段话念给我听", "en": "Read this paragraph to me" } ],
  "forms":   [] }
```

| Field | Content | Limit |
|---|---|---|
| `schema` | Always `ruyi.component.page.v1`, required | |
| `revision` | The component's own number, an integer | |
| `phrases` | `code` of a conclusion or mark → phrase. `{name}` is filled from the entry of that name in `args` | 256 |
| `words` | A name used in `args` → the word to show | 512 |
| `groups` | `group` of a conclusion → its title | 32 |
| `wishes` | Example requests the user can click; a click only fills the message box | 24 |
| `forms` | **Reserved name**, for limited forms later. In v1 leave it out or empty; anything else is not used | |

Keys are written like the `code` of a conclusion (lower-case start, at most 48). Every text is `{ "zh", "en" }`, one line of plain text, at most 300 letters; a missing language shows the other one.

The page takes, in this order: the phrase in its language → the phrase in the other one → the `text` of the conclusion. A phrase with a place that `args` does not fill also gives way to `text`.

## Rules

- Plain text only. No markup, address, script, icon, colour or layout. Words are shown as words.
- A faulty entry drops only that entry; unknown fields are ignored and named on the settings page. Invalid JSON, more than 256 KB or another `schema` counts as no description.
- A description changes no permission, starts no job and cannot name a tool outside the module table.

## What an old program does with it

Workbench 3.1 to 3.3 does not read this resource by itself, so the page looks as today (a model that lists the resources of the component would see it).
For a component without the resource a new workbench shows the `text` of a conclusion and the sentence of a mark.
