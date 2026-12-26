'use strict';
// The release gate from 3.3.0 on. The old SR2 stays recorded as missed; its successor SR2-groups is counted again from its single
// results; packages, regression and notes are always asked for. Every case below is a way to a green gate that must stay red.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { check, SR2_FAILED } = require('../lib/semantic-release-gates.cjs'), measure = require('../lib/search-groups-measure.cjs');
const REPO = path.resolve(__dirname, '../..'), EVIDENCE = 'docs/optimization-plan/evidence/semantic-retrieval-20261116/', SERVER = 'ruyi-workbench/app/server.js';
const PAGE = "'use strict';\nexport function searchSections() {}\n", PAGE_FILE = 'ruyi-workbench/app/' + measure.PAGE_RULES, LOCK = 'a'.repeat(64), PUBLISHED = '40f0063f07cd4a2e98e7f5ff3182def84421be7c896f6a685fbbd37d6b357b93';   // server.js of 3.2.1
// The row as the repository holds it, not one made up here: binding a release adds only the name of its successor.
const REAL_SR2 = JSON.parse(fs.readFileSync(path.join(REPO, EVIDENCE + 'release-gates.json'), 'utf8')).gates.find(gate => gate.id === 'SR2');
const sha = value => crypto.createHash('sha256').update(value).digest('hex'), serverText = version => "'use strict';\nconst VERSION = '" + version + "';\nrun();\n";

function sample(version) {
  const program = { productSha256: measure.productDigest(serverText(version), PAGE), serverSha256: sha(serverText(version)), modelLockSha256: LOCK }, questions = [], rows = [];
  const add = (id, kind, direction, rank, related) => { questions.push({ id, text: sha('text ' + id), kind, ...(direction ? { direction } : {}) }); rows.push({ id, rank, related, words: 0, state: 'ready', prepared: 9, sessions: 9, unsearched: 0, digest: sha(id) }); };
  for (const direction of ['zh-zh', 'zh-en', 'en-zh', 'en-en']) for (let n = 0; n < 128; n++) add(direction + n, 'answer', direction, n < 118 ? 1 : 0, 3);
  for (let n = 0; n < 48; n++) add('absent' + n, 'topic absent', null, 0, n < 24 ? 0 : 2);
  for (let n = 0; n < 20; n++) add('near' + n, 'no answer', null, 0, 4);
  const literal = Array.from({ length: 200 }, (_, n) => ({ query: sha('q' + n), expected: 2, wrong: 0, missing: 0 })), states = literal.map(row => sha(row.query));
  const value = { questions, 'run.json': { kind: 'search-groups-run', program, layout: 'between', passages: 8600, rows }, 'packed.json': { kind: 'search-groups-packed', program, rows: structuredClone(rows) },
    'words.json': { kind: 'search-groups-words', program, runs: [{ writing: false, rows: literal }, { writing: true, rows: structuredClone(literal) }], states: { on: states, off: states, disabled: states } },
    'time.json': { kind: 'search-groups-time', program, machine: { computer: 'a computer', processors: 2 }, small: { passages: 1000, warm: Array(20).fill(900), cold: Array(5).fill(900) }, large: { passages: 300000, warm: Array(20).fill(2400), cold: Array(5).fill(5000) } },
    'pairs.json': { kind: 'search-groups-pairs', program, before: PUBLISHED, characters: 2000000, first: Array(100).fill({ now: 100, before: 100 }), complete: Array(100).fill({ now: 80, before: 100 }) },
    'memory.json': { kind: 'search-groups-memory', program, cases: 3000, different: 0, decisions: 2800, memoryModuleUnchanged: true }, program };
  for (const [name, one] of Object.entries(value)) if (name.endsWith('.json')) one.measureSha256 = measure.measureDigest(); return value;
}

