'use strict';
// v2.6.2 压缩标记合并/零收益门槛/重入滞回/token 读数尾零 —— 全部离线单测(不依赖模型)。
// 背景真机数据:sess_fe3de15dfc3b8354 在 337 行里堆了 251 条 🗜 标记(163 条连着重复);
// sess_3739c44a43ccb2cb 连续 26 条夹着 0 条对话,后半段全是「蒸发 1 条:106K→约106K」的空转。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-compact-marker-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
const app = path.resolve(__dirname, '../../ruyi-workbench/app');
const srv = require(path.join(app, 'server.js'));
const { readServerSource } = require('../src-reader');
const source = readServerSource();
after(() => fs.rmSync(root, { recursive: true, force: true }));

const { fmtTokensServer: f, upsertCompactMarker, openCompactMarker, COMPACT_MARKER_MIN_SAVED_TOKENS } = srv;

test('token 读数只剥小数尾零,整百整千整数不得错报 10 倍', () => {
  assert.equal(f(110000), '110K');   // 旧实现输出 11K
  assert.equal(f(100000), '100K');   // 旧实现输出 1K
  assert.equal(f(120000), '120K');
  assert.equal(f(105000), '105K');
  assert.equal(f(99950), '100K');    // 取整后整百同样不可剥
  assert.equal(f(1100000), '1.1M');
  assert.equal(f(10e6), '10M');      // 旧实现输出 1M
  // 小数截尾语义保持
  assert.equal(f(82500), '82.5K');
  assert.equal(f(82000), '82K');
  assert.equal(f(995), '995');
});

function msg(i, role, extra = {}) { return { id: `m${i}`, role, ...extra }; }

test('同一压缩集原位合并:行数不增,起点保留,计数累计', () => {
  const session = { messages: [msg(0, 'user', { content: '跑任务' })] };
  const m1 = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 70, saved: 28000, beforeTokens: 105000, afterTokens: 76800 });
  assert.equal(session.messages.length, 2);
  assert.ok(m1.compactMeta.passes === 1);
  const m2 = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 16, saved: 4000, beforeTokens: 108000, afterTokens: 92000 });
  const m3 = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 15, saved: 5000, beforeTokens: 106000, afterTokens: 91600 });
  assert.equal(m1, m2); assert.equal(m2, m3);
  assert.equal(session.messages.length, 2, '三次触发仍只有一行标记');
  assert.deepEqual(m3.compactMeta, { passes: 3, evaporated: 101, reseeded: false, beforeTokens: 105000, afterTokens: 91600 });
  assert.match(m3.content, /🗜 自动压缩 ×3/);
  assert.match(m3.content, /蒸发旧工具结果 101 条＋摘要重播种|蒸发旧工具结果 101 条/);
  assert.match(m3.content, /105K→约 91\.6K（估算）/);
});

test('合并压缩记录只展示最新待办计数，不带入原文', () => {
  const session = { messages: [], todos: [{ status: 'done' }, { status: 'in_progress', text: 'PRIVATE' }, { status: 'pending' }] };
  const opts = { kind: 'auto', label: '自动压缩', beforeTokens: 90000, afterTokens: 60000 };
  const marker = upsertCompactMarker(session, opts);
  assert.equal(marker.compactMeta.todosDone, 1);
  assert.equal(marker.compactMeta.todosOpen, 2);
  assert.doesNotMatch(JSON.stringify(marker), /PRIVATE/);
  session.todos = [];
  upsertCompactMarker(session, opts);
  assert.equal(marker.compactMeta.todosOpen, undefined);
  assert.equal(marker.compactMeta.todosDone, undefined);
});

test('对话行闭环压缩集:user/assistant 之后才允许开新行', () => {
  const session = { messages: [msg(0, 'user', { content: 'x' })] };
  const m1 = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 30, saved: 25000, beforeTokens: 90000, afterTokens: 60000 });
  session.messages.push(msg(2, 'assistant', { content: '回答' }));
  session.messages.push(msg(3, 'user', { content: '继续' }));
  const m2 = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 5, saved: 9000, beforeTokens: 95000, afterTokens: 70000 });
  assert.notEqual(m1, m2);
  assert.equal(session.messages.filter(m => m.source === 'compact').length, 2);
  assert.equal(m1.compactMeta.passes, 1);
  assert.equal(m2.compactMeta.beforeTokens, 95000, '新集以自身起点为准');
});

