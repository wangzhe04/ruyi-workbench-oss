# 后端模块依赖图（第 103b／104 波）

> 本文件由 `node dev-harness/module-dependency-graph.js --write` 从 `app/src/manifest.json` 与源码生成。请勿手改。
> `provides/requires` 是构建期拼接作用域的显式契约；运行时仍执行单文件 `app/server.js`。

## 摘要

| 模块 | 顶层符号 | 跨模块符号引用 | 模块边 | 前向边 | 重复导出 | 强连通分量 |
|---:|---:|---:|---:|---:|---:|---:|
| 169 | 5212 | 4973 | 1090 | 74 | 0 | 1 |

“前向边”表示较早拼接的模块引用较晚模块，依赖函数提升或延迟执行；它不是自动判错，但已由债务上限锁住，禁止无评审增加。

## 模块清单

| # | 模块 | 层 | provides | requires | 直接依赖 |
|---:|---|---|---:|---:|---:|
| 0 | `00-boot.js` | bootstrap | 192 | 7 | 4 |
| 1 | `00b-ruyi-names.js` | bootstrap | 5 | 0 | 0 |
| 2 | `01b-route-auth.js` | foundation | 1 | 0 | 0 |
| 3 | `01c-runtime-flags.js` | foundation | 41 | 0 | 0 |
| 4 | `01d-win-cmdline.js` | foundation | 13 | 0 | 0 |
| 5 | `01e-permission-modes.js` | foundation | 19 | 1 | 1 |
| 6 | `01f-agent-cli-types.js` | foundation | 4 | 1 | 1 |
| 7 | `01g-server-ownership.js` | foundation | 1 | 0 | 0 |
| 8 | `01i-privacy-rules.js` | foundation | 1 | 0 | 0 |
| 9 | `01h-privacy-core.js` | foundation | 1 | 1 | 1 |
| 10 | `01m-privacy-regex.js` | foundation | 1 | 1 | 1 |
| 11 | `01j-local-crypto.js` | foundation | 1 | 0 | 0 |
| 12 | `01-config.js` | foundation | 216 | 67 | 13 |
| 13 | `01k-credential-vault.js` | foundation | 1 | 8 | 4 |
| 14 | `01l-credential-recovery.js` | foundation | 2 | 13 | 3 |
| 15 | `01n-work-data-crypto.js` | foundation | 1 | 1 | 1 |
| 16 | `01o-work-data-keys.js` | foundation | 2 | 0 | 0 |
| 17 | `01r-work-data-chunks.js` | foundation | 1 | 1 | 1 |
| 18 | `01p-work-data-store.js` | foundation | 1 | 2 | 2 |
| 19 | `01q-work-data-records.js` | foundation | 1 | 2 | 2 |
| 20 | `01s-work-data-journals.js` | foundation | 1 | 3 | 3 |
| 21 | `01t-work-data-recovery.js` | foundation | 1 | 0 | 0 |
| 22 | `01v-work-data-manifest.js` | foundation | 1 | 0 | 0 |
| 23 | `01w-work-data-native-publish.js` | foundation | 1 | 1 | 1 |
| 24 | `01x-work-data-migration-codecs.js` | foundation | 1 | 2 | 2 |
| 25 | `01z-work-data-root-authority.js` | foundation | 1 | 8 | 3 |
| 26 | `01af-work-data-attachment-chunks.js` | unclassified | 1 | 1 | 1 |
| 27 | `01ag-work-data-attachment-reader.js` | unclassified | 1 | 3 | 3 |
| 28 | `01ah-work-data-attachment-catalog.js` | unclassified | 1 | 0 | 0 |
| 29 | `01ai-work-data-attachment-store.js` | unclassified | 1 | 1 | 1 |
| 30 | `01aj-work-data-attachment-catalogs.js` | unclassified | 1 | 3 | 3 |
| 31 | `01ak-work-data-attachment-runtime.js` | unclassified | 1 | 4 | 4 |
| 32 | `01al-work-data-uploads-owner.js` | unclassified | 1 | 2 | 2 |
| 33 | `01aa-work-data-tree.js` | unclassified | 1 | 1 | 1 |
| 34 | `01ae-work-data-maintenance-result.js` | unclassified | 1 | 1 | 1 |
| 35 | `01ab-work-data-full-snapshot.js` | unclassified | 1 | 10 | 10 |
| 36 | `01ad-work-data-migration-host.js` | unclassified | 1 | 5 | 5 |
| 37 | `01ac-work-data-root-hygiene.js` | unclassified | 1 | 3 | 3 |
| 38 | `02c-turn-segments.js` | foundation | 1 | 0 | 0 |
| 39 | `02d-session-overrides.js` | foundation | 11 | 1 | 1 |
| 40 | `02e-session-engine-route.js` | foundation | 4 | 1 | 1 |
| 41 | `02f-turn-effect-kinds.js` | foundation | 26 | 0 | 0 |
| 42 | `02-session-store.js` | foundation | 477 | 95 | 23 |
| 43 | `03-bridge-guard.js` | foundation | 126 | 39 | 7 |
| 44 | `03a-privacy-gateway.js` | foundation | 1 | 2 | 2 |
| 45 | `03aa-thread-workspace.js` | unclassified | 1 | 1 | 1 |
| 46 | `03b-privacy-local-drive.js` | foundation | 1 | 0 | 0 |
| 47 | `04-visual-pipeline.js` | foundation | 2 | 0 | 0 |
| 48 | `03c-model-dispatch-context.js` | foundation | 1 | 0 | 0 |
| 49 | `04-permission-runtime.js` | foundation | 221 | 57 | 13 |
| 50 | `04-desktop-shell.js` | foundation | 1 | 10 | 3 |
| 51 | `04f-toolbox-services.js` | foundation | 26 | 14 | 3 |
| 52 | `04h-provider-http.js` | foundation | 19 | 2 | 2 |
| 53 | `04i-provider-anthropic.js` | foundation | 63 | 1 | 1 |
| 54 | `04i-provider-wire.js` | foundation | 57 | 21 | 2 |
| 55 | `04j-hanzi-pinyin.js` | foundation | 1 | 0 | 0 |
| 56 | `04j-voice-lexicon.js` | foundation | 1 | 0 | 0 |
| 57 | `04j-voice-learn.js` | foundation | 1 | 2 | 2 |
| 58 | `04js-motion-policy.js` | unclassified | 1 | 0 | 0 |
| 59 | `04jsa-motion-timing.js` | unclassified | 1 | 1 | 1 |
| 60 | `04jss-motion-phases.js` | unclassified | 1 | 2 | 2 |
| 61 | `04jt-motion-assessment.js` | unclassified | 1 | 3 | 3 |
| 62 | `04ju-hyperlink-catalog.js` | unclassified | 1 | 4 | 2 |
| 63 | `04jv-hyperlink-index.js` | unclassified | 1 | 2 | 1 |
| 64 | `04jw-hyperlink-transfer.js` | unclassified | 2 | 0 | 0 |
| 65 | `04jx-hyperlink-sync.js` | unclassified | 5 | 0 | 0 |
| 66 | `04jy-hyperlink-evidence.js` | unclassified | 1 | 3 | 3 |
| 67 | `04jya-motion-intent.js` | unclassified | 1 | 2 | 2 |
| 68 | `04jyb-motion-coach.js` | unclassified | 1 | 3 | 3 |
| 69 | `04jyc-motion-set.js` | unclassified | 1 | 3 | 3 |
| 70 | `04jyd-motion-sequence.js` | unclassified | 1 | 2 | 2 |
| 71 | `04jye-motion-revision.js` | unclassified | 1 | 5 | 5 |
| 72 | `04jyf-motion-costs.js` | unclassified | 1 | 1 | 1 |
| 73 | `04jyz-hyperlink-brief.js` | unclassified | 1 | 12 | 10 |
| 74 | `04jz-hyperlink-plans.js` | unclassified | 2 | 4 | 3 |
| 75 | `04k-hyperlink.js` | foundation | 0 | 32 | 17 |
| 76 | `05-claude-engine.js` | engine | 81 | 160 | 27 |
| 77 | `05b-kimi-bridge.js` | engine | 130 | 85 | 14 |
| 78 | `05c-kimi-search-policy.js` | engine | 42 | 11 | 2 |
| 79 | `05d-kimi-prompt-parts.js` | engine | 15 | 4 | 2 |
| 80 | `06-provider-engine.js` | engine | 171 | 78 | 18 |
| 81 | `06b-prompt-registry.js` | engine | 10 | 1 | 1 |
| 82 | `06c-agent-loop-hooks.js` | engine | 1 | 3 | 2 |
| 83 | `06h-retrieval-index.js` | engine | 12 | 0 | 0 |
| 84 | `06h9-semantic-policy.js` | unclassified | 2 | 0 | 0 |
| 85 | `06hb-semantic-runtime.js` | unclassified | 4 | 0 | 0 |
| 86 | `06ha-semantic-retrieval.js` | unclassified | 4 | 2 | 2 |
| 87 | `06i-steward-core.js` | engine | 217 | 1 | 1 |
| 88 | `06d-memory-domain.js` | engine | 225 | 53 | 13 |
| 89 | `06hc-memory-semantic.js` | unclassified | 6 | 29 | 7 |
| 90 | `06e-mission-domain.js` | engine | 3 | 14 | 5 |
| 91 | `06f-autonomy-grants.js` | engine | 25 | 12 | 5 |
| 92 | `06g-resource-leases.js` | engine | 52 | 12 | 5 |
| 93 | `06j-scheduler-core.js` | engine | 49 | 0 | 0 |
| 94 | `06k-config-patch.js` | engine | 1 | 26 | 8 |
| 95 | `06y-tool-directory.js` | engine | 30 | 2 | 2 |
| 96 | `06z-turn-notes.js` | engine | 12 | 0 | 0 |
| 97 | `07-autonomy.js` | orchestration | 169 | 115 | 22 |
| 98 | `08-agent-runs.js` | orchestration | 157 | 166 | 29 |
| 99 | `09b-replan-ledger.js` | orchestration | 9 | 4 | 1 |
| 100 | `09d-token-estimation.js` | orchestration | 27 | 2 | 2 |
| 101 | `09-workflow.js` | orchestration | 42 | 350 | 32 |
| 102 | `09c-thread-relay.js` | orchestration | 1 | 49 | 13 |
| 103 | `10-context-governance.js` | orchestration | 274 | 151 | 27 |
| 104 | `11-native-tools.js` | tools | 319 | 62 | 12 |
| 105 | `11b-file-text-io.js` | tools | 1 | 0 | 0 |
| 106 | `11c-file-visual-io.js` | tools | 1 | 1 | 1 |
| 107 | `11d-media-inspection.js` | tools | 1 | 4 | 3 |
| 108 | `11e-media-generation.js` | tools | 1 | 4 | 3 |
| 109 | `11f-motion-reference.js` | tools | 1 | 0 | 0 |
| 110 | `12-tool-dispatch.js` | tools | 170 | 258 | 31 |
| 111 | `13f-native-tool-schemas.js` | transport | 5 | 1 | 1 |
| 112 | `13-http-router.js` | transport | 76 | 285 | 38 |
| 113 | `13b-api-domain-routes.js` | transport | 43 | 77 | 12 |
| 114 | `13c-overlay-routes.js` | transport | 11 | 13 | 3 |
| 115 | `13d-core-domain-routes.js` | transport | 43 | 152 | 15 |
| 116 | `13e-pretender-index.js` | transport | 61 | 44 | 9 |
| 117 | `13i-steward-inbox.js` | transport | 93 | 35 | 11 |
| 118 | `13j-steward-tool-base.js` | transport | 107 | 45 | 13 |
| 119 | `13aa-steward-delivery.js` | unclassified | 11 | 35 | 7 |
| 120 | `13k-steward-threads.js` | transport | 62 | 154 | 22 |
| 121 | `13l-steward-ops.js` | transport | 61 | 155 | 25 |
| 122 | `13g-steward.js` | transport | 25 | 83 | 14 |
| 123 | `13m-steward-runner-base.js` | transport | 44 | 16 | 7 |
| 124 | `13n-steward-arbiter.js` | transport | 42 | 21 | 6 |
| 125 | `13o-steward-runner-prompt.js` | transport | 21 | 70 | 19 |
| 126 | `13p-steward-runner-actions.js` | transport | 34 | 69 | 15 |
| 127 | `13q-steward-runner-turn.js` | transport | 47 | 90 | 21 |
| 128 | `13h-steward-runner.js` | transport | 7 | 50 | 13 |
| 129 | `13l1-steward-resource-scope.js` | unclassified | 57 | 9 | 7 |
| 130 | `13r-event-stream.js` | transport | 25 | 23 | 8 |
| 131 | `13s-scheduler.js` | transport | 77 | 45 | 11 |
| 132 | `13t-steward-schedule.js` | transport | 24 | 44 | 11 |
| 133 | `13u-migration-center.js` | transport | 134 | 48 | 14 |
| 134 | `13v-external-channel-protocols.js` | transport | 1 | 1 | 1 |
| 135 | `13x-external-channel-delivery.js` | transport | 1 | 0 | 0 |
| 136 | `13y-external-bot-credentials.js` | transport | 1 | 8 | 4 |
| 137 | `13z-external-bot-discovery.js` | transport | 1 | 0 | 0 |
| 138 | `13ab-privacy-api.js` | unclassified | 4 | 38 | 16 |
| 139 | `13w-external-bots.js` | transport | 130 | 26 | 10 |
| 140 | `13w1-external-remote-views.js` | unclassified | 1 | 57 | 10 |
| 141 | `13ac-mcp-consumer.js` | unclassified | 2 | 41 | 13 |
| 142 | `13ad-memory-cli-relay.js` | unclassified | 1 | 24 | 8 |
| 143 | `13ae-cli-business-services.js` | unclassified | 6 | 62 | 13 |
| 144 | `13af-internal-mcp-relay.js` | unclassified | 1 | 38 | 14 |
| 145 | `13ag-work-data-maintenance.js` | unclassified | 19 | 92 | 26 |
| 146 | `13at-work-data-restore-uploads.js` | unclassified | 1 | 1 | 1 |
| 147 | `13av-work-data-handoff-claim.js` | unclassified | 1 | 0 | 0 |
| 148 | `13ah-work-data-setup.js` | unclassified | 6 | 32 | 12 |
| 149 | `13ai-work-data-worker.js` | unclassified | 1 | 3 | 3 |
| 150 | `13aj-work-data-control.js` | unclassified | 1 | 1 | 1 |
| 151 | `13al-work-data-maintenance-http.js` | unclassified | 1 | 3 | 1 |
| 152 | `13an-work-data-disposable-tree.js` | unclassified | 1 | 0 | 0 |
| 153 | `13ak-work-data-cold-operations.js` | unclassified | 1 | 10 | 9 |
| 154 | `13am-work-data-maintenance-runtime.js` | unclassified | 1 | 11 | 9 |
| 155 | `13ap-session-fulltext-index.js` | unclassified | 4 | 31 | 13 |
| 156 | `13as-session-fulltext-consumers.js` | unclassified | 10 | 34 | 13 |
| 157 | `13ba-media-image-contract.js` | unclassified | 1 | 1 | 1 |
| 158 | `13bb-media-derived-store.js` | unclassified | 1 | 2 | 2 |
| 159 | `13bc-media-image-processor.js` | unclassified | 1 | 0 | 0 |
| 160 | `13bd-media-image-service.js` | unclassified | 1 | 1 | 1 |
| 161 | `13be-media-image-host.js` | unclassified | 1 | 32 | 15 |
| 162 | `13aq-work-data-native-adapters.js` | unclassified | 1 | 20 | 15 |
| 163 | `13ar-work-data-verifier-entry.js` | unclassified | 1 | 3 | 2 |
| 164 | `13aw-work-data-root-preference.js` | unclassified | 1 | 1 | 1 |
| 165 | `13ax-desktop-lifetime.js` | unclassified | 12 | 16 | 8 |
| 166 | `13ax-work-data-attachment-upload.js` | unclassified | 3 | 9 | 5 |
| 167 | `13au-work-data-runtime-host.js` | unclassified | 2 | 18 | 14 |
| 168 | `14-main.js` | entrypoint | 29 | 656 | 61 |

## 模块边

