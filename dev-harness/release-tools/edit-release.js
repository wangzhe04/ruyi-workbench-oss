// Replaces exact pieces of text in the body of one published release. node edit-release.js <owner/repo> <tag> <pairs.json> [--write]
// The credential is the one `git push` uses. It is neither printed nor stored.
const { execFileSync } = require('child_process'), https = require('https'), fs = require('fs');
const [repo, tag, file, write] = process.argv.slice(2);
const token = /^password=(.*)$/m.exec(execFileSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8', timeout: 60000 }))[1];
const call = (method, path, body) => new Promise((resolve, reject) => { const raw = body ? JSON.stringify(body) : ''; const req = https.request({ host: 'api.github.com', path: `/repos/${repo}` + path, method, headers: { 'User-Agent': 'ruyi-release', Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, ...(raw ? { 'Content-Length': Buffer.byteLength(raw) } : {}) } }, res => { let s = ''; res.setEncoding('utf8'); res.on('data', d => { s += d; }); res.on('end', () => resolve({ status: res.statusCode, json: s ? JSON.parse(s) : {} })); }); req.on('error', reject); req.end(raw); });
(async () => {
  const r = (await call('GET', '/releases/tags/' + tag)).json; let body = r.body.replace(/\r\n/g, '\n');
  fs.writeFileSync(`${process.env.RY_ROOT || 'C:/ry'}/out/${tag}-body-before.md`, r.body);
  for (const [a, b] of JSON.parse(fs.readFileSync(file, 'utf8'))) { const n = body.split(a).length - 1; if (n !== 1) throw Error(n + ' times: ' + a.slice(0, 60)); body = body.replace(a, () => b); }
  if (write !== '--write') { console.log('all pieces found, nothing written'); return; }
  const done = await call('PATCH', '/releases/' + r.id, { body }); console.log(done.status, done.json.html_url || done.json.message);
})().catch(e => { console.log('refused:', e.message); process.exitCode = 1; });
