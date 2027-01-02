#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home');
// Real HTTP router, steward tool loop and worker turns. Both upstreams are local scripted peers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { createRunner } = require('./lib/harness');
const { fixtureChildEnv } = require('./lib/fixture-home');
const { getFreePort } = require('./free-port');
const { startFakeAnthropic, messageEvents } = require('./lib/fake-anthropic-provider');

const t = createRunner('STEWARD PROVIDER HANDOFF');
const wb = path.resolve(__dirname, '../ruyi-workbench');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-handoff-'));
const data = path.join(home, 'data'), work = path.join(home, 'workspace');
const worker = 'claude-sonnet-4-6', other = 'claude-opus-4-6', planner = 'gpt-handoff';
const open = 'steward_thread_new', relay = 'steward_thread_continue';
const json = raw => { try { return JSON.parse(raw); } catch { return null; } };
const say = (acts = [], actions = []) => JSON.stringify({ say: '请查看本轮回执。', why: '', acts, actions });
const plans = [], sent = [], errors = [];
let port, child, target, token = '';

function respond(res, stream, call, text) {
  const item = call ? { type: 'function_call', id: 'fc_' + call.id, call_id: call.id, name: call.tool, arguments: JSON.stringify(call.args) }
    : { type: 'message', id: 'msg_fixture', role: 'assistant', content: [{ type: 'output_text', text }] };
  const response = { id: 'resp_fixture', status: 'completed', output: [item], usage: { input_tokens: 200, output_tokens: 12 } };
  if (!stream) {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(response));
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  let seq = 0;
  const event = (type, fields) => res.write('data: ' + JSON.stringify({ type, sequence_number: seq++, ...fields }) + '\n\n');
  event('response.output_item.added', { output_index: 0, item: call ? { ...item, arguments: '' } : { ...item, content: [] } });
  if (call) {
    const split = Math.floor(item.arguments.length / 2);
    for (const delta of [item.arguments.slice(0, split), item.arguments.slice(split)]) {
      event('response.function_call_arguments.delta', { output_index: 0, item_id: item.id, delta });
    }
  } else event('response.output_text.delta', { output_index: 0, item_id: item.id, delta: text });
  event('response.output_item.done', { output_index: 0, item });
  event('response.completed', { response });
  res.end();
}

const responses = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: planner }] }));
    assert.equal(req.url, '/v1/responses');
    assert.equal(req.headers.authorization, 'Bearer planner-fixture');
    let raw = '';
    req.setEncoding('utf8');
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    assert.equal(body.model, planner);
    const steward = !!body.tools?.some(x => x.name === open);
    sent.push({ body, raw, steward });
    if (!steward || !body.stream) return respond(res, body.stream, null, body.stream ? 'HOME_ONLY' : '{}');
    const plan = plans[0];
    if (!plan) return respond(res, true, null, say());
    plan.turns.push(body);
    if (plan.call && plan.turns.length === 1) return respond(res, true, plan.call);
    if (plan.call) {
      const result = body.input.find(x => x.type === 'function_call_output' && x.call_id === plan.call.id);
      plan.receipt = json(result?.output);
    }
    plans.shift();
    if (plan.call?.failConfirmation) {
      res.writeHead(400, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { type: 'invalid_request_error', message: 'Fixture rejected the final acknowledgement.' } }));
    }
    respond(res, true, null, say(plan.acts, plan.actions));
  } catch (e) { errors.push(e); res.writeHead(400); res.end('bad fixture request'); }
});

