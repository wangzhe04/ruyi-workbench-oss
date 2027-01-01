'use strict';
// 4.0: the two tools with which the steward gives a thread memories (13k1), and what he gives a thread that he opens. Real tools through toolCall; whether the
// person asked for it is one small model call (13p1), here a switch. The rules themselves: thread-memory-pins.test.js.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-lend-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const app = require('../lib/server-internals').loadServerInternals(['paths', 'flushWorkbenchLogs', 'saveMemory', 'toolCall', 'createSession', 'loadSession', 'mutateSession', 'stewardMutateMemory', 'stewardCheckAction', 'projectKeyForCwd', 'storeThreadMemories', 'loadMemoryRegistry', 'activeChildren', 'RUYI_EVENTS', 'readConfig', 'stewardReplaceDeadDecideActs', 'threadMemoryRev', 'writeConfig', 'stewardCarryTaint', 'stewardMarkTurnReadThreads', 'deleteMemory'], { withEval: true });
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
const level = async stewardRightsV1 => app.writeConfig({ ...(await app.readConfig()), stewardRightsV1 });
// His button as the person sees it, and the press. The page sends the tool, the arguments and the mark of the button; what is done stands in the thread of the steward.
const show = async act => app.stewardReplaceDeadDecideActs([{ label: '好的', kind: 'tool', ...act }], { id: 'steward' }, await app.readConfig());
const press = (act, with_ = {}) => app.toolCall(act.tool, act.args, { session: { id: 'steward', kind: 'steward', providerHistory: [], messages: [{ role: 'assistant', content: 'x', steward: { acts: [act] } }], turnSeq: ++seq }, trigger: 'user', userPressed: true, boundId: act.bound?.id, ...with_ });
const pressed = async (tool, args, with_) => { const [act] = await show({ tool, args }); assert.ok(act, 'there is a button for ' + JSON.stringify(args)); return press(act, with_); };
const wanted = words => ({ id: 'steward', kind: 'steward', providerHistory: [], turnSeq: ++seq, messages: [{ role: 'user', content: words, turnSeq: seq, createdAt: new Date().toISOString() }] });
const quiet = async id => { for (let i = 0; i < 200 && app.activeChildren.has(id); i++) await new Promise(done => setTimeout(done, 50)); };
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
  says = { asked: false, answered: true }; const both = await pressed('steward_thread_memory_set', { sessionId: id, take: ['units'], give: [{ id: SMEM(1) }] }); assert.equal(both.ok, true, JSON.stringify(both)); assert.deepEqual(await pins(id), [[SMEM(1), 'steward', '']]);
  assert.equal((await call('steward_thread_memory_set', { ...args, userPressed: true })).error, 'propose_required', 'the model cannot press it itself'); assert.deepEqual(await pins(id), [[SMEM(1), 'steward', '']]);
});

test('when he may by himself: careful asks; usual only for what the person wants now, never of his own accord; free does it; after something from outside always a button', async () => {
  const may = async (to, with_, quote = 'x') => { await level(to); const id = await thread(), got = await call('steward_thread_memory_set', { sessionId: id, give: [{ id: 'units' }], userQuote: quote }, with_); assert.equal((await pins(id)).length, got.ok ? 1 : 0); return got.ok ? 'do' : got.error; };
  const along = async (to, with_) => { await level(to); const id = await thread(), got = await call('steward_thread_continue', { sessionId: id, message: 'rights ' + (++seq), memories: [{ id: 'units' }] }, with_); assert.equal(got.ok, true); return got.memories.given.length ? 'do' : got.memories.skipped[0].reason; };
  const opens = async (to, with_) => { await level(to); const near = await thread(), words = 'rights new ' + (++seq), got = await call('steward_thread_new', { brief: { userText: words }, relatedSessionId: near, memories: [{ id: 'units' }] }, { session: wanted(words), ...with_ }); return got.ok ? got.memories.given.length ? 'do' : got.memories.skipped[0].reason : got.error; };
  try {
    for (const answer of [{ asked: true, answered: true }, { asked: false, answered: true }]) {
      says = answer; const ok = answer.asked;
      assert.deepEqual([await may('careful'), await may('usual'), await may('free')], ['propose_required', ok ? 'do' : 'propose_required', 'do']);
      assert.deepEqual([await may('careful', { trigger: 'inbox' }), await may('usual', { trigger: 'inbox' }), await may('free', { trigger: 'inbox' })], ['propose_required', 'propose_required', 'do'], 'of his own accord');
      assert.deepEqual([await along('careful'), await along('usual'), await along('free')], ['ask_first', ok ? 'do' : 'ask_first', 'do']); assert.equal(await along('usual', { trigger: 'inbox' }), 'ask_first');
      assert.deepEqual([await opens('careful'), await opens('usual'), await opens('free')], ['ask_first', 'do', 'do'], 'a thread for what the person asked');
      const own = { session: wanted('something else') }; assert.deepEqual([await opens('usual', own), await opens('free', own)], ['ask_first', 'do'], 'a thread for what he thought of himself');
    }
    // What he has read from outside: in this turn, or for his last answer (the same rule as for everything else he does). Only a button then, at free as well.
    says = { asked: true, answered: true }; const before = { session: { id: 'steward', kind: 'steward', providerHistory: [], turnSeq: 900, messages: [{ role: 'user', content: 'a', turnSeq: 899 }, { role: 'assistant', content: 'b', turnSeq: 899, steward: { taintedBy: ['steward_web_fetch'] } }, { role: 'user', content: 'yes do it', turnSeq: 900 }] } };
    assert.ok(app.stewardCarryTaint({ ...ctx(), ...before, sessionId: 'steward' }), 'this is how a turn says that the answer before it had read something');
    for (const to of ['usual', 'free']) for (const with_ of [{ actTaint: ['steward_web_fetch'] }, before]) {
      assert.equal(await may(to, with_), 'propose_required', to); assert.equal(await along(to, with_), 'read_from_outside'); assert.equal(await opens(to, with_), 'read_from_outside');
    }
    // A thread that the person keeps to themselves: not of his own accord, at free as little as before.
    await level('free'); const own = await thread(), alone = { trigger: 'inbox' }; await app.mutateSession(own, live => { live.stewardWatch = false; }); const args = { sessionId: own, give: [{ id: 'units' }] };
    const no = await call('steward_thread_memory_set', args, alone); assert.deepEqual([no.error, no.reason, await pins(own)], ['propose_required', 'not_handed_over', []], JSON.stringify(no)); assert.equal((await call('steward_thread_memory_set', args)).ok, true, 'the person is there and says so');
  } finally { await level('usual'); }
});

