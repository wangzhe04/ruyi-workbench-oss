// Waits until every check of a commit is finished, then prints them. node gh-wait.js <sha> [repo] [minutes]
const { get } = require('./gh-get.js'), [sha, repo = 'wangzhe04/ruyi-workbench-oss', minutes = 60] = process.argv.slice(2), end = Date.now() + minutes * 6e4;
(async () => { for (;;) { let r = []; try { r = (await get(`/repos/${repo}/commits/${sha}/check-runs?per_page=100`)).check_runs; } catch (e) { console.log(e.message); }
  const names = new Set(r.map(x => x.name)), open = r.filter(x => x.status !== 'completed');
  if (r.length >= 12 && names.has('e2e') && !open.length) { for (const x of r) console.log((x.conclusion || '').padEnd(10), x.name); return console.log(r.every(x => x.conclusion === 'success' || x.conclusion === 'skipped') ? 'ALL GREEN' : 'NOT GREEN'); }
  if (Date.now() > end) return console.log('TIME', open.map(x => x.name).join(', ')); await new Promise(o => setTimeout(o, 6e4)); } })();
