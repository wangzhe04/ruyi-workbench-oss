'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');

function assertSameDirectory(left, right) {
  // RootAuthority canonicalizes Windows names; a manifest may preserve the
  // original spelling. Compare real directories, not caller spelling alone.
  const real = value => fs.realpathSync.native(value);
  const fold = value => process.platform === 'win32' ? value.toLowerCase() : value;
  assert.equal(fold(real(left)), fold(real(right)), 'different physical root path');
  const a = fs.lstatSync(left, { bigint: true }), b = fs.lstatSync(right, { bigint: true });
  assert.ok(a.isDirectory() && b.isDirectory() && !a.isSymbolicLink() && !b.isSymbolicLink(), 'real directory identities required');
  assert.ok(a.ino > 0n && b.ino > 0n && a.dev === b.dev && a.ino === b.ino, 'different physical directory identity');
}

module.exports = { assertSameDirectory };
