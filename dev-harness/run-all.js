#!/usr/bin/env node
// CI / 本地共用串行/并行 e2e runner(零依赖,Windows-first)。
//
// 遍历 dev-harness/*.e2e.js,排除 live 件(真 key/真子进程),串行或并行跑,汇总。
// 每件超时 killOwnTree 收整棵自己的树(128c:核创建时间,不再用 taskkill /T;防 server.js 孙进程残留占端口)。
// 退出码:任一失败 -> 1。
// 第46波: 开跑前先过 unit 快通道(node --test dev-harness/unit/*.test.js,挂即拒跑);
// 失败件自动重跑一次,二跑通过记 [flaky](汇总可见),仍失败才算红。
//
// 用法:
//   node dev-harness/run-all.js                  # 全量串行
//   node dev-harness/run-all.js --parallel 4     # unit 与 E2E 都限制为 4 路并行
//   node dev-harness/run-all.js --fast           # 仅快通道(.static 纯静态锁,秒级)
//   node dev-harness/run-all.js foo.e2e.js       # 仅指定件(可多个,空格分隔)
//
// 设计依据见 docs/archive/OPTIMIZATION-ROADMAP-HISTORY-V1-2.md 第34波(CI 基建) + 第38波(V1.8-A 并行化)。
'use strict';
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { pruneStaleFixtureDirs } = require('./lib/temp-janitor'); // 129i:夹具残留的扫地工(判据与纪律都在那个文件里)

