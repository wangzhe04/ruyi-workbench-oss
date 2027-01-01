'use strict';
// 4.0: the two tools with which the steward gives a thread memories (13k1), and what he gives a thread that he opens. Real tools through toolCall; whether the
// person asked for it is one small model call (13p1), here a switch. The rules themselves: thread-memory-pins.test.js.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-lend-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const app = require('../lib/server-internals').loadServerInternals(['paths', 'flushWorkbenchLogs', 'saveMemory', 'toolCall', 'createSession', 'loadSession', 'mutateSession', 'stewardMutateMemory', 'stewardCheckAction', 'projectKeyForCwd', 'storeThreadMemories', 'loadMemoryRegistry', 'activeChildren', 'RUYI_EVENTS', 'readConfig', 'stewardReplaceDeadDecideActs'], { withEval: true });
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
const byPerson = async (id, changes) => app.storeThreadMemories(id, changes.map(row => ({ ...row, by: 'person' })), HERE, await app.loadMemoryRegistry(HERE));
const sentWith = async words => { for (let i = 0; i < 200; i++) { const sent = fake.requests.find(body => JSON.stringify(body.messages || '').includes(words)); if (sent) return JSON.stringify(sent.messages); await new Promise(done => setTimeout(done, 50)); } throw new Error('the thread sent nothing: ' + words); };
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
  await byPerson(id, [{ act: 'take', entry: units }, { act: 'give', entry: colour }]); asked.length = 0;
  const got = await call('steward_thread_memory_set', { sessionId: id, give: ['units', 'theirs', SMEM(2), SMEM(3), 'made-up'].map(one => ({ id: one })), take: ['colour'], userQuote: 'x' }, { userPressed: true });
  assert.equal(got.error, 'not_changed'); assert.deepEqual(got.skipped.map(row => [row.id, row.reason]), [['units', 'excluded_by_person'], ['theirs', 'not_found'], [SMEM(2), 'not_found'], [SMEM(3), 'not_found'], ['made-up', 'not_found'], ['colour', 'pinned_by_person']]); assert.ok(got.skipped.every(row => row.note));
  assert.equal(asked.length, 0, 'no question about what cannot be done'); assert.deepEqual(await pins(id), [['colour', 'person', '']]);
  await app.mutateSession(id, fresh => { fresh.memoriesExplicit = true; fresh.memories = []; }, { writer: 'test' }); assert.equal((await call('steward_thread_memory_set', { sessionId: id, give: [{ id: SMEM(1) }] }, { userPressed: true })).skipped[0].reason, 'memory_off');
});

test('a thread that he opens has them from its first request; after something from outside it is opened without', async () => {
  const near = await thread(), open = async (words, more) => { const got = await call('steward_thread_new', { brief: { userText: words }, relatedSessionId: near, memories: [{ id: 'units', why: '做季报' }, { id: SMEM(1) }, { id: 'theirs' }] }, more); assert.equal(got.ok, true, JSON.stringify(got)); return { got, sent: await sentWith(words) }; };
  const one = await open('alpha zebra'); assert.deepEqual(one.got.memories.given.map(row => row.id), ['units', SMEM(1)]); assert.deepEqual(one.got.memories.skipped.map(row => [row.id, row.reason]), [['theirs', 'not_found']]);
  assert.match(one.sent, /workbench-memory-given/); assert.match(one.sent, /季报的数字用千为单位 — 管家分的:做季报/); assert.match(one.sent, /用户看季报先看结论/); assert.deepEqual((await pins(one.got.sessionId)).map(row => row[1]), ['steward', 'steward']);
  const two = await open('beta zebra', { actTaint: ['steward_web_fetch'] }); assert.doesNotMatch(two.sent, /workbench-memory-given/); assert.equal(two.got.memories.skipped[0].reason, 'read_from_outside'); assert.deepEqual(await pins(two.got.sessionId), []);
  // The button for a new thread does not say which memories go along: pressing it does not give them either.
  const three = await open('gamma zebra', { actTaint: ['steward_web_fetch'], userPressed: true }); assert.doesNotMatch(three.sent, /workbench-memory-given/); assert.equal(three.got.memories.skipped[0].reason, 'read_from_outside');
  // The store cannot be read: the thread is opened, and the receipt says it.
  app.__eval('globalThis.__read = stewardReadMemoryStore; stewardReadMemoryStore = async () => { throw new Error("held"); }');
  let four; try { four = await open('delta zebra'); } finally { app.__eval('stewardReadMemoryStore = globalThis.__read'); } assert.deepEqual([four.got.memories.given, four.got.memories.skipped.map(row => row.reason)], [[], ['unreadable', 'unreadable', 'unreadable']]); assert.ok(four.got.memories.skipped[0].note);
});

