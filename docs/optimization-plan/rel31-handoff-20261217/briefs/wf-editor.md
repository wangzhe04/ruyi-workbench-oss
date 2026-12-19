# Task wf-editor
Worktree: E:\Claude\worktrees\ruyi-31-wf-editor

Workflow editor / agent-run UX fixes for 3.1 (RC2 known limits in docs/release-notes/v3.1.0-rc.2.md plus live UX walkthrough items):
W1. 「新建空白」/「编辑所选」 in the workflow editor silently replace a dirty draft → must confirm when the draft is dirty; cancel keeps
    draft and selection; after replacing, the new draft is the clean baseline.
W2. Agent run list/monitor shows only the run id for normal runs → show the workflow template name (or a sensible title).
W3. Crew canvas: members with the same role are indistinguishable → disambiguate names within one run.
W4. After the completion notice is delivered the conversation still shows the waiting hint (analysis only acceptable if the fix is not
    local; document the reason).
UX #10. At a 1280×720 window the workflow editor's 「✓ 应用节点设置」 and 「适应视图」 are covered by the footer bar and unclickable.
UX #14b. For a built-in template with no saved personal/project copy, 「删除保存」 first asks "irreversible?" and only after confirming
    says there is nothing to delete → don't offer/ask when there is no saved copy.
Rules: new UI strings in both public/locales and docs/i18n/locales; behaviour changes pinned by tests that would fail on old code.
