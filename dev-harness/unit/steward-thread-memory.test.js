'use strict';
// 4.0: the two tools with which the steward gives a thread memories (13k1), and what he gives a thread that he opens. Real tools through toolCall; whether the
// person asked for it is one small model call (13p1), here a switch. The rules themselves: thread-memory-pins.test.js.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-lend-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const app = require('../lib/server-internals').loadServerInternals(['paths', 'flushWorkbenchLogs', 'saveMemory', 'toolCall', 'createSession', 'loadSession', 'mutateSession', 'stewardMutateMemory', 'stewardCheckAction', 'projectKeyForCwd', 'storeThreadMemory', 'activeChildren'], { withEval: true });
fs.mkdirSync(app.paths.logs, { recursive: true });
const HERE = path.join(root, 'here'), THERE = path.join(root, 'there'); fs.mkdirSync(HERE); fs.mkdirSync(THERE);
const SMEM = n => 'smem_' + String(n).padStart(16, '0'), asked = [];
let fake = null, seq = 0, says = { asked: false, answered: true };
runner.before(async () => {
  fake = await startFakeProvider({ handler: () => textFrames('ok') });
  fs.writeFileSync(app.paths.config, JSON.stringify({ configSchema: 12, stewardEnabledV1: true, permissionMode: 'bypass', defaultWorkspace: HERE, recentWorkspaces: [THERE], stewardThreadBriefV1: false, autoImportClaudeCodeMcp: false,
    desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false }, providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model' }], activeProvider: 'fake' }));
  app.__eval('globalThis.__askedFor = null; StewardHooks.userAskedFor = (...args) => globalThis.__askedFor(...args)');
  globalThis.__askedFor = async (ctx, quote, want) => { asked.push({ quote, want }); return says; };
  const at = new Date().toISOString(), row = (id, text, more = {}) => ({ id, text, kind: 'preference', confidence: 0.6, sourceSessionId: '', sourceSeq: 0, createdAt: at, updatedAt: at, lastUsedAt: '', useCount: 0, state: 'active', mergedFrom: [], expiresAt: '', scope: '', ...more });
  await app.stewardMutateMemory(store => { store.entries = [row(SMEM(1), '用户看季报先看结论'), row(SMEM(2), '那个项目的季报口径', { scope: 'project:' + app.projectKeyForCwd(THERE) }), row(SMEM(3), '季报系统密码: Zq7!secret-99')]; return { persist: true, result: true }; });
  for (const [cwd, id, description] of [[HERE, 'units', '季报的数字用千为单位'], [HERE, 'colour', '页面用蓝色'], [THERE, 'theirs', '季报要两份']]) assert.equal((await app.saveMemory({ id, scope: 'project', type: 'lesson', name: id, description, body: 'x' }, cwd)).ok, true);
});
runner.after(async () => { for (let i = 0; i < 100 && app.activeChildren.size; i++) await new Promise(done => setTimeout(done, 100)); await fake.close(); await app.flushWorkbenchLogs({ allowFailure: true }).catch(() => {}); fs.rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); setTimeout(() => process.exit(), 500).unref(); });
const test = (name, body) => runner.test(name, { timeout: 60000 }, body);
const ctx = (more = {}) => ({ session: { id: 'steward', kind: 'steward', providerHistory: [], messages: [], turnSeq: ++seq }, trigger: 'user', ...more });
const call = (name, args, with_ = {}) => app.toolCall(name, args, ctx(with_));
const thread = async () => (await app.createSession({ title: '季报', cwd: HERE })).id, pins = async id => ((await app.loadSession(id)).memoryPins || []).map(row => [row.id, row.by, row.why]);

test('he sees what a thread has, what was refused, and what could be given - of this project only, and no password', async () => {
  const id = await thread(), got = await call('steward_thread_memories', { sessionId: id, query: '季报' });
  assert.equal(got.ok, true, JSON.stringify(got)); assert.deepEqual([got.given, got.refusedByUser, got.count], [[], [], 0]);
  assert.deepEqual(got.candidates.map(row => row.id).sort(), [SMEM(1), 'units'].sort()); assert.match(got.candidates.find(row => row.id === 'units').says, /千为单位/);
  assert.ok(!JSON.stringify(got).match(/Zq7|那个项目|两份/));
  assert.equal((await call('steward_thread_memories', { sessionId: 'steward' })).error, 'steward.forbidden'); assert.equal((await call('steward_thread_memories', { sessionId: 'sess_nope' })).error, 'not_found');
});

test('a thread that is there: only when the person asks for it in this message, or presses the button', async () => {
  const id = await thread(), args = { sessionId: id, give: [{ id: 'units', why: '因为这条线程做季报' }], userQuote: '让它记住用千' };
  says = { asked: false, answered: true }; asked.length = 0; const no = await call('steward_thread_memory_set', args);
  assert.deepEqual([no.ok, no.error, no.reason, no.askable], [false, 'propose_required', 'confirm_required', true]); assert.deepEqual(await pins(id), []); assert.equal(asked[0].quote, '让它记住用千');
  const words = await app.stewardCheckAction(asked[0].want); assert.match(words, /季报/); assert.match(words, /千为单位/, 'the checker reads what will be given, as the program has it');
  says = { asked: true, answered: true }; const yes = await call('steward_thread_memory_set', args); assert.equal(yes.ok, true, JSON.stringify(yes)); assert.deepEqual([yes.count, yes.undoRef.kind, yes.undoRef.before], [1, 'thread_memory', []]); assert.deepEqual(await pins(id), [['units', 'steward', '因为这条线程做季报']]);
  says = { asked: false, answered: true }; const pressed = await call('steward_thread_memory_set', { sessionId: id, take: ['units'], give: [{ id: SMEM(1) }] }, { userPressed: true }); assert.equal(pressed.ok, true); assert.deepEqual(await pins(id), [[SMEM(1), 'steward', '']]);
  assert.equal((await call('steward_thread_memory_set', { ...args, userPressed: true })).reason, 'confirm_required', 'the model cannot press it itself');
});

test('after something from outside in the same turn he only proposes, whatever the person said', async () => {
  const id = await thread(); says = { asked: true, answered: true };
  const got = await call('steward_thread_memory_set', { sessionId: id, give: [{ id: 'units' }], userQuote: 'x' }, { actTaint: ['steward_web_fetch'] }); assert.deepEqual([got.error, got.reason], ['propose_required', 'steward_turn_tainted']); assert.deepEqual(await pins(id), []);
});

test('he cannot override the person, nor give what does not belong here; each is said with its reason', async () => {
  const id = await thread(), units = { id: 'units', scope: 'project', projectKey: app.projectKeyForCwd(HERE) }, colour = { ...units, id: 'colour' }; says = { asked: true, answered: true };
  await app.storeThreadMemory(id, { act: 'take', entry: units, by: 'person' }, HERE); await app.storeThreadMemory(id, { act: 'give', entry: colour, by: 'person' }, HERE); asked.length = 0;
  const got = await call('steward_thread_memory_set', { sessionId: id, give: ['units', 'theirs', SMEM(2), SMEM(3), 'made-up'].map(one => ({ id: one })), take: ['colour'], userQuote: 'x' }, { userPressed: true });
  assert.equal(got.error, 'not_changed'); assert.deepEqual(got.skipped.map(row => [row.id, row.reason]), [['units', 'excluded_by_person'], ['theirs', 'not_found'], [SMEM(2), 'not_found'], [SMEM(3), 'not_found'], ['made-up', 'not_found'], ['colour', 'pinned_by_person']]); assert.ok(got.skipped.every(row => row.note));
  assert.equal(asked.length, 0, 'no question about what cannot be done'); assert.deepEqual(await pins(id), [['colour', 'person', '']]);
  await app.mutateSession(id, fresh => { fresh.memoriesExplicit = true; fresh.memories = []; }, { writer: 'test' }); assert.equal((await call('steward_thread_memory_set', { sessionId: id, give: [{ id: SMEM(1) }] }, { userPressed: true })).skipped[0].reason, 'memory_off');
});

test('a thread that he opens has them from its first request; after something from outside it is opened without', async () => {
  const near = await thread(), open = async (words, more) => { const got = await call('steward_thread_new', { brief: { userText: words }, relatedSessionId: near, memories: [{ id: 'units', why: '做季报' }, { id: SMEM(1) }, { id: 'theirs' }] }, more); assert.equal(got.ok, true, JSON.stringify(got)); for (let i = 0; i < 200; i++) { const sent = fake.requests.find(body => JSON.stringify(body.messages || '').includes(words)); if (sent) return { got, sent: JSON.stringify(sent.messages) }; await new Promise(done => setTimeout(done, 50)); } throw new Error('the thread sent nothing'); };
  const one = await open('alpha zebra'); assert.deepEqual(one.got.memories.given.map(row => row.id), ['units', SMEM(1)]); assert.deepEqual(one.got.memories.skipped.map(row => [row.id, row.reason]), [['theirs', 'not_found']]);
  assert.match(one.sent, /workbench-memory-given/); assert.match(one.sent, /季报的数字用千为单位 — 管家分的:做季报/); assert.match(one.sent, /用户看季报先看结论/); assert.deepEqual((await pins(one.got.sessionId)).map(row => row[1]), ['steward', 'steward']);
  const two = await open('beta zebra', { actTaint: ['steward_web_fetch'] }); assert.doesNotMatch(two.sent, /workbench-memory-given/); assert.equal(two.got.memories.skipped[0].reason, 'read_from_outside'); assert.deepEqual(await pins(two.got.sessionId), []);
});
