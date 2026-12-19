require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
// Agent 团队 composer mode: UI one-shot contract + live dual-driver prompt injection.
// Fully offline: fake OpenAI captures request bodies; fake Claude captures argv.
'use strict';
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const { readServerSource } = require('./src-reader');
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WB = path.join(ROOT, 'ruyi-workbench');
const PUB = path.join(WB, 'app', 'public');
const HOME = path.join(os.tmpdir(), 'ruyi-agent-team-mode-e2e');
const CAPTURE_DIR = path.join(HOME, 'captures');
const ARGV_CAPTURE = path.join(HOME, 'claude-argv.json');
const FAKE_PORT = 9194;
const WB_PORT = 9195;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const ok = (value, label) => { if (value) console.log('PASS ' + label); else { failures++; console.error('FAIL ' + label); } };

function killTree(child) {
  if (!child || !child.pid) return;
  try { killOwnTree(child); } catch { /* exited */ }
}
function get(port, pathname, headers = {}) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: pathname, timeout: 1500, headers }, res => {
      let body = ''; res.on('data', chunk => body += chunk); res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', () => resolve({ status: 0, body: '' }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: '' }); });
  });
}
function postJson(port, pathname, payload, headers = {}) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(payload);
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => {
      let body = ''; res.on('data', chunk => body += chunk); res.on('end', () => { try { resolve(JSON.parse(body)); } catch (err) { reject(err); } });
    });
    req.on('error', reject); req.write(raw); req.end();
  });
}
function stream(payload, headers = {}) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(payload);
    const req = http.request({ host: '127.0.0.1', port: WB_PORT, path: '/api/chat/stream', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => {
      let body = ''; res.on('data', chunk => body += chunk); res.on('end', () => resolve(body));
    });
    req.on('error', reject); req.write(raw); req.end();
  });
}
async function waitHealth(port) { // 117q:预算 50×120ms=6s 小于本机冷启动实测 4.6-6.3s,是「FAIL workbench up」假红的根(30 号文 P1-31)
  for (let i = 0; i < 300; i++) { const r = await get(port, '/health'); if (r.status === 200) return true; await sleep(120); }
  return false;
}
async function waitListening(port) { // 117q:预算 50×120ms=6s 小于本机冷启动实测 4.6-6.3s,是「FAIL workbench up」假红的根(30 号文 P1-31)
  for (let i = 0; i < 300; i++) { const r = await get(port, '/health'); if (r.status > 0) return true; await sleep(120); }
  return false;
}
// 117q-P1-33:/health 返回 200(13-http-router.js:1619)不蕴含 RUYI_TOKEN 已生成(要到 :1777 才落盘 + 供 index.html
// 渲染)——单次抓页可能抢跑读到空 meta。第一次启动没有旧值可比,判据是非空即可;预算与 waitHealth 同量级(300×120ms)。
async function browserToken() {
  for (let i = 0; i < 300; i++) {
    const r = await get(WB_PORT, '/');
    const t = (r.body.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1] || '';
    if (t) return t;
    await sleep(120);
  }
  const r = await get(WB_PORT, '/');
  return (r.body.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1] || '';
}
function clearCaptures() {
  fs.mkdirSync(CAPTURE_DIR, { recursive: true });
  for (const file of fs.readdirSync(CAPTURE_DIR)) if (/^req-\d+\.json$/.test(file)) fs.rmSync(path.join(CAPTURE_DIR, file), { force: true });
}
function capturedBodies() {
  if (!fs.existsSync(CAPTURE_DIR)) return [];
  return fs.readdirSync(CAPTURE_DIR).filter(file => /^req-\d+\.json$/.test(file)).sort()
    .map(file => JSON.parse(fs.readFileSync(path.join(CAPTURE_DIR, file), 'utf8')));
}
function capturedSystem() {
  return capturedBodies().flatMap(body => body.messages || []).filter(message => message.role === 'system').map(message => String(message.content || '')).join('\n');
}
function capturedUser() {
  return capturedBodies().flatMap(body => body.messages || []).filter(message => message.role === 'user').map(message => String(message.content || '')).join('\n');
}

