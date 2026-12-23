'use strict';
// E2E:子代理在【别的服务商】上跑。严格的假服务商只认自己清单里的模型(别家的模型名一律 404),所以「把 A 家的模型名发给 B 家」
// 当场就红。离线,进程内跑真 server.js(lib/server-internals),RUYI_TEST_SERVER_JS 可指到旧产物做反向验证。
//  P1 首选服务商没有 /models(多数 Anthropic 兼容网关如此):照样用它,不悄悄换成主对话的
//  P2 首选服务商连不上:换回主对话的服务商,用的也是主对话的模型;信封与界面事件都说清换了
//  P3 providerId 写名字或 id 都算数;换到用户没选过的服务商:自动档直接用、结果里说明,逐步问的档先问用户、不同意就一发都不发;没有这家就报出有哪些
//  P4 每个节点可以各在一家;模型只有别家有时就去那一家;给模型看的可选清单是子代理实际要跑的那一家的
//  P5 续派(followup)回到原来那家、原来那个模型;重启续跑不受期间改设置影响
//  P6 角色固定了别家的模型:在那一家跑
//  P7 模型不支持工具:信封带 warning,子代理自己也被告知没有工具
//  P8 服务商只许同时一个请求(429、不带 Retry-After):几个子代理都能做完
//  P9 CLI 回环启动:明说的 providerId 不被首选设置盖过,写错就报
//  P10 密钥被拒:failure.hint 说清不是工具权限;自动档换一家重试不再问,逐步问的档照问
//      连不上的服务商同样说清下一步;提案出来的节点留在提案者那一家
//  P11 Anthropic Messages 端点上的子代理:首跑、重试、续派每一发都带着和 chat 端点同一套工具
//  P12 管家用的服务商与当前对话的不同:工具一件不少;用户点名服务商开新线程,就开在那一家,那条线程也带着工具
require('./lib/self-isolate-home.js');
const fs = require('fs'), os = require('os'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { startFakeAnthropic, messageEvents } = require('./lib/fake-anthropic-provider');
const { loadServerInternals } = require('./lib/server-internals');
const t = createRunner('SUBAGENT CROSS PROVIDER'), { ok } = t;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-cross-provider-')), home = path.join(root, 'data'), ws = path.join(root, 'work');
fs.mkdirSync(home); fs.mkdirSync(ws); fs.writeFileSync(path.join(ws, 'a.txt'), 'The code word is PINEAPPLE-77.');
process.env.RUYI_HOME = home; process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
process.env.WCW_TEST_LOCAL_PROVIDER_ANCHOR = '1'; process.env.WCW_TEST_NO_NET_ANCHORS = '1';
const S = loadServerInternals(['createSession', 'loadSession', 'saveSession', 'runSessionTurn', 'readAgentRunSnapshot', 'saveAgentRun', 'launchPersistedAgentRun', 'activeAgentRuns', 'pendingPermissions', 'cliAgentLaunchService', 'buildModelHint', 'runStewardTurn', 'turnSettlers', 'materializePoolItem']);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const isHelper = messages => JSON.stringify(messages[0] || '').includes('子任务执行体');

const main = { plan: [], results: [] };
async function strict(name, allowed, opts = {}) {
  const seen = []; let busy = 0;
  const fake = await startFakeProvider({ models: opts.noList ? false : allowed, handler: async req => {
    const helper = isHelper(req.messages);
    if (req.stream) seen.push({ model: req.body.model, helper, tools: req.tools.length, names: req.tools.map(x => x.function.name), system: String(req.messages[0].content) });
    if (opts.reject) return opts.reject;
    if (!allowed.includes(req.body.model)) return { status: 404, json: { error: { message: `The model ${req.body.model} does not exist`, code: 'model_not_found' } } };
    if (opts.noTools && req.tools.length) return { status: 400, json: { error: { message: 'tools is not supported by this model' } } };
    if (opts.single) {
      if (busy) return { status: 429, json: { error: { message: 'Only one request at a time' } } };
      busy++; try { await sleep(opts.single); } finally { busy--; }
    }
    if (!req.stream) return textFrames('ok');
    if (helper) {
      const read = req.messages.find(m => m.role === 'tool');
      if (!read && req.tools.length) return toolCallFrames('file_read', { path: 'a.txt' }, 'read_1');
      return textFrames(`FROM-${name} ${read ? String(read.content).includes('PINEAPPLE-77') : 'guessed'}`);
    }
    const own = req.messages.slice(req.messages.findLastIndex(m => m.role === 'user' && JSON.stringify(m.content).includes('GO-MAIN')) + 1).filter(m => m.role === 'tool');
    main.results = own.map(m => JSON.parse(m.content));
    const next = main.plan[own.length], args = typeof next === 'function' ? next(main.results) : next;
    return args ? toolCallFrames('orchestrate_agents', args, 'main_' + own.length) : textFrames('main done');
  } });
  return Object.assign(fake, { name, helpers: () => seen.filter(x => x.helper), models: () => [...new Set(seen.filter(x => x.helper).map(x => x.model))].join(), clear: () => { seen.length = 0; } });
}
const provider = (id, label, url, models, extra = {}) => ({ id, label, type: 'openai-compat', baseUrl: url, apiKey: 'k', model: models[0], models: models.map(m => ({ id: m, label: 'Label ' + m })), ...extra });
const writeConfig = cfg => fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 8, defaultWorkspace: ws, workspaces: [{ path: ws, read: true, write: true }],
  permissionMode: 'bypass', includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], allowDesktopTools: false,
  stewardEnabledV1: false, stewardThreadBriefV1: false, sessionSearchIndexV1: false, agentAutoWake: false, subagentMaxPerTurn: 16, subagentBudgetMigrated: true, ...cfg }));
