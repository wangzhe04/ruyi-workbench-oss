'use strict';
require('./lib/self-isolate-home.js');
// Ruyi was just started and a component of the toolbox is still starting: the first turn has its tools all the same, the call waits
// for the component, and a tool that it no longer has is named as such, without asking the user about it. Real turns, a real program
// on stdio, a fake model. Every "life" is a Ruyi that was started again over the same data folder.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { loadServerInternals } = require('./lib/server-internals');
const { releaseEnvironment } = require('./lib/release-checks');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const t = createRunner('COMPONENT FIRST TURN'), { ok } = t;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), text = m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
const READ = 'toolbox_paper__paper_read', OLD = 'toolbox_paper__paper_old';

(async () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-first-turn-'))), [cwd, data, program, components] = ['work', 'data', 'program', 'toolbox/components'].map(name => path.join(root, name));
  for (const dir of [cwd, data, program, components]) fs.mkdirSync(dir, { recursive: true });
  Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { WCW_TEST_NO_NET_ANCHORS: '1', RUYI_TOOLBOX_HOME: path.join(root, 'toolbox'), WCW_BRIDGED_TURN_WAIT_MS: '300', WCW_BRIDGED_ENTRY_START_TIMEOUT_MS: '600' });
  fs.writeFileSync(path.join(program, 'start.js'), `'use strict';
const fs = require('node:fs'), path = require('node:path'), now = JSON.parse(fs.readFileSync(path.join(__dirname, 'behaviour.json'), 'utf8'));
let rest = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  const lines = (rest + chunk).split('\\n'); rest = lines.pop();
  for (const line of lines) {
    const { id, method, params } = JSON.parse(line); if (id === undefined) continue;
    let result = {};
    if (method === 'initialize') result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'paper', version: '1' } };
    if (method === 'tools/list') result = { tools: now.tools.map(name => ({ name, description: 'Paper: ' + name, inputSchema: { type: 'object', properties: { file: { type: 'string' } } } })) };
    if (method === 'tools/call') { fs.appendFileSync(path.join(__dirname, 'calls.log'), params.name + '\\n'); result = { content: [{ type: 'text', text: '{"ok":true,"words":"WORDS ON THE PAPER"}' }] }; }
    setTimeout(() => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n'), method === 'initialize' ? now.delay : 0);
  }
});
`);
  fs.writeFileSync(path.join(components, 'paper.json'), JSON.stringify({ schema: 1, id: 'paper', kind: 'mcp', name: '读纸', nameEn: 'Read paper', version: '1.0.0', storesText: false, sendsOut: false,
    run: { command: process.execPath, args: [path.join(program, 'start.js')], cwd: program } }));
  const behave = (delay, tools) => fs.writeFileSync(path.join(program, 'behaviour.json'), JSON.stringify({ delay, tools }));
  const calls = () => fs.existsSync(path.join(program, 'calls.log')) ? fs.readFileSync(path.join(program, 'calls.log'), 'utf8').trim().split('\n') : [];
  let helper = [];
  const fake = await startFakeProvider({ handler(req) {
    const results = req.messages.filter(m => m.role === 'tool');
    if (text(req.messages.find(m => m.role === 'system') || {}).includes('子任务执行体')) {
      helper.push({ tools: req.tools.map(x => x.function.name), results: results.map(text) });
      return results.length ? textFrames('helped') : toolCallFrames(READ, { file: 'b.png' }, 'h0');
    }
    const last = req.messages.findLastIndex(m => m.role === 'user'), call = /CALL (\{.*\})/.exec(text(req.messages[last]));
    if (req.messages.slice(last).some(m => m.role === 'tool') || !call) return textFrames('done');
    const [name, args] = Object.entries(JSON.parse(call[1]))[0]; return toolCallFrames(name, args, 'main' + req.index);
  } });
  const config = permissionMode => fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, permissionMode, toolLoadingMode: 'full', privacyModeV1: 'off', defaultWorkspace: cwd, subagentBudgetMigrated: true,
    autoImportMcpServers: false, autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], semanticRetrievalV1: false, schedulerEnabledV1: false, stewardEnabledV1: false,
    activeProvider: 'mine', providers: [{ id: 'mine', label: 'Mine', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'test-model', contextWindow: 1000000 }] }));
  let app;
  // One turn as the first one of a Ruyi that was just started: what the model was offered, and what it heard of its call.
  async function life(delay, tools, message, mode = 'bypass') {
    behave(delay, tools); config(mode);
    app = loadServerInternals(['createSession', 'runSessionTurn', 'activeAgentRuns', 'killAllMcpClients', 'flushWorkbenchLogs']);
    const session = await app.createSession({ title: 'first', cwd }), events = [], from = fake.requests.length;
    await app.runSessionTurn({ sessionId: session.id, message, cwd, source: 'http', onEvent: event => events.push(event) });
    for (let i = 0; i < 300 && app.activeAgentRuns.size; i++) await sleep(50);
    const sent = fake.requests.slice(from), heard = sent.flatMap(r => r.messages.filter(m => m.role === 'tool')).map(text);
    await sleep(200); app.killAllMcpClients(); await sleep(900); await app.flushWorkbenchLogs();
    return { offered: (sent[0].tools || []).map(x => x.function.name), heard: heard[0] || '', events };
  }
  const call = (name, args) => 'CALL ' + JSON.stringify({ [name]: args });
  try {
    await life(0, ['paper_read', 'paper_old'], 'hello');
    const first = await life(1800, ['paper_read'], call(READ, { file: 'a.png' }));
    ok(first.offered.includes(READ), 'the first turn has the tool while its component is still starting');
    ok(/WORDS ON THE PAPER/.test(first.heard), 'the call waits for the component and gets its answer: ' + first.heard.slice(0, 200));
    ok(calls().join() === 'paper_read', 'the component was called once: ' + calls().join());

    await life(0, ['paper_read', 'paper_old'], 'hello');
    const gone = await life(1200, ['paper_read'], call(OLD, {}), 'default');
    ok(gone.offered.includes(OLD), 'a tool of the last list is offered');
    ok(/no longer has the tool paper_old/.test(gone.heard) && /现在没有 paper_old/.test(gone.heard) && /paper_read/.test(gone.heard), 'the call to a tool that is gone says so: ' + gone.heard.slice(0, 300));
    ok(!gone.events.some(event => /permission/.test(event.type) && event.toolName === OLD) && calls().length === 1, 'nobody was asked about it, nothing was called');
    const later = await life(1200, ['paper_read'], 'hello');
    ok(later.offered.includes(READ) && !later.offered.includes(OLD), 'after that the kept list is the new one');

    await life(1500, ['paper_read'], call('orchestrate_agents', { nodes: [{ id: 'reader', task: 'Read the paper.', toolTier: 'exec' }] }));
    ok(helper[0]?.tools.includes(READ), 'a helper that begins at once has the tool, too');
    ok(/WORDS ON THE PAPER/.test(helper[1]?.results[0] || ''), 'and its call waits as well: ' + String(helper[1]?.results[0]).slice(0, 200));
    ok(calls().length === 2, 'one more call: ' + calls().length);
  } catch (error) { t.fail('unexpected: ' + (error && error.stack || error)); }
  try { app?.killAllMcpClients(); } catch { /* ended */ }
  await fake.close();
  for (let left = 20; fs.existsSync(root) && left; left--) { await sleep(400); try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* a program is still ending */ } }
  t.done({ exit: true });
})();
