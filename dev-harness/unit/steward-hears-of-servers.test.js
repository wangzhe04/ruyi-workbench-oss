'use strict';
// 165 point 91: a thread that leaves a preview server running was not reported for as long as the server ran, up to a day, not even when its turn had failed.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-servers-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, stewardEnabledV1: true, stewardPollMs: 120000, desktopMcp: { enabled: false }, includeWorkbenchMcp: false }));
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'loadSession', 'saveSession', 'readConfig', 'StewardHooks', 'EventStreamHooks', 'startStewardInbox', 'stopStewardInbox', 'activeAgentRuns', 'stewardSelfServeInbox', 'stewardSelfServePlan', 'stewardSelfServeGate']);

test('91: a failed turn is told at once, a finished one after a few minutes when only commands are still running; helpers are waited for', async () => {
  const config = await app.readConfig(), real = app.EventStreamHooks.backgroundShells, busy = new Set(), ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
  app.EventStreamHooks.backgroundShells = { ...real, rows: sid => (busy.has(sid) ? [{ id: 'shell:x', kind: 'shell', shellId: 'x' }] : []) };
  const thread = async () => { const s = await app.createSession({ title: 't', cwd: root }); Object.assign(s, { kind: 'mission', launchedBy: 'steward', turnSeq: 1, stewardLastTurn: { seq: 1, ok: true, at: ago(60) }, messages: [{ role: 'assistant', content: 'a', turnSeq: 1 }] }); await app.saveSession(s); return s.id; };
  const ends = async (id, last) => { const s = await app.loadSession(id); s.turnSeq = 2; s.stewardLastTurn = { seq: 2, at: ago(0), ...last }; s.messages.push({ role: 'assistant', content: 'b', turnSeq: 2 }); await app.saveSession(s); busy.add(id); };
  const look = async () => { await app.startStewardInbox(config); await new Promise(done => setTimeout(done, 500)); }, told = async id => (await app.StewardHooks.inboxRead({ since: 0, limit: 200 })).items.filter(row => row.sessionId === id);
  const goOn = app.StewardHooks.threadContinue, sent = []; app.StewardHooks.threadContinue = async args => { sent.push(args); return { ok: true }; };
  try {
    const [failed, fresh, long, helped] = [await thread(), await thread(), await thread(), await thread()]; await look();
    await ends(failed, { ok: false, errorClass: 'provider_error' }); await ends(fresh, { ok: true }); await ends(long, { ok: true, at: ago(6) }); await ends(helped, { ok: true, at: ago(6) });
    app.activeAgentRuns.set('run_x', { run: { id: 'run_x', sessionId: helped, status: 'running' } }); await look();
    assert.deepEqual((await told(failed)).map(row => row.kind), ['failed']); assert.equal((await told(fresh)).length, 0, 'it may well be over in a moment'); assert.equal((await told(helped)).length, 0, 'the work itself is not done');
    const [row] = await told(long); assert.equal(row?.kind, 'done'); assert.match(row.payload.summary, /后台/, 'and it says that something is still running');
    // Told, but not sent on: "go on" beside its own helpers would have the same work begun twice.
    await ends(helped, { ok: false, errorClass: 'provider_error' }); await look(); const events = [...await told(failed), ...await told(helped)]; assert.equal(events.length, 2);
    const served = async () => app.stewardSelfServeInbox(events, await app.loadSession('steward') || { id: 'steward' }, { ...config, permissionMode: 'acceptEdits', stewardAutoActions: { retry: true } });
    const { executed, notes } = await served(); assert.deepEqual([executed, sent], [[], []]); assert.equal(notes.length, 2); assert.match(notes.join(), /还在跑/);
    // The same for a crew that a restart cut off: the thread is not woken to look after it while other work of its own goes on.
    const cut = () => app.stewardSelfServeGate(app.stewardSelfServePlan({ kind: 'stalled', sessionId: long, runId: 'run_cut', payload: { eventType: 'run_interrupted' } }), { ...config, permissionMode: 'acceptEdits', stewardAutoActions: { retry: true, resume: null } });
    assert.equal((await cut()).allowed, false);
    app.activeAgentRuns.delete('run_x'); busy.clear(); assert.equal((await cut()).instead?.tool, 'steward_thread_continue'); await served(); assert.deepEqual(sent.map(row => [row.sessionId, row.message]), [[failed, '继续'], [helped, '继续']], 'nothing at work any more: as before');
    await look(); assert.equal((await told(long)).length, 1, 'told once'); assert.equal((await told(fresh)).length, 1);
  } finally { app.StewardHooks.threadContinue = goOn; app.activeAgentRuns.delete('run_x'); app.EventStreamHooks.backgroundShells = real; app.stopStewardInbox(); }
});