test('he cannot override the person, nor give what does not belong here; each is said with its reason', async () => {
  const id = await thread(), units = { id: 'units', scope: 'project', projectKey: app.projectKeyForCwd(HERE) }, colour = { ...units, id: 'colour' }; says = { asked: true, answered: true };
  await byPerson(id, [{ act: 'take', entry: units }, { act: 'give', entry: colour }]); asked.length = 0;
  const got = await call('steward_thread_memory_set', { sessionId: id, give: ['units', 'theirs', SMEM(2), SMEM(3), 'made-up'].map(one => ({ id: one })), take: ['colour'], userQuote: 'x' });
  assert.equal(got.error, 'not_changed'); assert.deepEqual(got.skipped.map(row => [row.id, row.reason]), [['units', 'excluded_by_person'], ['theirs', 'not_found'], [SMEM(2), 'not_found'], [SMEM(3), 'not_found'], ['made-up', 'not_found'], ['colour', 'pinned_by_person']]); assert.ok(got.skipped.every(row => row.note));
  assert.equal(asked.length, 0, 'no question about what cannot be done'); assert.deepEqual(await pins(id), [['colour', 'person', '']]);
  await byPerson(id, [{ act: 'off' }]); assert.equal((await call('steward_thread_memory_set', { sessionId: id, give: [{ id: SMEM(1) }], userQuote: 'x' })).skipped[0].reason, 'memory_off');
});

test('a call that says something he cannot do, or too much at once, does nothing at all: no half of it and no other reading of it', async () => {
  const id = await thread(); says = { asked: true, answered: true }; const many = Array.from({ length: 13 }, (_, i) => ({ id: i ? 'n' + i : 'units' }));
  for (const [args, reason] of [[{ give: [{ id: 'units', memory: 'x' }] }, 'unknown_argument'], [{ give: ['units'] }, 'unknown_argument'], [{ memories: [{ id: 'units' }] }, 'unknown_argument'], [{ give: [{ id: 'units' }], drop: ['x'] }, 'unknown_argument'], [{ give: [{ id: 'units' }], take: [{ id: 'units' }] }, 'unknown_argument'], [{ give: many }, 'too_many_at_once']]) {
    const got = await call('steward_thread_memory_set', { sessionId: id, userQuote: 'x', ...args }); assert.equal(got.error, 'invalid_request', JSON.stringify(args)); if (got.reason) assert.equal(got.reason, reason); assert.deepEqual(await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, ...args } }), [], 'and there is no button for it');
  }
  // A message goes all the same, and the receipt names each one that stayed behind.
  for (const [more, reason, left] of [[{ memories: many }, 'too_many_at_once', 13], [{ give: [{ id: 'units' }] }, 'unknown_argument', 1], [{ memories: [{ id: 'units', note: 'x' }] }, 'unknown_argument', 1]]) {
    const words = 'limit ' + (++seq), got = await call('steward_thread_continue', { sessionId: id, message: words, ...more }); assert.equal(got.ok, true, JSON.stringify(got)); assert.deepEqual([got.memories.given, got.memories.skipped.length, got.memories.skipped[0].reason], [[], left, reason]); assert.ok(got.memories.skipped[0].note); await sentWith(words); await quiet(id);
  }
  assert.deepEqual(await pins(id), []);
  const why = await call('steward_thread_memory_set', { sessionId: id, give: [{ id: 'units', why: '登录密码: Zq7!secret-99' }], userQuote: 'x' }); assert.deepEqual([why.ok, why.skipped.map(row => row.reason)], [true, ['why_sensitive']]); assert.deepEqual(await pins(id), [['units', 'steward', '']]);
});

test('a thread that he opens has them from its first request; after something from outside it is opened without, and the button gives what it shows', async () => {
  const near = await thread(), open = async (words, more) => { const got = await call('steward_thread_new', { brief: { userText: words }, relatedSessionId: near, memories: [{ id: 'units', why: '做季报' }, { id: SMEM(1) }, { id: 'theirs' }] }, { session: wanted(words), ...more }); assert.equal(got.ok, true, JSON.stringify(got)); return { got, sent: await sentWith(words) }; };
  const one = await open('alpha zebra'); assert.deepEqual(one.got.memories.given.map(row => row.id), ['units', SMEM(1)]); assert.deepEqual(one.got.memories.skipped.map(row => [row.id, row.reason]), [['theirs', 'not_found']]);
  assert.match(one.sent, /workbench-memory-given/); assert.match(one.sent, /季报的数字用千为单位 — 管家分的:做季报/); assert.match(one.sent, /用户看季报先看结论/); assert.deepEqual((await pins(one.got.sessionId)).map(row => row[1]), ['steward', 'steward']);
  const two = await open('beta zebra', { actTaint: ['steward_web_fetch'] }); assert.doesNotMatch(two.sent, /workbench-memory-given/); assert.equal(two.got.memories.skipped[0].reason, 'not_found'); assert.ok(two.got.memories.skipped.slice(1).every(row => row.reason === 'read_from_outside')); assert.deepEqual(await pins(two.got.sessionId), []);
  // The button for it lists them, and these go along: no more, no less.
  const args = { brief: { userText: 'gamma zebra' }, relatedSessionId: near, memories: [{ id: 'units', why: '做季报' }, { id: 'theirs' }] }, [button] = await show({ tool: 'steward_thread_new', args }); assert.deepEqual(button.confirmItems.filter(row => /给它记住/.test(row)), ['给它记住：units:季报的数字用千为单位 (做季报)']);
  const three = await press(button, { actTaint: ['steward_web_fetch'] }); assert.deepEqual([three.ok, three.memories], [true, { given: [{ id: 'units', says: 'units:季报的数字用千为单位' }] }]); assert.match(await sentWith('gamma zebra'), /季报的数字用千为单位 — 管家分的:做季报/);
  // Pressed without a button of his that says it, or after one of them was edited: no thread is opened, and it says so.
  const threads = async () => fs.readdirSync(app.paths.sessions).filter(name => name.endsWith('.json')).length, before = await threads(), eta = { brief: { userText: 'eta zebra' }, relatedSessionId: near, memories: [{ id: 'units' }] };
  const bare = await call('steward_thread_new', eta, { session: wanted('eta zebra'), userPressed: true, boundId: 'made-up' }); assert.equal(bare.error, 'memory_changed', JSON.stringify(bare));
  const [old] = await show({ tool: 'steward_thread_new', args: eta }); const edit = description => app.saveMemory({ id: 'units', scope: 'project', type: 'lesson', name: 'units', description, body: 'x' }, HERE); await edit('季报的数字用万为单位'); const late = await press(old); await edit('季报的数字用千为单位'); assert.equal(late.error, 'memory_changed', JSON.stringify(late)); assert.equal(await threads(), before);
  // The store cannot be read: the thread is opened, and the receipt says it.
  app.__eval('globalThis.__read = stewardReadMemoryStore; stewardReadMemoryStore = async () => { throw new Error("held"); }');
  let four; try { four = await open('delta zebra'); } finally { app.__eval('stewardReadMemoryStore = globalThis.__read'); } assert.deepEqual([four.got.memories.given, four.got.memories.skipped.map(row => row.reason)], [[], ['unreadable', 'unreadable', 'unreadable']]); assert.ok(four.got.memories.skipped[0].note);
});

