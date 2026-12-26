'use strict';
// The check package of the real computers: what report.cjs lets into the record, twelve private marks in every kind of failure,
// and what the packing script puts into the ZIP.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const R = path.join(__dirname, '..', 'real-machine');
const report = require(path.join(R, 'report.cjs')), collect = require(path.join(R, 'collect.cjs')), zips = require(path.join(R, 'zip-read.cjs'));
const { pack, buildCodes, OWN } = require(path.join(R, 'pack.cjs'));

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-check-unit-'));
test.after(() => fs.rmSync(temp, { recursive: true, force: true }));
const codes = new Set(buildCodes());

// Twelve things that must never stand in the record. None of them is a number or looks like a version.
const MARKS = {
  userName: '记号张三丰', computerName: 'DESKTOP-MARKPC', homePath: 'C:\\Users\\markhome\\AppData', documentsPath: 'D:\\markdocs\\报告',
  apiKey: 'sk-markkey-abcdef', serverToken: 'marktoken-9f8e7d6c', chatWords: '记号对话请帮我写信', fileName: '记号工资表.xlsx',
  itemTitle: '记号事项续签合同', domain: 'mark.example-internal.org', eMail: 'markmail@example.org', serial: 'PF-MARKSERIAL-Z',
};
const NEVER = [MARKS.computerName, MARKS.userName];
const flat = text => String(text).toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g, '');
// Every text of the record, taken apart from letters and digits: a mark that lost its dots or slashes is still found.
function leaks(value, mark) {
  const texts = [];
  const walk = v => { if (typeof v === 'string') texts.push(v); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { texts.push(k); walk(x); } };
  walk(value);
  return texts.some(x => flat(x).includes(flat(mark)));
}

// Each kind of failure with the mark in every place the program answers with text.
const FAILURES = {
  'Windows questions fail with an error text': m => {
    const all = names => Object.fromEntries(names.map(n => [n, m]));
    return { facts: { system: all(['major', 'build', 'revision', 'language', 'scalePercent', 'screenWidth', 'screenHeight']), hardware: all(['memoryMb', 'cores', 'cpuName', 'gpuName', 'gpuDriver', 'gpuMemoryMb', 'diskFreeMb']),
      runtime: all([...report.VC, 'vcVersion', 'webview2', 'dotnet', 'python', 'voicesZh', 'voicesEn', 'ocrZh', 'ocrEn']), places: all(['userNameHasChinese', 'userNameHasSpace', 'profilePathLength', 'desktopInOneDrive', 'documentsInOneDrive', 'tempIsShortName', 'fileSystem']),
      rights: all(['administrator', 'executionPolicy', 'longPaths']), network: all(['online']), private: { desktop: m, documents: m }, error: m } };
  },
  'the server answers but its health, search model, components and settings fail': m => ({ status: {
    version: m, homeDir: m, dataRoot: m, config: { defaultWorkspace: m, providers: [{ apiKey: m, baseUrl: m }] },
    health: [{ id: m, ok: m, detail: m }, { id: 'desktop-control', ok: false, detail: m }], semanticRuntime: { state: m, reason: m, missing: [m] },
    desktopMcp: { enabled: m, resolved: m, error: m }, toolbox: { components: [{ id: m, name: m, version: m, state: m, error: m, stderrTail: m }, { id: 'asr-shim', version: '1.0.0', state: m, error: m }] } } }),
  'a backup fails': m => ({ job: { kind: 'backup', state: m, seconds: m, error: { code: m, params: { reason: m }, message: m }, progress: { bytes: m }, result: { file: m, report: { missingCount: m, missing: [{ path: m, reason: m }] } } } }),
  'a restore fails': m => ({ job: { kind: 'restore', state: 'failed', seconds: 3, error: { code: m, message: m }, result: { target: m } } }),
  'the last start failed': m => ({ startError: { kind: m, message: m, next: m, at: m } }),
};
const skeleton = () => ({ format: 'ruyi-check', formatVersion: 1, computer: 'A', language: 'zh', finished: false, check: { version: '9.9.9' }, ruyi: {}, steps: [{ id: '3', result: 'wrong', reason: 'error', seconds: 5, answers: [], measure: {}, samples: [] }] });
function build(kind, mark, gather) {
  const raw = FAILURES[kind](mark), record = skeleton(), measure = record.steps[0].measure;
  if (raw.facts) Object.assign(record, gather.facts(raw.facts));
  if (raw.status) { const s = gather.status(raw.status, codes); record.ruyi.version = s.version; Object.assign(measure, { health: s.health, components: s.components, semanticState: s.semanticState, semanticReason: s.semanticReason, semanticMissing: s.semanticMissing, desktopControl: s.desktopControl }); }
  if (raw.job) Object.assign(measure, gather.job(raw.job));
  if (raw.startError) Object.assign(measure, gather.startError(raw.startError));
  return record;
}

