'use strict';
// 150 号文 S1 / S18:语义层失败的两类边界。
//   · 守卫类(撤权、取消、stale、privacy.*、work_data*、执行权,以及调用方回验回调里抛的任何东西)原样上抛;
//   · 其余从语义层抛出的(semantic.owner_identity、编解码契约、score 形状不对……)退回关键词基线、标 unavailable。
// 06hb 的可用性失败(进程在观测前退出、ready ok:false)不再写永久 startingFailure:冷却后下一次请求重起,资产修好即恢复。
// 06ha 先判 descriptor 再判期限:冷模型加载期回执是 loading 而不是 timeout。
//
// SemanticFailurePolicy 是 00-boot 的模块内常量、memoryPreflightMustPropagate 是 05 的内部函数,都不在 server.js 的
// 导出面上;这里按 source-slice 切出原样定义放进 vm 里跑它们的【行为】(与 memory-semantic.test.js 读 06hc 同口径)。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cp = require('node:child_process');
const { constBlock, functionBlock } = require('../lib/source-slice');
const { killOwnTree } = require('../lib/kill-own-tree');
const { presentPath } = require('../lib/memory-present-path');

const SRC = path.resolve(__dirname, '../../ruyi-workbench/app/src');
const read = name => fs.readFileSync(path.join(SRC, name), 'utf8');
const policySource = constBlock(read('00-boot.js'), 'SemanticFailurePolicy');
const propagateSource = functionBlock(read('05-claude-engine.js'), 'memoryPreflightMustPropagate');
assert.ok(policySource.length > 400, 'sliced SemanticFailurePolicy from 00-boot');
assert.ok(propagateSource.length > 40, 'sliced memoryPreflightMustPropagate from 05');

function policyContext() {
  const context = vm.createContext({ MemorySemanticHooks: {}, setTimeout, clearTimeout, Date });
  vm.runInContext(policySource + '\n' + propagateSource, context);
  return context;
}
const fault = (code, extra = {}) => Object.assign(Error(code), { code, ...extra });

test('S1 guard boundary: guard failures propagate, semantic runtime failures degrade', () => {
  const c = policyContext();
  const P = vm.runInContext('SemanticFailurePolicy', c), mustPropagate = vm.runInContext('memoryPreflightMustPropagate', c);
  const guards = [
    Object.assign(Error('aborted'), { name: 'AbortError' }), fault('ABORT_ERR'),
    fault('privacy.disclosure_dirty'), fault('privacy_policy.revoked'), fault('work_data.key_locked'), fault('work_data_key.locked'),
    fault('memory_semantic.guard_failed'), fault('memory_semantic.stale'), fault('memory_semantic.aborted'),
    fault('SESSION_EXECUTION_REVOKED'), fault('STEWARD_TURN_CANCELLED'),
    Object.assign(Error('anything'), { memorySemanticGuardFailure: true }), Error('semantic.aborted'),
  ];
  for (const error of guards) {
    assert.equal(P.isGuard(error), true, 'guard: ' + (error.code || error.message));
    assert.equal(P.degradable(error), false, 'not degradable: ' + (error.code || error.message));
    assert.equal(mustPropagate(error), true, 'preflight propagates: ' + (error.code || error.message));
  }
  const runtime = [fault('semantic.owner_identity'), fault('semantic.vector_contract'), Error('semantic.untrusted_codec_result'),
    Error('semantic.prepare_failed'), Error('memory_semantic.score_failed'), fault('EG2_TOKEN_CONTRACT'), TypeError('semantic.invalid_texts')];
  for (const error of runtime) {
    assert.equal(P.isGuard(error), false, 'not a guard: ' + (error.code || error.message));
    assert.equal(P.degradable(error), true, 'degradable: ' + (error.code || error.message));
    assert.equal(mustPropagate(error), false, 'preflight no longer propagates: ' + (error.code || error.message));
  }
  // Non-Error throwables (frozen sentinels, strings) and anything during an aborted signal stay conservative.
  assert.equal(P.degradable(Object.freeze({ semanticSourceBudget: true })), false);
  assert.equal(P.degradable('semantic.owner_identity'), false);
  const aborted = new AbortController(); aborted.abort();
  assert.equal(P.degradable(fault('semantic.owner_identity'), aborted.signal), false);
});

test('S1 guard wrapper marks whatever a caller check throws, whatever its code', async () => {
  const c = policyContext();
  const P = vm.runInContext('SemanticFailurePolicy', c);
  const changed = fault('fulltext_index.source_changed'), plain = Error('source revoked');
  for (const error of [changed, plain]) {
    assert.equal(P.degradable(error), true, 'unmarked caller failure would look degradable');
    await assert.rejects(P.guard(async () => { throw error; })(), e => e === error);
    assert.equal(P.isGuard(error), true, 'marked after passing through the guard wrapper');
    assert.equal(P.degradable(error), false);
  }
  assert.equal(P.guard(undefined), undefined);
  assert.equal(await P.guard(async x => x + 1)(1), 2);
});

function memoryRecall(score) {
  const { factory } = presentPath();
  const entries = [{ id: 'a' }, { id: 'rule-fill' }, { id: 'b' }], fillKeys = new Set(['rule-fill']);
  const host = { fallback: () => ({ entries, fillKeys }), enabled: () => true, lexical: () => [{ entry: entries[0], shared: 1 }, { entry: entries[2], shared: 1 }],
    key: entry => entry.id, text: entry => entry.id, score };
  return { entries, recall: factory.create(host) };
}

test('S1 memory rerank: runtime failure falls back to the keyword baseline and reports unavailable', async () => {
  for (const thrown of [fault('semantic.owner_identity'), Error('semantic.untrusted_codec_result')]) {
    const phases = [];
    const f = memoryRecall(async () => { throw thrown; });
    const result = await f.recall.rank(f.entries, 'query', 4, {}, { scopeId: 'p', check: async phase => { phases.push(phase); } });
    assert.equal(result.entries, f.entries, 'baseline order kept');
    assert.equal(result.semantic.status, 'unavailable');
    assert.deepEqual({ ...result.semantic.fallback }, { reason: 'unavailable', method: 'existing-recall' });
    assert.deepEqual(phases, ['start', 'finish'], 'the fallback still revalidates before returning');
  }
  // 06ha only answers its own states. Anything else must still leave the keyword list as it was.
  const malformed = memoryRecall(async () => ({ status: 'mystery' }));
  assert.equal((await malformed.recall.rank(malformed.entries, 'query', 4, {}, { scopeId: 'p' })).entries, malformed.entries);
});

