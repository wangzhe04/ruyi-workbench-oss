'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const contract = require('../../ruyi-workbench/semantic-runtime/gemma2-source/embeddinggemma2-live-contract.cjs');
const { ASSETS, validate, RELEASE_RUNTIME_NOTICE } = require('../../ruyi-workbench/semantic-runtime/gemma2-profile-validation.cjs');

const workbench = path.resolve(__dirname, '../../ruyi-workbench');

test('the frozen CPU notice matches the text shipped by the bundler', () => {
  const bytes = fs.readFileSync(path.join(workbench, 'semantic-runtime/licenses/gemma2-cpu-NOTICE.txt'));
  assert.deepEqual({bytes: bytes.length, sha256: contract.hash(bytes)}, RELEASE_RUNTIME_NOTICE);
  assert.match(bytes.toString(), /Microsoft Visual C\+\+ v14 x64 runtime/);
});

// Set this to a locally refrozen asset-lock.json directory to exercise the actual 605 files.
const bundleProfile = process.env.RUYI_TEST_GEMMA2_BUNDLE_PROFILE;
test('a legacy Gemma profile produces a verified CPU-only package without modifying its source', {skip: !bundleProfile}, async t => {
  const profileFile = path.join(bundleProfile, 'asset-lock.json');
  const before = fs.readFileSync(profileFile);
  const source = JSON.parse(before);
  const oldNotice = source.licenseBindings.find(b => contract.same(b.file, path.join(source.runtimeRoot, 'licenses/NOTICE.txt')));
  assert.equal(oldNotice.sha256, '56d0289365348977c21a3b53472afad991893276f88160ba4171059995dfe58b');
  const stage = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'gemma-notice-'));
  t.after(() => fs.rmSync(stage, {recursive:true, force:true}));
  fs.mkdirSync(path.join(stage, 'resources'));
  fs.mkdirSync(path.join(stage, 'runtime/node'), {recursive:true});
  fs.copyFileSync(source.node.file, path.join(stage, 'runtime/node/node.exe'));
  require('node:child_process').execFileSync(process.execPath, [path.join(workbench, 'tools/bundle-gemma2.cjs'), stage, bundleProfile]);
  assert.deepEqual(fs.readFileSync(profileFile), before);
  await validate(source).verify(source);

  const packaged = JSON.parse(fs.readFileSync(path.join(stage, 'resources/gemma2/portable-lock.json')));
  for (const key of ['assetsRoot', 'runtimeRoot', 'workerFile']) packaged[key] = path.join(stage, packaged[key]);
  for (const item of [...packaged.sourceBindings, ...packaged.licenseBindings, packaged.node]) item.file = path.join(stage, item.file);
  await validate(packaged).verify(packaged);
  assert.equal(contract.fingerprint(packaged), contract.fingerprint(source));
  assert.equal(contract.vectorSpaceId(packaged), contract.vectorSpaceId(source));
  assert.equal(packaged.payload.extraLicenseBytes, packaged.licenseBindings.reduce((total, item) => total + item.bytes, 0));
  assert.equal(packaged.payload.vcRuntimeOfflineRedistribution, 'EXTERNAL_PREREQUISITE_NOT_BUNDLED');
  const newNotice = packaged.licenseBindings.find(b => contract.same(b.file, path.join(packaged.runtimeRoot, 'licenses/NOTICE.txt')));
  assert.equal(newNotice.sha256, RELEASE_RUNTIME_NOTICE.sha256);
  assert.equal(newNotice.bytes, RELEASE_RUNTIME_NOTICE.bytes);
  assert.deepEqual(packaged.licenseBindings.filter(b => b !== newNotice).map(b => b.sha256),
    source.licenseBindings.filter(b => b !== oldNotice).map(b => b.sha256));

  // The notice must be pinned at its own path and its actual bytes must match that pin.
  fs.writeFileSync(newNotice.file, Buffer.alloc(newNotice.bytes));
  await assert.rejects(validate(packaged).verify(packaged), {code:'EG2_LICENSE_INTEGRITY'});
  newNotice.sha256 = contract.hash(fs.readFileSync(newNotice.file));
  assert.throws(() => validate(packaged), {code:'semantic.gemma2_profile_contract'});

  // The payload summary was optional in older input profiles.
  const legacy = path.join(stage, 'legacy-profile');
  fs.mkdirSync(legacy);
  const withoutPayload = {...source};
  delete withoutPayload.payload;
  fs.writeFileSync(path.join(legacy, 'asset-lock.json'), JSON.stringify(withoutPayload));
  const legacyStage = path.join(stage, 'legacy-package');
  fs.mkdirSync(path.join(legacyStage, 'resources'), {recursive:true});
  fs.mkdirSync(path.join(legacyStage, 'runtime/node'), {recursive:true});
  fs.copyFileSync(source.node.file, path.join(legacyStage, 'runtime/node/node.exe'));
  require('node:child_process').execFileSync(process.execPath, [path.join(workbench, 'tools/bundle-gemma2.cjs'), legacyStage, legacy]);
  const legacyPackage = JSON.parse(fs.readFileSync(path.join(legacyStage, 'resources/gemma2/portable-lock.json')));
  assert.equal(legacyPackage.payload.extraLicenseBytes, packaged.payload.extraLicenseBytes);
  assert.equal(legacyPackage.payload.vcRuntimeOfflineRedistribution, packaged.payload.vcRuntimeOfflineRedistribution);
});

