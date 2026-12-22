require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
// E2E: 第26波「连续就绪队列」(AUTONOMY-PLAN §1 缺口2) —— 去批次屏障。
// 端口: FAKE 9111 / WB 9112(已登记 dev-harness/README 端口表)。离线,Node 直跑。
// 断言面:
//  A) 快下游不等慢兄弟:DAG = slowA(~4s) ∥ fastB(~0.3s) → fastC(依赖 fastB),并发 2。
//     旧批次屏障下 fastC 必须等 [slowA,fastB] 整批结束;连续队列下必能观测到
//     「fastC=succeeded 而 slowA 仍 running」的中间态,且总时长 ≈ slowA 而非串行和。
//  B) 环检测语义保持:a⇄b 互依赖 → run failed,error 含「依赖图存在环」。
//  C) 静态锁:调度器无批次残留 + 26a 对抗轮三铁律(判环=零派发且在飞空 / 收尾=全终态且在飞空 /
//     防双派发 + 身份守卫删除 + 池级兜底不静默)。
//  D) P1-1 确定性反例:同步型 vote 门节点单独在飞时,其 flight 在派发器 save await 期间即 settle ——
//     修前下游 d 被误诊「依赖图存在环」;修后 a,b→v(vote)→d 全链 succeeded。
//  E) 收尾封口:run 完成后快照不再变动(mtime/eventSeq 冻结)、事件日志末条=run_end、
//     node_start 与 node_settled/node_requeued 按 attemptId 一一配对。
'use strict';
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const { readServerSource } = require('./src-reader');
const cp = require('child_process'), http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const { getFreePort } = require('./free-port.js');
const { releaseEnvironment } = require('./lib/release-checks');

const WB = process.env.RUYI_TEST_WORKBENCH_ROOT || path.resolve(__dirname, '..', 'ruyi-workbench');
const FAKE_PORT = await getFreePort(), WB_PORT = await getFreePort();
const TEMP_ROOT = fs.realpathSync(os.tmpdir());
const FIXTURE_ROOT = fs.mkdtempSync(path.join(TEMP_ROOT, 'wcw-ready-queue-e2e-'));
const FIXTURE_ID = fs.lstatSync(FIXTURE_ROOT);
const HOME = path.join(FIXTURE_ROOT, 'data');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };
function kill(p) { if (p && p.pid) try { killOwnTree(p); } catch { /* ignore */ } }
function observeReadyQueueWorkbench(child) {
  // Leave 4 KiB for the two bounded lifecycle snapshots; all forwarded text includes its prefix in this cap.
  const stdioLimitBytes = 60 * 1024;
  let capturedBytes = 0, truncated = false;
  const lifecycle = { spawn: false, error: null, exit: null, close: null };
  const forward = (stream, data) => {
    let bytes = Buffer.concat([Buffer.from('[readyqueue-wb ' + stream + '] '), Buffer.from(data)]);
    const remaining = stdioLimitBytes - capturedBytes;
    if (bytes.length > remaining) { bytes = bytes.subarray(0, remaining); truncated = true; }
    capturedBytes += bytes.length;
    if (bytes.length) process.stdout.write(bytes);
  };
  child.stdout.on('data', data => forward('stdout', data));
  child.stderr.on('data', data => forward('stderr', data));
  child.once('spawn', () => { lifecycle.spawn = true; });
  child.once('error', error => {
    lifecycle.error = { code: typeof error?.code === 'string' ? error.code.slice(0, 96) : null,
      name: typeof error?.name === 'string' ? error.name.slice(0, 48) : 'Error' };
    fail++; // An observed child spawn error must retain the original failing outcome.
  });
  child.once('exit', (code, signal) => { lifecycle.exit = { code, signal }; });
  child.once('close', (code, signal) => { lifecycle.close = { code, signal }; });
  return phase => console.log('\nREADY_QUEUE_WB_DIAGNOSTIC ' + JSON.stringify({ phase, ...lifecycle,
    maxBytes: 64 * 1024, stdioLimitBytes, capturedBytes, truncated }));
}
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } }
function httpReq(port, method, p, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'content-type': 'application/json', ...(data ? { 'content-length': Buffer.byteLength(data) } : {}), ...headers } }, res => {
      let buf = ''; res.on('data', c => (buf += c));
      res.on('end', () => { let j = null; try { j = JSON.parse(buf); } catch { /* raw */ } resolve({ status: res.statusCode, json: j, text: buf }); });
    });
    req.on('error', reject); if (data) req.write(data); req.end();
  });
}
async function up(port) { // 117q:预算 60×150ms=9s 小于本机冷启动实测 4.6-6.3s 且余量过窄,是「FAIL workbench up」假红的根(30 号文 P1-31)
  for (let i = 0; i < 300; i++) { try { const r = await httpReq(port, 'GET', '/health'); if (r.status === 200) return true; } catch { /* not yet */ } await sleep(150); } return false; }
