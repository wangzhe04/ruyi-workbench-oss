# 路由清册(第 103 波 103a · 机器生成)

> 由 `dev-harness/route-inventory.js` 生成,`route-inventory.static.e2e.js` 重算比对;手改无效。
> 判定点 214(精确 187 / 前缀 15 / 正则 12),ROUTE_AUTH 201 条,生成于 2026-12-24T17:59:28.696Z。

鉴权级别:`open` 低敏读 · `origin` 同源 · `token` 始终 token · `token-browser` 浏览器须 token/loopback 须同源 · `body-token` handler 自查 body token · `host-gate` 顶层 host 门(非 /api)。`self` = handler 内另有 tokenOk 纵深自查。

## 13ab-privacy-api.js(10)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| GET | `/api/privacy/status` | exact | token | 13ab-privacy-api.js · `PrivacyTextExports` | config-read-safety.e2e.js, privacy-failure.browser.e2e.js, privacy-gateway.e2e.js 等 4 件 |
| GET | `/api/privacy/settings` | exact | token | 13ab-privacy-api.js · `PrivacyTextExports` | agent-workspace-changes.e2e.js, composer-voice-stream.browser.e2e.js, media-image-http-lifecycle.e2e.js 等 11 件 |
| POST | `/api/privacy/export` | exact | token | 13ab-privacy-api.js · `PrivacyTextExports` | audit-log-work-data.e2e.js, privacy-clipboard-copy.e2e.js, privacy-mermaid-export.e2e.js 等 6 件 |
| POST | `/api/privacy/settings` | exact | token | 13ab-privacy-api.js · `PrivacyTextExports` | agent-workspace-changes.e2e.js, composer-voice-stream.browser.e2e.js, media-image-http-lifecycle.e2e.js 等 11 件 |
| POST | `/api/privacy/encryption` | exact | token | 13ab-privacy-api.js · `PrivacyTextExports` | agent-workspace-changes.e2e.js, offline-upgrade-drill.e2e.js, onboard.e2e.js 等 6 件 |
| POST | `/api/privacy/rules/test` | exact | token | 13ab-privacy-api.js · `PrivacyTextExports` | privacy-gateway.e2e.js |
| POST | `/api/privacy/use-native` | exact | token | 13ab-privacy-api.js · `PrivacyTextExports` | privacy-gateway.e2e.js |
| POST | `/api/privacy/backup/export` | exact | token | 13ab-privacy-api.js · `PrivacyTextExports` | privacy-gateway.e2e.js, privacy-missing-config-vault.test.js |
| POST | `/api/privacy/backup/preview` | exact | token | 13ab-privacy-api.js · `PrivacyTextExports` | privacy-gateway.e2e.js, privacy-missing-config-vault.test.js |
| POST | `/api/privacy/backup/import` | exact | token | 13ab-privacy-api.js · `PrivacyTextExports` | privacy-gateway.e2e.js, privacy-missing-config-vault.test.js |

## 13be-media-image-host.js(3)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/media/images/prepare` | exact | token-browser | 13be-media-image-host.js · `MediaImageHost` | media-image-http-lifecycle.e2e.js, media-resource-profile.e2e.js, privacy-failure.browser.e2e.js 等 7 件 |
| DELETE | `/api/media/images/` | prefix | token-browser | 13be-media-image-host.js · `MediaImageHost` | media-image-http-lifecycle.e2e.js, media-resource-profile.e2e.js, privacy-failure.browser.e2e.js 等 7 件 |
| GET | `/api/media/images/` | prefix | token | 13be-media-image-host.js · `MediaImageHost` | media-image-http-lifecycle.e2e.js, media-resource-profile.e2e.js, privacy-failure.browser.e2e.js 等 7 件 |

## agent-run(5)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| GET | `/api/agent-runs` | exact | token self | 13d-core-domain-routes.js · `handleAgentRunApiRoutes` | agent-coordination.e2e.js, agent-deadlock-watchdog.e2e.js, agent-failed-node-retry.e2e.js 等 61 件 |
| GET | `/api/agent-runs/…/events` | prefix | token self | 13d-core-domain-routes.js · `handleAgentRunApiRoutes` | agent-coordination.e2e.js, agent-deadlock-watchdog.e2e.js, agent-failed-node-retry.e2e.js 等 40 件 |
| POST | `/api/agent-runs/` | prefix | token | 13d-core-domain-routes.js · `handleAgentRunApiRoutes` | agent-coordination.e2e.js, agent-deadlock-watchdog.e2e.js, agent-failed-node-retry.e2e.js 等 40 件 |
| DELETE | `/api/agent-runs/` | prefix | token | 13d-core-domain-routes.js · `handleAgentRunApiRoutes` | agent-coordination.e2e.js, agent-deadlock-watchdog.e2e.js, agent-failed-node-retry.e2e.js 等 40 件 |
| GET | `/api/agent-runs/` | prefix | token self | 13d-core-domain-routes.js · `handleAgentRunApiRoutes` | agent-coordination.e2e.js, agent-deadlock-watchdog.e2e.js, agent-failed-node-retry.e2e.js 等 40 件 |

## checkpoint-storage(4)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/storage/policy` | exact | token | 13b-api-domain-routes.js · `handleCheckpointApiRoutes` | config-mutate-mcp-parity.e2e.js, frontend-domains.static.e2e.js, session-storage-v2.e2e.js 等 5 件 |
| POST | `/api/storage/clean` | exact | token | 13b-api-domain-routes.js · `handleCheckpointApiRoutes` | frontend-domains.static.e2e.js, session-storage-v2.e2e.js, storage-steward.e2e.js 等 4 件 |
| POST | `/api/checkpoints/rollback` | exact | token | 13b-api-domain-routes.js · `handleCheckpointApiRoutes` | action-feedback.static.e2e.js, agent-sub-workspaces.e2e.js, agent-workspace-changes.e2e.js 等 13 件 |
| POST | `/api/session/rewind` | exact | token | 13b-api-domain-routes.js · `handleCheckpointApiRoutes` | action-feedback.static.e2e.js, agent-wake.e2e.js, checkpoint-visibility.e2e.js 等 20 件 |