function tree(t, version = '3.3.0') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-groups-gate-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (name, value) => { const text = typeof value === 'string' ? value : JSON.stringify(value), file = path.join(root, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return { path: name, sha256: sha(text) }; };
  const save = (change = () => {}, programVersion = version) => {
    put('ruyi-workbench/package.json', { version }); put(PAGE_FILE, PAGE); put('dev-harness/search-groups/used-questions.json', { questions: [sha('an old question')] });
    for (const one of SR2_FAILED) put(one.path, fs.readFileSync(path.join(REPO, one.path), 'utf8'));
    const server = put(SERVER, serverText(programVersion)), commit = 'c'.repeat(40), zips = { slim: 'e'.repeat(64), full: 'f'.repeat(64) }, value = sample(version), passed = { pass: 1, fail: 0, cancelled: 0 };
    const parts = { ...value, notes: 'SR2 was missed in 3.1 and 3.2. SR2-groups takes its place.\n', packages: { applicationVersion: version, complete: true, failures: 0, sourceDirty: false, serverSha256: server.sha256, sourceBaseRevision: commit, fullInstall: { mcpStdioPassed: true, idempotent: true }, packages: Object.fromEntries(Object.entries(zips).map(([name, zipSha256]) => [name, { version, zipSha256 }])) },
      tests: { version, candidateCommit: commit, serverSha256: server.sha256, unit: passed, static: passed, syntax: passed, e2e: passed }, receipt: {}, gates: null, data: {} };
    const other = put('other.json', '{}'), privacy = { schema: 1, kind: 'semantic-sr6-acceptance', realPrivacyGateway: true, syntheticDataOnly: true, lifecyclePolicy: 'startup-resident-v1', checks: Object.fromEntries('sameLengthPinDictionary sameLengthNameDictionary messageQuery sessionSearch snapshotQuery legacyInputOpaqueOutput providerReplay compactionEgress tamperDenied crossSessionDenied cancelDenied sourceRewriteDenied workDataOff freshProcess portableRestore startupInitialization idleResident crossSessionWarm shutdownRelease hardParentExit disableRelease'.split(' ').map(key => [key, true])), rawEvidence: [other, other, other] };
    change(parts);
    const folder = EVIDENCE + 'groups/', freeze = put(folder + 'freeze.json', { kind: 'search-groups-freeze', measureSha256: parts.measureSha256 || measure.measureDigest(), program: parts.frozenProgram || parts.program, questions: parts.questions }), raw = [freeze];
    for (const name of ['run.json', 'packed.json', 'words.json', 'time.json', 'pairs.json', 'memory.json', 'repeat-1.json']) if (parts[name]) raw.push(put(folder + name, { ...(/^(run|packed|words|repeat)/.test(name) ? { freezeSha256: freeze.sha256 } : {}), ...parts[name] }));
    const receipt = put(folder + 'acceptance.json', { schema: 1, kind: 'semantic-sr2-groups-acceptance', passed: true, counted: { answers: measure.countAnswers(parts.questions, parts.countFrom || parts['run.json']) }, rawEvidence: raw, ...parts.receipt });
    const packages = put('packages.json', parts.packages), tests = put('tests.json', parts.tests), privacyReceipt = put('privacy.json', privacy), notes = put('docs/release-notes/v' + version + '.md', parts.notes);
    const gates = ['SR1', 'SR3', 'SR4', 'SR5', 'SR6', 'SR7', 'SR8'].map(id => ({ id, status: 'pass', evidence: ['SR1', 'SR7'].includes(id) ? [packages] : id === 'SR8' ? [packages, tests] : [other], ...(id === 'SR6' ? { acceptance: privacyReceipt } : {}) }));
    gates.push({ ...structuredClone(REAL_SR2), replacedBy: 'SR2-groups' }, { id: 'SR2-groups', status: 'pass', evidence: raw, acceptance: receipt }); parts.gates?.(gates);
    const bindings = [server, ...['semantic-runtime/gemma2-profile-validation.cjs', 'semantic-runtime/gemma2-provider.cjs'].map(name => put('ruyi-workbench/' + name, name))];
    put(EVIDENCE + 'release-gates.json', { schema: 1, release: '3.1', status: 'pass', gates, bindings, releaseNotes: notes, currentWork: { finalWindowsCandidate: { products: commit, packageQualification: packages, regression: tests } }, ...parts.data }); return root;
  };
  return save;
}

