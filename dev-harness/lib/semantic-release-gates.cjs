'use strict';
// Candidate packages can be built before acceptance. Release qualification for
// 3.1 and later must not mistake an old package receipt for this new capability.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const required = ['SR1', 'SR2', 'SR3', 'SR4', 'SR5', 'SR6', 'SR7', 'SR8'];
const manifest = 'docs/optimization-plan/evidence/semantic-retrieval-20261116/release-gates.json';
// From 3.3.0 on (candidates included) the conversation search is measured anew (document 153): it shows two groups and no longer
// claims to have found an answer. SR2 was missed and is not passed under another name: its row stays as failed, with the two
// official results below, and names its successor. The successor has no exception; everything about the packages is always asked.
const measure = require('./search-groups-measure.cjs');
const GROUPS = 'SR2-groups', USED_QUESTIONS = 'dev-harness/search-groups/used-questions.json';
const SR2_FAILED = Object.freeze(['sr2-3a47b2a3/summary.json:d102a0861aba42ef226b5067ad02363c3b172dd9e375fd4acb9c4d3604239307',
  'sr2-3a47b2a3/acceptance.json:16a7adff823ad758df87b64bd3f8479db4ab2365211ca4faa97464ddc4ba83c5',
  'sr2-ten-field-20261202/summary.json:9f4e784a709557eff631e3971551ecb98a5252b37f0e4bc7bffa9504e08ad613',
  'sr2-ten-field-20261202/acceptance.json:ca15d848cbd584a2fce829f455b30bb625c4f6db30e1a737c0b81e90e3c7fe66'].map(row => { const [name, sha256] = row.split(':'); return { path: path.posix.dirname(manifest) + '/' + name, sha256 }; }));
