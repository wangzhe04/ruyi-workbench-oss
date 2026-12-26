'use strict';
// Others store files while a command runs (plan 171, slice 3), found by the review: nobody's work disappears without a word, and nobody hears of
// files of another folder. Through the real toolCall. What the command writes is written by the test itself; the time of the change tells the same.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lab = require('../lib/folder-turns').openFolderTurns({ waits: 4000, opens: 250 }), { I, folder, raise, until, turn, there, read, write, notes } = lab;
after(() => { assert.equal(I.resourceLeases.size, 0); lab.close(); });
const begins = async (who, name, then = '', options) => { const running = who.command(name, then, options); running.catch(() => {}); await until(name + ' runs', () => there(name)); return { ended: running }; };
const names = note => note && [note.files, note.byThis];

test('a command in one folder and work in another one: neither side hears of the other', async () => {
  const one = folder('customer-one'), two = folder('secret-two'), copy = folder('own-copy');
  await turn('sess_one', one, a => turn('sess_two', two, b => turn('sess_one', copy, async helper => {   // a helper of the first thread in its own copy of the folder
    const { ended: running } = await begins(a, 'long');
    for (const [who, dir, own] of [[b, two, 'b-own'], [helper, copy, 'h-own']]) {
      for (const name of ['salary-list.txt', 'left-alone.txt']) assert.equal((await who.call('file_write', { path: name, content: 'x' })).ok, true);
      const { ended: mine } = await begins(who, own, "fs.writeFileSync('salary-list.txt','x, put in order');fs.writeFileSync('left-alone.txt','x, put in order')"); raise(own + '-go'); assert.equal((await mine).folderNote, undefined);
      const again = await who.call('file_write', { path: 'salary-list.txt', content: 'y' }); assert.equal(again.code, 'workspace_file_changed', 'its own command changed it: read first, as always'); assert.equal(again.folderNote, undefined);
      assert.equal((await who.call('file_read', { path: 'salary-list.txt' })).folderNote, undefined); assert.equal((await who.call('file_write', { path: 'salary-list.txt', content: 'y' })).ok, true); assert.equal(read(dir, 'salary-list.txt'), 'y');
    }
    raise('long-go'); assert.equal((await running).folderNote, undefined);
  }, { runId: 'run_copy' })));
  for (const id of ['sess_one', 'sess_two']) assert.deepEqual(await notes(id), [], id);
});

test('what the running command has made or changed is not replaced, taken away or copied unseen, the same as with the setting off', async () => {
  const calls = [['file_write', { path: 'report.md', content: 'B' }], ['file_write', { path: 'known.md', content: 'B' }], ['file_delete', { path: 'known.md' }], ['file_delete', { paths: ['known.md'] }], ['file_copy', { from: 'other.md', to: 'known.md', overwrite: true }], ['file_move', { from: 'other.md', to: 'report.md', overwrite: true }]];
  const sources = [['file_copy', { from: 'report.md', to: 'archive.md' }], ['file_move', { from: 'report.md', to: 'archive.md' }]], answers = {};
  for (const on of [true, false]) {
    const cwd = folder('made'), mark = on ? 'makes' : 'makes-off'; for (const name of ['known.md', 'other.md']) write(cwd, name, 'before');
    await turn('sess_makes' + on, cwd, a => turn('sess_stores' + on, cwd, async b => {
      await b.call('file_read', { path: 'known.md' });
      const { ended: running } = await begins(a, mark, on ? '' : "fs.writeFileSync('report.md','of the command');fs.writeFileSync('known.md','of the command')");
      if (on) for (const name of ['report.md', 'known.md']) write(cwd, name, 'of the command'); else { raise(mark + '-go'); await running; }
      answers[on] = []; for (const [name, args] of calls) { const said = await b.call(name, args); answers[on].push(said.code === 'batch_failed' ? 'workspace_file_changed' : said.code); }
      for (const name of ['report.md', 'known.md']) assert.equal(read(cwd, name), 'of the command', name); assert.equal(read(cwd, 'other.md'), 'before');
      if (!on) return;
      for (const [name, args] of sources) { const said = await b.call(name, args); assert.equal(said.code, 'workspace_file_changed', name + ' from a file that may be half written'); assert.match(said.error, /命令还在跑.*file_read/); } assert.equal(fs.existsSync(path.join(cwd, 'archive.md')), false);
      // Whoever has read it may go on, and the thread of the command hears of it. An edit merges into the text that is there.
      write(cwd, 'edited.md', 'first line');
      assert.equal((await b.call('file_edit', { path: 'edited.md', oldText: 'first', newText: '1st' })).ok, true);
      for (const name of ['report.md', 'known.md']) assert.equal((await b.call('file_read', { path: name })).ok, true);
      assert.equal((await b.call('file_write', { path: 'report.md', content: 'both' })).ok, true); assert.equal((await b.call('file_write', { path: 'report.md', content: 'both, again' })).ok, true); assert.equal((await b.call('file_delete', { path: 'known.md' })).ok, true);
      assert.equal((await b.call('file_write', { path: 'elsewhere.md', content: 'x' })).ok, true, 'a file of its own needs nothing');
      raise(mark + '-go'); const result = await running; assert.deepEqual([result.folderNote?.files.slice().sort(), result.folderNote?.byThis], [['edited.md', 'known.md', 'report.md'], true]);
    }), { settings: { filesPastCommandsV1: on } });
  }
  assert.deepEqual(answers.true, calls.map(() => 'workspace_file_changed')); assert.deepEqual(answers.false, answers.true); assert.deepEqual(await notes('sess_storestrue'), [], 'it had read them');
});

