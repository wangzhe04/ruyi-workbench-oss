'use strict';
// Raw evidence left the main line in 3.2 (docs/optimization-plan/evidence/README.md): it had grown to 464 MB and every
// checkout paid for it. What stays is read by the release check, the program or the tests. The limit leaves room for the
// receipts of coming releases. If it is reached, put raw files into the attachments of a release and keep numbers here.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ROOT = path.resolve(__dirname, '../../docs'), MAX_FILES = 1360, MAX_MB = 63, MAX_ONE_MB = 4;
const files = [];
(function walk(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (/(^|[\\/])evidence[\\/]/.test(path.relative(ROOT, p))) files.push([p, fs.statSync(p).size]); } })(ROOT);
test('the evidence on the main line stays small', () => {
  const mb = files.reduce((sum, [, size]) => sum + size, 0) / 1e6;
  assert.ok(files.length > 100, 'the test looks at the right folder');
  assert.ok(files.length <= MAX_FILES, files.length + ' files, at most ' + MAX_FILES);
  assert.ok(mb <= MAX_MB, mb.toFixed(1) + ' MB, at most ' + MAX_MB);
});
test('no single new file is large', () => {
  const large = files.filter(([, size]) => size > MAX_ONE_MB * 1e6).map(([p, size]) => path.relative(ROOT, p) + ' ' + (size / 1e6).toFixed(1) + ' MB');
  assert.deepEqual(large, []);
});
