require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
﻿// E2E for v0.8-S5 上下文管理 + 20-C1 deterministic observation reduction: estimate v2
// (parts-aware) + two-level auto-compaction + pairing iron law + stable rawRef snapshot + tiered truncation.
//
// Strategy (no fake changes needed — real big file heaps the window): a provider with a SMALL
// contextWindow + autoCompactThreshold 0.8, a 200KB seed file, and FAKE_TOOL_SEQUENCE = three full
// file_reads(显式 limit:50000 —— 工具集优化批把缺省页收到 40K 字符). Each truncated file_read result (~48KB → ~13K est-tokens) accumulates until the iteration
// boundary est crosses the budget, at which point LEVEL 1 (evaporate) rewrites the oldest tool result's
// content in place and the turn continues.
// 3.1 resize: windows < 128K now scale every tool-result budget (10 toolResultBudgetChars), so the fixture runs at
// contextWindow 131072 (budgets identical to before) + autoCompactThreshold 0.5 (budget 65536) with FIVE full reads;
// the numbers in the notes below describe the pre-3.1 50K/0.8/three-read sizing and the same crossing logic.
//
// NOTE on contextWindow value (design deviation, see delivery notes): the slice spec text suggested
// contextWindow:3000, but with a 200KB full read the FIRST truncated result alone (~13K est-tokens) is
// ~5× a 2400-token budget, so the very first crossing would jump straight to summary-reseed and the
// `evaporate` mode assertion (spec 5.a) could never be satisfied — evaporation only touches tool messages
// that precede the most-recent-2-assistant window, which requires ≥3 assistant turns to have accumulated.
// We therefore size the window so all three reads accumulate first and evaporate fires deterministically
// at the third boundary. This honors the design INTENT (exercise level-1 evaporation with the pairing
// iron law intact) over the literal number.
//
// 105e resize (40000 → 50000, budget 32000 → 40000): with runtimeEstimateBucketsV1 default-on the JSON
// bucket (÷2.8 vs ÷3.6) raises the fixed overhead (stable system prompt + tool schemas) to ≈6.1K
// est-tokens. Under the old 32K budget the crossing moved from the 3rd boundary to the 2nd
// (6.1K + 2×13.3K ≈ 32.8K > 32K, old margin only ~470 tokens), where L1 has no eligible candidate
// (nothing precedes the most-recent-2-assistant window) → straight to L2 summary → the fake re-issues
// file_read after reseed → re-crossing → 49 consecutive summaries. At budget 40000 the 2nd boundary
// (≈32.8K) stays under and the 3rd (≈46.1K) crosses again with ~7K margin on both sides, so L1
// evaporation suffices (after ≈ 33K < 40K) and the turn ends cleanly. Estimator factors untouched.
//
// Asserts:
//   a) stream carries a `compact` event with mode 'evaporate'
//   b) turn completes with result ok:true
//   c) providerHistory pairing intact and an old tool result becomes a structured/head-tail model view
//   d) stable checkpoints/<sid>/history-<turn>-<hash>.json.gz exists and rawRef resolves to canonical bytes
//   e) session.messages contains a 🗜 system message
//   f) a follow-up ordinary turn still answers (compaction didn't break the engine)
//   g) module.exports estimateHistoryTokens direct unit: pure-CJK ≈ len/1.5 (±10%); a tool_calls
//      assistant msg counts its arguments length
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');

const { getFreePort } = require('./free-port.js');
const FAKE_PORT = await getFreePort(), WB_PORT = await getFreePort(); // 自内层 IIFE 提升:顶层 fixture 也要用(9642e26 codemod 事故修复)

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const HERE = __dirname;
const HOME = path.join(os.tmpdir(), 'wcw-autocompact-e2e');
const BIGFILE = path.join(HOME, 'big.txt');
process.env.RUYI_HOME = HOME; // direct exported rehydrateObservation must resolve the child server's data root

fs.rmSync(HOME, { recursive: true, force: true });
fs.mkdirSync(HOME, { recursive: true });
// 200KB ASCII text file (full reads heap the window). Multi-line so line-mode would also work.
fs.writeFileSync(BIGFILE, ('lorem ipsum dolor sit amet ' .repeat(40) + '\n').repeat(180), 'utf8');

fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
  configSchema: 6, version: '1.0.0', permissionMode: 'bypass',
  providers: [{
    id: 'fake', label: 'Fake', type: 'openai-compat',
    baseUrl: 'http://127.0.0.1:' + FAKE_PORT, apiKey: 'test-key',
    model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake Model' }], reasoning: true,
    // 3.1:窗口 < 128K 时工具结果预算按窗口同比例缩(10 toolResultBudgetChars),50K 窗口下一页只剩 ~10K 字符、三次读再也跨不过
    // 预算。改用 131072(≥128K,工具预算与修前逐字一致)+ 阈值 0.5(预算 65536)+ 五次整读:第 4 个边界 ≈ 6.1K + 4×13.3K ≈ 59K
    // 不跨、第 5 个 ≈ 72K 跨,L1 蒸发掉前三次读之后 ≈ 38K < 0.75×预算,蒸发足够(两侧余量各 ~6K)。
    contextWindow: 131072,
  }],
  activeProvider: 'fake',
  autoImportClaudeCodeMcp: false,
  autoCompactThreshold: 0.5, // budget = 65536 est-tokens (3.1: see contextWindow note)
  // This fixture isolates the pre-existing reducer/L1 mechanics. Recall's default-on recovery index is
  // covered by observation-recall-replay; explicitly opt out here to keep this scripted 3-read fixture
  // focused and prove the legacy-compatible fallback remains deterministic.
  runtimeObservationReducerV1: true,
  runtimeObservationRecallV1: false,
}, null, 2));

const sleep = ms => new Promise(r => setTimeout(r, ms));
function health(port) {
  return new Promise(res => {
    const r = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 800 }, resp => {
      let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } });
    });
    r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); });
  });
}
function getJson(port, p) {
  return new Promise((resolve, reject) => {
    const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 6000 }, res => {
      let b = ''; res.on('data', c => (b += c)); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    });
    r.on('error', reject); r.on('timeout', () => { r.destroy(); reject(new Error('timeout')); });
  });
}
function postStream(port, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request({ host: '127.0.0.1', port, path: '/api/chat/stream', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, res => {
      let buf = ''; const events = [];
      res.on('data', c => { buf += c; let nl; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.trim()) { try { events.push(JSON.parse(line)); } catch { /* ignore */ } } } });
      res.on('end', () => { if (buf.trim()) { try { events.push(JSON.parse(buf)); } catch { /* ignore */ } } resolve(events); });
    });
    req.on('error', reject); req.write(data); req.end();
  });
}

