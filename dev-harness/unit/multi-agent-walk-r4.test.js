'use strict';
// 2026-12 多智能体 / 跨线程走查(第四轮)的回归:后台命令叫醒会话、做完的帮手不因同组改文件被 400、停止后的等待理由、
// 只读帮手接写文件任务、「以后都这样」的记忆范围、跨聊天搜索多词落空、读过的聊天后来变了。
const { test, after } = require('node:test');
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-unit-walk-r4-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(home, 'home'), home));
const { loadServerInternals } = require('../lib/server-internals');
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const I = loadServerInternals(['EventStreamHooks', 'createSession', 'saveSession', 'loadSession', 'readConfig', 'agentWakeMessage', 'agentWakeTimers', 'runSessionTurn', 'runSubAgentCoreBody',
  'orchestrateTierProblem', 'memoryGlobalScopeAllowed', 'threadSearchByWords', 'StewardHooks', 'waitForAgentRunResults', 'shellStart', 'killAllShellSessions', 'withBackgroundJobOperation', 'runAgentWake', 'activeAgentRuns', 'killAllMcpClients', 'paths', 'flushWorkbenchLogs'], { withEval: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (check, what, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const v = await check(); if (v) return v; } throw new Error('没等到:' + what); };
let fake = null;
after(async () => { for (const t of I.agentWakeTimers.values()) clearTimeout(t); try { await I.killAllMcpClients(); } catch {} if (fake) await fake.close(); await Promise.resolve(I.flushWorkbenchLogs()).catch(() => {}); try { fs.rmSync(home, { recursive: true, force: true }); } catch {} });
async function provider(handler) {
  if (fake) await fake.close();
  fake = await startFakeProvider({ handler });
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 9, permissionMode: 'bypass', defaultWorkspace: home, desktopMcp: { enabled: false, autodetect: false },
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }], activeProviderId: 'fake', activeProvider: 'fake' }));
  return I.readConfig();
}

test('a background command the model started wakes its conversation; a helper\'s or the panel\'s does not', { skip: process.platform !== 'win32' && '只在 Windows' }, async () => {
  const asked = [];
  const config = await provider(req => { asked.push(JSON.stringify(req.body.messages || [])); return textFrames('差额是 12 元。'); });
  const session = await I.createSession({ cwd: home, title: 't' }), quiet = await I.createSession({ cwd: home, title: 'q' });
  await I.shellStart({ command: 'Write-Output SUM=12; exit 3', cwd: home, name: '对账' }, config, { sessionId: quiet.id });
  const started = await I.shellStart({ command: 'Write-Output SUM=12; exit 3', cwd: home, name: '对账' }, config, { sessionId: session.id, mainTurn: true });
  assert.equal(started.ok, true, JSON.stringify(started));
  const done = await until(async () => { const s = await I.loadSession(session.id); return (s.messages || []).some(m => m.role === 'assistant') && s; }, '被唤醒的回答');
  const notice = done.messages.find(m => m.role === 'user');
  assert.equal(notice.meta.origin, 'agent_wake'); assert.match(notice.content, /对账.*后台命令.*failed.*退出码 3/s);
  assert.ok(asked.some(text => text.includes('SUM=12')), '命令输出要随唤醒送到模型');
  assert.equal((await I.loadSession(quiet.id)).messages.some(m => m.role !== 'system'), false);
});

