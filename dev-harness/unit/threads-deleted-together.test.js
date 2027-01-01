'use strict';
// Several threads at once are deleted only when each is certainly at rest and was certainly looked at (13cg, 02 deleteSession). What cannot be read, what still can be
// answered and what nobody has opened stays, with the reason; in its own menu the person can delete that one. A head that cannot be taken away leaves the thread
// whole, and what a broken off deleting left behind goes at the next start. A moved thread belongs to the task that its head names, whatever the lists say.
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { Readable } = require('node:stream');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-together-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_DISABLE_SEMANTIC: '1', WCW_TEST_NO_NET_ANCHORS: '1' });
const S = require('../lib/server-internals').loadServerInternals(['ThreadHooks', 'openThread', 'saveSession', 'loadSession', 'readSessionHeadResilient', 'flushWorkbenchLogs', 'RUNTIME', 'handleMissionsApiRoutes', 'registerIntervention', 'interventionWriteChains', 'paths',
  'listSessions', 'missionAttachThread', 'missionDissolveEmpty', 'missionMergeInto', 'readMissionContainer', 'createMissionContainer', 'agentRunDir', 'activeAgentRuns', 'finishSessionRemovals', 'deleteSession', 'pretenderIndexRuntime', 'sessionIndexLastPath', 'invalidateSessionIndex', 'bulkDeleteUnpinnedSessions', 'ThreadBatchProposals', 'updateSessionMeta', 'MediaImageHooks', 'restoreLostSessions', 'markPretenderIndexDirty', 'sessionSaveIsTombstoned']);
