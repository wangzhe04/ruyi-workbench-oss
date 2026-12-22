'use strict';
// 压缩本身不该比它省下的更贵(离线单测,不依赖模型)。背景真机数据:64K 窗口 12 条消息付了 35 次摘要,32K 窗口 40 次摘要里
// 14 次付完就丢、一条消息十分钟没答完。根因:尾部预算没扣掉压不掉的固定开销、付完钱才比大小、摘要越写越长。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-compaction-economy-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), root));
after(() => fs.rmSync(root, { recursive: true, force: true }));
const { loadServerInternals } = require('../lib/server-internals');

const SECTIONS = '【目标】做完\n【已确认的决定】无\n【未完成事项】无\n【当前执行状态】已完成:无 正在进行:无 阻塞:无 下一步:无\n【关键文件与上下文】无\n';
const toolStep = (i, words, writeWords = 0) => [
  { role: 'assistant', content: '', tool_calls: [{ id: 'c' + i, type: 'function', function: writeWords
    ? { name: 'file_write', arguments: JSON.stringify({ path: i + '.txt', content: 'word '.repeat(writeWords) }) }
    : { name: 'web_fetch', arguments: JSON.stringify({ url: 'https://example.com/' + i }) } }] },
  { role: 'tool', tool_call_id: 'c' + i, content: 'word '.repeat(words) },
];

test('固定开销先从预算里扣掉,尾部和文件节选只分剩下的', () => {
  const { CompactionPlan, defaultConfig, estimateHistoryTokens } = loadServerInternals(['CompactionPlan', 'defaultConfig', 'estimateHistoryTokens']);
  const history = [{ role: 'user', content: 'task' }];
  for (let i = 0; i < 40; i++) history.push(...toolStep(i, 700));
  const base = { history, budgetOverride: 27200, config: defaultConfig() };
  const plain = CompactionPlan.create(base);
  assert.equal(plain.tailBudget, 13600, '不给固定开销时与原来一致');
  const plan = CompactionPlan.create({ ...base, overheadTokens: 16000 });
  const room = 27200 - 16000;
  assert.ok(plan.summaryTokens >= 600 && plan.summaryTokens <= room * 0.25, `摘要目标 ${plan.summaryTokens}`);
  assert.ok(16000 + plan.summaryTokens + estimateHistoryTokens(plan.kept) < 27200 * 0.9, `压完要明显低于预算(尾部 ${estimateHistoryTokens(plan.kept)})`);
  assert.ok(plan.kept.length > 0 && plan.kept.length < plain.kept.length);
});

// 一个回合里连续写文件(写入的正文在调用参数里,蒸发动不了它),每个迭代边界跑一次自动压缩。
// 摘要服务照真模型的样子演:每次都把上一份摘要并进来再写长一截(真机 6K 字一路写到 21K 字);给了篇幅目标就写到目标为止。
async function loop({ window, overheadWords, steps, resultWords, writeWords, growWords }) {
  const { runAutoCompaction, defaultConfig, __eval: set } = loadServerInternals(['runAutoCompaction', 'defaultConfig'], { withEval: true });
  const seen = globalThis.__economy = { logs: [], targets: [] };
  globalThis.__economySummary = target => {
    seen.words = (seen.words || 0) + growWords;
    if (target > 0) seen.words = Math.min(seen.words, Math.round(target / 1.4));
    return SECTIONS + 'word '.repeat(seen.words);
  };
  set('logEvent = r => { globalThis.__economy.logs.push(r); }; estimateFactor = () => 1;'
    + 'providerSummaryCall = async (p, h, o) => { globalThis.__economy.targets.push(o.targetTokens); return { ok: true, summary: globalThis.__economySummary(o.targetTokens) }; };');
  const session = {}, config = defaultConfig(), sys = 'word '.repeat(overheadWords), budget = Math.floor(window * 0.85);
  let history = [{ role: 'user', content: 'task' }], watermark = 0, overWindow = 0;
  for (let i = 0; i < steps; i++) {
    history.push(...toolStep(i, resultWords, writeWords));
    const r = await runAutoCompaction({ history, privacyHistoryOwner: session, config, provider: { id: 'small', model: 'm', contextWindow: window }, model: 'm', sys, tools: [], scope: 'subagent',
      window, budget, watermark, logFields: { turnSeq: 1 }, onEvent() {} });
    if (r.level === 2) history = r.reseeded;
    if (r.compacted || r.summaryFailed) watermark = r.watermark;
    if (r.level === 0 && r.before > window) overWindow++;
  }
  return { paid: seen.targets.length, targets: seen.targets, overWindow, discarded: seen.logs.filter(l => l.reason === 'reseed_larger').length, skipped: seen.logs.filter(l => l.mode === 'summary_skip').map(l => l.reason) };
}

