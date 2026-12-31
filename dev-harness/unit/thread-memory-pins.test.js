'use strict';
// 4.0: which memories a thread is given for sure (00e rules, 13k1 view and entries of the steward, 06d what the next turn has).
// Real functions, a data folder of its own, real notes on this disk. What reaches the services is in thread-memory-given.e2e.js.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-pins-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const NAMES = ['paths', 'flushWorkbenchLogs', 'saveMemory', 'projectKeyForCwd', 'memoryExclusionSet', 'resolveMemoryPreflight', 'buildMemoryTurnSection', 'normalizeSession', 'changeThreadMemory', 'threadMemoryPins',
  'threadMemoryStillGiven', 'threadMemoryTaken', 'threadMemoryView', 'storeThreadMemory', 'stewardMutateMemory', 'createSession', 'loadSession', 'mutateSession', 'getPromptPack', 'RUYI_EVENTS'];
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
  const quoted = [{ id: 'note', scope: 'global', pinned: { by: 'steward' } }, { id: 'found', scope: 'global' }], held = { memoryPins: [{ id: 'note', scope: 'global', by: 'steward' }] };
  assert.equal(app.threadMemoryStillGiven(held, quoted, new Set()), true); assert.equal(app.threadMemoryStillGiven({ memoryPins: [] }, quoted, new Set()), false); assert.equal(app.threadMemoryStillGiven(held, quoted, new Set(['global:note'])), false);
  assert.equal(app.threadMemoryStillGiven({}, [quoted[1]], new Set()), true);
  const done = app.changeThreadMemory(held, { act: 'take', entry: { id: 'note', scope: 'global' }, by: 'person' }, new Set()); assert.deepEqual(app.threadMemoryTaken(done.fields), ['note']);
  const never = app.changeThreadMemory({}, { act: 'take', entry: { id: 'other', scope: 'global' }, by: 'person' }, new Set()); assert.deepEqual(app.threadMemoryTaken(never.fields), [], 'it had not been given for sure');
});

test('stored like every choice of a thread, and the open page hears of it', async () => {
  const cwd = folder(); await save(cwd, 'note'); const session = await app.createSession({ title: 'T', cwd }), heard = [], stop = app.RUYI_EVENTS.subscribe((name, data) => { if (name === 'thread.memory') heard.push(data.sessionId); });
  const entry = { id: 'note', scope: 'project', projectKey: app.projectKeyForCwd(cwd) };
  assert.deepEqual(await app.storeThreadMemory(session.id, { act: 'give', entry, by: 'steward', why: 'w' }, cwd), { ok: true });
  assert.deepEqual(await app.storeThreadMemory(session.id, { act: 'give', entry, by: 'steward' }, cwd), { ok: true, unchanged: true });
  const kept = await app.loadSession(session.id); assert.deepEqual(kept.memoryPins.map(row => [row.id, row.by, row.why, row.projectKey]), [['note', 'steward', 'w', entry.projectKey]]); assert.ok(Date.parse(kept.memoryPins[0].at));
  assert.deepEqual(await app.storeThreadMemory(session.id, { act: 'take', entry, by: 'person' }, cwd), { ok: true });
  assert.deepEqual(await app.storeThreadMemory(session.id, { act: 'give', entry, by: 'steward' }, cwd), { ok: false, refused: 'excluded_by_person' });
  assert.deepEqual(heard, [session.id, session.id]); if (typeof stop === 'function') stop();
  const view = await app.threadMemoryView(await app.loadSession(session.id), CONFIG); assert.deepEqual([view.count, view.rows.length, view.excluded.map(row => row.id)], [0, 0, ['note']]);
});
