#!/usr/bin/env node
// ── 夹具 HOME 守卫的锁(27 号文 §11.21.7 债④) ────────────────────────────────────────
//
// ① 静态扫:dev-harness 下每一处 spawn-family 调用,凡 options.env 带 RUYI_HOME,就必须
//    spread process.env 继承 run-all 的隔离，或直接 spread 本仓 fixtureChildEnv() 的完整隔离结果。
//    helper 分支只认唯一原导入、无同名替换、完整 env spread，不能靠无关文本或后置覆盖蒙混。
//    同时钉住处数,防「扫描器匹配到 0 处」式假绿(件数变了就把常量跟着改,并在注释里写来路)。
// ② 接线锁:守卫文件、run-all 的注入与 --require 装法都不许被悄悄摘掉。
// ③ 行为探针:真起 4 个 node 子进程(装法照抄 run-all),验证守卫红/绿分明。
//
// 扫描面 = dev-harness/*.js(不含子目录)。子目录 lib/ 里只放 runner 自己的基础设施,
// 且守卫文件本身"只读 env 不设 RUYI_HOME",纳入扫描没有判据意义。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const vm = require('node:vm');
const { functionBlock, bracedBlock } = require('./lib/source-slice');

const HARNESS = __dirname;
const ROOT = path.resolve(__dirname, '..');
let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

