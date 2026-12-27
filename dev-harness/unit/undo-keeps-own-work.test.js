'use strict';
// 3.2.1: undo also takes back what the user wrote in the folder while the turn ran. The start and the end of a turn show
// that a file changed, not who changed it. So what such an undo takes away is kept first, and the answer says where.
// RUYI_TEST_SERVER_JS points at another server.js, to see these tests fail without the repair.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const fsp = require('node:fs/promises');   // the same object as in server.js
const { cleanup, base } = require('../lib/sub-workspace-fixture');
const api = require('../lib/server-internals').loadServerInternals(['registerWorkspaceAttribution', 'watchTurnFiles', 'captureWorkspaceTurnBaseline', 'reconcileWorkspaceTurnBaseline', 'journalRollback', 'journalReadIndex', 'journalDir', 'toolCall', 'DataFolders']);
test.after(cleanup);
process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS = '15000';   // a slow computer is not what is tested here

let count = 0;
const text = file => { try { return fs.readFileSync(file, 'utf8'); } catch (error) { return error.code; } };
function thread(files) {
  const id = 'ses_own' + ++count, dir = path.join(base, 'own' + count), at = name => path.join(dir, name), undone = path.join(api.journalDir(id), 'undone');
  const write = (name, words) => { fs.mkdirSync(path.dirname(at(name)), { recursive: true }); fs.writeFileSync(at(name), words); };
  fs.mkdirSync(dir); for (const [name, words] of Object.entries(files)) write(name, words);
  return { id, dir, at, write, undone, kept: () => { try { return fs.readdirSync(undone).sort(); } catch { return []; } },
    async turn(seq, during) {
      const leave = api.registerWorkspaceAttribution(id, dir, dir);
      try {
        const seen = await api.captureWorkspaceTurnBaseline(dir), end = await api.watchTurnFiles(id, seq, dir);
        await during(); await end(); await api.reconcileWorkspaceTurnBaseline(seen, id, seq);
      } finally { leave(); }
    },
    undo: (seq, entry) => api.journalRollback(id, seq, entry) };
}

test('own text and an own new file can be found again after the undo', async () => {
  const t = thread({ 'notes.md': 'old\n', 'gone.md': 'gone\n' });
  await t.turn(3, () => { t.write('notes.md', 'my new words\n'); t.write('sub/offer.txt', 'my offer\n'); fs.unlinkSync(t.at('gone.md')); });
  const out = await t.undo(3);
  assert.deepEqual([out.ok, out.failed], [true, []]);
  assert.deepEqual([text(t.at('notes.md')), text(t.at('sub/offer.txt')), text(t.at('gone.md'))], ['old\n', 'ENOENT', 'gone\n'], 'the undo itself does what it did');
  const copy = name => out.reverted.find(row => row.path === t.at(name)).keptCopy;
  assert.deepEqual([text(copy('notes.md')), text(copy('sub/offer.txt')), copy('gone.md')], ['my new words\n', 'my offer\n', undefined]);
  for (const name of ['notes.md', 'sub/offer.txt']) { assert.equal(path.dirname(copy(name)), t.undone); assert.ok(copy(name).endsWith(path.basename(name)), 'opens with the usual program'); }
  assert.equal(t.kept().length, 2);
});

test('one file alone, and an older copy is never written over', async () => {
  const t = thread({ 'a.md': 'a\n', 'b.md': 'b\n' });
  await t.turn(1, () => { t.write('a.md', 'mine a\n'); t.write('b.md', 'mine b\n'); });
  const row = (await api.journalReadIndex(t.id)).find(one => one.path === t.at('a.md'));
  fs.mkdirSync(t.undone, { recursive: true }); fs.writeFileSync(path.join(t.undone, `1-${row.entrySeq}-a.md`), 'older copy\n');
  const out = await t.undo(1, row.entrySeq);
  assert.deepEqual([out.reverted.length, text(out.reverted[0].keptCopy), text(path.join(t.undone, `1-${row.entrySeq}-a.md`))], [1, 'mine a\n', 'older copy\n']);
  assert.equal(text(t.at('b.md')), 'mine b\n');
});

test('a copy never looks like an unfinished file of the program: a backup leaves those out', async () => {
  const names = ['data.tmp.json', 'x.Corrupt.csv', 'y.tmp-1.md', 'temp.tmpl.md'], t = thread({});
  await t.turn(1, () => names.forEach(name => t.write(name, name)));
  const out = await t.undo(1);
  assert.deepEqual(out.reverted.map(row => text(row.keptCopy)).sort(), [...names].sort());
  assert.equal(api.DataFolders.omitReason('config.json.123.0123abcd.tmp')?.reason, 'unfinished'); for (const name of t.kept()) assert.equal(api.DataFolders.omitReason(`checkpoints/${t.id}/undone/${name}`), null, name + ' is taken along as it is');
  assert.deepEqual(t.kept().map(name => name.replace(/^1-\d+-/, '')).sort(), ['data_tmp.json', 'temp.tmpl.md', 'x_Corrupt.csv', 'y_tmp-1.md']);
});

test('no copy, no undo: a full disk takes nothing away', async () => {
  const t = thread({ 'notes.md': 'old\n' });
  await t.turn(1, () => { t.write('notes.md', 'mine\n'); t.write('new.md', 'new\n'); });
  const real = fsp.copyFile;
  fsp.copyFile = async (from, to) => { fs.writeFileSync(to, 'mi'); throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); };
  try { const out = await t.undo(1); assert.deepEqual([out.ok, out.reverted, out.failed.length], [false, [], 2]); } finally { fsp.copyFile = real; }
  assert.deepEqual([text(t.at('notes.md')), text(t.at('new.md')), t.kept()], ['mine\n', 'new\n', []], 'and no broken copy stays');
  assert.equal((await t.undo(1)).reverted.length, 2, 'later it can still be undone');
});

test('changed again after the turn: refused as before, nothing is copied', async () => {
  const t = thread({ 'notes.md': 'old\n' });
  await t.turn(1, () => t.write('notes.md', 'mine\n'));
  t.write('notes.md', 'mine again\n');
  assert.match((await t.undo(1)).failed[0].reason, /^workspace_file_changed/);
  assert.deepEqual([text(t.at('notes.md')), t.kept()], ['mine again\n', []]);
  // Written in the moment of the copy: the copy would not be what is there now.
  t.write('notes.md', 'mine\n');
  const real = fsp.copyFile;
  fsp.copyFile = async (from, to, mode) => { await real(from, to, mode); fs.writeFileSync(from, 'just now\n'); };
  try { assert.equal((await t.undo(1)).ok, false); } finally { fsp.copyFile = real; }
  assert.deepEqual([text(t.at('notes.md')), t.kept()], ['just now\n', []]);
});

test('what a file tool of the turn wrote is certainly its work: no copy', async () => {
  const t = thread({ 'work.md': 'old\n' }), session = { id: t.id, createdAt: 'x', cwd: t.dir, turnSeq: 1 }, config = { permissionMode: 'bypass' };
  const done = await api.toolCall('file_write', { path: 'work.md', content: 'by the assistant\n' }, { sessionId: t.id, turnSeq: 1, session, config, workingDir: t.dir });
  assert.equal(done.ok, true, JSON.stringify(done).slice(0, 300));
  const out = await t.undo(1);
  assert.deepEqual([text(t.at('work.md')), out.reverted.map(row => row.keptCopy), t.kept()], ['old\n', [undefined], []]);
});
