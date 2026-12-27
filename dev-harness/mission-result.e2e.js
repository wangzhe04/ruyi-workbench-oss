require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
'use strict';
// E2E(第72波 EC-E 切片三):任务结果模型 + 不可逆操作正向账。
// 覆盖:
//  (a) provider 回合内 mission_update 全 done -> maybeFinalizeMission 盖 complete 章(09 接线);
//      同回合 powershell_run 进不可逆账(kind exec + detail),file_read 只读不记账;
//      snapshot.result 全字段(acceptance/unfinished/artifacts/changes/checkpoints/irreversible);
//      changes.commands 是数字(第70波 NaN bug 修复回归)。
//  (b) 再武装:update 加 pending 里程碑 -> 旧 complete 章清理(result=null);
//      stop -> 盖 stopped 章(unfinished 列出未完成里程碑);
//      update 把剩余标 done -> 路由路径盖 complete 章;重复 update 不重复盖章(finishedAt 稳定)。
//  (c) 旧会话诚实标注:第72波前回合(turnSummary 无 irreversible 字段)-> legacyCommands 单列,不混入新账。
//  (s) 静态锁:02 账/结果模型/盖章点,13 stop+update 接线,09 回合内接线,13d 快照字段。
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { getFreePort } = require('./free-port.js');
const { isDeepStrictEqual } = require('node:util');
const { readServerSource } = require('./src-reader');

const ROOT = path.resolve(__dirname, '..');
const WB = path.join(ROOT, 'ruyi-workbench');
const HOME = path.join(os.tmpdir(), 'wcw-mission-result-e2e');
const PROVIDER_PORT = await getFreePort(), WB_PORT = await getFreePort();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

function kill(c) { if (c && c.pid) { try { killOwnTree(c); } catch {} } }
function readToken() { try { return JSON.parse(fs.readFileSync(path.join(HOME, 'runtime.json'), 'utf8')).token || ''; } catch { return ''; } }
function requestJson(port, pathname, body, token) {
  return new Promise((resolve, reject) => {
    const raw = body == null ? '' : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method: body == null ? 'GET' : 'POST', headers: {
      ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}),
      ...(token ? { 'x-wcw-token': token } : {}),
    } }, res => { let t = ''; res.on('data', c => t += c); res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch {} resolve({ status: res.statusCode, json: j, text: t }); }); });
    req.on('error', reject); if (raw) req.write(raw); req.end();
  });
}
async function waitHealth(port) { // 117q:预算 60×100ms=6s 小于本机冷启动实测 4.6-6.3s,是「FAIL workbench up」假红的根(30 号文 P1-31)
  for (let i = 0; i < 300; i++) { const r = await requestJson(port, '/health', null).catch(() => null); if (r && r.status === 200) return true; await sleep(100); } return false; }
// 117q-P1-32:server.listen 在 13-http-router.js:1772 就让 /health 答 200,新 token 要到 :1775-1777 才生成 +
// 落盘 runtime.json —— waitHealth 返回不蕴含 token 已重写。重启点必须轮询到 readToken() 与旧值不同再用
// (token 每次 boot 都是新的 randomBytes(16),必然会变);预算与 waitHealth 同量级(300×100ms)。
async function waitTokenRotated(oldToken) {
  for (let i = 0; i < 300; i++) { const t = readToken(); if (t && t !== oldToken) return t; await sleep(100); } return readToken(); }
// 117q-P1-33:第一次启动没有「旧 token」可比(waitTokenRotated 是重启点专用)——/health 返回 200(13-http-router.js:1619)
// 不蕴含 runtime.json 已写好(要到 :1777 才落盘),判据只能是「非空」。预算与 waitHealth 同量级(300×100ms)。
async function waitToken() {
  for (let i = 0; i < 300; i++) { const t = readToken(); if (t) return t; await sleep(100); } return readToken(); }

