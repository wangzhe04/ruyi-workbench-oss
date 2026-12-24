'use strict';
require('./lib/self-isolate-home.js');
// 子工作区默认开的底线：今天能做成的事照样做得成，没进项目的东西不会悄悄没了。真回合、真编排、真 git，假模型。
//   W1 先实现、再审查(后台跑，两个都用默认设置)：审查的那个用 git 看得到没提交的改动，也读得到留在 tmp/ 里的笔记；笔记最后在项目里
//   W2 明说 isolation:"worktree" 的节点做到一半失败：模型重试、用户重试都不会删掉它做好的东西；丢弃之后才能重跑
//   W3 模型把失败的节点换到用户没选过的服务商重试：自动档不问，但回执里写明，和新开时一样
//   W4 主对话在等别人让出文件夹：用户插话不用陪着等
//   W5 助手的命令在自己的副本里跑，没写工作目录也一样：路径退到如意的数据目录时不执行，说清原因，助手接着把活做完
// RUYI_TEST_SERVER_JS=<旧版 app/server.js> 时对旧版跑，五段都应当变红。
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createRunner } = require('./lib/harness');
const { loadServerInternals } = require('./lib/server-internals');
const { releaseEnvironment } = require('./lib/release-checks');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const t = createRunner('SUB-WORKSPACE SAFETY'), { ok } = t;
const text = message => typeof message.content === 'string' ? message.content : JSON.stringify(message.content || '');