## core-inline(75)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/mcp/internal/request` | exact | internal-mcp | 13-http-router.js · `handleApi` | observation-messages.e2e.js, http-admission.test.js, internal-mcp-relay.test.js 等 5 件 |
| POST | `/api/memory-cli` | exact | memory-cli | 13-http-router.js · `handleApi` | memory-cli-relay.e2e.js, memory-cli-relay.test.js, work-data-setup.test.js |
| POST | `/api/bootstrap` | exact | open | 13-http-router.js · `handleApi` | attachment-http-roundtrip.e2e.js, checkpoint-visibility.e2e.js, context-compact-v2.e2e.js 等 33 件 |
| GET | `/api/status` | exact | open | 13-http-router.js · `handleApi` | acc-capability-gates.e2e.js, agent-deadlock-watchdog.e2e.js, asr-transcribe.e2e.js 等 96 件 |
| GET | `/api/capabilities` | exact | open | 13-http-router.js · `handleApi` | anthropic-fake.e2e.js, budget-guard.e2e.js, capabilities.e2e.js 等 13 件 |
| GET | `/api/playbooks` | exact | token-browser | 13-http-router.js · `handleApi` | auth-deny-default.e2e.js, meta-guard.e2e.js, playbook-reuse.browser.e2e.js 等 15 件 |
| POST | `/api/playbooks/service-match` | exact | token-browser | 13-http-router.js · `handleApi` | playbooks.e2e.js |
| POST | `/api/playbooks/draft` | exact | token | 13-http-router.js · `handleApi` | playbook-reuse.browser.e2e.js, playbooks.e2e.js |
| POST | `/api/playbooks` | exact | token | 13-http-router.js · `handleApi` | auth-deny-default.e2e.js, meta-guard.e2e.js, playbook-reuse.browser.e2e.js 等 15 件 |
| DELETE/POST | `/api/playbooks/` | prefix | token | 13-http-router.js · `handleApi` | auth-deny-default.e2e.js, playbook-reuse.browser.e2e.js, playbooks.e2e.js 等 4 件 |
| POST | `/api/workspace/resolve` | exact | token | 13-http-router.js · `handleApi` | workspace-resolve.e2e.js |
| POST | `/api/pick-folder` | exact | token | 13-http-router.js · `handleApi` | onboarding-workspace.browser.e2e.js, privacy-clipboard-copy.e2e.js, settings-wave1.browser.e2e.js 等 10 件 |
| POST | `/api/workspace/dedicated` | exact | token | 13-http-router.js · `handleApi` | onboarding-workspace.browser.e2e.js, onboarding.static.e2e.js |
| POST | `/api/pick-file` | exact | token | 13-http-router.js · `handleApi` | overlay-update-gui.static.e2e.js, settings-wave1.browser.e2e.js |
| GET | `/api/models` | exact | open | 13-http-router.js · `handleApi` | asr-config-ui.static.e2e.js, claude-models-cache.e2e.js, context-window.e2e.js 等 11 件 |
| POST | `/api/config` | exact | token | 13-http-router.js · `handleApi` | agent-coordination.e2e.js, agent-sub-workspaces.e2e.js, agent-team-mode.e2e.js 等 98 件 |
| GET | `/api/agent-roles` | exact | token-browser | 13-http-router.js · `handleApi` | auth-deny-default.e2e.js, config-mutate-mcp-parity.e2e.js, frontend-domains.static.e2e.js 等 9 件 |
| POST | `/api/agent-roles` | exact | token | 13-http-router.js · `handleApi` | auth-deny-default.e2e.js, config-mutate-mcp-parity.e2e.js, frontend-domains.static.e2e.js 等 9 件 |
| GET | `/api/agent-workflows` | exact | token-browser | 13-http-router.js · `handleApi` | agent-workflow-audit-fixes.e2e.js, auth-deny-default.e2e.js, meta-guard.e2e.js 等 9 件 |
| POST | `/api/agent-workflows` | exact | token | 13-http-router.js · `handleApi` | agent-workflow-audit-fixes.e2e.js, auth-deny-default.e2e.js, meta-guard.e2e.js 等 9 件 |
| DELETE/POST | `/api/agent-workflows/` | prefix | token | 13-http-router.js · `handleApi` | agent-workflow-audit-fixes.e2e.js, auth-deny-default.e2e.js, store-walkthrough-w1.e2e.js |
| POST | `/api/provider/test` | exact | token | 13-http-router.js · `handleApi` | anthropic-gateway-setup.e2e.js, anthropic-provider-setup.browser.e2e.js, audit-w23.e2e.js 等 10 件 |
| GET | `/api/skills` | exact | token-browser | 13-http-router.js · `handleApi` | audit-w23.e2e.js, meta-guard.e2e.js, migration-center.browser.e2e.js 等 8 件 |
| POST | `/api/session/skills` | exact | token-browser | 13-http-router.js · `handleApi` | claude-cmdline-guard.e2e.js, index-dedup.e2e.js, ordered-skills.browser.e2e.js 等 10 件 |
| DELETE | `/api/skills` | exact | token | 13-http-router.js · `handleApi` | audit-w23.e2e.js, meta-guard.e2e.js, migration-center.browser.e2e.js 等 8 件 |
| POST | `/api/session/memories` | exact | token-browser | 13-http-router.js · `handleApi` | internal-mcp-cli-lifecycle.e2e.js, memory-batch-card.browser.e2e.js, memory-subagent.e2e.js 等 6 件 |
| GET | `/api/memory` | exact | token self | 13-http-router.js · `handleApi` | action-feedback.static.e2e.js, agent-quality-workflow.e2e.js, auth-deny-default.e2e.js 等 23 件 |
| GET | `/api/memory/item` | exact | token self | 13-http-router.js · `handleApi` | internal-mcp-cli-lifecycle.e2e.js, memory-scope-card.browser.e2e.js, memory-scope.e2e.js 等 4 件 |
| POST | `/api/memory/proposal` | exact | token-browser | 13-http-router.js · `handleApi` | action-feedback.static.e2e.js, memory-auto-proposal-api.e2e.js, memory-batch-proposal.e2e.js 等 6 件 |
| POST | `/api/memory/proposal/decision` | exact | token-browser | 13-http-router.js · `handleApi` | memory-auto-proposal-api.e2e.js, memory-batch-proposal.e2e.js, frontend-failure-paths.test.js |
| POST | `/api/memory/proposal/apply` | exact | token-browser | 13-http-router.js · `handleApi` | action-feedback.static.e2e.js, memory-batch-proposal.e2e.js, memory-scope.e2e.js 等 4 件 |
| POST | `/api/memory/draft` | exact | token-browser | 13-http-router.js · `handleApi` | memory-scope.e2e.js, frontend-failure-paths.test.js, workbench-memory.e2e.js |
| POST | `/api/memory/migrate` | exact | token-browser | 13-http-router.js · `handleApi` | workbench-memory.e2e.js |
| POST | `/api/memory/metadata` | exact | token-browser | 13-http-router.js · `handleApi` | memory-scope.e2e.js, http-input-hardening.test.js, memory-scope-fixes.test.js 等 4 件 |
| POST | `/api/memory` | exact | token-browser | 13-http-router.js · `handleApi` | action-feedback.static.e2e.js, agent-quality-workflow.e2e.js, auth-deny-default.e2e.js 等 23 件 |
| GET | `/api/memory/relations` | exact | token self | 13-http-router.js · `handleApi` | agent-quality-workflow.e2e.js, workbench-memory.e2e.js |
| GET | `/api/memory/maintenance` | exact | token self | 13-http-router.js · `handleApi` | workbench-memory.e2e.js |
| POST | `/api/memory/relations/propose` | exact | token-browser | 13-http-router.js · `handleApi` | workbench-memory.e2e.js |
| POST | `/api/memory/relations/confirm` | exact | token-browser | 13-http-router.js · `handleApi` | workbench-memory.e2e.js |
| DELETE/POST | `/api/memory/relations/` | prefix | token-browser | 13-http-router.js · `handleApi` | workbench-memory.e2e.js |
| DELETE/POST | `/api/memory/` | prefix | token-browser | 13-http-router.js · `handleApi` | action-feedback.static.e2e.js, agent-quality-workflow.e2e.js, auth-deny-default.e2e.js 等 14 件 |
| POST | `/api/stop` | exact | token-browser | 13-http-router.js · `handleApi` | agent-resource-wait-stop.e2e.js, agent-run-lifecycle.e2e.js, agent-wake.e2e.js 等 27 件 |
| POST | `/api/provider/compact` | exact | token-browser | 13-http-router.js · `handleApi` | context-compact-v2.e2e.js, provider-compact-recall.e2e.js, provider-compact.e2e.js 等 8 件 |
| POST | `/api/agent/compact` | exact | token-browser | 13-http-router.js · `handleApi` | steward-drawer.static.e2e.js, agent-cli-registry.test.js |
| GET | `/api/kimi/status` | exact | token-browser | 13-http-router.js · `handleApi` | kimi-agent-cli.e2e.js, store-walkthrough-w1.e2e.js |
| POST | `/api/todo` | exact | body-token | 13-http-router.js · `handleApi` | event-stream.e2e.js, todo-loopback.e2e.js, http-input-hardening.test.js 等 5 件 |
| GET | `/api/mission` | exact | body-token self | 13-http-router.js · `handleApi` | acceptance-provenance.e2e.js, action-feedback.browser.e2e.js, agent-workflow-replan-approve.e2e.js 等 77 件 |
| * | `/api/autonomy/grants` | exact | token self | 13-http-router.js · `handleApi` | autonomy-grant.e2e.js |
| POST | `/api/autonomy/grant` | exact | token self | 13-http-router.js · `handleApi` | autonomy-grant.e2e.js |
| POST | `/api/autonomy/revoke` | exact | token self | 13-http-router.js · `handleApi` | autonomy-grant.e2e.js |
| POST | `/api/agent-workflow/launch` | exact | body-token | 13-http-router.js · `handleApi` | agent-deadlock-watchdog.e2e.js, agent-failed-node-retry.e2e.js, agent-node-limits.e2e.js 等 44 件 |
| GET | `/api/thread-relays` | exact | token | 13-http-router.js · `handleApi` | thread-relay-nested.e2e.js, thread-relay.browser.e2e.js, thread-relay.e2e.js 等 4 件 |
| POST | `/api/thread-relays` | exact | body-token | 13-http-router.js · `handleApi` | thread-relay-nested.e2e.js, thread-relay.browser.e2e.js, thread-relay.e2e.js 等 4 件 |
| POST | `/api/agent-workflow/wait` | exact | body-token self | 13-http-router.js · `handleApi` | agent-node-limits.e2e.js |
| POST | `/api/agent-workflow/result` | exact | body-token self | 13-http-router.js · `handleApi` | — |
| GET | `/api/usage/summary` | exact | token self | 13-http-router.js · `handleApi` | model-menu-no-shift.browser.e2e.js, settings-wave1.browser.e2e.js, steward-drawer.e2e.js 等 13 件 |
| GET | `/api/ops/metrics` | exact | token self | 13-http-router.js · `handleApi` | audit-log-work-data.e2e.js, monitor-incremental.e2e.js |
| GET | `/api/checkpoints` | exact | token self | 13-http-router.js · `handleApi` | action-feedback.static.e2e.js, agent-sub-workspaces.e2e.js, agent-workspace-changes.e2e.js 等 21 件 |
| POST | `/api/checkpoints/open-external` | exact | token | 13-http-router.js · `handleApi` | external-code-diff.e2e.js |
| GET | `/api/checkpoints/diff` | exact | token self | 13-http-router.js · `handleApi` | changes-diff.e2e.js, checkpoint-reviewed-restore.browser.e2e.js, frontend-domains.static.e2e.js 等 4 件 |
| GET | `/api/help/doc` | exact | token self | 13-http-router.js · `handleApi` | help-viewer.e2e.js, onboarding.static.e2e.js |
| POST | `/api/open-path` | exact | token self | 13-http-router.js · `handleApi` | copy-path-guard.static.e2e.js, help-menu.e2e.js |
| GET | `/api/logs/tail` | exact | token self | 13-http-router.js · `handleApi` | asr-warmup.e2e.js, audit-log-work-data.e2e.js, config-read-safety.e2e.js 等 5 件 |
| GET | `/api/file/preview` | exact | token self | 13-http-router.js · `handleApi` | artifacts.e2e.js, audit-w23.e2e.js, data-backup.e2e.js 等 13 件 |
| POST | `/api/file/reveal` | exact | token | 13-http-router.js · `handleApi` | artifacts.e2e.js, copy-path-guard.static.e2e.js, help-menu.e2e.js 等 9 件 |
| GET | `/api/audit` | exact | token self | 13-http-router.js · `handleApi` | audit-desktop-records.e2e.js, audit-log-work-data.e2e.js, audit.e2e.js 等 10 件 |
| GET | `/api/storage/summary` | exact | token self | 13-http-router.js · `handleApi` | frontend-domains.static.e2e.js, metrics-panel.e2e.js, session-storage-v2.e2e.js 等 5 件 |
| GET | `/api/metrics` | exact | token self | 13-http-router.js · `handleApi` | frontend-domains.static.e2e.js, metrics-panel.e2e.js |
| POST | `/api/upload` | exact | token-browser | 13-http-router.js · `handleApi` | attachment-http-roundtrip.e2e.js, chat-ux-wave1.browser.e2e.js, external-bots.browser.e2e.js 等 23 件 |
| GET | `/api/upload/content` | exact | token self | 13-http-router.js · `handleApi` | attachment-http-roundtrip.e2e.js, media-image-http-lifecycle.e2e.js, media-resource-profile.e2e.js 等 9 件 |
| POST | `/api/chat/stream` | exact | token-browser | 13-http-router.js · `handleApi` | a11y-lint.browser.e2e.js, a11y-walkthrough.browser.e2e.js, acc-capability-gates.e2e.js 等 233 件 |
| POST | `/api/chat/say` | exact | token | 13-http-router.js · `handleApi` | composer-session-races.browser.e2e.js, navigation-integrity.browser.e2e.js, new-thread-engine-default.e2e.js 等 13 件 |
| POST | `/api/steward/relay` | exact | token | 13-http-router.js · `handleApi` | steward-drawer.static.e2e.js, thread-say.e2e.js |
| POST | `/api/tools/` | prefix | token | 13-http-router.js · `handleApi` | audit-w23.e2e.js, autonomy-shell-sandbox.e2e.js, background-completion.e2e.js 等 25 件 |
| * | `/health` | exact | host-gate | 13-http-router.js · `startServerInner` | — |