test('a complete 3.3.0 passes and says that SR2 was missed; a candidate and the final version may share one run', t => {
  const save = tree(t), result = check(save()); assert.equal(result.passed, true); assert.deepEqual(result.replacedGates, ['SR2: failed, replaced by SR2-groups']); assert.equal(result.acceptedExceptions, undefined);
  // Measured with 3.3.0-rc.1: only the version line differs.
  const rc = { ...sample('3.3.0-rc.1').program }; assert.equal(rc.productSha256, sample('3.3.0').program.productSha256); assert.notEqual(rc.serverSha256, sample('3.3.0').program.serverSha256);
  assert.equal(check(tree(t, '3.3.0-rc.1')()).passed, true); assert.equal(check(tree(t, '4.0.0')()).passed, true);
});

test('the old failure cannot be made to look like a success', t => {
  const save = tree(t), row = (gates, id) => gates.find(gate => gate.id === id), kept = /SR2 was missed/;
  for (const change of [gates => { row(gates, 'SR2').status = 'pass'; }, gates => { delete row(gates, 'SR2').replacedBy; }, gates => { gates.splice(gates.indexOf(row(gates, 'SR2')), 1); }, gates => { gates.push({ ...row(gates, 'SR2') }); },
    ...SR2_FAILED.map(one => gates => { const sr2 = row(gates, 'SR2'); sr2.evidence = sr2.evidence.filter(item => item.path !== one.path); }), gates => { row(gates, 'SR2').evidence.find(item => item.path === SR2_FAILED[0].path).sha256 = '0'.repeat(64); }]) assert.throws(() => check(save(p => { p.gates = change; })), kept, String(change));
  const root = save(); fs.writeFileSync(path.join(root, SR2_FAILED[1].path), '{"passed":true}'); assert.throws(() => check(root), kept);
  assert.throws(() => check(save(p => { p.notes = 'The search is better now.\n'; })), /release notes that name SR2/); assert.throws(() => check(save(p => { p.notes = 'SR2 is fine.\n'; })), /release notes that name SR2/);
  // "SR2-groups" holds the three characters too: the old measure has to be named for itself.
  assert.throws(() => check(save(p => { p.notes = 'The search has a new measure, SR2-groups.\n'; })), /release notes that name SR2/);
});

test('no exception, and packages, regression and notes are asked for although there is none', t => {
  const save = tree(t), candidate = /packages or regression run of this version/;
  assert.throws(() => check(save(p => { p.data = { releaseException: { path: 'x', sha256: '0'.repeat(64) } }; })), /there is no exception from 3\.3\.0 on/);
  assert.throws(() => check(save(p => { p.data = { currentWork: undefined }; })), candidate); assert.throws(() => check(save(p => { p.data = { releaseNotes: undefined }; })), /release notes that name SR2/);
  for (const change of [p => { p.packages.applicationVersion = '3.2.1'; }, p => { p.packages.serverSha256 = '0'.repeat(64); }, p => { p.packages.sourceDirty = true; }, p => { p.packages.packages.full.zipSha256 = p.packages.packages.slim.zipSha256; }, p => { p.tests.version = '3.2.1'; }, p => { p.tests.e2e = { pass: 5, fail: 1 }; }, p => { p.tests.candidateCommit = 'd'.repeat(40); }, p => { p.tests.unit = { pass: 5, fail: 0, cancelled: 2 }; }]) assert.throws(() => check(save(change)), candidate, String(change));
  // One old file as evidence for everything: that was enough for a version without an exception.
  for (const id of ['SR1', 'SR7', 'SR8']) assert.throws(() => check(save(p => { p.gates = gates => { gates.find(gate => gate.id === id).evidence = [gates.find(gate => gate.id === 'SR3').evidence[0]]; }; })), new RegExp(id + ' does not point to this version'));
});

