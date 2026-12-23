'use strict';
// lib/unit-watchdog.cjs: a unit file that never ends is named and ended, and the other files still run.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const LIB = path.resolve(__dirname, '../lib'), ROOT = path.resolve(__dirname, '../..');
test('a file that never ends is named, ended and reported, the next one still runs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-watchdog-'));
  try {
    fs.writeFileSync(path.join(dir, 'a-hangs.test.js'), "const { test } = require('node:test');\ntest('open', () => { require('node:net').createServer().listen(0, '127.0.0.1'); });\ntest('waits', () => new Promise(() => {}));\n");
    fs.writeFileSync(path.join(dir, 'b-fine.test.js'), "require('node:test').test('fine', () => {});\n");
    // Without NODE_TEST_CONTEXT, or the runner inside a test believes to be a test file itself.
    const env = { ...process.env, RUYI_UNIT_LIMIT_MS: '2500' }; delete env.NODE_TEST_CONTEXT;
    const run = cp.spawnSync(process.execPath, ['--test', '--require', path.join(LIB, 'unit-watchdog.cjs'), '--test-reporter=tap', path.join(dir, 'a-hangs.test.js'), path.join(dir, 'b-fine.test.js')], { encoding: 'utf8', windowsHide: true, timeout: 60000, env });
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stdout, /UNIT FILE DOES NOT END: a-hangs\.test\.js after 3 s; still open: \{.*TCPServerWrap/);
    assert.match(run.stdout, /not ok \d+ - .*a-hangs\.test\.js/); assert.match(run.stdout, /ok \d+ - fine/);
    fs.writeFileSync(path.join(dir, 'unit.tap'), run.stdout);
    const note = cp.spawnSync(process.execPath, [path.join(LIB, 'annotate-unit-failures.js'), path.join(dir, 'unit.tap')], { encoding: 'utf8', env: { ...env, GITHUB_ACTIONS: '' } });
    assert.match(note.stdout, /^UNIT FILE DOES NOT END: a-hangs/);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
test('both unit steps on GitHub and the full run load it', () => {
  const steps = fs.readFileSync(path.join(ROOT, '.github/workflows/e2e.yml'), 'utf8').split(/\r?\n/).filter(line => /run: node --test .*dev-harness\/unit/.test(line));
  assert.equal(steps.length, 2); for (const line of steps) assert.match(line, /--require \.\/dev-harness\/lib\/unit-watchdog\.cjs/);
  assert.match(fs.readFileSync(path.join(ROOT, 'dev-harness/run-all.js'), 'utf8'), /'--require', path\.join\(HARNESS, 'lib', 'unit-watchdog\.cjs'\)/);
});
