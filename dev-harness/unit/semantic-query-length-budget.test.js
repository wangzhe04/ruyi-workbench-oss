'use strict';
// 152 end (2026-12-01, maintainer decision "long messages get a send budget by length"): the resident encoder estimates a
// query's encode cost as fixed + per-token time, learned from replies (tokenCounts, metrics.workerEncodeMs), and sized by
// the query text. Before, one per-text average covered every query: a few long messages inflated it until every later
// short query was refused before dispatch, and a long query could never be given a budget that matched its length.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cp = require('node:child_process');
const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/06hb-semantic-runtime.js'), 'utf8');
const context = vm.createContext({ SemanticRuntimeHooks: {}, Buffer, setTimeout, clearTimeout, Date, require, process, __dirname, WeakRef });
vm.runInContext(source + '\n;globalThis.api = SemanticRuntimeClient;', context);
const fingerprint = 'c'.repeat(64);
// The fake worker counts tokens as 10 + 0.3 per ASCII character + 0.8 per Cyrillic letter (which the client's predictor
// undercounts at 0.34) and reports a worker time of FIXED_MS + MS_PER_TOKEN per token. By default it answers at once, so
// learning is exact and needs no real waiting; with REAL=1 it takes that time, and texts starting with "late" take 300 ms.
// Texts starting with "slowreport" answer at once but report 7 s of worker time (a genuinely slow encode under contention);
// "report<ms>:" reports that many ms.
// Like the live Gemma worker it checks its deadline after encoding and then answers EG2_DEADLINE, with no token count
// (IGNORE_DEADLINE=1 makes it answer ok however late, like a worker that does not stop at its deadline; NO_METRICS=1
// leaves out workerEncodeMs, like a legacy worker). Texts containing "[heavy]" count four times the tokens.
const script = `const readline=require('node:readline');const fp='${fingerprint}';const per=Number(process.env.MS_PER_TOKEN),fixed=Number(process.env.FIXED_MS);
  console.log(JSON.stringify({type:'ready',modelFingerprint:fp,dimensions:8}));
  readline.createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);const t=r.texts[0];
    const cyr=(t.match(/[\\u0400-\\u04ff]/g)||[]).length,tokens=Math.min(512,(10+Math.ceil((t.length-cyr)*0.3+cyr*0.8))*(t.includes('[heavy]')?4:1)),workerMs=fixed+per*tokens;
    const metrics=process.env.NO_METRICS?{}:{metrics:{workerEncodeMs:/^slowreport/.test(t)?7000:t.startsWith('report')?Number(t.slice(6,t.indexOf(':'))):workerMs}};
    setTimeout(()=>console.log(JSON.stringify(!process.env.IGNORE_DEADLINE&&Date.now()>r.deadlineMs?{ok:false,requestId:r.requestId,reason:'timeout',error:{code:'EG2_DEADLINE'}}
      :{ok:true,requestId:r.requestId,vectors:r.texts.map(()=>[1,0,0,0,0,0,0,0]),modelFingerprint:fp,tokenCounts:r.texts.map(()=>tokens),...metrics})),
      /^late/.test(t)?300:process.env.REAL?workerMs:1);});`;
// The extra argument keeps two fixtures' owner keys apart.
function fixture(msPerToken, { fixedMs = 20, real = false, ignoreDeadline = false, noMetrics = false, queryCensorTtlMs, querySampleTtlMs } = {}) {
  const children = [];
  const client = context.api.create({ enabled: async () => true, startupMs: 5000, queryCensorTtlMs, querySampleTtlMs,
    observe: async pid => children.some(child => child.pid === pid && child.exitCode === null && child.signalCode === null) ? { exists: true, pid, creationFileTime: '133000000000000000' } : { exists: false },
    settings: () => ({ command: process.execPath, args: ['-e', script, String(msPerToken), String(fixedMs), String(real), String(ignoreDeadline), String(noMetrics)],
      env: { MS_PER_TOKEN: String(msPerToken), FIXED_MS: String(fixedMs), ...(real ? { REAL: '1' } : {}), ...(ignoreDeadline ? { IGNORE_DEADLINE: '1' } : {}), ...(noMetrics ? { NO_METRICS: '1' } : {}) }, cwd: process.cwd() }),
    spawn(...args) { const child = cp.spawn(...args); children.push(child); return child; },
  });
  return { client, async close() {
    const closing = children.filter(child => child.exitCode === null && child.signalCode === null).map(child => new Promise(resolve => child.once('close', resolve)));
    await client.stop('disabled'); await Promise.all(closing);
  } };
}
const ascii = n => 'x'.repeat(n);
const cyrillic = n => 'д'.repeat(n);
const estimate = (client, text) => client.estimateEncodingBudget('query', 1, [text]);
const query = (client, text, budgetMs = 8000) => client.encode([text], { role: 'query', budgetMs, deadline: Date.now() + budgetMs });
const settle = async client => { for (let n = 0; n < 300 && client.stats().pending; n++) await new Promise(resolve => setTimeout(resolve, 10)); assert.equal(client.stats().pending, 0); };