test('32K 窗口:长工具循环不再每一两步付一次摘要,也没有付完就丢的', async () => {
  const r = await loop({ window: 32000, overheadWords: 11500, steps: 40, resultWords: 300, writeWords: 700, growWords: 1500 });
  assert.equal(r.discarded, 0, JSON.stringify(r));
  assert.ok(r.paid > 0 && r.paid <= 14, `40 次工具调用付了 ${r.paid} 次摘要`);
  assert.equal(r.overWindow, 0);
  assert.ok(r.targets.every(t => t > 0), '摘要调用带篇幅目标');
});

test('只剩最后一个巨大的工具结果时,先算出压不小,不付摘要', async () => {
  const { runAutoCompaction, defaultConfig, __eval: set } = loadServerInternals(['runAutoCompaction', 'defaultConfig'], { withEval: true });
  const logs = globalThis.__economyLogs = [];
  set('logEvent = r => { globalThis.__economyLogs.push(r); }; estimateFactor = () => 1; providerSummaryCall = async () => { throw Error("压不小,不该付摘要"); };');
  const history = [{ role: 'user', content: 'task' }, ...toolStep(1, 600), ...toolStep(2, 12000)];
  const before = structuredClone(history);
  const r = await runAutoCompaction({ history, config: defaultConfig(), provider: { id: 'small', model: 'm', contextWindow: 34000 }, model: 'm', sys: 'word '.repeat(9000), tools: [], scope: 'main',
    window: 34000, budget: 28900, logFields: { turnSeq: 1 }, onEvent() {} });
  assert.equal(r.level, 0);
  assert.ok(r.summaryFailed, '调用方凭它落水位');
  assert.deepEqual(history, before);
  assert.deepEqual(logs.filter(l => l.kind === 'auto_compact').map(l => [l.mode, l.reason]), [['summary_skip', 'reseed_not_smaller']]);
});

test('付了却没变小的摘要,同一回合里历史没再涨出一截就不重付;换了回合可以再试', async () => {
  const { runAutoCompaction, defaultConfig, __eval: set } = loadServerInternals(['runAutoCompaction', 'defaultConfig'], { withEval: true });
  globalThis.__economyPaid = 0;
  // 模型不理会篇幅目标,每次都写得比原来还长
  set('logEvent = () => {}; estimateFactor = () => 1; providerSummaryCall = async () => { globalThis.__economyPaid++; return { ok: true, summary: "word ".repeat(20000) }; };');
  const owner = {}, history = [{ role: 'user', content: 'task' }];
  const talk = words => [{ role: 'assistant', content: 'word '.repeat(words) }, { role: 'user', content: 'go on' }]; // 没有工具结果,蒸发帮不上忙
  for (let i = 0; i < 9; i++) history.push(...talk(1000));
  const run = (turnSeq, watermark) => runAutoCompaction({ history, privacyHistoryOwner: owner, config: defaultConfig(), provider: { id: 'wordy', model: 'm', contextWindow: 32000 }, model: 'm', sys: 'word '.repeat(13000), tools: [], scope: 'subagent',
    window: 32000, budget: 27200, watermark, logFields: { turnSeq }, onEvent() {} });
  assert.ok((await run(1, 0)).summaryFailed);
  assert.equal(globalThis.__economyPaid, 1);
  history.push(...talk(200));
  await run(1, 0);
  assert.equal(globalThis.__economyPaid, 1, '同一回合、只涨了一点:不再付');
  await run(2, 0);
  assert.equal(globalThis.__economyPaid, 2, '下一回合可以再试一次');
});

