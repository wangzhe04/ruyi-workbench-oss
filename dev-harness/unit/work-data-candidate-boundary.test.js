'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const io = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { test } = require('node:test');
const { EventEmitter } = require('node:events');
const { createPreservedReaderModel } = require('../lib/work-data-preserved-reader-model');
const { functionBlock } = require('../lib/source-slice');

const source = path.resolve(__dirname, '../../ruyi-workbench/app/src');
const read = name => fs.readFileSync(path.join(source, name), 'utf8');
const { tree, manifestType } = vm.runInNewContext(
  read('01v-work-data-manifest.js') + '\n' + read('01aa-work-data-tree.js')
    + '\n({ tree: WorkDataTree, manifestType: WorkDataManifest });',
  { require, Buffer, process }
);
async function directoryId(file) {
  const stat = await io.lstat(file, { bigint: true });
  return stat.dev.toString(16).padStart(8, '0') + stat.ino.toString(16).padStart(16, '0');
}

test('only a manifest-issued candidate for the exact baseline crosses a paired source census', async t => {
  const root = await io.mkdtemp(path.join(os.tmpdir(), 'ruyi-candidate-boundary-'));
  t.after(() => io.rm(root, { recursive: true, force: false }));
  await io.writeFile(path.join(root, 'stable.json'), 'original');
  const owner = { roots: [root] };
  const baseline = { sourceFiles: [{ path: 'stable.json' }], sourceDirectories: [{ path: '' }] };
  const baselineSha256 = crypto.createHash('sha256').update(JSON.stringify(baseline)).digest('hex');
  let created;
  const manifest = manifestType.create({
    base: root,
    async candidateAllocator({ candidate, assertIssued }) {
      created = candidate;
      assert.equal(assertIssued(candidate), true);
      assert.equal(assertIssued({ ...candidate }), false);
      await io.mkdir(candidate.root);
      return {
        candidate, root: candidate.root, id: await directoryId(candidate.root), baselineSha256,
        parents: await Promise.all([root, path.join(root, '.work-data'), path.dirname(candidate.root)].map(directoryId)),
      };
    },
  });
  const candidate = await manifest.prepare({ expected: await manifest.readActive(), mode: 'encrypted' });
  assert.equal(candidate, created);
  await io.writeFile(path.join(candidate.root, 'output.bin'), 'candidate bytes');
  assert.throws(() => manifest.candidateBoundary({ ...candidate }, baseline), /candidate_invalid/);
  assert.throws(() => manifest.candidateBoundary(candidate, { ...baseline, sourceFiles: [] }), /candidate_invalid/);

  const model = createPreservedReaderModel(), seen = [];
  const capturePreserved = async (file, revision, readback) => {
    const context = tree.claimPreservedReadbackContext(readback, file, revision);
    assert.equal(tree.claimPreservedReadbackContext(readback, file, revision), null);
    seen.push(context.candidateBoundary);
    const scan = async rev => {
      const state = await model(file, rev);
      const rel = context.candidateBoundary?.rel;
      if (rel) state.entries = state.entries.filter(row => row.rel !== rel && !row.rel.startsWith(rel + '/'));
      return state;
    };
    await readback.bind(await scan(revision));
    return scan(readback.revision);
  };
  const reader = tree.createPreserved({
    capturePreserved, ownership: owner, assertExclusive: value => value === owner,
    candidateAuthority(value, scope) {
      assert.equal(scope, root);
      return manifest.candidateBoundary(value, baseline);
    },
  });
  const scoped = await reader.capture(root, candidate);
  try {
    assert.deepEqual(Array.from(scoped.files, row => row.path), ['stable.json']);
    await reader.verify(scoped);
    assert.equal(seen.length, 2);
    assert.equal(seen[0], seen[1]);
    assert.equal(seen[0].id, await directoryId(candidate.root));
  } finally { scoped.release(); }

  const full = await reader.capture(root);
  try {
    assert.equal(seen[2], null);
    assert.ok(full.files.some(row => row.path.endsWith('/output.bin')));
  } finally { full.release(); }
  const unpaired = tree.createPreserved({
    capturePreserved: model, ownership: owner, assertExclusive: value => value === owner,
    candidateAuthority: value => manifest.candidateBoundary(value, baseline),
  });
  await assert.rejects(() => unpaired.capture(root, candidate), /preserved_native_invalid/);
});

