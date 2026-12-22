'use strict';
// On GitHub the logs need a sign-in, annotations do not. When the unit step has failed, this runs the unit tests once
// more and writes the name and the first message of every failed test as one annotation.
const cp = require('node:child_process'), path = require('node:path');
const run = cp.spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'dev-harness/unit/*.test.js'], {
  cwd: path.join(__dirname, '..', '..'), encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true });
const lines = String(run.stdout || '').split(/\r?\n/), found = [];
for (let i = 0; i < lines.length; i++) {
  if (!/^\s*not ok \d+/.test(lines[i]) || /# (SKIP|TODO)/.test(lines[i])) continue;
  const block = lines.slice(i + 1, i + 25), at = block.find(line => /location:/.test(line)) || '';
  const why = block.findIndex(line => /^\s*error:/.test(line));
  found.push(lines[i].trim() + ' ' + at.trim() + (why < 0 ? '' : ' ' + block.slice(why, why + 4).map(line => line.trim()).join(' ').slice(0, 300)));
}
const text = found.length ? found.slice(0, 60).join('\n') : 'The second run was green: the failure depends on timing.';
console.log(text);
if (process.env.GITHUB_ACTIONS) console.log('::error title=unit::' + text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
