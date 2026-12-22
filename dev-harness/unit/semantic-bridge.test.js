'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cp = require('node:child_process');
const { windowsOnly } = require('../lib/windows-only');
const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/06hb-semantic-runtime.js'), 'utf8');
const context = vm.createContext({ SemanticRuntimeHooks: {}, Buffer, setTimeout, clearTimeout, Date, require, process, __dirname, WeakRef });
vm.runInContext(source + '\n;globalThis.api = SemanticRuntimeClient;', context);
const fingerprint = 'a'.repeat(64);
function fixture(mode = 'good', enabled = async () => true) {
  const children = [], reaps = [], observations = []; let launches = 0, writes = 0;
  const script = `const readline=require('node:readline'); const fp='${fingerprint}';
    console.log(JSON.stringify({type:'ready',modelFingerprint:fp,dimensions:8}));
    readline.createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);
      const warm=r.texts[0]==='Local semantic runtime warmup.';
      if('${mode}'==='hang'&&!warm)return;
      const vectors=r.texts.map(()=> '${mode}'==='bad'&&!warm ? [1] : [1,0,0,0,0,0,0,0]);
      console.log(JSON.stringify({ok:true,requestId:r.requestId,vectors,modelFingerprint:fp}));});`;
  const client = context.api.create({ enabled, startupMs: 20000, idleMs: 1000,
    // The production observer (PowerShell Get-Process) still runs; the wrapper only records when each call ran.
    observe: async pid => { const row = { startedAt: Date.now(), endedAt: 0 }; observations.push(row); try { return await context.api.observeProcess(pid); } finally { row.endedAt = Date.now(); } },
    settings: () => ({ command: process.execPath, args: ['-e', script], env: {}, cwd: process.cwd() }),
    spawn(...args) { launches++; const child = cp.spawn(...args); const write = child.stdin.write.bind(child.stdin); child.stdin.write = (...values) => { if(!String(values[0]).includes('Local semantic runtime warmup.'))writes++; return write(...values); }; const end = child.stdin.end.bind(child.stdin); child.stdin.end = (...values) => { reaps.push(Date.now()); return end(...values); }; children.push(child); return child; },
  });
  return { client, launches: () => launches, writes: () => writes,
    // Most tests start from a ready worker. How long that takes depends on the load of the machine, not on what they check.
    async ready() { const state = await client.prepare({ budgetMs: 20000 }); assert.equal(state.available, true, 'the worker is ready: ' + JSON.stringify(state)); },
    reapStartedAt: since => reaps.find(at => at >= since),
    observationMs: since => observations.filter(row => row.startedAt >= since && row.endedAt).reduce((sum, row) => sum + row.endedAt - row.startedAt, 0),
    async close() {
    const closing = children.filter(child => child.exitCode === null && child.signalCode === null).map(child => new Promise(resolve => child.once('close', resolve)));
    await client.stop('disabled'); await Promise.all(closing);
  } };
}
test('bridge starts one isolated worker and validates normalized result identity', windowsOnly, async () => {
  const f = fixture();
  try {
    assert.equal(f.launches(), 0);
    const ready = await Promise.all([f.client.prepare({ budgetMs: 20000 }), f.client.prepare({ budgetMs: 20000 })]);
    assert.equal(ready.every(row => row.available), true); assert.equal(f.launches(), 1);
    const result = await f.client.encode(['中文', 'English'], { role: 'document' });
    assert.equal(result.ok, true); assert.equal(result.vectors.length, 2); assert.equal(result.modelFingerprint, fingerprint);
  } finally { await f.close(); }
});
test('disabled never spawns; policy exceptions are not availability fallback', async () => {
  const f = fixture('good', async () => false);
  try { assert.equal((await f.client.prepare()).reason, 'disabled'); assert.equal(f.launches(), 0); } finally { await f.close(); }
  const guarded = fixture('good', async () => { throw Object.assign(Error('work_data_key.locked'), { code: 'work_data_key.locked' }); });
  try { await assert.rejects(guarded.client.prepare(), { code: 'work_data_key.locked' }); assert.equal(guarded.launches(), 0); } finally { await guarded.close(); }
});
test('malformed vectors terminate worker instead of poisoning caller cache', windowsOnly, async () => {
  const f = fixture('bad');
  try {
    await f.ready();
    await assert.rejects(f.client.encode(['secret'], { role: 'query' }), /vector_contract/);
    assert.equal(f.client.descriptor().available, false);
  } finally { await f.close(); }
});
test('absolute deadline reaps stalled worker; aborted request is an error', windowsOnly, async () => {
  const f = fixture('hang');
  try {
    await f.ready(); const start = Date.now();
    const response = await f.client.encode(['a'], { role: 'query', deadline: start + 220 });
    const elapsed = Date.now() - start, osMs = f.observationMs(start);
    assert.equal(response.reason, 'timeout'); assert.equal(f.writes(), 1, 'the stalled request reached the worker');
    // 151 阶段 2(超时回复不等 PowerShell 观测):回复只受调用方 220 ms 截止约束,实得约 230 ms,界 900 ms。
    assert.ok(elapsed < 900, `reply ${elapsed}ms after the request (${osMs}ms of OS observation had finished by then)`);
    assert.equal(osMs, 0, 'the reply did not wait for the post-stop OS observation (pre-fix: osMs > 0 at reply time)');
    // 152 L5b:软期限到点只回话;worker 在截止加宽限(初值 500 ms)内仍不应答才按挂死回收,不再在截止当刻杀进程。
    // 反向:修前在 220 ms 处回收;回收若退回隐含的 1000 ms 预算上限之后才开始,会越过下面 1500 ms 的界。
    assert.ok(!f.reapStartedAt(start), 'a soft timeout does not reap the worker at the caller deadline');
    for (let n = 0; n < 300 && !f.reapStartedAt(start); n++) await new Promise(resolve => setTimeout(resolve, 10));
    const reapMs = f.reapStartedAt(start) - start;
    assert.ok(reapMs >= 600 && reapMs < 1500, `silent worker reaped ${reapMs}ms after the request (deadline 220 ms + 500 ms grace)`);
    for (let n = 0; n < 500 && !f.observationMs(start); n++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(f.observationMs(start) > 0, 'the bridge still observed the OS process table after stopping the worker');
  } finally { await f.close(); }
  // 151 review: the caller's abort cancels its own request only. The resident worker is shared by every thread, so it stays
  // up (pre-fix: stop('cancelled') took it down for all of them); this silent one is still reaped by its own hung-worker timer.
  const g = fixture('hang');
  try {
    await g.ready();
    for (let n = 0; n < 500 && !g.client.descriptor().available; n++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(g.client.descriptor().available, true);
    const controller = new AbortController();
    const promise = g.client.encode(['a'], { role: 'query', signal: controller.signal });
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(promise, { name: 'AbortError' });
    assert.equal(g.client.descriptor().available, true, 'the abort did not stop the shared worker');
    assert.equal(g.client.stats().stops, 0);
    for (let n = 0; n < 500 && g.client.stats().stops === 0; n++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(g.client.stats().stops, 1, 'the silent worker is still reaped after its deadline and grace');
  } finally { await g.close(); }
});
test('input and role limits are enforced before launching', async () => {
  const f = fixture();
  try {
    await assert.rejects(f.client.encode(Array(33).fill('a'), { role: 'document' }), /invalid_texts/);
    await assert.rejects(f.client.encode(['a'], { role: 'system' }), /invalid_role/);
    assert.equal(f.launches(), 0);
  } finally { await f.close(); }
});

test('source revoked during async preparation never reaches worker stdin', windowsOnly, async () => {
  let preparation = 0, revoked = false;
  const f = fixture('good', async () => { if (++preparation > 1) revoked = true; return true; });
  try {
    await f.ready();
    await assert.rejects(f.client.encode(['private source'], { role: 'document', beforeEncode: async () => {
      assert.equal(revoked, true);
      throw Object.assign(Error('privacy.denied'), { code: 'privacy.denied' });
    } }), { code: 'privacy.denied' });
    assert.equal(f.writes(), 0);
  } finally { await f.close(); }
});

test('expired cold requests do not launch and clean timeout can explicitly restart', windowsOnly, async () => {
  const cold=fixture();
  try {assert.equal((await cold.client.prepare({deadline:Date.now()-1})).reason,'timeout');assert.equal(cold.launches(),0);} finally {await cold.close();}
  const hung=fixture('hang');
  try {
    await hung.ready();
    assert.equal((await hung.client.encode(['bounded work'],{role:'document',deadline:Date.now()+220})).reason,'timeout');
    assert.equal((await hung.client.restart()).available,true);assert.equal(hung.launches(),2);
  } finally {await hung.close();}
});
