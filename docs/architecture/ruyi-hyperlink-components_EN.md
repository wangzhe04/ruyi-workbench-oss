# Connect your component to HyperLink

[中文](ruyi-hyperlink-components.md)

For people who build a local component with MCP. One extra declaration gives your component:

- The workbench waits after a submission, resumes by job id after a lost connection or a restart, and can stop a job at any time
- One line for the graphics card, shared with other components
- History, comparing and choosing inside a project, and a place on the timeline, aligned with motion
- Listening, previews and downloads on the page

You write no workbench code. A wrong declaration does not break the component. It goes on working as a plain MCP server, and the settings page names the field that is wrong.

## The declaration

It goes into the registration file of the component (`<component id>.json`), in a field called `hyperlink`. This is a voice component:

```json
{
  "schema": 1, "id": "my-voice", "kind": "mcp", "name": "Local voice", "version": "0.1.0",
  "run": { "command": "D:\\voice\\python.exe", "args": ["-m", "my_voice"], "cwd": "D:\\voice" },
  "mcp": { "transport": "stdio" },
  "storesText": true, "sendsOut": false,
  "needs": { "workbench": "3.2.0", "contract": [1, 1] },
  "licences": [
    { "part": "code", "name": "my-voice", "licence": "Apache-2.0" },
    { "part": "weights", "name": "My voice model", "licence": "CC-BY-4.0" }
  ],
  "hyperlink": {
    "schema": 1,
    "studio": "D:\\voice\\studio",
    "tools": {
      "voice_generate": { "role": "submit", "gpu": true, "key": "idempotencyKey" },
      "voice_status":   { "role": "status", "id": "id" },
      "voice_cancel":   { "role": "cancel", "id": "id" }
    },
    "files":  { "roots": ["jobs"], "master": ["audio.speech"], "preview": ["image"] },
    "clock":  { "unit": "ms" },
    "checks": { "integrity": ["artifact_integrity"] }
  }
}
```

| Field | What to write |
|---|---|
| `studio` | The component's own work folder, as a full path. Not a drive root, the home folder or the data folder of the workbench |
| `tools` | The role of each tool: `submit`, `status`, `cancel`, or `info` for the state of the graphics card. A tool you leave out stays a plain tool |
| `files.roots` | Names of the folders inside `studio` that hold files |
| `files.master` | The types of your main files. The first part of a type decides how it is shown: `audio` `video` `image` `model` `text`. Anything else counts as `data` |
| `files.preview` | Types of preview files, optional |
| `clock` | `{"unit":"ms"}` or `{"unit":"frames","fps":24}` |
| `checks.integrity` | The checks that prove a file is intact. Only a failure of these ends a receipt |

Leave out `files` if you only want waiting and resuming.

A tool can also have:

| Field | Meaning |
|---|---|
| `gpu` | It needs the graphics card. The workbench lets one submission through at a time |
| `cpu` | `{"argument":"device","value":"cpu"}`: with this argument the call does not use the card |
| `paid` | It costs money. The user is asked before every submission, whatever the tool is called. Only in “Skip permissions” mode, which the user has to choose, nobody asks. The same holds for Claude Code and Kimi Code: they never start a component with paid tools themselves, they reach it through the workbench. Where nobody can be asked, nothing is submitted. So `paid` belongs into the registration file: these engines learn it too late from the tool list of the component |
| `network` | It goes online |
| `key` | The argument that takes a request key, see below |
| `id` | For status and cancel: the argument that holds the job id. Default `id` |
| `wait` | For status: the argument with the component's own waiting time in seconds. The workbench always sends 0 and waits itself |

A declaration cannot lower a permission. Your tools need the same approval as those of any MCP server.

The tools you list may write files only inside `studio`. The workbench relies on this and lets several agents use them at once without locking the project folder. Leave out tools that change files of the project.

A tool you leave out behaves like the tool of any MCP server. When the user presses Stop, the workbench first sends a cancel notification. If your component has no unfinished job, its program is ended at once. If it has, the program goes on until the last job has ended, and is ended then if the stopped call still has not answered. So handle `notifications/cancelled` in such tools, otherwise Stop only takes effect when the jobs are done.

