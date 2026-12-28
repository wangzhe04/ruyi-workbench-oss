'use strict';
// 165 point 45: a pin or another folder, chosen while a turn runs, was written after three minutes at the latest, and then written over by the end of
// the turn. "Clean up history" could then delete the thread. Here the three minutes are 300 milliseconds.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-pin-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'loadSession', 'saveSession', 'updateSessionMeta', 'turnSettlers', 'sessionWriteChains', 'runKeyedChain'], { transform: text => {
  assert.equal(text.split('const SESSION_META_DEFER_TIMEOUT_MS = 180000;').length, 2); return text.replace('const SESSION_META_DEFER_TIMEOUT_MS = 180000;', 'const SESSION_META_DEFER_TIMEOUT_MS = 300;');
} });
const sleep = ms => new Promise(done => setTimeout(done, ms));

test('45: what the person changes on a thread stays when the turn runs on for longer than the wait', async () => {
  const session = await app.createSession({ title: 't', cwd: root }), other = path.join(root, 'other'); fs.mkdirSync(other);
  const turn = await app.loadSession(session.id); let end; app.turnSettlers.set(session.id, { promise: new Promise(done => { end = done; }) });
  await app.updateSessionMeta(session.id, { pinned: true, cwd: other, title: 'first' }); await sleep(700);
  assert.equal((await app.loadSession(session.id)).pinned, true, 'written when the wait was over');
  await app.updateSessionMeta(session.id, { title: 'second' }); await sleep(50);
  turn.messages.push({ role: 'user', content: 'q', turnSeq: 1 }, { role: 'assistant', content: 'a', turnSeq: 1 }); await app.saveSession(turn);   // the end of the turn writes what it read at its beginning
  app.turnSettlers.delete(session.id); end();
  let now; for (let i = 0; i < 100; i++) { await sleep(30); now = await app.loadSession(session.id); if (now.pinned && now.title === 'second') break; }
  await sleep(300); now = await app.loadSession(session.id);
  assert.deepEqual([now.pinned, path.basename(now.cwd), now.title, now.messages.length], [true, 'other', 'second', 2]);
});

test('the thinking effort chosen last stays, also when the long turn ends while that choice is still being written', async () => {
  const session = await app.createSession({ title: 't', cwd: root }), read = async () => (await app.loadSession(session.id)).threadEffort;
  let end; app.turnSettlers.set(session.id, { promise: new Promise(done => { end = done; }) });
  await app.updateSessionMeta(session.id, { threadEffort: 'high' }); await sleep(500);   // the wait is over, the turn is not
  let write; const held = app.runKeyedChain(app.sessionWriteChains, session.id, () => new Promise(done => { write = done; }));
  const second = app.updateSessionMeta(session.id, { threadEffort: 'low' }); await sleep(50);
  app.turnSettlers.delete(session.id); end(); await sleep(50);
  write(); await Promise.all([held, second]); await sleep(500);
  assert.equal(await read(), 'low');
});
