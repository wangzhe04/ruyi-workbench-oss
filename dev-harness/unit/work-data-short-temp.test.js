'use strict';
// A long Windows account name gives TEMP its 8.3 spelling (RUNNER~1). The handoff claim compares
// every directory with its real path, so it must be handed the long spelling, and only that.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path'), vm = require('node:vm'), fs = require('node:fs'), os = require('node:os');
const { execFileSync } = require('node:child_process');
const { sliceBlock } = require('../lib/source-slice');

const source = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/13au-work-data-runtime-host.js'), 'utf8');
const block = sliceBlock(source, 'const WorkDataServeUploadBootstrap', "if(typeof WorkDataMaintenanceRuntimeHooks!=='undefined'){");
assert.ok(block.length > 1000, 'the bootstrap module was found');
const bootstrap = vm.runInNewContext(block + '\nWorkDataServeUploadBootstrap;', {
  require: name => name === 'node:path' ? path.win32 : require(name), process, Buffer,
});

const SHORT = 'C:\\Users\\RUNNER~1\\Temp', LONG = 'C:\\Users\\runneradmin\\Temp';
function disk({ link, file } = {}) {
  const seen = [];
  return { seen, lstatSync: name => { seen.push(name); return { isDirectory: () => name !== file && name !== link, isSymbolicLink: () => name === link }; },
    realpathSync: { native: name => { assert.equal(name, SHORT); return LONG; } } };
}

test('a short TEMP name is respelled only when every directory on the way is real', () => {
  assert.equal(bootstrap.longTemp(SHORT, disk()), LONG);
  assert.equal(bootstrap.longTemp(SHORT, disk({ link: 'C:\\Users\\RUNNER~1' })), SHORT, 'a junction keeps its name and is refused later');
  assert.equal(bootstrap.longTemp(SHORT, disk({ file: SHORT })), SHORT);
  assert.equal(bootstrap.longTemp(SHORT, { lstatSync() { throw Object.assign(new Error('gone'), { code: 'ENOENT' }); } }), SHORT);
});

test('a long TEMP name is returned without touching the disk', () => {
  const drive = disk();
  assert.equal(bootstrap.longTemp(LONG, drive), LONG);
  assert.deepEqual(drive.seen, []);
});

test('the claim of a process whose TEMP is short can be read', { skip: process.platform !== 'win32' }, async t => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-short-temp-')));
  t.after(() => { assert.ok(path.basename(root).startsWith('ruyi-short-temp-')); fs.rmSync(root, { recursive: true, force: true }); });
  const base = path.join(root, 'base'), temp = path.join(root, 'temporary directory'); fs.mkdirSync(base); fs.mkdirSync(temp);
  const short = execFileSync('powershell.exe', ['-NoProfile', '-Command',
    '(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:RUYI_SHORT_PROBE).ShortPath'],
  { encoding: 'utf8', windowsHide: true, env: { ...process.env, RUYI_SHORT_PROBE: temp } }).trim();
  if (!short || short.toLowerCase() === temp.toLowerCase()) return t.skip('this volume has no 8.3 names');
  const claim = vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/13av-work-data-handoff-claim.js'), 'utf8')
    + '\nWorkDataHandoffClaim;', { require, Buffer, process });
  const inspect = value => claim.create({ temp: value, flush: async () => {} }).inspect({ base });
  await assert.rejects(inspect(short), { code: 'work_data_claim.path_alias' });
  await assert.doesNotReject(inspect(bootstrap.longTemp(short)));
});
