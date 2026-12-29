'use strict';
// The list of threads (165: 68, 102, 155): a file that another program holds for a moment, and threads that come into the window later.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-index-held-')), CONFIG = path.join(root, 'config.json');
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const settings = more => fs.writeFileSync(CONFIG, JSON.stringify({ configSchema: 9, defaultWorkspace: root, threadIndexRecent: 10, desktopMcp: { enabled: false }, ...more })); settings();
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'loadSession', 'saveSession', 'deleteSession', 'sessionPath', 'interventionFilePath', 'getPretenderProjectionIndex', 'pretenderIndexTestHooks', 'pretenderIndexRuntime', 'registerIntervention', 'readInterventions', 'decideIntervention', 'interventionWriteChains', 'pretenderIndexPath']);
const held = new Set(), read = fsp.readFile; fsp.readFile = async function (file, ...rest) { if (held.has(String(file))) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); return read.call(this, file, ...rest); };
const row = async id => (await app.getPretenderProjectionIndex()).sessions.find(one => one.sessionId === id), look = async () => { await app.pretenderIndexTestHooks.verifyNow(); };
const anew = async () => { await app.pretenderIndexTestHooks.flushPersist(); Object.assign(app.pretenderIndexRuntime, { value: null, diskStamp: '' }); app.pretenderIndexRuntime.dirtySessions.clear(); fs.rmSync(app.pretenderIndexPath(), { force: true }); };

test('155: a thread whose file is held while the list is built comes into it later', async () => {
  const session = await app.createSession({ title: 'held', cwd: root }); await anew();
  held.add(app.sessionPath(session.id));
  try { assert.ok(!(await row(session.id))?.card, 'it cannot be read now'); } finally { held.clear(); }
  await look(); assert.ok((await row(session.id))?.card, 'the next look finds it');
});

test('68: a request for permission is not gone when its file is held for a moment: neither the answer nor the card', async () => {
  const session = await app.createSession({ title: 'asks', cwd: root }), file = app.interventionFilePath(session.id);
  app.registerIntervention(session.id, 'permission', 'perm_0001', { toolName: 'file_write', summary: 'x' }); await app.interventionWriteChains.get(session.id);
  assert.equal((await row(session.id)).interventions.filter(one => one.status === 'pending').length, 1);
  const decide = () => app.decideIntervention({ missionId: session.id, interventionId: 'perm_0001', payload: { action: 'allow' }, source: 'legacy_permission', contractRequest: false });
  held.add(file); const said = await decide(); assert.equal(said.status, 503, 'not "no longer waiting": ' + JSON.stringify(said));
  fs.utimesSync(app.sessionPath(session.id), new Date(), new Date()); app.pretenderIndexRuntime.dirtySessions.add(session.id);
  assert.equal((await row(session.id)).interventions.filter(one => one.status === 'pending').length, 1, 'the card stays');
  setTimeout(() => held.clear(), 400); assert.notEqual((await decide()).body.reason, 'not_found', 'and a file that is held for less than half a second is waited for');
});

test('102: old threads move up when newer ones are deleted, a pinned one is always there, and the number in the settings counts', async () => {
  const old = Date.now() - 30 * 86400000, ids = [];
  for (let i = 0; i < 14; i++) {
    const session = await app.createSession({ title: 'old ' + i, cwd: root }); ids.push(session.id);
    const day = new Date(old + i * 60000), live = await app.loadSession(session.id); live.pinned = i === 0; await app.saveSession(live);
    const head = JSON.parse(fs.readFileSync(app.sessionPath(session.id), 'utf8')); head.updatedAt = head.createdAt = day.toISOString(); fs.writeFileSync(app.sessionPath(session.id), JSON.stringify(head)); fs.utimesSync(app.sessionPath(session.id), day, day);
  }
  for (const one of (await app.getPretenderProjectionIndex()).sessions) if (!ids.includes(one.sessionId)) await app.deleteSession(one.sessionId);
  await anew(); const shown = async () => (await app.getPretenderProjectionIndex()).sessions.filter(one => one.card).map(one => ids.indexOf(one.sessionId)).sort((a, b) => a - b);
  assert.deepEqual(await shown(), [0, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], 'the ten newest, and the pinned one');
  for (const i of [13, 12, 11]) await app.deleteSession(ids[i]);
  assert.deepEqual(await shown(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'the next ones take their places');
  settings({ threadIndexRecent: 12 }); for (const i of [1, 2]) app.pretenderIndexRuntime.value.sessions.find(one => one.sessionId === ids[i]).card = null;
  assert.ok((await shown()).includes(1), 'another number: the list is made anew');
});
