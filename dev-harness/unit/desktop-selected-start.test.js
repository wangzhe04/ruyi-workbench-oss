'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'selected-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 }));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), {
  WCW_BRIDGED_TURN_WAIT_MS: '40', WCW_BRIDGED_ENTRY_START_TIMEOUT_MS: '80', WCW_DESKTOP_TURN_START_MS: '500',
});
const app = require('../lib/server-internals').loadServerInternals(['TurnParts', 'runSubAgentCoreBody', 'buildVolatileParts', 'collectBridgedToolsForTurn'], { withEval: true });
const desktop = 'ai-computer-control', name = 'ai_computer_control__screenshot';
const config = { locale: 'en-US', toolLoadingMode: 'full', desktopMcp: { enabled: true, command: 'fixture' }, defaultWorkspace: root };
const provider = { id: 'fake', model: 'fake', baseUrl: 'https://example.invalid' };
const caps = { desktopMcp: { pending: true, present: false } };
// Keep the real client registry, scan, caches, session filters and prompt. Neither a program nor a provider is contacted.
app.__eval(`caps => {
  capabilitiesForSessionTurn = capabilitiesForTurn = async () => caps;
  readProjectMemory = async () => null;
  getAgentRoleLibrary = loadAllPlaybooks = resolveEnabledSkillEntries = async () => [];
  createTurnSchemas = () => ({});
  resolveExternalMcpServers = () => [{ id: DESKTOP_MCP_SERVER_ID, command: 'fixture' }];
  ThreadMemoryHooks.forHelper = async () => ({ core: () => [] });
  buildProviderSystemPrompt = (provider, model, cwd, tools, caps, config) => {
    throw Object.assign(new Error('prompt ready'), { tools: tools.map(t => t.function.name), prompt: buildVolatileParts(provider, tools, caps, config) });
  };
}`)(caps);
function setup(t) {
  const gate = Promise.withResolvers(), began = Promise.withResolvers(), events = [], ctrl = new AbortController();
  app.__eval(`(gate, began) => {
    invalidateMcpRuntime(DESKTOP_MCP_SERVER_ID);
    McpStdioClient.prototype.start = async function () { began(); await gate; this.tools = [{ name: 'screenshot' }]; };
    McpStdioClient.prototype.kill = () => {};
  }`)(gate.promise, began.resolve);
  t.after(() => gate.resolve());
  const session = { id: 'fixture', cwd: root, mcpServers: [desktop] }, onEvent = e => events.push(e);
  async function turn() {
    const { prep, native } = await app.TurnParts.prepareAttemptTools({ session, provider, config, signal: ctrl.signal, onEvent });
    const ready = prep.complete(native);
    return { tools: ready.bridged.tools.map(t => t.function.name), prompt: app.buildVolatileParts(provider, ready.allTools, ready.caps, config) };
  }
  async function helper(roleDefinition) {
    const life = {};
    try {
      await app.runSubAgentCoreBody({ parentSession: session, provider, config, roleDefinition, ctrl, onEvent, subagentId: 'one', task: 'read', depth: 1 }, life);
      assert.fail('expected a prompt');
    } catch (e) {
      if (e.message !== 'prompt ready') throw e;
      return e;
    } finally { life.stopBeats(); }
  }
  return { turn, helper, events, ctrl, began: began.promise, open: gate.resolve };
}
test('Stop during discovery clears the status and never starts a component for this turn', async t => {
  const w = setup(t), search = Promise.withResolvers();
  const restore = app.__eval(`gate => {
    const pending = desktopMcpDetectionPending, known = awaitDesktopMcpKnown;
    desktopMcpDetectionPending = () => true;
    awaitDesktopMcpKnown = () => gate;
    return () => { desktopMcpDetectionPending = pending; awaitDesktopMcpKnown = known; };
  }`)(search.promise);
  t.after(() => { search.resolve(); restore(); });
  const turn = w.turn();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(w.events[0]?.state, 'waiting');
  w.ctrl.abort();
  assert.deepEqual((await turn).tools, []);
  assert.equal(w.events.at(-1).state, 'released');
  assert.equal(app.__eval('mcpClientPending.size'), 0);
});
test('selected turn and named roles see a start later than both scan budgets, ordinary turns return first', async t => {
  const w = setup(t), first = w.turn();
  await w.began;
  const roles = [w.helper({ mcpServers: [desktop] }), w.helper({ openaiTools: [name] })];
  const other = await app.collectBridgedToolsForTurn(config);
  assert.deepEqual(other.tools, []);
  await new Promise(resolve => setTimeout(resolve, 110));
  w.open();
  for (const answer of await Promise.all([first, ...roles])) {
    assert.ok(answer.tools.includes(name));
    assert.ok(answer.prompt.includes('1 desktop-control tools'), 'the capability line counts the newly available tool');
    assert.doesNotMatch(answer.prompt, /still starting/i);
  }
});
test('a bounded wait explains the missing tools to the model and clears the activity line', async t => {
  const w = setup(t), [result, role] = await Promise.all([w.turn(), w.helper({ openaiTools: [desktop + ':*'] })]);
  assert.deepEqual(result.tools, []);
  assert.ok(/desktop.*still starting.*try again/i.test(result.prompt));
  assert.ok(/desktop.*still starting.*try again/i.test(role.prompt));
  assert.equal(caps.desktopMcp.starting, undefined);
  const { createTurnActivity, describeTurnActivity } = await import('../../ruyi-workbench/app/public/js/turn-activity.js');
  const activity = createTurnActivity(), waits = w.events.filter(e => e.type === 'agent_resource' && !e.subagentId);
  assert.deepEqual(waits.map(e => e.state), ['waiting', 'released']);
  activity.start(); activity.consume(waits[0]);
  assert.equal(describeTurnActivity(activity.snapshot(), key => key).action, 'turnActivity.waiting.desktopStart');
  activity.consume(waits[1]);
  assert.equal(activity.snapshot().resourceWait, null);
  w.open();
  assert.deepEqual((await w.turn()).tools, [name]);
});
test('Stop after the scan ends releases both waits while the component is still starting', async t => {
  const w = setup(t), answers = Promise.all([w.turn(), w.helper({ openaiTools: ['screenshot'] })]);
  await w.began;
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(w.events.filter(e => e.state === 'waiting').length, 2);
  w.ctrl.abort();
  assert.ok(await Promise.race([answers, new Promise(resolve => setImmediate(() => resolve(null)))]));
  assert.equal(w.events.filter(e => e.state === 'released').length, 2);
});
test('Stop during the initial scan releases the selected turn without ending the shared start', async t => {
  const w = setup(t), turn = w.turn();
  await w.began;
  w.ctrl.abort();
  const result = await Promise.race([turn, new Promise(resolve => setImmediate(() => resolve(null)))]);
  assert.ok(result);
  assert.doesNotMatch(result.prompt, /still starting/i);
  assert.equal(w.events.at(-1)?.state, 'released');
  w.open();
  assert.equal((await app.collectBridgedToolsForTurn(config, { only: [desktop] })).tools.length, 1);
});
