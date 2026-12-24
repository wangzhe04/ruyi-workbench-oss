'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path'), fs = require('node:fs'), vm = require('node:vm');
const { constBlock } = require('../lib/source-slice');
const { createFixture, createClaimWiring, tick } = require('../lib/work-data-production-host-fixture');

const readableProof = () => ({ sourceProof: { sha256: 'd'.repeat(64), bytes: 17, files: 1, directories: 1 } });
const sourceObservation = async (f, claim) => ({ bytes: await f.memory.io.readFile(claim.file), receipt: (await claim.owner.inspect({ base: claim.record.base })).receipt });
const waitForModel = async predicate => { for (let index = 0; index < 200 && !predicate(); index++) await tick(); assert.ok(predicate(), 'modeled operation reached its expected IO boundary'); };

test('source doctor composes real owner, native keeper and claim, seals twice and closes once after retirement', async () => {
  const f = createFixture(), claim = await f.sourceClaim(), original = await sourceObservation(f, claim); let seals = 0;
  f.memory.put(path.join(f.paths.base, 'source-sentinel'), 'UNCHANGED');
  f.nativeBindings.fullSnapshot.create = options => ({ seal: async () => {
    seals++; assert.equal(f.api.ownership.isLease(options.ownership), true);
    assert.equal(await options.assertExclusive(options.ownership), true);
    assert.equal(f.servers[0].closeCalls, 0); assert.equal(f.servers[0].listening, true);
    assert.deepEqual(await f.memory.io.readFile(claim.file), original.bytes);
    return readableProof();
  } });
  const dto = await f.factory.recoverSource({ base: f.paths.base });
  assert.equal(seals, 2); assert.equal(dto.schema, 1); assert.equal(dto.kind, 'owned-source-recovery');
  assert.equal(dto.id, claim.record.id); assert.equal(dto.sourceReadable, true); assert.equal(dto.maintenanceOutcome, 'unknown');
  assert.equal(f.servers.length, 1); assert.equal(f.servers[0].closeCalls, 1); assert.equal(f.servers[0].listening, false);
  assert.equal(f.events.at(-1), 'close'); assert.equal(f.memory.exists(claim.file), false);
  assert.equal(f.state.configured, null); assert.equal(f.state.resultReads, 0);
  assert.equal(await f.memory.io.readFile(path.join(f.paths.base, 'source-sentinel'), 'utf8'), 'UNCHANGED');
  const diagnostic = JSON.parse(await f.memory.io.readFile(dto.diagnostic.path, 'utf8'));
  assert.deepEqual(Buffer.from(diagnostic.claimBytes, 'base64'), original.bytes);
  assert.deepEqual(diagnostic.claimReceipt, { ...original.receipt });
});

test('source doctor refuses any same-job result before opening an unavailable backup', async () => {
  for (const claimOperation of ['export', 'restore']) {
    const f = createFixture(), claim = await f.sourceClaim({ operation: claimOperation }), original = await sourceObservation(f, claim);
    const control = path.join(f.paths.base, '.work-data'), backup = path.join(f.paths.backup, 'ruyi-work-data-' + claim.record.id + '.ruyi-backup');
    f.memory.mkdir(control);
    const result = { schema: 1, id: claim.record.id, operation: 'export', state: 'verified',
      sourceAuthority: { ...f.fullAuthority }, authority: { ...f.fullAuthority }, finishedAt: '2026-10-29T00:00:00.000Z',
      backup: { path: backup, sha256: 'f'.repeat(64), bytes: 10, identity: { dev: '1', ino: '9999' } } };
    assert.equal(f.api.result.validate(result), true);
    f.memory.put(path.join(control, f.api.result.NAME), JSON.stringify(result)); const from = f.memory.calls.length;
    await assert.rejects(f.factory.recoverSource({ base: f.paths.base }), error => error.code === 'work_data_claim.source_recovery_unverified'
      && error.cause?.code === 'work_data_host.source_recovery_completed_result_present');
    assert.equal(f.memory.calls.slice(from).some(row => row[1] === backup.toLowerCase()), false, 'backup absence cannot downgrade this job to unknown');
    assert.deepEqual(await sourceObservation(f, claim), original); assert.equal(f.memory.entries(claim.dir).length, 1);
    assert.equal(f.servers[0].closeCalls, 1); assert.equal(f.servers[0].listening, false);
  }
});

test('source doctor refuses intent, unknown stages and authority changes while preserving the real claim', async () => {
  for (const condition of ['intent', 'stage', 'authority']) {
    const f = createFixture(), claim = await f.sourceClaim(), original = await sourceObservation(f, claim);
    const control = path.join(f.paths.base, '.work-data'); f.memory.mkdir(control);
    if (condition === 'stage') f.memory.put(path.join(control, '.unrecognized-stage'), 'KEEP');
    if (condition === 'intent') f.memory.put(path.join(control, 'maintenance-v1.json'), JSON.stringify({ schema: 1, id: 'f'.repeat(48), operation: 'enable', phase: 'prepared',
      expectedAuthority: { ...f.fullAuthority }, backup: { path: path.join(f.paths.backup, 'prior.ruyi-backup'), sha256: 'a'.repeat(64) }, candidate: null, createdAt: '2026-10-29T00:00:00.000Z' }));
    if (condition === 'authority') f.nativeBindings.fullSnapshot.create = () => ({ seal: async () => {
      f.nativeBindings.manifest.create = () => ({ readActive: async () => ({ generation: 2, id: 'f'.repeat(48), mode: 'plain', proof: { sha256: 'e'.repeat(64) } }) }); return readableProof();
    } });
    const suffix = { intent: 'intent_pending', stage: 'stage_pending', authority: 'authority_changed' }[condition];
    await assert.rejects(f.factory.recoverSource({ base: f.paths.base }), error => error.code === 'work_data_claim.source_recovery_unverified'
      && error.cause?.code === 'work_data_host.source_recovery_' + suffix);
    assert.deepEqual(await sourceObservation(f, claim), original); assert.equal(f.memory.entries(claim.dir).length, 1);
    assert.equal(f.servers[0].closeCalls, 1);
  }
});

test('known settled source-data errors cross the real claim wrapper and release the unchanged owner once', async () => {
  const f = createFixture(), claim = await f.sourceClaim(), original = await sourceObservation(f, claim);
  const cause = Object.assign(Error('known invalid work-data key'), { code: 'work_data_key.invalid' });
  f.nativeBindings.fullSnapshot.create = () => ({ seal: async () => { throw cause; } });
  await assert.rejects(f.factory.recoverSource({ base: f.paths.base }), error => error.code === 'work_data_claim.source_recovery_unverified' && error.cause === cause);
  assert.deepEqual(await sourceObservation(f, claim), original); assert.equal(f.servers[0].closeCalls, 1); assert.equal(f.servers[0].listening, false);
  assert.equal(f.factory.helperMayStillRun(), false); assert.equal(f.holds.length, 0);
});

test('clear-only snapshot retention, nested and opaque evidence retain genuine source ownership permanently', async () => {
  for (const kind of ['direct', 'cause', 'errors', 'getter', 'proxy', 'cycle']) {
    const f = createFixture(), claim = await f.sourceClaim(), original = await sourceObservation(f, claim), keepers = []; let traps = 0, lease;
    f.nativeBindings.ownership = { ...f.api.ownership, createSourceKeeper(owner, base) {
      const keeper = f.api.ownership.createSourceKeeper(owner, base);
      assert.equal(f.api.ownership.isSourceKeeper(keeper, owner, base), true); keepers.push(keeper); return keeper;
    } };
    const clear = Object.assign(Error('snapshot clear failed'), { helperMayStillRun: false, ownershipRetained: true });
    let cause = clear;
    if (kind === 'cause') cause = Error('outer', { cause: clear });
    if (kind === 'errors') cause = new AggregateError([clear], 'outer');
    if (kind === 'getter') cause = Object.defineProperty(Error('opaque'), 'ownershipRetained', { get() { traps++; throw Error('must not read'); } });
    if (kind === 'proxy') cause = Error('outer', { cause: new Proxy({}, { get() { traps++; throw Error('must not read'); }, getOwnPropertyDescriptor() { traps++; throw Error('must not inspect'); } }) });
    if (kind === 'cycle') { cause = Error('cyclic'); cause.cause = cause; }
    f.nativeBindings.fullSnapshot.create = options => ({ seal: async () => {
      lease = options.ownership; assert.equal(keepers.length, 2, 'the host and snapshot each hold their real keeper'); throw cause;
    } });
    await assert.rejects(f.factory.recoverSource({ base: f.paths.base }), error => error.ownershipRetained === true && error.helperMayStillRun === true
      && error.cause?.code === 'work_data_claim.source_recovery_unverified' && error.cause.cause === cause);
    assert.equal(keepers.length, 2);
    for (const keeper of keepers) {
      assert.equal(f.api.ownership.isSourceKeeper(keeper, lease, f.paths.base), false, 'retention revokes new use of the branded keeper');
      assert.equal(keeper.assertExclusive(lease), false);
    }
    assert.equal(traps, 0);
    assert.equal(f.hostNative.helperMayStillRun(), true); assert.equal(f.factory.helperMayStillRun(), true);
    assert.equal(f.servers[0].closeCalls, 0); assert.equal(f.servers[0].listening, true);
    assert.ok(f.holds.some(row => row.refs > 0)); assert.deepEqual(await sourceObservation(f, claim), original);
    await assert.rejects(lease.release()); assert.equal(f.servers[0].closeCalls, 0);
  }
});

test('independent claim adapter carries the actual 01w unclosed-helper Error through 13av to host retention', async () => {
  const f = createFixture(), claim = await f.sourceClaim(), original = await sourceObservation(f, claim), native = f.unclosedNativeFlush();
  let failure, hostWasClear;
  f.state.claimFlush = async () => { try { return await native.flush(['C:\\ruyi-native-flush-model']); }
    catch (error) { failure = error; hostWasClear = f.hostNative.helperMayStillRun() === false; throw error; } };
  const pending = f.factory.recoverSource({ base: f.paths.base }); pending.catch(() => {});
  await waitForModel(() => f.timeouts.some(row => row.ms === 20000)); native.fail(); native.expire();
  await assert.rejects(pending, error => error.ownershipRetained === true && error.helperMayStillRun === true
    && error.cause?.code === 'work_data_claim.source_recovery_failed' && error.cause.cause === failure);
  assert.equal(failure.code, 'work_data_manifest.flush_pipe'); assert.equal(failure.helperMayStillRun, true);
  assert.equal(failure.commitUncertain, true); assert.equal(hostWasClear, true, 'the claim and host native adapters have separate latches');
  assert.equal(claim.claimNative.helperMayStillRun(), true); assert.equal(f.hostNative.helperMayStillRun(), true);
  assert.equal(f.servers[0].closeCalls, 0); assert.equal(f.servers[0].listening, true); assert.ok(f.holds.some(row => row.refs > 0));
  assert.deepEqual(await sourceObservation(f, claim), original); assert.equal(f.memory.entries(claim.dir).length, 2);
});

test('source doctor owner-close failure retains its final diagnostic and never retries the close', async () => {
  const f = createFixture({ manualClose: true }), claim = await f.sourceClaim();
  const pending = f.factory.recoverSource({ base: f.paths.base }); pending.catch(() => {});
  await waitForModel(() => f.servers[0]?.closeCalls === 1);
  f.servers[0].finishClose(Error('modeled actual owner close failure'));
  await assert.rejects(pending, error => error.ownershipRetained === true && error.helperMayStillRun === true);
  assert.equal(f.memory.exists(claim.file), false); assert.equal(f.memory.entries(claim.dir).length, 1);
  assert.equal(f.servers[0].closeCalls, 1); assert.ok(f.holds.some(row => row.refs > 0));
});

test('genuine owner and keeper brands reject roots-shaped clones and Proxy objects without getters', async () => {
  const f = createFixture(), owner = await f.lease([f.paths.base]); let gets = 0;
  const foreign = { get roots() { gets++; return [f.paths.base]; } };
  for (const value of [foreign, new Proxy(owner, { get() { gets++; throw Error('trap'); } }), Object.create(owner)]) {
    assert.equal(f.api.ownership.isLease(value), false); assert.equal(f.api.ownership.owns(value, f.paths.base), false);
    assert.throws(() => f.api.ownership.createSourceKeeper(value, f.paths.base));
  }
  const keeper = f.api.ownership.createSourceKeeper(owner, f.paths.base);
  assert.equal(f.api.ownership.isSourceKeeper(new Proxy(keeper, {}), owner, f.paths.base), false);
  assert.equal(gets, 0); await keeper.release(); await owner.release();
});

test('queued release stays pinned until the synchronous final checked guard permits close', async () => {
  const f = createFixture(), owner = await f.lease([f.paths.base]), keeper = f.api.ownership.createSourceKeeper(owner, f.paths.base);
  const released = owner.release(); await tick(); assert.equal(f.servers[0].closeCalls, 0);
  let checks = 0; const done = keeper.releaseOwner(() => { checks++; assert.equal(f.servers[0].closeCalls, checks === 1 ? 0 : 1); return true; });
  assert.equal(checks, 1); assert.equal(f.servers[0].closeCalls, 1); await done; await released;
  assert.ok(checks >= 2, 'completion rechecks the guard after the one authorized close');
});

test('false or asynchronous checked guard cannot authorize a new close', async () => {
  for (const guard of [() => false, async () => true]) {
    const f = createFixture(), owner = await f.lease([f.paths.base]), keeper = f.api.ownership.createSourceKeeper(owner, f.paths.base);
    await assert.rejects(() => keeper.releaseOwner(guard)); assert.equal(f.servers[0].closeCalls, 0);
    assert.ok(f.holds.length); assert.equal(keeper.assertExclusive(owner), false);
  }
});

for (const queued of [false, true]) test('verifier microtask revocation cannot report success or start a new close; queued=' + queued, async () => {
  const f = createFixture(); let owner, pending, sent = 0;
  const acquire = f.api.ownership.acquire;
  f.nativeBindings.ownership = { ...f.api.ownership, acquire: async roots => { owner = await acquire(roots); return owner; } };
  if (queued) f.nativeBindings.fullSnapshot.create = () => ({ seal: async () => { pending = owner.release(); pending.catch(() => {}); return { sourceProof: { sha256: 'd'.repeat(64) }, files: 1, directories: 1, verifiedGeneration: 1 }; } });
  const target = await f.api.ownership.canonicalRoot(f.paths.base), bytes = Buffer.from(JSON.stringify({ schema: 1, kind: 'verify-full', id: 'a'.repeat(48), nonce: 'c'.repeat(64), parentPid: 888, target, generation: 1, password: 'synthetic verifier password' }));
  const enqueue = n => n === 0 ? f.state.unknown = true : queueMicrotask(() => enqueue(n - 1));
  await assert.rejects(() => f.native.runVerifier({ parentConnected: () => true, parentPid: () => 888, readInput: async () => bytes, send: async () => { sent++; enqueue(4); } }));
  if (pending) await pending.catch(() => {});
  assert.equal(sent, 1); assert.equal(f.native.helperMayStillRun(), true); assert.ok(bytes.every(value => value === 0));
  assert.equal(f.servers[0].closeCalls, 0); assert.equal(f.servers[0].listening, true); assert.ok(f.holds.length);
});

