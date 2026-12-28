'use strict';
// Undo in a folder that several threads use (plan 171, slice 4). Whoever only reads costs nobody the undo; files that others stored are left out one
// by one; when a command or Claude Code of another thread was at work, nobody can say whose a change is, so nothing is offered and the page says why.
// Through the real toolCall, the real reservations and the real end of a turn; scripts of node as commands, no service and no model.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lab = require('../lib/folder-turns').openFolderTurns({ more: ['EventStreamHooks', 'SharedResources'] }), { I, folder, raise, until, turn, there, read, write } = lab;
after(() => { assert.equal(I.resourceLeases.size, 0); assert.equal(I.__eval('workspaceAttributionOwners').size, 0, 'nobody stays registered'); lab.close(); });
const project = name => { const cwd = folder(name); for (const file of ['a.js', 'b.js', 'c.js']) write(cwd, file, 'old'); return cwd; };
const changes = async (who, name, files = ['a.js', 'b.js']) => { const running = who.command(name, files.map(file => `fs.writeFileSync('${file}','new')`).join(';')); await until(name, () => there(name)); raise(name + '-go'); assert.equal((await running).ok, true); };
const BOTH = [['a.js', 'modify', true], ['b.js', 'modify', true]], NEITHER = [['a.js', 'modify', false], ['b.js', 'modify', false]];
const undo = async (id, cwd) => { const result = await I.journalRollback(id, 1); return [result.ok, ['a.js', 'b.js', 'c.js'].map(name => read(cwd, name))]; };

test('alone, and beside a thread that only reads: what a command changed can be taken back', async () => {
  for (const [name, beside] of [['alone', null], ['reads', async b => {
    for (const [tool, args] of [['file_read', { path: 'a.js' }], ['file_list', {}], ['file_search', { pattern: 'old' }]]) assert.notEqual((await b.call(tool, args)).ok, false, tool);
    if (process.platform === 'win32') assert.equal((await b.call('powershell_run', { command: 'Get-ChildItem' })).ok, true, 'a command that only looks');
  }]]) {
    const cwd = project(name), id = 'sess_' + name;
    const own = async b => { let summary; await turn(id, cwd, async a => { await beside?.(b); await changes(a, name); await beside?.(b); summary = await a.sum(); }); return summary; };
    const summary = beside ? await turn(id + '_other', cwd, own) : await own();
    assert.deepEqual(summary.filesChanged.map(row => [path.basename(row.path), row.op, row.revertible]).sort(), BOTH, name); assert.deepEqual([summary.withheld, summary.notOurs], [undefined, undefined]);
    assert.deepEqual(await undo(id, cwd), [true, ['old', 'old', 'old']]);
  }
});

test('beside a thread that stores files by name: those are left out and named, the rest can be taken back', async () => {
  const cwd = project('stores'); let summary, other;
  await turn('sess_runs', cwd, a => turn('sess_stores', cwd, async b => {
    await b.call('file_read', { path: 'c.js' }); assert.equal((await b.call('file_write', { path: 'c.js', content: 'of B' })).ok, true); assert.equal((await b.call('file_write', { path: 'made.js', content: 'of B' })).ok, true);
    await changes(a, 'beside-store'); assert.equal((await b.call('file_edit', { path: 'a.js', oldText: 'not in it', newText: 'x' })).ok, false, 'nothing is stored');
    summary = await a.sum(); other = await b.end();
  }));
  assert.deepEqual(summary.filesChanged.map(row => [path.basename(row.path), row.op, row.revertible]).sort(), BOTH); assert.equal(summary.withheld, undefined); assert.deepEqual({ ...summary.notOurs, files: summary.notOurs.files.sort() }, { files: ['c.js', 'made.js'] });
  assert.deepEqual(await undo('sess_runs', cwd), [true, ['old', 'old', 'of B']]); assert.equal(read(cwd, 'made.js'), 'of B');
  assert.deepEqual(other, [['c.js', 'modify', true], ['made.js', 'create', true]], 'the other one ran no command and hears nothing of the kind');
});

test('a file that both changed is not offered, and its row says so', async () => {
  const cwd = project('both'); let first;
  await turn('sess_first', cwd, a => turn('sess_second', cwd, async b => {
    await b.call('file_read', { path: 'a.js' }); assert.equal((await b.call('file_write', { path: 'a.js', content: 'of B' })).ok, true); await changes(a, 'both-change'); first = await a.end();
  }));
  assert.deepEqual(first, [['a.js', 'modify', false, 'unsure'], ['b.js', 'modify', true]]); assert.equal((await I.journalRollback('sess_first', 1)).failed.length, 1); assert.deepEqual([read(cwd, 'a.js'), read(cwd, 'b.js')], ['new', 'old']);
});

