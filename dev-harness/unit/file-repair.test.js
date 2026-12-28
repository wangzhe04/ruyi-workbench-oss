'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = fs.promises, path = require('node:path');
const { duringCliCall } = require('../lib/folder-turns');
const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'undo-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_DISABLE_SEMANTIC: '1', WCW_TEST_NO_NET_ANCHORS: '1' });
const S = require('../lib/server-internals').loadServerInternals([
  'paths', 'toolCall', 'TOOL_HANDLERS', 'journalRollback', 'journalReadIndex', 'buildTurnSummary', 'FileTextIo', 'shownBySecond', 'workspaceBaselinePathKey', 'worksInSecond', 'secondRows', 'turnJournalEntries',
  'noteOthersInFolder', 'registerWorkspaceAttribution', 'captureTreeWorkspaceBaseline', 'reconcileWorkspaceTurnBaseline', 'watchTurnFiles', 'cliWorksInSecond', 'flushWorkbenchLogs', 'flushSessionIndex'
], { withEval: true });
fs.mkdirSync(S.paths.sessions, { recursive: true });
fs.writeFileSync(S.paths.config, JSON.stringify({ configSchema: 7, defaultWorkspace: root, desktopMcp: { enabled: false, autodetect: false }, autoImportClaudeCodeMcp: false }));
test.after(async () => {
  await S.flushSessionIndex(); await S.flushWorkbenchLogs({ allowFailure: true });
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 });
});