// The allocator asks Windows twice, read-only, which process its native helper is. Here those queries, the helper
// and the clock are synthetic: every query answers after `answerMs`, or never.
async function allocate(t, answerMs) {
  const root = await io.mkdtemp(path.join(os.tmpdir(), 'ruyi-candidate-identity-'));
  t.after(() => io.rm(root, { recursive: true, force: false }));
  const base = path.join(root, 'base'), temp = path.join(root, 'temp'), id = 'a'.repeat(48);
  const target = path.join(base, '.work-data', 'generations', id);
  await io.mkdir(path.dirname(target), { recursive: true }); await io.mkdir(temp);
  const timers = new Set(), helper = { pid: 4242 }, observation = { child: helper, closeObserved: false, closeCode: null, closeSignal: null };
  const limits = [], reported = []; let queries = 0, brokerClosed = 0;
  const spawn = () => {
    const query = Object.assign(new EventEmitter(), { stdout: new EventEmitter() }), nth = ++queries;
    setImmediate(() => {
      for (const timer of [...timers]) if (timer.ms <= answerMs) { timers.delete(timer); timer.run(); }
      if (answerMs === Infinity) return;
      query.stdout.emit('data', nth === 1 ? '134000000000000000\r\n' : 'ABSENT\r\n'); query.emit('close', 0, null);
    });
    return query;
  };
  const broker = { async command({ cmd }) {
    if (cmd === 'candidate-allocation-close') return { closed: true };
    await io.mkdir(target);
    return { kind: 'candidate-directory-created-v1', root: target, relative: '', parentId: null, created: true, id: 'b'.repeat(24), token: 'c'.repeat(64) };
  }, async close() { brokerClosed++; observation.closeObserved = true; observation.closeCode = 0; } };
  const context = vm.createContext({ Buffer, Error, path, crypto, fsp: io, __dirname: path.join(root, 'installation', 'app'),
    process: { env: { SystemRoot: path.join(root, 'windows') } },
    require: name => name === 'node:child_process' ? { spawn } : name === 'node:os' ? { tmpdir: () => temp } : require(name),
    setTimeout: (run, ms) => { const timer = { run, ms }; limits.push(ms); timers.add(timer); return timer; },
    clearTimeout: timer => timers.delete(timer),
    migrationCapsuleFail: reason => { throw Object.assign(new Error('work_data_backup.' + reason), { code: 'work_data_backup.' + reason }); },
    migrationCapsuleBroker: async () => broker, migrationCapsuleBrokerChildren: new WeakMap([[broker, observation]]),
    migrationCapsuleIssuedChildren: new Set([helper]), migrationCandidateRetained: new Set() });
  const create = vm.runInContext(functionBlock(read('13u-migration-center.js'), 'migrationCreateCandidateBoundary') + '\nmigrationCreateCandidateBoundary;', context);
  const candidate = { id, root: target };
  const run = create({ candidate, root: base, sourceProof: { sourceFiles: [], sourceDirectories: [] }, assertIssued: value => value === candidate,
    ownership: {}, assertExclusive: () => true, assertIntent: async () => {}, onNativeCause: error => reported.push(error) });
  return { run, limits, reported, target, retained: () => context.migrationCapsuleBroker.helperMayStillRun, closed: () => brokerClosed, queries: () => queries };
}

test('a cold machine that needs half a minute to name the helper process still gets its candidate', async t => {
  const f = await allocate(t, 30000), result = await f.run;
  assert.equal(result.root, f.target); assert.equal(f.queries(), 2); assert.equal(f.closed(), 1);
  assert.deepEqual(f.reported, []); assert.equal(f.retained(), undefined);
});

test('an identity query that never answers is bounded and proves nothing: helper and owner stay retained', async t => {
  const f = await allocate(t, Infinity);
  await assert.rejects(f.run, error => error.code === 'work_data_backup.candidate_close_unverified' && error.helperMayStillRun === true
    && error.ownershipRetained === true && /candidate_identity_timeout/.test(error.cause?.message));
  assert.deepEqual(f.limits, [90000]); assert.equal(f.reported.length, 1); assert.equal(f.retained(), true);
  assert.equal(f.closed(), 0); assert.equal(fs.existsSync(f.target), false);
});
