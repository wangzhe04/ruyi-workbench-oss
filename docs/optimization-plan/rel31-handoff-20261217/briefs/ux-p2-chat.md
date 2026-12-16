# Task ux-p2-chat
Worktree: E:\Claude\worktrees\ruyi-31-ux-p2-chat

P2 UX defects found in a live walkthrough of Ruyi 3.1 (codex/media-reference @ bfde437e, Windows 11, fake OpenAI-compatible provider).
The full walkthrough report is E:\Claude\worktrees\_rel31-briefs\ux-walk-report.md (rows #11–#24); screenshots and logs referenced there
are under C:\Users\87179\AppData\Local\Temp\ruyi-ux-walk\ (shots\, run1\console.jsonl, run1\provider-requests.jsonl). Read the rows
first, confirm each defect against the code, then fix. Keep each fix small and local; the frontend has no framework and no build.
New/changed UI strings go into BOTH ruyi-workbench/app/public/locales/{zh-CN,en-US}.json and docs/i18n/locales/{zh-CN,en-US}.json.

Items (in priority order):
- #20 Ctrl+K command palette switches the current thread's engine (e.g. to a locally auto-detected Claude Code that the user never
  configured) with no confirmation; the next message then runs a real CLI and can cost money. Fix: when the palette action would switch to an
  engine/provider different from the current one, ask for confirmation naming the target (reuse the app's existing in-app confirm dialog
  helper if one exists rather than window.confirm; grep for an existing confirmDialog/askConfirm helper), or route it through the same path
  the engine picker uses if that path already confirms. Look in navigation-controls.js / the palette module.
- #11 Interjection (插话): the interjection bubble is pinned after the chunk where it was typed and labelled 「✓ 已注入」 although the model only
  received it after the whole stream finished (next request); the reply to the interjection is concatenated into the same bubble with no
  separator, and 「插话队列 · 1」 still shows. Fix the label so it is truthful (queued → delivered when the follow-up request actually carries
  it), visually separate the follow-up answer, and clear the queue badge when delivered. chat-stream-runtime.js, prompt-queue.js. Do not change
  the server's steer semantics; check dev-harness tests for interject/steer (grep 'steer' 'interject' 插话) and keep them green.
- #12 A stopped (aborted) streaming answer has no persistent "interrupted" mark once the toast disappears. Add a small localized marker on the
  truncated message (finalize aborted branch in chat-stream-runtime.js); it must also render for a reloaded session if the stored message
  carries an aborted flag (check what the server persists; if nothing is persisted, the live-only marker is acceptable — say so).
- #21 While a turn is waiting for the user's permission decision ("稍后处理"), the status strip turns red and says 「已 24s 没有新输出」 as if
  stuck. When the turn is waiting on a permission/decision, show a neutral "waiting for your decision" state instead of the stall warning.
  run-health.js / turn-activity.js.
- #15 "本轮变更 → 查看改动" popup window has an empty title (about:blank) because artifact-changes.js (~:325-336) calls head.replaceChildren
  before reading popupDocument.title. Fix the order so the title is set; also give the bottom button some spacing.
- #18 A tool row for a proxied call (tool_invoke_edit / tool_invoke_read / tool_invoke_exec) shows only 「调用工具 · 0.0s」. Show the
  proxied tool name (arguments.name) and its main target (path) like a direct call would. turn-narrative.js / tool-runtime.js name mapping.
- #23 Thread head info chips (permission, model, context) are truncated to 「跟随全…」「fake-mo…」 at 1440/1280 widths and at 1280 the
  connection chip disappears. Make the chips shrink sensibly (title tooltips with the full value, prioritise model name), thread-head.js + css.
- #14a Deleting a thread uses a native confirm 「删除该线程？」 without the thread name or whether it can be recovered
  (session-experience.js ~:304). Include the thread title and the recoverability fact (check what delete actually does — trash vs. hard
  delete — and say the truth).

Tests: add/extend browser e2e or unit tests where the repo already has a harness for that module (grep dev-harness for the module names,
e.g. palette, interject, thread-head, artifact-changes); at minimum a unit/static test per fix that fails on the old code. Run the related
*.browser.e2e.js files you touched; i18n locks (dev-harness/i18n*.js, unit locale tests) must stay green.
Other agents are concurrently changing: steward board/drawer/decisions, onboarding wizard, workflow editor (agent-workflows.js), privacy
settings. Do not edit those modules.
