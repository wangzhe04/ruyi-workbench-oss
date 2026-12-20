'use strict';
// 152 文末「自动发送时的纯语义记忆召回」开发评测量具（2026-12-01）。
// 用法：node auto-recall-eval.cjs <app/server.js> <新报告.json> <库大小> [--arm-set product] [--corpus <module>]
// 当前构建用 --arm-set product；round2 与 margins 两组按更早的构建打补丁，对现在的产物会在第一个锚点报错。
// 需要 RUYI_SEMANTIC_GEMMA2_ROOT 与 RUYI_SEMANTIC_GEMMA2_LOCK_SHA256 指向已校验的 profile；不调用任何 provider。
//
// 只在内存里编译的副本上打补丁，磁盘上的产物不变：
//   1. AUTOMATIC_SEMANTIC_ADDITIONS 改由当前评测臂决定（基线臂为 false，与产品默认一致）；
//   2. mergeAutomatic 的「补哪些纯语义条目」交给评测臂的 select()，基线臂返回空、B 臂调用产品原规则；
//   3. 在 mergeAutomatic 之前记录本次全部记忆头的最高窗口分与准入结果，供提名和诊断用。
// 每个查询对每个评测臂都完整跑一次真实的发送预检（回验、披露前复核、预算检查照旧），
// 再用产品的 buildMemoryTurnSection 渲染本轮记忆段，检查实际要发给模型的文本里出现了哪些记忆。
require('../lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const crypto = require('node:crypto'), Module = require('node:module'), assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
// --corpus <module>：用指定的开发语料模块（例如 dev-harness/bench/bilingual/consumed-corpora.cjs）。
const corpusAt = process.argv.indexOf('--corpus');
const corpusFile = corpusAt > 0 ? path.resolve(process.argv[corpusAt + 1]) : process.argv.includes('--unseen') ? '../bench/bilingual/preview2-unseen.cjs'
  : process.argv.includes('--preview2') ? '../bench/bilingual/preview2-pairs.cjs'
  : process.argv.includes('--bilingual') ? '../bench/bilingual/bilingual-check.cjs' : './auto-recall-dev-corpus.cjs';
const corpus = require(corpusFile);
const { anchors } = require('./admission-dev-corpus.cjs');
const evidence = require('./admission-source-evidence.cjs');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const cosine = (a, b) => { let s = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return s / Math.sqrt(na * nb); };
const ANCHORS_SHA256 = '06580af42abb07a8954097f773cc0238a63a8a688afeddeec4a79cfdcd620908'; // 与 152 独立准入协议同一组参照
const RELATION_LOCAL = 4; // admission-source-evidence 的 'relation-local'
const REFERENCE_MARGIN = 0.070, FLOOR = 0.70, NOMINATIONS = 3;

function patch(source, armSet) {
  // product：2026-12-01 起产品自带补入开关（memoryAutoSemanticAdditionsV1），不打选择补丁，只按配置比较基线与产品实现。
  if (armSet === 'product') { assert.ok(!source.includes('AUTOMATIC_SEMANTIC_ADDITIONS'), 'product arm set needs the server with the built-in switch'); return source; }
  let code = source;
  const once = (from, to) => { assert.equal(code.split(from).length, 2, 'anchor not unique: ' + from.slice(0, 60)); code = code.replace(from, to); };
  once("const HEADER_SCOPE = 'memory-headers', AUTOMATIC_SEMANTIC_ADDITIONS = false;", "const HEADER_SCOPE = 'memory-headers';");
  once(`      const additions = !AUTOMATIC_SEMANTIC_ADDITIONS ? [] : Array.from(admitted.values())
        .filter(row => row.semanticScore >= best - 0.035 && !keys.has(host.key(row.entry)))
        .map(row => row.entry);`,
  `      const productRule = () => Array.from(admitted.values())
        .filter(row => row.semanticScore >= best - 0.035 && !keys.has(host.key(row.entry)))
        .map(row => row.entry);
      const additions = !AUTOMATIC_SEMANTIC_ADDITIONS ? [] : module.evalArm.select({ productRule, matches, keys, fills: baseline.fillKeys, limit, key: host.key });
      module.evalAdded(additions.map(host.key));`);
  once('            const merged = mergeAutomatic(automaticBaseline, bestByKey,',
    '            module.evalObserve({ scores: selected.map(entry => ({ entry, key: host.key(entry), score: scores.get(fields.get(host.key(entry))) ?? null })), admitted: [...bestByKey.values()].map(row => ({ key: host.key(row.entry), score: row.semanticScore })), policy: decision.policyId, windows: input.docs.map((_, n) => { const entry = entriesByField.get(request.fieldAt(n)); return entry ? { key: host.key(entry), start: input.identities[n][4], end: input.identities[n][5], score: scored.scores[n] } : null; }).filter(Boolean) });\n'
    + '            const merged = mergeAutomatic(automaticBaseline, bestByKey,');
  // 回验方式单独可控：只用来归因「打开补入后多出的延迟」是不是来自逐字段回验。产品里两者绑在同一个开关上。
  once("...(automaticBaseline && !AUTOMATIC_SEMANTIC_ADDITIONS && typeof context.check === 'function' ? {",
    "...(automaticBaseline && (module.evalArm.batchVerify ?? !AUTOMATIC_SEMANTIC_ADDITIONS) && typeof context.check === 'function' ? {");
  const uses = code.split(/\bAUTOMATIC_SEMANTIC_ADDITIONS\b/).length - 1;
  assert.equal(uses, 7, 'flag uses changed in 06hc; review the patch before trusting arm results');
  code = code.replace(/\bAUTOMATIC_SEMANTIC_ADDITIONS\b/g, 'module.evalArm.flag');
  return code;
}

async function main() {
  // --arm-set margins：第三轮（2026-12-01）只比较整批回验下的参照差值档位；不带此参数时与第二轮的 11 个臂完全相同。
  const armSet = process.argv.includes('--arm-set') ? process.argv[process.argv.indexOf('--arm-set') + 1] : 'round2';
  const [serverArg, output, sizeArg] = process.argv.slice(2).filter((x, i, all) => !['--arm-set', '--corpus'].includes(x) && !['--arm-set', '--corpus'].includes(all[i - 1]));
  assert.ok(serverArg && output && sizeArg && ['round2', 'margins', 'product'].includes(armSet), 'usage: auto-recall-eval.cjs <server.js> <report.json> <size> [--arm-set margins|product] [--corpus <module>]');
  assert.ok(!fs.existsSync(output), 'report path must be new');
  const size = Number(sizeArg), server = path.resolve(serverArg), source = fs.readFileSync(server, 'utf8');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-recall-eval-'));
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
  const config = { configSchema: 9, semanticRetrievalV1: true, runtimeMemoryVectorRecallV1: true, autoImportClaudeCodeMcp: false };
  // product 模式把开关写进配置文件：后台预编码按文件配置决定是否顺带编参照向量；基线臂仍按调用参数关掉补入。
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(armSet === 'product' ? { ...config, memoryAutoSemanticAdditionsV1: true } : config));
  const mod = new Module(server, module);
  mod.filename = server; mod.paths = Module._nodeModulePaths(path.dirname(server));
  let observation = null;
  let added = null;
  mod.evalObserve = value => { observation = value; };
  mod.evalAdded = keys => { added = keys; };
  mod.evalArm = { flag: false, select: () => [] };
  mod._compile(patch(source, armSet) + '\nmodule.exports.evalHost = {resolveMemoryPreflight, SemanticRuntimeHooks, memoryProjectDir, memoryGlobalDir, buildMemoryTurnSection, memoryExplicitRetrievalText, rankMemoriesForRecallDetailed, loadMemoryRegistry, pending:()=>memoryHeaderPrewarm.pending()};', server);
  const srv = mod.exports, api = srv.evalHost, runtime = api.SemanticRuntimeHooks;
  try {
    const cwd = path.join(home, 'project'); fs.mkdirSync(cwd);
    const library = corpus.library(size);
    assert.ok(library.length <= 128, 'automatic recall reads at most 128 headers; choose one question set');
    const dirs = { project: api.memoryProjectDir(cwd), global: api.memoryGlobalDir() };
    for (const dir of Object.values(dirs)) fs.mkdirSync(dir, { recursive: true });
    library.forEach((m, i) => {
      const createdAt = new Date(Date.UTC(2026, 9, 1) + i * 60000).toISOString();
      fs.writeFileSync(path.join(dirs[m.scope], m.id + '.md'),
        ['---', 'name: ' + m.name, 'description: ' + m.description, 'type: ' + m.type, 'createdAt: ' + createdAt, '---', m.description].join('\n'));
    });
    const session = await srv.createSession({ title: 'auto recall eval', cwd }); session.turnSeq = 1;
    const readyUntil = Date.now() + 90000;
    do {
      await runtime.prepare({ deadline: readyUntil, budgetMs: 2000 });
      if (!runtime.descriptor().available) await sleep(200);
    } while (!runtime.descriptor().available && Date.now() < readyUntil);
    assert.equal(runtime.descriptor().available, true, JSON.stringify(runtime.descriptor()));
    const encode = async (texts, role) => {
      const out = [];
      for (let i = 0; i < texts.length; i += 16) {
        // 量具自己的编码（参照与判别用）不在产品路径上；worker 正忙于后台预编码时稍后重试，不计入任何臂的耗时。
        let result;
        for (let attempt = 0; attempt < 50; attempt++) {
          result = await runtime.encode(texts.slice(i, i + 16), { role, budgetMs: 8000 });
          if (result?.ok || !['overloaded', 'timeout', 'loading'].includes(result?.reason)) break;
          await sleep(200);
        }
        assert.equal(result?.ok, true, 'encode ' + role + ': ' + JSON.stringify(result));
        out.push(...result.vectors);
      }
      return out;
    };
    assert.equal(anchors.length, 32); assert.equal(sha(JSON.stringify(anchors)), ANCHORS_SHA256);
    const anchorVectors = await encode(anchors, 'document');
    const preflight = (query, cfg = config) => api.resolveMemoryPreflight(session, cwd, query, null, cfg);
    // 冷启动：第一发触发记忆头后台预编码，等它跑完，再确认基线能完成重排。
    mod.evalArm = { flag: false, select: () => [] };
    const cold = await preflight(corpus.queries[0].text);
    const waitStart = Date.now();
    while (api.pending() && Date.now() - waitStart < 180000) await sleep(100);
    assert.ok(!api.pending(), 'header prewarm did not settle');
    const prewarmMs = Date.now() - waitStart;
    let probe;
    for (let i = 0; i < 20; i++) { probe = await preflight(corpus.queries[1].text); if (probe.status.semantic?.status === 'reranked') break; await sleep(500); }
    assert.equal(probe.status.semantic?.status, 'reranked', 'baseline does not rerank after prewarm: ' + JSON.stringify(probe.status.semantic));

    const headerText = new Map();
    const textOf = entry => { const key = entry.scope + ':' + entry.id; if (!headerText.has(key)) headerText.set(key, api.memoryExplicitRetrievalText(entry) || [entry.id, entry.name, entry.description, entry.type].join(' ')); return headerText.get(key); };
    // 判别在窗口上做：同一个窗口要同时满足 ≥0.70、（可选）参照差值和（可选）原文证据，与 admission-source-evidence 的回放口径一致。
    // 产品窗口与量具窗口都是 96 字、步长 80，按起点对齐；对不上就报错，不静默放行。
    const sourceWindows = new Map();
    const clausesAt = (entry, start) => {
      const key = entry.scope + ':' + entry.id;
      if (!sourceWindows.has(key)) {
        const text = textOf(entry), list = evidence.windows({ id: entry.id, text });
        sourceWindows.set(key, new Map(list.map((w, i) => [i * 80, w.clauses])));
      }
      const clauses = sourceWindows.get(key).get(start);
      assert.ok(clauses, 'window start ' + start + ' not aligned for ' + key);
      return clauses;
    };
    let current = null; // { query, reference, need }
    const windowJudge = (useRef, useSrc, margin = REFERENCE_MARGIN) => row => observation.windows.some(w => w.key === row.key && Number.isFinite(w.score) && w.score >= FLOOR
      && (!useRef || w.score - current.reference >= margin)
      && (!useSrc || clausesAt(row.entry, w.start).some(clause => evidence.supported(current.need, clause, RELATION_LOCAL))));
    const judges = { none: () => true, ref: windowJudge(true, false), src: windowJudge(false, true), 'ref+src': windowJudge(true, true) };
    // 产品现有的自动补入规则（memory-distinct-k3：≥0.70、至多 3 个不同字段、与最高分相差不超过 0.035、不在基线命中名单里）。
    // top1：只取其中通过核验的最高一条，对应 152 文末「每轮最多补一条」。
    const product = judge => ctx => ctx.productRule().filter(entry => {
      const row = observation.scores.find(r => r.key === ctx.key(entry));
      return row && judge({ ...row, entry });
    });
    // 去重按 152 文末：已在本轮名单里的（命中与规则补位）都不再提名。B-product 保持产品原样，不做这一步。
    const top1 = judge => ctx => {
      const rows = product(judge)(ctx).filter(entry => !ctx.fills.has(ctx.key(entry))).map(entry => observation.scores.find(r => r.key === ctx.key(entry)));
      rows.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
      return rows.slice(0, 1).map(r => r.entry);
    };
    // n3：Gemma 按分数提名至多 3 条（≥0.70、不在基线命中名单里），逐条核验，补第一条通过的。
    const n3 = judge => ctx => {
      const nominees = observation.scores.filter(r => Number.isFinite(r.score) && r.score >= FLOOR && !ctx.keys.has(r.key) && !ctx.fills.has(r.key))
        .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key)).slice(0, NOMINATIONS);
      const pass = nominees.find(judge);
      return pass ? [pass.entry] : [];
    };
    const emptyOnly = select => ctx => ctx.matches.length >= ctx.limit ? [] : select(ctx);
    const arms = {
      'A-baseline': { flag: false, select: () => [] },
      'B-product': { flag: true, select: product(judges.none) },
      'B-top1': { flag: true, select: top1(judges.none) },
      'B-top1-batch-verify': { flag: true, batchVerify: true, select: top1(judges.none) },
      'B-top1-empty-slot': { flag: true, select: emptyOnly(top1(judges.none)) },
      'C-top1-ref': { flag: true, select: top1(judges.ref) },
      'C-top1-src': { flag: true, select: top1(judges.src) },
      'C-top1-ref+src': { flag: true, select: top1(judges['ref+src']) },
      'C-n3-ref': { flag: true, select: n3(judges.ref) },
      'C-n3-src': { flag: true, select: n3(judges.src) },
      'C-n3-ref+src': { flag: true, select: n3(judges['ref+src']) },
    };
    const marginArms = {
      'A-baseline': arms['A-baseline'],
      'B-top1-batch-verify': arms['B-top1-batch-verify'],
      ...Object.fromEntries([0.07, 0.08, 0.09, 0.10, 0.11, 0.12].map(m => ['D-batch-ref' + m.toFixed(2), { flag: true, batchVerify: true, select: top1(windowJudge(true, false, m)) }])),
    };
    if (armSet === 'margins') { for (const key of Object.keys(arms)) delete arms[key]; Object.assign(arms, marginArms); }
    if (armSet === 'product') {
      for (const key of Object.keys(arms)) delete arms[key];
      Object.assign(arms, { 'A-baseline': { config }, 'P-product': { config: { ...config, memoryAutoSemanticAdditionsV1: true } } });
    }
    const armNames = Object.keys(arms);
    const rows = [];
    for (const [qi, q] of corpus.queries.entries()) {
      const [qv] = await encode([q.text], 'query');
      current = { query: q.text, need: evidence.requirements(q.text), reference: anchorVectors.reduce((s, a) => s + cosine(qv, a), 0) / anchorVectors.length };
      // 基线（关键词＋轻量向量融合）的规则补位：零命中的 preference/convention。它们出现在记忆段里不代表被判为相关。
      const fused = api.rankMemoriesForRecallDetailed(await api.loadMemoryRegistry(cwd), q.text, 8, config);
      const baselineFills = fused.entries.filter(e => fused.fillKeys.has(e.scope + ':' + e.id)).map(e => e.id);
      const row = { id: q.id, dir: q.dir, group: q.group, text: q.text, relevant: q.relevant, ambiguous: q.ambiguous, reference: current.reference, baselineFills, arms: {} };
      // 查询向量按会话 scope 缓存。先跑一次不计时的基线，让各臂都从「查询已编码」开始；这一次的耗时另记为首发耗时。
      mod.evalArm = arms['A-baseline']; observation = null;
      const firstStart = performance.now(), first = await preflight(q.text);
      row.firstCall = { elapsedMs: performance.now() - firstStart, status: first.status.semantic?.status };
      // 轮换各臂的先后，避免固定顺序带来的冷热偏差。
      const order = armNames.map((_, i) => armNames[(i + qi) % armNames.length]);
      for (const name of order) {
        mod.evalArm = arms[name];
        observation = null; added = null;
        const start = performance.now();
        const result = await preflight(q.text, arms[name].config || config);
        const elapsedMs = performance.now() - start;
        const rendered = api.buildMemoryTurnSection(result.entries, 'openai', arms[name].config || config, null, result.status);
        const shown = library.map(m => m.id).filter(id => rendered.includes('[' + id + ']('));
        const semantic = result.status.semantic || {};
        row.arms[name] = {
          elapsedMs, status: semantic.status, fallback: semantic.fallback?.reason || null, semanticOnlyMatches: semantic.semanticOnlyMatches || 0, addition: semantic.semanticAddition?.status || null,
          entries: result.entries.map(e => e.id), shown, matchCount: result.status.matchCount, ruleFillCount: result.status.ruleFillCount,
          added: semantic.status === 'reranked' ? (added || []) : [],
        };
        if (name === 'A-baseline' && semantic.status === 'reranked') row.fillCountMatches = result.status.ruleFillCount === baselineFills.filter(id => row.arms[name].entries.includes(id)).length;
        if (name === 'A-baseline' && observation) {
          row.top = observation.scores.filter(r => Number.isFinite(r.score)).sort((a, b) => b.score - a.score).slice(0, 5).map(r => ({ id: r.entry.id, score: +r.score.toFixed(4) }));
          row.admitted = observation.admitted.map(r => ({ id: r.key.split(':').slice(1).join(':'), score: +r.score.toFixed(4) }));
          row.policy = observation.policy;
        }
      }
      rows.push(row);
    }
    const report = {
      kind: '152-auto-semantic-recall-dev', createdAt: new Date().toISOString(), size: library.length,
      ...(corpus.split ? {split:corpus.split} : {}),
      serverSha256: sha(source), corpusSha256: corpusAt > 0 ? sha(JSON.stringify([library, corpus.queries])) : sha(fs.readFileSync(require.resolve(corpusFile))),
      harnessSha256: sha(fs.readFileSync(__filename)), model: runtime.descriptor().modelFingerprint,
      node: process.version, availableParallelism: os.availableParallelism(),
      armSet, parameters: { floor: FLOOR, referenceMargin: REFERENCE_MARGIN, nominations: NOMINATIONS, sourceRule: 'relation-local', limit: 8 },
      cold: { status: cold.status.semantic?.status }, prewarmMs, arms: armNames, rows,
    };
    fs.writeFileSync(output, JSON.stringify(report, null, 1) + '\n', { flag: 'wx' });
    console.log('wrote ' + output + ' (' + rows.length + ' queries x ' + armNames.length + ' arms, size ' + size + ')');
  } finally {
    await runtime.shutdown();
    fs.rmSync(home, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
