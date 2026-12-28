'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { functionBlock, bracedBlock, sliceBlock } = require('../lib/source-slice');
const source = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', name + '.js'), 'utf8');
const agents = source('08-agent-runs');
const workflow = source('09-workflow');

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
    parentSession: {}, config: {}, terminal: () => true, providerForNode: noop, normalizeCwd: noop,
    registerIntervention: noop, onEvent: noop, makeId: noop,
    nowIso: noop, settleIntervention: noop,
    proposeReplanPatch: () => { const patch = { status: 'pending', changes: [] }; proposals.push(patch); return { ok: true, patch }; },
    runSubAgent: ({ ctrl, onEvent }) => {
      calls.push(ctrl);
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
    appendAgentRunEvent: noop, terminal: () => true, dropNodeMail: noop,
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