function sse(res, obj) { res.write('data: ' + JSON.stringify(obj) + '\n\n'); }
function emitToolCall(res, id, callId, name, argsObj) {
  const args = JSON.stringify(argsObj);
  sse(res, { id, choices: [{ index: 0, delta: { role: 'assistant', content: null, tool_calls: [{ index: 0, id: callId, type: 'function', function: { name, arguments: '' } }] }, finish_reason: null }] });
  sse(res, { id, choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: args } }] }, finish_reason: null }] });
  sse(res, { id, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
  res.write('data: [DONE]\n\n'); res.end();
}
function emitText(res, id, text) {
  sse(res, { id, choices: [{ index: 0, delta: { role: 'assistant' }, finish_reason: null }] });
  sse(res, { id, choices: [{ index: 0, delta: { content: text }, finish_reason: null }] });
  sse(res, { id, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
  res.write('data: [DONE]\n\n'); res.end();
}
function startProvider() {
  const server = http.createServer(async (req, res) => {
    if (req.url === '/health' || (req.url || '').includes('/v1/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"fake-model"}]}'); }
    if (!(req.url || '').includes('/chat/completions')) { res.writeHead(404); return res.end(); }
    let raw = ''; for await (const chunk of req) raw += chunk;
    let parsed = {}; try { parsed = JSON.parse(raw); } catch {}
    const id = 'chatcmpl-mr';
    const msgs = Array.isArray(parsed.messages) ? parsed.messages : [];
    const done = msgs.filter(m => m && m.role === 'tool').length;
    const userTurns = msgs.filter(m => m && m.role === 'user').length;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    if (userTurns > 1) {
      const followup = raw.match(/\[(accept_followup_[a-f0-9]+)\]/i);
      if (done === 4 && followup) return emitToolCall(res, id, 'call_followup', 'mission_update', { milestones: [{ id: followup[1], status: 'done', evidence: '第二回合验收通过' }] });
      return emitText(res, id, '第二回合最新交付');
    }
    if (done === 0) return emitToolCall(res, id, 'call_m1', 'mission_update', { milestones: [{ id: 'm1', status: 'done', evidence: '第一步完成' }] });
    if (done === 1) return emitToolCall(res, id, 'call_m2', 'mission_update', { milestones: [{ id: 'm2', status: 'done', evidence: '第二步完成' }] });
    if (done === 2) return emitToolCall(res, id, 'call_cmd', 'powershell_run', { command: 'echo seventy-two' });
    if (done === 3) return emitToolCall(res, id, 'call_rd', 'file_read', { path: 'package.json' });
    return emitText(res, id, '全部完成');
  });
  return new Promise(resolve => server.listen(PROVIDER_PORT, '127.0.0.1', () => resolve(server)));
}
function streamChat(body, token) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(body); const events = []; let buf = '';
    const req = http.request({ host: '127.0.0.1', port: WB_PORT, path: '/api/chat/stream', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), 'x-wcw-token': token } }, res => {
      res.on('data', c => { buf += c; let nl; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (!line.trim()) continue; try { events.push(JSON.parse(line)); } catch {} } });
      res.on('end', () => resolve(events));
    });
    req.on('error', reject); req.write(raw); req.end();
  });
}
function spawnWb() {
  return cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env: { ...process.env, RUYI_HOME: HOME, HOME, USERPROFILE: HOME }, windowsHide: true });
}

