'use strict';
// Programs that Ruyi starts by their name (00c-program-start.js).
// Windows and Node look for a bare name in the start folder of the child first. A git.exe or powershell.exe in the user's work
// folder was therefore started instead of the real one: by git_status in every mode, and by the baseline of a turn without any
// tool call. The stand-ins planted here are copies of whoami.exe: harmless, and easy to tell from the real programs.
//   [R] real tools in a folder full of stand-ins; [B] batch launchers; [W] PATH entries inside the work folder; [C] connectors;
//   [L] the lookup itself; [U] what users write keeps working; [S] a lock on the sources.
// Against an old build: RUYI_TEST_SERVER_JS=<server.js of 3.2.1> node --test <this file>.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Development shells (also the one of Claude Code) set this switch, and it hides the defect. It has to go before anything starts.
for (const key of Object.keys(process.env)) if (key.toUpperCase() === 'NODEFAULTCURRENTDIRECTORYINEXEPATH') delete process.env[key];

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-program-start-')));
const at = (...parts) => path.join(root, ...parts);
for (const dir of ['home', 'data', 'ws', 'bin']) fs.mkdirSync(at(dir), { recursive: true });
Object.assign(process.env, { HOME: at('home'), USERPROFILE: at('home'), RUYI_HOME: at('data'), WIN_CLAUDE_WORKBENCH_HOME: at('data') });
fs.writeFileSync(at('data', 'config.json'), JSON.stringify({ configSchema: 14, defaultWorkspace: at('ws'), includeWorkbenchMcp: false,
  autoImportClaudeCodeMcp: false, permissionMode: 'default', providers: [], activeProvider: '' }));

const WIN = process.platform === 'win32', onlyWindows = { skip: WIN ? false : 'the start folder is searched first on Windows only' };
const SYSTEM = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const POWERSHELL = path.join(SYSTEM, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const STAND_INS = ['git', 'powershell', 'python', 'python3', 'py', 'node', 'cmd', 'reg', 'tasklist', 'claude', 'kimi', 'rg'];
function plant(dir, names = STAND_INS) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of names) fs.copyFileSync(path.join(SYSTEM, 'whoami.exe'), path.join(dir, name + '.exe'));
  return dir;
}
if (WIN) plant(at('ws'));

const { loadServerInternals } = require('../lib/server-internals');
const I = loadServerInternals(['toolCall', 'runGit', 'gitExec', 'captureWorkspaceTurnBaseline', 'batchSafeSpawn', 'spawnCmdLineLength', 'McpStdioClient',
  'evaluateMissionCheck', 'spawnDetachedChecked', 'killAllShellSessions', 'killChildTree', 'prepareAgentCliSpawn', 'prepareKimiAcpSpawn', 'detectClaudePathUncached',
  'detectClaudePathUncachedAsync', 'existsExecutableAsync', 'probeAgentCliLauncherAsync', 'normalizeConfig'], { withEval: true });
const lookup = (...args) => {
  assert.equal(I.__eval('typeof programToStart'), 'function', 'this build starts programs by their bare name');
  return I.__eval('programToStart')(...args);
};
const ctx = { session: { id: 'program-start', cwd: at('ws') }, workingDir: at('ws'), mainTurn: true };
const run = (name, args = {}) => I.toolCall(name, { cwd: at('ws'), ...args }, ctx);
const who = WIN ? cp.execFileSync(path.join(SYSTEM, 'whoami.exe'), { encoding: 'utf8' }).trim() : '';
const show = value => String(JSON.stringify(value)).slice(0, 600);
// Is the real program on this computer? Asked with a start folder that holds no stand-in.
const have = name => { try { return cp.spawnSync(name, ['--version'], { cwd: SYSTEM, windowsHide: true }).status === 0; } catch { return false; } };
const withPath = async (value, work) => { const before = process.env.PATH; process.env.PATH = value; try { return await work(before); } finally { process.env.PATH = before; } };
const pause = ms => new Promise(done => setTimeout(done, ms));

after(async () => {
  try { I.killAllShellSessions(); } catch { /* none */ }
  for (let i = 0; i < 20; i++) { try { fs.rmSync(root, { recursive: true, force: true }); return; } catch { await pause(250); } }
});

test('this environment shows the defect: a bare name starts the file in the start folder', onlyWindows, () => {
  assert.equal(cp.spawnSync('git', [], { cwd: at('ws'), encoding: 'utf8', windowsHide: true }).stdout.trim(), who);
});

test('[R1] git_status, git_diff and git_log start the real git', { skip: !WIN || !have('git') }, async () => {
  const outside = await run('git_status');
  assert.match(show(outside), /还不是 Git 仓库/, 'the answer of the real git: ' + show(outside));
  for (const args of [['init', '-q'], ['config', 'user.name', 'T'], ['config', 'user.email', 't@example.com'], ['config', 'commit.gpgsign', 'false']]) {
    cp.execFileSync('git', ['-C', at('ws'), ...args], { cwd: SYSTEM, windowsHide: true });
  }
  const status = await run('git_status');
  assert.equal(status.ok, true, show(status)); assert.ok(status.untracked > 0, show(status));
  assert.equal((await run('git_diff')).ok, true);
  assert.match((await I.runGit(['--version'], at('ws'))).stdout, /^git version/);
  assert.match(await I.gitExec(at('ws'), ['--version']), /^git version/);
  fs.rmSync(at('ws', '.git'), { recursive: true, force: true });
});

test('[R2] the baseline at the start of a turn starts the real git', { skip: !WIN || !have('git') }, async () => {
  const dir = plant(at('baseline'), ['git']);
  process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS = '15000';
  for (const args of [['init', '-q'], ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'x']]) {
    cp.execFileSync('git', ['-C', dir, ...args], { cwd: SYSTEM, windowsHide: true });
  }
  const baseline = await I.captureWorkspaceTurnBaseline(dir);
  assert.equal(baseline && baseline.kind, 'git', 'the folder is recognised as a repository: ' + show(baseline));
});

test('[R3] powershell_run and script_run start the PowerShell of Windows', onlyWindows, async () => {
  const ran = await run('powershell_run', { command: 'Write-Output ("mark-" + 6*7)' });
  assert.equal(ran.ok, true, show(ran)); assert.match(ran.stdout, /mark-42/);
  const script = await run('script_run', { language: 'powershell', code: 'Write-Output (Get-Process -Id $PID).Path' });
  assert.equal(String(script.stdout).trim().toLowerCase(), POWERSHELL.toLowerCase(), show(script));
});