const HARNESS = __dirname;
// 非 Windows 下各件 detached 自成进程组,终端的 Ctrl-C 不再自动传到它们 —— 自己转发,免得中断后留一地服务。
const LIVE_GROUPS = new Set();
if (process.platform !== 'win32') {
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.once(sig, () => {
      for (const pgid of LIVE_GROUPS) { try { process.kill(-pgid, 'SIGKILL'); } catch { /* 已退 */ } }
      process.exit(130);
    });
  }
}
const TIMEOUT_MS = 120000; // 单件超时;最硬的 autonomy-durability 实测 ~15s,留 8x 余量
// Wall-clock performance gates measure the product, not contention from three unrelated Edge/server
// tests. They still belong to the complete suite, but run alone after parallel functional buckets.
// 121-K1: the only entry was pretender-preview-performance.e2e.js, deleted with the dispatch desk.
// 121-K2b: the event stream latency budget (34 号文 §6.3) is exactly that next wall-clock gate —
// every one of its five assertions is "server wrote the frame → the DOM changed, ≤1 s", and its C/D
// groups count polls inside fixed 60 s / 35 s windows. Both are unmeasurable next to three unrelated
// Edge/server tests, so it runs alone after the parallel functional buckets.
// 121-K4-4: one-workbench-frame.browser 同理 —— 它有两条墙钟门(J2「管家开线程 → 左栏出现
// 这一行 ≤1 s」)与一组按像素比的版面断言(1920/1200/900 三档的栏宽与截图)。三个不相干的
// Edge/服务挤在一起时这两类都量不准,所以它也排在并行功能桶之后单独跑。
// 121-K5: workbench-thread-head.browser 同理 —— 它有一组按像素比的版面断言(1200/1600/1920
// 三档的线程头高度逐字相同 ＋ 三张截图),还要在真回合飞着的时候点停止。三个不相干的
// Edge/服务挤在一起时这两类都量不准,所以它也排在并行功能桶之后单独跑。
// 121-治抖动那批(34 号文 §14 末条):live-full-text.browser 同一个模具 —— fake provider 按
// GROW_STEP_MS=2500ms 的硬节拍连吐 GROW_ROUNDS=14 轮字(§S 组「视口不许跟着页面高度乱跳」),
// `--parallel 4` 下与另外十件浏览器/服务件同跑时实测复现:provider 子进程与 CDP 往返被挤慢,
// S 组的「两拍必然已经长过」read 不到新内容,整件卡死在 S1/S2 直到撞 120s 硬超时(单跑无争用时
// 只要 ~54s)。判据本身已经改成有判据的轮询(见文件内 GROW_WAIT_ATTEMPTS 注释),但硬节拍窗口
// 本身量的是「产品多快吐字、多快跟手」,与另外几个 Edge/服务同抢 CPU 时这件事量不准,所以也排
// 到并行功能桶之后单独跑。
// 121-K6a:quiet-card.browser 同一个模具 —— 一趟里起五条真线程、连三次 request_user_input
// 往返(候选答案/去看/合并测试各一条)、每一次「不出卡」的反向计时都要真实盖过 13i 收件箱 tick
// 的 5s 下限(§4.3 三种在场状态各一次 6.5s 静置窗)。`--parallel 8` 下与其余功能桶同抢 CPU 时
// 实测撞 120s 硬超时(单跑无争用 ~39s),这些墙钟窗口本身就是在测「收件箱 tick 到达」这件事,
// 挤在一起量不准,排到并行功能桶之后单独跑。
const PARALLEL_EXCLUSIVE = new Set([
  'ruyi-hyperlink.e2e.js', // steer and revocation latency assertions exercise real timers
  // Native clipboard writes require the foreground browser on the Windows desktop.
  'privacy-clipboard-copy.e2e.js',
  'privacy-mermaid-export.e2e.js',
  // The three protocol checks and the browser's theme, viewport and mode matrix share the 120s deadline.
  'privacy-gateway.e2e.js',
  // 152 L1:冷记忆头的发送预检必须在 500 ms 内返回关键词结果。
  'memory-preflight-snapshot.e2e.js',
  // Real NTFS/owner qualification: serialize both complete representation and
  // focused short-name ABI fixtures. Default/focused stay120s; the complete
  // representation fixture has its user-approved240s whole-file override below.
  'migration-skill-backup-representation.e2e.js',
  'migration-native-short-rename.e2e.js',
  'work-data-preserved-snapshot.e2e.js',
  'work-data-cold-preserved-snapshot.e2e.js',
  'work-data-migration-preserved-source.e2e.js',
  'work-data-cold-operations.e2e.js',
  // Production recovery acceptance owns a real browser/native lifecycle and
  // records bounded process transitions. Keep its first execution budgets free
  // from competing functional buckets; phase deadlines remain unchanged.
  'work-data-production-restore.browser.e2e.js',
  'work-data-production-restore-encrypted.browser.e2e.js',
  'work-data-production-disable.browser.e2e.js',
  'work-data-owned-source-recovery.e2e.js',
  'work-data-completed-intent-recovery.e2e.js',
  // 151 阶段 3A: real serve -> cold -> recovered successor rounds (two injected faults + one verified export).
  'work-data-cold-failure-recovery.e2e.js',
  // The hand-off undo button has a real 10-second expiry. CDP inspection and the
  // subsequent click share that window; competing browser fixtures can exhaust it.
  // Keep all existing rewind/identity/grouping assertions, run this clock-bound UI alone.
  'steward-conversation.e2e.js',
  'event-stream-client.browser.e2e.js',
  'one-workbench-frame.browser.e2e.js',
  'workbench-thread-head.browser.e2e.js',
  'live-full-text.browser.e2e.js',
  'quiet-card.browser.e2e.js',
  // 121-K6b：焦点栏那一件量的是「thread.live 帧 → DOM ≤100 ms」，那是一个【硬节拍】——
  // 与别的 Edge 抢 CPU 时量不准（同 live-full-text.browser 的理由）。
  'focus-rail.browser.e2e.js',
  // 121-K7：口袋那一件有两段墙钟窗口 —— H 组 12 s 静置量「没人给 /api/scheduler/tasks 开第二条
  // 节拍」，另加两台真服务 ＋ 两个无头 Edge（第二台跑全新 HOME 的向导）。与别的 Edge 抢 CPU 时
  // 静置窗与全新 HOME 的首启探针都会被挤长，所以也排到并行功能桶之后单独跑。
  'rail-pocket.browser.e2e.js',
  // 121 走查修复第一轮：walkthrough-round1.browser 量的全是【命中测试】—— 十来处
  // document.elementFromPoint（哪块面盖在哪块面上）、真鼠标 hover 触发的 :hover 规则、
  // 以及在行里逐点扫出一块「不是按钮」的地方再真点下去。与别的 Edge 抢 CPU 时，
  // 视图过渡与浮层的开合会落在半途上被读到（第一轮实测就抓到过一次这种夹具级抖动），
  // 所以它也排在并行功能桶之后单独跑。
  'walkthrough-round1.browser.e2e.js',
  // 122 波 §2.8c：classic-window-live-steer 一趟里要起一条真线程、插话打断、等回合收尾，
  // 墙钟大头压在 provider 子进程的响应节拍上（TIMEOUT_OVERRIDES 里同一件的 300 s 豁免就是
  // 为它留的）。单跑实测 32 s（24 核机器，本波复核）；与并行功能桶里其余 Edge/服务件同抢
  // CPU 时，插话→收尾这段时序会被挤慢，与 quiet-card/live-full-text 同一个模具，所以也排
  // 到并行功能桶之后单独跑。
  'classic-window-live-steer.e2e.js',
  // 122-L1a（36 号文 §2.1 判据③）：这一件用 CDP `Fetch` 把 `/api/status` **扣住 1500 ms**，再在
  // 放行前后各量一次现场。它量的是【墙钟窗口】——延迟窗里点四下分段钮、打一段草稿，放行后 2 s
  // 收口；与别的 Edge 抢 CPU 时，那 1500 ms 里 boot 走到哪一步会飘，B 组「同一拍里两次意图」
  // 也可能被调度切开。所以排到并行功能桶之后单独跑（同 quiet-card.browser 的理由）。
  'shell-mode-late-config.browser.e2e.js',
  // 122-L1a（§2.2 J04）：安静卡与长输入。判据是「卡弹出来的那一刻焦点／草稿／滚动位置一个都
  // 没变」——`scrollTop` 与 `activeElement` 都是会被别的 Edge 抢焦点／抢渲染时序搅动的量，
  // 同 quiet-card.browser 一样进独占桶。
  'quiet-card-typing.browser.e2e.js',
  // 122-L1a（§2.3 J16）：SSE 重连补发去重。一趟里要拦下浏览器自己的重连请求改写 `Last-Event-ID`
  // （CDP `Fetch` 全域拦截），另开一条并行 Node SSE 客户端做「服务端真的重放了」的对照，
  // 再靠两段 3 s 观察窗判「卡数仍为 0」。拦截与观察窗都吃调度，进独占桶。
  'event-stream-replay.browser.e2e.js',
  // 122-L1b（§2.11–§2.13、§5.2）：walkthrough-round2 与 walkthrough-round1 同一条理由 ——
  // 它量的是【命中测试与墙钟窗口】：真鼠标点 chip／齿轮菜单、量文字的 scrollWidth 有没有溢出、
  // 再用 CDP `Fetch` 把 `/api/status` 扣住 1500 ms 在延迟窗里点分段钮。与别的 Edge 抢 CPU 时
  // 菜单开合与延迟窗都会落在半途上被读到，所以排到并行功能桶之后单独跑。
  'walkthrough-round2.browser.e2e.js',
  // 122-L1b（§2.14 U05）：a11y-walkthrough 反复改视口（Emulation.setDeviceMetricsOverride）再量
  // getBoundingClientRect 与容器查询的重排结果，还要连按几十下 Tab 逐站读 activeElement ——
  // 布局重排与键盘事件的落地都吃调度，同上进独占桶。
  'a11y-walkthrough.browser.e2e.js',
  // 123-M2（37 号文 §3.5/§3.6）：两件定时任务的真浏览器件，与 quiet-card.browser 同一条理由 ——
  // 它们量的都是【墙钟窗口】：安静卡的「稍后」要等 13i 那一拍（5 s 下限）把 needs_you 写进箱子、
  // 再把假时钟拨过 30 分钟等调度器那一拍把 reminder 推回来；设置面那件还要等 schedule.changed
  // 帧到达之后口袋角标从 2 变 1。与别的 Edge 抢 CPU 时这些窗口都会被挤长，所以排到并行功能桶
  // 之后单独跑。
  'quiet-card-snooze.browser.e2e.js',
  'scheduler-ui.browser.e2e.js',
  // 127-⑦（45 号文 §4 ⑦）：输入框麦克风的真浏览器件。它量的是【真录音的墙钟】—— 假设备录 1.2–1.5 s、
  // 录到一半按 Esc 之后等 2 s 确认「没有转写请求」、把 performance.now 拨快等下一拍自动结束，外加 390px
  // 反复改视口量 getBoundingClientRect。与别的 Edge 抢 CPU 时录音时长与观察窗都会被挤歪，同上进独占桶。
  'composer-voice.browser.e2e.js',
  // 2026-10 子代理时限:agent-node-limits 用 env 缝把「收尾 / 宽限 / 硬上限 / 节点空闲」缩成 1 s / 2.5 s / 10 s / 3 s,
  // 断言的恰是各层时限在哪一刻动手(持续有进展的节点跑过 3.5 s 不被中止、一直吐字的在 10 s 硬上限处被中止、没动静的在 2.5 s 宽限后被中止)。
  // 与别的 Edge/服务抢 CPU 时,节点两次事件之间的间隔会被挤过 2.5 s 的宽限、把「持续有进展」误判成「没动静」,所以进独占桶。
  'agent-node-limits.e2e.js',
  // 125 治抖（43 号文 §3）：以上 16 件全是真浏览器件，逐件按事故补进来的 —— 于是这张名单
  // 漏掉了**两件自己算 P95 的墙钟性能门**，而它们恰恰是 2026-09-15 那轮全量里唯二上榜的：
  //   · mission-index-scale：`(e) 详情冷P95≤800ms` 红在 1101 ms；同一台机器空闲单跑三次
  //     实得 617／535／538 ms。它全文件五条墙钟判据里这条余量最窄（800÷617≈1.3 倍），
  //     其余三条是 1.7／2.7／13 倍 —— 所以并行负载下只有它越线，其余照过。**不是产品退化**：
  //     同件的「低配×2 余量」判据（detailCold P95≤1600 ms）在那一跑里是绿的。
  //   · ec-d-performance：首跑红在「CDP page target available」，连浏览器都没挂上；它量的是
  //     视图切换 P95＜200 ms，是全仓余量最窄的一条硬节拍。
  // 两件与本桶里那 16 件同一条理由：判据是【墙钟】，与别的服务／Edge 抢 CPU 时量不准。
  // 空闲下量才是这两道闸的本意 —— 它们真要抓的是「详情走没走索引」「切视图有没有重排」，
  // 那种退化是数量级的，不会被 2 倍的调度噪声淹没；把闸放宽才是掩盖。
  'mission-index-scale.e2e.js',
  'ec-d-performance.e2e.js',
  // 125 治抖第三批（42 号文 §5-decies）：**一次性启动浏览器**的那两件。它们用 spawnSync 把
  // Edge 连同 `--dump-dom` / `--screenshot=` 一起拉起来，**把启动结果本身当断言** —— 没有 CDP
  // 那条「连不上就重连」的重试面，所以是全仓对启动期抢占最敏感的形状。
  // 连着两轮全量的读数把这件事钉死了：两轮里唯一的红/flaky 都出自这两件，而且**退出码一模一样**
  // ——`4294967295`(-1)，`result.signal` 为空(不是 spawnSync 的 90 s 超时，是 Edge 自己退的)，
  // stderr 只有 Chromium 的 task-provider 噪声。两件分别单跑各两次全绿（7.0 s / 14.7 s）。
  // 顺带排除掉一个诱人的错理论：当时机器上残留的 7 个 msedge 全是**用户自己的** Edge 后台进程
  // （真机 profile ＋ `--no-startup-window --win-session-start`），不是夹具泄漏 —— 补收尸治的是
  // 另一件事，治不了这一条。
  'dom-screenshot.e2e.js',
  'dom-smoke.e2e.js',
  // 107-F5（46 号文 §5 ⓪；42 号文 §5-undecies 留给 107 的第二件）：**断言里写死了墙钟上界、而墙钟本身就是被测量**
  // 的件。fixture-home.static 的第三条判据（lib/wallclock-window-scan.js）机械扫出 22 件 43 处，逐件分了三类：
  // 墙钟是产品承诺 → 进这里；墙钟只是代理的紧界 → 改判因果／次序（perm-v2 ④、thread-arbiter ④）；防挂死的宽界
  // → 就地写「墙钟上界豁免」。下面六件是第一类，读数取自本批双负载（两路 run-all --parallel 3 常驻）：
  //   · perf：冷启动 < 7500 ms、会话加载延迟 < 2000 ms —— 性能预算本身（108 波首跑红过「冷启动 5.3 s > 5 s」）；
  //   · boot-listen-budget：spawn → /health ≤ 2500 ms、探针在飞时 /health ≤ 800 ms —— 双负载实得 2287 ms，
  //     离门 9%（45 号文 §9.5 那轮作废的全量里实得 4672 ms 红过）；
  //   · event-stream：八条「服务端写帧 → 客户端收到 ≤ 1000 ms」是 34 号文 §6.3 的延迟预算，与已在桶里的
  //     event-stream-client.browser 同一条理由（双负载实得 0–1 ms，但被测的就是这个数）；
  //   · steward-board：R4「强刷读到旧帧后，下一拍（5 s 下限那一档）真的去复核 ≤ 12 s」量的是产品节拍，R8／S7
  //     「点一下 ≤ 5 s 换帧」同件，外加真 Edge ＋ CDP（123／125 两波都以超时与 R8pre2 上过榜）；
  //   · scheduler-ready-queue：「A 总时长 < 15000 ms、无调度停滞」量的是调度器本身，双负载实得 7905 ms，只剩 1.9 倍；
  //   · autonomy-durability：「§5 MTTR < 30 s（崩溃 → 重启 → 续跑完成）」是产品 SLO，双负载实得 12264 ms，2.4 倍。
  'perf.e2e.js',
  'boot-listen-budget.e2e.js',
  'event-stream.e2e.js',
  'steward-board.e2e.js',
  'scheduler-ready-queue.e2e.js',
  'autonomy-durability.e2e.js',
  // 128d（48 号文 §1）：两件新的真浏览器件与 a11y-walkthrough 同一条理由 ——
  //   · keyboard-walkthrough：连按上百下 Tab 逐站读焦点样式，外加菜单／弹窗／焦点卡的开合时序，键盘事件的落地吃调度；
  //   · steward-shell-pixels：截图比像素，字体与异步取数「落定」靠等，与别的 Edge 抢 CPU 时可能拍到半途的一帧。
  'keyboard-walkthrough.browser.e2e.js',
  'steward-shell-pixels.browser.e2e.js',
]);