test('the query estimate grows with the text and stops at the 512-token model limit', async () => {
  const f = fixture(1);
  try {
    // Before any reply: the reference prior. Longer text, larger estimate.
    assert.ok(estimate(f.client, ascii(1400)) > estimate(f.client, ascii(300)) + 200);
    assert.ok(estimate(f.client, ascii(300)) > estimate(f.client, ascii(20)));
    // Chinese costs more tokens per character than ASCII.
    assert.ok(estimate(f.client, '语'.repeat(300)) > estimate(f.client, ascii(300)));
    // The worker refuses queries over 512 tokens outright, so no query needs more than a 512-token encode.
    assert.equal(estimate(f.client, ascii(6000)), estimate(f.client, ascii(8000)));
    assert.equal(estimate(f.client, '语'.repeat(2000)), estimate(f.client, ascii(8000)));
    assert.throws(() => f.client.estimateEncodingBudget('query', 2, ['one']), /semantic.invalid_budget_estimate/);
    assert.equal(f.client.estimateEncodingBudget('query', 0, []), 0);
  } finally { await f.close(); }
});

test('fixed and per-token cost are learned from replies of different lengths', async () => {
  const f = fixture(3);
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    const before = estimate(f.client, ascii(1000)) - estimate(f.client, ascii(500));
    for (const n of [20, 200, 600, 1000, 1400, 100]) assert.equal((await query(f.client, ascii(n))).ok, true);
    // Worker time is 20 + 3 ms per token. The predictor counts 0.34 tokens per ASCII character, and the estimate keeps
    // its 1.3 margin, so 500 more characters cost 500 * 0.34 * 3 * 1.3 ms more.
    const slope = (estimate(f.client, ascii(1000)) - estimate(f.client, ascii(500))) / (500 * 0.34 * 1.3);
    assert.ok(Math.abs(slope - 3) < 0.05, `learned ${slope} ms/token`);
    assert.ok(estimate(f.client, ascii(1000)) - estimate(f.client, ascii(500)) > 2 * before, 'slower than the prior after learning');
  } finally { await f.close(); }
});

test('long messages do not make the next short query look too expensive to dispatch', async () => {
  const f = fixture(3);
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    // Six long messages at about 1.3 s each (reported worker time).
    for (let n = 0; n < 6; n++) assert.equal((await query(f.client, ascii(1400))).ok, true);
    // Pre-fix the single per-text average climbed toward 1.3 s, so a short query's minimum (about 1.6 s) exceeded its
    // 400 ms send budget and it was refused with 'timeout' before reaching the worker.
    assert.ok(f.client.estimateEncodingBudget('query', 1) > 400, 'the count-only average still reflects the long messages');
    assert.ok(estimate(f.client, 'short question') < 200, `short estimate ${estimate(f.client, 'short question')} ms`);
    const short = await query(f.client, 'short question', 400);
    assert.equal(short.ok, true, JSON.stringify(short));
  } finally { await f.close(); }
});

test('a short query queued behind a long one waits for the lease by its own estimate', async () => {
  const f = fixture(3);
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    for (let n = 0; n < 6; n++) assert.equal((await query(f.client, ascii(1400))).ok, true);
    // The holder keeps the single worker lease for 300 ms. Pre-fix the queued short query's give-up time was its
    // deadline less the inflated count-only estimate (about 1.6 s), already past, so it answered 'overloaded' at once.
    const holder = query(f.client, 'late holder');
    await new Promise(resolve => setTimeout(resolve, 20));
    const short = await query(f.client, 'short question', 700);
    assert.equal(short.ok, true, JSON.stringify(short));
    assert.equal((await holder).ok, true);
    assert.ok(f.client.stats().queueWaits >= 1);
  } finally { await f.close(); }
});

