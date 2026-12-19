'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
// Regression: an in-chat multi-agent tool call keeps its parent turn alive both while a child provider is
// actively streaming and during a quiet workflow window. Quiet workflow heartbeats must not mask the DAG's
// own idle watchdog: the wedged node is still aborted and its failed workflow result returns to the parent.
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');

const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const HOME = path.join(os.tmpdir(), 'ruyi-agent-parent-heartbeat');
const FP = 9167, WP = 9168, IDLE_MS = 3000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t = createRunner('AGENT PARENT HEARTBEAT');
const { ok } = t;
const FRAME_ID = { id: 'chatcmpl-heartbeat' };
const SILENT_TEAM_SENTINEL = 'SILENT_TEAM_RUN_7Q';
const parentDispatches = []; // which child task each parent orchestrate_agents call handed out (fixture self-check)
// 脚本化假 provider(lib/fake-openai-provider)。端口字面量 FP 留在本件里 —— 端口审计只扫 *.e2e.js。
function handleChat(req) {
  const messages = req.messages;
  const sys = String((messages.find(m => m && m.role === 'system') || {}).content || '');
  const users = messages.filter(m => m && m.role === 'user').map(m => String(m.content || '')).join('\n');
  req.open();
  if (sys.includes('你是子任务执行体')) {
    if (users.includes('HANG_NODE')) return undefined; // real silence: both watchdogs must remain effective
    let n = 0;
    const timer = setInterval(() => {
      n++;
      req.sse({ id: 'chatcmpl-heartbeat', choices: [{ index: 0, delta: { content: `chunk-${n} ` }, finish_reason: null }] });
      if (n === 9) { clearInterval(timer); req.sse({ id: 'chatcmpl-heartbeat', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }); req.end(); }
    }, 700); // >5s total, crossing the parent's watchdog tick while bytes keep arriving
    // IncomingMessage `close` also fires after a normally consumed request body; only the response lifecycle
    // tells us the streaming client has actually gone away.
    req.res.on('close', () => clearInterval(timer));
    return undefined;
  }
  const hasToolResult = messages.some(m => m && m.role === 'tool' && m.tool_call_id === 'call_team');
  if (hasToolResult) return textFrames('parent completed after team result', FRAME_ID);
  // Classify by a sentinel only this test sends. A bare 'hang' substring also matched workbench-injected prompt
  // text (75765442's team guidance says "preserve peer changes"), silently turning the active scenario into the hung one.
  const task = users.includes(SILENT_TEAM_SENTINEL) ? 'HANG_NODE' : 'ACTIVE_STREAM_NODE';
  parentDispatches.push(task);
  return toolCallFrames('orchestrate_agents', { nodes: [{ id: 'coder', role: 'coder', task, toolTier: 'read' }] }, 'call_team', FRAME_ID);
}

function get(port, route) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: route, timeout: 1000 }, res => { let b = ''; res.on('data', c => { b += c; }); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(b); } }); });
    req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
function post(port, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: route, method: 'POST', timeout: 5000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => { let b = ''; res.on('data', c => { b += c; }); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(null); } }); });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('post timeout')); }); req.write(raw); req.end();
  });
}
function streamChat(body) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(body); const events = []; let buf = '';
    const req = http.request({ host: '127.0.0.1', port: WP, path: '/api/chat/stream', method: 'POST', timeout: 15000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, res => {
      res.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) try { events.push(JSON.parse(line)); } catch {} } });
      res.on('end', () => resolve(events));
    });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('chat timeout')); }); req.write(raw); req.end();
  });
}
function kill(proc) { if (proc && proc.pid) try { killOwnTree(proc); } catch {} }

(async () => {
  fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 8, permissionMode: 'bypass', defaultWorkspace: HOME,
    subagentMaxPerTurn: 8, subagentMaxConcurrent: 2, agentWorkflowMaxNodes: 16,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: `http://127.0.0.1:${FP}`, apiKey: 'k', model: 'fake-model' }], activeProvider: 'fake',
  }));
  const fake = await startFakeProvider({ port: FP, handler: handleChat });
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WP)], { cwd: WB, windowsHide: true, env: { ...process.env, RUYI_HOME: HOME, WCW_TURN_IDLE_MS: String(IDLE_MS), WCW_AGENT_WORKFLOW_IDLE_MS: String(IDLE_MS) } });
  try {
    let healthy = false; for (let i = 0; i < 300 && !healthy; i++) { await sleep(120); healthy = !!(await get(WP, '/health')); } // 117q:预算 50×120ms=6s 小于本机冷启动实测 4.6-6.3s,是「FAIL workbench up」假红的根(30 号文 P1-31)
    ok(healthy, 'workbench starts');
    const html = await new Promise(resolve => http.get({ host: '127.0.0.1', port: WP, path: '/' }, res => { let b = ''; res.on('data', c => { b += c; }); res.on('end', () => resolve(b)); }));
    const token = (html.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1];
    const created = await post(WP, '/api/sessions', { title: 'parent heartbeat', cwd: HOME }, { 'x-wcw-token': token });
    const sid = created && created.session && created.session.id;

    const t0 = Date.now();
    const activeDispatchAt = parentDispatches.length;
    const activeEvents = await streamChat({ sessionId: sid, message: 'run active team', cwd: HOME, agentTeam: true });
    const elapsed = Date.now() - t0;
    ok(parentDispatches[activeDispatchAt] === 'ACTIVE_STREAM_NODE', 'fixture: the active scenario dispatches the streaming child (not the silent one)');
    ok(elapsed >= 6000, 'active child stream crosses the parent watchdog window');
    ok(activeEvents.filter(e => e.type === 'subagent_progress' && e.note === '模型流式响应中').length >= 3, 'child stream emits throttled parent-visible activity');
    ok(!activeEvents.some(e => e.type === 'stderr' && /turn idle/.test(e.text || '')), 'active multi-agent turn is not falsely idle-aborted');
    ok(activeEvents.some(e => e.type === 'agent_workflow' && e.state === 'end' && e.status === 'succeeded'), 'workflow succeeds after the long active stream');
    ok(activeEvents.some(e => e.type === 'result' && e.ok === true), 'parent turn completes successfully');

    const hungSession = await post(WP, '/api/sessions', { title: 'silent provider', cwd: HOME }, { 'x-wcw-token': token });
    const hungDispatchAt = parentDispatches.length;
    const hungEvents = await streamChat({ sessionId: hungSession.session.id, message: `${SILENT_TEAM_SENTINEL} hang team`, cwd: HOME, agentTeam: true });
    ok(parentDispatches[hungDispatchAt] === 'HANG_NODE', 'fixture: the silent scenario dispatches the silent child');
    ok(hungEvents.some(e => e.type === 'agent_workflow' && e.state === 'heartbeat'), 'silent workflow emits parent-visible liveness heartbeats');
    ok(!hungEvents.some(e => e.type === 'stderr' && /turn idle/.test(e.text || '')), 'workflow heartbeat prevents the parent turn from falsely timing out');
    ok(hungEvents.some(e => e.type === 'stderr' && /idle/.test(e.text || '')), 'genuinely silent child is still stopped by an idle watchdog');
    ok(hungEvents.some(e => e.type === 'agent_workflow' && e.state === 'end' && e.status === 'failed'), 'silent workflow returns a failed terminal result instead of hanging forever');
    ok(hungEvents.some(e => e.type === 'result'), 'parent receives the workflow result and completes its own turn');
  } finally {
    kill(wb); await fake.close();
  }
  t.done({ exit: true });
})().catch(e => { console.error(e); process.exit(2); });