(async () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-subws-safe-'))), cwd = path.join(root, 'work'), data = path.join(root, 'data');
  fs.mkdirSync(cwd); fs.mkdirSync(data);
  Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { WCW_TEST_NO_NET_ANCHORS: '1' });
  const git = (...args) => cp.execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t.local', ...args], { windowsHide: true, encoding: 'utf8' }).trim(), file = name => path.join(cwd, name);
  fs.writeFileSync(file('app.js'), 'let a = 1;\n'); fs.writeFileSync(file('.gitignore'), 'tmp/\n'); git('init', '-q'); git('config', 'core.autocrlf', 'false'); git('add', '-A'); git('commit', '-qm', 'start');
  fs.writeFileSync(file('app.js'), 'let a = 1;\nlet mine = 2; // not committed\n');

  const seen = {}; let recovered = false, runId = '';
  const helperStep = (who, done) => {
    if (who === 'impl') return done ? 'implemented' : ['powershell_run', { command: "Add-Content -Encoding ascii app.js 'let feature = 3;'; New-Item -ItemType Directory -Force tmp | Out-Null; Set-Content -Encoding ascii tmp\\notes.md 'notes for the reviewer'" }];
    if (who === 'review') return done === 0 ? ['powershell_run', { command: '$d = @(git diff); "lines: " + $d.Count; $d; git status --short' }] : done === 1 ? ['file_read', { path: 'tmp/notes.md' }] : 'reviewed';
    if (who === 'path') return done === 0 ? ['powershell_run', { command: "'start'\nGet-Content ..\\..\\config.json" }] : done === 1 ? ['powershell_run', { command: 'Get-Content app.js' }] : 'looked';
    if (who === 'asked') return recovered ? 'done' : done === 0 ? ['file_write', { path: 'long-work.txt', content: 'precious\n' }] : null;   // null：服务商报错
    return null;
  };
  const other = await startFakeProvider({ handler: () => textFrames('answered elsewhere') });
  const fake = await startFakeProvider({ handler(req) {
    const tools = req.messages.filter(m => m.role === 'tool').map(text), all = req.messages.filter(m => m.role === 'user').map(text).join('\n');
    if (text(req.messages.find(m => m.role === 'system') || {}).includes('子任务执行体')) {
      const who = /JOB-(\w+)/.exec(all)?.[1]; seen[who] = tools;
      const step = helperStep(who, tools.length);
      return step === null ? { status: 400, json: { error: { message: 'boom: invalid request' } } } : typeof step === 'string' ? textFrames(step) : toolCallFrames(step[0], step[1], who + tools.length);
    }
    const last = req.messages.findLastIndex(m => m.role === 'user'), call = /CALL (\{.*\})/.exec(text(req.messages[last]));
    if (req.messages.slice(last).some(m => m.role === 'tool') || !call) return textFrames('done');
    const [name, args] = Object.entries(JSON.parse(call[1]))[0]; return toolCallFrames(name, args, 'main' + req.index);
  } });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, permissionMode: 'auto', toolLoadingMode: 'full', defaultWorkspace: cwd, subagentMaxPerTurn: 32, subagentMaxConcurrent: 4, subagentBudgetMigrated: true, agentWorkflowMaxNodes: 16, agentAutoWake: false,
    autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false }, semanticRetrievalV1: false, workDataEncryptionV1: false, schedulerEnabledV1: false, stewardEnabledV1: false, activeProvider: 'mine',
    providers: [{ id: 'mine', label: 'Mine', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'test-model' }, { id: 'other', label: 'OtherCo', type: 'openai-compat', baseUrl: other.url, apiKey: 'k', model: 'other-model', models: ['other-model'] }] }));
  const s = loadServerInternals(['createSession', 'runSessionTurn', 'activeAgentRuns', 'readAgentRunSnapshot', 'launchPersistedAgentRun', 'EventStreamHooks', 'SubWorkspaceHooks', 'steerSessionCore', 'acquireResourceLease', 'releaseResourceLease', 'normalizeAgentResource', 'readConfig', 'killAllMcpClients']);
  const talk = async () => (await s.createSession({ title: 'crew', cwd })).id;
  const turn = async (sessionId, name, args, onEvent = () => {}) => { let answer = null; await s.runSessionTurn({ sessionId, message: 'CALL ' + JSON.stringify({ [name]: args }), cwd, source: 'http', onEvent: evt => { if (evt.type === 'agent_workflow' && evt.id) runId = evt.id; if (evt.type === 'tool_result' && String(evt.id).startsWith('main')) answer = evt.content; onEvent(evt); } }); return answer; };
  const settled = async () => { for (let i = 0; i < 900 && s.activeAgentRuns.size; i++) await delay(100); };
  const node = (id, more) => ({ id, task: `JOB-${id} do your part`, toolTier: 'exec', ...more });
  try {
    await turn(await talk(), 'orchestrate_agents', { background: true, nodes: [node('impl'), node('review', { dependsOn: ['impl'] })] }); await settled();
    ok(/\+let feature = 3;/.test(seen.review?.[0] || '') && /\+let mine = 2;/.test(seen.review[0]) && / M app\.js/.test(seen.review[0]), 'W1 the reviewer sees the uncommitted work with git: ' + String(seen.review?.[0]).slice(0, 300));
    ok(/notes for the reviewer/.test(seen.review?.[1] || '') && /notes for the reviewer/.test(fs.existsSync(file('tmp/notes.md')) ? fs.readFileSync(file('tmp/notes.md'), 'utf8') : ''), 'W1b what was left in tmp/ reaches the next helper and the project');

    const sid = await talk(); await turn(sid, 'orchestrate_agents', { nodes: [node('asked', { isolation: 'worktree' })] });
    const failed = (await s.readAgentRunSnapshot(sid, runId)).nodes[0], folder = failed.isolation?.path || '', kept = () => !!folder && fs.existsSync(path.join(folder, 'long-work.txt'));
    recovered = true;
    const byModel = await turn(sid, 'orchestrate_agents', { action: 'retry_node', runId, nodeId: 'asked', expectedAttempt: failed.attempts }); await settled();
    ok(failed.status === 'failed' && kept() && byModel?.ok === false && byModel.reason === 'pending_isolation' && /丢弃改动/.test(byModel.error), 'W2 the model cannot throw it away by retrying: ' + JSON.stringify([failed.status, byModel]));
    const byUser = await s.launchPersistedAgentRun({ sessionId: sid, runId, retryNodeId: 'asked', interventionKind: 'retry_node' }); await settled();
    ok(kept() && byUser.ok === false && /没合进项目的改动/.test(byUser.error || ''), 'W2b neither does the button: ' + JSON.stringify(byUser));
    const dropped = await s.SubWorkspaceHooks.action({ sessionId: sid, runId, nodeId: 'asked', action: 'discard', config: await s.readConfig(), byUser: true });
    const again = await s.launchPersistedAgentRun({ sessionId: sid, runId, retryNodeId: 'asked', interventionKind: 'retry_node' }); await settled();
    ok(dropped.ok && again.ok && (await s.readAgentRunSnapshot(sid, runId)).nodes[0].status === 'succeeded', 'W2c after the user decided it runs again: ' + JSON.stringify([dropped.status, again]));

    const fourth = await talk(); await turn(fourth, 'orchestrate_agents', { nodes: [node('path', { isolation: 'worktree' })] }); await settled();
    const pathNode = (await s.readAgentRunSnapshot(fourth, runId)).nodes[0];
    ok(/数据目录/.test(seen.path?.[0] || '') && !/providers/.test(seen.path[0]) && /let a = 1/.test(seen.path[1] || '') && pathNode.status === 'succeeded', 'W5 a path that leaves the copy for the data folder is not followed, and the helper goes on: ' + JSON.stringify([pathNode.status, seen.path]).slice(0, 600));

    const third = await talk(); await turn(third, 'orchestrate_agents', { nodes: [node('lost', { toolTier: 'read' })] });
    const before = other.requests.length, moved = await turn(third, 'orchestrate_agents', { action: 'retry_node', runId, nodeId: 'lost', expectedAttempt: 1, provider: 'other' }); await settled();
    ok(moved?.ok && other.requests.length > before && /OtherCo.*不是用户/.test((moved.notes || []).join()), 'W3 a retry that sends the work to a company the user did not choose says so: ' + JSON.stringify(moved));

    const lease = await s.acquireResourceLease('someone-else', [s.normalizeAgentResource('workspace:' + cwd, cwd)]), waiting = await talk();
    let steered = 0, result = null, over = 0;
    await turn(waiting, 'powershell_run', { command: 'echo hi' }, evt => {
      if (evt.type === 'agent_resource' && evt.state === 'waiting' && !steered) { steered = Date.now(); void s.steerSessionCore({ sessionId: waiting, text: 'leave that, answer me', mode: 'interrupt' }); }
      if (evt.type === 'tool_result' && !over) { result = evt.content; over = Date.now(); }
    });
    s.releaseResourceLease(lease);
    ok(steered && result?.steerInterrupted === true && result.code === 'resource_busy' && over - steered < 6000, `W4 an interjection ends the wait for the folder at once (${over - steered} ms): ${JSON.stringify(result)}`);
  } catch (error) { ok(false, 'unexpected: ' + (error && error.stack || error)); }
  try { await s.killAllMcpClients(); } catch {}
  await fake.close(); await other.close(); await delay(300); try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch {}
  t.done({ exit: true });
})();