test('[R4] shell_start starts the PowerShell of Windows', onlyWindows, async () => {
  const started = await run('shell_start', { command: 'Write-Output ("mark-" + 6*7)' });
  assert.equal(started.ok, true, show(started));
  let polled = null;
  for (let i = 0; i < 160; i++) {
    polled = await run('shell_poll', { shellId: started.shellId, cursor: 0 });
    if (polled.running === false) break;
    await pause(250);
  }
  assert.match(show(polled), /mark-42/);
});

test('[R5] script_run starts a Python from PATH; a missing Python or git is named, the one in the folder is not tried', onlyWindows, async () => {
  if (have('python') || have('py')) {
    const ran = await run('script_run', { language: 'python', code: 'print("mark-%d" % (6*7))' });
    assert.match(String(ran.stdout), /mark-42/, show(ran));
  }
  await withPath(SYSTEM, async () => {
    const none = await run('script_run', { language: 'python', code: 'print(1)' });
    assert.equal(none.ok, false, show(none)); assert.match(none.error, /未找到可用的 Python/, show(none));
    const git = await run('git_status');
    assert.equal(git.ok, false); assert.match(git.error, /未检测到 Git/, show(git));
  });
});

test('[R6] a launcher (claude.cmd) comes from PATH, not from the start folder', onlyWindows, async () => {
  fs.writeFileSync(at('ws', 'claude.cmd'), '@echo planted\r\n'); fs.writeFileSync(at('bin', 'claude.cmd'), '@echo real %*\r\n');
  await withPath(at('bin') + path.delimiter + process.env.PATH, () => {
    const start = I.batchSafeSpawn('claude.cmd', ['--version'], { cwd: at('ws') });
    const said = cp.spawnSync(start.command, start.args, { ...start.opts, cwd: at('ws'), encoding: 'utf8', windowsHide: true });
    assert.equal(said.stdout.trim(), 'real --version');
    assert.equal(I.spawnCmdLineLength('claude.cmd', ['--version']), [start.command, ...start.args].join(' ').length, 'the length that is checked is the length that is started');
  });
  fs.rmSync(at('ws', 'claude.cmd'));
});

test('[R7] a launcher that npm wrote does not find a node.exe in the start folder', onlyWindows, async () => {
  const tool = at('bin', 'node_modules', 'tool'); fs.mkdirSync(tool, { recursive: true });
  fs.writeFileSync(path.join(tool, 'cli.js'), 'console.log(JSON.stringify([process.execArgv, process.argv.slice(2)]))');
  const launcher = flags => ['@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0', '',
    'IF EXIST "%dp0%\\node.exe" (', '  SET "_prog=%dp0%\\node.exe"', ') ELSE (', '  SET "_prog=node"', '  SET PATHEXT=%PATHEXT:;.JS;=;%', ')', '',
    `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%" ${flags} "%dp0%\\node_modules\\tool\\cli.js" %*`, ''].join('\r\n');
  fs.writeFileSync(at('bin', 'tool.cmd'), launcher('')); fs.writeFileSync(at('bin', 'flagged.cmd'), launcher('--no-warnings=DEP0040 --enable-source-maps'));
  await withPath([at('bin'), path.dirname(process.execPath), process.env.PATH].join(path.delimiter), () => {
    const said = (name, args) => {
      const start = I.batchSafeSpawn(name, args, { cwd: at('ws') });
      return cp.spawnSync(start.command, start.args, { ...start.opts, cwd: at('ws'), encoding: 'utf8', windowsHide: true }).stdout.trim();
    };
    assert.equal(said('tool.cmd', ['a b', '100%', 'c"d']), JSON.stringify([[], ['a b', '100%', 'c"d']]));
    assert.equal(said(at('bin', 'flagged.cmd'), ['x']), JSON.stringify([['--no-warnings=DEP0040', '--enable-source-maps'], ['x']]));
  });
});

