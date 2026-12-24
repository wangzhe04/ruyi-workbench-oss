'use strict';
// 架构还债批 4:线程五态的两份抄写件(服务端 06i deriveStewardThreadState / stewardThreadStateFromCard 与
// 前端 public/js/mission-state.js deriveMissionState / fromCard)改成【同 id、同顺序】的判定表之后,
// 由本件在整张证据网格上逐格比对,替掉 steward-tools.static.e2e.js ⑥ 那把按源码字面量对账的锁。
//   [D1] 两边规则 id 与顺序相同(前端运行时导出 RULE_IDS;服务端表未导出,结构性读 06i 源码的表)。
//   [D2] 证据网格(每个判据键取遍它在判定里能区分的边界值,笛卡尔积)上两边 state/sources/label 逐格相同。
//   [D3] 用独立分支链检查优先级，完成章不能遮挡真实回合、排队与未暂停班组。
//   [D4] 卡片适配器:由网格派生的卡片形状上 fromCard 两边逐格相同。
//   [D5] hunt2-steward ④:末回合成败账只在盖得住当前回合(lastTurn.seq >= turnSeq)时才算数,两边同判。
//   [D6] hunt3:queued(回合排在管家仲裁器里,还没进 activeChildren)与 activeTurn 同进 live 规则 —— 网格多一根轴,
//        对照神谕同刀补上这一格(修前排队中的线程被报成「已收工」)。
//   [D7] 3.1 走查(管家交办两步任务跑成功之后报「已停工」):有账本的线程,末回合账盖得住且成功、没人叫停、
//        驱动档 off -> ledger_delivered 落「已收工」。网格多一根 lastTurnOk 轴,对照神谕同刀补上;
//        暂停 / 预算待命(都是 supervised)/ 停止章 / 末回合失败 / 账缺席仍落兜底「已停工」(两边同判,卡片与会话头两个适配器都过)。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { constBlock } = require('../lib/source-slice');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-thread-state-diff-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.RUYI_HOME = root;
const APP = path.resolve(__dirname, '../../ruyi-workbench/app');
const srv = require(path.join(APP, 'server.js'));
const MissionState = require(path.join(APP, 'public', 'js', 'mission-state.js'));

// 独立写出优先级，防止前后端两张表一起改错。
function expectedState(src) {
  let state;
  if (src.factsUnknown) state = 'quick_ask';
  else if (src.pendingTotal > 0) state = 'needs_you';
  else if (src.activeTurn || src.queued || src.liveRuns > 0) state = 'running';
  else if (src.resultStatus === 'complete') state = 'done';
  else if (src.autoMode === 'until-done') state = 'running';
  else if (src.runCount === 0 && src.turnSeq === 0 && src.milestonesDone === 0 && src.resultStatus !== 'stopped') state = 'dispatching';
  else if (src.ledgerless && src.turnSeq > 0) state = src.lastTurnFailed ? 'stopped' : 'done';
  // 3.1 走查(ledger_delivered):与判定表同刀补上的这一格。
  else if (!src.ledgerless && src.turnSeq > 0 && src.lastTurnOk && !src.lastRunIncomplete && src.autoMode === 'off' && src.resultStatus !== 'stopped') state = 'done';
  else state = 'stopped';
  return state;
}

// 每个键取遍判定里能区分的值;kind/budgetExhausted/milestonesTotal 不参与判定,但进 sources,也一并过网格。
// 3.1 走查:ledger_delivered 同时看末回合和最近一次班组执行。
const AXES = {
  factsUnknown: [false, true],
  pending: [undefined, {}, { questions: 1 }, { permissions: 0, plans: 2 }],
  resultStatus: ['', 'complete', 'stopped'],
  activeTurn: [false, true],
  queued: [false, true],
  autoMode: [undefined, 'off', 'until-done', 'supervised'],
  liveRuns: [0, 1],
  runCount: [0, 1, 2],
  turnSeq: [0, 1, 3],
  milestonesDone: [0, 1],
  ledgerless: [false, true],
  lastTurnFailed: [false, true],
  lastTurnOk: [false, true],
  lastRunIncomplete: [false, true],
  kind: [undefined, 'mission', 'quick_ask'],
};

