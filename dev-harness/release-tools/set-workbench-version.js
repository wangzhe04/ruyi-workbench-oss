'use strict';
// Sets the workbench version in every place the build and the static tests read, rebuilds server.js and facts.json.
//   node set-workbench-version.js <repo root> <version>
// Prints the documents that still name the old version; those need words, not a replacement.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const root = path.resolve(process.argv[2] || ''), next = process.argv[3] || '';
if (!/^\d+\.\d+\.\d+(?:-(?:rc|preview)\.\d+)?$/.test(next)) throw Error('usage: set-workbench-version.js <repo> <version>');
if (/ruyi-workbench-oss$/i.test(root)) throw Error('refusing to edit the owner\'s main checkout');
const wb = path.join(root, 'ruyi-workbench');
const old = JSON.parse(fs.readFileSync(path.join(wb, 'package.json'), 'utf8')).version;
const swap = (file, before, after, times) => {
  const full = path.join(wb, file), text = fs.readFileSync(full, 'utf8'), count = text.split(before).length - 1;
  if (count !== times) throw Error(`${file}: expected ${times} of ${before}, found ${count}`);
  fs.writeFileSync(full, text.split(before).join(after));
};
if (old !== next) {
  swap('package.json', `"version": "${old}"`, `"version": "${next}"`, 1);
  // Only the two fields of the workbench itself: a dependency can have the same number.
  const lockFile = path.join(wb, 'package-lock.json'), lockText = fs.readFileSync(lockFile, 'utf8'), lock = JSON.parse(lockText);
  if (lock.version !== old || lock.packages[''].version !== old) throw Error('package-lock.json does not say ' + old);
  lock.version = next; lock.packages[''].version = next;
  const made = JSON.stringify(lock, null, 2) + '\n', eol = lockText.includes('\r\n') ? made.replace(/\n/g, '\r\n') : made;
  if (eol.split('\n').length !== lockText.split('\n').length) throw Error('package-lock.json would be laid out in another way');
  fs.writeFileSync(lockFile, eol);
  swap('app/src/00-boot.js', `const VERSION = '${old}';`, `const VERSION = '${next}';`, 1);
}
const run = (...args) => cp.execFileSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
run('ruyi-workbench/app/build.js');
run('dev-harness/facts-generate.js');
console.log(`version ${old} -> ${next}`);
const left = cp.spawnSync('git', ['grep', '-n', '-F', old, '--', '.', ':!docs/optimization-plan/evidence', ':!docs/release-notes', ':!docs/archive'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
console.log('still naming ' + old + ':\n' + left.stdout.split('\n').map(l => l.slice(0, 140)).join('\n'));
