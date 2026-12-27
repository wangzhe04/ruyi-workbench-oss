#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
// ─────────────────────────────────────────────────────────────────────────────
// budget-guard.e2e.js — 106 #13a 预算保护基础层 + #13a-t 长命令时间预算
//
// 覆盖:
//   [U] 开关三态/阈值钳位/决策纯函数(require 直测):
//       budgetGuardEnabled(开关×预算双门)、budgetGuardDecision 预警/预留/触顶判定表、
//       13a-t 双开关严格布尔与 warn/hard/byte 阈值钳位。
//   [E-13a] 集成(fake-openai + FAKE_CAPTURE_DIR):
//       触顶即停新增模型调用(0 请求)+ 预算说明 note + budget_guard 事件;
//       大预算零触发路径与开关关逐字节一致;until-done 任务触顶降 supervised(可恢复)。
//   [E-13a-t] 集成(真实 powershell_run):
//       dead-long-runner 硬终态杀树 + 配对 tool_result 含预算原因 + 回合继续;
//       shadow 只记「本应触发」零行为变化;字节轴只计数;零触发路径逐字节不变。
// ─────────────────────────────────────────────────────────────────────────────
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

// 隔离纪律(同 session-notes-inject):require server.js 之前把数据根指向临时目录。
process.env.WIN_CLAUDE_WORKBENCH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-106-unit-'));