test('the new row is counted from its single results', t => {
  const save = tree(t), rows = p => p['run.json'].rows, fails = (change, expected) => assert.throws(() => check(save(change)), expected, String(change));
  const limit = /the second group misses a limit/;
  fails(p => { for (const row of rows(p).filter(one => one.id.startsWith('en-zh')).slice(0, 13)) row.rank = 0; }, limit);
  fails(p => { rows(p).find(one => one.id === 'absent0').related = 1; }, limit);
  fails(p => { rows(p).find(one => one.id === 'absent0').state = 'timeout'; }, limit); fails(p => { rows(p).find(one => one.id === 'absent0').prepared = 8; }, limit); fails(p => { rows(p).find(one => one.id === 'absent0').unsearched = 1; }, limit);
  fails(p => { for (const row of rows(p)) if (row.rank === 1) row.rank = 2; }, limit); fails(p => { for (const row of rows(p).filter(one => one.id.startsWith('zh-zh')).slice(0, 13)) row.rank = 6; }, limit);
  fails(p => { for (const row of rows(p).filter(one => one.id.startsWith('zh-zh')).slice(0, 13)) row.error = 'timeout'; }, limit); fails(p => { rows(p).splice(0, 13); }, limit);
  fails(p => { rows(p).push({ ...rows(p)[0] }); p.countFrom = { rows: rows(p).slice(0, -1) }; }, /twice/);
  fails(p => { p.receipt = { counted: { answers: { directions: {}, meanReciprocalRank: 1 } } }; }, /totals in the receipt/); fails(p => { p.receipt = { passed: false }; }, /missing or not passed/);
  const words = /first group is not right, complete and independent/;
  fails(p => { p['words.json'].runs[0].rows[3].missing = 1; }, words); fails(p => { p['words.json'].runs[1].rows[3].wrong = 1; }, words); fails(p => { p['words.json'].runs[1].rows[3].error = '409'; }, words); fails(p => { p['words.json'].runs.pop(); }, words); fails(p => { p['words.json'].states = { ...p['words.json'].states, off: p['words.json'].states.off.map((one, n) => n ? one : sha('else')) }; }, words);
  const slow = /too slow, or was not timed as agreed/;
  fails(p => { p['time.json'].small.warm = Array(20).fill(1101); }, slow); fails(p => { p['time.json'].large.warm = Array(19).fill(10); }, slow); fails(p => { p['time.json'].large.passages = 8000; }, slow); fails(p => { p['time.json'].large.cold[2] = 6001; }, slow); fails(p => { p['time.json'].machine.processors = 16; }, slow); fails(p => { p['time.json'].large.warm[3] = null; }, slow);
  fails(p => { p['pairs.json'].first = Array(100).fill({ now: 106, before: 100 }); }, /slower than in 3\.2\.1/); fails(p => { p['pairs.json'].complete.length = 99; }, /slower than in 3\.2\.1/);
  // Compared with something else than the published 3.2.1, on a small library, or without the module that decides.
  fails(p => { p['pairs.json'].before = p.program.serverSha256; }, /slower than in 3\.2\.1/); fails(p => { p['pairs.json'].characters = 20000; }, /slower than in 3\.2\.1/); fails(p => { p['memory.json'].memoryModuleUnchanged = false; }, /automatic memory/);
  fails(p => { p['memory.json'].different = 1; }, /automatic memory/); fails(p => { delete p['memory.json']; }, /memory was not measured/);
});

