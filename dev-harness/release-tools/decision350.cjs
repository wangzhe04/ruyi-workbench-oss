'use strict';
// Binds the evidence of 3.5.0 to release-gates.json. No exception (there is none from 3.4.0 on): SR2 stays failed and names SR2-groups; the row SR2-groups
// carries the test of 3.3.0, repeated on the package of 3.5.0 by search350.ps1 (each of the 700 has to give the same result), the list of the search files that changed, and the comparison of
// the whole module of automatic memory. The gate of 3.4.0 already knows that last one.
//   node decision350.cjs <commit P> <evidence stage folder> <date YYYYMMDD> [--trial <repo>]
// MUST BE TRUE BEFORE IT RUNS:
//  - C:/ry/w35 is at P (or only documents, evidence and dev-harness on top), version 3.5.0, nothing in ruyi-workbench/ changed.
//  - prepare-evidence.cjs collect wrote the stage folder for P. search350.ps1 ended with SEARCH DONE.
//  - fill350.py has run: the notes in docs/release-notes are final. Any later change of them needs this step again (see STEPS-3.5.0.md, step 8).
const fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto'), assert = require('assert/strict');
const [commit, stage, day, trial, trialRepo] = process.argv.slice(2);
assert.match(day || '', /^\d{8}$/, 'the date is YYYYMMDD');
const REPO = trial === '--trial' ? path.resolve(trialRepo) : (process.env.RY_ROOT || 'C:/ry') + '/w35', BASE = 'docs/optimization-plan/evidence/semantic-retrieval-20261116', MANIFEST = BASE + '/release-gates.json';
const sha = b => crypto.createHash('sha256').update(b).digest('hex'), json = v => JSON.stringify(v, null, 2) + '\n';
const git = (...a) => cp.execFileSync('git', a, { cwd: REPO, encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 28, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
const read = f => fs.readFileSync(path.join(REPO, f));
const P = git('rev-parse', '--verify', commit + '^{commit}').trim(), productTree = git('rev-parse', P + ':ruyi-workbench').trim();
const version = JSON.parse(read('ruyi-workbench/package.json')).version; assert.equal(version, '3.5.0');
assert.equal(git('rev-parse', 'HEAD:ruyi-workbench').trim(), productTree, 'HEAD holds another product tree than P');
assert.equal(git('status', '--porcelain', '--untracked-files=all', '--', 'ruyi-workbench').trim(), '', 'ruyi-workbench/ has uncommitted changes');
const serverSha256 = sha(read('ruyi-workbench/app/server.js'));
const names = ['package-qualification', 'slim-smoke', 'full-smoke', 'regression'];
const value = Object.fromEntries(names.map(n => [n, JSON.parse(fs.readFileSync(path.join(stage, n + '.json'), 'utf8'))]));
const pkg = value['package-qualification'];
assert.equal(pkg.serverSha256, serverSha256); assert.equal(value.regression.candidateCommit, P); assert.equal(pkg.sourceBaseRevision, P);
const inside = f => { const rel = path.relative(REPO, path.resolve(REPO, f)).split(path.sep).join('/'); assert.ok(!rel.startsWith('..') && !path.isAbsolute(rel), f + ' is outside the repository'); return { path: rel, sha256: sha(read(rel)) }; };
const measure = require(path.join(REPO, 'dev-harness/lib/search-groups-measure.cjs')), MEMORY = 'automatic memory was not compared, or decides differently';
const digest = measure.productDigest(...['server.js', measure.PAGE_RULES].map(f => read('ruyi-workbench/app/' + f).toString('utf8'))), search = BASE + '/v330-search-groups-20261226-second', later = name => search + '/' + measure.laterName(name, digest);
const receipt = inside(later('acceptance')), acceptance = JSON.parse(read(receipt.path)), memoryModule = inside(later('memory-module'));
assert.ok(acceptance.kind === 'semantic-sr2-groups-acceptance' && acceptance.productSha256 === digest, 'the search receipt is of another program');
assert.ok(acceptance.passed === true || JSON.stringify(acceptance.problems) === JSON.stringify([MEMORY]), 'the search receipt has problems: ' + acceptance.problems);
assert.ok(JSON.parse(read(memoryModule.path)).different === 0, 'automatic memory decides differently');
for (const item of acceptance.rawEvidence) assert.equal(sha(read(item.path)), item.sha256, item.path);
const notes = inside('docs/release-notes/v3.5.0.md'), text = read(notes.path).toString('utf8');
assert.ok(/SR2(?![\w-])/.test(text) && /SR2-groups/.test(text) && !/@@|\[DATE\]/.test(text), 'the notes are not final');
const data = JSON.parse(read(MANIFEST)), work = data.currentWork, old = work.finalWindowsCandidate;
assert.equal(old.version, '3.4.0', 'release-gates.json is not as 3.4.0 left it');
const folder = BASE + '/v350-windows-' + day; fs.mkdirSync(path.join(REPO, folder));
cp.execFileSync(process.execPath, [path.join(__dirname, 'same-search350.cjs'), REPO, P, path.join(REPO, folder, 'search-files.json')], { stdio: 'ignore' });   // names the files of the search that are other ones than in 3.3.0
const ref = Object.fromEntries(names.map(n => { const bytes = fs.readFileSync(path.join(stage, n + '.json')); fs.writeFileSync(path.join(REPO, folder, n + '.json'), bytes, { flag: 'wx' }); return [n, { path: folder + '/' + n + '.json', sha256: sha(bytes) }]; }));
const packages = { full: pkg.packages.full.zipSha256, slim: pkg.packages.slim.zipSha256 }, smokes = [ref['full-smoke'], ref['slim-smoke']];
work['340WindowsCandidate'] = { ...old, releaseNotes: data.releaseNotes, searchAcceptance: data.gates.find(g => g.id === 'SR2-groups').acceptance };
work.finalWindowsCandidate = { version, products: P, productTree, packageQualification: ref['package-qualification'], regression: ref.regression, sr1: 'pass', sr7: 'pass', sr8: 'pass', smokes };
assert.ok(!data.releaseException); data.releaseNotes = notes;
for (const gate of data.gates) if (['SR1', 'SR7', 'SR8'].includes(gate.id)) {
  gate.status = 'pass'; gate.evidence = [ref['package-qualification'], ...smokes, ...(gate.id === 'SR8' ? [ref.regression] : [])];
  gate.currentCandidate = { version, products: P, productTree, serverSha256, packages };
}
const sr2 = data.gates.find(g => g.id === 'SR2'), groups = data.gates.find(g => g.id === 'SR2-groups'); assert.ok(sr2.status === 'failed' && sr2.replacedBy === 'SR2-groups' && groups?.status === 'pass');
Object.assign(groups, { evidence: [...acceptance.rawEvidence.map(({ path: p, sha256 }) => ({ path: p, sha256 })), receipt, memoryModule, inside(folder + '/search-files.json')], acceptance: receipt, memoryModule,
  notes: 'Replaces SR2, which was missed and stays failed. Files of the search have changed since the test (search-files.json names them); the sealed questions of 3.3.0 were therefore asked once more on the package of 3.5.0, with the same result each. 06hc has changed: automatic memory was compared as a whole module (memory-module.cjs). No exception.' });
const listed = git('ls-files', '-z', '--', 'ruyi-workbench').split('\0').filter(f => f && fs.existsSync(path.join(REPO, f))), known = new Set(listed);
data.bindings = [...new Set([...data.bindings.map(b => b.path).filter(p => known.has(p)), ...listed])].map(p => ({ path: p, sha256: sha(read(p)) }));
data.currentStatus = data.implementationStatus = 'WINDOWS_X64_3_5_0_ACCEPTED';
data.updatedAt = new Date().toISOString();
fs.writeFileSync(path.join(REPO, MANIFEST), json(data));
console.log('bound', data.bindings.length, 'files; now run: node dev-harness/lib/semantic-release-gates.cjs in', REPO);
