'use strict';
// 165 point 69: the lid was closed for more than ten minutes while a turn was at work. After it was opened, everything that ran had been "silent for
// 600 seconds" and was ended. Here the clock jumps by an hour in the middle of an answer, as it does for a program that slept.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-sleep-')), HOUR = 3600000, clock = Date.now.bind(Date); let slept = 0; Date.now = () => clock() + slept; after(() => { Date.now = clock; });
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'loadSession', 'runSessionTurn', 'runAgentWorkflow', 'readAgentRunSnapshot', 'readConfig', 'AwakeTime']);
const settle = ms => new Promise(done => setTimeout(done, ms));

test('69: a turn, a helper and a wait of a crew outlast the sleep of the computer', { timeout: 120000 }, async () => {
  const fake = await startFakeProvider({ async handler() { await settle(6500); return textFrames('good morning'); } });
  try {
    fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, permissionMode: 'default', includeWorkbenchMcp: false, desktopMcp: { enabled: false }, activeProvider: 'fake',
      providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model' }] }));
    const session = await app.createSession({ title: 'night', cwd: root, engineRoute: { engine: 'openai', providerId: 'fake', model: 'fake-model' } }), config = await app.readConfig(), said = [];
    const turn = app.runSessionTurn({ sessionId: session.id, message: 'hello', source: 'http', onEvent: event => { if (event.type === 'stderr') said.push(event.text); } });
    const file = path.join(root, 'ready.txt');
    const parent = await app.createSession({ title: 'crew', cwd: root });
    const crew = app.runAgentWorkflow({ parentSession: parent, provider: config.providers[0], config, maxNodes: 10, parentEngine: 'openai', parentModel: 'fake-model', onEvent() {},
      nodes: [{ id: 'helper', task: 'say hello', toolTier: 'read' }, { id: 'later', type: 'wait', wait: { mode: 'file', path: file, exists: true, timeoutMs: 60000, pollMs: 500 } }] });
    await settle(2500); slept = HOUR; await settle(3500); fs.writeFileSync(file, 'x');
    const done = await turn, result = await crew, run = await app.readAgentRunSnapshot(parent.id, result.runId);
    assert.deepEqual(said.filter(line => /watchdog/.test(line)), []); assert.equal(done.result?.ok, true, JSON.stringify(done.result).slice(0, 300));
    assert.match((await app.loadSession(session.id)).messages.at(-1).content, /good morning/);
    assert.deepEqual(run.nodes.map(node => [node.id, node.status, node.error || '']), [['helper', 'succeeded', ''], ['later', 'succeeded', '']]);
  } finally { await fake.close?.(); }
});

test('the time from the start of the program to the first question is no sleep', () => {
  const fresh = loadServerInternals(['AwakeTime']).AwakeTime, read = Date.now, now = read() + 2 * HOUR;
  Date.now = () => now;
  try { assert.equal(fresh.since(now - 300000), 300000); } finally { Date.now = read; }
});

test('clock correction leaves new waits on awake time', () => {
  const read = Date.now, start = read(); let now = start;
  Date.now = () => now;
  try {
    app.AwakeTime.since(start); now += 24 * HOUR; assert.equal(app.AwakeTime.since(start), 0);
    now = start;
    for (let i = 0; i < 132; i++) { now += 5000; app.AwakeTime.since(start); }
    assert.equal(app.AwakeTime.since(start), 660000);
  } finally { Date.now = read; }
});
