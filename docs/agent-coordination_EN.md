# Multi-agent collaboration

[中文](agent-coordination.md) · **English**

## Concurrency and budget

| Setting | Default | Range | Purpose |
| --- | ---: | ---: | --- |
| `subagentMaxConcurrent` | 16 | 1–64 | Number of nodes executing concurrently per workflow |
| `subagentMaxPerTurn` | 64 | 0–256 | Number of nodes dispatched cumulatively in one conversational turn; 0 disables model orchestration |
| `agentWorkflowMaxNodes` | 128 | 1–256 | Total nodes in one workflow, including nodes appended by the task pool |
| `agentTaskPoolAutoCap` | 3 | 0–64 | Effective only when automatic approval is enabled; each workflow accepts at most 64 proposals |
| `agentSubWorkspacesV1` | on | on, off | Helpers that run commands at the same time each work in their own copy of the project; the copies are merged automatically |
| `filesPastCommandsV1` | on | on, off | Once a command has run for 5 seconds, other threads and agents in the same folder can store files that they name and begin commands of their own; Git, installing, building and work on whole folders still take turns. See "Commands side by side" below |
| `folderNewsV1` | on | on, off | Threads in one folder hear with their next request which files another thread has just changed: the operation and the path, no content |

Concurrency is counted per workflow. When multiple background workflows run at the same time, the total number of requests may exceed the concurrency value of a single workflow. Adjust settings according to the provider's rate limits and machine load. When the tool result budget is exceeded, the delivered result is marked `compact:true` and retains each node's ID and status. Use `agent_result({runId,nodeId})` to read the specific content and artifact paths.

## Division of work in the same workspace

In the same session, the main conversation and active workflows with the same working directory share the change records of native file tools. Records are distinguished by workflow and node; two workflows can use the same node ID. Reminders contain only privacy-checked relative paths and operation information. After the last workflow or main turn ends, the temporary records are released. The next paragraph is about independent sessions; "Separate folders for helpers" covers helpers that work in their own folder.

**Several threads in one folder** need no group (setting `folderNewsV1`). When one of them changes a file, the others get a line with their next request: what was done and the path inside the folder, no content, and nobody is woken by it. Each change is told once, at most 12 files at a time; the line stays with the message that carried it until the history is summarised. Files that a command changed are told as well, and so is an undo that put a file back; when commands of two threads ran side by side, the line says that it is not certain who changed them. The threads must work in the same folder: one that works in a folder further down neither hears nor tells. Names that begin with a dot or could give away a key or a password are left out. A Claude Code thread hears it with your next message; files that it changes by itself are told when its turn has ended, if they are known to be its work. After a restart of Ruyi the record begins anew. Shared groups that you have made work as before, and threads in one group do not hear the same thing twice.

When editing different files, declare `resources` separately, for example `file:src/server.js` and `file:src/client.js`. Use `dependsOn` when the same file must be modified in sequence. After receiving `workspace_file_changed`, first use `file_read` to read the complete file before merging, or use `file_edit` to match the current original text and make a local modification. Writes from external scripts and the CLI have no per-file receipt; when a whole directory is involved, declare a `workspace:directory` resource. A helper that declares a file or folder resource stays in the project folder.

## Commands side by side

Once a command has run for 5 seconds, nobody else in the same folder waits for its end (setting `filesPastCommandsV1`; when it is off, they take turns as before). Two things hold with either setting: whoever waits for Git, an installation or a build goes first, and the rules for what can be reverted with one click.

