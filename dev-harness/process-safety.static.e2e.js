#!/usr/bin/env node
'use strict';
// 128c(48 号文 §1)静态锁:测试框架「只杀自己的树」与 CDP「socket 关了就当场报错」。
//
// 为什么要锁:这两件都是一百多份复制粘贴出来的写法,修一次不锁,下一个新件照抄旧写法就回来了(本仓手攒名单
// 已漏过四次)。
//   ① 任何测试件都不许再用 taskkill /T —— /T 按父进程号认子孙,父号过期撞号时会带走别人的树(F8 真杀过用户的
//      Ollama;本机 explorer.exe 的父进程就早已不在)。收尾一律 lib/kill-own-tree 的 killOwnTree(按创建时间认子孙)。
//   ② 每个自带 CDP 客户端的件,send() 在 socket.send 之前必须有 readyState 闸 —— 否则浏览器被收尸之后下一发
//      请求永远不 settle,测试挂到 run-all 超时、一条 FAIL 都没有(F8 那批「只是超时」的偶发件)。
//   ③ owner 数钉住:扫描器若失明(改名、换写法),件数先红,而不是「零命中 = 全绿」。
const fs = require('fs');
const path = require('path');
const HARNESS = __dirname;
let fail = 0;
const ok = (c, label) => { if (c) console.log('PASS ' + label); else { fail++; console.log('FAIL ' + label); } };

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}
const files = walk(HARNESS).filter(f => path.resolve(f) !== path.resolve(__filename));   // 本文件自己写着要找的字面量
const rel = f => path.relative(HARNESS, f).replace(/\\/g, '/');