// 3.4.0 changed 06hc, the file of automatic memory. The measure asks whether it is the file of 3.2.1 and cannot be taught anything else: it is bound to
// the frozen questions. So on every later program it says MEMORY and nothing more. That one complaint is met by a wider comparison, the whole
// module on 3,000 random libraries (search-groups/memory-module.cjs): the same tool, the files that are shipped, not one difference.
const MEMORY = 'automatic memory was not compared, or decides differently', MEMORY_TOOL = 'dev-harness/search-groups/memory-module.cjs', MEMORY_FILES = ['06h9-semantic-policy.js', '06ha-semantic-retrieval.js', '06hc-memory-semantic.js'];
const MEMORY_BEFORE = 'fddac2c4804712f75088e9aa4d54976f5879d23fcac28fcdfd8d938b2256cc5c';   // 06hc of v3.2.1
const twoGroups = ([major, minor]) => major > 3 || major === 3 && minor >= 3;
// S2b: a green label alone cannot close the quality/performance release gate.
function sr2Accepted(value) {
  const finite = n => typeof n === 'number' && Number.isFinite(n);
  const fraction = n => finite(n) && n >= 0 && n <= 1;
  const warmP95AtMost = (samples, limitMs) => {
    if (!Array.isArray(samples) || samples.length < 20) return false;
    const sorted = [...samples];
    if (!sorted.every(n => finite(n) && n >= 0)) return false;
    sorted.sort((a, b) => a - b);
    return sorted[Math.ceil(sorted.length * .95) - 1] <= limitMs;
  };
  const q = value?.quality, p = value?.performance;
  return value?.schema === 1 && value?.kind === 'semantic-sr2-acceptance'
    && value.realModel === true
    && value.frozenBeforeEvaluation === true
    && /^[a-f0-9]{64}$/.test(value.fixtureSha256 || '')
    && Number.isInteger(q?.noAnswerCount) && q.noAnswerCount >= 40
    && ['chineseRecallAt5', 'zhEnRecallAt5', 'enZhRecallAt5', 'mrr', 'noAnswerFalsePositiveRate'].every(k => fraction(q[k]))
    && q.chineseRecallAt5 >= .90 && q.zhEnRecallAt5 >= .85 && q.enZhRecallAt5 >= .85
    && q.mrr >= .75 && q.noAnswerFalsePositiveRate <= .10 && q.completeCoverage === true
    && Number.isInteger(p?.fragments) && p.fragments >= 1000
    && warmP95AtMost(p.warmSamplesMs, 1100)
    && warmP95AtMost(p.warmQueryEncodeSamplesMs, 150)
    && p.warmQueryEncodeSamplesMs.length === p.warmSamplesMs.length
    && p.completeCoverage === true && p.includesSourceAndPrivacy === true
    && finite(p.coldReadyMs) && p.coldReadyMs >= 0
    && finite(p.indexBuildMs) && p.indexBuildMs >= 0
    && finite(p.prewarmMs) && p.prewarmMs >= 0
    && Array.isArray(value.rawEvidence) && value.rawEvidence.length >= 2;
}
// Confidentiality includes the reference carrier, not only the visible snippet.
// The evidence must cover real gateway/transport paths and durable key semantics.
// portableRestore: until 3.2 the two restore runs of semantic/sr6-privacy-qualification.cjs. Since 3.3 its run "vault" (the key under another protector and
// in another folder, a reference opened by a new process) together with data-backup-locks.e2e.js (the whole way through a backup with a password).
function sr6Accepted(value) {
  const checks = value?.checks;
  return value?.schema === 1 && value?.kind === 'semantic-sr6-acceptance'
    && value.realPrivacyGateway === true && value.syntheticDataOnly === true
    // User requirement supersedes the historical idle60 unload policy.
    && value.lifecyclePolicy === 'startup-resident-v1'
    && ['sameLengthPinDictionary', 'sameLengthNameDictionary', 'messageQuery',
      'sessionSearch', 'snapshotQuery', 'legacyInputOpaqueOutput',
      'providerReplay', 'compactionEgress', 'tamperDenied', 'crossSessionDenied',
      'cancelDenied', 'sourceRewriteDenied', 'workDataOff', 'freshProcess',
      'portableRestore', 'startupInitialization', 'idleResident', 'crossSessionWarm',
      'shutdownRelease', 'hardParentExit', 'disableRelease'].every(key => checks?.[key] === true)
    && Array.isArray(value.rawEvidence) && value.rawEvidence.length >= 3;
}
function sr8WaiverAccepted(receipt, version, serverSha256, candidate, readReceipt) {
  if (!candidate || version !== '3.1.0-rc.1' || receipt?.schema !== 1 || receipt.kind !== 'semantic-sr8-rc-waiver'
    || receipt.version !== version || receipt.gate !== 'SR8' || receipt.scope !== 'windows-x64-slim-and-full'
    || receipt.decision !== 'maintainer-accepted-scoped-regression' || receipt.skippedStatus !== 'not-run'
    || !serverSha256 || receipt.serverSha256 !== serverSha256 || receipt.source !== candidate.products
    || receipt.productTree !== candidate.productTree) return false;

  const packages = readReceipt(candidate.packageQualification);
  const regression = readReceipt(candidate.regression);
  const scope = readReceipt(receipt.baselineScope);
  if (packages?.version !== version || packages.candidateCommit !== receipt.source || packages.gitProductTree !== receipt.productTree
    || !Array.isArray(packages.packages) || packages.packages.length !== 2
    || regression?.candidateCommit !== receipt.source || regression.gitProductTree !== receipt.productTree
    || regression.scope?.baselineScopeSha256 !== receipt.baselineScope?.sha256
    || regression.e2e?.verifiedPass !== 649 || regression.p0m2?.verifiedPass !== 14
    || regression.unit?.replayedWithTemporaryFixtureRepair?.counts?.pass !== 6226
    || regression.unit.replayedWithTemporaryFixtureRepair.counts.fail !== 0) return false;

  const skippedE2e = Object.keys(scope?.e2e?.excluded || {});
  const skippedUnit = scope?.unit?.excludedNamedTests;
  return ['slim', 'full'].every(variant => {
    const matching = packages.packages.find(row => row?.variant === variant);
    return matching?.serverSha256 === serverSha256 && /^[a-f0-9]{64}$/.test(matching.sha256)
      && matching.sha256 === receipt.packages?.[variant];
  }) && skippedE2e.length === 11 && Array.isArray(skippedUnit) && skippedUnit.length === 25
    && Array.isArray(receipt.skipped?.e2e) && receipt.skipped.e2e.length === skippedE2e.length
    && skippedE2e.every((name, i) => name === receipt.skipped.e2e[i])
    && Array.isArray(receipt.skipped.unit) && receipt.skipped.unit.length === skippedUnit.length
    && skippedUnit.every((row, i) => typeof row?.file === 'string' && typeof row.name === 'string'
      && row.file === receipt.skipped.unit[i]?.file && row.name === receipt.skipped.unit[i]?.name);
}
// Each preview, and each final version, qualifies both archives independently of the RC1 waiver.
function packagesQualified(decision, candidate, readReceipt, kind) {
  const packages = readReceipt(candidate?.packageQualification);
  const regression = readReceipt(candidate?.regression);
  if (!decision || !candidate || !packages || !regression) return false;
  const digest = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
  return decision.kind === kind
    && packages?.applicationVersion === decision.version && packages.complete === true
    && packages.failures === 0 && packages.fullInstall?.mcpStdioPassed === true
    && packages.fullInstall.idempotent === true
    && packages.serverSha256 === decision.serverSha256 && regression?.serverSha256 === decision.serverSha256
    && /^[a-f0-9]{40}$/.test(candidate.products) && packages.sourceBaseRevision === candidate.products
    && regression.candidateCommit === candidate.products
    && ['unit', 'static', 'e2e', 'syntax'].every(key => Number.isInteger(regression[key]?.pass)
      && regression[key].pass > 0 && regression[key].fail === 0)
    && ['slim', 'full'].every(variant => {
      const row = packages.packages?.[variant];
      return row?.version === decision.version && digest(row.zipSha256)
        && row.zipSha256 === decision.packages?.[variant];
    }) && decision.packages.slim !== decision.packages.full;
}
function cleanRun(candidate, version, readReceipt) {
  const packages = readReceipt(candidate?.packageQualification), regression = readReceipt(candidate?.regression);
  return packages?.sourceDirty === false && regression?.version === version && regression.unit?.cancelled === 0;
}
// What an exception used to carry along: both packages, the whole regression run and the notes, all of this version and program.
function candidateErrors(data, { version, source, readReceipt, notes }) {
  const candidate = data.currentWork?.finalWindowsCandidate, packages = readReceipt(candidate?.packageQualification), errors = [];
  const decision = { kind: 'candidate', version, serverSha256: source?.sha256, packages: { slim: packages?.packages?.slim?.zipSha256, full: packages?.packages?.full?.zipSha256 } };
  if (!source || !packagesQualified(decision, candidate, readReceipt, 'candidate') || !cleanRun(candidate, version, readReceipt)) errors.push('packages or regression run of this version are missing, not clean or of another program');
  if (!notes(data.releaseNotes)) errors.push('release notes that name SR2, that it was missed and what replaced it are missing or changed');
  for (const id of ['SR1', 'SR7', 'SR8']) {
    const evidence = data.gates?.find(row => row.id === id)?.evidence || [], names = item => item && evidence.some(one => one?.path === item.path && one.sha256 === item.sha256);
    if (!names(candidate?.packageQualification) || id === 'SR8' && !names(candidate?.regression)) errors.push(id + ' does not point to this version');
  }
  return errors;
}
// The old result has to stay what it is. The new one is counted again from its single results.
function groupErrors(data, { root, source, verify, readReceipt }) {
  const rows = id => (data.gates || []).filter(row => row.id === id), [old, ...others] = rows('SR2'), [now, ...more] = rows(GROUPS), errors = [];
  if (!old || others.length || old.status !== 'failed' || old.replacedBy !== GROUPS || !SR2_FAILED.every(one => old.evidence?.some(item => item?.path === one.path && item.sha256 === one.sha256) && verify(one))) errors.push('SR2 was missed: its row has to stay failed, with the official results, and name ' + GROUPS);
  if (!now || more.length || now.status !== 'pass' || !Array.isArray(now.evidence) || !now.evidence.length || !now.evidence.every(verify)) return [...errors, GROUPS + ' is not accepted'];
  let used, productSha256; try { used = new Set(JSON.parse(fs.readFileSync(path.join(root, USED_QUESTIONS), 'utf8')).questions); productSha256 = source && measure.productDigest(...[source.path, 'ruyi-workbench/app/' + measure.PAGE_RULES].map(name => fs.readFileSync(path.join(root, name), 'utf8'))); } catch { return [...errors, GROUPS + ': the used questions or the program cannot be read']; }
  const read = item => { const value = readReceipt(item); return value && { path: item.path, sha256: item.sha256, value }; };
  const given = readReceipt(now.acceptance), onlyMemory = given?.passed === false && JSON.stringify(given.problems) === JSON.stringify([MEMORY]);
  let found = measure.accepted(onlyMemory ? { ...given, passed: true } : given, { read, productSha256, used });
  if (onlyMemory && JSON.stringify(found) === JSON.stringify([MEMORY])) found = memoryModuleErrors(root, readReceipt(now.memoryModule), given, productSha256, readReceipt);
  return [...errors, ...found.map(text => GROUPS + ': ' + text)];
}
// The rest of what the measure would have asked: its own comparison of the scorer without a difference, and totals that fit the single results.
function memoryModuleErrors(root, module, given, productSha256, readReceipt) {
  const own = name => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n')).digest('hex'), raw = name => given.rawEvidence.filter(item => path.posix.basename(item.path).startsWith(name)).map(readReceipt);
  const enough = value => value?.different === 0 && value.cases >= measure.LIMITS.memoryCases && value.decisions >= value.cases / 2;
  try {
    const [freeze] = raw('freeze.json'), [run] = raw('run.json'), scorer = raw('memory');
    if (scorer.length !== 1 || scorer[0].kind !== 'search-groups-memory' || !enough(scorer[0])) return [MEMORY];
    if (module?.kind !== 'search-groups-memory-module' || !enough(module) || module.before?.version !== 'v3.2.1' || module.before.files?.[MEMORY_FILES[2]] !== MEMORY_BEFORE
      || !productSha256 || module.now?.productSha256 !== productSha256 || module.toolSha256 !== own(MEMORY_TOOL) || !MEMORY_FILES.every(name => module.now?.files?.[name] === own('ruyi-workbench/app/src/' + name))) return [MEMORY + ' (the comparison of the whole module is missing, has a difference or is of other files)'];
    return JSON.stringify(given.counted.answers) === JSON.stringify(measure.countAnswers(freeze.questions, run)) ? [] : ['the totals in the receipt do not fit the single results'];
  } catch { return [MEMORY]; }
}
function check(root, { force = false } = {}) {
  const version = JSON.parse(fs.readFileSync(path.join(root, 'ruyi-workbench/package.json'), 'utf8')).version;
  const match = /^(\d+)\.(\d+)\./.exec(version);
  if (!match) throw Error('Invalid product version');
  if (!force && (+match[1] < 3 || (+match[1] === 3 && +match[2] < 1))) return { applicable: false, version };
  const data = JSON.parse(fs.readFileSync(path.join(root, manifest), 'utf8'));
  const errors = [], hashes = new Map(), groups = twoGroups([+match[1], +match[2]]);
  function verify(item) {
    if (!item || typeof item.path !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256 || '')) return false;
    const parts = item.path.split('/');
    if (parts.some(p => !p || p === '.' || p === '..' || /[\\:]/.test(p))) return false;
    const file = path.join(root, ...parts);
    try {
      if (!hashes.has(file)) hashes.set(file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
      return hashes.get(file) === item.sha256;
    } catch { return false; }
  }
  function readReceipt(item) {
    if (verify(item)) {
      try { return JSON.parse(fs.readFileSync(path.join(root, item.path), 'utf8')); } catch { return null; }
    }
    return null;
  }
  const notesNameTheLimit = item => item?.path === `docs/release-notes/v${version}.md` && verify(item)
    && /SR2/.test(fs.readFileSync(path.join(root, item.path), 'utf8'));
  if (data.schema !== 1 || data.release !== '3.1' || data.status !== 'pass') errors.push('semantic release scope is not accepted');
  const serverPath = 'ruyi-workbench/app/server.js';
  const bindings = data.bindings;
  const source = Array.isArray(bindings) ? bindings.find(item => item?.path === serverPath) : null;
  let acceptedExceptions = [];
  // Every preview requires its own versioned decision, regression and both ZIPs.
  // Preview 3 already identifies internal installations and cannot use this exception.
  const preview = version === '3.1.0-preview.1' || version === '3.1.0-preview.2' || version === '3.1.0-preview.4';
  // The maintainer agreed on 2026-12-23 that 3.1.0 itself may ship although the session search misses its target (SR2),
  // if the release notes say so. Nothing else: no other final version, no other failed gate. It needs a decision of its
  // own with both ZIPs and the notes; the decision of a candidate never carries over.
  // 3.2.0 follows from the plan that was approved on the same day, not from a word of its own: the search is changed in
  // 3.3 only (155, section 7 row 2), and 3.2 comes before it. It meets the same conditions, 3.3 has to pass.
  // 3.2.1 only repairs 3.2.0 and leaves the search as it is; same basis, same conditions, a decision and evidence of its own.
  const final = version === '3.1.0' || version === '3.2.0' || version === '3.2.1';
  if (groups) {
    if (data.releaseException) errors.push('there is no exception from 3.3.0 on');
    // SR2 for itself: "SR2-groups" holds the same three characters and says nothing about the old measure.
    const notes = item => { if (!notesNameTheLimit(item)) return false; const text = fs.readFileSync(path.join(root, item.path), 'utf8'); return /SR2(?![\w-])/.test(text) && /SR2-groups/.test(text); };
    errors.push(...candidateErrors(data, { version, source: verify(source) ? source : null, readReceipt, notes }), ...groupErrors(data, { root, source: verify(source) ? source : null, verify, readReceipt }));
  } else if (data.releaseException) {
    const receipt = readReceipt(data.releaseException);
    const scopeMatches = preview ? receipt?.kind === 'semantic-preview-release-exception'
      : final ? receipt?.kind === 'semantic-final-release-exception'
      : /^3\.1\.0-rc\.[1-9]\d*$/.test(version) && receipt?.kind === 'semantic-rc-release-exception';
    if (scopeMatches && receipt.schema === 1 && receipt.version === version
      && receipt.scope === 'windows-x64-slim-and-full'
      && receipt.decision === 'maintainer-accepted-known-limitations'
      && Array.isArray(receipt.gates) && receipt.gates.length === 2 && receipt.gates.includes('SR2') && receipt.gates.includes('SR5')
      && verify(source) && receipt.serverSha256 === source.sha256) {
      acceptedExceptions = final ? ['SR2'] : receipt.gates;
    } else errors.push('semantic release exception is invalid for this candidate');
    if (final && !notesNameTheLimit(receipt?.releaseNotes)) errors.push('release notes that name the known limit are missing or changed');
    if (final && !cleanRun(data.currentWork?.finalWindowsCandidate, version, readReceipt)) errors.push('final package or regression run is dirty, cancelled or of another version');
    if ((preview || final) && !packagesQualified(receipt, data.currentWork?.finalWindowsCandidate, readReceipt, preview ? 'semantic-preview-release-exception' : 'semantic-final-release-exception'))
      errors.push('SR8 preview or final package or regression evidence is missing or changed');
  }
  const waivedGates = [];
  for (const id of groups ? required.filter(id => id !== 'SR2') : required) {
    const rows = (data.gates || []).filter(row => row.id === id);
    const exception = rows[0]?.status === 'failed' && acceptedExceptions.includes(id);
    const waiver = id === 'SR8' && rows[0]?.status === 'waived' && verify(source)
      && sr8WaiverAccepted(readReceipt(rows[0].waiver), version, source.sha256, data.currentWork?.finalWindowsCandidate, readReceipt);
    if (rows.length !== 1 || (!exception && !waiver && rows[0].status !== 'pass')) { errors.push(id + ' is not accepted'); continue; }
    if (waiver) waivedGates.push(id);
    if (!Array.isArray(rows[0].evidence) || !rows[0].evidence.length || !rows[0].evidence.every(verify)) errors.push(id + ' evidence is missing or changed');
    if (!exception && (id === 'SR2' || id === 'SR6')) {
      const receipt = readReceipt(rows[0].acceptance);
      const accepted = id === 'SR2' ? sr2Accepted(receipt) : sr6Accepted(receipt);
      if (!accepted || !receipt.rawEvidence.every(verify)) errors.push(id + ' ' + (id === 'SR2' ? 'quantitative quality/performance' : 'reference confidentiality/lifecycle') + ' acceptance is missing or failed');
    }
  }
  if (!Array.isArray(bindings) || !bindings.length || !bindings.every(verify)
    || !bindings.some(item => item.path === serverPath)
    || !bindings.some(item => item.path === 'ruyi-workbench/semantic-runtime/gemma2-profile-validation.cjs')
    || !bindings.some(item => item.path === 'ruyi-workbench/semantic-runtime/gemma2-provider.cjs')) errors.push('final source/model bindings are missing or changed');
  if (errors.length) throw Error('3.1 semantic release gates: ' + errors.join('; '));
  return { applicable: true, version, passed: true, ...(groups ? { replacedGates: ['SR2: failed, replaced by ' + GROUPS] } : {}), ...(acceptedExceptions.length ? { acceptedExceptions } : {}), ...(waivedGates.length ? { waivedGates } : {}) };
}
if (require.main === module) {
  try { console.log(JSON.stringify(check(path.resolve(__dirname, '../..'), { force: process.argv.includes('--require-pass') }))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { check, sr2Accepted, sr6Accepted, SR2_FAILED };
