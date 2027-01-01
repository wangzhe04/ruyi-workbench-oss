'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { functionBlock, bracedBlock, sliceBlock } = require('../lib/source-slice');
const source = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', name + '.js'), 'utf8');
const agents = source('08-agent-runs');
const workflow = source('09-workflow');

test('the runner dispatches a saved role and a node override to their respective services', async t => {
  require('../lib/self-isolate-home');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'model-routing-'));
  const previous = [process.env.RUYI_HOME, process.env.WIN_CLAUDE_WORKBENCH_HOME];
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
  t.after(() => {
    for (const [i, name] of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME'].entries()) {
      if (previous[i] === undefined) delete process.env[name]; else process.env[name] = previous[i];
    }
    fs.rmSync(root, { recursive: true, force: true });
  });
  const app = require('../lib/server-internals').loadServerInternals(['normalizeAgentRole', 'normalizeAgentWorkflow', 'planNodeProviders', 'readConfig', 'PrivacyGateway', 'runAgentWorkflow'], { withEval: true });
  const calls = [];
  app.__eval('record => { runSubAgent = async opts => { record(opts.agentKey, opts.provider.id, opts.model); return { ok: true, result: "done" }; }; }')((...values) => calls.push(values));
  const providers = ['one', 'two'].map(id => ({ id, label: 'Gateway', type: 'openai-compat', baseUrl: 'https://' + id + '.invalid', model: 'same', models: [{ id: 'same' }] }));
  const role = app.normalizeAgentRole({ id: 'reader', providerId: ' two ', models: { openai: 'same' } }, { source: 'global' });
  const config = { ...await app.readConfig(), defaultWorkspace: root, activeProvider: 'one', providers, agentRoleOverrides: [role], agentIsolation: 'none', locale: 'en-US' };
  const nodes = [{ id: 'inherit', role: 'reader', task: 'read', isolation: 'none' }, { id: 'override', role: 'reader', task: 'read', isolation: 'none', model: 'same', engine: 'openai', providerId: ' one ' }];
  const saved = app.normalizeAgentWorkflow({ id: 'pair', title: 'Pair', nodes });
  const plan = (rows, options = {}) => app.planNodeProviders(rows, { config, current: providers[0], roles: [role], workflowId: saved.id, ...options });
  const routes = plan(saved.nodes);
  assert.deepEqual(routes.nodes.map(n => [n.providerId, n.model]), [['two', 'same'], ['one', 'same']]);
  assert.deepEqual(plan([nodes[0]], { roles: [{ ...role, source: 'project' }] }).others.map(p => p.id), ['two']);
  assert.equal(plan([{ ...nodes[0], model: 'same' }]).nodes[0].providerId, undefined, 'old node model follows the current service');
  const response = await app.PrivacyGateway.run('sess_modelpair01', config, () => app.runAgentWorkflow({ parentSession: { id: 'sess_modelpair01', cwd: root, turnSeq: 1 }, config, provider: providers[0], nodes: routes.nodes, maxNodes: 2, onEvent() {} }));
  assert.deepEqual(calls.sort(), [['inherit', 'two', 'same'], ['override', 'one', 'same']], JSON.stringify(response));
  providers[0].model = 'another'; providers[0].models = [];
  assert.deepEqual(plan(saved.nodes).nodes.map(n => [n.providerId, n.model]), [['two', 'same'], ['one', 'same']], 'a list that was never fetched refuses nothing');
  providers.pop(); providers[0].label = 'two';
  assert.match(plan([nodes[0]]).error, /same.*two/, 'a label cannot take the place of a removed ID');
});

