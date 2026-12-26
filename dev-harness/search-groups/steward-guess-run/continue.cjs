'use strict';
// Goes on with the paid run of steward-guess on any computer. From the root of the repository (needs git, tar and Node 24):
//
//   node dev-harness/search-groups/steward-guess-run/continue.cjs "<path of the key file>"
//   node dev-harness/search-groups/steward-guess-run/continue.cjs table        the verdict, when both readers have written their words here
//
// It makes a plain copy of the program the run began with (the run refuses any other), takes the state from this folder along, asks
// what has not been answered yet, and brings the new state back here. Commit it afterwards. It can be stopped with Ctrl+C and started
// again. The key is only read by steward-guess.cjs itself, never here.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const COMMIT = '1294e0870', CAPS = ['--yuan', '5', '--calls', '260'], STATE = ['frozen.json', 'ledger.json', 'replies.json'];
const [keyFile, ...more] = process.argv.slice(2), root = path.resolve(__dirname, '../../..'), place = path.join(os.tmpdir(), 'ruyi-steward-guess'), copy = path.join(place, 'program'), results = path.join(place, 'results');
if (!keyFile || /sk-/.test(keyFile)) { console.error('Give the path of the file with the key, not the key itself.'); process.exit(2); }
const say = (command, given, options) => { const done = cp.spawnSync(command, given, { stdio: 'inherit', windowsHide: true, ...options }); if (done.error) throw done.error; return done.status; };
if (!fs.existsSync(path.join(copy, 'ruyi-workbench/app/server.js'))) {
  fs.mkdirSync(copy, { recursive: true }); const file = path.join(place, 'program.tar');
  if (say('git', ['-C', root, 'archive', '-o', file, COMMIT]) || say(process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe') : 'tar', ['-xf', file, '-C', copy])) throw Error('the copy of the program could not be made'); fs.rmSync(file);
}
fs.mkdirSync(results, { recursive: true }); const answers = folder => { try { return JSON.parse(fs.readFileSync(path.join(folder, 'replies.json'), 'utf8')).length; } catch { return 0; } };
// The state that knows more counts: this folder, or what an interrupted start has left.
if (answers(results) < answers(__dirname)) for (const name of STATE) fs.copyFileSync(path.join(__dirname, name), path.join(results, name));
if (keyFile === 'table') {
  for (const name of ['reader-1.json', 'reader-2.json']) if (fs.existsSync(path.join(__dirname, name))) fs.copyFileSync(path.join(__dirname, name), path.join(results, name));
  process.exit(say(process.execPath, ['dev-harness/search-groups/steward-guess.cjs', 'table', results], { cwd: copy }));
}
const status = say(process.execPath, ['dev-harness/search-groups/steward-guess.cjs', 'run', path.resolve(keyFile), results, ...CAPS, ...more], { cwd: copy });
for (const name of [...STATE, 'to-read.md']) if (fs.existsSync(path.join(results, name))) fs.copyFileSync(path.join(results, name), path.join(__dirname, name));
console.log(`\nState brought back to ${path.relative(root, __dirname)}: ${answers(__dirname)} rows. Commit it.`); process.exitCode = status || 0;