let seq = 0;
function setup(text = 'old') {
  const id = 'sess_files_' + ++seq, cwd = path.join(root, id);
  fs.mkdirSync(cwd);
  const a = path.join(cwd, 'a.txt'), b = path.join(cwd, 'b.txt');
  fs.writeFileSync(a, text);
  const ctx = { sessionId: id, turnSeq: 1, workingDir: cwd, session: { id, cwd }, config: {} };
  const call = (tool, args = {}) => S.toolCall(tool, { path: a, from: a, to: b, oldText: 'old', newText: 'new', content: 'new', ...args }, ctx);
  return { id, cwd, a, b, ctx, call, index: () => S.journalReadIndex(id) };
}
const read = file => fs.readFileSync(file, 'utf8');
const fail = code => { throw Object.assign(Error(code), { code }); };
function duringCheckpoint(t, id, change) {
  const rename = fsp.rename;
  let n = 0;
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (to.includes(id) && to.endsWith('index.json')) change(++n);
    return rename(from, to);
  });
}
for (const tool of ['file_edit', 'file_write']) {
  test('F1 ' + tool + ' refuses a save during checkpointing', async t => {
    const { id, call, a, index } = setup();
    duringCheckpoint(t, id, n => { if (n === 1) fs.writeFileSync(a, 'saved'); });
    const answer = await call(tool);
    assert.equal(read(a), 'saved', JSON.stringify(answer));
    assert.equal(answer.code, 'workspace_file_changed');
    assert.equal((await index()).length, 0);
  });
  test('F2 ' + tool + ' keeps a checkpoint after a partial linked write', async t => {
    const { a, b, call, index } = setup();
    fs.linkSync(a, b);
    const put = fsp.writeFile;
    t.mock.method(fsp, 'writeFile', async (file, ...args) => {
      if (file === a) { fs.writeFileSync(a, ''); fail('ENOSPC'); }
      return put(file, ...args);
    });
    const answer = await call(tool);
    assert.deepEqual([answer.code, answer.partial, answer.checkpointRetained, (await index()).length], ['disk_full', true, true, 1]);
  });
}
for (const tool of ['file_write', 'file_edit']) test('F1 ' + tool + ' does not claim a save after publication', async t => {
  const { a, call } = setup(), link = fsp.link;
  t.mock.method(fsp, 'link', async (from, to) => { await link(from, to); if (to === a) fs.writeFileSync(a, 'someone else'); });
  await call(tool);
  t.mock.restoreAll();
  assert.equal((await call('file_write')).code, 'workspace_file_changed');
  assert.equal(read(a), 'someone else');
});
for (const during of [false, true]) test('identical write protects an editor save, during comparison ' + during, async t => {
  const { a, call } = setup(), readFile = fsp.readFile;
  const save = () => fs.writeFileSync(a, 'editor save');
  if (during) t.mock.method(fsp, 'readFile', async (file, ...args) => {
    const bytes = await readFile(file, ...args);
    if (file === a) save();
    return bytes;
  });
  assert.equal((await call('file_write', { content: 'old' })).op, 'skip');
  t.mock.restoreAll();
  if (!during) save();
  assert.equal(read(a), 'editor save');
  assert.equal((await call('file_write')).code, 'workspace_file_changed');
  assert.equal(read(a), 'editor save');
});
for (const arrival of [false, true]) test('interrupted oversized edit recovers the displaced original, arrival ' + arrival, async t => {
  const { a, call, id, index } = setup('old' + 'x'.repeat(6 * 1024 * 1024)), rename = fsp.rename;
  let held;
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (held && to.endsWith('index.json')) fail('EIO');
    await rename(from, to);
    if (from === a) { held = to; fail('EIO'); }
  });
  assert.equal((await call('file_edit')).ok, false);
  t.mock.restoreAll();
  assert.ok(held && fs.existsSync(held) && !fs.existsSync(a) && (await index())[0].skipped);
  if (arrival) fs.writeFileSync(a, 'arrival');
  const back = await S.journalRollback(id, 1);
  assert.equal(back.ok, false);
  if (arrival) {
    assert.equal(back.failed[0].recoveryPath, held);
    assert.equal(read(a), 'arrival');
  }
  assert.equal(read(arrival ? held : a).slice(0, 3), 'old');
});
test('a failed checkpoint cannot detach an oversized edit', async t => {
  const { a, call, id } = setup('old' + 'x'.repeat(6 * 1024 * 1024));
  duringCheckpoint(t, id, () => fail('ENOSPC'));
  const aside = [], rename = fsp.rename;
  t.mock.method(fsp, 'rename', async (from, to) => { if (from === a) aside.push(to); return rename(from, to); });
  const answer = await call('file_edit');
  assert.ok(answer.ok && answer.checkpointWarn, JSON.stringify(answer).slice(0, 200));
  assert.deepEqual([read(a).slice(0, 3), aside], ['new', []]);
});
for (const tool of ['file_write', 'file_edit']) test('F2 ' + tool + ' into a held file that breaks off halfway keeps the checkpoint and says so', async t => {
  const { a, call, index } = setup(), rename = fsp.rename, writeFile = fsp.writeFile;
  t.mock.method(fsp, 'rename', async (from, to) => [from, to].includes(a) ? fail('EBUSY') : rename(from, to));
  t.mock.method(fsp, 'writeFile', async (file, ...rest) => { if (file === a) { fs.writeFileSync(a, 'ne'); fail('ENOSPC'); } return writeFile(file, ...rest); });
  const answer = await call(tool);
  t.mock.restoreAll();
  assert.deepEqual([answer.ok, answer.partial, answer.checkpointRetained, (await index()).length], [false, true, true, 1], JSON.stringify(answer));
  assert.doesNotMatch(JSON.stringify(answer), /未被改动|unchanged/);
});
for (const tool of ['file_copy', 'file_move']) test('F3 ' + tool + ' cannot replace a new arrival', async t => {
  const { a, b, id, call, index } = setup();
  duringCheckpoint(t, id, n => { if (n === 1) fs.writeFileSync(b, 'arrival'); });
  const answer = await call(tool);
  assert.equal(read(b), 'arrival');
  assert.ok(!answer.ok && fs.existsSync(a));
  assert.equal((await index()).length, 0);
});
test('F4 unrelated changes in the main folder stay put', async t => {
  const { id, cwd, a, b } = setup(), baseline = await S.captureTreeWorkspaceBaseline(cwd);
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  fs.writeFileSync(a, 'user'); fs.writeFileSync(b, 'new');
  const back = await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  assert.equal(back.recorded, 2);
  const summary = S.noteOthersInFolder({ commands: 0, filesChanged: [] }, back, cwd);
  assert.deepEqual(summary.unclear?.files.sort(), ['a.txt', 'b.txt']);
  const undo = await S.journalRollback(id, 1);
  assert.equal(undo.reverted.length, 0);
  assert.deepEqual([read(a), read(b)], ['user', 'new']);
});
test('F5 a command then an edit undo to the beginning of the turn', async () => {
  const { id, cwd, a, call } = setup('start'), baseline = await S.captureTreeWorkspaceBaseline(cwd);
  const collect = await S.watchTurnFiles(id, 1, cwd, { command: 'edit a.txt' });
  fs.writeFileSync(a, 'old');
  assert.equal((await collect()).length, 1);
  assert.equal((await call('file_edit')).ok, true);
  await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  const undo = await S.journalRollback(id, 1);
  assert.equal(read(a), 'start', JSON.stringify(undo));
});
for (const at of [1, 2]) test('F6 overwrite move requires checkpoint ' + at, async t => {
  const { a, b, id, call, index } = setup();
  fs.writeFileSync(b, 'destination');
  duringCheckpoint(t, id, n => { if (n === at) fail('ENOSPC'); });
  const answer = await call('file_move', { overwrite: true });
  assert.equal(read(b), 'destination', JSON.stringify(answer));
  assert.equal(read(a), 'old');
  assert.equal(answer.ok, false);
  assert.equal((await index()).length, 0);
});
test('F7 stop between batch items preserves the rest', async () => {
  const { a, b, call, ctx, index } = setup();
  fs.writeFileSync(b, 'second'); ctx.stopped = () => !fs.existsSync(a);
  const answer = await call('file_delete', { paths: [a, b], path: undefined });
  assert.deepEqual([answer.partial, answer.files, fs.existsSync(b), (await index()).length], [true, 1, true, 1]);
});
test('F8 long component uses short temporary names for writes and restores', async t => {
  const { cwd, call, id } = setup(), file = path.join(cwd, 'a'.repeat(226) + '.txt');
  fs.writeFileSync(file, 'old');
  assert.equal((await call('file_edit', { path: file })).ok, true);
  const undo = await S.journalRollback(id, 1);
  assert.equal(read(file), 'old', JSON.stringify(undo));
  assert.equal((await S.FileTextIo.writeFileAtomic(file, 'ok')).atomic, true);
});
test('F9 a BOM does not certify malformed UTF-8', async () => {
  const bytes = Buffer.from('efbbbf6f6c640d0ac4e3bac30d0a', 'hex'), { a, call } = setup(bytes);
  assert.equal((await call('file_edit')).ok, false);
  assert.deepEqual(fs.readFileSync(a), bytes);
});
test('F10 an identical edit produces no summary entry', async () => {
  const { a, call } = setup(), result = await call('file_edit', { newText: 'old' });
  assert.equal(result.unchanged, true);
  const summary = S.buildTurnSummary(1, [{ name: 'file_edit', input: { path: a }, result }], 'openai', []);
  assert.deepEqual(summary.filesChanged, []);
});

