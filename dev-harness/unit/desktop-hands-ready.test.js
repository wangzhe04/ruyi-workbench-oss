'use strict';
// 13by ready(): with "ask me first" on, a Claude Code thread gets the writing desktop tools only when the component is known to ask. While the Python of the
// component is still looked for (01: awaitDesktopMcpKnown) it is in no list: the question has to wait for that, or the turn goes without its desktop tools.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.WCW_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-hands-ready-'));
const { DesktopHandsHooks: hands, __eval: run } = require('../lib/server-internals').loadServerInternals(['DesktopHandsHooks'], { withEval: true });

test('the component is asked after the search for it has ended, not before', async () => {
  const world = { found: false, searches: 0, asked: 0 };
  run('logEvent = () => {}');
  run(`world => {
    lastGoodConfig = { desktopSharing: true, desktopStopKey: 'pause' };
    awaitDesktopMcpKnown = async () => { world.searches++; await new Promise(resolve => setTimeout(resolve, 30)); world.found = true; };
    resolveExternalMcpServers = () => world.found ? [{ id: DESKTOP_MCP_SERVER_ID }] : [];
    const client = { callTool: async () => { world.asked++; return { version: '4', stop_key: { sharing: true } }; } };
    getMcpClient = async entry => { reconcileMcpEntryFingerprint(entry); mcpClients.set(entry.id, client); return client; };
  }`)(world);
  assert.ok(hands.denied().length > 0, 'nobody knows yet: the writing tools are held back');
  await Promise.all([hands.ready({ desktopSharing: true }), hands.ready({ desktopSharing: true })]);
  assert.deepEqual([world.asked, hands.denied()], [1, []], 'asked once, by both together, and it answered');
});

const id = 'ai-computer-control', modern = { version: '4', stop_key: { sharing: false } };
function desktop() {
  const world = { entry: { id, command: 'pythonA' }, answer: modern, calls: [], asked: Promise.withResolvers() };
  world.client = () => ({ kill() {}, callTool: async name => { world.calls.push(name); world.asked.resolve(); return name === 'diagnostics' ? world.answer : { ok: true }; } });
  run(`world => {
    lastGoodConfig = { desktopSharing: true, desktopStopKey: 'pause' };
    logEvent = () => {}; awaitDesktopMcpKnown = async () => {};
    resolveExternalMcpServers = () => [world.entry];
    getMcpClient = async entry => {
      reconcileMcpEntryFingerprint(entry);
      const client = mcpClients.get(entry.id);
      if (!client || client.dead) mcpClients.set(entry.id, world.client());
      return mcpClients.get(entry.id);
    };
    mcpClients.clear(); mcpClientFingerprints.clear();
  }`)(world);
  world.current = () => run('mcpClients.get(DESKTOP_MCP_SERVER_ID)');
  world.step = client => run('client => RuyiHyperLink.call(client, { serverId: DESKTOP_MCP_SERVER_ID, toolName: "press_key" }, {}, { config: lastGoodConfig })')(client);
  return world;
}

test('a different Python, a restarted client and a stale bridge each need their own answer', async () => {
  const w = desktop();
  await hands.ready(); const first = w.current();
  assert.deepEqual(hands.denied(), []);
  w.entry = { id, command: 'pythonB' }; w.answer = { version: '3' };
  await hands.ready();
  assert.ok(hands.denied().includes('press_key'));
  assert.equal((await w.step(w.current())).held_back, 'old_component');
  w.current().dead = true; w.answer = modern;
  await hands.ready(); assert.deepEqual(hands.denied(), []);
  assert.equal((await w.step(first)).ok, false, 'the call was bound to a different client');
  w.current().dead = true; w.answer = { version: '3' };
  assert.ok(hands.denied().includes('press_key'));
  await hands.ready(); assert.ok(hands.denied().includes('press_key'));
  assert.ok(!w.calls.includes('press_key'));
});

test('a late diagnostics reply cannot speak for a replacement', async () => {
  const w = desktop(), pending = Promise.withResolvers();
  w.answer = pending.promise;
  const old = hands.ready();
  await Promise.race([old, w.asked.promise]);
  assert.equal(w.calls.length, 1);
  w.current().dead = true; w.answer = { version: '3' };
  const next = hands.ready();
  pending.resolve(modern); await Promise.all([old, next]);
  assert.ok(hands.denied().includes('press_key'));
  assert.equal(w.calls.length, 2);
});

test('a fresh capability probe that fails withdraws the previous confirmation', async () => {
  const w = desktop(); await hands.ready();
  const undo = run(`(() => {
    const saved = collectBridgedTools, name = sanitizeServerId(DESKTOP_MCP_SERVER_ID) + '__diagnostics';
    collectBridgedTools = async () => ({ tools: [{ function: { name } }], route: { [name]: {} } });
    return () => { collectBridgedTools = saved; };
  })()`);
  try {
    w.current().callTool = async () => { throw new Error('offline'); };
    await run('probeDesktopMcp(lastGoodConfig)');
    assert.ok(hands.denied().includes('press_key'));
  } finally { undo(); }
});