// 117q-P1-33:up() 返回不蕴含 runtime.json 已写好(server.listen 让 /health 答 200 在先,token 生成+落盘在后——
// 13-http-router.js:1619 vs :1777)——单次直读可能抢跑读到空串。第一次启动没有旧值可比,判据是非空即可;预算与 up() 同量级(300×150ms)。
async function waitToken() {
  for (let i = 0; i < 300; i++) { const t = (readJson(path.join(HOME, 'runtime.json')) || {}).token || ''; if (t) return t; await sleep(150); }
  return (readJson(path.join(HOME, 'runtime.json')) || {}).token || '';
}

// 内联 fake:按请求体里的任务标记决定响应延迟(SLOWMARK ~4s / 其余 ~0.25s),纯文本回答(无工具)。
const fake = http.createServer((req, res) => {
  let body = ''; req.on('data', c => (body += c));
  req.on('end', async () => {
    if (req.method === 'GET' && (req.url || '').includes('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ object: 'list', data: [{ id: 'fake-model', object: 'model' }] }));
    }
    if (req.method === 'POST' && (req.url || '').includes('/chat/completions')) {
      // A node is also told what its siblings work on, so only its own task (the first user message) counts.
      const slow = String((JSON.parse(body).messages.find(m => m.role === 'user') || {}).content || '').split('\n')[0].includes('SLOWMARK');
      const delay = slow ? 4000 : 250;
      await sleep(delay);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const id = 'chatcmpl-rq';
      const sse = o => res.write('data: ' + JSON.stringify(o) + '\n\n');
      sse({ id, choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }] });
      sse({ id, choices: [{ index: 0, delta: { content: '节点完成:' + (slow ? '慢任务' : '快任务') }, finish_reason: null }] });
      sse({ id, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
      sse({ id, choices: [], usage: { prompt_tokens: 40, completion_tokens: 12, total_tokens: 52 } });
      res.write('data: [DONE]\n\n'); res.end();
      return;
    }
    res.writeHead(404); res.end('nope');
  });
});

(async () => {
  fs.mkdirSync(HOME, { recursive: true });
  const src = process.env.RUYI_TEST_WORKBENCH_ROOT ? fs.readFileSync(path.join(WB, 'app/server.js'), 'utf8') : readServerSource();

  // ── C) 静态锁(第26波c: 判环/派发/就绪逻辑已抽入纯 reducer computeSchedulerStep,静态锁随之校验 reducer 形态) ──
  ok(!/await Promise\.all\(batch\.map\(/.test(src), 'C 批次屏障代码已移除(Promise.all(batch.map) 不存在)');
  ok(/const inFlight = new Map\(\)/.test(src) && /raceInFlight/.test(src), 'C 连续队列结构在(inFlight/raceInFlight)');
  ok(/function computeSchedulerStep\(nodes, opts\)/.test(src), 'C 调度决策已抽为纯 reducer computeSchedulerStep');
  // block/skip 也是状态推进；否则多层失败链会在第一层刚 blocked 时把更深层误报成依赖环。
  ok(/const stateTransitions = toBlock\.length \+ toSkip\.length;[\s\S]{0,160}const cycleDead = stateTransitions === 0 && toDispatch\.length === 0 && toArm\.length === 0 && inFlight\.size === 0 && !anyWaiting && !allTerminal/.test(src), 'C 铁律①: reducer 仅在无 block/skip/派发/武装/在飞/等待且未全终态时判环');
  ok(/if \(step\.cycleDead && !inFlight\.size\)/.test(src), 'C 铁律①(外壳): cycleDead 且外壳在飞仍空才判死(双保险)');
  ok(/nodes\.every\(terminal\) && !inFlight\.size/.test(src), 'C 铁律②: 收尾/宽限窗=「全终态 且 在飞空」(防 run_end 后写/queued 僵尸)');
  ok(/if \(slots <= 0 \|\| inFlight\.has\(node\.id\)\) continue/.test(src), 'C 铁律③a: reducer 派发选择跳过已在飞(防双派发;第28e波与满位判定合并)');
  ok(/inFlight\.get\(node\.id\) === flight\) inFlight\.delete/.test(src), 'C 铁律③b: finally 删除带身份守卫');
  ok(/调度器兜底异常/.test(src), 'C 池级兜底不静默(钉节点+落事件)');

  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 7, permissionMode: 'bypass', defaultWorkspace: HOME, subagentMaxConcurrent: 2,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + FAKE_PORT, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }],
    activeProvider: 'fake',
  }, null, 2));
  await new Promise(r => fake.listen(FAKE_PORT, '127.0.0.1', r));
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env: releaseEnvironment(path.join(FIXTURE_ROOT, 'user-home'), HOME), windowsHide: true });
  const wbStartup = observeReadyQueueWorkbench(wb);
  let completed = false;
  try {
    ok(await up(WB_PORT), 'workbench up on :' + WB_PORT);
    // 117q-P1-33:见 waitToken 头注——单次直读可能在 runtime.json 落盘前抢跑,读到空串。
    const token = await waitToken();
    const H = { 'x-wcw-token': token };
    const sid = ((await httpReq(WB_PORT, 'POST', '/api/sessions', { title: 'rq', cwd: HOME }, H)).json || {}).session.id;
    ok(!!sid, '会话已建');

    // ── A) 快下游不等慢兄弟 ──
    const t0 = Date.now();
    const launch = (await httpReq(WB_PORT, 'POST', '/api/agent-workflow/launch', {
      token, sessionId: sid, async: true,
      nodes: [
        { id: 'slowA', task: '慢任务 SLOWMARK:研究一个大问题', toolTier: 'read', maxIters: 3 },
        { id: 'fastB', task: '快任务:先导小步骤', toolTier: 'read', maxIters: 3 },
        { id: 'fastC', task: '快任务:基于 fastB 的下游', toolTier: 'read', maxIters: 3, dependsOn: ['fastB'] },
      ],
    }, H)).json;
    const runId = launch && launch.runId;
    ok(!!(launch && launch.ok && runId), '异步 launch 接受 ' + runId);
    const runFile = path.join(HOME, 'agent-runs', sid, runId + '.json');
    let sawOverlap = false, done = false, finalRun = null;
    while (!done && Date.now() - t0 < 30000) {
      await sleep(100);
      const run = readJson(runFile);
      if (!run) continue;
      const st = Object.fromEntries((run.nodes || []).map(n => [n.id, n.status]));
      if (st.fastC === 'succeeded' && st.slowA === 'running') sawOverlap = true;
      if (['succeeded', 'partial', 'failed', 'stopped'].includes(run.status)) { done = true; finalRun = run; }
    }
    const wall = Date.now() - t0;
    ok(!!finalRun && finalRun.status === 'succeeded', 'A run 最终 succeeded(实 ' + (finalRun && finalRun.status) + ')');
    ok(sawOverlap, 'A 观测到「fastC 已完成而 slowA 仍在跑」—— 批次屏障下不可能出现的中间态');
    // sawOverlap is the deterministic no-batch-barrier proof. Keep only a generous wall-clock watchdog here;
    // tight timing made the full serial suite flaky under Windows process/AV load without adding semantics.
    ok(wall < 15000, 'A 总时长有界且无调度停滞(实 ' + wall + 'ms < 15000ms)');

    // ── B) 环检测 ──
    const resourceLaunch = (await httpReq(WB_PORT, 'POST', '/api/agent-workflow/launch', {
      token, sessionId: sid, async: true, concurrency: 2,
      nodes: [
        { id: 'holder', task: 'SLOWMARK hold the shared file', resources: ['file:a.txt'] },
        { id: 'same', task: 'use the same file', resources: ['file:a.txt'] },
        { id: 'other', task: 'use the independent file', resources: ['file:b.txt'] },
      ],
    }, H)).json;
    ok(resourceLaunch?.ok && resourceLaunch.runId, 'resource-contention run launched');
    let resourceRun;
    for (let i = 0; i < 200; i++) {
      await sleep(100);
      resourceRun = readJson(path.join(HOME, 'agent-runs', sid, resourceLaunch.runId + '.json'));
      if (resourceRun && ['succeeded', 'partial', 'failed', 'stopped'].includes(resourceRun.status)) break;
    }
    const byId = Object.fromEntries((resourceRun?.nodes || []).map(node => [node.id, node]));
    ok(resourceRun?.status === 'succeeded' && resourceRun.concurrency === 2, 'all three nodes finish under the two-slot cap');
    ok(byId.other?.completedAt && Date.parse(byId.other.completedAt) < Date.parse(byId.holder.completedAt),
      'independent file finishes while the first file is still occupied');
    ok(byId.same?.modelStartedAt && Date.parse(byId.same.modelStartedAt) >= Date.parse(byId.holder.modelStartedAt),
      'the second user of the file enters the model after the first holder');

    const launch2 = (await httpReq(WB_PORT, 'POST', '/api/agent-workflow/launch', {
      token, sessionId: sid, async: true,
      nodes: [
        { id: 'a', task: '快任务 甲', toolTier: 'read', maxIters: 2, dependsOn: ['b'] },
        { id: 'b', task: '快任务 乙', toolTier: 'read', maxIters: 2, dependsOn: ['a'] },
      ],
    }, H)).json;
    const runId2 = launch2 && launch2.runId;
    ok(!!(launch2 && launch2.ok && runId2), 'B 环 DAG launch 接受');
    let r2 = null;
    for (let i = 0; i < 60; i++) { await sleep(150); r2 = readJson(path.join(HOME, 'agent-runs', sid, runId2 + '.json')); if (r2 && ['failed', 'partial', 'succeeded'].includes(r2.status)) break; }
    ok(r2 && r2.status === 'failed', 'B 环 run=failed(实 ' + (r2 && r2.status) + ')');
    ok(r2 && (r2.nodes || []).every(n => /依赖图存在环/.test(String(n.error || ''))), 'B 节点 error 含「依赖图存在环」');

    // ── D) P1-1 确定性反例:a,b → v(vote 门,同步 settle)→ d ──
    const launch3 = (await httpReq(WB_PORT, 'POST', '/api/agent-workflow/launch', {
      token, sessionId: sid, async: true,
      nodes: [
        { id: 'a', task: '快任务 甲:给出正面观点', toolTier: 'read', maxIters: 2 },
        { id: 'b', task: '快任务 乙:给出反面观点', toolTier: 'read', maxIters: 2 },
        // dedupe 门 = 确定性同步节点(无模型调用,首个 await 即尾部落盘)—— P1-1 的精确形态:
        // 它单独在飞时,flight 在派发器自己的 save await 期间 settle 清空 inFlight。
        { id: 'v', task: '发现去重聚合', toolTier: 'read', dependsOn: ['a', 'b'], gate: { mode: 'dedupe' } },
        { id: 'd', task: '快任务 丁:基于聚合的下游', toolTier: 'read', maxIters: 2, dependsOn: ['v'] },
      ],
    }, H)).json;
    ok(!!(launch3 && launch3.ok && launch3.runId), 'D vote-DAG launch 接受');
    let r3 = null;
    for (let i = 0; i < 100; i++) { await sleep(150); r3 = readJson(path.join(HOME, 'agent-runs', sid, launch3.runId + '.json')); if (r3 && ['failed', 'partial', 'succeeded', 'stopped'].includes(r3.status)) break; }
    const st3 = Object.fromEntries(((r3 && r3.nodes) || []).map(n => [n.id, n.status]));
    ok(r3 && ['succeeded', 'partial'].includes(r3.status) && st3.d && st3.d !== 'failed' && !/依赖图存在环/.test(String(((r3.nodes || []).find(n => n.id === 'd') || {}).error || '')),
      'D 同步 vote 节点 fast-settle 后下游未被误诊为环(d=' + st3.d + ', run=' + (r3 && r3.status) + ')');

    // ── E) 收尾封口:run1 完成后快照冻结 + 事件配对 ──
    const evFile = path.join(HOME, 'agent-runs', sid, runId + '.events.ndjson');
    const snapBefore = fs.statSync(runFile).mtimeMs + ':' + (readJson(runFile) || {}).eventSeq;
    await sleep(1800);   // > 1.5s 节流窗,若有 detached 尾巴写入必被观测
    const snapAfter = fs.statSync(runFile).mtimeMs + ':' + (readJson(runFile) || {}).eventSeq;
    ok(snapBefore === snapAfter, 'E run 完成后快照冻结(无 run_end 后写)');
    const evts = fs.readFileSync(evFile, 'utf8').split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    ok(evts.length && evts[evts.length - 1].type === 'run_end', 'E 事件日志末条 = run_end(实 ' + (evts.length && evts[evts.length - 1].type) + ')');
    const starts = evts.filter(e => e.type === 'node_start').map(e => e.nodeId + '#' + e.attemptId);
    const settles = evts.filter(e => e.type === 'node_settled' || e.type === 'node_requeued').map(e => e.nodeId + '#' + e.attemptId);
    ok(starts.length && starts.every(k => settles.includes(k)), 'E node_start 与 settle/requeue 按 attemptId 配对(' + starts.length + ' 对)');
    completed = true;
  } catch (e) { console.log('ERROR ' + (e && e.stack || e)); fail++; }
  finally {
    wbStartup('before-cleanup');
    kill(wb); try { fake.close(); } catch { /* ignore */ }
    await sleep(300);
    wbStartup('after-cleanup');
    const rootStat = fs.lstatSync(FIXTURE_ROOT, { throwIfNoEntry: false });
    const ownedRoot = rootStat && rootStat.isDirectory() && !rootStat.isSymbolicLink() && rootStat.dev === FIXTURE_ID.dev && rootStat.ino === FIXTURE_ID.ino && path.dirname(FIXTURE_ROOT) === TEMP_ROOT && path.basename(FIXTURE_ROOT).startsWith('wcw-ready-queue-e2e-');
    if (completed && fail === 0 && ownedRoot) fs.rmSync(FIXTURE_ROOT, { recursive: true, force: true });
    else { console.log('READY_QUEUE_RETAINED_HOME ' + HOME); console.log('READY_QUEUE_RETAINED_ROOT ' + FIXTURE_ROOT); }
    console.log('\nSCHEDULER-READY-QUEUE E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
    process.exitCode = fail ? 1 : 0;
  }
})();

})().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
