'use strict';
require('./lib/self-isolate-home.js');
// 子工作区(12b)与共用程序(06ga)合在一起:用户说的就是这种情形 —— 几个代理同时干活,各改各的,又要轮流用同一个开着的编辑器实测。
//   C1 两个助手各在自己的文件夹里跑命令、写文件;轮到谁用编辑器,谁的改动先合进项目,编辑器看到的就是它刚改的;
//   C2 两段编辑器操作不交错,最后两份文件都在项目里、用户没提交的改动原样;
//   C3 两个助手把同一行改成不同内容:后来的那个合不进去,编辑器不会被调用,它收到原因,改好之后再用。
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createRunner } = require('./lib/harness');
const { loadServerInternals } = require('./lib/server-internals');
const { releaseEnvironment } = require('./lib/release-checks');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const t = createRunner('AGENT FOLDERS WITH A SHARED PROGRAM'), { ok } = t;
const text = message => typeof message.content === 'string' ? message.content : JSON.stringify(message.content || '');

(async () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-folders-shared-'))), cwd = path.join(root, 'work'), data = path.join(root, 'data'), log = path.join(root, 'editor.log');
  fs.mkdirSync(cwd); fs.mkdirSync(data); fs.writeFileSync(log, '');
  Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { WCW_TEST_NO_NET_ANCHORS: '1' });
  const git = (...args) => cp.execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t.local', ...args], { windowsHide: true, encoding: 'utf8' }).trim();
  fs.writeFileSync(path.join(cwd, 'shared.txt'), 'color = none\n'); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'start');
  fs.writeFileSync(path.join(cwd, 'mine.txt'), 'user is editing this\n');
  const seen = {}, head = git('rev-parse', 'HEAD');
  const put = (file, line, wait) => ({ command: `${wait ? `Start-Sleep -Milliseconds ${wait}; ` : ''}Set-Content -NoNewline -Encoding ascii -Path ${file} -Value '${line}'; (Get-Location).Path` });
  const fake = await startFakeProvider({ async handler(req) {
    const all = req.messages.filter(m => m.role === 'user').map(text).join('\n'), tools = req.messages.filter(m => m.role === 'tool').map(text);
    const job = text(req.messages.find(m => m.role === 'system') || {}).includes('子任务执行体') && /JOB (\w+) (\w+)/.exec(all);
    if (job) {
      const [, kind, me] = job, n = tools.length; seen[me] = tools;
      const look = file => toolCallFrames('unreal-fake__read_asset', { by: me, scene: file }, `${me}_${n}`);
      if (kind === 'own') return n === 0 ? toolCallFrames('powershell_run', put(me + '.txt', 'made by ' + me, 800), me + '_0') : n === 1 ? look(me + '.txt') : textFrames('saw ' + tools[1]);
      if (n === 0) return toolCallFrames('powershell_run', put('shared.txt', 'color = ' + me, me === 'late' ? 2500 : 300), me + '_0');
      if (/sub_workspace_conflict/.test(tools.at(-1)) && n < 4) return toolCallFrames('powershell_run', put('shared.txt', 'color = both'), `${me}_${n}`);
      return n < 2 || n === 3 ? look('shared.txt') : textFrames('done');
    }
    if (tools.length) return textFrames('done');
    const crew = /CREW (\{.*\})/.exec(all);
    return crew ? toolCallFrames('orchestrate_agents', JSON.parse(crew[1]), 'crew') : textFrames('ok');
  } });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, permissionMode: 'bypass', toolLoadingMode: 'full', defaultWorkspace: cwd, subagentMaxPerTurn: 32, subagentMaxConcurrent: 4, subagentBudgetMigrated: true,
    autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false }, semanticRetrievalV1: false, workDataEncryptionV1: false, schedulerEnabledV1: false, stewardEnabledV1: false, activeProvider: 'fake',
    externalMcpServers: [{ id: 'unreal-fake', command: process.execPath, args: [path.join(__dirname, 'lib', 'fake-editor-mcp.js')], env: { FAKE_EDITOR_LOG: log, FAKE_EDITOR_TOOLS: 'read_asset', FAKE_EDITOR_PROJECT: cwd }, enabled: true }],
    providers: [{ id: 'fake', label: 'Fixture', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'test-model' }] }));
  const s = loadServerInternals(['createSession', 'runSessionTurn', 'killAllMcpClients']);
  const crew = async nodes => {
    const { id } = await s.createSession({ title: 'crew', cwd }); let envelope = null;
    await s.runSessionTurn({ sessionId: id, message: 'CREW ' + JSON.stringify({ nodes }), cwd, source: 'http', onEvent: evt => { if (evt.type === 'agent_workflow' && evt.run) envelope = evt.run; } });
    return envelope;
  };
  const used = () => fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const node = (id, kind) => ({ id, task: `JOB ${kind} ${id}`, toolTier: 'exec' });
  try {
    await crew([node('ann', 'own'), node('bob', 'own')]);
    const places = ['ann', 'bob'].map(me => /[A-Z]:[^"\\]*(?:\\\\[^"\\]+)+/i.exec(seen[me][0])?.[0] || '');
    ok(places[0] && places[1] && places[0] !== places[1], `C1 两个助手各在自己的文件夹里跑命令(${JSON.stringify(places.map(p => p.slice(-40)))})`);
    ok(['ann', 'bob'].every(me => seen[me][1].includes('made by ' + me)), `C1b 编辑器看到的就是它刚改的(${JSON.stringify(seen).slice(0, 700)})`);
    const order = used().map(row => row.by); ok(order.join() === [order[0], order[0], order[2], order[2]].join() && order[0] !== order[2], `C2 两段操作不交错(${order})`);
    ok(['ann', 'bob'].every(me => fs.readFileSync(path.join(cwd, me + '.txt'), 'utf8') === 'made by ' + me) && fs.readFileSync(path.join(cwd, 'mine.txt'), 'utf8') === 'user is editing this\n' && git('rev-parse', 'HEAD') === head && !git('diff', '--cached', '--name-only'), 'C2b 两份都进了项目,用户没提交的改动、提交和暂存区原样');
    const before = used().length; await crew([node('early', 'clash'), node('late', 'clash')]);
    ok(/sub_workspace_conflict/.test(seen.late.join('\n')) && !/sub_workspace/.test(seen.early.join('\n')), `C3 后来的那个合不进去,收到原因(${seen.late.map(r => r.slice(0, 160)).join(' | ')})`);
    const calls = used().slice(before).filter(row => row.state === 'start').map(row => row.by);
    ok(calls.join() === 'early,late' && /color = both/.test(seen.late.at(-1)) && fs.readFileSync(path.join(cwd, 'shared.txt'), 'utf8').trim() === 'color = both', `C3b 合不进去时编辑器没被调用,改好之后再用(${calls} / ${fs.readFileSync(path.join(cwd, 'shared.txt'), 'utf8').trim()})`);
  } catch (error) { ok(false, '未预期异常:' + (error && error.stack || error)); }
  try { await s.killAllMcpClients(); } catch {}
  await fake.close(); await delay(300); try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  t.done({ exit: true });
})();
