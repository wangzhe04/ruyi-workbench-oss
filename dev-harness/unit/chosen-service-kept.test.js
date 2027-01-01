'use strict';
// A step of a crew whose service was chosen by name stays with that service for good: in a follow-up, in a retry, in a step out of the
// pool, and when the run is taken up again. When the service is no longer in the settings it stops and says so, as at the first start.
// Only a service that nobody had named gives way, to the one of the thread, and that is said, too. Invented home, no model is called.
const { test, after, beforeEach } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-kept-')), home = path.join(root, 'home'), data = path.join(root, 'data'), work = path.join(root, 'work');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data)); for (const dir of [home, data, work]) fs.mkdirSync(dir, { recursive: true });
const s = require('../lib/server-internals').loadServerInternals(['readConfig', 'writeConfig', 'createSession', 'saveSession', 'loadSession', 'planNodeProviders', 'savedModelProblem', 'resolveOrchestrateFollowup', 'resolveOrchestrateNodes',
  'confirmNodeProviders', 'cliAgentLaunchService', 'runAgentWorkflow', 'launchPersistedAgentRun', 'retryFailedAgentNode', 'materializePoolItem', 'saveAgentRun', 'activeAgentRuns', 'readAgentRunSnapshot', 'autoResumeInterruptedRuns', 'buildAgentRunEnvelope', 'PrivacyGateway'], { withEval: true });
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const calls = [];   // [step, service, model] of every call of a model
let answer = () => ({ ok: true, result: 'done' });
s.__eval('probeDesktopPythonAsync = async () => null');   // no look for the desktop component: under load that one process outlives the test
s.__eval('run => { runSubAgent = run; }')(async o => { 
  calls.push([o.agentKey, o.engine === 'claude' ? 'claude' : o.provider?.id, o.model]);
  o.onEvent({ type: 'subagent', state: 'start', model: o.model, provider: `${o.provider?.label} (${o.provider?.id})` });   // as 08 runSubAgentCore
  return answer(o);
});
beforeEach(() => { calls.length = 0; answer = () => ({ ok: true, result: 'done' }); });