## data-backup(7)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| GET | `/api/data-backup/status` | exact | token | 13bp-data-backup-host.js · `handle` | data-backup.browser.e2e.js, data-backup.e2e.js, data-generation-start.e2e.js 等 5 件 |
| POST | `/api/data-backup/scan` | exact | token | 13bp-data-backup-host.js · `handle` | data-backup.e2e.js |
| POST | `/api/data-backup/inspect` | exact | token | 13bp-data-backup-host.js · `handle` | data-backup.e2e.js |
| POST | `/api/data-backup/jobs` | exact | token | 13bp-data-backup-host.js · `handle` | data-backup.browser.e2e.js, data-home-starts.e2e.js, http-admission.test.js |
| POST | `/api/data-backup/cancel` | exact | token | 13bp-data-backup-host.js · `handle` | — |
| POST | `/api/data-backup/undo-switch` | exact | token | 13bp-data-backup-host.js · `handle` | data-backup.e2e.js, data-home-starts.e2e.js |
| POST | `/api/data-backup/exit` | exact | token | 13bp-data-backup-host.js · `handle` | data-backup-locks.e2e.js, data-backup-waiting.e2e.js, data-backup.e2e.js 等 4 件 |

## event-stream(1)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| GET | `/api/events/stream` | exact | token-browser | 13r-event-stream.js · `handleEventStreamApiRoutes` | action-feedback.browser.e2e.js, background-completion.e2e.js, boot-failure-kind.browser.e2e.js 等 26 件 |