test('a machine with a high fixed cost still gets its long messages under the send cap', async () => {
  const f = fixture(1.1, { fixedMs: 80 });
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    for (let n = 0; n < 5; n++) assert.equal((await query(f.client, ascii(30 + n))).ok, true);
    // Short replies alone cannot tell fixed from per-token cost. The client keeps the reference per-token cost and puts
    // the difference into the fixed cost. Scaling the whole reference line by the 2.7x slower short replies would
    // estimate a 512-token query at about 2 s; with the 150 ms overhead that exceeds the 1.2 s send cap, so 06ha/06hb
    // would refuse it before dispatch, every time, and never learn otherwise.
    const long = estimate(f.client, ascii(1400));
    assert.ok(long + 150 <= 1200, `long estimate ${long} ms`);
    const reference = fixture(1.1); // never prepared, so it starts no worker
    assert.ok(long > estimate(reference.client, ascii(1400)), 'the higher fixed cost is still counted');
  } finally { await f.close(); }
});

test('a long message whose tokens were undercounted times out once, then fits (live-worker deadline replies)', async () => {
  // 500 Cyrillic letters: the client predicts about 180 tokens, the worker counts about 410 and needs 20 + 1.3 ms each.
  const f = fixture(1.3, { real: true });
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    for (let n = 0; n < 4; n++) assert.equal((await query(f.client, ascii(30 + n))).ok, true);
    const cyrillicBefore = estimate(f.client, cyrillic(200));
    // The send path's budget: estimate + 150 ms overhead, 400 ms floor, 1200 ms cap; about 30 ms go before dispatch.
    const send = async text => query(f.client, text, Math.min(1200, Math.max(400, estimate(f.client, text) + 150)) - 30);
    const first = await send(cyrillic(500) + ' 1');
    assert.equal(first.reason, 'timeout', 'the first estimate is too short');
    await settle(f.client);
    // The live worker answers past its deadline with EG2_DEADLINE and no token count, so the timeout itself is recorded
    // as a lower bound. Pre-fix nothing was learned and every such message timed out again.
    const second = await send(cyrillic(500) + ' 2');
    assert.equal(second.ok, true, JSON.stringify(second));
    // The successful reply also raises the token prediction (the fixed rates undercount Cyrillic). The learned ratio only
    // ever raises predictions, so it cannot shorten a later message in another script.
    assert.ok(f.client.stats().queryTokenRatio > 1.2, JSON.stringify(f.client.stats()));
    assert.ok(estimate(f.client, cyrillic(200)) > cyrillicBefore);
  } finally { await f.close(); }
});

// Second review (2026-12-01): a lower bound taken from a stalled short query (main-thread stall, sleep, clock jump) once
// pushed every estimate past the send cap, after which nothing was dispatched and so nothing corrected it.
test('short queries that time out (stalls, not length) teach nothing, and the next short query still goes out', async () => {
  const f = fixture(1);
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    for (let n = 0; n < 3; n++) assert.equal((await query(f.client, ascii(30 + n))).ok, true);
    const text = 'late ' + ascii(20), before = estimate(f.client, 'short question');
    // Three in a row, each dispatched (its estimate fits 150 ms) and answered EG2_DEADLINE after 300 ms. The third trips
    // the soft-timeout breaker's 1 s pause, and that is the only lasting effect.
    for (let n = 0; n < 3; n++) { assert.equal((await query(f.client, text, 150)).reason, 'timeout'); await settle(f.client); }
    assert.equal(f.client.stats().queryCensoredSamples, 0);
    assert.equal(estimate(f.client, 'short question'), before);
    const paused = await query(f.client, 'short question', 400);
    assert.equal(paused.reason, 'overloaded');
    await new Promise(resolve => setTimeout(resolve, paused.retryAfterMs + 20));
    const short = await query(f.client, 'short question', 400);
    assert.equal(short.ok, true, JSON.stringify(short));
  } finally { await f.close(); }
});

test('a long-query timeout bound expires, so a query it put out of reach is tried again', async () => {
  const f = fixture(1.3, { real: true, queryCensorTtlMs: 400 });
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    for (let n = 0; n < 4; n++) assert.equal((await query(f.client, ascii(30 + n))).ok, true);
    const text = cyrillic(500), before = estimate(f.client, text);
    assert.equal((await query(f.client, text, before + 120)).reason, 'timeout');
    await settle(f.client);
    assert.equal(f.client.stats().queryCensoredSamples, 1);
    assert.ok(estimate(f.client, text) > before);
    await new Promise(resolve => setTimeout(resolve, 450));
    assert.equal(estimate(f.client, text), before, 'the bound expired');
    assert.equal(f.client.stats().queryCensoredSamples, 0);
  } finally { await f.close(); }
});

