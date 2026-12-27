'use strict';
// Files with one row per line that may still hold a row of the withdrawn encryption (3.1): the words of a chat, its two side logs (questions and
// changes) and the packed events of a team run. The real program on an invented data folder, without a key; sealed rows from lib/sealed-data-maker.
//   A row that nobody can open is refused by a code whose text names the converter; it is not shown, not cut off, and nothing is written behind it.
//   Half a sealed row at the end was never finished. Reading passes over it, and a chat takes it away; a side log is not written behind it.
//   Plain rows are written byte for byte as before.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-sealed-rows-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), root), { RUYI_DISABLE_SEMANTIC: '1' });
const maker = require('../lib/sealed-data-maker'), { loadServerInternals } = require('../lib/server-internals');
const api = loadServerInternals(['paths', 'createSession', 'saveSession', 'loadSession', 'sessionBodyState', 'sessionBodyPerfStats', 'sessionBodyPaths', 'sessionBodyFileStamp', 'readCommittedSessionMessageTail', 'appendIntervention', 'readInterventions', 'compactInterventionJournal', 'interventionFilePath',
  'appendMissionChangeRecord', 'readMissionChangesWithMeta', 'missionChangeFilePath', 'EventStreamHooks', 'agentRunEventsFile', 'agentRunEventsArchiveText', 'agentRunEventsJournal', 'readMemoryReviewSession', 'replayPendingMemoryProposal', 'writeMemoryProposalState', 'flushSessionIndex']);
after(async () => { await api.flushSessionIndex(); fs.rmSync(root, { recursive: true, force: true }); });
const REFUSED = 'work_data_store.downgrade_refused', message = (content, turnSeq = 1, role = 'user') => ({ role, content, createdAt: '2026-10-23T00:00:00.000Z', turnSeq });
const chat = async (title, rows) => { const session = await api.createSession({ title, cwd: root }); session.messages.push(...rows); await api.saveSession(session); return session; };
const unchanged = file => { const bytes = fs.readFileSync(file); return () => assert.ok(fs.readFileSync(file).equals(bytes), path.basename(file) + ' is what it was, byte for byte'); };
const leftBeside = id => fs.readdirSync(api.paths.sessions).filter(name => name.startsWith(id) && /corrupt|prevbody/.test(name));
const question = (id, more = {}) => ({ id, type: 'permission', status: 'pending', requestedAt: '2026-10-23T00:00:00Z', input: 'x', ...more }), change = seq => ({ seq, type: 'progress', detail: { note: 'x' } });

