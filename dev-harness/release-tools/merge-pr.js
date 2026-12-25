// Merges one pull request with a merge commit, only when its head is the expected commit and every required check is green.
//   node merge-pr.js <owner/repo> <number> <head sha> [required check names, comma separated]
// The credential is the one `git push` uses. It is neither printed nor stored.
const { execFileSync } = require('child_process'), https = require('https');
const [repo, number, head, checks = ''] = process.argv.slice(2);
const token = /^password=(.*)$/m.exec(execFileSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', timeout: 60000 }))[1];
const call = (method, path, body) => new Promise((resolve, reject) => { const raw = body ? JSON.stringify(body) : '';
  const req = https.request({ host: 'api.github.com', path: `/repos/${repo}` + path, method, headers: { 'User-Agent': 'ruyi-release', Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, ...(raw ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(raw) } : {}) } },
    res => { let s = ''; res.on('data', d => { s += d; }); res.on('end', () => resolve({ status: res.statusCode, json: s ? JSON.parse(s) : {} })); }); req.on('error', reject); req.end(raw); });
(async () => {
  const pr = (await call('GET', '/pulls/' + number)).json;
  if (pr.state !== 'open') throw Error('not open: ' + pr.state);
  if (pr.head.sha !== head) throw Error('head is ' + pr.head.sha);
  const required = checks.split(',').filter(Boolean);
  if (required.length) {
    const runs = (await call('GET', `/commits/${head}/check-runs?per_page=100`)).json.check_runs || [];
    for (const name of required) { const mine = runs.filter(r => r.name === name); if (!mine.length || !mine.every(r => r.conclusion === 'success')) throw Error('check not green: ' + name + ' ' + mine.map(r => r.conclusion || r.status)); }
  }
  const done = await call('PUT', `/pulls/${number}/merge`, { merge_method: process.env.MERGE_METHOD || 'merge', sha: head, ...(process.env.MERGE_TITLE ? { commit_title: process.env.MERGE_TITLE, commit_message: process.env.MERGE_BODY || '' } : {}) });
  console.log(done.status, done.json.sha || done.json.message);
  if (done.status !== 200) process.exitCode = 1;
})().catch(e => { console.log('refused:', e.message); process.exitCode = 1; });
