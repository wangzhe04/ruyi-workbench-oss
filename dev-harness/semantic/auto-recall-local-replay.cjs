'use strict';
// 用本机真实的工作台记忆与最近的真实用户消息，回放发送预检，对比纯语义补入关闭/打开（152 文末，2026-12-01）。
// 用法：node auto-recall-local-replay.cjs <app/server.js> <源数据根，只读> <新报告.json> [--limit 150]
// 需要 RUYI_SEMANTIC_GEMMA2_ROOT 与 RUYI_SEMANTIC_GEMMA2_LOCK_SHA256；不调用任何 provider。
//
// 只读源数据根：会话头（sess_*.json）与 *.messages.ndjson 里 role=user 的字符串消息、memory/ 目录。不在源数据根写任何东西，
// 也不创建任何工作目录：会话的 cwd 在本机不存在时跳过该会话的消息。
// 预检在临时 HOME 的副本上运行（记忆用量等写入都落在副本）；配置副本只带语言与记忆/语义相关的键，不带任何密钥。
// 报告含用户消息与记忆原文，只应留在本机，不进仓库。
require('../lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), Module = require('node:module');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function readSource(root, limit) {
  const dir = path.join(root, 'sessions');
  const messages = [];
  let skippedMissingCwd = 0;
  for (const name of fs.readdirSync(dir)) {
    const match = /^(sess_[a-z0-9]+)\.messages\.ndjson$/.exec(name);
    if (!match) continue;
    let head;
    try { head = JSON.parse(fs.readFileSync(path.join(dir, match[1] + '.json'), 'utf8')); } catch { continue; }
    if (typeof head.cwd !== 'string' || !head.cwd) continue;
    let cwdExists = false;
    try { cwdExists = fs.statSync(head.cwd).isDirectory(); } catch { cwdExists = false; }
    for (const line of fs.readFileSync(path.join(dir, name), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.role !== 'user' || typeof m.content !== 'string') continue;
      const text = m.content.trim();
      if (text.length < 2 || text.length > 8192) continue;
      if (!cwdExists) { skippedMissingCwd++; continue; }
      messages.push({ sessionId: head.id, cwd: head.cwd, createdAt: m.createdAt || head.updatedAt || '', text,
        selection: { memories: head.memories, memoriesExplicit: head.memoriesExplicit, memoryExclusions: head.memoryExclusions } });
    }
  }
  messages.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const seen = new Set(), out = [];
  for (const m of messages) { if (seen.has(m.text)) continue; seen.add(m.text); out.push(m); if (out.length >= limit) break; }
  return { queries: out, skippedMissingCwd };
}

const quantile = (values, q) => { const s = values.slice().sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * q) - 1)] : null; };

