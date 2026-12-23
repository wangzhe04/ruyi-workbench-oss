'use strict';
// 155 号文 BS-03:每次启动都在系统临时目录留下一个 ruyi-work-data-upload-* 文件夹。
// 现在启动只占名字(连同它的独占锁),真的上传恢复包时才建文件夹;退出时里面只有自己的标记就删掉;
// 下次启动清理以前留下的,但只清带自己标记、且原进程已经退出的 —— 不按名字前缀一概删除。
// 用真实文件系统与真实的独占锁(命名管道)跑源码,不起服务。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const crypto = require('node:crypto');
const { constBlock } = require('../lib/source-slice');
const src = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', name), 'utf8');
const PREFIX = 'ruyi-work-data-upload-', MARKER = 'restore-upload-owner.json';
const windowsOnly = { skip: process.platform === 'win32' ? false : 'the upload folder exists only on Windows' };
const SEALED = Buffer.from('SEALED synthetic package');

function modules() {
  const context = vm.createContext({ require, Buffer, process, setTimeout, clearTimeout, AbortController,
    WorkDataRecovery: { LIMITS: { serialized: 1024 * 1024 }, inspectSealed: text => {
      if (!String(text).startsWith('SEALED')) throw Object.assign(Error('work_data_recovery.invalid'), { code: 'work_data_recovery.invalid' }); return true; } } });
  for (const [file, name] of [['01g-server-ownership.js', 'ServerOwnership'], ['13at-work-data-restore-uploads.js', 'WorkDataRestoreUploads'],
    ['13au-work-data-runtime-host.js', 'WorkDataServeUploadBootstrap']]) vm.runInContext(constBlock(src(file), name), context, { filename: file });
  return vm.runInContext('({ ownership: ServerOwnership, uploads: WorkDataRestoreUploads, bootstrap: WorkDataServeUploadBootstrap })', context);
}
function fixture(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-upload-life-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const temp = path.join(root, 'temp'), base = path.join(root, 'data'); fs.mkdirSync(temp); fs.mkdirSync(base);
  const api = modules(), leases = [];
  t.after(async () => { for (const lease of leases) await lease.release().catch(() => {}); });
  const folders = () => fs.readdirSync(temp).filter(name => name.startsWith(PREFIX)).sort();
  // 一个「服务」:只有上传这一段是真的,其余宿主能力在这里不参与。
  function serve() {
    const exits = [], proc = { platform: 'win32', pid: process.pid, once: (event, fn) => { if (event === 'exit') exits.push(fn); } }, state = {};
    const hostApi = { create: () => ({ helperMayStillRun: () => false,
      openWarm: async ({ base: canonical, uploadRoot, ownership, prepareUploadRoot }) => {
        state.broker = await api.uploads.create({ base: canonical, root: uploadRoot, ownership, prepare: prepareUploadRoot,
          assertExclusive: owner => api.ownership.owns(owner, uploadRoot), flush: async () => { if (state.flushFails) throw Error('flush failed'); } });
        return {};
      }, installWarm: () => ({ capabilities: { upload: true, worker: false, download: true, crashClaim: false, activation: false } }) }) };
    const bootstrap = api.bootstrap.create({ ownership: api.ownership, hostApi, proc, temp, inspectNative: () => false });
    return { state, bootstrap, exit: () => exits.forEach(fn => fn()),
      async start() { state.lease = await bootstrap.acquireServe({ base, roots: [base] }); leases.push(state.lease); await bootstrap.configureServe({ base, ownership: state.lease }); return this; },
      root: () => bootstrap.inspect(state.lease).uploadRoot, stop: () => state.lease.release() };
  }
  const leave = (name, files) => { const dir = path.join(temp, name); fs.mkdirSync(dir); for (const [file, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), typeof value === 'function' ? value(dir) : value); return dir; };
  const marker = dir => JSON.stringify({ schema: 1, base: 'c:\\old\\data', root: dir.toLowerCase(), nonce: 'a'.repeat(64) });
  return { root, temp, base, api, folders, serve, leave, marker };
}

