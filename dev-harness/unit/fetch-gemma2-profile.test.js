'use strict';
// The release dry run takes the EmbeddingGemma profile from the public Preview 4 package.
// These tests use small local files; the real 256 MB package is checked by the dry run itself.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { Readable } = require('node:stream');

const ROOT = path.resolve(__dirname, '../..');
const SCRIPT = path.join(ROOT, 'ruyi-workbench/tools/fetch-gemma2-profile.cjs');
const tool = require(SCRIPT);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const scratch = t => {
  const directory = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-gemma2-source-')));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
};
async function serve(t, handler) {
  let requests = 0;
  const server = http.createServer((request, response) => handler(response, ++requests));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { url: 'http://127.0.0.1:' + server.address().port + '/package.zip', count: () => requests };
}

test('the pin is the slim package that the Preview 4 qualification recorded', () => {
  const receipt = JSON.parse(fs.readFileSync(path.join(ROOT,
    'docs/optimization-plan/evidence/semantic-retrieval-20261116/preview4-windows-20261217/package-qualification.json'), 'utf8'));
  assert.equal(tool.PACKAGE.sha256, receipt.packages.slim.zipSha256);
  assert.match(tool.PACKAGE.url, /^https:\/\/github\.com\/wangzhe04\/ruyi-workbench-oss\/releases\/download\/v3\.1\.0-preview\.4\//);
  assert.ok(Object.isFrozen(tool.PACKAGE));
});

test('only the exact pinned bytes are accepted', async t => {
  const directory = scratch(t), good = Buffer.from('public package bytes'), pin = { bytes: good.length, sha256: sha(good) };
  const copy = (name, bytes) => tool.copyPinned(Readable.from([bytes]), path.join(directory, name), pin);
  await copy('good', good);
  assert.deepEqual(fs.readFileSync(path.join(directory, 'good')), good);
  const changed = Buffer.from(good); changed[3] ^= 1;
  await assert.rejects(copy('changed', changed), /SHA-256/);
  await assert.rejects(copy('short', good.subarray(1)), /size differs/);
  await assert.rejects(copy('long', Buffer.concat([good, good])), /larger/);
  await assert.rejects(copy('good', good), { code: 'EEXIST' });
});

test('a broken connection is tried again, but wrong bytes and HTTP errors end in a failure', { timeout: 30000 }, async t => {
  const directory = scratch(t), good = Buffer.from('public package bytes'), target = path.join(directory, 'package.zip');
  const pin = url => ({ url, bytes: good.length, sha256: sha(good) });

  const flaky = await serve(t, (response, request) => {
    if (request > 1) return response.end(good);
    response.writeHead(200, { 'content-length': good.length });
    response.write(good.subarray(0, 4), () => response.destroy());
  });
  await tool.download(target, pin(flaky.url));
  assert.equal(flaky.count(), 2);
  assert.deepEqual(fs.readFileSync(target), good);
  fs.rmSync(target);

  for (const [handler, expected] of [
    [response => response.end(Buffer.alloc(good.length)), /SHA-256/],
    [response => { response.statusCode = 404; response.end(good); }, /HTTP 404/],
  ]) {
    const server = await serve(t, handler);
    await assert.rejects(tool.download(target, pin(server.url)), expected);
    assert.equal(server.count(), 3);
    assert.equal(fs.existsSync(target), false, 'nothing is left behind');
  }

  const silent = await serve(t, response => response.writeHead(200).write(good.subarray(0, 4)));
  await assert.rejects(tool.download(target, pin(silent.url), { attempts: 1, stallMs: 200 }), /stalled|abort/i);
  assert.equal(fs.existsSync(target), false);
});

test('packaged paths become absolute and cannot leave the package', t => {
  const root = scratch(t);
  const portable = {
    assetsRoot: 'resources/gemma2/model', runtimeRoot: 'resources/gemma2/runtime', workerFile: 'resources/gemma2/worker.cjs',
    sourceBindings: [{ file: 'resources/gemma2/worker.cjs' }], licenseBindings: [{ file: 'resources/gemma2/model/LICENSE' }],
    node: { file: 'runtime/node/node.exe' },
  };
  const before = structuredClone(portable), lock = tool.absoluteLock(portable, root);
  assert.equal(lock.node.file, path.join(root, 'runtime/node/node.exe'));
  assert.equal(lock.licenseBindings[0].file, path.join(root, 'resources/gemma2/model/LICENSE'));
  assert.equal(lock.assetsRoot, path.join(root, 'resources/gemma2/model'));
  assert.deepEqual(portable, before);
  for (const file of ['../outside', 'resources/../../outside', path.join(root, 'absolute'), '.', '', undefined])
    assert.throws(() => tool.absoluteLock({ ...portable, node: { file } }, root), /packaged path/);
});

test('a wrong archive leaves no directory, and an existing directory is refused untouched', { skip: process.platform !== 'win32' && 'Windows only' }, async t => {
  const directory = scratch(t), zip = path.join(directory, 'other.zip'), target = path.join(directory, 'profile');
  fs.writeFileSync(zip, 'not the pinned package');
  const result = cp.spawnSync(process.execPath, [SCRIPT, target, '--zip', zip], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /Package size differs/);
  assert.equal(fs.existsSync(target), false);
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'keep.txt'), 'mine');
  await assert.rejects(tool.build(target, { zip }), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(path.join(target, 'keep.txt'), 'utf8'), 'mine');
  assert.equal(cp.spawnSync(process.execPath, [SCRIPT], { windowsHide: true }).status, 2);
});

test('the packager gets the Node that belongs to the profile first on PATH', t => {
  const profile = scratch(t), node = path.join(profile, 'node-home', 'node.exe');
  fs.writeFileSync(path.join(profile, 'asset-lock.json'), JSON.stringify({ node: { file: node } }));
  const env = { Path: 'system', OTHER: 'kept' };
  assert.deepEqual(tool.packagingEnvironment(env, profile), { Path: path.dirname(node) + path.delimiter + 'system', OTHER: 'kept' });
  assert.deepEqual(env, { Path: 'system', OTHER: 'kept' });
  assert.throws(() => tool.packagingEnvironment(env, path.join(profile, 'missing')), { code: 'ENOENT' });
});

test('CI fetches the profile before the dry run and lets neither step fail silently', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github/workflows/e2e.yml'), 'utf8');
  const start = workflow.indexOf('\n  release-dryrun:\n');
  assert.ok(start > 0);
  const job = workflow.slice(start + 1).split(/\n  (?=[a-z][\w-]*:\n)/)[0];
  const runs = [...job.matchAll(/^\s*run:\s*(.+)$/gm)].map(match => match[1].trim());
  const fetching = runs.indexOf('node ruyi-workbench/tools/fetch-gemma2-profile.cjs "${{ runner.temp }}/gemma2"');
  const dryRun = runs.indexOf('node dev-harness/release-dryrun.js --pkg --gemma2-profile "${{ runner.temp }}/gemma2/profile"');
  assert.ok(fetching >= 0 && dryRun > fetching, runs.join('\n'));
  assert.doesNotMatch(job, /continue-on-error|^\s*(?:-\s+)?(?:if|shell):/m);
});