after(async () => { await S.flushWorkbenchLogs?.(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
async function ask(run, { url, body }) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []); Object.assign(req, { method: body ? 'POST' : 'GET', url, headers: { 'x-wcw-token': S.RUNTIME.token ||= 'page', 'content-type': 'application/json' }, socket: { remoteAddress: '127.0.0.1' } });
  let said = ''; const res = { statusCode: 200, setHeader() {}, writeHead(code) { this.statusCode = code; }, write(part) { said += part; }, end(part) { said += part || ''; } };
  await run(req, res); return { status: res.statusCode, ...(said ? JSON.parse(said) : {}) };
}
const removeMany = (...threads) => ask((req, res) => S.ThreadHooks.removeMany(req, res), { url: '/api/session/remove', body: { threads: threads.map(one => (typeof one === 'string' ? { sessionId: one, turnSeq: 1 } : one)) } });
const put = (sessionIds, more = {}) => ask((req, res) => S.ThreadHooks.archive(req, res), { url: '/api/session/archive', body: { sessionIds, archived: true, ...more } });
const alone = (id, known = 1) => S.ThreadHooks.removeResting(id, known), why = got => got.left.map(one => one.reason).join(' ');
const file = (id, end = '.json') => path.join(S.paths.sessions, id + end), there = id => fs.existsSync(file(id)) && fs.existsSync(file(id, '.messages.ndjson'));
async function thread(title, turnSeq = 1, more = {}) {
  const made = await S.openThread({ by: 'user', title, cwd: root }), session = await S.loadSession(made.id);
  Object.assign(session, { turnSeq, messages: [{ role: 'user', content: title, turnSeq: 1 }, { role: 'assistant', content: 'said', turnSeq: 1 }], ...more }); await S.saveSession(session);
  return made.id;
}
// For a while this file cannot be read, renamed or deleted, as when another program holds it.
async function held(name, work, calls = ['readFile', 'rename', 'unlink'], code = 'EBUSY') {
  const real = Object.fromEntries(calls.map(call => [call, fs.promises[call]])), is = one => path.resolve(String(one)) === path.resolve(name); let times = 0;
  for (const call of calls) fs.promises[call] = async function busy(from, ...rest) { if (is(from) || call === 'rename' && is(rest[0])) { times += 1; throw Object.assign(new Error('held'), { code }); } return real[call].call(this, from, ...rest); };
  try { return [await work(), times]; } finally { Object.assign(fs.promises, real); }
}

test('a head that is damaged or missing: the words that are still there are not deleted with others; in its own menu the thread can go', async () => {
  const torn = await thread('torn'), lost = await thread('lost'), good = await thread('good'); fs.writeFileSync(file(torn), '{"id":'); fs.rmSync(file(lost));
  const got = await removeMany(torn, lost, good, 'sess_nobody'); assert.deepEqual([got.done, got.left.map(one => [one.sessionId, one.reason])], [[good], [[torn, 'damaged'], [lost, 'damaged'], ['sess_nobody', 'gone']]]);
  for (const id of [torn, lost]) assert.ok(fs.existsSync(file(id, '.messages.ndjson'))); assert.ok(!there(good));
  const other = await thread('somebody else'); fs.writeFileSync(file(torn), fs.readFileSync(file(other))); assert.equal(why(await removeMany(torn)), 'damaged', 'the head of another thread is none of this one'); fs.writeFileSync(file(torn), JSON.stringify({ id: torn })); assert.equal(why(await removeMany(torn)), 'damaged', 'hardly anything is left of it');
  assert.equal((await alone(torn)).ok, true); assert.ok(!fs.existsSync(file(torn)) && !fs.existsSync(file(torn, '.messages.ndjson')));
});

test('its head or its journal cannot be read just now: it stays, together and alone, and is not put away either', async () => {
  const id = await thread('held'); S.registerIntervention(id, 'pool', 'pool_held', { summary: 'go on?' }); await S.interventionWriteChains.get(id);
  const quiet = await thread('quiet'); fs.writeFileSync(file(quiet, '.interventions.ndjson'), '');
  for (const name of ['.json', '.interventions.ndjson']) await held(file(quiet, name), async () => {
    assert.equal(why(await removeMany(quiet)), 'unread', name); assert.deepEqual(await alone(quiet), { refused: 'session.unread_now' }, name); assert.ok(there(quiet));
    assert.equal(why(await put([quiet])), name === '.json' ? 'busy' : 'unread', name);
  }, ['readFile']);
  assert.equal(why(await removeMany(id)), 'live'); assert.deepEqual((await removeMany(quiet)).done, [quiet]);
});

test('a journal with a line that nobody understands: not with others, neither deleted nor put away; alone it can be', async () => {
  const id = await thread('half a line'); fs.writeFileSync(file(id, '.interventions.ndjson'), '{"id":"question_1","type":"ques\n');
  assert.equal(why(await removeMany(id)), 'damaged'); assert.equal(why(await put([id])), 'damaged'); assert.deepEqual((await put([id], { alone: true })).done, [id]); assert.equal((await alone(id)).ok, true);
});

test('what the threads do cannot be said without the index: several are left, one alone goes by its own journal', async () => {
  const id = await thread('no index'), was = S.pretenderIndexRuntime.building, none = Promise.reject(new Error('no index')); none.catch(() => {}); S.pretenderIndexRuntime.building = none;
  try { assert.equal(why(await removeMany(id)), 'unread'); assert.equal(why(await put([id])), 'unread'); assert.equal((await alone(id)).ok, true); } finally { S.pretenderIndexRuntime.building = was; }
});

test('a proposal for a finished crew that can still be answered keeps its thread; answered, or its crew gone, it does not', async () => {
  const id = await thread('crew is over'), run = { id: 'run_over', sessionId: id, status: 'succeeded', nodes: [], replanPatches: [{ id: 'replan_1', status: 'pending' }] }, record = path.join(S.agentRunDir(id), 'run_over.json');
  fs.mkdirSync(path.dirname(record), { recursive: true }); fs.writeFileSync(record, JSON.stringify(run)); S.registerIntervention(id, 'replan', 'replan_1', { runId: 'run_over' }); await S.interventionWriteChains.get(id);
  assert.equal(why(await removeMany(id)), 'asks'); assert.equal(why(await put([id])), 'asks'); assert.deepEqual(await alone(id), { refused: 'session.at_work' });
  await held(record, async () => assert.match(why(await removeMany(id)), /^(asks|unread)$/, 'whether it can be answered cannot be read'), ['readFile']);
  run.replanPatches[0].status = 'rejected'; fs.writeFileSync(record, JSON.stringify(run)); assert.deepEqual((await put([id])).done, [id]); assert.deepEqual((await removeMany(id)).done, [id]);
  const old = await thread('crew is gone'); S.registerIntervention(old, 'replan', 'replan_2', { runId: 'run_gone' }); await S.interventionWriteChains.get(old); assert.deepEqual((await removeMany(old)).done, [old]);
});

test('a crew that stands still until somebody has looked at a result waits for the person; one that was paused by hand does not', async () => {
  const id = await thread('crew'), run = { id: 'run_still', sessionId: id, status: 'paused', nodes: [], pendingReview: { nodeId: 'n1' } }, rows = async () => (await ask((req, res) => S.handleMissionsApiRoutes(req, res, '/api/missions'), { url: '/api/missions?limit=200&archived=apart' })).missions;
  S.activeAgentRuns.set('run_still', { run, paused: true });
  try {
    assert.equal(why(await put([id])), 'asks'); assert.equal((await rows()).find(row => row.sessionId === id)?.lastRun?.review, true); assert.equal(why(await removeMany(id)), 'asks');
    delete run.pendingReview; assert.deepEqual((await put([id])).done, [id]); assert.equal(why(await removeMany(id)), 'live', 'deleted it would be lost');
  } finally { S.activeAgentRuns.delete('run_still'); }
});

test('an answer that nobody has looked at yet stays; alone it is meant', async () => {
  const id = await thread('new answer', 3, { seenTurnSeq: 2 }), seen = await thread('looked at', 3, { seenTurnSeq: 3 }), before = await thread('from before', 3);
  const got = await removeMany({ sessionId: id, turnSeq: 3 }, { sessionId: seen, turnSeq: 3 }, { sessionId: before, turnSeq: 2 }, { sessionId: before + 'x', turnSeq: 2 });
  assert.deepEqual([got.done, got.left.map(one => one.reason)], [[seen], ['unseen', 'went_on', 'gone']]); assert.equal((await alone(id, 3)).ok, true);
  const odd = await thread('odd number', 3), head = JSON.parse(fs.readFileSync(file(odd))); fs.writeFileSync(file(odd), JSON.stringify({ ...head, seenTurnSeq: 'x' })); assert.equal(why(await removeMany({ sessionId: odd, turnSeq: 3 })), 'unseen');
});

test('a copy from before a round that is saved after it keeps that round: the thread is not put away again, and counts as gone on', async () => {
  const id = await thread('went on'), copy = await S.loadSession(id); await put([id]);
  const next = await S.loadSession(id); next.messages.push({ role: 'user', content: 'more', turnSeq: 2 }, { role: 'assistant', content: 'done', turnSeq: 2 });
  await S.saveSession(Object.assign(next, { turnSeq: 2, seenTurnSeq: 1, claudeSessionId: 'engine-session-2', stewardLastTurn: { seq: 2, ok: true } }));
  await S.saveSession(Object.assign(copy, { pinned: true })); const head = await S.readSessionHeadResilient(id);
  assert.deepEqual([head.pinned, head.messageCount, head.turnSeq, head.seenTurnSeq, head.claudeSessionId, head.stewardLastTurn?.seq], [true, 4, 2, 1, 'engine-session-2', 2]);
  assert.equal((await S.listSessions()).find(one => one.id === id).archived, undefined); assert.equal(why(await removeMany(id)), 'went_on'); assert.equal(why(await removeMany({ sessionId: id, turnSeq: 2 })), 'unseen');
});

test('another program holds the head: the thread is whole, says so, and can go on', async () => {
  const id = await thread('held fast'), [got] = await held(file(id), () => removeMany(id), ['rename', 'unlink']); assert.equal(why(got), 'failed'); assert.ok(there(id));
  const session = await S.loadSession(id); assert.equal(session.messages.length, 2); session.messages.push({ role: 'user', content: 'still here', turnSeq: 2 }); await S.saveSession(Object.assign(session, { turnSeq: 2 })); assert.equal((await S.readSessionHeadResilient(id)).turnSeq, 2);
  await held(file(id), () => assert.rejects(S.deleteSession(id), { code: 'storage.delete_failed' }), ['rename', 'unlink']); assert.ok(there(id)); assert.equal((await alone(id, 2)).ok, true);
});

test('its words are held while it is deleted: the thread is gone at once, and the rest goes at the next start', async () => {
  const id = await thread('half gone'), words = file(id, '.messages.ndjson'); fs.copyFileSync(file(id), file(id, '.json.corrupt'));
  const [got] = await held(words, () => removeMany(id), ['unlink']); assert.deepEqual(got.done, [id]); assert.ok(!fs.existsSync(file(id)) && fs.existsSync(words) && fs.existsSync(file(id, '.json.gone')));
  await S.invalidateSessionIndex(); assert.ok(!(await S.listSessions()).some(one => one.id === id)); await S.finishSessionRemovals();
  assert.deepEqual(fs.readdirSync(S.paths.sessions).filter(name => name.startsWith(id)), []);
  // The program ended right after the head had gone.
  const broken = await thread('broken off'); fs.renameSync(file(broken), file(broken, '.json.gone')); await S.finishSessionRemovals(); assert.deepEqual(fs.readdirSync(S.paths.sessions).filter(name => name.startsWith(broken)), []);
  // A thread of the same name was made again: nothing of the new one is touched.
  const again = await thread('again'); fs.writeFileSync(file(again, '.json.gone'), '{}'); await S.finishSessionRemovals(); assert.ok(there(again) && !fs.existsSync(file(again, '.json.gone')));
});

test('the list of the last known threads is written once for all of them', async () => {
  const ids = []; for (let n = 0; n < 6; n += 1) ids.push(await thread('many ' + n));
  const rows = (await S.listSessions()).map(({ id, title }) => ({ id, title })); fs.writeFileSync(S.sessionIndexLastPath(), JSON.stringify(rows));
  const real = fs.promises.rename; let times = 0; fs.promises.rename = function count(from, to, ...rest) { if (path.resolve(String(to)) === path.resolve(S.sessionIndexLastPath())) times += 1; return real.call(this, from, to, ...rest); };
  try { assert.deepEqual((await removeMany(...ids)).done, ids); } finally { fs.promises.rename = real; }
  assert.equal(times, 1); const left = JSON.parse(fs.readFileSync(S.sessionIndexLastPath(), 'utf8')); assert.ok(!left.some(row => ids.includes(row.id))); assert.ok(left.length === rows.length - ids.length);
});

test('the history is cleared: what waits, what cannot be read and what cannot be taken away stays, and the others go', async () => {
  const keep = (await S.listSessions()).map(one => one.id), asks = await thread('asks'), torn = await thread('journal torn'), fast = await thread('held fast too'), unseen = await thread('not looked at', 2, { seenTurnSeq: 1 }), plain = await thread('plain');
  S.registerIntervention(asks, 'pool', 'pool_clear', { summary: 'go on?' }); await S.interventionWriteChains.get(asks); fs.writeFileSync(file(torn, '.interventions.ndjson'), '{"id":"question_1","type":"ques\n');
  const [got] = await held(file(fast), () => S.bulkDeleteUnpinnedSessions({ preserveSessionId: keep }), ['rename', 'unlink']); assert.deepEqual(new Set(got.deleted), new Set([unseen, plain])); assert.equal(got.skipped.waiting, 3); for (const id of [asks, torn, fast]) assert.ok(there(id), id);
});

test('a list of threads to delete that a model has proposed and the person has confirmed: what waits or cannot be read stays', async () => {
  const from = await thread('proposes'), asks = await thread('asks, too'), torn = await thread('journal torn, too'), plain = await thread('goes'); S.registerIntervention(asks, 'pool', 'pool_batch', { summary: 'go on?' }); await S.interventionWriteChains.get(asks); fs.writeFileSync(file(torn, '.interventions.ndjson'), '{"id":"question_1","type":"ques\n');
  const plan = await S.ThreadBatchProposals.prepare(from, [asks, torn, plain].map(sessionId => ({ sessionId, action: 'delete' })), 'agent', root), got = await S.ThreadBatchProposals.confirm(plan.id, [asks, torn, plain]);
  assert.deepEqual(got.results.map(one => one.reason || one.status), ['thread_batch.target_busy', 'thread_batch.target_busy', 'applied']); assert.deepEqual([asks, torn, plain].map(there), [true, true, false]);
});

test('a crew that stood still for a look at a result when the program ended: its thread stays, whoever deletes several', async () => {
  const from = await thread('proposes, too'), id = await thread('crew from before'), keep = (await S.listSessions()).map(one => one.id).filter(one => one !== id), record = path.join(S.agentRunDir(id), 'run_be4.json');
  fs.mkdirSync(path.dirname(record), { recursive: true }); fs.writeFileSync(record, JSON.stringify({ id: 'run_be4', sessionId: id, status: 'paused', nodes: [], pendingReview: { nodeId: 'n1' }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() })); S.markPretenderIndexDirty(id, 'source');
  assert.equal(why(await removeMany(id)), 'asks'); const plan = await S.ThreadBatchProposals.prepare(from, [{ sessionId: id, action: 'delete' }], 'agent', root);
  assert.equal((await S.ThreadBatchProposals.confirm(plan.id, [id])).results[0].reason, 'thread_batch.target_busy'); assert.equal((await S.bulkDeleteUnpinnedSessions({ preserveSessionId: keep })).skipped.waiting, 1); assert.ok(there(id));
});

test('the history is cleared and takes a while: what the person pins meanwhile stays, and so does a thread whose head is damaged by then', async () => {
  const keep = (await S.listSessions()).map(one => one.id), ids = []; for (const title of ['one', 'two', 'three']) ids.push(await thread(title)); const order = (await S.listSessions()).map(one => one.id).filter(id => ids.includes(id)), [first, pinned, torn] = order;
  const real = fs.promises.rename; fs.promises.rename = async function then(from, ...rest) { if (path.resolve(String(from)) === path.resolve(file(first))) { fs.promises.rename = real; await S.updateSessionMeta(pinned, { pinned: true }); fs.writeFileSync(file(torn), '{"id":'); } return real.call(this, from, ...rest); };
  const got = await S.bulkDeleteUnpinnedSessions({ preserveSessionId: keep }); fs.promises.rename = real; assert.deepEqual(got.deleted, [first]); assert.deepEqual([got.skipped.pinned >= 1, got.skipped.waiting], [true, 1]); assert.ok(there(pinned) && there(torn));
});

test('two windows delete the same thread, and its head is held for a while: both are told that it did not work, and it is whole', async () => {
  const id = await thread('twice'); let second; const first = held(file(id), () => assert.rejects(S.deleteSession(id), { code: 'storage.delete_failed' }), ['rename']);
  await new Promise(done => setTimeout(done, 250)); second = assert.rejects(S.deleteSession(id), { code: 'storage.delete_failed' }); await first; await second; assert.ok(there(id));
  const session = await S.loadSession(id); assert.equal(S.sessionSaveIsTombstoned(session), false); const both = await Promise.all([S.deleteSession(id), S.deleteSession(id)]); assert.ok(both.every(one => one.ok) && !there(id));
});

test('something before the head was taken does not work: the thread is no longer marked as gone and can go on', async () => {
  const id = await thread('media'), was = S.MediaImageHooks.revokeScope; S.MediaImageHooks.revokeScope = async () => { throw new Error('held'); };
  try { await assert.rejects(S.deleteSession(id)); } finally { S.MediaImageHooks.revokeScope = was; }
  const session = await S.loadSession(id); session.messages.push({ role: 'user', content: 'more', turnSeq: 2 }); await S.saveSession(Object.assign(session, { turnSeq: 2 })); assert.equal((await S.readSessionHeadResilient(id)).messageCount, 3);
});

test('a copy from before a round in which a word said earlier was heard: saved, it takes nothing of the round away, and its own line comes after', async () => {
  const id = await thread('heard late', 1, { messages: [{ role: 'user', content: 'begin', turnSeq: 1, createdAt: '2026-01-01T00:00:01Z' }, { role: 'user', content: 'and this', turnSeq: 1, createdAt: '2026-01-01T00:00:02Z', unheard: true }], providerHistory: [{ role: 'user', content: 'begin' }] });
  const copy = await S.loadSession(id), other = await S.loadSession(id), next = await S.loadSession(id); delete next.messages[1].unheard; next.messages[1].heardIn = 2; next.messages.push({ role: 'assistant', content: 'the answer', turnSeq: 2, createdAt: '2026-01-01T00:00:03Z' }); next.providerHistory.push({ role: 'user', content: 'and this' }, { role: 'assistant', content: 'the answer' });
  await S.saveSession(Object.assign(next, { turnSeq: 2 })); await S.saveSession(Object.assign(copy, { pinned: true })); let now = await S.loadSession(id);
  assert.deepEqual([now.pinned, now.turnSeq, now.messages.map(m => m.content), now.messages[1].heardIn, now.providerHistory.length], [true, 2, ['begin', 'and this', 'the answer'], 2, 3]);
  other.messages.push({ role: 'system', content: 'a job has ended', createdAt: '2026-01-01T00:00:04Z' }); await S.saveSession(other); now = await S.loadSession(id); assert.deepEqual(now.messages.map(m => m.content), ['begin', 'and this', 'the answer', 'a job has ended']); assert.equal(now.providerHistory.length, 3);
});

test('at the next start: whether there is a new thread of that name must be certain, and what is being deleted is not made a thread again', async () => {
  const again = await thread('made again'); fs.writeFileSync(file(again, '.json.gone'), '{}'); const real = [fs.promises.stat, fs.existsSync], is = name => path.resolve(String(name)) === path.resolve(file(again)); let asked = 0;
  fs.promises.stat = async function no(name, ...rest) { if (is(name)) { asked += 1; throw Object.assign(new Error('held'), { code: 'EPERM' }); } return real[0].call(this, name, ...rest); }; fs.existsSync = name => (is(name) ? (asked += 1, false) : real[1](name));
  try { await S.finishSessionRemovals(); } finally { [fs.promises.stat, fs.existsSync] = real; } assert.ok(asked > 0 && there(again) && fs.existsSync(file(again, '.json.gone')));
  const half = await thread('half deleted'); fs.copyFileSync(file(half), file(half, '.json.corrupt')); fs.renameSync(file(half), file(half, '.json.gone')); await S.restoreLostSessions(); assert.ok(!fs.existsSync(file(half)));
});

test('two tasks are put together and one thread cannot be moved: the old task stays in sight with it, and the next time it is done', async () => {
  const [a, b] = await Promise.all(['from', 'to'].map(async title => (await S.createMissionContainer({ title })).mission.missionId)), id = await thread('sticks'), goes = await thread('comes along'); for (const one of [id, goes]) await S.missionAttachThread(a, one);
  const [got] = await held(file(id), () => S.missionMergeInto(b, a), ['rename']); assert.deepEqual([got.ok, got.movedSessionIds, got.leftSessionIds], [true, [goes], [id]]); assert.ok(!(await S.readMissionContainer(a)).archivedAt);
  const then = await S.missionMergeInto(b, a); assert.deepEqual([then.movedSessionIds, then.leftSessionIds], [[id], []]); assert.ok((await S.readMissionContainer(a)).archivedAt);
});

test('a request that is not whole is refused as a whole', async () => {
  const id = await thread('asked wrongly');
  const of = (sessionId, turnSeq = 1) => ({ sessionId, turnSeq });
  for (const threads of [[], [of(id), {}], [of(id), of(id)], 'all', [{ sessionId: id }], [of(id, '1')], [of(id, -1)], Array.from({ length: 201 }, (_, n) => of('sess_' + n))]) assert.equal((await ask((req, res) => S.ThreadHooks.removeMany(req, res), { url: '/api/session/remove', body: { threads } })).status, 400);
  assert.ok(there(id));
});

test('moved, and a list could not be written: it was moved all the same, the list follows, and nobody goes by it meanwhile', async () => {
  const [a, b, c] = await Promise.all(['A', 'B', 'C'].map(async title => (await S.createMissionContainer({ title })).mission.missionId)), id = await thread('moves'), list = async task => (await S.readMissionContainer(task))?.sessionIds;
  await S.missionAttachThread(a, id); const [moved, times] = await held(path.join(S.paths.data, 'missions', a + '.json'), () => S.missionAttachThread(b, id), ['rename']);
  assert.ok(times > 0); assert.deepEqual([moved.ok, moved.changed, moved.previousMissionId], [true, true, a]); assert.deepEqual([await list(a), await list(b)], [[id], [id]]);
  // Task A is put together with C: the thread is not of it any more.
  assert.deepEqual((await S.missionMergeInto(c, a)).movedSessionIds, []); assert.equal((await S.readSessionHeadResilient(id)).missionId, b);
  const empty = (await S.createMissionContainer({ title: 'stays empty', sessionIds: [id] })).mission.missionId; assert.equal((await S.missionDissolveEmpty(empty)).dissolved, true, 'only its list names a thread');
  const other = await thread('the next one'); await S.missionAttachThread(c, other); assert.deepEqual([await list(a), await list(b)], [[], [id]], 'mended with the next move');
});