test('commands wake at most five times in a row, the last time is announced, and closing the app wakes nobody', { skip: process.platform !== 'win32' && '只在 Windows' }, async () => {
  let turns = 0, told = 0;
  const config = await provider(req => { turns += 1; if (JSON.stringify(req.body.messages).includes('用户下次说话之前的最后一次')) told += 1; return textFrames('好。'); });
  const session = await I.createSession({ cwd: home, title: 'chain' }), jobs = [];
  for (let i = 1; i <= 7; i++) {
    jobs.push({ id: 'job' + i, shellId: 'sh' + i, name: 'n', sessionId: session.id, status: 'timed_out', exitCode: null, output: 'x', completedAt: new Date().toISOString(), wakeParent: true });
    await I.withBackgroundJobOperation(session.id, operation => operation.write(jobs));
    const out = await I.runAgentWake(session.id, 'test');
    if (out.turn) await out.turn; else assert.equal(out.skipped, 'command_chain');
  }
  assert.equal(turns, 5);
  assert.equal(told, 1);
  // 用户说了一句话,计数清零,攒着的输出随这一回合送到。
  await I.runSessionTurn({ sessionId: session.id, message: '怎么样了', source: 'http', onEvent() {} });
  assert.ok((await I.loadSession(session.id)).backgroundJobSeen.includes('job7'));
  // 服务退出把还在跑的命令收掉:不是失败,不叫醒。
  const dev = await I.createSession({ cwd: home, title: 'dev' });
  assert.equal((await I.shellStart({ command: 'Start-Sleep 60', cwd: home, name: 'dev' }, config, { sessionId: dev.id, mainTurn: true })).ok, true);
  I.killAllShellSessions();
  const row = await until(async () => (await I.withBackgroundJobOperation(dev.id, operation => operation.read()))[0], '收掉的命令落账');
  assert.equal(row.status, 'interrupted');
  assert.equal((await I.runAgentWake(dev.id, 'boot')).skipped, 'nothing_pending');
});

test('the wake notice for helpers keeps its wording', () => {
  assert.match(I.agentWakeMessage([{ kind: 'agent', name: 'a', runId: 'run_1', status: 'succeeded', wakeParent: true }]), /^\[后台代理已完成 · 自动唤醒\] 你先前用 orchestrate_agents/);
});

test('a helper told to write a file without toolTier is refused before it runs', () => {
  const bad = I.orchestrateTierProblem({ nodes: [{ id: 'a', task: '读 costs.csv,把结论写入 report-a.md' }, { id: 'b', task: '读 costs.csv 并说结论' }] });
  assert.match(bad, /节点 a 的任务/);
  for (const ok of [{ task: '写入 a.md', toolTier: 'edit' }, { task: '写入 a.md', toolTier: 'read' }, { task: '写入 a.md', role: 'writer' }, { task: '比较 a.md 与 b.md,不要修改 a.md' },
    { task: 'Summarise notes.txt. Never write to notes.txt' }, { nodes: [{ id: 'x', task: '说说 index.html 的结构' }] }]) assert.equal(I.orchestrateTierProblem(ok), null, JSON.stringify(ok));
  // 提到文件和「更新 / 生成 / 修改」不等于要写它(复核给的误拒句子)。
  for (const task of ['检查 README.md 的更新记录,比较 CHANGELOG.md', '读最近修改的 src/a.js 并总结', '分析生成报告的脚本 report.py 有没有问题', 'Review the update logic in server.js',
    'Explain how sessions are created in session.js', 'Read updateUser.js and summarise it', '审查 writer.js', 'Review edit.ts', '找出哪些函数写入 cache.json', 'Find which module writes to state.json', '修改记录.md 里说了什么', '分析修改 foo.js 带来的影响', '对比修改 a.js 前后的行为', '审查生成 report.py 的代码', '梳理 foo.js 写入 state.json 的流程', 'Write a review of server.js'])
    assert.equal(I.orchestrateTierProblem({ task }), null, task);
  for (const task of ['分别写入 a.md 和 b.md', '把三个部分分别保存为 a.md、b.md、c.md', '识别重复行后写入 out.csv', '修改 src/a.js,把超时改成 30 秒', '分析数据并保存结果到 results.csv', '生成一份报告 report.md', '写一份 总结.docx', '分析日志,找出怎么回事,并把结论写入 out.md', 'Create a file named a.txt',
    'Read config.json, write a summary to out.md, which should list keys', 'Write findings to "my report.md"', 'Update the version in package.json', 'Write a Python script solve.py that prints primes', 'Read data.csv, then create summary.md', 'Compute the totals and write them to out/totals.json'])
    assert.match(String(I.orchestrateTierProblem({ task })), /toolTier/, task);
});