const service = (id, models, more) => ({ id, label: id.toUpperCase(), type: 'openai-compat', baseUrl: 'https://' + id + '.invalid', model: models[0] || '', models: models.map(m => ({ id: m })), ...more });
// Plan and run a crew with two services that offer the same model name; what comes back is [node, engine, service, model] for each model call.
async function crew(t) {
  require('../lib/self-isolate-home');
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'model-routing-')), before = [process.env.RUYI_HOME, process.env.WIN_CLAUDE_WORKBENCH_HOME];
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
  t.after(() => {
    ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME'].forEach((name, i) => { if (before[i] === undefined) delete process.env[name]; else process.env[name] = before[i]; });
    fs.rmSync(root, { recursive: true, force: true });
  });
  const app = require('../lib/server-internals').loadServerInternals(['normalizeAgentRole', 'planNodeProviders', 'orchestrateModelNotes', 'readConfig', 'PrivacyGateway', 'runAgentWorkflow'], { withEval: true });
  const calls = [];
  app.__eval('record => { runSubAgent = async o => { record(o.agentKey, o.engine, o.engine === "claude" ? "" : o.provider.id, o.model); return { ok: true, result: "done" }; }; }')((...row) => calls.push(row));
  const base = { ...await app.readConfig(), defaultWorkspace: root, activeProvider: 'one', agentIsolation: 'none' };
  let count = 0;
  return async ({ two = service('two', ['same']), role, nodes, parentEngine = 'openai', settings, ...options }) => {
    const roles = [app.normalizeAgentRole({ id: 'reader', providerId: 'two', models: { openai: 'same' }, ...role }, { source: 'global' })];
    const providers = [service('one', ['same']), ...(two ? [two] : [])], config = { ...base, providers, agentRoleOverrides: roles, ...settings }, id = 'sess_crew' + String(++count).padStart(8, '0');
    const plan = app.planNodeProviders(nodes, { config, current: providers[0], roles, parentEngine, ...options });
    calls.length = 0;
    if (plan.error) return { plan };
    const result = await app.PrivacyGateway.run(id, config, () => app.runAgentWorkflow({ parentSession: { id, cwd: root, turnSeq: 1 }, config, provider: providers[0], nodes: plan.nodes, parentEngine, parentModel: '', maxNodes: 4, onEvent() {} }));
    return { plan, result, calls: calls.map(row => [...row]).sort(), notes: app.orchestrateModelNotes(plan.nodes, plan.home, config) };
  };
}
const node = (id, more) => ({ id, task: 'read', isolation: 'none', ...more });

test('a saved service is refused only when it is gone, has no address or has no model left', async t => {
  const run = await crew(t);
  for (const [why, two, noted] of [['an old list', service('two', ['older']), true], ['a list never fetched', service('two', [], { model: 'older' }), false], ['a hidden model', service('two', ['older', 'same'], { hiddenModels: ['same'] }), true]]) {
    const { calls, notes } = await run({ two, nodes: [node('a', { role: 'reader' })] });
    assert.deepEqual(calls, [['a', 'openai', 'two', 'same']], why);
    assert.equal(notes.length, noted ? 1 : 0, why);
    if (noted) assert.match(notes[0], /same/);
  }
  for (const [why, two, name] of [['gone', null, 'two'], ['no address', service('two', ['same'], { baseUrl: '' }), 'TWO (two)'], ['no model left', service('two', ['same'], { hiddenModels: ['same'] }), 'TWO (two)']]) {
    const { plan } = await run({ two, nodes: [node('a', { role: 'reader' })] });
    assert.deepEqual([plan.problem?.code, plan.problem?.params], ['agent_run.service_unavailable', { service: name, model: 'same' }], why);
    assert.equal(plan.error, plan.problem.message);
  }
});

test('a gate that only counts and a wait do not need the service of their role', async t => {
  const run = await crew(t);
  const { result, calls } = await run({ nodes: [node('a'), node('b'), node('count', { role: 'reader', gate: { mode: 'vote' }, dependsOn: ['a', 'b'] }), node('pause', { role: 'reader', wait: { mode: 'timer', durationMs: 1 } })] });
  assert.deepEqual([result.reason, calls.map(row => row[0])], [undefined, ['a', 'b']]);
});

test('a live call that repeats the model name of the role keeps the service of the role', async t => {
  const run = await crew(t), nodes = [node('a', { role: 'reader', model: 'same' })];
  assert.deepEqual((await run({ nodes })).calls, [['a', 'openai', 'two', 'same']]);
  assert.deepEqual((await run({ nodes, workflowId: 'old' })).calls, [['a', 'openai', 'one', 'same']], 'an old template with a bare model follows the current service');
  assert.deepEqual((await run({ nodes: [node('a', { role: 'reader', model: 'same', providerId: 'one' })] })).calls, [['a', 'openai', 'one', 'same']], 'a named service wins');
});

test('a role with its own Claude model stays in Claude Code when Claude Code starts it', async t => {
  const run = await crew(t), nodes = [node('a', { role: 'reader' })], both = { models: { openai: 'same', claude: 'opus' } };
  assert.deepEqual((await run({ nodes, role: both, parentEngine: 'claude' })).calls, [['a', 'claude', '', 'opus']]);
  assert.deepEqual((await run({ nodes, role: { models: { openai: 'other', claude: 'opus' } }, two: service('two', ['other']), parentEngine: 'claude' })).calls, [['a', 'claude', '', 'opus']], 'also when only the saved service has the other model');
  assert.deepEqual((await run({ nodes, role: both })).calls, [['a', 'openai', 'two', 'same']]);
  assert.deepEqual((await run({ nodes, parentEngine: 'claude' })).calls, [['a', 'openai', 'two', 'same']], 'without a Claude model the saved service runs it');
  assert.equal((await run({ nodes, role: both, parentEngine: 'claude', settings: { subagentPreferredProvider: 'one' } })).plan.nodes[0].providerId, 'two', 'with a service chosen for sub-agents they do not run in Claude Code anyway');
  assert.deepEqual((await run({ nodes: [node('a', { role: 'reader', engine: 'openai' })], role: both, parentEngine: 'claude' })).calls, [['a', 'openai', 'two', 'same']]);
});

