'use strict';
// Small acts of the steward that did something else than they said (165: 86, 93, 95, 147, 149). Real server.js, invented home, no model.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-small-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const folder = name => { const dir = path.join(root, name); fs.mkdirSync(dir, { recursive: true }); return dir; }, one = folder('one'), two = folder('two');
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: one, recentWorkspaces: [one, two], stewardEnabledV1: true, permissionMode: 'auto', desktopMcp: { enabled: false } }));
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'loadSession', 'readConfig', 'turnSettlers', 'stewardImplThreadWorkspace'], { withEval: true });
const pressed = { trigger: 'user', userPressed: true };

test('95: a thread that waits for its folder is not said to be moved while it goes on in the old one', async () => {
  const session = await app.createSession({ title: 'waits', cwd: one }), config = await app.readConfig(), move = () => app.stewardImplThreadWorkspace({ sessionId: session.id, cwd: two }, pressed, config);
  app.turnSettlers.set(session.id, { promise: new Promise(() => {}), phase: 'queued' });
  try { const said = await move(); assert.equal(said.ok, false); assert.equal(said.error, 'steward.busy'); } finally { app.turnSettlers.delete(session.id); }
  assert.equal((await app.loadSession(session.id)).cwd, one); const done = await move(); assert.equal(done.ok, true, JSON.stringify(done)); assert.equal((await app.loadSession(session.id)).cwd, two);
});