test('adapter capabilities keep the wired verifier entry supported and upload unsupported', () => {
  const f = createFixture(), clock = { setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0 };
  assert.deepEqual([...f.native.capabilities.implemented].sort(), ['cold-verifier-protocol', 'full-snapshot-adapter', 'genuine-source-keeper', 'native-flush-adapter']);
  assert.equal(f.native.capabilities.verifierCommandBound, false, 'the bare adapter has no entry command until 13ar binds it');
  assert.ok(!f.native.capabilities.unsupported.includes('verifier-cli-entry'), 'the verifier CLI entry is wired by 13ar/14-main, not an unsupported capability');
  assert.ok(f.native.capabilities.unsupported.includes('upload'), 'this adapter still does not implement upload');
  const bound = f.api.native.create({ bindings: f.nativeBindings, proc: { pid: 1 }, clock,
    verifierCommand: { command: process.execPath, args: ['server.js', 'work-data-verify'] } });
  assert.equal(bound.capabilities.verifierCommandBound, true);
  assert.ok(!bound.capabilities.unsupported.includes('verifier-cli-entry'));
});

test('unknown during a legally started close rejects without reopening exclusion or closing twice', async () => {
  const f = createFixture({ manualClose: true }), owner = await f.lease([f.paths.base]), keeper = f.api.ownership.createSourceKeeper(owner, f.paths.base);
  const pending = keeper.releaseOwner(() => true); pending.catch(() => {}); assert.equal(f.servers[0].closeCalls, 1);
  keeper.retainUnknown(0); f.servers[0].finishClose(); await assert.rejects(() => pending);
  assert.equal(f.servers[0].listening, false); assert.equal(f.servers[0].closeCalls, 1); assert.equal(keeper.assertExclusive(owner), false); assert.ok(f.holds.length);
});

test('captureServe retains source-scoped Result admission when owner release was queued', async () => {
  const f = createFixture(), warm = await f.warm(), installed = f.factory.installWarm();
  assert.equal(await installed.runtime.captureServe(f.captureContext(warm.session, warm.ownership)), false);
  assert.equal(await f.workerHooks.readResult(), null); const reads = f.state.resultReads;
  const released = warm.ownership.release(); await assert.rejects(() => f.workerHooks.readResult(), { code: 'DATA_ROOT_KEEPER_INVALID' });
  assert.equal(f.state.resultReads, reads); assert.ok(f.servers.every(server => server.closeCalls === 0));
  await warm.session.close(); await released;
});

test('captured Result cannot continue after listener loss and retains genuine source', async () => {
  const f = createFixture(), warm = await f.warm(), installed = f.factory.installWarm(), captured = f.captureContext(warm.session, warm.ownership);
  await installed.runtime.captureServe(captured); captured.server.listening = false;
  await assert.rejects(() => f.workerHooks.readResult(), error => error.ownershipRetained === true);
  await assert.rejects(() => warm.ownership.release()); assert.ok(f.servers.every(server => server.closeCalls === 0));
});

for (const kind of ['clone', 'proxy']) test('captured-result DI requires exact current host identity: ' + kind, async () => {
  const f = createFixture(), warm = await f.warm(), host = f.factory.runtimeHost({ base: warm.session.base, role: 'warm' });
  const other = kind === 'clone' ? { ...host } : new Proxy(host, {}), runtime = f.api.runtime.create(other);
  await assert.rejects(() => runtime.captureServe(f.captureContext(warm.session, warm.ownership)), { code: 'work_data_setup.runtime_host_invalid' });
  assert.equal(f.workerHooks.readResult, undefined); assert.equal(f.state.resultReads, 0); await f.finishWarm(warm);
});

test('Runtime passes its current host into DI and does not borrow the original private host', async () => {
  const f = createFixture(), warm = await f.warm(), host = f.factory.runtimeHost({ base: warm.session.base, role: 'warm' });
  const clone = { ...host }; let seen;
  clone.bindCapturedResult = (candidate, ...args) => { seen = candidate; return host.bindCapturedResult(candidate, ...args); };
  const runtime = f.api.runtime.create(clone);
  await assert.rejects(() => runtime.captureServe(f.captureContext(warm.session, warm.ownership)), { code: 'work_data_setup.runtime_host_invalid' });
  assert.equal(seen, clone); assert.notEqual(seen, host); await f.finishWarm(warm);
});

test('present but malformed or refused captured-result DI never falls back to an unscoped reader', async () => {
  for (const dependency of [null, false, () => null]) {
    const f = createFixture(), warm = await f.warm();
    const host = { ...f.factory.runtimeHost({ base: warm.session.base, role: 'warm' }), bindCapturedResult: dependency };
    const runtime = f.api.runtime.create(host);
    await assert.rejects(() => runtime.captureServe(f.captureContext(warm.session, warm.ownership)), { code: 'work_data_setup.runtime_host_invalid' });
    assert.equal(f.workerHooks.readResult, undefined); assert.equal(f.state.resultReads, 0); await f.finishWarm(warm);
  }
});

test('bootstrap pins genuine source and only the custody name before the look at the data, then binds and configures before inner startup', async () => {
  const f = createFixture(); await f.startRouter({ inspect: async () => {
    assert.ok(f.servers.every(server => server.listening && server.closeCalls === 0));
    const status = f.bootstrap.inspect(f.state.bootOwner); assert.equal(status.phase, 'acquired'); assert.equal(status.installed, false);
    assert.equal(status.uploadOwnerHeld, true); assert.equal(f.memory.exists(status.uploadRoot), false);
  } });
  assert.ok(f.events.indexOf('look') >= 0 && f.events.indexOf('look') < f.events.indexOf('root-bind'));
  assert.ok(f.events.indexOf('root-bind') < f.events.indexOf('journal-resume'));
  // 155 BS-03: without an upload no custody folder, marker or flush exists.
  assert.equal(f.events.includes('flush'), false); assert.equal(f.memory.exists(f.bootstrap.inspect(f.state.bootOwner).uploadRoot), false);
  assert.ok(f.events.indexOf('journal-resume') < f.events.indexOf('inner'));
  assert.equal(typeof f.workerHooks.putUpload, 'function'); assert.equal(f.workerHooks.start, undefined);
});

test('data that is not opened consumes the early pin and closes owner before its page, and nothing is bound or written', async () => {
  const f = createFixture(); assert.deepEqual(await f.startRouter({ notOpened: true }), { stopped: true });
  assert.ok(f.events.includes('close') && f.events.lastIndexOf('close') < f.events.indexOf('page encrypted'), 'the converter can take the folder while the page is shown');
  assert.equal(f.events.includes('root-bind'), false); assert.equal(f.events.includes('flush'), false);
  assert.equal(f.events.includes('journal-resume'), false); assert.equal(f.events.includes('error-writer'), false);
  assert.ok(f.servers.every(server => server.closeCalls === 1 && !server.listening));
  const status = f.bootstrap.inspect(f.state.bootOwner); assert.equal(status.phase, 'closed'); assert.equal(f.memory.exists(status.uploadRoot), false);
});

test('early source pin defers queued direct release until checked preconfigure abort', async () => {
  const f = createFixture(), owner = await f.bootstrap.acquireServe({ base: f.paths.base, roots: [f.paths.base] });
  const pending = owner.release(); await tick(); assert.ok(f.servers.every(server => server.closeCalls === 0));
  await f.bootstrap.abortUnconfigured({ ownership: owner }); await pending; assert.ok(f.servers.every(server => server.closeCalls === 1));
});

test('bootstrap registration cannot be borrowed by roots-shaped or Proxy owners', async () => {
  const f = createFixture(), owner = await f.bootstrap.acquireServe({ base: f.paths.base, roots: [f.paths.base] });
  for (const foreign of [{ roots: owner.roots }, new Proxy(owner, {})]) {
    await assert.rejects(() => f.bootstrap.configureServe({ base: f.paths.base, ownership: foreign }), { code: 'work_data_bootstrap.serve_owner_unavailable' });
  }
  assert.equal(f.events.includes('flush'), false); assert.equal(f.workerHooks.putUpload, undefined);
  await f.bootstrap.abortUnconfigured({ ownership: owner });
});

test('bootstrap never adopts a folder somebody else put at the reserved custody name', async () => {
  const f = createFixture(), owner = await f.bootstrap.acquireServe({ base: f.paths.base, roots: [f.paths.base] }), status = f.bootstrap.inspect(owner);
  f.memory.mkdir(status.uploadRoot);
  await assert.rejects(() => f.bootstrap.configureServe({ base: f.paths.base, ownership: owner }), { code: 'work_data_bootstrap.upload_root_changed' });
  assert.equal(f.events.includes('flush'), false); await f.bootstrap.abortUnconfigured({ ownership: owner });
});

test('bootstrap native uncertainty before configure retains early owner and denies checked abort', async () => {
  const f = createFixture(), owner = await f.bootstrap.acquireServe({ base: f.paths.base, roots: [f.paths.base] }); f.state.unknown = true;
  await assert.rejects(() => f.bootstrap.abortUnconfigured({ ownership: owner }), error => error.ownershipRetained === true);
  assert.equal(f.bootstrap.helperMayStillRun(), true); assert.ok(f.servers.every(server => server.listening && server.closeCalls === 0));
});

test('uncertain bootstrap startup never enters extra error writer or inner startup', async () => {
  const f = createFixture(); f.state.unknown = true; await assert.rejects(() => f.startRouter());
  assert.equal(f.events.includes('error-writer'), false); assert.equal(f.events.includes('inner'), false); assert.equal(f.bootstrap.helperMayStillRun(), true);
  assert.ok(f.servers.every(server => server.closeCalls === 0));
});

test('available upload cannot advertise or queue a missing worker and returns stable501 before drain', async () => {
  const f = createFixture(), warm = await f.warm(); f.factory.installWarm(); let drains = 0, queues = 0;
  const setup = f.api.setup.create({ worker: () => f.workerHooks, inspect: async () => ({ base: f.paths.base, authority: f.fullAuthority, configMirror: true }),
    maintenance: { accepting: () => true, status: () => ({}), begin() { drains++; throw Error('No drain'); } },
    id: () => 'c'.repeat(48), now: () => new Date(0).toISOString(), validateDirectories: async () => {}, defer() { queues++; throw Error('No job queue'); } });
  const status = await setup.status(); assert.equal(status.capabilities.upload, true); assert.equal(status.capabilities.worker, false); assert.equal(status.capabilities.download, false);
  const body = { operation: 'disable', password: 'synthetic setup password', expectedAuthority: f.fullAuthority, backupDirectory: f.paths.backup, confirmPlaintext: true };
  await assert.rejects(() => setup.submit(body), error => error.code === 'work_data_setup.worker_unavailable' && error.apiCode === error.code && error.statusCode === 501);
  assert.equal(body.password, ''); assert.equal(drains, 0); assert.equal(queues, 0); assert.equal((await setup.status()).job, null); await f.finishWarm(warm);
});

function createSetup(f) {
  const counters = { drains: 0, queues: 0 };
  const host = { worker: () => f.workerHooks, inspect: async () => ({ base: f.paths.base, authority: f.fullAuthority, configMirror: true }),
    maintenance: { accepting: () => true, status: () => ({}), run: async (kind, work) => { counters.drains++; return work(); }, begin() { counters.drains++; throw Error('No drain'); } },
    id: () => 'c'.repeat(48), now: () => new Date(0).toISOString(), validateDirectories: async () => {}, defer() { counters.queues++; throw Error('No job queue'); },
    respondPackage: (res, pkg) => { res.package = pkg; } };
  const setup = f.api.setup.create(host);
  return { setup, counters, host };
}

test('a completed result receipt read through workerHooks advertises the installed package transfer but no worker', async () => {
  const f = createFixture(), warm = await f.warm(); f.factory.installWarm();
  const receipt = Object.freeze({ schema: 1, id: 'd'.repeat(48), operation: 'disable', state: 'published', authority: f.fullAuthority });
  // 151 阶段 3B（150 W2）：status 读的是 installWarm 装上的 observeResult（只读记录、不进 operation），successor/下载仍走 readResult。
  f.workerHooks.observeResult = f.workerHooks.readResult = async () => receipt;
  const { setup, counters } = createSetup(f);
  const status = await setup.status();
  assert.deepEqual(status.lastResult, receipt); assert.equal(status.job, null);
  // The warm install really defined the package method and its marker, so the one
  // current result can be saved even before a worker start hook exists.
  assert.equal(status.capabilities.worker, false); assert.equal(status.capabilities.upload, true); assert.equal(status.capabilities.download, true);
  assert.equal(Object.keys(status.capabilities).length, 3);
  assert.equal(f.workerHooks.start, undefined);
  assert.equal(typeof f.workerHooks.downloadPackage, 'function');
  const body = { operation: 'disable', password: 'synthetic setup password', expectedAuthority: f.fullAuthority, backupDirectory: f.paths.backup, confirmPlaintext: true };
  await assert.rejects(() => setup.submit(body), error => error.code === 'work_data_setup.worker_unavailable' && error.apiCode === error.code && error.statusCode === 501);
  assert.equal(body.password, ''); assert.equal(counters.drains, 0); assert.equal(counters.queues, 0);
  const again = await setup.status(); assert.equal(again.job, null); assert.deepEqual(again.lastResult, receipt); assert.equal(again.capabilities.worker, false);
  await f.finishWarm(warm);
});

// 151 阶段 3B（150 W2）：回执读不出来不再让 status 整体 503（修前面板因此全部禁用）；status 照常回答，lastResult 为空并带稳定码。
test('an unreadable worker result is reported as lastResultError without refusing status or advertising a worker', async () => {
  const f = createFixture(), warm = await f.warm(); f.factory.installWarm();
  f.workerHooks.observeResult = f.workerHooks.readResult = async () => { throw Object.assign(Error('modeled result record changed'), { code: 'work_data_setup.result_unavailable' }); };
  const { setup, counters } = createSetup(f);
  const status = await setup.status();
  assert.equal(status.ok, true); assert.equal(status.lastResult, null); assert.equal(status.lastResultError, 'work_data_setup.result_unavailable');
  assert.equal(status.capabilities.worker, false); assert.equal(status.capabilities.download, false);
  assert.equal(f.workerHooks.start, undefined); assert.equal(counters.drains, 0); assert.equal(counters.queues, 0);
  await f.finishWarm(warm);
});