test('stderr 等噪声行不打断连续性;kind 隔离 auto 与 kimi', () => {
  const session = { messages: [] };
  const m1 = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 3, saved: 3000, beforeTokens: 80000, afterTokens: 70000 });
  session.messages.push({ role: 'system', content: '{"level":"warn"}', source: 'stderr' });
  const m2 = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 1, saved: 1500, beforeTokens: 70000, afterTokens: 68000 });
  assert.equal(m1, m2, '噪声行透明,可并入');
  const k1 = upsertCompactMarker(session, { kind: 'kimi', label: 'Kimi 自动压缩', approx: false, accuracy: '原生会话实测', beforeTokens: 66000, afterTokens: 31000 });
  assert.notEqual(k1, m2, '不同 kind 各开各行');
  assert.match(k1.content, /66K→31K（原生会话实测）/);
  assert.doesNotMatch(k1.content, /约/);
});

test('零收益 pass 不造新行,但可并入已有行审计', () => {
  const session = { messages: [] };
  const r = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 1, saved: 300, beforeTokens: 106000, afterTokens: 105700 });
  assert.equal(r, null, '「蒸发 1 条:106K→106K」不再出现在消息流');
  assert.equal(session.messages.length, 0);
  upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 40, saved: 20000, beforeTokens: 106000, afterTokens: 80000 });
  const linesBefore = session.messages.length;
  const merged = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 1, saved: COMPACT_MARKER_MIN_SAVED_TOKENS - 1, beforeTokens: 80000, afterTokens: 80001 });
  assert.ok(merged, '已有开放行时低收益 pass 并入计数');
  assert.equal(linesBefore, session.messages.length);
  assert.equal(merged.compactMeta.evaporated, 41);
});

test('摘要重播种豁免门槛并可与其余操作并为一行;旧格式标记永不误改', () => {
  const session = { messages: [{ role: 'system', content: '🗜 自动压缩（蒸发旧工具结果 5 条）：90K→约 70K（估算）', createdAt: 'legacy', source: 'compact' }] };
  const legacyTail = session.messages[0];
  const created = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', reseeded: true, beforeTokens: 70000, afterTokens: 31000 });
  assert.notEqual(created, legacyTail, '无 compactMeta 的历史行不可并入(数字重建不了)');
  assert.equal(legacyTail.content, '🗜 自动压缩（蒸发旧工具结果 5 条）：90K→约 70K（估算）', '旧行原样保留');
  assert.match(created.content, /自动压缩（摘要重播种）：70K→约 31K（估算）/);
  const again = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', reseeded: true, beforeTokens: 60000, afterTokens: 30000 });
  assert.equal(created, again, 'reseeded 重复触发同样并入一行');
  assert.match(again.content, /×2/);
});

test('openCompactMarker 只认尾部未闭环行', () => {
  const session = { messages: [] };
  const mk = upsertCompactMarker(session, { kind: 'auto', label: '自动压缩', evaporated: 9, saved: 3000, beforeTokens: 90000, afterTokens: 80000 });
  assert.equal(openCompactMarker(session, 'auto'), mk);
  session.messages.push(msg(9, 'user'));
  assert.equal(openCompactMarker(session, 'auto'), null);
});

