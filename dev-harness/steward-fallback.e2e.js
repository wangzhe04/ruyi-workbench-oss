'use strict';
require('./lib/self-isolate-home');
// Real runner and provider adapters. Both endpoints and credentials live in this isolated test.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames } = require('./lib/fake-openai-provider');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-fallback-')), cwd = path.join(home, 'work');
fs.mkdirSync(cwd);
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'HOME', 'USERPROFILE']) process.env[key] = home;
process.env.WCW_TEST_NO_NET_ANCHORS = '1';
const t = createRunner('STEWARD FALLBACK'), { ok } = t;
const first = [], second = [], middle = [];
const reply = say => JSON.stringify({ say, why: '测试', acts: [], actions: [] });
let scenario, app, backup, primary, standby;
// The service answers, but not for this key, account or client. It gets one request; then the next choice of the list is asked.
// Some services say it with another status, or inside a 200 answer: [status, error, status in the receipt, reason].
const REFUSED = {
  auth: [401, { message: 'Invalid API key' }, 401, 'refused'], organization: [403, { message: 'Your organization does not have access to this model' }, 403, 'refused'],
  restricted: [403, { message: 'Not a Claude Code client' }, 403, 'refused'], credit: [402, { message: 'Payment required' }, 402, 'credit'],
  quota: [429, { code: 'insufficient_quota', message: 'You exceeded your current quota' }, 429, 'credit'], arrears: [400, { code: 'Arrearage', message: 'Access denied' }, 400, 'credit'],
  inside: [200, { code: 'access_denied', message: 'denied' }, 403, 'refused'], balance: [200, { code: 'insufficient_balance', message: 'denied' }, 402, 'credit'],
};
// What the model did before it was refused must not be asked for a second time.
const WORKED = { status: 'failed', error: { code: 'insufficient_quota', message: 'no quota' }, output: [{ type: 'function_call', call_id: 'c1', name: 'steward_state', arguments: '{}', status: 'completed' }] };

async function responses(req, res) {
  if (req.url.includes('/messages')) {   // the Messages route: a gateway that lets only Claude Code in, and says so with a 400
    first.push({ scenario });
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'This credential is only authorized for use with Claude Code' } }));
    return;
  }
  if (!req.url.endsWith('/responses')) { res.writeHead(404); res.end(); return; }
  let raw = '';
  req.setEncoding('utf8');
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ status: 'completed', output_text: 'ok' })); return; }
  first.push({ scenario, body, auth: req.headers.authorization });
  if (scenario === 'cancel') app.stewardStopRunner();
  if (scenario === 'withdrawn' || scenario === 'replaced') {
    const config = await app.readConfig();
    // Save while the first endpoint is still waiting. An old choice, a new
    // destination or the same id with different credentials must not be used.
    await app.writeConfig({ ...config, ...(scenario === 'withdrawn'
      ? { stewardFallbacksV1: [{ providerId: 'busy' }] }
      : { providers: config.providers.map(p => p.id === 'backup' ? { ...p, apiKey: 'replacement-fixture' } : p) }) }, config);
  }
  if (scenario === 'partial' || scenario === 'recovered' || scenario === 'same-service' && body.model === 'primary-default') {
    const frames = scenario === 'partial'
      ? [{ type: 'response.output_text.delta', delta: '已经展示的半句' },
        { type: 'response.failed', response: { error: { code: 'server_error', message: 'Service unavailable', status: 503 } } }]
      : [{ type: 'response.output_text.delta', delta: reply('主模型回复') }, { type: 'response.completed', response: { status: 'completed' } }];
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(frames.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''));
    return;
  }
  const bad = scenario === 'invalid';
  const refused = REFUSED[scenario.replace('plain-', '')];
  if (refused || scenario === 'worked') {
    res.writeHead(refused ? refused[0] : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(refused ? { error: refused[1], ...(refused[0] === 200 ? { status: 'failed' } : {}) } : WORKED));
    return;
  }
  res.writeHead(bad ? 400 : 503, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: { message: bad ? 'Invalid request' : 'Temporarily unavailable' } }));
}

