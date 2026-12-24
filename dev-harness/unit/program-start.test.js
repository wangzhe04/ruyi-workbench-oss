'use strict';
// Programs that Ruyi starts by their name (00c-program-start.js).
// Windows and Node look for a bare name in the start folder of the child first. A git.exe or powershell.exe in the user's work
// folder was therefore started instead of the real one: by git_status in every mode, and by the baseline of a turn without any
// tool call. The stand-ins planted here are copies of whoami.exe: harmless, and easy to tell from the real programs.
//   [R] real tools in a folder full of stand-ins; [L] the lookup itself; [U] what users write keeps working; [S] a lock on the sources.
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
  'evaluateMissionCheck', 'spawnDetachedChecked', 'killAllShellSessions', 'killChildTree'], { withEval: true });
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

test('[R8] a connector with a bare command starts the program from PATH', onlyWindows, async () => {
  fs.writeFileSync(at('bin', 'server.js'), `require('readline').createInterface({ input: process.stdin }).on('line', line => {
    const asked = JSON.parse(line); if (asked.id === undefined) return;
    const result = asked.method === 'initialize' ? { protocolVersion: '2024-11-05', capabilities: {}, serverInfo: { name: 'x', version: '1' } } : { tools: [{ name: 'hi', inputSchema: { type: 'object' } }] };
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: asked.id, result }) + '\\n');
  });`);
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
  for (const name of ['cmd', 'reg', 'tasklist', 'taskkill', 'where']) same(name + '.exe', path.join(SYSTEM, name + '.exe'));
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
  '04f-toolbox-services.js': { 'component.run.command': 'components: a registration without an absolute path is refused' },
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
