'use strict';
// "Seen" is one field of the thread head, written inside of the chain of its saves. It once loaded the whole thread and saved the whole head: a round that
// began in between was put back by the older head, and what the person had said in it could be deleted by the next undo.
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-seen-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_DISABLE_SEMANTIC: '1', WCW_TEST_NO_NET_ANCHORS: '1' });
const S = require('../lib/server-internals').loadServerInternals(['ThreadHooks', 'openThread', 'saveSession', 'loadSession', 'readSessionHeadResilient', 'flushWorkbenchLogs', 'RUNTIME', 'rewindSession']);
after(async () => { await S.flushWorkbenchLogs?.(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const { Readable } = require('node:stream');
async function seen(id, turnSeq) {
  const req = Readable.from([Buffer.from(JSON.stringify({ sessionId: id, turnSeq }))]); Object.assign(req, { method: 'POST', url: '/api/session/seen', headers: { 'x-wcw-token': (S.RUNTIME.token ||= 'page'), 'content-type': 'application/json' }, socket: { remoteAddress: '127.0.0.1' } });
  let said = ''; const res = { statusCode: 200, setHeader() {}, writeHead(code) { this.statusCode = code; }, write(part) { said += part; }, end(part) { said += part || ''; } };
  await S.ThreadHooks.seen(req, res); return { status: res.statusCode, body: said ? JSON.parse(said) : null };
}

test('a round that begins while "seen" is written is not put back by it', async () => {
  const made = await S.openThread({ by: 'user', title: 'seen', cwd: root }), session = await S.loadSession(made.id);
  Object.assign(session, { turnSeq: 5, seenTurnSeq: 4, messages: Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(2000), turnSeq: 3 + (i >> 1), createdAt: new Date(1e12 + i).toISOString() })) }); await S.saveSession(session);
  // The next round starts at the worst moment: right after the route has looked at the thread.
  const next = await S.loadSession(made.id), wait = seen(made.id, 5); next.turnSeq = 6; next.messages.push({ role: 'user', content: 'round six', turnSeq: 6, createdAt: new Date(2e12).toISOString() });
  const [answer] = await Promise.all([wait, S.saveSession(next)]);
  const head = await S.readSessionHeadResilient(made.id);
  assert.deepEqual([answer.status, head.turnSeq, (await S.loadSession(made.id)).messages.at(-1).content], [200, 6, 'round six']); assert.ok([4, 5].includes(Number(head.seenTurnSeq)));
});

test('writing it takes the head and nothing else of the thread', async () => {
  const made = await S.openThread({ by: 'user', title: 'large', cwd: root }), session = await S.loadSession(made.id);
  Object.assign(session, { turnSeq: 2, seenTurnSeq: 1, messages: [{ role: 'user', content: 'y'.repeat(300000), turnSeq: 2, createdAt: new Date(1e12).toISOString() }] }); await S.saveSession(session);
  const read = [], { readFile, open } = fs.promises, note = at => { if (String(at).includes(made.id)) read.push(path.basename(String(at))); };
  fs.promises.readFile = function (at, ...rest) { note(at); return readFile.call(this, at, ...rest); }; fs.promises.open = function (at, ...rest) { note(at); return open.call(this, at, ...rest); };
  try { assert.equal((await seen(made.id, 2)).status, 200); } finally { Object.assign(fs.promises, { readFile, open }); }
  assert.equal(Number((await S.readSessionHeadResilient(made.id)).seenTurnSeq), 2);
  assert.deepEqual([...new Set(read)].filter(name => /\.(messages|provider)\./.test(name)), [], 'the talk was read: ' + read.join(', '));
});

test('a round that was taken back is no news: the thread does not go on saying that it is done', async () => {
  const made = await S.openThread({ by: 'user', title: 'taken back', cwd: root }), session = await S.loadSession(made.id);
  const at = i => new Date(1e12 + i).toISOString();
  Object.assign(session, { turnSeq: 2, seenTurnSeq: 1, messages: [1, 2].flatMap(turnSeq => [{ role: 'user', content: 'q' + turnSeq, turnSeq, createdAt: at(turnSeq * 2) }, { role: 'assistant', content: 'a' + turnSeq, turnSeq, createdAt: at(turnSeq * 2 + 1) }]) }); await S.saveSession(session);
  const back = await S.rewindSession(made.id, 2, false); assert.equal(back.ok, true, JSON.stringify(back).slice(0, 200));
  const head = await S.readSessionHeadResilient(made.id);
  assert.deepEqual([head.turnSeq, head.seenTurnSeq], [2, 2]);
  // A thread from before stays without the word.
  const old = await S.openThread({ by: 'user', title: 'from before', cwd: root }), plain = await S.loadSession(old.id);
  Object.assign(plain, { turnSeq: 1, messages: [{ role: 'user', content: 'q', turnSeq: 1, createdAt: at(1) }] }); delete plain.seenTurnSeq; await S.saveSession(plain);
  assert.equal((await S.rewindSession(old.id, 1, false)).ok, true);
  assert.equal((await S.readSessionHeadResilient(old.id)).seenTurnSeq, undefined);
});

test('taking back a round leaves an earlier one that nobody has looked at as news', async () => {
  const at = i => new Date(1e12 + i).toISOString(), rounds = turns => turns.flatMap(turnSeq => [{ role: 'user', content: 'q' + turnSeq, turnSeq, createdAt: at(turnSeq * 2) }, { role: 'assistant', content: 'a' + turnSeq, turnSummary: { turnSeq }, createdAt: at(turnSeq * 2 + 1) }]);
  // [the last round seen, taken back from here on] → what is noted as seen; four rounds in all
  for (const [seenTurnSeq, back, want] of [[0, 2, 0], [1, 3, 1], [2, 4, 2], [1, 2, 4], [2, 3, 4], [3, 3, 4], [0, 1, 4]]) {
    const made = await S.openThread({ by: 'user', title: 'one unseen', cwd: root }), session = await S.loadSession(made.id);
    Object.assign(session, { turnSeq: 4, seenTurnSeq, messages: rounds([1, 2, 3, 4]) }); await S.saveSession(session);
    const got = await S.rewindSession(made.id, back, false); assert.equal(got.ok, true, JSON.stringify(got).slice(0, 200));
    const head = await S.readSessionHeadResilient(made.id);
    assert.deepEqual([head.turnSeq, head.seenTurnSeq], [4, want], `seen ${seenTurnSeq}, taken back from ${back} on`);
  }
});

test('S8 a failed seen write can be retried', async t => {
  const made = await S.openThread({ by: 'user', title: 'seen', cwd: root }), session = await S.loadSession(made.id);
  Object.assign(session, { turnSeq: 2, seenTurnSeq: 1 }); await S.saveSession(session);
  const rename = fs.promises.rename;
  t.mock.method(fs.promises, 'rename', async (a, b) => {
    if (b.endsWith(made.id + '.json')) throw Object.assign(Error('full'), { code: 'ENOSPC' });
    return rename(a, b);
  });
  assert.equal((await seen(made.id, 2)).status, 503);
  t.mock.restoreAll();
  assert.equal((await seen(made.id, 2)).status, 200);
  assert.equal((await S.readSessionHeadResilient(made.id)).seenTurnSeq, 2);
});
