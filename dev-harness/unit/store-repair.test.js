'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = fs.promises, path = require('node:path');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'undo-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_DISABLE_SEMANTIC: '1', WCW_TEST_NO_NET_ANCHORS: '1' });
const S = require('../lib/server-internals').loadServerInternals([
  'paths', 'createSession', 'loadSession', 'saveSession', 'dropSessionBodyState', 'rewindSession', 'journalRollback',
  'journalReadBefore', 'journalRecordMany', 'journalReadIndex', 'journalBytesImage', 'sessionNotesPath', 'writeSessionNotes', 'readSessionNotes',
  'whileSessionHeld', 'SESSION_HELD', 'flushWorkbenchLogs', 'flushSessionIndex', 'handleCheckpointApiRoutes'
]);
fs.mkdirSync(S.paths.sessions, { recursive: true });
fs.writeFileSync(S.paths.config, JSON.stringify({ configSchema: 7, defaultWorkspace: root, desktopMcp: { enabled: false, autodetect: false }, autoImportClaudeCodeMcp: false }));
test.after(async () => {
  await S.flushSessionIndex(); await S.flushWorkbenchLogs({ allowFailure: true });
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 });
});
async function chat(turns = [1, 2]) {
  const s = await S.createSession({ cwd: root, title: 'undo' });
  s.turnSeq = turns.at(-1);
  s.messages = turns.flatMap(turnSeq => ['user', 'assistant'].map(role => ({ role, turnSeq, content: role + turnSeq })));
  s.providerHistory = s.messages.map(({ role, content }) => ({ role, content }));
  await S.saveSession(s);
  return s.id;
}
function deny(t, matches) {
  const rename = fsp.rename;
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (matches(to)) throw Object.assign(Error('held'), { code: 'EBUSY' });
    return rename(from, to);
  });
}
test('S1 missing numbered turn cannot select its replacement by position', async () => {
  const id = await chat([1, 3]);
  assert.equal((await S.rewindSession(id, 2, false)).ok, false);
  assert.equal((await S.loadSession(id)).messages.at(-1).content, 'assistant3');
});
test('S2 rewind skips a detached checkpoint between two visible turns', async () => {
  const id = await chat([1, 3]), file = path.join(root, 'kept.txt');
  fs.writeFileSync(file, 'mine');
  await S.journalRecordMany(id, 2, [{ tool: 'file_write', filePath: file, op: 'create', confirmed: true, afterImage: S.journalBytesImage(Buffer.from('mine')) }]);
  assert.equal((await S.rewindSession(id, 1, true)).ok, true);
  assert.ok(fs.existsSync(file), 'kept file was deleted');
});
test('S3 failed pair restore keeps both originals for retry', async t => {
  const id = await chat(), bodies = ['messages', 'provider'].map(k => path.join(S.paths.sessions, id + '.' + k + '.ndjson'));
  for (const file of bodies) {
    fs.copyFileSync(file, file + '.prevbody');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('\n').slice(0, 2).join('\n') + '\n');
  }
  S.dropSessionBodyState(id);
  deny(t, to => to === bodies[1]);
  await assert.rejects(S.loadSession(id), { code: 'storage.read_failed' });
  for (const file of bodies) assert.ok(fs.existsSync(file + '.prevbody'));
  t.mock.restoreAll();
  const restored = await S.loadSession(id);
  assert.deepEqual([restored.messages.length, restored.providerHistory.length], [4, 4]);
});
test('S6 one path reverts both edits, leaving other paths alone', async () => {
  const id = await chat(), file = path.join(root, 'twice.txt');
  fs.writeFileSync(file, '2');
  for (const n of [0, 1]) await S.journalRecordMany(id, 2, [{ tool: 'file_edit', filePath: file, op: 'modify', confirmed: true, beforeContent: Buffer.from(String(n)), afterImage: S.journalBytesImage(Buffer.from(String(n + 1))) }]);
  const last = (await S.journalReadIndex(id)).at(-1), other = path.join(root, 'other.txt');
  fs.writeFileSync(other, 'mine');
  await S.journalRecordMany(id, 2, [{ tool: 'file_write', filePath: other, op: 'create', confirmed: true, afterImage: S.journalBytesImage(Buffer.from('mine')) }]);
  const back = await S.journalRollback(id, 2, last.entrySeq, null, null, null, true);
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.equal(fs.readFileSync(file, 'utf8'), '0');
  assert.ok(fs.existsSync(other));
});
test('S7 failed note clearing cannot feed the next generation', async t => {
  const id = await chat();
  await S.writeSessionNotes(id, '<!-- schema:1 session:test turnSeq:2 -->\nDiscarded decision');
  deny(t, to => to === S.sessionNotesPath(id));
  assert.ok((await S.rewindSession(id, 2, false)).ok);
  t.mock.restoreAll();
  const reopened = await S.loadSession(id);
  assert.ok(reopened.rewindGen > 0);
  assert.ok(!await S.readSessionNotes(id, { rewindGen: reopened.rewindGen }), 'discarded notes still readable');
});
test('S9 retry budget ignores a backward wall clock step', async t => {
  const old = S.SESSION_HELD.patienceMs;
  S.SESSION_HELD.patienceMs = 0;
  let calls = 0;
  t.mock.method(Date, 'now', () => calls ? 0 : 3600000);
  try {
    await assert.rejects(S.whileSessionHeld(() => { calls++; throw Object.assign(Error('busy'), { code: calls < 2 ? 'EBUSY' : 'limit' }); }), { code: 'EBUSY' });
  } finally { S.SESSION_HELD.patienceMs = old; }
});