const service = (id, models = ['same'], more) => ({ id, label: 'Gateway ' + id, type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/' + id, apiKey: 'k', model: models[0] || '', models: models.map(name => ({ id: name })), ...more });
const settings = async (...providers) => { await s.writeConfig({ ...(await s.readConfig()), activeProvider: 'one', agentIsolation: 'none', autonomyAutoResume: true, permissionMode: 'auto', providers }); return s.readConfig(); };
async function thread(providerId = 'one') {
  const made = await s.createSession({ title: 't', cwd: work }); made.engineRoute = { engine: 'openai', providerId, model: 'same' }; await s.saveSession(made); return s.loadSession(made.id);
}
const quiet = async () => { for (let n = 0; n < 300 && s.activeAgentRuns.size; n++) await new Promise(r => setTimeout(r, 10)); };
async function start(session, config, args, options = {}) {
  const followup = args.followup ? await s.resolveOrchestrateFollowup(args, session, work, config) : null;
  const plan = s.planNodeProviders(followup ? followup.nodes : args.nodes, { config, current: config.providers[0], providerId: args.providerId, picked: followup?.picked, userChose: true, ...options });
  assert.equal(plan.error, undefined);
  const result = await s.PrivacyGateway.run(session.id, config, () => s.runAgentWorkflow({ parentSession: session, config, provider: config.providers[0], nodes: plan.nodes, maxNodes: 6, onEvent() {}, permModeOverride: 'auto', background: true }));
  return { ...result, notes: followup?.notes || [] };
}
// As if the program had been closed in the middle of the run.
async function cutOff(session, runId, change = () => {}) {
  const run = await s.readAgentRunSnapshot(session.id, runId); run.status = 'interrupted';
  for (const node of run.nodes) Object.assign(node, { status: 'interrupted', result: '', completedAt: null }); change(run);
  await s.saveAgentRun(run); calls.length = 0; return run;
}
const again = async (session, runId) => { const taken = await s.launchPersistedAgentRun({ sessionId: session.id, runId, interventionKind: 'resume' }); await quiet(); return taken; };
const step = (id, more) => ({ id, task: 'read', toolTier: 'read', ...more });
const refusedFor = (taken, name) => {
  assert.deepEqual([taken.ok, taken.error?.code, taken.error?.params], [false, 'agent_run.service_unavailable', { service: name, model: 'same' }]);
  assert.ok(taken.error.message.includes(name)); assert.deepEqual(calls, [], 'no service was asked');
};

test('a service named in the call stays: taken up again after it was removed, the run stops and names it', async () => {
  const session = await thread(), config = await settings(service('one'), service('two')), first = await start(session, config, { nodes: [step('a', { providerId: 'two', model: 'same' })] });
  assert.deepEqual(calls, [['a', 'two', 'same']]);
  await cutOff(session, first.runId); await settings(service('one'));
  refusedFor(await again(session, first.runId), 'Gateway two (two)');
  const kept = await s.readAgentRunSnapshot(session.id, first.runId);
  assert.deepEqual([kept.nodes[0].providerId, kept.status], ['two', 'interrupted'], 'nothing was changed: with the service back it goes on');
  await settings(service('one'), service('two')); assert.equal((await again(session, first.runId)).ok, true); assert.deepEqual(calls, [['a', 'two', 'same']]);
});

test('a follow-up inherits the choice, and the follow-up of a follow-up does, too', async () => {
  const session = await thread(), config = await settings(service('one'), service('two'));
  let last = await start(session, config, { nodes: [step('a', { providerId: 'two', model: 'same' })] }), nodeId = 'a';
  for (const round of ['first', 'second']) {
    last = await start(session, config, { followup: { previousRunId: last.runId, previousNodeId: nodeId, task: 'go on' } }); nodeId = 'followup';
    assert.deepEqual([calls.at(-1), last.notes], [['followup', 'two', 'same'], []], round);
  }
  await cutOff(session, last.runId); await settings(service('one'));
  refusedFor(await again(session, last.runId), 'Gateway two (two)');
});

test('a step on the service that was only the usual one goes on with the one of the thread, and it is said', async () => {
  const session = await thread(), before = await settings(service('one'), service('two', ['same', 'own']));
  const first = await start(session, before, { nodes: [step('a')] }), next = await start(session, before, { followup: { previousRunId: first.runId, previousNodeId: 'a', task: 'go on' } });
  assert.deepEqual(calls.map(row => row[1]), ['one', 'one']);
  await cutOff(session, next.runId); session.engineRoute = { engine: 'openai', providerId: 'two', model: 'own' }; await s.saveSession(session);
  await settings(service('two', ['same', 'own']));
  const taken = await again(session, next.runId), run = await s.readAgentRunSnapshot(session.id, next.runId);
  assert.deepEqual([taken.ok, taken.serviceMoved, calls.map(row => row[1])], [true, { from: 'Gateway one (one)', to: 'Gateway two (two)' }, ['two']]);
  for (const said of [taken.notes[0], s.buildAgentRunEnvelope(run).routeNote]) assert.match(said, /Gateway one \(one\).*Gateway two \(two\)/);
  // The service of the first run is gone as well when the next step is ordered: the order is carried out, and the model hears it.
  const late = await s.resolveOrchestrateFollowup({ followup: { previousRunId: first.runId, previousNodeId: 'a', task: 'go on' } }, session, work, await s.readConfig());
  assert.deepEqual([late.nodes[0].providerId, late.picked], [undefined, false]); assert.match(late.notes[0], /Gateway one \(one\)/);
});

test('nothing is said when nothing moves', async () => {
  const session = await thread(), config = await settings(service('one'), service('two')), first = await start(session, config, { nodes: [step('a')] });
  await cutOff(session, first.runId);
  const taken = await again(session, first.runId);
  assert.deepEqual([taken.ok, taken.serviceMoved, taken.notes, calls], [true, undefined, undefined, [['a', 'one', 'same']]]);
});

test('after a start such a run waits for the person, and no try is used up', async () => {
  const session = await thread(), config = await settings(service('one'), service('two')), first = await start(session, config, { nodes: [step('a', { providerId: 'two' })] });
  await cutOff(session, first.runId, run => { run.permissionModeAtLaunch = 'auto'; }); await settings(service('one'));
  await s.autoResumeInterruptedRuns(); await quiet();
  const run = await s.readAgentRunSnapshot(session.id, first.runId);
  assert.deepEqual([run.status, run.resumeTier, Number(run.autoResumeCount) || 0, run.resumeTierReasons, calls], ['paused', 'manual_resume_required', 0, [{ nodeId: '', reason: 'service_gone' }], []]);
});

test('a retry with another model keeps the chosen service, and one that names a service chooses it', async () => {
  for (const [what, retry, from, goesTo] of [['another model', { model: 'other' }, { providerId: 'two' }, 'two'], ['another service', { provider: 'two', model: 'same' }, {}, 'two'], ['the same again', {}, {}, '']]) {
    const session = await thread(); session.permissionMode = 'auto'; await s.saveSession(session);
    const config = await settings(service('one'), service('two', ['same', 'other']));
    answer = () => ({ ok: false, error: 'broken' });
    const first = await start(session, config, { nodes: [step('a', { ...from, model: 'same' })] });
    answer = () => ({ ok: true, result: 'done' });
    const taken = await s.retryFailedAgentNode({ sessionId: session.id, runId: first.runId, nodeId: 'a', getPermissionMode: () => 'auto', origin: {}, ...retry });
    assert.equal(taken.ok, true, what + JSON.stringify(taken)); await quiet();
    const run = await s.readAgentRunSnapshot(session.id, first.runId);
    assert.deepEqual([run.nodes[0].savedService === true, goesTo ? run.nodes[0].providerId : ''], [Boolean(goesTo), goesTo], what);
  }
});

test('a step out of the pool keeps the chosen service of who proposed it', async () => {
  const config = await settings(service('one'), service('two'));
  const made = proposer => s.materializePoolItem({ providerId: 'one', nodes: [{ id: 'p', engine: 'openai', toolTier: 'read', model: 'same', ...proposer }] }, { id: 'pool-1', task: 'look', proposedBy: 'p' }, { config, roleLibrary: new Map(), cwd: work }).node;
  const chosen = made({ providerId: 'two', savedService: true }), guessed = made({ providerId: 'two' });
  assert.deepEqual([chosen.providerId, chosen.savedService, guessed.providerId, guessed.savedService], ['two', true, 'two', undefined]);
});

test('a step out of the pool on a service that was added meanwhile runs there; on one that is nowhere it fails and nobody else is asked', async () => {
  for (const [what, later, outcome] of [['added', [service('one'), service('new')], ['succeeded', ['one', 'new']]], ['nowhere', [service('one')], ['failed', ['one']]]]) {
    calls.length = 0;
    const session = await thread(), config = await settings(service('one'));
    answer = async o => {
      if (o.agentKey !== 'a') return { ok: true, result: 'done' };
      await settings(...later);
      const live = [...s.activeAgentRuns.values()].find(one => one.run.sessionId === session.id).run;
      live.nodes.push({ ...structuredClone(live.nodes[0]), id: 'late', status: 'queued', dependsOn: [], savedService: true, providerId: 'new', attempts: 0, failurePolicy: 'continue' });
      return { ok: true, result: 'done' };
    };
    const done = await start(session, config, { nodes: [step('a')] }), run = await s.readAgentRunSnapshot(session.id, done.runId), late = run.nodes.find(node => node.id === 'late');
    assert.deepEqual([late.status, calls.map(row => row[1])], outcome, what + ': ' + late.error);
    if (late.status === 'failed') assert.match(late.error, /「new」/);
  }
});

test('a name that was typed for a service without any list is sent', async () => {
  const config = await settings(service('one'), service('two', []));
  assert.equal(s.savedModelProblem(config, 'two', 'typed'), null);
  assert.equal(s.savedModelProblem(config, 'two', '').code, 'agent_run.service_unavailable', 'no list and no name: nothing to send');
});

test('steps that the model wrote itself beside the title of a template may say the service by its name', async () => {
  const session = await thread(); await settings(service('one'), service('two'));
  const body = { sessionId: session.id, workflowId: 'parallel-review', nodes: [step('a', { providerId: 'Gateway two' })], background: true };
  const fromModel = JSON.parse((await s.cliAgentLaunchService({ ...body, envelope: true })).body); await quiet();
  assert.equal(fromModel.ok, true, JSON.stringify(fromModel)); assert.deepEqual(calls.map(row => row[1]), ['two']);
});

test('the page says in both languages that a run taken up again goes on with another service', async () => {
  const { runMovedText } = await import('../../ruyi-workbench/app/public/js/run-state.js'), words = lang => JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', lang + '.json'), 'utf8'));
  for (const lang of ['zh-CN', 'en-US']) {
    const t = (key, params = {}) => words(lang)[key].replace(/\{\{(\w+)\}\}/g, (_, name) => params[name]);
    const said = runMovedText({ ok: true, serviceMoved: { from: 'Gateway one', to: 'Gateway two' } }, t);
    assert.ok(said.indexOf('Gateway one') > -1 && said.indexOf('Gateway two') > said.indexOf('Gateway one'), said);
    assert.equal(runMovedText({ ok: true }, t), '');
  }
  for (const file of ['agent-workflows', 'steward-board', 'steward-drawer']) assert.match(fs.readFileSync(path.join(__dirname, `../../ruyi-workbench/app/public/js/${file}.js`), 'utf8'), /runMovedText\((r|result), t\)/, file);
});

test('the question before a step goes to another service tells two of the same name apart by their host; the model hears the id', async () => {
  const session = await thread(), at = (id, baseUrl) => ({ ...service(id), label: 'Relay', baseUrl });
  const config = await settings(at('one', 'https://someone:hidden@one.example/v1'), at('two', 'https://someone:hidden@two.example/v1'));
  const asked = [];
  s.__eval('ask => { requestDelegationPermission = ask; }')(async (_session, _config, _tool, input) => { asked.push(input.providers); return { behavior: 'deny' }; });
  const plan = s.planNodeProviders([step('a', { providerId: 'two' })], { config, current: config.providers[0] });
  const refused = await s.confirmNodeProviders(plan, session, config, 'default');
  assert.deepEqual(asked, [['Relay (two.example)']]);
  assert.ok(refused.error.includes('Relay (two)') && !refused.error.includes('two.example'), refused.error);
});