test('beside a command, a connector, a background shell or Claude Code of another thread: nothing is offered, and there is a reason', async () => {
  const command = async (a, b) => { await changes(b, 'command-b', ['c.js']); };
  const connector = async (a, b, cwd) => I.releaseResourceLease(await I.acquireToolResourceLease('turn:sess_connector_b:1', I.inferToolResources('third__mutate', {}, { serverId: 'third', toolName: 'mutate' }, cwd, 'exec'), null, null, {}, undefined, true));
  const wholeFolder = async (a, b, cwd) => { fs.mkdirSync(path.join(cwd, 'sub')); write(cwd, 'sub/x.js', 'x'); assert.equal((await b.call('file_delete', { path: 'sub', recursive: true })).ok, true); };
  for (const [name, does, options] of [['command', command], ['connector', connector], ['whole', wholeFolder], ['background', async () => I.__eval('worksInBackground')('sess_background_b')], ['program', async () => {}, { unseen: 'program' }]]) {
    const cwd = project(name), a = 'sess_' + name + '_a', b = 'sess_' + name + '_b'; let summary;
    // The other one reads first and begins to write only in the middle; it is through before the turn ends.
    await turn(a, cwd, async first => {
      await turn(b, cwd, async second => { await second.call('file_read', { path: 'a.js' }); await does(first, second, cwd); }, options);
      await changes(first, name + '-a'); summary = await first.sum();
    });
    assert.deepEqual(summary.filesChanged.map(row => [path.basename(row.path), row.op, row.revertible]).sort(), NEITHER, name); assert.equal(summary.withheld, 'shared_folder', name);
    assert.equal((await undo(a, cwd))[1][0], 'new', name);
  }
});

test('a command that ran before the turn began counts only while it still runs', async () => {
  const cwd = project('earlier'); let still, over;
  await turn('sess_early', cwd, async b => {
    const running = b.command('early', "fs.writeFileSync('c.js','of B')"); await until('early', () => there('early'));
    await turn('sess_during', cwd, async a => { raise('early-go'); await running; await changes(a, 'during'); still = await a.sum(); });
    for (const file of ['a.js', 'b.js']) write(cwd, file, 'old');
    await turn('sess_after', cwd, async a => { await changes(a, 'after'); over = await a.sum(); });
  });
  assert.deepEqual([still.withheld, still.filesChanged.some(row => row.revertible)], ['shared_folder', false]); assert.deepEqual([over.withheld, over.filesChanged.every(row => row.revertible), over.filesChanged.length], [undefined, true, 2]);
});

test('an undo in another thread meanwhile is not taken for own work, and an undo never replaces what somebody else wrote since', async () => {
  const cwd = project('undone'); let summary;
  await turn('sess_undoes', cwd, async b => { await b.call('file_read', { path: 'c.js' }); assert.equal((await b.call('file_write', { path: 'c.js', content: 'of B' })).ok, true); await b.end(); });
  await turn('sess_works', cwd, async a => { assert.equal((await I.journalRollback('sess_undoes', 1)).ok, true); assert.equal(read(cwd, 'c.js'), 'old'); await changes(a, 'works'); summary = await a.sum(); });
  assert.deepEqual(summary.filesChanged.map(row => path.basename(row.path)).sort(), ['a.js', 'b.js']); assert.deepEqual(summary.notOurs, { files: ['c.js'] });
  write(cwd, 'a.js', 'written by a command of another thread later');
  const result = await I.journalRollback('sess_works', 1); assert.deepEqual(result.failed.map(row => path.basename(row.path)), ['a.js']); assert.match(result.failed[0].reason, /workspace_file_changed/);
  assert.deepEqual([read(cwd, 'a.js'), read(cwd, 'b.js')], ['written by a command of another thread later', 'old']);
});

test('the page: one sentence why, the files of others by name, and the row that both changed', async () => {
  const { undoLimits } = await import('../../ruyi-workbench/app/public/js/folder-wait.js'), el = (tag, cls, text) => ({ cls, text });
  const words = lang => { const all = require(`../../ruyi-workbench/app/public/locales/${lang}.json`); return (key, values = {}) => { assert.ok(all[key], key); return all[key].replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]); }; };
  const say = (lang, summary) => undoLimits(summary, { el, t: words(lang) }).map(node => node.text);
  const partial = { filesChanged: [{ path: 'C:\\work\\data.txt', editOnly: true }, { path: 'other.txt', revertible: true }] };
  assert.match(say('zh-CN', partial)[0], /data.txt.*如意.*命令/);
  assert.match(say('en-US', partial)[0], /data.txt.*Ruyi.*command/);
  assert.ok(!say('en-US', partial)[0].includes('other.txt'));
  partial.filesChanged[0].partlyReverted = true;
  assert.match(say('en-US', partial)[0], /data.txt.*restored only.*command/);
  assert.deepEqual(say('zh-CN', { commands: 1 }), ['⚠ 命令/终端操作无法自动撤销'], 'as before');
  assert.deepEqual(say('zh-CN', { commands: 1, withheld: 'shared_folder' }), ['⚠ 别的线程同时也在干活，可能也改了这个文件夹，分不清哪些改动是谁的，所以命令、连接器和桌面操作改的文件不能一键撤销']);
  assert.match(say('en-US', { withheld: 'shared_folder' })[0], /Another thread was at work.*may have changed this folder.*cannot be reverted with one click/);
  assert.equal(say('zh-CN', { commands: 1, notOurs: { files: ['c.js', 'made.js'], more: 2 } })[1], '别的线程存的，不算在这里，撤销也不会动：c.js、made.js，另外还有 2 个'); assert.match(say('en-US', { commands: 1, notOurs: { files: ['c.js'] } })[1], /: c\.js$/);
  assert.match(words('zh-CN')('changes.unsureLabel'), /可能是另一条线程改的/); assert.ok(words('en-US')('changes.unsureLabel'));
  assert.match(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/js/session-experience.js'), 'utf8'), /f\.unsure \? 'changes\.unsureLabel'/);
});