test('the bound is capped by the time reserved for the request, and replaced by its own late successful reply', async () => {
  const f = fixture(3, { real: true, ignoreDeadline: true });
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    // About 190 tokens at 20 + 3 ms each: 590 ms against a 400 ms budget, of which the estimate reserved about 345 ms.
    const reserved = estimate(f.client, ascii(600));
    assert.ok(reserved < 400);
    assert.equal((await query(f.client, ascii(600), 400)).reason, 'timeout');
    const stats = f.client.stats();
    assert.equal(stats.queryCensoredSamples, 1);
    // A bound of 1.25 x the reserved estimate (not the floor-padded budget, not however late the answer came), so the
    // first estimate after it rises by about a quarter on top of its 1.3 margin and stays within reach.
    assert.ok(estimate(f.client, ascii(600)) <= Math.ceil(1.25 * reserved * 1.3 + 20) + 1, `estimate ${reserved} -> ${estimate(f.client, ascii(600))} ms`);
    await settle(f.client);
    assert.equal(f.client.stats().queryCensoredSamples, 0, 'the late reply replaced the bound');
    assert.equal(f.client.stats().querySamples, 1);
  } finally { await f.close(); }
});

// Third review: genuinely slow replies (CPU contention during a search with an 8 s budget) used to move a mean-based fit
// until a short query's estimate passed the send cap; every short send was then refused before dispatch, for good.
test('a few genuinely slow replies do not keep short sends from going out', async () => {
  const f = fixture(1);
  const send = text => query(f.client, text, Math.min(1200, Math.max(400, estimate(f.client, text) + 150)) - 30);
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    // Early in the process: one ordinary reply, then a 7 s one.
    assert.equal((await query(f.client, ascii(30))).ok, true);
    assert.equal((await query(f.client, 'slowreport ' + ascii(20))).ok, true);
    let requests = f.client.stats().requests;
    assert.equal((await send('short question')).ok, true);
    assert.equal(f.client.stats().requests, requests + 1, 'dispatched, not refused');
    // A fuller ring with two more slow replies: the robust fit ignores them.
    for (let n = 0; n < 8; n++) assert.equal((await send(ascii(25 + n))).ok, true);
    for (let n = 0; n < 2; n++) assert.equal((await query(f.client, 'slowreport ' + ascii(20 + n))).ok, true);
    assert.ok(estimate(f.client, 'short question') < 200, `short estimate ${estimate(f.client, 'short question')} ms`);
    requests = f.client.stats().requests;
    assert.equal((await send('short question again')).ok, true);
    assert.equal(f.client.stats().requests, requests + 1);
  } finally { await f.close(); }
});

// Fourth review: the fit must hold against slow outliers in either group, and its clamps must keep short sends going.
const sendBudget = (client, text) => Math.min(1200, Math.max(400, estimate(client, text) + 150)) - 30;
const dispatched = async (client, text) => {
  const before = client.stats().requests, result = await query(client, text, sendBudget(client, text));
  return result.ok === true && client.stats().requests === before + 1;
};

test('one slow long reply sets no lasting slope: short and mid-length sends still go out', async () => {
  const f = fixture(1);
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    // The only sample so far: a 300-token explicit search that took 7 s under contention.
    assert.equal((await query(f.client, 'report7000:' + ascii(970))).ok, true);
    assert.ok(await dispatched(f.client, '语'.repeat(21)), 'a 28-token send');
    // With ordinary short replies around it the outlier still sets the slope alone, but within the clamp.
    for (let n = 0; n < 14; n++) assert.ok(await dispatched(f.client, ascii(30 + n)));
    assert.ok(await dispatched(f.client, ascii(200)), 'a 70-token send');
  } finally { await f.close(); }
});

test('several slow replies among long ones leave the per-token cost near the truth', async () => {
  const f = fixture(1.5);
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    for (let n = 0; n < 4; n++) assert.equal((await query(f.client, ascii(30 + n))).ok, true);
    for (const n of [400, 600, 800, 1000, 1200, 1400]) assert.equal((await query(f.client, ascii(n))).ok, true);
    // Three slow replies at different lengths (e.g. contention during searches).
    for (const n of [500, 900, 1300]) assert.equal((await query(f.client, 'report9000:' + ascii(n))).ok, true);
    const slope = (estimate(f.client, ascii(1000)) - estimate(f.client, ascii(500))) / (500 * 0.34 * 1.3);
    assert.ok(Math.abs(slope - 1.5) < 0.15, `per-token cost ${slope} ms`);
  } finally { await f.close(); }
});

