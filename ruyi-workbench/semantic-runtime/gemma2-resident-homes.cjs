'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const folders = ['cache', 'local', 'roaming', 'tmp'];
const receiptName = /^resident-owner-([a-f0-9]{24})-([a-f0-9]{64})\.json$/;
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const refused = () => Object.assign(Error('EG2_RESIDENT_HOME_OWNER'), {code:'EG2_RESIDENT_HOME_OWNER'});

// Keep IDs as strings. NTFS file IDs cannot be represented exactly by JS numbers.
function statDirect(file, directory) {
  const stat = fs.lstatSync(file, {bigint:true});
  if (stat.ino <= 0n || (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1n) ||
      path.relative(file, fs.realpathSync.native(file)) !== '') throw refused();
  return stat;
}
function id(stat) {
  return [String(stat.dev), String(stat.ino), String(stat.birthtimeNs)];
}
function dirId(file) { return id(statDirect(file, true)); }
function readFile(file, limit) {
  const initial = statDirect(file, false);
  const fd = fs.openSync(file, 'r');
  try {
    const stat = fs.fstatSync(fd, {bigint:true});
    if (!same(id(initial), id(stat)) || stat.size > BigInt(limit)) throw refused();
    const bytes = Buffer.alloc(Number(stat.size));
    if (fs.readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length ||
        !same(id(statDirect(file, false)), id(stat))) throw refused();
    const text = bytes.toString('utf8');
    if (!bytes.equals(Buffer.from(text))) throw refused();
    return {id:id(stat), text};
  } finally { fs.closeSync(fd); }
}
function live(row) {
  return row?.exists === true && Number.isSafeInteger(row.pid) && row.pid > 0 &&
    typeof row.creationFileTime === 'string' && /^[1-9]\d{0,18}$/.test(row.creationFileTime) &&
    (row.creationFileTime.length < 19 || row.creationFileTime <= '2650467743999999999');
}
function exited(original, row) {
  if (!live(original)) return false;
  if (row?.exists === false) return (row.pid === undefined || row.pid === original.pid) && row.creationFileTime == null;
  return live(row) && row.pid === original.pid && row.creationFileTime !== original.creationFileTime;
}

