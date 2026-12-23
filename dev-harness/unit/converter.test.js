'use strict';
// The converter for encrypted data: every sealed form becomes the plain file again, the source is never written, and
// whatever cannot be opened is named instead of being lost.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib'), cp = require('node:child_process');
const M = require('../lib/sealed-data-maker'), { census } = require('../lib/work-data-seed'), CONVERT = path.join(__dirname, '..', '..', 'ruyi-workbench', 'converter', 'convert.cjs');
const { run, explain } = require(CONVERT), { ASIDE, MARK, REPORT } = require('../../ruyi-workbench/converter/lib/engine.cjs');
const code = suffix => error => { assert.equal(error.code, 'converter.' + suffix, error.stack); assert.ok(!/^没有完成：/.test(explain(error)), 'no plain text for ' + suffix); return true; };

function world(t, options) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 转换-'))), base = path.join(dir, 'data 数据'); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); fs.mkdirSync(base);
  const made = M.sealedFolder(base, options), to = path.join(dir, '新 数据'); let before = JSON.stringify([...census(base)]);
  return { dir, base, to, ...made, convert: (request = {}, extra = {}) => run({ from: base, to, ...request }, { unprotect: M.unprotect, ...extra }), mark: () => { before = JSON.stringify([...census(base)]); }, untouched: () => assert.equal(JSON.stringify([...census(base)]), before, 'the source changed') };
}
function same(w, to = w.to, { except = [] } = {}) {
  for (const [rel, want] of w.plain) { if (except.includes(rel)) continue; const got = fs.readFileSync(path.join(to, ...rel.split('/'))); if (want.gunzip) assert.equal(zlib.gunzipSync(got).toString(), want.gunzip, rel); else assert.ok(got.equals(want), rel); }
}
const extra = (w, to = w.to) => [...census(to).keys()].filter(rel => !w.plain.has(rel) && !['config.json', 'config.json.prev', 'data-origin-v1.json', REPORT].includes(rel));

test('every sealed form becomes the plain file again, with and without generations', async t => {
  for (const generation of [true, false]) {
    const w = world(t, { generation }), report = await w.convert(); same(w); w.untouched(); assert.deepEqual(extra(w).filter(rel => !rel.startsWith(ASIDE)), []);
    for (const name of ['config.json', 'config.json.prev']) assert.equal(JSON.parse(fs.readFileSync(path.join(w.to, name))).workDataEncryptionV1, false); assert.ok(!fs.existsSync(path.join(w.to, 'work-data-key-v1.json')) && !fs.existsSync(path.join(w.to, '.work-data')));
    assert.deepEqual([report.unreadable, report.misplaced, report.attachments, report.skillVersions], [[], [], 1, 2]); assert.deepEqual(report.aside, [{ path: 'uploads/file_2/halb.bin', reason: 'never-finished' }]);
    assert.equal(report.wasEncrypted, true); assert.ok(fs.readFileSync(path.join(w.to, REPORT), 'utf8').includes(fs.realpathSync.native(w.base)));
    assert.ok(!/"workData"\s*:\s*[23]/.test([...census(w.to).keys()].filter(rel => !/^(?:uploads|not-converted)|note\.md|plain\.md/.test(rel)).map(rel => fs.readFileSync(path.join(w.to, rel), 'latin1')).join('')), 'nothing sealed is left');
  }
});

test('works next to the data come along, and the place of chats is written down', async t => {
  const w = world(t); fs.mkdirSync(w.base + '-components/voice', { recursive: true }); fs.writeFileSync(w.base + '-components/voice/a.wav', 'laut'); await w.convert();
  assert.equal(fs.readFileSync(w.to + '-components/voice/a.wav', 'utf8'), 'laut'); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.to, 'data-origin-v1.json'))).roots, [w.base, w.root]);
});

