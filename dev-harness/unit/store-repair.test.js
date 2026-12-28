'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = fs.promises, path = require('node:path');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'undo-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_DISABLE_SEMANTIC: '1', WCW_TEST_NO_NET_ANCHORS: '1' });
const S = require('../lib/server-internals').loadServerInternals([
  'buildTurnSummary', 'TOOL_HANDLERS', 'turnJournalEntries', 'reconcileWorkspaceTurnBaseline', 'captureTreeWorkspaceBaseline',
  'paths', 'createSession', 'loadSession', 'saveSession', 'dropSessionBodyState', 'rewindSession', 'journalRollback', 'changeSessionHead', 'journalTargetOf',
  'journalReadBefore', 'journalRecordMany', 'journalReadIndex', 'journalIndexPath', 'journalBytesImage', 'sessionNotesPath', 'writeSessionNotes', 'readSessionNotes',
  'whileSessionHeld', 'SESSION_HELD', 'flushWorkbenchLogs', 'flushSessionIndex', 'handleCheckpointApiRoutes', 'toolCall'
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
test('an interrupted rewrite with unchanged line counts still needs its original pair', async t => {
  const id = await chat(), session = await S.loadSession(id);
  const provider = path.join(S.paths.sessions, id + '.provider.ndjson');
  session.messages[0].content = session.providerHistory[0].content = 'new text';
  deny(t, file => file === path.join(S.paths.sessions, id + '.json'));
  await assert.rejects(S.saveSession(session));
  t.mock.restoreAll();
  // Simulate stopping between the two body replacements.
  fs.copyFileSync(provider + '.prevbody', provider);
  S.dropSessionBodyState(id);
  const recovered = await S.loadSession(id);
  assert.deepEqual([recovered.messages[0].content, recovered.providerHistory[0].content], ['user1', 'user1']);
});
test('an equal-length rewrite with a committed head survives failed backup cleanup', async t => {
  const id = await chat(), session = await S.loadSession(id), unlink = fsp.unlink;
  session.messages[0].content = session.providerHistory[0].content = 'saved';
  t.mock.method(fsp, 'unlink', async file => {
    if (file.includes('.prevbody') && fs.existsSync(file)) throw Object.assign(Error('busy'), { code: 'EBUSY' });
    return unlink(file);
  });
  await S.saveSession(session);
  t.mock.restoreAll();
  S.dropSessionBodyState(id);
  const recovered = await S.loadSession(id);
  assert.deepEqual([recovered.messages[0].content, recovered.providerHistory[0].content], ['saved', 'saved']);
});
test('retry after locked cleanup cannot stamp a stale half as current', async t => {
  const id = await chat(), s = await S.loadSession(id), unlink = fsp.unlink, rename = fsp.rename;
  const backup = path.join(S.paths.sessions, id + '.messages.ndjson.prevbody');
  t.mock.method(fsp, 'unlink', async file => {
    if (file === backup && fs.existsSync(file)) throw Object.assign(Error('held'), { code: 'EBUSY' });
    return unlink(file);
  });
  s.messages[0].content = s.providerHistory[0].content = 'saved';
  await S.saveSession(s);
  for (const file of [backup + '.head', path.join(S.paths.sessions, id + '.provider.ndjson.prevbody')])
    if (fs.existsSync(file)) fs.unlinkSync(file);
  s.messages[0].content = s.providerHistory[0].content = 'retry';
  await assert.rejects(S.saveSession(s), { code: 'EBUSY' });
  t.mock.restoreAll();
  t.mock.method(fsp, 'rename', async (from, to) => {
    await rename(from, to);
    if (to === backup + '.head') throw Object.assign(Error('interrupted'), { code: 'EIO' });
  });
  await assert.rejects(S.saveSession(s), /interrupted/);
  t.mock.restoreAll();
  S.dropSessionBodyState(id);
  const back = await S.loadSession(id);
  assert.deepEqual([back.messages[0].content, back.providerHistory[0].content], ['saved', 'saved']);
});
test('a lone unstamped backup cannot repair a damaged body by borrowing live history', async () => {
  const id = await chat([1]), file = path.join(S.paths.sessions, id + '.messages.ndjson');
  const old = fs.readFileSync(file, 'utf8').replace('user1', 'stale');
  fs.writeFileSync(file + '.prevbody', old);
  fs.writeFileSync(file, '');
  S.dropSessionBodyState(id);
  await assert.rejects(S.loadSession(id), { code: 'storage.read_failed' });
  assert.equal(fs.readFileSync(file + '.prevbody', 'utf8'), old);
  assert.equal(fs.readFileSync(file, 'utf8'), '');
});
for (const missing of ['messages', 'provider', 'both']) test('incomplete stamped pair stays untouched with equal counts, missing ' + missing, async t => {
  const id = await chat([1]), session = await S.loadSession(id), base = path.join(S.paths.sessions, id);
  session.messages[0].content = session.providerHistory[0].content = 'uncommitted';
  failHead(t, id);
  await assert.rejects(S.saveSession(session), { code: 'ENOSPC' });
  t.mock.restoreAll();
  const messages = base + '.messages.ndjson', provider = base + '.provider.ndjson';
  fs.copyFileSync(provider + '.prevbody', provider);
  const backups = [messages, provider].map(file => file + '.prevbody');
  const absent = backups.filter(file => missing === 'both' || file === base + '.' + missing + '.ndjson.prevbody');
  for (const file of absent) fs.renameSync(file, file + '.away');
  const files = [messages, provider, messages + '.prevbody.head', ...backups.filter(file => !absent.includes(file))];
  const read = () => files.map(file => fs.readFileSync(file, 'utf8')), before = read();
  S.dropSessionBodyState(id);
  await assert.rejects(S.loadSession(id), { code: 'storage.read_failed' });
  assert.deepEqual(read(), before);
  for (const file of absent) fs.renameSync(file + '.away', file);
  const recovered = await S.loadSession(id);
  assert.deepEqual([recovered.messages[0].content, recovered.providerHistory[0].content], ['user1', 'user1']);
});
test('locked second backup after recovery cannot block the next save', async t => {
  const id = await chat(), s = await S.loadSession(id), unlink = fsp.unlink;
  s.messages[0].content = s.providerHistory[0].content = 'uncommitted';
  failHead(t, id);
  await assert.rejects(S.saveSession(s), { code: 'ENOSPC' });
  t.mock.restoreAll();
  t.mock.method(fsp, 'unlink', async file => {
    if (file.endsWith('.provider.ndjson.prevbody')) throw Object.assign(Error('held'), { code: 'EBUSY' });
    return unlink(file);
  });
  const loaded = await S.loadSession(id);
  assert.equal(loaded.messages[0].content, 'user1');
  t.mock.restoreAll();
  loaded.messages[0].content = 'saved';
  await S.saveSession(loaded);
  assert.equal((await S.loadSession(id)).messages[0].content, 'saved');
});
test('S6 one path reverts both edits, leaving other paths alone', async () => {
  const id = await chat(), file = path.join(root, 'twice.txt');
  fs.writeFileSync(file, '0');
  const ctx = { sessionId: id, turnSeq: 2, workingDir: root, session: { id, cwd: root }, config: {} };
  for (const n of [0, 1]) assert.ok((await S.toolCall('file_edit', { path: file, oldText: String(n), newText: String(n + 1) }, ctx)).ok);
  const last = (await S.journalReadIndex(id)).at(-1), other = path.join(root, 'other.txt');
  fs.writeFileSync(other, 'mine');
  await S.journalRecordMany(id, 2, [{ tool: 'file_write', filePath: other, op: 'create', confirmed: true, afterImage: S.journalBytesImage(Buffer.from('mine')) }]);
  const back = await S.journalRollback(id, 2, last.entrySeq, null, null, null, true);
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.equal(fs.readFileSync(file, 'utf8'), '0');
  assert.ok(fs.existsSync(other));
});
test('a locked note stops rewind before the conversation or files change', async t => {
  const id = await chat();
  const file = path.join(root, 'still-here.txt');
  fs.writeFileSync(file, 'new');
  await S.journalRecordMany(id, 2, [{ tool: 'file_write', filePath: file, op: 'create', confirmed: true, afterImage: S.journalBytesImage(Buffer.from('new')) }]);
  await S.writeSessionNotes(id, '<!-- schema:1 session:test turnSeq:2 -->\nDiscarded decision');
  deny(t, to => to === S.sessionNotesPath(id));
  await assert.rejects(S.rewindSession(id, 2, true), { code: 'EBUSY' });
  t.mock.restoreAll();
  assert.equal((await S.loadSession(id)).messages.length, 4);
  assert.equal(fs.readFileSync(file, 'utf8'), 'new');
  assert.ok((await S.rewindSession(id, 2, true)).ok);
  assert.equal(await S.readSessionNotes(id), '');
  assert.equal(fs.existsSync(file), false);
});
test('notes from earlier turns still apply after a rewind', async () => {
  const id = await chat(), older = await S.loadSession(id), notes = '<!-- schema:1 session:test turnSeq:1 -->\nKept decision';
  await S.writeSessionNotes(id, notes);
  assert.ok((await S.rewindSession(id, 2, false)).ok);
  await S.writeSessionNotes(id, 'late decision', older);
  assert.equal(await S.readSessionNotes(id), notes);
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

test('a checkpoint without file identity requires a fresh comparison', async () => {
  const id = await chat(), file = path.join(root, 'unverified.txt');
  fs.writeFileSync(file, 'kept');
  await S.journalRecordMany(id, 2, [{ tool: 'file_write', filePath: file, op: 'create', confirmed: true, afterImage: S.journalBytesImage(Buffer.from('kept')) }]);
  const [row] = await S.journalReadIndex(id);
  delete row.version;
  fs.writeFileSync(S.journalIndexPath(id), JSON.stringify([row]));
  const back = await S.journalRollback(id, 2);
  assert.equal(back.ok, false);
  assert.match(back.failed[0].reason, /^workspace_file_changed/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'kept');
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
  assert.equal((await S.journalRollback(id, 2)).ok, false);
  assert.equal((await S.journalReadIndex(id))[0].undoPending, true);
  assert.equal((await S.journalReadBefore(id, 2, row.entrySeq)).toString(), 'old');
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

test('an old confirmation and a later rewind cannot undo a file explicitly kept', async () => {
  const id = await chat(), file = path.join(root, 'stay.txt');
  fs.writeFileSync(file, 'saved');
  await S.journalRecordMany(id, 2, [{ tool: 'file_write', filePath: file, op: 'create', confirmed: true, afterImage: S.journalBytesImage(Buffer.from('saved')) }]);
  assert.ok((await S.rewindSession(id, 2, false)).ok);
  assert.equal((await S.journalReadIndex(id))[0].afterImage, undefined);
  assert.equal((await S.journalRollback(id, 2)).ok, false);
  assert.ok((await S.rewindSession(id, 1, true)).ok);
  assert.equal(fs.readFileSync(file, 'utf8'), 'saved');
});
test('unnumbered messages never authorize a range of file deletions', async () => {
  const id = await chat(), original = await S.loadSession(id), file = path.join(root, 'legacy.txt');
  for (const message of original.messages) delete message.turnSeq;
  original.turnSeq = 4;
  await S.saveSession(original);
  fs.writeFileSync(file, 'kept');
  await S.journalRecordMany(id, 3, [{ tool: 'file_write', filePath: file, op: 'create', confirmed: true, afterImage: S.journalBytesImage(Buffer.from('kept')) }]);
  const back = await S.rewindSession(id, 1, true);
  assert.equal(fs.readFileSync(file, 'utf8'), 'kept');
  assert.equal(back.filesFailed[0].path, file);
});
test('a missing file restored by undo never replaces a new arrival', async t => {
  const id = await chat(), file = path.join(root, 'arrival.txt');
  await S.journalRecordMany(id, 2, [{ tool: 'file_delete', filePath: file, op: 'delete', confirmed: true, beforeContent: Buffer.from('old') }]);
  for (const method of ['rename', 'link']) {
    const publish = fsp[method];
    t.mock.method(fsp, method, async (a, b, ...rest) => {
      if (b === file) fs.writeFileSync(file, 'new');
      return publish(a, b, ...rest);
    });
  }
  const undo = await S.journalRollback(id, 2);
  assert.equal(fs.readFileSync(file, 'utf8'), 'new');
  assert.equal(undo.ok, false);
});
test('a failed second backup stops a shrink before either body changes', async t => {
  const id = await chat(), copy = fsp.copyFile;
  t.mock.method(fsp, 'copyFile', (a, b, ...rest) => {
    if (b.endsWith('.provider.ndjson.prevbody')) return Promise.reject(Object.assign(Error('full'), { code: 'ENOSPC' }));
    return copy(a, b, ...rest);
  });
  await assert.rejects(S.rewindSession(id, 2, false));
  t.mock.restoreAll();
  const recovered = await S.loadSession(id);
  assert.deepEqual([recovered.messages.length, recovered.providerHistory.length], [4, 4]);
});
test('a stale title save after a failed rewrite preserves both committed tails', async t => {
  const id = await chat([1]), older = await S.loadSession(id), newer = await S.loadSession(id);
  for (const rows of [newer.messages, newer.providerHistory]) rows.push({ role: 'user', content: 'tail' });
  await S.saveSession(newer);
  newer.messages[0].content = newer.providerHistory[0].content = 'failed';
  const rename = fsp.rename;
  let once = true;
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (once && to.endsWith(id + '.provider.ndjson')) {
      once = false;
      throw Object.assign(Error('full'), { code: 'ENOSPC' });
    }
    return rename(from, to);
  });
  await assert.rejects(S.saveSession(newer), { code: 'ENOSPC' });
  older.title = 'changed';
  for (const field of ['messages', 'providerHistory']) {
    const divergent = structuredClone(older);
    divergent[field][0].content = 'different';
    await assert.rejects(S.saveSession(divergent), { code: 'storage.read_failed' });
  }
  await S.saveSession(older);
  const back = await S.loadSession(id);
  for (const rows of [back.messages, back.providerHistory]) assert.deepEqual(rows.map(m => m.content), ['user1', 'assistant1', 'tail']);
});
for (const fault of ['backup', 'head']) test('short body repair resumes after failed ' + fault, async t => {
  const id = await chat([1]), file = path.join(S.paths.sessions, id + '.messages.ndjson');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').split('\n')[0] + '\n');
  if (fault === 'head') failHead(t, id);
  else {
    const copy = fsp.copyFile;
    t.mock.method(fsp, 'copyFile', async (from, to, ...args) => {
      if (to.endsWith('.provider.ndjson.prevbody')) throw Object.assign(Error('full'), { code: 'ENOSPC' });
      return copy(from, to, ...args);
    });
  }
  for (let i = 0; i < 3; i++) {
    S.dropSessionBodyState(id);
    const back = await S.loadSession(id);
    assert.deepEqual(back.messages.map(m => m.content), ['user1']);
    assert.equal(back.providerHistory.length, 2);
    t.mock.restoreAll();
  }
});
test('rewind excludes a partly restored path when an index failure skips its creation', async t => {
  const id = await chat([1, 2, 3]), session = await S.loadSession(id), a = path.join(root, id + 'a.txt'), b = a + '.b';
  const summaryOnly = a + '.summary';
  session.messages[1].turnSummary = { turnSeq: 1, filesChanged: [{ path: summaryOnly }] };
  await S.saveSession(session);
  for (const [turnSeq, file, content] of [[1, a, 'first'], [2, b, 'second'], [3, a, 'third']])
    assert.ok((await S.toolCall('file_write', { path: file, content }, { sessionId: id, turnSeq, session, workingDir: root, config: {} })).ok);
  const rename = fsp.rename;
  let hit = false;
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (!hit && to === S.journalIndexPath(id) && JSON.parse(fs.readFileSync(from, 'utf8')).some(e => e.turnSeq === 2 && e.undoPending)) {
      hit = true;
      throw Object.assign(Error('full'), { code: 'ENOSPC' });
    }
    return rename(from, to);
  });
  const back = await S.rewindSession(id, 1, true);
  assert.ok(hit && back.ok && back.filesFailed.some(row => row.path === b));
  assert.equal(fs.readFileSync(a, 'utf8'), 'first');
  assert.deepEqual(back.filesNotRestored.sort(), [a, summaryOnly].sort());
  assert.deepEqual(back.filesReverted, []);
});
function failHead(t, id) {
  const rename = fsp.rename;
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (to === path.join(S.paths.sessions, id + '.json')) throw Object.assign(Error('full'), { code: 'ENOSPC' });
    return rename(from, to);
  });
}
test('failed append and failed rewrite retry recover only committed rows', async t => {
  const id = await chat([1]), session = await S.loadSession(id);
  for (const rows of [session.messages, session.providerHistory]) rows.push({ role: 'user', content: 'extra' });
  failHead(t, id);
  await assert.rejects(S.saveSession(session), { code: 'ENOSPC' });
  assert.equal(fs.existsSync(path.join(S.paths.sessions, id + '.messages.ndjson.prevbody')), false);
  await assert.rejects(S.saveSession(session), { code: 'ENOSPC' });
  t.mock.restoreAll();
  for (let i = 0; i < 2; i++) {
    S.dropSessionBodyState(id);
    const back = await S.loadSession(id);
    for (const rows of [back.messages, back.providerHistory]) assert.deepEqual(rows.map(m => m.content), ['user1', 'assistant1']);
  }
});
test('a seen update cannot commit a torn pair with equal counts', async t => {
  const id = await chat([1]), session = await S.loadSession(id);
  session.messages[0].content = session.providerHistory[0].content = 'uncommitted';
  failHead(t, id);
  await assert.rejects(S.saveSession(session), { code: 'ENOSPC' });
  t.mock.restoreAll();
  const file = path.join(S.paths.sessions, id + '.provider.ndjson');
  fs.copyFileSync(file + '.prevbody', file);
  assert.ok(await S.changeSessionHead(id, head => { head.seenTurnSeq = 1; }));
  S.dropSessionBodyState(id);
  const back = await S.loadSession(id);
  assert.deepEqual([back.messages[0].content, back.providerHistory[0].content, back.seenTurnSeq], ['user1', 'user1', 1]);
});
for (const type of ['short', 'extra', 'corrupt', 'unrelated']) test('recovery rejects invalid backups (' + type + ')', async t => {
  const id = await chat(), session = await S.loadSession(id), file = path.join(S.paths.sessions, id + '.messages.ndjson.prevbody');
  session.messages.length = session.providerHistory.length = 2;
  failHead(t, id);
  await assert.rejects(S.saveSession(session, { shrinkBody: true }), { code: 'ENOSPC' });
  t.mock.restoreAll();
  if (type === 'unrelated') fs.writeFileSync(file + '.head', 'body:other:unrelated');
  else if (type === 'short') fs.writeFileSync(file, '{}\n');
  else fs.appendFileSync(file, type === 'extra' ? '{}\n' : 'bad\n');
  S.dropSessionBodyState(id);
  await assert.rejects(S.loadSession(id), { code: 'storage.read_failed' });
  assert.ok(fs.existsSync(file));
});
for (const commit of [false, true]) test('pending notes and checkpoints follow the committed rewind generation ' + commit, async t => {
  const id = await chat([1]), file = path.join(root, id + '-rewind.txt');
  fs.writeFileSync(file, 'new');
  await S.writeSessionNotes(id, 'notes');
  await S.journalRecordMany(id, 1, [{ tool: 'file_write', filePath: file, op: 'create', confirmed: true, afterImage: S.journalBytesImage(Buffer.from('new')) }]);
  const rename = fsp.rename;
  let reached = false;
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (to === path.join(S.paths.sessions, id + '.json')) {
      reached = true;
      if (!commit) throw Object.assign(Error('full'), { code: 'ENOSPC' });
    }
    if (reached && [S.sessionNotesPath(id), S.journalIndexPath(id)].includes(to)) throw Object.assign(Error('full'), { code: 'ENOSPC' });
    return rename(from, to);
  });
  if (commit) assert.ok((await S.rewindSession(id, 1, false)).ok);
  else await assert.rejects(S.rewindSession(id, 1, false), { code: 'ENOSPC' });
  t.mock.restoreAll();
  assert.ok(reached);
  assert.ok(fs.readFileSync(S.sessionNotesPath(id), 'utf8').includes('notes'));
  assert.ok(JSON.parse(fs.readFileSync(S.journalIndexPath(id), 'utf8'))[0].afterImage);
  const reloaded = require('../lib/server-internals').loadServerInternals(['loadSession', 'readSessionNotes', 'journalReadIndex', 'journalRollback', 'flushSessionIndex', 'flushWorkbenchLogs']);
  try {
    assert.equal((await reloaded.loadSession(id)).messages.length, commit ? 0 : 2);
    assert.equal(await reloaded.readSessionNotes(id), commit ? '' : 'notes');
    const [row] = await reloaded.journalReadIndex(id);
    assert.deepEqual([!!row.kept, !!row.afterImage], [commit, !commit]);
    assert.equal((await reloaded.journalRollback(id, 1)).ok, !commit);
    assert.equal(fs.existsSync(file), commit);
  } finally { await reloaded.flushSessionIndex(); await reloaded.flushWorkbenchLogs({ allowFailure: true }); }
});
for (const mode of ['ordinary', 'reviewed', 'arrival', 'changed', 'replaced']) test('exclusive restore without hard links ' + mode, async t => {
  const id = await chat(), file = path.join(root, mode + '-deleted.txt'), before = Buffer.from('original');
  await S.journalRecordMany(id, 2, [{ tool: 'file_delete', filePath: file, op: 'delete', confirmed: true, beforeContent: before }]);
  const [row] = await S.journalReadIndex(id), open = fsp.open;
  const review = mode === 'reviewed' ? { state: 'missing', checkpoint: { ...row, ...await S.journalTargetOf(file, row.afterImage), beforeSha256: S.journalBytesImage(before).sha256 } } : null;
  t.mock.method(fsp, 'link', async () => { throw Object.assign(Error('links'), { code: 'ENOTSUP' }); });
  const replace = () => { fs.renameSync(file, file + '.prior'); fs.writeFileSync(file, before); };
  t.mock.method(fsp, 'open', async (name, flags, ...rest) => {
    if (name !== file || flags !== 'wx') return open(name, flags, ...rest);
    if (mode === 'arrival') fs.writeFileSync(file, 'saved');
    const handle = await open(name, flags, ...rest), close = handle.close.bind(handle);
    handle.close = async () => {
      await close();
      if (mode === 'changed') fs.writeFileSync(file, 'saved');
      if (mode === 'replaced') replace();
    };
    return handle;
  });
  const undo = await S.journalRollback(id, 2, row.entrySeq, null, null, review);
  const success = ['ordinary', 'reviewed'].includes(mode);
  assert.equal(undo.ok, success, JSON.stringify(undo));
  assert.equal(fs.readFileSync(file, 'utf8'), success || mode === 'replaced' ? 'original' : 'saved');
  if (!success) assert.deepEqual(await S.journalReadBefore(id, 2, row.entrySeq), before);
});
async function rollbackApi(sessionId, options = {}) {
  const data = JSON.stringify({ sessionId, turnSeq: 2, ...options });
  const req = Object.assign(require('node:stream').Readable.from([Buffer.from(data)]), { method: 'POST', headers: {} });
  let reply;
  await S.handleCheckpointApiRoutes(req, { writeHead() {}, end(body) { reply = JSON.parse(body); } }, '/api/checkpoints/rollback');
  return reply;
}
async function commandThenEdit(t, mode) {
  const id = await chat(), session = await S.loadSession(id), cwd = path.join(root, id), file = path.join(cwd, 'data.txt');
  fs.mkdirSync(cwd);
  fs.writeFileSync(file, 'A');
  fs.utimesSync(file, 1, 1);
  const baseline = ['same', 'named', 'dryBaseline', 'dryAddress'].includes(mode) ? await S.captureTreeWorkspaceBaseline(cwd) : null;
  const command = mode.startsWith('dry') ? 'Set-Content data.txt ' + (mode === 'dryAddress' ? 'https://example.invalid' : 'sample') + ' -WhatIf; Start-Sleep 2'
    : ['named', 'unverified', 'replaced'].includes(mode) ? 'Set-Content -Path data.txt -Value B -NoNewline' : 'run';
  const ctx = { sessionId: id, turnSeq: 2, workingDir: cwd, session, config: {} };
  t.mock.method(S.TOOL_HANDLERS.powershell_run, 'handler', async () => {
    if (mode !== 'same') fs.writeFileSync(file, 'B');
    return { ok: true };
  });
  const ran = await S.toolCall('powershell_run', { command }, ctx);
  assert.ok(ran.ok);
  const calls = [{ name: 'powershell_run', input: { command }, result: ran }];
  if (mode === 'replaced') { fs.renameSync(file, file + '.old'); fs.writeFileSync(file, 'B'); }
  for (const [oldText, newText] of [[mode === 'same' ? 'A' : 'B', 'C'], ['C', 'D']]) {
    const input = { path: file, oldText, newText };
    const result = await S.toolCall('file_edit', input, ctx);
    assert.equal(result.ok, true);
    calls.push({ name: 'file_edit', input, result });
  }
  await S.reconcileWorkspaceTurnBaseline(baseline, id, 2, cwd, calls);
  const summary = S.buildTurnSummary(2, calls, 'openai', await S.turnJournalEntries(id, 2), cwd);
  Object.assign(session.messages.at(-1), { toolCalls: calls, turnSummary: summary });
  await S.saveSession(session);
  return { id, file, row: summary.filesChanged[0] };
}
for (const mode of ['named', 'same']) test('undo reaches a verified start after a command and two edits ' + mode, async t => {
  const { id, file, row } = await commandThenEdit(t, mode);
  assert.equal(row.revertible, true);
  const back = await rollbackApi(id);
  assert.deepEqual([fs.readFileSync(file, 'utf8'), back.failed], ['A', []]);
});
for (const scope of ['turn', 'file', 'rewind', 'replaced', 'dry', 'dryBaseline', 'dryAddress', 'unverified']) test('only the edits are undone when the command input is unknown ' + scope, async t => {
  const { id, file, row } = await commandThenEdit(t, scope);
  assert.deepEqual([row.revertible, row.editOnly], [false, true]);
  if (scope === 'unverified') assert.ok((await S.journalReadIndex(id)).some(e => e.beforeNative && e.unclear));
  const rewind = scope === 'rewind';
  const back = rewind ? await S.rewindSession(id, 2, true) : await rollbackApi(id, scope === 'file' ? { entrySeq: row.entrySeq, wholePath: true } : {});
  assert.deepEqual([fs.readFileSync(file, 'utf8'), back.filesReverted || back.reverted], ['B', []]);
  const failed = back.filesFailed || back.failed;
  assert.equal(failed.length, 1);
  assert.deepEqual([failed[0].path, failed[0].partial], [file, true]);
  assert.match(failed[0].reason, /^command_before_edit/);
  if (!rewind) {
    const [saved] = (await S.loadSession(id)).messages.at(-1).turnSummary.filesChanged;
    assert.ok(saved.partlyReverted && !saved.reverted && !saved.revertible);
  }
});
test('only a successful earlier edit rules out an earlier command without a snapshot', () => {
  const file = path.join(root, 'ordered.txt'), edit = { name: 'file_edit', input: { path: 'ordered.txt' }, result: { ok: true } };
  const command = { name: 'tool_invoke_exec', input: { name: 'powershell_run' }, result: { ok: false } };
  const can = calls => S.buildTurnSummary(2, calls, 'openai', [{ path: file, op: 'modify', tool: 'file_edit', entrySeq: 0 }], root).filesChanged.at(-1).revertible;
  assert.equal(can([edit, command]), true);
  assert.equal(can([command]), false);
  assert.equal(can([{ ...edit, result: { ok: false } }, command, edit]), false);
});
test('undo of a creation after a command warns of deletion and retires its artifact', async () => {
  const id = await chat(), session = await S.loadSession(id), file = path.join(root, id + '.txt');
  const input = { path: file, content: 'created' };
  const result = await S.toolCall('file_write', input, { sessionId: id, turnSeq: 2, workingDir: root, session, config: {} });
  const calls = [{ name: 'powershell_run', input: { command: 'Get-Date' }, result: { ok: true } }, { name: 'file_write', input, result }];
  const summary = S.buildTurnSummary(2, calls, 'openai', await S.turnJournalEntries(id, 2), root);
  summary.artifacts = [{ path: file }];
  Object.assign(session.messages.at(-1), { toolCalls: calls, turnSummary: summary });
  await S.saveSession(session);
  const row = summary.filesChanged[0];
  assert.deepEqual([row.op, row.revertible, !!row.editOnly], ['create', true, false]);
  const back = await rollbackApi(id);
  assert.deepEqual(back.failed, []);
  assert.ok(!fs.existsSync(file));
  const saved = (await S.loadSession(id)).messages.at(-1).turnSummary;
  assert.ok(saved.filesChanged[0].reverted && saved.artifacts[0].reverted);
});
test('repeat undo explains that nothing remains and leaves later changes alone', async () => {
  const id = await chat(), file = path.join(root, 'once.txt');
  await S.toolCall('file_write', { path: file, content: 'first' }, { sessionId: id, turnSeq: 2, workingDir: root, session: await S.loadSession(id), config: {} });
  assert.equal((await rollbackApi(id)).ok, true);
  fs.writeFileSync(file, 'later');
  const again = await rollbackApi(id);
  assert.equal(again.error.code, 'checkpoint.nothing_left');
  assert.match(again.error.message, /nothing left to undo/i);
  assert.equal(fs.readFileSync(file, 'utf8'), 'later');
});
test('partial undo points the saved summary to the remaining edit', async () => {
  const id = await chat(), file = path.join(root, 'partial.txt'), session = await S.loadSession(id);
  fs.writeFileSync(file, '0');
  for (const n of [0, 1]) assert.ok((await S.toolCall('file_edit', { path: file, oldText: String(n), newText: String(n + 1) },
    { sessionId: id, turnSeq: 2, workingDir: root, session, config: {} })).ok);
  session.messages.at(-1).turnSummary = { turnSeq: 2, filesChanged: [{ path: file, op: 'modify', entrySeq: 1, revertible: true }] };
  await S.saveSession(session);
  const data = JSON.stringify({ sessionId: id, turnSeq: 2, entrySeq: 1 });
  const req = Object.assign(require('node:stream').Readable.from([Buffer.from(data)]), { method: 'POST', headers: {} });
  await S.handleCheckpointApiRoutes(req, { setHeader() {}, writeHead() {}, write() {}, end() {} }, '/api/checkpoints/rollback');
  assert.equal(fs.readFileSync(file, 'utf8'), '1');
  const [row] = (await S.loadSession(id)).messages.at(-1).turnSummary.filesChanged;
  assert.equal(row.entrySeq, 0);
  assert.ok(!row.reverted && (await S.journalRollback(id, 2, row.entrySeq, null, null, null, true)).ok);
  assert.equal(fs.readFileSync(file, 'utf8'), '0');
});