function* grid() {
  const keys = Object.keys(AXES);
  const idx = keys.map(() => 0);
  while (true) {
    const input = {};
    keys.forEach((k, i) => { const v = AXES[k][idx[i]]; if (v !== undefined) input[k] = v; });
    yield input;
    let i = keys.length - 1;
    while (i >= 0 && ++idx[i] === AXES[keys[i]].length) { idx[i] = 0; i--; }
    if (i < 0) return;
  }
}

test('[D1] 两边判定表的规则 id 与顺序相同', () => {
  const front = MissionState.RULE_IDS;
  assert.ok(Array.isArray(front) && front.length >= 7, '前端导出 RULE_IDS');
  const block = constBlock(fs.readFileSync(path.join(APP, 'src', '06i-steward-core.js'), 'utf8'), 'STEWARD_THREAD_STATE_RULES');
  assert.ok(block.length > 200, '切到了服务端 STEWARD_THREAD_STATE_RULES');
  const server = [...block.matchAll(/\bid: '([a-z_]+)'/g)].map(m => m[1]);
  assert.deepEqual(server, front);
  assert.equal(front[front.length - 1], 'fallback', '兜底规则排在最后');
});

test('[D2][D3] 证据网格上两份抄写件逐格相同,且与独立分支链同态', () => {
  let cells = 0;
  const seen = new Set();
  for (const input of grid()) {
    const a = srv.deriveStewardThreadState(input);
    const b = MissionState.deriveMissionState(input);
    cells++;
    seen.add(a.state);
    const where = JSON.stringify(input);
    assert.equal(a.state, b.state, `state 不同 @ ${where}`);
    assert.deepEqual(a.sources, b.sources, `sources 不同 @ ${where}`);
    // 人话两边只在 quick_ask 上有意不同(服务端「速查中」/ 前端「速问」,见 thread-state-quick-kind.test.js)。
    if (a.state !== 'quick_ask') assert.equal(a.label, b.label, `label 不同 @ ${where}`);
    assert.equal(a.state, expectedState(a.sources), `判定表与独立分支链不同态 @ ${where}`);
  }
  assert.ok(cells > 10000, `网格够大(${cells} 格)`);
  assert.deepEqual([...seen].sort(), [...MissionState.STATES].sort(), '网格覆盖到了每一个状态');
});

test('[D4] 卡片适配器两边逐格相同', () => {
  let cells = 0;
  for (const input of grid()) {
    if (input.factsUnknown || input.kind !== undefined) continue;   // 卡片没有 factsUnknown 这一格;kind 由 quick 决定
    // 末回合与运行结果由下面的 lastTurn / lastRun 逐一枚举，网格跳过重复组合。
    if (input.lastTurnFailed || input.lastTurnOk || input.lastRunIncomplete) continue;
    for (const quick of [false, true]) {
      for (const lastRun of [null, { live: true, paused: false }, { live: true, paused: true }, { status: 'partial' }, { status: 'succeeded' }]) {
        // hunt2-steward ④:带 seq 的两格 —— seq 0 在 turnSeq>0 的格上是过期账(不算数),seq 9 恒盖得住。
        // 3.1 走查:补一格「盖得住且成功」(seq 9 ok) —— ledger_delivered 只认这一种账。
        for (const lastTurn of [null, { ok: true }, { ok: false }, { ok: true, aborted: true }, { seq: 0, ok: false }, { seq: 9, ok: false }, { seq: 9, ok: true, aborted: true }, { seq: 9, ok: true }]) {
          const card = {
            quick,
            status: input.ledgerless ? 'none' : 'active',
            pending: input.pending,
            activeTurn: input.activeTurn,
            queued: input.queued,
            runCount: input.runCount,
            turnSeq: input.turnSeq,
            lastRun,
            lastTurn,
            mission: {
              autoMode: input.autoMode,
              budgetExhausted: input.kind === 'mission',
              result: input.resultStatus ? { status: input.resultStatus } : null,
              milestonesTotal: input.milestonesDone ? 2 : 0,
              done: input.milestonesDone,
            },
          };
          const a = srv.stewardThreadStateFromCard(card);
          const b = MissionState.fromCard(card);
          cells++;
          assert.equal(a.state, b.state, `fromCard state 不同 @ ${JSON.stringify(card)}`);
          assert.deepEqual(a.sources, b.sources, `fromCard sources 不同 @ ${JSON.stringify(card)}`);
        }
      }
    }
  }
  assert.ok(cells > 10000, `卡片网格够大(${cells} 格)`);
  assert.equal(srv.stewardThreadStateFromCard(null).state, MissionState.fromCard(null).state, 'null 卡片两边同态');
});

