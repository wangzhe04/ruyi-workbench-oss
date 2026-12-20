'use strict';
// Real-Gemma replay of the soft-timeout breaker (152 doc, 2026-12-01). In an isolated home with 128 synthetic memory
// headers, one session sends a long message whose query encode exceeds the 400 ms send budget N times in a row, then a
// short message every 0.5 s for 40 s. Before the half-open breaker, three such timeouts held every short send on the
// keyword baseline ('overloaded') for 30 s. Synthetic data only; no provider calls.
// Usage (from PowerShell; Git Bash changes environment-variable casing):
//   node gemma-soft-timeout-breaker.cjs <app/server.js> <report.json> [--repeats 3] [--long-chars 1300] [--source <older server.js text>]
// Needs RUYI_SEMANTIC_GEMMA2_ROOT and RUYI_SEMANTIC_GEMMA2_LOCK_SHA256 (see ruyi-workbench/tools/refreeze-gemma2-profile.cjs).
// --source compiles another server.js text under the given path, e.g. `git show HEAD~1:ruyi-workbench/app/server.js`.
// --long-chars is machine dependent: pick a length whose single query encode takes ~420 ms but stays under 512 tokens.
require('../lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const Module = require('node:module'), assert = require('node:assert/strict');
const reference = require('../../docs/optimization-plan/evidence/semantic-retrieval-20261116/memory-send-128-full-local-20261127.json');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function option(args, name, fallback) { const at = args.indexOf('--' + name); return at >= 0 ? args[at + 1] : fallback; }

async function main() {
  const args = process.argv.slice(2), positional = args.filter((x, i) => !x.startsWith('--') && !(args[i - 1] || '').startsWith('--'));
  const server = path.resolve(positional[0] || ''), output = positional[1];
  assert.ok(positional[0] && output, 'usage: gemma-soft-timeout-breaker.cjs <server.js> <report.json> [--repeats N] [--long-chars N] [--source file]');
  const repeats = Number(option(args, 'repeats', 3)), longChars = Number(option(args, 'long-chars', 1300));
  const code = fs.readFileSync(path.resolve(option(args, 'source', server)), 'utf8');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gemma-breaker-'));
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
  const config = { configSchema: 9, semanticRetrievalV1: true, runtimeMemoryVectorRecallV1: true, autoImportClaudeCodeMcp: false };
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config));
  const mod = new Module(server, module);
  mod.filename = server; mod.paths = Module._nodeModulePaths(path.dirname(server));
  mod._compile(code + '\nmodule.exports.breakerBench = {resolveMemoryPreflight, SemanticRuntimeHooks, memoryProjectDir, pending:()=>memoryHeaderPrewarm.pending()};', server);
  const srv = mod.exports, api = srv.breakerBench, runtime = api.SemanticRuntimeHooks;
  try {
    const cwd = path.join(home, 'project'); fs.mkdirSync(cwd);
    const dir = api.memoryProjectDir(cwd); fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 128; i++) {
      const id = 'memory-' + String(i).padStart(3, '0'), name = reference.topics[i] || ('topic ' + i);
      fs.writeFileSync(path.join(dir, id + '.md'), ['---', 'name: ' + name, 'description: ' + name, 'type: reference', '---', name].join('\n'));
    }
    const session = await srv.createSession({ title: 'breaker', cwd }); session.turnSeq = 1;
    const readyUntil = Date.now() + 90000;
    do { await runtime.prepare({ deadline: readyUntil, budgetMs: 2000 }); if (!runtime.descriptor().available) await sleep(200); }
    while (!runtime.descriptor().available && Date.now() < readyUntil);
    assert.equal(runtime.descriptor().available, true, JSON.stringify(runtime.descriptor()));
    const send = async (query, kind) => {
      const at = Date.now(), result = await api.resolveMemoryPreflight(session, cwd, query, null, config);
      return { kind, at, ms: Date.now() - at, chars: query.length, status: result.status.semantic?.status || null };
    };
    await send(reference.queries[0], 'warm');
    const waitStart = Date.now();
    while (api.pending() && Date.now() - waitStart < 150000) await sleep(100);
    assert.ok(!api.pending(), 'prewarm did not settle');
    const para = 'Please check ruyi-workbench/app/src/06hb-semantic-runtime.js again: the send preflight times out on long messages, 然后后面的短消息也拿不到语义重排. Find who returns overloaded and where the 30 s cooldown comes from; run the fast gate afterwards. ';
    let long = ''; while (long.length < longChars) long += para; long = long.slice(0, longChars);
    const before = runtime.stats().backend || {}, t0 = Date.now(), rows = [];
    for (let n = 0; n < repeats; n++) rows.push(await send(long, 'long'));
    for (let n = 0; Date.now() - t0 < 40000; n++) { rows.push(await send(reference.queries[1 + n % 7], 'short')); await sleep(500); }
    const after = runtime.stats().backend || {}, shorts = rows.filter(r => r.kind === 'short');
    const overloaded = shorts.filter(r => r.status === 'overloaded'), firstOk = shorts.find(r => r.status === 'reranked');
    const summary = {
      repeats, longChars, statuses: rows.reduce((o, r) => (o[r.kind + ':' + r.status] = (o[r.kind + ':' + r.status] || 0) + 1, o), {}),
      longMs: rows.filter(r => r.kind === 'long').map(r => r.ms),
      overloadedShortSends: overloaded.length, overloadedMs: overloaded.map(r => r.ms),
      lastOverloadedAfterFirstLongMs: overloaded.length ? overloaded.at(-1).at - t0 : null,
      firstRerankedShortAfterFirstLongMs: firstOk ? firstOk.at - t0 : null,
      softTimeouts: (after.softTimeouts || 0) - (before.softTimeouts || 0), softTrips: after.softTrips ?? null,
      kills: (after.kills || 0) - (before.kills || 0), starts: after.starts,
    };
    const report = { serverSha256: crypto.createHash('sha256').update(code).digest('hex'), cpu: os.cpus()[0]?.model, logicalCpus: os.availableParallelism(),
      model: runtime.descriptor().modelFingerprint, summary, rows: rows.map(r => ({ ...r, at: r.at - t0 })) };
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(summary));
  } finally { await runtime.shutdown(); fs.rmSync(home, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