test('starting and stopping never leaves a folder; the reserved name is still exclusively owned', windowsOnly, async t => {
  const f = fixture(t);
  for (let round = 0; round < 3; round++) {
    const server = await f.serve().start(); assert.deepEqual(f.folders(), [], 'no folder before an upload');
    await assert.rejects(f.api.ownership.acquire([server.root()]), { code: 'DATA_ROOT_IN_USE' });
    server.exit(); await server.stop(); assert.deepEqual(f.folders(), []);
  }
});
test('the first accepted upload creates the folder once; refused uploads create nothing', windowsOnly, async t => {
  const f = fixture(t), server = await f.serve().start(), broker = server.state.broker;
  await assert.rejects(broker.put(Buffer.from('plain text')), { code: 'work_data_recovery.invalid' });
  await assert.rejects(broker.resolveUpload('a'.repeat(48), { jobId: 'b'.repeat(48) }), { code: 'work_data_upload.grant_unavailable' });
  assert.deepEqual(f.folders(), []);
  const ids = await Promise.all([broker.put(SEALED), broker.put(SEALED)]); assert.equal(f.folders().length, 1);
  const dir = server.root(); assert.deepEqual(fs.readdirSync(dir).sort(), [...ids.map(id => 'restore-upload-' + id + '.sealed'), MARKER].sort());
  assert.ok(await broker.resolveUpload(ids[0], { jobId: 'b'.repeat(48) }));
  server.exit(); assert.equal(fs.existsSync(path.join(dir, 'restore-upload-' + ids[0] + '.sealed')), true, 'an accepted package is not removed at exit');
});
test('a normal exit removes a folder that holds only our own marker, and nothing else', windowsOnly, async t => {
  const f = fixture(t), server = await f.serve().start(), id = await server.state.broker.put(SEALED), dir = server.root();
  fs.unlinkSync(path.join(dir, 'restore-upload-' + id + '.sealed')); fs.writeFileSync(path.join(dir, 'mine.txt'), 'user');
  server.exit(); assert.equal(fs.readFileSync(path.join(dir, 'mine.txt'), 'utf8'), 'user'); assert.equal(fs.existsSync(path.join(dir, MARKER)), true);
  fs.unlinkSync(path.join(dir, 'mine.txt')); server.exit(); assert.deepEqual(f.folders(), []);
});
test('a folder that cannot be prepared is a clean refusal, leaves nothing behind and can be retried', windowsOnly, async t => {
  const f = fixture(t), server = await f.serve().start(), broker = server.state.broker;
  server.state.flushFails = true; await assert.rejects(broker.put(SEALED), { code: 'work_data_upload.root_unavailable' }); assert.deepEqual(f.folders(), []);
  server.state.flushFails = false; assert.match(await broker.put(SEALED), /^[a-f0-9]{48}$/);
  // 别人抢先在这个名字上放了文件夹:不用它,也不动它。
  const other = await f.serve(); await server.stop(); await other.start();
  fs.mkdirSync(other.root()); fs.writeFileSync(path.join(other.root(), 'theirs'), 'x');
  await assert.rejects(other.state.broker.put(SEALED), { code: 'work_data_upload.root_unavailable' }); assert.deepEqual(fs.readdirSync(other.root()), ['theirs']);
});
// 磁盘写满的真实样子:文件已经建出来,内容没写进去。提示让人腾出空间后重新上传,所以这条路必须走得通。
test('a marker that could not be written is taken back, so the upload works once there is space again', windowsOnly, async t => {
  const f = fixture(t), server = await f.serve().start(), broker = server.state.broker, open = fsp.open; let full = true; t.after(() => { fsp.open = open; });
  fsp.open = async (file, ...rest) => { const handle = await open(file, ...rest);
    if (full && String(file).endsWith(MARKER) && rest[0] === 'wx') handle.writeFile = async () => { throw Object.assign(Error('no space left on device'), { code: 'ENOSPC' }); }; return handle; };
  for (let round = 0; round < 2; round++) { await assert.rejects(broker.put(SEALED), error => error.code === 'work_data_upload.root_unavailable' && error.cause.code === 'ENOSPC'); assert.deepEqual(f.folders(), []); }
  full = false; assert.match(await broker.put(SEALED), /^[a-f0-9]{48}$/); assert.equal(f.folders().length, 1);
});
test('a package that does not fit is taken back; what was accepted before stays, and the next try works', windowsOnly, async t => {
  const f = fixture(t), server = await f.serve().start(), broker = server.state.broker, open = fsp.open; let full = true; t.after(() => { fsp.open = open; });
  fsp.open = async (file, ...rest) => { const handle = await open(file, ...rest);
    if (full && String(file).endsWith('.sealed') && rest[0] === 'wx') { const write = handle.writeFile.bind(handle); handle.writeFile = async bytes => { await write(bytes.subarray(0, 5)); throw Object.assign(Error('no space left on device'), { code: 'ENOSPC' }); }; } return handle; };
  await assert.rejects(broker.put(SEALED), error => error.code === 'work_data_upload.root_unavailable' && error.cause.code === 'ENOSPC'); assert.deepEqual(fs.readdirSync(server.root()), [MARKER]);
  full = false; const id = await broker.put(SEALED); full = true;
  await assert.rejects(broker.put(SEALED), { code: 'work_data_upload.root_unavailable' }); assert.deepEqual(fs.readdirSync(server.root()).sort(), ['restore-upload-' + id + '.sealed', MARKER].sort());
  assert.ok(await broker.resolveUpload(id, { jobId: 'b'.repeat(48) }));
});
test('the sweep removes only folders with our marker whose owner is gone', windowsOnly, async t => {
  const f = fixture(t), sealedName = 'restore-upload-' + 'c'.repeat(48) + '.sealed', handoff = 'handoff-' + 'd'.repeat(48) + '-' + 'e'.repeat(64) + '.json';
  const gone = [f.leave(PREFIX + 'aaaaaa', { [MARKER]: f.marker }), f.leave(PREFIX + 'bbbbbb', { [MARKER]: f.marker, [sealedName]: SEALED })];
  const kept = {
    empty: f.leave(PREFIX + 'cccccc', {}), noMarker: f.leave(PREFIX + 'dddddd', { 'notes.txt': 'user' }),
    userFile: f.leave(PREFIX + 'eeeeee', { [MARKER]: f.marker, 'notes.txt': 'user' }),
    handedOver: f.leave(PREFIX + 'ffffff', { [MARKER]: f.marker, [sealedName]: SEALED, [handoff]: '{}' }),
    copied: f.leave(PREFIX + 'gggggg', { [MARKER]: () => f.marker(path.join(f.temp, PREFIX + 'elsewhere')) }),
    damaged: f.leave(PREFIX + 'hhhhhh', { [MARKER]: '{"schema":1' }), otherName: f.leave('somebody-else', { [MARKER]: f.marker }),
  };
  const nested = f.leave(PREFIX + 'iiiiii', { [MARKER]: f.marker }); fs.mkdirSync(path.join(nested, sealedName));
  const target = path.join(f.root, 'outside'); fs.mkdirSync(target); fs.writeFileSync(path.join(target, MARKER), f.marker(target)); fs.symlinkSync(target, path.join(f.temp, PREFIX + 'jjjjjj'), 'junction');
  // 还活着的另一个实例:它的独占锁还在。
  const live = f.leave(PREFIX + 'kkkkkk', { [MARKER]: f.marker }), lease = await f.api.ownership.acquire([live]); t.after(() => lease.release().catch(() => {}));
  const before = f.folders(), server = await f.serve().start(), removed = await server.bootstrap.sweepAbandoned();
  assert.equal(removed, gone.length); for (const dir of gone) assert.equal(fs.existsSync(dir), false, dir);
  assert.deepEqual(f.folders(), before.filter(name => !gone.includes(path.join(f.temp, name))));
  for (const [label, dir] of Object.entries(kept)) assert.equal(fs.existsSync(dir), true, label);
  assert.equal(fs.readFileSync(path.join(kept.userFile, 'notes.txt'), 'utf8'), 'user'); assert.equal(fs.existsSync(path.join(target, MARKER)), true);
  assert.equal(fs.existsSync(path.join(live, MARKER)), true); await lease.release();
  assert.equal(await server.bootstrap.sweepAbandoned(), 1, 'once its owner is gone the same folder is removed'); assert.equal(fs.existsSync(live), false);
});
test('one sweep removes a bounded number of folders and never its own', windowsOnly, async t => {
  const f = fixture(t); for (let index = 0; index < 12; index++) f.leave(PREFIX + 'x' + String(index).padStart(5, '0'), { [MARKER]: f.marker });
  const server = await f.serve().start(); await server.state.broker.put(SEALED); const own = path.basename(server.root());
  assert.equal(await server.bootstrap.sweepAbandoned({ limit: 5 }), 5); assert.equal(f.folders().length, 8);
  assert.equal(await server.bootstrap.sweepAbandoned(), 7); assert.deepEqual(f.folders(), [own]); assert.equal(await server.bootstrap.sweepAbandoned(), 0);
});
