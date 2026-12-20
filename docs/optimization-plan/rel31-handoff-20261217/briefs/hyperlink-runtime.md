# Task hyperlink-runtime
Worktree: E:\Claude\worktrees\ruyi-31-hyperlink-fixes (branch rel31/hyperlink-fixes, based on 66cd6592 = tip of codex/ruyi-hyperlink)

The Ruyi HyperLink feature (commits c0e2bf27, 41ab6595, 66cd6592 on top of bfde437e; design docs docs/architecture/ruyi-hyperlink.md
and ruyi-hyperlink-video.md) is going into the 3.1.0 formal release. An independent review + adversarial verification CONFIRMED the
runtime findings below. The full text of every finding (problem, scenario, evidence incl. reproduction steps, suggested fix) is in
E:\Claude\worktrees\_rel31-briefs\hl\review.json (array of {dimension, review.findings[], verdicts.verdicts[]}) — read the entries
for the ids listed here. Fix each one, with a test that fails on the old code. A parallel task in another worktree fixes the
release-gate findings (frontend-tests-release-01..07, 09, 10: i18n mirrors, schema budget, port audit, facts, CSS hash, en terms, tool
verbs, plurals) — do NOT work on those; keep your diff to runtime code + tests + the two architecture docs.

Must fix (major):
- concurrency-integration-1: HyperLink waits (rlinkWait default 120 s, up to 300 s) run inside a workspace-wide WRITE lease because
  inferToolResources (06g-resource-leases.js ~:490-495, 503-508, 562-566) skips tool_invoke_* targets containing '__' and bridged
  kimodo tools fall to the fail-closed rule. kimodo_status/kimodo_cancel/kimodo_info must take no workspace lease; heavy jobs take only
  toolbox-compute; motion_editor_import a scoped editor-project resource; the tool_invoke_* proxy route must resolve the bridged target
  and get the same specs (or RuyiHyperLink.call acquires/releases its own). Never hold a lease while only polling. e2e: a sibling
  group's file_read / file_write in the same workspace is not blocked during an rlinkWait. Note: another fix (lease-concurrency, on
  the 3.1 base) is changing 06g/f8ce8123 shared workspace tool leases concurrently — keep your 06g change minimal and focused on the
  classification of toolbox-kimodo/bridged targets so the later merge is easy.
- media-video-protocol-1: the fallback for prepared original videos (10-context-governance.js ~:764, 12-tool-dispatch, 07-autonomy
  ~:1959-1969 retry path) was switched from 'overview' (seek-based) to 'adaptive' (decodes the whole file twice, refuses >6000 frames,
  must fit the fixed 30 s helper budget) — exactly the long/large clips that trigger the fallback now get no stills. Restore overview
  for both fallbacks (provider rejection and native downgrade), or use adaptive only when estimated frames/resolution fit the scan
  budget, else overview. In file_read's description recommend adaptive only for short clips/windows.
- security-privacy-2 (verifier raised to major) + frontend-tests-release-08: the new durable store <dataRoot>/hyperlink/<projectKey>/ is
  a hand-written JSON store, not registered in dev-harness/durable-state-inventory.js nor the encryption census
  (encrypted-storage-freeze.js); work-data encryption migration (01ad) classifies its files as raw and copies plaintext into the
  encrypted generation, contradicting the doc. Register it (inventory + census), and either give it a migration codec or classify it
  as excluded/regenerable so migration leaves it in the superseded root (which hygiene already reports); make one bad receipt not
  disable the whole project (quarantine/skip like DurableJsonStore); fix the doc. Prefer DurableJsonStore where it fits the access
  pattern; if the revision chain needs exclusive create, see next item.
Should fix (minor, cheap):
- security-privacy-1 / concurrency-integration-5: hard-link selection writer (04k ~:752-760) — writeFile(temp,wx)+link+unlink with the
  unlink error swallowed leaves nlink=2 pairs that make read() (nlink!==1 → throw) fail for the whole track/project and block
  work-data hygiene + encryption migration (tmp name doesn't match the product leftover pattern \.\d{1,10}\.[a-f0-9]{8}\.tmp$ in
  01aa:569). Use exclusive create of the destination (open(dest,'wx') + write + fsync, no hard link) or the product's staging name
  pattern; never report ok when the head is not cleanly published; tolerate/sweep stale staging on next select.
- security-privacy-3: project key = sha(real.toLowerCase()) on win32 merges case-sensitive directories (fsutil setCaseSensitiveInfo).
  realpath already gives canonical case — key on it without lower-casing (keep compatibility: if an existing lower-cased key dir exists
  for the same workspace, migrate or read it; justify the choice).
- concurrency-integration-2: on the proxy route (tool_invoke_exec with toolbox_kimodo__* target) the HyperLink wait gets no abort signal
  and no recheck (09-workflow ~:3876 INTERRUPTIBLE_NATIVE_TOOLS). Make the wait interruptible (stop/steer) on every route.
- concurrency-integration-3: register the kimodo_status resume poll with the identical-call loop guard as a polling tool
  (07-autonomy LOOP_POLLING_TOOLS / loopWarnOnly), including the toolbox_kimodo__ and tool_invoke_exec forms.
- concurrency-integration-4: a pending submission is recorded as step.ok=false and printed as [失败] in the crash-resume "already done,
  do not repeat" list (09b-replan-ledger ~:31-36) — record/print it as pending with its job id so the model resumes instead of
  resubmitting or treating it as failed.
- concurrency-integration-6: the write-ahead 'submitting' receipt is saved before the final pre-submit checks (abort, authorize/recheck);
  if those fail no RPC is sent but the receipt stays 'submitting'. Move the receipt after the checks, or mark it abandoned on failure.
- media-video-protocol-2: timeline's suggested video file_read uses adaptive over the whole source even for a short inMs/outMs slice —
  suggest a windowed read (startMs/endMs or overview) for the slice.
- media-video-protocol-3: RuyiHyperLink.asset video regex misses .m4v (04k ~:385) — accept it like every other video path.

Run at least: syntax gate, build --check, node dev-harness/module-dependency-graph.js --check (or --write if your change alters
cross-module refs), the hyperlink unit tests (dev-harness/unit/rlink-*.test.js, media-video-sampling, media-local-python-startup),
dev-harness/ruyi-hyperlink.e2e.js, ruyi-hyperlink-editors.e2e.js, toolbox-discovery.e2e.js, agent-resource-wait-stop.e2e.js,
native-recordings.e2e.js, protected-document-video.e2e.js, plus every e2e covering resource leases (grep dev-harness for
inferToolResources / workspace lease / resource-lease) and the work-data migration/hygiene tests you touch, and the durable-state
inventory and encryption census locks. Use E:\Claude\worktrees\_rel31-briefs\run-e2e-isolated.js to run e2e files with run-all's
isolation: node E:\Claude\worktrees\_rel31-briefs\run-e2e-isolated.js <worktree> <outDir under %TEMP%> <files...>.
