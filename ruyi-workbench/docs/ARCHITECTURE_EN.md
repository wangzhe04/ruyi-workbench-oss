# Ruyi Architecture

This is the English companion to [架构说明](ARCHITECTURE_CN.md).

## Components

> Checked: 2026-10-16. Version baseline: `CONFIG_SCHEMA` **14** · session `SESSION_SCHEMA` **1** · the tree is **3.0.0**
> (the version triangle — `package.json`, `VERSION` in `00-boot.js`, `facts.workbenchVersion` — agrees).
> **Every count in this document defers to the repository-root `facts.json` and the generated artifacts under
> `docs/architecture/`; the numbers in parentheses are readings taken when this was written, not a second source of
> truth.** `CONFIG_SCHEMA` has gone up three times recently: **12** (2.8.0 — the three 126-111b/111d/111e
> compaction switches default on, and configs at `schema < 12` get a one-shot migration that turns an explicit
> `false` on disk into `true`; needed because `normalizeConfig` is `{ ...defaultConfig(), ...raw }` and `readConfig`
> writes the whole merged config back, so flipping a default alone reaches no install that ever wrote
> `config.json`), **13** (config is persisted sparsely — only keys you changed are written, the explicit-key set is
> kept in `configExplicitKeysV1`, and migrations go by explicit keys; `killOnDisconnect` now defaults to false) and
> **14** (the factory permission level becomes "Smart auto" for fresh installs only; a config already on disk that
> never stored a level is pinned back to `default`).
>
> **Four structural changes since v2.5.0**: (1) the source went from 17 modules to many smaller ones (the authoritative
> list is `app/src/manifest.json`); the number-13 HTTP router and steward family is the largest group;
> (2) native tools went **52 → 119** on the `TOOL_HANDLERS` axis, whose single source of truth is `nativeTools` in
> the repository-root `facts.json` (77 non-steward registrations, gated by engine, permission and capabilities, plus 42 steward-only `steward_*` tools); (3) new route
> families were added — steward, scheduler, an SSE event stream, speech transcription and the migration center —
> bringing route decision points to **155** and `ROUTE_AUTH` declarations to **141** (generated into
> `docs/architecture/route-inventory.{json,md}`); (4) the frontend became **one workbench, two lenses** — a
> Workbench lens and a Steward lens over the same workbench, switched by a segmented control in the top bar,
> sharing one thread rail and reading the same data. The retired dispatch desk is gone. The v2.5.0 set (WinForms +
> WebView2 native shell, the task-facing right-hand toolbox, long-tool interjection, background sub-agent DAGs)
> still holds. Ruyi Computer Control (RCC) v1.10.0 provides **109** tools.
>
> **This combines a current baseline with implementation history**: counts and entry points were checked on the date above. Version- and wave-labelled passages retain their original scope; current tools and permissions are defined by the source registries and generated inventories. Per-release changes belong in `CHANGELOG.md`. The [Steward 3.x plan](../../docs/optimization-plan/62-steward-3x-iterations.md) describes pending work, not delivered capabilities.

Ruyi has a framework-less browser frontend and a Node.js local server. The browser handles chats, workspace
selection, settings, permission cards, file and audit views, workflow monitoring, and language resources. The
server owns configuration, session persistence, provider and Agent CLI engines (Claude Code), tool execution, checkpoints,
audit records, MCP bridging, workflow scheduling, skills, memories, and usage ledgers.

## Engines

The provider engine communicates with HTTP and streaming endpoints (Chat Completions, the Responses API or Anthropic Messages, chosen per provider). Ruyi ships **no vendor presets**: `PROVIDER_PRESETS` holds only local Ollama (`127.0.0.1:11434/v1`), local LM Studio (`127.0.0.1:1234/v1`, both keyless) and one "custom (OpenAI-compatible / self-hosted)" entry (an Anthropic-compatible gateway uses it too; the protocol drop-down under the Base URL is inferred from the address — `api.anthropic.com`, a path ending in `/anthropic[/vN]` or `/messages` means Anthropic Messages, `/chat/completions` means Chat, `/responses` means Responses — and stops following the address once picked by hand); everything else is a hand-entered base URL and key. Manual context compaction (`POST /api/provider/compact`, `runProviderCompact`) runs in the same order as automatic compaction: snapshot first, then fold old tool results (the originals stay recoverable through `observation_recall`); if that is enough it stops at that level, and only if not does it summarise, appending an index of the tool calls already made. The optional Agent CLI engine runs a user-supplied Claude Code executable and connects the workbench MCP bridge. Provider and CLI paths share session storage, local tools, checkpoints, audit, skills and memories; CLI-native tools and permissions also depend on the selected CLI adapter.

