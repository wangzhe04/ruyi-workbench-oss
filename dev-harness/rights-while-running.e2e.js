'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E(全离线,进程内):用户在活儿跑着的时候改权限档、关开关,从下一步起就算数(3.3 走查「switches」)。
//  修前档位与设置在一次运行开头解析一次:自动续跑的任务第一回合里改成「每步都问」,第二回合起又不问就写文件、跑命令,
//  而线程上一直显示着「每步都问」;关掉「允许执行命令」要等整次运行结束才管用。
//  A 自动续跑:第一回合改严,第二回合照样问;B 改宽、改全局默认同理;C 请求自己带的档只跟着改严;D 排队等到的回合按轮到时的档;
//  E 关掉命令 / 桌面:同一回合的下一次调用、后面的回合、正在干活的助手、已经停着问人的那一条;F「始终允许」撤回;G 回合跑着时改的档当场在盘上。
const fs = require('fs'), os = require('os'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-rights-')), WORK = path.join(HOME, 'work'); fs.mkdirSync(WORK, { recursive: true });
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'HOME', 'USERPROFILE']) process.env[key] = HOME;
const t = createRunner('RIGHTS WHILE RUNNING'), { ok } = t, sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let brain = null;
  const fake = await startFakeProvider({ handler: req => (req.body?.tools || req.tools || []).length ? brain(req) : textFrames('好') });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 12, activeProvider: 'fake', permissionMode: 'bypass', defaultWorkspace: WORK, toolLoadingMode: 'full', desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false, stewardEnabledV1: false,
    providers: [{ id: 'fake', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm' }], contextWindow: 200000 }] }));
  const s = require('./lib/server-internals').loadServerInternals(['createSession', 'saveSession', 'runSessionTurn', 'updateSessionMeta', 'pendingPermissions', 'normalizeMission', 'mutateConfig'], { withEval: true });
  const settings = patch => s.mutateConfig(cfg => Object.assign(cfg, patch));
  const has = name => fs.existsSync(path.join(WORK, name));
  const write = name => toolCallFrames('file_write', { path: path.join(WORK, name), content: 'x' }, 'c_' + name.replace(/\W/g, '_'));
  const command = name => toolCallFrames('powershell_run', { command: `Set-Content -LiteralPath '${path.join(WORK, name)}' -Value x` }, 'c_' + name.replace(/\W/g, '_'));
  // rounds[回合][步] = 那一步模型做什么。mission:自动续跑,每回合一条 user 消息。answer(工具名) 缺省拒绝。
  const drive = async (rounds, { mode, mission = rounds.length > 1, request, config = {}, answer = () => 'deny' } = {}) => {
    await settings({ permissionMode: 'bypass', allowCommandTools: true, allowDesktopTools: true, toolAllowRules: {}, stewardEnabledV1: false, ...config });
    const x = await s.createSession({ title: 'rights', cwd: WORK });
    if (mission) x.mission = s.normalizeMission({ goal: '做完', autoMode: 'until-done', milestones: [{ id: 'one', desc: '一' }], budget: { maxAutoTurns: rounds.length - 1 } }, null);
    await s.saveSession(x);
    if (mode) await s.updateSessionMeta(x.id, { permissionMode: mode });
    const seen = { id: x.id, asked: [], results: {}, set: m => s.updateSessionMeta(x.id, { permissionMode: m }) };
    brain = async req => {
      const users = req.messages.map((m, i) => m.role === 'user' && !/^HELPER/.test(m.content) ? i : -1).filter(i => i >= 0), last = users.at(-1) ?? 0;
      const round = rounds[Math.max(0, users.length - 1)] || [], step = round[req.messages.slice(last).filter(m => m.role === 'tool').length];
      const helper = seen.helper && String(req.messages.find(m => m.role === 'user')?.content || '').includes('HELPER') && seen.helper[req.messages.filter(m => m.role === 'tool').length];
      const out = await (helper || step || (() => '这一回合做完了'))(seen);
      return typeof out === 'string' ? textFrames(out) : out;
    };
    seen.run = extra => s.runSessionTurn({ sessionId: x.id, message: '做', cwd: WORK, ...(request ? { permissionMode: request, source: 'steward' } : {}), ...extra, onEvent: e => {
      if (e.type === 'tool_result') seen.results[e.id] = JSON.stringify(e.content);
      if (e.type === 'permission_request') {
        seen.asked.push(e.toolName + ' ' + JSON.stringify(e.input).replace(/.*[\\/]([\w-]+\.txt).*/, '$1'));
        setTimeout(async () => { const behavior = await answer(e, seen); const p = s.pendingPermissions.get(e.requestId); if (!p) return; s.pendingPermissions.delete(e.requestId); clearTimeout(p.timer); p.resolve({ behavior, message: 'no' }); }, 10);
      }
    } });
    return seen;
  };
  const asked = (seen, name) => seen.asked.some(row => row.includes(name));
  const off = (seen, name) => /allowCommandTools=false|tool-disabled/.test(seen.results['c_' + name.replace(/\W/g, '_')] || '');
  try {
    // ── A ──
    let r = await drive([[async x => { await x.set('default'); return write('a1.txt'); }], [() => write('a2.txt'), () => command('a2c.txt')], [() => write('a3.txt')]]);
    await r.run();
    ok(asked(r, 'a1.txt') && !has('a1.txt'), 'A0 前提:改严的那一回合当场就问');
    ok(asked(r, 'a2.txt') && !has('a2.txt'), 'A1 下一个自动回合写文件照样问 ' + JSON.stringify(r.asked));
    ok(asked(r, 'a2c.txt') && !has('a2c.txt'), 'A2 跑命令也照样问');
    ok(asked(r, 'a3.txt') && !has('a3.txt'), 'A3 再下一回合也一样');
    r = await drive([[async x => { await x.set('plan'); return '想一想'; }], [() => write('a4.txt')]]);
    await r.run(); ok(!has('a4.txt') && !r.asked.length, 'A4 改成只看不动:后面的回合一个字都不写');
    r = await drive([[async x => { await x.set('default'); return '想一想'; }], [() => toolCallFrames('orchestrate_agents', { task: 'HELPER 写出文件', toolTier: 'edit' }, 'o1')]]);
    r.helper = [() => write('a5.txt'), () => '完了']; await r.run();
    ok(!has('a5.txt'), 'A5 后面回合里派的助手也按改严之后的来');
    // ── B ──
    r = await drive([[async x => { await x.set('bypass'); return '想一想'; }], [() => write('b1.txt')]], { mode: 'default' });
    await r.run(); ok(has('b1.txt') && !r.asked.length, 'B1 改宽了,后面的回合不再问');
    r = await drive([[async () => { await settings({ permissionMode: 'default' }); return write('b2.txt'); }], [() => write('b3.txt')]]);
    await r.run(); ok(asked(r, 'b2.txt') && !has('b2.txt'), 'B2 线程跟着全局默认:改严全局默认,当场就算');
    ok(asked(r, 'b3.txt') && !has('b3.txt'), 'B3 后面的回合也算');
    r = await drive([[async x => { await x.set(null); return write('b4.txt'); }]], { mode: 'default', mission: false });
    await r.run(); ok(has('b4.txt') && !r.asked.length, 'B4 清掉线程自己的档:线程显示全局的那一档,就按那一档走');
    // ── C ──
    r = await drive([[async x => { await x.set('default'); return write('c1.txt'); }], [() => write('c2.txt')]], { request: 'auto' });
    r.out = await r.run().catch(String); ok(asked(r, 'c1.txt') && !has('c1.txt') && asked(r, 'c2.txt') && !has('c2.txt'), 'C1 定时任务带着自己的档:用户中途把线程改严,它也得跟 ' + JSON.stringify([r.asked, r.results, r.out]));
    r = await drive([[async x => { await x.set('bypass'); return write('c3.txt'); }], [() => write('c4.txt')]], { mode: 'default', request: 'plan' });
    await r.run(); ok(!has('c3.txt') && !has('c4.txt'), 'C2 改宽不跟:那是这一单自己定下的上限');
    r = await drive([[() => write('c5.txt')]], { mode: 'default', request: 'acceptEdits', mission: false });
    r.out = await r.run().catch(String); ok(has('c5.txt') && !r.asked.length, 'C3 线程原来就比它严、没人改过:照它自己的档 ' + JSON.stringify([r.asked, r.results, r.out]));
    // ── D ──
    r = await drive([[() => write('d1.txt')]], { mission: false, config: { stewardEnabledV1: true } });
    global.__slot = async () => { await r.set('default'); return { granted: true, release() {} }; };
    const slot = s.__eval('StewardHooks.acquireTurnSlot'); s.__eval('StewardHooks.acquireTurnSlot = () => __slot()');
    await r.run(); global.__slotBack = slot; s.__eval('StewardHooks.acquireTurnSlot = __slotBack');
    ok(asked(r, 'd1.txt') && !has('d1.txt'), 'D1 排队的时候改严了:轮到它时按改过的来');
    // ── E ──
    r = await drive([[async () => { await settings({ allowCommandTools: false }); return command('e1.txt'); }], [() => command('e2.txt'), () => write('e3.txt')]]);
    await r.run(); ok(!has('e1.txt') && off(r, 'e1.txt'), 'E1 关掉「允许执行命令」:同一回合的下一条命令就不跑 ' + r.results.c_e1_txt);
    ok(!has('e2.txt') && off(r, 'e2.txt') && has('e3.txt'), 'E2 后面的回合也不跑,写文件不受影响');
    r = await drive([[async () => { await settings({ allowCommandTools: false }); return command('e4.txt'); }]], { mode: 'default', mission: false });
    await r.run(); ok(!r.asked.length && off(r, 'e4.txt'), 'E3 关着的东西不拿去问人');
    r = await drive([[() => command('e5.txt')]], { mode: 'default', mission: false, answer: async () => { await settings({ allowCommandTools: false }); return 'allow'; } });
    await r.run(); ok(r.asked.length === 1 && !has('e5.txt') && off(r, 'e5.txt'), 'E4 停着问人的时候关掉了:点了允许也不跑');
    r = await drive([[async () => { await settings({ allowDesktopTools: false }); return toolCallFrames('desktop_screenshot', {}, 'c_shot'); }]], { mission: false });
    await r.run(); ok(/allowDesktopTools=false/.test(r.results.c_shot || ''), 'E5 「允许桌面控制」一样 ' + r.results.c_shot);
    r = await drive([[async x => { await s.updateSessionMeta(x.id, { desktopTools: false }); return toolCallFrames('desktop_screenshot', {}, 'c_shot'); }]], { mission: false });
    await r.run(); ok(/desktopTools=false/.test(r.results.c_shot || ''), 'E6 只关这条线程的桌面控制也一样');
    r = await drive([[() => toolCallFrames('orchestrate_agents', { task: 'HELPER 运行命令', toolTier: 'exec' }, 'o1')]], { mission: false });
    r.helper = [() => command('e6.txt'), async () => { await settings({ allowCommandTools: false }); return command('e7.txt'); }, () => '完了']; await r.run();
    ok(has('e6.txt') && !has('e7.txt'), 'E7 正在干活的助手:关掉之后的命令不跑');
    // ── F ──
    r = await drive([[() => write('f1.txt'), async () => { await settings({ toolAllowRules: {} }); return write('f2.txt'); }]], { mode: 'default', mission: false, config: { toolAllowRules: { file_write: 'allow' } } });
    await r.run(); ok(has('f1.txt') && !asked(r, 'f1.txt') && asked(r, 'f2.txt') && !has('f2.txt'), 'F1 「始终允许」撤回之后,下一次就问 ' + JSON.stringify([r.asked, r.results]));
    // ── G ──
    let onDisk = null;
    r = await drive([[async x => { await x.set('default'); onDisk = JSON.parse(fs.readFileSync(path.join(HOME, 'sessions', x.id + '.json'), 'utf8')).permissionMode; return '好'; }]], { mission: false });
    await r.run(); ok(onDisk === 'default', 'G1 回合跑着时改的档当场就在盘上:这时关掉程序,重开之后还是它');
  } catch (error) { ok(false, '未预期异常:' + (error && error.stack || error)); }
  await fake.close(); await sleep(50); try { fs.rmSync(HOME, { recursive: true, force: true }); } catch {}
  t.done({ exit: true });
})();