test('a helper told to run commands or use a connector without toolTier is refused before it runs', () => {
  const connectors = ['crm', '公司系统'];
  for (const task of ['跑一下测试，报告哪些没过', '运行 npm test 并总结', 'Run the tests and report failures', '执行脚本 build.ps1', '在公司系统里查 C-1007 的欠款', '用 crm 查库存',
    '把结果保存到 D:\\work\\报告 下（文件名：a.md）', 'node check.js 看输出', '执行 build.ps1', '运行 D:\\x\\build.ps1', 'run npm start', 'pnpm test', '用 dotnet build 编译', '改完后把测试跑一遍', 'Read a.txt, then run solve.py',
    '通过公司系统核对客户', 'Use the crm to list customers', 'crm MCP 里有多少客户']) assert.match(String(I.orchestrateTierProblem({ task }, connectors)), /toolTier/, task);
  for (const task of ['说说测试覆盖了哪些情况，不要运行测试', '读 test.js 并总结', '这个脚本运行时会读哪些文件', 'Explain how the tests are run', '哪些命令会写日志',
    '总结最近 10 个 git commit 改了什么', 'Summarize the last git commit', '看看 git merge 冲突的文件有哪些', 'Read package.json and tell me what npm test does', '说明 node server.js 的启动过程', '查一下 CI 跑测试用了多久',
    '审查运行脚本的安全问题', 'List the npm run scripts in package.json', '读保存到 D:\\logs 的日志并总结', '检查写入 D:\\out 的文件是否齐全', '解释 src/crm.js', 'Explain crmUser', '读 docs 里关于 crm 的说明', '不要用 crm，只读本地文件'])
    assert.equal(I.orchestrateTierProblem({ task }, connectors), null, task);
  assert.equal(I.orchestrateTierProblem({ task: '在公司系统里查欠款', toolTier: 'read' }, connectors), null);
});

test('"from now on" is for every folder, unless the sentence keeps it to this project', () => {
  for (const text of ['会议纪要先写待办,以后都这样', '以后每次周报都先给结论', '我的习惯是金额保留两位', 'From now on answer in English']) assert.equal(I.memoryGlobalScopeAllowed('preference', text), true, text);
  for (const text of ['这个项目以后都用 tab 缩进', '以后再说吧', '先写待办']) assert.equal(I.memoryGlobalScopeAllowed('preference', text), false, text);
  for (const text of ['这个文件夹里以后都用 tab 缩进', '本仓以后都用 pnpm', '今后三天都下雨', '以后十分钟内都别提醒', '今后半年都在外地', '为什么每次都要重新登录', 'From now on use pnpm in this folder']) assert.equal(I.memoryGlobalScopeAllowed('preference', text), false, text);
  assert.equal(I.memoryGlobalScopeAllowed('project', '以后都用这个接口'), false);
  // 明说了「所有项目」的,前面有没有「以后都」都算。
  for (const [type, text] of [['convention', '今后一律用 UTF-8,跨项目都适用'], ['reference', '以后都这样,全局生效'], ['preference', '以后都这样,不只是这个项目,所有项目都一样'], ['project', 'From now on answer in English, in every project']])
    assert.equal(I.memoryGlobalScopeAllowed(type, text), true, text);
});

test('a chat search whose words are nowhere together falls back to the words one by one', async () => {
  const rows = { '会员 满减 火星': [], 会员: [{ sessionId: 's1', score: 2 }, { sessionId: 's2', score: 5 }], 满减: [{ sessionId: 's1', score: 1 }], 火星: [], 优惠: [{ sessionId: 's3', score: 1 }] };
  const search = async a => ({ ok: true, query: a.q, results: (rows[a.q] || []).map(r => ({ ...r })) });
  const out = await I.threadSearchByWords({ q: '会员 满减 火星' }, {}, search);
  assert.deepEqual([out.results.map(r => [r.sessionId, r.matchedWords]), out.wordsFoundNowhere, out.someWordsOnly], [[['s1', ['会员', '满减']], ['s2', ['会员']]], ['火星'], true]);
  assert.equal((await I.threadSearchByWords({ q: '优惠' }, {}, search)).someWordsOnly, undefined);
});