test('窗口放得下时不提篇幅:128K 及以上与没有这条规则时一样;64K 只有接着上一次请求写的那条路限制', () => {
  const { CompactionPlan, defaultConfig } = loadServerInternals(['CompactionPlan', 'defaultConfig']);
  const history = [{ role: 'user', content: 'task' }];
  for (let i = 0; i < 60; i++) history.push(...toolStep(i, 700));
  const plan = (window, overheadTokens) => CompactionPlan.create({ history, conversationWindow: true, provider: { id: 'p', model: 'm', contextWindow: window }, model: 'm', config: defaultConfig(), overheadTokens });
  for (const window of [128000, 200000, 1000000]) for (const overhead of [0, 8000, 30000]) {
    const p = plan(window, overhead);
    assert.deepEqual([p.summaryTarget, p.prefixSummaryTarget], [0, 0], `${window}/${overhead} 不提篇幅`);
    assert.equal(p.tailBudget, plan(window, 0).tailBudget, '尾部原文也不变少');
    assert.equal(p.summaryTokens, 8000, '算大小仍有一个实在的估计');
  }
  const mid = plan(64000, 8000), small = plan(32000, 8000);
  assert.equal(mid.summaryTarget, 0);
  assert.ok(mid.prefixSummaryTarget > 8000);
  assert.ok(small.summaryTarget > 0 && small.summaryTarget < 4500 && small.prefixSummaryTarget === small.summaryTarget);
  assert.equal(CompactionPlan.summaryTarget(small.budget - 8000), small.summaryTarget, '手动压缩用同一条规则');
});

test('漏掉的数字:用户或助手说过的补上,只在工具输出、工具参数里出现过的不补', async () => {
  const { providerSummaryCall, defaultConfig, __eval: set } = loadServerInternals(['providerSummaryCall', 'defaultConfig'], { withEval: true });
  globalThis.__economyReply = SECTIONS;
  set('logEvent = () => {}; providerModelPostOnce = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { role: "assistant", content: globalThis.__economyReply }, finish_reason: "stop" }] }) });');
  const history = [{ role: 'user', content: '端口固定 48213,查一下 `reports/q3.md` 和 `reports/q4.md`' },
    { role: 'assistant', content: '先统计。', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'powershell_run', arguments: JSON.stringify({ command: 'count --seed 77123' }) } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'pid 90817 rows 12345' },
    { role: 'assistant', content: '一共 12345 条未结。' }];
  const sc = await providerSummaryCall({ id: 'p', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'm', models: [{ id: 'm' }], contextWindow: 64000 }, history, { model: 'm', config: { ...defaultConfig(), locale: 'zh-CN' } });
  const line = sc.summary.split('\n').at(-1);
  assert.match(line, /48213/);
  assert.match(line, /12345/, '助手报过的统计结果');
  assert.doesNotMatch(line, /90817|77123/);
});

test('摘要请求带篇幅目标,中英文各一句;没有目标时不提', async () => {
  const { providerSummaryCall, defaultConfig, __eval: set } = loadServerInternals(['providerSummaryCall', 'defaultConfig'], { withEval: true });
  const bodies = globalThis.__economyBodies = [];
  globalThis.__economyReply = SECTIONS;
  set('logEvent = () => {}; providerModelPostOnce = async ({ body }) => { globalThis.__economyBodies.push(body); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { role: "assistant", content: globalThis.__economyReply }, finish_reason: "stop" }] }) }; };');
  const provider = { id: 'p', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'm', models: [{ id: 'm' }], contextWindow: 64000 };
  const ask = async (extra, locale) => {
    bodies.length = 0;
    const sc = await providerSummaryCall(provider, [{ role: 'user', content: '把 a.js 改好' }, { role: 'assistant', content: '好' }], { model: 'm', config: { ...defaultConfig(), locale }, ...extra });
    assert.equal(sc.ok, true, sc.error);
    return bodies[0].messages.at(-1).content;
  };
  assert.match(await ask({ targetTokens: 2000 }, 'zh-CN'), /全文不超过约 3000 字/);
  assert.match(await ask({ targetTokens: 2000 }, 'en-US'), /at most about 7000 characters/);
  assert.doesNotMatch(await ask({}, 'zh-CN'), /全文不超过/);
  assert.doesNotMatch(await ask({ targetTokens: 0 }, 'zh-CN'), /全文不超过/);
});