- Commands may run side by side when they can be read and belong to none of the three kinds below, tests included. The one that began later lets a third one begin after its own 5 seconds.
- Git, installing and building take turns with each other and with every other command. They are known by the names of programs; `.ps1`, `.bat`, `.cmd` and `.sh` files and the scripts of `package.json` are read first, and what cannot be read or understood, or is too long, takes turns. So does a command or a piece of code in which the name of such a program appears anywhere, which means that a harmless one waits now and then. A script that starts a compiler through yet another program may be missed.
- While somebody waits for Git, an installation or a build, no further command begins, so it is his turn as soon as the running ones have ended.
- Files that change while commands of two threads run side by side can be the work of either: they are marked in both threads and cannot be reverted with one click. Agents of one thread do not count, their changes all belong to that thread.
- A file that the command itself has just written must be read again before somebody else replaces, deletes, moves or copies it. A log that the command goes on writing can be copied after one read; before it refuses to replace or delete such a file, Ruyi waits a moment and then says that reading it again does not help.
- When both write the same file, both are told. What the command has written over cannot be brought back; what somebody else replaced after reading it comes back with the undo over there. Closing Ruyi while the command runs leaves the reminder as well; a crash or a power cut does not.
- A background command started with `shell_start` holds no folder once it has begun. While there is one, files that commands of other threads change cannot be reverted with one click either. The same goes for a program sent to an open shell with `shell_send`, until the prompt is back.
- Once a thread has driven the desktop or a browser (clicked, typed, opened a program), files that commands of other threads change cannot be reverted with one click until its turn ends: it may have stored something in one of those programs. Looking at the screen or at a page does not count.

## A second folder

A thread can use one more folder. A person picks it in the folder window of Windows (on the page: the folder name above the thread). It may be changed as picked; one press makes it read only.

- Ruyi's file tools, Claude Code's own file tools and the helpers of the thread read and write there without a question each time. Read only holds in every permission mode. Commands and connectors are not held inside a folder; the built-in `git_commit` does not commit in a folder that is read only, and where a commit would take read only content along (the repository holds it), it takes only files named in `paths`, not `addAll`.
- When the thread's own folder is moved into the second one later, the second one does not count on its own any more, but read only stays: only the own folder may be changed. The steward can move it there only when a person presses the button. The deny rules of Claude Code cannot leave out a folder inside a folder, so in “Smart auto” and “Fully automatic” it can still change files beside the own folder; the page says so. A further folder of the settings for Claude Code that lies where nothing may be changed is not given to it in this thread.
- A command that names the folder or starts there takes turns with the threads that live there. A background command started with `shell_start` that names it counts there until it ends. A whole turn of Claude Code still waits for its own folder only, so several of them do not wait for each other in a second folder; while it runs, files that commands of a thread in the second folder change cannot be reverted with one click.
- Threads that live there and this thread hear of each other's changed files; lines about the second folder carry `"folder":"second"`. What Claude Code changes there by itself is reported after its turn, and only code and text files that were recorded.
- Code and text files that commands and Claude Code change in the second folder are recorded and can be reverted with one click, as in the own folder. Both folders are recorded side by side before a turn, within one limit of time (2 seconds by default); if that was not enough, “Changes in this turn” says for which one. A folder that is read only is not recorded. Neither listed nor reverted are other files such as pictures and documents, files that Git ignores, and, in a folder without Git, what lies in folders such as `dist`, `build`, `out`, `vendor` or `node_modules`. When one lies in the other, or a link leads from one into the other, each file is recorded once.
- What you write in the second folder yourself is left alone by “Revert entire turn” and by going back in the conversation with its files. A change counts as work of the turn only with a sign for it: a command named that folder (its full path, or `..\there`) or began in it, and the file changed while it ran; or Claude Code stored that very file with its own file tools. Everything else is still on the list, but can only be reverted by itself. So is what is not certain, such as a script that knows the place, a file that an older version was copied over, or a program started with `shell_start` that is still running when the turn ends or was stopped (it counts only if it came to its end by itself). A folder that you move in counts by the time of the move, and a command that Claude Code asks about counts from your “Allow”. When it announces several steps at once, a later command counts from the end of the step before it. What you write or delete while a command runs there cannot be told apart and counts as work of the turn. Of a deleted file only the last change of its folder is known, so one that you deleted can come back when a command or a file tool of the turn adds, changes or deletes files in the same folder afterwards. The other way round, if a command of the turn deleted a file and you add or delete files in that folder afterwards, nobody can tell who deleted it, and it can only be reverted by itself. If you changed a file first and the turn changed the same file afterwards, the whole file goes back to what it was before the turn; and a new file of yours that a command of the turn then changes or moves goes with the whole turn as well. A copy is kept before anything is reverted. If a command changed a file and you renamed or moved its folder, “Revert entire turn” leaves the file at its new place alone, or it would be gone from both.
- When another thread works in one of the two folders, only that one cannot be reverted. A thread with a second folder counts as working there while it runs a command that may change something, even if the command does not name the folder: a script may know the place.
- It is kept in `<data>/sessions/_second-folders-v1.json`, not in the thread, so an import or a copy cannot bring it along. One case takes it: when a person presses for another folder or an own copy and the conversation goes on in a new thread, it is checked again and kept with the same right (read only if it did not count on its own because the own folder was it or lay in it); if it cannot be, the page says so. The folder counts by its real path at the time it was picked: if that path leads elsewhere later, it counts no more.

