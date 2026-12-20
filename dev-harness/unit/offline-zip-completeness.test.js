'use strict';
// Release archive completeness gate (ruyi-workbench/tools/verify-offline-zip.cjs, wired into package-offline.ps1).
// RC1's first Full ZIP silently omitted one staged file although bsdtar exited 0; the gate must turn that into a
// failed build. ZIPs here come from a tiny in-test writer (classic and ZIP64), from the real Windows bsdtar when
// present, and the packager's own gate block runs under Windows PowerShell. Temporary directories only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const cp = require('node:child_process');
const { sliceBlock } = require('../lib/source-slice');

const WB = path.resolve(__dirname, '../../ruyi-workbench');
const VERIFIER = path.join(WB, 'tools/verify-offline-zip.cjs');
const gate = require(VERIFIER);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buffer => (typeof zlib.crc32 === 'function' ? zlib.crc32(buffer)
  : (buffer.reduce((c, byte) => CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0);

// Minimal stored-entry ZIP writer. entry: { name | rawName, data?, size? (declared uncompressed size), flags? }
function writeZip(file, entries, { zip64 = false } = {}) {
  const chunks = [], central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = entry.rawName || Buffer.from(entry.name, 'utf8');
    const data = entry.data || Buffer.alloc(0);
    const directory = name.toString('latin1').endsWith('/');
    const flags = entry.flags ?? (name.some(byte => byte > 0x7f) ? 0x0800 : 0);
    const crc = crc32(data), declared = entry.size ?? data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(zip64 ? 45 : 20, 4); local.writeUInt16LE(flags, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    chunks.push(local, name, data);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0); header.writeUInt16LE(zip64 ? 45 : 20, 4); header.writeUInt16LE(zip64 ? 45 : 20, 6);
    header.writeUInt16LE(flags, 8); header.writeUInt32LE(crc, 16); header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(directory ? 0x10 : 0, 38);
    let extra = Buffer.alloc(0);
    if (zip64) {
      header.writeUInt32LE(0xffffffff, 20); header.writeUInt32LE(0xffffffff, 24); header.writeUInt32LE(0xffffffff, 42);
      extra = Buffer.alloc(28);
      extra.writeUInt16LE(0x0001, 0); extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(declared), 4); extra.writeBigUInt64LE(BigInt(data.length), 12); extra.writeBigUInt64LE(BigInt(offset), 20);
    } else {
      header.writeUInt32LE(data.length, 20); header.writeUInt32LE(declared, 24); header.writeUInt32LE(offset, 42);
    }
    header.writeUInt16LE(extra.length, 30);
    central.push(header, name, extra);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central), cdOffset = offset, tail = [];
  if (zip64) {
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0); record.writeBigUInt64LE(44n, 4); record.writeUInt16LE(45, 12); record.writeUInt16LE(45, 14);
    record.writeBigUInt64LE(BigInt(entries.length), 24); record.writeBigUInt64LE(BigInt(entries.length), 32);
    record.writeBigUInt64LE(BigInt(cd.length), 40); record.writeBigUInt64LE(BigInt(cdOffset), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0); locator.writeBigUInt64LE(BigInt(cdOffset + cd.length), 8); locator.writeUInt32LE(1, 16);
    tail.push(record, locator);
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(zip64 ? 0xffff : entries.length, 8); eocd.writeUInt16LE(zip64 ? 0xffff : entries.length, 10);
  eocd.writeUInt32LE(zip64 ? 0xffffffff : cd.length, 12); eocd.writeUInt32LE(zip64 ? 0xffffffff : cdOffset, 16);
  fs.writeFileSync(file, Buffer.concat([...chunks, cd, ...tail, eocd]));
  return file;
}

