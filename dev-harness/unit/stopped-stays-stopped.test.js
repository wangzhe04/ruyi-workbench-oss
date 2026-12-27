'use strict';
// 165 point 49: the person pressed Stop, or took a turn back. A helper that comes to its end afterwards does not wake the thread. That was only
// remembered by the running program: started again within six hours, it began a new paid turn by itself.
require('../lib/self-isolate-home');
const { test, before } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-stopped-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'loadSession', 'saveSession', 'runAgentWake', 'agentWakeSuppressed', 'agentWakeAttempted', 'persistBackgroundJob', 'SessionExecutionHooks', 'rewindSession', 'EventStreamHooks'], { withEval: true });
const until = async look => { for (const end = Date.now() + 15000; Date.now() < end;) { const value = await look(); if (value) return value; await new Promise(done => setTimeout(done, 20)); } return null; };
let turns = [];
before(() => {
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, desktopMcp: { enabled: false }, includeWorkbenchMcp: false }));
  global.__wake = async input => { turns.push(input.sessionId); return { ok: true, result: { ok: true } }; }; app.__eval('runSessionTurn = input => __wake(input)');
});
async function thread(turnsDone = 2) {
  const messages = []; for (let n = 1; n <= turnsDone; n++) messages.push({ role: 'user', content: 'q' + n, turnSeq: n }, { role: 'assistant', content: 'a' + n, turnSeq: n });
  const session = await app.createSession({ title: 't', cwd: root }); Object.assign(session, { messages, turnSeq: turnsDone }); await app.saveSession(session); return session;
}
// The program is started again: only what is on the disk counts. Then the helper that was still at work has its end in the ledger.
async function startedAgain(session) {
  await app.persistBackgroundJob({ id: 'job_' + session.id, kind: 'agent', runId: 'run_' + session.id, name: 'helper', sessionId: session.id, status: 'succeeded', output: '{}', completedAt: new Date().toISOString(), wakeParent: true });
  app.agentWakeSuppressed.clear(); app.agentWakeAttempted.clear(); turns = [];
  return app.runAgentWake(session.id, 'boot');
}
const ends = (session, owner, result) => app.SessionExecutionHooks.turnOutcome({ session, owner: { turnSeqAtStart: 1, ...owner }, body: {}, source: 'http', result, stopped: true, stillOwned: true, todosStartSig: '' }).write();
const ABORTED = { ok: false, aborted: true };

test('49: a thread that was stopped stays stopped after a restart, until the person speaks again', async () => {
  const session = await thread(); await ends(session, { cancelRequested: true, stopReason: 'stopped' }, ABORTED);
  assert.ok(await until(async () => (await app.loadSession(session.id)).stewardLastTurn?.aborted), 'the stop is on the disk');
  assert.equal((await startedAgain(session)).skipped, 'user_stopped'); assert.deepEqual(turns, []);
  const later = await app.loadSession(session.id); later.turnSeq += 1; await app.saveSession(later);
  assert.equal((await app.runAgentWake(session.id, 'boot')).ok, true, 'he has said something since: the end of the helper is told'); assert.deepEqual(turns, [session.id]);
});

test('49: the same for a turn that was taken back', async () => {
  const session = await thread(); assert.equal((await app.rewindSession(session.id, 2, false)).ok, true);
  assert.equal((await startedAgain(session)).skipped, 'user_stopped'); assert.deepEqual(turns, []);
});

test('49: a turn that broke off because the program was closed is no stop of the person', async () => {
  const session = await thread(); await ends(session, { cancelRequested: true, stopReason: 'shutdown' }, ABORTED);
  assert.ok(await until(async () => (await app.loadSession(session.id)).stewardLastTurn?.aborted));
  assert.equal((await startedAgain(session)).ok, true); assert.deepEqual(turns, [session.id]);
});