Both engines also share the Wave 54 ordered-turn protocol. `createTurnSegmentBuilder()` persists text, thinking,
tool, subagent, plan, question, permission, workflow, Mission, and error events as `message.segments`; tool segments
reference the existing `message.toolCalls` payload by id, and calls from one model response share a `batchId`.
Permission, plan, and question decisions close their pending segments in place, so allowed/denied, approved/rejected,
and answered states survive static re-entry. Legacy fields remain populated, and sessions without `segments` keep
the previous content-then-tools fallback without fabricated chronology.

The browser uses the same ordered narrative for streaming and static re-entry. Helpers in
`public/js/turn-narrative.js` provide stable keys, render signatures, and scroll anchors so unchanged message DOM is
reused. The conversation is a `role="log"` that announces additions and status changes without replaying the whole
history; tail-index navigation restores keyboard focus to the corresponding process row. Successful sequential
tools fold after the third item while running and failed items stay visible. A zero-dependency dark/light browser
screenshot grid supplies the Wave 54 visual regression lock.

## Entry points and HTTP API

serve starts the loopback UI and API. mcp starts the stdio MCP endpoint. install and mcp-config generate or register
MCP configuration; doctor reports deployment readiness.

The HTTP API serves static assets, configuration, sessions, tool actions, files, checkpoints, audit events,
providers, workflows, usage, memories, and MCP integration. Sensitive browser routes require the per-process page
token. The browser obtains the token via `POST /api/bootstrap` (open level, host gate blocks DNS rebinding) and
stores it in `sessionStorage`; HTML no longer embeds the token; `index.html` ships a CSP meta (`connect-src 'self'`).
Error responses use stable code/params/message objects so the frontend can localize them without branching
on a human-language error string.

The route families added since v2.6 are not re-listed route by route here; the authoritative statement is the
`ROUTE_AUTH` table in `01b-route-auth.js` and the generated `docs/architecture/route-inventory.md`.

| Family | Auth level | What it does |
|---|---|---|
| `/api/steward/*` (about 20 routes) | **token** | Steward: start/stop, status, inbox, visit digest, relaying messages, the `act` buttons, the arbiter and queue jumping, the memory panel, the decision log |
| `/api/scheduler/tasks*` | **token** | Scheduled-task CRUD, `/:id/runs`, `/:id/run-now` |
| `GET /api/events/stream` | **token-browser** | One SSE stream replacing the former 5 s / 15 s polls |
| `POST /api/audio/transcribe` | **token** | Speech transcription; an outbound provider request (25 MB gate, 120 s timeout, to `audioBaseUrl \|\| baseUrl` in whichever dialect `providers[].asrProtocol` selects: OpenAI-shaped multipart to `/audio/transcriptions` by default, or `/chat/completions` with an `input_audio` data URI) |
| `/api/missions`, `/api/missions/:id` | read **token-browser**, write **token** | Read-only projection of mission containers and acceptance items; the four provenance states are computed, not persisted |
| `POST /api/playbooks/service-match` | **token-browser** | Natural language to one of six services, returning `{service, playbooks, state, guidance, guidanceDropped}` with at most one guidance line |
| `GET /api/help/doc` | **token** | In-app manual reader (whitelisted doc id and language; the request string never reaches `path.join`) |

**`GET /api/status` is at the `open` level** — host gate only, no UI token — so the config it serves must be
masked field by field: `providers[].apiKey`, `searchBackend.apiKey`, `modelsApiKey`, every value of
`externalMcpServers[].env` and of a remote entry's `headers`, display redaction on `args`, and credentials inside
any URL it carries. On save, secrets are restored only for the same launch target, and for providers a save that
widens the set of addresses the key reaches while echoing back a mask is refused outright rather than cleared.
`sanitizeExternalMcpServer` is the last gate that keeps a mask out of disk and out of child-process environments.
Details and the remaining unmasked surface are in `docs/manuals/ADMIN-GUIDE_EN.md` section 7.

## Workbench MCP and external MCP

The workbench's stdio MCP server exposes local Windows capabilities to Claude CLI. External stdio MCP servers can be
added through a drop-in manifest and bridged into the provider tool loop. Permission tiers, path guards, checkpoint
coverage, and audit logging continue to apply at the workbench boundary.

