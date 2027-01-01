'use strict';
// A thread is put away from the list on the left (13cg, GET /api/missions?archived=): nothing of it is moved or deleted, what runs or asks is not put away in
// silence, it comes back by itself with its next round, and who does not ask (the old look, the steward) gets every thread as ever.
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-archive-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_DISABLE_SEMANTIC: '1', WCW_TEST_NO_NET_ANCHORS: '1' });
const S = require('../lib/server-internals').loadServerInternals(['ThreadHooks', 'openThread', 'saveSession', 'loadSession', 'readSessionHeadResilient', 'flushWorkbenchLogs', 'RUNTIME', 'handleMissionsApiRoutes', 'registerIntervention', 'interventionWriteChains', 'sessionWriteChains', 'turnSettlers', 'paths', 'listSessions', 'writeConfig', 'readConfig', 'missionAttachThread', 'createMissionContainer']);
after(async () => { await S.flushWorkbenchLogs?.(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const { Readable } = require('node:stream');
async function ask(run, { url, body, token = (S.RUNTIME.token ||= 'page') }) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []); Object.assign(req, { method: body ? 'POST' : 'GET', url, headers: { 'x-wcw-token': token, 'content-type': 'application/json' }, socket: { remoteAddress: '127.0.0.1' } });
  let said = ''; const res = { statusCode: 200, setHeader() {}, writeHead(code) { this.statusCode = code; }, write(part) { said += part; }, end(part) { said += part || ''; } };
  await run(req, res); return { status: res.statusCode, ...(said ? JSON.parse(said) : {}) };
}
const put = (sessionIds, archived = true, token) => ask((req, res) => S.ThreadHooks.archive(req, res), { url: '/api/session/archive', body: { sessionIds, archived }, token });
const list = (query = '', limit = 200) => ask((req, res) => S.handleMissionsApiRoutes(req, res, '/api/missions'), { url: '/api/missions?limit=' + limit + query });
const names = got => got.missions.map(row => row.title).sort().join(' ');
async function thread(title, days = 0, turnSeq = 1) {
  const made = await S.openThread({ by: 'user', title, cwd: root }), session = await S.loadSession(made.id), at = new Date(Date.now() - days * 86400000).toISOString();
  Object.assign(session, { turnSeq, updatedAt: at, messages: [{ role: 'user', content: title, turnSeq, createdAt: at }] }); await S.saveSession(session, { keepUpdatedAt: true });
  return made.id;
}

test('put away and back: the list of the new look leaves it out and says how many; who does not ask gets all of them', async () => {
  const a = await thread('a'), b = await thread('b'), c = await thread('c');
  assert.equal(names(await list('&archived=apart')), 'a b c');
  assert.deepEqual(await put([a, b, a, 'session_nobody']), { status: 200, ok: true, done: [a, b], same: [], left: [{ sessionId: 'session_nobody', reason: 'gone' }] });
  const apart = await list('&archived=apart'), only = await list('&archived=only'), all = await list();
  assert.deepEqual([names(apart), apart.archived, names(only), only.archived, names(all), all.archived], ['c', 2, 'a b', 2, 'a b c', undefined]);
  assert.ok(only.missions.every(row => row.archived === true)); assert.ok((await S.listSessions()).filter(one => one.archived).length === 2);
  // Opened by name: it is read, and it is still not in the list.
  assert.equal(names(await list('&archived=apart&with=' + a)), 'c');
  const back = await put([a, b, c], false); assert.deepEqual([back.done, back.same], [[a, b], [c]]); assert.equal(names(await list('&archived=apart')), 'a b c'); assert.equal((await list('&archived=apart')).archived, 0);
});

test('the time of a thread is the same as before, and an older copy that is saved later does not take it back', async () => {
  const id = await thread('kept', 2), copy = await S.loadSession(id), was = (await S.readSessionHeadResilient(id)).updatedAt;
  await put([id]); assert.equal((await S.readSessionHeadResilient(id)).updatedAt, was);
  await S.saveSession(Object.assign(copy, { pinned: true })); assert.ok(!names(await list('&archived=apart')).includes('kept'));
  const held = await S.loadSession(id); await put([id], false); await S.saveSession(Object.assign(held, { pinned: false })); assert.ok(names(await list('&archived=apart')).includes('kept'));
});

test('with its next round it stands in the list again', async () => {
  const id = await thread('used again'); await put([id]);
  const session = await S.loadSession(id); session.turnSeq = 2; await S.saveSession(session);
  const now = await list('&archived=apart'); assert.ok(names(now).includes('used again')); assert.ok(!(await list('&archived=only')).missions.some(row => row.sessionId === id));
});

test('what asks for the person is not put away, and says why', async () => {
  const id = await thread('asks'); S.registerIntervention(id, 'question', 'question_1', { questions: [{ question: 'which one?' }] }); await S.interventionWriteChains.get(id);
  assert.deepEqual((await put([id])).left, [{ sessionId: id, reason: 'live' }]); assert.ok(names(await list('&archived=apart')).includes('asks'));
});

test('without the token, and without a name, nothing happens', async () => {
  const id = await thread('mine'); assert.equal((await put([id], true, 'somebody')).status, 403); assert.equal((await put([])).status, 400);
  assert.ok(names(await list('&archived=apart')).includes('mine'));
});

// The write chain of a thread is held, so that what the test does next comes exactly between the press and the writing.
async function held(id, press, meanwhile) {
  let go; const wait = new Promise(done => { go = done; }); S.sessionWriteChains.set(id, wait); const answer = press();
  while (S.sessionWriteChains.get(id) === wait) await new Promise(done => setImmediate(done));
  const also = meanwhile(); go(); return Promise.all([answer, also]);
}
test('a save that stood in the queue behind it, with the thread as it was before, does not bring it back', async () => {
  const id = await thread('overlap'), copy = await S.loadSession(id);
  await held(id, () => put([id]), () => S.saveSession(Object.assign(copy, { pinned: true })));
  const head = await S.readSessionHeadResilient(id); assert.deepEqual([head.pinned, head.archivedTurnSeq], [true, 1]);
  assert.ok(!names(await list('&archived=apart')).includes('overlap')); assert.equal((await S.listSessions()).find(one => one.id === id).archived, true);
  const back = await S.loadSession(id); await held(id, () => put([id], false), () => S.saveSession(Object.assign(back, { pinned: false })));
  assert.equal((await S.readSessionHeadResilient(id)).archivedTurnSeq, undefined); assert.equal((await S.listSessions()).find(one => one.id === id).archived, undefined);
});

test('a round that is taken on between the press and the writing, and a question that comes up there: the thread stays', async () => {
  const id = await thread('just begun'), asks = await thread('just asked');
  const [answer] = await held(id, () => put([id]), () => { S.turnSettlers.set(id, { driverRunId: 'run', source: 'http' }); });
  assert.deepEqual([answer.done, answer.left], [[], [{ sessionId: id, reason: 'live' }]]); S.turnSettlers.delete(id);
  const [other] = await held(asks, () => put([asks]), () => S.registerIntervention(asks, 'pool', 'pool_1', { summary: 'one more step?' }));
  assert.deepEqual([other.done, other.left], [[], [{ sessionId: asks, reason: 'live' }]]);
});

// To delete cannot be taken back, so the same look is taken in the step that marks the thread as gone. (Two real requests at once: rail-races.e2e.js.)
test('a thread that waits for the person, or begins to run while its deleting stands in the queue, is not deleted', async () => {
  const there = async id => Boolean(await S.loadSession(id).catch(() => null)), gone = (id, known) => S.ThreadHooks.removeResting(id, known);
  const asks = await thread('asks, rests'); S.registerIntervention(asks, 'pool', 'pool_d', { summary: 'go on?' }); await S.interventionWriteChains.get(asks);
  assert.deepEqual([await gone(asks), await there(asks)], [{ refused: 'session.at_work' }, true]);
  const begins = await thread('begins'); const [answer] = await held(begins, () => gone(begins, 1), () => { S.turnSettlers.set(begins, { driverRunId: 'run', source: 'http' }); });
  assert.deepEqual([answer, await there(begins)], [{ refused: 'session.at_work' }, true]); S.turnSettlers.delete(begins);
  const ran = await thread('ran since'), copy = await S.loadSession(ran); const [late] = await held(ran, () => gone(ran, 1), () => {}); assert.equal(late.ok, true);
  await S.saveSession(Object.assign(copy, { turnSeq: 2 })); assert.equal(await there(ran), false);   // and nobody writes it back
  const on = await thread('went on', 0, 3); assert.deepEqual([await gone(on, 2), (await gone(on, 3)).ok, await there(on)], [{ refused: 'session.went_on' }, true, false]);
  const torn = await thread('cannot be read'); fs.writeFileSync(path.join(S.paths.sessions, torn + '.json'), '{"id":'); assert.equal((await gone(torn, 1)).ok, true); assert.equal(fs.existsSync(path.join(S.paths.sessions, torn + '.json')), false);
});

test('whether it went on cannot be read just now: it is not deleted; its head is damaged for good: it can be', async () => {
  const id = await thread('locked', 0, 2), file = path.join(S.paths.sessions, id + '.json'), real = fs.promises.readFile; let busy = 99;
  fs.promises.readFile = async function read(name, ...rest) { if (path.resolve(String(name)) === path.resolve(file) && busy-- > 0) throw Object.assign(new Error('locked'), { code: 'EBUSY' }); return real.call(this, name, ...rest); };
  try {
    assert.deepEqual(await S.ThreadHooks.removeResting(id, 1), { refused: 'session.unread_now' }); assert.ok(fs.existsSync(file));
    busy = 1; assert.deepEqual(await S.ThreadHooks.removeResting(id, 1), { refused: 'session.went_on' }, 'a moment later it can be read');
  } finally { fs.promises.readFile = real; }
  fs.writeFileSync(file, '{ "id": '); assert.equal((await S.ThreadHooks.removeResting(id, 1)).ok, true); assert.ok(!fs.existsSync(file));
});

test('a plan for a finished crew that nobody has looked at is not shown in the list, and does not keep the thread for ever', async () => {
  const id = await thread('crew is over'); S.registerIntervention(id, 'replan', 'replan_1', { runId: 'run_gone' }); await S.interventionWriteChains.get(id);
  assert.deepEqual((await put([id])).done, [id]); await put([id], false); assert.equal((await S.ThreadHooks.removeResting(id, 1)).ok, true);
});

test('taken back into a task that has no file of its own, only the thread it is named after', async () => {
  const parent = await thread('parent'), child = await thread('child'), session = await S.loadSession(child); session.missionId = parent; await S.saveSession(session);
  const { mission } = await S.createMissionContainer({ title: 'with a file' }), into = await S.missionAttachThread(mission.missionId, child); assert.deepEqual([into.changed, into.previousMissionId], [true, parent]);
  const back = await S.missionAttachThread(parent, child, { from: mission.missionId }); assert.deepEqual([back.ok, back.changed], [true, true]); assert.equal((await S.readSessionHeadResilient(child)).missionId, parent);
  assert.equal((await S.missionAttachThread(parent, await thread('a stranger'))).error, 'not_found', 'nobody new is added to it'); assert.equal((await S.missionAttachThread('sess_nobody', child, { from: parent })).error, 'not_found');
});

test('what was that way already is told apart from what this press did, and half a request is none', async () => {
  const a = await thread('first window'), b = await thread('second window'); await put([a]);
  const both = await put([a, b]); assert.deepEqual([both.done, both.same], [[b], [a]]); const back = await put([b, a], false); assert.deepEqual([back.done, back.same], [[b, a], []]);
  for (const [sessionIds, archived] of [[[a], undefined], [[a], null], [[a], 'false'], [[a], 0], [[[a]], true], [[a, 7], true], ['all', true], [Array.from({ length: 501 }, (_, n) => 'sess_' + n), true]]) {
    assert.equal((await put(sessionIds, archived ?? null)).status, 400, JSON.stringify([sessionIds, archived]).slice(0, 60));
  }
  assert.ok(names(await list('&archived=apart')).includes('first window'));
  assert.deepEqual((await put([a, '../x', ''])).left, [{ sessionId: '../x', reason: 'gone' }, { sessionId: '', reason: 'gone' }]);
});

// A page that shows them asks again when one of them is another, not only when there are more or fewer.
test('the mark of what was put away changes with each of them, and only then', async () => {
  const a = await thread('mark a'), b = await thread('mark b'); await put([a]); const first = await list('&archived=apart');
  assert.ok(first.archivedMark); assert.equal((await list('&archived=apart')).archivedMark, first.archivedMark); assert.equal((await list('&archived=only')).archivedMark, first.archivedMark);
  await put([a], false); await put([b]); const then = await list('&archived=apart'); assert.equal(then.archived, first.archived); assert.notEqual(then.archivedMark, first.archivedMark);
  const session = await S.loadSession(b); await S.saveSession(Object.assign(session, { title: 'mark c' }), { keepUpdatedAt: true }); assert.notEqual((await list('&archived=apart')).archivedMark, then.archivedMark);
  await thread('no matter'); const last = await list('&archived=apart'); await thread('no matter either'); assert.equal((await list('&archived=apart')).archivedMark, last.archivedMark); await put([b], false);
});

// Nobody waits behind the end of a page. The old look and the steward get the page as ever.
test('what runs or asks for the person is in the list of the new look, wherever the page ends', async () => {
  const ask = async id => { S.registerIntervention(id, 'pool', 'pool_' + id, { summary: 'go on?' }); await S.interventionWriteChains.get(id); };
  const first = await thread('asks first'), second = await thread('asks second', 3); await ask(first); await ask(second);
  const runs = await thread('runs', 4); S.turnSettlers.set(runs, { driverRunId: 'run', source: 'http' });
  const page = await list('&archived=apart', 1), ids = page.missions.map(row => row.sessionId);
  for (const id of [first, second, runs]) assert.equal(ids.filter(one => one === id).length, 1, 'once: ' + id); assert.ok(page.missions.every(row => !row.older));
  const whole = await list('&archived=apart'); assert.equal(page.older, whole.missions.length + whole.older - page.missions.length);
  const plain = await list('', 1); assert.equal(plain.missions.length, 1); S.turnSettlers.delete(runs);
});

// A thread outside of the window of the index has no card there: it is left out of the older ones, and it is among those that were put away.
test('threads from long ago are put away, too', async () => {
  await S.writeConfig({ ...(await S.readConfig()), threadIndexRecent: 10 });
  const old = []; for (let n = 1; n < 4; n += 1) old.push(await thread('old ' + n, 40 + n));
  for (let n = 1; n < 12; n += 1) await thread('new ' + n);
  const before = await list('&archived=apart'); assert.ok(before.older >= 3, 'older: ' + before.older); assert.ok(!names(before).includes('old'));
  await put([old[1]]); assert.equal((await list('&archived=apart')).older, before.older - 1); const then = await list('&archived=apart&older=100'); assert.ok(!names(then).includes('old 2')); assert.ok(names(then).includes('old 1')); assert.ok(names(await list('&archived=only')).includes('old 2'));
});

// Far back and put away, and then it runs: it has no card in the index, and it is in the list all the same.
test('a thread from long ago that was put away is in the list while it runs', async () => {
  const id = await thread('long ago', 60); await put([id]); for (let n = 0; n < 12; n += 1) await thread('newer ' + n); assert.ok(names(await list('&archived=only')).includes('long ago')); assert.ok(!names(await list('&archived=apart')).includes('long ago'));
  S.turnSettlers.set(id, { driverRunId: 'run', source: 'http' });
  const now = await list('&archived=apart'); assert.ok(names(now).includes('long ago')); assert.ok(!names(await list('&archived=only')).includes('long ago')); S.turnSettlers.delete(id);
});

test('more than one part of them: the number is the whole number, and the next part is there to ask for', async () => {
  const at = new Date(Date.now() - 90 * 86400000).toISOString();
  for (let n = 0; n < 520; n += 1) fs.writeFileSync(path.join(S.paths.sessions, 'sess_many_' + n + '.json'), JSON.stringify({ id: 'sess_many_' + n, title: 'many', cwd: root, createdAt: at, updatedAt: at, storageVersion: 2, messageCount: 0, turnSeq: 1, archivedTurnSeq: 1, messages: [], providerHistory: [] }));
  const first = await list('&archived=only'), all = await list('&archived=only&older=500');
  assert.ok(first.archived >= 520); assert.deepEqual([first.missions.length, first.older, all.missions.length, all.older], [500, first.archived - 500, first.archived, 0]);
});
