'use strict';
// The files behind "undo" (checkpoints/<chat>): the index, the list of what was undone, the former contents and the kept histories.
// The real program from the source files on a folder of its own.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), Module = require('node:module');
const zlib = require('node:zlib'), crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const maker = require('../lib/sealed-data-maker');
const repo = process.env.JOURNAL_REPO || path.resolve(__dirname, '../..');
const base = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(base, 'ruyi-checkpoint-unit-'));
const workspace = path.join(root, 'workspace'), data = path.join(root, 'data'); fs.mkdirSync(workspace);
Object.assign(process.env, require(path.join(repo, 'dev-harness/lib/release-checks')).releaseEnvironment(path.join(root, 'home'), data));
const app = path.join(repo, 'ruyi-workbench/app'), src = path.join(app, 'src');
const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json')));
const names = ['createSession', 'saveSession', 'loadSession', 'paths',
  'journalDir', 'journalReadIndex', 'journalReadIndexForWrite', 'journalWriteIndex', 'journalRecord', 'journalRecordMany', 'journalDropEntries', 'journalGc',
  'journalBytesImage', 'journalConfirmAfterImages', 'markTurnSummaryReverted',
  'journalReadBefore', 'journalGzipStore', 'journalJsonStore', 'journalRollback', 'journalRevertLogRead', 'journalRevertLogRecord', 'journalRevertNoticesPeek',
  'journalRevertNoticesAck', 'journalRevertLogPrune', 'writeHistorySnapshot', 'rehydrateObservation', 'materializeCheckpointEditorDiff', 'rewindSession',
  'journalWriteChains', 'journalRevertChains', 'sessionWriteChains', 'flushSessionIndex', 'journalTrimProtectedSnapshots',
  'journalGlobalSweepOnce', 'buildMissionResult', 'flushWorkbenchLogs',
  'journalSweepIdle: () => journalSweepInFlight', 'journalByteEstimate: () => journalGlobalBytes'];
const runtimes = [];
function load() {
  const mod = new Module(path.join(app, 'server.js'), module); mod.filename = path.join(app, 'server.js'); mod.paths = Module._nodeModulePaths(app);
  const text = manifest.modules.map(row => {
    const candidate = path.join(__dirname, 'src', row.file);
    return fs.readFileSync(fs.existsSync(candidate) ? candidate : path.join(src, row.file), 'utf8');
  }).join('\n');
  mod._compile(text + '\nmodule.exports.__journal = {' + names.join(',') + '};', mod.filename);
  runtimes.push(mod.exports.__journal); return mod.exports.__journal;
}
const api = load(), workError = error => String(error && error.code || '').startsWith('work_data');
async function session(title) { return api.createSession({ title, cwd: workspace }); }
test('The saved summary follows the final rollback of each path in its recorded folder', async () => {
  const s = await session('Replacement'), cwd = path.join(workspace, 'original');
  const files = ['notes.md', 'created.md', 'remaining.md', 'replacement.md'].map((name, entrySeq) => ({
    path: path.join(cwd, name), entrySeq, op: ['modify', 'create', 'delete', 'modify'][entrySeq], revertible: true,
  }));
  const artifacts = [{ path: files[0].path }, { path: 'created.md' }];
  const alias = { path: 'remaining.md', op: 'modify', revertible: false };
  s.turnSeq = 1;
  s.messages = [{ role: 'assistant', content: 'Done', turnSeq: 1, turnSummary: { turnSeq: 1, cwd, filesChanged: [alias, ...files], artifacts } }];
  await api.saveSession(s);
  await api.markTurnSummaryReverted(s.id, 1, [
    { path: files[0].path, op: 'create' }, { path: files[0].path, op: 'delete' }, files[1],
    { path: files[2].path, op: 'delete', partial: true, remainingEntrySeq: 0 },
    { path: files[3].path, op: 'create', partial: true, remainingEntrySeq: 1 },
  ]);
  const summary = (await api.loadSession(s.id)).messages[0].turnSummary;
  assert.deepEqual(summary.filesChanged.map(f => [f.reverted, f.entrySeq, f.op]), [
    [undefined, undefined, 'modify'], [true, 0, 'modify'], [true, 1, 'create'], [undefined, 0, 'modify'], [undefined, 1, 'delete'],
  ]);
  assert.deepEqual(summary.artifacts.map(f => Boolean(f.reverted)), [false, true]);
  await api.markTurnSummaryReverted(s.id, 1, [
    { path: files[3].path, op: 'modify', entrySeq: 0, partial: true, remainingEntrySeq: 1 },
  ]);
  const restored = (await api.loadSession(s.id)).messages[0].turnSummary.filesChanged.at(-1);
  assert.deepEqual([restored.entrySeq, restored.op], [1, 'modify']);
});
async function recordFileChange(id,turn,tool,file,before,after) {
  if (fs.existsSync(file)) assert.deepEqual(fs.readFileSync(file), Buffer.from(before)); // Preserve the previous turn's file version.
  else fs.writeFileSync(file,before);
  const record = await api.journalRecord(id,turn,tool,file,'modify',before,api.journalBytesImage(after));
  assert.equal(record.ok,true);
  fs.writeFileSync(file,after);
  assert.deepEqual(await api.journalConfirmAfterImages([record]),{ok:true,confirmed:1});
}
const beforeFile = (sid, turn, entry) => path.join(api.journalDir(sid), `${turn}-${entry}.gz`);
const indexFile = sid => path.join(api.journalDir(sid), 'index.json');
const revertFile = sid => path.join(api.journalDir(sid), 'reverts.json');
async function settle() {
  for (const runtime of runtimes) {
    await Promise.all([...runtime.journalWriteChains.values(), ...runtime.journalRevertChains.values(), ...runtime.sessionWriteChains.values()].map(p => p.catch(() => {})));
    await runtime.journalSweepIdle();
    await runtime.flushSessionIndex();
    await runtime.flushWorkbenchLogs({ allowFailure: true });
  }
}
after(async () => {
  await settle();
  assert.equal(path.dirname(root), base); fs.rmSync(root, { recursive: true, force: true });
});