test('an old recovery package opens the folder when the key file does not, and can be converted on its own', async t => {
  const w = world(t), file = path.join(w.dir, 'paket.ruyi-backup'); fs.writeFileSync(file, M.packageOf(w.base));
  for (const [body, why] of [['{"schema":1', 'key_file_damaged'], [null, 'key_missing']]) { if (body === null) fs.rmSync(path.join(w.root, 'work-data-key-v1.json')); else fs.writeFileSync(path.join(w.root, 'work-data-key-v1.json'), body); await assert.rejects(w.convert(), code(why)); }
  await assert.rejects(w.convert({}, { unprotect: () => { throw Object.assign(Error('x'), { code: 'converter.key_locked' }); } }), code('key_missing'));
  await assert.rejects(w.convert({ keyPackage: file, password: 'falsch falsch' }), code('password_or_package')); await assert.rejects(w.convert({ keyPackage: file }), code('password_needed'));
  await w.convert({ keyPackage: file, password: M.PASSWORD }); same(w);
  const alone = path.join(w.dir, 'nur paket'); await run({ package: file, to: alone, password: M.PASSWORD }); same(w, alone); assert.deepEqual(fs.readdirSync(w.dir).filter(name => /package|incomplete/.test(name)), []);
  const other = path.join(w.dir, 'fremd'); fs.writeFileSync(other, M.packageOf(w.base, { instanceId: 'd'.repeat(32) })); await assert.rejects(run({ from: w.base, to: path.join(w.dir, 'x'), keyPackage: other, password: M.PASSWORD }), code('package_other_folder'));
  fs.writeFileSync(other, '{"kind":"ruyi-data-backup"}'); await assert.rejects(run({ package: other, to: path.join(w.dir, 'x'), password: 'y' }), code('package_unknown'));
});

test('a record that does not open stops the job by name; going on keeps the original apart', async t => {
  const w = world(t), rel = 'sessions/sess_one.json', file = path.join(w.root, ...rel.split('/')), body = fs.readFileSync(file, 'utf8'), ciphertext = JSON.parse(body).envelope.ciphertext, damaged = body.replace(ciphertext, (ciphertext[0] === 'A' ? 'B' : 'A') + ciphertext.slice(1)); fs.writeFileSync(file, damaged);
  await assert.rejects(w.convert(), error => { code('unreadable')(error); assert.deepEqual(error.params.files, [{ path: rel, reason: 'record_not_opened' }]); return true; }); assert.deepEqual(fs.readdirSync(w.dir), ['data 数据']);
  const report = await w.convert({ acceptUnreadable: true }); assert.equal(report.unreadable.length, 1); assert.equal(fs.readFileSync(path.join(w.to, ASIDE, ...rel.split('/')), 'utf8'), damaged); assert.ok(!fs.existsSync(path.join(w.to, ...rel.split('/')))); same(w, w.to, { except: [rel] });
});

