'use strict';
// Binds the evidence of 3.3.0 to release-gates.json. There is NO exception and no decision file from 3.3.0 on (semantic-release-gates.cjs):
// SR2 stays failed and names SR2-groups, the new row carries the receipt of the new measure. It takes the place of "prepare-evidence.cjs gates",
// which asks for a signed exception. The name is kept from decision321.cjs.
//   node decision330.cjs <commit P> <evidence stage folder> <acceptance*.json of the search inside the repo> [date YYYYMMDD]
// MUST BE TRUE BEFORE IT RUNS:
//  - C:/ry/w33 is at P (or only documents and evidence on top), version 3.3.0, nothing in ruyi-workbench/ changed.
//  - prepare-evidence.cjs collect wrote the stage folder for P.
//  - fill330.py has run: the notes in docs/release-notes are final. Any later change of them needs this step again (restore release-gates.json first).
//  - the search receipt and every raw file that it names lie inside the repository (not material.json: it holds the questions).
const DATE = ''; // YYYYMMDD
const fs = require('fs'), path = require('path'), cp = require('child_process'), crypto = require('crypto'), assert = require('assert/strict');
const [commit, stage, receiptFile, given] = process.argv.slice(2), day = given || DATE;
assert.match(day, /^\d{8}$/, 'set DATE');
const REPO = (process.env.RY_ROOT || 'C:/ry') + '/w33', BASE = 'docs/optimization-plan/evidence/semantic-retrieval-20261116', MANIFEST = BASE + '/release-gates.json';
const sha = b => crypto.createHash('sha256').update(b).digest('hex'), json = v => JSON.stringify(v, null, 2) + '\n';
const git = (...a) => cp.execFileSync('git', a, { cwd: REPO, encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 28, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
const read = f => fs.readFileSync(path.join(REPO, f));
const P = git('rev-parse', '--verify', commit + '^{commit}').trim(), productTree = git('rev-parse', P + ':ruyi-workbench').trim();
const version = JSON.parse(read('ruyi-workbench/package.json')).version; assert.equal(version, '3.3.0');
assert.equal(git('rev-parse', 'HEAD:ruyi-workbench').trim(), productTree, 'HEAD holds another product tree than P');
assert.equal(git('status', '--porcelain', '--untracked-files=all', '--', 'ruyi-workbench').trim(), '', 'ruyi-workbench/ has uncommitted changes');
const serverSha256 = sha(read('ruyi-workbench/app/server.js'));
const names = ['package-qualification', 'slim-smoke', 'full-smoke', 'regression'];
const value = Object.fromEntries(names.map(n => [n, JSON.parse(fs.readFileSync(path.join(stage, n + '.json'), 'utf8'))]));
const pkg = value['package-qualification'];
assert.equal(pkg.serverSha256, serverSha256); assert.equal(value.regression.candidateCommit, P); assert.equal(pkg.sourceBaseRevision, P);
const inside = f => { const rel = path.relative(REPO, path.resolve(REPO, f)).split(path.sep).join('/'); assert.ok(!rel.startsWith('..') && !path.isAbsolute(rel), f + ' is outside the repository'); return { path: rel, sha256: sha(read(rel)) }; };
const receipt = inside(receiptFile), acceptance = JSON.parse(read(receipt.path));
assert.ok(acceptance.kind === 'semantic-sr2-groups-acceptance' && acceptance.passed === true, 'the search receipt did not pass');
for (const item of acceptance.rawEvidence) assert.equal(sha(read(item.path)), item.sha256, item.path);
const notes = inside('docs/release-notes/v3.3.0.md'), text = read(notes.path).toString('utf8');
assert.ok(/SR2-groups/.test(text) && !/@@|\[SEARCH FIGURES\]|\[REMOVAL/.test(text), 'the notes are not final');
const data = JSON.parse(read(MANIFEST)), work = data.currentWork, old = work.finalWindowsCandidate;
assert.equal(old.version, '3.2.1', 'release-gates.json is not as 3.2.1 left it');
const folder = BASE + '/v330-windows-' + day; fs.mkdirSync(path.join(REPO, folder));
const ref = Object.fromEntries(names.map(n => { const bytes = fs.readFileSync(path.join(stage, n + '.json')); fs.writeFileSync(path.join(REPO, folder, n + '.json'), bytes, { flag: 'wx' }); return [n, { path: folder + '/' + n + '.json', sha256: sha(bytes) }]; }));
const packages = { full: pkg.packages.full.zipSha256, slim: pkg.packages.slim.zipSha256 }, smokes = [ref['full-smoke'], ref['slim-smoke']];
work['321WindowsCandidate'] = { ...old, releaseException: data.releaseException };
work.finalWindowsCandidate = { version, products: P, productTree, packageQualification: ref['package-qualification'], regression: ref.regression, sr1: 'pass', sr7: 'pass', sr8: 'pass', smokes };
delete data.releaseException; data.releaseNotes = notes;
for (const gate of data.gates) if (['SR1', 'SR7', 'SR8'].includes(gate.id)) {
  gate.status = 'pass'; gate.evidence = [ref['package-qualification'], ...smokes, ...(gate.id === 'SR8' ? [ref.regression] : [])];
  gate.currentCandidate = { version, products: P, productTree, serverSha256, packages };
}
const sr2 = data.gates.find(g => g.id === 'SR2'); assert.equal(sr2.status, 'failed'); sr2.replacedBy = 'SR2-groups';
// The gate asks for the two official results of SR2 in the evidence of its row. The row names the second acceptance file only as its
// "acceptance" (tried out on 25 December 2026: the gate refused). Same file, same checksum: nothing about the result changes.
for (const one of require(path.join(REPO, 'dev-harness/lib/semantic-release-gates.cjs')).SR2_FAILED) if (!sr2.evidence.some(e => e.path === one.path && e.sha256 === one.sha256)) {
  assert.ok(sr2.acceptance?.path === one.path && sr2.acceptance.sha256 === one.sha256 && sha(read(one.path)) === one.sha256, 'SR2 does not name its official result ' + one.path);
  sr2.evidence.push({ ...one });
}
assert.ok(!data.gates.some(g => g.id === 'SR2-groups'), 'the row is there already');
data.gates.splice(data.gates.indexOf(sr2) + 1, 0, { id: 'SR2-groups', name: 'Conversation search in two groups (document 153, the new measure)', status: 'pass',
  evidence: [...acceptance.rawEvidence.map(({ path: p, sha256 }) => ({ path: p, sha256 })), receipt], acceptance: receipt,
  notes: 'Replaces SR2, which was missed and stays failed. No exception from 3.3.0 on.' });
const listed = git('ls-files', '-z', '--', 'ruyi-workbench').split('\0').filter(f => f && fs.existsSync(path.join(REPO, f))), known = new Set(listed);
data.bindings = [...new Set([...data.bindings.map(b => b.path).filter(p => known.has(p)), ...listed])].map(p => ({ path: p, sha256: sha(read(p)) }));
data.currentStatus = data.implementationStatus = 'WINDOWS_X64_3_3_0_ACCEPTED';
data.updatedAt = new Date().toISOString();
fs.writeFileSync(path.join(REPO, MANIFEST), json(data));
console.log('bound', data.bindings.length, 'files; now run: node dev-harness/lib/semantic-release-gates.cjs in', REPO);