test('[D6] 排队中的回合算进行中(两边同判,优先于结果章，低于待决)', () => {
  const idle = { status: 'none', turnSeq: 2, runCount: 0, lastTurn: null, mission: {} };
  assert.equal(srv.stewardThreadStateFromCard(idle).state, 'done', '前提:空闲的无账本线程 -> done');
  assert.equal(MissionState.fromCard(idle).state, 'done');
  const queued = { ...idle, queued: true };
  assert.equal(srv.stewardThreadStateFromCard(queued).state, 'running', '服务端卡片:排队中 -> running');
  assert.equal(MissionState.fromCard(queued).state, 'running', '前端卡片:排队中 -> running');
  assert.equal(MissionState.fromSnapshot({ queued: true, mission: {}, cursor: { turnSeq: 2 } }).state, 'running', '前端详情快照同判');
  assert.equal(srv.stewardThreadStateFromHead({ id: 'sess_bbbbbbbbbbbbbbbb', turnSeq: 2 }, { kind: 'mission', queued: true }).state, 'running', '会话头适配器同判');
  for (const input of [{ queued: true, pending: { questions: 1 } }, { queued: true, resultStatus: 'complete' }]) {
    assert.equal(srv.deriveStewardThreadState(input).state, MissionState.deriveMissionState(input).state);
    assert.equal(srv.deriveStewardThreadState(input).state, input.pending ? 'needs_you' : 'running');
  }
});

test('[D5] 过期的末回合成败账不算数(卡片 / 会话头两个适配器,两边同判)', () => {
  // 管家第 1 回合失败留下 ok:false;之后用户在 2.0 里自己跑成功了第 2、3 回合(用户回合不写这份账)。
  const stale = { quick: false, status: 'none', turnSeq: 3, runCount: 0, lastTurn: { seq: 1, ok: false, aborted: false }, mission: {} };
  assert.equal(srv.stewardThreadStateFromCard(stale).state, 'done', '服务端卡片:过期账 -> done');
  assert.equal(MissionState.fromCard(stale).state, 'done', '前端卡片:过期账 -> done');
  const covering = { ...stale, lastTurn: { seq: 3, ok: false, aborted: false } };
  assert.equal(srv.stewardThreadStateFromCard(covering).state, 'stopped', '服务端卡片:盖得住的失败账 -> stopped');
  assert.equal(MissionState.fromCard(covering).state, 'stopped', '前端卡片:盖得住的失败账 -> stopped');
  const head = { id: 'sess_aaaaaaaaaaaaaaaa', turnSeq: 3, stewardLastTurn: { seq: 1, ok: false, aborted: false, errorClass: 'idle_timeout' } };
  assert.equal(srv.stewardThreadStateFromHead(head, { kind: 'mission' }).state, 'done', '会话头:过期账 -> done');
  assert.equal(srv.stewardThreadStateFromHead({ ...head, stewardLastTurn: { seq: 3, ok: false } }, { kind: 'mission' }).state, 'stopped', '会话头:盖得住的失败账 -> stopped');
});