test('damage of every kind is seen: a cut file, a lost piece, exchanged rows, a missing attachment part', async t => {
  const cases = {
    'sessions/index.json': body => body.slice(0, body.length - 40), 'checkpoints/sess_one/index.json': body => body.split('\n').filter((line, n) => n !== 3).join('\n'), 'agent-runs/sess_one/run_one.events.ndjson': body => body.replace(/"b":\[/, '"b":[{"i":0},'),
    'playbooks/Mein 剧本.json': body => { const lines = body.split('\n'); return lines[0] + '\n'; },
  };
  const w = world(t); for (const [rel, edit] of Object.entries(cases)) { const file = path.join(w.root, ...rel.split('/')); fs.writeFileSync(file, edit(fs.readFileSync(file, 'utf8'))); }
  const upload = fs.readdirSync(path.join(w.root, 'uploads')).filter(name => /^[a-f0-9]{32}$/.test(name)).map(name => path.join(w.root, 'uploads', name)).find(dir => fs.existsSync(path.join(dir, fs.readdirSync(dir)[0], 'manifest.json'))); fs.rmSync(path.join(upload, fs.readdirSync(upload)[0], 'part-000001.json'));
  const report = await w.convert({ acceptUnreadable: true }), named = new Set(report.unreadable.map(row => row.path)); for (const rel of Object.keys(cases)) assert.ok(named.has(rel), rel); assert.ok(named.has('uploads/file_1/报告 一.bin'), 'by its real name, once'); assert.equal(named.size, 5); assert.ok([...census(w.to).keys()].some(rel => /^not-converted\/uploads\/.*\/manifest\.json$/.test(rel)), 'its sealed parts are kept'); same(w, w.to, { except: [...Object.keys(cases), 'uploads/file_1/报告 一.bin'] });
  assert.ok(!fs.existsSync(path.join(w.to, 'uploads', 'file_1', '报告 一.bin')), 'no half attachment under its real name');
  // Rows in another order open, because each is whole; the report says that their place is wrong.
  const v = world(t), file = path.join(v.root, 'sessions', 'sess_one.messages.ndjson'), rows = fs.readFileSync(file, 'utf8').split('\n'); fs.writeFileSync(file, [rows[1], rows[0], ...rows.slice(2)].join('\n')); assert.deepEqual((await v.convert()).misplaced, ['sessions/sess_one.messages.ndjson']);
});

test('normal remains of a crash do not stop anything', async t => {
  const w = world(t), messages = path.join(w.root, 'sessions', 'sess_one.messages.ndjson'), sealed = fs.readFileSync(messages, 'utf8').split('\n')[0]; fs.appendFileSync(messages, sealed.slice(0, 200));
  w.write('sessions/sess_two.json.corrupt-1', M.whole('x', { purpose: 'session', scopeId: 'sessions', recordId: 'sess_two' })); w.write('memory/_usage-v1.json.77.0123abcd.tmp', 'halb');
  const report = await w.convert(); same(w); assert.ok(report.aside.some(row => row.reason === 'cut-row')); assert.ok(fs.existsSync(path.join(w.to, ASIDE, 'sessions', 'sess_two.json.corrupt-1'))); assert.equal(report.unreadable.length, 0);
});

test('an unfinished maintenance job does not matter: the manifest decides, and the report names the job', async t => {
  for (const phase of ['prepared', 'candidate', 'key-ready', 'published', 'complete', 'retiring']) {
    const w = world(t); w.write('.work-data/maintenance-v1.json', JSON.stringify({ schema: 1, operation: 'disable', phase }), w.base); w.write('.work-data/generations/' + 'b2'.repeat(24) + '/config.json', '{"half":"made"}', w.base);
    const report = await w.convert(); same(w); assert.deepEqual(report.unfinished, { operation: 'disable', phase }); assert.ok(fs.readFileSync(path.join(w.to, REPORT), 'utf8').includes('没做完的维护作业')); assert.equal(JSON.parse(fs.readFileSync(path.join(w.to, 'config.json'))).half, undefined);
  }
  const w = world(t); w.write('.work-data/active-v1.json', '{"id":', w.base); await assert.rejects(w.convert(), code('manifest_damaged'));
});

test('skill versions in several places come once each, different ones side by side', async t => {
  const w = world(t), stamp = '2026-11-01T10-00-00-000Z'; w.write(`.work-data/skill-backups/plain-v1/x/y/archive`, M.skillBox(stamp, 'One', { 'SKILL.md': 'alt', 'sub/x.md': 'y' }), w.base); w.write(`.work-data/skill-backups/representations-v1/${'c'.repeat(48)}/z/capsule/archive`, M.skillBox(stamp, 'one', { 'SKILL.md': 'anders' }), w.base);
  const report = await w.convert(); same(w); assert.equal(report.skillVersions, 3); assert.equal(fs.readFileSync(path.join(w.to, 'migrations', 'skill-backups', stamp, 'one~2', 'SKILL.md'), 'utf8'), 'anders');
});

test('nothing is overwritten, nothing is written into the source, and a full or changed disk is noticed', async t => {
  const w = world(t); fs.mkdirSync(w.to); fs.writeFileSync(path.join(w.to, 'mine'), 'x'); await assert.rejects(w.convert(), code('target_not_empty')); await assert.rejects(w.convert({ to: path.join(w.base, 'inside') }), code('target_in_source')); fs.rmSync(w.to, { recursive: true });
  await assert.rejects(w.convert({}, { onProgress: row => { if (row.phase === 'checking') fs.writeFileSync(path.join(w.root, 'usage', '2026-12.jsonl'), 'changed meanwhile'); } }), code('source_changed'));
  await assert.rejects(w.convert({}, { onProgress: row => { if (row.phase === 'checking' && !row.files) fs.writeFileSync(path.join(w.to + '.incomplete', 'skills', 'one', 'SKILL.md'), 'other'); } }), code('written_differs')); assert.deepEqual(fs.readdirSync(w.dir), ['data 数据']);
});

test('killed or cancelled at any time, the source is whole, nothing has the final name, and the next run works', async t => {
  const w = world(t, { big: 6 * 1024 * 1024 }), lock = path.join(w.root, 'work-data-key-v1.json'); fs.rmSync(lock); w.mark(); const file = path.join(w.dir, 'p'); fs.writeFileSync(file, M.packageOf(w.base)); let killed = 0;
  for (const wait of [0, 60, 150, 300, 500]) {
    const child = cp.spawn(process.execPath, [CONVERT, '--job'], { stdio: ['pipe', 'pipe', 'inherit'] }), first = new Promise(resolve => { child.stdout.once('data', resolve); child.once('close', resolve); });
    child.stdin.write(JSON.stringify({ from: w.base, to: w.to, keyPackage: file, password: M.PASSWORD }) + '\n'); await first; await new Promise(resolve => setTimeout(resolve, wait)); if (child.exitCode === null) killed++; child.kill('SIGKILL'); await new Promise(resolve => child.once('close', resolve)); if (fs.existsSync(w.to)) { same(w); fs.rmSync(w.to, { recursive: true }); }
  }
  assert.ok(killed > 1, 'the process was still at work'); w.untouched(); const child = cp.spawn(process.execPath, [CONVERT, '--job'], { stdio: ['pipe', 'pipe', 'inherit'] }); let out = ''; child.stdout.on('data', part => { out += part; if (out.includes('converting')) child.stdin.end(); });
  child.stdin.write(JSON.stringify({ from: w.base, to: w.to, keyPackage: file, password: M.PASSWORD }) + '\n'); await new Promise(resolve => child.once('close', resolve)); const left = fs.existsSync(w.to + '.incomplete') ? fs.readdirSync(w.to + '.incomplete') : []; assert.ok(!left.length || left.includes(MARK), 'an unfinished folder keeps its mark to the end: ' + left);
  fs.rmSync(w.to + '.incomplete', { recursive: true, force: true }); fs.mkdirSync(w.to + '.incomplete'); fs.writeFileSync(path.join(w.to + '.incomplete', MARK), ''); // killed while the mark was written
  fs.rmSync(w.to, { recursive: true, force: true }); await w.convert({ keyPackage: file, password: M.PASSWORD }); same(w); w.untouched(); assert.deepEqual(fs.readdirSync(w.dir).filter(name => name.includes('incomplete')), []); assert.ok(!fs.existsSync(path.join(w.to, MARK)));
  fs.mkdirSync(w.to + ' 2.incomplete'); fs.writeFileSync(path.join(w.to + ' 2.incomplete', 'foreign'), 'x'); await assert.rejects(run({ from: w.base, to: w.to + ' 2', keyPackage: file, password: M.PASSWORD }), code('target_not_empty')); assert.ok(fs.existsSync(path.join(w.to + ' 2.incomplete', 'foreign')));
});

test('while Ruyi uses the folder the converter refuses, and Ruyi cannot start while it converts', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), { lock } = require('../../ruyi-workbench/converter/lib/disk.cjs'), release = await lock(w.base); await assert.rejects(w.convert(), code('folder_in_use')); await w.convert({ lockHeld: true }); await release();
  // The same name that app/src/01g uses, or the two would not see each other.
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'src', '01g-server-ownership.js'), 'utf8'), own = new Function('require', source + '\nreturn ServerOwnership;')(require), held = await own.acquire([w.base]); fs.rmSync(w.to, { recursive: true }); await assert.rejects(w.convert(), code('folder_in_use')); await held.release(); await w.convert();
});