## Rules every component states

Every component writes these four fields into its registration file: MCP servers, services and programs that run on demand, with or without HyperLink. They stand at the top level, not inside `hyperlink`. The workbench reads them in one place.

| Field | What it says | If you leave it out |
|---|---|---|
| `storesText` | Whether words of the user are kept on the disk of this computer. Lines to be spoken, recognized speech and prompts count, and so do logs and caches | It counts as yes |
| `sendsOut` | Whether anything it is given can leave this computer. Passing it to another service, uploading it, or putting it into an error report that goes online all count | It counts as possible |
| `needs` | `workbench` is the oldest workbench version it works with. `contract` is the range of HyperLink contracts it can speak, as `[oldest, newest]` | It counts as working with all |
| `licences` | One row for each part: `part` is `code` (the program), `library` or `embedded` (what it is built from) or `weights` (the model), plus `name` and `licence`. Weights get a row of their own, never inside the row of the program | The settings page says that no licence is stated |

`storesText` and `sendsOut` accept only `true` and `false`. Writing `"no"` is the same as writing nothing. The settings page names a field that is wrong, and the component goes on working. A component that states `sendsOut: false` but has a tool with `network: true` in `hyperlink.tools` counts as one that may send.

These are promises that you make to the user. The workbench cannot see what your program does inside, so the settings page writes “It states that …”.

### While privacy protection is on

Protection replaces private parts of a text by codes before the text is sent. A recording cannot be rewritten like that. So it only goes to a component that does not let it leave this computer. A recognizer has to meet all of these:

- Its registration says `"sendsOut": false`. asr-shim 0.2.1 and asr-stream 0.2.0 of the toolbox were published before this rule. The workbench knows these two versions by their folder layout and the digests of their program files if the component manager installed them. It does not recognize copies installed by script or from the portable package: install them again with the component manager, or update them and register again. Every later version has to state it
- It listens on `127.0.0.1` only, on the port that the workbench gives it
- `/health` answers with the `component` and the `version` of the registration, and both have to state a version. The workbench asks before every piece of sound. So `/health` has to answer fast at all times, also under load. Without an answer nothing is sent
- It keeps the connection open after `/health` (HTTP/1.1, no `Connection: close`). The sound follows on the same connection. If the component hangs up, nothing is sent
- It does not answer with a redirect. The workbench does not follow one, and it uses no proxy

If one of these is missing, the component gets no recording, and the user reads why. If the registration changes (an update, or only a new statement) while the old program runs, the workbench lets a running recognition finish and then starts the new program, because the old one never said the new words. While protection is off it does not do this. The new program then starts with the next start of the workbench.

What was recognized is still something the user said. It is replaced by codes as usual before a model gets it.

A component that ships with the workbench and keeps words (`storesText` is true) is not offered while privacy protection is on.

### When the versions do not fit

If the workbench or the component is too old, the component is not started and its tools do not appear. The settings page says which of the two has to be updated first, and the model reads the same when it looks at what components there are. After the update nothing else has to be done, and the choices of the user are still there.

Only the three numbers of a version count. So a preview of 3.2.0 can use a component that needs 3.2.0.

### Processor and graphics card

It has to work without a graphics card. If it can use one, prefer a runtime for the cards of all makers, such as Vulkan. If it needs the card of one maker, say so in its description. The workbench does not check this.

## What the tools answer

A submit tool returns at once and does not wait for the work:

```json
{ "ok": true, "id": "3f2a…", "state": "queued", "queue": { "lane": "gpu", "ahead": 2 } }
```

A status tool returns this while the work goes on:

```json
{ "ok": true, "id": "3f2a…", "state": "running", "stage": "speaking", "progress": 0.4 }
```

And this when it is done. `rlink` is the delivery note for the workbench:

