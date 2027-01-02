# Ruyi (如意) · A Local AI Workbench

[中文](README.md) · **English**

<img src="docs/branding/ruyi-mark.svg" alt="Ruyi" width="72" align="right" />

> **Turn "chatting with a model" into "having the model get the job done" — on your own Windows PC, with offline use through a local or intranet model.**

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)
[![Windows e2e](https://github.com/wangzhe04/ruyi-workbench-oss/actions/workflows/e2e.yml/badge.svg?branch=master)](https://github.com/wangzhe04/ruyi-workbench-oss/actions/workflows/e2e.yml)
[![Offline e2e](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Fwangzhe04%2Fruyi-workbench-oss%2Fmaster%2Ffacts.json&query=%24.e2eCount&label=offline%20e2e&color=success)](./dev-harness)
[![Zero npm deps](https://img.shields.io/badge/npm%20runtime%20deps-0-orange.svg)](./ruyi-workbench/app/server.js)
[![Third-Party Notices](https://img.shields.io/badge/third--party-notices-informational.svg)](./THIRD-PARTY-NOTICES.md)

**Ruyi** is a clean-room, local AI workbench for Windows. Give it a model it can reach — an Anthropic Messages or OpenAI-compatible endpoint (a cloud API, an on-prem vLLM, a local Ollama or LM Studio) or a locally installed Claude Code CLI — and it **actually does the work on your machine**: reads and writes files, runs scripts, drives Office and the desktop, and dispatches teams of sub-agents. A **steward** keeps watch over everything in flight.

> **Ruyi 3.5 · Windows x64** · [Download the stable version](https://github.com/wangzhe04/ruyi-workbench-oss/releases/latest) · [Upgrade notes and known limitations](docs/release-notes/v3.5.0_EN.md) · [Changelog](CHANGELOG.md)
>
> **Want to see 4.0 first?** [Download Preview 1](https://github.com/wangzhe04/ruyi-workbench-oss/releases/tag/v4.0.0-preview.1) · [Read this page first](docs/release-notes/v4.0.0-preview.1_EN.md): put it beside 3.5 and start it with `Start-Preview.cmd`, which gives it data of its own. This page already describes 4.0.

> **Engineering result: Ruyi + DeepSeek V4.1 Flash resolves 44/51 SWE-bench Pro V2 HARD-51 tasks (86.27%) for an estimated CNY 42.15 in model API charges.** That is 3.93 percentage points behind the official Astra + Codex result and 1.93 behind Sonnet 5 + Claude Code. [Comparison, protocol and all 51 task summaries](docs/benchmarks/hard51-2026-10-15/README_EN.md). This local single run used a Ruyi 3.0.0 runtime build; the results ship with 3.0.1.

The feature descriptions and development counts below track the current source and may include merged changes that are not yet released. Each package's release notes define what it ships.

### What you can do with it

- **Keep track of everything.** See at once what needs your decision, what failed and what is done. You choose among three levels how much the steward may do.
- **Delegate with room to undo.** Five levels say what Ruyi asks you first. Supported file changes have checkpoints; undo one change or rewind a conversation and its files.
- **Just say it.** Speak, and the thread in front of you gets your words. Say “stop” and it stops reading aloud and lets go of mouse and keyboard. While it goes on listening, words are recognised on this computer.
- **It works your computer and stays out of your way.** Buttons and fields that can be used in the background do not move your mouse. You can also make it wait until you click “Hand over”.
- **Bring in a team.** Let sub-agents research, write, review or compare options. When a command you sent to the background finishes, the conversation carries on by itself.
- **Keep long conversations useful, and remembered.** See which memories a thread uses, add one or take one away. Old conversations are searched by words and, with the local model in the package, by meaning, without the internet.
- **Shield sensitive content.** Optional privacy protection swaps keys and personal details for placeholders before text goes to the model and restores them on your machine. It is off by default.
- **Motion, voice and video material.** Local voice speaks lines offline with the voices Windows already has. HyperLink can connect a local motion component; you see the result in 3D and can drag hands and feet to change it. Media generation makes reference videos, voiceovers and sound effects.
- **Use your preferred model and get everyday things done.** Connect Anthropic, OpenAI-compatible services, local or intranet models, or Claude Code, and change provider in the middle of a thread. Scheduled tasks, diagrams and a migration center are included. File search reads the text of Word, Excel, PowerPoint and PDF files.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/v4/thread-dark-en.webp" />
  <img src="docs/screenshots/v4/thread-en.webp" alt="Ruyi's new look: waiting and running threads at the top left, an answer with a table in the middle, the finished report on the right" />
</picture>

<sub>▲ One sentence has the AI merge three sales tables and write a one-page report. The result comes first, the seven steps are one line, and the finished file opens on the right, where you can revert it. What waits for you and what is running stands at the top left.</sub>

## Contents

- [Get started in three steps](#get-started-in-three-steps) · [What to say first](#what-to-say-first)
- [What Ruyi is](#what-ruyi-is) · [Who it is for](#who-it-is-for) · [Design principles](#design-principles)
- [Two views: steward and workbench](#two-views-steward-and-workbench)
- [Let the AI act — and still take it back](#let-the-ai-act--and-still-take-it-back)
- [Capabilities (current master)](#capabilities-current-master)
- Features in depth: [Engines and models](#1-engines-and-models) · [Native tools](#2-native-tools) · [Multi-agent orchestration](#3-multi-agent-orchestration) · [The steward](#4-the-steward) · [Scheduled tasks](#5-scheduled-tasks) · [Desktop and Office](#6-desktop-and-office-rcc-optional) · [Talking and voice input](#7-talking-and-voice-input) · [Skills, memory and Playbooks](#8-skills-memory-and-playbooks) · [Migration center](#9-migration-center) · [Web search](#10-web-search) · [Usage](#11-usage) · [Long sessions](#12-long-sessions-and-context) · [Interface](#13-interface-language-and-keyboard) · [Extensions](#14-extensions-mcp-connectors-and-ruyi-toolbox)
- [How Ruyi compares](#how-ruyi-compares)
- [Deployment: offline packages, intranets and running from source](#deployment-offline-packages-intranets-and-running-from-source) · [Upgrading](#upgrading) · [Data and configuration](#data-directory-and-configuration)
- [FAQ](#faq)
- [Repository layout](#repository-layout) · [Development and testing](#development-and-testing) · [Documentation](#documentation)
- [Security, privacy and clean-room](#security-privacy-and-clean-room) · [Contributing](#contributing) · [License](#license)

---

## Get started in three steps

**No coding and no command line required.** Once you have a release package (the Full or Slim `Ruyi-<version>-*.zip`):

1. **Extract the whole ZIP first** — do not run anything from the ZIP preview. A short path in your own user folder is recommended, such as `%USERPROFILE%\RuyiApp` (that is `C:\Users\<your name>\RuyiApp`). Do not put it directly below `C:\`: other users of the computer can change files in a new folder there. If the extractor complains about long paths, do not choose "Skip".
2. **Double-click `Start-Workbench.cmd`.** The package ships its own Node runtime, so there is nothing to install. With the desktop shell `RuyiDesktop.exe` present it opens in its own window; otherwise it opens in your browser.
3. **Connect a model.** At the first start Ruyi asks which AI service to use:
   - **A cloud or company service**: paste the address, key and model name you were given, all at once. Ruyi sorts them out. Check who will receive the key, then press “Connect”; it asks the model a real question.
   - **Local models**: install Ollama or LM Studio, pull a model, and press “Use a model on this computer”. No key needed.
   - **No key, but a Claude subscription**: install Claude Code, sign in to it once, then turn on “Use Claude Code on this computer” in Settings.

Then say what you want done. Manuals, logs and the health check are under “More” at the bottom left. If something seems wrong, look at the health check first.

### What to say first

Talk to it the way you would brief a colleague: what you want, where it is, and what the result should look like.

- "Analyse `sales.csv` in the workspace folder, give me three findings, and write the full report as Markdown."
- "Sort the installers, invoices and contracts in my Downloads folder into three folders; leave everything else alone."
- "Every Monday at 9 am, turn last week's new files into a list of material for my weekly report." (Hand this to the steward; it creates a scheduled task.)
- "Do a deep-dive on vector databases for our use case, with sources." (This triggers multi-agent orchestration on its own.)

When information is missing, the AI shows you a question card instead of guessing.

---

## What Ruyi is

Most AI tools fall into one of three camps: cloud chat apps (they can only talk), coding CLI agents (made for programmers), and cloud automation agents (they live on someone else's server). Ruyi takes the spot none of them hold: **on your machine, actually doing things, reversible, and safe for people who do not write code**.

| | |
|---|---|
| **One file, zero dependencies** | The backend runtime is a single `app/server.js` (concatenated from the ordered modules in `app/src/`, byte-reproducible) with **zero npm runtime dependencies** — Node built-ins only. The frontend uses framework-free ES modules with no build step. |
| **130 native tools · 110 desktop tools** | Files, terminal, search, Git, web, Office hand-off, cross-thread history, sub-agent orchestration and steward tools; the optional Ruyi Computer Control (RCC) component adds 110 more (screenshot, OCR, UIA, keyboard and mouse, windows, browser, Office, PDF). |
| **8 templates · 10 roles · tested** | 8 built-in multi-agent workflows and 10 node roles. The repository contains **759 e2e cases** (750 listed in the default regression and 9 opt-in live probes that need a real API, a desktop or a program on the computer), plus 892 unit suites and 41 RCC smoke tests. Windows CI runs the offline regression, unit tests and the RCC subset that does not require a real desktop. |

> Formerly **Win Claude Workbench**, renamed **Ruyi** at v0.8 — partly for trademark caution, partly because an old system prompt made provider models introduce themselves as "Claude". *Ruyi* (如意) means "as you wish"; the mark is a blue-and-white *ruyi* cloud motif.

### Who it is for

- **Knowledge workers who do not code**: tidy folders, merge Excel workbooks, OCR scans, summarise PDFs, draft weekly reports, outline presentations, get reminded on time. Simple mode replaces jargon with plain language, and common jobs are one-click task cards.
- **Power users doing engineering work**: run scripts, review code, hunt bugs, run multi-agent research and technology selection, design workflows visually, bring your own MCP servers and CLI engines.
- **Teams with intranet and compliance requirements**: works fully offline, model endpoints can point only at internal services, a single dependency-free backend and a build-free frontend keep the audit surface small, and there is zero telemetry.

### Design principles

- **Offline first**: it runs with or without internet; online abilities (search, fetching) degrade visibly when offline instead of pretending.
- **Reversible**: supported file changes have checkpoints, and conversation and files roll back together; anything that cannot be undone says so when it asks for approval.
- **Honest**: "done" is claimed only on a receipt, usage is the number of tokens that was really counted, and failure reasons come from the workbench's own table rather than the model's imagination.
- **You decide**: you choose the permission level and make the important decisions; steward writes face extra restrictions after reading external content.
- **Bilingual**: the interface, prompt packs, built-in skills and quick tasks all exist in Chinese and English and load with the interface language.

---

## Two views: steward and workbench

Two words at the top left: “Workbench” and “Steward”. Both share the list of threads.

![The steward's page: welcome back, three need you, one failed, two are done, two still running](docs/screenshots/v4/steward-en.webp)

<sub>▲ The steward's page: first what needs you, then what failed and what is done. You can answer simple questions right there.</sub>

**On the steward's page** you say what you want. It opens a thread to do it (or hands it to an existing thread) and reports back when it is done.

- When it hands over a task or looks something up, the steward matches skills and MCP connectors to the task by itself. It picks and turns on the skills it needs without asking you to confirm. Resources that you name become requirements of the first instruction and are checked against records of the skill text being read and of successful MCP tool calls. If a required one is missing you are told; if its use cannot be confirmed, the task is marked as not completed.
- You can name skills and connectors when you hand over a task, for example "First see which document skills and MCP connectors this project has, open a new thread for the weekly report, turn on the document skill, and use only the knowledge base that I set up." The steward looks for the skills in the target workspace and turns them on. If you name no MCP connector the default setting applies, and you can also say "this thread uses no MCP". The choice affects only the bridged tools of model-provider turns in this thread; permissions and always-on skills stay as they are.
- Type `@` to give your words straight to one thread. “Open” shows that thread beside the steward.
- The steward speaks up only when it should: questions never interrupt your typing, and news from other threads is one line above the box.
- Scheduled tasks, what you agreed on, what it did and what it remembers are four words at the top: Schedule, Agreed, Log, Memory.

**In the workbench** you see every step:

| Area | What is there |
|---|---|
| Left | “Now” on top: what waits for you, what failed, what is running. Pinned threads have a part of their own, the rest is sorted by day or by folder. Search, or pick several to archive. At the bottom: today's usage, Stop all, Board, More, Settings |
| The line with the thread's name | Click the name to rename, pin, change the folder, export or delete. Beside it is how far the work is, such as “Running 9m · 1/4”; click it for the list |
| Middle | An answer begins with the result. Its steps are one line; open it for one row per step. Questions and requests stand at the end of the conversation |
| Right | “Details” holds steps, files, activity, usage, memory and AI work. “Results” holds finished files and changes. Closed until you need it |
| Below the box | Which model and how deeply it thinks, what it asks you first, this thread's memory, and the folders it may use |

![A thread can have several folders, and any of them can be read only](docs/screenshots/v4/folders-en.webp)

Turns of the steward, of a schedule or of another window are shown word by word when you open the thread, like your own; you can stop them or add to them.

**The old look is still there.** Click “Back to the old one” on the first day after updating, or search for “old look” in Settings and switch off “New look”: that is the page of 3.5, with the same conversations and drafts. Live talk, the steward's three levels and the single model menu exist only in the new look.

---

## Let the AI act — and still take it back

Letting the AI act only works if you can undo what it did:

![Before a file is deleted: which one, whether it can be undone, and the choice not to delete or to suggest something else in the box](docs/screenshots/v4/permission-en.webp)

**Five levels for what Ruyi asks you first** (change it below the box; this does not interrupt a running turn; names of the old look in brackets):

| Level | Behaviour | When to use it |
|---|---|---|
| **Asks every step** (Ask me every step) | Asks before editing files or running commands; reads are not asked | When you are getting started or handling important files |
| **Changes files freely** (Edit files without asking) | File edits run automatically; commands and other sensitive actions still ask | You trust its file edits but not free-running commands |
| **Plan first** (Plan only) | Writes a plan and does not act until you approve it | Complex jobs where you want to see the approach first |
| **Asks before risky steps** (Smart auto; default for new installs) | The AI judges risk: low-risk actions run, high-risk ones still ask | Everyday work the steward looks after (switching to it asks for confirmation; upgraded installs keep their previous level) |
| **Never asks** (Fully automatic) | Never asks | Only when you fully understand the task and it is safe (switching asks for confirmation) |

- **Three tool tiers**: read / edit / exec. Exec-tier actions can **never be allowed persistently**; read and edit tiers can be set to "Do not ask again for this in this thread".
- **Permission of a single thread**: threads the steward opens get their own default level. The steward may tighten a thread by itself. It loosens one when you clearly ask for it in the chat; switching to “Never asks” takes your own click.
- **File checkpoints**: before any write, edit, delete, move, copy, unzip or download, the "before" state goes into a checkpoint journal. Undo one change or roll back a whole turn; code tasks also take a workspace baseline at the start of a turn, so changes that bypass the file tools (a script writing files, say) are caught too. Anything that cannot be undone automatically (commands, very large files) says so on the approval dialog.
- **Conversation rewind**: rewind a thread to any earlier turn and optionally roll back the file changes made after it — conversation and files go back together, not just the chat history. Files can be restored for the newest 20 turns with file changes; Ruyi tells you beforehand if older ones cannot.
- **A record of what was done**: “Activity” under “Details” says line by line who started which turn and how often it used commands, the desktop, connectors and file tools, who allowed or refused what, and what was put in, taken out or taken back; words of a conversation, commands, file names and keys are not written down. The technical entries on every turn and permission decision go into an NDJSON log; the same tab shows them, filterable by type, with secrets redacted before anything reaches the UI.
- **Receipts only**: completion claims such as "scheduled / sent / created" are driven solely by handler receipts; without a receipt it says plainly "I started it but got no receipt".
- **Autonomy grants**: when you want a stretch of uninterrupted work, issue a temporary grant from the local UI that is narrower than the current permission — file paths, command prefixes, network access, count and expiry can all be limited — and revoke it any time. There is no "all tools, whole workspace, unlimited" preset.
- **How much the steward may do has three levels, too**: Careful (for its own ideas you get a button first), As now (the default) and Free hand (it says yes and answers for you, and tells you afterwards). Deletions that cannot be undone, payments, mail, passwords and accounts need your yes at every level.
- **On “As now” its approvals have hard limits**: only when a thread stops to ask (on “Asks before risky steps”; “Never asks” does not stop), only for threads you did not tell it to leave alone, only after every safety check passes, and at most 60 times an hour. Payments, disk formatting, registry and firewall changes, shutdowns and reboots, paid generation and reading secret files are outside its delegated approval scope. Uncertain cases come back to you.
- **Local hardening**: the server listens on `127.0.0.1` by default; the page credential is handed over by a handshake rather than embedded in HTML; a Host allowlist blocks DNS rebinding; web fetching restricts private and loopback addresses; general HTTP access to internal networks is subject to permission checks; keys, sessions and audit files in the data directory are denied to the file tools in both directions (including junction and short-name tricks); secrets in API responses are masked. See [SECURITY.md](./SECURITY.md) for the threat model.

---

## Capabilities (current master)

| Capability | Summary | More |
|---|---|---|
| **Engines: any model endpoint** | OpenAI-compatible endpoints (Chat Completions or Responses API) and Anthropic Messages endpoints (Anthropic itself or a compatible gateway), with no bundled vendor presets; local Ollama / LM Studio need no key; the Claude Code on your computer works too; switch engines mid-thread and keep the context | [§1](#1-engines-and-models) |
| **Native tool loop** | **130 native built-in tools** with read / edit / exec approval tiers, on-demand tool loading, batching of independent calls and staging of dependent ones | [§2](#2-native-tools) |
| **Structured questions** | Single choice, multiple choice, free text, "choices + other"; the card closes only once the answer reached the model | [§1](#1-engines-and-models) |
| **Multi-agent orchestration** | 8 templates, 10 roles, 5 quality gates, conditions and loops, resource leases, worktree isolation, a graphical editor and live canvas; team mode; background sub-agents | [§3](#3-multi-agent-orchestration) |
| **The steward** | First what needs you and what failed; three levels of rights; backup services if you want them; persona and voice, memory with expiry and scope, over a hundred changeable settings, your click for settings after it read external content | [§4](#4-the-steward) |
| **Scheduled tasks** | Once / daily / weekly / monthly / cron; remind only, run a turn or run a saved Playbook; honest handling of missed runs | [§5](#5-scheduled-tasks) |
| **Desktop and Office** | Optional RCC v1.11.0: 110 tools, OCR + UIA text grounding so text-only models can drive the desktop; what can be done in the background leaves your mouse alone; Word / Excel / PowerPoint / PDF | [§6](#6-desktop-and-office-rcc-optional) |
| **Talking** | Speak and it goes to the thread in front of you; say “stop” at any time. Or only dictate: text appears as you speak and each sentence is corrected when you pause | [§7](#7-talking-and-voice-input) |
| **Skills / memory / Playbooks** | 20 built-in skills in a four-source library; draft-then-confirm workbench memory, with core memories and memories that share words with your message added to it, and at most one more found by meaning; 16 built-in Playbooks | [§8](#8-skills-memory-and-playbooks) |
| **Migration center** | Imports global instructions, MCP servers and plugin skills from Claude Code, Codex and Kimi; migrates older Ruyi installs | [§9](#9-migration-center) |
| **HyperLink** | Links long tasks, source material and checkable results; can connect local motion and speech components (installed separately); motion plans are checked before generation, with multi-clip motion, dialogue and music beats, a 3D view of the result, and read-back into Godot and Unreal | [§14](#14-extensions-mcp-connectors-and-ruyi-toolbox) |
| **Privacy protection** | Optional, off by default: recognized sensitive text becomes placeholders before sending and is restored locally; raw audio and video are not sent in privacy mode | [Security and privacy](#security-privacy-and-clean-room) |
| **Web search** | Zero-config built-in search plus seven optional backends; fetching with SSRF defenses and an offline cache | [§10](#10-web-search) |
| **Usage** | Tokens per call, every path metered, split by engine, provider and thread | [§11](#11-usage) |
| **Long sessions** | Tiered compaction, observation shrinking with on-demand recall, session notes, a context meter | [§12](#12-long-sessions-and-context) |
| **Interface and language** | The new look, and the old one; Chinese / English / follow system, dark / light / follow system, Mermaid diagrams, command palette | [§13](#13-interface-language-and-keyboard) |
| **Extensions** | Drop-in MCP connectors; ruyi-toolbox components discovered automatically | [§14](#14-extensions-mcp-connectors-and-ruyi-toolbox) |

---

## Features in depth

### 1. Engines and models

- **OpenAI-compatible endpoints (the native engine)**: direct HTTP + SSE streaming with a full native tool loop. A thread can change provider and protocol at any time; earlier tool records are rewritten into a form the new one accepts. Choose Chat Completions, the Responses API (server-side tool loop) or Anthropic Messages (Anthropic itself and Anthropic-compatible gateways; signed thinking blocks are passed back unchanged within a tool loop); main turns, sub-agents, summaries and Playbook drafting all follow the chosen protocol. **No vendor presets are bundled** (the starting points are local Ollama, local LM Studio and one "custom" entry; an Anthropic-compatible gateway uses "custom" too, and the protocol drop-down follows the address automatically — paste an address ending in `/anthropic` and it switches to Anthropic Messages): enter the Base URL and key your provider gives you (a cloud API, a one-api gateway, an on-prem vLLM); local Ollama / LM Studio need no key. Configure as many providers as you like, each with its own model list, prices, cache-hit prices and request headers.
- **Agent CLI**: **Claude Code**. It supports live streaming, interactive steering, permission bridging, native agents and per-turn MCP configuration, and can target third-party Anthropic-compatible endpoints (Coding Plans). It receives a "Ruyi environment briefing" describing which Ruyi tools exist, how the UI renders things and how permissions work.
- **Choosing a model**: click the model's name below the box. One menu to search, choose and set how deeply it thinks. Those you used come first, and models of the same name say which service they belong to. Each model has its own levels: the service's names where Ruyi knows them, otherwise Low, High and Max. A message that did not get through can go to another model on the spot.
- **Model assignment**: one table decides who uses which model at which level: new tasks (the last one used, or one you fix), background work, the steward and its backups, the strong and fast tiers, sub-agents, context compaction and voice correction. Changes save immediately; "follow" means the row is not set separately.
- **Cross-engine continuation**: switch a thread from an endpoint to Claude Code or back and the history is grafted over; the context carries on. Switching on the thread header affects only that thread.
- **Structured questions**: both engines share one `request_user_input` channel with single choice, multiple choice, free text and "choices + other", stable option IDs and descriptions; the card closes only once the answer is confirmed delivered, and questions from background threads surface right away.
- **Plan mode**: a plan first, action only after you approve (a real flow in the provider engine, not prompt decoration).
- **Capability matrix**: vision, reasoning traces and tool calling are probed and labelled per endpoint, so the UI tells you what is missing.

<details>
<summary><b>Threads that Kimi Code used to answer</b></summary>

Ruyi no longer starts Kimi Code. The threads it answered are all there: you can read them, export them and undo their changes, and go on as soon as you choose a model above the input box. To keep using Kimi models, enter their key under AI services. Connectors, skills and global instructions can still be imported from Kimi Code.
</details>

### 2. Native tools

All tools are implemented with Node built-ins (zero dependencies), with separate tools for threads and the steward. The total in [facts.json](facts.json) counts registered dispatch handlers. Tool descriptions load on demand by task; when the model lacks a capability it searches the tool catalog and loads more, so simple questions no longer carry the whole tool set (an "all resident" mode remains in Settings). Independent calls with fixed arguments are batched into one model response; calls that depend on earlier results wait for the next stage.

| Category | Tools |
|---|---|
| Reading files | `file_read` · `file_list` · `file_search` · `glob` · `project_snapshot` · `audio_transcribe` |
| Writing files (checkpointed) | `file_write` · `file_edit` · `file_delete` · `file_move` · `file_copy` · `checkpoint_list` (read-only: which changes can be undone and which you already undid; only you can undo, in the UI, and the model gets a one-line notice on its next turn) |
| Archives | `archive_zip` · `archive_unzip` (Zip-Slip safe) |
| Terminal and scripts | `powershell_run` · `script_run` (temporary PowerShell / Python / Node scripts) · persistent terminals `shell_start` / `shell_send` / `shell_poll` / `shell_kill` / `shell_list`. Each thread defaults to six terminals, configurable from 1–24, with a workbench limit of 32. |
| Desktop and Office hand-off | `desktop_screenshot` · `keyboard_send_keys` · `office_open` |
| [Reference media](docs/media-reference_EN.md) | `media_generate` creates videos, voiceovers and sound effects. Preview locally and attach a pose or a timed contact sheet for modeling or keyframing. |
| HyperLink | `hyperlink` · `hyperlink_select` (loaded on demand, see [§14](#14-extensions-mcp-connectors-and-ruyi-toolbox)) |
| Web | `web_search` · `web_fetch` · `http_request` · `http_download` · `browser_open` |
| Code and projects | `git_status` / `git_diff` / `git_log` / `git_commit` · `dependency_inventory` · `code_review_scan` · `frontend_audit` · `claude_md_audit` · `docs_search` · `codebase_symbol_search` · `debug_hypothesis` · `data_profile` |
| Sub-agents | `orchestrate_agents` (a single agent goes through it too) · `wait_agents` · `agent_result` (fetch a sub-agent's full output on demand) · `spawn_agent` (kept for older sessions) |
| Planning and interaction | `request_user_input` · `todo_write` (drives the UI step list) · `mission_update` (the task ledger) · `permission_prompt` · `workbench_self_status` |
| Memory | `workbench_memory_list` / `_read` / `_propose` / `_revise` plus relation proposals and revocation · `observation_recall` (recall the original of a shrunk tool result) |
| Tool directory | `tool_open` (show how to use a tool) · `tool_call` (call it by name); Claude Code uses `tool_search` · `tool_invoke_read` / `_edit` / `_exec` |
| Skills and integrations | `skill_read` · `mcp_list` · `mcp_configure` (changes MCP configuration behind an exec-tier confirmation) |

`file_search` reads the text of Word, Excel, PowerPoint and PDF files. Files with links, comments, forms, attachments, macros or embedded objects are searched, too, and what was not searched (comments, filled-in form fields, attachments, link addresses and the like) is listed; files with open tracked changes or a password are not searched and are listed. (On Slim this text needs Python on the computer, and PDF also pdfplumber.) Spreadsheets are read by sheet name and Excel row number, and duplicate rows and formulas without a saved result are pointed out. `powershell_run` and `script_run` report the exit code of the program they ran, and Chinese output stays intact. When a file is read-only or missing, the model explains and asks you first. It does not change attributes or create another file on its own.

External MCP tools (desktop control, drop-in connectors) are **bridged** into the same loop and go through the same tiered approvals.

### 3. Multi-agent orchestration

Say "do a deep-dive on …" and Ruyi dispatches a team of specialised sub-agents and draws the collaboration live on the Crew canvas: who is running, how far they got, where they are stuck. When a conversation shows research / audit / debugging / selection / documentation intent, both engines receive the template list and the capability tiers of the available models, start the orchestration themselves and **assign models by node difficulty** — fast models for retrieval and bulk nodes, strong models for verification, synthesis and quality gates — with a guard against templating trivial tasks. The composer's "Agent team" toggle forces multi-agent for one turn (matching a template first, or designing a minimal DAG).

**8 built-in templates** (node counts can be changed in the editor):

| Template | Shape | Good for |
|---|---|---|
| Deep research → verify → synthesis | Decompose → facts / context lenses in parallel → adversarial verification → cited synthesis | Research whose conclusions must be reliable and traceable |
| Code audit | Map the codebase → correctness / security / quality in parallel → verify → fix plan | Taking over an unfamiliar codebase, pre-release check-ups |
| Implement → independent review → targeted fix → acceptance | Fix only if review fails, then independent acceptance | Development tasks with clear acceptance criteria |
| Bug hunt | Reproduce → two hypotheses in parallel → verify → root-cause fix | Stubborn bugs |
| Requirements → options → selection → plan | Three approaches in parallel → weighted comparison → actionable checklist | Technology selection, architecture decisions |
| Document from scratch | Outline → sections in parallel → fact check → final edit | Long documents |
| Data insights | Explore → plan → multi-angle analysis → verify → insights | Data analysis and reports |
| Debate → judgement | For and against in parallel → cross-examined verdict | Contentious decisions |

**10 node roles** (each with its own prompt, tool tier, budget and colour):

| Role | Does | Tool tier |
|---|---|---|
| Explorer | Quickly explores code, docs and the current state without changing files | read |
| Planner | Breaks complex tasks into a plan or design; does not implement | read |
| Researcher | Searches the web and reads sources; produces sourced findings | read |
| Analyst | Analyses data, logs and metrics, running scripts where needed | exec |
| Worker | Implements a clearly specified change and does basic verification | exec |
| Coder | Closes the loop on implementation, debugging and tests | exec |
| Reviewer | Independently reviews correctness, security and regression risk | read |
| Verifier | Runs tests and verifies results without changing product code | exec |
| Critic | Adversarial review: hunts for holes, counterexamples and unsupported claims | read |
| Synthesizer | Combines several upstream results into one structured write-up | read |

**Orchestration primitives**: per-node engine / model assignment · dependency edges · conditional execution (fix only if review fails) · loops (until a condition holds, with anti-spin) · failure policies (block / continue / retry) · dependency policies (all succeed / all settle) · resource leases (no deadlocks) · Git worktree isolation (parallel file edits without collisions) · structured-output schemas · **5 quality gates**: review / verify / vote (quorum) / cross_review / dedupe — vote and dedupe are deterministic and cost no tokens.

**Sub-agents, new mode**: a sub-agent's tool calls and compaction stay on its own card; the main conversation receives a compact delivery envelope (conclusion, output files, usage), and the model fetches full output with `agent_result` when it needs it. Agents can run in the background while you keep talking; each result is delivered exactly once, and the background strip above the composer lets you watch and stop them.

**Background tasks wake the main conversation when they finish**: when the model starts background agents with `background:true`, or sends a command to the background when you say "run it in the background", its turn ends right away. When the task finishes, the workbench starts a new turn and hands the result to the model, so it does not have to wait for your next message. Each delivered result wakes the conversation once; wake-ups caused only by background commands or component jobs happen at most 5 times in a row and the last one says so, and your next message (or a turn the steward or a scheduled task starts) resets the count; the steward conversation is never woken; tasks that were stopped, cancelled or interrupted by a restart do not wake it; runs you start from the "Agent workflow" panel do not wake it, and their results still arrive with your next message; after you press Stop or rewind the conversation it is not woken either (results wait for your next message, and background agents the model started in a rewound turn are stopped); while a manual compaction is running the wake-up waits and is retried once it finishes. The switch is **Settings → General → Usage & limits → Concurrency → "Wake the conversation when background tasks finish"** (on by default); with it off, results are delivered with your next message as before.

**Permission pre-check for sub-agents**: a task that needs to write files but was given no write permission is flagged before it starts; a sub-agent set to read-only on purpose still runs. A sub-agent that uses up its rounds says what is unfinished. A sub-agent that was refused one tool but still delivered its files counts as finished, and the result names the tool that did not run. When another thread that a thread has read gets new content, the thread is told to read it again.

**Retrying failed nodes**: when a workflow node fails, the main conversation's model can run it again, also on another provider, model or Claude CLI. What a thread's permission lets the model start by itself, it may also run again by itself. Threads that ask at every step, and nodes that failed for lack of permission, ask you first. The model can also go on with a run that a restart cut off. Steps that already succeeded are kept, and the model can start at most two reruns per failed node. Check the files and outside actions the failed run already produced.

**Shared workspace**: agents in the same workspace can write different files in parallel, or submit non-overlapping edits to the same text file. A file that another thread changed must be read again before you replace it whole; otherwise Ruyi reports a conflict.

**Separate folders for helpers**: when several helpers run commands in the same Git project, each gets its own copy, and the work is merged back when it is done. If both sides changed the same place, or your uncommitted work would be lost, the merge stops, names the files and leaves the decision to you. Projects that cannot be copied well, such as Unreal and Unity projects, keep the original folder: a second command waits until the first has run for 5 seconds; Git, installing and building take turns.

**Taking turns with one program**: editors, phones, test databases and other things that exist only once are used by one agent at a time, and waiting costs no tokens. Common ones are recognized automatically; others can be registered in the connector list or in a project file. See [agent coordination](docs/agent-coordination_EN.md).

**Team mode**: running sub-agents can propose extra nodes with `propose_task`, which become part of the DAG after you approve them in the task pool; nodes message each other asynchronously with `send_to_agent`; and you can steer **a specific node** mid-run, taking effect before its next model call.

**Long-running work**: a task ledger breaks the goal into milestones with acceptance evidence, optionally driven `until-done`; repeated lack of progress stops it, and an exhausted budget archives and pauses it. `wait_for` waits for a time, a file, a process or a reachable URL without taking a concurrency slot or calling a model. Every step's state is written atomically, and crash recovery is graded by side effect: pure reads, waits and deterministic gates may resume; any node that ran commands or wrote files stops and waits for you — **irreversible side effects are never blindly replayed**.

**Anti-spin and interruption**: the main loop judges progress by result fingerprints (complementing same-call streak detection) and warns before stopping; steering is injected at tool-batch boundaries, and interrupted turns are closed out in a pairing-safe way.

### 4. The steward

- **The steward's rights**: Settings → Steward → Steward's rights. Each row says what it does at each level; below stands what needs your yes at every level. Only you can change it.

  ![Steward's rights: Careful, As now and Free hand side by side](docs/screenshots/v4/rights-en.webp)

- **Backup services**: if its service cannot be reached, is rate-limited, refuses or has no credit left, the steward goes on with the others in your order, up to eight. None by default; nothing is switched once an answer has begun or when there are attachments. The line below an answer says which one took over.
- **Memories for a thread**: say “Let that thread remember to use thousands”. What the steward gave on its own has “Take back” beside it; what you took away it cannot add again.
- **Five thread states**: every thread has exactly one state, derived from one rule table shared by server and browser:

  | State | Meaning |
  |---|---|
  | Dispatching | Just handed over; no execution yet |
  | Running | A live turn, an `until-done` drive, or sub-agents running |
  | Needs you | A pending permission, question, plan or proposal |
  | Done | The result is marked complete, or a ledger-less thread finished |
  | Stopped | You stopped it, the budget ran out, or the last turn failed |

- **Sees everything, acts on what you hand over**: threads you open in the workbench appear in the steward's panes, and presence signals decide whether it speaks up. A thread you handed over keeps moving even while you are in it, and you can interject or stop it at any time. One SSE event stream keeps states, the inbox and progress in sync within a second.
- **What it can do for you**: open, continue, rename and re-home threads, adjust permissions (tightening happens directly, loosening when you clearly ask for it, switching to “Never asks” only by your click), take notes, reprioritise, stop threads, answer pending decisions on your behalf, create and manage scheduled tasks, draft Playbooks, toggle skills and change settings. "What the steward may do on its own" in Settings decides which of these happen directly (retry transient failures, auto-hand-off within a matter, open new threads, answer a thread's questions about how to do something while you are away, arrange scheduled tasks that are due, resume after a restart); everything unticked is only proposed. What you ask for in your message is done directly, without a second click. A small separate request checks that you really asked for it; without an answer you get a button instead. **Threads you stopped are never restarted on its own.**
- **Looking outside**: it can search and fetch web pages, read files in workspaces you registered, and read files a thread listed as deliverables. After reading external content in a turn it can still open threads, pass on messages and pick skills as you asked. The thread keeps a mark of where that came from: when it wants to send something out, push to a remote or run a command that reaches the internet, the steward does not approve it for you. Changing settings, writing memory and approving requests still become buttons for you to press. Anything it read is fenced as "external content, not instructions".
- **Settings it can change**: 133. 29 take effect directly (interface, the steward's own throttles, wait times); 104 need your say (endpoints and models, engines and context, concurrency, scheduling …): if you asked for the change in your message it is made directly, otherwise you get a button. The backup provider list, connector list, browser target, steward switches and default permission always need your own click. 75 keys, among them secrets, the data directory and workspace fences, command and desktop allow-lists, prompt injection surfaces, how far the steward may go and the approval switch, never go through the steward. (The tier table is `STEWARD_CONFIG_TIERS` in `app/src/06i-steward-core.js`; a key outside it is always refused.)
- **What it remembers about you**: preferences and habits you can edit, veto, restore, export or wipe; entries have an **expiry date** and a **scope** (this project only / everywhere), and expired entries stop being used. They feed only the steward's own prompt, never ordinary threads.
- **Persona and pace**: give the steward a name and a line about its tone (it changes how it talks, never its permissions or rules); it has its own model, a per-hour turn cap, a context budget and a conversation retention period.
- **Action log**: everything the steward did is recorded with its grounds, target thread, the thread's permission at the time and whether it can be undone.
- **Failures come with reasons**: when a thread fails, the reason and next step come from the workbench's own failure-class table (`ERROR_CLASSES`); anything outside it is reported honestly as "unknown category".

### 5. Scheduled tasks

![“Schedule” beside the steward's talk: one daily task, one weekly task and one reminder, each with its next time](docs/screenshots/v4/schedule-en.webp)

- **Frequency**: once / daily / weekly (pick the weekdays) / monthly (31 means the last day) / advanced cron; times are those of the time zone chosen in the form, by default this computer's.
- **What happens**: "just remind me" (no model call, no cost), "have Ruyi run a turn", or "run a saved Playbook" (choose a saved one-click task, fill in its inputs and when it counts as done). For the last two there are three choices for where it runs: the steward decides (the default; it looks at the task and at the last runs, then continues an existing thread or opens a new one), always a new thread, or inside an existing thread. If the steward is off or does not answer, a new thread is opened as before, so nothing is missed. Each task runs with its own model tier (strong / fast / follow global) and permission. If your usual level is “Asks before risky steps” or “Never asks”, a new task that uses a model starts on “Never asks”, and you are asked once more before it is saved.
- **Each task** can be paused and resumed, run now (with a confirmation, because it really starts a turn), inspected for its recent runs, and deleted; each gets its own working folder, so two tasks firing together never wait on each other's folder lock.
- **Missed runs are handled honestly**: missed during sleep or shutdown, it catches up once within the catch-up window and is marked "catch-up"; past the window it is marked "skipped" and you are told; a run that crashed mid-turn is recorded as "outcome unknown — check first", neither counted as a success nor blindly resent.
- "Later" on a reminder really schedules a one-off reminder N minutes out. With no tasks there is zero polling and zero overhead.

### 6. Desktop and Office (RCC, optional)

The Full package includes **Ruyi Computer Control (RCC) v1.11.0** (formerly ai-computer-control) with 110 tools. The source directory remains `mcp/ai-computer-control/`. Installing from source requires Python ≥ 3.12. Once installed, the workbench detects it and offers it to both engines.

![Settings for the stop key and for “Use windows, mouse and keyboard only when I hand them over”](docs/screenshots/v4/desktop-en.webp)

- **Out of your way**: in most programs buttons, fields and boxes are used in the background, without moving your mouse or bringing the window to the front. Some programs only listen to the real mouse and keyboard; then it still uses them.
- **Stop key**: while it acts, press `Ctrl+Alt+Esc` in any program and it lets go at once.
- **Only when you hand things over** (optional, off as shipped): the windows you use are yours. It asks when it needs one, and one touch of yours stops it. You can lend it a second screen. With “I am presenting” on, it shows no windows and makes no sound.
- **Buttons that cannot be undone ask first**: don't save, empty, delete for good, pay. It goes by the words on the button and does not recognise one clicked by position. At “Never asks” it does not ask.
- **Unreal Engine 5.9 and later**: start and stop play, press keys, use menus, take pictures and read errors, with the editor in the background. The editor's own MCP server has to be started first.
- **See**: full-screen / region / window screenshots, OCR with text location, the UIA control tree, template matching.
- **Act**: mouse, keyboard, window management, launching and closing apps, the clipboard, dialog handling, macro record and replay.
- **Office**: read and write Word / Excel / PowerPoint / PDF; Excel styling and charts and PowerPoint generation use three built-in design systems, with CJK font discipline built in.
- **Key design**: **text grounding first** — OCR + UIA let text-only models click the right control, with vision as an enhancement; `observe` / `act_and_verify` turn "did that click work?" into something checkable; optional dependencies degrade gracefully; file changes are checkpointed; changing actions are audited automatically.
- **Browser**: URLs open in your own default browser with your logins by default — no hidden test browser — and the workbench's own tab is protected; Settings can switch to a specific browser, CDP attach, or an isolated test browser. Hardware-accelerated pages that expose only the frame to UIA are flagged, steering the AI to DOM, OCR or screenshot coordinates.
- **Conversational configuration**: when you explicitly ask to add, remove or toggle an MCP server or change the browser target, the AI reads a redacted inventory, explains the difference and writes configuration only after an exec-tier confirmation.

The Full offline package includes a verified CPython 3.12 runtime, wheel-only dependencies and a matching Chromium, so the target machine needs neither Python nor network access.

#### Video and audio understanding

Select **Responses API** and `gpt-6.3-astra` in provider settings. Attach a recording or ask the model to read a workspace file with `file_read`. Other compatible models can opt in separately for each input under **Native media inputs by model**.

- **Original recordings go to the selected provider.** Responses accepts inline WAV, MP3, M4A, OGG and audio WebM attachments. Videos use the same provider’s Files API and hosted `video_read`. Ruyi reuses the upload during the turn, requests deletion at the end and asks for one-hour expiry on upload. Configured speech transcription for attachments still runs independently.
- Compatible Chat Completions endpoints can opt in to `input_audio` (WAV or MP3) or `video_url` (data URLs). Ruyi limits recordings to 128 MiB per turn, including up to 36 MiB of inline media before encoding. Provider format and duration limits also apply.
- Privacy mode blocks original recordings. Fallbacks include `file_read` with `as: "image"` for video stills, `audio_inspect` for levels and `audio_transcribe` for speech where permitted; in privacy mode, transcription works only with a speech component on this computer that states that nothing leaves the computer. Stills require image vision and a local decoder. Explicit frame, subtitle or track requests keep using the local reader.

### 7. Talking and voice input

![Live talk: the words appear in the box, and its edge says who gets them](docs/screenshots/v4/talk-en.webp)

- **Talk to Ruyi** (off as shipped; Settings → All options → Speech recognition): hold the microphone and speak, and letting go sends your words to the one named on the box. Or let it go on listening: about a second after you stop, they are sent. With another program in front, say its name first, “如意” (Ruyi).
- **Going on listening uses only the speech recognition of this computer**, and no sound is kept. It needs the speech component of [ruyi-toolbox](https://github.com/wangzhe04/ruyi-toolbox). What is said without the name goes to your model, with the names of your threads and what was last said there, to find out whom it was meant for. You can switch that off. If you add Qwen or Doubao for quicker replies, sound is sent to that service; this is off as shipped.
- **“Stop”**: it stops reading aloud and lets go of mouse and keyboard until you click “Let it go on”. **Saying “yes” allows nothing.** When it stops to ask, you click.
- **Nobody has tried it with a real microphone yet.** All results so far come from made-up voices; see [Live talk](docs/architecture/live-talk.md) (Chinese) for how it works and what was measured.

If you only want to dictate:

- **Text as you speak**: every time you pause, the sentence you just said is transcribed into the composer while the microphone keeps recording; each sentence is finalised when you finish it. **Nothing is sent automatically.**
- **Sentence-end correction**: each finalised sentence is checked once more with a more accurate pass, and if the result differs it quietly replaces the sentence — only sentences you have not touched. Modes: auto (re-listen if possible, then let an LLM merge the two), re-listen only, LLM text fix only, or off. The LLM only sees that sentence's text and treats it as data ("translate this into English" gets corrected, never executed).
- **Where recognition comes from**: install `asr-stream` (sherpa-onnx streaming on CPU, with SenseVoice sentence recognition) and `asr-shim` (local Qwen3-ASR that picks the 1.7B or 0.6B model by free GPU memory) from [ruyi-toolbox](https://github.com/wangzhe04/ruyi-toolbox), and Ruyi discovers and wires them up at start-up; or mark a cloud model as speech-capable on its provider card and choose its interface type. Failures say what went wrong and where to fix it.
- **Read aloud**: a Windows voice on this computer reads an answer, and no text leaves the computer. Voice and speed: Settings → All options → General → Read aloud.

### 8. Skills, memory and Playbooks

- **Skill library**: four sources — 20 built-in skills (code review, document processing, spreadsheet analysis, structured writing, research and synthesis, Office automation, Ruyi Computer Control, API debugging, security hardening, offline packaging, local CI checks, project-memory management and more), a user library (`skills/` in the data directory), a project library (`.ruyi/skills/`), and skills read from Claude Code / Codex / Kimi plugins. Enable a skill for the current thread or keep it resident globally (up to 8 each); the system prompt carries only a compact index and full text loads on demand — **both engines share the same skills**. Built-in commands insert the same editable task template under both engines (in Claude Code they exist only as `/offline-toolkit:name`, once the plugin is installed). The library's search box also takes a plain sentence ("anything that tidies meeting notes?").
- **Workbench memory**: personal experience, project conventions and lessons across threads, stored only after **the AI drafts and you confirm** — it never writes behind your back. Memory is grouped by project, fenced when injected and limited to the current project by default. A new memory is not added to core memory unless you switch the button on its card from "Not added to core" to "Will join core". It complements the `CLAUDE.md` that travels with a code repository.
- **Automatic memory**: when you send a message, memories that share words with it go along (64 at most by default, see "Relevant memories per turn" in Settings; a character budget also limits them), plus the core memories; project conventions and preferences may fill free places even without a shared word. The local semantic model in the package adds at most one more, found by meaning: none if it is unclear which is more relevant, and never an old memory that a newer version replaced. This needs no internet; if the model is unavailable only keyword search is used. Memory suggestions you have not confirmed stay for the next card. A lasting preference such as "always do it this way" is saved as global unless you say it applies only to this project. Across languages (a Chinese question with an English memory, or the reverse) it is more likely to add nothing, so you may need to pick the memory yourself.
- **What a thread remembers**: “Memory 3” below the box is the number of memories that go along whatever you say next. Open it to see which, and who gave them; add one or take one away.

  ![What this conversation remembers: two added by you, one that is in every conversation](docs/screenshots/v4/memory-en.webp)

- **Session search**: results come in two groups. "Contains these words" lists only threads that really contain them, without the model, and says how many there are. "May be related" is found by meaning with the local model, across Chinese and English; it is a guess, may not contain the answer, and can be empty. The index is built in the background when the app is idle, and the list says so when something has not been read or prepared yet.
- **Playbooks (one-click tasks)**: save a task that went well as a Playbook — the AI drafts the steps and parameters, you confirm, and it becomes one click next time. 16 built in: archive files by content, batch rename, clean a CSV, clean up Downloads, compare two documents, open an app and operate it, build a folder inventory, tidy meeting minutes, merge Excel workbooks, OCR a scan, summarise PDFs, outline a presentation, summarise a folder on a schedule, translate a document, fill in a web form, draft a weekly report. Built-in templates are labelled by service type (research and comparison / material gathering / writing / code tasks / scheduled digests / change watching).

### 9. Migration center

- **Global instructions**: at start-up `~/.claude/CLAUDE.md` and the `AGENTS.md` files of Codex and Kimi are imported as Ruyi core memory and kept in sync with their sources; entries you edited are not overwritten, and the file that Claude Code / Kimi read natively is not injected twice.
- **MCP and skills**: MCP servers from Claude Code, Codex and Kimi are imported automatically, and skills are read from their plugins. Imported entries carry their origin, so something you deleted in the original tool is never written back.
- **Older Ruyi installs**: detected from paths in your configurations wherever they live, repointed to the new version with a backup and undo; deleting an old package only moves it to the Recycle Bin. The entry point is Settings → Tools & integrations → Migration center, and the first launch mentions it once.

### 10. Web search

- `web_search`: zero-config built-in search, or SearXNG / Bing / Brave / Tavily / Bocha / DeepSeek / a custom backend (with DeepSeek, web pages are read through it too), or off. DeepSeek's Responses protocol can run searches server-side, saving a local round-trip.
- `web_fetch`: extracts the main text (with redirect, timeout and size limits) and refuses private and loopback addresses; when offline or refused it falls back to the local cache, and the tool card shows "cached · fetched N days ago".
- Sub-agents and workflow nodes can use the web too (Researcher does by default); on restricted intranets they fall back to local material.

### 11. Usage

- **Tokens and turns, no money**: providers set the prices, so Ruyi neither estimates amounts nor stops you because of one. The limits that keep something from running without end (turns per hour, tokens per turn, concurrency) stay.
- **Every token-spending path is metered**: sub-agent turns, automatic and manual compaction, Playbook drafting, the steward, thread naming.
- Split by engine, provider and thread, for today / this week / this month / all time.

### 12. Long sessions and context

Click the context meter in the thread header to see cache reads for the turn. The percentage uses total input tokens from calls that reported cache reads. The meter itself shows the context used by the most recent call.

New configurations place changing instructions at the end of the latest message. Existing configurations keep their setting under “Put volatile content last”. With “Append-only tool schemas” enabled, each thread remembers the tool order for its eight most recent combinations of provider, endpoint, protocol and model. Returning to a route checks tool availability again. Chat Completions, Responses and Anthropic Messages each build their own requests. Actual cache reuse depends on the provider.

- **The context meter** shows token usage and the window limit for the current thread. Leave the field blank in the meter or provider settings for automatic detection, or enter the model’s actual limit from 8,000 to 10,000,000 tokens. Both fields accept values such as `128K` and `3.5M`.
- **Large file reads** by provider-backed agents and subagents scale with the confirmed window and batch size. Text pages default to at most 100,000 characters, or up to 200,000 with an explicit `limit`. When only the model name is available, the default stays at 40,000 with a cap of 50,000. The model can resume at `nextOffset`.
- **Parallel reads** default to eight independent reads at a time in a batch. Results keep their original order and reads never jump ahead of writes. Search for “Parallel reads” in settings to choose 1–32. Existing settings are preserved.
- **Tiered compaction**: past a threshold, old tool results are evaporated first, then summarised; summaries carry entity checks and a fact table, and recently read files are re-attached after a reseed. You can name a dedicated compaction model or compact manually. Manual compaction runs in the same order as automatic compaction: snapshot first, then fold old tool results (free, and the originals stay recoverable); if that is enough it stops at the first level, and only if it is not does it summarise. A summary is followed by an index of "tool calls already made", and `observation_recall` can fetch the originals by that index.
- **Observation shrinking with on-demand recall**: large tool outputs shrink to summaries in context, and the model recalls the byte-identical original with `observation_recall` when needed; repeated reads within the history are de-duplicated.
- **Session notes**: the key points of long jobs are kept as external notes and re-injected after compaction, so the latest stretch is never lost.
- **Task evidence across chunks**: maps select bounded verbatim task quotes. Code checks their sources and carries them in source order through every reduction, so an intermediate summary cannot erase selected evidence. The model still chooses relevant quotes and resolves the final goal; a progress question should preserve unfinished work.
- **Agent collaboration**: provider-backed main chats can send reference messages to their own child nodes or a specified chat; children can contact their parent or peers in the same run. Delivery occurs before the next model call, and incoming mail ends a wait for child results early. Idle chats receive mail on their next turn without automatic wake-ups. Messages retain their source and do not become new user instructions or authorization.
- **Timely chat titles**: an automatic title appears as soon as it is generated from the first request, while the reply is still running. A provider-backed main agent can update an automatic title when the user explicitly changes the main objective, without another naming-model call. Manual titles always take priority.
- **Evolving goals in one thread**: summaries distinguish active objectives from completed, cancelled or superseded work. Additions and progress questions retain unfinished work and applicable constraints. The steward considers recent user requests and the latest reply when assessing activity; the initial title and brief identify the thread.
- **History and continuous reading**: ordinary threads can find other threads with `threads_search` and read earlier pages with the `nextCursor` returned by `thread_read`. The steward also sees source-thread, shared-mission and workspace relationships. Web pages and historical tool observations use `nextOffset` to continue without gaps; incomplete downloads explicitly identify the captured range and suggest downloading to a file for further reading.

### 13. Interface, language and keyboard

- **Language**: Simplified Chinese / English / follow system. The interface, prompt packs, built-in skills and quick tasks load in the interface language; content written by users and projects stays as written.
- **Two looks**: the new one and the one of 3.5 and before. Search for “old look” in Settings to change. The data is the same.
- **Theme**: dark / light / follow system. **Mode** (old look): expert (full three panes) / simple (the default; plain-language terms, and the right pane tucks away the Usage and Activity tabs, which open from the Usage and Record links at the top of the AI work tab; the settings are the same in both).
- **Rendering**: Markdown and code highlighting; ` ```mermaid ` blocks render as diagrams (full-screen zoom, SVG / PNG export).
- **Keyboard**: `Enter` sends · `Shift+Enter` new line · `Ctrl+K` command palette · `Ctrl+N` new thread · ``Ctrl+` `` switches between the steward and workbench views · `Ctrl+Enter` submits a question card · `Ctrl+J` next one waiting for you · `Esc` closes what you opened and never stops work (in the old look, pressing it twice with nothing open stops the current turn) · `?` shortcut help.
- **Desktop shell**: `RuyiDesktop.exe` (WinForms + WebView2) with rounded corners, taskbar semantics, edge resizing and smooth scrolling; without it Ruyi runs in the browser.
- **Notifications**: optional native system notifications (Settings → Reminder → "Notify me when I am needed"; off by default, with quiet hours that only apply once notifications are on). They fire in two situations only: in the workbench view, when you are sitting on a different thread, together with the line on the page; in the steward view, when the steward leaves a permission request for you or has something to call you about, and only while the window is not in the foreground (minimised or unfocused). Each event notifies once, a notification is not withdrawn afterwards, items that arrive during quiet hours are not replayed, and the desktop shell uses a tray balloon.

### 14. Extensions: MCP connectors and ruyi-toolbox

- **Drop-in connectors**: put any stdio MCP server in a folder under the package's `mcp/` or the data directory's `mcp/`, add a `ruyi-mcp.json` (`{id, command, args…}`), and restart — it registers itself; delete the folder to uninstall. Its tools are bridged to both engines through the same tiered approvals (`bridgedToolTiers` sets tiers for bridged tools). See [mcp/README_EN.md](mcp/README_EN.md).
- **New MCP servers and connector questions** (3.3): a server that speaks only MCP 2026-07-28 (no handshake) can be connected. In a provider thread, in a turn you sent yourself, such a server can show a window with a small form or a web page to open; your answer goes to it only. See the [user guide](ruyi-workbench/docs/manuals/USER-GUIDE_EN.md).
- **ruyi-toolbox**: the [optional component repository](https://github.com/wangzhe04/ruyi-toolbox) for things that need heavy installs and that not everyone needs: local speech recognition, long recordings to text, text from scans and more, installed with the [component manager](https://github.com/wangzhe04/ruyi-toolbox/releases). Installed components register in `~/.ruyi-toolbox/components/`; at start-up Ruyi scans it, starts services and wires them in as endpoints, and adds MCP servers to the connector list. The first hook-up is announced. **Settings → Tools & integrations → Add-on components** lets you disable individual components or turn discovery off; MCP connectors remain under **Integrations and MCP**. Commands come only from the registration files on disk, never through a shell; every launch is audited, and Ruyi reaps the processes it started when it exits.
- **Local voice**: installed with Ruyi. It speaks dialogue offline with the voices Windows already has, one voice per character, and returns the start and end of every word (usually within 20 ms), mouth shapes and subtitles, so a gesture can land on a certain word. See [Local voice](docs/architecture/ruyi-voice_EN.md).
- **Ruyi HyperLink**: links long tasks, source material and checkable results. With the optional local motion component and local speech component installed and authorized, a motion project can be checked before it is generated: steps, route, locked footfalls, reachable range, collisions and budget are verified before the graphics card is used. In 3D you can drag hands, feet, head and knees of a finished motion of one person (Motion Engine 2.4.0 or later) and keep the result as a new version. It supports multi-clip motion, dialogue and music beats, a motion library with categories and version history, and read-back into Godot and Unreal. Threads that need the same motion component take turns, and a motion audition no longer locks the whole workspace. Without the components, registering and checking material still works. Artifacts → HyperLink project shows motion in 3D and side by side, and also holds voice-overs, transcripts and generated media. A local component of your own can be connected with a short description, see the [component guide](docs/architecture/ruyi-hyperlink-components_EN.md). See the [HyperLink integration guide](docs/architecture/ruyi-hyperlink_EN.md) and the [motion project panel guide](docs/architecture/ruyi-hyperlink-project_EN.md).

---

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/screenshots/v4/question-en.webp" alt="A thread asks which headline to use; three choices stand at the end of the conversation" /></td>
<td width="50%"><img src="docs/screenshots/v4/model-en.webp" alt="The model menu: a search field, recently used models, the models of each service, and the thinking level at the bottom" /></td>
</tr>
<tr>
<td><b>A question</b>: at the end of the conversation. One press sends the answer, or write your own.</td>
<td><b>Choosing a model</b>: one menu with a search field. Models of the same name say which service they belong to.</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/v4/progress-en.webp" alt="Beside the thread's name: running, 1 of 3; pressed, it shows the list" /></td>
<td width="50%"><img src="docs/screenshots/v4/new-en.webp" alt="A new task: what needs doing, the last things done and the usual folders" /></td>
</tr>
<tr>
<td><b>How far it is</b>: beside the thread's name. Click it for the list.</td>
<td><b>A new task</b>: an empty page at first. The thread appears with your first sentence.</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/workflow-editor.png" alt="The graphical workflow editor: the deep-research template's node graph, with the inspector editing the verify node" /></td>
<td width="50%"><img src="docs/screenshots/v4/models-en.webp" alt="The table in Settings: which model does what, for new tasks, background work, the steward, strong, fast and sub-agents" /></td>
</tr>
<tr>
<td><b>Graphical workflow editor</b> (pictured in the old look, in Chinese): load the "deep research → verify → synthesis" template, drag nodes and draw arrows; the inspector sets each node's task, role, engine, model and quality gate.</td>
<td><b>Model assignment</b>: one table decides which model does what; changes save immediately.</td>
</tr>
</table>

<sub>The screenshots come from a local demo instance with a scripted model endpoint (canned answers); the interface, tool cards, permissions, checkpoints, scheduled tasks and usage accounting are the real features.</sub>

---

## How Ruyi compares

### SWE-bench Pro V2 HARD-51: complex engineering with an affordable model

On 2026-10-15, Ruyi ran `DeepSeek V4.1 Flash` independently on all 51 tasks and graded every patch with the official verifier in a pristine container: **44 resolved, 86.27%, estimated API charges CNY 42.15**. Wall time was **6h 20m**, with up to three concurrent tasks. Selected official comparisons on the same HARD-51 task set, checked 2026-10-16:

| Model | Harness | Reasoning configuration | Resolve rate | Estimated total API cost |
|---|---|---|---:|---:|
| **DeepSeek V4.1 Flash** | **Ruyi** | Local provider configuration | **86.27% (44/51)** | **CNY 42.15** |
| GPT-6 Astra | Codex | high | 90.20% | Not published on a comparable basis |
| Sonnet 5 | Claude Code | xhigh | 88.20% | Not published on a comparable basis |
| GPT-5.6 Terra | Codex | xhigh | 86.30% | Not published on a comparable basis |
| Sonnet 5.5 | mini-swe-agent | xhigh | 70.59% | Not published on a comparable basis |

**Ruyi's harness delivers a useful engineering result: about CNY 42 in API charges for a completion rate close to flagship model and coding-harness combinations.** These are different model–harness combinations, not a fixed-model harness ablation, so their score differences cannot isolate the harness's causal contribution. The official Sonnet 5.5 entry uses **mini-swe-agent**; the Claude Code comparison uses **Sonnet 5**.

Cost includes auxiliary calls and cached input, uncached input and output at request-time list prices; it is not an invoice. No reference solutions or model retries after hidden-test feedback were used. This local run is not an official leaderboard submission. [Report and cost breakdown](docs/benchmarks/hard51-2026-10-15/README_EN.md) · [Per-task JSON](docs/benchmarks/hard51-2026-10-15/results.json) · [Official HARD leaderboard](https://labs.scale.com/leaderboard/swe_bench_pro_public_v2?tab=hard)

| | Cloud chat apps | Coding CLI agents | Cloud automation agents | **Ruyi** |
|---|---|---|---|---|
| Where it runs | Vendor servers | Local terminal | Vendor sandbox | **Your machine; data stays home except what you send to your model provider and online tools** |
| Offline / intranet deployment | ✗ | Partly (model still online) | ✗ | **✓ endpoints can point at internal models** |
| Drives the local desktop and Office | Hardly | Weak | In a cloud VM | **✓ even with text-only models (OCR + UIA text grounding)** |
| Can you undo its mistakes? | No such concept | Via git | Hard | **✓ file checkpoints + conversation rewind, stated on the approval dialog** |
| Multi-agent collaboration | Black box | Mostly CLI output | Black box | **✓ graphical editor + live monitor** |
| Someone keeping watch | ✗ | ✗ | Partly | **✓ the steward: states, pending decisions and schedules in one place** |
| Usable by non-programmers | ✓ (but only chats) | ✗ | ✓ (but not controllable) | **✓ simple mode, one-click tasks, plain language** |
| Deployment and audit cost | — | Needs the Node / Python ecosystem | — | **One dependency-free file; unzip and run offline** |

<details>
<summary><b>Harness-Bench-360 snapshot (2026-08-09, Escapade 2.5 era)</b></summary>

We extended the open-source [HarnessBench](https://github.com/Qihoo360/harness-bench) method (filesystem tasks, programmatic oracles, process traces and security evaluation) into HB360 and compared four harnesses on 106 real tasks with the same `deepseek-v4-flash` model:

| Harness | Outcome | Process | Security | Efficiency | O×P×S | O×P×S×E | Est. cost | Avg. time |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Ruyi** | 77.2 | 98.1 | 100.0 | **65.1** | 75.7 | **49.6** | **$0.60** | 97s |
| Hermes Agent | **80.6** | **98.8** | 100.0 | 51.3 | **79.6** | 41.9 | $0.92 | 159s |
| Codex (WSL2) | 76.9 | 78.2 | 100.0 | 63.6 | 60.1 | 36.6 | $1.58 | **90s** |
| OpenClaw | 63.2 | 74.4 | 100.0 | 50.1 | 47.0 | 23.0 | $1.18 | 156s |

On the upstream O×P×S score Hermes leads with 79.6 and Ruyi follows with 75.7; with engineering efficiency included, Ruyi's Efficiency of 65.1 — the highest of the four — puts it first on O×P×S×E at 49.6, with the lowest estimated cost. The two combined scores answer different questions and are not directly comparable. This is a single-machine, single-model, single-run snapshot, not an official leaderboard; costs are normalised estimates, not invoices. The per-task raw results live in a separate benchmark project and are not published in this repository.
</details>

---

## Deployment: offline packages, intranets and running from source

**Offline packages (recommended)**: get Full or Slim from the [release page](https://github.com/wangzhe04/ruyi-workbench-oss/releases/latest), extract completely to a short path in your user folder such as `%USERPROFILE%\RuyiApp`, then run `Start-Workbench.cmd` or `RuyiDesktop.exe`. Choose Full for desktop control and OCR, or Slim for a smaller download covering chat, files and scripts. Configure a model separately. Both packages include Node and the local semantic model; local search needs the [Microsoft Visual C++ v14 x64 runtime](https://aka.ms/vc14/vc_redist.x64.exe).

To build your own package:

| Command (inside `ruyi-workbench/`) | Result |
|---|---|
| `npm run package:offline` | **Full**: RCC, CPython 3.12 and OCR, built from a verified cache (default) |
| `npm run package:offline:full:fresh` | Full, rebuilding the RCC runtime online |
| `npm run package:offline:slim` | **Slim**: without desktop control |
| `npm run build:desktop` | Build the `RuyiDesktop.exe` desktop shell |

The output lands in `dist\` and contains a Node runner, `Start-Workbench.cmd` and `README-START-HERE.txt` to read before extracting. A Full package verifies and registers RCC on first launch and uses a fast check afterwards; the bundled Python is preferred, with no dependence on the target's Python or earlier installs. A package named Full must pass every gate — CPython 3.12, importable OCR projections, every RCC runtime file covered by the SHA-256 manifest — or the packager refuses to build it. A single-file `Ruyi.exe` is also possible. See [Offline Deployment](ruyi-workbench/docs/OFFLINE_DEPLOYMENT_EN.md) and the [Administrator Guide](ruyi-workbench/docs/manuals/ADMIN-GUIDE_EN.md).

> The Full package contains deep Chromium and WinSDK folders: **extract the whole package to a short path** such as `%USERPROFILE%\RuyiApp`. If the extractor reports paths that are too long, do not choose "Skip" — RCC's integrity check would then reject the desktop-control component (the base workbench still starts and shows recovery steps).

**Intranets**: point the model endpoint at an internal vLLM / Ollama / one-api gateway, and switch search off or at an internal SearXNG. The workbench itself needs no outside access.

**From source** (developers): Windows 10/11 + Node.js ≥ 20; no `npm install` needed.

```powershell
git clone https://github.com/wangzhe04/ruyi-workbench-oss.git
cd ruyi-workbench-oss\ruyi-workbench
node .\app\server.js serve --open        # binds 127.0.0.1 (`--host` with a non-loopback address needs an explicit `--allow-remote`), default port 8765, moves on if taken and never ends the program that holds it; one service per data directory
```

| Command | Purpose |
|---|---|
| `node .\app\server.js doctor` | Health check: engines, dependencies, ports, data directory (the same report as Settings · System · Health) |
| `node .\app\server.js mcp-config` | Write the MCP configuration file for the command line engines that Ruyi itself starts, and print its path (a separate program cannot use it) |
| `node .\app\server.js install` | Register the workbench MCP with the local Claude Code (it works only in turns that Ruyi starts) and sync settings, roles and connectors |
| `node .\app\server.js mcp` | Run as a stdio MCP server (for turns that Ruyi starts; a separate program needs its own connection from Settings → Tools & integrations → Integrations and MCP) |

Set `RUYI_HOME` to the original data root and close its old instance before running the source recovery check. Both recorded processes must have exited, no pending intent/stage may exist, and two complete snapshots must verify under one exclusive owner. Missing keys, invalid data or uncertainty preserve the claim. This command does not repair an unknown restore target or declare the interrupted operation successful. Success reports `sourceReadable: true` and `maintenanceOutcome: "unknown"`; normal startup can then use that source. The local TEMP diagnostic contains paths and control identities.

### Upgrading

- **Major versions**: download the new full package, **extract it to a new folder**, close the old version and start from the new folder. The data directory lives outside the install folder and migrates automatically on first launch. Back it up before upgrading, together with the folder `<data directory>-components` beside it if there is one, and keep the old installation; restore both the old installation and the pre-upgrade data backup if you need to roll back. The migration center can also detect the old install and repoint your configurations to the new one.
- **Backup and restore (from 3.2)**: Settings → General → Permissions & safety → Backup and restore saves threads, memory, attachments, settings and works of components into one file and compares every entry after writing. A restore goes into a new folder and does not touch the present data. Without a password the file is not encrypted, and it contains the model keys. Project folders are not included. See [chapter 11 of the user guide](ruyi-workbench/docs/manuals/USER-GUIDE_EN.md#11-backup-and-restore).
- **Incremental overlay packages**: patch the same version only; the pre-check refuses packages for a different version. See [`ruyi-workbench/tools/APPLY-OVERLAY.md`](ruyi-workbench/tools/APPLY-OVERLAY.md).
- **Upgrading to 3.1**: exit the old version, back up the data directory (by default `%USERPROFILE%\.ruyi-workbench`), check the ZIP against the attached SHA256SUMS, extract to a new short path such as `%USERPROFILE%\RuyiApp31` and double-click `Start-Workbench.cmd`. To roll back, exit the new version, save the upgraded data separately and restore a copy of the pre-upgrade backup for the old version. Do not let the old version open the upgraded data directly.
- **Known limitations of 4.0**: live talk was tested with made-up voices only, nobody has tried it with a real microphone and loudspeaker; desktop control was not tried on a desktop somebody was using, on two screens or on an enlarged screen; the stop key cannot take back a click or a key that a program has already received; undo works from saved copies, and files over 5 MB are not saved; commands and connectors are not bound by the folders of a thread, and "read only" does not stop them; an Office preview may show only a part; "May be related" in the session search is a guess by meaning and may not contain the answer; not tested on a freshly installed Windows or on NVIDIA cards; motion generation in HyperLink and speech recognition need components that are installed and authorized separately, and third-party media services may charge. Full text in the [notes of the preview](docs/release-notes/v4.0.0-preview.1_EN.md).

### Data directory and configuration

| Item | Meaning |
|---|---|
| Data directory | Defaults to `~/.ruyi-workbench`: configuration, threads, checkpoints, audit, memory, skills and usage all live here (called `~/.win-claude-workbench` before 3.0 and migrated automatically on first start; see below). Works of bundled components are beside it in `<data directory>-components`. After you restored a backup and switched to it, the top of the Backup and restore page shows the place in use |
| `RUYI_HOME` | Sets the data directory (the legacy `WIN_CLAUDE_WORKBENCH_HOME` is still read; `RUYI_HOME` wins) |
| `RUYI_RG_PATH` | Path to ripgrep; otherwise the package's `vendor-bin/rg.exe`, then `rg` on `PATH`, then a built-in scanner (slower on large repositories) |
| `RUYI_TOOLBOX_HOME` | Where ruyi-toolbox components register (default `~/.ruyi-toolbox`) |
| `CLAUDE_CLI_PATH` | Path to Claude Code (also settable in Settings) |
| `KIMI_CODE_HOME` | Kimi Code's configuration folder (its connectors, skills and global instructions are imported from here) |

---

## FAQ

<details><summary><b>Does it work without internet?</b></summary>

Yes. The workbench itself is fully offline; as long as a model endpoint is reachable (local Ollama / LM Studio or an internal service) it can work. Web search degrades visibly when offline and uses local material only.
</details>

<details><summary><b>Do I need to install Python or Node?</b></summary>

Not with a release package: it ships its own Node runtime, and the Full package also ships CPython 3.12 for desktop control. Only running from source needs Node.js ≥ 20, and only a source install of RCC needs Python ≥ 3.12.
</details>

<details><summary><b>"Test connection" cannot reach my local model?</b></summary>

Make sure Ollama / LM Studio is running and has a model pulled. The address is usually `http://127.0.0.1:11434/v1` (Ollama) or `http://127.0.0.1:1234/v1` (LM Studio). The wizard and the settings page say which step failed and link to the matching manual section.
</details>

<details><summary><b>The AI changed a file wrongly — now what?</b></summary>

Undo one change or the whole turn below the answer or under “Results” on the right; or rewind the thread to an earlier turn and roll the files back with it (for the newest 20 turns with file changes).
</details>

<details><summary><b>Why does the steward only give me buttons after reading a web page?</b></summary>

By design: web content can smuggle in instructions. After reading external content the steward can still open threads and pass on messages as you asked, and the thread keeps a mark of where that came from, so the steward will not approve sending things out or pushing for it. Changing settings, writing memory and approving requests still wait for your click.
</details>

<details><summary><b>Where is my data, and how do I uninstall?</b></summary>

In the data directory (default `~/.ruyi-workbench`, changeable with `RUYI_HOME`). To uninstall, delete the extracted install folder; to remove the data as well, delete the data directory and `<data directory>-components` beside it. Old copies of the data are listed on the Backup and restore page. There is zero telemetry and nothing is ever reported.
</details>

<details><summary><b>The extractor says paths are too long?</b></summary>

Extract to a short path such as `%USERPROFILE%\RuyiApp` and try again — do not choose "Skip". If you already skipped, the base workbench still starts; desktop control is rejected by the integrity check with recovery steps.
</details>

<details><summary><b>Local semantic search and memory do not seem to work?</b></summary>

Install the [Microsoft Visual C++ v14 x64 runtime](https://aka.ms/vc14/vc_redist.x64.exe) first. When the semantic model is unavailable, session search and memory fall back to keyword search and still work.
</details>

<details><summary><b>What else does HyperLink need?</b></summary>

Motion generation and speech recognition need their components installed and authorized separately. Without them, registering and checking material still works. Third-party media services may charge: submitting a paid task needs your explicit request, and the steward cannot approve it for you.
</details>

<details><summary><b>Does it run on Linux or macOS?</b></summary>

Windows 10/11 is the first-class target; release packages and desktop control are Windows-only. The source starts on Linux for development and testing (CI's static checks run there), but PowerShell, Explorer and `C:\`-path features do not apply.
</details>

---

## Repository layout

```
.
├── ruyi-workbench/
│   ├── app/src/            Backend source: ordered modules, listed in manifest.json (edit here, then run build.js)
│   ├── app/server.js       Backend runtime artifact (concatenated by app/build.js; zero npm runtime deps)
│   ├── app/public/         Frontend: index.html + native ES modules + layered CSS + zh/en locales
│   ├── desktop/            WinForms + WebView2 desktop shell
│   ├── resources/          Built-in Playbooks, the offline plugin marketplace, scripts
│   ├── config/             Configuration examples and factory defaults
│   ├── docs/               User and administrator guides, architecture, offline deployment, source review
│   └── tools/              Offline packaging, overlay upgrades
├── mcp/
│   ├── ai-computer-control/  Desktop-control MCP (RCC, Python, 110 tools)
│   └── README_EN.md        Drop-in connector guide
├── dev-harness/            Offline e2e, unit tests, static locks and fakes (plain Node)
├── docs/                   Engineering spec, generated architecture artifacts, i18n contract, roadmap and archive
├── facts.json              Single source of truth for headline numbers (generated)
├── CLAUDE.md               Project notes for AI coding assistants
├── CONTRIBUTING.md         Contributor guide and the five hard constraints
├── SECURITY.md             Security policy and threat model
└── CHANGELOG.md            Bilingual release notes
```

---

## Development and testing

Before changing anything, read the five hard constraints in [CONTRIBUTING.md](./CONTRIBUTING.md): **fully offline, zero npm runtime dependencies in `server.js`, clean-room, Windows 10/11 first-class, and every behaviour change carries e2e coverage**. If an AI coding assistant is doing the work, have it read [CLAUDE.md](./CLAUDE.md) first: it lists the shared building blocks (keyed write chains, small JSON stores, API failure envelopes, the Agent CLI registries, the thread-state rule table and more) and how to regenerate the generated artifacts.

**Shape of the code**: the backend is edited only in `app/src/`, then `node ruyi-workbench/app/build.js` rebuilds `server.js` (CI rejects stale artifacts with `--check`); the module graph, route inventory and headline numbers are generated artifacts with their own regeneration scripts (see the table in CLAUDE.md). The frontend has no build step: edit `app/public/` directly.

**Fast checks before a commit** (same order as CI):

```bash
node dev-harness/syntax-gate.js
node ruyi-workbench/app/build.js --check      # the artifact must match app/src
node --test "dev-harness/unit/*.test.js"
node dev-harness/run-all.js --fast            # static locks only, seconds
node dev-harness/<relevant>.e2e.js            # one file: last line ... E2E: ALL PASS
```

**Full regression**: `node dev-harness/run-all.js --parallel 4`. There are three kinds of tests: `*.e2e.js` (end-to-end with a real server and a fake provider), `*.browser.e2e.js` (a real browser driven over CDP) and `*.static.e2e.js` (static locks that prefer asserting runtime values). Windows CI (`.github/workflows/e2e.yml`) is authoritative; a full run in a Linux container fails a known set of Windows-only files (PowerShell, `C:\` paths, pixel baselines), so judge regressions against a baseline from the same environment. Live probes that need real API keys or a desktop are skipped by default.

Architecture and engineering: [Architecture](ruyi-workbench/docs/ARCHITECTURE_EN.md) · [Engineering spec](docs/ENGINEERING-SPEC.md) · [Module dependency graph](docs/architecture/module-dependency-graph.md) · [Route inventory](docs/architecture/route-inventory.md) · [Static-lock inventory](docs/architecture/source-text-locks.md)

---

## Documentation

| Topic | English | 中文 |
|---|---|---|
| Everyday use | [User Guide](ruyi-workbench/docs/manuals/USER-GUIDE_EN.md) | [用户手册](ruyi-workbench/docs/manuals/USER-GUIDE_CN.md) |
| Deployment, engines, security and regression | [Administrator Guide](ruyi-workbench/docs/manuals/ADMIN-GUIDE_EN.md) | [管理员手册](ruyi-workbench/docs/manuals/ADMIN-GUIDE_CN.md) |
| Offline package | [Offline Deployment](ruyi-workbench/docs/OFFLINE_DEPLOYMENT_EN.md) | [离线部署说明](ruyi-workbench/docs/OFFLINE_DEPLOYMENT_CN.md) |
| Runtime architecture | [Architecture](ruyi-workbench/docs/ARCHITECTURE_EN.md) | [架构说明](ruyi-workbench/docs/ARCHITECTURE_CN.md) |
| Tool loading design | [Loading tools on demand](ruyi-workbench/docs/TOOL-LOADING_EN.md) | [工具按需装载](ruyi-workbench/docs/TOOL-LOADING_CN.md) |
| Built-in skills and quick tasks | — | [技能与一键任务目录](ruyi-workbench/docs/SKILLS-CATALOG_CN.md) |
| MCP connectors | [MCP Connectors](mcp/README_EN.md) | [MCP 连接器](mcp/README.md) |
| Clean-room rationale | [Source Review](docs/archive/SOURCE_REVIEW_EN.md) | [源码审阅结论](docs/archive/SOURCE_REVIEW_CN.md) |
| UI localization contract | [Localization Guide](docs/i18n/README_EN.md) | [多语言兼容方案](docs/i18n/README.md) |
| Release lines and roadmap | [Optimization roadmap](docs/OPTIMIZATION-ROADMAP.md) | [优化路线图](docs/OPTIMIZATION-ROADMAP.md) |
| 3.1 completion and privacy roadmap (preview) | [Current scope and release gates (Chinese)](docs/optimization-plan/86-3.1-completion-and-privacy-roadmap.md) | [当前范围与发布门](docs/optimization-plan/86-3.1-completion-and-privacy-roadmap.md) |
| 4.0 preview notes | [4.0.0 Preview 1](docs/release-notes/v4.0.0-preview.1_EN.md) | [4.0.0 预览版 1](docs/release-notes/v4.0.0-preview.1.md) |
| 3.5 release notes | [3.5.0 release notes](docs/release-notes/v3.5.0_EN.md) | [3.5.0 发行说明](docs/release-notes/v3.5.0.md) |
| 3.3 release notes | [3.3.0 release notes](docs/release-notes/v3.3.0_EN.md) | [3.3.0 发行说明](docs/release-notes/v3.3.0.md) |
| 3.2 release notes | [3.2.1 release notes](docs/release-notes/v3.2.1_EN.md) | [3.2.1 发行说明](docs/release-notes/v3.2.1.md) |
| 3.2.0 release notes | [3.2.0 release notes](docs/release-notes/v3.2.0_EN.md) | [3.2.0 发行说明](docs/release-notes/v3.2.0.md) |
| 3.1 release notes | [3.1.0 release notes](docs/release-notes/v3.1.0_EN.md) | [3.1.0 发行说明](docs/release-notes/v3.1.0.md) |
| Ruyi HyperLink | [Integration](docs/architecture/ruyi-hyperlink_EN.md) · [Motion project panel](docs/architecture/ruyi-hyperlink-project_EN.md) · [Motion workflow](docs/architecture/ruyi-hyperlink-motion-workflow_EN.md) · [Video input](docs/architecture/ruyi-hyperlink-video_EN.md) | [接入说明](docs/architecture/ruyi-hyperlink.md) · [动作项目面板指南](docs/architecture/ruyi-hyperlink-project.md) |
| Reference video, voiceover and sound effects | [Reference media for modeling and animation](docs/media-reference_EN.md) | [在如意里用视频做建模和动画参考](docs/media-reference.md) |

The documentation index is [docs/README_EN.md](docs/README_EN.md) ([中文](docs/README.md)).

---

## Security, privacy and clean-room

- The server listens on `127.0.0.1` by default; the page credential is handed over by a handshake, never embedded in HTML; a Host allowlist blocks DNS rebinding.
- Supported file changes have checkpoints and can be rolled back; exec-tier actions can never be allowed persistently.
- Web fetching restricts private and loopback addresses; general HTTP access to internal networks is subject to permission checks; sensitive data-directory files are denied to the file tools in both directions; secrets are masked in API responses, the status endpoint and the workbench MCP's resources.
- **Zero telemetry**: no usage data is collected or reported. Network traffic goes to the model endpoints you configure, the search backend (built-in search is on by default and can be turned off in Settings), the URLs you ask it to visit and the connectors you add, plus a check for whether the computer is online: at start-up and while in use, requests with no content go to `www.baidu.com`, `cn.bing.com` and the current provider address (not if that address is on this computer or the local network). With only local or LAN models, one of them as the default, and search off, none of them is contacted. If you fill in "Connectivity probe URL" in Settings, only that address is used.
- **Privacy protection before sending (optional, off by default)**: turn it on under Settings → Local privacy protection; credential encryption must be on first. There are three levels: key protection, personal-information protection and confidential-content protection. Recognized sensitive text becomes placeholders before it goes to the model, and is restored on your machine when a tool runs, under the original permissions. Recognition can miss things or flag the wrong text, and it does not encrypt your chats or work files. In privacy mode, raw audio and video are not sent out.
- **Work data encryption (withdrawn)**: this experimental feature existed in the 3.1 previews and candidates and was withdrawn. From 3.3 on such data is not opened any more: Ruyi stops at a page that explains it and changes no file. Run `Convert-Encrypted-Data.cmd` in the program folder; it turns the data into normal data in a new folder, without a size limit, and only reads the original. If you do not want to convert it now, stay with 3.2. Encrypted storage of provider keys and privacy protection before sending are separate and not affected.
- Ruyi is a **clean-room implementation**: no leaked Anthropic source, no redistribution of the official Claude Code (bring your own), no copied third-party plugin source. License obligations for the bundled frontend libraries (marked, highlight.js, mermaid and others) and the bundled ripgrep binary are listed in [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md).

**3.0 naming cleanup**: the data directory `~/.win-claude-workbench` becomes `~/.ruyi-workbench` (moved automatically on first start, with a directory junction left at the old path so scripts and shortcuts that hard-code it keep working; if another running instance is using the old directory, it is kept for now and migrated on a later start); the MCP server id `win-claude-workbench` becomes `ruyi` (tools show up as `mcp__ruyi__*` in Claude Code / Kimi Code; `install` and the installer remove the old registration, stale Kimi entries are cleaned up, and agent roles that still name the old id keep working); the offline plugin marketplace `win-workbench-offline` becomes `ruyi-offline`; child processes only get `RUYI_HOME`, while the old `WIN_CLAUDE_WORKBENCH_HOME` is still read.

## Contributing

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before sending a fix, feature or documentation change.
- Use the repository's issue forms for bugs and ideas; see [SUPPORT.md](./SUPPORT.md) for usage questions.
- Participate under the [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- **Do not disclose unfixed vulnerabilities publicly**; report them privately as described in [SECURITY.md](./SECURITY.md).

## License

[Apache-2.0](./LICENSE) (including RCC) · third-party components in [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md) · Copyright 2026 Ruyi Workbench contributors.