async function turn(cfg, plan, opts = {}) {
  writeConfig(cfg); main.plan = plan; main.results = [];
  const events = [], asked = [], session = opts.session || await S.createSession({ title: 'cross provider', cwd: ws });
  if (opts.model) { session.engineRoute = { engine: 'openai', providerId: 'main', model: opts.model }; await S.saveSession(session); }
  await S.runSessionTurn({ sessionId: session.id, message: 'GO-MAIN', cwd: ws, source: 'http', onEvent: e => {
    events.push(e);
    if (e.type === 'permission_request') setImmediate(() => { const p = S.pendingPermissions.get(e.requestId); if (e.input && (e.input.providers || e.toolName === 'retry_node')) asked.push(e.input); S.pendingPermissions.delete(e.requestId); clearTimeout(p.timer); p.resolve({ behavior: opts.deny && e.input && e.input.providers ? 'deny' : 'allow' }); });
  } });
  return { session: await S.loadSession(session.id), events, asked, envelopes: main.results, last: main.results.at(-1) || {} };
}
const node0 = out => (out.last.nodes || [])[0] || {};

(async () => {
  const task = { task: 'read a.txt and tell me the code word', toolTier: 'read' };
  const M = await strict('main', ['main-1', 'main-2']), H = await strict('help', ['help-1', 'help-2']);
  const withHelp = (url, extra = {}, more = {}) => ({ providers: [provider('main', '主服务', M.url, ['main-1', 'main-2']), provider('help', '备用服务', url, ['help-1', 'help-2'], more)], activeProvider: 'main', ...extra });
  const preferred = { subagentPreferredProvider: 'help', subagentPreferredModel: 'help-2' };
  const reset = () => { M.clear(); H.clear(); };
  try {
    { // P1
      const N = await strict('nolist', ['help-1', 'help-2'], { noList: true });
      const out = await turn(withHelp(N.url, preferred), [task]);
      ok(node0(out).status === 'succeeded' && N.models() === 'help-2' && !M.helpers().length, `P1 没有模型清单的首选端点照样用(helper 模型 ${N.models() || '-'},主服务收到 ${M.models() || '-'})`);
      ok(node0(out).provider === '备用服务 (help)' && node0(out).model === 'help-2' && !out.last.routeNote, 'P1 成功的节点也写明实际在哪家、用哪个模型');
      await N.close(); reset();
      const requests = [], A = await startFakeAnthropic({ models: null, handler: r => { requests.push(r.body.model); return messageEvents({ text: 'FROM-messages' }); } });
      const anth = await turn(withHelp(A.url, { subagentPreferredProvider: 'help' }, { apiStyle: 'anthropic' }), [task]);
      ok(node0(anth).status === 'succeeded' && requests.length > 0 && requests.every(m => m === 'help-1') && !M.helpers().length, 'P1 首选是没有清单的 Anthropic 端点:子代理在它上面跑');
      await A.close(); reset();
    }
    { // P2
      const out = await turn(withHelp('http://127.0.0.1:9', preferred), [task, { ...task, model: 'help-1' }]);
      ok(out.envelopes.every(e => e.ok === true) && M.models() === 'main-1', `P2 首选连不上:用主对话的服务商和【它自己的】模型(收到 ${M.models()})`);
      ok(/备用服务/.test(out.last.routeNote || '') && /主服务/.test(out.last.routeNote || ''), 'P2 信封 routeNote 说清从哪家换到哪家');
      ok(out.events.some(e => e.type === 'failover' && e.scope === 'subagent' && e.from === '备用服务' && e.to === '主服务'), 'P2 界面收到换服务商的事件');
      reset();
    }
    { // P3
      const cfg = withHelp(H.url), stepwise = { ...cfg, permissionMode: 'default' };
      for (const permissionMode of ['auto', 'bypass']) {
        const byName = await turn({ ...cfg, permissionMode }, [{ ...task, providerId: '备用服务' }]);
        ok(H.models() === 'help-1' && !M.helpers().length && node0(byName).status === 'succeeded', `P3 ${permissionMode}:providerId 写设置里的名字,在那家跑`);
        ok(!byName.asked.length && (byName.last.notes || []).some(n => /备用服务 \(help\)/.test(n) && /提一句/.test(n)), `P3 ${permissionMode}:设置里配好的服务商直接用、不问,结果里说明去了哪家`);
        reset();
      }
      const asks = await turn(stepwise, [{ ...task, providerId: '备用服务' }]);
      ok(asks.asked.length === 1 && String(asks.asked[0].providers).includes('备用服务') && !JSON.stringify(asks.asked).includes('"k"') && node0(asks).status === 'succeeded', 'P3 逐步问的档:换到用户没选过的服务商先问一次,卡片写明是哪家');
      const page = file => import(require('node:url').pathToFileURL(path.join(__dirname, '../ruyi-workbench/app/public/js', file)).href);
      const { permissionPlainSummary } = await page('permission-summary.js'), { describeTurnNotice } = await page('turn-activity.js');
      for (const locale of ['zh-CN', 'en-US']) {
        const words = JSON.parse(fs.readFileSync(path.join(__dirname, '../ruyi-workbench/app/public/locales', locale + '.json'), 'utf8'));
        const say = (key, p = {}) => String(words[key] || '[' + key + ']').replace(/\{\{(\w+)\}\}/g, (_, k) => p[k] ?? '');
        const card = permissionPlainSummary('orchestrate_agents', asks.asked[0], { t: say }), notice = describeTurnNotice({ key: 'failover', data: { scope: 'subagent', from: '甲家', to: '乙家' } }, say);
        ok(card.text.includes('备用服务 (help)') && card.text[0] !== '[' && /read a\.txt/.test(card.preview) && /甲家.*乙家/.test(notice) && notice[0] !== '[', `P3 ${locale} 界面说得出要把什么交给谁、从哪家换到哪家`);
      }
      reset();
      const denied = await turn(stepwise, [{ ...task, providerId: 'help' }], { deny: true });
      ok(denied.last.reason === 'permission_denied' && !H.helpers().length && !M.helpers().length, 'P3 不同意:没有任何子代理请求发出');
      const unknown = await turn(cfg, [{ ...task, providerId: 'nope' }]);
      ok(unknown.last.reason === 'provider_unavailable' && /备用服务 \(help\)/.test(unknown.last.error || '') && !M.helpers().length, 'P3 没有这家:报出有哪些,不在主服务上照跑');
      const chosen = await turn({ ...stepwise, ...preferred }, [{ ...task, providerId: 'help' }, { ...task, providerId: 'main' }]);
      ok(chosen.asked.length === 0 && H.models() === 'help-2' && M.models() === 'main-1', 'P3 首选的那家与主对话自己那家不用再问');
      reset();
    }
    { // P4
      const out = await turn(withHelp(H.url), [{ nodes: [{ id: 'a', ...task }, { id: 'b', ...task, providerId: '备用服务' }, { id: 'c', ...task, model: 'help-2' }, { id: 'd', ...task, model: 'Label main-2' }] }]);
      const by = Object.fromEntries((out.last.nodes || []).map(n => [n.nodeId, `${n.status} ${n.provider} ${n.model}`]));
      ok(by.a === 'succeeded 主服务 (main) main-1' && by.b === 'succeeded 备用服务 (help) help-1' && by.c === 'succeeded 备用服务 (help) help-2' && by.d === 'succeeded 主服务 (main) main-2', 'P4 同一次里各节点各在一家,模型写显示名也认:' + JSON.stringify(by));
      const cfg = withHelp(H.url, preferred), hint = await S.buildModelHint(cfg, cfg.providers[0]);
      const [pick, others] = hint.split('其他配置好的服务商');
      ok(/help-1/.test(pick) && /备用服务/.test(pick) && !/main-1/.test(pick), 'P4 可选模型清单列的是子代理要跑的那一家');
      ok(/主服务 \(main\):main-1, main-2/.test(others || '') && !/"k"|apiKey|127\.0\.0\.1/.test(hint), 'P4 其他配置好的服务商报名字和模型(用户点名时用得上),不带地址和密钥');
      const plain = await S.buildModelHint(withHelp(H.url), cfg.providers[0]);
      ok(/main-2/.test(plain.split('其他配置好的服务商')[0]) && !/help-1/.test(plain.split('其他配置好的服务商')[0]), 'P4 没设首选:列主对话这家的(没用过 CLI 的新用户也有清单)');
      reset();
    }
    { // P5
      const first = await turn(withHelp(H.url, preferred), [task]); reset();
      const again = await turn(withHelp(H.url), [{ followup: { previousRunId: first.last.runId, previousNodeId: 'agent', task: 'read a.txt again' } }], { session: first.session });
      ok(node0(again).status === 'succeeded' && H.models() === 'help-2' && !M.helpers().length && !again.asked.length, `P5 续派回到原来那家的原来那个模型(help 收到 ${H.models() || '-'},main 收到 ${M.models() || '-'})`);
      reset();
      const run = await turn(withHelp(H.url), [task], { model: 'main-2' }); reset();
      writeConfig(withHelp(H.url, preferred));
      const saved = await S.readAgentRunSnapshot(run.session.id, run.last.runId);
      saved.status = 'interrupted'; saved.nodes[0].status = 'interrupted'; await S.saveAgentRun(saved);
      await S.launchPersistedAgentRun({ sessionId: run.session.id, runId: run.last.runId });
      for (let i = 0; i < 300 && S.activeAgentRuns.has(run.last.runId); i++) await sleep(50);
      const after = await S.readAgentRunSnapshot(run.session.id, run.last.runId);
      ok(after.status === 'succeeded' && M.models() === 'main-2' && !H.helpers().length, `P5 重启续跑仍用起跑时的服务商和模型(main 收到 ${M.models() || '-'})`);
      reset();
    }
    { // P6
      const role = { id: 'checker', label: 'Checker', description: 'checks', prompt: 'You check.', toolTier: 'read', models: { openai: 'help-2' } };
      const out = await turn(withHelp(H.url, { agentRoleOverrides: [role] }), [{ ...task, role: 'checker' }]);
      ok(node0(out).status === 'succeeded' && H.models() === 'help-2' && !out.asked.length, 'P6 用户给角色选了别家的模型:在那一家跑,不再 404');
      reset();
    }
    { // P7
      const N = await strict('notools', ['help-1', 'help-2'], { noTools: true });
      const out = await turn(withHelp(N.url, preferred), [task]);
      ok(node0(out).status === 'succeeded' && /不支持工具调用/.test(node0(out).warning || ''), 'P7 没有工具的子代理:信封写明它什么都没读过');
      ok(/没有任何工具可用/.test(N.helpers().at(-1).system), 'P7 子代理自己也知道没有工具');
      await N.close(); reset();
    }
    { // P8
      const N = await strict('single', ['help-1', 'help-2'], { single: 700 });
      const out = await turn(withHelp(N.url, preferred), [{ nodes: ['a', 'b', 'c'].map(id => ({ id, ...task })) }]);
      ok(out.last.status === 'succeeded', `P8 一次只许一个请求的服务商:三个子代理都做完(${(out.last.nodes || []).map(n => n.status)})`);
      ok(out.events.some(e => e.type === 'subagent_progress' && /限流/.test(e.note || '')), 'P8 等待时界面看得到原因');
      await N.close(); reset();
    }
    { // P9
      writeConfig(withHelp(H.url, preferred));
      const session = await S.createSession({ title: 'cli', cwd: ws });
      const launch = async providerId => JSON.parse((await S.cliAgentLaunchService({ sessionId: session.id, envelope: true, ...task, providerId })).body);
      const onMain = await launch('main');
      ok(onMain.status === 'succeeded' && M.models() === 'main-1' && !H.helpers().length, 'P9 CLI 回环:明说的 providerId 不被首选设置盖过');
      reset();
      session.engineRoute = { engine: 'openai', providerId: 'help', model: 'help-1' }; await S.saveSession(session);
      writeConfig(withHelp(H.url));
      const panel = JSON.parse((await S.cliAgentLaunchService({ sessionId: session.id, nodes: [{ id: 'panel', ...task }] })).body);
      ok(panel.ok && H.models() === 'help-1' && !M.helpers().length, `P9 面板里启动:跟着这条对话自己的服务商和模型,不是全局默认那家(help 收到 ${H.models() || '-'})`);
      reset();
      ok((await launch('nope')).reason === 'provider_unavailable' && !H.helpers().length, 'P9 CLI 回环:写错的服务商直接报,不在别家照跑');
      reset();
    }
    { // P10
      const K = await strict('badkey', ['help-1', 'help-2'], { reject: { status: 401, json: { error: { message: 'invalid api key' } } } });
      const retry = results => ({ action: 'retry_node', runId: results[0].runId, nodeId: 'agent', provider: '主服务', expectedAttempt: 1 });
      const out = await turn(withHelp(K.url, preferred), [task, retry]);
      const first = out.envelopes[0].nodes[0];
      ok(first.failure?.kind === 'permission' && /密钥/.test(first.failure.hint || '') && /help/.test(first.provider || ''), 'P10 密钥被拒:说清是哪家、不是工具权限、下一步怎么办');
      ok(out.envelopes[1].accepted === true && !out.asked.length, 'P10 自动档:换一家重试(写名字也认)不再停下来问');
      for (let i = 0; i < 300 && S.activeAgentRuns.has(out.envelopes[0].runId); i++) await sleep(50);
      const again = (await S.readAgentRunSnapshot(out.session.id, out.envelopes[0].runId)).nodes[0];
      ok(again.status === 'succeeded' && M.models() === 'main-1', `P10 重试在换过去的那家、用那家的模型跑完(${M.models() || '-'})`);
      reset();
      const steps = await turn({ ...withHelp(K.url, preferred), permissionMode: 'default' }, [task, retry]);
      ok(steps.asked.length === 1 && steps.asked[0].to?.provider === 'main', 'P10 逐步问的档:换服务商重试仍先问用户');
      for (let i = 0; i < 300 && S.activeAgentRuns.has(steps.envelopes[0].runId); i++) await sleep(50);
      await K.close(); reset();
    }
    {
      const dead = await turn(withHelp('http://127.0.0.1:9'), [{ ...task, providerId: 'help' }]);
      ok(node0(dead).failure?.kind === 'transient' && /换一个 provider/.test(node0(dead).failure.hint || '') && /help/.test(node0(dead).provider || '') && !M.helpers().length, 'P10 点名的服务商连不上:不悄悄换家,说清是哪家、下一步怎么办');
      const pool = S.materializePoolItem({ poolPolicy: 'manual', nodes: [{ id: 'p', task: 't', engine: 'openai', providerId: 'help', model: 'help-2', toolTier: 'read', status: 'succeeded' }] }, { id: 'n', task: 'next', proposedBy: 'p' }, { config: withHelp(H.url) });
      ok(pool.ok && pool.node.providerId === 'help' && pool.node.model === 'help-2', 'P10 提案出来的节点:模型和服务商一起跟提案者走 ' + (pool.error || ''));
      reset();
    }
    { // P11
      const seen = []; let refuse = true;
      const A = await startFakeAnthropic({ models: null, handler: r => {
        if (!r.stream) return 'ok';
        seen.push(r.body);
        if (refuse) return { status: 404, json: { type: 'error', error: { type: 'not_found_error', message: 'model: help-1' } } };
        return JSON.stringify(r.messages).includes('tool_result') ? messageEvents({ text: 'FROM-messages' }) : messageEvents({ toolUses: [{ id: 'toolu_' + seen.length, name: 'file_read', input: { path: 'a.txt' } }] });
      } });
      const cfg = withHelp(A.url, { subagentPreferredProvider: 'help' }, { apiStyle: 'anthropic' });
      await turn(withHelp(H.url, { subagentPreferredProvider: 'help' }), [task]);
      const expected = H.helpers()[0].names; reset();
      const out = await turn(cfg, [task, results => { refuse = false; return { action: 'retry_node', runId: results[0].runId, nodeId: 'agent', expectedAttempt: 1 }; }]);
      const runId = out.envelopes[0].runId;
      for (let i = 0; i < 300 && S.activeAgentRuns.has(runId); i++) await sleep(50);
      const retried = (await S.readAgentRunSnapshot(out.session.id, runId)).nodes[0];
      const more = await turn(cfg, [{ followup: { previousRunId: runId, previousNodeId: 'agent', task: 'read a.txt again' } }], { session: out.session });
      ok(out.envelopes[0].ok === false && retried.status === 'succeeded' && node0(more).status === 'succeeded', 'P11 Messages 端点:先失败、重试、再续派都跑完');
      ok(seen.length === 5 && !M.helpers().length && seen.every(b => JSON.stringify((b.tools || []).map(x => x.name)) === JSON.stringify(expected)) && expected.includes('file_read'), `P11 首跑、重试、续派共 ${seen.length} 发,每一发都是和 chat 端点同样的 ${expected.length} 件工具`);
      ok(seen.length > 0 && seen.every(b => b.tools.every(x => x.input_schema && x.input_schema.type === 'object' && /^[A-Za-z0-9_-]{1,64}$/.test(x.name))), 'P11 工具名和参数表是这个协议认的形状');
      reset();
      // P12
      const own = []; let asked = false;
      const B = await startFakeAnthropic({ models: null, handler: r => {
        if (!r.stream) return 'ok';
        const steward = r.tools.some(x => x.name === 'steward_thread_new'); own.push({ steward, tools: r.tools.length });
        if (steward && !asked) { asked = true; return messageEvents({ toolUses: [{ id: 'toolu_new', name: 'steward_thread_new', input: { brief: { userText: '用第三家开个线程' }, provider: '第三家', model: 'Label help-2' } }] }); }
        return messageEvents({ text: '好了' });
      } });
      const stewardOn = { stewardEnabledV1: true, stewardProviderId: 'help', stewardModel: 'help-1' }, cfg12 = withHelp(B.url, stewardOn, { apiStyle: 'anthropic' });
      writeConfig({ ...cfg12, permissionMode: 'auto', providers: [...cfg12.providers, provider('third', '第三家', H.url, ['help-1', 'help-2'])] });
      const already = H.requests.length;
      await S.runStewardTurn({ trigger: 'user', message: '用第三家开个线程' });
      for (let i = 0; i < 200 && (S.turnSettlers.size || H.requests.length === already); i++) await sleep(50);
      ok(own.length >= 2 && own.every(x => x.steward && x.tools >= 30), `P12 管家在 Messages 端点上、当前对话在另一家:每一发都带着管家的工具(${own.map(x => x.tools)})`);
      const threadRequest = H.requests.slice(already).filter(r => r.stream && r.tools.length).at(-1);
      ok(threadRequest && threadRequest.body.model === 'help-2' && threadRequest.tools.length > 10, 'P12 用户点名的服务商:新线程就在那一家跑,也带着工具');
      asked = false; own.length = 0; const before = M.requests.length + H.requests.length;
      writeConfig({ ...cfg12, permissionMode: 'auto' });
      await S.runStewardTurn({ trigger: 'user', message: '再用第三家开个线程' });
      await sleep(300);
      ok(M.requests.length + H.requests.length === before && own.length === 2, 'P12 没有这一家:不悄悄开在别家,把有哪些告诉管家');
      await A.close(); await B.close(); reset();
    }
  } catch (e) { t.fail('fatal: ' + (e && e.stack || e)); }
  finally { await M.close(); await H.close(); try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* 句柄未放 */ } t.done({ exit: true }); }
})();
