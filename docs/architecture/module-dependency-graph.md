# 后端模块依赖图（第 103b／104 波）

> 本文件由 `node dev-harness/module-dependency-graph.js --write` 从 `app/src/manifest.json` 与源码生成。请勿手改。
> `provides/requires` 是构建期拼接作用域的显式契约；运行时仍执行单文件 `app/server.js`。

## 摘要

| 模块 | 顶层符号 | 跨模块符号引用 | 模块边 | 前向边 | 重复导出 | 强连通分量 |
|---:|---:|---:|---:|---:|---:|---:|
| 215 | 6729 | 6978 | 1568 | 66 | 0 | 1 |

“前向边”表示较早拼接的模块引用较晚模块，依赖函数提升或延迟执行；它不是自动判错，但已由债务上限锁住，禁止无评审增加。

## 模块清单

| # | 模块 | 层 | provides | requires | 直接依赖 |
|---:|---|---|---:|---:|---:|
| 0 | `00-boot.js` | bootstrap | 200 | 7 | 4 |
| 1 | `00b-ruyi-names.js` | bootstrap | 6 | 0 | 0 |
| 2 | `00c-program-start.js` | bootstrap | 15 | 0 | 0 |
| 3 | `00d-this-computer.js` | bootstrap | 3 | 1 | 1 |
| 4 | `00e-thread-memory.js` | bootstrap | 38 | 0 | 0 |
| 5 | `01b-route-auth.js` | foundation | 1 | 0 | 0 |
| 6 | `01c-runtime-flags.js` | foundation | 42 | 0 | 0 |
| 7 | `01d-win-cmdline.js` | foundation | 17 | 4 | 1 |
| 8 | `01e-permission-modes.js` | foundation | 24 | 1 | 1 |
| 9 | `01f-agent-cli-types.js` | foundation | 12 | 1 | 1 |
| 10 | `01g-server-ownership.js` | foundation | 1 | 0 | 0 |
| 11 | `01i-privacy-rules.js` | foundation | 1 | 0 | 0 |
| 12 | `01h-privacy-core.js` | foundation | 1 | 1 | 1 |
| 13 | `01m-privacy-regex.js` | foundation | 1 | 1 | 1 |
| 14 | `01j-local-crypto.js` | foundation | 1 | 0 | 0 |
| 15 | `01w-provider-connection.js` | foundation | 3 | 0 | 0 |
| 16 | `01-config.js` | foundation | 259 | 92 | 15 |
| 17 | `01k-credential-vault.js` | foundation | 1 | 8 | 4 |
| 18 | `01l-credential-recovery.js` | foundation | 2 | 13 | 3 |
| 19 | `01p-work-data-store.js` | foundation | 1 | 0 | 0 |
| 20 | `01q-work-data-records.js` | foundation | 1 | 0 | 0 |
| 21 | `01s-work-data-journals.js` | foundation | 1 | 1 | 1 |
| 22 | `01v-data-signs.js` | foundation | 1 | 0 | 0 |
| 23 | `01v-work-data-manifest.js` | foundation | 1 | 0 | 0 |
| 24 | `01z-work-data-root-authority.js` | foundation | 1 | 8 | 3 |
| 25 | `02c-turn-segments.js` | foundation | 13 | 0 | 0 |
| 26 | `02d-session-overrides.js` | foundation | 38 | 6 | 2 |
| 27 | `02e-session-engine-route.js` | foundation | 15 | 4 | 1 |
| 28 | `02f-turn-effect-kinds.js` | foundation | 27 | 0 | 0 |
| 29 | `02g-command-looks.js` | foundation | 1 | 0 | 0 |
| 30 | `02h-command-kinds.js` | foundation | 1 | 0 | 0 |
| 31 | `02i-progress-ledger.js` | foundation | 4 | 0 | 0 |
| 32 | `02-session-store.js` | foundation | 601 | 130 | 22 |
| 33 | `03a-attachment-text.js` | foundation | 3 | 0 | 0 |
| 34 | `03-bridge-guard.js` | foundation | 181 | 55 | 12 |
| 35 | `03a-privacy-gateway.js` | foundation | 1 | 3 | 3 |
| 36 | `03aa-thread-workspace.js` | unclassified | 1 | 1 | 1 |
| 37 | `03ab-second-folder.js` | unclassified | 1 | 27 | 4 |
| 38 | `03b-privacy-local-drive.js` | foundation | 1 | 0 | 0 |
| 39 | `03c-component-rules.js` | foundation | 2 | 0 | 0 |
| 40 | `03d-component-words.js` | foundation | 1 | 0 | 0 |
| 41 | `04-visual-pipeline.js` | foundation | 2 | 0 | 0 |
| 42 | `03c-model-dispatch-context.js` | foundation | 1 | 0 | 0 |
| 43 | `04l-mcp-protocol.js` | foundation | 1 | 0 | 0 |
| 44 | `04n-component-tools.js` | foundation | 1 | 0 | 0 |
| 45 | `04m-question-form.js` | foundation | 1 | 0 | 0 |
| 46 | `04-permission-runtime.js` | foundation | 273 | 84 | 24 |
| 47 | `04-desktop-shell.js` | foundation | 1 | 15 | 5 |
| 48 | `04f-toolbox-services.js` | foundation | 46 | 26 | 5 |
| 49 | `04h-provider-http.js` | foundation | 32 | 3 | 3 |
| 50 | `04ha-provider-history-fit.js` | unclassified | 43 | 0 | 0 |
| 51 | `04i-provider-anthropic.js` | foundation | 71 | 3 | 3 |
| 52 | `04ic-effort-levels.js` | unclassified | 1 | 3 | 2 |
| 53 | `04i-provider-wire.js` | foundation | 101 | 36 | 5 |
| 54 | `04ig-talk-wire.js` | unclassified | 1 | 1 | 1 |
| 55 | `04ib-model-sight.js` | unclassified | 2 | 6 | 4 |
| 56 | `04j-hanzi-pinyin.js` | foundation | 1 | 0 | 0 |
| 57 | `04j-voice-lexicon.js` | foundation | 1 | 0 | 0 |
| 58 | `04j-voice-learn.js` | foundation | 1 | 2 | 2 |
| 59 | `04ja-hyperlink-modules.js` | unclassified | 2 | 4 | 1 |
| 60 | `04jb-hyperlink-index.js` | unclassified | 1 | 2 | 1 |
| 61 | `04jbf-hyperlink-findings.js` | unclassified | 1 | 1 | 1 |
| 62 | `04jbm-page-sentences.js` | unclassified | 1 | 0 | 0 |
| 63 | `04jbn-hyperlink-names.js` | unclassified | 1 | 3 | 3 |
| 64 | `04jc-hyperlink-receipts.js` | unclassified | 1 | 9 | 5 |
| 65 | `04jd-hyperlink-tasks.js` | unclassified | 1 | 2 | 2 |
| 66 | `04je-hyperlink-files.js` | unclassified | 1 | 4 | 2 |
| 67 | `04jf-hyperlink-timeline.js` | unclassified | 1 | 4 | 4 |
| 68 | `04jg-hyperlink-tickets.js` | unclassified | 1 | 4 | 2 |
| 69 | `04jh-hyperlink-threads.js` | unclassified | 1 | 0 | 0 |
| 70 | `04js-motion-policy.js` | unclassified | 1 | 0 | 0 |
| 71 | `04jsa-motion-timing.js` | unclassified | 1 | 1 | 1 |
| 72 | `04jss-motion-phases.js` | unclassified | 1 | 2 | 2 |
| 73 | `04jt-motion-assessment.js` | unclassified | 1 | 3 | 3 |
| 74 | `04ju-hyperlink-catalog.js` | unclassified | 2 | 10 | 7 |
| 75 | `04jub-hyperlink-shelf.js` | unclassified | 1 | 6 | 5 |
| 76 | `04jw-hyperlink-transfer.js` | unclassified | 1 | 2 | 2 |
| 77 | `04jx-hyperlink-sync.js` | unclassified | 2 | 2 | 2 |
| 78 | `04jy-motion-evidence.js` | unclassified | 1 | 3 | 3 |
| 79 | `04jya-motion-intent.js` | unclassified | 1 | 2 | 2 |
| 80 | `04jyb-motion-coach.js` | unclassified | 1 | 3 | 3 |
| 81 | `04jyc-motion-set.js` | unclassified | 1 | 3 | 3 |
| 82 | `04jyd-motion-sequence.js` | unclassified | 1 | 2 | 2 |
| 83 | `04jye-motion-revision.js` | unclassified | 1 | 5 | 5 |
| 84 | `04jyf-motion-costs.js` | unclassified | 1 | 1 | 1 |
| 85 | `04jyg-motion-card.js` | unclassified | 1 | 2 | 2 |
| 86 | `04jyh-motion-causes.js` | unclassified | 1 | 1 | 1 |
| 87 | `04jyz-motion-brief.js` | unclassified | 1 | 14 | 13 |
| 88 | `04jz-hyperlink-plans.js` | unclassified | 2 | 5 | 4 |
| 89 | `04k-hyperlink.js` | foundation | 0 | 47 | 19 |
| 90 | `04ka-motion-library.js` | unclassified | 1 | 8 | 7 |
| 91 | `04kb-motion-module.js` | unclassified | 2 | 19 | 14 |
| 92 | `04kc-media-modules.js` | unclassified | 0 | 8 | 6 |
| 93 | `05a-cli-live-rights.js` | engine | 20 | 0 | 0 |
| 94 | `05b-cli-turn-prep.js` | engine | 14 | 11 | 4 |
| 95 | `05-claude-engine.js` | engine | 100 | 165 | 33 |
| 96 | `06-provider-engine.js` | engine | 188 | 97 | 21 |
| 97 | `06b-prompt-registry.js` | engine | 10 | 1 | 1 |
| 98 | `06c-agent-loop-hooks.js` | engine | 1 | 3 | 2 |
| 99 | `06da-memory-folders.js` | unclassified | 33 | 0 | 0 |
| 100 | `06h-retrieval-index.js` | engine | 12 | 0 | 0 |
| 101 | `06h1-search-words.js` | unclassified | 1 | 0 | 0 |
| 102 | `06h9-semantic-policy.js` | unclassified | 2 | 0 | 0 |
| 103 | `06hb-semantic-runtime.js` | unclassified | 4 | 0 | 0 |
| 104 | `06ha-semantic-retrieval.js` | unclassified | 4 | 2 | 2 |
| 105 | `06i-steward-core.js` | engine | 306 | 4 | 3 |
| 106 | `06d-memory-domain.js` | engine | 269 | 102 | 17 |
| 107 | `06hc-memory-semantic.js` | unclassified | 6 | 28 | 8 |
| 108 | `06e-mission-domain.js` | engine | 5 | 17 | 5 |
| 109 | `06f-autonomy-grants.js` | engine | 25 | 13 | 5 |
| 110 | `06g-resource-leases.js` | engine | 120 | 35 | 7 |
| 111 | `06ga-shared-resources.js` | unclassified | 0 | 16 | 3 |
| 112 | `06j-scheduler-core.js` | engine | 54 | 0 | 0 |
| 113 | `06k-config-patch.js` | engine | 5 | 41 | 10 |
| 114 | `06x-tool-batch.js` | engine | 16 | 2 | 1 |
| 115 | `06y-tool-directory.js` | engine | 38 | 3 | 2 |
| 116 | `06z-turn-notes.js` | engine | 23 | 0 | 0 |
| 117 | `07-permission-files.js` | orchestration | 2 | 11 | 5 |
| 118 | `07-autonomy.js` | orchestration | 193 | 202 | 34 |
| 119 | `08-agent-runs.js` | orchestration | 181 | 210 | 34 |
| 120 | `09b-replan-ledger.js` | orchestration | 12 | 5 | 1 |
| 121 | `09d-token-estimation.js` | orchestration | 27 | 3 | 3 |
| 122 | `09-workflow.js` | orchestration | 66 | 264 | 35 |
| 123 | `09c-thread-relay.js` | orchestration | 1 | 51 | 13 |
| 124 | `10-context-governance.js` | orchestration | 313 | 177 | 32 |
| 125 | `10b-turn-end.js` | orchestration | 1 | 47 | 9 |
| 126 | `10c-activity-record.js` | orchestration | 1 | 30 | 12 |
| 127 | `10c-document-search.js` | orchestration | 1 | 0 | 0 |
| 128 | `11-native-tools.js` | tools | 359 | 80 | 15 |
| 129 | `11b-file-text-io.js` | tools | 1 | 0 | 0 |
| 130 | `11c-file-visual-io.js` | tools | 1 | 4 | 3 |
| 131 | `11d-media-inspection.js` | tools | 1 | 7 | 4 |
| 132 | `11e-media-generation.js` | tools | 1 | 5 | 4 |
| 133 | `11f-motion-reference.js` | tools | 1 | 0 | 0 |
| 134 | `11g-hyperlink-wake.js` | tools | 1 | 15 | 6 |
| 135 | `11h-outbound-network.js` | tools | 1 | 9 | 5 |
| 136 | `12-tool-dispatch.js` | tools | 219 | 317 | 35 |
| 137 | `12b-agent-sub-workspaces.js` | tools | 170 | 57 | 14 |
| 138 | `12c-turn-prompt.js` | tools | 3 | 72 | 23 |
| 139 | `12d-turn-send.js` | tools | 8 | 34 | 14 |
| 140 | `12e-turn-tools.js` | tools | 8 | 101 | 17 |
| 141 | `12f-turn-setup.js` | tools | 6 | 53 | 17 |
| 142 | `13f-native-tool-schemas.js` | transport | 5 | 1 | 1 |
| 143 | `13-http-router.js` | transport | 85 | 304 | 39 |
| 144 | `13bq-hyperlink-page.js` | unclassified | 2 | 18 | 6 |
| 145 | `13b-api-domain-routes.js` | transport | 54 | 97 | 17 |
| 146 | `13c-overlay-routes.js` | transport | 16 | 16 | 4 |
| 147 | `13d-core-domain-routes.js` | transport | 63 | 193 | 19 |
| 148 | `13e-pretender-index.js` | transport | 59 | 45 | 9 |
| 149 | `13i-steward-inbox.js` | transport | 98 | 45 | 13 |
| 150 | `13i1-steward-visits.js` | unclassified | 24 | 12 | 7 |
| 151 | `13j-steward-tool-base.js` | transport | 146 | 75 | 19 |
| 152 | `13aa-steward-delivery.js` | unclassified | 14 | 39 | 7 |
| 153 | `13k-steward-threads.js` | transport | 62 | 189 | 25 |
| 154 | `13l-steward-ops.js` | transport | 71 | 199 | 27 |
| 155 | `13g-steward.js` | transport | 38 | 102 | 17 |
| 156 | `13m-steward-runner-base.js` | transport | 60 | 34 | 10 |
| 157 | `13n-steward-arbiter.js` | transport | 51 | 25 | 6 |
| 158 | `13o-steward-runner-prompt.js` | transport | 30 | 79 | 21 |
| 159 | `13p-steward-runner-actions.js` | transport | 60 | 83 | 17 |
| 160 | `13p1-steward-checks.js` | unclassified | 31 | 28 | 13 |
| 161 | `13q-steward-runner-turn.js` | transport | 91 | 142 | 26 |
| 162 | `13h-steward-runner.js` | transport | 7 | 64 | 17 |
| 163 | `13br-thread-say.js` | unclassified | 5 | 30 | 8 |
| 164 | `13bu-memory-folders.js` | unclassified | 38 | 69 | 10 |
| 165 | `13bs-thread-follow.js` | unclassified | 11 | 14 | 6 |
| 166 | `13bt-thread-folder.js` | unclassified | 22 | 57 | 13 |
| 167 | `13bw-model-choice.js` | unclassified | 1 | 24 | 8 |
| 168 | `13o1-steward-agreements.js` | unclassified | 74 | 58 | 19 |
| 169 | `13l1-steward-resource-scope.js` | unclassified | 57 | 9 | 7 |
| 170 | `13h1-steward-away.js` | unclassified | 9 | 14 | 10 |
| 171 | `13k1-thread-memory.js` | unclassified | 54 | 91 | 19 |
| 172 | `13k2-thread-memory-sending.js` | unclassified | 35 | 47 | 13 |
| 173 | `13k3-steward-inbox-rows.js` | unclassified | 4 | 29 | 9 |
| 174 | `13r-event-stream.js` | transport | 30 | 26 | 10 |
| 175 | `13s-scheduler.js` | transport | 98 | 68 | 13 |
| 176 | `13t-steward-schedule.js` | transport | 43 | 87 | 14 |
| 177 | `13u-migration-center.js` | transport | 77 | 52 | 10 |
| 178 | `13bx-kimi-leftovers.js` | unclassified | 1 | 24 | 5 |
| 179 | `13cc-claude-code-use.js` | unclassified | 2 | 46 | 9 |
| 180 | `13bv-provider-check.js` | unclassified | 1 | 24 | 8 |
| 181 | `13by-desktop-hands.js` | unclassified | 1 | 39 | 8 |
| 182 | `13bz-computer-awake.js` | unclassified | 1 | 22 | 12 |
| 183 | `13ca-second-folder.js` | unclassified | 7 | 32 | 9 |
| 184 | `13cb-motion-drag.js` | unclassified | 3 | 27 | 9 |
| 185 | `13cc-turn-pictures.js` | unclassified | 6 | 26 | 14 |
| 186 | `13cd-thread-seen.js` | unclassified | 1 | 18 | 6 |
| 187 | `13ce-service-states.js` | unclassified | 1 | 8 | 4 |
| 188 | `13cg-thread-archive.js` | unclassified | 10 | 40 | 7 |
| 189 | `13ce-live-talk.js` | unclassified | 1 | 26 | 11 |
| 190 | `13cf-talk-line.js` | unclassified | 0 | 18 | 10 |
| 191 | `13ab-privacy-api.js` | unclassified | 4 | 44 | 17 |
| 192 | `13ac-mcp-consumer.js` | unclassified | 2 | 42 | 13 |
| 193 | `13ae-cli-business-services.js` | unclassified | 9 | 89 | 16 |
| 194 | `13af-internal-mcp-relay.js` | unclassified | 2 | 46 | 16 |
| 195 | `13ag-work-data-maintenance.js` | unclassified | 22 | 87 | 25 |
| 196 | `13ao-session-related.js` | unclassified | 1 | 2 | 2 |
| 197 | `13ap-session-fulltext-index.js` | unclassified | 4 | 31 | 14 |
| 198 | `13as-session-fulltext-consumers.js` | unclassified | 12 | 31 | 13 |
| 199 | `13ba-media-image-contract.js` | unclassified | 1 | 1 | 1 |
| 200 | `13bb-media-derived-store.js` | unclassified | 1 | 1 | 1 |
| 201 | `13bc-media-image-processor.js` | unclassified | 1 | 1 | 1 |
| 202 | `13bd-media-image-service.js` | unclassified | 1 | 1 | 1 |
| 203 | `13be-media-image-host.js` | unclassified | 1 | 31 | 15 |
| 204 | `13aw-work-data-root-preference.js` | unclassified | 1 | 1 | 1 |
| 205 | `13bk-data-backup-format.js` | unclassified | 1 | 0 | 0 |
| 206 | `13bl-data-folders.js` | unclassified | 1 | 2 | 2 |
| 207 | `13bm-data-backup.js` | unclassified | 1 | 2 | 2 |
| 208 | `13bn-data-restore.js` | unclassified | 1 | 2 | 2 |
| 209 | `13bo-data-home.js` | unclassified | 1 | 3 | 3 |
| 210 | `13bp-data-backup-host.js` | unclassified | 1 | 42 | 13 |
| 211 | `13bs-data-stop-page.js` | unclassified | 1 | 23 | 6 |
| 212 | `13ax-desktop-lifetime.js` | unclassified | 11 | 16 | 9 |
| 213 | `13bs-document-reading.js` | unclassified | 1 | 19 | 12 |
| 214 | `14-main.js` | entrypoint | 12 | 627 | 60 |

## 模块边

