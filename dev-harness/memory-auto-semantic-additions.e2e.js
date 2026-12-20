'use strict';
// E2E：无人值守发送时的纯语义记忆补入（152 文末，2026-12-01 维护者拍板后实现）。
// 真 06d/06hc 源码（按 manifest 拼接）、真记忆文件、临时 HOME、合成编码器、断网可跑；只挂与 memory-preflight-snapshot 相同的观察钩子。
//
//   [O] 开关 memoryAutoSemanticAdditionsV1：配置文件里没有这个键时读出来是开（2026-12-01 起默认开）；显式 false 时与只重排相同，不补纯语义条目。
//   [A] 打开后：参照向量未缓存时不补并踢后台预编码；预编码完成后补入；未过参照差值不补；每轮至多一条；
//       已在本轮名单里的规则补位不再提名；补入项让记忆段超预算时只放弃这一条、保留重排；补入项出现在发给模型的记忆段里。
//   [V] 补入打开时自动发送走整批回验（准入首尾两次全量回验），且以下改动都不会让补入项被披露：
//       查询编码期间改写、首次读到后同尺寸改写、排名后披露前改写、删除、会话排除、加密换钥匙。
//
// 反向验证（2026-12-01 已做）：把 01c 的 memoryAutoSemanticAdditionsEnabled 恒返回 false，[A] 全红，需要先有补入项的 [V0]/[V3] 也红；
// [O] 与 [V1]/[V2] 仍绿（它们的「不披露」不依赖补入是否发生）。
require('./lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), Module = require('node:module');
const { createRunner } = require('./lib/harness');
const t = createRunner('MEMORY AUTO SEMANTIC ADDITIONS'), { ok } = t;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-memory-auto-additions-'));
process.env.RUYI_HOME = home; process.env.WIN_CLAUDE_WORKBENCH_HOME = home; process.env.RUYI_DISABLE_SEMANTIC = '1';
const baseConfig = { configSchema: 9, permissionMode: 'bypass', semanticRetrievalV1: true, runtimeMemoryVectorRecallV1: true, memoryRelevanceMaxV1: 3, autoImportClaudeCodeMcp: false };
const configFile = path.join(home, 'config.json');
const writeConfig = cfg => fs.writeFileSync(configFile, JSON.stringify(cfg));
writeConfig(baseConfig);
const app = path.resolve(__dirname, '../ruyi-workbench/app');
const manifest = JSON.parse(fs.readFileSync(path.join(app, 'src/manifest.json'), 'utf8'));
const source = manifest.modules.map(m => fs.readFileSync(path.join(app, 'src', typeof m === 'string' ? m : m.file), 'utf8')).join('\n');
const mod = new Module(path.join(app, 'server.js'), module); mod.filename = path.join(app, 'server.js'); mod.paths = Module._nodeModulePaths(app);
let code = source;
for (const [anchor, replacement] of [
  ["const codecProof=typeof SemanticRuntimeTransportProof!=='undefined'?SemanticRuntimeTransportProof:null;",
   "const codecProof=module.snapshotCodec || (typeof SemanticRuntimeTransportProof!=='undefined'?SemanticRuntimeTransportProof:null);"],
  ['const check = async (phase, watch) => {', 'const check = async (phase, watch) => { module.beforeWatch?.(phase,watch);'],
  ['return files.every((file, index) => afterVerify', 'module.afterFileReads?.(files); return files.every((file, index) => afterVerify'],
  ['try { await revalidateMemorySemantic([', 'try { module.beforeDisclosure?.(entries,semanticStatus); await revalidateMemorySemantic(['],
  // 只放宽本夹具的发送预算：这里的断言都不依赖 400 ms 这个值，而并行回归的负载下真预算会让发送退回基线（2026-12-01 注入慢编码复现过）。
  // 记忆头这一步的预算超时由 memory-send-budget 单测与 memory-preflight-snapshot 覆盖；参照这一步的超时由下面的 [A8] 覆盖。
  ['const MEMORY_SEND_SEMANTIC_BUDGET_MS = 400;', 'const MEMORY_SEND_SEMANTIC_BUDGET_MS = 2000;'],
]) {
  if (code.split(anchor).length !== 2) throw Error('fixture hook anchor changed: ' + anchor.slice(0, 60));
  code = code.replace(anchor, replacement);
}
mod._compile(code + '\nmodule.exports.__test={resolveMemoryPreflight,loadMemoryRegistry,memoryProjectDir,buildMemoryTurnSection,buildMemoryPromptSection,memorySemanticBudgetSafe,proposeMemoryRelation,confirmMemoryRelation,deleteMemoryRelation,anchors:MEMORY_SEMANTIC_REFERENCE_ANCHORS,gemmaContract:SemanticWindowPolicy.CONTRACT,prime:entries=>memorySemanticRecall.prime(entries),primeReference:()=>memorySemanticRecall.primeReference(),pending:()=>memoryHeaderPrewarm.pending(),resetScorer:()=>{memorySemanticRetrieval=null;},keyHooks:WorkDataStore.Hooks,bodyStore:memoryBodyStore,invalidateConfigReads,readConfig,setRuntime:hooks=>Object.assign(SemanticRuntimeHooks,hooks),clearSemantic:()=>MemorySemanticHooks.clear()};', mod.filename);
const srv = mod.exports, a = srv.__test;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ids = entries => entries.map(entry => entry.id).sort().join(',');
function pinMtime(file) { const st = fs.statSync(file), whole = new Date(Math.floor(st.mtimeMs / 1000) * 1000); fs.utimesSync(file, whole, whole); }
function rewriteSameSize(file, from, to) {
  const st = fs.statSync(file), text = fs.readFileSync(file, 'utf8');
  if (from.length !== to.length || !text.includes(from)) throw Error('fixture rewrite');
  fs.writeFileSync(file, text.replace(from, to)); fs.utimesSync(file, st.atime, st.mtime);
  const after = fs.statSync(file);
  return after.size === st.size && after.mtimeMs === st.mtimeMs;
}
// 合成向量：查询恒为 e0；文档的余弦由文本决定。参照文本的余弦由 anchorCosine 控制，借此设定「参照差值」。
const unit = cosine => { const v = Array(768).fill(0); v[0] = cosine; v[1] = Math.sqrt(Math.max(0, 1 - cosine * cosine)); return v; };
let slowSecondPrepareMs = 0, prepareCalls = 0, anchorCosine = 0.70, keywordCosine = 0.10, onQueryEncode = null, foregroundDocuments = 0, queryEncodes = 0;
const anchorSet = new Set(a.anchors);
function cosineFor(text) {
  if (anchorSet.has(text)) return anchorCosine;
  if (/amber archive/i.test(text)) return keywordCosine;
  if (/violet chart|紫色图表/i.test(text)) return 0.835;
  if (/violet ledger from the shop/i.test(text)) return 0.92;
  if (/violet ledger/i.test(text)) return 0.89;
  if (/violet twin/i.test(text)) return 0.88;
  if (/violet triple/i.test(text)) return 0.87;
  if (/violet late/i.test(text)) return 0.71;
  if (/violet slow/i.test(text)) return 0.65;
  if (/violet early/i.test(text)) return 0.69;
  if (/violet ink/i.test(text)) return 0.855;
  if (/violet rule/i.test(text)) return 0.93;
  return 0.10;
}

async function main() {
  const project = path.join(home, 'project'), dir = a.memoryProjectDir(project);
  fs.mkdirSync(project); fs.mkdirSync(dir, { recursive: true });
  const session = await srv.createSession({ title: 'auto additions', cwd: project }); session.turnSeq = 1;
  const files = {};
  const writeMemory = (id, name, type = 'reference') => {
    files[id] = path.join(dir, id + '.md');
    fs.writeFileSync(files[id], ['---', 'name: ' + name, 'description: ' + name, 'type: ' + type, '---', name].join('\n'));
    pinMtime(files[id]);
  };
  // keyword：与查询「amber」有共同词；semantic：只靠向量；other：无关。
  writeMemory('keyword', 'amber archive'); writeMemory('semantic', 'violet ledger'); writeMemory('other', 'indigo shelf');
  await sleep(2700); // 时间戳粒度窗口过后再当快照基线（同 memory-preflight-snapshot）
  const epoch = Object.freeze({}), issued = new WeakSet();
  mod.snapshotCodec = { snapshot: () => epoch, verify: value => { if (!issued.has(value)) throw Error('unknown reply'); return value; } };
  const { modelId, modelFingerprint } = a.gemmaContract;
  const descriptor = () => ({ available: true, state: 'ready', policyReady: true, modelId, modelFingerprint, retrievalThresholds: { search: .70, automatic: null } });
  a.resetScorer();
  a.setRuntime({ descriptor, estimateEncodingBudget: () => 125, prepare: async () => { if (slowSecondPrepareMs && ++prepareCalls === 2) await sleep(slowSecondPrepareMs); return descriptor(); }, prewarm: async () => descriptor(), encode: async (texts, options) => {
    if (options.role === 'document' && options.priority !== 'background') foregroundDocuments += texts.length;
    if (options.role === 'query') queryEncodes++;
    if (options.role === 'query' && onQueryEncode) { const action = onQueryEncode; onQueryEncode = null; await action(); }
    const vectors = texts.map(text => options.role === 'query' ? unit(1) : unit(cosineFor(text)));
    const value = { ok: true, modelFingerprint, vectors, truncated: texts.map(() => false) };
    issued.add(value); return value;
  } });
  delete process.env.RUYI_DISABLE_SEMANTIC;
  const onConfig = { ...baseConfig, memoryAutoSemanticAdditionsV1: true };
  const useConfig = cfg => { writeConfig(cfg); a.invalidateConfigReads(); };
  const primeHeaders = async () => { a.clearSemantic(); const r = await a.prime(await a.loadMemoryRegistry(project)); if (r.status !== 'ready') throw Error('prime ' + JSON.stringify(r)); };
  const primeAll = async () => { await primeHeaders(); const r = await a.primeReference(); if (r.status !== 'ready') throw Error('prime reference ' + JSON.stringify(r)); };
  const send = (q, cfg) => a.resolveMemoryPreflight(session, project, q, null, cfg);
  const has = (result, id) => result.entries.some(entry => entry.id === id);
  const waitPrewarm = async () => { const until = Date.now() + 10000; while (a.pending() && Date.now() < until) await sleep(20); return !a.pending(); };

  // [O] 默认开；显式关闭时只重排。
  writeConfig(baseConfig); a.invalidateConfigReads();
  const defaults = await a.readConfig();
  ok(defaults.memoryAutoSemanticAdditionsV1 === true, '[O] a config file without the key reads the switch as on (default on)');
  await primeAll();
  const byDefault = await send('crimson', defaults);
  ok(byDefault.status.semantic?.automaticCandidates === true && has(byDefault, 'semantic'), '[O] a send with the default config adds the pure-semantic memory');
  writeConfig({ ...baseConfig, memoryAutoSemanticAdditionsV1: 'false' }); a.invalidateConfigReads();
  ok((await a.readConfig()).memoryAutoSemanticAdditionsV1 === false, '[O] a non-boolean value is normalised to off');
  const offConfig = { ...baseConfig, memoryAutoSemanticAdditionsV1: false };
  useConfig(offConfig);
  await primeAll();
  const off = await send('crimson', offConfig);
  ok(off.status.semantic?.status === 'reranked' && off.status.semantic.automaticCandidates === false && off.status.semantic.mode === 'rerank-only'
    && !has(off, 'semantic') && off.status.semantic.semanticAddition === undefined, '[O] with the switch explicitly off: rerank only, nothing added');

  // [A1] 打开后，参照向量不在缓存：不补、标 reference-unavailable、踢后台预编码；预编码完成后同一句补入。
  useConfig(onConfig);
  await primeHeaders(); // 只编记忆头，不编参照
  const documentsBefore = foregroundDocuments;
  const cold = await send('crimson', onConfig);
  ok(cold.status.semantic?.status === 'reranked' && cold.status.semantic.semanticAddition?.status === 'reference-unavailable' && !has(cold, 'semantic')
    && foregroundDocuments === documentsBefore, `[A1] without cached reference vectors nothing is added and the send encodes no document (${JSON.stringify(cold.status.semantic)})`);
  const settled = await waitPrewarm();
  const warmed = await send('crimson', onConfig);
  ok(settled && warmed.status.semantic?.semanticAddition?.status === 'added' && has(warmed, 'semantic') && warmed.status.semantic.semanticOnlyMatches === 1
    && warmed.status.semantic.automaticCandidates === true, `[A1] background prewarm primes the reference anchors and the next send adds the memory (${JSON.stringify(warmed.status.semantic?.semanticAddition)})`);
  const rendered = a.buildMemoryTurnSection(warmed.entries, 'openai', onConfig, null, warmed.status);
  ok(rendered.includes('[semantic]('), '[A2] the added memory appears in the memory section sent to the model');
  const legacy = path.join(dir, 'legacy.md');
  fs.writeFileSync(legacy, '---\nname: violet ledger from the shop\ntype: reference\n---\nThe ledger cost $80.');
  await primeAll();
  const price = await send('这份账本的报价是多少？', onConfig);
  ok(price.status.semantic?.semanticAddition?.status === 'missing-fact-evidence' && !has(price, 'semantic') && !has(price, 'legacy'),
    '[A2] a high cosine cannot use the legacy first-paragraph display fallback to establish a missing price');
  fs.writeFileSync(legacy, '---\nname: violet ledger from the shop\ndescription: The ledger cost $80. A 6 mm screw holds the cover in place.\ntype: reference\n---\nThe ledger cost $80.');
  await primeAll();
  const statedPrice = await send('这份账本的报价是多少？', onConfig);
  ok(statedPrice.status.semantic?.semanticAddition?.status === 'added' && has(statedPrice, 'legacy'),
    '[A2] the same price explicitly recorded in the header qualifies the cross-language addition');
  const thicknessQuestion = '这份账本的封面有多厚？';
  const missingThickness = await send(thicknessQuestion, onConfig);
  const absentSection = a.buildMemoryTurnSection(missingThickness.entries, 'openai', onConfig, null, missingThickness.status);
  ok(missingThickness.status.semantic?.semanticAddition?.status === 'missing-fact-evidence'
    && !absentSection.includes('[legacy](') && !absentSection.includes('[semantic]('),
    '[A2] asking for cover thickness cannot send the price and the size of a screw as evidence');
  fs.writeFileSync(legacy, '---\nname: violet ledger from the shop\ndescription: The ledger cover is 3 mm thick.\ntype: reference\n---\nThe ledger cover is 3 mm thick.');
  await primeAll();
  const statedThickness = await send(thicknessQuestion, onConfig);
  const presentSection = a.buildMemoryTurnSection(statedThickness.entries, 'openai', onConfig, null, statedThickness.status);
  ok(statedThickness.status.semantic?.semanticAddition?.status === 'added' && presentSection.includes('[legacy]('),
    '[A2] the same question sends the header once the cover thickness is visible in English');
  fs.unlinkSync(legacy);

  // [A3] 参照差值不够（0.89 − 0.76 = 0.13 < 0.15）：不补。
  anchorCosine = 0.76; await primeAll();
  const queriesBefore = queryEncodes;
  const below = await send('crimson', onConfig);
  ok(below.status.semantic?.semanticAddition?.status === 'below-reference-margin' && !has(below, 'semantic'), '[A3] a candidate below the reference margin is not added');
  ok(queryEncodes - queriesBefore === 1, `[A3] the reference check reuses the query vector: one query encode per send (${queryEncodes - queriesBefore})`);
  anchorCosine = 0.70;

  // [A4] 两条候选都过线时只补分数最高的一条。
  writeMemory('semantic2', 'violet ink'); await sleep(2700); await primeAll();
  const two = await send('crimson', onConfig);
  ok(two.status.semantic?.semanticOnlyMatches === 1 && has(two, 'semantic') && !has(two, 'semantic2'), `[A4] at most one memory is added per send (${ids(two.entries)})`);

  // [A4] 第一名与第二名几乎同分（0.89 对 0.88）：分不清哪条才是答案，一条也不补。
  writeMemory('twin', 'violet twin'); await sleep(2700); await primeAll();
  const twins = await send('crimson', onConfig);
  ok(twins.status.semantic?.semanticAddition?.status === 'no-clear-lead' && twins.status.semantic.semanticOnlyMatches === 0,
    `[A4] two headers with almost the same score are ambiguous: nothing is added (${ids(twins.entries)}, ${JSON.stringify(twins.status.semantic?.semanticAddition)})`);
  fs.rmSync(files.twin);

  // [A5] 本轮名单里的规则补位（零命中的 convention）已经是全库最相关的一条：它本来就会发出，不再另补第二名。
  writeMemory('rule', 'violet rule', 'convention'); await sleep(2700); await primeAll();
  const fills = await send('crimson', onConfig);
  ok(has(fills, 'rule') && !has(fills, 'semantic') && fills.status.semantic?.semanticAddition?.status === 'none',
    `[A5] when a listed rule is already the best match, the second best is not added next to it (${ids(fills.entries)})`);
  for (const id of ['semantic2', 'rule']) fs.rmSync(files[id]);
  await sleep(2700); await primeAll();

  // [A6] 补入项让记忆段超出预算：只放弃补入，仍完成重排。上限取「只有命中」可容纳、「命中＋补入」放不下的值。
  const registry = await a.loadMemoryRegistry(project);
  const keyword = registry.find(e => e.id === 'keyword'), semantic = registry.find(e => e.id === 'semantic');
  let cap = 500;
  while (cap < 6000 && !a.memorySemanticBudgetSafe([keyword], { ...onConfig, memoryIndexCharCapV1: cap })) cap += 10;
  const tight = { ...onConfig, memoryIndexCharCapV1: cap };
  const fitsBoth = a.memorySemanticBudgetSafe([keyword, semantic], tight);
  useConfig(tight);
  const budget = await send('amber', tight);
  ok(!fitsBoth && budget.status.semantic?.status === 'reranked' && budget.status.semantic.semanticAddition?.status === 'budget' && has(budget, 'keyword') && !has(budget, 'semantic'),
    `[A6] an addition that would overflow the index is dropped while the rerank is kept (cap=${cap}, ${JSON.stringify(budget.status.semantic?.semanticAddition)})`);
  useConfig(onConfig);

  // [A7] 名额已被真实命中占满时，无论补入项分数高低，都保留基线命中。
  const one = { ...onConfig, memoryRelevanceMaxV1: 1 };
  await primeAll();
  // 查询「amber crimson」只部分命中 keyword（不是强词法），这样语义候选才不会被强词法挡掉。
  const swap = await send('amber crimson', one);
  ok(swap.status.semantic?.semanticAddition?.status === 'cut-by-limit' && ids(swap.entries) === 'keyword' && swap.status.semantic.semanticOnlyMatches === 0,
    `[A7] with one slot a higher-scoring addition also preserves the baseline hit (${ids(swap.entries)}, ${JSON.stringify(swap.status.semantic?.semanticAddition)})`);
  keywordCosine = 0.92; await primeAll(); // 关键词命中本身就是全库第一名：没有候选可补
  const cut = await send('amber crimson', one);
  ok(cut.status.semantic?.semanticAddition?.status === 'none' && ids(cut.entries) === 'keyword' && cut.status.semantic.semanticOnlyMatches === 0,
    `[A7] nothing is nominated when the keyword match is already the best header (${ids(cut.entries)}, ${JSON.stringify(cut.status.semantic?.semanticAddition)})`);
  keywordCosine = 0.10;

  // An addition must survive confirmed supersession without removing a surviving baseline match.
  for (const [from, to, expected] of [
    ['keyword', 'semantic', 'superseded'],
    ['semantic', 'keyword', 'would-supersede-match'],
  ]) {
    useConfig(onConfig);
    const proposal = await a.proposeMemoryRelation({ type: 'supersedes', scope: 'project', from, to }, project);
    if (!proposal.ok || !(await a.confirmMemoryRelation(proposal.relation.id, project)).ok) throw Error('could not confirm supersession');
    await primeAll();
    const previous = await send('amber crimson', offConfig);
    const current = await send('amber crimson', onConfig);
    const wire = a.buildMemoryTurnSection(current.entries, 'openai', onConfig, null, current.status);
    ok(ids(previous.entries) === 'keyword' && ids(current.entries) === 'keyword'
      && current.status.semantic?.semanticAddition?.status === expected && current.status.semantic.semanticOnlyMatches === 0
      && wire.includes('[keyword](') && !wire.includes('[semantic]('), `[A10] ${from} supersedes ${to}: report ${expected} and send the original match`);
    if (expected === 'superseded') {
      writeMemory('semantic2', 'violet ink'); await primeAll();
      const next = await send('amber crimson', onConfig);
      ok(ids(next.entries) === 'keyword,semantic2' && next.status.semantic?.semanticAddition?.status === 'added'
        && next.status.semantic.semanticOnlyMatches === 1, '[A10] a superseded header leaves room for the next eligible header');
      fs.rmSync(files.semantic2);
    }
    await a.deleteMemoryRelation(proposal.relation.id, project);
  }
  const pendingEdge = await a.proposeMemoryRelation({ type: 'supersedes', scope: 'project', from: 'semantic', to: 'keyword' }, project);
  if (!pendingEdge.ok) throw Error('could not propose supersession');
  await primeAll();
  onQueryEncode = async () => { if (!(await a.confirmMemoryRelation(pendingEdge.relation.id, project)).ok) throw Error('could not confirm during encoding'); };
  const changedEdges = await send('amber crimson', onConfig);
  ok(changedEdges.status.recovered === 'stale' && ids(changedEdges.entries) === 'keyword',
    '[A10] confirming a new supersession during encoding invalidates the snapshots and recomputes the baseline');
  await a.deleteMemoryRelation(pendingEdge.relation.id, project);

  // Eight rule fills fit in the actual prompt, but their combined worst-case labels exceed the cap.
  const fillers = Array.from({ length: 8 }, (_, index) => 'rule-' + index);
  for (const id of fillers) writeMemory(id, 'linen storage ' + id, 'convention');
  const denseConfig = { ...onConfig, memoryRelevanceMaxV1: 8, memoryIndexCharCapV1: 2600 };
  useConfig(denseConfig); await primeAll();
  const dense = await send('crimson', denseConfig);
  ok(dense.entries.length === 8 && dense.entries[0].id === 'semantic'
    && dense.status.semantic?.semanticAddition?.status === 'added' && !a.memorySemanticBudgetSafe(dense.entries, denseConfig),
    '[A9] a full list of zero-hit rules admits one semantic row even when hypothetical labels on all eight would overflow');
  const peers = new Set(['a', 'b', 'c', 'd'].map(letter => letter.repeat(64)));
  const labels = new Map(dense.entries.map(entry => [entry.id, peers]));
  labels.supersededBy = new Map(dense.entries.map(entry => [entry.scope + ':' + entry.id, peers]));
  for (const engine of ['claude', 'openai']) {
    const line = a.buildMemoryPromptSection([semantic], engine, denseConfig, labels).split('\n').find(text => text.includes('[semantic]('));
    const rendered = a.buildMemoryPromptSection(dense.entries, engine, denseConfig, labels);
    ok(line && rendered.split('\n').includes(line) && rendered.length <= denseConfig.memoryIndexCharCapV1,
      `[A9] the complete semantic row survives maximum legal conflict/supersession labels and suffix truncation in ${engine}`);
  }
  const unrelatedEdge = await a.proposeMemoryRelation({ type: 'supersedes', scope: 'project', from: 'keyword', to: 'other' }, project);
  if (!unrelatedEdge.ok || !(await a.confirmMemoryRelation(unrelatedEdge.relation.id, project)).ok) throw Error('could not confirm unrelated supersession');
  const unrelated = await send('crimson', denseConfig);
  ok(unrelated.status.semantic?.semanticAddition?.status === 'added' && has(unrelated, 'semantic'),
    '[A9] an unrelated confirmed supersession allows the complete added row in the same character budget');
  await a.deleteMemoryRelation(unrelatedEdge.relation.id, project);
  const relation = await a.proposeMemoryRelation({ type: 'supersedes', scope: 'project', from: fillers[0], to: 'keyword' }, project);
  if (!relation.ok) throw Error('could not prepare a superseded baseline hit');
  await a.confirmMemoryRelation(relation.relation.id, project);
  const demoted = await send('amber crimson', denseConfig);
  ok(demoted.status.semantic?.status === 'budget' && !has(demoted, 'semantic'),
    '[A9] a confirmed supersession which can move a match after fills retains whole-list budget protection');
  await a.deleteMemoryRelation(relation.relation.id, project);
  for (const id of fillers) fs.rmSync(files[id]);
  useConfig(onConfig); await primeAll();

  // [A11] 短问句里没写出所问内容的关键词命中：离参照不足 0.08 才去掉；够近就留；量不到参照时什么都不动。
  const amberPrice = 'How much does the amber item cost?';
  keywordCosine = 0.74; await primeAll();
  const dropped = await send(amberPrice, onConfig);
  ok(dropped.status.semantic?.status === 'reranked' && !has(dropped, 'keyword') && !has(dropped, 'semantic'),
    `[A11] a keyword match without the requested price and close to the reference is dropped (${ids(dropped.entries)})`);
  await primeHeaders();
  const unmeasured = await send(amberPrice, onConfig);
  ok(unmeasured.status.semantic?.semanticAddition?.status === 'reference-unavailable' && ids(unmeasured.entries) === 'keyword',
    `[A11] without a reference the same keyword match stays (${ids(unmeasured.entries)}, ${JSON.stringify(unmeasured.status.semantic?.semanticAddition)})`);
  if (!await waitPrewarm()) throw Error('prewarm did not settle');
  keywordCosine = 0.79; await primeAll();
  const keptMatch = await send(amberPrice, onConfig);
  ok(ids(keptMatch.entries) === 'keyword', `[A11] a keyword match 0.09 above the reference stays (${ids(keptMatch.entries)})`);
  keywordCosine = 0.10;

  // [A12] 语言补偿：同样 0.835 分，与问句同语种的不够 0.15，另一种语言的加 0.02 后够。
  fs.rmSync(files.semantic);
  writeMemory('chart', 'violet chart'); await sleep(2700); await primeAll();
  const sameLanguage = await send('crimson', onConfig);
  fs.rmSync(files.chart);
  writeMemory('chart', '紫色图表'); await sleep(2700); await primeAll();
  const otherLanguage = await send('crimson', onConfig);
  ok(sameLanguage.status.semantic?.semanticAddition?.status === 'below-reference-margin' && !has(sameLanguage, 'chart')
    && otherLanguage.status.semantic?.semanticAddition?.status === 'added' && has(otherLanguage, 'chart'),
  `[A12] a header in the other language gets the language correction (${JSON.stringify(sameLanguage.status.semantic?.semanticAddition)} → ${JSON.stringify(otherLanguage.status.semantic?.semanticAddition)})`);
  fs.rmSync(files.chart);
  writeMemory('semantic', 'violet ledger'); await sleep(2700); await primeAll();

  // [A13] 新旧两个版本的记忆头几乎同分、都不在名单里：无论谁排第一，都只发新版本，旧版本不算竞争者。
  keywordCosine = 0.10;
  for (const [newer, older] of [['semantic', 'twin'], ['twin', 'semantic']]) {
    writeMemory('twin', 'violet twin'); await sleep(2700);
    const edge = await a.proposeMemoryRelation({ type: 'supersedes', scope: 'project', from: newer, to: older }, project);
    if (!edge.ok || !(await a.confirmMemoryRelation(edge.relation.id, project)).ok) throw Error('could not confirm the version pair');
    await primeAll();
    const versions = await send('crimson', onConfig);
    ok(versions.status.semantic?.semanticAddition?.status === 'added' && has(versions, newer) && !has(versions, older),
      `[A13] ${newer} supersedes ${older}: only the newer version is added (${ids(versions.entries)}, ${JSON.stringify(versions.status.semantic?.semanticAddition)})`);
    await a.deleteMemoryRelation(edge.relation.id, project);
    fs.rmSync(files.twin);
  }
  // [A13] 多次更新（A 取代 B、B 取代 C）：只发最新版本；经由已在名单里的关键词命中也一样。
  const confirmEdges = async pairs => {
    const made = [];
    for (const [from, to] of pairs) {
      const edge = await a.proposeMemoryRelation({ type: 'supersedes', scope: 'project', from, to }, project);
      if (!edge.ok || !(await a.confirmMemoryRelation(edge.relation.id, project)).ok) throw Error('could not confirm ' + from + ' over ' + to);
      made.push(edge.relation.id);
    }
    await primeAll();
    return async () => { for (const id of made) await a.deleteMemoryRelation(id, project); };
  };
  writeMemory('twin', 'violet twin'); writeMemory('triple', 'violet triple'); await sleep(2700);
  for (const chain of [['twin', 'semantic', 'triple'], ['twin', 'triple', 'semantic'], ['semantic', 'twin', 'triple']]) {
    const undo = await confirmEdges([[chain[0], chain[1]], [chain[1], chain[2]]]);
    const latest = await send('crimson', onConfig);
    ok(latest.status.semantic?.semanticAddition?.status === 'added' && has(latest, chain[0]) && !has(latest, chain[1]) && !has(latest, chain[2]),
      `[A13] ${chain.join(' > ')}: only the newest version is added (${ids(latest.entries)}, ${JSON.stringify(latest.status.semantic?.semanticAddition)})`);
    await undo();
  }
  let undoEdges = await confirmEdges([['keyword', 'triple'], ['triple', 'semantic'], ['triple', 'twin']]);
  const listedNewest = await send('amber crimson', onConfig);
  ok(ids(listedNewest.entries) === 'keyword', `[A13] older versions of a listed match are not added, however many updates lie between (${ids(listedNewest.entries)})`);
  await undoEdges();
  undoEdges = await confirmEdges([['semantic', 'twin'], ['twin', 'semantic'], ['semantic', 'triple']]);
  const cycle = await send('crimson', onConfig);
  ok(cycle.status.semantic?.semanticAddition?.status === 'no-clear-lead', `[A13] two memories that supersede each other are not ordered (${JSON.stringify(cycle.status.semantic?.semanticAddition)})`);
  await undoEdges();
  for (const id of ['twin', 'triple']) fs.rmSync(files[id]);
  // [A13] 名单里零命中的旧规则被新记忆取代：发新的，不让旧规则挡住它。
  writeMemory('rule', 'violet rule', 'convention'); await sleep(2700);
  undoEdges = await confirmEdges([['semantic', 'rule']]);
  const replaced = await send('crimson', onConfig);
  ok(has(replaced, 'semantic') && !has(replaced, 'rule'), `[A13] an outdated rule fill does not block its successor (${ids(replaced.entries)})`);
  await undoEdges(); fs.rmSync(files.rule);
  // [A13] 取代者是始终发送的核心记忆（中间隔着一次更新）：旧版本不再作为相关记忆补入。
  writeMemory('core', 'pine cabinet');
  fs.writeFileSync(files.core, fs.readFileSync(files.core, 'utf8').replace('type: reference', 'type: reference\ncore: true')); await sleep(2700);
  undoEdges = await confirmEdges([['core', 'other'], ['other', 'semantic']]);
  const coreNewer = await send('crimson', onConfig);
  ok(ids(coreNewer.coreEntries) === 'core' && !has(coreNewer, 'semantic') && coreNewer.status.semantic?.semanticAddition?.status === 'superseded',
    `[A13] a version outdated by a core memory is not added, also with an update in between (core=${ids(coreNewer.coreEntries)}, ${ids(coreNewer.entries)}, ${JSON.stringify(coreNewer.status.semantic?.semanticAddition)})`);
  await undoEdges(); fs.rmSync(files.core);
  // [A13] 旧版本低于准入线 0.70 时也不算竞争者。
  fs.rmSync(files.semantic); writeMemory('late', 'violet late'); writeMemory('early', 'violet early'); await sleep(2700);
  anchorCosine = 0.50; undoEdges = await confirmEdges([['late', 'early']]);
  const belowFloor = await send('crimson', onConfig);
  ok(ids(belowFloor.entries) === 'late', `[A13] an outdated version below the admission floor is no competition (${ids(belowFloor.entries)}, ${JSON.stringify(belowFloor.status.semantic?.semanticAddition)})`);
  await undoEdges(); anchorCosine = 0.70;
  for (const id of ['late', 'early']) fs.rmSync(files[id]);
  // [A13] 新版本还在、但没过准入（这里 0.65 < 0.70）：不拿已知过时的旧版本顶替，也不改补后面那一条；新版本删掉后旧版本恢复有效。
  writeMemory('late', 'violet slow'); writeMemory('early', 'violet twin'); await sleep(2700);
  anchorCosine = 0.50;
  const addsNothing = async label => {
    const result = await send('crimson', onConfig);
    ok(ids(result.entries) === '' && result.status.semantic?.semanticAddition?.status === 'superseded',
      `[A13] an outdated version is not added when its successor is not admitted, ${label} (${ids(result.entries)}, ${JSON.stringify(result.status.semantic?.semanticAddition)})`);
  };
  undoEdges = await confirmEdges([['late', 'early']]); await addsNothing('one update');
  // 新版本排在 128 条记忆头之外、这一轮根本没打分：同样算数。
  const crowd = Array.from({ length: 128 }, (_, n) => 'crowd' + n);
  for (const id of crowd) writeMemory(id, 'slate ' + id);
  // 只有旧版本带创建时间，所以排在最前；其余按名称排，新版本排在 crowd 之后。
  fs.writeFileSync(files.early, fs.readFileSync(files.early, 'utf8').replace('type: reference', 'type: reference\ncreatedAt: 2026-01-01')); pinMtime(files.early);
  await sleep(2700); await primeAll();
  const order = (await a.loadMemoryRegistry(project)).map(entry => entry.id);
  if (order.indexOf('early') !== 0 || order.indexOf('late') < 128) throw Error('fixture: wrong header order');
  await addsNothing('successor beyond the first 128 headers');
  for (const id of crowd) fs.rmSync(files[id]);
  await undoEdges();
  // 隔着一次更新；中间那个版本在本会话里被排除时也一样。
  writeMemory('middle', 'violet triple'); await sleep(2700);
  undoEdges = await confirmEdges([['late', 'middle'], ['middle', 'early']]); await addsNothing('two updates');
  session.memoryExclusions = [{ scope: 'project', id: 'middle' }]; await addsNothing('two updates, the middle one excluded in this session');
  session.memoryExclusions = []; await undoEdges();
  fs.rmSync(files.middle); undoEdges = await confirmEdges([['late', 'early']]); fs.rmSync(files.late); await sleep(2700); await primeAll();
  const restored = await send('crimson', onConfig);
  ok(ids(restored.entries) === 'early', `[A13] the old version counts again once its successor is deleted (${ids(restored.entries)}, ${JSON.stringify(restored.status.semantic?.semanticAddition)})`);
  await undoEdges(); anchorCosine = 0.70; fs.rmSync(files.early);
  // [A13] 取代者是一条关键词命中，它因没写出所问内容而被去掉：它仍是有效的新版本，所以也不补旧版本。
  fs.writeFileSync(files.semantic, '---\nname: violet ledger\ndescription: Paid $80.\ntype: reference\n---\nPaid $80.');
  await sleep(2700);
  const weakEdge = await a.proposeMemoryRelation({ type: 'supersedes', scope: 'project', from: 'keyword', to: 'semantic' }, project);
  if (!weakEdge.ok || !(await a.confirmMemoryRelation(weakEdge.relation.id, project)).ok) throw Error('could not confirm the keyword supersession');
  keywordCosine = 0.74; await primeAll();
  const droppedNewer = await send(amberPrice, onConfig);
  ok(ids(droppedNewer.entries) === '' && droppedNewer.status.semantic?.semanticAddition?.status === 'superseded',
    `[A13] a dropped keyword match is still the newer version, so the older one is not added (${ids(droppedNewer.entries)}, ${JSON.stringify(droppedNewer.status.semantic?.semanticAddition)})`);
  await a.deleteMemoryRelation(weakEdge.relation.id, project);

  // [A14] 去留判断也用语言补偿：同样高出参照 0.065，另一种语言的关键词命中保留。
  keywordCosine = 0.765;
  fs.writeFileSync(files.keyword, '---\nname: 琥珀清单 amber archive\ndescription: 琥珀清单 amber archive\ntype: reference\n---\namber'); await sleep(2700); await primeAll();
  const otherKept = await send(amberPrice, onConfig);
  writeMemory('keyword', 'amber archive'); await sleep(2700); await primeAll();
  const sameDropped = await send(amberPrice, onConfig);
  ok(has(otherKept, 'keyword') && !has(sameDropped, 'keyword'), `[A14] the keep margin uses the language correction (${ids(otherKept.entries)} / ${ids(sameDropped.entries)})`);
  keywordCosine = 0.10;
  writeMemory('semantic', 'violet ledger'); await sleep(2700); await primeAll();

  // [A8] 参照这一步开始时预算已用完：如实报 reference-timeout、不补，并照样踢预编码（参照向量随后被编好，下一句补入）。
  await primeHeaders(); prepareCalls = 0; slowSecondPrepareMs = 2100; // 第二次 prepare 即参照打分那一次；夹具预算 2000 ms
  const late = await send('crimson', onConfig);
  slowSecondPrepareMs = 0;
  const lateSettled = await waitPrewarm();
  const afterLate = await send('crimson', onConfig);
  ok(late.status.semantic?.semanticAddition?.status === 'reference-timeout' && !has(late, 'semantic') && lateSettled && afterLate.status.semantic?.semanticAddition?.status === 'added',
    `[A8] a reference step past the deadline reports reference-timeout, adds nothing, and still primes the anchors (${JSON.stringify(late.status.semantic?.semanticAddition)} → ${JSON.stringify(afterLate.status.semantic?.semanticAddition)})`);

  // [V0] 补入打开时，自动发送仍是整批回验：准入首尾两次对全部候选回验。
  let batchChecks = 0;
  mod.beforeWatch = (phase, watch) => { if (phase === 'finish' && Array.isArray(watch) && ids(watch) === 'keyword,other,semantic') batchChecks++; };
  await primeAll();
  const batched = await send('crimson', onConfig);
  ok(has(batched, 'semantic') && batchChecks === 2, `[V0] with additions on the automatic send verifies the whole candidate batch at both boundaries (batches=${batchChecks})`);
  delete mod.beforeWatch;

  const stale = (result, label) => ok(result.status.recovered === 'stale' && !has(result, 'semantic'), label + ` (${JSON.stringify({ recovered: result.status.recovered || null, entries: ids(result.entries) })})`);
  // [V1] 查询编码期间改写补入项。
  await primeAll(); let editedDuring = false;
  onQueryEncode = async () => { editedDuring = rewriteSameSize(files.semantic, 'violet', 'VIOLET'); };
  const during = await send('crimson', onConfig);
  ok(editedDuring, '[V1] fixture rewrote the memory while the query was encoding');
  stale(during, '[V1] a rewrite during query encoding is caught and the memory is not disclosed');
  rewriteSameSize(files.semantic, 'VIOLET', 'violet');

  // [V2] 首次读到补入项之后、选择之前改写。
  await primeAll(); let edited = false;
  mod.afterFileReads = list => { if (!edited && list.includes(files.semantic)) edited = rewriteSameSize(files.semantic, 'violet', 'VIOLET'); };
  stale(await send('crimson', onConfig), '[V2] same-size rewrite after the first verification is caught before disclosure');
  delete mod.afterFileReads; rewriteSameSize(files.semantic, 'VIOLET', 'violet');

  // [V3] 排名完成、披露复核之前改写。
  await primeAll(); let edited3 = false;
  mod.beforeDisclosure = entries => { if (!edited3 && entries.some(e => e.id === 'semantic')) edited3 = rewriteSameSize(files.semantic, 'violet', 'VIOLEt'); };
  stale(await send('crimson', onConfig), '[V3] rewrite between ranking and disclosure is caught by the disclosure check');
  delete mod.beforeDisclosure; rewriteSameSize(files.semantic, 'VIOLEt', 'violet');

  // [V4] 首次读到之后删除。
  await primeAll();
  ok(has(await send('crimson', onConfig), 'semantic'), '[V4] control: without the deletion the memory is added');
  let removed = false; const backup = fs.readFileSync(files.semantic), st = fs.statSync(files.semantic);
  mod.afterFileReads = list => { if (!removed && list.includes(files.semantic)) { fs.rmSync(files.semantic); removed = true; } };
  const gone = await send('crimson', onConfig);
  ok(removed && !has(gone, 'semantic'), '[V4] deleting the memory after verification prevents its disclosure');
  delete mod.afterFileReads; fs.writeFileSync(files.semantic, backup); fs.utimesSync(files.semantic, st.atime, st.mtime);

  // [V5] 披露前会话排除补入项。
  await sleep(2700); await primeAll();
  mod.beforeDisclosure = entries => { if (entries.some(e => e.id === 'semantic')) session.memoryExclusions = [{ scope: 'project', id: 'semantic' }]; };
  const excluded = await send('crimson', onConfig);
  ok(excluded.status.mode === 'stale' && !excluded.entries.length, '[V5] excluding the added memory before disclosure invalidates the session result');
  delete mod.beforeDisclosure; session.memoryExclusions = [];

  // [V6] 加密存储：补入项第一次读完后换钥匙，认证读错误原样上抛。
  const keyA = Buffer.alloc(32, 0x21), keyB = Buffer.alloc(32, 0x42), originalKeys = a.keyHooks.keys;
  let activeKey = keyA;
  try {
    a.keyHooks.keys = { snapshot: async () => ({ key: Buffer.from(activeKey), instanceId: 'auto-additions', release: async () => {} }) };
    useConfig({ ...onConfig, workDataEncryptionV1: true });
    await a.bodyStore(dir, 'semantic').write(fs.readFileSync(files.semantic, 'utf8'));
    await primeAll();
    mod.afterFileReads = list => { if (activeKey === keyA && list.includes(files.semantic)) activeKey = keyB; };
    let keyError = null;
    try { await send('crimson', { ...onConfig, workDataEncryptionV1: true }); } catch (e) { keyError = e.code || String(e); }
    ok(activeKey === keyB && /^work_data/.test(String(keyError)), `[V6] key rotation after the added memory was read propagates the authenticated read error (${keyError})`);
  } finally {
    delete mod.afterFileReads; a.keyHooks.keys = originalKeys; keyA.fill(0); keyB.fill(0); useConfig(onConfig);
  }
}

main().catch(error => t.fail(error.stack)).finally(() => {
  delete mod.beforeWatch; delete mod.afterFileReads; delete mod.beforeDisclosure; delete mod.snapshotCodec;
  process.env.RUYI_DISABLE_SEMANTIC = '1';
  t.done();
});
