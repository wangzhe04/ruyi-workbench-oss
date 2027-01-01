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
    lastGoodConfig = { desktopSharing: true };
    awaitDesktopMcpKnown = async () => { world.searches++; await new Promise(resolve => setTimeout(resolve, 30)); world.found = true; };
    resolveExternalMcpServers = () => world.found ? [{ id: DESKTOP_MCP_SERVER_ID }] : [];
    getMcpClient = async () => ({ callTool: async () => { world.asked++; return { version: '4', stop_key: { sharing: true } }; } });
  }`)(world);
  assert.ok(hands.denied().length > 0, 'nobody knows yet: the writing tools are held back');
  await Promise.all([hands.ready({ desktopSharing: true }), hands.ready({ desktopSharing: true })]);
  assert.deepEqual([world.asked, hands.knowsSharing], [1, true], 'asked once, by both together, and it answered');
});