test('the files behind an undo have exact compact JSON and gzip bytes', async () => {
  const s = await session('exact');
  const bytes = Buffer.from([0xef, 0xbb, 0xbf, 0xd6, 0xd0, 0xce, 0xc4, 13, 10, 0, 255]);
  const file = path.join(workspace, 'off.txt'); fs.writeFileSync(file, bytes);
  assert.equal((await api.journalRecord(s.id, 1, 'file_write', file, 'modify', bytes)).ok, true);
  const rows = await api.journalReadIndex(s.id);
  assert.equal(fs.readFileSync(indexFile(s.id), 'utf8'), JSON.stringify(rows));
  assert.deepEqual(fs.readFileSync(beforeFile(s.id, 1, 0)), zlib.gzipSync(bytes));
  assert.deepEqual(await api.journalReadBefore(s.id, 1, 0), bytes);
  fs.writeFileSync(file,'later edit');
  const unknown = await api.journalRollback(s.id,1,0);
  assert.equal(unknown.ok,false);
  assert.match(unknown.failed[0].reason,/workspace_file_changed/);
  assert.equal(fs.readFileSync(file,'utf8'),'later edit');
  assert.deepEqual(await api.journalReadBefore(s.id,1,0),bytes);
  await api.journalRevertLogRecord(s.id, [{ ...rows[0], path: file }]);
  const reverts = await api.journalRevertLogRead(s.id);
  assert.equal(fs.readFileSync(revertFile(s.id), 'utf8'), JSON.stringify({ schema: 1, items: reverts }));
  const history = [{ role: 'tool', content: '历史😀' }], raw = JSON.stringify(history);
  assert.equal(await api.writeHistorySnapshot(s.id, 1, history, false), 'history:1');
  assert.deepEqual(fs.readFileSync(path.join(api.journalDir(s.id), 'history-1.json.gz')), zlib.gzipSync(Buffer.from(raw)));
});

test('ordinary legacy damage preserves strict-index quarantine, lenient reverts and malformed-gzip failure', async () => {
  const s = await session('bad legacy'); fs.mkdirSync(api.journalDir(s.id), { recursive: true });
  fs.writeFileSync(indexFile(s.id), '{broken');
  assert.deepEqual(await api.journalReadIndexForWrite(s.id), []);
  assert.ok(fs.readdirSync(api.journalDir(s.id)).some(name => name.startsWith('index.json.corrupt-')));
  fs.writeFileSync(revertFile(s.id), '{broken'); assert.deepEqual(await api.journalRevertLogRead(s.id), []);
  fs.writeFileSync(beforeFile(s.id, 1, 0), Buffer.from([0x1f, 0x8b, 8, 0]));
  await assert.rejects(api.journalReadBefore(s.id, 1, 0), error => !workError(error));
  const valid = zlib.gzipSync('replacement'); await api.journalGzipStore(s.id, '1-0.gz').write(valid);
  assert.deepEqual(fs.readFileSync(beforeFile(s.id, 1, 0)), valid);
});

