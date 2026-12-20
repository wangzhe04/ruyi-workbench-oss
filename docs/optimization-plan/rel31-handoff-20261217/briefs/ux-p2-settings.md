# Task ux-p2-settings
Worktree: E:\Claude\worktrees\ruyi-31-ux-p2-settings

P2 UX defects found in a live walkthrough of Ruyi 3.1 (codex/media-reference @ bfde437e). Full report:
E:\Claude\worktrees\_rel31-briefs\ux-walk-report.md (rows #13, #16, #17, #22, #24); screenshots/logs under
C:\Users\87179\AppData\Local\Temp\ruyi-ux-walk\ (shots\, settings-english.json = scan of English residue in Settings,
run1\console.jsonl). Confirm each against the code, then fix. New/changed UI strings go into BOTH
ruyi-workbench/app/public/locales/{zh-CN,en-US}.json and docs/i18n/locales/{zh-CN,en-US}.json.

Items:
- #16 Settings → Model providers: editing Base URL and closing Settings without saving gives no prompt; the unsaved draft stays in memory
  and is shown as if current when reopened; the dirty dot stays even after reverting the value; the Save button is below the first screen.
  Fix: on close with a dirty provider draft, ask (save / discard / keep editing) using the app's existing in-app dialog helper if any;
  discard resets providersDraft to the saved state; dirty state is recomputed by value comparison so reverting clears it.
  provider-settings.js (providersDraft), modal.js close logic. Keep the save bar reachable (sticky footer like other sections).
- #17 zh-CN UI mixes English/developer terms. Fix the user-facing ones in zh-CN locale values (not keys): Ctrl+K palette 「打开 Providers 设置」
  and tags export/import/template/memory/engine/session; denied card 「denied by user」; status strip 「要不要允许 powershell_run」 (show the
  tool's display name if one exists); Settings 「+ 添加 Provider」「Provider 默认价」; MCP page 「legacy transport;新建连接器优先 streamable-HTTP」
  (keep protocol names but explain in Chinese); crew canvas node badge 「Provider」 and a finished node showing 「迭代 1/100」 with an almost
  empty progress bar (show completion instead). Add the missing key provider.preset.local.label (console warning; util.js:278
  presetDisplayLabel). Use settings-english.json for the full residue list; fix what is clearly user-facing copy; leave CLI flags like
  --max-turns visible but add Chinese text. Workflow-editor role names/labels (agent-workflows.js) are owned by another agent — skip those.
- #24a Steward 「事项待决」: after all items are handled the title says 「0 项待决」 but handled rows remain listed with disabled buttons. Either
  remove handled rows or group them under a collapsed "已处理" heading. (Another agent is changing how decision rows are labelled in
  steward decisions UI — coordinate by keeping your change to the list/heading logic only; if the file is the same, keep the diff minimal.)
- #24b GET /api/agent-roles takes ~15 s when the Claude CLI is installed because opening the Agent roles page synchronously syncs Claude's
  --agents. Make the page render from cached/local data immediately and refresh the CLI-synced part in the background (or with a bounded
  timeout and a visible "syncing" state). Find the route via docs/architecture/route-inventory.json; add a test with a fake slow CLI.
- #13 Thread 「⋯」 menu on an idle thread still offers 「停止」; clicking it leaves 「最近一次停止请求：当前没有正在运行的任务」 on the card forever.
  Hide/disable Stop when the thread has no running turn; 「优先」 vs 「置顶」 need a one-line tooltip explaining the difference.
  steward-board.js thread actions. (Another agent edits steward card head/state display in the same area; keep the diff to the menu.)
- #22 Steward right drawer: 「它最后说」 shows raw Markdown; 「权限 · 模型 · 引擎」 shows labels without values. Render the last message with the
  app's existing safe markdown renderer (the same one chat uses — never innerHTML of raw model text) and fill in the values.
  steward-drawer.js renderLastSay.
Do NOT bump the version string (3.1.0-preview.2) — the maintainer does that at release.

Tests: per fix, a unit/static/browser test that fails on the old code (grep dev-harness for provider-settings, settings-catalog,
steward-drawer, steward-board, agent-roles). Run i18n locks and the settings/steward browser e2e files you touched.