test('S1 memory rerank: guard failures from the caller check and cancellation still propagate', async () => {
  const stale = fault('memory_semantic.stale');
  const viaGuard = memoryRecall(async (_q, _t, options) => { await options.beforeEncode(); return { status: 'ready', scores: [1, 0] }; });
  await assert.rejects(viaGuard.recall.rank(viaGuard.entries, 'query', 4, {}, { scopeId: 'p', check: async phase => { if (phase === 'finish') throw stale; } }), e => e === stale);
  // A check failure with an arbitrary code still counts as a guard once it went through beforeEncode.
  const revoked = Error('source revoked');
  await assert.rejects(viaGuard.recall.rank(viaGuard.entries, 'query', 4, {}, { scopeId: 'p', check: async phase => { if (phase === 'finish') throw revoked; } }), e => e === revoked);
  const privacy = memoryRecall(async () => { throw fault('privacy.disclosure_dirty'); });
  await assert.rejects(privacy.recall.rank(privacy.entries, 'query', 4, {}, { scopeId: 'p' }), { code: 'privacy.disclosure_dirty' });
  const workData = memoryRecall(async () => { throw fault('work_data.key_locked'); });
  await assert.rejects(workData.recall.rank(workData.entries, 'query', 4, {}, { scopeId: 'p' }), { code: 'work_data.key_locked' });
  const controller = new AbortController();
  const cancelled = memoryRecall(async () => { controller.abort(); throw fault('semantic.owner_identity'); });
  await assert.rejects(cancelled.recall.rank(cancelled.entries, 'query', 4, {}, { scopeId: 'p', signal: controller.signal }), { code: 'semantic.owner_identity' });
});

test('S1 explicit memory search: runtime failure returns keyword matches with unavailable status', async () => {
  const f = memoryRecall(async () => { throw fault('semantic.owner_identity'); });
  const result = await f.recall.search(f.entries, 'query', 20, {}, { scopeId: 'p', check: async () => {} });
  assert.deepEqual(Array.from(result.entries, entry => entry.id), ['a', 'b']);
  assert.equal(result.semantic.status, 'unavailable');
  assert.equal(result.semantic.fallback.reason, 'unavailable');
  const stale = fault('memory_semantic.stale');
  const guarded = memoryRecall(async (_q, _t, options) => { await options.beforeEncode(); return { status: 'ready', scores: [] }; });
  await assert.rejects(guarded.recall.search(guarded.entries, 'query', 20, {}, { scopeId: 'p', check: async phase => { if (phase === 'finish') throw stale; } }), e => e === stale);
});

test('S18 cold model loading past the deadline reports loading, not timeout', async () => {
  const api = vm.runInNewContext(read('06ha-semantic-retrieval.js') + '\nSemanticRetrieval;', { require, Buffer, Date, setTimeout, clearTimeout });
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const loading = api.create({ prepare: async () => { await sleep(40); return { ok: false, available: false, reason: 'unavailable', state: 'loading' }; }, encode: async () => { throw Error('must not encode'); } });
  assert.equal((await loading.score('query', ['doc'], { scopeId: 's', deadlineMs: 5 })).status, 'loading');
  const warming = api.create({ prepare: async () => { await sleep(40); return { ok: false, available: false, reason: 'unavailable', state: 'warming' }; }, encode: async () => { throw Error('must not encode'); } });
  assert.equal((await warming.score('query', ['doc'], { scopeId: 's', deadlineMs: 5 })).status, 'loading');
  // A ready runtime that consumed the whole budget is still a timeout.
  const ready = api.create({ prepare: async () => { await sleep(40); return { available: true, modelId: 'm', modelFingerprint: 'fp', retrievalThresholds: { search: .3 } }; }, encode: async () => { throw Error('must not encode'); } });
  assert.equal((await ready.score('query', ['doc'], { scopeId: 's', deadlineMs: 5 })).status, 'timeout');
});

// ── 06hb:可用性失败带退避重试 ─────────────────────────────────────────────────────────────────
const runtimeSource = read('06hb-semantic-runtime.js');
const fingerprint = 'b'.repeat(64);
const goodWorker = `const readline=require('node:readline');console.log(JSON.stringify({type:'ready',modelFingerprint:'${fingerprint}',dimensions:8}));
readline.createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);console.log(JSON.stringify({ok:true,requestId:r.requestId,modelFingerprint:'${fingerprint}',vectors:r.texts.map(()=>[1,0,0,0,0,0,0,0])}));});`;
// Mirrors the production worker with missing assets: it reports ready ok:false and exits before identity is observed.
const brokenWorker = `console.log(JSON.stringify({type:'ready',ok:false,error:{code:'RUNTIME_UNAVAILABLE'}}));process.exitCode=1;`;
// Passes warmup (the first request), then dies on the first real encode.
const crashAfterWarmupWorker = `const readline=require('node:readline');console.log(JSON.stringify({type:'ready',modelFingerprint:'${fingerprint}',dimensions:8}));let n=0;
readline.createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);if(++n>1)process.exit(3);console.log(JSON.stringify({ok:true,requestId:r.requestId,modelFingerprint:'${fingerprint}',vectors:r.texts.map(()=>[1,0,0,0,0,0,0,0])}));});`;

function runtimeFixture({ retryMs = 60, worker = null, stableMs, onWorkerIdentity, onObservedExit } = {}) {
  let now = Date.now();
  class RuntimeClock extends Date { static now() { return now; } }
  // Drive the cooldown explicitly. Child I/O and its safety timers still run in real time.
  const context = vm.createContext({ SemanticRuntimeHooks: {}, Buffer, setTimeout, clearTimeout, Date: RuntimeClock, require, process, __dirname, WeakRef });
  const api = vm.runInContext(runtimeSource + '\n;SemanticRuntimeClient;', context);
  const children = [];
  let assetsFixed = !!worker;
  const exited = child => child.exitCode !== null || child.signalCode !== null;
  const client = api.create({
    enabled: async () => true, startupMs: 5000, faultRetryMs: retryMs, faultRetryMaxMs: retryMs * 4, ...(stableMs === undefined ? {} : { faultStableMs: stableMs }),
    settings: () => ({ command: process.execPath, args: ['-e', worker || (assetsFixed ? goodWorker : brokenWorker)],
      env: {}, cwd: process.cwd(), onWorkerIdentity, onObservedExit }),
    spawn: (...args) => { const child = cp.spawn(...args); children.push(child); return child; },
    // Deterministic stand-in for Get-Process: a broken worker is observed only after it has exited (the S1 race);
    // live children report a stable identity, exited ones are absent.
    observe: async pid => {
      const child = children.find(row => row.pid === pid);
      if (!child) return { exists: false };
      if (!assetsFixed && !exited(child)) await new Promise(resolve => child.once('exit', resolve));
      return exited(child) ? { exists: false } : { exists: true, pid, creationFileTime: '133' + String(pid) };
    },
  });
  return { client, children, launches: () => children.length, fixAssets: () => { assetsFixed = true; }, advance: ms => { now += ms; },
    async close() { try { await client.stop('disabled'); } catch { /* cleanup below */ } for (const child of children) if (!exited(child)) killOwnTree(child); } };
}

