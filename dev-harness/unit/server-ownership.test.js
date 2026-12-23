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
  fs.writeFileSync(file, '{broken');
  await assert.rejects(ownership.acquire([dir]), { code: 'DATA_ROOT_OWNER_UNKNOWN' });
  assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
  fs.unlinkSync(file);
  const lease = await ownership.acquire([dir]);
  await lease.release();
});

test('private Windows preserved acquisition still applies the legacy PID gate', {skip:process.platform!=='win32'}, async () => {
  const dir = path.join(root, 'preserved-runtime');
  fs.mkdirSync(dir);
  const file = path.join(dir, 'runtime.json');
  fs.writeFileSync(file, '{invalid on the ordinary path');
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
    ownership.Hooks.readLegacyRuntimePreserved = async () => '{invalid preserved reply';
    await assert.rejects(ownership.acquire([dir],{preserveRuntime:true}),{code:'DATA_ROOT_OWNER_UNKNOWN'});
  } finally { ownership.Hooks.readLegacyRuntimePreserved = saved; }
});

// 155 §4.3-5: "already in use" right after closing. The old server has stopped answering but still winds down, or Windows
// has reported it gone before it closed its handles. Neither is a second instance.
const net = require('node:net'), cp = require('node:child_process');
const listening = answer => new Promise(resolve => { const server = net.createServer(socket => { socket.on('error', () => {}); if (answer) socket.once('data', () => socket.end('HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n')); }).listen(0, '127.0.0.1', () => resolve(server)); });
const idle = () => { const child = cp.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { windowsHide: true, stdio: 'ignore' }); after(() => child.kill()); return child; };
const record = (dir, value) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'runtime.json'), typeof value === 'string' ? value : JSON.stringify(value)); };
const timed = async work => { const from = Date.now(); let error = null; try { await (await work()).release(); } catch (caught) { error = caught; } return { ms: Date.now() - from, code: error?.code }; };
test('a start waits for a holder that is leaving, and takes the folder the moment it lets go', async () => {
  const gone = idle(), closing = idle(), free = await listening(), port = free.address().port;
  await new Promise(resolve => free.close(resolve)); await new Promise(resolve => { gone.once('exit', resolve); gone.kill(); });
  for (const [name, holder] of [['ended', { pid: gone.pid, port }], ['closing', { pid: closing.pid, port }]]) {
    const dir = path.join(root, 'leaving-' + name); record(dir, holder); const held = net.createServer();
    await new Promise(resolve => held.listen(ownership.endpointFor(require('node:fs').realpathSync.native(dir).toLowerCase()), resolve));
    assert.equal((await timed(() => ownership.acquire([dir]))).code, 'DATA_ROOT_IN_USE', 'only a start asks for the wait');
    let freed = 0; setTimeout(() => { record(dir, { pid: gone.pid, port }); freed = Date.now(); held.close(); }, 700);
    const result = await timed(() => ownership.acquire([dir], { leavingMs: 15000 }));
    assert.equal(result.code, undefined, name + ' ' + result.code); assert.ok(freed && result.ms >= 600 && result.ms < 6000, name + ' ' + result.ms);
  }
});
test('a holder that answers, or that nobody knows, is refused at once; one that never leaves, after the wait', async () => {
  const alive = idle(), web = await listening(true), stuck = await listening(false), silent = await listening(), port = silent.address().port; await new Promise(resolve => silent.close(resolve));
  try {
    for (const [name, value, least, most] of [['answers', { pid: alive.pid, port: web.address().port }, 0, 1500], ['no-record', null, 0, 1500], ['broken', '{x', 0, 1500], ['no-port', { pid: alive.pid }, 0, 1500], ['stays', { pid: alive.pid, port }, 900, 6000], ['accepts-but-never-answers', { pid: alive.pid, port: stuck.address().port }, 900, 6000]]) {
      const dir = path.join(root, 'staying-' + name); if (value) record(dir, value); else fs.mkdirSync(dir);
      const held = net.createServer(); await new Promise(resolve => held.listen(ownership.endpointFor(fs.realpathSync.native(dir).toLowerCase()), resolve));
      try { const result = await timed(() => ownership.acquire([dir], { leavingMs: 1000 })); assert.equal(result.code, 'DATA_ROOT_IN_USE', name); assert.ok(result.ms >= least && result.ms < most, name + ' ' + result.ms); }
      finally { await new Promise(resolve => held.close(resolve)); }
    }
  } finally { web.close(); stuck.close(); }
});
