'use strict';
// Others store files while a command runs (plan 171, slice 3), what the second reading found: a false alarm, a log that never stops growing, a note that
// points to the undo, and the program closing in the middle. Through the real toolCall. A drive with another clock: folder-beside-clock.test.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lab = require('../lib/folder-turns').openFolderTurns({ waits: 900, opens: 250 }), { I, folder, raise, until, turn, there, read, write, notes } = lab;
after(() => { assert.equal(I.resourceLeases.size, 0); lab.close(); });
const sleep = ms => new Promise(go => setTimeout(go, ms));
const begins = async (who, name, then = '', options) => { const running = who.command(name, then, options); running.catch(() => {}); await until(name + ' runs', () => there(name)); return { ended: running, finish: () => { raise(name + '-go'); return running; } }; };
const code = said => said.ok ? 'ok' : said.code === 'batch_failed' ? 'workspace_file_changed' : said.code;
const said = note => note && { files: note.files.slice().sort(), byThis: note.byThis, undo: note.undo === true };

test('a person saves a file meanwhile, and only the attributes of another one change: nothing is said about the second, and nobody is named for the first', async () => {
  const cwd = folder('person'); write(cwd, 'notes.md', 'old');
  await turn('sess_person_a', cwd, a => turn('sess_person_b', cwd, async b => {
    assert.equal((await b.call('file_write', { path: 'mine.md', content: 'of B' })).ok, true); await sleep(30);
    const one = await begins(a, 'person'); write(cwd, 'notes.md', 'saved by a person'); fs.chmodSync(path.join(cwd, 'mine.md'), 0o444); fs.chmodSync(path.join(cwd, 'mine.md'), 0o666);
    assert.equal((await b.call('file_write', { path: 'mine.md', content: 'of B, again' })).ok, true);
    await b.call('file_read', { path: 'notes.md' }); assert.equal((await b.call('file_write', { path: 'notes.md', content: 'saved by a person, and B' })).ok, true);
    const { folderNote } = await one.finish(); assert.deepEqual(folderNote.files, ['notes.md']); assert.match(folderNote.say, /was changed, by this command or by somebody else/);
  }));
});

test('a log that the command goes on writing: one read is enough to copy it; for the rest the second refusal has waited and says that reading does not help', async () => {
  const cwd = folder('log'); let growing;
  try { await turn('sess_log_a', cwd, a => turn('sess_log_b', cwd, async b => {
    const one = await begins(a, 'log'); growing = setInterval(() => fs.appendFileSync(path.join(cwd, 'dev.log'), 'line\n'), 20); await sleep(60);
    const asks = async (name, args, options) => { await b.call('file_read', { path: 'dev.log' }); await sleep(60); const from = performance.now(), got = await b.call(name, args, options); return { ...got, ms: performance.now() - from }; };
    assert.equal((await b.call('file_copy', { from: 'dev.log', to: 'keep.log' })).code, 'workspace_file_changed', 'not read yet'); assert.equal((await asks('file_copy', { from: 'dev.log', to: 'keep.log' })).ok, true);
    const first = await b.call('file_delete', { path: 'dev.log' }); assert.equal(code(first), 'workspace_file_changed');
    for (const [name, args] of [['file_write', { path: 'dev.log', content: '' }], ['file_delete', { path: 'dev.log' }]]) {
      const got = await asks(name, args); assert.equal(got.code, 'workspace_file_changed', name); assert.ok(got.ms >= 850, name + ' waited ' + got.ms); assert.match(got.error, /再读一遍也没用[\s\S]*reading it again does not help[\s\S]*tell the user/);
    }
    // A turn that was stopped does not wait, and nobody waits longer than the command runs.
    const stop = new AbortController(); setTimeout(() => stop.abort(), 100); const stopped = await asks('file_write', { path: 'dev.log', content: '' }, { signal: stop.signal }).catch(error => ({ code: error.name, ms: 0 })); assert.ok(stopped.ms < 700, 'stopped after ' + stopped.ms); assert.notEqual(stopped.ok, true);
    const last = asks('file_write', { path: 'dev.log', content: 'B' }); await sleep(200); clearInterval(growing); const result = await one.finish(), got = await last;
    assert.equal(got.code, 'workspace_file_changed'); assert.ok(got.ms < 850, 'the command had ended: ' + got.ms); assert.match(got.error, /先用 file_read/); assert.equal(result.folderNote, undefined);
    await b.call('file_read', { path: 'dev.log' }); assert.equal((await b.call('file_write', { path: 'dev.log', content: 'B' })).ok, true, 'and then it goes');
  })); } finally { clearInterval(growing); }
  assert.deepEqual((await notes('sess_log_b')).map(said), [{ files: ['keep.log'], byThis: false, undo: false }]);
});