## external-bots(16)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/external-bots/callback/qq` | exact | external-callback self | 13w-external-bots.js · `handleExternalBotApiRoutes` | data-backup-locks.e2e.js, external-bot-gateway.e2e.js, external-bot-setup.e2e.js 等 6 件 |
| POST | `/api/external-bots/callback/feishu` | exact | external-callback self | 13w-external-bots.js · `handleExternalBotApiRoutes` | external-bot-gateway.e2e.js, external-bot-setup.browser.e2e.js, external-bots-control.e2e.js 等 6 件 |
| GET | `/api/external-bots/setup` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | data-backup-locks.e2e.js, external-bot-discovery.e2e.js, external-bot-setup.browser.e2e.js 等 5 件 |
| POST | `/api/external-bots/setup` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | data-backup-locks.e2e.js, external-bot-discovery.e2e.js, external-bot-setup.browser.e2e.js 等 5 件 |
| POST | `/api/external-bots/credentials` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | data-backup-locks.e2e.js, external-bot-setup.e2e.js, external-bot-setup-ui.test.js |
| POST | `/api/external-bots/discover` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | external-bot-discovery.e2e.js, external-bots-ui.test.js |
| GET | `/api/external-bots/connections` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | data-backup-locks.e2e.js, external-bot-discovery.e2e.js, external-bot-gateway.e2e.js 等 9 件 |
| POST | `/api/external-bots/connections` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | data-backup-locks.e2e.js, external-bot-discovery.e2e.js, external-bot-gateway.e2e.js 等 9 件 |
| GET | `/api/external-bots/deliveries` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | external-bots-control.e2e.js, external-bots-retention.e2e.js, external-bots-retry.browser.e2e.js 等 6 件 |
| POST | `/api/external-bots/deliveries/archive` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | external-bots-control.e2e.js, external-bots-ui.test.js |
| POST | `/api/external-bots/deliveries/retry` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | external-bots-control.e2e.js, external-bots-retention.e2e.js, external-bots-retry.browser.e2e.js 等 5 件 |
| POST | `/api/external-bots/deliveries/cancel` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | external-bots-control.e2e.js, external-bots-retention.e2e.js, external-bots.browser.e2e.js 等 5 件 |
| POST | `/api/external-bots/retention/preview` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | external-bots-retention.e2e.js, external-bots-retention-api.test.js, external-bots-ui.test.js |
| POST | `/api/external-bots/retention/commit` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | external-bots-retention.browser.e2e.js, external-bots-retention.e2e.js, external-bots-retention-api.test.js 等 4 件 |
| GET | `/api/external-bots/inbox` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | external-bot-setup.browser.e2e.js, external-bot-setup.e2e.js, external-bots-control.e2e.js 等 7 件 |
| POST | `/api/external-bots/inbox/read` | exact | token | 13w-external-bots.js · `handleExternalBotApiRoutes` | external-bots.e2e.js |

