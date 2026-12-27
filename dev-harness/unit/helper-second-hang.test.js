'use strict';
// 165 point 122: a helper hangs, is ended and tried again. The mark of the first hang stayed: a second one was not noticed, and a run that succeeded was called "aborted".
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-second-hang-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1', WCW_AGENT_NODE_IDLE_MS: '1500' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'runAgentWorkflow', 'readAgentRunSnapshot', 'agentRunHealth', 'readConfig']);

test('122: the second hang of a helper is ended like the first, and nothing of it stays when the third try succeeds', { timeout: 90000 }, async () => {
  let asked = 0; const fake = await startFakeProvider({ async handler() { asked++; if (asked < 3) await new Promise(done => setTimeout(done, 25000).unref()); return textFrames('done at last'); } });
  try {
    const provider = { id: 'fake', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm' }, session = await app.createSession({ title: 't', cwd: root });
    const config = { ...await app.readConfig(), defaultWorkspace: root, providers: [provider], activeProvider: 'fake', desktopMcp: { enabled: false }, externalMcpServers: [], includeWorkbenchMcp: false }, began = Date.now();
    const { runId } = await app.runAgentWorkflow({ parentSession: session, provider, config, maxNodes: 5, parentEngine: 'openai', parentModel: 'm', onEvent() {}, nodes: [{ id: 'one', task: 'say something', toolTier: 'read', failurePolicy: 'retry', maxRetries: 2 }] });
    const run = await app.readAgentRunSnapshot(session.id, runId), [node] = run.nodes;
    assert.equal(asked, 3); assert.equal(node.status, 'succeeded', node.error); assert.ok(Date.now() - began < 24000, 'the second hang was noticed'); assert.equal(node.idleAborted, undefined); assert.equal(app.agentRunHealth(run)?.idleAborted ?? false, false);
  } finally { await fake.close(); }
});