test('resident thread policy honors two-core and desktop CPU budgets', () => {
  assert.deepEqual([1, 2, 7, 8, 11, 12, 32].map(contract.threadCount), [2, 2, 2, 3, 3, 4, 4]);
  assert.equal(Object.hasOwn(contract.SPEC, 'intraOpNumThreads'), false);
});

test('space identity follows the model, tokenizer and graph while allowing runtime rebinding', t => {
  const assets = Object.entries(ASSETS).map(([path, [bytes, sha256]]) => ({ path, bytes, sha256 }));
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gemma-space-'));
  t.after(() => fs.rmSync(runtimeRoot, { recursive: true, force: true }));
  function lockFor(runtimeVersion, tokenizerVersion) {
    const bytes = JSON.stringify({ packages: {
      'node_modules/onnxruntime-node': { version: runtimeVersion },
      'node_modules/@huggingface/tokenizers': { version: tokenizerVersion }
    } });
    fs.writeFileSync(path.join(runtimeRoot, 'package-lock.json'), bytes);
    return { assets, spec: contract.SPEC, runtimeRoot, packageLockSha256: contract.hash(bytes) };
  }
  const lock = lockFor('1.30.0', '0.2.0');
  const space = contract.vectorSpaceId(lock);
  const scorer = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'), 'utf8');
  const api = vm.runInNewContext(scorer + '\nSemanticRetrieval;', { require, Date });
  assert.equal(api.vectorSpaceFor(api.windowPolicy.CONTRACT.modelFingerprint), space);
  assert.equal(api.vectorSpaceFor('unknown-fingerprint'), null);
  assert.match(space, /^sha256:[a-f0-9]{64}$/);
  assert.equal(contract.vectorSpaceId({ ...lock, assets: assets.slice().reverse(), node: { sha256: 'new' } }), space);
  for (const field of assets.filter(asset => asset.path !== 'README.md')) {
    const changed = assets.map(asset => asset === field ? { ...asset, sha256: crypto.createHash('sha256').update('altered').digest('hex') } : asset);
    assert.notEqual(contract.vectorSpaceId({ ...lock, assets: changed }), space, field.path);
  }
  assert.notEqual(contract.vectorSpaceId({ ...lock, spec: { ...lock.spec, pooling: 'other' } }), space);
  assert.notEqual(contract.vectorSpaceId(lockFor('1.31.0', '0.2.0')), space);
  assert.notEqual(contract.vectorSpaceId(lockFor('1.30.0', '0.3.0')), space);
  assert.throws(() => contract.vectorSpaceId(lock), { code: 'EG2_DEPENDENCY_LOCK_INTEGRITY' });
});
