'use strict';
require('./lib/self-isolate-home.js');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { requestJson } = require('./lib/lifetime-loopback-json.cjs');
const { releaseEnvironment } = require('./lib/release-checks');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port');

const t = createRunner('AGENT FAILED NODE RETRY');
async function until(label, read) {
  const end = Date.now() + 20000;
  do { const value = await read(); if (value) return value; await delay(50); } while (Date.now() < end);
  throw Error(label + ' timed out');
}
async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-failed-retry-'));
  const home = path.join(dir, 'data'), project = path.join(dir, 'project');
  fs.mkdirSync(home); fs.mkdirSync(project);
  const requests = [];
  let requestedRetry, observedRetry;
  const fake = id => startFakeProvider({ handler(r) {
    // 开工说明里会列出别人在做什么(08 agentPeerBrief):按任务名认人时只看自己的那一段。
    const text = JSON.stringify(r.messages).replace(/\\n\\n同时在做的其他部分.*?(?=\\n\\n|")/g, '');
    requests.push({ id, text, model: r.body.model });
    if (id === 'old' && text.includes('MAIN-AGENT-RETRY')) {
      const result = r.messages.find(m => m.role === 'tool' && m.tool_call_id === 'retry_current');
      if (result) {
        observedRetry = JSON.parse(result.content);
        return textFrames('Retry received.');
      }
      return toolCallFrames('orchestrate_agents', requestedRetry, 'retry_current');
    }
    if (text.includes('JSON 修复器')) return textFrames('{"ok":true}');
    if (text.includes('RETRY-ROOT')) return textFrames(id === 'old' ? '{"partial":true}' : 'not valid json');
    if (id==='old' && text.includes('UNRELATED-FAILURE')) return { status: 404, json: { error: { message: 'model_not_found' } } };
    return textFrames('done');
  } });
  const old = await fake('old'), next = await fake('new');
  let child;
  try {
    const provider = (id, url) => ({ id, label: id, type: 'openai-compat', baseUrl: url, apiKey: 'secret-' + id,
      model: id + '-default', models: [{ id: id + '-default' }, { id: id + '-alternate' }] });
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 8, permissionMode: 'bypass', defaultWorkspace: project,
      subagentMaxPerTurn: 16, subagentBudgetMigrated: true, subagentMaxConcurrent: 2, agentAutoWake: false, agentWorkflowMaxNodes: 16,
      providers: [provider('old', old.url), provider('new', next.url)], activeProvider: 'old' }));
    const pkg = path.resolve(__dirname, '../ruyi-workbench'), port = await getFreePort();
    const env = { ...releaseEnvironment(path.join(dir, 'user'), home), WCW_TEST_NO_NET_ANCHORS: '1', WCW_NO_BROWSER: '1' };
    const server = process.env.RUYI_TEST_SERVER_JS || path.join(pkg, 'app/server.js');
    const start = () => {
      child = spawn(process.execPath, [server, 'serve', '--port', String(port)], { cwd: pkg, env, stdio: 'ignore', windowsHide: true });
      return until('isolated service startup', () => {
        if (child.exitCode !== null) throw Error('test server exited');
        const file = path.join(home, 'runtime.json'), rt = fs.existsSync(file) && JSON.parse(fs.readFileSync(file));
        return rt?.pid === child.pid && rt.token;
      });
    };
    const stop = async () => {
      if (child.exitCode !== null) return;
      const exited = new Promise(resolve => child.once('close', resolve));
      killOwnTree(child); await exited;
    };
    let token = await start();
    const api = async (route, body) => (await requestJson('http://127.0.0.1:' + port, token, route, body, 30000)).value;
    const sid = (await api('/api/sessions', { title: 'retry', cwd: project })).session.id;
    // 「每步都问」档:重跑要先征得同意。能直接新开的档位(改文件不问 / 智能自动 / 全自动)不再问,见文末与 unit。
    const ask = mode => fetch('http://127.0.0.1:' + port + '/api/sessions/' + sid, { method: 'PATCH', headers: { 'x-wcw-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ permissionMode: mode, confirm: true }) });
    await ask('default');
    const first = await api('/api/agent-workflow/launch', { sessionId: sid, token, envelope: true, nodes: [
      { id: 'root', task: 'RETRY-ROOT', outputSchema: { type: 'object', required: ['ok'] } },
      { id: 'down', task: 'NORMAL-DOWN', dependsOn: ['root'] },
      { id: 'leaf', task: 'NORMAL-LEAF', dependsOn: ['down'] },
      { id: 'observer', task: 'ALL-SETTLED', dependsOn: ['root'], dependencyPolicy: 'all_settled' },
      { id: 'other', task: 'INDEPENDENT' },
      { id: 'unrelated', task: 'UNRELATED-FAILURE' },
    ] });
    assert.equal(first.status, 'partial', JSON.stringify(first));
    const failure = first.nodes[0].failure;
    assert.deepEqual(failure, { kind: 'task', errorClass: 'schema_failed', attempt: 1, remaining: 2 });
    assert.equal(first.nodes.at(-1).failure.kind, 'capability');
    const observer = requests.find(row => row.text.includes('ALL-SETTLED'));
    t.ok(observer?.text.includes('schema_failed') && observer.text.includes('partial'), 'all_settled sees both failure reason and partial output');
    const route = '/api/agent-runs/' + first.runId;
    const retry = args => api(route, { sessionId: sid, action: 'retry_node', nodeId: 'root', ...args });
    const run = () => api(route + '?sessionId=' + sid).then(out => out.run);
    const settle = () => until('retry settlement', async () => { const r = await run(); return ['partial', 'succeeded', 'failed'].includes(r.status) && !r.live && r; });
    const permission = () => until('permission inbox', async () =>
      (await api('/api/interventions?sessionId=' + sid)).pending.find(p => p.toolName === 'retry_node' && p.deliverable));
    const decide = (id, behavior, extra = {}) => api('/api/permission/decision', { requestId: id, behavior, ...extra });
    assert.equal((await retry({ nodeId: '' })).ok, false);
    assert.equal((await retry({ provider: 'not-configured' })).reason, 'provider_unavailable');
    assert.equal((await retry({ nodeId: 'other', model: 'new-alternate' })).reason, 'not_failed');
    assert.equal((await retry({ expectedAttempt: 2 })).reason, 'stale_attempt');
    const change = { expectedAttempt: 1, provider: 'new', model: 'new-alternate', taskAmend: 'NEW-INSTRUCTION', confirmed: true };
    const denied = retry(change), firstPrompt = await permission();
    assert.equal(firstPrompt.input.to.model, 'new-alternate');
    assert.ok(!JSON.stringify(firstPrompt).includes('secret-new'));
    assert.deepEqual(firstPrompt.input.reset, ['root', 'down', 'leaf']);
    assert.equal((await retry(change)).reason, 'run_busy');
    assert.equal((await decide(firstPrompt.id, 'allow', { updatedInput: { model: 'altered' } })).ok, false);
    assert.equal((await decide(firstPrompt.id, 'deny')).ok, true);
    assert.equal((await denied).reason, 'permission_denied');
    const cli = retry({ engine: 'claude' }), cliPrompt = await permission();
    assert.equal(cliPrompt.input.to.engine, 'claude');
    await decide(cliPrompt.id, 'deny');
    assert.equal((await cli).reason, 'permission_denied');
    t.ok(next.requests.length === 0 && (await run()).nodes[0].attempts === 1, 'spoofed approvals, duplicate requests and CLI denial spend no attempts or provider calls');
    const accepted = retry(change);
    assert.equal((await decide((await permission()).id, 'allow')).ok, true);
    const response = await accepted;
    assert.equal(response.accepted, true, JSON.stringify(response));
    const done = await settle();
    assert.deepEqual(done.nodes.map(n => n.status), ['succeeded', 'succeeded', 'succeeded', 'succeeded', 'succeeded', 'failed']);
    assert.deepEqual(done.nodes.map(n => n.attempts), [2, 1, 1, 1, 1, 1]);
    assert.equal(done.providerId, 'old');
    assert.equal(done.nodes[0].providerId, 'new');
    assert.equal(done.nodes[0].retryHistory[0].errorClass, 'schema_failed');
    assert.equal(done.nodes[0].jsonRepaired, true);
    const moved = requests.filter(row => row.id === 'new');
    assert.equal(moved.length, 2);
    assert.ok(moved[0].text.includes('NEW-INSTRUCTION') && moved[1].text.includes('JSON 修复器'));
    t.ok(moved.every(row => row.model === 'new-alternate'), 'only the failed node and its JSON repair switch route, previously blocked successors keep their own model');
    for (let attempt = 1; attempt <= 2; attempt++) {
      const result = retry({ nodeId: 'unrelated', expectedAttempt: attempt, model: 'old-alternate', ...(attempt === 1 ? { taskAmend: 'ONCE-ONLY' } : {}) });
      assert.equal((await decide((await permission()).id, 'allow')).ok, true);
      assert.equal((await result).remaining, 2 - attempt);
      const after = await settle();
      assert.equal(requests.filter(row => row.text.includes('UNRELATED-FAILURE')).at(-1).text.includes('ONCE-ONLY'), attempt === 1);
      assert.equal(after.nodes.at(-1).attempts, attempt + 1);
      assert.equal(after.nodes[0].attempts, 2);
      assert.equal((await retry({ nodeId: 'unrelated', expectedAttempt: attempt })).reason, 'stale_attempt');
    }
    t.ok((await ask('')).ok, 'the thread follows the global mode again');   // 每步都问的线程派不出能写能跑的节点:先派好,再收紧
    const unsafe = await api('/api/agent-workflow/launch', { sessionId: sid, token, envelope: true, nodes: [
      { id: 'read', task: 'UNRELATED-FAILURE' },
      { id: 'cli', task: 'NEVER-RUN', engine: 'claude', dependsOn: ['read'] },
      { id: 'writer', task: 'NEVER-RUN', toolTier: 'exec', dependsOn: ['read'] },
    ] });
    await ask('default');
    const blocked = api('/api/agent-runs/' + unsafe.runId, { action: 'retry_node', sessionId: sid, nodeId: 'read', expectedAttempt: 1 });
    const blockedPrompt = await Promise.race([permission(), blocked.then(r => { throw Error("no prompt: " + JSON.stringify([r, unsafe]).slice(0, 900)); })]);
    assert.deepEqual(blockedPrompt.input.routes.map(r => [r.nodeId, r.engine, r.toolTier]), [
      ['read', 'openai', 'read'], ['cli', 'claude', 'read'], ['writer', 'openai', 'exec'],
    ]);
    assert.equal((await decide(blockedPrompt.id, 'deny')).ok, true);
    t.ok((await blocked).reason === 'permission_denied', 'a same-route read retry still asks before unlocking CLI and exec successors');
    await stop(); token = await start();
    t.ok((await retry({ nodeId: 'unrelated', expectedAttempt: 3 })).reason === 'retry_unavailable', 'per-node retry budget survives restart');
    // The parent receives a structured failure and can ask for a different route. In a turn that asks at every step the user confirms it.
    const chat = (await api('/api/sessions', { title:'coordinator', cwd:project })).session.id;
    const failed = await api('/api/agent-workflow/launch', { sessionId:chat, token, envelope:true,
      nodes:[{id:'step',task:'UNRELATED-FAILURE'},{id:'follow',task:'DOWNSTREAM',dependsOn:['step']}] });
    requestedRetry = { action:'retry_node', runId:failed.runId, nodeId:'step', provider:'new', model:'new-alternate',
      expectedAttempt:failed.nodes[0].failure.attempt };
    const previousCalls=next.requests.length;
    const chatCall=fetch('http://127.0.0.1:'+port+'/api/chat/stream',{
      method:'POST', headers:{ 'x-wcw-token':token,'content-type':'application/json' },
      body:JSON.stringify({sessionId:chat,cwd:project,permissionMode:'default',message:'MAIN-AGENT-RETRY 重试失败的子代理节点'}),
      signal:AbortSignal.timeout(45000),
    }).then(response=>response.text());
    const prompt=await until('model retry confirmation',async()=>{
      if (observedRetry) throw Error(JSON.stringify(observedRetry));
      return (await api('/api/interventions?sessionId='+chat)).pending.find(p=>p.toolName==='retry_node'&&p.deliverable);
    });
    assert.equal(next.requests.length,previousCalls);
    assert.equal(prompt.input.to.provider,'new');
    assert.equal(prompt.input.permissionMode,'default');
    assert.equal((await decide(prompt.id,'allow')).ok,true);
    const events=await chatCall;
    assert.ok(observedRetry?.accepted && observedRetry.runId===failed.runId,events.slice(-600));
    const repaired=await until('rerun from parent',async()=>{
      const record=(await api('/api/agent-runs/'+failed.runId+'?sessionId='+chat)).run;
      return record.status==='succeeded' && record;
    });
    assert.deepEqual(repaired.nodes.map(n=>n.attempts),[2,1]);
    t.ok(next.requests.length===previousCalls+1,'parent retry_node waits for consent, changes one provider and unblocks its downstream');
    // 同一件事在「全自动 / 智能自动」回合里不再问:模型本来就能直接新开这样一组。
    observedRetry = null;
    const free = (await api('/api/sessions', { title:'free', cwd:project })).session.id;
    const lost = await api('/api/agent-workflow/launch', { sessionId:free, token, envelope:true, nodes:[{id:'step',task:'UNRELATED-FAILURE',toolTier:'exec'}] });
    requestedRetry = { action:'retry_node', runId:lost.runId, nodeId:'step', provider:'new', model:'new-alternate', expectedAttempt:lost.nodes[0].failure.attempt };
    await (await fetch('http://127.0.0.1:'+port+'/api/chat/stream',{ method:'POST', headers:{ 'x-wcw-token':token,'content-type':'application/json' },
      body:JSON.stringify({sessionId:free,cwd:project,permissionMode:'auto',message:'MAIN-AGENT-RETRY 重试失败的子代理节点'}), signal:AbortSignal.timeout(45000) })).text();
    const asked = (await api('/api/interventions?sessionId='+free)).pending.filter(p=>p.toolName==='retry_node');
    t.ok(observedRetry?.accepted === true && !asked.length, 'in automatic mode the parent runs a failed command node again by itself ' + JSON.stringify([observedRetry, asked.length]).slice(0, 300));
    await until('the free rerun', async () => (await api('/api/agent-runs/'+lost.runId+'?sessionId='+free)).run.status === 'succeeded');
    await stop();
    assert.deepEqual([...old.errors, ...next.errors], []);
  } finally {
    if (child && child.exitCode === null) killOwnTree(child);
    await old.close(); await next.close();
    assert.equal(path.dirname(fs.realpathSync(dir)), fs.realpathSync(os.tmpdir()));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 });
  }
}
main().catch(e => t.fail(e.stack || String(e))).finally(() => t.done({ exit: true }));
