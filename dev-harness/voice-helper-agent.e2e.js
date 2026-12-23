'use strict';
require('./lib/self-isolate-home.js');
// A helper agent works in its own copy of the project. A voice that it makes there belongs to the project all the same: the
// helper can open its own files, the thread finds the job afterwards. Real turn, real git, fake model, fake speech.
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { loadServerInternals } = require('./lib/server-internals');
const { releaseEnvironment } = require('./lib/release-checks');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const t = createRunner('VOICE HELPER AGENT'), { ok } = t;
const text = message => typeof message.content === 'string' ? message.content : JSON.stringify(message.content || '');

(async () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-voice-helper-agent-'))), cwd = path.join(root, 'work'), data = path.join(root, 'data');
  for (const dir of [cwd, data, path.join(root, 'toolbox', 'components')]) fs.mkdirSync(dir, { recursive: true });
  Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { WCW_TEST_NO_NET_ANCHORS: '1', RUYI_TOOLBOX_HOME: path.join(root, 'toolbox'),
    RUYI_BUNDLED_COMPONENTS: path.join(__dirname, '..', 'ruyi-workbench', 'components'), RUYI_VOICE_HELPER: path.join(__dirname, 'lib', 'fake-speech-helper.js') });
  const git = (...args) => cp.execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t.local', ...args], { windowsHide: true, encoding: 'utf8' });
  fs.writeFileSync(path.join(cwd, 'app.js'), 'let a = 1;\n'); git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'start');
  let seen = [], runId = '';
  const fake = await startFakeProvider({ handler(req) {
    const tools = req.messages.filter(m => m.role === 'tool').map(text);
    if (text(req.messages.find(m => m.role === 'system') || {}).includes('子任务执行体')) {
      seen = tools;
      if (!tools.length) return toolCallFrames('toolbox_voice__voice_generate', { lines: ['请把车门关上。'] }, 'h0');
      const folder = /"folder":\s*"((?:[^"\\]|\\.)*)"/.exec(tools[0])?.[1];
      if (tools.length === 1 && folder) return toolCallFrames('file_read', { path: path.join(JSON.parse('"' + folder + '"'), 'timings.json') }, 'h1');
      return textFrames('spoken');
    }
    const last = req.messages.findLastIndex(m => m.role === 'user'), call = /CALL (\{.*\})/.exec(text(req.messages[last]));
    if (req.messages.slice(last).some(m => m.role === 'tool') || !call) return textFrames('done');
    const [name, args] = Object.entries(JSON.parse(call[1]))[0]; return toolCallFrames(name, args, 'main' + req.index);
  } });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, permissionMode: 'auto', toolLoadingMode: 'full', privacyModeV1: 'off', defaultWorkspace: cwd, subagentBudgetMigrated: true, autoImportMcpServers: false,
    autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false }, semanticRetrievalV1: false, workDataEncryptionV1: false, schedulerEnabledV1: false, stewardEnabledV1: false,
    activeProvider: 'mine', providers: [{ id: 'mine', label: 'Mine', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'test-model', contextWindow: 1000000 }] }));
  const s = loadServerInternals(['createSession', 'runSessionTurn', 'activeAgentRuns', 'readAgentRunSnapshot', 'readConfig', 'RuyiHyperLink', 'killAllMcpClients']);
  try {
    const session = await s.createSession({ title: 'crew', cwd });
    const node = { id: 'speaker', task: 'Speak the line and check its words.', toolTier: 'exec', isolation: 'worktree' };
    await s.runSessionTurn({ sessionId: session.id, message: 'CALL ' + JSON.stringify({ orchestrate_agents: { nodes: [node] } }), cwd, source: 'http', onEvent: event => { if (event.type === 'agent_workflow' && event.id) runId = event.id; } });
    for (let i = 0; i < 600 && s.activeAgentRuns.size; i++) await new Promise(r => setTimeout(r, 100));
    const [done] = (await s.readAgentRunSnapshot(session.id, runId)).nodes;
    ok(done.status === 'succeeded' && !!done.isolation, 'the helper worked in its own copy: ' + JSON.stringify([done.status, done.isolation?.status]));
    ok(/"state":\s*"done"/.test(seen[0] || ''), 'it made the voice: ' + String(seen[0]).slice(0, 200));
    ok(/车/.test(seen[1] || '') && !/not-allowed/.test(seen[1]), 'and opened the words of its own voice: ' + String(seen[1]).slice(0, 200));
    const list = await s.RuyiHyperLink.inspect({ action: 'list', profile: 'voice' }, { session, sessionId: session.id, workingDir: cwd }, await s.readConfig());
    ok(list.items?.length === 1 && list.items[0].state === 'done', 'the thread finds the job in the list of the project: ' + JSON.stringify(list).slice(0, 300));
  } catch (error) { ok(false, 'unexpected: ' + (error && error.stack || error)); }
  try { await s.killAllMcpClients(); } catch {}
  await fake.close(); await new Promise(r => setTimeout(r, 300)); try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  t.done({ exit: true });
})();
