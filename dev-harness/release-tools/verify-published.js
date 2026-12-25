'use strict';
// Compares the assets of a public GitHub release with the local files that were meant to be uploaded.
// Reads the public API only: no sign-in, no token. Usage: node verify-published.js <owner/repo> <tag> <file> [<file> ...]
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const [repo, tag, ...files] = process.argv.slice(2);
if (!files.length) { console.error('usage: node verify-published.js <owner/repo> <tag> <file>...'); process.exit(2); }
const hashFile = async file => { const h = crypto.createHash('sha256'); for await (const b of fs.createReadStream(file)) h.update(b); return h.digest('hex'); };
(async () => {
  const get = url => fetch(url, { headers: { 'user-agent': 'release-check', accept: 'application/vnd.github+json' } });
  const response = await get(`https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`);
  if (!response.ok) throw Error(`release ${tag}: HTTP ${response.status}`);
  const release = await response.json(), remote = new Map(release.assets.map(a => [a.name, a]));
  let bad = 0;
  for (const file of files) {
    const name = path.basename(file), a = remote.get(name), size = fs.statSync(file).size, sha = await hashFile(file);
    const ok = a && a.state === 'uploaded' && a.size === size && a.digest === 'sha256:' + sha;
    if (!ok) bad++;
    console.log(`${ok ? 'OK ' : 'BAD'} ${name} ${size} ${sha}${ok ? '' : '  remote: ' + (a ? `${a.state} ${a.size} ${a.digest}` : 'missing')}`);
    remote.delete(name);
  }
  for (const name of remote.keys()) console.log('NOTE also published: ' + name);
  const latest = await (await get(`https://api.github.com/repos/${repo}/releases/latest`)).json();
  console.log(`${release.html_url}  draft=${release.draft} prerelease=${release.prerelease}  latest release of the repository: ${latest.tag_name}`);
  process.exit(bad ? 1 : 0);
})().catch(error => { console.error('ERROR ' + error.message); process.exit(1); });