async function request(route, payload, expected = 200) {
  const r = await fetch('http://127.0.0.1:' + port + route, {
    method: payload ? 'POST' : 'GET', signal: AbortSignal.timeout(20000),
    headers: { 'x-wcw-token': token, 'content-type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const raw = await r.text();
  assert.equal(r.status, expected, route + ': ' + raw.slice(0, 400));
  return json(raw) || raw.split('\n').map(json).find(e => e?.type === 'steward_reply');
}
async function waitFor(read, note, ms = 30000) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (errors.length) throw errors[0];
    if (child.exitCode !== null) throw Error('Workbench exited early');
    const found = await read();
    if (found) return found;
    await sleep(80);
  }
  throw Error('Timed out: ' + (typeof note === 'function' ? note() : note));
}
async function start() {
  fs.mkdirSync(data); fs.mkdirSync(work);
  await new Promise((resolve, reject) => responses.once('error', reject).listen(0, '127.0.0.1', resolve));
  target = await startFakeAnthropic({ handler: req => {
    const latest = JSON.stringify(req.messages.at(-1));
    if (req.stream && latest.includes('DENY_FIXTURE')) {
      return { status: 403, json: { type: 'error', error: { type: 'permission_error', message: 'Not a Claude Code client' } } };
    }
    if (req.stream && JSON.stringify(req.messages).includes('HANDOFF_AUTO_CHECK')) {
      const results = req.messages.flatMap(m => Array.isArray(m.content) ? m.content : []).filter(b => b.type === 'tool_result');
      const calls = [
        { id: 'fixture_write', name: 'file_write', input: { path: 'handoff.txt', content: 'HANDOFF_READ_VERIFIED' } },
        { id: 'fixture_read', name: 'powershell_run', input: { command: 'Get-Content -Raw -LiteralPath ./handoff.txt' } },
      ];
      if (results.length < calls.length) return messageEvents({ model: worker, toolUses: [calls[results.length]] });
      const read = results.find(b => b.tool_use_id === 'fixture_read');
      const ok = read && !read.is_error && JSON.stringify(read.content).includes('HANDOFF_READ_VERIFIED');
      return messageEvents({ model: worker, text: ok ? 'READ_BACK_OK' : 'READ_BACK_FAILED' });
    }
    const text = !req.stream ? '{}' : latest.includes('FOLLOW_FIXTURE') ? 'SECOND_FIXTURE' : 'FIRST_FIXTURE';
    return messageEvents({ model: req.body.model, text });
  } });
  const common = { type: 'openai-compat', contextWindow: 1000000 };
  const config = {
    configSchema: 14, permissionMode: 'auto', activeProvider: 'plan', defaultWorkspace: work,
    stewardEnabledV1: true, stewardProviderId: 'plan', stewardModel: planner, stewardThreadBriefV1: false,
    stewardThreadModels: { strong: { providerId: 'plan', model: planner }, fast: { providerId: 'worker', model: other } },
    stewardPollMs: 120000, stewardMaxTurnsPerHour: 100, stewardWorkspaceRoot: path.join(home, 'threads'),
    workspaces: [{ path: work, read: true, write: true, execute: false }],
    autoImportClaudeCodeMcp: false, enableMcpDropIn: false, includeWorkbenchMcp: false, externalMcpServers: [],
    desktopMcp: { enabled: false, autodetect: false }, searchBackend: { type: 'none' }, searchBackendMigrated: true,
    providers: [
      { ...common, id: 'plan', label: 'Planner', apiStyle: 'responses', baseUrl: 'http://127.0.0.1:' + responses.address().port + '/v1',
        apiKey: 'planner-fixture', model: planner, models: [{ id: planner, label: 'Planner' }] },
      { ...common, id: 'worker', label: 'Claude 本地', apiStyle: 'anthropic', baseUrl: target.url + '/anthropic/v1/messages',
        anthropicAuth: 'x-api-key', apiKey: 'worker-fixture', model: other, models: [{ id: other, label: 'Opus' }, { id: worker, label: 'Sonnet' }, { id: 'fixture-voice', label: 'Voice', caps: ['asr-stream'] }] },
    ],
  };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
  port = await getFreePort();
  // PSModuleAnalysisCachePath: where a computer keeps what PowerShell knows of its modules. Without it PowerShell reads all of them again before its
  // first command: 17 seconds on GitHub's machines, which have some hundred, and the answer of the thread came later than the test waited.
  const baseEnv = Object.fromEntries(['PATH', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'LANG', 'PSModuleAnalysisCachePath']
    .filter(k => process.env[k] !== undefined).map(k => [k, process.env[k]]));
  child = spawn(process.execPath, ['-r', path.join(__dirname, 'lib', 'quiet-inbox.cjs'), 'app/server.js', 'serve', '--port', String(port)], {
    cwd: wb, windowsHide: true, stdio: 'ignore',
    env: { ...fixtureChildEnv({ baseEnv }), WIN_CLAUDE_WORKBENCH_HOME: data, RUYI_HOME: data },
  });
  await waitFor(async () => {
    try {
      token = JSON.parse(fs.readFileSync(path.join(data, 'runtime.json'), 'utf8')).token;
      return token && await request('/health');
    } catch { return false; }
  }, 'startup');
}

const threadIds = () => fs.readdirSync(path.join(data, 'sessions')).filter(f => /^sess_.*\.json$/.test(f));
const turns = () => target.requests.filter(r => r.stream);
const newArgs = (userText, extra = {}) => ({ title: '交接样本', cwd: work, tier: 'strong', provider: 'Claude 本地', model: 'Sonnet',
  brief: { userText, goal: '只给一句回答，不调用工具。' }, ...extra });
async function ask(message, call, acts, actions) {
  const plan = { call, acts, actions, turns: [] };
  plans.push(plan);
  const reply = await request('/api/steward/message', { message });
  assert.ifError(errors[0]);
  assert.equal(reply?.type, 'steward_reply');
  assert.equal(plans.length, 0, JSON.stringify(reply).slice(0, 500));
  assert.equal(plan.turns.length, call ? 2 : 1);
  return { reply, receipt: plan.receipt };
}
async function answered(id, text, model, ms) {
  const from = Date.now();
  let row;
  const session = await waitFor(async () => {
    row = await request('/api/sessions/' + id);
    if (row.relay || !row.session?.messages.some(m => m.role === 'assistant')) return false;
    const last = row.session.messages.filter(m => m.role === 'assistant').at(-1);
    assert.equal(last.content, text, JSON.stringify(last).slice(0,500));
    return row.session;
  }, () => `${id} ${text} after ${Date.now() - from} ms; running: ${!!row.relay}; asked: ${turns().slice(-3).map(r => JSON.stringify(r.body.messages.at(-1)).slice(0, 300)).join(' | ')}`, ms);
  assert.deepEqual(session.engineRoute, { engine: 'openai', providerId: 'worker', model });
  const last = turns().at(-1);
  assert.equal(last.url, '/anthropic/v1/messages');
  assert.equal(last.headers['x-api-key'], 'worker-fixture');
  assert.equal(last.headers['anthropic-version'], '2023-06-01');
  assert.equal(last.headers.authorization, undefined);
  assert.equal(last.body.model, model);
  assert.ok(last.body.system && !last.body.input && !last.body.instructions);
  assert.doesNotMatch(last.raw, /planner-fixture|steward_thread_new|function_call_output/);
  return last;
}

async function run() {
  await start();
  const words = '新任务：请用 Claude 本地的 Sonnet 新开线程说明 DIRECT_FIXTURE 的意义。';
  const choice = { kind: 'tool', tool: open, label: '交给 Sonnet', args: newArgs(words) };
  const alias = { ...choice, args: { ...choice.args, provider: 'worker', model: worker } };
  const different = { ...alias, args: { ...alias.args, model: other } };
  const direct = await ask(words, { tool: open, id: 'direct', args: choice.args }, [alias, different], [{ tool: open, args: alias.args }]);
  assert.equal(direct.receipt?.ok, true);
  const id = direct.receipt.sessionId;
  assert.deepEqual(direct.receipt.engine, { providerId: 'worker', model: worker });
  assert.equal(direct.receipt.dispatch, 'accepted');
  assert.equal(direct.receipt.followUp.sessionId, id);
  const launches = direct.reply.actions.filter(a => a.tool === open);
  assert.equal(launches.length, 1);
  const displayed = launches[0].result;
  assert.equal(displayed.sessionId, id);
  assert.deepEqual(displayed.engine, direct.receipt.engine);
  assert.equal(displayed.tier, 'strong');
  assert.equal(displayed.dispatch, 'accepted');
  const state = await request('/api/steward/state');
  assert.deepEqual(state.lastReply.actions.find(a => a.result?.sessionId === id)?.result, displayed);
  const saved = (await request('/api/sessions/steward')).session;
  const stored = saved.messages.findLast(m => m.steward?.actions?.some(a => a.result?.sessionId === id));
  assert.deepEqual(stored.steward.actions.find(a => a.result?.sessionId === id)?.result, displayed);
  assert.deepEqual(direct.reply.acts.filter(a => a.tool === open).map(a => a.args.model), [other]);
  assert.equal(threadIds().length, 1);
  const first = await answered(id, 'FIRST_FIXTURE', worker);
  t.ok(first.raw.includes('DIRECT_FIXTURE'), 'Responses returns the actual Claude route and folds duplicate actions and proposals by resolved IDs');
  const update = '让刚才那条线程再解释 FOLLOW_FIXTURE。';
  const follow = await ask(update, { tool: relay, id: 'follow', args: { sessionId: id, message: update } });
  assert.equal(follow.receipt?.sessionId, id);
  const second = await answered(id, 'SECOND_FIXTURE', worker);
  assert.match(second.raw, /FIRST_FIXTURE/);
  assert.match(second.raw, /FOLLOW_FIXTURE/);
  t.ok(threadIds().length === 1, 'follow-up reuses the same session, provider, model and conversation');
  const proposal = '先提议用 Claude 本地的 Sonnet 新建线程，不要立即执行。';
  const suggested = { kind: 'tool', label: '交给 Sonnet', tool: open, args: newArgs(proposal) };
  const offer = await ask(proposal, null, [suggested]);
  assert.equal(threadIds().length, 1);
  const act = offer.reply.acts.find(a => a.tool === open);
  assert.equal(act?.args.model, 'Sonnet');
  assert.equal(act.args.provider, 'Claude 本地');
  const origin = { createdAt: offer.reply.createdAt, index: offer.reply.acts.indexOf(act) };
  for (const changed of [{ ...origin, index: 99 }, { ...origin, createdAt: direct.reply.createdAt }, null]) {
    await request('/api/steward/act', { act, origin: changed }, 400);
  }
  await request('/api/steward/act', { act: { ...act, args: { ...act.args, model: other } }, origin }, 400);
  assert.equal(threadIds().length, 1);
  const press = attemptId => request('/api/steward/act', { act, origin, attemptId });
  const [accepted, replayed] = await Promise.all([press(), press('offer_once_fixture')]);
  assert.equal(accepted.executed && replayed.executed, true);
  assert.equal(accepted.result.sessionId, replayed.result.sessionId);
  await answered(accepted.result.sessionId, 'FIRST_FIXTURE', worker);
  const actions = (await request('/api/steward/state')).lastReply.actions;
  assert.equal(actions.length, 1);
  assert.equal(actions[0].originIndex, origin.index);
  assert.equal(actions[0].result.sessionId, accepted.result.sessionId);
  assert.deepEqual(actions[0].result.engine, { providerId: 'worker', model: worker });
  assert.equal(actions[0].result.dispatch, 'accepted');
  assert.doesNotMatch(JSON.stringify(actions), /userText|undoRef|workspace|question|先提议|交接样本/);
  t.ok(threadIds().length === 2, 'matching proposal dispatches once across concurrent clients and keeps a minimal receipt');
  for (const extra of [{ provider: '' }, { model: 'not-listed' }, { model: 'fixture-voice' }, { model: 'Voice' }]) {
    const rejected = await request('/api/steward/act', { act: { ...act, args: { ...act.args, ...extra } } });
    assert.equal(rejected.executed, false);
    assert.equal(threadIds().length, 2);
  }
  t.ok(turns().length === 3, 'model-only, unlisted and speech selections are refused before thread creation');
  const fast = '新任务：开一条快速线程，简述 FAST_FIXTURE。';
  const preset = await ask(fast, { tool: open, id: 'fast', args: newArgs(fast, { tier: 'fast', provider: undefined, model: undefined }) });
  assert.deepEqual(preset.receipt.engine, { providerId: 'worker', model: other });
  const defaulted = await answered(preset.receipt.sessionId, 'FIRST_FIXTURE', other);
  t.ok(defaulted.raw.includes('FAST_FIXTURE'), 'an omitted override uses the configured fast tier instead of the steward model');
  const priorReply = (await request('/api/sessions/steward')).session.messages.find(m => m.createdAt === origin.createdAt && m.role === 'assistant');
  assert.deepEqual(priorReply.steward.actions, actions);
  assert.deepEqual(priorReply.steward.acts[origin.index], act);
  const repeated = await request('/api/steward/act', { act: priorReply.steward.acts[origin.index], origin });
  assert.equal(repeated.replayed, true);
  assert.equal(repeated.result.sessionId, accepted.result.sessionId);
  assert.deepEqual((await request('/api/steward/state')).lastReply.actions, preset.reply.actions);
  t.ok(threadIds().length === 3 && turns().length === 4, 'a refreshed old button replays its receipt without dispatching or changing the latest answer');
  const refused = '新任务：用 Claude 本地的 Sonnet 新建线程，简述 DENY_FIXTURE。';
  const denied = await ask(refused, { tool: open, id: 'denied', args: newArgs(refused) });
  const outcome = await waitFor(async () => {
    const row = await request('/api/sessions/' + denied.receipt.sessionId);
    return !row.relay && row.session?.turnSeq && row.session;
  }, 'denied');
  assert.equal(denied.receipt.dispatch, 'accepted');
  assert.equal(outcome.stewardLastTurn.ok, false);
  assert.equal(outcome.stewardLastTurn.errorClass, 'provider_misconfigured');
  assert.match(JSON.stringify(outcome.messages), /Anthropic Messages/);
  assert.equal(turns().filter(r => r.raw.includes('DENY_FIXTURE')).length, 1);
  assert.equal(sent.filter(r => r.steward && r.body.stream).length, 9);
  // The worker accepted the brief but the steward cannot finish its own answer.
  const before = threadIds().length, previous = turns().length;
  const wordsAfter = '新任务：用 Claude 本地的 Sonnet 新建线程，解释 ACK_FIXTURE。';
  const failed = await ask(wordsAfter, { tool: open, id: 'ack', args: newArgs(wordsAfter), failConfirmation: true });
  assert.equal(failed.reply.error, 'steward.turn_failed');
  assert.equal(failed.receipt?.dispatch, 'accepted');
  const workerId = failed.receipt.sessionId;
  const task = await answered(workerId, 'FIRST_FIXTURE', worker);
  assert.match(task.raw, /ACK_FIXTURE/);
  const refreshed = (await request('/api/sessions/steward')).session.messages.findLast(m => m.role === 'assistant');
  for (const receipts of [failed.reply.actions, refreshed.stewardReceipts]) {
    const created = receipts.filter(row => row.tool === open);
    assert.equal(created.length, 1);
    assert.equal(created[0].result.sessionId, workerId);
    assert.deepEqual(created[0].result.engine, { providerId: 'worker', model: worker });
    assert.equal(created[0].result.dispatch, 'accepted');
  }
  assert.equal(threadIds().length, before + 1);
  assert.equal(turns().length, previous + 1);
  t.ok(sent.filter(r => r.steward && r.body.stream).length === 11, 'a failed steward confirmation preserves the one accepted Sonnet launch live and on refresh');
  assert.ifError(errors[0]);
  assert.ifError(target.errors[0]);
  t.ok(!sent.some(r => !r.steward && r.body.stream), 'a Claude Code-only refusal is a failed worker turn with no failover');
  if (process.platform === 'win32') {
    await request('/api/config', { permissionMode: 'bypass', confirm: true });
    const note = '新任务：用 Claude 本地的 Sonnet 开一个新工作区，写入 HANDOFF_AUTO_CHECK 测试文件并用 PowerShell 读回。';
    const args = newArgs(note, { cwd: undefined, brief: { userText: note, goal: '写入测试文件，执行命令验证内容。' } });
    const prior = turns().length;
    const accepted = await ask(note, { tool: open, id: 'automatic', args });
    assert.equal(accepted.receipt?.dispatch, 'accepted');
    const launched = accepted.receipt.sessionId;
    await answered(launched, 'READ_BACK_OK', worker, 90000);   // a real program has to start here: as long as the tool itself gives it, and a little
    const created = (await request('/api/sessions/' + launched)).session;
    assert.ok(path.resolve(created.cwd).startsWith(path.join(home, 'threads') + path.sep));
    assert.equal(fs.readFileSync(path.join(created.cwd, 'handoff.txt'), 'utf8'), 'HANDOFF_READ_VERIFIED');
    assert.equal(turns().length, prior + 3);
    assert.ifError(target.errors[0]);
    t.ok(created.stewardLastTurn.ok, 'a Responses steward opens one fully automatic Messages thread that writes and reads back its file via PowerShell');
  }
  assert.ok(!sent.some(r => /\[(收件箱|Inbox)\]/.test(r.raw)), 'the steward has looked into his inbox in the middle of this test (lib/quiet-inbox.cjs)');
}

run().catch(e => t.fail(e.stack)).finally(async () => {
  if (child && child.exitCode === null) {
    const exit = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await exit;
  }
  responses.closeAllConnections();
  await new Promise(resolve => responses.close(resolve));
  await target?.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  t.done();
});