(async () => {
  // Static UI contract: explicit toggle, one-shot request field, responsive state, and localizations.
  const html = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
  const app = [
    fs.readFileSync(path.join(PUB, 'app.js'), 'utf8'),
    fs.readFileSync(path.join(PUB, 'js', 'chat-stream-runtime.js'), 'utf8'),
  ].join('\n');
  const css = require('./read-frontend-css.js').readFrontendCss();
  ok(/id="agentTeamBtn"[^>]*aria-pressed="false"/.test(html), 'composer exposes an accessible Agent team toggle');
  ok((app.match(/let agentTeamTurnEnabled = false/g) || []).length === 1 && /if \(agentTeam\) \{ agentTeamTurnEnabled = false/.test(app), 'toggle is declared once, remains turn-local, and resets when sent');
  ok(/attachments:\s*sentAttachments,\s*agentTeam,/.test(app), 'composer sends a structured agentTeam field without changing user text');
  ok(/agent-team-btn\[aria-pressed="true"\]/.test(css), 'active Agent team state has a visible pressed style');
  const serverModule = require(path.join(WB, 'app', 'server.js'));
  const capped = serverModule.appendResponseLanguagePolicy('x'.repeat(16000), { locale: 'en-US' }, 8000);
  ok(capped.length <= 8000 && capped.includes('<response-language-policy>'), 'language-policy compatibility wrapper keeps sub-agent prompts within the 8K cap');
  const teamPolicy = serverModule.buildAgentTeamHint();
  ok(teamPolicy.includes('MUST call orchestrate_agents at least once') &&
    teamPolicy.includes('not the single-agent shorthand') && // 代理模式 v2:spawn_agent 已删,合同改为「不接受单代理简写」
    teamPolicy.includes('configured sub-agent preferred endpoint/model') &&
    teamPolicy.includes('falls back to the endpoint/model serving the current conversation'),
  'Agent team policy requires Orchestrate Agent and declares the validated preference -> current conversation routing order');

  fs.rmSync(HOME, { recursive: true, force: true });
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 7,
    permissionMode: 'bypass',
    defaultWorkspace: HOME,
    subagentMaxConcurrent: 2,
    subagentMaxPerTurn: 4,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + FAKE_PORT, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }],
    activeProvider: 'fake',
  }, null, 2));

  const fake = cp.spawn(process.execPath, [path.join(__dirname, 'fake-openai.js'), String(FAKE_PORT)], {
    windowsHide: true, env: { ...process.env, FAKE_CAPTURE_DIR: CAPTURE_DIR },
  });
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], {
    cwd: WB, windowsHide: true,
    env: { ...process.env, RUYI_HOME: HOME, WCW_FAKE_CLAUDE: path.join(WB, 'tools', 'fake-claude.js'), WCW_FAKE_ARGV_CAPTURE: ARGV_CAPTURE },
  });
  try {
    ok(await waitListening(FAKE_PORT), 'fake OpenAI provider starts');
    ok(await waitHealth(WB_PORT), 'workbench starts');
    const currentProvider = { id: 'current', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + FAKE_PORT, model: 'fake-model', models: [{ id: 'fake-model' }] };
    const preferredProvider = { id: 'preferred', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + FAKE_PORT, model: 'fake-model', models: [{ id: 'fake-model' }] };
    const usableRoute = await serverModule.resolveAgentTeamRoute({
      subagentPreferredProvider: 'preferred', subagentPreferredModel: 'fake-model', providers: [currentProvider, preferredProvider],
    }, currentProvider, 'openai', 'fake-model');
    ok(usableRoute.preferenceUsed && usableRoute.provider && usableRoute.provider.id === 'preferred' && usableRoute.model === 'fake-model',
      'available configured preferred endpoint/model wins after a live model probe');
    const invalidModelRoute = await serverModule.resolveAgentTeamRoute({
      subagentPreferredProvider: 'preferred', subagentPreferredModel: 'missing-model', providers: [currentProvider, preferredProvider],
    }, currentProvider, 'openai', 'fake-model');
    ok(!invalidModelRoute.preferenceUsed && invalidModelRoute.provider && invalidModelRoute.provider.id === 'current' &&
      invalidModelRoute.model === 'fake-model' && /回退当前对话/.test(invalidModelRoute.fallbackReason),
    'unavailable preferred model falls back to the current conversation endpoint/model');
    const missingEndpointRoute = await serverModule.resolveAgentTeamRoute({
      subagentPreferredProvider: 'removed-provider', subagentPreferredModel: 'fake-model', providers: [currentProvider],
    }, null, 'claude', 'sonnet');
    ok(!missingEndpointRoute.preferenceUsed && missingEndpointRoute.engine === 'claude' && missingEndpointRoute.provider === null &&
      missingEndpointRoute.model === 'sonnet',
    'missing preferred endpoint falls back to the current Claude conversation model');
    const token = await browserToken();
    const headers = { 'x-wcw-token': token };
    ok(!!token, 'browser token available');

    const providerSession = (await postJson(WB_PORT, '/api/sessions', { title: 'provider-team', cwd: HOME }, headers)).session;
    clearCaptures();
    await stream({ sessionId: providerSession.id, message: 'research this topic', cwd: HOME, agentTeam: true }, headers);
    ok(!capturedSystem().includes('<agent-team-mode>') && capturedUser().includes('<agent-team-mode>'), 'OpenAI-compatible driver receives Agent team policy in the volatile user prefix');
    ok(capturedUser().includes('MUST call orchestrate_agents at least once') && capturedUser().includes('not the single-agent shorthand'),
      'OpenAI-compatible Agent team turn receives the mandatory Orchestrate Agent contract');
    const sharedEditGuidance = /<agent-team-mode>[\s\S]*parallel with separate file: resources[\s\S]*dependsOn[\s\S]*preserve peer changes[\s\S]*partial\/failed[\s\S]*<\/agent-team-mode>/;
    ok(sharedEditGuidance.test(capturedUser()), 'Provider team receives shared edit, conflict and delivery guidance');
    const providerMessages = capturedBodies().flatMap(body => body.messages || []);
    const providerUserMessages = providerMessages.filter(message => message.role === 'user').map(message => String(message.content || ''));
    ok(providerUserMessages.some(content => content.includes('research this topic')) &&
      providerUserMessages.some(content => content.includes('<agent-team-mode>') && content.includes('research this topic')),
      'Agent team policy prefixes the business user message without dropping its content');

    clearCaptures();
    await stream({ sessionId: providerSession.id, message: 'plain follow-up', cwd: HOME, agentTeam: false }, headers);
    ok(!capturedSystem().includes('<agent-team-mode>') && !capturedUser().includes('<agent-team-mode>'), 'OpenAI-compatible driver omits the policy on a normal turn');

    await postJson(WB_PORT, '/api/config', { activeProvider: '' }, headers);
    const claudeSession = (await postJson(WB_PORT, '/api/sessions', { title: 'claude-team', cwd: HOME }, headers)).session;
    await stream({ sessionId: claudeSession.id, message: 'audit this project', cwd: HOME, agentTeam: true }, headers);
    let argv = JSON.parse(fs.readFileSync(ARGV_CAPTURE, 'utf8'));
    let index = argv.indexOf('--append-system-prompt');
    ok(index >= 0 && String(argv[index + 1] || '').includes('<agent-team-mode>'), 'Claude CLI driver receives Agent team through --append-system-prompt');
    ok(index >= 0 && String(argv[index + 1] || '').includes('MUST call orchestrate_agents at least once'), 'Claude CLI receives the mandatory Orchestrate Agent contract');
    ok(index >= 0 && sharedEditGuidance.test(String(argv[index + 1] || '')), 'Claude CLI team receives shared edit, conflict and delivery guidance');
    ok(index >= 0 && String(argv[index + 1] || '').includes('<response-language-policy>'), 'Claude CLI keeps the response-language policy alongside Agent team mode');

    await stream({ sessionId: claudeSession.id, message: 'plain follow-up', cwd: HOME, agentTeam: false }, headers);
    argv = JSON.parse(fs.readFileSync(ARGV_CAPTURE, 'utf8'));
    index = argv.indexOf('--append-system-prompt');
    ok(index >= 0 && !String(argv[index + 1] || '').includes('<agent-team-mode>'), 'Claude CLI driver omits the policy on a normal turn');

    // Server-side gating protects non-UI clients from requesting a mode whose tools were disabled.
    await postJson(WB_PORT, '/api/config', { activeProvider: 'fake', subagentMaxPerTurn: 0 }, headers);
    clearCaptures();
    await stream({ sessionId: providerSession.id, message: 'try disabled team mode', cwd: HOME, agentTeam: true }, headers);
    ok(!capturedSystem().includes('<agent-team-mode>') && !capturedUser().includes('<agent-team-mode>'), 'server ignores agentTeam when sub-agents are disabled');

    // Static guard: driverAuto MUST bypass agentTeam (verified via source-code pattern check).
    const serverSrc = readServerSource();
    ok(/const turnAgentTeam = !driverAuto && body\.agentTeam === true/.test(serverSrc),
      'server.js guards agentTeam behind !driverAuto to protect autonomous turns');
  } finally {
    killTree(wb); killTree(fake);
    await sleep(250);
    fs.rmSync(HOME, { recursive: true, force: true });
  }

  console.log('\nAGENT TEAM MODE E2E: ' + (failures ? `FAIL (${failures})` : 'ALL PASS'));
  process.exitCode = failures ? 1 : 0;
})().catch(err => { console.error(err.stack || err); process.exitCode = 1; });
