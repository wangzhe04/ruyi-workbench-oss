'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { residentHomes } = require('../../ruyi-workbench/semantic-runtime/gemma2-resident-homes.cjs');

const service = { exists: true, pid: 101, creationFileTime: '133800000000000001' };
const worker = { exists: true, pid: 102, creationFileTime: '133800000000000002' };
const absent = pid => ({ exists: false, pid });

function fixture(t) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'gemma2-home-recovery-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, 'profile'), dataRoot = path.join(root, 'instance');
  fs.mkdirSync(directory);
  fs.mkdirSync(dataRoot);
  const options = { directory, dataRoot, lockSha256: '3'.repeat(64) };
  return { root, directory, dataRoot, options, homes: residentHomes(options) };
}

async function recorded(homes, owner = service, model = worker) {
  const entry = homes.create();
  await entry.record(owner, model);
  return entry.home;
}

function markerIdentity(home) {
  const marker = path.join(home, 'OWNER.json');
  return [fs.lstatSync(home, { bigint: true }).ino, fs.lstatSync(marker, { bigint: true }).ino,
    fs.readFileSync(marker, 'utf8')];
}

function readOwner(home) {
  return JSON.parse(fs.readFileSync(path.join(home, 'OWNER.json'), 'utf8'));
}

function receiptFor(dataRoot, home) {
  const registry = path.join(dataRoot, 'gemma2-resident-owners');
  const files = fs.readdirSync(registry).filter(name => name.startsWith('resident-owner-' + path.basename(home) + '-'));
  assert.equal(files.length, 1);
  return path.join(registry, files[0]);
}

test('a restart reclaims its retired worker and preserves the other data root on the same profile', async t => {
  const { root, options, homes } = fixture(t);
  const peerRoot = path.join(root, 'peer');
  fs.mkdirSync(peerRoot);
  const peer = residentHomes({ ...options, dataRoot: peerRoot });
  const retired = await recorded(homes);
  const other = await recorded(peer, { ...service, pid: 201 }, { ...worker, pid: 202 });
  const peerIdentity = markerIdentity(other);
  const probed = new Set();
  await residentHomes(options).recover(pid => { probed.add(pid); return absent(pid); });
  assert.equal(fs.existsSync(retired), false);
  assert.deepEqual(markerIdentity(other), peerIdentity);
  assert.deepEqual(probed, new Set([service.pid, worker.pid]));
  await peer.recover(absent);
  assert.equal(fs.existsSync(other), false);
});

test('a live service or worker alone retains its original private home', async t => {
  const { homes } = fixture(t);
  const home = await recorded(homes);
  const original = markerIdentity(home);
  for (const active of [service, worker]) {
    await homes.recover(pid => pid === active.pid ? active : absent(pid));
    assert.deepEqual(markerIdentity(home), original);
  }
});

test('home metadata binds both the data root and profile independently of the journal', async t => {
  const { root, options, homes } = fixture(t);
  const peerRoot = path.join(root, 'peer'), otherProfile = path.join(root, 'other-profile');
  fs.mkdirSync(peerRoot);
  fs.mkdirSync(otherProfile);
  const peer = residentHomes({ ...options, dataRoot: peerRoot });
  const other = residentHomes({ ...options, directory: otherProfile });
  const home = await recorded(homes), peerHome = await recorded(peer), otherHome = await recorded(other);
  const scopes = [home, peerHome, otherHome].map(entry => readOwner(entry).scope);
  for (const key of scopes) assert.match(key, /^[a-f0-9]{64}$/);
  assert.equal(new Set(scopes).size, 3);
  const original = markerIdentity(home);
  // Assemble synthetic mixed-scope metadata with a valid checksum, as can happen after a copy.
  // The journal and physical home must independently agree on the same owner.
  const receipt = JSON.parse(fs.readFileSync(receiptFor(options.dataRoot, home), 'utf8'));
  receipt.scope = readOwner(peerHome).scope;
  const bytes = Buffer.from(JSON.stringify(receipt));
  const checksum = crypto.createHash('sha256').update(bytes).digest('hex');
  const mixed = path.join(peerRoot, 'gemma2-resident-owners', 'resident-owner-' + path.basename(home) + '-' + checksum + '.json');
  fs.writeFileSync(mixed, bytes, { flag: 'wx' });
  await peer.recover(absent);
  assert.deepEqual(markerIdentity(home), original);
  assert.equal(fs.existsSync(peerHome), false);
});

test('a validly shaped process tuple changed in a stored receipt does not authorize removal', async t => {
  const { dataRoot, homes } = fixture(t);
  const home = await recorded(homes), original = markerIdentity(home), file = receiptFor(dataRoot, home);
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  stored.worker.creationFileTime = String(BigInt(stored.worker.creationFileTime) - 1n);
  fs.writeFileSync(file, JSON.stringify(stored));
  const seen = [];
  await homes.recover(pid => { seen.push(pid); return pid === worker.pid ? worker : absent(pid); });
  assert.deepEqual(markerIdentity(home), original);
  assert.deepEqual(seen, [], 'invalid receipt rejected before any process probes');
});

test('a failed or ambiguous process observation retains the directory and allows a later retry', async t => {
  const { homes } = fixture(t);
  const home = await recorded(homes);
  const original = markerIdentity(home);
  for (const uncertain of [
    () => { throw Object.assign(new Error('access denied'), { code: 'EACCES' }); },
    () => ({ exists: true, pid: worker.pid }),
    () => ({ ...worker, creationFileTime: '0' + worker.creationFileTime }),
    () => ({ exists: false, pid: service.pid })
  ]) {
    await homes.recover(pid => pid === worker.pid ? uncertain() : absent(pid));
    assert.deepEqual(markerIdentity(home), original);
  }
  await homes.recover(absent);
  assert.equal(fs.existsSync(home), false);
});

