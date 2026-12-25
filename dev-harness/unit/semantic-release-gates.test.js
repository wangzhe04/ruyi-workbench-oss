'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { check, sr2Accepted, sr6Accepted } = require('../lib/semantic-release-gates.cjs');
const acceptedMetrics = () => ({schema:1,kind:'semantic-sr2-acceptance',realModel:true,encryptedSource:true,frozenBeforeEvaluation:true,fixtureSha256:'a'.repeat(64),quality:{noAnswerCount:40,chineseRecallAt5:.95,zhEnRecallAt5:.9,enZhRecallAt5:.9,mrr:.8,noAnswerFalsePositiveRate:.025,completeCoverage:true},performance:{fragments:1000,warmSamplesMs:Array(20).fill(400),warmQueryEncodeSamplesMs:Array(20).fill(100),completeCoverage:true,includesSourceAndPrivacy:true,coldReadyMs:2000,indexBuildMs:800,prewarmMs:12000},rawEvidence:[]});
test('3.1 release rejects pending gates and stale evidence while candidate 3.0 builds remain possible', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-semantic-gates-'));
  t.after(() => { assert.equal(path.dirname(root), path.resolve(os.tmpdir())); fs.rmSync(root, { recursive: true, force: true }); });
  const write = (name, value) => { const file = path.join(root, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, value); return { path: name, sha256: crypto.createHash('sha256').update(value).digest('hex') }; };
  write('ruyi-workbench/package.json', JSON.stringify({ version: '3.0.1' }));
  assert.equal(check(root).applicable, false);
  write('ruyi-workbench/package.json', JSON.stringify({ version: '3.1.0' }));
  const evidence = write('receipt.json', '{"passed":true}');
  const data = { schema: 1, release: '3.1', status: 'pending', gates: [], bindings: [] };
  const save = () => write('docs/optimization-plan/evidence/semantic-retrieval-20261116/release-gates.json', JSON.stringify(data));
  save(); assert.throws(() => check(root), /SR1 is not accepted/);
  data.status = 'pass'; data.gates = Array.from({ length: 8 }, (_, n) => ({ id: 'SR' + (n + 1), status: 'pass', evidence: [evidence] }));
  const metrics=acceptedMetrics();metrics.rawEvidence=[write('quality.json','{}'),write('performance.json','{}')];
  data.gates[1].acceptance=write('sr2.json',JSON.stringify(metrics));
  const privacy=acceptedPrivacy();privacy.rawEvidence=[write('privacy.json','{}'),write('replay.json','{}'),write('lifecycle.json','{}')];
  data.gates[5].acceptance=write('sr6.json',JSON.stringify(privacy));
  data.bindings = ['app/server.js', 'semantic-runtime/gemma2-profile-validation.cjs', 'semantic-runtime/gemma2-provider.cjs'].map(name => write('ruyi-workbench/' + name, name));
  save(); assert.equal(check(root).passed, true);
  const historical = structuredClone(metrics);
  delete historical.performance.warmQueryEncodeSamplesMs;
  data.gates[1].acceptance = write('sr2.json', JSON.stringify(historical));
  save(); assert.throws(() => check(root), /SR2 quantitative quality\/performance acceptance is missing or failed/);
  data.gates[1].acceptance = write('sr2.json', JSON.stringify(metrics));
  save();
  write('receipt.json', '{}'); assert.throws(() => check(root), /evidence is missing or changed/);
  write('receipt.json', '{"passed":true}'); write('ruyi-workbench/app/server.js', 'changed'); assert.throws(() => check(root), /bindings are missing or changed/);
  write('ruyi-workbench/app/server.js', 'app/server.js');
  const version = '3.1.0-rc.1';
  const saveVersion = value => write('ruyi-workbench/package.json', JSON.stringify({ version: value }));
  saveVersion(version);
  data.gates[1].status = data.gates[4].status = 'failed';
  data.releaseException = write('rc-decision.json', JSON.stringify({
    schema: 1, kind: 'semantic-rc-release-exception', version, scope: 'windows-x64-slim-and-full',
    decision: 'maintainer-accepted-known-limitations', gates: ['SR2', 'SR5'], serverSha256: data.bindings[0].sha256,
  }));
  save();
  assert.deepEqual(check(root).acceptedExceptions, ['SR2', 'SR5']);
  const rcDecision = data.releaseException;
  const preview = '3.1.0-preview.1', previewServerHash = data.bindings[0].sha256;
  saveVersion(preview);
  assert.throws(() => check(root), /exception is invalid/);
  const previewPackages = { slim: 'e'.repeat(64), full: 'f'.repeat(64) };
  data.releaseException = write('preview.json', JSON.stringify({
    schema: 1, kind: 'semantic-preview-release-exception', version: preview, scope: 'windows-x64-slim-and-full',
    decision: 'maintainer-accepted-known-limitations', gates: ['SR2', 'SR5'], serverSha256: previewServerHash, packages: previewPackages,
  }));
  save(); assert.throws(() => check(root), /SR8 preview/);
  const products = 'd'.repeat(40), passed = { pass: 1, fail: 0 };
  const qualification = { applicationVersion: preview, complete: true, failures: 0, serverSha256: previewServerHash,
    sourceBaseRevision: products, fullInstall: { mcpStdioPassed: true, idempotent: true },
    packages: Object.fromEntries(Object.entries(previewPackages).map(([variant, zipSha256]) => [variant, { version: preview, zipSha256 }])) };
  data.currentWork = { finalWindowsCandidate: { products,
    packageQualification: write('preview-package.json', JSON.stringify(qualification)),
    regression: write('preview-tests.json', JSON.stringify({ candidateCommit: products, serverSha256: previewServerHash,
      unit: passed, static: passed, syntax: passed, e2e: passed })),
  } };
  save(); assert.deepEqual(check(root).acceptedExceptions, ['SR2', 'SR5']);
  saveVersion('3.1.0-preview.2');
  assert.throws(() => check(root), /exception is invalid/);
  // Give Preview 4 its own decision, package qualification and regression.
  // Matching all three receipts must still leave the internal Preview 3 excluded.
  const preview1 = { releaseException: data.releaseException, currentWork: data.currentWork };
  const saveCandidate = (candidateVersion, candidateCommit) => {
    saveVersion(candidateVersion);
    data.releaseException = write('decision.json', JSON.stringify({
      schema: 1, kind: 'semantic-preview-release-exception', version: candidateVersion, scope: 'windows-x64-slim-and-full',
      decision: 'maintainer-accepted-known-limitations', gates: ['SR2', 'SR5'], serverSha256: previewServerHash, packages: previewPackages,
    }));
    const packages = structuredClone(qualification);
    packages.applicationVersion = packages.packages.slim.version = packages.packages.full.version = candidateVersion;
    packages.sourceBaseRevision = candidateCommit;
    const candidate = { products: candidateCommit, packageQualification: write('qualification.json', JSON.stringify(packages)),
      regression: write('candidate-tests.json', JSON.stringify({ candidateCommit, serverSha256: previewServerHash,
        unit: passed, static: passed, syntax: passed, e2e: passed })) };
    data.currentWork = { finalWindowsCandidate: candidate };
    save();
    return candidate;
  };
  saveCandidate('3.1.0-preview.3', '3'.repeat(40));
  assert.throws(() => check(root), /exception is invalid/);
  const preview4 = saveCandidate('3.1.0-preview.4', '4'.repeat(40));
  assert.deepEqual(check(root).acceptedExceptions, ['SR2', 'SR5']);
  const ownDecision = data.releaseException, ownPackages = preview4.packageQualification;
  data.releaseException = preview1.releaseException;
  save(); assert.throws(() => check(root), /exception is invalid/);
  data.releaseException = ownDecision;
  preview4.packageQualification = preview1.currentWork.finalWindowsCandidate.packageQualification;
  save(); assert.throws(() => check(root), /SR8 preview/);
  preview4.packageQualification = ownPackages;
  preview4.regression = preview1.currentWork.finalWindowsCandidate.regression;
  save(); assert.throws(() => check(root), /SR8 preview/);
  Object.assign(data, preview1);
  saveVersion(preview);
  qualification.packages.full.zipSha256 = '0'.repeat(64);
  data.currentWork.finalWindowsCandidate.packageQualification = write('preview-package.json', JSON.stringify(qualification));
  save(); assert.throws(() => check(root), /SR8 preview/);
  saveVersion(version); data.releaseException = rcDecision;
  data.gates[7].status = 'pending';
  save(); assert.throws(() => check(root), /SR8 is not accepted/);

  const skipped = {
    e2e: Array.from({ length: 11 }, (_, i) => `case-${i}.e2e.js`),
    unit: Array.from({ length: 25 }, (_, i) => ({ file: 'fixture.test.js', name: `case ${i}` })),
  };
  const baselineScope = write('scope.json', JSON.stringify({
    e2e: { excluded: Object.fromEntries(skipped.e2e.map(name => [name, 'fixture'])) },
    unit: { excludedNamedTests: skipped.unit },
  }));
  const source = 'candidate-source', productTree = 'candidate-tree', serverSha256 = data.bindings[0].sha256;
  const packages = { slim: 'a'.repeat(64), full: 'b'.repeat(64) };
  const packageQualification = write('packages.json', JSON.stringify({
    version, candidateCommit: source, gitProductTree: productTree,
    packages: Object.entries(packages).map(([variant, sha256]) => ({ variant, sha256, serverSha256 })),
  }));
  const regression = write('regression.json', JSON.stringify({
    candidateCommit: source, gitProductTree: productTree, scope: { baselineScopeSha256: baselineScope.sha256 },
    e2e: { verifiedPass: 649 }, p0m2: { verifiedPass: 14 },
    unit: { replayedWithTemporaryFixtureRepair: { counts: { pass: 6226, fail: 0 } } },
  }));
  data.currentWork = { finalWindowsCandidate: { products: source, productTree, packageQualification, regression } };
  const waiver = {
    schema: 1, kind: 'semantic-sr8-rc-waiver', version, gate: 'SR8', scope: 'windows-x64-slim-and-full',
    decision: 'maintainer-accepted-scoped-regression', skippedStatus: 'not-run', source, productTree, serverSha256,
    packages, baselineScope, skipped,
  };
  data.gates[7].status = 'waived';
  const saveWaiver = value => {
    data.gates[7].waiver = write('sr8-waiver.json', JSON.stringify(value));
    data.gates[7].evidence = [evidence, data.gates[7].waiver];
    save();
  };
  save(); assert.throws(() => check(root), /SR8 is not accepted/);
  saveWaiver(waiver); assert.deepEqual(check(root).waivedGates, ['SR8']);
  saveWaiver({ ...waiver, skipped: { ...skipped, unit: skipped.unit.slice(1) } });
  assert.throws(() => check(root), /SR8 is not accepted/);
  saveWaiver({ ...waiver, packages: { ...packages, full: 'c'.repeat(64) } });
  assert.throws(() => check(root), /SR8 is not accepted/);
  saveWaiver(waiver);
  saveVersion('3.1.0-rc.2'); assert.throws(() => check(root), /SR8 is not accepted/);
  saveVersion('3.1.0'); assert.throws(() => check(root), /exception is invalid/);
  // 3.1.0 itself: its own decision with both ZIPs and the notes, a clean run of the same commit, and only SR2 may have failed.
  data.gates[7].status = 'pass'; data.gates[7].evidence = [evidence]; delete data.gates[7].waiver;
  data.gates[1].status = 'failed'; data.gates[4].status = 'pass';
  let current = '3.1.0';
  const finalCommit = '9'.repeat(40), notes = (version = current) => `docs/release-notes/v${version}.md`;
  const saveFinal = (change = () => {}, finalVersion = current) => {
    saveVersion(finalVersion);
    const parts = {
      notes: 'The session search (SR2) may miss a passage.\n',
      decision: { schema: 1, kind: 'semantic-final-release-exception', version: finalVersion, scope: 'windows-x64-slim-and-full',
        decision: 'maintainer-accepted-known-limitations', gates: ['SR2', 'SR5'], serverSha256: previewServerHash, packages: { ...previewPackages } },
      packages: { ...structuredClone(qualification), applicationVersion: finalVersion, sourceBaseRevision: finalCommit, sourceDirty: false,
        packages: Object.fromEntries(Object.entries(previewPackages).map(([variant, zipSha256]) => [variant, { version: finalVersion, zipSha256 }])) },
      tests: { version: finalVersion, candidateCommit: finalCommit, serverSha256: previewServerHash, unit: { pass: 1, fail: 0, cancelled: 0 }, static: { ...passed }, syntax: { ...passed }, e2e: { ...passed } },
      candidate: { products: finalCommit },
    };
    change(parts);
    if (!('releaseNotes' in parts.decision)) parts.decision.releaseNotes = write(notes(finalVersion), parts.notes);
    data.releaseException = write('final-decision.json', JSON.stringify(parts.decision));
    data.currentWork = { finalWindowsCandidate: { ...parts.candidate,
      packageQualification: write('final-packages.json', JSON.stringify(parts.packages)), regression: write('final-tests.json', JSON.stringify(parts.tests)) } };
    save();
  };
  // 3.1.0, 3.2.0 and 3.2.1, each with a decision, packages, a regression and notes of its own; nothing carries over.
  for (current of ['3.1.0', '3.2.0', '3.2.1']) {
    saveFinal(); assert.deepEqual(check(root).acceptedExceptions, ['SR2']);
    const invalid = /exception is invalid/, unqualified = /SR8 preview or final/, unclean = /dirty, cancelled or of another version/, unsaid = /release notes that name the known limit/;
    for (const [change, expected] of [
      [p => { p.decision.kind = 'semantic-rc-release-exception'; }, invalid],
      [p => { p.decision.kind = 'semantic-preview-release-exception'; }, invalid],
      [p => { p.decision.version = '3.1.0-rc.14'; }, invalid],
      [p => { delete p.decision.version; }, invalid],
      [p => { p.decision.decision = 'draft'; }, invalid],
      [p => { p.decision.gates = ['SR2']; }, invalid],
      [p => { p.decision.serverSha256 = '0'.repeat(64); }, invalid],
      [p => { delete p.decision.packages; }, unqualified],
      [p => { p.decision.packages.slim = p.decision.packages.full; p.packages.packages.slim.zipSha256 = p.decision.packages.full; }, unqualified],
      ...['full', 'slim'].flatMap(variant => [
        [p => { p.packages.packages[variant].zipSha256 = '0'.repeat(64); }, unqualified],
        [p => { p.packages.packages[variant].version = '3.1.0-rc.14'; }, unqualified],
      ]),
      [p => { p.packages.applicationVersion = '3.1.0-rc.14'; }, unqualified],
      [p => { p.packages.complete = false; }, unqualified],
      [p => { p.packages.failures = 1; }, unqualified],
      [p => { p.packages.fullInstall.mcpStdioPassed = false; }, unqualified],
      [p => { p.packages.fullInstall.idempotent = false; }, unqualified],
      [p => { p.packages.serverSha256 = '0'.repeat(64); }, unqualified],
      [p => { p.packages.sourceBaseRevision = '8'.repeat(40); }, unqualified],
      [p => { p.packages.sourceDirty = true; }, unclean],
      [p => { p.tests.serverSha256 = '0'.repeat(64); }, unqualified],
      [p => { p.tests.candidateCommit = '8'.repeat(40); }, unqualified],
      [p => { p.tests.version = '3.1.0-rc.14'; }, unclean],
      [p => { p.tests.unit.cancelled = 9; }, unclean],
      ...['unit', 'static', 'syntax', 'e2e'].flatMap(kind => [
        [p => { p.tests[kind].fail = 1; }, unqualified],
        [p => { p.tests[kind].pass = 0; }, unqualified],
      ]),
      [p => { p.candidate.products = 'main'; }, unqualified],
      [p => { p.notes = 'Nothing to say.\n'; }, unsaid],
      [p => { p.decision.releaseNotes = null; }, unsaid],
      [p => { p.decision.releaseNotes = write('elsewhere.md', 'SR2'); }, unsaid],
    ]) { saveFinal(change); assert.throws(() => check(root), expected, String(change)); }
    saveFinal(); write(notes(), 'SR2, reworded after the decision.\n'); assert.throws(() => check(root), unsaid);
    for (const other of ['3.1.1', '3.1.10', '3.1.00', '3.1.0 ', '3.1.0+build', '3.2.2', '3.2.10', '3.2.00', '3.2.0-rc.1']) {
      saveFinal(() => {}, other); assert.throws(() => check(root), invalid, other);
    }
    // From 3.3.0 on there is a new measure (search-groups-gate.test.js), and no exception at all.
    for (const later of ['3.3.0-rc.1', '3.3.0', '4.0.0']) { saveFinal(() => {}, later); assert.throws(() => check(root), /there is no exception from 3\.3\.0 on/, later); }
    // The search limit is all that was accepted: automatic memory and every other gate has to pass.
    for (const gate of data.gates.filter(row => row.id !== 'SR2')) {
      saveFinal(); gate.status = 'failed'; save();
      assert.throws(() => check(root), new RegExp(gate.id + ' is not accepted')); gate.status = 'pass';
    }
    for (const before of ['3.1.0', '3.2.0', '3.2.1'].filter(version => version !== current)) {
      saveFinal(p => { p.decision.version = before; }); assert.throws(() => check(root), invalid);
      saveFinal(p => { p.decision.releaseNotes = write(notes(before), 'SR2'); }); assert.throws(() => check(root), unsaid);
    }
  }
  current = '3.1.0';
  saveFinal(); data.gates[7].status = 'waived'; data.gates[7].waiver = write('sr8-waiver.json', JSON.stringify({ ...waiver, version: '3.1.0' })); save();
  assert.throws(() => check(root), /SR8 is not accepted/);
  data.gates[4].status = 'failed'; data.gates[7].status = 'waived'; saveWaiver(waiver); data.currentWork = { finalWindowsCandidate: { products: source, productTree, packageQualification, regression } };
  saveVersion(version); data.releaseException = rcDecision; save();
  write('ruyi-workbench/app/server.js', 'changed'); assert.throws(() => check(root), /exception is invalid/);
});
function acceptedPrivacy() {
  return {schema:1,kind:'semantic-sr6-acceptance',realPrivacyGateway:true,syntheticDataOnly:true,lifecyclePolicy:'startup-resident-v1',
    checks:Object.fromEntries(['sameLengthPinDictionary','sameLengthNameDictionary','messageQuery','sessionSearch','snapshotQuery','legacyInputOpaqueOutput','providerReplay','compactionEgress','tamperDenied','crossSessionDenied','cancelDenied','sourceRewriteDenied','workDataOff','freshProcess','portableRestore','startupInitialization','idleResident','crossSessionWarm','shutdownRelease','hardParentExit','disableRelease'].map(key=>[key,true])),rawEvidence:[{},{},{}]};
}
test('SR6 requires reference confidentiality and durable lifecycle proofs, not snippet masking alone', () => {
  const value=acceptedPrivacy();assert.equal(sr6Accepted(value),true);
  for(const key of Object.keys(value.checks)){const copy=structuredClone(value);copy.checks[key]=false;assert.equal(sr6Accepted(copy),false,key);}
  const copy=structuredClone(value);copy.realPrivacyGateway=false;assert.equal(sr6Accepted(copy),false);
  copy.realPrivacyGateway=true;copy.rawEvidence.pop();assert.equal(sr6Accepted(copy),false);
});
test('SR6 rejects historical idle-unload receipts after startup-resident requirement', () => {
  const value=acceptedPrivacy();value.checks.idleRelease=true;
  delete value.lifecyclePolicy;assert.equal(sr6Accepted(value),false);
  value.lifecyclePolicy='on-demand-idle60';assert.equal(sr6Accepted(value),false);
  value.lifecyclePolicy='startup-resident-v1';assert.equal(sr6Accepted(value),true);
  for(const key of ['startupInitialization','idleResident','crossSessionWarm','shutdownRelease','hardParentExit']){
    const old=structuredClone(value);delete old.checks[key];assert.equal(sr6Accepted(old),false,key);
  }
});
test('SR2 refuses high false positives, incomplete or selectively summarized latency receipts', () => {
  const value=acceptedMetrics();value.rawEvidence=[{},{}];assert.equal(sr2Accepted(value),true);
  const bad=change=>{const copy=structuredClone(value);change(copy);assert.equal(sr2Accepted(copy),false);};
  value.quality.noAnswerFalsePositiveRate = .10;
  assert.equal(sr2Accepted(value), true);
  bad(v=>v.quality.noAnswerFalsePositiveRate=.101);
  bad(v=>v.quality.zhEnRecallAt5=.84);
  bad(v=>v.quality.completeCoverage=false);
  bad(v=>v.performance.completeCoverage=false);
  bad(v=>v.performance.warmSamplesMs=[499]);
  bad(v=>v.performance.warmSamplesMs=Array(20).fill(1101));
  bad(v=>v.performance.warmSamplesMs[0]=NaN);
  bad(v=>v.performance.includesSourceAndPrivacy=false);
  bad(v=>v.performance.fragments=999);
  bad(v=>v.frozenBeforeEvaluation=false);
});
test('SR2 checks independent nearest-rank p95 limits on paired warm query samples', () => {
  const value = acceptedMetrics();
  value.rawEvidence = [{}, {}];
  const p = value.performance;
  p.warmSamplesMs = [1101, ...Array(19).fill(1100)];
  p.warmQueryEncodeSamplesMs = [151, ...Array(19).fill(150)];
  assert.equal(sr2Accepted(value), true);

  p.warmQueryEncodeSamplesMs[1] = 150.01;
  assert.equal(sr2Accepted(value), false);
  p.warmQueryEncodeSamplesMs[1] = 150;
  p.warmSamplesMs[1] = 1100.01;
  assert.equal(sr2Accepted(value), false);
});
test('SR2 requires finite nonnegative encode timings for the entire warm search cohort', () => {
  const value = acceptedMetrics();
  value.rawEvidence = [{}, {}];
  const p = value.performance;
  for (const count of [19, 21]) {
    p.warmQueryEncodeSamplesMs = Array(count).fill(100);
    assert.equal(sr2Accepted(value), false, `encode sample count ${count}`);
  }
  p.warmQueryEncodeSamplesMs = Array(20).fill(100);
  for (const invalid of [NaN, Infinity, -1, '100', null]) {
    p.warmQueryEncodeSamplesMs[0] = invalid;
    assert.equal(sr2Accepted(value), false, `encode sample ${invalid}`);
  }
  delete p.warmQueryEncodeSamplesMs[0];
  assert.equal(sr2Accepted(value), false);
  p.warmQueryEncodeSamplesMs[0] = 0;
  assert.equal(sr2Accepted(value), true);
});