test('a copy made while two commands ran is told once', async () => {
  const cwd = folder('twice');
  await turn('sess_twice_a', cwd, a => turn('sess_twice_b', cwd, b => turn('sess_twice_c', cwd, async c => {
    const one = await begins(a, 'twice-one'); await until('it is open', () => [...I.resourceLeases.values()].some(lease => lease.resources.some(spec => spec.open))); const two = await begins(b, 'twice-two');
    write(cwd, 'half.csv', 'first half'); await c.call('file_read', { path: 'half.csv' }); assert.equal((await c.call('file_copy', { from: 'half.csv', to: 'copy.csv' })).ok, true); await sleep(30); write(cwd, 'half.csv', 'first half, second half');
    await one.finish(); await two.finish();
  })));
  assert.deepEqual((await notes('sess_twice_c')).map(note => note.files), [['copy.csv']]);
});

test('what somebody else replaced after reading it can be brought back, and the note says where; written over by the command it says so', async () => {
  const cwd = folder('undo'), page = await import('../../ruyi-workbench/app/public/js/folder-wait.js'), line = note => page.folderNoteLine(note, { el: (tag, cls, text) => text, t: (key, more) => key + (more ? JSON.stringify(more.files) : '') });
  await turn('sess_undo_a', cwd, async a => {
    const one = await begins(a, 'undo'); write(cwd, 'report.md', 'result of the long run');
    await turn('sess_undo_b', cwd, async b => { await b.call('file_read', { path: 'report.md' }); assert.equal((await b.call('file_write', { path: 'report.md', content: 'of B' })).ok, true); await b.end(); });
    const { folderNote } = await one.finish(); assert.deepEqual(said(folderNote), { files: ['report.md'], byThis: true, undo: true }); assert.match(folderNote.say, /The undo of that change in the other conversation brings back/); assert.match(line(folderNote), /byThisUndo"report\.md"/);
    const row = (await I.turnJournalEntries('sess_undo_b', 1)).find(entry => /report\.md$/.test(entry.path)); assert.equal((await I.journalRollback('sess_undo_b', 1, row.entrySeq)).ok, true); assert.equal(read(cwd, 'report.md'), 'result of the long run');
    const two = await begins(a, 'undo-two'); write(cwd, 'report.md', 'second run');
    await turn('sess_undo_c', cwd, async c => { await c.call('file_read', { path: 'report.md' }); for (const name of ['report.md', 'lost.md']) assert.equal((await c.call('file_write', { path: name, content: 'of C' })).ok, true); await sleep(30); write(cwd, 'lost.md', 'of the command'); });
    const both = (await two.finish()).folderNote; assert.deepEqual(said(both), { files: ['lost.md', 'report.md'], byThis: true, undo: false }); assert.match(both.say, /may be gone/); assert.match(line(both), /byThis"/);
  });
});

test('the program closes while the command runs: both threads have their line before anything is stopped, and only one', async () => {
  const cwd = folder('closing'), tell = I.__eval('typeof tellBeforeClosing === "function" ? tellBeforeClosing : async () => {}');
  await turn('sess_close_a', cwd, a => turn('sess_close_b', cwd, async b => {
    await tell(); const one = await begins(a, 'closing'); await tell();
    assert.equal((await b.call('file_write', { path: 'both.md', content: 'of B' })).ok, true); await sleep(30); write(cwd, 'both.md', 'of the command');
    write(cwd, 'half.csv', 'first half'); await b.call('file_read', { path: 'half.csv' }); assert.equal((await b.call('file_copy', { from: 'half.csv', to: 'copy.csv' })).ok, true); write(cwd, 'half.csv', 'first half, second half');
    await tell(); assert.equal(there('closing-go'), false, 'it still runs');
    assert.deepEqual((await notes('sess_close_a')).map(said), [{ files: ['both.md'], byThis: true, undo: false }]); assert.deepEqual((await notes('sess_close_b')).map(said), [{ files: ['both.md', 'copy.csv'], byThis: false, undo: false }]);
    await tell(); assert.equal((await one.finish()).folderNote, undefined, 'said already');
  }));
  for (const id of ['sess_close_a', 'sess_close_b']) assert.equal((await notes(id)).length, 1, id);
  const router = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/13-http-router.js'), 'utf8'); assert.match(router, /exitAfterCleanup = async code => \{\s*ServerOwnership\.announceClosing\(\); await EventStreamHooks\.tellBeforeClosing\(\); cleanupMcp\(\);/);   // the desktop: desktop-lifetime-pure.test.js
});
