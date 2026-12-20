require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
'use strict';
// Regression coverage for a post-ship audit of the v1.4.4 Agent 工作流 changes. Each part below pins one
// specific finding so it can't silently come back:
//  (A) BUG1 — normalizeAgentWorkflow dropped `engine` on save; a node's explicit engine choice reverted to
//      "auto" the next time the workflow was loaded/launched.
//  (B) BUG7 — a fresh /api/agent-workflow/launch reused subagentMaxPerTurn (a per-CHAT-TURN ad hoc fan-out
//      budget, default 4) as the DAG's node-count ceiling, rejecting any real pipeline with 5+ nodes under
//      default config even though RESUMING the same run used a hardcoded 32.
//  (C) BUG6 — the live `node_loop` event omitted noProgressCount (present in the final result, but not the
//      real-time progress event the UI renders during the run).
//  (D) orchestrate_agents' `workflowId`+`context` — documented in the tool schema but never resolved by
//      either in-turn dispatch path, so a model-issued `{workflowId, context}` call (no inline `nodes`)
//      always failed with "nodes 必须是非空数组". Also proves `context` actually reaches the node's prompt.
//  (D2/D3, E3c, E4b) 3.1: run.workflowId / run.title are recorded on the in-turn path and the synchronous HTTP path
//      (template name → context first line → first task first line), incl. the single-agent {task} shorthand.
//  (F) 3.1: GET /api/agent-workflows reports saved ids per scope, so a personal copy shadowed by a same-id project copy
//      can still be found (and deleted) by scope.
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');
const { getFreePort } = require('./free-port.js');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const HOME = path.join(os.tmpdir(), 'ruyi-agent-workflow-audit');
const FP = await getFreePort(), WP = await getFreePort();
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const ok = (v, l) => { if (v) console.log('PASS ' + l); else { failures++; console.error('FAIL ' + l); } };
function kill(p) { if (p && p.pid) try { killOwnTree(p); } catch { /* ignore */ } }
function get(port, p, headers = {}) { return new Promise(resolve => { const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 1000, headers }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(null); } }); }); r.on('error', () => resolve(null)); r.on('timeout', () => { r.destroy(); resolve(null); }); }); }
function post(port, p, body, headers = {}) { return new Promise((resolve, reject) => { const raw = JSON.stringify(body); const r = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } }); }); r.on('error', reject); r.write(raw); r.end(); }); }
function req(port, method, p, body, headers = {}) { return new Promise((resolve, reject) => { const raw = JSON.stringify(body || {}); const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(null); } }); }); r.on('error', reject); r.write(raw); r.end(); }); }
function stream(port, body, headers = {}) { return new Promise((resolve, reject) => { const raw = JSON.stringify(body); const r = http.request({ host: '127.0.0.1', port, path: '/api/chat/stream', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => { let b = '', events = []; res.on('data', c => { b += c; let i; while ((i = b.indexOf('\n')) >= 0) { const line = b.slice(0, i); b = b.slice(i + 1); try { if (line.trim()) events.push(JSON.parse(line)); } catch { /* ignore */ } } }); res.on('end', () => resolve(events)); }); r.on('error', reject); r.write(raw); r.end(); }); }
async function up(port, p = '/health') { // 117q:预算 50×120ms=6s 小于本机冷启动实测 4.6-6.3s,是「FAIL workbench up」假红的根(30 号文 P1-31)
  for (let i = 0; i < 300; i++) { if (await get(port, p)) return true; await sleep(120); } return false; }

(async () => {
  fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(HOME, { recursive: true });
  const qualitySchema = { type: 'object', required: ['verdict', 'confidence', 'summary', 'findings'], properties: { verdict: { type: 'string', enum: ['pass', 'fail', 'uncertain'] }, confidence: { type: 'number', minimum: 0, maximum: 1 }, summary: { type: 'string' }, findings: { type: 'array', items: { type: 'object' } } } };
  const good = JSON.stringify({ verdict: 'pass', confidence: 0.9, summary: 'ok', findings: [] });
  const script = { parent: [], parentText: '父回合完成。', subText: good };
  // Default config: NO subagentMaxPerTurn/agentWorkflowMaxNodes override — relies entirely on
  // defaultConfig()'s own generous v1.4.4 defaults (this is the exact regression BUG7 describes).
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 7, permissionMode: 'bypass', defaultWorkspace: HOME, providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: `http://127.0.0.1:${FP}`, apiKey: 'k', model: 'fake-model' }], activeProvider: 'fake' }));
  const fake = cp.spawn(process.execPath, [path.join(__dirname, 'fake-openai.js')], { env: { ...process.env, FAKE_OPENAI_PORT: String(FP), FAKE_SUBAGENT_SCRIPT: JSON.stringify(script) }, windowsHide: true });
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WP)], { cwd: WB, env: { ...process.env, RUYI_HOME: HOME }, windowsHide: true });
  try {
    ok(await up(FP, '/v1/models') && await up(WP), 'fake provider and workbench start');
    const html = await new Promise(resolve => http.get({ host: '127.0.0.1', port: WP, path: '/' }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => resolve(b)); }));
    const token = (html.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1]; const hdr = { 'x-wcw-token': token };
    const created = await post(WP, '/api/sessions', { title: 'audit', cwd: HOME }, hdr); const sid = created.session.id;

    // ---- (A) BUG1: engine survives normalizeAgentWorkflow's save/reload round-trip ----
    const draft = {
      id: 'audit-engine-wf', title: '审计-引擎持久化', description: '', source: 'personal',
      nodes: [{ id: 'n1', task: '占位任务', engine: 'claude', dependsOn: [], failurePolicy: 'block', position: { x: 0, y: 0 } }],
    };
    const saved = await post(WP, '/api/agent-workflows', { scope: 'personal', cwd: HOME, workflow: draft }, hdr);
    const oversized = await post(WP, '/api/agent-workflows', { scope: 'personal', cwd: HOME,
      workflow: { ...draft, nodes: [{ id: 'wide', task: 'validate', context: 'x'.repeat(32001) }] } }, hdr);
    ok(!oversized.ok && JSON.stringify(oversized.error).includes('32000'), 'template save rejects oversized node context with the actual limit');
    ok(saved.ok === true && saved.workflow.nodes[0].engine === 'claude', 'save response itself carries engine=claude');
    const listed0 = await get(WP, '/api/agent-workflows?cwd=' + encodeURIComponent(HOME), hdr);
    const reloaded = listed0.workflows.find(w => w.id === 'audit-engine-wf');
    ok(!!reloaded && reloaded.nodes[0].engine === 'claude', 'engine survives a save -> reload round-trip (was silently dropped to "")');

    // ---- (F) 3.1 正式版前:同 id 的项目副本在合并库里遮住个人副本,列表另报两个范围各自真存着的 id ----
    // 编辑器「删除保存」按范围判有没有可删的副本;只看合并库时,被遮住的个人副本删不掉(按钮置灰),而删除路由本来按范围删。
    const shadow = { id: 'audit-shadow', title: '遮挡探针', description: '', nodes: [{ id: 's1', task: '占位' }] };
    const savedP = await post(WP, '/api/agent-workflows', { scope: 'personal', cwd: HOME, workflow: shadow }, hdr);
    const savedJ = await post(WP, '/api/agent-workflows', { scope: 'project', cwd: HOME, workflow: { ...shadow, title: '遮挡探针(项目)' } }, hdr);
    const listedF = await get(WP, '/api/agent-workflows?cwd=' + encodeURIComponent(HOME), hdr);
    const mergedF = (listedF.workflows || []).filter(w => w.id === 'audit-shadow');
    ok(savedP.ok && savedJ.ok && mergedF.length === 1 && mergedF[0].source === 'project', 'F1 merged library shows only the project copy of a shared id');
    ok(listedF.saved && listedF.saved.personal.includes('audit-shadow') && listedF.saved.project.includes('audit-shadow') && listedF.saved.personal.includes('audit-engine-wf') && !listedF.saved.project.includes('audit-engine-wf') && !listedF.saved.personal.includes('debate-and-judge'),
      'F2 list reports saved ids per scope, including the shadowed personal copy and excluding built-ins (got ' + JSON.stringify(listedF.saved) + ')');
    await post(WP, '/api/agent-workflows/audit-shadow', { scope: 'personal', cwd: HOME }, { ...hdr, 'x-http-method': 'DELETE' });
    const listedF2 = await get(WP, '/api/agent-workflows?cwd=' + encodeURIComponent(HOME), hdr);
    ok(!listedF2.saved.personal.includes('audit-shadow') && listedF2.saved.project.includes('audit-shadow'), 'F3 deleting the personal copy leaves the project copy listed as saved');

    // ---- (E) 2026-10 随包资产走查 ----
    // E1/E2 保存口挡掉跑不起来的模板(修前环形依赖与不存在的角色都能存,到运行时才失败,文案也不说是哪一条)。
    const cyc = await post(WP, '/api/agent-workflows', { scope: 'personal', cwd: HOME, workflow: { id: 'audit-cycle', title: '环', nodes: [
      { id: 'a', task: 'A', dependsOn: ['c'] }, { id: 'b', task: 'B', dependsOn: ['a'] }, { id: 'c', task: 'C', dependsOn: ['b'] }] } }, hdr);
    ok(cyc.ok === false && cyc.error && cyc.error.code === 'agent_workflow.cycle' && cyc.error.params && cyc.error.params.cycle === 'a → c → b → a' && /依赖成环/.test(cyc.error.message),
      'E1 saving a cyclic workflow is rejected and names the cycle (got ' + JSON.stringify(cyc.error) + ')');
    const badRole = await post(WP, '/api/agent-workflows', { scope: 'personal', cwd: HOME, workflow: { id: 'audit-badrole', title: '坏角色', nodes: [{ id: 'x', task: 'X', role: 'no-such-role' }] } }, hdr);
    ok(badRole.ok === false && badRole.error && badRole.error.code === 'agent_workflow.unknown_role' && /no-such-role/.test(String(badRole.error.params && badRole.error.params.nodes)), 'E2 saving a node with an unknown role is rejected');
    const listedE = await get(WP, '/api/agent-workflows?cwd=' + encodeURIComponent(HOME), hdr);
    ok(!listedE.workflows.some(w => w.id === 'audit-cycle' || w.id === 'audit-badrole'), 'E2b rejected workflows were not written');
    // E3 内置模板的节点任务不含主题:只传 workflowId、没有 context 的启动被拒,并说明要补什么。
    const noCtx = await post(WP, '/api/agent-workflow/launch', { token, sessionId: sid, workflowId: 'debate-and-judge' });
    const noCtxText = noCtx.error && typeof noCtx.error === 'object' ? String(noCtx.error.message || '') : String(noCtx.error || '');
    ok(noCtx.ok === false && /不含具体主题/.test(noCtxText), 'E3 launching a built-in template with no context is refused (got ' + JSON.stringify(noCtx.error) + ')');
    // E3b 带了 nodes 时以 nodes 为准(编辑器「保存并运行」发的就是这种),workflowId 指向内置模板也不拦。
    const withNodes = await post(WP, '/api/agent-workflow/launch', { token, sessionId: sid, workflowId: 'debate-and-judge', nodes: [{ id: 'e3b', task: '具体任务' }] });
    ok(withNodes.ok === true, 'E3b an explicit nodes list is not blocked by the built-in template context rule');
    // E3c 同步 HTTP 发起(13ae 非 async 分支)也把模板 id 与模板名记进运行记录(修前 workflowId 从不落盘、title 空)。
    const runsE3 = (await get(WP, '/api/agent-runs?sessionId=' + encodeURIComponent(sid), hdr)).runs || [];
    const runE3 = runsE3.find(r => r.id === withNodes.runId);
    ok(runE3 && runE3.workflowId === 'debate-and-judge' && runE3.title === '正反辩论 → 裁决', 'E3c synchronous template launch records workflowId and template title (got ' + JSON.stringify(runE3 && { workflowId: runE3.workflowId, title: runE3.title }) + ')');
    // E4 直接起的工作流按【这条线程】的生效权限档(全局是 bypass,线程收紧到 default)。
    const sidE = (await post(WP, '/api/sessions', { title: 'audit-thread-mode', cwd: HOME }, hdr)).session.id;
    const narrowed = await req(WP, 'PATCH', '/api/sessions/' + sidE, { permissionMode: 'default' }, hdr);
    ok(narrowed && narrowed.ok === true, 'E4 thread permission narrowed to default');
    const modeRun = await post(WP, '/api/agent-workflow/launch', { token, sessionId: sidE, nodes: [{ id: 'mode_probe', task: '只读任务' }] });
    const runsE = await get(WP, '/api/agent-runs?sessionId=' + encodeURIComponent(sidE), hdr);
    const runE = (runsE.runs || []).find(r => r.id === modeRun.runId) || (runsE.runs || [])[0];
    ok(runE && runE.permissionModeAtLaunch === 'default', 'E4 the run uses the thread mode, not the global bypass (got ' + (runE && runE.permissionModeAtLaunch) + ')');
    ok(runE && !runE.workflowId && runE.title === '只读任务', 'E4b synchronous nodes-only launch without context is titled by its first task (got ' + JSON.stringify(runE && runE.title) + ')');

    // ---- (B) BUG7: a 6-node fresh launch is NOT rejected under default config (was capped at 4) ----
    const sixNodes = Array.from({ length: 6 }, (_, i) => ({ id: `bug7_n${i}`, task: `独立任务_${i}` }));
    const wide = await post(WP, '/api/agent-workflow/launch', { token, sessionId: sid, nodes: sixNodes });
    ok(wide.ok === true && wide.results.length === 6 && wide.results.every(r => r.status === 'succeeded'), '6-node DAG launches under default config (previously rejected: node count > subagentMaxPerTurn default of 4)');

    // ---- (C) BUG6: the live node_loop event carries noProgressCount ----
    // Drive the loop through the same chat-turn tool-call path so live events are actually emitted (a
    // direct /api/agent-workflow/launch has no attached onEvent stream to observe). Fresh session: the fake
    // provider's script steps by countToolMsgs(msgs), which counts role:'tool' messages across the WHOLE
    // session history, not per-turn — reusing `sid` here would already have prior tool messages from (B).
    const sidC = (await post(WP, '/api/sessions', { title: 'audit-loop', cwd: HOME }, hdr)).session.id;
    const loopNodes = [{ id: 'loopy', task: 'VALID_LOOP_CONSTANT', outputSchema: qualitySchema, loop: { maxIterations: 4, noProgressLimit: 2, onNoProgress: 'continue' } }];
    const loopScript = { parent: [{ name: 'orchestrate_agents', args: { nodes: loopNodes } }], parentText: '循环工作流已提交。', subText: good };
    fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 7, permissionMode: 'bypass', defaultWorkspace: HOME, providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: `http://127.0.0.1:${FP}`, apiKey: 'k', model: 'fake-model' }], activeProvider: 'fake' }));
    kill(fake); await sleep(200);
    const fake2 = cp.spawn(process.execPath, [path.join(__dirname, 'fake-openai.js')], { env: { ...process.env, FAKE_OPENAI_PORT: String(FP), FAKE_SUBAGENT_SCRIPT: JSON.stringify(loopScript) }, windowsHide: true });
    ok(await up(FP, '/v1/models'), 'fake provider restarted for loop scenario');
    const events = await stream(WP, { sessionId: sidC, message: 'run loop workflow', cwd: HOME }, hdr);
    const loopEvts = events.filter(e => e.type === 'agent_workflow' && e.state === 'node_loop');
    ok(loopEvts.length > 0, 'at least one node_loop event was observed');
    ok(loopEvts.every(e => Number.isFinite(e.noProgressCount)), 'every node_loop event carries a finite noProgressCount (was undefined)');
    kill(fake2);

    // ---- (D) orchestrate_agents workflowId+context, resolved via the IN-TURN dispatch (not the HTTP loopback) ----
    const sidD = (await post(WP, '/api/sessions', { title: 'audit-context', cwd: HOME }, hdr)).session.id;
    const CONTEXT_MARKER = 'AUDIT_CONTEXT_MARKER_9931';
    const ctxDraft = {
      id: 'audit-context-wf', title: '审计-上下文注入', description: '', source: 'personal',
      nodes: [{ id: 'ctxnode', task: '通用占位任务，本身不带主题', dependsOn: [], failurePolicy: 'block', position: { x: 0, y: 0 } }],
    };
    await post(WP, '/api/agent-workflows', { scope: 'personal', cwd: HOME, workflow: ctxDraft }, hdr);
    const SHORTHAND_TASK = '把 docs 目录里的 README 翻译成英文';
    const ctxScript = {
      // 第二发是模型最常用的单代理简写 {task}:既无模板也无背景,运行记录的标题取任务首行(D3)。
      parent: [{ name: 'orchestrate_agents', args: { workflowId: 'audit-context-wf', context: CONTEXT_MARKER } }, { name: 'orchestrate_agents', args: { task: SHORTHAND_TASK } }],
      parentText: '上下文工作流已提交。',
      subText: '未命中上下文标记的默认回复。',
      subTextByTask: { [CONTEXT_MARKER]: good },
    };
    const fake3 = cp.spawn(process.execPath, [path.join(__dirname, 'fake-openai.js')], { env: { ...process.env, FAKE_OPENAI_PORT: String(FP), FAKE_SUBAGENT_SCRIPT: JSON.stringify(ctxScript) }, windowsHide: true });
    ok(await up(FP, '/v1/models'), 'fake provider restarted for workflowId+context scenario');
    const ctxEvents = await stream(WP, { sessionId: sidD, message: 'run context workflow', cwd: HOME }, hdr);
    // 代理模式 v2:回合内 orchestrate 的 tool_result 是交付信封(nodes[].summary/structuredResult),不再是整份 results。
    const toolResult = ctxEvents.find(e => e.type === 'tool_result' && e.content && e.content.kind === 'agent_envelope');
    ok(!!toolResult && toolResult.content.ok === true, 'orchestrate_agents({workflowId, context}) resolves and runs (was: "nodes 必须是非空数组")');
    ok(!!toolResult && toolResult.content.nodes[0].status === 'succeeded' && /"summary":\s*"ok"|summary.*ok/.test(JSON.stringify(toolResult.content.nodes[0].structuredResult || toolResult.content.nodes[0].summary)), 'the node only matched subTextByGood because CONTEXT_MARKER reached its prompt — context is actually injected (envelope carries the structured summary)');
    // D2/D3 回合内(09 runOpenAiTurn)发起的 run 记下模板 id 与模板名;单代理简写的 run 以任务首行为标题。
    const runsD = (await get(WP, '/api/agent-runs?sessionId=' + encodeURIComponent(sidD), hdr) || {}).runs || [];
    const tplRunD = runsD.find(r => r.workflowId === 'audit-context-wf');
    ok(tplRunD && tplRunD.title === '审计-上下文注入', 'D2 in-turn workflowId launch records workflowId and template title (got ' + JSON.stringify(runsD.map(r => ({ workflowId: r.workflowId, title: r.title }))) + ')');
    const shortRunD = runsD.find(r => Array.isArray(r.nodes) && r.nodes[0] && r.nodes[0].task === SHORTHAND_TASK);
    ok(shortRunD && !shortRunD.workflowId && shortRunD.title === SHORTHAND_TASK, 'D3 in-turn single-agent {task} shorthand is titled by its task (got ' + JSON.stringify(shortRunD && shortRunD.title) + ')');
    kill(fake3);
  } finally { kill(wb); await sleep(200); fs.rmSync(HOME, { recursive: true, force: true }); }
  console.log('\nAGENT WORKFLOW AUDIT FIXES E2E: ' + (failures ? `FAIL (${failures})` : 'ALL PASS'));
  process.exitCode = failures ? 1 : 0;
})().catch(e => { console.error(e.stack || e); process.exitCode = 1; });

})().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
