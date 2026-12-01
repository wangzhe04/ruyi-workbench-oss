'use strict';
// Real-Gemma check of the length-based send budget (152 doc end, 2026-12-01, maintainer decision "long messages get a
// send budget by length"). In an isolated home with 128 synthetic memory headers, one session sends messages of
// 300 / 876 / 1,100 / 1,400 mixed Chinese/English characters, and short messages, each several times with a distinct
// tail (so no query vector comes from cache), and records the semantic status, the time to resolve the preflight and
// the budget the send got. Before the decision every message had 400 ms, and the long ones never reached a rerank.
// Synthetic data only; no provider calls.
// Usage (from PowerShell; Git Bash changes environment-variable casing):
//   node gemma-send-length-budget.cjs <app/server.js> <report.json> [--repeats 5] [--lengths 300,876,1100,1400] [--source <older server.js text>]
// Needs RUYI_SEMANTIC_GEMMA2_ROOT and RUYI_SEMANTIC_GEMMA2_LOCK_SHA256 (see ruyi-workbench/tools/refreeze-gemma2-profile.cjs).
// --source compiles another server.js text under the given path, e.g. `git show HEAD~1:ruyi-workbench/app/server.js`.
require('../lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const Module = require('node:module'), assert = require('node:assert/strict');
const reference = require('../../docs/optimization-plan/evidence/semantic-retrieval-20261116/memory-send-128-full-local-20261127.json');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function option(args, name, fallback) { const at = args.indexOf('--' + name); return at >= 0 ? args[at + 1] : fallback; }
const median = values => { const s = values.slice().sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

async function main() {
  const args = process.argv.slice(2), positional = args.filter((x, i) => !x.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
  const server = path.resolve(positional[0] || ''), output = positional[1];
  assert.ok(positional[0] && output, 'usage: gemma-send-length-budget.cjs <server.js> <report.json> [--repeats N] [--lengths a,b,c] [--source file]');
  const repeats = Number(option(args, 'repeats', 5)), lengths = String(option(args, 'lengths', '300,876,1100,1400')).split(',').map(Number);
  const code = fs.readFileSync(path.resolve(option(args, 'source', server)), 'utf8');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gemma-length-'));
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
  const config = { configSchema: 9, semanticRetrievalV1: true, runtimeMemoryVectorRecallV1: true, autoImportClaudeCodeMcp: false };
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config));
  const mod = new Module(server, module);
  mod.filename = server; mod.paths = Module._nodeModulePaths(path.dirname(server));
  mod._compile(code + '\nmodule.exports.lengthBench = {resolveMemoryPreflight, SemanticRuntimeHooks, MemorySemanticHooks, memoryProjectDir, pending:()=>memoryHeaderPrewarm.pending()};', server);
  const srv = mod.exports, api = srv.lengthBench, runtime = api.SemanticRuntimeHooks;
  try {
    const cwd = path.join(home, 'project'); fs.mkdirSync(cwd);
    const dir = api.memoryProjectDir(cwd); fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 128; i++) {
      const id = 'memory-' + String(i).padStart(3, '0'), name = reference.topics[i] || ('topic ' + i);
      fs.writeFileSync(path.join(dir, id + '.md'), ['---', 'name: ' + name, 'description: ' + name, 'type: reference', '---', name].join('\n'));
    }
    const session = await srv.createSession({ title: 'length', cwd }); session.turnSeq = 1;
    const readyUntil = Date.now() + 90000;
    do { await runtime.prepare({ deadline: readyUntil, budgetMs: 2000 }); if (!runtime.descriptor().available) await sleep(200); }
    while (!runtime.descriptor().available && Date.now() < readyUntil);
    assert.equal(runtime.descriptor().available, true, JSON.stringify(runtime.descriptor()));
    const budgetOf = query => typeof api.MemorySemanticHooks.sendBudgetMs === 'function' ? api.MemorySemanticHooks.sendBudgetMs(query) : 400;
    const send = async (query, kind) => {
      const budgetMs = budgetOf(query), at = Date.now(), result = await api.resolveMemoryPreflight(session, cwd, query, null, config);
      return { kind, chars: query.length, budgetMs, ms: Date.now() - at, status: result.status.semantic?.status || null };
    };
    await send(reference.queries[0], 'warm');
    const waitStart = Date.now();
    while (api.pending() && Date.now() - waitStart < 150000) await sleep(100);
    assert.ok(!api.pending(), 'prewarm did not settle');
    const para = 'Please check ruyi-workbench/app/src/06hb-semantic-runtime.js again: the send preflight times out on long messages, 然后后面的短消息也拿不到语义重排. Find who returns overloaded and where the 30 s cooldown comes from; run the fast gate afterwards. ';
    const text = (chars, n) => { const tail = ' #' + n + '-' + chars; let s = ''; while (s.length < chars - tail.length) s += para; return s.slice(0, chars - tail.length) + tail; };
    const rows = [];
    // Interleave short and long sends, as a real conversation would, so a short send right after a long one is measured.
    for (let n = 0; n < repeats; n++) {
      for (const chars of lengths) {
        rows.push(await send(text(chars, n), 'long'));
        await sleep(300);
        rows.push(await send(reference.queries[1 + (n * lengths.length + rows.length) % 7] + ' (' + n + '-' + chars + ')', 'short'));
        await sleep(300);
      }
    }
    const group = (filter) => {
      const picked = rows.filter(filter);
      return { sends: picked.length, statuses: picked.reduce((o, r) => (o[r.status] = (o[r.status] || 0) + 1, o), {}),
        medianMs: median(picked.map(r => r.ms)), maxMs: Math.max(...picked.map(r => r.ms)), budgetMs: [...new Set(picked.map(r => r.budgetMs))] };
    };
    const summary = { repeats, lengths: Object.fromEntries(lengths.map(chars => [chars, group(r => r.kind === 'long' && r.chars === chars)])),
      short: group(r => r.kind === 'short'), backend: runtime.stats().backend && { softTimeouts: runtime.stats().backend.softTimeouts, kills: runtime.stats().backend.kills, starts: runtime.stats().backend.starts } };
    const report = { serverSha256: crypto.createHash('sha256').update(code).digest('hex'), cpu: os.cpus()[0]?.model, logicalCpus: os.availableParallelism(),
      model: runtime.descriptor().modelFingerprint, summary, rows };
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(summary, null, 1));
  } finally { await runtime.shutdown(); fs.rmSync(home, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
