'use strict';
require('../lib/self-isolate-home');
// N9:planParallelReadIsland(06x-tool-batch.js)—— 混批里哪些只读调用可以提前并发;readAhead 照它并发跑。
// 语义约束(这是「并发但顺序语义不变」的证明点):
//   · 岛 = 排在【第一个阻塞调用之前】的安全只读(其后的读要看见前面编辑的结果,不能提前);
//   · 中性调用(todo_write / tool_search / list_tools / tool_load / 参数坏了会被直接拒绝的)不关门;
//   · 岛不足 2 个 → [](单个只读无并发收益,走原串行路径)。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');
const { planParallelReadIsland: plan, readAhead, createLoopGuard } = loadServerInternals(['planParallelReadIsland', 'readAhead', 'createLoopGuard']);

const READS = new Set(['file_read', 'web_fetch', 'file_search', 'glob']);
const isSafe = tc => Boolean(tc && READS.has(tc.name) && !tc.bad);
const isRefused = tc => Boolean(tc && tc.bad);
const c = (name, id, extra = {}) => ({ name, id, ...extra });
const ids = calls => calls.map(x => x.id).join(',');

test('N9 整批全是安全只读:岛 = 整批(与修前等价)', () => {
  const b = [c('file_read', 'a'), c('web_fetch', 'b'), c('glob', 'c')];
  assert.equal(ids(plan(b, isSafe, isRefused)), 'a,b,c');
});

test('N9 todo_write / tool_search 不再把批拆成串行', () => {
  assert.equal(ids(plan([c('web_fetch', 'a'), c('web_fetch', 'b'), c('web_fetch', 'c'), c('todo_write', 't')], isSafe, isRefused)), 'a,b,c');
  assert.equal(ids(plan([c('todo_write', 't'), c('file_read', 'a'), c('tool_search', 's'), c('file_read', 'b')], isSafe, isRefused)), 'a,b');
});

test('N9 阻塞调用(编辑/执行/桥接/控制面)关门:其后的读不入岛', () => {
  const b = [c('file_read', 'a'), c('file_read', 'b'), c('file_edit', 'e'), c('file_read', 'c')];
  assert.equal(ids(plan(b, isSafe, isRefused)), 'a,b', 'c 必须排在编辑之后读,不能提前并发');
  assert.equal(ids(plan([c('file_read', 'a'), c('request_user_input', 'q'), c('file_read', 'b')], isSafe, isRefused)), '', '交互类是阻塞调用,岛只剩 1 个 → 空');
  assert.equal(ids(plan([c('file_edit', 'e'), c('file_read', 'a'), c('file_read', 'b')], isSafe, isRefused)), '', '第一个就是编辑 → 空岛');
});

test('N9 岛不足 2 个一律返回 [](保持原串行路径)', () => {
  assert.deepEqual(plan([c('file_read', 'a')], isSafe, isRefused), []);
  assert.deepEqual(plan([c('file_read', 'a'), c('file_edit', 'e'), c('file_read', 'b')], isSafe, isRefused), []);
  assert.deepEqual(plan([], isSafe, isRefused), []);
  assert.deepEqual(plan(null, isSafe, isRefused), []);
});

test('N9 参数坏了、串行路径会直接拒绝的调用是中性的(不预执行也不关门)', () => {
  const b = [c('file_read', 'a'), c('file_read', 'bad', { bad: true }), c('file_read', 'b')];
  assert.equal(ids(plan(b, isSafe, isRefused)), 'a,b');
});

test('N9 顺序保持:岛里的调用按原顺序出现', () => {
  const b = [c('glob', '1'), c('todo_write', 't'), c('file_read', '2'), c('web_fetch', '3'), c('file_write', 'w'), c('file_read', '4')];
  assert.equal(ids(plan(b, isSafe, isRefused)), '1,2,3');
});

test('readAhead: runs the island at the same time and keeps each result with its call', async () => {
  const run = async (calls, config = {}, guard = createLoopGuard('turn')) => {
    let now = 0, most = 0; const started = [];
    const early = await readAhead(calls, { config, guard, wontRun: isRefused, safe: tc => READS.has(tc.name), read: async tc => {
      started.push(tc.id); most = Math.max(most, ++now); await new Promise(resolve => setTimeout(resolve, 5)); now--; return 'result of ' + tc.id;
    } });
    for (const [tc, result] of early.results) assert.equal(result, 'result of ' + tc.id);
    return { most, started: started.join(','), kept: early.results.size, workers: early.workers, strategy: early.strategy };
  };
  const reads = n => Array.from({ length: n }, (_, i) => ({ ...c('file_read', 'r' + i), rawArgs: `{"path":"${i}"}` }));
  const none = { most: 0, started: '', kept: 0, workers: 1, strategy: 'serial' };
  assert.deepEqual(await run([...reads(3), c('file_edit', 'e'), c('file_read', 'late')]), { most: 3, started: 'r0,r1,r2', kept: 3, workers: 3, strategy: 'parallel' });
  assert.deepEqual(await run(reads(8)), { most: 8, started: 'r0,r1,r2,r3,r4,r5,r6,r7', kept: 8, workers: 8, strategy: 'parallel' });
  assert.deepEqual(await run(reads(9)), none, 'more than eight only with the scheduler');
  const pool = n => ({ boundedReadSchedulerV1: true, boundedReadConcurrencyV1: n });
  assert.deepEqual(await run(reads(9), pool(4)), { most: 4, started: 'r0,r1,r2,r3,r4,r5,r6,r7,r8', kept: 9, workers: 4, strategy: 'pool_read' });
  assert.deepEqual(await run(reads(3), pool(1)), none, 'one worker is the old order');
  assert.deepEqual(await run(reads(1)), none);
  assert.deepEqual(await run([]), none);
  const write = { ...c('file_write', 'w'), rawArgs: '{}' };
  assert.deepEqual(await run([...reads(2), ...Array(5).fill(write)]), none, 'a batch that runs into the loop guard: a refused call must not have run');
});

test('readAhead: a read that waited is judged again, and when it may no longer run, nothing behind it runs ahead either', async () => {
  let allowed = true;
  const calls = Array.from({ length: 5 }, (_, i) => c('file_read', 'r' + i)), ran = [];
  const early = await readAhead(calls, { config: { boundedReadSchedulerV1: true, boundedReadConcurrencyV1: 2 }, guard: createLoopGuard('turn'), wontRun: isRefused, safe: () => allowed,
    read: async tc => { ran.push(tc.id); await new Promise(resolve => setTimeout(resolve, 5)); allowed = false; return 'x'; } });
  assert.deepEqual(ran, ['r0', 'r1']); assert.equal(early.results.size, 2);
});