test('S1 worker that exits before identity is an availability failure, retried after backoff, recovers without restart', async () => {
  const retryMs = 60;
  const f = runtimeFixture({ retryMs });
  try {
    const first = await f.client.prepare({ budgetMs: 5000 });
    assert.equal(first.available, false, 'unavailable result instead of a thrown semantic.owner_identity');
    assert.equal(f.client.descriptor().state, 'failed');
    assert.equal(f.launches(), 1);
    // Inside the cooldown no new process is spawned and nothing throws.
    f.advance(retryMs - 1);
    const cooled = await f.client.prepare({ budgetMs: 1000 });
    assert.equal(cooled.available, false); assert.equal(cooled.state, 'failed'); assert.equal(f.launches(), 1);
    const encoded = await f.client.encode(['query'], { role: 'query', budgetMs: 500 });
    assert.equal(encoded.ok, false); assert.equal(f.launches(), 1);
    // Still broken after the cooldown: one more attempt, still no throw, backoff grows.
    f.advance(1);
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, false);
    assert.equal(f.launches(), 2);
    f.advance(retryMs * 2 - 1);
    assert.equal((await f.client.prepare({ budgetMs: 1000 })).available, false); assert.equal(f.launches(), 2);
    // Assets repaired: the next attempt after the (doubled) cooldown starts a working worker.
    f.fixAssets();
    f.advance(1);
    const recovered = await f.client.prepare({ budgetMs: 5000 });
    assert.equal(recovered.available, true, 'recovered without restart()');
    assert.equal(f.launches(), 3);
    const result = await f.client.encode(['中文'], { role: 'query', budgetMs: 1000 });
    assert.equal(result.ok, true); assert.equal(result.modelFingerprint, fingerprint);
    assert.equal(f.client.stats().faultRetries, 2);
  } finally { await f.close(); }
});

test('failure to persist a known worker identity still reaps its home and allows a retry', async () => {
  let writes = 0, cleanups = 0;
  const f = runtimeFixture({ worker: goodWorker, retryMs: 60,
    onWorkerIdentity() { if (++writes === 1) throw fault('EACCES'); },
    onObservedExit() { cleanups++; }
  });
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, false);
    assert.equal(cleanups, 1, 'process exit was verified independently of writing the receipt');
    f.advance(60);
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    assert.equal(writes, 2);
    assert.equal(f.launches(), 2);
  } finally { await f.close(); }
});

test('S10 a worker that passes warmup but dies on its first real encode keeps doubling its cooldown', async () => {
  const retryMs = 300;
  const f = runtimeFixture({ retryMs, worker: crashAfterWarmupWorker });
  const crashOnce = async () => {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true, 'warmup passes');
    const encoded = await f.client.encode(['query'], { role: 'query', budgetMs: 1000 });
    assert.equal(encoded.ok, false, 'the real encode fails instead of throwing');
    for (let i = 0; i < 100 && f.client.descriptor().state !== 'failed'; i += 1) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(f.client.descriptor().state, 'failed');
  };
  try {
    await crashOnce();
    assert.equal(f.launches(), 1);
    f.advance(retryMs);
    await crashOnce();
    assert.equal(f.launches(), 2, 'first cooldown is the base interval');
    // Before the fix warmup reset the streak, so this second cooldown was the base interval again (restart twice a minute forever).
    f.advance(retryMs * 2 - 1);
    const cooled = await f.client.prepare({ budgetMs: 1000 });
    assert.equal(cooled.available, false);
    assert.equal(f.launches(), 2, 'second cooldown is at least twice the base interval');
    f.advance(1);
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    assert.equal(f.launches(), 3);
  } finally { await f.close(); }
});

test('S10 a worker that stayed up for the stable window has its streak forgiven before the next failure', async () => {
  const retryMs = 300;
  const f = runtimeFixture({ retryMs, worker: crashAfterWarmupWorker, stableMs: 0 });
  try {
    for (let round = 1; round <= 3; round += 1) {
      assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
      assert.equal((await f.client.encode(['query'], { role: 'query', budgetMs: 1000 })).ok, false);
      for (let i = 0; i < 100 && f.client.descriptor().state !== 'failed'; i += 1) await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(f.launches(), round);
      // Forgiven each time, so every cooldown stays at the base interval.
      f.advance(retryMs);
    }
  } finally { await f.close(); }
});