## intervention(11)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/_test/pretender-maintenance` | exact | token | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | mission-index-scale.e2e.js |
| POST | `/api/missions/:missionId/interventions/:interventionId/decision` | regex | token | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | acceptance-provenance.e2e.js, action-feedback.browser.e2e.js, agent-workflow-replan-approve.e2e.js 等 32 件 |
| GET | `/api/interventions` | exact | token-browser self | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | agent-failed-node-retry.e2e.js, agent-resume-by-model.e2e.js, agent-workflow-replan-approve.e2e.js 等 38 件 |
| GET | `/api/interventions/:sessionId` | regex | token-browser self | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | interventions-persist.e2e.js, mission-index-scale.e2e.js, scheduled-playbooks.e2e.js 等 8 件 |
| POST | `/api/chat/answer` | exact | token-browser | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | event-stream-client.browser.e2e.js, event-stream-replay.browser.e2e.js, event-stream.e2e.js 等 23 件 |
| POST | `/api/question/heartbeat` | exact | token-browser | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | http-admission.test.js |
| POST | `/api/question/request` | exact | body-token | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | internal-mcp-relay.test.js |
| POST | `/api/permission/request` | exact | body-token | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | claude-permission-bridge-mode.e2e.js, internal-mcp-relay.test.js, release-audit-w4-gates.test.js 等 4 件 |
| POST | `/api/permission/decision` | exact | token-browser | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | acc-capability-gates.e2e.js, agent-failed-node-retry.e2e.js, autonomy-pause.e2e.js 等 27 件 |
| POST | `/api/plan/decision` | exact | token | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | intervention-mission-gate.e2e.js, interventions-snapshot.e2e.js, plan-mode.e2e.js 等 8 件 |
| POST | `/api/_test/intervention-cas` | exact | token self | 13d-core-domain-routes.js · `handleInterventionApiRoutes` | interventions-cas.e2e.js, interventions-changeseq.e2e.js |

## mcp(10)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/hyperlink/project` | exact | token | 13b-api-domain-routes.js · `handleMcpApiRoutes` | hyperlink-playback.browser.e2e.js, external-bots-retry-api.test.js, hyperlink-window.test.js |
| POST | `/api/hyperlink/preview` | exact | token | 13b-api-domain-routes.js · `handleMcpApiRoutes` | hyperlink-project.browser.e2e.js, external-bots-retry-api.test.js |
| POST | `/api/hyperlink/master` | exact | token | 13b-api-domain-routes.js · `handleMcpApiRoutes` | hyperlink-project.browser.e2e.js, external-bots-retry-api.test.js |
| POST | `/api/mcp/import-folder` | exact | token | 13b-api-domain-routes.js · `handleMcpApiRoutes` | mcp-config.e2e.js, provider-settings-page.test.js |
| POST | `/api/mcp/import-config/scan` | exact | token | 13b-api-domain-routes.js · `handleMcpApiRoutes` | mcp-import-config.e2e.js |
| POST | `/api/mcp/import-config/apply` | exact | token | 13b-api-domain-routes.js · `handleMcpApiRoutes` | action-feedback.static.e2e.js, copy-path-guard.static.e2e.js, mcp-import-config.e2e.js 等 4 件 |
| GET | `/api/mcp/connectors` | exact | token | 13b-api-domain-routes.js · `handleMcpApiRoutes` | config-mutate-mcp-parity.e2e.js, mcp-ops-closure.e2e.js, mcp-ops-gui.static.e2e.js 等 5 件 |
| POST | `/api/mcp/connectors/health` | exact | token | 13b-api-domain-routes.js · `handleMcpApiRoutes` | mcp-ops-closure.e2e.js, mcp-ops-gui.static.e2e.js, repo-hygiene.e2e.js |
| POST | `/api/mcp/connectors/toggle` | exact | token | 13b-api-domain-routes.js · `handleMcpApiRoutes` | config-mutate-mcp-parity.e2e.js, mcp-ops-closure.e2e.js, mcp-ops-gui.static.e2e.js 等 4 件 |
| DELETE | `/api/mcp/connectors` | exact | token | 13b-api-domain-routes.js · `handleMcpApiRoutes` | config-mutate-mcp-parity.e2e.js, mcp-ops-closure.e2e.js, mcp-ops-gui.static.e2e.js 等 5 件 |

## mcp-consumer(3)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/mcp/consumer` | exact | mcp-consumer self | 13ac-mcp-consumer.js · `handle` | mcp-consumer-relay.e2e.js, mcp-consumer-resources.e2e.js, mcp-consumer-restart.e2e.js 等 4 件 |
| POST | `/api/mcp/consumers` | exact | token self | 13ac-mcp-consumer.js · `handle` | mcp-consumer-relay.e2e.js, mcp-consumer-resources.e2e.js, mcp-consumer-restart.e2e.js 等 4 件 |
| POST | `/api/mcp/internal/verify` | exact | token self | 13ac-mcp-consumer.js · `handle` | mcp-consumer-relay.e2e.js, mcp-consumer-resources.e2e.js |

