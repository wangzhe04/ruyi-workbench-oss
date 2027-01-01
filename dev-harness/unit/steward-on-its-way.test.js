'use strict';
// 4.0: what the steward has begun is still on its way, and the person does something. Real threads, real turns of a model that is played, the real tools.
//   1 a thread that was stopped meanwhile is not started again, and a memory that went along is not left behind     2 words of the steward that get into a running turn are his,
//   on every way, and no proof of what the person wants     3 a memory with a message has a last look of its own
require('../lib/self-isolate-home');
const { test, before, after, beforeEach } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-on-its-way-'))), work = path.join(root, 'work'); fs.mkdirSync(work);
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const s = require('../lib/server-internals').loadServerInternals(['paths', 'flushWorkbenchLogs', 'readConfig', 'writeConfig', 'createSession', 'loadSession', 'saveSession', 'updateSessionMeta', 'runSessionTurn', 'stopSession', 'activeChildren', 'turnSettlers', 'turnOutcomePending', 'requestSessionExecutionStop', 'sessionExecutionSnapshot',
  'StewardHooks', 'steerSessionCore', 'drainSteerQueue', 'handOverWords', 'syncProviderHistoryFromDisplay', 'saveMemory', 'toolCall', 'memoryUsersWords'], { withEval: true });
fs.mkdirSync(s.paths.logs, { recursive: true });
const pause = ms => new Promise(done => setTimeout(done, ms)), until = async (what, name) => { for (let i = 0; i < 400; i++) { if (await what()) return; await pause(25); } throw new Error('never: ' + name); };
let fake, base, id, seq = 0, held = null, real, said = { asked: true, answered: true };
before(async () => {
  fake = await startFakeProvider({ handler: async () => { if (held) await held.promise; return textFrames('ok'); } });
  base = { ...(await s.readConfig()), stewardEnabledV1: true, permissionMode: 'auto', defaultWorkspace: work, recentWorkspaces: [], stewardThreadBriefV1: false, autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false }, stewardAutoActions: { retry: true, resume: true, relay: true, newThread: true, answer: true, schedule: true, continueUnfinished: true },
    activeProvider: 'fake', providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model' }] };
  await s.writeConfig(base); real = { ...s.StewardHooks };
  assert.equal((await s.saveMemory({ id: 'units', scope: 'project', type: 'lesson', name: 'units', description: '季报的数字用千为单位', body: 'x' }, work)).ok, true);
});
beforeEach(async () => { Object.assign(s.StewardHooks, real, { userAskedFor: async () => said }); said = { asked: true, answered: true }; await level('usual'); id = (await s.createSession({ title: '季报', cwd: work })).id; });
after(async () => { held?.resolve(); await until(() => !s.activeChildren.size && !s.turnSettlers.size, 'all at rest').catch(() => {}); await fake.close(); await s.flushWorkbenchLogs({ allowFailure: true }).catch(() => {}); fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); setTimeout(() => process.exit(), 500).unref(); });
const level = stewardRightsV1 => s.writeConfig({ ...base, stewardRightsV1 }), ctx = (trigger, more) => ({ session: { id: 'steward', kind: 'steward', providerHistory: [], messages: [], turnSeq: ++seq }, trigger, ...more });
const call = (tool, args, trigger = 'inbox', more) => s.toolCall(tool, args, ctx(trigger, more)), tell = (message, trigger, more) => call('steward_thread_continue', { sessionId: id, message, ...more }, trigger);
const sent = words => fake.requests.some(body => JSON.stringify(body.messages || '').includes(words)), rest = () => until(() => !s.activeChildren.has(id) && !s.turnSettlers.has(id) && !s.turnOutcomePending.has(id), 'the thread is at rest');
const pins = async () => ((await s.loadSession(id)).memoryPins || []).map(row => row.id), rows = async () => (await s.loadSession(id)).messages.filter(row => row.role === 'user').map(row => row.content);
// The person does something after the steward has looked at the thread, and before his words get there.
const meanwhile = (does, name = 'relayDeliver') => { s.StewardHooks[name] = async (...args) => { s.StewardHooks[name] = real[name]; if (name !== 'relayDeliver') { const answer = await real[name](...args); await does(); return answer; } await does(); return real[name](...args); }; };
async function running(words = '做季报') { held = Promise.withResolvers(); const turn = s.runSessionTurn({ sessionId: id, message: words, cwd: work, onEvent() {} }).catch(error => error); await until(() => s.activeChildren.has(id) && sent(words), 'the turn runs'); return { turn }; }
const lets = () => { held?.resolve(); held = null; };

