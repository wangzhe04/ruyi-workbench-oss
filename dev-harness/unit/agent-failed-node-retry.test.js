'use strict';
require('../lib/self-isolate-home.js');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadServerInternals } = require('../lib/server-internals');
const { planFailedNodeRetry, agentNodeFailure, classifyRunResumeTier, blockedRetryBranch } = loadServerInternals([
  'planFailedNodeRetry', 'agentNodeFailure', 'classifyRunResumeTier', 'blockedRetryBranch',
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
  const { config, plan } = fixture();
  const first = plan({ provider: 'new' });
  assert.equal(first.confirmed, true);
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
test('failure categories and decision budget survive separate same-model attempts', () => {
  const { node } = fixture();
  node.attempts = 5;
  for (const [errorClass, error, kind] of [
    ['permission_denied', '', 'permission'], ['subagent_failed', 'HTTP 429', 'rate_limit'], ['network', '', 'transient'],
    ['context_overflow', '', 'context'], ['workspace_file_conflict', '', 'tool'], ['schema_failed', '', 'task'],
    ['subagent_failed', 'HTTP 404: model_not_found', 'capability'],
  ]) {
    assert.deepEqual(agentNodeFailure({ ...node, errorClass, error }), { kind, errorClass, attempt: 5, remaining: 2 });
  }
  assert.equal(agentNodeFailure({ ...node, retryHistory: [{}, {}] }).remaining, 0);
  assert.equal(agentNodeFailure({ ...node, gate: { mode: 'vote' } }).remaining, 0);
  assert.equal(agentNodeFailure({ ...node, wait: { mode: 'timer' } }).remaining, 0);
});