test('S4 an interrupted index commit cannot undo a replacement again', async t => {
  const id = await chat(), file = path.join(root, 'once.txt');
  fs.writeFileSync(file, 'mine');
  await S.journalRecordMany(id, 2, [{ tool: 'file_write', filePath: file, op: 'create', confirmed: true, afterImage: S.journalBytesImage(Buffer.from('mine')) }]);
  deny(t, to => to.endsWith('index.json') && to.includes(id) && !fs.existsSync(file));
  const back = await S.journalRollback(id, 2);
  assert.ok(!fs.existsSync(file));
  assert.equal(back.ok, false, 'index failure reported as success');
  t.mock.restoreAll();
  fs.writeFileSync(file, 'mine');
  assert.equal((await S.journalRollback(id, 2)).ok, false);
  assert.ok(fs.existsSync(file));
});
async function policy(storagePolicy, expectedPolicy) {
  const req = Object.assign(require('node:stream').Readable.from([Buffer.from(JSON.stringify({ storagePolicy, expectedPolicy }))]), { method: 'POST', headers: {} });
  let body = '';
  const res = { setHeader() {}, writeHead(code) { this.statusCode = code; }, write(part) { body += part; }, end(part) { body += part || ''; } };
  await S.handleCheckpointApiRoutes(req, res, '/api/storage/policy');
  return { status: res.statusCode, ...JSON.parse(body) };
}
test('S5 policy updates preserve unrelated fields and reject conflicting edits', async () => {
  assert.equal((await policy({ engineTranscriptDays: 0 })).policy.engineTranscriptDays, 0);
  assert.equal((await policy({ logsKeepDays: 60 })).policy.engineTranscriptDays, 0);
  assert.equal((await policy({ engineTranscriptDays: 10 }, { engineTranscriptDays: 30 })).status, 409);
});

test('S4 a locked index prevents mutation and an interrupted commit preserves the archive', async t => {
  const id = await chat(), file = path.join(root, 'locked.txt');
  fs.writeFileSync(file, 'new');
  const [row] = await S.journalRecordMany(id, 2, [{ tool: 'file_edit', filePath: file, op: 'modify', confirmed: true, beforeContent: Buffer.from('old'), afterImage: S.journalBytesImage(Buffer.from('new')) }]);
  const index = to => to.endsWith('index.json') && to.includes(id);
  deny(t, index);
  assert.equal((await S.journalRollback(id, 2)).ok, false);
  assert.equal(fs.readFileSync(file, 'utf8'), 'new');
  t.mock.restoreAll();
  deny(t, to => index(to) && fs.readFileSync(file, 'utf8') === 'old');
  assert.equal((await S.journalRollback(id, 2)).ok, false);
  t.mock.restoreAll();
  assert.equal((await S.journalReadBefore(id, 2, row.entrySeq)).toString(), 'old');
  await S.journalRollback(id, 2);
  assert.deepEqual(await S.journalReadIndex(id), []);
});
test('S1 unnumbered history still opens, rewinds and continues', async () => {
  const id = await chat(), original = await S.loadSession(id);
  for (const message of original.messages) delete message.turnSeq;
  await S.saveSession(original);
  assert.equal((await S.rewindSession(id, 2, false)).lastUserText, 'user2');
  const next = await S.loadSession(id);
  next.messages.push({ role: 'user', content: 'continue', turnSeq: ++next.turnSeq });
  await S.saveSession(next);
  assert.deepEqual((await S.loadSession(id)).messages.map(m => m.content), ['user1', 'assistant1', 'continue']);
});
