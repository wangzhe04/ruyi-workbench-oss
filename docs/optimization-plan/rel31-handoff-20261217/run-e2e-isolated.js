'use strict';
// Serial e2e runner that mirrors run-all.js per-file isolation (fixture home, guard, browser scope)
// but skips the unit-test gate. Usage: node run-e2e-isolated.js <repoRoot> <outDir> <file...>
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const [repo, outDir, ...files] = process.argv.slice(2);
const HARNESS = path.join(repo, 'dev-harness');
const { GUARD_FILE, fixtureChildEnv } = require(path.join(HARNESS, 'lib', 'fixture-home'));
const { SCOPE_ENV, SCOPE_FILE, createScope, reapScope } = require(path.join(HARNESS, 'lib', 'browser-profile-scope'));
const { killOwnTree } = require(path.join(HARNESS, 'lib', 'kill-own-tree'));
fs.mkdirSync(outDir, { recursive: true });
const TIMEOUT = Number(process.env.E2E_TIMEOUT_MS || 300000);

function runOne(file) {
  return new Promise(resolve => {
    const full = path.join(HARNESS, file);
    const src = fs.readFileSync(full, 'utf8');
    const ownsBrowser = src.includes('--user-data-dir=') || /require\(['"]\.\/lib\/browser-fixture['"]\)/.test(src);
    const { env } = fixtureChildEnv({ perTest: true });
    env.LANG = 'zh_CN.UTF-8';
    let scope = '';
    if (ownsBrowser) { try { scope = createScope(); env[SCOPE_ENV] = scope; } catch { scope = ''; } }
    const args = ['--require', GUARD_FILE, ...(scope ? ['--require', SCOPE_FILE] : []), full];
    const t0 = Date.now();
    const child = cp.spawn(process.execPath, args, { cwd: HARNESS, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; try { killOwnTree(child); } catch {} }, TIMEOUT);
    child.on('close', code => {
      clearTimeout(timer);
      if (scope) { try { reapScope(scope); } catch {} }
      fs.writeFileSync(path.join(outDir, file + '.log'), out);
      const lines = out.split(/\r?\n/).filter(Boolean);
      const fails = lines.filter(l => /^\s*FAIL\b/.test(l)).slice(0, 6);
      resolve({ file, code, timedOut, ms: Date.now() - t0, last: lines.slice(-1)[0] || '', fails });
    });
  });
}

(async () => {
  const results = [];
  for (const f of files) {
    const r = await runOne(f);
    results.push(r);
    console.log(`${r.code === 0 && !r.timedOut ? 'PASS' : 'FAIL'} ${f} (${r.ms}ms${r.timedOut ? ', TIMEOUT' : ''}) :: ${r.last.slice(0, 120)}`);
    for (const l of r.fails) console.log('    ' + l.slice(0, 200));
  }
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(results, null, 1));
  console.log(`# done ${results.filter(r => r.code === 0 && !r.timedOut).length}/${results.length} pass`);
})();