// ① 调用形状:exec*/spawn*( 第一个参数就是 taskkill,且同一行里带 /T。字符串里「提到」taskkill /T 的说明文字不算。
// 第一版写成 `[^)]*`,反向验证当场逮住:真实形状里有 `String(child.pid)`,那个右括号让匹配提前停住 —— 锁对原形是瞎的。
const TASKKILL_T = /\b(?:execFileSync|execFile|spawnSync|spawn|execSync|exec)\(\s*[`'"]taskkill\b.{0,240}?\/T\b/;
const offenders = [];
for (const f of files) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => { if (!/^\s*\/\//.test(line) && TASKKILL_T.test(line)) offenders.push(`${rel(f)}:${i + 1}`); });
}
ok(offenders.length === 0, `① 测试框架里没有一处 taskkill /T 调用(实得 ${offenders.length}${offenders.length ? ':' + offenders.slice(0, 8).join(' ') : ''})`);

const users = files.filter(f => /require\(['"][./]*(?:lib\/)?kill-own-tree['"]\)|require\(['"]\.\.\/lib\/kill-own-tree['"]\)/.test(fs.readFileSync(f, 'utf8')));
// 62: server-ownership.e2e and steward-read-routing.e2e each clean only their own children.
// 65: 318 -> 321: stop/rewind execution and global-health restart each clean only their own server trees.
// memory-active-scope adds one direct owner; dom-screenshot now delegates cleanup to browser-fixture.
// 80: release-package-acceptance adds one owner for its isolated packaged runtimes and installed MCP.
// +1: the real steering HTTP unit fixture now cleans its own server tree with killOwnTree.
// M1: 332 -> 334: privacy-m1/cli/run.js and privacy-m1/media/prototype.js each
// import killOwnTree and clean only their own child processes (timeouts included).
// These two owners raised the M1 baseline from 332 to 334.
// 91: 334 -> 336: privacy-m1/namespace/dependency-probe.js bounds cleanup to the
// PowerShell/WSL enumeration child it just spawned; namespace-claude/host-baseline.js
// bounds timeout/output-limit/final cleanup to its own spawned Claude child. Neither
// accepts a discovered external PID as a cleanup target. Excluding these two owners
// from the unchanged recursive scan reproduces 334 (all four M1 owners: 332).
// M2-3: the local-drive unit owns its independent natural-exit Node fixture only.
// M2-7: privacy-managed-mcp.e2e owns its fake MCP and CLI child trees.
// M2-8: two consumer fixtures and one shared authenticated CLI fixture own only their created process trees.
// M2-8b: +1 mcp-consumer-resources owns only its spawned stdio children; finally releases held ACK/leases, awaits killOwnTree(children), closes its loopback server and removes its own root. No prior owner retired.
// +1 previously added internal-mcp-permission-fixture; +1 full ordinary snapshot cold-verifier E2E. Both clean only their own spawned trees.
// +1 maintenance-runtime E2E owns and awaits cleanup of its process-check child tree.
// 358 -> 361: scheduled-playbooks, thread-relay, and thread-relay-nested each clean their own server.
// 361 -> 362: media-resource-profile.e2e owns and closes its spawned server tree.
// upload-range cleans its own spawned server.
// +1: first-chat-provider-default.browser owns and observes only its isolated browser/server children; its provider closes through the original in-process server object.
// +1: probe-anthropic-agent-loop.js closes only its own isolated workbench.
// agent-workspace-changes and thread-batch stop only the Workbench processes they start.
// 381 -> 383: agent-failed-node-retry and playbooks-nonblocking each clean only their own spawned server trees.
// 383 -> 384: unit/work-data-cold-census-count.test.js stops only the native helpers it started when their end is unproven.
// 384 -> 383: steward-preroute.e2e left with the target prediction it tested.
// 383 -> 390: seven end-to-end files of 2026-12-22 (agent-parallel-tools, agent-resume-by-model, agent-sub-workspaces, agent-wake-trouble, anthropic-connector-schema,
// compact-prefix-reuse, prefix-stability); each stops only the serve process it started itself.
// 395 -> 396: encrypted-data-stop.e2e stops only the programs that it started.
// 396 -> 385 (with the removal of the bots 392 -> 381): 3.3 no longer opens the encrypted data of 3.1. Eleven tests and helpers that started the program on such data left with it.
// 381 -> 375: 3.3 slice 7. Six files left with the old encryption: external-bot-credentials, work-data-encryption-withdrawal, work-data-full-snapshot,
// work-data-maintenance-runtime, work-data-status-backup-moved and unit/work-data-cold-census-count.
const KILL_OWNERS = 389; // +1: 4.0 claude-answer-restart.e2e stops only the servers it started. // +1: 4.0 live-talk.e2e stops only the workbench it started. // +1: 4.0 desktop-probe-nostall.e2e stops only the server it started. // +1: 4.0 thread-memory-given.e2e stops only the servers it started. // +1: 3.5 real-machine-check.e2e stops only the check program and the serves it started. 383 -> 384: protocol-cache-prefix.e2e (kills only its own workbench). 382 -> 383: one more test file stops only the process tree it started. // +1: unit/claude-code-use.test.js cleans up its own startup fixture. // +1: 3.4 steward-agreements.e2e stops only the server it started. // +1: 3.4 lib/one-folder-lab.js stops only the server it started. // +2: 3.4 steward-long-run.e2e and steward-restart-replay.e2e each stop only the servers they started. // -1: 3.4 kimi-acp-live-probe left with the program it probed. // +1: 3.4 desktop-stop-key.e2e stops only the server it started. // -1: 3.4 kimi-agent-cli.e2e left with the program it could only drive. // +1: 3.4 activity-record.e2e stops only the server it started. // -5: 3.3 removed the tests of the QQ and Feishu bots. // +1: 3.2.1 unit/toolbox-takeover.test.js stops only the component programs it started. // +1: 155 §3.2 thread-say.e2e stops only the serve process it spawned. // +1: 155 §4.3 privacy-local-recognition.e2e stops only the recognizers it started. // +1: 3.2 lib/data-backup-server stops only the servers that the backup tests started. // +1: 155 BS-03 work-data-upload-folder.e2e stops only the serves it spawned. // +1: 3.1 thread-workspace-concurrency.e2e stops only the serve processes it spawned via killOwnTree. // +1: credential config upgrade HTTP fixture. // +1: 151 阶段 3H work-data-encryption-withdrawal.e2e stops only the serve it spawned via killOwnTree. // +1: 151 阶段 4A session-search-background.e2e stops only the two serve processes it spawned via killOwnTree. // +1: 151 阶段 3A work-data-cold-failure-recovery.e2e observes only its own serve, cold and successor through the restore world's owned process manager and Job-scoped successor reclaim; it never kills by name. // +1: 151 阶段 2C unit/fulltext-semantic-budget.test.js (its own fake semantic worker children) cleans only what it spawned via killOwnTree. // +2: 150 S1 semantic-unavailable-fallback.e2e (its own workbench tree) and unit/semantic-failure-degrade.test.js (its own fake worker children) clean only what they spawned via killOwnTree. // +1: experience-gates (lib/experience-gates-run.js, 151 phase 0) kills only the worker trees it spawned and re-checks every tracked PID is gone. // +1: media-image-http-lifecycle owns and closes its isolated normal server. // +1: external-bots-retention.e2e cleans its own retained server using killOwnTree. // +1: completed-claim recovery cleans only its own producer and serve processes. // 350 -> 351: production maintenance E2E uses owned process fixtures and Job-scoped successor cleanup. // 349 -> 350: production upload process tests use only owned synthetic process fixtures. // 345 -> 346: M3-1b 基线件 m3-1-storage-baseline.js 只收自己起的服务与假 provider,不按名字/端口搜进程。 // +1: privacy-clipboard-copy owns its isolated Edge and in-memory clipboard helper; finally restores all clipboard formats and closes only owned trees/profile/server. // +1: privacy-mermaid-export.e2e owns only its Edge profile and in-memory clipboard preservation helper. // +1: privacy-text-export.e2e owns its headless browser; awaited owned.close uses killOwnTree plus exact-profile cleanup. // +1: privacy-protocols.e2e owns only its started MCP child; cleanup uses killOwnTree(child) (lines 4/36). // +1: opt-in privacy live matrix owns its restart and MCP children. // +2: privacy channels and credential-vault fixtures clean only their own child trees. // +1: external-bot-discovery cleans only its own service tree. // +2: external-bot-setup and real DPAPI credentials e2e clean only their own child processes. // +2: external-bots and external-bots-control clean only their own service trees. // +1: agent-coordination.e2e cleans only its own workbench. // +1: agent-parent-mailbox.e2e cleans its own workbench. // 313 -> 314: reading-continuation.e2e owns its MCP child cleanup. 312 -> 313:新增 cross-thread-history.e2e 只清理自己启动的 MCP 子进程。 311 -> 312:关服在途 CLI 回合回归新增 unit/shutdown-active-turns.test.js,只收自己的子进程。 309 -> 311:2026-10 子代理思维链 + 时限:新增 subagent-thinking-continuity.e2e 与 agent-node-limits.e2e(都 killOwnTree 收自己起的服务;browser 件走 lib/browser-fixture 不另计)。308 -> 309:2026-10 第二波安全走查:新增 security-gates-w2.e2e(只杀自己起的工作台)。307 -> 308:安全 B(表面加固)合并。306 -> 307:Anthropic 接入两件新 e2e。305 -> 306:2026-10 合入 fix/mem-scope。303 -> 305:2026-10 走查「记忆 B」:新增 memory-recall-injection.e2e 与 memory-subagent.e2e。302 -> 303:2026-10 子代理 Retry-After e2e。301 -> 302:2026-10 走查 W1 存储批:新增 store-walkthrough-w1.e2e(只杀自己起的工作台)。299 -> 301:2026-10 走查合并:新增 preflight-relative-write.e2e 与 file-text-encoding.e2e。298 -> 299:2026-10 走查合并:新增 settings-wave1.browser 与 provider-no-model-locale.e2e。297 -> 298:2026-10 走查合并:新增 agent-resource-wait-stop.e2e(只杀自己起的工作台)。295 -> 297:2026-10 新增 agent-wake.e2e 与 provider-compact-recall.e2e(各只杀自己起的工作台)。294 -> 295:2026-10 61-C2 新增 session-scratchpad.e2e(只杀自己起的工作台)。293 -> 294:2026-10 61-C1 新增 playbook-skill-tools.e2e(只杀自己起的工作台)。292 -> 293:2026-10 61-C3 新增 memory-batch-proposal.e2e(与 61-C4 各 +1,合并后叠加)。291 -> 292:2026-10 新增 checkpoint-visibility.e2e(只杀自己起的工作台)。290 -> 291:2026-10 新增 harness-friction.e2e(只杀自己起的工作台)。289 -> 290:2026-10 新增 acc-capability-gates.e2e(只杀自己起的工作台与 MCP 子进程)。288 -> 289:2026-10 新增 tool-invoke-promote.e2e(只杀自己起的工作台)。287 -> 288:2026-10 新增 steward-viewing-gate.e2e(只杀自己起的工作台)。286 -> 287:59 号文 §6 新增 voice-learn.e2e(只杀自己起的工作台)。285 -> 286:59 号文新增 voice-lexicon.e2e(只杀自己起的工作台)。284 -> 285:新增 tool-audit-r2-meta.e2e(只杀自己起的工作台)。283 -> 284:新增 steward-continue-unfinished.e2e(只杀自己起的工作台)。281 -> 283:新增 observation-recall-snapshot-cap.e2e 与 responses-websearch-inline.e2e(各只杀自己起的工作台)。 // 工具结果边界:新增 tool-result-bounds.e2e 与 parallel-read-island.e2e(各只杀自己起的工作台/假 provider)。 工具分发批:新增 tool-dispatch-hardening.e2e 与 audit-desktop-records.e2e(只杀自己的工作台)。 审计 A①/A② 后续:新增 claude-cli-bridged-read-guard.e2e(只杀自己的工作台)与 unit/security-audit-followups.test(只杀自己起的假 MCP)。 回合引擎审计:新增 turn-stop-supersede.e2e(只杀自己起的两台工作台)。 安全审计修复 C:新增 claude-permission-bridge-mode.e2e(只杀自己的工作台)。 压缩后重取守卫:新增 compaction-refetch-guard.e2e(只杀自己的工作台)。 perf 条件 GET:新增 session-get-etag.e2e(只杀自己的工作台)。 hunt2-turnloop added provider-turnloop-hardening.e2e (kills only its own workbench). hunt2-http added unit/http-input-hardening.test (kills only its own workbench). Added agent-run-lifecycle.e2e and session-id-path-guard.e2e (each kills only its own workbench). Added data-root-migration.e2e (kills only its own workbenches). Added anthropic-fake.e2e (kills only its own workbench). Added subagent-compaction-parity.e2e (kills only its own workbenches). Added mermaid-viewer.browser (reviewed scoped cleanup); 145-W3 added engine-env-runtime (kills only its own two workbenches + fake provider). 137x W5 added rail-tool-height.browser (own killOwnTree cleanup). 137 W1 added agent-mode-v2.e2e. 137 W2 added migration-center.e2e. // +1: 150 W6 (151 阶段 3E) work-data-key-rewrap.e2e cleans only its own serve/CLI processes via killOwnTree. // +1: 151 阶段 3B work-data-status-backup-moved.e2e stops only the serve processes it spawned (killOwnTree also reaps the maintenance child that serve launched for the cancelled export). // +1: 151 阶段 2C unit/fulltext-semantic-budget.test.js (its own fake semantic worker children) cleans only what it spawned via killOwnTree. // +2: 150 S1 semantic-unavailable-fallback.e2e (its own workbench tree) and unit/semantic-failure-degrade.test.js (its own fake worker children) clean only what they spawned via killOwnTree. // +1: experience-gates (lib/experience-gates-run.js, 151 phase 0) kills only the worker trees it spawned and re-checks every tracked PID is gone. // +1: media-image-http-lifecycle owns and closes its isolated normal server. // +1: external-bots-retention.e2e cleans its own retained server using killOwnTree. // +1: completed-claim recovery cleans only its own producer and serve processes. // 350 -> 351: production maintenance E2E uses owned process fixtures and Job-scoped successor cleanup. // 349 -> 350: production upload process tests use only owned synthetic process fixtures. // 345 -> 346: M3-1b 基线件 m3-1-storage-baseline.js 只收自己起的服务与假 provider,不按名字/端口搜进程。 // +1: privacy-clipboard-copy owns its isolated Edge and in-memory clipboard helper; finally restores all clipboard formats and closes only owned trees/profile/server. // +1: privacy-mermaid-export.e2e owns only its Edge profile and in-memory clipboard preservation helper. // +1: privacy-text-export.e2e owns its headless browser; awaited owned.close uses killOwnTree plus exact-profile cleanup. // +1: privacy-protocols.e2e owns only its started MCP child; cleanup uses killOwnTree(child) (lines 4/36). // +1: opt-in privacy live matrix owns its restart and MCP children. // +2: privacy channels and credential-vault fixtures clean only their own child trees. // +1: external-bot-discovery cleans only its own service tree. // +2: external-bot-setup and real DPAPI credentials e2e clean only their own child processes. // +2: external-bots and external-bots-control clean only their own service trees. // +1: agent-coordination.e2e cleans only its own workbench. // +1: agent-parent-mailbox.e2e cleans its own workbench. // 313 -> 314: reading-continuation.e2e owns its MCP child cleanup. 312 -> 313:新增 cross-thread-history.e2e 只清理自己启动的 MCP 子进程。 311 -> 312:关服在途 CLI 回合回归新增 unit/shutdown-active-turns.test.js,只收自己的子进程。 309 -> 311:2026-10 子代理思维链 + 时限:新增 subagent-thinking-continuity.e2e 与 agent-node-limits.e2e(都 killOwnTree 收自己起的服务;browser 件走 lib/browser-fixture 不另计)。308 -> 309:2026-10 第二波安全走查:新增 security-gates-w2.e2e(只杀自己起的工作台)。307 -> 308:安全 B(表面加固)合并。306 -> 307:Anthropic 接入两件新 e2e。305 -> 306:2026-10 合入 fix/mem-scope。303 -> 305:2026-10 走查「记忆 B」:新增 memory-recall-injection.e2e 与 memory-subagent.e2e。302 -> 303:2026-10 子代理 Retry-After e2e。301 -> 302:2026-10 走查 W1 存储批:新增 store-walkthrough-w1.e2e(只杀自己起的工作台)。299 -> 301:2026-10 走查合并:新增 preflight-relative-write.e2e 与 file-text-encoding.e2e。298 -> 299:2026-10 走查合并:新增 settings-wave1.browser 与 provider-no-model-locale.e2e。297 -> 298:2026-10 走查合并:新增 agent-resource-wait-stop.e2e(只杀自己起的工作台)。295 -> 297:2026-10 新增 agent-wake.e2e 与 provider-compact-recall.e2e(各只杀自己起的工作台)。294 -> 295:2026-10 61-C2 新增 session-scratchpad.e2e(只杀自己起的工作台)。293 -> 294:2026-10 61-C1 新增 playbook-skill-tools.e2e(只杀自己起的工作台)。292 -> 293:2026-10 61-C3 新增 memory-batch-proposal.e2e(与 61-C4 各 +1,合并后叠加)。291 -> 292:2026-10 新增 checkpoint-visibility.e2e(只杀自己起的工作台)。290 -> 291:2026-10 新增 harness-friction.e2e(只杀自己起的工作台)。289 -> 290:2026-10 新增 acc-capability-gates.e2e(只杀自己起的工作台与 MCP 子进程)。288 -> 289:2026-10 新增 tool-invoke-promote.e2e(只杀自己起的工作台)。287 -> 288:2026-10 新增 steward-viewing-gate.e2e(只杀自己起的工作台)。286 -> 287:59 号文 §6 新增 voice-learn.e2e(只杀自己起的工作台)。285 -> 286:59 号文新增 voice-lexicon.e2e(只杀自己起的工作台)。284 -> 285:新增 tool-audit-r2-meta.e2e(只杀自己起的工作台)。283 -> 284:新增 steward-continue-unfinished.e2e(只杀自己起的工作台)。281 -> 283:新增 observation-recall-snapshot-cap.e2e 与 responses-websearch-inline.e2e(各只杀自己起的工作台)。 // 工具结果边界:新增 tool-result-bounds.e2e 与 parallel-read-island.e2e(各只杀自己起的工作台/假 provider)。 工具分发批:新增 tool-dispatch-hardening.e2e 与 audit-desktop-records.e2e(只杀自己的工作台)。 审计 A①/A② 后续:新增 claude-cli-bridged-read-guard.e2e(只杀自己的工作台)与 unit/security-audit-followups.test(只杀自己起的假 MCP)。 回合引擎审计:新增 turn-stop-supersede.e2e(只杀自己起的两台工作台)。 安全审计修复 C:新增 claude-permission-bridge-mode.e2e(只杀自己的工作台)。 压缩后重取守卫:新增 compaction-refetch-guard.e2e(只杀自己的工作台)。 perf 条件 GET:新增 session-get-etag.e2e(只杀自己的工作台)。 hunt2-turnloop added provider-turnloop-hardening.e2e (kills only its own workbench). hunt2-http added unit/http-input-hardening.test (kills only its own workbench). Added agent-run-lifecycle.e2e and session-id-path-guard.e2e (each kills only its own workbench). Added data-root-migration.e2e (kills only its own workbenches). Added anthropic-fake.e2e (kills only its own workbench). Added subagent-compaction-parity.e2e (kills only its own workbenches). Added mermaid-viewer.browser (reviewed scoped cleanup); 145-W3 added engine-env-runtime (kills only its own two workbenches + fake provider). 137x W5 added rail-tool-height.browser (own killOwnTree cleanup). 137 W1 added agent-mode-v2.e2e. 137 W2 added migration-center.e2e.
//   // codemod 250 件(含 run-all 的超时收尸)＋ kimi-acp-live-probe(手改)＋ 128e 新件 mcp-resource-config-mask ＋ 128d 公共夹具 lib/browser-fixture ＋ 128f-③ 新件 desktop-probe-status ＋ 128f-⑪ 新件 steward-deferred-permission ＋ 128f-⑬ 新件 cli-probe-stall ＋ 2026-09-21 新件 toolbox-discovery ＋ 134 新件 background-completion ＋ 133f 新件 asr-warmup ＋ 137x 新件 rail-tool-height.browser ＋ 137 新件 agent-mode-v2 ＋ 137 新件 migration-center;unit/kill-own-tree.test.js 走绝对路径不计
ok(users.length === KILL_OWNERS, `③ 用 killOwnTree 的文件数钉成 ${KILL_OWNERS}(实得 ${users.length});加减件请回来改这个数`);
const runAll = fs.readFileSync(path.join(HARNESS, 'run-all.js'), 'utf8');
ok(/killOwnTree\(child\)/.test(runAll) && !/taskkill \/F \/T/.test(runAll.replace(/\/\/.*$/gm, '')),
  '① run-all 的超时收尸走 killOwnTree(child)');

// lib 本身:认子孙必须核创建时间(行为由 unit/kill-own-tree.test.js [P1] 钉,这里钉「那一行还在」防止被顺手删掉)
const lib = fs.readFileSync(path.join(HARNESS, 'lib', 'kill-own-tree.js'), 'utf8');
ok(/r\.created < parent\.created/.test(lib), 'lib/kill-own-tree 的子孙判据里有创建时间比较');
ok(!/['"]\/T['"]/.test(lib.replace(/\/\/.*$/gm, '')), 'lib/kill-own-tree 自己也不用 /T');

// ② CDP 客户端:socket.send 之前三行内必须有 readyState 闸
const SEND = 'this.socket.send(JSON.stringify({ id, method, params }));';
const cdpFiles = files.filter(f => fs.readFileSync(f, 'utf8').includes(SEND));
const unguarded = [];
for (const f of cdpFiles) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (!line.includes(SEND)) return;
    const window = lines.slice(Math.max(0, i - 3), i).join('\n');
    if (!/this\.socket\.readyState !== 1/.test(window)) unguarded.push(`${rel(f)}:${i + 1}`);
  });
}
const CDP_OWNERS = 30; // 137x：新增 rail-tool-height.browser 自带的 CDP 客户端，带 readyState 闸(照抄 live-full-text.browser 同款)。
//   // 27 件各自复制的 ＋ 128d 公共夹具 lib/browser-fixture 那一份(新件一律用它,不再复制第 29 份) ＋ 137x 新件 rail-tool-height.browser
ok(cdpFiles.length === CDP_OWNERS, `③ 自带 CDP 客户端的件数钉成 ${CDP_OWNERS}(实得 ${cdpFiles.length})`);
ok(unguarded.length === 0, `② 每个 CDP 客户端的 send() 在 socket.send 之前都有 readyState 闸(未设闸 ${unguarded.length}${unguarded.length ? ':' + unguarded.join(' ') : ''})`);

// ④ 128i:产品侧同一条规矩 —— src/ 里零 taskkill /T 调用;唯一的收尸实现 OWN_TREE_KILL_PS 保着「认子孙核创建时间」
//    「conhost 不杀」两行;产品入口 killChildTree(发出去就算)走它;原第二个入口 freeStalePort 的 killPid 已随 3.1 精简删除。
{
  const SRC = path.join(HARNESS, '..', 'ruyi-workbench', 'app', 'src');
  const srcFiles = fs.readdirSync(SRC).filter(n => n.endsWith('.js'));
  const prodOffenders = [];
  for (const n of srcFiles) {
    fs.readFileSync(path.join(SRC, n), 'utf8').split('\n').forEach((line, i) => {
      if (!/^\s*\/\//.test(line) && TASKKILL_T.test(line)) prodOffenders.push(`${n}:${i + 1}`);
    });
  }
  ok(srcFiles.length >= 50 && prodOffenders.length === 0,
    `④ 产品 src/ 里零 taskkill /T 调用(扫了 ${srcFiles.length} 个模块;命中 ${prodOffenders.length}${prodOffenders.length ? ':' + prodOffenders.join(' ') : ''})`);
  const pr = fs.readFileSync(path.join(SRC, '04-permission-runtime.js'), 'utf8');
  ok(/\[int64\]\$p\.Created -lt \[int64\]\$cur\.Created/.test(pr), '④ OWN_TREE_KILL_PS 认子孙核创建时间(撞号的陌生人比父亲还老 ⇒ 跳过)');
  ok(/'conhost\.exe'/.test(pr) && /Stop-Process/.test(pr) && /StartTime\.ToFileTimeUtc\(\)/.test(pr), '④ OWN_TREE_KILL_PS 不杀 conhost、动手前核启动时间');
  ok(/function killChildTree\(pid\)[\s\S]{0,1600}ownTreeKillCommand\(pid\)/.test(pr), '④ killChildTree 走 ownTreeKillCommand');
  const router = fs.readFileSync(path.join(SRC, '13-http-router.js'), 'utf8');
  // 3.1 精简:端口接管链(freeStalePort / killPid)已删 —— 62 号所有权闸起启动只顺延端口。钉住它不回来。
  ok(!/function freeStalePort\(|async function killPid\(/.test(router), '④ 端口接管链(freeStalePort／killPid)已退役,启动不结束任何占端口进程');
}

console.log(`PROCESS SAFETY STATIC E2E: ${fail ? `FAIL (${fail})` : 'ALL PASS'}`);
process.exit(fail ? 1 : 0);