test('1 the person stops the thread while a message of the steward is on its way: it is not started again, he is told why, and the memory goes again', async () => {
  await level('free'); const { turn } = await running('one otter');
  meanwhile(() => { s.stopSession(id, 'user_stop'); lets(); });
  const got = await tell('two otters', 'inbox', { memories: [{ id: 'units' }] }); await turn; await rest();
  assert.deepEqual([got.ok, got.error, got.reason], [false, 'propose_required', 'target_stopped'], JSON.stringify(got)); assert.match(got.message, /停/);
  assert.equal(sent('two otters'), false); assert.deepEqual(await rows(), ['one otter']); assert.deepEqual([await pins(), got.memories.given], [[], []]);
});
const stop = () => s.updateSessionMeta(id, { stewardLastTurn: { seq: 1, ok: false, aborted: true, errorClass: '', at: new Date().toISOString() } }, { waitForCommit: true });
test('1 the same when the stop is written down in the very last moment', async () => {
  const { turn } = await running('one heron'); lets(); await turn; await rest(); meanwhile(stop, 'stillMay');
  const got = await tell('two herons'); assert.deepEqual([got.ok, got.reason], [false, 'target_stopped'], JSON.stringify(got)); await rest(); assert.deepEqual(await rows(), ['one heron']);
});
test('1 nor does he go on with a run of helpers in it', async () => {
  const { turn } = await running('one stork'); lets(); await turn; await rest(); meanwhile(stop, 'stillMay');
  const act = await call('steward_run_action', { sessionId: id, runId: 'run_stork', action: 'resume' }); assert.deepEqual([act.ok, act.reason], [false, 'target_stopped'], JSON.stringify(act));
});
test('1 a thread that the person has taken back meanwhile is left alone', async () => {
  const { turn } = await running('one egret'); lets(); await turn; await rest(); meanwhile(() => s.updateSessionMeta(id, { stewardWatch: false }, { waitForCommit: true }));
  const got = await tell('two egrets'); assert.deepEqual([got.ok, got.reason], [false, 'not_handed_over'], JSON.stringify(got)); await rest(); assert.deepEqual(await rows(), ['one egret']);
});
test('1 the same for what the program does for him by itself', async () => {
  const { turn } = await running('one ibis'); lets(); await turn; await rest(); meanwhile(() => s.updateSessionMeta(id, { stewardWatch: false }, { waitForCommit: true }));
  const got = await call('steward_thread_continue', { sessionId: id, message: 'two ibises' }, 'inbox', { selfServe: true }); assert.deepEqual([got.ok, got.reason], [false, 'not_handed_over'], JSON.stringify(got)); await rest(); assert.deepEqual(await rows(), ['one ibis']);
});
test('1 a turn that was stopped while it waited for its place counts as a stop as well', async () => {
  let asked = false; const slot = s.StewardHooks.acquireTurnSlot; s.StewardHooks.acquireTurnSlot = ({ signal }) => new Promise(done => { asked = true; signal.addEventListener('abort', () => done({ granted: false }), { once: true }); });
  const turn = s.runSessionTurn({ sessionId: id, message: 'one grebe', cwd: work, onEvent() {} }).catch(error => error); await until(() => asked, 'the turn waits for its place'); s.StewardHooks.acquireTurnSlot = slot;
  meanwhile(async () => { assert.equal(s.requestSessionExecutionStop(id, s.sessionExecutionSnapshot(id), 'stopped', 'you').ok, true); await turn; });
  const got = await tell('two grebes'); await rest(); assert.deepEqual([got.ok, got.reason], [false, 'target_stopped'], JSON.stringify(got)); assert.equal(sent('two grebes'), false);
});
test('1 a thread that has gone on by itself in the last moment gets no second turn, and is not taken for one of his', async () => {
  const { turn } = await running('one teal'); lets(); await turn; await rest(); await s.updateSessionMeta(id, { launchedBy: '' }, { waitForCommit: true }); const before = (await s.loadSession(id)).stewardLastTurn ?? null;
  s.__eval('globalThis.__head = stewardReadSessionHead; globalThis.__looks = 0; stewardReadSessionHead = async at => { const head = await globalThis.__head(at); return ++globalThis.__looks > 1 && head ? { ...head, turnSeq: head.turnSeq - 1 } : head; }');
  let got; try { got = await tell('two teals'); } finally { s.__eval('stewardReadSessionHead = globalThis.__head'); } await rest();
  assert.deepEqual([got.ok, got.error], [false, 'steward.busy'], JSON.stringify(got)); const now = await s.loadSession(id); assert.deepEqual([now.launchedBy || '', now.stewardLastTurn ?? null, await rows()], ['', before, ['one teal']]);
});
test('1 a turn that ended by itself holds nothing back, and neither does a stop when the person is there', async () => {
  const { turn } = await running('one crane'); meanwhile(async () => { lets(); await turn; }); const got = await tell('two cranes'); assert.equal(got.ok, true, JSON.stringify(got)); await turn; await until(() => sent('two cranes'), 'the message is sent'); await rest();
  const { turn: next } = await running('three cranes'); meanwhile(async () => { s.stopSession(id, 'user_stop'); lets(); await next; }); const his = await tell('four cranes', 'user'); assert.equal(his.ok, true, JSON.stringify(his)); await next; await until(() => sent('four cranes'), 'the message of the person is sent'); await rest();
});

