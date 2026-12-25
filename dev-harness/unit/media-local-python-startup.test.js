'use strict';
require('../lib/media-artifact-test-guard');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { constBlock } = require('../lib/source-slice');

const appRoot = path.resolve(__dirname, '../../ruyi-workbench');
const source = fs.readFileSync(path.join(appRoot, 'app/src/13be-media-image-host.js'), 'utf8');
const startupHashes = vm.runInNewContext(constBlock(source, 'localPythonStartupHashes') + '\nlocalPythonStartupHashes;');
const site = 'python_embed/Lib/site-packages';

function fixture(t, afterInput = () => {}, verifyMediaArtifacts = async () => {}, { closes = true, later = setTimeout } = {}) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'ruyi-python-startup-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const runtime = path.join(root, 'mcp/ai-computer-control');
  const helper = path.join(root, 'resources/native-video-read.py');
  const executable = path.join(runtime, 'python_embed/python.exe');
  const write = (relative, contents = 'unexpected startup code') => {
    const file = path.join(runtime, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
  };
  write('python_embed/python.exe', 'synthetic executable');
  for (const relative of Object.keys(startupHashes)) write('python_embed/' + relative, relative);
  for (const name of ['pythonwin', 'pywin32_system32']) fs.mkdirSync(path.join(runtime, site, name));
  fs.mkdirSync(path.dirname(helper));
  fs.copyFileSync(path.join(appRoot, 'resources/native-video-read.py'), helper);

  const spawns = [], hooks = {};
  const spawn = (file, argv, options) => {
    const child = new EventEmitter();
    spawns.push({ file, argv, options, child });
    child.stdin = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdin.destroy = () => {};
    child.stdin.end = (bytes, callback) => queueMicrotask(() => {
      assert.equal(bytes.toString(), 'synthetic input');
      callback();
      if (!closes) return;
      afterInput(write);
      child.stdout.emit('data', Buffer.from('{"ok":true}'));
      child.emit('close', 0);
    });
    return child;
  };
  const load = name => {
    if (name === 'node:child_process') return { spawn };
    if (name === '../tools/verify-media-artifacts.cjs') return { verifyMediaArtifacts };
    return require(name);
  };
  // Use synthetic startup files to keep this test independent of Full packaging.
  const hash = algorithm => ({
    update(bytes) {
      const digest = startupHashes[bytes.toString()];
      return digest ? { digest: () => digest } : crypto.createHash(algorithm).update(bytes);
    },
  });
  vm.runInNewContext(source, {
    fs, path, crypto: { createHash: hash, randomBytes: crypto.randomBytes }, Buffer, AbortSignal, TextDecoder, setTimeout: later, clearTimeout,
    require: load, process: { platform: 'win32', env: {} }, externalRoot: () => root,
    PrivacyGateway: { setHost() {} }, MediaImageService: { create: () => ({}) }, WorkDataMaintenanceHooks: {},
    MediaInspection: { videoFrames() { throw Error('unexpected video sampling'); } },
    MediaImageHooks: hooks, ProviderMediaHooks: {}, VisualMediaHooks: {},
  });
  const run = signal => hooks.runLocalMediaHelper('native-video-read.py', ['matroska'], Buffer.from('synthetic input'), {
    signal, timeoutMs: 1000, maxBytes: 1024, env: {
      OPENCV_FFMPEG_CAPTURE_OPTIONS: 'protocol_whitelist;ruyi-no-external-io|format_whitelist;matroska,webm|input_format;matroska|max_pixels;8294400',
    },
  });
  return { executable, spawns, write, run, hooks };
}

test('cold inventory gets a bounded budget on both checks, separate from decoding', async t => {
  const deadlines = new Map();
  const timeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', ms => {
    const timer = timeout(ms);
    deadlines.set(timer, ms);
    return timer;
  });
  const checks = [];
  const f = fixture(t, undefined, async (_, __, { signal }) => checks.push(deadlines.get(signal)));
  assert.equal((await f.run()).ok, true);
  assert.deepEqual(checks, [90000, 90000]);
});

test('caller cancellation still interrupts cold verification before worker launch', async t => {
  const controller = new AbortController();
  let observed = false;
  const f = fixture(t, undefined, async (_, __, { signal }) => {
    controller.abort();
    observed = signal.aborted;
    signal.throwIfAborted();
  });
  await assert.rejects(f.run(controller.signal), { code: 'privacy.image_cancelled' });
  assert.equal(observed, true);
  assert.equal(f.spawns.length, 0);
});

test('locked startup paths preserve worker launch and bypass existing bytecode caches', async t => {
  const f = fixture(t);
  f.write(`${site}/_distutils_hack/__pycache__/__init__.cpython-312.pyc`);
  assert.equal((await f.run()).ok, true);
  assert.equal((await f.run()).ok, true);
  const prefixes = f.spawns.map(({ file, argv, options }) => {
    assert.equal(file, f.executable);
    assert.equal(options.cwd, path.dirname(f.executable));
    assert.deepEqual(Array.from(argv.slice(0, 5)), ['-I', '-B', '-X', 'utf8', '-X']);
    assert.match(argv[5], /^pycache_prefix=.+\.ruyi-pycache-[a-f0-9]{32}$/);
    const prefix = argv[5].slice('pycache_prefix='.length);
    assert.equal(fs.existsSync(prefix), false);
    return prefix;
  });
  assert.equal(new Set(prefixes).size, 2);
});

for (const relative of [
  'pyvenv.cfg', 'python_embed/pyvenv.cfg', 'python_embed/added.pth', `${site}/added.pth`,
  `${site}/pywin32.pth`, `${site}/_distutils_hack/__init__.py`,
  `${site}/win32/sitecustomize.pyc`, `${site}/pythonwin/sitecustomize/__init__.py`,
  `${site}/pywin32_bootstrap.cp312-win_amd64.pyd`, `${site}/pywin32_system32/__init__.py`,
]) test(`unexpected startup input refuses before spawning ${relative}`, async t => {
  const f = fixture(t);
  f.write(relative);
  await assert.rejects(f.run(), { code: 'privacy.image_runtime_unavailable' });
  assert.equal(f.spawns.length, 0);
});

test('a new startup hook observed after worker close invalidates its result', async t => {
  const f = fixture(t, write => write(`${site}/added.pth`));
  await assert.rejects(f.run(), { code: 'privacy.image_runtime_unavailable' });
  assert.equal(f.spawns.length, 1);
});

// Closing the window and every pause ask this: a helper that may still run must never be reported as gone.
test('a local helper counts as running until it has closed, and one that never closes stays in the way', async t => {
  const clean = fixture(t);
  assert.equal(clean.hooks.helperMayStillRun(), false);
  const running = clean.run();
  assert.equal(clean.hooks.helperMayStillRun(), true, 'already while its files are checked');
  await running;
  assert.equal(clean.hooks.helperMayStillRun(), false);

  const f = fixture(t, undefined, undefined, { closes: false, later: (work, ms) => setTimeout(work, Math.min(ms, 20)) });
  await assert.rejects(f.run(), { code: 'privacy.image_worker_timeout' });
  assert.equal(f.hooks.helperMayStillRun(), true);
  f.spawns[0].child.emit('close', 0);
  assert.equal(f.hooks.helperMayStillRun(), true, 'a late close does not take it back');
  await assert.rejects(f.run(), { code: 'privacy.image_worker_busy' });
  assert.equal(f.spawns.length, 1);
});
