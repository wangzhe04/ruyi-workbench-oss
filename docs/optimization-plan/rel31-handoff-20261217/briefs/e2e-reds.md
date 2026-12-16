# Task e2e-reds
Worktree: E:\Claude\worktrees\ruyi-31-e2e-reds (branch rel31/e2e-reds, based on codex/media-reference HEAD bfde437e)

Goal: make every e2e file below pass on the current tree, for the right reason. For each file decide, with evidence, whether the
failure is (a) a real product bug, which you fix in ruyi-workbench/app/src (or public/), or (b) a stale test/lock that no longer
matches intended behaviour, which you update so it still pins the intended behaviour. Never weaken a test into a no-op: an updated
assertion must still fail if the behaviour it guards regresses. Read the commit that changed the behaviour (git log -S / git log -p on
the relevant symbol) and its intent before choosing (b). Record your verdict per file in your report.

Evidence collected so far (isolated serial run with a per-test fixture home, same as run-all):

Already failing at tag v3.1.0-preview.2 (pre-existing; preview 2 only ran 12 e2e groups so these slipped through):
1. dev-harness/adversarial-w21.e2e.js — crashes: `ReferenceError: AGENT_LIMITS is not defined` inside normalizeAgentWorkflow, which the
   test extracts with `new Function` from server.js (blockB = 'function normalizeWorkflowCondition(' .. 'function projectAgentWorkflowsFile(').
   AGENT_LIMITS lives in 00-boot.js (added by f9181627c). Likely stale extraction; prefer making the test inject the runtime value
   (require server.js exports if available, or extract the AGENT_LIMITS const too). CLAUDE.md: static locks should prefer runtime values
   and use dev-harness/lib/source-slice.js helpers instead of hand-written slicing.
2. dev-harness/agent-parent-heartbeat.e2e.js — FAIL "child stream emits throttled parent-visible activity" and "workflow succeeds after the
   long active stream" (the other 7 checks pass). Determine whether throttled parent-visible activity from a child stream is still emitted
   (product regression vs. changed event name/shape).
3. dev-harness/harness-friction.e2e.js — FAIL S3 "排在前面的未装载命中给 full 骨架(全部参数、不截断)": the full skeleton for the top
   unloaded hit is now truncated (descriptions cut with "…" and "…(+8)" more params). Decide whether the skeleton budget change was
   intentional (then update the test to pin the new contract precisely, e.g. "all required params present, no truncation of names") or
   a bug (then restore the full skeleton for the top hits).
4. dev-harness/wait-primitive.e2e.js — FAIL "S reducer 就绪 wait 节点单列 toArm". Likely a source-shape lock on the workflow reducer that
   no longer matches after the crew/parallel-workflow refactors; confirm the runtime behaviour (ready wait nodes are armed separately and
   not launched as agents) and re-pin it, ideally by exercising the reducer at runtime.

New since preview 2 (introduced by the last 5 commits a0541aa9..bfde437e, especially f8ce8123 "reduce Gemma fallbacks and let managed
turns share workspace tool leases"):
5. dev-harness/subagent-net-tools.e2e.js — FAIL "③ 所有层级都收集桥接工具" and "④ Claude 完整外部 MCP 仍仅 exec 且未 capped 时生成,加密策略只会进一步收窄".
   Source locks on runSubAgentCore; check whether the semantics still hold after f8ce8123 and re-pin.
6. dev-harness/memory-preflight-snapshot.e2e.js — FAIL "L1a cold send costs 24 ms, queries 0, foreground documents 0". The test expects
   exactly 1 foreground query encode on a cold document cache; now 0. L1b (keyword baseline + fallback receipt) passes. If f8ce8123
   deliberately skips the query encode when documents are cold, update L1a to pin the new contract (0 foreground document encodes,
   fast, receipt says why); otherwise fix the product.

Work-data (slow, browser/maintenance) — baseline result pending; check
C:\Users\87179\AppData\Local\Temp\claude\f59ba551ad10d7f0\78b50a4c-6827-424b-93b9-733936885c39\scratchpad\base8.txt (lines for these two
files appear when the baseline run finishes; PASS there means it is new since preview 2):
7. dev-harness/work-data-production-maintenance.e2e.js — TIMEOUT at 300 s (last progress line: WORK-DATA-SUCCESSOR-PROGRESS phase
   "verify-backup", state "handoff"). Find out whether it hangs or is just slow under load; run it alone with a longer timeout first.
8. dev-harness/work-data-production-restore-encrypted.browser.e2e.js — assertion failure at dev-harness/work-data-production-restore.e2e.js:580.

How to run one e2e file with the same isolation as run-all (do NOT use run-all.js: its unit gate is load-sensitive on this busy machine):
  node C:\Users\87179\AppData\Local\Temp\claude\f59ba551ad10d7f0\78b50a4c-6827-424b-93b9-733936885c39\scratchpad\run-e2e-isolated.js E:/Claude/worktrees/ruyi-31-e2e-reds <outDir under C:\Users\87179\AppData\Local\Temp\> <file1.e2e.js> [file2 ...]
  (env E2E_TIMEOUT_MS to raise the per-file timeout; per-file logs and summary.json land in outDir.)
A read-only checkout of the preview 2 tag is at E:\Claude\worktrees\ruyi-31-baseline-p2 for comparison (do not edit it).

Other agents are fixing unrelated product areas in their own worktrees (workspace leases, steward scope, delete gate, wizard refresh,
scheduler outcome, media, etc.). Stay within the files needed for these 8 tests; if a real product fix would touch lease/scheduler code
(05/06/13 modules around workspace tool leases), describe it in openConcerns instead of making a large change.
