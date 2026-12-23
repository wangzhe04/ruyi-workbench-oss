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
| No sound on the page | The file changed after the receipt, or it has no common media extension |
