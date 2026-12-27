'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E: while a command of one thread runs, another thread stores files after five seconds (plan 171, slice 3). Real service, scripted model.
//   S  The file is stored while the command still runs, without one refusal. Before: 15 seconds, then refused, the model asks again.
//   C  A command that uses Git and a commit still wait for the first one. Other commands: commands-together.e2e.js.
//   W  The list of changed files of the command's thread does not name the file of the other thread.
//   M  What the running command has just made is not replaced unseen: refused, read, then stored; the thread of the command is told.
//   O  A formatter that writes over a stored file: both threads are told, the second one by a line in its conversation, and an old text cannot
//      replace the file.
//   X  With the setting off everything waits as before.
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { openLab } = require('./lib/one-folder-lab');
const t = createRunner('FOLDER STORE PAST COMMAND');
const { ok } = t;
const short = value => JSON.stringify(value ?? null).slice(0, 260);

async function main() {
  if (process.platform !== 'win32') { console.log('SKIP the commands are PowerShell: Windows only'); return; }
  const lab = await openLab();
  try {
    {
      const cwd = lab.project('store', { git: true });
      lab.plan.build = [lab.hold('build', 'write')];
      lab.plan.writer = [{ call: ['file_write', { path: 'other.txt', content: 'of the second thread\n' }], after: () => lab.there('build') }, { call: ['file_edit', { path: 'a.txt', oldText: 'a', newText: 'b' }] }];
      const build = lab.turn(cwd, 'build', 'builds'), writer = lab.turn(cwd, 'writer', 'writes'), steps = await lab.answered('writer');
      ok(!lab.steps.build[0].answeredAt && !lab.there('build-go'), 'S the command still runs');
      ok(steps.every(step => step.result.ok === true), 'S both files are stored, without a refusal: ' + steps.map(step => `${step.answeredAt - step.askedAt} ms ${step.result.code || 'ok'}`).join(', '));
      await writer.done;
      ok(writer.events.filter(event => event.type === 'agent_resource' && event.state === 'waiting').length <= 1, 'S only the first of them had to wait: the command was open by then');
      lab.plan.second = [{ call: ['powershell_run', { command: 'git log -1 --oneline | Out-String' }] }]; lab.plan.commit = [{ call: ['git_commit', { message: 'x', paths: ['a.txt'] }] }];
      const second = lab.turn(cwd, 'second', 'uses Git'), commit = lab.turn(cwd, 'commit', 'commits');
      await lab.until('both wait', () => [second, commit].every(turn => turn.events.some(event => event.type === 'agent_resource' && event.state === 'waiting')));
      ok(!lab.steps.second[0].answeredAt && !lab.steps.commit[0].answeredAt, 'C a command that uses Git and a commit wait for the first one');
      lab.raise('build-go'); await Promise.all([build.done, second.done, commit.done]);
      ok(lab.steps.second[0].result.ok === true && lab.steps.commit[0].result.ok === true, 'C and run when it has ended: ' + short([lab.steps.second[0].result.code, lab.steps.commit[0].result]));
      ok(/a\.txt/.test(lab.git(cwd, 'show', '--name-only', '--format=', 'HEAD')) && !/other\.txt|made\.csv/.test(lab.git(cwd, 'show', '--name-only', '--format=', 'HEAD')), 'C the commit holds its own file only');
      const names = JSON.stringify((build.events.find(event => event.type === 'turn_summary') || {}).filesChanged || []);
      ok(/made\.csv/.test(names) && !/other\.txt|a\.txt/.test(names), 'W the list of the thread that ran the command: ' + names.slice(0, 300));
      ok(lab.steps.build[0].result.folderNote === undefined, 'W nothing was written over, so nothing is said');
    }
    {
      const cwd = lab.project('made');
      lab.plan.maker = [lab.hold('maker', 'write')]; const made = path.join(cwd, 'report.md');
      lab.plan.taker = [{ call: ['file_write', { path: 'report.md', content: 'over it\n' }], after: () => lab.there('maker') && (fs.existsSync(made) || fs.writeFileSync(made, 'of the command\n') === undefined) }, { call: ['file_read', { path: 'report.md' }] }, { call: ['file_write', { path: 'report.md', content: 'of both\n' }] }];
      const maker = lab.turn(cwd, 'maker', 'makes'), taker = lab.turn(cwd, 'taker', 'takes'), [first, , last] = await lab.answered('taker');
      ok(!lab.steps.maker[0].answeredAt && first.result.code === 'workspace_file_changed' && last.result.ok === true, 'M refused, and stored after it was read: ' + short([first.result, last.result.code]));
      lab.raise('maker-go'); await Promise.all([maker.done, taker.done]);
      const told = lab.steps.maker[0].result.folderNote; ok(told?.byThis === true && told.files.join() === 'report.md', 'M the thread of the command is told: ' + short(told));
    }
    {
      const cwd = lab.project('format');
      lab.plan.format = [lab.hold('format', 'format')];
      lab.plan.author = [{ call: ['file_read', { path: 'shared.txt' }], after: () => lab.there('format') }, { call: ['file_write', { path: 'shared.txt', content: 'line 1\nof the author\n' }] },
        { call: ['file_write', { path: 'shared.txt', content: 'line 1\nof the author, longer\n' }], after: () => lab.there('format-go') && lab.steps.format[0].answeredAt }, { call: ['file_read', { path: 'shared.txt' }] }];
      const format = lab.turn(cwd, 'format', 'formats'), author = lab.turn(cwd, 'author', 'writes a text');
      await lab.until('the text is stored', () => lab.steps.author?.[1]?.answeredAt); ok(lab.steps.author[1].result.ok === true && !lab.steps.format[0].answeredAt, 'O stored while the formatter runs');
      lab.raise('format-go'); await lab.answered('author'); await Promise.all([format.done, author.done]);
      const [, , again, read] = lab.steps.author, told = lab.steps.format[0].result.folderNote;
      ok(told?.byThis === true && told.files.join() === 'shared.txt', 'O the thread of the command is told: ' + short(told));
      ok(again.result.code === 'workspace_file_changed', 'O the author is refused: ' + short(again.result));
      const lines = ((await lab.api(`/api/sessions/${author.id}?view=transcript`)).session?.messages || []).filter(message => message.folderNote);
      ok(lines.length === 1 && lines[0].folderNote.byThis === false && lines[0].folderNote.files.join() === 'shared.txt', 'O and has one line about it in its conversation: ' + short(lines));
      ok(author.asked().filter(text => /shared\.txt: stored in this conversation/.test(text)).length === 1, 'O and its model reads that once');
      ok(/by the command/.test(read.result.content || '') && lab.read(cwd, 'shared.txt') === 'line 1\nby the command\n', 'O and reads what is there now');
    }
    {
      const config = await lab.api('/api/config', { filesPastCommandsV1: false }); ok(config.status === 200, 'X the setting is saved');
      const cwd = lab.project('off');
      lab.plan.long = [lab.hold('long')]; lab.plan.late = [{ call: ['file_write', { path: 'late.txt', content: 'x' }], after: () => lab.there('long') }];
      const long = lab.turn(cwd, 'long', 'long'), late = lab.turn(cwd, 'late', 'late'); await lab.until('it asks', () => lab.steps.late?.[0]); await lab.wait(7000);
      ok(!fs.existsSync(path.join(cwd, 'late.txt')) && !lab.steps.late[0].answeredAt, 'X seven seconds later the file is not stored');
      lab.raise('long-go'); await Promise.all([long.done, late.done]); ok(lab.steps.late[0].result.ok === true, 'X it is stored when the command has ended');
    }
    ok(!lab.errors.length && !lab.fake.errors.length, 'the script of the model ran through: ' + [...lab.errors, ...lab.fake.errors.map(error => error.message)].join('; '));
  } finally { await lab.close(); }
}
main().catch(error => t.fail('fatal: ' + (error && error.stack || error))).finally(() => t.done({ exit: true }));