async function main() {
  primary = await startFakeProvider({ handler: () => ({ status: 400 }), fallback: responses });
  standby = await startFakeProvider({ handler(req) {
    if (req.stream) middle.push({ scenario, auth: req.headers.authorization, model: req.body.model });
    return { status: 429, json: { error: { message: 'Rate limited' } } };
  } });
  backup = await startFakeProvider({ handler(req) {
    if (req.stream) second.push({ scenario, body: req.body, auth: req.headers.authorization });
    if (scenario === 'last-failed') return { status: 401, json: { error: { message: 'Invalid API key' } } };
    return textFrames(reply('备选模型回复'));
  } });
  const provider = (id, apiStyle, url) => ({
    id, apiStyle, type: 'openai-compat', label: id, apiKey: id + '-test-key', baseUrl: url,
    model: id + '-default', models: [{ id: id + '-default' }, { id: id + '-chosen' }], contextWindow: 200000,
  });
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
    configSchema: 13, activeProvider: 'primary', permissionMode: 'default', defaultWorkspace: cwd, workspaces: [cwd],
    providers: [provider('primary', 'responses', primary.url), provider('claude', 'anthropic', primary.url), provider('busy', 'chat', standby.url), provider('backup', 'chat', backup.url)],
    stewardEnabledV1: true, stewardProviderId: 'primary', stewardModel: 'primary-chosen', stewardMaxTurnsPerHour: 100,
    stewardFallbacksV1: [{ providerId: 'missing' }, { providerId: 'busy' }, { providerId: 'backup', model: 'backup-chosen' }],
    stewardWorkspaceRoot: path.join(home, 'Ruyi'), stewardThreadBriefV1: false, autoImportMcpServers: false,
    autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false },
  }));
  app = require('./lib/server-internals').loadServerInternals([
    'runStewardTurn', 'runSessionTurn', 'loadSession', 'createSession', 'stewardStopRunner', 'readConfig', 'writeConfig',
  ]);
  const ask = name => {
    scenario = name;
    return app.runStewardTurn({ trigger: 'user', message: '请回答这一轮 RUYI_TEST_' + name });
  };
  const triedOnlyPrimary = () => first.some(r => r.scenario === scenario) && !second.some(r => r.scenario === scenario) && !middle.some(r => r.scenario === scenario);
  const result = await ask('failover');
  ok(result.ok && result.say === '备选模型回复', 'A1 管家主服务返回 503 后收到备选模型的回复');
  ok(first.length > 0 && first.every(r => r.body.model === 'primary-chosen' && r.auth === 'Bearer primary-test-key'
    && Array.isArray(r.body.input) && !r.body.messages), 'A2 主服务使用指定模型、自己的密钥和 Responses 协议');
  ok(middle.length === 1 && middle[0].auth === 'Bearer busy-test-key' && middle[0].model === 'busy-default', '跳过缺失服务，按顺序尝试第一备选，限流后继续下一家');
  const picked = second[0];
  ok(second.length === 1 && picked.body.model === 'backup-chosen' && picked.auth === 'Bearer backup-test-key'
    && !picked.body.input && Array.isArray(picked.body.messages)
    && picked.body.messages.filter(m => m.role === 'user' && JSON.stringify(m.content).includes('RUYI_TEST_failover')).length === 1,
  'A3 备选只收到一次 Chat 请求，独立密钥与指定模型生效');
  const saved = await app.loadSession('steward');
  const trace = result.switches;
  ok(trace?.length === 2 && trace[0].status === 503 && trace[1].status === 429 && trace[1].to === 'backup'
    && trace[0].fromProtocol === 'responses' && trace[0].protocol === 'chat' && trace[1].protocol === 'chat'
    && trace[1].model === 'backup-chosen' && !JSON.stringify(trace).includes('test-key')
    && JSON.stringify(saved.messages.at(-1).steward?.switches) === JSON.stringify(trace), '管家回执与持久化历史都标注实际备选及失败原因，不带密钥');
  const single = (rows, role, text) => {
    const matches = rows.filter(row => row.role === role);
    return matches.length === 1 && JSON.stringify(matches[0].content).includes(text);
  };
  ok(saved.turnSeq === 1 && [saved.messages, saved.providerHistory].every(rows =>
    single(rows, 'user', 'RUYI_TEST_failover') && single(rows, 'assistant', '备选模型回复')),
  'A4 对话和模型历史分别只入账一条用户消息和一条回复');
  const recovered = await ask('recovered');
  ok(triedOnlyPrimary() && recovered.ok && !recovered.switches && recovered.say === '主模型回复'
    && JSON.stringify(first.at(-1)?.body?.input || []).includes('备选模型回复'), 'B1 下一轮回到原主模型，保留备选模型的回复');
  scenario = 'ordinary';
  const session = await app.createSession({ title: '普通线程', cwd });
  const ordinary = await app.runSessionTurn({ sessionId: session.id, message: 'RUYI_TEST_ordinary', cwd, onEvent() {} });
  ok(triedOnlyPrimary() && !ordinary.result?.ok, 'B2 普通线程遇到同样的 503 不使用管家备选');
  const invalid = await ask('invalid');
  ok(triedOnlyPrimary() && !invalid.ok, 'B3 400 请求错误不切换');
  const count = rows => rows.filter(r => r.scenario === scenario).length;
  for (const [scenarioName, [, , status, reason]] of Object.entries(REFUSED)) {
    const refused = await ask(scenarioName);
    ok(refused.ok && refused.say === '备选模型回复' && count(first) === 1 && count(middle) === 1 && count(second) === 1
      && refused.switches?.map(s => s.status).join(',') === status + ',429' && refused.switches[0].from === 'primary'
      && refused.switches[0].reason === reason && !('reason' in refused.switches[1]),
    '主服务拒绝访问时只问它一次，然后按顺序试备选，并记下原因 ' + scenarioName);
  }
  const worked = await ask('worked');
  ok(triedOnlyPrimary() && !worked.ok && !worked.switches, '回体里已有工具动作时，没有余额也不换备选');
  scenario = 'plain-organization';
  const plain = await app.runSessionTurn({ sessionId: session.id, message: 'RUYI_TEST_ordinary_refused', cwd, onEvent() {} });
  ok(triedOnlyPrimary() && !plain.result?.ok, '普通线程被拒绝访问时不用管家的备选');
  const failed = await ask('last-failed');
  const failure = (await app.loadSession('steward')).messages.findLast(m => m.role === 'assistant');
  ok(!failed.ok && failed.providerId === 'backup' && failed.switches?.length === 2
    && failed.switches.at(-1).providerId === 'backup' && failure.providerId === 'backup'
    && JSON.stringify(failed.switches) === JSON.stringify(failure.switches) && !JSON.stringify(failure.switches).includes('test-key'),
  '备选鉴权失败，失败回执和历史均指向最后尝试的服务商，并保留两次切换');
  await ask('partial');
  ok(triedOnlyPrimary() && first.filter(r => r.scenario === 'partial').length === 1, 'B4 流式输出已有正文后失败不重放');
  const config = await app.readConfig();
  await app.writeConfig({ ...config, stewardFallbacksV1: [
    { providerId: 'primary', model: 'primary-chosen' }, { providerId: 'primary' },
    { providerId: 'primary', model: 'primary-default' }, { providerId: 'backup' },
  ] }, config);
  const same = await ask('same-service');
  ok(triedOnlyPrimary() && same.ok && same.switches?.length === 1 && same.switches[0].model === 'primary-default'
    && first.filter(r => r.scenario === scenario).map(r => r.body.model).join(',') === 'primary-chosen,primary-default',
  'C1 同家备选留空使用服务商保存的默认模型，不重复首选或跨到下一家');
  for (const change of ['withdrawn', 'replaced']) {
    const current = await app.readConfig();
    await app.writeConfig({ ...current, stewardFallbacksV1: [{ providerId: 'backup' }] }, current);
    const declined = await ask(change);
    ok(!declined.ok && !declined.switches && triedOnlyPrimary(), 'C2 等待主服务时撤销或更改备选，不重发至旧地址或新增目标 ' + change);
  }
  const before = await app.readConfig();
  await app.writeConfig({ ...before, stewardProviderId: 'claude', stewardModel: 'claude-default', stewardFallbacksV1: [{ providerId: 'backup' }] }, before);
  const only = await ask('claude-only');
  ok(only.ok && count(first) === 1 && count(second) === 1 && only.switches?.[0]?.status === 400 && only.switches[0].reason === 'refused' && only.switches[0].fromProtocol === 'anthropic',
    '服务商用 400 说只许 Claude Code 使用时，也换备选');
  const claude = await app.readConfig();
  await app.writeConfig({ ...claude, stewardProviderId: 'primary', stewardModel: 'primary-chosen' }, claude);
  const without = await app.readConfig();
  await app.writeConfig({ ...without, stewardFallbacksV1: [] }, without);
  const alone = await ask('organization');
  ok(!alone.ok && !alone.switches && alone.providerId === 'primary'
    && first.filter(r => r.scenario === 'organization').length === 2, '没有备选时 403 不重试，照旧报给用户');
  const updated = await app.readConfig();
  await app.writeConfig({ ...updated, stewardFallbacksV1: [{ providerId: 'backup' }] }, updated);
  const stopped = await ask('cancel');
  ok(triedOnlyPrimary() && !stopped.ok && first.filter(r => r.scenario === 'cancel').length === 1, 'B5 用户在等待回复时停止，不重试也不切换');
}

main().catch(err => t.fail(err.stack || String(err))).finally(async () => {
  await Promise.all([primary?.close(), standby?.close(), backup?.close()]);
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  t.done({ exit: true });
});
