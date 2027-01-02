'use strict';
// 4.0: which memories a thread is given for sure (00e rules, 13k1 view and entries of the steward, 06d what the next turn has).
// Real functions, a data folder of its own, real notes on this disk. What reaches the services is in thread-memory-given.e2e.js.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-pins-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const NAMES = ['paths', 'RUNTIME', 'handleApi', 'flushWorkbenchLogs', 'saveMemory', 'projectKeyForCwd', 'memoryExclusionSet', 'resolveMemoryPreflight', 'buildMemoryTurnSection', 'normalizeSession', 'changeThreadMemory',
  'writeAgentInstructionEntries', 'changeMemoryFolder', 'threadMemoryOwnKey', 'threadMemoryGate', 'threadMemoryGiven', 'threadMemoryLibrary', 'threadMemoryTaken', 'threadMemoryWithdrawn', 'threadMemoryRev', 'applyThreadMemory', 'cleanThreadMemory', 'MEMORY_FIXED_SELECTION_HARD_MAX', 'THREAD_MEMORY_LIST_MAX', 'saveSession', 'openThread', 'threadMemoryView', 'storeThreadMemories', 'loadMemoryRegistry', 'moveMemoryScope', 'deleteMemory', 'proposeMemoryRelation', 'confirmMemoryRelation',
  'buildMemoryConflictMap', 'memoryProjectDir', 'activeChildren', 'readSessionRouteHead', 'renderGivenMemories', 'stewardMutateMemory', 'createSession', 'loadSession', 'mutateSession', 'getPromptPack', 'RUYI_EVENTS'];
