'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {validate, RELEASE_RUNTIME_NOTICE} = require('../semantic-runtime/gemma2-profile-validation.cjs');

async function bundle(stage, profile) {
  const lock = JSON.parse(fs.readFileSync(path.join(profile, 'asset-lock.json'), 'utf8'));
  const contract = validate(lock);
  await contract.verify(lock);
  const prefix = 'resources/gemma2';
  const destination = path.join(stage, prefix);
  fs.mkdirSync(destination);
  function copy(source, relative) {
    const target = path.join(stage, relative);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
    return relative;
  }
  function copyFrom(base, relative, folder) {
    if (path.isAbsolute(relative) || !path.resolve(base, relative).startsWith(path.resolve(base) + path.sep))
      throw Error('Candidate member outside source');
    return copy(path.join(base, relative), prefix + '/' + folder + '/' + relative.replaceAll('\\', '/'));
  }
  for (const asset of lock.assets) copyFrom(lock.assetsRoot, asset.path, 'model');
  for (const entry of lock.runtimeInventory) copyFrom(lock.runtimeRoot, 'node_modules/' + entry.path, 'runtime');
  copyFrom(lock.runtimeRoot, 'package-lock.json', 'runtime');
  // Node's loader uses the package manifest as a module resolution anchor.
  copyFrom(lock.runtimeRoot, 'package.json', 'runtime');
  const runtimeNotice = path.join(lock.runtimeRoot, 'licenses/NOTICE.txt');
  for (const binding of lock.licenseBindings) {
    if (contract.same(binding.file, runtimeNotice)) {
      const noticeSource = path.join(__dirname, '../semantic-runtime/licenses/gemma2-cpu-NOTICE.txt');
      binding.file = copy(noticeSource, prefix + '/runtime/licenses/NOTICE.txt');
      const bytes = fs.readFileSync(path.join(stage, binding.file));
      if (bytes.length !== RELEASE_RUNTIME_NOTICE.bytes || contract.hash(bytes) !== RELEASE_RUNTIME_NOTICE.sha256)
        throw Error('Gemma CPU runtime distribution notice mismatch');
      Object.assign(binding, RELEASE_RUNTIME_NOTICE);
      continue;
    }
    const isModel = binding.file.startsWith(lock.assetsRoot + path.sep);
    const base = isModel ? lock.assetsRoot : lock.runtimeRoot;
    binding.file = copyFrom(base, path.relative(base, binding.file), isModel ? 'model' : 'runtime');
  }
  lock.payload = {
    ...lock.payload,
    extraLicenseBytes: lock.licenseBindings.reduce((total, binding) => total + binding.bytes, 0),
    vcRuntimeOfflineRedistribution: 'EXTERNAL_PREREQUISITE_NOT_BUNDLED',
  };
  for (const binding of lock.sourceBindings)
    binding.file = copy(binding.file, prefix + '/' + path.basename(binding.file));
  lock.workerFile = prefix + '/' + path.basename(lock.workerFile);
  lock.assetsRoot = prefix + '/model';
  lock.runtimeRoot = prefix + '/runtime';
  lock.node.file = 'runtime/node/node.exe';
  const node = fs.readFileSync(path.join(stage, lock.node.file));
  if (crypto.createHash('sha256').update(node).digest('hex') !== lock.node.sha256) throw Error('Candidate Node mismatch');
  fs.writeFileSync(path.join(destination, 'portable-lock.json'), JSON.stringify(lock), {flag: 'wx'});

}
bundle(...process.argv.slice(2).map(p => path.resolve(p))).catch(error => { console.error(error); process.exitCode = 1; });