// ── the way for someone whose Ruyi does not start any more ──────────────────────────────────────────────────────────
const CMD = path.join(__dirname, '..', '..', 'ruyi-workbench', 'Convert-Encrypted-Data.cmd');
// Runs the .cmd as Windows does, in a home folder of its own. answers: [what it asks, what the user types].
function launch(w, args, answers = []) {
  const home = path.join(w.dir, 'Benutzer 用户'); fs.mkdirSync(home, { recursive: true }); const env = { ...process.env, USERPROFILE: home, HOME: home }; for (const name of Object.keys(env)) if (/^(?:RUYI_HOME|WIN_CLAUDE_WORKBENCH_HOME)$/i.test(name)) delete env[name];
  const child = cp.spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"' + [CMD, ...args].map(part => `"${part}"`).join(' ') + '"'], { env, windowsHide: true, windowsVerbatimArguments: true, stdio: ['pipe', 'pipe', 'pipe'] }); let out = '', at = 0; const left = [...answers];
  const seen = part => { out += part; while (left.length) { const hit = out.indexOf(left[0][0], at); if (hit < 0) break; at = hit + left[0][0].length; child.stdin.write(left.shift()[1] + '\r\n'); if (!left.length) child.stdin.end(); } }; if (!left.length) child.stdin.end(); child.stdout.setEncoding('utf8').on('data', seen); child.stderr.setEncoding('utf8').on('data', seen);
  const timer = setTimeout(() => child.stdin.end(), 100000); return new Promise(resolve => child.once('close', exit => { clearTimeout(timer); resolve({ exit, out, home, unasked: left.map(row => row[0]) }); }));
}
// Where the next start of Ruyi looks for its data, asked from the program's own first module.
function nextStart(home) {
  const boot = path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'src', '00-boot.js'), env = { ...process.env, USERPROFILE: home, HOME: home }; for (const name of Object.keys(env)) if (/^(?:RUYI_HOME|WIN_CLAUDE_WORKBENCH_HOME)$/i.test(name)) delete env[name];
  const done = cp.spawnSync(process.execPath, ['-e', `const fs=require('fs');new Function('require','process','__dirname','module','exports',fs.readFileSync(${JSON.stringify(boot)},'utf8').replace(/^#!.*/,'')+';console.log(JSON.stringify(resolveDataRootUncached()))')(require,process,${JSON.stringify(path.dirname(path.dirname(boot)))},{exports:{}},{})`], { env, encoding: 'utf8', windowsHide: true }); assert.equal(done.status, 0, done.stderr); return JSON.parse(done.stdout.trim().split('\n').at(-1));
}