test('a model resume cannot reopen a crew stopped in another window', async () => {
  const run = { id: 'r', sessionId: 's', status: 'interrupted', eventSeq: 3, nodes: [] };
  const scope = {
    activeAgentRuns: new Map(), resumeInFlight: new Set(), pendingAgentNodeRetries: new Set(), safeSessionId: id => id,
    readAgentRunRecord: async () => ({ run }), readAgentRunSnapshot: async () => ({ ...run, status: 'stopped', eventSeq: 5 }),
    loadSession: async () => ({}), readConfig: async () => ({}), AGENT_ROLE_MODE_RANK: { default: 0 },
    resolvePermissionMode: () => 'default', agentRoleParentMode: mode => mode, modelMayRunNodes: () => true,
    syncRunEventSeq: async () => assert.fail('a stopped run reached resume preparation'),
  };
  const resume = Function(...Object.keys(scope), ['retryNodeProblem', 'resumeAgentRunByModel', 'launchPersistedAgentRun']
    .map(name => functionBlock(workflow, name)).join('\n') + '\nreturn resumeAgentRunByModel;')(...Object.values(scope));
  assert.equal((await resume({ sessionId: 's', runId: 'r' })).reason, 'stale_attempt');
});

test('Stop interrupts a Claude relay request before the CLI exits', () => {
  const ctrl = new AbortController(), noop = () => {};
  const reg = { state: 'running', exited: false };
  const grant = reg.internalMcpGrant = { reg, tokenHash: Buffer.alloc(1), controllers: new Set([ctrl]) };
  const scope = { activeChildren: new Map([['s', reg]]), grants: new Set([grant]),
    logEvent: noop, clearPendingPermissions: noop, clearPendingQuestions: noop, clearPendingPlans: noop };
  const stop = Function(...Object.keys(scope), [
    functionBlock(source('13af-internal-mcp-relay'), 'revoke'), 'const InternalMcpHooks = { revoke };',
    functionBlock(source('04-permission-runtime'), 'stopSession'), 'return stopSession;',
  ].join('\n'))(...Object.values(scope));
  assert.ok(stop('s'));
  assert.equal(ctrl.signal.aborted, true);
  assert.equal(scope.grants.size, 0);
});

test('a stopped turn cannot start a background helper after resolving the workflow', async () => {
  const ctrl = new AbortController(), calls = [];
  const scope = { ctrl, recover: undefined, delegationPlan: null, subagentTurnCap: 2, subagentTotal: 0, subagentBudgetRevision: 0,
    session: {}, config: {}, provider: {}, agentRoles: [], model: '', bridgedRoute: {}, isProviderPlanMode: false,
    effectivePermissionModeNow: () => 'default', orchestrateArgsProblem: () => '', normalizeCwd: () => '.',
    resolveOrchestrateNodes: async () => { ctrl.abort(); return { nodes: [{}] }; },
    planNodeProviders: nodes => ({ nodes, others: [] }), orchestrateModeProblem: () => null,
    confirmNodeProviders: async () => null, reg: {}, executionOwner: {}, orchestrateModelNotes: () => [],
    makeId: () => 'run', helperLaunch: () => ({}), backgroundAgentRunIds: new Set(), activeAgentRuns: new Map(),
    runAgentWorkflow: async () => { calls.push('started'); return { ok: true }; },
  };
  const launch = Function(...Object.keys(scope), bracedBlock(source('12e-turn-tools'), 'const launchOrchestrateFromTurn =') +
    '; return launchOrchestrateFromTurn;')(...Object.values(scope));
  const result = await launch({ workflowId: 'saved', background: true });
  assert.deepEqual(calls, []);
  assert.equal(result.startedCount, 0);
  assert.equal(result.ok, false);
});

test('in-flight validation defers dispatch, blocking, skipping and arming', () => {
  const step = Function(functionBlock(agents, 'computeSchedulerStep') + '; return computeSchedulerStep')();
  const a = { id: 'A', status: 'succeeded' };
  const nodes = [a, { id: 'B', status: 'succeeded' },
    ...['worker', 'conditional', 'timer'].map(id => ({ id, status: 'queued', dependsOn: ['A'], condition: id === 'conditional' }))];
  const decide = inFlightIds => step(nodes, { inFlightIds, concurrency: 2, isTerminal: n => n.status !== 'queued',
    failureContinues: () => false, evalCondition: () => false, isWaitNode: n => n.id === 'timer' });
  for (const status of ['succeeded', 'failed']) {
    a.status = status;
    const pending = decide(['A']);
    for (const key of ['toDispatch', 'toBlock', 'toSkip', 'toArm']) assert.deepEqual(pending[key], [], key);
  }
  assert.equal(decide([]).toBlock.length, 3);
  a.status = 'succeeded';
  assert.deepEqual(decide([]).toDispatch, ['worker']);
  assert.deepEqual(decide([]).toArm, ['timer']);
  assert.deepEqual(decide([]).toSkip, [{ id: 'conditional' }]);
});

