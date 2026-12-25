'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fixtureChildEnv } = require('../lib/fixture-home');
Object.assign(process.env, fixtureChildEnv());
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-owner-unit-'));
process.env.RUYI_HOME = path.join(root, 'data');
process.env.WIN_CLAUDE_WORKBENCH_HOME = process.env.RUYI_HOME;
const { ServerOwnership: ownership } = require('../lib/server-internals').loadServerInternals(['ServerOwnership']);
after(() => fs.rmSync(root, { recursive: true, force: true }));

test('OS gate is exclusive; repeated old release cannot release a new owner', async () => {
  const dir = path.join(root, 'exclusive');
  const old = await ownership.acquire([dir]);
  await assert.rejects(ownership.acquire([dir]), { code: 'DATA_ROOT_IN_USE' });
  await old.release();
  const current = await ownership.acquire([dir]);
  try {
    await old.release();
    await assert.rejects(ownership.acquire([dir]), { code: 'DATA_ROOT_IN_USE' });
  } finally { await current.release(); }
});

test('canonical roots collapse junctions and missing leaves without creating directories', async () => {
  const real = path.join(root, 'real');
  const alias = path.join(root, 'alias');
  fs.mkdirSync(real);
  fs.symlinkSync(real, alias, 'junction');
  assert.equal(await ownership.canonicalRoot(alias), await ownership.canonicalRoot(real));
  const missing = path.join(alias, 'not-created', 'child');
  assert.equal(await ownership.canonicalRoot(missing), path.join(await ownership.canonicalRoot(real), 'not-created', 'child'));
  assert.equal(fs.existsSync(missing), false);
  if (process.platform === 'win32') assert.equal(await ownership.canonicalRoot(real.toUpperCase()), await ownership.canonicalRoot(real));
});

test('protocol selection retains Node 20.0 and non-Linux POSIX compatibility', () => {
  assert.match(ownership.endpointFor('root', 'win32', '20.0.0'), /^\\\\\.\\pipe\\ruyi-serve-/);
  assert.equal(ownership.endpointFor('root', 'linux', '20.8.0')[0], '\0');
  assert.equal(ownership.endpointFor('root', 'linux', '24.0.0')[0], '\0');
  assert.match(ownership.endpointFor('root', 'linux', '20.7.0'), /\.sock$/);
  assert.match(ownership.endpointFor('root', 'darwin', '24.0.0'), /\.sock$/);
});

test('unknown legacy runtime blocks without modifying files and releases the acquired gate', async () => {
  const dir = path.join(root, 'unknown');
  fs.mkdirSync(dir);
  const file = path.join(dir, 'runtime.json');
  fs.writeFileSync(file, '{"port":1}'); // whole, and it names nobody: not what a power cut leaves
  await assert.rejects(ownership.acquire([dir]), { code: 'DATA_ROOT_OWNER_UNKNOWN' });
  assert.equal(fs.readFileSync(file, 'utf8'), '{"port":1}');
  fs.unlinkSync(file);
  const lease = await ownership.acquire([dir]);
  await lease.release();
});

test('private Windows preserved acquisition still applies the legacy PID gate', {skip:process.platform!=='win32'}, async () => {
  const dir = path.join(root, 'preserved-runtime');
  fs.mkdirSync(dir);
  const file = path.join(dir, 'runtime.json');
  fs.writeFileSync(file, '{"port":1}'); // the ordinary reader would refuse this one
  const saved = ownership.Hooks.readLegacyRuntimePreserved;
  const reads = [];
  try {
    ownership.Hooks.readLegacyRuntimePreserved = async selected => {
      reads.push(selected);
      return JSON.stringify({pid:process.pid});
    };
    const lease = await ownership.acquire([dir],{preserveRuntime:true});
    try {
      assert.equal(ownership.owns(lease,await ownership.canonicalRoot(dir)),true);
      assert.deepEqual(reads,[path.join(await ownership.canonicalRoot(dir),'runtime.json')]);
    } finally { await lease.release(); }
    await assert.rejects(ownership.acquire([dir]),{code:'DATA_ROOT_OWNER_UNKNOWN'});
    ownership.Hooks.readLegacyRuntimePreserved = async () => undefined; // no text is a failed read, not an empty record
    await assert.rejects(ownership.acquire([dir],{preserveRuntime:true}),{code:'DATA_ROOT_OWNER_UNKNOWN'});
  } finally { ownership.Hooks.readLegacyRuntimePreserved = saved; }
});