// A stage like the real one: nested dirs, an empty file, an empty dir and one path beyond legacy MAX_PATH.
function makeStage(t) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-zip-gate-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));
  const stage = path.join(scratch, 'Ruyi-test');
  const files = {
    'package.json': '{"version":"0.0.0-test"}\n',
    'Start-Workbench.cmd': '@echo off\r\n',
    'app/server.js': 'module.exports = 1;\n',
    'app/public/index.html': '<!doctype html>\n',
    'runtime/node/empty.bin': '',
  };
  const deep = 'mcp/ai-computer-control/playwright_browsers/' + Array.from({ length: 9 }, (_, i) => 'chromium-resource-segment-' + i).join('/') + '/locale.pak';
  files[deep] = 'deep payload';
  for (const [relative, body] of Object.entries(files)) {
    const target = path.join(stage, ...relative.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  }
  fs.mkdirSync(path.join(stage, 'resources/empty-dir'), { recursive: true });
  return { scratch, stage, files, deep };
}
const fileEntries = files => Object.entries(files).map(([name, body]) => ({ name, data: Buffer.from(body) }));
function runCli(stage, zip) {
  const result = cp.spawnSync(process.execPath, [VERIFIER, stage, zip], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  assert.ifError(result.error);
  return { status: result.status, output: String(result.stdout || '') + String(result.stderr || '') };
}

test('census walks every staged file with relative / paths, byte sizes and long paths', t => {
  const { stage, files, deep } = makeStage(t);
  assert.ok(path.join(stage, deep).length > 260, 'fixture really exceeds the legacy Win32 MAX_PATH');
  const census = gate.stageCensus(stage);
  assert.deepEqual(census.files.map(row => [row.path, row.bytes]).sort(),
    Object.entries(files).map(([name, body]) => [name, Buffer.byteLength(body)]).sort());
  assert.ok(census.directories.includes('resources/empty-dir'));
  assert.deepEqual(census.unsupported, []);
});

test('a complete classic ZIP passes through the real CLI with exit 0', t => {
  const { scratch, stage, files } = makeStage(t);
  const zip = writeZip(path.join(scratch, 'complete.zip'), [{ name: 'app/' }, { name: 'resources/empty-dir/' }, ...fileEntries(files)]);
  const { status, output } = runCli(stage, zip);
  assert.equal(status, 0, output);
  assert.match(output, /ZIP completeness verified: 6 staged files/);
});

test('a ZIP missing one staged file fails with exit 1 and names the file (the RC1 failure)', t => {
  const { scratch, stage, files, deep } = makeStage(t);
  const zip = writeZip(path.join(scratch, 'missing.zip'), fileEntries(files).filter(entry => entry.name !== deep));
  const { status, output } = runCli(stage, zip);
  assert.equal(status, 1, output);
  assert.match(output, /ZIP completeness check FAILED/);
  assert.match(output, /missing from ZIP \(1\):/);
  assert.ok(output.includes(deep + ' (12 bytes)'), output);
  const report = gate.verifyOfflineZip(stage, zip);
  assert.equal(report.ok, false);
  assert.deepEqual(report.missing.map(row => row.path), [deep]);
  assert.deepEqual([report.extra, report.sizeMismatch, report.duplicate], [[], [], []]);
});

test('extra entries, size mismatches and case-insensitive duplicates each fail', t => {
  const { scratch, stage, files } = makeStage(t);
  const cases = {
    extra: [...fileEntries(files), { name: 'app/leftover-from-old-build.js', data: Buffer.from('x') }, { name: 'ghost-dir/' }],
    size: fileEntries(files).map(entry => entry.name === 'app/server.js' ? { ...entry, size: entry.data.length + 1 } : entry),
    duplicate: [...fileEntries(files), { name: 'APP/Server.JS', data: Buffer.from('module.exports = 1;\n') }],
  };
  const expected = { extra: ['extra', ['app/leftover-from-old-build.js', 'ghost-dir/']], size: ['sizeMismatch', [{ path: 'app/server.js', stageBytes: 20, zipBytes: 21 }]], duplicate: ['duplicate', ['APP/Server.JS']] };
  for (const [label, entries] of Object.entries(cases)) {
    const zip = writeZip(path.join(scratch, label + '.zip'), entries);
    const report = gate.verifyOfflineZip(stage, zip);
    assert.equal(report.ok, false, label);
    assert.deepEqual(report[expected[label][0]], expected[label][1], label);
    assert.equal(runCli(stage, zip).status, 1, label);
  }
});

test('names compare case-insensitively, as Windows extraction does', t => {
  const { scratch, stage, files } = makeStage(t);
  const zip = writeZip(path.join(scratch, 'case.zip'), fileEntries(files).map(entry => ({ ...entry, name: entry.name.toUpperCase() })));
  const report = gate.verifyOfflineZip(stage, zip);
  assert.equal(report.ok, true, gate.formatReport(report));
});

test('unsafe and undecodable entry names fail instead of being silently skipped', t => {
  const { scratch, stage, files } = makeStage(t);
  const gbk = Buffer.from([0xca, 0xfd, 0xbe, 0xdd, 0x2e, 0x74, 0x78, 0x74]); // "数据.txt" in GBK, no UTF-8 flag
  const zip = writeZip(path.join(scratch, 'unsafe.zip'), [...fileEntries(files),
    { name: '../evil.txt', data: Buffer.from('x') }, { name: '/abs.txt', data: Buffer.from('x') },
    { name: 'app\\backslash.txt', data: Buffer.from('x') }, { name: 'C:/drive.txt', data: Buffer.from('x') },
    { name: 'app/./dot.txt', data: Buffer.from('x') }, { rawName: gbk, data: Buffer.from('x'), flags: 0 }]);
  const report = gate.verifyOfflineZip(stage, zip);
  assert.equal(report.ok, false);
  assert.deepEqual(report.unsafe, ['../evil.txt', '/abs.txt', 'app\\backslash.txt', 'C:/drive.txt', 'app/./dot.txt']);
  assert.equal(report.undecodable.length, 1);
  assert.match(gate.formatReport(report), /undecodable entry names/);
});

test('UTF-8 flagged non-ASCII names match staged files', t => {
  const { scratch, stage, files } = makeStage(t);
  fs.writeFileSync(path.join(stage, 'docs-数据.txt'), 'utf8 name');
  const zip = writeZip(path.join(scratch, 'utf8.zip'), [...fileEntries(files), { name: 'docs-数据.txt', data: Buffer.from('utf8 name') }]);
  const report = gate.verifyOfflineZip(stage, zip);
  assert.equal(report.ok, true, gate.formatReport(report));
});

test('ZIP64 central directories are read, including saturated sizes in the extra field', t => {
  const { scratch, stage, files } = makeStage(t);
  const complete = writeZip(path.join(scratch, 'zip64.zip'), fileEntries(files), { zip64: true });
  const parsed = gate.readZipEntries(complete);
  assert.equal(parsed.zip64, true);
  assert.deepEqual(parsed.entries.map(entry => [entry.name, entry.size]).sort(), Object.entries(files).map(([name, body]) => [name, Buffer.byteLength(body)]).sort());
  assert.equal(runCli(stage, complete).status, 0);
  const wrong = writeZip(path.join(scratch, 'zip64-size.zip'), fileEntries(files).map(entry => entry.name === 'package.json' ? { ...entry, size: 5 * 1024 ** 3 } : entry), { zip64: true });
  const report = gate.verifyOfflineZip(stage, wrong);
  assert.deepEqual(report.sizeMismatch, [{ path: 'package.json', stageBytes: 25, zipBytes: 5 * 1024 ** 3 }]);
});

test('malformed archives and bad usage exit 2 with a reason', t => {
  const { scratch, stage, files } = makeStage(t);
  const garbage = path.join(scratch, 'garbage.zip'); fs.writeFileSync(garbage, Buffer.alloc(4096, 7));
  const good = writeZip(path.join(scratch, 'good.zip'), fileEntries(files));
  const truncated = path.join(scratch, 'truncated.zip'); fs.writeFileSync(truncated, fs.readFileSync(good).subarray(0, 40));
  for (const zip of [garbage, truncated, path.join(scratch, 'absent.zip')]) {
    const { status, output } = runCli(stage, zip);
    assert.equal(status, 2, output);
    assert.match(output, /ZIP completeness check could not run: /);
  }
  assert.equal(runCli(path.join(scratch, 'no-stage'), good).status, 2);
  const usage = cp.spawnSync(process.execPath, [VERIFIER, stage], { encoding: 'utf8', windowsHide: true });
  assert.equal(usage.status, 2);
  assert.match(usage.stdout, /Usage: node verify-offline-zip\.cjs <stage-directory> <zip-file>/);
});

test('case-colliding stage names are refused where the filesystem allows them', t => {
  const { scratch, stage, files } = makeStage(t);
  fs.writeFileSync(path.join(stage, 'Readme.txt'), 'a'); fs.writeFileSync(path.join(stage, 'README.txt'), 'b');
  const census = gate.stageCensus(stage);
  if (census.files.filter(row => row.path.toLowerCase() === 'readme.txt').length < 2) { t.skip('case-insensitive filesystem'); return; }
  const zip = writeZip(path.join(scratch, 'collide.zip'), [...fileEntries(files), { name: 'Readme.txt', data: Buffer.from('a') }]);
  const report = gate.verifyOfflineZip(stage, zip);
  assert.equal(report.ok, false);
  assert.match(report.unsupported.map(row => row.reason).join('\n'), /collides case-insensitively/);
});

const SYSTEM_TAR = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : '';
test('real Windows bsdtar output: the full stage passes, an archive missing a root entry fails', { skip: !SYSTEM_TAR || !fs.existsSync(SYSTEM_TAR) }, t => {
  const { scratch, stage } = makeStage(t);
  const roots = fs.readdirSync(stage).sort();
  const make = (name, selected) => {
    const zip = path.join(scratch, name);
    const result = cp.spawnSync(SYSTEM_TAR, ['-a', '-c', '-f', zip, '-C', stage, ...selected], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
    assert.equal(result.status, 0, String(result.stderr));
    return zip;
  };
  const complete = runCli(stage, make('bsdtar-complete.zip', roots));
  assert.equal(complete.status, 0, complete.output);
  // bsdtar exits 0 for this archive as well; only the census notices the omission.
  const partial = runCli(stage, make('bsdtar-partial.zip', roots.filter(name => name !== 'package.json')));
  assert.equal(partial.status, 1, partial.output);
  assert.match(partial.output, /missing from ZIP \(1\):\s+package\.json \(25 bytes\)/);
});

// One plausible way to lose a staged file with exit 0: Windows bsdtar cannot encode a non-ASCII name in its legacy code
// page, warns "Can't translate pathname", stores '?' instead and still exits 0. The gate may pass such an archive only
// when the exact staged name really is in the ZIP (e.g. a UTF-8 code page host); otherwise it must fail and say why.
test('real Windows bsdtar with a non-ASCII staged name never passes unless the exact name is archived', { skip: !SYSTEM_TAR || !fs.existsSync(SYSTEM_TAR) }, t => {
  const { scratch, stage } = makeStage(t);
  const name = 'docs/数据-ü.txt';
  fs.mkdirSync(path.join(stage, 'docs')); fs.writeFileSync(path.join(stage, ...name.split('/')), 'non-ascii payload');
  const zip = path.join(scratch, 'bsdtar-non-ascii.zip');
  const archived = cp.spawnSync(SYSTEM_TAR, ['-a', '-c', '-f', zip, '-C', stage, ...fs.readdirSync(stage).sort()], { encoding: 'utf8', windowsHide: true, timeout: 60000 });
  assert.ifError(archived.error);
  t.diagnostic(`bsdtar exit ${archived.status}, ${fs.existsSync(zip) ? fs.statSync(zip).size : 'no'} bytes: ${String(archived.stderr).trim()}`);
  let entries = null;
  try { entries = gate.readZipEntries(zip).entries; } catch (error) { if (error.code !== 'ZIP_MALFORMED') throw error; }
  // Some bsdtar builds give up on such a name and leave a file that is no ZIP at all. The gate must refuse that too.
  if (!entries) {
    const refused = runCli(stage, zip);
    assert.equal(refused.status, 2, refused.output);
    assert.match(refused.output, /ZIP completeness check could not run: /);
    return;
  }
  const exactNamePresent = entries.some(entry => entry.name === name);
  const verdict = runCli(stage, zip);
  if (exactNamePresent) { assert.equal(verdict.status, 0, verdict.output); return; }
  assert.equal(verdict.status, 1, verdict.output);
  assert.ok(verdict.output.includes('missing from ZIP (1):\n    ' + name + ' (17 bytes)') || /undecodable entry names/.test(verdict.output), verdict.output);
  if (entries.some(entry => entry.name && entry.name.includes('?'))) assert.match(verdict.output, /Hint: a non-ASCII staged name reappears with '\?' characters/);
});

const POWERSHELL = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : '';
test('package-offline.ps1 runs the gate after creating the ZIP and fails the build on an incomplete archive', { skip: !POWERSHELL || !fs.existsSync(POWERSHELL) }, t => {
  const packager = fs.readFileSync(path.join(WB, 'tools/package-offline.ps1'), 'utf8');
  const block = sliceBlock(packager, '# Archive completeness gate.', '# End of archive completeness gate.');
  assert.ok(block.includes("tools\\verify-offline-zip.cjs") && block.includes('throw'), 'slice contains the production gate statements');
  // Structural: the gate sits after ZIP creation and before the release is reported as created.
  const creation = packager.indexOf('& $tar.Source -a -c -f $zip -C $stage @archiveRoots');
  const fallback = packager.indexOf('Compress-Archive -Path (Join-Path $stage "*") -DestinationPath $zip -Force');
  const gateAt = packager.indexOf('# Archive completeness gate.'), created = packager.indexOf('Write-Host "Created $zip');
  assert.ok(creation > 0 && fallback > creation && gateAt > fallback && created > gateAt, 'gate runs after both archiver paths and before the success line');

  const { scratch, stage, files, deep } = makeStage(t);
  const runGate = zip => {
    const script = '$ErrorActionPreference = "Stop"\n$root = $env:RUYI_TEST_ZIP_ROOT\n$stage = $env:RUYI_TEST_ZIP_STAGE\n'
      + '$zip = $env:RUYI_TEST_ZIP_FILE\n$nodeSource = $env:RUYI_TEST_ZIP_NODE\n' + block + '\nWrite-Output "GATE PASSED"\n';
    const result = cp.spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      env: { ...process.env, RUYI_TEST_ZIP_ROOT: WB, RUYI_TEST_ZIP_STAGE: stage, RUYI_TEST_ZIP_FILE: zip, RUYI_TEST_ZIP_NODE: process.execPath },
      encoding: 'utf8', windowsHide: true, timeout: 120000 });
    assert.ifError(result.error);
    return { status: result.status, output: String(result.stdout || '') + String(result.stderr || '') };
  };
  const good = writeZip(path.join(scratch, 'Ruyi-test.zip'), fileEntries(files));
  const passed = runGate(good);
  assert.equal(passed.status, 0, passed.output);
  assert.match(passed.output, /GATE PASSED/);
  assert.ok(fs.existsSync(good));

  const bad = writeZip(path.join(scratch, 'Ruyi-bad.zip'), fileEntries(files).filter(entry => entry.name !== deep));
  const failed = runGate(bad);
  assert.notEqual(failed.status, 0, failed.output);
  assert.doesNotMatch(failed.output, /GATE PASSED/);
  assert.match(failed.output, /missing from ZIP \(1\)/);
  assert.match(failed.output, /ZIP completeness verification failed \(exit 1\)/);
  assert.equal(fs.existsSync(bad), false, 'the incomplete ZIP no longer sits under a publishable .zip name');
  assert.ok(fs.existsSync(bad + '.incomplete'), 'the incomplete ZIP is kept aside for diagnosis');
});
