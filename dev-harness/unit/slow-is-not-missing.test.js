'use strict';
// 165 points 103 and 104: on a busy computer `claude --version` took six seconds, or the bundled Python needed more than five. Both counted as "not
// installed": a new thread began on the paid service, and desktop control was missing for ten minutes, also after a restart.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-slow-')), tmp = path.join(root, 'tmp'); fs.mkdirSync(tmp);
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1', TMP: tmp, TEMP: tmp, TMPDIR: tmp });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['detectClaudePathUncached', 'detectClaudePathUncachedAsync', 'claudeInstallCandidates', 'pickPython', 'pickPythonAsync', 'desktopPythonCache', 'desktopPythonDiskCachePath'], { withEval: true });
const file = name => { const at = path.join(root, name); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, ''); return at; };

test('103: a Claude Code that answers too late is there; without a file nothing is there', async () => {
  const claude = file(process.platform === 'win32' ? 'bin/claude.exe' : 'bin/claude'), real = cp.spawnSync; let found = [claude];
  global.__places = () => found; app.__eval("claudeInstallCandidates = () => __places(); spawnProbeAsync = async () => ({ error: null, status: null })");
  cp.spawnSync = () => ({ error: Object.assign(new Error('spawnSync ETIMEDOUT'), { code: 'ETIMEDOUT' }), status: null });
  const PATH = process.env.PATH; process.env.PATH = path.join(root, 'nothing'); delete process.env.CLAUDE_CLI_PATH;
  try {
    assert.equal(await app.detectClaudePathUncachedAsync(), claude); assert.equal(app.detectClaudePathUncached(), claude);
    found = []; assert.equal(await app.detectClaudePathUncachedAsync(), ''); assert.equal(app.detectClaudePathUncached(), '');
  } finally { cp.spawnSync = real; process.env.PATH = PATH; }
});

test('104: a Python that answers too late is not remembered as missing', async () => {
  const python = file('python.exe'), candidates = [{ command: python, args: [], source: 'offline-embedded-runtime', requireExisting: true }], env = {};
  const spawnSync = cp.spawnSync, execFile = cp.execFile; let late = true; const limits = [];
  cp.spawnSync = (_file, _args, options) => { limits.push(options.timeout); return late ? { error: Object.assign(new Error('late'), { code: 'ETIMEDOUT' }), status: null } : { status: 0, stdout: '__RUYI_ACC_FULL__' }; };
  cp.execFile = (_file, _args, options, done) => { limits.push(options.timeout); if (late) done(Object.assign(new Error('late'), { killed: true, code: null, signal: 'SIGTERM' }), ''); else done(null, '__RUYI_ACC_FULL__'); };
  try {
    for (const pick of [app.pickPython, app.pickPythonAsync]) {
      late = true; app.desktopPythonCache.clear(); fs.rmSync(app.desktopPythonDiskCachePath(), { force: true });
      assert.equal(await pick(root, env, { candidates }), null); late = false; app.desktopPythonCache.clear();   // a restart: only the file counts
      assert.equal((await pick(root, env, { candidates }))?.command, python, pick.name + ': looked at again, not "missing" for ten minutes');
    }
    // A computer that is always this slow is asked less and less often: after 1, 2, 4, 8 and then every 10 minutes.
    late = true; app.desktopPythonCache.clear(); fs.rmSync(app.desktopPythonDiskCachePath(), { force: true }); const clock = Date.now.bind(Date); let ahead = 0; Date.now = () => clock() + ahead;
    try { const waits = []; for (let minute = 0, last = 0; minute < 40; minute++) { ahead = minute * 60000 + minute * 100; const before = limits.length; await app.pickPythonAsync(root, env, { candidates }); if (limits.length > before) { waits.push(minute - last); last = minute; } } assert.deepEqual(waits, [0, 1, 2, 4, 8, 10, 10]); }
    finally { Date.now = clock; }
    assert.ok(limits.some(ms => ms >= 30000), 'the one that Ruyi brings along gets half a minute');
  } finally { Object.assign(cp, { spawnSync, execFile }); }
});
