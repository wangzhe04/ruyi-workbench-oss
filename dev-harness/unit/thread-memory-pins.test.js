'use strict';
// 4.0: which memories a thread is given for sure (00e rules, 13k1 view and entries of the steward, 06d what the next turn has).
// Real functions, a data folder of its own, real notes on this disk. What reaches the services is in thread-memory-given.e2e.js.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-pins-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const NAMES = ['paths', 'flushWorkbenchLogs', 'saveMemory', 'projectKeyForCwd', 'memoryExclusionSet', 'resolveMemoryPreflight', 'buildMemoryTurnSection', 'normalizeSession', 'changeThreadMemory', 'threadMemoryPins',
  'threadMemoryStillGiven', 'threadMemoryTaken', 'threadMemoryWithdrawn', 'threadMemoryOffAfter', 'threadMemoryView', 'storeThreadMemories', 'loadMemoryRegistry', 'moveMemoryScope', 'deleteMemory', 'proposeMemoryRelation', 'confirmMemoryRelation',
  'buildMemoryConflictMap', 'memoryProjectDir', 'SubAgentMemoryHooks', 'activeChildren', 'readSessionRouteHead', 'renderGivenMemories', 'stewardMutateMemory', 'createSession', 'loadSession', 'mutateSession', 'getPromptPack', 'RUYI_EVENTS'];
