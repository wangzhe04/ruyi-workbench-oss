'use strict';
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');

test('a running Claude turn and helper pick up Read and Write revocation', async t => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-live-folder-')));
  const dir = name => { const at = path.join(root, name); fs.mkdirSync(at); return at; };
  Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(dir('home'), dir('data')));
  const S = loadServerInternals(['SecondFolder', 'LiveRightsHooks', 'configAtCall', 'claudeHelperRights', 'flushWorkbenchLogs']);
  t.after(async () => { await S.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true }); });
  const session = { id: 'live-folder', cwd: dir('main') }, other = dir('other');
  const config = { defaultWorkspace: session.cwd, permissionMode: 'default', allowCommandTools: false, workspaces: [{ path: other }] };
  await S.SecondFolder.add(session.id, other);
  const second = S.SecondFolder.forClaude(session, config);
  assert.deepEqual(second.dirs, [other]);
  const helper = S.claudeHelperRights({ config, parentSession: session, given: 'default', tier: 'read', second });
  for (const off of ['read', 'write']) {
    const changed = { ...config, allowCommandTools: true, workspaces: [{ path: other, [off]: false }] };
    S.LiveRightsHooks.readConfig = async () => changed;
    const now = await S.configAtCall(config, session);
    assert.equal(now.allowCommandTools, false);
    const expected = S.SecondFolder.forClaude(session, changed, second.dirs).deny;
    assert.equal(expected.length, off === 'read' ? 2 : 1);
    assert.deepEqual(S.SecondFolder.forClaude(session, now, second.dirs).deny, expected);
    const wanted = await helper.wanted();
    for (const rule of expected) assert.ok(wanted.off.includes(rule), rule);
  }
  // The person takes the folder out of the workspace list while the turn runs. What was switched off when the turn began stays off
  // for this turn: a row that is gone gives nothing back. Only a row of the same folder that is there and on opens it again.
  S.LiveRightsHooks.readConfig = async () => ({ ...config, allowCommandTools: true, workspaces: [] });
  const began = { ...config, workspaces: [{ path: other, write: false }] }, started = S.SecondFolder.forClaude(session, began);
  assert.deepEqual(started.dirs, [other]);
  assert.equal(started.deny.length, 1);
  assert.deepEqual(S.SecondFolder.forClaude(session, await S.configAtCall(began, session), started.dirs).deny, started.deny);
  const removedHelper = S.claudeHelperRights({ config: began, parentSession: session, given: 'default', tier: 'read', second: started });
  for (const rule of started.deny) assert.ok((await removedHelper.wanted()).off.includes(rule), rule);
  // Reading off: the folder is not handed to the CLI at all, and taking the row away does not hand it over either.
  const unread = { ...config, workspaces: [{ path: other, read: false }] };
  assert.deepEqual(S.SecondFolder.forClaude(session, await S.configAtCall(unread, session), []).dirs, []);
  // The person switches the same folder on again: the row that is there decides.
  S.LiveRightsHooks.readConfig = async () => ({ ...config, workspaces: [{ path: other, write: true }] });
  assert.deepEqual(S.SecondFolder.forClaude(session, await S.configAtCall(began, session), second.dirs).deny, []);
});
