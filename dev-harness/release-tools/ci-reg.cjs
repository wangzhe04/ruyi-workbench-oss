'use strict';
// Makes the four regression logs of the evidence from the logs of one finished GitHub run of e2e.yml.
//   node ci-reg.cjs <commit sha> <new folder>
// The rows are what the runners printed. Nothing is judged here except that every job was green.
const fs = require('fs'), path = require('path'), https = require('https'), { execFileSync } = require('child_process'), assert = require('assert/strict');
const { get } = require('./gh-get.js'), R = '/repos/wangzhe04/ruyi-workbench-oss', [sha, out] = process.argv.slice(2);
const token = /^password=(.*)$/m.exec(execFileSync('git', ['credential', 'fill'], { input: 'protocol=https\nhost=github.com\n\n', encoding: 'utf8' }))[1];
const fetchText = (host, p, auth) => new Promise((ok, no) => https.get({ host, path: p, headers: { 'User-Agent': 'ruyi-release', ...(auth ? { Authorization: 'Bearer ' + token } : {}) } }, r => {
  if (r.statusCode === 302) { r.resume(); const u = new URL(r.headers.location); return ok(fetchText(u.host, u.pathname + u.search, false)); }
  let s = ''; r.setEncoding('utf8'); r.on('data', d => { s += d; }); r.on('end', () => r.statusCode === 200 ? ok(s) : no(Error(r.statusCode + ' ' + p))); }).on('error', no));
const plain = s => s.replace(/^\uFEFF/, '').split(/\r?\n/).map(l => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(/\x1b\[[0-9;]*m/g, ''));
(async () => {
  const run = (await get(`${R}/actions/runs?head_sha=${sha}&per_page=20`)).workflow_runs.filter(r => r.name === 'e2e' && r.status === 'completed').sort((a, b) => b.id - a.id)[0];
  assert.ok(run, 'no finished run'); const jobs = (await get(`${R}/actions/runs/${run.id}/jobs?per_page=50`)).jobs, text = {};
  const want = ['windows-unit', ...Array.from({ length: 8 }, (_, i) => `e2e-part (${i + 1})`)];
  for (const n of want) { const j = jobs.find(j => j.name === n); assert.equal(j?.conclusion, 'success', n + ' ' + j?.conclusion); text[n] = plain(await fetchText('api.github.com', `${R}/actions/jobs/${j.id}/logs`, true)); }
  const unit = text['windows-unit'], syntax = unit.find(l => /# syntax-gate: \d+ files checked/.test(l)); assert.ok(syntax, 'no syntax line');
  const totals = unit.filter(l => /^(?:ℹ|#) (tests|suites|pass|fail|cancelled|skipped|todo) \d+\s*$/.test(l)).slice(-7); assert.ok(totals.length >= 6, 'no unit totals');
  const rows = [], full = [];
  for (const n of want.slice(1)) {
    const flaky = new Set(), lines = text[n]; let list = false, seen = 0;
    for (const l of lines) { if (/^# \[flaky\]/.test(l)) list = true; else if (list && /^#   (\S+\.e2e\.js)/.test(l)) flaky.add(/^#   (\S+)/.exec(l)[1]); }
    for (const l of lines) { const m = /([\w.-]+\.e2e\.js) \.\.\. (?:.*?)\b(PASS|FAIL|UNEXPECTED_PASS|FLAKY_PASS)\b[^\n]*?\((\d+)ms\)/.exec(l); if (m && !rows.some(r => r[2] === m[1])) { rows.push([flaky.has(m[1]) ? 'FLAKY_PASS' : m[2], m[3] + 'ms', m[1]]); seen++; } }
    const sum = lines.find(l => /^# 汇总:/.test(l)); full.push(`## ${n}, ${seen} rows`, ...lines.filter(l => /\.e2e\.js|^# /.test(l))); console.log(n, seen, sum || 'NO SUMMARY');
  }
  fs.mkdirSync(out); const w = (f, s) => fs.writeFileSync(path.join(out, f), s, 'utf8');
  w('syntax.log', syntax + '\n'); w('unit.log', totals.join('\n') + '\n'); w('full.log', full.join('\n') + '\n');
  w('results.log', `# GitHub Actions run ${run.id}, commit ${sha}, windows-latest, eight parts\n` + rows.sort((a, b) => a[2] < b[2] ? -1 : 1).map(r => r.join('\t')).join('\n') + '\n');
  w('source.json', JSON.stringify({ host: 'GitHub Actions windows-latest', runId: run.id, url: run.html_url, commit: sha, createdAt: run.created_at }, null, 2) + '\n');
  console.log(rows.length, 'suites;', syntax.trim(), '|', totals.join(' ').replace(/ℹ /g, ''), '| flaky', rows.filter(r => r[0] === 'FLAKY_PASS').map(r => r[2]).join(' ') || 'none');
})().catch(e => { console.log('FAILED', e.message); process.exitCode = 1; });