// ── ① 静态扫 ──────────────────────────────────────────────────────────────────────────
// 实测(2026-09-11):117 处 / 99 个文件,其中 *.e2e.js 内 113 处 / 97 个文件。
// 交接稿写的 119 处我没能复现(同一扫描器下 all-.js=120、only-e2e=116,都不是 119)。
// 121-K0b 新增 dev-harness/mission-index-late-materialize.e2e.js(一处带 RUYI_HOME 的 spawn),
// 120 -> 121 / 116 -> 117 的来路就是它。
// 121-K1(34 号文 §8.1):交办台退役删掉 16 件 pretender-*.e2e.js(另两件改名保留,spawn 点跟着走),
// 121 -> 113 / 117 -> 109 的来路就是它 —— 删的全是 *.e2e.js,所以两个数各降 8。
// 121-K2a(34 号文 §6.1):新增 dev-harness/event-stream.e2e.js(一处带 RUYI_HOME 的 spawn),
// 113 -> 114 / 109 -> 110 的来路就是它。
// 121-K3(34 号文 §4.1–§4.5):新增 dev-harness/thread-index-visibility.e2e.js 与
// dev-harness/steward-presence-gate.e2e.js(各一处带 RUYI_HOME 的 spawn),
// 114 -> 116 / 110 -> 112 的来路就是它们。
// 121-K3-2(34 号文 §13.3):新增 dev-harness/mission-index-boot-race.e2e.js —— 它只有【一处】
// spawn 调用(spawnServer 这个小工厂),两支各调它一次,所以 116 -> 117 / 112 -> 113 只加 1。
// 121-K2b(34 号文 §6.2/§6.3):新增 dev-harness/event-stream-client.browser.e2e.js(一处带 RUYI_HOME
// 的 spawn —— 那一发起服务;浏览器那一发 spawn 不带 RUYI_HOME,不计入),
// 117 -> 118 / 113 -> 114 的来路就是它。
// 121-K4-4(34 号文 §2.2/§2.3/§2.9):新增 dev-harness/one-workbench-frame.browser.e2e.js
// (一处带 RUYI_HOME 的 spawn —— 那一发起服务;浏览器那一发 spawn 不带 RUYI_HOME,不计入),
// 118 -> 119 / 114 -> 115 的来路就是它。
// 121-治抖动那批(34 号文 §13.6 登记④):新增 dev-harness/event-stream-pageshow.browser.e2e.js
// (一处带 RUYI_HOME 的 spawn —— 那一发起服务;浏览器那一发 spawn 不带 RUYI_HOME,不计入),
// 119 -> 120 / 115 -> 116 的来路就是它。
// 121-K6a(34 号文 §4.3):新增 dev-harness/quiet-card.browser.e2e.js(一处带 RUYI_HOME 的 spawn ——
// 那一发起服务;浏览器那一发 spawn 不带 RUYI_HOME,不计入),120 -> 121 / 116 -> 117 的来路就是它。
// 121-K6b(34 号文 §2.6):新增 dev-harness/focus-rail.browser.e2e.js(一处带 RUYI_HOME 的 spawn ——
// 那一发起服务;浏览器那一发 spawn 不带 RUYI_HOME,不计入),121 -> 122 / 117 -> 118 的来路就是它。
// 121-K7(34 号文 §2.3 末段/§8.4):新增 dev-harness/rail-pocket.browser.e2e.js。它有【两处】
// 带 RUYI_HOME 的 spawn —— 一台跑口袋与「接下来」，另一台用【全新 HOME】走向导（§8.4 拍板③）；
// 两个无头 Edge 那两发 spawn 不带 RUYI_HOME，不计入。122 -> 124 / 118 -> 120 的来路就是它。
// 121 走查修复第一轮：新增 dev-harness/walkthrough-round1.browser.e2e.js（一处带 RUYI_HOME 的
// spawn —— 那一发起服务；浏览器那一发 spawn 不带 RUYI_HOME，不计入），124 -> 125 / 120 -> 121
// 的来路就是它。
// 122-§2.4（L2 刀）：新增 dev-harness/mission-start-race.e2e.js（一处带 RUYI_HOME 的 spawn ——
// 那一发起服务；fake provider 是本进程内的 http.createServer，不 spawn），125 -> 126 的来路就是它。
// 122-§2.5（L2 刀）：新增 dev-harness/boot-listen-budget.e2e.js（一处带 RUYI_HOME 的 spawn ——
// 那一发起服务），126 -> 127 的来路就是它。
// 122-§2.6（L2 刀）：新增 dev-harness/mcp-import-origin.e2e.js（一处带 RUYI_HOME 的 spawn ——
// spawnWb() 这个小工厂，四次启动都调它），127 -> 128 的来路就是它。
// 122-L1a（36 号文 §2.1–2.3，主会话合并时合数）：新增 shell-mode-late-config.browser／quiet-card-typing.browser／
// event-stream-replay.browser 三件，各一处带 RUYI_HOME 的 spawn（无头 Edge 那发不带，不计入），128 -> 131。
// 122-L1b（36 号文 §2.11–§2.14）：新增 walkthrough-round2.browser 与 a11y-walkthrough.browser 两件，
// 各一处带 RUYI_HOME 的 spawn（那一发起服务；无头 Edge 那发不带，不计入），131 -> 133。
// 123-M1（37 号文 §3.2–§3.4）：新增 scheduler.e2e.js／scheduler-crash.e2e.js／scheduler-api.e2e.js
// 三件，各一处带 RUYI_HOME 的 spawn（三件都用一个 spawnWb/内联 spawn 工厂，崩溃件的四次重启与
// API 件的两份数据根都走同一处），133 -> 136。
// 123-N2：新增 new-thread-engine-default.e2e.js（一处带 RUYI_HOME 的 spawn —— 那一发起服务；
// fake provider 是本进程内的 http.createServer，不 spawn），136 -> 137（合并时合数） 的来路就是它。
// 同刀的 new-thread-engine-default.static.e2e.js 是纯读文件的静态件，零 spawn，不计入。
// 123-M2（37 号文 §3.5–§3.6）：新增 quiet-card-snooze.browser.e2e.js 与 scheduler-ui.browser.e2e.js
// 两件，各一处带 RUYI_HOME 的 spawn（那一发起服务 —— 后者一趟里起三次，但走的是同一个 spawnWb
// 工厂那一处；无头 Edge 那发不带 RUYI_HOME，不计入），137 -> 139。同刀的
// scheduler-steward.e2e.js 与 scheduler-ui.static.e2e.js 都是进程内 require(server.js) 的直测件，
// 零 spawn，不计入。
// 123-P1 ①（38 号文）：新增 dev-harness/steward-contract-guard.e2e.js（一处带 RUYI_HOME 的 spawn ——
// 那一发起服务；fake-openai 那一发不带 RUYI_HOME，不计入），139 -> 140 的来路就是它。
// 124-P2（40 号文 §2 ②）：新增 dev-harness/thread-commission.browser.e2e.js（一处带 RUYI_HOME 的
// spawn —— 那一发起服务；无头 Edge 与进程内的 fake provider 都不带 RUYI_HOME，不计入），
// 140 -> 141 的来路就是它。同刀的 thread-commission.static.e2e.js 是纯读文件的静态件，零 spawn。
// 125-P2(42 号文 §1 ③):新增 dev-harness/stale-source-badge.browser.e2e.js(一处带 RUYI_HOME 的
// spawn —— 那一发起服务;无头 Edge 与 fake-openai 那两发都不带 RUYI_HOME,不计入),
// 141 -> 142 的来路就是它。
// 127-114b(45 号文 §2 ②):新增 dev-harness/asr-transcribe.e2e.js(一处带 RUYI_HOME 的 spawn ——
// spawnWB 那一发起服务;fake-openai 那一发不带 RUYI_HOME,不计入),142 -> 143 的来路就是它。
// 127-A-S02(45 号文 §2 ⑥):新增 dev-harness/service-match.browser.e2e.js(一处带 RUYI_HOME 的
// spawn —— spawnWb 那一发起服务;headless Edge 那一发不带 RUYI_HOME,不计入),143 -> 144 的来路就是它。
// 127-2-bis(45 号文 §2-bis):新增 dev-harness/steward-exempt-shell-send.e2e.js(一处带 RUYI_HOME 的
// spawn —— 那一发起服务;fake provider 是本进程内的 http.createServer,taskkill 那几发不带 RUYI_HOME,不计入),
// 144 -> 145 的来路就是它。
// 127-2-quater B1(45 号文 §2-quater.2):新增 dev-harness/steward-exempt-no-swap.e2e.js(一处带 RUYI_HOME 的
// spawn —— 那一发起服务;fake provider 是本进程内的 http.createServer,taskkill 那一发不带 RUYI_HOME,不计入),
// 145 -> 146 的来路就是它。
// 127-2-quater B2(45 号文 §2-quater.2):新增 dev-harness/steward-exempt-delegation.e2e.js(一处带 RUYI_HOME 的
// spawn —— startInstance 那一发起服务,两个实例共用这一个调用点;fake provider 是本进程内的 http.createServer,
// taskkill 那一发不带 RUYI_HOME,不计入),146 -> 147 的来路就是它。
// 127-⑦ B-114c-①(45 号文 §4 ⑦):新增 dev-harness/composer-voice.browser.e2e.js(一处带 RUYI_HOME 的 spawn ——
// spawnWb 那一发起服务;fake-openai 那一发只 spread process.env 不带 RUYI_HOME、headless Edge 那一发不带 env,都不计入),
// 147 -> 148 的来路就是它。
// 107-A2(46 号文 §5 A2):新增 dev-harness/asr-chat-audio-probe-live.js(一处带 RUYI_HOME 的 spawn —— boot() 那一发
// 起临时工作台;该件第一行已 require self-isolate-home,家目录一并隔离;SAPI 合成那一发走 execFileSync 不带 env,不计入),
// 148 -> 149 的来路就是它。主会话提交 A2 时只跑了文档锁、没跑全量,这把锁到 F9 那轮全量才红——漏同步是主会话的错。
// 128e(48 号文 §1):新增 dev-harness/mcp-resource-config-mask.e2e.js(一处带 RUYI_HOME 的 spawn —— 起 `server.js mcp`
// 子进程读资源;该件第一行已 require self-isolate-home),149 -> 150 的来路就是它。
// 128d(48 号文 §1):浏览器件的公共夹具 lib/browser-fixture.js 起工作台的那一发带 RUYI_HOME —— 它住在 lib/ 里,
// 但它是【夹具】不是 runner 基础设施,所以显式纳入扫描面(见 SCANNED_LIB_FIXTURES),150 -> 151 的来路就是它。
// 用它的四件(simple-mode／keyboard-walkthrough／a11y-lint／steward-shell-pixels)自己不 spawn 工作台,不计入。
// 128f-③:新增 dev-harness/desktop-probe-status.e2e.js(一处带 RUYI_HOME 的 spawn —— 起 serve 子进程;该件第一行已 require
// self-isolate-home),151 -> 152 的来路就是它。desktop-probe-follow.browser 用公共夹具、自己不 spawn,不计入。
// 128f-⑪:新增 dev-harness/steward-deferred-permission.e2e.js(一处带 RUYI_HOME 的 spawn —— 起 serve 子进程;该件第一行已
// require self-isolate-home),152 -> 153 的来路就是它。thread-switch-race.browser(128f-⑨)用公共夹具、自己不 spawn,不计入。
// 128f-⑬:新增 dev-harness/cli-probe-stall.e2e.js(一处带 RUYI_HOME 的 spawn —— 起 serve 子进程;该件第一行已 require
// self-isolate-home),153 -> 154 的来路就是它。action-feedback.browser(128f-⑫)用公共夹具、自己不 spawn,不计入。
// 2026-09-21(toolbox 自动发现):新增 dev-harness/toolbox-discovery.e2e.js(一处带 RUYI_HOME 的 spawn —— 起 serve 子进程;该件第一行已
// require self-isolate-home,登记目录另经 RUYI_TOOLBOX_HOME 指到临时目录,不碰真机 ~/.ruyi-toolbox),154 -> 155 的来路就是它。
// 130(51 号文):composer-voice-stream.browser.e2e 走公共夹具 lib/browser-fixture(工作台由夹具 spawn),自己不 spawn,不计入。
// 134:新增 dev-harness/background-completion.e2e.js(一处带 RUYI_HOME 的 spawn,起 serve 子进程;第一行已 require self-isolate-home),155 -> 156 的来路就是它。
// 133f:新增 dev-harness/asr-warmup.e2e.js(一处带 RUYI_HOME 的 spawn,起 serve 子进程;第一行已 require self-isolate-home,登记目录另经
// RUYI_TOOLBOX_HOME 指到临时目录),156 -> 157 的来路就是它。composer-voice-warmup.browser 走公共夹具、自己不 spawn,不计入。
// 2026-09-22:新增 dev-harness/mermaid-viewer.browser.e2e.js(一处带 RUYI_HOME 的 spawn —— 那一发起服务;
// 无头 Edge 与进程内的 fake provider 都不带 RUYI_HOME,不计入),157 -> 158 的来路就是它。
// 同刀的 mermaid-render.static / 改写后的 thread-commission.static 是纯读文件的静态件,零 spawn。
// 145-W3:新增 dev-harness/engine-env-runtime.e2e.js(两处带 RUYI_HOME 的 spawn —— provider 一台、fake Claude CLI 一台;
// 第一行已 require self-isolate-home;fake-openai 不带 RUYI_HOME,不计入),158 -> 160 的来路就是它。
// 同刀的 engine-env-brief.static 只 require server.js 读纯函数,零 spawn。
// 2026-09-29:新增 dev-harness/subagent-compaction-parity.e2e.js(一处带 RUYI_HOME 的 spawn —— 按阶段起服务,每阶段独立 HOME;
// 第一行已 require self-isolate-home;进程内的 fake provider 不带 RUYI_HOME,不计入),161 -> 162 的来路就是它。
// 58 号批 2 的 anthropic-fake.e2e.js 起一个真工作台(同一个模具:RUYI_HOME + WIN_CLAUDE_WORKBENCH_HOME 指向自己的临时家),162 -> 163。
// hunt2-turnloop:新增 dev-harness/provider-turnloop-hardening.e2e.js(一处带 RUYI_HOME 的 spawn 起服务;第一行已 require
// self-isolate-home;进程内的 fake provider 不带 RUYI_HOME,不计入),163 -> 164。
// perf(GET /api/sessions/:id 条件 GET):新增 dev-harness/session-get-etag.e2e.js(一处带 RUYI_HOME 的 spawn 起服务;第一行已 require
// self-isolate-home;进程内的 fake provider 不带 RUYI_HOME,不计入),164 -> 165。
// 压缩后重取守卫:新增 dev-harness/compaction-refetch-guard.e2e.js(一处带 RUYI_HOME 的 spawn 起服务;第一行已 require
// self-isolate-home;进程内的 fake provider 不带 RUYI_HOME,不计入),165 -> 166。
// 安全审计修复 C:新增 dev-harness/claude-permission-bridge-mode.e2e.js(一处带 RUYI_HOME 的 spawn 起服务 + 临时目录里的假 CLI;
// 第一行已 require self-isolate-home),166 -> 167。
// 回合引擎审计(停止/过期回合):新增 dev-harness/turn-stop-supersede.e2e.js(一处带 RUYI_HOME 的 spawn —— startWorkbench 起两台,
// 各自独立临时家;第一行已 require self-isolate-home;进程内的 fake provider 不带 RUYI_HOME,不计入),167 -> 168。
// 审计 A①/A② 后续(CLI 直挂面):新增 dev-harness/claude-cli-bridged-read-guard.e2e.js(一处带 RUYI_HOME 的 spawn 起服务 +
// 临时目录里的假 CLI;第一行已 require self-isolate-home),168 -> 169。工具分发批:新增 tool-dispatch-hardening.e2e 与 audit-desktop-records.e2e(各起一台带临时 HOME 的工作台),169 -> 171。 工具结果边界(N9/N3):新增 tool-result-bounds.e2e 与 parallel-read-island.e2e(各一处带 RUYI_HOME 的 spawn),171 -> 173。
// 62: port-fallback, server-ownership and steward-read-routing each expose one explicit isolated RUYI_HOME spawn site.
// 65: 212 -> 215 (e2e 206 -> 209): stop/rewind execution and global-health restart each add one isolated server spawn site.
// Privacy 3.1: config-mutate-mcp-parity explicitly isolates RUYI_HOME as well as its legacy alias (+1).
// M0 (f5006d51): five one-off scripts moved byte-for-byte to archive/. This scanner
// covers root *.js only: restoring all five reproduces 221; only v25-smoke.js:64
// contributes a RUYI_HOME spawn (spread process.env), so the active scope is 220.
// The archive remains outside this root scan; isolation predicates are unchanged.
// MCP8: direct220 ->214; ACC(-2), resource-mask(-1), steward-tools(-1), tool-loading(-2) moved to six explicitly scanned authenticated helper calls. No isolation surface was removed.
// WT: scheduled-playbooks, thread-relay, thread-relay-nested each add one canonical isolated server site.
// +1: probe-anthropic-agent-loop.js uses an isolated fixtureChildEnv and synthetic data root.
// +1: credential-vault.e2e launches a staged desktop with an isolated data root.
// 222 -> 221: steward-preroute.e2e left with the target prediction it tested.
// 221 -> 228: the same seven end-to-end files of 2026-12-22 start their own server on an isolated data root.
const RUYI_HOME_SPAWN_SITES = 231; // +1: 4.0 launcher-spaced-path.e2e runs Start-Preview.cmd with a made-up home (it starts a stand-in, no server). // +1: 4.0 live-talk.e2e starts its own server (spread process.env). // +1: 4.0 desktop-probe-nostall.e2e starts its own server on an isolated data root (spread process.env). // +1: 4.0 thread-memory-given.e2e starts its own servers (spread process.env). // +1: 3.4 steward-agreements.e2e starts its own server (spread process.env). // +2: 3.4 steward-long-run.e2e and steward-restart-replay.e2e start their own servers (both spread process.env). // +1: 3.4 desktop-stop-key.e2e starts its own server (spread process.env and fixtureChildEnv). // -2: 3.4 kimi-agent-cli.e2e left with the program it could only drive. // +1: 3.4 provider-gateway.e2e starts its own server (and older versions of it) on an isolated data root. // +1: 3.4 activity-record.e2e starts its own server twice on one isolated data root. // -5: 3.3 removed the tests of the QQ and Feishu bots. // +1: session-search-background.e2e (151 4A) starts its own server twice on one isolated data root (spread process.env). // +1: semantic-unavailable-fallback.e2e (150 S1) starts its own isolated workbench with RUYI_HOME and a temp semantic root. // +1: external-bots-retention.e2e starts its own isolated server with fixtureChildEnv and RUYI_HOME. // +1: credential-vault.e2e uses an isolated DPAPI worker. // +1: external-bot-discovery starts an isolated production service with its own fake official host. // +1: external-bot-setup starts an isolated production service. // +2: external-bots and external-bots-control each spawn their isolated production service. // +1: agent-coordination.e2e starts its workbench with an isolated fixture home. // +1: agent-parent-mailbox.e2e starts an isolated workbench. // 205 -> 207:2026-10 子代理思维链 + 时限:新增 subagent-thinking-continuity.e2e 与 agent-node-limits.e2e(各一处带 RUYI_HOME 起真服务的 spawn 点;browser 件走 lib/browser-fixture 不另计)。204 -> 205:2026-10 第二波安全走查:新增 security-gates-w2.e2e(带 RUYI_HOME 起真服务的 spawn 点)。203 -> 204:安全 B(表面加固)合并。202 -> 203:Anthropic 接入两件新 e2e。201 -> 202:2026-10 合入 fix/mem-scope。199 -> 201:2026-10 走查「记忆 B」:新增 memory-recall-injection.e2e 与 memory-subagent.e2e。198 -> 199:2026-10 子代理 Retry-After e2e。197 -> 198:2026-10 走查 W1 存储批:新增 store-walkthrough-w1.e2e(带 RUYI_HOME 起真服务的 spawn 点)。195 -> 197:2026-10 走查合并:新增 preflight-relative-write.e2e 与 file-text-encoding.e2e。194 -> 195:2026-10 走查合并:新增 settings-wave1.browser 与 provider-no-model-locale.e2e。192 -> 194:2026-10 新增 agent-wake.e2e 与 provider-compact-recall.e2e(各一个带 RUYI_HOME 起真服务的 spawn 点)。190 -> 192:2026-10 合并 master(PR #43):agent-workflow-claude-engine.e2e 新增 (D) 权限档、(R) 命令行阶梯两段各一个 spawn 点(master 上 182 -> 184)。189 -> 190:2026-10 61-C2 新增 session-scratchpad.e2e(带 RUYI_HOME 起真服务的 spawn 点)。188 -> 189:2026-10 61-C1 新增 playbook-skill-tools.e2e(带 RUYI_HOME 起真服务的 spawn 点)。187 -> 188:2026-10 61-C3 新增 memory-batch-proposal.e2e(与 61-C4 checkpoint-visibility.e2e 各 +1,合并后叠加)。186 -> 187:2026-10 新增 checkpoint-visibility.e2e(带 RUYI_HOME 起真服务的 spawn 点)。185 -> 186:2026-10 新增 harness-friction.e2e(带 RUYI_HOME 起真服务的 spawn 点)。182 -> 185:2026-10 新增 acc-capability-gates.e2e(带 RUYI_HOME 起真服务 ×2 与 MCP 子进程 ×1 的 spawn 点)。181 -> 182:2026-10 新增 tool-invoke-promote.e2e(带 RUYI_HOME 起真服务的 spawn 点)。180 -> 181:2026-10 新增 steward-viewing-gate.e2e(带 RUYI_HOME 起真服务的 spawn 点)。179 -> 180:59 号文 §6 新增 voice-learn.e2e(带 RUYI_HOME 起真服务的 spawn 点)。178 -> 179:59 号文新增 voice-lexicon.e2e(带 RUYI_HOME 起真服务的 spawn 点)。177 -> 178:新增 tool-audit-r2-meta.e2e(带 RUYI_HOME 起真服务的 spawn 点)。176 -> 177:新增 steward-continue-unfinished.e2e 的 spawn 点。173 -> 176:新增 observation-recall-snapshot-cap.e2e 与 responses-websearch-inline.e2e 里带 RUYI_HOME 的 spawn 点
const SCANNED_LIB_FIXTURES = ['lib/browser-fixture.js', 'lib/internal-mcp-fixture.js'];
const MCP_HOME_HELPER_SITES = 6;
const MCP_HOME_HELPERS = ['spawnInternalMcpHost', 'spawnAuthenticatedMcp', 'spawnMcpWithOwnedHost'];
function hasOwnedMcpImport(source, name) {
  const owners = [];
  for (const match of source.matchAll(/\{([^{}]+)\}\s*=\s*require\(['"]([^'"]+)['"]\)/g)) {
    if (match[1].split(',').map(value => value.trim()).includes(name)) owners.push(match[2]);
  }
  return owners.length === 1 && owners[0] === './lib/internal-mcp-fixture' && !new RegExp('function\\s+' + name + '\\s*\\(').test(source);
}
const RUYI_HOME_SPAWN_FLOOR = 100;   // 扫描器还能"看见东西"的下限,防正则失效后静默全绿