test('the .cmd converts with options only, and the next start uses the new folder', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), file = path.join(w.dir, 'paket 1.ruyi-backup'), secret = path.join(w.dir, 'pw.txt'); fs.writeFileSync(file, M.packageOf(w.base)); fs.writeFileSync(secret, M.PASSWORD + '\r\n'); fs.writeFileSync(path.join(w.root, 'work-data-key-v1.json'), '{"schema":1'); w.mark();
  const broken = await launch(w, ['--yes', '--from', w.base, '--to', w.to]); assert.equal(broken.exit, 1, broken.out); assert.match(broken.out, /密钥文件损坏。请提供/); assert.ok(!fs.existsSync(w.to));
  const done = await launch(w, ['--yes', '--from', w.base, '--to', w.to, '--key-package', file, '--password-file', secret, '--switch']); assert.equal(done.exit, 0, done.out); assert.match(done.out, /转换完成，已逐个核对/); same(w); w.untouched(); assert.equal(nextStart(done.home), w.to);
});

test('the .cmd asks for everything it needs, step by step', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), file = path.join(w.dir, 'paket 1.ruyi-backup'); fs.writeFileSync(file, M.packageOf(w.base)); fs.writeFileSync(path.join(w.root, 'work-data-key-v1.json'), '{"schema":1'); w.mark();
  const done = await launch(w, [], [['数据文件夹（', w.base], ['转换到哪个新文件夹', w.to], ['完整恢复包文件（', `"${file}"`], ['恢复包口令（', 'falsch falsch'], ['恢复包口令（', M.PASSWORD], ['下次打开如意时就用新的数据', '']]);
  assert.equal(done.exit, 0, done.out); assert.deepEqual(done.unasked, []); assert.ok(!done.out.includes(M.PASSWORD)); same(w); w.untouched(); assert.equal(nextStart(done.home), w.to);
});

// ── found by the independent review of 3.2 ──────────────────────────────────────────────────────────────────────────
test('links keep working in the new folder, and one into the data points to its new place', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), far = path.join(w.dir, 'andere platte'), put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
  put(path.join(far, 'skill', 'SKILL.md'), 'mein skill'); put(path.join(far, 'werke', 'voice', 'lied.wav'), 'lied'); put(path.join(far, 'mehr', 'x'), 'x'); fs.symlinkSync(path.join(far, 'skill'), path.join(w.root, 'skills', 'mine'), 'junction'); fs.symlinkSync(path.join(w.root, 'usage'), path.join(w.root, 'skills', 'innen'), 'junction');
  fs.symlinkSync(path.join(far, 'werke'), w.base + '-components', 'junction'); fs.symlinkSync(path.join(far, 'mehr'), path.join(far, 'werke', 'mehr'), 'junction');
  const report = await w.convert(); assert.equal(fs.readFileSync(path.join(w.to, 'skills', 'mine', 'SKILL.md'), 'utf8'), 'mein skill'); assert.equal(fs.readlinkSync(path.join(w.to, 'skills', 'innen')).replace(/\\$/, ''), path.join(w.to, 'usage'));
  assert.equal(fs.readFileSync(path.join(w.to + '-components', 'voice', 'lied.wav'), 'utf8'), 'lied', 'works behind a link are copied'); assert.ok(!fs.lstatSync(w.to + '-components').isSymbolicLink()); assert.equal(fs.readFileSync(path.join(w.to + '-components', 'mehr', 'x'), 'utf8'), 'x');
  assert.deepEqual(report.links.map(row => [row.path, row.kept]).sort(), [['mehr', true], ['skills/innen', true], ['skills/mine', true]]); assert.match(fs.readFileSync(path.join(w.to, REPORT), 'utf8'), /skills\/mine →/); same(w);
});