for (const [name, mark] of Object.entries(MARKS)) {
  test(`mark ${name}: in no kind of failure does it reach the record`, () => {
    const gather = collect.make(collect.gates, NEVER);
    for (const kind of Object.keys(FAILURES)) {
      const file = path.join(temp, `${name}.json`), record = build(kind, mark, gather);
      // A record that is refused would hide a leak: it has to be written.
      report.writeRecord(file, record, { codes, never: NEVER });
      assert.equal(leaks(JSON.parse(fs.readFileSync(file, 'utf8')), mark), false, `${name} in: ${kind}`);
    }
  });
  test(`mark ${name}: let through once, this test turns red`, () => {
    // Every gate hands on the raw value when it is this mark: what the look above would then find.
    const leaky = Object.fromEntries(Object.entries(collect.gates).map(([gate, fn]) => [gate, (v, ...rest) => (v === mark ? v : fn(v, ...rest))]));
    const gather = collect.make(leaky, NEVER);
    const found = Object.keys(FAILURES).filter(kind => leaks(build(kind, mark, gather), mark));
    assert.ok(found.length > 0, `no failure carries ${name} as far as a gate`);
    // And the writer is the second lock: it refuses what a gate let through, and writes nothing.
    for (const kind of found) {
      const file = path.join(temp, `leak-${name}-${Object.keys(FAILURES).indexOf(kind)}.json`);
      assert.throws(() => report.writeRecord(file, build(kind, mark, gather), { codes, never: NEVER }), { code: 'report.refused' }, kind);
      assert.equal(fs.existsSync(file), false);
    }
  });
}

test('what is not declared throws and is not written', () => {
  const file = path.join(temp, 'refused.json'), options = { codes, never: NEVER };
  report.writeRecord(file, skeleton(), options);
  const before = fs.readFileSync(file, 'utf8');
  const bad = [
    r => { r.note = 'x'; }, r => { r.steps[0].measure.path = 'x'; }, r => { r.steps[0].said = 'x'; }, r => { r.computer = 'D'; }, r => { r.steps[0].seconds = '5'; }, r => { r.steps[0].seconds = -1; },
    r => { r.steps[0].reason = 'it broke'; }, r => { r.ruyi.version = '3.5.0 of mine'; }, r => { r.ruyi.serverSha256 = 'abc'; }, r => { r.startedAt = 'yesterday'; },
    r => { r.hardware = { gpuName: 'C:\\Intel' }; }, r => { r.hardware = { gpuName: 'somebody' }; }, r => { r.hardware = { gpuName: 'Intel ' + 'x'.repeat(60) }; },
    r => { r.hardware = { gpuName: 'Intel desktop-markpc' }; }, r => { r.steps[0].measure.health = [{ id: 'nobody.knows.this', ok: true }]; }, r => { r.steps[0].measure.components = [{ id: 'asr-shim', version: '1', state: 'idle', error: 'x' }]; },
  ];
  for (const [i, change] of bad.entries()) {
    const record = skeleton(); change(record);
    assert.throws(() => report.writeRecord(file, record, options), { code: 'report.refused' }, 'case ' + i);
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'case ' + i);
  }
  assert.equal(report.readRecord(file, options).computer, 'A');
});

test('names of card and processor keep letters, digits, space, brackets and hyphen, at most 60', () => {
  assert.equal(report.cleanName('Intel(R) Core(TM) i7-12700 CPU @ 2.10GHz'), 'Intel(R) Core(TM) i7-12700 CPU 210GHz');
  assert.equal(report.cleanName('NVIDIA GeForce RTX 3060'), 'NVIDIA GeForce RTX 3060');
  assert.equal(report.cleanName('AMD ' + 'Radeon '.repeat(20)).length <= 60, true);
  for (const not of ['unknown', '', 'D:\\Intel', 'http://intel', 'Intel 张三', 'somebody']) assert.equal(report.cleanName(not), 'unknown', not);
});