// 第46波46b: 按件超时表(默认 120s 之外的特例)。只收"实测稳定超过默认 60%"的件,
// 每条附实测依据 —— 表不是兜底借口,能优化掉的慢件应优化而非加薪。
const TIMEOUT_OVERRIDES = {
  // 十段各起真 git、真命令,命令自己要睡够时间才证得了「同时跑」;单跑 60–100 s,两路并行时贴近 120 s。
  'agent-sub-workspaces.e2e.js': 300000,
  // Complete native representation is a whole-file hang guard: multiple
  // transitions/cancellations/undo and a cold verifier, including two real24s
  // alias windows. User-approved240s contract on2026-11-02; keep every native
  // command120s/close2s and all assertions unchanged. Prior120s failures remain.
  'migration-skill-backup-representation.e2e.js': 240000,
  // Six archive undo cases provision real NTFS capsules and cold DPAPI runtimes.
  // The existing per-command and helper-close deadlines still apply.
  'migration-skill-backups-work-data.e2e.js': 420000,
  // M2-8b fixed resources: real 15s heartbeats and complete 17s negative windows
  // across cancel/ABA/revoke/parser/backpressure/idle. Complete run was 231s (partial 207s);
  // keep the actual heartbeat and per-wait bounds, with a 360s owned-case watchdog.
  'mcp-consumer-resources.e2e.js': 420000,
  // 3.1 privacy release acceptance adds G: eleven real PS5 rollback fixtures, including
  // complete 3 MB reader compilation/fingerprints and rejection/audit/zero-write checks.
  // Both default 120 s attempts reached G and were killed before finishing, with all reached
  // assertions passing. This is a whole-file hang guard, not a product latency assertion;
  // keep every PS invocation's 120 s bound and all functional/security assertions unchanged.
  'overlay-update-core.e2e.js': 300000,
  // scheduler-ready-queue: 时序敏感(等调度器 tick),慢机器上偶发贴边
  'scheduler-ready-queue.e2e.js': 180000,
  // 123 合并复核（37 号文 §5.5）：steward-board 一趟里起一台真服务并跑一百多条看板断言，
  // 串行实测 22.9／23.1 s——远在默认 120 s 之内，问题只在 8 路下的争抢：本波三轮全量里
  // 它两轮首跑失败重跑通过、收官那轮直接撞 120 s 墙（TIMEOUT）。同期每个 worker 的服务
  // 都要付一次桌面 MCP 探针（首个 /api/status ≈2.5 s，见 §5.5 登记的产品债），八份叠在
  // 一起就把这类「服务多、断言多」的件挤过线。豁免到 300 s 防误杀；真正的根治是
  // detectDesktopMcp async 化，那条债一旦还上，这条豁免应当回来复测并考虑撤掉。
  // 【39 号文 2026-09-14】根因已还：探针改异步预热，首个 /api/status 不再钉住事件循环
  // （同一时刻的 /health 2389 ms → 2 ms，boot＋首个 status 期间同步 python 探针 0 发）。
  // **豁免仍未撤**：原始现象只在 24 核那台的 8 路全量下出现，本机 12 核跑 4 路复现不了原始故障，
  //「没复现」不等于「治好了」。12 核 4 路两轮实得：第一轮 flaky（首跑失败重跑过）、第二轮
  // 首跑即过 6.9 s。撤销条件＝在 24 核机器上跑一轮 8 路全量，本件首跑即过且墙钟远在 120 s 内，
  // 那时把这条连同本段注释一起删掉。
  'steward-board.e2e.js': 300000,
  // tools-v2: 8 子测试各自 spawn workbench,(d) group 改用独立端口(9190/9191 避 8962 TIME_WAIT),
  // 本机多轮 e2e 后资源紧张时整体 >120s(实测 240s,逻辑全 PASS)。豁免到 300s 防误杀。
  'tools-v2.e2e.js': 300000,
  // 121 换机器（34 号文 §13.8／§13.11）：classic-window-live-steer 单跑实测 32 s（24 核机器）但历史上
  // 记录过 240 s+（老机器），8 路全量下又被挤到 TIMEOUT；它一趟里要起真线程、插话、等回合收尾，
  // 墙钟大头在 provider 子进程。豁免到 300 s 防误杀。
  'classic-window-live-steer.e2e.js': 300000,
  // 121-K2b: 事件流客户端的墙钟门。观察窗本身就是硬性的（§6.3 的 60 s 安静窗 ＋ 35 s 恢复窗），
  // 再加一条真线程跑满「起跑→工具→提问→收工」四段（~40 s）与冷启动，实测 ~230 s。
  'event-stream-client.browser.e2e.js': 420000,
  // 121-K4-4: 一台两视的外框件。一趟里要起三条真线程(一条长回答 ＋ 一条停在待决 ＋ 一条
  // 一直在跑)、切视角六个来回、三档视口各量一遍并存两张截图、再让管家自己开一条线程,
  // 实测单跑 ~200 s(并行桶之后独占跑)。豁免到 360 s。
  'one-workbench-frame.browser.e2e.js': 360000,
  // 121-K5: 工作台线程头件。一趟里要起三条真线程(一条停在待决 ＋ 一条一直在跑 ＋ 一条短回答)、
  // 开合模型菜单四轮、切视角四个来回、三档视口各量一遍并存三张截图,再点停止并读决策日志,
  // 实测单跑 ~150 s(并行桶之后独占跑)。豁免到 300 s。
  'workbench-thread-head.browser.e2e.js': 300000,
  // 121-K7: 口袋件。一趟里起【两台】真服务与两个无头 Edge —— 第一台量口袋四项、四条 deep link、
  // 「新」角标（要重载一次）、「接下来」（再重载一次）、12 s 静置窗、两档视口与两张截图；第二台
  // 用【全新 HOME】走完七步向导（首启还要付 detectDesktopMcp 那几发 python 探针）。24 核机器上
  // 实测单跑 28 s、独占桶里 25 s —— 默认 120 s 本来就够。**豁免仍然要留**：老机器上全新 HOME 的
  // 首启探针一发 ~1.7 s ×3（34 号文 §13.10／ia.e2e ⑦ 的 20 s 门就是为它放的），加上两台服务两个
  // 浏览器与那 12 s 静置窗，默认值会贴边。300 s 是照 workbench-thread-head 那一档给的余量。
  'rail-pocket.browser.e2e.js': 300000,
  // 121 走查修复第一轮：一趟里起四条真线程（一条停在待决 ＋ 一条一直在跑 ＋ 一条短回答 ＋ 一条空的）、
  // 切视角七个来回、开合六张浮层各量三点命中、两档密度各悬停一次、再切一次模型跑一个真回合，
  // 外加两张截图。24 核机器上实测单跑 ~120 s（独占桶里）。豁免到 300 s，与同族两件同一档。
  'walkthrough-round1.browser.e2e.js': 300000,
  // 3.0 收口走查第三波:界面修复件。H1–H6 逐项在出问题的宽度 × 中英两种语言上量(线程头 11 档宽 × 2 语言、
  // 设置页签 3 档 × 2 语言、抽屉 Tab 序、定时任务表单……)再加 M 组的真回合,单跑实测 128 s,已越过默认 120 s
  // (本机 4 路全量里撞墙 TIMEOUT,断言全 PASS)。豁免到 300 s,与同族走查件同一档。
  'frontend-wave3.browser.e2e.js': 300000,
  // 3.1 production maintenance: three real handoffs (enable/export/disable). Each one
  // pays a real cold worker, actual DPAPI/NTFS work, a rehearsal restore, a cold
  // verifier child and a fresh same-port successor; five more real serves decide the
  // boot verdicts. This is a whole-file hang guard, not a product latency claim -
  // every product wait above keeps its own explicit deadline and is never widened.
  // 2026-11-05: the file runs three handoff rounds and each one waits up to the
  // successor window (225s now that it covers a real cold publish). Worst case is
  // 3x225s of pure waiting before the rest of the file; at 900s the whole-file wall
  // could fire before the round's own red names the cold phase. Measured green run: 417s.
  'work-data-production-maintenance.e2e.js': 1200000,
  // User-approved 2026-11-04: this four-operation native cold regression may
  // need more than 240s after preserved source scopes; only the whole-file
  // guard becomes 490s. command120/close2/metadata30 and every safety
  // assertion stay fixed; earlier 120/240s RED remain failures.
  'work-data-cold-operations.e2e.js': 490000,
  'work-data-bound-directory-deep-path.e2e.js': 900000,
  'desktop-lifetime.e2e.js': 210000,
  'desktop-close.e2e.js': 210000,          // 六个场景并行起真服务,忙机上单就绪就要几十秒
  // 九个动作各起一台真服务,回复还要等机器人自己的发送间隔。忙机上单跑实测 129 s,那时还没有两次冷启
  // (提问答完后、任务池跑完后各一次);加上冷启之后同样在忙机上两次实测 146 s 与 166 s。豁免到 300 s,件里每步等待各有自己的上限。
  'external-bots-human-decisions.e2e.js': 300000,
  // 3.1 production restore: four real handoffs in two journeys (plain restore, then
  // enable/export/restore on an encrypted source), each with a real cold worker,
  // actual DPAPI/NTFS/package work, the product's own cold verifier child, a
  // same-port successor and owned outer-Job reclamation. Measured 171 s locally
  // (all assertions passing); 900 s is the same whole-file guard as production
  // maintenance, and every product wait inside keeps its own explicit deadline.
  'work-data-production-restore.e2e.js': 900000,
  // New completed-claim acceptance: one real enable handoff, a Job-owned native
  // claim producer, two strict refusal boots and the final normal recovery boot.
  // Freeze its first overall budget explicitly; existing phase deadlines and
  // the older maintenance/restore gates remain unchanged.
  'work-data-completed-claim-recovery.e2e.js': 900000,
  // Initial whole-file budgets for the real settings restore and explicit
  // source recovery matrix. No existing inner wait or older gate is widened.
  'work-data-production-restore.browser.e2e.js': 900000,
  'work-data-production-restore-encrypted.browser.e2e.js': 900000,
  'work-data-production-disable.browser.e2e.js': 900000,
  'work-data-owned-source-recovery.e2e.js': 900000,
  // New C11 acceptance constructs two native complete-intent windows around
  // real enable/disable results; phase bounds remain those of the shared world.
  'work-data-completed-intent-recovery.e2e.js': 1200000,
  // 151 阶段 3A cold failure recovery: three full maintenance handoffs (~5 min idle); inner phase deadlines are
  // those of the shared restore world and are not widened.
  'work-data-cold-failure-recovery.e2e.js': 900000,
};
function timeoutFor(file) { return TIMEOUT_OVERRIDES[file] || TIMEOUT_MS; }

