'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

if (process.argv.length !== 4) throw Error('Usage: node verify.cjs <repository> <extracted-Slim>');
const [repo, pkg] = process.argv.slice(2).map(dir => fs.realpathSync(dir));
const hashes = new Map();
function sha(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
function checkedFile(root, relative, expected) {
  const target = fs.realpathSync(path.resolve(root, relative));
  const inside = path.relative(root, target);
  assert(inside && !inside.startsWith('..' + path.sep) && inside !== '..' && !path.isAbsolute(inside), relative);
  if (!hashes.has(target)) hashes.set(target, sha(fs.readFileSync(target)));
  assert.equal(hashes.get(target), expected, relative);
}
function read(relative) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, relative), 'utf8'));
}
function checkReferences(value) {
  if (!value || typeof value !== 'object') return;
  if ('path' in value && 'sha256' in value) checkedFile(__dirname, value.path, value.sha256);
  for (const child of Object.values(value)) checkReferences(child);
}
function checkGit(commit, file, digest) {
  const bytes = execFileSync('git', ['show', commit + ':' + file], { cwd: repo });
  assert.equal(sha(bytes), digest, file);
}

const summary = read('summary.json');
checkReferences(summary);
checkedFile(pkg, 'Ruyi.exe', summary.package.exeSha256);
checkedFile(pkg, 'app/server.js', summary.package.serverSha256);
checkedFile(pkg, 'resources/gemma2/portable-lock.json', summary.package.portableGemmaLockSha256);
const cli = read(summary.managedMainCLI.bindings.path);
checkedFile(pkg, 'runtime/node/node.exe', cli.nodeSha256);
checkedFile(pkg, 'app/server.js', cli.serverSha256);
checkGit(summary.productSourceCommit, 'dev-harness/internal-mcp-cli-lifecycle.e2e.js', cli.fixtureSha256);

for (const row of summary.sourceChecks) {
  const run = read(row.command.path);
  checkedFile(__dirname, run.log, run.logSha256);
  for (const [source, digest] of Object.entries(run.sourceHashes)) checkGit(run.commit, source, digest);
}
for (const row of summary.trials) {
  const run = read(row.command.path);
  const obs = read(row.receipt.path);
  checkedFile(__dirname, path.join(path.dirname(row.command.path), run.log), run.logSha256);
  checkedFile(__dirname, row.probe.path, run.packageProbeSha256);
  checkGit(summary.productSourceCommit, run.sourceFixture, run.fixtureSha256);
  checkedFile(pkg, 'Ruyi.exe', obs.executableSha256);
  checkedFile(pkg, 'app/server.js', obs.serverSha256);
  checkedFile(pkg, 'resources/gemma2/portable-lock.json', obs.portableLockSha256);
  if (obs.fixedFixtureSha256) checkedFile(__dirname, summary.fixedNaturalQuestions.fixture.path, obs.fixedFixtureSha256);
}
checkedFile(__dirname, 'budget-diagnostic/meaning-fixtures.json', summary.fixedNaturalQuestions.fixture.sha256);
console.log('Verified ' + summary.trials.length + ' package trials, ' + summary.sourceChecks.length +
  ' source checks, both managed CLI receipts and ' + hashes.size + ' distinct evidence/package files.');