test('frozen, new questions, on this program', t => {
  const save = tree(t), fails = (change, expected) => assert.throws(() => check(save(change)), expected, String(change));
  fails(p => { p.questions[0].text = sha('an old question'); }, /1 questions have been used before/); fails(p => { p.questions[1].text = p.questions[0].text; }, /stands twice/);
  fails(p => { p.questions.splice(0, 1); p['run.json'].rows.splice(0, 1); p['packed.json'].rows.splice(0, 1); }, /fewer than 128 questions zh-zh/); fails(p => { const at = p.questions.findIndex(one => one.id === 'absent47'); p.questions.splice(at, 1); p['run.json'].rows.splice(at, 1); }, /fewer than 48 questions whose topic is absent/);
  fails(p => { p['run.json'].freezeSha256 = '0'.repeat(64); }, /does not belong to the freeze/); fails(p => { p['run.json'].program = { ...p.program, productSha256: '0'.repeat(64) }; }, /does not belong to the freeze/);
  fails(p => { p['time.json'].program = { ...p.program, productSha256: '0'.repeat(64) }; }, /time was not measured on this program/);
  fails(p => { p.measureSha256 = '0'.repeat(64); }, /the measure has been changed since the freeze/); fails(p => { p['time.json'].measureSha256 = '0'.repeat(64); }, /or a file was made by another one/); fails(p => { p['time.json'].program = { ...p.program, modelLockSha256: 'b'.repeat(64) }; }, /not measured with the frozen model/);
  // The page puts the first five rows together: other rules, another product.
  const other = save(); fs.appendFileSync(path.join(other, PAGE_FILE), '// changed\n'); assert.throws(() => check(other), /the measured program is another one/); fs.writeFileSync(path.join(other, PAGE_FILE), PAGE.replace(/\n/g, '\r\n')); assert.equal(check(other).passed, true, 'only the line ends differ');
  const root = save(); fs.appendFileSync(path.join(root, EVIDENCE, 'groups/run.json'), ' '); assert.throws(() => check(root), /raw evidence is missing or changed|SR2-groups is not accepted/);
  assert.equal(measure.questionDigest('How much is it? '), measure.questionDigest('how much  is it?'), 'another space or capital letter is the same question');
});

test('after a later change the same questions have to give the same results, every one', t => {
  const old = { productSha256: measure.productDigest(serverText('3.3.0').replace('run()', 'before()'), PAGE), modelLockSha256: LOCK }, save = tree(t);
  const later = (change = () => {}) => p => { p.frozenProgram = old; const now = p.program; for (const name of ['run.json', 'packed.json', 'words.json']) p[name].program = old; p['repeat-1.json'] = { kind: 'search-groups-repeat', measureSha256: measure.measureDigest(), program: now, rows: structuredClone(p['run.json'].rows), words: { runs: structuredClone(p['words.json'].runs), states: structuredClone(p['words.json'].states) } }; change(p); };
  assert.equal(check(save(later())).passed, true);
  assert.throws(() => check(save(later(p => { p['repeat-1.json'].rows[5].rank = 2; }))), /gives other results/); assert.throws(() => check(save(later(p => { p['repeat-1.json'].rows[5].digest = sha('x'); }))), /gives other results/); assert.throws(() => check(save(later(p => { p['repeat-1.json'].rows.pop(); }))), /gives other results/);
  assert.throws(() => check(save(later(p => { const rows = p['repeat-1.json'].rows; rows.fill(rows[0]); }))), /gives other results/, 'the first question, 580 times');
  // Nothing was compared: empty for another reason is not the same answer.
  assert.throws(() => check(save(later(p => { for (const row of p['repeat-1.json'].rows) if (!row.related) Object.assign(row, { state: 'timeout', prepared: 0, unsearched: 9 }); }))), /gives other results/); assert.throws(() => check(save(later(p => { const rows = p['repeat-1.json'].rows; rows[5] = { ...rows[5], id: 'else' }; }))), /gives other results/);
  // The first group is measured on what is shipped, not on what was frozen.
  for (const change of [words => { words.runs[0].rows[3].missing = 1; }, words => { words.runs.pop(); }]) assert.throws(() => check(save(later(p => change(p['repeat-1.json'].words)))), /first group of the later program/); assert.throws(() => check(save(later(p => { delete p['repeat-1.json'].words; }))), /first group of the later program/);
  assert.throws(() => check(save(later(p => { delete p['repeat-1.json']; }))), /the measured program is another one/);
});