test('warm package transfer serves only the verified current bytes and refuses a same-length replacement', async () => {
  const crypto = require('node:crypto');
  const f = createFixture(), warm = await f.warm(), installed = f.factory.installWarm();
  assert.equal(typeof installed.capabilities.download, 'boolean');
  const id = 'd'.repeat(48), file = path.join(f.paths.backup, 'ruyi-work-data-' + id + '.ruyi-backup');
  const bytes = Buffer.from('synthetic recovery package payload');
  f.memory.put(file, bytes);
  const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  const record = { id, backup: { path: file, bytes: bytes.length, sha256: digest(bytes), identity: { dev: '1', ino: String(f.memory.stat(file).ino) } } };
  let reads = 0;
  f.bindings.resultApi = { create() { return { async read() { reads++; return record; } }; } };
  const entriesBefore = f.memory.entries(f.paths.backup), bytesBefore = f.memory.stat(file);
  const first = await f.workerHooks.downloadPackage(id);
  assert.equal(first.id, id); assert.equal(first.size, bytes.length); assert.ok(first.bytes.equals(bytes), 'the served bytes are the file bytes');
  assert.equal(first.sha256, record.backup.sha256);
  const second = await f.workerHooks.downloadPackage(id);
  assert.ok(second.bytes.equals(first.bytes), 'a repeated download is the same bytes');
  assert.equal(reads, 2);
  // Reading is idempotent: the backup directory and the file identity are unchanged.
  assert.deepEqual(f.memory.entries(f.paths.backup), entriesBefore);
  const after = f.memory.stat(file);
  assert.deepEqual([after.dev, after.ino, after.size, after.mtimeNs, after.ctimeNs], [bytesBefore.dev, bytesBefore.ino, bytesBefore.size, bytesBefore.mtimeNs, bytesBefore.ctimeNs], 'a package read never rewrites the backup');
  // The requested id must be the current result, not any historical or made-up id.
  await assert.rejects(() => f.workerHooks.downloadPackage('e'.repeat(48)), error => error.code === 'work_data_setup.package_not_found'
    && error.apiCode === error.code && error.statusCode === 404 && error.retry === false);
  // Same length, different bytes: the hash decides, not the path.
  const replaced = Buffer.from('X'.repeat(bytes.length));
  f.memory.put(file, replaced);
  await assert.rejects(() => f.workerHooks.downloadPackage(id), error => error.code === 'work_data_setup.package_unavailable'
    && error.apiCode === error.code && error.statusCode === 503);
  // Restoring the exact bytes makes the same record readable again (the inode is untouched).
  f.memory.put(file, bytes);
  assert.ok((await f.workerHooks.downloadPackage(id)).bytes.equals(bytes));
  // A missing or unreadable result record and a missing backup are typed, never 500.
  f.bindings.resultApi = { create() { return { async read() { return null; } }; } };
  await assert.rejects(() => f.workerHooks.downloadPackage(id), error => error.code === 'work_data_setup.package_unavailable' && error.statusCode === 503);
  f.bindings.resultApi = { create() { return { async read() { throw Object.assign(Error('record changed'), { code: 'work_data_result.record_changed' }); } }; } };
  await assert.rejects(() => f.workerHooks.downloadPackage(id), error => error.code === 'work_data_setup.package_unavailable' && error.statusCode === 503);
  f.bindings.resultApi = { create() { return { async read() { return record; } }; } };
  const missing = { ...record, backup: { ...record.backup, path: path.join(f.paths.backup, 'ruyi-work-data-' + id + '.missing') } };
  f.bindings.resultApi = { create() { return { async read() { return missing; } }; } };
  await assert.rejects(() => f.workerHooks.downloadPackage(id), error => error.code === 'work_data_setup.package_unavailable' && error.statusCode === 503);
  // A record naming any other file is refused even when its bytes match: only the
  // canonical package name for this id is ever read.
  const other = path.join(f.paths.backup, 'arbitrary.bin');
  f.memory.put(other, bytes);
  const foreign = { ...record, backup: { ...record.backup, path: other, identity: { dev: '1', ino: String(f.memory.stat(other).ino) } } };
  f.bindings.resultApi = { create() { return { async read() { return foreign; } }; } };
  await assert.rejects(() => f.workerHooks.downloadPackage(id), error => error.code === 'work_data_setup.package_unavailable' && error.statusCode === 503);
  await f.finishWarm(warm);
});

