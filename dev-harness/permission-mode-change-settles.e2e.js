'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E(全离线,进程内):2026-12-22 真模型走查 —— 用户对管家说「那条改成智能自动」,权限改成了,线程却还停在改之前弹出来的那条请求上等他再点一次。
//  P1 每步都问:写文件停下来等人;P2 改成改文件不问:那一条当场放行、文件写出来、回合收完;
//  P3 新档位照样会问的(改文件不问下的命令)原样等着,不顺手放掉;P4 改成智能自动才放行;P5 收紧不会把等着的请求变成放行。
//  H 线程在回合中途改严了,它的助手也跟着严(3.2.2):H1 改严之后才派的;H2 已经在干活的;H3 同一次运行里排在后面、改严之后才轮到的;
//  H0 没人改档时助手照写(对照);H6 Claude Code / Kimi 线程派的助手也一样;H4 改宽了不跟;H5 方案批准过的那一回合照旧能派助手写。
const fs = require('fs'), os = require('os'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-modechange-')), WORK = path.join(HOME, 'work'); fs.mkdirSync(WORK, { recursive: true });
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'HOME', 'USERPROFILE']) process.env[key] = HOME;
const t = createRunner('PERMISSION MODE CHANGE SETTLES'), { ok } = t, sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let next = null, brain = null;
  const fake = await startFakeProvider({ handler: req => brain ? brain(req) : (req.messages.at(-1).role === 'tool' ? textFrames('做完了') : toolCallFrames(next.name, next.args, 'call_' + req.index)) });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 12, activeProvider: 'fake', permissionMode: 'default', defaultWorkspace: WORK, toolLoadingMode: 'full', desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false, stewardEnabledV1: false,
    providers: [{ id: 'fake', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm' }], contextWindow: 200000 }] }));
  const s = require('./lib/server-internals').loadServerInternals(['createSession', 'saveSession', 'runSessionTurn', 'updateSessionMeta', 'pendingPermissions', 'stopSession', 'pendingPlans', 'cliAgentLaunchService', 'activeChildren'], { withEval: true });
  const run = async (tool, args) => {
    next = { name: tool, args }; const x = await s.createSession({ title: tool, cwd: WORK }); await s.saveSession(x);
    const state = { id: x.id, events: [], done: false };
    state.turn = s.runSessionTurn({ sessionId: x.id, message: '做', cwd: WORK, onEvent: e => state.events.push(e) }).then(r => { state.done = true; return r; });
    for (let i = 0; i < 200 && ![...s.pendingPermissions.values()].some(p => p.sessionId === x.id); i++) await sleep(25);
    return state;
  };
  const waiting = state => [...s.pendingPermissions.values()].some(p => p.sessionId === state.id);
  const settle = async state => { for (let i = 0; i < 200 && !state.done; i++) await sleep(25); return state.done; };
  try {
    const file = path.join(WORK, 'a.txt'), one = await run('file_write', { path: file, content: 'x' });
    ok(waiting(one) && !fs.existsSync(file), 'P1 每步都问:写文件停下来等人');
    await s.updateSessionMeta(one.id, { permissionMode: 'acceptEdits' });
    ok(await settle(one) && fs.existsSync(file) && !waiting(one), 'P2 改成「改文件不问」:等着的那一条当场放行,回合收完');
    ok(one.events.filter(e => e.type === 'permission_decision').length === 1, 'P2b 只落定一次');
    const two = await run('script_run', { command: 'Write-Output hi > b.txt' });
    ok(waiting(two), 'P3 前提:命令停下来等人');
    await s.updateSessionMeta(two.id, { permissionMode: 'acceptEdits' }); await sleep(400);
    ok(waiting(two) && !two.done, 'P3b 新档位照样会问的,原样等着');
    await s.updateSessionMeta(two.id, { permissionMode: 'plan' }); await sleep(400);
    ok(waiting(two) && !two.done, 'P5 收紧不会变成放行');
    await s.updateSessionMeta(two.id, { permissionMode: 'auto' });
    ok(await settle(two) && !waiting(two), 'P4 改成智能自动:放行');
    // ── H:助手 ──
    const has = name => fs.existsSync(path.join(WORK, name)), first = req => String((req.messages.find(m => m.role === 'user') || {}).content || '');
    const write = (name, id) => toolCallFrames('file_write', { path: path.join(WORK, name), content: 'x' }, id);
    const tools = req => req.messages.filter(m => m.role === 'tool').length, refused = [];
    // helpers[标记] = 第几步做什么;主线程先做 main(步) 再收尾。
    const drive = async (mode, main, helpers) => {
      const x = await s.createSession({ title: 'helpers', cwd: WORK }); await s.saveSession(x);
      await s.updateSessionMeta(x.id, { permissionMode: mode });
      const to = m => s.updateSessionMeta(x.id, { permissionMode: m });
      brain = async req => {
        if (!(req.body?.tools || req.tools || []).length) return textFrames('好');
        const mark = Object.keys(helpers).find(k => first(req).includes(k));
        const out = mark ? await helpers[mark](tools(req), to) : await main(tools(req), to);
        return typeof out === 'string' ? textFrames(out) : out;
      };
      refused.length = 0;
      const turn = s.runSessionTurn({ sessionId: x.id, message: '做', cwd: WORK, onEvent: e => {
        if (e.type === 'tool_result' && e.isError) refused.push(JSON.stringify(e.content));
        if (e.type === 'permission_request') setTimeout(() => { const p = s.pendingPermissions.get(e.requestId); if (!p) return; s.pendingPermissions.delete(e.requestId); clearTimeout(p.timer); p.resolve({ behavior: 'deny', message: 'no' }); }, 10);
        if (e.type === 'plan') setTimeout(() => { const p = s.pendingPlans.get(e.planId); if (!p) return; s.pendingPlans.delete(e.planId); clearTimeout(p.timer); p.resolve({ decision: 'approve' }); }, 10);
      } });
      await turn; brain = null;
    };
    const send = (nodes, id = 'o1') => toolCallFrames('orchestrate_agents', nodes, id);
    await drive('bypass', n => n === 0 ? send({ task: 'HELPER-ZERO 写出文件', toolTier: 'edit' }) : '完了', { 'HELPER-ZERO': n => n === 0 ? write('zero.txt', 'h1') : '完了' });
    ok(has('zero.txt'), 'H0 对照:没人改档,助手照写');
    for (const to of ['plan', 'default']) {
      await drive('bypass', async (n, set) => n === 0 ? (await set(to), write(`main-${to}.txt`, 'm1')) : n === 1 ? send({ task: 'HELPER-ONE 写出文件', toolTier: 'edit' }) : '完了',
        { 'HELPER-ONE': n => n === 0 ? write(`late-${to}.txt`, 'h1') : '完了' });
      ok(!has(`main-${to}.txt`) && !has(`late-${to}.txt`), `H1 改成 ${to} 之后才派的助手不写文件`);
      if (to === 'plan') ok(refused.some(x => x.includes("blocked by permission mode 'plan'")), 'H1b 拒绝的话里是现在的档位');
    }
    await drive('bypass', n => n === 0 ? send({ task: 'HELPER-TWO 跑命令', toolTier: 'exec' }) : '完了', { 'HELPER-TWO': async (n, set) => {
      if (n === 0) return write('two-before.txt', 'h1');
      if (n === 1) { await set('plan'); return toolCallFrames('powershell_run', { command: `Set-Content -LiteralPath '${path.join(WORK, 'two-after.txt')}' -Value x` }, 'h2'); }
      return '完了';
    } });
    ok(has('two-before.txt') && !has('two-after.txt'), 'H2 已经在干活的助手:改成 plan 之后的命令不跑');
    await drive('bypass', n => n === 0 ? send({ nodes: [{ id: 'a', task: 'HELPER-A', toolTier: 'edit' }, { id: 'b', task: 'HELPER-B', toolTier: 'edit', dependsOn: ['a'] }] }) : '完了', {
      'HELPER-A': async (n, set) => n === 0 ? write('three-a.txt', 'h1') : (await set('plan'), '甲写完了'), 'HELPER-B': n => n === 0 ? write('three-b.txt', 'h1') : '完了' });
    ok(has('three-a.txt') && !has('three-b.txt'), 'H3 同一次运行里改严之后才轮到的助手也不写');
    await drive('acceptEdits', n => n === 0 ? send({ task: 'HELPER-FOUR 改文件', toolTier: 'edit' }) : '完了', { 'HELPER-FOUR': async (n, set) => {
      if (n === 0) { await set('bypass'); return write('four.txt', 'h1'); }
      if (n === 1) { await set('default'); return write('four-strict.txt', 'h2'); }
      if (n === 2) { await set('bypass'); return write('four-again.txt', 'h3'); }
      return '完了';
    } });
    ok(has('four.txt') && !has('four-strict.txt') && has('four-again.txt'), 'H4 改严当场生效,改回来照起跑时的档继续');
    let planned = 0;
    await drive('plan', n => n === 0 ? (planned++ ? send({ nodes: [{ id: 'a', task: 'HELPER-FIVE', toolTier: 'edit' }, { id: 'b', task: 'HELPER-SIX', toolTier: 'edit', dependsOn: ['a'] }] }) : 'PLAN:\n1. 派助手写两个文件') : '完了', {
      'HELPER-FIVE': async (n, set) => n === 0 ? write('five.txt', 'h1') : (await set('default'), '甲写完了'), 'HELPER-SIX': n => n === 0 ? write('six.txt', 'h1') : '完了' });
    ok(planned === 2 && has('five.txt') && !has('six.txt'), 'H5 批准过方案:线程还停在 plan,助手照样能写;这时改成每步都问,后面的就不写了');
    // Claude Code / Kimi 的回合只登记起回合时的档(reg.permissionMode),它们派助手走 13ae。
    const launch = async (name, { change, reg = {}, during }) => {
      const x = await s.createSession({ title: name, cwd: WORK }); await s.updateSessionMeta(x.id, { permissionMode: 'bypass' });
      s.activeChildren.set(x.id, { kind: 'claude', session: x, permissionMode: 'bypass', onEvent() {}, ...reg });
      if (change) await s.updateSessionMeta(x.id, { permissionMode: change });
      global.__duringConfirm = () => during ? s.updateSessionMeta(x.id, { permissionMode: during }) : null;
      brain = req => tools(req) ? textFrames('完了') : write(name, 'c1');
      try { return JSON.parse((await s.cliAgentLaunchService({ sessionId: x.id, envelope: true, task: 'HELPER-SIX 写出文件', toolTier: 'edit', providerId: 'fake' })).body); }
      finally { s.activeChildren.delete(x.id); brain = null; }
    };
    s.__eval('confirmNodeProviders = async () => { await __duringConfirm(); return null; }');
    const same = await launch('six-same.txt', {});
    ok(has('six-same.txt'), 'H6 对照:没人改档,照写 ' + JSON.stringify(same).slice(0, 160));
    const late = await launch('six-late.txt', { change: 'plan' });
    ok(late.reason === 'permission_mode' && !has('six-late.txt'), 'H6 线程改成 plan 之后才派的:不派出去');
    await launch('six-ask.txt', { during: 'plan' });
    ok(!has('six-ask.txt'), 'H6b 问「能不能用这家服务」的时候改严了:派出去的助手也不写');
    await launch('six-request.txt', { change: 'plan', reg: { permissionModeFromRequest: true } });
    ok(has('six-request.txt'), 'H6c 回合自己带了档(定时任务等):照它的档');
  } catch (error) { ok(false, '未预期异常:' + (error && error.stack || error)); }
  await fake.close(); try { fs.rmSync(HOME, { recursive: true, force: true }); } catch {}
  t.done({ exit: true });
})();