| 调用方 | 提供方 | 方向 | 符号 |
|---|---|---|---|
| `00-boot.js` | `01-config.js` | forward | `atomicWriteJson`, `readConfig` |
| `00-boot.js` | `02-session-store.js` | forward | `bumpMissionChangeSeq`, `overlayUnflushedSessionIndex`, `readSessionIndex` |
| `00-boot.js` | `05-claude-engine.js` | forward | `CLAUDE_ENDPOINT_PRESETS` |
| `00-boot.js` | `13e-pretender-index.js` | forward | `markPretenderIndexDirty` |
| `00d-this-computer.js` | `00c-program-start.js` | backward | `programToStart` |
| `01-config.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `ActivityHooks`, `BUNDLED_PYTHON_RUNTIME`, `CONFIG_SCHEMA`, `DEFAULT_PORT`, `DesktopLifetimeHooks`, `InternalMcpHooks`, `MAX_BODY_BYTES`, `MigrationHooks`, `RUYI_EVENTS`, `RUYI_VENDOR_BIN_ON_PATH`, `RuyiHyperLink`, `SKILL_ID_RE`, `SemanticRuntimeHooks`, `ServiceStateHooks`, `SessionFullTextHooks`, `StringDecoder`, `URL`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `WorkDataSetupHooks`, `agentCliHomes`, `apiFailure`, `appRoot`, `cp`, `crypto`, `dataRoot`, `ensureDirs`, `externalRoot`, `findRuyiPackageRootFor`, `fs`, `fsp`, `isPkg`, `isSourceCheckout`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `text` |
| `01-config.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID`, `canonicalRuyiMcpServerId`, `isRuyiMcpServerId`, `isToolboxServerId` |
| `01-config.js` | `00c-program-start.js` | backward | `foldersOfConnector`, `programFolders`, `programToStart`, `programsOfRuyi`, `workFoldersOfSettings` |
| `01-config.js` | `01b-route-auth.js` | backward | `ROUTE_AUTH` |
| `01-config.js` | `01d-win-cmdline.js` | backward | `CMD_EXE_LINE_LIMIT`, `batchSafeSpawn`, `isBatchLauncher`, `launchOptions`, `startsBatchFile` |
| `01-config.js` | `01e-permission-modes.js` | backward | `CLAUDE_PERMISSION_MODE_MAP`, `PERMISSION_MODES`, `PERMISSION_MODE_ALIASES`, `STEWARD_RIGHTS_LEVELS`, `STEWARD_RIGHTS_SWITCHES`, `agentRoleIsUntrusted`, `normalizeAgentRole` |
| `01-config.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_DEFAULT_TYPE`, `AGENT_CLI_TYPES`, `CLAUDE_THINKING_EFFORTS`, `agentCliRetired`, `cleanModelEfforts`, `isAgentCliType`, `isClaudeCodeRoute`, `normalizeAgentCliType` |
| `01-config.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `01-config.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `01-config.js` | `03-bridge-guard.js` | forward | `SecondFolderHooks`, `existsExecutableAsync`, `pathWithinRoot` |
| `01-config.js` | `04-desktop-shell.js` | forward | `DesktopShell` |
| `01-config.js` | `04-permission-runtime.js` | forward | `activeChildren`, `logEvent`, `resolveExternalMcpServers`, `scanMcpSources` |
| `01-config.js` | `05-claude-engine.js` | forward | `configSecretValueOrCleared`, `configUrlOrCleared`, `sanitizeExternalMcpServer`, `sanitizeProvider` |
| `01-config.js` | `06-provider-engine.js` | forward | `normalizeStoragePolicy` |
| `01-config.js` | `07-autonomy.js` | forward | `DESKTOP_MCP_SERVER_ID`, `TOOL_PACK_DESCRIPTIONS`, `accPolicyHiddenToolNames`, `claudePermissionMode`, `getAgentRoleLibrary`, `nativeToolTier` |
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
| `01s-work-data-journals.js` | `01q-work-data-records.js` | backward | `WorkDataRecords` |
| `01z-work-data-root-authority.js` | `00-boot.js` | backward | `WorkDataRootHooks`, `_workDataStableAliases`, `_workDataStableBase`, `dataRoot`, `dataRootAliases`, `paths` |
| `01z-work-data-root-authority.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `01z-work-data-root-authority.js` | `01v-work-data-manifest.js` | backward | `WorkDataManifest` |
| `02-session-store.js` | `00-boot.js` | backward | `ActivityHooks`, `EventStreamHooks`, `MediaImageHooks`, `MemorySemanticHooks`, `MigrationHooks`, `RUYI_EVENTS`, `SESSION_SCHEMA`, `SKILL_ID_RE`, `SessionExecutionHooks`, `SessionFullTextHooks`, `ThreadWorkspace`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `crypto`, `ensureDirs`, `fs`, `fsp`, `makeId`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `samePathKey`, `zlib` |
| `02-session-store.js` | `00e-thread-memory.js` | backward | `THREAD_MEMORY_FIELDS`, `ThreadMemoryHooks`, `cleanThreadMemory`, `putThreadMemory` |
| `02-session-store.js` | `01-config.js` | backward | `STORAGE_READ_TRANSIENT`, `assertSessionIdForPath`, `atomicWriteJson`, `bootCliPathProbesPending`, `cliPathsProvisionalActive`, `cliPathsScopeEntered`, `dropDamagedCopies`, `endProvisionalCliPaths`, `keepDamagedCopy`, `lastGoodConfig`, `mutateConfig`, `noteSessionsDirOwnWrite`, `readConfig`, `readFileTail`, `readForUpdate`, `runWithProvisionalCliPaths`, `safeSessionId`, `selectedAgentCli`, `sessionPath`, `sessionWriteChains`, `storageFailure` |
| `02-session-store.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `02-session-store.js` | `01f-agent-cli-types.js` | backward | `agentCliRetired`, `agentCliRetiredError`, `isClaudeCodeRoute` |
| `02-session-store.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `02-session-store.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `02-session-store.js` | `01q-work-data-records.js` | backward | `WorkDataRecords` |
| `02-session-store.js` | `02d-session-overrides.js` | backward | `THREAD_MEMORY_NONE`, `applySessionDesktopToolsOverride`, `applySessionEffort`, `applySessionPermissionModeOverride`, `applyThreadMemory`, `endThreadConsent`, `normalizeSessionDesktopTools`, `normalizeSessionPermissionMode`, `permissionModeStricter`, `sessionDesktopToolsOf`, `sessionDesktopToolsOverrides`, `sessionEffortOverrides`, `sessionEngineRouteOverrides`, `sessionEngineRouteScopeOverrides`, `sessionPermissionModeOf`, `sessionPermissionModeOverrides`, `sessionWatchOverrides`, `settingsPermissionMode`, `stewardWatchOf`, `threadMemoryStored` |
| `02-session-store.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `inferSessionEngineRoute`, `newThreadChoice`, `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig`, `sessionModelState`, `validThreadEffort` |
| `02-session-store.js` | `02f-turn-effect-kinds.js` | backward | `ARTIFACT_OUTPUT_PATH_KEYS`, `IRREVERSIBLE_LEDGER_MAX`, `TURN_SUMMARY_COMMAND_TOOLS`, `TURN_SUMMARY_FILE_TOOLS`, `TURN_SUMMARY_KNOWN_TOOLS`, `irreversibleDetail`, `irreversibleToolKind`, `isBridgedWriteTool`, `unprefixedBridgedName`, `unwrapToolInvokeCall` |
| `02-session-store.js` | `02i-progress-ledger.js` | backward | `MISSION_MAX_MILESTONES`, `ProgressLedger`, `missionAllDone`, `missionTally` |
| `02-session-store.js` | `03-bridge-guard.js` | forward | `CLI_WRITE_TOOLS`, `SecondFolderHooks`, `guardFileToolPath`, `isUserFileInDataRoot`, `isWorkbenchOwnFile`, `normalizeCwd`, `pathWithinRoot`, `realpathForContainment`, `workspaceChangeDisplayPath` |
| `02-session-store.js` | `04-desktop-shell.js` | forward | `DesktopShell` |
| `02-session-store.js` | `04-permission-runtime.js` | forward | `activeChildren`, `logEvent`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `requestSessionExecutionStop`, `sessionExecutionSnapshot`, `stopSession`, `turnSettlers` |
| `02-session-store.js` | `06-provider-engine.js` | forward | `recordEngineTranscript` |
| `02-session-store.js` | `06b-prompt-registry.js` | forward | `PROMPT_PACK_VERSION` |
| `02-session-store.js` | `06f-autonomy-grants.js` | forward | `revokeAllGrants` |
| `02-session-store.js` | `07-autonomy.js` | forward | `activeAgentRuns`, `agentRunDir` |
| `02-session-store.js` | `08-agent-runs.js` | forward | `appendAgentRunEvent`, `bumpRunIntervention`, `listAgentRuns`, `saveAgentRun` |
| `02-session-store.js` | `11-native-tools.js` | forward | `gitReadOnlyGuard`, `runGit` |
| `02-session-store.js` | `13e-pretender-index.js` | forward | `markPretenderIndexDirty` |
| `02d-session-overrides.js` | `00e-thread-memory.js` | backward | `putThreadMemory` |
| `02d-session-overrides.js` | `01e-permission-modes.js` | backward | `AGENT_ROLE_MODE_RANK`, `PERMISSION_MODES`, `agentRoleParentMode`, `permissionModeFrom`, `resolvePermissionMode` |
| `02e-session-engine-route.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES`, `CLAUDE_THINKING_EFFORTS`, `agentCliRetired`, `normalizeAgentCliType` |
| `03-bridge-guard.js` | `00-boot.js` | backward | `DataBackupHooks`, `MediaImageHooks`, `RuyiHyperLink`, `URL`, `WorkDataRootHooks`, `agentCliHomes`, `cp`, `crypto`, `dataRoot`, `dataRootAliases`, `decodeTextFileBytes`, `externalRoot`, `fs`, `fsp`, `isSourceCheckout`, `os`, `path`, `paths`, `samePathKey` |
| `03-bridge-guard.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID` |
| `03-bridge-guard.js` | `00c-program-start.js` | backward | `programToStart`, `spawnDetachedChecked` |
| `03-bridge-guard.js` | `00d-this-computer.js` | backward | `UserFolders` |
| `03-bridge-guard.js` | `01-config.js` | backward | `readConfig`, `spawnProbeAsync` |
| `03-bridge-guard.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `launchOptions`, `startsBatchFile` |
| `03-bridge-guard.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `03-bridge-guard.js` | `02-session-store.js` | backward | `BRIDGED_WRITE_PATH_ARGS`, `bridgedWriteRelativePathArg`, `collectBridgedWriteTargets`, `journalConfirmAfterImages`, `journalCurrentFileImage`, `journalDir`, `journalPhysicalTarget`, `journalReadBefore`, `journalRecord`, `journalSessionCtx`, `kindForPath`, `reserveWorkspaceJournalFiles`, `sessionHeadIsWorkDataError`, `watchTurnFiles` |
| `03-bridge-guard.js` | `02f-turn-effect-kinds.js` | backward | `bridgedToolMayLeaveFiles`, `unprefixedBridgedName` |
| `03-bridge-guard.js` | `03a-attachment-text.js` | backward | `transcriptFileOf` |
| `03-bridge-guard.js` | `04-permission-runtime.js` | forward | `activeChildren`, `bundledComponentsDir`, `isEquivalentDesktopAccServer`, `logEvent`, `mcpDropInDirs`, `sanitizeServerId`, `scanToolboxComponents`, `toolboxComponentsDir` |
| `03-bridge-guard.js` | `05-claude-engine.js` | forward | `activeOpenAiProvider` |
| `03a-privacy-gateway.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `03a-privacy-gateway.js` | `01m-privacy-regex.js` | backward | `PrivacyRegex` |
| `03a-privacy-gateway.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `03aa-thread-workspace.js` | `00-boot.js` | backward | `paths` |
| `03ab-second-folder.js` | `00-boot.js` | backward | `RUYI_EVENTS`, `apiFailure`, `dataRoot`, `dataRootAliases`, `externalRoot`, `fs`, `isSourceCheckout`, `nowIso`, `path`, `paths`, `runKeyedChain` |
| `03ab-second-folder.js` | `01-config.js` | backward | `DurableJsonStore`, `readJsonForUpdate`, `safeSessionId` |
| `03ab-second-folder.js` | `02-session-store.js` | backward | `workspaceBaselinePathKey` |
| `03ab-second-folder.js` | `03-bridge-guard.js` | backward | `AUTOEXEC_DENYLIST`, `SecondFolderHooks`, `_dataRootReal`, `componentProgramOf`, `isAutoLoadedLaunchConfigPath`, `isOsCriticalPath`, `isProgramFilePath`, `normalizeAutoexecPath`, `normalizeGuardPath`, `stripWin32VerbatimPrefix`, `userHomeFolders`, `userHomePersistenceHit` |
| `04-desktop-shell.js` | `00-boot.js` | backward | `PS_UTF8_OUTPUT_PREAMBLE`, `ShellScriptHooks`, `cp`, `decodeConsoleText`, `fs`, `fsp`, `os`, `path` |
| `04-desktop-shell.js` | `00c-program-start.js` | backward | `commandInterpreter`, `programToStart`, `spawnDetachedChecked` |
| `04-desktop-shell.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `launchOptions` |
| `04-desktop-shell.js` | `02g-command-looks.js` | backward | `CommandLooks` |
| `04-desktop-shell.js` | `04-permission-runtime.js` | backward | `killChildTree` |
| `04-permission-runtime.js` | `00-boot.js` | backward | `AwakeTime`, `DesktopLifetimeHooks`, `InternalMcpHooks`, `OVERLAY_ID`, `RUYI_EVENTS`, `RuyiHyperLink`, `SessionExecutionHooks`, `SharedResources`, `URL`, `VERSION`, `WorkDataMaintenanceHooks`, `cp`, `crypto`, `dataRoot`, `dataRootLeftAlone`, `decodeTextFileBytes`, `desktopLifetimeBootstrap`, `ensureDirs`, `externalRoot`, `fs`, `fsp`, `http`, `makeId`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse`, `samePathKey`, `text` |
| `04-permission-runtime.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID`, `isRuyiMcpServerId`, `isToolboxServerId` |
| `04-permission-runtime.js` | `00c-program-start.js` | backward | `foldersOfConnector`, `missingProgram`, `passedOver`, `programToStart` |
| `04-permission-runtime.js` | `00d-this-computer.js` | backward | `withoutHomePath` |
| `04-permission-runtime.js` | `01-config.js` | backward | `BROWSER_AUTOMATION_MODES`, `DurableJsonStore`, `RUNTIME`, `awaitDesktopMcpKnown`, `bridgedEnvKeyStripped`, `bundledNodeExe`, `claudeKeepsConnector`, `configReadGeneration`, `connectorsToClis`, `desktopMcpDetectionPending`, `detectDesktopMcp`, `generateMcpConfig`, `lastGoodConfig`, `mutateConfig`, `readConfig`, `selectedAgentCli` |
| `04-permission-runtime.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `launchOptions` |
| `04-permission-runtime.js` | `01f-agent-cli-types.js` | backward | `agentCliRetired` |
| `04-permission-runtime.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `04-permission-runtime.js` | `02-session-store.js` | backward | `conversationSpeaker`, `registerIntervention`, `settleIntervention` |
| `04-permission-runtime.js` | `02c-turn-segments.js` | backward | `isAgentReceipt` |
| `04-permission-runtime.js` | `02d-session-overrides.js` | backward | `LiveRightsHooks` |
| `04-permission-runtime.js` | `02f-turn-effect-kinds.js` | backward | `unwrapToolInvokeCall` |
| `04-permission-runtime.js` | `03a-attachment-text.js` | backward | `attachmentHead`, `attachmentWords` |
| `04-permission-runtime.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04-permission-runtime.js` | `03c-component-rules.js` | backward | `ComponentRules`, `PublishedComponents` |
| `04-permission-runtime.js` | `03c-model-dispatch-context.js` | backward | `ModelDispatchContext` |
| `04-permission-runtime.js` | `03d-component-words.js` | backward | `ComponentWords` |
| `04-permission-runtime.js` | `04l-mcp-protocol.js` | backward | `McpProtocol` |
| `04-permission-runtime.js` | `04m-question-form.js` | backward | `QuestionForm` |
| `04-permission-runtime.js` | `04n-component-tools.js` | backward | `openComponentTools` |
| `04-permission-runtime.js` | `05-claude-engine.js` | forward | `collectDisplayUrlRestores`, `maskKey`, `mcpArgsForDisplay`, `mcpLostValues`, `mcpUpsertEntry`, `restoreExternalMcpServerSecrets`, `sanitizeExternalMcpServer` |
| `04-permission-runtime.js` | `06d-memory-domain.js` | forward | `legacyAccMemoryMigrationComplete` |
| `04-permission-runtime.js` | `13d-core-domain-routes.js` | forward | `decideIntervention` |
| `04-permission-runtime.js` | `13f-native-tool-schemas.js` | forward | `MCP_TOOLS` |
| `04f-toolbox-services.js` | `00-boot.js` | backward | `RuyiHyperLink`, `URL`, `WorkDataMaintenanceHooks`, `cp`, `fs`, `http`, `path`, `safeJsonParse`, `text` |
| `04f-toolbox-services.js` | `01-config.js` | backward | `mutateConfig`, `readConfig`, `send` |
| `04f-toolbox-services.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04f-toolbox-services.js` | `03c-component-rules.js` | backward | `PublishedComponents` |
| `04f-toolbox-services.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `componentUpdate`, `componentUpdateNote`, `componentWithheld`, `componentWorkDir`, `dropStrayToolboxClients`, `enabledToolboxComponents`, `invalidateToolboxCache`, `killChildTree`, `logEvent`, `redact`, `scanToolboxComponents` |
| `04h-provider-http.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `04h-provider-http.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04h-provider-http.js` | `03c-model-dispatch-context.js` | backward | `ModelDispatchContext` |
| `04i-provider-anthropic.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `04i-provider-anthropic.js` | `04h-provider-http.js` | backward | `providerBaseWithV1` |
| `04i-provider-anthropic.js` | `04ha-provider-history-fit.js` | backward | `toolCallExtras` |
| `04i-provider-wire.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `04i-provider-wire.js` | `04h-provider-http.js` | backward | `providerCompletionUrl`, `providerRequestHeaders`, `providerServiceUrl`, `providerShownBase`, `providerUploadVideo` |
| `04i-provider-wire.js` | `04ha-provider-history-fit.js` | backward | `applyConversationFits`, `applyLearnedHistoryFits`, `conversationKeys`, `historyAsText`, `isMessagesBody`, `mergeReasoningDetails`, `provenDrops`, `rememberConversationFits`, `toolCallExtras`, `withoutEmptyRows` |
| `04i-provider-wire.js` | `04i-provider-anthropic.js` | backward | `anthropicCacheRetryBodyOn400`, `anthropicClientRestriction`, `anthropicHandoffOnSwitch`, `anthropicMessagesUrl`, `anthropicModelTraits`, `anthropicModelsUrl`, `anthropicRequestHeaders`, `anthropicRetryBodyOn400`, `anthropicShownBase`, `applyAnthropicEffort`, `applyAnthropicOutputLimit`, `applyAnthropicTemperature`, `applyAnthropicTools`, `createAnthropicStreamDecoder`, `decodeAnthropicCompletion`, `encodeAnthropicMessages`, `encodeAnthropicQuick`, `normalizeAnthropicThinking`, `normalizeAnthropicUsage` |
| `04i-provider-wire.js` | `04ic-effort-levels.js` | backward | `EffortLevels` |
| `04ib-model-sight.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `04ib-model-sight.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerCallIsTransient`, `providerOutOfCredit` |
| `04ib-model-sight.js` | `04ha-provider-history-fit.js` | backward | `fitHash` |
| `04ib-model-sight.js` | `04i-provider-wire.js` | backward | `providerWireProtocol` |
| `04ic-effort-levels.js` | `01f-agent-cli-types.js` | backward | `THINKING_LEVELS`, `cleanModelEfforts` |
| `04ic-effort-levels.js` | `04i-provider-anthropic.js` | backward | `normalizeAnthropicThinking` |
| `04ig-talk-wire.js` | `00-boot.js` | backward | `URL` |
| `04j-voice-learn.js` | `04j-hanzi-pinyin.js` | backward | `HanziPinyin` |
| `04j-voice-learn.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `04ja-hyperlink-modules.js` | `00-boot.js` | backward | `fs`, `os`, `path`, `paths` |
| `04jb-hyperlink-index.js` | `00-boot.js` | backward | `fsp`, `path` |
| `04jbf-hyperlink-findings.js` | `00-boot.js` | backward | `text` |
| `04jbn-hyperlink-names.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04jbn-hyperlink-names.js` | `04jbf-hyperlink-findings.js` | backward | `HyperLinkFindings` |
| `04jbn-hyperlink-names.js` | `04jbm-page-sentences.js` | backward | `PageSentences` |
| `04jc-hyperlink-receipts.js` | `00-boot.js` | backward | `crypto`, `fsp`, `path`, `paths`, `runKeyedChain` |
| `04jc-hyperlink-receipts.js` | `01-config.js` | backward | `atomicWriteJson` |
| `04jc-hyperlink-receipts.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04jc-hyperlink-receipts.js` | `04jb-hyperlink-index.js` | backward | `HyperLinkIndex` |
| `04jc-hyperlink-receipts.js` | `04jbf-hyperlink-findings.js` | backward | `HyperLinkFindings` |
| `04jd-hyperlink-tasks.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04jd-hyperlink-tasks.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04je-hyperlink-files.js` | `00-boot.js` | backward | `crypto`, `fsp`, `path` |
| `04je-hyperlink-files.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jf-hyperlink-timeline.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04jf-hyperlink-timeline.js` | `04jbf-hyperlink-findings.js` | backward | `HyperLinkFindings` |
| `04jf-hyperlink-timeline.js` | `04jbn-hyperlink-names.js` | backward | `HyperLinkNames` |
| `04jf-hyperlink-timeline.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jg-hyperlink-tickets.js` | `00-boot.js` | backward | `fsp`, `path`, `runKeyedChain` |
| `04jg-hyperlink-tickets.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jsa-motion-timing.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jss-motion-phases.js` | `00-boot.js` | backward | `crypto` |
| `04jss-motion-phases.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jt-motion-assessment.js` | `04js-motion-policy.js` | backward | `RuyiMotionPolicy` |
| `04jt-motion-assessment.js` | `04jsa-motion-timing.js` | backward | `RuyiMotionTiming` |
| `04jt-motion-assessment.js` | `04jss-motion-phases.js` | backward | `RuyiMotionPhases` |
| `04ju-hyperlink-catalog.js` | `00-boot.js` | backward | `fs`, `fsp`, `path`, `runKeyedChain` |
| `04ju-hyperlink-catalog.js` | `01-config.js` | backward | `atomicWriteJson` |
| `04ju-hyperlink-catalog.js` | `04jbf-hyperlink-findings.js` | backward | `HyperLinkFindings` |
| `04ju-hyperlink-catalog.js` | `04jbn-hyperlink-names.js` | backward | `HyperLinkNames` |
| `04ju-hyperlink-catalog.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04ju-hyperlink-catalog.js` | `04jf-hyperlink-timeline.js` | backward | `HyperLinkTimeline` |
| `04ju-hyperlink-catalog.js` | `04jh-hyperlink-threads.js` | backward | `HyperLinkThreads` |
| `04jub-hyperlink-shelf.js` | `00-boot.js` | backward | `fsp`, `path` |
| `04jub-hyperlink-shelf.js` | `01-config.js` | backward | `atomicWriteJson` |
| `04jub-hyperlink-shelf.js` | `04jbn-hyperlink-names.js` | backward | `HyperLinkNames` |
| `04jub-hyperlink-shelf.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04jub-hyperlink-shelf.js` | `04jh-hyperlink-threads.js` | backward | `HyperLinkThreads` |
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
| `04jyg-motion-card.js` | `00-boot.js` | backward | `path` |
| `04jyg-motion-card.js` | `04jy-motion-evidence.js` | backward | `RuyiMotionEvidence` |
| `04jyh-motion-causes.js` | `04jbf-hyperlink-findings.js` | backward | `HyperLinkFindings` |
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
| `04k-hyperlink.js` | `00-boot.js` | backward | `DataBackupHooks`, `DesktopHandsHooks`, `RuyiHyperLink`, `WorkDataMaintenanceHooks`, `crypto`, `fs`, `fsp`, `path`, `paths`, `runKeyedChain` |
| `04k-hyperlink.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig` |
| `04k-hyperlink.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `04k-hyperlink.js` | `04-permission-runtime.js` | backward | `bridgedToolFunctionName`, `bundledComponentOf`, `componentToolList`, `componentUpdateNote`, `componentWorkRoot`, `componentsWaiting`, `enabledToolboxComponents`, `isNativeToolName`, `mcpClientFingerprints`, `mcpClients`, `mcpEntryFingerprint`, `mcpShortHash`, `mcpToolAllowed`, `normalizeMcpToolResult`, `resolveServerById`, `sanitizeServerId`, `scanToolboxComponents`, `toolboxMcpEntry` |
| `04k-hyperlink.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04k-hyperlink.js` | `04jb-hyperlink-index.js` | backward | `HyperLinkIndex` |
| `04k-hyperlink.js` | `04jbf-hyperlink-findings.js` | backward | `HyperLinkFindings` |
| `04k-hyperlink.js` | `04jbn-hyperlink-names.js` | backward | `HyperLinkNames` |
| `04k-hyperlink.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `04k-hyperlink.js` | `04jd-hyperlink-tasks.js` | backward | `HyperLinkTasks` |
| `04k-hyperlink.js` | `04je-hyperlink-files.js` | backward | `HyperLinkFiles` |
| `04k-hyperlink.js` | `04jf-hyperlink-timeline.js` | backward | `HyperLinkTimeline` |
| `04k-hyperlink.js` | `04jg-hyperlink-tickets.js` | backward | `HyperLinkTickets` |
| `04k-hyperlink.js` | `04jh-hyperlink-threads.js` | backward | `HyperLinkThreads` |
| `04k-hyperlink.js` | `04ju-hyperlink-catalog.js` | backward | `createHyperLinkCatalog` |
| `04k-hyperlink.js` | `04jub-hyperlink-shelf.js` | backward | `HyperLinkShelf` |
| `04k-hyperlink.js` | `04jw-hyperlink-transfer.js` | backward | `createHyperLinkTransfer` |
| `04k-hyperlink.js` | `04jx-hyperlink-sync.js` | backward | `hyperlinkAlignment`, `hyperlinkCuePlan` |
| `04k-hyperlink.js` | `04jz-hyperlink-plans.js` | backward | `createHyperLinkPlanner` |
| `04ka-motion-library.js` | `00-boot.js` | backward | `fsp`, `path` |
| `04ka-motion-library.js` | `04jbf-hyperlink-findings.js` | backward | `HyperLinkFindings` |
| `04ka-motion-library.js` | `04jbn-hyperlink-names.js` | backward | `HyperLinkNames` |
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
| `04kb-motion-module.js` | `04jyg-motion-card.js` | backward | `RuyiMotionCard` |
| `04kb-motion-module.js` | `04jyh-motion-causes.js` | backward | `RuyiMotionCauses` |
| `04kb-motion-module.js` | `04jyz-motion-brief.js` | backward | `RuyiMotionBrief` |
| `04kb-motion-module.js` | `04ka-motion-library.js` | backward | `RuyiMotionLibrary` |
| `04kc-media-modules.js` | `00-boot.js` | backward | `RuyiHyperLink`, `fsp`, `path` |
| `04kc-media-modules.js` | `01-config.js` | backward | `readConfig` |
| `04kc-media-modules.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `04kc-media-modules.js` | `04jbf-hyperlink-findings.js` | backward | `HyperLinkFindings` |
| `04kc-media-modules.js` | `04jbn-hyperlink-names.js` | backward | `HyperLinkNames` |
| `04kc-media-modules.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `05-claude-engine.js` | `00-boot.js` | backward | `AwakeTime`, `DesktopHandsHooks`, `EventStreamHooks`, `InternalMcpHooks`, `ObservationRecoveryHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SemanticFailurePolicy`, `SessionExecutionHooks`, `ThreadWorkspace`, `URL`, `WorkDataMaintenanceHooks`, `appendUsageLedger`, `claudeLedgerSource`, `cp`, `createCappedDiagnosticText`, `createNdjsonLineFeeder`, `crypto`, `dataRoot`, `fsp`, `makeId`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse` |
| `05-claude-engine.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_CLI_TOOL_PREFIX` |
| `05-claude-engine.js` | `00c-program-start.js` | backward | `tooDeepToStart` |
| `05-claude-engine.js` | `00e-thread-memory.js` | backward | `ThreadMemoryHooks` |
| `05-claude-engine.js` | `01-config.js` | backward | `agentCliLauncherUsable`, `atomicWriteJson`, `buildUserEnvelope`, `claudeEnvelopeWithMemory`, `claudeFolderRules`, `decodeClaudeCliText`, `effectiveAnthropicEnv`, `generateSessionMcpConfig`, `isAskUserTool`, `normalizeVisionHistoryBudgetMiB`, `prepareAgentCliSpawn`, `readConfig`, `selectedAgentCli`, `send`, `writeToChild` |
| `05-claude-engine.js` | `01d-win-cmdline.js` | backward | `CMD_EXE_LINE_LIMIT`, `CMD_LINE_QUOTE_MARGIN`, `addDirArgs`, `cmdLineBudgetFor`, `cmdLineBudgetSeam`, `isBatchLauncher`, `launchOptions`, `quoteWinArg`, `spawnCmdLineLength` |
| `05-claude-engine.js` | `01e-permission-modes.js` | backward | `CLAUDE_PERMISSION_MODE_MAP`, `PERMISSION_MODES` |
| `05-claude-engine.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES`, `agentCliRetiredError`, `normalizeAgentCliType`, `runnableAgentCli` |
| `05-claude-engine.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `05-claude-engine.js` | `01w-provider-connection.js` | backward | `ProviderConnection`, `ProviderConnectionCheck` |
| `05-claude-engine.js` | `02-session-store.js` | backward | `captureTurnFolders`, `cliWorksInSecond`, `saveSession`, `watchTurnFiles` |
| `05-claude-engine.js` | `02c-turn-segments.js` | backward | `createToolGap`, `createTurnSegmentBuilder` |
| `05-claude-engine.js` | `02d-session-overrides.js` | backward | `configAtCall`, `permissionModeNow`, `sessionDesktopToolsOf` |
| `05-claude-engine.js` | `03-bridge-guard.js` | backward | `SecondFolderHooks`, `buildAttachmentPrompt`, `buildDeliveryRevisionPrompt`, `cliWriteCheck`, `cwdWarning`, `normalizeCwd`, `stewardAssignmentReceipt` |
| `05-claude-engine.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `05-claude-engine.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `activeChildren`, `appendLiveTail`, `assertSessionExecutionOwner`, `buildClaudeRecoveryHistory`, `claudeProviderTailSince`, `claudeResumeRouteKey`, `claudeTaskNews`, `clearPendingPermissions`, `clearPendingQuestions`, `componentUpdateNote`, `hasPendingPermissionForSession`, `hasPendingQuestionForSession`, `installActiveChildEventFanout`, `isClaudeResumeMissingError`, `killChildTree`, `lastAssistantEngine`, `lastSuccessfulClaudeModel`, `logEvent`, `nativeClaudeAgentResultInfo`, `parseClaudeEvent`, `permissionWaitMs`, `redact`, `registerSessionExecutionChild`, `registerUserQuestion`, `revalidateSessionExecutionPermission`, `safeUrlForDisplay`, `sameClaudeResumeCwd`, `stopSession`, `turnSettlers` |
| `05-claude-engine.js` | `04h-provider-http.js` | backward | `providerPostJsonOnce`, `providerScrubSecrets`, `providerServiceUrl`, `sendRecording` |
| `05-claude-engine.js` | `04i-provider-anthropic.js` | backward | `normalizeAnthropicAuth`, `normalizeAnthropicFallbacks`, `normalizeAnthropicThinking` |
| `05-claude-engine.js` | `04i-provider-wire.js` | backward | `normalizeProviderApiStyle`, `providerReasoningEffort`, `providerRefusedEfforts`, `providerWireProtocol` |
| `05-claude-engine.js` | `04ib-model-sight.js` | backward | `ModelSight` |
| `05-claude-engine.js` | `04ic-effort-levels.js` | backward | `EffortLevels` |
| `05-claude-engine.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `05-claude-engine.js` | `05a-cli-live-rights.js` | backward | `claudePutIn`, `followClaudeRights` |
| `05-claude-engine.js` | `05b-cli-turn-prep.js` | backward | `formatQuestionGuidance`, `handOverWords`, `maybeAutoCompactAgentSession`, `settleWords`, `tellWords`, `unheardWords` |
| `05-claude-engine.js` | `06-provider-engine.js` | forward | `appendMemorySection`, `appendTurnPolicies`, `buildBrowserAutomationHint`, `buildPlaybookIndexSection`, `buildPromptTaskContext`, `buildSkillsPromptSection`, `buildToolCustomizationHint`, `engineTranscriptCwd`, `evalPlaybookAvailability`, `fenceSafeSlice`, `getCapabilities`, `loadAllPlaybooks`, `peekCapabilities`, `resolveEngineEnvBrief`, `secondNotesFor`, `softwareEngineeringTaskProfile` |
| `05-claude-engine.js` | `06b-prompt-registry.js` | forward | `PROMPT_PACK_VERSION`, `getPromptPack` |
| `05-claude-engine.js` | `06c-agent-loop-hooks.js` | forward | `AgentLoopHooks` |
| `05-claude-engine.js` | `06d-memory-domain.js` | forward | `memoryGlobalDir`, `memoryProjectDir`, `resolveMemoryPreflight` |
| `05-claude-engine.js` | `06e-mission-domain.js` | forward | `buildMissionPromptSection` |
| `05-claude-engine.js` | `07-autonomy.js` | forward | `buildClaudeAgentDefinitions`, `classifyToolPacks`, `claudeSwitchedOffTools` |
| `05-claude-engine.js` | `08-agent-runs.js` | forward | `buildOrchestrateHint`, `getAgentWorkflows` |
| `05-claude-engine.js` | `12-tool-dispatch.js` | forward | `effectiveSkillSelection`, `resolveEnabledSkillEntries` |
| `05-claude-engine.js` | `13-http-router.js` | forward | `buildModelHint`, `discoverModels`, `offlineModelList` |
| `05b-cli-turn-prep.js` | `02-session-store.js` | backward | `conversationSpeaker`, `loadSession`, `mutateSession`, `steerPrefix`, `wordsWereRead` |
| `05b-cli-turn-prep.js` | `03-bridge-guard.js` | backward | `buildAttachmentPrompt`, `buildDeliveryRevisionPrompt` |
| `05b-cli-turn-prep.js` | `05a-cli-live-rights.js` | backward | `MAYBE_GIVEN` |
| `05b-cli-turn-prep.js` | `10-context-governance.js` | forward | `agentConversationContextMeta`, `lastSessionContextTokens`, `runAgentExternalCompact` |
| `06-provider-engine.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `APP_NAME`, `DEFAULT_PORT`, `DesktopHandsHooks`, `EventStreamHooks`, `OVERLAY_ID`, `RUYI_EVENTS`, `RuyiHyperLink`, `VERSION`, `WorkDataMaintenanceHooks`, `bookAuxUsage`, `cachedInputTokensFromUsage`, `cp`, `crypto`, `dataRoot`, `externalRoot`, `fsp`, `isPkg`, `neutralizeFenceTag`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse`, `text` |
| `06-provider-engine.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_CLI_TOOL_PREFIX` |
| `06-provider-engine.js` | `00c-program-start.js` | backward | `programToStart` |
| `06-provider-engine.js` | `01-config.js` | backward | `RUNTIME`, `atomicWriteJson`, `awaitDesktopMcpKnown`, `isStorageFailure`, `keepDamagedCopy`, `readConfig`, `readForUpdate`, `readJsonForUpdate`, `safeSessionId`, `storageFailure` |
| `06-provider-engine.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES` |
| `06-provider-engine.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_DEFAULT_TYPE`, `isAgentCliType` |
| `06-provider-engine.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `06-provider-engine.js` | `02-session-store.js` | backward | `SESSION_BRIEF_GIST_CHARS`, `SESSION_BRIEF_TITLE_CHARS`, `loadSession`, `readSessionHeadText`, `sealedFilesIn`, `sessionSaveIsTombstoned`, `sessionTextPrefix`, `sessionTitleOverrides`, `updateSessionMeta` |
| `06-provider-engine.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `inferSessionEngineRoute`, `sessionModelRefusal`, `unroutedThreadRoute` |
| `06-provider-engine.js` | `03-bridge-guard.js` | backward | `SecondFolderHooks`, `_gitCliProbe`, `existsExecutableAsync`, `probeGitCliAsync` |
| `06-provider-engine.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06-provider-engine.js` | `03d-component-words.js` | backward | `ComponentWords` |
| `06-provider-engine.js` | `04-permission-runtime.js` | backward | `activeChildren`, `auditLogError`, `bridgedToolFunctionName`, `collectBridgedTools`, `componentWorkRoot`, `enabledToolboxComponents`, `flushWorkbenchLogs`, `logEvent`, `mcpClientFailures`, `mcpClientPending`, `mcpClients`, `mcpStartingClients`, `readWorkbenchLogFile`, `redact`, `resolveExternalMcpServers`, `sanitizeServerId`, `turnSettlers`, `workbenchAuditJournal` |
| `06-provider-engine.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerCallIsTransient`, `providerPostJsonOnce`, `providerServiceUrl` |
| `06-provider-engine.js` | `04i-provider-wire.js` | backward | `applyProviderReasoningEffort`, `normalizeProviderApiStyle`, `providerWireContentFiltered`, `providerWireProtocol` |
| `06-provider-engine.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `agentCliAdapter` |
| `06-provider-engine.js` | `06b-prompt-registry.js` | forward | `PROMPT_EN`, `PROMPT_ZH`, `getPromptPack` |
| `06-provider-engine.js` | `06d-memory-domain.js` | forward | `buildMemoryCheckPrompt`, `memoryAnswerJson`, `renderMemoryIndex` |
| `06-provider-engine.js` | `06e-mission-domain.js` | forward | `buildMissionPromptSection` |
| `06-provider-engine.js` | `07-autonomy.js` | forward | `toolPackForName` |
| `06-provider-engine.js` | `11-native-tools.js` | forward | `probeRgAsync` |
| `06b-prompt-registry.js` | `00-boot.js` | backward | `text` |
| `06c-agent-loop-hooks.js` | `00-boot.js` | backward | `makeId` |
| `06c-agent-loop-hooks.js` | `04-permission-runtime.js` | backward | `logEvent`, `redact` |
| `06d-memory-domain.js` | `00-boot.js` | backward | `MemorySemanticHooks`, `RUYI_EVENTS`, `SKILL_ID_RE`, `WorkDataMaintenanceHooks`, `agentCliHomes`, `apiFailure`, `bookAuxUsage`, `crypto`, `fsp`, `json`, `makeId`, `neutralizeFenceTag`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `text`, `tildePath` |
| `06d-memory-domain.js` | `00e-thread-memory.js` | backward | `THREAD_MEMORY_OFF_MAX`, `ThreadMemoryHooks`, `cleanThreadMemory`, `renderThreadMemory`, `threadMemoryAway`, `threadMemoryBorn`, `threadMemoryDay`, `threadMemoryGiven`, `threadMemoryLibrary`, `threadMemoryOne`, `threadMemoryPinned`, `threadMemoryRowKey` |
| `06d-memory-domain.js` | `01-config.js` | backward | `DurableJsonStore`, `atomicWriteJson`, `configFileStamp`, `configReadGeneration`, `isStorageFailure`, `keepDamagedCopy`, `readConfig`, `readForUpdate`, `readJsonForUpdate`, `safeSessionId`, `storageFailure` |
| `06d-memory-domain.js` | `01c-runtime-flags.js` | backward | `coreMemoryCharBudget`, `coreMemoryMaxItems`, `memoryFixedSelectionMax`, `memoryIndexCharCap`, `memoryRelevanceMax`, `memoryVectorRecallEnabled` |
| `06d-memory-domain.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `06d-memory-domain.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `conversationSpeaker`, `folderProbe`, `folderSilent`, `loadSession`, `normalizeSession`, `readCommittedSessionMessageTail`, `readSessionRouteHead`, `sealedFileOnly`, `sealedFilesIn`, `sessionObjectIsStale`, `sessionSaveIsTombstoned`, `sessionTextPrefix` |
| `06d-memory-domain.js` | `02d-session-overrides.js` | backward | `THREAD_MEMORY_NONE`, `applyThreadMemory`, `threadMemoryStored` |
| `06d-memory-domain.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute` |
| `06d-memory-domain.js` | `03-bridge-guard.js` | backward | `normalizeCwd` |
| `06d-memory-domain.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06d-memory-domain.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `revalidateSessionExecutionPermission` |
| `06d-memory-domain.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider` |
| `06d-memory-domain.js` | `06-provider-engine.js` | backward | `draftProviderOf`, `providerRawCompletion` |
| `06d-memory-domain.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `06d-memory-domain.js` | `06da-memory-folders.js` | backward | `MEMORY_KEY_RE`, `MemoryFolderHooks`, `forgetMemoryRename`, `keepMemoryNoteHere`, `memoryFolderDamaged`, `memoryFolderRows`, `memoryFolderSettled`, `memoryGroup`, `memoryGroupDir`, `memoryIdsSince`, `memoryNoteIds`, `memoryNotesExpected`, `memoryProjectKey`, `memoryProjectOfKey`, `memorySelectionKey`, `memoryStoodAt`, `memoryStoredFor`, `projectKeyForCwd`, `sameMemoryProject`, `settleMemoryFolder`, `withMemoryFolders` |
| `06d-memory-domain.js` | `06h-retrieval-index.js` | backward | `createRetrievalCorpusCache`, `rankRetrievalCorpus`, `reciprocalRankFusion` |
| `06d-memory-domain.js` | `12-tool-dispatch.js` | forward | `firstParaDesc`, `parseFrontmatter` |
| `06e-mission-domain.js` | `00-boot.js` | backward | `neutralizeFenceTag`, `nowIso` |
| `06e-mission-domain.js` | `02-session-store.js` | backward | `MISSION_MAX_TEXT`, `MISSION_STALL_LIMIT`, `disarmMissionInHead`, `evaluateMissionCheck`, `maybeFinalizeMission`, `missionProgressDigest`, `recordMissionCheckResult`, `saveSession`, `sessionObjectIsStale`, `sessionSaveIsTombstoned`, `whileSessionHeld` |
| `06e-mission-domain.js` | `03-bridge-guard.js` | backward | `normalizeCwd` |
| `06e-mission-domain.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `06e-mission-domain.js` | `06b-prompt-registry.js` | backward | `PROMPT_EN`, `getPromptPack` |
| `06f-autonomy-grants.js` | `00-boot.js` | backward | `ActivityHooks`, `fsp`, `hashArgs`, `makeId`, `path` |
| `06f-autonomy-grants.js` | `03-bridge-guard.js` | backward | `AUTOEXEC_DENYLIST`, `isSensitiveDataPath`, `normalizeCwd`, `pathWithinRoot` |
| `06f-autonomy-grants.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `06f-autonomy-grants.js` | `07-autonomy.js` | forward | `NATIVE_TOOL_TIER`, `nativeToolTier` |
| `06f-autonomy-grants.js` | `11-native-tools.js` | forward | `globToRegExp` |
| `06g-resource-leases.js` | `00-boot.js` | backward | `EventStreamHooks`, `RuyiHyperLink`, `SharedResources`, `ThreadWorkspace`, `crypto`, `fs`, `fsp`, `makeId`, `nowIso`, `os`, `path`, `paths` |
| `06g-resource-leases.js` | `02-session-store.js` | backward | `TURN_FILE_COMMAND_TOOLS`, `cliCommandText`, `collectBridgedWriteTargets`, `foldersAsked`, `secondRows`, `sessionDisplayTitle`, `sessionTitleOverrides`, `worksInBackground`, `worksInSecond`, `workspaceAttributionOwners`, `workspaceBaselinePathKey`, `writesInFolder` |
| `06g-resource-leases.js` | `02f-turn-effect-kinds.js` | backward | `ACC_DESKTOP_WRITE_TOOLS`, `bridgedCallOutsideFolder`, `unwrapToolInvokeCall` |
| `06g-resource-leases.js` | `02g-command-looks.js` | backward | `CommandLooks` |
| `06g-resource-leases.js` | `02h-command-kinds.js` | backward | `CommandKinds` |
| `06g-resource-leases.js` | `03-bridge-guard.js` | backward | `SecondFolderHooks`, `hasDesktopMcpServer`, `pathWithinRoot`, `realpathForContainment`, `workspaceChangeDisplayPath` |
| `06g-resource-leases.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06ga-shared-resources.js` | `00-boot.js` | backward | `RuyiHyperLink`, `SharedResources`, `crypto`, `fsp`, `makeId`, `nowIso`, `path` |
| `06ga-shared-resources.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `06ga-shared-resources.js` | `06g-resource-leases.js` | backward | `acquireResourceLease`, `agentResourcesConflict`, `contendedResources`, `releaseResourceLease`, `resourceBlockers`, `resourceLeases`, `resourceWaiters`, `wouldDeadlock` |
| `06ha-semantic-retrieval.js` | `06h9-semantic-policy.js` | backward | `SemanticOriginalWindows` |
| `06ha-semantic-retrieval.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `06hc-memory-semantic.js` | `00-boot.js` | backward | `MemorySemanticHooks`, `SemanticFailurePolicy`, `SemanticRuntimeHooks`, `crypto` |
| `06hc-memory-semantic.js` | `01-config.js` | backward | `readConfig` |
| `06hc-memory-semantic.js` | `01c-runtime-flags.js` | backward | `MEMORY_SEND_SEMANTIC_BUDGET_MAX_MS`, `MEMORY_SEND_SEMANTIC_BUDGET_MS`, `MEMORY_SEND_SEMANTIC_OVERHEAD_MS`, `memoryAutoSemanticAdditionsEnabled`, `memoryVectorRecallEnabled` |
| `06hc-memory-semantic.js` | `06d-memory-domain.js` | backward | `loadMemoryRegistry`, `memoryEntriesUnchanged`, `memoryExplicitRetrievalText`, `memoryIsExpired`, `memoryRetrievalKey`, `memoryRetrievalText`, `memorySemanticBudgetSafe`, `memorySnapshotToken`, `memoryStatBaseline`, `rankMemoriesForRecallDetailed`, `rankRelevantMemoriesScored`, `resolveCoreMemoryState` |
| `06hc-memory-semantic.js` | `06da-memory-folders.js` | backward | `memoryProjectKey` |
| `06hc-memory-semantic.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `06hc-memory-semantic.js` | `06ha-semantic-retrieval.js` | backward | `SemanticAdmissionRequest`, `SemanticPolicyConsumers`, `SemanticRetrieval` |
| `06hc-memory-semantic.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `06i-steward-core.js` | `01e-permission-modes.js` | backward | `STEWARD_RIGHTS_LEVELS`, `STEWARD_RIGHTS_SWITCHES` |
| `06i-steward-core.js` | `02d-session-overrides.js` | backward | `stewardWatchOf` |
| `06i-steward-core.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `06k-config-patch.js` | `00-boot.js` | backward | `MigrationHooks`, `URL`, `fsp`, `os`, `path`, `paths` |
| `06k-config-patch.js` | `01-config.js` | backward | `ConfigPatchHooks`, `connectorsToClis`, `ensureDesktopMcpWarm`, `generateMcpConfig`, `mutateConfig`, `normalizeConfig`, `refreshAgentCliPaths`, `syncAgentRolesToClaude`, `syncClaudeCliSettings` |
| `06k-config-patch.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES_REQUIRING_CONFIRM`, `STEWARD_RIGHTS_LEVELS` |
| `06k-config-patch.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_DEFAULT_TYPE`, `agentCliRetired`, `agentCliRetiredError`, `cleanModelEfforts`, `isClaudeCodeRoute` |
| `06k-config-patch.js` | `02-session-store.js` | backward | `rememberLastUsedEngineRouteInConfig` |
| `06k-config-patch.js` | `02e-session-engine-route.js` | backward | `modelChoiceOf`, `sessionEngineRouteFromConfig`, `sessionModelState`, `unroutedThreadRoute` |
| `06k-config-patch.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `invalidateMcpRuntime`, `logEvent` |
| `06k-config-patch.js` | `04ic-effort-levels.js` | backward | `EffortLevels` |
| `06k-config-patch.js` | `05-claude-engine.js` | backward | `maskedSecretConflictMessage`, `maskedSecretConflicts`, `providerConnectionRefusal`, `providersAsGiven`, `sanitizeProvider`, `unmaskSecrets` |
| `06k-config-patch.js` | `06i-steward-core.js` | backward | `StewardHooks`, `stewardChatCapableProvider`, `stewardRightsLevel`, `stewardSwitchesOff` |
| `06x-tool-batch.js` | `04i-provider-wire.js` | backward | `providerWireContextExceeded`, `providerWireOutputLimited` |
| `06y-tool-directory.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs`, `toolInvokeInnerEnvelope` |
| `06y-tool-directory.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `07-autonomy.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `AwakeTime`, `DesktopHandsHooks`, `EventStreamHooks`, `InternalMcpHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `TOOL_TIER_RANK`, `URL`, `apiFailure`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `claudeLedgerSource`, `cp`, `createNdjsonLineFeeder`, `crypto`, `dataRoot`, `fsp`, `makeId`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse`, `text` |
| `07-autonomy.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID` |
| `07-autonomy.js` | `00c-program-start.js` | backward | `programToStart` |
| `07-autonomy.js` | `00e-thread-memory.js` | backward | `ThreadMemoryHooks` |
| `07-autonomy.js` | `01-config.js` | backward | `atomicWriteJson`, `bootCliPathProbesPending`, `buildUserEnvelope`, `claudeEnvelopeWithMemory`, `claudeFolderRules`, `decodeClaudeCliText`, `detectClaudePath`, `effectiveAnthropicEnv`, `generateAgentNodeMcpConfig`, `isStorageFailure`, `readConfig`, `readForUpdate`, `readJsonForUpdate`, `resolveClaudeLauncher`, `safeSessionId`, `waitForBootCliPathProbes` |
| `07-autonomy.js` | `01c-runtime-flags.js` | backward | `appendOnlyToolSchemasEnabled`, `observationRecallEnabled` |
| `07-autonomy.js` | `01d-win-cmdline.js` | backward | `addDirArgs`, `batchSafeSpawn`, `cmdLineBudgetFor`, `launchOptions`, `spawnCmdLineLength` |
| `07-autonomy.js` | `01e-permission-modes.js` | backward | `BUILTIN_AGENT_ROLES`, `CLAUDE_PERMISSION_MODE_MAP`, `annotateAgentRoleEffective`, `clampAgentRoleToParent`, `explicitAgentRoleBudget`, `mergeAgentRole`, `normalizeAgentRole` |
| `07-autonomy.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES`, `isClaudeCodeRoute` |
| `07-autonomy.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `07-autonomy.js` | `02-session-store.js` | backward | `BRIDGED_WRITE_PATH_ARGS`, `JOURNAL_GLOBAL_MAX_BYTES`, `JOURNAL_MAX_BEFORE_BYTES`, `cliWorksInSecond`, `collectBridgedWriteTargets`, `isProviderToolArgsObject`, `registerIntervention`, `repairProviderHistoryPairing`, `repairProviderHistoryToolArgs`, `saveSession`, `settleIntervention`, `steerPrefix` |
| `07-autonomy.js` | `02d-session-overrides.js` | backward | `configAtCall`, `helperPermissionMode`, `permissionModeStricter`, `sessionDesktopToolsOf`, `threadConsentMark` |
| `07-autonomy.js` | `02e-session-engine-route.js` | backward | `inferSessionEngineRoute` |
| `07-autonomy.js` | `02f-turn-effect-kinds.js` | backward | `ACC_DESKTOP_WRITE_TOOLS`, `unprefixedBridgedName`, `unwrapToolInvokeCall` |
| `07-autonomy.js` | `03-bridge-guard.js` | backward | `ASK_PATH_ARGS`, `SecondFolderHooks`, `WriteBoundaryHooks`, `buildAttachmentPrompt`, `buildDeliveryRevisionPrompt`, `cliWriteCheck`, `existsExecutableAsync`, `guardFileToolPath`, `guardWorkspacePath`, `isDesktopComponentTool`, `nativeWriteAlwaysAsks`, `normalizeCwd`, `pathWithinRoot`, `privacyLocalIo`, `writeTargetsOfCall` |
| `07-autonomy.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `07-autonomy.js` | `03d-component-words.js` | backward | `ComponentWords` |
| `07-autonomy.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `PermissionWaitHooks`, `ToolboxHooks`, `assertSessionExecutionOwner`, `bridgedToolFunctionName`, `clearPendingPlans`, `componentUpdateNote`, `enabledToolboxComponents`, `killChildTree`, `logEvent`, `parseClaudeEvent`, `pendingPermissions`, `pendingPlans`, `promptWaitMs`, `redact`, `resolveBridge`, `resolveExternalMcpServers`, `resolveExternalMcpServersForTurn`, `revalidateSessionExecutionPermission`, `runAutomaticInterventionDecision`, `sanitizeServerId`, `scanToolboxComponents`, `schemaPointerTarget`, `turnSettlers` |
| `07-autonomy.js` | `04-visual-pipeline.js` | backward | `VisualMediaHooks`, `VisualPipeline` |
| `07-autonomy.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerCallIsTransient`, `providerCleanFailure`, `providerConnectionReset`, `providerFetch`, `providerModelPostOnce`, `providerRefusal`, `providerRetryAfterMs`, `providerScrubSecrets`, `providerThrownErrorText`, `withTransientRetry` |
| `07-autonomy.js` | `04ha-provider-history-fit.js` | backward | `conversationKeys`, `retryVagueRefusal`, `retryWithFittedHistory` |
| `07-autonomy.js` | `04i-provider-wire.js` | backward | `ProviderWireHooks`, `plainToolSchemas`, `providerBodyWithoutRejected`, `providerToolArgsUnwrapped`, `providerToolComplaint`, `providerToolsUnsupported`, `providerWireProtocol`, `providerWireProtocolForBody`, `rememberProviderRejections`, `replayExtras`, `retryWithBuiltInTools`, `retryWithFewerTools`, `retryWithSystemText`, `retryWithToolDefinitions`, `toolChoiceDisabled` |
| `07-autonomy.js` | `04ib-model-sight.js` | backward | `ModelSight` |
| `07-autonomy.js` | `04ic-effort-levels.js` | backward | `EffortLevels` |
| `07-autonomy.js` | `05-claude-engine.js` | backward | `CLAUDE_RIGHTS_HOST`, `claudeCheckSaid` |
| `07-autonomy.js` | `05a-cli-live-rights.js` | backward | `claudePutIn`, `followClaudeRights` |
| `07-autonomy.js` | `06-provider-engine.js` | backward | `EXPLORATORY_TOOLS`, `TOOL_REQUIRES`, `appendResponseLanguagePolicy`, `resultFingerprint`, `secondNotesFor`, `toolRequirementsMet` |
| `07-autonomy.js` | `06i-steward-core.js` | backward | `STEWARD_DATAROOT_CHILD`, `STEWARD_DATAROOT_SEP`, `STEWARD_DATAROOT_STATE`, `STEWARD_DATAROOT_TAIL`, `StewardHooks`, `isStewardToolName`, `stewardAutoAskIndirect`, `stewardAutoAskScanIncomplete`, `stewardAutoAskSensitiveKind`, `stewardExemptHits`, `stewardExemptScanInput`, `stewardPaidSubmissionReason`, `stewardSpokenPress`, `stewardToolPermanentlyExempt` |
| `07-autonomy.js` | `06x-tool-batch.js` | backward | `ToolBatchHooks` |
| `07-autonomy.js` | `06y-tool-directory.js` | backward | `TOOL_CALL_NAME`, `TOOL_LOAD_CHEAP_TOKENS`, `TOOL_OPEN_MAX`, `TOOL_OPEN_NAME`, `TOOL_PACK_FRONT`, `refusedServersText`, `resolveToolName`, `toolDirectoryMetaSchemas`, `toolDirectoryText`, `toolOpenEntry`, `toolShortName`, `toolsNamedByWords` |
| `07-autonomy.js` | `08-agent-runs.js` | forward | `saveAgentRun` |
| `07-autonomy.js` | `09d-token-estimation.js` | forward | `estimateTextTokensMemo` |
| `07-autonomy.js` | `10-context-governance.js` | forward | `CONTEXT_OVERFLOW_PATTERNS`, `cacheContextLength`, `cachedContextLength`, `extractContextLength`, `isContextOverflowError` |
| `07-autonomy.js` | `13f-native-tool-schemas.js` | forward | `MCP_TOOLS`, `PROVIDER_SESSION_TOOL_SCHEMAS` |
| `07-permission-files.js` | `00-boot.js` | backward | `fsp`, `path`, `samePathKey` |
| `07-permission-files.js` | `02-session-store.js` | backward | `BRIDGED_WRITE_PATH_ARGS` |
| `07-permission-files.js` | `03-bridge-guard.js` | backward | `CLI_WRITE_TOOLS`, `WriteBoundaryHooks`, `guardFileToolPath`, `privacyLocalIo` |
| `07-permission-files.js` | `04-permission-runtime.js` | backward | `PermissionWaitHooks` |
| `07-permission-files.js` | `06i-steward-core.js` | backward | `stewardExemptBareName`, `stewardExemptStructuredDelete` |
| `08-agent-runs.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `EventStreamHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SessionExecutionHooks`, `SharedResources`, `SubWorkspaceHooks`, `TOOL_TIER_RANK`, `URL`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `crypto`, `fsp`, `makeId`, `nowIso`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `samePathKey`, `zlib` |
| `08-agent-runs.js` | `00e-thread-memory.js` | backward | `ThreadMemoryHooks` |
| `08-agent-runs.js` | `01-config.js` | backward | `atomicWriteJson`, `isStorageFailure`, `providerVisionHistoryBudgetBytes`, `readConfig`, `readFileTail`, `readForUpdate`, `readJsonForUpdate`, `safeSessionId` |
| `08-agent-runs.js` | `01c-runtime-flags.js` | backward | `estimateBucketsEnabled` |
| `08-agent-runs.js` | `01e-permission-modes.js` | backward | `AGENT_ROLE_MODE_TIER_CEILING`, `AGENT_ROLE_TIER_ORDER`, `PERMISSION_MODES_REQUIRING_CONFIRM`, `agentProviderId`, `agentRoleIsUntrusted`, `agentRoleParentMode`, `clampAgentRoleToParent`, `explicitAgentRoleBudget`, `idOfName`, `resolvePermissionMode` |
| `08-agent-runs.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `08-agent-runs.js` | `01q-work-data-records.js` | backward | `WorkDataRecords` |
| `08-agent-runs.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `08-agent-runs.js` | `02-session-store.js` | backward | `LOOKING_TOOLS`, `MISSION_STALL_SIGNAL_WINDOW_MS`, `bridgedWriteRelativePathArg`, `missionSignalThrottleAllow`, `providerHistoryToolCalls`, `readInterventions`, `readSessionHeadResilient`, `registerIntervention`, `sealedFilesIn`, `sessionAssociatedSaveIsTombstoned`, `settleIntervention`, `worksInFolders` |
| `08-agent-runs.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride`, `configAtCall`, `helperPermissionMode`, `permissionModeStricter`, `sessionDesktopToolsOf` |
| `08-agent-runs.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs`, `unwrapToolInvokeCall` |
| `08-agent-runs.js` | `03-bridge-guard.js` | backward | `SecondFolderHooks`, `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `guardWorkspacePath`, `isDesktopComponentTool`, `journalBridgedWrite`, `normalizeCwd`, `pathWithinRoot`, `preflightWriteBoundary`, `privacyMapBounded`, `workspaceChangeDisplayPath` |
| `08-agent-runs.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `08-agent-runs.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `bridgedServerUnavailableMessage`, `collectBridgedTools`, `collectBridgedToolsForTurn`, `getBridgedClient`, `keptToolArrives`, `logEvent`, `pendingPermissions`, `permissionWaitMs`, `recordThreadResource`, `redact`, `resolveBridge`, `runAutomaticInterventionDecision`, `sessionBridgedCatalog`, `threadResourceInstruction` |
| `08-agent-runs.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `08-agent-runs.js` | `04h-provider-http.js` | backward | `providerBaseWithV1`, `providerCallIsTransient`, `providerOutOfCredit`, `withTransientRetry` |
| `08-agent-runs.js` | `04ha-provider-history-fit.js` | backward | `fitHash`, `fitHistoryRows` |
| `08-agent-runs.js` | `04i-provider-wire.js` | backward | `applyProviderReasoningEffort`, `forgetReplayBlocks`, `providerDroppedNotices`, `providerServerSearchCard`, `providerWireProtocol`, `rememberToolsUnsupported`, `toolsKnownUnsupported` |
| `08-agent-runs.js` | `04ib-model-sight.js` | backward | `ModelSight`, `ModelSightHooks` |
| `08-agent-runs.js` | `05-claude-engine.js` | backward | `resolveProvider` |
| `08-agent-runs.js` | `06-provider-engine.js` | backward | `TOOL_ITERATION_BUDGETS`, `appendResponseLanguagePolicy`, `buildModelExecutionFacts`, `buildProviderSystemPrompt`, `capabilitiesForTurn`, `createToolIterationTracker`, `deleteOwnFile`, `ownFileLast`, `readProjectMemory`, `resolveToolIterationBudget`, `secondFolderOf`, `turnDesktopCaps` |
| `08-agent-runs.js` | `06g-resource-leases.js` | backward | `acquireResourceLease`, `acquireToolResourceLease`, `holderForPage`, `inferToolResources`, `normalizeAgentResource`, `normalizeAgentResources`, `releaseResourceLease`, `workflowNodeResourceSpecs` |
| `08-agent-runs.js` | `06i-steward-core.js` | backward | `stewardAutoAskReason`, `stewardHelperPlace`, `stewardRunIncomplete`, `stewardSanitizeText`, `turnWasSpoken` |
| `08-agent-runs.js` | `06x-tool-batch.js` | backward | `LOOP_GUARD_LIMITS`, `NO_PROGRESS_WARN_AT`, `createLoopGuard`, `createToolBatchLedger`, `createToolCallCheck`, `createToolCallIds`, `readAhead`, `remindInResult`, `toolArgsRefusal` |
| `08-agent-runs.js` | `06y-tool-directory.js` | backward | `TOOL_CALL_NAME`, `TOOL_LOAD_CHEAP_TOKENS`, `TOOL_OPEN_NAME`, `ToolDirectoryHooks`, `finishToolCall`, `helperToolLoading`, `routeToolCall`, `toolCallEnvelope`, `unresolvedToolCall`, `wireToolCall`, `withIgnoredArguments` |
| `08-agent-runs.js` | `06z-turn-notes.js` | backward | `showFolderNews`, `workspaceNewsFor` |
| `08-agent-runs.js` | `07-autonomy.js` | backward | `ACC_DESKTOP_TOOL_NAMES`, `AGENT_RUN_TERMINAL`, `DESKTOP_MCP_SERVER_ID`, `MAIL_QUEUE_MAX`, `MEMORY_WRITE_TOOL_NAMES`, `activeAgentRuns`, `agentRunDir`, `agentRunFile`, `agentRunSnapshotStore`, `agentRunWriteChains`, `askAboutCall`, `bridgedToolTier`, `buildOpenAiTools`, `callQuestion`, `dropPolicyDisabledBridgedTools`, `fetchOpenAiModels`, `helperSays`, `nativeToolGate`, `nativeToolTier`, `neutralizeInjectedPrefixes`, `openAiStreamOnce`, `probeProviderCompletion`, `readAgentRunSnapshot`, `requestNativePermission`, `runClaudeSubAgentOnce`, `toolDisabledByPolicy`, `toolDisabledResult`, `webPayloadReason` |
| `08-agent-runs.js` | `09-workflow.js` | forward | `isParallelNativeRead`, `launchPersistedAgentRun` |
| `08-agent-runs.js` | `09d-token-estimation.js` | forward | `estimateContentTokens`, `estimateHistoryTokens`, `setEstimateBucketsV1` |
| `08-agent-runs.js` | `10-context-governance.js` | forward | `TOOL_RESULT_CAP`, `ToolPreparedMedia`, `boundToolResultForDisplay`, `calibratedEstimate`, `contextRecoveryReason`, `encodeModelToolResult`, `isContextOverflowError`, `maybeCompactSubHistory`, `modelTextReadMax`, `noteWindowOvershoot`, `providerConversationContextWindow`, `recordCompactUsage`, `refreshLocalContextProbe`, `runForcedOverflowCompaction`, `toolResultCharCap`, `writeHistorySnapshot` |
| `08-agent-runs.js` | `11-native-tools.js` | forward | `httpGetGuarded`, `ssrfCheck` |
| `08-agent-runs.js` | `12-tool-dispatch.js` | forward | `resolveEnabledSkillEntries`, `toolCall`, `toolFailureResult` |
| `08-agent-runs.js` | `13-http-router.js` | forward | `resolveNodeModel` |
| `08-agent-runs.js` | `13e-pretender-index.js` | forward | `markPretenderIndexDirty` |
| `09-workflow.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `ActivityHooks`, `AwakeTime`, `DesktopHandsHooks`, `EventStreamHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `SessionExecutionHooks`, `SharedResources`, `SubWorkspaceHooks`, `TOOL_TIER_RANK`, `ThreadRelayHooks`, `ThreadWorkspace`, `WorkDataMaintenanceHooks`, `crypto`, `fsp`, `makeId`, `neutralizeFenceTag`, `nowIso`, `path`, `text` |
| `09-workflow.js` | `01-config.js` | backward | `buildClaudeCliEnv`, `endProvisionalCliPaths`, `lastGoodConfig`, `providerVisionHistoryBudgetBytes`, `readConfig`, `safeSessionId` |
| `09-workflow.js` | `01c-runtime-flags.js` | backward | `estimateBucketsEnabled` |
| `09-workflow.js` | `01e-permission-modes.js` | backward | `AGENT_ROLE_MODE_RANK`, `AGENT_ROLE_TIER_ORDER`, `PERMISSION_MODES_REQUIRING_CONFIRM`, `agentRoleIsUntrusted`, `agentRoleParentMode`, `clampAgentRoleToParent`, `resolvePermissionMode` |
| `09-workflow.js` | `02-session-store.js` | backward | `captureTurnFolders`, `conversationSpeaker`, `folderSilent`, `journalRevertNoticesAck`, `journalRevertNoticesPeek`, `loadSession`, `mutateSession`, `providerHistoryToolCalls`, `recordMissionStalledChange`, `registerIntervention`, `saveSession`, `sessionHeadIsWorkDataError`, `sessionSaveIsTombstoned`, `settleIntervention`, `steerPrefix`, `workspaceBaselinePathKey` |
| `09-workflow.js` | `02c-turn-segments.js` | backward | `createTurnSegmentBuilder`, `crewCounts`, `iterationTextGap` |
| `09-workflow.js` | `02d-session-overrides.js` | backward | `helperLaunch`, `helperPermissionMode`, `threadPermissionModeNow` |
| `09-workflow.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `inferSessionEngineRoute`, `sessionModelRefusal`, `sessionServiceGone` |
| `09-workflow.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs`, `toolInvokeEnvelopeRepair`, `unwrapToolInvokeCall` |
| `09-workflow.js` | `03-bridge-guard.js` | backward | `WRITE_PATH_ARGS`, `buildAttachmentPrompt`, `buildDeliveryRevisionPrompt`, `cwdWarning`, `normalizeCwd`, `privacyMapBounded`, `realpathForContainment`, `resolveContainmentPath`, `stewardAssignmentReceipt`, `writePathTargets` |
| `09-workflow.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `09-workflow.js` | `03c-model-dispatch-context.js` | backward | `ModelDispatchContext` |
| `09-workflow.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `UNANSWERED_NOTE`, `activeChildren`, `assertSessionExecutionOwner`, `clearPendingPermissions`, `clearPendingPlans`, `clearPendingQuestions`, `installActiveChildEventFanout`, `lastAssistantEngine`, `logEvent`, `maskUrlQueryCredentials`, `pendingThreadResources`, `redact`, `registerSessionExecutionChild`, `resolveBridge`, `revalidateSessionExecutionPermission`, `sessionBridgedCatalog`, `stopSession` |
| `09-workflow.js` | `04-visual-pipeline.js` | backward | `VisualMediaHooks`, `VisualPipeline` |
| `09-workflow.js` | `04h-provider-http.js` | backward | `providerBaseWithV1`, `providerCallIsTransient`, `providerRefusal`, `providerThrownErrorText` |
| `09-workflow.js` | `04i-provider-wire.js` | backward | `forgetReplayBlocks`, `providerDroppedNotices`, `providerServerSearchCard`, `providerWireContentFiltered`, `providerWireContextExceeded`, `providerWireOutputLimited`, `providerWireProtocol`, `rememberToolsUnsupported`, `toolsKnownUnsupported` |
| `09-workflow.js` | `04ib-model-sight.js` | backward | `ModelSight`, `ModelSightHooks` |
| `09-workflow.js` | `04ic-effort-levels.js` | backward | `EffortLevels` |
| `09-workflow.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `resolveProvider`, `stripUrlUserinfo` |
| `09-workflow.js` | `05a-cli-live-rights.js` | backward | `maybeGiven` |
| `09-workflow.js` | `06-provider-engine.js` | backward | `buildModelExecutionFacts`, `buildPromptTaskContext`, `repairNodeJsonViaProvider`, `softwareEngineeringTaskProfile` |
| `09-workflow.js` | `06b-prompt-registry.js` | backward | `PROMPT_EN`, `PROMPT_PACK_VERSION`, `getPromptPack` |
| `09-workflow.js` | `06c-agent-loop-hooks.js` | backward | `AgentLoopHooks` |
| `09-workflow.js` | `06g-resource-leases.js` | backward | `answerInTime`, `createWorkflowResourcePool`, `folderAnswers`, `inferToolResources`, `joinAgentWorkspace`, `normalizeAgentResources`, `parentWorkspaceReceipts`, `preferWorkflowResource`, `remapAgentResources` |
| `09-workflow.js` | `06i-steward-core.js` | backward | `StewardHooks`, `isStewardToolName`, `stewardChatModelAllowed` |
| `09-workflow.js` | `06x-tool-batch.js` | backward | `closeLastToolBatch`, `createLoopGuard`, `createToolBatchLedger`, `createToolCallCheck`, `createToolCallIds`, `readAhead`, `remindInResult`, `toolArgsRefusal`, `toolResultRow` |
| `09-workflow.js` | `06y-tool-directory.js` | backward | `ToolDirectoryHooks`, `wireToolCall`, `withIgnoredArguments` |
| `09-workflow.js` | `06z-turn-notes.js` | backward | `folderNewsOfTurn` |
| `09-workflow.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `MAIL_GLOBAL_MAX`, `MAIL_PER_SENDER_MAX`, `MAIL_TEXT_MAX`, `POOL_CHAIN_MAX`, `POOL_GRACE_MS`, `POOL_MAX_TOTAL`, `activeAgentRuns`, `bridgedToolTier`, `claudeSubAgentTurnBudget`, `cleanupAgentWorktree`, `defaultAgentIsolation`, `drainSteerQueue`, `estimateToolSchemaTokens`, `failoverStickyBase`, `getAgentRoleLibrary`, `hasInterruptingSteer`, `looksLikePlan`, `nativeToolTier`, `readAgentRunSnapshot`, `requestPlanApproval`, `resumeInFlight` |
| `09-workflow.js` | `08-agent-runs.js` | backward | `AGENT_ENVELOPE_ERROR_MAX`, `AGENT_INSTRUCTION_MAX`, `AGENT_RESULT_ARCHIVE_MAX`, `accumulateRunUsage`, `agentNodeFailure`, `agentPeerBrief`, `agentRunEventsJournal`, `agentRunRoster`, `agentRunSaveFailures`, `aggregateAgentVote`, `aggregateCoverage`, `appendAgentRunEvent`, `archiveAgentNodeResult`, `buildAgentRunEnvelope`, `buildUpstreamContext`, `bumpRunIntervention`, `classifyNodeErrorText`, `classifyNodeResumeRisk`, `computeSchedulerStep`, `confirmNodeProviders`, `dedupeAgentFindings`, `deriveNodeOutputs`, `evalWaitCondition`, `evaluateNodeToolEvidence`, `evaluateWorkflowCondition`, `findChatProvider`, `flushAgentRunEvents`, `formatNodeEvidencePrompt`, `indexNodeEvidence`, `materializePoolItem`, `nodeCallsNoModel`, `nodeDeliveryEligibility`, `nodeToolOnlyLooks`, `normalizeAgentGate`, `normalizeWaitSpec`, `normalizeWorkflowCondition`, `normalizeWorkflowLoop`, `ownAgentMessageReceipt`, `parseStructuredAgentOutput`, `planNodeProviders`, `poolChainDepth`, `propagateAssignments`, `providerListsModel`, `providerName`, `purgeNodeEvidence`, `readAgentRunRecord`, `recordAgentNodeProgress`, `recordRunBudgetTrippedEvent`, `recordRunStalledEvent`, `requestDelegationPermission`, `resolveAgentTeamRoute`, `runSubAgent`, `sanitizeAgentOutputSchema`, `saveAgentRun`, `savedModelProblem`, `setNodeWaitClock`, `summarizeAgentWorkflowRun`, `syncRunEventSeq`, `unavailableAgentModel`, `validateAgentJsonSchema`, `verdictPasses`, `verifyNodeClaims`, `workflowProgressFingerprint` |
| `09-workflow.js` | `09b-replan-ledger.js` | backward | `nodeResumeNote`, `proposeReplanPatch`, `recordNodeContinuation`, `rlinkJobId`, `rlinkPendingJobIds`, `validateReplanPatch` |
| `09-workflow.js` | `09d-token-estimation.js` | backward | `estimateHistoryTokens`, `setEstimateBucketsV1` |
| `09-workflow.js` | `10-context-governance.js` | forward | `ToolPreparedMedia`, `agentNodeContextWindow`, `boundToolResultForDisplay`, `calibratedEstimate`, `contextRecoveryReason`, `encodeModelToolResult`, `maybeAutoCompact`, `maybeWriteSessionNotes`, `modelTextReadMax`, `noteWindowOvershoot`, `providerConversationContextWindow`, `recordCompactUsage`, `refreshLocalContextProbe`, `runForcedOverflowCompaction`, `upsertCompactMarker`, `writeHistorySnapshot` |
| `09-workflow.js` | `12-tool-dispatch.js` | forward | `toolCall`, `toolFailureResult` |
| `09-workflow.js` | `13-http-router.js` | forward | `buildModelHint`, `doctorLocaleCatalog`, `getProxyModelsCache`, `resolveNodeModel` |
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
| `09d-token-estimation.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `09d-token-estimation.js` | `07-autonomy.js` | backward | `estimateToolSchemaTokens` |
| `09d-token-estimation.js` | `10-context-governance.js` | forward | `ESTIMATION_RULES` |
| `10-context-governance.js` | `00-boot.js` | backward | `ActivityHooks`, `DataBackupHooks`, `DesktopHandsHooks`, `EventStreamHooks`, `InternalMcpHooks`, `MediaImageHooks`, `MigrationHooks`, `ObservationRecoveryHooks`, `RUYI_EVENTS`, `SemanticFailurePolicy`, `SemanticRuntimeHooks`, `SessionExecutionHooks`, `ThreadRelayHooks`, `URL`, `WorkDataMaintenanceHooks`, `apiSessionIdInvalid`, `appendUsageLedger`, `cachedInputTokensFromUsage`, `crypto`, `fs`, `fsp`, `localTurnTimeParts`, `makeId`, `nowIso`, `path`, `paths`, `text`, `zlib` |
| `10-context-governance.js` | `00e-thread-memory.js` | backward | `ThreadMemoryHooks` |
| `10-context-governance.js` | `01-config.js` | backward | `DurableJsonStore`, `bootCliPathProbesPending`, `cliPathsProvisionalActive`, `cliPathsScopeEntered`, `configReadGeneration`, `endProvisionalCliPaths`, `readConfig`, `readJsonBody`, `runWithProvisionalCliPaths`, `safeSessionId`, `send` |
| `10-context-governance.js` | `01c-runtime-flags.js` | backward | `compactPrefixReuseEnabled`, `evaporateBudgetBoundaryEnabled`, `historyReadDedupEnabled`, `observationRecallEnabled`, `reseedReattachFilesEnabled`, `reseedTailUnitsEnabled`, `sessionNotesEnabled`, `sessionNotesInjectEnabled`, `sessionNotesMergeEnabled`, `summaryEntityCheckEnabled`, `summaryFactTableCap`, `summaryFactTableEnabled`, `summaryPromptI18nEnabled`, `summaryRefineEnabled`, `summarySingleShotEnabled` |
| `10-context-governance.js` | `01e-permission-modes.js` | backward | `permissionModeFrom`, `resolvePermissionMode` |
| `10-context-governance.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `10-context-governance.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `10-context-governance.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `ThreadHooks`, `conversationSpeaker`, `createSession`, `createSessionFullTextSource`, `journalBytesAdjust`, `journalDir`, `journalGc`, `journalGzipStore`, `journalReadHistory`, `loadSession`, `mutateSession`, `readSessionNotes`, `refuseHeldSession`, `rememberLastUsedEngineRoute`, `repairProviderHistoryPairing`, `saveSession`, `sessionDeleteTombstones`, `sessionFullTextSequence`, `sessionGoneError`, `sessionMessagesDelta`, `sessionMessagesStamp`, `sessionObjectIsStale`, `sessionSaveIsTombstoned`, `steerPrefix`, `toolImageSessionTag`, `withJournalWriteLock`, `withLiveChoices`, `worksInFolders`, `writeSessionNotes` |
| `10-context-governance.js` | `02d-session-overrides.js` | backward | `applySessionEffort`, `permissionModeBasisOf`, `roundRights`, `sessionDesktopToolsOf`, `sessionEngineRouteScopeOverrides` |
| `10-context-governance.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `inferSessionEngineRoute`, `isModelRefusal`, `newThreadChoice`, `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig`, `sessionModelRefusal`, `threadTurnEffort` |
| `10-context-governance.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `10-context-governance.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `activeChildren`, `assertSessionExecutionOwner`, `driverAutoSessions`, `logEvent`, `recordSessionExecutionOwner`, `redact`, `requestSessionExecutionStop`, `revalidateSessionExecutionPermission`, `sessionExecutionSnapshot`, `stopSession`, `turnSettlers` |
| `10-context-governance.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `10-context-governance.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerBaseWithV1`, `providerCleanFailure`, `providerConnectionReset`, `providerModelPostOnce` |
| `10-context-governance.js` | `04i-provider-wire.js` | backward | `normalizeProviderApiStyle`, `providerBodyWithoutRejected`, `providerReasoningEffort`, `providerWireContextExceeded`, `providerWireProtocol` |
| `10-context-governance.js` | `04ic-effort-levels.js` | backward | `EffortLevels` |
| `10-context-governance.js` | `04jh-hyperlink-threads.js` | backward | `HyperLinkThreads` |
| `10-context-governance.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `runClaudeTurn` |
| `10-context-governance.js` | `06-provider-engine.js` | backward | `ProviderCallPolicyHooks`, `buildProviderSystemPrompt`, `buildStableSystemPrompt`, `settleThreadBrief` |
| `10-context-governance.js` | `06e-mission-domain.js` | backward | `pauseMissionAfterBreak`, `runMissionDriver` |
| `10-context-governance.js` | `06f-autonomy-grants.js` | backward | `activeDriverRuns`, `bindDriverRun`, `revokeGrantsForRun` |
| `10-context-governance.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `10-context-governance.js` | `06h9-semantic-policy.js` | backward | `SemanticOriginalWindows` |
| `10-context-governance.js` | `06ha-semantic-retrieval.js` | backward | `SemanticPolicyConsumers`, `SemanticRetrieval`, `SemanticWindowPolicy` |
| `10-context-governance.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `10-context-governance.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `saidMeta`, `stewardTaintJoined`, `stewardTaintToolCall`, `stewardTaintWeak`, `turnResultStopped` |
| `10-context-governance.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `10-context-governance.js` | `06x-tool-batch.js` | backward | `ToolBatchHooks` |
| `10-context-governance.js` | `06y-tool-directory.js` | backward | `historyToolCall`, `historyToolName`, `memoryToolBehind`, `memoryToolOf` |
| `10-context-governance.js` | `07-autonomy.js` | backward | `buildOpenAiTools`, `fetchOpenAiModels`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolTier`, `providerLooksLikeOllama` |
| `10-context-governance.js` | `09-workflow.js` | backward | `askTurnFolder`, `claimCliFolder`, `runOpenAiTurn` |
| `10-context-governance.js` | `09d-token-estimation.js` | backward | `CONTEXT_WINDOW_FALLBACK`, `EVAPORATED_PREFIX`, `countCjkCodeUnits`, `countDenseText`, `estimateContentTokens`, `estimateHistoryTokens`, `estimateTextTokens`, `fmtTokensServer`, `openQuestionShortened`, `tokensFromTextCounts` |
| `10b-turn-end.js` | `00-boot.js` | backward | `ActivityHooks`, `DeliveryHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `ServiceStateHooks`, `SessionExecutionHooks`, `ThreadWorkspace`, `appendUsageLedger`, `nowIso`, `text` |
| `10b-turn-end.js` | `02-session-store.js` | backward | `buildTurnSummary`, `bumpMissionChangeSeq`, `confirmNativeAnswer`, `finalizeMissionAfterTurn`, `isUntitledSessionTitle`, `loadSession`, `noteOthersInFolder`, `reconcileWorkspaceTurnBaseline`, `refuseHeldSession`, `saveSession`, `saveTurnFinalSession`, `sessionAutoSummary`, `sessionAutoTitle`, `sessionMissionId`, `sessionSaveIsTombstoned`, `sessionSchedulerTurnMatches`, `sessionSchedulerTurnReceipt`, `sessionTodosSignature`, `turnEffectsApplied`, `turnJournalEntries`, `updateSessionMeta`, `whileSessionHeld`, `wordsWereRead` |
| `10b-turn-end.js` | `02c-turn-segments.js` | backward | `createTurnSegmentBuilder` |
| `10b-turn-end.js` | `03-bridge-guard.js` | backward | `realpathForContainment` |
| `10b-turn-end.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `redact`, `stopSession`, `turnOutcomePending` |
| `10b-turn-end.js` | `06c-agent-loop-hooks.js` | backward | `AgentLoopHooks` |
| `10b-turn-end.js` | `06d-memory-domain.js` | backward | `proposeMemoryFromSession` |
| `10b-turn-end.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardWatchedThread`, `turnResultStopped` |
| `10b-turn-end.js` | `06j-scheduler-core.js` | backward | `SCHEDULER_MAY_HAVE_EXECUTED` |
| `10c-activity-record.js` | `00-boot.js` | backward | `ActivityHooks`, `fsp`, `makeId`, `nowIso`, `path`, `paths`, `safeJsonParse` |
| `10c-activity-record.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_CLI_TOOL_PREFIX` |
| `10c-activity-record.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES` |
| `10c-activity-record.js` | `02-session-store.js` | backward | `LOOKING_TOOLS`, `listSessions`, `sessionDisplayTitle` |
| `10c-activity-record.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf`, `sessionPermissionModeOf`, `stewardWatchOf` |
| `10c-activity-record.js` | `02f-turn-effect-kinds.js` | backward | `ACC_DESKTOP_WRITE_TOOLS`, `unwrapToolInvokeCall` |
| `10c-activity-record.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `10c-activity-record.js` | `04-permission-runtime.js` | backward | `flushWorkbenchLogs`, `logEvent`, `readWorkbenchLogFile`, `redact`, `sanitizeServerId` |
| `10c-activity-record.js` | `06-provider-engine.js` | backward | `normalizeStoragePolicy` |
| `10c-activity-record.js` | `06g-resource-leases.js` | backward | `ACC_DESKTOP_READ_TOOLS` |
| `10c-activity-record.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID` |
| `10c-activity-record.js` | `07-autonomy.js` | backward | `DESKTOP_MCP_SERVER_ID`, `NATIVE_TOOL_TIER`, `activeAgentRuns`, `nativeToolTier` |
| `11-native-tools.js` | `00-boot.js` | backward | `DataBackupHooks`, `EventStreamHooks`, `PS_UTF8_OUTPUT_PREAMBLE`, `RUYI_EVENTS`, `RUYI_PATH_BEFORE_VENDOR`, `SharedResources`, `ShellScriptHooks`, `SubWorkspaceHooks`, `URL`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `cp`, `createConsoleLineDecoder`, `createNdjsonLineFeeder`, `crypto`, `dataRoot`, `dataRootAliases`, `decodeConsoleText`, `fs`, `fsp`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `ruyiVendorBinDir`, `safeJsonParse`, `samePathEntry`, `zlib` |
| `11-native-tools.js` | `00c-program-start.js` | backward | `ofWorkFolder`, `programFolders`, `programToStart`, `tooDeepToStart` |
| `11-native-tools.js` | `01-config.js` | backward | `RUNTIME`, `atomicWriteJson`, `dropDamagedCopies`, `readConfig`, `readJsonForUpdate`, `safeSessionId`, `sessionPath` |
| `11-native-tools.js` | `01c-runtime-flags.js` | backward | `observationRecallEnabled` |
| `11-native-tools.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `11-native-tools.js` | `02-session-store.js` | backward | `loadSession`, `registerWorkspaceAttribution`, `sealedFileOnly`, `sessionDeleteTombstones`, `worksInSecond` |
| `11-native-tools.js` | `03-bridge-guard.js` | backward | `SecondFolderHooks`, `_dataRootReal`, `ensureDataRootReal`, `existsExecutable`, `existsExecutableAsync`, `guardFileToolPath`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `pathWithinRoot`, `privacyLocalIo`, `realpathForContainment`, `sensitiveFileIdentities` |
| `11-native-tools.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `11-native-tools.js` | `04-permission-runtime.js` | backward | `activeChildren`, `collectBridgedTools`, `endLiveChild`, `killChildTree`, `logEvent`, `redact`, `sessionBridgedCatalog` |
| `11-native-tools.js` | `04h-provider-http.js` | backward | `PROVIDER_LAN_HOST_SUFFIXES` |
| `11-native-tools.js` | `06-provider-engine.js` | backward | `markNetworkOnline`, `networkAnchors`, `probeAny` |
| `11-native-tools.js` | `06i-steward-core.js` | backward | `isStewardToolName` |
| `11-native-tools.js` | `07-autonomy.js` | backward | `MAIL_TEXT_MAX`, `activeAgentRuns`, `buildToolCatalog`, `dropPolicyDisabledBridgedTools`, `nativeToolAvailableInContext`, `neutralizeInjectedPrefixes` |
| `11-native-tools.js` | `10c-document-search.js` | backward | `DocumentSearch` |
| `11-native-tools.js` | `13f-native-tool-schemas.js` | forward | `MCP_TOOLS` |
| `11c-file-visual-io.js` | `00-boot.js` | backward | `MediaImageHooks`, `externalRoot` |
| `11c-file-visual-io.js` | `00c-program-start.js` | backward | `programToStart` |
| `11c-file-visual-io.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `11d-media-inspection.js` | `00-boot.js` | backward | `MediaImageHooks`, `externalRoot` |
| `11d-media-inspection.js` | `00c-program-start.js` | backward | `ofWorkFolder`, `programFolders`, `workFolders` |
| `11d-media-inspection.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `11d-media-inspection.js` | `11-native-tools.js` | backward | `crc32` |
| `11e-media-generation.js` | `00-boot.js` | backward | `URL`, `externalRoot` |
| `11e-media-generation.js` | `01-config.js` | backward | `send` |
| `11e-media-generation.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `11e-media-generation.js` | `04i-provider-wire.js` | backward | `providerWireProtocol` |
| `11g-hyperlink-wake.js` | `00-boot.js` | backward | `RuyiHyperLink`, `WorkDataMaintenanceHooks`, `fs`, `nowIso` |
| `11g-hyperlink-wake.js` | `01-config.js` | backward | `RUNTIME`, `readConfig`, `sessionPath` |
| `11g-hyperlink-wake.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnSettlers` |
| `11g-hyperlink-wake.js` | `04jh-hyperlink-threads.js` | backward | `HyperLinkThreads` |
| `11g-hyperlink-wake.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `activeAgentRuns` |
| `11g-hyperlink-wake.js` | `11-native-tools.js` | backward | `persistBackgroundJob`, `readBackgroundJobs` |
| `11h-outbound-network.js` | `00-boot.js` | backward | `URL`, `http` |
| `11h-outbound-network.js` | `00c-program-start.js` | backward | `programToStart` |
| `11h-outbound-network.js` | `01w-provider-connection.js` | backward | `ProviderCheckHooks` |
| `11h-outbound-network.js` | `04-permission-runtime.js` | backward | `OutboundNetworkHooks`, `logEvent` |
| `11h-outbound-network.js` | `11-native-tools.js` | backward | `NetworkEnv`, `parseProxyUrl`, `proxyForUrl` |
| `12-tool-dispatch.js` | `00-boot.js` | backward | `ASR_MAX_BODY_BYTES`, `DataBackupHooks`, `DesktopHandsHooks`, `DocumentReadingHooks`, `InternalMcpHooks`, `MediaImageHooks`, `MigrationHooks`, `OVERLAY_ID`, `RuyiHyperLink`, `SKILL_ID_RE`, `SemanticRuntimeHooks`, `SessionFullTextHooks`, `TOOL_TIER_RANK`, `URL`, `agentCliHomes`, `crypto`, `externalRoot`, `fs`, `fsp`, `isPkg`, `makeId`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `samePathKey` |
| `12-tool-dispatch.js` | `00c-program-start.js` | backward | `inWorkFolder`, `passedOver`, `programToStart`, `spawnDetachedChecked`, `tooDeepToStart` |
| `12-tool-dispatch.js` | `01-config.js` | backward | `RUNTIME`, `agentCliLauncherOk`, `agentCliLauncherOkSoon`, `atomicWriteJson`, `awaitDesktopMcpKnown`, `bootCliPathProbesPending`, `bundledNodeExe`, `commandForSelfMcp`, `configReadGeneration`, `defaultConfig`, `desktopMcpProductRoots`, `ensureDesktopMcpWarm`, `externalServerJs`, `isDesktopMcpRepo`, `normalizeConfig`, `readConfig`, `safeSessionId`, `selectedAgentCli`, `staticBase` |
| `12-tool-dispatch.js` | `01c-runtime-flags.js` | backward | `execResultCacheEnabled`, `execResultCacheMaxEntries`, `observationRecallEnabled` |
| `12-tool-dispatch.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `12-tool-dispatch.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_DEFAULT_TYPE`, `agentCliRetired` |
| `12-tool-dispatch.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `12-tool-dispatch.js` | `02-session-store.js` | backward | `JOURNAL_GLOBAL_MAX_BYTES`, `JOURNAL_KEEP_TURNS`, `JOURNAL_MAX_BEFORE_BYTES`, `SESSION_SCRATCHPAD_LIMITS`, `STAGED_PUBLISH_LINK_UNSUPPORTED`, `TURN_FILE_BACKGROUND_TOOLS`, `TURN_FILE_COMMAND_TOOLS`, `bridgedWriteRelativePathArg`, `cliCommandText`, `inAgentWorkspace`, `journalBytesImage`, `journalConfirmAfterImages`, `journalCurrentFileImage`, `journalDropEntries`, `journalFileVersion`, `journalImagesMatch`, `journalReadIndex`, `journalRecord`, `journalRecordMany`, `journalRemoveFolders`, `journalRemoveVerified`, `journalRevertLogRead`, `journalSameFile`, `journalSessionCtx`, `loadSession`, `normalizeMetaToolArgs`, `normalizeScratchpadKey`, `normalizeScratchpadText`, `normalizeTodoItems`, `publishStagedFileExclusive`, `readSessionScratchpad`, `reserveWorkspaceJournalFiles`, `scratchpadTotalChars`, `sessionObjectIsStale`, `sessionTextPrefix`, `storesInFolder`, `updateSessionScratchpad`, `watchTurnFiles`, `worksInBackground` |
| `12-tool-dispatch.js` | `02d-session-overrides.js` | backward | `cliBehindThread`, `cliEngineMode`, `configAtCall`, `liveSessionPermissionMode`, `sessionDesktopToolsOf` |
| `12-tool-dispatch.js` | `02e-session-engine-route.js` | backward | `modelChoiceOf` |
| `12-tool-dispatch.js` | `02f-turn-effect-kinds.js` | backward | `normalizeToolInvokeArgs` |
| `12-tool-dispatch.js` | `03-bridge-guard.js` | backward | `OFFICE_WRITER_LIB_RE`, `PrivacyRecipientHooks`, `REVEAL_OPEN_SAFE_EXTS`, `SecondFolderHooks`, `UNC_DENIED_ERROR`, `WriteBoundaryHooks`, `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `buildBrowserOpenSpawn`, `buildOpenSpawn`, `buildRevealSpawn`, `guardFileToolPath`, `guardWorkspaceExecute`, `invalidFileName`, `isBrowserDocumentTarget`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `isSensitiveHardlinkStat`, `journalBridgedWrite`, `normalizeCwd`, `normalizeGuardPath`, `pathWithinRoot`, `privacyInspectLocalPath`, `privacyInspectionSegment`, `privacyLocalIo`, `realpathForContainment`, `remoteUncDenialResolved`, `resolveExecCwd`, `sensitiveFileIdentities`, `withoutSensitivePaths` |
| `12-tool-dispatch.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `12-tool-dispatch.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `12-tool-dispatch.js` | `04-permission-runtime.js` | backward | `ManagedMcp`, `activeChildren`, `assertSessionExecutionOwner`, `bridgedServerUnavailableMessage`, `configureMcpFromTool`, `enabledToolboxComponents`, `getBridgedClient`, `isEquivalentDesktopAccServer`, `isNativeToolName`, `keptToolArrives`, `killChildTree`, `logEvent`, `recordThreadResource`, `resolveBridge`, `resolveExternalMcpServers`, `resolveExternalMcpServersForTurn`, `revalidateSessionExecutionPermission`, `safeMcpInventory` |
| `12-tool-dispatch.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `12-tool-dispatch.js` | `04h-provider-http.js` | backward | `providerBaseIsLocalOrLan`, `providerServiceUrl` |
| `12-tool-dispatch.js` | `04i-provider-wire.js` | backward | `providerWireProtocol` |
| `12-tool-dispatch.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `resolveAsrProvider`, `resolveProvider`, `transcribeAudioViaProvider`, `voiceLexiconAsrPromptFor` |
| `12-tool-dispatch.js` | `06-provider-engine.js` | backward | `PLAYBOOK_REQUIRES`, `buildRuntimeIdentityFacts`, `evalPlaybookAvailability`, `getCapabilities`, `listPlaybooksWithAvailability`, `loadAllPlaybooks`, `markNetworkOnline`, `neutralizeAuthoredText`, `peekCapabilities`, `playbookToolWords`, `secondFolderOf`, `updateAutomaticThreadTitle` |
| `12-tool-dispatch.js` | `06d-memory-domain.js` | backward | `listWorkbenchMemories`, `proposeMemoryRelationRevoke`, `proposeMemoryRelationTool`, `proposeMemoryRevision`, `proposeWorkbenchMemory`, `readWorkbenchMemory` |
| `12-tool-dispatch.js` | `06g-resource-leases.js` | backward | `besideCommand`, `commandHoldsFolder`, `commandOnlyLooks`, `letFilesPast`, `nativeReadChanged`, `nativeReadStamp`, `nativeReadStampOf`, `nodeScriptReadFiles`, `noteReadPastCommand`, `rememberNativeRead`, `tellCommand`, `tellLostStores`, `withBesideNote` |
| `12-tool-dispatch.js` | `06ha-semantic-retrieval.js` | backward | `SemanticRetrieval` |
| `12-tool-dispatch.js` | `06i-steward-core.js` | backward | `StewardHooks`, `isStewardToolName`, `stewardAssemblePlaybookPrompt`, `stewardPlaybookMissingInputs` |
| `12-tool-dispatch.js` | `06y-tool-directory.js` | backward | `ToolDirectoryHooks` |
| `12-tool-dispatch.js` | `07-autonomy.js` | backward | `NATIVE_COMMAND_TOOL_NAMES`, `NATIVE_DESKTOP_TOOL_NAMES`, `bridgedToolTier`, `compareToolRetrievalShadow`, `createToolLoadingState`, `listCompactTools`, `nativeToolAvailableInContext`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolSchema`, `nativeToolsAcceptingArgKeys`, `searchToolCatalog`, `toolArgsSkeleton`, `toolDisabledByPolicy`, `toolDisabledResult` |
| `12-tool-dispatch.js` | `08-agent-runs.js` | backward | `BUILTIN_AGENT_WORKFLOWS`, `getAgentWorkflows` |
| `12-tool-dispatch.js` | `10-context-governance.js` | backward | `ToolPreparedMedia`, `observationCandidateKey`, `observationCommittedMessages`, `observationMainReadAllowed`, `observationOpenRawRef`, `observationProjectedRange`, `observationProjectedSpans`, `observationResultChecks`, `observationResultFinal`, `observationResultMark`, `observationSealRawRef`, `providerTurnQuotaKey`, `rehydrateObservation`, `searchObservationSnapshots`, `toolResultBudgetChars`, `toolResultCharCap` |
| `12-tool-dispatch.js` | `10c-document-search.js` | backward | `DocumentSearch` |
| `12-tool-dispatch.js` | `11-native-tools.js` | backward | `NativeSourceHooks`, `PATTERN_BOTH_WAYS`, `READ_PAGE_JSON_BUDGET`, `REGEX_SCAN_MAX_MS`, `REGEX_SCAN_WORKER_SRC`, `ZIP_MAX_ENTRIES`, `ZIP_MAX_SINGLE_FILE`, `ZIP_MAX_TOTAL`, `adaptiveCatalogForMcp`, `binaryReadHint`, `boundedReadPage`, `classifyListPattern`, `claudeMdAudit`, `codeReviewScan`, `codebaseSymbolSearch`, `dataProfile`, `dataProfileRaw`, `debugHypothesis`, `dependencyInventory`, `describeFsWriteError`, `docsSearch`, `downloadFileNameFrom`, `embeddedIpv4FromV6`, `explicitAllowDirs`, `explicitSegmentsOfGlob`, `explicitSegmentsOfRegex`, `firstHits`, `frontendAudit`, `gitCommit`, `gitDiff`, `gitLog`, `gitNamedFile`, `gitStatus`, `globToRegExp`, `guardDownloadDest`, `holdsWords`, `httpGetGuarded`, `httpRequest`, `isBinaryReadPath`, `isPrivateAddress`, `levenshtein`, `localTargetHint`, `maybeGroup`, `normalizeGlobPatternForRoot`, `normalizeSearchPattern`, `otherDocumentsUnread`, `powershellMissingOr`, `privacyReadTextWindow`, `privacySourceActive`, `privacySourceLine`, `privacySourceLineOffsets`, `privacySourceMark`, `privacySourceViews`, `probeRgAsync`, `prunedDirsHint`, `readIfExists`, `regexScanFilesBounded`, `runGit`, `searchFileContent`, `shellKillAndWait`, `shellList`, `shellMcpChildGuard`, `shellPoll`, `shellSend`, `shellStart`, `ssrfCheck`, `walkDepthHint`, `walkEnvelopeEntries`, `walkFiles`, `walkTruncationHint`, `webFetch`, `webFetchFailMessage`, `webSearch`, `zipCollectEntries`, `zipReadCentralDir`, `zipReadEntryDataAsync`, `zipWriteAsync` |
| `12-tool-dispatch.js` | `11b-file-text-io.js` | backward | `FileTextIo` |
| `12-tool-dispatch.js` | `11c-file-visual-io.js` | backward | `FileVisualIo` |
| `12-tool-dispatch.js` | `11d-media-inspection.js` | backward | `MediaInspection` |
| `12-tool-dispatch.js` | `11e-media-generation.js` | backward | `MediaGeneration` |
| `12-tool-dispatch.js` | `11f-motion-reference.js` | backward | `MotionReference` |
| `12b-agent-sub-workspaces.js` | `00-boot.js` | backward | `ActivityHooks`, `DataBackupHooks`, `SubWorkspaceHooks`, `cp`, `crypto`, `fs`, `fsp`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeJsonParse`, `text` |
| `12b-agent-sub-workspaces.js` | `00c-program-start.js` | backward | `programToStart` |
| `12b-agent-sub-workspaces.js` | `02-session-store.js` | backward | `JOURNAL_MAX_BEFORE_BYTES`, `journalBytesImage`, `journalDropEntries`, `journalRecordMany`, `journalRemoveFolders`, `journalResolveTurnSeq`, `loadSession`, `reserveWorkspaceJournalFiles` |
| `12b-agent-sub-workspaces.js` | `02f-turn-effect-kinds.js` | backward | `unwrapToolInvokeCall` |
| `12b-agent-sub-workspaces.js` | `03-bridge-guard.js` | backward | `SecondFolderHooks`, `guardFileToolPath`, `invalidFileName`, `normalizeGuardPath`, `pathWithinRoot`, `privacyLocalIo`, `realpathForContainment` |
| `12b-agent-sub-workspaces.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `12b-agent-sub-workspaces.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `12b-agent-sub-workspaces.js` | `04-permission-runtime.js` | backward | `killChildTree`, `logEvent` |
| `12b-agent-sub-workspaces.js` | `06g-resource-leases.js` | backward | `acquireResourceLease`, `acquireToolResourceLease`, `joinAgentWorkspace`, `normalizeAgentResource`, `releaseResourceLease` |
| `12b-agent-sub-workspaces.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `agentRunFile`, `agentWorktreePathOwned`, `nativeToolTier`, `readAgentRunSnapshot`, `removeAgentWorktree` |
| `12b-agent-sub-workspaces.js` | `08-agent-runs.js` | backward | `mapPool`, `saveAgentRun` |
| `12b-agent-sub-workspaces.js` | `11-native-tools.js` | backward | `shellKillAndWait`, `shellSessions` |
| `12b-agent-sub-workspaces.js` | `11b-file-text-io.js` | backward | `FileTextIo` |
| `12b-agent-sub-workspaces.js` | `12-tool-dispatch.js` | backward | `confirmFileCheckpoints`, `fileDeleteUnaskedMode`, `journalCheckpointWarn`, `privacyLocalCleanup`, `resolveFileToolPath`, `withFileToolWriteLock` |
| `12c-turn-prompt.js` | `00-boot.js` | backward | `SharedResources`, `crypto`, `fsp`, `path` |
| `12c-turn-prompt.js` | `00e-thread-memory.js` | backward | `ThreadMemoryHooks`, `threadMemoryGate` |
| `12c-turn-prompt.js` | `01-config.js` | backward | `readConfig` |
| `12c-turn-prompt.js` | `01c-runtime-flags.js` | backward | `sessionNotesInjectEnabled`, `volatileTailLayoutEnabled` |
| `12c-turn-prompt.js` | `02-session-store.js` | backward | `readSessionNotes`, `readSessionScratchpad` |
| `12c-turn-prompt.js` | `02d-session-overrides.js` | backward | `applyThreadMemory` |
| `12c-turn-prompt.js` | `03-bridge-guard.js` | backward | `SecondFolderHooks`, `normalizeCwd` |
| `12c-turn-prompt.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `12c-turn-prompt.js` | `04-permission-runtime.js` | backward | `logEvent`, `revalidateSessionExecutionPermission`, `threadResourceInstruction`, `turnSettlers` |
| `12c-turn-prompt.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `12c-turn-prompt.js` | `04ha-provider-history-fit.js` | backward | `fitHistoryRows` |
| `12c-turn-prompt.js` | `04i-provider-wire.js` | backward | `applyProviderReasoningEffort`, `forgetReplayBlocks` |
| `12c-turn-prompt.js` | `05-claude-engine.js` | backward | `memoryPreflightMustPropagate` |
| `12c-turn-prompt.js` | `06-provider-engine.js` | backward | `appendTurnPolicies`, `buildStableSystemPrompt`, `buildVolatileParts`, `evalPlaybookAvailability`, `loadAllPlaybooks`, `neutralizeAuthoredText`, `readProjectMemory`, `secondFolderOf` |
| `12c-turn-prompt.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `12c-turn-prompt.js` | `06d-memory-domain.js` | backward | `buildMemoryConflictMap`, `buildMemoryTurnSection`, `memoryCheckFitted`, `memoryExclusionSet`, `memoryIsExpired`, `memoryLibraryFor`, `memoryProjectDir`, `memorySelectionSignature`, `readConfirmedSupersedeEdges`, `renderMemoryTurn`, `resolveMemoryPreflight` |
| `12c-turn-prompt.js` | `06i-steward-core.js` | backward | `StewardHooks` |
| `12c-turn-prompt.js` | `06z-turn-notes.js` | backward | `TURN_NOTE_KEEP_CHARS`, `dropStaleTurnNotes`, `folderNewsOf`, `keptTurnNoteEntries`, `keptTurnNotesText`, `placeTurnNotes`, `restoreTurnNotes`, `saveTurnNotes`, `showFolderNews`, `turnNote`, `turnNoteSubject`, `workspaceNewsBySession`, `workspaceNewsKey` |
| `12c-turn-prompt.js` | `07-autonomy.js` | backward | `getAgentRoleLibrary`, `projectActionModelView` |
| `12c-turn-prompt.js` | `08-agent-runs.js` | backward | `buildOrchestrateHint`, `getAgentWorkflows` |
| `12c-turn-prompt.js` | `09-workflow.js` | backward | `TurnParts` |
| `12c-turn-prompt.js` | `10-context-governance.js` | backward | `appendPromptToLastUserMessage`, `buildObservationRecallPrompt`, `buildSessionNotesInjectPrompt`, `buildSessionScratchpadInjectPrompt`, `providerConversationContextWindow`, `sealObservationHistoryReferences`, `sealObservationRuntimeText`, `summaryRequestBuilders` |
| `12c-turn-prompt.js` | `12-tool-dispatch.js` | backward | `resolveEnabledSkillEntries` |
| `12d-turn-send.js` | `00-boot.js` | backward | `ThreadWorkspace`, `cachedInputTokensFromUsage`, `crypto`, `makeId` |
| `12d-turn-send.js` | `00e-thread-memory.js` | backward | `ThreadMemoryHooks` |
| `12d-turn-send.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `12d-turn-send.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `12d-turn-send.js` | `04-permission-runtime.js` | backward | `appendLiveTail`, `hasPendingPermissionForSession`, `hasPendingQuestionForSession`, `logEvent`, `maskUrlQueryCredentials`, `resolveBridge` |
| `12d-turn-send.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `12d-turn-send.js` | `04h-provider-http.js` | backward | `providerCallIsTransient`, `providerOutOfCredit`, `withTransientRetry` |
| `12d-turn-send.js` | `05-claude-engine.js` | backward | `stripUrlUserinfo` |
| `12d-turn-send.js` | `06c-agent-loop-hooks.js` | backward | `AgentLoopHooks` |
| `12d-turn-send.js` | `06z-turn-notes.js` | backward | `workspaceNewsFor` |
| `12d-turn-send.js` | `07-autonomy.js` | backward | `bridgedToolTier`, `classifyRuntimeToolFailure`, `drainSteerQueue`, `failoverBackupRefused`, `failoverStickyBase`, `hasInterruptingSteer`, `nativeToolTier`, `openAiStreamOnce` |
| `12d-turn-send.js` | `09-workflow.js` | backward | `TurnParts` |
| `12d-turn-send.js` | `09d-token-estimation.js` | backward | `createStreamingTextEstimate`, `estimateTextTokens` |
| `12d-turn-send.js` | `10-context-governance.js` | backward | `contextObservationKey`, `noteEstimateSample`, `providerConversationContextWindow` |
| `12e-turn-tools.js` | `00-boot.js` | backward | `EventStreamHooks`, `RuyiHyperLink`, `SharedResources`, `SubWorkspaceHooks`, `TOOL_TIER_RANK`, `makeId`, `nowIso` |
| `12e-turn-tools.js` | `01-config.js` | backward | `safeSessionId` |
| `12e-turn-tools.js` | `01c-runtime-flags.js` | backward | `toolByteBudgetShadowBytes`, `toolTimeBudgetEnabled`, `toolTimeBudgetHardMs`, `toolTimeBudgetShadowEnabled`, `toolTimeBudgetWarnMs` |
| `12e-turn-tools.js` | `02-session-store.js` | backward | `TURN_FILE_COMMAND_TOOLS`, `applyMissionUpdate`, `bridgedWriteRelativePathArg`, `keepTodos`, `loadSession`, `normalizeMetaToolArgs`, `normalizeTodoItems`, `rearmMission`, `saveSession` |
| `12e-turn-tools.js` | `02d-session-overrides.js` | backward | `configAtCall`, `configWithModeNow`, `helperLaunch`, `permissionModeBasisOf`, `permissionModeNow`, `sessionDesktopToolsOf` |
| `12e-turn-tools.js` | `02f-turn-effect-kinds.js` | backward | `unwrapToolInvokeCall` |
| `12e-turn-tools.js` | `03-bridge-guard.js` | backward | `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `journalBridgedWrite`, `normalizeCwd`, `openWebAddress`, `preflightWriteBoundary` |
| `12e-turn-tools.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `12e-turn-tools.js` | `04-permission-runtime.js` | backward | `activeChildren`, `bridgedServerUnavailableMessage`, `connectorQuestions`, `getBridgedClient`, `keptToolArrives`, `logEvent`, `permissionWaitMs`, `recordThreadResource`, `requestUserQuestion`, `resolveBridge`, `revalidateSessionExecutionPermission` |
| `12e-turn-tools.js` | `06f-autonomy-grants.js` | backward | `consumeGrant` |
| `12e-turn-tools.js` | `06g-resource-leases.js` | backward | `acquireToolResourceLease`, `inferToolResources`, `releaseResourceLease` |
| `12e-turn-tools.js` | `06i-steward-core.js` | backward | `isStewardToolName`, `turnWasSpoken` |
| `12e-turn-tools.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `CROSS_SESSION_MAIL_MAX`, `MAIL_TEXT_MAX`, `activeAgentRuns`, `askAboutCall`, `bridgedToolTier`, `callNotAllowed`, `callQuestion`, `hasInterruptingSteer`, `nativeToolGate`, `nativeToolTier`, `requestNativePermission`, `toolDisabledByPolicy`, `toolDisabledResult`, `webPayloadReason` |
| `12e-turn-tools.js` | `08-agent-runs.js` | backward | `agentRunCapabilities`, `agentRunResultSlice`, `agentRunRoster`, `buildAgentRunEnvelope`, `confirmNodeProviders`, `connectorsBeyondRead`, `orchestrateArgsProblem`, `orchestrateModeProblem`, `orchestrateModelNotes`, `orchestrateTierProblem`, `ownAgentMessageReceipt`, `planNodeProviders`, `providerToolLease`, `readAgentRunRecord`, `resolveOrchestrateFollowup`, `resolveOrchestrateNodes`, `saveAgentRun` |
| `12e-turn-tools.js` | `09-workflow.js` | backward | `AGENT_STOP_WAIT_MS`, `TurnParts`, `deliverAgentRunEnvelope`, `legacySpawnToOrchestrateArgs`, `resolveAgentMailAddress`, `resolveWaitAgentsMs`, `resumeAgentRunByModel`, `retryFailedAgentNode`, `retryNodeProblem`, `runAgentWorkflow`, `settleWaitEnvelopes`, `waitForAgentRunResults` |
| `12e-turn-tools.js` | `10-context-governance.js` | backward | `toolResultBudgetChars` |
| `12e-turn-tools.js` | `12-tool-dispatch.js` | backward | `toolCall`, `toolFailureResult`, `validateNativeToolArgs` |
| `12f-turn-setup.js` | `00-boot.js` | backward | `crypto`, `localTurnTimeParts`, `nowIso` |
| `12f-turn-setup.js` | `01-config.js` | backward | `providerVisionHistoryBudgetBytes` |
| `12f-turn-setup.js` | `01c-runtime-flags.js` | backward | `budgetGuardDecision`, `budgetGuardEnabled`, `budgetGuardTurnTokens`, `budgetGuardWarnRatio` |
| `12f-turn-setup.js` | `02-session-store.js` | backward | `recordMissionBudgetTrippedChange`, `repairProviderHistoryPairing`, `repairProviderHistoryToolArgs`, `setSessionPrefixCache` |
| `12f-turn-setup.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf` |
| `12f-turn-setup.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `12f-turn-setup.js` | `04-permission-runtime.js` | backward | `collectBridgedToolsForTurn`, `logEvent`, `otherTurnsInFolder`, `startThreadResourceUsage` |
| `12f-turn-setup.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `12f-turn-setup.js` | `04ha-provider-history-fit.js` | backward | `PORTABLE_CALL_ID_RE`, `historyRowNeedsRoute` |
| `12f-turn-setup.js` | `06-provider-engine.js` | backward | `capabilitiesForSessionTurn`, `createToolIterationTracker`, `loadAllPlaybooks`, `readProjectMemory`, `resolveToolIterationBudget`, `secondFolderOf`, `turnDesktopCaps` |
| `12f-turn-setup.js` | `06b-prompt-registry.js` | backward | `getPromptPack`, `revertNoticeTurns` |
| `12f-turn-setup.js` | `06y-tool-directory.js` | backward | `TOOL_CALL_NAME`, `TOOL_LOAD_CHEAP_TOKENS`, `TOOL_OPEN_NAME`, `finishToolCall`, `routeToolCall`, `unresolvedToolCall` |
| `12f-turn-setup.js` | `07-autonomy.js` | backward | `ACTION_VIEW_MIN_CHARS`, `ACTION_VIEW_TOOLS`, `actionTargetMeta`, `buildOpenAiTools`, `compareToolRetrievalShadow`, `createToolLoadingState`, `dropPolicyDisabledBridgedTools`, `estimateToolSchemaTokens`, `getAgentRoleLibrary`, `sanitizeToolSchemaNames` |
| `12f-turn-setup.js` | `09-workflow.js` | backward | `TurnParts`, `canonicalToolInvokeCall`, `retierToolInvokeCall`, `syncProviderHistoryFromDisplay` |
| `12f-turn-setup.js` | `09d-token-estimation.js` | backward | `estimateHistoryTokens` |
| `12f-turn-setup.js` | `10-context-governance.js` | backward | `providerConversationContextWindow` |
| `12f-turn-setup.js` | `12-tool-dispatch.js` | backward | `resolveEnabledSkillEntries` |
| `13-http-router.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `APP_NAME`, `ActivityHooks`, `AwakeTime`, `CONFIG_SCHEMA`, `CheckpointDiffReviews`, `CliBusinessHooks`, `ComputerAwakeHooks`, `DATA_ROOT_MIGRATION`, `DEFAULT_PORT`, `DataBackupHooks`, `DataStopHooks`, `DesktopHandsHooks`, `DesktopLifetimeHooks`, `DocumentReadingHooks`, `EventStreamHooks`, `InternalMcpHooks`, `LEGACY_API_ERROR_CODES`, `LiveTalkHooks`, `MediaImageHooks`, `MemorySemanticHooks`, `MigrationHooks`, `OVERLAY_ID`, `ProxyModelHooks`, `RuyiHyperLink`, `SKILL_ID_RE`, `SemanticRuntimeHooks`, `ServiceStateHooks`, `SessionExecutionHooks`, `SubWorkspaceHooks`, `ThreadRelayHooks`, `URL`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `WorkDataSetupHooks`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `buildUsageSummary`, `claudeLedgerSource`, `confirmDataRoot`, `crypto`, `dataRoot`, `dataRootAliases`, `dataRootSource`, `defaultDataRoots`, `ensureDirs`, `exePath`, `externalRoot`, `flushUsageLedgerSync`, `fs`, `fsp`, `http`, `isDirectServeInvocation`, `isPkg`, `json`, `lstatOrNull`, `migrateLegacyDataRoot`, `nowIso`, `os`, `path`, `paths`, `publicBuildInfo`, `recordInstallLaunch`, `runKeyedChain`, `safeJsonParse` |
| `13-http-router.js` | `00b-ruyi-names.js` | backward | `LEGACY_RUYI_MCP_SERVER_IDS`, `RUYI_MCP_SERVER_ID` |
| `13-http-router.js` | `00c-program-start.js` | backward | `spawnDetachedChecked` |
| `13-http-router.js` | `00d-this-computer.js` | backward | `UserFolders`, `VcRuntime`, `withoutHomePath` |
| `13-http-router.js` | `00e-thread-memory.js` | backward | `ThreadMemoryHooks`, `threadMemoryScope` |
| `13-http-router.js` | `01-config.js` | backward | `ConfigPatchHooks`, `RUNTIME`, `atomicWriteJson`, `authorizeRoute`, `autoImportClaudeCodeMcp`, `beginBootCliPathProbes`, `bootCliPathProbesPending`, `contentTypeFor`, `desktopListing`, `desktopMcpAutodetectWanted`, `desktopMcpDetectionPending`, `detectClaudePath`, `detectDesktopMcp`, `effectiveAnthropicEnv`, `ensureDesktopMcpWarm`, `externalServerJs`, `finishBootCliPathProbes`, `generateMcpConfig`, `hostAllowed`, `isLoopbackBindHost`, `listenerUrl`, `mcpConfigFilePath`, `mutateConfig`, `readConfig`, `readJsonBody`, `requestIsLoopback`, `runWithProvisionalCliPaths`, `safeSessionId`, `selectedAgentCli`, `send`, `sendError`, `serveStatic`, `sweepStaleScriptFiles`, `syncAgentRolesToClaude`, `syncClaudeCliSettings`, `syncMcpServersToClaude`, `syncMcpServersToClaudeNow`, `tokenMatches`, `tokenOk`, `waitForBootCliPathProbes` |
| `13-http-router.js` | `01c-runtime-flags.js` | backward | `coreMemoryCharBudget`, `coreMemoryMaxItems`, `memoryFixedSelectionMax`, `memoryRelevanceMax`, `observationRecallEnabled` |
| `13-http-router.js` | `01e-permission-modes.js` | backward | `BUILTIN_AGENT_ROLES`, `PERMISSION_MODES`, `annotateAgentRoleEffective`, `normalizeAgentRole` |
| `13-http-router.js` | `01f-agent-cli-types.js` | backward | `offeredAgentClis` |
| `13-http-router.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13-http-router.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13-http-router.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13-http-router.js` | `01w-provider-connection.js` | backward | `ProviderCheckHooks` |
| `13-http-router.js` | `02-session-store.js` | backward | `ThreadHooks`, `finishSessionRemovals`, `flushSessionIndexSync`, `invalidateSessionIndex`, `journalBytesImage`, `journalFileVersion`, `journalPhysicalTarget`, `journalReadBefore`, `journalReadIndex`, `journalTargetAnchor`, `loadSession`, `markInterruptedInterventions`, `mutateSession`, `readSessionHeadText`, `readSessionRouteHead`, `restoreLostSessions`, `sessionHeadIsWorkDataError`, `workspaceBaselineIsCodePath`, `workspaceBaselinePathKey` |
| `13-http-router.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `sessionModelRefusal` |
| `13-http-router.js` | `03-bridge-guard.js` | backward | `PREVIEW_TEXT_EXTS`, `buildCodeEditorSpawn`, `buildRevealSpawn`, `ensureDataRootReal`, `existsExecutable`, `fileAllowedRoots`, `guardFileToolPath`, `guardWorkspacePath`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `launchCodeEditor`, `madeForProject`, `materializeCheckpointEditorDiff`, `normalizeCwd`, `pathWithinAnyRoot`, `pathWithinRoot`, `readFilePreview`, `remoteUncDenialResolved`, `resolvePreferredCodeEditor`, `resolveWorkspace` |
| `13-http-router.js` | `03b-privacy-local-drive.js` | backward | `PrivacyLocalDriveProbe` |
| `13-http-router.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `13-http-router.js` | `04-permission-runtime.js` | backward | `LOG_TAIL_DEFAULT_LINES`, `LOG_TAIL_MAX_LINES`, `OutboundNetworkHooks`, `ToolboxHooks`, `activeChildren`, `componentWorkDir`, `componentWorkRoot`, `killAllMcpClients`, `logEvent`, `makeAttachmentRecord`, `readLogTailSnapshot`, `requestSessionExecutionStop`, `resolveExternalMcpServers`, `stopSession` |
| `13-http-router.js` | `04h-provider-http.js` | backward | `providerFetch` |
| `13-http-router.js` | `05-claude-engine.js` | backward | `CLAUDE_ENDPOINT_PRESETS`, `PROVIDER_PRESETS`, `activeOpenAiProvider`, `agentCliAdapter`, `configForPage` |
| `13-http-router.js` | `06-provider-engine.js` | backward | `ERROR_CLASSES`, `buildMetricsPayload`, `buildOpsMetrics`, `capabilitiesForListing`, `capabilitiesUpgradable`, `collectAudit`, `collectStorageStats`, `deleteUserPlaybook`, `draftPlaybookFromSession`, `getCapabilities`, `listPlaybooksNonBlocking`, `listPlaybooksWithAvailability`, `matchServiceEntry`, `maybeRecordStorageTrend`, `normalizePlaybook`, `playbookReuseSources`, `recordRequestMetric`, `saveUserPlaybook`, `secondFolderOf`, `storageSweep` |
| `13-http-router.js` | `06d-memory-domain.js` | backward | `applyMemoryRelationProposal`, `decideMemoryProposal`, `deleteMemory`, `draftMemoryFromSession`, `listMemoryProjectGroups`, `loadMemoryRegistry`, `memoryFailureResponse`, `migrateLegacyAccMemory`, `migrateMemory`, `moveMemoryScope`, `patchMemoryMetadata`, `readMemoryItem`, `replayPendingMemoryProposal`, `resolveCoreMemoryState`, `saveConfirmedNewMemory`, `saveMemory`, `syncAgentInstructionImports` |
| `13-http-router.js` | `06da-memory-folders.js` | backward | `MEMORY_KEY_RE`, `MemoryFolderHooks`, `memoryIdsSince`, `memoryProjectFolders`, `memoryProjectKey`, `memorySelectionKey`, `projectKeyForCwd`, `settleMemoryFolder` |
| `13-http-router.js` | `06f-autonomy-grants.js` | backward | `activeDriverRuns`, `autonomyGrants`, `dryRunGrantFiles`, `listGrantsView`, `normalizeGrant`, `revokeAllGrants`, `revokeGrant` |
| `13-http-router.js` | `06ha-semantic-retrieval.js` | backward | `SemanticPolicyConsumers`, `SemanticWindowPolicy` |
| `13-http-router.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeCore` |
| `13-http-router.js` | `06i-steward-core.js` | backward | `StewardHooks`, `isStewardToolName` |
| `13-http-router.js` | `07-autonomy.js` | backward | `agentRolesRefused`, `buildClaudeAgentDefinitions`, `fetchOpenAiModels`, `getAgentRoleLibrary`, `projectAgentRoleFile`, `projectCwdDirectoryFailure`, `readClaudeProjectAgentRoles`, `readProjectAgentRoles`, `saveProjectAgentRoles` |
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
| `13aa-steward-delivery.js` | `00-boot.js` | backward | `DeliveryHooks`, `DocumentReadingHooks`, `RuyiHyperLink`, `ThreadRelayHooks`, `URL`, `apiFailure`, `apiSessionNotFound`, `crypto`, `fs`, `fsp`, `json`, `nowIso`, `path`, `paths` |
| `13aa-steward-delivery.js` | `01-config.js` | backward | `readConfig`, `safeSessionId`, `send`, `tokenOk` |
| `13aa-steward-delivery.js` | `02-session-store.js` | backward | `buildMissionAcceptanceProjection`, `kindForPath`, `loadSession`, `readMissionContainer`, `sessionBodyPaths`, `sessionDiskWriteSeqOf`, `sessionDisplayTitle`, `sessionMissionId`, `turnSummaryWorks` |
| `13aa-steward-delivery.js` | `03-bridge-guard.js` | backward | `ensureDataRootReal`, `fileAllowedRoots`, `isSensitiveDataPath`, `isSensitiveHardlinkAlias`, `pathWithinAnyRoot`, `readFilePreview`, `remoteUncDenialResolved` |
| `13aa-steward-delivery.js` | `04-permission-runtime.js` | backward | `sessionExecutionSnapshot` |
| `13aa-steward-delivery.js` | `06i-steward-core.js` | backward | `StewardHooks`, `stewardSamePath` |
| `13aa-steward-delivery.js` | `13j-steward-tool-base.js` | backward | `stewardFail`, `stewardRawKind` |
| `13ab-privacy-api.js` | `00-boot.js` | backward | `apiFailure`, `crypto`, `json`, `nowIso`, `path`, `paths` |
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
| `13ab-privacy-api.js` | `06i-steward-core.js` | backward | `STEWARD_BRIEF_CLOSE`, `STEWARD_BRIEF_OPEN`, `STEWARD_SESSION_ID`, `StewardHooks` |
| `13ab-privacy-api.js` | `07-autonomy.js` | backward | `nativeToolSchema` |
| `13ab-privacy-api.js` | `12-tool-dispatch.js` | backward | `TOOL_HANDLERS`, `planPrivacyToolDisclosure` |
| `13ab-privacy-api.js` | `13-http-router.js` | backward | `doctorFill`, `doctorLocaleCatalog` |
| `13ab-privacy-api.js` | `13j-steward-tool-base.js` | backward | `STEWARD_MEMORY_SCHEMA`, `stewardAppendDecision`, `stewardMemoryChain`, `stewardMemoryWriteEpoch`, `stewardPanelGate`, `stewardReadMemoryStore` |
| `13ac-mcp-consumer.js` | `00-boot.js` | backward | `ActivityHooks`, `SessionExecutionHooks`, `VERSION`, `WorkDataMaintenanceHooks`, `crypto`, `dataRoot`, `fsp`, `json`, `makeId`, `path`, `paths`, `runKeyedChain` |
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
| `13ae-cli-business-services.js` | `00-boot.js` | backward | `CliBusinessHooks`, `EventStreamHooks`, `MigrationHooks`, `WorkDataMaintenanceHooks`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `json`, `makeId`, `nowIso` |
| `13ae-cli-business-services.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_CLI_TOOL_PREFIX` |
| `13ae-cli-business-services.js` | `01-config.js` | backward | `detectClaudePath`, `readConfig`, `safeSessionId` |
| `13ae-cli-business-services.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES`, `resolvePermissionMode` |
| `13ae-cli-business-services.js` | `01f-agent-cli-types.js` | backward | `isClaudeCodeRoute` |
| `13ae-cli-business-services.js` | `02-session-store.js` | backward | `MISSION_MAX_TEXT`, `MISSION_REPLACED`, `applyMissionUpdate`, `bumpMissionChangeSeq`, `cliCommandAllowed`, `evaluateMissionCheck`, `keepTodos`, `loadSession`, `maybeFinalizeMission`, `missionControlCommand`, `mutateSession`, `normalizeMission`, `normalizeTodoItems`, `recordMissionCheckResult`, `registerIntervention`, `saveSession`, `settleIntervention` |
| `13ae-cli-business-services.js` | `02d-session-overrides.js` | backward | `applySessionDesktopToolsOverride`, `helperLaunch`, `liveSessionPermissionMode`, `permissionModeStricter`, `sessionDesktopToolsOf`, `threadConsentMark`, `threadPermissionModeNow` |
| `13ae-cli-business-services.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `inferSessionEngineRoute`, `sessionModelRefusal`, `sessionServiceGone`, `unroutedThreadRoute` |
| `13ae-cli-business-services.js` | `03-bridge-guard.js` | backward | `CLI_WRITE_TOOLS`, `bridgedReadPathGate`, `cliWriteTarget`, `existsExecutableAsync`, `nativeWriteAlwaysAsks`, `normalizeCwd` |
| `13ae-cli-business-services.js` | `04-permission-runtime.js` | backward | `PermissionWaitHooks`, `activeChildren`, `driverAutoSessions`, `logEvent`, `pendingPermissions`, `permissionWaitMs`, `requestUserQuestion`, `runAutomaticInterventionDecision` |
| `13ae-cli-business-services.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `resolveProvider` |
| `13ae-cli-business-services.js` | `06f-autonomy-grants.js` | backward | `CLI_TOOL_TIER`, `consumeGrant` |
| `13ae-cli-business-services.js` | `06i-steward-core.js` | backward | `turnWasSpoken` |
| `13ae-cli-business-services.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `CLAUDE_COMMAND_TOOLS`, `DESKTOP_MCP_SERVER_ID`, `activeAgentRuns`, `blockedSinceAsked`, `getAgentRoleLibrary`, `nativeToolGate`, `nativeToolTier`, `permissionCardFacts`, `toolDisabledByPolicy`, `toolDisabledResult` |
| `13ae-cli-business-services.js` | `08-agent-runs.js` | backward | `agentRunResultSlice`, `buildAgentRunEnvelope`, `confirmNodeProviders`, `findChatProvider`, `orchestrateModeProblem`, `planNodeProviders`, `resolveOrchestrateNodes`, `saveAgentRun` |
| `13ae-cli-business-services.js` | `09-workflow.js` | backward | `deliverAgentRunEnvelope`, `resolveWaitAgentsMs`, `runAgentWorkflow`, `settleWaitEnvelopes`, `waitForAgentRunResults` |
| `13af-internal-mcp-relay.js` | `00-boot.js` | backward | `InternalMcpHooks`, `MAX_BODY_BYTES`, `ThreadWorkspace`, `VERSION`, `crypto`, `dataRoot`, `json`, `path`, `paths` |
| `13af-internal-mcp-relay.js` | `00b-ruyi-names.js` | backward | `RUYI_MCP_SERVER_ID` |
| `13af-internal-mcp-relay.js` | `01-config.js` | backward | `RUNTIME`, `commandForSelfMcp`, `configCanonicalJson`, `readConfig`, `requestIsLoopback`, `safeSessionId`, `send` |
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
| `13ag-work-data-maintenance.js` | `00-boot.js` | backward | `DesktopLifetimeHooks`, `InternalMcpHooks`, `MediaImageHooks`, `SessionFullTextHooks`, `WorkDataMaintenanceHooks`, `WorkDataSetupHooks`, `fs`, `paths`, `usageLedgerChain` |
| `13ag-work-data-maintenance.js` | `01-config.js` | backward | `configMutateChain`, `configWriteChain`, `connectorFileChains`, `safeSessionId`, `sessionWriteChains` |
| `13ag-work-data-maintenance.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `13ag-work-data-maintenance.js` | `02-session-store.js` | backward | `flushSessionIndex`, `inflightSessionIndex`, `interventionWriteChains`, `journalRevertChains`, `journalWriteChains`, `missionChangeWriteChains`, `missionContainerChains`, `pendingSessionIndex`, `sessionIndexChain`, `sessionIndexFlushTimer`, `sessionIndexRebuildsActive`, `sessionMetaDeferChains`, `sessionMutateChains`, `sessionNotesWriteChains`, `sessionScratchpadChains` |
| `13ag-work-data-maintenance.js` | `03b-privacy-local-drive.js` | backward | `PrivacyLocalDriveProbe` |
| `13ag-work-data-maintenance.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `activeChildren`, `flushWorkbenchLogs`, `killAllMcpClients`, `logStream`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `sessionExecutionCheck`, `turnOutcomePending`, `turnSettlers` |
| `13ag-work-data-maintenance.js` | `04f-toolbox-services.js` | backward | `toolboxReconcileChain`, `toolboxServices` |
| `13ag-work-data-maintenance.js` | `05-claude-engine.js` | backward | `voiceLexiconChains` |
| `13ag-work-data-maintenance.js` | `06-provider-engine.js` | backward | `engineTranscriptLedgerChain` |
| `13ag-work-data-maintenance.js` | `06d-memory-domain.js` | backward | `agentInstructionChain`, `memoryItemWriteChains`, `memoryProposalStateChains`, `memoryRelationChains`, `memoryUsageWriteChain` |
| `13ag-work-data-maintenance.js` | `07-autonomy.js` | backward | `AGENT_RUN_TERMINAL`, `activeAgentRuns`, `agentRunWriteChains` |
| `13ag-work-data-maintenance.js` | `08-agent-runs.js` | backward | `agentRunEventChains`, `projectWorkflowChains` |
| `13ag-work-data-maintenance.js` | `10-context-governance.js` | backward | `agentWakeTimers`, `scheduleAgentWake` |
| `13ag-work-data-maintenance.js` | `11-native-tools.js` | backward | `backgroundJobChains`, `killAllShellSessions`, `shellSessions` |
| `13ag-work-data-maintenance.js` | `12-tool-dispatch.js` | backward | `fileToolWriteChains` |
| `13ag-work-data-maintenance.js` | `13-http-router.js` | backward | `proxyModelsCacheChains` |
| `13ag-work-data-maintenance.js` | `13ac-mcp-consumer.js` | backward | `McpConsumers` |
| `13ag-work-data-maintenance.js` | `13e-pretender-index.js` | backward | `flushPretenderPersist`, `pretenderIndexRuntime`, `pretenderScheduleVerify`, `schedulePretenderPersist` |
| `13ag-work-data-maintenance.js` | `13i-steward-inbox.js` | backward | `stewardAppendChain`, `stewardClearWake`, `stewardRunTick`, `stewardRuntime`, `stewardScheduleWake` |
| `13ag-work-data-maintenance.js` | `13j-steward-tool-base.js` | backward | `stewardDecisionChain`, `stewardMemoryChain` |
| `13ag-work-data-maintenance.js` | `13m-steward-runner-base.js` | backward | `stewardRunnerRuntime` |
| `13ag-work-data-maintenance.js` | `13n-steward-arbiter.js` | backward | `stewardArbiter` |
| `13ag-work-data-maintenance.js` | `13q-steward-runner-turn.js` | backward | `stewardArchiveChains`, `stewardQueuedWork`, `stewardScheduleInboxDrain`, `stewardUserWaiters` |
| `13ag-work-data-maintenance.js` | `13s-scheduler.js` | backward | `schedulerEnsureTimer`, `schedulerFiresChain`, `schedulerRuntime`, `schedulerTasksChain`, `schedulerTick` |
| `13ag-work-data-maintenance.js` | `13u-migration-center.js` | backward | `migrationChain` |
| `13ao-session-related.js` | `00-boot.js` | backward | `text` |
| `13ao-session-related.js` | `06hb-semantic-runtime.js` | backward | `SemanticRuntimeTransportProof` |
| `13ap-session-fulltext-index.js` | `00-boot.js` | backward | `MediaImageHooks`, `SemanticFailurePolicy`, `SemanticRuntimeHooks`, `SessionFullTextHooks`, `WorkDataMaintenanceHooks`, `crypto`, `decodeTextFileBytes`, `fsp`, `path`, `paths`, `text` |
| `13ap-session-fulltext-index.js` | `01-config.js` | backward | `atomicWriteJson`, `readConfig`, `safeSessionId`, `sessionPath` |
| `13ap-session-fulltext-index.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13ap-session-fulltext-index.js` | `02-session-store.js` | backward | `createSessionFullTextSource`, `sessionFullTextSourceSerial`, `sessionMeta` |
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
| `13as-session-fulltext-consumers.js` | `00-boot.js` | backward | `InternalMcpHooks`, `SessionFullTextHooks`, `fsp`, `path`, `paths` |
| `13as-session-fulltext-consumers.js` | `01-config.js` | backward | `RUNTIME`, `configReadGeneration`, `originOk`, `readConfig`, `safeSessionId`, `sessionWriteChains`, `tokenOk` |
| `13as-session-fulltext-consumers.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13as-session-fulltext-consumers.js` | `02-session-store.js` | backward | `createSessionFullTextSource`, `readSessionHeadText`, `sessionFullTextHeadWrites`, `sessionFullTextSourceSerial`, `sessionMeta` |
| `13as-session-fulltext-consumers.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf` |
| `13as-session-fulltext-consumers.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13as-session-fulltext-consumers.js` | `04-permission-runtime.js` | backward | `logEvent`, `redact`, `turnSettlers` |
| `13as-session-fulltext-consumers.js` | `06da-memory-folders.js` | backward | `projectKeyForCwd` |
| `13as-session-fulltext-consumers.js` | `06h1-search-words.js` | backward | `SearchWords` |
| `13as-session-fulltext-consumers.js` | `06ha-semantic-retrieval.js` | backward | `SemanticRetrieval` |
| `13as-session-fulltext-consumers.js` | `07-autonomy.js` | backward | `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolTier` |
| `13as-session-fulltext-consumers.js` | `10-context-governance.js` | backward | `observationMainReadAllowed` |
| `13as-session-fulltext-consumers.js` | `13ao-session-related.js` | backward | `SessionPassages` |
| `13aw-work-data-root-preference.js` | `00-boot.js` | backward | `BootRootPreference` |
| `13ax-desktop-lifetime.js` | `00-boot.js` | backward | `ComputerAwakeHooks`, `DataBackupHooks`, `DesktopLifetimeHooks`, `DocumentReadingHooks`, `SemanticRuntimeHooks`, `WorkDataMaintenanceHooks`, `desktopLifetimeBootstrap`, `fs` |
| `13ax-desktop-lifetime.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13ax-desktop-lifetime.js` | `04-permission-runtime.js` | backward | `turnSettlers` |
| `13ax-desktop-lifetime.js` | `06g-resource-leases.js` | backward | `tellBeforeClosing` |
| `13ax-desktop-lifetime.js` | `06i-steward-core.js` | backward | `StewardHooks` |
| `13ax-desktop-lifetime.js` | `07-autonomy.js` | backward | `activeAgentRuns` |
| `13ax-desktop-lifetime.js` | `13-http-router.js` | backward | `stopAllActiveTurnsSync` |
| `13ax-desktop-lifetime.js` | `13d-core-domain-routes.js` | backward | `agentRunActionCommand` |
| `13ax-desktop-lifetime.js` | `13s-scheduler.js` | backward | `stopScheduler` |
| `13b-api-domain-routes.js` | `00-boot.js` | backward | `ASR_MAX_BODY_BYTES`, `ActivityHooks`, `CheckpointDiffReviews`, `DesktopHandsHooks`, `MigrationHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `URL`, `apiFailure`, `apiSessionIdInvalid`, `appendUsageLedger`, `crypto`, `fsp`, `json`, `makeId`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse` |
| `13b-api-domain-routes.js` | `00b-ruyi-names.js` | backward | `isToolboxServerId` |
| `13b-api-domain-routes.js` | `01-config.js` | backward | `atomicWriteJson`, `buildUserEnvelope`, `claudeDesktopEntryGap`, `claudeEnvelopeWithMemory`, `claudeKeepsConnector`, `connectorsToClis`, `desktopListing`, `generateMcpConfig`, `mutateConfig`, `readConfig`, `readJsonBody`, `rewriteClaudeDesktopEntry`, `safeSessionId`, `send`, `writeToChild` |
| `13b-api-domain-routes.js` | `02-session-store.js` | backward | `bumpMissionChangeSeq`, `journalRevertLogRecord`, `journalRollback`, `mutateSession`, `newSessionEngineRoute`, `readSessionRouteHead`, `rewindSession`, `saveSession`, `steerPrefix`, `workspaceBaselinePathKey` |
| `13b-api-domain-routes.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute` |
| `13b-api-domain-routes.js` | `03a-attachment-text.js` | backward | `attachmentHead`, `attachmentWords`, `transcriptFileOf` |
| `13b-api-domain-routes.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13b-api-domain-routes.js` | `04-permission-runtime.js` | backward | `MCP_COMPAT_MATRIX`, `ToolboxHooks`, `activeChildren`, `buildMcpConnectorInventory`, `collectBridgedTools`, `findServerById`, `getBridgedClient`, `hasPendingQuestionForSession`, `invalidateMcpRuntime`, `logEvent`, `mutateMcpConnector`, `pictureWords`, `probeMcpConnector`, `redact`, `resolveBridge`, `resolveExternalMcpServers`, `sanitizeFsSegmentName`, `scanMcpSources` |
| `13b-api-domain-routes.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `13b-api-domain-routes.js` | `04h-provider-http.js` | backward | `sendRecording` |
| `13b-api-domain-routes.js` | `04ib-model-sight.js` | backward | `ModelSight` |
| `13b-api-domain-routes.js` | `04j-voice-learn.js` | backward | `VoiceLearn` |
| `13b-api-domain-routes.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `13b-api-domain-routes.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider`, `asrFixMessages`, `asrFixModeOf`, `asrFixSanity`, `maskExternalMcpServerForDisplay`, `mcpFolderReplacement`, `providerFixCompletion`, `resolveAsrFixProvider`, `resolveAsrProvider`, `resolveAsrStreamProvider`, `sanitizeExternalMcpServer`, `transcribeAudioViaProvider`, `voiceLexiconAsrPromptFor`, `voiceLexiconRead`, `voiceLexiconUpdate` |
| `13b-api-domain-routes.js` | `06-provider-engine.js` | backward | `normalizeStoragePolicy`, `storageSweep` |
| `13b-api-domain-routes.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `saidMeta` |
| `13b-api-domain-routes.js` | `07-autonomy.js` | backward | `STEER_QUEUE_MAX`, `STEER_TEXT_MAX`, `activeAgentRuns`, `steerQueueFull` |
| `13ba-media-image-contract.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13bb-media-derived-store.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13bc-media-image-processor.js` | `13ba-media-image-contract.js` | backward | `MediaImageContract` |
| `13bd-media-image-service.js` | `13ba-media-image-contract.js` | backward | `MediaImageContract` |
| `13be-media-image-host.js` | `00-boot.js` | backward | `MediaImageHooks`, `URL`, `WorkDataMaintenanceHooks`, `apiFailure`, `crypto`, `externalRoot`, `fs`, `fsp`, `json`, `path`, `paths` |
| `13be-media-image-host.js` | `01-config.js` | backward | `assertSessionIdForPath`, `atomicWriteJson`, `readConfig`, `readJsonBody`, `send`, `tokenOk` |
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
| `13bl-data-folders.js` | `01v-data-signs.js` | backward | `DataSigns` |
| `13bl-data-folders.js` | `13bk-data-backup-format.js` | backward | `DataBackupFormat` |
| `13bm-data-backup.js` | `13bk-data-backup-format.js` | backward | `DataBackupFormat` |
| `13bm-data-backup.js` | `13bl-data-folders.js` | backward | `DataFolders` |
| `13bn-data-restore.js` | `13bk-data-backup-format.js` | backward | `DataBackupFormat` |
| `13bn-data-restore.js` | `13bl-data-folders.js` | backward | `DataFolders` |
| `13bo-data-home.js` | `01v-data-signs.js` | backward | `DataSigns` |
| `13bo-data-home.js` | `13bk-data-backup-format.js` | backward | `DataBackupFormat` |
| `13bo-data-home.js` | `13bl-data-folders.js` | backward | `DataFolders` |
| `13bp-data-backup-host.js` | `00-boot.js` | backward | `ActivityHooks`, `DataBackupHooks`, `VERSION`, `WorkDataMaintenanceHooks`, `adoptDataRoot`, `confirmDataRoot`, `cp`, `crypto`, `dataRoot`, `dataRootAliases`, `dataRootSource`, `defaultDataRoots`, `desktopLifetimeBootstrap`, `externalRoot`, `fs`, `fsp`, `json`, `missedDataRoot`, `nowIso`, `os`, `path`, `paths`, `safeJsonParse` |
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
| `13bq-hyperlink-page.js` | `01-config.js` | backward | `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `sessionPath` |
| `13bq-hyperlink-page.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13bq-hyperlink-page.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `listSessions`, `loadSession` |
| `13bq-hyperlink-page.js` | `03-bridge-guard.js` | backward | `remoteUncDenialResolved` |
| `13bq-hyperlink-page.js` | `07-autonomy.js` | backward | `nativeToolGate` |
| `13br-thread-say.js` | `00-boot.js` | backward | `SessionExecutionHooks`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `json`, `nowIso` |
| `13br-thread-say.js` | `01-config.js` | backward | `keepJsonBody`, `readConfig`, `readJsonBody`, `safeSessionId`, `send` |
| `13br-thread-say.js` | `02-session-store.js` | backward | `ThreadHooks`, `isUntitledSessionTitle`, `loadSession`, `readSessionHeadResilient`, `refuseHeldSession`, `saveTurnFinalSession`, `sessionAutoTitle`, `threadWork` |
| `13br-thread-say.js` | `04-permission-runtime.js` | backward | `redact` |
| `13br-thread-say.js` | `06i-steward-core.js` | backward | `StewardHooks`, `saidMeta`, `stewardSanitizeText` |
| `13br-thread-say.js` | `10-context-governance.js` | backward | `streamChat` |
| `13br-thread-say.js` | `13j-steward-tool-base.js` | backward | `stewardFail`, `stewardRawKind`, `stewardReadSessionHead`, `stewardSpeaksEnglish` |
| `13br-thread-say.js` | `13k-steward-threads.js` | backward | `stewardLaunchTurn`, `stewardLaunchingTurns` |
| `13bs-data-stop-page.js` | `00-boot.js` | backward | `DEFAULT_PORT`, `DataStopHooks`, `DesktopLifetimeHooks`, `URL`, `VERSION`, `bootRootPreferenceFold`, `dataRoot`, `dataRootSource`, `defaultDataRoots`, `desktopLifetimeBootstrap`, `externalRoot`, `http`, `leaveDataRootAlone`, `lstatOrNull`, `missedDataRoot`, `path` |
| `13bs-data-stop-page.js` | `00c-program-start.js` | backward | `spawnDetachedChecked` |
| `13bs-data-stop-page.js` | `01-config.js` | backward | `RUNTIME`, `hostAllowed`, `listenerUrl` |
| `13bs-data-stop-page.js` | `01v-data-signs.js` | backward | `DataSigns` |
| `13bs-data-stop-page.js` | `02-session-store.js` | backward | `sealedFilesIn` |
| `13bs-data-stop-page.js` | `13-http-router.js` | backward | `listenWithFallback` |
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
| `13bt-thread-folder.js` | `00-boot.js` | backward | `URL`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `fs`, `fsp`, `json`, `path` |
| `13bt-thread-folder.js` | `01-config.js` | backward | `mutateConfig`, `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenOk` |
| `13bt-thread-folder.js` | `01e-permission-modes.js` | backward | `permissionModeFrom` |
| `13bt-thread-folder.js` | `02-session-store.js` | backward | `ThreadHooks`, `deleteSession`, `isUntitledSessionTitle`, `loadSession`, `openThread`, `readSessionHeadResilient`, `sessionAutoTitle`, `sessionDisplayTitle`, `sessionGoneError`, `updateSessionMeta`, `workspaceBaselinePathKey` |
| `13bt-thread-folder.js` | `02d-session-overrides.js` | backward | `permissionModeNow` |
| `13bt-thread-folder.js` | `03-bridge-guard.js` | backward | `SecondFolderHooks`, `normalizeCwd`, `pathWithinRoot`, `realpathForContainment` |
| `13bt-thread-folder.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13bt-thread-folder.js` | `04-permission-runtime.js` | backward | `logEvent`, `redact`, `requestSessionExecutionStop`, `sessionExecutionSnapshot`, `turnSettlers` |
| `13bt-thread-folder.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `stewardSanitizeText` |
| `13bt-thread-folder.js` | `11-native-tools.js` | backward | `gitReadOnlyGuard`, `runGit` |
| `13bt-thread-folder.js` | `13j-steward-tool-base.js` | backward | `stewardCanonWorkspacePath`, `stewardDiscardDerivedWorkspaceDir`, `stewardFoldWorkspacePath`, `stewardRawKind`, `stewardReadSessionHead`, `stewardSpeaksEnglish` |
| `13bt-thread-folder.js` | `13k-steward-threads.js` | backward | `stewardDeriveThreadCwd`, `stewardLaunchTurn`, `stewardLaunchingTurns` |
| `13bt-thread-folder.js` | `13n-steward-arbiter.js` | backward | `stewardArbiterCanLeave`, `stewardArbiterCancel`, `stewardArbiterHold`, `stewardArbiterLetGo`, `stewardArbiterMove`, `stewardArbiterWait`, `stewardArbiterWaits` |
| `13bu-memory-folders.js` | `00-boot.js` | backward | `MemorySemanticHooks`, `SKILL_ID_RE`, `URL`, `apiFailure`, `crypto`, `fsp`, `json`, `path`, `runKeyedChain` |
| `13bu-memory-folders.js` | `00e-thread-memory.js` | backward | `threadMemoryBorn`, `threadMemoryDay` |
| `13bu-memory-folders.js` | `01-config.js` | backward | `readConfig`, `readForUpdate`, `readJsonBody`, `send` |
| `13bu-memory-folders.js` | `02-session-store.js` | backward | `sealedFileOnly`, `sealedFilesIn` |
| `13bu-memory-folders.js` | `03-bridge-guard.js` | backward | `normalizeCwd` |
| `13bu-memory-folders.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13bu-memory-folders.js` | `06d-memory-domain.js` | backward | `MEMORY_NOTE_CHANGED`, `addMemoryRelations`, `cleanMemoryDate`, `dropMemoryRelations`, `findMemoryProposalDuplicate`, `fmVal`, `memoryAlsoBorn`, `memoryBodyIsWorkDataError`, `memoryBodyStore`, `memoryFailureResponse`, `memoryLibraryChanged`, `memoryLibraryWriteGeneration`, `memoryMovedFrom`, `memoryMovedFromLine`, `memoryNoteLost`, `memoryPathStamp`, `memoryRelationChains`, `memoryRelationsFile`, `memoryRetrievalKey`, `memoryTextWithLines`, `mutateMemoryUsageState`, `readMemoryDir`, `readMemoryRelations`, `readMemoryUsageState` |
| `13bu-memory-folders.js` | `06da-memory-folders.js` | backward | `MEMORY_KEY_RE`, `MemoryFolderHooks`, `isMissing`, `keepMemoryNoteHere`, `lookAtFolder`, `memoryFolderRows`, `memoryFolderSettled`, `memoryGroup`, `memoryGroupDir`, `memoryGroupHasNotes`, `memoryGroupPath`, `memoryGroups`, `memoryNoteIds`, `memoryNotesOnTheWay`, `memoryProjectFolders`, `memoryProjectKey`, `memoryProjectOfGroup`, `memoryProjectOfKey`, `memoryProjectStations`, `projectKeyForCwd`, `sameFolderId`, `settleMemoryFolder`, `updateMemoryFolder`, `withMemoryFolders` |
| `13bu-memory-folders.js` | `12-tool-dispatch.js` | backward | `parseFrontmatter` |
| `13bu-memory-folders.js` | `13-http-router.js` | backward | `memoryRequestFolder` |
| `13bv-provider-check.js` | `00-boot.js` | backward | `ServiceStateHooks`, `json` |
| `13bv-provider-check.js` | `01-config.js` | backward | `mutateConfig`, `readConfig`, `readJsonBody`, `send` |
| `13bv-provider-check.js` | `01w-provider-connection.js` | backward | `ProviderCheckHooks`, `ProviderConnection`, `ProviderConnectionCheck` |
| `13bv-provider-check.js` | `04-permission-runtime.js` | backward | `redact`, `safeUrlForDisplay` |
| `13bv-provider-check.js` | `04h-provider-http.js` | backward | `providerOutOfCredit`, `providerScrubSecrets` |
| `13bv-provider-check.js` | `04i-provider-wire.js` | backward | `PROVIDER_WIRE_PROTOCOLS`, `normalizeProviderApiStyle`, `providerWireProtocol` |
| `13bv-provider-check.js` | `05-claude-engine.js` | backward | `maskedSecretConflictMessage`, `maskedSecretConflicts`, `providerConnectionRefusal`, `providersAsGiven`, `sanitizeProvider`, `unmaskProviders` |
| `13bv-provider-check.js` | `07-autonomy.js` | backward | `fetchOpenAiModels`, `probeProviderCompletion` |
| `13bw-model-choice.js` | `00-boot.js` | backward | `RUYI_EVENTS`, `SessionExecutionHooks`, `fs`, `makeId`, `runKeyedChain` |
| `13bw-model-choice.js` | `01-config.js` | backward | `readConfig`, `sessionPath` |
| `13bw-model-choice.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `loadSession`, `readSessionHeadResilient`, `registerIntervention`, `settleIntervention` |
| `13bw-model-choice.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `inferSessionEngineRoute`, `modelChoiceOf`, `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig`, `sessionModelRefusal`, `sessionModelState`, `unroutedThreadRoute` |
| `13bw-model-choice.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13bw-model-choice.js` | `06i-steward-core.js` | backward | `stewardChatModelAllowed` |
| `13bw-model-choice.js` | `13d-core-domain-routes.js` | backward | `interventionCommandFailure` |
| `13bw-model-choice.js` | `13j-steward-tool-base.js` | backward | `stewardSpeaksEnglish` |
| `13bx-kimi-leftovers.js` | `00-boot.js` | backward | `ActivityHooks`, `MigrationHooks`, `agentCliHomes`, `findRuyiPackageRootFor`, `fs`, `fsp`, `nowIso`, `path`, `paths`, `runKeyedChain`, `safeJsonParse` |
| `13bx-kimi-leftovers.js` | `00b-ruyi-names.js` | backward | `isRuyiMcpServerId`, `isToolboxServerId` |
| `13bx-kimi-leftovers.js` | `01-config.js` | backward | `addExternalMcpServersToMap`, `atomicWriteJson`, `bridgedEnvKeyStripped`, `claudeHandoverPlace`, `configDegraded`, `connectorFileChains`, `ensureDesktopMcpWarm`, `readJsonForUpdate` |
| `13bx-kimi-leftovers.js` | `04-permission-runtime.js` | backward | `logEvent`, `resolveExternalMcpServers` |
| `13bx-kimi-leftovers.js` | `07-autonomy.js` | backward | `DESKTOP_MCP_SERVER_ID` |
| `13by-desktop-hands.js` | `00-boot.js` | backward | `DesktopHandsHooks`, `EventStreamHooks`, `RUYI_EVENTS`, `apiFailure`, `fs`, `fsp`, `json`, `os`, `path`, `safeJsonParse` |
| `13by-desktop-hands.js` | `01-config.js` | backward | `atomicWriteJson`, `awaitDesktopMcpKnown`, `lastGoodConfig`, `readJsonBody`, `send` |
| `13by-desktop-hands.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `13by-desktop-hands.js` | `02f-turn-effect-kinds.js` | backward | `ACC_DESKTOP_WRITE_TOOLS`, `IRREVERSIBLE_LEDGER_MAX`, `irreversibleToolKind`, `unwrapToolInvokeCall` |
| `13by-desktop-hands.js` | `03-bridge-guard.js` | backward | `BRIDGED_STEP_LIST_ARGS`, `isDesktopComponentTool` |
| `13by-desktop-hands.js` | `04-permission-runtime.js` | backward | `getMcpClient`, `invalidateMcpRuntime`, `isEquivalentDesktopAccServer`, `logEvent`, `mcpClientFingerprints`, `mcpClients`, `mcpEntryFingerprint`, `requestSessionExecutionStop`, `resolveExternalMcpServers`, `sessionExecutionSnapshot`, `turnSettlers` |
| `13by-desktop-hands.js` | `06i-steward-core.js` | backward | `StewardHooks`, `stewardExemptJsonArg`, `stewardExemptStepInput`, `stewardSpokenTurns` |
| `13by-desktop-hands.js` | `07-autonomy.js` | backward | `DESKTOP_MCP_SERVER_ID`, `activeAgentRuns` |
| `13bz-computer-awake.js` | `00-boot.js` | backward | `ComputerAwakeHooks`, `RUYI_EVENTS`, `cp`, `path` |
| `13bz-computer-awake.js` | `00c-program-start.js` | backward | `programToStart` |
| `13bz-computer-awake.js` | `01-config.js` | backward | `lastGoodConfig`, `readConfig` |
| `13bz-computer-awake.js` | `04-permission-runtime.js` | backward | `logEvent`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `turnSettlers` |
| `13bz-computer-awake.js` | `06i-steward-core.js` | backward | `threadOriginOf` |
| `13bz-computer-awake.js` | `07-autonomy.js` | backward | `activeAgentRuns` |
| `13bz-computer-awake.js` | `13j-steward-tool-base.js` | backward | `stewardQuickThread`, `stewardReadSessionHead` |
| `13bz-computer-awake.js` | `13m-steward-runner-base.js` | backward | `stewardRunnerRuntime` |
| `13bz-computer-awake.js` | `13n-steward-arbiter.js` | backward | `stewardArbiterWait` |
| `13bz-computer-awake.js` | `13o-steward-runner-prompt.js` | backward | `stewardThreadDigestRows` |
| `13bz-computer-awake.js` | `13p-steward-runner-actions.js` | backward | `stewardRecoveryEvents` |
| `13bz-computer-awake.js` | `13s-scheduler.js` | backward | `schedulerClockNow`, `schedulerRuntime` |
| `13c-overlay-routes.js` | `00-boot.js` | backward | `ActivityHooks`, `apiFailure`, `cp`, `crypto`, `dataRoot`, `decodeConsoleText`, `externalRoot`, `fs`, `fsp`, `json`, `path` |
| `13c-overlay-routes.js` | `00c-program-start.js` | backward | `programToStart` |
| `13c-overlay-routes.js` | `01-config.js` | backward | `readJsonBody`, `send`, `tokenOk` |
| `13c-overlay-routes.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13ca-second-folder.js` | `00-boot.js` | backward | `ActivityHooks`, `RUYI_EVENTS`, `URL`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `crypto`, `dataRoot`, `fs`, `json`, `os`, `path` |
| `13ca-second-folder.js` | `01-config.js` | backward | `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenOk` |
| `13ca-second-folder.js` | `02-session-store.js` | backward | `ThreadHooks`, `readSessionHeadResilient`, `sessionDisplayTitle`, `sessionSaveIsTombstoned`, `updateSessionMeta` |
| `13ca-second-folder.js` | `03-bridge-guard.js` | backward | `SecondFolderHooks`, `privacyInspectLocalPath`, `privacyInspectionSegment` |
| `13ca-second-folder.js` | `03ab-second-folder.js` | backward | `SecondFolder` |
| `13ca-second-folder.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `13ca-second-folder.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnSettlers` |
| `13ca-second-folder.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID` |
| `13ca-second-folder.js` | `13j-steward-tool-base.js` | backward | `stewardSpeaksEnglish` |
| `13cb-motion-drag.js` | `00-boot.js` | backward | `RuyiHyperLink`, `WorkDataMaintenanceHooks`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `cp`, `crypto`, `externalRoot`, `fsp`, `json`, `os`, `path`, `runKeyedChain` |
| `13cb-motion-drag.js` | `00c-program-start.js` | backward | `programToStart` |
| `13cb-motion-drag.js` | `01-config.js` | backward | `DurableJsonStore`, `readJsonBody`, `safeSessionId`, `send` |
| `13cb-motion-drag.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13cb-motion-drag.js` | `04-permission-runtime.js` | backward | `enabledToolboxComponents`, `getBridgedClient`, `mcpEntryFingerprint`, `mcpToolAllowed` |
| `13cb-motion-drag.js` | `04ja-hyperlink-modules.js` | backward | `RuyiHyperLinkModules` |
| `13cb-motion-drag.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `13cb-motion-drag.js` | `07-autonomy.js` | backward | `nativeToolGate` |
| `13cb-motion-drag.js` | `13bq-hyperlink-page.js` | backward | `HyperLinkPage` |
| `13cc-claude-code-use.js` | `00-boot.js` | backward | `ActivityHooks`, `MigrationHooks`, `agentCliHomes`, `forEachUsageRow`, `fs`, `fsp`, `nowIso`, `path`, `paths`, `runKeyedChain`, `safeJsonParse` |
| `13cc-claude-code-use.js` | `01-config.js` | backward | `RUYI_AGENT_FILE_MARKER_RE`, `claudeHandoverMark`, `claudeHandoverMarks`, `claudeMcpSyncChains`, `claudeUserMcpServers`, `configDegraded`, `defaultConfig`, `lastGoodConfig`, `mutateConfig`, `readConfig`, `readUserJsonObjectForMerge`, `safeSessionId`, `syncClaudeCliSettings`, `syncMcpServersToClaudeNow` |
| `13cc-claude-code-use.js` | `01f-agent-cli-types.js` | backward | `agentCliRetired`, `isClaudeCodeRoute` |
| `13cc-claude-code-use.js` | `02-session-store.js` | backward | `SESSION_STORAGE_VERSION`, `changeSessionHead`, `invalidateSessionIndex`, `readSessionBodyFile`, `readSessionHeadText`, `rememberLastUsedEngineRouteInConfig`, `sessionBodyAbsentAsEmpty`, `sessionBodyPaths`, `tellThreadChoices`, `withSessionMutateLock` |
| `13cc-claude-code-use.js` | `02d-session-overrides.js` | backward | `sessionEngineRouteOverrides` |
| `13cc-claude-code-use.js` | `02e-session-engine-route.js` | backward | `claudeCodeAnswered`, `inferSessionEngineRoute`, `retiredTypeOf`, `sessionEngineRouteFromConfig` |
| `13cc-claude-code-use.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13cc-claude-code-use.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `stewardChatCapableProvider` |
| `13cc-claude-code-use.js` | `08-agent-runs.js` | backward | `mapPool` |
| `13cc-turn-pictures.js` | `00-boot.js` | backward | `path`, `paths`, `safeJsonParse` |
| `13cc-turn-pictures.js` | `01-config.js` | backward | `DurableJsonStore`, `lastGoodConfig` |
| `13cc-turn-pictures.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `13cc-turn-pictures.js` | `03-bridge-guard.js` | backward | `buildAttachmentPrompt` |
| `13cc-turn-pictures.js` | `04-permission-runtime.js` | backward | `logEvent`, `pictureWords`, `redact` |
| `13cc-turn-pictures.js` | `04-visual-pipeline.js` | backward | `VisualMediaHooks`, `VisualPipeline` |
| `13cc-turn-pictures.js` | `04h-provider-http.js` | backward | `ProviderMediaHooks`, `providerCallIsTransient`, `providerScrubSecrets` |
| `13cc-turn-pictures.js` | `04ha-provider-history-fit.js` | backward | `fitHash` |
| `13cc-turn-pictures.js` | `04ib-model-sight.js` | backward | `ModelSight`, `ModelSightHooks` |
| `13cc-turn-pictures.js` | `05-claude-engine.js` | backward | `stripUrlUserinfo` |
| `13cc-turn-pictures.js` | `06b-prompt-registry.js` | backward | `PROMPT_EN`, `getPromptPack` |
| `13cc-turn-pictures.js` | `10-context-governance.js` | backward | `isContextOverflowError` |
| `13cc-turn-pictures.js` | `13-http-router.js` | backward | `doctorFill`, `doctorLocaleCatalog` |
| `13cc-turn-pictures.js` | `13b-api-domain-routes.js` | backward | `IMAGE_OCR_MAX_CHARS`, `maybeOcrImageAttachment` |
| `13cd-thread-seen.js` | `00-boot.js` | backward | `RUYI_EVENTS`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `json` |
| `13cd-thread-seen.js` | `01-config.js` | backward | `readJsonBody`, `safeSessionId`, `send`, `tokenOk` |
| `13cd-thread-seen.js` | `02-session-store.js` | backward | `ThreadHooks`, `changeSessionHead`, `readSessionHeadResilient`, `sessionSaveIsTombstoned`, `sessionSeenHighWater` |
| `13cd-thread-seen.js` | `04-permission-runtime.js` | backward | `activeChildren`, `turnSettlers` |
| `13cd-thread-seen.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID` |
| `13cd-thread-seen.js` | `13e-pretender-index.js` | backward | `markPretenderIndexDirty` |
| `13ce-live-talk.js` | `00-boot.js` | backward | `DesktopHandsHooks`, `LiveTalkHooks`, `apiFailure`, `apiSessionIdInvalid`, `json` |
| `13ce-live-talk.js` | `01-config.js` | backward | `readConfig`, `readJsonBody`, `safeSessionId`, `send` |
| `13ce-live-talk.js` | `02e-session-engine-route.js` | backward | `inferSessionEngineRoute`, `unroutedThreadRoute` |
| `13ce-live-talk.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13ce-live-talk.js` | `04-permission-runtime.js` | backward | `ToolboxHooks`, `logEvent` |
| `13ce-live-talk.js` | `04j-hanzi-pinyin.js` | backward | `HanziPinyin` |
| `13ce-live-talk.js` | `05-claude-engine.js` | backward | `providerFixCompletion`, `resolveProvider`, `transcribeAudioViaProvider` |
| `13ce-live-talk.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `stewardOpenAiFallback`, `stewardThreadStateFromCard` |
| `13ce-live-talk.js` | `13b-api-domain-routes.js` | backward | `appendAsrFixUsage`, `readAudioBody` |
| `13ce-live-talk.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13ce-live-talk.js` | `13j-steward-tool-base.js` | backward | `stewardReadSessionHead`, `stewardSpeaksEnglish` |
| `13ce-service-states.js` | `00-boot.js` | backward | `ServiceStateHooks`, `nowIso`, `path`, `paths` |
| `13ce-service-states.js` | `01-config.js` | backward | `DurableJsonStore`, `readConfig` |
| `13ce-service-states.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13ce-service-states.js` | `04i-provider-wire.js` | backward | `normalizeProviderApiStyle` |
| `13cf-talk-line.js` | `00-boot.js` | backward | `LiveTalkHooks`, `URL`, `apiFailure`, `crypto`, `json` |
| `13cf-talk-line.js` | `01-config.js` | backward | `readConfig`, `readJsonBody`, `send` |
| `13cf-talk-line.js` | `01w-provider-connection.js` | backward | `ProviderConnection` |
| `13cf-talk-line.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13cf-talk-line.js` | `04h-provider-http.js` | backward | `providerScrubSecrets` |
| `13cf-talk-line.js` | `04ig-talk-wire.js` | backward | `TalkWire` |
| `13cf-talk-line.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `stewardThreadStateFromCard` |
| `13cf-talk-line.js` | `13b-api-domain-routes.js` | backward | `appendAsrFixUsage`, `readAudioBody` |
| `13cf-talk-line.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13cf-talk-line.js` | `13j-steward-tool-base.js` | backward | `stewardSpeaksEnglish` |
| `13cg-thread-archive.js` | `00-boot.js` | backward | `ActivityHooks`, `RUYI_EVENTS`, `apiFailure`, `fs`, `json`, `nowIso` |
| `13cg-thread-archive.js` | `01-config.js` | backward | `STORAGE_READ_TRANSIENT`, `readJsonBody`, `safeSessionId`, `send`, `tokenOk` |
| `13cg-thread-archive.js` | `02-session-store.js` | backward | `INTERVENTION_TERMINAL`, `ThreadHooks`, `changeSessionHead`, `crewIsAtIt`, `deleteSession`, `forgetSessionRows`, `interventionShown`, `lookAtSessionHead`, `markSessionDeleted`, `notePlace`, `readInterventionsWithMeta`, `scheduleSessionIndexUpdate`, `sessionAsksNow`, `sessionAtWork`, `sessionBodyPaths`, `sessionHasCrew`, `sessionHasTurn`, `sessionIsArchived`, `sessionMeta`, `sessionSaveIsTombstoned`, `sessionSeenHighWater` |
| `13cg-thread-archive.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13cg-thread-archive.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `stewardCardIsLive` |
| `13cg-thread-archive.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `readAgentRunSnapshot` |
| `13cg-thread-archive.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex`, `markPretenderIndexDirty`, `overlayMissionCard` |
| `13d-core-domain-routes.js` | `00-boot.js` | backward | `AGENT_LIMITS`, `ActivityHooks`, `CliBusinessHooks`, `DesktopHandsHooks`, `DocumentReadingHooks`, `EventStreamHooks`, `MemorySemanticHooks`, `ProxyModelHooks`, `RUYI_EVENTS`, `SessionExecutionHooks`, `SessionFullTextHooks`, `SubWorkspaceHooks`, `ThreadRelayHooks`, `ThreadWorkspace`, `URL`, `apiFailure`, `apiSessionIdInvalid`, `apiSessionNotFound`, `crypto`, `dataRoot`, `dataRootAliases`, `fs`, `fsp`, `json`, `makeId`, `nowIso`, `os`, `path`, `paths`, `runKeyedChain`, `safeDecodeURIComponent`, `safeJsonParse` |
| `13d-core-domain-routes.js` | `00e-thread-memory.js` | backward | `cleanThreadMemory`, `putThreadMemory` |
| `13d-core-domain-routes.js` | `01-config.js` | backward | `DurableJsonStore`, `keepDamagedCopy`, `mutateConfig`, `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `sessionPath`, `tokenMatches`, `tokenOk` |
| `13d-core-domain-routes.js` | `01c-runtime-flags.js` | backward | `sessionSearchIndexEnabled` |
| `13d-core-domain-routes.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES`, `PERMISSION_MODES_REQUIRING_CONFIRM`, `resolvePermissionMode` |
| `13d-core-domain-routes.js` | `01f-agent-cli-types.js` | backward | `runnableAgentCli` |
| `13d-core-domain-routes.js` | `02-session-store.js` | backward | `SESSION_HEAD_READ_RETRIES`, `SESSION_HEAD_TRANSIENT`, `SESSION_LOAD_OMIT_PROVIDER`, `ThreadBatchProposals`, `ThreadHooks`, `buildMissionAcceptanceProjection`, `bulkDeleteUnpinnedSessions`, `bumpMissionChangeSeq`, `choicesAt`, `compactInterventionJournal`, `createMissionContainer`, `crewIsAtIt`, `deleteSession`, `detectDanglingTurn`, `foldTurnSummaries`, `interventionShown`, `journalReadIndex`, `lastEffortAt`, `listMissionContainers`, `listSessions`, `loadSession`, `missionAttachThread`, `missionContainerAcceptanceStamp`, `missionControlCommand`, `missionControlView`, `missionDetachThread`, `missionDissolveEmpty`, `missionMergeInto`, `missionSplitThreads`, `openThread`, `patchMissionContainer`, `readInterventions`, `readMissionChangesWithMeta`, `readMissionContainer`, `readMissionSessionHead`, `readSessionHeadResilient`, `readSessionHeadText`, `readSessionRouteHead`, `rememberLastUsedEngineRoute`, `sessionAsksNow`, `sessionBodyPaths`, `sessionBriefOf`, `sessionDiskWriteSeqOf`, `sessionDisplayTitle`, `sessionHasCrew`, `sessionHasTurn`, `sessionHeadIsWorkDataError`, `sessionIsArchived`, `sessionKind`, `sessionMessagesDelta`, `sessionMessagesStamp`, `sessionMeta`, `sessionMissionId`, `sessionOmittedProviderHistory`, `sessionProgress`, `sessionProviderHistoryLength`, `sessionSaveIsTombstoned`, `sessionTextPrefix`, `sessionTitleOverrides`, `tellThreadChoices`, `threadWork`, `transitionInterventionState`, `updateSessionMeta`, `withLiveChoices`, `withSessionMutateLock` |
| `13d-core-domain-routes.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride`, `permissionModeStricter`, `sessionDesktopToolsOf`, `sessionDesktopToolsOverrides`, `sessionPermissionModeOverrides`, `settingsPermissionMode`, `threadConsentMark` |
| `13d-core-domain-routes.js` | `02e-session-engine-route.js` | backward | `inferSessionEngineRoute`, `validThreadEffort` |
| `13d-core-domain-routes.js` | `03-bridge-guard.js` | backward | `normalizeCwd`, `pathWithinRoot`, `privacyInspectLocalPath`, `resolveContainmentPath` |
| `13d-core-domain-routes.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13d-core-domain-routes.js` | `04-permission-runtime.js` | backward | `activeChildren`, `extendUserQuestion`, `logEvent`, `normalizeQuestionAnswer`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `questionNeedsCard`, `redact`, `sessionExecutionObservation`, `sessionExecutionSnapshot`, `turnSettlers` |
| `13d-core-domain-routes.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `aggregateMissionState`, `deriveStewardThreadState`, `stewardCardIsLive`, `stewardRuyiOwnedPath`, `stewardSanitizeText`, `stewardThreadDisplayLabel`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardThreadStateRank`, `stewardThreadTurnQueued`, `waitReasonFor` |
| `13d-core-domain-routes.js` | `07-autonomy.js` | backward | `STEER_TEXT_MAX`, `activeAgentRuns`, `agentRunFile`, `applyAgentWorktree`, `cleanupAgentWorktree`, `getAgentRoleLibrary`, `permissionDisplayTarget`, `permissionExemptCategories`, `readAgentRunSnapshot`, `steerQueueFull` |
| `13d-core-domain-routes.js` | `08-agent-runs.js` | backward | `agentRunDigestCache`, `agentRunDigestRow`, `agentRunDigestWriteSeq`, `agentRunEventsFile`, `agentRunHealth`, `appendAgentRunEvent`, `bumpRunIntervention`, `computeWaveSeq`, `listAgentRunDigests`, `listAgentRuns`, `materializePoolItem`, `missionLatestRun`, `nodeDeliveryEligibility`, `readAgentRunEvents`, `saveAgentRun`, `stewardThreadLastRunIncomplete` |
| `13d-core-domain-routes.js` | `09-workflow.js` | backward | `launchPersistedAgentRun`, `retryFailedAgentNode` |
| `13d-core-domain-routes.js` | `09b-replan-ledger.js` | backward | `applyReplanPatch` |
| `13d-core-domain-routes.js` | `13-http-router.js` | backward | `requestedSessionSkills` |
| `13d-core-domain-routes.js` | `13e-pretender-index.js` | forward | `emptyMissionUsage`, `getPretenderProjectionIndex`, `overlayMissionCard`, `paginatePretenderProjection`, `pretenderEtag`, `pretenderHash`, `pretenderIndexMeta`, `pretenderIndexRuntime`, `pretenderLiveOverlayRevision`, `pretenderNotModified` |
| `13e-pretender-index.js` | `00-boot.js` | backward | `EventStreamHooks`, `URL`, `WorkDataMaintenanceHooks`, `apiFailure`, `crypto`, `forEachUsageRow`, `fs`, `fsp`, `nowIso`, `path`, `paths`, `safeJsonParse`, `usageLedgerChangesSince` |
| `13e-pretender-index.js` | `01-config.js` | backward | `STORAGE_READ_TRANSIENT`, `THREAD_INDEX_RECENT_DEFAULT`, `THREAD_INDEX_RECENT_MAX`, `THREAD_INDEX_RECENT_MIN`, `atomicWriteJson`, `readConfig`, `safeSessionId`, `sessionPath`, `sessionsDirOwnWriteSeq` |
| `13e-pretender-index.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13e-pretender-index.js` | `02-session-store.js` | backward | `compactInterventionJournal`, `interventionFilePath`, `interventionJournalWorthCompacting`, `readInterventionsWithMeta`, `readSessionHeadText`, `sealedFileOnly`, `sessionKind`, `sessionMissionId` |
| `13e-pretender-index.js` | `04-permission-runtime.js` | backward | `activeChildren`, `sessionExecutionSnapshot` |
| `13e-pretender-index.js` | `06i-steward-core.js` | backward | `StewardHooks`, `stewardAsksYouForThread`, `stewardThreadTurnQueued`, `stewardWatchedThread`, `threadOriginOf`, `threadVisible` |
| `13e-pretender-index.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `agentRunDir` |
| `13e-pretender-index.js` | `08-agent-runs.js` | backward | `agentRunHealth`, `listAgentRuns` |
| `13e-pretender-index.js` | `13d-core-domain-routes.js` | backward | `buildMissionCard`, `missionRunDigest` |
| `13f-native-tool-schemas.js` | `07-autonomy.js` | backward | `adaptiveMetaToolSchemas` |
| `13g-steward.js` | `00-boot.js` | backward | `SessionFullTextHooks`, `URL`, `apiFailure`, `json`, `nowIso`, `path` |
| `13g-steward.js` | `01-config.js` | backward | `configCanonicalJson`, `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenOk` |
| `13g-steward.js` | `01e-permission-modes.js` | backward | `STEWARD_RIGHTS_LEVELS` |
| `13g-steward.js` | `02-session-store.js` | backward | `loadSession` |
| `13g-steward.js` | `03-bridge-guard.js` | backward | `pathWithinRoot`, `realpathForContainment` |
| `13g-steward.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13g-steward.js` | `04-permission-runtime.js` | backward | `logEvent`, `pendingPermissions` |
| `13g-steward.js` | `06d-memory-domain.js` | backward | `memoryIsExpired`, `memoryProposalLooksSensitive` |
| `13g-steward.js` | `06i-steward-core.js` | backward | `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardExemptBareName`, `stewardExemptCallTree`, `stewardRight`, `stewardRightsLevel`, `stewardRightsShown`, `stewardSanitizeText`, `stewardSentAway`, `stewardSwitches` |
| `13g-steward.js` | `07-autonomy.js` | backward | `nativeToolSchema` |
| `13g-steward.js` | `11-native-tools.js` | backward | `shellSessions` |
| `13g-steward.js` | `12-tool-dispatch.js` | backward | `httpRequestTargetsWorkbench`, `jsonSchemaValueProblems` |
| `13g-steward.js` | `13d-core-domain-routes.js` | backward | `SESSION_SEARCH_MIN_QUERY` |
| `13g-steward.js` | `13i-steward-inbox.js` | backward | `startStewardInbox`, `stewardInboxRead`, `stewardInboxState`, `stopStewardInbox` |
| `13g-steward.js` | `13j-steward-tool-base.js` | backward | `STEWARD_MEMORY_NEW_WINDOW_MS`, `STEWARD_SEARCH_LIMIT_DEFAULT`, `STEWARD_SEARCH_LIMIT_MAX`, `stewardAppendDecision`, `stewardClampInt`, `stewardDecisionsRead`, `stewardFail`, `stewardMarkTurnReadThreads`, `stewardMemoryScopeLabel`, `stewardMutateMemory`, `stewardPanelGate`, `stewardPreflightDecision`, `stewardQuickClosed`, `stewardReadMemoryStore`, `stewardReadSessionHead`, `stewardRightsNow`, `stewardThreadsOutside`, `stewardTurnTaintedBy` |
| `13g-steward.js` | `13k-steward-threads.js` | backward | `prepareModelThreadBatch`, `stewardImplQuickAsk`, `stewardImplThreadBatchProposal`, `stewardImplThreadContinue`, `stewardImplThreadNew`, `stewardImplThreadNote`, `stewardImplThreadPermission`, `stewardImplThreadRead`, `stewardImplThreadRename`, `stewardImplThreadStatus`, `stewardImplThreadWorkspace`, `stewardImplThreadsRelated`, `stewardImplThreadsSearch`, `stewardUnattendedByModel`, `stewardUserDirected`, `threadRelatedThreads`, `threadRelationsIndex` |
| `13g-steward.js` | `13l-steward-ops.js` | backward | `STEWARD_RUN_TIGHTENING`, `stewardImplAuditTail`, `stewardImplConfigGet`, `stewardImplConfigSet`, `stewardImplDecide`, `stewardImplFileRead`, `stewardImplHealth`, `stewardImplInboxRead`, `stewardImplMemorySearch`, `stewardImplMemoryVeto`, `stewardImplMemoryWrite`, `stewardImplMissions`, `stewardImplNotify`, `stewardImplPlaybookDraft`, `stewardImplPlaybooks`, `stewardImplProviders`, `stewardImplRunAction`, `stewardImplRunsStatus`, `stewardImplSelfStatus`, `stewardImplSkillToggle`, `stewardImplSkills`, `stewardImplThreadArtifactRead`, `stewardImplUsage`, `stewardImplWebFetch`, `stewardImplWebSearch` |
| `13h-steward-runner.js` | `00-boot.js` | backward | `SessionExecutionHooks`, `URL`, `apiFailure`, `apiSessionIdInvalid`, `json` |
| `13h-steward-runner.js` | `01-config.js` | backward | `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenOk` |
| `13h-steward-runner.js` | `02-session-store.js` | backward | `ThreadHooks` |
| `13h-steward-runner.js` | `02d-session-overrides.js` | backward | `endThreadConsent` |
| `13h-steward-runner.js` | `03a-attachment-text.js` | backward | `attachmentWords` |
| `13h-steward-runner.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13h-steward-runner.js` | `04-permission-runtime.js` | backward | `pictureWords`, `requestSessionExecutionStop` |
| `13h-steward-runner.js` | `06f-autonomy-grants.js` | backward | `revokeAllGrants` |
| `13h-steward-runner.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardSanitizeText`, `waitReasonFor` |
| `13h-steward-runner.js` | `10-context-governance.js` | backward | `createTurnEventWriter` |
| `13h-steward-runner.js` | `13g-steward.js` | backward | `stewardToolHandler` |
| `13h-steward-runner.js` | `13j-steward-tool-base.js` | backward | `stewardAppendDecision`, `stewardBasisOf`, `stewardFail`, `stewardPreflightDecision`, `stewardRawKind`, `stewardReadSessionHead`, `stewardThreadPermissionMode` |
| `13h-steward-runner.js` | `13m-steward-runner-base.js` | backward | `STEWARD_TURN_DAY_MS`, `STEWARD_TURN_WINDOW_MS`, `stewardResumeRunner`, `stewardRunnerRuntime`, `stewardStopRunner` |
| `13h-steward-runner.js` | `13n-steward-arbiter.js` | backward | `stewardAcquireTurnSlot`, `stewardArbiterPrioritize`, `stewardArbiterRefresh`, `stewardArbiterSince`, `stewardArbiterState`, `stewardArbiterWait`, `stewardArbiterWorkTogether`, `stewardCancelQueuedTurn` |
| `13h-steward-runner.js` | `13o-steward-runner-prompt.js` | backward | `buildStewardSystemPrompt`, `stewardContextBudget`, `stewardVisitNotesPrompt` |
| `13h-steward-runner.js` | `13p-steward-runner-actions.js` | backward | `stewardEventLine`, `stewardShortenNotices`, `stewardTurnsInWindow` |
| `13h-steward-runner.js` | `13q-steward-runner-turn.js` | backward | `runStewardTurn`, `stewardApplyThreadTier`, `stewardCatchUpAfterStart`, `stewardEarlierTalk`, `stewardOnInboxBatch`, `stewardPersonActs`, `stewardRelayChannelFor`, `stewardRelayDeliver`, `stewardResetConversation`, `stewardRetrySoon`, `stewardRetryState`, `stewardRunAct`, `stewardTalkOpen`, `stewardTalksList`, `stewardVisit` |
| `13h1-steward-away.js` | `00-boot.js` | backward | `forEachUsageRow`, `usageRangeLowerMs` |
| `13h1-steward-away.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13h1-steward-away.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13h1-steward-away.js` | `06i-steward-core.js` | backward | `StewardHooks`, `stewardSanitizeText` |
| `13h1-steward-away.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `13h1-steward-away.js` | `13i-steward-inbox.js` | backward | `stewardReadInboxRows` |
| `13h1-steward-away.js` | `13i1-steward-visits.js` | backward | `stewardSeen` |
| `13h1-steward-away.js` | `13j-steward-tool-base.js` | backward | `stewardDecisionsRead`, `stewardOwnUsage` |
| `13h1-steward-away.js` | `13o-steward-runner-prompt.js` | backward | `stewardThreadDigestRows` |
| `13h1-steward-away.js` | `13p-steward-runner-actions.js` | backward | `stewardDisplayTitleOf`, `stewardUnfinishedFacts` |
| `13i-steward-inbox.js` | `00-boot.js` | backward | `EventStreamHooks`, `RUYI_EVENTS`, `RuyiHyperLink`, `WorkDataMaintenanceHooks`, `crypto`, `fsp`, `nowIso`, `path`, `paths`, `safeJsonParse`, `text` |
| `13i-steward-inbox.js` | `01-config.js` | backward | `STORAGE_READ_TRANSIENT`, `atomicWriteJson`, `readConfig`, `readPlainTail`, `safeSessionId` |
| `13i-steward-inbox.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13i-steward-inbox.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13i-steward-inbox.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `13i-steward-inbox.js` | `02-session-store.js` | backward | `readMissionChangesWithMeta`, `readSessionHeadResilient`, `repairMissionChangeTornTail`, `sealedFileOnly`, `sessionMissionId`, `sessionSchedulerTurnReceipt`, `sessionTextPrefix` |
| `13i-steward-inbox.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride`, `stewardWatchOf` |
| `13i-steward-inbox.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnOutcomePending`, `turnSettlers` |
| `13i-steward-inbox.js` | `06i-steward-core.js` | backward | `STEWARD_EVENT_KINDS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardCoveringLastTurn`, `stewardRightsLevel`, `stewardSanitizeText`, `stewardWatchedThread`, `threadOriginOf` |
| `13i-steward-inbox.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `13i-steward-inbox.js` | `07-autonomy.js` | backward | `activeAgentRuns` |
| `13i-steward-inbox.js` | `08-agent-runs.js` | backward | `listAgentRuns`, `readAgentRunEvents` |
| `13i-steward-inbox.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13i1-steward-visits.js` | `00-boot.js` | backward | `nowIso`, `path` |
| `13i1-steward-visits.js` | `01-config.js` | backward | `DurableJsonStore`, `STORAGE_READ_TRANSIENT` |
| `13i1-steward-visits.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `loadSession` |
| `13i1-steward-visits.js` | `04-permission-runtime.js` | backward | `logEvent` |
| `13i1-steward-visits.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID` |
| `13i1-steward-visits.js` | `10-context-governance.js` | backward | `compactionSaidByPerson` |
| `13i1-steward-visits.js` | `13i-steward-inbox.js` | backward | `stewardDir`, `stewardLoadState`, `stewardRuntime` |
| `13j-steward-tool-base.js` | `00-boot.js` | backward | `ActivityHooks`, `RUYI_EVENTS`, `apiFailure`, `decodeTextFileBytes`, `fs`, `fsp`, `nowIso`, `path`, `paths`, `safeJsonParse`, `text` |
| `13j-steward-tool-base.js` | `01-config.js` | backward | `atomicWriteJson`, `configValueEquals`, `keepDamagedCopy`, `normalizeWorkspacePathString`, `readConfig`, `readForUpdate`, `readPlainTail`, `safeSessionId`, `tokenOk` |
| `13j-steward-tool-base.js` | `01e-permission-modes.js` | backward | `resolvePermissionMode` |
| `13j-steward-tool-base.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13j-steward-tool-base.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `13j-steward-tool-base.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `detectDanglingTurn`, `listSessions`, `loadSession`, `mutateSession`, `readSessionHeadResilient`, `repairMissionChangeTornTail`, `sessionDisplayTitle`, `sessionMetaIsSteward` |
| `13j-steward-tool-base.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride` |
| `13j-steward-tool-base.js` | `03-bridge-guard.js` | backward | `pathWithinRoot` |
| `13j-steward-tool-base.js` | `03a-attachment-text.js` | backward | `attachmentWords` |
| `13j-steward-tool-base.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `pictureWords`, `redact`, `sanitizeFsSegmentName` |
| `13j-steward-tool-base.js` | `04jc-hyperlink-receipts.js` | backward | `HyperLinkReceipts` |
| `13j-steward-tool-base.js` | `06d-memory-domain.js` | backward | `cleanMemoryDate` |
| `13j-steward-tool-base.js` | `06da-memory-folders.js` | backward | `MemoryFolderHooks`, `memoryFolderRows`, `memoryProjectOfKey`, `projectKeyForCwd`, `sameMemoryProject` |
| `13j-steward-tool-base.js` | `06i-steward-core.js` | backward | `STEWARD_CONFIG_SECRET_PATTERN`, `STEWARD_EXEMPT_DELEGATION_WINDOW_MS`, `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_NOTIFY_WINDOW_MS`, `STEWARD_SESSION_ID`, `STEWARD_TAINT_HEARD`, `StewardHooks`, `stewardChatModelAllowed`, `stewardClipSay`, `stewardForeignProjection`, `stewardFullyAuto`, `stewardGoesOut`, `stewardMemoryTerms`, `stewardRightsLevel`, `stewardSamePath`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardTaintJoined`, `stewardTaintWeak`, `stewardTurnTaint` |
| `13j-steward-tool-base.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `13j-steward-tool-base.js` | `06y-tool-directory.js` | backward | `memoryToolOf` |
| `13j-steward-tool-base.js` | `08-agent-runs.js` | backward | `findChatProvider`, `providerName` |
| `13j-steward-tool-base.js` | `10-context-governance.js` | backward | `providerTurnQuotaKey` |
| `13j-steward-tool-base.js` | `13i-steward-inbox.js` | backward | `stewardDir`, `stewardPresenceRows` |
| `13k-steward-threads.js` | `00-boot.js` | backward | `DesktopHandsHooks`, `SessionFullTextHooks`, `WorkDataMaintenanceHooks`, `dataRoot`, `dataRootAliases`, `fsp`, `localTurnTimeParts`, `nowIso`, `path` |
| `13k-steward-threads.js` | `00e-thread-memory.js` | backward | `ThreadMemoryHooks` |
| `13k-steward-threads.js` | `01-config.js` | backward | `ensureDesktopMcpWarm`, `mutateConfig`, `normalizeWorkspacePathString`, `readConfig`, `safeSessionId` |
| `13k-steward-threads.js` | `01c-runtime-flags.js` | backward | `sessionSearchIndexEnabled` |
| `13k-steward-threads.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES` |
| `13k-steward-threads.js` | `02-session-store.js` | backward | `SESSION_AUTO_SUMMARY_CHARS`, `SESSION_AUTO_TITLE_CHARS`, `SESSION_BRIEF_TITLE_CHARS`, `SESSION_LOAD_OMIT_PROVIDER`, `SESSION_RECENT_REQUEST_CHARS`, `ThreadBatchProposals`, `isUntitledSessionTitle`, `listSessions`, `loadSession`, `missionIndexAdd`, `openThread`, `readInterventions`, `readMissionContainer`, `sessionDisplayTitle`, `sessionMeta`, `sessionMetaIsSteward`, `sessionMissionId`, `sessionTextPrefix`, `updateSessionMeta`, `withMissionContainerLock`, `writeMissionContainer` |
| `13k-steward-threads.js` | `02d-session-overrides.js` | backward | `sessionDesktopToolsOf`, `sessionPermissionModeOf`, `stewardWatchOf` |
| `13k-steward-threads.js` | `02e-session-engine-route.js` | backward | `isModelRefusal` |
| `13k-steward-threads.js` | `03-bridge-guard.js` | backward | `SecondFolderHooks`, `pathWithinRoot`, `realpathForContainment` |
| `13k-steward-threads.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13k-steward-threads.js` | `04-permission-runtime.js` | backward | `PermissionWaitHooks`, `activeChildren`, `logEvent`, `pendingPermissions`, `redact`, `resolveExternalMcpServers`, `sessionExecutionSnapshot`, `turnOutcomePending`, `turnSettlers` |
| `13k-steward-threads.js` | `06-provider-engine.js` | backward | `listPlaybooksWithAvailability`, `loadAllPlaybooks`, `normalizePlaybook` |
| `13k-steward-threads.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `13k-steward-threads.js` | `06d-memory-domain.js` | backward | `memoryIsExpired` |
| `13k-steward-threads.js` | `06i-steward-core.js` | backward | `STEWARD_ANSWER_BASIS`, `STEWARD_BRIEF_LIMITS`, `STEWARD_EXEMPT_EXCERPT_CHARS`, `STEWARD_EXEMPT_INPUT_CHARS`, `STEWARD_QUICK_KIND`, `STEWARD_QUICK_QUESTION_CHARS`, `STEWARD_SESSION_ID`, `STEWARD_WORKSPACE_TABLE_MAX`, `StewardHooks`, `buildStewardBrief`, `deriveStewardThreadState`, `stewardAsksYouForThread`, `stewardAssemblePlaybookPrompt`, `stewardAutoAskIndirect`, `stewardAutoAskScanIncomplete`, `stewardAutoAskSensitiveKind`, `stewardClipSay`, `stewardExemptExcerpt`, `stewardExemptHits`, `stewardExemptInputText`, `stewardExemptScanInput`, `stewardForeignProjection`, `stewardMayAct`, `stewardMayTightenTo`, `stewardOpenAiFallback`, `stewardPendingOneLine`, `stewardPermissionLabel`, `stewardPlaybookMissingInputs`, `stewardRight`, `stewardRightsLevel`, `stewardRuyiOwnedPath`, `stewardSamePath`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardStoppedRefusal`, `stewardStoppedTarget`, `stewardSwitches`, `stewardThreadAwaitingReview`, `stewardThreadDisplayLabel`, `stewardThreadEngineRoute`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardWatchedThread`, `stewardWorkspaceLabels`, `stewardWorkspaceRootFor`, `turnResultStopped`, `waitReasonFor` |
| `13k-steward-threads.js` | `07-autonomy.js` | backward | `DESKTOP_MCP_SERVER_ID`, `readAgentRunSnapshot` |
| `13k-steward-threads.js` | `08-agent-runs.js` | backward | `stewardThreadLastRunIncomplete` |
| `13k-steward-threads.js` | `10-context-governance.js` | backward | `agentWakeSuppressed`, `runSessionTurn` |
| `13k-steward-threads.js` | `12-tool-dispatch.js` | backward | `loadSkillRegistry`, `toolBudgetFor` |
| `13k-steward-threads.js` | `13-http-router.js` | backward | `sessionSkillRecords` |
| `13k-steward-threads.js` | `13b-api-domain-routes.js` | backward | `steerSessionCore` |
| `13k-steward-threads.js` | `13d-core-domain-routes.js` | backward | `SESSION_SEARCH_MIN_QUERY`, `buildMissionAggregateRows`, `missionPendingCounts`, `searchSessionsByContent`, `sessionSearchScope` |
| `13k-steward-threads.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex`, `overlayMissionCard` |
| `13k-steward-threads.js` | `13i-steward-inbox.js` | backward | `stewardManagesPermissions`, `stewardThreadHandedOver` |
| `13k-steward-threads.js` | `13j-steward-tool-base.js` | backward | `STEWARD_NOTE_PREFIX`, `STEWARD_NOTE_TEXT_MAX`, `STEWARD_PENDING_SUMMARY_MAX`, `STEWARD_QUICK_ASKS_PER_TURN`, `STEWARD_READ_CHARS_DEFAULT`, `STEWARD_READ_CHARS_MAX`, `STEWARD_READ_CHARS_MIN`, `STEWARD_READ_CLIP_MARK`, `STEWARD_READ_ROW_OVERHEAD`, `STEWARD_READ_TAIL_DEFAULT`, `STEWARD_READ_TAIL_MAX`, `STEWARD_SEARCH_LIMIT_DEFAULT`, `STEWARD_SEARCH_LIMIT_MAX`, `STEWARD_TITLE_MAX`, `hyperlinkWorksStayedIn`, `stewardAngleNote`, `stewardAnswerAsOwn`, `stewardAppendDecision`, `stewardAttachmentNames`, `stewardBasisOf`, `stewardCanonWorkspacePath`, `stewardCarryTaint`, `stewardClampInt`, `stewardContinueAttachments`, `stewardCurrentUserMessage`, `stewardDeriveWorkspaceDir`, `stewardDiscardDerivedWorkspaceDir`, `stewardDisplayKind`, `stewardEngineOf`, `stewardFail`, `stewardFoldWorkspacePath`, `stewardFolderClaims`, `stewardLastAssistantText`, `stewardLaunchReceipt`, `stewardOtherThreadTitles`, `stewardPendingQuestionIds`, `stewardPickedRoute`, `stewardQuickClosed`, `stewardQuickThread`, `stewardRawKind`, `stewardReadBucket`, `stewardReadMemoryStore`, `stewardReadSessionHead`, `stewardRepeatedMessage`, `stewardSaidByUser`, `stewardSearchRowForModel`, `stewardSearchTimedOut`, `stewardSeatedByUser`, `stewardSelectedUploads`, `stewardSpeaksEnglish`, `stewardTaintThread`, `stewardTaintUndeliverable`, `stewardThreadPermissionMode`, `stewardToolCallLine`, `stewardToolCallText`, `stewardToolCallVerdict`, `stewardTurnKeyOf`, `stewardTurnQuotaTake`, `stewardTurnTaintedBy`, `stewardTurnsHolding`, `stewardUserAskedWatch`, `stewardUserNamed`, `stewardUserViewingAsk`, `stewardWorkspaceSlug` |
| `13k1-thread-memory.js` | `00-boot.js` | backward | `RUYI_EVENTS`, `SKILL_ID_RE`, `URL`, `apiFailure`, `apiSessionNotFound`, `crypto`, `json`, `nowIso`, `paths`, `text` |
| `13k1-thread-memory.js` | `00e-thread-memory.js` | backward | `THREAD_MEMORY_OFF_MAX`, `ThreadMemoryHooks`, `changeThreadMemory`, `cleanThreadMemory`, `putThreadMemory`, `threadMemoryAway`, `threadMemoryCalled`, `threadMemoryFind`, `threadMemoryGate`, `threadMemoryGiven`, `threadMemoryIsHere`, `threadMemoryMode`, `threadMemoryOne`, `threadMemoryOwnKey`, `threadMemoryPinned`, `threadMemoryRowKey`, `threadMemorySameRow`, `threadMemoryScope`, `threadMemorySealed`, `threadMemoryTaken` |
| `13k1-thread-memory.js` | `01-config.js` | backward | `configValueEquals`, `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `tokenOk` |
| `13k1-thread-memory.js` | `01c-runtime-flags.js` | backward | `memoryFixedSelectionMax` |
| `13k1-thread-memory.js` | `01e-permission-modes.js` | backward | `STEWARD_RIGHTS_LEVELS` |
| `13k1-thread-memory.js` | `02-session-store.js` | backward | `changeSessionHead`, `loadSession`, `readSessionRouteHead`, `sessionTextPrefix` |
| `13k1-thread-memory.js` | `02d-session-overrides.js` | backward | `applyThreadMemory`, `threadMemoryStored` |
| `13k1-thread-memory.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `normalizeSessionEngineRoute` |
| `13k1-thread-memory.js` | `03-bridge-guard.js` | backward | `normalizeCwd` |
| `13k1-thread-memory.js` | `04-permission-runtime.js` | backward | `activeChildren` |
| `13k1-thread-memory.js` | `05-claude-engine.js` | backward | `activeOpenAiProvider` |
| `13k1-thread-memory.js` | `06d-memory-domain.js` | backward | `buildMemoryConflictMap`, `filterMemoryForNativeCli`, `loadMemoryRegistry`, `memoryIsExpired`, `memoryLibraryFor`, `memoryLossCount`, `memoryLossesSince`, `memoryProposalLooksSensitive`, `memorySureEntries`, `rankRelevantMemoriesScored`, `renderMemoryIndex` |
| `13k1-thread-memory.js` | `06da-memory-folders.js` | backward | `MEMORY_KEY_RE`, `memoryProjectKey`, `memoryStoredFor`, `projectKeyForCwd` |
| `13k1-thread-memory.js` | `06i-steward-core.js` | backward | `STEWARD_RIGHTS`, `STEWARD_SESSION_ID`, `STEWARD_TAINT_HEARD`, `StewardHooks`, `stewardRight`, `stewardRightsLevel`, `stewardSanitizeText` |
| `13k1-thread-memory.js` | `07-autonomy.js` | backward | `nativeToolSchema` |
| `13k1-thread-memory.js` | `13-http-router.js` | backward | `memorySelectionEntry` |
| `13k1-thread-memory.js` | `13g-steward.js` | backward | `stewardToolHandler` |
| `13k1-thread-memory.js` | `13j-steward-tool-base.js` | backward | `stewardAppendDecision`, `stewardBasisOf`, `stewardCarryTaint`, `stewardFail`, `stewardMemoryScopeMatches`, `stewardMemoryScopeOf`, `stewardMemoryWriteEpoch`, `stewardRawKind`, `stewardReadMemoryStore`, `stewardReadSessionHead`, `stewardRightsNow`, `stewardThreadPermissionMode`, `stewardTurnHeardOutside` |
| `13k1-thread-memory.js` | `13k-steward-threads.js` | backward | `stewardNotHandedOver`, `stewardResolveThreadCwd`, `stewardThreadDisplayTitle`, `stewardUserDirected` |
| `13k2-thread-memory-sending.js` | `00-boot.js` | backward | `fsp`, `path`, `safeJsonParse` |
| `13k2-thread-memory-sending.js` | `00e-thread-memory.js` | backward | `ThreadMemoryHooks`, `cleanThreadMemory`, `cleanThreadMemoryRows`, `threadMemoryCalled`, `threadMemoryFind`, `threadMemoryGate`, `threadMemoryGiven`, `threadMemoryLess`, `threadMemoryLevel`, `threadMemoryMode`, `threadMemoryOne`, `threadMemoryOwnKey`, `threadMemoryRowKey`, `threadMemoryScope`, `threadMemorySealed`, `threadMemoryTaken`, `threadMemoryWithdrawn` |
| `13k2-thread-memory-sending.js` | `01-config.js` | backward | `readConfig` |
| `13k2-thread-memory-sending.js` | `02d-session-overrides.js` | backward | `applyThreadMemory`, `threadMemoryStored` |
| `13k2-thread-memory-sending.js` | `03-bridge-guard.js` | backward | `normalizeCwd` |
| `13k2-thread-memory-sending.js` | `05-claude-engine.js` | backward | `memoryPreflightMustPropagate` |
| `13k2-thread-memory-sending.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `13k2-thread-memory-sending.js` | `06d-memory-domain.js` | backward | `buildMemoryCheckPrompt`, `buildMemoryConflictMap`, `buildMemoryPromptSection`, `filterMemoryForNativeCli`, `loadMemoryRegistry`, `memoryAskedNow`, `memoryIsExpired`, `memoryLibraryFor`, `memoryLossCount`, `memoryLossesSince`, `memoryLostIs`, `memoryRetrievalKey`, `renderMemoryTurn`, `resolveMemoryPreflight`, `threadWithMemoriesNow` |
| `13k2-thread-memory-sending.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID` |
| `13k2-thread-memory-sending.js` | `06y-tool-directory.js` | backward | `historyToolName`, `memoryToolOf` |
| `13k2-thread-memory-sending.js` | `10-context-governance.js` | backward | `SUMMARY_MEMORY_TAKEN` |
| `13k2-thread-memory-sending.js` | `13j-steward-tool-base.js` | backward | `stewardMemoryWriteEpoch` |
| `13k2-thread-memory-sending.js` | `13k1-thread-memory.js` | backward | `stewardEntriesForThread` |
| `13k3-steward-inbox-rows.js` | `00-boot.js` | backward | `ActivityHooks`, `nowIso` |
| `13k3-steward-inbox-rows.js` | `01-config.js` | backward | `readConfig`, `safeSessionId` |
| `13k3-steward-inbox-rows.js` | `02-session-store.js` | backward | `loadSession`, `readInterventions`, `turnEffectsApplied`, `updateSessionMeta` |
| `13k3-steward-inbox-rows.js` | `06i-steward-core.js` | backward | `STEWARD_DELIVERABLE_CHARS`, `STEWARD_QUICK_ANSWER_CHARS`, `STEWARD_QUICK_KIND`, `StewardHooks`, `stewardRightsLevel`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardWatchedThread` |
| `13k3-steward-inbox-rows.js` | `13-http-router.js` | backward | `doctorLocaleCatalog` |
| `13k3-steward-inbox-rows.js` | `13aa-steward-delivery.js` | backward | `stewardProducedFiles` |
| `13k3-steward-inbox-rows.js` | `13i-steward-inbox.js` | backward | `stewardAppendInboxRows`, `stewardHoldRefusal`, `stewardLoadState`, `stewardRuntime` |
| `13k3-steward-inbox-rows.js` | `13j-steward-tool-base.js` | backward | `stewardLastAssistantText`, `stewardQuickClosed`, `stewardRawKind`, `stewardReadSessionHead`, `stewardTurnAssistantText` |
| `13k3-steward-inbox-rows.js` | `13k-steward-threads.js` | backward | `stewardExemptPendingSummary`, `stewardPendingExecutionSummary` |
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
| `13l-steward-ops.js` | `05-claude-engine.js` | backward | `KEY_MASK_PREFIX`, `maskProviders`, `maskedSecretConflictMessage`, `maskedSecretConflicts`, `resolveProvider`, `unmaskSecrets` |
| `13l-steward-ops.js` | `06-provider-engine.js` | backward | `collectAudit`, `draftPlaybookFromSession`, `listPlaybooksWithAvailability`, `peekCapabilities`, `playbookReuseSources`, `secondFolderOf`, `toolRequirementsMet` |
| `13l-steward-ops.js` | `06d-memory-domain.js` | backward | `cleanMemoryDate`, `memoryIsExpired`, `memoryProposalLooksSensitive` |
| `13l-steward-ops.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `13l-steward-ops.js` | `06i-steward-core.js` | backward | `STEWARD_CATALOG_DESC_CHARS`, `STEWARD_CATALOG_ROWS`, `STEWARD_CONFIG_PRESS_ONLY`, `STEWARD_EXEMPT_CATEGORY_LABELS`, `STEWARD_EXEMPT_TAINT_CATEGORIES`, `STEWARD_EYES_CHARS`, `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_NOTIFY_KINDS`, `STEWARD_NOTIFY_TEXT_CHARS`, `STEWARD_PERSONS_OWN_SAY`, `STEWARD_SESSION_ID`, `StewardHooks`, `isStewardToolName`, `stewardAutoAskIndirect`, `stewardAutoAskScanIncomplete`, `stewardAutoAskSensitiveKind`, `stewardChatCapableProvider`, `stewardChatModelAllowed`, `stewardConfigFreely`, `stewardConfigHelpFor`, `stewardConfigTierFor`, `stewardConfigTierNow`, `stewardExemptDelegationVerdict`, `stewardExemptHits`, `stewardExemptReason`, `stewardExemptRiskNote`, `stewardExemptScanInput`, `stewardFallbackProposal`, `stewardForeignProjection`, `stewardFullyAuto`, `stewardMayAct`, `stewardMemoryTerms`, `stewardPaidSubmissionReason`, `stewardPermissionLabel`, `stewardPermissionRank`, `stewardPersonsOwn`, `stewardRightsLevel`, `stewardSamePath`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardSettingScope`, `stewardStateLabel`, `stewardStoppedRefusal`, `stewardStoppedTarget`, `stewardSwitches`, `stewardTermJaccard`, `stewardThreadArtifactFiles`, `stewardWatchedThread`, `stewardWorkspaceRootFor`, `threadOriginOf` |
| `13l-steward-ops.js` | `07-autonomy.js` | backward | `activeAgentRuns`, `bridgedToolDisabledByPolicy`, `buildOpenAiTools`, `buildToolCatalog`, `httpRequestInternalTargetReason`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolTier`, `readAgentRunSnapshot`, `searchToolCatalog`, `webPayloadReason` |
| `13l-steward-ops.js` | `08-agent-runs.js` | backward | `agentRunPermissionMode`, `classifyRunResumeTier`, `listAgentRuns` |
| `13l-steward-ops.js` | `11-native-tools.js` | backward | `privacySourceMark`, `privacySourceViews`, `webFetch`, `webSearch` |
| `13l-steward-ops.js` | `12-tool-dispatch.js` | backward | `TOOL_HANDLERS`, `buildWorkbenchSelfStatus`, `computeHealth`, `effectiveSkillSelection`, `loadSkillRegistry`, `toolBudgetFor` |
| `13l-steward-ops.js` | `13-http-router.js` | backward | `setSessionSkillsCore` |
| `13l-steward-ops.js` | `13aa-steward-delivery.js` | backward | `stewardProducedFiles` |
| `13l-steward-ops.js` | `13d-core-domain-routes.js` | backward | `agentRunActionCommand`, `buildMissionAggregateRows`, `decideIntervention`, `missionRunDigest`, `normalizeContractQuestionDecision` |
| `13l-steward-ops.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13l-steward-ops.js` | `13f-native-tool-schemas.js` | backward | `MCP_TOOLS` |
| `13l-steward-ops.js` | `13i-steward-inbox.js` | backward | `stewardInboxPendingState`, `stewardInboxRead`, `stewardInboxState`, `stewardScheduledPermissionTurn`, `stewardThreadHandedOver` |
| `13l-steward-ops.js` | `13j-steward-tool-base.js` | backward | `STEWARD_AUDIT_LIMIT_DEFAULT`, `STEWARD_AUDIT_LIMIT_MAX`, `STEWARD_MEMORY_MERGED_FROM_MAX`, `STEWARD_MISSIONS_LIMIT_DEFAULT`, `STEWARD_MISSIONS_LIMIT_MAX`, `STEWARD_PLAYBOOK_DRAFTS_PER_TURN`, `STEWARD_RUNS_MAX`, `stewardAnswerAsOwn`, `stewardAppendDecision`, `stewardBasisOf`, `stewardCarryTaint`, `stewardClampInt`, `stewardEngineOf`, `stewardExemptDelegatedLog`, `stewardExemptDelegationRecord`, `stewardExemptDelegationsInWindow`, `stewardExemptLiveTurn`, `stewardFail`, `stewardFillQuestionIds`, `stewardFreelyStops`, `stewardLiveTurnPermissionMode`, `stewardMarkTurnTainted`, `stewardMemoryScopeMatches`, `stewardMemoryScopeOf`, `stewardMutateMemory`, `stewardNormalizeMemoryScope`, `stewardNotifiesInWindow`, `stewardNotifyRecord`, `stewardOffersUndo`, `stewardOwnUsage`, `stewardRawKind`, `stewardReadBucket`, `stewardReadMemoryStore`, `stewardReadSessionHead`, `stewardSeatedByUser`, `stewardSpeaksEnglish`, `stewardTaintKeyOf`, `stewardTaintThread`, `stewardTaintUndeliverable`, `stewardThreadPermissionMode`, `stewardToolCallLine`, `stewardToolCallVerdict`, `stewardTurnHeardOutside`, `stewardTurnKeyOf`, `stewardTurnQuotaRefund`, `stewardTurnQuotaTake`, `stewardTurnTaintedBy`, `stewardUserViewingAsk` |
| `13l-steward-ops.js` | `13k-steward-threads.js` | backward | `stewardAnswerGate`, `stewardExemptPendingSummary`, `stewardKnownWorkspaces`, `stewardMissionExists`, `stewardNotHandedOver`, `stewardPendingExecutionSummary`, `stewardResolveThreadCwd`, `stewardSkillWorkspace`, `stewardThreadStandsStill`, `stewardUserDirected`, `stewardViewedAskFail`, `stewardWorkspaceNameOf` |
| `13l1-steward-resource-scope.js` | `04-permission-runtime.js` | backward | `buildMcpConnectorInventory`, `cachedMcpToolNames`, `resolveExternalMcpServers` |
| `13l1-steward-resource-scope.js` | `06h-retrieval-index.js` | backward | `retrievalTerms` |
| `13l1-steward-resource-scope.js` | `06i-steward-core.js` | backward | `StewardHooks` |
| `13l1-steward-resource-scope.js` | `12-tool-dispatch.js` | backward | `loadSkillRegistry` |
| `13l1-steward-resource-scope.js` | `13j-steward-tool-base.js` | backward | `stewardFail` |
| `13l1-steward-resource-scope.js` | `13k-steward-threads.js` | backward | `stewardSkillWorkspace` |
| `13l1-steward-resource-scope.js` | `13l-steward-ops.js` | backward | `stewardRankResources` |
| `13m-steward-runner-base.js` | `00-boot.js` | backward | `SESSION_SCHEMA`, `fsp`, `makeId`, `nowIso`, `path`, `paths` |
| `13m-steward-runner-base.js` | `01-config.js` | backward | `DurableJsonStore`, `STORAGE_READ_TRANSIENT`, `keepDamagedCopy` |
| `13m-steward-runner-base.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES`, `normalizeAgentCliType` |
| `13m-steward-runner-base.js` | `02-session-store.js` | backward | `loadSession`, `refuseHeldSession`, `saveSession`, `sessionBodyPaths` |
| `13m-steward-runner-base.js` | `02e-session-engine-route.js` | backward | `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig` |
| `13m-steward-runner-base.js` | `04-permission-runtime.js` | backward | `logEvent`, `stopSession`, `turnSettlers` |
| `13m-steward-runner-base.js` | `06-provider-engine.js` | backward | `ERROR_CLASSES` |
| `13m-steward-runner-base.js` | `06i-steward-core.js` | backward | `STEWARD_PERMISSION_MODE`, `STEWARD_SESSION_ID`, `STEWARD_SESSION_TITLE`, `StewardHooks`, `stewardChatModelAllowed`, `stewardSanitizeText` |
| `13m-steward-runner-base.js` | `13i-steward-inbox.js` | backward | `stewardDir`, `stewardReadInboxRows`, `stewardRuntime` |
| `13m-steward-runner-base.js` | `13i1-steward-visits.js` | backward | `stewardSaveSeen`, `stewardSeen`, `stewardStandsStill`, `stewardWorksAgain` |
| `13n-steward-arbiter.js` | `00-boot.js` | backward | `OVERLAY_ID`, `RUYI_EVENTS`, `crypto`, `fs`, `path` |
| `13n-steward-arbiter.js` | `01-config.js` | backward | `readConfig`, `safeSessionId` |
| `13n-steward-arbiter.js` | `02-session-store.js` | backward | `folderSilent`, `isNetworkPlace`, `readInterventions`, `recordMissionBudgetTrippedChange`, `workspaceBaselinePathKey` |
| `13n-steward-arbiter.js` | `04-permission-runtime.js` | backward | `PermissionWaitHooks`, `activeChildren`, `assertSessionExecutionOwner`, `logEvent`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `turnSettlers` |
| `13n-steward-arbiter.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `stewardSanitizeText`, `waitReasonFor` |
| `13n-steward-arbiter.js` | `13m-steward-runner-base.js` | backward | `STEWARD_TURN_DAY_MS`, `STEWARD_TURN_WINDOW_MS` |
| `13o-steward-runner-prompt.js` | `00-boot.js` | backward | `fsp`, `path`, `safeJsonParse` |
| `13o-steward-runner-prompt.js` | `01-config.js` | backward | `safeSessionId` |
| `13o-steward-runner-prompt.js` | `02-session-store.js` | backward | `SESSION_AUTO_SUMMARY_CHARS`, `SESSION_AUTO_TITLE_CHARS`, `listSessions`, `readMissionContainer`, `sessionDisplayTitle`, `sessionMeta`, `sessionMetaIsSteward`, `sessionMissionId`, `sessionTextPrefix` |
| `13o-steward-runner-prompt.js` | `02d-session-overrides.js` | backward | `applySessionPermissionModeOverride` |
| `13o-steward-runner-prompt.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13o-steward-runner-prompt.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `redact`, `sessionExecutionSnapshot` |
| `13o-steward-runner-prompt.js` | `06-provider-engine.js` | backward | `buildModelIdentityPrompt` |
| `13o-steward-runner-prompt.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `13o-steward-runner-prompt.js` | `06d-memory-domain.js` | backward | `memoryIsExpired` |
| `13o-steward-runner-prompt.js` | `06i-steward-core.js` | backward | `STEWARD_DIGEST_LIMITS`, `STEWARD_KNOWN_WORKSPACE_LIMITS`, `STEWARD_MEMORY_KINDS`, `STEWARD_MEMORY_LIMITS`, `STEWARD_SESSION_ID`, `STEWARD_WORKSPACE_TABLE_MAX`, `StewardHooks`, `buildStewardDigestLine`, `isStewardToolName`, `stewardActConfirmSpec`, `stewardForeignProjection`, `stewardPermissionLabel`, `stewardRightsLevel`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardSwitches`, `stewardThreadAwaitingReview`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardTrimSayAtSentence`, `stewardWatchedThread`, `waitReasonFor` |
| `13o-steward-runner-prompt.js` | `06j-scheduler-core.js` | backward | `normalizeSchedulerTask` |
| `13o-steward-runner-prompt.js` | `07-autonomy.js` | backward | `nativeToolSchema` |
| `13o-steward-runner-prompt.js` | `08-agent-runs.js` | backward | `parseStructuredAgentOutput`, `stewardThreadLastRunIncomplete` |
| `13o-steward-runner-prompt.js` | `12-tool-dispatch.js` | backward | `jsonSchemaObjectProblems` |
| `13o-steward-runner-prompt.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex`, `overlayMissionCard` |
| `13o-steward-runner-prompt.js` | `13i-steward-inbox.js` | backward | `stewardRuntime` |
| `13o-steward-runner-prompt.js` | `13j-steward-tool-base.js` | backward | `stewardCanonWorkspacePath`, `stewardFoldWorkspacePath`, `stewardMemoryScopeLabel`, `stewardQuickThread`, `stewardRawKind`, `stewardReadSessionHead`, `stewardSeatedByUser`, `stewardThreadPermissionMode` |
| `13o-steward-runner-prompt.js` | `13k-steward-threads.js` | backward | `stewardKnownWorkspaces`, `stewardThreadDisplayTitle` |
| `13o-steward-runner-prompt.js` | `13l-steward-ops.js` | backward | `stewardVisibleFallbacks` |
| `13o-steward-runner-prompt.js` | `13m-steward-runner-base.js` | backward | `STEWARD_ACTION_HOOKS`, `STEWARD_ACTS_MAX`, `STEWARD_ACT_CONFIRM_LABEL_MAX`, `STEWARD_ACT_CONFIRM_VALUE_CHARS`, `STEWARD_ACT_LABEL_MAX`, `STEWARD_DECIDE_LABELS`, `STEWARD_INBOX_EVENTS_PER_TURN`, `STEWARD_MEMORY_BLOCK_CHARS`, `STEWARD_MEMORY_VETOED_BLOCK_CHARS`, `STEWARD_MEMORY_VETOED_MAX`, `STEWARD_RUN_ACTION_LABELS`, `STEWARD_SAY_CEILING`, `STEWARD_TOOL_LABELS`, `STEWARD_WHY_MAX`, `stewardRunnerRuntime` |
| `13o-steward-runner-prompt.js` | `13n-steward-arbiter.js` | backward | `stewardArbiterWait` |
| `13o1-steward-agreements.js` | `00-boot.js` | backward | `apiFailure`, `fsp`, `json`, `localTurnTimeParts`, `makeId`, `nowIso`, `path`, `runKeyedChain` |
| `13o1-steward-agreements.js` | `01-config.js` | backward | `DurableJsonStore`, `STORAGE_READ_TRANSIENT`, `keepDamagedCopy`, `readConfig`, `readJsonBody`, `safeSessionId`, `send`, `sessionPath`, `storageFailure`, `tokenOk` |
| `13o1-steward-agreements.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `listSessions`, `loadSession`, `mutateSession`, `sessionDisplayTitle`, `sessionMissionId`, `sessionTextPrefix` |
| `13o1-steward-agreements.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent` |
| `13o1-steward-agreements.js` | `06d-memory-domain.js` | backward | `memoryProposalLooksSensitive` |
| `13o1-steward-agreements.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardMemoryTerms`, `stewardSanitizeText` |
| `13o1-steward-agreements.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks` |
| `13o1-steward-agreements.js` | `10-context-governance.js` | backward | `compactionSaidByPerson` |
| `13o1-steward-agreements.js` | `11-native-tools.js` | backward | `escapeRegexLiteral` |
| `13o1-steward-agreements.js` | `13g-steward.js` | backward | `stewardToolHandler` |
| `13o1-steward-agreements.js` | `13i-steward-inbox.js` | backward | `stewardDir`, `stewardRuntime` |
| `13o1-steward-agreements.js` | `13j-steward-tool-base.js` | backward | `STEWARD_COMMON_TERMS`, `STEWARD_NEGATED_RE`, `stewardAppendDecision`, `stewardFail`, `stewardFoldMessage`, `stewardNamedTerms`, `stewardRawKind`, `stewardReadSessionHead`, `stewardSpeaksEnglish`, `stewardTurnTaintedBy` |
| `13o1-steward-agreements.js` | `13k-steward-threads.js` | backward | `stewardThreadDisplayTitle`, `stewardUserDirected` |
| `13o1-steward-agreements.js` | `13l-steward-ops.js` | backward | `stewardFoldWs` |
| `13o1-steward-agreements.js` | `13m-steward-runner-base.js` | backward | `STEWARD_TOOL_LABELS` |
| `13o1-steward-agreements.js` | `13o-steward-runner-prompt.js` | backward | `stewardActLabel`, `stewardThreadDigestRows` |
| `13o1-steward-agreements.js` | `13p-steward-runner-actions.js` | backward | `stewardDisplayTitleOf`, `stewardRecoveryEvent` |
| `13o1-steward-agreements.js` | `13p1-steward-checks.js` | backward | `stewardSpokenRow` |
| `13o1-steward-agreements.js` | `13q-steward-runner-turn.js` | backward | `stewardOnInboxBatch` |
| `13p-steward-runner-actions.js` | `00-boot.js` | backward | `EventStreamHooks`, `crypto`, `nowIso` |
| `13p-steward-runner-actions.js` | `00e-thread-memory.js` | backward | `ThreadMemoryHooks` |
| `13p-steward-runner-actions.js` | `01-config.js` | backward | `configValueEquals`, `safeSessionId` |
| `13p-steward-runner-actions.js` | `02-session-store.js` | backward | `SESSION_AUTO_TITLE_CHARS`, `SESSION_LOAD_OMIT_PROVIDER`, `detectDanglingTurn`, `loadSession`, `mutateSession`, `readInterventions`, `sessionDisplayTitle`, `sessionTextPrefix`, `sessionTodosSignature` |
| `13p-steward-runner-actions.js` | `02d-session-overrides.js` | backward | `stewardWatchOf` |
| `13p-steward-runner-actions.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13p-steward-runner-actions.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnOutcomePending`, `turnSettlers` |
| `13p-steward-runner-actions.js` | `06b-prompt-registry.js` | backward | `PROMPT_ZH`, `getPromptPack` |
| `13p-steward-runner-actions.js` | `06i-steward-core.js` | backward | `STEWARD_EXEMPT_CATEGORY_LABELS`, `STEWARD_EXEMPT_EXCERPT_CHARS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardActConfirmSpec`, `stewardAsksYouForThread`, `stewardForeignProjection`, `stewardHumanizeIds`, `stewardMayAct`, `stewardPermissionLabel`, `stewardRight`, `stewardRightsLevel`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardStoppedRefusal`, `stewardStoppedTarget`, `stewardSwitches`, `stewardWatchedThread` |
| `13p-steward-runner-actions.js` | `06j-scheduler-core.js` | backward | `SchedulerHooks`, `schedulerMayHaveExecuted` |
| `13p-steward-runner-actions.js` | `13g-steward.js` | backward | `stewardStillMay`, `stewardTaintGateApplies` |
| `13p-steward-runner-actions.js` | `13i-steward-inbox.js` | backward | `stewardThreadBackgroundBusy` |
| `13p-steward-runner-actions.js` | `13j-steward-tool-base.js` | backward | `stewardAppendDecision`, `stewardFail`, `stewardLastAssistantText`, `stewardPickedRoute`, `stewardQuickThread`, `stewardReadSessionHead`, `stewardThreadPermissionMode`, `stewardTurnTaintedBy` |
| `13p-steward-runner-actions.js` | `13k-steward-threads.js` | backward | `stewardPendingRecord` |
| `13p-steward-runner-actions.js` | `13l-steward-ops.js` | backward | `stewardCheckFallbackPatch`, `stewardReadRunSnapshot`, `stewardRunResumeTier` |
| `13p-steward-runner-actions.js` | `13m-steward-runner-base.js` | backward | `STEWARD_ACTION_HOOKS`, `STEWARD_ACTS_MAX`, `STEWARD_ACT_CONFIRM_LABEL_MAX`, `STEWARD_ACT_LABEL_MAX`, `STEWARD_CONTINUE_FRESH_MS`, `STEWARD_CONTINUE_PROMPT`, `STEWARD_FAILED_EN`, `STEWARD_INBOX_DELIVERABLE_CHARS`, `STEWARD_INBOX_EVENTS_PER_TURN`, `STEWARD_INBOX_EVENT_CHARS`, `STEWARD_INBOX_MESSAGE_CHARS`, `STEWARD_INTERRUPTED_PROMPT`, `STEWARD_PLAIN_STATES`, `STEWARD_PLAIN_TOOL_NAMES`, `STEWARD_SELF_SERVE_ATTEMPT_MAX`, `STEWARD_SELF_SERVE_RETRY_WINDOW_MS`, `STEWARD_TOOL_LABELS_EN`, `STEWARD_TURN_DAY_MS`, `STEWARD_TURN_WINDOW_MS`, `stewardFailureExplain`, `stewardRunnerRuntime` |
| `13p-steward-runner-actions.js` | `13o-steward-runner-prompt.js` | backward | `stewardActAsk`, `stewardActLabel`, `stewardNormalizeAct`, `stewardThreadDigestRows` |
| `13p1-steward-checks.js` | `00-boot.js` | backward | `bookAuxUsage` |
| `13p1-steward-checks.js` | `01-config.js` | backward | `readConfig` |
| `13p1-steward-checks.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `13p1-steward-checks.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `listSessions`, `loadSession`, `sessionDisplayTitle`, `sessionTextPrefix` |
| `13p1-steward-checks.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13p1-steward-checks.js` | `04-permission-runtime.js` | backward | `logEvent`, `pendingPermissions`, `pendingPlans`, `pendingQuestions`, `redact` |
| `13p1-steward-checks.js` | `06-provider-engine.js` | backward | `providerRawCompletion` |
| `13p1-steward-checks.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardConfigHelpFor`, `stewardExemptHits`, `stewardPersonsOwn`, `stewardSanitizeText` |
| `13p1-steward-checks.js` | `08-agent-runs.js` | backward | `parseStructuredAgentOutput` |
| `13p1-steward-checks.js` | `13j-steward-tool-base.js` | backward | `stewardCurrentUserMessage`, `stewardSeatedByUser`, `stewardTurnTaintedBy` |
| `13p1-steward-checks.js` | `13k-steward-threads.js` | backward | `stewardUserDirected` |
| `13p1-steward-checks.js` | `13m-steward-runner-base.js` | backward | `stewardResolveRoute` |
| `13p1-steward-checks.js` | `13p-steward-runner-actions.js` | backward | `stewardDisplayTitleOf` |
| `13q-steward-runner-turn.js` | `00-boot.js` | backward | `DesktopHandsHooks`, `OVERLAY_ID`, `RUYI_EVENTS`, `WorkDataMaintenanceHooks`, `crypto`, `fsp`, `localTurnTimeParts`, `makeId`, `nowIso`, `path`, `runKeyedChain` |
| `13q-steward-runner-turn.js` | `01-config.js` | backward | `atomicWriteJson`, `configCanonicalJson`, `configValueEquals`, `isStorageFailure`, `readConfig`, `safeSessionId`, `sessionPath`, `storageFailure` |
| `13q-steward-runner-turn.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13q-steward-runner-turn.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `loadSession`, `mutateSession`, `readSessionNotes`, `sessionAutoSummary`, `sessionTextPrefix`, `turnEffectsApplied`, `waitMissionTurnSettled`, `writeSessionNotes` |
| `13q-steward-runner-turn.js` | `02d-session-overrides.js` | backward | `stewardWatchOf` |
| `13q-steward-runner-turn.js` | `02e-session-engine-route.js` | backward | `normalizeSessionEngineRoute`, `sessionModelState` |
| `13q-steward-runner-turn.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13q-steward-runner-turn.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `normalizeQuestionAnswer`, `pendingPermissions`, `pendingQuestions`, `promptDeadlineIsReal`, `questionNeedsCard`, `stopSession`, `turnSettlers` |
| `13q-steward-runner-turn.js` | `04ic-effort-levels.js` | backward | `EffortLevels` |
| `13q-steward-runner-turn.js` | `06b-prompt-registry.js` | backward | `getPromptPack` |
| `13q-steward-runner-turn.js` | `06i-steward-core.js` | backward | `STEWARD_DIGEST_LIMITS`, `STEWARD_SESSION_ID`, `StewardHooks`, `stewardChatModelAllowed`, `stewardOpenAiFallback`, `stewardPendingOneLine`, `stewardRight`, `stewardRightsLevel`, `stewardSanitizeText`, `stewardThreadEngineRoute`, `stewardTrimSayAtSentence`, `waitReasonFor` |
| `13q-steward-runner-turn.js` | `07-autonomy.js` | backward | `nativeToolTier` |
| `13q-steward-runner-turn.js` | `10-context-governance.js` | backward | `runSessionTurn` |
| `13q-steward-runner-turn.js` | `13b-api-domain-routes.js` | backward | `steerSessionCore` |
| `13q-steward-runner-turn.js` | `13d-core-domain-routes.js` | backward | `decideIntervention` |
| `13q-steward-runner-turn.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex` |
| `13q-steward-runner-turn.js` | `13g-steward.js` | backward | `STEWARD_DECISION_TOOLS` |
| `13q-steward-runner-turn.js` | `13i-steward-inbox.js` | backward | `stewardDir`, `stewardHoldRefusal`, `stewardInboxPendingState`, `stewardPendingKeyOf`, `stewardPendingStillOpen`, `stewardPresenceRows`, `stewardRuntime`, `stewardViewingSessionIds` |
| `13q-steward-runner-turn.js` | `13i1-steward-visits.js` | backward | `stewardNextVisit`, `stewardOpenSeen`, `stewardPersonHere`, `stewardSaveSeen`, `stewardSeen`, `stewardSeenReady`, `stewardStandsStill`, `stewardVisitWouldBegin`, `stewardWorksAgain` |
| `13q-steward-runner-turn.js` | `13j-steward-tool-base.js` | backward | `_stewardReadBudget`, `stewardFail`, `stewardReadSessionHead`, `stewardThreadsOutside`, `stewardTurnHeardNow`, `stewardTurnTaintedBy` |
| `13q-steward-runner-turn.js` | `13k-steward-threads.js` | backward | `stewardErrorDetail`, `stewardLaunchingTurns`, `stewardMediatesPermissions`, `stewardPendingRecord` |
| `13q-steward-runner-turn.js` | `13l-steward-ops.js` | backward | `stewardDecideAttempted` |
| `13q-steward-runner-turn.js` | `13m-steward-runner-base.js` | backward | `STEWARD_ACTION_HOOKS`, `STEWARD_BLOCKING_DEBOUNCE_MS`, `STEWARD_DEBOUNCE_MS`, `STEWARD_INBOX_EVENTS_PER_TURN`, `STEWARD_PENDING_LIST_MAX`, `STEWARD_QUICK_DEBOUNCE_MS`, `STEWARD_REPLAY_MAX`, `STEWARD_SAY_CEILING`, `STEWARD_TOOL_LABELS`, `STEWARD_USER_QUEUE_WAIT_MS`, `STEWARD_VIEW_HELD_MAX`, `STEWARD_VIEW_RECHECK_MS`, `STEWARD_VISITS_DIR`, `STEWARD_VISITS_KEEP`, `STEWARD_VISIT_SCHEMA`, `ensureStewardSession`, `stewardAbortInflight`, `stewardHandled`, `stewardNoteHandled`, `stewardOpenHandled`, `stewardReplayRank`, `stewardRunnerRuntime`, `stewardSeqOf`, `stewardUnhandledRows`, `stewardWaitingSeqs` |
| `13q-steward-runner-turn.js` | `13n-steward-arbiter.js` | backward | `stewardArbiterWait` |
| `13q-steward-runner-turn.js` | `13o-steward-runner-prompt.js` | backward | `stewardActLabel`, `stewardParseReply`, `stewardThreadDigestRows`, `stewardUnsaid` |
| `13q-steward-runner-turn.js` | `13p-steward-runner-actions.js` | backward | `stewardAlignActs`, `stewardCircuitCheck`, `stewardDisplayTitleOf`, `stewardDowngradeActions`, `stewardExecuteActions`, `stewardFailedActionNote`, `stewardHumanizeSay`, `stewardInboxMessage`, `stewardIsRound`, `stewardLastAssistantContent`, `stewardLastAssistantFinalSegment`, `stewardNameThreads`, `stewardPlainStates`, `stewardPlainToolNames`, `stewardRecoveryEvents`, `stewardReplaceDeadDecideActs`, `stewardRowsActed`, `stewardSayWithoutButtons`, `stewardSelfServeInbox`, `stewardStampReply`, `stewardToldRows`, `stewardTriggerStamp` |
| `13r-event-stream.js` | `00-boot.js` | backward | `EventStreamHooks`, `OVERLAY_ID`, `RUYI_EVENTS`, `URL`, `apiFailure`, `nowIso` |
| `13r-event-stream.js` | `01-config.js` | backward | `lastGoodConfig`, `safeSessionId`, `send` |
| `13r-event-stream.js` | `02-session-store.js` | backward | `readMissionSessionHead`, `sessionDisplayTitle`, `sessionMissionId`, `sessionTextPrefix` |
| `13r-event-stream.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `13r-event-stream.js` | `04-permission-runtime.js` | backward | `activeChildren`, `sessionExecutionSnapshot`, `subscribeActiveChildEvents` |
| `13r-event-stream.js` | `05-claude-engine.js` | backward | `pageEfforts` |
| `13r-event-stream.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `stewardThreadAwaitingReview`, `stewardThreadStateFromHead`, `stewardWatchedThread`, `threadOriginOf` |
| `13r-event-stream.js` | `08-agent-runs.js` | backward | `stewardThreadLastRunIncomplete` |
| `13r-event-stream.js` | `13d-core-domain-routes.js` | backward | `missionPendingCounts` |
| `13r-event-stream.js` | `13m-steward-runner-base.js` | backward | `stewardRunnerRuntime` |
| `13s-scheduler.js` | `00-boot.js` | backward | `ActivityHooks`, `RUYI_EVENTS`, `URL`, `WorkDataMaintenanceHooks`, `apiFailure`, `fs`, `fsp`, `json`, `makeId`, `nowIso`, `os`, `path`, `paths`, `safeDecodeURIComponent`, `safeJsonParse`, `text` |
| `13s-scheduler.js` | `01-config.js` | backward | `STORAGE_READ_TRANSIENT`, `atomicWriteJson`, `keepDamagedCopy`, `readConfig`, `readForUpdate`, `readJsonBody`, `readPlainTail`, `send`, `sessionPath` |
| `13s-scheduler.js` | `01e-permission-modes.js` | backward | `PERMISSION_MODES`, `resolvePermissionMode` |
| `13s-scheduler.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13s-scheduler.js` | `01s-work-data-journals.js` | backward | `WorkDataJournals` |
| `13s-scheduler.js` | `02-session-store.js` | backward | `SESSION_LOAD_OMIT_PROVIDER`, `loadSession`, `mutateSession`, `openThread`, `repairMissionChangeTornTail`, `sessionSchedulerTurnReceipt`, `updateSessionMeta` |
| `13s-scheduler.js` | `02d-session-overrides.js` | backward | `liveSessionPermissionMode` |
| `13s-scheduler.js` | `02e-session-engine-route.js` | backward | `isModelRefusal` |
| `13s-scheduler.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `stopSession`, `turnSettlers` |
| `13s-scheduler.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardAssemblePlaybookPrompt`, `stewardComposeRelay`, `stewardPermissionRank`, `stewardTaintJoined`, `turnResultStopped` |
| `13s-scheduler.js` | `06j-scheduler-core.js` | backward | `SCHEDULER_CARRIED_ON`, `SCHEDULER_LIMITS`, `SCHEDULER_MAY_HAVE_EXECUTED`, `SCHEDULER_NOT_STARTED`, `SCHEDULER_OUTCOMES`, `SCHEDULER_PHASES`, `SCHEDULER_WITHDRAWN`, `SchedulerHooks`, `describeSchedule`, `missedOccurrence`, `nextFireAt`, `normalizeSchedulerTask`, `occurrenceKey`, `schedulerFail`, `schedulerLocalMs`, `schedulerRunsOfDay`, `schedulerZoneParts` |
| `13s-scheduler.js` | `07-autonomy.js` | backward | `schedulerAskWaitSessions` |
| `13s-scheduler.js` | `10-context-governance.js` | backward | `runSessionTurn` |
| `13t-steward-schedule.js` | `00-boot.js` | backward | `DesktopLifetimeHooks`, `WorkDataMaintenanceHooks`, `fsp`, `localTurnTimeParts`, `makeId`, `nowIso` |
| `13t-steward-schedule.js` | `01-config.js` | backward | `STORAGE_READ_TRANSIENT`, `readConfig`, `safeSessionId` |
| `13t-steward-schedule.js` | `02-session-store.js` | backward | `asResultObject`, `sessionTextPrefix` |
| `13t-steward-schedule.js` | `04-permission-runtime.js` | backward | `activeChildren`, `logEvent`, `turnSettlers` |
| `13t-steward-schedule.js` | `06i-steward-core.js` | backward | `STEWARD_SESSION_ID`, `StewardHooks`, `stewardSanitizeBlock`, `stewardSanitizeText`, `stewardStoppedTarget`, `stewardSwitches`, `stewardThreadTurnQueued`, `stewardWatchedThread` |
| `13t-steward-schedule.js` | `06j-scheduler-core.js` | backward | `SCHEDULER_CARRIED_ON`, `SCHEDULER_DEFAULT_POLICY`, `SCHEDULER_LIMITS`, `SCHEDULER_MAY_HAVE_EXECUTED`, `SCHEDULER_NOT_STARTED`, `SCHEDULER_WITHDRAWN`, `SchedulerHooks`, `describeSchedule`, `missedOccurrence`, `nextFireAt`, `normalizeSchedulerTask`, `occurrenceKey`, `schedulerMayHaveExecuted`, `schedulerRunsOfDay` |
| `13t-steward-schedule.js` | `13g-steward.js` | backward | `stewardToolHandler` |
| `13t-steward-schedule.js` | `13i-steward-inbox.js` | backward | `stewardAppendInboxRows`, `stewardClipSummary`, `stewardInboxRowDedupeKeys`, `stewardIsoAt`, `stewardLoadState`, `stewardRuntime` |
| `13t-steward-schedule.js` | `13j-steward-tool-base.js` | backward | `stewardAppendDecision`, `stewardCanonWorkspacePath`, `stewardCarryTaint`, `stewardFail`, `stewardRawKind`, `stewardReadSessionHead`, `stewardThreadPermissionMode` |
| `13t-steward-schedule.js` | `13k-steward-threads.js` | backward | `stewardDeriveThreadCwd`, `stewardNotHandedOver`, `stewardThreadResources`, `stewardTriggerOf`, `stewardUnattendedByModel`, `stewardValidateCwd` |
| `13t-steward-schedule.js` | `13m-steward-runner-base.js` | backward | `stewardRunnerRuntime` |
| `13t-steward-schedule.js` | `13p-steward-runner-actions.js` | backward | `stewardCircuitCheck`, `stewardDisplayTitleOf`, `stewardIsRound`, `stewardRowsActed` |
| `13t-steward-schedule.js` | `13q-steward-runner-turn.js` | backward | `runStewardTurn`, `stewardEnsureOpenAiRoute`, `stewardInboxRetryDelay`, `stewardOnInboxBatch`, `stewardOnlyLooks`, `stewardRefusal`, `stewardUserWaiters`, `stewardWroteNothing` |
| `13t-steward-schedule.js` | `13s-scheduler.js` | backward | `SCHEDULER_ONTIME_SLACK_MS`, `schedulerClockNow`, `schedulerEmitChanged`, `schedulerEnabled`, `schedulerEnsureTimer`, `schedulerLoad`, `schedulerNotify`, `schedulerOnceSpent`, `schedulerReadFireRows`, `schedulerResumedAt`, `schedulerRunNow`, `schedulerRuntime`, `schedulerSaveTasks`, `schedulerStorageFailure`, `schedulerTaskAdmission`, `schedulerTaskBusy`, `schedulerTurnOutcome`, `schedulerTurnTimeoutMs` |
| `13u-migration-center.js` | `00-boot.js` | backward | `ActivityHooks`, `DataBackupHooks`, `MigrationHooks`, `SKILL_ID_RE`, `VERSION`, `WorkDataMaintenanceHooks`, `agentCliHomes`, `crypto`, `dataRoot`, `externalRoot`, `findRuyiPackageRootFor`, `fs`, `fsp`, `installRegistryPath`, `nowIso`, `os`, `path`, `paths`, `readInstallRegistry`, `ruyiPackageInfo`, `safeJsonParse`, `samePathKey`, `tildePath` |
| `13u-migration-center.js` | `01-config.js` | backward | `agentMcpImportSources`, `atomicWriteJson`, `classifyAgentMcpCandidate`, `connectorsToClis`, `generateMcpConfig`, `isStorageFailure`, `kimiMcpManagedIds`, `mutateConfig`, `readConfig` |
| `13u-migration-center.js` | `01p-work-data-store.js` | backward | `WorkDataStore` |
| `13u-migration-center.js` | `02-session-store.js` | backward | `listSessions`, `sealedFilesIn` |
| `13u-migration-center.js` | `03-bridge-guard.js` | backward | `PROGRAM_FOLDERS`, `PrivacyRecipientHooks` |
| `13u-migration-center.js` | `04-desktop-shell.js` | backward | `DesktopShell` |
| `13u-migration-center.js` | `04-permission-runtime.js` | backward | `_parseTomlMcpServers`, `_tomlKeyPath`, `componentWorkRoot`, `logEvent`, `parseMcpConfigFile`, `safeUrlForDisplay`, `toolboxComponentsDir` |
| `13u-migration-center.js` | `05-claude-engine.js` | backward | `sanitizeExternalMcpServer` |
| `13u-migration-center.js` | `06d-memory-domain.js` | backward | `syncAgentInstructionImports` |
| `13u-migration-center.js` | `12-tool-dispatch.js` | backward | `SKILL_IMPORT_RECORD`, `claudePluginSkillDirs`, `readSkillDir`, `readSkillImportRecord`, `writeSkillImportRecord` |
| `14-main.js` | `00-boot.js` | backward | `CONFIG_SCHEMA`, `DataBackupHooks`, `DesktopLifetimeHooks`, `EventStreamHooks`, `RUYI_EVENTS`, `ThreadWorkspace`, `VERSION`, `WorkDataMaintenanceHooks`, `WorkDataRootHooks`, `apiSessionIdInvalid`, `apiSessionNotFound`, `appendUsageLedger`, `buildUsageSummary`, `confirmDataRoot`, `cp`, `createNdjsonLineFeeder`, `crypto`, `dataRoot`, `flushUsageLedgerSync`, `forEachUsageRow`, `fs`, `fsp`, `hashArgs`, `neutralizeFenceTag`, `path`, `readUsageRows`, `runKeyedChain`, `safeJsonParse`, `samePathKey`, `usageLedgerCacheStats` |
| `14-main.js` | `00c-program-start.js` | backward | `programToStart`, `spawnDetachedChecked` |
| `14-main.js` | `01-config.js` | backward | `CONFIG_MIGRATIONS`, `DurableJsonStore`, `autoImportClaudeCodeMcp`, `buildClaudeCliEnv`, `configMutateChain`, `configWriteChain`, `decodeClaudeCliText`, `defaultConfig`, `desktopMcpFromInstalledRoot`, `desktopPythonCandidates`, `detectDesktopMcp`, `detectDesktopMcpAsync`, `ensureDesktopMcpWarm`, `generateMcpConfig`, `generateSessionMcpConfig`, `isLoopbackBindHost`, `lastGoodConfig`, `listenerUrl`, `mutateConfig`, `normalizeConfig`, `pickPython`, `pickPythonAsync`, `prepareAgentCliSpawn`, `readConfig`, `readFileTail`, `resolveClaudeLauncher`, `sweepStaleScriptFiles` |
| `14-main.js` | `01b-route-auth.js` | backward | `ROUTE_AUTH` |
| `14-main.js` | `01c-runtime-flags.js` | backward | `appendOnlyToolSchemasEnabled`, `budgetGuardDecision`, `budgetGuardEnabled`, `budgetGuardTurnTokens`, `budgetGuardWarnRatio`, `estimateBucketsEnabled`, `evaporateBudgetBoundaryEnabled`, `execResultCacheEnabled`, `execResultCacheMaxEntries`, `historyReadDedupEnabled`, `reseedReattachFilesEnabled`, `reseedTailUnitsEnabled`, `sessionNotesEnabled`, `sessionNotesInjectEnabled`, `sessionNotesMergeEnabled`, `summaryEntityCheckEnabled`, `summaryFactTableCap`, `summaryFactTableEnabled`, `summaryPromptI18nEnabled`, `summaryRefineEnabled`, `summarySingleShotEnabled`, `toolByteBudgetShadowBytes`, `toolTimeBudgetEnabled`, `toolTimeBudgetHardMs`, `toolTimeBudgetShadowEnabled`, `toolTimeBudgetWarnMs`, `volatileTailLayoutEnabled` |
| `14-main.js` | `01d-win-cmdline.js` | backward | `batchSafeSpawn`, `cmdLineBudgetFor`, `quoteWinArg`, `spawnCmdLineLength` |
| `14-main.js` | `01e-permission-modes.js` | backward | `BUILTIN_AGENT_ROLES`, `PERMISSION_MODES`, `PERMISSION_MODES_REQUIRING_CONFIRM`, `normalizeAgentRole`, `resolvePermissionMode` |
| `14-main.js` | `01f-agent-cli-types.js` | backward | `AGENT_CLI_TYPES`, `normalizeAgentCliType` |
| `14-main.js` | `01g-server-ownership.js` | backward | `ServerOwnership` |
| `14-main.js` | `01h-privacy-core.js` | backward | `PrivacyCore` |
| `14-main.js` | `01j-local-crypto.js` | backward | `LocalSecretCrypto` |
| `14-main.js` | `01w-provider-connection.js` | backward | `ProviderCheckHooks`, `ProviderConnection`, `ProviderConnectionCheck` |
| `14-main.js` | `02-session-store.js` | backward | `BRIDGED_WRITE_PATH_ARGS`, `MISSION_CONTAINER_MAX_FILES`, `buildTurnSummary`, `bumpMissionChangeSeq`, `captureWorkspaceTurnBaseline`, `collectBridgedWriteTargets`, `compactInterventionJournal`, `createMissionContainer`, `createSession`, `deleteSession`, `detectDanglingTurn`, `flushSessionIndex`, `flushSessionIndexSync`, `invalidateSessionIndex`, `isUntitledSessionTitle`, `journalGc`, `journalGcProbe`, `journalRecord`, `kindForPath`, `listMissionContainers`, `listSessions`, `loadSession`, `missionAttachThread`, `missionMergeInto`, `missionSplitThreads`, `mutateSession`, `normalizeSession`, `patchMissionContainer`, `readInterventions`, `readMissionContainer`, `readSessionHeadResilient`, `readSessionNotes`, `reconcileWorkspaceTurnBaseline`, `registerIntervention`, `repairMissionChangeTornTail`, `repairProviderHistoryPairing`, `repairProviderHistoryToolArgs`, `rewindSession`, `saveSession`, `sessionBodyPaths`, `sessionBodyPerfStats`, `sessionDisplayTitle`, `sessionMessagesDelta`, `sessionMeta`, `sessionNotesPath`, `sessionObjectIsStale`, `setSessionIndexRebuildScanHookForTest`, `transitionInterventionState`, `updateSessionMeta`, `writeSessionNotes` |
| `14-main.js` | `02c-turn-segments.js` | backward | `createTurnSegmentBuilder` |
| `14-main.js` | `02d-session-overrides.js` | backward | `liveSessionPermissionMode` |
| `14-main.js` | `02e-session-engine-route.js` | backward | `configForSessionEngineRoute`, `normalizeSessionEngineRoute`, `sessionEngineRouteFromConfig` |
| `14-main.js` | `02f-turn-effect-kinds.js` | backward | `IRREVERSIBLE_NATIVE_KIND`, `TURN_SUMMARY_COMMAND_TOOLS`, `TURN_SUMMARY_FILE_TOOLS`, `toolInvokeEnvelopeRepair`, `unwrapToolInvokeCall` |
| `14-main.js` | `03-bridge-guard.js` | backward | `AUTOEXEC_DENYLIST`, `auditBridgedWriteCoverage`, `bridgedOfficeScriptGate`, `bridgedReadPathGate`, `buildBrowserOpenSpawn`, `buildCodeEditorSpawn`, `buildOpenSpawn`, `buildRevealSpawn`, `classifyCodeEditorExecutable`, `cwdWarning`, `executableFromAssociationCommand`, `guardFileToolPath`, `guardWorkspacePath`, `pathWithinAnyRoot`, `pathWithinRoot`, `providerIsLocal`, `resolveWorkspace`, `workspaceChangeDisplayPath` |
| `14-main.js` | `03a-privacy-gateway.js` | backward | `PrivacyGateway` |
| `14-main.js` | `03aa-thread-workspace.js` | backward | `createThreadWorkspace` |
| `14-main.js` | `03ab-second-folder.js` | backward | `SecondFolder` |
| `14-main.js` | `04-permission-runtime.js` | backward | `MCP_COMPAT_MATRIX`, `McpHttpClient`, `McpStdioClient`, `activeChildren`, `bridgedServerUnavailableMessage`, `buildMcpConnectorInventory`, `classifyMcpError`, `clearPendingPermissions`, `collectBridgedTools`, `configureMcpFromTool`, `flushWorkbenchLogs`, `hasPendingPermissionForSession`, `invalidateMcpDropInCache`, `killAllMcpClients`, `killChildTree`, `makeAttachmentRecord`, `mcpChildExitResult`, `nativeClaudeAgentResultInfo`, `normalizeMcpToolResult`, `ownTreeKillCommand`, `parseClaudeTaskNotification`, `parseMcpConfigFile`, `permissionWaitMs`, `probeMcpConnector`, `redact`, `resolveBridge`, `resolveExternalMcpServers`, `safeMcpInventory`, `safeUrlForDisplay`, `scanMcpSources` |
| `14-main.js` | `04-visual-pipeline.js` | backward | `VisualPipeline` |
| `14-main.js` | `04h-provider-http.js` | backward | `abortableDelay`, `providerApiBase`, `providerBaseWithV1`, `providerCallIsTransient`, `providerCompletionUrl`, `providerFetch`, `providerModelPostOnce`, `providerRequestHeaders`, `providerResponsesBase`, `providerScrubSecrets`, `providerServiceUrl`, `withTransientRetry` |
| `14-main.js` | `04i-provider-wire.js` | backward | `PROVIDER_WIRE_PROTOCOLS`, `applyProviderReasoningEffort`, `buildResponsesInputItems`, `normalizeProviderApiStyle`, `providerReasoningEffort`, `providerWireProtocol`, `responsesHistoryWithCompleteToolPairs` |
| `14-main.js` | `04j-voice-learn.js` | backward | `VoiceLearn` |
| `14-main.js` | `04j-voice-lexicon.js` | backward | `VoiceLexicon` |
| `14-main.js` | `05-claude-engine.js` | backward | `AGENT_CLI_ADAPTERS`, `agentCliAdapter`, `asrFixMessages`, `asrFixSanity`, `maskSecrets`, `maskedSecretConflictMessage`, `maskedSecretConflicts`, `providerConnectionRefusal`, `providerFixCompletion`, `providerLaunchUrls`, `providersAsGiven`, `resolveAsrFixProvider`, `sanitizeExternalMcpServer`, `speechService`, `unmaskProviders`, `unmaskSecrets` |
| `14-main.js` | `06-provider-engine.js` | backward | `CAP_UNKNOWN_TTL_MS`, `ERROR_CLASSES`, `TOOL_ITERATION_BUDGETS`, `TOOL_REQUIRES`, `appendResponseLanguagePolicy`, `appendTurnPolicies`, `buildAgentTeamHint`, `buildBrowserAutomationHint`, `buildClaudeNativeAgentPolicy`, `buildEngineEnvBrief`, `buildMetricsPayload`, `buildPlaybookIndexSection`, `buildPromptTaskContext`, `buildProviderSystemPrompt`, `buildRuntimeIdentityFacts`, `buildSoftwareEngineeringPolicy`, `buildStableSystemPrompt`, `buildToolCustomizationHint`, `buildVolatileParts`, `claudeProjectDirKey`, `claudeProjectsRoot`, `collectStorageStats`, `desktopAuditEntriesFromResult`, `evalPlaybookAvailability`, `fenceSafeSlice`, `getCapabilities`, `invalidateCapabilityCache`, `matchServiceEntry`, `maybeRecordStorageTrend`, `maybeWriteThreadBrief`, `networkAnchors`, `normalizeMetricsPath`, `normalizePlaybook`, `normalizeStoragePolicy`, `parsePlaybookDraft`, `parseThreadBrief`, `peekCapabilities`, `probeAny`, `providerRawCompletion`, `readStorageTrend`, `recordEngineTranscript`, `recordRequestMetric`, `resolveEngineEnvBrief`, `resolveToolIterationBudget`, `shouldExtendToolIterationBudget`, `softwareEngineeringTaskProfile`, `storageSweep`, `toolRequirementsMet` |
| `14-main.js` | `06b-prompt-registry.js` | backward | `PROMPT_PACK_VERSION`, `getPromptPack` |
| `14-main.js` | `06c-agent-loop-hooks.js` | backward | `AgentLoopHooks` |
| `14-main.js` | `06d-memory-domain.js` | backward | `applyMemoryRelationProposal`, `buildCoreMemoryPromptSection`, `buildMemoryCheckPrompt`, `buildMemoryConflictMap`, `buildMemoryPromptSection`, `confirmMemoryRelation`, `deleteMemoryRelation`, `legacyAccMemoryMigrationComplete`, `listWorkbenchMemories`, `loadMemoryRegistry`, `memoryProposalIsDuplicate`, `memoryProposalPrefilter`, `memoryProposalSimilarity`, `migrateLegacyAccMemory`, `parseMemoryProposalDecision`, `proposeMemoryFromSession`, `proposeMemoryRelation`, `proposeMemoryRelationRevoke`, `proposeMemoryRelationTool`, `proposeMemoryRevision`, `proposeWorkbenchMemory`, `rankRelevantMemoriesDetailed`, `readWorkbenchMemory`, `resolveCoreMemoryState`, `resolveMemoryPreflight`, `saveMemory` |
| `14-main.js` | `06e-mission-domain.js` | backward | `runMissionDriver` |
| `14-main.js` | `06g-resource-leases.js` | backward | `acquireResourceLease`, `agentResourcesConflict`, `bridgedDesktopLeaseMode`, `createAgentWorkspaceChanges`, `inferToolResources`, `normalizeAgentResource`, `normalizeAgentResources`, `releaseResourceLease`, `remapAgentResources`, `resourceBlockers` |
| `14-main.js` | `06i-steward-core.js` | backward | `STEWARD_BRIEF_LIMITS`, `STEWARD_CONFIG_TIERS`, `STEWARD_DELIVERABLE_CHARS`, `STEWARD_DIGEST_LIMITS`, `STEWARD_EVENT_KINDS`, `STEWARD_EXEMPT_CATEGORY_LABELS`, `STEWARD_EXEMPT_DELEGATIONS_PER_HOUR`, `STEWARD_EXEMPT_DELEGATION_TEXT_MAX`, `STEWARD_EXEMPT_EXCERPT_CHARS`, `STEWARD_EXEMPT_NAME_CARVEOUTS`, `STEWARD_EXEMPT_TOOL_PATTERNS`, `STEWARD_MEMORY_KINDS`, `STEWARD_PERMISSION_RANK`, `STEWARD_QUICK_ANSWER_CHARS`, `STEWARD_SESSION_ID`, `STEWARD_SESSION_TITLE`, `StewardHooks`, `aggregateMissionState`, `buildStewardBrief`, `buildStewardDigestLine`, `deriveStewardThreadState`, `isStewardToolName`, `stewardActConfirmSpec`, `stewardAsksYou`, `stewardAssemblePlaybookPrompt`, `stewardClipSay`, `stewardConfigTierFor`, `stewardExemptDelegationVerdict`, `stewardExemptExcerpt`, `stewardExemptHits`, `stewardExemptReason`, `stewardExemptRiskNote`, `stewardExemptScanInput`, `stewardHumanizeIds`, `stewardMayAct`, `stewardMayTightenTo`, `stewardOpenAiFallback`, `stewardPermissionRank`, `stewardPlaybookMissingInputs`, `stewardStoppedTarget`, `stewardTaintToolCall`, `stewardTaintToolName`, `stewardTermJaccard`, `stewardThreadEngineRoute`, `stewardThreadStateFromCard`, `stewardThreadStateFromHead`, `stewardThreadStateRank`, `stewardToolPermanentlyExempt`, `stewardTrimSayAtSentence`, `stewardTurnTaint`, `threadVisible`, `waitReasonFor` |
| `14-main.js` | `06j-scheduler-core.js` | backward | `SCHEDULER_DEFAULT_POLICY`, `SCHEDULER_DOW_KEYS`, `SCHEDULER_FIRE_MODES`, `SCHEDULER_FORBIDDEN_PAYLOAD_KEYS`, `SCHEDULER_LIMITS`, `SCHEDULER_OUTCOMES`, `SCHEDULER_THREAD_TIERS`, `describeSchedule`, `missedOccurrence`, `nextFireAt`, `normalizeSchedulerTask`, `occurrenceKey`, `parseCronExpr` |
| `14-main.js` | `06y-tool-directory.js` | backward | `helperToolLoading`, `routeToolCall`, `unresolvedToolCall` |
| `14-main.js` | `06z-turn-notes.js` | backward | `dropStaleTurnNotes`, `keptTurnNotesText`, `placeTurnNotes`, `turnNote`, `turnNoteSubject` |
| `14-main.js` | `07-autonomy.js` | backward | `ACC_POLICY_TOOL_FAMILIES`, `NATIVE_TOOL_PACKS`, `NATIVE_TOOL_TIER`, `accPolicyHiddenToolNames`, `adaptiveMetaToolSchemas`, `bridgedToolTier`, `buildClaudeAgentDefinitions`, `buildOpenAiTools`, `buildToolCatalog`, `classifyClaudeSubagentFailure`, `classifyRuntimeToolFailure`, `classifyToolPacks`, `compareToolRetrievalShadow`, `createToolLoadingState`, `dropPolicyDisabledBridgedTools`, `fetchOpenAiModels`, `getAgentRoleLibrary`, `nativeToolDisabledByPolicy`, `nativeToolGate`, `nativeToolSchema`, `openAiStreamOnce`, `readClaudeProjectAgentRoles`, `requestNativePermission`, `saveProjectAgentRoles`, `schedulerAskWaitSessions`, `searchToolCatalog`, `toolArgsSkeleton`, `toolDisabledByPolicy`, `toolPackForName` |
| `14-main.js` | `08-agent-runs.js` | backward | `BUILTIN_AGENT_WORKFLOWS`, `QUALITY_GATE_OUTPUT_SCHEMA`, `agentRunDigestStats`, `aggregateAgentVote`, `aggregateCoverage`, `appendAgentRunEvent`, `autoResumeInterruptedRuns`, `buildAgentRunEnvelope`, `buildNodeEvidenceCatalog`, `cutAtSentence`, `dedupeAgentFindings`, `deleteAgentWorkflow`, `evaluateNodeToolEvidence`, `evaluateWorkflowCondition`, `flushAgentRunEvents`, `formatNodeEvidencePrompt`, `getAgentWorkflows`, `indexNodeEvidence`, `listAgentRunDigests`, `mapPool`, `markInterruptedAgentRuns`, `normalizeAgentGate`, `normalizeAgentWorkflow`, `normalizeWorkflowCondition`, `normalizeWorkflowLoop`, `parseStructuredAgentOutput`, `propagateAssignments`, `purgeNodeEvidence`, `readAgentRunEvents`, `repairJson`, `resolveAgentTeamRoute`, `runSubAgentCore`, `runWorkspaceHash`, `saveAgentRun`, `saveAgentWorkflow`, `singleAgentShorthandNode`, `syncRunEventSeq`, `validateAgentJsonSchema`, `verifyNodeClaims`, `workflowProgressFingerprint` |
| `14-main.js` | `09-workflow.js` | backward | `legacySpawnToOrchestrateArgs`, `planDiscoveryToolBatchAllowed`, `waitForAgentRunResults` |
| `14-main.js` | `09d-token-estimation.js` | backward | `CONTEXT_WINDOW_FALLBACK`, `classifyTextForEstimate`, `estimateHistoryTokens`, `estimateTextTokens`, `fmtTokensServer`, `setEstimateBucketsV1` |
| `14-main.js` | `10-context-governance.js` | backward | `COMPACT_MARKER_MIN_SAVED_TOKENS`, `COMPACT_RESEED_TAIL_MAX_TOKENS`, `CompactionPlan`, `agentConversationContextMeta`, `agentNodeContextWindow`, `appendPromptToLastUserMessage`, `buildObservationRecallPrompt`, `buildSessionNotesInjectPrompt`, `buildSummaryFactTableMessages`, `buildSummaryRefineMessages`, `calibratedEstimate`, `checkSummaryEntities`, `chunkHistoryByBudget`, `configuredConversationWindow`, `contextWindowFromTable`, `contextWindowOverrideKey`, `dedupeRepeatedReads`, `estimateFactor`, `evaporateBudgetBoundary`, `evaporateHistory`, `extractContextLength`, `extractSessionNotes`, `extractSummaryEntities`, `fileReadDedupKey`, `fitHistoryForSummary`, `historyStartsWithCompactionSummary`, `historyUnitStarts`, `isContextOverflowError`, `learnedWindowCap`, `mapSummaryWithLimit`, `maybeWriteSessionNotes`, `measureObservationReductionShadow`, `mergeSessionNotes`, `noteEstimateSample`, `noteWindowOvershoot`, `openCompactMarker`, `parseSessionNotesMarkdown`, `providerContextWindow`, `providerConversationContextWindow`, `providerSummaryCall`, `recentFileReads`, `recentTurnsBoundary`, `reduceObservationContent`, `rehydrateObservation`, `renderSessionNotesMarkdown`, `resolveCompactionProvider`, `resolveContextWindow`, `resolveSummaryCallPolicy`, `runSessionTurn`, `summaryMaxConcurrent`, `summaryPromptWithGuidance`, `summarySingleShotCap`, `summarySingleShotReserveTokens`, `upsertCompactMarker`, `validateStructuredSummary`, `writeHistorySnapshot` |
| `14-main.js` | `11-native-tools.js` | backward | `adaptiveCatalogForMcp`, `classifyFetchError`, `crc32`, `embeddedIpv4FromV6`, `extractMainText`, `guardDownloadDest`, `httpGetGuarded`, `isPrivateIpv4`, `parseBaiduHtml`, `parseBingHtml`, `peekRgProbe`, `probeRgAsync`, `readWebCache`, `ssrfCheck`, `webCachePath`, `webFetch`, `webFetchFailMessage`, `webSearch`, `writeWebCache`, `zipReadCentralDir`, `zipReadEntryDataAsync` |
| `14-main.js` | `11d-media-inspection.js` | backward | `MediaInspection` |
| `14-main.js` | `12-tool-dispatch.js` | backward | `TOOL_HANDLERS`, `attachScreenshotImage`, `suggestToolNames`, `toolArgsMissingRequired`, `toolCall`, `toolFailureResult`, `validateNativeToolArgs`, `withToolArgsGuide` |
| `14-main.js` | `13-http-router.js` | backward | `doctor`, `doctorLocaleCatalog`, `installIntegration`, `parseArgs`, `startMcp`, `startServer` |
| `14-main.js` | `13bs-data-stop-page.js` | backward | `DataStop` |
| `14-main.js` | `13bv-provider-check.js` | backward | `ProviderCheck` |
| `14-main.js` | `13d-core-domain-routes.js` | backward | `buildMissionAggregateRows`, `missionAggregateStats` |
| `14-main.js` | `13e-pretender-index.js` | backward | `getPretenderProjectionIndex`, `pretenderIndexTestHooks`, `warmPretenderProjectionIndex` |
| `14-main.js` | `13i-steward-inbox.js` | backward | `STEWARD_SOURCE_EVENT_MAP`, `startStewardInbox`, `stewardEventDedupeKey`, `stewardInboxRowDedupeKeys`, `stewardMergeInboxEvents`, `stewardNormalizeBudgetExhausted`, `stewardNormalizeMissionChange`, `stewardNormalizePendingIntervention`, `stewardNormalizeRunEvent`, `stopStewardInbox` |
| `14-main.js` | `13i1-steward-visits.js` | backward | `stewardSeen` |
| `14-main.js` | `13j-steward-tool-base.js` | backward | `stewardTurnTaintedBy` |
| `14-main.js` | `13k-steward-threads.js` | backward | `stewardMediatedPermissionWaitMs` |
| `14-main.js` | `13m-steward-runner-base.js` | backward | `STEWARD_INBOX_MESSAGE_CHARS`, `STEWARD_SAY_CEILING`, `ensureStewardSession`, `stewardFailureExplain`, `stewardResolveRoute` |
| `14-main.js` | `13o-steward-runner-prompt.js` | backward | `buildStewardSystemPrompt`, `stewardActLabel`, `stewardContextBudget`, `stewardNormalizeAct`, `stewardParseReply` |
| `14-main.js` | `13p-steward-runner-actions.js` | backward | `stewardCircuitCheck`, `stewardDowngradeActions`, `stewardInboxMessage`, `stewardSelfServeAllows` |
| `14-main.js` | `13q-steward-runner-turn.js` | backward | `runStewardTurn`, `stewardMergeDelegationReceipts`, `stewardResetConversation`, `stewardVisit` |
| `14-main.js` | `13s-scheduler.js` | backward | `handleSchedulerApiRoutes`, `schedulerPermissionModeFor`, `schedulerRuntimeSnapshot`, `startScheduler`, `stopScheduler` |

## 强连通分量

1. `00-boot.js` ↔ `01-config.js` ↔ `02-session-store.js` ↔ `03-bridge-guard.js` ↔ `04-desktop-shell.js` ↔ `04-permission-runtime.js` ↔ `05-claude-engine.js` ↔ `05b-cli-turn-prep.js` ↔ `06-provider-engine.js` ↔ `06b-prompt-registry.js` ↔ `06c-agent-loop-hooks.js` ↔ `06d-memory-domain.js` ↔ `06e-mission-domain.js` ↔ `06f-autonomy-grants.js` ↔ `06g-resource-leases.js` ↔ `07-autonomy.js` ↔ `08-agent-runs.js` ↔ `09-workflow.js` ↔ `09b-replan-ledger.js` ↔ `09d-token-estimation.js` ↔ `10-context-governance.js` ↔ `11-native-tools.js` ↔ `11c-file-visual-io.js` ↔ `11d-media-inspection.js` ↔ `11e-media-generation.js` ↔ `12-tool-dispatch.js` ↔ `13-http-router.js` ↔ `13b-api-domain-routes.js` ↔ `13c-overlay-routes.js` ↔ `13d-core-domain-routes.js` ↔ `13e-pretender-index.js` ↔ `13f-native-tool-schemas.js` ↔ `13s-scheduler.js`

## 维护规则

- 源码新增或删除跨模块引用时，契约与本图必须同步更新；`--check`/CI 会拒绝漂移。
- 重复顶层导出名始终拒绝。循环边和前向边只能减少；若确需增加，必须显式修改 `module-dependency-policy.json` 并说明理由。
- 隔离批次优先把内部符号收进命名空间，只暴露真实公共面；每批保持拼接顺序和运行语义。
