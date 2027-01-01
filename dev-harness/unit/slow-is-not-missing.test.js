'use strict';
// 165 points 103 and 104: on a busy computer `claude --version` took six seconds, or the bundled Python needed more than five. Both counted as "not
// installed": a new thread began on the paid service, and desktop control was missing for ten minutes, also after a restart.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-slow-')), tmp = path.join(root, 'tmp'); fs.mkdirSync(tmp);
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1', TMP: tmp, TEMP: tmp, TMPDIR: tmp });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['detectClaudePathUncached', 'detectClaudePathUncachedAsync', 'claudeInstallCandidates', 'pickPython', 'pickPythonAsync', 'desktopPythonCache', 'desktopPythonDiskCachePath', 'resolveExternalMcpServersForTurn', 'ensureDesktopMcpWarm'], { withEval: true });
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

// 2027-01-01: the computer was busy, a later look at the Pythons got no answer in time, and the Python that had been found before was forgotten over
// it: threads went without their desktop tools. Too slow to answer is not "not there": what was found last stays until an answer says otherwise.
test('the Python that was found last stays while it only answers too late', async () => {
  const [mine, other] = [file('mine/python.exe'), file('other/python.exe')], env = {}, clock = Date.now.bind(Date), { spawnSync, execFile } = cp;
  const candidates = [mine, other].map(command => ({ command, args: [], source: 'repo-venv', requireExisting: true }));
  let ahead = 0, answers = {}, asked = 0;   // answers: what each of them says. Nothing = too late, '' = it cannot start the component
  const says = command => { asked++; return answers[command]; }, minutes = count => { ahead += count * 60000 + 100; };
  Date.now = () => clock() + ahead;
  cp.spawnSync = command => { const word = says(command); return word === undefined ? { error: Object.assign(new Error('late'), { code: 'ETIMEDOUT' }), status: null } : { status: word ? 0 : 1, stdout: word }; };
  cp.execFile = (command, _args, _options, done) => { const word = says(command); if (word === undefined) done(Object.assign(new Error('late'), { killed: true }), ''); else done(word ? null : Object.assign(new Error('no'), { code: 1 }), word); };
  const FULL = '__RUYI_ACC_FULL__', CORE = '__RUYI_ACC_CORE__', restart = () => app.desktopPythonCache.clear();
  try {
    for (const pick of [app.pickPython, app.pickPythonAsync]) {
      const found = async () => (await pick(root, env, { candidates }))?.command || null;
      const begin = async (...words) => { restart(); fs.rmSync(app.desktopPythonDiskCachePath(), { force: true }); answers = { [mine]: words[0], [other]: words[1] }; return found(); };
      const later = async (count, ...words) => { minutes(count); answers = { [mine]: words[0], [other]: words[1] }; return found(); };

      let before; assert.equal(await begin(FULL), mine);
      before = asked; assert.equal(await later(6), mine, pick.name + ': all of them too late');
      assert.equal(asked, before + 1, 'whatever the others would say, they are not started as well');
      before = asked; assert.equal(await later(0.5), mine); assert.equal(asked, before, 'not asked again at once');
      assert.equal(await later(1), mine); assert.ok(asked > before, 'but soon');
      for (let i = 0; i < 6; i++) await later(5.5);
      before = asked; await later(5.5); assert.ok(asked > before, 'however long it lasts, no later than a good answer is asked for again');
      assert.equal(await later(6, FULL), mine, 'and it is there when it answers');

      assert.equal(await later(6, undefined, FULL), mine, 'another program does not take its place meanwhile: that would end the component that runs');
      assert.equal(await later(6, undefined, CORE), mine);
      assert.equal(await later(6, '', undefined), null, 'it answers that it cannot do it: gone, whatever the others do');

      assert.equal(await begin(FULL, FULL), mine);
      assert.equal(await later(6, '', FULL), other, 'broken: the next one');
      assert.equal(await begin(FULL), mine); fs.renameSync(mine, mine + '.gone');
      try { assert.equal(await later(6), null, 'the file is gone'); } finally { fs.renameSync(mine + '.gone', mine); }
      assert.equal(await begin(CORE), mine);
      assert.equal(await later(6, undefined, FULL), other, 'one that can do everything is better than one that could not');

      assert.equal(await begin(CORE), mine);
      assert.equal(await later(6, undefined, CORE), mine, 'but one that can do no more is not');

      assert.equal(await begin(FULL, FULL), mine); const here = [...app.desktopPythonCache];
      fs.rmSync(app.desktopPythonDiskCachePath(), { force: true }); restart(); assert.equal(await later(6, '', FULL), other);   // another Ruyi looked, and wrote it down
      restart(); here.forEach(([key, value]) => app.desktopPythonCache.set(key, value));
      answers = {}; assert.equal(await found(), mine, 'what another program found does not take its place either');
      assert.equal(await begin(undefined, undefined), null, 'never found, and too late: nobody knows of one');
      // The same program with other words is another one.
      const pair = [[], ['-3']].map(args => ({ command: mine, args, source: 'repo-venv', requireExisting: true })), before3 = cp.spawnSync, before4 = cp.execFile;
      restart(); fs.rmSync(app.desktopPythonDiskCachePath(), { force: true }); answers = { [mine]: FULL };
      assert.deepEqual((await pick(root, env, { candidates: pair })).args, []); minutes(6);
      cp.spawnSync = (command, args) => args[0] === '-3' ? { error: Object.assign(new Error('late'), { code: 'ETIMEDOUT' }), status: null } : { status: 1, stdout: '' };
      cp.execFile = (_command, args, _options, done) => done(Object.assign(new Error('no'), args[0] === '-3' ? { killed: true } : { code: 1 }), '');
      try { assert.equal(await pick(root, env, { candidates: pair }), null, 'without them it says no, with them it is late'); } finally { cp.spawnSync = before3; cp.execFile = before4; }
    }
  } finally { Date.now = clock; Object.assign(cp, { spawnSync, execFile }); }
});

