'use strict';
// ─────────────────────────────────────────────────────────────────────────────
// mission-state.js — 任务单五态派生纯函数（任务台立项门 P0）
//
// 概念稿(UI-VNEXT-CONCEPT §0)的五态:交办中 dispatching / 进行中 running / 需要你 needs_you /
// 已收工 done / 已停工 stopped;quick_ask 是显式逃生舱(不硬套任务心智,概念稿风险 #1)。
// 117r-D5:那个逃生舱的【判据】从「kind 是不是 quick_ask」换成「调用方有没有这条线程的事实」
// (factsUnknown,默认有事实)。速查是一个 kind,不是一个 state —— 一条速查线程在跑就该说 running、
// 跑完就该说 done;它「是速查」这件事由 kind 说(看板行上的徽标),不再霸占状态位。
//
// go 条件 #1(状态可信):每个状态只从【权威字段】派生 —— 持久化 mission 账本(autoMode/result/
// budgetExhaustedAt)、持久化 Intervention 计数(pending)、会话 kind、run 快照/活标志;绝不读
// assistant 文本猜。activeTurn/run.live 是内存叠加的活标志(与 /api/agent-runs 的 live 同型),
// 仅用于「进行中」增强,不是终态判据。每条派生带 sources 证据(评审与 PoC tooltip 可查来源)。
//
// 双导出:浏览器挂 window.MissionState(PoC 与将来新壳层共用);node module.exports(e2e 直接 require
// 跑纯函数,不起浏览器)。零依赖,与全仓前端纪律一致。
// ─────────────────────────────────────────────────────────────────────────────
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.MissionState = api;
})(typeof window !== 'undefined' ? window : null, function () {

  const STATES = ['dispatching', 'running', 'needs_you', 'done', 'stopped', 'quick_ask'];
  // 117q-B3b（30 号文 §4.4）：LABELS 是服务端 06i-steward-core.js STEWARD_STATE_LABELS 那份表
  // 的抄写件镜像 —— 留着是为了让两边 derive* 返回值形状对齐（06i 的 label 字段真有人读，见服务端
  // 那一侧）。用户可见的人话一律走 t('mission.state.*')（steward-board.js / steward-drawer.js
  // 两处 stateLabel() 都查这一组键；121-K1 前还有交办台那第三处），前端任何地方都不许读本文件 LABELS
  // 或 deriveMissionState().label —— 那样会绕开 i18n，英文界面会看到中文。
  const LABELS = {
    dispatching: '交办中', running: '进行中', needs_you: '需要你',
    done: '已收工', stopped: '已停工', quick_ask: '速问',
  };

  function pendingTotal(p) {
    const o = (p && typeof p === 'object') ? p : {};
    return (Number(o.permissions) || 0) + (Number(o.questions) || 0) + (Number(o.plans) || 0) + (Number(o.pool) || 0);
  }

  // 判定表(架构还债批 4):自上而下【第一条命中】的规则决定状态,顺序即优先级。
  // 服务端 06i-steward-core.js 的 STEWARD_THREAD_STATE_RULES 是本表的抄写件(服务端产物是单文件拼接、
  // 打包进 pkg,拉不进本文件):两边的规则 id、顺序与判据逐条相同,由
  // dev-harness/unit/thread-state-differential.test.js 在【整张证据网格】上逐格比对两份输出钉住 ——
  // 改判据必须两边同改,少改一边那件测试就红。
  const RULES = [
    // 0. 事实未知的逃生舱:调用方明说「我没有这条线程的事实」时,不硬套五态(概念稿风险 #1 的
    // 落点仍在,只是判据从 kind 换成了 factsUnknown —— 117r-D5,理由见下面那条证据键的注释)。
    { id: 'facts_unknown', state: 'quick_ask', when: s => s.factsUnknown },
    // 1. 需要你:有未决 Intervention 永远最先亮(鎏金)——哪怕任务同时在跑/已停,等你拿主意是最高打扰级。
    { id: 'pending', state: 'needs_you', when: s => s.pendingTotal > 0 },
    // 2. 任务达标后仍可能在验收、收尾或接着跑下一回合。只认真实执行、排队或未暂停的班组。
    // 3. 没有活执行时才读完成章，避免遗留的 until-done 驱动档或看管标记让已完成任务永远在跑。
    { id: 'live', state: 'running', when: s => s.activeTurn || s.queued || s.liveRuns > 0 },
    { id: 'result_complete', state: 'done', when: s => s.resultStatus === 'complete' },
    { id: 'driver', state: 'running', when: s => s.autoMode === 'until-done' },
    // 4. 交办中:立了单但还没有任何执行痕迹(无 run、无回合、无里程碑完成)——刚交办待启动。
    { id: 'untouched', state: 'dispatching',
      when: s => s.runCount === 0 && s.turnSeq === 0 && s.milestonesDone === 0 && s.resultStatus !== 'stopped' },
    // 4b. 117p-S2:无账本线程(没有里程碑、没有结果章、没有班组)跑过回合且此刻没在跑 -> 已收工;
    // 末回合 ok:false 或 aborted -> 已停工;账缺席(lastTurn 为 null)按成功算,与 13i 的
    // @sessionTurn 解析器「账缺席一律 done」同口径。有账本的 2.0 任务单语义一个字不变。
    { id: 'ledgerless_ran', state: s => (s.lastTurnFailed ? 'stopped' : 'done'), when: s => s.ledgerless && s.turnSeq > 0 },
    // 4c. 3.1 走查(管家交办两步任务跑成功之后报「已停工」):有账本的线程,盖得住当前回合的末回合账
    // 【明说成功】(lastTurnOk,账缺席不算 —— 有账本的线程不靠「缺席按成功」推断),没人叫停(没有 stopped
    // 结果章)、驱动档是 off -> 已收工。验收项还没齐是【显示层】的事实(thread-facts threadAwaitingReview
    // 把它说成「待验收」),不是「停工」:修前这一格掉进兜底,左右栏与卡头把一次成功的交付说成红色的
    // 「已停工」。暂停与预算耗尽(两者都把驱动档置 supervised,06e/02 missionControl)、用户停止、末回合
    // 失败仍落兜底。budgetExhausted 不进判据:budgetExhaustedAt 是「本任务曾经耗尽过」的常驻标记,
    // 再武装后也不清,拿它判「此刻在待命」会把之后跑成功的回合说错;此刻的待命由驱动档说。
    // 3.1 复审:末回合账只说得出「协调那一回合收得干不干净」—— 管家交办的多步任务里,协调回合把班组运行交出去、
    // 等它收尾、再如实总结,运行被叫停或某一步失败,那一回合照样 ok:true。于是再要一条:最近一次班组运行没有
    // 停在半路(lastRunIncomplete 为假,判据见下面 runIncomplete)。修前被叫停 / 失败的两步任务被四面一起说成「待验收」。
    { id: 'ledger_delivered', state: 'done',
      when: s => !s.ledgerless && s.turnSeq > 0 && s.lastTurnOk && !s.lastRunIncomplete && s.autoMode === 'off' && s.resultStatus !== 'stopped' },
    // 5. 已停工:其余一切 —— 结果章 stopped / 预算耗尽(supervised 待命)/ 用户停驱(idle)——诚实:活没在干。
    { id: 'fallback', state: 'stopped', when: () => true },
  ];
  const RULE_IDS = RULES.map(r => r.id);

  // 归一化输入(卡片与详情快照都可适配进来,见 fromCard/fromSnapshot):
  //   { kind, autoMode, budgetExhausted, resultStatus, pending, activeTurn, queued, liveRuns, runCount, turnSeq,
  //     milestonesTotal, milestonesDone, ledgerless, lastTurnFailed, lastTurnOk, lastRunIncomplete }
  function deriveMissionState(n) {
    const src = {
      // 117r-D5:kind 自此【只是证据】,不再参与判定 —— 「这条线程是什么」(kind)和「它在干什么」
      // (state)是两回事,把前者塞进五态正是 ①②③ 三条毛病的同一个根因。默认值留着不动:它对
      // state 已经完全无害(下面的守卫不读它),动它反而会改掉 sources 里那条已被消费的证据形状。
      kind: n.kind || 'quick_ask',
      autoMode: n.autoMode || 'off',
      budgetExhausted: n.budgetExhausted === true,
      resultStatus: n.resultStatus || '',
      pendingTotal: pendingTotal(n.pending),
      activeTurn: n.activeTurn === true,
      queued: n.queued === true,   // hunt3:与 06i deriveStewardThreadState 同一个证据键
      liveRuns: Math.max(0, Number(n.liveRuns) || 0),
      runCount: Math.max(0, Number(n.runCount) || 0),
      turnSeq: Math.max(0, Number(n.turnSeq) || 0),
      milestonesTotal: Math.max(0, Number(n.milestonesTotal) || 0),
      milestonesDone: Math.max(0, Number(n.milestonesDone) || 0),
      // 117p-S2(30 号文 §8.3):无账本线程的两个新证据键。ledgerless 的唯一判据是卡片
      // status === 'none'(13d missionCardStatus(null) 的返回值)/ 会话头没有 mission 容器 ——
      // 不许用 milestonesTotal === 0 之类的近似,那会把还没定里程碑的 2.0 任务单误判成无账本线程。
      ledgerless: n.ledgerless === true,
      lastTurnFailed: n.lastTurnFailed === true,
      // 3.1 走查:末回合账【在场且盖得住、且成功】。与 lastTurnFailed 不是互补:两者都为假 = 账缺席。
      lastTurnOk: n.lastTurnOk === true,
      // 3.1 复审:这条线程最近一次班组运行没跑成(判据见 runIncomplete)。只有 ledger_delivered 读它。
      lastRunIncomplete: n.lastRunIncomplete === true,
      // 117r-D5(用户第八轮走查③的三条子症状):守卫从「是不是速查」换成「调用方手上有没有这条
      // 线程的事实」。默认【有事实】—— 只有明说 factsUnknown:true 的调用面才短路(全仓唯一一处:
      // 13d buildMissionAggregateRows 那条「没卡片、也不是 mission 会话」的 else 支,它刻意不读
      // 会话头以省 I/O,注释就写在那里)。于是 'quick_ask' 退回它唯一诚实的语义:【事实未知】,
      // 而不是「这是一条速查线程」。速查这个身份仍然在,它活在 kind 上(看板行上的徽标读它)。
      factsUnknown: n.factsUnknown === true,
    };
    const rule = RULES.find(r => r.when(src));
    const state = typeof rule.state === 'function' ? rule.state(src) : rule.state;
    return { state, label: LABELS[state] || state, sources: src };
  }

  // hunt2-steward ④:末回合的成败账只在盖得住当前回合(lastTurn.seq >= turnSeq)时才算数。
  // **本函数是 06i stewardCoveringLastTurn 的抄写件**,改一边必须同刀改另一边
  // (unit/thread-state-differential.test.js 的 [D4] 在卡片网格上逐格比对两边输出)。
  function coveringLastTurn(last, turnSeq) {
    if (!last || typeof last !== 'object') return null;
    return Math.max(0, Number(last.seq) || 0) >= Math.max(0, Number(turnSeq) || 0) ? last : null;
  }

  // 3.1 复审:最近一次班组运行(卡片 lastRun,13d missionRunDigest 的摘要)「没跑成」—— 终态但不是 succeeded
  // (失败 / 部分 / 停止 / 中断 / 取消),或此刻停在暂停里。白名单而不是「不是 succeeded」:在途状态(running /
  // queued)与接力主控记录的 relay_ready 都不是「没跑成」;kind 'thread_relay' 是接力链的主控记录(住在源线程名下、
  // 自己不执行),它的取消说的是下游,不算这条线程自己的活。
  // **本函数是 06i stewardRunIncomplete 的抄写件**,改一边必须同刀改另一边
  // (unit/thread-state-differential.test.js 的 [D4]/[D8] 在卡片网格上逐格比对两边输出)。
  // 'unreadable':最近一次运行的文件读不出(服务端 08 missionLatestRun),不能说它跑成了。
  const RUN_INCOMPLETE_STATUSES = ['failed', 'partial', 'stopped', 'interrupted', 'cancelled', 'paused', 'unreadable'];
  function runIncomplete(run) {
    if (!run || typeof run !== 'object') return false;
    if (String(run.kind || '') === 'thread_relay') return false;
    return run.paused === true || RUN_INCOMPLETE_STATUSES.includes(String(run.status || ''));
  }

  // 列表卡片(/api/missions 的 card)适配。
  function fromCard(card) {
    const m = (card && card.mission) || {};
    const lr = (card && card.lastRun) || null;
    const lastTurn = coveringLastTurn(card && card.lastTurn, card && card.turnSeq);
    return deriveMissionState({
      // 121-K3:身份取卡片的 `quick` 格,不再取 `kind`。**本行是 06i stewardThreadStateFromCard 的
      // 抄写件**(§11.15.4 纪律,unit/thread-state-quick-kind.test.js 钉两份输出逐字相等),
      // 服务端那一份改了这里就必须跟着改 —— 理由写在 06i 与 13d buildMissionCard 的 quick 注释里:
      // K3 之后普通会话也有卡片,而 sessionKind 对它们同样返回 'quick_ask'(档位),
      // 与「这是一条速查线程」(身份)分了家。kind 仍然不参与五态判定(117r-D5),只是证据那一格。
      kind: (card && card.quick === true) ? 'quick_ask' : 'mission',
      autoMode: m.autoMode,
      budgetExhausted: m.budgetExhausted === true,
      resultStatus: (m.result && m.result.status) || '',
      pending: card && card.pending,
      activeTurn: !!(card && (card.activeTurn === true || card.execution?.driverRunId)),
      queued: card && card.queued === true,
      liveRuns: lr && lr.live && !lr.paused ? 1 : 0,
      runCount: card && card.runCount,
      // 117p-S2:卡片自 13e schema 4 起带 turnSeq / lastTurn(13d buildMissionCard 的会话头投影)。
      // 旧索引里的存量卡片没有这两个键 -> turnSeq 归一成 0、lastTurnFailed false,行为退回修前,
      // 升号强制整份重建正是为了让它们刷新(见 13e PRETENDER_INDEX_SCHEMA 注释)。
      turnSeq: card && card.turnSeq,
      ledgerless: !!(card && card.status === 'none'),
      lastTurnFailed: !!(lastTurn && (lastTurn.ok === false || lastTurn.aborted === true)),
      lastTurnOk: !!(lastTurn && lastTurn.ok !== false && lastTurn.aborted !== true),
      lastRunIncomplete: runIncomplete(lr),
      milestonesTotal: m.milestonesTotal,
      milestonesDone: m.done,
    });
  }

  // 详情快照(/api/missions/:id 的 snapshot)适配。
  function fromSnapshot(snap) {
    const m = (snap && snap.mission) || {};
    const runs = Array.isArray(snap && snap.runs) ? snap.runs : [];
    const acc = (snap && snap.acceptance) || {};
    return deriveMissionState({
      kind: (snap && snap.kind) || 'mission',
      autoMode: m.autoMode,
      budgetExhausted: m.budgetExhaustedAt ? true : false,
      resultStatus: (snap && snap.result && snap.result.status) || (m.result && m.result.status) || '',
      pending: snap && snap.pending,
      activeTurn: !!(snap && (snap.activeTurn === true || snap.execution?.driverRunId)),
      queued: snap && snap.queued === true,
      liveRuns: runs.filter(r => r && r.live && !r.paused).length,
      runCount: runs.length,
      turnSeq: snap && snap.cursor && snap.cursor.turnSeq,
      milestonesTotal: acc.total,
      milestonesDone: acc.done,
    });
  }

  return { STATES, LABELS, RULE_IDS, deriveMissionState, fromCard, fromSnapshot };
});
