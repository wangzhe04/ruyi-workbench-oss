'use strict';
// 找 bug 波(Sonnet 复核)在上下文压缩上钉住的几条,每条先在修前的代码上复现过:
//   [C1] 第二次及以后的 L2 重播种不把上一次的「原始任务 + 旧摘要」整条再钉一遍(修前一层套一层越积越长);
//   [C2] 首问带图片(content 是 parts 数组)时,钉住的原始任务是文字,不是「[object Object]」;
//   [C6] 分段摘要失败时报真正的原因,不报被连带取消的那一块(「sibling chunk failed」)。
// L2 失败后的滞回水位见 compact-marker-merge.test.js(与同一套 vm 沙箱放在一起)。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-compaction-bughunt-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), root));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const srv = require(path.resolve(__dirname, '../../ruyi-workbench/app/server.js'));
const { readServerSource } = require('../src-reader');
const { functionBlock } = require('../lib/source-slice');

const plan = (task, extra = {}) => ({ scope: 'main', trigger: 'auto', task, kept: [], recentFiles: [], ...extra });

test('[C1] 重复 L2 不嵌套旧摘要', () => {
  const first = srv.CompactionPlan.reseed(plan({ role: 'user', content: 'TASK0: build X' }), 'SUMMARY-1');
  assert.match(first[0].content, /^最初请求\(仅作历史来源,是否仍有效以摘要目标为准\):\nTASK0: build X\n\n【压缩摘要】\nSUMMARY-1/);
  const second = srv.CompactionPlan.reseed(plan(first[0]), 'SUMMARY-2');
  const third = srv.CompactionPlan.reseed(plan(second[0]), 'SUMMARY-3');
  for (const [i, msg] of [second[0], third[0]].entries()) {
    assert.equal((msg.content.match(/最初请求/g) || []).length, 1, `第 ${i + 2} 次:历史来源只出现一次`);
    assert.equal((msg.content.match(/【压缩摘要/g) || []).length, 1, `第 ${i + 2} 次:只有最新的一份摘要`);
    assert.ok(msg.content.includes('TASK0: build X'), '原始任务正文还在');
  }
  assert.ok(third[0].content.includes('SUMMARY-3') && !third[0].content.includes('SUMMARY-1') && !third[0].content.includes('SUMMARY-2'));
  assert.ok(third[0].content.length <= first[0].content.length + 5, '长度不随压缩次数增长');
  // 强压的标题也认
  const forced = srv.CompactionPlan.reseed(plan({ role: 'user', content: 'T' }, { trigger: 'forced_400' }), 'S-F');
  const afterForced = srv.CompactionPlan.reseed(plan(forced[0]), 'S-2');
  assert.equal((afterForced[0].content.match(/【压缩摘要/g) || []).length, 1);
});

test('[C2] 带图片的首问钉成文字', () => {
  const task = { role: 'user', content: [{ type: 'text', text: '看看这张截图哪里报错' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }] };
  const out = srv.CompactionPlan.reseed(plan(task), 'S');
  assert.ok(!out[0].content.includes('[object Object]'));
  assert.ok(out[0].content.includes('看看这张截图哪里报错') && out[0].content.includes('[图片]'));
});

test('[C6] 分段摘要取真实失败,不取被连带取消的那一块', () => {
  const src = functionBlock(readServerSource(), 'pickSummaryFailure');
  assert.ok(src.length > 50, '切到了 pickSummaryFailure');
  const pick = new Function(src + '\nreturn pickSummaryFailure;')();
  const cancelled = { ok: false, error: 'summary request cancelled (sibling chunk failed)', cancelledBySibling: true };
  const real = { ok: false, error: 'HTTP 400: REAL CAUSE' };
  assert.equal(pick([{ ok: true }, cancelled, real]), real, '块序在前的是被取消的那块,也要报真实原因');
  assert.equal(pick([undefined, cancelled]), cancelled, '全是连带取消时退回第一条');
  assert.equal(pick([{ ok: true }, undefined]), null);
});