## mcp/checkpoint-storage/steer(14)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| GET | `/api/migration/scan` | exact | token | 13b-api-domain-routes.js · `handleMigrationApiRoutes` | memory-scope.e2e.js, migration-center.browser.e2e.js, migration-center.e2e.js |
| POST | `/api/migration/apply` | exact | token | 13b-api-domain-routes.js · `handleMigrationApiRoutes` | migration-center.e2e.js |
| POST | `/api/migration/undo` | exact | token | 13b-api-domain-routes.js · `handleMigrationApiRoutes` | migration-center.e2e.js, work-data-production-maintenance.e2e.js |
| POST | `/api/migration/recycle` | exact | token | 13b-api-domain-routes.js · `handleMigrationApiRoutes` | migration-center.e2e.js |
| POST | `/api/migration/skills/copy` | exact | token | 13b-api-domain-routes.js · `handleMigrationApiRoutes` | migration-center.e2e.js, work-data-production-maintenance.e2e.js |
| POST | `/api/audio/transcribe` | exact | token | 13b-api-domain-routes.js · `handleAudioApiRoutes` | asr-transcribe.e2e.js, asr-warmup.e2e.js, composer-voice-stream.browser.e2e.js 等 8 件 |
| POST | `/api/audio/stream/sessions` | exact | token | 13b-api-domain-routes.js · `handleAudioApiRoutes` | composer-voice-stream.browser.e2e.js, composer-voice-warmup.browser.e2e.js, privacy-channels.e2e.js 等 7 件 |
| POST | `/api/audio/stream/sessions/` | prefix | token | 13b-api-domain-routes.js · `handleAudioApiRoutes` | privacy-channels.e2e.js, privacy-local-recognition.e2e.js, toolbox-discovery.e2e.js 等 4 件 |
| DELETE | `/api/audio/stream/sessions/` | prefix | token | 13b-api-domain-routes.js · `handleAudioApiRoutes` | privacy-channels.e2e.js, privacy-local-recognition.e2e.js, toolbox-discovery.e2e.js 等 4 件 |
| POST | `/api/audio/correct` | exact | token | 13b-api-domain-routes.js · `handleAudioApiRoutes` | asr-config-ui.static.e2e.js, composer-voice-stream.browser.e2e.js, privacy-local-recognition.e2e.js 等 4 件 |
| POST | `/api/audio/warmup` | exact | token | 13b-api-domain-routes.js · `handleAudioApiRoutes` | asr-warmup.e2e.js, composer-voice-warmup.browser.e2e.js, privacy-failure.browser.e2e.js 等 4 件 |
| GET | `/api/audio/lexicon` | exact | token | 13b-api-domain-routes.js · `handleAudioApiRoutes` | data-root-migration.e2e.js, privacy-local-recognition.e2e.js, voice-learn-front.test.js 等 6 件 |
| POST | `/api/audio/lexicon` | exact | token | 13b-api-domain-routes.js · `handleAudioApiRoutes` | data-root-migration.e2e.js, privacy-local-recognition.e2e.js, voice-learn-front.test.js 等 6 件 |
| POST | `/api/audio/lexicon/observe` | exact | token | 13b-api-domain-routes.js · `handleAudioApiRoutes` | privacy-local-recognition.e2e.js, voice-learn-front.test.js, voice-learn.browser.e2e.js 等 4 件 |

## mission(7)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| GET | `/api/missions` | exact | token-browser self | 13d-core-domain-routes.js · `handleMissionsApiRoutes` | acceptance-provenance.e2e.js, action-feedback.browser.e2e.js, agent-workflow-replan-approve.e2e.js 等 60 件 |
| POST | `/api/missions` | exact | token self | 13d-core-domain-routes.js · `handleMissionsApiRoutes` | acceptance-provenance.e2e.js, action-feedback.browser.e2e.js, agent-workflow-replan-approve.e2e.js 等 60 件 |
| PATCH/POST | `/api/missions/:missionId` | regex | token self | 13d-core-domain-routes.js · `handleMissionsApiRoutes` | acceptance-provenance.e2e.js, action-feedback.browser.e2e.js, agent-workflow-replan-approve.e2e.js 等 32 件 |
| POST | `/api/missions/:missionId/threads` | regex | token self | 13d-core-domain-routes.js · `handleMissionsApiRoutes` | acceptance-provenance.e2e.js, action-feedback.browser.e2e.js, agent-workflow-replan-approve.e2e.js 等 32 件 |
| POST | `/api/missions/:missionId/merge` | regex | token self | 13d-core-domain-routes.js · `handleMissionsApiRoutes` | acceptance-provenance.e2e.js, action-feedback.browser.e2e.js, agent-workflow-replan-approve.e2e.js 等 32 件 |
| POST | `/api/missions/:missionId/split` | regex | token self | 13d-core-domain-routes.js · `handleMissionsApiRoutes` | acceptance-provenance.e2e.js, action-feedback.browser.e2e.js, agent-workflow-replan-approve.e2e.js 等 32 件 |
| GET | `/api/missions/:missionId` | regex | token-browser self | 13d-core-domain-routes.js · `handleMissionsApiRoutes` | acceptance-provenance.e2e.js, action-feedback.browser.e2e.js, agent-workflow-replan-approve.e2e.js 等 32 件 |

## overlay(4)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/overlay/precheck` | exact | token | 13c-overlay-routes.js · `handleOverlayApiRoutes` | overlay-update-core.e2e.js, overlay-update-gui.static.e2e.js |
| POST | `/api/overlay/apply` | exact | token | 13c-overlay-routes.js · `handleOverlayApiRoutes` | overlay-update-core.e2e.js, overlay-update-gui.static.e2e.js |
| GET | `/api/overlay/status` | exact | token self | 13c-overlay-routes.js · `handleOverlayApiRoutes` | overlay-update-core.e2e.js, overlay-update-gui.static.e2e.js |
| POST | `/api/overlay/rollback` | exact | token | 13c-overlay-routes.js · `handleOverlayApiRoutes` | overlay-update-core.e2e.js, overlay-update-gui.static.e2e.js, settings-wave1.browser.e2e.js |

