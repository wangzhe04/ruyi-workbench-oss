'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { assertSameDirectory } = require('../lib/same-directory');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-Same-Directory-数据-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('Windows canonical case spelling names the same real directory, while a different physical root never does', t => {
  const root = fixture(t), other = path.join(root, 'different-root'); fs.mkdirSync(other);
  assertSameDirectory(root, fs.realpathSync.native(root));
  if (process.platform === 'win32') assertSameDirectory(root.toLowerCase(), root.toUpperCase());
  else assert.throws(() => assertSameDirectory(root.toLowerCase(), root.toUpperCase()));
  assert.throws(() => assertSameDirectory(root, other), /different physical root path/);
  assert.throws(() => assertSameDirectory(root, path.join(root, 'missing')), { code: 'ENOENT' });
});

test('a link to the directory and a plain file are refused even though both names lead to the same place', t => {
  const root = fixture(t), real = path.join(root, 'real'), link = path.join(root, 'link'), file = path.join(root, 'file');
  fs.mkdirSync(real); fs.symlinkSync(real, link, 'junction'); fs.writeFileSync(file, 'synthetic');
  assert.throws(() => assertSameDirectory(link, real), /real directory identities required/);
  assert.throws(() => assertSameDirectory(file, file), /real directory identities required/);
});
