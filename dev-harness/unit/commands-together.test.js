'use strict';
// Commands of several threads in one folder at the same time (plan 171, slice 3b). After its first seconds a command lets others begin beside it,
// except Git, installing and building; what changed while two ran is marked for both and not offered for undo.
// Through the real toolCall, scripts of node as commands, no service and no model. Which command is of which kind: command-kinds.test.js.
// Helpers of one thread, a stop in the middle, files of a third thread: commands-together-ends.test.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lab = require('../lib/folder-turns').openFolderTurns({ waits: 3000, opens: 250, more: ['acquireResourceLease'] }), { I, folder, raise, until, turn, there, write } = lab;
after(() => { assert.equal(I.resourceLeases.size, 0); assert.equal(I.__eval('typeof waitingAlone === "undefined" ? { size: 0 } : waitingAlone').size, 0); assert.equal(I.__eval('workspaceAttributionOwners').size, 0); lab.close(); });
const sleep = ms => new Promise(go => setTimeout(go, ms));
const begins = async (who, name, then = '', options) => { const running = who.command(name, then, options); running.catch(() => {}); await until(name + ' runs', () => there(name)); return { ended: running, finish: () => { raise(name + '-go'); return running; } }; };
const open = group => until(group + ' is open', () => [...I.resourceLeases.values()].some(lease => lease.group.startsWith(group) && lease.resources.some(spec => spec.open)));
const rows = summary => summary.filesChanged.map(row => [path.basename(row.path), row.revertible, row.unsure === true]).sort();
const beside = result => result.folderNote && [result.folderNote.beside, result.folderNote.files.slice().sort()];

test('a second command begins beside the first; what changed while both ran is marked for both, the rest belongs to one', async () => {
  const cwd = folder('two'); let first, second;
  await turn('sess_one', cwd, a => turn('sess_two', cwd, async b => {
    const one = await begins(a, 'one'); write(cwd, 'early.js', 'of one');
    await open('turn:sess_one'); await sleep(60);
    const two = await begins(b, 'two'); assert.equal(there('one-go'), false, 'the first one still runs'); await sleep(60); write(cwd, 'mixed.js', 'of either');
    const said = await two.finish(); assert.deepEqual(beside(said), [true, ['mixed.js']]); assert.match(said.folderNote.say, /mixed\.js: changed by this command or by the other one/); assert.doesNotMatch(said.folderNote.say, /sess_|two[\\/]/);
    await sleep(60); write(cwd, 'late.js', 'of one');
    assert.deepEqual(beside(await one.finish()), [true, ['mixed.js']]);
    first = await a.sum(); second = await b.sum();
  }));
  assert.deepEqual(rows(first), [['early.js', false, false], ['late.js', false, false], ['mixed.js', false, true]]); assert.deepEqual(rows(second), [['mixed.js', false, true]]);
  assert.deepEqual([first.withheld, second.withheld], ['shared_folder', 'shared_folder']);
  for (const id of ['sess_one', 'sess_two']) assert.equal((await I.journalRollback(id, 1)).reverted.length, 0, id); assert.deepEqual(fs.readdirSync(cwd).sort(), ['early.js', 'late.js', 'mixed.js']);
});

test('a third and a fourth one: each lets others begin after its own first seconds, and hears of the others', async () => {
  const cwd = folder('four'), names = ['w1', 'w2', 'w3', 'w4'];
  const inside = async (n, whos) => {
    if (n < names.length) return turn('sess_' + names[n], cwd, who => inside(n + 1, [...whos, who]));
    const running = []; for (const [i, who] of whos.entries()) { if (i) await open('turn:sess_' + names[i - 1]); running.push(await begins(who, names[i])); }
    assert.equal(I.resourceLeases.size, 4); assert.equal(names.some(name => there(name + '-go')), false, 'all four at once');
    await sleep(40); write(cwd, 'x.js', 'x'); for (const one of running) assert.deepEqual(beside(await one.finish()), [true, ['x.js']]);
  };
  await inside(0, []);
});

