# 后端模块依赖图（第 103b／104 波）

> 本文件由 `node dev-harness/module-dependency-graph.js --write` 从 `app/src/manifest.json` 与源码生成。请勿手改。
> `provides/requires` 是构建期拼接作用域的显式契约；运行时仍执行单文件 `app/server.js`。

## 摘要

| 模块 | 顶层符号 | 跨模块符号引用 | 模块边 | 前向边 | 重复导出 | 强连通分量 |
|---:|---:|---:|---:|---:|---:|---:|
| 200 | 5903 | 5697 | 1285 | 74 | 0 | 1 |

“前向边”表示较早拼接的模块引用较晚模块，依赖函数提升或延迟执行；它不是自动判错，但已由债务上限锁住，禁止无评审增加。

## 模块清单

| # | 模块 | 层 | provides | requires | 直接依赖 |
|---:|---|---|---:|---:|---:|
| 0 | `00-boot.js` | bootstrap | 198 | 7 | 4 |
| 1 | `00b-ruyi-names.js` | bootstrap | 6 | 0 | 0 |
| 2 | `00c-program-start.js` | bootstrap | 14 | 0 | 0 |
| 3 | `01b-route-auth.js` | foundation | 1 | 0 | 0 |
| 4 | `01c-runtime-flags.js` | foundation | 42 | 0 | 0 |
| 5 | `01d-win-cmdline.js` | foundation | 16 | 4 | 1 |
| 6 | `01e-permission-modes.js` | foundation | 19 | 1 | 1 |
| 7 | `01f-agent-cli-types.js` | foundation | 4 | 1 | 1 |
| 8 | `01g-server-ownership.js` | foundation | 1 | 0 | 0 |
| 9 | `01i-privacy-rules.js` | foundation | 1 | 0 | 0 |
| 10 | `01h-privacy-core.js` | foundation | 1 | 1 | 1 |
| 11 | `01m-privacy-regex.js` | foundation | 1 | 1 | 1 |
| 12 | `01j-local-crypto.js` | foundation | 1 | 0 | 0 |
| 13 | `01-config.js` | foundation | 244 | 81 | 14 |
| 14 | `01k-credential-vault.js` | foundation | 1 | 8 | 4 |
| 15 | `01l-credential-recovery.js` | foundation | 2 | 13 | 3 |
| 16 | `01n-work-data-crypto.js` | foundation | 1 | 1 | 1 |
| 17 | `01o-work-data-keys.js` | foundation | 2 | 0 | 0 |
| 18 | `01r-work-data-chunks.js` | foundation | 1 | 1 | 1 |
| 19 | `01p-work-data-store.js` | foundation | 1 | 2 | 2 |
| 20 | `01q-work-data-records.js` | foundation | 1 | 2 | 2 |
| 21 | `01s-work-data-journals.js` | foundation | 1 | 3 | 3 |
| 22 | `01t-work-data-recovery.js` | foundation | 1 | 0 | 0 |
| 23 | `01v-work-data-manifest.js` | foundation | 1 | 0 | 0 |
| 24 | `01w-work-data-native-publish.js` | foundation | 1 | 1 | 1 |
| 25 | `01x-work-data-migration-codecs.js` | foundation | 1 | 2 | 2 |
| 26 | `01z-work-data-root-authority.js` | foundation | 1 | 8 | 3 |
| 27 | `01af-work-data-attachment-chunks.js` | unclassified | 1 | 1 | 1 |
| 28 | `01ag-work-data-attachment-reader.js` | unclassified | 1 | 3 | 3 |
| 29 | `01ah-work-data-attachment-catalog.js` | unclassified | 1 | 0 | 0 |
| 30 | `01ai-work-data-attachment-store.js` | unclassified | 1 | 1 | 1 |
| 31 | `01aj-work-data-attachment-catalogs.js` | unclassified | 1 | 3 | 3 |
| 32 | `01ak-work-data-attachment-runtime.js` | unclassified | 1 | 4 | 4 |
| 33 | `01al-work-data-uploads-owner.js` | unclassified | 1 | 2 | 2 |
| 34 | `01aa-work-data-tree.js` | unclassified | 1 | 1 | 1 |
| 35 | `01ae-work-data-maintenance-result.js` | unclassified | 1 | 1 | 1 |
| 36 | `01ab-work-data-full-snapshot.js` | unclassified | 1 | 10 | 10 |
| 37 | `01ad-work-data-migration-host.js` | unclassified | 1 | 5 | 5 |
| 38 | `01ac-work-data-root-hygiene.js` | unclassified | 1 | 3 | 3 |
| 39 | `02c-turn-segments.js` | foundation | 3 | 0 | 0 |
| 40 | `02d-session-overrides.js` | foundation | 31 | 5 | 1 |
| 41 | `02e-session-engine-route.js` | foundation | 4 | 1 | 1 |
| 42 | `02f-turn-effect-kinds.js` | foundation | 26 | 0 | 0 |
| 43 | `02-session-store.js` | foundation | 507 | 108 | 23 |
| 44 | `03a-attachment-text.js` | foundation | 2 | 0 | 0 |
| 45 | `03-bridge-guard.js` | foundation | 157 | 51 | 9 |
| 46 | `03a-privacy-gateway.js` | foundation | 1 | 2 | 2 |
| 47 | `03aa-thread-workspace.js` | unclassified | 1 | 1 | 1 |
| 48 | `03b-privacy-local-drive.js` | foundation | 1 | 0 | 0 |
| 49 | `03c-component-rules.js` | foundation | 2 | 0 | 0 |
| 50 | `04-visual-pipeline.js` | foundation | 2 | 0 | 0 |
| 51 | `03c-model-dispatch-context.js` | foundation | 1 | 0 | 0 |
| 52 | `04l-mcp-protocol.js` | foundation | 1 | 0 | 0 |
| 53 | `04m-question-form.js` | foundation | 1 | 0 | 0 |
| 54 | `04-permission-runtime.js` | foundation | 258 | 78 | 19 |
| 55 | `04-desktop-shell.js` | foundation | 1 | 13 | 4 |
| 56 | `04f-toolbox-services.js` | foundation | 40 | 25 | 5 |
| 57 | `04h-provider-http.js` | foundation | 22 | 2 | 2 |
| 58 | `04ha-provider-history-fit.js` | unclassified | 43 | 0 | 0 |
| 59 | `04i-provider-anthropic.js` | foundation | 65 | 2 | 2 |
| 60 | `04i-provider-wire.js` | foundation | 90 | 29 | 3 |
| 61 | `04j-hanzi-pinyin.js` | foundation | 1 | 0 | 0 |
| 62 | `04j-voice-lexicon.js` | foundation | 1 | 0 | 0 |
| 63 | `04j-voice-learn.js` | foundation | 1 | 2 | 2 |
| 64 | `04ja-hyperlink-modules.js` | unclassified | 2 | 4 | 1 |
| 65 | `04jb-hyperlink-index.js` | unclassified | 1 | 2 | 1 |
| 66 | `04jc-hyperlink-receipts.js` | unclassified | 1 | 8 | 4 |
| 67 | `04jd-hyperlink-tasks.js` | unclassified | 1 | 2 | 2 |
| 68 | `04je-hyperlink-files.js` | unclassified | 1 | 4 | 2 |
| 69 | `04jf-hyperlink-timeline.js` | unclassified | 1 | 2 | 2 |
| 70 | `04jg-hyperlink-tickets.js` | unclassified | 1 | 4 | 2 |
| 71 | `04jh-hyperlink-threads.js` | unclassified | 1 | 0 | 0 |
| 72 | `04js-motion-policy.js` | unclassified | 1 | 0 | 0 |
| 73 | `04jsa-motion-timing.js` | unclassified | 1 | 1 | 1 |
| 74 | `04jss-motion-phases.js` | unclassified | 1 | 2 | 2 |
| 75 | `04jt-motion-assessment.js` | unclassified | 1 | 3 | 3 |
| 76 | `04ju-hyperlink-catalog.js` | unclassified | 1 | 6 | 4 |
| 77 | `04jw-hyperlink-transfer.js` | unclassified | 1 | 2 | 2 |
| 78 | `04jx-hyperlink-sync.js` | unclassified | 2 | 2 | 2 |
| 79 | `04jy-motion-evidence.js` | unclassified | 1 | 3 | 3 |
| 80 | `04jya-motion-intent.js` | unclassified | 1 | 2 | 2 |
| 81 | `04jyb-motion-coach.js` | unclassified | 1 | 3 | 3 |
| 82 | `04jyc-motion-set.js` | unclassified | 1 | 3 | 3 |
| 83 | `04jyd-motion-sequence.js` | unclassified | 1 | 2 | 2 |
| 84 | `04jye-motion-revision.js` | unclassified | 1 | 5 | 5 |
| 85 | `04jyf-motion-costs.js` | unclassified | 1 | 1 | 1 |
| 86 | `04jyz-motion-brief.js` | unclassified | 1 | 14 | 13 |
| 87 | `04jz-hyperlink-plans.js` | unclassified | 2 | 5 | 4 |
| 88 | `04k-hyperlink.js` | foundation | 0 | 42 | 16 |
| 89 | `04ka-motion-library.js` | unclassified | 1 | 6 | 5 |
| 90 | `04kb-motion-module.js` | unclassified | 1 | 17 | 12 |
| 91 | `04kc-media-modules.js` | unclassified | 0 | 5 | 4 |
| 92 | `05a-cli-live-rights.js` | engine | 4 | 0 | 0 |
| 93 | `05-claude-engine.js` | engine | 90 | 162 | 28 |
| 94 | `05b-kimi-bridge.js` | engine | 139 | 99 | 21 |
| 95 | `05c-kimi-search-policy.js` | engine | 43 | 14 | 2 |
| 96 | `05d-kimi-prompt-parts.js` | engine | 15 | 4 | 2 |
| 97 | `06-provider-engine.js` | engine | 183 | 88 | 20 |
| 98 | `06b-prompt-registry.js` | engine | 10 | 1 | 1 |
| 99 | `06c-agent-loop-hooks.js` | engine | 1 | 3 | 2 |
| 100 | `06h-retrieval-index.js` | engine | 12 | 0 | 0 |
| 101 | `06h1-search-words.js` | unclassified | 1 | 0 | 0 |
| 102 | `06h9-semantic-policy.js` | unclassified | 2 | 0 | 0 |
| 103 | `06hb-semantic-runtime.js` | unclassified | 4 | 0 | 0 |
| 104 | `06ha-semantic-retrieval.js` | unclassified | 4 | 2 | 2 |
| 105 | `06i-steward-core.js` | engine | 241 | 2 | 2 |
| 106 | `06d-memory-domain.js` | engine | 236 | 63 | 14 |
| 107 | `06hc-memory-semantic.js` | unclassified | 6 | 29 | 7 |
| 108 | `06e-mission-domain.js` | engine | 3 | 15 | 5 |
| 109 | `06f-autonomy-grants.js` | engine | 25 | 12 | 5 |
| 110 | `06g-resource-leases.js` | engine | 64 | 15 | 5 |
| 111 | `06ga-shared-resources.js` | unclassified | 0 | 16 | 3 |
| 112 | `06j-scheduler-core.js` | engine | 51 | 0 | 0 |
| 113 | `06k-config-patch.js` | engine | 1 | 26 | 8 |
| 114 | `06x-tool-batch.js` | engine | 16 | 2 | 1 |
| 115 | `06y-tool-directory.js` | engine | 36 | 2 | 2 |
| 116 | `06z-turn-notes.js` | engine | 15 | 0 | 0 |
| 117 | `07-autonomy.js` | orchestration | 181 | 166 | 28 |
| 118 | `08-agent-runs.js` | orchestration | 173 | 193 | 31 |
| 119 | `09b-replan-ledger.js` | orchestration | 12 | 5 | 1 |
| 120 | `09d-token-estimation.js` | orchestration | 26 | 2 | 2 |
| 121 | `09-workflow.js` | orchestration | 49 | 374 | 34 |
| 122 | `09c-thread-relay.js` | orchestration | 1 | 51 | 13 |
| 123 | `10-context-governance.js` | orchestration | 290 | 157 | 29 |
| 124 | `10b-turn-end.js` | orchestration | 1 | 39 | 7 |
| 125 | `10c-document-search.js` | orchestration | 1 | 0 | 0 |
| 126 | `11-native-tools.js` | tools | 353 | 73 | 14 |
| 127 | `11b-file-text-io.js` | tools | 1 | 0 | 0 |
| 128 | `11c-file-visual-io.js` | tools | 1 | 3 | 3 |
| 129 | `11d-media-inspection.js` | tools | 1 | 7 | 4 |
| 130 | `11e-media-generation.js` | tools | 1 | 4 | 3 |
| 131 | `11f-motion-reference.js` | tools | 1 | 0 | 0 |
| 132 | `11g-hyperlink-wake.js` | tools | 1 | 15 | 6 |
| 133 | `12-tool-dispatch.js` | tools | 202 | 288 | 33 |
| 134 | `12b-agent-sub-workspaces.js` | tools | 169 | 54 | 14 |
| 135 | `13f-native-tool-schemas.js` | transport | 5 | 1 | 1 |
| 136 | `13-http-router.js` | transport | 81 | 299 | 40 |
| 137 | `13bq-hyperlink-page.js` | unclassified | 2 | 16 | 6 |
| 138 | `13b-api-domain-routes.js` | transport | 45 | 81 | 14 |
| 139 | `13c-overlay-routes.js` | transport | 12 | 15 | 4 |
| 140 | `13d-core-domain-routes.js` | transport | 45 | 153 | 15 |
| 141 | `13e-pretender-index.js` | transport | 61 | 44 | 9 |
| 142 | `13i-steward-inbox.js` | transport | 96 | 41 | 13 |
| 143 | `13j-steward-tool-base.js` | transport | 138 | 59 | 17 |
| 144 | `13aa-steward-delivery.js` | unclassified | 11 | 37 | 7 |
| 145 | `13k-steward-threads.js` | transport | 61 | 177 | 24 |
| 146 | `13l-steward-ops.js` | transport | 68 | 179 | 26 |
| 147 | `13g-steward.js` | transport | 23 | 85 | 14 |
| 148 | `13m-steward-runner-base.js` | transport | 49 | 20 | 8 |
| 149 | `13n-steward-arbiter.js` | transport | 42 | 18 | 6 |
| 150 | `13o-steward-runner-prompt.js` | transport | 27 | 72 | 19 |
| 151 | `13p-steward-runner-actions.js` | transport | 47 | 73 | 15 |
| 152 | `13p1-steward-checks.js` | unclassified | 25 | 28 | 13 |
| 153 | `13q-steward-runner-turn.js` | transport | 49 | 99 | 20 |
| 154 | `13h-steward-runner.js` | transport | 7 | 51 | 15 |
| 155 | `13br-thread-say.js` | unclassified | 5 | 28 | 8 |
| 156 | `13bs-thread-follow.js` | unclassified | 11 | 14 | 6 |
| 157 | `13l1-steward-resource-scope.js` | unclassified | 57 | 9 | 7 |
| 158 | `13r-event-stream.js` | transport | 25 | 23 | 8 |
| 159 | `13s-scheduler.js` | transport | 81 | 56 | 11 |
| 160 | `13t-steward-schedule.js` | transport | 31 | 61 | 14 |
| 161 | `13u-migration-center.js` | transport | 140 | 55 | 16 |
| 162 | `13y-external-bot-credentials.js` | transport | 1 | 8 | 4 |
| 163 | `13ab-privacy-api.js` | unclassified | 4 | 39 | 16 |
| 164 | `13ac-mcp-consumer.js` | unclassified | 2 | 41 | 13 |
| 165 | `13ad-memory-cli-relay.js` | unclassified | 1 | 24 | 8 |
| 166 | `13ae-cli-business-services.js` | unclassified | 6 | 75 | 14 |
| 167 | `13af-internal-mcp-relay.js` | unclassified | 1 | 45 | 16 |
| 168 | `13ag-work-data-maintenance.js` | unclassified | 19 | 86 | 25 |
| 169 | `13at-work-data-restore-uploads.js` | unclassified | 1 | 1 | 1 |
| 170 | `13av-work-data-handoff-claim.js` | unclassified | 1 | 0 | 0 |
| 171 | `13ah-work-data-setup.js` | unclassified | 6 | 33 | 12 |
| 172 | `13ai-work-data-worker.js` | unclassified | 1 | 3 | 3 |
| 173 | `13aj-work-data-control.js` | unclassified | 1 | 1 | 1 |
| 174 | `13al-work-data-maintenance-http.js` | unclassified | 1 | 3 | 1 |
| 175 | `13an-work-data-disposable-tree.js` | unclassified | 1 | 0 | 0 |
| 176 | `13ak-work-data-cold-operations.js` | unclassified | 1 | 10 | 9 |
| 177 | `13am-work-data-maintenance-runtime.js` | unclassified | 1 | 11 | 9 |
| 178 | `13ao-session-related.js` | unclassified | 1 | 2 | 2 |
| 179 | `13ap-session-fulltext-index.js` | unclassified | 4 | 34 | 15 |
| 180 | `13as-session-fulltext-consumers.js` | unclassified | 11 | 31 | 13 |
| 181 | `13ba-media-image-contract.js` | unclassified | 1 | 1 | 1 |
| 182 | `13bb-media-derived-store.js` | unclassified | 1 | 2 | 2 |
| 183 | `13bc-media-image-processor.js` | unclassified | 1 | 0 | 0 |
| 184 | `13bd-media-image-service.js` | unclassified | 1 | 1 | 1 |
| 185 | `13be-media-image-host.js` | unclassified | 1 | 33 | 16 |
| 186 | `13aq-work-data-native-adapters.js` | unclassified | 1 | 20 | 15 |
| 187 | `13ar-work-data-verifier-entry.js` | unclassified | 1 | 3 | 2 |
| 188 | `13aw-work-data-root-preference.js` | unclassified | 1 | 1 | 1 |
| 189 | `13bk-data-backup-format.js` | unclassified | 1 | 0 | 0 |
| 190 | `13bl-data-folders.js` | unclassified | 1 | 1 | 1 |
| 191 | `13bm-data-backup.js` | unclassified | 1 | 2 | 2 |
| 192 | `13bn-data-restore.js` | unclassified | 1 | 2 | 2 |
| 193 | `13bo-data-home.js` | unclassified | 1 | 2 | 2 |
| 194 | `13bp-data-backup-host.js` | unclassified | 1 | 42 | 13 |
| 195 | `13ax-desktop-lifetime.js` | unclassified | 12 | 18 | 9 |
| 196 | `13ax-work-data-attachment-upload.js` | unclassified | 3 | 9 | 5 |
| 197 | `13au-work-data-runtime-host.js` | unclassified | 2 | 19 | 15 |
| 198 | `13bs-document-reading.js` | unclassified | 1 | 19 | 12 |
| 199 | `14-main.js` | entrypoint | 30 | 655 | 62 |

## 模块边

