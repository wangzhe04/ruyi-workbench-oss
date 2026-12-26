'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E: commands of several threads in one folder, and what can be undone there (plan 171, slices 3b and 4). Real service, scripted model.
//   B  A second command, a test, begins while the first one still runs, without one refusal. Before: it waited for its end.
//   F  A file that changed while both ran is marked in both threads, not offered for undo, and both cards say why.
//   K  A build that is hidden in a script, an installation and Git still wait.
//   G  Two threads that add and commit at the same time: every commit holds the files of its own thread only.
//   U  Beside a thread that only reads, the change of a command can be taken back; beside one that stores by name as well, its file is left alone.
//   X  With the setting off the second command waits as before.
// Whether a command still runs is decided by a flag that this test raises, not by the clock.
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { openLab } = require('./lib/one-folder-lab');
const t = createRunner('COMMANDS TOGETHER');
const { ok } = t;
const short = value => JSON.stringify(value ?? null).slice(0, 300);
const TASK = mark => 'Change the source code in a.js and run the tests. MARK ' + mark;   // work on code: the turn begins with a picture of the folder
const summaryOf = turn => turn.events.find(event => event.type === 'turn_summary') || {};
const rows = turn => (summaryOf(turn).filesChanged || []).map(row => [path.basename(row.path), row.revertible, row.unsure === true]).sort();

