// node remote-check.js <repo> <branch pattern…>: which local branches are not the same on GitHub. Reads only.
const cp = require('child_process');
const [, , repo, ...patterns] = process.argv;
const git = (...a) => cp.execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8', maxBuffer: 1e8 }).trim();
const list = t => new Map(t.split('\n').filter(Boolean).map(l => { const [sha, ref] = l.split(/\s+/); return [ref, sha]; }));
const local = list(git('for-each-ref', '--format=%(objectname) %(refname)', ...patterns.map(p => 'refs/heads/' + p)));
const remote = list(git('ls-remote', 'origin', 'refs/heads/*'));
const inside = (sha, ref) => { try { cp.execFileSync('git', ['-C', repo, 'merge-base', '--is-ancestor', sha, ref], { stdio: 'ignore' }); return true; } catch { return false; } };
const lines = (process.env.LINES_OF || 'int/3.3,int/3.4').split(',');
let same = 0;
for (const [ref, sha] of local) {
  if (remote.get(ref) === sha) { same++; continue; }
  const where = lines.find(l => inside(sha, l));
  console.log(ref.slice(11), sha.slice(0, 9), where ? 'in ' + where : 'OPEN', remote.has(ref) ? 'remote older ' + remote.get(ref).slice(0, 9) : 'not on GitHub');
}
console.log(same, 'of', local.size, 'are the same on GitHub');