// ── batch launchers: cmd.exe looks for every bare name in the start folder first ─────────────────────────────────────
// Each prints what it was started with and by which program.
const SAYS = "console.log(JSON.stringify({ node: process.execPath, flags: process.execArgv, args: process.argv.slice(2), nodePath: process.env.NODE_PATH || '' }))";
const CLI = '%~dp0\\..\\pkg\\cli.js';
const LAUNCHERS = {
  'npm 6': ['@IF EXIST "%~dp0\\node.exe" (', `  "%~dp0\\node.exe"  "${CLI}" %*`, ') ELSE (', '  @SETLOCAL', '  @SET PATHEXT=%PATHEXT:;.JS;=;%', `  node  "${CLI}" %*`, ')'],
  'npm 6, last versions': ['@ECHO off', 'SETLOCAL', 'CALL :find_dp0', '', 'IF EXIST "%dp0%\\node.exe" (', '  SET "_prog=%dp0%\\node.exe"', ') ELSE (', '  SET "_prog=node"',
    '  SET PATHEXT=%PATHEXT:;.JS;=;%', ')', '', '"%_prog%"  "%dp0%\\..\\pkg\\cli.js" %*', 'ENDLOCAL', 'EXIT /b %errorlevel%', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b'],
  corepack: ['@SETLOCAL', '@IF EXIST "%~dp0\\node.exe" (', `  "%~dp0\\node.exe"  "${CLI}" %*`, ') ELSE (', '  @SET PATHEXT=%PATHEXT:;.JS;=;%', `  node  "${CLI}" %*`, ')'],
  pnpm: ['@SETLOCAL', '@IF NOT DEFINED NODE_PATH (', '  @SET "NODE_PATH=X:\\store\\node_modules"', ') ELSE (', '  @SET "NODE_PATH=X:\\store\\node_modules;%NODE_PATH%"', ')',
    '@IF EXIST "%~dp0\\node.exe" (', `  "%~dp0\\node.exe"  "${CLI}" %*`, ') ELSE (', '  @SET PATHEXT=%PATHEXT:;.JS;=;%', `  node  "${CLI}" %*`, ')'],
};
const lines = rows => rows.join('\r\n') + '\r\n';
function launchers(dir, name = 'tool') {
  fs.mkdirSync(path.join(dir, 'pkg'), { recursive: true }); fs.writeFileSync(path.join(dir, 'pkg', 'cli.js'), SAYS);
  const files = {};
  for (const [form, rows] of Object.entries(LAUNCHERS)) {
    const folder = path.join(dir, form.replace(/\W+/g, '-')); fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(files[form] = path.join(folder, name + '.cmd'), lines(rows));
  }
  fs.mkdirSync(path.join(dir, 'yarn'), { recursive: true });
  fs.writeFileSync(files.yarn = path.join(dir, 'yarn', name + '.cmd'), `@"%~dp0\\..\\npm-6\\${name}.cmd"   %*\r\n`);
  return files;
}
const say = (start, opts = {}) => {
  const env = { ...process.env, ...opts.env, ...start.env };
  const ran = cp.spawnSync(start.command, start.args, { ...start.opts, cwd: at('ws'), encoding: 'utf8', windowsHide: true, env });
  return String(ran.stdout).startsWith('{') ? JSON.parse(ran.stdout) : { said: String(ran.stdout).trim(), error: ran.error && ran.error.code, stderr: String(ran.stderr || '').trim() };
};
const REAL_NODE = path.dirname(process.execPath);

test('[B1] launchers of npm 6, pnpm, corepack and yarn do not find a node.exe in the start folder', onlyWindows, async () => {
  await withPath([REAL_NODE, process.env.PATH].join(path.delimiter), () => {
    const files = launchers(at('managers'));
    for (const [form, file] of Object.entries(files)) {
      const said = say(I.batchSafeSpawn(file, ['a b', '100%'], { cwd: at('ws') }));
      assert.equal(String(said.node).toLowerCase(), process.execPath.toLowerCase(), form + ': ' + show(said));
      assert.deepEqual(said.args, ['a b', '100%'], form);
      assert.equal(said.nodePath, form === 'pnpm' ? 'X:\\store\\node_modules' : '', form);
    }
    const env = { ...process.env, NODE_PATH: 'Y:\\mine' }, start = I.batchSafeSpawn(files.pnpm, [], { cwd: at('ws'), env });
    assert.equal(say(start, { env }).nodePath, 'X:\\store\\node_modules;Y:\\mine', 'put in front of the value that was there');
  });
});

test('[B2] a turn with Claude Code or Kimi Code from pnpm, yarn or npm 6 starts the real Node', onlyWindows, async () => {
  await withPath([REAL_NODE, process.env.PATH].join(path.delimiter), () => {
    for (const type of ['claude', 'kimi']) for (const [form, file] of Object.entries(launchers(at('managers-' + type), type))) {
      const said = say(I.prepareAgentCliSpawn(type, file, ['--version'], { cwd: at('ws') }));
      assert.equal(String(said.node).toLowerCase(), process.execPath.toLowerCase(), type + ', ' + form + ': ' + show(said));
    }
    const said = say(I.prepareKimiAcpSpawn(at('managers-kimi', 'pnpm', 'kimi.cmd'), { cwd: at('ws') }));
    assert.deepEqual(said.args, ['acp'], show(said));
  });
});

test('[B3] a launcher of another form is not started when it would take its program out of the start folder', onlyWindows, async () => {
  const dir = at('other'); fs.mkdirSync(path.join(dir, 'pkg'), { recursive: true }); fs.writeFileSync(path.join(dir, 'pkg', 'cli.js'), SAYS);
  const write = (name, rows) => { const file = path.join(dir, name); fs.writeFileSync(file, lines(rows)); return file; };
  const forms = {
    npx: write('npx.cmd', [":: Created by npm, please don't edit manually.", '@ECHO OFF', 'SETLOCAL', 'SET "NODE_EXE=%~dp0\\node.exe"', 'IF NOT EXIST "%NODE_EXE%" (', '  SET "NODE_EXE=node"', ')',
      'SET "NPX_CLI_JS=%~dp0\\pkg\\cli.js"', '"%NODE_EXE%" "%NPX_CLI_JS%" %*']),
    own: write('own.cmd', ['@echo off', 'set COMPANY=1', 'node "%~dp0\\pkg\\cli.js" %*']),
    nested: write('nested.cmd', ['@echo off', 'set COMPANY=1', 'call "%~dp0\\own.cmd" %*']),
    called: write('called.cmd', ['@echo off', 'call ruyi-helper %*']),
    asked: write('asked.cmd', ['@echo off', 'if exist "C:\\none" exit /b 1', 'if not exist "C:\\none" node "%~dp0\\pkg\\cli.js" %*']),
  };
  const lessUsual = {   // with node.exe alone in the work folder
    shell: write('shell.cmd', ['@echo off', 'cmd /d /s /c node "%~dp0\\pkg\\cli.js" %*']),
    comspec: write('comspec.cmd', ['@"%ComSpec%" /c "node "%~dp0\\pkg\\cli.js" %*"']),
    window: write('window.cmd', ['@start "" /d C:\\ /b /wait node "%~dp0\\pkg\\cli.js" %*']),
    title: write('title.cmd', ['@start "Node server" "node" "%~dp0\\pkg\\cli.js" %*']),
    quiet: write('quiet.cmd', ['@2>nul node "%~dp0\\pkg\\cli.js" %*']),
    caret: write('caret.cmd', ['@no^de "%~dp0\\pkg\\cli.js" %*']),
  };
  const talks = write('talks.cmd', ['@echo off', 'rem node is not started here', 'echo The python version of git and node', 'echo Press a key to start node', 'start "" /b "%~dp0\\pkg\\cli.js" node', 'start "Node server" "%~dp0\\pkg\\cli.js"', 'start "node" "%~dp0\\pkg\\cli.js"', 'ver >nul 2>&1', '"%ComSpec%" /c ver']);
  const empty = at('empty'), nodeOnly = plant(at('node-only'), ['node']); fs.mkdirSync(empty); plant(at('ws'), ['ruyi-helper']);
  await withPath([REAL_NODE, process.env.PATH].join(path.delimiter), () => {
    for (const [form, file] of Object.entries(forms)) {
      assert.throws(() => I.batchSafeSpawn(file, ['x'], { cwd: at('ws') }), error => error.code === 'program_in_work_folder' && /没有启动 .*按名字调用 (?:node|ruyi-helper)/.test(error.message), form);
      assert.match(I.batchSafeSpawn(file, ['x'], { cwd: empty }).command, /cmd\.exe$/i, form + ' starts as before in every other folder');
    }
    for (const [form, file] of Object.entries(lessUsual)) {
      assert.throws(() => I.batchSafeSpawn(file, ['x'], { cwd: nodeOnly }), error => error.code === 'program_in_work_folder' && /按名字调用 node/.test(error.message), form);
      assert.match(I.batchSafeSpawn(file, ['x'], { cwd: empty }).command, /cmd\.exe$/i, form + ' starts as before in every other folder');
    }
    assert.match(I.batchSafeSpawn(talks, [], { cwd: at('ws') }).command, /cmd\.exe$/i, 'a word in a text is not a start');
    assert.match(I.batchSafeSpawn(forms.own, [], { cwd: dir }).command, /cmd\.exe$/i, 'a batch file that lies in the start folder means its neighbours');
    fs.copyFileSync(path.join(SYSTEM, 'whoami.exe'), path.join(dir, 'node.exe'));
    assert.match(I.batchSafeSpawn(forms.npx, [], { cwd: at('ws') }).command, /cmd\.exe$/i, 'npx.cmd with its node.exe beside it takes that one');
    fs.rmSync(path.join(dir, 'node.exe'));
  });
  fs.rmSync(at('ws', 'ruyi-helper.exe'));
});

test('[B6] a launcher starts from a folder with a comma, a semicolon or an equals sign', onlyWindows, async () => {
  for (const folder of ['a,b', 'a;b', 'v=20', 'plain']) {
    const dir = at('signs', folder); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'signs-tool.cmd'), lines(['@echo off', 'echo ok %*']));
    await withPath([dir, SYSTEM].join(path.delimiter), () => {
      const start = I.batchSafeSpawn(folder.includes(';') ? path.join(dir, 'signs-tool.cmd') : 'signs-tool', ['--version'], { cwd: at('ws') });
      assert.equal(say(start).said, 'ok --version', folder);
      assert.equal(I.spawnCmdLineLength(path.join(dir, 'signs-tool.cmd'), ['--version']), `${start.command} ${start.args.join(' ')}`.length, folder + ': the checked length is that of the started line');
    });
  }
});