test('a message to a thread that is there takes memories along: in this very turn, by the same rights, and never held up by them', async () => {
  const id = await thread(), say = (words, memories, more) => call('steward_thread_continue', { sessionId: id, message: words, memories }, more), units = { id: 'units', why: '做季报' }, quiet = async () => { for (let i = 0; i < 200 && app.activeChildren.has(id); i++) await new Promise(done => setTimeout(done, 50)); };
  says = { asked: false, answered: true }; asked.length = 0; const no = await say('one yak', [units, { id: 'made-up' }]); assert.equal(no.ok, true, JSON.stringify(no)); assert.deepEqual([no.channel, no.memories.given], ['turn', []]);
  assert.deepEqual(no.memories.skipped.map(row => [row.id, row.reason]), [['made-up', 'not_found'], ['units', 'ask_first']]); assert.ok(no.memories.skipped.every(row => row.note)); assert.doesNotMatch(await sentWith('one yak'), /千为单位/); assert.deepEqual(await pins(id), []);
  assert.deepEqual([asked.length, asked[0].quote, asked[0].want.kind, asked[0].want.give.length], [1, undefined, 'memory', 1], 'asked once, by the whole message of the person'); await quiet();
  says = { asked: true, answered: true }; const yes = await say('two yak', [units]); assert.deepEqual([yes.ok, yes.memories.given.map(row => row.id), yes.memories.skipped], [true, ['units'], undefined]); assert.match(await sentWith('two yak'), /季报的数字用千为单位 — 管家分的:做季报/); assert.deepEqual(await pins(id), [['units', 'steward', '做季报']]); await quiet();
  const same = await say('three yak', [units]); assert.deepEqual(same.memories.skipped.map(row => row.reason), ['not_changed']); await sentWith('three yak'); await quiet();
  const outside = await say('four yak', [{ id: 'colour' }], { actTaint: ['steward_web_fetch'], userPressed: true }); assert.deepEqual([outside.ok, outside.memories.given, outside.memories.skipped[0].reason], [true, [], 'read_from_outside'], JSON.stringify(outside)); await sentWith('four yak'); await quiet();
  const plain = await say('five yak'); assert.equal(plain.ok, true); assert.equal('memories' in plain, false); await sentWith('five yak'); await quiet();
  app.__eval('globalThis.__relay = StewardHooks.relayDeliver; StewardHooks.relayDeliver = async () => ({ ok: false, error: "relay_failed" })');
  try { const lost = await say('six yak', [{ id: 'colour' }], { userPressed: true }); assert.deepEqual([lost.ok, lost.memories.skipped.map(row => row.reason)], [false, ['not_delivered']]); } finally { app.__eval('StewardHooks.relayDeliver = globalThis.__relay'); }
  // Into a turn that runs: it has them from the next turn on, and they are stored all the same.
  app.__eval('StewardHooks.relayDeliver = async () => ({ ok: true, channel: "steer" })'); try { const into = await say('seven yak', [{ id: 'colour' }], { userPressed: true }); assert.deepEqual([into.channel, into.memories.given.map(row => row.id)], ['steer', ['colour']]); } finally { app.__eval('StewardHooks.relayDeliver = globalThis.__relay'); }
  assert.deepEqual((await pins(id)).map(row => row[0]), ['units', 'colour']);
});

test('a button that changes the memories of a thread says which ones, in the words of the store, and not what the model calls it', async () => {
  const id = await thread(), config = await app.readConfig(), show = async act => app.stewardReplaceDeadDecideActs([{ label: '好的', kind: 'tool', ...act }], { id: 'steward' }, config);
  const [set] = await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, give: [{ id: SMEM(1), why: '他爱看结论' }, { id: SMEM(3) }] } });
  assert.deepEqual([set.label, set.named, set.confirm], ['改这条线程的记忆', true, undefined]); assert.deepEqual(set.confirmFields, [{ labelKey: 'stewardShell.acts.memoryField.give', label: '', value: '用户看季报先看结论 (他爱看结论)' }]); assert.deepEqual(set.confirmItems, ['给它记住：用户看季报先看结论 (他爱看结论)']);
  await call('steward_thread_memory_set', { sessionId: id, give: [{ id: 'units' }] }, { userPressed: true }); const [take] = await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, take: ['units'] } }); assert.match(take.confirmItems.join(), /^不再给它：units:季报的数字用千为单位$/);
  for (const args of [{ sessionId: id, give: [{ id: 'units' }] }, { sessionId: id, give: [{ id: 'made-up' }] }, { sessionId: 'sess_nope', give: [{ id: 'units' }] }, { sessionId: id }]) assert.deepEqual(await show({ tool: 'steward_thread_memory_set', args }), [], 'nothing would happen: no button ' + JSON.stringify(args));
  const [go] = await show({ tool: 'steward_thread_continue', args: { sessionId: id, message: '接着做', memories: [{ id: 'colour' }] } }); assert.deepEqual([go.label, go.confirmItems], ['好的', ['给它记住：colour:页面用蓝色']]);
  const [none] = await show({ tool: 'steward_thread_continue', args: { sessionId: id, message: '接着做', memories: [{ id: 'made-up' }] } }); assert.deepEqual([none.confirmItems, none.args], [undefined, { sessionId: id, message: '接着做' }], 'what the button cannot show does not go along');
  const [bare] = await show({ tool: 'steward_thread_continue', args: { sessionId: id, message: '接着做' } }); assert.equal(bare.confirmItems, undefined);
});

test('the same id in both places: he takes back his own, not the one of the person; several changes are one write', async () => {
  const id = await thread(); for (const scope of ['global', 'project']) assert.equal((await app.saveMemory({ id: 'twin', scope, type: 'lesson', name: 'twin', description: scope, body: 'x' }, HERE)).ok, true);
  await byPerson(id, [{ act: 'give', entry: { id: 'twin', scope: 'global' } }]); const heard = [], stop = app.RUYI_EVENTS.subscribe((name, data) => { if (name === 'thread.memory' && data.sessionId === id) heard.push(name); });
  const gave = await call('steward_thread_memory_set', { sessionId: id, give: [{ id: 'twin' }, { id: 'units' }, { id: SMEM(1) }] }, { userPressed: true }); assert.equal(gave.given.length, 3); assert.equal(heard.length, 1); if (typeof stop === 'function') stop();
  const back = await call('steward_thread_memory_set', { sessionId: id, take: ['twin'] }, { userPressed: true }); assert.deepEqual([back.ok, back.takenBack?.length], [true, 1], JSON.stringify(back));
  assert.deepEqual((await app.loadSession(id)).memoryPins.map(row => [row.id, row.scope, row.by]), [['twin', 'global', 'person'], ['units', 'project', 'steward'], [SMEM(1), 'steward', 'steward']]);
});
