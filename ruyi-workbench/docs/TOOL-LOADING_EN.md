# On-demand tool loading

[中文](TOOL-LOADING_CN.md) · **English**

Ruyi has more than 100 built-in tools, and connectors and HyperLink components bring more. Sending all of them to the model with parameter descriptions costs money on every step and makes it harder for the model to choose. Starting with 3.1.0-rc.13, the model always sees the names of all tools and expands a tool's description when needed.

“Always load all (compatibility)” in Advanced Settings can still send all tools at once. It corresponds to `toolLoadingMode: "full"`; the default is `"auto"`.

## What the model sees

1. **Directly available tools**. Each request carries their full parameters. The basic tools for asking questions, planning, notes, reading, writing and searching files, running commands and using the web are the same in every session and in the same order. At the start of a session a few more are added to fit your message and attachments, for example the tools for commits and changes when you mention Git. A model with a context window below 48,000 tokens gets only what the message needs.
2. **Tool directory**. Placed in the system prompt, with names only, grouped by purpose. Built-in tools, each MCP server, and HyperLink components each take one line. Names with the same prefix are merged, such as `order_{get,list,create}`. The directory is fixed at session start and does not change afterward, so the start of the conversation stays in the prompt cache.
3. **Two entry points**. `tool_open` expands the description of specified tools; you can ask about several at once. `tool_call` runs a tool by name. Calling a name from the directory directly also works.

While the conversation is short, an opened tool joins the tool list at once. Later the list no longer follows the messages. New tools run through `tool_call`. A built-in tool joins the list after three uses, the others when the context is compacted. The list stands in front of the conversation, so any change to it makes the provider charge for everything after it again.

## Calling without reading parameters

- Built-in tools validate parameters as usual.
- The parameters of an MCP tool cannot be guessed. If a required one is missing or an unknown one is given, Ruyi does not send the call. It returns the tool's parameters so that the model can write the call again.
- A name that is not spelled exactly still runs if it matches one tool only. Otherwise the closest names are listed.

## Permission boundaries

- When invoked via `tool_call`, permissions are judged according to the actual tool to execute. The confirmation card shows the real tool name and parameters; checkpoints, privacy protection, and repeat-call protection apply as well.
- The directory lists only tools available to the current session. Sub-agents have their own directory containing only tools assigned to them. It also says why an MCP server was not assigned, for example because it needs a higher permission level.
- Tools you turned off do not appear and cannot be called by name.

## Per engine

| Engine | Approach |
|---|---|
| Self-configured model service (Chat, Responses, and Anthropic protocols) | Directory plus `tool_open`, `tool_call` |
| Sub-agents and workflow nodes | Use the directory when assigned tools exceed 24; otherwise include all directly |
| Claude Code, Kimi Code | At the start of each turn, give the CLI a set of tools; find the rest with `tool_search`; invoke them with `tool_invoke_read`, `tool_invoke_edit`, `tool_invoke_exec` according to permission level |

Old sessions that already contain calls such as `tool_search` and `tool_load` continue to work.

## Not paying twice

Most providers cache the start of a request. The part of the next request that starts the same costs about a tenth. From the first difference on, everything is charged in full. Ruyi therefore keeps three rules:

- **A new session reuses the start of the last one**. The system instructions and the basic tools are the same in every session. What belongs to one session only, such as the working folder, comes after your first message.
- **What was sent does not change**. Notes on permissions, language or available skills stay with the message they were first sent with. Later messages only add what is new or different. When a setting such as the language or the permission mode changes, the old note stays where it is and the new one follows, marked as its replacement. A skill you turn off and a memory you disable or delete are also taken out next to the old messages and are not sent any more.
- **The tool list does not follow the messages**, see above.

The texts of these notes are not written to the session file. It only holds their numbers.

## Measured results

On 2026-12-21, DeepSeek Flash ran the same tasks in two separate Ruyi instances. Both were connected to a mock business system with 80 tools and to Ruyi Motion Engine. The cost index weighs uncached input 1, cached input 0.1 and output 4.

| | Old | New | Change |
|---|---:|---:|---:|
| **13 everyday tasks**, mean of three rounds, correct | 13 | 13 | |
| Model requests | 131 | 100 | −24% |
| Uncached input tokens | 477,473 | 169,125 | −65% |
| Cost index | 951,052 | 508,999 | −46% |
| **Ten turns on a small project**, correct | yes | yes | |
| Uncached input tokens | 81,941 | 14,467 | −82% |
| Cost index | 200,478 | 103,973 | −48% |
| **Reading 24 files, then eight turns**, correct | yes | yes | |
| Uncached input tokens | 490,445 | 122,340 | −75% |
| Cost index | 944,854 | 659,540 | −30% |

The everyday tasks are chat, sorting files, renaming, packing, reading commits, checking stock, finding unpaid invoices and drafting a reminder, finding an old chat, checking a table, sending out sub-agents, asking the motion engine, planning a motion and checking a finished clip. They ran three times on each side. The cost index of a single round was between 743,000 and 1,172,000 for the old version and between 426,000 and 612,000 for the new one. The two long sessions ran once on each side. What you save depends on whether your provider caches and how it charges.

Offline tests: `dev-harness/unit/tool-directory.test.js`, `dev-harness/unit/tool-schema-budget.test.js`, `dev-harness/prefix-layout.e2e.js` and `dev-harness/tool-loading.e2e.js`.
