'use strict';
require('../lib/self-isolate-home.js');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadServerInternals } = require('../lib/server-internals');
const { planFailedNodeRetry, agentNodeFailure, classifyRunResumeTier, blockedRetryBranch, buildAgentRunEnvelope } = loadServerInternals([
  'planFailedNodeRetry', 'agentNodeFailure', 'classifyRunResumeTier', 'blockedRetryBranch', 'buildAgentRunEnvelope',
]);
function fixture() {
  const endpoint = id => ({ id, type: 'openai-compat', baseUrl: 'http://127.0.0.1/' + id, model: id + '-model', apiKey: 'secret-' + id });
  const config = { providers: [endpoint('old'), endpoint('new')], activeProvider: 'new',
    permissionMode: 'bypass', subagentMaxPerTurn: 4, agentWorkflowMaxNodes: 10 };
  const session = { id: 'sess_test', cwd: process.cwd() };
  const node = { id: 'root', status: 'failed', attempts: 1, toolTier: 'read', engine: 'openai', attemptModel: 'old-model', errorClass: 'network' };
  const next = { id: 'next', status: 'blocked', dependsOn: ['root'], engine: 'openai', toolTier: 'read' };
  const run = { id: 'run_test', providerId: 'old', permissionModeAtLaunch: 'bypass', sessionId: session.id, status: 'partial', nodes: [node, next] };
  const args = { sessionId: session.id, runId: run.id, nodeId: node.id, expectedAttempt: 1 };
  const plan = overrides => planFailedNodeRetry(run, { ...args, ...overrides }, config, session);
  return { config, session, run, next, node, plan };
}
test('permission scope pins every receiving route and ignores changes to unrelated active service', () => {
  const { config, session, plan } = fixture();
  // 每步都问:换到另一个服务商要先征得同意。能直接新开的档位见下面那一条。
  session.permissionMode = 'default'; assert.equal(plan({ provider: 'new' }).confirmed, true); delete session.permissionMode;
  const first = plan({ provider: 'new' });
  assert.equal(first.confirmed, false);
  assert.deepEqual(first.scope.routes.map(row => [row.provider, row.model]), [['new', 'new-model'], ['old', 'old-model']]);
  assert.doesNotMatch(JSON.stringify(first), /secret-|127\.0\.0\.1/);
  config.activeProvider = 'old';
  assert.equal(plan({ provider: 'new' }).fingerprint, first.fingerprint);
  config.providers[0].baseUrl += '-changed';
  assert.notEqual(plan({ provider: 'new' }).fingerprint, first.fingerprint);
  config.activeProvider = 'new';
  config.providers.shift();
  assert.equal(plan({ provider: 'new' }).reason, 'provider_unavailable');
});
test('request and thread permission ceilings both hold, and a crash cannot replay an approved route unattended', () => {
  const { session, run, plan } = fixture();
  assert.equal(plan().confirmed, false);
  const limited = plan({ getPermissionMode: () => 'default' });
  assert.equal(limited.scope.permissionMode, 'default');
  assert.equal(limited.confirmed, true);
  session.permissionMode = 'default';
  assert.equal(plan({ getPermissionMode: () => 'bypass' }).scope.permissionMode, 'default');
  assert.equal(plan({ getPermissionMode: () => 'plan' }).reason, 'agent_delegation_disabled');
  run.retryScope = { nodeId: 'root', confirmed: true, reset: ['root', 'next'] };
  assert.equal(classifyRunResumeTier(run, 'bypass').tier, 'manual_resume_required');
});
// 2026-12-22 用户:「管家和主线程自己似乎也有些权限问题,比如不能自主重开节点」。修前智能自动下新开一组能写能跑的节点不问,重跑其中一个却要用户点。
test('running a node again asks no more than starting it does', () => {
  const { session, node, next, plan } = fixture();
  const asks = (mode, overrides) => { session.permissionMode = mode; return plan(overrides).confirmed; };
  node.toolTier = 'exec'; next.engine = 'claude'; node.retryHistory = [{}];
  for (const change of [{}, { provider: 'new' }, { model: 'other' }, { taskAmend: 'also check b' }]) assert.deepEqual([asks('auto', change), asks('bypass', change), asks('default', change)], [false, false, true], JSON.stringify(change));
  next.engine = 'openai'; assert.equal(asks('acceptEdits'), true, 'a node that runs commands could not be started without asking either');
  node.toolTier = 'edit'; assert.equal(asks('acceptEdits'), false);
  node.errorClass = 'permission_denied'; assert.equal(plan().failure.kind, 'permission'); assert.equal(asks('auto'), true, 'somebody said no: ask before another try');
});
test('retry follows blocked edges only, with no side trips across successful all_settled nodes', () => {
  const { run } = fixture();
  run.nodes.unshift({ id: 'leaf', status: 'blocked', dependsOn: ['next'] });
  run.nodes.push({ id: 'observer', status: 'succeeded', dependencyPolicy: 'all_settled', dependsOn: ['root'] },
    { id: 'unrelated', status: 'blocked', dependsOn: ['observer', 'another_failure'] });
  assert.deepEqual(blockedRetryBranch(run.nodes, 'root'), ['root', 'next', 'leaf']);
});
test('a failed snapshot with unfinished work cannot start nodes outside the approved retry branch', () => {
  const { run, plan } = fixture();
  const sibling = { id: 'outside', engine: 'claude', toolTier: 'exec' };
  run.nodes.push(sibling);
  for (const overall of ['failed', 'partial']) {
    run.status = overall;
    for (const status of ['interrupted', 'queued', 'running', 'waiting', 'unknown']) {
      sibling.status = status;
      assert.equal(plan().reason, 'not_retryable', overall + '/' + status);
    }
    sibling.status = 'cancelled';
    assert.deepEqual(plan().scope.reset, ['root', 'next']);
  }
});
// 走查 crew-10:用户按了停止的运行,信封里照旧写着 remaining:2,模型照着去重试,连着两次被拒。
test('a stopped run reports no retries left and names the way to go on', () => {
  const { run, node, plan } = fixture();
  assert.equal(buildAgentRunEnvelope(run).nodes[0].failure.remaining, 2);
  assert.doesNotMatch(buildAgentRunEnvelope(run).more, /followup/);
  run.status = 'stopped'; node.error = 'boom';
  const envelope = buildAgentRunEnvelope(run);
  assert.equal(envelope.nodes[0].failure.remaining, 0); assert.match(envelope.more, /followup\{previousRunId, previousNodeId, task\}/);
  const refused = plan();
  assert.equal(refused.reason, 'not_retryable'); assert.match(refused.error, /被停止[^]*followup/);
});
test('failure categories and decision budget survive separate same-model attempts', () => {
  const { node } = fixture();
  node.attempts = 5;
  for (const [errorClass, error, kind, wanted] of [
    ['permission_denied', '', 'permission'], ['subagent_failed', 'HTTP 429', 'rate_limit', /限流/], ['network', '', 'transient', /连不上/],
    ['context_overflow', '', 'context'], ['workspace_file_conflict', '', 'tool'], ['schema_failed', '', 'task'],
    ['subagent_failed', 'HTTP 404: model_not_found', 'capability', /不认这个模型/], ['subagent_failed', 'HTTP 401: bad key', 'permission', /密钥/],
  ]) {
    // hint: only for faults on the provider's side, where the main model has to choose another one or tell the user.
    const { hint, ...rest } = agentNodeFailure({ ...node, errorClass, error });
    assert.deepEqual(rest, { kind, errorClass, attempt: 5, remaining: 2 });
    if (wanted) assert.match(hint, wanted); else assert.equal(hint, undefined);
  }
  assert.equal(agentNodeFailure({ ...node, retryHistory: [{}, {}] }).remaining, 0);
  assert.equal(agentNodeFailure({ ...node, gate: { mode: 'vote' } }).remaining, 0);
  assert.equal(agentNodeFailure({ ...node, wait: { mode: 'timer' } }).remaining, 0);
});