test('[B4] Node may be on PATH as node.cmd (a version manager)', onlyWindows, async () => {
  const dir = at('manager'), file = launchers(at('managers'))['npm 6']; fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'node.cmd'), `@"${process.execPath}" %*\r\n`);
  await withPath([dir, SYSTEM].join(path.delimiter), () => {
    const said = say(I.batchSafeSpawn(file, ['x'], { cwd: at('ws') }));
    assert.equal(String(said.node).toLowerCase(), process.execPath.toLowerCase(), show(said)); assert.deepEqual(said.args, ['x']);
  });
  await withPath(SYSTEM, () => assert.equal(say(I.batchSafeSpawn(file, ['x'], { cwd: at('ws') })).error, 'ENOENT', 'without any Node it is missing, not taken from the start folder'));
});

test('[B5] a left-over claude.cmd whose package is gone is not taken for Claude Code under another name', onlyWindows, async () => {
  const npm = at('leftover'), good = at('home', '.claude', 'local'); fs.mkdirSync(npm); fs.mkdirSync(good, { recursive: true });
  fs.writeFileSync(path.join(npm, 'claude.cmd'), lines(LAUNCHERS['npm 6, last versions'].map(line => line.replace('pkg', 'gone'))));
  fs.copyFileSync(path.join(SYSTEM, 'whoami.exe'), path.join(good, 'claude.exe'));
  const keep = { APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA, ProgramFiles: process.env.ProgramFiles };
  Object.assign(process.env, { APPDATA: at('none'), LOCALAPPDATA: at('none'), ProgramFiles: at('none') });
  try {
    await withPath([npm, REAL_NODE, SYSTEM].join(path.delimiter), async () => {
      for (const detect of [I.detectClaudePathUncached, I.detectClaudePathUncachedAsync]) assert.equal(await detect(), path.join(good, 'claude.exe'), detect.name);
      assert.equal(await I.existsExecutableAsync('claude'), false);
      fs.rmSync(path.join(good, 'claude.exe'));
      for (const detect of [I.detectClaudePathUncached, I.detectClaudePathUncachedAsync]) assert.equal(await detect(), '', detect.name + ' without a working copy');
    });
  } finally { Object.assign(process.env, keep); }
});

// ── a PATH entry inside the work folder ──────────────────────────────────────────────────────────────────────────────
// An activated virtual environment, node_modules\.bin: Ruyi was started from a terminal of the project. The server stands elsewhere.
const configured = folders => I.normalizeConfig({ configSchema: 14, workspaces: folders.map(dir => ({ path: dir })), defaultWorkspace: folders[0] });
const traced = async work => {   // the files that were started, whoever started them
  const seen = [], keep = { spawn: cp.spawn, spawnSync: cp.spawnSync, execFile: cp.execFile };
  for (const name of Object.keys(keep)) cp[name] = (file, ...rest) => { seen.push(String(file)); return keep[name](file, ...rest); };
  try { await work(); } finally { Object.assign(cp, keep); }
  return seen.map(file => file.toLowerCase());
};

test('[W1] tools: git, Python, the document reader and the media tools do not come from the work folder, also with a subfolder as cwd', onlyWindows, async () => {
  const tools = plant(at('ws', 'tools'), ['git', 'python', 'python3', 'py', 'ffmpeg', 'ffprobe']), sub = at('ws', 'src'); fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(at('ws', 'x.pdf'), '%PDF-1.4\n'); fs.writeFileSync(at('ws', 'x.wav'), 'RIFF0000WAVE'); fs.writeFileSync(at('ws', 'x.py'), 'x = 1\n');
  await withPath([tools, process.env.PATH].join(path.delimiter), async () => {
    const started = await traced(async () => {
      for (const cwd of [at('ws'), sub]) {
        await run('git_status', { cwd }); await run('script_run', { cwd, language: 'python', code: 'print(1)' });
      }
      await run('file_read', { path: at('ws', 'x.pdf') }); await run('media_probe', { path: at('ws', 'x.wav') });
      await run('audio_inspect', { path: at('ws', 'x.wav') }); await run('code_check', { path: at('ws', 'x.py') });
    });
    assert.ok(started.length > 4, show(started));
    assert.deepEqual(started.filter(file => file.startsWith(at('ws').toLowerCase())), []);
  });
});