test('keys locked to another Windows account are locked again with the package, or set aside and named', async t => {
  const vaultKey = require('node:crypto').randomBytes(32), id = 'ab'.repeat(16), binding = { connectionId: 'c', platform: 'qq', appId: 'a', tenantId: 't', botUserId: '' }, domains = [];
  // "gone:" stands for a protection of another account. The data's own key opens.
  const unprotect = async (bytes, domain) => { if (bytes.subarray(0, 5).toString() === 'gone:') throw Object.assign(Error('no'), { code: 'converter.key_locked' }); domains.push(domain.toString()); return M.unprotect(bytes); }, protect = async (bytes, domain) => { domains.push(domain.toString()); return Buffer.concat([Buffer.from('locked:'), bytes]); }, gone = Buffer.from('gone:x').toString('base64');
  const make = () => { const w = world(t); fs.writeFileSync(path.join(w.root, 'credential-vault-v1.json'), JSON.stringify({ schema: 1, instanceId: id, protectedKey: gone, records: [{ r: 1 }] })); fs.writeFileSync(path.join(w.root, 'external-bot-credentials.json'), JSON.stringify({ schema: 1, records: [{ binding, revision: 'r', cipher: gone, present: ['botSecret'] }] })); fs.mkdirSync(path.join(w.root, 'privacy-scopes')); fs.writeFileSync(path.join(w.root, 'privacy-scopes', 'a.json'), '{}'); const config = JSON.parse(fs.readFileSync(path.join(w.root, 'config.json'))); fs.writeFileSync(path.join(w.root, 'config.json'), JSON.stringify({ ...config, credentialRefsV1: { slots: [1] } })); w.mark(); return w; };
  const w = make(), report = await w.convert({}, { unprotect, protect }); assert.deepEqual(report.locked, ['vault', 'bots']); const names = [...census(w.to).keys()].filter(rel => rel.startsWith('locked-from-backup/')).sort(); assert.deepEqual(names, ['config.json.prev', 'credential-vault-v1.json', 'external-bot-credentials.json', 'privacy-scopes/a.json'].map(rel => 'locked-from-backup/' + rel));
  assert.ok(!fs.existsSync(path.join(w.to, 'credential-vault-v1.json'))); assert.equal(JSON.parse(fs.readFileSync(path.join(w.to, 'config.json'))).credentialRefsV1, undefined); assert.match(fs.readFileSync(path.join(w.to, REPORT), 'utf8'), /锁在原来的 Windows 账户/); w.untouched();
  // The package brings both keys.
  const v = make(), file = path.join(v.dir, 'p'); fs.writeFileSync(file, M.packageOf(v.base, { keys: [{ purpose: 'credential', instanceId: id, master: vaultKey }], extras: [{ type: 'external-bot-credentials', sourcePath: 'external-bot-credentials.json', data: Buffer.from(JSON.stringify({ schema: 1, records: [{ binding, revision: 'r', present: ['botSecret'], values: { botSecret: 'geheim' } }] })) }] }));
  const back = await v.convert({ keyPackage: file, password: M.PASSWORD }, { unprotect, protect }); assert.deepEqual([back.locked, back.relocked], [[], ['vault', 'bots']]); const vault = JSON.parse(fs.readFileSync(path.join(v.to, 'credential-vault-v1.json'))), bots = JSON.parse(fs.readFileSync(path.join(v.to, 'external-bot-credentials.json')));
  assert.ok(Buffer.from(vault.protectedKey, 'base64').subarray(7).equals(vaultKey)); assert.deepEqual(vault.records, [{ r: 1 }]); assert.equal(Buffer.from(bots.records[0].cipher, 'base64').subarray(7).toString(), '{"botSecret":"geheim"}'); assert.ok(JSON.parse(fs.readFileSync(path.join(v.to, 'config.json'))).credentialRefsV1); assert.ok(domains.includes('ruyi.credential-vault.v1:' + id) && domains.includes('ruyi.external-bot-credentials.v1:' + JSON.stringify(binding)));
  same(v, v.to, { except: ['config.json'] });
});