async function main() {
  if (process.platform !== 'win32') { console.log('SKIP the commands are PowerShell: Windows only'); return; }
  const lab = await openLab({ config: { stewardMaxParallelThreads: 20 } });
  try {
    {
      const cwd = lab.project('beside', { files: { 'a.js': 'old\n', 'package.json': JSON.stringify({ scripts: { test: 'node hold.js', build: 'tsc -p .' } }), 'pack.ps1': 'npm run build\n' } });
      lab.plan.first = [lab.hold('first')];
      lab.plan.second = [{ call: ['powershell_run', { command: `npm.cmd test -- '${lab.flag('second')}' '${lab.flag('second-go')}'`, timeoutMs: 300000 }], after: () => lab.there('first') }];
      const first = lab.turn(cwd, 'first', 'runs first', TASK('first')), second = lab.turn(cwd, 'second', 'runs beside it', TASK('second'));
      await lab.until('the second command runs', () => lab.there('second')); const began = Date.now() - lab.steps.second[0].askedAt;
      ok(!lab.steps.first[0].answeredAt && !lab.there('first-go'), `B the test began beside the first command, after ${began} ms`);
      ok(second.events.every(event => event.type !== 'tool_result' || !/resource_busy/.test(JSON.stringify(event))), 'B without one refusal');
      lab.plan.waits = [{ call: ['powershell_run', { command: '.\\pack.ps1' }] }]; lab.plan.waits2 = [{ call: ['powershell_run', { command: 'npm install --offline --ignore-scripts' }] }]; lab.plan.waits3 = [{ call: ['powershell_run', { command: 'git --version | Out-String' }] }];
      const waiting = ['waits', 'waits2', 'waits3'].map(mark => lab.turn(cwd, mark, mark)); await lab.until('all three wait', () => waiting.every(turn => turn.events.some(event => event.type === 'agent_resource' && event.state === 'waiting')));
      fs.writeFileSync(path.join(cwd, 'a.js'), 'by one of the two\n'); await lab.wait(100);
      ok(['waits', 'waits2', 'waits3'].every(mark => !lab.steps[mark][0].answeredAt), 'K a build in a script, an installation and Git wait');
      lab.raise('second-go'); await lab.until('the second one ends', () => lab.steps.second[0].answeredAt); lab.raise('first-go'); await Promise.all([first.done, second.done]);
      for (const [name, turn] of [['first', first], ['second', second]]) {
        ok(rows(turn).some(row => row[0] === 'a.js' && row[1] === false && row[2] === true), `F marked in the thread of the ${name} command: ` + short(rows(turn)));
        ok(summaryOf(turn).withheld === 'shared_folder', `F and the card of the ${name} says why`); ok(lab.steps[name][0].result.folderNote?.beside === true, 'F and the result of the command: ' + short(lab.steps[name][0].result.folderNote));
      }
      await Promise.all(waiting.map(turn => turn.done));
    }
    {
      const cwd = lab.project('commits', { git: true }), rounds = 4;
      for (const who of ['ann', 'ben']) lab.plan[who] = Array.from({ length: rounds }, (_, i) => [{ call: ['file_write', { path: `${who}-${i}.txt`, content: who }] }, { call: ['powershell_run', { command: `git add ${who}-${i}.txt; git commit -q -m '${who} ${i}'` }] }]).flat();
      const turns = ['ann', 'ben'].map(who => lab.turn(cwd, who, who)); await Promise.all(turns.map(turn => turn.done));
      const commits = lab.git(cwd, 'log', '--format=%x00%s', '--name-only').split('\0').map(text => text.trim().split(/\r?\n/).filter(Boolean)).filter(lines => /^(ann|ben) /.test(lines[0] || ''));
      ok(commits.length === rounds * 2, `G all ${rounds * 2} commits are there: ` + commits.length); ok(commits.every(([title, ...files]) => files.length === 1 && files[0].startsWith(title.split(' ')[0])), 'G and none holds a file of the other thread: ' + short(commits));
    }
    {
      const cwd = lab.project('undo', { files: { 'a.js': 'old\n', 'c.js': 'old\n' } });
      lab.plan.reader = [{ call: ['file_read', { path: 'a.js' }] }, { call: ['file_read', { path: 'c.js' }], after: () => lab.there('read-more') }];
      lab.plan.changer = [{ call: ['powershell_run', { command: "Set-Content a.js 'new'" }], after: () => lab.steps.reader?.[0]?.answeredAt }];
      const reader = lab.turn(cwd, 'reader', 'only reads'), changer = lab.turn(cwd, 'changer', 'changes', TASK('changer')); await changer.done;
      ok(rows(changer).some(row => row[0] === 'a.js' && row[1] === true) && !summaryOf(changer).withheld, 'U beside a thread that only reads it is offered: ' + short(rows(changer)));
      const undone = await lab.api('/api/checkpoints/rollback', { sessionId: changer.id, turnSeq: summaryOf(changer).turnSeq }); ok(undone.ok === true && lab.read(cwd, 'a.js') === 'old\n', 'U and can be taken back: ' + short(undone));
      lab.plan.storer = [{ call: ['file_write', { path: 'c.js', content: 'of the other thread\n' }] }, { call: ['file_read', { path: 'c.js' }], after: () => lab.there('read-more') }];
      lab.plan.again = [{ call: ['powershell_run', { command: "Set-Content a.js 'new'" }], after: () => lab.steps.storer?.[0]?.answeredAt }];
      const again = lab.turn(cwd, 'again', 'changes again', TASK('again')); await lab.until('its turn has begun', () => again.events.some(event => event.type === 'session')); await lab.wait(1500);   // the picture of the folder is taken first
      const storer = lab.turn(cwd, 'storer', 'stores'); await again.done;
      ok(short(summaryOf(again).notOurs?.files) === '["c.js"]' && rows(again).length === 1 && rows(again)[0][1] === true, 'U the file of the other thread is named and not counted: ' + short(summaryOf(again)));
      const back = await lab.api('/api/checkpoints/rollback', { sessionId: again.id, turnSeq: summaryOf(again).turnSeq }); ok(back.ok === true && lab.read(cwd, 'a.js') === 'old\n' && lab.read(cwd, 'c.js') === 'of the other thread\n', 'U and an undo leaves it alone');
      lab.raise('read-more'); await Promise.all([reader.done, storer.done]);
    }
    {
      const config = await lab.api('/api/config', { filesPastCommandsV1: false }); ok(config.status === 200, 'X the setting is saved');
      const cwd = lab.project('off');
      lab.plan.long = [lab.hold('long')]; lab.plan.late = [{ ...lab.hold('late'), after: () => lab.there('long') }];
      const long = lab.turn(cwd, 'long', 'long'), late = lab.turn(cwd, 'late', 'late'); await lab.until('it asks', () => lab.steps.late?.[0]); await lab.wait(7000);
      ok(!lab.there('late') && !lab.steps.late[0].answeredAt, 'X seven seconds later the second command has not begun');
      lab.raise('late-go'); lab.raise('long-go'); await Promise.all([long.done, late.done]); ok(lab.steps.late[0].result.ok === true, 'X it runs when the first one has ended');
    }
    ok(!lab.errors.length && !lab.fake.errors.length, 'the script of the model ran through: ' + [...lab.errors, ...lab.fake.errors.map(error => error.message)].join('; '));
  } finally { await lab.close(); }
}
main().catch(error => t.fail('fatal: ' + (error && error.stack || error))).finally(() => t.done({ exit: true }));
