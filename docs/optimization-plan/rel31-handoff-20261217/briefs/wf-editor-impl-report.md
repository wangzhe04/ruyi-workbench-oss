# wf-editor implementer report (Sonnet, claims to verify)

- W1 fixed: agent-workflows.js confirmReplaceDraft() → confirm(t('workflow.editor.replaceDraftConfirm')) only when workflowEditorDirty(); cancel returns
  (draft + selection untouched); after replacing, rebaseEditor() resets the dirty baseline (editorBaseline changed to let). New key in
  public/locales and docs/i18n/locales (zh-CN, en-US).
- W2 fixed: backend resolveOrchestrateNodes returns workflowId/workflowTitle when given workflowId; runAgentWorkflow takes runWorkflowId,
  persists run.workflowId; run.title falls back to the template name, else the first line of the task context (≤60 chars,
  deriveRunTitleFromContext). Call sites: 09 in-turn call and 13ae HTTP start (async and sync). Frontend agentRunDisplayTitle:
  translated library template name → run.title → run id.
- W3 fixed: workbench.js wbNodeName(run,node) appends " · <nodeId>" only when another member of the same run shares the role name;
  used in canvas card, card title, member picker, detail header.
- W4 NOT fixed (analysis): background run segments persist as status 'background' (02c finalizeAll); runAgentWake (10-*) silently skips
  when busy, compacting, user_stopped, agentAutoWake:false or !launchedByModel, so the envelope arrives only with the next user message.
- UX#10 fixed: css/views/workspace.css .workflow-editor-foot display:flex; flex-wrap:nowrap; at ≥900px modal height calc(100vh - 40px)
  max 860px, body vertical flex, canvas+inspector fill, inspector scrolls. Measured at 1280×720: canvas 270→346 px, footer 40 px.
  dev-harness/read-frontend-css.js LEGACY_STYLES_SHA256 re-pinned (D51/F3 static locks).
- UX#14b fixed: hasSavedCopy()/refreshRemove(): with no saved personal/project copy the remove button is disabled with an explanatory
  title and no confirm; refreshed on id input, scope change, load, new blank, init.
- Files: dev-harness/{agent-run-lifecycle.e2e.js, agent-workflow-monitor-ui.e2e.js, crew-experience.browser.e2e.js, read-frontend-css.js,
  workflow-editor-inspector.browser.e2e.js}; docs/architecture/module-dependency-graph.{json,md}; docs/i18n/locales/*; public/css/views/workspace.css;
  public/js/{agent-workflows.js, workbench.js}; public/locales/*; app/server.js; app/src/{08-agent-runs.js, 09-workflow.js,
  13ae-cli-business-services.js, manifest.json, module-contracts.json}.
- Tests: workflow-editor-inspector.browser W4a/W4b/W5/W6; crew-experience.browser C14/C14b; agent-run-lifecycle L2b;
  agent-workflow-monitor-ui static agentRunDisplayTitle.
- Checks claimed: syntax-gate exit 0; build --check fresh; unit 6361/6331 pass/0 fail/30 skip; run-all --fast 100/0; touched e2e ALL PASS
  (two browser files needed a solo rerun under load).
- Open concerns: untemplated run titles now show the first line of the task context in lists (product/privacy acceptable?); CSS change
  only ≥900px, narrow not measured; W4 unfixed and rc.2 known-limit text untouched.