test('Windows itself locks a key again and opens it', { skip: process.platform !== 'win32' }, async () => {
  const D = require('../../ruyi-workbench/converter/lib/disk.cjs'), key = require('node:crypto').randomBytes(32), domain = Buffer.from('synthetic'), locked = await D.protect(key, domain); assert.ok(!locked.equals(key)); assert.ok((await D.unprotect(locked, domain)).equals(key)); await assert.rejects(D.unprotect(locked, Buffer.from('anders')), code('key_locked'));
});

test('a damaged attachment catalog makes its attachments a loss that is named, not a harmless rest', async t => {
  const w = world(t), catalog = path.join(w.root, 'uploads', '_catalog-attachments-v1.json'), text = fs.readFileSync(catalog, 'utf8');
  for (const broken of [() => fs.writeFileSync(catalog, text.slice(0, -30)), () => fs.rmSync(catalog)]) {
    broken(); await assert.rejects(w.convert(), code('unreadable')); const report = await w.convert({ acceptUnreadable: true }); assert.equal(report.unreadable.filter(row => row.reason === 'catalog_lost').length, 1); assert.equal(report.aside.filter(row => row.reason === 'never-finished').length, 1);
    assert.ok([...census(w.to).keys()].some(rel => /^not-converted\/uploads\/.*manifest\.json$/.test(rel))); fs.rmSync(w.to, { recursive: true });
  }
});

test('a whole last row without line end, a sealed copy under another name and an impossible name are kept and named', async t => {
  const w = world(t), rows = path.join(w.root, 'sessions', 'sess_one.messages.ndjson'); fs.appendFileSync(rows, M.row('{"role":"user","content":"ALLERLETZTE"}', M.session('sess_one', 'messages', 3)).trimEnd());
  w.write('sessions/sess_one.json.bak', M.whole('{"kopie":true}', { purpose: 'session', scopeId: 'sessions', recordId: 'sess_one', schema: 2 }));
  const report = await w.convert(); assert.equal(fs.readFileSync(path.join(w.to, ASIDE, 'sessions', 'sess_one.messages.ndjson.last-row'), 'utf8'), '{"role":"user","content":"ALLERLETZTE"}'); assert.ok(report.aside.some(row => row.reason === 'last-row')); same(w);
  assert.equal(fs.readFileSync(path.join(w.to, 'sessions', 'sess_one.json.bak'), 'utf8'), '{"kopie":true}'); assert.ok(report.misplaced.includes('sessions/sess_one.json.bak'));
  if (process.platform !== 'win32') return; cp.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[IO.File]::WriteAllText($env:B+'\\usage\\cut'+[char]0xD83D+'.txt','HALF')"], { env: { ...process.env, B: w.root }, windowsHide: true }); fs.rmSync(w.to, { recursive: true });
  await assert.rejects(w.convert(), error => { assert.equal(error.params.files[0].reason, 'name_invalid'); return code('unreadable')(error); }); assert.equal((await w.convert({ acceptUnreadable: true })).unreadable.length, 1); same(w);
});

test('a link into a folder that is renamed or removed brings its content; the current content wins over older one', { skip: process.platform !== 'win32' }, async t => {
  // As in "move back": the data was restored elsewhere, the old usual place gets the name of the new folder.
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 链接-'))); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); const put = (rel, body) => { const file = path.join(dir, ...rel.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); }, read = rel => fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8'), link = (from, to) => { fs.mkdirSync(path.dirname(path.join(dir, from)), { recursive: true }); fs.symlinkSync(path.join(dir, to), path.join(dir, from), 'junction'); };
  put('usual/config.json', '{"old":1}'); put('usual/uploads/a.png', 'only here'); put('usual/agent-worktrees/w/alt.txt', 'old tree'); put('usual-components/voice/alt.wav', 'old works'); put('restored/config.json', '{"new":1}'); put('restored-components/x.wav', 'x'); put('far/trees/w/neu.txt', 'new tree'); put('far/voice/neu.wav', 'new works'); link('restored/uploads', 'usual/uploads'); link('restored/agent-worktrees', 'far/trees'); link('restored-components/voice', 'far/voice'); link('usual/uploads/kreis', 'usual'); link('restored/skills/schleife', 'restored/skills');
  const report = await run({ from: path.join(dir, 'restored'), to: path.join(dir, 'usual.incoming'), works: path.join(dir, 'usual.incoming-components'), final: path.join(dir, 'usual'), finalWorks: path.join(dir, 'usual-components'), worksFrom: path.join(dir, 'restored-components'), extra: [path.join(dir, 'usual')], purpose: 'move' });
  fs.rmSync(path.join(dir, 'usual'), { recursive: true }); fs.rmSync(path.join(dir, 'usual-components'), { recursive: true }); fs.renameSync(path.join(dir, 'usual.incoming'), path.join(dir, 'usual')); fs.renameSync(path.join(dir, 'usual.incoming-components'), path.join(dir, 'usual-components'));
  assert.equal(read('usual/uploads/a.png'), 'only here'); assert.equal(read('usual/agent-worktrees/w/neu.txt'), 'new tree'); assert.equal(read('usual/agent-worktrees/w/alt.txt'), 'old tree'); assert.equal(read('usual-components/voice/neu.wav'), 'new works'); assert.equal(read('usual-components/voice/alt.wav'), 'old works'); assert.equal(read('usual/config.json'), '{"new":1}');
  assert.deepEqual(report.links.map(row => [row.path, row.kept, !!row.copied]).sort(), [['agent-worktrees', true, true], ['skills/schleife', true, false], ['uploads', true, true], ['uploads/kreis', false, false], ['voice', true, true]]);
});