test('F1 retry checks again before replacing a newer version', async t => {
  const { a, call } = setup(), rename = fsp.rename;
  let attempts = 0;
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (from === a && ++attempts === 1) { fs.writeFileSync(a, 'saved after first check'); fail('EBUSY'); }
    return rename(from, to);
  });
  assert.equal((await call('file_edit')).code, 'workspace_file_changed');
  assert.equal(read(a), 'saved after first check');
});
test('F3 a failed destination stat does not mean an empty path', async t => {
  const { a, b, call } = setup(), stat = fsp.stat;
  fs.writeFileSync(b, 'there');
  t.mock.method(fsp, 'stat', async (file, ...args) => file === b ? fail('EIO') : stat(file, ...args));
  const result = await call('file_move').catch(error => ({ ok: false, code: error.code }));
  assert.equal(result.ok, false);
  assert.deepEqual([read(a), read(b)], ['old', 'there']);
});

for (const [tool, source] of [['file_delete', true], ['file_move', true], ['file_move', false], ['file_copy', false]]) {
  test(tool + ' checks the ' + (source ? 'source' : 'destination') + ' again even with overwrite enabled', async t => {
    const { a, b, id, call, index } = setup();
    fs.writeFileSync(b, 'there');
    duringCheckpoint(t, id, n => { if (n === 1) fs.writeFileSync(source ? a : b, 'saved'); });
    const answer = await call(tool, { overwrite: true });
    assert.deepEqual([read(a), read(b)], source ? ['saved', 'there'] : ['old', 'saved']);
    assert.equal(answer.code, 'workspace_file_changed');
    assert.deepEqual(await index(), []);
  });
}
test('batch does not take a later save as a new deletion request', async t => {
  const { a, b, id, call } = setup();
  fs.writeFileSync(b, 'there');
  duringCheckpoint(t, id, n => { if (n === 1) fs.writeFileSync(b, 'saved'); });
  const result = await call('file_delete', { paths: [a, b], path: undefined });
  assert.equal(result.ok, false);
  assert.equal(read(b), 'saved');
});
for (const native of [false, true]) test('a save after a command stays in place' + (native ? ' after undoing a later edit' : ''), async t => {
  const { id, cwd, a, call } = setup('start'), baseline = await S.captureTreeWorkspaceBaseline(cwd);
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  const collect = await S.watchTurnFiles(id, 1, cwd, { command: 'edit a.txt' });
  fs.writeFileSync(a, 'command');
  assert.equal((await collect()).length, 1);
  fs.writeFileSync(a, 'my old words');
  if (native) assert.ok((await call('file_edit')).ok);
  const folder = await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  const undone = await S.journalRollback(id, 1);
  assert.equal(read(a), 'my old words', JSON.stringify(undone));
  assert.deepEqual(folder.unclear, [a]);
  assert.match(undone.failed[0].reason, /^unclear/);
});
test('a replacement between command and edit stays even if the bytes match', async t => {
  const { id, cwd, a, call } = setup('start'), baseline = await S.captureTreeWorkspaceBaseline(cwd);
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  const collect = await S.watchTurnFiles(id, 1, cwd, { command: 'edit a.txt' });
  fs.writeFileSync(a, 'old');
  await collect();
  fs.renameSync(a, a + '.other');
  fs.writeFileSync(a, 'old');
  assert.ok((await call('file_edit')).ok);
  await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  const undo = await S.journalRollback(id, 1);
  assert.equal(read(a), 'old');
  assert.match(undo.failed[0].reason, /^unclear/);
});
test('a file created after the command is not its work', async t => {
  const { id, cwd, b } = setup(), baseline = await S.captureTreeWorkspaceBaseline(cwd);
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  await (await S.watchTurnFiles(id, 1, cwd, { command: 'edit b.txt' }))();
  fs.writeFileSync(b, 'just saved');
  await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  const undone = await S.journalRollback(id, 1);
  assert.equal(read(b), 'just saved', JSON.stringify(undone));
});
test('an unrelated save during a command is not part of that command', async t => {
  const { id, cwd, a, b } = setup(), baseline = await S.captureTreeWorkspaceBaseline(cwd);
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  const end = await S.watchTurnFiles(id, 1, cwd, { command: 'edit a.txt' });
  fs.writeFileSync(a, 'changed');
  fs.writeFileSync(b, 'my words');
  await end();
  await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  const undo = await S.journalRollback(id, 1);
  assert.deepEqual([read(a), read(b)], ['old', 'my words']);
  assert.equal(undo.failed[0].path, b);
});
test('a replacement between publication and checkpoint confirmation is not the published file', async t => {
  const { a, id, call } = setup(), link = fsp.link;
  t.mock.method(fsp, 'link', async (from, to) => {
    await link(from, to);
    if (to === a) { fs.renameSync(a, a + '.saved'); fs.writeFileSync(a, 'new'); }
  });
  assert.ok((await call('file_edit')).ok);
  t.mock.restoreAll();
  assert.equal((await S.journalRollback(id, 1)).ok, false);
  assert.equal(read(a), 'new');
});
test('a replacement with the same bytes does not belong to the old checkpoint', async () => {
  const { b, id, call } = setup();
  assert.ok((await call('file_write', { path: b })).ok);
  fs.renameSync(b, b + '.saved');
  fs.writeFileSync(b, 'new');
  const result = await S.journalRollback(id, 1);
  assert.equal(read(b), 'new');
  assert.equal(result.ok, false);
  assert.match(result.failed[0].reason, /^workspace_file_changed/);
});
test('a later edit cannot give a replacement back to the old checkpoint', async () => {
  const { b, ctx, id, call } = setup();
  assert.ok((await call('file_write', { path: b })).ok);
  fs.renameSync(b, b + '.saved');
  fs.writeFileSync(b, 'new');
  ctx.turnSeq++;
  assert.ok((await call('file_edit', { path: b, oldText: 'new', newText: 'latest' })).ok);
  assert.ok((await S.journalRollback(id, 2)).ok);
  assert.equal((await S.journalRollback(id, 1)).ok, false);
  assert.equal(read(b), 'new');
});
test('a CLI command running in the folder does not claim every save', async t => {
  const { id, cwd, a, b } = setup(), baseline = await S.captureTreeWorkspaceBaseline(cwd);
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  const end = S.cliWorksInSecond({ id, cwd }, {}, { name: 'Bash', input: { command: 'edit a.txt' } });
  await duringCliCall(() => {
    fs.writeFileSync(a, 'changed');
    fs.writeFileSync(b, 'my words');
  });
  end();
  await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  const undo = await S.journalRollback(id, 1);
  assert.deepEqual(undo.failed.map(e => e.path), [b]);
  assert.deepEqual([read(a), read(b)], ['old', 'my words']);
});
test('a second folder save just outside a command stays separate', async () => {
  const { id, cwd, a } = setup(), key = S.workspaceBaselinePathKey;
  const shows = await S.shownBySecond([{ began: 1, known: [{ file: a, from: 1000, to: 1200 }] }], key(cwd), id);
  const changed = changedMs => shows(key(a), { exists: true, changedMs }, { exists: true });
  assert.deepEqual(await Promise.all([changed(980), changed(1150), changed(1220)]), [false, true, false]);
});
test('rolling back a second edit allows the earlier edit to be undone', async () => {
  const { id, a, ctx, call } = setup();
  await call('file_edit');
  ctx.turnSeq++;
  await call('file_edit', { oldText: 'new', newText: 'latest' });
  assert.ok((await S.journalRollback(id, 2)).ok);
  assert.equal(read(a), 'new');
  assert.ok((await S.journalRollback(id, 1)).ok);
  assert.equal(read(a), 'old');
});

