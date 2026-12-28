'use strict';
// 165 point 123: "go on by itself after a restart" is on. Helpers in the background that may write or run commands do not go on by themselves, and the
// thread that had said "they work in the background" never heard of it.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-cut-off-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'saveAgentRun', 'readAgentRunSnapshot', 'markInterruptedAgentRuns', 'EventStreamHooks']);

test('123: the thread is told of those that wait for a person, not of those that go on', async () => {
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, autonomyAutoResume: true, desktopMcp: { enabled: false } }));
  const { id } = await app.createSession({ title: 't', cwd: root }), told = [], real = app.EventStreamHooks.notifyAgentRunEnvelope;
  const run = (name, toolTier, more) => ({ schema: 1, id: 'run_' + name, sessionId: id, status: 'running', background: true, engine: 'openai', createdAt: new Date().toISOString(), events: [], ...more,
    nodes: [{ id: 'one', task: 'do it', toolTier, status: 'running', attempts: 1, dependsOn: [] }] });
  for (const row of [run('a1', 'read'), run('b2', 'exec'), run('c3', 'read', { autoResumeCount: 9 })]) await app.saveAgentRun(row);
  app.EventStreamHooks.notifyAgentRunEnvelope = async (sid, row) => { told.push(row.id); };
  try { await app.markInterruptedAgentRuns(); } finally { app.EventStreamHooks.notifyAgentRunEnvelope = real; }
  assert.equal((await app.readAgentRunSnapshot(id, 'run_a1')).resumeTier, 'auto_resumable', 'this one goes on by itself'); assert.deepEqual(told.sort(), ['run_b2', 'run_c3']);
});