## Separate folders for helpers

When several helpers run commands in one project at the same time, Ruyi gives each of them its own copy of the project. They do not wait for each other, and their tests do not see the half-finished code of the others. The copy includes your uncommitted changes, and Git shows the helper the same state as in the project.

**How changes are merged**

- When a helper is done, its changes are merged into the project automatically. What you changed in the meantime is kept.
- Your commits, branches, index and stash stay as they are. No commit is added.
- The changes can be undone like any other file change.
- Each helper has only tested its own copy. Test the whole once more after the merge. The main conversation is reminded of this too.

**When both sides changed the same place**

Nothing is written to the project. The helper first tries to settle it in its own folder, at most twice. After that the main conversation takes over. The node card says why and offers "Merge again", "Open folder" and "Discard changes". To settle it yourself, press "Merge again" first: both versions are put into its folder. Open the files, keep what you want, delete the marker lines and merge again.

**When a helper stops early**

Its changes are not merged. The folder is kept for 7 days after its last use, and the card shows the date. Until then you can merge the changes or discard them. Result files that Git ignores count as changes too.

**When no copy is made**

| Situation | Reason |
| --- | --- |
| Only one helper writes, or it runs no commands | Not needed |
| Not a Git repository, or Git is older than 2.38 | Cannot be merged safely |
| A merge or rebase is not finished; submodules, LFS or a sparse checkout | The copy could be incomplete |
| More than 20,000 files or 1 GB, or too little disk space | Copying takes too long |
| A Python environment, a CMake or Rust build folder, or references to files outside the repository | They only work in their original place |
| An Unreal or Unity project | The editor has the original open |
| The task asks for a commit, a push, a branch, restoring files, a long-running service, or work on a database in the project | It belongs in the project |
| Privacy protection is on | No second copy of the content is kept |

In these cases helpers run their commands in the project folder: the second one waits until the first has run for 5 seconds; Git, installing and building take turns as before. The card gives the reason.

**Good to know**

- `node_modules` is linked, not copied. Packages that a helper installs in its copy are not brought back.
- Database files are never replaced by the ones in a copy. Steps that change a database are done in the project.
- Changes that would undo or delete your uncommitted work are not merged by themselves, for example when a script of the helper ran `git checkout`. The card names these files, and they are merged only if you agree. The same applies to files over 5 MB, which cannot be restored by undo.
- Files that another program has open are not written. Logs and similar files are skipped; a code file stops the merge until you try again.
- Connectors (editors, databases and so on) always work on the original project. The helper's changes are merged before it uses them.
- In a copy, pushing, creating branches and `git stash` are refused.
- A node with `isolation: "worktree"` always uses its own folder and is merged only after you confirm on the card. While its changes wait, the node cannot be retried.
- To turn this off, open Settings → Usage & limits and switch off "Separate folders for helpers".

## Several agents, one program

There is usually only one of an editor, a test phone, a fixed port or a test database. When several agents need it, Ruyi lets them take turns:

- The first agent that uses it keeps it for a whole series of steps. The others wait, and waiting costs no tokens.
- When that agent ends, the next one starts at once. While somebody waits, it also changes hands after one minute without use, and after ten minutes in a row before the next step.
- The new user gets one reminder to check what is open before it goes on.
- An agent that has waited five minutes does other parts of its task first.

Common editors are recognized automatically, for example Unreal, Unity, Godot, Blender and Photoshop, and phones connected through `adb`. Connectors that look things up are not affected. If Ruyi gets it wrong, there are three ways to change it:

