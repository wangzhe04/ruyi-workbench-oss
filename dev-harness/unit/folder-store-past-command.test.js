'use strict';
// A command that has run for a while lets others store files by name (plan 171, slice 3): through the real toolCall, with the list of
// changed files and the undo of each thread. What the command itself writes: folder-beside-command.test.js. The rules: folder-together.test.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lab = require('../lib/folder-turns').openFolderTurns({ more: ['EventStreamHooks'] }), { I, folder, raise, until, turn, there, read } = lab;
after(() => { assert.equal(I.resourceLeases.size, 0); lab.close(); });

test('each thread has what it did itself, and undo in one takes nothing back from the other', async () => {
  const cwd = folder('whose'); fs.writeFileSync(path.join(cwd, 'kept.md'), 'before'); let first, second;
  await turn('sess_a', cwd, a => turn('sess_b', cwd, async b => {
    const running = a.command('one', "fs.writeFileSync('own.csv','A');fs.writeFileSync('code.js','A')"); await until('the command runs', () => there('one'));
    for (const [name, args] of [['file_write', { path: 'theirs.csv', content: 'B' }], ['file_edit', { path: 'kept.md', oldText: 'before', newText: 'by B' }]]) assert.equal((await b.call(name, args)).ok, true, name);
    assert.equal(fs.existsSync(path.join(cwd, 'own.csv')), false, 'the command still runs'); raise('one-go');
    const result = await running; assert.equal(result.ok, true); assert.equal(result.folderNote, undefined);
    first = await a.end(); second = await b.end();
  }));
  assert.deepEqual(first, [['code.js', 'create', true], ['own.csv', 'create', true]]); assert.deepEqual(second, [['kept.md', 'modify', true], ['theirs.csv', 'create', true]]);
  assert.equal((await I.journalRollback('sess_a', 1)).ok, true); assert.deepEqual(fs.readdirSync(cwd).sort(), ['kept.md', 'theirs.csv']); assert.deepEqual(['theirs.csv', 'kept.md'].map(name => read(cwd, name)), ['B', 'by B']);
  assert.equal((await I.journalRollback('sess_b', 1)).ok, true); assert.deepEqual(fs.readdirSync(cwd), ['kept.md']); assert.equal(read(cwd, 'kept.md'), 'before');
  assert.deepEqual(await lab.notes('sess_b'), []);
});

test('a stored file that the command changes afterwards: both are told, an old text cannot replace it, undo leaves it alone', async () => {
  const cwd = folder('format'); fs.writeFileSync(path.join(cwd, 'shared.md'), 'start');
  await turn('sess_f', cwd, a => turn('sess_w', cwd, async b => {
    await b.call('file_read', { path: 'shared.md' });
    const running = a.command('two', "fs.writeFileSync('shared.md','start, put in order')"); await until('the command runs', () => there('two'));
    assert.equal((await b.call('file_write', { path: 'shared.md', content: 'start and more of B' })).ok, true); raise('two-go');
    const result = await running; assert.deepEqual([result.folderNote?.files, result.folderNote?.byThis], [['shared.md'], true]);
    assert.equal((await b.call('file_write', { path: 'shared.md', content: 'start and more of B, again' })).code, 'workspace_file_changed'); assert.equal(read(cwd, 'shared.md'), 'start, put in order');
    assert.deepEqual(await a.end(), [['shared.md', 'modify', false, 'unsure']]); await b.end();
  }));
  // The conversation of B has a line at once, also when its turn is over; its model reads it once, with the next request.
  const [note, ...others] = await lab.notes('sess_w'); assert.deepEqual([note.files, note.byThis, others.length], [['shared.md'], false, 0]); assert.match(note.text, /shared\.md[\s\S]*Read it before you go on/);
  const session = await I.loadSession('sess_w'); for (let round = 0; round < 2; round++) await I.EventStreamHooks.drainBackgroundJobs(session);
  assert.equal(session.providerHistory.filter(row => /shared\.md/.test(row.content)).length, 1); assert.doesNotMatch(JSON.stringify(session.providerHistory), /sess_f|后台任务/); assert.deepEqual(await lab.notes('sess_f'), [], 'its own result said it');
  const claude = await I.loadSession('sess_w'), said = await I.EventStreamHooks.drainAgentEnvelopesText(claude); assert.match(said, /shared\.md/); assert.doesNotMatch(said, /代理完成通知/); assert.equal(await I.EventStreamHooks.drainAgentEnvelopesText(claude), '', 'a thread of Claude Code hears it once as well');
  assert.equal((await I.journalRollback('sess_w', 1)).ok, false, 'what is there now is not what this thread stored'); assert.equal(read(cwd, 'shared.md'), 'start, put in order');
});

test('a thread that comes to the same folder through a link: its own command is not taken for the other one, and a loss is still seen', async () => {
  const cwd = folder('real'), link = path.join(lab.work, 'link'); fs.symlinkSync(cwd, link, 'junction');
  await turn('sess_real', cwd, a => turn('sess_link', link, async b => {
    const running = a.command('direct', "fs.writeFileSync('lost.md','by the command')"); await until('the command runs', () => there('direct'));
    for (const name of ['mine.md', 'lost.md']) assert.equal((await b.call('file_write', { path: name, content: 'of B' })).ok, true);
    const own = b.command('linked', "fs.writeFileSync('mine.md','of B, put in order')"); await until('the second runs', () => there('linked')); raise('linked-go'); assert.equal((await own).folderNote, undefined);
    raise('direct-go'); assert.deepEqual((await running).folderNote?.files, ['lost.md']);
  }));
  assert.deepEqual((await lab.notes('sess_link')).map(note => note.files), [['lost.md']]);
});

test('with the setting off a stored file waits for the end of the command, as before', async () => {
  const cwd = folder('off');
  await turn('sess_off', cwd, a => turn('sess_waits', cwd, async b => {
    const running = a.command('three', ''); await until('the command runs', () => there('three'));
    await assert.rejects(b.call('file_write', { path: 'late.txt', content: 'B' }), { code: 'resource_busy' }); raise('three-go'); await running;
    assert.equal((await b.call('file_write', { path: 'late.txt', content: 'B' })).ok, true);
  }), { settings: { filesPastCommandsV1: false } });
});

test('a command that only looks claims nothing that another command of the same thread changes meanwhile', { skip: process.platform !== 'win32' && 'powershell_run' }, async () => {
  const cwd = folder('look');
  await turn('sess_look', cwd, a => turn('sess_look', cwd, async helper => {
    const running = helper.command('four', ''); await until('the command runs', () => there('four'));
    const looking = a.call('powershell_run', { command: 'Get-ChildItem -Recurse -Name; Get-Location; Get-ChildItem; Get-ChildItem' });
    await new Promise(go => setTimeout(go, 150)); fs.writeFileSync(path.join(cwd, 'made.csv'), 'by the other command');   // PowerShell is still starting
    assert.equal((await looking).ok, true);
    // Taken for the work of the look, it would be a change by somebody else for the helper whose command made it, and its next text would be refused.
    assert.equal((await helper.call('file_write', { path: 'made.csv', content: 'by the helper' })).code, undefined); raise('four-go'); await running;
  }, { runId: 'run_look' }));
});
