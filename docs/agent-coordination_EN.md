# Multi-agent collaboration

[中文](agent-coordination.md) · **English**

## Concurrency and budget

| Setting | Default | Range | Purpose |
| --- | ---: | ---: | --- |
| `subagentMaxConcurrent` | 16 | 1–64 | Number of nodes executing concurrently per workflow |
| `subagentMaxPerTurn` | 64 | 0–256 | Number of nodes dispatched cumulatively in one conversational turn; 0 disables model orchestration |
| `agentWorkflowMaxNodes` | 128 | 1–256 | Total nodes in one workflow, including nodes appended by the task pool |
| `agentTaskPoolAutoCap` | 3 | 0–64 | Effective only when automatic approval is enabled; each workflow accepts at most 64 proposals |

Concurrency is counted per workflow. When multiple background workflows run at the same time, the total number of requests may exceed the concurrency value of a single workflow. Adjust settings according to the provider's rate limits and machine load. When the tool result budget is exceeded, the delivered result is marked `compact:true` and retains each node's ID and status. Use `agent_result({runId,nodeId})` to read the specific content and artifact paths.

## Division of work in the same workspace

In the same session, the main conversation and active workflows with the same working directory share the change records of native file tools. Records are distinguished by workflow and node; two workflows can use the same node ID. Reminders contain only privacy-checked relative paths and operation information. After the last workflow or main turn ends, the temporary records are released. Independent sessions must still explicitly join a shared group; isolated Git worktrees work separately.

When editing different files, declare `resources` separately, for example `file:src/server.js` and `file:src/client.js`. Use `dependsOn` when the same file must be modified in sequence. After receiving `workspace_file_changed`, first use `file_read` to read the complete file before merging, or use `file_edit` to match the current original text and make a local modification. Writes from external scripts and the CLI have no per-file receipt; when a whole directory is involved, declare a `workspace:directory` resource.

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