// 显式排除清单(不靠文件名猜测,让"为什么跳过"可审计)。判断依据 = 需真 key/真外部子进程:
//   grep -lE "argv\[2\].*KEY|KEY\s*=\s*process\.argv" *.e2e.js  ->  deepseek-live / deepseek-tools
//   - deepseek-live:        真调 DeepSeek API,需 DEEPSEEK_API_KEY(argv[2])
//   - deepseek-tools:       真调 DeepSeek v4-pro function-calling,需 key(argv[2]);头部标 LIVE
//   - desktop-bridge-live:  真起 Python MCP 子进程(ai-computer-control),CI 无 Python 环境
//   - claude-binary-live:   第42b波 真身 claude.exe 冒烟(解析/直启/stream-json/权限桥;真实 API 小额消耗)
//   - claude-compact-probe-live: 第42c波 print 模式压缩行为探针(真实 API,大额 token;手工决策用)
const SKIP = new Set([
  'deepseek-live.e2e.js',
  'deepseek-tools.e2e.js',
  'desktop-bridge-live.e2e.js',
  // 第42b波: 真身 claude 二进制冒烟(真实 API 调用,需本机已登录 CLI;手工 node 直跑)
  'claude-binary-live.e2e.js',
  // 第42c波: CLI print 模式压缩行为探针(真实 API,大额 token 消耗;手工 node 直跑)
  'claude-compact-probe-live.e2e.js',
  // 第45波45e: 压缩质量评测(真实 provider API,读真实 config 拿凭据;手工 node 直跑)
  'compact-quality-live.e2e.js',
  // 22号线#1 Prompt Cache 纪律验证(真实 DeepSeek API,argv 传 key,固定多轮冷/热对照;手工直跑)
  'prompt-cache-discipline-live.e2e.js',
]);