## scheduler(7)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/scheduler/tasks/preview` | exact | token | 13s-scheduler.js · `handleSchedulerApiRoutes` | scheduled-playbooks.e2e.js, scheduler-tasks-work-data.test.js, steward-settings-kept.test.js |
| GET | `/api/scheduler/tasks` | exact | token | 13s-scheduler.js · `handleSchedulerApiRoutes` | quiet-card-snooze.browser.e2e.js, rail-pocket.browser.e2e.js, scheduled-playbooks-contract.static.e2e.js 等 23 件 |
| POST | `/api/scheduler/tasks` | exact | token | 13s-scheduler.js · `handleSchedulerApiRoutes` | quiet-card-snooze.browser.e2e.js, rail-pocket.browser.e2e.js, scheduled-playbooks-contract.static.e2e.js 等 23 件 |
| * | `/api/scheduler/tasks/:taskId` | regex | token | 13s-scheduler.js · `handleSchedulerApiRoutes` | scheduled-playbooks-contract.static.e2e.js, scheduled-playbooks.browser.e2e.js, scheduled-playbooks.e2e.js 等 15 件 |
| * | `/api/scheduler/tasks/:taskId` | regex | token | 13s-scheduler.js · `handleSchedulerApiRoutes` | scheduled-playbooks-contract.static.e2e.js, scheduled-playbooks.browser.e2e.js, scheduled-playbooks.e2e.js 等 15 件 |
| POST | `/api/scheduler/tasks/:taskId/run-now` | regex | token | 13s-scheduler.js · `handleSchedulerApiRoutes` | scheduled-playbooks-contract.static.e2e.js, scheduled-playbooks.browser.e2e.js, scheduled-playbooks.e2e.js 等 15 件 |
| GET | `/api/scheduler/tasks/:taskId/runs` | regex | token | 13s-scheduler.js · `handleSchedulerApiRoutes` | scheduled-playbooks-contract.static.e2e.js, scheduled-playbooks.browser.e2e.js, scheduled-playbooks.e2e.js 等 15 件 |

## session(8)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| GET | `/api/sessions` | exact | token-browser | 13d-core-domain-routes.js · `handleSessionApiRoutes` | a11y-lint.browser.e2e.js, a11y-walkthrough.browser.e2e.js, acc-capability-gates.e2e.js 等 338 件 |
| GET | `/api/sessions/search` | exact | token self | 13d-core-domain-routes.js · `handleSessionApiRoutes` | rail-session-search.browser.e2e.js, semantic-unavailable-fallback.e2e.js, session-id-path-guard.e2e.js 等 10 件 |
| POST | `/api/sessions` | exact | token-browser | 13d-core-domain-routes.js · `handleSessionApiRoutes` | a11y-lint.browser.e2e.js, a11y-walkthrough.browser.e2e.js, acc-capability-gates.e2e.js 等 338 件 |
| POST | `/api/session/workspace-group` | exact | token self | 13d-core-domain-routes.js · `handleSessionApiRoutes` | thread-workspace-group.browser.e2e.js, external-bots-retry-api.test.js |
| POST | `/api/session/thread-batch` | exact | token self | 13d-core-domain-routes.js · `handleSessionApiRoutes` | thread-batch.e2e.js, external-bots-retry-api.test.js, frontend-failure-paths.test.js |
| POST | `/api/sessions/bulk-delete` | exact | token | 13d-core-domain-routes.js · `handleSessionApiRoutes` | session-bulk-cleanup.e2e.js, mcp-remote-endpoint.test.js, thread-list-actions.test.js |
| GET | `/api/sessions/background-counts` | exact | token-browser self | 13d-core-domain-routes.js · `handleSessionApiRoutes` | — |
| DELETE/GET/PATCH/POST | `/api/sessions/:id` | regex | token-browser | 13d-core-domain-routes.js · `handleSessionApiRoutes` | acc-capability-gates.e2e.js, action-feedback.browser.e2e.js, agent-failed-node-retry.e2e.js 等 200 件 |

## steer(2)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/steer` | exact | token | 13b-api-domain-routes.js · `handleSteerApiRoute` | agent-steer-node.e2e.js, classic-window-live-steer.e2e.js, composer-session-races.browser.e2e.js 等 16 件 |
| DELETE | `/api/steer` | exact | token | 13b-api-domain-routes.js · `handleSteerApiRoute` | agent-steer-node.e2e.js, classic-window-live-steer.e2e.js, composer-session-races.browser.e2e.js 等 16 件 |

