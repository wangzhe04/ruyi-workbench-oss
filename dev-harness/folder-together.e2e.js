'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E: two threads, or two helpers, in one folder (plan 171, slices 1 and 2). Real service, scripted model.
//   L  While one thread runs a command, a command of another one that only looks is answered at once, and it does not write the index of git.
//      Before: it waited 15 seconds and was refused.
//   N  Who has to wait is told the title of the thread and what it runs, no internal number.
//   H  Helpers in a folder without Git: a look is answered beside the command of another helper as well.
// Whether the other command still runs is decided by a flag that this test raises, not by the clock.
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { openLab } = require('./lib/one-folder-lab');
const t = createRunner('FOLDER TOGETHER');
const { ok } = t;

async function main() {
  if (process.platform !== 'win32') { console.log('SKIP the commands are PowerShell: Windows only'); return; }
  // In its first five seconds a command lets nobody past (slices 3 and 3b). Here it stays like that, so that somebody has to wait however slow the computer is.
  const lab = await openLab({ env: { WCW_COMMAND_OPENS_MS: '0' } });
  try {
    {
      const cwd = lab.project('look', { git: true }), index = path.join(cwd, '.git', 'index');
      fs.writeFileSync(path.join(cwd, 'b.txt'), 'new\n');
      const past = new Date(Date.now() - 3600000); fs.utimesSync(path.join(cwd, 'a.txt'), past, past);   // same text, other time: git status would write the index again
      const before = fs.statSync(index, { bigint: true }).mtimeNs, looks = ['git status --short', 'git log -1 --oneline; git diff --stat', 'Get-Content a.txt -TotalCount 1'];
      lab.plan.holder = [lab.hold('holder')];
      lab.plan.looker = looks.map((command, i) => ({ call: ['powershell_run', { command }], ...(i ? {} : { after: () => lab.there('holder') }) }));
      const holder = lab.turn(cwd, 'holder', '导出报表'), looker = lab.turn(cwd, 'looker', 'looks around');
      const steps = await lab.answered('looker');
      ok(!lab.steps.holder[0].answeredAt && !lab.there('holder-go'), 'L the command of the other thread still runs');
      steps.forEach((step, i) => ok(step.result.ok === true && step.result.code === 0, `L answered meanwhile: ${looks[i]} (${step.answeredAt - step.askedAt} ms) ` + (step.result.ok ? '' : JSON.stringify(step.result).slice(0, 300))));
      ok(/\?\? b\.txt/.test(steps[0].result.stdout) && !/a\.txt/.test(steps[0].result.stdout) && /start/.test(steps[1].result.stdout) && steps[2].result.stdout.trim() === 'a', 'L and the answers are right');
      ok(fs.statSync(index, { bigint: true }).mtimeNs === before, 'L git status did not write the index');
      await looker.done;
      ok(looker.events.every(event => event.type !== 'agent_resource'), 'L nobody was told to wait');

      lab.plan.editor = [{ call: ['file_edit', { path: 'a.txt', oldText: 'a', newText: 'b' }] }];
      const editor = lab.turn(cwd, 'editor', 'edits');
      const row = await lab.until('the edit waits', () => editor.events.find(event => event.type === 'agent_resource' && event.state === 'waiting'));
      ok(row.holder?.title === '导出报表' && row.holder.sessionId === holder.id && row.holder.does === 'command' && row.holder.command === 'node hold.js', 'N the thread by its title and the command in words: ' + JSON.stringify(row.holder));
      lab.raise('holder-go'); await Promise.all([holder.done, editor.done]);
      ok(lab.steps.editor[0].result.ok === true && lab.read(cwd, 'a.txt') === 'b\n', 'N then the edit is done');
    }
    {
      const cwd = lab.project('plain');
      lab.plan.build = [lab.hold('build')];
      lab.plan.look = [{ call: ['powershell_run', { command: 'Get-ChildItem -Name' }], after: () => lab.there('build') }];
      const crew = lab.crew(cwd, ['build', 'look']), [step] = await lab.answered('look');
      ok(!lab.steps.build[0].answeredAt && step.result.ok === true && /hold\.js/.test(step.result.stdout), 'H a helper looks while another helper runs a command: ' + JSON.stringify(step.result).slice(0, 200));
      lab.raise('build-go'); await crew.done;
      ok(lab.steps.build[0].result?.ok === true, 'H the command ends as usual');
    }
    ok(!lab.errors.length && !lab.fake.errors.length, 'the script of the model ran through: ' + [...lab.errors, ...lab.fake.errors.map(error => error.message)].join('; '));
  } finally { await lab.close(); }
}
main().catch(error => t.fail('fatal: ' + (error && error.stack || error))).finally(() => t.done({ exit: true }));