test('the words of a chat: one JSON text for each line, also after more words and after a change in the middle; no key file appears', async () => {
  const session = await chat('plain', [message('第一条'), message('two', 1, 'assistant')]), file = api.sessionBodyPaths(session.id).messages, lines = () => session.messages.map(row => JSON.stringify(row) + '\n').join('');
  assert.equal(fs.readFileSync(file, 'utf8'), lines());
  session.messages.push(message('three', 2)); await api.saveSession(session); assert.equal(fs.readFileSync(file, 'utf8'), lines());
  session.messages[0].content = '第一条(改过)'; await api.saveSession(session); assert.equal(fs.readFileSync(file, 'utf8'), lines());
  api.sessionBodyState.delete(session.id); assert.deepEqual((await api.loadSession(session.id)).messages.map(row => row.content), ['第一条(改过)', 'two', 'three']);
  assert.equal(fs.existsSync(path.join(api.paths.data, 'work-data-key-v1.json')), false);
});
for (const kind of ['messages', 'provider']) test('a sealed row among the ' + kind + ' of a chat: the chat is refused, nothing is set aside or cut off, and the end of it is refused as well', async () => {
  const session = await chat('sealed ' + kind, [message('one'), message('two', 1, 'assistant'), message('three', 2)]); session.providerHistory.push({ role: 'user', content: 'one' }, { role: 'assistant', content: 'two' }); await api.saveSession(session);
  const file = api.sessionBodyPaths(session.id)[kind], rows = fs.readFileSync(file, 'utf8').split('\n'); assert.ok(await api.readCommittedSessionMessageTail(session.id, 1 << 20), 'the plain end can be read');
  fs.writeFileSync(file, rows.slice(0, 1).concat(maker.row(rows[1], maker.session(session.id, kind, 1)).trimEnd(), rows.slice(2)).join('\n')); const same = unchanged(file);
  api.sessionBodyState.delete(session.id); await assert.rejects(api.loadSession(session.id), { code: 'work_data.body_locked', apiCode: REFUSED }); same(); assert.deepEqual(leftBeside(session.id), []);
  if (kind === 'messages') {   // the end of a chat is read without the whole, from what the program last knew of the files: let it know this one
    const rowsNow = fs.readFileSync(file, 'utf8').split('\n'), good = rowsNow.slice(); good[1] = rows[1]; fs.writeFileSync(file, good.join('\n')); await api.loadSession(session.id); fs.writeFileSync(file, rowsNow.join('\n'));
    api.sessionBodyState.get(session.id).msg.stamp = await api.sessionBodyFileStamp(file); await assert.rejects(api.readCommittedSessionMessageTail(session.id, 1 << 20), { code: REFUSED }); same();
  }
});
test('half a sealed row at the end of a chat was never finished: it is taken away, and the chat opens', async () => {
  const session = await chat('half', [message('whole')]), file = api.sessionBodyPaths(session.id).messages, whole = fs.readFileSync(file);
  fs.appendFileSync(file, '{"w":2,"e":{"version":2'); api.sessionBodyState.delete(session.id);
  assert.deepEqual((await api.loadSession(session.id)).messages.map(row => row.content), ['whole']); assert.ok(fs.readFileSync(file).equals(whole));
});
test('the side logs of a chat: exact rows; half a row, also a very long one, is taken away before the next, unless it was a sealed one', async () => {
  const session = await chat('side logs', [message('x')]), asked = api.interventionFilePath(session.id), changed = api.missionChangeFilePath(session.id);
  assert.equal(await api.appendIntervention(session.id, question('a')), true); await api.appendMissionChangeRecord(session.id, change(1));
  assert.equal(fs.readFileSync(asked, 'utf8'), JSON.stringify(question('a')) + '\n'); assert.equal(fs.readFileSync(changed, 'utf8'), JSON.stringify(change(1)) + '\n');
  for (const half of ['{"id":"b","in', '{"id":"' + 'x'.repeat(170000)]) {
    const before = fs.readFileSync(asked, 'utf8'), rows = (await api.readInterventions(session.id)).length; fs.appendFileSync(asked, half);
    assert.equal((await api.readInterventions(session.id)).length, rows, 'half a row hides nothing'); assert.equal(await api.appendIntervention(session.id, question('n' + half.length)), true);
    assert.equal(fs.readFileSync(asked, 'utf8'), before + JSON.stringify(question('n' + half.length)) + '\n');
  }
  const good = fs.readFileSync(asked); fs.appendFileSync(asked, '{"w":2,"e":'); const same = unchanged(asked); assert.equal((await api.readInterventions(session.id)).length, 3); assert.notEqual(await api.appendIntervention(session.id, question('later')), true); same(); fs.writeFileSync(asked, good);
  const all = await api.readInterventions(session.id); assert.equal((await api.compactInterventionJournal(session.id, { force: true })).compacted, true); assert.deepEqual(await api.readInterventions(session.id), all);
});
test('a sealed row in a side log: reading, adding and packing are refused, whatever the row looks like', async () => {
  const session = await chat('sealed side logs', [message('x')]), id = session.id, plain = JSON.stringify(question('a')) + '\n';
  for (const sealed of [maker.row(JSON.stringify(question('b')), maker.session(id, 'interventions', 1)), maker.row(JSON.stringify({ text: 'x'.repeat(1 << 20) }), maker.session(id, 'interventions', 1), true), '{"w":2,"e":null}\n', '{"e":{},"w":2}\n']) {
    const file = api.interventionFilePath(id); fs.writeFileSync(file, plain + sealed); const same = unchanged(file);
    await assert.rejects(api.readInterventions(id), { code: REFUSED }); await assert.rejects(api.compactInterventionJournal(id, { force: true }), { code: REFUSED });
    assert.notEqual(await api.appendIntervention(id, question('c')), true); assert.notEqual(await api.appendIntervention(id, question('d')), true); same();
    const other = api.missionChangeFilePath(id); fs.writeFileSync(other, JSON.stringify(change(1)) + '\n' + sealed); const otherSame = unchanged(other);
    await assert.rejects(api.readMissionChangesWithMeta(id, 1), { code: REFUSED }); await assert.rejects(api.appendMissionChangeRecord(id, change(2)), { code: REFUSED }); otherSame();
  }
  // A question that only talks about "w" is a question.
  const file = api.interventionFilePath(id); fs.writeFileSync(file, JSON.stringify(question('a', { w: 2 })) + '\n'); assert.equal((await api.readInterventions(id)).length, 1); assert.equal(await api.appendIntervention(id, question('z')), true);
});
test('packed events of a team run: a plain pack is read, one with a sealed row inside is refused', async () => {
  const sid = 'sess_' + '7'.repeat(16), file = api.agentRunEventsFile(sid, 'run_a1'); fs.mkdirSync(path.dirname(file), { recursive: true });
  const event = n => JSON.stringify({ seq: n, type: 'step' }) + '\n', read = () => api.agentRunEventsJournal(sid, 'run_a1').withOperation(operation => api.agentRunEventsArchiveText(sid, 'run_a1', operation));
  fs.writeFileSync(file + '.gz', zlib.gzipSync(event(1) + event(2))); assert.equal(await read(), event(1) + event(2));
  fs.writeFileSync(file + '.gz', zlib.gzipSync(event(1) + maker.row(event(2).trim(), { purpose: 'task', scopeId: sid, recordId: 'agent-run-events:run_a1:1', seq: 1 }))); await assert.rejects(read(), { code: REFUSED });
});
test('the look back at a chat reads only its last rows, and a waiting card is shown again without opening the chat', async () => {
  const session = await api.createSession({ title: 'look back', cwd: root }); session.messages.push(message('old'.repeat(90000)));
  for (let i = 1; i <= 4; i++) session.messages.push(message('recent user ' + i, i), message('reply ' + i, i, 'assistant'));
  session.turnSeq = 4; session.providerHistory.push({ role: 'user', content: 'unneeded history'.repeat(20000) }); await api.saveSession(session); const before = api.sessionBodyPerfStats.bodyReads;
  assert.deepEqual((await api.readMemoryReviewSession(session.id)).messages, session.messages.slice(1)); assert.equal((await api.replayPendingMemoryProposal(session.id)).reason, 'none_pending');
  await api.writeMemoryProposalState(session.id, { current: { id: 'p1', status: 'pending', proposal: { name: 'test' } } }); assert.equal((await api.replayPendingMemoryProposal(session.id)).proposalId, 'p1');
  assert.equal(api.sessionBodyPerfStats.bodyReads, before, 'neither body was read whole');
  // Too few questions of the person at the end: then the whole is read, or the older words are missing.
  session.messages.push(message('large'.repeat(60000), 5), message('reply 5', 5, 'assistant')); session.turnSeq = 5; await api.saveSession(session); assert.deepEqual((await api.readMemoryReviewSession(session.id)).messages, session.messages);
});