## steward(18)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| POST | `/api/steward/start` | exact | token self | 13g-steward.js · `handleStewardApiRoutes` | steward-continue-unfinished.e2e.js, steward-events.static.e2e.js, steward-inbox.e2e.js 等 6 件 |
| POST | `/api/steward/stop` | exact | token self | 13g-steward.js · `handleStewardApiRoutes` | data-backup-waiting.e2e.js, steward-events.static.e2e.js, steward-inbox.e2e.js 等 5 件 |
| GET | `/api/steward/state` | exact | token self | 13g-steward.js · `handleStewardApiRoutes` | data-backup-waiting.e2e.js, mission-index-late-materialize.e2e.js, rail-pocket.browser.e2e.js 等 12 件 |
| GET | `/api/steward/inbox` | exact | token self | 13g-steward.js · `handleStewardApiRoutes` | quiet-card-snooze.browser.e2e.js, steward-events.static.e2e.js, steward-inbox.e2e.js 等 6 件 |
| GET | `/api/steward/memory` | exact | token | 13g-steward.js · `handleStewardApiRoutes` | action-feedback.static.e2e.js, privacy-text-export.e2e.js, rail-pocket.browser.e2e.js 等 9 件 |
| GET | `/api/steward/memory/export` | exact | token | 13g-steward.js · `handleStewardApiRoutes` | privacy-text-export.e2e.js, steward-memory.e2e.js |
| POST | `/api/steward/memory/edit` | exact | token | 13g-steward.js · `handleStewardApiRoutes` | steward-memory.e2e.js, steward-settings.static.e2e.js, steward-settings-kept.test.js |
| POST | `/api/steward/memory/veto` | exact | token | 13g-steward.js · `handleStewardApiRoutes` | steward-memory.e2e.js, steward-settings.static.e2e.js, steward-journals.test.js |
| POST | `/api/steward/memory/restore` | exact | token | 13g-steward.js · `handleStewardApiRoutes` | steward-memory.e2e.js, steward-settings.static.e2e.js |
| POST | `/api/steward/memory/clear` | exact | token | 13g-steward.js · `handleStewardApiRoutes` | action-feedback.static.e2e.js, steward-memory.e2e.js, steward-settings.static.e2e.js |
| GET | `/api/steward/decisions` | exact | token | 13g-steward.js · `handleStewardApiRoutes` | steward-decisions.e2e.js, steward-settings.e2e.js, steward-settings.static.e2e.js 等 7 件 |
| GET | `/api/steward/delivery` | exact | token | 13h-steward-runner.js · `handleStewardRunnerApiRoutes` | hyperlink-late-jobs.e2e.js, steward-delivery-history.browser.e2e.js, steward-delivery.browser.e2e.js 等 5 件 |
| GET | `/api/steward/arbiter` | exact | token self | 13h-steward-runner.js · `handleStewardRunnerApiRoutes` | focus-rail.browser.e2e.js, net-token-replay.static.e2e.js, session-stop-execution.e2e.js 等 15 件 |
| POST | `/api/steward/arbiter/prioritize` | exact | token self | 13h-steward-runner.js · `handleStewardRunnerApiRoutes` | steward-board.static.e2e.js, steward-drawer.static.e2e.js, thread-arbiter.e2e.js 等 5 件 |
| POST | `/api/steward/reset` | exact | token self | 13h-steward-runner.js · `handleStewardRunnerApiRoutes` | steward-conversation.static.e2e.js, steward-new-conversation.browser.e2e.js, steward-talk-kept.test.js |
| POST | `/api/steward/visit` | exact | token self | 13h-steward-runner.js · `handleStewardRunnerApiRoutes` | external-bot-setup.browser.e2e.js, first-screen-cls.browser.e2e.js, hyperlink-works.browser.e2e.js 等 12 件 |
| POST | `/api/steward/act` | exact | token self | 13h-steward-runner.js · `handleStewardRunnerApiRoutes` | artifacts.e2e.js, classic-window-live-steer.e2e.js, event-stream-client.browser.e2e.js 等 41 件 |
| POST | `/api/steward/message` | exact | token self | 13h-steward-runner.js · `handleStewardRunnerApiRoutes` | classic-window-live-steer.e2e.js, event-stream.e2e.js, external-bot-setup.e2e.js 等 24 件 |

## work-data(9)

| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |
|---|---|---|---|---|---|
| GET | `/api/work-data/hygiene` | exact | token | 13ah-work-data-setup.js · `handle` | work-data-hygiene-http.test.js, work-data-settings-hygiene.test.js, work-data-hygiene.browser.e2e.js |
| GET | `/api/work-data/hygiene/plan` | exact | token | 13ah-work-data-setup.js · `handle` | work-data-hygiene-http.test.js, work-data-settings-hygiene.test.js |
| POST | `/api/work-data/hygiene/quarantine` | exact | token | 13ah-work-data-setup.js · `handle` | work-data-hygiene-http.test.js, work-data-settings-hygiene.test.js, work-data-hygiene.browser.e2e.js |
| POST | `/api/work-data/hygiene/undo` | exact | token | 13ah-work-data-setup.js · `handle` | work-data-hygiene-http.test.js, work-data-settings-hygiene.test.js |
| GET | `/api/work-data/status` | exact | token | 13ah-work-data-setup.js · `handle` | cli-semantic-lifetime.e2e.js, data-backup.e2e.js, desktop-lifetime.e2e.js 等 15 件 |
| GET | `/api/work-data/results/` | prefix | token | 13ah-work-data-setup.js · `handle` | harness.test.js, work-data-production-host.test.js, work-data-settings.test.js 等 7 件 |
| POST | `/api/work-data/jobs` | exact | token | 13ah-work-data-setup.js · `handle` | cli-semantic-lifetime.e2e.js, desktop-lifetime.e2e.js, surface-hardening-w2.e2e.js 等 19 件 |
| POST | `/api/work-data/uploads` | exact | token | 13ah-work-data-setup.js · `handle` | external-bots-retry-api.test.js, net-errors.test.js, work-data-hygiene-http.test.js 等 8 件 |
| GET/POST | `/api/work-data/jobs/` | prefix | token | 13ah-work-data-setup.js · `handle` | desktop-lifetime.e2e.js, work-data-encryption-withdrawal.test.js, work-data-handoff-status-race.test.js 等 13 件 |

## 域路由委派(handleApi → 域 handler)

- 13-http-router.js · `handleApi` → `handleSessionApiRoutes`
- 13-http-router.js · `handleApi` → `handleMissionsApiRoutes`
- 13-http-router.js · `handleApi` → `handleInterventionApiRoutes`
- 13-http-router.js · `handleApi` → `handleAgentRunApiRoutes`
- 13-http-router.js · `handleApi` → `handleMcpApiRoutes`
- 13-http-router.js · `handleApi` → `handleCheckpointApiRoutes`
- 13-http-router.js · `handleApi` → `handleSteerApiRoute`
- 13-http-router.js · `handleApi` → `handleAudioApiRoutes`
- 13-http-router.js · `handleApi` → `handleOverlayApiRoutes`
- 13-http-router.js · `handleApi` → `handleSchedulerApiRoutes`
- 13b-api-domain-routes.js · `handleMcpApiRoutes` → `handleMigrationApiRoutes`
