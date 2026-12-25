// Opens one pull request with the credential that `git push` uses. The credential is neither printed nor stored.
const { execFileSync } = require('child_process'), fs = require('fs'), https = require('https');
const [repo, head, base, title, bodyFile] = process.argv.slice(2);
const token = /^password=(.*)$/m.exec(execFileSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', timeout: 60000 }))[1];
const call = (method, path, body) => new Promise((resolve, reject) => {
  const raw = body ? JSON.stringify(body) : '';
  const req = https.request({ host: 'api.github.com', path, method, headers: { 'User-Agent': 'ruyi-release', Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, ...(raw ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(raw) } : {}) } }, res => { let t = ''; res.on('data', c => { t += c; }); res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(t || 'null') })); });
  req.on('error', reject); req.end(raw);
});
(async () => {
  const open = await call('GET', `/repos/${repo}/pulls?state=open&head=${repo.split('/')[0]}:${encodeURIComponent(head)}&base=${base}`);
  if (open.json.length) return console.log('already open', open.json[0].html_url);
  const made = await call('POST', `/repos/${repo}/pulls`, { title, head, base, body: fs.readFileSync(bodyFile, 'utf8') });
  console.log(made.status, made.json.html_url || made.json.message, made.json.errors ? JSON.stringify(made.json.errors) : '');
})().catch(error => { console.log('failed', error.message); process.exitCode = 1; });