test('[D7] 有账本、末回合成功的线程落「已收工」(卡片 / 会话头两个适配器,两边同判)', () => {
  // 管家交办的两步任务:前端立了两条验收里程碑(都还 pending,驱动档 off),管家发起的第 1 回合成功收尾。
  const delivered = { quick: false, status: 'idle', turnSeq: 1, runCount: 1, lastRun: { live: false },
    lastTurn: { seq: 1, ok: true, aborted: false }, mission: { autoMode: 'off', milestonesTotal: 2, done: 0, result: null } };
  for (const [name, fn] of [['服务端', srv.stewardThreadStateFromCard], ['前端', MissionState.fromCard]]) {
    assert.equal(fn(delivered).state, 'done', `${name}卡片:成功交付 -> done(修前掉进兜底报「已停工」)`);
    assert.equal(fn({ ...delivered, lastTurn: null }).state, 'stopped', `${name}卡片:有账本时账缺席不推断成功 -> stopped`);
    assert.equal(fn({ ...delivered, lastTurn: { seq: 1, ok: false } }).state, 'stopped', `${name}卡片:末回合失败 -> stopped`);
    assert.equal(fn({ ...delivered, lastTurn: { seq: 1, ok: true, aborted: true } }).state, 'stopped', `${name}卡片:末回合被叫停 -> stopped`);
    assert.equal(fn({ ...delivered, lastTurn: { seq: 0, ok: true } }).state, 'stopped', `${name}卡片:过期的成功账不算数 -> stopped`);
    assert.equal(fn({ ...delivered, mission: { ...delivered.mission, autoMode: 'supervised' } }).state, 'stopped', `${name}卡片:暂停 -> stopped`);
    assert.equal(fn({ ...delivered, mission: { ...delivered.mission, autoMode: 'supervised', budgetExhausted: true } }).state, 'stopped', `${name}卡片:预算待命 -> stopped`);
    // budgetExhaustedAt 是「曾经耗尽过」的常驻标记(再武装不清):驱动档已回到 off、之后的回合跑成功了,就是收工。
    assert.equal(fn({ ...delivered, mission: { ...delivered.mission, budgetExhausted: true } }).state, 'done', `${name}卡片:耗尽过、此刻不在待命 -> done`);
    assert.equal(fn({ ...delivered, mission: { ...delivered.mission, autoMode: 'until-done' } }).state, 'running', `${name}卡片:驱动中仍是 running`);
    assert.equal(fn({ ...delivered, mission: { ...delivered.mission, result: { status: 'stopped' } } }).state, 'stopped', `${name}卡片:用户停止章 -> stopped`);
    assert.equal(fn({ ...delivered, pending: { questions: 1 } }).state, 'needs_you', `${name}卡片:待决仍最先亮`);
    assert.equal(fn({ ...delivered, activeTurn: true }).state, 'running', `${name}卡片:在跑仍是 running`);
  }
  const head = { id: 'sess_cccccccccccccccc', turnSeq: 1, mission: { autoMode: 'off', milestones: [{ id: 'a', status: 'pending' }], result: null },
    stewardLastTurn: { seq: 1, ok: true, aborted: false } };
  assert.equal(srv.stewardThreadStateFromHead(head, { kind: 'mission' }).state, 'done', '会话头:成功交付 -> done');
  assert.equal(srv.stewardThreadStateFromHead({ ...head, stewardLastTurn: null }, { kind: 'mission' }).state, 'stopped', '会话头:账缺席 -> stopped');
  assert.equal(srv.stewardThreadStateFromHead({ ...head, stewardLastTurn: { seq: 1, ok: false } }, { kind: 'mission' }).state, 'stopped', '会话头:失败 -> stopped');
  assert.equal(srv.stewardThreadStateFromHead({ ...head, mission: { ...head.mission, result: { status: 'stopped' } } }, { kind: 'mission' }).state, 'stopped', '会话头:停止章 -> stopped');
  assert.equal(MissionState.RULE_IDS.indexOf('ledger_delivered'), MissionState.RULE_IDS.indexOf('fallback') - 1, '新规则排在兜底之前');
});