test('a long run stays below 200 KB: only the samples are thinned', () => {
  const record = skeleton(), sample = { freeMemoryMb: 1234567, processes: 12, memoryMb: 1234567, gpuMemoryMb: 12345, gone: 0 };
  record.steps = report.STEP_IDS.map(id => ({ id, result: 'right', reason: 'none', seconds: 999, answers: [], measure: { files: 3 }, samples: Array.from({ length: 400 }, () => sample) }));
  const text = report.textOfRecord(record, { codes });
  assert.ok(Buffer.byteLength(text) <= 200 * 1024);
  const back = JSON.parse(text);
  assert.equal(back.steps.length, report.STEP_IDS.length);
  assert.ok(back.steps.every(s => s.samples.length >= 1 && s.measure.files === 3));
});

test('every step has both languages, known probes and declared questions', () => {
  const { STEPS, PROBES } = require(path.join(R, 'check.cjs'));
  const ids = STEPS.steps.map(s => s.id);
  assert.deepEqual([...ids].sort(), [...report.STEP_IDS].sort());
  const all = new Set(Object.values(STEPS.order).flat());
  assert.deepEqual(ids.filter(id => !all.has(id)), []);
  for (const step of STEPS.steps) {
    for (const lang of ['zh', 'en']) assert.ok(step[lang].do && step[lang].see, step.id);
    for (const probe of step.probes) assert.ok(Object.hasOwn(PROBES, probe), `${step.id} ${probe}`);
    for (const q of step.ask) {
      report.validate([{ q: q.id, a: Number(q.answers[0].key) }], report.RECORD.f.steps.of.f.answers);
      assert.ok(q.zh && q.en && q.answers.every(a => /^[1-9]$/.test(a.key) && a.zh && a.en), `${step.id} ${q.id}`);
    }
  }
  for (const reason of STEPS.reasons) report.validate(reason.value, report.RECORD.f.steps.of.f.reason);
});

test('the start file has English commands only, the question script reads in Windows PowerShell 5.1', () => {
  const cmd = fs.readFileSync(path.join(R, '开始验收.cmd'), 'utf8');
  assert.match(cmd, /^[\x20-\x7e\r\n]+$/);
  assert.match(cmd, /"%~dp0node\\node\.exe" "%~dp0check\.cjs"/);
  const ps = fs.readFileSync(path.join(R, 'facts.ps1'));
  assert.deepEqual([...ps.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  for (const file of [cmd, ps.toString('utf8')]) assert.equal(/(^|[^\r])\n/.test(file), false, 'CRLF');
});

test('the ZIP holds the program, the samples with their secret words, the codes and the node.exe given', () => {
  const node = path.join(temp, 'node.exe');
  fs.writeFileSync(node, 'not a real program');
  const made = pack({ out: path.join(temp, 'out'), node, version: '9.8.7', soundSeconds: 0 });
  assert.equal(path.basename(made.file), 'RuyiCheck-9.8.7.zip');
  zips.extract(made.file, path.join(temp, 'x'));
  const at = name => fs.readFileSync(path.join(temp, 'x', 'RuyiCheck', name));
  for (const name of OWN) assert.deepEqual(at(name), fs.readFileSync(path.join(R, name)), name);
  assert.equal(at('node/node.exe').toString(), 'not a real program');
  assert.ok(at('node/LICENSE').length > 1000);
  assert.ok(at('lib/fake-openai-provider.js').length > 1000);
  assert.equal(JSON.parse(at('meta.json')).version, '9.8.7');
  const table = JSON.parse(at('codes.json'));
  for (const code of ['auth.token_invalid', 'desktop-control', 'asr-shim']) assert.ok(table.includes(code), code);
  const samples = JSON.parse(at('samples/samples.json'));
  for (const kind of ['word', 'excel']) {
    zips.extract(path.join(temp, 'x', 'RuyiCheck', 'samples', samples.files[kind]), path.join(temp, kind));
    const inner = fs.readFileSync(path.join(temp, kind, kind === 'word' ? 'word/document.xml' : 'xl/worksheets/sheet1.xml'), 'utf8');
    assert.ok(inner.includes(samples.secrets[kind]), kind);
  }
  assert.ok(at('samples/' + samples.files.pdf).includes(samples.secrets.pdf));
  assert.throws(() => pack({ out: path.join(temp, 'out'), node, version: 'x', soundSeconds: 0 }));
});
