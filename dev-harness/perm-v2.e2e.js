require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
// E2E (v0.8-S4b): permission UX v2 — the permission_request event's new fields (tier + revertible) and
// the persistent config.toolAllowRules allowlist (+ its hard cleanse). permissionMode:'default' so an
// edit-tier tool prompts; permissionTimeoutMs:6000 so an un-answered prompt auto-denies fast. Covers:
//  ① FAKE_TOOL_NAME=file_write (edit tier → gate 'ask') → the streamed permission_request event carries
//     tier:'edit' and revertible:true; nobody answers → auto-deny after 6s → the turn still finishes
//     normally (result present; the tool result is a denial, the model echoes it).
//  ② config pre-seeds toolAllowRules:{file_write:'allow'} → the SAME call does NOT emit a
//     permission_request and the file is written (rule short-circuits the 'ask').
//  ③ config pre-seeds toolAllowRules:{powershell_run:'allow'} (ILLEGAL — exec tier) → normalizeConfig
//     strips it → GET /api/status shows config.toolAllowRules without that entry.
//  ④ 116-2a: PATCH /api/sessions/:id {permissionMode:'plan'} on ONE session, with the GLOBAL mode still
//     'default' → that session's edit-tier call is BLOCKED outright (no permission_request, no 6s wait,
//     no file). Proves the session level beats the global default in the real gate, not just in a getter.
//  ⑤ 3.2.1: file_delete of a 6 MB file (over the checkpoint limit) → the question must NOT say it can be undone.
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const { getFreePort } = require('./free-port.js');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const HERE = __dirname;
const HOME = path.join(os.tmpdir(), 'wcw-permv2-e2e');
const FAKE_PORT = await getFreePort(), WB_PORT = await getFreePort();

const sleep = ms => new Promise(r => setTimeout(r, ms));
function health(port) { return new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 800 }, resp => { let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }); r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); }); }); }
function getJson(port, p, headers) { return new Promise((resolve, reject) => { const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 30000, headers: headers || {} }, resp => { let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { try { resolve({ status: resp.statusCode, body: JSON.parse(b) }); } catch (e) { reject(new Error('bad json: ' + b)); } }); }); r.on('error', reject); r.on('timeout', () => { r.destroy(); reject(new Error('timeout')); }); }); }
function postJson(port, p, payload, headers) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload || {});
    const req = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...(headers || {}) } }, res => { let b = ''; res.on('data', c => (b += c)); res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(b) }); } catch (e) { reject(new Error('bad json: ' + b)); } }); });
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
function killp(c) { if (c && c.pid) { try { killOwnTree(c); } catch { /* ignore */ } } }
function fakeReachable() { return new Promise(resolve => { const net = require('net'); const s = net.connect({ host: '127.0.0.1', port: FAKE_PORT }, () => { s.destroy(); resolve(true); }); s.on('error', () => resolve(false)); s.setTimeout(500, () => { s.destroy(); resolve(false); }); }); }
async function waitFakeUp() { for (let i = 0; i < 50; i++) { if (await fakeReachable()) return true; await sleep(100); } return false; }
async function waitFakeDown() { for (let i = 0; i < 50; i++) { if (!await fakeReachable()) return true; await sleep(100); } return false; }
// A fake-openai that calls a single named tool with args on the first tools-turn, then echoes.
function spawnFake(toolName, toolArgs) {
  const fake = cp.spawn(process.execPath, [path.join(HERE, 'fake-openai.js')], { env: { ...process.env, FAKE_OPENAI_PORT: String(FAKE_PORT), FAKE_TOOL_NAME: toolName, FAKE_TOOL_ARGS: JSON.stringify(toolArgs || {}) }, windowsHide: true });
  fake.stdout.on('data', () => {});
  return fake;
}
// permissionMode:'default' + short timeout + optional pre-seeded toolAllowRules.
function writeConfig(home, fakePort, allowRules) {
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
    configSchema: 6, version: '1.0.0', permissionMode: 'default', permissionTimeoutMs: 6000,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + fakePort, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }], reasoning: false }],
    activeProvider: 'fake',
    ...(allowRules ? { toolAllowRules: allowRules } : {}),
  }, null, 2));
}
// Start the workbench, run a body, then stop it — so we can restart with different config between scenarios.
async function withWb(allowRules, fn) {
  writeConfig(HOME, FAKE_PORT, allowRules);
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
  wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!] ' + l.trim())));
  let h = null; for (let i = 0; i < 200 && !h; i++) { await sleep(150); h = await health(WB_PORT); }
  try { await fn(!!h); } finally { killp(wb); await sleep(400); }
}