async function main() {
  const args = process.argv.slice(2);
  const limitAt = args.indexOf('--limit'), limit = limitAt >= 0 ? Number(args[limitAt + 1]) : 150;
  const [serverArg, sourceRoot, output] = args.filter((x, i) => x !== '--limit' && args[i - 1] !== '--limit');
  assert.ok(serverArg && sourceRoot && output && Number.isInteger(limit) && limit > 0, 'usage: auto-recall-local-replay.cjs <server.js> <source root> <report.json> [--limit N]');
  assert.ok(!fs.existsSync(output), 'report path must be new');
  const source = path.resolve(sourceRoot), server = path.resolve(serverArg);
  const rel = path.relative(source, path.resolve(output));
  assert.ok(rel.startsWith('..') || path.isAbsolute(rel), 'the report must not be written inside the source root');
  const { queries, skippedMissingCwd } = readSource(source, limit);
  const sourceConfig = JSON.parse(fs.readFileSync(path.join(source, 'config.json'), 'utf8'));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-recall-local-'));
  let runtime = null;
  try {
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
  // 解引用符号链接：副本里不能留指回源数据根的链接（否则用量写入会穿回源）。
  fs.cpSync(path.join(source, 'memory'), path.join(home, 'memory'), { recursive: true, dereference: true });
  // 只带标量的语言/记忆/语义键，不带密钥；开关本身不沿用源配置，固定开启（两臂各自显式传入开或关）。
  const keep = Object.fromEntries(Object.entries(sourceConfig).filter(([key, value]) => /^(configSchema|locale)$|memory|semanticRetrieval/i.test(key)
    && !/key|token|secret|password/i.test(key) && key !== 'memoryAutoSemanticAdditionsV1' && (value === null || typeof value !== 'object')));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ ...keep, memoryAutoSemanticAdditionsV1: true, autoImportClaudeCodeMcp: false }));
  const mod = new Module(server, module);
  mod.filename = server; mod.paths = Module._nodeModulePaths(path.dirname(server));
  mod._compile(fs.readFileSync(server, 'utf8') + '\nmodule.exports.replayHost = {resolveMemoryPreflight, readConfig, SemanticRuntimeHooks, buildMemoryTurnSection, loadMemoryRegistry, pending:()=>memoryHeaderPrewarm.pending()};', server);
  const srv = mod.exports, api = srv.replayHost;
  runtime = api.SemanticRuntimeHooks;
    const config = await api.readConfig();
    assert.equal(config.memoryAutoSemanticAdditionsV1, true, 'the replayed default must be on');
    const off = { ...config, memoryAutoSemanticAdditionsV1: false }, on = config;
    const readyUntil = Date.now() + 90000;
    do { await runtime.prepare({ deadline: readyUntil, budgetMs: 2000 }); if (!runtime.descriptor().available) await sleep(200); }
    while (!runtime.descriptor().available && Date.now() < readyUntil);
    assert.equal(runtime.descriptor().available, true, JSON.stringify(runtime.descriptor()));
    // 每个源会话一个回放会话：沿用它的工作目录、记忆固定选择与排除。
    const sessions = new Map();
    for (const q of queries) {
      if (sessions.has(q.sessionId)) continue;
      const s = await srv.createSession({ title: 'replay', cwd: q.cwd });
      s.turnSeq = 1;
      if (q.selection.memoriesExplicit === true) { s.memoriesExplicit = true; s.memories = Array.isArray(q.selection.memories) ? q.selection.memories : []; }
      if (Array.isArray(q.selection.memoryExclusions)) s.memoryExclusions = q.selection.memoryExclusions;
      sessions.set(q.sessionId, s);
    }
    const preflight = (q, cfg) => api.resolveMemoryPreflight(sessions.get(q.sessionId), q.cwd, q.text, null, cfg);
    // 冷启动：每个工作目录先发一次，触发记忆头与参照的后台预编码，等它跑完。
    for (const cwd of new Set(queries.map(q => q.cwd))) await preflight(queries.find(q => q.cwd === cwd), on);
    const waitStart = Date.now();
    while (api.pending() && Date.now() - waitStart < 300000) await sleep(100);
    assert.ok(!api.pending(), 'prewarm did not settle');
    const prewarmMs = Date.now() - waitStart;
    const describe = entry => ({ id: entry.id, scope: entry.scope, type: entry.type, name: entry.name, description: String(entry.description || '').slice(0, 200) });
    const rows = [];
    for (const [qi, q] of queries.entries()) {
      const first = performance.now(); const warm = await preflight(q, off); const firstMs = performance.now() - first;
      const row = { index: qi, cwd: q.cwd, text: q.text.slice(0, 400), textLength: q.text.length, firstCall: { ms: firstMs, status: warm.status.semantic?.status }, arms: {} };
      for (const [name, cfg] of qi % 2 ? [['on', on], ['off', off]] : [['off', off], ['on', on]]) {
        const start = performance.now();
        const result = await preflight(q, cfg);
        const ms = performance.now() - start;
        const rendered = api.buildMemoryTurnSection(result.entries, 'openai', cfg, null, result.status);
        row.arms[name] = { ms, status: result.status.semantic?.status || null, fallback: result.status.semantic?.fallback?.reason || null,
          addition: result.status.semantic?.semanticAddition?.status || null, mode: result.status.mode,
          entries: result.entries.map(describe), rendered: result.entries.filter(e => rendered.includes('[' + e.id + '](')).map(e => e.scope + ':' + e.id),
          core: result.coreEntries.length };
      }
      const offShown = new Set(row.arms.off.rendered);
      row.added = row.arms.on.entries.filter(e => row.arms.on.rendered.includes(e.scope + ':' + e.id) && !offShown.has(e.scope + ':' + e.id));
      row.removed = row.arms.off.entries.filter(e => offShown.has(e.scope + ':' + e.id) && !row.arms.on.rendered.includes(e.scope + ':' + e.id));
      rows.push(row);
    }
    const count = (f) => rows.filter(f).length;
    const statuses = {}; for (const r of rows) statuses[r.arms.on.addition] = (statuses[r.arms.on.addition] || 0) + 1;
    const delta = rows.map(r => r.arms.on.ms - r.arms.off.ms);
    const registry = await api.loadMemoryRegistry('');
    const summary = {
      queries: rows.length, skippedMissingCwd, distinctCwds: new Set(rows.map(r => r.cwd)).size, sessions: sessions.size,
      memoriesGlobal: registry.length, prewarmMs, turnsWithAddition: count(r => r.added.length > 0), additionStatus: statuses,
      displacedBaselineLines: count(r => r.removed.length > 0),
      latencyMs: { offMedian: quantile(rows.map(r => r.arms.off.ms), .5), offP95: quantile(rows.map(r => r.arms.off.ms), .95),
        onMedian: quantile(rows.map(r => r.arms.on.ms), .5), onP95: quantile(rows.map(r => r.arms.on.ms), .95),
        deltaMedian: quantile(delta, .5), deltaP95: quantile(delta, .95), firstCallMedian: quantile(rows.map(r => r.firstCall.ms), .5) },
      notReranked: { off: count(r => r.arms.off.status !== 'reranked'), on: count(r => r.arms.on.status !== 'reranked') },
    };
    fs.writeFileSync(output, JSON.stringify({ kind: '152-auto-recall-local-replay', createdAt: new Date().toISOString(), model: runtime.descriptor().modelFingerprint, summary, rows }, null, 1) + '\n', { flag: 'wx' });
    console.log(JSON.stringify(summary));
  } finally {
    // 副本含私人记忆：无论前面哪一步失败都要删掉；worker 关闭失败不能挡住删除，Windows 句柄未释放时重试。
    try { await runtime?.shutdown(); } catch (error) { console.error('shutdown failed:', error?.message || error); }
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
main().then(() => process.exit(process.exitCode || 0), error => { console.error(error); process.exit(1); });
