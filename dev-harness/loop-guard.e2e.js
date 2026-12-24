require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
// E2E (v0.8-S7): loop detection on the provider engine (fake-openai, offline). §4 A3 / §6 0.8-S7.
// v2.6: 同签名连击 abort 现只对有副作用工具生效(file_write=edit tier)。read tier 只 warn 不 abort,
// 轮询原语(wait_agents/shell_poll)完全豁免 —— 故本件用 file_write 测 abort 机制(见 loop-guard-read-exempt.e2e.js)。
// FAKE_TOOL_SEQUENCE = the SAME file_write{path: <same file>, content: <same>} repeated 6×. The workbench's loop guard:
//   ① the 3rd consecutive identical tool_result carries `loopWarning`;
//   ② tool_use total ≤ 5 (the 5th call is refused-before-execution and the turn aborts, so the fake's
//      6th sequence entry is never consumed);
//   ③ the terminal `result` event has errorClass === 'tool_loop', incompleteReason === 'tool_loop' and NO effectsApplied
//      (the target already holds the same content, so every file_write is an idempotent skip: nothing changed);
//   ④ the final assistant text contains 「已停止本轮」 and does NOT contain 「已达工具调用上限」;
//   ⑤ a turn_summary is still emitted;
//   ⑥ a fresh turn afterwards works normally (the loop counter does NOT persist across turns).
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const { getFreePort } = require('./free-port.js');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const HERE = __dirname;
const HOME = path.join(os.tmpdir(), 'wcw-loop-guard-e2e');
const FAKE_PORT = await getFreePort(), WB_PORT = await getFreePort();

const sleep = ms => new Promise(r => setTimeout(r, ms));
function health(port) { return new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 800 }, resp => { let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }); r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); }); }); }
function postJson(port, p, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload || {});
    const req = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, res => { let b = ''; res.on('data', c => (b += c)); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('bad json: ' + b)); } }); });
    req.on('error', reject); req.write(data); req.end();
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
function writeConfig(home, fakePort) {
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
    configSchema: 6, version: '1.0.0', permissionMode: 'bypass',
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + fakePort, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }], reasoning: false }],
    activeProvider: 'fake',
  }, null, 2));
}

