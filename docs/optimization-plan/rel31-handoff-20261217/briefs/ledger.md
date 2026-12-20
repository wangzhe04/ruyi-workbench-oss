# 3.1 release ledger (session 2026-12-15)

Base: codex/media-reference bfde437e (== origin). master = 3.0.2 eb6dc7f5.

## Baselines
- unit: 6331 pass / 0 fail / 30 skip (concurrent overlap: migration-center-w1-fixes red once, 3/3 alone)
- static: 100/100 exit 0
- full e2e --parallel 6: running (full-run-1.txt)

## Findings
| id | src | sev | status | worktree |
|---|---|---|---|---|
| S1 steward matcher: negations -> required MCP | review d5648f98 | HIGH confirmed | fixing (wf fix-review-loop) | ruyi-31-steward-scope |
| S2 claude CLI node MCP usage not counted -> reminder may repeat side effects | review | MED plausible | fixing w/ S1 | ruyi-31-steward-scope |
| S3 scheduler empty_reply after side effects = failed; tool_loop = succeeded | review bfde437e | MED confirmed | fixing | ruyi-31-scheduler-outcome |
| S4 matcher partial parses (除…以外, 不用…也可以, 不用技能也能做) | review | LOW confirmed | fixing w/ S1 | ruyi-31-steward-scope |
| S5 CLI engine switch (kimi / claude full mode) ignores session.mcpServers | review | LOW plausible | deferred? | - |
| W1 workflow editor new-blank/edit-selected overwrite draft | RC2 known limit | MED | fixing (sonnet) | ruyi-31-wf-editor |
| W2-4 run record id only / same-role same name / notify but chat waiting | RC2 known limit | ? | sonnet triage | ruyi-31-wf-editor |
| L8 temperature 400 on reasoning models | llm audit #8 | MED | fixing | ruyi-31-llm-aux-calls |
| L6 aux calls inherit xhigh effort -> 60s timeouts | llm audit #6 | MED | fixing | ruyi-31-llm-aux-calls |
| L2 Claude non-stream summary max_tokens 8192 | llm audit #2 | MED | fixing | ruyi-31-llm-aux-calls |
| L11 stale UI (interleaved beta, opus-4-8 placeholder, comment) | llm audit #11 | LOW | fixing | ruyi-31-llm-aux-calls |
| L1 local endpoints uplifted to 1M, silent truncation | llm audit #1 | MED-HIGH | fixing | ruyi-31-local-window |
| L5 tool-result caps too big for small windows | llm audit #5 | MED | fixing (small side only) | ruyi-31-local-window |
| L3/L4/L7 single-shot cap, reseed tail, self-check tiering | llm audit | improvement | wave 2 after merge | - |
| L9/L10 vision auto, project memory cap | llm audit | improvement | propose 3.1.x | - |
| M1-9 media: hardlink on exFAT, Gemini 302, steward approves paid gen, quota refund, anthropic auth hdr, sora duration, jpeg EOI, motion rm, webBusy exit | review a0541aa9 | MED/LOW | fixing | ruyi-31-media-fixes |
| G1-5 lease: cross-session stale overwrite (HIGH), no heartbeat while waiting lease (HIGH), steward over-lock, parked HOL, lost wake | review f8ce8123+75d47dd2 | HIGH | fixing | ruyi-31-lease-concurrency |
| E2E 22 red in full run (651/22/8 flaky) under heavy load; quick-fail ones look deterministic | full run | ? | serial rerun b4mwjjp96 | - |
| T session missing empty provider body -> .corrupt | triage 150 | should-fix | fixing | ruyi-31-session-missing-body |
| T privacy footer + trial preview leaks placeholders | triage 151 | should-fix | fixing | ruyi-31-privacy-settings-ux |
| T gemma first-start unavailable + abort kills shared worker | triage 151 + review | should-fix | fixing | ruyi-31-semantic-first-start |
| T /api/playbooks blocks ~20s | triage 151 | should-fix | fixing | ruyi-31-playbooks-nonblocking |
| T zip completeness gate, ACC import retry, baseline-tag | triage 151/rc2 | should-fix(tooling) | fixing | ruyi-31-release-tooling |
| R release gates: full SR8 on frozen tree, M4 frozen pkg recheck, P0/M2 rerun, clean VM VC, upgrade from 3.0.3/preview2 | triage | release-process | at freeze (user/package) | - |
## UX walk (bfde437e, 24 items) -> batch wf_d6a8c28c-ba8
| U1 P0 smart-auto single-file delete not asked (+ wizard disclose steward delegation; default kept = user decision) | ruyi-31-auto-delete-gate |
| U2 P0 wizard finish -> steward still "no model" until reload; P1 home dir kept full perms; path tail truncation; P2 step4 model input | ruyi-31-wizard-refresh |
| U3 P1 steward card head stale; 4 inconsistent states after multistep; rail grouping stale lastTurn; drawer raw md | ruyi-31-steward-state-display |
| U4 P1 search continuation 409 destination_changed clears results | ruyi-31-search-continuation |
| U5 P1 decisions list raw ids/json, no risk warning, same-style buttons, handled items linger | ruyi-31-steward-decisions-ui |
| U10/U14b workflow editor 1280x720 footer overlap, builtin delete confirm order -> given to wf-editor agent |
| LATER P2: #11 interject placement, #12 abort mark, #13 stop on idle, #14 delete confirm w/o name, #15 diff popup title, #16 provider unsaved draft on close, #17 zh/en mix + missing key provider.preset.local.label, #18 proxy tool row name, #20 Ctrl+K engine switch to Claude Code w/o confirm (cost!), #21 waiting-permission red status, #23 thread head truncation, #24 agent-roles 15s, version string |