test('the real package route serves the installed runtime bytes and advertises the transfer', async () => {
  const crypto = require('node:crypto');
  const f = createFixture(), warm = await f.warm(), installed = f.factory.installWarm();
  const id = 'd'.repeat(48), file = path.join(f.paths.backup, 'ruyi-work-data-' + id + '.ruyi-backup'), bytes = Buffer.from('route-verified package bytes');
  f.memory.put(file, bytes);
  const record = { id, backup: { path: file, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), identity: { dev: '1', ino: String(f.memory.stat(file).ino) } } };
  f.bindings.resultApi = { create() { return { async read() { return record; }, async observe() { return record; } }; } };
  const { setup, counters } = createSetup(f);
  const pathname = '/api/work-data/results/' + id + '/package';
  const request = extra => ({ method: 'GET', url: pathname, socket: { localPort: 34567, remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:34567' }, ...extra });
  const status = await setup.status();
  assert.equal(status.capabilities.download, true, 'the installed runtime plus a current result advertises the transfer');
  assert.deepEqual(status.lastResult, record);
  const response = {};
  assert.equal(await setup.handle(request(), response, pathname), true);
  assert.equal(response.package.id, id);
  assert.ok(response.package.bytes.equals(bytes), 'the route hands the verified runtime bytes to the response writer');
  assert.equal(counters.drains, 1, 'the read runs inside the maintenance admission');
  // A start hook is still absent: package transfer never needs a maintenance job.
  assert.equal(f.workerHooks.start, undefined);
  await assert.rejects(() => setup.handle(request({ headers: { host: '127.0.0.1:34567', range: 'bytes=0-1' } }), {}, pathname),
    error => error.code === 'work_data_setup.package_range_unsupported' && error.statusCode === 400);
  assert.equal(counters.drains, 1, 'a refused header never enters the maintenance admission');
  await f.finishWarm(warm);
});

test('package bytes are zeroed when source ownership fails after the verified read', async () => {
  const crypto = require('node:crypto'), f = createFixture(), keepers = [];
  const createKeeper = f.nativeBindings.ownership.createSourceKeeper;
  f.nativeBindings.ownership = { ...f.nativeBindings.ownership, createSourceKeeper(...args) { const keeper = createKeeper(...args); keepers.push(keeper); return keeper; } };
  const warm = await f.warm(); f.factory.installWarm();
  const id = 'd'.repeat(48), file = path.join(f.paths.backup, 'ruyi-work-data-' + id + '.ruyi-backup'), bytes = Buffer.from('post-capture ownership failure');
  f.memory.put(file, bytes);
  const record = { id, backup: { path: file, bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), identity: { dev: '1', ino: String(f.memory.stat(file).ino) } } };
  f.bindings.resultApi = { create() { return { async read() { return record; } }; } };
  const open = f.memory.io.open; let captured = null, stats = 0;
  f.memory.io.open = async (...args) => {
    const handle = await open(...args), stat = handle.stat, read = handle.read;
    handle.stat = async (...options) => { const value = await stat(...options); if (++stats === 2) keepers[0].retainUnknown(Error('injected keeper failure after capture')); return value; };
    handle.read = async (buffer, ...options) => { if (buffer.length === bytes.length) captured = buffer; return read(buffer, ...options); };
    return handle;
  };
  await assert.rejects(() => f.workerHooks.downloadPackage(id));
  assert.ok(captured && captured.length === bytes.length && captured.every(value => value === 0), 'the package buffer captured before the ownership failure is zeroed');
  assert.equal(keepers[0].assertExclusive(warm.ownership), false);
});

test('a missing recovery package budget prevents warm installation and any transfer capability', async () => {
  const f = createFixture({ withoutRecoveryBudget: true });
  await assert.rejects(() => f.warm(), error => error.code === 'work_data_host.source_uncertain');
  assert.equal(f.workerHooks.downloadPackage, undefined);
  assert.equal(f.workerHooks.packageTransfer, undefined);
});

test('package route zeroes returned bytes after admission or response failure', async () => {
  const f = createFixture(), warm = await f.warm(); f.factory.installWarm();
  const id = 'd'.repeat(48), pathname = '/api/work-data/results/' + id + '/package';
  const request = { method: 'GET', url: pathname, socket: { localPort: 34567, remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:34567' } };
  const { setup, host } = createSetup(f), run = host.maintenance.run;
  const admitted = Buffer.from('admission returned these bytes');
  f.workerHooks.downloadPackage = async () => ({ id, bytes: admitted, size: admitted.length, sha256: 'f'.repeat(64) });
  host.maintenance.run = async (kind, work) => { await work(); throw Error('failure after the worker returned'); };
  await assert.rejects(() => setup.handle(request, {}, pathname), error => error.code === 'work_data_setup.package_unavailable');
  assert.ok(admitted.every(value => value === 0));
  host.maintenance.run = run;
  const response = Buffer.from('response failed after verification');
  f.workerHooks.downloadPackage = async () => ({ id, bytes: response, size: response.length, sha256: 'f'.repeat(64) });
  host.respondPackage = () => { throw Error('response failed'); };
  await assert.rejects(() => setup.handle(request, {}, pathname), /response failed/);
  assert.ok(response.every(value => value === 0));
  await f.finishWarm(warm);
});

test('an existing worker start hook is never borrowed by installWarm or activateServe', async () => {
  const f = createFixture(), warm = await f.warm(); let starts = 0;
  const sentinel = async () => { starts++; throw Error('unreachable worker start'); };
  f.workerHooks.start = sentinel;
  assert.throws(() => f.factory.installWarm(), { code: 'work_data_host.worker_hooks_invalid' });
  assert.equal(f.state.configured, null); assert.equal(f.workerHooks.putUpload, undefined);
  assert.equal(f.workerHooks.resolveUpload, undefined); assert.equal(f.workerHooks.readResult, undefined);
  assert.equal(f.workerHooks.start, sentinel); assert.equal(starts, 0);
  const runtime = f.api.runtime.create(f.factory.runtimeHost({ base: warm.session.base, role: 'warm' }));
  assert.throws(() => runtime.activateServe(), { code: 'work_data_setup.runtime_not_captured' });
  await runtime.captureServe(f.captureContext(warm.session, warm.ownership));
  assert.equal(runtime.activateServe(), false);
  assert.equal(f.workerHooks.start, sentinel); assert.equal(starts, 0);
  await f.finishWarm(warm);
});

const foldPath = value => process.platform === 'win32' ? value.toLowerCase() : value;

test('warm adaptersReady reads every live driver and health gate instead of configure success', async () => {
  const f = createFixture(), warm = await f.warm(), installed = f.factory.installWarm();
  // The claim adapter arrives through live wiring; configure/install alone is never enough.
  f.bindings.claim = f.claim;
  assert.equal(installed.host.adaptersReady(), true);
  assert.equal(f.factory.capabilities.productionReady, false);
  assert.equal(installed.capabilities.worker, false);
  // The install descriptor states what this install really defined: the same
  // package transfer that the live status then requires a current result for.
  assert.equal(installed.capabilities.download, true);
  assert.equal(installed.capabilities.crashClaim, false);
  assert.equal(installed.capabilities.activation, false);

  // A configured runtime host whose warm source was never installed is not ready.
  const uninstalled = createFixture(), opened = await uninstalled.open(uninstalled.factory);
  uninstalled.bindings.claim = uninstalled.claim;
  assert.equal(uninstalled.factory.runtimeHost({ base: opened.session.base, role: 'warm' }).adaptersReady(), false);
  await uninstalled.finishWarm(opened);

  // A Proxy-shaped bindings object never lends adapters to a new factory.
  assert.throws(() => f.api.host.create({ proc: f.proc, bindings: new Proxy(f.bindings, {}) }), { code: 'work_data_host.bindings_invalid' });

  // Command identity is re-derived from the current verifier entry, not remembered.
  f.context.WorkDataVerifierEntry = { command: () => ({ command: f.proc.execPath, args: ['work-data-verify'] }) };
  assert.equal(installed.host.adaptersReady(), true);
  f.context.WorkDataVerifierEntry = { command: () => ({ command: f.proc.execPath, args: ['other-entry.js', 'work-data-verify'] }) };
  assert.equal(installed.host.adaptersReady(), false);
  delete f.context.WorkDataVerifierEntry;
  assert.equal(installed.host.adaptersReady(), true);

  const cases = [
    ['claim', f => { f.bindings.claim = null; }, true],
    ['result adapter', f => { f.bindings.resultApi = null; }, true],
    ['control adapter', f => { f.bindings.controlApi = null; }, true],
    ['worker adapter', f => { f.bindings.workerApi = null; }, true],
    ['command executable', f => { f.bindings.command = mode => ({ command: f.proc.execPath + '.other', args: [mode] }); }, true],
    ['command entry', f => { f.bindings.command = mode => ({ command: f.proc.execPath, args: ['relative-entry.js', mode] }); }, true],
    ['command mode', f => { f.bindings.command = mode => ({ command: f.proc.execPath, args: [mode === 'work-data-maintenance' ? 'work-data-successor' : 'work-data-maintenance'] }); }, true],
    ['verifier entry', f => { f.bindings.native = f.native; }, true],
    ['native helper', f => { f.state.unknown = true; }, true],
    ['keeper and owner', f => { f.servers[0].emit('error', Error('modeled ownership loss')); }, true]
  ];
  for (const [name, mutate, wired] of cases) {
    const fixture = createFixture(), warm = await fixture.warm(), installed = fixture.factory.installWarm();
    if (wired) fixture.bindings.claim = fixture.claim;
    mutate(fixture);
    assert.equal(installed.host.adaptersReady(), false, name);
  }
});

test('cold adaptersReady needs the same adapters without a warm source or a base prefetch', async () => {
  const f = createFixture();
  f.bindings.claim = f.claim;
  const host = f.factory.runtimeHost({ base: f.paths.base, role: 'cold' });
  assert.equal(host.adaptersReady(), true);
  assert.equal(f.events.includes('flush'), false);

  f.bindings.resultApi = null;
  assert.equal(host.adaptersReady(), false);

  const g = createFixture();
  g.bindings.claim = g.claim;
  const other = g.factory.runtimeHost({ base: g.paths.base, role: 'cold' });
  g.state.unknown = true;
  assert.equal(other.adaptersReady(), false);
  assert.equal(other.helperMayStillRun(), true);
});

test('retirement requires a retired drain, zero counters, no inflight operation and a healthy source', async () => {
  const f = createFixture(), warm = await f.warm(), host = f.factory.installWarm().host;
  assert.equal(host.retiredReceipt(), null);
  assert.equal(host.isRetired(), false);

  f.state.maintenance.phase = 'retired';
  assert.equal(host.isRetired(), true);
  const receipt = host.retiredReceipt();
  assert.deepEqual(JSON.parse(JSON.stringify(receipt)), { phase: 'retired', admitted: 0, writers: 0, dirty: 0, busy: { turns: 0 },
    owners: { open: [], admittedTotal: 0, releasedTotal: 0, delta: 0 }, inflight: 0, installed: true, keeper: true, owner: true, helper: false });

  for (const [name, value, reset] of [['admitted', 1, 0], ['writers', 1, 0], ['dirty', 1, 0], ['busy', { turns: 1 }, { turns: 0 }]]) {
    f.state.maintenance[name] = value;
    assert.equal(host.isRetired(), false, name);
    f.state.maintenance[name] = reset;
  }
  f.state.maintenance.phase = 'idle';
  assert.equal(host.isRetired(), false);
  f.state.maintenance.phase = 'retired';

  // A pending source-scoped operation blocks retirement; jobs.size is never consulted.
  let release; const pending = new Promise(resolve => { release = resolve; });
  const realResult = f.bindings.resultApi;
  f.bindings.resultApi = { create: () => ({ read: () => pending }) };
  const inflight = warm.session.readResult();
  await tick();
  assert.equal(host.isRetired(), false);
  release({});
  await inflight;
  f.bindings.resultApi = realResult;
  assert.equal(host.isRetired(), true);

  // Synthesized, borrowed or incomplete drain evidence never retires.
  const retired = { phase: 'retired', admitted: 0, writers: 0, dirty: 0, busy: { turns: 0 }, owners: f.state.maintenance.owners };
  f.bindings.maintenance = new Proxy({ status: () => retired }, {});
  assert.equal(host.isRetired(), false);
  f.bindings.maintenance = { status: () => ({ phase: 'retired', admitted: 0, writers: 0, dirty: 0 }) };
  assert.equal(host.isRetired(), false);
  for(const owners of [undefined,{...retired.owners,open:[{id:1,kind:'writer'}]},{...retired.owners,admittedTotal:1}]){
    f.bindings.maintenance={status:()=>({...retired,owners})};
    assert.equal(host.isRetired(),false);
  }
  f.bindings.maintenance = { status: () => retired };
  assert.equal(host.isRetired(), true);
  f.servers[0].emit('error', Error('modeled ownership loss'));
  assert.equal(host.isRetired(), false);
});

function fakeChild(pid) {
  const handlers = new Map();
  return { pid, connected: true, exitCode: null, signalCode: null, disconnects: 0, kills: 0,
    disconnect() { this.connected = false; this.disconnects++; },
    kill() { this.kills++; },
    once(event, fn) { if (!handlers.has(event)) handlers.set(event, []); handlers.get(event).push(fn); return this; },
    removeListener(event, fn) { handlers.set(event, (handlers.get(event) || []).filter(row => row !== fn)); return this; },
    emit(event, ...args) { for (const fn of [...(handlers.get(event) || [])]) fn(...args); return true; } };
}

test('stopUncommitted disconnects only its own uncommitted child and waits for the actual exit', async () => {
  const f = createFixture(), warm = await f.warm(), host = f.factory.installWarm().host;
  const child = fakeChild(4242);
  f.bindings.workerApi = { ...f.bindings.workerApi, spawnCold() { return child; } };
  assert.equal(host.workerApi.spawnCold({ command: 'node', args: [] }, {}), child);

  // Another factory's host never inherits this registry entry.
  const foreignHost = f.api.host.create({ proc: f.proc, bindings: f.bindings }).runtimeHost({ base: f.paths.base, role: 'cold' });
  await assert.rejects(() => foreignHost.stopUncommitted(child), { code: 'work_data_host.child_unregistered' });
  assert.equal(child.disconnects, 0); assert.equal(child.kills, 0);

  const stopping = host.stopUncommitted(child);
  assert.equal(child.disconnects, 1);
  assert.equal(child.kills, 0, 'an uncommitted child is never killed');
  child.exitCode = 0;
  child.emit('exit', 0, null);
  const receipt = await stopping;
  assert.equal(receipt.pid, 4242); assert.equal(receipt.exited, true);
  assert.equal(child.kills, 0);

  const stranger = fakeChild(7);
  for (const value of [stranger, new Proxy(stranger, {}), { ...stranger }]) {
    await assert.rejects(() => host.stopUncommitted(value), { code: 'work_data_host.child_unregistered' });
  }
  assert.equal(stranger.disconnects, 0); assert.equal(stranger.kills, 0);
  await f.finishWarm(warm);
});

test('stopUncommitted never kills and retains ownership when the child exit is not observed', async () => {
  const f = createFixture(), warm = await f.warm(), host = f.factory.installWarm().host;
  const child = fakeChild(4343);
  f.bindings.workerApi = { ...f.bindings.workerApi, spawnCold() { return child; } };
  host.workerApi.spawnCold({ command: 'node', args: [] }, {});
  const before = f.timeouts.length;
  const stopping = host.stopUncommitted(child); stopping.catch(() => {});
  assert.equal(f.timeouts.length, before + 1);
  await tick();
  assert.equal(child.disconnects, 1); assert.equal(child.kills, 0);
  f.timeouts[before].fn();
  await assert.rejects(() => stopping, error => error.code === 'work_data_host.worker_stop_timeout'
    && error.ownershipRetained === true && error.helperMayStillRun === true);
  assert.equal(child.kills, 0);
  // A retained source is never released as if the stop had succeeded.
  await assert.rejects(() => warm.ownership.release());
});

test('exit runs only after a live retired receipt and maps a returned exit to process_exit_returned', async () => {
  const f = createFixture(), warm = await f.warm(), host = f.factory.installWarm().host;
  await assert.rejects(() => host.exit(0), { code: 'work_data_host.exit_not_retired' });
  assert.deepEqual(f.state.exitCalls, []);
  assert.equal(f.api.ownership.owns(warm.ownership, f.paths.base), true);

  f.state.maintenance.phase = 'retired';
  await assert.rejects(() => host.exit(0), error => error.code === 'work_data_host.process_exit_returned'
    && error.ownershipRetained === true && error.cause?.code === 'MODELED_PROCESS_EXIT');
  assert.deepEqual(f.state.exitCalls, [0]);
  await assert.rejects(() => warm.ownership.release());
});

test('cold exit requires a finished cold source and never exits while the owner is still held', async () => {
  const f = createFixture();
  const host = f.factory.runtimeHost({ base: f.paths.base, role: 'cold' });
  await assert.rejects(() => host.exit(0), { code: 'work_data_host.exit_not_finished' });
  assert.deepEqual(f.state.exitCalls, []);
  const ownership = await host.acquire([f.paths.base]);
  await assert.rejects(() => host.exit(0), { code: 'work_data_host.exit_not_finished' });
  assert.equal(await host.withColdSource({ ownership, base: f.paths.base }, async () => 42), 42);
  await assert.rejects(() => host.exit(0), error => error.code === 'work_data_host.process_exit_returned');
  assert.deepEqual(f.state.exitCalls, [0]);
});

test('startColdMaintenance builds and configures exactly one cold runtime host, then runs cold', async () => {
  const f = createFixture();
  f.bindings.claim = f.claim;
  f.proc.env = { RUYI_HOME: f.paths.base };
  const calls = []; let seen = null, runtime = null;
  const hooks = {
    configure(host) { calls.push('configure'); seen = host; runtime = f.api.runtime.create(host); return runtime; },
    runCold() { calls.push('runCold'); assert.ok(runtime); return 'cold-finished'; }
  };
  assert.equal(await f.api.host.startColdMaintenance({ proc: f.proc, hooks, bindings: f.bindings }), 'cold-finished');
  assert.deepEqual(calls, ['configure', 'runCold']);
  assert.equal(seen.process, f.proc);
  assert.equal(seen.adaptersReady(), true);
  assert.equal(await seen.base(), foldPath(f.paths.base));
  assert.equal(f.state.configured, null);
  assert.equal(f.events.includes('flush'), false);

  const missing = createFixture();
  await assert.rejects(() => missing.api.host.startColdMaintenance({ proc: missing.proc, hooks, bindings: missing.bindings }),
    { code: 'work_data_host.cold_base_invalid' });

  const failing = createFixture();
  failing.proc.env = { RUYI_HOME: failing.paths.base };
  const order = [];
  await assert.rejects(() => failing.api.host.startColdMaintenance({ proc: failing.proc, bindings: failing.bindings,
    hooks: { configure() { order.push('configure'); throw Error('modeled configure failure'); }, runCold() { order.push('runCold'); } } }),
  /modeled configure failure/);
  assert.deepEqual(order, ['configure']);
});

test('13au installs one real claim on the runtime hooks and the boot gate cleans only proven records', async t => {
  const w = await createClaimWiring();
  t.after(() => w.dispose());
  const hooks = w.hooks;
  // 13am's hook block never sets a claim; 13au's module tail installs the only one.
  assert.equal(w.installedBy13am, undefined);
  // 13av carries the fresh-root activation API on that same owner; 13au installs
  // that exact object instead of minting a parallel activation owner.
  assert.deepEqual(Object.keys(hooks.claim).sort(), ['activation', 'classify', 'inspect', 'recoverCompleted', 'recoverSource', 'remove', 'write']);
  assert.equal(hooks.activation, hooks.claim.activation);
  assert.deepEqual(Object.keys(hooks.activation).sort(), ['inspect', 'remove', 'write']);

  // productionBindings reuses that exact instance instead of minting a parallel owner.
  const factory = w.api.host.create({ proc: w.proc });
  const coldHost = factory.runtimeHost({ base: w.canonicalBase, role: 'cold' });
  assert.equal(coldHost.claim, hooks.claim);
  assert.equal(coldHost.adaptersReady(), true);

  const lease = await w.lease();
  t.after(() => lease.release());
  const boot = () => hooks.inspectBoot({ base: w.canonicalBase, ownership: lease });
  const present = async () => (await hooks.claim.inspect({ base: w.canonicalBase })).present;

  // 1. No handoff record: boot proceeds and creates nothing.
  assert.equal(await boot(), true);
  assert.equal(await present(), false);
  assert.deepEqual(w.claimEntries(), []);

  // 2. armed is inert and is cleaned through the exact inspected receipt.
  await hooks.claim.write(w.claimRecord('armed'));
  assert.equal(await present(), true);
  assert.equal(await boot(), true);
  assert.equal(await present(), false);

  // 3. committed with a live child is pending: refuse and keep the record bytes.
  const armedAgain = await hooks.claim.write(w.claimRecord('armed'));
  const committed = await hooks.claim.write(w.claimRecord('committed', { updatedAt: '2026-10-27T00:00:01.000Z' }), armedAgain);
  const pendingBytes = w.claimBytes();
  await assert.rejects(boot, { code: 'work_data_setup.handoff_pending' });
  assert.deepEqual(w.claimBytes(), pendingBytes);

  // 4. owned plus a result for a different job is not complete: refuse, keep the record.
  await hooks.claim.write(w.claimRecord('owned', { updatedAt: '2026-10-27T00:00:02.000Z' }), committed);
  w.writeResult(w.resultRecord('d'.repeat(48)));
  const ownedBytes = w.claimBytes();
  await assert.rejects(boot, { code: 'work_data_setup.handoff_pending' });
  assert.deepEqual(w.claimBytes(), ownedBytes);

  // 5. owned plus the matching result is complete: clean exactly that record.
  // Recovery now proves both processes are dead and checks the actual backup;
  // the earlier live-child pending assertion above still uses the original probe.
  const completed = w.resultRecord('a'.repeat(48)), bytes = Buffer.from('synthetic completed backup');
  const fs = require('node:fs');
  fs.writeFileSync(completed.backup.path, bytes);
  const stat = fs.lstatSync(completed.backup.path, { bigint: true });
  completed.backup = { path: completed.backup.path, bytes: bytes.length,
    sha256: require('node:crypto').createHash('sha256').update(bytes).digest('hex'), identity: { dev: String(stat.dev), ino: String(stat.ino) } };
  completed.finishedAt = '2026-10-27T00:00:03.000Z';
  w.writeResult(completed);
  await assert.rejects(boot, { code: 'work_data_claim.recovery_process_pending' });
  assert.deepEqual(w.claimBytes(), ownedBytes);
  w.proc.kill = () => { throw Object.assign(Error('modeled exited process'), { code: 'ESRCH' }); };
  assert.equal(await boot(), true);
  assert.equal(await present(), false);
});

test('without the claim module the hook stays unset and the host advertises no worker', async t => {
  const w = await createClaimWiring({ claimModule: false });
  t.after(() => w.dispose());
  // 13au's tail refuses to synthesize a claim owner when 13av is absent.
  assert.equal(w.hooks.claim, undefined);
  const factory = w.api.host.create({ proc: w.proc });
  const coldHost = factory.runtimeHost({ base: w.canonicalBase, role: 'cold' });
  assert.equal(coldHost.claim, null);
  assert.equal(coldHost.adaptersReady(), false, 'the missing claim keeps the worker unready');
  const lease = await w.lease();
  t.after(() => lease.release());
  assert.equal(await w.hooks.inspectBoot({ base: w.canonicalBase, ownership: lease }), true);
});

test('startSuccessorMaintenance prepares, starts the serve and completes only in that order', async () => {
  const f = createFixture();
  f.proc.env = { RUYI_HOME: f.paths.base };
  const order = [], channel = { kind: 'modeled-channel' }, options = { host: '127.0.0.1', port: '34567' };
  let served = null;
  const hooks = {
    prepareSuccessor(pipe, { base }) { order.push('prepare'); assert.equal(pipe, channel); assert.equal(base, f.paths.base); return { options }; },
    completeSuccessor() { order.push('complete'); return { kind: 'serve-ready' }; }
  };
  const startServe = async value => { order.push('serve'); served = value; return { listening: true }; };
  assert.deepEqual(await f.api.host.startSuccessorMaintenance({ proc: f.proc, hooks, startServe, channel }), { kind: 'serve-ready' });
  assert.deepEqual(order, ['prepare', 'serve', 'complete']);
  assert.equal(served, options);

  for (const failing of ['prepare', 'serve']) {
    const seen = []; let completed = 0;
    const broken = {
      prepareSuccessor() { seen.push('prepare'); if (failing === 'prepare') throw Error('modeled prepare failure'); return options; },
      completeSuccessor() { seen.push('complete'); completed++; return {}; }
    };
    const serve = async () => { seen.push('serve'); if (failing === 'serve') throw Error('modeled serve failure'); };
    await assert.rejects(() => f.api.host.startSuccessorMaintenance({ proc: f.proc, hooks: broken, startServe: serve, channel }), /modeled .* failure/);
    assert.equal(completed, 0);
    assert.deepEqual(seen, failing === 'prepare' ? ['prepare'] : ['prepare', 'serve']);
  }

  const missing = createFixture(); let prepared = 0;
  await assert.rejects(() => missing.api.host.startSuccessorMaintenance({ proc: missing.proc, channel,
    hooks: { prepareSuccessor() { prepared++; }, completeSuccessor() {} }, startServe: async () => {} }), { code: 'work_data_host.cold_base_invalid' });
  assert.equal(prepared, 0);
});

function verifierInput(target) {
  return Buffer.from(JSON.stringify({ schema: 1, kind: 'verify-full', id: 'a'.repeat(48), nonce: 'c'.repeat(64),
    parentPid: 888, target, generation: 1, password: 'synthetic verifier password' }));
}

const verifierClock = { setTimeout: () => ({ ref() {}, unref() {} }), clearTimeout() {}, setInterval: () => ({ ref() {}, unref() {} }) };

function verifierChannel(bytes, sent) {
  return { parentConnected: () => true, parentPid: () => 888, readInput: async () => bytes, send: async message => { sent.push(message); } };
}

test('the real verifier accepts a Windows case variant and keeps the requested path unchanged', async () => {
  const f = createFixture(), target = f.paths.base.toUpperCase();
  const seen = { acquire: [], manifest: [], snapshot: [] };
  const ownership = { ...f.api.ownership, acquire: async roots => { seen.acquire.push([...roots]); return f.api.ownership.acquire(roots); } };
  const manifest = { create: options => ({
    async readActive() { assert.fail('the verifier must not reopen the authority pointer'); },
    readCaptured(captured) {
      assert.equal(captured.root, options.base);
      seen.manifest.push(options.base);
      return f.nativeBindings.manifest.create(options).readCaptured(captured);
    },
  }) };
  const fullSnapshot = { ...f.nativeBindings.fullSnapshot, create: options => { seen.snapshot.push(options.base); return f.nativeBindings.fullSnapshot.create(options); } };
  const adapter = f.api.native.create({ bindings: { ...f.nativeBindings, ownership, manifest, fullSnapshot }, proc: f.proc, clock: verifierClock });
  // The memory filesystem is case-insensitive and the fixture models win32, so this
  // target is one physical directory whose spelling differs only by letter case.
  assert.notEqual(target, f.paths.base);
  assert.equal(target.toLowerCase(), f.paths.base.toLowerCase());

  const sent = [], bytes = verifierInput(target);
  const reply = await adapter.runVerifier(verifierChannel(bytes, sent));
  assert.equal(reply.kind, 'verified-full');
  assert.equal(reply.target, target, 'the result keeps the requested spelling');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].target, target);
  assert.deepEqual(seen.acquire, [[target]], 'acquire receives the original request path');
  assert.deepEqual(seen.manifest, [target, target], 'both authority reads keep the original path');
  assert.deepEqual(seen.snapshot, [target], 'the snapshot keeps the original path');
  assert.ok(bytes.every(value => value === 0));
});

test('verifier derives generation-zero mode from the bounded preserved config and refuses malformed config', async () => {
  for (const [text,mode] of [['\uFEFF{"workDataEncryptionV1":true}','encrypted'],['{"workDataEncryptionV1":"true"}',null]]) {
    const f=createFixture(),seen=[],sent=[];
    f.nativeBindings.manifest={create:()=>({
      async readActive(){assert.fail('the verifier must not reopen the legacy config');},
      readCaptured(){return {generation:0,id:null,mode:'plain',proof:{sha256:null}};},
    })};
    f.nativeBindings.fullSnapshot.create=options=>({async seal(value){
      assert.equal(value.generation,null);
      const capture={root:options.base,files:[{path:'CONFIG.JSON',data:Buffer.from(text)}],directories:[]};
      seen.push(options.readCapturedAuthority(capture).mode,options.readCapturedAuthority(capture).mode);
      return {sourceProof:{sha256:'d'.repeat(64)},files:1,directories:0,verifiedGeneration:0};
    }});
    const request=JSON.parse(verifierInput(f.paths.base));request.generation=null;
    const verifying=f.native.runVerifier(verifierChannel(Buffer.from(JSON.stringify(request)),sent));
    if(mode){assert.equal((await verifying).generation,0);assert.deepEqual(seen,[mode,mode]);assert.equal(sent.length,1);}
    else {await assert.rejects(verifying,{code:'work_data_adapter.config_invalid'});assert.deepEqual(sent,[]);}
  }
});

test('the real verifier still refuses a junction alias and a different physical target', async () => {
  const f = createFixture();
  const other = path.join(f.root, 'other-base'); f.memory.mkdir(other);
  const baseLink = path.join(f.root, 'base-link'), otherLink = path.join(f.root, 'other-link');
  const links = new Map([[baseLink.toLowerCase(), f.paths.base], [otherLink.toLowerCase(), other]]);
  const realpath = f.memory.io.realpath.bind(f.memory.io);
  f.memory.io.realpath = async file => {
    const resolved = path.resolve(file);
    for (const [link, destination] of links) if (resolved.toLowerCase() === link) return destination;
    return realpath(file);
  };
  const adapter = f.api.native.create({ bindings: f.nativeBindings, proc: f.proc, clock: verifierClock });
  // Junction aliases (including a case-only spelling of a real alias) resolve to a
  // different physical directory and must still be refused before any owner exists.
  for (const target of [baseLink, otherLink, baseLink.toUpperCase()]) {
    const sent = [], bytes = verifierInput(target);
    await assert.rejects(() => adapter.runVerifier(verifierChannel(bytes, sent)), { code: 'work_data_adapter.parent_or_target_invalid' });
    assert.equal(sent.length, 0);
    assert.ok(bytes.every(value => value === 0));
  }
});

// ---------------------------------------------------------------------------
// B2: fresh-root activation ownership. 13av carries the receipt API on the one
// claim owner; 13au installs that exact object and hands each role only its verbs.
// ---------------------------------------------------------------------------
const nodeFs = require('node:fs');

function activationRecord(w, target) {
  const stat = nodeFs.lstatSync(target, { bigint: true });
  return { schema: 1, activation: 'separate-fresh-root', operation: 'restore', base: target,
    baseIdentity: { dev: String(stat.dev), ino: String(stat.ino) },
    authority: { generation: 0, id: null, mode: 'plain', sha256: null },
    id: 'a'.repeat(48), nonce: 'b'.repeat(64), parentPid: w.proc.pid, resultSha256: 'c'.repeat(64),
    createdAt: '2026-10-27T00:00:00.000Z' };
}

test('13au installs the claim owner activation API and gives cold only write/inspect', async t => {
  const w = await createClaimWiring();
  t.after(() => w.dispose());
  const target = path.join(w.root, 'target'); nodeFs.mkdirSync(target);
  const canonicalTarget = await w.api.ownership.canonicalRoot(target);

  // The tail installs the claim owner's own activation object, never a clone.
  assert.equal(w.hooks.activation, w.hooks.claim.activation);
  assert.deepEqual(Object.keys(w.hooks.activation).sort(), ['inspect', 'remove', 'write']);

  const cold = w.api.host.create({ proc: w.proc }).runtimeHost({ base: w.canonicalBase, role: 'cold' });
  assert.equal(cold.claim, w.hooks.claim);
  assert.deepEqual(Object.keys(cold.activation).sort(), ['inspect', 'write'], 'cold writes and inspects only');
  assert.equal(cold.activation.remove, undefined, 'a cold worker never removes a successor receipt');

  const record = activationRecord(w, canonicalTarget);
  const receipt = await cold.activation.write(record, null);
  assert.deepEqual(Object.keys(receipt).sort(), ['base', 'dev', 'ino', 'sha256']);
  // The raw process owner sees the record written through the role facade: same
  // TEMP namespace, same instance, never a parallel activation owner.
  const raw = await w.hooks.activation.inspect({ base: canonicalTarget });
  assert.equal(raw.present, true);
  assert.deepEqual(JSON.parse(JSON.stringify(raw.value)), record);
  assert.deepEqual(Object.keys(raw.receipt).sort(), ['base', 'dev', 'ino', 'sha256']);

  // Consumption is a CAS on the exact sha/dev/ino receipt.
  const again = await cold.activation.write(record, null).catch(error => { assert.equal(error.code, 'work_data_claim.claim_exists'); return null; });
  assert.equal(again, null, 'a second create for the same target is refused');
  await assert.rejects(() => w.hooks.activation.remove({ ...raw.receipt, sha256: 'd'.repeat(64) }), { code: 'work_data_claim.claim_changed' });
  assert.equal((await w.hooks.activation.inspect({ base: canonicalTarget })).present, true);
  assert.equal(await w.hooks.activation.remove(raw.receipt), true);
  assert.equal((await cold.activation.inspect({ base: canonicalTarget })).present, false);
});

test('activation verbs are role scoped and a missing owner keeps every other adapter ready', async () => {
  const owner = Object.freeze({ inspect: async () => ({ present: false }), write: async () => null, remove: async () => true });
  const warmFixture = createFixture();
  warmFixture.bindings.claim = warmFixture.claim;
  warmFixture.bindings.activation = owner;
  const warm = await warmFixture.warm();
  const warmHost = warmFixture.factory.runtimeHost({ base: warm.session.base, role: 'warm' });
  assert.deepEqual(Object.keys(warmHost.activation).sort(), ['inspect', 'remove'], 'warm/successor inspects and consumes');
  assert.equal(warmHost.activation.write, undefined, 'a plain warm serve has no activation write');
  const installed = warmFixture.factory.installWarm();
  assert.deepEqual(Object.keys(installed.capabilities).sort(), ['activation', 'crashClaim', 'download', 'upload', 'worker']);
  assert.equal(installed.capabilities.activation, false, 'install-time capability stays false');
  assert.equal(installed.capabilities.worker, false);
  await warmFixture.finishWarm(warm);

  // No activation in bindings: the capability is absent, not synthesized, and the
  // remaining maintenance adapters stay ready (enable/export are unaffected).
  const coldFixture = createFixture();
  coldFixture.bindings.claim = coldFixture.claim;
  const missing = coldFixture.api.host.create({ proc: coldFixture.proc, bindings: coldFixture.bindings }).runtimeHost({ base: coldFixture.paths.base, role: 'cold' });
  assert.equal(missing.activation, null);
  assert.equal(missing.adaptersReady(), true);
  coldFixture.bindings.activation = owner;
  const present = coldFixture.api.host.create({ proc: coldFixture.proc, bindings: coldFixture.bindings }).runtimeHost({ base: coldFixture.paths.base, role: 'cold' });
  assert.deepEqual(Object.keys(present.activation).sort(), ['inspect', 'write']);
  assert.equal(present.adaptersReady(), true);

  // An owner missing one verb is treated as absent instead of degrading silently.
  coldFixture.bindings.activation = { inspect: async () => ({ present: false }), write: async () => null };
  const partial = coldFixture.api.host.create({ proc: coldFixture.proc, bindings: coldFixture.bindings }).runtimeHost({ base: coldFixture.paths.base, role: 'cold' });
  assert.equal(partial.activation, null);
});

test('an existing activation owner is never replaced by the module tail', async t => {
  const sentinel = Object.freeze({ inspect: async () => { throw Object.assign(Error('sentinel activation'), { code: 'sentinel.activation' }); }, write: async () => null, remove: async () => true });
  const w = await createClaimWiring({ presetActivation: sentinel });
  t.after(() => w.dispose());
  assert.equal(w.hooks.activation, sentinel);
  const cold = w.api.host.create({ proc: w.proc }).runtimeHost({ base: w.canonicalBase, role: 'cold' });
  assert.deepEqual(Object.keys(cold.activation).sort(), ['inspect', 'write']);
  await assert.rejects(() => cold.activation.inspect({ base: w.canonicalBase }), { code: 'sentinel.activation' });
});
// ---------------------------------------------------------------------------
// B3: boot preference. 13au installs the single 13aw owner on the hooks and gives
// each role only the verbs it owns; the preference is never a serving capability.
// ---------------------------------------------------------------------------
test('13au installs one boot-preference owner from the 13aw factory and scopes it by role', async t => {
  const w = await createClaimWiring();
  t.after(() => w.dispose());
  assert.equal(w.rootPreferenceCalls.length, 1, 'exactly one preference owner is created');
  const options = w.rootPreferenceCalls[0];
  assert.deepEqual(options.keys, ['flush', 'home']);
  assert.equal(options.home, w.root, 'the boot directory is the resolved user home');
  assert.equal(typeof options.flush, 'function', 'the owner shares the native flush');
  // The store's eight-key codec lives at module level; the tail publishes it as
  // owner.validate so the runtime has one store judge and no local shape copy.
  assert.deepEqual(Object.keys(w.hooks.rootPreference).sort(), ['inspect', 'remove', 'validate', 'write']);
  assert.equal(typeof w.hooks.rootPreference.validate, 'function');

  const cold = w.api.host.create({ proc: w.proc }).runtimeHost({ base: w.canonicalBase, role: 'cold' });
  assert.deepEqual(Object.keys(cold.rootPreference).sort(), ['inspect', 'validate'], 'cold may read and validate, never write');
  assert.equal(cold.rootPreference.write, undefined);
  assert.equal(cold.rootPreference.remove, undefined);

  // The successor is the warm role: it reads and writes, but never removes.
  const f = createFixture();
  const owner = Object.freeze({ inspect: async () => ({ present: false }), write: async () => null, remove: async () => true, validate: () => true });
  f.bindings.rootPreference = owner;
  const warm = await f.warm();
  const warmHost = f.factory.runtimeHost({ base: warm.session.base, role: 'warm' });
  assert.deepEqual(Object.keys(warmHost.rootPreference).sort(), ['inspect', 'validate', 'write']);
  assert.equal(warmHost.rootPreference.remove, undefined, 'no runtime role may remove a preference');
  await f.finishWarm(warm);
});

test('the boot-preference owner is unset without 13aw and never replaced when present', async t => {
  const missing = await createClaimWiring({ rootPreferenceModule: false });
  t.after(() => missing.dispose());
  assert.equal(missing.hooks.rootPreference, undefined);
  const factory = missing.api.host.create({ proc: missing.proc });
  const cold = factory.runtimeHost({ base: missing.canonicalBase, role: 'cold' });
  assert.equal(cold.rootPreference, null, 'no preference owner is synthesized');
  assert.equal(cold.adaptersReady(), true, 'the missing owner does not disable the other adapters');

  const sentinel = Object.freeze({ inspect: async () => ({ present: false }), write: async () => null, remove: async () => true });
  const preset = await createClaimWiring({ presetRootPreference: sentinel });
  t.after(() => preset.dispose());
  assert.equal(preset.hooks.rootPreference, sentinel);
  assert.equal(preset.rootPreferenceCalls.length, 0, 'an existing owner is never replaced');
});
test('a future reordering that concatenates 13aw after 13au still installs once, at the first binding', async t => {
  // 13aw precedes 13au today; this models a future reordering, not the current order.
  const w = await createClaimWiring({ rootPreferenceDeferred: true });
  t.after(() => w.dispose());
  assert.equal(w.rootPreferenceCalls.length, 0, 'nothing is installed at module load');
  assert.equal(w.hooks.rootPreference, undefined);

  const factory = w.api.host.create({ proc: w.proc });
  assert.equal(w.rootPreferenceCalls.length, 1, 'the first binding installs the owner');
  const installed = w.hooks.rootPreference;
  assert.deepEqual(Object.keys(installed).sort(), ['inspect', 'remove', 'validate', 'write']);
  assert.equal(w.rootPreferenceCalls[0].home, w.root);

  const other = w.api.host.create({ proc: w.proc });
  assert.equal(w.rootPreferenceCalls.length, 1, 'a later binding reuses the same owner');
  assert.equal(w.hooks.rootPreference, installed);

  assert.deepEqual(Object.keys(factory.runtimeHost({ base: w.canonicalBase, role: 'cold' }).rootPreference).sort(), ['inspect', 'validate']);
  assert.deepEqual(Object.keys(other.runtimeHost({ base: w.canonicalBase, role: 'cold' }).rootPreference).sort(), ['inspect', 'validate']);
});

test('rehearsal proof rebinds only to a new genuine target lease and keeps its private byte/identity receipt', async () => {
  const f=createFixture(),target=f.paths.base,first=await f.lease([target]),reads=[],buffers=[];
  let revision='a'.repeat(64);
  f.nativeBindings.tree.createPreserved=options=>({
    async capture(root){assert.equal(root,target);assert.equal(options.assertExclusive,options.assertExclusiveSync);assert.equal(options.assertExclusiveSync(options.ownership),true);reads.push(options.ownership);const data=Buffer.from('SYNTHETIC rehearsal');buffers.push(data);return {root,directories:[],files:[{path:'file',data,sha256:'b'.repeat(64)}],revision,release(){data.fill(0);}};},
    fingerprint:snapshot=>({sha256:snapshot.revision}),
  });
  const proof=await f.native.coldOperationHost(()=>{}).captureRehearsal({target,ownership:first,assertExclusive:()=>true});
  assert.equal(reads.length,1);assert.equal(buffers[0].includes(Buffer.from('rehearsal')),true);
  await first.release();const second=await f.lease([target]);
  await assert.rejects(proof.verify(first));await assert.rejects(proof.verify({roots:[target]}));assert.equal(reads.length,1);
  assert.equal(await proof.verify(second),true);assert.equal(reads[1],second);assert.equal(buffers[1].every(byte=>byte===0),true);
  revision='c'.repeat(64);await assert.rejects(proof.verify(second),{code:'work_data_adapter.rehearsal_changed'});
  assert.equal(buffers[2].every(byte=>byte===0),true);assert.equal(f.native.helperMayStillRun(),false);
  proof.release();assert.equal(buffers[0].every(byte=>byte===0),true);proof.release();
  await assert.rejects(proof.verify(second));assert.equal(reads.length,3);await second.release();
});

test('rehearsal release uncertainty keeps the primary verify failure and retains the current genuine keeper', async () => {
  const f=createFixture(),owner=await f.lease([f.paths.base]);let reads=0,closes=0;
  const primary=Error('synthetic fingerprint failure'),cleanup=Error('synthetic buffer close failure');
  f.nativeBindings.tree.createPreserved=options=>({
    async capture(root){assert.equal(options.assertExclusiveSync(owner),true);const ordinal=++reads;return {root,directories:[],files:[],ordinal,release(){closes++;if(ordinal===2)throw cleanup;}};},
    fingerprint(snapshot){if(snapshot.ordinal===2)throw primary;return {sha256:'a'.repeat(64)};},
  });
  const proof=await f.native.coldOperationHost(()=>{}).captureRehearsal({target:f.paths.base,ownership:owner,assertExclusive:()=>true});
  await assert.rejects(proof.verify(owner),error=>error.helperMayStillRun===true&&error.cause===primary&&error.errors[1]===cleanup);
  assert.equal(closes,1);assert.equal(f.native.helperMayStillRun(),true);assert.equal(f.servers[0].closeCalls,0);
  await assert.rejects(owner.release());proof.release();assert.equal(closes,2);
});

test('rehearsal guards reject opaque pending ownership without reading getters or starting a capture', async () => {
  const f=createFixture(),owner=await f.lease([f.paths.base]);let reads=0,traps=0;
  f.nativeBindings.tree.createPreserved=options=>({async capture(){options.assertExclusiveSync(owner);reads++;},fingerprint:()=>({})});
  const predicate=()=>Object.defineProperty({},'then',{get(){traps++;throw Error('getter');}});
  Object.defineProperty(predicate,'constructor',{get(){traps++;throw Error('constructor');}});
  await assert.rejects(f.native.coldOperationHost(()=>{}).captureRehearsal({target:f.paths.base,ownership:owner,assertExclusive:predicate}),
    error=>error.helperMayStillRun===true);
  assert.equal(reads,0);assert.equal(traps,0);assert.equal(f.servers[0].closeCalls,0);await assert.rejects(owner.release());
});

test('final rehearsal buffer release uncertainty revokes the latest checked target keeper before owner close', async () => {
  const f=createFixture(),first=await f.lease([f.paths.base]);let count=0,releases=0;
  f.nativeBindings.tree.createPreserved=()=>({async capture(root){const ordinal=++count;return {root,files:[],directories:[],release(){releases++;if(ordinal===1)throw Error('synthetic late buffer release');}};},fingerprint:()=>({sha256:'a'.repeat(64)})});
  const proof=await f.native.coldOperationHost(()=>{}).captureRehearsal({target:f.paths.base,ownership:first,assertExclusive:()=>true});
  await first.release();const second=await f.lease([f.paths.base]);await proof.verify(second);
  assert.throws(()=>proof.release(),error=>error.helperMayStillRun===true);assert.equal(releases,2);proof.release();assert.equal(releases,2);
  assert.equal(f.native.helperMayStillRun(),true);assert.equal(f.servers[1].closeCalls,0);await assert.rejects(second.release());
});

test('initial rehearsal fingerprint failure followed by release failure preserves primary and target exclusion', async () => {
  const f=createFixture(),owner=await f.lease([f.paths.base]),primary=Error('synthetic initial fingerprint failure');
  f.nativeBindings.tree.createPreserved=()=>({async capture(root){return {root,files:[],directories:[],release(){throw Error('synthetic initial cleanup failure');}};},fingerprint(){throw primary;}});
  await assert.rejects(f.native.coldOperationHost(()=>{}).captureRehearsal({target:f.paths.base,ownership:owner,assertExclusive:()=>true}),error=>error.helperMayStillRun===true&&error.cause===primary);
  assert.equal(f.native.helperMayStillRun(),true);assert.equal(f.servers[0].closeCalls,0);await assert.rejects(owner.release());
});

test('native snapshot adapter supplies the guarded preserved reader and one synchronous genuine-owner predicate', async () => {
  const f = createFixture(), owner = await f.lease([f.paths.base]), calls = [], revision = 'a'.repeat(64);
  let options;
  f.nativeBindings.capturePreserved = async (...args) => { calls.push(args); return { native: true }; };
  f.nativeBindings.fullSnapshot.create = value => { options = value; return { seal: async () => {
    assert.equal(options.preservedRead.profile, 'bounded-native-v1');
    assert.equal(options.assertExclusive, options.assertExclusiveSync);
    assert.equal(options.assertExclusiveSync(owner), true);
    assert.equal(options.assertExclusiveSync({ roots: [f.paths.base] }), false);
    assert.equal(f.servers[0].closeCalls, 0);
    assert.deepEqual(await options.preservedRead.capturePreserved(f.paths.base, revision), { native: true });
    return readableProof();
  } }; };
  const result = await f.native.fullSnapshot(f.paths.base, owner, candidate => candidate === owner).seal({});
  assert.deepEqual(result, readableProof()); assert.deepEqual(calls, [[f.paths.base, revision]]);
  assert.deepEqual({ ...f.native.capabilities.operations }, { enable: false, disable: false, export: false, restore: false });
  await owner.release(); assert.equal(options.assertExclusiveSync(owner), false);
});

test('native snapshot refuses a known async owner before creating an owner or calling its predicate', async () => {
  const f = createFixture(), owner = await f.lease([f.paths.base]); let predicates = 0, creates = 0, captures = 0;
  f.nativeBindings.fullSnapshot.create = () => { creates++; throw Error('must not create snapshot'); };
  f.nativeBindings.capturePreserved = async () => { captures++; };
  assert.throws(() => f.native.fullSnapshot(f.paths.base, owner, async () => { predicates++; return true; }),
    { code: 'work_data_adapter.snapshot_sync_owner_required' });
  assert.equal(predicates, 0); assert.equal(creates, 0); assert.equal(captures, 0);
  assert.equal(f.native.helperMayStillRun(), false); await owner.release();
});

test('snapshot restore admits the genuine independent target lease as well as the source lease', async () => {
  const f=createFixture(),source=await f.lease([f.paths.base]),targetRoot=path.join(f.root,'independent-target'),target=await f.lease([targetRoot]);
  f.nativeBindings.fullSnapshot.create=options=>({async restore(value){
    assert.equal(options.assertExclusiveSync(source),true);assert.equal(options.assertExclusiveSync(value.targetOwnership),true);
    assert.equal(options.assertExclusiveSync({roots:[targetRoot]}),false);return {restored:true};
  }});
  const restored=await f.native.fullSnapshot(f.paths.base,source,candidate=>candidate===source||candidate===target).restore({target:targetRoot,targetOwnership:target});
  assert.equal(restored.restored,true);await target.release();await source.release();
});

test('snapshot pending promises and opaque thenables retain genuine ownership without awaiting them', async () => {
  for (const kind of ['pending', 'rejected', 'getter', 'proxy']) {
    const f = createFixture(), owner = await f.lease([f.paths.base]); let traps = 0, captures = 0;
    let value;
    if (kind === 'pending') value = new Promise(() => {});
    if (kind === 'rejected') value = Promise.reject(Error('synthetic rejected ownership'));
    if (kind === 'getter') value = Object.defineProperty({}, 'then', { get() { traps++; throw Error('must not await'); } });
    if (kind === 'proxy') value = new Proxy({}, { get() { traps++; throw Error('must not inspect'); } });
    f.nativeBindings.capturePreserved = async () => { captures++; };
    f.nativeBindings.fullSnapshot.create = options => ({ seal: async () => {
      options.assertExclusiveSync(owner); await options.preservedRead.capturePreserved(f.paths.base, 'b'.repeat(64));
    } });
    await assert.rejects(f.native.fullSnapshot(f.paths.base, owner, () => value).seal({}),
      error => error.code === 'work_data_adapter.snapshot_owner_uncertain' && error.helperMayStillRun && error.ownershipRetained);
    await tick(); assert.equal(traps, 0); assert.equal(captures, 0); assert.equal(f.native.helperMayStillRun(), true);
    assert.equal(f.servers[0].closeCalls, 0); assert.equal(f.api.ownership.owns(owner), false);
  }
});

test('snapshot owner false and helper uncertainty inside a true predicate stop native capture', async () => {
  for (const unknown of [false, true]) {
    const f = createFixture(), owner = await f.lease([f.paths.base]); let captures = 0;
    f.nativeBindings.capturePreserved = async () => { captures++; };
    f.nativeBindings.fullSnapshot.create = options => ({ seal: async () => {
      if (options.assertExclusiveSync(owner) !== true) throw Object.assign(Error('synthetic owner refusal'), { code: 'SYNTHETIC_OWNER_REFUSED' });
      await options.preservedRead.capturePreserved(f.paths.base, 'c'.repeat(64));
    } });
    await assert.rejects(f.native.fullSnapshot(f.paths.base, owner, () => { f.state.unknown = unknown; return unknown; }).seal({}),
      { code: unknown ? 'work_data_adapter.helper_uncertain' : 'SYNTHETIC_OWNER_REFUSED' });
    assert.equal(captures, 0); assert.equal(f.native.helperMayStillRun(), unknown);
    if (unknown) { assert.equal(f.servers[0].closeCalls, 0); assert.equal(f.api.ownership.owns(owner), false); }
    else await owner.release();
  }
});

test('preserved capture keeps its original failure and retains its genuine keeper on native uncertainty', async () => {
  const f = createFixture(), owner = await f.lease([f.paths.base]);
  const failure = Object.assign(Error('synthetic native uncertainty'), { helperMayStillRun: true }); let captures = 0;
  f.nativeBindings.capturePreserved = async () => { captures++; throw failure; };
  f.nativeBindings.fullSnapshot.create = options => ({ seal: () => options.preservedRead.capturePreserved(f.paths.base, 'd'.repeat(64)) });
  await assert.rejects(f.native.fullSnapshot(f.paths.base, owner, () => true).seal({}), error => error === failure);
  assert.equal(captures, 1); assert.equal(f.native.helperMayStillRun(), true);
  assert.equal(f.servers[0].closeCalls, 0); assert.equal(f.api.ownership.owns(owner), false);
});

test('helper uncertainty arriving during preserved capture rejects its late success without releasing ownership', async () => {
  const f = createFixture(), owner = await f.lease([f.paths.base]); let complete;
  f.nativeBindings.capturePreserved = () => new Promise(resolve => { complete = resolve; });
  f.nativeBindings.fullSnapshot.create = options => ({ seal: () => options.preservedRead.capturePreserved(f.paths.base, 'e'.repeat(64)) });
  const pending = f.native.fullSnapshot(f.paths.base, owner, () => true).seal({});
  await waitForModel(() => complete); f.state.unknown = true; complete({ native: true });
  await assert.rejects(pending, { code: 'work_data_adapter.helper_uncertain' });
  assert.equal(f.native.helperMayStillRun(), true); assert.equal(f.api.ownership.owns(owner), false);
  assert.equal(f.servers[0].closeCalls, 0);
});

async function modelPreservedSnapshot(mode, cold = false) {
  // Run the permanent entry itself with memory-only endpoints. These controls
  // verify refusal/cleanup ordering, never NTFS or package qualification.
  const fs = require('node:fs'), vm = require('node:vm'), crypto = require('node:crypto');
  const state = { unknown: false, released: 0, retained: 0, removed: 0, failed: 0, passed: [], flushes: 0, chmods: 0 };
  const expected = Buffer.from([0,255,31,128,65,66,13,10]), ads = Buffer.from('SYNTHETIC public alternate stream');
  const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  const owner = {}, keeper = {
    assertExclusive: () => { if (mode === 'final-unknown') state.unknown = true; return true; },
    retainUnknown() { state.retained++; },
    async releaseOwner(check) { assert.equal(check(), true); state.released++; }
  };
  const api = {
    async flushWorkbenchLogs() { state.flushes++; },
    MigrationHooks: { helperMayStillRun: () => state.unknown },
    ServerOwnership: { acquire: async () => owner, createSourceKeeper: () => keeper, owns: () => state.released === 0 },
    WorkDataNativeAdapters: { create: () => ({ helperMayStillRun: () => state.unknown, fullSnapshot: () => ({ seal: async () => ({
      serialized: 'MODELED_PACKAGE', files: 2, directories: 2,
      sourceProof: { nativeMetadata: 'preserved-reader-closed', nativeSha256: 'a'.repeat(64) },
      profile: { ordinaryFiles: 'default-stream-bytes', nativeMetadata: 'not-captured' }
    }) }) }) },
    migrationCapsuleCapturePreserved: async () => ({ entries: [
      { rel: '', streams: [{ name: ':root-ads:$DATA', hash: hash('SYNTHETIC root stream') }] },
      { rel: 'data', streams: [{ name: ':directory-ads:$DATA', hash: hash('SYNTHETIC nested directory stream') }] },
      { rel: 'data/payload.bin', attrs: 1,
        streams: [{ name: '', hash: hash(expected) }, { name: ':public-ads:$DATA', hash: hash(ads) }] },
    ] }),
    WorkDataRecovery: { open: async () => ({ snapshot: { files: [{ path: 'data/payload.bin', data: expected }], directories: ['data','data/empty'], auxiliaries: [] }, release() {} }) }
  };
  const io = {
    mkdtemp: async prefix => prefix + 'ABC123', mkdir: async () => {}, writeFile: async () => {},
    chmod: async () => { state.chmods++; if (mode === 'chmod-unknown' && state.chmods === 2) state.unknown = true; },
    lstat: async () => ({ isSymbolicLink: () => false }),
    rm: async () => { state.removed++; if (mode === 'remove-unknown') state.unknown = true; }
  };
  if (cold) {
    api.WorkDataNativeAdapters.create=()=>({helperMayStillRun:()=>state.unknown,coldOperationHost:progress=>({progress,captureRehearsal:async()=>({verify:async()=>true,release(){}})})});
    api.ServerOwnership.owns=()=>false;
    api.WorkDataManifest={create:()=>({readActive:async()=>({generation:0,id:null,proof:{sha256:null}})})};
    api.WorkDataColdOperations={create:host=>({execute:async()=>{
      host.progress({phase:'snapshot'});host.progress({phase:'verify-backup'});
      const proof=await host.captureRehearsal({ownership:{},target:'MODELED_REHEARSAL'}),cleanupOwner={};await proof.verify(cleanupOwner);await proof.verify(cleanupOwner);proof.release();
      return {state:'verified',operation:'export',backup:{path:'MODELED_BACKUP',sha256:hash(Buffer.from('MODELED_PACKAGE'))},
        profile:{ordinaryFiles:'default-stream-bytes',nativeMetadata:'not-captured'}};
    }})};
    io.stat=async()=>{throw Object.assign(Error('modeled absent rehearsal'),{code:'ENOENT'});};
    io.readFile=async()=>Buffer.from('MODELED_PACKAGE');
  }
  const env = { HOME: path.resolve('modeled-home') }, runner = {
    ok(value, label) { assert.equal(value, true); state.passed.push(label); }, fail() { state.failed++; }, done() {}
  };
  const modules = new Map([
    ['./lib/self-isolate-home', {}], ['./lib/harness', { createRunner: () => runner }],
    ['./lib/release-checks', { releaseEnvironment: () => ({ ...env }) }],
    ['./lib/skill-capsule-native-fixture', { basicMetadata() { if (mode === 'metadata-error') throw Error('modeled metadata timeout'); return []; } }],
    ['./lib/server-internals', { loadServerInternals: () => api }],
    ['node:fs', {}], ['node:fs/promises', io], ['node:path', path], ['node:os', { tmpdir: () => path.resolve('modeled-temp') }],
    ['node:crypto', crypto], ['node:assert/strict', assert]
  ]);
  const source = fs.readFileSync(path.resolve(__dirname, cold?'../work-data-cold-preserved-snapshot.e2e.js':'../work-data-preserved-snapshot.e2e.js'), 'utf8');
  await vm.runInNewContext(source, { Buffer, __dirname:path.resolve(__dirname,'..'),process: { platform: 'win32',execPath:process.execPath,env: { ...env } },
    require(name) { assert.ok(modules.has(name), name); return modules.get(name); } });
  return state;
}

test('permanent preserved snapshot entry closes and removes only the modeled known successful fixture', async () => {
  const state = await modelPreservedSnapshot('known');
  assert.equal(state.failed, 0); assert.equal(state.passed.length, 5);
  assert.equal(state.released, 1); assert.equal(state.retained, 0); assert.equal(state.removed, 1);
});

test('permanent snapshot metadata failure and final unknown never release, flush final logs, remove or report success', async () => {
  for (const mode of ['metadata-error', 'final-unknown']) {
    const state = await modelPreservedSnapshot(mode);
    assert.equal(state.failed, 1); assert.equal(state.released, 0); assert.equal(state.retained, 1);
    assert.equal(state.removed, 0); assert.equal(state.flushes, 1); assert.ok(state.passed.length < 5);
  }
});

test('permanent snapshot cleanup refuses late unknown before removal and never reports late removal as success', async () => {
  for (const mode of ['chmod-unknown', 'remove-unknown']) {
    const state = await modelPreservedSnapshot(mode);
    assert.equal(state.failed, 1); assert.equal(state.released, 1); assert.equal(state.retained, 1);
    assert.equal(state.removed, mode === 'chmod-unknown' ? 0 : 1); assert.equal(state.passed.length, 4);
  }
});

test('permanent cold snapshot entry closes only its modeled known successful fixture', async () => {
  const state=await modelPreservedSnapshot('known',true);
  assert.equal(state.failed,0);assert.equal(state.passed.length,5);assert.equal(state.released,1);assert.equal(state.removed,1);assert.equal(state.retained,0);
});

test('permanent cold snapshot metadata failure and final unknown retain ownership and suppress success', async () => {
  for(const mode of ['metadata-error','final-unknown']){
    const state=await modelPreservedSnapshot(mode,true);
    assert.equal(state.failed,1);assert.equal(state.released,0);assert.equal(state.retained,1);assert.equal(state.removed,0);assert.equal(state.flushes,1);assert.ok(state.passed.length<5);
  }
});

test('permanent cold snapshot cleanup refuses late unknown before removal or success', async () => {
  for(const mode of ['chmod-unknown','remove-unknown']){
    const state=await modelPreservedSnapshot(mode,true);
    assert.equal(state.failed,1);assert.equal(state.released,1);assert.equal(state.retained,1);assert.equal(state.removed,mode==='chmod-unknown'?0:1);assert.equal(state.passed.length,4);
  }
});

test('public snapshot ignores replacement protector and raw-error observer options', async () => {
  const f = createFixture(), owner = await f.lease([f.paths.base]); let traps = 0, actual = 0;
  f.nativeBindings.protector.run = async () => { actual++; return Buffer.from('configured backend'); };
  f.nativeBindings.fullSnapshot.create = options => ({ seal: () => options.protector.run('protect', Buffer.alloc(0), Buffer.alloc(0)) });
  const options = Object.defineProperties({}, {
    protector: { get() { traps++; throw Error('public backend override'); } },
    onNativeCause: { get() { traps++; throw Error('public observer override'); } }
  });
  const value = await f.native.fullSnapshot(f.paths.base, owner, () => true, options).seal({});
  assert.equal(value.toString(), 'configured backend'); assert.equal(actual, 1); assert.equal(traps, 0); await owner.release();
});

test('cold snapshot observes the same raw cause before actual key-owner sanitization and keeps its genuine keeper', async () => {
  const f = createFixture(), owner = await f.lease([f.paths.base]), seen = [];
  const raw = Object.freeze(Object.assign(Error('synthetic native error'), { helperMayStillRun: true }));
  f.nativeBindings.protector.run = async () => { seen.push('backend'); throw raw; };
  f.nativeBindings.fullSnapshot.create = options => ({ seal: async () => {
    assert.equal(options.preservedRead.profile, 'bounded-native-v1'); assert.equal(options.assertExclusiveSync(owner), true);
    const keys = f.api.keys.create({ protector: options.protector, enabled: () => true,
      store: { read: async () => f.api.keys.empty(), write: async () => { throw Error('no key write after failed protection'); } } });
    try { await keys.ensure(); } catch (error) { seen.push('sanitized'); assert.equal(error.code, 'work_data_key.protect_failed'); throw error; }
  } });
  const host = f.native.coldOperationHost(() => {});
  await assert.rejects(host.fullSnapshot(f.paths.base, owner, () => true, { onNativeCause(value) { assert.equal(value, raw); seen.push('observer'); } }).seal({}),
    { code: 'work_data_key.protect_failed' });
  assert.deepEqual(seen, ['backend','observer','sanitized']); assert.equal(f.native.helperMayStillRun(), true);
  assert.equal(f.api.ownership.owns(owner), false); assert.equal(f.servers[0].closeCalls, 0);
});

test('cold raw-error observer failures and pending returns never replace the original failure or release ownership', async () => {
  for (const kind of ['throw', 'promise', 'getter', 'proxy']) {
    const f = createFixture(), owner = await f.lease([f.paths.base]), raw = Error('synthetic settled native refusal'); let traps = 0;
    f.nativeBindings.protector.run = async () => { throw raw; };
    f.nativeBindings.fullSnapshot.create = options => ({ seal: () => options.protector.run('protect', Buffer.alloc(0), Buffer.alloc(0)) });
    const onNativeCause = () => {
      if (kind === 'throw') throw Error('observer failure');
      if (kind === 'promise') return Promise.reject(Error('observer pending failure'));
      if (kind === 'getter') return Object.defineProperty({}, 'then', { get() { traps++; throw Error('must not inspect'); } });
      return new Proxy({}, { get() { traps++; throw Error('must not inspect'); } });
    };
    await assert.rejects(f.native.coldOperationHost(() => {}).fullSnapshot(f.paths.base, owner, () => true, { onNativeCause }).seal({}), error => error === raw);
    await tick(); assert.equal(traps, 0); assert.equal(f.native.helperMayStillRun(), true);
    assert.equal(f.api.ownership.owns(owner), false); assert.equal(f.servers[0].closeCalls, 0);
  }
});

test('cold snapshot rejects async and proxy observers before snapshot creation or callback execution', async () => {
  for (const proxy of [false, true]) {
    const f = createFixture(), owner = await f.lease([f.paths.base]); let called = 0, created = 0;
    const onNativeCause = proxy ? new Proxy(() => {}, { get() { called++; throw Error('must not inspect'); } }) : async () => { called++; };
    f.nativeBindings.fullSnapshot.create = () => { created++; throw Error('must not create'); };
    assert.throws(() => f.native.coldOperationHost(() => {}).fullSnapshot(f.paths.base, owner, () => true, { onNativeCause }), { code: 'work_data_adapter.snapshot_observer_invalid' });
    assert.equal(called, 0); assert.equal(created, 0); assert.equal(f.native.helperMayStillRun(), false); await owner.release();
  }
});

test('cold observer admission never reads a function constructor getter', async () => {
  const f=createFixture(),owner=await f.lease([f.paths.base]),raw=Error('synthetic settled refusal');let traps=0,calls=0;
  const onNativeCause=Object.defineProperty(value=>{assert.equal(value,raw);calls++;},'constructor',{get(){traps++;throw Error('must not inspect');}});
  f.nativeBindings.protector.run=async()=>{throw raw;};
  f.nativeBindings.fullSnapshot.create=options=>({seal:()=>options.protector.run('protect',Buffer.alloc(0),Buffer.alloc(0))});
  await assert.rejects(f.native.coldOperationHost(()=>{}).fullSnapshot(f.paths.base,owner,()=>true,{onNativeCause}).seal({}),error=>error===raw);
  assert.equal(traps,0);assert.equal(calls,1);assert.equal(f.native.helperMayStillRun(),false);await owner.release();
});

test('cold migration factory fixes native backend, preserved reader and genuine synchronous admission for every method',async()=>{
  const f=createFixture(),owner=await f.lease([f.paths.base]);let options,native=0,override=0;
  f.nativeBindings.protector.run=async()=>{native++;return Buffer.from('configured');};
  f.nativeBindings.capturePreserved=async()=>({native:true});
  f.nativeBindings.migrationHost.create=value=>{options=value;return Object.fromEntries(['prepare','publish','cancel','verifyPublished'].map(name=>[name,async()=>{
    assert.equal(options.assertExclusive,options.assertExclusiveSync);assert.equal(options.assertExclusiveSync(owner),true);assert.equal(options.assertExclusiveSync({roots:[f.paths.base]}),false);
    assert.equal(options.preservedRead.profile,'bounded-native-v1');assert.deepEqual(await options.preservedRead.capturePreserved(),{native:true});
    return options.protector.run();
  }]));};
  const host=f.native.coldOperationHost(()=>{}).migrationFactory({base:f.paths.base,ownership:owner,assertExclusive:value=>value===owner,
    protector:{run(){override++;}},preservedRead:{capturePreserved(){override++;}}});
  for(const name of ['prepare','publish','cancel','verifyPublished'])assert.equal((await host[name]({})).toString(),'configured');
  assert.equal(native,4);assert.equal(override,0);await owner.release();assert.equal(f.servers[0].closeCalls,1);
});

test('cold migration raw uncertainty is observed before real key sanitation and retains its genuine method keeper',async()=>{
  const f=createFixture(),owner=await f.lease([f.paths.base]),events=[],raw=Object.assign(Error('native unknown'),{helperMayStillRun:true});
  f.nativeBindings.protector.run=async()=>{events.push('backend');throw raw;};
  f.nativeBindings.migrationHost.create=options=>Object.fromEntries(['prepare','publish','cancel','verifyPublished'].map(name=>[name,async()=>{
    const keys=f.api.keys.create({protector:options.protector,enabled:()=>true,store:{read:async()=>f.api.keys.empty(),write:async()=>{throw Error('no write');}}});
    try{await keys.ensure();}catch(cause){events.push('sanitized');throw cause;}
  }]));
  const host=f.native.coldOperationHost(()=>{}).migrationFactory({base:f.paths.base,ownership:owner,assertExclusive:()=>true,onNativeCause(value){assert.equal(value,raw);events.push('observer');}});
  await assert.rejects(host.prepare({}),{code:'work_data_key.protect_failed'});assert.deepEqual(events,['backend','observer','sanitized']);assert.equal(f.native.helperMayStillRun(),true);assert.equal(f.servers[0].closeCalls,0);await assert.rejects(owner.release());
});

test('malformed pending or opaque migration factories retain exclusion without invoking getters',async()=>{
  for(const kind of ['pending','rejected','proxy','getter','proxy-method']){
    const f=createFixture(),owner=await f.lease([f.paths.base]);let traps=0;
    f.nativeBindings.migrationHost.create=()=>kind==='pending'?new Promise(()=>{}):kind==='rejected'?Promise.reject(Error('factory rejected')):kind==='proxy'?new Proxy({},{get(){traps++;throw Error('opaque');}}):kind==='getter'?Object.defineProperty({},'prepare',{get(){traps++;throw Error('getter');}}):{prepare:new Proxy(()=>{},{get(){traps++;throw Error('proxy method');}})};
    assert.throws(()=>f.native.coldOperationHost(()=>{}).migrationFactory({base:f.paths.base,ownership:owner,assertExclusive:()=>true}),{code:'work_data_adapter.migration_host_uncertain'});
    await tick();assert.equal(traps,0);assert.equal(f.native.helperMayStillRun(),true);assert.equal(f.servers[0].closeCalls,0);await assert.rejects(owner.release());
  }
});

test('cold migration refuses async owner predicates before factory creation and catches late method uncertainty',async()=>{
  const f=createFixture(),owner=await f.lease([f.paths.base]);let creates=0;
  f.nativeBindings.migrationHost.create=()=>{creates++;return {};};
  assert.throws(()=>f.native.coldOperationHost(()=>{}).migrationFactory({base:f.paths.base,ownership:owner,assertExclusive:async()=>true}),{code:'work_data_adapter.snapshot_sync_owner_required'});assert.equal(creates,0);
  let complete;f.nativeBindings.migrationHost.create=()=>Object.fromEntries(['prepare','publish','cancel','verifyPublished'].map(name=>[name,()=>new Promise(resolve=>{complete=resolve;})]));
  const host=f.native.coldOperationHost(()=>{}).migrationFactory({base:f.paths.base,ownership:owner,assertExclusive:()=>true}),pending=host.prepare({});
  await waitForModel(()=>complete);f.state.unknown=true;complete({late:true});await assert.rejects(pending,{code:'work_data_adapter.helper_uncertain'});assert.equal(f.servers[0].closeCalls,0);await assert.rejects(owner.release());
});

// ── 151 阶段 3B · 150 W2 / W9：status 与备份包解耦，交接期 status 不进 operation ─────────────────
// 结果回执与它记下的备份包放进内存盘；backup 目录在数据根之外。status 读的是 installWarm 装上的 observeResult。
function seedObservedResult(f, bytes = Buffer.from('synthetic recovery package bytes for status observation')) {
  const crypto = require('node:crypto'), id = 'd'.repeat(48), control = path.join(f.paths.base, '.work-data');
  f.memory.mkdir(control);
  const file = path.join(f.paths.backup, 'ruyi-work-data-' + id + '.ruyi-backup'); f.memory.put(file, bytes);
  const record = { schema: 1, id, operation: 'export', state: 'verified', finishedAt: '2026-11-19T00:00:00.000Z',
    sourceAuthority: { ...f.fullAuthority }, authority: { ...f.fullAuthority },
    backup: { path: file, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, identity: { dev: '1', ino: String(f.memory.stat(file).ino) } } };
  assert.equal(f.api.result.validate(record), true);
  f.memory.put(path.join(control, f.api.result.NAME), JSON.stringify(record));
  return { id, file, record, bytes };
}
const packageRequest = id => { const pathname = '/api/work-data/results/' + id + '/package';
  return { pathname, request: { method: 'GET', url: pathname, socket: { localPort: 34567, remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:34567' } } }; };

test('W2: a moved, renamed-back, copied or deleted package never refuses status, never retains the source and is typed on download', async () => {
  const f = createFixture(), warm = await f.warm(); f.factory.installWarm();
  const seeded = seedObservedResult(f), { setup } = createSetup(f), { pathname, request } = packageRequest(seeded.id);
  let status = await setup.status();
  assert.equal(status.lastResult.id, seeded.id); assert.equal(status.lastResult.backupState, 'present'); assert.equal(status.lastResultError, undefined);
  assert.equal(f.state.resultReads, 0, 'status observes the record; it never runs the verified (package-hashing) read');
  const moved = seeded.file + '.moved'; await f.memory.io.rename(seeded.file, moved);
  status = await setup.status();
  assert.equal(status.ok, true); assert.equal(status.lastResult.id, seeded.id); assert.equal(status.lastResult.backupState, 'missing');
  assert.equal(status.capabilities.upload, true); assert.equal(f.factory.helperMayStillRun(), false, 'a moved package is not source uncertainty');
  await assert.rejects(() => setup.handle(request, {}, pathname), error => error.code === 'work_data_setup.package_missing' && error.statusCode === 404);
  assert.equal(f.factory.helperMayStillRun(), false);
  // Renamed back: same identity, so the very same receipt is usable again (修前这里仍 503)。
  await f.memory.io.rename(moved, seeded.file);
  status = await setup.status(); assert.equal(status.lastResult.backupState, 'present');
  const response = {}; assert.equal(await setup.handle(request, response, pathname), true); assert.ok(response.package.bytes.equals(seeded.bytes));
  // A copy put back in place has a new native identity: changed, and the hash-bound download still refuses it.
  await f.memory.io.rename(seeded.file, moved); f.memory.put(seeded.file, seeded.bytes);
  status = await setup.status(); assert.equal(status.lastResult.backupState, 'changed');
  await assert.rejects(() => setup.handle(request, {}, pathname), error => error.code === 'work_data_setup.package_unavailable');
  // Deleted outright.
  await f.memory.io.unlink(seeded.file); await f.memory.io.unlink(moved);
  status = await setup.status(); assert.equal(status.lastResult.backupState, 'missing');
  assert.equal(f.factory.helperMayStillRun(), false); assert.ok(f.servers.every(server => server.closeCalls === 0));
  await f.finishWarm(warm);
});

test('W2: an unreadable record is a typed observation failure without retaining the source', async () => {
  const f = createFixture(), warm = await f.warm(); f.factory.installWarm();
  f.memory.mkdir(path.join(f.paths.base, '.work-data'));
  f.memory.put(path.join(f.paths.base, '.work-data', f.api.result.NAME), '{"not":"a result record"}');
  // 3B 复审建议 3：记录自己的稳定原因码透传（record_invalid / stage_pending / path_alias…），不再一律 result_unavailable。
  await assert.rejects(() => f.workerHooks.observeResult(), error => error.code === 'work_data_result.record_invalid' && error.statusCode === 503);
  assert.equal(f.factory.helperMayStillRun(), false);
  const { setup } = createSetup(f), status = await setup.status();
  assert.equal(status.lastResult, null); assert.equal(status.lastResultError, 'work_data_result.record_invalid');
  // The source is still healthy: a later valid record is observed normally.
  const seeded = seedObservedResult(f); assert.equal((await setup.status()).lastResult.id, seeded.id);
  await f.finishWarm(warm);
});

test('W9: a status observation is never in flight for retirement, while the verified reader still is (same-moment double read)', async () => {
  const f = createFixture(), warm = await f.warm(), host = f.factory.installWarm().host;
  f.state.maintenance.phase = 'retired'; assert.equal(host.isRetired(), true);
  // Hold both readers at the same IO boundary (lstat under the data root).
  const lstat = f.memory.io.lstat, held = []; f.memory.io.lstat = (...args) => new Promise(resolve => held.push(() => resolve(lstat(...args))));
  const observe = f.workerHooks.observeResult(); await tick();
  assert.ok(held.length > 0, 'the observation is parked inside its own IO');
  assert.equal(host.isRetired(), true, 'a parked status observation does not hold the retirement receipt open');
  const verified = warm.session.readResult(); await tick();
  assert.equal(host.isRetired(), false, 'control: the verified source-scoped read in the same instant does block retirement');
  f.memory.io.lstat = lstat; while (held.length) { held.shift()(); await tick(); }
  assert.equal(await observe, null); assert.equal(await verified, null);
  assert.equal(host.isRetired(), true); assert.equal(f.factory.helperMayStillRun(), false);
});

test('W9: observation is refused without retention while a warm job exists', async () => {
  const f = createFixture(), warm = await f.warm(), host = f.factory.installWarm().host;
  const seeded = seedObservedResult(f);
  const { setup } = createSetup(f); assert.equal((await setup.status()).lastResult.id, seeded.id);
  let release; const gate = new Promise(resolve => { release = resolve; });
  const handle = { ready: Promise.resolve(), failure: new Promise(() => {}), cancel: async () => {}, commit: async () => {}, assertArmed() {}, handoff: async () => {} };
  const started = host.withWarmSource({}, async () => { await gate; return handle; }); await tick();
  await assert.rejects(() => f.workerHooks.observeResult(), error => error.code === 'work_data_setup.result_deferred');
  assert.equal(f.factory.helperMayStillRun(), false, 'a refused observation never retains');
  release(); const job = await started; await job.cancel();
  assert.equal((await f.workerHooks.observeResult()).id, seeded.id);
  await f.finishWarm(warm);
});

test('3B review: after a warm job retains the source, status reports source_uncertain instead of a stale cached result', async () => {
  const f = createFixture(), warm = await f.warm(), host = f.factory.installWarm().host;
  const seeded = seedObservedResult(f), { setup } = createSetup(f), { pathname, request } = packageRequest(seeded.id);
  const before = await setup.status(); assert.equal(before.lastResult.id, seeded.id); assert.equal(before.capabilities.download, true);
  const handle = { ready: Promise.resolve(), failure: new Promise(() => {}), cancel: async () => { throw Object.assign(Error('modeled cancel failure'), { code: 'synthetic.cancel_failed' }); },
    commit: async () => {}, assertArmed() {}, handoff: async () => {} };
  const job = await host.withWarmSource({}, async () => handle);
  await assert.rejects(() => job.cancel()); assert.equal(f.factory.helperMayStillRun(), true, 'the failed cancel genuinely retained the source');
  await assert.rejects(() => f.workerHooks.observeResult(), error => error.code === 'work_data_host.source_uncertain');
  const after = await setup.status();
  assert.equal(after.lastResult, null, 'no stale observation survives a retained source');
  assert.equal(after.lastResultError, 'work_data_host.source_uncertain'); assert.equal(after.capabilities.download, false);
  await f.memory.io.unlink(seeded.file);
  const deleted = await setup.status(); assert.equal(deleted.lastResult, null); assert.equal(deleted.lastResultError, 'work_data_host.source_uncertain');
  await assert.rejects(() => setup.handle(request, {}, pathname));
});
// 155 号文 BS-03 复审:建上传文件夹时刷盘被拒(助手已正常结束、什么都没接收)不是「不确定」,不能把上传锁到重启为止。
test('a settled flush refusal while the upload folder is being made is a clean refusal; an unsettled one still retains', async () => {
  const NativePublish = vm.runInNewContext(constBlock(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/01w-work-data-native-publish.js'), 'utf8'), 'WorkDataNativePublish') + '\nWorkDataNativePublish',
    { require, Buffer, process, setTimeout, clearTimeout });
  const started = async () => {
    const f = createFixture(); f.context.WorkDataNativePublish = NativePublish; await f.startRouter();
    const text = await vm.runInContext("WorkDataRecovery.seal({appVersion:'3.1.0',generation:0,createdAt:new Date().toISOString(),directories:[],keys:[],files:[{path:'config.json',data:Buffer.from('{}'),keyRefs:[]}]},'synthetic password 1')", f.context);
    return { f, put: () => f.workerHooks.putUpload(Buffer.from(text)), root: f.bootstrap.inspect(f.state.bootOwner).uploadRoot };
  };
  const a = await started();
  a.f.state.flushFailure = Object.assign(Error('volume cannot flush'), { code: 'work_data_manifest.flush_volume_unsupported', flushRefusal: 'volume_unsupported', nativeSettled: true, retry: false });
  await assert.rejects(a.put(), error => error.code === 'work_data_upload.root_unavailable' && error.ownershipRetained !== true && error.helperMayStillRun !== true);
  assert.equal(a.f.bootstrap.helperMayStillRun(), false); assert.equal(a.f.memory.exists(a.root), false, 'nothing is left behind');
  a.f.state.flushFailure = null; assert.match(await a.put(), /^[a-f0-9]{48}$/);
  // A package that does not fit on the disk: nothing was accepted, so the host does not latch and the next try works.
  const open = a.f.memory.io.open; a.f.memory.io.open = async (file, flags, ...rest) => { const handle = await open(file, flags, ...rest);
    if (String(file).endsWith('.sealed') && String(flags).includes('x')) handle.writeFile = async () => { throw Object.assign(Error('no space left on device'), { code: 'ENOSPC' }); }; return handle; };
  await assert.rejects(a.put(), error => error.code === 'work_data_upload.root_unavailable' && error.ownershipRetained !== true); assert.equal(a.f.bootstrap.helperMayStillRun(), false);
  a.f.memory.io.open = open; assert.match(await a.put(), /^[a-f0-9]{48}$/);
  // Once the folder exists, a refused flush of a package keeps its old, strict meaning.
  a.f.state.flushFailure = Object.assign(Error('flush refused'), { code: 'work_data_manifest.flush_access_denied', flushRefusal: 'access_denied', nativeSettled: true });
  await assert.rejects(a.put(), error => error.ownershipRetained === true);
  for (const change of [{ nativeSettled: false }, { helperMayStillRun: true }, { code: 'work_data_manifest.flush_timeout' }]) {
    const b = await started(); b.f.state.flushFailure = Object.assign(Error('flush'), { code: 'work_data_manifest.flush_access_denied', flushRefusal: 'access_denied', nativeSettled: true }, change);
    await assert.rejects(b.put(), error => error.ownershipRetained === true, JSON.stringify(change)); assert.equal(b.f.bootstrap.helperMayStillRun(), true);
  }
});