test('a message to a thread that is there takes memories along: in this very turn, by the same rights, and never held up by them', async () => {
  const id = await thread(), say = (words, memories, more) => call('steward_thread_continue', { sessionId: id, message: words, memories }, more), units = { id: 'units', why: '做季报' };
  says = { asked: false, answered: true }; asked.length = 0; const no = await say('one yak', [units, { id: 'made-up' }]); assert.equal(no.ok, true, JSON.stringify(no)); assert.deepEqual([no.channel, no.memories.given], ['turn', []]);
  assert.deepEqual(no.memories.skipped.map(row => [row.id, row.reason]), [['made-up', 'not_found'], ['units', 'ask_first']]); assert.ok(no.memories.skipped.every(row => row.note)); assert.doesNotMatch(await sentWith('one yak'), /千为单位/); assert.deepEqual(await pins(id), []);
  assert.deepEqual([asked.length, asked[0].quote, asked[0].want.kind, asked[0].want.give.length], [1, undefined, 'memory', 1], 'asked once, by the whole message of the person'); await quiet(id);
  says = { asked: true, answered: true }; const yes = await say('two yak', [units]); assert.deepEqual([yes.ok, yes.memories.given.map(row => row.id), yes.memories.skipped], [true, ['units'], undefined]); assert.match(await sentWith('two yak'), /季报的数字用千为单位 — 管家分的:做季报/); assert.deepEqual(await pins(id), [['units', 'steward', '做季报']]); await quiet(id);
  const same = await say('three yak', [units]); assert.deepEqual(same.memories.skipped.map(row => row.reason), ['not_changed']); await quiet(id);
  const outside = await say('four yak', [{ id: 'colour' }], { actTaint: ['steward_web_fetch'] }); assert.deepEqual([outside.ok, outside.memories.given, outside.memories.skipped[0].reason], [true, [], 'read_from_outside']); await sentWith('four yak'); await quiet(id);
  const plain = await say('five yak'); assert.equal(plain.ok, true); assert.equal('memories' in plain, false); await quiet(id);
  // The message did not get there: what was just added for it goes again, and nothing else does.
  for (const how of ['async () => ({ ok: false, error: "relay_failed" })', 'async () => { throw new Error("held"); }']) {
    app.__eval('globalThis.__relay = StewardHooks.relayDeliver; StewardHooks.relayDeliver = ' + how);
    try { const lost = await pressed('steward_thread_continue', { sessionId: id, message: 'six yak', memories: [{ id: 'colour' }] }).catch(error => ({ ok: false, thrown: error.message })); assert.equal(lost.ok, false); if (lost.memories) assert.deepEqual(lost.memories.skipped.map(row => row.reason), ['not_delivered']); } finally { app.__eval('StewardHooks.relayDeliver = globalThis.__relay'); }
    assert.deepEqual((await pins(id)).map(row => row[0]), ['units']);
  }
  // Into a turn that runs: it has them from the next turn on, and they are stored all the same.
  app.__eval('StewardHooks.relayDeliver = async at => await at.beforeSteer() || ({ ok: true, channel: "steer" })'); try { const into = await pressed('steward_thread_continue', { sessionId: id, message: 'seven yak', memories: [{ id: 'colour' }] }); assert.deepEqual([into.channel, into.memories.given.map(row => row.id)], ['steer', ['colour']]); } finally { app.__eval('StewardHooks.relayDeliver = globalThis.__relay'); }
  assert.deepEqual((await pins(id)).map(row => row[0]), ['units', 'colour']);
});

test('a button that changes the memories of a thread says which ones, in the words of the store, and not what the model calls it', async () => {
  const id = await thread();
  const [set] = await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, give: [{ id: SMEM(1), why: '他爱看结论' }, { id: SMEM(3) }] } });
  assert.deepEqual([set.label, set.named, set.confirm], ['改这条线程的记忆', true, undefined]); assert.deepEqual(set.confirmFields, [{ labelKey: 'stewardShell.acts.memoryField.give', label: '给它记住', value: '用户看季报先看结论 (他爱看结论)' }]); assert.deepEqual(set.confirmItems, ['给它记住：用户看季报先看结论 (他爱看结论)']);
  assert.equal((await pressed('steward_thread_memory_set', { sessionId: id, give: [{ id: 'units' }] })).ok, true); const [take] = await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, take: ['units'] } }); assert.match(take.confirmItems.join(), /^不再给它：units:季报的数字用千为单位$/);
  for (const args of [{ sessionId: id, give: [{ id: 'units' }] }, { sessionId: id, give: [{ id: 'made-up' }] }, { sessionId: 'sess_nope', give: [{ id: 'units' }] }, { sessionId: id }]) assert.deepEqual(await show({ tool: 'steward_thread_memory_set', args }), [], 'nothing would happen: no button ' + JSON.stringify(args));
  const [go] = await show({ tool: 'steward_thread_continue', args: { sessionId: id, message: '接着做', memories: [{ id: 'colour' }] } }); assert.deepEqual([go.label, go.confirmItems], ['好的', ['给它记住：colour:页面用蓝色']]);
  const [none] = await show({ tool: 'steward_thread_continue', args: { sessionId: id, message: '接着做', memories: [{ id: 'made-up' }] } }); assert.deepEqual([none.confirmItems, none.args], [undefined, { sessionId: id, message: '接着做' }], 'what the button cannot show does not go along');
  const [bare] = await show({ tool: 'steward_thread_continue', args: { sessionId: id, message: '接着做' } }); assert.equal(bare.confirmItems, undefined);
  // A button that the model calls one thread and that would change another.
  const other = await thread(); assert.deepEqual(await show({ tool: 'steward_thread_memory_set', sessionId: other, args: { sessionId: id, give: [{ id: 'colour' }] } }), []);
  // After he has read something from outside the button says so.
  const [warned] = await app.stewardReplaceDeadDecideActs([{ label: '好的', kind: 'tool', tool: 'steward_thread_memory_set', args: { sessionId: id, give: [{ id: 'colour' }] } }], { id: 'steward', kind: 'steward', turnSeq: 5, messages: [{ role: 'assistant', content: 'b', turnSeq: 4, steward: { taintedBy: ['steward_web_fetch'] } }, { role: 'user', content: 'x', turnSeq: 5 }] }, await app.readConfig());
  assert.deepEqual(warned.confirmFields.map(row => [row.labelKey, row.valueKey]), [['stewardShell.acts.memoryField.give', undefined], ['stewardShell.acts.memoryField.outside', 'stewardShell.acts.memoryOutside']]);
});

