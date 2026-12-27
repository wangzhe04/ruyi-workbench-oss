require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
'use strict';
// Background agent regression (代理模式 v2:spawn_agent 已并入 orchestrate_agents,单代理写顶层简写):
//  1) orchestrate_agents{task, background:true} returns a {runId, status:'running'} receipt before the child finishes;
//  2) the parent executes an independent todo_write while the child is still live;
//  3) wait_agents collects the DELIVERY ENVELOPE (bounded node summary, not the raw node result); and
//  4) the same ad-hoc launch is persisted in /api/agent-runs for the Workbench DAG with background:true.
//  5) 走查 crew-3:「把那个后台任务停掉」—— orchestrate_agents{action:'stop', runId} 真停下来、信封当场交回且只交一次;
//     不认得的 action 把可用的列出来(修前只有 retry_node,模型试了二十次、任务照跑到完)。
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { getFreePort } = require('./free-port.js');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const { startFakeProvider, toolCallFrames } = require('./lib/fake-openai-provider');
const WB_PORT = await getFreePort();
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'wcw-spawn-background-dag-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
function killp(child) { if (!child || !child.pid) return; try { killOwnTree(child); } catch {} }
function health() { return new Promise(resolve => { const req = http.get({ host: '127.0.0.1', port: WB_PORT, path: '/health', timeout: 800 }, res => { let body = ''; res.on('data', c => (body += c)); res.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve(null); } }); }); req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); }); }); }
function token() { return new Promise(resolve => { const req = http.get({ host: '127.0.0.1', port: WB_PORT, path: '/', timeout: 5000 }, res => { let body = ''; res.on('data', c => (body += c)); res.on('end', () => resolve((body.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1] || '')); }); req.on('error', () => resolve('')); }); } // 117q-§8.14:抓 token 这一次原给 1500,重载下 GET / p90=2083ms 被击穿(不是竞态,见 30 号文 §8.14)
function jsonRequest(method, route, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body == null ? '' : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: WB_PORT, path: route, method, timeout: 10000, headers: { ...(headers || {}), ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}) } }, res => { let raw = ''; res.on('data', c => (raw += c)); res.on('end', () => { try { resolve(JSON.parse(raw)); } catch { reject(new Error('bad json: ' + raw)); } }); });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('request timeout')); }); if (data) req.write(data); req.end();
  });
}
function streamChat(payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request({ host: '127.0.0.1', port: WB_PORT, path: '/api/chat/stream', method: 'POST', timeout: 30000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, res => {
      let buf = ''; const events = [];
      res.on('data', chunk => { buf += chunk; let nl; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.trim()) try { events.push(JSON.parse(line)); } catch {} } });
      res.on('end', () => resolve(events));
    });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('stream timeout')); }); req.write(data); req.end();
  });
}

