'use strict';
// On GitHub the logs need a sign-in, annotations do not. This reads the TAP file that the failed unit step wrote beside
// its normal output, and puts the name and the first message of every failed test into one annotation. It runs no test
// itself: a second run took as long as the first and once hung for an hour.
const fs = require('node:fs');
let tap = '';
try { tap = fs.readFileSync(process.argv[2] || 'unit.tap', 'utf8'); } catch { /* the step ended before a test started */ }
const lines = tap.split(/\r?\n/), found = [];
for (let i = 0; i < lines.length; i++) {
  if (/UNIT FILE DOES NOT END/.test(lines[i])) found.unshift(lines[i].replace(/^#\s*/, '').trim());   // lib/unit-watchdog.cjs
  if (!/^\s*not ok \d+/.test(lines[i]) || /# (SKIP|TODO)/.test(lines[i])) continue;
  const block = lines.slice(i + 1, i + 25), at = block.find(line => /location:/.test(line)) || '';
  const why = block.findIndex(line => /^\s*error:/.test(line));
  found.push(lines[i].trim() + ' ' + at.trim() + (why < 0 ? '' : ' ' + block.slice(why, why + 4).map(line => line.trim()).join(' ').slice(0, 300)));
}
const text = found.length ? found.slice(0, 60).join('\n') : tap ? 'No failed test in the report: the run was cut off, or a file ended early.' : 'The unit step left no report.';
console.log(text);
if (process.env.GITHUB_ACTIONS) console.log('::error title=unit::' + text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'));