function residentHomes({directory, dataRoot, lockSha256}) {
  directory = path.resolve(directory);
  const root = path.join(directory, 'resident-homes');
  const ownerRoot = dataRoot && path.resolve(dataRoot);
  const journal = ownerRoot && path.join(ownerRoot, 'gemma2-resident-owners');
  function scope() {
    const canonical = process.platform === 'win32' ? ownerRoot.toLowerCase() : ownerRoot;
    return sha(JSON.stringify([canonical, dirId(ownerRoot), dirId(directory), dirId(root), lockSha256]));
  }
  function journalId() {
    dirId(ownerRoot);
    return dirId(journal);
  }
  function snapshot(home, token) {
    const marker = readFile(path.join(home, 'OWNER.json'), 1024);
    const value = JSON.parse(marker.text);
    if (value.owner !== 'embeddinggemma2-live-host' || value.synthetic !== false || value.token !== token) throw refused();
    return {directory:dirId(home), markerId:marker.id, markerHash:sha(marker.text),
      folders:Object.fromEntries(folders.map(name => [name, dirId(path.join(home, name))]))};
  }
  function create() {
    fs.mkdirSync(root, {recursive:true, mode:0o700});
    const rootId = dirId(root);
    const key = ownerRoot && scope();
    const token = crypto.randomBytes(12).toString('hex');
    const home = path.join(root, token);
    fs.mkdirSync(home, {mode:0o700});
    for (const name of folders) fs.mkdirSync(path.join(home, name), {mode:0o700});
    const marker = {owner:'embeddinggemma2-live-host', synthetic:false, token};
    if (key) marker.scope = key;
    fs.writeFileSync(path.join(home, 'OWNER.json'), JSON.stringify(marker)+'\n', {flag:'wx', mode:0o600});
    const proof = snapshot(home, token);
    let receipt;
    function record(service, worker) {
      if (!ownerRoot || !live(service) || !live(worker) || service.pid === worker.pid || receipt) throw refused();
      if (key !== scope()) throw refused();
      fs.mkdirSync(journal, {recursive:true, mode:0o700});
      const parent = journalId();
      if (!same(rootId, dirId(root)) || !same(proof, snapshot(home, token))) throw refused();
      const value = {version:1, scope:key, token, proof, service, worker};
      const text = JSON.stringify(value);
      const file = path.join(journal, 'resident-owner-'+token+'-'+sha(text)+'.json');
      // A crash during this exclusive write leaves unreadable evidence, never authority to delete.
      const fd = fs.openSync(file, 'wx', 0o600);
      try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      receipt = {file, parent, original:readFile(file, 8192)};
    }
    function cleanup() {
      if (!same(rootId, dirId(root)) || !same(proof, snapshot(home, token))) throw refused();
      // The current service already proved its exact worker exited (or never spawned).
      fs.rmSync(home, {recursive:true});
      if (receipt && same(receipt.parent, journalId()) && same(receipt.original, readFile(receipt.file, 8192))) fs.unlinkSync(receipt.file);
    }
    return {home, token, record, cleanup};
  }

  // Only recover the directory shape generated by create(). Unexpected files, links,
  // altered IDs and nonempty caches require their original owner; never recurse here.
  function checkRetired(home, value, partial) {
    if (!same(dirId(home), value.proof.directory)) throw refused();
    const names = fs.readdirSync(home);
    if (!partial && names.length !== folders.length + 1) throw refused();
    for (const name of names) {
      const file = path.join(home, name);
      if (name === 'OWNER.json') {
        const marker = readFile(file, 1024);
        const v = JSON.parse(marker.text);
        if (v.token !== value.token || v.scope !== value.scope || v.synthetic !== false || v.owner !== 'embeddinggemma2-live-host' ||
            !same(marker.id, value.proof.markerId) || sha(marker.text) !== value.proof.markerHash) throw refused();
      } else if (!folders.includes(name) || !same(dirId(file), value.proof.folders[name]) || fs.readdirSync(file).length) throw refused();
    }
    return names;
  }
  async function recover(observe) {
    if (!ownerRoot || !fs.existsSync(journal) || !fs.existsSync(root)) return;
    const key = scope(), parent = journalId();
    const observations = new Map();
    function sample(pid) {
      if (!observations.has(pid)) observations.set(pid, Promise.resolve().then(() => observe(pid)));
      return observations.get(pid);
    }
    for (const name of fs.readdirSync(journal)) {
      const match = receiptName.exec(name);
      if (!match) continue;
      const [, token, digest] = match;
      try {
        const file = path.join(journal, name);
        const original = readFile(file, 8192);
        if (sha(original.text) !== digest) continue;
        const value = JSON.parse(original.text);
        if (value.version !== 1 || value.scope !== key || value.token !== token || !live(value.service) ||
            !live(value.worker) || value.service.pid === value.worker.pid) continue;
        if (!exited(value.service, await sample(value.service.pid)) || !exited(value.worker, await sample(value.worker.pid))) continue;
        if (scope() !== key || !same(journalId(), parent) || !same(original, readFile(file, 8192))) continue;
        const home = path.join(root, token), retired = path.join(root, '.retiring-'+token);
        // Rename in the same directory before removing anything. Two concurrent successors
        // cannot mistake the original name for a directory they have already claimed.
        if (fs.existsSync(home)) {
          if (fs.existsSync(retired)) continue;
          checkRetired(home, value, false);
          fs.renameSync(home, retired);
          // Restore a displaced object, but never move our own directory back
          // while a concurrent successor is finishing its partial cleanup.
          if (!same(id(fs.lstatSync(retired, {bigint:true})), value.proof.directory)) {
            if (!fs.existsSync(home)) fs.renameSync(retired, home);
            throw refused();
          }
        }
        if (fs.existsSync(retired)) {
          const entries = checkRetired(retired, value, true);
          for (const folder of folders) {
            if (!entries.includes(folder)) continue;
            const child = path.join(retired, folder);
            if (!same(dirId(retired), value.proof.directory) || !same(dirId(child), value.proof.folders[folder])) throw refused();
            fs.rmdirSync(child);
          }
          if (entries.includes('OWNER.json')) {
            checkRetired(retired, value, true);
            fs.unlinkSync(path.join(retired, 'OWNER.json'));
          }
          if (!same(dirId(retired), value.proof.directory)) throw refused();
          fs.rmdirSync(retired);
        }
        if (scope() === key && same(journalId(), parent) && same(original, readFile(file, 8192))) fs.unlinkSync(file);
      } catch { /* Incomplete proof or a concurrent cleanup. Leave it for a later launch. */ }
    }
  }
  return {create, recover};
}

module.exports = {residentHomes};
