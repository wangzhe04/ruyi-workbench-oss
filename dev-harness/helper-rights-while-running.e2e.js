'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E(全离线,进程内):助手正干着活,用户把线程改严了,助手从下一步起就跟着严(3.3 走查「switches」的复核)。
//  「改没改严」从派助手的那一刻算起。修前和回合开头比:中途放宽、派了助手、再改回开头那一档,看着像「没变过」;
//  不在服务商回合里起的(Claude Code / Kimi Code、面板、重试)只看本进程改过的档,上一次打开程序时设下的就不认得。
//  H1 回合里放宽又改回;H2 批准过方案的那一回合,线程还停在「只做计划」,助手照样干活;H3 这一单自己带的档比线程宽,没人改过就照它的;H4 改成与全局默认一样的那一档;H5 清掉线程自己的档;H6 重试的节点。
const fs = require('fs'), os = require('os'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-helper-rights-')), WORK = path.join(HOME, 'work'); fs.mkdirSync(WORK, { recursive: true });
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'HOME', 'USERPROFILE']) process.env[key] = HOME;
const t = createRunner('HELPER RIGHTS WHILE RUNNING'), { ok } = t, sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let turn = [], helper = [], broken = null;
  const step = async (steps, req) => { const next = steps[req.messages.filter(m => m.role === 'tool').length]; const out = next ? await next() : '完了'; return typeof out === 'string' ? textFrames(out) : out; };
  const fake = await startFakeProvider({ handler: async req => {
    if (!(req.body?.tools || req.tools || []).length) return textFrames('好');
    try { return await step(String(req.messages.find(m => m.role === 'user')?.content || '').includes('HELPER') ? helper : turn, req); } catch (error) { broken = error; throw error; }
  } });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 12, activeProvider: 'fake', permissionMode: 'default', defaultWorkspace: WORK, desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false, stewardEnabledV1: false,
    providers: [{ id: 'fake', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm' }], contextWindow: 200000 }] }));
  const s = require('./lib/server-internals').loadServerInternals(['createSession', 'saveSession', 'readConfig', 'runSessionTurn', 'updateSessionMeta', 'cliAgentLaunchService', 'launchPersistedAgentRun', 'activeAgentRuns', 'pendingPlans']);
  const has = name => fs.existsSync(path.join(WORK, name)), wrote = names => names.map(has).join();
  const write = name => toolCallFrames('file_write', { path: path.join(WORK, name), content: 'x' }, 'c_' + name.replace(/\W/g, '_'));
  // 档只在会话文件里,像上一次打开程序时设下的一样。
  const thread = async mode => { const x = await s.createSession({ title: 'rights', cwd: WORK }); x.permissionMode = mode; await s.saveSession(x); return x.id; };
  const set = (id, permissionMode) => s.updateSessionMeta(id, { permissionMode });
  const works = (names, change) => { helper = [() => write(names[0]), async () => { await change(); return write(names[1]); }]; };
  const task = { task: 'HELPER 写出文件', toolTier: 'edit' };
  try {
    await s.readConfig();
    // ── 服务商回合里派的 ──
    const inTurn = async (names, round, { loose, request, back, plan }) => {
      const id = await thread(round), said = []; works(names, () => set(id, back));
      let planned = !plan;
      turn = [async () => { if (!planned) { planned = true; return 'PLAN: 写两个文件'; } if (loose) await set(id, loose); return toolCallFrames('orchestrate_agents', task, 'o1'); }];
      await s.runSessionTurn({ sessionId: id, message: '做', cwd: WORK, ...(request ? { permissionMode: request, source: 'steward' } : {}), onEvent: e => {
        if (e.type === 'plan') setTimeout(() => { const p = s.pendingPlans.get(e.planId); s.pendingPlans.delete(e.planId); clearTimeout(p.timer); p.resolve({ decision: 'approve' }); }, 10);
        if (e.type === 'tool_result' || e.type === 'error') said.push(e.content || e);
      } });
      return [wrote(names), JSON.stringify(said).slice(0, 600)].join(' ');
    };
    let seen = await inTurn(['h1.txt', 'h2.txt'], 'default', { loose: 'auto', back: 'default' });
    ok(seen.startsWith('true,false'), 'H1 回合开头「每步都问」,中途放宽、派了助手,又改回来:助手跟着严 ' + seen);
    seen = await inTurn(['h3.txt', 'h4.txt'], 'plan', { plan: true, back: 'default' });
    ok(seen.startsWith('true,false'), 'H2 方案批准过:线程还停在「只做计划」,助手照样写;之后改成「每步都问」就跟 ' + seen);
    seen = await inTurn(['h5.txt', 'h6.txt'], 'default', { request: 'auto', back: 'plan' });
    ok(seen.startsWith('true,false'), 'H3 这一单自己带的档比线程宽:没人改过就照它的,线程再改严就跟 ' + seen);
    // ── 不在服务商回合里起的 ──
    const outside = async (names, change) => {
      const id = await thread('auto'); works(names, () => change(id));
      return { id, run: JSON.parse((await s.cliAgentLaunchService({ sessionId: id, nodes: [{ id: 'n1', ...task }] })).body) };
    };
    await outside(['h7.txt', 'h8.txt'], id => set(id, 'default'));
    ok(wrote(['h7.txt', 'h8.txt']) === 'true,false', 'H4 档是上一次打开程序时设的,改成与全局默认一样的那一档:助手跟着严 ' + wrote(['h7.txt', 'h8.txt']));
    await outside(['h9.txt', 'h10.txt'], id => set(id, null));
    ok(wrote(['h9.txt', 'h10.txt']) === 'true,false', 'H5 清掉线程自己的档,回到更严的全局默认:同理 ' + wrote(['h9.txt', 'h10.txt']));
    const { id, run } = await outside(['h11.txt', 'h12.txt'], () => {});
    ok(wrote(['h11.txt', 'h12.txt']) === 'true,true', 'H6 前提:没人改就一直照派它时的档');
    works(['h13.txt', 'h14.txt'], () => set(id, 'default'));
    const again = await s.launchPersistedAgentRun({ sessionId: id, runId: run.runId, retryNodeId: 'n1' });
    for (let i = 0; i < 4000 && s.activeAgentRuns.has(run.runId); i++) await sleep(25);
    ok(again.ok && wrote(['h13.txt', 'h14.txt']) === 'true,false', 'H6b 重试的节点也跟 ' + JSON.stringify(again).slice(0, 200) + wrote(['h13.txt', 'h14.txt']));
    ok(!broken, '假模型没有出错 ' + (broken && broken.stack || ''));
  } catch (error) { ok(false, '未预期异常:' + (error && error.stack || error)); }
  await fake.close(); await sleep(50); try { fs.rmSync(HOME, { recursive: true, force: true }); } catch {}
  t.done({ exit: true });
})();