```json
{
  "ok": true, "id": "3f2a…", "state": "done",
  "rlink": {
    "schema": "ruyi.hyperlink.v1", "profile": "my-voice", "operation": "voice_generate",
    "artifacts": [{
      "path": "jobs/3f2a…/take-1.wav", "role": "master", "type": "audio.speech",
      "bytes": 30924, "sha256": "64cb…", "durationMs": 1930
    }],
    "checks": [
      { "name": "artifact_integrity", "status": "passed" },
      { "name": "loudness", "status": "failed", "reason": "The line is very quiet. Raise the gain and try again." }
    ],
    "timeline": { "unit": "ms", "precision": "segment", "durationMs": 1930,
      "segments": [{ "startMs": 0, "endMs": 1100 }, { "startMs": 1250, "endMs": 1930 }] }
  }
}
```

Rules:

- **State words**: `queued` `running` `cancelling` `done` `partial` `failed` `cancelled`. `partial` means that only some of the main files were delivered.
- **Job id**: letters, digits, `.`, `_`, `-`, at most 64 characters. One job keeps one id.
- **Paths**: relative to `studio`, with `/`, inside `<one of roots>/<job id>/`. No links and no spaces.
- **Digest**: SHA-256 in lower case. Check the files again before every `done`. If they differ, answer with `state: "failed"` and a `code` that ends in `artifact_changed`.
- **Checks**: write `reason` as one sentence a person can act on. The user sees it as it is.
- **Failures**: with `state: "failed"`, put the reason into `error`, in one sentence. `ok` may be `true` or `false`. The records in the panel show it.
- **Codes of failures** (read from 3.5 on): `cause: {"code", "value", "limit", "unit"}` may stand beside it. `code` is written like the name of a check, `value` and `limit` are finite numbers, `unit` has at most 12 letters. For codes that it knows (`gpu_memory`, `gpu_out_of_memory`, `gpu_busy`, `gpu_queue_full`, `cuda_unavailable`, `disk_full`, `quality_rejected`, `worker_not_started`, `worker_never_started`, `worker_stopped`, `prompt_batch_failed`, `prompt_batch_timeout`) the page has words of its own, and it offers “Try again” where that can help. For any other it shows `error` as before.
- **Warnings**: an answer may have `warnings`, at most 24 plain sentences of 300 characters. The model sees them as `{"kind":"component","reason":"…"}`. They do not go into the project records.
- **Name of the component**: `name` is what people see. `nameEn` replaces it in the English interface and may be left out.
- **Titles**: a file may have a `name` of at most 80 characters, such as the first words of the line. Without one the panel only says “Sound”. A new title does not count as a new file.
- **After an update**: you may report more fields and more files for the same job. Every file you delivered before must still be there unchanged, otherwise the record becomes invalid.
- **Words that are kept**: `name`, `error` and the `reason` of a check that did not pass stay in the project records as plain text. Put no keys and nothing private there.
- **Times**: `segments` holds the start and end of each sentence. With them the timeline can put a sentence on a frame of a motion. `precision` is `segment`, `word`, `cue` or `chunk`.
- **One file per sentence**: next to the whole recording you may deliver a file for each sentence. Give it `startMs` and `durationMs`, which say what part of the recording it is. On the timeline it carries only its own sentences, and these keep their numbers.
- **Refusals**: when a request is wrong and nothing was done, answer `{"ok": false, "code": "voice.refused", "executed": false, "error": "…"}`. Then the workbench knows that there is no job to look for.

## Finding a job whose answer got lost

If the connection breaks during a submission, the workbench can only resume when it knows the job id. Give the submit tool one more argument and name it with `key` in the declaration.
The workbench fills in a key of 32 hex characters, and your job id must be:

```python
hashlib.sha256(f"ruyi.hyperlink.v1/my-voice/{key}".encode()).hexdigest()[:32]
```

If the same key comes again, return the job you already have instead of starting over.

It also works without `key`. After a break during a submission the user then has to look in the component itself.

## Jobs that outlive the conversation turn

When a turn ends before its job, the workbench keeps looking after it: about every 15 seconds it asks your `status` tool once, with 0 for the `wait` argument if you declared one.
Once the job has ended, the files are checked and join the works, and the conversation is woken once to tell the user. So `status` has to go on answering about a finished job, with the same `rlink`.
After 10 minutes without a clear answer the workbench stops waiting and tells the conversation that it could not learn the result.

