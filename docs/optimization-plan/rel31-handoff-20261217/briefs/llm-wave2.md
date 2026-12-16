# Task llm-wave2
Worktree: E:\Claude\worktrees\ruyi-31-llm-wave2

Modernize three context/turn settings that were tuned for 2026-08 era models (64K–200K windows, weaker instruction following) and are
now stale for 1M-window frontier models. Background audit (rows 3, 4, 7): E:\Claude\worktrees\_rel31-briefs\llm-settings-audit.md —
read it first. Note: other fixes already merged/being merged touch 10-context-governance.js (local endpoints are no longer uplifted to
1M; small-window tool-result caps; Claude summary max_tokens; aux calls no longer inherit xhigh effort; temperature on reasoning models).
Your worktree is based on a tree that contains those merges — do not undo them; build on the same window-resolution helpers they use
(the effective context window of the session's model as resolved by 10-context-governance.js — NOT a raw "1M default" for unknown or
local endpoints).

Changes:
1. Single-shot summary cap (01-config summarySingleShotMaxTokensV1=32768; singleShotCap rule {32768, 8192–131072}; 10-context-governance
   ~:2771 forces chunking above the cap, ~24K per chunk). Default to "auto": for a known or probed large window use
   clamp(window×0.15, 32K, 256K); small windows and local endpoints stay 32K. If the single-shot input exceeds 128K, widen the summary
   call timeout accordingly (remote timeout is currently 180 s). An explicit user value still wins. Keep the existing "over-window 400 →
   fall back to chunking" safety net. Update the stale settings copy (index.html ~:2093-2099 calls it an experimental switch / 22-S0
   baseline) in both locales.
2. Reseed tail after compaction (summary.reseedTailMaxTokens=16000, used as min(16K, budget×0.5) ~10:3712; also l1ProtectMaxTokens 32000,
   reattachMaxTokens 8000). Scale with the window: tail cap = max(16K, window×8%) capped at ~128K; scale l1Protect and reattach by the same
   proportion with sensible caps. Small windows remain bounded by the existing ×0.5-of-budget term (must not grow for ≤200K windows).
3. O3 artifact self-check (09-workflow ~:4051-4066): today a very broad trigger regex plus any file write adds a full-context extra call,
   and the self-check prompt is PERSISTED into providerHistory as a user message. Add a setting (default "auto") tiered by model: on for
   fast/unknown/local models, off for strong models (reuse whatever model-strength tier helper exists — grep for tier/strong in 05/10/09,
   e.g. agentAutoModelTiering or provider tier hints; if none is reliable, gate on the context window ≥ 400K plus a known frontier
   model-name family table kept next to the existing context-window table). Make the self-check prompt request-only (not persisted to
   history). Settings UI + both locales.

Tests to keep green / extend (from the audit): summary-single-shot.e2e (U4–U6b), runtime-optimization.static (:30/:34),
unit/steward-config-tier, summary-parallel-cap, context-compact-v2 (:134), context-governance.e2e (:124), unit/reseed-tail-units,
unit/compaction-bughunt, self-check.e2e, provider-turnloop-hardening.e2e, progress-events.static. Add tests that pin: 1M window →
larger single-shot cap and larger tail; 128K and local windows → unchanged; strong model → no self-check call and nothing persisted;
fast model → self-check still happens and is not persisted. Use fake providers only.
If a settings key is added, register it wherever settings keys are enumerated (settings catalog, config normalization, durable-state
inventory if relevant) — the static locks will tell you.