(async () => {
  let fail = 0;
  const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };
  fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(HOME, { recursive: true });
  const target = path.join(HOME, 'perm.txt');
  const fakes = [];

  try {
    // ============ ① default mode: file_write (edit tier) → permission_request tier:'edit' revertible:true ============
    const f1 = spawnFake('file_write', { path: target, content: 'should-not-write-when-denied' }); fakes.push(f1);
    ok(await waitFakeUp(), '① fake up');
    await withWb(null, async up => {
      ok(up, '① workbench up (default mode)');
      const created = await postJson(WB_PORT, '/api/sessions', { title: 'perm t1', cwd: HOME });
      const sid = created.body.session.id;
      const t0 = Date.now();
      const ev = await postStream(WB_PORT, { sessionId: sid, message: 'write the file', cwd: HOME });
      const elapsed = Date.now() - t0;
      const pr = ev.find(e => e.type === 'permission_request');
      ok(!!pr, '① permission_request emitted for file_write');
      ok(pr && pr.tier === 'edit', '① permission_request tier === edit (got ' + (pr && pr.tier) + ')');
      ok(pr && pr.revertible === true, '① permission_request revertible === true');
      const pd = ev.find(e => e.type === 'permission_decision');
      ok(pd && pd.requestId === pr.requestId && pd.behavior === 'deny', '① timed-out permission emits a matching denied semantic state');
      const result = ev.find(e => e.type === 'result');
      ok(!!result, '① turn produced a result event (finished normally after auto-deny)');
      ok(elapsed >= 5500, '① turn waited out the ~6s permission timeout (elapsed ' + elapsed + 'ms)');
      ok(!fs.existsSync(target), '① file NOT written (auto-denied)');
    });
    killp(f1); await waitFakeDown();

    // ============ ② toolAllowRules:{file_write:'allow'} → NO permission_request, file written ============
    const f2 = spawnFake('file_write', { path: target, content: 'written-via-allow-rule' }); fakes.push(f2);
    ok(await waitFakeUp(), '② fake up');
    await withWb({ file_write: 'allow' }, async up => {
      ok(up, '② workbench up (with allow rule)');
      // Confirm the rule survived normalizeConfig (file_write is edit tier → legal).
      const st = (await getJson(WB_PORT, '/api/status')).body;
      ok(st.config && st.config.toolAllowRules && st.config.toolAllowRules.file_write === 'allow', '② toolAllowRules.file_write survived normalize');
      const created = await postJson(WB_PORT, '/api/sessions', { title: 'perm t2', cwd: HOME });
      const sid = created.body.session.id;
      const ev = await postStream(WB_PORT, { sessionId: sid, message: 'write the file', cwd: HOME });
      const pr = ev.find(e => e.type === 'permission_request');
      ok(!pr, '② NO permission_request (allow rule short-circuited the prompt)');
      ok(fs.existsSync(target) && fs.readFileSync(target, 'utf8') === 'written-via-allow-rule', '② file written directly');
    });
    killp(f2); await waitFakeDown();

    // ============ ③ toolAllowRules:{powershell_run:'allow'} (illegal exec tier) → cleansed away ============
    await withWb({ powershell_run: 'allow' }, async up => {
      ok(up, '③ workbench up (with illegal exec allow rule)');
      const st = (await getJson(WB_PORT, '/api/status')).body;
      const rules = (st.config && st.config.toolAllowRules) || {};
      ok(!('powershell_run' in rules), '③ powershell_run stripped from toolAllowRules by normalizeConfig');
      ok(Object.keys(rules).length === 0, '③ toolAllowRules is now empty (illegal entry dropped)');
    });

    // ============ ④ 116-2a: a SESSION-LEVEL permissionMode:'plan' hard-blocks the same edit-tier call ============
    // Global mode stays 'default' (which would ASK and then auto-deny after ~6s). Setting the mode on the
    // SESSION alone must change the gate to 'block': no permission_request is emitted at all, the turn
    // returns immediately, and the file is never written. Priority is session > global (request-level
    // override sits above both; that layer is covered by session-permission-mode.e2e.js).
    const target4 = path.join(HOME, 'perm-session-level.txt');
    const f4 = spawnFake('file_write', { path: target4, content: 'blocked-by-session-level-plan' }); fakes.push(f4);
    ok(await waitFakeUp(), '④ fake up');
    await withWb(null, async up => {
      ok(up, '④ workbench up (global mode still default)');
      const created = await postJson(WB_PORT, '/api/sessions', { title: 'perm t4', cwd: HOME });
      const sid = created.body.session.id;
      const patched = await postJson(WB_PORT, '/api/sessions/' + sid, { permissionMode: 'plan' }, { 'x-http-method': 'PATCH' });
      ok(patched.status === 200 && patched.body.sessionMeta && patched.body.sessionMeta.permissionMode === 'plan',
        '④ PATCH session permissionMode=plan accepted (sessionMeta echoes the session-level mode)');
      ok(patched.body.sessionMeta.effectivePermissionMode === 'plan', "④ sessionMeta.effectivePermissionMode === 'plan' (session level beats global 'default')");
      const t0 = Date.now();
      const ev = await postStream(WB_PORT, { sessionId: sid, message: 'write the file', cwd: HOME });
      const elapsed = Date.now() - t0;
      ok(!ev.find(e => e.type === 'permission_request'), '④ session-level plan → gate is block, NOT ask (no permission_request at all)');
      // 107-F5（46 号文 §5 ⓪；42 号文 §5-undecies 点名的那条）：这里原来是 `elapsed < 5000`，拿「没等满 ~6 s 权限超时」
      // 当「是被拦下的、不是问了没人答」的代理。并行负载下两次首跑红（S0 全量 5683 ms、125 干净基线 6152 ms），
      // 空闲实得 ~2.4 s、本批双负载 3943 ms —— 冷起跑成本一抬就越线，量的是调度，不是闸。
      // 改判【因果】：问的那条路（① 就是它）必然先发 permission_request、超时后再发一条 permission_decision(deny)，
      // 工具结果是「permission prompt timed out」；拦下的那条路两条事件都没有，tool_use 之后直接是一条 ok:false 的
      // 工具结果。事件流里这三件事与负载无关。耗时留在标签里只作读数。
      const toolUse4 = ev.findIndex(e => e.type === 'tool_use' && e.name === 'file_write');
      const toolResult4 = toolUse4 >= 0 ? ev.slice(toolUse4 + 1).find(e => e.type === 'tool_result') : null;
      ok(toolResult4 && toolResult4.content && toolResult4.content.ok === false && !ev.some(e => e.type === 'permission_decision'),
        '④ it was blocked, not prompted: tool_use is answered by an ok:false tool_result with NO permission_decision (the ask path always emits one when it times out; ' +
        `got ${toolResult4 ? JSON.stringify(toolResult4.content).slice(0, 80) : 'no tool_result'}; elapsed ${elapsed}ms is a reading only)`);
      ok(!fs.existsSync(target4), '④ file NOT written under session-level plan');
    });
    killp(f4); await waitFakeDown();

    // ============ ⑤ a file too large for a checkpoint: the question makes no promise ============
    const big = path.join(HOME, 'recording.mp4');
    fs.writeFileSync(big, Buffer.alloc(6 * 1024 * 1024));
    const f5 = spawnFake('file_delete', { path: big }); fakes.push(f5);
    ok(await waitFakeUp(), '⑤ fake up');
    await withWb(null, async up => {
      ok(up, '⑤ workbench up');
      const created = await postJson(WB_PORT, '/api/sessions', { title: 'perm t5', cwd: HOME });
      const ev = await postStream(WB_PORT, { sessionId: created.body.session.id, message: 'delete the recording', cwd: HOME });
      const pr = ev.find(e => e.type === 'permission_request');
      ok(pr && pr.toolName === 'file_delete' && pr.revertible === false, '⑤ deleting 6 MB is asked about with revertible === false (got ' + (pr && pr.revertible) + ')');
      ok(fs.existsSync(big), '⑤ nobody answered: the file is still there');
    });
    killp(f5); await waitFakeDown();
  } catch (e) { console.log('ERROR ' + (e && e.stack || e.message || e)); fail++; }
  finally {
    for (const c of fakes) killp(c);
    await sleep(300);
    fs.rmSync(HOME, { recursive: true, force: true });
    console.log('\nPERM-V2 E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
    process.exit(fail ? 1 : 0);
  }
})();

})().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