test('concurrent restarts reclaim once when the original process identities have both been reused', async t => {
  const { options, homes } = fixture(t);
  const home = await recorded(homes);
  async function reused(pid) {
    await new Promise(resolve => setImmediate(resolve));
    return { exists: true, pid, creationFileTime: '133900000000000000' };
  }
  await Promise.all([homes.recover(reused), residentHomes(options).recover(reused)]);
  assert.equal(fs.existsSync(home), false);
  await homes.recover(reused);
});

test('a later restart finishes a claimed recovery after it was interrupted between directory removals', async t => {
  const { options, dataRoot, homes } = fixture(t);
  const home = await recorded(homes);
  const claimed = path.join(path.dirname(home), '.retiring-' + path.basename(home));
  fs.renameSync(home, claimed);
  fs.rmdirSync(path.join(claimed, 'cache'));
  await residentHomes(options).recover(absent);
  assert.equal(fs.existsSync(claimed), false);
  assert.deepEqual(fs.readdirSync(path.join(dataRoot, 'gemma2-resident-owners')), []);
});

test('a second cleaner making progress immediately after the claim leaves the original recovery retryable', async t => {
  const { options, homes } = fixture(t);
  const home = await recorded(homes);
  const claimed = path.join(path.dirname(home), '.retiring-' + path.basename(home));
  const rename = fs.renameSync;
  let advanced = false;
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to);
    if (from === home && to === claimed && !advanced) {
      fs.rmdirSync(path.join(claimed, 'cache'));
      advanced = true;
    }
  });
  await homes.recover(absent);
  assert.equal(advanced, true);
  await residentHomes(options).recover(absent);
  assert.equal(fs.existsSync(home), false);
  assert.equal(fs.existsSync(claimed), false);
});

test('legacy homes and incomplete startup without both process identities remain untouched', async t => {
  const { homes } = fixture(t);
  const incomplete = homes.create();
  const token = 'a'.repeat(24), legacy = path.join(path.dirname(incomplete.home), token);
  fs.mkdirSync(legacy);
  fs.writeFileSync(path.join(legacy, 'OWNER.json'),
    JSON.stringify({ owner: 'embeddinggemma2-live-host', synthetic: false, token }) + '\n');
  const initial = [legacy, incomplete.home].map(markerIdentity);
  await homes.recover(absent);
  assert.deepEqual([legacy, incomplete.home].map(markerIdentity), initial);
  await incomplete.cleanup();
  assert.equal(fs.existsSync(incomplete.home), false);
});

test('recreating the data root at the same path does not authorize a previous instance receipt', async t => {
  const { root, dataRoot, options, homes } = fixture(t);
  const home = await recorded(homes), original = markerIdentity(home);
  fs.renameSync(dataRoot, path.join(root, 'retired-data'));
  fs.mkdirSync(dataRoot);
  await residentHomes(options).recover(absent);
  assert.deepEqual(markerIdentity(home), original);
});

test('a partial receipt cannot block a later valid recovery on the same data root', async t => {
  const { dataRoot, homes } = fixture(t);
  const damaged = await recorded(homes);
  const original = markerIdentity(damaged);
  const registry = path.join(dataRoot, 'gemma2-resident-owners');
  const [name] = fs.readdirSync(registry);
  fs.writeFileSync(path.join(registry, name), '{"unfinished":');
  const healthy = await recorded(homes);
  await homes.recover(absent);
  assert.deepEqual(markerIdentity(damaged), original);
  assert.equal(fs.existsSync(healthy), false);
  assert.equal(fs.readFileSync(path.join(registry, name), 'utf8'), '{"unfinished":');
});

test('a byte-identical replacement owner marker does not authorize directory removal', async t => {
  const { root, homes } = fixture(t);
  const home = await recorded(homes), marker = path.join(home, 'OWNER.json');
  const original = path.join(root, 'original-owner');
  fs.renameSync(marker, original);
  fs.copyFileSync(original, marker);
  const replacement = markerIdentity(home);
  await homes.recover(absent);
  assert.deepEqual(markerIdentity(home), replacement);
});

test('restart leaves unexpected content in an otherwise retired home untouched', async t => {
  const { homes } = fixture(t);
  const home = await recorded(homes), original = markerIdentity(home);
  const payload = path.join(home, 'cache', 'unexpected');
  fs.writeFileSync(payload, 'preserve this content');
  await homes.recover(absent);
  assert.deepEqual(markerIdentity(home), original);
  assert.equal(fs.readFileSync(payload, 'utf8'), 'preserve this content');
});

test('a resident home replaced by a junction cannot remove the linked directory or its owner', async t => {
  const { root, homes } = fixture(t);
  const home = await recorded(homes), target = path.join(root, 'new-target');
  fs.renameSync(home, target);
  fs.symlinkSync(target, home, 'junction');
  const original = markerIdentity(target);
  await homes.recover(absent);
  assert.deepEqual(markerIdentity(target), original);
  assert.equal(fs.lstatSync(home).isSymbolicLink(), true);
});

test('a directory swapped while checking retired process identities survives the cleanup', async t => {
  const { root, homes } = fixture(t);
  const home = await recorded(homes);
  const moved = path.join(root, 'original-home');
  let replacement;
  await homes.recover(pid => {
    if (!replacement) {
      fs.renameSync(home, moved);
      fs.mkdirSync(home);
      fs.copyFileSync(path.join(moved, 'OWNER.json'), path.join(home, 'OWNER.json'));
      replacement = markerIdentity(home);
    }
    return absent(pid);
  });
  assert.ok(replacement, 'recovery reached the process check');
  assert.deepEqual(markerIdentity(home), replacement);
});