test('sealed rows under another name are opened, a second key folder gets a free name, our own mark is no work', async t => {
  const w = world(t), gone = Buffer.from('gone:x').toString('base64'); w.write('sessions/sess_one.messages.ndjson.bak', M.row('{"n":0}', M.session('sess_one', 'messages', 0)) + '{"n":1}\n'); w.write('credential-vault-v1.json', JSON.stringify({ schema: 1, instanceId: 'ab'.repeat(16), protectedKey: gone, records: [] })); w.write('locked-from-backup/credential-vault-v1.json', 'first');
  fs.mkdirSync(w.base + '-components'); fs.writeFileSync(path.join(w.base + '-components', MARK), '{}'); fs.writeFileSync(path.join(w.base + '-components', 'a.wav'), 'a');
  const report = await w.convert({}, { unprotect: async (bytes, domain) => { if (bytes.toString() === 'gone:x') throw Object.assign(Error('no'), { code: 'converter.key_locked' }); return M.unprotect(bytes, domain); } }); assert.equal(fs.readFileSync(path.join(w.to, 'sessions', 'sess_one.messages.ndjson.bak'), 'utf8'), '{"n":0}\n{"n":1}\n'); assert.ok(report.misplaced.includes('sessions/sess_one.messages.ndjson.bak'));
  assert.equal(report.lockedIn, 'locked-from-backup-2'); assert.equal(fs.readFileSync(path.join(w.to, 'locked-from-backup', 'credential-vault-v1.json'), 'utf8'), 'first'); assert.ok(fs.existsSync(path.join(w.to, 'locked-from-backup-2', 'credential-vault-v1.json'))); assert.deepEqual(fs.readdirSync(w.to + '-components'), ['a.wav']);
});

test('sealed records behind a link are opened; links and odd names in the work trees of the start folder are not forgotten', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), far = path.join(w.dir, 'andere platte'); fs.mkdirSync(far); for (const name of ['uploads', 'memory']) { fs.renameSync(path.join(w.root, name), path.join(far, name)); fs.symlinkSync(path.join(far, name), path.join(w.root, name), 'junction'); }
  const tree = path.join(w.base, 'agent-worktrees', 'wt1'); fs.mkdirSync(tree, { recursive: true }); fs.writeFileSync(path.join(tree, 'file.txt'), 'x'); fs.mkdirSync(path.join(w.dir, 'lib')); fs.writeFileSync(path.join(w.dir, 'lib', 'l.txt'), 'lib'); fs.symlinkSync(path.join(w.dir, 'lib'), path.join(tree, 'lib'), 'junction');
  const report = await w.convert(); same(w); assert.equal(report.attachments, 1); assert.ok(!fs.lstatSync(path.join(w.to, 'uploads')).isSymbolicLink()); assert.equal(fs.readFileSync(path.join(w.to, 'agent-worktrees', 'wt1', 'lib', 'l.txt'), 'utf8'), 'lib'); assert.deepEqual(report.links.map(row => [row.path, !!row.copied]).sort(), [['agent-worktrees/wt1/lib', false], ['memory', true], ['uploads', true]]);
  cp.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[IO.File]::WriteAllText($env:B+'\\cut'+[char]0xD83D+'.txt','HALF')"], { env: { ...process.env, B: tree }, windowsHide: true }); fs.rmSync(w.to, { recursive: true }); await assert.rejects(w.convert(), code('unreadable'));
});
