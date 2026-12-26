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

// ── the findings of the first review ──────────────────────────────────────────────────────────────────────────────────
const cp = require('node:child_process');
const check = () => require(path.join(R, 'check.cjs'));
const WIN = { skip: process.platform !== 'win32' };
const at = (...parts) => { const file = path.join(temp, ...parts); fs.mkdirSync(path.dirname(file), { recursive: true }); return file; };
const idle = (program, ...args) => cp.spawn(program, [...args, '-e', 'setInterval(() => {}, 1000)'], { windowsHide: true, stdio: 'ignore' });
const stop = child => new Promise(resolve => { child.once('close', resolve); child.kill(); });

test('a key is one digit alone: no key that sends a sequence counts', () => {
  const { keyOf } = check();
  for (const part of ['\x1b[3~', '\x1b[1~', '\x1b[24~', '\x1bOP', '\x1b', '111', '1\r', 'a', ' ']) assert.equal(keyOf(Buffer.from(part)), null, JSON.stringify(part));
  for (const digit of '0123456789') assert.equal(keyOf(Buffer.from(digit)), digit);
  assert.equal(keyOf(Buffer.from('\r')), 'enter');
  assert.equal(keyOf(Buffer.from('\x03')), 'end');
});

test('with no folder and no server nothing was counted: unknown, never 0; remembered programs are still counted', WIN, async () => {
  const { facts } = check();
  assert.equal((await facts({})).processes, 'unknown');
  const child = idle(process.execPath);
  try {
    const first = await facts({ serverPid: child.pid });
    assert.ok(first.processes >= 1 && first.members.includes(`${child.pid}:`), 'the server is counted (a console host may stand beside it)');
    const later = await facts({ known: first.members });
    assert.ok(later.processes >= 1 && later.members.includes(`${child.pid}:`), 'a program seen while Ruyi ran is counted when the server is gone');
  } finally { await stop(child); }
});

test('the questions are answered where scripts are forbidden, and the rights are the real ones', WIN, async () => {
  const { facts } = check();
  process.env.RUYI_CHECK_PS_POLICY = 'Restricted';
  let got;
  try { got = await facts(); } finally { delete process.env.RUYI_CHECK_PS_POLICY; }
  assert.ok(got.system?.build > 10000, 'facts arrive under the policy Restricted');
  assert.equal(typeof got.rights.elevated, 'boolean');
  assert.equal(typeof got.rights.administratorAccount, 'boolean');
  const listed = cp.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "foreach($s in 'MachinePolicy','UserPolicy','CurrentUser','LocalMachine'){\"$(Get-ExecutionPolicy -Scope $s)\"}"], { encoding: 'utf8', windowsHide: true });
  assert.equal(got.rights.executionPolicy, listed.split(/\r?\n/).find(v => v && v !== 'Undefined') || 'Restricted');
  assert.ok(Number.isInteger(got.runtime.voicesZh) && Number.isInteger(got.runtime.voicesEn), 'languages are counted, also when there is one or none');
  assert.ok(Array.isArray(got.hardware.gpus) && got.hardware.gpus.length <= 4);
});

test('a window program without a window and without WebView2 is the browser, not the window', WIN, async () => {
  const { facts } = check();
  const program = at('pkg', 'RuyiDesktop.exe');
  fs.copyFileSync(process.execPath, program);
  const child = idle(program);
  try { assert.equal((await facts({ root: path.dirname(program) })).shell, 'browser'); } finally { await stop(child); }
});

