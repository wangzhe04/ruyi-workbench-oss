'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）

const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');

const { getFreePort } = require('./free-port.js');

const ROOT = path.resolve(__dirname, '..');
const WB = path.join(ROOT, 'ruyi-workbench');
const HOME = path.join(os.tmpdir(), 'ruyi-claude-context-continuity');
const FAKE = path.join(WB, 'tools', 'fake-claude.js');
const PORT_P = getFreePort(); // Promise<number> — 在 main IIFE 里 await(CJS 不允许顶层 await,Node 24 拒绝 require+TLA 混用)
let PORT = 0;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let failures = 0;
const ok = (condition, label) => { if (condition) console.log('PASS ' + label); else { failures++; console.error('FAIL ' + label); } };

function kill(child) {
  if (!child || !child.pid) return;
  try { killOwnTree(child); } catch {}
}
async function stop(child) {
  if (!child) return;
  kill(child);
  if (child.exitCode == null) await Promise.race([new Promise(resolve => child.once('exit', resolve)), sleep(2000)]);
  await sleep(150);
}
function health() {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/health', timeout: 800 }, res => {
      let body = ''; res.on('data', c => body += c); res.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
async function waitHealth() { // 117q:预算 50×120ms=6s 小于本机冷启动实测 4.6-6.3s,是「FAIL workbench up」假红的根(30 号文 P1-31)
  for (let i = 0; i < 300; i++) { const h = await health(); if (h) return h; await sleep(120); } return null; }
function stream(body) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: PORT, path: '/api/chat/stream', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, res => {
      let buf = ''; const events = [];
      res.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { if (line.trim()) events.push(JSON.parse(line)); } catch {} } });
      res.on('end', () => { if (res.statusCode === 409 && buf.trim()) events.push(JSON.parse(buf)); resolve(events); });
    });
    req.on('error', reject); req.write(raw); req.end();
  });
}
function getEnvelope(id, query = '') {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: '/api/sessions/' + encodeURIComponent(id) + query, timeout: 10000 }, res => {
      let body = ''; res.on('data', c => body += c); res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
  });
}
function start(capture) {
  const child = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(PORT)], {
    cwd: WB,
    env: { ...process.env, RUYI_HOME: HOME, WCW_FAKE_CLAUDE: FAKE, WCW_FAKE_STDIN_CAPTURE: capture },
    windowsHide: true,
  });
  child.stderr.on('data', d => String(d).split(/\r?\n/).forEach(line => line.trim() && console.error('[workbench] ' + line.trim())));
  return child;
}

