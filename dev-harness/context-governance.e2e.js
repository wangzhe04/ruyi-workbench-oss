require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
// E2E: 第28波「上下文与产物治理」(AUTONOMY-PLAN §28)。无端口(纯源抽取 + 静态锁,离线 Node 直跑)。
// 覆盖:§28c 预算化上游上下文 buildUpstreamContext(取代 12000/32000 定长,两站点)· §28b 节点输出四分 deriveNodeOutputs ·
//       §28a 子代理两级压缩 maybeCompactSubHistory(关键:const 原地 splice + 钉住 task[0] + L1/L2 分级)· §28d degradedPolicy(4 归一 + 翻译接缝)。
// 技术同 scheduler-reducer/audit-w23:源抽取 + new Function 实跑纯逻辑 + 正则静态锁接线。
'use strict';
const { readServerSource } = require('./src-reader');
const fs = require('fs'), path = require('path');
const SERVER = path.resolve(__dirname, '..', 'ruyi-workbench', 'app', 'server.js');
const src = readServerSource();
let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// [S] 静态源锁 —— 接线不变式(防静默回归)
// ══════════════════════════════════════════════════════════════════════════════════════════════════
console.log('\n── [S] 静态源锁 ──');
// §28c:两处上游装配点都改用 buildUpstreamContext,旧 12000/32000 定长常量在装配点消失。
ok(/const priorText = buildUpstreamContext\(depNodes, upstreamBudgetTokens\)/.test(src), 'S §28c DAG runNode 用 buildUpstreamContext');
ok(!/const dependencyText = buildUpstreamContext\(dependsOn\.map/.test(src) && /function singleAgentShorthandNode\(args\)/.test(src), 'S §28c 代理模式 v2:旧 spawn 站点已删,单代理简写走 DAG 同一条 buildUpstreamContext 链');
ok(!/\.join\('\\n\\n'\)\.slice\(0, 32000\)/.test(src), 'S §28c 旧 join.slice(0,32000) 定长截断已消失');
// §28b:节点完成派生四分。
ok(/deriveNodeOutputs\(node\);/.test(src), 'S §28b runNode 完成调 deriveNodeOutputs');
ok(/function deriveNodeOutputs\(node\)/.test(src) && /node\.summary =/.test(src) && /node\.evidence =/.test(src) && /node\.artifacts =/.test(src), 'S §28b deriveNodeOutputs 产 summary/evidence/artifacts');
// §28a:子代理循环边界压缩;Claude 引擎不引入。
ok(/await maybeCompactSubHistory\(\{ subHistory, recordings:preparedToolMedia\.recordings, privacyHistoryOwner, sys: sys \+ memory\.note\(\), provider, subModel, config, onEvent, subagentId, parentSession, tools, runId, state: subCompactState, memoryAt, signal: ctrl && ctrl\.signal, canRecall: useTools && recallOffered \}\)/.test(src), 'S §28a runSubAgentCore 循环边界调 maybeCompactSubHistory(带隐私历史来源、步骤自己的记忆、tools、runId、滞回水位和中止信号)');
ok(/subHistory\.splice\(0, subHistory\.length, \.\.\.r\.reseeded\)/.test(src) && /subHistory\.splice\(0, subHistory\.length, \.\.\.forced\.reseeded\)/.test(src), 'S §28a L2 重播种(自动 / 强压两条路)都用【原地 splice】(const 闭包安全)');
{
  const claudeOnce = (src.match(/async function runClaudeSubAgentOnce\([\s\S]*?\nasync function runSubAgentCore\(/) || [''])[0];
  // 排除注释里对这些词的提及,只查真实代码模式(声明/调用)。
  ok(claudeOnce.length > 500 && !/const subHistory|maybeCompactSubHistory\(/.test(claudeOnce), 'S §28a Claude 引擎【不】引入 subHistory 压缩(有意不对称)');
}
// §28d:degradedPolicy 归一(模板/新建/resume/工具 schema)+ 翻译接缝。
ok((src.match(/\['accept', 'retry', 'request_review', 'fail'\]/g) || []).length >= 3, 'S §28d degradedPolicy 枚举 ≥3 处(模板/新建/resume/schema)');
ok(/n\.degradedPolicy = \['accept', 'retry', 'request_review', 'fail'\]\.includes\(n\.degradedPolicy\)/.test(src), 'S §28d resume 回填 degradedPolicy(老 run 零回归)');
ok(/if \(node\.degraded === true && node\.status === 'succeeded'\) \{/.test(src), 'S §28d 翻译接缝(仅降级成功节点)');
ok(/degradedPolicy: \{ type: 'string', enum: \['accept', 'retry', 'request_review', 'fail'\]/.test(src), 'S §28d orchestrate 工具 schema 含 degradedPolicy');

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// [P] 纯逻辑源抽取:§28c buildUpstreamContext + §28b deriveNodeOutputs
// ══════════════════════════════════════════════════════════════════════════════════════════════════
console.log('\n── [P] §28b/§28c 纯逻辑 ──');
const blk = src.match(/const NODE_SUMMARY_MAX = 2000;[\s\S]*?\nfunction buildUpstreamContext\(depNodes, budgetTokens\) \{[\s\S]*?\n\}/);
ok(!!blk, 'P 源抽取 28b/28c 块');
// estimateContentTokens 注入桩:~1 token / 4 字符(测预算/分级逻辑,非精确 token)。
const estimateContentTokens = s => Math.ceil(String(s || '').length / 4);
const g = new Function('estimateContentTokens', 'SubWorkspaceHooks', blk[0] + '\nreturn { deriveNodeOutputs, buildUpstreamContext, NODE_WRITE_FAMILY };')(estimateContentTokens, {});

// deriveNodeOutputs:结构化 summary/verdict 优先;findings→evidence;续点写族步骤→artifacts。
{
  // 产物只收【写成了、没在等落定】的写族步骤(file_read、没写成、还没落定的都不算;见 unit/agent-failed-node-retry.test.js)。
  const n1 = { structuredResult: { summary: '核心结论X', findings: [{ a: 1 }, { b: 2 }] }, result: '整段很长的 rawTranscript'.repeat(50), continuation: { steps: [
    { tool: 'file_write', argsPreview: 'path=a.js', ok: true },
    { tool: 'file_read', argsPreview: 'path=b.js', ok: true },
    { tool: 'file_write', argsPreview: 'path=pending.js', ok: true, pending: true },
    { tool: 'file_edit', argsPreview: 'path=failed.js', ok: false },
  ] } };
  g.deriveNodeOutputs(n1);
  ok(n1.summary === '核心结论X', 'P §28b summary 取结构化 summary');
  ok(Array.isArray(n1.evidence) && n1.evidence.length === 2, 'P §28b evidence 取 findings');
  ok(n1.artifacts.length === 1 && n1.artifacts[0].tool === 'file_write' && n1.artifacts[0].ref === 'path=a.js',
    'P §28b artifacts 只收写成了的写族步骤(file_read、没写成、还没落定的都不算)');
  const n2 = { structuredResult: null, result: '  这是   最终   结论文本  ', continuation: null };
  g.deriveNodeOutputs(n2);
  ok(n2.summary === '这是 最终 结论文本', 'P §28b 无结构化→result 扁平化为 summary');
  const n3 = { structuredResult: { verdict: 'fail', confidence: 0.9 }, result: '', continuation: null };
  g.deriveNodeOutputs(n3);
  ok(/verdict=fail/.test(n3.summary), 'P §28b 无 summary 有 verdict→verdict= 摘要');
}
// buildUpstreamContext:rung 分级 + 均分预算 + degraded 标注。
{
  const empty = g.buildUpstreamContext([], 1000);
  ok(empty === '', 'P §28c 无依赖→空串');
  // 全文放得下 → rung1 全文无损。
  const deps1 = [{ id: 'a', status: 'succeeded', result: 'short result' }];
  const t1 = g.buildUpstreamContext(deps1, 1000);
  const example = 'if ready:\n    save("a  b")\n    done()';
  ok(g.buildUpstreamContext([{ id: 'code', status: 'succeeded', result: example }], 1000).includes(example), 'preserve code indentation and string literals');
  const repaired = { id: 'fix', status: 'succeeded', result: 'broken', structuredResult: { key: 'a  b' }, jsonRepaired: true };
  const handed = g.buildUpstreamContext([repaired], 1000);
  ok(handed.includes(JSON.stringify(repaired.structuredResult)) && !handed.includes('broken'), 'downstream nodes see the same validated repair as agent_result');
  ok(t1.includes('short result') && t1.includes('### a (succeeded)'), 'P §28c rung1:全文放得下→无损全文 + 头');
  // 全文超份额、summary 放得下 → rung2 摘要。
  const bigFull = 'X'.repeat(4000); // ~1000 token
  const deps2 = [{ id: 'b', status: 'succeeded', result: bigFull, summary: '简短摘要' }];
  const t2 = g.buildUpstreamContext(deps2, 100); // 份额 ~100 token,全文 1000 超,摘要 <100 放得下
  ok(t2.includes('简短摘要') && t2.includes('精简结论') && !t2.includes(bigFull), 'P §28c rung2:全文超份额→用 summary');
  // 无 summary、全文超份额 → rung3 截断(单依赖小预算下,总量硬钳制会接管 → 「按总预算截断」标注)。
  const deps3 = [{ id: 'c', status: 'succeeded', result: bigFull }];
  const t3 = g.buildUpstreamContext(deps3, 100);
  ok(/截断/.test(t3) && t3.length < bigFull.length, 'P §28c rung3/总钳:超预算→截断 + 标注');
  // 对抗轮 P3:总量硬钳制 —— 多个各自放得下但【累计超预算】的依赖,拼接结果被总预算截断(旧 32000 硬顶的等价物)。
  const many = Array.from({ length: 20 }, (_, i) => ({ id: 'n' + i, status: 'succeeded', result: 'body-' + i + '-'.repeat(60) }));
  const tMany = g.buildUpstreamContext(many, 300); // 20 依赖 × 200 下限 body 远超 300 → 总钳制
  ok(estimateContentTokens(tMany) <= 300 + 20, 'P §28c 总量硬钳制:拼接结果 ≤ 预算(+标注余量)不击穿');
  ok(tMany.includes('按总预算截断'), 'P §28c 总钳标注出现');
  // degraded 标注(§28d 上游可见)。
  const t4 = g.buildUpstreamContext([{ id: 'd', status: 'succeeded', degraded: true, result: 'x' }], 1000);
  ok(t4.includes('· 降级'), 'P §28c degraded 前序在标题标注');
  // 多依赖均分:靠后依赖不被靠前大依赖整段挤掉(旧 join.slice 的病)。
  const t5 = g.buildUpstreamContext([{ id: 'p', status: 'succeeded', result: 'Y'.repeat(8000) }, { id: 'q', status: 'succeeded', result: 'q-body' }], 400);
  ok(t5.includes('### q (succeeded)') && t5.includes('q-body'), 'P §28c 均分预算:靠后依赖 q 仍完整可见(不被 p 挤掉)');
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// [A] 源抽取实跑:§28a maybeCompactSubHistory(L1/L2 + 原地 splice + 钉 task[0])
// ══════════════════════════════════════════════════════════════════════════════════════════════════
console.log('\n── [A] §28a maybeCompactSubHistory ──');
const mm = src.match(/async function maybeCompactSubHistory\(opts\) \{[\s\S]*?\n\}/);
// 子代理与主回合共用的两级压缩内核(10 runAutoCompaction)—— 一起抽出来跑,判据只有一处。
const km = src.match(/async function runAutoCompaction\(ctx\) \{[\s\S]*?\n\}/);
ok(!!mm && !!km, 'A 源抽取 maybeCompactSubHistory + 共用内核 runAutoCompaction');
// 抽真 evaporateHistory + recentTurnsBoundary(保真);其余注入桩。
const em = src.match(/function evaporateHistory\(history(?:, opts)?\) \{[\s\S]*?\n\}/);
const evaporateHistory = new Function('EVAPORATED_PREFIX','VisualPipeline', 'memoryToolBehind', em[0] + '\nreturn evaporateHistory;')('[已省略:',require(SERVER).dispatchTestHooks.VisualPipeline,
  require('./lib/server-internals').loadServerInternals(['memoryToolBehind']).memoryToolBehind); // 注入模块级常量
// 126-111b:签名多了第三个形参 byUnits(已过门的布尔)。抽取式跟着放宽 —— 写死旧签名的话,
// 一改签名这里就 match 到 null,而 null[0] 的报错离真因隔着十万八千里(实测就是这么炸的)。
const rm = src.match(/function recentTurnsBoundary\(history, maxTailTokens(?:, byUnits)?\) \{[\s\S]*?\n\}/);
// 桩:窗口 1000 token;估算 = 各消息 content 长度/4 + 40/条;摘要内核可控 ok/summary。
const providerContextWindow = () => 1000;
const estimateHistoryTokens = h => (Array.isArray(h) ? h : []).reduce((t, m) => t + 40 + Math.ceil(String((m && m.content) || '').length / 4), 0);
const userBlockStarts = history => {
  const idx = [];
  for (let i = 0; i < history.length; i++) if (history[i] && history[i].role === 'user') idx.push(i);
  return idx;
};
// 126-111b:退化那一支要用 historyUnitStarts(与 111a 同一个原语)。从源码里【抽真的那一份】注进来,
// 不在这儿另写一遍 —— 判据只有一处这条纪律在沙箱里也得成立(与 evaporateBudgetBoundaryEnabled 同理)。
const um = src.match(/function historyUnitStarts\(history\) \{[\s\S]*?\n\}/);
const historyUnitStarts = new Function(um[0] + '\nreturn historyUnitStarts;')();
const recentTurnsBoundary = new Function('estimateHistoryTokens', 'userBlockStarts', 'COMPACT_RESEED_TAIL_MAX_TOKENS', 'historyUnitStarts', rm[0] + '\nreturn recentTurnsBoundary;')(
  estimateHistoryTokens, userBlockStarts, 16000, historyUnitStarts
);
let summaryOk = true;
const providerSummaryCall = async () => (summaryOk ? { ok: true, summary: 'SUMMARY', usage: null } : { ok: false, error: 'boom' });
let recordCalls = 0; const recordCompactUsage = () => { recordCalls++; };
// 第45波:maybeCompactSubHistory 预算判定改走 calibratedEstimate(45d 校准入口)—— 桩镜像「无样本=因子1」。
const calibratedEstimate = (p, m, h) => estimateHistoryTokens(h);
const resolveCompactionProvider = (config, provider) => ({ provider, model: provider && provider.model });
const CompactionPlan = require(SERVER).CompactionPlan;
// 126-111a:maybeCompactSubHistory 现在会问一声「L1 边界要不要按 token 预算算」。注**真函数**,
// 不在这儿另写一份假的(判据只有一处,沙箱里也得成立)。开关默认关,所以本文件的判据逐字节不变;
// 缺了它会 ReferenceError 被 maybeCompactSubHistory 的 try/catch 吞成「没压缩」,A 组十条全红。
const evaporateBudgetBoundaryEnabled = require(SERVER).evaporateBudgetBoundaryEnabled;
const historyReadDedupEnabled = require(SERVER).historyReadDedupEnabled; // 126-111e:同上
// 126-111b:maybeCompactSubHistory 的 reseed 出口现在会问一声「要不要按单元退化」并过一遍配对安全网。
// **第三次**了:往这个函数里加任何跨模块调用,都要回来补这处沙箱,否则 ReferenceError 被它自己的
// try/catch 吞成「没压缩」,A 组一片红而真因在别处。
const reseedTailUnitsEnabled = require(SERVER).reseedTailUnitsEnabled;
const repairProviderHistoryPairing = require(SERVER).repairProviderHistoryPairing;
// 第四次:runAutoCompaction 读 compactionPlan.l1SufficientRatio(L1「够了」的低水位)—— 注真规则(规则 JSON 是唯一可审计输入)。
const CONTEXT_GOVERNANCE_RULES = require('../ruyi-workbench/app/src/context-governance-rules.json');
// 第五次:L2 重播种之后附「已执行工具调用」机器索引(10 buildCompactionToolIndex)。本组只验压缩内核的判据与装回,
// 索引本身另有单测(unit/compaction-tool-index.test.js 经 CompactionPlan/buildObservationRecallPrompt 验)—— 这里注空串桩。
const buildCompactionToolIndex = () => '';
const maybeCompactSubHistory = new Function(
  'providerContextWindow', 'estimateHistoryTokens', 'calibratedEstimate', 'evaporateHistory', 'providerSummaryCall', 'recentTurnsBoundary', 'recordCompactUsage', 'resolveCompactionProvider', 'COMPACT_RESEED_TAIL_MAX_TOKENS', 'CompactionPlan', 'evaporateBudgetBoundaryEnabled', 'historyReadDedupEnabled', 'reseedTailUnitsEnabled', 'repairProviderHistoryPairing', 'logEvent', 'CONTEXT_GOVERNANCE_RULES', 'compactionSummaryFailures', 'COMPACTION_SUMMARY_FAILURE_COOLDOWN_MS', 'buildCompactionToolIndex', 'sessionObjectIsStale',
  km[0] + '\n' + mm[0] + '\nreturn maybeCompactSubHistory;'
)(providerContextWindow, estimateHistoryTokens, calibratedEstimate, evaporateHistory, providerSummaryCall, recentTurnsBoundary, recordCompactUsage, resolveCompactionProvider, 16000, CompactionPlan, evaporateBudgetBoundaryEnabled, historyReadDedupEnabled, reseedTailUnitsEnabled, repairProviderHistoryPairing, () => {}, CONTEXT_GOVERNANCE_RULES, new Map(), 10 * 60 * 1000, buildCompactionToolIndex, require(SERVER).sessionObjectIsStale);

// ============ A2: truncateToolResult 的 base64 图片字段专用处理(防 60KB 平切切坏图) ============
// 直接调用实际函数，分页和多模态截断使用同一份生产依赖。
const { truncateToolResult, IMG_B64_TRIM_RE } = require('./lib/server-internals').loadServerInternals(['truncateToolResult', 'IMG_B64_TRIM_RE']);
ok(typeof truncateToolResult === 'function' && IMG_B64_TRIM_RE instanceof RegExp, 'A2 生产截断函数与图片匹配规则已加载');

const cfg = { autoCompactThreshold: 0.8 }; // budget = 0.8 × 1000 = 800 token
const prov = { id: '__context_governance_fixture__', model: 'm', contextWindow: 1000 };
(async () => {
  // (1) 未超预算 → 不动。
  {
    const sub = [{ role: 'user', content: 'task' }, { role: 'assistant', content: 'a' }, { role: 'tool', tool_call_id: 't1', content: 'small' }];
    const ref = sub;
    const changed = await maybeCompactSubHistory({ subHistory: sub, sys: 'sys', provider: prov, subModel: 'm', config: cfg, onEvent: () => {} });
    ok(changed === false && sub === ref && sub.length === 3, 'A(1) 未超预算→不压缩,数组不动');
  }
  // (2) 超预算 + L1 evaporate 足够 → 蒸发旧 tool 结果,返回 true,数组同一引用(原地)。
  {
    const big = 'Z'.repeat(3200); // ~800 token 单条,足以越 800 budget
    const sub = [
      { role: 'user', content: 'task' },
      { role: 'assistant', content: '', tool_calls: [{ id: 't1', type: 'function', function: { name: 'x', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 't1', content: big },
      { role: 'assistant', content: 'a2' },
      { role: 'assistant', content: 'a3' },
    ];
    const ref = sub;
    let ev = null;
    const changed = await maybeCompactSubHistory({ subHistory: sub, sys: 'sys', provider: prov, subModel: 'm', config: cfg, onEvent: e => { if (e && e.type === 'compact') ev = e; }, subagentId: 's1' });
    ok(changed === true && sub === ref, 'A(2) 超预算→压缩,数组同一引用');
    ok(ev && ev.mode === 'evaporate' && ev.subagentId === 's1', 'A(2) 发 compact/evaporate 事件带 subagentId');
    ok(sub[2].content.startsWith('[已省略:'), 'A(2) L1 蒸发旧 tool 结果(占位)');
    // 配对不破:每个 assistant.tool_calls[].id 仍有匹配 role:'tool'。
    const toolIds = new Set(sub.filter(m => m.role === 'tool').map(m => m.tool_call_id));
    const callIds = sub.filter(m => m.tool_calls).flatMap(m => m.tool_calls.map(tc => tc.id));
    ok(callIds.every(id => toolIds.has(id)), 'A(2) 蒸发后 tool_call/tool 配对不破');
  }
  // (3) 超预算 + L1 蒸发不到(唯一 tool 落在最近 2 assistant 之内)→ L2 摘要重播种:原地 splice + 钉 task[0] + 记账。
  {
    summaryOk = true; recordCalls = 0;
    // 现实子代理形状:单 user(task at [0])+ 大 assistant/tool。tool 在最近 2 assistant 内 → evaporate=0 → 直接 L2。
    const sub = [
      { role: 'user', content: 'TASK0' },
      { role: 'assistant', content: 'A'.repeat(4000) },
      { role: 'tool', tool_call_id: 't1', content: 'T'.repeat(4000) },
      { role: 'assistant', content: 'B'.repeat(4000) },
    ];
    const ref = sub;
    let ev = null; const seq = [];
    const changed = await maybeCompactSubHistory({ subHistory: sub, sys: 'sys', provider: prov, subModel: 'm', config: cfg, onEvent: e => { if (e && e.type === 'compact') { ev = e; seq.push(e); } }, subagentId: 's2', parentSession: { id: 'p' } });
    ok(changed === true && sub === ref, 'A(3) L2→数组【同一引用】(原地 splice,非重新赋值)');
    ok(ev && ev.mode === 'summary', 'A(3) 发 compact/summary 事件');
    // L2 摘要调用前先报 started(前端据此显示「压缩中」),收尾 completed 带 afterTokens;两条都带 subagentId。
    ok(seq.length === 2 && seq[0].phase === 'started' && seq[0].mode === 'summary' && typeof seq[0].beforeTokens === 'number' && seq[0].afterTokens === undefined
      && seq[1].phase === 'completed' && typeof seq[1].afterTokens === 'number' && seq.every(e => e.subagentId === 's2'),
      'A(3) L2 事件序列 started → completed(' + seq.map(e => e.mode + ':' + e.phase).join(',') + ')');
    ok(sub[0].role === 'user' && /TASK0/.test(sub[0].content) && /SUMMARY/.test(sub[0].content), 'A(3) 首条 user 并入【原始 task + 摘要】(不连续 user)');
    ok(sub[1] && sub[1].role === 'assistant', 'A(3) reseed 交替:user→assistant');
    ok(sub.length < 4, 'A(3) 重播种后长度收缩(4→2)');
    ok(recordCalls === 1, 'A(3) 摘要调用记 aux 台账(recordCompactUsage)');
  }
  // (4) L1 蒸发到旧 tool 但仍超预算(近窗还有大 tool)→ L2 内核失败 → 保 L1 蒸发结果、不抛、不中断。
  {
    summaryOk = false;
    const big = 'Z'.repeat(4000);
    const sub = [
      { role: 'user', content: 'task' },
      { role: 'assistant', content: '', tool_calls: [{ id: 't1' }] },
      { role: 'tool', tool_call_id: 't1', content: big },       // 落在最近2assistant之前 → 蒸发
      { role: 'assistant', content: 'a2' },
      { role: 'tool', tool_call_id: 't2', content: big },       // 近窗 → 保留,使 after1 仍超预算 → 进 L2
      { role: 'assistant', content: 'a3' },
    ];
    const seq = [];
    const changed = await maybeCompactSubHistory({ subHistory: sub, sys: 'sys', provider: prov, subModel: 'm', config: cfg, onEvent: e => { if (e && e.type === 'compact') seq.push(e); } });
    ok(changed === true && sub[2].content.startsWith('[已省略:'), 'A(4) L2 内核失败→保留 L1 蒸发结果,不抛');
    // L2 失败也必须收口(failed),否则活动条会一直挂在「压缩中」。
    ok(seq.map(e => e.mode + ':' + (e.phase || '')).join(',') === 'evaporate:,summary:started,summary:failed' && /boom/.test(seq[2].error || ''),
      'A(4) 事件序列 evaporate → summary started → summary failed(' + seq.map(e => e.mode + ':' + e.phase).join(',') + ')');
    summaryOk = true;
  }

  // (5) 固定 token 尾部走真实 L2 重播种：保留完整近期 user 回合，不能把 tool 对切开。
  {
    const sub = [
      { role: 'user', content: 'TASK0' },
      { role: 'assistant', content: '旧上下文 '.repeat(1200) },
      { role: 'user', content: 'RECENT_TAIL' },
      { role: 'assistant', content: '', tool_calls: [{ id: 'tail-1', type: 'function', function: { name: 'file_read', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 'tail-1', content: '近期工具结果' },
    ];
    // 窗口取 2000:摘要与重播种的固定文字先占一份,剩下的才给尾部,1000 的窗口放不下整个回合。
    const changed = await maybeCompactSubHistory({ subHistory: sub, sys: 'sys', provider: { ...prov, contextWindow: 2000 }, subModel: 'm', config: cfg, onEvent: () => {} });
    ok(changed === true && sub[0].role === 'user' && /TASK0/.test(sub[0].content) && sub[2] && sub[2].role === 'user' && sub[2].content === 'RECENT_TAIL',
      'A(5) L2 保留固定预算内的近期完整 user 尾部');
    const ids = new Set(sub.filter(m => m.role === 'tool').map(m => m.tool_call_id));
    ok(sub.filter(m => Array.isArray(m.tool_calls)).flatMap(m => m.tool_calls).every(tc => ids.has(tc.id)),
      'A(5) L2 固定尾部后 tool_call/tool 配对仍完整');
  }

  // (6) 滞回水位(与主回合共用内核后子代理才有):压完记下水位;之后估算越过预算但没越过「水位 + max(2K, 2% 窗口)」
  //     就不再压 —— 修前子代理没有水位,贴着预算线时每迭代白蒸发一次、白付一次 L2 摘要。对照组不给 state,同一份历史照压。
  {
    summaryOk = true;
    const mk = () => [
      { role: 'user', content: 'task' },
      { role: 'assistant', content: '', tool_calls: [{ id: 't1', type: 'function', function: { name: 'x', arguments: '{}' } }] },
      { role: 'tool', tool_call_id: 't1', content: 'Z'.repeat(3200) },
      { role: 'assistant', content: 'a2' },
      { role: 'assistant', content: 'a3' },
    ];
    const state = { watermark: 0 };
    const sub = mk();
    const first = await maybeCompactSubHistory({ subHistory: sub, sys: 'sys', provider: prov, subModel: 'm', config: cfg, onEvent: () => {}, state });
    ok(first === true && state.watermark > 0 && state.watermark < 800, `A(6) 压完记下滞回水位(${state.watermark})`);
    // 用可压缩的回复越过预算线。未读的输入会被保留，即使没有水位，摘要也省不下空间。
    sub.push({ role: 'assistant', content: 'Y'.repeat(2200) });       // 超过 800，仍低于 95% 安全线
    let ev = 0;
    const second = await maybeCompactSubHistory({ subHistory: sub, sys: 'sys', provider: prov, subModel: 'm', config: cfg, onEvent: () => { ev++; }, state });
    ok(second === false && ev === 0, 'A(6) 水位以内不再压(零事件、零摘要调用)');
    const control = mk();
    await maybeCompactSubHistory({ subHistory: control, sys: 'sys', provider: prov, subModel: 'm', config: cfg, onEvent: () => {} });
    control.push({ role: 'assistant', content: 'Y'.repeat(2200) });
    const third = await maybeCompactSubHistory({ subHistory: control, sys: 'sys', provider: prov, subModel: 'm', config: cfg, onEvent: () => {} });
    ok(third === true, 'A(6) 对照:不带水位的同一份历史会再压一次');
    sub.at(-1).content = 'Y'.repeat(3000);
    const full = await maybeCompactSubHistory({ subHistory: sub, sys: 'sys', provider: prov, subModel: 'm', config: cfg, onEvent: () => {}, state });
    ok(full === true, 'A(6) 满窗时原有滞回水位不再阻止自动压缩');
  }

  // ============ A2: base64 图片字段专用处理 ============
  {
    // (1) 超大 base64 图片字段 → 整体替换为占位;替换后 JSON 仍合法(可 parse,无坏切)。
    const big = 'A'.repeat(100000);
    const out = truncateToolResult('screenshot', JSON.stringify({ ok: true, width: 1280, height: 720, image_base64: big }));
    ok(out.length <= 60000, 'A2(1) 图片压缩后结果 ≤ 60KB 预算 (got ' + out.length + ')');
    ok(/\[base64 image: 100000 chars trimmed/.test(out), 'A2(1) 大 base64 整体替换为占位(含原长度报告)');
    let parsed = null; try { parsed = JSON.parse(out); } catch { /* ignore */ }
    ok(!!parsed && typeof parsed.image_base64 === 'string' && parsed.width === 1280, 'A2(1) 压缩后 JSON 仍合法且元信息保留(平切必坏 JSON,整体替换不坏)');
    // (2) 小 base64(不超阈值)不动。
    const small = 'B'.repeat(1000);
    const out2 = truncateToolResult('screenshot', JSON.stringify({ ok: true, image_base64: small }));
    ok(out2.includes(small) && !/\[base64 image:/.test(out2), 'A2(2) 小 base64 不受影响(原样保留)');
    // (3) 非图片大字段(如超长正文)→ 无图片匹配 → 回退平切(不产生 base64 占位)。
    const out3 = truncateToolResult('http_request', JSON.stringify({ ok: true, body: 'X'.repeat(100000) }));
    ok(out3.length <= 60000 + 200 && !/\[base64 image:/.test(out3) && /已截断/.test(out3), 'A2(3) 非图片大字段回退平切(带截断标记)');
    // (4) 大图片 + 更大正文(替换后仍超限)→ 回退平切 trimmed:平切只切文本,不切到任何 base64 中间。
    // (5) data:image/ URI 前缀的大图(>预算)→ 同样整体替换,前缀后的 base64 不被半切。
    const out5 = truncateToolResult('observe', JSON.stringify({ ok: true, image: 'data:image/jpeg;base64,' + 'C'.repeat(100000) }));
    ok(out5.length <= 60000 && /\[base64 image: \d+ chars trimmed/.test(out5), 'A2(5) data: 前缀大图整体替换(不半切)');
    let p5 = null; try { p5 = JSON.parse(out5); } catch { /* ignore */ }
    ok(!!p5 && p5.image.startsWith('[base64 image:'), 'A2(5) data: 前缀图压缩后 JSON 仍合法');
    // (4) 大图片 + 更大正文(替换后仍超限)→ 回退平切 trimmed:平切只切文本,不切到任何 base64 中间。
    const out4 = truncateToolResult('screenshot', JSON.stringify({ ok: true, body: 'Y'.repeat(100000), image_base64: 'A'.repeat(90000) }));
    ok(out4.length <= 60000 + 200, 'A2(4) 图+文双超 → 回退平切仍 ≤ 预算');
    // 回退平切切的是 trimmed(图片已占位化):image_base64 字段要么【整段裁掉】、要么以【完整占位】保留 —— 绝不半切。
    ok(!out4.includes('image_base64') || /\[base64 image:/.test(out4), 'A2(4) 图片字段整段裁掉或完整占位保留,绝不半切');
    ok(/已截断/.test(out4), 'A2(4) 回退平切带截断标记');
  }

  console.log('');
  if (fail) { console.log('CONTEXT-GOVERNANCE E2E: FAIL (' + fail + ')'); process.exit(1); }
  console.log('CONTEXT-GOVERNANCE E2E: ALL PASS');
})();
