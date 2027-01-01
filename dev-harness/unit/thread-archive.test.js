'use strict';
// A thread is put away from the list on the left (13cg, GET /api/missions?archived=): nothing of it is moved or deleted, what runs or asks is not put away in
// silence, it comes back by itself with its next round, and who does not ask (the old look, the steward) gets every thread as ever.
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-archive-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_DISABLE_SEMANTIC: '1', WCW_TEST_NO_NET_ANCHORS: '1' });
const S = require('../lib/server-internals').loadServerInternals(['ThreadHooks', 'openThread', 'saveSession', 'loadSession', 'readSessionHeadResilient', 'flushWorkbenchLogs', 'RUNTIME', 'handleMissionsApiRoutes', 'registerIntervention', 'interventionWriteChains', 'listSessions', 'writeConfig', 'readConfig']);
after(async () => { await S.flushWorkbenchLogs?.(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const { Readable } = require('node:stream');
async function ask(run, { url, body, token = (S.RUNTIME.token ||= 'page') }) {
  const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []); Object.assign(req, { method: body ? 'POST' : 'GET', url, headers: { 'x-wcw-token': token, 'content-type': 'application/json' }, socket: { remoteAddress: '127.0.0.1' } });
  let said = ''; const res = { statusCode: 200, setHeader() {}, writeHead(code) { this.statusCode = code; }, write(part) { said += part; }, end(part) { said += part || ''; } };
  await run(req, res); return { status: res.statusCode, ...(said ? JSON.parse(said) : {}) };
}
const put = (sessionIds, archived = true, token) => ask((req, res) => S.ThreadHooks.archive(req, res), { url: '/api/session/archive', body: { sessionIds, archived }, token });
const list = (query = '') => ask((req, res) => S.handleMissionsApiRoutes(req, res, '/api/missions'), { url: '/api/missions?limit=200' + query });
const names = got => got.missions.map(row => row.title).sort().join(' ');
async function thread(title, days = 0, turnSeq = 1) {
  const made = await S.openThread({ by: 'user', title, cwd: root }), session = await S.loadSession(made.id), at = new Date(Date.now() - days * 86400000).toISOString();
  Object.assign(session, { turnSeq, updatedAt: at, messages: [{ role: 'user', content: title, turnSeq, createdAt: at }] }); await S.saveSession(session, { keepUpdatedAt: true });
  return made.id;
}

test('put away and back: the list of the new look leaves it out and says how many; who does not ask gets all of them', async () => {
  const a = await thread('a'), b = await thread('b'), c = await thread('c');
  assert.equal(names(await list('&archived=apart')), 'a b c');
  assert.deepEqual(await put([a, b, a, 'session_nobody']), { status: 200, ok: true, done: [a, b], left: [{ sessionId: 'session_nobody', reason: 'gone' }] });
  const apart = await list('&archived=apart'), only = await list('&archived=only'), all = await list();
  assert.deepEqual([names(apart), apart.archived, names(only), only.archived, names(all), all.archived], ['c', 2, 'a b', 2, 'a b c', undefined]);
  assert.ok(only.missions.every(row => row.archived === true)); assert.ok((await S.listSessions()).filter(one => one.archived).length === 2);
  // Opened by name: it is read, and it is still not in the list.
  assert.equal(names(await list('&archived=apart&with=' + a)), 'c');
  assert.deepEqual((await put([a, b, c], false)).done, [a, b, c]); assert.equal(names(await list('&archived=apart')), 'a b c'); assert.equal((await list('&archived=apart')).archived, 0);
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

// A thread outside of the window of the index has no card there: it is left out of the older ones, and it is among those that were put away.
test('threads from long ago are put away, too', async () => {
  await S.writeConfig({ ...(await S.readConfig()), threadIndexRecent: 10 });
  const old = []; for (let n = 1; n < 4; n += 1) old.push(await thread('old ' + n, 40 + n));
  for (let n = 1; n < 12; n += 1) await thread('new ' + n);
  const before = await list('&archived=apart'); assert.ok(before.older >= 3, 'older: ' + before.older); assert.ok(!names(before).includes('old'));
  await put([old[1]]); assert.equal((await list('&archived=apart')).older, before.older - 1); const then = await list('&archived=apart&older=100'); assert.ok(!names(then).includes('old 2')); assert.ok(names(then).includes('old 1')); assert.ok(names(await list('&archived=only')).includes('old 2'));
});