test('the button does what it showed or nothing: a note that was edited, written anew or deleted, another change of the thread, other arguments, a made-up mark', async () => {
  const note = (id, description) => app.saveMemory({ id, scope: 'project', type: 'lesson', name: id, description, body: 'x' }, HERE), id = await thread(); for (const one of ['n1', 'n2', 'n3', 'n4']) assert.equal((await note(one, 'first words of ' + one)).ok, true);
  const button = async args => (await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, ...args } }))[0], refused = async (act, with_, why) => { const got = await press(act, with_); assert.deepEqual([got.ok, got.error], [false, 'memory_changed'], why + ' ' + JSON.stringify(got)); };
  const edited = await button({ give: [{ id: 'n1' }, { id: 'n2' }] }); assert.equal((await note('n2', 'quite other words')).ok, true); await refused(edited, {}, 'edited'); assert.deepEqual(await pins(id), [], 'not the other one either');
  const gone = await button({ give: [{ id: 'n3' }] }); assert.equal((await app.deleteMemory('n3', 'project', HERE)).ok, true); await refused(gone, {}, 'deleted'); await new Promise(done => setTimeout(done, 5)); assert.equal((await note('n3', 'first words of n3')).ok, true); await refused(gone, {}, 'written anew with the same words');
  const first = await button({ give: [{ id: 'n1' }] }), second = await button({ give: [{ id: 'n4' }] }); await byPerson(id, [{ act: 'take', entry: { id: 'n4', scope: 'project', projectKey: app.projectKeyForCwd(HERE) } }]); await refused(first, {}, 'the person has changed the thread meanwhile'); await refused(second, {}, 'and this one he has taken away');
  const fine = await button({ give: [{ id: 'n1' }] }); await refused({ ...fine, args: { ...fine.args, give: [{ id: 'n2' }] } }, { session: { id: 'steward', kind: 'steward', providerHistory: [], messages: [{ role: 'assistant', content: 'x', steward: { acts: [fine] } }], turnSeq: ++seq } }, 'other arguments than those of the button'); await refused(fine, { boundId: 'made-up' }, 'a mark that no button has'); await refused(fine, { boundId: undefined }, 'no mark');
  const done = await press(fine); assert.equal(done.ok, true, JSON.stringify(done)); assert.deepEqual((await pins(id)).map(row => row[0]), ['n1']); await refused(fine, {}, 'pressed twice');
  const changed = await button({ take: ['n1'] }); assert.equal((await note('n1', 'other words by now')).ok, true); await refused(changed, {}, 'what is taken back is not what it showed'); assert.deepEqual((await pins(id)).map(row => row[0]), ['n1']);
  const back = await button({ take: ['n1'] }); assert.equal((await press(back)).ok, true); assert.deepEqual(await pins(id), []);
  // The same for a button that sends a message: nothing is sent.
  const [say] = await show({ tool: 'steward_thread_continue', args: { sessionId: id, message: 'omega yak', memories: [{ id: 'n1' }] } }); assert.ok(say.bound); await note('n1', 'and others again'); await refused(say, {}, 'a message with a memory'); assert.equal(fake.requests.some(body => JSON.stringify(body.messages || '').includes('omega yak')), false);
});