test('[D8] 协调回合成功不代表班组跑完，卡片、会话头同判', () => {
  const turn = { seq: 2, ok: true };
  const head = { turnSeq: 2, stewardLastTurn: turn, mission: { autoMode: 'off', milestones: [{ status: 'pending' }] } };
  const card = { turnSeq: 2, status: 'idle', lastTurn: turn, mission: { autoMode: 'off', milestonesTotal: 1 } };
  for (const status of ['stopped', 'partial', 'failed', 'interrupted', 'cancelled', 'paused', 'unreadable', 'succeeded']) {
    const incomplete = status !== 'succeeded';
    const expected = incomplete ? 'stopped' : 'done';
    assert.equal(srv.stewardThreadStateFromHead(head, { lastRunIncomplete: incomplete }).state, expected, '会话头 ' + status);
    for (const fromCard of [srv.stewardThreadStateFromCard, MissionState.fromCard]) {
      const row = { ...card, lastRun: { live: false, status } };
      assert.equal(fromCard(row).state, expected, '卡片 ' + status);
      assert.equal(fromCard(row).sources.lastRunIncomplete, incomplete);
      assert.equal(fromCard({ ...row, activeTurn: true }).state, 'running');
      assert.equal(fromCard({ ...row, pending: { permissions: 1 } }).state, 'needs_you');
      assert.equal(fromCard({ ...row, lastRun: { kind: 'thread_relay', status } }).state, 'done', '接力主控不算本线程的执行');
    }
  }
});

test('[D9] 交付与验收分开，卡片、会话头、管家人话与多线程任务行一致', async () => {
  const { threadAwaitingReview, missionDisplayState } = await import(require('node:url').pathToFileURL(path.join(APP, 'public/js/thread-facts.js')).href);
  const { stewardThreadAwaitingReview, stewardThreadDisplayLabel, buildStewardDigestLine } = require('../lib/server-internals')
    .loadServerInternals(['stewardThreadAwaitingReview', 'stewardThreadDisplayLabel', 'buildStewardDigestLine']);
  for (const completed of [0, 1, 2]) for (const ok of [false, true]) for (const ledger of [false, true]) {
    const lastTurn = { seq: 3, ok };
    const mission = ledger ? { autoMode: 'off', milestones: [0, 1].map(i => ({ status: i < completed ? 'done' : 'pending' })) } : null;
    const card = { status: !ledger ? 'none' : completed === 2 ? 'complete' : 'idle', turnSeq: 3, lastTurn,
      mission: ledger ? { autoMode: 'off', done: completed, milestonesTotal: 2 } : {} };
    const expected = ledger && ok && completed < 2;
    assert.equal(threadAwaitingReview(card, MissionState.fromCard(card).state), expected);
    for (const derived of [srv.stewardThreadStateFromHead({ turnSeq: 3, stewardLastTurn: lastTurn, mission }), srv.stewardThreadStateFromCard(card)]) {
      assert.equal(stewardThreadAwaitingReview(derived), expected);
      assert.equal(stewardThreadDisplayLabel(derived), expected ? '待验收' : derived.label);
      const line = buildStewardDigestLine({ state: derived.state, awaitingReview: stewardThreadAwaitingReview(derived) });
      assert.equal(line.includes('待验收'), expected);
    }
  }
  assert.equal(missionDisplayState('done', ['done', 'review']), 'review');
  assert.equal(missionDisplayState('done', ['review', 'review']), 'review');
  assert.equal(missionDisplayState('done', ['done', 'done']), 'done');
  for (const state of ['running', 'needs_you', 'stopped', 'dispatching']) assert.equal(missionDisplayState(state, ['review', state]), state);
});

test('完成章不能盖过正在跟进的回合；只有看管标志和旧驱动档时正常收工', () => {
  const finished = { status: 'complete', watched: true, turnSeq: 3,
    mission: { result: { status: 'complete' }, autoMode: 'until-done', done: 2, milestonesTotal: 2 } };
  for (const fromCard of [srv.stewardThreadStateFromCard, MissionState.fromCard]) {
    for (const extra of [{ activeTurn: true }, { queued: true }, { lastRun: { live: true } },
      { execution: { driverRunId: 'new', phase: 'starting' } }]) {
      const row = { ...finished, ...extra };
      assert.equal(fromCard(row).state, 'running');
      assert.equal(fromCard({ ...row, pending: { questions: 1 } }).state, 'needs_you');
      assert.equal(srv.aggregateMissionState(['done', fromCard(row).state]), 'running');
    }
    assert.equal(fromCard(finished).state, 'done');
    assert.equal(fromCard({ ...finished, lastRun: { live: true, paused: true } }).state, 'done');
  }
  assert.equal(MissionState.fromSnapshot({ ...finished, runs: [{ live: true }] }).state, 'running');
  assert.equal(MissionState.fromSnapshot(finished).state, 'done');
});