function replan(stopped) {
  const localCtrl = new AbortController();
  const runtime = { stopRequested: stopped };
  const node = { id: 'A', status: 'failed', replan: true };
  const reviews = [], calls = [], proposals = [], run = {};
  const noop = () => {};
  const scope = {
    localCtrl, runtime, node, nodes: [node], reviews, run, runId: 'crew', roleLibrary: new Map(),
    parentSession: {}, config: {}, terminal: () => true, providerForNode: noop, modelForNode: () => 'model the step ran with', normalizeCwd: noop,
    registerIntervention: noop, onEvent: noop, makeId: noop,
    nowIso: noop, settleIntervention: noop,
    proposeReplanPatch: () => { const patch = { status: 'pending', changes: [] }; proposals.push(patch); return { ok: true, patch }; },
    runSubAgent: ({ ctrl, model, onEvent }) => {
      calls.push(ctrl); run.asked = model;
      return new Promise(resolve => ctrl.signal.addEventListener('abort', () => {
        onEvent({ type: 'subagent_usage', inTok: 2, outTok: 1 });
        resolve({ ok: false });
      }));
    },
  };
  if (stopped) localCtrl.abort();
  const launch = bracedBlock(workflow, 'if (node.replan === true');
  assert.ok(launch);
  Function(...Object.keys(scope), [functionBlock(agents, 'accumulateRunUsage'), sliceBlock(workflow, 'const runAborted =', ';', { inclusive: true }), bracedBlock(workflow, 'const fillReplanChanges ='), launch].join('\n'))(...Object.values(scope));
  return { localCtrl, calls, proposals, reviews, run };
}

test('Stop before failure suppresses replan proposal and review', () => {
  const { calls, proposals } = replan(true);
  assert.deepEqual(proposals, []);
  assert.equal(calls.length, 0);
});

test('Stop reaches a running replan reviewer and the crew tracks settlement', async () => {
  const { localCtrl, calls, reviews, proposals, run } = replan(false);
  assert.equal(calls.length, 1);
  assert.equal(run.asked, 'model the step ran with', 'the review goes to the service of the step, so it takes the model of the step, too');
  localCtrl.abort();
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(reviews.length, 1);
  await Promise.all(reviews);
  assert.equal(proposals[0].status, 'rejected');
  assert.equal(run.totalTokens, 3);
});

test('a timer succeeds on the first elapsed tick and after sleep, external probes still time out', async () => {
  const start = Date.parse('2026-01-01T00:00:00Z');
  let elapsed = 0;
  const noop = () => {};
  const scope = { Date: { parse: Date.parse, now: () => start + elapsed }, nowIso: () => new Date(start + elapsed).toISOString(),
    runAborted: () => false, onEvent: noop, progress: () => ({ completedNodes: 0, totalNodes: 1 }), deriveNodeOutputs: noop,
    appendAgentRunEvent: noop, terminal: () => true, dropNodeMail: noop, nodeSteers: { over: noop },
    run: {}, runId: 'crew', parentSession: {}, config: {}, waitCwd: '.' };
  const { pollOne, normalizeWaitSpec } = Function(...Object.keys(scope), [
    functionBlock(agents, 'normalizeWaitSpec'), functionBlock(agents, 'evalWaitCondition'),
    bracedBlock(workflow, 'const pollOne ='), 'return { pollOne, normalizeWaitSpec };',
  ].join('\n'))(...Object.values(scope));
  const wait = normalizeWaitSpec({ mode: 'timer', durationMs: 14500, timeoutMs: 15000, pollMs: 5000 });
  const fresh = () => ({ status: 'waiting', waitStartedAt: new Date(start).toISOString(), wait });
  const a = fresh(), b = fresh(), probe = { ...fresh(), wait: { mode: 'file', timeoutMs: 15000 } };
  for (elapsed of [2000, 8000, 14000]) {
    await pollOne(a);
    assert.equal(a.status, 'waiting');
  }
  elapsed = 20000;
  await pollOne(b);
  assert.equal(b.status, 'succeeded', b.errorClass);
  elapsed = 16000;
  await pollOne(a);
  assert.equal(a.status, 'succeeded');
  await pollOne(probe);
  assert.equal(probe.errorClass, 'wait_timeout');
});