| 调用方 | 提供方 | 方向 | 符号 |
|---|---|---|---|
| `00-boot.js` | `01-config.js` | forward | `atomicWriteJson`, `readConfig` |
| `00-boot.js` | `02-session-store.js` | forward | `bumpMissionChangeSeq`, `overlayUnflushedSessionIndex`, `readSessionIndex` |
| `00-boot.js` | `05-claude-engine.js` | forward | `CLAUDE_ENDPOINT_PRESETS` |
| `00-boot.js` | `13e-pretender-index.js` | forward | `markPretenderIndexDirty` |
| `01-config.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `BUNDLED_PYTHON_RUNTIME`, `CONFIG_SCHEMA`, `DEFAULT_PORT`, `DesktopLifetimeHooks`, `InternalMcpHooks`, `MAX_BODY_BYTES`, `RUYI_EVENTS`, `RUYI_VENDOR_BIN_ON_PATH`, `RuyiHyperLink`, `SKILL_ID_RE`, `SemanticRuntimeHooks`, `SessionFullTextHooks`, `StringDecoder`, `URL`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `WorkDataSetupHooks`, `agentCliHomes`, `apiFailure`, `appRoot`, `cp`, `crypto`, `dataRoot`, `ensureDirs`, `externalRoot`, `findRuyiPackageRootFor`, `fs`, `fsp`, `isPkg`, `isSourceCheckout`, `normalizePricing`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `text` |
| `01-config.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID`, `canonicalRuyiMcpServerId`, `isRuyiMcpServerId`, `isToolboxServerId` |
| `01-config.js` | `00c-program-start.js` | backward | `foldersOfConnector`, `programFolders`, `programToStart`, `programsOfRuyi`, `workFoldersOfSettings` |
| `01-config.js` | `01b-route-auth.js` | backward | `ROUTE_AUTH` |
| `01-config.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `isBatchLauncher`, `launchOptions`, `startsBatchFile` |
| `01-config.js` | `01e-permission-modes.js` | backward | `CLAUDE_PERMISSION_MODE_MAP`, `PERMISSION_MODES`, `PERMISSION_MODE_ALIASES`, `agentRoleIsUntrusted`, `normalizeAgentRole` |
| `01-config.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_DEFAULT_TYPE`, `AGENT_CLI_TYPES`, `isAgentCliType`, `normalizeAgentCliType` |
| `01-config.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `01-config.js` | `03-bridge-guard.js` | forward | `existsExecutableAsync`, `pathWithinRoot` |
| `01-config.js` | `04-desktop-shell.js` | forward | `DesktopShell` |
| `01-config.js` | `04-permission-runtime.js` | forward | `activeChildren`, `logEvent`, `resolveExternalMcpServers`, `scanMcpSources` |
| `01-config.js` | `05-claude-engine.js` | forward | `configSecretValueOrCleared`, `configUrlOrCleared`, `sanitizeExternalMcpServer`, `sanitizeProvider` |
| `01-config.js` | `06-provider-engine.js` | forward | `normalizeStoragePolicy` |
| `01-config.js` | `07-autonomy.js` | forward | `DESKTOP_MCP_SERVER_ID`, `TOOL_PACK_DESCRIPTIONS`, `accPolicyHiddenToolNames`, `claudePermissionMode`, `getAgentRoleLibrary`, `nativeToolTier` |
| `01aa-work-data-tree.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `01ab-work-data-full-snapshot.js` | `00-boot.js` | backward | `path` |
| `01ab-work-data-full-snapshot.js` | `01aa-work-data-tree.js` | backward | `WorkDataTree` |
| `01ab-work-data-full-snapshot.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `01ab-work-data-full-snapshot.js` | `01k-credential-vault.js` | backward | `CredentialVault` |
| `01ab-work-data-full-snapshot.js` | `01n-work-data-crypto.js` | backward | `WorkDataCrypto` |
| `01ab-work-data-full-snapshot.js` | `01o-work-data-keys.js` | backward | `WorkDataKeys` |
| `01ab-work-data-full-snapshot.js` | `01q-work-data-records.js` | backward | `WorkDataRecords` |
| `01ab-work-data-full-snapshot.js` | `01r-work-data-chunks.js` | backward | `WorkDataChunks` |
| `01ab-work-data-full-snapshot.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `01ab-work-data-full-snapshot.js` | `01x-work-data-migration-codecs.js` | backward | `WorkDataMigrationCodecs` |
| `01ac-work-data-root-hygiene.js` | `01-config.js` | backward | `atomicWriteJson` |
| `01ac-work-data-root-hygiene.js` | `01aa-work-data-tree.js` | backward | `WorkDataTree` |
| `01ac-work-data-root-hygiene.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `01ad-work-data-migration-host.js` | `01aa-work-data-tree.js` | backward | `WorkDataTree` |
| `01ad-work-data-migration-host.js` | `01o-work-data-keys.js` | backward | `WorkDataKeys` |
| `01ad-work-data-migration-host.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `01ad-work-data-migration-host.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `01ad-work-data-migration-host.js` | `01x-work-data-migration-codecs.js` | backward | `WorkDataMigrationCodecs` |
| `01ae-work-data-maintenance-result.js` | `00-boot.js` | backward | `path` |
| `01af-work-data-attachment-chunks.js` | `01n-work-data-crypto.js` | backward | `WorkDataCrypto` |
| `01ag-work-data-attachment-reader.js` | `00-boot.js` | backward | `path` |
| `01ag-work-data-attachment-reader.js` | `01af-work-data-attachment-chunks.js` | backward | `WorkDataAttachmentChunks` |
| `01ag-work-data-attachment-reader.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `01ai-work-data-attachment-store.js` | `01af-work-data-attachment-chunks.js` | backward | `WorkDataAttachmentChunks` |
| `01aj-work-data-attachment-catalogs.js` | `01-config.js` | backward | `atomicWriteJson` |
| `01aj-work-data-attachment-catalogs.js` | `01ah-work-data-attachment-catalog.js` | backward | `WorkDataAttachmentCatalog` |
| `01aj-work-data-attachment-catalogs.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `01ak-work-data-attachment-runtime.js` | `01af-work-data-attachment-chunks.js` | backward | `WorkDataAttachmentChunks` |
| `01ak-work-data-attachment-runtime.js` | `01ag-work-data-attachment-reader.js` | backward | `WorkDataAttachmentReader` |
| `01ak-work-data-attachment-runtime.js` | `01ai-work-data-attachment-store.js` | backward | `WorkDataAttachmentStore` |
| `01ak-work-data-attachment-runtime.js` | `01aj-work-data-attachment-catalogs.js` | backward | `WorkDataAttachmentCatalogs` |
| `01al-work-data-uploads-owner.js` | `01af-work-data-attachment-chunks.js` | backward | `WorkDataAttachmentChunks` |
| `01al-work-data-uploads-owner.js` | `01ak-work-data-attachment-runtime.js` | backward | `WorkDataAttachmentRuntime` |
| `01d-win-cmdline.js` | `00c-program-start.js` | backward | `commandInterpreter`, `launcherTarget`, `programToStart`, `takenFromStartFolder` |
| `01e-permission-modes.js` | `00b-ruyi-names.js` | backward | `canonicalRuyiMcpServerId` |
| `01f-agent-cli-types.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn` |
| `01h-privacy-core.js` | `01i-privacy-rules.js` | backward | `PrivacyRuleCatalog` |
| `01k-credential-vault.js` | `00-boot.js` | backward | `URL`, `fsp`, `path`, `paths` |
| `01k-credential-vault.js` | `01-config.js` | backward | `DurableJsonStore`, `atomicWriteJson` |
| `01k-credential-vault.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `01k-credential-vault.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `01l-credential-recovery.js` | `00-boot.js` | backward | `URL`, `fsp`, `path`, `paths` |
| `01l-credential-recovery.js` | `01-config.js` | backward | `DurableJsonStore`, `atomicWriteJson`, `configEmitWritten`, `invalidateConfigReads`, `lastGoodConfig`, `mutateConfig`, `normalizeConfig`, `readConfig` |
| `01l-credential-recovery.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `01m-privacy-regex.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `01n-work-data-crypto.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `01p-work-data-store.js` | `01n-work-data-crypto.js` | backward | `WorkDataCrypto` |
| `01p-work-data-store.js` | `01r-work-data-chunks.js` | backward | `WorkDataChunks` |
| `01q-work-data-records.js` | `01n-work-data-crypto.js` | backward | `WorkDataCrypto` |
| `01q-work-data-records.js` | `01r-work-data-chunks.js` | backward | `WorkDataChunks` |
| `01r-work-data-chunks.js` | `01n-work-data-crypto.js` | backward | `WorkDataCrypto` |
| `01s-work-data-journals.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `01s-work-data-journals.js` | `01q-work-data-records.js` | backward | `WorkDataRecords` |
| `01s-work-data-journals.js` | `01r-work-data-chunks.js` | backward | `WorkDataChunks` |
| `01w-work-data-native-publish.js` | `01v-work-data-manifest.js` | backward | `WorkDataManifest` |
| `01x-work-data-migration-codecs.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `01x-work-data-migration-codecs.js` | `01q-work-data-records.js` | backward | `WorkDataRecords` |
| `01z-work-data-root-authority.js` | `00-boot.js` | backward | `WorkDataRootHooks`, `_workDataStableAliases`, `_workDataStableBase`, `dataRoot`, `dataRootAliases`, `paths` |
| `01z-work-data-root-authority.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `01z-work-data-root-authority.js` | `01v-work-data-manifest.js` | backward | `WorkDataManifest` |
| `02-session-store.js` | `00-boot.js` | backward | `EventStreamHooks`, `MediaImageHooks`, `MemorySemanticHooks`, `RUYI_EVENTS`, `SESSION_SCHEMA`, `SKILL_ID_RE`, `SessionExecutionHooks`, `SessionFullTextHooks`, `ThreadWorkspace`, `WorkDataAttachmentUploadHooks`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `crypto`, `ensureDirs`, `fs`, `fsp`, `makeId`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `samePathKey`, `zlib` |
| `02-session-store.js` | `01-config.js` | backward | `DurableJsonStore`, `STORAGE_READ_TRANSIENT`, `assertSessionIdForPath`, `atomicWriteJson`, `bootCliPathProbesPending`, `cliPathsProvisionalActive`, `cliPathsScopeEntered`, `dropDamagedCopies`, `endProvisionalCliPaths`, `keepDamagedCopy`, `mutateConfig`, `noteSessionsDirOwnWrite`, `readConfig`, `readFileTail`, `readForUpdate`, `runWithProvisionalCliPaths`, `safeSessionId`, `selectedAgentCli`, `sessionPath`, `sessionWriteChains`, `storageFailure` |
| `02-session-store.js` | `01c-runtime-flags.js` | backward | `MEMORY_FIXED_SELECTION_HARD_MAX` |
| `02-session-store.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `02-session-store.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `02-session-store.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `02-session-store.js` | `01o-work-data-keys.js` | backward | `WorkDataKeys` |
| `02-session-store.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `02-session-store.js` | `01q-work-data-records.js` | backward | `WorkDataRecords` |
| `02-session-store.js` | `01r-work-data-chunks.js` | backward | `WorkDataChunks` |
| `02-session-store.js` | `02d-session-overrides.js` | backward | `applySessionDesktopToolsOverride`, `applySessionPermissionModeOverride`, `endThreadConsent`, `normalizeSessionDesktopTools`, `normalizeSessionPermissionMode`, `permissionModeStricter`, `sessionDesktopToolsOverrides`, `sessionEngineRouteOverrides`, `sessionEngineRouteScopeOverrides`, `sessionPermissionModeOf`, `sessionPermissionModeOverrides`, `sessionWatchOverrides`, `settingsPermissionMode` |
| `02-session-store.js` | `02e-session-engine-route.js` | backward | `inferSessionEngineRoute`, `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig` |
| `02-session-store.js` | `02f-turn-effect-kinds.js` | backward | `ARTIFACT_OUTPUT_PATH_KEYS`, `IRREVERSIBLE_LEDGER_MAX`, `TURN_SUMMARY_COMMAND_TOOLS`, `TURN_SUMMARY_FILE_TOOLS`, `TURN_SUMMARY_KNOWN_TOOLS`, `irreversibleDetail`, `irreversibleToolKind`, `isBridgedWriteTool`, `unprefixedBridgedName`, `unwrapToolInvokeCall` |
| `02-session-store.js` | `03-bridge-guard.js` | forward | `guardFileToolPath`, `isUserFileInDataRoot`, `isWorkbenchOwnFile`, `normalizeCwd`, `pathWithinRoot`, `realpathForContainment` |
| `02-session-store.js` | `04-desktop-shell.js` | forward | `DesktopShell` |
| `02-session-store.js` | `04-permission-runtime.js` | forward | `activeChildren`, `logEvent`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `requestSessionExecutionStop`, `sessionExecutionSnapshot`, `stopSession`, `turnSettlers` |
| `02-session-store.js` | `06-provider-engine.js` | forward | `recordEngineTranscript` |
| `02-session-store.js` | `06b-prompt-registry.js` | forward | `PROMPT_PACK_VERSION` |
| `02-session-store.js` | `06f-autonomy-grants.js` | forward | `revokeAllGrants` |
| `02-session-store.js` | `07-autonomy.js` | forward | `activeAgentRuns`, `agentRunDir` |
| `02-session-store.js` | `08-agent-runs.js` | forward | `appendAgentRunEvent`, `bumpRunIntervention`, `listAgentRuns`, `saveAgentRun` |
| `02-session-store.js` | `11-native-tools.js` | forward | `gitReadOnlyGuard`, `runGit` |
| `02-session-store.js` | `13e-pretender-index.js` | forward | `markPretenderIndexDirty` |
| `02d-session-overrides.js` | `01e-permission-modes.js` | backward | `AGENT_ROLE_MODE_RANK`, `PERMISSION_MODES`, `agentRoleParentMode`, `permissionModeFrom`, `resolvePermissionMode` |
| `02e-session-engine-route.js` | `01f-agent-cli-types.js` | backward | `normalizeAgentCliType` |
| `03-bridge-guard.js` | `00-boot.js` | backward | `DataBackupHooks`, `MediaImageHooks`, `RuyiHyperLink`, `URL`, `WorkDataRootHooks`, `agentCliHomes`, `cp`, `crypto`, `dataRoot`, `dataRootAliases`, `decodeTextFileBytes`, `externalRoot`, `fs`, `fsp`, `isSourceCheckout`, `os`, `path`, `paths`, `samePathKey` |
| `03-bridge-guard.js` | `00c-program-start.js` | backward | `programToStart`, `spawnDetachedChecked` |
| `03-bridge-guard.js` | `01-config.js` | backward | `readConfig`, `spawnProbeAsync` |
| `03-bridge-guard.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `launchOptions`, `startsBatchFile` |
| `03-bridge-guard.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `03-bridge-guard.js` | `02-session-store.js` | backward | `BRIDGED_WRITE_PATH_ARGS`, `collectBridgedWriteTargets`, `journalConfirmAfterImages`, `journalCurrentFileImage`, `journalDir`, `journalPhysicalTarget`, `journalReadBefore`, `journalRecord`, `journalSessionCtx`, `kindForPath`, `reserveWorkspaceJournalFiles`, `sessionHeadIsWorkDataError`, `watchTurnFiles` |
| `03-bridge-guard.js` | `02f-turn-effect-kinds.js` | backward | `bridgedToolMayLeaveFiles`, `unprefixedBridgedName` |
| `03-bridge-guard.js` | `04-permission-runtime.js` | forward | `activeChildren`, `bundledComponentsDir`, `isEquivalentDesktopAccServer`, `logEvent`, `mcpDropInDirs`, `sanitizeServerId`, `scanToolboxComponents`, `toolboxComponentsDir` |
| `03-bridge-guard.js` | `05-claude-engine.js` | forward | `activeOpenAiProvider` |
| `03a-privacy-gateway.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `03a-privacy-gateway.js` | `01m-privacy-regex.js` | backward | `PrivacyRegex` |
| `03aa-thread-workspace.js` | `00-boot.js` | backward | `paths` |
| `04-desktop-shell.js` | `00-boot.js` | backward | `PS_UTF8_OUTPUT_PREAMBLE`, `cp`, `decodeConsoleText`, `fs`, `fsp`, `os`, `path` |
| `04-desktop-shell.js` | `00c-program-start.js` | backward | `commandInterpreter`, `programToStart`, `spawnDetachedChecked` |
| `04-desktop-shell.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `launchOptions` |
| `04-desktop-shell.js` | `04-permission-runtime.js` | backward | `killChildTree` |
| `04-permission-runtime.js` | `00-boot.js` | backward | `DesktopLifetimeHooks`, `OVERLAY_ID`, `RUYI_EVENTS`, `RuyiHyperLink`, `SessionExecutionHooks`, `SharedResources`, `URL`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `cp`, `crypto`, `dataRoot`, `decodeTextFileBytes`, `desktopLifetimeBootstrap`, `ensureDirs`, `externalRoot`, `fs`, `fsp`, `http`, `makeId`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse`, `samePathKey`, `text` |
| `04-permission-runtime.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID`, `isRuyiMcpServerId`, `isToolboxServerId` |
| `04-permission-runtime.js` | `00c-program-start.js` | backward | `foldersOfConnector`, `missingProgram`, `passedOver`, `programToStart` |
| `04-permission-runtime.js` | `01-config.js` | backward | `BROWSER_AUTOMATION_MODES`, `atomicWriteJson`, `bridgedEnvKeyStripped`, `bundledNodeExe`, `claudeKeepsConnector`, `configDegraded`, `configMutateChain`, `configReadGeneration`, `configWriteChain`, `desktopMcpDetectionPending`, `detectDesktopMcp`, `ensureDesktopMcpWarm`, `generateMcpConfig`, `lastGoodConfig`, `mutateConfig`, `normalizeConfig`, `readConfig`, `selectedAgentCli`, `syncMcpServersToClaude` |
| `04-permission-runtime.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `launchOptions` |
| `04-permission-runtime.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `04-permission-runtime.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `04-permission-runtime.js` | `02-session-store.js` | backward | `registerIntervention`, `settleIntervention` |
| `04-permission-runtime.js` | `02d-session-overrides.js` | backward | `LiveRightsHooks` |
| `04-permission-runtime.js` | `03a-attachment-text.js` | backward | `attachmentHead` |
| `04-permission-runtime.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04-permission-runtime.js` | `03c-component-rules.js` | backward | `ComponentRules`, `PublishedComponents` |
| `04-permission-runtime.js` | `03c-model-dispatch-context.js` | backward | `ModelDispatchContext` |
| `04-permission-runtime.js` | `04l-mcp-protocol.js` | backward | `McpProtocol` |
| `04-permission-runtime.js` | `04m-question-form.js` | backward | `QuestionForm` |
| `04-permission-runtime.js` | `05-claude-engine.js` | forward | `collectDisplayUrlRestores`, `maskKey`, `mcpArgsForDisplay`, `mcpLostValues`, `mcpUpsertEntry`, `restoreExternalMcpServerSecrets`, `sanitizeExternalMcpServer` |
| `04-permission-runtime.js` | `06d-memory-domain.js` | forward | `legacyAccMemoryMigrationComplete` |
| `04-permission-runtime.js` | `13d-core-domain-routes.js` | forward | `decideIntervention` |
| `04-permission-runtime.js` | `13f-native-tool-schemas.js` | forward | `MCP_TOOLS` |
| `04f-toolbox-services.js` | `00-boot.js` | backward | `RuyiHyperLink`, `URL`, `WorkDataMaintenanceHooks`, `cp`, `fs`, `http`, `path`, `safeJsonParse` |
| `04f-toolbox-services.js` | `01-config.js` | backward | `mutateConfig`, `readConfig`, `send` |
| `04f-toolbox-services.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04f-toolbox-services.js` | `03c-component-rules.js` | backward | `PublishedComponents` |
| `04f-toolbox-services.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `componentUpdate`, `componentUpdateNote`, `componentWithheld`, `componentWorkDir`, `dropStrayToolboxClients`, `enabledToolboxComponents`, `invalidateToolboxCache`, `killChildTree`, `logEvent`, `redact`, `scanToolboxComponents` |
| `04h-provider-http.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04h-provider-http.js` | `03c-model-dispatch-context.js` | backward | `ModelDispatchContext` |
| `04i-provider-anthropic.js` | `04h-provider-http.js` | backward | `providerBaseWithV1` |
| `04i-provider-anthropic.js` | `04ha-provider-history-fit.js` | backward | `toolCallExtras` |
| `04i-provider-wire.js` | `04h-provider-http.js` | backward | `providerApiBase`, `providerBaseWithV1`, `providerCompletionUrl`, `providerRequestHeaders`, `providerUploadVideo` |
| `04i-provider-wire.js` | `04ha-provider-history-fit.js` | backward | `applyConversationFits`, `applyLearnedHistoryFits`, `conversationKeys`, `mergeReasoningDetails`, `provenDrops`, `rememberConversationFits`, `toolCallExtras`, `withoutEmptyRows` |
| `04i-provider-wire.js` | `04i-provider-anthropic.js` | backward | `anthropicApiBase`, `anthropicCacheRetryBodyOn400`, `anthropicMessagesUrl`, `anthropicModelTraits`, `anthropicModelsUrl`, `anthropicRequestHeaders`, `anthropicRetryBodyOn400`, `applyAnthropicEffort`, `applyAnthropicOutputLimit`, `applyAnthropicTemperature`, `applyAnthropicTools`, `createAnthropicStreamDecoder`, `decodeAnthropicCompletion`, `encodeAnthropicMessages`, `encodeAnthropicQuick`, `normalizeAnthropicUsage` |
| `04j-voice-learn.js` | `04j-hanzi-pinyin.js` | backward | `HanziPinyin` |
| `04j-voice-learn.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `04ja-hyperlink-modules.js` | `00-boot.js` | backward | `fs`, `os`, `path`, `paths` |
| `04jb-hyperlink-index.js` | `00-boot.js` | backward | `fsp`, `path` |
| `04jc-hyperlink-receipts.js` | `00-boot.js` | backward | `crypto`, `fsp`, `path`, `paths`, `runKeyedChain` |
| `04jc-hyperlink-receipts.js` | `01-config.js` | backward | `atomicWriteJson` |
| `04jc-hyperlink-receipts.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04jc-hyperlink-receipts.js` | `04jb-hyperlink-index.js` | backward | `HyperLinkIndex` |
| `04jd-hyperlink-tasks.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04jd-hyperlink-tasks.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04je-hyperlink-files.js` | `00-boot.js` | backward | `crypto`, `fsp`, `path` |
| `04je-hyperlink-files.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jf-hyperlink-timeline.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04jf-hyperlink-timeline.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jg-hyperlink-tickets.js` | `00-boot.js` | backward | `fsp`, `path`, `runKeyedChain` |
| `04jg-hyperlink-tickets.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jsa-motion-timing.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jss-motion-phases.js` | `00-boot.js` | backward | `crypto` |
| `04jss-motion-phases.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jt-motion-assessment.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jt-motion-assessment.js` | `04jsa-motion-timing.js` | backward | `RuyiMotionTiming` |
| `04jt-motion-assessment.js` | `04jss-motion-phases.js` | backward | `RuyiMotionPhases` |
| `04ju-hyperlink-catalog.js` | `00-boot.js` | backward | `fsp`, `path`, `runKeyedChain` |
| `04ju-hyperlink-catalog.js` | `01-config.js` | backward | `atomicWriteJson` |
| `04ju-hyperlink-catalog.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04ju-hyperlink-catalog.js` | `04jf-hyperlink-timeline.js` | backward | `HyperLinkTimeline` |
| `04jw-hyperlink-transfer.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jw-hyperlink-transfer.js` | `04jf-hyperlink-timeline.js` | backward | `HyperLinkTimeline` |
| `04jx-hyperlink-sync.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jx-hyperlink-sync.js` | `04jf-hyperlink-timeline.js` | backward | `HyperLinkTimeline` |
| `04jy-motion-evidence.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jy-motion-evidence.js` | `04jsa-motion-timing.js` | backward | `RuyiMotionTiming` |
| `04jy-motion-evidence.js` | `04jt-motion-assessment.js` | backward | `RuyiMotionAssessment` |
| `04jya-motion-intent.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jya-motion-intent.js` | `04jy-motion-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jyb-motion-coach.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jyb-motion-coach.js` | `04jss-motion-phases.js` | backward | `RuyiMotionPhases` |
| `04jyb-motion-coach.js` | `04jy-motion-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jyc-motion-set.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jyc-motion-set.js` | `04jy-motion-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jyc-motion-set.js` | `04jya-motion-intent.js` | backward | `RuyiMotionIntent` |
| `04jyd-motion-sequence.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jyd-motion-sequence.js` | `04jya-motion-intent.js` | backward | `RuyiMotionIntent` |
| `04jye-motion-revision.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jye-motion-revision.js` | `04jsa-motion-timing.js` | backward | `RuyiMotionTiming` |
| `04jye-motion-revision.js` | `04jy-motion-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jye-motion-revision.js` | `04jya-motion-intent.js` | backward | `RuyiMotionIntent` |
| `04jye-motion-revision.js` | `04jyd-motion-sequence.js` | backward | `RuyiMotionSequence` |
| `04jyf-motion-costs.js` | `04jss-motion-phases.js` | backward | `RuyiMotionPhases` |
| `04jyz-motion-brief.js` | `00-boot.js` | backward | `fsp`, `path` |
| `04jyz-motion-brief.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jyz-motion-brief.js` | `04jf-hyperlink-timeline.js` | backward | `HyperLinkTimeline` |
| `04jyz-motion-brief.js` | `04jg-hyperlink-tickets.js` | backward | `HyperLinkTickets` |
| `04jyz-motion-brief.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jyz-motion-brief.js` | `04jss-motion-phases.js` | backward | `RuyiMotionPhases` |
| `04jyz-motion-brief.js` | `04jt-motion-assessment.js` | backward | `RuyiMotionAssessment` |
| `04jyz-motion-brief.js` | `04jy-motion-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jyz-motion-brief.js` | `04jya-motion-intent.js` | backward | `RuyiMotionIntent` |
| `04jyz-motion-brief.js` | `04jyc-motion-set.js` | backward | `RuyiMotionSet` |
| `04jyz-motion-brief.js` | `04jyd-motion-sequence.js` | backward | `RuyiMotionSequence` |
| `04jyz-motion-brief.js` | `04jye-motion-revision.js` | backward | `RuyiMotionRevision` |
| `04jyz-motion-brief.js` | `04jyf-motion-costs.js` | backward | `RuyiMotionCosts` |
| `04jz-hyperlink-plans.js` | `00-boot.js` | backward | `fsp`, `path` |
| `04jz-hyperlink-plans.js` | `01-config.js` | backward | `atomicWriteJson` |
| `04jz-hyperlink-plans.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jz-hyperlink-plans.js` | `04jf-hyperlink-timeline.js` | backward | `HyperLinkTimeline` |
| `04k-hyperlink.js` | `00-boot.js` | backward | `DataBackupHooks`, `RuyiHyperLink`, `WorkDataMaintenanceHooks`, `crypto`, `fs`, `fsp`, `path`, `paths`, `runKeyedChain` |
| `04k-hyperlink.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig` |
| `04k-hyperlink.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04k-hyperlink.js` | `04-permission-runtime.js` | backward | `bridgedToolFunctionName`, `bundledComponentOf`, `componentUpdateNote`, `componentWorkRoot`, `componentsWaiting`, `enabledToolboxComponents`, `isNativeToolName`, `mcpClientFingerprints`, `mcpClients`, `mcpEntryFingerprint`, `mcpShortHash`, `mcpToolAllowed`, `normalizeMcpToolResult`, `resolveExternalMcpServers`, `sanitizeServerId`, `scanToolboxComponents`, `toolboxMcpEntry` |
| `04k-hyperlink.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04k-hyperlink.js` | `04jb-hyperlink-index.js` | backward | `HyperLinkIndex` |
| `04k-hyperlink.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04k-hyperlink.js` | `04jd-hyperlink-tasks.js` | backward | `HyperLinkTasks` |
| `04k-hyperlink.js` | `04je-hyperlink-files.js` | backward | `HyperLinkFiles` |
| `04k-hyperlink.js` | `04jf-hyperlink-timeline.js` | backward | `HyperLinkTimeline` |
| `04k-hyperlink.js` | `04jg-hyperlink-tickets.js` | backward | `HyperLinkTickets` |
| `04k-hyperlink.js` | `04jh-hyperlink-threads.js` | backward | `HyperLinkThreads` |
| `04k-hyperlink.js` | `04ju-hyperlink-catalog.js` | backward | `createHyperLinkCatalog` |
| `04k-hyperlink.js` | `04jw-hyperlink-transfer.js` | backward | `createHyperLinkTransfer` |
| `04k-hyperlink.js` | `04jx-hyperlink-sync.js` | backward | `hyperlinkAlignment`, `hyperlinkCuePlan` |
| `04k-hyperlink.js` | `04jz-hyperlink-plans.js` | backward | `createHyperLinkPlanner` |
| `04ka-motion-library.js` | `00-boot.js` | backward | `fsp`, `path` |
| `04ka-motion-library.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04ka-motion-library.js` | `04jf-hyperlink-timeline.js` | backward | `HyperLinkTimeline` |
| `04ka-motion-library.js` | `04jy-motion-evidence.js` | backward | `RuyiMotionEvidence` |
| `04ka-motion-library.js` | `04jz-hyperlink-plans.js` | backward | `hyperlinkAffectedBranches` |
| `04kb-motion-module.js` | `00-boot.js` | backward | `RuyiHyperLink`, `crypto`, `fs`, `fsp`, `path` |
| `04kb-motion-module.js` | `04-permission-runtime.js` | backward | `enabledToolboxComponents`, `mcpToolAllowed` |
| `04kb-motion-module.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04kb-motion-module.js` | `04jsa-motion-timing.js` | backward | `RuyiMotionTiming` |
| `04kb-motion-module.js` | `04jt-motion-assessment.js` | backward | `RuyiMotionAssessment` |
| `04kb-motion-module.js` | `04jy-motion-evidence.js` | backward | `RuyiMotionEvidence` |
| `04kb-motion-module.js` | `04jyb-motion-coach.js` | backward | `RuyiMotionCoach` |
| `04kb-motion-module.js` | `04jyc-motion-set.js` | backward | `RuyiMotionSet` |
| `04kb-motion-module.js` | `04jyd-motion-sequence.js` | backward | `RuyiMotionSequence` |
| `04kb-motion-module.js` | `04jye-motion-revision.js` | backward | `RuyiMotionRevision` |
| `04kb-motion-module.js` | `04jyz-motion-brief.js` | backward | `RuyiMotionBrief` |
| `04kb-motion-module.js` | `04ka-motion-library.js` | backward | `RuyiMotionLibrary` |
| `04kc-media-modules.js` | `00-boot.js` | backward | `RuyiHyperLink`, `fsp` |
| `04kc-media-modules.js` | `01-config.js` | backward | `readConfig` |
| `04kc-media-modules.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04kc-media-modules.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `05-claude-engine.js` | `00-boot.js` | backward | `EventStreamHooks`, `InternalMcpHooks`, `MemoryCliHooks`, `ObservationRecoveryHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SemanticFailurePolicy`, `SessionExecutionHooks`, `ThreadWorkspace`, `URL`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `appendUsageLedger`, `claudeCostFields`, `computeProviderCost`, `cp`, `createCappedDiagnosticText`, `createNdjsonLineFeeder`, `crypto`, `dataRoot`, `fsp`, `makeId`, `normalizePricing`, `nowIso`, `path`, `paths`, `runKeyedChain`, `safeJsonParse` |
| `05-claude-engine.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_CLI_TOOL_PREFIX` |
| `05-claude-engine.js` | `01-config.js` | backward | `agentCliLauncherUsable`, `atomicWriteJson`, `buildUserEnvelope`, `decodeClaudeCliText`, `effectiveAnthropicEnv`, `generateSessionMcpConfig`, `isAskUserTool`, `normalizeVisionHistoryBudgetMiB`, `prepareAgentCliSpawn`, `readConfig`, `selectedAgentCli`, `syncMcpServersToKimi`, `writeToChild` |
| `05-claude-engine.js` | `01d-win-cmdline.js` | backward | `CMD_EXE_LINE_LIMIT`, `CMD_LINE_QUOTE_MARGIN`, `cmdLineBudgetFor`, `cmdLineBudgetSeam`, `isBatchLauncher`, `launchOptions`, `quoteWinArg`, `spawnCmdLineLength` |
| `05-claude-engine.js` | `01e-permission-modes.js` | backward | `CLAUDE_PERMISSION_MODE_MAP`, `PERMISSION_MODES` |
| `05-claude-engine.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES`, `normalizeAgentCliType` |
| `05-claude-engine.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `05-claude-engine.js` | `02-session-store.js` | backward | `captureWorkspaceTurnBaseline`, `saveSession`, `watchTurnFiles`, `wordsWereNotRead` |
| `05-claude-engine.js` | `02c-turn-segments.js` | backward | `createToolGap`, `createTurnSegmentBuilder` |
| `05-claude-engine.js` | `02d-session-overrides.js` | backward | `configAtCall`, `permissionModeNow`, `sessionDesktopToolsOf` |
| `05-claude-engine.js` | `03-bridge-guard.js` | backward | `buildAttachmentPrompt`, `buildDeliveryRevisionPrompt`, `cwdWarning`, `normalizeCwd`, `stewardAssignmentReceipt` |
| `05-claude-engine.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `05-claude-engine.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `activeChildren`, `appendLiveTail`, `assertSessionExecutionOwner`, `buildClaudeRecoveryHistory`, `claudeProviderTailSince`, `claudeResumeRouteKey`, `clearPendingPermissions`, `clearPendingQuestions`, `componentUpdateNote`, `formatQuestionGuidance`, `hasPendingPermissionForSession`, `hasPendingQuestionForSession`, `installActiveChildEventFanout`, `isClaudeResumeMissingError`, `killChildTree`, `lastAssistantEngine`, `lastSuccessfulClaudeModel`, `logEvent`, `nativeClaudeAgentResultInfo`, `parseClaudeEvent`, `parseKimiStreamJsonEvent`, `permissionWaitMs`, `redact`, `registerSessionExecutionChild`, `registerUserQuestion`, `revalidateSessionExecutionPermission`, `safeUrlForDisplay`, `sameClaudeResumeCwd`, `stopSession`, `turnSettlers` |
| `05-claude-engine.js` | `04h-provider-http.js` | backward | `providerBaseWithV1`, `providerPostJsonOnce`, `sendRecording` |
| `05-claude-engine.js` | `04i-provider-anthropic.js` | backward | `normalizeAnthropicAuth`, `normalizeAnthropicFallbacks`, `normalizeAnthropicThinking` |
| `05-claude-engine.js` | `04i-provider-wire.js` | backward | `normalizeProviderApiStyle`, `providerReasoningEffort`, `providerWireProtocol` |
| `05-claude-engine.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `05-claude-engine.js` | `05a-cli-live-rights.js` | backward | `followClaudeRights` |
| `05-claude-engine.js` | `05b-kimi-bridge.js` | forward | `applyKimiStatusToSession`, `kimiContextWindow`, `kimiSessionStatus`, `kimiUsageFromStatus`, `maybeAutoCompactAgentSession`, `runKimiAcpTurnPrepared`, `runKimiCompact`, `syncKimiSessionUsage`, `syncKimiTurnPreferences`, `tellWords`, `unheardWords`, `watchKimiWire` |
| `05-claude-engine.js` | `06-provider-engine.js` | forward | `appendMemorySection`, `appendTurnPolicies`, `buildBrowserAutomationHint`, `buildPlaybookIndexSection`, `buildPromptTaskContext`, `buildSkillsPromptSection`, `buildToolCustomizationHint`, `engineTranscriptCwd`, `evalPlaybookAvailability`, `fenceSafeSlice`, `getCapabilities`, `loadAllPlaybooks`, `peekCapabilities`, `resolveEngineEnvBrief`, `softwareEngineeringTaskProfile` |
| `05-claude-engine.js` | `06b-prompt-registry.js` | forward | `PROMPT_PACK_VERSION`, `getPromptPack` |
| `05-claude-engine.js` | `06c-agent-loop-hooks.js` | forward | `AgentLoopHooks` |
| `05-claude-engine.js` | `06d-memory-domain.js` | forward | `buildMemoryCheckPrompt`, `buildMemoryConflictMap`, `buildMemoryPromptSection`, `filterMemoryForNativeCli`, `memoryGlobalDir`, `memoryProjectDir`, `resolveMemoryPreflight` |
| `05-claude-engine.js` | `06e-mission-domain.js` | forward | `buildMissionPromptSection` |
| `05-claude-engine.js` | `07-autonomy.js` | forward | `buildClaudeAgentDefinitions`, `classifyToolPacks`, `claudeSwitchedOffTools` |
| `05-claude-engine.js` | `08-agent-runs.js` | forward | `buildOrchestrateHint`, `getAgentWorkflows` |
| `05-claude-engine.js` | `12-tool-dispatch.js` | forward | `effectiveSkillSelection`, `resolveEnabledSkillEntries` |
| `05-claude-engine.js` | `13-http-router.js` | forward | `buildModelHint`, `discoverKimiModels`, `discoverModels`, `kimiModelList`, `offlineModelList` |
| `05b-kimi-bridge.js` | `00-boot.js` | backward | `InternalMcpHooks`, `MAX_BODY_BYTES`, `MemoryCliHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SessionExecutionHooks`, `StringDecoder`, `ThreadWorkspace`, `URL`, `WorkDataMaintenanceHooks`, `cp`, `createCappedDiagnosticText`, `createNdjsonLineFeeder`, `dataRoot`, `externalRoot`, `fs`, `fsp`, `http`, `makeId`, `nowIso`, `os`, `path`, `pathToFileURL`, `paths`, `safeJsonParse`, `text` |
| `05b-kimi-bridge.js` | `00c-program-start.js` | backward | `inWorkFolder`, `programToStart` |
| `05b-kimi-bridge.js` | `01-config.js` | backward | `RUNTIME`, `agentCliLauncherUsable`, `decodeClaudeCliText`, `prepareAgentCliSpawn`, `readConfig`, `selectedAgentCli`, `syncMcpServersToKimi` |
| `05b-kimi-bridge.js` | `01d-win-cmdline.js` | backward | `launchOptions` |
| `05b-kimi-bridge.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES` |
| `05b-kimi-bridge.js` | `02-session-store.js` | backward | `captureWorkspaceTurnBaseline`, `loadSession`, `mutateSession`, `normalizeTodoItems`, `saveSession`, `watchTurnFiles`, `wordsWereNotRead`, `wordsWereRead` |
| `05b-kimi-bridge.js` | `02c-turn-segments.js` | backward | `createToolGap` |
| `05b-kimi-bridge.js` | `02d-session-overrides.js` | backward | `applySessionDesktopToolsOverride`, `configAtCall`, `configWithModeNow`, `permissionModeNow`, `permissionModeStricter`, `sessionDesktopToolsOf` |
| `05b-kimi-bridge.js` | `03-bridge-guard.js` | backward | `buildAttachmentPrompt`, `cliWriteTarget`, `cwdWarning`, `fileAllowedRoots`, `gitBashPathToWindows`, `guardFileToolPath`, `guardWorkspaceExecute`, `normalizeCwd`, `openWebAddress`, `pathWithinRoot`, `realpathForContainment`, `workspaceWriteRoots` |
| `05b-kimi-bridge.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `05b-kimi-bridge.js` | `04-permission-runtime.js` | backward | `activeChildren`, `assertSessionExecutionOwner`, `clearPendingPermissions`, `clearPendingPlans`, `clearPendingQuestions`, `hasPendingPermissionForSession`, `killChildTree`, `logEvent`, `permissionWaitMs`, `redact`, `registerSessionExecutionChild`, `requestUserQuestion`, `runAutomaticInterventionDecision`, `stopSession`, `tomlToolsDisabled` |
| `05b-kimi-bridge.js` | `04m-question-form.js` | backward | `QuestionForm` |
| `05b-kimi-bridge.js` | `05a-cli-live-rights.js` | backward | `followCliRights` |
| `05b-kimi-bridge.js` | `05c-kimi-search-policy.js` | forward | `KIMI_ACP_SEARCH_BLOCKED_ENV_RE`, `classifyKimiAcpReadonlySearch` |
| `05b-kimi-bridge.js` | `05d-kimi-prompt-parts.js` | forward | `buildKimiAcpPromptParts` |
| `05b-kimi-bridge.js` | `06-provider-engine.js` | forward | `kimiCommandRefusedText`, `softwareEngineeringTaskProfile` |
| `05b-kimi-bridge.js` | `06c-agent-loop-hooks.js` | forward | `AgentLoopHooks` |
| `05b-kimi-bridge.js` | `07-autonomy.js` | forward | `DESKTOP_MCP_SERVER_ID`, `accPolicyHiddenToolNames`, `requestNativePermission`, `toolDisabledByPolicy`, `toolDisabledResult` |
| `05b-kimi-bridge.js` | `10-context-governance.js` | forward | `agentConversationContextMeta`, `lastSessionContextTokens`, `runAgentExternalCompact`, `upsertCompactMarker` |
| `05b-kimi-bridge.js` | `12-tool-dispatch.js` | forward | `toolCall` |
| `05b-kimi-bridge.js` | `13-http-router.js` | forward | `discoverKimiModels` |
| `05c-kimi-search-policy.js` | `00-boot.js` | backward | `DataBackupHooks`, `WorkDataRootHooks`, `appRoot`, `dataRoot`, `dataRootAliases`, `fs`, `fsp`, `os`, `path` |
| `05c-kimi-search-policy.js` | `03-bridge-guard.js` | backward | `fileAllowedRoots`, `guardFileToolPath`, `isSensitiveDataPath`, `pathWithinRoot`, `realpathForContainment` |
| `05d-kimi-prompt-parts.js` | `00-boot.js` | backward | `fsp`, `path` |
| `05d-kimi-prompt-parts.js` | `03-bridge-guard.js` | backward | `guardFileToolPath`, `realpathForContainment` |
| `06-provider-engine.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `APP_NAME`, `DEFAULT_PORT`, `EventStreamHooks`, `OVERLAY_ID`, `RUYI_EVENTS`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `computeProviderCost`, `cp`, `crypto`, `dataRoot`, `externalRoot`, `fsp`, `isPkg`, `neutralizeFenceTag`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse` |
| `06-provider-engine.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_CLI_TOOL_PREFIX` |
| `06-provider-engine.js` | `00c-program-start.js` | backward | `programToStart` |
| `06-provider-engine.js` | `01-config.js` | backward | `RUNTIME`, `atomicWriteJson`, `desktopMcpDetectionPending`, `ensureDesktopMcpWarm`, `isStorageFailure`, `keepDamagedCopy`, `readConfig`, `readForUpdate`, `readJsonForUpdate`, `safeSessionId`, `storageFailure` |
| `06-provider-engine.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES` |
| `06-provider-engine.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_DEFAULT_TYPE`, `isAgentCliType` |
| `06-provider-engine.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `06-provider-engine.js` | `02-session-store.js` | backward | `SESSION_BRIEF_GIST_CHARS`, `SESSION_BRIEF_TITLE_CHARS`, `loadSession`, `readSessionHeadText`, `sessionSaveIsTombstoned`, `sessionTextPrefix`, `sessionTitleOverrides`, `updateSessionMeta` |
| `06-provider-engine.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `inferSessionEngineRoute` |
| `06-provider-engine.js` | `03-bridge-guard.js` | backward | `_gitCliProbe`, `existsExecutableAsync`, `probeGitCliAsync` |
| `06-provider-engine.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06-provider-engine.js` | `04-permission-runtime.js` | backward | `activeChildren`, `auditLogError`, `collectBridgedTools`, `componentWorkRoot`, `enabledToolboxComponents`, `flushWorkbenchLogs`, `logEvent`, `mcpClientFailures`, `mcpClientPending`, `mcpClients`, `mcpStartingClients`, `readWorkbenchLogFile`, `redact`, `resolveExternalMcpServers`, `sanitizeServerId`, `turnSettlers`, `workbenchAuditJournal` |
| `06-provider-engine.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerBaseWithV1`, `providerPostJsonOnce` |
| `06-provider-engine.js` | `04i-provider-wire.js` | backward | `applyProviderReasoningEffort`, `normalizeProviderApiStyle`, `providerWireProtocol` |
| `06-provider-engine.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `agentCliAdapter` |
| `06-provider-engine.js` | `06b-prompt-registry.js` | forward | `PROMPT_EN`, `getPromptPack` |
| `06-provider-engine.js` | `06d-memory-domain.js` | forward | `buildMemoryCheckPrompt`, `buildMemoryPromptSection`, `memoryAnswerJson` |
| `06-provider-engine.js` | `06e-mission-domain.js` | forward | `buildMissionPromptSection` |
| `06-provider-engine.js` | `07-autonomy.js` | forward | `toolPackForName` |
| `06-provider-engine.js` | `11-native-tools.js` | forward | `probeRgAsync` |
| `06b-prompt-registry.js` | `00-boot.js` | backward | `text` |
| `06c-agent-loop-hooks.js` | `00-boot.js` | backward | `makeId` |
| `06c-agent-loop-hooks.js` | `04-permission-runtime.js` | backward | `logEvent`, `redact` |
| `06d-memory-domain.js` | `00-boot.js` | backward | `MemoryCliHooks`, `MemorySemanticHooks`, `SKILL_ID_RE`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `agentCliHomes`, `apiFailure`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `computeProviderCost`, `crypto`, `fsp`, `json`, `makeId`, `neutralizeFenceTag`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `tildePath` |
| `06d-memory-domain.js` | `01-config.js` | backward | `DurableJsonStore`, `atomicWriteJson`, `configFileStamp`, `configReadGeneration`, `isStorageFailure`, `keepDamagedCopy`, `readConfig`, `readForUpdate`, `readJsonForUpdate`, `safeSessionId`, `storageFailure` |
| `06d-memory-domain.js` | `01c-runtime-flags.js` | backward | `coreMemoryCharBudget`, `coreMemoryMaxItems`, `memoryFixedSelectionMax`, `memoryIndexCharCap`, `memoryRelevanceMax`, `memoryVectorRecallEnabled` |
| `06d-memory-domain.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `06d-memory-domain.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `loadSession`, `normalizeSession`, `readCommittedSessionMessageTail`, `readSessionRouteHead`, `sessionObjectIsStale`, `sessionSaveIsTombstoned`, `sessionTextPrefix` |
| `06d-memory-domain.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute` |
| `06d-memory-domain.js` | `03-bridge-guard.js` | backward | `normalizeCwd` |
| `06d-memory-domain.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06d-memory-domain.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `revalidateSessionExecutionPermission` |
| `06d-memory-domain.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider` |
| `06d-memory-domain.js` | `06-provider-engine.js` | backward | `draftProviderOf`, `providerRawCompletion` |
| `06d-memory-domain.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `06d-memory-domain.js` | `06h-retrieval-index.js` | backward | `createRetrievalCorpusCache`, `rankRetrievalCorpus`, `reciprocalRankFusion` |
| `06d-memory-domain.js` | `12-tool-dispatch.js` | forward | `firstParaDesc`, `parseFrontmatter` |
| `06e-mission-domain.js` | `00-boot.js` | backward | `neutralizeFenceTag`, `nowIso` |
| `06e-mission-domain.js` | `02-session-store.js` | backward | `MISSION_MAX_TEXT`, `MISSION_STALL_LIMIT`, `disarmMissionInHead`, `evaluateMissionCheck`, `maybeFinalizeMission`, `missionProgressDigest`, `recordMissionCheckResult`, `saveSession`, `sessionObjectIsStale` |
| `06e-mission-domain.js` | `03-bridge-guard.js` | backward | `normalizeCwd` |
| `06e-mission-domain.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `06e-mission-domain.js` | `06b-prompt-registry.js` | backward | `PROMPT_EN`, `getPromptPack` |
| `06f-autonomy-grants.js` | `00-boot.js` | backward | `fsp`, `hashArgs`, `makeId`, `path` |
| `06f-autonomy-grants.js` | `03-bridge-guard.js` | backward | `AUTOEXEC_DENYLIST`, `isSensitiveDataPath`, `normalizeCwd`, `pathWithinRoot` |
| `06f-autonomy-grants.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `06f-autonomy-grants.js` | `07-autonomy.js` | forward | `NATIVE_TOOL_TIER`, `nativeToolTier` |
| `06f-autonomy-grants.js` | `11-native-tools.js` | forward | `globToRegExp` |
| `06g-resource-leases.js` | `00-boot.js` | backward | `RuyiHyperLink`, `SharedResources`, `crypto`, `fsp`, `makeId`, `nowIso`, `path`, `paths` |
| `06g-resource-leases.js` | `02-session-store.js` | backward | `TURN_FILE_COMMAND_TOOLS`, `collectBridgedWriteTargets` |
| `06g-resource-leases.js` | `02f-turn-effect-kinds.js` | backward | `bridgedCallOutsideFolder`, `unwrapToolInvokeCall` |
| `06g-resource-leases.js` | `03-bridge-guard.js` | backward | `pathWithinRoot`, `workspaceChangeDisplayPath` |
| `06g-resource-leases.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06ga-shared-resources.js` | `00-boot.js` | backward | `RuyiHyperLink`, `SharedResources`, `crypto`, `fsp`, `makeId`, `nowIso`, `path` |
| `06ga-shared-resources.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `06ga-shared-resources.js` | `06g-resource-leases.js` | backward | `acquireResourceLease`, `agentResourcesConflict`, `contendedResources`, `releaseResourceLease`, `resourceBlockers`, `resourceLeases`, `resourceWaiters`, `wouldDeadlock` |
| `06ha-semantic-retrieval.js` | `06h9-semantic-policy.js` | backward | `SemanticOriginalWindows` |
| `06ha-semantic-retrieval.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `06hc-memory-semantic.js` | `00-boot.js` | backward | `MemorySemanticHooks`, `SemanticFailurePolicy`, `SemanticRuntimeHooks`, `crypto` |
| `06hc-memory-semantic.js` | `01-config.js` | backward | `readConfig` |
| `06hc-memory-semantic.js` | `01c-runtime-flags.js` | backward | `MEMORY_SEND_SEMANTIC_BUDGET_MAX_MS`, `MEMORY_SEND_SEMANTIC_BUDGET_MS`, `MEMORY_SEND_SEMANTIC_OVERHEAD_MS`, `memoryAutoSemanticAdditionsEnabled`, `memoryVectorRecallEnabled` |
| `06hc-memory-semantic.js` | `06d-memory-domain.js` | backward | `loadMemoryRegistry`, `memoryBodyAuthority`, `memoryEntriesUnchanged`, `memoryExplicitRetrievalText`, `memoryIsExpired`, `memoryRetrievalKey`, `memoryRetrievalText`, `memorySemanticBudgetSafe`, `memorySnapshotToken`, `memoryStatBaseline`, `projectKeyForCwd`, `rankMemoriesForRecallDetailed`, `rankRelevantMemoriesScored`, `resolveCoreMemoryState` |
| `06hc-memory-semantic.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `06hc-memory-semantic.js` | `06ha-semantic-retrieval.js` | backward | `SemanticAdmissionRequest`, `SemanticPolicyConsumers`, `SemanticRetrieval` |
| `06hc-memory-semantic.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `06i-steward-core.js` | `02d-session-overrides.js` | backward | `stewardWatchOf` |
| `06i-steward-core.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06k-config-patch.js` | `00-boot.js` | backward | `URL`, `fsp`, `os`, `path`, `paths` |
| `06k-config-patch.js` | `01-config.js` | backward | `ConfigPatchHooks`, `generateMcpConfig`, `invalidateAgentCliPathCaches`, `mutateConfig`, `normalizeConfig`, `syncAgentCliMcpManifests`, `syncAgentRolesToClaude`, `syncClaudeCliSettings`, `syncMcpServersToClaude` |
| `06k-config-patch.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES_REQUIRING_CONFIRM` |
| `06k-config-patch.js` | `02-session-store.js` | backward | `rememberLastUsedEngineRouteInConfig` |
| `06k-config-patch.js` | `02e-session-engine-route.js` | backward | `sessionEngineRouteFromConfig` |
| `06k-config-patch.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `invalidateMcpRuntime`, `logEvent` |
| `06k-config-patch.js` | `05-claude-engine.js` | backward | `maskedSecretConflictMessage`, `maskedSecretConflicts`, `sanitizeProvider`, `unmaskSecrets` |
| `06k-config-patch.js` | `06i-steward-core.js` | backward | `StewardHooks`, `stewardChatCapableProvider` |
| `06x-tool-batch.js` | `04i-provider-wire.js` | backward | `providerWireContextExceeded`, `providerWireOutputLimited` |
| `06y-tool-directory.js` | `02f-turn-effect-kinds.js` | backward | `toolInvokeInnerEnvelope` |
| `06y-tool-directory.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `07-autonomy.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `EventStreamHooks`, `InternalMcpHooks`, `MemoryCliHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `TOOL_TIER_RANK`, `URL`, `apiFailure`, `appendUsageLedger`, `claudeCostFields`, `cp`, `createNdjsonLineFeeder`, `crypto`, `dataRoot`, `fsp`, `makeId`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse`, `text` |
| `07-autonomy.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID` |
| `07-autonomy.js` | `00c-program-start.js` | backward | `programToStart` |
| `07-autonomy.js` | `01-config.js` | backward | `atomicWriteJson`, `bootCliPathProbesPending`, `buildUserEnvelope`, `decodeClaudeCliText`, `detectClaudePath`, `effectiveAnthropicEnv`, `generateAgentNodeMcpConfig`, `isStorageFailure`, `readConfig`, `readForUpdate`, `readJsonForUpdate`, `resolveClaudeLauncher`, `safeSessionId`, `waitForBootCliPathProbes` |
| `07-autonomy.js` | `01c-runtime-flags.js` | backward | `appendOnlyToolSchemasEnabled`, `observationRecallEnabled` |
| `07-autonomy.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `cmdLineBudgetFor`, `launchOptions`, `spawnCmdLineLength` |
| `07-autonomy.js` | `01e-permission-modes.js` | backward | `BUILTIN_AGENT_ROLES`, `CLAUDE_PERMISSION_MODE_MAP`, `annotateAgentRoleEffective`, `clampAgentRoleToParent`, `explicitAgentRoleBudget`, `mergeAgentRole`, `normalizeAgentRole` |
| `07-autonomy.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES` |
| `07-autonomy.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `07-autonomy.js` | `02-session-store.js` | backward | `BRIDGED_WRITE_PATH_ARGS`, `JOURNAL_MAX_BEFORE_BYTES`, `collectBridgedWriteTargets`, `isProviderToolArgsObject`, `registerIntervention`, `repairProviderHistoryPairing`, `repairProviderHistoryToolArgs`, `saveSession`, `settleIntervention` |
| `07-autonomy.js` | `02d-session-overrides.js` | backward | `configAtCall`, `helperPermissionMode`, `permissionModeStricter`, `sessionDesktopToolsOf`, `threadConsentMark` |
| `07-autonomy.js` | `02f-turn-effect-kinds.js` | backward | `unprefixedBridgedName`, `unwrapToolInvokeCall` |
| `07-autonomy.js` | `03-bridge-guard.js` | backward | `WRITE_PATH_ARGS`, `WriteBoundaryHooks`, `buildAttachmentPrompt`, `existsExecutableAsync`, `guardFileToolPath`, `guardWorkspacePath`, `normalizeCwd`, `pathWithinRoot`, `writeTargetsOfCall` |
| `07-autonomy.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `07-autonomy.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `PermissionWaitHooks`, `assertSessionExecutionOwner`, `componentUpdateNote`, `enabledToolboxComponents`, `killChildTree`, `logEvent`, `parseClaudeEvent`, `pendingPermissions`, `pendingPlans`, `promptWaitMs`, `redact`, `resolveBridge`, `resolveExternalMcpServers`, `resolveExternalMcpServersForTurn`, `revalidateSessionExecutionPermission`, `runAutomaticInterventionDecision`, `sanitizeServerId`, `schemaPointerTarget`, `turnSettlers` |
| `07-autonomy.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `07-autonomy.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerConnectionReset`, `providerModelPostOnce`, `providerRetryAfterMs`, `providerScrubSecrets`, `providerThrownErrorText`, `withTransientRetry` |
| `07-autonomy.js` | `04ha-provider-history-fit.js` | backward | `conversationKeys`, `retryVagueRefusal`, `retryWithFittedHistory` |
| `07-autonomy.js` | `04i-provider-wire.js` | backward | `ProviderWireHooks`, `plainToolSchemas`, `providerBodyWithoutRejected`, `providerToolArgsUnwrapped`, `providerToolComplaint`, `providerToolsUnsupported`, `providerWireProtocol`, `providerWireProtocolForBody`, `rememberProviderRejections`, `replayExtras`, `retryWithBuiltInTools`, `retryWithFewerTools`, `retryWithSystemText`, `retryWithToolDefinitions` |
| `07-autonomy.js` | `05a-cli-live-rights.js` | backward | `followClaudeRights` |
| `07-autonomy.js` | `06-provider-engine.js` | backward | `EXPLORATORY_TOOLS`, `TOOL_REQUIRES`, `appendResponseLanguagePolicy`, `resultFingerprint`, `toolRequirementsMet` |
| `07-autonomy.js` | `06i-steward-core.js` | backward | `STEWARD_DATAROOT_CHILD`, `STEWARD_DATAROOT_SEP`, `STEWARD_DATAROOT_STATE`, `STEWARD_DATAROOT_TAIL`, `StewardHooks`, `isStewardToolName`, `stewardAutoAskIndirect`, `stewardAutoAskScanIncomplete`, `stewardAutoAskSensitiveKind`, `stewardExemptHits`, `stewardExemptScanInput`, `stewardPaidSubmissionReason`, `stewardToolPermanentlyExempt` |
| `07-autonomy.js` | `06x-tool-batch.js` | backward | `ToolBatchHooks` |
| `07-autonomy.js` | `06y-tool-directory.js` | backward | `TOOL_CALL_NAME`, `TOOL_LOAD_CHEAP_TOKENS`, `TOOL_OPEN_MAX`, `TOOL_OPEN_NAME`, `TOOL_PACK_FRONT`, `refusedServersText`, `resolveToolName`, `toolDirectoryMetaSchemas`, `toolDirectoryText`, `toolOpenEntry`, `toolShortName`, `toolsNamedByWords` |
| `07-autonomy.js` | `08-agent-runs.js` | forward | `saveAgentRun` |
| `07-autonomy.js` | `09d-token-estimation.js` | forward | `estimateTextTokensMemo` |
| `07-autonomy.js` | `10-context-governance.js` | forward | `CONTEXT_OVERFLOW_PATTERNS`, `cacheContextLength`, `cachedContextLength`, `extractContextLength`, `isContextOverflowError` |
| `07-autonomy.js` | `13f-native-tool-schemas.js` | forward | `MCP_TOOLS`, `PROVIDER_SESSION_TOOL_SCHEMAS` |
| `08-agent-runs.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `EventStreamHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SharedResources`, `SubAgentMemoryHooks`, `SubWorkspaceHooks`, `TOOL_TIER_RANK`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `computeProviderCost`, `crypto`, `fsp`, `makeId`, `nowIso`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `samePathKey`, `zlib` |
| `08-agent-runs.js` | `01-config.js` | backward | `atomicWriteJson`, `isStorageFailure`, `providerVisionHistoryBudgetBytes`, `readConfig`, `readFileTail`, `readForUpdate`, `readJsonForUpdate`, `safeSessionId` |
| `08-agent-runs.js` | `01c-runtime-flags.js` | backward | `estimateBucketsEnabled` |
| `08-agent-runs.js` | `01e-permission-modes.js` | backward | `AGENT_ROLE_MODE_TIER_CEILING`, `AGENT_ROLE_TIER_ORDER`, `PERMISSION_MODES_REQUIRING_CONFIRM`, `agentRoleIsUntrusted`, `agentRoleParentMode`, `clampAgentRoleToParent`, `explicitAgentRoleBudget`, `resolvePermissionMode` |
| `08-agent-runs.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `08-agent-runs.js` | `01q-work-data-records.js` | backward | `WorkDataRecords` |
| `08-agent-runs.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `08-agent-runs.js` | `02-session-store.js` | backward | `LOOKING_TOOLS`, `MISSION_STALL_SIGNAL_WINDOW_MS`, `bridgedWriteRelativePathArg`, `missionSignalThrottleAllow`, `providerHistoryToolCalls`, `readInterventions`, `readSessionHeadResilient`, `registerIntervention`, `registerWorkspaceAttribution`, `sessionAssociatedSaveIsTombstoned`, `settleIntervention` |
| `08-agent-runs.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride`, `configAtCall`, `helperPermissionMode`, `permissionModeStricter`, `sessionDesktopToolsOf` |
| `08-agent-runs.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs`, `unwrapToolInvokeCall` |
| `08-agent-runs.js` | `03-bridge-guard.js` | backward | `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `guardWorkspacePath`, `journalBridgedWrite`, `nativeWriteAlwaysAsks`, `normalizeCwd`, `pathWithinRoot`, `preflightWriteBoundary`, `privacyMapBounded`, `workspaceChangeDisplayPath` |
| `08-agent-runs.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `08-agent-runs.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `bridgedServerUnavailableMessage`, `collectBridgedTools`, `getBridgedClient`, `logEvent`, `pendingPermissions`, `permissionWaitMs`, `recordThreadResource`, `redact`, `resolveBridge`, `runAutomaticInterventionDecision`, `sessionBridgedCatalog`, `threadResourceInstruction` |
| `08-agent-runs.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `08-agent-runs.js` | `04h-provider-http.js` | backward | `providerBaseWithV1`, `providerCallIsTransient`, `providerOutOfCredit`, `withTransientRetry` |
| `08-agent-runs.js` | `04ha-provider-history-fit.js` | backward | `fitHash`, `fitHistoryRows` |
| `08-agent-runs.js` | `04i-provider-wire.js` | backward | `applyProviderReasoningEffort`, `forgetReplayBlocks`, `providerDroppedNotices`, `providerServerSearchCard`, `providerWireProtocol`, `rememberToolsUnsupported`, `toolsKnownUnsupported` |
| `08-agent-runs.js` | `05-claude-engine.js` | backward | `resolveProvider` |
| `08-agent-runs.js` | `06-provider-engine.js` | backward | `TOOL_ITERATION_BUDGETS`, `appendResponseLanguagePolicy`, `buildModelExecutionFacts`, `buildProviderSystemPrompt`, `createToolIterationTracker`, `deleteOwnFile`, `getCapabilities`, `ownFileLast`, `readProjectMemory`, `resolveToolIterationBudget` |
| `08-agent-runs.js` | `06g-resource-leases.js` | backward | `acquireResourceLease`, `acquireToolResourceLease`, `inferToolResources`, `normalizeAgentResource`, `normalizeAgentResources`, `releaseResourceLease`, `workflowNodeResourceSpecs` |
| `08-agent-runs.js` | `06i-steward-core.js` | backward | `stewardAutoAskReason`, `stewardHelperPlace`, `stewardRunIncomplete`, `stewardSanitizeText` |
| `08-agent-runs.js` | `06x-tool-batch.js` | backward | `LOOP_GUARD_LIMITS`, `NO_PROGRESS_WARN_AT`, `createLoopGuard`, `createToolBatchLedger`, `createToolCallCheck`, `createToolCallIds`, `readAhead`, `remindInResult`, `toolArgsRefusal` |
| `08-agent-runs.js` | `06y-tool-directory.js` | backward | `TOOL_CALL_NAME`, `TOOL_LOAD_CHEAP_TOKENS`, `TOOL_OPEN_NAME`, `ToolDirectoryHooks`, `finishToolCall`, `helperToolLoading`, `routeToolCall`, `toolCallEnvelope`, `unresolvedToolCall`, `wireToolCall`, `withIgnoredArguments` |
| `08-agent-runs.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `MAIL_QUEUE_MAX`, `MEMORY_WRITE_TOOL_NAMES`, `activeAgentRuns`, `agentRunDir`, `agentRunFile`, `agentRunSnapshotStamp`, `agentRunSnapshotStore`, `agentRunWriteChains`, `bridgedToolTier`, `buildOpenAiTools`, `dropPolicyDisabledBridgedTools`, `fetchOpenAiModels`, `nativeToolGate`, `nativeToolTier`, `neutralizeInjectedPrefixes`, `openAiStreamOnce`, `probeProviderCompletion`, `readAgentRunSnapshot`, `requestNativePermission`, `runClaudeSubAgentOnce`, `toolCallCanUndo`, `toolDisabledByPolicy`, `toolDisabledResult`, `webPayloadReason` |
| `08-agent-runs.js` | `09-workflow.js` | forward | `isParallelNativeRead`, `launchPersistedAgentRun` |
| `08-agent-runs.js` | `09d-token-estimation.js` | forward | `estimateContentTokens`, `estimateHistoryTokens`, `setEstimateBucketsV1` |
| `08-agent-runs.js` | `10-context-governance.js` | forward | `TOOL_RESULT_CAP`, `ToolPreparedMedia`, `appendPromptToLastUserMessage`, `boundToolResultForDisplay`, `calibratedEstimate`, `contextRecoveryReason`, `encodeModelToolResult`, `isContextOverflowError`, `maybeCompactSubHistory`, `modelTextReadMax`, `noteWindowOvershoot`, `providerConversationContextWindow`, `recordCompactUsage`, `refreshLocalContextProbe`, `runForcedOverflowCompaction`, `toolResultCharCap`, `writeHistorySnapshot` |
| `08-agent-runs.js` | `11-native-tools.js` | forward | `httpGetGuarded`, `ssrfCheck` |
| `08-agent-runs.js` | `12-tool-dispatch.js` | forward | `resolveEnabledSkillEntries`, `toolCall`, `toolFailureResult` |
| `08-agent-runs.js` | `13-http-router.js` | forward | `resolveNodeModel` |
| `08-agent-runs.js` | `13e-pretender-index.js` | forward | `markPretenderIndexDirty` |
| `09-workflow.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `EventStreamHooks`, `MemoryCliHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SessionExecutionHooks`, `SharedResources`, `SubAgentMemoryHooks`, `SubWorkspaceHooks`, `TOOL_TIER_RANK`, `ThreadRelayHooks`, `ThreadWorkspace`, `WorkDataMaintenanceHooks`, `cachedInputTokensFromUsage`, `computeProviderCost`, `crypto`, `fs`, `fsp`, `localTurnTimeParts`, `makeId`, `neutralizeFenceTag`, `nowIso`, `path`, `text` |
| `09-workflow.js` | `01-config.js` | backward | `buildClaudeCliEnv`, `endProvisionalCliPaths`, `providerVisionHistoryBudgetBytes`, `readConfig`, `safeSessionId` |
| `09-workflow.js` | `01c-runtime-flags.js` | backward | `budgetGuardDecision`, `budgetGuardEnabled`, `budgetGuardTurnTokens`, `budgetGuardWarnRatio`, `estimateBucketsEnabled`, `sessionNotesInjectEnabled`, `toolByteBudgetShadowBytes`, `toolTimeBudgetEnabled`, `toolTimeBudgetHardMs`, `toolTimeBudgetShadowEnabled`, `toolTimeBudgetWarnMs`, `volatileTailLayoutEnabled` |
| `09-workflow.js` | `01e-permission-modes.js` | backward | `AGENT_ROLE_MODE_RANK`, `AGENT_ROLE_TIER_ORDER`, `PERMISSION_MODES_REQUIRING_CONFIRM`, `agentRoleIsUntrusted`, `agentRoleParentMode`, `clampAgentRoleToParent`, `resolvePermissionMode` |
| `09-workflow.js` | `02-session-store.js` | backward | `applyMissionUpdate`, `bridgedWriteRelativePathArg`, `captureWorkspaceTurnBaseline`, `journalRevertNoticesAck`, `journalRevertNoticesPeek`, `loadSession`, `mutateSession`, `normalizeMetaToolArgs`, `normalizeTodoItems`, `providerHistoryToolCalls`, `readSessionNotes`, `readSessionScratchpad`, `recordMissionBudgetTrippedChange`, `recordMissionStalledChange`, `registerIntervention`, `repairProviderHistoryPairing`, `repairProviderHistoryToolArgs`, `saveSession`, `sessionHeadIsWorkDataError`, `sessionSaveIsTombstoned`, `setSessionPrefixCache`, `settleIntervention` |
| `09-workflow.js` | `02c-turn-segments.js` | backward | `createTurnSegmentBuilder`, `iterationTextGap` |
| `09-workflow.js` | `02d-session-overrides.js` | backward | `configAtCall`, `configWithModeNow`, `helperPermissionMode`, `permissionModeBasisOf`, `permissionModeNow`, `sessionDesktopToolsOf` |
| `09-workflow.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs`, `toolInvokeEnvelopeRepair`, `unwrapToolInvokeCall` |
| `09-workflow.js` | `03-bridge-guard.js` | backward | `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `buildAttachmentPrompt`, `buildDeliveryRevisionPrompt`, `cwdWarning`, `journalBridgedWrite`, `nativeWriteAlwaysAsks`, `normalizeCwd`, `openWebAddress`, `preflightWriteBoundary`, `privacyMapBounded`, `realpathForContainment`, `stewardAssignmentReceipt` |
| `09-workflow.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `09-workflow.js` | `03c-model-dispatch-context.js` | backward | `ModelDispatchContext` |
| `09-workflow.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `UNANSWERED_NOTE`, `activeChildren`, `appendLiveTail`, `assertSessionExecutionOwner`, `bridgedServerUnavailableMessage`, `clearPendingPermissions`, `clearPendingPlans`, `clearPendingQuestions`, `collectBridgedToolsForTurn`, `connectorQuestions`, `getBridgedClient`, `hasPendingPermissionForSession`, `hasPendingQuestionForSession`, `installActiveChildEventFanout`, `lastAssistantEngine`, `logEvent`, `otherTurnsInFolder`, `pendingThreadResources`, `permissionWaitMs`, `recordThreadResource`, `redact`, `registerSessionExecutionChild`, `requestUserQuestion`, `resolveBridge`, `revalidateSessionExecutionPermission`, `sessionBridgedCatalog`, `startThreadResourceUsage`, `stopSession`, `threadResourceInstruction`, `turnSettlers` |
| `09-workflow.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `09-workflow.js` | `04h-provider-http.js` | backward | `providerBaseWithV1`, `providerCallIsTransient`, `providerOutOfCredit`, `providerThrownErrorText`, `withTransientRetry` |
| `09-workflow.js` | `04ha-provider-history-fit.js` | backward | `PORTABLE_CALL_ID_RE`, `fitHistoryRows`, `historyRowNeedsRoute` |
| `09-workflow.js` | `04i-provider-wire.js` | backward | `applyProviderReasoningEffort`, `forgetReplayBlocks`, `providerDroppedNotices`, `providerServerSearchCard`, `providerWireContentFiltered`, `providerWireContextExceeded`, `providerWireOutputLimited`, `providerWireProtocol`, `rememberToolsUnsupported`, `toolsKnownUnsupported` |
| `09-workflow.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `memoryPreflightMustPropagate`, `resolveProvider`, `stripUrlUserinfo` |
| `09-workflow.js` | `06-provider-engine.js` | backward | `appendTurnPolicies`, `buildModelExecutionFacts`, `buildPromptTaskContext`, `buildStableSystemPrompt`, `buildVolatileParts`, `capabilitiesForSessionTurn`, `createToolIterationTracker`, `evalPlaybookAvailability`, `loadAllPlaybooks`, `neutralizeAuthoredText`, `readProjectMemory`, `repairNodeJsonViaProvider`, `resolveToolIterationBudget`, `softwareEngineeringTaskProfile` |
| `09-workflow.js` | `06b-prompt-registry.js` | backward | `PROMPT_EN`, `PROMPT_PACK_VERSION`, `getPromptPack`, `revertNoticeTurns` |
| `09-workflow.js` | `06c-agent-loop-hooks.js` | backward | `AgentLoopHooks` |
| `09-workflow.js` | `06d-memory-domain.js` | backward | `buildMemoryCheckPrompt`, `buildMemoryConflictMap`, `buildMemoryPromptSection`, `buildMemoryTurnSection`, `extractMemoryRelationProposals`, `filterMemoryForNativeCli`, `memoryExclusionSet`, `memoryIsExpired`, `memorySelectionSignature`, `proposeMemoryRelation`, `readConfirmedSupersedeEdges`, `resolveMemoryPreflight` |
| `09-workflow.js` | `06f-autonomy-grants.js` | backward | `consumeGrant` |
| `09-workflow.js` | `06g-resource-leases.js` | backward | `acquireToolResourceLease`, `createWorkflowResourcePool`, `inferToolResources`, `joinAgentWorkspace`, `normalizeAgentResources`, `parentWorkspaceReceipts`, `preferWorkflowResource`, `releaseResourceLease`, `remapAgentResources` |
| `09-workflow.js` | `06i-steward-core.js` | backward | `StewardHooks`, `isStewardToolName` |
| `09-workflow.js` | `06x-tool-batch.js` | backward | `closeLastToolBatch`, `createLoopGuard`, `createToolBatchLedger`, `createToolCallCheck`, `createToolCallIds`, `readAhead`, `remindInResult`, `toolArgsRefusal`, `toolResultRow` |
| `09-workflow.js` | `06y-tool-directory.js` | backward | `TOOL_CALL_NAME`, `TOOL_LOAD_CHEAP_TOKENS`, `TOOL_OPEN_NAME`, `ToolDirectoryHooks`, `finishToolCall`, `routeToolCall`, `unresolvedToolCall`, `wireToolCall`, `withIgnoredArguments` |
| `09-workflow.js` | `06z-turn-notes.js` | backward | `TURN_NOTE_KEEP_CHARS`, `dropStaleTurnNotes`, `keptTurnNotesText`, `placeTurnNotes`, `restoreTurnNotes`, `saveTurnNotes`, `turnNote`, `turnNoteSubject` |
| `09-workflow.js` | `07-autonomy.js` | backward | `ACTION_VIEW_MIN_CHARS`, `ACTION_VIEW_TOOLS`, `AGENT_RUN_TERMINAL`, `CROSS_SESSION_MAIL_MAX`, `MAIL_GLOBAL_MAX`, `MAIL_PER_SENDER_MAX`, `MAIL_TEXT_MAX`, `POOL_CHAIN_MAX`, `POOL_GRACE_MS`, `POOL_MAX_TOTAL`, `actionTargetMeta`, `activeAgentRuns`, `bridgedToolTier`, `buildOpenAiTools`, `classifyRuntimeToolFailure`, `claudeSubAgentTurnBudget`, `cleanupAgentWorktree`, `compareToolRetrievalShadow`, `createToolLoadingState`, `defaultAgentIsolation`, `drainSteerQueue`, `dropPolicyDisabledBridgedTools`, `estimateToolSchemaTokens`, `failoverStickyBase`, `getAgentRoleLibrary`, `hasInterruptingSteer`, `looksLikePlan`, `nativeToolGate`, `nativeToolTier`, `openAiStreamOnce`, `projectActionModelView`, `readAgentRunSnapshot`, `requestNativePermission`, `requestPlanApproval`, `resumeInFlight`, `sanitizeToolSchemaNames`, `toolCallCanUndo`, `toolDisabledByPolicy`, `toolDisabledResult`, `webPayloadReason` |
| `09-workflow.js` | `08-agent-runs.js` | backward | `AGENT_INSTRUCTION_MAX`, `AGENT_RESULT_ARCHIVE_MAX`, `accumulateRunUsage`, `agentNodeFailure`, `agentPeerBrief`, `agentRunCapabilities`, `agentRunEventsJournal`, `agentRunResultSlice`, `agentRunRoster`, `agentRunSaveFailures`, `aggregateAgentVote`, `aggregateCoverage`, `appendAgentRunEvent`, `archiveAgentNodeResult`, `buildAgentRunEnvelope`, `buildOrchestrateHint`, `buildUpstreamContext`, `bumpRunIntervention`, `classifyNodeErrorText`, `classifyNodeResumeRisk`, `computeSchedulerStep`, `confirmNodeProviders`, `connectorsBeyondRead`, `dedupeAgentFindings`, `deriveNodeOutputs`, `evalWaitCondition`, `evaluateNodeToolEvidence`, `evaluateWorkflowCondition`, `findChatProvider`, `flushAgentRunEvents`, `formatNodeEvidencePrompt`, `getAgentWorkflows`, `indexNodeEvidence`, `materializePoolItem`, `nodeDeliveryEligibility`, `nodeToolOnlyLooks`, `normalizeAgentGate`, `normalizeWaitSpec`, `normalizeWorkflowCondition`, `normalizeWorkflowLoop`, `orchestrateArgsProblem`, `orchestrateModeProblem`, `orchestrateModelNotes`, `orchestrateTierProblem`, `ownAgentMessageReceipt`, `parseStructuredAgentOutput`, `planNodeProviders`, `poolChainDepth`, `propagateAssignments`, `providerListsModel`, `providerName`, `providerToolLease`, `purgeNodeEvidence`, `readAgentRunRecord`, `recordAgentNodeProgress`, `recordRunBudgetTrippedEvent`, `recordRunStalledEvent`, `requestDelegationPermission`, `resolveAgentTeamRoute`, `resolveOrchestrateFollowup`, `resolveOrchestrateNodes`, `runSubAgent`, `sanitizeAgentOutputSchema`, `saveAgentRun`, `setNodeWaitClock`, `summarizeAgentWorkflowRun`, `syncRunEventSeq`, `validateAgentJsonSchema`, `verdictPasses`, `verifyNodeClaims`, `workflowProgressFingerprint` |
| `09-workflow.js` | `09b-replan-ledger.js` | backward | `nodeResumeNote`, `proposeReplanPatch`, `recordNodeContinuation`, `rlinkJobId`, `rlinkPendingJobIds`, `validateReplanPatch` |
| `09-workflow.js` | `09d-token-estimation.js` | backward | `createStreamingTextEstimate`, `estimateHistoryTokens`, `estimateTextTokens`, `setEstimateBucketsV1` |
| `09-workflow.js` | `10-context-governance.js` | forward | `ToolPreparedMedia`, `agentNodeContextWindow`, `appendPromptToLastUserMessage`, `boundToolResultForDisplay`, `buildObservationRecallPrompt`, `buildSessionNotesInjectPrompt`, `buildSessionScratchpadInjectPrompt`, `calibratedEstimate`, `contextObservationKey`, `contextRecoveryReason`, `encodeModelToolResult`, `maybeAutoCompact`, `maybeWriteSessionNotes`, `modelTextReadMax`, `noteEstimateSample`, `noteWindowOvershoot`, `observationCommitBeforeCompact`, `providerConversationContextWindow`, `recordCompactUsage`, `refreshLocalContextProbe`, `runForcedOverflowCompaction`, `sealObservationHistoryReferences`, `sealObservationRuntimeText`, `summaryRequestBuilders`, `toolResultBudgetChars`, `upsertCompactMarker`, `writeHistorySnapshot` |
| `09-workflow.js` | `12-tool-dispatch.js` | forward | `resolveEnabledSkillEntries`, `toolCall`, `toolFailureResult`, `validateNativeToolArgs` |
| `09-workflow.js` | `13-http-router.js` | forward | `buildModelHint`, `getProxyModelsCache`, `resolveNodeModel` |
| `09b-replan-ledger.js` | `00-boot.js` | backward | `RuyiHyperLink`, `TOOL_TIER_RANK`, `hashArgs`, `makeId`, `nowIso` |
| `09c-thread-relay.js` | `00-boot.js` | backward | `SessionExecutionHooks`, `ThreadRelayHooks`, `URL`, `apiFailure`, `crypto`, `json`, `nowIso`, `runKeyedChain` |
| `09c-thread-relay.js` | `01-config.js` | backward | `configReadFence`, `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenMatches`, `tokenOk` |
| `09c-thread-relay.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `09c-thread-relay.js` | `02-session-store.js` | backward | `interventionRecordCache`, `loadSession`, `readInterventionsWithMeta`, `sessionDiskWriteSeqOf`, `sessionDisplayTitle`, `sessionSaveIsTombstoned` |
| `09c-thread-relay.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride` |
| `09c-thread-relay.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `09c-thread-relay.js` | `04-permission-runtime.js` | backward | `activeChildren`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `redact`, `requestSessionExecutionStop`, `sessionExecutionSnapshot`, `turnOutcomePending`, `turnSettlers` |
| `09c-thread-relay.js` | `06f-autonomy-grants.js` | backward | `autonomyGrants` |
| `09c-thread-relay.js` | `06g-resource-leases.js` | backward | `acquireToolResourceLease`, `normalizeAgentResources`, `releaseResourceLease` |
| `09c-thread-relay.js` | `06i-steward-core.js` | backward | `StewardHooks`, `stewardThreadStateFromHead`, `turnResultStopped` |
| `09c-thread-relay.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `agentRunFile`, `agentRunSnapshotStore`, `agentRunWriteChains`, `readAgentRunSnapshot` |
| `09c-thread-relay.js` | `08-agent-runs.js` | backward | `listAgentRuns`, `readAgentRunRecord`, `saveAgentRun`, `stewardThreadLastRunIncomplete` |
| `09c-thread-relay.js` | `09-workflow.js` | backward | `launchPersistedAgentRun`, `waitForAgentRunResults` |
| `09d-token-estimation.js` | `07-autonomy.js` | backward | `estimateToolSchemaTokens` |
| `09d-token-estimation.js` | `10-context-governance.js` | forward | `ESTIMATION_RULES` |
| `10-context-governance.js` | `00-boot.js` | backward | `DataBackupHooks`, `EventStreamHooks`, `InternalMcpHooks`, `MediaImageHooks`, `ObservationRecoveryHooks`, `RUYI_EVENTS`, `SemanticFailurePolicy`, `SemanticRuntimeHooks`, `SessionExecutionHooks`, `ThreadRelayHooks`, `URL`, `WorkDataAttachmentUploadHooks`, `WorkDataMaintenanceHooks`, `apiSessionIdInvalid`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `computeProviderCost`, `crypto`, `fs`, `fsp`, `makeId`, `nowIso`, `path`, `paths`, `zlib` |
| `10-context-governance.js` | `01-config.js` | backward | `DurableJsonStore`, `bootCliPathProbesPending`, `cliPathsProvisionalActive`, `cliPathsScopeEntered`, `configReadGeneration`, `endProvisionalCliPaths`, `readConfig`, `readJsonBody`, `runWithProvisionalCliPaths`, `safeSessionId`, `send` |
| `10-context-governance.js` | `01c-runtime-flags.js` | backward | `compactPrefixReuseEnabled`, `evaporateBudgetBoundaryEnabled`, `historyReadDedupEnabled`, `observationRecallEnabled`, `reseedReattachFilesEnabled`, `reseedTailUnitsEnabled`, `sessionNotesEnabled`, `sessionNotesInjectEnabled`, `sessionNotesMergeEnabled`, `summaryEntityCheckEnabled`, `summaryFactTableCap`, `summaryFactTableEnabled`, `summaryPromptI18nEnabled`, `summaryRefineEnabled`, `summarySingleShotEnabled` |
| `10-context-governance.js` | `01e-permission-modes.js` | backward | `permissionModeFrom`, `resolvePermissionMode` |
| `10-context-governance.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `10-context-governance.js` | `02-session-store.js` | backward | `ThreadHooks`, `createSession`, `createSessionFullTextSource`, `journalBytesAdjust`, `journalDir`, `journalGc`, `journalGzipStore`, `journalObservationSnapshotCommitted`, `journalReadHistory`, `journalReadObservationOwners`, `journalRegisterObservationOwner`, `loadSession`, `mutateSession`, `readSessionNotes`, `refuseHeldSession`, `registerWorkspaceAttribution`, `rememberLastUsedEngineRoute`, `repairProviderHistoryPairing`, `saveSession`, `sessionDeleteTombstones`, `sessionDiskWriteSeqOf`, `sessionFullTextSequence`, `sessionGoneError`, `sessionMessagesDelta`, `sessionMessagesStamp`, `sessionObjectIsStale`, `sessionSaveIsTombstoned`, `toolImageSessionTag`, `withJournalWriteLock`, `writeSessionNotes` |
| `10-context-governance.js` | `02d-session-overrides.js` | backward | `permissionModeBasisOf`, `roundRights`, `sessionDesktopToolsOf`, `sessionEngineRouteScopeOverrides` |
| `10-context-governance.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `inferSessionEngineRoute`, `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig` |
| `10-context-governance.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `10-context-governance.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `activeChildren`, `assertSessionExecutionOwner`, `driverAutoSessions`, `logEvent`, `recordSessionExecutionOwner`, `redact`, `requestSessionExecutionStop`, `revalidateSessionExecutionPermission`, `sessionExecutionSnapshot`, `stopSession`, `turnSettlers` |
| `10-context-governance.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `10-context-governance.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerBaseWithV1`, `providerConnectionReset`, `providerModelPostOnce` |
| `10-context-governance.js` | `04i-provider-wire.js` | backward | `normalizeProviderApiStyle`, `providerBodyWithoutRejected`, `providerReasoningEffort`, `providerWireContextExceeded`, `providerWireProtocol` |
| `10-context-governance.js` | `04jh-hyperlink-threads.js` | backward | `HyperLinkThreads` |
| `10-context-governance.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `agentCliAdapter`, `runClaudeTurn` |
| `10-context-governance.js` | `06-provider-engine.js` | backward | `ProviderCallPolicyHooks`, `buildProviderSystemPrompt`, `buildStableSystemPrompt`, `settleThreadBrief` |
| `10-context-governance.js` | `06e-mission-domain.js` | backward | `runMissionDriver` |
| `10-context-governance.js` | `06f-autonomy-grants.js` | backward | `activeDriverRuns`, `bindDriverRun`, `revokeGrantsForRun` |
| `10-context-governance.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `10-context-governance.js` | `06h9-semantic-policy.js` | backward | `SemanticOriginalWindows` |
| `10-context-governance.js` | `06ha-semantic-retrieval.js` | backward | `SemanticPolicyConsumers`, `SemanticRetrieval`, `SemanticWindowPolicy` |
| `10-context-governance.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `10-context-governance.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardTaintToolCall`, `turnResultStopped` |
| `10-context-governance.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `10-context-governance.js` | `06x-tool-batch.js` | backward | `ToolBatchHooks` |
| `10-context-governance.js` | `06y-tool-directory.js` | backward | `historyToolCall`, `historyToolName` |
| `10-context-governance.js` | `07-autonomy.js` | backward | `buildOpenAiTools`, `fetchOpenAiModels`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolTier`, `providerLooksLikeOllama` |
| `10-context-governance.js` | `09-workflow.js` | backward | `runOpenAiTurn` |
| `10-context-governance.js` | `09d-token-estimation.js` | backward | `CONTEXT_WINDOW_FALLBACK`, `EVAPORATED_PREFIX`, `countCjkCodeUnits`, `countDenseText`, `estimateContentTokens`, `estimateHistoryTokens`, `estimateTextTokens`, `fmtTokensServer`, `tokensFromTextCounts` |
| `10b-turn-end.js` | `00-boot.js` | backward | `DeliveryHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SessionExecutionHooks`, `appendUsageLedger`, `nowIso`, `text` |
| `10b-turn-end.js` | `02-session-store.js` | backward | `buildTurnSummary`, `bumpMissionChangeSeq`, `finalizeMissionAfterTurn`, `isUntitledSessionTitle`, `loadSession`, `mergeMissionBeforeSave`, `reconcileWorkspaceTurnBaseline`, `refuseHeldSession`, `saveSession`, `saveTurnFinalSession`, `sessionAutoSummary`, `sessionAutoTitle`, `sessionMissionId`, `sessionSaveIsTombstoned`, `sessionSchedulerTurnMatches`, `sessionSchedulerTurnReceipt`, `sessionTodosSignature`, `turnEffectsApplied`, `turnJournalEntries`, `updateSessionMeta`, `whileSessionHeld`, `wordsWereRead` |
| `10b-turn-end.js` | `04-permission-runtime.js` | backward | `logEvent`, `redact`, `turnOutcomePending` |
| `10b-turn-end.js` | `06c-agent-loop-hooks.js` | backward | `AgentLoopHooks` |
| `10b-turn-end.js` | `06d-memory-domain.js` | backward | `proposeMemoryFromSession` |
| `10b-turn-end.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardWatchedThread`, `turnResultStopped` |
| `10b-turn-end.js` | `06j-scheduler-core.js` | backward | `SCHEDULER_MAY_HAVE_EXECUTED` |
| `11-native-tools.js` | `00-boot.js` | backward | `DataBackupHooks`, `EventStreamHooks`, `PS_UTF8_OUTPUT_PREAMBLE`, `RUYI_EVENTS`, `RUYI_PATH_BEFORE_VENDOR`, `SharedResources`, `SubWorkspaceHooks`, `URL`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `cp`, `createConsoleLineDecoder`, `createNdjsonLineFeeder`, `crypto`, `dataRoot`, `dataRootAliases`, `decodeConsoleText`, `fs`, `fsp`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `ruyiVendorBinDir`, `safeJsonParse`, `samePathEntry`, `zlib` |
| `11-native-tools.js` | `00c-program-start.js` | backward | `ofWorkFolder`, `programFolders`, `programToStart` |
| `11-native-tools.js` | `01-config.js` | backward | `RUNTIME`, `atomicWriteJson`, `dropDamagedCopies`, `readConfig`, `readJsonForUpdate`, `safeSessionId`, `sessionPath` |
| `11-native-tools.js` | `01c-runtime-flags.js` | backward | `observationRecallEnabled` |
| `11-native-tools.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `11-native-tools.js` | `02-session-store.js` | backward | `loadSession`, `sessionDeleteTombstones` |
| `11-native-tools.js` | `03-bridge-guard.js` | backward | `_dataRootReal`, `ensureDataRootReal`, `existsExecutable`, `existsExecutableAsync`, `guardFileToolPath`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `pathWithinRoot`, `privacyLocalIo`, `realpathForContainment`, `sensitiveFileIdentities` |
| `11-native-tools.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `11-native-tools.js` | `04-permission-runtime.js` | backward | `activeChildren`, `collectBridgedTools`, `endLiveChild`, `killChildTree`, `logEvent`, `redact`, `sessionBridgedCatalog` |
| `11-native-tools.js` | `06-provider-engine.js` | backward | `markNetworkOnline`, `networkAnchors`, `probeAny` |
| `11-native-tools.js` | `06i-steward-core.js` | backward | `isStewardToolName` |
| `11-native-tools.js` | `07-autonomy.js` | backward | `MAIL_TEXT_MAX`, `activeAgentRuns`, `buildToolCatalog`, `dropPolicyDisabledBridgedTools`, `nativeToolAvailableInContext`, `neutralizeInjectedPrefixes` |
| `11-native-tools.js` | `10c-document-search.js` | backward | `DocumentSearch` |
| `11-native-tools.js` | `13f-native-tool-schemas.js` | forward | `MCP_TOOLS` |
| `11c-file-visual-io.js` | `00-boot.js` | backward | `MediaImageHooks` |
| `11c-file-visual-io.js` | `00c-program-start.js` | backward | `programToStart` |
| `11c-file-visual-io.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `11d-media-inspection.js` | `00-boot.js` | backward | `MediaImageHooks`, `externalRoot` |
| `11d-media-inspection.js` | `00c-program-start.js` | backward | `ofWorkFolder`, `programFolders`, `workFolders` |
| `11d-media-inspection.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `11d-media-inspection.js` | `11-native-tools.js` | backward | `crc32` |
| `11e-media-generation.js` | `00-boot.js` | backward | `URL`, `externalRoot` |
| `11e-media-generation.js` | `01-config.js` | backward | `send` |
| `11e-media-generation.js` | `04i-provider-wire.js` | backward | `providerWireProtocol` |
| `11g-hyperlink-wake.js` | `00-boot.js` | backward | `RuyiHyperLink`, `WorkDataMaintenanceHooks`, `fs`, `nowIso` |
| `11g-hyperlink-wake.js` | `01-config.js` | backward | `RUNTIME`, `readConfig`, `sessionPath` |
| `11g-hyperlink-wake.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnSettlers` |
| `11g-hyperlink-wake.js` | `04jh-hyperlink-threads.js` | backward | `HyperLinkThreads` |
| `11g-hyperlink-wake.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `activeAgentRuns` |
| `11g-hyperlink-wake.js` | `11-native-tools.js` | backward | `persistBackgroundJob`, `readBackgroundJobs` |
| `12-tool-dispatch.js` | `00-boot.js` | backward | `ASR_MAX_BODY_BYTES`, `DataBackupHooks`, `DocumentReadingHooks`, `InternalMcpHooks`, `MediaImageHooks`, `MigrationHooks`, `OVERLAY_ID`, `RuyiHyperLink`, `SKILL_ID_RE`, `SemanticRuntimeHooks`, `SessionFullTextHooks`, `TOOL_TIER_RANK`, `URL`, `agentCliHomes`, `crypto`, `externalRoot`, `fs`, `fsp`, `isPkg`, `makeId`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `samePathKey` |
| `12-tool-dispatch.js` | `00c-program-start.js` | backward | `inWorkFolder`, `passedOver`, `programToStart`, `spawnDetachedChecked` |
| `12-tool-dispatch.js` | `01-config.js` | backward | `RUNTIME`, `agentCliLauncherOk`, `atomicWriteJson`, `bootCliPathProbesPending`, `bundledNodeExe`, `commandForSelfMcp`, `configReadGeneration`, `defaultConfig`, `desktopMcpProductRoots`, `ensureDesktopMcpWarm`, `externalServerJs`, `isDesktopMcpRepo`, `normalizeConfig`, `readConfig`, `safeSessionId`, `selectedAgentCli`, `staticBase` |
| `12-tool-dispatch.js` | `01c-runtime-flags.js` | backward | `execResultCacheEnabled`, `execResultCacheMaxEntries`, `observationRecallEnabled` |
| `12-tool-dispatch.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `12-tool-dispatch.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `12-tool-dispatch.js` | `02-session-store.js` | backward | `JOURNAL_GLOBAL_MAX_BYTES`, `JOURNAL_KEEP_TURNS`, `JOURNAL_MAX_BEFORE_BYTES`, `SESSION_SCRATCHPAD_LIMITS`, `TURN_FILE_BACKGROUND_TOOLS`, `TURN_FILE_COMMAND_TOOLS`, `bridgedWriteRelativePathArg`, `journalBytesImage`, `journalConfirmAfterImages`, `journalCurrentFileImage`, `journalDropEntries`, `journalImagesMatch`, `journalReadIndex`, `journalRecord`, `journalRecordMany`, `journalRemoveFolders`, `journalRevertLogRead`, `journalSessionCtx`, `loadSession`, `normalizeMetaToolArgs`, `normalizeScratchpadKey`, `normalizeScratchpadText`, `normalizeTodoItems`, `readSessionScratchpad`, `reserveWorkspaceJournalFiles`, `scratchpadTotalChars`, `sessionObjectIsStale`, `sessionTextPrefix`, `updateSessionScratchpad`, `watchTurnFiles` |
| `12-tool-dispatch.js` | `02d-session-overrides.js` | backward | `cliBehindThread`, `cliEngineMode`, `configAtCall`, `liveSessionPermissionMode`, `sessionDesktopToolsOf` |
| `12-tool-dispatch.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs` |
| `12-tool-dispatch.js` | `03-bridge-guard.js` | backward | `OFFICE_WRITER_LIB_RE`, `PrivacyRecipientHooks`, `REVEAL_OPEN_SAFE_EXTS`, `UNC_DENIED_ERROR`, `WriteBoundaryHooks`, `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `buildBrowserOpenSpawn`, `buildOpenSpawn`, `buildRevealSpawn`, `guardFileToolPath`, `guardWorkspaceExecute`, `invalidFileName`, `isBrowserDocumentTarget`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `isSensitiveHardlinkStat`, `journalBridgedWrite`, `normalizeCwd`, `pathWithinRoot`, `privacyInspectLocalPath`, `privacyInspectionSegment`, `privacyLocalIo`, `realpathForContainment`, `remoteUncDenialResolved`, `resolveExecCwd`, `sensitiveFileIdentities`, `withoutSensitivePaths` |
| `12-tool-dispatch.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `12-tool-dispatch.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `12-tool-dispatch.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `activeChildren`, `assertSessionExecutionOwner`, `bridgedServerUnavailableMessage`, `configureMcpFromTool`, `enabledToolboxComponents`, `getBridgedClient`, `isEquivalentDesktopAccServer`, `isNativeToolName`, `killChildTree`, `logEvent`, `recordThreadResource`, `resolveBridge`, `resolveExternalMcpServers`, `resolveExternalMcpServersForTurn`, `revalidateSessionExecutionPermission`, `safeMcpInventory` |
| `12-tool-dispatch.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `12-tool-dispatch.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerBaseWithV1` |
| `12-tool-dispatch.js` | `04i-provider-wire.js` | backward | `providerWireProtocol` |
| `12-tool-dispatch.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `resolveAsrProvider`, `resolveProvider`, `transcribeAudioViaProvider`, `voiceLexiconAsrPromptFor` |
| `12-tool-dispatch.js` | `06-provider-engine.js` | backward | `PLAYBOOK_REQUIRES`, `buildRuntimeIdentityFacts`, `evalPlaybookAvailability`, `getCapabilities`, `listPlaybooksWithAvailability`, `loadAllPlaybooks`, `markNetworkOnline`, `neutralizeAuthoredText`, `peekCapabilities`, `updateAutomaticThreadTitle` |
| `12-tool-dispatch.js` | `06d-memory-domain.js` | backward | `listWorkbenchMemories`, `proposeMemoryRelationRevoke`, `proposeMemoryRelationTool`, `proposeMemoryRevision`, `proposeWorkbenchMemory`, `readWorkbenchMemory` |
| `12-tool-dispatch.js` | `06g-resource-leases.js` | backward | `commandHoldsFolder`, `nativeReadChanged`, `nativeReadStamp`, `nativeReadStampOf`, `nodeScriptReadFiles`, `noteReadPastCommand`, `rememberNativeRead` |
| `12-tool-dispatch.js` | `06ha-semantic-retrieval.js` | backward | `SemanticRetrieval` |
| `12-tool-dispatch.js` | `06i-steward-core.js` | backward | `StewardHooks`, `isStewardToolName`, `stewardAssemblePlaybookPrompt`, `stewardPlaybookMissingInputs` |
| `12-tool-dispatch.js` | `06y-tool-directory.js` | backward | `ToolDirectoryHooks` |
| `12-tool-dispatch.js` | `07-autonomy.js` | backward | `NATIVE_COMMAND_TOOL_NAMES`, `NATIVE_DESKTOP_TOOL_NAMES`, `bridgedToolTier`, `compareToolRetrievalShadow`, `createToolLoadingState`, `listCompactTools`, `nativeToolAvailableInContext`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolSchema`, `nativeToolsAcceptingArgKeys`, `searchToolCatalog`, `toolArgsSkeleton`, `toolDisabledByPolicy`, `toolDisabledResult` |
| `12-tool-dispatch.js` | `08-agent-runs.js` | backward | `BUILTIN_AGENT_WORKFLOWS`, `getAgentWorkflows` |
| `12-tool-dispatch.js` | `10-context-governance.js` | backward | `ToolPreparedMedia`, `observationCandidateKey`, `observationCommittedMessages`, `observationMainReadAllowed`, `observationOpenRawRef`, `observationProjectedRange`, `observationProjectedSpans`, `observationResultChecks`, `observationResultFinal`, `observationResultMark`, `observationSealRawRef`, `providerTurnQuotaKey`, `rehydrateObservation`, `searchObservationSnapshots`, `toolResultBudgetChars`, `toolResultCharCap` |
| `12-tool-dispatch.js` | `10c-document-search.js` | backward | `DocumentSearch` |
| `12-tool-dispatch.js` | `11-native-tools.js` | backward | `NativeSourceHooks`, `PATTERN_BOTH_WAYS`, `READ_PAGE_JSON_BUDGET`, `REGEX_SCAN_MAX_MS`, `REGEX_SCAN_WORKER_SRC`, `ZIP_MAX_ENTRIES`, `ZIP_MAX_SINGLE_FILE`, `ZIP_MAX_TOTAL`, `adaptiveCatalogForMcp`, `binaryReadHint`, `boundedReadPage`, `classifyListPattern`, `claudeMdAudit`, `codeReviewScan`, `codebaseSymbolSearch`, `dataProfile`, `dataProfileRaw`, `debugHypothesis`, `dependencyInventory`, `describeFsWriteError`, `docsSearch`, `downloadFileNameFrom`, `embeddedIpv4FromV6`, `explicitAllowDirs`, `explicitSegmentsOfGlob`, `explicitSegmentsOfRegex`, `firstHits`, `frontendAudit`, `gitCommit`, `gitDiff`, `gitLog`, `gitStatus`, `globToRegExp`, `guardDownloadDest`, `holdsWords`, `httpGetGuarded`, `httpRequest`, `isBinaryReadPath`, `isPrivateAddress`, `levenshtein`, `localTargetHint`, `maybeGroup`, `normalizeGlobPatternForRoot`, `normalizeSearchPattern`, `otherDocumentsUnread`, `powershellMissingOr`, `privacyReadTextWindow`, `privacySourceActive`, `privacySourceLine`, `privacySourceLineOffsets`, `privacySourceMark`, `privacySourceViews`, `probeRgAsync`, `prunedDirsHint`, `readIfExists`, `regexScanFilesBounded`, `searchFileContent`, `shellKillAndWait`, `shellList`, `shellMcpChildGuard`, `shellPoll`, `shellSend`, `shellStart`, `ssrfCheck`, `walkDepthHint`, `walkEnvelopeEntries`, `walkFiles`, `walkTruncationHint`, `webFetch`, `webFetchFailMessage`, `webSearch`, `zipCollectEntries`, `zipReadCentralDir`, `zipReadEntryDataAsync`, `zipWriteAsync` |
| `12-tool-dispatch.js` | `11b-file-text-io.js` | backward | `FileTextIo` |
| `12-tool-dispatch.js` | `11c-file-visual-io.js` | backward | `FileVisualIo` |
| `12-tool-dispatch.js` | `11d-media-inspection.js` | backward | `MediaInspection` |
| `12-tool-dispatch.js` | `11e-media-generation.js` | backward | `MediaGeneration` |
| `12-tool-dispatch.js` | `11f-motion-reference.js` | backward | `MotionReference` |
| `12b-agent-sub-workspaces.js` | `00-boot.js` | backward | `DataBackupHooks`, `SubWorkspaceHooks`, `cp`, `crypto`, `fs`, `fsp`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `text` |
| `12b-agent-sub-workspaces.js` | `00c-program-start.js` | backward | `programToStart` |
| `12b-agent-sub-workspaces.js` | `02-session-store.js` | backward | `JOURNAL_MAX_BEFORE_BYTES`, `journalBytesImage`, `journalDropEntries`, `journalRecordMany`, `journalRemoveFolders`, `journalResolveTurnSeq`, `loadSession`, `reserveWorkspaceJournalFiles` |
| `12b-agent-sub-workspaces.js` | `02f-turn-effect-kinds.js` | backward | `unwrapToolInvokeCall` |
| `12b-agent-sub-workspaces.js` | `03-bridge-guard.js` | backward | `guardFileToolPath`, `invalidFileName`, `pathWithinRoot`, `privacyLocalIo`, `realpathForContainment` |
| `12b-agent-sub-workspaces.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `12b-agent-sub-workspaces.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `12b-agent-sub-workspaces.js` | `04-permission-runtime.js` | backward | `killChildTree`, `logEvent` |
| `12b-agent-sub-workspaces.js` | `06g-resource-leases.js` | backward | `acquireResourceLease`, `acquireToolResourceLease`, `joinAgentWorkspace`, `normalizeAgentResource`, `releaseResourceLease` |
| `12b-agent-sub-workspaces.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `agentRunFile`, `agentWorktreePathOwned`, `nativeToolTier`, `readAgentRunSnapshot`, `removeAgentWorktree` |
| `12b-agent-sub-workspaces.js` | `08-agent-runs.js` | backward | `mapPool`, `saveAgentRun` |
| `12b-agent-sub-workspaces.js` | `11-native-tools.js` | backward | `shellKillAndWait`, `shellSessions` |
| `12b-agent-sub-workspaces.js` | `11b-file-text-io.js` | backward | `FileTextIo` |
| `12b-agent-sub-workspaces.js` | `12-tool-dispatch.js` | backward | `confirmFileCheckpoints`, `fileDeleteUnaskedMode`, `journalCheckpointWarn`, `privacyLocalCleanup`, `resolveFileToolPath`, `withFileToolWriteLock` |
| `13-http-router.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `APP_NAME`, `CONFIG_SCHEMA`, `CheckpointDiffReviews`, `CliBusinessHooks`, `DATA_ROOT_MIGRATION`, `DEFAULT_PORT`, `DataBackupHooks`, `DesktopLifetimeHooks`, `DocumentReadingHooks`, `EventStreamHooks`, `InternalMcpHooks`, `LEGACY_API_ERROR_CODES`, `MediaImageHooks`, `MemoryCliHooks`, `MemorySemanticHooks`, `MigrationHooks`, `OVERLAY_ID`, `ProxyModelHooks`, `RuyiHyperLink`, `SKILL_ID_RE`, `SemanticRuntimeHooks`, `SubWorkspaceHooks`, `ThreadRelayHooks`, `URL`, `VERSION`, `WorkDataAttachmentUploadHooks`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `WorkDataRootHooks`, `WorkDataSetupHooks`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `buildUsageSummary`, `confirmDataRoot`, `cp`, `crypto`, `dataRoot`, `dataRootAliases`, `dataRootSource`, `defaultDataRoots`, `ensureDirs`, `exePath`, `externalRoot`, `flushUsageLedgerSync`, `fs`, `fsp`, `http`, `isDirectServeInvocation`, `isPkg`, `json`, `lstatOrNull`, `migrateLegacyDataRoot`, `nowIso`, `os`, `path`, `paths`, `recordInstallLaunch`, `runKeyedChain`, `safeJsonParse` |
| `13-http-router.js` | `00b-ruyi-names.js` | backward | `LEGACY_RUYI_MCP_SERVER_IDS`, `RUYI_MCP_SERVER_ID` |
| `13-http-router.js` | `00c-program-start.js` | backward | `spawnDetachedChecked` |
| `13-http-router.js` | `01-config.js` | backward | `ConfigPatchHooks`, `RUNTIME`, `atomicWriteJson`, `authorizeRoute`, `autoImportClaudeCodeMcp`, `beginBootCliPathProbes`, `contentTypeFor`, `decodeClaudeCliText`, `desktopMcpDetectionPending`, `detectClaudePath`, `detectDesktopMcp`, `detectKimiPath`, `effectiveAnthropicEnv`, `ensureDesktopMcpWarm`, `externalServerJs`, `finishBootCliPathProbes`, `generateMcpConfig`, `hostAllowed`, `isLoopbackBindHost`, `mcpConfigFilePath`, `mutateConfig`, `prepareAgentCliSpawn`, `readConfig`, `readJsonBody`, `requestIsLoopback`, `safeSessionId`, `selectedAgentCli`, `send`, `sendError`, `serveStatic`, `sweepStaleScriptFiles`, `syncAgentCliMcpManifests`, `syncAgentRolesToClaude`, `syncClaudeCliSettings`, `syncMcpServersToClaude`, `tokenMatches`, `tokenOk`, `waitForBootCliPathProbes` |
| `13-http-router.js` | `01c-runtime-flags.js` | backward | `coreMemoryCharBudget`, `coreMemoryMaxItems`, `memoryFixedSelectionMax`, `memoryRelevanceMax`, `observationRecallEnabled` |
| `13-http-router.js` | `01d-win-cmdline.js` | backward | `launchOptions` |
| `13-http-router.js` | `01e-permission-modes.js` | backward | `BUILTIN_AGENT_ROLES`, `PERMISSION_MODES`, `annotateAgentRoleEffective`, `normalizeAgentRole` |
| `13-http-router.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES` |
| `13-http-router.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13-http-router.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13-http-router.js` | `01o-work-data-keys.js` | backward | `WorkDataKeyRewrap` |
| `13-http-router.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13-http-router.js` | `01v-work-data-manifest.js` | backward | `WorkDataManifest` |
| `13-http-router.js` | `02-session-store.js` | backward | `ThreadHooks`, `flushSessionIndexSync`, `invalidateSessionIndex`, `journalBytesImage`, `journalPhysicalTarget`, `journalReadBefore`, `journalReadIndex`, `journalResumeRetirements`, `journalTargetAnchor`, `loadSession`, `markInterruptedInterventions`, `mutateSession`, `readSessionHeadText`, `readSessionRouteHead`, `sessionHeadIsWorkDataError`, `workDataKeys`, `workspaceBaselineIsCodePath`, `workspaceBaselinePathKey` |
| `13-http-router.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute` |
| `13-http-router.js` | `03-bridge-guard.js` | backward | `PREVIEW_TEXT_EXTS`, `buildCodeEditorSpawn`, `buildRevealSpawn`, `ensureDataRootReal`, `existsExecutable`, `fileAllowedRoots`, `guardFileToolPath`, `guardWorkspacePath`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `launchCodeEditor`, `madeForProject`, `materializeCheckpointEditorDiff`, `normalizeCwd`, `pathWithinAnyRoot`, `pathWithinRoot`, `readFilePreview`, `remoteUncDenialResolved`, `resolvePreferredCodeEditor`, `resolveWorkspace` |
| `13-http-router.js` | `03b-privacy-local-drive.js` | backward | `PrivacyLocalDriveProbe` |
| `13-http-router.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `13-http-router.js` | `04-permission-runtime.js` | backward | `LOG_TAIL_DEFAULT_LINES`, `LOG_TAIL_MAX_LINES`, `ToolboxHooks`, `activeChildren`, `componentWorkDir`, `componentWorkRoot`, `killAllMcpClients`, `killChildTree`, `logEvent`, `makeAttachmentRecord`, `readLogTailSnapshot`, `redact`, `requestSessionExecutionStop`, `resolveExternalMcpServers`, `stopSession` |
| `13-http-router.js` | `04h-provider-http.js` | backward | `providerOutOfCredit`, `providerScrubSecrets` |
| `13-http-router.js` | `04i-provider-wire.js` | backward | `PROVIDER_WIRE_PROTOCOLS`, `normalizeProviderApiStyle` |
| `13-http-router.js` | `05-claude-engine.js` | backward | `CLAUDE_ENDPOINT_PRESETS`, `PROVIDER_PRESETS`, `activeOpenAiProvider`, `agentCliAdapter`, `maskProviders`, `maskedSecretConflictMessage`, `maskedSecretConflicts`, `sanitizeProvider`, `unmaskProviders` |
| `13-http-router.js` | `05b-kimi-bridge.js` | backward | `applyKimiStatusToSession`, `kimiSessionStatus`, `kimiStatusFingerprint`, `kimiUsageFromStatus` |
| `13-http-router.js` | `06-provider-engine.js` | backward | `ERROR_CLASSES`, `buildMetricsPayload`, `buildOpsMetrics`, `collectAudit`, `collectStorageStats`, `deleteUserPlaybook`, `draftPlaybookFromSession`, `getCapabilities`, `listPlaybooksNonBlocking`, `listPlaybooksWithAvailability`, `matchServiceEntry`, `maybeRecordStorageTrend`, `normalizePlaybook`, `playbookReuseSources`, `recordRequestMetric`, `saveUserPlaybook`, `storageSweep` |
| `13-http-router.js` | `06d-memory-domain.js` | backward | `MEMORY_EXCLUSION_MAX`, `analyzeMemoryMaintenance`, `applyMemoryRelationProposal`, `confirmMemoryRelation`, `decideMemoryProposal`, `deleteMemory`, `deleteMemoryRelation`, `draftMemoryFromSession`, `listMemoryProjectGroups`, `listMemoryRelations`, `loadMemoryRegistry`, `memoryFailureResponse`, `migrateLegacyAccMemory`, `migrateMemory`, `moveMemoryScope`, `patchMemoryMetadata`, `projectKeyForCwd`, `proposeMemoryRelation`, `readMemoryItem`, `replayPendingMemoryProposal`, `resolveCoreMemoryState`, `saveConfirmedNewMemory`, `saveMemory`, `syncAgentInstructionImports` |
| `13-http-router.js` | `06f-autonomy-grants.js` | backward | `activeDriverRuns`, `autonomyGrants`, `dryRunGrantFiles`, `listGrantsView`, `normalizeGrant`, `revokeAllGrants`, `revokeGrant` |
| `13-http-router.js` | `06ha-semantic-retrieval.js` | backward | `SemanticPolicyConsumers`, `SemanticWindowPolicy` |
| `13-http-router.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeCore` |
| `13-http-router.js` | `06i-steward-core.js` | backward | `StewardHooks`, `isStewardToolName` |
| `13-http-router.js` | `07-autonomy.js` | backward | `buildClaudeAgentDefinitions`, `fetchOpenAiModels`, `getAgentRoleLibrary`, `probeProviderCompletion`, `projectAgentRoleFile`, `projectCwdDirectoryFailure`, `readClaudeProjectAgentRoles`, `readProjectAgentRoles`, `saveProjectAgentRoles` |
| `13-http-router.js` | `08-agent-runs.js` | backward | `AGENT_INSTRUCTION_MAX`, `agentWorkflowSaveProblem`, `autoResumeInterruptedRuns`, `deleteAgentWorkflow`, `findChatProvider`, `getAgentWorkflowLayers`, `mapPool`, `markInterruptedAgentRuns`, `normalizeAgentWorkflow`, `providerName`, `saveAgentWorkflow` |
| `13-http-router.js` | `10-context-governance.js` | backward | `agentConversationContextMeta`, `cachedContextLength`, `configuredConversationWindow`, `contextWindowFromTable`, `learnedWindowCap`, `resolveContextWindow`, `runAgentExternalCompact`, `runProviderCompactTracked`, `scheduleAgentWakesAtBoot`, `streamChat` |
| `13-http-router.js` | `11-native-tools.js` | backward | `killAllShellSessions`, `probeRgAsync` |
| `13-http-router.js` | `12-tool-dispatch.js` | backward | `LAUNCH_MODE`, `TOOL_HANDLERS`, `computeHealth`, `loadSkillRegistry`, `toolCall`, `unknownToolError` |
| `13-http-router.js` | `13b-api-domain-routes.js` | forward | `handleAudioApiRoutes`, `handleCheckpointApiRoutes`, `handleMcpApiRoutes`, `handleSteerApiRoute`, `maybeCompressImageAttachment`, `maybeOcrImageAttachment`, `maybeTranscribeAudioAttachment` |
| `13-http-router.js` | `13c-overlay-routes.js` | forward | `handleOverlayApiRoutes` |
| `13-http-router.js` | `13d-core-domain-routes.js` | forward | `handleAgentRunApiRoutes`, `handleInterventionApiRoutes`, `handleMissionsApiRoutes`, `handleSessionApiRoutes` |
| `13-http-router.js` | `13e-pretender-index.js` | forward | `warmPretenderProjectionIndex` |
| `13-http-router.js` | `13f-native-tool-schemas.js` | backward | `MCP_TOOLS` |
| `13-http-router.js` | `13s-scheduler.js` | forward | `handleSchedulerApiRoutes`, `startScheduler`, `stopScheduler` |
| `13aa-steward-delivery.js` | `00-boot.js` | backward | `DeliveryHooks`, `RuyiHyperLink`, `ThreadRelayHooks`, `URL`, `apiFailure`, `apiSessionNotFound`, `crypto`, `fs`, `fsp`, `json`, `nowIso`, `path`, `paths` |
| `13aa-steward-delivery.js` | `01-config.js` | backward | `readConfig`, `safeSessionId`, `send`, `tokenOk` |
| `13aa-steward-delivery.js` | `02-session-store.js` | backward | `buildMissionAcceptanceProjection`, `kindForPath`, `loadSession`, `readMissionContainer`, `sessionBodyPaths`, `sessionDiskWriteSeqOf`, `sessionDisplayTitle`, `sessionMissionId`, `turnSummaryWorks` |
| `13aa-steward-delivery.js` | `03-bridge-guard.js` | backward | `ensureDataRootReal`, `fileAllowedRoots`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `pathWithinAnyRoot`, `readFilePreview`, `remoteUncDenialResolved` |
| `13aa-steward-delivery.js` | `04-permission-runtime.js` | backward | `sessionExecutionSnapshot` |
| `13aa-steward-delivery.js` | `06i-steward-core.js` | backward | `StewardHooks` |
| `13aa-steward-delivery.js` | `13j-steward-tool-base.js` | backward | `stewardFail`, `stewardRawKind` |
| `13ab-privacy-api.js` | `00-boot.js` | backward | `apiFailure`, `crypto`, `json`, `nowIso`, `paths` |
| `13ab-privacy-api.js` | `01-config.js` | backward | `DurableJsonStore`, `configReadCache`, `configReadGeneration`, `mutateConfig`, `readConfig`, `safeSessionId`, `send`, `sendError` |
| `13ab-privacy-api.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13ab-privacy-api.js` | `01i-privacy-rules.js` | backward | `PrivacyRuleCatalog` |
| `13ab-privacy-api.js` | `01m-privacy-regex.js` | backward | `PrivacyRegex` |
| `13ab-privacy-api.js` | `02-session-store.js` | backward | `loadSession`, `sessionDiskWriteSeqOf` |
| `13ab-privacy-api.js` | `02e-session-engine-route.js` | backward | `sessionEngineRouteFromConfig` |
| `13ab-privacy-api.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs` |
| `13ab-privacy-api.js` | `03-bridge-guard.js` | backward | `PrivacyFileIoHooks`, `PrivacyRecipientHooks` |
| `13ab-privacy-api.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13ab-privacy-api.js` | `03b-privacy-local-drive.js` | backward | `PrivacyLocalDriveProbe` |
| `13ab-privacy-api.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `activeChildren`, `readLogTailSnapshot`, `turnSettlers` |
| `13ab-privacy-api.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks` |
| `13ab-privacy-api.js` | `07-autonomy.js` | backward | `nativeToolSchema` |
| `13ab-privacy-api.js` | `12-tool-dispatch.js` | backward | `TOOL_HANDLERS`, `planPrivacyToolDisclosure` |
| `13ab-privacy-api.js` | `13j-steward-tool-base.js` | backward | `STEWARD_MEMORY_SCHEMA`, `stewardAppendDecision`, `stewardMemoryChain`, `stewardMemoryWriteEpoch`, `stewardPanelGate`, `stewardReadMemoryStore` |
| `13ac-mcp-consumer.js` | `00-boot.js` | backward | `SessionExecutionHooks`, `VERSION`, `WorkDataMaintenanceHooks`, `crypto`, `dataRoot`, `fsp`, `json`, `makeId`, `path`, `paths`, `runKeyedChain` |
| `13ac-mcp-consumer.js` | `01-config.js` | backward | `DurableJsonStore`, `RUNTIME`, `atomicWriteJson`, `commandForSelfMcp`, `configReadGeneration`, `readConfig`, `requestIsLoopback`, `safeSessionId`, `send`, `sessionWriteChains`, `tokenOk` |
| `13ac-mcp-consumer.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13ac-mcp-consumer.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13ac-mcp-consumer.js` | `02-session-store.js` | backward | `loadSession`, `openThread`, `saveSession`, `sessionDiskWriteSeqOf` |
| `13ac-mcp-consumer.js` | `03-bridge-guard.js` | backward | `privacyInspectLocalPath`, `withFileAccessCeiling` |
| `13ac-mcp-consumer.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13ac-mcp-consumer.js` | `04-permission-runtime.js` | backward | `activeChildren`, `recordSessionExecutionOwner`, `turnSettlers` |
| `13ac-mcp-consumer.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `13ac-mcp-consumer.js` | `07-autonomy.js` | backward | `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolTier` |
| `13ac-mcp-consumer.js` | `10-context-governance.js` | backward | `truncateToolResult` |
| `13ac-mcp-consumer.js` | `12-tool-dispatch.js` | backward | `toolCall` |
| `13ac-mcp-consumer.js` | `13f-native-tool-schemas.js` | backward | `MCP_TOOLS` |
| `13ad-memory-cli-relay.js` | `00-boot.js` | backward | `MemoryCliHooks`, `VERSION`, `crypto`, `dataRoot`, `fsp`, `json`, `path`, `paths` |
| `13ad-memory-cli-relay.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID` |
| `13ad-memory-cli-relay.js` | `01-config.js` | backward | `RUNTIME`, `atomicWriteJson`, `commandForSelfMcp`, `readConfig`, `requestIsLoopback`, `safeSessionId`, `send` |
| `13ad-memory-cli-relay.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13ad-memory-cli-relay.js` | `04-permission-runtime.js` | backward | `activeChildren`, `turnSettlers` |
| `13ad-memory-cli-relay.js` | `06d-memory-domain.js` | backward | `listWorkbenchMemories`, `readWorkbenchMemory` |
| `13ad-memory-cli-relay.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `activeAgentRuns` |
| `13ad-memory-cli-relay.js` | `13f-native-tool-schemas.js` | backward | `MCP_TOOLS` |
| `13ae-cli-business-services.js` | `00-boot.js` | backward | `CliBusinessHooks`, `EventStreamHooks`, `WorkDataMaintenanceHooks`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `json`, `makeId`, `nowIso` |
| `13ae-cli-business-services.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_CLI_TOOL_PREFIX` |
| `13ae-cli-business-services.js` | `01-config.js` | backward | `detectClaudePath`, `readConfig`, `safeSessionId` |
| `13ae-cli-business-services.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES`, `resolvePermissionMode` |
| `13ae-cli-business-services.js` | `02-session-store.js` | backward | `MISSION_MAX_TEXT`, `applyMissionUpdate`, `bumpMissionChangeSeq`, `evaluateMissionCheck`, `loadSession`, `maybeFinalizeMission`, `missionControlCommand`, `mutateSession`, `normalizeMission`, `normalizeTodoItems`, `recordMissionCheckResult`, `registerIntervention`, `saveSession`, `settleIntervention` |
| `13ae-cli-business-services.js` | `02d-session-overrides.js` | backward | `applySessionDesktopToolsOverride`, `liveSessionPermissionMode`, `permissionModeStricter`, `sessionDesktopToolsOf`, `threadConsentMark` |
| `13ae-cli-business-services.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `inferSessionEngineRoute` |
| `13ae-cli-business-services.js` | `03-bridge-guard.js` | backward | `CLI_WRITE_TOOLS`, `bridgedReadPathGate`, `cliWriteTarget`, `existsExecutableAsync`, `normalizeCwd` |
| `13ae-cli-business-services.js` | `04-permission-runtime.js` | backward | `activeChildren`, `driverAutoSessions`, `logEvent`, `pendingPermissions`, `permissionWaitMs`, `requestUserQuestion`, `runAutomaticInterventionDecision` |
| `13ae-cli-business-services.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `resolveProvider` |
| `13ae-cli-business-services.js` | `06f-autonomy-grants.js` | backward | `CLI_TOOL_TIER`, `consumeGrant` |
| `13ae-cli-business-services.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `CLAUDE_COMMAND_TOOLS`, `DESKTOP_MCP_SERVER_ID`, `activeAgentRuns`, `getAgentRoleLibrary`, `nativeToolGate`, `nativeToolTier`, `permissionCardFacts`, `toolDisabledByPolicy`, `toolDisabledResult` |
| `13ae-cli-business-services.js` | `08-agent-runs.js` | backward | `agentRunResultSlice`, `buildAgentRunEnvelope`, `confirmNodeProviders`, `findChatProvider`, `orchestrateModeProblem`, `planNodeProviders`, `resolveOrchestrateNodes`, `saveAgentRun` |
| `13ae-cli-business-services.js` | `09-workflow.js` | backward | `deliverAgentRunEnvelope`, `resolveWaitAgentsMs`, `runAgentWorkflow`, `settleWaitEnvelopes`, `waitForAgentRunResults` |
| `13af-internal-mcp-relay.js` | `00-boot.js` | backward | `InternalMcpHooks`, `MAX_BODY_BYTES`, `ThreadWorkspace`, `VERSION`, `crypto`, `dataRoot`, `json`, `path`, `paths` |
| `13af-internal-mcp-relay.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID` |
| `13af-internal-mcp-relay.js` | `01-config.js` | backward | `RUNTIME`, `commandForSelfMcp`, `readConfig`, `requestIsLoopback`, `safeSessionId`, `send` |
| `13af-internal-mcp-relay.js` | `01c-runtime-flags.js` | backward | `observationRecallEnabled` |
| `13af-internal-mcp-relay.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13af-internal-mcp-relay.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride`, `cliBehindThread` |
| `13af-internal-mcp-relay.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13af-internal-mcp-relay.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `activeChildren`, `turnSettlers` |
| `13af-internal-mcp-relay.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `13af-internal-mcp-relay.js` | `05-claude-engine.js` | backward | `maskProviders` |
| `13af-internal-mcp-relay.js` | `06i-steward-core.js` | backward | `isStewardToolName`, `stewardPaidSubmissionReason` |
| `13af-internal-mcp-relay.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `TOOL_PACK_DESCRIPTIONS`, `activeAgentRuns`, `nativeToolAvailableInContext`, `nativeToolGate`, `nativeToolTier`, `toolPackForName` |
| `13af-internal-mcp-relay.js` | `10-context-governance.js` | backward | `modelToolView`, `truncateToolResult` |
| `13af-internal-mcp-relay.js` | `12-tool-dispatch.js` | backward | `toolCall` |
| `13af-internal-mcp-relay.js` | `13ae-cli-business-services.js` | backward | `cliAgentLaunchService`, `cliAgentResultService`, `cliMissionService`, `cliPermissionService`, `cliQuestionService`, `cliTodoService` |
| `13af-internal-mcp-relay.js` | `13f-native-tool-schemas.js` | backward | `MCP_TOOLS` |
| `13ag-work-data-maintenance.js` | `00-boot.js` | backward | `DesktopLifetimeHooks`, `InternalMcpHooks`, `MediaImageHooks`, `MemoryCliHooks`, `SemanticRuntimeHooks`, `SessionFullTextHooks`, `WorkDataMaintenanceHooks`, `fs`, `paths`, `usageLedgerChain` |
| `13ag-work-data-maintenance.js` | `01-config.js` | backward | `configMutateChain`, `configWriteChain`, `kimiMcpSyncChains`, `sessionWriteChains` |
| `13ag-work-data-maintenance.js` | `02-session-store.js` | backward | `flushSessionIndex`, `inflightSessionIndex`, `interventionWriteChains`, `journalRevertChains`, `journalWriteChains`, `missionChangeWriteChains`, `missionContainerChains`, `pendingSessionIndex`, `sessionIndexChain`, `sessionIndexFlushTimer`, `sessionIndexRebuildsActive`, `sessionMetaDeferChains`, `sessionMutateChains`, `sessionNotesWriteChains`, `sessionScratchpadChains` |
| `13ag-work-data-maintenance.js` | `03b-privacy-local-drive.js` | backward | `PrivacyLocalDriveProbe` |
| `13ag-work-data-maintenance.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `activeChildren`, `flushWorkbenchLogs`, `killAllMcpClients`, `logStream`, `turnOutcomePending`, `turnSettlers` |
| `13ag-work-data-maintenance.js` | `04f-toolbox-services.js` | backward | `toolboxReconcileChain`, `toolboxServices` |
| `13ag-work-data-maintenance.js` | `05-claude-engine.js` | backward | `voiceLexiconChains` |
| `13ag-work-data-maintenance.js` | `05b-kimi-bridge.js` | backward | `kimiBridgeState`, `kimiHttpControllers`, `stopKimiServer` |
| `13ag-work-data-maintenance.js` | `06-provider-engine.js` | backward | `engineTranscriptLedgerChain` |
| `13ag-work-data-maintenance.js` | `06d-memory-domain.js` | backward | `agentInstructionChain`, `memoryItemWriteChains`, `memoryProposalStateChains`, `memoryRelationChains`, `memoryUsageWriteChain` |
| `13ag-work-data-maintenance.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `agentRunWriteChains` |
| `13ag-work-data-maintenance.js` | `08-agent-runs.js` | backward | `agentRunEventChains`, `projectWorkflowChains` |
| `13ag-work-data-maintenance.js` | `10-context-governance.js` | backward | `agentWakeTimers`, `scheduleAgentWake` |
| `13ag-work-data-maintenance.js` | `11-native-tools.js` | backward | `backgroundJobChains`, `killAllShellSessions`, `shellSessions` |
| `13ag-work-data-maintenance.js` | `12-tool-dispatch.js` | backward | `fileToolWriteChains` |
| `13ag-work-data-maintenance.js` | `13-http-router.js` | backward | `kimiModelProbeChildren`, `proxyModelsCacheChains`, `stopKimiModelProbes` |
| `13ag-work-data-maintenance.js` | `13ac-mcp-consumer.js` | backward | `McpConsumers` |
| `13ag-work-data-maintenance.js` | `13e-pretender-index.js` | backward | `flushPretenderPersist`, `pretenderIndexRuntime`, `pretenderScheduleVerify`, `schedulePretenderPersist` |
| `13ag-work-data-maintenance.js` | `13i-steward-inbox.js` | backward | `stewardAppendChain`, `stewardClearWake`, `stewardRunTick`, `stewardRuntime`, `stewardScheduleWake` |
| `13ag-work-data-maintenance.js` | `13j-steward-tool-base.js` | backward | `stewardDecisionChain`, `stewardMemoryChain` |
| `13ag-work-data-maintenance.js` | `13m-steward-runner-base.js` | backward | `stewardRunnerRuntime` |
| `13ag-work-data-maintenance.js` | `13n-steward-arbiter.js` | backward | `stewardArbiter` |
| `13ag-work-data-maintenance.js` | `13q-steward-runner-turn.js` | backward | `stewardArchiveChains`, `stewardQueuedWork`, `stewardScheduleInboxDrain`, `stewardUserWaiters` |
| `13ag-work-data-maintenance.js` | `13s-scheduler.js` | backward | `schedulerEnsureTimer`, `schedulerFiresChain`, `schedulerRuntime`, `schedulerTasksChain`, `schedulerTick` |
| `13ag-work-data-maintenance.js` | `13u-migration-center.js` | backward | `migrationChain` |
| `13ah-work-data-setup.js` | `00-boot.js` | backward | `DataBackupHooks`, `DesktopLifetimeHooks`, `URL`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `WorkDataMaintenanceWorkerHooks`, `WorkDataRootHooks`, `WorkDataSetupHooks`, `crypto`, `dataRoot`, `fsp`, `json`, `nowIso`, `path`, `paths`, `runKeyedChain` |
| `13ah-work-data-setup.js` | `01-config.js` | backward | `safeSessionId`, `send` |
| `13ah-work-data-setup.js` | `01ac-work-data-root-hygiene.js` | backward | `WorkDataRootHygiene` |
| `13ah-work-data-setup.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13ah-work-data-setup.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `13ah-work-data-setup.js` | `01v-work-data-manifest.js` | backward | `WorkDataManifest` |
| `13ah-work-data-setup.js` | `01w-work-data-native-publish.js` | backward | `WorkDataNativePublish` |
| `13ah-work-data-setup.js` | `01z-work-data-root-authority.js` | backward | `WorkDataRootAuthority` |
| `13ah-work-data-setup.js` | `04-permission-runtime.js` | backward | `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `sessionExecutionCheck`, `turnSettlers` |
| `13ah-work-data-setup.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `activeAgentRuns` |
| `13ah-work-data-setup.js` | `11-native-tools.js` | backward | `shellSessions` |
| `13ah-work-data-setup.js` | `13at-work-data-restore-uploads.js` | backward | `WorkDataRestoreUploads` |
| `13ai-work-data-worker.js` | `00-boot.js` | backward | `DesktopLifetimeHooks` |
| `13ai-work-data-worker.js` | `01w-work-data-native-publish.js` | backward | `WorkDataNativePublish` |
| `13ai-work-data-worker.js` | `13at-work-data-restore-uploads.js` | backward | `WorkDataRestoreUploads` |
| `13aj-work-data-control.js` | `01ab-work-data-full-snapshot.js` | backward | `WorkDataFullSnapshot` |
| `13ak-work-data-cold-operations.js` | `00-boot.js` | backward | `MigrationHooks`, `VERSION` |
| `13ak-work-data-cold-operations.js` | `01-config.js` | backward | `atomicWriteJson` |
| `13ak-work-data-cold-operations.js` | `01ae-work-data-maintenance-result.js` | backward | `WorkDataMaintenanceResult` |
| `13ak-work-data-cold-operations.js` | `01al-work-data-uploads-owner.js` | backward | `WorkDataUploadsOwner` |
| `13ak-work-data-cold-operations.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `13ak-work-data-cold-operations.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `13ak-work-data-cold-operations.js` | `01v-work-data-manifest.js` | backward | `WorkDataManifest` |
| `13ak-work-data-cold-operations.js` | `01w-work-data-native-publish.js` | backward | `WorkDataNativePublish` |
| `13ak-work-data-cold-operations.js` | `13aj-work-data-control.js` | backward | `WorkDataMaintenanceControl` |
| `13al-work-data-maintenance-http.js` | `00-boot.js` | backward | `URL`, `crypto`, `http` |
| `13am-work-data-maintenance-runtime.js` | `00-boot.js` | backward | `DesktopLifetimeHooks`, `MigrationHooks`, `WorkDataMaintenanceRuntimeHooks` |
| `13am-work-data-maintenance-runtime.js` | `01ae-work-data-maintenance-result.js` | backward | `WorkDataMaintenanceResult` |
| `13am-work-data-maintenance-runtime.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13am-work-data-maintenance-runtime.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `13am-work-data-maintenance-runtime.js` | `01v-work-data-manifest.js` | backward | `WorkDataManifest` |
| `13am-work-data-maintenance-runtime.js` | `13ai-work-data-worker.js` | backward | `WorkDataMaintenanceWorker` |
| `13am-work-data-maintenance-runtime.js` | `13aj-work-data-control.js` | backward | `WorkDataMaintenanceControl` |
| `13am-work-data-maintenance-runtime.js` | `13ak-work-data-cold-operations.js` | backward | `WorkDataColdOperations` |
| `13am-work-data-maintenance-runtime.js` | `13al-work-data-maintenance-http.js` | backward | `WorkDataMaintenanceHttp` |
| `13ao-session-related.js` | `00-boot.js` | backward | `text` |
| `13ao-session-related.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `13ap-session-fulltext-index.js` | `00-boot.js` | backward | `MediaImageHooks`, `SemanticFailurePolicy`, `SemanticRuntimeHooks`, `SessionFullTextHooks`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `crypto`, `decodeTextFileBytes`, `fsp`, `path`, `paths`, `text` |
| `13ap-session-fulltext-index.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig`, `safeSessionId`, `sessionPath` |
| `13ap-session-fulltext-index.js` | `01ak-work-data-attachment-runtime.js` | backward | `WorkDataAttachmentRuntime` |
| `13ap-session-fulltext-index.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13ap-session-fulltext-index.js` | `02-session-store.js` | backward | `createSessionFullTextSource`, `sessionFullTextSourceSerial`, `sessionMeta`, `workDataKeys` |
| `13ap-session-fulltext-index.js` | `04-permission-runtime.js` | backward | `sanitizeFsSegmentName`, `turnSettlers` |
| `13ap-session-fulltext-index.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `13ap-session-fulltext-index.js` | `06h1-search-words.js` | backward | `SearchWords` |
| `13ap-session-fulltext-index.js` | `06h9-semantic-policy.js` | backward | `SemanticOriginalWindows` |
| `13ap-session-fulltext-index.js` | `06ha-semantic-retrieval.js` | backward | `SemanticPolicyConsumers`, `SemanticRetrieval` |
| `13ap-session-fulltext-index.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `13ap-session-fulltext-index.js` | `07-autonomy.js` | backward | `activeAgentRuns` |
| `13ap-session-fulltext-index.js` | `11c-file-visual-io.js` | backward | `FileVisualIo` |
| `13ap-session-fulltext-index.js` | `13ao-session-related.js` | backward | `SessionPassages` |
| `13ap-session-fulltext-index.js` | `13d-core-domain-routes.js` | backward | `sessionSearchRowIsNoise` |
| `13aq-work-data-native-adapters.js` | `00-boot.js` | backward | `MigrationHooks`, `VERSION`, `path` |
| `13aq-work-data-native-adapters.js` | `01-config.js` | backward | `atomicWriteJson` |
| `13aq-work-data-native-adapters.js` | `01aa-work-data-tree.js` | backward | `WorkDataTree` |
| `13aq-work-data-native-adapters.js` | `01ab-work-data-full-snapshot.js` | backward | `WorkDataFullSnapshot` |
| `13aq-work-data-native-adapters.js` | `01ad-work-data-migration-host.js` | backward | `WorkDataMigrationHost` |
| `13aq-work-data-native-adapters.js` | `01ae-work-data-maintenance-result.js` | backward | `WorkDataMaintenanceResult` |
| `13aq-work-data-native-adapters.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13aq-work-data-native-adapters.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `13aq-work-data-native-adapters.js` | `01o-work-data-keys.js` | backward | `WorkDataKeys` |
| `13aq-work-data-native-adapters.js` | `01v-work-data-manifest.js` | backward | `WorkDataManifest` |
| `13aq-work-data-native-adapters.js` | `01w-work-data-native-publish.js` | backward | `WorkDataNativePublish` |
| `13aq-work-data-native-adapters.js` | `13ai-work-data-worker.js` | backward | `WorkDataMaintenanceWorker` |
| `13aq-work-data-native-adapters.js` | `13an-work-data-disposable-tree.js` | backward | `WorkDataDisposableNativeTree` |
| `13aq-work-data-native-adapters.js` | `13u-migration-center.js` | backward | `migrationCapsuleBroker`, `migrationCapsuleCapturePreserved`, `migrationCapsuleShape`, `migrationCreateCandidateBoundary` |
| `13aq-work-data-native-adapters.js` | `13y-external-bot-credentials.js` | backward | `ExternalBotCredentials` |
| `13ar-work-data-verifier-entry.js` | `00-boot.js` | backward | `exePath`, `isPkg` |
| `13ar-work-data-verifier-entry.js` | `13aq-work-data-native-adapters.js` | backward | `WorkDataNativeAdapters` |
| `13as-session-fulltext-consumers.js` | `00-boot.js` | backward | `InternalMcpHooks`, `SessionFullTextHooks`, `fsp`, `path`, `paths` |
| `13as-session-fulltext-consumers.js` | `01-config.js` | backward | `RUNTIME`, `configReadGeneration`, `originOk`, `readConfig`, `safeSessionId`, `sessionWriteChains`, `tokenOk` |
| `13as-session-fulltext-consumers.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13as-session-fulltext-consumers.js` | `02-session-store.js` | backward | `createSessionFullTextSource`, `readSessionHeadText`, `sessionFullTextHeadWrites`, `sessionFullTextSourceSerial`, `sessionMeta` |
| `13as-session-fulltext-consumers.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf` |
| `13as-session-fulltext-consumers.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13as-session-fulltext-consumers.js` | `04-permission-runtime.js` | backward | `logEvent`, `redact`, `turnSettlers` |
| `13as-session-fulltext-consumers.js` | `06d-memory-domain.js` | backward | `projectKeyForCwd` |
| `13as-session-fulltext-consumers.js` | `06h1-search-words.js` | backward | `SearchWords` |
| `13as-session-fulltext-consumers.js` | `06ha-semantic-retrieval.js` | backward | `SemanticRetrieval` |
| `13as-session-fulltext-consumers.js` | `07-autonomy.js` | backward | `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolTier` |
| `13as-session-fulltext-consumers.js` | `10-context-governance.js` | backward | `observationMainReadAllowed` |
| `13as-session-fulltext-consumers.js` | `13ao-session-related.js` | backward | `SessionPassages` |
| `13at-work-data-restore-uploads.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `13au-work-data-runtime-host.js` | `00-boot.js` | backward | `MigrationHooks`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `WorkDataMaintenanceWorkerHooks` |
| `13au-work-data-runtime-host.js` | `01ae-work-data-maintenance-result.js` | backward | `WorkDataMaintenanceResult` |
| `13au-work-data-runtime-host.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13au-work-data-runtime-host.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `13au-work-data-runtime-host.js` | `01o-work-data-keys.js` | backward | `WorkDataKeys` |
| `13au-work-data-runtime-host.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `13au-work-data-runtime-host.js` | `01w-work-data-native-publish.js` | backward | `WorkDataNativePublish` |
| `13au-work-data-runtime-host.js` | `13ai-work-data-worker.js` | backward | `WorkDataMaintenanceWorker` |
| `13au-work-data-runtime-host.js` | `13aj-work-data-control.js` | backward | `WorkDataMaintenanceControl` |
| `13au-work-data-runtime-host.js` | `13ak-work-data-cold-operations.js` | backward | `WorkDataColdOperations` |
| `13au-work-data-runtime-host.js` | `13al-work-data-maintenance-http.js` | backward | `WorkDataMaintenanceHttp` |
| `13au-work-data-runtime-host.js` | `13ar-work-data-verifier-entry.js` | backward | `WorkDataVerifierEntry` |
| `13au-work-data-runtime-host.js` | `13at-work-data-restore-uploads.js` | backward | `WorkDataRestoreUploads` |
| `13au-work-data-runtime-host.js` | `13av-work-data-handoff-claim.js` | backward | `WorkDataHandoffClaim` |
| `13au-work-data-runtime-host.js` | `13aw-work-data-root-preference.js` | backward | `WorkDataRootPreference` |
| `13aw-work-data-root-preference.js` | `00-boot.js` | backward | `BootRootPreference` |
| `13ax-desktop-lifetime.js` | `00-boot.js` | backward | `DataBackupHooks`, `DesktopLifetimeHooks`, `DocumentReadingHooks`, `MigrationHooks`, `SemanticRuntimeHooks`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `WorkDataSetupHooks`, `desktopLifetimeBootstrap`, `fs` |
| `13ax-desktop-lifetime.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13ax-desktop-lifetime.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `13ax-desktop-lifetime.js` | `04-permission-runtime.js` | backward | `turnSettlers` |
| `13ax-desktop-lifetime.js` | `06i-steward-core.js` | backward | `StewardHooks` |
| `13ax-desktop-lifetime.js` | `07-autonomy.js` | backward | `activeAgentRuns` |
| `13ax-desktop-lifetime.js` | `13-http-router.js` | backward | `stopAllActiveTurnsSync` |
| `13ax-desktop-lifetime.js` | `13d-core-domain-routes.js` | backward | `agentRunActionCommand` |
| `13ax-desktop-lifetime.js` | `13s-scheduler.js` | backward | `stopScheduler` |
| `13ax-work-data-attachment-upload.js` | `00-boot.js` | backward | `WorkDataAttachmentUploadHooks`, `nowIso`, `path`, `paths` |
| `13ax-work-data-attachment-upload.js` | `01-config.js` | backward | `readConfig` |
| `13ax-work-data-attachment-upload.js` | `01ak-work-data-attachment-runtime.js` | backward | `WorkDataAttachmentRuntime` |
| `13ax-work-data-attachment-upload.js` | `02-session-store.js` | backward | `toolImageSessionTag`, `workDataKeys` |
| `13ax-work-data-attachment-upload.js` | `04-permission-runtime.js` | backward | `sanitizeFsSegmentName` |
| `13b-api-domain-routes.js` | `00-boot.js` | backward | `ASR_MAX_BODY_BYTES`, `CheckpointDiffReviews`, `MediaImageHooks`, `MigrationHooks`, `RuyiHyperLink`, `URL`, `apiFailure`, `apiSessionIdInvalid`, `appendUsageLedger`, `computeProviderCost`, `crypto`, `fsp`, `json`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse` |
| `13b-api-domain-routes.js` | `00b-ruyi-names.js` | backward | `isToolboxServerId` |
| `13b-api-domain-routes.js` | `01-config.js` | backward | `buildUserEnvelope`, `claudeDesktopEntryGap`, `claudeKeepsConnector`, `generateMcpConfig`, `mutateConfig`, `readConfig`, `readJsonBody`, `rewriteClaudeDesktopEntry`, `safeSessionId`, `send`, `syncMcpServersToClaude`, `writeToChild` |
| `13b-api-domain-routes.js` | `02-session-store.js` | backward | `bumpMissionChangeSeq`, `journalRevertLogRecord`, `journalRollback`, `mutateSession`, `rewindSession`, `saveSession` |
| `13b-api-domain-routes.js` | `03a-attachment-text.js` | backward | `attachmentHead`, `attachmentWords` |
| `13b-api-domain-routes.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13b-api-domain-routes.js` | `04-permission-runtime.js` | backward | `MCP_COMPAT_MATRIX`, `ToolboxHooks`, `activeChildren`, `buildMcpConnectorInventory`, `collectBridgedTools`, `getBridgedClient`, `hasPendingQuestionForSession`, `invalidateMcpRuntime`, `logEvent`, `mutateMcpConnector`, `probeMcpConnector`, `redact`, `resolveBridge`, `resolveExternalMcpServers`, `sanitizeFsSegmentName`, `scanMcpSources` |
| `13b-api-domain-routes.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `13b-api-domain-routes.js` | `04h-provider-http.js` | backward | `sendRecording` |
| `13b-api-domain-routes.js` | `04j-voice-learn.js` | backward | `VoiceLearn` |
| `13b-api-domain-routes.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `13b-api-domain-routes.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `asrFixMessages`, `asrFixModeOf`, `asrFixSanity`, `maskExternalMcpServerForDisplay`, `mcpFolderReplacement`, `providerFixCompletion`, `resolveAsrFixProvider`, `resolveAsrProvider`, `resolveAsrStreamProvider`, `sanitizeExternalMcpServer`, `transcribeAudioViaProvider`, `voiceLexiconAsrPromptFor`, `voiceLexiconRead`, `voiceLexiconUpdate` |
| `13b-api-domain-routes.js` | `06-provider-engine.js` | backward | `normalizeStoragePolicy`, `storageSweep` |
| `13b-api-domain-routes.js` | `07-autonomy.js` | backward | `STEER_QUEUE_MAX`, `STEER_TEXT_MAX`, `activeAgentRuns`, `steerQueueFull` |
| `13ba-media-image-contract.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13bb-media-derived-store.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13bb-media-derived-store.js` | `01x-work-data-migration-codecs.js` | backward | `WorkDataMigrationCodecs` |
| `13bd-media-image-service.js` | `13ba-media-image-contract.js` | backward | `MediaImageContract` |
| `13be-media-image-host.js` | `00-boot.js` | backward | `MediaImageHooks`, `URL`, `WorkDataAttachmentUploadHooks`, `WorkDataMaintenanceHooks`, `apiFailure`, `crypto`, `externalRoot`, `fs`, `fsp`, `json`, `path`, `paths` |
| `13be-media-image-host.js` | `01-config.js` | backward | `assertSessionIdForPath`, `atomicWriteJson`, `readConfig`, `readJsonBody`, `send`, `tokenOk` |
| `13be-media-image-host.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13be-media-image-host.js` | `02-session-store.js` | backward | `loadSession`, `sessionSaveIsTombstoned` |
| `13be-media-image-host.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13be-media-image-host.js` | `04-permission-runtime.js` | backward | `sanitizeFsSegmentName` |
| `13be-media-image-host.js` | `04-visual-pipeline.js` | backward | `VisualMediaHooks` |
| `13be-media-image-host.js` | `04h-provider-http.js` | backward | `ProviderMediaHooks` |
| `13be-media-image-host.js` | `04i-provider-wire.js` | backward | `providerWireProtocol` |
| `13be-media-image-host.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider` |
| `13be-media-image-host.js` | `11c-file-visual-io.js` | backward | `FileVisualIo` |
| `13be-media-image-host.js` | `11d-media-inspection.js` | backward | `MediaInspection` |
| `13be-media-image-host.js` | `13ba-media-image-contract.js` | backward | `MediaImageContract` |
| `13be-media-image-host.js` | `13bb-media-derived-store.js` | backward | `MediaDerivedStore` |
| `13be-media-image-host.js` | `13bc-media-image-processor.js` | backward | `MediaImageProcessor` |
| `13be-media-image-host.js` | `13bd-media-image-service.js` | backward | `MediaImageService` |
| `13bl-data-folders.js` | `13bk-data-backup-format.js` | backward | `DataBackupFormat` |
| `13bm-data-backup.js` | `13bk-data-backup-format.js` | backward | `DataBackupFormat` |
| `13bm-data-backup.js` | `13bl-data-folders.js` | backward | `DataFolders` |
| `13bn-data-restore.js` | `13bk-data-backup-format.js` | backward | `DataBackupFormat` |
| `13bn-data-restore.js` | `13bl-data-folders.js` | backward | `DataFolders` |
| `13bo-data-home.js` | `13bk-data-backup-format.js` | backward | `DataBackupFormat` |
| `13bo-data-home.js` | `13bl-data-folders.js` | backward | `DataFolders` |
| `13bp-data-backup-host.js` | `00-boot.js` | backward | `DataBackupHooks`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `adoptDataRoot`, `confirmDataRoot`, `cp`, `crypto`, `dataRoot`, `dataRootAliases`, `dataRootSource`, `defaultDataRoots`, `desktopLifetimeBootstrap`, `externalRoot`, `fs`, `fsp`, `json`, `missedDataRoot`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse` |
| `13bp-data-backup-host.js` | `01-config.js` | backward | `bundledNodeExe`, `readJsonBody`, `send` |
| `13bp-data-backup-host.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13bp-data-backup-host.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13bp-data-backup-host.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `13bp-data-backup-host.js` | `01k-credential-vault.js` | backward | `CredentialVault` |
| `13bp-data-backup-host.js` | `04-permission-runtime.js` | backward | `componentWorkRoot`, `flushWorkbenchLogs`, `logEvent`, `pendingPermissions`, `pendingPlans`, `pendingQuestions` |
| `13bp-data-backup-host.js` | `13aw-work-data-root-preference.js` | backward | `WorkDataRootPreference` |
| `13bp-data-backup-host.js` | `13bk-data-backup-format.js` | backward | `DataBackupFormat` |
| `13bp-data-backup-host.js` | `13bl-data-folders.js` | backward | `DataFolders` |
| `13bp-data-backup-host.js` | `13bm-data-backup.js` | backward | `DataBackup` |
| `13bp-data-backup-host.js` | `13bn-data-restore.js` | backward | `DataRestore` |
| `13bp-data-backup-host.js` | `13bo-data-home.js` | backward | `DataHome` |
| `13bq-hyperlink-page.js` | `00-boot.js` | backward | `RuyiHyperLink`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `fsp`, `json`, `path` |
| `13bq-hyperlink-page.js` | `01-config.js` | backward | `readConfig`, `readJsonBody`, `safeSessionId`, `send` |
| `13bq-hyperlink-page.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13bq-hyperlink-page.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `loadSession` |
| `13bq-hyperlink-page.js` | `03-bridge-guard.js` | backward | `remoteUncDenialResolved` |
| `13bq-hyperlink-page.js` | `07-autonomy.js` | backward | `nativeToolGate` |
| `13br-thread-say.js` | `00-boot.js` | backward | `SessionExecutionHooks`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `json`, `nowIso` |
| `13br-thread-say.js` | `01-config.js` | backward | `keepJsonBody`, `readConfig`, `readJsonBody`, `safeSessionId`, `send` |
| `13br-thread-say.js` | `02-session-store.js` | backward | `ThreadHooks`, `isUntitledSessionTitle`, `loadSession`, `readSessionHeadResilient`, `refuseHeldSession`, `saveTurnFinalSession`, `sessionAutoTitle` |
| `13br-thread-say.js` | `04-permission-runtime.js` | backward | `redact` |
| `13br-thread-say.js` | `06i-steward-core.js` | backward | `StewardHooks`, `stewardSanitizeText` |
| `13br-thread-say.js` | `10-context-governance.js` | backward | `streamChat` |
| `13br-thread-say.js` | `13j-steward-tool-base.js` | backward | `stewardFail`, `stewardRawKind`, `stewardReadSessionHead`, `stewardSpeaksEnglish` |
| `13br-thread-say.js` | `13k-steward-threads.js` | backward | `stewardLaunchTurn`, `stewardLaunchingTurns` |
| `13bs-document-reading.js` | `00-boot.js` | backward | `DocumentReadingHooks`, `WorkDataMaintenanceHooks`, `externalRoot`, `path` |
| `13bs-document-reading.js` | `00c-program-start.js` | backward | `inWorkFolder` |
| `13bs-document-reading.js` | `01-config.js` | backward | `readConfig` |
| `13bs-document-reading.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13bs-document-reading.js` | `02-session-store.js` | backward | `asResultObject`, `readSessionRouteHead` |
| `13bs-document-reading.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute` |
| `13bs-document-reading.js` | `03-bridge-guard.js` | backward | `guardFileToolPath`, `isSensitiveHardlinkStat`, `sensitiveFileIdentities`, `withoutSensitivePaths` |
| `13bs-document-reading.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13bs-document-reading.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13bs-document-reading.js` | `11-native-tools.js` | backward | `searchedDocuments` |
| `13bs-document-reading.js` | `11c-file-visual-io.js` | backward | `FileVisualIo` |
| `13bs-document-reading.js` | `12-tool-dispatch.js` | backward | `guardedWalkRoot` |
| `13bs-thread-follow.js` | `00-boot.js` | backward | `RUYI_EVENTS`, `URL`, `apiFailure`, `apiSessionIdInvalid`, `json`, `nowIso` |
| `13bs-thread-follow.js` | `01-config.js` | backward | `safeSessionId`, `send` |
| `13bs-thread-follow.js` | `02-session-store.js` | backward | `ThreadHooks` |
| `13bs-thread-follow.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13bs-thread-follow.js` | `04-permission-runtime.js` | backward | `activeChildren`, `sessionExecutionSnapshot`, `turnSettlers` |
| `13bs-thread-follow.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID` |
| `13c-overlay-routes.js` | `00-boot.js` | backward | `apiFailure`, `cp`, `crypto`, `dataRoot`, `decodeConsoleText`, `externalRoot`, `fs`, `fsp`, `json`, `path` |
| `13c-overlay-routes.js` | `00c-program-start.js` | backward | `programToStart` |
| `13c-overlay-routes.js` | `01-config.js` | backward | `readJsonBody`, `send`, `tokenOk` |
| `13c-overlay-routes.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13d-core-domain-routes.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `CliBusinessHooks`, `DocumentReadingHooks`, `EventStreamHooks`, `MemorySemanticHooks`, `ProxyModelHooks`, `RUYI_EVENTS`, `SessionFullTextHooks`, `SubWorkspaceHooks`, `ThreadRelayHooks`, `ThreadWorkspace`, `URL`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `crypto`, `dataRootAliases`, `fsp`, `json`, `makeId`, `nowIso`, `os`, `path`, `paths`, `safeDecodeURIComponent`, `safeJsonParse` |
| `13d-core-domain-routes.js` | `01-config.js` | backward | `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenMatches`, `tokenOk` |
| `13d-core-domain-routes.js` | `01c-runtime-flags.js` | backward | `sessionSearchIndexEnabled` |
| `13d-core-domain-routes.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES`, `PERMISSION_MODES_REQUIRING_CONFIRM`, `resolvePermissionMode` |
| `13d-core-domain-routes.js` | `02-session-store.js` | backward | `SESSION_HEAD_READ_RETRIES`, `SESSION_HEAD_TRANSIENT`, `ThreadBatchProposals`, `buildMissionAcceptanceProjection`, `bulkDeleteUnpinnedSessions`, `bumpMissionChangeSeq`, `compactInterventionJournal`, `createMissionContainer`, `deleteSession`, `detectDanglingTurn`, `foldTurnSummaries`, `journalReadIndex`, `listMissionContainers`, `listSessions`, `loadSession`, `missionAttachThread`, `missionContainerAcceptanceStamp`, `missionControlCommand`, `missionControlView`, `missionDetachThread`, `missionMergeInto`, `missionSplitThreads`, `openThread`, `patchMissionContainer`, `readInterventions`, `readMissionChangesWithMeta`, `readMissionContainer`, `readMissionSessionHead`, `readSessionHeadResilient`, `readSessionHeadText`, `sessionBodyPaths`, `sessionBriefOf`, `sessionDisplayTitle`, `sessionHeadIsWorkDataError`, `sessionKind`, `sessionMessagesDelta`, `sessionMessagesStamp`, `sessionMeta`, `sessionMissionId`, `sessionOmittedProviderHistory`, `sessionProviderHistoryLength`, `sessionSaveIsTombstoned`, `sessionTextPrefix`, `transitionInterventionState`, `updateSessionMeta`, `withSessionMutateLock` |
| `13d-core-domain-routes.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf`, `sessionDesktopToolsOverrides`, `sessionPermissionModeOverrides`, `threadConsentMark` |
| `13d-core-domain-routes.js` | `03-bridge-guard.js` | backward | `normalizeCwd`, `pathWithinRoot`, `resolveContainmentPath` |
| `13d-core-domain-routes.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13d-core-domain-routes.js` | `04-permission-runtime.js` | backward | `activeChildren`, `extendUserQuestion`, `logEvent`, `normalizeQuestionAnswer`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `questionNeedsCard`, `redact`, `sessionExecutionObservation`, `sessionExecutionSnapshot`, `turnSettlers` |
| `13d-core-domain-routes.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `aggregateMissionState`, `deriveStewardThreadState`, `stewardRuyiOwnedPath`, `stewardSanitizeText`, `stewardThreadDisplayLabel`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardThreadStateRank`, `stewardThreadTurnQueued`, `waitReasonFor` |
| `13d-core-domain-routes.js` | `07-autonomy.js` | backward | `STEER_TEXT_MAX`, `activeAgentRuns`, `agentRunFile`, `applyAgentWorktree`, `cleanupAgentWorktree`, `getAgentRoleLibrary`, `permissionDisplayTarget`, `permissionExemptCategories`, `readAgentRunSnapshot`, `steerQueueFull` |
| `13d-core-domain-routes.js` | `08-agent-runs.js` | backward | `agentRunDigestCache`, `agentRunDigestRow`, `agentRunDigestWriteSeq`, `agentRunEventsFile`, `agentRunHealth`, `appendAgentRunEvent`, `bumpRunIntervention`, `computeWaveSeq`, `listAgentRunDigests`, `listAgentRuns`, `materializePoolItem`, `missionLatestRun`, `nodeDeliveryEligibility`, `readAgentRunEvents`, `saveAgentRun`, `stewardThreadLastRunIncomplete` |
| `13d-core-domain-routes.js` | `09-workflow.js` | backward | `launchPersistedAgentRun`, `retryFailedAgentNode` |
| `13d-core-domain-routes.js` | `09b-replan-ledger.js` | backward | `applyReplanPatch` |
| `13d-core-domain-routes.js` | `13e-pretender-index.js` | forward | `emptyMissionUsage`, `getPretenderProjectionIndex`, `overlayMissionCard`, `paginatePretenderProjection`, `pretenderEtag`, `pretenderHash`, `pretenderIndexMeta`, `pretenderIndexRuntime`, `pretenderLiveOverlayRevision`, `pretenderNotModified` |
| `13e-pretender-index.js` | `00-boot.js` | backward | `EventStreamHooks`, `URL`, `WorkDataMaintenanceHooks`, `apiFailure`, `crypto`, `forEachUsageRow`, `fs`, `fsp`, `nowIso`, `path`, `paths`, `safeJsonParse`, `usageLedgerChangesSince` |
| `13e-pretender-index.js` | `01-config.js` | backward | `THREAD_INDEX_RECENT_DEFAULT`, `THREAD_INDEX_RECENT_MAX`, `THREAD_INDEX_RECENT_MIN`, `atomicWriteJson`, `readConfig`, `safeSessionId`, `sessionPath`, `sessionsDirOwnWriteSeq` |
| `13e-pretender-index.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13e-pretender-index.js` | `02-session-store.js` | backward | `compactInterventionJournal`, `interventionFilePath`, `interventionJournalWorthCompacting`, `readInterventionsWithMeta`, `readSessionHeadText`, `sessionKind`, `sessionMissionId` |
| `13e-pretender-index.js` | `04-permission-runtime.js` | backward | `activeChildren`, `sessionExecutionSnapshot` |
| `13e-pretender-index.js` | `06i-steward-core.js` | backward | `stewardAsksYouForThread`, `stewardThreadTurnQueued`, `stewardWatchedThread`, `threadOriginOf`, `threadVisible` |
| `13e-pretender-index.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `agentRunDir`, `agentRunSnapshotStamp`, `readAgentRunSnapshot` |
| `13e-pretender-index.js` | `08-agent-runs.js` | backward | `agentRunHealth`, `listAgentRuns` |
| `13e-pretender-index.js` | `13d-core-domain-routes.js` | backward | `buildMissionCard`, `missionRunDigest` |
| `13f-native-tool-schemas.js` | `07-autonomy.js` | backward | `adaptiveMetaToolSchemas` |
| `13g-steward.js` | `00-boot.js` | backward | `SessionFullTextHooks`, `URL`, `apiFailure`, `json`, `nowIso` |
| `13g-steward.js` | `01-config.js` | backward | `configCanonicalJson`, `readConfig`, `readJsonBody`, `send`, `tokenOk` |
| `13g-steward.js` | `02-session-store.js` | backward | `loadSession` |
| `13g-steward.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13g-steward.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13g-steward.js` | `06d-memory-domain.js` | backward | `memoryIsExpired`, `memoryProposalLooksSensitive` |
| `13g-steward.js` | `06i-steward-core.js` | backward | `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardSanitizeText` |
| `13g-steward.js` | `07-autonomy.js` | backward | `nativeToolSchema` |
| `13g-steward.js` | `12-tool-dispatch.js` | backward | `jsonSchemaValueProblems` |
| `13g-steward.js` | `13d-core-domain-routes.js` | backward | `SESSION_SEARCH_MIN_QUERY` |
| `13g-steward.js` | `13i-steward-inbox.js` | backward | `startStewardInbox`, `stewardInboxRead`, `stewardInboxState`, `stopStewardInbox` |
| `13g-steward.js` | `13j-steward-tool-base.js` | backward | `STEWARD_MEMORY_NEW_WINDOW_MS`, `STEWARD_SEARCH_LIMIT_DEFAULT`, `STEWARD_SEARCH_LIMIT_MAX`, `stewardAppendDecision`, `stewardClampInt`, `stewardDecisionsRead`, `stewardFail`, `stewardMarkTurnReadThreads`, `stewardMemoryScopeLabel`, `stewardMutateMemory`, `stewardPanelGate`, `stewardPreflightDecision`, `stewardQuickClosed`, `stewardReadMemoryStore`, `stewardReadSessionHead`, `stewardTurnTaintedBy` |
| `13g-steward.js` | `13k-steward-threads.js` | backward | `prepareModelThreadBatch`, `stewardEnrichInboxRows`, `stewardImplQuickAsk`, `stewardImplThreadBatchProposal`, `stewardImplThreadContinue`, `stewardImplThreadNew`, `stewardImplThreadNote`, `stewardImplThreadPermission`, `stewardImplThreadRead`, `stewardImplThreadRename`, `stewardImplThreadStatus`, `stewardImplThreadWorkspace`, `stewardImplThreadsRelated`, `stewardImplThreadsSearch`, `stewardQuickClose`, `stewardUserDirected`, `threadRelatedThreads`, `threadRelationsIndex` |
| `13g-steward.js` | `13l-steward-ops.js` | backward | `stewardImplAuditTail`, `stewardImplConfigGet`, `stewardImplConfigSet`, `stewardImplDecide`, `stewardImplFileRead`, `stewardImplHealth`, `stewardImplInboxRead`, `stewardImplMemorySearch`, `stewardImplMemoryVeto`, `stewardImplMemoryWrite`, `stewardImplMissions`, `stewardImplNotify`, `stewardImplPlaybookDraft`, `stewardImplPlaybooks`, `stewardImplProviders`, `stewardImplRunAction`, `stewardImplRunsStatus`, `stewardImplSelfStatus`, `stewardImplSkillToggle`, `stewardImplSkills`, `stewardImplThreadArtifactRead`, `stewardImplUsage`, `stewardImplWebFetch`, `stewardImplWebSearch` |
| `13h-steward-runner.js` | `00-boot.js` | backward | `SessionExecutionHooks`, `apiFailure`, `json`, `nowIso` |
| `13h-steward-runner.js` | `01-config.js` | backward | `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenOk` |
| `13h-steward-runner.js` | `02d-session-overrides.js` | backward | `endThreadConsent` |
| `13h-steward-runner.js` | `03a-attachment-text.js` | backward | `attachmentWords` |
| `13h-steward-runner.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13h-steward-runner.js` | `04-permission-runtime.js` | backward | `requestSessionExecutionStop` |
| `13h-steward-runner.js` | `06f-autonomy-grants.js` | backward | `revokeAllGrants` |
| `13h-steward-runner.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardSanitizeText`, `waitReasonFor` |
| `13h-steward-runner.js` | `13g-steward.js` | backward | `stewardToolHandler` |
| `13h-steward-runner.js` | `13j-steward-tool-base.js` | backward | `stewardAppendDecision`, `stewardBasisOf`, `stewardFail`, `stewardPreflightDecision`, `stewardRawKind`, `stewardReadSessionHead`, `stewardThreadPermissionMode` |
| `13h-steward-runner.js` | `13m-steward-runner-base.js` | backward | `STEWARD_TURN_DAY_MS`, `STEWARD_TURN_WINDOW_MS`, `stewardResumeRunner`, `stewardRunnerRuntime`, `stewardStopRunner` |
| `13h-steward-runner.js` | `13n-steward-arbiter.js` | backward | `stewardAcquireTurnSlot`, `stewardArbiterPrioritize`, `stewardArbiterRefresh`, `stewardArbiterState`, `stewardArbiterWait`, `stewardCancelQueuedTurn` |
| `13h-steward-runner.js` | `13o-steward-runner-prompt.js` | backward | `buildStewardSystemPrompt`, `stewardContextBudget`, `stewardVisitNotesPrompt` |
| `13h-steward-runner.js` | `13p-steward-runner-actions.js` | backward | `stewardDayCost`, `stewardRecoveryEvents`, `stewardTurnsInWindow` |
| `13h-steward-runner.js` | `13q-steward-runner-turn.js` | backward | `runStewardTurn`, `stewardApplyThreadTier`, `stewardOnInboxBatch`, `stewardRelayChannelFor`, `stewardRelayDeliver`, `stewardResetConversation`, `stewardRunAct`, `stewardVisit` |
| `13i-steward-inbox.js` | `00-boot.js` | backward | `EventStreamHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `crypto`, `fsp`, `nowIso`, `path`, `paths`, `safeJsonParse`, `text` |
| `13i-steward-inbox.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig`, `safeSessionId` |
| `13i-steward-inbox.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13i-steward-inbox.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13i-steward-inbox.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `13i-steward-inbox.js` | `02-session-store.js` | backward | `readMissionChangesWithMeta`, `readSessionHeadResilient`, `repairMissionChangeTornTail`, `sessionMissionId`, `sessionTextPrefix` |
| `13i-steward-inbox.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride`, `stewardWatchOf` |
| `13i-steward-inbox.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnOutcomePending`, `turnSettlers` |
| `13i-steward-inbox.js` | `06i-steward-core.js` | backward | `STEWARD_EVENT_KINDS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardCoveringLastTurn`, `stewardSanitizeText`, `stewardWatchedThread`, `threadOriginOf` |
| `13i-steward-inbox.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `13i-steward-inbox.js` | `07-autonomy.js` | backward | `activeAgentRuns` |
| `13i-steward-inbox.js` | `08-agent-runs.js` | backward | `listAgentRuns`, `readAgentRunEvents` |
| `13i-steward-inbox.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13j-steward-tool-base.js` | `00-boot.js` | backward | `WorkDataRootHooks`, `apiFailure`, `decodeTextFileBytes`, `fs`, `fsp`, `nowIso`, `path`, `paths`, `safeJsonParse`, `text` |
| `13j-steward-tool-base.js` | `01-config.js` | backward | `atomicWriteJson`, `keepDamagedCopy`, `normalizeWorkspacePathString`, `readConfig`, `readFileTail`, `readForUpdate`, `safeSessionId`, `tokenOk` |
| `13j-steward-tool-base.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13j-steward-tool-base.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13j-steward-tool-base.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `13j-steward-tool-base.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `detectDanglingTurn`, `listSessions`, `loadSession`, `mutateSession`, `readSessionHeadResilient`, `repairMissionChangeTornTail`, `sessionDisplayTitle`, `sessionMetaIsSteward` |
| `13j-steward-tool-base.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride` |
| `13j-steward-tool-base.js` | `03-bridge-guard.js` | backward | `pathWithinRoot` |
| `13j-steward-tool-base.js` | `03a-attachment-text.js` | backward | `attachmentWords` |
| `13j-steward-tool-base.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `redact`, `sanitizeFsSegmentName` |
| `13j-steward-tool-base.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `13j-steward-tool-base.js` | `06d-memory-domain.js` | backward | `cleanMemoryDate`, `projectKeyForCwd` |
| `13j-steward-tool-base.js` | `06i-steward-core.js` | backward | `STEWARD_CONFIG_SECRET_PATTERN`, `STEWARD_EXEMPT_DELEGATION_WINDOW_MS`, `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_NOTIFY_WINDOW_MS`, `StewardHooks`, `stewardClipSay`, `stewardForeignProjection`, `stewardMemoryTerms`, `stewardSamePath`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardTurnTaint` |
| `13j-steward-tool-base.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `13j-steward-tool-base.js` | `08-agent-runs.js` | backward | `findChatProvider`, `providerName` |
| `13j-steward-tool-base.js` | `10-context-governance.js` | backward | `providerTurnQuotaKey` |
| `13j-steward-tool-base.js` | `13i-steward-inbox.js` | backward | `stewardDir`, `stewardPresenceRows` |
| `13k-steward-threads.js` | `00-boot.js` | backward | `SessionFullTextHooks`, `WorkDataMaintenanceHooks`, `dataRoot`, `dataRootAliases`, `fsp`, `localTurnTimeParts`, `nowIso`, `path` |
| `13k-steward-threads.js` | `01-config.js` | backward | `ensureDesktopMcpWarm`, `mutateConfig`, `normalizeWorkspacePathString`, `readConfig`, `safeSessionId` |
| `13k-steward-threads.js` | `01c-runtime-flags.js` | backward | `sessionSearchIndexEnabled` |
| `13k-steward-threads.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES` |
| `13k-steward-threads.js` | `02-session-store.js` | backward | `SESSION_AUTO_SUMMARY_CHARS`, `SESSION_AUTO_TITLE_CHARS`, `SESSION_BRIEF_TITLE_CHARS`, `SESSION_LOAD_OMIT_PROVIDER`, `SESSION_RECENT_REQUEST_CHARS`, `ThreadBatchProposals`, `isUntitledSessionTitle`, `listSessions`, `loadSession`, `missionIndexAdd`, `openThread`, `readInterventions`, `readMissionContainer`, `sessionDisplayTitle`, `sessionMeta`, `sessionMetaIsSteward`, `sessionMissionId`, `sessionTextPrefix`, `updateSessionMeta`, `withMissionContainerLock`, `writeMissionContainer` |
| `13k-steward-threads.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf`, `sessionPermissionModeOf`, `stewardWatchOf` |
| `13k-steward-threads.js` | `03-bridge-guard.js` | backward | `pathWithinRoot`, `realpathForContainment` |
| `13k-steward-threads.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13k-steward-threads.js` | `04-permission-runtime.js` | backward | `PermissionWaitHooks`, `activeChildren`, `logEvent`, `redact`, `resolveExternalMcpServers`, `sessionExecutionSnapshot` |
| `13k-steward-threads.js` | `06-provider-engine.js` | backward | `listPlaybooksWithAvailability`, `loadAllPlaybooks`, `normalizePlaybook` |
| `13k-steward-threads.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `13k-steward-threads.js` | `06d-memory-domain.js` | backward | `memoryIsExpired` |
| `13k-steward-threads.js` | `06i-steward-core.js` | backward | `STEWARD_ANSWER_BASIS`, `STEWARD_BRIEF_LIMITS`, `STEWARD_DELIVERABLE_CHARS`, `STEWARD_EXEMPT_INPUT_CHARS`, `STEWARD_QUICK_ANSWER_CHARS`, `STEWARD_QUICK_KIND`, `STEWARD_QUICK_QUESTION_CHARS`, `STEWARD_SESSION_ID`, `STEWARD_WORKSPACE_TABLE_MAX`, `StewardHooks`, `buildStewardBrief`, `deriveStewardThreadState`, `stewardAsksYouForThread`, `stewardAssemblePlaybookPrompt`, `stewardClipSay`, `stewardExemptExcerpt`, `stewardExemptHits`, `stewardExemptInputText`, `stewardExemptScanInput`, `stewardForeignProjection`, `stewardMayAct`, `stewardMayTightenTo`, `stewardOpenAiFallback`, `stewardPendingOneLine`, `stewardPermissionLabel`, `stewardPlaybookMissingInputs`, `stewardRuyiOwnedPath`, `stewardSamePath`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardStoppedRefusal`, `stewardStoppedTarget`, `stewardThreadAwaitingReview`, `stewardThreadDisplayLabel`, `stewardThreadEngineRoute`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardWatchedThread`, `stewardWorkspaceLabels`, `stewardWorkspaceRootFor`, `turnResultStopped`, `waitReasonFor` |
| `13k-steward-threads.js` | `07-autonomy.js` | backward | `DESKTOP_MCP_SERVER_ID` |
| `13k-steward-threads.js` | `08-agent-runs.js` | backward | `stewardThreadLastRunIncomplete` |
| `13k-steward-threads.js` | `10-context-governance.js` | backward | `runSessionTurn` |
| `13k-steward-threads.js` | `12-tool-dispatch.js` | backward | `loadSkillRegistry`, `toolBudgetFor` |
| `13k-steward-threads.js` | `13-http-router.js` | backward | `sessionSkillRecords` |
| `13k-steward-threads.js` | `13aa-steward-delivery.js` | backward | `stewardDeliveryFiles` |
| `13k-steward-threads.js` | `13b-api-domain-routes.js` | backward | `steerSessionCore` |
| `13k-steward-threads.js` | `13d-core-domain-routes.js` | backward | `SESSION_SEARCH_MIN_QUERY`, `buildMissionAggregateRows`, `missionPendingCounts`, `searchSessionsByContent`, `sessionSearchScope` |
| `13k-steward-threads.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex`, `overlayMissionCard` |
| `13k-steward-threads.js` | `13i-steward-inbox.js` | backward | `stewardManagesPermissions`, `stewardThreadHandedOver` |
| `13k-steward-threads.js` | `13j-steward-tool-base.js` | backward | `STEWARD_NOTE_PREFIX`, `STEWARD_NOTE_TEXT_MAX`, `STEWARD_PENDING_SUMMARY_MAX`, `STEWARD_QUICK_ASKS_PER_TURN`, `STEWARD_READ_CHARS_DEFAULT`, `STEWARD_READ_CHARS_MAX`, `STEWARD_READ_CHARS_MIN`, `STEWARD_READ_CLIP_MARK`, `STEWARD_READ_ROW_OVERHEAD`, `STEWARD_READ_TAIL_DEFAULT`, `STEWARD_READ_TAIL_MAX`, `STEWARD_SEARCH_LIMIT_DEFAULT`, `STEWARD_SEARCH_LIMIT_MAX`, `STEWARD_TITLE_MAX`, `hyperlinkWorksStayedIn`, `stewardAngleNote`, `stewardAnswerAsOwn`, `stewardAppendDecision`, `stewardAttachmentNames`, `stewardBasisOf`, `stewardCanonWorkspacePath`, `stewardCarryTaint`, `stewardClampInt`, `stewardContinueAttachments`, `stewardCurrentUserMessage`, `stewardDeriveWorkspaceDir`, `stewardDiscardDerivedWorkspaceDir`, `stewardDisplayKind`, `stewardEngineOf`, `stewardFail`, `stewardFoldWorkspacePath`, `stewardFolderClaims`, `stewardLastAssistantText`, `stewardLaunchReceipt`, `stewardOtherThreadTitles`, `stewardPendingQuestionIds`, `stewardPickedRoute`, `stewardQuickClosed`, `stewardQuickThread`, `stewardRawKind`, `stewardReadBucket`, `stewardReadMemoryStore`, `stewardReadSessionHead`, `stewardRepeatedMessage`, `stewardSaidByUser`, `stewardSearchRowForModel`, `stewardSearchTimedOut`, `stewardSeatedByUser`, `stewardSelectedUploads`, `stewardSpeaksEnglish`, `stewardTaintThread`, `stewardTaintUndeliverable`, `stewardThreadPermissionMode`, `stewardToolCallLine`, `stewardToolCallText`, `stewardToolCallVerdict`, `stewardTurnAssistantText`, `stewardTurnKeyOf`, `stewardTurnQuotaTake`, `stewardTurnTaintedBy`, `stewardTurnsHolding`, `stewardUserAskedWatch`, `stewardUserNamed`, `stewardUserViewingAsk`, `stewardWorkspaceSlug` |
| `13l-steward-ops.js` | `00-boot.js` | backward | `RUYI_EVENTS`, `forEachUsageRow`, `fsp`, `makeId`, `nowIso`, `path`, `text`, `usageDayKey`, `usageDayKeyMemo` |
| `13l-steward-ops.js` | `01-config.js` | backward | `ConfigPatchHooks`, `configValueEquals`, `normalizeConfig`, `readConfig`, `safeSessionId` |
| `13l-steward-ops.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES_REQUIRING_CONFIRM` |
| `13l-steward-ops.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13l-steward-ops.js` | `02-session-store.js` | backward | `SESSION_AUTO_TITLE_CHARS`, `SESSION_LOAD_OMIT_PROVIDER`, `loadSession`, `readInterventions`, `sessionTextPrefix` |
| `13l-steward-ops.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf`, `stewardWatchOf` |
| `13l-steward-ops.js` | `02f-turn-effect-kinds.js` | backward | `unwrapToolInvokeCall` |
| `13l-steward-ops.js` | `03-bridge-guard.js` | backward | `pathWithinRoot`, `realpathForContainment`, `remoteUncDenialResolved` |
| `13l-steward-ops.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13l-steward-ops.js` | `04-permission-runtime.js` | backward | `buildMcpConnectorInventory`, `cachedMcpTools`, `pendingPermissions`, `redact`, `resolveExternalMcpServers` |
| `13l-steward-ops.js` | `05-claude-engine.js` | backward | `KEY_MASK_PREFIX`, `maskProviders`, `maskedSecretConflictMessage`, `maskedSecretConflicts`, `unmaskSecrets` |
| `13l-steward-ops.js` | `06-provider-engine.js` | backward | `collectAudit`, `draftPlaybookFromSession`, `listPlaybooksWithAvailability`, `peekCapabilities`, `playbookReuseSources`, `toolRequirementsMet` |
| `13l-steward-ops.js` | `06d-memory-domain.js` | backward | `cleanMemoryDate`, `memoryIsExpired`, `memoryProposalLooksSensitive` |
| `13l-steward-ops.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `13l-steward-ops.js` | `06i-steward-core.js` | backward | `STEWARD_CATALOG_DESC_CHARS`, `STEWARD_CATALOG_ROWS`, `STEWARD_CONFIG_PRESS_ONLY`, `STEWARD_EXEMPT_CATEGORY_LABELS`, `STEWARD_EXEMPT_TAINT_CATEGORIES`, `STEWARD_EYES_CHARS`, `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_NOTIFY_KINDS`, `STEWARD_NOTIFY_TEXT_CHARS`, `STEWARD_SESSION_ID`, `StewardHooks`, `isStewardToolName`, `stewardAutoAskIndirect`, `stewardAutoAskScanIncomplete`, `stewardAutoAskSensitiveKind`, `stewardConfigHelpFor`, `stewardConfigTierFor`, `stewardExemptDelegationVerdict`, `stewardExemptHits`, `stewardExemptReason`, `stewardExemptRiskNote`, `stewardExemptScanInput`, `stewardForeignProjection`, `stewardMayAct`, `stewardMemoryTerms`, `stewardPaidSubmissionReason`, `stewardPermissionLabel`, `stewardPermissionRank`, `stewardSamePath`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardStateLabel`, `stewardStoppedRefusal`, `stewardStoppedTarget`, `stewardTermJaccard`, `stewardThreadArtifactFiles`, `stewardWatchedThread`, `stewardWorkspaceRootFor`, `threadOriginOf` |
| `13l-steward-ops.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `bridgedToolDisabledByPolicy`, `buildOpenAiTools`, `buildToolCatalog`, `httpRequestInternalTargetReason`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolTier`, `readAgentRunSnapshot`, `searchToolCatalog`, `webPayloadReason` |
| `13l-steward-ops.js` | `08-agent-runs.js` | backward | `agentRunPermissionMode`, `classifyRunResumeTier`, `listAgentRuns` |
| `13l-steward-ops.js` | `11-native-tools.js` | backward | `privacySourceMark`, `privacySourceViews`, `webFetch`, `webSearch` |
| `13l-steward-ops.js` | `12-tool-dispatch.js` | backward | `TOOL_HANDLERS`, `buildWorkbenchSelfStatus`, `computeHealth`, `effectiveSkillSelection`, `loadSkillRegistry`, `toolBudgetFor` |
| `13l-steward-ops.js` | `13-http-router.js` | backward | `setSessionSkillsCore` |
| `13l-steward-ops.js` | `13d-core-domain-routes.js` | backward | `agentRunActionCommand`, `buildMissionAggregateRows`, `decideIntervention`, `missionRunDigest`, `normalizeContractQuestionDecision` |
| `13l-steward-ops.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13l-steward-ops.js` | `13f-native-tool-schemas.js` | backward | `MCP_TOOLS` |
| `13l-steward-ops.js` | `13i-steward-inbox.js` | backward | `stewardInboxPendingState`, `stewardInboxRead`, `stewardInboxState`, `stewardThreadHandedOver` |
| `13l-steward-ops.js` | `13j-steward-tool-base.js` | backward | `STEWARD_AUDIT_LIMIT_DEFAULT`, `STEWARD_AUDIT_LIMIT_MAX`, `STEWARD_MEMORY_MERGED_FROM_MAX`, `STEWARD_MISSIONS_LIMIT_DEFAULT`, `STEWARD_MISSIONS_LIMIT_MAX`, `STEWARD_PLAYBOOK_DRAFTS_PER_TURN`, `STEWARD_RUNS_MAX`, `stewardAnswerAsOwn`, `stewardAppendDecision`, `stewardBasisOf`, `stewardCarryTaint`, `stewardClampInt`, `stewardEngineOf`, `stewardExemptDelegatedLog`, `stewardExemptDelegationRecord`, `stewardExemptDelegationsInWindow`, `stewardExemptLiveTurn`, `stewardFail`, `stewardFillQuestionIds`, `stewardLiveTurnPermissionMode`, `stewardMarkTurnTainted`, `stewardMemoryScopeMatches`, `stewardMemoryScopeOf`, `stewardMutateMemory`, `stewardNormalizeMemoryScope`, `stewardNotifiesInWindow`, `stewardNotifyRecord`, `stewardRawKind`, `stewardReadBucket`, `stewardReadMemoryStore`, `stewardReadSessionHead`, `stewardSeatedByUser`, `stewardSpeaksEnglish`, `stewardTaintKeyOf`, `stewardTaintThread`, `stewardTaintUndeliverable`, `stewardThreadPermissionMode`, `stewardToolCallLine`, `stewardToolCallVerdict`, `stewardTurnKeyOf`, `stewardTurnQuotaRefund`, `stewardTurnQuotaTake`, `stewardTurnTaintedBy`, `stewardUserViewingAsk` |
| `13l-steward-ops.js` | `13k-steward-threads.js` | backward | `stewardAnswerGate`, `stewardExemptPendingSummary`, `stewardKnownWorkspaces`, `stewardMissionExists`, `stewardNotHandedOver`, `stewardProducedFiles`, `stewardResolveThreadCwd`, `stewardSkillWorkspace`, `stewardUserDirected`, `stewardViewedAskFail`, `stewardWorkspaceNameOf` |
| `13l1-steward-resource-scope.js` | `04-permission-runtime.js` | backward | `buildMcpConnectorInventory`, `cachedMcpToolNames`, `resolveExternalMcpServers` |
| `13l1-steward-resource-scope.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `13l1-steward-resource-scope.js` | `06i-steward-core.js` | backward | `StewardHooks` |
| `13l1-steward-resource-scope.js` | `12-tool-dispatch.js` | backward | `loadSkillRegistry` |
| `13l1-steward-resource-scope.js` | `13j-steward-tool-base.js` | backward | `stewardFail` |
| `13l1-steward-resource-scope.js` | `13k-steward-threads.js` | backward | `stewardSkillWorkspace` |
| `13l1-steward-resource-scope.js` | `13l-steward-ops.js` | backward | `stewardRankResources` |
| `13m-steward-runner-base.js` | `00-boot.js` | backward | `SESSION_SCHEMA`, `fsp`, `nowIso`, `paths` |
| `13m-steward-runner-base.js` | `01-config.js` | backward | `keepDamagedCopy` |
| `13m-steward-runner-base.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES`, `normalizeAgentCliType` |
| `13m-steward-runner-base.js` | `02-session-store.js` | backward | `loadSession`, `refuseHeldSession`, `saveSession`, `sessionBodyPaths` |
| `13m-steward-runner-base.js` | `02e-session-engine-route.js` | backward | `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig` |
| `13m-steward-runner-base.js` | `04-permission-runtime.js` | backward | `logEvent`, `stopSession` |
| `13m-steward-runner-base.js` | `06-provider-engine.js` | backward | `ERROR_CLASSES` |
| `13m-steward-runner-base.js` | `06i-steward-core.js` | backward | `STEWARD_PERMISSION_MODE`, `STEWARD_SESSION_ID`, `STEWARD_SESSION_TITLE`, `stewardSanitizeText` |
| `13n-steward-arbiter.js` | `00-boot.js` | backward | `OVERLAY_ID`, `RUYI_EVENTS`, `crypto`, `fs`, `path`, `usageTodayCost` |
| `13n-steward-arbiter.js` | `01-config.js` | backward | `readConfig`, `safeSessionId` |
| `13n-steward-arbiter.js` | `02-session-store.js` | backward | `readInterventions`, `recordMissionBudgetTrippedChange` |
| `13n-steward-arbiter.js` | `04-permission-runtime.js` | backward | `assertSessionExecutionOwner`, `logEvent`, `turnSettlers` |
| `13n-steward-arbiter.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `stewardSanitizeText`, `waitReasonFor` |
| `13n-steward-arbiter.js` | `13m-steward-runner-base.js` | backward | `STEWARD_TURN_DAY_MS`, `STEWARD_TURN_WINDOW_MS` |
| `13o-steward-runner-prompt.js` | `00-boot.js` | backward | `fsp`, `path` |
| `13o-steward-runner-prompt.js` | `01-config.js` | backward | `safeSessionId` |
| `13o-steward-runner-prompt.js` | `02-session-store.js` | backward | `SESSION_AUTO_SUMMARY_CHARS`, `SESSION_AUTO_TITLE_CHARS`, `listSessions`, `readMissionContainer`, `sessionDisplayTitle`, `sessionMeta`, `sessionMetaIsSteward`, `sessionMissionId`, `sessionTextPrefix` |
| `13o-steward-runner-prompt.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride` |
| `13o-steward-runner-prompt.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13o-steward-runner-prompt.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `redact`, `sessionExecutionSnapshot` |
| `13o-steward-runner-prompt.js` | `06-provider-engine.js` | backward | `buildModelIdentityPrompt` |
| `13o-steward-runner-prompt.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `13o-steward-runner-prompt.js` | `06d-memory-domain.js` | backward | `memoryIsExpired` |
| `13o-steward-runner-prompt.js` | `06i-steward-core.js` | backward | `STEWARD_DIGEST_LIMITS`, `STEWARD_KNOWN_WORKSPACE_LIMITS`, `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_SESSION_ID`, `STEWARD_WORKSPACE_TABLE_MAX`, `StewardHooks`, `buildStewardDigestLine`, `isStewardToolName`, `stewardActConfirmSpec`, `stewardForeignProjection`, `stewardPermissionLabel`, `stewardSanitizeText`, `stewardThreadAwaitingReview`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardTrimSayAtSentence`, `stewardWatchedThread`, `waitReasonFor` |
| `13o-steward-runner-prompt.js` | `06j-scheduler-core.js` | backward | `normalizeSchedulerTask` |
| `13o-steward-runner-prompt.js` | `07-autonomy.js` | backward | `nativeToolSchema` |
| `13o-steward-runner-prompt.js` | `08-agent-runs.js` | backward | `parseStructuredAgentOutput`, `stewardThreadLastRunIncomplete` |
| `13o-steward-runner-prompt.js` | `12-tool-dispatch.js` | backward | `jsonSchemaObjectProblems` |
| `13o-steward-runner-prompt.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex`, `overlayMissionCard` |
| `13o-steward-runner-prompt.js` | `13j-steward-tool-base.js` | backward | `stewardCanonWorkspacePath`, `stewardFoldWorkspacePath`, `stewardMemoryScopeLabel`, `stewardQuickThread`, `stewardRawKind`, `stewardReadSessionHead`, `stewardSeatedByUser`, `stewardThreadPermissionMode` |
| `13o-steward-runner-prompt.js` | `13k-steward-threads.js` | backward | `stewardKnownWorkspaces`, `stewardThreadDisplayTitle` |
| `13o-steward-runner-prompt.js` | `13m-steward-runner-base.js` | backward | `STEWARD_ACTION_HOOKS`, `STEWARD_ACTS_MAX`, `STEWARD_ACT_CONFIRM_LABEL_MAX`, `STEWARD_ACT_CONFIRM_VALUE_CHARS`, `STEWARD_ACT_LABEL_MAX`, `STEWARD_DECIDE_LABELS`, `STEWARD_MEMORY_BLOCK_CHARS`, `STEWARD_MEMORY_VETOED_BLOCK_CHARS`, `STEWARD_MEMORY_VETOED_MAX`, `STEWARD_RUN_ACTION_LABELS`, `STEWARD_SAY_CEILING`, `STEWARD_TOOL_LABELS`, `STEWARD_WHY_MAX`, `stewardRunnerRuntime` |
| `13o-steward-runner-prompt.js` | `13n-steward-arbiter.js` | backward | `stewardArbiterWait` |
| `13p-steward-runner-actions.js` | `00-boot.js` | backward | `EventStreamHooks`, `crypto`, `nowIso`, `usageTodayCost` |
| `13p-steward-runner-actions.js` | `01-config.js` | backward | `configValueEquals`, `safeSessionId` |
| `13p-steward-runner-actions.js` | `02-session-store.js` | backward | `SESSION_AUTO_TITLE_CHARS`, `SESSION_LOAD_OMIT_PROVIDER`, `detectDanglingTurn`, `loadSession`, `mutateSession`, `readInterventions`, `sessionDisplayTitle`, `sessionTextPrefix`, `sessionTodosSignature` |
| `13p-steward-runner-actions.js` | `02d-session-overrides.js` | backward | `stewardWatchOf` |
| `13p-steward-runner-actions.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13p-steward-runner-actions.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnOutcomePending`, `turnSettlers` |
| `13p-steward-runner-actions.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `13p-steward-runner-actions.js` | `06i-steward-core.js` | backward | `STEWARD_EXEMPT_CATEGORY_LABELS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardActConfirmSpec`, `stewardAsksYouForThread`, `stewardForeignProjection`, `stewardHumanizeIds`, `stewardMayAct`, `stewardPermissionLabel`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardStoppedRefusal`, `stewardStoppedTarget`, `stewardWatchedThread` |
| `13p-steward-runner-actions.js` | `06j-scheduler-core.js` | backward | `schedulerMayHaveExecuted` |
| `13p-steward-runner-actions.js` | `13g-steward.js` | backward | `stewardTaintGateApplies` |
| `13p-steward-runner-actions.js` | `13i-steward-inbox.js` | backward | `stewardThreadBackgroundBusy` |
| `13p-steward-runner-actions.js` | `13j-steward-tool-base.js` | backward | `stewardAppendDecision`, `stewardFail`, `stewardLastAssistantText`, `stewardQuickThread`, `stewardReadSessionHead`, `stewardThreadPermissionMode`, `stewardTurnTaintedBy` |
| `13p-steward-runner-actions.js` | `13l-steward-ops.js` | backward | `stewardReadRunSnapshot`, `stewardRunResumeTier` |
| `13p-steward-runner-actions.js` | `13m-steward-runner-base.js` | backward | `STEWARD_ACTION_HOOKS`, `STEWARD_ACTS_MAX`, `STEWARD_ACT_CONFIRM_LABEL_MAX`, `STEWARD_ACT_LABEL_MAX`, `STEWARD_CONTINUE_FRESH_MS`, `STEWARD_CONTINUE_PROMPT`, `STEWARD_FAILED_EN`, `STEWARD_INBOX_DELIVERABLE_CHARS`, `STEWARD_INBOX_EVENTS_PER_TURN`, `STEWARD_INBOX_EVENT_CHARS`, `STEWARD_INBOX_MESSAGE_CHARS`, `STEWARD_INTERRUPTED_PROMPT`, `STEWARD_PLAIN_STATES`, `STEWARD_PLAIN_TOOL_NAMES`, `STEWARD_SELF_SERVE_ATTEMPT_MAX`, `STEWARD_SELF_SERVE_RETRY_WINDOW_MS`, `STEWARD_TOOL_LABELS_EN`, `STEWARD_TURN_DAY_MS`, `STEWARD_TURN_WINDOW_MS`, `stewardFailureExplain`, `stewardRunnerRuntime` |
| `13p-steward-runner-actions.js` | `13o-steward-runner-prompt.js` | backward | `stewardActAsk`, `stewardActLabel`, `stewardNormalizeAct`, `stewardThreadDigestRows` |
| `13p1-steward-checks.js` | `00-boot.js` | backward | `appendUsageLedger`, `cachedInputTokensFromUsage`, `computeProviderCost` |
| `13p1-steward-checks.js` | `01-config.js` | backward | `readConfig` |
| `13p1-steward-checks.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13p1-steward-checks.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `listSessions`, `loadSession`, `sessionDisplayTitle`, `sessionTextPrefix` |
| `13p1-steward-checks.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13p1-steward-checks.js` | `04-permission-runtime.js` | backward | `logEvent`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `redact` |
| `13p1-steward-checks.js` | `06-provider-engine.js` | backward | `providerRawCompletion` |
| `13p1-steward-checks.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardConfigHelpFor`, `stewardSanitizeText` |
| `13p1-steward-checks.js` | `08-agent-runs.js` | backward | `parseStructuredAgentOutput` |
| `13p1-steward-checks.js` | `13j-steward-tool-base.js` | backward | `stewardCurrentUserMessage`, `stewardSeatedByUser`, `stewardTurnTaintedBy` |
| `13p1-steward-checks.js` | `13k-steward-threads.js` | backward | `stewardUserDirected` |
| `13p1-steward-checks.js` | `13m-steward-runner-base.js` | backward | `stewardResolveRoute` |
| `13p1-steward-checks.js` | `13p-steward-runner-actions.js` | backward | `stewardDisplayTitleOf` |
| `13q-steward-runner-turn.js` | `00-boot.js` | backward | `OVERLAY_ID`, `RUYI_EVENTS`, `WorkDataMaintenanceHooks`, `crypto`, `fsp`, `makeId`, `nowIso`, `path`, `runKeyedChain` |
| `13q-steward-runner-turn.js` | `01-config.js` | backward | `atomicWriteJson`, `configValueEquals`, `isStorageFailure`, `readConfig`, `safeSessionId`, `sessionPath`, `storageFailure` |
| `13q-steward-runner-turn.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13q-steward-runner-turn.js` | `02-session-store.js` | backward | `loadSession`, `mutateSession`, `readSessionNotes`, `sessionTextPrefix`, `waitMissionTurnSettled`, `writeSessionNotes` |
| `13q-steward-runner-turn.js` | `02e-session-engine-route.js` | backward | `normalizeSessionEngineRoute` |
| `13q-steward-runner-turn.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `normalizeQuestionAnswer`, `pendingPermissions`, `pendingQuestions`, `promptDeadlineIsReal`, `questionNeedsCard`, `stopSession`, `turnSettlers` |
| `13q-steward-runner-turn.js` | `06i-steward-core.js` | backward | `STEWARD_DIGEST_LIMITS`, `STEWARD_EVENT_KINDS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardOpenAiFallback`, `stewardPendingOneLine`, `stewardSanitizeText`, `stewardThreadEngineRoute`, `waitReasonFor` |
| `13q-steward-runner-turn.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `13q-steward-runner-turn.js` | `10-context-governance.js` | backward | `runSessionTurn` |
| `13q-steward-runner-turn.js` | `13b-api-domain-routes.js` | backward | `steerSessionCore` |
| `13q-steward-runner-turn.js` | `13d-core-domain-routes.js` | backward | `decideIntervention` |
| `13q-steward-runner-turn.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13q-steward-runner-turn.js` | `13i-steward-inbox.js` | backward | `stewardDir`, `stewardInboxRead`, `stewardPendingKeyOf`, `stewardPendingStillOpen`, `stewardPresenceRows`, `stewardViewingSessionIds` |
| `13q-steward-runner-turn.js` | `13j-steward-tool-base.js` | backward | `_stewardReadBudget`, `stewardFail`, `stewardReadSessionHead`, `stewardTurnTaintedBy` |
| `13q-steward-runner-turn.js` | `13k-steward-threads.js` | backward | `stewardErrorDetail`, `stewardLaunchingTurns`, `stewardMediatesPermissions` |
| `13q-steward-runner-turn.js` | `13l-steward-ops.js` | backward | `stewardDecideAttempted` |
| `13q-steward-runner-turn.js` | `13m-steward-runner-base.js` | backward | `STEWARD_ACTION_HOOKS`, `STEWARD_BLOCKING_DEBOUNCE_MS`, `STEWARD_DEBOUNCE_MS`, `STEWARD_DIGEST_KIND_TEXT`, `STEWARD_INBOX_EVENTS_PER_TURN`, `STEWARD_PENDING_LIST_MAX`, `STEWARD_PREEMPT_WAIT_MS`, `STEWARD_QUICK_DEBOUNCE_MS`, `STEWARD_TOOL_LABELS`, `STEWARD_USER_QUEUE_WAIT_MS`, `STEWARD_VIEW_HELD_MAX`, `STEWARD_VIEW_RECHECK_MS`, `STEWARD_VISITS_DIR`, `STEWARD_VISITS_KEEP`, `STEWARD_VISIT_DIGEST_MAX`, `STEWARD_VISIT_SCHEMA`, `ensureStewardSession`, `stewardAbortInflight`, `stewardRunnerRuntime` |
| `13q-steward-runner-turn.js` | `13n-steward-arbiter.js` | backward | `stewardArbiterWait` |
| `13q-steward-runner-turn.js` | `13o-steward-runner-prompt.js` | backward | `stewardActLabel`, `stewardParseReply`, `stewardThreadDigestRows` |
| `13q-steward-runner-turn.js` | `13p-steward-runner-actions.js` | backward | `stewardAlignActs`, `stewardCircuitCheck`, `stewardDowngradeActions`, `stewardExecuteActions`, `stewardFailedActionNote`, `stewardHumanizeSay`, `stewardInboxMessage`, `stewardLastAssistantContent`, `stewardLastAssistantFinalSegment`, `stewardPlainStates`, `stewardReplaceDeadDecideActs`, `stewardSayWithoutButtons`, `stewardSelfServeInbox`, `stewardStampReply`, `stewardTriggerStamp` |
| `13r-event-stream.js` | `00-boot.js` | backward | `EventStreamHooks`, `OVERLAY_ID`, `RUYI_EVENTS`, `URL`, `apiFailure`, `nowIso` |
| `13r-event-stream.js` | `01-config.js` | backward | `safeSessionId`, `send` |
| `13r-event-stream.js` | `02-session-store.js` | backward | `readMissionSessionHead`, `sessionDisplayTitle`, `sessionMissionId`, `sessionTextPrefix` |
| `13r-event-stream.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13r-event-stream.js` | `04-permission-runtime.js` | backward | `activeChildren`, `sessionExecutionSnapshot`, `subscribeActiveChildEvents` |
| `13r-event-stream.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `stewardThreadAwaitingReview`, `stewardThreadStateFromHead`, `stewardWatchedThread`, `threadOriginOf` |
| `13r-event-stream.js` | `08-agent-runs.js` | backward | `stewardThreadLastRunIncomplete` |
| `13r-event-stream.js` | `13d-core-domain-routes.js` | backward | `missionPendingCounts` |
| `13s-scheduler.js` | `00-boot.js` | backward | `RUYI_EVENTS`, `URL`, `WorkDataMaintenanceHooks`, `apiFailure`, `fs`, `fsp`, `json`, `makeId`, `nowIso`, `path`, `paths`, `safeDecodeURIComponent`, `safeJsonParse`, `text` |
| `13s-scheduler.js` | `01-config.js` | backward | `STORAGE_READ_TRANSIENT`, `atomicWriteJson`, `keepDamagedCopy`, `readConfig`, `readForUpdate`, `readJsonBody`, `send` |
| `13s-scheduler.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES`, `resolvePermissionMode` |
| `13s-scheduler.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13s-scheduler.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `13s-scheduler.js` | `02-session-store.js` | backward | `loadSession`, `mutateSession`, `openThread`, `repairMissionChangeTornTail`, `sessionSchedulerTurnReceipt`, `updateSessionMeta` |
| `13s-scheduler.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `stopSession`, `turnSettlers` |
| `13s-scheduler.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardAssemblePlaybookPrompt`, `stewardComposeRelay`, `stewardPermissionRank`, `turnResultStopped` |
| `13s-scheduler.js` | `06j-scheduler-core.js` | backward | `SCHEDULER_LIMITS`, `SCHEDULER_MAY_HAVE_EXECUTED`, `SCHEDULER_NOT_STARTED`, `SCHEDULER_OUTCOMES`, `SCHEDULER_PHASES`, `SCHEDULER_WITHDRAWN`, `SchedulerHooks`, `describeSchedule`, `missedOccurrence`, `nextFireAt`, `normalizeSchedulerTask`, `occurrenceKey`, `schedulerFail` |
| `13s-scheduler.js` | `07-autonomy.js` | backward | `schedulerAskWaitSessions` |
| `13s-scheduler.js` | `10-context-governance.js` | backward | `runSessionTurn` |
| `13t-steward-schedule.js` | `00-boot.js` | backward | `fsp`, `makeId`, `nowIso` |
| `13t-steward-schedule.js` | `01-config.js` | backward | `readConfig`, `safeSessionId` |
| `13t-steward-schedule.js` | `02-session-store.js` | backward | `sessionTextPrefix` |
| `13t-steward-schedule.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnSettlers` |
| `13t-steward-schedule.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardStoppedTarget` |
| `13t-steward-schedule.js` | `06j-scheduler-core.js` | backward | `SCHEDULER_LIMITS`, `SCHEDULER_NOT_STARTED`, `SCHEDULER_WITHDRAWN`, `SchedulerHooks`, `describeSchedule`, `nextFireAt`, `normalizeSchedulerTask`, `schedulerMayHaveExecuted` |
| `13t-steward-schedule.js` | `13g-steward.js` | backward | `stewardToolHandler` |
| `13t-steward-schedule.js` | `13i-steward-inbox.js` | backward | `stewardAppendInboxRows`, `stewardClipSummary`, `stewardInboxRowDedupeKeys`, `stewardIsoAt`, `stewardLoadState`, `stewardRuntime` |
| `13t-steward-schedule.js` | `13j-steward-tool-base.js` | backward | `stewardAppendDecision`, `stewardCanonWorkspacePath`, `stewardCarryTaint`, `stewardFail`, `stewardRawKind`, `stewardReadSessionHead`, `stewardThreadPermissionMode` |
| `13t-steward-schedule.js` | `13k-steward-threads.js` | backward | `stewardDeriveThreadCwd`, `stewardNotHandedOver`, `stewardThreadResources`, `stewardTriggerOf`, `stewardUnattendedByModel`, `stewardValidateCwd` |
| `13t-steward-schedule.js` | `13m-steward-runner-base.js` | backward | `stewardRunnerRuntime` |
| `13t-steward-schedule.js` | `13p-steward-runner-actions.js` | backward | `stewardCircuitCheck`, `stewardDisplayTitleOf` |
| `13t-steward-schedule.js` | `13q-steward-runner-turn.js` | backward | `runStewardTurn`, `stewardEnsureOpenAiRoute`, `stewardUserWaiters` |
| `13t-steward-schedule.js` | `13s-scheduler.js` | backward | `schedulerClockNow`, `schedulerEmitChanged`, `schedulerEnabled`, `schedulerEnsureTimer`, `schedulerLoad`, `schedulerReadFireRows`, `schedulerRunNow`, `schedulerRuntime`, `schedulerSaveTasks`, `schedulerStorageFailure`, `schedulerTaskAdmission`, `schedulerTaskEncodingPreflight`, `schedulerTaskPayload` |
| `13u-migration-center.js` | `00-boot.js` | backward | `DataBackupHooks`, `MigrationHooks`, `SKILL_ID_RE`, `VERSION`, `WorkDataMaintenanceHooks`, `agentCliHomes`, `crypto`, `externalRoot`, `findRuyiPackageRootFor`, `fs`, `fsp`, `installRegistryPath`, `nowIso`, `os`, `path`, `paths`, `readInstallRegistry`, `ruyiPackageInfo`, `safeJsonParse`, `samePathKey`, `tildePath` |
| `13u-migration-center.js` | `01-config.js` | backward | `agentMcpImportSources`, `atomicWriteJson`, `classifyAgentMcpCandidate`, `generateMcpConfig`, `isStorageFailure`, `kimiMcpManagedIds`, `mutateConfig`, `readConfig` |
| `13u-migration-center.js` | `01aa-work-data-tree.js` | backward | `WorkDataTree` |
| `13u-migration-center.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13u-migration-center.js` | `01n-work-data-crypto.js` | backward | `WorkDataCrypto` |
| `13u-migration-center.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13u-migration-center.js` | `01r-work-data-chunks.js` | backward | `WorkDataChunks` |
| `13u-migration-center.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `13u-migration-center.js` | `01x-work-data-migration-codecs.js` | backward | `WorkDataMigrationCodecs` |
| `13u-migration-center.js` | `02-session-store.js` | backward | `listSessions` |
| `13u-migration-center.js` | `03-bridge-guard.js` | backward | `PROGRAM_FOLDERS`, `PrivacyRecipientHooks` |
| `13u-migration-center.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `13u-migration-center.js` | `04-permission-runtime.js` | backward | `_parseTomlMcpServers`, `_tomlKeyPath`, `componentWorkRoot`, `logEvent`, `parseMcpConfigFile`, `safeUrlForDisplay`, `toolboxComponentsDir` |
| `13u-migration-center.js` | `05-claude-engine.js` | backward | `sanitizeExternalMcpServer` |
| `13u-migration-center.js` | `06d-memory-domain.js` | backward | `syncAgentInstructionImports` |
| `13u-migration-center.js` | `12-tool-dispatch.js` | backward | `SKILL_IMPORT_RECORD`, `SKILL_IMPORT_SOURCES`, `claudePluginSkillDirs`, `readSkillDir`, `readSkillImportRecord`, `writeSkillImportRecord` |
| `13y-external-bot-credentials.js` | `00-boot.js` | backward | `crypto`, `fsp`, `path`, `paths`, `runKeyedChain` |
| `13y-external-bot-credentials.js` | `01-config.js` | backward | `DurableJsonStore` |
| `13y-external-bot-credentials.js` | `01aa-work-data-tree.js` | backward | `WorkDataTree` |
| `13y-external-bot-credentials.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `14-main.js` | `00-boot.js` | backward | `CONFIG_SCHEMA`, `DataBackupHooks`, `DesktopLifetimeHooks`, `EventStreamHooks`, `MigrationHooks`, `RUYI_EVENTS`, `ThreadWorkspace`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `WorkDataRootHooks`, `apiSessionIdInvalid`, `apiSessionNotFound`, `appendUsageLedger`, `buildUsageSummary`, `createNdjsonLineFeeder`, `crypto`, `dataRoot`, `flushUsageLedgerSync`, `forEachUsageRow`, `fs`, `fsp`, `hashArgs`, `neutralizeFenceTag`, `path`, `paths`, `readUsageRows`, `runKeyedChain`, `safeJsonParse`, `samePathKey`, `usageLedgerCacheStats` |
| `14-main.js` | `00c-program-start.js` | backward | `spawnDetachedChecked` |
| `14-main.js` | `01-config.js` | backward | `CONFIG_MIGRATIONS`, `DurableJsonStore`, `autoImportClaudeCodeMcp`, `buildClaudeCliEnv`, `configMutateChain`, `configWriteChain`, `decodeClaudeCliText`, `defaultConfig`, `desktopMcpFromInstalledRoot`, `desktopPythonCandidates`, `detectDesktopMcp`, `detectDesktopMcpAsync`, `ensureDesktopMcpWarm`, `generateMcpConfig`, `generateSessionMcpConfig`, `mutateConfig`, `normalizeConfig`, `pickPython`, `pickPythonAsync`, `prepareAgentCliSpawn`, `probeAgentCliLauncher`, `readConfig`, `readFileTail`, `resolveClaudeLauncher`, `sweepStaleScriptFiles`, `syncAgentCliMcpManifests`, `syncMcpServersToKimi` |
| `14-main.js` | `01b-route-auth.js` | backward | `ROUTE_AUTH` |
| `14-main.js` | `01c-runtime-flags.js` | backward | `appendOnlyToolSchemasEnabled`, `budgetGuardDecision`, `budgetGuardEnabled`, `budgetGuardTurnTokens`, `budgetGuardWarnRatio`, `estimateBucketsEnabled`, `evaporateBudgetBoundaryEnabled`, `execResultCacheEnabled`, `execResultCacheMaxEntries`, `historyReadDedupEnabled`, `reseedReattachFilesEnabled`, `reseedTailUnitsEnabled`, `sessionNotesEnabled`, `sessionNotesInjectEnabled`, `sessionNotesMergeEnabled`, `summaryEntityCheckEnabled`, `summaryFactTableCap`, `summaryFactTableEnabled`, `summaryPromptI18nEnabled`, `summaryRefineEnabled`, `summarySingleShotEnabled`, `toolByteBudgetShadowBytes`, `toolTimeBudgetEnabled`, `toolTimeBudgetHardMs`, `toolTimeBudgetShadowEnabled`, `toolTimeBudgetWarnMs`, `volatileTailLayoutEnabled` |
| `14-main.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `cmdLineBudgetFor`, `quoteWinArg`, `spawnCmdLineLength` |
| `14-main.js` | `01e-permission-modes.js` | backward | `BUILTIN_AGENT_ROLES`, `PERMISSION_MODES`, `PERMISSION_MODES_REQUIRING_CONFIRM`, `normalizeAgentRole`, `resolvePermissionMode` |
| `14-main.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES`, `normalizeAgentCliType` |
| `14-main.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `14-main.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `14-main.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `14-main.js` | `01n-work-data-crypto.js` | backward | `WorkDataCrypto` |
| `14-main.js` | `01o-work-data-keys.js` | backward | `WorkDataKeyRewrap`, `WorkDataKeys` |
| `14-main.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `14-main.js` | `02-session-store.js` | backward | `BRIDGED_WRITE_PATH_ARGS`, `MISSION_CONTAINER_MAX_FILES`, `buildTurnSummary`, `bumpMissionChangeSeq`, `captureWorkspaceTurnBaseline`, `collectBridgedWriteTarget`, `collectBridgedWriteTargets`, `compactInterventionJournal`, `createMissionContainer`, `createSession`, `deleteSession`, `detectDanglingTurn`, `flushSessionIndex`, `flushSessionIndexSync`, `invalidateSessionIndex`, `isUntitledSessionTitle`, `journalGc`, `journalGcProbe`, `journalRecord`, `kindForPath`, `listMissionContainers`, `listSessions`, `loadSession`, `missionAttachThread`, `missionMergeInto`, `missionSplitThreads`, `mutateSession`, `normalizeSession`, `patchMissionContainer`, `readInterventions`, `readMissionContainer`, `readSessionHeadResilient`, `readSessionNotes`, `reconcileWorkspaceTurnBaseline`, `registerIntervention`, `repairMissionChangeTornTail`, `repairProviderHistoryPairing`, `repairProviderHistoryToolArgs`, `rewindSession`, `saveSession`, `sessionBodyPaths`, `sessionBodyPerfStats`, `sessionDisplayTitle`, `sessionMessagesDelta`, `sessionMeta`, `sessionNotesPath`, `sessionObjectIsStale`, `setSessionIndexRebuildScanHookForTest`, `transitionInterventionState`, `updateSessionMeta`, `workDataKeys`, `writeSessionNotes` |
| `14-main.js` | `02c-turn-segments.js` | backward | `createTurnSegmentBuilder` |
| `14-main.js` | `02d-session-overrides.js` | backward | `liveSessionPermissionMode` |
| `14-main.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig` |
| `14-main.js` | `02f-turn-effect-kinds.js` | backward | `IRREVERSIBLE_NATIVE_KIND`, `TURN_SUMMARY_COMMAND_TOOLS`, `TURN_SUMMARY_FILE_TOOLS`, `toolInvokeEnvelopeRepair`, `unwrapToolInvokeCall` |
| `14-main.js` | `03-bridge-guard.js` | backward | `AUTOEXEC_DENYLIST`, `auditBridgedWriteCoverage`, `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `buildBrowserOpenSpawn`, `buildCodeEditorSpawn`, `buildOpenSpawn`, `buildRevealSpawn`, `classifyCodeEditorExecutable`, `cwdWarning`, `executableFromAssociationCommand`, `guardFileToolPath`, `guardWorkspacePath`, `pathWithinAnyRoot`, `pathWithinRoot`, `providerIsLocal`, `resolveWorkspace`, `workspaceChangeDisplayPath` |
| `14-main.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `14-main.js` | `03aa-thread-workspace.js` | backward | `createThreadWorkspace` |
| `14-main.js` | `04-permission-runtime.js` | backward | `MCP_COMPAT_MATRIX`, `McpHttpClient`, `McpStdioClient`, `activeChildren`, `bridgedServerUnavailableMessage`, `buildMcpConnectorInventory`, `classifyMcpError`, `clearPendingPermissions`, `collectBridgedTools`, `configureMcpFromTool`, `flushWorkbenchLogs`, `hasPendingPermissionForSession`, `invalidateMcpDropInCache`, `killAllMcpClients`, `killChildTree`, `killOwnProcessTree`, `logEvent`, `makeAttachmentRecord`, `mcpChildExitResult`, `nativeClaudeAgentResultInfo`, `normalizeMcpToolResult`, `parseAgentCliEvent`, `parseClaudeTaskNotification`, `parseMcpConfigFile`, `permissionWaitMs`, `probeMcpConnector`, `redact`, `resolveBridge`, `resolveExternalMcpServers`, `safeMcpInventory`, `safeUrlForDisplay`, `scanMcpSources` |
| `14-main.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `14-main.js` | `04h-provider-http.js` | backward | `abortableDelay`, `providerApiBase`, `providerBaseWithV1`, `providerCallIsTransient`, `providerCompletionUrl`, `providerRequestHeaders`, `providerResponsesBase`, `withTransientRetry` |
| `14-main.js` | `04i-provider-wire.js` | backward | `PROVIDER_WIRE_PROTOCOLS`, `applyProviderReasoningEffort`, `buildResponsesInputItems`, `normalizeProviderApiStyle`, `providerReasoningEffort`, `providerWireProtocol`, `responsesHistoryWithCompleteToolPairs` |
| `14-main.js` | `04j-voice-learn.js` | backward | `VoiceLearn` |
| `14-main.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `14-main.js` | `05-claude-engine.js` | backward | `AGENT_CLI_ADAPTERS`, `agentCliAdapter`, `asrFixMessages`, `asrFixSanity`, `maskSecrets`, `maskedSecretConflicts`, `providerFixCompletion`, `providerLaunchVectorKey`, `resolveAsrFixProvider`, `sanitizeExternalMcpServer`, `unmaskProviders`, `unmaskSecrets` |
| `14-main.js` | `05b-kimi-bridge.js` | backward | `consumeKimiAcpApproval`, `isKimiAcpPlanFilePath`, `kimiAcpFreshActualForOperation`, `kimiAcpInferConcreteToolInput`, `kimiAcpModeOptionFromActivated`, `kimiAcpNativeBashWrapperCandidate`, `kimiAcpNativeBashWrapperTexts`, `kimiAcpNativeShellQuote`, `kimiAcpPermissionToolCall`, `kimiAcpSessionRestoreMethods`, `kimiAcpSuccessfulEnterPlanMode`, `kimiAcpUnknownSessionError`, `kimiSessionStatus`, `parseKimiWireAgentEvents`, `parseKimiWireCompaction`, `prepareKimiAcpSpawn`, `resolveKimiAcpPlanFilePath`, `runKimiCompact`, `watchKimiWire` |
| `14-main.js` | `06-provider-engine.js` | backward | `CAP_UNKNOWN_TTL_MS`, `ERROR_CLASSES`, `TOOL_ITERATION_BUDGETS`, `TOOL_REQUIRES`, `appendResponseLanguagePolicy`, `appendTurnPolicies`, `buildAgentTeamHint`, `buildBrowserAutomationHint`, `buildClaudeNativeAgentPolicy`, `buildEngineEnvBrief`, `buildMetricsPayload`, `buildPlaybookIndexSection`, `buildPromptTaskContext`, `buildProviderSystemPrompt`, `buildRuntimeIdentityFacts`, `buildSoftwareEngineeringPolicy`, `buildStableSystemPrompt`, `buildToolCustomizationHint`, `buildVolatileParts`, `clampAppendWithSkills`, `claudeProjectDirKey`, `claudeProjectsRoot`, `collectStorageStats`, `desktopAuditEntriesFromResult`, `evalPlaybookAvailability`, `fenceSafeSlice`, `getCapabilities`, `invalidateCapabilityCache`, `matchServiceEntry`, `maybeRecordStorageTrend`, `maybeWriteThreadBrief`, `networkAnchors`, `normalizeMetricsPath`, `normalizePlaybook`, `normalizeStoragePolicy`, `parsePlaybookDraft`, `parseThreadBrief`, `peekCapabilities`, `probeAny`, `providerRawCompletion`, `readStorageTrend`, `recordEngineTranscript`, `recordRequestMetric`, `resolveEngineEnvBrief`, `resolveToolIterationBudget`, `shouldExtendToolIterationBudget`, `shrinkFencedSection`, `softwareEngineeringTaskProfile`, `storageSweep`, `toolRequirementsMet` |
| `14-main.js` | `06b-prompt-registry.js` | backward | `PROMPT_PACK_VERSION`, `getPromptPack` |
| `14-main.js` | `06c-agent-loop-hooks.js` | backward | `AgentLoopHooks` |
| `14-main.js` | `06d-memory-domain.js` | backward | `analyzeMemoryMaintenance`, `applyMemoryRelationProposal`, `buildCoreMemoryPromptSection`, `buildMemoryCheckPrompt`, `buildMemoryConflictMap`, `buildMemoryPromptSection`, `confirmMemoryRelation`, `deleteMemoryRelation`, `extractMemoryRelationProposals`, `legacyAccMemoryMigrationComplete`, `listMemoryRelations`, `listWorkbenchMemories`, `loadMemoryRegistry`, `memoryProposalIsDuplicate`, `memoryProposalPrefilter`, `memoryProposalSimilarity`, `migrateLegacyAccMemory`, `parseMemoryProposalDecision`, `proposeMemoryFromSession`, `proposeMemoryRelation`, `proposeMemoryRelationRevoke`, `proposeMemoryRelationTool`, `proposeMemoryRevision`, `proposeWorkbenchMemory`, `rankRelevantMemories`, `readWorkbenchMemory`, `resolveCoreMemoryState`, `resolveMemoryPreflight`, `saveMemory` |
| `14-main.js` | `06e-mission-domain.js` | backward | `runMissionDriver` |
| `14-main.js` | `06g-resource-leases.js` | backward | `acquireResourceLease`, `agentResourcesConflict`, `bridgedDesktopLeaseMode`, `createAgentWorkspaceChanges`, `inferToolResources`, `normalizeAgentResource`, `normalizeAgentResources`, `releaseResourceLease`, `remapAgentResources`, `resourceBlockers` |
| `14-main.js` | `06i-steward-core.js` | backward | `STEWARD_BRIEF_LIMITS`, `STEWARD_CONFIG_TIERS`, `STEWARD_DELIVERABLE_CHARS`, `STEWARD_DIGEST_LIMITS`, `STEWARD_EVENT_KINDS`, `STEWARD_EXEMPT_CATEGORY_LABELS`, `STEWARD_EXEMPT_DELEGATIONS_PER_HOUR`, `STEWARD_EXEMPT_DELEGATION_GATES`, `STEWARD_EXEMPT_DELEGATION_TEXT_MAX`, `STEWARD_EXEMPT_EXCERPT_CHARS`, `STEWARD_EXEMPT_NAME_CARVEOUTS`, `STEWARD_EXEMPT_TOOL_PATTERNS`, `STEWARD_MEMORY_KINDS`, `STEWARD_PERMISSION_RANK`, `STEWARD_QUICK_ANSWER_CHARS`, `STEWARD_SESSION_ID`, `STEWARD_SESSION_TITLE`, `STEWARD_WAIT_LABELS`, `STEWARD_WAIT_REASONS`, `StewardHooks`, `aggregateMissionState`, `buildStewardBrief`, `buildStewardDigestLine`, `deriveStewardThreadState`, `isStewardToolName`, `stewardActConfirmSpec`, `stewardAsksYou`, `stewardAssemblePlaybookPrompt`, `stewardClipSay`, `stewardConfigTierFor`, `stewardExemptDelegationVerdict`, `stewardExemptExcerpt`, `stewardExemptHits`, `stewardExemptReason`, `stewardExemptRiskNote`, `stewardExemptScanInput`, `stewardHumanizeIds`, `stewardMayAct`, `stewardMayTightenTo`, `stewardOpenAiFallback`, `stewardPermissionRank`, `stewardPlaybookMissingInputs`, `stewardStoppedTarget`, `stewardTaintToolCall`, `stewardTaintToolName`, `stewardTermJaccard`, `stewardThreadEngineRoute`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardThreadStateRank`, `stewardToolPermanentlyExempt`, `stewardTrimSayAtSentence`, `stewardTurnTaint`, `threadVisible`, `waitReasonFor` |
| `14-main.js` | `06j-scheduler-core.js` | backward | `SCHEDULER_DEFAULT_POLICY`, `SCHEDULER_DESCRIBE_KEYS`, `SCHEDULER_DOW_KEYS`, `SCHEDULER_FIRE_MODES`, `SCHEDULER_FORBIDDEN_PAYLOAD_KEYS`, `SCHEDULER_LIMITS`, `SCHEDULER_OUTCOMES`, `SCHEDULER_THREAD_TIERS`, `describeSchedule`, `missedOccurrence`, `nextFireAt`, `normalizeSchedulerTask`, `occurrenceKey`, `parseCronExpr` |
| `14-main.js` | `06y-tool-directory.js` | backward | `helperToolLoading`, `routeToolCall`, `unresolvedToolCall` |
| `14-main.js` | `06z-turn-notes.js` | backward | `dropStaleTurnNotes`, `keptTurnNotesText`, `placeTurnNotes`, `turnNote`, `turnNoteSubject` |
| `14-main.js` | `07-autonomy.js` | backward | `ACC_POLICY_TOOL_FAMILIES`, `NATIVE_TOOL_PACKS`, `NATIVE_TOOL_TIER`, `accPolicyHiddenToolNames`, `adaptiveMetaToolSchemas`, `bridgedToolTier`, `buildClaudeAgentDefinitions`, `buildOpenAiTools`, `buildToolCatalog`, `classifyClaudeSubagentFailure`, `classifyRuntimeToolFailure`, `classifyToolPacks`, `compareToolRetrievalShadow`, `createToolLoadingState`, `dropPolicyDisabledBridgedTools`, `fetchOpenAiModels`, `getAgentRoleLibrary`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolSchema`, `openAiStreamOnce`, `readClaudeProjectAgentRoles`, `requestNativePermission`, `saveProjectAgentRoles`, `schedulerAskWaitSessions`, `searchToolCatalog`, `toolArgsSkeleton`, `toolDisabledByPolicy`, `toolPackForName` |
| `14-main.js` | `08-agent-runs.js` | backward | `BUILTIN_AGENT_WORKFLOWS`, `QUALITY_GATE_OUTPUT_SCHEMA`, `agentRunDigestStats`, `aggregateAgentVote`, `aggregateCoverage`, `appendAgentRunEvent`, `autoResumeInterruptedRuns`, `buildAgentRunEnvelope`, `buildNodeEvidenceCatalog`, `cutAtSentence`, `dedupeAgentFindings`, `deleteAgentWorkflow`, `evaluateNodeToolEvidence`, `evaluateWorkflowCondition`, `flushAgentRunEvents`, `formatNodeEvidencePrompt`, `getAgentWorkflows`, `indexNodeEvidence`, `listAgentRunDigests`, `mapPool`, `markInterruptedAgentRuns`, `normalizeAgentGate`, `normalizeAgentWorkflow`, `normalizeWorkflowCondition`, `normalizeWorkflowLoop`, `parseStructuredAgentOutput`, `propagateAssignments`, `purgeNodeEvidence`, `readAgentRunEvents`, `repairJson`, `resolveAgentTeamRoute`, `runSubAgentCore`, `runWorkspaceHash`, `saveAgentRun`, `saveAgentWorkflow`, `singleAgentShorthandNode`, `syncRunEventSeq`, `validateAgentJsonSchema`, `verifyNodeClaims`, `workflowProgressFingerprint` |
| `14-main.js` | `09-workflow.js` | backward | `legacySpawnToOrchestrateArgs`, `planDiscoveryToolBatchAllowed`, `waitForAgentRunResults` |
| `14-main.js` | `09d-token-estimation.js` | backward | `CONTEXT_WINDOW_FALLBACK`, `classifyTextForEstimate`, `estimateHistoryTokens`, `estimateTextTokens`, `fmtTokensServer`, `setEstimateBucketsV1` |
| `14-main.js` | `10-context-governance.js` | backward | `COMPACT_MARKER_MIN_SAVED_TOKENS`, `COMPACT_RESEED_TAIL_MAX_TOKENS`, `CompactionPlan`, `agentConversationContextMeta`, `agentNodeContextWindow`, `appendPromptToLastUserMessage`, `buildObservationRecallPrompt`, `buildSessionNotesInjectPrompt`, `buildSummaryFactTableMessages`, `buildSummaryRefineMessages`, `calibratedEstimate`, `checkSummaryEntities`, `chunkHistoryByBudget`, `configuredConversationWindow`, `contextWindowFromTable`, `contextWindowOverrideKey`, `dedupeRepeatedReads`, `estimateFactor`, `evaporateBudgetBoundary`, `evaporateHistory`, `extractContextLength`, `extractSessionNotes`, `extractSummaryEntities`, `fileReadDedupKey`, `fitHistoryForSummary`, `historyStartsWithCompactionSummary`, `historyUnitStarts`, `isContextOverflowError`, `learnedWindowCap`, `mapSummaryWithLimit`, `maybeWriteSessionNotes`, `measureObservationReductionShadow`, `mergeSessionNotes`, `noteEstimateSample`, `noteWindowOvershoot`, `openCompactMarker`, `parseSessionNotesMarkdown`, `providerContextWindow`, `providerConversationContextWindow`, `providerSummaryCall`, `recentFileReads`, `recentTurnsBoundary`, `reduceObservationContent`, `rehydrateObservation`, `renderSessionNotesMarkdown`, `resolveCompactionProvider`, `resolveContextWindow`, `resolveSummaryCallPolicy`, `runSessionTurn`, `summaryMaxConcurrent`, `summaryPromptWithGuidance`, `summarySingleShotCap`, `summarySingleShotReserveTokens`, `upsertCompactMarker`, `validateStructuredSummary`, `writeHistorySnapshot` |
| `14-main.js` | `11-native-tools.js` | backward | `adaptiveCatalogForMcp`, `classifyFetchError`, `crc32`, `embeddedIpv4FromV6`, `extractMainText`, `guardDownloadDest`, `httpGetGuarded`, `isPrivateIpv4`, `parseBaiduHtml`, `parseBingHtml`, `peekRgProbe`, `probeRgAsync`, `readWebCache`, `ssrfCheck`, `webCachePath`, `webFetch`, `webFetchFailMessage`, `webSearch`, `writeWebCache`, `zipReadCentralDir`, `zipReadEntryData`, `zipWrite` |
| `14-main.js` | `11d-media-inspection.js` | backward | `MediaInspection` |
| `14-main.js` | `12-tool-dispatch.js` | backward | `TOOL_HANDLERS`, `attachScreenshotImage`, `suggestToolNames`, `toolArgsMissingRequired`, `toolCall`, `toolFailureResult`, `validateNativeToolArgs`, `withToolArgsGuide` |
| `14-main.js` | `13-http-router.js` | backward | `doctor`, `installIntegration`, `parseArgs`, `startMcp`, `startServer`, `workDataKeyEncryptionMode`, `workDataKeyGuidance` |
| `14-main.js` | `13ar-work-data-verifier-entry.js` | backward | `WorkDataVerifierEntry` |
| `14-main.js` | `13au-work-data-runtime-host.js` | backward | `WorkDataRuntimeHost` |
| `14-main.js` | `13d-core-domain-routes.js` | backward | `buildMissionAggregateRows`, `missionAggregateStats` |
| `14-main.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex`, `pretenderIndexTestHooks`, `warmPretenderProjectionIndex` |
| `14-main.js` | `13i-steward-inbox.js` | backward | `STEWARD_SOURCE_EVENT_MAP`, `startStewardInbox`, `stewardEventDedupeKey`, `stewardInboxRowDedupeKeys`, `stewardMergeInboxEvents`, `stewardNormalizeBudgetExhausted`, `stewardNormalizeMissionChange`, `stewardNormalizePendingIntervention`, `stewardNormalizeRunEvent`, `stopStewardInbox` |
| `14-main.js` | `13j-steward-tool-base.js` | backward | `stewardTurnTaintedBy` |
| `14-main.js` | `13k-steward-threads.js` | backward | `stewardMediatedPermissionWaitMs` |
| `14-main.js` | `13m-steward-runner-base.js` | backward | `STEWARD_INBOX_MESSAGE_CHARS`, `STEWARD_SAY_CEILING`, `STEWARD_SAY_TARGET`, `ensureStewardSession`, `stewardFailureExplain`, `stewardResolveRoute` |
| `14-main.js` | `13o-steward-runner-prompt.js` | backward | `buildStewardSystemPrompt`, `stewardActLabel`, `stewardContextBudget`, `stewardNormalizeAct`, `stewardParseReply` |
| `14-main.js` | `13p-steward-runner-actions.js` | backward | `stewardCircuitCheck`, `stewardDowngradeActions`, `stewardInboxMessage`, `stewardSelfServeAllows` |
| `14-main.js` | `13q-steward-runner-turn.js` | backward | `runStewardTurn`, `stewardMergeDelegationReceipts`, `stewardResetConversation`, `stewardVisit`, `stewardVisitDigest` |
| `14-main.js` | `13s-scheduler.js` | backward | `handleSchedulerApiRoutes`, `schedulerPermissionModeFor`, `schedulerRuntimeSnapshot`, `startScheduler`, `stopScheduler` |
| `14-main.js` | `13y-external-bot-credentials.js` | backward | `ExternalBotCredentials` |

## 强连通分量

1. `00-boot.js` ↔ `01-config.js` ↔ `02-session-store.js` ↔ `03-bridge-guard.js` ↔ `04-desktop-shell.js` ↔ `04-permission-runtime.js` ↔ `05-claude-engine.js` ↔ `05b-kimi-bridge.js` ↔ `05c-kimi-search-policy.js` ↔ `05d-kimi-prompt-parts.js` ↔ `06-provider-engine.js` ↔ `06b-prompt-registry.js` ↔ `06c-agent-loop-hooks.js` ↔ `06d-memory-domain.js` ↔ `06e-mission-domain.js` ↔ `06f-autonomy-grants.js` ↔ `06g-resource-leases.js` ↔ `07-autonomy.js` ↔ `08-agent-runs.js` ↔ `09-workflow.js` ↔ `09b-replan-ledger.js` ↔ `09d-token-estimation.js` ↔ `10-context-governance.js` ↔ `11-native-tools.js` ↔ `11c-file-visual-io.js` ↔ `11d-media-inspection.js` ↔ `11e-media-generation.js` ↔ `12-tool-dispatch.js` ↔ `13-http-router.js` ↔ `13b-api-domain-routes.js` ↔ `13c-overlay-routes.js` ↔ `13d-core-domain-routes.js` ↔ `13e-pretender-index.js` ↔ `13f-native-tool-schemas.js` ↔ `13s-scheduler.js`

## 维护规则

- 源码新增或删除跨模块引用时，契约与本图必须同步更新；`--check`/CI 会拒绝漂移。
- 重复顶层导出名始终拒绝。循环边和前向边只能减少；若确需增加，必须显式修改 `module-dependency-policy.json` 并说明理由。
- 隔离批次优先把内部符号收进命名空间，只暴露真实公共面；每批保持拼接顺序和运行语义。