| 调用方 | 提供方 | 方向 | 符号 |
|---|---|---|---|
| `00-boot.js` | `01-config.js` | forward | `atomicWriteJson`, `readConfig` |
| `00-boot.js` | `02-session-store.js` | forward | `bumpMissionChangeSeq`, `overlayUnflushedSessionIndex`, `readSessionIndex` |
| `00-boot.js` | `05-claude-engine.js` | forward | `CLAUDE_ENDPOINT_PRESETS` |
| `00-boot.js` | `13e-pretender-index.js` | forward | `markPretenderIndexDirty` |
| `01-config.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `CONFIG_SCHEMA`, `DEFAULT_PORT`, `InternalMcpHooks`, `MAX_BODY_BYTES`, `RUYI_EVENTS`, `SKILL_ID_RE`, `SemanticRuntimeHooks`, `SessionFullTextHooks`, `StringDecoder`, `URL`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `WorkDataSetupHooks`, `agentCliHomes`, `apiFailure`, `cp`, `crypto`, `dataRoot`, `ensureDirs`, `externalRoot`, `findRuyiPackageRootFor`, `fs`, `fsp`, `isPkg`, `normalizePricing`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `text` |
| `01-config.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID`, `canonicalRuyiMcpServerId`, `isRuyiMcpServerId` |
| `01-config.js` | `01b-route-auth.js` | backward | `ROUTE_AUTH` |
| `01-config.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `isBatchLauncher` |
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
| `02-session-store.js` | `00-boot.js` | backward | `EventStreamHooks`, `MediaImageHooks`, `RUYI_EVENTS`, `SESSION_SCHEMA`, `SKILL_ID_RE`, `SessionExecutionHooks`, `SessionFullTextHooks`, `ThreadWorkspace`, `WorkDataAttachmentUploadHooks`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `crypto`, `ensureDirs`, `fs`, `fsp`, `makeId`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `samePathKey`, `zlib` |
| `02-session-store.js` | `01-config.js` | backward | `DurableJsonStore`, `assertSessionIdForPath`, `atomicWriteJson`, `bootCliPathProbesPending`, `cliPathsProvisionalActive`, `cliPathsScopeEntered`, `endProvisionalCliPaths`, `mutateConfig`, `noteSessionsDirOwnWrite`, `readConfig`, `readFileTail`, `runWithProvisionalCliPaths`, `safeSessionId`, `selectedAgentCli`, `sessionPath`, `sessionWriteChains` |
| `02-session-store.js` | `01c-runtime-flags.js` | backward | `MEMORY_FIXED_SELECTION_HARD_MAX` |
| `02-session-store.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `02-session-store.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `02-session-store.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `02-session-store.js` | `01o-work-data-keys.js` | backward | `WorkDataKeys` |
| `02-session-store.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `02-session-store.js` | `01q-work-data-records.js` | backward | `WorkDataRecords` |
| `02-session-store.js` | `01r-work-data-chunks.js` | backward | `WorkDataChunks` |
| `02-session-store.js` | `02d-session-overrides.js` | backward | `applySessionDesktopToolsOverride`, `applySessionPermissionModeOverride`, `normalizeSessionDesktopTools`, `normalizeSessionPermissionMode`, `sessionDesktopToolsOverrides`, `sessionEngineRouteOverrides`, `sessionEngineRouteScopeOverrides`, `sessionPermissionModeOf`, `sessionPermissionModeOverrides` |
| `02-session-store.js` | `02e-session-engine-route.js` | backward | `inferSessionEngineRoute`, `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig` |
| `02-session-store.js` | `02f-turn-effect-kinds.js` | backward | `ARTIFACT_OUTPUT_PATH_KEYS`, `IRREVERSIBLE_LEDGER_MAX`, `TURN_SUMMARY_COMMAND_TOOLS`, `TURN_SUMMARY_FILE_TOOLS`, `TURN_SUMMARY_KNOWN_TOOLS`, `irreversibleDetail`, `irreversibleToolKind`, `isBridgedWriteTool`, `unprefixedBridgedName`, `unwrapToolInvokeCall` |
| `02-session-store.js` | `03-bridge-guard.js` | forward | `guardFileToolPath`, `isWorkbenchOwnFile`, `normalizeCwd`, `pathWithinRoot`, `realpathForContainment` |
| `02-session-store.js` | `04-desktop-shell.js` | forward | `DesktopShell` |
| `02-session-store.js` | `04-permission-runtime.js` | forward | `activeChildren`, `logEvent`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `stopSession`, `turnSettlers` |
| `02-session-store.js` | `06-provider-engine.js` | forward | `recordEngineTranscript` |
| `02-session-store.js` | `06b-prompt-registry.js` | forward | `PROMPT_PACK_VERSION` |
| `02-session-store.js` | `06f-autonomy-grants.js` | forward | `revokeAllGrants` |
| `02-session-store.js` | `07-autonomy.js` | forward | `activeAgentRuns`, `agentRunDir` |
| `02-session-store.js` | `08-agent-runs.js` | forward | `appendAgentRunEvent`, `bumpRunIntervention`, `listAgentRuns`, `saveAgentRun` |
| `02-session-store.js` | `11-native-tools.js` | forward | `gitReadOnlyGuard`, `runGit` |
| `02-session-store.js` | `13e-pretender-index.js` | forward | `markPretenderIndexDirty` |
| `02d-session-overrides.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES` |
| `02e-session-engine-route.js` | `01f-agent-cli-types.js` | backward | `normalizeAgentCliType` |
| `03-bridge-guard.js` | `00-boot.js` | backward | `MediaImageHooks`, `URL`, `WorkDataRootHooks`, `agentCliHomes`, `cp`, `crypto`, `dataRoot`, `dataRootAliases`, `decodeTextFileBytes`, `fs`, `fsp`, `os`, `path`, `paths`, `samePathKey`, `spawnDetachedChecked` |
| `03-bridge-guard.js` | `01-config.js` | backward | `readConfig`, `spawnProbeAsync` |
| `03-bridge-guard.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `isBatchLauncher` |
| `03-bridge-guard.js` | `02-session-store.js` | backward | `BRIDGED_WRITE_PATH_ARGS`, `collectBridgedWriteTargets`, `journalConfirmAfterImages`, `journalCurrentFileImage`, `journalDir`, `journalPhysicalTarget`, `journalReadBefore`, `journalRecord`, `journalSessionCtx`, `kindForPath`, `reserveWorkspaceJournalFiles`, `sessionHeadIsWorkDataError`, `watchTurnFiles` |
| `03-bridge-guard.js` | `02f-turn-effect-kinds.js` | backward | `bridgedToolMayLeaveFiles`, `unprefixedBridgedName` |
| `03-bridge-guard.js` | `04-permission-runtime.js` | forward | `logEvent`, `mcpDropInDirs`, `toolboxComponentsDir` |
| `03-bridge-guard.js` | `05-claude-engine.js` | forward | `activeOpenAiProvider` |
| `03a-privacy-gateway.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `03a-privacy-gateway.js` | `01m-privacy-regex.js` | backward | `PrivacyRegex` |
| `03aa-thread-workspace.js` | `00-boot.js` | backward | `paths` |
| `04-desktop-shell.js` | `00-boot.js` | backward | `PS_UTF8_OUTPUT_PREAMBLE`, `cp`, `decodeConsoleText`, `fs`, `fsp`, `os`, `path`, `spawnDetachedChecked` |
| `04-desktop-shell.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn` |
| `04-desktop-shell.js` | `04-permission-runtime.js` | backward | `killChildTree` |
| `04-permission-runtime.js` | `00-boot.js` | backward | `DesktopLifetimeHooks`, `OVERLAY_ID`, `SessionExecutionHooks`, `URL`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `cp`, `crypto`, `dataRoot`, `decodeTextFileBytes`, `desktopLifetimeBootstrap`, `ensureDirs`, `externalRoot`, `fs`, `fsp`, `http`, `makeId`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse`, `samePathKey`, `text` |
| `04-permission-runtime.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID`, `isRuyiMcpServerId` |
| `04-permission-runtime.js` | `01-config.js` | backward | `BROWSER_AUTOMATION_MODES`, `atomicWriteJson`, `bridgedEnvKeyStripped`, `configDegraded`, `configMutateChain`, `configReadGeneration`, `configWriteChain`, `desktopMcpDetectionPending`, `detectDesktopMcp`, `ensureDesktopMcpWarm`, `generateMcpConfig`, `mutateConfig`, `normalizeConfig`, `readConfig`, `selectedAgentCli` |
| `04-permission-runtime.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn` |
| `04-permission-runtime.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `04-permission-runtime.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `04-permission-runtime.js` | `02-session-store.js` | backward | `registerIntervention`, `settleIntervention` |
| `04-permission-runtime.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04-permission-runtime.js` | `03c-model-dispatch-context.js` | backward | `ModelDispatchContext` |
| `04-permission-runtime.js` | `05-claude-engine.js` | forward | `collectDisplayUrlRestores`, `maskKey`, `mcpArgsForDisplay`, `restoreExternalMcpServerSecrets`, `sanitizeExternalMcpServer` |
| `04-permission-runtime.js` | `06d-memory-domain.js` | forward | `legacyAccMemoryMigrationComplete` |
| `04-permission-runtime.js` | `13d-core-domain-routes.js` | forward | `decideIntervention` |
| `04-permission-runtime.js` | `13f-native-tool-schemas.js` | forward | `MCP_TOOLS` |
| `04f-toolbox-services.js` | `00-boot.js` | backward | `WorkDataMaintenanceHooks`, `cp`, `http`, `path`, `safeJsonParse` |
| `04f-toolbox-services.js` | `01-config.js` | backward | `mutateConfig`, `readConfig` |
| `04f-toolbox-services.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `enabledToolboxComponents`, `invalidateToolboxCache`, `killChildTree`, `logEvent`, `redact`, `scanToolboxComponents` |
| `04h-provider-http.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04h-provider-http.js` | `03c-model-dispatch-context.js` | backward | `ModelDispatchContext` |
| `04i-provider-anthropic.js` | `04h-provider-http.js` | backward | `providerBaseWithV1` |
| `04i-provider-wire.js` | `04h-provider-http.js` | backward | `providerApiBase`, `providerBaseWithV1`, `providerCompletionUrl`, `providerRequestHeaders`, `providerUploadVideo` |
| `04i-provider-wire.js` | `04i-provider-anthropic.js` | backward | `anthropicApiBase`, `anthropicCacheRetryBodyOn400`, `anthropicMessagesUrl`, `anthropicModelTraits`, `anthropicModelsUrl`, `anthropicRequestHeaders`, `anthropicRetryBodyOn400`, `applyAnthropicEffort`, `applyAnthropicOutputLimit`, `applyAnthropicTemperature`, `applyAnthropicTools`, `createAnthropicStreamDecoder`, `decodeAnthropicCompletion`, `encodeAnthropicMessages`, `encodeAnthropicQuick`, `normalizeAnthropicUsage` |
| `04j-voice-learn.js` | `04j-hanzi-pinyin.js` | backward | `HanziPinyin` |
| `04j-voice-learn.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `04jsa-motion-timing.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jss-motion-phases.js` | `00-boot.js` | backward | `crypto` |
| `04jss-motion-phases.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jt-motion-assessment.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jt-motion-assessment.js` | `04jsa-motion-timing.js` | backward | `RuyiMotionTiming` |
| `04jt-motion-assessment.js` | `04jss-motion-phases.js` | backward | `RuyiMotionPhases` |
| `04ju-hyperlink-catalog.js` | `00-boot.js` | backward | `fsp`, `path`, `runKeyedChain` |
| `04ju-hyperlink-catalog.js` | `01-config.js` | backward | `atomicWriteJson` |
| `04jv-hyperlink-index.js` | `00-boot.js` | backward | `fsp`, `path` |
| `04jy-hyperlink-evidence.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jy-hyperlink-evidence.js` | `04jsa-motion-timing.js` | backward | `RuyiMotionTiming` |
| `04jy-hyperlink-evidence.js` | `04jt-motion-assessment.js` | backward | `RuyiMotionAssessment` |
| `04jya-motion-intent.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jya-motion-intent.js` | `04jy-hyperlink-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jyb-motion-coach.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jyb-motion-coach.js` | `04jss-motion-phases.js` | backward | `RuyiMotionPhases` |
| `04jyb-motion-coach.js` | `04jy-hyperlink-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jyc-motion-set.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jyc-motion-set.js` | `04jy-hyperlink-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jyc-motion-set.js` | `04jya-motion-intent.js` | backward | `RuyiMotionIntent` |
| `04jyd-motion-sequence.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jyd-motion-sequence.js` | `04jya-motion-intent.js` | backward | `RuyiMotionIntent` |
| `04jye-motion-revision.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jye-motion-revision.js` | `04jsa-motion-timing.js` | backward | `RuyiMotionTiming` |
| `04jye-motion-revision.js` | `04jy-hyperlink-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jye-motion-revision.js` | `04jya-motion-intent.js` | backward | `RuyiMotionIntent` |
| `04jye-motion-revision.js` | `04jyd-motion-sequence.js` | backward | `RuyiMotionSequence` |
| `04jyf-motion-costs.js` | `04jss-motion-phases.js` | backward | `RuyiMotionPhases` |
| `04jyz-hyperlink-brief.js` | `00-boot.js` | backward | `fsp`, `path`, `runKeyedChain` |
| `04jyz-hyperlink-brief.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jyz-hyperlink-brief.js` | `04jss-motion-phases.js` | backward | `RuyiMotionPhases` |
| `04jyz-hyperlink-brief.js` | `04jt-motion-assessment.js` | backward | `RuyiMotionAssessment` |
| `04jyz-hyperlink-brief.js` | `04jy-hyperlink-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jyz-hyperlink-brief.js` | `04jya-motion-intent.js` | backward | `RuyiMotionIntent` |
| `04jyz-hyperlink-brief.js` | `04jyc-motion-set.js` | backward | `RuyiMotionSet` |
| `04jyz-hyperlink-brief.js` | `04jyd-motion-sequence.js` | backward | `RuyiMotionSequence` |
| `04jyz-hyperlink-brief.js` | `04jye-motion-revision.js` | backward | `RuyiMotionRevision` |
| `04jyz-hyperlink-brief.js` | `04jyf-motion-costs.js` | backward | `RuyiMotionCosts` |
| `04jz-hyperlink-plans.js` | `00-boot.js` | backward | `fsp`, `path` |
| `04jz-hyperlink-plans.js` | `01-config.js` | backward | `atomicWriteJson` |
| `04jz-hyperlink-plans.js` | `04jy-hyperlink-evidence.js` | backward | `RuyiMotionEvidence` |
| `04k-hyperlink.js` | `00-boot.js` | backward | `RuyiHyperLink`, `crypto`, `fsp`, `path`, `paths`, `runKeyedChain` |
| `04k-hyperlink.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig` |
| `04k-hyperlink.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04k-hyperlink.js` | `04-permission-runtime.js` | backward | `enabledToolboxComponents`, `mcpClientFingerprints`, `mcpClients`, `mcpEntryFingerprint`, `mcpToolAllowed`, `resolveExternalMcpServers` |
| `04k-hyperlink.js` | `04jsa-motion-timing.js` | backward | `RuyiMotionTiming` |
| `04k-hyperlink.js` | `04jt-motion-assessment.js` | backward | `RuyiMotionAssessment` |
| `04k-hyperlink.js` | `04ju-hyperlink-catalog.js` | backward | `createHyperLinkCatalog` |
| `04k-hyperlink.js` | `04jv-hyperlink-index.js` | backward | `HyperLinkIndex` |
| `04k-hyperlink.js` | `04jw-hyperlink-transfer.js` | backward | `createHyperLinkTransfer`, `hyperlinkPreviewMatches` |
| `04k-hyperlink.js` | `04jx-hyperlink-sync.js` | backward | `hyperlinkAlignment`, `hyperlinkCuePlan`, `hyperlinkWaveform` |
| `04k-hyperlink.js` | `04jy-hyperlink-evidence.js` | backward | `RuyiMotionEvidence` |
| `04k-hyperlink.js` | `04jyb-motion-coach.js` | backward | `RuyiMotionCoach` |
| `04k-hyperlink.js` | `04jyc-motion-set.js` | backward | `RuyiMotionSet` |
| `04k-hyperlink.js` | `04jyd-motion-sequence.js` | backward | `RuyiMotionSequence` |
| `04k-hyperlink.js` | `04jye-motion-revision.js` | backward | `RuyiMotionRevision` |
| `04k-hyperlink.js` | `04jyz-hyperlink-brief.js` | backward | `RuyiMotionBrief` |
| `04k-hyperlink.js` | `04jz-hyperlink-plans.js` | backward | `createHyperLinkPlanner`, `hyperlinkAffectedBranches` |
| `05-claude-engine.js` | `00-boot.js` | backward | `DeliveryHooks`, `EventStreamHooks`, `InternalMcpHooks`, `MemoryCliHooks`, `ObservationRecoveryHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SemanticFailurePolicy`, `SessionExecutionHooks`, `ThreadWorkspace`, `URL`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `appendUsageLedger`, `claudeCostFields`, `computeProviderCost`, `cp`, `createCappedDiagnosticText`, `createNdjsonLineFeeder`, `crypto`, `dataRoot`, `fsp`, `normalizePricing`, `nowIso`, `path`, `paths`, `runKeyedChain`, `safeJsonParse` |
| `05-claude-engine.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_CLI_TOOL_PREFIX` |
| `05-claude-engine.js` | `01-config.js` | backward | `agentCliLauncherUsable`, `atomicWriteJson`, `buildUserEnvelope`, `decodeClaudeCliText`, `effectiveAnthropicEnv`, `generateSessionMcpConfig`, `isAskUserTool`, `normalizeVisionHistoryBudgetMiB`, `prepareAgentCliSpawn`, `readConfig`, `selectedAgentCli`, `syncMcpServersToKimi`, `writeToChild` |
| `05-claude-engine.js` | `01d-win-cmdline.js` | backward | `CMD_EXE_LINE_LIMIT`, `CMD_LINE_QUOTE_MARGIN`, `cmdLineBudgetFor`, `cmdLineBudgetSeam`, `isBatchLauncher`, `quoteWinArg`, `spawnCmdLineLength` |
| `05-claude-engine.js` | `01e-permission-modes.js` | backward | `CLAUDE_PERMISSION_MODE_MAP` |
| `05-claude-engine.js` | `01f-agent-cli-types.js` | backward | `normalizeAgentCliType` |
| `05-claude-engine.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `05-claude-engine.js` | `02-session-store.js` | backward | `buildTurnSummary`, `bumpMissionChangeSeq`, `captureWorkspaceTurnBaseline`, `finalizeMissionAfterTurn`, `isUntitledSessionTitle`, `loadSession`, `mergeMissionBeforeSave`, `reconcileWorkspaceTurnBaseline`, `saveSession`, `saveTurnFinalSession`, `sessionAutoSummary`, `sessionAutoTitle`, `turnJournalEntries`, `watchTurnFiles` |
| `05-claude-engine.js` | `02c-turn-segments.js` | backward | `createTurnSegmentBuilder` |
| `05-claude-engine.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf` |
| `05-claude-engine.js` | `03-bridge-guard.js` | backward | `buildAttachmentPrompt`, `buildDeliveryRevisionPrompt`, `cwdWarning`, `normalizeCwd`, `stewardAssignmentReceipt` |
| `05-claude-engine.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `05-claude-engine.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `activeChildren`, `appendLiveTail`, `assertSessionExecutionOwner`, `buildClaudeRecoveryHistory`, `claudeProviderTailSince`, `claudeResumeRouteKey`, `clearPendingPermissions`, `clearPendingQuestions`, `formatQuestionGuidance`, `hasPendingPermissionForSession`, `hasPendingQuestionForSession`, `installActiveChildEventFanout`, `isClaudeResumeMissingError`, `killChildTree`, `lastAssistantEngine`, `lastSuccessfulClaudeModel`, `logEvent`, `nativeClaudeAgentResultInfo`, `parseClaudeEvent`, `parseKimiStreamJsonEvent`, `permissionWaitMs`, `redact`, `registerSessionExecutionChild`, `registerUserQuestion`, `revalidateSessionExecutionPermission`, `safeUrlForDisplay`, `sameClaudeResumeCwd`, `stopSession`, `turnSettlers` |
| `05-claude-engine.js` | `04h-provider-http.js` | backward | `providerBaseWithV1`, `providerPostJsonOnce` |
| `05-claude-engine.js` | `04i-provider-anthropic.js` | backward | `normalizeAnthropicAuth`, `normalizeAnthropicFallbacks`, `normalizeAnthropicThinking` |
| `05-claude-engine.js` | `04i-provider-wire.js` | backward | `normalizeProviderApiStyle`, `providerReasoningEffort`, `providerWireProtocol` |
| `05-claude-engine.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `05-claude-engine.js` | `05b-kimi-bridge.js` | forward | `applyKimiStatusToSession`, `kimiContextWindow`, `kimiSessionStatus`, `kimiUsageFromStatus`, `maybeAutoCompactAgentSession`, `runKimiAcpTurnPrepared`, `runKimiCompact`, `syncKimiSessionUsage`, `syncKimiTurnPreferences`, `watchKimiWire` |
| `05-claude-engine.js` | `06-provider-engine.js` | forward | `appendMemorySection`, `appendTurnPolicies`, `buildBrowserAutomationHint`, `buildPlaybookIndexSection`, `buildPromptTaskContext`, `buildSkillsPromptSection`, `buildToolCustomizationHint`, `engineTranscriptCwd`, `evalPlaybookAvailability`, `fenceSafeSlice`, `getCapabilities`, `loadAllPlaybooks`, `peekCapabilities`, `resolveEngineEnvBrief`, `softwareEngineeringTaskProfile` |
| `05-claude-engine.js` | `06b-prompt-registry.js` | forward | `PROMPT_PACK_VERSION`, `getPromptPack` |
| `05-claude-engine.js` | `06c-agent-loop-hooks.js` | forward | `AgentLoopHooks` |
| `05-claude-engine.js` | `06d-memory-domain.js` | forward | `buildMemoryCheckPrompt`, `buildMemoryConflictMap`, `buildMemoryPromptSection`, `filterMemoryForNativeCli`, `memoryGlobalDir`, `memoryProjectDir`, `resolveMemoryPreflight` |
| `05-claude-engine.js` | `06e-mission-domain.js` | forward | `buildMissionPromptSection` |
| `05-claude-engine.js` | `07-autonomy.js` | forward | `buildClaudeAgentDefinitions`, `classifyToolPacks` |
| `05-claude-engine.js` | `08-agent-runs.js` | forward | `buildOrchestrateHint`, `getAgentWorkflows` |
| `05-claude-engine.js` | `12-tool-dispatch.js` | forward | `effectiveSkillSelection`, `resolveEnabledSkillEntries` |
| `05-claude-engine.js` | `13-http-router.js` | forward | `buildModelHint`, `discoverKimiModels`, `discoverModels`, `kimiModelList`, `offlineModelList` |
| `05b-kimi-bridge.js` | `00-boot.js` | backward | `InternalMcpHooks`, `MAX_BODY_BYTES`, `MemoryCliHooks`, `RUYI_EVENTS`, `SessionExecutionHooks`, `StringDecoder`, `ThreadWorkspace`, `URL`, `WorkDataMaintenanceHooks`, `cp`, `createCappedDiagnosticText`, `createNdjsonLineFeeder`, `dataRoot`, `externalRoot`, `fs`, `fsp`, `http`, `makeId`, `nowIso`, `os`, `path`, `pathToFileURL`, `paths`, `safeJsonParse`, `spawnDetachedChecked`, `text` |
| `05b-kimi-bridge.js` | `01-config.js` | backward | `RUNTIME`, `agentCliLauncherUsable`, `decodeClaudeCliText`, `prepareAgentCliSpawn`, `readConfig`, `selectedAgentCli`, `syncMcpServersToKimi` |
| `05b-kimi-bridge.js` | `02-session-store.js` | backward | `buildTurnSummary`, `bumpMissionChangeSeq`, `captureWorkspaceTurnBaseline`, `finalizeMissionAfterTurn`, `isUntitledSessionTitle`, `loadSession`, `mergeMissionBeforeSave`, `mutateSession`, `normalizeTodoItems`, `reconcileWorkspaceTurnBaseline`, `saveSession`, `saveTurnFinalSession`, `sessionAutoSummary`, `sessionAutoTitle`, `turnJournalEntries`, `watchTurnFiles` |
| `05b-kimi-bridge.js` | `03-bridge-guard.js` | backward | `buildOpenSpawn`, `cwdWarning`, `fileAllowedRoots`, `guardFileToolPath`, `guardWorkspaceExecute`, `normalizeCwd`, `pathWithinRoot`, `realpathForContainment`, `workspaceWriteRoots` |
| `05b-kimi-bridge.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `05b-kimi-bridge.js` | `04-permission-runtime.js` | backward | `activeChildren`, `assertSessionExecutionOwner`, `clearPendingPermissions`, `clearPendingPlans`, `clearPendingQuestions`, `hasPendingPermissionForSession`, `killChildTree`, `logEvent`, `permissionWaitMs`, `redact`, `registerSessionExecutionChild`, `requestUserQuestion`, `runAutomaticInterventionDecision`, `stopSession` |
| `05b-kimi-bridge.js` | `05c-kimi-search-policy.js` | forward | `KIMI_ACP_SEARCH_BLOCKED_ENV_RE`, `classifyKimiAcpReadonlySearch` |
| `05b-kimi-bridge.js` | `05d-kimi-prompt-parts.js` | forward | `buildKimiAcpPromptParts` |
| `05b-kimi-bridge.js` | `06-provider-engine.js` | forward | `softwareEngineeringTaskProfile` |
| `05b-kimi-bridge.js` | `06c-agent-loop-hooks.js` | forward | `AgentLoopHooks` |
| `05b-kimi-bridge.js` | `07-autonomy.js` | forward | `requestNativePermission` |
| `05b-kimi-bridge.js` | `10-context-governance.js` | forward | `agentConversationContextMeta`, `lastSessionContextTokens`, `runAgentExternalCompact`, `upsertCompactMarker` |
| `05b-kimi-bridge.js` | `12-tool-dispatch.js` | forward | `toolCall` |
| `05b-kimi-bridge.js` | `13-http-router.js` | forward | `discoverKimiModels` |
| `05c-kimi-search-policy.js` | `00-boot.js` | backward | `WorkDataRootHooks`, `appRoot`, `dataRoot`, `fsp`, `os`, `path` |
| `05c-kimi-search-policy.js` | `03-bridge-guard.js` | backward | `fileAllowedRoots`, `guardFileToolPath`, `isSensitiveDataPath`, `pathWithinRoot`, `realpathForContainment` |
| `05d-kimi-prompt-parts.js` | `00-boot.js` | backward | `fsp`, `path` |
| `05d-kimi-prompt-parts.js` | `03-bridge-guard.js` | backward | `guardFileToolPath`, `realpathForContainment` |
| `06-provider-engine.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `APP_NAME`, `DEFAULT_PORT`, `EventStreamHooks`, `OVERLAY_ID`, `RUYI_EVENTS`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `computeProviderCost`, `cp`, `crypto`, `dataRoot`, `externalRoot`, `fsp`, `isPkg`, `neutralizeFenceTag`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse` |
| `06-provider-engine.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_CLI_TOOL_PREFIX` |
| `06-provider-engine.js` | `01-config.js` | backward | `RUNTIME`, `atomicWriteJson`, `desktopMcpDetectionPending`, `ensureDesktopMcpWarm`, `readConfig`, `safeSessionId` |
| `06-provider-engine.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES` |
| `06-provider-engine.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_DEFAULT_TYPE`, `isAgentCliType` |
| `06-provider-engine.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `06-provider-engine.js` | `02-session-store.js` | backward | `SESSION_BRIEF_GIST_CHARS`, `SESSION_BRIEF_TITLE_CHARS`, `SESSION_INDEX_FILE`, `loadSession`, `readSessionHeadResilient`, `sessionTextPrefix`, `sessionTitleOverrides`, `updateSessionMeta` |
| `06-provider-engine.js` | `03-bridge-guard.js` | backward | `_gitCliProbe`, `existsExecutableAsync`, `probeGitCliAsync` |
| `06-provider-engine.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06-provider-engine.js` | `04-permission-runtime.js` | backward | `activeChildren`, `auditLogError`, `collectBridgedTools`, `enabledToolboxComponents`, `flushWorkbenchLogs`, `logEvent`, `mcpClientFailures`, `mcpClientPending`, `mcpClients`, `mcpStartingClients`, `readWorkbenchLogFile`, `redact`, `resolveExternalMcpServers`, `sanitizeServerId`, `turnSettlers`, `workbenchAuditJournal` |
| `06-provider-engine.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerBaseWithV1`, `providerPostJsonOnce` |
| `06-provider-engine.js` | `04i-provider-wire.js` | backward | `applyProviderReasoningEffort`, `normalizeProviderApiStyle`, `providerWireProtocol` |
| `06-provider-engine.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `agentCliAdapter` |
| `06-provider-engine.js` | `06b-prompt-registry.js` | forward | `PROMPT_EN`, `getPromptPack` |
| `06-provider-engine.js` | `06d-memory-domain.js` | forward | `buildMemoryCheckPrompt`, `buildMemoryPromptSection` |
| `06-provider-engine.js` | `06e-mission-domain.js` | forward | `buildMissionPromptSection` |
| `06-provider-engine.js` | `07-autonomy.js` | forward | `toolPackForName` |
| `06-provider-engine.js` | `11-native-tools.js` | forward | `probeRgAsync` |
| `06b-prompt-registry.js` | `00-boot.js` | backward | `text` |
| `06c-agent-loop-hooks.js` | `00-boot.js` | backward | `makeId` |
| `06c-agent-loop-hooks.js` | `04-permission-runtime.js` | backward | `logEvent`, `redact` |
| `06d-memory-domain.js` | `00-boot.js` | backward | `MemoryCliHooks`, `MemorySemanticHooks`, `SKILL_ID_RE`, `WorkDataRootHooks`, `agentCliHomes`, `apiFailure`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `computeProviderCost`, `crypto`, `fsp`, `json`, `makeId`, `neutralizeFenceTag`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `tildePath` |
| `06d-memory-domain.js` | `01-config.js` | backward | `DurableJsonStore`, `atomicWriteJson`, `configFileStamp`, `configReadGeneration`, `readConfig`, `safeSessionId` |
| `06d-memory-domain.js` | `01c-runtime-flags.js` | backward | `coreMemoryCharBudget`, `coreMemoryMaxItems`, `memoryFixedSelectionMax`, `memoryIndexCharCap`, `memoryRelevanceMax`, `memoryVectorRecallEnabled` |
| `06d-memory-domain.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `06d-memory-domain.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `loadSession`, `normalizeSession`, `readCommittedSessionMessageTail`, `readSessionRouteHead`, `sessionObjectIsStale` |
| `06d-memory-domain.js` | `03-bridge-guard.js` | backward | `normalizeCwd` |
| `06d-memory-domain.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06d-memory-domain.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `revalidateSessionExecutionPermission` |
| `06d-memory-domain.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider` |
| `06d-memory-domain.js` | `06-provider-engine.js` | backward | `providerRawCompletion` |
| `06d-memory-domain.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `06d-memory-domain.js` | `06h-retrieval-index.js` | backward | `createRetrievalCorpusCache`, `rankRetrievalCorpus`, `reciprocalRankFusion` |
| `06d-memory-domain.js` | `12-tool-dispatch.js` | forward | `firstParaDesc`, `parseFrontmatter` |
| `06e-mission-domain.js` | `00-boot.js` | backward | `neutralizeFenceTag`, `nowIso` |
| `06e-mission-domain.js` | `02-session-store.js` | backward | `MISSION_MAX_TEXT`, `MISSION_STALL_LIMIT`, `evaluateMissionCheck`, `maybeFinalizeMission`, `missionProgressDigest`, `recordMissionCheckResult`, `saveSession`, `sessionObjectIsStale` |
| `06e-mission-domain.js` | `03-bridge-guard.js` | backward | `normalizeCwd` |
| `06e-mission-domain.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `06e-mission-domain.js` | `06b-prompt-registry.js` | backward | `PROMPT_EN`, `getPromptPack` |
| `06f-autonomy-grants.js` | `00-boot.js` | backward | `fsp`, `hashArgs`, `makeId`, `path` |
| `06f-autonomy-grants.js` | `03-bridge-guard.js` | backward | `AUTOEXEC_DENYLIST`, `isSensitiveDataPath`, `normalizeCwd`, `pathWithinRoot` |
| `06f-autonomy-grants.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `06f-autonomy-grants.js` | `07-autonomy.js` | forward | `NATIVE_TOOL_TIER`, `nativeToolTier` |
| `06f-autonomy-grants.js` | `11-native-tools.js` | forward | `globToRegExp` |
| `06g-resource-leases.js` | `00-boot.js` | backward | `crypto`, `fsp`, `makeId`, `nowIso`, `path`, `paths` |
| `06g-resource-leases.js` | `02-session-store.js` | backward | `collectBridgedWriteTargets` |
| `06g-resource-leases.js` | `02f-turn-effect-kinds.js` | backward | `bridgedCallOutsideFolder`, `unwrapToolInvokeCall` |
| `06g-resource-leases.js` | `03-bridge-guard.js` | backward | `pathWithinRoot`, `workspaceChangeDisplayPath` |
| `06g-resource-leases.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06ha-semantic-retrieval.js` | `06h9-semantic-policy.js` | backward | `SemanticOriginalWindows` |
| `06ha-semantic-retrieval.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `06hc-memory-semantic.js` | `00-boot.js` | backward | `MemorySemanticHooks`, `SemanticFailurePolicy`, `SemanticRuntimeHooks`, `crypto` |
| `06hc-memory-semantic.js` | `01-config.js` | backward | `readConfig` |
| `06hc-memory-semantic.js` | `01c-runtime-flags.js` | backward | `MEMORY_SEND_SEMANTIC_BUDGET_MAX_MS`, `MEMORY_SEND_SEMANTIC_BUDGET_MS`, `MEMORY_SEND_SEMANTIC_OVERHEAD_MS`, `memoryAutoSemanticAdditionsEnabled`, `memoryVectorRecallEnabled` |
| `06hc-memory-semantic.js` | `06d-memory-domain.js` | backward | `loadMemoryRegistry`, `memoryBodyAuthority`, `memoryEntriesUnchanged`, `memoryExplicitRetrievalText`, `memoryIsExpired`, `memoryRetrievalKey`, `memoryRetrievalText`, `memorySemanticBudgetSafe`, `memorySnapshotToken`, `memoryStatBaseline`, `projectKeyForCwd`, `rankMemoriesForRecallDetailed`, `rankRelevantMemoriesScored`, `resolveCoreMemoryState` |
| `06hc-memory-semantic.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `06hc-memory-semantic.js` | `06ha-semantic-retrieval.js` | backward | `SemanticAdmissionRequest`, `SemanticPolicyConsumers`, `SemanticRetrieval` |
| `06hc-memory-semantic.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `06i-steward-core.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06k-config-patch.js` | `00-boot.js` | backward | `URL`, `fsp`, `os`, `path`, `paths` |
| `06k-config-patch.js` | `01-config.js` | backward | `ConfigPatchHooks`, `generateMcpConfig`, `invalidateAgentCliPathCaches`, `mutateConfig`, `normalizeConfig`, `syncAgentCliMcpManifests`, `syncAgentRolesToClaude`, `syncClaudeCliSettings`, `syncMcpServersToClaude` |
| `06k-config-patch.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES_REQUIRING_CONFIRM` |
| `06k-config-patch.js` | `02-session-store.js` | backward | `rememberLastUsedEngineRouteInConfig` |
| `06k-config-patch.js` | `02e-session-engine-route.js` | backward | `sessionEngineRouteFromConfig` |
| `06k-config-patch.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `invalidateMcpRuntime`, `logEvent` |
| `06k-config-patch.js` | `05-claude-engine.js` | backward | `maskedSecretConflictMessage`, `maskedSecretConflicts`, `sanitizeProvider`, `unmaskSecrets` |
| `06k-config-patch.js` | `06i-steward-core.js` | backward | `StewardHooks`, `stewardChatCapableProvider` |
| `06y-tool-directory.js` | `02f-turn-effect-kinds.js` | backward | `toolInvokeInnerEnvelope` |
| `06y-tool-directory.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `07-autonomy.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `EventStreamHooks`, `InternalMcpHooks`, `MemoryCliHooks`, `TOOL_TIER_RANK`, `URL`, `apiFailure`, `appendUsageLedger`, `claudeCostFields`, `cp`, `createNdjsonLineFeeder`, `crypto`, `fs`, `fsp`, `makeId`, `nowIso`, `path`, `paths`, `safeJsonParse`, `text` |
| `07-autonomy.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID` |
| `07-autonomy.js` | `01-config.js` | backward | `atomicWriteJson`, `bootCliPathProbesPending`, `buildUserEnvelope`, `decodeClaudeCliText`, `detectClaudePath`, `effectiveAnthropicEnv`, `generateAgentNodeMcpConfig`, `readConfig`, `resolveClaudeLauncher`, `safeSessionId`, `waitForBootCliPathProbes` |
| `07-autonomy.js` | `01c-runtime-flags.js` | backward | `appendOnlyToolSchemasEnabled`, `observationRecallEnabled` |
| `07-autonomy.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `cmdLineBudgetFor`, `spawnCmdLineLength` |
| `07-autonomy.js` | `01e-permission-modes.js` | backward | `BUILTIN_AGENT_ROLES`, `CLAUDE_PERMISSION_MODE_MAP`, `annotateAgentRoleEffective`, `clampAgentRoleToParent`, `explicitAgentRoleBudget`, `mergeAgentRole`, `normalizeAgentRole` |
| `07-autonomy.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `07-autonomy.js` | `02-session-store.js` | backward | `BRIDGED_WRITE_PATH_ARGS`, `registerIntervention`, `repairProviderHistoryPairing`, `repairProviderHistoryToolArgs`, `saveSession`, `settleIntervention` |
| `07-autonomy.js` | `02f-turn-effect-kinds.js` | backward | `unprefixedBridgedName`, `unwrapToolInvokeCall` |
| `07-autonomy.js` | `03-bridge-guard.js` | backward | `buildAttachmentPrompt`, `existsExecutableAsync`, `normalizeCwd`, `pathWithinRoot` |
| `07-autonomy.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `07-autonomy.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `PermissionWaitHooks`, `assertSessionExecutionOwner`, `captureInterventionConsumer`, `enabledToolboxComponents`, `killChildTree`, `logEvent`, `parseClaudeEvent`, `pendingPermissions`, `pendingPlans`, `promptWaitMs`, `redact`, `registerInterventionConsumer`, `resolveBridge`, `revalidateSessionExecutionPermission`, `runAutomaticInterventionDecision` |
| `07-autonomy.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `07-autonomy.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerConnectionReset`, `providerModelPostOnce`, `providerRetryAfterMs`, `providerScrubSecrets`, `providerThrownErrorText`, `withTransientRetry` |
| `07-autonomy.js` | `04i-provider-wire.js` | backward | `ProviderWireHooks`, `providerWireProtocol`, `providerWireProtocolForBody` |
| `07-autonomy.js` | `06-provider-engine.js` | backward | `appendResponseLanguagePolicy`, `toolRequirementsMet` |
| `07-autonomy.js` | `06i-steward-core.js` | backward | `isStewardToolName`, `stewardAutoAskIndirect`, `stewardAutoAskScanIncomplete`, `stewardAutoAskSensitiveKind`, `stewardPaidSubmissionReason`, `stewardToolPermanentlyExempt` |
| `07-autonomy.js` | `06y-tool-directory.js` | backward | `TOOL_CALL_NAME`, `TOOL_CALL_SETTLE_USES`, `TOOL_LOAD_CHEAP_TOKENS`, `TOOL_OPEN_MAX`, `TOOL_OPEN_NAME`, `TOOL_PACK_FRONT`, `refusedServersText`, `resolveToolName`, `toolDirectoryMetaSchemas`, `toolDirectoryText`, `toolOpenEntry`, `toolShortName`, `toolsNamedByWords` |
| `07-autonomy.js` | `08-agent-runs.js` | forward | `saveAgentRun` |
| `07-autonomy.js` | `09d-token-estimation.js` | forward | `estimateTextTokensMemo` |
| `07-autonomy.js` | `10-context-governance.js` | forward | `CONTEXT_OVERFLOW_PATTERNS`, `cacheContextLength`, `cachedContextLength`, `extractContextLength`, `isContextOverflowError` |
| `07-autonomy.js` | `13f-native-tool-schemas.js` | forward | `MCP_TOOLS`, `PROVIDER_SESSION_TOOL_SCHEMAS` |
| `08-agent-runs.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `EventStreamHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SubAgentMemoryHooks`, `TOOL_TIER_RANK`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `computeProviderCost`, `crypto`, `fsp`, `makeId`, `nowIso`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `samePathKey`, `zlib` |
| `08-agent-runs.js` | `01-config.js` | backward | `atomicWriteJson`, `providerVisionHistoryBudgetBytes`, `readConfig`, `readFileTail`, `safeSessionId` |
| `08-agent-runs.js` | `01c-runtime-flags.js` | backward | `estimateBucketsEnabled` |
| `08-agent-runs.js` | `01e-permission-modes.js` | backward | `clampAgentRoleToParent`, `explicitAgentRoleBudget`, `resolvePermissionMode` |
| `08-agent-runs.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `08-agent-runs.js` | `01q-work-data-records.js` | backward | `WorkDataRecords` |
| `08-agent-runs.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `08-agent-runs.js` | `02-session-store.js` | backward | `MISSION_STALL_SIGNAL_WINDOW_MS`, `bridgedWriteRelativePathArg`, `isProviderToolArgsObject`, `missionSignalThrottleAllow`, `providerHistoryToolCalls`, `readInterventions`, `readSessionHeadResilient`, `registerIntervention`, `registerWorkspaceAttribution`, `sessionAssociatedSaveIsTombstoned`, `settleIntervention` |
| `08-agent-runs.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride`, `liveSessionPermissionMode`, `sessionDesktopToolsOf` |
| `08-agent-runs.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs`, `unwrapToolInvokeCall` |
| `08-agent-runs.js` | `03-bridge-guard.js` | backward | `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `guardWorkspacePath`, `journalBridgedWrite`, `normalizeCwd`, `pathWithinRoot`, `preflightWriteBoundary`, `privacyMapBounded`, `workspaceChangeDisplayPath` |
| `08-agent-runs.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `08-agent-runs.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `bridgedServerUnavailableMessage`, `collectBridgedTools`, `getBridgedClient`, `logEvent`, `pendingPermissions`, `permissionWaitMs`, `recordThreadResource`, `redact`, `resolveBridge`, `runAutomaticInterventionDecision`, `sessionBridgedCatalog`, `threadResourceInstruction` |
| `08-agent-runs.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `08-agent-runs.js` | `04h-provider-http.js` | backward | `providerBaseWithV1`, `providerCallIsTransient`, `withTransientRetry` |
| `08-agent-runs.js` | `04i-provider-wire.js` | backward | `applyProviderReasoningEffort`, `providerServerSearchCard`, `providerWireOutputLimited`, `providerWireProtocol` |
| `08-agent-runs.js` | `05-claude-engine.js` | backward | `resolveProvider` |
| `08-agent-runs.js` | `06-provider-engine.js` | backward | `TOOL_ITERATION_BUDGETS`, `appendResponseLanguagePolicy`, `buildModelExecutionFacts`, `buildProviderSystemPrompt`, `createToolIterationTracker`, `getCapabilities`, `readProjectMemory`, `resolveToolIterationBudget`, `resultFingerprint` |
| `08-agent-runs.js` | `06g-resource-leases.js` | backward | `acquireResourceLease`, `acquireToolResourceLease`, `inferToolResources`, `normalizeAgentResource`, `normalizeAgentResources`, `releaseResourceLease`, `workflowNodeResourceSpecs` |
| `08-agent-runs.js` | `06i-steward-core.js` | backward | `stewardAutoAskReason`, `stewardRunIncomplete` |
| `08-agent-runs.js` | `06y-tool-directory.js` | backward | `TOOL_CALL_NAME`, `TOOL_LOAD_CHEAP_TOKENS`, `TOOL_OPEN_NAME`, `ToolDirectoryHooks`, `finishToolCall`, `helperToolLoading`, `routeToolCall`, `toolCallEnvelope`, `unresolvedToolCall`, `wireToolCall` |
| `08-agent-runs.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `LOOP_GUARD_LIMITS`, `MAIL_QUEUE_MAX`, `MEMORY_WRITE_TOOL_NAMES`, `activeAgentRuns`, `agentRunDir`, `agentRunFile`, `agentRunSnapshotStamp`, `agentRunSnapshotStore`, `agentRunWriteChains`, `bridgedToolTier`, `buildOpenAiTools`, `dropPolicyDisabledBridgedTools`, `fetchOpenAiModels`, `loopAbortExempt`, `loopRlinkResume`, `loopRlinkWaited`, `loopWarnOnly`, `nativeToolGate`, `nativeToolTier`, `neutralizeInjectedPrefixes`, `openAiStreamOnce`, `readAgentRunSnapshot`, `requestNativePermission`, `runClaudeSubAgentOnce`, `toolDisabledByPolicy`, `toolDisabledResult`, `webPayloadReason` |
| `08-agent-runs.js` | `09-workflow.js` | forward | `launchPersistedAgentRun` |
| `08-agent-runs.js` | `09d-token-estimation.js` | forward | `estimateContentTokens`, `estimateHistoryTokens`, `setEstimateBucketsV1` |
| `08-agent-runs.js` | `10-context-governance.js` | forward | `TOOL_RESULT_CAP`, `ToolPreparedMedia`, `appendPromptToLastUserMessage`, `boundToolResultForDisplay`, `calibratedEstimate`, `compactionRefetchRefusal`, `compactionRefetchWarning`, `contextRecoveryReason`, `createCompactionRefetchGuard`, `encodeModelToolResult`, `isContextOverflowError`, `maybeCompactSubHistory`, `modelTextReadMax`, `noteWindowOvershoot`, `providerConversationContextWindow`, `recordCompactUsage`, `refreshLocalContextProbe`, `runForcedOverflowCompaction`, `toolResultCharCap`, `writeHistorySnapshot` |
| `08-agent-runs.js` | `11-native-tools.js` | forward | `httpGetGuarded`, `ssrfCheck` |
| `08-agent-runs.js` | `12-tool-dispatch.js` | forward | `resolveEnabledSkillEntries`, `toolCall`, `toolFailureResult` |
| `08-agent-runs.js` | `13-http-router.js` | forward | `resolveNodeModel` |
| `08-agent-runs.js` | `13e-pretender-index.js` | forward | `markPretenderIndexDirty` |
| `09-workflow.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `DeliveryHooks`, `EventStreamHooks`, `MemoryCliHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SubAgentMemoryHooks`, `TOOL_TIER_RANK`, `ThreadRelayHooks`, `ThreadWorkspace`, `WorkDataMaintenanceHooks`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `computeProviderCost`, `crypto`, `fsp`, `localTurnTimeParts`, `makeId`, `neutralizeFenceTag`, `nowIso` |
| `09-workflow.js` | `01-config.js` | backward | `buildClaudeCliEnv`, `endProvisionalCliPaths`, `providerVisionHistoryBudgetBytes`, `readConfig`, `safeSessionId` |
| `09-workflow.js` | `01c-runtime-flags.js` | backward | `budgetGuardDecision`, `budgetGuardEnabled`, `budgetGuardTurnTokens`, `budgetGuardWarnRatio`, `estimateBucketsEnabled`, `sessionNotesInjectEnabled`, `toolByteBudgetShadowBytes`, `toolTimeBudgetEnabled`, `toolTimeBudgetHardMs`, `toolTimeBudgetShadowEnabled`, `toolTimeBudgetWarnMs`, `volatileTailLayoutEnabled` |
| `09-workflow.js` | `01e-permission-modes.js` | backward | `AGENT_ROLE_MODE_RANK`, `agentRoleIsUntrusted`, `agentRoleParentMode`, `clampAgentRoleToParent`, `resolvePermissionMode` |
| `09-workflow.js` | `02-session-store.js` | backward | `applyMissionUpdate`, `bridgedWriteRelativePathArg`, `buildTurnSummary`, `bumpMissionChangeSeq`, `captureWorkspaceTurnBaseline`, `finalizeMissionAfterTurn`, `isProviderToolArgsObject`, `isUntitledSessionTitle`, `journalRevertNoticesAck`, `journalRevertNoticesPeek`, `loadSession`, `mergeMissionBeforeSave`, `mutateSession`, `normalizeMetaToolArgs`, `normalizeTodoItems`, `providerHistoryToolCalls`, `readSessionNotes`, `readSessionScratchpad`, `reconcileWorkspaceTurnBaseline`, `recordMissionBudgetTrippedChange`, `recordMissionStalledChange`, `registerIntervention`, `repairProviderHistoryPairing`, `repairProviderHistoryToolArgs`, `saveSession`, `saveTurnFinalSession`, `sessionAutoSummary`, `sessionAutoTitle`, `sessionHeadIsWorkDataError`, `sessionSaveIsTombstoned`, `settleIntervention`, `turnEffectsApplied`, `turnJournalEntries` |
| `09-workflow.js` | `02c-turn-segments.js` | backward | `createTurnSegmentBuilder` |
| `09-workflow.js` | `02d-session-overrides.js` | backward | `liveSessionPermissionMode`, `sessionDesktopToolsOf` |
| `09-workflow.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs`, `toolInvokeEnvelopeRepair`, `unwrapToolInvokeCall` |
| `09-workflow.js` | `03-bridge-guard.js` | backward | `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `buildAttachmentPrompt`, `buildDeliveryRevisionPrompt`, `cwdWarning`, `journalBridgedWrite`, `normalizeCwd`, `preflightWriteBoundary`, `privacyMapBounded`, `realpathForContainment`, `stewardAssignmentReceipt` |
| `09-workflow.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `09-workflow.js` | `03c-model-dispatch-context.js` | backward | `ModelDispatchContext` |
| `09-workflow.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `activeChildren`, `appendLiveTail`, `assertSessionExecutionOwner`, `bridgedServerUnavailableMessage`, `clearPendingPermissions`, `clearPendingPlans`, `clearPendingQuestions`, `collectBridgedToolsForTurn`, `getBridgedClient`, `hasPendingPermissionForSession`, `hasPendingQuestionForSession`, `installActiveChildEventFanout`, `lastAssistantEngine`, `logEvent`, `otherTurnsInFolder`, `pendingThreadResources`, `permissionWaitMs`, `recordThreadResource`, `redact`, `registerSessionExecutionChild`, `requestUserQuestion`, `resolveBridge`, `revalidateSessionExecutionPermission`, `sessionBridgedCatalog`, `startThreadResourceUsage`, `stopSession`, `threadResourceInstruction`, `turnSettlers` |
| `09-workflow.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `09-workflow.js` | `04h-provider-http.js` | backward | `providerBaseWithV1`, `providerCallIsTransient`, `providerThrownErrorText`, `withTransientRetry` |
| `09-workflow.js` | `04i-provider-wire.js` | backward | `applyProviderReasoningEffort`, `providerServerSearchCard`, `providerWireContentFiltered`, `providerWireContextExceeded`, `providerWireOutputLimited`, `providerWireProtocol` |
| `09-workflow.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `memoryPreflightMustPropagate`, `resolveProvider`, `stripUrlUserinfo` |
| `09-workflow.js` | `06-provider-engine.js` | backward | `EXPLORATORY_TOOLS`, `appendTurnPolicies`, `buildModelExecutionFacts`, `buildPromptTaskContext`, `buildStableSystemPrompt`, `buildVolatileParts`, `capabilitiesForSessionTurn`, `createToolIterationTracker`, `evalPlaybookAvailability`, `loadAllPlaybooks`, `neutralizeAuthoredText`, `readProjectMemory`, `repairNodeJsonViaProvider`, `resolveToolIterationBudget`, `resultFingerprint`, `softwareEngineeringTaskProfile` |
| `09-workflow.js` | `06b-prompt-registry.js` | backward | `PROMPT_EN`, `PROMPT_PACK_VERSION`, `getPromptPack`, `revertNoticeTurns` |
| `09-workflow.js` | `06c-agent-loop-hooks.js` | backward | `AgentLoopHooks` |
| `09-workflow.js` | `06d-memory-domain.js` | backward | `buildMemoryCheckPrompt`, `buildMemoryConflictMap`, `buildMemoryPromptSection`, `buildMemoryTurnSection`, `extractMemoryRelationProposals`, `filterMemoryForNativeCli`, `memoryExclusionSet`, `memoryIsExpired`, `memorySelectionSignature`, `proposeMemoryRelation`, `readConfirmedSupersedeEdges`, `resolveMemoryPreflight` |
| `09-workflow.js` | `06f-autonomy-grants.js` | backward | `consumeGrant` |
| `09-workflow.js` | `06g-resource-leases.js` | backward | `acquireToolResourceLease`, `createWorkflowResourcePool`, `inferToolResources`, `joinAgentWorkspace`, `normalizeAgentResources`, `parentWorkspaceReceipts`, `preferWorkflowResource`, `releaseResourceLease`, `remapAgentResources` |
| `09-workflow.js` | `06i-steward-core.js` | backward | `StewardHooks`, `isStewardToolName` |
| `09-workflow.js` | `06y-tool-directory.js` | backward | `TOOL_CALL_NAME`, `TOOL_LOAD_CHEAP_TOKENS`, `TOOL_OPEN_NAME`, `ToolDirectoryHooks`, `finishToolCall`, `routeToolCall`, `unresolvedToolCall`, `wireToolCall` |
| `09-workflow.js` | `06z-turn-notes.js` | backward | `TURN_NOTE_KEEP_CHARS`, `dropStaleTurnNotes`, `keptTurnNotesText`, `placeTurnNotes`, `turnNote`, `turnNoteSubject` |
| `09-workflow.js` | `07-autonomy.js` | backward | `ACTION_VIEW_MIN_CHARS`, `ACTION_VIEW_TOOLS`, `AGENT_RUN_TERMINAL`, `CROSS_SESSION_MAIL_MAX`, `LOOP_GUARD_LIMITS`, `MAIL_GLOBAL_MAX`, `MAIL_PER_SENDER_MAX`, `MAIL_TEXT_MAX`, `POOL_CHAIN_MAX`, `POOL_GRACE_MS`, `POOL_MAX_TOTAL`, `actionTargetMeta`, `activeAgentRuns`, `bridgedToolTier`, `buildOpenAiTools`, `classifyRuntimeToolFailure`, `claudeSubAgentTurnBudget`, `cleanupAgentWorktree`, `compareToolRetrievalShadow`, `createAgentWorktree`, `createToolLoadingState`, `drainSteerQueue`, `dropPolicyDisabledBridgedTools`, `estimateToolSchemaTokens`, `failoverStickyBase`, `finalizeAgentWorktree`, `getAgentRoleLibrary`, `hasInterruptingSteer`, `looksLikePlan`, `loopAbortExempt`, `loopRlinkResume`, `loopRlinkWaited`, `loopWarnOnly`, `nativeToolGate`, `nativeToolTier`, `openAiStreamOnce`, `projectActionModelView`, `readAgentRunSnapshot`, `requestNativePermission`, `requestPlanApproval`, `resumeInFlight`, `sanitizeToolSchemaNames`, `toolDisabledByPolicy`, `toolDisabledResult`, `webPayloadReason` |
| `09-workflow.js` | `08-agent-runs.js` | backward | `AGENT_INSTRUCTION_MAX`, `AGENT_RESULT_ARCHIVE_MAX`, `accumulateRunUsage`, `agentNodeFailure`, `agentRunCapabilities`, `agentRunEventsJournal`, `agentRunResultSlice`, `agentRunRoster`, `agentRunSaveFailures`, `aggregateAgentVote`, `aggregateCoverage`, `appendAgentRunEvent`, `archiveAgentNodeResult`, `buildAgentRunEnvelope`, `buildOrchestrateHint`, `buildUpstreamContext`, `bumpRunIntervention`, `classifyNodeErrorText`, `classifyNodeResumeRisk`, `computeSchedulerStep`, `connectorsBeyondRead`, `dedupeAgentFindings`, `deriveNodeOutputs`, `evalWaitCondition`, `evaluateNodeToolEvidence`, `evaluateWorkflowCondition`, `flushAgentRunEvents`, `formatNodeEvidencePrompt`, `getAgentWorkflows`, `indexNodeEvidence`, `materializePoolItem`, `nodeDeliveryEligibility`, `normalizeAgentGate`, `normalizeWaitSpec`, `normalizeWorkflowCondition`, `normalizeWorkflowLoop`, `orchestrateArgsProblem`, `orchestrateModelNotes`, `orchestrateTierProblem`, `ownAgentMessageReceipt`, `parseStructuredAgentOutput`, `poolChainDepth`, `propagateAssignments`, `providerToolLease`, `purgeNodeEvidence`, `readAgentRunRecord`, `recordAgentNodeProgress`, `recordRunBudgetTrippedEvent`, `recordRunStalledEvent`, `requestDelegationPermission`, `resolveAgentTeamRoute`, `resolveOrchestrateFollowup`, `resolveOrchestrateNodes`, `runSubAgent`, `sanitizeAgentOutputSchema`, `saveAgentRun`, `setNodeWaitClock`, `summarizeAgentWorkflowRun`, `syncRunEventSeq`, `validateAgentJsonSchema`, `verdictPasses`, `verifyNodeClaims`, `workflowProgressFingerprint` |
| `09-workflow.js` | `09b-replan-ledger.js` | backward | `proposeReplanPatch`, `recordNodeContinuation`, `rlinkPendingJobIds`, `rlinkStepMark`, `validateReplanPatch` |
| `09-workflow.js` | `09d-token-estimation.js` | backward | `createStreamingTextEstimate`, `estimateContentTokens`, `estimateHistoryTokens`, `setEstimateBucketsV1` |
| `09-workflow.js` | `10-context-governance.js` | forward | `ToolPreparedMedia`, `agentNodeContextWindow`, `appendPromptToLastUserMessage`, `boundToolResultForDisplay`, `buildObservationRecallPrompt`, `buildSessionNotesInjectPrompt`, `buildSessionScratchpadInjectPrompt`, `calibratedEstimate`, `compactionRefetchRefusal`, `compactionRefetchWarning`, `contextObservationKey`, `contextRecoveryReason`, `createCompactionRefetchGuard`, `encodeModelToolResult`, `maybeAutoCompact`, `maybeWriteSessionNotes`, `modelTextReadMax`, `noteEstimateSample`, `noteWindowOvershoot`, `observationCommitBeforeCompact`, `providerConversationContextWindow`, `recordCompactUsage`, `refreshLocalContextProbe`, `runForcedOverflowCompaction`, `sealObservationHistoryReferences`, `sealObservationRuntimeText`, `toolResultBudgetChars`, `upsertCompactMarker`, `writeHistorySnapshot` |
| `09-workflow.js` | `12-tool-dispatch.js` | forward | `resolveEnabledSkillEntries`, `toolCall`, `toolFailureResult`, `validateNativeToolArgs` |
| `09-workflow.js` | `13-http-router.js` | forward | `buildModelHint`, `getProxyModelsCache`, `resolveNodeModel` |
| `09b-replan-ledger.js` | `00-boot.js` | backward | `TOOL_TIER_RANK`, `hashArgs`, `makeId`, `nowIso` |
| `09c-thread-relay.js` | `00-boot.js` | backward | `SessionExecutionHooks`, `ThreadRelayHooks`, `URL`, `apiFailure`, `crypto`, `json`, `nowIso`, `runKeyedChain` |
| `09c-thread-relay.js` | `01-config.js` | backward | `configReadFence`, `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenMatches`, `tokenOk` |
| `09c-thread-relay.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `09c-thread-relay.js` | `02-session-store.js` | backward | `interventionRecordCache`, `loadSession`, `readInterventionsWithMeta`, `sessionDiskWriteSeqOf`, `sessionDisplayTitle`, `sessionSaveIsTombstoned` |
| `09c-thread-relay.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride` |
| `09c-thread-relay.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `09c-thread-relay.js` | `04-permission-runtime.js` | backward | `activeChildren`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `requestSessionExecutionStop`, `sessionExecutionSnapshot`, `turnOutcomePending`, `turnSettlers` |
| `09c-thread-relay.js` | `06f-autonomy-grants.js` | backward | `autonomyGrants` |
| `09c-thread-relay.js` | `06g-resource-leases.js` | backward | `acquireToolResourceLease`, `normalizeAgentResources`, `releaseResourceLease` |
| `09c-thread-relay.js` | `06i-steward-core.js` | backward | `StewardHooks`, `stewardThreadStateFromHead` |
| `09c-thread-relay.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `agentRunFile`, `agentRunSnapshotStore`, `agentRunWriteChains`, `readAgentRunSnapshot` |
| `09c-thread-relay.js` | `08-agent-runs.js` | backward | `listAgentRuns`, `readAgentRunRecord`, `saveAgentRun`, `stewardThreadLastRunIncomplete` |
| `09c-thread-relay.js` | `09-workflow.js` | backward | `launchPersistedAgentRun`, `waitForAgentRunResults` |
| `09d-token-estimation.js` | `07-autonomy.js` | backward | `estimateToolSchemaTokens` |
| `09d-token-estimation.js` | `10-context-governance.js` | forward | `ESTIMATION_RULES` |
| `10-context-governance.js` | `00-boot.js` | backward | `EventStreamHooks`, `InternalMcpHooks`, `MediaImageHooks`, `ObservationRecoveryHooks`, `RUYI_EVENTS`, `SemanticFailurePolicy`, `SemanticRuntimeHooks`, `SessionExecutionHooks`, `ThreadRelayHooks`, `URL`, `WorkDataAttachmentUploadHooks`, `WorkDataMaintenanceHooks`, `apiSessionIdInvalid`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `computeProviderCost`, `crypto`, `fs`, `fsp`, `makeId`, `nowIso`, `path`, `paths`, `zlib` |
| `10-context-governance.js` | `01-config.js` | backward | `DurableJsonStore`, `bootCliPathProbesPending`, `cliPathsProvisionalActive`, `cliPathsScopeEntered`, `configReadGeneration`, `endProvisionalCliPaths`, `readConfig`, `readJsonBody`, `runWithProvisionalCliPaths`, `safeSessionId`, `send` |
| `10-context-governance.js` | `01c-runtime-flags.js` | backward | `evaporateBudgetBoundaryEnabled`, `historyReadDedupEnabled`, `observationRecallEnabled`, `reseedReattachFilesEnabled`, `reseedTailUnitsEnabled`, `sessionNotesEnabled`, `sessionNotesInjectEnabled`, `sessionNotesMergeEnabled`, `summaryEntityCheckEnabled`, `summaryFactTableCap`, `summaryFactTableEnabled`, `summaryPromptI18nEnabled`, `summaryRefineEnabled`, `summarySingleShotEnabled` |
| `10-context-governance.js` | `01e-permission-modes.js` | backward | `permissionModeFrom`, `resolvePermissionMode` |
| `10-context-governance.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `10-context-governance.js` | `02-session-store.js` | backward | `createSession`, `createSessionFullTextSource`, `journalBytesAdjust`, `journalDir`, `journalGc`, `journalGzipStore`, `journalObservationSnapshotCommitted`, `journalReadHistory`, `journalReadObservationOwners`, `journalRegisterObservationOwner`, `loadSession`, `mutateSession`, `readSessionNotes`, `registerWorkspaceAttribution`, `rememberLastUsedEngineRoute`, `repairProviderHistoryPairing`, `saveSession`, `sessionDiskWriteSeqOf`, `sessionFullTextSequence`, `sessionMessagesDelta`, `sessionMessagesStamp`, `sessionMissionId`, `sessionObjectIsStale`, `sessionSchedulerTurnMatches`, `sessionSchedulerTurnReceipt`, `sessionTodosSignature`, `toolImageSessionTag`, `updateSessionMeta`, `withJournalWriteLock`, `writeSessionNotes` |
| `10-context-governance.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf`, `sessionEngineRouteScopeOverrides` |
| `10-context-governance.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `inferSessionEngineRoute`, `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig` |
| `10-context-governance.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `10-context-governance.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `activeChildren`, `assertSessionExecutionOwner`, `driverAutoSessions`, `logEvent`, `recordSessionExecutionOwner`, `redact`, `requestSessionExecutionStop`, `revalidateSessionExecutionPermission`, `sessionExecutionSnapshot`, `stopSession`, `turnOutcomePending`, `turnSettlers` |
| `10-context-governance.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `10-context-governance.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerBaseWithV1`, `providerConnectionReset`, `providerModelPostOnce` |
| `10-context-governance.js` | `04i-provider-wire.js` | backward | `normalizeProviderApiStyle`, `providerReasoningEffort`, `providerWireContextExceeded`, `providerWireProtocol` |
| `10-context-governance.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `agentCliAdapter`, `runClaudeTurn` |
| `10-context-governance.js` | `06-provider-engine.js` | backward | `ProviderCallPolicyHooks`, `buildProviderSystemPrompt`, `buildStableSystemPrompt`, `settleThreadBrief` |
| `10-context-governance.js` | `06e-mission-domain.js` | backward | `runMissionDriver` |
| `10-context-governance.js` | `06f-autonomy-grants.js` | backward | `activeDriverRuns`, `bindDriverRun`, `revokeGrantsForRun` |
| `10-context-governance.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `10-context-governance.js` | `06h9-semantic-policy.js` | backward | `SemanticOriginalWindows` |
| `10-context-governance.js` | `06ha-semantic-retrieval.js` | backward | `SemanticPolicyConsumers`, `SemanticRetrieval`, `SemanticWindowPolicy` |
| `10-context-governance.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `10-context-governance.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardTaintToolCall`, `stewardWatchedThread` |
| `10-context-governance.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `10-context-governance.js` | `06y-tool-directory.js` | backward | `historyToolCall`, `historyToolName` |
| `10-context-governance.js` | `07-autonomy.js` | backward | `buildOpenAiTools`, `fetchOpenAiModels`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolTier`, `providerLooksLikeOllama` |
| `10-context-governance.js` | `09-workflow.js` | backward | `runOpenAiTurn` |
| `10-context-governance.js` | `09d-token-estimation.js` | backward | `CONTEXT_WINDOW_FALLBACK`, `EVAPORATED_PREFIX`, `countCjkCodeUnits`, `countDenseText`, `estimateContentTokens`, `estimateHistoryTokens`, `estimateTextTokens`, `fmtTokensServer`, `tokensFromTextCounts` |
| `11-native-tools.js` | `00-boot.js` | backward | `EventStreamHooks`, `PS_UTF8_OUTPUT_PREAMBLE`, `RUYI_EVENTS`, `RUYI_PATH_BEFORE_VENDOR`, `URL`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `cp`, `createConsoleLineDecoder`, `crypto`, `dataRoot`, `dataRootAliases`, `decodeConsoleText`, `fs`, `fsp`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `ruyiVendorBinDir`, `safeJsonParse`, `samePathEntry`, `zlib` |
| `11-native-tools.js` | `01-config.js` | backward | `RUNTIME`, `atomicWriteJson`, `readConfig`, `safeSessionId`, `sessionPath` |
| `11-native-tools.js` | `01c-runtime-flags.js` | backward | `observationRecallEnabled` |
| `11-native-tools.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `11-native-tools.js` | `02-session-store.js` | backward | `loadSession`, `sessionDeleteTombstones` |
| `11-native-tools.js` | `03-bridge-guard.js` | backward | `_dataRootReal`, `ensureDataRootReal`, `existsExecutable`, `existsExecutableAsync`, `guardFileToolPath`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `pathWithinRoot`, `privacyLocalIo`, `realpathForContainment`, `sensitiveFileIdentities` |
| `11-native-tools.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `11-native-tools.js` | `04-permission-runtime.js` | backward | `activeChildren`, `collectBridgedTools`, `killChildTree`, `logEvent`, `redact`, `sessionBridgedCatalog` |
| `11-native-tools.js` | `06-provider-engine.js` | backward | `markNetworkOnline`, `networkAnchors`, `probeAny` |
| `11-native-tools.js` | `06i-steward-core.js` | backward | `isStewardToolName` |
| `11-native-tools.js` | `07-autonomy.js` | backward | `MAIL_TEXT_MAX`, `activeAgentRuns`, `buildToolCatalog`, `dropPolicyDisabledBridgedTools`, `nativeToolAvailableInContext`, `neutralizeInjectedPrefixes` |
| `11-native-tools.js` | `13f-native-tool-schemas.js` | forward | `MCP_TOOLS` |
| `11c-file-visual-io.js` | `00-boot.js` | backward | `MediaImageHooks` |
| `11d-media-inspection.js` | `00-boot.js` | backward | `MediaImageHooks`, `externalRoot` |
| `11d-media-inspection.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `11d-media-inspection.js` | `11-native-tools.js` | backward | `crc32` |
| `11e-media-generation.js` | `00-boot.js` | backward | `URL`, `externalRoot` |
| `11e-media-generation.js` | `01-config.js` | backward | `send` |
| `11e-media-generation.js` | `04i-provider-wire.js` | backward | `providerWireProtocol` |
| `12-tool-dispatch.js` | `00-boot.js` | backward | `ASR_MAX_BODY_BYTES`, `InternalMcpHooks`, `MediaImageHooks`, `MigrationHooks`, `OVERLAY_ID`, `RuyiHyperLink`, `SKILL_ID_RE`, `SemanticRuntimeHooks`, `SessionFullTextHooks`, `TOOL_TIER_RANK`, `URL`, `agentCliHomes`, `crypto`, `externalRoot`, `fs`, `fsp`, `isPkg`, `makeId`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `spawnDetachedChecked` |
| `12-tool-dispatch.js` | `01-config.js` | backward | `RUNTIME`, `agentCliLauncherOk`, `atomicWriteJson`, `bootCliPathProbesPending`, `bundledNodeExe`, `commandForSelfMcp`, `configReadGeneration`, `defaultConfig`, `ensureDesktopMcpWarm`, `externalServerJs`, `normalizeConfig`, `readConfig`, `safeSessionId`, `selectedAgentCli`, `staticBase` |
| `12-tool-dispatch.js` | `01c-runtime-flags.js` | backward | `execResultCacheEnabled`, `execResultCacheMaxEntries`, `observationRecallEnabled` |
| `12-tool-dispatch.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `12-tool-dispatch.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `12-tool-dispatch.js` | `02-session-store.js` | backward | `JOURNAL_KEEP_TURNS`, `JOURNAL_MAX_BEFORE_BYTES`, `SESSION_SCRATCHPAD_LIMITS`, `TURN_FILE_BACKGROUND_TOOLS`, `TURN_FILE_COMMAND_TOOLS`, `bridgedWriteRelativePathArg`, `journalBytesImage`, `journalConfirmAfterImages`, `journalCurrentFileImage`, `journalDropEntries`, `journalReadIndex`, `journalRecord`, `journalRecordMany`, `journalRevertLogRead`, `journalSessionCtx`, `loadSession`, `normalizeMetaToolArgs`, `normalizeScratchpadKey`, `normalizeScratchpadText`, `normalizeTodoItems`, `readSessionScratchpad`, `reserveWorkspaceJournalFiles`, `scratchpadTotalChars`, `sessionObjectIsStale`, `updateSessionScratchpad`, `watchTurnFiles` |
| `12-tool-dispatch.js` | `02d-session-overrides.js` | backward | `liveSessionPermissionMode`, `sessionDesktopToolsOf` |
| `12-tool-dispatch.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs` |
| `12-tool-dispatch.js` | `03-bridge-guard.js` | backward | `OFFICE_WRITER_LIB_RE`, `PrivacyRecipientHooks`, `REVEAL_OPEN_SAFE_EXTS`, `UNC_DENIED_ERROR`, `WriteBoundaryHooks`, `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `buildBrowserOpenSpawn`, `buildOpenSpawn`, `buildRevealSpawn`, `guardFileToolPath`, `guardWorkspaceExecute`, `invalidFileName`, `isBrowserDocumentTarget`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `journalBridgedWrite`, `normalizeCwd`, `pathWithinRoot`, `privacyInspectLocalPath`, `privacyInspectionSegment`, `privacyLocalIo`, `realpathForContainment`, `remoteUncDenialResolved`, `resolveExecCwd`, `sensitiveFileIdentities` |
| `12-tool-dispatch.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `12-tool-dispatch.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `12-tool-dispatch.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `activeChildren`, `assertSessionExecutionOwner`, `bridgedServerUnavailableMessage`, `configureMcpFromTool`, `enabledToolboxComponents`, `getBridgedClient`, `isEquivalentDesktopAccServer`, `isNativeToolName`, `killChildTree`, `logEvent`, `recordThreadResource`, `resolveBridge`, `resolveExternalMcpServers`, `resolveExternalMcpServersForTurn`, `revalidateSessionExecutionPermission`, `safeMcpInventory` |
| `12-tool-dispatch.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `12-tool-dispatch.js` | `04h-provider-http.js` | backward | `providerBaseWithV1` |
| `12-tool-dispatch.js` | `04i-provider-wire.js` | backward | `providerWireProtocol` |
| `12-tool-dispatch.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `resolveAsrProvider`, `resolveProvider`, `transcribeAudioViaProvider`, `voiceLexiconAsrPromptFor` |
| `12-tool-dispatch.js` | `06-provider-engine.js` | backward | `PLAYBOOK_REQUIRES`, `buildRuntimeIdentityFacts`, `evalPlaybookAvailability`, `getCapabilities`, `listPlaybooksWithAvailability`, `loadAllPlaybooks`, `markNetworkOnline`, `neutralizeAuthoredText`, `peekCapabilities`, `updateAutomaticThreadTitle` |
| `12-tool-dispatch.js` | `06d-memory-domain.js` | backward | `listWorkbenchMemories`, `proposeMemoryRelationRevoke`, `proposeMemoryRelationTool`, `proposeMemoryRevision`, `proposeWorkbenchMemory`, `readWorkbenchMemory` |
| `12-tool-dispatch.js` | `06g-resource-leases.js` | backward | `commandHoldsFolder`, `nodeScriptReadFiles`, `noteReadPastCommand` |
| `12-tool-dispatch.js` | `06ha-semantic-retrieval.js` | backward | `SemanticRetrieval` |
| `12-tool-dispatch.js` | `06i-steward-core.js` | backward | `StewardHooks`, `isStewardToolName`, `stewardAssemblePlaybookPrompt`, `stewardPlaybookMissingInputs` |
| `12-tool-dispatch.js` | `06y-tool-directory.js` | backward | `ToolDirectoryHooks` |
| `12-tool-dispatch.js` | `07-autonomy.js` | backward | `NATIVE_COMMAND_TOOL_NAMES`, `NATIVE_DESKTOP_TOOL_NAMES`, `bridgedToolTier`, `compareToolRetrievalShadow`, `createToolLoadingState`, `listCompactTools`, `nativeToolAvailableInContext`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolSchema`, `nativeToolsAcceptingArgKeys`, `searchToolCatalog`, `toolArgsSkeleton`, `toolDisabledByPolicy`, `toolDisabledResult` |
| `12-tool-dispatch.js` | `08-agent-runs.js` | backward | `BUILTIN_AGENT_WORKFLOWS`, `getAgentWorkflows` |
| `12-tool-dispatch.js` | `10-context-governance.js` | backward | `ToolPreparedMedia`, `observationCandidateKey`, `observationCommittedMessages`, `observationMainReadAllowed`, `observationOpenRawRef`, `observationProjectedRange`, `observationProjectedSpans`, `observationResultChecks`, `observationResultFinal`, `observationResultMark`, `observationSealRawRef`, `providerTurnQuotaKey`, `rehydrateObservation`, `searchObservationSnapshots`, `toolResultBudgetChars`, `toolResultCharCap` |
| `12-tool-dispatch.js` | `11-native-tools.js` | backward | `NativeSourceHooks`, `READ_PAGE_JSON_BUDGET`, `ZIP_MAX_ENTRIES`, `ZIP_MAX_SINGLE_FILE`, `ZIP_MAX_TOTAL`, `adaptiveCatalogForMcp`, `binaryReadHint`, `boundedReadPage`, `classifyListPattern`, `claudeMdAudit`, `codeReviewScan`, `codebaseSymbolSearch`, `dataProfile`, `dataProfileRaw`, `debugHypothesis`, `dependencyInventory`, `describeFsWriteError`, `docsSearch`, `downloadFileNameFrom`, `embeddedIpv4FromV6`, `explicitAllowDirs`, `explicitSegmentsOfGlob`, `explicitSegmentsOfRegex`, `frontendAudit`, `gitCommit`, `gitDiff`, `gitLog`, `gitStatus`, `globToRegExp`, `guardDownloadDest`, `httpGetGuarded`, `httpRequest`, `isBinaryReadPath`, `levenshtein`, `localTargetHint`, `maybeGroup`, `normalizeGlobPatternForRoot`, `normalizeSearchPattern`, `powershellMissingOr`, `privacyReadTextWindow`, `privacySourceActive`, `privacySourceLine`, `privacySourceLineOffsets`, `privacySourceMark`, `privacySourceViews`, `probeRgAsync`, `prunedDirsHint`, `readIfExists`, `regexScanFilesBounded`, `searchFileContent`, `shellKillAndWait`, `shellList`, `shellMcpChildGuard`, `shellPoll`, `shellSend`, `shellStart`, `ssrfCheck`, `walkDepthHint`, `walkEnvelopeEntries`, `walkFiles`, `walkTruncationHint`, `webFetch`, `webFetchFailMessage`, `webSearch`, `zipCollectEntries`, `zipReadCentralDir`, `zipReadEntryDataAsync`, `zipWriteAsync` |
| `12-tool-dispatch.js` | `11b-file-text-io.js` | backward | `FileTextIo` |
| `12-tool-dispatch.js` | `11c-file-visual-io.js` | backward | `FileVisualIo` |
| `12-tool-dispatch.js` | `11d-media-inspection.js` | backward | `MediaInspection` |
| `12-tool-dispatch.js` | `11e-media-generation.js` | backward | `MediaGeneration` |
| `12-tool-dispatch.js` | `11f-motion-reference.js` | backward | `MotionReference` |
| `13-http-router.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `APP_NAME`, `CONFIG_SCHEMA`, `CheckpointDiffReviews`, `CliBusinessHooks`, `DATA_ROOT_MIGRATION`, `DEFAULT_PORT`, `DesktopLifetimeHooks`, `EventStreamHooks`, `ExternalBotHooks`, `InternalMcpHooks`, `MediaImageHooks`, `MemoryCliHooks`, `MemorySemanticHooks`, `MigrationHooks`, `OVERLAY_ID`, `ProxyModelHooks`, `RuyiHyperLink`, `SKILL_ID_RE`, `SemanticRuntimeHooks`, `ThreadRelayHooks`, `URL`, `VERSION`, `WorkDataAttachmentUploadHooks`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `WorkDataRootHooks`, `WorkDataSetupHooks`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `buildUsageSummary`, `cp`, `crypto`, `dataRoot`, `dataRootAliases`, `dataRootSource`, `defaultDataRoots`, `ensureDirs`, `exePath`, `externalRoot`, `flushUsageLedgerSync`, `fs`, `fsp`, `http`, `isDirectServeInvocation`, `isPkg`, `json`, `lstatOrNull`, `migrateLegacyDataRoot`, `nowIso`, `os`, `path`, `paths`, `recordInstallLaunch`, `runKeyedChain`, `safeJsonParse`, `spawnDetachedChecked` |
| `13-http-router.js` | `00b-ruyi-names.js` | backward | `LEGACY_RUYI_MCP_SERVER_IDS`, `RUYI_MCP_SERVER_ID` |
| `13-http-router.js` | `01-config.js` | backward | `ConfigPatchHooks`, `RUNTIME`, `atomicWriteJson`, `authorizeRoute`, `autoImportClaudeCodeMcp`, `beginBootCliPathProbes`, `contentTypeFor`, `decodeClaudeCliText`, `desktopMcpDetectionPending`, `detectClaudePath`, `detectDesktopMcp`, `detectKimiPath`, `effectiveAnthropicEnv`, `ensureDesktopMcpWarm`, `externalServerJs`, `finishBootCliPathProbes`, `generateMcpConfig`, `hostAllowed`, `isLoopbackBindHost`, `mcpConfigFilePath`, `mutateConfig`, `prepareAgentCliSpawn`, `readConfig`, `readJsonBody`, `requestIsLoopback`, `safeSessionId`, `selectedAgentCli`, `send`, `sendError`, `serveStatic`, `sweepStaleScriptFiles`, `syncAgentCliMcpManifests`, `syncAgentRolesToClaude`, `syncClaudeCliSettings`, `syncMcpServersToClaude`, `tokenMatches`, `tokenOk`, `waitForBootCliPathProbes` |
| `13-http-router.js` | `01c-runtime-flags.js` | backward | `coreMemoryCharBudget`, `coreMemoryMaxItems`, `memoryFixedSelectionMax`, `memoryRelevanceMax`, `observationRecallEnabled` |
| `13-http-router.js` | `01e-permission-modes.js` | backward | `BUILTIN_AGENT_ROLES`, `PERMISSION_MODES`, `annotateAgentRoleEffective`, `normalizeAgentRole` |
| `13-http-router.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES` |
| `13-http-router.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13-http-router.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13-http-router.js` | `01o-work-data-keys.js` | backward | `WorkDataKeyRewrap` |
| `13-http-router.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13-http-router.js` | `01v-work-data-manifest.js` | backward | `WorkDataManifest` |
| `13-http-router.js` | `02-session-store.js` | backward | `flushSessionIndexSync`, `invalidateSessionIndex`, `journalBytesImage`, `journalPhysicalTarget`, `journalReadBefore`, `journalReadIndex`, `journalResumeRetirements`, `loadSession`, `markInterruptedInterventions`, `mutateSession`, `readSessionHeadText`, `readSessionRouteHead`, `sessionHeadIsWorkDataError`, `workDataKeys`, `workspaceBaselineIsCodePath`, `workspaceBaselinePathKey` |
| `13-http-router.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute` |
| `13-http-router.js` | `03-bridge-guard.js` | backward | `PREVIEW_TEXT_EXTS`, `buildCodeEditorSpawn`, `buildRevealSpawn`, `ensureDataRootReal`, `existsExecutable`, `fileAllowedRoots`, `guardFileToolPath`, `guardWorkspacePath`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `launchCodeEditor`, `materializeCheckpointEditorDiff`, `normalizeCwd`, `pathWithinAnyRoot`, `pathWithinRoot`, `readFilePreview`, `remoteUncDenialResolved`, `resolvePreferredCodeEditor`, `resolveWorkspace` |
| `13-http-router.js` | `03b-privacy-local-drive.js` | backward | `PrivacyLocalDriveProbe` |
| `13-http-router.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `13-http-router.js` | `04-permission-runtime.js` | backward | `LOG_TAIL_DEFAULT_LINES`, `LOG_TAIL_MAX_LINES`, `ToolboxHooks`, `activeChildren`, `killAllMcpClients`, `killChildTree`, `logEvent`, `makeAttachmentRecord`, `readLogTailSnapshot`, `redact`, `requestSessionExecutionStop`, `resolveExternalMcpServers`, `stopSession` |
| `13-http-router.js` | `04h-provider-http.js` | backward | `providerScrubSecrets` |
| `13-http-router.js` | `04i-provider-wire.js` | backward | `normalizeProviderApiStyle` |
| `13-http-router.js` | `05-claude-engine.js` | backward | `CLAUDE_ENDPOINT_PRESETS`, `PROVIDER_PRESETS`, `activeOpenAiProvider`, `agentCliAdapter`, `maskProviders`, `maskedSecretConflictMessage`, `maskedSecretConflicts`, `sanitizeProvider`, `unmaskProviders` |
| `13-http-router.js` | `05b-kimi-bridge.js` | backward | `applyKimiStatusToSession`, `kimiSessionStatus`, `kimiStatusFingerprint`, `kimiUsageFromStatus` |
| `13-http-router.js` | `06-provider-engine.js` | backward | `ERROR_CLASSES`, `buildMetricsPayload`, `buildOpsMetrics`, `collectAudit`, `collectStorageStats`, `deleteUserPlaybook`, `draftPlaybookFromSession`, `getCapabilities`, `listPlaybooksNonBlocking`, `listPlaybooksWithAvailability`, `matchServiceEntry`, `maybeRecordStorageTrend`, `normalizePlaybook`, `playbookReuseSources`, `recordRequestMetric`, `saveUserPlaybook`, `storageSweep` |
| `13-http-router.js` | `06d-memory-domain.js` | backward | `MEMORY_EXCLUSION_MAX`, `analyzeMemoryMaintenance`, `applyMemoryRelationProposal`, `confirmMemoryRelation`, `decideMemoryProposal`, `deleteMemory`, `deleteMemoryRelation`, `draftMemoryFromSession`, `listMemoryProjectGroups`, `listMemoryRelations`, `loadMemoryRegistry`, `memoryFailureResponse`, `migrateLegacyAccMemory`, `migrateMemory`, `moveMemoryScope`, `projectKeyForCwd`, `proposeMemoryFromSession`, `proposeMemoryRelation`, `readMemoryItem`, `replayPendingMemoryProposal`, `resolveCoreMemoryState`, `saveConfirmedNewMemory`, `saveMemory`, `syncAgentInstructionImports` |
| `13-http-router.js` | `06f-autonomy-grants.js` | backward | `activeDriverRuns`, `autonomyGrants`, `dryRunGrantFiles`, `listGrantsView`, `normalizeGrant`, `revokeAllGrants`, `revokeGrant` |
| `13-http-router.js` | `06ha-semantic-retrieval.js` | backward | `SemanticPolicyConsumers`, `SemanticWindowPolicy` |
| `13-http-router.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeCore` |
| `13-http-router.js` | `06i-steward-core.js` | backward | `StewardHooks`, `isStewardToolName` |
| `13-http-router.js` | `07-autonomy.js` | backward | `buildClaudeAgentDefinitions`, `fetchOpenAiModels`, `getAgentRoleLibrary`, `probeProviderCompletion`, `projectAgentRoleFile`, `projectCwdDirectoryFailure`, `readClaudeProjectAgentRoles`, `readProjectAgentRoles`, `saveProjectAgentRoles` |
| `13-http-router.js` | `08-agent-runs.js` | backward | `AGENT_INSTRUCTION_MAX`, `agentWorkflowSaveProblem`, `autoResumeInterruptedRuns`, `deleteAgentWorkflow`, `getAgentWorkflowLayers`, `mapPool`, `markInterruptedAgentRuns`, `normalizeAgentWorkflow`, `saveAgentWorkflow` |
| `13-http-router.js` | `10-context-governance.js` | backward | `agentConversationContextMeta`, `cachedContextLength`, `configuredConversationWindow`, `contextWindowFromTable`, `learnedWindowCap`, `resolveContextWindow`, `runAgentExternalCompact`, `runProviderCompactTracked`, `scheduleAgentWakesAtBoot`, `streamChat` |
| `13-http-router.js` | `11-native-tools.js` | backward | `killAllShellSessions`, `probeRgAsync` |
| `13-http-router.js` | `12-tool-dispatch.js` | backward | `LAUNCH_MODE`, `TOOL_HANDLERS`, `computeHealth`, `loadSkillRegistry`, `toolCall`, `unknownToolError` |
| `13-http-router.js` | `13b-api-domain-routes.js` | forward | `handleAudioApiRoutes`, `handleCheckpointApiRoutes`, `handleMcpApiRoutes`, `handleSteerApiRoute`, `maybeCompressImageAttachment`, `maybeOcrImageAttachment`, `maybeTranscribeAudioAttachment` |
| `13-http-router.js` | `13c-overlay-routes.js` | forward | `handleOverlayApiRoutes` |
| `13-http-router.js` | `13d-core-domain-routes.js` | forward | `handleAgentRunApiRoutes`, `handleInterventionApiRoutes`, `handleMissionsApiRoutes`, `handleSessionApiRoutes` |
| `13-http-router.js` | `13e-pretender-index.js` | forward | `warmPretenderProjectionIndex` |
| `13-http-router.js` | `13f-native-tool-schemas.js` | backward | `MCP_TOOLS` |
| `13-http-router.js` | `13s-scheduler.js` | forward | `handleSchedulerApiRoutes`, `startScheduler`, `stopScheduler` |
| `13aa-steward-delivery.js` | `00-boot.js` | backward | `DeliveryHooks`, `ThreadRelayHooks`, `URL`, `apiFailure`, `apiSessionNotFound`, `crypto`, `fs`, `fsp`, `json`, `nowIso`, `path`, `paths` |
| `13aa-steward-delivery.js` | `01-config.js` | backward | `readConfig`, `safeSessionId`, `send`, `tokenOk` |
| `13aa-steward-delivery.js` | `02-session-store.js` | backward | `buildMissionAcceptanceProjection`, `kindForPath`, `loadSession`, `readMissionContainer`, `sessionBodyPaths`, `sessionDiskWriteSeqOf`, `sessionDisplayTitle`, `sessionMissionId` |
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
| `13ab-privacy-api.js` | `04-permission-runtime.js` | backward | `activeChildren`, `readLogTailSnapshot`, `turnSettlers` |
| `13ab-privacy-api.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks` |
| `13ab-privacy-api.js` | `07-autonomy.js` | backward | `nativeToolSchema` |
| `13ab-privacy-api.js` | `12-tool-dispatch.js` | backward | `TOOL_HANDLERS`, `planPrivacyToolDisclosure` |
| `13ab-privacy-api.js` | `13j-steward-tool-base.js` | backward | `STEWARD_MEMORY_SCHEMA`, `stewardAppendDecision`, `stewardMemoryChain`, `stewardMemoryWriteEpoch`, `stewardPanelGate`, `stewardReadMemoryStore` |
| `13ac-mcp-consumer.js` | `00-boot.js` | backward | `SessionExecutionHooks`, `VERSION`, `WorkDataMaintenanceHooks`, `crypto`, `dataRoot`, `fsp`, `json`, `makeId`, `path`, `paths`, `runKeyedChain` |
| `13ac-mcp-consumer.js` | `01-config.js` | backward | `DurableJsonStore`, `RUNTIME`, `atomicWriteJson`, `commandForSelfMcp`, `configReadGeneration`, `readConfig`, `requestIsLoopback`, `safeSessionId`, `send`, `sessionWriteChains`, `tokenOk` |
| `13ac-mcp-consumer.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13ac-mcp-consumer.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13ac-mcp-consumer.js` | `02-session-store.js` | backward | `createSession`, `loadSession`, `saveSession`, `sessionDiskWriteSeqOf` |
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
| `13ae-cli-business-services.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf` |
| `13ae-cli-business-services.js` | `03-bridge-guard.js` | backward | `bridgedReadPathGate`, `existsExecutableAsync`, `normalizeCwd` |
| `13ae-cli-business-services.js` | `04-permission-runtime.js` | backward | `activeChildren`, `driverAutoSessions`, `logEvent`, `pendingPermissions`, `permissionWaitMs`, `registerInterventionConsumer`, `requestUserQuestion`, `runAutomaticInterventionDecision` |
| `13ae-cli-business-services.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `resolveProvider` |
| `13ae-cli-business-services.js` | `06f-autonomy-grants.js` | backward | `CLI_TOOL_TIER`, `consumeGrant` |
| `13ae-cli-business-services.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `DESKTOP_MCP_SERVER_ID`, `activeAgentRuns`, `nativeToolGate`, `nativeToolTier`, `toolDisabledByPolicy`, `toolDisabledResult`, `toolIsRevertible` |
| `13ae-cli-business-services.js` | `08-agent-runs.js` | backward | `agentRunResultSlice`, `buildAgentRunEnvelope`, `resolveOrchestrateNodes`, `saveAgentRun` |
| `13ae-cli-business-services.js` | `09-workflow.js` | backward | `deliverAgentRunEnvelope`, `resolveWaitAgentsMs`, `runAgentWorkflow`, `settleWaitEnvelopes`, `waitForAgentRunResults` |
| `13af-internal-mcp-relay.js` | `00-boot.js` | backward | `InternalMcpHooks`, `MAX_BODY_BYTES`, `ThreadWorkspace`, `VERSION`, `crypto`, `dataRoot`, `json`, `path`, `paths` |
| `13af-internal-mcp-relay.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID` |
| `13af-internal-mcp-relay.js` | `01-config.js` | backward | `RUNTIME`, `commandForSelfMcp`, `readConfig`, `requestIsLoopback`, `safeSessionId`, `send` |
| `13af-internal-mcp-relay.js` | `01c-runtime-flags.js` | backward | `observationRecallEnabled` |
| `13af-internal-mcp-relay.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13af-internal-mcp-relay.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `activeChildren`, `turnSettlers` |
| `13af-internal-mcp-relay.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `13af-internal-mcp-relay.js` | `05-claude-engine.js` | backward | `maskProviders` |
| `13af-internal-mcp-relay.js` | `06i-steward-core.js` | backward | `isStewardToolName` |
| `13af-internal-mcp-relay.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `TOOL_PACK_DESCRIPTIONS`, `activeAgentRuns`, `nativeToolAvailableInContext`, `toolPackForName` |
| `13af-internal-mcp-relay.js` | `10-context-governance.js` | backward | `truncateToolResult` |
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
| `13ag-work-data-maintenance.js` | `06d-memory-domain.js` | backward | `agentInstructionChain`, `memoryItemWriteChains`, `memoryProposalStateChains`, `memoryUsageWriteChain` |
| `13ag-work-data-maintenance.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `agentRunWriteChains` |
| `13ag-work-data-maintenance.js` | `08-agent-runs.js` | backward | `agentRunEventChains` |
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
| `13ag-work-data-maintenance.js` | `13q-steward-runner-turn.js` | backward | `stewardArchiveChains`, `stewardScheduleInboxDrain`, `stewardUserWaiters` |
| `13ag-work-data-maintenance.js` | `13s-scheduler.js` | backward | `schedulerEnsureTimer`, `schedulerFiresChain`, `schedulerRuntime`, `schedulerTasksChain`, `schedulerTick` |
| `13ag-work-data-maintenance.js` | `13u-migration-center.js` | backward | `migrationChain` |
| `13ag-work-data-maintenance.js` | `13w-external-bots.js` | backward | `externalBotActiveActors`, `externalBotChains`, `externalBotDeliveries`, `externalBotDiscoveryBusy`, `externalBotInflight`, `externalBotUnsettled`, `externalBotWakeWorker`, `externalBotWorkerAgain`, `externalBotWorkerBusy` |
| `13ah-work-data-setup.js` | `00-boot.js` | backward | `DesktopLifetimeHooks`, `URL`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `WorkDataMaintenanceWorkerHooks`, `WorkDataRootHooks`, `WorkDataSetupHooks`, `crypto`, `dataRoot`, `fsp`, `json`, `nowIso`, `path`, `paths`, `runKeyedChain` |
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
| `13ap-session-fulltext-index.js` | `00-boot.js` | backward | `MediaImageHooks`, `SemanticFailurePolicy`, `SemanticRuntimeHooks`, `SessionFullTextHooks`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `crypto`, `decodeTextFileBytes`, `fsp`, `path`, `paths`, `text` |
| `13ap-session-fulltext-index.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig`, `safeSessionId` |
| `13ap-session-fulltext-index.js` | `01ak-work-data-attachment-runtime.js` | backward | `WorkDataAttachmentRuntime` |
| `13ap-session-fulltext-index.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13ap-session-fulltext-index.js` | `02-session-store.js` | backward | `createSessionFullTextSource`, `sessionFullTextSourceSerial`, `workDataKeys` |
| `13ap-session-fulltext-index.js` | `04-permission-runtime.js` | backward | `sanitizeFsSegmentName`, `turnSettlers` |
| `13ap-session-fulltext-index.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `13ap-session-fulltext-index.js` | `06h9-semantic-policy.js` | backward | `SemanticOriginalWindows` |
| `13ap-session-fulltext-index.js` | `06ha-semantic-retrieval.js` | backward | `SemanticPolicyConsumers`, `SemanticRetrieval`, `SemanticWindowPolicy` |
| `13ap-session-fulltext-index.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `13ap-session-fulltext-index.js` | `07-autonomy.js` | backward | `activeAgentRuns` |
| `13ap-session-fulltext-index.js` | `11c-file-visual-io.js` | backward | `FileVisualIo` |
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
| `13as-session-fulltext-consumers.js` | `00-boot.js` | backward | `ExternalBotHooks`, `InternalMcpHooks`, `SessionFullTextHooks`, `fsp`, `path`, `paths`, `text` |
| `13as-session-fulltext-consumers.js` | `01-config.js` | backward | `RUNTIME`, `configReadGeneration`, `originOk`, `readConfig`, `safeSessionId`, `sessionWriteChains`, `tokenOk` |
| `13as-session-fulltext-consumers.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13as-session-fulltext-consumers.js` | `02-session-store.js` | backward | `createSessionFullTextSource`, `readSessionHeadText`, `sessionFullTextHeadWrites`, `sessionFullTextSourceSerial`, `sessionMeta` |
| `13as-session-fulltext-consumers.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf` |
| `13as-session-fulltext-consumers.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13as-session-fulltext-consumers.js` | `04-permission-runtime.js` | backward | `logEvent`, `redact`, `turnSettlers` |
| `13as-session-fulltext-consumers.js` | `06d-memory-domain.js` | backward | `projectKeyForCwd` |
| `13as-session-fulltext-consumers.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `13as-session-fulltext-consumers.js` | `06ha-semantic-retrieval.js` | backward | `SemanticRetrieval`, `SemanticWindowPolicy` |
| `13as-session-fulltext-consumers.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `13as-session-fulltext-consumers.js` | `07-autonomy.js` | backward | `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolTier` |
| `13as-session-fulltext-consumers.js` | `10-context-governance.js` | backward | `observationMainReadAllowed` |
| `13at-work-data-restore-uploads.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `13au-work-data-runtime-host.js` | `00-boot.js` | backward | `MigrationHooks`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `WorkDataMaintenanceWorkerHooks` |
| `13au-work-data-runtime-host.js` | `01ae-work-data-maintenance-result.js` | backward | `WorkDataMaintenanceResult` |
| `13au-work-data-runtime-host.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13au-work-data-runtime-host.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `13au-work-data-runtime-host.js` | `01o-work-data-keys.js` | backward | `WorkDataKeys` |
| `13au-work-data-runtime-host.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `13au-work-data-runtime-host.js` | `13ai-work-data-worker.js` | backward | `WorkDataMaintenanceWorker` |
| `13au-work-data-runtime-host.js` | `13aj-work-data-control.js` | backward | `WorkDataMaintenanceControl` |
| `13au-work-data-runtime-host.js` | `13ak-work-data-cold-operations.js` | backward | `WorkDataColdOperations` |
| `13au-work-data-runtime-host.js` | `13al-work-data-maintenance-http.js` | backward | `WorkDataMaintenanceHttp` |
| `13au-work-data-runtime-host.js` | `13ar-work-data-verifier-entry.js` | backward | `WorkDataVerifierEntry` |
| `13au-work-data-runtime-host.js` | `13at-work-data-restore-uploads.js` | backward | `WorkDataRestoreUploads` |
| `13au-work-data-runtime-host.js` | `13av-work-data-handoff-claim.js` | backward | `WorkDataHandoffClaim` |
| `13au-work-data-runtime-host.js` | `13aw-work-data-root-preference.js` | backward | `WorkDataRootPreference` |
| `13aw-work-data-root-preference.js` | `00-boot.js` | backward | `BootRootPreference` |
| `13ax-desktop-lifetime.js` | `00-boot.js` | backward | `DesktopLifetimeHooks`, `ExternalBotHooks`, `MigrationHooks`, `SemanticRuntimeHooks`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `WorkDataSetupHooks`, `desktopLifetimeBootstrap`, `fs` |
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
| `13b-api-domain-routes.js` | `00-boot.js` | backward | `ASR_MAX_BODY_BYTES`, `CheckpointDiffReviews`, `MediaImageHooks`, `MigrationHooks`, `RuyiHyperLink`, `URL`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `appendUsageLedger`, `computeProviderCost`, `crypto`, `fsp`, `json`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse` |
| `13b-api-domain-routes.js` | `01-config.js` | backward | `buildUserEnvelope`, `generateMcpConfig`, `mutateConfig`, `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `writeToChild` |
| `13b-api-domain-routes.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13b-api-domain-routes.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `bumpMissionChangeSeq`, `journalRevertLogRecord`, `journalRollback`, `loadSession`, `mutateSession`, `rewindSession`, `saveSession` |
| `13b-api-domain-routes.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13b-api-domain-routes.js` | `04-permission-runtime.js` | backward | `MCP_COMPAT_MATRIX`, `ToolboxHooks`, `activeChildren`, `buildMcpConnectorInventory`, `collectBridgedTools`, `getBridgedClient`, `hasPendingQuestionForSession`, `invalidateMcpRuntime`, `logEvent`, `mutateMcpConnector`, `probeMcpConnector`, `redact`, `resolveBridge`, `resolveExternalMcpServers`, `sanitizeFsSegmentName`, `scanMcpSources` |
| `13b-api-domain-routes.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `13b-api-domain-routes.js` | `04j-voice-learn.js` | backward | `VoiceLearn` |
| `13b-api-domain-routes.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `13b-api-domain-routes.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `asrFixMessages`, `asrFixModeOf`, `asrFixSanity`, `maskExternalMcpServerForDisplay`, `providerFixCompletion`, `resolveAsrFixProvider`, `resolveAsrProvider`, `resolveAsrStreamProvider`, `sanitizeExternalMcpServer`, `transcribeAudioViaProvider`, `voiceLexiconAsrPromptFor`, `voiceLexiconRead`, `voiceLexiconUpdate` |
| `13b-api-domain-routes.js` | `06-provider-engine.js` | backward | `normalizeStoragePolicy`, `storageSweep` |
| `13b-api-domain-routes.js` | `07-autonomy.js` | backward | `STEER_QUEUE_MAX`, `STEER_TEXT_MAX`, `activeAgentRuns`, `nativeToolGate`, `steerQueueFull` |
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
| `13be-media-image-host.js` | `11d-media-inspection.js` | backward | `MediaInspection` |
| `13be-media-image-host.js` | `13ba-media-image-contract.js` | backward | `MediaImageContract` |
| `13be-media-image-host.js` | `13bb-media-derived-store.js` | backward | `MediaDerivedStore` |
| `13be-media-image-host.js` | `13bc-media-image-processor.js` | backward | `MediaImageProcessor` |
| `13be-media-image-host.js` | `13bd-media-image-service.js` | backward | `MediaImageService` |
| `13c-overlay-routes.js` | `00-boot.js` | backward | `cp`, `crypto`, `dataRoot`, `decodeConsoleText`, `externalRoot`, `fs`, `fsp`, `json`, `path` |
| `13c-overlay-routes.js` | `01-config.js` | backward | `readJsonBody`, `send`, `tokenOk` |
| `13c-overlay-routes.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13d-core-domain-routes.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `CliBusinessHooks`, `EventStreamHooks`, `MemorySemanticHooks`, `ProxyModelHooks`, `RUYI_EVENTS`, `SessionFullTextHooks`, `ThreadRelayHooks`, `ThreadWorkspace`, `URL`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `crypto`, `dataRootAliases`, `fsp`, `json`, `makeId`, `nowIso`, `os`, `path`, `paths`, `safeDecodeURIComponent`, `safeJsonParse` |
| `13d-core-domain-routes.js` | `01-config.js` | backward | `configReadFence`, `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenMatches`, `tokenOk` |
| `13d-core-domain-routes.js` | `01c-runtime-flags.js` | backward | `sessionSearchIndexEnabled` |
| `13d-core-domain-routes.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES`, `PERMISSION_MODES_REQUIRING_CONFIRM`, `resolvePermissionMode` |
| `13d-core-domain-routes.js` | `02-session-store.js` | backward | `ThreadBatchProposals`, `buildMissionAcceptanceProjection`, `bulkDeleteUnpinnedSessions`, `bumpMissionChangeSeq`, `compactInterventionJournal`, `createMissionContainer`, `createSession`, `deleteSession`, `detectDanglingTurn`, `foldTurnSummaries`, `interventionReceiptCodec`, `journalReadIndex`, `listMissionContainers`, `listSessions`, `loadSession`, `missionAttachThread`, `missionContainerAcceptanceStamp`, `missionControlCommand`, `missionControlView`, `missionDetachThread`, `missionMergeInto`, `missionSplitThreads`, `patchMissionContainer`, `readInterventionJournalProof`, `readInterventions`, `readMissionChangesWithMeta`, `readMissionContainer`, `readMissionSessionHead`, `readSessionHeadResilient`, `readSessionHeadText`, `sessionBodyPaths`, `sessionBriefOf`, `sessionDisplayTitle`, `sessionHeadIsWorkDataError`, `sessionKind`, `sessionMessagesDelta`, `sessionMessagesStamp`, `sessionMeta`, `sessionMissionId`, `sessionOmittedProviderHistory`, `sessionProviderHistoryLength`, `sessionSaveIsTombstoned`, `sessionTextPrefix`, `transitionInterventionState`, `updateSessionMeta`, `withSessionMutateLock` |
| `13d-core-domain-routes.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf`, `sessionDesktopToolsOverrides`, `sessionPermissionModeOverrides` |
| `13d-core-domain-routes.js` | `03-bridge-guard.js` | backward | `normalizeCwd`, `pathWithinRoot`, `resolveContainmentPath` |
| `13d-core-domain-routes.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13d-core-domain-routes.js` | `04-permission-runtime.js` | backward | `activeChildren`, `consumeInterventionHumanWitness`, `extendUserQuestion`, `logEvent`, `normalizeQuestionAnswer`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `redact`, `sessionExecutionObservation`, `sessionExecutionSnapshot`, `turnSettlers` |
| `13d-core-domain-routes.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `aggregateMissionState`, `deriveStewardThreadState`, `stewardExemptHits`, `stewardExemptScanInput`, `stewardRuyiOwnedPath`, `stewardSanitizeText`, `stewardThreadDisplayLabel`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardThreadStateRank`, `stewardThreadTurnQueued`, `waitReasonFor` |
| `13d-core-domain-routes.js` | `07-autonomy.js` | backward | `STEER_TEXT_MAX`, `activeAgentRuns`, `agentRunFile`, `applyAgentWorktree`, `cleanupAgentWorktree`, `getAgentRoleLibrary`, `permissionDisplayTarget`, `readAgentRunSnapshot`, `steerQueueFull` |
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
| `13g-steward.js` | `00-boot.js` | backward | `ExternalBotHooks`, `SessionFullTextHooks`, `URL`, `apiFailure`, `json`, `nowIso` |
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
| `13g-steward.js` | `13j-steward-tool-base.js` | backward | `STEWARD_MEMORY_NEW_WINDOW_MS`, `STEWARD_SEARCH_LIMIT_DEFAULT`, `STEWARD_SEARCH_LIMIT_MAX`, `stewardAppendDecision`, `stewardClampInt`, `stewardDecisionsRead`, `stewardFail`, `stewardMemoryScopeLabel`, `stewardMutateMemory`, `stewardPanelGate`, `stewardPreflightDecision`, `stewardQuickClosed`, `stewardReadMemoryStore`, `stewardReadSessionHead`, `stewardTurnTaintedBy` |
| `13g-steward.js` | `13k-steward-threads.js` | backward | `prepareModelThreadBatch`, `stewardEnrichInboxRows`, `stewardImplQuickAsk`, `stewardImplThreadBatchProposal`, `stewardImplThreadContinue`, `stewardImplThreadNew`, `stewardImplThreadNote`, `stewardImplThreadPermission`, `stewardImplThreadRead`, `stewardImplThreadRename`, `stewardImplThreadStatus`, `stewardImplThreadWorkspace`, `stewardImplThreadsSearch`, `stewardQuickClose`, `threadRelatedThreads`, `threadRelationsIndex` |
| `13g-steward.js` | `13l-steward-ops.js` | backward | `stewardImplAuditTail`, `stewardImplConfigGet`, `stewardImplConfigSet`, `stewardImplDecide`, `stewardImplFileRead`, `stewardImplHealth`, `stewardImplInboxRead`, `stewardImplMemorySearch`, `stewardImplMemoryVeto`, `stewardImplMemoryWrite`, `stewardImplMissions`, `stewardImplNotify`, `stewardImplPlaybookDraft`, `stewardImplPlaybooks`, `stewardImplProviders`, `stewardImplRunAction`, `stewardImplRunsStatus`, `stewardImplSelfStatus`, `stewardImplSkillToggle`, `stewardImplSkills`, `stewardImplThreadArtifactRead`, `stewardImplUsage`, `stewardImplWebFetch`, `stewardImplWebSearch` |
| `13h-steward-runner.js` | `00-boot.js` | backward | `SessionExecutionHooks`, `apiFailure`, `json`, `nowIso` |
| `13h-steward-runner.js` | `01-config.js` | backward | `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenOk` |
| `13h-steward-runner.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13h-steward-runner.js` | `04-permission-runtime.js` | backward | `requestSessionExecutionStop` |
| `13h-steward-runner.js` | `06f-autonomy-grants.js` | backward | `revokeAllGrants` |
| `13h-steward-runner.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardSanitizeText`, `waitReasonFor` |
| `13h-steward-runner.js` | `13g-steward.js` | backward | `stewardToolHandler` |
| `13h-steward-runner.js` | `13j-steward-tool-base.js` | backward | `stewardAppendDecision`, `stewardBasisOf`, `stewardFail`, `stewardPreflightDecision`, `stewardRawKind`, `stewardReadSessionHead`, `stewardThreadPermissionMode` |
| `13h-steward-runner.js` | `13m-steward-runner-base.js` | backward | `STEWARD_TURN_DAY_MS`, `STEWARD_TURN_WINDOW_MS`, `ensureStewardSession`, `stewardResumeRunner`, `stewardRunnerRuntime`, `stewardStopRunner` |
| `13h-steward-runner.js` | `13n-steward-arbiter.js` | backward | `stewardAcquireTurnSlot`, `stewardArbiterPrioritize`, `stewardArbiterRefresh`, `stewardArbiterState`, `stewardArbiterWait`, `stewardCancelQueuedTurn` |
| `13h-steward-runner.js` | `13o-steward-runner-prompt.js` | backward | `buildStewardSystemPrompt`, `stewardContextBudget`, `stewardVisitNotesPrompt` |
| `13h-steward-runner.js` | `13p-steward-runner-actions.js` | backward | `stewardDayCost`, `stewardRecoveryEvents`, `stewardTurnsInWindow` |
| `13h-steward-runner.js` | `13q-steward-runner-turn.js` | backward | `runStewardTurn`, `stewardApplyThreadTier`, `stewardOnInboxBatch`, `stewardRelayChannelFor`, `stewardRelayDeliver`, `stewardResetConversation`, `stewardRunAct`, `stewardVisit` |
| `13i-steward-inbox.js` | `00-boot.js` | backward | `EventStreamHooks`, `RUYI_EVENTS`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `crypto`, `fsp`, `nowIso`, `path`, `paths`, `safeJsonParse`, `text` |
| `13i-steward-inbox.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig`, `safeSessionId` |
| `13i-steward-inbox.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13i-steward-inbox.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `13i-steward-inbox.js` | `02-session-store.js` | backward | `readMissionChangesWithMeta`, `readSessionHeadResilient`, `repairMissionChangeTornTail`, `sessionTextPrefix` |
| `13i-steward-inbox.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnOutcomePending`, `turnSettlers` |
| `13i-steward-inbox.js` | `06i-steward-core.js` | backward | `STEWARD_EVENT_KINDS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardCoveringLastTurn`, `stewardSanitizeText`, `stewardWatchedThread` |
| `13i-steward-inbox.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `13i-steward-inbox.js` | `07-autonomy.js` | backward | `activeAgentRuns` |
| `13i-steward-inbox.js` | `08-agent-runs.js` | backward | `listAgentRuns`, `readAgentRunEvents` |
| `13i-steward-inbox.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13j-steward-tool-base.js` | `00-boot.js` | backward | `WorkDataRootHooks`, `apiFailure`, `decodeTextFileBytes`, `fsp`, `nowIso`, `path`, `paths`, `safeJsonParse`, `text` |
| `13j-steward-tool-base.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig`, `readFileTail`, `safeSessionId`, `tokenOk` |
| `13j-steward-tool-base.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13j-steward-tool-base.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13j-steward-tool-base.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `13j-steward-tool-base.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `detectDanglingTurn`, `foldTurnSummaries`, `listSessions`, `loadSession`, `readSessionHeadResilient`, `repairMissionChangeTornTail`, `sessionDisplayTitle` |
| `13j-steward-tool-base.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride` |
| `13j-steward-tool-base.js` | `03-bridge-guard.js` | backward | `pathWithinRoot` |
| `13j-steward-tool-base.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `redact`, `sanitizeFsSegmentName` |
| `13j-steward-tool-base.js` | `06d-memory-domain.js` | backward | `cleanMemoryDate`, `projectKeyForCwd` |
| `13j-steward-tool-base.js` | `06i-steward-core.js` | backward | `STEWARD_CONFIG_SECRET_PATTERN`, `STEWARD_EXEMPT_DELEGATION_WINDOW_MS`, `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_NOTIFY_WINDOW_MS`, `StewardHooks`, `stewardClipSay`, `stewardMemoryTerms`, `stewardSanitizeText`, `stewardTurnTaint` |
| `13j-steward-tool-base.js` | `10-context-governance.js` | backward | `providerTurnQuotaKey` |
| `13j-steward-tool-base.js` | `13i-steward-inbox.js` | backward | `stewardDir` |
| `13k-steward-threads.js` | `00-boot.js` | backward | `EventStreamHooks`, `ExternalBotHooks`, `SessionFullTextHooks`, `WorkDataMaintenanceHooks`, `dataRoot`, `dataRootAliases`, `fsp`, `nowIso`, `path` |
| `13k-steward-threads.js` | `01-config.js` | backward | `ensureDesktopMcpWarm`, `mutateConfig`, `normalizeWorkspacePathString`, `readConfig`, `safeSessionId` |
| `13k-steward-threads.js` | `01c-runtime-flags.js` | backward | `sessionSearchIndexEnabled` |
| `13k-steward-threads.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES` |
| `13k-steward-threads.js` | `02-session-store.js` | backward | `SESSION_AUTO_SUMMARY_CHARS`, `SESSION_AUTO_TITLE_CHARS`, `SESSION_BRIEF_TITLE_CHARS`, `SESSION_RECENT_REQUEST_CHARS`, `ThreadBatchProposals`, `createSession`, `isUntitledSessionTitle`, `listSessions`, `loadSession`, `missionIndexAdd`, `readInterventions`, `readMissionContainer`, `saveSession`, `sessionDisplayTitle`, `sessionMeta`, `sessionMetaIsSteward`, `sessionMissionId`, `sessionTextPrefix`, `updateSessionMeta`, `withMissionContainerLock`, `writeMissionContainer` |
| `13k-steward-threads.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf`, `sessionPermissionModeOf` |
| `13k-steward-threads.js` | `03-bridge-guard.js` | backward | `pathWithinRoot`, `realpathForContainment` |
| `13k-steward-threads.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13k-steward-threads.js` | `04-permission-runtime.js` | backward | `PermissionWaitHooks`, `activeChildren`, `logEvent`, `redact`, `resolveExternalMcpServers`, `sanitizeFsSegmentName`, `sessionExecutionSnapshot` |
| `13k-steward-threads.js` | `06-provider-engine.js` | backward | `listPlaybooksWithAvailability`, `loadAllPlaybooks`, `normalizePlaybook` |
| `13k-steward-threads.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `13k-steward-threads.js` | `06d-memory-domain.js` | backward | `memoryIsExpired` |
| `13k-steward-threads.js` | `06i-steward-core.js` | backward | `STEWARD_ANSWER_BASIS`, `STEWARD_BRIEF_LIMITS`, `STEWARD_DELIVERABLE_CHARS`, `STEWARD_EXEMPT_INPUT_CHARS`, `STEWARD_QUICK_ANSWER_CHARS`, `STEWARD_QUICK_KIND`, `STEWARD_QUICK_QUESTION_CHARS`, `STEWARD_SESSION_ID`, `STEWARD_WORKSPACE_TABLE_MAX`, `StewardHooks`, `buildStewardBrief`, `deriveStewardThreadState`, `stewardAsksYouForThread`, `stewardAssemblePlaybookPrompt`, `stewardClipSay`, `stewardExemptExcerpt`, `stewardExemptHits`, `stewardExemptInputText`, `stewardExemptScanInput`, `stewardForeignProjection`, `stewardMayAct`, `stewardMayTightenTo`, `stewardOpenAiFallback`, `stewardPendingOneLine`, `stewardPermissionLabel`, `stewardPlaybookMissingInputs`, `stewardRuyiOwnedPath`, `stewardSamePath`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardStoppedRefusal`, `stewardStoppedTarget`, `stewardThreadAwaitingReview`, `stewardThreadDisplayLabel`, `stewardThreadEngineRoute`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardWatchedThread`, `stewardWorkspaceLabels`, `stewardWorkspaceRootFor`, `threadOriginOf`, `waitReasonFor` |
| `13k-steward-threads.js` | `07-autonomy.js` | backward | `DESKTOP_MCP_SERVER_ID` |
| `13k-steward-threads.js` | `08-agent-runs.js` | backward | `stewardThreadLastRunIncomplete` |
| `13k-steward-threads.js` | `10-context-governance.js` | backward | `runSessionTurn` |
| `13k-steward-threads.js` | `12-tool-dispatch.js` | backward | `effectiveSkillSelection`, `loadSkillRegistry`, `toolBudgetFor` |
| `13k-steward-threads.js` | `13-http-router.js` | backward | `sessionSkillRecords` |
| `13k-steward-threads.js` | `13b-api-domain-routes.js` | backward | `steerSessionCore` |
| `13k-steward-threads.js` | `13d-core-domain-routes.js` | backward | `SESSION_SEARCH_MIN_QUERY`, `buildMissionAggregateRows`, `missionPendingCounts`, `searchSessionsByContent`, `sessionSearchScope` |
| `13k-steward-threads.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex`, `overlayMissionCard` |
| `13k-steward-threads.js` | `13j-steward-tool-base.js` | backward | `STEWARD_NOTE_PREFIX`, `STEWARD_NOTE_TEXT_MAX`, `STEWARD_PENDING_SUMMARY_MAX`, `STEWARD_QUICK_ASKS_PER_TURN`, `STEWARD_READ_CHARS_DEFAULT`, `STEWARD_READ_CHARS_MAX`, `STEWARD_READ_CHARS_MIN`, `STEWARD_READ_CLIP_MARK`, `STEWARD_READ_ROW_OVERHEAD`, `STEWARD_READ_TAIL_DEFAULT`, `STEWARD_READ_TAIL_MAX`, `STEWARD_SEARCH_LIMIT_DEFAULT`, `STEWARD_SEARCH_LIMIT_MAX`, `STEWARD_TITLE_MAX`, `stewardAppendDecision`, `stewardBasisOf`, `stewardClampInt`, `stewardContinueAttachments`, `stewardCurrentUserMessage`, `stewardDisplayKind`, `stewardEngineOf`, `stewardFail`, `stewardLastAssistantText`, `stewardLaunchReceipt`, `stewardOtherThreadTitles`, `stewardQuickClosed`, `stewardQuickThread`, `stewardRawKind`, `stewardReadBucket`, `stewardReadMemoryStore`, `stewardReadSessionHead`, `stewardRepeatedMessage`, `stewardSearchRowForModel`, `stewardSearchTimedOut`, `stewardSelectedUploads`, `stewardThreadPermissionMode`, `stewardTurnAssistantText`, `stewardTurnFiles`, `stewardTurnKeyOf`, `stewardTurnQuotaTake`, `stewardTurnTaintedBy`, `stewardUserAskedWatch`, `stewardUserNamed` |
| `13l-steward-ops.js` | `00-boot.js` | backward | `RUYI_EVENTS`, `forEachUsageRow`, `makeId`, `nowIso`, `path`, `text`, `usageDayKey`, `usageDayKeyMemo` |
| `13l-steward-ops.js` | `01-config.js` | backward | `ConfigPatchHooks`, `normalizeConfig`, `safeSessionId` |
| `13l-steward-ops.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES_REQUIRING_CONFIRM` |
| `13l-steward-ops.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13l-steward-ops.js` | `02-session-store.js` | backward | `SESSION_AUTO_TITLE_CHARS`, `loadSession`, `readInterventions`, `sessionTextPrefix` |
| `13l-steward-ops.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf` |
| `13l-steward-ops.js` | `03-bridge-guard.js` | backward | `pathWithinRoot`, `realpathForContainment` |
| `13l-steward-ops.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13l-steward-ops.js` | `04-permission-runtime.js` | backward | `buildMcpConnectorInventory`, `cachedMcpTools`, `redact`, `resolveExternalMcpServers` |
| `13l-steward-ops.js` | `05-claude-engine.js` | backward | `KEY_MASK_PREFIX`, `maskProviders`, `maskedSecretConflictMessage`, `maskedSecretConflicts`, `unmaskSecrets` |
| `13l-steward-ops.js` | `06-provider-engine.js` | backward | `collectAudit`, `draftPlaybookFromSession`, `listPlaybooksWithAvailability`, `peekCapabilities`, `playbookReuseSources`, `toolRequirementsMet` |
| `13l-steward-ops.js` | `06d-memory-domain.js` | backward | `cleanMemoryDate`, `memoryIsExpired`, `memoryProposalLooksSensitive` |
| `13l-steward-ops.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `13l-steward-ops.js` | `06i-steward-core.js` | backward | `STEWARD_CATALOG_DESC_CHARS`, `STEWARD_CATALOG_ROWS`, `STEWARD_EXEMPT_CATEGORY_LABELS`, `STEWARD_EYES_CHARS`, `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_NOTIFY_KINDS`, `STEWARD_NOTIFY_TEXT_CHARS`, `STEWARD_SESSION_ID`, `StewardHooks`, `isStewardToolName`, `stewardAutoAskIndirect`, `stewardAutoAskScanIncomplete`, `stewardAutoAskSensitiveKind`, `stewardConfigHelpFor`, `stewardConfigTierFor`, `stewardExemptDelegationVerdict`, `stewardExemptHits`, `stewardExemptReason`, `stewardExemptRiskNote`, `stewardExemptScanInput`, `stewardForeignProjection`, `stewardMayAct`, `stewardMemoryTerms`, `stewardPaidSubmissionReason`, `stewardPermissionLabel`, `stewardPermissionRank`, `stewardSamePath`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardStateLabel`, `stewardStoppedRefusal`, `stewardStoppedTarget`, `stewardTermJaccard`, `stewardThreadArtifactFiles`, `stewardWatchedThread`, `stewardWorkspaceRootFor`, `threadOriginOf` |
| `13l-steward-ops.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `bridgedToolDisabledByPolicy`, `buildOpenAiTools`, `buildToolCatalog`, `httpRequestInternalTargetReason`, `nativeToolDisabledByPolicy`, `nativeToolTier`, `readAgentRunSnapshot`, `searchToolCatalog`, `webPayloadReason` |
| `13l-steward-ops.js` | `08-agent-runs.js` | backward | `agentRunPermissionMode`, `classifyRunResumeTier`, `listAgentRuns` |
| `13l-steward-ops.js` | `11-native-tools.js` | backward | `privacySourceMark`, `privacySourceViews`, `webFetch`, `webSearch` |
| `13l-steward-ops.js` | `12-tool-dispatch.js` | backward | `TOOL_HANDLERS`, `buildWorkbenchSelfStatus`, `computeHealth`, `effectiveSkillSelection`, `loadSkillRegistry`, `toolBudgetFor` |
| `13l-steward-ops.js` | `13-http-router.js` | backward | `setSessionSkillsCore` |
| `13l-steward-ops.js` | `13d-core-domain-routes.js` | backward | `agentRunActionCommand`, `buildMissionAggregateRows`, `decideIntervention`, `missionRunDigest` |
| `13l-steward-ops.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13l-steward-ops.js` | `13f-native-tool-schemas.js` | backward | `MCP_TOOLS` |
| `13l-steward-ops.js` | `13i-steward-inbox.js` | backward | `stewardInboxPendingState`, `stewardInboxRead`, `stewardInboxState` |
| `13l-steward-ops.js` | `13j-steward-tool-base.js` | backward | `STEWARD_AUDIT_LIMIT_DEFAULT`, `STEWARD_AUDIT_LIMIT_MAX`, `STEWARD_MEMORY_MERGED_FROM_MAX`, `STEWARD_MISSIONS_LIMIT_DEFAULT`, `STEWARD_MISSIONS_LIMIT_MAX`, `STEWARD_PLAYBOOK_DRAFTS_PER_TURN`, `STEWARD_RUNS_MAX`, `stewardAppendDecision`, `stewardBasisOf`, `stewardClampInt`, `stewardEngineOf`, `stewardExemptDelegatedLog`, `stewardExemptDelegationRecord`, `stewardExemptDelegationsInWindow`, `stewardExemptLiveTurn`, `stewardFail`, `stewardLiveTurnPermissionMode`, `stewardMarkTurnTainted`, `stewardMemoryScopeMatches`, `stewardMemoryScopeOf`, `stewardMutateMemory`, `stewardNormalizeMemoryScope`, `stewardNotifiesInWindow`, `stewardNotifyRecord`, `stewardRawKind`, `stewardReadBucket`, `stewardReadMemoryStore`, `stewardReadSessionHead`, `stewardThreadPermissionMode`, `stewardTurnKeyOf`, `stewardTurnQuotaRefund`, `stewardTurnQuotaTake`, `stewardTurnTaintedBy` |
| `13l-steward-ops.js` | `13k-steward-threads.js` | backward | `stewardExemptPendingSummary`, `stewardKnownWorkspaces`, `stewardMissionExists`, `stewardResolveThreadCwd`, `stewardSeatedByUser`, `stewardSeatedFail`, `stewardSkillWorkspace`, `stewardToolCallLine`, `stewardToolCallVerdict`, `stewardUserDirected`, `stewardWorkspaceNameOf` |
| `13l1-steward-resource-scope.js` | `04-permission-runtime.js` | backward | `buildMcpConnectorInventory`, `cachedMcpToolNames`, `resolveExternalMcpServers` |
| `13l1-steward-resource-scope.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `13l1-steward-resource-scope.js` | `06i-steward-core.js` | backward | `StewardHooks` |
| `13l1-steward-resource-scope.js` | `12-tool-dispatch.js` | backward | `loadSkillRegistry` |
| `13l1-steward-resource-scope.js` | `13j-steward-tool-base.js` | backward | `stewardFail` |
| `13l1-steward-resource-scope.js` | `13k-steward-threads.js` | backward | `stewardSkillWorkspace` |
| `13l1-steward-resource-scope.js` | `13l-steward-ops.js` | backward | `stewardRankResources` |
| `13m-steward-runner-base.js` | `00-boot.js` | backward | `SESSION_SCHEMA`, `nowIso`, `paths` |
| `13m-steward-runner-base.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES`, `normalizeAgentCliType` |
| `13m-steward-runner-base.js` | `02-session-store.js` | backward | `loadSession`, `saveSession` |
| `13m-steward-runner-base.js` | `02e-session-engine-route.js` | backward | `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig` |
| `13m-steward-runner-base.js` | `04-permission-runtime.js` | backward | `logEvent`, `stopSession` |
| `13m-steward-runner-base.js` | `06-provider-engine.js` | backward | `ERROR_CLASSES` |
| `13m-steward-runner-base.js` | `06i-steward-core.js` | backward | `STEWARD_PERMISSION_MODE`, `STEWARD_SESSION_ID`, `STEWARD_SESSION_TITLE`, `stewardSanitizeText` |
| `13n-steward-arbiter.js` | `00-boot.js` | backward | `OVERLAY_ID`, `RUYI_EVENTS`, `crypto`, `forEachUsageRow`, `fs`, `path`, `usageDayKey`, `usageDayKeyMemo`, `usageRangeLowerMs` |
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
| `13o-steward-runner-prompt.js` | `06i-steward-core.js` | backward | `STEWARD_DIGEST_LIMITS`, `STEWARD_KNOWN_WORKSPACE_LIMITS`, `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_SESSION_ID`, `STEWARD_WORKSPACE_TABLE_MAX`, `StewardHooks`, `buildStewardDigestLine`, `isStewardToolName`, `stewardActConfirmSpec`, `stewardForeignProjection`, `stewardSanitizeText`, `stewardThreadAwaitingReview`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardTrimSayAtSentence`, `stewardWatchedThread`, `waitReasonFor` |
| `13o-steward-runner-prompt.js` | `06j-scheduler-core.js` | backward | `normalizeSchedulerTask` |
| `13o-steward-runner-prompt.js` | `07-autonomy.js` | backward | `nativeToolSchema` |
| `13o-steward-runner-prompt.js` | `08-agent-runs.js` | backward | `parseStructuredAgentOutput`, `stewardThreadLastRunIncomplete` |
| `13o-steward-runner-prompt.js` | `12-tool-dispatch.js` | backward | `jsonSchemaObjectProblems` |
| `13o-steward-runner-prompt.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex`, `overlayMissionCard` |
| `13o-steward-runner-prompt.js` | `13j-steward-tool-base.js` | backward | `stewardMemoryScopeLabel`, `stewardQuickThread`, `stewardRawKind`, `stewardReadSessionHead`, `stewardThreadPermissionMode` |
| `13o-steward-runner-prompt.js` | `13k-steward-threads.js` | backward | `stewardCanonWorkspacePath`, `stewardFoldWorkspacePath`, `stewardKnownWorkspaces`, `stewardSeatedByUser`, `stewardThreadDisplayTitle` |
| `13o-steward-runner-prompt.js` | `13m-steward-runner-base.js` | backward | `STEWARD_ACTION_HOOKS`, `STEWARD_ACTS_MAX`, `STEWARD_ACT_CONFIRM_LABEL_MAX`, `STEWARD_ACT_CONFIRM_VALUE_CHARS`, `STEWARD_ACT_LABEL_MAX`, `STEWARD_DECIDE_LABELS`, `STEWARD_MEMORY_BLOCK_CHARS`, `STEWARD_MEMORY_VETOED_BLOCK_CHARS`, `STEWARD_MEMORY_VETOED_MAX`, `STEWARD_RUN_ACTION_LABELS`, `STEWARD_SAY_CEILING`, `STEWARD_TOOL_LABELS`, `STEWARD_WHY_MAX` |
| `13o-steward-runner-prompt.js` | `13n-steward-arbiter.js` | backward | `stewardArbiterWait` |
| `13p-steward-runner-actions.js` | `00-boot.js` | backward | `crypto`, `forEachUsageRow`, `nowIso`, `usageDayKey`, `usageDayKeyMemo`, `usageRangeLowerMs` |
| `13p-steward-runner-actions.js` | `01-config.js` | backward | `configValueEquals`, `safeSessionId` |
| `13p-steward-runner-actions.js` | `02-session-store.js` | backward | `SESSION_AUTO_TITLE_CHARS`, `SESSION_LOAD_OMIT_PROVIDER`, `detectDanglingTurn`, `loadSession`, `mutateSession`, `readInterventions`, `sessionDisplayTitle`, `sessionTodosSignature` |
| `13p-steward-runner-actions.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13p-steward-runner-actions.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnOutcomePending`, `turnSettlers` |
| `13p-steward-runner-actions.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `13p-steward-runner-actions.js` | `06i-steward-core.js` | backward | `STEWARD_ANSWER_BASIS`, `STEWARD_EXEMPT_CATEGORY_LABELS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardActConfirmSpec`, `stewardAsksYouForThread`, `stewardForeignProjection`, `stewardHumanizeIds`, `stewardMayAct`, `stewardPermissionLabel`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardStoppedRefusal`, `stewardStoppedTarget`, `stewardWatchedThread` |
| `13p-steward-runner-actions.js` | `06j-scheduler-core.js` | backward | `schedulerMayHaveExecuted` |
| `13p-steward-runner-actions.js` | `13g-steward.js` | backward | `stewardAuthorizeExternalContext`, `stewardExternalOwnerDirected` |
| `13p-steward-runner-actions.js` | `13i-steward-inbox.js` | backward | `stewardThreadBackgroundBusy` |
| `13p-steward-runner-actions.js` | `13j-steward-tool-base.js` | backward | `stewardAppendDecision`, `stewardFail`, `stewardLastAssistantText`, `stewardReadSessionHead`, `stewardThreadPermissionMode`, `stewardTurnTaintedBy` |
| `13p-steward-runner-actions.js` | `13k-steward-threads.js` | backward | `stewardSeatedByUser` |
| `13p-steward-runner-actions.js` | `13l-steward-ops.js` | backward | `stewardReadRunSnapshot`, `stewardRunResumeTier` |
| `13p-steward-runner-actions.js` | `13m-steward-runner-base.js` | backward | `STEWARD_ACTION_HOOKS`, `STEWARD_ACTS_MAX`, `STEWARD_ACT_LABEL_MAX`, `STEWARD_CONTINUE_FRESH_MS`, `STEWARD_CONTINUE_PROMPT`, `STEWARD_INBOX_DELIVERABLE_CHARS`, `STEWARD_INBOX_EVENTS_PER_TURN`, `STEWARD_INBOX_EVENT_CHARS`, `STEWARD_INBOX_MESSAGE_CHARS`, `STEWARD_SELF_SERVE_ATTEMPT_MAX`, `STEWARD_SELF_SERVE_RETRY_WINDOW_MS`, `STEWARD_TURN_DAY_MS`, `STEWARD_TURN_WINDOW_MS`, `stewardFailureExplain`, `stewardRunnerRuntime` |
| `13p-steward-runner-actions.js` | `13o-steward-runner-prompt.js` | backward | `stewardActConfirmLines`, `stewardActLabel`, `stewardNormalizeAct`, `stewardThreadDigestRows` |
| `13q-steward-runner-turn.js` | `00-boot.js` | backward | `OVERLAY_ID`, `RUYI_EVENTS`, `WorkDataMaintenanceHooks`, `crypto`, `fsp`, `makeId`, `nowIso`, `path`, `runKeyedChain` |
| `13q-steward-runner-turn.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig`, `safeSessionId` |
| `13q-steward-runner-turn.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13q-steward-runner-turn.js` | `02-session-store.js` | backward | `loadSession`, `mutateSession`, `readSessionNotes`, `sessionTextPrefix`, `waitMissionTurnSettled`, `writeSessionNotes` |
| `13q-steward-runner-turn.js` | `02e-session-engine-route.js` | backward | `normalizeSessionEngineRoute` |
| `13q-steward-runner-turn.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `normalizeQuestionAnswer`, `pendingPermissions`, `pendingQuestions`, `promptDeadlineIsReal`, `stopSession`, `turnSettlers` |
| `13q-steward-runner-turn.js` | `06i-steward-core.js` | backward | `STEWARD_DIGEST_LIMITS`, `STEWARD_EVENT_KINDS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardOpenAiFallback`, `stewardPendingOneLine`, `stewardSanitizeText`, `stewardThreadEngineRoute`, `waitReasonFor` |
| `13q-steward-runner-turn.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `13q-steward-runner-turn.js` | `10-context-governance.js` | backward | `runSessionTurn` |
| `13q-steward-runner-turn.js` | `13b-api-domain-routes.js` | backward | `steerSessionCore` |
| `13q-steward-runner-turn.js` | `13d-core-domain-routes.js` | backward | `decideIntervention` |
| `13q-steward-runner-turn.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13q-steward-runner-turn.js` | `13g-steward.js` | backward | `stewardAuthorizeExternalContext` |
| `13q-steward-runner-turn.js` | `13i-steward-inbox.js` | backward | `stewardDir`, `stewardInboxRead`, `stewardPendingKeyOf`, `stewardPendingStillOpen`, `stewardPresenceRows`, `stewardViewingSessionIds` |
| `13q-steward-runner-turn.js` | `13j-steward-tool-base.js` | backward | `_stewardReadBudget`, `stewardFail`, `stewardReadSessionHead` |
| `13q-steward-runner-turn.js` | `13k-steward-threads.js` | backward | `stewardErrorDetail`, `stewardLaunchingTurns`, `stewardMediatesPermissions` |
| `13q-steward-runner-turn.js` | `13l-steward-ops.js` | backward | `stewardDecideAttempted` |
| `13q-steward-runner-turn.js` | `13m-steward-runner-base.js` | backward | `STEWARD_ACTION_HOOKS`, `STEWARD_ACTS_MAX`, `STEWARD_BLOCKING_DEBOUNCE_MS`, `STEWARD_DEBOUNCE_MS`, `STEWARD_DIGEST_KIND_TEXT`, `STEWARD_INBOX_EVENTS_PER_TURN`, `STEWARD_PENDING_LIST_MAX`, `STEWARD_PREEMPT_WAIT_MS`, `STEWARD_QUICK_DEBOUNCE_MS`, `STEWARD_TOOL_LABELS`, `STEWARD_USER_QUEUE_WAIT_MS`, `STEWARD_VIEW_HELD_MAX`, `STEWARD_VIEW_RECHECK_MS`, `STEWARD_VISITS_DIR`, `STEWARD_VISITS_KEEP`, `STEWARD_VISIT_DIGEST_MAX`, `STEWARD_VISIT_SCHEMA`, `ensureStewardSession`, `stewardAbortInflight`, `stewardRunnerRuntime` |
| `13q-steward-runner-turn.js` | `13n-steward-arbiter.js` | backward | `stewardArbiterWait` |
| `13q-steward-runner-turn.js` | `13o-steward-runner-prompt.js` | backward | `stewardActLabel`, `stewardParseReply`, `stewardThreadDigestRows` |
| `13q-steward-runner-turn.js` | `13p-steward-runner-actions.js` | backward | `stewardCircuitCheck`, `stewardDowngradeActions`, `stewardExecuteActions`, `stewardHumanizeSay`, `stewardInboxMessage`, `stewardLastAssistantContent`, `stewardLastAssistantFinalSegment`, `stewardSelfServeInbox`, `stewardStampReply`, `stewardTriggerStamp` |
| `13r-event-stream.js` | `00-boot.js` | backward | `EventStreamHooks`, `OVERLAY_ID`, `RUYI_EVENTS`, `URL`, `apiFailure`, `nowIso` |
| `13r-event-stream.js` | `01-config.js` | backward | `safeSessionId`, `send` |
| `13r-event-stream.js` | `02-session-store.js` | backward | `readMissionSessionHead`, `sessionDisplayTitle`, `sessionMissionId`, `sessionTextPrefix` |
| `13r-event-stream.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13r-event-stream.js` | `04-permission-runtime.js` | backward | `activeChildren`, `sessionExecutionSnapshot`, `subscribeActiveChildEvents` |
| `13r-event-stream.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `stewardThreadAwaitingReview`, `stewardThreadStateFromHead`, `stewardWatchedThread`, `threadOriginOf` |
| `13r-event-stream.js` | `08-agent-runs.js` | backward | `stewardThreadLastRunIncomplete` |
| `13r-event-stream.js` | `13d-core-domain-routes.js` | backward | `missionPendingCounts` |
| `13s-scheduler.js` | `00-boot.js` | backward | `RUYI_EVENTS`, `URL`, `WorkDataMaintenanceHooks`, `apiFailure`, `fs`, `fsp`, `json`, `makeId`, `nowIso`, `path`, `paths`, `safeDecodeURIComponent`, `text` |
| `13s-scheduler.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig`, `readJsonBody`, `send` |
| `13s-scheduler.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES` |
| `13s-scheduler.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13s-scheduler.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `13s-scheduler.js` | `02-session-store.js` | backward | `createSession`, `loadSession`, `repairMissionChangeTornTail`, `saveSession`, `sessionSchedulerTurnReceipt`, `updateSessionMeta` |
| `13s-scheduler.js` | `04-permission-runtime.js` | backward | `logEvent`, `stopSession`, `turnSettlers` |
| `13s-scheduler.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardAssemblePlaybookPrompt`, `stewardPermissionRank` |
| `13s-scheduler.js` | `06j-scheduler-core.js` | backward | `SCHEDULER_LIMITS`, `SCHEDULER_MAY_HAVE_EXECUTED`, `SCHEDULER_PHASES`, `SchedulerHooks`, `describeSchedule`, `missedOccurrence`, `nextFireAt`, `normalizeSchedulerTask`, `occurrenceKey`, `schedulerFail` |
| `13s-scheduler.js` | `07-autonomy.js` | backward | `schedulerAskWaitSessions` |
| `13s-scheduler.js` | `10-context-governance.js` | backward | `runSessionTurn` |
| `13t-steward-schedule.js` | `00-boot.js` | backward | `fsp`, `makeId`, `nowIso` |
| `13t-steward-schedule.js` | `01-config.js` | backward | `readConfig`, `safeSessionId` |
| `13t-steward-schedule.js` | `02-session-store.js` | backward | `sessionTextPrefix` |
| `13t-steward-schedule.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardSanitizeText` |
| `13t-steward-schedule.js` | `06j-scheduler-core.js` | backward | `SCHEDULER_LIMITS`, `SchedulerHooks`, `describeSchedule`, `nextFireAt`, `normalizeSchedulerTask`, `schedulerMayHaveExecuted` |
| `13t-steward-schedule.js` | `13g-steward.js` | backward | `stewardToolHandler` |
| `13t-steward-schedule.js` | `13i-steward-inbox.js` | backward | `stewardAppendInboxRows`, `stewardClipSummary`, `stewardInboxRowDedupeKeys`, `stewardIsoAt`, `stewardLoadState`, `stewardRuntime` |
| `13t-steward-schedule.js` | `13j-steward-tool-base.js` | backward | `stewardAppendDecision`, `stewardFail`, `stewardRawKind`, `stewardReadSessionHead` |
| `13t-steward-schedule.js` | `13k-steward-threads.js` | backward | `stewardCanonWorkspacePath`, `stewardDeriveThreadCwd`, `stewardUnattendedByModel`, `stewardValidateCwd` |
| `13t-steward-schedule.js` | `13q-steward-runner-turn.js` | backward | `stewardEnsureOpenAiRoute` |
| `13t-steward-schedule.js` | `13s-scheduler.js` | backward | `schedulerClockNow`, `schedulerEmitChanged`, `schedulerEnabled`, `schedulerEnsureTimer`, `schedulerLoad`, `schedulerReadFireRows`, `schedulerRunNow`, `schedulerRuntime`, `schedulerSaveTasks`, `schedulerStorageFailure`, `schedulerTaskAdmission`, `schedulerTaskEncodingPreflight`, `schedulerTaskPayload` |
| `13u-migration-center.js` | `00-boot.js` | backward | `MigrationHooks`, `SKILL_ID_RE`, `VERSION`, `WorkDataMaintenanceHooks`, `agentCliHomes`, `crypto`, `externalRoot`, `findRuyiPackageRootFor`, `fs`, `fsp`, `installRegistryPath`, `nowIso`, `os`, `path`, `paths`, `readInstallRegistry`, `ruyiPackageInfo`, `safeJsonParse`, `samePathKey`, `tildePath` |
| `13u-migration-center.js` | `01-config.js` | backward | `agentMcpImportSources`, `atomicWriteJson`, `classifyAgentMcpCandidate`, `generateMcpConfig`, `kimiMcpManagedIds`, `mutateConfig`, `readConfig` |
| `13u-migration-center.js` | `01aa-work-data-tree.js` | backward | `WorkDataTree` |
| `13u-migration-center.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13u-migration-center.js` | `01n-work-data-crypto.js` | backward | `WorkDataCrypto` |
| `13u-migration-center.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13u-migration-center.js` | `01r-work-data-chunks.js` | backward | `WorkDataChunks` |
| `13u-migration-center.js` | `01t-work-data-recovery.js` | backward | `WorkDataRecovery` |
| `13u-migration-center.js` | `01x-work-data-migration-codecs.js` | backward | `WorkDataMigrationCodecs` |
| `13u-migration-center.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `13u-migration-center.js` | `04-permission-runtime.js` | backward | `_parseTomlMcpServers`, `_tomlKeyPath`, `logEvent`, `parseMcpConfigFile`, `safeUrlForDisplay` |
| `13u-migration-center.js` | `05-claude-engine.js` | backward | `sanitizeExternalMcpServer` |
| `13u-migration-center.js` | `06d-memory-domain.js` | backward | `syncAgentInstructionImports` |
| `13u-migration-center.js` | `12-tool-dispatch.js` | backward | `SKILL_IMPORT_RECORD`, `SKILL_IMPORT_SOURCES`, `claudePluginSkillDirs`, `readSkillDir`, `readSkillImportRecord`, `writeSkillImportRecord` |
| `13v-external-channel-protocols.js` | `00-boot.js` | backward | `crypto` |
| `13w-external-bots.js` | `00-boot.js` | backward | `ExternalBotHooks`, `OVERLAY_ID`, `URL`, `WorkDataMaintenanceHooks`, `apiFailure`, `crypto`, `fsp`, `json`, `makeId`, `nowIso`, `path`, `paths`, `runKeyedChain` |
| `13w-external-bots.js` | `01-config.js` | backward | `atomicWriteJson`, `originOk`, `readConfig`, `send`, `tokenOk` |
| `13w-external-bots.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13w-external-bots.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13w-external-bots.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID` |
| `13w-external-bots.js` | `13q-steward-runner-turn.js` | backward | `runStewardTurn` |
| `13w-external-bots.js` | `13v-external-channel-protocols.js` | backward | `ExternalChannelProtocols` |
| `13w-external-bots.js` | `13x-external-channel-delivery.js` | backward | `ExternalChannelDelivery` |
| `13w-external-bots.js` | `13y-external-bot-credentials.js` | backward | `ExternalBotCredentials` |
| `13w-external-bots.js` | `13z-external-bot-discovery.js` | backward | `ExternalBotDiscovery` |
| `13w1-external-remote-views.js` | `00-boot.js` | backward | `ExternalBotHooks`, `OVERLAY_ID`, `crypto`, `fs`, `makeId`, `nowIso`, `runKeyedChain` |
| `13w1-external-remote-views.js` | `01-config.js` | backward | `configReadFence`, `readConfig` |
| `13w1-external-remote-views.js` | `02-session-store.js` | backward | `armInterventionJournal`, `interventionFilePath`, `readInterventionDecisionReceipt`, `readInterventionJournalProof`, `readInterventionsWithMeta`, `readSessionHeadResilient`, `sessionDiskWriteSeqOf` |
| `13w1-external-remote-views.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13w1-external-remote-views.js` | `04-permission-runtime.js` | backward | `assertInterventionConsumer`, `interventionHumanConsumers`, `pendingPlans` |
| `13w1-external-remote-views.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `agentRunFile`, `readAgentRunSnapshot` |
| `13w1-external-remote-views.js` | `13d-core-domain-routes.js` | backward | `canonicalDecisionValue`, `decideIntervention`, `interventionDecisionFingerprint`, `normalizeContractQuestionDecision`, `pendingInterventionRefs` |
| `13w1-external-remote-views.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13w1-external-remote-views.js` | `13v-external-channel-protocols.js` | backward | `ExternalChannelProtocols` |
| `13w1-external-remote-views.js` | `13w-external-bots.js` | backward | `EXTERNAL_BOT_LIMITS`, `EXTERNAL_BOT_REMOTE`, `externalBotChains`, `externalBotConnectionFingerprint`, `externalBotCredentialSnapshot`, `externalBotDeliveries`, `externalBotError`, `externalBotHumanAdmission`, `externalBotIdentity`, `externalBotOwnerMatches`, `externalBotReadState`, `externalBotRemoteBinding`, `externalBotRemoteCodeHash`, `externalBotRemoteCodeMatches`, `externalBotRemoteCommand`, `externalBotRemoteDedupe`, `externalBotRemoteDigest`, `externalBotRemoteHash`, `externalBotRemoteKeys`, `externalBotRemoteNewCode`, `externalBotRemoteOfferId`, `externalBotRemoteRecord`, `externalBotRetentionHash`, `externalBotUpgradeRemoteState`, `externalBotVerifiedIngressTickets`, `externalBotWorkerStopped`, `externalBotWriteState` |
| `13y-external-bot-credentials.js` | `00-boot.js` | backward | `crypto`, `fsp`, `path`, `paths`, `runKeyedChain` |
| `13y-external-bot-credentials.js` | `01-config.js` | backward | `DurableJsonStore` |
| `13y-external-bot-credentials.js` | `01aa-work-data-tree.js` | backward | `WorkDataTree` |
| `13y-external-bot-credentials.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `14-main.js` | `00-boot.js` | backward | `CONFIG_SCHEMA`, `DesktopLifetimeHooks`, `EventStreamHooks`, `MigrationHooks`, `RUYI_EVENTS`, `ThreadWorkspace`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataMaintenanceRuntimeHooks`, `WorkDataRootHooks`, `apiSessionIdInvalid`, `apiSessionNotFound`, `appendUsageLedger`, `buildUsageSummary`, `createNdjsonLineFeeder`, `crypto`, `dataRoot`, `flushUsageLedgerSync`, `forEachUsageRow`, `fs`, `fsp`, `hashArgs`, `neutralizeFenceTag`, `path`, `paths`, `readUsageRows`, `runKeyedChain`, `samePathKey`, `spawnDetachedChecked`, `usageLedgerCacheStats` |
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
| `14-main.js` | `07-autonomy.js` | backward | `ACC_POLICY_TOOL_FAMILIES`, `NATIVE_TOOL_PACKS`, `NATIVE_TOOL_TIER`, `accPolicyHiddenToolNames`, `adaptiveMetaToolSchemas`, `applyAgentWorktree`, `bridgedToolTier`, `buildClaudeAgentDefinitions`, `buildOpenAiTools`, `buildToolCatalog`, `classifyClaudeSubagentFailure`, `classifyRuntimeToolFailure`, `classifyToolPacks`, `compareToolRetrievalShadow`, `createAgentWorktree`, `createToolLoadingState`, `dropPolicyDisabledBridgedTools`, `fetchOpenAiModels`, `finalizeAgentWorktree`, `getAgentRoleLibrary`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolSchema`, `openAiStreamOnce`, `readClaudeProjectAgentRoles`, `requestNativePermission`, `saveProjectAgentRoles`, `schedulerAskWaitSessions`, `searchToolCatalog`, `toolArgsSkeleton`, `toolDisabledByPolicy`, `toolPackForName` |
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