test('a pack whose content talks about "workData" is a pack', async () => {
  const s = await session('gzip marker'); fs.mkdirSync(api.journalDir(s.id), { recursive: true });
  const value = Buffer.from('{"workData":3,"secret":"SYNTHETIC-GZIP-MARKER"}');
  const gz = zlib.gzipSync(value, { level: 0 }); assert.ok(gz.includes(Buffer.from('"workData":3')));
  fs.writeFileSync(beforeFile(s.id, 1, 0), gz);
  assert.deepEqual(await api.journalReadBefore(s.id, 1, 0), value);
  await api.journalGzipStore(s.id, '1-0.gz').write(gz);
  assert.ok(fs.readFileSync(beforeFile(s.id, 1, 0)).equals(gz));
  assert.deepEqual(await api.journalReadBefore(s.id, 1, 0), value);
});
test('a changed original after preflight is reported per-file and retains retry index; earlier successful rollback stays explicit', async () => {
  const s = await session('external substitution');
  const first = path.join(workspace, 'substitution-first.txt'), second = path.join(workspace, 'substitution-second.txt');
  await recordFileChange(s.id,30,'file_edit',first,'old-first','current-first');
  await recordFileChange(s.id,30,'file_edit',second,'old-second','current-second');
  const target = beforeFile(s.id, 30, 0), originalOpen = fsp.open; let reads = 0, substituted = false;
  fsp.open = async function(file, ...args) {
    if (String(file) === target && ++reads === 2) {
      substituted = true; // the first look read it whole; now it is opened again to be put back
      await api.journalGzipStore(s.id, '30-0.gz').write(zlib.gzipSync('externally changed original'));
    }
    return originalOpen.call(this, file, ...args);
  };
  let result;
  try { result = await api.journalRollback(s.id, 30); } finally { fsp.open = originalOpen; }
  assert.equal(substituted, true); assert.equal(result.ok, true);
  assert.equal(result.reverted.length, 1); assert.equal(result.failed.length, 1);
  assert.match(result.failed[0].reason, /work_data\.journal_snapshot_changed/);
  assert.equal(fs.readFileSync(second, 'utf8'), 'old-second');
  assert.equal(fs.readFileSync(first, 'utf8'), 'current-first');
  assert.deepEqual((await api.journalReadIndex(s.id)).map(row => row.entrySeq), [0]);
});

test('encrypted checkpoints block undo and rewind even with escaped markers', async () => {
  const s = await session('sealed'), file = path.join(workspace, 'sealed.txt'), whole = value => maker.whole(value, { purpose: 'session', scopeId: s.id, recordId: 'x' });
  s.messages = [{ role: 'user', content: 'one', turnSeq: 1 }, { role: 'assistant', content: 'first', turnSummary: { turnSeq: 1 } }, { role: 'user', content: 'two', turnSeq: 2 }, { role: 'assistant', content: 'second', turnSummary: { turnSeq: 2 } }]; s.turnSeq = 2; await api.saveSession(s);
  await recordFileChange(s.id, 1, 'file_write', file, 'v0', 'v1'); await recordFileChange(s.id, 2, 'file_write', file, 'v1', 'v2'); await api.journalRevertLogRecord(s.id, [{ path: file, op: 'modify', turnSeq: 2, entrySeq: 0 }]);
  const head = path.join(data, 'sessions', s.id + '.json'), forms = { pieces: text => maker.chunked(text, { purpose: 'session', scopeId: s.id, recordId: 'x' }), whole, 'escaped name': text => whole(text).replace('"workData"', '"\\u0077orkData"'), 'cut off': text => whole(text).slice(0, 200) };
  for (const [what, target] of Object.entries({ index: indexFile(s.id), reverts: revertFile(s.id), pack: beforeFile(s.id, 1, 0) })) for (const [form, seal] of Object.entries(forms)) {
    if (what === 'pack' && form !== 'pieces') continue;
    const good = fs.readFileSync(target); fs.writeFileSync(target, what === 'pack' ? maker.binary(good, { purpose: 'session', scopeId: s.id, recordId: '1-0.gz' }) : seal(good.toString('utf8')));
    const files = [head, path.join(data, 'sessions', s.id + '.messages.ndjson'), indexFile(s.id), revertFile(s.id), beforeFile(s.id, 1, 0), beforeFile(s.id, 2, 0), file], before = files.map(name => fs.readFileSync(name)), name = what + ', ' + form;
    await assert.rejects(api.rewindSession(s.id, 1, true), workError, name);
    if (what !== 'reverts') { const back = await api.journalRollback(s.id, 1).catch(error => { assert.ok(workError(error), name); return { ok: false }; }); assert.equal(back.ok, false, name); }
    if (what === 'index') { assert.equal((await api.journalRecord(s.id, 3, 'file_write', file, 'modify', 'x')).ok, false, name); await assert.rejects(api.journalReadIndex(s.id), workError, name); }
    files.forEach((entry, n) => assert.ok(fs.readFileSync(entry).equals(before[n]), name + ': ' + path.basename(entry))); fs.writeFileSync(target, good);
  }
  assert.equal((await api.rewindSession(s.id, 1, true)).ok, true); assert.equal(fs.readFileSync(file, 'utf8'), 'v0', 'and when everything can be read, it goes back');
});