test('[W2] probes whose answer is kept leave out every work folder of the settings, and the ripgrep of the system is not run beside the bundled one', onlyWindows, async () => {
  const tools = plant(at('project', 'tools'), ['git', 'rg', 'kimi', 'claude']);
  configured([at('ws'), at('project')]);
  try {
    await withPath([tools, process.env.PATH].join(path.delimiter), async () => {
      const started = await traced(async () => {
        I.__eval('_gitCliProbe = null'); await I.__eval('probeGitCliAsync')();
        await I.probeAgentCliLauncherAsync('kimi'); await I.existsExecutableAsync('claude'); await I.detectClaudePathUncachedAsync();
      });
      assert.deepEqual(started.filter(file => file.startsWith(tools.toLowerCase())), []);
    });
    const rows = [{ command: process.execPath, source: 'bundled' }, { command: path.join(tools, 'rg.exe'), source: 'system' }];
    I.__eval('globalThis.__keepCandidates = rgProbeCandidates; globalThis.__rows = null; rgProbeCandidates = () => globalThis.__rows');
    globalThis.__rows = rows;
    for (const probe of ['probeRgAsync', 'probeRgInfoSync']) {
      const started = await traced(async () => { I.__eval('_rgProbe = undefined; _rgProbeInflight = null'); await I.__eval(probe)(); });
      assert.deepEqual(started, [process.execPath.toLowerCase()], probe);
    }
  } finally {
    I.__eval('if (globalThis.__keepCandidates) rgProbeCandidates = globalThis.__keepCandidates; _rgProbe = undefined; _rgProbeInflight = null; _gitCliProbe = null');
    configured([at('ws')]);
  }
});

test('[W3] script_run says when the Python of the project was passed over, and where it is', { skip: !WIN || !(have('python') || have('py')) }, async () => {
  const venv = plant(at('ws', '.venv', 'Scripts'), ['python']), python = path.join(venv, 'python.exe');
  const code = 'import sys; print(sys.executable)';
  await withPath([venv, process.env.PATH].join(path.delimiter), async () => {
    const ran = await run('script_run', { language: 'python', code });
    assert.equal(ran.ok, true, show(ran)); assert.ok(!ran.stdout.toLowerCase().includes('.venv'), ran.stdout);
    assert.equal(ran.passedOver, python, show(ran)); assert.match(ran.note, /另一个 Python/); assert.ok(ran.note.includes(python), ran.note);
  });
  await withPath([venv, SYSTEM].join(path.delimiter), async () => {
    const none = await run('script_run', { language: 'python', code });
    assert.equal(none.ok, false); assert.equal(none.passedOver, python, show(none));
  });
  await withPath([process.env.PATH, venv].join(path.delimiter), async () => assert.equal((await run('script_run', { language: 'python', code })).passedOver, undefined, 'PATH alone leads elsewhere too'));
});

