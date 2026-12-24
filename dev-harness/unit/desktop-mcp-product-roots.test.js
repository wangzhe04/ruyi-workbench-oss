'use strict';
// Where the program looks for the desktop component it brings itself (01-config desktopMcpProductRoots).
//   [R1] An unpacked release looks only into its own folder: a folder mcp beside it is neither started nor reported. Also when node.exe
//        is missing in it (RuyiDesktop.exe then uses the Node on PATH), and for Ruyi.exe, whose __dirname lies in the compile snapshot.
//   [R2] A release with the component inside finds it. A checkout finds the one in the repository. AI_COMPUTER_CONTROL_HOME still counts.
//   [R3] The packaging script, the sign of a checkout, is copied into no package and no overlay.
// Every program start of the finder is recorded and refused in the child process, so nothing here runs a Python.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const WB = path.resolve(__dirname, '../../ruyi-workbench');
const SERVER = process.env.RUYI_TEST_SERVER_JS ? path.resolve(process.env.RUYI_TEST_SERVER_JS) : path.join(WB, 'app', 'server.js');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-product-roots-'));
after(() => fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));

const put = (file, text = '') => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
function component(root) {
  put(path.join(root, 'src', 'ai_computer_control', 'server.py'));
  put(path.join(root, 'python_embed', 'python.exe'), 'not a program');
  return root;
}
const CHILD = path.join(scratch, 'child.js');
put(CHILD, `
  const cp = require('child_process'), path = require('path');
  if (process.env.TEST_AS_EXE) { process.pkg = {}; process.execPath = process.env.TEST_AS_EXE; }
  const started = [];
  cp.execFile = (command, args, options, done) => { started.push(command); process.nextTick(done, Error('refused by the test')); return {}; };
  cp.spawnSync = command => { started.push(command); return { error: Error('refused by the test') }; };
  const { ensureDesktopMcpWarm, desktopControlComponentOnDisk } = require(${JSON.stringify(path.resolve(__dirname, '../lib/server-internals'))})
    .loadServerInternals(['ensureDesktopMcpWarm', 'desktopControlComponentOnDisk']);
  (async () => {
    await ensureDesktopMcpWarm({ desktopMcp: { enabled: true, command: '', args: [], cwd: '', autodetect: true } });
    process.stdout.write('\\n@@' + JSON.stringify({ started: [...new Set(started.filter(command => path.isAbsolute(command)))], onDisk: desktopControlComponentOnDisk() }));
    process.exit(0);
  })();
`);
let count = 0;
// layout(folder) prepares the folder around the program and returns where app/server.js goes and what to set in the environment.
function look(layout) {
  const folder = path.join(scratch, 'case-' + ++count), home = path.join(folder, 'home');
  const { program, env = {} } = layout(folder);
  const server = path.join(program, 'app', 'server.js');
  fs.mkdirSync(path.dirname(server), { recursive: true });
  fs.copyFileSync(SERVER, server);
  for (const dir of ['data', 'temp', 'local', 'roaming']) fs.mkdirSync(path.join(home, dir), { recursive: true });
  const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(PYTHON|AI_COMPUTER_CONTROL_HOME|RUYI_|WCW_|WIN_CLAUDE|NODE_OPTIONS)/i.test(key)));
  const out = cp.spawnSync(process.execPath, [CHILD], { encoding: 'utf8', timeout: 120000, windowsHide: true, env: { ...clean,
    RUYI_TEST_SERVER_JS: server, RUYI_HOME: path.join(home, 'data'), USERPROFILE: home, HOME: home, LOCALAPPDATA: path.join(home, 'local'),
    APPDATA: path.join(home, 'roaming'), TEMP: path.join(home, 'temp'), TMP: path.join(home, 'temp'), TMPDIR: path.join(home, 'temp'), ...env } });
  assert.match(out.stdout, /@@/, out.stderr);
  const result = JSON.parse(out.stdout.split('@@')[1]);
  const real = fs.realpathSync.native(folder);
  return { ...result, started: result.started.map(file => path.relative(fs.existsSync(file) ? real : folder, fs.existsSync(file) ? fs.realpathSync.native(file) : file).replace(/\\/g, '/'))
    .filter(file => !file.startsWith('../') && !path.isAbsolute(file)) };   // a Python that is installed on this computer is looked up too, and is not the question here
}
const NEIGHBOUR = 'drive/mcp/ai-computer-control', PYTHON = '/python_embed/python.exe';
const release = (folder, { node = true } = {}) => {
  const program = path.join(folder, 'drive', 'Ruyi');
  put(path.join(program, 'package.json'), '{}');
  put(path.join(program, 'tools', 'motion-studio.js'));
  if (node) put(path.join(program, 'runtime', 'node', 'node.exe'), 'not a program');
  component(path.join(folder, NEIGHBOUR));
  return program;
};

test('[R1] a release looks into its own folder only', () => {
  for (const node of [true, false]) {
    assert.deepEqual(look(folder => ({ program: release(folder, { node }) })), { started: [], onDisk: false }, node ? 'package' : 'package without node.exe');
  }
});

test('[R1] Ruyi.exe looks into the folder it lies in only', () => {
  // The program text lies in snapshot/app, the exe in the release folder. Neighbours are planted at both.
  const seen = look(folder => {
    const exe = path.join(release(folder), 'Ruyi.exe');
    component(path.join(folder, 'mcp', 'ai-computer-control'));
    return { program: path.join(folder, 'snapshot'), env: { TEST_AS_EXE: exe } };
  });
  assert.deepEqual(seen, { started: [], onDisk: false });
  const own = look(folder => {
    const root = release(folder); component(path.join(root, 'mcp', 'ai-computer-control'));
    return { program: path.join(folder, 'snapshot'), env: { TEST_AS_EXE: path.join(root, 'Ruyi.exe') } };
  });
  assert.deepEqual(own, { started: ['drive/Ruyi/mcp/ai-computer-control' + PYTHON], onDisk: true });
});

test('[R2] the component inside the release, in the repository and in the configured folder is found', () => {
  const full = look(folder => { const program = release(folder); component(path.join(program, 'mcp', 'ai-computer-control')); return { program }; });
  assert.deepEqual(full, { started: ['drive/Ruyi/mcp/ai-computer-control' + PYTHON], onDisk: true });
  const checkout = look(folder => {
    const program = path.join(folder, 'drive', 'ruyi-workbench');
    put(path.join(program, 'tools', 'package-offline.ps1'));
    component(path.join(folder, NEIGHBOUR));
    return { program };
  });
  assert.deepEqual(checkout, { started: [NEIGHBOUR + PYTHON], onDisk: true });
  const chosen = look(folder => ({ program: release(folder), env: { AI_COMPUTER_CONTROL_HOME: component(path.join(folder, 'chosen')) } }));
  assert.deepEqual(chosen, { started: ['chosen' + PYTHON], onDisk: false });
});

test('[R3] the sign of a checkout goes into no package', () => {
  const script = fs.readFileSync(path.join(WB, 'tools', 'package-offline.ps1'), 'utf8');
  assert.doesNotMatch(script, /package-offline\.ps1/, 'the packaging script does not copy itself');
  assert.doesNotMatch(script, /Copy-Item[^\r\n]*\(Join-Path \$root ["']tools["']\)/, 'tools/ is copied file by file');
  const { PAYLOAD_FILES, OPTIONAL_PAYLOAD_FILES } = require(path.join(WB, 'tools', 'build-overlay.js'));
  assert.ok(![...PAYLOAD_FILES, ...OPTIONAL_PAYLOAD_FILES].includes('tools/package-offline.ps1'));
});