// ── 151 首启与共享 worker 取消:虚拟时钟 + 脚本化 worker ─────────────────────────────────────────────────────
// 06hb 的计时器(启动、校验预算、冷启重试、软期限、挂死回收、等待队列)全走注入的虚拟 setTimeout/Date;worker 是进程内
// 的脚本化假子进程(管道是真 stream),身份观测是假的。不读墙钟、不起真进程:断言的毫秒数都是虚拟时间。
const os = require('node:os');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
function virtualClock(start = 1_000_000) {
  let now = start, seq = 0, afterFire = null;
  const timers = new Map();
  const set = (fn, ms, ...args) => {
    const id = ++seq;
    timers.set(id, { id, at: now + Math.max(0, Number(ms) || 0), fn, args });
    return { id, unref() { return this; }, ref() { return this; } };
  };
  const clear = handle => { if (handle != null) timers.delete(typeof handle === 'object' ? handle.id : handle); };
  class VirtualDate extends Date { static now() { return now; } }
  // Stream ticks and the runtime's own setImmediate settle between virtual timer firings.
  const settle = async () => { for (let n = 0; n < 30; n += 1) await new Promise(resolve => setImmediate(resolve)); };
  async function advance(ms) {
    const target = now + ms;
    for (;;) {
      await settle();
      let next = null;
      for (const t of timers.values()) if (t.at <= target && (!next || t.at < next.at || (t.at === next.at && t.id < next.id))) next = t;
      if (!next) break;
      timers.delete(next.id);
      now = next.at;
      next.fn(...next.args);
      // onFire(fn): fn(timer) runs synchronously right after the callback, before any promise it resolved settles.
      if (afterFire) afterFire(next);
    }
    now = target;
    await settle();
  }
  return { setTimeout: set, clearTimeout: clear, Date: VirtualDate, now: () => now, advance, onFire: fn => { afterFire = fn; },
    wait: ms => new Promise(resolve => set(resolve, ms)) };
}
// readyAfterMs: Infinity never reports ready (a model load that outlasts the startup budget). replyAfterMs: per request;
// warmupAfterMs: the warmup request only (Infinity: the first inference outlasts the warmup budget).
function scriptedWorker(pid, clock, { readyAfterMs = 0, replyAfterMs = 5, warmupAfterMs = 0 } = {}) {
  const child = Object.assign(new EventEmitter(), { pid, exitCode: null, signalCode: null, requests: [],
    stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
  let closed = false;
  const exit = (code, signal) => {
    if (closed) return;
    closed = true; child.exitCode = code; child.signalCode = signal; child.stdout.end();
    setImmediate(() => child.emit('close', code, signal));
  };
  const send = value => { if (!closed) child.stdout.write(JSON.stringify(value) + '\n'); };
  child.kill = () => { exit(null, 'SIGTERM'); return true; };
  child.crash = () => exit(3, null);
  child.alive = () => !closed;
  // The packaged worker exits when its stdin ends.
  child.stdin.on('finish', () => exit(0, null));
  child.stdin.setEncoding('utf8');
  let buffer = '';
  child.stdin.on('data', chunk => {
    buffer += chunk;
    for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
      const request = JSON.parse(buffer.slice(0, at)); buffer = buffer.slice(at + 1);
      child.requests.push(request);
      const warm = request.texts[0] === 'Local semantic runtime warmup.';
      if (warm && warmupAfterMs === Infinity) continue;
      clock.setTimeout(() => send({ ok: true, requestId: request.requestId, modelFingerprint: fingerprint,
        vectors: request.texts.map(() => [1, 0, 0, 0, 0, 0, 0, 0]) }), warm ? warmupAfterMs : replyAfterMs);
    }
  });
  if (readyAfterMs !== Infinity) clock.setTimeout(() => send({ type: 'ready', modelFingerprint: fingerprint, dimensions: 8 }), readyAfterMs);
  return child;
}
// A promise's outcome as of now (after clock.advance settled everything): a regression that leaves it pending fails the
// assertion instead of hanging the run.
const PENDING = Symbol('pending');
const settledNow = promise => Promise.race([promise, new Promise(resolve => setImmediate(() => resolve(PENDING)))]);
const VIRTUAL = { timeout: 20000 };
function virtualRuntime(clock, { workers, verify, ...hostOptions }) {
  const context = vm.createContext({ SemanticRuntimeHooks: {}, Buffer, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    Date: clock.Date, require, process, __dirname, WeakRef });
  const api = vm.runInContext(runtimeSource + '\n;SemanticRuntimeClient;', context);
  const children = [];
  const client = api.create({
    enabled: async () => true, monotonicNow: clock.now, ...hostOptions, ...(verify ? { verify } : {}),
    settings: () => ({ command: 'scripted-worker', args: [], env: {}, cwd: '.' }),
    spawn: () => {
      const child = scriptedWorker(4100 + children.length, clock, workers[Math.min(children.length, workers.length - 1)]);
      children.push(child);
      return child;
    },
    observe: async pid => {
      const child = children.find(row => row.pid === pid);
      return child?.alive() ? { exists: true, pid, creationFileTime: '1330000000000' + pid } : { exists: false };
    },
  });
  return { client, children, launches: () => children.length,
    async close() { const stopping = client.stop('disabled'); await clock.advance(10000); await stopping; } };
}

test('151 first start: slow host verification no longer trips the post-spawn startup timer', VIRTUAL, async () => {
  const clock = virtualClock();
  // 30 s of host verification (cold disk, antivirus) is longer than the whole 20 s startup budget.
  const steps = [['lockHash', 4000], ['contractVerify', 22000], ['homesRecover', 3000], ['serviceObserve', 1000]];
  const f = virtualRuntime(clock, { startupMs: 20000, workers: [{ readyAfterMs: 5000 }],
    verify: async (_settings, check, stage) => { for (const [name, ms] of steps) { stage(name); await clock.wait(ms); check(); } } });
  try {
    const waiting = f.client.prepare({ budgetMs: 1000 });
    await clock.advance(1000);
    assert.equal((await settledNow(waiting)).state, 'loading', 'a caller waiting on the cold start hears loading');
    assert.equal(f.client.stats().startupStage, 'lockHash');
    await clock.advance(29000);
    // Pre-fix: the 20 s timer covered verification, fired in contractVerify and put the runtime into the fault cooldown.
    assert.equal(f.launches(), 1, 'verification finished and the worker was spawned');
    assert.equal(f.client.stats().startupTimeouts, 0);
    await clock.advance(5000);
    assert.equal(f.client.descriptor().available, true);
    const last = f.client.stats().lastStartup;
    assert.equal(last.outcome, 'ready');
    assert.equal(last.cold, true);
    assert.deepEqual(Object.keys(last.marks), ['settings', 'verify', 'lockHash', 'contractVerify', 'homesRecover', 'serviceObserve', 'spawn', 'identity', 'ready', 'warmup']);
    assert.deepEqual({ ...last.marks }, { settings: 0, verify: 0, lockHash: 0, contractVerify: 4000, homesRecover: 26000, serviceObserve: 29000, spawn: 30000, identity: 30000, ready: 30000, warmup: 35000 });
    assert.equal(last.elapsedMs, 35000);
    // Only stage names, numbers and codes: no path or text.
    assert.doesNotMatch(JSON.stringify(last), /[\\/]|scripted-worker|warmup\./);
  } finally { await f.close(); }
});

test('151 first start: verification has its own budget; a cold timeout names its stage, skips the cooldown and retries', VIRTUAL, async () => {
  const clock = virtualClock();
  let verifies = 0;
  const f = virtualRuntime(clock, { startupMs: 20000, verifyMs: 60000, faultRetryMs: 30000, workers: [{ readyAfterMs: 2000 }],
    verify: async (_settings, check, stage) => {
      verifies += 1;
      stage('lockHash'); await clock.wait(1000); check();
      stage('contractVerify');
      for (let n = 0; n < (verifies === 1 ? 20 : 1); n += 1) { await clock.wait(5000); check(); }
    } });
  try {
    void f.client.prepare({ budgetMs: 1000 });
    await clock.advance(60000);
    // The budget ran out during contractVerify; the attempt stops at its next check (61 s) without spawning.
    assert.equal(f.client.descriptor().state, 'loading', 'never "stopping"/"failed" while a cold start is being retried');
    await clock.advance(1000);
    const d = f.client.descriptor();
    assert.equal(d.state, 'loading');
    assert.equal(d.diagnosticCode, 'semantic.startup_timeout');
    assert.equal(d.startupStage, 'contractVerify');
    const s = f.client.stats();
    assert.equal(s.startupTimeouts, 1);
    assert.deepEqual({ outcome: s.lastStartup.outcome, startupStage: s.lastStartup.startupStage, diagnosticCode: s.lastStartup.diagnosticCode, elapsedMs: s.lastStartup.elapsedMs },
      { outcome: 'timeout', startupStage: 'contractVerify', diagnosticCode: 'semantic.startup_timeout', elapsedMs: 60000 });
    assert.equal(f.launches(), 0);
    // One prompt retry (coldRetryMs, 1 s) instead of the 30 s fault cooldown. The second verification is warm.
    await clock.advance(1000);
    assert.equal(verifies, 2);
    await clock.advance(8000);
    assert.equal(f.client.descriptor().available, true);
    assert.equal(f.launches(), 1);
    const after = f.client.stats();
    assert.equal(after.coldStartRetries, 1);
    assert.equal(after.faultRetries, 0, 'never entered the fault cooldown');
    assert.equal(after.lastStartup.outcome, 'ready');
    assert.equal(after.lastStartup.attempt, 2);
  } finally { await f.close(); }
});

test('151 first start: a cold timeout after spawn keeps reporting loading and the next request retries at once', VIRTUAL, async () => {
  const clock = virtualClock();
  const f = virtualRuntime(clock, { startupMs: 20000, faultRetryMs: 30000, workers: [{ readyAfterMs: Infinity }, { readyAfterMs: 3000 }] });
  try {
    const waiting = f.client.prepare({ budgetMs: 20000 });
    await clock.advance(20000);
    const heard = await settledNow(waiting);
    assert.deepEqual({ ...heard }, { ok: false, available: false, reason: 'unavailable', state: 'loading' });
    const d = f.client.descriptor();
    assert.equal(d.state, 'loading');
    assert.equal(d.diagnosticCode, 'semantic.startup_timeout');
    assert.equal(d.startupStage, 'ready', 'the worker never reported its model loaded');
    assert.equal(f.children[0].alive(), false, 'the timed-out worker was stopped');
    // What search and memory recall report meanwhile: loading ("warming up"), not unavailable.
    const retrieval = vm.runInNewContext(read('06ha-semantic-retrieval.js') + '\nSemanticRetrieval;', { require, Buffer, Date, setTimeout, clearTimeout });
    const scored = await retrieval.create({ prepare: async () => heard, encode: async () => { throw Error('must not encode'); } }).score('query', ['doc'], { scopeId: 's' });
    assert.equal(scored.status, 'loading');
    // No cooldown: the next request starts the second attempt right away.
    const next = f.client.prepare({ budgetMs: 5000 });
    await clock.advance(3000);
    assert.equal((await settledNow(next)).available, true);
    assert.equal(f.launches(), 2);
    await clock.advance(5000);
    assert.equal(f.launches(), 2, 'the scheduled retry was superseded, not run as a third start');
    const s = f.client.stats();
    assert.equal(s.faultRetries, 0);
    assert.equal(s.coldStartRetries, 0, 'the request, not the timer, made the retry');
  } finally { await f.close(); }
});

test('151 first start: cold retries are bounded, then a startup timeout takes the ordinary cooldown', VIRTUAL, async () => {
  const clock = virtualClock();
  const f = virtualRuntime(clock, { startupMs: 20000, faultRetryMs: 30000, coldStartRetries: 1, coldRetryMs: 1000, workers: [{ readyAfterMs: Infinity }] });
  try {
    void f.client.prepare({ budgetMs: 1000 });
    await clock.advance(20000);
    assert.equal(f.client.descriptor().state, 'loading');
    assert.equal(f.launches(), 1);
    await clock.advance(1000);
    assert.equal(f.launches(), 2, 'one automatic retry');
    assert.equal(f.client.stats().coldStartRetries, 1);
    await clock.advance(20000);
    const d = f.client.descriptor();
    assert.equal(d.state, 'failed', 'the retry budget is spent: this timeout is a fault');
    assert.equal(d.diagnosticCode, 'semantic.startup_timeout');
    assert.equal(d.startupStage, 'ready');
    await clock.advance(29000);
    assert.equal((await settledNow(f.client.prepare({ budgetMs: 1000 }))).state, 'failed', 'inside the cooldown');
    assert.equal(f.launches(), 2);
    await clock.advance(1000);
    void f.client.prepare({ budgetMs: 1000 });
    await clock.advance(1);
    assert.equal(f.launches(), 3, 'after the cooldown the next request retries');
    assert.equal(f.client.stats().faultRetries, 1);
  } finally { await f.close(); }
});

test('151 first start: a cold first inference that outlasts the warmup budget is a cold timeout, not a cooldown', VIRTUAL, async () => {
  const clock = virtualClock();
  const f = virtualRuntime(clock, { startupMs: 20000, faultRetryMs: 30000, workers: [{ readyAfterMs: 500, warmupAfterMs: Infinity }, { readyAfterMs: 500 }] });
  try {
    void f.client.prepare({ budgetMs: 1000 });
    // Ready at 500 ms; the 1 s warmup then times out at 1.5 s. Pre-fix: semantic.warmup_unavailable and a 30 s cooldown.
    await clock.advance(1600);
    const d = f.client.descriptor();
    assert.deepEqual({ state: d.state, diagnosticCode: d.diagnosticCode, startupStage: d.startupStage },
      { state: 'loading', diagnosticCode: 'semantic.startup_timeout', startupStage: 'warmup' });
    assert.equal(f.children[0].alive(), false, 'the worker that could not warm up was stopped');
    const s = f.client.stats();
    assert.deepEqual({ outcome: s.lastStartup.outcome, cold: s.lastStartup.cold, startupStage: s.lastStartup.startupStage, elapsedMs: s.lastStartup.elapsedMs },
      { outcome: 'timeout', cold: true, startupStage: 'warmup', elapsedMs: 1500 });
    assert.equal(s.startupTimeouts, 1);
    await clock.advance(1000 + 500 + 10);
    assert.equal(f.client.descriptor().available, true, 'the prompt retry warmed up');
    const after = f.client.stats();
    assert.deepEqual({ launches: f.launches(), coldStartRetries: after.coldStartRetries, faultRetries: after.faultRetries }, { launches: 2, coldStartRetries: 1, faultRetries: 0 });
  } finally { await f.close(); }
});

test('151 first start: once a worker was warm, a startup timeout keeps the ordinary fault cooldown', VIRTUAL, async () => {
  const clock = virtualClock();
  const f = virtualRuntime(clock, { startupMs: 20000, faultRetryMs: 30000, workers: [{ readyAfterMs: 0 }, { readyAfterMs: Infinity }] });
  try {
    void f.client.prepare({ budgetMs: 1000 });
    await clock.advance(10);
    assert.equal(f.client.descriptor().available, true);
    f.children[0].crash();
    await clock.advance(10);
    assert.equal(f.client.descriptor().state, 'failed');
    await clock.advance(30000);
    void f.client.prepare({ budgetMs: 1000 });
    await clock.advance(20000);
    assert.equal(f.launches(), 2);
    const d = f.client.descriptor();
    assert.equal(d.state, 'failed');
    assert.equal(d.diagnosticCode, 'semantic.startup_timeout');
    assert.equal(f.client.stats().lastStartup.cold, false);
    await clock.advance(5000);
    assert.equal(f.launches(), 2, 'no automatic retry outside the first start');
  } finally { await f.close(); }
});

// 151 review: host verification observes this server (serviceObserve) through the PowerShell process observer, whose
// execFile timeout (10 s) rejects with {code:null, killed:true, signal:'SIGTERM'} (Node 24 on Windows). On a cold first boot
// the first powershell.exe can outlast it. Pre-fix that error was no availability failure: it became a permanent
// startingFailure and every later prepare() rethrew it until the app restarted.
const observerTimeoutError = () => Object.assign(Error('Command failed: powershell.exe -NoProfile -NonInteractive'), { code: null, killed: true, signal: 'SIGTERM' });
const observerExitError = () => Object.assign(Error('Command failed: powershell.exe -NoProfile -NonInteractive'), { code: 1, killed: false, signal: null });
// outcomes[n] is what the n-th verification's serviceObserve does: 'timeout', 'exit' (PowerShell exited 1) or 'ok'.
function observingVerify(clock, outcomes) {
  let calls = 0;
  const verify = async (_settings, check, stage) => {
    const outcome = outcomes[Math.min(calls, outcomes.length - 1)];
    calls += 1;
    for (const name of ['lockHash', 'contractVerify', 'homesRecover']) { stage(name); await clock.wait(100); check(); }
    stage('serviceObserve');
    if (outcome === 'timeout') { await clock.wait(10000); throw observerTimeoutError(); }
    if (outcome === 'exit') { await clock.wait(500); throw observerExitError(); }
    await clock.wait(200);
  };
  return { verify, calls: () => calls };
}

test('151 review: a cold-boot PowerShell timeout while verification observes this server is a cold startup timeout with a prompt retry', VIRTUAL, async () => {
  const clock = virtualClock();
  const v = observingVerify(clock, ['timeout', 'ok']);
  const f = virtualRuntime(clock, { startupMs: 20000, faultRetryMs: 30000, workers: [{ readyAfterMs: 1000 }], verify: v.verify });
  try {
    const waiting = f.client.prepare({ budgetMs: 20000 }).then(value => ({ value: { ...value } }), error => ({ error: error?.message }));
    await clock.advance(10300);
    assert.deepEqual(await settledNow(waiting), { value: { ok: false, available: false, reason: 'unavailable', state: 'loading' } });
    const d = f.client.descriptor();
    assert.deepEqual({ state: d.state, diagnosticCode: d.diagnosticCode, startupStage: d.startupStage },
      { state: 'loading', diagnosticCode: 'semantic.startup_timeout', startupStage: 'serviceObserve' });
    const s = f.client.stats();
    assert.deepEqual({ outcome: s.lastStartup.outcome, startupStage: s.lastStartup.startupStage, elapsedMs: s.lastStartup.elapsedMs, startupTimeouts: s.startupTimeouts },
      { outcome: 'timeout', startupStage: 'serviceObserve', elapsedMs: 10300, startupTimeouts: 1 });
    assert.equal(f.launches(), 0);
    // The prompt cold retry (1 s) verifies again with a warm PowerShell, spawns and warms up.
    await clock.advance(1000 + 500 + 1000 + 50);
    assert.equal(v.calls(), 2);
    assert.equal(f.client.descriptor().available, true);
    const after = f.client.stats();
    assert.deepEqual({ launches: f.launches(), coldStartRetries: after.coldStartRetries, faultRetries: after.faultRetries }, { launches: 1, coldStartRetries: 1, faultRetries: 0 });
  } finally { await f.close(); }
});

test('151 review: later observer timeouts and other observer failures in verification take the cooldown, not a permanent failure', VIRTUAL, async () => {
  const clock = virtualClock();
  const v = observingVerify(clock, ['timeout', 'exit', 'ok']);
  // coldStartRetries 0: no cold leniency left, so the observer timeout is an ordinary startup timeout.
  const f = virtualRuntime(clock, { startupMs: 20000, faultRetryMs: 30000, coldStartRetries: 0, workers: [{ readyAfterMs: 1000 }], verify: v.verify });
  try {
    const settle = promise => settledNow(promise.then(value => ({ value: { ...value } }), error => ({ error: error?.message })));
    const first = f.client.prepare({ budgetMs: 20000 });
    await clock.advance(10300);
    assert.deepEqual(await settle(first), { value: { ok: false, available: false, reason: 'timeout', state: 'timeout' } });
    let d = f.client.descriptor();
    assert.deepEqual({ state: d.state, diagnosticCode: d.diagnosticCode, startupStage: d.startupStage },
      { state: 'timeout', diagnosticCode: 'semantic.startup_timeout', startupStage: 'serviceObserve' });
    // Pre-fix: rejected with "Command failed: powershell.exe" here and on every later request.
    assert.deepEqual(await settle(f.client.prepare({ budgetMs: 1000 })), { value: { ok: false, available: false, reason: 'unavailable', state: 'failed' } });
    await clock.advance(30000);
    // After the cooldown the next request verifies again. A PowerShell that exits 1 is an availability failure too.
    const second = f.client.prepare({ budgetMs: 20000 });
    await clock.advance(800);
    assert.deepEqual(await settle(second), { value: { ok: false, available: false, reason: 'unavailable', state: 'unavailable' } });
    d = f.client.descriptor();
    assert.deepEqual({ state: d.state, diagnosticCode: d.diagnosticCode }, { state: 'failed', diagnosticCode: 'semantic.process_observer_unavailable' });
    const s = f.client.stats();
    assert.deepEqual({ outcome: s.lastStartup.outcome, startupStage: s.lastStartup.startupStage, diagnosticCode: s.lastStartup.diagnosticCode },
      { outcome: 'unavailable', startupStage: 'serviceObserve', diagnosticCode: 'semantic.process_observer_unavailable' });
    assert.equal((await settle(f.client.prepare({ budgetMs: 1000 }))).value?.state, 'failed', 'inside the doubled cooldown');
    await clock.advance(60000);
    const third = f.client.prepare({ budgetMs: 20000 });
    await clock.advance(1600);
    assert.equal((await settle(third)).value?.available, true, 'recovered without a restart');
    assert.deepEqual({ verifies: v.calls(), launches: f.launches(), faultRetries: f.client.stats().faultRetries }, { verifies: 3, launches: 1, faultRetries: 2 });
  } finally { await f.close(); }
  // The classification is scoped: a contract failure elsewhere in verification still sticks (startingFailure).
  const clock2 = virtualClock();
  const g = virtualRuntime(clock2, { workers: [{}], verify: async (_settings, _check, stage) => {
    stage('contractVerify'); await clock2.wait(100); throw Object.assign(Error('EG2_PROFILE_CONTRACT'), { code: 'EG2_PROFILE_CONTRACT' });
  } });
  try {
    const failed = g.client.prepare({ budgetMs: 1000 }).then(value => ({ value }), error => ({ code: error?.code }));
    await clock2.advance(200);
    assert.deepEqual(await settledNow(failed), { code: 'EG2_PROFILE_CONTRACT' });
    await assert.rejects(g.client.prepare({ budgetMs: 1000 }), { code: 'EG2_PROFILE_CONTRACT' });
    assert.equal(g.client.descriptor().diagnosticCode, 'EG2_PROFILE_CONTRACT');
  } finally { await g.close(); }
});

test('151 review: an observer failure in a verification that a disable already cancelled is not kept as a failure', VIRTUAL, async () => {
  const clock = virtualClock();
  let on = true;
  const v = observingVerify(clock, ['timeout', 'ok']);
  const f = virtualRuntime(clock, { faultRetryMs: 30000, enabled: async () => on, workers: [{ readyAfterMs: 1000 }], verify: v.verify });
  try {
    void f.client.prepare({ budgetMs: 1000 }).catch(() => {});
    await clock.advance(1000);
    assert.equal(f.client.stats().startupStage, 'serviceObserve');
    on = false;
    const stopping = f.client.stop('disabled');
    // PowerShell times out (10.3 s) after the disable cancelled the start.
    await clock.advance(9300);
    assert.equal((await settledNow(stopping)).workerExited, true);
    assert.equal(f.client.descriptor().state, 'disabled');
    on = true;
    const again = f.client.prepare({ budgetMs: 5000 }).then(value => ({ value }), error => ({ error: error?.message }));
    await clock.advance(1600);
    // Pre-fix: the observer error became a startingFailure and every prepare rethrew it until the app restarted.
    assert.equal((await settledNow(again)).value?.available, true);
    const s = f.client.stats();
    assert.deepEqual({ launches: f.launches(), faultRetries: s.faultRetries, startupTimeouts: s.startupTimeouts }, { launches: 1, faultRetries: 0, startupTimeouts: 0 });
  } finally { await f.close(); }
});

test('151 review: a worker pipe error while an explicit stop is under way does not re-enter the fault cooldown', VIRTUAL, async () => {
  // faultStop() skips a record already being stopped. Pre-guard, a stdin EPIPE or a child 'error' during stop('disabled')
  // ran stop('fault'), whose markFaulted() outlived the disable: re-enabling within 30 s sat out a cooldown.
  const clock = virtualClock();
  let on = true;
  const f = virtualRuntime(clock, { faultRetryMs: 30000, enabled: async () => on, workers: [{ readyAfterMs: 0 }, { readyAfterMs: 0 }] });
  try {
    const ready = f.client.prepare({ budgetMs: 1000 });
    await clock.advance(10);
    assert.equal((await settledNow(ready)).available, true);
    on = false;
    const stopping = f.client.stop('disabled');
    const epipe = Object.assign(Error('write EPIPE'), { code: 'EPIPE' });
    f.children[0].stdin.emit('error', epipe);
    f.children[0].emit('error', epipe);
    await clock.advance(1000);
    assert.equal((await settledNow(stopping)).workerExited, true);
    assert.equal(f.client.descriptor().state, 'disabled');
    on = true;
    const again = f.client.prepare({ budgetMs: 1000 });
    await clock.advance(10);
    assert.equal((await settledNow(again)).available, true, 'the re-enabled runtime starts at once');
    const s = f.client.stats();
    assert.deepEqual({ launches: f.launches(), faultRetries: s.faultRetries, stops: s.stops }, { launches: 2, faultRetries: 0, stops: 1 });
  } finally { await f.close(); }
});

test('151 review: a caller abort cancels only its own request; the shared worker keeps serving other threads', VIRTUAL, async () => {
  const clock = virtualClock();
  const f = virtualRuntime(clock, { workers: [{ readyAfterMs: 0, replyAfterMs: 100 }] });
  try {
    const ready = f.client.prepare({ budgetMs: 5000 });
    await clock.advance(10);
    assert.equal((await settledNow(ready)).available, true);
    const stopping = new AbortController();
    const a = f.client.encode(['thread A query'], { role: 'query', budgetMs: 5000, signal: stopping.signal });
    const b = f.client.encode(['thread B query'], { role: 'query', budgetMs: 5000 });
    await clock.advance(50);
    // Thread A presses Stop while its text is on the worker and thread B waits for the lease.
    stopping.abort();
    await assert.rejects(settledNow(a), error => error?.name === 'AbortError');
    assert.equal(f.client.descriptor().available, true, 'pre-fix: stop("cancelled") took the shared worker down');
    await clock.advance(200);
    const result = await settledNow(b);
    assert.equal(result.ok, true, 'thread B still gets semantic results');
    assert.equal(f.children[0].alive(), true);
    const s = f.client.stats();
    assert.deepEqual({ stops: s.stops, starts: s.starts, kills: s.kills, callerAborts: s.callerAborts }, { stops: 0, starts: 1, kills: 0, callerAborts: 1 });
    // A's text was already on the worker: its reply was dropped, and the lease waited for it before B was written.
    assert.deepEqual(f.children[0].requests.slice(1).map(row => row.texts[0]), ['thread A query', 'thread B query']);
    const again = f.client.encode(['thread A next query'], { role: 'query', budgetMs: 5000 });
    await clock.advance(200);
    assert.equal((await settledNow(again)).ok, true);
  } finally { await f.close(); }
});

test('151 review: an abort landing in the tick the soft deadline fires still rejects with the abort reason', VIRTUAL, async () => {
  // The abort listener answers a caller at once (callerAborts), so the soft deadline wins only when the abort arrives after
  // the deadline timer resolved the race and before the race settles. The soft-timeout branch must re-check the signal:
  // pre-review it returned unavailable('timeout') to a caller that had already aborted.
  const clock = virtualClock();
  const f = virtualRuntime(clock, { workers: [{ readyAfterMs: 0, replyAfterMs: 10000 }] });
  try {
    const ready = f.client.prepare({ budgetMs: 5000 });
    await clock.advance(10);
    assert.equal((await settledNow(ready)).available, true);
    const stopping = new AbortController();
    const deadline = clock.now() + 2000;
    // The outcome is captured at once: it settles inside advance(), and an unobserved rejection would fail the run there.
    const heard = f.client.encode(['slow query'], { role: 'query', deadline, budgetMs: 5000, signal: stopping.signal })
      .then(value => ({ value }), error => ({ error }));
    clock.onFire(timer => { if (timer.at === deadline && !stopping.signal.aborted) stopping.abort(); });
    await clock.advance(2000);
    clock.onFire(null);
    assert.equal(stopping.signal.aborted, true, 'the soft-deadline timer fired');
    const outcome = await settledNow(heard);
    assert.notEqual(outcome, PENDING);
    assert.equal(outcome.error?.name, 'AbortError', 'pre-review: ' + JSON.stringify(outcome.value));
    const s = f.client.stats();
    assert.deepEqual({ callerAborts: s.callerAborts, softTimeouts: s.softTimeouts, stops: s.stops, kills: s.kills }, { callerAborts: 0, softTimeouts: 0, stops: 0, kills: 0 },
      'the soft deadline won the race (no caller-abort answer); the caller still heard its abort, not a soft timeout');
    assert.equal(f.children[0].alive(), true, 'the shared worker keeps running');
  } finally { clock.onFire(null); await f.close(); }
});

test('151 review: a caller abort while the shared start runs does not cancel it for anyone else', VIRTUAL, async () => {
  const clock = virtualClock();
  const f = virtualRuntime(clock, { workers: [{ readyAfterMs: 3000 }] });
  try {
    const stopping = new AbortController();
    const a = f.client.prepare({ budgetMs: 10000, signal: stopping.signal });
    await clock.advance(1000);
    stopping.abort();
    await assert.rejects(settledNow(a), error => error?.name === 'AbortError');
    const b = f.client.prepare({ budgetMs: 10000 });
    await clock.advance(2000);
    assert.equal((await settledNow(b)).available, true);
    assert.equal(f.launches(), 1, 'pre-fix: the abort stopped the start and the next caller launched a second worker');
    assert.equal(f.client.stats().stops, 0);
  } finally { await f.close(); }
});

test('151 provider verify names its four host verification stages, in order, through the optional stage callback', VIRTUAL, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-semantic-stage-test-'));
  try {
    const lockBytes = Buffer.from(JSON.stringify({ assetsRoot: dir, runtimeRoot: dir, workerFile: path.join(dir, 'worker.cjs'), node: { file: path.join(dir, 'node.exe') } }));
    fs.writeFileSync(path.join(dir, 'asset-lock.json'), lockBytes);
    const events = [];
    const stubs = {
      './gemma2-resident-homes.cjs': { residentHomes: () => ({ create: () => ({ home: dir, cleanup() {}, record() {} }), recover: async () => { events.push('recover'); } }) },
      './gemma2-profile-validation.cjs': { validate: () => ({ fingerprint: () => 'fp', vectorSpaceId: () => 'space', threadCount: () => 1, SPEC: { id: 'id' },
        error: code => Object.assign(Error(code), { code }), verify: async (_lock, check) => { events.push('contract'); check(); } }) },
    };
    const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/semantic-runtime/gemma2-provider.cjs'), 'utf8');
    const module = { exports: {} };
    vm.compileFunction(source, ['require', 'module', 'exports'])(name => stubs[name] || require(name), module, module.exports);
    const host = module.exports.create({ clientFactory: value => value, directory: dir, lockSha256: crypto.createHash('sha256').update(lockBytes).digest('hex'),
      enabled: async () => true, dataRoot: () => dir, observe: async pid => { events.push('observe'); return { exists: true, pid, creationFileTime: '1' }; } });
    let checks = 0;
    await host.verify({}, () => { checks += 1; }, stage => events.push('stage:' + stage));
    assert.deepEqual(events, ['stage:lockHash', 'stage:contractVerify', 'contract', 'stage:homesRecover', 'recover', 'stage:serviceObserve', 'observe']);
    assert.ok(checks >= 3, 'cancellation checks still run between stages');
    // The callback is optional: a host that passes only check still verifies.
    events.length = 0;
    await host.verify({}, () => {});
    assert.deepEqual(events, ['contract', 'recover']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