test('a printed filename does not authorize removing a creation before an edit', async t => {
  const { id, cwd, b, call } = setup(), baseline = await S.captureTreeWorkspaceBaseline(cwd);
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  const end = await S.watchTurnFiles(id, 1, cwd, { command: "console.log('b.txt')" });
  fs.writeFileSync(b, 'old draft');
  await end();
  assert.ok((await call('file_edit', { path: b })).ok);
  const folder = await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  const summary = S.buildTurnSummary(1, [], 'openai', await S.turnJournalEntries(id, 1), cwd);
  const undo = await S.journalRollback(id, 1);
  assert.deepEqual(undo.reverted.map(row => row.op), ['modify']);
  assert.equal(read(b), 'old draft');
  assert.deepEqual(folder.unclear, [b]);
  assert.equal(summary.filesChanged[0].op, 'modify');
});
test('a second folder command only accounts for its own output', async t => {
  const { id, cwd, a, b } = setup(), key = S.workspaceBaselinePathKey;
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd, '', true));
  const from = Date.now();
  S.worksInSecond(id, cwd, { from, to: from + 50, text: "fs.writeFileSync('a.txt', 'new')" });
  const shows = await S.shownBySecond(S.secondRows(id), key(cwd), id);
  const changed = file => shows(key(file), { exists: true, changedMs: from + 10 }, { exists: false });
  assert.deepEqual(await Promise.all([changed(a), changed(b)]), [true, false]);
});
test('turn end skips refused paths and shares before filesystem resolution', async t => {
  const { id, cwd, b } = setup(), calls = [], real = fsp.realpath;
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  t.mock.method(fsp, 'realpath', async file => {
    if (file === b || file.includes('unused-host')) { calls.push(file); return cwd; }
    return real(file);
  });
  for (const file_path of [b, '\\\\unused-host\\share\\file']) S.cliWorksInSecond({ id, cwd }, {}, { name: 'Write', input: { file_path } })({ isError: true });
  await S.reconcileWorkspaceTurnBaseline(null, id, 1, cwd);
  await S.reconcileWorkspaceTurnBaseline(await S.captureTreeWorkspaceBaseline(cwd), id, 2, cwd);
  assert.deepEqual(calls, []);
});
function saveOnClose(t, file, ready) {
  const open = fsp.open;
  let saved = false;
  t.mock.method(fsp, 'open', async (at, ...args) => {
    const handle = await open(at, ...args);
    if (at === file && !saved && ready()) {
      const close = handle.close.bind(handle);
      handle.close = async () => {
        await close();
        if (saved) return;
        saved = true;
        fs.renameSync(file, file + '.prior');
        fs.writeFileSync(file, 'replacement');
      };
    }
    return handle;
  });
  return () => saved;
}
test('move preserves a replacement that takes the old name on the same disk', async t => {
  const { a, b, call } = setup(), link = fsp.link;
  t.mock.method(fsp, 'link', async (from, to) => { await link(from, to); if (from === a) { fs.writeFileSync(a + '.new', 'replacement'); fs.renameSync(a + '.new', a); } });
  const answer = await call('file_move');
  t.mock.restoreAll();
  assert.equal(answer.ok, false);
  assert.deepEqual([read(a), read(b), fs.statSync(a).nlink, fs.statSync(b).nlink], ['replacement', 'old', 1, 1]);
});
test('a file saved anew just before the move does not keep a second name', async t => {
  const { a, b, call } = setup(), link = fsp.link;
  t.mock.method(fsp, 'link', async (from, to) => { if (from === a) { fs.writeFileSync(a + '.new', 'newer'); fs.renameSync(a + '.new', a); } return link(from, to); });
  const answer = await call('file_move');
  t.mock.restoreAll();
  assert.equal(answer.ok, false);
  assert.deepEqual([read(a), fs.statSync(a).nlink, fs.statSync(b).nlink], ['newer', 1, 1]);
});
for (const tool of ['file_write', 'file_edit']) test(tool + ' reaches a file whose place another program holds, and undo brings the old text back', async t => {
  const { id, a, call } = setup(), rename = fsp.rename;
  t.mock.method(fsp, 'rename', async (from, to) => [from, to].includes(a) ? fail('EBUSY') : rename(from, to));
  const result = await call(tool);
  t.mock.restoreAll();
  assert.deepEqual([result.ok, read(a)], [true, 'new'], JSON.stringify(result));
  await S.journalRollback(id, 1);
  assert.equal(read(a), 'old');
});
test('move to another disk preserves a replacement at source verification close', async t => {
  const { a, b, call } = setup();
  const rename = fsp.rename;
  t.mock.method(fsp, 'link', async () => fail('EXDEV'));
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (from === a && to !== a) { fs.renameSync(a, a + '.prior'); fs.writeFileSync(a, 'replacement'); }
    return rename(from, to);
  });
  const answer = await call('file_move');
  assert.equal(answer.ok, false);
  assert.deepEqual([read(a), read(b)], ['replacement', 'old']);
});
test('whole path undo preserves a replacement after restoring the first edit', async t => {
  const { id, b, call, index } = setup();
  assert.ok((await call('file_write', { path: b, content: 'old' })).ok);
  assert.ok((await call('file_edit', { path: b })).ok);
  const saved = saveOnClose(t, b, () => read(b) === 'old' && fs.statSync(b).nlink === 1);
  const result = await S.journalRollback(id, 1, (await index()).at(-1).entrySeq, null, null, null, true);
  assert.ok(saved());
  assert.deepEqual(result.reverted.map(row => row.op), ['modify']);
  assert.equal(read(b), 'replacement');
  assert.equal((await index()).length, 1);
});
test('undo does not publish over a second save while returning a displaced file', async t => {
  const { id, b, call } = setup();
  assert.ok((await call('file_write', { path: b })).ok);
  const saved = saveOnClose(t, b, () => true), link = fsp.link;
  let held;
  t.mock.method(fsp, 'link', async (from, to) => {
    if (to === b) { held = from; fs.writeFileSync(to, 'second'); }
    return link(from, to);
  });
  const result = await S.journalRollback(id, 1);
  assert.ok(saved() && !result.ok);
  assert.deepEqual([read(b), read(held)], ['second', 'replacement']);
  assert.ok(result.failed[0].reason.includes(held));
  assert.equal(result.failed[0].recoveryPath, held);
});
for (const arrival of [false, true]) test('retry after interruption between detach and publication, arrival ' + arrival, async t => {
  const { a, id, call, index } = setup(), rename = fsp.rename;
  assert.ok((await call('file_edit')).ok);
  let held;
  const unlink = fsp.unlink;
  t.mock.method(fsp, 'unlink', async file => held && path.basename(file).startsWith('.rollback-') ? fail('EBUSY') : unlink(file));
  t.mock.method(fsp, 'rename', async (from, to) => {
    if (held && to.endsWith('index.json')) fail('EIO');
    await rename(from, to);
    if (from === a) { held = to; fail('EIO'); }
  });
  assert.equal((await S.journalRollback(id, 1)).ok, false);
  t.mock.restoreAll();
  assert.equal(read(held), 'new');
  const [row] = await index();
  assert.ok(!fs.existsSync(a) && row.undoPending);
  assert.equal(read(row.recovery.staged), 'old');
  if (arrival) fs.writeFileSync(a, 'arrival');
  const result = await S.journalRollback(id, 1);
  assert.equal(read(a), arrival ? 'arrival' : 'new');
  if (arrival) {
    assert.equal(result.failed[0].recoveryPath, held);
    assert.deepEqual([read(held), read(result.failed[0].stagedPath)], ['new', 'old']);
  } else assert.ok(!fs.existsSync(held) && !fs.existsSync(row.recovery.staged));
});
test('a save through the displaced handle during undo remains available', async t => {
  const { id, call, a } = setup(), link = fsp.link;
  assert.ok((await call('file_edit')).ok);
  const handle = await fsp.open(a, 'r+');
  t.after(() => handle.close());
  t.mock.method(fsp, 'link', async (from, to) => {
    await link(from, to);
    if (to === a) await handle.writeFile('draft');
  });
  const result = await S.journalRollback(id, 1);
  assert.equal(result.ok, false);
  assert.deepEqual([read(a), read(result.failed[0].recoveryPath)], ['old', 'draft']);
});
for (const overwrite of [false, true]) test('a move keeps late writes through the original handle, overwrite ' + overwrite, async t => {
  const { a, b, call } = setup();
  if (overwrite) fs.writeFileSync(b, 'destination');
  const handle = await fsp.open(a, 'r+');
  t.after(() => handle.close());
  const moved = await call('file_move', { overwrite });
  assert.ok(moved.ok && !fs.existsSync(a));
  await handle.writeFile('editor save');
  assert.equal(read(b), 'editor save');
});
for (const locked of [false, true]) test('a save while a file is moved never leaves two names of one file, original locked ' + locked, async t => {
  const { a, b, call } = setup(), link = fsp.link, rename = fsp.rename, handle = await fsp.open(a, 'r+');
  t.after(() => handle.close());
  t.mock.method(fsp, 'link', async (from, to) => { await link(from, to); if (from === a) await handle.writeFile('saved meanwhile'); });
  if (locked) t.mock.method(fsp, 'rename', async (from, to) => from === a && to !== a ? fail('EBUSY') : rename(from, to));
  const result = await call('file_move');
  t.mock.restoreAll();
  assert.equal(read(b), 'saved meanwhile');
  assert.equal(fs.statSync(b).nlink, 1);
  assert.deepEqual([!!result.ok, !!result.partial, fs.existsSync(a)], [!locked, locked, locked]);
});
for (const overwrite of [false, true]) test('a file that another program holds is not moved and nothing appears at the new place, overwrite ' + overwrite, async t => {
  const { id, a, b, call } = setup(), rename = fsp.rename;
  if (overwrite) fs.writeFileSync(b, 'target');
  t.mock.method(fsp, 'rename', async (from, to) => from === a ? fail('EBUSY') : rename(from, to));
  const result = await call('file_move', { overwrite });
  t.mock.restoreAll();
  assert.deepEqual([result.ok, result.code, !!result.partial, read(a), fs.existsSync(b) && read(b)], [false, 'locked', false, 'old', overwrite && 'target']);
  assert.deepEqual(await S.journalReadIndex(id), []);
});
test('a file moved to another disk is gone from the first one, with nothing kept beside it', async t => {
  const { a, b, call } = setup();
  t.mock.method(fsp, 'link', async () => fail('EXDEV'));
  const result = await call('file_move');
  assert.deepEqual([result.ok, result.recoveryPath, read(b)], [true, undefined, 'old']);
  assert.deepEqual(fs.readdirSync(path.dirname(a)).filter(name => name.startsWith('.r') || name === path.basename(a)), []);
});
test('a folder moved to another disk leaves no shell behind', async t => {
  const { a, b, call } = setup(), from = a + '-folder', to = b + '-folder';
  fs.mkdirSync(path.join(from, 'inner'), { recursive: true });
  fs.writeFileSync(path.join(from, 'one.txt'), '1'); fs.writeFileSync(path.join(from, 'inner', 'two.txt'), '2');
  t.mock.method(fsp, 'link', async () => fail('EXDEV'));
  const result = await call('file_move', { from, to, recursive: true });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual([fs.existsSync(from), read(path.join(to, 'one.txt')), read(path.join(to, 'inner', 'two.txt'))], [false, '1', '2']);
});
for (const arrival of [false, true]) test('a disk without second names renames a file, one that has arrived there ' + arrival, async t => {
  const { a, b, call } = setup(), copies = [], copyFile = fsp.copyFile, was = fs.statSync(a, { bigint: true }).ino;
  t.mock.method(fsp, 'link', async () => { if (arrival) fs.writeFileSync(b, 'arrival'); fail('EPERM'); });
  t.mock.method(fsp, 'copyFile', async (...args) => { copies.push(args); return copyFile(...args); });
  const result = await call('file_move');
  t.mock.restoreAll();
  assert.equal(!!result.ok, !arrival, JSON.stringify(result));
  if (arrival) assert.deepEqual([read(a), read(b)], ['old', 'arrival']);
  else assert.deepEqual([fs.existsSync(a), fs.statSync(b, { bigint: true }).ino, copies.length], [false, was, 0]);
});
test('partial move leaves independent files immediately after publication', async t => {
  const { a, b, call } = setup(), rename = fsp.rename;
  t.mock.method(fsp, 'rename', async (from, to) => from === a && to !== a ? fail('EBUSY') : rename(from, to));
  assert.ok((await call('file_move')).partial);
  t.mock.restoreAll();
  await S.FileTextIo.writeFileAtomic(b, 'elsewhere');
  assert.equal(read(a), 'old');
});
test('overwrite move restores both originals', async () => {
  const { a, b, id, call } = setup();
  fs.writeFileSync(b, 'target');
  assert.ok((await call('file_move', { overwrite: true })).ok);
  assert.ok(!fs.existsSync(a));
  assert.equal(read(b), 'old');
  assert.deepEqual((await S.journalRollback(id, 1)).failed, []);
  assert.deepEqual([read(a), read(b)], ['old', 'target']);
});
test('copy publication without hard links confirms the created identity', async t => {
  const { b, id, call } = setup();
  t.mock.method(fsp, 'link', async () => fail('ENOTSUP'));
  assert.ok((await call('file_write', { path: b })).ok);
  assert.ok((await S.journalRollback(id, 1)).ok);
  assert.equal(fs.existsSync(b), false);
});
test('subfolder output and a simultaneous parent save are distinct', async t => {
  const { id, cwd, a, call, ctx } = setup('start'), sub = path.join(cwd, 'sub'), file = path.join(sub, 'a.txt');
  fs.mkdirSync(sub); fs.writeFileSync(file, 'start');
  const baseline = await S.captureTreeWorkspaceBaseline(cwd);
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  t.mock.method(S.TOOL_HANDLERS.powershell_run, 'handler', async () => {
    fs.writeFileSync(a, 'my old draft'); fs.writeFileSync(file, 'updated');
    return { ok: true };
  });
  assert.ok((await S.toolCall('powershell_run', { command: 'Set-Content a.txt updated', cwd: 'sub' }, ctx)).ok);
  assert.ok((await call('file_edit')).ok);
  const folder = await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  await S.journalRollback(id, 1);
  assert.deepEqual([read(a), read(file), folder.unclear], ['my old draft', 'start', [a]]);
});
for (const command of ['Set-Location sub; Set-Content a.txt updated', "process.chdir('sub'); fs.writeFileSync('a.txt', 'updated')"])
test('a change of directory makes relative outputs uncertain ' + command, async t => {
  const { id, cwd, a, call } = setup('start'), sub = path.join(cwd, 'sub'), file = path.join(sub, 'a.txt');
  fs.mkdirSync(sub); fs.writeFileSync(file, 'start');
  const baseline = await S.captureTreeWorkspaceBaseline(cwd);
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  const end = await S.watchTurnFiles(id, 1, cwd, { command });
  fs.writeFileSync(a, 'my old draft'); fs.writeFileSync(file, 'updated');
  await end();
  assert.ok((await call('file_edit')).ok);
  const folder = await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  await S.journalRollback(id, 1);
  assert.deepEqual([read(a), read(file)], ['my old draft', 'updated']);
  assert.deepEqual(folder.unclear.sort(), [a, file].sort());
});
for (const mode of ['between', 'git', 'same bytes', 'continuous']) test('command history before native edit ' + mode, async t => {
  const { id, cwd, a, call } = setup('start'), baseline = await S.captureTreeWorkspaceBaseline(cwd);
  t.after(S.registerWorkspaceAttribution(id, cwd, cwd));
  const append = async value => {
    const end = await S.watchTurnFiles(id, 1, cwd, { command: 'Add-Content a.txt value' });
    fs.appendFileSync(a, value); await end();
  };
  if (mode === 'git') {
    // Give the input an old enough timestamp so only its content distinguishes it from the clean blob.
    Object.assign(baseline, { kind: 'git', repoRoot: cwd, dirty: new Map(), began: Infinity });
    t.after(S.__eval(`(() => {
      const names = workspaceBaselineGitNames, git = runGit;
      workspaceBaselineGitNames = async () => ({ paths: ['a.txt'] });
      runGit = async args => ({ ok: true, stdout: args.includes('ls-tree') ? '100644 blob abc 5\\ta.txt'
        : args.includes('cat-file') ? Buffer.from('start') : '' });
      return () => { workspaceBaselineGitNames = names; runGit = git; };
    })()`));
  } else await append(' old');
  if (mode === 'same bytes') { fs.renameSync(a, a + '.prior'); fs.writeFileSync(a, 'start old'); }
  else if (mode !== 'continuous') fs.writeFileSync(a, 'my old draft');
  await append(' two');
  const prior = read(a);
  assert.ok((await call('file_edit')).ok);
  const folder = await S.reconcileWorkspaceTurnBaseline(baseline, id, 1);
  await S.journalRollback(id, 1);
  assert.equal(read(a), mode === 'continuous' ? 'start' : prior);
  if (mode !== 'continuous') assert.deepEqual(folder.unclear, [a]);
});
for (const tool of ['file_edit', 'file_delete', 'file_move']) test('save at final filesystem mutation survives ' + tool, async t => {
  const { a, b, call } = setup(), target = tool === 'file_move' ? b : a, rename = fsp.rename, unlink = fsp.unlink;
  if (target === b) fs.writeFileSync(b, 'target');
  let hit = false;
  const save = () => { if (!hit) { hit = true; fs.writeFileSync(target, 'draft'); } };
  t.mock.method(fsp, 'rename', async (from, to) => { if (from === target || to === target) save(); return rename(from, to); });
  t.mock.method(fsp, 'unlink', async file => { if (file === target) save(); return unlink(file); });
  const result = await call(tool, { overwrite: true });
  assert.ok(hit && !result.ok, JSON.stringify(result));
  assert.equal(read(target), 'draft');
});