const HERE = __dirname;
const WB = path.resolve(HERE, '..', 'ruyi-workbench');
const srv = require(path.join(WB, 'app', 'server.js'));
const { getFreePort } = require('./free-port.js');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const ok = (v, l) => { if (v) console.log('PASS ' + l); else { failures++; console.error('FAIL ' + l); } };
function kill(p) { if (p && p.pid) try { killOwnTree(p); } catch { /* ignore */ } }
function get(port, p, headers) { return new Promise(resolve => { const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 3000, headers: headers || {} }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => resolve({ status: res.statusCode, body: b })); }); r.on('error', () => resolve(null)); r.on('timeout', () => { r.destroy(); resolve(null); }); }); }
async function getJson(port, p, headers) { const r = await get(port, p, headers); if (!r) return null; try { return JSON.parse(r.body); } catch { return null; } }
function postJson(port, p, payload, headers) { return new Promise(resolve => { const data = JSON.stringify(payload); const req = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', timeout: 10000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...(headers || {}) } }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(b) }); } catch { resolve({ status: res.statusCode, body: null }); } }); }); req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); }); req.write(data); req.end(); }); }
function postStream(port, payload) { return new Promise(resolve => { const events = []; const data = JSON.stringify(payload); const req = http.request({ host: '127.0.0.1', port, path: '/api/chat/stream', method: 'POST', timeout: 120000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, res => { let buf = ''; res.on('data', c => { buf += c; let nl; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.trim()) { try { events.push(JSON.parse(line)); } catch { /* ignore */ } } } }); res.on('end', () => resolve(events)); }); req.on('error', () => resolve(events)); req.on('timeout', () => { req.destroy(); resolve(events); }); req.write(data); req.end(); }); }
async function tokenFor(port) { const r = await get(port, '/'); const m = r && r.body.match(/name="wcw-token"\s+content="([a-f0-9]+)"/); return m ? m[1] : ''; }

// 起一套 fake-openai + workbench;flags 写进 config.json;fakeEnv/wbEnv 追加环境变量。
async function launchStack(tag, flags, fakeEnv, wbEnv) {
  const FAKE_PORT = await getFreePort(), WB_PORT = await getFreePort();
  const EHOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-106-e-' + tag + '-'));
  const CAP = path.join(EHOME, 'caps'); fs.mkdirSync(CAP, { recursive: true });
  fs.writeFileSync(path.join(EHOME, 'config.json'), JSON.stringify({
    // 116-5a:本件隔离回合/工具/台账,不测线程自动摘要(它有自己的 thread-brief.e2e.js)
    stewardThreadBriefV1: false,
    // 107-F5(46 号文 §5 ⓪):E30/E4 的病历。双负载下原件 6 跑 4 红 E30、1 红 E4,两份请求体落盘逐行比,
    // 唯一的差别在易变层第一行「当前能力：在线；桌面操控工具 0 个」对「… 104 个」(两个栈谁是 0 每跑不同)——
    // 不是 44 号文猜的「normalizeCapText 漏了别的墙钟字段」。来路:每个栈都会从仓里自动探到真的
    // ai-computer-control(python)并桥接,负载下这一趟连不上/没连完的那个栈回合里就是 0 个。它与预算
    // 保护无关,是两台服务【环境】不同;所以这里把环境钉死(同 bridge-cancel-timeout.e2e.js 的写法),
    // 不去放宽逐字节比较。钉死后两个栈的这一行恒为 0 个,逐字节比较照旧咬「开关改没改请求体」。
    desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false },
    configSchema: 6, version: '1.0.0', permissionMode: 'bypass',
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + FAKE_PORT, apiKey: 'test-key', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake Model' }], contextWindow: 40000 }],
    activeProvider: 'fake',
    autoCompactThreshold: 0.8,
    ...(flags || {}),
  }, null, 2));
  const fake = cp.spawn(process.execPath, [path.join(HERE, 'fake-openai.js'), String(FAKE_PORT)], {
    windowsHide: true,
    env: { ...process.env, FAKE_CAPTURE_DIR: CAP, ...(fakeEnv || {}) },
  });
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: EHOME, RUYI_HOME: EHOME, WCW_TEST_NO_NET_ANCHORS: '1', WCW_TEST_LOCAL_PROVIDER_ANCHOR: '0', ...(wbEnv || {}) }, windowsHide: true });
  wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!' + tag + '] ' + l.trim())));
  let h = null; for (let i = 0; i < 300 && !h; i++) { await sleep(250); h = await get(WB_PORT, '/health'); } // 117q:预算 80×250ms=20s 低于 30 号文 P1-31 建议的 300×同款间隔量级,为同批口径统一一并抬高(30 号文 P1-31)
  // 首个回合只取已经探测完的那几格能力(联网 / git / rg),没探完就写「未知」「无」。E4 / E30 拿它和后一个回合逐字节比,
  // 所以联网探测关掉(恒为未知),并等本机三项探完再开始。
  if (h) await getJson(WB_PORT, '/api/capabilities', { 'x-wcw-token': await tokenFor(WB_PORT) });
  const readCap = n => { try { return JSON.parse(fs.readFileSync(path.join(CAP, 'req-' + String(n).padStart(3, '0') + '.json'), 'utf8')); } catch { return null; } };
  const capCount = () => { try { return fs.readdirSync(CAP).filter(f => f.startsWith('req-')).length; } catch { return 0; } };
  // logEvent 是异步追加流 —— 轮询读当日 ndjson,容忍flush延迟。
  const logFile = path.join(EHOME, 'logs', 'workbench-' + new Date().toISOString().slice(0, 10) + '.ndjson');
  const waitLog = async (pred, ms) => {
    const deadline = Date.now() + (ms || 4000);
    while (Date.now() < deadline) {
      let lines = []; try { lines = fs.readFileSync(logFile, 'utf8').split(/\r?\n/).filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { /* not yet */ }
      const hit = lines.filter(pred);
      if (hit.length) return hit;
      await sleep(200);
    }
    return [];
  };
  const cleanup = async () => { kill(wb); kill(fake); await sleep(300); fs.rmSync(EHOME, { recursive: true, force: true }); };
  return { EHOME, WB_PORT, CAP, readCap, capCount, waitLog, cleanup, healthy: !!h };
}
// 逐字节比较的两个回合由同一台服务先后回答,中间像用户那样在设置里改开关。各起一台时,两台各自看一眼这台电脑(git / rg 在不在),
// 忙的时候两眼看到的偶尔不同,那时红的不是开关。
async function setSwitches(stack, flags) {
  const saved = await postJson(stack.WB_PORT, '/api/config', flags, { 'x-wcw-token': await tokenFor(stack.WB_PORT) });
  return saved?.body?.ok === true && Object.entries(flags).every(([key, value]) => saved.body.config?.[key] === value);
}
// 捕获请求里 role:'tool' 消息的文本合集。
function toolContents(body) {
  return (((body && body.messages) || []).filter(m => m && m.role === 'tool').map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '')));
}
// 逐字节等价比较前归一化已知易变字段(powershell_run 结果的 elapsedMs 是墙钟,两次运行必然不同)。
// 61-A3:user 消息落历史时带一行本地时间(分钟粒度)—— 两个栈的请求恰好跨过分钟边界就不再逐字节相同(CI 实测偶发红),一并归一。
function normalizeCapText(raw) {
  return String(raw || '').replace(/elapsedMs(\\{0,2}")?:\s*\d+/g, 'elapsedMs$1:0')
    .replace(/\[(本条消息发送于|Message sent) \d{4}-\d{2}-\d{2} \d{2}:\d{2} [^\]]*\]/g, '[$1 <turn-time>]');
}

(async () => {
  // ═══ [U] 开关三态 / 阈值钳位 / 决策纯函数 ═══
  console.log('── [U] #13a/13a-t 开关与决策白盒契约 ──');
  ok(srv.budgetGuardEnabled(srv.defaultConfig()) === false, 'U1 默认配置预算保护关闭(106 逐项取证纪律)');
  ok(srv.budgetGuardEnabled({ runtimeBudgetGuardV1: true }) === false, 'U2 开关开但预算 0 → 不把门(空转安全)');
  ok(srv.budgetGuardEnabled({ runtimeBudgetGuardV1: true, budgetGuardTurnTokensV1: 50000 }) === true, 'U3 开关开+预算 >0 → 生效');
  ok(srv.budgetGuardEnabled(srv.normalizeConfig({ runtimeBudgetGuardV1: 'true', budgetGuardTurnTokensV1: 5000 }).config) === false, 'U4 字符串 "true" 洗回 false(严格布尔)');
  ok(srv.budgetGuardTurnTokens({ budgetGuardTurnTokensV1: -5 }) === 0 && srv.budgetGuardTurnTokens({ budgetGuardTurnTokensV1: 99999999 }) === 10000000 && srv.budgetGuardTurnTokens({ budgetGuardTurnTokensV1: 'x' }) === 0, 'U5 预算钳位 [0,10000000],坏值落 0(关门不放宽)');
  ok(srv.budgetGuardWarnRatio({ budgetGuardWarnRatioV1: 'x' }) === 0.8 && srv.budgetGuardWarnRatio({ budgetGuardWarnRatioV1: 2 }) === 0.99 && srv.budgetGuardWarnRatio({ budgetGuardWarnRatioV1: 0.05 }) === 0.1, 'U6 预警比例钳位 [0.1,0.99],缺省 0.8');
  ok(srv.budgetGuardDecision(0, 50, 100, 0.8) === 'ok', 'U7a 决策:远未触线 → ok');
  ok(srv.budgetGuardDecision(80, 10, 100, 0.8) === 'warn', 'U7b 决策:spent 过 80% 且还装得下下一调用 → warn');
  ok(srv.budgetGuardDecision(95, 10, 100, 0.8) === 'trip', 'U7c 决策:spent+reserve 超预算 → trip(预留在途)');
  ok(srv.budgetGuardDecision(0, 101, 100, 0.8) === 'trip', 'U7d 决策:单次调用估算即超预算 → trip(首发即停)');
  ok(srv.budgetGuardDecision(95, 6, 100, 0.8) === 'trip', 'U7e 决策:trip 优先于 warn(触顶即最强预警)');
  ok(srv.budgetGuardDecision(99999, 99999, 0, 0.8) === 'ok', 'U7f 决策:预算 0 → 恒 ok(不开门)');
  ok(srv.toolTimeBudgetEnabled(srv.defaultConfig()) === false && srv.toolTimeBudgetShadowEnabled(srv.defaultConfig()) === false, 'U8 13a-t 双开关默认关闭');
  ok(srv.toolTimeBudgetEnabled({ runtimeToolTimeBudgetV1: true }) === true && srv.toolTimeBudgetShadowEnabled({ runtimeToolTimeBudgetShadowV1: true }) === true, 'U9 13a-t 显式 true 各自生效');
  const cfgStr = srv.normalizeConfig({ runtimeToolTimeBudgetV1: 'true', runtimeToolTimeBudgetShadowV1: 'true' }).config;
  ok(srv.toolTimeBudgetEnabled(cfgStr) === false && srv.toolTimeBudgetShadowEnabled(cfgStr) === false, 'U10 13a-t 字符串 "true" 洗回 false(严格布尔)');
  ok(srv.toolTimeBudgetWarnMs({ toolTimeBudgetWarnMsV1: 500 }) === 1000 && srv.toolTimeBudgetWarnMs({ toolTimeBudgetWarnMsV1: 99999999 }) === 3600000 && srv.toolTimeBudgetWarnMs({ toolTimeBudgetWarnMsV1: 'x' }) === 0, 'U11 warn 钳位 [1000,3600000],0/坏值关闭该级');
  ok(srv.toolTimeBudgetHardMs({ toolTimeBudgetHardMsV1: 100 }) === 5000 && srv.toolTimeBudgetHardMs({ toolTimeBudgetHardMsV1: 99999999 }) === 7200000, 'U12 hard 钳位 [5000,7200000]');
  ok(srv.toolByteBudgetShadowBytes({ toolByteBudgetShadowBytesV1: -1 }) === 0 && srv.toolByteBudgetShadowBytes({ toolByteBudgetShadowBytesV1: 5 }) === 5 && srv.toolByteBudgetShadowBytes({ toolByteBudgetShadowBytesV1: 'x' }) === 0, 'U13 字节计数阈值 0=不计数,坏值落 0');

  // ═══ [E-13a] 预算保护基础层集成 ═══
  console.log('── [E] #13a 触顶停新增 / 零触发等价 / 任务暂停恢复 ──');
  const SEQ_READ = JSON.stringify([{ name: 'file_read', args: { path: 'package.json' } }, { name: 'file_read', args: { path: 'README.md' } }]);
  { // A: 开关关基线 —— 两个 file_read 步骤完整跑完(3 次模型调用)。再在同一台服务上开开关、给大预算 → 逐字节一致,零预算事件。
    const A = await launchStack('a', {}, { FAKE_TOOL_SEQUENCE: SEQ_READ });
    ok(A.healthy, 'E0a workbench A listening on :' + A.WB_PORT);
    const bodies = (...ns) => ns.map(n => A.readCap(n)).filter(Boolean).map(c => normalizeCapText(JSON.stringify(c)));
    try {
      ok(await setSwitches(A, { runtimeBudgetGuardV1: false, budgetGuardTurnTokensV1: 0 }), 'E0a2 开关明确关着');
      const ev = await postStream(A.WB_PORT, { message: '读两个文件' });
      ok(A.capCount() === 3 && !!(ev.find(e => e.type === 'result') || {}).ok, 'E1 开关关基线:3 次模型调用跑完整个工具序列');
      const base = bodies(1, 2, 3);
      ok(base.length === 3, 'E2 基线三次请求体均已捕获');
      ok(await setSwitches(A, { runtimeBudgetGuardV1: true, budgetGuardTurnTokensV1: 10000000 }), 'E0b 同一台服务:开关已开');
      const ev2 = await postStream(A.WB_PORT, { message: '读两个文件' });
      ok(A.capCount() === 6 && !!(ev2.find(e => e.type === 'result') || {}).ok, 'E3 开关开+大预算:3 次调用跑完(零触发)');
      ok(base.length === 3 && JSON.stringify(bodies(4, 5, 6)) === JSON.stringify(base), 'E4 零触发路径请求体与开关关逐字节一致');
      ok(!ev2.some(e => e.type === 'budget_guard'), 'E5 零触发路径无 budget_guard 事件');
    } catch (e) { console.log('ERROR ' + (e && e.stack || e)); failures++; }
    finally { await A.cleanup(); }
  }
  { // C: 开关开+预算 60(小于首次调用估算)→ 首发即停:0 次模型调用 + note + tripped 事件。
    const C = await launchStack('c', { runtimeBudgetGuardV1: true, budgetGuardTurnTokensV1: 60 }, {});
    ok(C.healthy, 'E0c workbench C listening on :' + C.WB_PORT);
    try {
      const ev = await postStream(C.WB_PORT, { message: '你好' });
      ok(C.capCount() === 0, 'E6 触顶:0 次模型调用发出(停止新增调用)');
      const trip = ev.find(e => e.type === 'budget_guard' && e.state === 'tripped');
      ok(!!trip && trip.axis === 'turn_tokens' && trip.spent === 0 && trip.budget === 60, 'E7 budget_guard tripped 事件口径正确(spent/reserve/budget)');
      const note = ev.filter(e => e.type === 'assistant_delta').map(e => e.text || '').join('');
      ok(trip?.reserveEstimate > 60 && !note.includes('预算保护') && !note.includes('budgetGuardTurnTokensV1'), 'E8 预计超限只发结构化通知');
      const sid = ev.find(e => e.type === 'session')?.session?.id;
      const saved = await getJson(C.WB_PORT, '/api/sessions/' + encodeURIComponent(sid), { 'x-wcw-token': await tokenFor(C.WB_PORT) });
      const guard = saved?.session?.messages.at(-1)?.budgetGuard;
      ok(guard?.spent === 0 && guard.budget === 60 && guard.reserveEstimate === trip?.reserveEstimate, 'E8b 重新打开仍能看到预算和估算');
      ok(!!(ev.find(e => e.type === 'result') || {}).ok, 'E9 回合正常结束(历史完整,可发消息续跑)');
      // 定时任务记账(13s schedulerTurnOutcome):停在最终回答之前,与工具调用上限同一类 —— 带 incompleteReason,不记成功;
      // 一次工具都没跑,不带 effectsApplied(记 failed 而不是「可能已经执行」)。修前不带原因,定时任务照样记 succeeded。
      const resC = ev.find(e => e.type === 'result') || {};
      ok(resC.incompleteReason === 'budget_guard' && resC.effectsApplied === undefined, 'E9b 触顶的回合带 incompleteReason:budget_guard、无 effectsApplied(实得 ' + JSON.stringify({ incompleteReason: resC.incompleteReason, effectsApplied: resC.effectsApplied }) + ')');
      const logs = await C.waitLog(l => l.kind === 'budget_guard_trip', 3000);
      ok(logs.length === 1 && logs[0].budget === 60, 'E10 触顶落脱敏审计账(恰好一条)');
      const sid = ev.find(e => e.type === 'session')?.session?.id;
      ok(sid && trip?.reserveEstimate > 60 && logs[0]?.sessionId === sid && logs[0].reserveEstimate === trip.reserveEstimate
        && note.includes(String(trip.reserveEstimate)) && note.includes('发消息继续'), 'E10a 首发被拦时提示、事件和审计记录的估算一致');
      ok(await setSwitches(C, { budgetGuardTurnTokensV1: 10000000 }), 'E10b 调高回合预算');
      const next = sid && await postStream(C.WB_PORT, { sessionId: sid, message: '继续' });
      ok(next && next.some(e => e.type === 'result' && e.ok && !e.incompleteReason) && C.capCount() > 0, 'E10c 在原线程发消息后重新调用模型并正常结束');
    } catch (e) { console.log('ERROR ' + (e && e.stack || e)); failures++; }
    finally { await C.cleanup(); }
  }
  { // D: until-done 任务触顶 → 降 supervised(暂停,非报错),驱动器不再续跑;用户可恢复。
    const D = await launchStack('d', { runtimeBudgetGuardV1: true, budgetGuardTurnTokensV1: 60 }, {});
    ok(D.healthy, 'E0d workbench D listening on :' + D.WB_PORT);
    try {
      const token = await tokenFor(D.WB_PORT);
      const hdr = { 'x-wcw-token': token };
      const ev1 = await postStream(D.WB_PORT, { message: '准备开工' });
      const sid = (ev1.find(e => e.type === 'session') || {}).session?.id;
      ok(!!sid, 'E11 拿到 session id');
      const started = sid ? await postJson(D.WB_PORT, '/api/mission', { sessionId: sid, action: 'start', mission: { goal: '验证预算暂停', milestones: [{ id: 'm1', desc: '推进一件事' }] }, autoMode: 'until-done' }, hdr) : null;
      ok(!!started && started.body && started.body.ok === true && started.body.mission && started.body.mission.autoMode === 'until-done', 'E12 until-done 任务账本已建立');
      const before = D.capCount();
      const ev2 = await postStream(D.WB_PORT, { sessionId: sid, message: '继续推进' });
      ok(ev2.some(e => e.type === 'mission' && e.state === 'budget_guard_paused'), 'E13 触顶后任务事件 budget_guard_paused(说明原因)');
      ok(ev2.some(e => e.state === 'budget_guard_paused' && e.reason === '回合 token 预算保护触发,已暂停自动推进,等待你的指示'), 'E13a 暂停事件保留原有原因');
      const m1 = await getJson(D.WB_PORT, '/api/mission?sessionId=' + encodeURIComponent(sid), hdr);
      ok(m1 && m1.mission && m1.mission.autoMode === 'supervised', 'E14 触顶后 autoMode 降 supervised(暂停,进度保留,非报错)');
      ok(D.capCount() === before, 'E15 驱动器未再续跑撞墙(零新增模型调用)');
      const resumed = await postJson(D.WB_PORT, '/api/mission', { sessionId: sid, action: 'update', autoMode: 'until-done' }, hdr);
      const m2 = await getJson(D.WB_PORT, '/api/mission?sessionId=' + encodeURIComponent(sid), hdr);
      ok(!!resumed && resumed.body && resumed.body.ok === true && m2 && m2.mission && m2.mission.autoMode === 'until-done', 'E16 恢复路径:用户重设 until-done 生效(恢复状态正确)');
    } catch (e) { console.log('ERROR ' + (e && e.stack || e)); failures++; }
    finally { await D.cleanup(); }
  }

  // 注(2026-10 net-exec 第二轮):powershell_run 在没有 powershell.exe 的环境(Linux 云端)现在回 windows_only 信封,不再带
  // `spawn powershell.exe ENOENT` 的 stderr;E28 的「字节轴」计数在 Linux 上靠的正是那段 stderr,因此 Linux 多红一条 —— 有意的变更,Windows CI 照旧。
  // ═══ [E-13a-t] 长命令时间预算(真实 powershell_run)═══
  console.log('── [E] #13a-t dead-long-runner 硬终态 / shadow / 字节计数 / 零触发等价 ──');
  const WB_FAST = { WCW_TOOL_HEARTBEAT_MS: '300' };
  { // T0: 全关基线(快命令);再在同一台服务上开主动档+高阈值(零触发)→ 逐字节一致。
    const T0 = await launchStack('t0', {}, { FAKE_TOOL_SEQUENCE: JSON.stringify([{ name: 'powershell_run', args: { command: 'Write-Output hi' } }]) }, WB_FAST);
    ok(T0.healthy, 'E0e workbench T0 listening on :' + T0.WB_PORT);
    const bodies = (...ns) => ns.map(n => T0.readCap(n)).filter(Boolean).map(c => normalizeCapText(JSON.stringify(c)));
    try {
      ok(await setSwitches(T0, { runtimeToolTimeBudgetV1: false, toolTimeBudgetWarnMsV1: 30000, toolTimeBudgetHardMsV1: 60000 }), 'E0e2 开关明确关着');
      const ev = await postStream(T0.WB_PORT, { message: '跑个快命令' });
      ok(T0.capCount() === 2 && !!(ev.find(e => e.type === 'result') || {}).ok, 'E17 基线:快命令 2 次调用完成');
      const base = bodies(1, 2);
      ok(await setSwitches(T0, { runtimeToolTimeBudgetV1: true }), 'E0h 同一台服务:主动档已开');
      const ev2 = await postStream(T0.WB_PORT, { message: '跑个快命令' });
      ok(T0.capCount() === 4 && !!(ev2.find(e => e.type === 'result') || {}).ok, 'E29 主动档零触发:快命令正常完成');
      ok(base.length === 2 && JSON.stringify(bodies(3, 4)) === JSON.stringify(base), 'E30 零触发路径请求体与全关基线逐字节一致(elapsedMs 墙钟已归一化)');
      const logs = await T0.waitLog(l => l.kind === 'tool_time_budget' || l.kind === 'tool_byte_budget_shadow', 1500);
      if (logs.length !== 0) {
        // E31-only diagnostic: emit timing and a strict event-field whitelist, never raw tool output.
        const cap2 = T0.readCap(4);
        const toolElapsedMs = [];
        for (const message of Array.isArray(cap2 && cap2.messages) ? cap2.messages : []) {
          if (!message || message.role !== 'tool') continue;
          let result = message.content;
          if (typeof result === 'string') { try { result = JSON.parse(result); } catch { result = null; } }
          if (result && typeof result === 'object' && Number.isFinite(result.elapsedMs)) toolElapsedMs.push(result.elapsedMs);
        }
        const allowedKinds = new Set(['tool_time_budget', 'tool_byte_budget_shadow']);
        const allowedModes = new Set(['enforce', 'shadow']);
        const allowedStates = new Set(['soft_warning', 'hard_kill', 'would_soft_warning', 'would_hard_kill']);
        const safeEvents = logs.filter(l => l && allowedKinds.has(l.kind)).map(l => ({
          kind: l.kind,
          ...(allowedModes.has(l.mode) ? { mode: l.mode } : {}),
          ...(allowedStates.has(l.state) ? { state: l.state } : {}),
          ...(['warnMs', 'deadlineMs', 'elapsedMs'].reduce((out, key) => {
            if (Number.isFinite(l[key])) out[key] = l[key];
            return out;
          }, {})),
        }));
        console.error('[E31 diagnostic] ' + JSON.stringify({ toolResultElapsedMs: [...new Set(toolElapsedMs)], budgetEvents: safeEvents }));
      }
      ok(logs.length === 0, 'E31 零触发路径零预算日志(无误报)');
    } catch (e) { console.log('ERROR ' + (e && e.stack || e)); failures++; }
    finally { await T0.cleanup(); }
  }
  { // T1: 主动档 dead-long-runner —— 软警告 + 硬终态杀树 + 配对 tool_result 含原因 + 回合继续。
    const T1 = await launchStack('t1', { runtimeToolTimeBudgetV1: true, toolTimeBudgetWarnMsV1: 1000, toolTimeBudgetHardMsV1: 5000 }, { FAKE_TOOL_SEQUENCE: JSON.stringify([{ name: 'powershell_run', args: { command: 'Start-Sleep -Seconds 30' } }]) }, WB_FAST);
    ok(T1.healthy, 'E0f workbench T1 listening on :' + T1.WB_PORT);
    try {
      const t0 = Date.now();
      const ev = await postStream(T1.WB_PORT, { message: '跑个慢命令' });
      const wall = Date.now() - t0;
      // 墙钟上界豁免：防挂死宽界；硬终态 5000 ms，双负载实得 5587 ms，界 25000 ms（4.5 倍）；失败形态是等满命令自己的 30 s。
      ok(wall < 25000, 'E18 硬终态在 ~5s 杀树(墙钟 ' + wall + 'ms,远小于命令自身 30s)');
      ok(ev.some(e => e.type === 'tool_progress' && e.state === 'budget_soft'), 'E19 软警告 tool_progress(budget_soft)已发');
      ok(ev.some(e => e.type === 'tool_progress' && e.state === 'budget_hard'), 'E20 硬终态 tool_progress(budget_hard)已发');
      const cap2 = T1.readCap(2);
      const tools = cap2 ? toolContents(cap2).join('\n') : '';
      ok(!!cap2 && tools.includes('时间预算'), 'E21 配对 tool_result 含预算中断原因(回合继续,模型可见)');
      ok(tools.includes('budgetKilled') || tools.includes('timeBudgetInterrupted'), 'E22 tool_result 带预算中断标记(不冒称正常结束)');
      const logs = await T1.waitLog(l => l.kind === 'tool_time_budget' && l.state === 'hard_kill' && l.mode === 'enforce', 3000);
      ok(logs.length === 1 && logs[0].deadlineMs === 5000, 'E23 硬终态落脱敏审计账(deadline/工具名,不含命令正文)');
    } catch (e) { console.log('ERROR ' + (e && e.stack || e)); failures++; }
    finally { await T1.cleanup(); }
  }
  { // T2: shadow 档 —— 命令自然跑完(8s),只记「本应触发」;叠加字节轴计数。
    const T2 = await launchStack('t2', { runtimeToolTimeBudgetShadowV1: true, toolTimeBudgetWarnMsV1: 1000, toolTimeBudgetHardMsV1: 5000, toolByteBudgetShadowBytesV1: 10 }, { FAKE_TOOL_SEQUENCE: JSON.stringify([{ name: 'powershell_run', args: { command: "Start-Sleep -Seconds 8; Write-Output ('x'*50)" } }]) }, WB_FAST);
    ok(T2.healthy, 'E0g workbench T2 listening on :' + T2.WB_PORT);
    try {
      const t0 = Date.now();
      const ev = await postStream(T2.WB_PORT, { message: '跑个中等命令' });
      const wall = Date.now() - t0;
      ok(wall >= 7000, 'E24 shadow 不动作:命令自然跑完(墙钟 ' + wall + 'ms ≥ 8s 命令时长)');
      ok(!ev.some(e => e.type === 'tool_progress' && (e.state === 'budget_soft' || e.state === 'budget_hard')), 'E25 shadow 零用户面事件(零行为变化)');
      const cap2 = T2.readCap(2);
      const tools = cap2 ? toolContents(cap2).join('\n') : '';
      ok(!!cap2 && !tools.includes('budgetKilled') && !tools.includes('时间预算'), 'E26 shadow 的配对 tool_result 与正常完成无异');
      const wl = await T2.waitLog(l => l.kind === 'tool_time_budget' && l.mode === 'shadow' && l.state === 'would_hard_kill', 3000);
      const ws = await T2.waitLog(l => l.kind === 'tool_time_budget' && l.mode === 'shadow' && l.state === 'would_soft_warning', 1000);
      ok(wl.length === 1 && ws.length === 1, 'E27 shadow 落「本应软警告/本应硬杀」各一条(校准阈值用)');
      const bb = await T2.waitLog(l => l.kind === 'tool_byte_budget_shadow' && l.bytes > 10, 2000);
      ok(bb.length === 1 && bb[0].thresholdBytes === 10, 'E28 字节轴只计数:超阈值完成调用落一条计数事件(不改写结果)');
    } catch (e) { console.log('ERROR ' + (e && e.stack || e)); failures++; }
    finally { await T2.cleanup(); }
  }

  console.log(failures === 0 ? '\nBUDGET-GUARD E2E: ALL PASS' : '\nBUDGET-GUARD E2E: ' + failures + ' FAILURES');
  process.exit(failures === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
