#!/usr/bin/env node
'use strict';
// Build the offline EmbeddingGemma 2 profile that package-offline.ps1 needs from an already public Ruyi package.
//
//   node tools/fetch-gemma2-profile.cjs <new directory> [--zip <already downloaded package>]
//
// Writes <directory>/profile (pass it as -Gemma2Profile) and <directory>/package (the files it points to, including the
// Node runtime the profile was verified with). Windows only, like the packager.
//
// Any difference stops it: the archive must match the pinned size and SHA-256, and the profile must pass the same
// member-by-member check as the packager. Nothing in the archive runs, and <directory> is removed after a failure.
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Readable, Transform } = require('node:stream');

const PACKAGE = Object.freeze({
  url: 'https://github.com/wangzhe04/ruyi-workbench-oss/releases/download/v3.1.0-preview.4/Ruyi-v3.1.0-preview.4-slim.zip',
  bytes: 256147590,
  sha256: '31801ac815cdd4c09883d8d5050a748d671ae1bdfb1460eaf713770335bc97ab',
});
const MEMBERS = ['resources/gemma2', 'runtime/node'];
const NETWORK_ATTEMPTS = 3;
const STALL_MS = 60000;

// Copies the stream while checking it; bytes beyond the pinned size are never written.
async function copyPinned(source, target, pin) {
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  await pipeline(source, new Transform({
    transform(chunk, _encoding, done) {
      bytes += chunk.length;
      if (bytes > pin.bytes) return done(Error('Package is larger than the pinned size'));
      hash.update(chunk);
      done(null, chunk);
    },
  }), fs.createWriteStream(target, { flags: 'wx' }));
  if (bytes !== pin.bytes) throw Error('Package size differs from the pinned size: ' + bytes);
  const sha256 = hash.digest('hex');
  if (sha256 !== pin.sha256) throw Error('Package SHA-256 differs from the pinned value: ' + sha256);
}

async function download(target, pin = PACKAGE, { attempts = NETWORK_ATTEMPTS, stallMs = STALL_MS } = {}) {
  for (let attempt = 1; ; attempt++) {
    const abort = new AbortController();
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => abort.abort(Error('Download stalled')), stallMs); };
    try {
      alive();
      const response = await fetch(pin.url, { signal: abort.signal });
      if (!response.ok) throw Error('Package download failed: HTTP ' + response.status);
      const body = Readable.fromWeb(response.body);
      body.on('data', alive);
      await copyPinned(body, target, pin);
      return;
    } catch (error) {
      fs.rmSync(target, { force: true });
      // A second try helps with a broken connection. It never accepts other bytes: every try is checked in full.
      if (attempt >= attempts) throw error;
      console.error('Attempt ' + attempt + ' failed: ' + error.message);
    } finally {
      clearTimeout(timer);
      abort.abort(); // Closes a response that was refused before its body was read.
    }
  }
}

// The packaged lock names its files relative to the package; a build profile names them absolutely.
function absoluteLock(portable, root) {
  const lock = structuredClone(portable);
  const base = path.resolve(root);
  const locate = file => {
    assert.ok(typeof file === 'string' && file && !path.isAbsolute(file), 'packaged path is relative');
    const target = path.resolve(base, file);
    assert.ok(target.startsWith(base + path.sep), 'packaged path stays inside the package');
    return target;
  };
  for (const key of ['assetsRoot', 'runtimeRoot', 'workerFile']) lock[key] = locate(lock[key]);
  for (const binding of [...lock.sourceBindings, ...lock.licenseBindings, lock.node]) binding.file = locate(binding.file);
  return lock;
}

async function build(directory, { zip } = {}) {
  assert.equal(process.platform, 'win32', 'The offline profile is Windows x64 only');
  directory = path.resolve(directory);
  fs.mkdirSync(directory); // Refuses an existing directory, so old files can never be mistaken for checked ones.
  try {
    const archive = path.join(directory, 'package.zip');
    if (zip) await copyPinned(fs.createReadStream(zip), archive, PACKAGE);
    else await download(archive);

    const files = path.join(directory, 'package');
    fs.mkdirSync(files);
    cp.execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', archive, '-C', files, ...MEMBERS],
      { stdio: 'inherit', windowsHide: true });
    fs.rmSync(archive);

    const portable = JSON.parse(fs.readFileSync(path.join(files, 'resources/gemma2/portable-lock.json'), 'utf8'));
    const base = path.join(directory, 'base');
    const bytes = Buffer.from(JSON.stringify(absoluteLock(portable, fs.realpathSync.native(files))));
    fs.mkdirSync(base);
    fs.writeFileSync(path.join(base, 'asset-lock.json'), bytes, { flag: 'wx' });
    // Binds this checkout's worker sources and verifies every model, runtime, licence and Node byte.
    const profile = path.join(directory, 'profile');
    const { prepare } = require('./refreeze-gemma2-profile.cjs');
    const result = await prepare(base, crypto.createHash('sha256').update(bytes).digest('hex'), profile);
    fs.rmSync(base, { recursive: true });
    return { profile, ...result };
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    throw error;
  }
}

// The packager copies the first Node on PATH, and the profile accepts only the Node it was verified with.
function packagingEnvironment(env, profile) {
  const node = JSON.parse(fs.readFileSync(path.join(profile, 'asset-lock.json'), 'utf8')).node.file;
  const key = Object.keys(env).find(name => name.toUpperCase() === 'PATH') || 'PATH';
  return { ...env, [key]: path.dirname(node) + path.delimiter + (env[key] || '') };
}

if (require.main === module) {
  const [directory, option, zip, ...rest] = process.argv.slice(2);
  if (!directory || directory.startsWith('--') || rest.length || (option !== undefined && (option !== '--zip' || !zip))) {
    console.error('Usage: node fetch-gemma2-profile.cjs <new directory> [--zip <package.zip>]');
    process.exitCode = 2;
  } else {
    build(directory, { zip }).then(result => console.log(JSON.stringify(result)), error => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
module.exports = { PACKAGE, absoluteLock, build, copyPinned, download, packagingEnvironment };