test('whatever the samples, a query of up to 32 tokens is estimated within the send cap', async () => {
  const f = fixture(1);
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    // Sixteen replies of 30 s each, short and long: the worst the ring can hold.
    for (let n = 0; n < 16; n++) assert.equal((await query(f.client, 'report30000:' + ascii(n % 2 ? 20 : 1200))).ok, true);
    const worst = estimate(f.client, ascii(60));
    assert.ok(worst <= 640, `a 31-token query is estimated at ${worst} ms`);
    assert.ok(worst + 150 <= 1200);
    assert.ok(await dispatched(f.client, ascii(60)));
  } finally { await f.close(); }
});

test('reply samples expire too, so a slow period cannot keep long messages out of reach', async () => {
  const f = fixture(1, { querySampleTtlMs: 300 });
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    const prior = estimate(f.client, ascii(1400));
    for (let n = 0; n < 3; n++) assert.equal((await query(f.client, 'report9000:' + ascii(1200 + n))).ok, true);
    assert.ok(estimate(f.client, ascii(1400)) + 150 > 1200, 'long messages are out of reach during the slow period');
    await new Promise(resolve => setTimeout(resolve, 350));
    assert.equal(estimate(f.client, ascii(1400)), prior);
    assert.equal(f.client.stats().querySamples, 0);
  } finally { await f.close(); }
});

test('repeated timeouts of the same size keep only the highest bound', async () => {
  // 500 Cyrillic letters: predicted about 180 tokens, the worker needs 20 + 2 ms for each of about 410.
  const f = fixture(2, { real: true });
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    for (let n = 0; n < 4; n++) assert.equal((await query(f.client, ascii(30 + n))).ok, true);
    for (let n = 0; n < 2; n++) {
      assert.equal((await query(f.client, cyrillic(500), sendBudget(f.client, cyrillic(500)))).reason, 'timeout');
      await settle(f.client);
    }
    assert.equal(f.client.stats().queryCensoredSamples, 1, 'the second, higher bound replaced the first');
  } finally { await f.close(); }
});

// Fifth review: a timeout bound used to be one vote in the long-reply median, so two or three ordinary long replies
// outvoted it and an undercounted message timed out on every send. Bounds are now floors applied after the fit.
test('an undercounted long message fits on its second send even with ordinary long replies live', async () => {
  const f = fixture(1.3, { real: true });
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    for (let n = 0; n < 4; n++) assert.equal((await query(f.client, ascii(30 + n))).ok, true);
    for (const n of [500, 700, 900]) assert.equal((await query(f.client, ascii(n))).ok, true);
    assert.equal((await query(f.client, cyrillic(500) + ' 1', sendBudget(f.client, cyrillic(500) + ' 1'))).reason, 'timeout');
    await settle(f.client);
    const second = await query(f.client, cyrillic(500) + ' 2', sendBudget(f.client, cyrillic(500) + ' 2'));
    assert.equal(second.ok, true, JSON.stringify(second));
  } finally { await f.close(); }
});

test('at the maximum learned token ratio and the worst replies, a short message still goes out', async () => {
  const f = fixture(1);
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    // Sixteen 30 s replies whose text counts four times the tokens: the ratio climbs near its maximum.
    for (let n = 0; n < 16; n++) assert.equal((await query(f.client, 'report30000:[heavy]' + ascii(n % 2 ? 20 : 120))).ok, true);
    assert.ok(f.client.stats().queryTokenRatio > 3.5, JSON.stringify(f.client.stats())); // the maximum is 4
    const worst = estimate(f.client, 'short question');
    assert.ok(worst + 150 <= 1200, `estimated at ${worst} ms`);
    assert.ok(await dispatched(f.client, 'short question'));
  } finally { await f.close(); }
});

test('a late reply that records no sample keeps the bound it would have replaced', async () => {
  // A worker that ignores its deadline and reports no worker time: the late reply teaches nothing.
  const f = fixture(3, { real: true, ignoreDeadline: true, noMetrics: true });
  try {
    assert.equal((await f.client.prepare({ budgetMs: 5000 })).available, true);
    assert.equal((await query(f.client, ascii(600), 400)).reason, 'timeout');
    await settle(f.client);
    assert.equal(f.client.stats().queryCensoredSamples, 1);
    assert.equal(f.client.stats().querySamples, 1);
  } finally { await f.close(); }
});