// 系统提示和工具表按 8K 上下算,手动那条由产品自己量。
test('自动、强制、手动三条路发出的摘要请求:32K 写篇幅,64K、128K 不写', async () => {
  const srv = loadServerInternals(['runAutoCompaction', 'runForcedOverflowCompaction', 'runProviderCompact', 'defaultConfig', 'estimateHistoryTokens'], { withEval: true });
  const bodies = globalThis.__economyBodies = [];
  globalThis.__economyReply = SECTIONS;
  srv.__eval('logEvent = () => {}; providerModelPostOnce = async ({ body }) => { globalThis.__economyBodies.push(body); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { role: "assistant", content: globalThis.__economyReply }, finish_reason: "stop" }] }) }; };');
  srv.__eval('readConfig = async () => globalThis.__economyConfig; loadSession = async () => globalThis.__economySession; writeHistorySnapshot = async () => "";');
  for (const window of [32000, 64000, 128000]) {
    const provider = { id: 'p' + window, type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'm', models: [{ id: 'm' }], contextWindow: window };
    const config = { ...srv.defaultConfig(), locale: 'zh-CN', providers: [provider], activeProvider: provider.id, agentRuntime: 'openai' };
    const history = () => { const rows = [{ role: 'user', content: 'task' }]; for (let i = 0; i < window / 1000; i++) rows.push(...toolStep(i, 10, 800)); return rows; };
    globalThis.__economyConfig = config;
    globalThis.__economySession = { id: 's' + window, engineRoute: { version: 1, engine: 'openai', providerId: provider.id, model: 'm' }, turnSeq: 1, messages: [], providerHistory: history() };
    const paths = {
      auto: () => srv.runAutoCompaction({ history: history(), scope: 'main', provider, model: 'm', sys: 'word '.repeat(8000), tools: [], config, window, budget: Math.floor(window * 0.85), watermark: 0, onEvent() {} }),
      forced: () => srv.runForcedOverflowCompaction({ history: history(), scope: 'main', provider, model: 'm', config, onEvent() {}, beforeTokens: srv.estimateHistoryTokens(history()) + 8000, error: 'too long' }),
      manual: () => srv.runProviderCompact('s' + window, { mode: 'summary' }),
    };
    for (const [name, run] of Object.entries(paths)) {
      bodies.length = 0;
      const result = await run();
      assert.ok(bodies.length, `${name}/${window} 发出了摘要请求: ${JSON.stringify(result)?.slice(0, 200)}`);
      if (window === 64000 && name === 'manual') continue; // 手动那条按整张工具表算,64K 正好在线的两边,不钉
      assert.equal(/全文不超过/.test(bodies.at(-1).messages.at(-1).content), window === 32000, `${name}/${window}`);
    }
  }
});

test('autoCompactMaxTokens:默认不生效;填了就按较小的那条线压缩', () => {
  const { CompactionPlan, defaultConfig, normalizeConfig, providerConversationContextWindow } = loadServerInternals(['CompactionPlan', 'defaultConfig', 'normalizeConfig', 'providerConversationContextWindow']);
  const provider = { id: 'big', model: 'm', contextWindow: 1000000 }, history = [{ role: 'user', content: 'task' }];
  const budget = value => {
    const { config } = normalizeConfig({ ...defaultConfig(), ...(value === undefined ? {} : { autoCompactMaxTokens: value }) });
    return CompactionPlan.create({ history, provider, model: 'm', config }).budget;
  };
  const off = budget();
  assert.equal(defaultConfig().autoCompactMaxTokens, 0);
  assert.equal(off, Math.floor(providerConversationContextWindow(defaultConfig(), provider, 'm') * defaultConfig().autoCompactThreshold));
  assert.equal(budget(0), off);
  assert.equal(budget(250000), 250000);
  const helper = CompactionPlan.create({ scope: 'subagent', history, provider, model: 'm', config: { ...defaultConfig(), autoCompactMaxTokens: 250000 } });
  assert.equal(helper.budget, off, '只管主对话');
  assert.equal(budget(5000), 20000, '太小会每一步都压,抬到下限');
  assert.equal(budget(2000000), off, '比窗口那条线大时不改变什么');
  assert.equal(budget('乱填'), off);
});