test('压缩后保留经核对的后续要求，排除系统、工具、附件和跨线程代发，重复压缩不套娃', async () => {
  const request = '只检查前端，禁止改动文件。请核对 ledger MCP。';
  const recent = '已取消发布。';
  const messages = [
    { role: 'user', content: '初始任务' },
    { role: 'user', content: request, attachments: [{ textPreview: 'ATTACHMENT' }] },
    { role: 'user', content: recent, steered: true },
    ...['agent_wake', 'inbox', 'thread_relay', 'agent_message', 'steward'].map(origin =>
      ({ role: 'user', content: 'INTERNAL ' + origin, meta: { origin } })),
    { role: 'user', content: 'AUTOMATIC', source: 'mission-driver' },
  ];
  let history = messages.map(m => ({ role: m.role, content: m.steered ? '[用户插话] ' + m.content : m.content }));
  history[1].content = [{ type: 'text', text: request + '\n\nATTACHMENT' }, { type: 'image_url', image_url: { url: 'NEVER' } }];
  history.push({ role: 'user', content: 'SYNTHETIC' });
  for (let i = 0; i < 45; i++) {
    history.push({ role: 'assistant', tool_calls: [{ id: 'r' + i, type: 'function', function: { name: 'file_read', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'r' + i, content: 'line 1: sample data.\n'.repeat(200) });
  }
  for (let i = 0; i < 3; i++) {
    const p = srv.CompactionPlan.create({ history, trigger: i === 1 ? 'forced_400' : 'auto', budgetOverride: 121600, config: srv.defaultConfig() });
    const retained = await srv.CompactionPlan.continuity(p, { messages }, history);
    if (!i) assert.ok(retained.meta.retainedToolCalls > 0 && !p.kept.some(m => m.role === 'user'));
    assert.equal(retained.meta.retainedInstructions, 2);
    history = srv.CompactionPlan.reseed(p, '只有模型摘要', { continuity: retained.block });
    assert.equal(history[0].content.split(request).length, 2);
    assert.ok(history[0].content.indexOf(recent) > history[0].content.indexOf(request));
    assert.doesNotMatch(history[0].content, /INTERNAL|ATTACHMENT|NEVER|AUTOMATIC|SYNTHETIC/);
    assert.equal((await srv.CompactionPlan.continuity({ ...p, scope: 'subagent' }, { messages }, history)).block, '');
  }
  const tail = [{ role: 'user', content: request }];
  const retained = await srv.CompactionPlan.continuity({ scope: 'main', budget: 120000, kept: tail, boundary: 1 }, { messages }, [messages[0], ...tail]);
  assert.equal(retained.block, '', '原文还在保留区，不重复插入');
});

test('长要求先保护后取首尾，含敏感字段的限制在重复压缩后不丢失', async () => {
  for (const text of ['不要发布，api_key=example-demo-password', '暂停部署。' + '很长的上下文'.repeat(400) + '只允许测试。']) {
    const messages = [{ role: 'user', content: '先完成需求' }, { role: 'user', content: text }];
    let h = messages;
    for (let i = 0; i < 3; i++) {
      const p = srv.CompactionPlan.create({ history: h, budgetOverride: 120000 });
      const { meta, block } = await srv.CompactionPlan.continuity(p, { messages }, h);
      assert.equal(meta.retainedInstructions, 1);
      assert.doesNotMatch(block, /example-demo-password/);
      if (text.length > 1600) assert.match(block, /暂停部署.*中间省略.*只允许测试/);
      else assert.ok(block.includes('不要发布'));
      h = srv.CompactionPlan.reseed(p, '摘要', { continuity: block });
    }
  }
});

test('隐私模式下保护标记不会被摘录切断，输入超限只跳过摘录', async () => {
  const { CompactionPlan, PrivacyGateway, PrivacyCore } = require('../lib/server-internals').loadServerInternals(['CompactionPlan', 'PrivacyGateway', 'PrivacyCore']);
  const vault = require('../lib/privacy-test-fixture').fixture().vault;
  PrivacyCore.configHooks.sealLocal = vault.sealLocal;
  PrivacyCore.configHooks.openLocal = vault.openLocal;
  const config = { privacyModeV1: 'enhanced', privacyRulesV1: [], privacyTechnicalV1: false, providers: [], defaultWorkspace: root };
  PrivacyGateway.configure(config);
  const plan = { scope: 'main', budget: 120000, kept: [{ role: 'assistant', tool_calls: [{}] }], boundary: 2 };
  const retain = text => {
    const messages = [{ role: 'user', content: 'task' }, { role: 'user', content: text }];
    return CompactionPlan.continuity(plan, { messages }, messages);
  };
  try {
    await PrivacyGateway.run('compact-privacy', config, async () => {
      const excerpt = await retain('text '.repeat(153) + 'person@example.com' + ' more'.repeat(200) + '禁止发布');
      assert.match(excerpt.block, /中间省略.*禁止发布/);
      assert.doesNotMatch(excerpt.block, /RUYI_PVT|example.com/);
      const short = await retain('禁止联系 person@example.com');
      assert.match(short.block, /禁止联系 «redacted»/);
      const oversized = await retain('x'.repeat(9 * 1024 * 1024));
      assert.equal(oversized.block, '');
      assert.equal(oversized.meta.retainedToolCalls, 1);
    });
  } finally { vault.clear(); }
});

test('超大读取只有在存在可用回查入口时缩减，保留失败证据与原始配对', () => {
  const prefix = 'history:1:0123456789abcdef', ref = 'history:v2:' + 'b'.repeat(32) + '.a.b.c';
  const config = srv.defaultConfig();
  const make = (name, payload, available = true, canRecall = true) => {
    const content = JSON.stringify({ text: 'sample content '.repeat(name === 'file_write' ? 2000 : 6500), ...payload });
    const hash = require('node:crypto').createHash('sha256').update(content).digest('hex').slice(0, 16);
    const history = [{ role: 'user', content: 'task' }, { role: 'assistant', content: 'older'.repeat(16000) },
      { role: 'assistant', content: '', tool_calls: [{ id: 'result', type: 'function', function: { name, arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'result', content }];
    // 同一服务商下一轮可以重复使用同一编号。不得把上轮写入证据当成这一轮的读结果裁剪。
    if (name === 'file_write') history.push({ role: 'assistant', tool_calls: [{ id: 'result', type: 'function', function: { name: 'file_read', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'result', content: 'small' });
    const rawRefLookup = new Map(available ? [[prefix + ':3:' + hash, ref]] : []);
    const p = srv.CompactionPlan.create({ history, budgetOverride: 121600, config, rawRefPrefix: prefix, rawRefLookup, canRecall });
    assert.equal(history[3].content, content);
    if (name === 'file_write') assert.equal(p.kept[1].content, content);
    assert.equal(p.kept[0].tool_calls[0].id, p.kept[1].tool_call_id);
    return p;
  };
  const read = make('file_read', { ok: true });
  assert.ok(read.kept[1].content.includes(ref));
  assert.ok(srv.estimateHistoryTokens(read.kept) < read.tailBudget);
  for (const unchanged of [make('file_read', { ok: false }), make('file_read', {}, false), make('file_read', {}, true, false), make('file_write', { ok: true })]) {
    assert.ok(!unchanged.kept[1].content.includes(ref) && unchanged.kept[1].content.length > 29000);
  }
});

test('增长预测只为同一路由连续增长且接近预算的工具回合提前做本地压缩', async () => {
  const { runAutoCompaction, __eval: set } = require('../lib/server-internals').loadServerInternals(['runAutoCompaction'], { withEval: true });
  set('logEvent = () => {}; providerSummaryCall = async () => { throw Error("提前触发不应调用摘要服务"); };');
  let snapshots = 0;
  const config = srv.defaultConfig(), history = [{ role: 'user', content: 'task' }];
  const ctx = { history, config, provider: { id: 'test' }, model: 'm', window: 100000, budget: 80000,
    scope: 'subagent', canRecall: true, logFields: { turnSeq: 1 }, onEvent() {}, snapshot: async () => { snapshots++; return ''; } };
  const step = async (before, extra = {}) => {
    history.push({ role: 'assistant', content: '' }, { role: 'tool', content: 'test '.repeat(4500) });
    set('calibratedEstimate = (p,m,h,t,s) => {s.factor = 1; return ' + before + ';}');
    return runAutoCompaction({ ...ctx, ...extra });
  };
  history.push({ role: 'assistant', content: '' }, { role: 'tool', content: 'large'.repeat(4800) });
  await step(62000);
  await step(75000);
  assert.equal(snapshots, 0, '单次尖峰不触发');
  await step(78500);
  assert.equal(snapshots, 1, '连续工具输出即将越线');
  assert.equal(history[2].content.length, 24000, '无法保存快照时，不改变历史');
  await step(71000);
  await step(74500);
  await step(78000, { model: 'another' });
  assert.equal(snapshots, 1, '切换模型时重置增长趋势');
  await step(71000);
  await step(74500);
  await step(78500, { logFields: { turnSeq: 2 } });
  assert.equal(snapshots, 1, '跨回合时重置增长趋势');
  await step(71000);
  await step(74500);
  await step(79000, { watermark: 78500 });
  assert.equal(snapshots, 1, '同模型同回合仍在滞回期内');
  // 同一趋势在回查能力可用时真正缩短历史。快照适配器使用合成引用，摘要服务仍禁用。
  set('observationPrepareRefLookup = async () => ({ get: () => "history:v2:" + "f".repeat(32) + ".a.b.c" });');
  const positive = await step(79500, { snapshotOwner: { id: 'sess_forecast' }, snapshot: async () => 'history:1:0123456789abcdef' });
  assert.equal(positive.level, 1);
  assert.ok(positive.watermark <= ctx.budget - 2000);
  assert.match(history[2].content, /observation_recall/);
  assert.ok(history[2].content.length < 24000);
});

test('L2 与 L1 前后使用同一份主模型校准值，期间更新不改变本轮压缩收益', async () => {
  const { runAutoCompaction, __eval: set } = require('../lib/server-internals').loadServerInternals(['runAutoCompaction'], { withEval: true });
  set('logEvent = () => {};');
  const sys = 'system', tools = [], provider = { id: 'main', model: 'test', contextWindow: 5000 };
  const history = [{ role: 'user', content: 'task' }, { role: 'assistant', content: 'x'.repeat(40000) }];
  const config = srv.defaultConfig();
  for (const factor of [0.6, 1.5]) {
    set('estimateFactor = () => ' + factor + '; providerSummaryCall = async () => { estimateFactor = () => 2; return { ok:true, summary:"short" }; };');
    const events = [];
    const result = await runAutoCompaction({ history, config, provider, sys, tools, model: provider.model,
      scope: 'main', window: 5000, budget: 4000, onEvent: e => events.push(e) });
    assert.equal(result.level, 2);
    const expected = Math.round(srv.estimateHistoryTokens([{ role: 'system', content: sys }, ...result.reseeded], '', tools) * factor);
    assert.equal(result.after2, expected);
    assert.equal(result.watermark, expected);
    assert.equal(events.at(-1).afterTokens, expected);
  }
});

test('越线的是系统提示和工具表、历史很短时不付摘要，刚拿到的工具结果原样留着', async () => {
  const { runAutoCompaction, __eval: set } = require('../lib/server-internals').loadServerInternals(['runAutoCompaction'], { withEval: true });
  const logs = []; global.__skipLogs = logs;
  set('logEvent = r => { global.__skipLogs.push(r); }; providerSummaryCall = async () => { throw Error("没有可压的内容，不应调用摘要服务"); };');
  try {
    const call = { id: 'call_1', type: 'function', function: { name: 'file_edit', arguments: '{"path":"f1.txt"}' } };
    const history = [{ role: 'user', content: 'edit it' }, { role: 'assistant', content: '', tool_calls: [call] }, { role: 'tool', tool_call_id: 'call_1', content: '{"ok":true}' }];
    const kept = JSON.parse(JSON.stringify(history)), config = srv.defaultConfig(), long = 'word '.repeat(27800);
    const tool = { type: 'function', function: { name: 'file_edit', description: long, parameters: { type: 'object', properties: {} } } };
    // 固定开销一次全在系统提示里,一次全在工具表里:两样都要算进去。
    for (const [scope, sys, tools] of [['main', long, []], ['subagent', 'system', [tool]]]) {
      const budget = srv.estimateHistoryTokens([{ role: 'system', content: sys }], '', tools) - 100;
      const events = [];
      const result = await runAutoCompaction({ history, config, provider: { id: 'small' }, model: 'm', sys, tools, scope, window: Math.round(budget / 0.85), budget, onEvent: e => events.push(e) });
      assert.equal(result.compacted, false);
      assert.equal(result.level, 0);
      assert.ok(result.summaryFailed && result.watermark >= budget, '要落水位，不能每个迭代边界都重来');
      assert.deepEqual(history, kept);
      assert.ok(!events.some(e => e.type === 'compact'), '没压就不显示压缩状态');
    }
    assert.deepEqual(logs.filter(r => r.kind === 'auto_compact').map(r => [r.mode, r.reason]), [['summary_skip', 'history_too_small'], ['summary_skip', 'history_too_small']]);
  } finally { delete global.__skipLogs; }
});

test('只有实测用量越线时照旧压缩，摘要收益按估算比；管家的小预算不按大窗口的比例放过', async () => {
  const { runAutoCompaction, __eval: set } = require('../lib/server-internals').loadServerInternals(['runAutoCompaction'], { withEval: true });
  set('logEvent = () => {}; globalThis.__calls = 0; providerSummaryCall = async () => { globalThis.__calls++; return { ok: true, summary: "word ".repeat(globalThis.__words) }; };');
  const run = async (words, summaryWords, extra) => {
    set('globalThis.__calls = 0; globalThis.__words = ' + summaryWords + ';');
    const history = [{ role: 'user', content: 'task' }, { role: 'assistant', content: 'word '.repeat(words) }, { role: 'user', content: 'more' }, { role: 'assistant', content: 'word '.repeat(words) }];
    const result = await runAutoCompaction({ history, config: srv.defaultConfig(), provider: { id: 'measured' }, model: 'm', sys: 'system', tools: [], scope: 'main', onEvent() {}, ...extra });
    return [result.level, set('globalThis.__calls')];
  };
  assert.deepEqual(await run(200, 50, { window: 128000, budget: 108800, observedTokens: 110000 }), [2, 1], '估算没越线而实测越线，估算不可信，不能凭它说历史很短');
  assert.deepEqual(await run(20000, 60000, { window: 128000, budget: 108800, observedTokens: 120000 }), [0, 1], '摘要比原来还长，不能因为小于实测值就装上');
  assert.deepEqual(await run(330, 20, { window: 1000000, budget: 4800, sys: 'word '.repeat(3000), promptOverride: '只留三节', planOpts: { budgetOverride: 4800 } }), [2, 1], '历史约一千：对 4800 的预算够多，要压');
});

test('摘要换来的历史没有变小就丢掉它，保留原来的历史，并落水位', async () => {
  const { runAutoCompaction, __eval: set } = require('../lib/server-internals').loadServerInternals(['runAutoCompaction'], { withEval: true });
  set('logEvent = () => {}; providerSummaryCall = async () => ({ ok: true, summary: "word ".repeat(6000) });');
  const history = [{ role: 'user', content: 'task' }, { role: 'assistant', content: 'word '.repeat(3000) }, { role: 'user', content: 'more' }, { role: 'assistant', content: 'word '.repeat(3000) }];
  const kept = JSON.parse(JSON.stringify(history)), events = [];
  const result = await runAutoCompaction({ history, config: srv.defaultConfig(), provider: { id: 'wordy', contextWindow: 9000 }, model: 'm', sys: 'system', tools: [],
    scope: 'main', window: 9000, budget: 7650, onEvent: e => events.push(e) });
  assert.equal(result.level, 0);
  assert.equal(result.reseeded, undefined);
  assert.deepEqual(history, kept);
  assert.ok(result.summaryFailed, '调用方凭它落水位');
  assert.equal(result.watermark, result.before);
  assert.ok(result.sc.ok, '摘要的费用照样记账');
  assert.deepEqual([events.at(-1).phase, events.at(-1).error], ['failed', 'reseed not smaller']);
});