const QUOTE = '以后所有报表都用红色', source = async content => (await s.loadSession(id)).messages.findLast(row => row.content.includes(content));
const learn = async turnSeq => s.StewardHooks.memoryWrite({ text: '报表都用红色', kind: 'preference', sourceRef: { sessionId: id, turnSeq, quote: QUOTE } }, { ...ctx('user'), sessionId: 'steward' });
async function provider() {
  const session = await s.loadSession(id); session.turnSeq = (session.turnSeq || 0) + 1; await s.saveSession(session); const reg = { kind: 'openai', state: 'running', session, steerQueue: [] }; s.activeChildren.set(id, reg); return { session, reg, over: () => s.activeChildren.delete(id) };
}
for (const [name, say] of [['a message', () => tell(QUOTE, 'user')], ['a note', () => call('steward_thread_note', { sessionId: id, text: QUOTE }, 'user')]]) test('2 ' + name + ' of his in a turn of a provider is his: in the thread, in what the model is sent, and no source for a memory', async () => {
  const { session, reg, over } = await provider(); try { const got = await say(); assert.equal(got.ok, true, JSON.stringify(got)); await s.drainSteerQueue(reg, session, () => {}); } finally { over(); }
  const row = await source(QUOTE); assert.deepEqual([row.steered, row.meta?.origin], [true, 'steward']); assert.equal(session.providerHistory.at(-1).meta?.origin, 'steward');
  const no = await learn(row.turnSeq); assert.deepEqual([no.ok, no.error], [false, 'source_not_user'], JSON.stringify(no));
});
test('2 what the person says there is theirs, and the page cannot say that it is his', async () => {
  const { session, reg, over } = await provider(); try { assert.equal((await s.steerSessionCore({ sessionId: id, text: QUOTE, origin: 'steward', meta: { origin: 'steward' } })).body.ok, true); await s.drainSteerQueue(reg, session, () => {}); } finally { over(); }
  const row = await source(QUOTE); assert.equal(row.meta, undefined); const yes = await learn(row.turnSeq); assert.equal(yes.ok, true, JSON.stringify(yes));
});
test('2 the same with Claude Code, also when the program had not read it and another turn or another model takes over', async () => {
  const session = await s.loadSession(id); session.turnSeq = 1; await s.saveSession(session); const got = [], put = [];
  s.activeChildren.set(id, { kind: 'claude', interactive: true, state: 'running', session, child: { stdin: { writable: true, destroyed: false, write: line => { got.push(String(line)); return true; } } }, buildSteerAttachmentPrompt: () => '', putIn: row => { row.unheard = true; put.push(row); } });
  let told; try { told = await tell(QUOTE, 'user'); } finally { s.activeChildren.delete(id); } assert.equal(told.ok, true, JSON.stringify(told)); assert.equal(put.length, 1);
  const row = await source(QUOTE); assert.deepEqual([row.steered, row.meta?.origin], [true, 'steward']); assert.equal((await learn(1)).error, 'source_not_user');
  const over = { messages: [] }; s.handOverWords({ turnSeq: 1, messages: put }, over); assert.equal(over.messages[0].meta?.origin, 'steward');
  const later = await s.loadSession(id); s.syncProviderHistoryFromDisplay(later); assert.equal(later.providerHistory.find(one => JSON.stringify(one.content).includes(QUOTE)).meta?.origin, 'steward');
});

