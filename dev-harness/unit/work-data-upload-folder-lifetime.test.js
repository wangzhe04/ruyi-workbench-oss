'use strict';
// 3.1 kept an uploaded recovery package in a folder ruyi-work-data-upload-* below TEMP; every start of rc.14 and before left one, a killed 3.1.0 too.
// They can hold a whole package with chats and keys. 3.3 makes no such folder. It only clears up: what carries our marker, names this very folder, holds
// nothing else and has no living owner. The clean-up and this file go together in 3.5. Real files and the real lock, no server.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const { constBlock, functionBlock } = require('../lib/source-slice');
const PLACE = '13bp-data-backup-host.js', NAME = 'sweepUploadFolders';      // where the clean-up stands: the only line to change when it moves
const src = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', name), 'utf8'), windowsOnly = { skip: process.platform !== 'win32' && 'the upload folder existed only on Windows' };
const PREFIX = 'ruyi-work-data-upload-', MARKER = 'restore-upload-owner.json', PACKAGE = 'restore-upload-' + 'c'.repeat(48) + '.sealed', HANDED = 'handoff-' + 'd'.repeat(48) + '-' + 'e'.repeat(64) + '.json';

function fixture(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 上传-'))), temp = path.join(root, 'temp'); fs.mkdirSync(temp); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const context = vm.createContext({ require, Buffer, process, setTimeout, clearTimeout, AbortController, console: { log() {} }, fs, fsp: fs.promises, path, os, safeJsonParse: (text, other) => { try { return JSON.parse(text); } catch { return other; } } });
  vm.runInContext(constBlock(src('01g-server-ownership.js'), 'ServerOwnership'), context); const code = functionBlock(src(PLACE), NAME); assert.ok(code, 'the clean-up is not in ' + PLACE); vm.runInContext(code, context);
  const { ownership, sweep } = vm.runInContext(`({ ownership: ServerOwnership, sweep: ${NAME} })`, context), marker = dir => JSON.stringify({ schema: 1, base: 'c:\\old\\data', root: dir.toLowerCase(), nonce: 'a'.repeat(64) });
  const leave = (name, files) => { const dir = path.join(temp, name); fs.mkdirSync(dir); for (const [file, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), typeof value === 'function' ? value(dir) : value); return dir; };
  return { root, temp, ownership, marker, leave, sweep: options => sweep({ temp, ...options }), folders: () => fs.readdirSync(temp).sort() };
}

test('what earlier versions left behind goes: the short names of rc.14 and before, the long ones of 3.1.0, with and without a package', windowsOnly, async t => {
  const f = fixture(t); f.leave(PREFIX + 'aB3xYz', { [MARKER]: f.marker }); f.leave(PREFIX + 'Qq0Zz9', { [MARKER]: f.marker, [PACKAGE]: 'package' }); f.leave(PREFIX + '0123456789abcdef01234567', { [MARKER]: f.marker, [PACKAGE]: 'package' });
  assert.equal(await f.sweep(), 3); assert.deepEqual(f.folders(), []);
});
test('everything else stays: no marker or a damaged one, a file of the user, a package that was handed over, a copied or linked folder, another program, a Ruyi that still runs', windowsOnly, async t => {
  const f = fixture(t), kept = { empty: f.leave(PREFIX + 'cccccc', {}), notes: f.leave(PREFIX + 'dddddd', { 'notes.txt': 'user' }), mixed: f.leave(PREFIX + 'eeeeee', { [MARKER]: f.marker, 'notes.txt': 'user' }),
    handed: f.leave(PREFIX + 'ffffff', { [MARKER]: f.marker, [PACKAGE]: 'package', [HANDED]: '{}' }), copied: f.leave(PREFIX + 'gggggg', { [MARKER]: () => f.marker(path.join(f.temp, PREFIX + 'hhhhhh')) }), damaged: f.leave(PREFIX + 'iiiiii', { [MARKER]: '{"schema":1' }), other: f.leave('somebody-else', { [MARKER]: f.marker }) };
  const nested = f.leave(PREFIX + 'jjjjjj', { [MARKER]: f.marker }); fs.mkdirSync(path.join(nested, PACKAGE));
  const outside = path.join(f.root, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, MARKER), f.marker(outside)); fs.symlinkSync(outside, path.join(f.temp, PREFIX + 'kkkkkk'), 'junction');
  const live = f.leave(PREFIX + 'llllll', { [MARKER]: f.marker }), lease = await f.ownership.acquire([live]); t.after(() => lease.release().catch(() => {})); const before = f.folders();
  assert.equal(await f.sweep(), 0); assert.deepEqual(f.folders(), before); assert.equal(fs.readFileSync(path.join(kept.mixed, 'notes.txt'), 'utf8'), 'user'); assert.ok(fs.existsSync(path.join(outside, MARKER)));
  await lease.release(); assert.equal(await f.sweep(), 1, 'when that Ruyi is gone its folder goes too'); assert.equal(fs.existsSync(live), false);
});
test('one start clears up a limited number, the next ones the rest', windowsOnly, async t => {
  const f = fixture(t); for (let index = 0; index < 12; index++) f.leave(PREFIX + 'x' + String(index).padStart(5, '0'), { [MARKER]: f.marker });
  assert.equal(await f.sweep({ limit: 5 }), 5); assert.equal(f.folders().length, 7); assert.equal(await f.sweep(), 7); assert.deepEqual(f.folders(), []);
});