const app = require('../lib/server-internals').loadServerInternals(NAMES, { withEval: true });
fs.mkdirSync(app.paths.logs, { recursive: true });
const CONFIG = { configSchema: 7, stewardEnabledV1: true, defaultWorkspace: root, activeProvider: 'fake', providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'fake' }] };
fs.writeFileSync(app.paths.config, JSON.stringify(CONFIG));
runner.after(async () => { await app.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const test = (name, body) => runner.test(name, { timeout: 60000 }, body);

let round = 0;
const folder = () => { const made = path.join(root, 'p' + (++round)); fs.mkdirSync(made); return made; };
const save = async (cwd, id, more = {}) => { const answer = await app.saveMemory({ id, scope: 'project', type: 'lesson', name: 'Name ' + id, description: 'says ' + id, body: 'Text ' + id, ...more }, cwd); assert.equal(answer.ok, true, JSON.stringify(answer)); };
const SMEM = n => 'smem_' + String(n).padStart(16, '0');
const knows = rows => app.stewardMutateMemory(store => { const at = new Date().toISOString(); store.entries = rows.map(row => ({ kind: 'preference', confidence: 0.6, sourceSessionId: '', sourceSeq: 0, createdAt: at, updatedAt: at, lastUsedAt: '', useCount: 0, state: 'active', mergedFrom: [], expiresAt: '', scope: '', ...row })); return { persist: true, result: true }; });
const pin = (id, by = 'steward', more = {}) => ({ id, scope: 'project', by, why: '', at: '', ...more });
const next = async (session, cwd, says = 'something else entirely', config = CONFIG) => { const got = await app.resolveMemoryPreflight(session, cwd, says, undefined, config); return { ...got, ids: got.entries.map(row => row.id), text: app.buildMemoryTurnSection(got.entries, 'openai', config, null, got.status) }; };

// As the page and the steward store one change: { ok, unchanged? } or the reason.
const store = async (id, change, cwd) => { const done = await app.storeThreadMemories(id, [change], cwd, await app.loadMemoryRegistry(cwd)), one = done.ok ? done.results[0] : done; return one.refused || (one.unchanged ? 'same' : 'ok'); };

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
  const entry = { id: 'note', scope: 'global' }, change = (session, act, by, more = {}) => app.changeThreadMemory(session, { act, entry, by, ...more }, app.memoryExclusionSet(session, root));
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
  assert.deepEqual(app.threadMemoryPins({ memoryPins: [{ id: 'note', scope: 'global', by: 'steward' }], memoryExclusions: [{ id: 'note', scope: 'global' }] }, new Set(['global:note'])), []);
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

test('taken back while the prompt is made, and what Claude Code is told about it', () => {
  const quoted = [{ id: 'note', scope: 'global', pinned: { by: 'steward', of: 'global:note' } }, { id: 'found', scope: 'global' }], held = { memoryPins: [{ id: 'note', scope: 'global', by: 'steward' }] };
  assert.equal(app.threadMemoryStillGiven(held, quoted, new Set()), true); assert.equal(app.threadMemoryStillGiven({ memoryPins: [] }, quoted, new Set()), false); assert.equal(app.threadMemoryStillGiven(held, quoted, new Set(['global:note'])), false);
  assert.equal(app.threadMemoryStillGiven({}, [quoted[1]], new Set()), true);
  const take = (session, id) => app.threadMemoryTaken(app.changeThreadMemory(session, { act: 'take', entry: { id, scope: 'global' }, by: 'person' }, new Set()).fields);
  assert.deepEqual(take({ ...held, turnSeq: 2 }, 'note'), ['note']); assert.deepEqual(take({ turnSeq: 2 }, 'other'), ['other'], 'a core one, or one that was only found: it stands further up as well'); assert.deepEqual(take({}, 'other'), [], 'nothing was said yet');
  // Whatever else ends a gift: the steward takes his back, the note is deleted, vetoed, has run out, he is switched off.
  for (const locale of ['zh-CN', 'en-US']) { const pack = app.getPromptPack(locale), say = (session, checked = true) => app.threadMemoryWithdrawn(session, checked, pack);
    assert.equal(say({ memoryPins: [] }), pack.memoryWithdrawn); assert.match(pack.memoryWithdrawn, /收回|withdrawn/); assert.equal(say({}), '', 'a thread that never had one'); assert.equal(say({ memoryPins: [] }, false), '', 'the library could not be read');
    assert.equal(say({ memoryPins: [], memoriesExplicit: true, memories: [] }), ''); assert.equal(say({ memoryPins: [], memoryExclusions: [{ id: 'note', scope: 'global', taken: true }] }), pack.memoryWithdrawn + '\n' + pack.memoryTaken('note')); }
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
test('what was taken away stays away whatever the memory window sends; only choosing it anew, or "give it back", brings it back', () => {
  const key = 'a'.repeat(16), row = (id, more = {}) => ({ id, scope: 'project', projectKey: key, ...more }), [a, b, c] = ['a', 'b', 'c'].map(id => row(id)), gone = row('a', { taken: true }), ids = rows => rows.map(one => one.id).join();
  const after = (session, sent) => ids(app.threadMemoryOffAfter({ turnSeq: 3, ...session }, sent)), hand = { memoriesExplicit: true, memories: [a, b], memoryExclusions: [gone] };
  assert.equal(after(hand, { rows: [a, b, c] }), 'a', 'c is switched on, and the window still counts a'); assert.equal(after(hand, { rows: [a] }), 'a', 'b is switched off'); assert.equal(after(hand, { rows: [b, c] }), 'a', 'the window of this version leaves it out');
  assert.equal(after({ ...hand, memories: [b] }, { rows: [b, a] }), '', 'a was not in the list: it is chosen anew'); assert.equal(after(hand, { rows: [a, b] }), '', 'nothing else has changed: then it is a that was switched on');
  assert.equal(after({ ...hand, memories: [a, b, c], memoryExclusions: [gone, c] }, { rows: [b, a] }), 'c', 'of two that were taken away one is chosen anew');
  assert.equal('memoryPins' in app.changeThreadMemory({}, { act: 'take', entry: a, by: 'person' }, new Set()).fields, false, 'a thread that never had pins gets no such field');
  assert.equal(after(hand, { rows: [] }), 'a', 'memory is switched off for this thread'); assert.equal(after({ memoryExclusions: [gone] }, { rows: [] }), 'a');
  assert.equal(after({ memoriesExplicit: true, memories: [], memoryExclusions: [gone] }, { useDefault: true, rows: [] }), 'a', '"restore", from off'); assert.equal(after(hand, { useDefault: true, rows: [b] }), 'a,b', '"restore", from a list by hand');
  assert.equal(after({ memoryExclusions: [gone, b] }, { useDefault: true, rows: [b] }), 'b', 'the switches of the window in the automatic choice, as before'); assert.equal(after({ memoryExclusions: [gone] }, { useDefault: true, rows: [] }), '');
  assert.deepEqual(app.threadMemoryOffAfter({ turnSeq: 3, memoryExclusions: [gone] }, { useDefault: true, rows: [a, b] }).map(one => one.taken), [true, true], 'and Claude Code is told of each');
  assert.equal(after({ ...hand, memoryExclusions: [row('a', { projectKey: 'b'.repeat(16) })] }, { rows: [a, b] }), 'a', 'a note of another project with the same id is another note');
});

test('a helper in the background asks the thread as it is now, not as it was when the turn began', async () => {
  const cwd = folder(); await save(cwd, 'given'); await save(cwd, 'zeb', { description: 'zebra stripes' }); await save(cwd, 'always', { type: 'preference', core: true });
  const made = await app.createSession({ title: 'T', cwd }), entry = id => ({ id, scope: 'project', projectKey: app.projectKeyForCwd(cwd) }); await store(made.id, { act: 'give', entry: entry('given'), by: 'steward' }, cwd);
  const old = await app.loadSession(made.id), now = async () => { const session = await app.__eval('threadWithMemoriesNow')(old); return [(await next(session, cwd, 'zebra stripes')).ids.join(), (await app.SubAgentMemoryHooks.coreSnapshot({ parentSession: old, workingDir: cwd, task: 'x', config: CONFIG })).entries.map(row => row.id).join()]; };
  assert.deepEqual(await now(), ['given,zeb', 'always']); for (const id of ['given', 'zeb', 'always']) assert.equal(await store(made.id, { act: 'take', entry: entry(id), by: 'person' }, cwd), 'ok');
  assert.deepEqual(await now(), ['', '']); assert.equal(old.memoryPins.length, 1, 'the old copy is left alone');
  const live = { ...old, memoryExclusions: [] }; app.activeChildren.set(made.id, { session: live }); try { assert.equal(await app.__eval('threadWithMemoriesNow')(old), live, 'a turn is running: its thread'); } finally { app.activeChildren.delete(made.id); }
  const none = { id: 'sess_nowhere' }; assert.equal(await app.__eval('threadWithMemoriesNow')(none), none);
  const src = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/09-workflow.js'), 'utf8'); assert.equal(src.split('resolveMemoryPreflight(').length, src.split('resolveMemoryPreflight(await threadWithMemoriesNow(parentSession)').length, 'each step of a run asks this way');
});

test('a note that is moved from its project to all projects, or back, is still the same one: taken away, or given', async () => {
  const cwd = folder(), other = folder(); await save(cwd, 'moved', { description: 'zebra stripes' }); await save(cwd, 'kept', { description: 'nothing of that' }); const at = app.projectKeyForCwd(cwd);
  const session = { id: 't', cwd, messages: [], turnSeq: 1, memoryExclusions: [{ id: 'moved', scope: 'project', projectKey: at }], memoryPins: [pin('kept', 'steward', { projectKey: at })] };
  assert.deepEqual((await next(session, cwd, 'zebra stripes')).ids, ['kept']);
  for (const id of ['moved', 'kept']) assert.equal((await app.moveMemoryScope({ id, scope: 'global', type: 'lesson', name: 'Name ' + id, description: id === 'moved' ? 'zebra stripes' : 'nothing of that', body: 'x' }, 'project', cwd)).ok, true);
  assert.deepEqual((await next(session, cwd, 'zebra stripes')).ids, ['kept'], 'the one stays away, the other stays given'); assert.deepEqual((await next({ ...session, memoriesExplicit: true, memories: [{ id: 'moved', scope: 'global' }] }, cwd)).ids, []);
  const view = await app.threadMemoryView(session, CONFIG); assert.deepEqual([view.count, view.rows.map(row => [row.scope, row.id, row.state]), view.excluded.map(row => [row.scope, row.id])], [1, [['global', 'kept', 'given']], [['global', 'moved']]]);
  const registry = await app.loadMemoryRegistry(cwd), off = app.memoryExclusionSet(session, cwd, registry), change = (act, id, by) => app.changeThreadMemory(session, { act, entry: { id, scope: 'global', was: 'project:' + id }, by }, off);
  assert.equal(change('give', 'moved', 'steward').refused, 'excluded_by_person'); assert.deepEqual(change('give', 'moved', 'person').fields.memoryExclusions, []); assert.deepEqual(change('take', 'kept', 'person').fields.memoryPins, []);
  // Another project that has a note with this id of its own: that one is another note.
  await save(other, 'moved', { description: 'zebra stripes' }); assert.deepEqual((await next({ ...session, memoryPins: [] }, other, 'zebra stripes')).ids.sort(), ['moved', 'moved']);
});

test('more than 256 cannot be kept away one by one: said, not forgotten', async () => {
  const entry = id => ({ id, scope: 'global' }), off = Array.from({ length: 256 }, (_, i) => entry('n' + i)), take = memoryExclusions => app.changeThreadMemory({ memoryExclusions }, { act: 'take', entry: entry('one-more'), by: 'person' }, new Set());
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
  let writes = 0; globalThis.__writes = () => { writes++; }; app.__eval('(real => { mutateSession = (...args) => { globalThis.__writes(); return real(...args); }; })(mutateSession)');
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