test('the receipt is made for the program that is shipped, also after a later change', t => {
  const value = sample('3.3.0'), old = value.program, now = { ...old, productSha256: measure.productDigest(serverText('3.3.0').replace('run()', 'after()'), PAGE) }, files = new Map();
  const put = (name, one) => files.set(name, { path: 'groups/' + name, sha256: sha(JSON.stringify(one)), value: one }), freeze = { kind: 'search-groups-freeze', measureSha256: measure.measureDigest(), program: old, questions: value.questions }; put('freeze.json', freeze);
  for (const name of ['run.json', 'packed.json', 'words.json']) put(name, { freezeSha256: files.get('freeze.json').sha256, ...value[name] }); for (const name of ['time.json', 'pairs.json', 'memory.json']) put(name, value[name]);
  const load = name => files.get(name) || null, first = measure.receipt(load, old); assert.deepEqual([first.passed, first.problems, first.rawEvidence.length], [true, [], 7]);
  assert.throws(() => measure.receipt(load, now), /still missing for this program: time, pairs, memory, repeat/);
  for (const name of ['time', 'pairs', 'memory']) put(measure.laterName(name, now.productSha256), { ...value[name + '.json'], program: now });
  put(measure.laterName('repeat', now.productSha256), { kind: 'search-groups-repeat', measureSha256: measure.measureDigest(), freezeSha256: files.get('freeze.json').sha256, program: now, rows: value['run.json'].rows, words: { runs: value['words.json'].runs, states: value['words.json'].states } });
  const later = measure.receipt(load, now); assert.deepEqual([later.passed, later.problems, later.rawEvidence.length], [true, [], 8]);
  assert.deepEqual(measure.receipt(load, { ...now, modelLockSha256: 'b'.repeat(64) }).problems, ['the package to be shipped has another model']);
  // A second time for the same program could only replace the first.
  put(measure.laterName('time', old.productSha256), value['time.json']); assert.throws(() => measure.receipt(load, old), /time was measured twice/); files.delete(measure.laterName('time', old.productSha256));
  const { beside } = require('../search-groups/search-groups.cjs'), folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-groups-beside-')); t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  assert.equal(path.basename(beside(folder, 'time', old)), 'time.json'); fs.writeFileSync(path.join(folder, 'time.json'), JSON.stringify(value['time.json'])); assert.throws(() => beside(folder, 'time', old), /already there for this program/); assert.equal(path.basename(beside(folder, 'time', now)), measure.laterName('time', now.productSha256));
  const read = item => [...files.values()].find(file => file.path === item.path && file.sha256 === item.sha256) || null, used = new Set();
  assert.deepEqual(measure.accepted(later, { read, productSha256: now.productSha256, used }), []); assert.notDeepEqual(measure.accepted(later, { read, productSha256: old.productSha256, used }), []); assert.notDeepEqual(measure.accepted(first, { read, productSha256: now.productSha256, used }), []);
});

// 3.4.0: the file of automatic memory is another one than in 3.2.1. The measure says so, and only a comparison of the whole module answers that.
test('a changed file of automatic memory needs the comparison of the whole module, and nothing else is forgiven', t => {
  const save = tree(t), TOOL = 'dev-harness/search-groups/memory-module.cjs', SOURCES = ['06h9-semantic-policy.js', '06ha-semantic-retrieval.js', '06hc-memory-semantic.js'], MEMORY = 'automatic memory was not compared, or decides differently';
  const attempt = ({ parts = () => {}, module: change = () => {}, receipt = {}, without = false, after = () => {} } = {}) => {
    const module = { schema: 1, kind: 'search-groups-memory-module', before: { version: 'v3.2.1', files: { [SOURCES[2]]: 'fddac2c4804712f75088e9aa4d54976f5879d23fcac28fcdfd8d938b2256cc5c' } }, now: { productSha256: sample('3.4.0').program.productSha256, files: Object.fromEntries(SOURCES.map(name => [name, sha(name)])) }, toolSha256: sha('tool'), cases: 3000, different: 0, decisions: 1900 }; change(module);
    const file = EVIDENCE + 'groups/memory-module.json', root = save(p => { p['memory.json'].memoryModuleUnchanged = false; p.receipt = { passed: false, problems: [MEMORY], ...receipt }; parts(p); p.gates = gates => { if (!without) gates.find(gate => gate.id === 'SR2-groups').memoryModule = { path: file, sha256: sha(JSON.stringify(module)) }; }; });
    for (const [name, text] of [[file, JSON.stringify(module)], [TOOL, 'tool'], ...SOURCES.map(name => ['ruyi-workbench/app/src/' + name, name])]) { fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true }); fs.writeFileSync(path.join(root, name), text); }
    after(root); return () => check(root);
  };
  assert.equal(attempt()().passed, true);
  const memory = /SR2-groups: automatic memory was not compared/;
  assert.throws(attempt({ without: true }), memory); for (const change of [m => { m.different = 1; }, m => { m.cases = 2999; }, m => { m.decisions = 1000; }, m => { m.toolSha256 = sha('x'); }, m => { m.before.files[SOURCES[2]] = sha('x'); }, m => { m.before.version = 'v3.3.0'; }, m => { m.kind = 'else'; }, m => { m.now.productSha256 = sha('x'); }, m => { delete m.now.productSha256; }, ...SOURCES.map(name => m => { delete m.now.files[name]; })]) assert.throws(attempt({ module: change }), memory, String(change));
  assert.throws(attempt({ after: root => fs.appendFileSync(path.join(root, 'ruyi-workbench/app/src/' + SOURCES[2]), '// later') }), memory); assert.throws(attempt({ after: root => fs.appendFileSync(path.join(root, EVIDENCE + 'groups/memory-module.json'), ' ') }), memory);
  // The scorer itself still has to be compared, without a difference.
  for (const change of [p => { p['memory.json'].different = 1; }, p => { p['memory.json'].cases = 10; }]) assert.throws(attempt({ parts: change }), memory);
  // Every other limit holds as before, whatever the receipt says.
  assert.throws(attempt({ parts: p => { p['time.json'].small.warm = Array(20).fill(1101); } }), /too slow/); assert.throws(attempt({ parts: p => { for (const row of p['run.json'].rows.filter(one => one.id.startsWith('en-zh')).slice(0, 13)) row.rank = 0; } }), /misses a limit/);
  assert.throws(attempt({ receipt: { problems: [MEMORY, 'the second group misses a limit'] } }), /missing or not passed/); assert.throws(attempt({ receipt: { problems: [] } }), /missing or not passed/);
  assert.throws(attempt({ receipt: { counted: { answers: {} } } }), /totals in the receipt/);
});