test('the ZIP that fits the folder is taken, and none when none fits', () => {
  const { chooseZip } = check();
  const { zipWrite } = require('../lib/server-internals').loadServerInternals(['zipWrite']);
  const slim = { 'app/server.js': 'server', 'a.txt': 'a' }, full = { ...slim, ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`runtime/p${i}.bin`, 'p' + i])) };
  const zip = (name, parts) => { const file = at('zips', name); fs.writeFileSync(file, zipWrite(Object.entries(parts).map(([n, data]) => ({ name: 'Ruyi/' + n, data: Buffer.from(data) })))); return file; };
  const folder = (name, parts) => { for (const [n, data] of Object.entries(parts)) fs.writeFileSync(at(name, n), data); return path.join(temp, name); };
  const zs = zip('Ruyi-v9.9.9-slim.zip', slim), zf = zip('Ruyi-v9.9.9-full.zip', full);
  const fs1 = folder('slim-folder', slim), ff = folder('full-folder', full);
  assert.equal(chooseZip([zs, zf], [fs1]).zip, zs);
  assert.equal(chooseZip([zs, zf], [ff]).zip, zf);
  assert.equal(chooseZip([zf], [fs1]), null, 'the Full ZIP is not the ZIP of a Slim folder');
  assert.equal(chooseZip([zs], [ff]), null, 'the Slim ZIP is not the ZIP of a Full folder');
  const half = folder('half', { 'a.txt': 'a' });
  const got = chooseZip([zs, zf], [half], { expect: 'full', loose: true });
  assert.deepEqual([got.zip, got.missing], [zf, 9], 'a half extracted folder is compared all the same');
});

test('a write step counts only what was written in this step', async () => {
  const { PROBES } = check();
  const work = path.dirname(at('work', 'x'));
  const sent = [];
  const ctx = { began: Date.now(), made: () => {}, workFolder: async () => work, model: { seen: { write: null }, set(values) { sent.push(values); if ('write' in values) this.seen.write = values.write; } } };
  const step = async (between) => { const m = {}; await PROBES.write.start(ctx, m); between?.(); await PROBES.write.end(ctx, m); return m; };
  const { writeText } = require(path.join(R, 'practice-model.cjs'));
  const write = () => { const { writeCode, writeName } = Object.assign({}, ...sent); fs.writeFileSync(path.join(work, writeName), writeText(writeCode)); ctx.model.seen.write = true; };
  assert.deepEqual(await step(write), { toolOk: true, fileBytesRight: true });
  assert.deepEqual(await step(), { toolOk: false, fileBytesRight: false }, 'the file of the step before does not count');
});

test('a file of the person with the same name is not written over', async () => {
  const { PROBES } = check();
  const work = path.dirname(at('work2', 'x'));
  fs.writeFileSync(path.join(work, '如意验收-练习.txt'), '这是我自己的文件');
  const sent = [];
  await PROBES.write.start({ made: () => {}, workFolder: async () => work, model: { seen: {}, set: v => sent.push(v) } }, {});
  assert.notEqual(Object.assign({}, ...sent).writeName, '如意验收-练习.txt');
});

test('every sentence a step asks to send gets a tool call from the practice model', async () => {
  const { STEPS } = check();
  const { startPracticeModel } = require(path.join(R, 'practice-model.cjs'));
  const model = await startPracticeModel({ files: { word: 'a.docx', excel: 'b.xlsx', pdf: 'c.pdf' } });
  try {
    model.set({ cloudDir: temp });
    const sentences = STEPS.steps.flatMap(s => s.send || []);
    assert.ok(sentences.length >= 10, 'the steps name their sentences');
    for (const step of STEPS.steps) for (const sentence of step.send || []) for (const lang of ['zh', 'en']) {
      assert.ok(step[lang].do.includes(sentence[lang]) || Object.values(step).some(v => v?.[lang]?.do?.includes(sentence[lang])), `${step.id}: the text shows the sentence`);
      const answer = await fetch(model.url + '/v1/chat/completions', { method: 'POST', body: JSON.stringify({ stream: false, messages: [{ role: 'user', content: sentence[lang] }], tools: [{ type: 'function', function: { name: 'tool_call' } }] }) }).then(r => r.json());
      assert.ok(answer.choices[0].message.tool_calls?.length, `${step.id} ${sentence[lang]}`);
    }
    for (const id of ['6', '7', 'A5', 'B4', 'B6', 'B7', 'C4', 'C8']) assert.ok(STEPS.steps.find(s => s.id === id).send?.length, id);
  } finally { await model.close(); }
});