test('what another Ruyi writes down while this one is looking is not given and then taken away', async () => {
  const python = file('third/python.exe'), candidates = [{ command: python, args: [], source: 'repo-venv', requireExisting: true }], { execFile } = cp, disk = app.desktopPythonDiskCachePath();
  const look = async () => (await app.pickPythonAsync(root, {}, { candidates }))?.command || null, late = Object.assign(new Error('late'), { killed: true });
  app.desktopPythonCache.clear(); fs.rmSync(disk, { force: true });
  try {
    cp.execFile = (_command, _args, _options, done) => done(null, '__RUYI_ACC_FULL__'); await look();
    const written = fs.readFileSync(disk); app.desktopPythonCache.clear(); fs.rmSync(disk);
    let end; cp.execFile = (_command, _args, _options, done) => { end = done; };
    const first = look(); fs.writeFileSync(disk, written);
    const meanwhile = await Promise.race([look(), new Promise(resolve => setTimeout(resolve, 50, 'still looking'))]);
    end(late, ''); await first;
    assert.deepEqual([meanwhile, await look()], ['still looking', null]);
    app.desktopPythonCache.clear(); assert.equal(await look(), python, 'the next look finds it in the file');
  } finally { cp.execFile = execFile; }
});

test('a thread keeps its desktop tools while every Python of a busy computer is too slow', async () => {
  const home = path.join(root, 'acc'), python = file('acc/python_embed/python.exe'), clock = Date.now.bind(Date), { execFile } = cp, before = process.env.AI_COMPUTER_CONTROL_HOME;
  file('acc/src/ai_computer_control/server.py');
  const config = { desktopMcp: { enabled: true, command: '', args: [], cwd: '', autodetect: true }, externalMcpServers: [], toolbox: { autoDiscover: false } };
  const offered = () => app.resolveExternalMcpServersForTurn(config).find(entry => entry.id === 'ai-computer-control')?.command || null;
  let ahead = 0, word = '__RUYI_ACC_FULL__';
  process.env.AI_COMPUTER_CONTROL_HOME = home; app.desktopPythonCache.clear(); fs.rmSync(app.desktopPythonDiskCachePath(), { force: true });
  Date.now = () => clock() + ahead; cp.execFile = (_command, _args, _options, done) => { if (word) done(null, word); else done(Object.assign(new Error('late'), { killed: true }), ''); };
  app.__eval('bootCliPathProbes = { beforeListen: false, pending: new Set() }');   // as in a running server
  try {
    await app.ensureDesktopMcpWarm(config); assert.equal(offered(), python);
    word = '';
    for (const minutes of [11, 1, 30]) {
      ahead += minutes * 60000; assert.equal(offered(), python, 'while it is looked for');
      await app.ensureDesktopMcpWarm(config); assert.equal(offered(), python, 'and after nobody has answered in time');
    }
  } finally { app.__eval('bootCliPathProbes = null'); Date.now = clock; cp.execFile = execFile; if (before === undefined) delete process.env.AI_COMPUTER_CONTROL_HOME; else process.env.AI_COMPUTER_CONTROL_HOME = before; }
});
