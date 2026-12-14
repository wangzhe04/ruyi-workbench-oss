'use strict';
// Exercise the actual local Gemma preflight in an isolated home. No providers or user memories.
// node dev-harness/semantic/gemma-memory-contention.cjs <portable-root/app/server.js> [headers] [sessions] [source]
require('../lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), Module = require('node:module');
const assert = require('node:assert/strict');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const server = path.resolve(process.argv[2]), size = Number(process.argv[3] || 1024), count = Number(process.argv[4] || 12);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gemma-contention-'));
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
  const config = {configSchema:9, semanticRetrievalV1:true, runtimeMemoryVectorRecallV1:true, memoryAutoSemanticAdditionsV1:true, autoImportClaudeCodeMcp:false};
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config));
  const mod = new Module(server, module);
  mod.filename = server;
  mod.paths = Module._nodeModulePaths(path.dirname(server));
  mod._compile(fs.readFileSync(process.argv[5] || server, 'utf8') + '\nmodule.exports.bench = {resolveMemoryPreflight, SemanticRuntimeHooks, MemorySemanticHooks, memoryProjectDir, pending:()=>memoryHeaderPrewarm.pending()};', server);
  const srv = mod.exports, api = srv.bench, runtime = api.SemanticRuntimeHooks;
  try {
    const sessions = [];
    for (let i = 0; i < count; i++) {
      const cwd = path.join(home, i < count / 2 ? 'shared' : 'other');
      const dir = api.memoryProjectDir(cwd);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(cwd, {recursive:true});
        fs.mkdirSync(dir, {recursive:true});
        for (let n = 0; n < size; n++) {
          const name = 'motion-' + String(n).padStart(5,'0');
          fs.writeFileSync(path.join(dir, name + '.md'), ['---','name: '+name,'description: '+path.basename(cwd)+' Blender 动画参考视频时间轴 '+n,'type: reference','---',name].join('\n'));
        }
      }
      const session = await srv.createSession({title:'stress-'+i,cwd});
      session.turnSeq = 1;
      sessions.push(session);
    }
    const readyUntil = Date.now() + 90000;
    do { await runtime.prepare({deadline:readyUntil,budgetMs:2000}); if (!runtime.descriptor().available) await sleep(200); }
    while (!runtime.descriptor().available && Date.now() < readyUntil);
    assert.equal(runtime.descriptor().available, true, JSON.stringify(runtime.descriptor()));
    const wait = async () => {
      const at = Date.now();
      while (api.pending() && Date.now() - at < 240000) await sleep(100);
      assert.ok(!api.pending(), 'prewarm did not settle');
      console.log('warmup ms', Date.now() - at);
    };
    async function run(label, group, query) {
      const at = Date.now(), statuses = {};
      const rows = await Promise.all(group.map(async (session, i) => {
        const result = await api.resolveMemoryPreflight(session, session.cwd, query || ('Blender 时间轴动画 ' + label + i), null, config);
        for (const entry of result.entries) assert.ok(entry.description.startsWith(path.basename(session.cwd)+' '));
        assert.equal(result.status.candidateCount, size);
        if (result.status.semantic?.status === 'reranked' && label === 'long') {
          assert.equal(result.status.semantic.queryExcerpt, true);
          assert.equal(result.status.semantic.semanticOnlyMatches, 0);
        }
        return {status:result.status.semantic?.status, ms:Date.now()-at};
      }));
      for (const r of rows) statuses[r.status] = (statuses[r.status] || 0) + 1;
      const ms = rows.map(r=>r.ms).sort((a,b)=>a-b);
      console.log(JSON.stringify({label, size, statuses, median:ms[Math.floor(ms.length/2)], max:ms.at(-1)}));
    }
    const one = sessions.slice(0,1), shared = sessions.slice(0, count/2);
    await run('cold-project', one);
    await wait();
    await run('warm', one);
    await run('same', shared);
    // Simulate the session-open hint before sending to the second workspace.
    if (api.MemorySemanticHooks.opened) api.MemorySemanticHooks.opened(sessions.at(-1));
    else await run('other-cold', sessions.slice(-1));
    await wait();
    await run('after-open', sessions.slice(-1));
    await run('mixed', sessions);
    await run('long', one, 'Blender 时间轴动画 '.repeat(180));
  } finally {
    await runtime.shutdown();
    fs.rmSync(home, {recursive:true,force:true});
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