const app = require('../lib/server-internals').loadServerInternals(NAMES, { withEval: true });
fs.mkdirSync(app.paths.logs, { recursive: true });
const CONFIG = { configSchema: 7, externalMcpServers: [], desktopMcp: { enabled: false }, stewardEnabledV1: true, defaultWorkspace: root, activeProvider: 'fake', providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'fake' }] };
fs.writeFileSync(app.paths.config, JSON.stringify(CONFIG));
runner.before(() => app.__eval('readConfig')());   // as at the start of the app: the first reading of it settles what may be sent
runner.after(async () => { await app.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const test = (name, body) => runner.test(name, { timeout: 60000 }, body);

let round = 0;
const folder = () => { const made = path.join(root, 'p' + (++round)); fs.mkdirSync(made); return made; };
const save = async (cwd, id, more = {}) => { const answer = await app.saveMemory({ id, scope: 'project', type: 'lesson', name: 'Name ' + id, description: 'says ' + id, body: 'Text ' + id, ...more }, cwd); assert.equal(answer.ok, true, JSON.stringify(answer)); };
const SMEM = n => 'smem_' + String(n).padStart(16, '0');
const knows = rows => app.stewardMutateMemory(store => { const at = new Date().toISOString(); store.entries = rows.map(row => ({ kind: 'preference', confidence: 0.6, sourceSessionId: '', sourceSeq: 0, createdAt: at, updatedAt: at, lastUsedAt: '', useCount: 0, state: 'active', mergedFrom: [], expiresAt: '', scope: '', ...row })); return { persist: true, result: true }; });
const pin = (id, by = 'steward', more = {}) => ({ id, scope: 'project', by, why: '', at: '', ...more });
const next = async (session, cwd, says = 'something else entirely', config = CONFIG) => { const got = await app.resolveMemoryPreflight(session, cwd, says, undefined, config); return { ...got, ids: got.entries.map(row => row.id), text: app.buildMemoryTurnSection(got.entries, 'openai', config, null, got.status) }; };

const HERE = 'a'.repeat(16), lib = (notes, sealed = []) => app.threadMemoryLibrary(Object.assign(notes.map(row => ({ scope: 'project', ...row })), { sealed }), HERE), NONE = lib([]);
// As the page and the steward store one change: { ok, unchanged? } or the reason.
const store = async (id, change, cwd, withRev = false) => { const done = await app.storeThreadMemories(id, [change], cwd, await app.loadMemoryRegistry(cwd), withRev ? { rev: app.threadMemoryRev(await app.loadSession(id)) } : {}), one = done.ok ? done.results[0] : done; return one.refused || (one.unchanged ? 'same' : 'ok'); };

test('what is stored: clean rows, one line of reason, no field on a thread without pins; an old thread and an older version', () => {
  const plain = { id: 'a', messages: [] }; app.normalizeSession(plain); assert.equal('memoryPins' in plain, false);
  const session = { id: 'b', messages: [], memoryPins: [pin('one', 'steward', { why: 'because\nof  the report ' + 'x'.repeat(200) }), pin('one', 'person'), { id: '../../bad', scope: 'global' }, null, pin('two', 'nobody', { projectKey: 'zz' }), { id: SMEM(1), scope: 'steward', by: 'person' }] };
  app.normalizeSession(session);
  assert.deepEqual(session.memoryPins.map(row => [row.id, row.scope, row.by, row.projectKey]), [['one', 'project', 'steward', undefined], ['two', 'project', 'steward', undefined], [SMEM(1), 'steward', 'person', undefined]]);
  assert.match(session.memoryPins[0].why, /^because of the report x+$/); assert.ok(session.memoryPins[0].why.length <= 120);
  // An older version knows only two scopes and writes the third back as a note without its project.
  const older = { id: 'c', messages: [], memoryExclusions: [{ id: SMEM(2), scope: 'project' }, { id: 'note', scope: 'project' }] }; app.normalizeSession(older);
  assert.deepEqual(older.memoryExclusions.map(row => row.scope), ['steward', 'project']);
});

test('the rules: the person comes first, the steward neither brings back nor unpins', () => {
  const entry = { id: 'note', scope: 'global' }, change = (session, act, by, more = {}) => app.changeThreadMemory(session, { act, entry, by, ...more }, NONE);
  const thread = {}, apply = (act, by, more) => { const done = change(thread, act, by, more); if (done.fields) Object.assign(thread, done.fields); return done.refused || (done.unchanged ? 'same' : 'ok'); }, state = () => [(thread.memoryPins || []).map(row => row.by), (thread.memoryExclusions || []).length];
  assert.equal(apply('give', 'steward', { why: 'for the report' }), 'ok'); assert.equal(thread.memoryPins[0].why, 'for the report'); assert.equal(apply('give', 'steward'), 'same');
  assert.equal(apply('take', 'person'), 'ok'); assert.deepEqual(state(), [[], 1]);
  assert.equal(apply('give', 'steward'), 'excluded_by_person'); assert.equal(apply('take', 'steward'), 'not_pinned'); assert.deepEqual(state(), [[], 1]);
  assert.equal(apply('give', 'person'), 'ok'); assert.deepEqual(state(), [['person'], 0]);
  assert.equal(apply('take', 'steward'), 'pinned_by_person'); assert.deepEqual(state(), [['person'], 0]);
  assert.equal(apply('take', 'person'), 'ok'); assert.equal(apply('take', 'person'), 'same');
  Object.assign(thread, { memoryPins: [], memoryExclusions: [] }); assert.equal(apply('give', 'steward'), 'ok'); assert.equal(apply('take', 'steward'), 'ok'); assert.deepEqual(state(), [[], 0], 'the steward takes back his own without a mark');
  assert.equal(change({ memoriesExplicit: true, memories: [] }, 'give', 'steward').refused, 'memory_off'); assert.equal(change({ memoriesExplicit: true, memories: [] }, 'give', 'person').refused, 'memory_off');
  assert.equal(change({ memoriesExplicit: true, memories: [{ id: 'x', scope: 'global' }] }, 'give', 'steward').refused, 'fixed_by_person');
  assert.ok(change({ memoriesExplicit: true, memories: [{ id: 'x', scope: 'global' }] }, 'give', 'person').fields);
  const full = { memoryPins: Array.from({ length: 64 }, (_, i) => ({ id: 'n' + i, scope: 'global', by: 'steward' })) }; assert.equal(change(full, 'give', 'steward').refused, 'too_many');
  // Pins that lie there although the person said no (an older version, two windows) do not count either.
  assert.deepEqual(app.threadMemoryGiven({ memoryPins: [{ id: 'note', scope: 'global', by: 'steward' }], memoryExclusions: [{ id: 'note', scope: 'global' }] }, lib([{ id: 'note', scope: 'global' }])), []);
});

test('a pinned note goes along on top of what the words find, also when no word points to it, and says who gave it', async () => {
  const cwd = folder(); await save(cwd, 'invoice'); for (let i = 0; i < 9; i++) await save(cwd, 'deploy-' + i, { description: 'deploy pipeline step ' + i });
  const before = await next({ cwd }, cwd, 'deploy pipeline'); assert.ok(before.ids.length && !before.ids.includes('invoice')); assert.equal(before.status.pinnedCount, undefined); assert.doesNotMatch(before.text, /memory-given/);
  const session = { cwd, memoryPins: [pin('invoice', 'steward', { why: '因为这条线程做季报', projectKey: app.projectKeyForCwd(cwd) })] }, after = await next(session, cwd, 'deploy pipeline');
  assert.equal(after.ids[0], 'invoice'); assert.deepEqual(after.ids.slice(1), before.ids, 'nothing that was found by its words makes room for it'); assert.equal(after.status.matchCount, before.status.matchCount); assert.equal(after.status.pinnedCount, 1);
  assert.match(after.text, /<workbench-memory-given>\n- Name invoice \[invoice\]\(project\):says invoice — 管家分的:因为这条线程做季报\n<\/workbench-memory-given>/);
  assert.equal(after.text.split('[invoice]').length, 2, 'said once'); assert.match(after.text, /<workbench-memory>\n[\s\S]*deploy-/);
  assert.deepEqual((await next({ ...session, memoryExclusions: [{ id: 'invoice', scope: 'project' }] }, cwd, 'deploy pipeline')).ids, before.ids, 'taken away by the person');
  // A core note is in every prompt already.
  await save(cwd, 'rule', { type: 'preference', core: true }); const core = await next({ cwd, memoryPins: [pin('rule')] }, cwd); assert.ok(core.coreEntries.some(row => row.id === 'rule')); assert.ok(!core.ids.includes('rule'));
});

test('a thread with a list chosen by hand, and one where memory is off', async () => {
  const cwd = folder(); await save(cwd, 'chosen'); await save(cwd, 'mine'); await save(cwd, 'his');
  const hand = { cwd, memoriesExplicit: true, memories: [{ id: 'chosen', scope: 'project' }] };
  assert.deepEqual((await next(hand, cwd)).ids, ['chosen'], 'as before');
  assert.deepEqual((await next({ ...hand, memoryPins: [pin('mine', 'person'), pin('his')] }, cwd)).ids, ['mine', 'chosen'], 'the pin of the steward does not count here');
  assert.deepEqual((await next({ ...hand, memoryExclusions: [{ id: 'chosen', scope: 'project' }], memoryPins: [pin('mine', 'person')] }, cwd)).ids, ['mine']);
  const off = await next({ cwd, memoriesExplicit: true, memories: [], memoryPins: [pin('mine', 'person'), pin('his')] }, cwd); assert.deepEqual(off.ids, []); assert.equal(off.status.mode, 'disabled');
});

test('no note of another project, none that has run out, and the page says why', async () => {
  const here = folder(), there = folder(); await save(there, 'same'); await save(here, 'same', { description: 'another note with this id' }); await save(here, 'old', { expiresAt: '2020-01-01' }); await save(here, 'gone-soon');
  const other = pin('same', 'steward', { projectKey: app.projectKeyForCwd(there) }), session = { id: 't', cwd: here, messages: [], memoryPins: [other, pin('old'), pin('never-was')] };
  const got = await next(session, here); assert.equal(got.status.pinnedCount, undefined); assert.doesNotMatch(got.text, /memory-given/);
  const view = await app.threadMemoryView(session, CONFIG); assert.deepEqual(view.rows.map(row => [row.id, row.state]), [['same', 'other_project'], ['old', 'expired'], ['never-was', 'gone']]); assert.equal(view.count, 0);
  assert.equal(view.rows[0].text, '', 'nothing of the other project is shown');
});

test('they share the room of the memory part; what does not fit is named, the person first', async () => {
  const cwd = folder(), config = { ...CONFIG, memoryIndexCharCapV1: 1100 }; for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) await save(cwd, 'long-' + id, { description: id.repeat(150) + ' end' }); await save(cwd, 'mine', { description: 'm'.repeat(155) });
  const session = { id: 't', cwd, messages: [], memoryPins: [...['a', 'b', 'c', 'd', 'e', 'f'].map(id => pin('long-' + id)), pin('mine', 'person')] }, got = await next(session, cwd, 'long end', config);
  const part = got.text.match(/<workbench-memory-given>[\s\S]*<\/workbench-memory-given>/)[0]; assert.match(part, /\[mine\]\(project\)/); assert.match(part, /地方不够没放下:.*\[long-/);
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) assert.ok(part.includes('[long-' + id + ']'), 'each is there or named: ' + id);
  const built = app.buildMemoryTurnSection(got.entries, 'openai', config, null, got.status); assert.ok(built.slice(built.indexOf('</workbench-memory-check>')).length <= 1100 + 40, 'one room for both parts: ' + built.length);
  const view = await app.threadMemoryView(session, config), left = view.rows.filter(row => row.state === 'no_room'); assert.ok(left.length && left.every(row => row.by === 'steward')); assert.equal(view.count, 7 - left.length);
  for (const row of left) assert.ok(!part.includes('[' + row.id + '](project)'), row.id);
});

test('what the steward knows about the person: the sentence, not the store; never another project, a password or anything vetoed', async () => {
  const here = folder(), there = folder(), key = app.projectKeyForCwd(there);
  await knows([{ id: SMEM(1), text: '用户喜欢先看结论' }, { id: SMEM(2), text: '只在另一个项目', scope: 'project:' + key }, { id: SMEM(3), text: '他的密码: Zq7!secret-99' }, { id: SMEM(4), text: '不对的', state: 'vetoed' }, { id: SMEM(5), text: '没给这条线程的一句' }]);
  const give = [1, 2, 3, 4].map(n => ({ id: SMEM(n), scope: 'steward', by: 'steward', why: '', at: '' })), session = { id: 't', cwd: here, messages: [], memoryPins: give }, got = await next(session, here);
  assert.match(got.text, new RegExp('- \\[' + SMEM(1) + '\\]\\(管家记得的\\):用户喜欢先看结论 — 管家分的')); assert.equal(got.status.pinnedCount, 1);
  for (const no of ['只在另一个项目', 'Zq7', '不对的', '没给这条线程']) assert.ok(!got.text.includes(no), no);
  const view = await app.threadMemoryView(session, CONFIG); assert.deepEqual(view.rows.map(row => row.state), ['given', 'other_project', 'sensitive', 'vetoed']);
  assert.equal(view.rows[1].title, '', 'another project is named, not told'); assert.equal(view.rows[2].title, '');
  assert.deepEqual((await next(session, here, 'x', { ...CONFIG, stewardEnabledV1: false })).ids, [], 'the steward is switched off');
  assert.deepEqual((await next({ ...session, memoryExclusions: [{ id: SMEM(1), scope: 'steward' }] }, here)).ids, []);
});

test('what may still be sent, asked again before each request: a pinned one, a found one, one of a list; and what Claude Code is told about the others', () => {
  const note = (id, more = {}) => ({ id, scope: 'global', createdAt: '2026-12-01T00:00:00.000Z', ...more }), library = lib([note('note'), note('found'), note('moved', { scope: 'project' })]);
  const quoted = [{ ...note('note'), pinned: { by: 'steward', of: app.threadMemoryOwnKey({ id: 'note', scope: 'global' }) } }, note('found')], held = { memoryPins: [{ id: 'note', scope: 'global', by: 'steward' }] }, may = (session, entries = quoted) => entries.map(app.threadMemoryGate(session, library));
  assert.deepEqual(may(held), [true, true]); assert.deepEqual(may({ memoryPins: [] }), [false, true], 'he took his back'); assert.deepEqual(may({ ...held, memoryExclusions: [{ id: 'note', scope: 'global' }] }), [false, true]);
  assert.deepEqual(may({ ...held, memoryExclusions: [{ id: 'found', scope: 'global' }] }), [true, false], 'one that was only found by its words, or that every thread has'); assert.deepEqual(may({ ...held, memoriesExplicit: true, memories: [] }), [false, false], 'memory is off');
  assert.deepEqual(may({ ...held, memoriesExplicit: true, memories: [{ id: 'found', scope: 'global' }] }), [false, true], 'another list now'); assert.deepEqual(may({ memoryExclusions: [{ id: 'moved', scope: 'global', born: note('').createdAt }] }, [note('moved', { scope: 'project' })]), [false], 'taken away while it stood somewhere else');
  assert.deepEqual(may({ memoryExclusions: [{ id: 'found', scope: 'global', born: '2026-01-01T00:00:00.000Z' }] }, [note('found')]), [false], 'another one under the same name: rather one too many');
  const take = (session, id) => app.threadMemoryTaken(app.changeThreadMemory(session, { act: 'take', entry: { id, scope: 'global' }, by: 'person' }, NONE).fields).map(row => row.id);
  assert.deepEqual(take({ ...held, turnSeq: 2 }, 'note'), ['note']); assert.deepEqual(take({ turnSeq: 2 }, 'other'), ['other'], 'a core one, or one that was only found: it stands further up as well'); assert.deepEqual(take({}, 'other'), [], 'nothing was said yet');
  // Whatever else ends a gift: the steward takes his back, the note is deleted, vetoed, has run out, he is switched off.
  for (const locale of ['zh-CN', 'en-US']) { const pack = app.getPromptPack(locale), say = (session, checked = true) => app.threadMemoryWithdrawn(session, checked, pack);
    assert.equal(say({ memoryPins: [] }), pack.memoryWithdrawn); assert.match(pack.memoryWithdrawn, /收回|withdrawn/); assert.equal(say({}), '', 'a thread that never had one'); assert.equal(say({ memoryPins: [] }, false), '', 'the library could not be read');
    assert.equal(say({ memoryPins: [], memoriesExplicit: true, memories: [] }), ''); assert.equal(say({ memoryPins: [], memoryExclusions: [{ id: 'note', scope: 'global', taken: true }] }), pack.memoryWithdrawn + '\n' + pack.memoryTaken('note'));
    // Each of them by name, also those that 3.5 wrote down: it does not know whether the thread had begun.
    const many = Array.from({ length: 200 }, (_, i) => ({ id: 'n' + i, scope: 'global', ...(i % 2 ? { taken: true } : {}) })); const line = say({ memoryExclusions: [...many, { id: 'early', scope: 'global', taken: false }] }); assert.ok(many.every(row => line.includes(row.id)), 'none is left out'); assert.doesNotMatch(line, /early/); }
});

test('stored like every choice of a thread, and the open page hears of it', async () => {
  const cwd = folder(); await save(cwd, 'note'); const session = await app.createSession({ title: 'T', cwd }), heard = [], stop = app.RUYI_EVENTS.subscribe((name, data) => { if (name === 'thread.memory') heard.push(data.sessionId); });
  const entry = { id: 'note', scope: 'project', projectKey: app.projectKeyForCwd(cwd) };
  assert.equal(await store(session.id, { act: 'give', entry, by: 'steward', why: 'w' }, cwd), 'ok');
  assert.equal(await store(session.id, { act: 'give', entry, by: 'steward' }, cwd), 'same');
  const kept = await app.loadSession(session.id); assert.deepEqual(kept.memoryPins.map(row => [row.id, row.by, row.why, row.projectKey]), [['note', 'steward', 'w', entry.projectKey]]); assert.ok(Date.parse(kept.memoryPins[0].at));
  assert.equal(await store(session.id, { act: 'take', entry, by: 'person' }, cwd), 'ok');
  assert.equal(await store(session.id, { act: 'give', entry, by: 'steward' }, cwd), 'excluded_by_person');
  assert.deepEqual(heard, [session.id, session.id]); if (typeof stop === 'function') stop();
  const view = await app.threadMemoryView(await app.loadSession(session.id), CONFIG); assert.deepEqual([view.count, view.rows.length, view.excluded.map(row => row.id)], [0, 0, ['note']]);
});

// ── found by the review of 4.0 ──
test('one change at a time: what was taken away stays away whatever else is changed, goes out of the list as well, and only "give it back" or a list that names it brings it back', () => {
  const row = (id, more = {}) => ({ id, scope: 'project', projectKey: HERE, ...more }), library = lib(['a', 'b', 'c'].map(id => ({ id, createdAt: `2026-12-0${'abc'.indexOf(id) + 1}T00:00:00.000Z` }))), ids = rows => (rows || []).map(one => one.id).join();
  const run = (session, ...changes) => { const thread = { turnSeq: 3, ...session }, said = changes.map(change => { const done = app.changeThreadMemory(thread, { by: 'person', ...change, ...(typeof change.entry === 'string' ? { entry: row(change.entry) } : {}) }, library); if (done.fields) Object.assign(thread, done.fields); return done.refused || (done.unchanged ? 'same' : 'ok'); }); return [thread.memoriesExplicit === true ? 'fixed' : 'auto', ids(thread.memories), ids(thread.memoryExclusions), said.join()]; };
  const hand = { memoriesExplicit: true, memories: [row('a'), row('b')] };
  assert.deepEqual(run(hand, { act: 'take', entry: 'a' }), ['fixed', 'b', 'a', 'ok'], 'out of the list too: version 3.5 knows only that'); assert.deepEqual(run(hand, { act: 'take', entry: 'a' }, { act: 'allow', entry: 'c' }), ['fixed', 'b,c', 'a', 'ok,ok']);
  assert.deepEqual(run(hand, { act: 'take', entry: 'a' }, { act: 'allow', entry: 'a' }), ['fixed', 'b,a', '', 'ok,ok']); assert.deepEqual(run(hand, { act: 'take', entry: 'a' }, { act: 'list', rows: [row('b'), row('a')] }), ['fixed', 'b,a', '', 'ok,ok']);
  assert.deepEqual(run(hand, { act: 'take', entry: 'a' }, { act: 'list', rows: [row('c')] }), ['fixed', 'c', 'a', 'ok,ok'], 'that it is missing in the new list says nothing');
  assert.deepEqual(run(hand, { act: 'take', entry: 'a' }, { act: 'off' }, { act: 'auto' }), ['auto', '', 'a', 'ok,ok,ok']); assert.deepEqual(run(hand, { act: 'take', entry: 'a' }, { act: 'auto' }, { act: 'auto' }), ['auto', '', 'a', 'ok,ok,same']);
  assert.deepEqual(run(hand, { act: 'take', entry: 'a' }, { act: 'take', entry: 'b' }), ['fixed', '', 'a,b', 'ok,ok'], 'the last one: memory is off, not "looked up again"'); assert.deepEqual(run({ ...hand, memoryPins: [{ ...row('c'), by: 'person' }] }, { act: 'take', entry: 'a' }, { act: 'take', entry: 'b' }), ['fixed', 'c', 'a,b', 'ok,ok'], 'what he gave besides is the list then');
  assert.deepEqual(run({ memoriesExplicit: true, memories: [] }, { act: 'allow', entry: 'b' }), ['fixed', 'b', '', 'ok'], 'the first of a new list'); assert.deepEqual(run({}, { act: 'allow', entry: 'b' }), ['auto', '', '', 'same']);
  // A limit refuses and says so; nothing is cut off.
  const full = { memoriesExplicit: true, memories: [row('a'), row('b')] }; assert.deepEqual(run(full, { act: 'allow', entry: 'c', max: 2 }), ['fixed', 'a,b', '', 'list_full']); assert.deepEqual(run({}, { act: 'list', rows: [row('a'), row('b'), row('c')], max: 2 }), ['auto', '', '', 'list_full']);
  assert.equal(app.THREAD_MEMORY_LIST_MAX, app.MEMORY_FIXED_SELECTION_HARD_MAX, 'the two limits are the same number');
  assert.equal('memoryPins' in app.changeThreadMemory({}, { act: 'take', entry: row('a'), by: 'person' }, library).fields, false, 'a thread that never had pins gets no such field');
  // A row of 3.5 learns which note it means with the next change, and one of another project is another note.
  const learnt = app.changeThreadMemory({ memoryExclusions: [{ id: 'a', scope: 'project' }] }, { act: 'take', entry: row('b'), by: 'person' }, library).fields.memoryExclusions; assert.equal(learnt[0].born, '2026-12-01T00:00:00.000Z');
  assert.deepEqual(run({ memoryExclusions: [row('a', { projectKey: 'b'.repeat(16) })] }, { act: 'list', rows: [row('a')] }), ['fixed', 'a', 'a', 'ok']);
});

test('one writer: every other save of a thread leaves these fields alone, in any order, and two windows do not undo each other', async () => {
  const cwd = folder(); for (const id of ['a', 'b', 'c']) await save(cwd, id); const made = await app.createSession({ title: 'T', cwd }), key = app.projectKeyForCwd(cwd), entry = id => ({ id, scope: 'project', projectKey: key }), now = async () => { const at = await app.loadSession(made.id); return [(at.memoryExclusions || []).map(row => row.id).sort().join(), (at.memoryPins || []).map(row => row.id).join(), at.messages.length]; };
  // A turn, a queue, a rewind: they hold the thread as it was and save it later; here at the same moment, in both orders.
  const says = async (session, n) => { session.messages.push({ role: 'user', content: 'word ' + n, turnSeq: n }); session.turnSeq = n; return app.saveSession(session); };
  const old = await app.loadSession(made.id); await Promise.all([says(old, 1), store(made.id, { act: 'take', entry: entry('a'), by: 'person' }, cwd)]); assert.deepEqual(await now(), ['a', '', 1]);
  const held = await app.loadSession(made.id); await Promise.all([store(made.id, { act: 'give', entry: entry('b'), by: 'person' }, cwd), says(held, 2)]); assert.deepEqual(await now(), ['a', 'b', 2]);
  const copy = await app.loadSession(made.id); Object.assign(copy, { memoryExclusions: [], memoryPins: [{ ...entry('c'), by: 'person' }], memoriesExplicit: true, memories: [] }); await says(copy, 3); assert.deepEqual(await now(), ['a', 'b', 3], 'nor can it write them by what it holds');
  await app.mutateSession(made.id, fresh => { fresh.memoryExclusions = []; fresh.title = 'Renamed'; }, { writer: 'test' }); assert.deepEqual(await now(), ['a', 'b', 3]); assert.equal((await app.loadSession(made.id)).title, 'Renamed');
  // Two windows change something different at the same moment: both count. A whole list is made from what its window saw; if that is old, it is refused.
  await Promise.all([store(made.id, { act: 'take', entry: entry('b'), by: 'person' }, cwd), store(made.id, { act: 'take', entry: entry('c'), by: 'person' }, cwd)]); assert.deepEqual(await now(), ['a,b,c', '', 3]);
  const registry = await app.loadMemoryRegistry(cwd), seen = app.threadMemoryRev(await app.loadSession(made.id)), list = rev => app.storeThreadMemories(made.id, [{ act: 'list', rows: [entry('b')], by: 'person' }], cwd, registry, { rev, whole: true }); assert.equal((await list()).refused, 'thread_changed', 'a whole list says from which state it was made');
  assert.equal(await store(made.id, { act: 'allow', entry: entry('a'), by: 'person' }, cwd), 'ok'); assert.equal((await list(seen)).refused, 'thread_changed'); assert.deepEqual(await now(), ['b,c', '', 3]);
  assert.equal((await list(app.threadMemoryRev(await app.loadSession(made.id)))).ok, true); assert.deepEqual(await now(), ['c', '', 3]); assert.deepEqual((await app.loadSession(made.id)).memories.map(row => row.id), ['b']);
  // All of several changes or none of them.
  const whole = await app.storeThreadMemories(made.id, [{ act: 'allow', entry: entry('c'), by: 'person' }, { act: 'take', entry: entry('a'), by: 'steward' }], cwd, registry, { whole: true }); assert.deepEqual([whole.ok, whole.refused], [false, 'not_pinned']); assert.deepEqual(await now(), ['c', '', 3]);
  // Who runs for a while looks again: the object he holds has what is stored now.
  const running = { ...copy, memoryExclusions: [] }; assert.deepEqual(app.applyThreadMemory(running).memoryExclusions.map(row => row.id), ['c']); assert.equal(running.memoriesExplicit, true);
});

test('version 3.5 reads and writes the same thread: it does not hand out what was taken away, and nothing is lost that it does not know', async () => {
  const cwd = folder(); for (const id of ['a', 'b']) await save(cwd, id); const key = app.projectKeyForCwd(cwd), entry = id => ({ id, scope: 'project', projectKey: key });
  const made = await app.createSession({ title: 'T', cwd }), registry = await app.loadMemoryRegistry(cwd); await app.storeThreadMemories(made.id, [{ act: 'list', rows: [entry('a'), entry('b')], by: 'person' }, { act: 'take', entry: entry('a'), by: 'person' }], cwd, registry, { rev: app.threadMemoryRev(made) });
  const old = list => (list || []).map(({ id, scope, projectKey }) => ({ id, scope: scope === 'global' ? 'global' : 'project', ...(projectKey ? { projectKey } : {}) })), kept = await app.loadSession(made.id); assert.deepEqual(old(kept.memories), [entry('b')], 'the only thing that 3.5 looks at');
  const back = { ...kept, memories: old(kept.memories), memoryExclusions: old(kept.memoryExclusions) }; assert.deepEqual((await next(back, cwd)).ids, ['b']); await app.moveMemoryScope({ id: 'a', scope: 'global', type: 'lesson', name: 'a', description: 'says a', body: 'x' }, 'project', cwd);
  assert.deepEqual((await next({ ...back, memoriesExplicit: false, memories: [] }, cwd, 'says a')).ids.includes('a'), false, 'without the time it was written the place has to do, and it was moved: kept away all the same');
});

test('a helper in the background asks the thread as it is now, not as it was when the turn began', async () => {
  const cwd = folder(); await save(cwd, 'given'); await save(cwd, 'zeb', { description: 'zebra stripes' }); await save(cwd, 'always', { type: 'preference', core: true });
  const made = await app.createSession({ title: 'T', cwd }), entry = id => ({ id, scope: 'project', projectKey: app.projectKeyForCwd(cwd) }); await store(made.id, { act: 'give', entry: entry('given'), by: 'steward' }, cwd);
  const old = await app.loadSession(made.id), now = async () => { const session = await app.__eval('threadWithMemoriesNow')(old); return [(await next(session, cwd, 'zebra stripes')).ids.join(), (await app.__eval('ThreadMemoryHooks').forHelper({ parentSession: old, cwd, task: 'x', config: CONFIG })).core().map(row => row.id).join()]; };
  assert.deepEqual(await now(), ['given,zeb', 'always']); for (const id of ['given', 'zeb', 'always']) assert.equal(await store(made.id, { act: 'take', entry: entry(id), by: 'person' }, cwd), 'ok');
  assert.deepEqual(await now(), ['', '']);
  // Somebody who knows only the id of the thread: read from the disk. A thread that cannot be read gets nothing.
  app.__eval('threadMemoryStored').delete(made.id); assert.deepEqual((await app.__eval('threadWithMemoriesNow')({ id: made.id, cwd })).memoryExclusions.map(row => row.id), ['given', 'zeb', 'always']);
  const none = await app.__eval('threadWithMemoriesNow')({ id: 'sess_nowhere', cwd }); assert.deepEqual([none.memoriesExplicit, none.memories, (await next(none, cwd, 'zebra stripes')).ids], [true, [], []]);
  const src = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/09-workflow.js'), 'utf8'); assert.equal(src.split('resolveMemoryPreflight(').length, src.split('resolveMemoryPreflight(await threadWithMemoriesNow(parentSession)').length, 'each step of a run asks this way');
});

test('a note keeps its identity when it is moved from its project to all projects, edited, or written down elsewhere under the same id: taken away, given, chosen, shown', async () => {
  const cwd = folder(), other = folder(), move = (id, description, scope, was) => app.moveMemoryScope({ id, scope, type: 'lesson', name: 'Name ' + id, description, body: 'x' }, was, cwd), at = app.projectKeyForCwd(cwd); await save(cwd, 'moved', { description: 'zebra stripes' }); await save(cwd, 'kept', { description: 'nothing of that' });
  const made = await app.createSession({ title: 'T', cwd }), entry = id => ({ id, scope: 'project', projectKey: at }); assert.equal(await store(made.id, { act: 'take', entry: entry('moved'), by: 'person' }, cwd), 'ok'); assert.equal(await store(made.id, { act: 'give', entry: entry('kept'), by: 'steward', why: 'w' }, cwd), 'ok');
  const session = await app.loadSession(made.id), shown = async () => { const view = await app.threadMemoryView(session, CONFIG); return [view.count, view.rows.map(row => [row.scope, row.id, row.state]), view.excluded.map(row => [row.scope, row.id])]; }; assert.ok(session.memoryPins[0].born && session.memoryExclusions[0].born);
  assert.deepEqual((await next(session, cwd, 'zebra stripes')).ids, ['kept']); assert.deepEqual(await shown(), [1, [['project', 'kept', 'given']], [['project', 'moved']]]);
  for (const [id, text] of [['moved', 'zebra stripes'], ['kept', 'nothing of that']]) assert.equal((await move(id, text, 'global', 'project')).ok, true);
  assert.deepEqual((await next(session, cwd, 'zebra stripes')).ids, ['kept'], 'the one stays away, the other stays given'); assert.deepEqual(await shown(), [1, [['global', 'kept', 'given']], [['global', 'moved']]]);
  assert.deepEqual((await next({ ...session, memoriesExplicit: true, memories: [{ id: 'moved', scope: 'global' }] }, cwd)).ids, []);
  // Another note is written down in the project under the same id: that is another one. It is not given for the first, and it is not kept away in its place.
  await save(cwd, 'kept', { description: 'quite another thing' }); assert.deepEqual((await next(session, cwd, 'x')).entries.map(row => [row.scope, row.id]), [['global', 'kept']]); assert.deepEqual((await shown())[1], [['global', 'kept', 'given']]);
  await save(cwd, 'moved', { description: 'zebra stripes, the new one' }); assert.deepEqual((await next(session, cwd, 'zebra stripes')).entries.map(row => [row.scope, row.id]), [['global', 'kept'], ['project', 'moved']]);
  const library = app.__eval('memoryLibraryFor')(await app.loadMemoryRegistry(cwd), cwd), born = session.memoryExclusions[0].born, change = (act, id, by) => app.changeThreadMemory(session, { act, entry: { id, scope: 'global', ...(id === 'moved' ? { born } : { born: session.memoryPins[0].born }) }, by }, library);
  assert.equal(change('give', 'moved', 'steward').refused, 'excluded_by_person'); assert.deepEqual(change('give', 'moved', 'person').fields.memoryExclusions, []); assert.deepEqual(change('take', 'kept', 'person').fields.memoryPins, []);
  // And back again, in another project nobody has taken anything away.
  await save(other, 'moved', { description: 'zebra stripes' }); assert.deepEqual((await next({ ...session, memoryPins: [] }, other, 'zebra stripes')).entries.map(row => row.scope), ['project']);
});

test('two notes of one id, in two projects or one after the other: a thread keeps a row for each, and none gets what was meant for the other', async () => {
  const B = 'b'.repeat(16), at = key => app.threadMemoryLibrary(Object.assign([{ id: 'x', scope: 'project', createdAt: key === B ? '2026-02-02T00:00:00.000Z' : '2026-01-01T00:00:00.000Z' }], { sealed: [] }), key), note = key => ({ id: 'x', scope: 'project', projectKey: key, born: at(key).byKey.get('project:x').createdAt });
  const both = act => { let session = { turnSeq: 1 }; for (const key of [HERE, B]) { const done = app.changeThreadMemory(session, { act, entry: note(key), by: act === 'give' ? 'steward' : 'person' }, at(key)); assert.ok(done.fields, JSON.stringify(done)); session = { ...session, ...done.fields }; } return session; };
  const off = both('take'); assert.equal(off.memoryExclusions.length, 2); for (const key of [HERE, B]) assert.equal(app.changeThreadMemory(off, { act: 'give', entry: note(key), by: 'steward' }, at(key)).refused, 'excluded_by_person'); assert.equal(app.cleanThreadMemory(JSON.parse(JSON.stringify(off))).memoryExclusions.length, 2, 'stored and read again');
  const given = both('give'); assert.equal(given.memoryPins.length, 2); for (const key of [HERE, B]) assert.deepEqual(app.threadMemoryGiven(given, at(key)).map(row => row.note.createdAt), [note(key).born]);
  // Written later under the same id: it is not given for the one before, neither as a pin with its reason nor in a list, but it is kept away like it.
  const born = '2025-05-05T00:00:00.000Z', old = { id: 'x', scope: 'project', projectKey: HERE, born }, may = session => app.threadMemoryGate(session, at(HERE))(at(HERE).byKey.get('project:x'));
  assert.deepEqual(app.threadMemoryGiven({ memoryPins: [{ ...old, by: 'person', why: '' }] }, at(HERE)), []); assert.deepEqual([may({ memoriesExplicit: true, memories: [old] }), may({ memoryExclusions: [old] }), may({})], [false, false, true]);
  const cwd = folder(), made = await app.createSession({ title: 'T', cwd }); await save(cwd, 'again'); await store(made.id, { act: 'give', entry: { id: 'again', scope: 'project', projectKey: app.projectKeyForCwd(cwd) }, by: 'steward', why: 'the first one' }, cwd);
  await app.deleteMemory('again', 'project', cwd); await new Promise(done => setTimeout(done, 5)); await save(cwd, 'again', { description: 'quite another' }); const session = await app.loadSession(made.id), turn = await next(session, cwd); assert.deepEqual(turn.ids, []); assert.doesNotMatch(turn.text, /the first one/);
  assert.deepEqual((await next({ ...session, memoryPins: [], memoriesExplicit: true, memories: [{ ...session.memoryPins[0] }] }, cwd)).ids, [], 'nor from a list'); assert.deepEqual((await app.threadMemoryView(session, CONFIG)).rows.map(row => row.state), ['gone']);
  // The same section of an imported file, read in again, is the same note; another section under its number is not.
  const src = { key: 'claude-md', label: 'L' }, read = text => ({ text, file: 'f', hash: 'h' + text.length }), write = async text => { await app.writeAgentInstructionEntries(src, read(text), 'f'); return (await app.loadMemoryRegistry(cwd)).find(row => row.scope === 'global' && /^agentmd-/.test(row.id))?.createdAt; };
  const one = await write('# Style\n\nShort lines, please.'); await new Promise(done => setTimeout(done, 5)); assert.equal(await write('# Style\n\nShort lines, please, always.'), one); assert.notEqual(await write('# Build\n\nUse the script.'), one); for (const row of await app.loadMemoryRegistry(cwd)) if (row.scope === 'global') await app.deleteMemory(row.id, 'global', cwd);
});

test('rows from before 4.0 name only a place: they stay with the note when it is moved, also if another one is written there', async () => {
  const cwd = folder(), key = app.projectKeyForCwd(cwd), row = id => ({ id, scope: 'project', projectKey: key }), move = (id, scope, was) => app.moveMemoryScope({ id, scope, type: 'lesson', name: 'Name ' + id, description: 'says ' + id, body: 'x' }, was, cwd);
  for (const id of ['chosen', 'refused']) { await save(cwd, id); assert.equal((await move(id, 'global', 'project')).ok, true); } const list = { memoriesExplicit: true, memories: [row('chosen')] }, off = { memoryExclusions: [row('refused')] };
  assert.deepEqual((await next(list, cwd)).entries.map(one => [one.scope, one.id]), [['global', 'chosen']]); assert.deepEqual([...app.memoryExclusionSet(off, cwd, await app.loadMemoryRegistry(cwd))], ['global:refused']);
  await save(cwd, 'chosen', { description: 'the new one' }); assert.deepEqual((await next(list, cwd)).entries.map(one => [one.scope, one.id]), [['global', 'chosen']], 'not the one that stands there now'); const switches = (await app.threadMemoryView({ id: 'x', cwd, ...list }, CONFIG)).fields.memorySwitches; assert.deepEqual([switches.all, switches.except], [false, ['global:chosen']]);
  await save(cwd, 'refused', { description: 'the new one' }); assert.ok(app.memoryExclusionSet(off, cwd, await app.loadMemoryRegistry(cwd)).has('global:refused'), 'it never comes back by itself');
  assert.equal((await app.saveMemory({ id: 'chosen', scope: 'global', type: 'lesson', name: 'n', description: 'edited', body: 'x' }, cwd)).ok, true); assert.deepEqual((await next(list, cwd)).ids, ['chosen'], 'and after an edit'); for (const id of ['chosen', 'refused']) await app.deleteMemory(id, 'global', cwd);
});

test('moved first and renamed afterwards, when its new folder was joined with another one: still the same note', () => {
  const born = '2026-01-01T00:00:00.000Z', row = { id: 'x', scope: 'global', born }, there = lib([{ id: 'x-1', createdAt: born, movedFrom: [{ scope: 'global', projectKey: '', id: 'x' }] }, { id: 'x', createdAt: '2026-02-02T00:00:00.000Z' }]), may = session => ['project:x-1', 'project:x'].map(key => app.threadMemoryGate(session, there)(there.byKey.get(key)));
  assert.deepEqual(may({ memoryExclusions: [row] }), [false, true]); assert.deepEqual(app.threadMemoryGiven({ memoryPins: [{ ...row, by: 'person', why: '' }] }, there).map(one => one.note.id), ['x-1']); assert.deepEqual(may({ memoriesExplicit: true, memories: [row] }), [true, false]);
});

test('what is kept away is kept away wherever it goes: another note was written at the place of the one that was deleted, and then moved', async () => {
  const cwd = folder(), made = await app.createSession({ title: 'T', cwd }), key = app.projectKeyForCwd(cwd); await save(cwd, 'x'); const first = (await app.loadMemoryRegistry(cwd)).find(row => row.id === 'x'); assert.equal(await store(made.id, { act: 'take', entry: { id: 'x', scope: 'project', projectKey: key, born: first.createdAt }, by: 'person' }, cwd), 'ok');
  await app.deleteMemory('x', 'project', cwd); await new Promise(done => setTimeout(done, 5)); await save(cwd, 'x', { type: 'preference' }); const given = async () => (await next(await app.loadSession(made.id), cwd)).ids; assert.deepEqual(await given(), []);
  const moved = await app.moveMemoryScope({ id: 'x', scope: 'global', type: 'preference', name: 'Name x', description: 'says x', body: 'Text x' }, 'project', cwd); assert.equal(moved.ok, true, JSON.stringify(moved)); const there = (await app.loadMemoryRegistry(cwd)).find(row => row.id === 'x');
  assert.deepEqual([there.scope, await given(), await store(made.id, { act: 'give', entry: { id: 'x', scope: 'global', born: there.createdAt }, by: 'steward' }, cwd)], ['global', [], 'excluded_by_person']); await app.deleteMemory('x', 'global', cwd);
});

test('a file written by hand says only the day: after a move, which writes the time out in full, it is the same note', async () => {
  const cwd = folder(), threads = {}; await save(cwd, 'plain', { type: 'preference' }); const note = (await app.loadMemoryRegistry(cwd)).find(row => row.id === 'plain'); fs.writeFileSync(note.file, fs.readFileSync(note.file, 'utf8').replace(/createdAt: .*/, 'createdAt: 2026-01-01'));
  for (const act of ['give', 'take']) { threads[act] = (await app.createSession({ title: act, cwd })).id; assert.equal(await store(threads[act], { act, entry: { id: 'plain', scope: 'project', projectKey: app.projectKeyForCwd(cwd), born: '2026-01-01' }, by: 'person' }, cwd), 'ok'); }
  assert.equal((await app.moveMemoryScope({ id: 'plain', scope: 'global', type: 'preference', name: 'Name plain', description: 'says plain', body: 'Text plain' }, 'project', cwd)).ok, true); const session = async act => app.loadSession(threads[act]);
  assert.deepEqual([(await app.threadMemoryView(await session('give'), CONFIG)).count, (await next(await session('give'), cwd)).ids, (await next(await session('take'), cwd)).ids], [1, ['plain'], []]); await app.deleteMemory('plain', 'global', cwd);
});

test('a day alone, written by hand, says little: two notes of two projects with the same one are two, in a thread and when the projects are put together', async () => {
  const far = 'b'.repeat(16), row = (born, more = {}) => ({ id: 'x', scope: 'project', projectKey: far, born, by: 'person', why: '', at: '', ...more }), day = '2026-01-01', time = '2026-01-01T08:30:00.000Z', here = born => lib([{ id: 'x', createdAt: born }]), given = (born, notes) => app.threadMemoryGiven({ memoryPins: [row(born)] }, notes).length;
  assert.deepEqual([given(day, here(day)), given(day, here(day + 'T00:00:00.000Z')), given(time, here(time))], [0, 0, 1]); assert.equal(given(day, lib([{ id: 'x', createdAt: day, movedFrom: [{ scope: 'project', projectKey: far, id: 'x' }] }])), 1, 'it has come from there');
  assert.equal(app.threadMemoryGate({ memoryExclusions: [row(day)] }, here(day))({ id: 'x', scope: 'project', createdAt: day }), false, 'to keep one away "perhaps" is enough');
  const [a, b] = [folder(), folder()], by = async (cwd, text) => { await save(cwd, 'x', { body: text }); const note = (await app.loadMemoryRegistry(cwd)).find(one => one.id === 'x'); fs.writeFileSync(note.file, fs.readFileSync(note.file, 'utf8').replace(/createdAt: .*/, 'createdAt: ' + day)); }; await by(a, 'the one'); await by(b, 'the other');
  const made = {}; for (const [side, cwd] of [['a', a], ['b', b]]) for (const act of ['give', 'take', 'list']) { const one = made[side + act] = (await app.createSession({ title: side + act, cwd })).id, entry = { id: 'x', scope: 'project', projectKey: app.projectKeyForCwd(cwd), born: day }; assert.equal(await store(one, act === 'list' ? { act, rows: [entry], by: 'person' } : { act, entry, by: 'person' }, cwd, act === 'list' ? 1 : 0), 'ok'); }
  const merged = await app.changeMemoryFolder(b, { action: 'merge', project: app.projectKeyForCwd(a) }); assert.equal(merged.ok, true, JSON.stringify(merged)); assert.deepEqual((await app.loadMemoryRegistry(a)).filter(one => one.scope === 'project').map(one => /the (?:one|other)/.exec(fs.readFileSync(one.file, 'utf8'))[0]).sort(), ['the one', 'the other']);
  // And each thread still means its own one of the two, which are in one project now.
  for (const [side, cwd, own] of [['a', a, 'the one'], ['b', b, 'the other']]) { const word = note => /the (?:one|other)/.exec(fs.readFileSync(note.file, 'utf8'))[0], has = async act => (await next(await app.loadSession(made[side + act]), cwd, 'x')).entries.filter(row => row.scope === 'project').map(word).sort(); assert.deepEqual([(await has('give'))[0], await has('list'), (await has('take')).includes(own)], [own, [own], false], side);
    const view = await app.threadMemoryView(await app.loadSession(made[side + 'take']), CONFIG); assert.equal(view.excluded.length, 1, side + ': only its own is kept away'); }
});

test('what is left of two notes that are the same is both of them: when they were written first, where they came from, and every word of the text', () => {
  const also = app.__eval('memoryTextAlso'), parse = app.__eval('parseFrontmatter'), text = (born, more = '', body = 'words') => `---\nname: n\ncreatedAt: ${born}\n${more}---\n\n${body}\n`, at = n => `2026-01-01T00:00:${String(n).padStart(2, '0')}.000Z`;
  assert.ok(also(text(at(2), '', 'alsoBorn: a line of the text\nmovedFrom: too'), text(at(1))).endsWith('---\n\nalsoBorn: a line of the text\nmovedFrom: too\n')); const same = text(at(1)); assert.equal(also(same, text(at(1))), same, 'nothing to add, nothing to write');
  let left = text(at(0)); for (let n = 1; n < 20; n++) left = also(text(at(n)), left); assert.ok(parse(left).alsoborn.includes(at(0)), 'however many there were');
  // The one that was taken away was deleted, another one written in its place and then moved into a project, where the same words stand in the other folder.
  const moved = also(text(at(9)), text(at(5), 'movedFrom: global::x\n')); const note = { id: 'x', scope: 'project', createdAt: at(9), alsoBorn: parse(moved).alsoborn.split(' '), movedFrom: app.__eval('memoryMovedFrom')(parse(moved).movedfrom) };
  assert.equal(app.threadMemoryGate({ memoryExclusions: [{ id: 'x', scope: 'global', born: at(1) }] }, lib([note]))(note), false);
  // The person and the steward had each given one of the two: he takes back his own.
  const pins = [pin('x', 'steward', { scope: 'global', born: at(5) }), pin('x', 'person', { born: at(9) })], one = lib([note]), after = app.changeThreadMemory({ memoryPins: pins }, { act: 'take', entry: pins[0], by: 'steward' }, one).fields; assert.deepEqual(after.memoryPins.map(row => row.by), ['person']);
  assert.equal(app.changeThreadMemory({ memoryPins: after.memoryPins }, { act: 'take', entry: pins[0], by: 'steward' }, one).refused, 'pinned_by_person');
});

test('a list chosen by hand names each note where it is now: what stands at its former place and was taken away is not handed out by version 3.5', () => {
  const [old, now] = ['2026-01-01T08:00:00.000Z', '2026-02-02T08:00:00.000Z'], there = lib([{ id: 'x', scope: 'global', createdAt: old, movedFrom: [{ scope: 'project', projectKey: HERE, id: 'x' }] }, { id: 'x', createdAt: now }, { id: 'y', createdAt: old }]), own = (id, born) => ({ id, scope: 'project', projectKey: HERE, born });
  const list = app.changeThreadMemory({ memoriesExplicit: true, memories: [own('x', old), own('y', old), own('x', now)] }, { act: 'take', entry: own('x', now) }, there).fields.memories; assert.deepEqual(list, [{ id: 'x', scope: 'global', born: old }, own('y', old)]);
});

test('deleted in a window that is not the newest: the note that it showed, and not the one that stands there by now', async () => {
  const cwd = folder(), wait = () => new Promise(done => setTimeout(done, 5)), row = async () => (await app.loadMemoryRegistry(cwd)).find(one => one.id === 'x'), there = async () => (await row())?.description || '', drop = shown => ask('/api/memory/x', { scope: 'project', cwd, ...(shown ? { shown } : {}) }, { 'x-http-method': 'DELETE' });
  await save(cwd, 'x', { description: 'first' }); const first = await row(); await app.deleteMemory('x', 'project', cwd); await wait(); await save(cwd, 'x', { description: 'second' });
  const no = await drop({ createdAt: first.createdAt, name: first.name }); assert.deepEqual([no.status, no.error?.code, await there()], [409, 'memory.note_changed', 'second']); const second = await row(); await save(cwd, 'x', { description: 'second, edited', name: 'Other name' });
  assert.deepEqual([(await drop({ createdAt: second.createdAt, name: second.name })).status, await there()], [200, ''], 'an edit does not make it another one');
  // Only a day, or nothing: then it is known by its name as well.
  for (const day of ['createdAt: 2026-01-01\n', '']) { await save(cwd, 'x', { description: 'by hand' }); const note = await row(); fs.writeFileSync(note.file, fs.readFileSync(note.file, 'utf8').replace(/createdAt: .*\n/, day)); const now = await row(); assert.deepEqual([(await drop({ createdAt: now.createdAt || '', name: 'Another' })).status, await there()], [409, 'by hand']); assert.deepEqual([(await drop({ createdAt: now.createdAt || '', name: now.name })).status, await there()], [200, '']); }
  await save(cwd, 'x'); assert.deepEqual([(await drop()).status, await there()], [200, ''], 'an older page says nothing about it');
});

test('saved, moved or marked from a window that is not the newest: the note that stands there by now keeps its words, its place and its mark', async () => {
  const cwd = folder(), wait = () => new Promise(done => setTimeout(done, 5)), row = async (scope = 'project') => (await app.loadMemoryRegistry(cwd)).find(one => one.id === 'x' && one.scope === scope), shown = note => ({ createdAt: note.createdAt || '', name: note.name }), memory = (more = {}) => ({ id: 'x', scope: 'project', type: 'lesson', name: 'From the old window', description: 'old', body: 'old words', ...more });
  const put = (note, more = {}, also = {}) => ask('/api/memory', { memory: memory(more), cwd, shown: note && shown(note), ...also }), mark = note => ask('/api/memory/metadata', { id: 'x', scope: 'project', cwd, patch: { core: true }, shown: shown(note) }), is = async () => { const one = await row(); return [one?.description, one?.core]; };
  await save(cwd, 'x', { description: 'first' }); const first = await row(); await app.deleteMemory('x', 'project', cwd); await wait(); await save(cwd, 'x', { description: 'second' }); const second = await row();
  for (const [what, done] of [['saved', await put(first)], ['moved', await put(first, { scope: 'global' }, { moveFromScope: 'project' })], ['marked', await mark(first)]]) assert.deepEqual([what, done.status, done.error?.code, await is()], [what, 409, 'memory.note_changed', ['second', false]], JSON.stringify(done));
  assert.equal(await row('global'), undefined); assert.equal((await mark(second)).status, 200); assert.deepEqual([(await put(second)).status, await is()], [200, ['old', true]]); const now = await row(); assert.equal(now.createdAt, second.createdAt); assert.equal((await put(now, { scope: 'global' }, { moveFromScope: 'project' })).status, 200); assert.deepEqual([(await row('global')).createdAt, await row()], [second.createdAt, undefined]); await app.deleteMemory('x', 'global', cwd);
  // Deleted meanwhile: what was written is not lost with it. An older page says nothing about what it showed.
  assert.equal((await put(now)).status, 200); assert.equal((await put(null, { description: 'older page' })).status, 200); assert.deepEqual(await is(), ['older page', false]);
  // By hand, with a day alone and a name that is longer than what the list shows of it.
  const long = 'N'.repeat(130), hand = async () => { await save(cwd, 'x'); const note = await row(); fs.writeFileSync(note.file, fs.readFileSync(note.file, 'utf8').replace(/createdAt: .*\n/, 'createdAt: 2026-01-01\n').replace(/name: .*\n/, `name: ${long}\n`)); return row(); }, note = await hand(); assert.equal(note.name.length, 120);
  assert.equal((await put(note)).status, 200); assert.equal((await mark(await hand())).status, 200); const gone = await hand(); assert.deepEqual([(await ask('/api/memory/x', { scope: 'project', cwd, shown: shown(gone) }, { 'x-http-method': 'DELETE' })).status, await row()], [200, undefined]);
});

test('a note is deleted by what the window showed: if it cannot be read at this moment, nobody knows whether it is that one, and it stays', async () => {
  const cwd = folder(); await save(cwd, 'x'); const note = (await app.loadMemoryRegistry(cwd)).find(row => row.id === 'x'); app.__eval('globalThis.__store = memoryBodyStore; memoryBodyStore = (...args) => ({ ...globalThis.__store(...args), read: async () => { throw Object.assign(new Error("held"), { code: "EIO" }); } })');
  let no; try { no = await ask('/api/memory/x', { scope: 'project', cwd, shown: { createdAt: note.createdAt, name: note.name } }, { 'x-http-method': 'DELETE' }); } finally { app.__eval('memoryBodyStore = globalThis.__store'); } assert.equal(no.status, 500, JSON.stringify(no)); assert.equal(fs.existsSync(note.file), true);
});

test('two notes of one id and one day, and the one of this project had been somewhere else before: after the projects are put together a row still means its own one', async () => {
  const day = '2026-01-01', [a, b] = [folder(), folder()], file = async (cwd, scope = 'project') => (await app.loadMemoryRegistry(cwd)).find(row => row.id === 'x' && row.scope === scope).file, move = async (to, cwd, text) => { const done = await app.moveMemoryScope({ id: 'x', scope: to, type: 'preference', name: 'Name x', description: text, body: text }, to === 'global' ? 'project' : 'global', cwd); assert.equal(done.ok, true, JSON.stringify(done)); };
  for (const [cwd, text] of [[a, 'the one'], [b, 'the other']]) { await save(cwd, 'x', { type: 'preference', description: text, body: text }); const at = await file(cwd); fs.writeFileSync(at, fs.readFileSync(at, 'utf8').replace(/createdAt: .*/, 'createdAt: ' + day)); } await move('global', a, 'the one'); await move('project', a, 'the one');
  const row = (cwd, born) => ({ id: 'x', scope: 'project', projectKey: app.projectKeyForCwd(cwd), ...(born ? { born: day } : {}) }), merged = await app.changeMemoryFolder(b, { action: 'merge', project: app.projectKeyForCwd(a) }); assert.equal(merged.ok, true, JSON.stringify(merged));
  const means = async (cwd, one) => { const thread = { cwd, memoriesExplicit: true, memories: [one] }, registry = await app.loadMemoryRegistry(cwd), gate = app.threadMemoryGate(thread, app.threadMemoryLibrary(registry, app.projectKeyForCwd(cwd))); return [(await next(thread, cwd)).entries.map(note => note.description), registry.filter(gate).map(note => note.description)]; };
  for (const born of [true, false]) { assert.deepEqual(await means(b, row(b, born)), [['the other'], ['the other']], 'b ' + born); assert.deepEqual(await means(a, row(a, born)), [['the one'], ['the one']], 'a ' + born); }
  await move('global', a, 'the one'); assert.deepEqual(await means(b, row(b)), [['the other'], ['the other']], 'it has gone to all projects, and is not the one that this row means'); assert.deepEqual((await means(a, row(a)))[0], ['the one']); await app.deleteMemory('x', 'global', a);
});

test('a section of an imported file that only gets another heading stays the same note; one with other words does not', async () => {
  const src = { key: 'claude-md', label: 'L' }, write = text => app.writeAgentInstructionEntries(src, { file: path.join(root, 'CLAUDE.md'), text, hash: 'h', size: text.length }, 'CLAUDE.md'), born = async () => (await app.loadMemoryRegistry(root)).filter(row => row.id.startsWith('agentmd-')).map(row => row.createdAt);
  const wait = () => new Promise(done => setTimeout(done, 5)); await write('# Style\n\nShort words.\n'); const [first] = await born(); assert.ok(first); await wait(); await write('# How to write\n\nShort  words.\n'); assert.deepEqual(await born(), [first]); await wait(); await write('# How to write\n\nShort words, and few.\n'); assert.deepEqual(await born(), [first], 'the heading is the same'); await wait(); await write('# Tests\n\nRun them all.\n'); assert.notEqual((await born())[0], first);
  // What looks like a heading in the middle of it is a word of the text.
  const code = (head, line) => `# ${head}\n\n\`\`\`cpp\n# include <${line}>\n\`\`\`\n`; await wait(); await write(code('Build', 'vector')); const [build] = await born(); await wait(); await write(code('Compile', 'vector')); assert.deepEqual(await born(), [build]); await wait(); await write(code('Mathematics', 'cmath')); assert.notEqual((await born())[0], build);
  // Short ones stand in one entry, each with its own heading.
  const both = (one, other) => `# ${one}\n\nShort sentences.\n\n# ${other}\n\nUse digits.\n`; await wait(); await write(both('Style', 'Numbers')); const [pair, ...more] = await born(); assert.equal(more.length, 0); await wait(); await write(both('Writing', 'Formatting')); assert.deepEqual(await born(), [pair]); await wait(); await write(both('Talk', 'Money').replace('digits', 'words')); assert.notEqual((await born())[0], pair);
  const inset = (head, line) => `# ${head}\n\nExample:\n\n    # include <${line}>\n`; await wait(); await write(inset('Build', 'vector')); const [further] = await born(); await wait(); await write(inset('Maths', 'cmath')); assert.notEqual((await born())[0], further, 'code that is set in is no heading');
  for (const row of (await app.loadMemoryRegistry(root)).filter(one => one.id.startsWith('agentmd-'))) await app.deleteMemory(row.id, 'global', root);
});

test('two projects are put together and one of two that are alike is to go: if one of the two is another one by now, or gone, nothing is done', async () => {
  const wait = () => new Promise(done => setTimeout(done, 5)), made = async () => { const [a, b] = [folder(), folder()]; for (const [cwd, id] of [[a, 'left'], [b, 'right']]) await save(cwd, id, { name: 'How we write', description: 'short sentences everywhere', body: 'Write short sentences everywhere.' }); const { similar } = await ask('/api/memory/folder', { cwd: a, action: 'preview', project: app.projectKeyForCwd(b) }); assert.equal(similar.length, 1, JSON.stringify(similar)); return { a, b, pair: similar[0] }; };
  const ids = async cwd => (await app.loadMemoryRegistry(cwd)).filter(row => row.scope === 'project').map(row => row.id).sort(), go = ({ a, b, pair }) => ask('/api/memory/folder', { cwd: a, action: 'merge', project: app.projectKeyForCwd(b), drop: [{ side: 'there', id: pair.there.id, pair }] });
  const fine = await made(); assert.equal((await go(fine)).ok, true); assert.deepEqual(await ids(fine.a), ['left']);
  const other = await made(); await app.deleteMemory('right', 'project', other.b); await wait(); await save(other.b, 'right', { description: 'something else entirely' }); let no = await go(other); assert.deepEqual([no.status, no.error?.code], [409, 'memory.note_changed']); assert.deepEqual([await ids(other.a), await ids(other.b)], [['left'], ['right']]);
  const gone = await made(); await app.deleteMemory('left', 'project', gone.a); no = await go(gone); assert.deepEqual([no.status, no.error?.code], [409, 'memory.note_changed']); assert.deepEqual([await ids(gone.a), await ids(gone.b)], [[], ['right']]);
  const edited = await made(); await wait(); await save(edited.b, 'right', { name: 'How we write', description: 'long ones, by now' }); assert.equal((await go(edited)).status, 409); assert.deepEqual(await ids(edited.b), ['right']);
  // Written into by hand, the lines at its top as they were.
  const byHand = await made(), file = (await app.loadMemoryRegistry(byHand.b)).find(row => row.id === 'right').file; await wait(); fs.appendFileSync(file, 'And one more line.\n'); assert.equal((await go(byHand)).status, 409); assert.match(fs.readFileSync(file, 'utf8'), /one more line/);
});

test('notes of another project are taken over from a list that is not the newest: another one that stands there by now stays', async () => {
  const [here, far] = [folder(), folder()]; for (const id of ['stays', 'goes']) await save(far, id); const list = (await app.__eval('listMemoryProjectGroups')(app.projectKeyForCwd(here))).find(row => row.projectKey === app.projectKeyForCwd(far)).items, shown = id => { const row = list.find(one => one.id === id); return { createdAt: row.createdAt, name: row.name }; }, take = id => ask('/api/memory/migrate', { id, fromKey: app.projectKeyForCwd(far), cwd: here, shown: shown(id) });
  await app.deleteMemory('stays', 'project', far); await new Promise(done => setTimeout(done, 5)); await save(far, 'stays', { description: 'quite another one' }); const no = await take('stays'); assert.deepEqual([no.status, no.error?.code || no.errorCode], [409, 'memory.note_changed'], JSON.stringify(no)); assert.equal((await take('goes')).ok, true);
  const ids = async cwd => (await app.loadMemoryRegistry(cwd)).filter(row => row.scope === 'project').map(row => row.id); assert.deepEqual([await ids(here), await ids(far)], [['goes'], ['stays']]);
});

test('the steward and the person each gave one, and the two are one now: it is the one of the person', async () => {
  const [a, b] = [folder(), folder()], made = (await app.createSession({ title: 'both', cwd: a })).id, key = app.projectKeyForCwd; for (const cwd of [a, b]) await save(cwd, 'same', { name: 'The same', description: 'word for word', body: 'word for word' }); const at = async cwd => { const row = (await app.loadMemoryRegistry(cwd)).find(one => one.id === 'same'); return { id: 'same', scope: 'project', projectKey: key(cwd), born: row.createdAt }; };
  assert.equal(await store(made, { act: 'give', entry: await at(a), by: 'steward', why: 'his' }, a), 'ok'); assert.equal(await store(made, { act: 'give', entry: await at(b), by: 'person' }, b), 'ok'); const merged = await app.changeMemoryFolder(a, { action: 'merge', project: key(b) }); assert.equal(merged.ok, true, JSON.stringify(merged));
  const session = await app.loadSession(made), view = await app.threadMemoryView(session, CONFIG), got = await next(session, a); assert.deepEqual([session.memoryPins.length, view.rows.map(row => [row.id, row.by, row.state]), got.entries.map(row => row.pinned?.by)], [2, [['same', 'person', 'given']], ['person']]);
});

test('a core memory is shown with the words that go along: two that differ only in them are told apart', async () => {
  const cwd = folder(), made = await app.createSession({ title: 'two rules', cwd }); for (const [id, coreSummary] of [['m1', 'metric'], ['m2', 'imperial']]) assert.equal((await app.saveMemory({ id, scope: 'project', type: 'preference', name: 'Units', description: 'Policy', body: 'b', core: true, coreSummary }, cwd)).ok, true);
  const thread = await app.loadSession(made.id), texts = (await app.threadMemoryView(thread, CONFIG)).rows.map(row => row.text).sort(); assert.deepEqual(texts, ['imperial', 'metric']);
});

test('a note for all projects goes into the project that its window showed, or nowhere; what is set in at the top of a note is no line of its own', async () => {
  const [a, b] = [folder(), folder()]; await save(b, 'z'); assert.equal((await app.saveMemory({ id: 'everywhere', scope: 'global', type: 'lesson', name: 'everywhere', description: 'd', body: 'b' }, a)).ok, true); const move = projectKey => ask('/api/memory', { memory: { id: 'everywhere', scope: 'project', type: 'lesson', name: 'everywhere', description: 'd', body: 'b' }, moveFromScope: 'global', projectKey, cwd: a }), at = async () => (await app.loadMemoryRegistry(a)).find(row => row.id === 'everywhere').scope;
  const was = app.projectKeyForCwd(a); assert.equal((await app.changeMemoryFolder(a, { action: 'join', project: app.projectKeyForCwd(b) })).ok, true); const no = await move(was); assert.deepEqual([no.status, await at()], [409, 'global'], JSON.stringify(no)); const yes = await move(app.projectKeyForCwd(b)); assert.equal(yes.ok, true, JSON.stringify(yes)); assert.equal(await at(), 'project');
  const text = '---\nname: n\ndescription: |\n  movedFrom: office\n  movedTo: home\nmovedFrom: global::x\n---\n\nbody\n'; assert.equal(app.__eval('memoryTextWithLines')(text, ['movedFrom'], ['movedFrom: global::y']), text.replace('global::x', 'global::y'));
});

test('a note was taken over into another project, another one was written under its id, and then the two projects are put together: what the thread had and had away is still the first one', async () => {
  const [a, b] = [folder(), folder()], key = app.projectKeyForCwd; await save(a, 'x', { description: 'the first' }); await save(b, 'z'); const made = (await app.loadMemoryRegistry(a)).find(row => row.id === 'x'), entry = { id: 'x', scope: 'project', projectKey: key(a), born: made.createdAt }, threads = {};
  for (const act of ['give', 'take']) { threads[act] = (await app.createSession({ title: act, cwd: a })).id; assert.equal(await store(threads[act], { act, entry, by: 'person' }, a), 'ok'); }
  assert.equal((await app.__eval('migrateMemory')('x', key(a), b)).ok, true); await new Promise(done => setTimeout(done, 5)); await save(a, 'x', { description: 'the second' }); const merged = await app.changeMemoryFolder(a, { action: 'merge', project: key(b) }); assert.equal(merged.ok, true, JSON.stringify(merged));
  const has = async act => (await next(await app.loadSession(threads[act]), a, 'the first and the second')).entries.map(row => row.description).sort(); assert.ok((await has('give')).includes('the first')); const left = await has('take'); assert.deepEqual([left.includes('the first'), left.includes('the second')], [false, true]);
  assert.deepEqual((await app.threadMemoryView(await app.loadSession(threads.give), CONFIG)).rows.map(row => [row.text, row.state]), [['the first', 'given']]);
});

test('two copies of one note with other words in them, in one project by now: a thread has the one that was its own, and keeps away the one that it had away', async () => {
  const [a, b] = [folder(), folder()], key = app.projectKeyForCwd; await save(a, 'units', { description: 'metric' }); const made = (await app.loadMemoryRegistry(a)).find(row => row.id === 'units'), other = path.join(path.dirname(path.dirname(made.file)), key(b), 'units.md'); fs.mkdirSync(path.dirname(other), { recursive: true }); fs.writeFileSync(other, fs.readFileSync(made.file, 'utf8').replaceAll('metric', 'imperial'));
  const threads = {}; for (const [name, cwd] of [['pinA', a], ['offA', a], ['listA', a], ['pinB', b], ['offB', b], ['listB', b]]) { const id = threads[name] = (await app.createSession({ title: name, cwd })).id, entry = { id: 'units', scope: 'project', projectKey: key(cwd), born: made.createdAt }; if (name.startsWith('list')) await app.mutateSession(id, live => { Object.assign(live, { memories: [entry], memoriesExplicit: true }); }, { saveOpts: { threadMemory: true } }); else assert.equal(await store(id, { act: name.startsWith('pin') ? 'give' : 'take', entry, by: 'person' }, cwd), 'ok'); }
  const merged = await app.changeMemoryFolder(a, { action: 'merge', project: key(b) }); assert.equal(merged.ok, true, JSON.stringify(merged)); assert.deepEqual((await app.loadMemoryRegistry(b)).filter(row => row.scope === 'project').map(row => row.description).sort(), ['imperial', 'metric']);
  const has = async (name, cwd, says) => (await next(await app.loadSession(threads[name]), cwd, says)).entries.map(row => row.description).sort(); assert.deepEqual([await has('pinA', a), await has('listA', a), await has('pinB', b), await has('listB', b)], [['metric'], ['metric'], ['imperial'], ['imperial']]);
  assert.deepEqual([await has('offA', a, 'units metric imperial'), await has('offB', b, 'units metric imperial')], [['imperial'], ['metric']]);
  // Its own is deleted: it does not get the copy instead, and the copy of one that it had away stays away.
  const own = (await app.loadMemoryRegistry(b)).find(row => row.description === 'metric'); assert.notEqual(own.id, 'units'); await app.deleteMemory(own.id, 'project', b); assert.deepEqual([await has('pinA', a), await has('listA', a), await has('offA', a, 'units metric imperial'), await has('pinB', b)], [[], [], [], ['imperial']]);
});

test('a chosen note of which only the day is known has moved into the other project, then the two are put together: taking another one away loses nothing', async () => {
  const [a, b] = [folder(), folder()], day = file => fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/createdAt: .*/, 'createdAt: 2026-02-02')), find = async (cwd, scope) => (await app.loadMemoryRegistry(cwd)).find(row => row.id === 'x' && row.scope === scope); await save(a, 'x', { description: 'of the first project' }); await save(a, 'y'); await save(b, 'z');
  assert.equal((await app.saveMemory({ id: 'x', scope: 'global', type: 'lesson', name: 'x', description: 'for all', body: 'b' }, a)).ok, true); day((await find(a, 'global')).file); const made = (await app.createSession({ title: 'chosen', cwd: a })).id; await app.mutateSession(made, live => { Object.assign(live, { memories: [{ id: 'x', scope: 'global', born: '2026-02-02' }, { id: 'y', scope: 'project', projectKey: app.projectKeyForCwd(a) }], memoriesExplicit: true }); }, { saveOpts: { threadMemory: true } });
  const moved = await app.moveMemoryScope({ id: 'x', scope: 'project', type: 'lesson', name: 'x', description: 'for all', body: 'b' }, 'global', b); assert.equal(moved.ok, true, JSON.stringify(moved)); const merged = await app.changeMemoryFolder(a, { action: 'merge', project: app.projectKeyForCwd(b) }); assert.equal(merged.ok, true, JSON.stringify(merged));
  const has = async () => (await next(await app.loadSession(made), a)).entries.map(row => row.description).sort(); assert.deepEqual(await has(), ['for all', 'says y']); assert.equal(await store(made, { act: 'take', entry: { id: 'y', scope: 'project', projectKey: app.projectKeyForCwd(a) }, by: 'person' }, a), 'ok'); assert.deepEqual(await has(), ['for all']);
});

test('a list chosen by hand is sent back as it is: each row still means its note, also one that went to all projects before its project was put together with another one', async () => {
  const wait = () => new Promise(done => setTimeout(done, 5)), [a, b] = [folder(), folder()], of = async (id, scope = 'project') => (await app.loadMemoryRegistry(a)).find(row => row.id === id && row.scope === scope); for (const id of ['x', 'y']) await save(a, id, { type: 'preference', description: 'the first ' + id }); await save(b, 'x', { description: 'of b' });
  const old = (await app.createSession({ title: 'old', cwd: a })).id, now = (await app.createSession({ title: 'now', cwd: a })).id, key = app.projectKeyForCwd(a), rows = async born => Promise.all(['x', 'y'].map(async id => ({ id, scope: 'project', projectKey: key, ...(born ? { born: (await of(id)).createdAt } : {}) })));
  for (const [id, born] of [[old, false], [now, true]]) await app.mutateSession(id, async live => { Object.assign(live, { memories: await rows(born), memoriesExplicit: true }); }, { saveOpts: { threadMemory: true } });
  const moved = await app.moveMemoryScope({ id: 'x', scope: 'global', type: 'preference', name: 'Name x', description: 'the first x', body: 'Text x' }, 'project', a); assert.equal(moved.ok, true, JSON.stringify(moved)); await wait(); await save(a, 'x', { description: 'the second x' }); const merged = await app.changeMemoryFolder(a, { action: 'merge', project: app.projectKeyForCwd(b) }); assert.equal(merged.ok, true, JSON.stringify(merged));
  const means = async id => (await next(await app.loadSession(id), a)).entries.map(row => row.description).sort();
  for (const id of [old, now]) { const before = await means(id); assert.deepEqual(before, ['the first x', 'the first y'], id === old ? 'from before 4.0' : ''); const { fields } = await ask('/api/session/memory-view?sessionId=' + id), sent = await ask('/api/session/memories', { sessionId: id, memories: fields.memories, rev: fields.memoryRevision }); assert.deepEqual([sent.ok, sent.leftOut], [true, undefined], JSON.stringify(sent)); assert.deepEqual(await means(id), before); } await app.deleteMemory('x', 'global', a);
});

test('the list of a thread is of one moment: what is stored while it is put together is not half in it, so a list made from it is refused', async () => {
  const cwd = folder(), made = await app.createSession({ title: 'one moment', cwd }); await save(cwd, 'rule', { type: 'preference', core: true }); await app.mutateSession(made.id, live => { live.engineRoute = { engine: 'claude', agentCliType: 'claude' }; live.claudeSessionId = 'c1'; live.turnSeq = 1; }); const session = await app.__eval('threadForMemory')(made.id), rule = (await app.loadMemoryRegistry(cwd)).find(row => row.id === 'rule');
  app.__eval('globalThis.__reads = loadMemoryRegistry; loadMemoryRegistry = async (...args) => { const got = await globalThis.__reads(...args), then = globalThis.__then; globalThis.__then = null; await then?.(); return got; }'); let view; try { app.__eval('globalThis').__then = () => store(made.id, { act: 'take', entry: { id: 'rule', scope: 'project', born: rule.createdAt }, by: 'person' }, cwd); view = await app.threadMemoryView(session, CONFIG); } finally { app.__eval('loadMemoryRegistry = globalThis.__reads'); }
  assert.deepEqual([view.rows.map(row => row.id), view.fields.memoryExclusions], [['rule'], []]); const sent = await ask('/api/session/memories', { sessionId: made.id, memories: view.rows.map(({ id, scope, born }) => ({ id, scope, born })), rev: view.fields.memoryRevision }); assert.deepEqual([sent.status, (await app.loadSession(made.id)).memoryExclusions.length], [409, 1]);
});

test('a folder of memories that cannot be read at this moment is no empty one: nothing is given, and it says so; one file that is held by another program is not gone', async () => {
  const cwd = folder(), made = await app.createSession({ title: 'T', cwd }); for (const id of ['x', 'y']) await save(cwd, id, { type: 'preference' }); for (const id of ['x', 'y']) assert.equal(await store(made.id, { act: 'give', entry: { id, scope: 'project', projectKey: app.projectKeyForCwd(cwd) }, by: 'person' }, cwd), 'ok');
  const thread = await app.loadSession(made.id), fsp = fs.promises, real = { readdir: fsp.readdir, stat: fsp.stat }, held = () => Object.assign(new Error('held'), { code: 'EIO' }), view = async () => { const got = await app.threadMemoryView(thread, CONFIG); return [got.count, got.rows.map(row => row.id + ' ' + row.state).sort()]; }; assert.deepEqual(await view(), [2, ['x given', 'y given']]);
  const dir = path.dirname((await app.loadMemoryRegistry(cwd)).find(row => row.id === 'x').file);
  fsp.readdir = async (at, ...more) => { if (path.resolve(String(at)) === path.resolve(dir)) throw held(); return real.readdir.call(fsp, at, ...more); };
  try { const got = await next(thread, cwd); assert.deepEqual([got.ids, got.status.mode, got.status.checked, await view()], [[], 'unavailable', false, [0, ['x sealed', 'y sealed']]]); assert.equal((await app.__eval('ThreadMemoryHooks').libraryNow(lib([]), cwd)).unread, true);
    // The other folder can be read: a request gets nothing from that one either, and the list does not say that it does.
    await app.saveMemory({ id: 'for-all', scope: 'global', type: 'preference', name: 'For all', description: 'd', body: 'b', core: true }, cwd); const all = await app.threadMemoryView(thread, CONFIG); assert.deepEqual([all.count, all.lookedUp, all.rows.find(row => row.id === 'for-all').state, (await next(thread, cwd)).coreEntries.length], [0, false, 'sealed', 0]); } finally { fsp.readdir = real.readdir; }
  fsp.stat = async (at, ...more) => { if (path.basename(String(at)) === 'x.md') throw held(); return real.stat.call(fsp, at, ...more); }; try { assert.deepEqual(await view(), [2, ['for-all given', 'x sealed', 'y given']]); } finally { fsp.stat = real.stat; } await app.deleteMemory('for-all', 'global', cwd); assert.deepEqual(await view(), [2, ['x given', 'y given']]);
});

test('two folders are put together: what differs stays twice, each thread keeps its own one; where the same words were written down twice, both threads have the one that is left', async () => {
  const [a, b] = [folder(), folder()], ids = {}, wait = () => new Promise(done => setTimeout(done, 5)); for (const [name, cwd] of [['a', a], ['b', b]]) { await save(cwd, 'same', { type: 'preference' }); await wait(); await save(cwd, 'other', { type: 'preference', description: 'as ' + name + ' says it' }); await wait(); }
  for (const [name, cwd] of [['a', a], ['b', b]]) { ids[name] = (await app.createSession({ title: name, cwd })).id; const notes = await app.loadMemoryRegistry(cwd); for (const id of ['same', 'other']) assert.equal(await store(ids[name], { act: 'give', entry: { id, scope: 'project', projectKey: app.projectKeyForCwd(cwd), born: notes.find(row => row.id === id).createdAt }, by: 'person' }, cwd), 'ok'); }
  let told = 0; const stop = app.RUYI_EVENTS.subscribe(name => { if (name === 'thread.memory') told++; }); await app.changeMemoryFolder(b, { action: 'preview', project: app.projectKeyForCwd(a) }); assert.equal(told, 0);
  const merged = await app.changeMemoryFolder(b, { action: 'merge', project: app.projectKeyForCwd(a) }); assert.equal(merged.ok, true, JSON.stringify(merged)); assert.ok(told > 0, 'the open windows ask again what their thread has'); stop?.(); const notes = await app.loadMemoryRegistry(a); assert.equal(notes.filter(row => row.scope === 'project').length, 3, notes.map(row => row.id).join());
  for (const [name, cwd] of [['a', a], ['b', b]]) { const view = await app.threadMemoryView(await app.loadSession(ids[name]), CONFIG); assert.deepEqual(view.rows.map(row => [row.title, row.text, row.state]).sort(), [['Name other', 'as ' + name + ' says it', 'given'], ['Name same', 'says same', 'given']], name); }
  // It stays so when that one is edited and moved.
  const left = notes.find(row => row.id === 'same'); await save(a, 'same', { type: 'preference', description: 'edited' }); assert.equal((await app.moveMemoryScope({ id: 'same', scope: 'global', type: 'preference', name: 'Name same', description: 'edited', body: 'Text same' }, 'project', a)).ok, true, left.id);
  for (const [name, cwd] of [['a', a], ['b', b]]) assert.ok((await app.threadMemoryView(await app.loadSession(ids[name]), CONFIG)).rows.some(row => row.id === 'same' && row.scope === 'global' && row.state === 'given'), name + cwd.slice(-3)); await app.deleteMemory('same', 'global', a);
});

test('a note can be called like something that each object has: its project is put together with another one all the same', async () => {
  const [a, b] = [folder(), folder()]; for (const [cwd, text] of [[a, 'one'], [b, 'two']]) await save(cwd, 'constructor', { description: text }); const merged = await app.changeMemoryFolder(b, { action: 'merge', project: app.projectKeyForCwd(a) }); assert.equal(merged.ok, true, JSON.stringify(merged));
  assert.deepEqual((await app.loadMemoryRegistry(b)).filter(row => row.scope === 'project').map(row => row.description).sort(), ['one', 'two']);
});

test('a row means one note also where two of them stand side by side: the old pin goes alone, and another project neither hides a note nor loses its own', async () => {
  const old = '2026-01-01T00:00:00.000Z', now = '2026-02-02T00:00:00.000Z', own = { id: 'x', scope: 'project', projectKey: HERE }, pins = [{ ...own, born: old, by: 'steward', why: '', at: '' }, { ...own, born: now, by: 'person', why: '', at: '' }];
  const after = app.changeThreadMemory({ memoryPins: pins }, { act: 'take', entry: pins[0], by: 'steward' }, lib([{ id: 'x', createdAt: now }])).fields; assert.deepEqual(after.memoryPins.map(row => [row.born, row.by]), [[now, 'person']]);
  const cwd = folder(), far = 'b'.repeat(16); await save(cwd, 'x'); const key = app.projectKeyForCwd(cwd), note = (await app.loadMemoryRegistry(cwd)).find(row => row.id === 'x'), made = await app.createSession({ title: 'T', cwd }), here = { id: 'x', scope: 'project', projectKey: key, born: note.createdAt };
  await app.mutateSession(made.id, thread => { Object.assign(thread, { memoriesExplicit: true, memories: [{ id: 'x', scope: 'project', projectKey: far }, here] }); }, { saveOpts: { threadMemory: true } });
  const thread = await app.loadSession(made.id); assert.deepEqual((await next(thread, cwd)).ids, ['x'], 'the one of this project goes along'); assert.equal((await app.threadMemoryView(thread, CONFIG)).count, 1);
  assert.equal(await store(made.id, { act: 'take', entry: here, by: 'person' }, cwd), 'ok'); assert.deepEqual((await app.loadSession(made.id)).memories.map(row => row.projectKey), [far], 'the other project keeps its own');
});

test('the list shows what goes along: neither an old pin whose note is gone nor one of the steward that rests hides a note', async () => {
  const cwd = folder(), made = await app.createSession({ title: 'T', cwd }), view = async choices => app.threadMemoryView(await app.loadSession(made.id), CONFIG, choices), key = app.projectKeyForCwd(cwd); for (const id of ['plain', 'rule']) { await save(cwd, id, id === 'rule' ? { type: 'preference', core: true } : {}); assert.equal(await store(made.id, { act: 'give', entry: { id, scope: 'project', projectKey: key }, by: 'steward', why: 'w' }, cwd), 'ok'); }
  for (const id of ['plain', 'rule']) await app.deleteMemory(id, 'project', cwd); await new Promise(done => setTimeout(done, 5)); await save(cwd, 'plain'); await save(cwd, 'rule', { type: 'preference', core: true });
  const now = await view(true); assert.deepEqual(now.rows.map(row => [row.id, row.by, row.state]), [['plain', 'steward', 'gone'], ['rule', 'steward', 'gone'], ['rule', 'core', 'given']]); assert.equal(now.count, 1); assert.deepEqual(now.choices.filter(row => row.scope === 'project').map(row => row.id), ['plain'], 'it can be added');
  // He gives one; the person then chooses by hand, and that one is among them.
  const other = (await app.createSession({ title: 'T', cwd })).id, entry = { id: 'plain', scope: 'project', projectKey: key }; for (const change of [{ act: 'give', entry, by: 'steward' }, { act: 'off', by: 'person' }, { act: 'allow', entry, by: 'person' }]) assert.equal(await store(other, change, cwd), 'ok');
  const chosen = await app.loadSession(other), shown = await app.threadMemoryView(chosen, CONFIG); assert.deepEqual([(await next(chosen, cwd)).ids, shown.count, shown.rows.map(row => [row.id, row.by, row.state])], [['plain'], 1, [['plain', 'person', 'given']]]);
});

test('a change of what a thread remembers and a turn that saves at the same moment: neither loses anything; a thread that was deleted takes nothing and nobody is told that it did', async () => {
  const cwd = folder(); await save(cwd, 'n'); const entry = { id: 'n', scope: 'project', projectKey: app.projectKeyForCwd(cwd) }, made = await app.createSession({ title: 'T', cwd }), turn = await app.loadSession(made.id); Object.assign(turn, { turnSeq: 1, providerHistoryCursor: 1 }); turn.messages.push({ role: 'user', content: 'hello' }); turn.providerHistory.push({ role: 'user', content: 'hello' });
  // Whoever reads the whole thread first and writes it afterwards has the turn in between.
  globalThis.__between = null; app.__eval('(real => { loadSession = async (...args) => { const thread = await real(...args), happens = globalThis.__between; globalThis.__between = null; if (happens) await happens(); return thread; }; })(loadSession)');
  globalThis.__between = () => app.saveSession(turn); assert.equal(await store(made.id, { act: 'take', entry, by: 'person' }, cwd), 'ok'); if (globalThis.__between) { globalThis.__between = null; await app.saveSession(turn); }
  const both = await app.loadSession(made.id); assert.deepEqual([both.turnSeq, both.providerHistoryCursor, both.messages.length, both.memoryExclusions.map(row => row.id)], [1, 1, 1, ['n']]);
  // Another program has written something into the file that is no thread: the turn that saves next does not take "nothing is taken away" from it.
  const late = await app.loadSession(made.id); assert.equal(await store(made.id, { act: 'give', entry, by: 'person' }, cwd), 'ok'); assert.equal(await store(made.id, { act: 'take', entry, by: 'person' }, cwd), 'ok');
  for (const text of ['{}', 'null']) { fs.writeFileSync(path.join(app.paths.sessions, made.id + '.json'), text); await app.saveSession(late); assert.deepEqual((await app.loadSession(made.id)).memoryExclusions.map(row => row.id), ['n'], text); }
  fs.rmSync(path.join(app.paths.sessions, made.id + '.json')); await app.saveSession(Object.assign(late, { memoryExclusions: [] })); assert.deepEqual((await app.loadSession(made.id)).memoryExclusions.map(row => row.id), ['n'], 'the file is gone');
  // The file of this thread has the head of another one in it: a change of this one does not go there.
  const other = await app.createSession({ title: 'other', cwd }); fs.copyFileSync(path.join(app.paths.sessions, other.id + '.json'), path.join(app.paths.sessions, made.id + '.json')); assert.equal(await app.__eval('threadForMemory')(made.id), null); assert.equal((await app.__eval('threadForMemory')(other.id)).id, other.id);
  const untouched = fs.readFileSync(path.join(app.paths.sessions, made.id + '.json'), 'utf8'); assert.equal(await store(made.id, { act: 'take', entry, by: 'person' }, cwd), 'not_found', 'put there after it was asked for'); assert.equal(fs.readFileSync(path.join(app.paths.sessions, made.id + '.json'), 'utf8'), untouched);
  const gone = await app.createSession({ title: 'T', cwd }), heard = [], stop = app.RUYI_EVENTS.subscribe((name, data) => { if (name === 'thread.memory') heard.push(data.sessionId); }), library = await app.loadMemoryRegistry(cwd), bury = () => app.__eval('sessionDeleteTombstones').set(gone.id, { at: Date.now() + 1000 });
  globalThis.__between = bury; app.__eval('(real => { readSessionHeadText = async id => { const text = await real(id), happens = globalThis.__between; globalThis.__between = null; if (happens) await happens(); return text; }; })(readSessionHeadText)');
  const done = await app.storeThreadMemories(gone.id, [{ act: 'take', entry, by: 'person' }], cwd, library); assert.deepEqual([done.ok, done.refused, heard], [false, 'not_found', []]); stop?.();
});

test('other threads write to the library all the time: what this one is given for sure stays; a helper works beside the turn with its own copy of the thread', async () => {
  const cwd = folder(), made = await app.createSession({ title: 'T', cwd }); await save(cwd, 'rule', { type: 'preference', core: true }); await save(cwd, 'mine'); assert.equal(await store(made.id, { act: 'give', entry: { id: 'mine', scope: 'project', projectKey: app.projectKeyForCwd(cwd) }, by: 'person' }, cwd), 'ok'); const session = await app.loadSession(made.id);
  let n = 0, busy = false; globalThis.__write = async () => { if (busy || n > 20) return; busy = true; await save(cwd, 'noise-' + n++); busy = false; };
  app.__eval('(real => { globalThis.__load = real; loadMemoryRegistry = async (...args) => { const rows = await real(...args); await globalThis.__write(); return rows; }; })(loadMemoryRegistry)');
  try { const got = await app.resolveMemoryPreflight(session, cwd, 'x', undefined, CONFIG); assert.ok(n > 1, String(n)); assert.deepEqual([got.coreEntries.map(row => row.id), got.entries.some(row => row.id === 'mine')], [['rule'], true], JSON.stringify(got.status)); } finally { app.__eval('loadMemoryRegistry = globalThis.__load'); }
  app.activeChildren.set(made.id, { session, state: 'running' }); try { const beside = { ...session }; assert.equal((await app.resolveMemoryPreflight(beside, cwd, 'x', undefined, CONFIG, {})).status.mode, 'stale', 'somebody else who has another copy is late');
    assert.deepEqual((await app.resolveMemoryPreflight(beside, cwd, 'x', undefined, CONFIG, { beside: true })).coreEntries.map(row => row.id), ['rule']); } finally { app.activeChildren.delete(made.id); }
});

test('taken away from a list chosen by hand while the thread has another project: version 3.5 does not hand it out when it comes back', () => {
  const B = 'b'.repeat(16), row = { id: 'x', scope: 'project', projectKey: HERE, born: '2026-01-01T00:00:00.000Z' }, here = { id: 'y', scope: 'project', projectKey: B, born: '2026-02-02T00:00:00.000Z' };
  const away = app.changeThreadMemory({ memoriesExplicit: true, memories: [row, here] }, { act: 'take', entry: row, by: 'person' }, app.threadMemoryLibrary(Object.assign([{ id: 'y', scope: 'project', createdAt: here.born }], { sealed: [] }), B)).fields; assert.deepEqual([away.memories.map(one => one.id), away.memoryExclusions.map(one => one.id)], [['y'], ['x']]);
});

test('a thread is stored and known once it has everything it begins with: nobody can change a half made one, and one that is not finished is not there', async () => {
  const cwd = folder(); await save(cwd, 'm'); const seen = [], stop = app.RUYI_EVENTS.subscribe((name, data) => { if (name === 'thread.created') seen.push([data.sessionId, data.title]); }), file = id => path.join(app.paths.sessions, id + '.json'), entry = { id: 'm', scope: 'project', projectKey: app.projectKeyForCwd(cwd) };
  const made = await app.openThread({ by: 'steward', title: 'T', cwd, shape: async session => { assert.deepEqual([fs.existsSync(file(session.id)), seen], [false, []]); assert.equal(await store(session.id, { act: 'take', entry, by: 'person' }, cwd), 'not_found'); session.memoryPins = [pin('m')]; session.memoryExclusions = [{ id: 'old', scope: 'project' }]; } });
  const thread = await app.loadSession(made.id); assert.deepEqual([thread.memoryPins.map(row => row.id), thread.memoryExclusions.map(row => row.id), thread.createdBy, seen], [['m'], ['old'], 'steward', [[made.id, 'T']]]);
  let id = ''; await assert.rejects(app.openThread({ by: 'user', title: 'broken', cwd, shape: session => { id = session.id; throw new Error('no folder'); } }), /no folder/); assert.ok(id); assert.deepEqual([fs.existsSync(file(id)), seen.length], [false, 1]); stop?.();
});

test('more than 256 cannot be kept away one by one: said, not forgotten', async () => {
  const entry = id => ({ id, scope: 'global' }), off = Array.from({ length: 256 }, (_, i) => entry('n' + i)), take = memoryExclusions => app.changeThreadMemory({ memoryExclusions }, { act: 'take', entry: entry('one-more'), by: 'person' }, NONE);
  assert.equal(take(off).refused, 'too_many_off'); assert.equal(take(off.slice(1)).fields.memoryExclusions.length, 256);
});

test('two that contradict each other, and one that was replaced, say so also when they are given on purpose', async () => {
  const cwd = folder(), config = { ...CONFIG }; for (const id of ['a1', 'b1', 'new', 'old']) await save(cwd, id);
  for (const [type, from, to] of [['contradicts', 'a1', 'b1'], ['supersedes', 'new', 'old']]) { const made = await app.proposeMemoryRelation({ type, from, to, scope: 'project' }, cwd); assert.equal((await app.confirmMemoryRelation(made.relation.id, cwd)).ok, true); }
  const session = { id: 't', cwd, messages: [], memoryPins: ['a1', 'b1', 'old'].map(id => pin(id)) }, got = await next(session, cwd), conflicts = await app.buildMemoryConflictMap(cwd), text = app.buildMemoryTurnSection(got.entries, 'openai', config, conflicts, got.status);
  assert.match(text, /\[a1\]\(project\):says a1 \[冲突:见 b1\] — /); assert.match(text, /\[b1\]\(project\):says b1 \[冲突:见 a1\] — /); assert.match(text, /\[old\]\(project\):says old \[已被 new 取代\] — /);
  const note = app.getPromptPack('zh-CN').memorySupersededNote; assert.equal(text.split(note).length, 2, 'what the mark means is said once'); assert.ok(!app.buildMemoryTurnSection(got.entries.filter(row => row.id !== 'old'), 'openai', config, conflicts, got.status).includes(note));
  // The page measures with the same marks: where one fits only without them, both say that it does not fit.
  for (const id of ['l1', 'l2', 'l3', 'l4']) await save(cwd, id, { description: id.repeat(70) }); const many = { ...session, memoryPins: [...session.memoryPins, ...['l1', 'l2', 'l3', 'l4'].map(id => pin(id))] }, rows = (await next(many, cwd)).entries.filter(row => row.pinned);
  const left = (cap, marks) => app.renderGivenMemories(rows, 'openai', { ...config, memoryIndexCharCapV1: cap }, marks).left.length, cap = Array.from({ length: 1500 }, (_, i) => 500 + i).find(size => left(size, conflicts) !== left(size, null));
  assert.ok(cap, 'there is such a size'); const at = { ...config, memoryIndexCharCapV1: cap }, sent = left(cap, conflicts); assert.equal((await app.threadMemoryView(many, at)).rows.filter(row => row.state === 'no_room').length, sent);
});

test('the page can find each of them, however many there are; the head of the thread is enough for the list', async () => {
  const cwd = folder(); await save(cwd, 'first'); const dir = app.memoryProjectDir(cwd), sample = fs.readFileSync(path.join(dir, 'first.md'), 'utf8'); for (let i = 0; i < 620; i++) fs.writeFileSync(path.join(dir, 'n' + i + '.md'), sample.replaceAll('first', i === 619 ? 'needle ' + 'x'.repeat(400) : 'n' + i));
  const made = await app.createSession({ title: 'T', cwd }); await app.mutateSession(made.id, fresh => { fresh.engineRoute = { engine: 'openai', providerId: 'fake', model: 'fake' }; }, { writer: 'test' });
  const view = await app.threadMemoryView(await app.readSessionRouteHead(made.id), CONFIG, true); assert.equal(view.choices.filter(row => row.scope === 'project').length, 621); const needle = view.choices.find(row => row.title.includes('needle')); assert.ok(needle && (needle.title + needle.text).length <= 320, 'long texts are cut');
  let whole = 0; globalThis.__whole = () => { whole++; }; app.__eval('(real => { loadSession = (...args) => { globalThis.__whole(); return real(...args); }; })(loadSession)');
  const head = await app.__eval('threadForMemory')(made.id); assert.deepEqual([head.id, whole], [made.id, 0]); assert.equal(await app.__eval('threadForMemory')('sess_nowhere'), null);
  await app.mutateSession(made.id, fresh => { delete fresh.engineRoute; fresh.messages.push({ role: 'assistant', content: 'x', turnSeq: 1, engine: 'openai', providerId: 'fake', model: 'fake' }); }, { writer: 'test' }); const file = await app.readSessionRouteHead(made.id); whole = 0;
  const old = await app.__eval('threadForMemory')(made.id); assert.equal(old.id, made.id); assert.equal(whole, file.engineRoute ? 0 : 1, 'a thread from before each one kept its service is read whole');
});

test('only the sentences that are asked for are looked through for passwords', async () => {
  await knows(Array.from({ length: 40 }, (_, i) => ({ id: SMEM(i + 1), text: 'sentence ' + i }))); let looked = 0; globalThis.__looked = () => { looked++; };
  app.__eval('(real => { memoryProposalLooksSensitive = (...args) => { globalThis.__looked(); return real(...args); }; })(memoryProposalLooksSensitive)');
  const rows = await app.__eval('stewardEntriesForThread')({ pins: [{ id: SMEM(3), scope: 'steward', by: 'steward' }], cwd: root, config: CONFIG }); assert.deepEqual([rows.length, rows[0].state, looked], [1, 'given', 1]);
  assert.equal(await app.__eval('stewardEntriesCurrent')([rows[0].entry], root), true); assert.equal(looked, 2);
});

test('the open page hears of a change in the library and in what the steward knows; several changes of a thread are one', async () => {
  const cwd = folder(), heard = [], stop = app.RUYI_EVENTS.subscribe((name, data) => { if (name === 'thread.memory') heard.push(data.sessionId || ''); }), count = async work => { heard.length = 0; await work(); return heard.join() || heard.length; };
  assert.equal(await count(() => save(cwd, 'one')), 1); await save(cwd, 'two'); assert.equal(await count(() => app.deleteMemory('one', 'project', cwd)), 1); assert.equal(await count(() => knows([{ id: SMEM(1), text: 'x' }])), 1);
  await save(cwd, 'three'); const made = await app.createSession({ title: 'T', cwd }), registry = await app.loadMemoryRegistry(cwd), give = id => ({ act: 'give', entry: { id, scope: 'project' }, by: 'steward' });
  let writes = 0; globalThis.__writes = () => { writes++; }; app.__eval('(real => { writeSessionHead = (...args) => { globalThis.__writes(); return real(...args); }; })(writeSessionHead)');
  assert.equal(await count(async () => { const done = await app.storeThreadMemories(made.id, [give('two'), give('three'), give('two')], cwd, registry); assert.deepEqual(done.results.map(row => Object.keys(row)[0]), ['fields', 'fields', 'unchanged']); assert.equal(done.session.memoryPins.length, 2); }), made.id); assert.equal(writes, 1);
  if (typeof stop === 'function') stop();
});

test('a summary is asked to leave the memories out: it stays, they can be taken away', async () => {
  for (const locale of ['zh-CN', 'en-US']) {
    let asked = ''; const owner = {}; app.__eval('summaryRequestBuilders').set(owner, ({ instruction }) => { asked = instruction; return null; });
    const config = { ...CONFIG, locale, summaryPromptI18nV1: true }; assert.equal(await app.__eval('prefixSummaryCall')(owner, CONFIG.providers[0], [], { model: 'fake', config, auxCtx: { trigger: 'test' }, upto: 0 }), null);
    assert.match(asked, app.__eval('summaryPromptIsEnglish')(config) ? /Leave out what stands in <workbench-memory/ : /写在 <workbench-memory…> 几段里的是工作台记忆[^\n]*不要写进摘要/);
  }
});

// ── the page ──
const ask = async (pathname, body, headers = {}) => {
  app.RUNTIME.token = 't'; const sent = { method: body ? 'POST' : 'GET', url: pathname, headers: { host: '127.0.0.1:' + app.RUNTIME.port, 'x-wcw-token': 't', ...headers }, socket: { remoteAddress: '127.0.0.1' } }, req = body ? Object.assign(require('node:stream').Readable.from([Buffer.from(JSON.stringify(body))]), sent) : sent;
  let answer, status; await app.handleApi(req, { writeHead(code) { status = code; this.headersSent = true; }, end(text) { answer = JSON.parse(text); this.writableEnded = true; } }, pathname.split('?')[0]); return { ...answer, status };
};
test('a gift with a new thread or a relay can be taken back independently of the turn', async () => {
  const cwd = folder(), settings = await app.__eval('readConfig')(), write = app.__eval('writeConfig');
  for (const id of ['first', 'second', 'third', 'requested']) await save(cwd, id);
  await write({ ...settings, defaultWorkspace: cwd, stewardRightsV1: 'free', permissionMode: 'bypass', stewardThreadBriefV1: false });
  const hooks = app.__eval('StewardHooks'), asked = hooks.userAskedFor;
  // One look for all that is given, as the check judges it: what was not asked for makes the whole not asked for. It answers only after the start: a start that waits for it gives up here and is seen in the list.
  const went = globalThis.__went = [], looked = [];
  hooks.userAskedFor = async (_, quote, want) => {
    let late; await Promise.race([globalThis.__started.promise, new Promise(done => { late = setTimeout(() => { went.push('the start waits'); done(); }, 5000); })]); clearTimeout(late); went.push(want.give.length); looked.push(await app.__eval('stewardCheckAction')(want));
    return { asked: want.give.every(text => text.includes('requested')), answered: true };
  };
  app.__eval('globalThis.__launch = stewardLaunchTurn; stewardLaunchTurn = () => globalThis.__went.push("start") && (globalThis.__started.resolve(), true) && Object.assign(Promise.resolve({ran:true}), { registration: Promise.resolve({ rewindTargetTurnSeq: 1 }), began: () => true })');
  try {
    const call = (tool, args, ...ids) => (globalThis.__started = Promise.withResolvers()) && app.__eval('toolCall')(tool, { ...args, memories: ids.map(id => ({ id })) },
      { session: { id: 'steward', kind: 'steward', messages: [], turnSeq: ++round }, trigger: 'user' });
    const fresh = 'steward_thread_new', relay = 'steward_thread_continue';
    const open = await call(fresh, { brief: { userText: 'report' }, relatedSessionId: (await app.createSession({ cwd })).id }, 'first', 'second');
    assert.equal(open.ok, true, JSON.stringify(open));
    const sessionId = open.sessionId, input = { sessionId, message: 'next' }, sent = await call(relay, input, 'third', 'missing', 'requested');
    assert.equal(sent.ok, true, JSON.stringify(sent));
    const [card] = await app.__eval('stewardToldRows')([{ name: relay, input, result: sent }]);
    const { appendMemoryReceipt } = await import(require('node:url').pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/steward-settings-receipt.js')).href);
    require('../lib/page-dom').install();
    const draw = row => {
      const host = document.createElement('div');
      appendMemoryReceipt(host, row, { t: key => key, api: (url, options) => ask(url, JSON.parse(options.body)) });
      return host.children.map(box => async () => { await box.children[1].onclick(); return box.children[2].textContent; });
    };
    const a = draw({ tool: fresh, result: open }), b = draw({ tool: fresh, result: open }), c = draw(card);
    assert.deepEqual([open.undoRef.kind, sent.undoRef.kind, a.length, c.length], ['thread_new', 'turn', 2, 2]);
    assert.deepEqual(went, ['start', 2, 'start', 2]);
    assert.match(looked[0], /新开的任务.*first.*second/); assert.ok(!looked[0].includes('「」'), 'it has no name yet, and the one who looks is told so: ' + looked[0]);
    const wanted = await call(fresh, { brief: { userText: 'report, and remember what I requested' }, relatedSessionId: sessionId }, 'requested');
    assert.deepEqual([wanted.memories.given.map(row => row.id), draw({ tool: fresh, result: wanted }).length], [['requested'], 0], 'the person asked for it');
    assert.equal(await a[0](), 'memoryReceipt.done');
    assert.equal(await b[0](), 'memoryReceipt.absent');
    await save(cwd, 'second', { description: 'edited' });
    assert.equal(await a[1](), 'memoryReceipt.changed');
    assert.deepEqual((await app.loadSession(sessionId)).memoryPins.map(row => row.id), ['second', 'third', 'requested']);
    await app.__eval('deleteSession')(sessionId);
    assert.equal(await c[0](), 'memoryReceipt.gone');
  } finally { app.__eval('stewardLaunchTurn = globalThis.__launch'); hooks.userAskedFor = asked; await write(settings); }
});

test('a free gift on the decision page and the conversation card can be taken back once, by the person', async () => {
  const cwd = folder(), { id: sessionId } = await app.createSession({ title: 'Report', cwd });
  for (const id of ['first', 'second', 'third']) await save(cwd, id);
  const tool = 'steward_thread_memory_set', give = (...ids) => app.__eval('toolCall')(tool, { sessionId, give: ids.map(id => ({ id })) },
    { session: { id: 'steward', kind: 'steward', messages: [], turnSeq: ++round }, trigger: 'user' });
  const settings = await app.__eval('readConfig')(), write = app.__eval('writeConfig');
  await write({ ...settings, stewardRightsV1: 'free', permissionMode: 'bypass' });
  try {
    const first = await give('first', 'second'), next = await give('third');
    assert.equal(first.ok, true, JSON.stringify(first)); assert.equal(next.ok, true, JSON.stringify(next));
    const decisions = (await app.__eval('stewardDecisionsRead')({ sessionId })).rows;
    const cards = await app.__eval('stewardToldRows')([first, next].map(result => ({ name: tool, input: { sessionId }, result })));
    assert.equal(cards.length, 2, 'each successful gift has its own receipt');
    assert.deepEqual(decisions[1].undoRef, cards[0].result.undoRef);
    const { appendMemoryReceipt, appendDecisionReceipt } = await import(require('node:url').pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/steward-settings-receipt.js')).href);
    require('../lib/page-dom').install();
    const render = (row, locale) => {
      const host = document.createElement('div'), words = require('../../ruyi-workbench/app/public/locales/' + locale + '.json');
      const t = (key, params) => words[key].replace(/{{(\w+)}}/g, (_, name) => params[name]);
      const append = row.result ? appendMemoryReceipt : appendDecisionReceipt;
      append(host, row, { t, api: async (url, options) => { const answer = await ask(url, JSON.parse(options.body)); assert.equal(answer.status, 200); return answer; } });
      return host.children.map(box => box.children);
    };
    const en = render(cards[0], 'en-US'), zh = render(decisions[1], 'zh-CN');
    assert.equal(en.length, 2); assert.equal(zh.length, 2);
    for (const [line, button] of [en[0], zh[0]]) { assert.match(line.textContent, /Report/); assert.match(line.textContent, /Name first/); assert.equal(button.tagName, 'BUTTON'); }
    assert.equal(en[0][1].textContent, 'Take back'); assert.equal(zh[0][1].textContent, '撤回');
    const press = async ([, button, status], expected) => { await button.onclick(); assert.match(status.textContent, expected); };
    await press(en[0], /taken back/i); await press(zh[0], /已经/);
    assert.equal((await give('first')).skipped[0].reason, 'excluded_by_person');
    await save(cwd, 'second', { description: 'new meaning' }); await press(en[1], /changed/i);
    const now = await app.loadSession(sessionId);
    assert.deepEqual(now.memoryPins.map(row => row.id), ['second', 'third']);
    assert.deepEqual(now.memoryExclusions.map(row => row.id), ['first']);
    await store(sessionId, { act: 'give', entry: now.memoryPins[1], by: 'person' }, cwd);
    await press(render(cards[1], 'en-US')[0], /changed/i);
    assert.equal((await app.loadSession(sessionId)).memoryPins[1].by, 'person');
    await knows([{ id: SMEM(7), text: 'Prefer short answers' }]);
    const own = await give(SMEM(7));
    await press(render({ tool, result: own }, 'en-US')[0], /taken back/i);
    assert.equal((await give(SMEM(7))).skipped[0].reason, 'excluded_by_person');
    await app.__eval('deleteSession')(sessionId); await press(zh[1], /线程.*不在/);
    assert.equal(await app.loadSession(sessionId), null);
  } finally { await write(settings); }
});

test('the page: an answer that is on its way while the person goes to another thread and back is not shown after a newer one', async () => {
  const { threadMemoryIsNewest: newest } = await import(require('node:url').pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/thread-memory.js')).href), at = memoryAsOf => ({ memoryAsOf });
  assert.deepEqual([newest('a', at(20)), newest('b', at(30)), newest('a', at(10)), newest('a', at(20)), newest('b', at(29)), newest('a', {})], [true, true, false, true, false, true]);
});

test('the page: one change at a time, by the note that it showed; a whole list only from what the thread has now; each one that is left out is named', async () => {
  const cwd = folder(), there = folder(); for (const id of ['a', 'b', 'c']) await save(cwd, id, { description: id === 'c' ? 'x'.repeat(50) : 'says ' + id }); await save(there, 'a', { description: 'the other project' }); await save(cwd, 'old', { expiresAt: '2020-01-01' });
  const made = await app.createSession({ title: 'T', cwd }), at = { sessionId: made.id }, view = () => ask('/api/session/memory-view?choices=1&sessionId=' + made.id), change = (action, row, more) => ask('/api/session/memory-pins', { ...at, action, ...(row ? { id: row.id, scope: row.scope, projectKey: row.projectKey, born: row.born } : {}), ...more });
  const first = await view(), pick = id => first.choices.find(row => row.id === id); assert.deepEqual(first.choices.filter(row => row.scope === 'project').map(row => row.id).sort(), ['a', 'b', 'c']); assert.ok(pick('a').born && pick('a').find.includes('says a'));
  const given = await change('give', pick('a')); assert.deepEqual([given.status, given.rows.map(row => [row.id, row.by, row.state]), given.count], [200, [['a', 'person', 'given']], 1]); assert.match(given.fields.memoryRevision, /^[0-9a-f]{16}$/); assert.notEqual(given.fields.memoryRevision, first.fields.memoryRevision);
  // The note was deleted and written anew since the page was drawn: it is another one, and nobody has looked at it.
  await app.deleteMemory('b', 'project', cwd); await new Promise(done => setTimeout(done, 5)); await save(cwd, 'b', { description: 'quite another one' }); const stale = await change('give', pick('b')); assert.deepEqual([stale.status, stale.error.code], [404, 'memory.not_for_thread']);
  // The thread goes over to another project while the list stands on the screen. Only a day is known of the two notes: the answer says whose the list was.
  const days = [folder(), folder()], moving = await app.createSession({ title: 'T', cwd: days[0] }); for (const dir of days) { await save(dir, 'day', { description: 'of ' + path.basename(dir) }); const note = (await app.loadMemoryRegistry(dir)).find(row => row.id === 'day'); fs.writeFileSync(note.file, fs.readFileSync(note.file, 'utf8').replace(/createdAt: .*/, 'createdAt: 2026-01-01')); }
  const before = await ask('/api/session/memory-view?choices=1&sessionId=' + moving.id), chosen = before.choices.find(row => row.id === 'day'), press = (action, projectKey) => ask('/api/session/memory-pins', { sessionId: moving.id, action, id: 'day', scope: 'project', projectKey, born: chosen.born }); assert.equal(before.projectKey, app.projectKeyForCwd(days[0])); await app.mutateSession(moving.id, live => { live.cwd = days[1]; });
  assert.equal((await press('give', before.projectKey)).error.code, 'memory.not_for_thread'); assert.equal((await press('give', (await ask('/api/session/memory-view?sessionId=' + moving.id)).projectKey)).status, 200);
  const theirs = (await app.loadMemoryRegistry(there)).find(row => row.id === 'a');
  for (const row of [{ id: 'old', scope: 'project' }, { id: 'nowhere', scope: 'global' }, { id: 'a', scope: 'project', projectKey: app.projectKeyForCwd(there), born: theirs.createdAt }]) assert.equal((await change('give', row)).error.code, 'memory.not_for_thread', JSON.stringify(row));
  for (const body of [['drop', pick('a')], ['give', { id: '../x', scope: 'global' }], ['', null]]) assert.equal((await change(...body)).error.code, 'memory.thread_change_invalid');
  const away = await change('take', given.rows[0]); assert.deepEqual([away.rows.length, away.excluded.map(row => row.id), away.fields.memorySwitches], [0, ['a'], { all: true, except: ['project:a'], away: 1 }]); assert.deepEqual((await change('allow', away.excluded[0])).fields.memorySwitches, { all: true, except: [], away: 0 });
  // A whole list: not without the revision, not with an old one; what it names and is not there is said.
  const whole = more => ask('/api/session/memories', { ...at, ...more }), rows = [{ id: 'a', scope: 'project' }, { id: 'c', scope: 'project' }, { id: 'nowhere', scope: 'global' }];
  for (const rev of [undefined, first.fields.memoryRevision.replace(/./g, '0')]) { const no = await whole({ memories: rows, rev }); assert.deepEqual([no.status, no.error.code], [409, 'memory.thread_changed']); }
  const yes = await whole({ memories: rows, rev: (await view()).fields.memoryRevision }); assert.deepEqual([yes.status, yes.memories.map(row => row.id), yes.leftOut.map(row => row.id), { ...yes.memorySwitches, except: yes.memorySwitches.except.toSorted() }], [200, ['a', 'c'], ['nowhere'], { all: false, except: ['project:a', 'project:c'], away: 0 }]); assert.ok(yes.memories.every(row => row.born && row.projectKey));
  // The note of another project that has the id of one here: it is not this one that is meant, and this one stays away.
  const both = await app.createSession({ title: 'T', cwd }); await ask('/api/session/memory-pins', { sessionId: both.id, action: 'take', id: 'a', scope: 'project' }); const rev = (await ask('/api/session/memory-view?sessionId=' + both.id)).fields.memoryRevision;
  for (const memories of [[{ id: 'a', scope: 'project', projectKey: app.projectKeyForCwd(there) }], [{ id: 'a', scope: 'project', projectKey: app.projectKeyForCwd(there) }, { id: 'c', scope: 'project' }]]) { const got = await ask('/api/session/memories', { sessionId: both.id, memories, rev }); if (memories.length === 1) assert.equal(got.error.code, 'memory.not_for_thread'); else assert.deepEqual([got.memories.map(row => row.id), got.leftOut.map(row => row.id)], [['c'], ['a']]); }
  assert.deepEqual((await app.loadSession(both.id)).memoryExclusions.map(row => row.id), ['a']);
  // Each answer says when the server looked: the later one is the newer one.
  const [one, two] = [await ask('/api/session/memory-view?sessionId=' + both.id), await ask('/api/memory?sessionId=' + both.id + '&cwd=' + encodeURIComponent(cwd))]; assert.ok(one.fields.memoryAsOf < two.thread.memoryAsOf);
  const library = await ask('/api/memory?sessionId=' + made.id + '&cwd=' + encodeURIComponent(cwd)); assert.deepEqual([library.thread.sessionId, library.thread.memorySwitches], [made.id, yes.memorySwitches]);
  fs.writeFileSync(app.paths.config, JSON.stringify({ ...CONFIG, memoryFixedSelectionMaxV1: 2 })); try {
    const b = (await ask('/api/memory?cwd=' + encodeURIComponent(cwd))).memories.find(row => row.id === 'b'), full = await change('allow', { ...b, born: b.createdAt, projectKey: app.projectKeyForCwd(cwd) }); assert.deepEqual([full.status, full.error.code, full.error.params.max], [409, 'memory.thread_list_full', 2]);
    const long = await whole({ memories: [...rows, { id: 'b', scope: 'project' }], rev: (await view()).fields.memoryRevision }); assert.equal(long.error.code, 'memory.thread_list_full', 'a limit refuses, it cuts nothing off'); assert.deepEqual((await app.loadSession(made.id)).memories.map(row => row.id), ['a', 'c']);
  } finally { fs.writeFileSync(app.paths.config, JSON.stringify(CONFIG)); }
  for (const body of [{ memories: [] }, { useDefault: true }]) assert.equal((await whole({ ...body, rev: first.fields.memoryRevision.replace(/./g, '0') })).error.code, 'memory.thread_changed', 'these need none, but one that is given counts');
  assert.deepEqual([(await whole({ memories: [] })).memoriesExplicit, (await view()).mode], [true, 'off']); assert.equal((await whole({ useDefault: true, memoryExclusions: [{ id: 'a', scope: 'project' }] })).memoryExclusions.map(row => row.id).join(), 'a'); assert.equal((await whole({ useDefault: true })).memoryExclusions.length, 1, 'that it is missing here says nothing');
});

test('a conversation that comes back from a file keeps what it must not be given, and gets no pins from it', async () => {
  const cwd = folder(); await save(cwd, 'a'); await save(cwd, 'b'); const made = await app.createSession({ title: 'T', cwd }); await store(made.id, { act: 'take', entry: { id: 'a', scope: 'project', projectKey: app.projectKeyForCwd(cwd) }, by: 'person' }, cwd); await store(made.id, { act: 'give', entry: { id: 'b', scope: 'project', projectKey: app.projectKeyForCwd(cwd) }, by: 'person' }, cwd);
  const file = JSON.parse(JSON.stringify(await app.loadSession(made.id))), messages = [{ role: 'user', content: 'hi' }], back = async memory => { const got = await ask('/api/sessions', { title: 'Copy', messages, memory }); assert.ok(got.session?.id, JSON.stringify(got)); return app.loadSession(got.session.id); };
  const copy = await back(file); assert.deepEqual([copy.memoryExclusions.map(row => row.id), copy.memoryPins, copy.memoriesExplicit], [['a'], undefined, false]); assert.equal((await back({ memoriesExplicit: true, memories: [] })).memoriesExplicit, true, 'off stays off');
  const plain = await back(undefined); assert.deepEqual([plain.memoriesExplicit, plain.memories, plain.memoryExclusions], [false, [], []]); assert.deepEqual((await back({ memoryExclusions: [{ id: '../x' }, 7, { id: 'ok', scope: 'global', evil: 1 }] })).memoryExclusions, [{ id: 'ok', scope: 'global' }]);
});