// 155 §4.3-5: "already in use" right after closing. The old server has stopped answering but still winds down, or Windows
// has reported it gone before it closed its handles. Neither is a second instance.
const net = require('node:net'), cp = require('node:child_process');
// The name of the lock as the product makes it: Windows folds the letters of a folder, Linux does not.
const lockOf = async dir => ownership.endpointFor(await ownership.canonicalRoot(dir));
const open = new Set(); after(() => { for (const server of open) server.close(); });   // a red check must not keep the file alive
const hold = async (held, dir) => { const name = await lockOf(dir); open.add(held); held.once('close', () => open.delete(held)); held.unref(); await new Promise((resolve, reject) => { held.once('error', reject); held.listen(name, resolve); }); };
const listening = answer => new Promise(resolve => { const server = net.createServer(socket => { socket.on('error', () => {}); if (answer) socket.once('data', () => socket.end('HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n')); }).listen(0, '127.0.0.1', () => resolve(server)); });
const idle = () => { const child = cp.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { windowsHide: true, stdio: 'ignore' }); after(() => child.kill()); return child; };
const record = (dir, value) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'runtime.json'), typeof value === 'string' ? value : JSON.stringify(value)); };
const timed = async work => { const from = Date.now(); let error = null; try { await (await work()).release(); } catch (caught) { error = caught; } return { ms: Date.now() - from, code: error?.code }; };
test('a start waits for a holder that is leaving, and takes the folder the moment it lets go', async () => {
  const gone = idle(), closing = idle(), free = await listening(), port = free.address().port;
  await new Promise(resolve => free.close(resolve)); await new Promise(resolve => { gone.once('exit', resolve); gone.kill(); });
  for (const [name, holder] of [['ended', { pid: gone.pid, port }], ['closing', { pid: closing.pid, port }]]) {
    const dir = path.join(root, 'leaving-' + name); record(dir, holder); const held = net.createServer();
    await hold(held, dir);
    assert.equal((await timed(() => ownership.acquire([dir]))).code, 'DATA_ROOT_IN_USE', 'only a start asks for the wait');
    let freed = 0; setTimeout(() => { record(dir, { pid: gone.pid, port }); freed = Date.now(); held.close(); }, 700);
    const result = await timed(() => ownership.acquire([dir], { leavingMs: 15000 }));
    assert.equal(result.code, undefined, name + ' ' + result.code); assert.ok(freed && result.ms >= 600 && result.ms < 6000, name + ' ' + result.ms);
  }
});
// The record of the last server stays on the disk after a normal end, so nearly every folder names a process that is gone.
test('the lock says who holds it: only one that is closing is waited for, whatever the record says', async () => {
  const gone = idle(); await new Promise(resolve => { gone.once('exit', resolve); gone.kill(); });
  const dir = path.join(root, 'says'); record(dir, { pid: gone.pid, port: 1 });
  const lease = await ownership.acquire([dir]); let refused; try { refused = await timed(() => ownership.acquire([dir], { leavingMs: 15000 })); } finally { await lease.release(); }
  assert.equal(refused.code, 'DATA_ROOT_IN_USE'); assert.ok(refused.ms < 900, 'a Ruyi that still starts, a command or the maintenance worker: at once, not after ' + refused.ms);
  for (const [said, freeAt] of [['closing', 700], ['closing', 0], ['', 0]]) {
    const held = net.createServer(socket => { socket.on('error', () => {}); socket.end(said); }); await hold(held, dir);
    if (freeAt) setTimeout(() => held.close(), freeAt); let result; try { result = await timed(() => ownership.acquire([dir], { leavingMs: said ? 4000 : 15000 })); } finally { if (held.listening) held.close(); }
    if (freeAt) assert.equal(result.code, undefined, 'one that says so is waited for'); else { assert.equal(result.code, 'DATA_ROOT_IN_USE'); assert.ok(said ? result.ms >= 3900 : result.ms >= 2900 && result.ms < 7000, JSON.stringify([said, result])); }
  }
});
test('closing for a while, then gone, then free: the patience for the handles begins when the process is gone', async () => {
  const gone = idle(); await new Promise(resolve => { gone.once('exit', resolve); gone.kill(); }); const dir = path.join(root, 'long'); record(dir, { pid: gone.pid, port: 1 });
  let word = 'closing'; const held = net.createServer(socket => { socket.on('error', () => {}); socket.end(word); }); await hold(held, dir);
  setTimeout(() => { word = ''; }, 3500); setTimeout(() => held.close(), 4300);
  let result; try { result = await timed(() => ownership.acquire([dir], { leavingMs: 15000 })); } finally { if (held.listening) held.close(); }
  assert.equal(result.code, undefined, 'after ' + result.ms); assert.ok(result.ms >= 4200 && result.ms < 9000, String(result.ms));
});
// The one that closes may still be exchanging the data folder. A start that looks for an unfinished move first finds the
// folder taken, skips it, waits, and would then open a half-moved or empty folder.
test('a start waits for the one that closes before it looks for an unfinished move of the data', async () => {
  const { functionBlock } = require('../lib/source-slice'), source = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/14-main.js'), 'utf8');
  {
    const events = [], context = { dataRoot: () => 'D', console, DesktopLifetimeHooks: { connect: async () => events.push('connect') }, DataBackupHooks: { finishAtStart: async () => events.push('finish') },
      ServerOwnership: { waitForClosing: async roots => { events.push('wait ' + roots); } },
      preflightWorkDataBoot: async () => events.push('preflight'), startWorkbenchServe: async () => events.push('serve') };
    await require('node:vm').runInNewContext(functionBlock(source, 'serveWithWorkDataBootRecovery') + '\nserveWithWorkDataBootRecovery', context)({});
    assert.deepEqual(events, ['connect', 'wait D', 'finish', 'preflight', 'serve']);
  }
  const dir = path.join(root, 'first'); fs.mkdirSync(dir); const held = net.createServer(socket => { socket.on('error', () => {}); socket.end('closing'); });
  await hold(held, dir); setTimeout(() => held.close(), 700);
  const from = Date.now(); assert.equal(await ownership.waitForClosing([dir]), undefined); assert.ok(Date.now() - from >= 600); await (await ownership.acquire([dir])).release();
  const lease = await ownership.acquire([dir]); try { const at = Date.now(); await ownership.waitForClosing([dir]); assert.ok(Date.now() - at < 900, 'one that does not close is not waited for, and refused by the start itself'); } finally { await lease.release(); }
  for (const name of ['13-http-router', '13au-work-data-runtime-host']) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', name + '.js'), 'utf8'), /leavingMs|waitForClosing/, 'only there');
});
// A start knows the place of the data from the moment it was loaded. If the one that closes moves the data, that is out of date.
test('one that moves the data, or has moved it, never says that it closes; a start that waited lets the other handles close too', async () => {
  const { constBlock } = require('../lib/source-slice'), source = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/01g-server-ownership.js'), 'utf8');
  const own = require('node:vm').runInNewContext(constBlock(source, 'ServerOwnership') + '\nServerOwnership', { require, process, console: { log() {} }, Buffer }), dir = path.join(root, 'moves'); fs.mkdirSync(dir);
  const lease = await own.acquire([dir]), endpoint = await lockOf(dir), ask = () => new Promise((resolve, reject) => { let said = ''; const socket = net.connect(endpoint); socket.on('data', part => { said += part; }); socket.once('error', reject); socket.once('close', () => resolve(said)); });
  try {
    assert.equal(await ask(), 'holds'); own.announceClosing(); assert.equal(await ask(), 'closing');
    let moves = true; own.Hooks.dataMoves = () => moves; assert.equal(await ask(), 'holds'); moves = false; assert.equal(await ask(), 'closing');
    let free = 0; setTimeout(() => { free = Date.now(); void lease.release(); }, 400); await ownership.waitForClosing([dir]); assert.ok(free && Date.now() - free >= 450, String(Date.now() - free));
  } finally { await lease.release(); }
  // The backup says so while a job runs and from a move on until the restart.
  const host = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/13bp-data-backup-host.js'), 'utf8'); assert.match(host, /ServerOwnership\.Hooks\.dataMoves = \(\) => job\?\.state === 'running' \|\| Boolean\(home\.restart\(\)\);/);
});
// Two starts meet: one asks while the other lets go. Seen once as a start that ended without a word, exit code 0.
test('whoever asks and never hangs up does not hold up the release', async () => {
  const dir = path.join(root, 'asked'); fs.mkdirSync(dir); const lease = await ownership.acquire([dir]);
  const socket = net.connect({ path: await lockOf(dir), allowHalfOpen: true }); socket.on('error', () => {});
  try { assert.equal(String(await new Promise(resolve => socket.once('data', resolve))), 'holds'); const from = Date.now(); await lease.release(); assert.ok(Date.now() - from < 700, String(Date.now() - from)); }
  finally { socket.destroy(); }
});
test('a holder that answers, or that nobody knows, is refused at once; one that never leaves, after the wait', async () => {
  const alive = idle(), web = await listening(true), stuck = await listening(false), silent = await listening(), port = silent.address().port; await new Promise(resolve => silent.close(resolve));
  try {
    for (const [name, value, least, most] of [['answers', { pid: alive.pid, port: web.address().port }, 0, 2600], ['no-record', null, 0, 2600], ['broken', '{x', 0, 2600], ['no-port', { pid: alive.pid }, 0, 2600], ['stays', { pid: alive.pid, port }, 900, 6000], ['accepts-but-never-answers', { pid: alive.pid, port: stuck.address().port }, 900, 6000]]) {
      const dir = path.join(root, 'staying-' + name); if (value) record(dir, value); else fs.mkdirSync(dir);
      const held = net.createServer(); await hold(held, dir);
      try { const result = await timed(() => ownership.acquire([dir], { leavingMs: 1000 })); assert.equal(result.code, 'DATA_ROOT_IN_USE', name); assert.ok(result.ms >= least && result.ms < most, name + ' ' + result.ms); }
      finally { await new Promise(resolve => held.close(resolve)); }
    }
  } finally { web.close(); stuck.close(); }
});
// runtime.json stays on the disk after a shutdown of Windows. Its number may then belong to a service, and a power cut can
// leave the file empty. A record with processStartFileTime, or of version 3.1 or later, was written by a version that holds
// the lock, and this start holds that lock itself, so whoever has the number now is not a server of this folder.
test('a start is not stopped by the number of a present version or by a damaged record; the lock still decides', async () => {
  const other = idle();
  const numbers = [other.pid, ...(process.platform === 'win32' ? [4] : [])]; // 4: the Windows kernel, which refuses the question
  const records = [...numbers.map(pid => ['reused-' + pid, JSON.stringify({ pid, port: 8765, processStartFileTime: '999999999999999999' })]),
    ['empty', ''], ['zeros', '\0'.repeat(200)], ['half', '{"port":8765,"host":"127.0.0.1","pid":']];
  for (const [name, text] of records) {
    const dir = path.join(root, 'record-' + name); record(dir, {}); const file = path.join(dir, 'runtime.json'); fs.writeFileSync(file, text);
    const lease = await ownership.acquire([dir]);
    try { await assert.rejects(ownership.acquire([dir]), { code: 'DATA_ROOT_IN_USE' }, name + ': one server per folder'); assert.equal(fs.readFileSync(file, 'utf8'), text, name); }
    finally { await lease.release(); }
  }
  // Records that do not show a version with the lock keep the strict check.
  // A server that could not read its own start time (PowerShell blocked or too slow) wrote no processStartFileTime. Its
  // version shows the lock as well. Windows only: elsewhere the name of the lock can differ between versions of Node.
  if (process.platform === 'win32') for (const [name, value] of [['rc', { pid: other.pid, version: '3.1.0-rc.1' }], ['kernel', { pid: 4, version: '3.2.0' }],
    ['later', { pid: other.pid, version: '4.0.0' }]]) {
    const dir = path.join(root, 'no-stamp-' + name); record(dir, value);
    await (await ownership.acquire([dir])).release();
  }
  for (const [name, value, code] of [['old-version', { pid: other.pid }, 'DATA_ROOT_IN_USE'], ['3.0', { pid: other.pid, version: '3.0.3' }, 'DATA_ROOT_IN_USE'], ['bad-stamp', { pid: other.pid, processStartFileTime: 'x' }, 'DATA_ROOT_IN_USE'],
    ['no-pid', { port: 8765 }, 'DATA_ROOT_OWNER_UNKNOWN'], ['not-an-object', 'null', 'DATA_ROOT_OWNER_UNKNOWN']]) {
    const dir = path.join(root, 'strict-' + name); record(dir, value);
    await assert.rejects(ownership.acquire([dir]), { code }, name);
  }
});

test('the start time of a process can also be read where a company keeps PowerShell in constrained language', { skip: process.platform !== 'win32' }, async () => {
  const child = require('node:child_process'), real = child.execFile; let asked = 0;
  child.execFile = (file, args, options, done) => { asked += 1; return real(file, [...args.slice(0, -1), "$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'; " + args.at(-1)], options, done); };
  try { assert.match(await ownership.windowsProcessStart(process.pid, 60000), /^[1-9][0-9]{16,18}$/); assert.equal(asked, 1); }
  finally { child.execFile = real; }
});