test('a button whose message has to wait: if the memories change in that time nothing is sent, opened or given; the same when a turn that runs is to hear it', async () => {
  const id = await thread(), entry = { id: 'colour', scope: 'project', projectKey: app.projectKeyForCwd(HERE) }, files = () => fs.readdirSync(app.paths.sessions).filter(name => name.endsWith('.json')).length; await level('usual');
  const waits = async (words, way) => { const [act] = await show({ tool: 'steward_thread_continue', args: { sessionId: id, message: words, memories: [{ id: 'units' }] } }); globalThis.__meanwhile = () => byPerson(id, [{ act: 'take', entry }]); app.__eval('globalThis.__relay = StewardHooks.relayDeliver; StewardHooks.relayDeliver = async at => { await globalThis.__meanwhile(); ' + way + ' }'); try { return await press(act); } finally { app.__eval('StewardHooks.relayDeliver = globalThis.__relay'); await byPerson(id, [{ act: 'allow', entry }]); } };
  for (const [words, way] of [['tau yak', 'return at.launch();'], ['upsilon yak', 'return await at.beforeSteer() || { ok: true, channel: "steer" };'], ['phi yak', 'return await at.answerGuard({ channel: "answer", questionId: "q", questions: [] }) || { ok: true, channel: "answer" };']]) { const got = await waits(words, way); assert.deepEqual([words, got.ok, got.error], [words, false, 'memory_changed'], JSON.stringify(got)); assert.deepEqual(got.memories.given, []); }
  await quiet(id); assert.deepEqual(await pins(id), []); assert.equal(fake.requests.some(body => /(?:tau|upsilon|phi) yak/.test(JSON.stringify(body.messages || ''))), false);
  // A thread is not opened either, if a note changes while everything is made ready for it.
  const [open] = await show({ tool: 'steward_thread_new', args: { brief: { userText: 'chi yak' }, relatedSessionId: id, memories: [{ id: 'units' }] } }), before = files(); globalThis.__meanwhile = () => app.saveMemory({ id: 'units', scope: 'project', type: 'lesson', name: 'units', description: '季报的数字用亿为单位', body: 'x' }, HERE);
  app.__eval('globalThis.__ready = stewardThreadResources; stewardThreadResources = async (...args) => { await globalThis.__meanwhile(); return globalThis.__ready(...args); }'); try { const got = await press(open); assert.deepEqual([got.ok, got.error, files()], [false, 'memory_changed', before]); } finally { app.__eval('stewardThreadResources = globalThis.__ready'); }
  // And at the last look, when the thread is being put together or the message is about to go: no thread, no message.
  const hooks = app.__eval('ThreadMemoryHooks'), created = [], stop = app.__eval('RUYI_EVENTS').subscribe((name, data) => { if (name === 'thread.created') created.push(data.sessionId); }); let words = 0; const edit = () => app.saveMemory({ id: 'units', scope: 'project', type: 'lesson', name: 'units', description: '季报的数字用第' + ++words + '种单位', body: 'x' }, HERE);
  for (const [hook, tool, args] of [['forNewThread', 'steward_thread_new', { brief: { userText: 'psi yak' }, relatedSessionId: id, memories: [{ id: 'units' }] }], ['withMessage', 'steward_thread_continue', { sessionId: id, message: 'omega yak', memories: [{ id: 'units' }] }]]) {
    const [act] = await show({ tool, args }), there = files(), real = hooks[hook]; hooks[hook] = async (...given) => { await edit(); return real(...given); }; try { const got = await press(act); assert.deepEqual([tool, got.ok, got.error, files()], [tool, false, 'memory_changed', there], JSON.stringify(got)); } finally { hooks[hook] = real; }
  }
  // While something else of the thread is being written, and while the last answers for a new one come in.
  { const [act] = await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, give: [{ id: 'units' }] } }); globalThis.__meanwhile = edit; app.__eval('globalThis.__head = changeSessionHead; changeSessionHead = async (...args) => { const one = globalThis.__meanwhile; globalThis.__meanwhile = null; if (one) await one(); return globalThis.__head(...args); }'); try { const got = await press(act); assert.deepEqual([got.ok, got.error], [false, 'memory_changed'], JSON.stringify(got)); } finally { app.__eval('changeSessionHead = globalThis.__head'); } }
  { const [act] = await show({ tool: 'steward_thread_new', args: { brief: { userText: 'chi yak' }, relatedSessionId: id, memories: [{ id: 'units' }] } }), there = files(), real = hooks.forNewThread; globalThis.__meanwhile = null; app.__eval('globalThis.__knows = stewardKnowsFor; stewardKnowsFor = async (...args) => { const one = globalThis.__meanwhile; globalThis.__meanwhile = null; if (one) await one(); return globalThis.__knows(...args); }'); hooks.forNewThread = (...given) => { globalThis.__meanwhile = edit; return real(...given); };
    try { const got = await press(act); assert.deepEqual([got.ok, got.error, files()], [false, 'memory_changed', there], JSON.stringify(got)); } finally { hooks.forNewThread = real; app.__eval('stewardKnowsFor = globalThis.__knows'); } }
  stop?.(); await quiet(id); assert.deepEqual([created, await pins(id)], [[], []]); assert.equal(fake.requests.some(body => /(?:psi|omega) yak/.test(JSON.stringify(body.messages || ''))), false);
  // Other words of the same length, and the file says the same time.
  const note = (await app.loadMemoryRegistry(HERE)).find(row => row.id === 'units'), at = new Date('2026-05-05T00:00:00.000Z'); fs.utimesSync(note.file, at, at); const [set] = await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, give: [{ id: 'units' }] } }); const was = fs.readFileSync(note.file, 'utf8'); fs.writeFileSync(note.file, was.replaceAll(note.description, note.description.replace(/\d/, '9'))); assert.notEqual(fs.readFileSync(note.file, 'utf8'), was); assert.equal(fs.statSync(note.file).size, Buffer.byteLength(was)); fs.utimesSync(note.file, at, at);
  const same = await press(set); assert.deepEqual([same.ok, same.error], [false, 'memory_changed'], JSON.stringify(same)); assert.equal((await app.saveMemory({ id: 'units', scope: 'project', type: 'lesson', name: 'units', description: '季报的数字用千为单位', body: 'x' }, HERE)).ok, true);
});

test('he takes back by the id that he is shown, also when the note has got a new one since; of a list that is too long each one is named', async () => {
  const id = await thread(), colour = (await app.loadMemoryRegistry(HERE)).find(row => row.id === 'colour'), hooks = app.__eval('ThreadMemoryHooks'), real = hooks.idsSince; await level('free');
  await app.mutateSession(id, live => { live.memoryPins = [{ id: 'paint', scope: 'project', projectKey: app.projectKeyForCwd(HERE), born: colour.createdAt, by: 'steward', why: '', at: '' }]; }, { saveOpts: { threadMemory: true } });
  hooks.idsSince = (one, key) => (one === 'paint' ? ['paint', 'colour'] : real(one, key)); try { assert.deepEqual((await call('steward_thread_memories', { sessionId: id })).given.map(row => row.id), ['colour']); const got = await call('steward_thread_memory_set', { sessionId: id, take: ['colour'] }); assert.equal(got.ok, true, JSON.stringify(got)); assert.deepEqual(await pins(id), []); } finally { hooks.idsSince = real; }
  // Two of his have had that id, one after the other: it means the one that has it now. The first one was given in a folder whose project has become one with this one.
  const units = (await app.loadMemoryRegistry(HERE)).find(row => row.id === 'units'), before = 'f'.repeat(16), belongs = hooks.storedFor, mine = (born, projectKey = app.projectKeyForCwd(HERE)) => ({ id: 'units', scope: 'project', projectKey, born, by: 'steward', why: '', at: '' }); await app.mutateSession(id, live => { live.memoryPins = [mine(colour.createdAt, before), mine(units.createdAt)]; }, { saveOpts: { threadMemory: true } });
  hooks.idsSince = (one, key) => (one === 'units' && key === before ? ['units', 'colour'] : real(one, key)); hooks.storedFor = (key, home) => key === before || belongs(key, home); try { assert.deepEqual((await call('steward_thread_memories', { sessionId: id })).given.map(row => row.id), ['colour', 'units']); assert.equal((await call('steward_thread_memory_set', { sessionId: id, take: ['units'] })).ok, true); assert.deepEqual((await app.loadSession(id)).memoryPins.map(row => row.born), [colour.createdAt]); } finally { hooks.idsSince = real; hooks.storedFor = belongs; }
  const many = Array.from({ length: 230 }, (_, i) => ({ id: 'n' + i })), sent = await call('steward_thread_continue', { sessionId: id, message: 'rho yak', memories: many }); assert.deepEqual([sent.ok, sent.memories.given, sent.memories.skipped.map(row => row.id)], [true, [], many.map(row => row.id)]); await quiet(id); await level('usual');
});

