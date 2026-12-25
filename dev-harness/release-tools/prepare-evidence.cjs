'use strict';
// Turns the raw results of a finished package acceptance, two package smokes and a regression run into the
// evidence folder of a release, and rebinds docs/.../release-gates.json to it. Never signs anything: the decision
// file is written as a draft, and `gates` refuses to run until a maintainer has filled it in.
//
//   node prepare-evidence.cjs collect --repo R --commit P --qa DIR --full-smoke F --slim-smoke F --reg DIR --out DIR
//   node prepare-evidence.cjs gates   --repo R --commit P --stage DIR --folder rcNN-windows-YYYYMMDD [--trial]
//
// --qa    output folder of dev-harness/release-package-acceptance.js (validation.json inside)
// --*-smoke  summary.json of dev-harness/bench/sr6-packaged-load.cjs <extracted package> <new dir> --smoke
// --reg   folder with syntax.log (stdout of syntax-gate.js), unit.log (dev-harness/last-unit-run.log),
//         results.log (dev-harness/last-run.log) and full.log (stdout of run-all.js), all from one run at commit P
// --trial for a dirty, uncommitted tree: binds the working files and marks nothing as clean. Not for a release.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), crypto = require('node:crypto');
const assert = require('node:assert/strict');
const EVIDENCE = 'docs/optimization-plan/evidence/semantic-retrieval-20261116', MANIFEST = EVIDENCE + '/release-gates.json';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';

const [mode, ...rest] = process.argv.slice(2), opt = {};
for (let i = 0; i < rest.length; i++) {
  assert.match(rest[i], /^--[a-z-]+$/, 'Unexpected argument ' + rest[i]);
  opt[rest[i].slice(2)] = rest[i] === '--trial' ? true : rest[++i];
}
const root = path.resolve(opt.repo || '');
assert.ok(!/\\Claude Code\\/i.test(root + '\\') && fs.existsSync(path.join(root, MANIFEST)), 'Give --repo of the release tree');
const git = (...args) => cp.execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 28, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
const read = file => fs.readFileSync(path.join(root, file));
const parse = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const commit = git('rev-parse', '--verify', opt.commit + '^{commit}').trim();
const version = JSON.parse(read('ruyi-workbench/package.json')).version;
const productTree = git('rev-parse', commit + ':ruyi-workbench').trim();
const serverSha256 = sha(read('ruyi-workbench/app/server.js'));
if (!opt.trial) {
  assert.equal(git('rev-parse', 'HEAD:ruyi-workbench').trim(), productTree, 'HEAD holds another product tree than --commit');
  assert.equal(git('status', '--porcelain', '--untracked-files=all', '--', 'ruyi-workbench').trim(), '', 'ruyi-workbench/ has uncommitted changes');
}

function collect() {
  const v = parse(path.join(opt.qa, 'validation.json'));
  assert.ok(v.schema === 1 && v.platform === 'win32' && v.complete === true && v.failures === 0, 'Acceptance did not complete');
  assert.equal(v.applicationVersion, version, 'Acceptance ran on another version');
  assert.equal(v.previewServerHash, serverSha256, 'Acceptance ran on another server.js');
  assert.equal(v.sourceBaseRevision, commit, 'Acceptance ran on another commit');
  if (!opt.trial) assert.equal(v.sourceDirty, false, 'Acceptance ran on a dirty tree');
  assert.ok(v.checks.every(row => row.passed === true || row.label === 'waiting-for-browser-journey-barrier'), 'A check did not pass');
  assert.ok(v.fullInstall?.mcpStdioPassed && v.fullInstall.idempotent && v.fullInstall.isolated, 'Full installation is not qualified');
  const smokes = {};
  for (const variant of ['slim', 'full']) {
    const row = v.packages[variant];
    delete row.root;
    const browser = parse(path.join(opt.qa, variant + '-journeys/mixed-input-validation/browser-input-validation.json'));
    assert.ok(browser.complete === true && browser.failures.length === 0 && browser.sourceHash === serverSha256, variant + ' browser privacy run');
    Object.assign(row, { privacyChecks: browser.checkCount, privacyDomSends: browser.domSends, providerRequests: browser.providerRequests });
    const smoke = parse(opt[variant + '-smoke']);
    delete smoke.originals; // local executable paths
    assert.equal(smoke.serverSha256, serverSha256, variant + ' smoke ran on another server.js');
    assert.ok(smoke.serviceExit.code === 0 && !smoke.remainingOriginalIdentities.length && !smoke.remainingResidentHomes.length
      && smoke.stats.every(s => s.requests > 0 && s.completeWithPhysicalQuery === s.requests), variant + ' smoke incomplete');
    smokes[variant] = smoke;
  }
  assert.notEqual(v.packages.slim.zipSha256, v.packages.full.zipSha256);
  v.serverSha256 = v.previewServerHash; delete v.previewServerHash;
  const browserScript = 'dev-harness/privacy-31/browser-input-validation.js';
  v.privacyBrowserValidation = { path: browserScript, sha256: sha(read(browserScript)) };

  const out = { 'package-qualification.json': v, 'slim-smoke.json': smokes.slim, 'full-smoke.json': smokes.full };
  if (opt.reg) out['regression.json'] = regression();
  out['known-limitations.draft.json'] = {
    schema: 1, kind: /^\d+\.\d+\.\d+$/.test(version) ? 'semantic-final-release-exception' : 'semantic-rc-release-exception', version, date: '', scope: 'windows-x64-slim-and-full',
    decision: 'PENDING: only the maintainer may write maintainer-accepted-known-limitations here', gates: ['SR2', 'SR5'], serverSha256,
    packages: { full: v.packages.full.zipSha256, slim: v.packages.slim.zipSha256 },
    basis: 'To be written by the maintainer.', knownLimitations: 'Copy from the previous release and check every number.',
  };
  fs.mkdirSync(opt.out); // a new folder every time
  for (const [name, value] of Object.entries(out)) {
    const body = json(value);
    assert.ok(!/[a-z]:\\\\|"(?:root|originals|commandLine|image)"\s*:/i.test(body), name + ' still holds a local path');
    fs.writeFileSync(path.join(opt.out, name), body, { flag: 'wx' });
    console.log(sha(body) + '  ' + name);
  }
}