test('Git, installing, building, what cannot be read, and work on a whole folder never begin beside a command, nor does anything begin beside them', async () => {
  const cwd = folder('kinds'); write(cwd, 'package.json', JSON.stringify({ scripts: { test: 'node --test', build: 'tsc -p .' } })); write(cwd, 'pack.ps1', 'npm test\ngit tag v1\n'); write(cwd, 'check.ps1', 'node --test\n'); write(cwd, 'one.txt', '1');
  const infer = (name, input, bridge) => I.inferToolResources(name, input, bridge, cwd, 'exec'), shell = command => infer('powershell_run', { command });
  const now = specs => I.acquireResourceLease('turn:sess_asks:1', specs, null, null, null, null, { yieldOnBusy: true }).then(token => { I.releaseResourceLease(token); return true; }, error => error.code === 'resource_busy' ? false : Promise.reject(error));
  const may = [shell('node --test'), shell('npm test'), shell('.\\check.ps1'), infer('script_run', { language: 'python', code: 'print(1)' }), infer('script_run', { code: 'node x.js' }), infer('shell_start', { command: 'npm test' }), infer('tool_invoke_exec', { name: 'powershell_run', arguments: { command: 'npm test' } })];
  const mayNot = [shell('git add -A; git commit -m x'), shell('npm install'), shell('npm run build'), shell('dotnet build'), shell('.\\pack.ps1'), shell('.\\gone.ps1'), shell('& $tool'), infer('script_run', { language: 'python', code: "import subprocess\nsubprocess.run(['git', 'pull'])" }), infer('shell_start', { command: 'npm run build' }), infer('shell_start', {}), infer('shell_send', { shellId: 's', input: 'node --test' }),
    infer('git_commit', { message: 'x' }), infer('git_commit', { message: 'x', paths: ['one.txt'] }), infer('file_delete', { path: 'sub', recursive: true }), infer('archive_unzip', { src: 'a.zip', destDir: 'out' }), infer('third__mutate', {}, { serverId: 'third', toolName: 'mutate' }), infer('acc__run_command', { command: 'node --test' }, { serverId: 'ai-computer-control', toolName: 'run_command' })];
  const holding = async (specs, look) => { const token = await I.acquireToolResourceLease('turn:sess_holds:1', specs, null, null, {}, undefined, true), past = await I.__eval('letFilesPast')(token, true); try { await look(past); } finally { await past?.close(); I.releaseResourceLease(token); } };
  await holding(shell('node --test'), async () => {
    for (const specs of may) assert.equal(await now(specs), false, 'in the first seconds nobody: ' + specs[0].label);
    await open('turn:sess_holds'); for (const [i, specs] of may.entries()) assert.equal(await now(specs), true, 'may ' + i); for (const [i, specs] of mayNot.entries()) assert.equal(await now(specs), false, 'may not ' + i);
  });
  for (const text of ['npm run build', 'git gc', 'npm ci', '.\\gone.ps1']) await holding(shell(text), async () => { await open('turn:sess_holds'); for (const [i, specs] of may.entries()) assert.equal(await now(specs), false, text + ' ' + i); assert.equal(await now(infer('file_write', { path: 'one.txt', content: 'x' })), true, 'a file by its name as before'); });
});

test('somebody who needs the folder alone gets it: no further command begins beside the running one while he waits', async () => {
  const cwd = folder('alone'), order = [], ask = (id, command) => I.acquireToolResourceLease('turn:' + id + ':1', I.inferToolResources('powershell_run', { command }, null, cwd, 'exec'), null, null, {}, undefined, true).then(token => { order.push(id); return token; });
  const held = await ask('sess_tests', 'node --test'), past = await I.__eval('letFilesPast')(held, true); await open('turn:sess_tests');
  const commit = ask('sess_commits', 'git commit -am x'); await sleep(60); const later = ask('sess_later', 'node --test'); await sleep(400); assert.deepEqual(order, ['sess_tests']);
  await past.close(); I.releaseResourceLease(held); const [one, two] = [commit, later].map(asked => asked.then(token => sleep(30).then(() => I.releaseResourceLease(token)))); await Promise.all([one, two]); assert.deepEqual(order, ['sess_tests', 'sess_commits', 'sess_later']);
  assert.equal(I.__eval('typeof waitingAlone === "undefined" ? { size: 0 } : waitingAlone').size, 0, 'and it is forgotten when he has it');
});

test('with the setting off a second command waits for the end of the first', async () => {
  const cwd = folder('off');
  await turn('sess_off', cwd, a => turn('sess_waits', cwd, async b => {
    const one = await begins(a, 'off-one'), asked = b.command('off-two', ''); await sleep(700); assert.equal(there('off-two'), false); await one.finish(); await until('it begins', () => there('off-two')); raise('off-two-go'); assert.equal((await asked).folderNote, undefined);
  }), { settings: { filesPastCommandsV1: false } });
});