test('he takes back one of two that had the same id one after the other: the name means the one that is there, and the one that is gone only when nothing else is called so; with its place before it a name means the note that stands there', async () => {
  const id = await thread(), note = async (scope = 'project') => (await app.loadMemoryRegistry(HERE)).find(row => row.id === 'serial' && row.scope === scope), save = async description => { await new Promise(done => setTimeout(done, 5)); assert.equal((await app.saveMemory({ id: 'serial', scope: 'project', type: 'lesson', name: 'serial', description, body: 'x' }, HERE)).ok, true); return note(); }, key = app.projectKeyForCwd(HERE); await level('free');
  const born = async () => ((await app.loadSession(id)).memoryPins || []).map(row => row.born), take = name => call('steward_thread_memory_set', { sessionId: id, take: [name] }), give = () => call('steward_thread_memory_set', { sessionId: id, give: [{ id: 'serial' }] });
  const first = await save('one'); assert.equal((await give()).ok, true); await app.deleteMemory('serial', 'project', HERE); const second = await save('two'); assert.equal((await give()).ok, true); assert.deepEqual(await born(), [first.createdAt, second.createdAt]);
  let got = await take('project:serial'); assert.deepEqual([got.ok, await born()], [true, [first.createdAt]], JSON.stringify(got)); got = await take('serial'); assert.deepEqual([got.skipped?.[0].reason, await born()], ['not_pinned', [first.createdAt]], JSON.stringify(got));
  await app.deleteMemory('serial', 'project', HERE); assert.equal((await take('serial')).ok, true); assert.deepEqual(await born(), []); const last = await save('two again');
  // His goes to all projects, and another note is written at its place, which he has not given.
  assert.equal((await give()).ok, true); const moved = await app.__eval('moveMemoryScope')({ id: 'serial', scope: 'global', type: 'lesson', name: 'serial', description: 'two', body: 'x' }, 'project', HERE); assert.equal(moved.ok, true, JSON.stringify(moved)); await save('three');
  const no = await take('project:serial'); assert.deepEqual([no.error, no.skipped?.[0].reason, await born()], ['not_changed', 'not_pinned', [last.createdAt]], JSON.stringify(no)); assert.equal((await take('global:serial')).ok, true); assert.deepEqual(await born(), [], key); for (const scope of ['project', 'global']) await app.deleteMemory('serial', scope, HERE); await level('usual');
});

test('the note that he gave is gone and another one has its name: to take that one back does nothing; once nothing else is called so, the old one goes, and the button for it holds', async () => {
  const id = await thread(), save = async description => { await new Promise(done => setTimeout(done, 5)); assert.equal((await app.saveMemory({ id: 'reused', scope: 'project', type: 'lesson', name: 'reused', description, body: 'x' }, HERE)).ok, true); return (await app.loadMemoryRegistry(HERE)).find(row => row.id === 'reused'); }, rows = async () => ((await app.loadSession(id)).memoryPins || []).map(row => [row.by, row.born]); await level('free');
  const first = await save('one'); assert.equal((await call('steward_thread_memory_set', { sessionId: id, give: [{ id: 'reused' }] })).ok, true); const [old] = await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, take: ['reused'] } }); await app.deleteMemory('reused', 'project', HERE); const gone = await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, take: ['project:reused'] } }); assert.deepEqual([gone.length, gone[0].confirmFields[0].value], [1, 'project:reused'], 'it has no words any more');
  const second = await save('two'); for (const name of ['reused', 'project:reused']) { const no = await call('steward_thread_memory_set', { sessionId: id, take: [name] }); assert.deepEqual([no.error, no.skipped?.[0].reason], ['not_changed', 'not_pinned'], JSON.stringify(no)); assert.deepEqual(await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, take: [name] } }), []); }
  for (const act of [old, gone[0]]) assert.equal((await press(act)).error, 'memory_changed', 'there is another one of that name now');
  await byPerson(id, [{ act: 'give', entry: { id: 'reused', scope: 'project', born: second.createdAt } }]); const his = await call('steward_thread_memory_set', { sessionId: id, take: ['reused'] }); assert.equal(his.skipped?.[0].reason, 'pinned_by_person', JSON.stringify(his)); assert.deepEqual(await rows(), [['steward', first.createdAt], ['person', second.createdAt]]);
  await app.deleteMemory('reused', 'project', HERE); const done = await press(gone[0]); assert.equal(done.error, 'memory_changed', 'the thread has another one since'); const again = await pressed('steward_thread_memory_set', { sessionId: id, take: ['project:reused'] }); assert.equal(again.ok, true, JSON.stringify(again)); assert.deepEqual(await rows(), [['person', second.createdAt]]); await level('usual');
});

test('two notes that read the same: the button says which of them it means, and names each one that does not go', async () => {
  const id = await thread(), id2 = await thread(); for (const scope of ['global', 'project']) assert.equal((await app.saveMemory({ id: 'policy', scope, type: 'lesson', name: 'policy', description: '怎么写', body: scope }, HERE)).ok, true);
  const fields = async args => (await show({ tool: 'steward_thread_memory_set', args }))[0].confirmFields.map(row => [row.labelKey.split('.').at(-1), row.value]);
  for (const scope of ['global', 'project']) assert.deepEqual(await fields({ sessionId: id, give: [{ id: scope + ':policy' }] }), [['give', `policy:怎么写 [${scope}:policy]`]]);
  assert.deepEqual((await fields({ sessionId: id, give: [{ id: 'policy' }, { id: 'units' }] })).sort(), [['give', 'units:季报的数字用千为单位'], ['leftOut', 'policy:怎么写 [global:policy]'], ['leftOut', 'policy:怎么写 [project:policy]']]);
  const got = await pressed('steward_thread_memory_set', { sessionId: id2, give: [{ id: 'global:policy' }] }); assert.equal(got.ok, true, JSON.stringify(got)); assert.deepEqual((await app.loadSession(id2)).memoryPins.map(row => row.scope), ['global']); for (const scope of ['global', 'project']) await app.deleteMemory('policy', scope, HERE);
});

