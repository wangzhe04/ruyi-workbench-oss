'use strict';
// DPAPI cold-start faults: a protected blob must refuse to decrypt after tampering
// or under a different entropy (proxy for a different account/cold context), and
// must never fall back to plaintext or leave helper uncertainty behind.
const { test } = require('node:test'), assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');
const api = loadServerInternals(['LocalSecretCrypto']);
const win = process.platform === 'win32';
test('dpapi round trip keeps bytes and refuses tampering without helper uncertainty', { skip: !win }, async () => {
  const entropy = Buffer.from('ruyi-cold-start-entropy');
  const secret = Buffer.from('COLD START PRIVATE');
  const wrapped = await api.LocalSecretCrypto.run('protect', secret, entropy).catch(error => error);
  if (Buffer.isBuffer(wrapped)) {
    const plain = await api.LocalSecretCrypto.run('unprotect', wrapped, entropy);
    assert.deepEqual(Buffer.from(plain), secret);
  } else {
    // Some Windows images lack a usable DPAPI profile; the refusal must be typed.
    assert.match(String(wrapped.code || ''), /local_crypto\./);
  }
  const bad = Buffer.from(wrapped);
  bad[bad.length - 1] ^= 1;
  await assert.rejects(() => api.LocalSecretCrypto.run('unprotect', bad, entropy), error => /local_crypto\./.test(String(error.code || '')));
  assert.equal(api.LocalSecretCrypto.helperMayStillRun(), false);
  await assert.rejects(() => api.LocalSecretCrypto.run('unprotect', bad, Buffer.from('other-entropy')), error => /local_crypto\./.test(String(error.code || '')));
});
test('the helper gets the secret only through its input: nothing of it stands in arguments or environment, and it answers while its input is still open', { skip: !win }, async t => {
  const childProcess = require('node:child_process'), spawn = childProcess.spawn, secret = Buffer.from('SYNTHETIC only 7c ' + 'x'.repeat(20)), entropy = Buffer.from('ruyi-arguments'), seen = [];
  process.env.RUYI_BOT_SYNTHETIC = secret.toString(); t.after(() => { childProcess.spawn = spawn; delete process.env.RUYI_BOT_SYNTHETIC; });
  childProcess.spawn = (file, args, options) => { seen.push(JSON.stringify([file, args, options.env]) + Buffer.from(args.at(-1), 'base64').toString('utf16le')); const child = spawn(file, args, options), end = child.stdin.end;
    child.stdin.end = text => child.stdin.write(text); child.on('close', () => end.call(child.stdin)); return child; };
  const locked = await api.LocalSecretCrypto.run('protect', secret, entropy); assert.deepEqual(Buffer.from(await api.LocalSecretCrypto.run('unprotect', locked, entropy)), secret);
  assert.equal(seen.length, 2); for (const text of seen) for (const form of [secret.toString(), secret.toString('base64'), secret.toString('hex')]) assert.ok(!text.includes(form));
});
test('dpapi rejects malformed inputs before any helper process', { skip: !win }, async () => {
  for (const input of [Buffer.alloc(0), Buffer.alloc(4 * 1024 * 1024 + 1)]) {
    await assert.rejects(() => api.LocalSecretCrypto.run('protect', input, Buffer.alloc(0)), { code: 'local_crypto.input_invalid' });
  }
  await assert.rejects(() => api.LocalSecretCrypto.run('unknown', Buffer.from('x'), Buffer.alloc(0)), { code: 'local_crypto.input_invalid' });
  assert.equal(api.LocalSecretCrypto.helperMayStillRun(), false);
});