// ── 滞回水位:贴线抖动时的每迭代空转必须被水位挡住 ────────────────────────────────
function extract(name) {
  const match = source.match(new RegExp(`^(?:async )?function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `extract ${name}`);
  return match[0];
}
const summaryCalls = { n: 0 };
function autoCompactHarness(estimates, { overhead = 3000, failures = new Map() } = {}) {
  const events = [], saves = [], snapshots = [];
  const ctx = {
    providerConversationContextWindow: () => 131072,
    CompactionPlan: {
      ...srv.CompactionPlan,
      create: ({ config }) => ({ window: 131072, budget: (Number(config && config.autoCompactThreshold) || 0.8) * 131072, summaryTokens: 6144 }),
      reseed: () => [],
    },
    // 只有系统提示那一条(runAutoCompaction 算固定开销、预估重播种下限时各问一次)→ 固定 3000,不占用下面排好的估算序列
    calibratedEstimate: (p, m, h) => (Array.isArray(h) && h.length <= 1 ? overhead : (estimates.shift() ?? estimates.at(-1))),
    compactionSummaryFailures: failures, COMPACTION_SUMMARY_FAILURE_COOLDOWN_MS: 10 * 60 * 1000, // 低水位升级的摘要失败冷却(缺省每个 harness 一张新表)
    // 126-111a:maybeAutoCompact 现在会问一声「L1 边界要不要按 token 预算算」。注进来的是
    // **真函数**(srv 导出的那一个),不是这里另写一份假的 —— 判据只有一处,这条纪律在沙箱里
    // 也得成立。沙箱里缺了它会 ReferenceError,被 maybeAutoCompact 自己的 try/catch 吞成
    // 「没压缩」,于是本文件两条断言红成「该触发却没触发」(实测就是这么红的)。
    evaporateBudgetBoundaryEnabled: srv.evaporateBudgetBoundaryEnabled,
    historyReadDedupEnabled: srv.historyReadDedupEnabled, // 126-111e:同上,注真函数
    compactPrefixReuseEnabled: () => false, // 本件只测滞回与合并;复用前缀写摘要那条路在 compaction-economy.test.js
    // L1「够了」的低水位(compactionPlan.l1SufficientRatio)同样注真规则(规则 JSON 是唯一可审计输入)。
    CONTEXT_GOVERNANCE_RULES: require('../../ruyi-workbench/app/src/context-governance-rules.json'),
    sessionObjectIsStale: srv.sessionObjectIsStale, // 128b:历史快照前判「是不是撤回之前的对象」—— 同上,注真函数(沙箱里缺了它照样红成「没压缩」)
    writeHistorySnapshot: async (...a) => { snapshots.push(a); return 'raw'; },
    rememberObservationSnapshot: async () => {},
    evaporateHistory: history => {
      let n = 0;
      // 蒸发后的占位保持"长内容",模拟真实追加节奏 —— 短占位会让同一会话的后续 pass 无料可蒸。
      for (let i = 0; i < Math.min(3, history.length); i++) if (String(history[i].content || '').length > 10) { history[i].content = '[已蒸发] ' + '长'.repeat(40); n++; }
      return n;
    },
    providerSummaryCall: async () => { summaryCalls.n++; return { ok: false, error: 'summary offline' }; }, // L2 恒败:L1 保持 + 不中断
    resolveCompactionProvider: () => ({ provider: null, model: '', isDefault: true }),
    recordCompactUsage: () => {},
    recentTurnsBoundary: () => 0,
    buildCompactionToolIndex: () => '', // 付费前预估重播种大小时也要用到工具索引
    estimateHistoryTokens: () => 12345,
    saveSession: async s => saves.push(s),
    logEvent: () => {},
    fmtTokensServer: f,
    upsertCompactMarker, openCompactMarker, COMPACT_MARKER_MIN_SAVED_TOKENS,
    nowIso: () => new Date().toISOString(),
  };
  const run = vm.runInNewContext(`${extract('runAutoCompaction')}\n${extract('maybeAutoCompact')}\nmaybeAutoCompact`, ctx);
  const provider = { id: 'p', model: 'm' };
  const config = { autoCompactThreshold: 0.8 };
  const turn = (session, sys = 'sys') => run(session, provider, sys, config, e => events.push(e), 'm', []);
  return { turn, events, saves, snapshots };
}
const historyOf = n => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: '长'.repeat(40) }));

test('滞回水位:压完后小幅回升直接跳过,显著越过水位才再武装', async () => {
  const budget = 0.8 * 131072; // 104857.6
  const session = { id: 's', messages: historyOf(6), providerHistory: historyOf(6) };
  // 触发蒸发 → 压后低于预算但高于 L1 低水位 → 升 L2(本 harness 里恒败)→ 保留 L1 结果,水位 = 压后估算
  const h = autoCompactHarness([budget + 500, budget - 2000, budget - 2000, budget - 2000]);
  assert.equal(await h.turn(session), true);
  assert.equal(session.autoCompactWatermark, budget - 2000);
  assert.deepEqual(h.events.filter(e => e.type === 'compact').map(e => e.phase || e.mode), ['evaporate', 'started', 'failed']);
  const marks = session.messages.filter(m => m.source === 'compact');
  assert.equal(marks.length, 1);

  // 下一次迭代:估算仅回升到预算上方一点,但仍低于 水位+margin(max(2000, 2%窗口)=2621)
  const h2 = autoCompactHarness([session.autoCompactWatermark + 2620]);
  assert.equal(await h2.turn(session), false, '贴线抖动被水位拦截,零副作用');
  assert.equal(h2.events.length, 0);
  assert.equal(h2.snapshots.length, 0);

  // 明显越过水位 → 再触发
  const h3 = autoCompactHarness([session.autoCompactWatermark + 2621 + 900, session.autoCompactWatermark - 1500]);
  assert.equal(await h3.turn(session), true);
});

test('L1 够不够按低水位判(预算 × l1SufficientRatio):压到线下只做 L1;只压到预算与低水位之间就当场升 L2', async () => {
  const budget = 0.8 * 131072;
  const ratio = require('../../ruyi-workbench/app/src/context-governance-rules.json').compactionPlan.l1SufficientRatio;
  assert.equal(ratio, 0.75);
  const overhead = 3000; // harness 里「只有系统提示」那一问的固定回答
  const low = Math.max(Math.floor(budget * ratio), Math.floor(overhead + (budget - overhead) * ratio)); // 低水位按可压部分算
  // 压到低水位以下:L1 就够,不打摘要
  summaryCalls.n = 0;
  const s1 = { id: 's1', messages: historyOf(6), providerHistory: historyOf(6) };
  const h1 = autoCompactHarness([budget + 500, low - 10]);
  assert.equal(await h1.turn(s1), true);
  assert.equal(summaryCalls.n, 0, 'L1 压到低水位以下 → 不升 L2');
  assert.equal(s1.autoCompactWatermark, low - 10);
  // 只压到预算以下、低水位以上(修前这就算「够了」,下一两个工具结果又越线、再蒸发一次、再作废一次前缀缓存)
  const s2 = { id: 's2', messages: historyOf(6), providerHistory: historyOf(6) };
  const h2 = autoCompactHarness([budget + 500, low + 10, low + 10, low + 10]);
  assert.equal(await h2.turn(s2), true);
  assert.equal(summaryCalls.n, 1, '只压到预算与低水位之间 → 当场升 L2');
});

test('L2 失败保持 L1 结果并入同一行并落水位;压缩集跨触发合并计数', async () => {
  const budget = 0.8 * 131072;
  const session = { id: 's', messages: historyOf(6), providerHistory: historyOf(6) };
  const h = autoCompactHarness([budget + 400, budget - 2600, budget - 2600, budget - 2400]);
  assert.equal(await h.turn(session), true); // L1 有斩获但没压到低水位 → L2 failed → keep L1
  assert.equal(session.messages.filter(m => m.source === 'compact').length, 1);
  assert.ok(Number.isFinite(session.autoCompactWatermark));
  const wm = session.autoCompactWatermark;

  const h2 = autoCompactHarness([wm + 5000, wm - 1000, wm - 1000, wm - 1000]); // 越过水位再次触发
  assert.equal(await h2.turn(session), true);
  assert.equal(session.messages.filter(m => m.source === 'compact').length, 1, '两次触发行数不变');
  assert.equal(session.messages.find(m => m.source === 'compact').compactMeta.passes, 2);
});

test('L1 无斩获、L2 失败:也落水位,贴线不再每个迭代边界重打摘要', async () => {
  const budget = 0.8 * 131072;
  const short = n => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: '短' })); // 蒸发不到
  const session = { id: 's', messages: short(4), providerHistory: short(4) };
  summaryCalls.n = 0;
  const h = autoCompactHarness([budget + 500]);
  assert.equal(await h.turn(session), false, '没压成');
  assert.equal(summaryCalls.n, 1);
  assert.deepEqual(h.events.map(e => e.phase), ['started', 'failed']);
  assert.equal(session.autoCompactWatermark, budget + 500, '失败也落水位(= 这次的估算)');
  // 下一个迭代边界:估算没怎么涨 → 被水位拦下,不再白等一次摘要
  const h2 = autoCompactHarness([budget + 900]);
  assert.equal(await h2.turn(session), false);
  assert.equal(summaryCalls.n, 1, '贴线时不重打摘要');
  assert.equal(h2.events.length, 0);
  // 历史明显再涨 → 再试一次
  const h3 = autoCompactHarness([budget + 500 + 2621 + 100]);
  await h3.turn(session);
  assert.equal(summaryCalls.n, 2);
});

test('同一路由在阈值处触发，失败水位在过期或切换摘要路由后不再挡住下一次尝试', async () => {
  const session = { id: 'wm', messages: [], providerHistory: [{ role: 'user', content: '短' }] };
  const budget = 0.8 * 131072;
  const attempts = async () => {
    const h = autoCompactHarness([budget]);
    await h.turn(session);
    return h.snapshots.length;
  };
  assert.equal(await attempts(), 1);
  assert.equal(await attempts(), 0);
  session.autoCompactWatermarkUntil = Date.now() - 1;
  assert.equal(await attempts(), 1);
  session.autoCompactWatermarkKey = srv.CompactionPlan.watermarkKey({
    compactProviderId: 'other', providers: [{ id: 'other', apiStyle: 'anthropic', model: 's' }],
  }, { id: 'p', model: 'm' }, 'm', budget);
  assert.equal(await attempts(), 1);
});

test('低水位升级的两道闸:摘要服务刚失败过 → 冷却期内不为腾余量再碰它;重播种压不到低水位以下 → 不升(都退回 L1 算够)', async () => {
  const budget = 0.8 * 131072;
  const low = Math.max(Math.floor(budget * 0.75), Math.floor(3000 + (budget - 3000) * 0.75));
  const seq = () => [budget + 500, low + 10, low + 10, low + 10];
  // ① 冷却:两次越线共用一张失败表(同一进程),第一次低水位升级 L2 失败,第二次就不再打摘要
  summaryCalls.n = 0;
  const failures = new Map();
  const s1 = { id: 'c1', messages: historyOf(6), providerHistory: historyOf(6) };
  assert.equal(await autoCompactHarness(seq(), { failures }).turn(s1), true);
  assert.equal(summaryCalls.n, 1, '第一次:升 L2(失败)');
  assert.equal(failures.size, 1, '失败记进冷却表');
  s1.autoCompactWatermark = 0; // 撤掉滞回水位,只看冷却这一道闸
  assert.equal(await autoCompactHarness(seq(), { failures }).turn(s1), true, 'L1 照做');
  assert.equal(summaryCalls.n, 1, '冷却期内的低水位升级不再打摘要');
  // ② 重播种下限:固定开销 + 保留尾部 + 摘要预留 超过低水位 → 不升
  summaryCalls.n = 0;
  const s2 = { id: 'c2', messages: historyOf(6), providerHistory: historyOf(6) };
  // 固定开销离预算只差 4000:低水位 = 开销 + 3000,L1 落在它与预算之间;预估重播种 = 开销 + 6144(摘要预留)> 低水位
  const overhead = Math.floor(budget) - 4000;
  const lowBig = Math.floor(overhead + (budget - overhead) * 0.75);
  assert.equal(await autoCompactHarness([budget + 500, lowBig + 500, lowBig + 500, lowBig + 500], { overhead }).turn(s2), true);
  assert.equal(summaryCalls.n, 0, '重播种不会比 L1 小 → 不打摘要');
});