test('a button to take back one whose note got another id when two projects were put together holds as long as nothing changes', async () => {
  const [a, b] = ['left', 'right'].map(name => { const made = path.join(root, name); fs.mkdirSync(made); return made; }), id = (await app.createSession({ title: 'joined', cwd: a })).id, save = async (cwd, description) => { await new Promise(done => setTimeout(done, 5)); assert.equal((await app.saveMemory({ id: 'units', scope: 'project', type: 'lesson', name: 'units', description, body: description }, cwd)).ok, true); }; await level('free'); await save(a, 'metric'); await save(b, 'imperial');
  assert.equal((await call('steward_thread_memory_set', { sessionId: id, give: [{ id: 'units' }] })).ok, true); const merged = await app.__eval('changeMemoryFolder')(a, { action: 'merge', project: app.projectKeyForCwd(b) }); assert.equal(merged.ok, true, JSON.stringify(merged)); assert.equal((await call('steward_thread_memory_set', { sessionId: id, give: [{ id: 'units' }] })).ok, true);
  const seen = (await call('steward_thread_memories', { sessionId: id })).given, one = seen.find(row => /metric/.test(row.says)); assert.deepEqual([seen.length, one.id === 'units'], [2, false]); await level('usual'); const got = await pressed('steward_thread_memory_set', { sessionId: id, take: [one.id] }); assert.equal(got.ok, true, JSON.stringify(got));
  assert.deepEqual((await call('steward_thread_memories', { sessionId: id })).given.map(row => [row.id, /imperial/.test(row.says)]), [['units', true]]);
});

test('whether he may give a thread memories is said in one place, the table of rights: for the tool, with a message and with a new thread', async () => {
  const id = await thread(); await level('free'); app.__eval('globalThis.__right = stewardRight; stewardRight = (act, ...rest) => (act === "memory" ? globalThis.__word : globalThis.__right(act, ...rest))'); const g = app.__eval('globalThis');
  try { for (const [word, want] of [['ask', ['propose_required', 'ask_first', 'ask_first']], ['do', ['do', 'do', 'do']]]) {
    g.__word = word; const words = 'table ' + word + ' ' + (++seq), fresh = await thread(), set = await call('steward_thread_memory_set', { sessionId: fresh, give: [{ id: 'units' }] }), along = await call('steward_thread_continue', { sessionId: fresh, message: words, memories: [{ id: 'colour' }] }), opens = await call('steward_thread_new', { brief: { userText: 'new ' + words }, relatedSessionId: id, memories: [{ id: 'units' }] }, { session: wanted('new ' + words) });
    assert.deepEqual([set.ok ? 'do' : set.error, ...[along, opens].map(got => (got.memories?.given.length ? 'do' : got.memories?.skipped[0].reason || JSON.stringify(got)))], want, word); await quiet(fresh); await quiet(opens.sessionId);
  } } finally { app.__eval('stewardRight = globalThis.__right'); } await level('usual');
});

test('at "free", once a thread has told him something from outside, the rules of "usual" hold: what the person asks for is done, nothing else; and the last look counts', async () => {
  const hears = with_ => { const at = ctx(with_); app.stewardMarkTurnReadThreads(at, 'outside'); return at; }, set = async (at, more = {}) => { const id = await thread(), done = await app.toolCall('steward_thread_memory_set', { sessionId: id, give: [{ id: 'units' }], ...more }, at); return done.ok ? 'do' : done.reason || done.error; };
  await level('free'); try { says = { asked: true, answered: true }; assert.equal(await set(ctx()), 'do'); const count = asked.length; assert.equal(await set(hears(), { userQuote: '给它季报的单位' }), 'do'); assert.equal(asked.length, count + 1, 'the person was asked for in the message');
    says = { asked: false, answered: true }; assert.equal(await set(hears()), 'confirm_required'); assert.equal(await set(hears({ trigger: 'inbox' })), 'confirm_required', 'not while the person is away'); assert.equal(await set(ctx()), 'do', 'without it he does it');
    // The person takes his rights back while the thread is looked up: the last look sees it.
    app.__eval('globalThis.__needs = stewardMemoryNeedsPerson; stewardMemoryNeedsPerson = async (...args) => { const out = await globalThis.__needs(...args); await globalThis.__then?.(); return out; }'); const g = app.__eval('globalThis'); g.__then = async () => { g.__then = null; await level('careful'); };
    try { assert.equal(await set(ctx()), 'changed_meanwhile'); } finally { app.__eval('stewardMemoryNeedsPerson = globalThis.__needs'); } } finally { await level('usual'); says = { asked: false, answered: true }; }
});

test('a button names what he asked for and what does not go; an argument that nobody knows makes it none; what the inbox brought from outside is said on it', async () => {
  const id = await thread(), args = { sessionId: id, give: [{ id: 'units' }, { id: 'colour' }, { id: 'theirs' }, { id: 'made-up' }] }; await byPerson(id, [{ act: 'take', entry: { id: 'colour', scope: 'project', projectKey: app.projectKeyForCwd(HERE) } }]);
  const [set] = await show({ tool: 'steward_thread_memory_set', args }); assert.deepEqual(set.confirmFields.map(row => [row.labelKey, row.value]), [['stewardShell.acts.memoryField.give', 'units:季报的数字用千为单位'], ['stewardShell.acts.memoryField.leftOut', 'colour:页面用蓝色']], 'not a word of what is not his to see');
  const [go] = await show({ tool: 'steward_thread_continue', args: { sessionId: id, message: 'm', memories: [{ id: 'colour' }] } }); assert.deepEqual([go.args.memories, go.confirmItems], [undefined, ['不在内：colour:页面用蓝色']]);
  const extra = { sessionId: id, message: 'psi yak', memories: [{ id: 'units' }], drop: ['colour'] }; assert.deepEqual(await show({ tool: 'steward_thread_continue', args: extra }), []); says = { asked: true, answered: true }; const sent = await call('steward_thread_continue', extra); assert.deepEqual([sent.ok, sent.memories.given, sent.memories.skipped[0].reason], [true, [], 'unknown_argument'], JSON.stringify(sent)); await quiet(id);
  const hooks = app.__eval('StewardHooks'), real = hooks.currentTurnContext; hooks.currentTurnContext = () => ({ trigger: 'inbox', heard: true });
  try { const made = trigger => app.stewardReplaceDeadDecideActs([{ label: '好的', kind: 'tool', tool: 'steward_thread_memory_set', args: { sessionId: id, give: [{ id: 'units' }] } }], { id: 'steward', kind: 'steward', turnSeq: 9 }, { stewardRightsV1: 'free', stewardEnabledV1: true, defaultWorkspace: HERE }, undefined, trigger); assert.ok((await made('inbox'))[0].confirmFields.some(row => row.labelKey.endsWith('.outside'))); assert.ok(!(await made('user'))[0].confirmFields.some(row => row.labelKey.endsWith('.outside'))); } finally { hooks.currentTurnContext = real; }
});