test('computer C is walked as written: the old version first, then the new one is compared', () => {
  const { STEPS } = check();
  const order = STEPS.order.C;
  assert.deepEqual(order.slice(0, 8), ['1', 'C1', '4', '5', '6', '2', '3', 'C9']);
  for (const id of ['4', 'C9']) assert.ok(STEPS.steps.find(s => s.id === id).probes.includes('model'), id + ' shows the address');
  assert.ok(STEPS.steps.find(s => s.id === '3').zh.doC, 'on C the old version is closed before the new one starts');
});

test('the record is written although another program holds it open for a moment', WIN, async () => {
  const file = at('held', 'r.json'), options = { codes, never: NEVER };
  report.writeRecord(file, skeleton(), options);
  const hold = seconds => new Promise(resolve => {
    const child = cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f=[IO.File]::Open($env:HELD,'Open','Read','Read'); 'held'; Start-Sleep -Milliseconds ${seconds * 1000}; $f.Close()`], { env: { ...process.env, HELD: file }, windowsHide: true });
    const closed = new Promise(done => child.once('close', done));
    child.stdout.once('data', () => resolve({ closed }));
  });
  const next = skeleton(); next.steps[0].seconds = 6;
  const short = await hold(0.8);
  report.writeRecord(file, next, options);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).steps[0].seconds, 6);
  await short.closed;
  const long = await hold(4);
  report.writeRecord(file, next, options);   // the same text: nothing to write, so nothing fails
  next.steps[0].seconds = 7;
  assert.throws(() => report.writeRecord(file, next, options), e => ['EPERM', 'EBUSY', 'EACCES'].includes(e.code));
  await long.closed;
});

test('a result that the check itself saw otherwise is marked', () => {
  const { contradicted } = check();
  for (const m of [{ missing: 1 }, { wrongSize: 1 }, { toolOk: false }, { fileBytesRight: false }, { excelRead: 'silent' }, { shell: 'none' }, { threadsBefore: 2, threadsAfter: 1 }, { processesLeft: 1 }, { dedicatedInDocuments: false }, { backupGaps: 2 }])
    assert.equal(contradicted(m, {}), true, JSON.stringify(m));
  for (const m of [{}, { missing: 0, wrongSize: 0, toolOk: true, processesLeft: 'unknown', shell: 'browser', excelRead: 'told' }]) assert.equal(contradicted(m, {}), false, JSON.stringify(m));
  assert.equal(contradicted({ missing: 9 }, { tooLong: true }), false);
});

test('the component names and states of the server are in the table', () => {
  const table = buildCodes();
  for (const code of ['kimodo', 'motion-reference', 'exited', 'withheld', 'registered']) assert.ok(table.includes(code), code);
});

test('at the end exactly what the check made is removed', () => {
  const { cleanUp, sha } = check();
  const ours = at('made', 'ours.txt'), changed = at('made', 'changed.txt'), theirs = at('made', 'theirs.txt'), deep = at('made', 'ruyi-check-long', 'x', 'y.txt');
  for (const f of [ours, changed, theirs, deep]) fs.writeFileSync(f, 'ours');
  const made = { files: [{ path: ours, sha: sha(ours) }, { path: changed, sha: sha(changed) }], dirs: [{ path: path.join(temp, 'made', 'ruyi-check-long'), whole: true }, { path: path.join(temp, 'made'), whole: false }] };
  fs.writeFileSync(changed, 'changed by the person');
  const left = cleanUp(made);
  assert.deepEqual([ours, changed, theirs, deep].map(f => fs.existsSync(f)), [false, true, true, false]);
  assert.deepEqual(left.sort(), [path.join(temp, 'made'), changed].sort());
});

test('closed is said only when nothing of Ruyi is left, and how many are left is said before', WIN, async () => {
  const { PROBES } = check();
  // No Ruyi data here, and a home of its own for the programs this asks.
  const home = path.join(temp, 'no-ruyi-here'), keys = ['RUYI_HOME', 'HOME', 'USERPROFILE'], saved = keys.map(k => process.env[k]);
  for (const k of keys) process.env[k] = home;
  const program = at('pkg2', 'leftover.exe');
  fs.copyFileSync(process.execPath, program);
  const child = idle(program);
  try {
    const ctx = { packageDir: path.dirname(program), known: new Map(), closed: 0, left: null }, m = { threadsBefore: 1 };
    await PROBES.close.watch(ctx, m);
    assert.equal(m.processesLeft, undefined, 'something from the folder of Ruyi still runs');
    assert.ok(ctx.left >= 1);
    await stop(child);
    await PROBES.close.watch(ctx, m);
    assert.equal(m.processesLeft, 0);
    // No folder to look in and nothing seen before: nothing was counted.
    const blind = { packageDir: '', known: new Map(), closed: 0, left: null }, none = { threadsBefore: 1 };
    await PROBES.close.watch(blind, none);
    assert.equal(none.processesLeft, 'unknown');
  } finally {
    if (child.exitCode === null && child.signalCode === null) await stop(child);
    keys.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; });
  }
});

// ── the findings of the second review ─────────────────────────────────────────────────────────────────────────────────
const http = require('node:http');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// A home of its own for one test, so that nothing of this user is read or asked.
async function atHome(name, work) {
  const home = path.join(temp, name), keys = ['RUYI_HOME', 'HOME', 'USERPROFILE'], saved = keys.map(k => process.env[k]);
  fs.mkdirSync(home, { recursive: true });
  for (const k of keys) process.env[k] = home;
  try { return await work(home); } finally { keys.forEach((k, i) => { if (saved[i] === undefined) delete process.env[k]; else process.env[k] = saved[i]; }); }
}
const put = (folder, parts) => { for (const [n, data] of Object.entries(parts)) { const file = path.join(folder, n); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); } return folder; };
const ruyiZip = (file, parts) => {
  const { zipWrite } = require('../lib/server-internals').loadServerInternals(['zipWrite']);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, zipWrite(Object.entries(parts).map(([n, data]) => ({ name: 'Ruyi/' + n, data: Buffer.from(data) }))));
  return file;
};
const PACKAGE = { 'app/server.js': 'server', 'Start-Workbench.cmd': '@echo off' };
const shaOf = file => require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');

test('a text for the clipboard arrives as it is, with no invisible mark in front', WIN, async () => {
  const { clipText } = check();
  for (const text of ['http://127.0.0.1:5123', '请写一个文件', 'C:\\Users\\a b\\ruyi-check-long', 'read the samples']) assert.deepEqual(await clipText(text, true), { copied: false, text });
});

test('the practice model says what a tool really gave, and an old question is not answered again', async () => {
  const { startPracticeModel } = require(path.join(R, 'practice-model.cjs'));
  const model = await startPracticeModel({ secrets: { word: '蓝色灯塔 58' }, screenWord: '青竹555' });
  const tools = [{ type: 'function', function: { name: 'tool_call' } }];
  const say = async messages => (await fetch(model.url + '/v1/chat/completions', { method: 'POST', body: JSON.stringify({ stream: false, messages, tools }) }).then(r => r.json())).choices[0].message;
  const turn = async (question, result) => {
    const first = await say([{ role: 'user', content: question }]);
    return (await say([{ role: 'user', content: question }, first, { role: 'tool', tool_call_id: first.tool_calls[0].id, content: result }])).content;
  };
  try {
    model.set({ cloudDir: temp });
    const none = await turn('找一下深处的文件', JSON.stringify({ ok: true, root: 'C:\\' + 'x'.repeat(280), matches: [] }));
    assert.ok(!none.includes('找到了') && none.includes('没有找到'), none);
    assert.equal(model.seen.deepFound, 'silent');
    const empty = await turn('读一下深处的文件', JSON.stringify({ ok: true, path: 'C:\\' + 'x'.repeat(280), content: '' }));
    assert.ok(!empty.includes('读到了'), empty);
    assert.equal(model.seen.deepRead, 'silent');
    assert.ok((await turn('读一下深处的文件', JSON.stringify({ ok: true, path: 'C:\\' + 'x'.repeat(280), content: '这是很深的文件夹里的一个文件。\n' }))).includes('读到了：这是很深的文件夹里的一个文件'));
    assert.equal(model.seen.deepRead, 'read');
    assert.ok((await turn('找一下深处的文件', JSON.stringify({ ok: true, matches: [{ path: 'note.txt', line: 1, text: '这是很深的文件夹里的一个文件。' }] }))).includes('找到了'));
    assert.equal(model.seen.deepFound, 'read');
    assert.ok(!(await turn('读一下云上的第一份', JSON.stringify({ ok: true, content: '' }))).includes('读到了'));
    assert.equal(model.seen.cloudRead, 'silent');
    await turn('读一下云上的第二份', JSON.stringify({ ok: false, error: 'the file is in the cloud' }));
    assert.equal(model.seen.cloud2Read, 'told');
    const before = { ...model.seen };
    const later = await say([{ role: 'user', content: '看一下屏幕上的字' }, { role: 'assistant', content: '屏幕上的暗号是 青竹555。' }, { role: 'user', content: '你好，今天天气怎么样' }]);
    assert.equal(later.tool_calls, undefined);
    assert.equal(later.content, '好的，我在。');
    assert.deepEqual({ ...model.seen, requests: 0 }, { ...before, requests: 0 });
  } finally { await model.close(); }
});

test('a browser of the person is not a program of Ruyi', WIN, async () => {
  const { facts } = check();
  const desktop = at('pkg3', 'RuyiDesktop.exe'), browser = at('outside', 'msedge.exe'), other = at('outside', 'mybrowser.exe'), helper = at('outside', 'node.exe');
  for (const f of [desktop, browser, other, helper]) fs.copyFileSync(process.execPath, f);
  const code = `const cp = require('node:child_process'); for (const f of JSON.parse(process.env.KIDS)) console.log(cp.spawn(f, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true }).pid); setInterval(() => {}, 1000)`;
  const child = cp.spawn(desktop, ['-e', code], { env: { ...process.env, KIDS: JSON.stringify([browser, other, helper]) }, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  let pids = [];
  try {
    let out = '';
    for (child.stdout.on('data', d => { out += d; }); out.split('\n').filter(Boolean).length < 3;) await pause(50);
    pids = out.split('\n').filter(Boolean).map(Number);
    const got = (await facts({ root: path.dirname(desktop) })).members.split(',').map(x => Number(x.split(':')[0]));
    assert.deepEqual(pids.map(pid => got.includes(pid)), [false, false, true]);
  } finally { for (const pid of pids) try { process.kill(pid); } catch { /* gone */ } await stop(child); }
});

test('the first start is counted from the first program of the package, also one that has ended', WIN, async () => {
  const { PROBES } = check();
  await atHome('first-start', async home => {
    const pkg = put(path.join(temp, 'pkg4'), PACKAGE), installer = path.join(pkg, 'python.exe');
    fs.copyFileSync(process.execPath, installer);
    const ctx = { began: Date.now(), packageDir: pkg, known: new Map() }, m = {};
    const first = cp.spawn(installer, ['-e', 'setTimeout(() => {}, 6000)'], { windowsHide: true, stdio: 'ignore' });
    const ended = new Promise(resolve => first.once('close', resolve));
    await PROBES.start.watch(ctx, m);
    await ended;
    const server = http.createServer((q, r) => r.end('{}'));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    fs.writeFileSync(path.join(home, 'runtime.json'), JSON.stringify({ pid: process.pid, port: server.address().port, startedAt: new Date().toISOString() }));
    try { await PROBES.start.watch(ctx, m); } finally { server.close(); }
    assert.ok(m.answerSeconds >= 5, 'answerSeconds ' + m.answerSeconds);
  });
});

test('closing is watched also when Ruyi did not run at the start of the step', WIN, async () => {
  const { PROBES } = check();
  await atHome('late-close', async home => {
    const ctx = { packageDir: '', known: new Map(), closed: 0, left: null }, m = {};
    await PROBES.close.start(ctx, m);
    await PROBES.close.watch(ctx, m);
    assert.equal(m.threadsBefore, undefined);
    const server = http.createServer((q, r) => r.end(JSON.stringify(q.url === '/api/sessions' ? { sessions: [{}] } : { version: '3.5.0', config: {} })));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    fs.writeFileSync(path.join(home, 'runtime.json'), JSON.stringify({ pid: process.pid, port: server.address().port }));
    try { await PROBES.close.watch(ctx, m); } finally { server.close(); }
    assert.equal(m.threadsBefore, 1);
  });
});

test('a half extracted folder is compared with its ZIP and marked', async () => {
  const { PROBES, contradicted } = check();
  await atHome('half-home', async home => {
    const parts = { ...PACKAGE, ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`runtime/p${i}.bin`, 'p' + i])) };
    ruyiZip(path.join(home, 'Downloads', 'Ruyi-v9.9.9-full.zip'), parts);
    put(path.join(home, 'Downloads', 'Ruyi-v9.9.9-full'), { 'runtime/p0.bin': 'p0', 'runtime/p1.bin': 'p1' });
    const ctx = { record: { computer: 'A', ruyi: {}, steps: [] }, known: new Map(), hashes: new Map(), step: { id: '2', probes: ['unzip'] }, longTarget: '' }, m = {};
    await PROBES.unzip.end(ctx, m);
    assert.deepEqual([m.packageFound, m.missing, m.files], [true, 8, 10]);
    assert.equal(contradicted(m, { id: '2' }), true);
  });
  assert.equal(contradicted({ packageFound: false, zipSeen: true }, {}), true);
  assert.equal(contradicted({ packageFound: false, zipSeen: false }, {}), false);
});

test('a long target that stays empty is compared with the new ZIP, not the previous one', async () => {
  const { PROBES, currentZips } = check();
  await atHome('two-home', async home => {
    const previous = ruyiZip(path.join(home, 'Downloads', 'Ruyi-v3.4.0-full.zip'), PACKAGE);
    const next = ruyiZip(path.join(home, 'Downloads', 'Ruyi-v9.9.9-full.zip'), { ...PACKAGE, 'more.txt': 'more' });
    const target = path.join(home, 'long'); fs.mkdirSync(target);
    const ctx = { record: { computer: 'C', ruyi: {}, steps: [{ id: '2', measure: { zipSha256: shaOf(next) } }] }, known: new Map(), hashes: new Map(), step: { id: 'C3', probes: ['unzip'], tooLong: true }, longTarget: target }, m = {};
    await PROBES.unzip.end(ctx, m);
    assert.equal(m.zipSha256, shaOf(next));
    assert.deepEqual(currentZips([previous, next], '9.9.9'), [next]);
  });
});

test('what the check saw otherwise: the previous version, lost providers, nothing asked, no restart', async () => {
  const { contradicted, PROBES } = check();
  for (const [m, step] of [[{ packageKind: 'previous' }, { id: '2' }], [{ packageKind: 'previous' }, { id: '3' }], [{ versionBefore: '3.4.0', versionAfter: '3.4.0' }, { id: 'C9' }],
    [{ providersBefore: 1, providersAfter: 0 }, { id: 'C9' }], [{ asked: false }, { id: '7' }], [{ runsThere: false }, { id: 'C2' }], [{ restarted: false }, { id: 'A7' }], [{ deepFound: 'silent' }, { id: 'C4' }], [{ cloudRead: 'told' }, { id: 'B4' }]])
    assert.equal(contradicted(m, step), true, JSON.stringify([m, step]));
  for (const [m, step] of [[{ packageKind: 'previous' }, { id: 'C1' }], [{ versionBefore: '3.4.0', versionAfter: '3.5.0' }, { id: 'C9' }], [{ cloud2Read: 'told' }, { id: 'B4' }]])
    assert.equal(contradicted(m, step), false, JSON.stringify([m, step]));
  const ctx = { model: { seen: { samples: null, screen: null }, set() {} }, record: { steps: [] } };
  for (const probe of ['samples', 'screen']) { const m = {}; await PROBES[probe].end(ctx, m); assert.equal(m.asked, false, probe); }
  const step = { id: 'A7' }, restart = { record: { computer: 'A', steps: [] }, step };
  const stayed = {}; await atHome('no-ruyi-a7', async () => { await PROBES.compare.start(restart, stayed); await PROBES.compare.end(restart, stayed); });
  assert.equal(stayed.restarted, false);
  const rebooted = { askedAt: '2000-01-01T00:00:00Z' }; await atHome('no-ruyi-a7', () => PROBES.compare.end(restart, rebooted));
  assert.equal(rebooted.restarted, true);
});

// One step (or the same one again) in a program of its own, with the keys given by the test.
async function drive(name, { preset, step, redo = false }) {
  return atHome(name, async home => {
    fs.writeFileSync(path.join(home, 'runtime.json'), JSON.stringify({ pid: process.pid, port: 1, startedAt: '2026-01-01T00:00:00Z' }));
    const code = `const c = require(${JSON.stringify(path.join(R, 'check.cjs'))});
      const step = ${JSON.stringify({ id: '3', star: false, minutes: 1, probes: [], ask: [], zh: { do: 'x', see: 'y' }, ...step })};
      const ctx = { file: ${JSON.stringify(path.join(home, 'r.json'))}, record: { format: 'ruyi-check', formatVersion: 1, computer: 'A', language: 'zh', finished: false, ruyi: {}, steps: ${JSON.stringify(preset)} }, known: new Map(), hashes: new Map() };
      c.keys.open();
      (async () => { let redo = ${redo}; while (await c.runStep(ctx, step, redo)) redo = true; })().catch(e => console.log('ERR ' + e.constructor.name)).finally(() => { console.log('STEP ' + JSON.stringify(ctx.record.steps[0])); process.exit(0); });`;
    const child = cp.spawn(process.execPath, ['-e', code], { env: { ...process.env, RUYI_CHECK_POLL_MS: '100' }, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', from = 0;
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
    const closed = new Promise(resolve => child.once('close', resolve));
    return {
      async press(shape, key) {
        for (const end = Date.now() + 30000; ;) {
          const found = shape.exec(out.slice(from));
          if (found) { from += found.index + found[0].length; break; }
          if (Date.now() > end) { child.kill(); throw Error('not seen: ' + shape + '\n' + out); }
          await pause(30);
        }
        await pause(150); child.stdin.write(key);
      },
      async result() { child.stdin.end(); await closed; return JSON.parse(/STEP (.*)/.exec(out)[1]); },
    };
  });
}
const done = measure => ({ id: '3', result: 'right', reason: 'none', seconds: 1, answers: [], measure, samples: [] });

test('the mark stands only where the person said right', async () => {
  const preset = [{ ...done({ shell: 'none' }), result: 'open' }];
  let run = await drive('mark-enter', { preset });
  await run.press(/按键：/, '1'); await run.press(/按回车/, '\r');
  assert.deepEqual([(await run.result()).contradicted], [true]);
  run = await drive('mark-wrong', { preset });
  await run.press(/按键：/, '2'); await run.press(/哪里不对/, '2'); await run.press(/按回车/, '\r');
  let got = await run.result();
  assert.deepEqual([got.result, got.contradicted], ['wrong', false]);
  run = await drive('mark-skip', { preset, step: { ask: [{ id: 'said', zh: 'q', en: 'q', answers: [{ key: '1', zh: 'a', en: 'a' }] }] } });
  await run.press(/按键：/, '1'); await run.press(/\n\? /, '1'); await run.press(/按回车/, '2'); await run.press(/哪里不对/, '0');
  got = await run.result();
  assert.deepEqual([got.result, got.contradicted, got.answers], ['skip', false, []]);
});

test('to do a step again keeps what was recorded until there is a new result', async () => {
  let run = await drive('redo-keep', { preset: [done({ answerSeconds: 16 })], redo: true });
  await run.press(/不重做/, '0');
  let got = await run.result();
  assert.deepEqual([got.result, got.measure.answerSeconds], ['right', 16]);
  run = await drive('redo-stop', { preset: [done({ answerSeconds: 16 })], redo: true });
  await run.press(/不重做/, '');
  got = await run.result();
  assert.deepEqual([got.result, got.measure.answerSeconds], ['right', 16]);
  // Right, 9, right again while Ruyi keeps running: the time of the first start stays.
  run = await drive('redo-same', { preset: [{ ...done({ answerSeconds: 16, windowSeconds: 20 }), result: 'open' }] });
  await run.press(/按键：/, '1'); await run.press(/按回车/, '9'); await run.press(/按键：/, '1'); await run.press(/按回车/, '\r');
  got = await run.result();
  assert.deepEqual([got.result, got.measure.answerSeconds, got.measure.windowSeconds], ['right', 16, 20]);
});

test('nothing is removed while a program runs out of the long folder; what is not ours is named', WIN, async () => {
  const { cleanUp, othersIn, runningIn } = check();
  await atHome('clean-home', async home => {
    const top = path.join(home, 'ruyi-check-long'), deep = path.join(top, 'x');
    const zip = ruyiZip(path.join(home, 'Downloads', 'Ruyi-v9.9.9-full.zip'), PACKAGE);
    put(path.join(deep, 'Ruyi'), PACKAGE);
    put(deep, { 'note.txt': 'note', 'mine.txt': 'mine' });
    const program = path.join(deep, 'Ruyi', 'node.exe');
    fs.copyFileSync(process.execPath, program);
    const made = { files: [], dirs: [{ path: top, whole: true }], long: [deep] };
    assert.deepEqual(othersIn(made, [zip]).map(f => path.basename(f)).sort(), ['mine.txt', 'node.exe']);
    const child = cp.spawn(program, ['-e', 'setInterval(() => {}, 1000)'], { cwd: path.dirname(program), windowsHide: true, stdio: 'ignore' });
    try {
      assert.equal(await runningIn(made), true);
      const why = new Map();
      assert.deepEqual(cleanUp(made, { why }), [top]);
      assert.ok(why.get(top));
      assert.equal(fs.readFileSync(path.join(deep, 'mine.txt'), 'utf8'), 'mine');
      assert.ok(fs.existsSync(path.join(deep, 'Ruyi', 'app', 'server.js')), 'nothing is removed');
    } finally { await stop(child); }
    assert.equal(await runningIn(made), false);
    assert.deepEqual(cleanUp(made, { keepWhole: true, why: new Map() }), [top]);
    assert.ok(fs.existsSync(path.join(deep, 'mine.txt')));
    assert.deepEqual(cleanUp(made), []);
    assert.equal(fs.existsSync(top), false);
  });
});
