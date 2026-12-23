'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E(全离线,进程内):2026-12-22 真模型走查 —— 用户对管家说「那条改成智能自动」,权限改成了,线程却还停在改之前弹出来的那条请求上等他再点一次。
//  P1 每步都问:写文件停下来等人;P2 改成改文件不问:那一条当场放行、文件写出来、回合收完;
//  P3 新档位照样会问的(改文件不问下的命令)原样等着,不顺手放掉;P4 改成智能自动才放行;P5 收紧不会把等着的请求变成放行。
const fs = require('fs'), os = require('os'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-modechange-')), WORK = path.join(HOME, 'work'); fs.mkdirSync(WORK, { recursive: true });
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'HOME', 'USERPROFILE']) process.env[key] = HOME;
const t = createRunner('PERMISSION MODE CHANGE SETTLES'), { ok } = t, sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  let next = null;
  const fake = await startFakeProvider({ handler: req => (req.messages.at(-1).role === 'tool' ? textFrames('做完了') : toolCallFrames(next.name, next.args, 'call_' + req.index)) });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 12, activeProvider: 'fake', permissionMode: 'default', defaultWorkspace: WORK, toolLoadingMode: 'full', desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false, stewardEnabledV1: false,
    providers: [{ id: 'fake', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm' }], contextWindow: 200000 }] }));
  const s = require('./lib/server-internals').loadServerInternals(['createSession', 'saveSession', 'runSessionTurn', 'updateSessionMeta', 'pendingPermissions', 'stopSession']);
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
  } catch (error) { ok(false, '未预期异常:' + (error && error.stack || error)); }
  await fake.close(); try { fs.rmSync(HOME, { recursive: true, force: true }); } catch {}
  t.done({ exit: true });
})();