(async () => {
  let fail = 0;
  const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

  // ── (g) module.exports direct unit test (no server needed) ────────────────────────────────────────
  const mod = require(path.join(WB, 'app', 'server.js'));
  const est = mod.estimateHistoryTokens;
  ok(typeof est === 'function', 'estimateHistoryTokens is exported');
  if (typeof est === 'function') {
    const CJK_LEN = 300;
    const cjk = '中'.repeat(CJK_LEN); // '中' × 300
    const cjkTokens = est([{ role: 'user', content: cjk }]) - 40; // subtract per-message overhead
    const expected = CJK_LEN / 1.5; // 200
    const ratio = cjkTokens / expected;
    ok(Math.abs(ratio - 1) <= 0.10, `pure-CJK estimate ≈ len/1.5 (got ${cjkTokens}, expected ~${expected}, ratio ${ratio.toFixed(3)})`);
    // tool_calls arguments are counted: an assistant carrying big args must estimate far higher than one
    // with empty args (delta ≈ args.length / 3.6 for ascii args).
    const bigArgs = JSON.stringify({ path: 'p'.repeat(1000) }); // ~1011 ascii chars
    const withArgs = est([{ role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'file_read', arguments: bigArgs } }] }]);
    const noArgs = est([{ role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'file_read', arguments: '{}' }, }] }]);
    const delta = withArgs - noArgs;
    const expectedDelta = (bigArgs.length - 2) / 3.6; // '{}' baseline
    ok(delta > expectedDelta * 0.85 && delta < expectedDelta * 1.15, `tool_calls arguments counted (delta ${delta} ≈ ${Math.round(expectedDelta)})`);
    // parts-aware: an image part adds a fixed 1100.
    const withImg = est([{ role: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'image_url', image_url: { url: 'data:x' } }] }]);
    const noImg = est([{ role: 'user', content: [{ type: 'text', text: 'hi' }] }]);
    ok((withImg - noImg) === 1100, `image part adds fixed 1100 tokens (delta ${withImg - noImg})`);
  }

  const fake = cp.spawn(process.execPath, [path.join(HERE, 'fake-openai.js'), String(FAKE_PORT)], {
    windowsHide: true,
    env: { ...process.env,
      // 第45波:本件测的是压缩【机制】(L1 蒸发/配对铁律/快照),不是估算校准 —— fake 的 usage 是
      // 玩具数(11/18 tokens),45d 会把 factor 学到 0.5 下限 → 校准后估算减半 → 预算永不跨越。
      // 关掉 usage 帧 = 无样本 = 因子恒 1,机制断言与校准解耦(校准本身的回归在 context-compact-v2)。
      FAKE_NO_USAGE: '1',
      FAKE_TOOL_SEQUENCE: JSON.stringify([
      { name: 'file_read', args: { path: BIGFILE, limit: 50000 } },
      { name: 'file_read', args: { path: BIGFILE, limit: 50000 } },
      { name: 'file_read', args: { path: BIGFILE, limit: 50000 } },
      { name: 'file_read', args: { path: BIGFILE, limit: 50000 } },
      { name: 'file_read', args: { path: BIGFILE, limit: 50000 } },
    ]) },
  });
  fake.stdout.on('data', d => String(d).trim() && console.log('[fake] ' + String(d).trim()));
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
  wb.stdout.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb] ' + l.trim())));
  wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!] ' + l.trim())));

  try {
    let h = null; for (let i = 0; i < 200 && !h; i++) { await sleep(150); h = await health(WB_PORT); }
    ok(!!h, 'workbench listening on :' + WB_PORT);

    // Turn 1: five full file_reads → threshold crossing at the 5th boundary → auto-compaction (L1 evaporate).
    const events = await postStream(WB_PORT, { message: '请读三次 big.txt 然后总结' });
    const sid = (events.find(e => e.type === 'session') || {}).session?.id;
    ok(!!sid, 'session id captured');

    // (a) compact event with mode 'evaporate'.
    const compactEvents = events.filter(e => e.type === 'compact');
    ok(compactEvents.length > 0, 'at least one compact event (' + compactEvents.length + ')');
    const hadEvaporate = compactEvents.some(e => e.mode === 'evaporate');
    ok(hadEvaporate, 'compact event with mode "evaporate" present (' + compactEvents.map(e => e.mode).join(',') + ')');
    ok(!compactEvents.some(e => e.mode === 'summary'), 'shortened tool results leave enough room without a summary');
    // sanity: compact events that report a result carry beforeTokens > afterTokens numbers.
    // (started/failed 是进度事件:started 只有 beforeTokens —— L2 摘要调用前发,前端据此显示「压缩中」;failed 带 error。)
    const resultEvents = compactEvents.filter(e => e.phase !== 'started' && e.phase !== 'failed');
    ok(resultEvents.length > 0 && resultEvents.every(e => typeof e.beforeTokens === 'number' && typeof e.afterTokens === 'number' && e.afterTokens < e.beforeTokens),
      'compact events carry beforeTokens>afterTokens');
    // 每个 started 之后都有同 mode 的 completed / failed 收口(否则活动条会挂在「压缩中」)。
    ok(compactEvents.every((e, i) => e.phase !== 'started' || compactEvents.slice(i + 1).some(x => x.mode === e.mode && (x.phase === 'completed' || x.phase === 'failed'))),
      'every compact started is closed by completed/failed (' + compactEvents.map(e => e.mode + ':' + (e.phase || '')).join(',') + ')');

    // (b) turn completed ok.
    const result = events.find(e => e.type === 'result');
    ok(result && result.ok === true, 'turn 1 result ok:true (' + JSON.stringify(result) + ')');

    // (c) pairing iron law: every assistant.tool_calls id has a matching role:'tool' message.
    const s1 = await getJson(WB_PORT, '/api/sessions/' + encodeURIComponent(sid));
    const ph = (s1 && s1.session && s1.session.providerHistory) || [];
    const toolIds = new Set(ph.filter(m => m && m.role === 'tool').map(m => m.tool_call_id));
    let allPaired = true, tcCount = 0;
    for (const m of ph) {
      if (m && m.role === 'assistant' && Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) { tcCount++; if (!toolIds.has(tc.id)) allPaired = false; }
      }
    }
    ok(tcCount > 0 && allPaired, `pairing intact: all ${tcCount} tool_call ids have a role:'tool' answer`);
    const reducedEvents = events.filter(e => e.type === 'observation_reduced');
    ok(reducedEvents.length > 0 && reducedEvents.every(e => e.visibleChars < e.originalChars && /^history:/.test(e.rawRef)), '20-C1 emits reduction telemetry with smaller visible size and rawRef');

    // (d) stable history snapshot exists + rawRef identifies canonical observation bytes.
    const ckDir = path.join(HOME, 'checkpoints', sid);
    const snaps = fs.existsSync(ckDir) ? fs.readdirSync(ckDir).filter(f => /^history-\d+-[a-f0-9]{16}\.json\.gz$/.test(f)) : [];
    ok(snaps.length > 0, 'checkpoints/<sid>/history-*.json.gz snapshot exists (' + snaps.join(',') + ')');
    let snapOk = false, rawRefOk = false, rehydrated = null;
    const Module=require('node:module'),appFile=path.join(WB,'app','server.js'),privateMod=new Module(appFile,module);privateMod.filename=appFile;privateMod.paths=Module._nodeModulePaths(path.dirname(appFile));privateMod._compile(fs.readFileSync(appFile,'utf8')+'\nmodule.exports.__openObservationRef=observationOpenRawRef;',appFile);
    const publicRef=reducedEvents[0]?.rawRef||'';let legacy='';
    try { legacy=await privateMod.exports.__openObservationRef(sid,publicRef); } catch {}
    const ref=/^history:(\d+):([a-f0-9]{16}):(\d+):([a-f0-9]{16})$/.exec(legacy),refFile=ref?`history-${ref[1]}-${ref[2]}.json.gz`:'';
    if (ref && snaps.includes(refFile)) {
      try {
        const raw=zlib.gunzipSync(fs.readFileSync(path.join(ckDir,refFile))),parsed=JSON.parse(raw.toString('utf8'));
        snapOk=Array.isArray(parsed);const item=parsed[Number(ref[3])];
        const actual=item&&typeof item.content==='string'?require('crypto').createHash('sha256').update(item.content).digest('hex').slice(0,16):'';
        rawRefOk=actual===ref[4];rehydrated=await mod.rehydrateObservation(sid,legacy);
      } catch { snapOk=false; }
    }
    ok(snapOk,'snapshot gunzips to a valid JSON array');
    ok(/^history:v2:/.test(publicRef)&&rawRefOk,'sealed rawRef resolves to canonical snapshot observation with matching hash');
    ok(rehydrated&&rehydrated.ok&&typeof rehydrated.content==='string'&&rehydrated.content.length===reducedEvents[0].originalChars,'legacy rehydrate primitive returns canonical bytes');

    // (e) 🗜 system message present.
    const msgs = (s1 && s1.session && s1.session.messages) || [];
    const compactSys = msgs.filter(m => m && m.role === 'system' && /🗜/.test(m.content || ''));
    ok(compactSys.length > 0, '🗜 system compact message present (' + compactSys.length + ')');

    // (f) follow-up ordinary turn still answers.
    const events2 = await postStream(WB_PORT, { message: 'thanks, now say hello', sessionId: sid });
    const text2 = events2.filter(e => e.type === 'assistant_delta').map(e => e.text).join('');
    const result2 = events2.find(e => e.type === 'result');
    ok(result2 && result2.ok === true, 'post-compaction follow-up turn result ok:true');
    ok(text2.trim().length > 0, 'post-compaction follow-up streamed a reply ("' + text2.slice(0, 30).replace(/\n/g, ' ') + '")');
  } catch (e) { console.log('ERROR ' + (e && e.stack || e)); fail++; }
  finally {
    for (const c of [wb, fake]) { if (c && c.pid) { try { killOwnTree(c); } catch { /* ignore */ } } }
    await sleep(300);
    fs.rmSync(HOME, { recursive: true, force: true });
    console.log('\nAUTOCOMPACT E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
    process.exitCode = fail ? 1 : 0;
  }
})();

})().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