test('3 the person goes to 谨慎 while a message with a memory is on its way: the message goes, the memory becomes a question', async () => {
  meanwhile(() => level('careful')); const got = await tell('one lynx', 'user', { memories: [{ id: 'units' }] }); await until(() => sent('one lynx'), 'the message is sent'); await rest();
  assert.equal(got.ok, true, JSON.stringify(got)); assert.deepEqual([got.memories.given, got.memories.skipped.map(row => [row.id, row.reason]), await pins()], [[], [['units', 'ask_first']], []]); assert.ok(got.memories.skipped[0].note);
});
const opens = words => { const turnSeq = ++seq; return call('steward_thread_new', { brief: { userText: words }, relatedSessionId: id, memories: [{ id: 'units' }] }, 'user', { session: { id: 'steward', kind: 'steward', providerHistory: [], turnSeq, messages: [{ role: 'user', content: words, turnSeq, createdAt: new Date().toISOString() }] } }); };
test('3 the same with a thread that he opens', async () => {
  meanwhile(() => level('careful'), 'stillMay'); const words = 'two lynxes';
  const fresh = await opens(words); assert.equal(fresh.ok, true, JSON.stringify(fresh)); id = fresh.sessionId; await until(() => sent(words), 'the new thread has begun'); await rest();
  assert.deepEqual([fresh.memories.given, fresh.memories.skipped.map(row => row.reason), await pins()], [[], ['ask_first'], []]);
});
test('3 nothing has changed: the memory goes along, in both', async () => {
  const got = await tell('one vole', 'user', { memories: [{ id: 'units' }] }); await until(() => sent('one vole'), 'the message is sent'); await rest(); assert.deepEqual([got.ok, got.memories.given.map(row => row.id), await pins()], [true, ['units'], ['units']], JSON.stringify(got));
  const fresh = await opens('two voles'); assert.deepEqual([fresh.ok, fresh.memories.given.map(row => row.id)], [true, ['units']], JSON.stringify(fresh)); id = fresh.sessionId; await until(() => sent('two voles'), 'the new thread has begun'); await rest(); assert.deepEqual(await pins(), ['units']);
});