(async () => {
  let fail = 0;
  const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };
  const procs = [];
  fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(HOME, { recursive: true });
  // A writable target so file_write SUCCEEDS — the loop guard must warn/abort even on a succeeding-but-repeating call.
  // (file_write 幂等: 第 2 次起 unchanged:true 仍 ok:true,但签名连击在【执行前】判定,不受结果影响。)
  const target = path.join(HOME, 'write-me.txt');
  fs.writeFileSync(target, 'loop guard fixture content');
  writeConfig(HOME, FAKE_PORT);
  // Same file_write call 16 times (edit tier). v2.7.1 opt#2: 5x 不再立即硬停 -- 先注入恢复指令+重置计数,最多 2 轮恢复
  // (06x LOOP_GUARD_LIMITS.RECOVERY_MAX = 2),第 3 次 5x 命中才硬停。故 4+1+4+1+4+1 = 15 次调用后 hard abort,第 16 条留给 turn2。
  const step = { name: 'file_write', args: { path: target, content: 'loop guard fixture content' } };
  const seq = JSON.stringify(Array.from({ length: 16 }, () => step));
  const fake = cp.spawn(process.execPath, [path.join(HERE, 'fake-openai.js')], { env: { ...process.env, FAKE_OPENAI_PORT: String(FAKE_PORT), FAKE_TOOL_SEQUENCE: seq }, windowsHide: true });
  fake.stdout.on('data', d => String(d).trim() && console.log('[fake] ' + String(d).trim()));
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
  wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!] ' + l.trim())));
  procs.push(fake, wb);

  try {
    let h = null; for (let i = 0; i < 200 && !h; i++) { await sleep(150); h = await health(WB_PORT); }
    ok(!!h, 'workbench up on :' + WB_PORT);

    const created = await postJson(WB_PORT, '/api/sessions', { title: 'loop test', cwd: HOME });
    const sid = created.session && created.session.id;
    ok(!!sid, 'session created');

    // ---- Turn 1: the repeated file_read sequence ----
    const ev1 = await postStream(WB_PORT, { sessionId: sid, message: '开始', cwd: HOME });
    const toolResults = ev1.filter(e => e.type === 'tool_result');
    const toolUses = ev1.filter(e => e.type === 'tool_use');

    // ① 3rd consecutive tool_result carries loopWarning.
    const third = toolResults[2];
    ok(third && third.content && typeof third.content.loopWarning === 'string' && /第 3 次/.test(third.content.loopWarning),
      'turn1: 3rd tool_result carries loopWarning (got ' + (third && third.content && third.content.loopWarning) + ')');

    // v2.7.1 opt#2: 5x 命中先恢复 -- 5th/10th 注入 loop_recovery(2 次),15th 耗尽预算才 hard abort。
    const recoveries = ev1.filter(e => e.type === 'loop_recovery' && e.state === 'injected');
    ok(recoveries.length === 2, 'turn1: 2 loop_recovery events injected (got ' + recoveries.length + ')');
    ok(recoveries[0] && recoveries[0].attempt === 1 && recoveries[1] && recoveries[1].attempt === 2, 'turn1: recovery attempts 1 then 2');
    // tool_use total = 15 (12 executed + 3 refused at 5th/10th/15th); the 16th seq entry is never consumed.
    ok(toolUses.length === 15, 'turn1: tool_use count === 15 (got ' + toolUses.length + ')');
    // The 5th tool_result is the self-contained loopAborted refusal (first 5x hit -> recovery, not hard stop).
    const fifth = toolResults[4];
    ok(fifth && fifth.content && fifth.content.loopAborted === true && /连续 5 次/.test(fifth.content.error || ''),
      'turn1: 5th tool_result is the loopAborted refusal (got ' + JSON.stringify(fifth && fifth.content) + ')');

    // terminal result event -> errorClass === 'tool_loop' (hard abort only after 2 recoveries exhausted).
    const result1 = [...ev1].reverse().find(e => e.type === 'result');
    ok(result1 && result1.errorClass === 'tool_loop', 'turn1: result errorClass === tool_loop (got ' + (result1 && result1.errorClass) + ')');
    // 定时任务记账(13s schedulerTurnOutcome):护栏停下的回合没有最终答复,带 incompleteReason:'tool_loop'(修前不带,定时任务记 succeeded);
    // 目标文件预置了同样的内容,每一次 file_write 都是幂等跳过(op:'skip'),什么都没改 → 不带 effectsApplied(02 turnEffectsApplied
    // 与回合摘要同一口径;定时任务据此照旧记 failed/tool_loop,而不是「可能已经执行」)。真写过文件的那一种见 scheduler.e2e K 组。
    ok(result1 && result1.incompleteReason === 'tool_loop', 'turn1: result incompleteReason === tool_loop (got ' + (result1 && result1.incompleteReason) + ')');
    ok(result1 && result1.effectsApplied === undefined, 'turn1: no effectsApplied (every repeated file_write was an idempotent skip; got ' + (result1 && result1.effectsApplied) + ')');

    // final assistant text: 2 recovery notes AND the final hard-stop note, NOT the iteration-cap message.
    const text1 = ev1.filter(e => e.type === 'assistant_delta').map(e => e.text || '').join('');
    ok((text1.match(/已注入恢复指令/g) || []).length === 2, 'turn1: 2 recovery notes in assistant text (got ' + (text1.match(/已注入恢复指令/g) || []).length + ')');
    ok(/已停止本轮/.test(text1), 'turn1: assistant text contains hard-stop note (已停止本轮)');
    ok(!/已达工具调用上限/.test(text1), 'turn1: assistant text does NOT contain iteration-cap message');

    // ⑤ turn_summary still emitted.
    const ts1 = ev1.find(e => e.type === 'turn_summary');
    ok(!!ts1, 'turn1: turn_summary emitted despite the loop abort');

    // ⑥ a fresh turn afterwards is normal — the loop counter does NOT persist across turns. The sequence
    //    is exhausted (6 entries, but only 4 tool results were produced before abort), so the fake still
    //    has entries left; a NEW turn continues the sequence but the guard counter is reset, so it will
    //    produce warnings again only after 3 more consecutive. What we assert here is simply that the turn
    //    completes and emits its own turn_summary + result (no crash, counter fresh).
    const ev2 = await postStream(WB_PORT, { sessionId: sid, message: '再来', cwd: HOME });
    const ts2 = ev2.find(e => e.type === 'turn_summary');
    const result2 = [...ev2].reverse().find(e => e.type === 'result');
    ok(!!ts2, 'turn2: turn_summary emitted (fresh turn works)');
    ok(!!result2, 'turn2: result event emitted (fresh turn works)');
    // The 2nd turn's first tool_result must NOT already carry loopWarning (counter was reset at turn start).
    const tr2 = ev2.filter(e => e.type === 'tool_result');
    ok(!(tr2[0] && tr2[0].content && tr2[0].content.loopWarning), 'turn2: 1st tool_result has NO loopWarning (counter reset across turns)');
  } catch (e) { console.log('ERROR ' + (e && e.stack || e.message || e)); fail++; }
  finally {
    for (const c of procs) { if (c && c.pid) { try { killOwnTree(c); } catch { /* ignore */ } } }
    await sleep(300);
    fs.rmSync(HOME, { recursive: true, force: true });
    console.log('\nLOOP-GUARD E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
    process.exitCode = fail ? 1 : 0;
  }
})();

})().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