test('a chat that moved on after it was read is named once at the start of the next turn', async () => {
  const other = await I.createSession({ cwd: home, title: '折扣规则讨论' }), mine = await I.createSession({ cwd: home, title: 'm' });
  other.turnSeq = 1; other.messages.push({ role: 'user', content: '满 200 减 10', turnSeq: 1 }); await I.saveSession(other);
  mine.providerHistory = [];
  const read = await I.StewardHooks.threadHistoryRead({ sessionId: other.id }, { session: mine, mainTurn: true });
  assert.equal(read.ok, true, JSON.stringify(read));
  await I.StewardHooks.noteChangedThreadReads(mine); assert.equal(mine.providerHistory.length, 0);
  other.turnSeq = 2; other.messages.push({ role: 'user', content: '改成减 20', turnSeq: 2 }); await I.saveSession(other);
  await I.StewardHooks.noteChangedThreadReads(mine); await I.StewardHooks.noteChangedThreadReads(mine);
  assert.equal(mine.providerHistory.length, 1); assert.match(mine.providerHistory[0].content, /折扣规则讨论.*thread_read/s);
  // 读的时候对方还没答完:回合号不变,答案后来才到,同样要提醒。
  other.messages.push({ role: 'assistant', content: '好的', turnSeq: 2 }); await I.saveSession(other);
  await I.StewardHooks.noteChangedThreadReads(mine); assert.equal(mine.providerHistory.length, 2);
  // 子代理替这条对话去读,不算它读过。
  const third = await I.createSession({ cwd: home, title: '别的' }); await I.StewardHooks.threadHistoryRead({ sessionId: third.id }, { session: mine });
  assert.deepEqual(mine.threadReads.map(r => r.id), [other.id]);
  await I.saveSession(mine); assert.equal((await I.loadSession(mine.id)).threadReads[0].turnSeq, 2);
  const self = await I.StewardHooks.threadHistoryRead({ sessionId: mine.id }, { session: mine });
  assert.equal(self.currentThread, true);
});

test('a finished helper whose neighbour changed a file is asked again with a user message last', async () => {
  const bodies = [];
  let pending = false;
  const config = await provider(req => { bodies.push(req.body.messages); if (bodies.length === 1) pending = true; return textFrames(bodies.length === 1 ? '第一次结论' : '最终结论'); });
  const parent = await I.createSession({ cwd: home, title: 'p' });
  const out = await I.runSubAgentCoreBody({ parentSession: parent, provider: config.providers[0], config, task: '汇总', displayTask: '汇总', agentKey: 'a', dependsOn: [], toolTier: 'read', onEvent() {}, subagentId: 'sub_1', depth: 1,
    ctrl: new AbortController(), permModeOverride: 'bypass', runId: 'run_1',
    workspaceFiles: { pending: () => pending, read: async () => { pending = false; return { rows: [{ path: 'a.md' }], missed: 0, assert() {} }; } } }).catch(error => ({ threw: error.message }));
  if (bodies.length < 2) return assert.fail('没有再问一次: ' + JSON.stringify(out));
  assert.equal(bodies[1].at(-1).role, 'user'); assert.match(bodies[1].at(-1).content, /同组代理又改动.*a\.md/s);
  assert.equal(out.result, '最终结论', JSON.stringify(out));
});

test('waiting for helpers says the user stopped it, not that the time was up', async () => {
  const session = await I.createSession({ cwd: home, title: 'w' }), ctrl = new AbortController();
  I.activeAgentRuns.set('run_wait1', { run: { id: 'run_wait1', sessionId: session.id, status: 'running', nodes: [] } });
  try {
    setTimeout(() => ctrl.abort(), 200);
    const out = await I.waitForAgentRunResults(session.id, ['run_wait1'], 60000, ctrl.signal);
    assert.deepEqual([out.stopped, out.timedOut], [true, false], JSON.stringify(out)); assert.match(JSON.stringify(out), /用户停止了本回合/);
    const late = await I.waitForAgentRunResults(session.id, ['run_wait1'], 1, null);
    assert.equal(late.stopped, undefined);
  } finally { I.activeAgentRuns.delete('run_wait1'); }
});
