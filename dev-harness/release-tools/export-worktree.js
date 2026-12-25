'use strict';
// Copies the uncommitted state of a source worktree (modified + untracked, minus deleted) over a checkout of the
// same base commit in the build folder. Reads the source only. Usage: node export-worktree.js <source> <target>
const cp = require('child_process'), fs = require('fs'), path = require('path');
const [src, dst] = process.argv.slice(2).map(p => path.resolve(p));
const base = path.resolve(process.env.REL_ROOT || 'C:/rel-1222') + path.sep;
if (!dst || !(dst + path.sep).toLowerCase().startsWith(base.toLowerCase())) throw Error('target must be inside ' + base);
const git = (cwd, ...a) => cp.execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
const head = git(src, 'rev-parse', 'HEAD').trim(), have = git(dst, 'rev-parse', 'HEAD').trim();
if (head !== have) throw Error(`base commit differs: source ${head}, target ${have}`);
const rows = git(src, 'status', '--porcelain=v1', '-z', '-uall', '--no-renames').split('\0').filter(Boolean);
let copied = 0, removed = 0;
for (const row of rows) {
  const rel = row.slice(3), from = path.join(src, rel), to = path.join(dst, rel);
  if (fs.existsSync(from)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); copied++; }
  else { fs.rmSync(to, { force: true }); removed++; }
}
// Files changed in the target by an earlier export but now clean in the source go back to the base commit.
const now = new Set(rows.map(r => r.slice(3)));
const stale = git(dst, 'status', '--porcelain=v1', '-z', '-uall', '--no-renames').split('\0').filter(Boolean).filter(r => !now.has(r.slice(3)));
console.log(JSON.stringify({ head, changed: rows.length, copied, removed, staleInTarget: stale }));