// 已知失败件(积压回归,CI 全量暴露,后续波修)。失败不计红(不挂 CI),但报告标 [known-fail];
// 若 PASS 则标 [unexpected-pass] 提醒清理名单。每条附原因 -- 名单不能成永久豁免,修好即删。
// 第36波(v1.7): capabilities 毕业 —— 挂账的 identity bleed 断言实测已过;真正失败的是 W1a 主动检索
// 指引(自适应装载后 web_search 不进首批 schema,D6 行按旧"已 offer"口径永不渲染),已修为目录可用口径。
// 第40波(v1.9): ui-v3-p1 毕业 —— ghost-danger hover 补 --danger-veil 令牌(两主题对称);发送⇄停止锁
// 迁移到 i18n 形状。名单清零,机制保留(空表 = 全绿无例外)。
const KNOWN_FAILURE = {};

// 快通道:无端口纯静态锁件(spawn|listen=0),秒级,先跑求快速反馈。
const isFast = f => /\.static\.e2e\.js$/.test(f);

// ─── 第36波(v1.7): 端口唯一性审计 ─────────────────────────────────────────────────────────────
// 串行时代跨文件撞端口无痛,但它是未来并行化的前置条件;且让"端口登记表"从人肉维护升级为机制断言
// (第34波亲验:README 登记 26 个、实际用 116 个,纯靠约定防撞)。占用即声明、撞车即红,新文件无需
// 任何登记动作。实现住 dev-harness/lib/port-audit.js(第46波46a 抽出真身,unit 测试同源 require,
// 杜绝"测复制副本"的 E2 漂移坑)。判定口径详见该模块头注。
const { portAuditFromDir } = require('./lib/port-audit');
const { stopRuyiTestBrowsers, countRuyiTestBrowsers } = require('./lib/browser-cleanup');
// 107-F9b:每件开浏览器的测试一个自己的临时根,收尸只收这个根(头注在 lib/browser-profile-scope.js)。
const { SCOPE_ENV: BROWSER_SCOPE_ENV, SCOPE_FILE: BROWSER_SCOPE_FILE, createScope: createBrowserScope, reapScope: reapBrowserScope } = require('./lib/browser-profile-scope');
// 27 号文 §11.21.7 债④:夹具 HOME 守卫。夹具拿到的家目录是【临时家】,真机家另走 RUYI_REAL_HOME;
// 守卫以 --require 装进【每件夹具】,拦住「带了 RUYI_HOME 却没隔离家目录」的子进程(见 lib/fixture-home.js)。
const { GUARD_FILE: FIXTURE_GUARD, fixtureChildEnv, REAL_HOME, REAL_HOME_SOURCE } = require('./lib/fixture-home');
function portAudit() { return portAuditFromDir(HARNESS); }

function listE2e() {
  return fs.readdirSync(HARNESS)
    .filter(f => f.endsWith('.e2e.js') && !SKIP.has(f))
    .sort();
}

// 跑一件:spawn + 超时 killOwnTree 收整棵自己的树(Windows 孙进程兜底;128c 起不再用 taskkill /T)。
// 122 波 §2.7:每件一份独立临时家(perTest mkdtemp),不再整轮共用 —— 先跑的件往共用家写
// .claude.json,后跑的件又把它当"外部已装"的 MCP 导入,是 websearch 在 8 路全量下红的真根。
// ok 件跑完(close 之后)就地 rmSync 回收;失败件保留目录并把路径打进该件输出,便于取证。
function runOne(file) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const full = path.join(HARNESS, file);
    // 128d:用公共夹具 lib/browser-fixture 的件,`--user-data-dir=` 写在 lib 里、不在件的源码里 —— 按 require 认。
    const fileSrc = fs.readFileSync(full, 'utf8');
    const ownsBrowserProfile = fileSrc.includes('--user-data-dir=') || /require\(['"]\.\/lib\/browser-fixture['"]\)/.test(fileSrc);
    const { env: childEnv, home: childHome } = fixtureChildEnv({ perTest: true });
    // 107-F9b:开浏览器的件拿一个【属于这一件】的临时根,经环境变量交给夹具、再以 --require 装上
    // browser-profile-scope(它把夹具进程的 os.tmpdir() 指到这个根,并拦下根外的 --user-data-dir)。
    // 建不出来就不装、也不收(下一轮 run-all 开头的全局收尸兜底)—— 绝不退回不带范围的收尸。
    let browserScope = '';
    if (ownsBrowserProfile) {
      try { browserScope = createBrowserScope(); } catch { browserScope = ''; }
      if (browserScope) childEnv[BROWSER_SCOPE_ENV] = browserScope;
    }
    // --require 走 CLI 实参而不是 NODE_OPTIONS:Node 的 NODE_OPTIONS 分词器吃引号/反斜杠,
    // 本仓检出路径含空格,走 NODE_OPTIONS 必挂;CLI 实参还保证 --require 从夹具 argv 里被剔掉。
    const scopeArgs = browserScope ? ['--require', BROWSER_SCOPE_FILE] : [];
    const child = cp.spawn(process.execPath, ['--require', FIXTURE_GUARD, ...scopeArgs, full], {
      cwd: HARNESS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: childEnv,
      // 非 Windows:每件自成一个进程组。件退出后组里还活着的(没收干净的 server.js/假组件)按组一把收掉,
      // 不然它们挂到 init 下成孤儿,越积越多、抢 CPU 与端口(Linux 容器一次全量曾留下 ~55 个)。
      detached: process.platform !== 'win32',
    });
    if (process.platform !== 'win32' && child.pid) LIVE_GROUPS.add(child.pid);
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.on('data', d => (stdout += d));
    child.stderr.on('data', d => (stderr += d));
    const timer = setTimeout(() => {
      timedOut = true;
      // 收整棵自己的树(含 server.js 孙进程):lib/kill-own-tree 按创建时间认子孙,父号过期撞号的陌生进程不算。
      try {
        if (process.platform === 'win32') {
          killOwnTree(child);
        } else {
          try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
        }
      } catch { /* 已退出 */ }
    }, timeoutFor(file));
    child.on('close', code => {
      clearTimeout(timer);
      if (process.platform !== 'win32') {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* 组里已经没人了 */ }
        LIVE_GROUPS.delete(child.pid);
      }
      // Edge utility processes can escape the child tree. Reap them before the next case, otherwise a long
      // serial run eventually exhausts process and handle resources.
      // 107-F9b: reap ONLY this case's scope. The unscoped form matched every Ruyi test browser on the
      // machine, so under --parallel one lane finishing killed the browsers the other lanes were still
      // driving (their CDP calls then hung to the 120 s timeout — F8's steward-settings B3).
      if (browserScope) reapBrowserScope(browserScope, stopRuyiTestBrowsers);
      const ok = code === 0 && !timedOut;
      let out = stdout + stderr;
      if (ok) {
        try { fs.rmSync(childHome, { recursive: true, force: true, maxRetries: 3 }); } catch { /* 回收不了不影响结果 */ }
      } else {
        out += `\n[fixture home 保留取证] ${childHome}`;
        if (browserScope && fs.existsSync(browserScope)) out += `\n[browser scope 保留取证] ${browserScope}`;
      }
      resolve({ file, ok, timedOut, status: code, out, ms: Date.now() - t0 });
    });
    child.on('error', e => {
      clearTimeout(timer);
      if (browserScope) reapBrowserScope(browserScope, stopRuyiTestBrowsers);
      resolve({ file, ok: false, timedOut: false, status: -1, out: stdout + stderr + '\n[spawn error] ' + e + `\n[fixture home 保留取证] ${childHome}`, ms: Date.now() - t0 });
    });
  });
}

