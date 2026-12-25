// Reads one GitHub API path with the credential of `git push` (5,000 calls an hour instead of 60). Never prints the credential.
const { execFileSync } = require('child_process'), https = require('https');
let token;
exports.get = path => new Promise((resolve, reject) => {
  token ??= /^password=(.*)$/m.exec(execFileSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', timeout: 60000 }))[1];
  https.get({ host: 'api.github.com', path, headers: { 'User-Agent': 'ruyi-release', Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token } }, res => {
    let s = ''; res.on('data', d => { s += d; }); res.on('end', () => res.statusCode < 300 ? resolve(JSON.parse(s)) : reject(Error(res.statusCode + ' ' + path))); }).on('error', reject);
});
if (require.main === module) (async () => {
  const [sha, repo = 'wangzhe04/ruyi-workbench-oss'] = process.argv.slice(2);
  const runs = (await exports.get(`/repos/${repo}/commits/${sha}/check-runs?per_page=100`)).check_runs;
  for (const r of runs.sort((a, b) => a.name.localeCompare(b.name))) {
    console.log((r.conclusion || r.status).padEnd(12), r.name, r.started_at?.slice(11, 16) || '', r.completed_at?.slice(11, 16) || '');
    if (r.conclusion !== 'failure') continue;
    const notes = await exports.get(`/repos/${repo}/check-runs/${r.id}/annotations?per_page=50`);
    for (const n of notes.filter(n => n.annotation_level === 'failure')) console.log('     ', (n.title || '') + ' | ' + n.message.replace(/\s+/g, ' ').slice(0, 420));
  }
})().catch(e => { console.log(e.message); process.exitCode = 1; });
