'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// The bytes of a file that nobody changed, replaced or linked while they were read, with its identity.
function read(file) {
  const FIELDS = ['dev', 'ino', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'], facts = stat => Object.fromEntries(FIELDS.map(key => [key, String(stat[key])]));
  const before = fs.lstatSync(file, { bigint: true });
  assert.ok(before.isFile() && !before.isSymbolicLink());
  assert.equal(before.nlink, 1n);
  const fold = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  assert.equal(fold(fs.realpathSync.native(file)), fold(file), 'no link on the way');
  const fd = fs.openSync(file, 'r');
  let bytes;
  try {
    assert.deepEqual(facts(fs.fstatSync(fd, { bigint: true })), facts(before));
    bytes = fs.readFileSync(fd);
    for (const after of [fs.fstatSync(fd, { bigint: true }), fs.lstatSync(file, { bigint: true })]) assert.deepEqual(facts(after), facts(before));
  } finally { fs.closeSync(fd); }
  return { bytes, row: { bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), dev: String(before.dev), ino: String(before.ino) } };
}

async function verifyExportPackage({ url, token, id, backups, data, sourceAuthority, record }) {
  const { proof, backupState, ...saved } = record;
  assert.deepEqual([saved.id, saved.operation, saved.state, backupState], [id, 'export', 'verified', 'present']);
  // prepareScene creates a fresh, unencrypted root for this handoff.
  assert.deepEqual(sourceAuthority, { generation: 0, id: null, mode: 'plain', sha256: null }, 'expected fresh plaintext authority');
  assert.deepEqual(saved.sourceAuthority, sourceAuthority);
  assert.deepEqual(saved.authority, sourceAuthority);
  const name = 'ruyi-work-data-' + id + '.ruyi-backup';
  const file = path.join(backups, name);
  assert.equal(saved.backup.path, file);
  const durable = read(path.join(data, '.work-data', 'maintenance-result-v1.json'));
  assert.deepEqual(JSON.parse(durable.bytes), saved, 'successor reports the durable result for the submitted export');
  assert.deepEqual(proof, { sha256: durable.row.sha256, identity: { dev: durable.row.dev, ino: durable.row.ino } });
  const disk = read(file);
  assert.ok(disk.row.bytes > 0);
  assert.deepEqual(saved.backup, {
    path: file, bytes: disk.row.bytes, sha256: disk.row.sha256, identity: { dev: disk.row.dev, ino: disk.row.ino }
  });

  const response = await fetch(new URL('/api/work-data/results/' + id + '/package', url), {
    headers: { 'x-wcw-token': token }, signal: AbortSignal.timeout(15000), redirect: 'error'
  });
  try {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/octet-stream');
    assert.equal(response.headers.get('content-length'), String(disk.row.bytes));
    let offset = 0;
    for await (const piece of response.body) {
      const chunk = Buffer.from(piece);
      assert.ok(disk.bytes.subarray(offset, offset + chunk.length).equals(chunk), 'downloaded export differs from the verified disk package');
      offset += chunk.length;
    }
    assert.equal(offset, disk.row.bytes, 'successor served the whole package');
  } finally {
    if (!response.bodyUsed) await response.body?.cancel();
  }
  return { bytes: disk.row.bytes, sha256: disk.row.sha256, recordSha256: durable.row.sha256 };
}

module.exports = { read, verifyExportPackage };