test('copied before it was complete, and replaced by a third thread: whoever loses something is told', async () => {
  const cwd = folder('half');
  await turn('sess_half', cwd, a => turn('sess_copies', cwd, b => turn('sess_third', cwd, async c => {
    const { ended: running } = await begins(a, 'writes', "fs.appendFileSync('report.csv','second half')"); write(cwd, 'report.csv', 'first half, ');
    await b.call('file_read', { path: 'report.csv' }); assert.equal((await b.call('file_copy', { from: 'report.csv', to: 'archive.csv' })).ok, true);
    assert.equal((await c.call('file_write', { path: 'notes.md', content: 'of the third' })).ok, true); await new Promise(go => setTimeout(go, 30)); write(cwd, 'notes.md', 'of the command');
    await b.call('file_read', { path: 'notes.md' }); assert.equal((await b.call('file_write', { path: 'notes.md', content: 'of B' })).ok, true);
    raise('writes-go'); assert.deepEqual(names((await running).folderNote), [['notes.md'], true]);
  })));
  assert.deepEqual((await notes('sess_copies')).map(names), [[['archive.csv'], false]]); assert.deepEqual((await notes('sess_third')).map(names), [[['notes.md'], false]]);
});

test('an undo, and a program that writes the same text back, are no loss', async () => {
  const cwd = folder('undo'); write(cwd, 'u.md', 'before'); write(cwd, 'gone.md', 'x');
  await turn('sess_runs', cwd, async a => {
    const { ended: running } = await begins(a, 'undo');
    await turn('sess_undoes', cwd, async b => { for (const name of ['u.md', 'same.md', 'new.md']) assert.equal((await b.call('file_write', { path: name, content: 'of B, ' + name })).ok, true); await b.end(); });
    const back = await I.journalRollback('sess_undoes', 1, (await I.turnJournalEntries('sess_undoes', 1)).find(row => /u\.md$/.test(row.path)).entrySeq); assert.equal(back.ok, true, JSON.stringify(back)); assert.equal(read(cwd, 'u.md'), 'before');
    write(cwd, 'same.md', 'of B, same.md'); const later = new Date(Date.now() + 5000); fs.utimesSync(path.join(cwd, 'same.md'), later, later);
    raise('undo-go'); assert.equal((await running).folderNote, undefined);
    assert.deepEqual(await a.end(), [], 'and the command is not credited with either');
  });
  assert.deepEqual(await notes('sess_undoes'), []);
});

test('a command that was stopped: its thread hears of it in the conversation, because nobody reads that result', async () => {
  const cwd = folder('stop'), stop = new AbortController();
  await turn('sess_stops', cwd, a => turn('sess_other', cwd, async b => {
    const { ended: running } = await begins(a, 'stopped', '', { signal: stop.signal });
    assert.equal((await b.call('file_write', { path: 'both.md', content: 'of B' })).ok, true); await new Promise(go => setTimeout(go, 30)); write(cwd, 'both.md', 'of the command');
    stop.abort(); const result = await running.catch(error => error); assert.equal(result?.folderNote, undefined);
  }));
  assert.deepEqual((await notes('sess_stops')).map(names), [[['both.md'], true]]); assert.deepEqual((await notes('sess_other')).map(names), [[['both.md'], false]]);
});

test('the line of whoever waits names the thread that is in the way now, not the one that was', async () => {
  const cwd = folder('line'), events = [], specs = (name, input) => I.inferToolResources(name, input, null, cwd, 'exec'), command = specs('script_run', { language: 'node', code: 'x' });
  const first = await I.acquireToolResourceLease('turn:sess_first:1', command, null, null, {}, undefined, true);
  const waits = I.acquireToolResourceLease('turn:sess_waits:1', command, null, event => events.push([event.state, event.waitId, event.holder?.sessionId]), {}, undefined, true);
  await until('the line is there', () => events.length); I.releaseResourceLease(first); const second = await I.acquireToolResourceLease('turn:sess_second:1', command, null, null, {}, undefined, true);
  await until('the line names the second', () => events.length > 1); I.releaseResourceLease(second); I.releaseResourceLease(await waits);
  assert.deepEqual(events.map(row => [row[0], row[2]]), [['waiting', 'sess_first'], ['waiting', 'sess_second'], ['acquired', undefined]]); assert.equal(new Set(events.map(row => row[1])).size, 1, 'one line, not two');
});