// 第46波46b: 失败自动重跑一次。首跑失败 -> 原地重跑;二跑通过记 [flaky](计时累加,日志可见),
// 二跑仍失败才算真 fail(保留两次输出 tail,重跑的那次为准)。KNOWN_FAILURE 名单件不重试 ——
// 已知失败重试是浪费;flaky 计数进汇总,>0 时退出码仍为 0 但报告必须可见(沉默的 flaky 是明天的红)。
async function runWithRetry(file) {
  const first = await runOne(file);
  if (first.ok || KNOWN_FAILURE[file]) return { r: first, flaky: false };
  const second = await runOne(file);
  // 125:首跑那次的 FAIL 行【留住】。修前 flaky 件的首跑输出整份丢掉,于是汇总只说得出「这件抖」,
  // 说不出「抖在哪一条」—— 本轮全量 4 件 flaky、零诊断,40 号文 §8.4 ⓪ 想治的正是这个。
  // 129(本波取证时补):首跑【没有任何 FAIL 行】的那一类 flaky —— 超时、被杀、启动就炸 —— 修前
  // 现场整份丢掉,汇总只说得出「多半是超时或进程被杀」,于是这一类永远查不下去(kimi-agent-cli
  // 跨两轮重现,两次都卡在这里)。125 那一刀还的是「断言红在哪一条」,这一刀还的是「它是怎么死的」:
  // 带上首跑的超时标/退出码,以及在没有 FAIL 行时的末 12 行原文。
  if (second.ok) {
    return {
      r: {
        ...second, ms: first.ms + second.ms,
        firstFail: failLines(first.out),
        firstTimedOut: first.timedOut, firstStatus: first.status,
        firstTail: failLines(first.out).length ? [] : tailLines(first.out, 12).split(String.fromCharCode(10)).filter(Boolean),
      },
      flaky: true,
    };
  }
  return { r: { ...second, out: `[retry] 首跑 tail:\n${tailLines(first.out, 8)}\n[retry] 重跑 tail:\n${second.out}`, ms: first.ms + second.ms }, flaky: false };
}
function tailLines(s, n) {
  return String(s || '').split(/\r?\n/).filter(Boolean).slice(-n).join('\n');
}
// 一次运行的输出里所有 FAIL 行(封顶 12 条;再多也是同一个根因的连坐)。失败件与 flaky 件共用它。
// 128f:同时收首跑里的 `<名>-DIAG` 诊断行(H8／E1 那种「红时就地留证据」的件)。flaky 的首跑现场在重跑通过之后
// 就被清掉了(夹具目录跟着删),只剩这几行能说明它抖在哪 —— 修前 H8 第四次红时探针打出的证据就这么丢了。
// 每行截 2000 字,FAIL 与 DIAG 合计至多 20 行。
function failLines(s) {
  return String(s || '').split(/\r?\n/)
    .filter(line => /^\s*FAIL\b/.test(line) || /^\s*[A-Z0-9]+-DIAG\b/.test(line))
    .map(line => (line.length > 2000 ? line.slice(0, 2000) + '…' : line))
    .slice(0, 20);
}