const SPAWN_CALL = /\.(spawn|spawnSync|execFile|execFileSync|exec|fork)\s*\(/g;

// 取一个调用点从 '(' 到配对 ')' 的整段实参文本(带字符串态,防括号出现在字面量里)。
function argsTextAt(src, callIndex, openParen) {
  let i = openParen + 1;
  let depth = 1;
  let inStr = null;
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (inStr) {
      if (c === '\\') { i += 2; continue; }
      if (c === inStr) inStr = null;
    } else if (c === '"' || c === "'" || c === '`') inStr = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    i++;
  }
  return src.slice(openParen + 1, i - 1);
}

// A narrow source contract for the canonical helper spelling used by these
// fixtures, not an arbitrary JavaScript authority/scope analyzer.
// Only this CommonJS header spelling is supported. Reject unsupported syntax
// before the import rather than infer general JavaScript scope or authority.
function canonicalImportAtTopLevel(source, at) {
  const stack = [];
  for (let i = 0; i < at;) {
    const c = source[i], next = source[i + 1];
    if (c === "'" || c === '"') {
      const quote = c; let closed = false; i++;
      while (i < at) {
        if (source.charCodeAt(i) === 92) { i += 2; continue; }
        if (source[i++] === quote) { closed = true; break; }
      }
      if (!closed || i > at) return false;
      continue;
    }
    if (c === '/' && next === '/') {
      const end = source.indexOf(String.fromCharCode(10), i + 2);
      if (end < 0 || end >= at) return false;
      i = end + 1; continue;
    }
    if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      if (end < 0 || end + 2 > at) return false;
      i = end + 2; continue;
    }
    // Templates and non-comment slash forms are outside the supported header.
    if (c === String.fromCharCode(96) || c === '/') return false;
    if ('({['.includes(c)) stack.push(c);
    else if (')}]'.includes(c) && stack.pop() !== { ')': '(', '}': '{', ']': '[' }[c]) return false;
    i++;
  }
  return stack.length === 0;
}
function hasCanonicalFixtureEnv(source, args) {
  const bindings=[...source.matchAll(/^[ \t]*const[ \t]+\{([^{}]+)\}[ \t]*=[ \t]*require\(['"]([^'"]+)['"]\)[ \t]*;[ \t]*\r?$/gm)]
    .filter(match=>match[1].split(',').map(value=>value.trim()).includes('fixtureChildEnv'));
  if(bindings.length!==1||!/^\.\/lib\/fixture-home(?:\.js)?$/.test(bindings[0][2]))return false;
  if(!canonicalImportAtTopLevel(source,bindings[0].index))return false;
  const rest=source.replace(bindings[0][0],'');
  if(/\b(?:function|class)\s+fixtureChildEnv\b|\bfixtureChildEnv\s*=|\b(?:function\b[^\n(]*\([^)]*\bfixtureChildEnv\b|\([^)]*\bfixtureChildEnv\b[^)]*\)\s*=>)/.test(rest))return false;
  if((args.match(/\benv\s*:/g)||[]).length!==1)return false;
  const block=bracedBlock(args,'env:');if(!block)return false;
  const body=block.slice(block.indexOf('{')+1,-1),call=/^\s*\.\.\.fixtureChildEnv\(\)\s*,/.exec(body);if(!call)return false;
  const tail=body.slice(call[0].length).replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g,'STRING');
  const fields=tail.split(',').map(value=>value.trim()).filter(Boolean);
  if(!fields.length||!fields.every(value=>/^[A-Z][A-Z0-9_]*\s*:\s*(?:[A-Za-z_$][\w$]*|\d+)$/.test(value)))return false;
  const names=fields.map(value=>value.split(':')[0].trim());
  return names.includes('RUYI_HOME')&&!names.some(key=>/^(?:USERPROFILE|HOME|APPDATA|LOCALAPPDATA|HOMEDRIVE|HOMEPATH|RUYI_REAL_HOME)$/.test(key));
}
function spawnHomeIsolated(source,args) {
  if(/\b(?:USERPROFILE|HOME)\s*:\s*process\.env\.RUYI_REAL_HOME\b/.test(args))return false;
  // Keep the pre-existing inherited-env branch. The new helper-only spelling
  // cannot acquire that branch by adding a raw spread after the helper.
  const helper=args.search(/\bfixtureChildEnv\s*\(/),inherited=args.indexOf('...process.env');
  if(helper>=0&&!(inherited>=0&&inherited<helper))return hasCanonicalFixtureEnv(source,args);
  return /\.\.\.process\.env/.test(args);
}

const canonicalImport="const { fixtureChildEnv } = require('./lib/fixture-home');";
const canonicalArgs="node, [], { env: { ...fixtureChildEnv(), RUYI_HOME: data, WIN_CLAUDE_WORKBENCH_HOME: data, WCW_TEST_NO_NET_ANCHORS: '1' } }";
for(const[label,source,args,expected]of[
  ['owned complete helper',canonicalImport,canonicalArgs,true],
  ['quoted fake import','const note = '+JSON.stringify(canonicalImport)+';',canonicalArgs,false],
  ['line-comment fake import','// '+canonicalImport,canonicalArgs,false],
  ['block-comment fake import','/*\n'+canonicalImport+'\n*/',canonicalArgs,false],
  ['template fake import','const note = '+String.fromCharCode(96)+canonicalImport+String.fromCharCode(96)+';',canonicalArgs,false],
  ['multiline template fake import','const note = '+String.fromCharCode(96)+'\n'+canonicalImport+'\n'+String.fromCharCode(96)+';',canonicalArgs,false],
  ['nested scope fake import','function start() {\n'+canonicalImport+'\n}',canonicalArgs,false],
  ['nested brackets fake import','[\n'+canonicalImport+'\n]',canonicalArgs,false],
  ['unsupported slash header','const pattern = /safe/;\n'+canonicalImport,canonicalArgs,false],
  ['real import after complete comments','/* header */\n// header\n'+canonicalImport,canonicalArgs,true],
  ['foreign import',canonicalImport.replace('./lib/fixture-home','./other'),canonicalArgs,false],
  ['same-name function',canonicalImport+' function fixtureChildEnv() {}',canonicalArgs,false],
  ['same-name reassignment',canonicalImport+' fixtureChildEnv = fake;',canonicalArgs,false],
  ['shadowed parameter',canonicalImport+' function start(fixtureChildEnv) {}',canonicalArgs,false],
  ['helper text outside env',canonicalImport,"node, [], { note: '...fixtureChildEnv()', env: { RUYI_HOME: data } }",false],
  ['raw env reintroduced',canonicalImport,canonicalArgs.replace('RUYI_HOME: data','...process.env, RUYI_HOME: data'),false],
  ['uppercase home overridden',canonicalImport,canonicalArgs.replace('RUYI_HOME: data','HOME: real, RUYI_HOME: data'),false],
  ['casefold home alias',canonicalImport,canonicalArgs.replace('RUYI_HOME: data','home: real, RUYI_HOME: data'),false],
  ['helper arguments unsupported',canonicalImport,canonicalArgs.replace('fixtureChildEnv()','fixtureChildEnv({ baseEnv: fake })'),false],
  ['explicit real home in legacy env','',"node, [], {env:{...process.env, RUYI_HOME:data, HOME:process.env.RUYI_REAL_HOME}}",false],
])ok(spawnHomeIsolated(source,args)===expected,'canonical fixture env: '+label);

function canonicalHelperOwnsHomes(source) {
  const declaration=functionBlock(source,'fixtureChildEnv');if(!declaration)return false;
  const create=vm.runInNewContext(declaration+'\nfixtureChildEnv',{
    process:{env:{USERPROFILE:'REAL',HOME:'REAL',LOCALAPPDATA:'REAL',APPDATA:'REAL',SAFE:'kept'}},
    fixtureHomeDir:()=>'/fixture/home',fixtureHomeDirPerTest:()=>'/fixture/per-test',
    fakeAppDataDirs:()=>({local:'/fixture/local',roaming:'/fixture/roaming'}),REAL_HOME:'/real',
  });
  const env=create();return env.USERPROFILE==='/fixture/home'&&env.HOME==='/fixture/home'
    &&env.LOCALAPPDATA==='/fixture/local'&&env.APPDATA==='/fixture/roaming'&&env.SAFE==='kept';
}
const canonicalHomeSource=fs.readFileSync(path.join(HARNESS,'lib/fixture-home.js'),'utf8');
ok(canonicalHelperOwnsHomes(canonicalHomeSource),'canonical helper actual function supplies all four isolated home/AppData fields');
const lostHome=canonicalHomeSource.replace('USERPROFILE: home, HOME: home,','USERPROFILE: base.USERPROFILE, HOME: base.HOME,');
ok(lostHome!==canonicalHomeSource&&!canonicalHelperOwnsHomes(lostHome),'canonical helper cannot retain inherited real HOME/USERPROFILE');

function scanRuyiHomeSpawnSites() {
  const sites = [];
  // 本件自己不进判据:探针必须【故意】构造"数据家设了、家目录没隔离"的 env 去打守卫
  // (经 PROBE_SPEC 字符串传下去),它是判据的测试者,不是判据的对象。
  const SELF = path.basename(__filename);
  for (const file of [...fs.readdirSync(HARNESS).filter(f => f.endsWith('.js') && f !== SELF).sort(), ...SCANNED_LIB_FIXTURES]) {
    const src = fs.readFileSync(path.join(HARNESS, file), 'utf8');
    let m;
    SPAWN_CALL.lastIndex = 0;
    while ((m = SPAWN_CALL.exec(src))) {
      const openParen = src.indexOf('(', m.index + m[0].length - 1);
      const args = argsTextAt(src, m.index, openParen);
      if (!/RUYI_HOME/.test(args)) continue;
      sites.push({
        file,
        line: src.slice(0, m.index).split('\n').length,
        method: m[1],
        spread: /\.\.\.process\.env/.test(args),
        isolated: spawnHomeIsolated(src,args),
      });
    }
  }
  return sites;
}

const helperSites = [];
for (const file of fs.readdirSync(HARNESS).filter(file => file.endsWith('.js') && file !== path.basename(__filename))) {
  const source = fs.readFileSync(path.join(HARNESS, file), 'utf8');
  for (const match of source.matchAll(/\b(spawnInternalMcpHost|spawnAuthenticatedMcp|spawnMcpWithOwnedHost)\s*\(/g)) {
    const args = argsTextAt(source, match.index, source.indexOf('(', match.index));
    if (!/RUYI_HOME/.test(args)) continue;
    helperSites.push({ file, imported: hasOwnedMcpImport(source, match[1]), spread: /\.\.\.process\.env/.test(args), isolatedParent: /require\(['"]\.\/lib\/self-isolate-home(?:\.js)?['"]\)/.test(source) });
  }
}
ok(helperSites.length === MCP_HOME_HELPER_SITES, 'MCP helper isolation sites: ' + helperSites.length + ' == ' + MCP_HOME_HELPER_SITES);
ok(helperSites.every(site => site.imported && site.spread && site.isolatedParent), 'MCP helper calls retain real imported owner, process.env and isolated parent home');
for (const [label, source, expected] of [
  ['real helper import', "const { spawnInternalMcpHost } = require('./lib/internal-mcp-fixture');", true],
  ['same name without import', 'function spawnInternalMcpHost() {}', false],
  ['mixed foreign binding', "const { spawnInternalMcpHost } = require('./lib/internal-mcp-fixture'); const { spawnInternalMcpHost } = require('./other');", false],
]) ok(hasOwnedMcpImport(source, 'spawnInternalMcpHost') === expected, 'MCP helper authority: ' + label);
const mcpHelperSource = fs.readFileSync(path.join(HARNESS, 'lib/internal-mcp-fixture.js'), 'utf8');
function mcpHelperPreservesEnv(source) {
  const host = functionBlock(source, 'spawnInternalMcpHost');
  const proxy = functionBlock(source, 'spawnAuthenticatedMcp');
  const main = functionBlock(source, 'hostMain');
  const cli = bracedBlock(source, "if (role === '--cli')");
  return /\.\.\.options,/.test(host) && /\.\.\.options,/.test(proxy)
    && /env: process\.env/.test(cli) && /env: \{ \.\.\.process\.env, \.\.\.message\.env,/.test(main);
}
ok(mcpHelperPreservesEnv(mcpHelperSource), 'MCP helper preserves supplied env and inherited isolated home in actual child spawns');
for (const name of ['spawnInternalMcpHost', 'spawnAuthenticatedMcp', 'hostMain']) {
  const owned = functionBlock(mcpHelperSource, name);
  const changed = name === 'hostMain' ? owned.replace('...process.env, ...message.env,', '...message.env,') : owned.replace('...options,', '');
  const negative = mcpHelperSource.replace(owned, changed) + "\nfunction unrelated() { const x = { ...options, env: { ...process.env, ...message.env, } }; }";
  ok(owned.length > 0 && changed !== owned && !mcpHelperPreservesEnv(negative), 'MCP helper local env removal rejects despite unrelated text: ' + name);
}

const sites = scanRuyiHomeSpawnSites();
const offenders = sites.filter(s => !s.isolated);
const e2eOnly = sites.filter(s => s.file.endsWith('.e2e.js'));

ok(sites.length >= RUYI_HOME_SPAWN_FLOOR,
  `静态扫〔带 RUYI_HOME 的 spawn-family 调用〕扫到了东西(${sites.length} 处 >= 下限 ${RUYI_HOME_SPAWN_FLOOR})`);
ok(sites.length === RUYI_HOME_SPAWN_SITES,
  `件数锁定:${sites.length} 处 == 常量 ${RUYI_HOME_SPAWN_SITES}(新增/删除夹具后请同步常量并注明来路;` +
  `其中 *.e2e.js 内 ${e2eOnly.length} 处)`);
ok(offenders.length === 0,
  '每一处都继承隔离 process.env 或完整可信 fixtureChildEnv()，不以原始 env 覆盖 helper 隔离' +
  (offenders.length ? ' → 违规:' + JSON.stringify(offenders.map(o => o.file + ':' + o.line + '(' + o.method + ')')) : ''));

// ── ② 接线锁 ──────────────────────────────────────────────────────────────────────────
const guardSrc = fs.readFileSync(path.join(HARNESS, 'lib', 'fixture-home-guard.js'), 'utf8');
for (const method of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) {
  ok(new RegExp(`'${method}'`).test(guardSrc), `守卫覆盖 child_process.${method}`);
}
const homeSrc = fs.readFileSync(path.join(HARNESS, 'lib', 'fixture-home.js'), 'utf8');
ok(/RUYI_REAL_HOME/.test(homeSrc), '判据源从 RUYI_REAL_HOME 取真机家(run-all 注入后夹具看不见真机家)');
const runAllSrc = fs.readFileSync(path.join(HARNESS, 'run-all.js'), 'utf8');
ok(/require\('\.\/lib\/fixture-home'\)/.test(runAllSrc), 'run-all 引入了判据源 lib/fixture-home');
// 122 波 §2.7:run-all 的 spawn 处改用 fixtureChildEnv({ perTest: true })(每件独立临时家,
// 不再整轮共用),字面调用形态从 `env: fixtureChildEnv()` 变成解构 `fixtureChildEnv({ perTest: true })`
// —— 锁改成钉"确实用了 perTest 形态"这件事本身,而不是钉旧写法的字面文本(32 号文 §4 纪律5)。
ok(/fixtureChildEnv\(\{\s*perTest:\s*true\s*\}\)/.test(runAllSrc), 'run-all 给夹具子进程按【每件独立】注入临时家(fixtureChildEnv({ perTest: true }))');
ok(/'--require', FIXTURE_GUARD/.test(runAllSrc), 'run-all 以 --require 把守卫装进每件夹具');
ok(!/NODE_OPTIONS[\s\S]{0,80}fixture-home-guard/.test(runAllSrc),
  '反向:NODE_OPTIONS 那套没被误用(它吃引号/反斜杠,本仓路径含空格必挂)');

// ── ③ 行为探针:4 个真子进程 ───────────────────────────────────────────────────────────
// 探针本体写进临时目录(不落进 dev-harness,免得污染检出):它按 PROBE_SPEC 组装 env,
// 再 spawn 一个真孙进程 —— 守卫要么放过,要么在【探针进程里】当场红退出。
const PROBE_SPAWNER = [
  "'use strict';",
  "const cp = require('child_process');",
  'const spec = JSON.parse(process.env.PROBE_SPEC);',
  'const env = spec.spread ? { ...process.env, ...spec.overrides } : { ...spec.overrides };',
  "const r = cp.spawnSync(process.execPath, ['-e', '0'], { env, windowsHide: true });",
  "if (r.status !== 0) { process.stderr.write('probe 内部 spawn 失败 status=' + r.status + '\\n'); process.exit(9); }",
  "process.stdout.write('PROBE_ALLOWED\\n');",
  'process.exit(0);',
].join('\n');

const probeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-fixture-home-probe-'));
const spawnerPath = path.join(probeRoot, 'probe-spawner.js');
const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-fixture-home-fake-'));
const { GUARD_FILE, REAL_HOME, isRealHome } = require('./lib/fixture-home');

function runProbe(spec) {
  const r = cp.spawnSync(process.execPath, ['--require', GUARD_FILE, spawnerPath], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
    // 探针自己的 env 绝不许带「数据家」变量:否则守卫会在【本件进程】里先红掉(本件也由 run-all 装守卫)。
    env: { ...process.env, PROBE_SPEC: JSON.stringify(spec) },
  });
  return { status: r.status, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

try {
  fs.writeFileSync(spawnerPath, PROBE_SPAWNER + '\n');

  // 探针 1(绿):数据家与家目录一起隔离 —— spawn-family 的标准形状,必须放行。
  const p1 = runProbe({ spread: true, overrides: { RUYI_HOME: fakeHome, USERPROFILE: fakeHome, HOME: fakeHome } });
  ok(p1.status === 0 && /PROBE_ALLOWED/.test(p1.out),
    `探针①(绿)带 RUYI_HOME 且家目录同指临时家 -> 放行(status=${p1.status})` +
    (p1.status === 0 ? '' : ' err=' + p1.err.split('\n').filter(Boolean).slice(0, 3).join(' | ')));

  // 探针 2(红):守的正是本债的形状 —— 只设数据家、家目录没隔离(env 没 spread process.env)。
  const p2 = runProbe({ spread: false, overrides: { RUYI_HOME: fakeHome } });
  ok(p2.status === 1 && /夹具 HOME 守卫红/.test(p2.err) && /USERPROFILE 没设/.test(p2.err),
    `探针②(红)不 spread process.env -> 守卫当场红退出(status=${p2.status})`);

  // 探针 3(红):家目录被显式写死成真机家 —— 隔离了又自己指回去,同样是真读真写。
  const p3 = runProbe({ spread: true, overrides: { RUYI_HOME: fakeHome, USERPROFILE: REAL_HOME, HOME: fakeHome } });
  ok(p3.status === 1 && /夹具 HOME 守卫红/.test(p3.err) && /USERPROFILE 就是真机家/.test(p3.err),
    `探针③(红)USERPROFILE 指向真机家 ${REAL_HOME} -> 守卫当场红退出(status=${p3.status})`);

  // 探针 4(绿):不带 RUYI_HOME 的子进程根本不进判据 —— 守卫不许把无关调用也拦下来。
  const p4 = runProbe({ spread: false, overrides: { PATH: process.env.PATH || '' } });
  ok(p4.status === 0 && /PROBE_ALLOWED/.test(p4.out),
    `探针④(绿)不带 RUYI_HOME 的子进程照常放行(status=${p4.status})`);

  // 自我一致性:本件自己算出来的"真机家"必须不是临时家(否则说明本件也被注入了假家,判据失效)。
  ok(!!REAL_HOME && !REAL_HOME.startsWith(probeRoot.toLowerCase()) && !isRealHome(fakeHome),
    `本件语境自洽:真机家 ${REAL_HOME} 与探针临时家不同`);
} finally {
  try { fs.rmSync(probeRoot, { recursive: true, force: true }); } catch { /* 回收不了就算了 */ }
  try { fs.rmSync(fakeHome, { recursive: true, force: true }); } catch { /* 同上 */ }
}

// ── 125 治抖（40 号文 §8.4 ⓪）：开浏览器的夹具必须收尸 ──────────────────────────────────
// 117q 那次普查逮到 10 件漏调 stopRuyiTestBrowsers,补完就散了 —— 没留锁。于是 dom-screenshot
// 一直漏着（它走 spawnSync,「回来了就没了」的直觉是错的:Chromium 的 renderer/GPU/crashpad 活过
// 父进程），而它恰恰就是那件老抖的、症状是「截图这一步没成」的件。断头 Edge 攒起来把冷启动从 4 s
// 拖到 86 s 是有记录的老账。本锁按机械判据钉住:凡是自己开浏览器的夹具(命令行里有
// --user-data-dir),就必须调 stopRuyiTestBrowsers。
{
  const harnessDir = __dirname;
  // 静态件按定义不开进程（它们只读文件），本件自己就是其中之一 —— 不剔掉的话，它因为注释里写着
  // `--user-data-dir` 而把自己算成「开了浏览器却没收尸」（第一版实测就是这么自己红的）。
  const files = fs.readdirSync(harnessDir).filter(name => name.endsWith('.e2e.js') && !name.includes('.static.'));
  const owners = [];
  const missing = [];
  for (const name of files) {
    const text = fs.readFileSync(path.join(harnessDir, name), 'utf8');
    if (!text.includes('--user-data-dir')) continue;
    owners.push(name);
    // 判【调用】而不是「这几个字出现过」:第一版写成 includes(名字),把它改名成 XXX 之后锁照样绿
    // —— 反向当场逮到这把松锁(本会话第三次同一族:锁要钉行为,不钉字符串出现过)。
    if (!/\bstopRuyiTestBrowsers\s*\(/.test(text)) missing.push(name);
  }
  ok(owners.length >= 15, `开浏览器的夹具扫得到（实得 ${owners.length} 件；扫不到 = 本条静默失效）`);
  ok(missing.length === 0, `每一件都收尸（stopRuyiTestBrowsers）—— 漏的会攒断头 Edge，把后面所有件的冷启动拖慢${missing.length ? '；实得漏了：' + missing.join('、') : ''}`);
  // 128d：用公共夹具的件，浏览器由 lib/browser-fixture 起、由它的 close() 收（close 里调 stopRuyiTestBrowsers(profile)）。
  // 同一条判据换个落点：夹具自己真的调收尸器；每个用它的件都 await 过某个 .close(（放在 finally 里是各件的写法，这里钉「调了」）。
  const fixtureSrc = fs.readFileSync(path.join(harnessDir, 'lib', 'browser-fixture.js'), 'utf8');
  ok(/\bstopRuyiTestBrowsers\s*\(\s*profile\s*\)/.test(fixtureSrc) && /\bkillTree\(fx\.browser\)/.test(fixtureSrc),
    '公共夹具 lib/browser-fixture 的 close() 收浏览器（killTree ＋ 按本件 profile 收尸）');
  // Only every occurrence being an exact named CDP transport import exempts an owner.
  function isCdpTransportOnly(source) {
    const calls = [...source.matchAll(/require\(['"]\.\/lib\/browser-fixture['"]\)/g)];
    const imports = [...source.matchAll(/\{([^{}]+)\}\s*=\s*(require\(['"]\.\/lib\/browser-fixture['"]\))/g)];
    const transportCalls = new Set(imports.filter(match => match[1].split(',').map(name => name.trim()).every(name => ['CdpClient', 'waitForTarget'].includes(name))).map(match => match.index + match[0].lastIndexOf(match[2])));
    return calls.length > 0 && calls.every(match => transportCalls.has(match.index));
  }
  for (const [label, source, expected] of [
    ['CDP-only named import', "const { CdpClient, waitForTarget } = require('./lib/browser-fixture');", true],
    ['lifecycle named import', "const { startBrowserFixture } = require('./lib/browser-fixture');", false],
    ['later lifecycle import', "const { CdpClient } = require('./lib/browser-fixture'); const { startBrowserFixture } = require('./lib/browser-fixture');", false],
    ['namespace import', "const fixture = require('./lib/browser-fixture');", false],
  ]) ok(isCdpTransportOnly(source) === expected, 'browser fixture discovery: ' + label);
  const fixtureUsers = files.filter(name => {
    const source = fs.readFileSync(path.join(harnessDir, name), 'utf8');
    return /require\(['"]\.\/lib\/browser-fixture['"]\)/.test(source) && !isCdpTransportOnly(source);
  });
  const unclosed = fixtureUsers.filter(name => !/\bawait\s+\w+\.close\(/.test(fs.readFileSync(path.join(harnessDir, name), 'utf8')));
  ok(fixtureUsers.length >= 4, `用公共夹具的件扫得到（实得 ${fixtureUsers.length} 件）`);
  ok(unclosed.length === 0, `每一件用公共夹具的都 await 过 .close()${unclosed.length ? '；实得漏了：' + unclosed.join('、') : ''}`);
}

// ── 125 治抖（43 号文 §3）：自己算 P95 的夹具必须排进独占桶 ────────────────────────────
// run-all 的 PARALLEL_EXCLUSIVE 是逐件按事故补起来的，16 个成员全是真浏览器件 —— 于是两件
// 【自己算百分位】的墙钟性能门一直漏在并行桶里，而 2026-09-15 那轮全量唯二上榜的就是它们：
// mission-index-scale 的「(e) 详情冷P95≤800ms」红在 1101 ms（空闲单跑 617／535／538，同件的
// 低配×2 判据在那一跑里是绿的 —— 产品没退化，是闸在负载下量不准）；ec-d-performance 首跑
// 连 CDP 都没挂上。判据取机械形状：**文件里出现 percentile 调用**（实得 2 件，零误报）。
// 宁可宽一点：万一某件只是提了一嘴，代价也只是多排进独占桶（墙钟），不会误判对错。
// 与上一条同一个教训 —— 补完要留锁，不然下一个漏网的还是这么漏。
{
  const runAll = fs.readFileSync(path.join(HARNESS, 'run-all.js'), 'utf8');
  const block = /const PARALLEL_EXCLUSIVE = new Set\(\[([\s\S]*?)\]\);/.exec(runAll);
  ok(Boolean(block), 'run-all 的 PARALLEL_EXCLUSIVE 名单扫得到（扫不到 = 本条静默失效）');
  const listed = new Set(block ? [...block[1].matchAll(/'([^']+\.e2e\.js)'/g)].map(m => m[1]) : []);
  const timed = [];
  const notExclusive = [];
  for (const name of fs.readdirSync(HARNESS).filter(n => n.endsWith('.e2e.js') && !n.includes('.static.'))) {
    if (!/percentile\w*\s*\(/.test(fs.readFileSync(path.join(HARNESS, name), 'utf8'))) continue;
    timed.push(name);
    if (!listed.has(name)) notExclusive.push(name);
  }
  ok(timed.length >= 2, `自己算 P95 的夹具扫得到（实得 ${timed.length} 件；扫不到 = 本条静默失效）`);
  ok(notExclusive.length === 0, `每一件都排进独占桶 —— 墙钟判据在并行桶里量的是调度噪声，不是产品${notExclusive.length ? '；实得漏了：' + notExclusive.join('、') : ''}`);

  // 同一把锁的第二条判据（第三批）：**一次性启动浏览器**的夹具也必须进独占桶。
  // 判据形状：spawnSync ＋（`--dump-dom` 或 `--screenshot=`）—— 这类件把【启动结果本身】当断言，
  // 没有 CDP 那条「连不上就重连」的重试面。连着两轮全量里唯一的红/flaky 都出自这 2 件，退出码
  // 一模一样(-1)，分别单跑全绿。实得 2 件、零误报。
  const oneShot = [];
  const oneShotMissing = [];
  for (const name of fs.readdirSync(HARNESS).filter(n => n.endsWith('.e2e.js') && !n.includes('.static.'))) {
    const text = fs.readFileSync(path.join(HARNESS, name), 'utf8');
    if (!/\bspawnSync\s*\(/.test(text)) continue;
    if (!/'--dump-dom'|--screenshot=/.test(text)) continue;
    oneShot.push(name);
    if (!listed.has(name)) oneShotMissing.push(name);
  }
  // 79: dom-screenshot migrated to browser-fixture; dom-smoke is the sole direct one-shot owner.
  ok(oneShot.length === 1 && oneShot[0] === 'dom-smoke.e2e.js', `一次性启动浏览器清册为 dom-smoke 一件（实得 ${oneShot.join('、')}）`);
  ok(oneShotMissing.length === 0, `每一件都排进独占桶 —— 把启动结果当断言的件对启动期抢占最敏感${oneShotMissing.length ? '；实得漏了：' + oneShotMissing.join('、') : ''}`);

  // 同一把锁的第三条判据（107-F5，46 号文 §5 ⓪；42 号文 §5-undecies 留给 107 的那件）：**断言里写死了墙钟上界**的件。
  // 形状由 lib/wallclock-window-scan.js 机械认（头注写全了：量＝时钟减法得来的时长，界＝不含任何量出来的值；
  // 下界不算，负载只会把耗时拉长）。每一处必须二选一：
  //   · 所在文件进独占桶 —— 墙钟【本身就是被测量】的件（性能预算、产品节拍：perf、boot-listen-budget、event-stream、
  //     steward-board，以及桶里原有那批）；
  //   · 就地写 `墙钟上界豁免：<理由>` 注释（断言那一行，或紧挨着它上面的注释行）—— 防挂死的宽上界、或墙钟只是
  //     读数而真判据是次序的。理由里写清「正常实得多少、界多少、失败形态是多长」，别只写「够宽」。
  // 墙钟只是代理的紧界（perm-v2 ④、thread-arbiter ④）不走豁免，已改判因果／次序（见各件注释）。
  // 反过来也锁：豁免注释必须挂在一处真被扫到的断言上 —— 断言改掉之后留下的孤儿豁免当场红，免得一句旧理由
  // 替一条新的紧界背书。
  const { scanWallclockWindows } = require('./lib/wallclock-window-scan');
  // 件数锁定（与本文件 ① 同一个做法：扫到的【文件】数钉成常量，增删要改常量并写来路）。
  // 107-F5 首钉：扫描器首跑实得 22 件 43 处；perm-v2 ④ 改判因果后该件不再有这个形状 → 21 件 42 处。
  // thread-arbiter ④ 改判次序后仍是「时间戳差 < TURN_MS」的形状（与 ① 同形），所以仍计入、就地豁免。
  // 其中 11 件（15 处）就地豁免，10 件（27 处）所在文件在独占桶。
  // 128f-③ +1 件：desktop-probe-status（P1 /api/status、P3 /health 两处就地豁免 —— 界取测试口延时的一半，反向实得 ≥ 5.4 s）→ 22。
  // 128f-⑬ +1 件：cli-probe-stall（C2 /api/status、C2b /health 两处就地豁免 —— 判的就是「没被同步探测钉住」，钉住时 ≥ 3 s）→ 24。
  // 133f +2 件：asr-warmup（C2 一处就地豁免 —— 热路径 13–15 ms 对界 800 ms）、composer-voice-warmup.browser（B1b／B11／C2／I3 四处就地豁免 ——
  // 界都取「一次完整加载」量级，失败形态是没走闸、多等一整个加载）→ 26。
  // 137 W1 +1 件：agent-mode-v2（G 段「显式停止能中断在跑的长命令」一处就地豁免 —— 界 20 s，失败形态是等满 60 s 长命令）→ 27。
  // C18 +1 件:scheduler(E 组新断言「fastElapsedMs < SLOWTURN_MS」一处就地豁免 —— 界取慢任务人为延迟的整段
  // 3000ms,判的是「同拍里排在慢任务后面的任务不再被它拖到界满」,不是量噪声)→ 28。
  // 回合引擎审计 +1 件:turn-stop-supersede(A2 / C2「停止到结果」两处就地豁免 —— 修后实得几十 ms,界 3000 ms;失败形态是等满
  // 不可中断工具的超时 / 摘要慢回的整段)→ 29。
  // 2026-10 +1 件:steward-viewing-gate(W2「待决产生到进收件箱」一处就地豁免 —— 实得 ~450 ms,界 8000 ms;失败形态是
  // 等满 120 s 的轮询间隔,与调度噪声差两个数量级)→ 30。
  // 2026-10 子代理时限 +1 件:agent-node-limits(env 缝把分钟缩成秒,断言里有 5 处秒级上界:等待窗 / 硬上限 / 宽限 / 空闲 —— 判的就是各层时限在哪一刻动手,
  // 整件进独占桶,不走就地豁免)→ 31。
  // 152 L1 adds the send-preflight deadline in memory-preflight-snapshot; the runner measures it exclusively.
  // 3.1 +1 件:playbooks-nonblocking(N1「闸门关着时清单秒回」一处就地豁免 —— 界 4 s 取桥接扫描总时限 8 s 的一半,修后实得几百毫秒,
  // 反向(路由照旧等冷探测)实得 ≥ 10 s)→ 35。
  // 3.1 HyperLink measures steer and revocation latency in the exclusive bucket.
  // 4.0 +1 件:claude-read-only(N「没确认也开工」、T「说完了就收场」三处就地豁免 —— 都是防挂死的宽上界)
  const WALLCLOCK_OWNER_FILES = 40; // +1: 4.0 live-talk.e2e, how long a recognizer that hangs is waited for. +1: desktop-probe-nostall (2027-01-01) 两处就地豁免:判的是「没被同步起进程钉住」「没有重新等一趟查找」,不是处理速度。 // +1: desktop-close (2026-12-22) 量的是「关窗之后进程真的退出」的上界,不是处理速度。 // +1: session-search-background (151 4A) 三处就地豁免:首发不建、首发不付整片、后台 60 s 验收界。 +1: media HTTP lifecycle checks a fixed product expiry value, not processing speed.   // 128f-⑪ 新件 steward-deferred-permission(判的就是超时窗口 20 s 对 45 s,两处就地豁免)
  const EXEMPT_MARK = /墙钟上界豁免[：:]\s*(\S.{11,})/;
  const owners = [];
  const unclassified = [];
  const orphanExemptions = [];
  let siteCount = 0;
  for (const name of fs.readdirSync(HARNESS).filter(n => n.endsWith('.e2e.js') && !n.includes('.static.')).sort()) {
    const text = fs.readFileSync(path.join(HARNESS, name), 'utf8');
    const lines = text.split('\n');
    const sites = scanWallclockWindows(text);
    // 豁免注释的挂载窗：断言调用那一行本身，以及紧挨着它上面、连续的纯注释行（空行即断）。
    const attached = new Set();
    const exemptionAt = line => {
      const found = [];
      if (EXEMPT_MARK.test(lines[line - 1] || '')) found.push(line);
      for (let k = line - 1; k >= 1; k--) {
        const raw = lines[k - 1] || '';
        if (!/^\s*\/\//.test(raw)) break;
        if (EXEMPT_MARK.test(raw)) found.push(k);
      }
      return found;
    };
    if (sites.length) {
      owners.push(name);
      siteCount += sites.length;
    }
    for (const site of sites) {
      const found = exemptionAt(site.line);
      for (const k of found) attached.add(k);
      if (!listed.has(name) && !found.length) unclassified.push(`${name}:${site.line}「${site.expr.slice(0, 60)}」`);
    }
    lines.forEach((raw, i) => {
      if (/墙钟上界豁免/.test(raw) && !attached.has(i + 1)) orphanExemptions.push(`${name}:${i + 1}`);
    });
  }
  ok(owners.length >= 15, `写死墙钟上界的夹具扫得到（实得 ${owners.length} 件 ${siteCount} 处；扫不到 = 本条静默失效）`);
  ok(owners.length === WALLCLOCK_OWNER_FILES,
    `件数锁定：${owners.length} 件 == 常量 ${WALLCLOCK_OWNER_FILES}（新增／改判后请同步常量并注明来路；实得 ${owners.join('、')}）`);
  ok(unclassified.length === 0,
    `每一处要么所在文件进独占桶，要么就地写了「墙钟上界豁免：理由」—— 写死的秒数窗口在并行桶里量的是调度噪声${unclassified.length ? '；实得没归类：' + unclassified.join('；') : ''}`);
  ok(orphanExemptions.length === 0,
    `没有孤儿豁免（每句「墙钟上界豁免」都挂在一处真被扫到的断言上，理由至少 12 个字）${orphanExemptions.length ? '；实得：' + orphanExemptions.join('、') : ''}`);
}

console.log('\nFIXTURE HOME STATIC E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
process.exit(fail ? 1 : 0);