The current native tool count is **119** on the `TOOL_HANDLERS` axis, and the single source of truth for that number
is `nativeTools` in the repository-root `facts.json` (generated by `dev-harness/facts-generate.js` and recomputed
by `facts.static.e2e.js`); any other number in the documentation is drift. The 119 break down as **77** non-steward native registrations
(including `audio_transcribe`; actual visibility is gated by engine, permission and capabilities) and **42** `steward_*` tools
visible only inside a steward conversation (a normal thread and a sub-agent never see them). `audio_transcribe` is exec tier because it
sends a user file off the machine: it shares `file_read`'s path gate, then an extension allowlist, then the 25 MB
gate, and its result is flagged `untrusted: true`. Every failure mode — unconfigured, out of bounds, over the
limit, upstream error — is normalized into `ok: false` rather than thrown.

## Modular build

The product is a single-file `app/server.js`; source lives in `app/src/` (the authoritative list of the modules is
`app/src/manifest.json`) joined in dependency order by `app/build.js`. Edit modules under `src/` and rebuild the
product with `node app/build.js` (`node app/build.js --check` reports staleness).

**The module number prefix is the dependency layer.** `module-dependency-policy.json` declares the permitted edges
and `dev-harness/module-dependency-graph.js --check` pins them. The current numbers of modules, edges and cycles are
in the generated `docs/architecture/module-dependency-graph.{json,md}`.

- **00–02** boot and persistence: `00-boot` (constants, `CONFIG_SCHEMA`, `SESSION_SCHEMA`, port budget),
  `01-config` (defaults and `normalizeConfig`), `01b-route-auth` (the deny-by-default `ROUTE_AUTH` table),
  `01c-runtime-flags`, `01d-win-cmdline` (`.cmd` wrapping and the cmd8191 line budget), `01e-permission-modes`
  (permission-mode tables, the three-layer resolver and agent-role normalization), `01f-agent-cli-types`
  (the agent-CLI registry `AGENT_CLI_TYPES` and the single CLI-type normalizer `normalizeAgentCliType`), `02-session-store`,
  `02c-turn-segments` (the ordered-turn protocol), `02d-session-overrides` (the in-memory per-session
  engine-route / permission-mode / desktop-tools overrides), `02e-session-engine-route` (session engine-route
  normalization and inference), `02f-turn-effect-kinds` (turn-summary tool tables and the irreversible-ledger
  kinds).