(async () => {
  const src = readServerSource();
  fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 7, activeProvider: 'fake', engineMode: 'interactive', permissionMode: 'bypass', includeWorkbenchMcp: true,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: `http://127.0.0.1:${PROVIDER_PORT}`, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }],
  }), 'utf8');
  const provider = await startProvider();
  let wb = spawnWb(); wb.stderr.on('data', d => String(d).trim() && console.error('[wb!] ' + String(d).trim()));

  try {
    ok(await waitHealth(WB_PORT), 'workbench up');
    // 117q-P1-33:见 waitToken 头注——单次 readToken() 可能在 runtime.json 落盘前抢跑,读到空串。
    let token = await waitToken(); ok(!!token, 'runtime token available');

    const legacyCreated = await requestJson(WB_PORT, '/api/sessions', { title: 'legacy-acceptance-copy' }, token);
    const legacySid = legacyCreated.json && legacyCreated.json.session && legacyCreated.json.session.id;
    await requestJson(WB_PORT, '/api/mission', { action: 'start', sessionId: legacySid, token, mission: {
      goal: '帮我分析一下这周美股的走势',
      milestones: [
        { id: 'delivery', desc: '帮我分析一下这周美股的走势', status: 'pending' },
        { id: 'followup_deadbeef', desc: '再帮我看看A股的呢', status: 'pending' },
      ],
    } }, token);
    const legacyDetail = await requestJson(WB_PORT, '/api/missions/' + legacySid, null, token);
    const legacyItems = legacyDetail.json && legacyDetail.json.snapshot && legacyDetail.json.snapshot.acceptance.items;
    ok(Array.isArray(legacyItems) && legacyItems.every(item => !/帮我.*股/.test(String(item.desc || ''))), 'legacy delivery/followup 摘要加载时迁移为验收标准');

    // ============ (a) 回合内全 done -> complete 章 + 不可逆账 ============
    const created = await requestJson(WB_PORT, '/api/sessions', { title: 'mission-result-a' }, token);
    const sid = created.json && created.json.session && created.json.session.id;
    ok(!!sid, '(a) 会话已建');
    const started = await requestJson(WB_PORT, '/api/mission', { action: 'start', sessionId: sid, token, mission: { goal: '结果模型测试', milestones: [{ id: 'm1', desc: '第一步' }, { id: 'm2', desc: '第二步' }] } }, token);
    ok(started.status === 200 && started.json && started.json.ok === true, '(a) mission start(trusted)');

    const events = await streamChat({ sessionId: sid, message: '把两个里程碑做掉,跑条命令,再读个文件' }, token);
    const tsEvt = events.find(e => e.type === 'turn_summary');
    const tsIv = (tsEvt && Array.isArray(tsEvt.irreversible)) ? tsEvt.irreversible : [];
    ok(!!tsEvt && Array.isArray(tsEvt.irreversible), '(a) turn_summary 事件带 irreversible 账');
    const desktop = ['ui_invoke', 'ocr_click', 'vision_click'].map(tool => ({ name: 'desktop__' + tool }));
    process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = HOME;
    const ledger = require('../ruyi-workbench/app/server.js').buildTurnSummary(1, desktop, 'openai', []).irreversible;
    ok(ledger.length === desktop.length && ledger.every(row => row.kind === 'desktop'), '桌面控件、文字和图像点击都进不可逆账');
    ok(tsIv.length === 1 && tsIv[0].name === 'powershell_run' && tsIv[0].kind === 'exec' && /seventy-two/.test(tsIv[0].detail), '(a) powershell_run 入账(exec + detail)');
    ok(!tsIv.some(iv => iv.name === 'file_read'), '(a) file_read 只读不记账');

    // 等回合收尾 save 落盘,再读快照
    let snap = null;
    for (let i = 0; i < 60 && !snap; i++) {
      const det = await requestJson(WB_PORT, '/api/missions/' + sid, null, token);
      if (det.json && det.json.snapshot && det.json.snapshot.result && det.json.snapshot.result.status === 'complete') snap = det.json.snapshot;
      else await sleep(150);
    }
    ok(!!snap, '(a) snapshot.result 已盖章(complete)');
    const res = snap && snap.result;
    ok(res && res.how === 'update' && !!res.finishedAt, '(a) 盖章来源 how=update + finishedAt');
    ok(res && res.acceptance && res.acceptance.total === 2 && res.acceptance.done === 2, '(a) 验收状态 2/2 done');
    ok(res && Array.isArray(res.unfinished) && res.unfinished.length === 0, '(a) 未完成项为空');
    ok(res && res.irreversible && res.irreversible.total === 1 && res.irreversible.byKind && res.irreversible.byKind.exec === 1, '(a) 结果内不可逆账 total=1(exec)');
    ok(res && res.checkpoints && typeof res.checkpoints.rollbackAvailable === 'boolean', '(a) 真实回滚能力引用(checkpoints)');
    ok(snap && typeof snap.changes.commands === 'number' && snap.changes.commands === 1, '(a) changes.commands 是数字=1(第70波 NaN bug 修复回归)');
    ok(snap && snap.irreversible && snap.irreversible.total === 1 && snap.irreversible.legacyCommands === 0, '(a) 快照级不可逆账(活投影)total=1 legacy=0');
    ok(res && typeof res.deliverableText === 'string' && res.deliverableText.includes('全部完成'), '(a) result.deliverableText 含最后 assistant 正文(不依赖 SSE 流时序)');
    ok(snap && Array.isArray(snap.resultHistory) && snap.resultHistory.length === 0, '(a) 首次盖章 resultHistory 为空');

    // 追加回合必须用本轮 assistant 正文重建主 result；第一轮只进入 resultHistory。
    const next = await requestJson(WB_PORT, '/api/missions/' + sid + '/control', { action: 'next_turn', prompt: '追加第二回合验证' }, token);
    ok(next.status === 200 && next.json && next.json.requiresTurn === true, '(a2) complete 任务可追加第二回合');
    await streamChat({ sessionId: sid, message: '追加第二回合验证' }, token);
    let second = null;
    for (let i = 0; i < 60 && !second; i++) {
      const det = await requestJson(WB_PORT, '/api/missions/' + sid, null, token);
      const candidate = det.json && det.json.snapshot;
      if (candidate && candidate.result && String(candidate.result.deliverableText || '').includes('第二回合最新交付')) second = candidate;
      else await sleep(150);
    }
    ok(second && second.result.deliverableText.includes('第二回合最新交付'), '(a2) 第二回合完成后主交付正文来自第二回合');
    ok(second && second.resultHistory.some(item => String(item && item.deliverableText || '').includes('全部完成')), '(a2) 第一回合交付仅保留在历史验收记录');

    // ============ (b) 再武装清章 + stop 盖章 + 路由路径 complete + 不重复盖章 ============
    const rearm = await requestJson(WB_PORT, '/api/mission', { action: 'update', sessionId: sid, token, patch: { milestones: [{ id: 'm3', desc: '追加第三步', status: 'pending' }] } }, token);
    ok(rearm.status === 200 && rearm.json && rearm.json.mission && rearm.json.mission.result == null, '(b) 再武装(加 pending 里程碑)-> 旧 complete 章清理');

    const stopped = await requestJson(WB_PORT, '/api/mission', { action: 'stop', sessionId: sid, token }, token);
    const sres = stopped.json && stopped.json.mission && stopped.json.mission.result;
    ok(!!sres && sres.status === 'stopped' && sres.how === 'stop', '(b) stop -> 盖 stopped 章');
    ok(!!sres && sres.unfinished.some(u => u.id === 'm3' && u.status === 'pending'), '(b) stopped 章列出未完成项(m3 pending)');
    ok(!!sres && sres.acceptance.done === 3 && sres.acceptance.total === 4, '(b) stopped 章验收 3/4');

    const fin = await requestJson(WB_PORT, '/api/mission', { action: 'update', sessionId: sid, token, patch: { milestones: [{ id: 'm3', status: 'done', evidence: '补完' }] } }, token);
    const fres = fin.json && fin.json.mission && fin.json.mission.result;
    ok(!!fres && fres.status === 'complete' && fres.how === 'update', '(b) 剩余标 done -> 路由路径盖 complete 章');
    ok(!!fres && fres.acceptance.done === 4, '(b) complete 章验收 4/4');
    const stamp1 = fres && fres.finishedAt;
    const again = await requestJson(WB_PORT, '/api/mission', { action: 'update', sessionId: sid, token, patch: { milestones: [{ id: 'm3', status: 'done', evidence: '重复更新' }] } }, token);
    ok(again.json && again.json.mission && again.json.mission.result && again.json.mission.result.finishedAt === stamp1, '(b) 重复 update 不重复盖章(finishedAt 稳定)');

    // 历史轮次验收报告留存:resultHistory 不丢旧轮次(rearm 归档 complete@2/2,盖新 complete 前归档 stopped)。
    const detB = await requestJson(WB_PORT, '/api/missions/' + sid, null, token);
    const histB = detB.json && detB.json.snapshot && detB.json.snapshot.resultHistory;
    ok(Array.isArray(histB) && histB.length === 3, '(b) resultHistory 留存追加回合前后与 stopped 旧章');
    ok(histB && histB[0] && histB[0].status === 'complete' && histB[0].acceptance && histB[0].acceptance.done === 2, '(b) 历史首条 = 旧 complete@2/2');
    ok(histB && histB[histB.length - 1] && histB[histB.length - 1].status === 'stopped', '(b) 历史末条 = stopped 章');
    ok(histB && typeof histB[0].deliverableText === 'string', '(b) 历史轮次带 deliverableText(归档保留完整正文,支持应用内全文阅读)');
    ok(fres && typeof fres.deliverableText === 'string' && fres.deliverableText.includes('第二回合最新交付'), '(b) 新 complete 章保持最新回合 deliverableText');

    // ============ (c) 旧会话诚实标注(legacyCommands)============
    const tokenBeforeC = token; // 117q-P1-32:重启前留旧值,供下面等 token 真的换过再用
    kill(wb); await sleep(500);
    const headPath = path.join(HOME, 'sessions', sid + '.json');
    const head = JSON.parse(fs.readFileSync(headPath, 'utf8'));
    const legacyMsg = { role: 'assistant', content: '旧回合', ts: new Date().toISOString(), turnSummary: { turnSeq: 0, filesChanged: [], commands: 2, artifacts: [] } }; // 第72波前形状:无 irreversible 字段
    fs.appendFileSync(path.join(HOME, 'sessions', sid + '.messages.ndjson'), JSON.stringify(legacyMsg) + '\n', 'utf8');
    head.messageCount = (Number(head.messageCount) || 0) + 1;
    fs.writeFileSync(headPath, JSON.stringify(head), 'utf8');
    wb = spawnWb(); wb.stderr.on('data', d => String(d).trim() && console.error('[wb2!] ' + String(d).trim()));
    ok(await waitHealth(WB_PORT), '(c) workbench 重启 up');
    // 117q-P1-32:waitHealth 只证明 listen 已起来,不证明新 token 已落盘——轮询等 readToken() 与重启前的
    // 旧值不同,不然带旧 token 的后续请求会全数 403。
    token = await waitTokenRotated(tokenBeforeC);
    ok(!!token && token !== tokenBeforeC, '(c) 重启后重读 token 已轮换(新增断言,117q-P1-32)');
    const det2 = await requestJson(WB_PORT, '/api/missions/' + sid, null, token);
    const reloaded = await requestJson(WB_PORT, '/api/sessions/' + sid, null, token);
    const persisted = reloaded.json?.session?.messages?.find(message =>
      message.role === 'assistant' && message.turnSummary?.turnSeq === tsEvt?.turnSeq)?.turnSummary;
    ok(reloaded.status === 200 && tsIv.length === 1 && persisted?.commands === 1
      && Array.isArray(persisted.filesChanged) && Array.isArray(persisted.artifacts)
      && isDeepStrictEqual(persisted.irreversible, tsIv), '(c) 重启后原回合保留命令、文件、产物和与流事件一致的不可逆操作账');
    const iv2 = det2.json && det2.json.snapshot && det2.json.snapshot.irreversible;
    ok(!!iv2 && iv2.legacyCommands === 2, '(c) 旧回合 commands=2 单列 legacyCommands(不混入新账)');
    ok(!!iv2 && iv2.total === 1, '(c) 新账 total 仍为 1(旧计数不污染明细)');
    ok(!!(det2.json.snapshot.result) && det2.json.snapshot.result.status === 'complete' && det2.json.snapshot.result.acceptance.done === 4, '(c) 重启后 complete 章仍在(持久化)');

    // ============ (s) 静态锁 ============
    console.log('\n── [s] 静态锁 ──');
    ok(/IRREVERSIBLE_NATIVE_KIND = \{/.test(src) && /CLAUDE_IRREVERSIBLE_KIND = \{/.test(src), 's 02 不可逆账分类表(内建+claude)');
    ok(/function irreversibleToolKind\(name\)/.test(src) && /irreversible\.push\(\{ kind, name/.test(src), 's 02 buildTurnSummary 记账');
    ok(/function foldTurnSummaries\(session\)/.test(src) && /legacyCommands/.test(src), 's 02 foldTurnSummaries 单一折叠 + legacyCommands');
    ok(/async function buildMissionResult\(session, opts\)/.test(src) && /rollbackAvailable/.test(src), 's 02 buildMissionResult(含真实回滚引用)');
    ok(/async function maybeFinalizeMission\(session, how\)/.test(src), 's 02 maybeFinalizeMission 盖章/清章');
    ok(/result: \(p\.result && typeof p\.result === 'object'\) \? p\.result : null,/.test(src), 's 02 normalizeMission 深拷携带 result');
    ok(/const result = await missionControlCommand\(sessionId, 'stop'\)/.test(src) && /mission\.result = await buildMissionResult\(session, \{ status: 'stopped', how: 'stop' \}\)/.test(src), 's 13 stop 复用整单控制核心盖 stopped 章');
    // 128b:check／update 的落盘改走 mutateSession,盖章落在新读的那份副本(fresh)上 —— 接线本身不变。
    ok(/await maybeFinalizeMission\((?:session|fresh), 'check'\)/.test(src) && /await maybeFinalizeMission\((?:session|fresh), 'update'\)/.test(src), 's 13 check/update 接线盖章');
    ok(/Object\.defineProperty\(session, '__missionFinalizeHow'/.test(src) && /finalizeMissionAfterTurn\(session, how\)/.test(src), 's 09 回合内 mission_update 推迟盖章 + 收尾 finalize(含本回合交付)');
    // 收尾只有一份(10b):落盘前先把磁盘账本合并进来,再盖章 —— 反过来的话章会被合并连同 mission 整份换掉。
    // 行为由 unit/turn-end.test.js 在三个引擎上钉;这里只钉先后。
    const end = src.slice(src.indexOf('async function finish(turn) {'));
    const mergeAt = end.indexOf('await readChanges(session, turn.ownTodos);'), stampAt = end.indexOf('await finalizeMissionAfterTurn(session, how)');
    ok(mergeAt > 0 && stampAt > mergeAt && /mergeMissionBeforeSave\(session, disk\);/.test(src),
      's 收尾先落盘前合并、再盖当前轮 result 章（不沿用上一轮交付，也不被合并盖掉）');
    ok(/result: \(session\.mission && session\.mission\.result\) \|\| null,/.test(src), 's 13d 快照带 result');
    ok(/const fold = foldTurnSummaries\(session\);/.test(src), 's 13d 折叠走 foldTurnSummaries(NaN bug 修复)');
    ok(/function archiveMissionResult\(mission\)/.test(src), 's 02 archiveMissionResult 归档旧 result');
    ok(/resultHistory: Array\.isArray\(p\.resultHistory\) \? p\.resultHistory\.slice\(-10\) : \[\],/.test(src), 's 02 normalizeMission 深拷携带 resultHistory');
    ok(/deliverableText = msg\.content\.slice\(0, 16000\)/.test(src), 's 02 buildMissionResult 取最后 assistant content 作 deliverableText');
    ok(/function followupAcceptanceCriterion\(prompt, followup = true\)/.test(src) && !/desc: prompt\.slice\(0, MISSION_MAX_TEXT\)/.test(src), 's 02 追加回合建立验收标准，不把用户提示原文重复为验收项');
    ok(/id === 'delivery' && rawDesc\.trim\(\) === goal\.trim\(\)/.test(src) && /\^followup_/.test(src), 's 02 旧 delivery/followup 摘要项加载时迁移为验收式表述');
    ok(/resultHistory: Array\.isArray\(session\.mission && session\.mission\.resultHistory\) \? session\.mission\.resultHistory : \[\],/.test(src), 's 13d 快照带 resultHistory');
    ok(/archiveMissionResult\(mission\);/.test(src) && /archiveMissionResult\(m\);/.test(src), 's 02 stop/retry/next_turn/rollback + 再武装 前归档旧 result');
    // 第97波:历史轮次验收报告全文 —— 归档不再裁 deliverableText(slice(0, 2000) 移除)。
    ok(!/deliverableText\.length > 2000\) \{\s*archived\.deliverableText = archived\.deliverableText\.slice\(0, 2000\)/.test(src), 's 02 archiveMissionResult 不再裁 2000(保留完整正文)');
    // 121-K1(34 号文 §8.1):第97波那 7 条【交办台收工页】的前端锁(requiresTurn 不跳壳、历史行应用内
    // 全文阅读层、推进按钮禁用条件、展开状态跨轮询保留、空 deliverableText 不出死按钮、草稿清空,
    // 以及 app.js 里 runPreviewMissionControlTurn 那条 await)随交办台一起退役 —— 它们钉的 DOM 与
    // 函数都已不存在。服务端那一侧(本文件上下文全部 src 断言)一条没动,「归档保留完整正文」这件
    // 用户可见的事仍由上面那条与真回合跑出来的 resultHistory 断言钉着。
    ok(/reg\.session\.mission\.result = session\.mission && session\.mission\.result \|\| null;/.test(src), 's 13 update 分支把磁盘权威 result 同步回活回合(防回合收尾覆盖丢失新章)');
    ok(/reg\.session\.mission\.resultHistory = Array\.isArray\(session\.mission && session\.mission\.resultHistory\) \? session\.mission\.resultHistory\.slice\(-10\) : \[\]\;/.test(src), 's 13 update 分支把磁盘权威 resultHistory 同步回活回合');
    ok(/if \(await maybeFinalizeMission\(session, 'driver'\)\)/.test(src), 's 10 驱动器机器验收全 done 补盖 complete 章(收工卡有验收报告)');

  } finally {
    kill(wb); await new Promise(r => provider.close(r));
    await sleep(200); fs.rmSync(HOME, { recursive: true, force: true });
  }
  console.log('\nMISSION RESULT E2E: ' + (fail ? `FAIL (${fail})` : 'ALL PASS'));
  process.exitCode = fail ? 1 : 0;
})().catch(err => { console.error(err.stack || err); process.exitCode = 1; });
})();