function regression() {
  const log = name => fs.readFileSync(path.join(opt.reg, name), 'utf8');
  const files = ['syntax.log', 'unit.log', 'results.log', 'full.log'].filter(f => fs.existsSync(path.join(opt.reg, f)));
  assert.equal(files.length, 4, 'Need syntax.log, unit.log, results.log and full.log');
  const syntax = /# syntax-gate: (\d+) files checked, 0 failed/.exec(log('syntax.log'));
  assert.ok(syntax, 'syntax gate failed');
  const unit = Object.fromEntries([...log('unit.log').matchAll(/^(?:ℹ|#) (tests|suites|pass|fail|cancelled|skipped|todo) (\d+)\s*$/gm)].map(m => [m[1], +m[2]]));
  assert.ok(unit.pass > 0 && unit.fail === 0 && unit.cancelled === 0, 'unit run has failures');
  const skip = [...read('dev-harness/run-all.js').toString('utf8').split('const SKIP = new Set([')[1].split(']);')[0].matchAll(/^\s*'([^']+\.e2e\.js)'/gm)].map(m => m[1]);
  const required = fs.readdirSync(path.join(root, 'dev-harness')).filter(f => f.endsWith('.e2e.js') && !skip.includes(f)).sort();
  const rows = log('results.log').split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(l => l.split('\t'));
  assert.deepEqual(rows.map(r => r[2]).sort(), required, 'results.log does not list exactly the default suites');
  for (const [result, , name] of rows) assert.ok(['PASS', 'FLAKY_PASS', 'UNEXPECTED_PASS'].includes(result), name + ' failed');
  const suites = isStatic => { const list = required.filter(f => f.endsWith('.static.e2e.js') === isStatic); return { pass: list.length, fail: 0, suites: list }; };
  const logs = Object.fromEntries(files.map(f => [f, sha(fs.readFileSync(path.join(opt.reg, f)))]));
  // Logs taken from GitHub by ci-reg.cjs say which run they are from.
  const origin = path.join(opt.reg, 'source.json'), source = fs.existsSync(origin) ? parse(origin) : null;
  if (source) assert.equal(source.commit, commit, 'The regression ran on another commit');
  return { schema: 1, version, candidateCommit: commit, productTree, serverSha256, unit, static: suites(true), e2e: suites(false),
    syntax: { pass: +syntax[1], fail: 0 }, passedOnRetry: rows.filter(r => r[0] === 'FLAKY_PASS').map(r => r[2]), liveSkipped: skip,
    logDigests: Object.values(logs), logs,
    ...(source ? { host: source } : {}),
    scope: (source ? 'Windows x64, ' + source.host + ' (2 processors), in eight parallel jobs. ' : 'Windows x64. ') + 'Full unit suite, syntax checks, default regression with isolated fixture homes. Built-in live probes excluded. No clean VM or paid provider calls.' };
}

function gates() {
  assert.match(opt.folder || '', /^[a-z0-9]+-windows-\d{8}$/, 'Name the folder like rc14-windows-20261223 or v310-windows-20261224');
  const folder = EVIDENCE + '/' + opt.folder, stage = name => path.join(opt.stage, name + '.json');
  const names = ['package-qualification', 'slim-smoke', 'full-smoke', 'regression', 'known-limitations'];
  const value = Object.fromEntries(names.map(n => [n, parse(stage(n))]));
  const decision = value['known-limitations'], pkg = value['package-qualification'];
  assert.equal(decision.decision, 'maintainer-accepted-known-limitations', 'The decision file is not signed by the maintainer');
  assert.ok(decision.version === version && decision.serverSha256 === serverSha256, 'The decision names another build');
  if (decision.kind === 'semantic-final-release-exception') {
    // The accepted limit has to stand in the notes that people read. Bind their final text.
    const notes = 'docs/release-notes/v' + version + '.md';
    assert.match(read(notes).toString('utf8'), /SR2/, notes + ' does not name the known limit SR2');
    decision.releaseNotes = { path: notes, sha256: sha(read(notes)) };
    fs.writeFileSync(stage('known-limitations'), json(decision));
  }
  for (const variant of ['slim', 'full']) assert.equal(decision.packages[variant], pkg.packages[variant].zipSha256, 'The decision names another ' + variant + ' ZIP');
  const data = JSON.parse(read(MANIFEST)), work = data.currentWork, old = work.finalWindowsCandidate;
  assert.notEqual(old.version, version, version + ' is already the current candidate');

  fs.mkdirSync(path.join(root, folder));
  const ref = Object.fromEntries(names.map(n => {
    const bytes = fs.readFileSync(stage(n)); fs.writeFileSync(path.join(root, folder, n + '.json'), bytes, { flag: 'wx' });
    return [n, { path: folder + '/' + n + '.json', sha256: sha(bytes) }];
  }));
  const packages = { full: pkg.packages.full.zipSha256, slim: pkg.packages.slim.zipSha256 }, smokes = [ref['full-smoke'], ref['slim-smoke']];
  work[old.version.replace(/^3\.1\.0-/, '').replace(/[^a-z0-9]/gi, '') + 'WindowsCandidate'] = { ...old, releaseException: data.releaseException };
  work.finalWindowsCandidate = { version, products: commit, productTree, packageQualification: ref['package-qualification'],
    regression: ref.regression, sr1: 'pass', sr7: 'pass', sr8: 'pass', smokes };
  data.releaseException = ref['known-limitations'];
  for (const gate of data.gates) {
    if (['SR1', 'SR7', 'SR8'].includes(gate.id)) {
      gate.status = 'pass';
      gate.evidence = [ref['package-qualification'], ...smokes, ...(gate.id === 'SR8' ? [ref.regression] : [])];
      gate.currentCandidate = { version, products: commit, productTree, serverSha256, packages };
    }
    if (['SR2', 'SR5'].includes(gate.id)) gate.evidence.push(ref['known-limitations']);
  }
  const listed = git('ls-files', '-z', ...(opt.trial ? ['--cached', '--others', '--exclude-standard'] : []), '--', 'ruyi-workbench').split('\0').filter(f => f && fs.existsSync(path.join(root, f)));
  const known = new Set(listed), order = data.bindings.map(b => b.path).filter(p => known.has(p));
  data.bindings = [...new Set([...order, ...listed])].map(p => ({ path: p, sha256: sha(read(p)) }));
  data.currentStatus = data.implementationStatus = 'WINDOWS_X64_' + version.replace(/^3\.1\.0-?/, '').replace(/[^a-z0-9]/gi, '').toUpperCase() + '_ACCEPTED_WITH_RECORDED_EXCEPTIONS';
  if (/^\d+\.\d+\.\d+$/.test(version)) data.currentStatus = data.implementationStatus = 'WINDOWS_X64_' + version.replace(/\./g, '_') + '_ACCEPTED_WITH_RECORDED_EXCEPTIONS';
  data.updatedAt = new Date().toISOString();
  fs.writeFileSync(path.join(root, MANIFEST), json(data));
  console.log(`bound ${data.bindings.length} files to ${version} (${commit.slice(0, 9)}); now run: node dev-harness/lib/semantic-release-gates.cjs`);
}

if (mode === 'collect') collect();
else if (mode === 'gates') gates();
else { console.error('Use collect or gates; see the header.'); process.exitCode = 2; }