- **03–04** gates and peripherals: `03-bridge-guard` (attachment prompts, the exec gate and effective working
  directory), `04-permission-runtime` (permissions, the `REDACT_PATTERNS` table, the MCP connector write path),
  `04-desktop-shell`, `04-visual-pipeline`, `04f-toolbox-services` (starting, probing and reclaiming ruyi-toolbox
  service components), `04h-provider-http` (the HTTP primitives for OpenAI-compatible providers),
  `04i-provider-wire` with `04i-provider-anthropic` (the provider wire-protocol table `PROVIDER_WIRE_PROTOCOLS` and
  the Anthropic Messages codec) and `04j-hanzi-pinyin` / `04j-voice-lexicon` / `04j-voice-learn` (the voice
  vocabulary's pronunciation table, kernel and word learning).
- **05** engine A and the CLI bridge: `05-claude-engine` (Claude CLI turns, `maskSecrets` / `unmaskSecrets`, the
  transcription outbound body), `05b-kimi-bridge` with `05c-kimi-search-policy` / `05d-kimi-prompt-parts` (Kimi Code is retired: no turn starts it, the code is to be removed).
- **06** engine B and per-domain pure functions: `06-provider-engine` (native tool loop, capability matrix,
  `ERROR_CLASSES`, playbooks and service classification), `06b-prompt-registry`, `06c`–`06h` (agent hooks, memory,
  missions, commissions, resource leases, retrieval indexes), `06i-steward-core` (steward pure functions: tiers,
  permanent-exemption criteria, the delegation gates), `06j-scheduler-core` (plan parsing, catch-up and crash
  recovery), `06k-config-patch` (`applyConfigPatch`, the config-patch write path and its side effects: masked-secret
  conflicts, toolbox- provider ownership, providers-shrink backup, CLI / agent-role / MCP sync; shared by
  `POST /api/config` and the steward's `steward_config_set` through `ConfigPatchHooks`).
- **07–12** turns and tools: `07-autonomy` (tool tiers and permission gates), `08-agent-runs`, `09-workflow` with
  `09b-replan-ledger` / `09d-token-estimation`, `10-context-governance` (two-level automatic and manual compaction,
  `runAgentWake` which wakes the main conversation when background agents finish, and the wave-111 switch decision
  points), `11-native-tools` with `11b-file-text-io`, `11c-file-visual-io` and `11d-media-inspection`, `12-tool-dispatch` (the `TOOL_HANDLERS` registry).
- **the 13 family** HTTP and the steward runner: `13-http-router` is the single request entry point and
  dispatcher (including port binding and what happens when the port is taken), delegating by domain to `13b` (API
  domain routes, including `POST /api/audio/transcribe`), `13c` (overlay), `13d` (core domain), `13e` (the
  rebuildable Mission / Intervention index; the file name keeps its old label), `13f` (native tool schemas) and
  `13u` (the migration center); the steward side runs from `13g` to `13t`,
  and `13r-event-stream` is the SSE stream. **This family is where "the same rule judged in two places" is most
  likely to grow**; the counting locks in `dev-harness/steward-tools.static.e2e.js` and `tool-dispatch.e2e.js`
  list every place a new steward action must be registered.
- **14-main** only exports and dispatches the entry point.

## Workflows, skills, memories, and usage

Agent workflows persist DAG state, dependency edges, budgets, retries, resource leases, quality gates, optional Git
worktree isolation, task-pool proposals, mailbox messages, and directed steering queues. Steering works on both
engines: the Claude engine injects user interjections via stdin immediately in interactive mode (print mode refuses; refused while a question is pending); the provider engine queues (cap 3) and drains at iteration boundaries;
workflow Claude nodes use deferred interjection; the
composer send button is three-state (send/interject/stop). The browser monitors runs
incrementally and can pause, resume, stop, retry, or approve proposed work.

Skills come from built-in, user, project, and playbook sources and are progressively injected. Workbench memory is
stored globally or per project and enters prompts only through bounded, fenced indexes. Usage ledgers append local
records and summarize tokens, currency-specific estimates, plan-included traffic, and budgets.

Subagent dispatch is governed by `config.subagentPreferredProvider` / `config.subagentPreferredModel` (cross-provider;
52x) and the `PROMPT_EN` constant (52a).

When the model starts agents with `background:true` and the thread is idle as their delivery envelope is recorded, the
workbench starts a turn itself (`runAgentWake`, source `agent_wake`, 1.5 s debounce so one parallel batch wakes once)
and hands the results to the model. Each envelope (keyed by job id plus completion time, so a resumed or retried run that delivers a new envelope wakes
once more) wakes the conversation once; at most 6 wake-ups happen in a row, and any turn that is not itself a wake-up
(the user's message, a steward-dispatched turn, a scheduled task) resets the count; only runs the model itself started wake the conversation (`run.launchedByModel`, written to the ledger row as `wakeParent:true`; a panel / HTTP `async` launch is also `background:true` but never wakes); once the user has pressed Stop or rewound the thread, nothing wakes it until their next message
(`agentWakeSuppressed`; a rewind also stops the still-running model-launched runs of the discarded turns and drops their envelopes; held-back envelopes stay in the ledger and arrive with the next message); the steward conversation and
stopped, cancelled or restart-interrupted runs are never woken; no turn is started while a manual compaction is
running (it is retried afterwards); and at boot, sessions whose envelope was recorded within the last 6 hours without
the wake-up having started are scheduled again (`scheduleAgentWakesAtBoot`). With `config.agentAutoWake:false` (Settings → Usage & limits → Concurrency) the envelope is delivered
with the user's next message instead.

## Data root

**One `serve` instance per data root.** Since 3.1 `serve` takes an exclusive lock on the data root before startup recovery or migration (`01g-server-ownership`; on Windows a named pipe that ends with the process). A second instance is refused, also on another port, and leaves the pending interventions and the runtime handshake of the first one alone. Normal `mcp` children of the active server are a separate supported path and share the data root.

The data root contains config.json, runtime metadata, sessions, uploads, logs, generated files, checkpoints,
playbooks, skills, web cache, agent runs, workflows, worktrees, usage ledgers, and memory. Sensitive paths are not
exposed through ordinary file tools. Configure RUYI_HOME when an installation requires a different location.

Steward and scheduler persistence use these directories:

- `steward/` — the steward's own persistence. `memory-v1.json` is what the steward remembers about the user, with
  `expiresAt` and `scope` per entry; `decisions-v1.ndjson` is the action log, each line carrying what it went on
  and an undo pointer (`undoRef`); `agreements-v1.json` (3.4) is "What we agreed", which 3.3 neither reads nor
  touches. **Downgrading to 2.7.0 loses `expiresAt` and `scope`**; the backup procedure is
  in `docs/manuals/ADMIN-GUIDE_EN.md` section 8.4.
- `scheduler/` — `tasks-v1.json` is the promise itself, carrying a `revision`; `fires-v1.ndjson` is the receipt for
  each execution, carrying `occurrenceKey`, `executionGeneration`, `phase` and `outcome`. Deleting a task does not
  delete its receipts, and an `inFlightRunId` found with no terminal state after a crash is recorded as
  `outcome: 'unknown'` — never assumed successful, never blindly resent.