(async () => {
  PORT = await PORT_P;
  fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(HOME, { recursive: true });
  // Keep this restart contract isolated from the developer machine's ~/.claude.json. Importing real MCP
  // entries can make the second boot synchronize/probe unrelated connectors and exceed this test's 6s gate.
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 7, activeProvider: '', permissionMode: 'bypass', engineMode: 'interactive', includePartialMessages: false, autoImportClaudeCodeMcp: false }), 'utf8');
  // A provider stopped before answering. The user switches to the CLI in this same thread.
  const mixed = 'sess_interrupted_then_cli';
  const pending = { role: 'user', content: 'old interrupted request' };
  fs.mkdirSync(path.join(HOME, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(HOME, 'sessions', mixed + '.json'), JSON.stringify({
    id: mixed, title: 'Mixed', cwd: HOME, turnSeq: 1, createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(), messages: [{ ...pending, turnSeq: 1 }],
    providerHistory: [pending], providerHistoryCursor: 1, engineRoute: { engine: 'claude', agentCliType: 'claude' },
  }));
  const summaryId = 'sess_external_summary', freshId = 'sess_mixed_fresh';
  const seed = (id, messages, extra = {}) => fs.writeFileSync(path.join(HOME, 'sessions', id + '.json'), JSON.stringify({
    id, title: id, cwd: HOME, turnSeq: 2, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    engineRoute: { engine: 'agent', agentCliType: 'claude' }, messages, ...extra,
  }));
  seed(summaryId, [{ role: 'system', source: 'compact', compactKind: 'external', content: 'summary' }], { agentRecoverySummary: 'EXTERNAL-732' });
  seed(freshId, [{ role: 'user', content: 'GREEN-733' }, { role: 'assistant', source: 'claude-cli', content: 'Agreed' },
    { role: 'user', content: 'pick a shape' }, { role: 'assistant', engine: 'openai', content: 'circle-734' }]);
  const cap1 = path.join(HOME, 'stdin-1.txt');
  let wb = start(cap1);
  try {
    ok(!!(await waitHealth()), 'first Claude workbench process starts');
    const first = await stream({ message: 'remember continuity-marker-731' });
    const sid = (first.find(e => e.type === 'session') || {}).session?.id;
    ok(!!sid, 'workbench session created');
    const { session: firstSession, resumable } = await getEnvelope(sid);
    ok(resumable.dangling === false, 'fresh successful CLI turn has no resume banner');
    const firstClaudeId = firstSession && firstSession.claudeSessionId;
    ok(!!firstClaudeId, 'first CLI session id persisted');

    ok((await getEnvelope(mixed)).resumable.dangling, 'interrupted provider turn initially offers resume');
    const switched = await stream({ sessionId: mixed, message: 'answer via CLI' });
    ok(switched.some(e => e.type === 'result' && e.ok), 'first CLI turn after switching succeeds');
    const afterSwitch = await getEnvelope(mixed);
    ok(!afterSwitch.resumable.dangling && !afterSwitch.resumable.live, 'completed CLI turn supersedes stale provider interruption');
    ok(afterSwitch.session.providerHistory.at(-1)?.content === pending.content, 'provider history remains intact');
    const compact = await stream({ sessionId: summaryId, message: '/compact' });
    ok(compact[0]?.error?.code === 'claude.compact_after_summary', 'explain why there is no native history before starting a turn');
    await stream({ sessionId: summaryId, message: 'continue' });
    const captured = () => JSON.parse(fs.readFileSync(cap1, 'utf8')).message.content[0].text;
    ok(captured().includes('EXTERNAL-732'), 'ordinary turn still gets the summary');
    await stream({ sessionId: freshId, message: 'continue' });
    ok(captured().includes('GREEN-733') && captured().includes('circle-734'), 'fresh native turn gets both engines’ history');
    await stop(wb);
    const cap2 = path.join(HOME, 'stdin-2.txt');
    wb = start(cap2);
    ok(!!(await waitHealth()), 'restarted Claude workbench process starts');
    const second = await stream({ sessionId: sid, message: 'which marker should you remember?' });
    const meta = second.find(e => e.type === 'meta');
    ok(meta && meta.historyRecoveryInjected === true, 'restart turn reports bounded history recovery');
    const envelope = JSON.parse(fs.readFileSync(cap2, 'utf8'));
    const sentText = envelope.message.content[0].text;
    ok(sentText.includes('continuity-marker-731') && sentText.includes('<workbench_history_recovery>'), 'prior chat is included in the restart recovery prompt');
    ok(sentText.includes('<current_user_message>') && sentText.includes('which marker'), 'current user message remains separately delimited');
    const { session: secondSession } = await getEnvelope(sid);
    ok(secondSession.claudeSessionId && secondSession.claudeSessionId !== firstClaudeId, 'silent CLI session-id change replaces the stale binding');
    const lastUsage = [...secondSession.messages].reverse().find(m => m && m.usage);
    ok(lastUsage && lastUsage.usage.contextTokens > 0, 'Claude context occupancy remains persisted for the frontend meter');
    const cold = await getEnvelope(mixed);
    ok(!cold.resumable.dangling, 'no stale resume banner after restart');
    const again = await stream({ sessionId: mixed, message: 'another successful CLI reply' });
    ok(again.some(e => e.type === 'result' && e.ok), 'next CLI turn succeeds');
    const startFrame = again.find(e => e.type === 'session');
    const n = startFrame.session.messages.length;
    const delta = await getEnvelope(mixed, '?fromIndex=' + n + '&prefixStamp=' + encodeURIComponent(startFrame.messagesStamp));
    ok(delta.messagesFrom === n && !delta.resumable.dangling && !delta.resumable.live, 'incremental refresh after next CLI reply has no resume banner');
  } finally {
    await stop(wb); fs.rmSync(HOME, { recursive: true, force: true });
  }
  console.log('\nCLAUDE CONTEXT CONTINUITY E2E: ' + (failures ? `FAIL (${failures})` : 'ALL PASS'));
  process.exitCode = failures ? 1 : 0;
})().catch(err => { console.error(err.stack || err); process.exitCode = 1; });