let fail = 0;
const ok = (condition, label) => { if (condition) console.log('PASS ' + label); else { fail++; console.log('FAIL ' + label); } };
let fake = null, wb = null;
const childStarted = Promise.withResolvers();
const parentWorked = Promise.withResolvers();
let stopRunId = '', helperCalls = 0;
try {
  fake = await startFakeProvider({ async handler({ messages, tools }) {
    if (messages.some(m => m.role === 'system' && String(m.content).includes('子任务执行体'))) {
      helperCalls++;
      if (messages.some(m => String(m.content).includes('STOP-ME'))) return new Promise(() => {});   // 只有停止能让它结束
      childStarted.resolve();
      await parentWorked.promise;
      return '后台子任务最终结论：' + '证据已核验。'.repeat(30);
    }
    if (!tools.length) return 'ok';
    const received = id => messages.some(m => m.role === 'tool' && m.tool_call_id === id);
    if (String(messages.findLast(m => m.role === 'user' && /STOP-CASE|ASK-MODE/.test(m.content))?.content).includes('ASK-MODE'))
      return received('ask_1') ? '我自己来修。' : toolCallFrames('orchestrate_agents', { task: '修好 code1 并跑测试', toolTier: 'exec' }, 'ask_1');
    if (messages.some(m => m.role === 'user' && String(m.content).includes('STOP-CASE'))) {
      const last = id => JSON.parse(messages.find(m => m.role === 'tool' && m.tool_call_id === id).content);
      if (received('stop_4')) return '已停止。';
      if (received('stop_3')) return toolCallFrames('orchestrate_agents', { action: 'stop', runId: stopRunId }, 'stop_4');
      if (received('stop_2')) return toolCallFrames('orchestrate_agents', { action: 'stop', runId: stopRunId }, 'stop_3');
      if (received('stop_1')) { stopRunId = last('stop_1').runId; return toolCallFrames('orchestrate_agents', { action: 'cancel', runId: stopRunId }, 'stop_2'); }
      return toolCallFrames('orchestrate_agents', { task: 'STOP-ME', agentKey: 'stoppable', toolTier: 'read', background: true }, 'stop_1');
    }
    if (messages.some(m => m.role === 'user' && String(m.content).includes('FOREIGN-RUN'))) return received('foreign_1') ? '停不了。' : toolCallFrames('orchestrate_agents', { action: 'stop', runId: stopRunId }, 'foreign_1');
    if (received('call_3')) return '父会话已汇总后台结果。';
    if (received('call_2')) {
      parentWorked.resolve();
      return toolCallFrames('wait_agents', { timeoutMs: 10000 }, 'call_3');
    }
    if (received('call_1')) {
      await childStarted.promise;
      return toolCallFrames('todo_write', { items: [{ id: 'parent-work', text: '父会话独立推进', status: 'completed' }] }, 'call_2');
    }
    return toolCallFrames('orchestrate_agents', { task: '慢速后台分析', agentKey: 'background-research', toolTier: 'read', background: true }, 'call_1');
  } });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 9, version: '2.4.1', permissionMode: 'bypass', toolLoadingMode: 'full',
    defaultWorkspace: HOME, subagentMaxPerTurn: 4, subagentMaxConcurrent: 2, agentWorkflowMaxNodes: 48,
    stewardEnabledV1: false,   // 管家的收件箱回合会引用这里的用户原话,假服务商就会替它也派一个代理
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }], activeProvider: 'fake',
  }, null, 2));
  wb = cp.spawn(process.execPath, [process.env.RUYI_TEST_SERVER_JS || 'app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
  wb.stderr.on('data', d => String(d).trim() && console.log('[wb!] ' + String(d).trim()));
  let up = null; for (let i = 0; i < 200 && !up; i++) { await sleep(150); up = await health(); }
  ok(!!up, 'workbench starts');
  const auth = { 'x-wcw-token': await token() };
  const created = await jsonRequest('POST', '/api/sessions', { title: 'background agent DAG', cwd: HOME }, auth);
  const sid = created && created.session && created.session.id;
  ok(!!sid, 'session created');
  const events = await streamChat({ sessionId: sid, message: '后台派一个慢任务，我先继续处理主线再汇总', cwd: HOME });
  const receiptAt = events.findIndex(e => e.type === 'tool_result' && !e.subagentId && e.content && e.content.background === true);
  const receipt = events[receiptAt];
  const childStartAt = events.findIndex(e => e.type === 'subagent' && e.state === 'start' && e.agentKey === 'background-research');
  const parentWorkAt = events.findIndex(e => e.type === 'tool_result' && !e.subagentId && e.id === 'call_2');
  const childEndAt = events.findIndex(e => e.type === 'subagent' && e.state === 'end' && e.agentKey === 'background-research');
  const parentWork = events[parentWorkAt]?.content;
  const waitResult = events.find(e => e.type === 'tool_result' && !e.subagentId && e.id === 'call_3');
  ok(receiptAt >= 0 && receipt.content.accepted === true && receipt.content.status === 'running' && /^run_/.test(receipt.content.runId || ''), 'background orchestrate_agents returns an immediate {runId, status:running} receipt');
  ok(parentWork?.ok === true && parentWork.count === 1, 'the parent successfully writes its independent todo');
  ok(childStartAt >= 0 && parentWorkAt > childStartAt && childEndAt > parentWorkAt, 'parent performs independent work while the child is still running');
  ok(events[childStartAt] && events[childStartAt].background === true, 'background run events are tagged background:true (own card / not the parent activity bar)');
  const waitRuns = (waitResult && waitResult.content && waitResult.content.runs) || [];
  ok(waitResult && waitResult.content && waitResult.content.settled === true && waitRuns.length === 1 && waitRuns[0].kind === 'agent_envelope' && waitRuns[0].status === 'succeeded', 'wait_agents collects the delivery envelope (settled, succeeded)');
  const node0 = waitRuns[0] && waitRuns[0].nodes && waitRuns[0].nodes[0];
  ok(node0 && node0.nodeId === 'background-research' && /后台子任务最终结论/.test(node0.summary || '') && node0.summary.length <= 1501 && !('result' in node0) && !('toolEvidence' in node0), 'envelope node carries a bounded summary, no raw result/toolEvidence');
  ok(waitRuns[0] && waitRuns[0].usage && typeof waitRuns[0].usage.durationMs === 'number' && /agent_result/.test(waitRuns[0].more || ''), 'envelope carries usage + the agent_result pointer');
  const listed = await jsonRequest('GET', `/api/agent-runs?sessionId=${encodeURIComponent(sid)}`, null, auth);
  const persisted = (listed.runs || []).find(run => run.id === (receipt && receipt.content && receipt.content.runId));
  ok(persisted && persisted.kind === 'orchestrate_agents' && persisted.background === true && persisted.nodes.some(node => node.id === 'background-research') && persisted.status === 'succeeded', 'the ad-hoc background launch is persisted (kind orchestrate_agents, background:true) and visible to the Workbench DAG');
  const result = events.find(e => e.type === 'result');
  ok(result && result.ok === true, 'parent turn completes after collection');
  // 只投递一次:wait_agents 已取走终态信封 → 账本里的完成回执被登记为已读,下一回合不再注入。
  const sess = await jsonRequest('GET', `/api/sessions/${encodeURIComponent(sid)}`, null, auth);
  const receiptRows = ((sess.session && sess.session.messages) || []).filter(m => m && m.backgroundJobId === 'agent:' + receipt.content.runId);
  ok(receiptRows.length === 1, 'exactly one hidden agent receipt row lands in the session data plane');
  ok(Array.isArray(sess.session.backgroundJobSeen) && sess.session.backgroundJobSeen.includes('agent:' + receipt.content.runId), 'envelope collected by wait_agents is marked delivered (no second injection later)');

  const stopSession = (await jsonRequest('POST', '/api/sessions', { title: 'stop a background run', cwd: HOME }, auth)).session.id;
  const stopEvents = await streamChat({ sessionId: stopSession, message: 'STOP-CASE 不用做了,把那个后台任务停掉', cwd: HOME });
  const outcome = id => (stopEvents.find(e => e.type === 'tool_result' && !e.subagentId && e.id === id) || {}).content || {};
  ok(outcome('stop_2').ok === false && /stop/.test(outcome('stop_2').error) && /retry_node/.test(outcome('stop_2').error), '5 an unknown action names the valid ones: ' + outcome('stop_2').error);
  ok(outcome('stop_3').ok === true && outcome('stop_3').stopped === true && outcome('stop_3').settled === true && outcome('stop_3').runs?.[0]?.status === 'stopped',
    '5 action:stop ends the run and hands its envelope back in the same call: ' + JSON.stringify(outcome('stop_3')).slice(0, 300));
  ok(outcome('stop_4').ok === true && outcome('stop_4').stopped === false && /已经结束/.test(outcome('stop_4').note || ''), '5 stopping it again says it had ended already');
  const stopRun = ((await jsonRequest('GET', '/api/agent-runs?sessionId=' + encodeURIComponent(stopSession), null, auth)).runs || []).find(run => run.id === stopRunId);
  ok(stopRun && stopRun.status === 'stopped', '5 the persisted run is stopped');
  await sleep(4000);   // 修前的信封会在回合结束后把会话再叫醒一次
  const after = (await jsonRequest('GET', '/api/sessions/' + encodeURIComponent(stopSession), null, auth)).session;
  ok(after.backgroundJobSeen?.includes('agent:' + stopRunId) && !after.messages.some(m => m.meta?.origin === 'agent_wake'), '5 the envelope counts as delivered: nobody is woken for a run the model stopped itself');
  // What the card of the team and of its helper is drawn from (02c): stopped, not failed, and no word of ours for it.
  const kept = after.messages.flatMap(m => m.role === 'assistant' && m.segments || []).filter(row => row.type === 'workflow' || row.type === 'subagent');
  ok(kept.length === 2 && kept.every(row => row.status === 'cancelled') && !JSON.stringify(kept).includes('workflow_stopped'), '5 the thread keeps the team and its helper as stopped: ' + JSON.stringify(kept).slice(0, 400));
  // 6) 走查 crew-5:这个对话是「每步都问」,子代理却问不了人 —— 不派出去,当场说清怎么办。
  const childCalls = helperCalls;
  const refused = (await streamChat({ sessionId: stopSession, message: 'ASK-MODE 派个代理去修', cwd: HOME, permissionMode: 'default' })).filter(e => e.type === 'tool_result' && !e.subagentId);
  ok(refused[0]?.content?.ok === false && refused[0].content.reason === 'permission_mode' && refused[0].content.startedCount === 0 && helperCalls === childCalls,
    '6 a helper that could never run its commands is not launched: ' + JSON.stringify(refused[0]?.content || null).slice(0, 300));
  const foreign = (await streamChat({ sessionId: sid, message: 'FOREIGN-RUN 停掉别的对话的任务', cwd: HOME })).find(e => e.type === 'tool_result' && e.id === 'foreign_1')?.content;
  ok(foreign && foreign.ok === false && /不属于当前会话/.test(foreign.error || ''), '5 a run of another conversation is out of reach: ' + JSON.stringify(foreign).slice(0, 200));
} catch (e) { fail++; console.log('ERROR ' + (e && e.stack || e)); }
finally { childStarted.resolve(); parentWorked.resolve(); killp(wb); if (fake) await fake.close(); await sleep(250); fs.rmSync(HOME, { recursive: true, force: true }); }
console.log('\nSPAWN BACKGROUND DAG E2E: ' + (fail ? `FAIL (${fail})` : 'ALL PASS'));
process.exitCode = fail ? 1 : 0;
})().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