test('the same id in both places: he takes back his own, not the one of the person; several changes are one write', async () => {
  const id = await thread(); for (const scope of ['global', 'project']) assert.equal((await app.saveMemory({ id: 'twin', scope, type: 'lesson', name: 'twin', description: scope, body: 'x' }, HERE)).ok, true);
  await byPerson(id, [{ act: 'give', entry: { id: 'twin', scope: 'global' } }]); const heard = [], stop = app.RUYI_EVENTS.subscribe((name, data) => { if (name === 'thread.memory' && data.sessionId === id) heard.push(name); });
  // By the id alone nobody knows which of the two he means: he is told how each one is called, and the button says what does not go.
  const unsure = { sessionId: id, give: [{ id: 'twin' }] }; says = { asked: true, answered: true }; const not = await call('steward_thread_memory_set', { ...unsure, userQuote: 'x' }); assert.equal(not.error, 'not_changed'); assert.deepEqual([not.skipped[0].reason, not.skipped[0].choose.map(row => row.id).sort()], ['two_of_that_id', ['global:twin', 'project:twin']]); assert.match(JSON.stringify(not.skipped[0].choose), /twin:global[^]*twin:project|twin:project[^]*twin:global/);
  const [shown] = await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, give: [{ id: 'twin' }, { id: 'units' }] } }); assert.deepEqual(shown.confirmFields.map(row => [row.labelKey.split('.').at(-1), row.value]).slice(0, 3).map(row => row[0]), ['give', 'leftOut', 'leftOut']);
  const [mended] = await show({ tool: 'steward_thread_memory_set', args: { sessionId: id, give: [{ id: 'twin' }, { id: 'project:twin' }] } }); assert.deepEqual(mended.confirmFields.map(row => [row.labelKey.split('.').at(-1), /twin:(\w+)/.exec(row.value)?.[1]]), [['give', 'project'], ['leftOut', 'global']], 'none is in both');
  // His own one has moved to all projects, and another one has its id in the project by now.
  const gone = await thread(); assert.equal((await app.saveMemory({ id: 'roam', scope: 'project', type: 'lesson', name: 'roam', description: 'the first', body: 'x' }, HERE)).ok, true); const first = (await app.loadMemoryRegistry(HERE)).find(row => row.id === 'roam'); await app.mutateSession(gone, live => { live.memoryPins = [{ id: 'roam', scope: 'project', projectKey: app.projectKeyForCwd(HERE), born: first.createdAt, by: 'steward', why: '', at: '' }]; }, { saveOpts: { threadMemory: true } });
  assert.equal((await app.__eval('moveMemoryScope')({ id: 'roam', scope: 'global', type: 'lesson', name: 'roam', description: 'the first', body: 'x' }, 'project', HERE)).ok, true); await new Promise(done => setTimeout(done, 5)); assert.equal((await app.saveMemory({ id: 'roam', scope: 'project', type: 'lesson', name: 'roam', description: 'the second', body: 'x' }, HERE)).ok, true);
  const [both_] = await show({ tool: 'steward_thread_memory_set', args: { sessionId: gone, give: [{ id: 'roam' }], take: ['global:roam'] } }); assert.deepEqual(both_.confirmFields.map(row => [row.labelKey.split('.').at(-1), /the first|the second/.exec(row.value)?.[0]]), [['take', 'the first'], ['leftOut', 'the second']]); for (const scope of ['global', 'project']) await app.deleteMemory('roam', scope, HERE);
  // The one that was given is deleted, and another one has its id: he finds that one.
  const anew = await thread(); for (const [text, next] of [['the old one', true], ['zebra stripes', false]]) { assert.equal((await app.saveMemory({ id: 'later', scope: 'project', type: 'lesson', name: 'later', description: text, body: 'x' }, HERE)).ok, true); if (next) { await byPerson(anew, [{ act: 'give', entry: { id: 'later', scope: 'project', born: (await app.loadMemoryRegistry(HERE)).find(row => row.id === 'later').createdAt } }]); await app.deleteMemory('later', 'project', HERE); await new Promise(done => setTimeout(done, 5)); } }
  assert.deepEqual((await call('steward_thread_memories', { sessionId: anew, query: 'zebra' })).candidates.map(row => row.id), ['later']); await app.deleteMemory('later', 'project', HERE);
  const other = await thread(), seen = await call('steward_thread_memories', { sessionId: other, query: 'global' }); assert.deepEqual(seen.candidates.map(row => [row.id, row.says]), [['global:twin', 'twin:global']]); const one = await pressed('steward_thread_memory_set', { sessionId: other, give: [{ id: seen.candidates[0].id }] }); assert.deepEqual(one.given.map(row => row.says), ['twin:global'], 'the one that was found');
  assert.deepEqual((await app.loadSession(other)).memoryPins.map(row => [row.id, row.scope]), [['twin', 'global']]); await call('steward_thread_memory_set', { sessionId: other, give: [{ id: 'project:twin' }], userQuote: 'x' }); const both = await call('steward_thread_memory_set', { sessionId: other, take: ['twin'], userQuote: 'x' });
  assert.deepEqual([both.error, both.skipped[0].reason], ['not_changed', 'two_of_that_id'], 'both are his'); const took = await pressed('steward_thread_memory_set', { sessionId: other, take: ['global:twin'] }); assert.equal(took.ok, true, JSON.stringify(took)); assert.deepEqual((await app.loadSession(other)).memoryPins.map(row => [row.id, row.scope]), [['twin', 'project']]);
  const gave = await pressed('steward_thread_memory_set', { sessionId: id, give: [{ id: 'project:twin' }, { id: 'units' }, { id: SMEM(1) }] }); assert.equal(gave.given.length, 3); assert.equal(heard.length, 1); if (typeof stop === 'function') stop();
  const back = await pressed('steward_thread_memory_set', { sessionId: id, take: ['twin'] }); assert.deepEqual([back.ok, back.takenBack?.length], [true, 1], JSON.stringify(back));
  assert.deepEqual((await app.loadSession(id)).memoryPins.map(row => [row.id, row.scope, row.by]), [['twin', 'global', 'person'], ['units', 'project', 'steward'], [SMEM(1), 'steward', 'steward']]);
});