## Sharing the graphics card

`gpu` puts your submissions in line. Unless you take part in `ruyi.compute.v1`, no other component can use the card before your job has ended. This is how the workbench finds out:

- When another job wants the card, the workbench asks your `status` tool once. If the job has ended, the card is free.
- If you do not know the job, answer `{"ok": false, "code": "voice.unknown_job", "error": "…"}`, with a `code` that ends in `unknown_job`. That frees the card, too. An `error` text alone does not, because it could be any other trouble.
- The answer of `cancel` does not free the card. `status` has to say that the job has ended.
- It is also free after 10 minutes without a clear answer, or when state, stage and progress have not changed for an hour. Report `progress` in long jobs.
- When your program has ended, its job counts as gone.
- Answer `status` within 4 seconds. A later answer still counts, but whoever wanted the card has been sent away by then.
- The user can free the card by hand in the records of the panel.

 If your component takes part in `ruyi.compute.v1`, add a tool with `role: "info"` and put `compute` into its answer.
When the workbench sees it, several components may stand in the same line at once. Without it, the workbench lets only one through.

## Tools that describe themselves

An entry of the tool list can carry `_meta`, written like an entry of `tools`:

```json
{ "name": "voice_clone", "inputSchema": { }, "_meta": { "ruyi.hyperlink/tool": { "role": "submit", "gpu": true } } }
```

New tools then need no change to the registration file. The file must have a `hyperlink` field first.

## Tools that are only for the workbench

From 3.4 on, the workbench says who it is each time it reads the tool list of an optional component (`tools/list`, also when it reads again or reconnects):

```json
{ "_meta": { "ruyi.hyperlink/host": { "preflight": [1] } } }
```

An engine that knows the word may list more tools only when it receives it: tools for the workbench, marked with `_meta["ruyi.hyperlink/preflight"]`,
for example `{ "protocols": [1], "kinds": ["single"] }`. The workbench keeps such a tool apart: it is not in the model's tool list and the model cannot call it.
An engine that does not know the word ignores `_meta` and nothing changes. An MCP service that you connected yourself gets the same request as before.
With a call the workbench may send words of its own in `params._meta`. Neither the model nor the audit record sees them.
To have the workbench say nothing, set the environment variable `RUYI_MOTION_PREFLIGHT=workbench` and restart it.
Even then, a marked tool that a toolbox component lists on its own stays out of the model's tool list.

## Fields to come

From 3.4 on a finished job can carry [a list of conclusions](../components/findings-v1_EN.md): what was measured, where, and what to do about it.
Two more have a fixed format and are not read by any program yet: [three new fields of the registration](../components/registration-v2_EN.md), [the description of a page](../components/page-v1_EN.md).

## Try it

The workbench repository has a complete made-up voice component. Starting from it is the fastest way:

- The component: `dev-harness/lib/fake-voice-component.js`
- The whole way as a test: `node dev-harness/hyperlink-voice-component.e2e.js`

A model can use:

- `hyperlink {"action":"library","profile":"my-voice"}` to see what was made
- `hyperlink {"action":"compare","ref":"…","otherRef":"…"}` to compare two takes
- `hyperlink {"action":"file","ref":"…"}` to get the local path
- `hyperlink_select` to choose one or put it on a timeline

## Common mistakes

| What you see | Why |
|---|---|
| The settings page complains about `studio` | The path is relative, or it is a drive root |
| `The report of the component is not usable: …` | Something in the delivery note is wrong. The rest of the sentence says what |
| The job never ends | `state` never becomes one of the final words, or the `id` changes on the way |
| Speech recognition is refused while privacy protection is on | The registration has no `"sendsOut": false`, or `/health` reports another `version` than the registration |
| The component stays at “Not offered now” | Read its line on the settings page: it says whether to update Ruyi or the component first |
| No sound on the page | The file changed after the receipt, or it has no common media extension |