async function main() {
  // 开跑前的全局收尸【保留不带范围】:此刻还没有任何车道在跑,收的是上一轮(或手工单跑)漏下的。
  // 107-F9b 之后,run-all 里不带范围的收尸只许有这一处 —— unit/browser-profile-scope.test.js 钉着。
  stopRuyiTestBrowsers();
  // 129i(49 号文;用户 2026-09-20 拍板「排进」):进程收完了,再把【陈年的夹具目录】扫一遍。
  // 病灶是取证目录只进不出:失败件的现场有意保留(对的)、各件自己的临时目录只在成功时删,
  // 于是这台机器攒到了 19730 个 —— 目录一多,Edge 冷启动与 mkdtemp 都被拖慢,并行全量里
  // 就冒出一批「超时但没有断言红」的假偶发。判据与纪律全在 lib/temp-janitor.js(绝不碰 6 小时内的,
  // worktree 前缀排除),这里只负责在【一个车道都还没起来】的此刻调一次,并把读数打出来 ——
  // 静默的清理和静默的 flaky 一样,是明天的红。
  {
    const stats = pruneStaleFixtureDirs({ root: os.tmpdir() });
    if (stats.deleted || stats.failed) {
      console.log(`# 夹具残留清理: 扫 ${stats.scanned} 个,清掉 ${stats.deleted} 个陈年的,`
        + `留下 ${stats.keptFresh} 个新的与 ${stats.keptExcluded} 个非夹具,删不掉 ${stats.failed} 个`);
    }
  }
  let argv = process.argv.slice(2);
  // --shard 3/8: only that part of the list, without the unit gate (CI runs the unit tests in a job of their own).
  const shardIdx = argv.indexOf('--shard');
  const SHARD = shardIdx >= 0 ? String(argv[shardIdx + 1] || '') : '';
  if (shardIdx >= 0) argv = argv.filter((_, i) => i !== shardIdx && i !== shardIdx + 1);
  // --parallel N: 并行路数(默认1=串行)
  const parallelIdx = argv.indexOf('--parallel');
  const PARALLEL = parallelIdx >= 0 ? Math.max(1, parseInt(argv[parallelIdx + 1], 10) || 4) : 1;
  // 第46波修复:无 --parallel 时 parallelIdx=-1,旧过滤式 i!==parallelIdx+1 会误删 argv[0]
  // —— `--fast` 被吞跑全量、指定件清单丢第一件。仅当旗标真实存在时才剔除它的两个槽位。
  const argvClean = parallelIdx >= 0 ? argv.filter((_, i) => i !== parallelIdx && i !== parallelIdx + 1) : argv;

  let files;
  if (argvClean.includes('--fast')) {
    files = listE2e().filter(isFast);
  } else if (argvClean.length && !argvClean[0].startsWith('-')) {
    files = argvClean.filter(f => f.endsWith('.e2e.js'));
  } else {
    files = listE2e();
    // 快通道先跑(秒级反馈),再跑主序(起 server 的件)
    files = [...files.filter(isFast), ...files.filter(f => !isFast(f))];
  }

  if (shardIdx >= 0) files = require('./lib/shard.js').shardFiles(files, SHARD);

  console.log(`# Ruyi e2e runner${SHARD ? ` (part ${SHARD})` : ''}`);
  console.log(`# 件数: ${files.length} ran / ${SKIP.size} skipped(live)`);
  console.log(`# 超时: ${TIMEOUT_MS / 1000}s/件,${PARALLEL > 1 ? `并行(${PARALLEL}路)` : '串行(killOwnTree 收整树)'}`);
  console.log(`# Node ${process.version}, platform ${process.platform}`);
  // 27 号文 §11.21.7 债④:夹具一律拿临时家,真机家只以 RUYI_REAL_HOME 的形式传下去(守卫的判据源)。
  // 122 波 §2.7:不再是整轮共用一份 —— 每一件各自 mkdtemp 一份独立临时家,跑完(仅 ok 件)即删,
  // 失败件保留目录并在该件输出里打印路径,避免先跑的件污染后跑的件(websearch 8 路红的真根)。
  console.log(`# 夹具家目录隔离: 每件独立临时家(mkdtemp per test),ok 件跑完即删 / 失败件保留取证`);
  console.log(`# 夹具 HOME 守卫: --require ${path.relative(path.join(HARNESS, '..'), FIXTURE_GUARD)} 装进每件夹具(真机家来自 ${REAL_HOME_SOURCE}: ${REAL_HOME})`);
  // 第36波: 端口唯一性审计(见 stripJsComments 上方说明)。撞车即拒跑 —— 带病跑完全量也是浪费。
  const audit = portAudit();
  if (audit.collisions.length) {
    console.error(`#\n# 端口唯一性审计失败(${audit.collisions.length} 处跨文件撞车),请先改端口再跑:`);
    for (const c of audit.collisions) console.error('#   ' + c);
    process.exit(2);
  }
  console.log(`# 端口审计: ${audit.count} 个带内端口,跨文件零撞车\n`);
  // 第46波46a: unit/ 不再是孤儿 —— 快通道最前跑 node --test(秒级),挂即拒跑。
  // 单测测的是 runner/安全关键逻辑(端口审计/注释剥离/XSS 规则),先挂先知道,别等 25 分钟全量。
  if (shardIdx < 0) {
    const unitDir = path.join(HARNESS, 'unit');
    if (fs.existsSync(unitDir) && fs.readdirSync(unitDir).some(f => f.endsWith('.test.js'))) {
      // 注意:传目录会被 Node 当作入口模块(MODULE_NOT_FOUND),--test 要吃 glob 串(正斜杠)。
      const unitGlob = (unitDir + '/*.test.js').replace(/\\/g, '/');
      // Honor the explicit local resource budget in both stages. Otherwise node:test uses every
      // CPU for the unit gate even when E2E was limited to four lanes; CI's default is unchanged.
      // A file that never ends is named after twelve minutes instead of holding the whole run (lib/unit-watchdog.cjs).
      const unitArgs = ['--test', '--test-timeout=600000', '--require', path.join(HARNESS, 'lib', 'unit-watchdog.cjs'), ...(parallelIdx >= 0 ? ['--test-concurrency=' + PARALLEL] : []), unitGlob];
      // The default limit of 1 MiB is close to what the whole suite prints; beyond it a passing run would count as failed.
      const u = cp.spawnSync(process.execPath, unitArgs, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
      fs.writeFileSync(path.join(HARNESS, 'last-unit-run.log'), String(u.stdout || '') + String(u.stderr || ''));
      const tail = String(u.stdout + u.stderr).split(/\r?\n/).filter(l => /^(?:#|ℹ) (pass|fail|tests|skipped)\b/.test(l));
      if (u.status !== 0) {
        console.error('# unit 测试失败(node --test dev-harness/unit),拒跑 e2e:\n' + String(u.stdout + u.stderr).split(/\r?\n/).slice(-40).join('\n'));
        process.exit(2);
      }
      console.log('# unit 测试: ' + (tail.join(' / ') || 'ALL PASS'));
    }
  }
  // 第43波: 构建 freshness 门 —— 测试永远跑【新鲜产物】。src/ 被改过而产物未重建时,
  // 自动重建(确定性操作,静默跑陈旧代码才是真风险);重建失败(切点自检不过)即拒跑。
  // build.js 不存在(部分检出/回滚到 43 波前的单体时代)则跳门,保持向后兼容。
  {
    const buildJs = path.join(HARNESS, '..', 'ruyi-workbench', 'app', 'build.js');
    if (!fs.existsSync(buildJs)) {
      console.log('# build freshness: app/build.js 不存在(单体时代树)— 跳门');
    } else {
      const b = cp.spawnSync(process.execPath, [buildJs, '--check'], { encoding: 'utf8', windowsHide: true });
      if (b.status !== 0) {
        console.log('# build freshness: 产物落后于 src —— 自动重建(node app/build.js)');
        const r = cp.spawnSync(process.execPath, [buildJs], { encoding: 'utf8', windowsHide: true });
        if (r.status !== 0) { console.error('# build 重建失败:\n' + (r.error && r.error.stack || r.stderr || r.stdout || '(无输出)')); process.exit(2); }
        console.log('# ' + String(r.stdout).trim());
      } else {
        console.log('# build freshness: 产物与 src 一致');
      }
    }
  }

  let pass = 0, fail = 0, knownFail = 0, unexpectedPass = 0, flakyCount = 0;
  const failed = [], results = [], flakyFiles = [];

  if (PARALLEL <= 1) {
    // ── 串行模式（原有逻辑）──
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const tag = isFast(f) ? '[fast]' : '[main]';
      process.stdout.write(`(${String(i + 1).padStart(3)}/${files.length}) ${tag} ${f} ... `);
      const { r, flaky } = await runWithRetry(f);
      results.push({ file: f, ok: r.ok, known: !!KNOWN_FAILURE[f], flaky, timedOut: r.timedOut, status: r.status, ms: r.ms, firstFail: r.firstFail, firstTimedOut: r.firstTimedOut, firstStatus: r.firstStatus, firstTail: r.firstTail });
      const known = KNOWN_FAILURE[f];
      if (r.ok) {
        pass++;
        if (flaky) { flakyCount++; flakyFiles.push(f); console.log(`PASS [flaky: 首跑失败,重跑通过 —— 需查时序] (${r.ms}ms)`); }
        else if (known) { unexpectedPass++; console.log(`PASS [unexpected-pass: known-failure 修好了?清理名单] (${r.ms}ms)`); }
        else console.log(`PASS (${r.ms}ms)`);
      } else {
        if (known) {
          knownFail++;
          console.log(`FAIL [known-fail] (${r.ms}ms) - ${known}`);
        } else {
          fail++;
          const reason = r.timedOut ? `TIMEOUT(>${timeoutFor(f) / 1000}s)` : `exit=${r.status}`;
          console.log(`FAIL ${reason} (重跑仍失败, ${r.ms}ms)`);
          failed.push(r);
        }
      }
    }
  } else {
    // ── 并行模式 ──
    // 将普通文件分成 PARALLEL 个桶,桶间并行,桶内串行；严格墙钟基准最后独占执行。
    const exclusiveFiles = files.filter(f => PARALLEL_EXCLUSIVE.has(f));
    const parallelFiles = files.filter(f => !PARALLEL_EXCLUSIVE.has(f));
    const buckets = Array.from({ length: PARALLEL }, () => []);
    for (let i = 0; i < parallelFiles.length; i++) buckets[i % PARALLEL].push(parallelFiles[i]);

    console.log(`# 并行模式: ${PARALLEL} 路,每桶 ~${Math.ceil(parallelFiles.length / PARALLEL)} 件；${exclusiveFiles.length} 件性能门独占\n`);

    const bucketPromises = buckets.map(async (bucket, bi) => {
      const bucketResults = [];
      for (const f of bucket) {
        const tag = isFast(f) ? '[fast]' : '[main]';
        const prefix = `[B${bi}]`;
        process.stdout.write(`${prefix} (${tag}) ${f} ... `);
        const { r, flaky } = await runWithRetry(f);
        // Preserve the captured output in parallel mode too. Without it the final failure heading could name
        // the right file but print an empty/misleading tail, making a load flake needlessly hard to diagnose.
        bucketResults.push({ file: f, ok: r.ok, known: !!KNOWN_FAILURE[f], flaky, timedOut: r.timedOut, status: r.status, out: r.out, ms: r.ms, firstFail: r.firstFail, firstTimedOut: r.firstTimedOut, firstStatus: r.firstStatus, firstTail: r.firstTail });
        const known = KNOWN_FAILURE[f];
        if (r.ok) {
          if (flaky) console.log(`${prefix} PASS [flaky: 重跑通过] (${r.ms}ms)`);
          else if (known) console.log(`${prefix} PASS [unexpected-pass] (${r.ms}ms)`);
          else console.log(`${prefix} PASS (${r.ms}ms)`);
        } else {
          const reason = r.timedOut ? `TIMEOUT(>${timeoutFor(f) / 1000}s)` : `exit=${r.status}`;
          if (known) console.log(`${prefix} FAIL [known-fail] (${r.ms}ms) - ${known}`);
          else console.log(`${prefix} FAIL ${reason} (重跑仍失败, ${r.ms}ms)`);
        }
      }
      return bucketResults;
    });

    const allBuckets = await Promise.allSettled(bucketPromises);
    for (const settled of allBuckets) {
      // 审计教训(第39波): bucket 驳回时静默 [] 会把整桶结果从汇总里抹掉 —— 失败不可见即"假绿"。驳回必须入账。
      const bucketResults = settled.status === 'fulfilled' ? settled.value
        : [{ file: '(bucket-runner)', ok: false, timedOut: false, status: -1, out: '[bucket rejected] ' + (settled.reason && settled.reason.stack || settled.reason), ms: 0 }];
      for (const r of bucketResults) {
        results.push(r);
        const known = KNOWN_FAILURE[r.file];
        if (r.ok) {
          pass++;
          if (r.flaky) { flakyCount++; flakyFiles.push(r.file); }
          if (known) unexpectedPass++;
        } else {
          if (known) knownFail++;
          else { fail++; failed.push(r); }
        }
      }
    }
    for (const f of exclusiveFiles) {
      process.stdout.write(`[exclusive] ([performance]) ${f} ... `);
      const { r, flaky } = await runWithRetry(f);
      const row = { file: f, ok: r.ok, known: !!KNOWN_FAILURE[f], flaky, timedOut: r.timedOut, status: r.status, out: r.out, ms: r.ms, firstFail: r.firstFail, firstTimedOut: r.firstTimedOut, firstStatus: r.firstStatus, firstTail: r.firstTail };
      results.push(row);
      const known = KNOWN_FAILURE[f];
      if (r.ok) {
        pass++;
        if (flaky) { flakyCount++; flakyFiles.push(f); console.log(`PASS [flaky: 重跑通过] (${r.ms}ms)`); }
        else if (known) { unexpectedPass++; console.log(`PASS [unexpected-pass] (${r.ms}ms)`); }
        else console.log(`PASS (${r.ms}ms)`);
      } else {
        if (known) { knownFail++; console.log(`FAIL [known-fail] (${r.ms}ms) - ${known}`); }
        else {
          fail++; failed.push(row);
          const reason = r.timedOut ? `TIMEOUT(>${timeoutFor(f) / 1000}s)` : `exit=${r.status}`;
          console.log(`FAIL ${reason} (重跑仍失败, ${r.ms}ms)`);
        }
      }
    }
  }

  console.log(`\n# 汇总: ${pass} pass / ${fail} fail / ${knownFail} known-fail / ${unexpectedPass} unexpected-pass / ${flakyCount} flaky / ${files.length} ran / ${SKIP.size} skipped`);
  // 107-F9b:只数、不杀。每件按自己的根收尸之后这里应当是 0;不是 0 = 有夹具漏收(下一轮开头的全局收尸兜底)。
  const leftoverBrowsers = countRuyiTestBrowsers();
  console.log(`# 收工残留测试浏览器(ruyi-/wcw- profile): ${leftoverBrowsers < 0 ? '没数出来' : leftoverBrowsers}`);
  if (flakyFiles.length) {
    console.log(`# [flaky] 名单(首跑失败重跑通过,时序可疑,建议后续波治理):`);
    for (const f of flakyFiles) {
      console.log('#   ' + f);
      // 125:把首跑那次的 FAIL 行一并打出来。只报件名等于只说「它抖」,而治它要的是「抖在哪一条」。
      const row = results.find(x => x && x.file === f) || null;
      const lines = (row && Array.isArray(row.firstFail)) ? row.firstFail : [];
      if (lines.length) for (const line of lines) console.log('#     [首跑] ' + line.trim());
      else {
        // 没有 FAIL 行 = 它不是断言红,是【死了】。把怎么死的与临死前说的话打出来 ——
        // 修前这里只有一句「多半是超时」的猜测,而猜测查不下去。
        const how = row && row.firstTimedOut ? 'TIMEOUT(撞了本件的超时墙)' : ('exit=' + (row ? row.firstStatus : '?'));
        console.log('#     [首跑] 没有断言红 —— 它是怎么死的: ' + how);
        for (const line of ((row && row.firstTail) || [])) console.log('#     [首跑·末尾] ' + line.trim().slice(0, 300));
      }
    }
  }
  if (failed.length) {
    console.log(`\n# 失败件:先列该件【所有 FAIL 行】,再给末 25 行现场`);
    for (const r of failed) {
      console.log(`\n=== ${r.file} (${r.timedOut ? 'TIMEOUT' : 'exit=' + r.status}) ===`);
      const lines = String(r.out || '').split(/\r?\n/).filter(Boolean);
      // 125 顺带还的债(40 号文 §8.4 ⓪ 的第一步「先把失败行落盘」):此前这里只给末 25 行,而断言
      // 往往红在中间 —— 三件常客 flaky 每次上榜都只留下一串 PASS 加一行「FAIL (1)」,到底哪一条红的
      // 查不到,于是「先定机制」这一步永远迈不出去。FAIL 行封顶 40 条(再多也是同一个根因的连坐)。
      const failLines = lines.filter(line => /^\s*FAIL\b/.test(line));
      if (failLines.length) {
        console.log(`--- FAIL 行 ${failLines.length} 条${failLines.length > 40 ? '(只列前 40)' : ''} ---`);
        console.log(failLines.slice(0, 40).join('\n'));
        console.log(`--- 末 25 行 ---`);
      }
      console.log(lines.slice(-25).join('\n'));
    }
    // On GitHub the logs need a sign-in, annotations do not. One line per failed suite says where to look.
    if (process.env.GITHUB_ACTIONS) {
      const what = failed.map(r => r.file + (r.timedOut ? ' TIMEOUT' : ' exit=' + r.status) + String(r.out || '').split(/\r?\n/).filter(line => /^\s*FAIL\b/.test(line)).slice(0, 5).map(line => '\n    ' + line.trim().slice(0, 300)).join(''));
      console.log('::error title=e2e::' + what.join('\n').replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
    }
  }
  // 紧凑日志(供 CI artifact 上传;失败 tail 见 step 输出)
  try {
    fs.writeFileSync(path.join(HARNESS, 'last-run.log'), [
      `# Ruyi e2e last-run log`,
      `# ${pass} pass / ${fail} fail / ${knownFail} known-fail / ${unexpectedPass} unexpected-pass / ${flakyCount} flaky / ${files.length} ran / ${SKIP.size} skipped`,
      `# Node ${process.version}, platform ${process.platform}, parallel=${PARALLEL}`,
      `# 收工残留测试浏览器(ruyi-/wcw- profile): ${leftoverBrowsers < 0 ? '没数出来' : leftoverBrowsers}`,
      ...results.map(r => `${r.ok ? (r.known ? 'UNEXPECTED_PASS' : (r.flaky ? 'FLAKY_PASS' : 'PASS')) : (r.known ? 'KNOWN_FAIL' : 'FAIL')}\t${r.ms}ms\t${r.file}`),
    ].join('\n') + '\n');
  } catch { /* 只读环境(CI 沙箱)忽略 */ }

  process.exit(fail ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(2); });