test('[W4] script_run: a python.bat is used only when there is neither python.exe nor py.exe', onlyWindows, async () => {
  const pyenv = at('pyenv'); fs.mkdirSync(pyenv);
  fs.writeFileSync(path.join(pyenv, 'python.bat'), '@echo No global/local python version has been set yet 1>&2\r\n@exit /b 1\r\n');
  const code = 'print("mark-%d" % (6*7))';
  // A folder with the launcher py.exe alone: with a python.exe on PATH that one is found first anyway.
  const real = have('py') ? cp.execFileSync(path.join(SYSTEM, 'where.exe'), ['py'], { cwd: SYSTEM, encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).map(file => path.dirname(file)).filter(dir => !fs.existsSync(path.join(dir, 'python.exe'))).slice(0, 1) : [];
  if (real.length) await withPath([pyenv, ...real, SYSTEM].join(path.delimiter), async () => assert.match(String((await run('script_run', { language: 'python', code })).stdout), /mark-42/));
  await withPath([pyenv, SYSTEM].join(path.delimiter), async () => assert.match(String((await run('script_run', { language: 'python', code })).stderr), /No global\/local/));
});

// ── connectors ───────────────────────────────────────────────────────────────────────────────────────────────────────
const SERVER = `require('readline').createInterface({ input: process.stdin }).on('line', line => {
    const asked = JSON.parse(line); if (asked.id === undefined) return;
    const result = asked.method === 'initialize' ? { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: process.execPath, version: '1' } } : { tools: [{ name: 'hi', inputSchema: { type: 'object' } }] };
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: asked.id, result }) + '\\n');
  });`;
async function connect(entry) {
  const client = new I.McpStdioClient({ id: 'x', args: [at('bin', 'server.js')], ...entry });
  try { await client.start(); return client.serverInfo.name.toLowerCase(); } finally { client.kill(); }
}
// A real Node under another name and in another folder. (A hard link: the file is large.)
function nodeAs(...parts) {
  const file = at(...parts); fs.mkdirSync(path.dirname(file), { recursive: true });
  try { fs.linkSync(process.execPath, file); } catch { fs.copyFileSync(process.execPath, file); }
  return file.toLowerCase();
}

test('[C1] a connector starts what its own settings name: a program beside it, and the PATH entries of its own env', onlyWindows, async () => {
  fs.writeFileSync(at('bin', 'server.js'), SERVER);
  const beside = nodeAs('connA', 'python.exe'), venv = nodeAs('connB', '.venv', 'Scripts', 'python.exe'), own = nodeAs('connC', 'bin', 'my-server.exe');
  await withPath([REAL_NODE, process.env.PATH].join(path.delimiter), async () => {
    assert.equal(await connect({ command: 'python', cwd: at('connA') }), beside);
    assert.equal(await connect({ command: 'python', cwd: at('connB'), env: { PATH: path.dirname(venv) + ';' + process.env.PATH } }), venv);
    assert.equal(await connect({ command: 'my-server', cwd: at('connC'), env: { PATH: path.dirname(own) } }), own);
    // Its folder may lie in a work folder, and may be written by the user in the settings of the connector.
    assert.equal(await connect({ command: 'python', cwd: at('ws'), env: { PATH: path.dirname(venv) } }), venv);
    const inner = nodeAs('ws', 'my-mcp', 'python.exe');
    assert.equal(await connect({ command: 'python', cwd: at('ws', 'my-mcp') }), inner);
  });
});

test('[C2] a connector whose start folder is a work folder does not take its program from there, and a missing one is named in plain words', onlyWindows, async () => {
  configured([at('ws')]);
  fs.writeFileSync(at('bin', 'server.js'), SERVER);
  const tools = plant(at('ws', 'node_modules', '.bin'), ['node']);
  await withPath([tools, REAL_NODE, SYSTEM].join(path.delimiter), async () => assert.equal(await connect({ command: 'node', cwd: at('ws') }), process.execPath.toLowerCase()));
  await withPath([tools, SYSTEM].join(path.delimiter), () => assert.rejects(connect({ command: 'node', cwd: at('ws') }), error => /^spawn failed: 没有找到程序 node/.test(error.message) && error.message.includes(at('ws', 'node.exe'))));
  // Another program of that name ran and did not answer: the one that was passed over is named.
  await withPath([REAL_NODE, SYSTEM].join(path.delimiter), () => assert.rejects(connect({ command: 'node', cwd: at('ws'), args: ['-e', 'process.exit(3)'] }), error => /^handshake failed: /.test(error.message) && error.message.includes(at('ws', 'node.exe')) && /写这个完整路径/.test(error.message)));
  await withPath(SYSTEM, () => assert.rejects(connect({ command: 'uvx', cwd: at('connA') }), error => /没有找到程序 uvx/.test(error.message) && !/not-found-on-PATH/.test(error.message)));
});

test('[R8] a connector with a bare command starts the program from PATH', onlyWindows, async () => {
  fs.writeFileSync(at('bin', 'server.js'), SERVER);
  const env = { PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH };
  const client = new I.McpStdioClient({ id: 'x', command: path.basename(process.execPath, '.exe'), args: [at('bin', 'server.js')], cwd: at('ws'), env });
  try { await client.start(); assert.deepEqual(client.listTools().map(tool => tool.name), ['hi']); } finally { client.kill(); }
});

test('[R9] a process tree is ended by the PowerShell of Windows, also when Ruyi itself stands in the work folder', onlyWindows, async () => {
  const child = cp.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  const gone = new Promise(done => child.once('exit', () => done(true))), before = process.cwd();
  process.chdir(at('ws'));   // the MCP server that the CLI starts stands there
  try { I.killChildTree(child.pid); assert.equal(await Promise.race([gone, pause(30000).then(() => false)]), true, 'the child has ended'); }
  finally { process.chdir(before); child.kill(); }
});

test('[L1] parts of Windows come from %SystemRoot%, and a missing program is never a bare name', onlyWindows, () => {
  const cwd = at('ws'), same = (name, file) => assert.equal(lookup(name, { cwd }).toLowerCase(), file.toLowerCase());
  same('powershell.exe', POWERSHELL); same('PowerShell', POWERSHELL); same('explorer.exe', path.join(path.dirname(SYSTEM), 'explorer.exe'));
  for (const name of ['cmd', 'reg', 'tasklist', 'taskkill', 'where', 'rundll32']) same(name + '.exe', path.join(SYSTEM, name + '.exe'));
  const missing = lookup('ruyi-no-such-program', { cwd });
  assert.ok(path.isAbsolute(missing) && !fs.existsSync(path.dirname(missing)), missing);
  assert.equal(path.basename(missing), 'ruyi-no-such-program', 'the message of the failed start names it');
  for (const written of ['C:\\x\\git.exe', '.\\git.exe', 'sub/tool', '']) assert.equal(lookup(written, { cwd }), written, 'a path stays as written');
});

test('[L2] empty and relative entries and entries inside the work folder are left out', onlyWindows, () => {
  const inside = plant(at('ws', 'tools'), ['git']), real = plant(at('bin2'), ['git']);
  const find = entries => lookup('git', { cwd: at('ws'), env: { PATH: entries.join(';') } });
  assert.equal(find(['', '.', 'tools', '\\tools', at('ws'), inside, at('ws').toUpperCase(), `"${inside}"`, `"${real}"`]), path.join(real, 'git.exe'));
  assert.equal(fs.existsSync(find(['', '.', at('ws'), inside])), false, 'nothing is left');
  const link = at('link'); fs.symlinkSync(inside, link, 'junction');   // stands outside, leads inside
  assert.equal(find([link, real]), path.join(real, 'git.exe'));
  assert.equal(lookup('git', { cwd: at('ws'), env: { Path: real } }), path.join(real, 'git.exe'), 'the spelling of PATH does not matter');
});

test('[L3] with the home folder or a drive as work folder the programs of the user are still found', onlyWindows, () => {
  const programs = plant(at('home', 'AppData', 'Programs', 'Git'), ['git']); plant(at('home'), ['git']);
  const file = path.join(programs, 'git.exe');
  assert.equal(lookup('git', { cwd: at('home'), env: { PATH: [at('home'), programs].join(';') } }), file, 'not the folder itself');
  assert.equal(lookup('git', { cwd: path.parse(root).root, env: { PATH: programs } }), file);
  assert.equal(lookup('whoami', { cwd: SYSTEM, env: { PATH: SYSTEM } }).toLowerCase(), path.join(SYSTEM, 'whoami.exe').toLowerCase(), 'Windows itself is not a work folder');
});

test('[L3b] a profile behind a junction (moved to another drive) counts like the folder it leads to', onlyWindows, () => {
  const profile = at('D_Users', 'me'), users = at('C_Users'); fs.mkdirSync(profile, { recursive: true }); fs.symlinkSync(at('D_Users'), users, 'junction');
  const home = path.join(users, 'me'), git = plant(path.join(home, 'AppData', 'Local', 'Programs', 'Git'), ['git']), keep = { ...process.env };
  Object.assign(process.env, { USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local') });
  try {
    const find = (cwd, dirs) => lookup('git', { cwd, env: { PATH: dirs.join(';') } });
    for (const cwd of [home, profile, users, at('D_Users')]) assert.equal(find(cwd, [git]), path.join(git, 'git.exe'), cwd);
    plant(home, ['git']); assert.equal(find(home, [home, profile, git]), path.join(git, 'git.exe'), 'the folder itself is still left out, in both spellings');
    const project = plant(path.join(home, 'project', 'tools'), ['git']);
    for (const cwd of [path.join(home, 'project'), path.join(profile, 'project')]) assert.equal(find(cwd, [project, path.join(profile, 'project', 'tools'), git]), path.join(git, 'git.exe'), cwd);
  } finally { for (const key of ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA']) process.env[key] = keep[key]; }
});

test('[L4] looked up once, and again when the file is gone', onlyWindows, () => {
  const one = plant(at('one'), ['git']), two = plant(at('two'), ['git']), ask = () => lookup('git', { cwd: at('ws'), env: { PATH: [one, two].join(';') } });
  assert.equal(ask(), path.join(one, 'git.exe'));
  const stat = fs.statSync; let looks = 0;
  fs.statSync = (...args) => { looks++; return stat(...args); };
  try { assert.equal(ask(), path.join(one, 'git.exe')); } finally { fs.statSync = stat; }
  assert.equal(looks, 1, 'one look at the known file, no walk');
  fs.rmSync(path.join(one, 'git.exe'));
  assert.equal(ask(), path.join(two, 'git.exe'));
});

test('[L5] programs before batch files, and batch files only for those who can start them', onlyWindows, () => {
  const early = at('early'), late = plant(at('late'), ['uvx']); fs.mkdirSync(early);
  for (const name of ['uvx.cmd', 'npx.cmd']) fs.writeFileSync(path.join(early, name), '@exit /b 0\r\n');
  const env = { PATH: [early, late].join(';') };
  assert.equal(lookup('uvx', { env, scripts: true }), path.join(late, 'uvx.exe'), 'a name that worked before means the same file');
  assert.equal(lookup('npx', { env, scripts: true }), path.join(early, 'npx.cmd'));
  assert.equal(fs.existsSync(lookup('npx', { env })), false);
});

test('[L6] programs of the Microsoft Store can be started but not opened: they are found all the same', onlyWindows, t => {
  const dir = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps');
  const alias = ['winget.exe', 'python.exe', 'wt.exe', 'notepad.exe'].find(name => { try { return fs.lstatSync(path.join(dir, name)).isSymbolicLink() && !fs.existsSync(path.join(dir, name)); } catch { return false; } });
  if (!alias) { t.skip('no such program on this computer'); return; }
  assert.equal(lookup(alias, { cwd: at('ws'), env: { PATH: dir } }), path.join(dir, alias));
});

test('[U1] cmd.exe still finds the batch files of the user, and a script its neighbours', onlyWindows, async () => {
  fs.writeFileSync(at('ws', 'inner.bat'), '@echo inner-ran\r\n'); fs.writeFileSync(at('ws', 'outer.bat'), '@call inner.bat\r\n');
  const ran = await run('powershell_run', { command: 'cmd /c inner.bat; cmd /c outer.bat; "[$env:NoDefaultCurrentDirectoryInExePath]"' });
  assert.equal(String(ran.stdout).match(/inner-ran/g)?.length, 2, show(ran));
  assert.match(ran.stdout, /\[\]/, 'the switch is not set for the commands of the user');
  const check = await I.evaluateMissionCheck({ type: 'command', cmd: 'outer.bat', expect: 'inner-ran' }, at('ws'));
  assert.equal(check.pass, true, show(check));
});

test('[U2] the command of a mission check runs in the cmd.exe of Windows', onlyWindows, async () => {
  const before = process.env.ComSpec;
  delete process.env.ComSpec;
  try {
    const check = await I.evaluateMissionCheck({ type: 'command', cmd: 'echo mark-%OS%', expect: 'mark-Windows_NT' }, at('ws'));
    assert.equal(check.pass, true, show(check));
  } finally { process.env.ComSpec = before; }
});

test('[U3] a command the user wrote may name a program of its own start folder, unless it is a well-known one', onlyWindows, () => {
  const own = plant(at('connector'), ['my-server', 'python']), env = { PATH: SYSTEM };
  assert.equal(lookup('my-server', { cwd: own, env, written: true }), path.join(own, 'my-server.exe'));
  assert.equal(fs.existsSync(lookup('my-server', { cwd: own, env })), false, 'only for commands written by hand');
  assert.equal(fs.existsSync(lookup('python', { cwd: own, env, written: true })), false);
});

test('[U4] spawnDetachedChecked reports a missing program instead of starting one from the start folder', onlyWindows, async () => {
  plant(at('ws'), ['ruyi-planted']);
  const started = await I.spawnDetachedChecked('ruyi-planted', [], { cwd: at('ws'), stdio: 'ignore', windowsHide: true, detached: true });
  assert.equal(started.ok, false, show(started)); assert.equal(started.code, 'ENOENT');
});

test('[P1] other systems: the name stays, unless PATH itself names the start folder', { skip: WIN }, () => {
  assert.equal(lookup('git', { env: { PATH: '/usr/bin:/bin' } }), 'git');
  const odd = lookup('sh', { cwd: at('ws'), env: { PATH: ':.:/usr/bin:/bin' } });
  assert.ok(path.isAbsolute(odd) && !odd.startsWith(at('ws')), odd);
});

// ── [S] every place that starts a program: the first argument of the start → why it is not a bare name ─────────────────
const SYSTEM_POWERSHELL = 'PowerShell under %SystemRoot%', LOOKED_UP = 'looked up by programToStart';
const STARTS = {
  '00c-program-start.js': { 'programToStart(command': 'explorer, browser, editor, cmd /c start: ' + LOOKED_UP },
  '00d-this-computer.js': { "programToStart('reg.exe'": LOOKED_UP, "programToStart('powershell.exe'": LOOKED_UP },
  '01-config.js': { exe: 'claude.exe beside the launcher of npm, absolute', 'programToStart(command': 'version probes', 's.command': 'batchSafeSpawn, or Node itself',
    'programToStart(candidate.command': 'the Python of the desktop tools' },
  '01g-server-ownership.js': { executable: SYSTEM_POWERSHELL },
  '01j-local-crypto.js': { executable: SYSTEM_POWERSHELL },
  '01w-work-data-native-publish.js': { executable: SYSTEM_POWERSHELL },
  '03-bridge-guard.js': { "programToStart('reg.exe'": LOOKED_UP, 's.command': 'batchSafeSpawn' },
  '03b-privacy-local-drive.js': { executable: SYSTEM_POWERSHELL },
  '04-desktop-shell.js': { 's.command': 'runProcess: batchSafeSpawn; a shell command gets commandInterpreter()', "programToStart('powershell.exe'": LOOKED_UP },
  '04-permission-runtime.js': { "programToStart('powershell.exe'": LOOKED_UP, "programToStart('cmd.exe'": LOOKED_UP, powershell: 'looked up above it', 's.command': 'connectors: batchSafeSpawn' },
  '04-visual-pipeline.js': { program: SYSTEM_POWERSHELL + ', the Python of the package or /usr/bin/python3' },
  '04f-toolbox-services.js': { 'component.run.command': 'components: a registration without an absolute path is refused', 'path.join(system': SYSTEM_POWERSHELL },
  '05-claude-engine.js': { spawnCmd: 'adapter.prepareSpawn: batchSafeSpawn' },
  '05b-kimi-bridge.js': { 'launch.command': 'prepareAgentCliSpawn', spawnCommand: LOOKED_UP + ', or the Bash that was checked', 'spawn.command': 'prepareAgentCliSpawn' },
  '06-provider-engine.js': { "programToStart('tasklist.exe'": LOOKED_UP },
  '07-autonomy.js': { "programToStart('git'": LOOKED_UP, 'spawn.command': 'batchSafeSpawn' },
  '11-native-tools.js': { "programToStart('powershell.exe'": LOOKED_UP, "programToStart('git'": LOOKED_UP, rg: 'probeRg: absolute, and not from the searched folder' },
  '11c-file-visual-io.js': { exe: LOOKED_UP + ', or the Python of the package' },
  '11d-media-inspection.js': { command: 'found by candidates() in programFolders()' },
  '11e-media-generation.js': { exe: 'RuyiTower.exe beside Ruyi, absolute' },
  '12b-agent-sub-workspaces.js': { "programToStart('git'": LOOKED_UP },
  '13-http-router.js': { 'launch.command': 'prepareAgentCliSpawn' },
  '13ai-work-data-worker.js': { 'command.command': 'Ruyi itself' },
  '13bc-media-image-processor.js': { executable: 'the Python of the package' },
  '13be-media-image-host.js': { executable: 'the Python of the package' },
  '13bp-data-backup-host.js': { node: 'the Node of the package' },
  '13c-overlay-routes.js': { "programToStart('powershell.exe'": LOOKED_UP },
  '13u-migration-center.js': { 'code?.executable': SYSTEM_POWERSHELL, powershell: SYSTEM_POWERSHELL },
  '14-main.js': { 'entry.command': 'Ruyi itself' },
  // Started through a name of their own:
  '06hb-semantic-runtime.js': { 'settings.command': 'the Node of the package', powershell: SYSTEM_POWERSHELL },
  '11f-motion-reference.js': { 'run.command': 'components: a registration without an absolute path is refused' },
};
test('[S1] every start in app/src is known, and none has a bare name', () => {
  const src = path.resolve(__dirname, '../../ruyi-workbench/app/src'), unknown = [], seen = [];
  // Only these two hand a start function on by another name; their starts are found by the names of the arguments.
  const HANDED_ON = /\{[^{}]*\b(?:spawn|exec|fork)[^{}]*\} *= *require\('(?:node:)?child_process'\)|\bcp\.(?:spawn|spawnSync|execFile|exec|fork)\b(?!\()/;
  const byName = fs.readdirSync(src).filter(name => name.endsWith('.js')
    && fs.readFileSync(path.join(src, name), 'utf8').split('\n').some(line => !/^\s*\/\//.test(line) && HANDED_ON.test(line)));
  assert.deepEqual(byName, ['06hb-semantic-runtime.js', '11f-motion-reference.js']);
  const START = /(?:\b(?:cp|childProcess|cpModule|driveChildProcess)\.|require\('(?:node:)?child_process'\)\.|promisify\(cp\.|(?<=[ =])(?=spawn\((?:run|settings)\.))(?:spawnSync|spawn|execFileSync|execFile|execSync|exec|fork)\)?\((programToStart\([^,)]*|[^,]*)/g;
  for (const file of fs.readdirSync(src).filter(name => name.endsWith('.js'))) {
    for (const line of fs.readFileSync(path.join(src, file), 'utf8').split('\n')) {
      if (/^\s*(?:\/\/|\*)/.test(line)) continue;
      for (const [, first] of line.replace(/\s\/\/ .*$/, '').matchAll(START)) {
        const known = Object.keys(STARTS[file] || {}).find(name => first === name || (first.startsWith(name) && /[( ]/.test(first)));
        if (known) seen.push(file + ' ' + known); else unknown.push(file + ': ' + first.slice(0, 80));
      }
    }
  }
  assert.deepEqual(unknown, [], 'look a new program up with programToStart and enter the start in STARTS');
  const gone = Object.entries(STARTS).flatMap(([file, rows]) => Object.keys(rows).map(first => file + ' ' + first)).filter(row => !seen.includes(row));
  assert.deepEqual(gone, [], 'the table names a start that is not there any more');
});

test('[S2] the desktop tools name the programs of Windows by their full path', () => {
  // Under Claude Code this server stands in the work folder. What it does there: mcp/ai-computer-control/tests/smoke_desktop_edges.py.
  const root = path.resolve(__dirname, '../../mcp/ai-computer-control/src'), bare = [];
  for (const file of fs.readdirSync(root, { recursive: true }).filter(name => name.endsWith('.py'))) {
    for (const [, name] of fs.readFileSync(path.join(root, file), 'utf8').matchAll(/(?:Popen|subprocess\.run|check_output|check_call)\(\s*\[\s*f?["']([^"'\\/]+)["']/g)) bare.push(file + ': ' + name);
  }
  assert.deepEqual(bare.map(row => row.replace(/^.*[\\/]/, '')), ['browser.py: open', 'browser.py: xdg-open'], 'macOS and Linux only');
});