test('the questions of a measurement are not taken into git', () => {
  const ignored = name => require('node:child_process').spawnSync('git', ['-C', REPO, 'check-ignore', '-q', '--no-index', name], { windowsHide: true }).status === 0;
  assert.ok(ignored(EVIDENCE + 'v330-search-groups-20990101/material.json'), 'material.json holds the questions');
  assert.ok(!ignored(EVIDENCE + 'v330-search-groups-20990101/freeze.json'), 'the other files are evidence');
});

test('receipt ends with exit code 1 when the measure is not passed', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-groups-receipt-')); t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const put = (name, text) => { const file = path.join(folder, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  const lock = '{"model":"stand-in"}', run = (name, change) => {
    const value = sample('3.3.0'); value.program.modelLockSha256 = sha(lock); change(value);
    put(name + '/package/app/server.js', serverText('3.3.0')); put(name + '/package/app/' + measure.PAGE_RULES, PAGE); put(name + '/package/resources/gemma2/portable-lock.json', lock);
    const freeze = JSON.stringify({ kind: 'search-groups-freeze', measureSha256: measure.measureDigest(), program: value.program, questions: value.questions });
    put(name + '/out/freeze.json', freeze);
    for (const file of ['run.json', 'packed.json', 'words.json', 'time.json', 'pairs.json', 'memory.json']) put(name + '/out/' + file, JSON.stringify({ ...(/^(run|packed|words)/.test(file) ? { freezeSha256: sha(freeze) } : {}), ...value[file] }));
    const done = require('node:child_process').spawnSync(process.execPath, [path.join(REPO, 'dev-harness/search-groups/search-groups.cjs'), 'receipt', path.join(folder, name, 'package'), path.join(folder, name, 'out')], { encoding: 'utf8', windowsHide: true });
    return { status: done.status, passed: JSON.parse(fs.readFileSync(path.join(folder, name, 'out/acceptance.json'), 'utf8')).passed, said: done.stdout + done.stderr };
  };
  const good = run('good', () => {}); assert.deepEqual([good.passed, good.status], [true, 0], good.said);
  const slow = run('slow', value => { value['time.json'].small.warm = Array(20).fill(1101); }); assert.deepEqual([slow.passed, slow.status], [false, 1], slow.said);
});