1. **Connector.** In Settings → Integrations and MCP, set "One agent at a time" for the connector to Yes or No.
2. **Project.** Create `.ruyi/workspace.json` in the project and name the commands and connectors that use the same thing.
3. **This time only.** Say so when you hand out the work, for example: "Both tasks need the test account, write shared:test-account in their resources." Choose any name. Tasks with the same name run one after the other.

```json
{
  "shared": [
    { "name": "test-db", "commands": ["npm run test:e2e"] },
    { "name": "blender", "commands": ["blender"], "copies": 3 },
    { "name": "board", "connectors": ["flash-tool"], "machine": true }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `commands` | Commands that begin with these words |
| `connectors` | Connector ids |
| `copies` | How many agents may use it at the same time, 1 by default |
| `hold` | Whether it stays taken between two steps. Yes by default with `connectors`, otherwise no |
| `machine` | With true, all projects on this computer share one queue |

This file can only make steps wait. Ruyi never runs the commands in it. The connectors that Claude Code brings along do not pass through Ruyi, so only the third way works for them. Ruyi also cannot see whether you are using the program yourself.

## Queries and communication

`list` lists at most 16 nodes per page, including role, tool tier, workspace mode, the first 8 dependencies, and the number of pending messages. If `nextOffset` has a value, continue with `send_to_agent({action:"list",runId,offset:nextOffset})`.

Messages within a group can be sent to one node or to the whole group. The main conversation specifies `runId`; child nodes are automatically bound to their group.

```js
send_to_agent({runId, targetNodeKey: "review", message: "The interface definition has been updated; please verify compatibility."})
send_to_agent({action: "broadcast", runId, targetNodeKeys: ["client", "tests"], message: "An optional field cursor has been added to the return value."})
send_to_agent({action: "status", runId, messageId})
```

Omitting `targetNodeKeys` sends to all nodes in the group that can receive messages, excluding the sender and the main conversation. A specified list is deduplicated automatically; an empty list is rejected. Check the individual receipt IDs in `queued` and the reasons for not being queued in `skipped` to avoid resending to the whole group. Each node can have at most 12 pending messages, each at most 2000 characters. Each sender's quota is the greater of 32 and the number of nodes in the current group; the whole group has at most 1024 messages, and group sends are deducted according to the number of recipients queued. Messages are for reference only; `delivered` means they have been injected into the recipient's context.

`send_to_agent({action:"list",runId?})` queries the active runs in the current session, or the node snapshot of a specified run. Child nodes can query only their own run and the opaque `parent`. `queued` means the node has accepted the message and can queue it for receipt, not that it is executing. `canReceive` and `reason` come from the eligibility check used for sending; a snapshot does not guarantee that a later send will still be delivered. Historical runs show `live:false`, and no nodes can receive. Messages do not revive ended nodes; when the parent session is idle, messages wait for the next model call and do not wake it automatically.

## Follow-up dispatch and task pool

`orchestrate_agents({followup:{previousRunId,previousNodeId,task},background?,poolPolicy?})` explicitly dispatches a follow-up for a terminal model node in the same working directory of the current session. The old run may still have other nodes executing. Each follow-up creates an independent run, reuses the original role ID, engine, model, tool tier, resource locks, and iteration budget, and is revalidated against the current role library and current permissions. The old result injects only a bounded reference summary and artifact references; use `agent_result` to obtain the full text. A follow-up does not copy the old conversation, mailbox, dependencies, or retry state. `retry_node` is still used to repair the original workflow.

The task pool started by the model defaults to `off`; explicitly setting `poolPolicy:"manual"` enables `propose_task`. Proposals require user approval and do not expand automatically. Initial nodes and nodes materialized by later approvals share the node budget of the original initiating turn; retries are not counted again. Approvals in subsequent turns for a background run still deduct from the original budget. For a model-started manual task pool with an original turn limit, if the original counter cannot be restored after cold recovery, new materialization returns `turn_budget_unavailable`, and already accepted nodes recover as usual; runs started over HTTP that are not bound to a model original-turn budget do not require this counter. Setting `subagentMaxPerTurn:0` still means disabling model orchestration tools, not an unlimited budget. Tool registration and whether further materialization is possible are different capabilities; the list/envelope reports them separately.
