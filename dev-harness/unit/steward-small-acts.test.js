'use strict';
// Small acts of the steward that did something else than they said (165: 86, 93, 95, 147, 149). Real server.js, invented home, no model.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-small-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const folder = name => { const dir = path.join(root, name); fs.mkdirSync(dir, { recursive: true }); return dir; }, one = folder('one'), two = folder('two');
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: one, recentWorkspaces: [one, two], stewardEnabledV1: true, permissionMode: 'auto', desktopMcp: { enabled: false } }));
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'loadSession', 'readConfig', 'turnSettlers', 'stewardImplThreadWorkspace', 'stewardImplRunAction', 'stewardNormalizePendingIntervention', 'stewardSelfServeGate', 'stewardSelfServeEntry', 'stewardSelfServeKey', 'updateSessionMeta', 'stewardImplMemoryWrite', 'saveSession', 'STEWARD_MEMORY_LIMITS', 'stewardReadMemoryStore'], { withEval: true });
const pressed = { trigger: 'user', userPressed: true };

test('95: a thread that waits for its folder is not said to be moved while it goes on in the old one', async () => {
  const session = await app.createSession({ title: 'waits', cwd: one }), config = await app.readConfig(), move = () => app.stewardImplThreadWorkspace({ sessionId: session.id, cwd: two }, pressed, config);
  app.turnSettlers.set(session.id, { promise: new Promise(() => {}), phase: 'queued' });
  try { const said = await move(); assert.equal(said.ok, false); assert.equal(said.error, 'steward.busy'); } finally { app.turnSettlers.delete(session.id); }
  assert.equal((await app.loadSession(session.id)).cwd, one); const done = await move(); assert.equal(done.ok, true, JSON.stringify(done)); assert.equal((await app.loadSession(session.id)).cwd, two);
});

test('93: "resume" on a crew that was cut off while it wrote: the press of the person is the confirmation', async () => {
  const session = await app.createSession({ title: 'crew', cwd: one }), config = await app.readConfig(), sent = []; global.__resumed = input => { sent.push(input); return { status: 200, body: { ok: true, state: 'running' } }; };
  app.__eval("stewardRunResumeTier = async () => 'manual_resume_required'; agentRunActionCommand = async input => __resumed(input)");
  const resume = ctx => app.stewardImplRunAction({ sessionId: session.id, runId: 'run_0123456789abcdef', action: 'resume' }, ctx, { ...config, permissionMode: 'auto' });
  const alone = await resume({ trigger: 'user' }); assert.equal(alone.error, 'propose_required', 'the model may only propose it'); assert.equal(alone.reason, 'resume_tier'); assert.equal(sent.length, 0);
  const byHand = await resume(pressed); assert.equal(byHand.ok, true, JSON.stringify(byHand)); assert.equal(sent.length, 1);
});

test('86: the small card has answers to press only where one press is the whole answer', () => {
  const options = n => Array.from({ length: n }, (_, i) => ({ id: 'o' + i, label: 'folder ' + i }));
  const card = question => app.stewardNormalizePendingIntervention('sess_0123456789abcdef', '', { id: 'q1', type: 'question', status: 'pending', questions: [{ id: 'a', question: 'Which folders shall I keep?', ...question }] }).payload;
  assert.equal(card({ answerMode: 'single', options: options(4) }).options.length, 4);
  assert.equal(card({ answerMode: 'multiple', multiSelect: true, options: options(3) }).options, undefined, 'several answers allowed: only "take a look"');
  const many = card({ answerMode: 'single', options: options(5) }); assert.equal(many.options, undefined, 'the card has room for four and would hide the fifth'); assert.match(many.ask, /Which folders/);
});

test('147: two helps that worked do not use up the help for the third time', async () => {
  const session = await app.createSession({ title: 'daily', cwd: one }), config = { ...(await app.readConfig()), stewardAutoActions: { retry: true }, stewardMaxTurnsPerHour: 0 };
  const entry = app.stewardSelfServeEntry(app.stewardSelfServeKey(session.id, '')), ago = minutes => Date.now() - minutes * 60000;
  const gate = () => app.stewardSelfServeGate({ intent: 'retry', sessionId: session.id, runId: '', at: new Date().toISOString(), errorClasses: ['network_down'], args: { sessionId: session.id, message: '继续' } }, config);
  Object.assign(entry, { attempts: 2, lastActionAt: ago(120), lastRetryAt: ago(120) });
  await app.updateSessionMeta(session.id, { stewardWatch: true, stewardLastTurn: { seq: 0, ok: false, aborted: false, errorClass: 'network_down', at: new Date(ago(118)).toISOString() } });
  assert.equal((await gate()).allowed, false, 'nothing went well since: it stops helping');
  await app.updateSessionMeta(session.id, { stewardLastTurn: { seq: 0, ok: true, aborted: false, errorClass: '', at: new Date(ago(100)).toISOString() } });
  const third = await gate(); assert.equal(third.allowed, true, JSON.stringify(third)); assert.equal(entry.attempts, 0);
});

test('149: notes that have expired make room for a new one, the oldest first; without any the memory is full', async () => {
  const file = path.join(root, 'steward', 'memory-v1.json'), config = await app.readConfig(), max = app.STEWARD_MEMORY_LIMITS.maxEntries, say = '周报都用三列的表格来写';
  const session = await app.createSession({ title: 'talk', cwd: one }); session.messages.push({ role: 'user', content: say, turnSeq: 1 }); session.turnSeq = 1; await app.saveSession(session);
  const note = (i, more) => ({ id: 'smem_' + String(i).padStart(4, '0'), kind: 'preference', text: 'note number ' + i, confidence: 0.6, state: 'active', sourceSessionId: session.id, sourceSeq: 1, sourceQuote: 'x', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...more });
  const fill = expired => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ schema: 1, entries: Array.from({ length: max }, (_, i) => note(i, expired[i] ? { expiresAt: expired[i] } : {})) })); };
  const write = () => app.stewardImplMemoryWrite({ kind: 'preference', text: say, sourceRef: { sessionId: session.id, turnSeq: 1, quote: say } }, pressed, config);
  fill({ 7: '2026-03-01T00:00:00.000Z', 9: '2026-02-01T00:00:00.000Z' });
  const done = await write(); assert.equal(done.ok, true, JSON.stringify(done));
  const kept = (await app.stewardReadMemoryStore()).entries; assert.equal(kept.length, max); assert.ok(kept.some(e => e.text === say) && !kept.some(e => e.text === 'note number 9') && kept.some(e => e.text === 'note number 7'));
  fill({}); assert.equal((await write()).error, 'capacity_exceeded');
});
