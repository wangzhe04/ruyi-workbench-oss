'use strict';
// 2026-12 工具逐个走查(第三轮)的回归:每条都是走查里复现过的缺陷。
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const { test, after } = require('node:test');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-tool-audit-r3-'));
const home = path.join(root, 'home'), data = path.join(home, '.ruyi-workbench');
fs.mkdirSync(data, { recursive: true });
process.env.WIN_CLAUDE_WORKBENCH_HOME = data; process.env.RUYI_HOME = data;
const srv = require(path.resolve(__dirname, '../../ruyi-workbench/app/server.js'));
const { journalRollback } = require('../lib/server-internals').loadServerInternals(['journalRollback']);
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch {} });
let n = 0;
function folder(files = {}) {
  const ws = path.join(home, 'p' + (++n)); fs.mkdirSync(ws, { recursive: true });
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true }); fs.writeFileSync(path.join(ws, name), text); }
  const call = (tool, args, turn = 1) => srv.toolCall(tool, args, { sessionId: 'sess_r3_' + n, turnSeq: turn, workingDir: ws, session: { cwd: ws }, config: {} });
  return { ws, call, read: name => fs.readFileSync(path.join(ws, name), 'utf8'), has: name => fs.existsSync(path.join(ws, name)) };
}
const hasRg = (() => { try { return cp.spawnSync('rg', ['--version']).status === 0; } catch { return false; } })();

test('file_search names the files it did not search because of their size', async () => {
  const f = folder({ 'big.txt': 'DONE\n' + 'x'.repeat(5000), 'small.txt': 'nothing' });
  const r = await f.call('file_search', { pattern: 'DONE', maxFileBytes: 4096 });
  assert.deepEqual([r.matches.length, r.skippedLargeFiles, r.skippedLargeCount], [0, ['big.txt'], 1], JSON.stringify(r));
  if (hasRg) assert.equal(r.engine, 'rg');
  const all = await f.call('file_search', { pattern: 'DONE' });
  assert.equal(all.matches.length, 1); assert.equal(all.skippedLargeFiles, undefined);
});

test('file_search shows the part of a long line that holds the match, with its column', async () => {
  const f = folder({ 'min.js': '中'.repeat(3000) + 'needle' + 'y'.repeat(3000), 'short.js': 'a needle' });
  for (const pattern of ['needle', '(?=needle)needle']) {   // the second one cannot run in rg
    const r = await f.call('file_search', { pattern, context: 1 });
    if (hasRg) assert.equal(r.engine === 'rg', pattern === 'needle');
    const long = r.matches.find(m => m.relativePath === 'min.js'), short = r.matches.find(m => m.relativePath === 'short.js');
    assert.ok(long.text.includes('needle') && long.text.length === 500, JSON.stringify(long).slice(0, 80));
    assert.deepEqual([long.column, long.textTruncated], [3001, true], pattern + ' ' + r.engine);
    assert.equal(long.context.find(row => row.match).text, long.text);
    assert.deepEqual([short.text, short.column, short.textTruncated], ['a needle', undefined, undefined]);
  }
  assert.match((await f.call('file_search', { pattern: 'a\\nb' })).patternNote, /逐行/);
});

test('file_copy copies one source to several targets; other overlaps change nothing and name both paths', async () => {
  const f = folder({ 's.txt': 'S', 'b.txt': 'B' });
  const r = await f.call('file_copy', { items: [{ from: 's.txt', to: 'a1.txt' }, { from: 's.txt', to: 'a2.txt' }] });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(f.read('a1.txt') + f.read('a2.txt'), 'SS');
  for (const items of [[{ from: 's.txt', to: 'c.txt' }, { from: 'b.txt', to: 'c.txt' }], [{ from: 's.txt', to: 'c.txt' }, { from: 'c.txt', to: 'd.txt' }]]) {
    const bad = await f.call('file_copy', { items });
    assert.equal(bad.code, 'overlapping_paths'); assert.match(bad.error, /c\.txt and .*c\.txt/); assert.equal(f.has('c.txt'), false);
  }
  const moved = await f.call('file_move', { items: [{ from: 's.txt', to: 'm1.txt' }, { from: 's.txt', to: 'm2.txt' }] });
  assert.equal(moved.code, 'overlapping_paths'); assert.equal(f.has('s.txt'), true);
  const missing = await f.call('file_delete', { paths: ['b.txt', 'gone.txt'] });
  assert.equal(missing.ok, false); assert.match(missing.hint, /gone\.txt.*没有改动任何文件/s); assert.equal(f.has('b.txt'), true);
});

test('text is not written into Office, PDF, picture or archive files; real bytes still are', async () => {
  const zip = Buffer.from('504b030414000600', 'hex'), f = folder({ 'plain.txt': 'text' });
  fs.writeFileSync(path.join(f.ws, 'real.docx'), zip); fs.writeFileSync(path.join(f.ws, 'zip-inside'), zip);
  for (const name of ['new.docx', 'new.xlsx', 'new.pdf', 'pic.png', 'real.docx', 'zip-inside']) {
    const r = await f.call('file_write', { path: name, content: '季度报告' });
    assert.equal(r.code, 'binary_format', name + JSON.stringify(r)); assert.match(r.hint, /script_run.*base64/s);
    assert.equal(f.has(name), !name.startsWith('new') && name !== 'pic.png');
  }
  assert.deepEqual(fs.readFileSync(path.join(f.ws, 'real.docx')), zip);
  const edit = await f.call('file_edit', { path: 'real.docx', oldText: '甲', newText: '乙' });
  assert.equal(edit.code, 'binary_format', JSON.stringify(edit)); assert.match(edit.hint, /script_run/);
  for (const args of [{ path: 'new.png', content: 'iVBORw0KGgo=', encoding: 'base64' }, { path: 'mini.pdf', content: '%PDF-1.1\n%%EOF' }, { path: 'logo.svg', content: '<svg/>' }, { path: 'plain.txt', content: 'PK 不是压缩包' }])
    assert.equal((await f.call('file_write', args)).ok, true, args.path);
});

test('a missed edit names only a reason that was found', async () => {
  const f = folder({ 'crlf.md': '第一行\r\n\r\n第二行:价格\r\n', 'quotes.js': 'const a = 1;\nlet s = “hi”;\n', 'mixed.txt': 'a\r\nb\nc\n' });
  const miss = async (path, oldText) => { const r = await f.call('file_edit', { path, oldText, newText: 'x' }); assert.equal(r.ok, false); return r; };
  const zh = await miss('crlf.md', '第三行');
  assert.doesNotMatch(JSON.stringify(zh), /CRLF|ASCII|形近/); assert.notEqual(zh.closest && zh.closest.line, 2, 'an empty line is not the nearest text');
  assert.match(JSON.stringify(await miss('quotes.js', 'let s = "hi";')), /形近字符/);
  assert.match(JSON.stringify(await miss('mixed.txt', 'a\nb\nz')), /混用了 CRLF/);
  assert.doesNotMatch(JSON.stringify(await miss('mixed.txt', 'zz')), /混用了 CRLF/);
});

test('file_search reads code that is a valid regex as text when the regex finds nothing', async () => {
  const f = folder({ 'src/a.js': 'handler1(req)\n', 'b.js': 'x' });
  for (const pattern of ['handler1(req)', '(?=h)?handler1(req)']) {
    const r = await f.call('file_search', { pattern });
    if (pattern === 'handler1(req)') { assert.equal(r.matches.length, 1, JSON.stringify(r)); assert.match(r.patternNote, /literal text/); }
    else assert.equal(r.matches.length, 0);
  }
  assert.equal((await f.call('file_search', { pattern: 'handler\\d' })).patternNote, undefined);
  const inFolder = await f.call('file_search', { pattern: 'handler1', glob: 'src' });
  assert.equal(inFolder.matches.length, 0); assert.match(inFolder.hint, /src\/\*\*/);
});

test('office_open and browser_open read a relative path from the work folder and say when nothing is there', async () => {
  const f = folder({ 'report.txt': 'r', 'page.html': '<p>' }), opened = [], real = cp.spawn;
  cp.spawn = (command, args) => { opened.push(args); const child = new (require('node:events').EventEmitter)(); child.unref = () => {}; child.pid = 1; setImmediate(() => child.emit('spawn')); return child; };
  try {
    for (const [tool, key] of [['office_open', 'path'], ['browser_open', 'url']]) {
      const gone = await f.call(tool, { [key]: 'gone.html' });
      assert.equal(gone.code, 'not_found', JSON.stringify(gone));
    }
    assert.equal((await f.call('browser_open', { url: require('node:url').pathToFileURL(path.join(f.ws, 'gone.html')).href })).code, 'not_found');
    assert.equal(opened.length, 0);
    assert.equal((await f.call('office_open', { path: 'report.txt' })).opened, path.join(f.ws, 'report.txt'));
    assert.equal((await f.call('browser_open', { url: 'page.html' })).opened, path.join(f.ws, 'page.html'));
    assert.ok(opened.length === 2 && opened.every(args => args.join(' ').includes(f.ws)), JSON.stringify(opened));
  } finally { cp.spawn = real; }
});

test('a relative download target is read from the work folder', async () => {
  const f = folder();
  const r = await f.call('http_download', { url: 'https://ruyi-no-such-host.invalid/a.txt', dest: 'got/a.txt' });
  assert.equal(r.ok, false); assert.doesNotMatch(JSON.stringify(r), /绝对路径/);
});

test('a batch writes its checkpoints in bulk, answers briefly, and can be undone as a whole', async () => {
  const names = Array.from({ length: 60 }, (_, i) => 'in/第' + i + '个.txt');
  const f = folder(Object.fromEntries(names.map((name, i) => [name, 'text ' + i]))), sid = 'sess_r3_' + n;
  const rename = fs.promises.rename; let indexWrites = 0;
  fs.promises.rename = function (from, to) { if (String(to).endsWith('index.json')) indexWrites += 1; return rename.apply(this, arguments); };
  let r;
  try { r = await f.call('file_move', { items: names.map((from, i) => ({ from, to: 'out/' + i + '.txt' })) }); } finally { fs.promises.rename = rename; }
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.files, 60);
  assert.deepEqual([r.names.length, r.names[0], r.names.at(-1)], [21, path.join('out', '0.txt'), '… +40']);
  assert.ok(JSON.stringify(r).length < 800, JSON.stringify(r)); assert.equal(r.checkpointWarn, undefined);
  assert.ok(indexWrites <= 4, 'journal index written ' + indexWrites + ' times');
  assert.deepEqual([f.has('in/第3个.txt'), f.read('out/3.txt')], [false, 'text 3']);
  const undone = await journalRollback(sid, 1);
  assert.deepEqual([undone.reverted.length, undone.failed], [120, []]);
  assert.deepEqual([f.read('in/第3个.txt'), f.has('out/3.txt')], ['text 3', false]);
});

test('a batch that stops half way says what is done, and keeps checkpoints for that part only', async () => {
  const f = folder({ 'a.txt': 'A', 'b.txt': 'B', 'c.txt': 'C', 'd.txt': 'D', 'old.txt': 'OLD' }), sid = 'sess_r3_' + n;
  const copy = fs.promises.copyFile;
  fs.promises.copyFile = function (from) { return String(from).endsWith('c.txt') ? Promise.reject(Object.assign(Error('locked'), { code: 'EBUSY' })) : copy.apply(this, arguments); };
  let r;
  try { r = await f.call('file_copy', { overwrite: true, items: ['a', 'b', 'c', 'd'].map(x => ({ from: x + '.txt', to: x === 'a' ? 'old.txt' : 'to/' + x + '.txt' })) }); } finally { fs.promises.copyFile = copy; }
  assert.deepEqual([r.ok, r.code, r.partial, r.files, r.names, r.failed, r.notDone], [false, 'batch_failed', true, 2, ['old.txt', path.join('to', 'b.txt')], 'c.txt', 2]);
  const undone = await journalRollback(sid, 1);
  assert.deepEqual([undone.reverted.map(x => path.basename(x.path)).sort(), undone.failed], [['b.txt', 'old.txt'], []]);
  assert.equal(f.read('old.txt'), 'OLD');
});

test('a file that somebody changes while the batch runs is not deleted, and the answer says so', async () => {
  const f = folder({ 'a.txt': 'A', 'b.txt': 'B' }), sid = 'sess_r3_' + n, rename = fs.promises.rename;
  fs.promises.rename = function (file) { if (String(file).endsWith('a.txt')) fs.writeFileSync(path.join(f.ws, 'b.txt'), 'B2'); return rename.apply(this, arguments); };
  let r; try { r = await f.call('file_delete', { paths: ['a.txt', 'b.txt'] }); } finally { fs.promises.rename = rename; }
  const undone = await journalRollback(sid, 1);
  assert.deepEqual([r.ok, r.partial, r.code, r.names], [false, true, 'workspace_file_changed', ['a.txt']], JSON.stringify(r));
  assert.deepEqual([undone.reverted.length, undone.failed, f.read('a.txt'), f.read('b.txt')], [1, [], 'A', 'B2']);
});

test('file_delete asks for a path, and takes only one way to name it', async () => {
  const f = folder({ 'a.txt': '1', 'd/x.txt': '2' });
  assert.equal((await f.call('file_delete', {})).code, 'invalid_request');
  assert.equal((await f.call('file_delete', { path: 'a.txt', paths: ['d'] })).code, 'invalid_request'); assert.equal(f.has('a.txt'), true);
  assert.match((await f.call('file_delete', { path: 'd' })).hint, /recursive:true/);
  assert.match((await f.call('file_copy', { from: 'd', to: 'e' })).hint, /recursive:true/);
});

test('a name Windows cannot write is refused as such and leaves nothing behind', { skip: process.platform !== 'win32' }, async () => {
  const f = folder({ 'a.txt': '1' });
  for (const name of ['a?b.txt', 'ads.txt:hid', 'x|y.txt']) {
    assert.equal((await f.call('file_write', { path: name, content: 'z' })).code, 'invalid_name', name);
    assert.equal((await f.call('file_copy', { from: 'a.txt', to: name })).code, 'invalid_name', name);
  }
  assert.deepEqual(fs.readdirSync(f.ws), ['a.txt']);
});

test('the file limit of the scanners counts only files they scan', async () => {
  const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['aa' + i + '.txt', 'x']));
  const f = folder({ ...many, 'z.js': 'eval(x); document.write(y);\n', 'z.html': '<script src="https://one.example/a.js"></script>\n<p>\n<link rel="stylesheet" href="https://two.example/b.css">\n' });
  const review = await f.call('code_review_scan', { maxFiles: 20 });
  assert.equal(review.scannedFiles, 2); assert.equal(review.truncated, undefined); assert.ok(review.findings.some(x => x.relativePath === 'z.js'));
  const audit = await f.call('frontend_audit', { maxFiles: 20 });
  const asset = audit.issues.find(x => x.id === 'external-asset');
  assert.deepEqual([asset.count, asset.lines, asset.hosts], [2, [1, 3], ['one.example', 'two.example']], JSON.stringify(asset));
});

test('code_review_scan finds keys by their form and does not repeat the secret', async () => {
  const id = 'AKIA' + 'QWERTYUIOP123456', value = 'zz9-Plural-Z-Alpha-42-17';
  const f = folder({ 'a.js': `const a = '${id}';\nconst password = '${value}';\n`, 'k.py': 'K = """-----BEGIN RSA PRIVATE KEY-----"""\n', '.env': `API_KEY=${value}\nNAME=plain\n`, '.env.local': `export DB_PASSWORD=${value}\n`, 'b.js': `API_KEY=${value}\n` });
  const r = await f.call('code_review_scan', {});
  const found = r.findings.filter(x => x.id === 'hardcoded-secret').map(x => x.relativePath + ':' + x.line).sort();
  assert.deepEqual(found, ['.env.local:1', '.env:1', 'a.js:1', 'a.js:2', 'k.py:1'], JSON.stringify(r.findings));
  assert.ok(!JSON.stringify(r).includes(id) && !JSON.stringify(r).includes(value));
});

test('a syntax error names the file of the user, with its line', async () => {
  const f = folder({ 'bad.js': 'const a = 1;\nconst b = ;\n', 'bad.mjs': 'export const a = 1;\n\nlet = = 2;\n' });
  for (const [name, line] of [['bad.js', 2], ['bad.mjs', 3]]) {
    const r = await f.call('code_check', { path: name });
    assert.equal(r.valid, false, JSON.stringify(r)); assert.equal(r.line, line);
    assert.ok(r.error.includes(name) && /SyntaxError/.test(r.error)); assert.doesNotMatch(r.error, /ruyi-syntax|node:internal|Node\.js v|\r/);
  }
});

test('reading past the end says how long the file is', async () => {
  const f = folder({ 'a.txt': 'one\ntwo\n' });
  assert.match((await f.call('file_read', { path: 'a.txt', lineOffset: 9 })).hint, /共 2 行/);
  assert.match((await f.call('file_read', { path: 'a.txt', offset: 90 })).hint, /共 8 字符/);
});

test('the text of a web page is not cut by tags inside comments or scripts', () => {
  const page = '<html><head><title>T</title><!-- old </head> junk --></head><body><script>var s = "<!--";</script><p>First words of the page.</p><!-- note --><p>Last words.</p></body></html>';
  const { text } = srv.extractMainText(page);
  assert.ok(text.includes('First words') && text.includes('Last words')); assert.doesNotMatch(text, /-->|junk|note/);
});

test('copying or moving over a file too large to undo stops first, alone and in a batch', async () => {
  const f = folder({ 's.txt': 'S', 't.txt': 'T', 'big.bin': Buffer.alloc(6 * 1024 * 1024, 'q') }), size = () => fs.statSync(path.join(f.ws, 'big.bin')).size;
  for (const tool of ['file_copy', 'file_move']) for (const args of [{ from: 's.txt', to: 'big.bin' }, { items: [{ from: 't.txt', to: 'new.txt' }, { from: 's.txt', to: 'big.bin' }] }]) {
    const r = await f.call(tool, { ...args, overwrite: true });
    assert.deepEqual([r.code, size(), f.has('s.txt'), f.has('t.txt'), f.has('new.txt')], ['overwrite_not_undoable', 6 * 1024 * 1024, true, true, false], JSON.stringify(r));
  }
  const asked = await srv.toolCall('file_copy', { from: 's.txt', to: 'big.bin', overwrite: true }, { sessionId: 'sess_r3_asked', turnSeq: 1, workingDir: f.ws, session: { cwd: f.ws }, config: {}, effectivePermissionMode: 'default' });
  assert.equal(asked.ok, true, JSON.stringify(asked)); assert.equal(f.read('big.bin'), 'S');
});

test('no secret of a reported line is shown, and settings that only look like one are left alone', async () => {
  const f = folder({ 'a.js': "const c = { password: 'aaaa1111', token: 'bbbb2222' };\nconst k = 'sk-live-0123456789abcdef'; // TODO rotate\n",
    '.env': 'AWS_SECRET_ACCESS_KEY=abcd1234abcd1234abcd\nTOKEN_URL=https://auth.corp.com/oauth2\n' + 'token'.repeat(20000) + '\n', 'app.env.js': 'token = computeToken(x1)\n',
    'pgp.txt.sh': '-----BEGIN PGP PRIVATE KEY BLOCK-----\n' });
  const started = Date.now(), r = await f.call('code_review_scan', {}), text = JSON.stringify(r);
  assert.ok(Date.now() - started < 3000);
  for (const secret of ['aaaa1111', 'bbbb2222', '0123456789abcdef', 'abcd1234']) assert.equal(text.includes(secret), false, secret);
  assert.ok(text.includes('sk-…('));
  assert.deepEqual(r.findings.filter(x => x.id === 'hardcoded-secret').map(x => x.relativePath + ':' + x.line).sort(), ['.env:1', 'a.js:1', 'pgp.txt.sh:1']);
});

test('validateSyntax on a type without a checker writes the file and says that it was not checked', async () => {
  const f = folder();
  const w = await f.call('file_write', { path: 'a.md', content: '# one\n', validateSyntax: true });
  assert.deepEqual([w.ok, w.syntaxChecked, f.read('a.md')], [true, false, '# one\n'], JSON.stringify(w));
  const e = await f.call('file_edit', { path: 'a.md', oldText: 'one', newText: 'two', validateSyntax: true });
  assert.deepEqual([e.ok, e.syntaxChecked, f.read('a.md')], [true, false, '# two\n'], JSON.stringify(e));
  const bad = await f.call('file_write', { path: 'a.json', content: '{', validateSyntax: true });
  assert.deepEqual([bad.ok, f.has('a.json')], [false, false]);
});

test('a type without a checker is written unchecked at any size', async () => {
  const f = folder(), w = await f.call('file_write', { path: 'big.md', content: '# one\n'.repeat(200000), validateSyntax: true });
  assert.deepEqual([w.ok, w.syntaxChecked], [true, false], JSON.stringify(w));
});

test('data_profile names broken rows instead of counting on in silence', async () => {
  const f = folder({ 'a.csv': 'id,name\r\n1,"x\r\ny"\r\n2,b,EXTRA\r\n3\r\n4,"open\r\n5,c\r\n', 'ok.csv': 'id,name\n1,"a,b"\n2,c\n' });
  const r = await f.call('data_profile', { path: 'a.csv' });
  assert.deepEqual(r.problems.rows, [{ line: 4, fields: 3 }, { line: 5, fields: 1 }], JSON.stringify(r.problems));
  assert.deepEqual([r.problems.wrongFieldCount, r.problems.unclosedQuoteLine], [2, 6]);
  const fine = await f.call('data_profile', { path: 'ok.csv' }); assert.equal(fine.problems, undefined);
  assert.match(JSON.stringify(fine), /"max":2,"sum":3,"mean":1\.5/);
});

test('a one-shot command that ends with a failing program is not reported as fine', { skip: process.platform !== 'win32' }, async () => {
  const f = folder({ 'fail.js': 'process.exit(3)', 'fine.js': 'console.error("note")' }), code = async command => { const r = await f.call('powershell_run', { command }); return [r.ok, r.code]; };
  assert.deepEqual(await code('node fail.js'), [false, 3]);
  assert.deepEqual(await code('node fail.js | Select-Object -Last 5'), [false, 3]);
  assert.deepEqual(await code('node fail.js; "after"'), [true, 0]);
  assert.deepEqual(await code('node fine.js'), [true, 0]);
  // An exit code of an earlier statement is not the result of the last one, and robocopy says 1 for files copied.
  assert.deepEqual(await code('cmd /c exit 1\nif ($LASTEXITCODE -ge 8) { throw "bad" }'), [true, 0]);
  assert.deepEqual(await code('node fail.js\nRemove-Item nope.txt -ErrorAction SilentlyContinue'), [true, 0]);
  assert.deepEqual(await code('$exe = "node"; & $exe fail.js # the last one'), [false, 3]);
  fs.mkdirSync(path.join(f.ws, 'from')); fs.writeFileSync(path.join(f.ws, 'from', 'a.txt'), 'a');
  assert.deepEqual(await code('robocopy from to'), [true, 0]);
  const strict = await f.call('powershell_run', { command: 'Set-StrictMode -Version Latest; $ErrorActionPreference="Stop"; "done"; Remove-Item nope -ErrorAction SilentlyContinue' });
  assert.deepEqual([strict.ok, strict.code, strict.stderr || ''], [true, 0, '']);
  const s = await f.call('script_run', { code: 'node fail.js' }); assert.deepEqual([s.ok, s.code], [false, 3]);
  const asked = await f.call('powershell_run', { command: '$n = Read-Host "name"; "hello $n"' });
  assert.match(asked.warning || '', /Read-Host/, JSON.stringify(asked)); assert.match(asked.hint, /shell_send/);
  assert.match((await f.call('script_run', { code: '$n = Read-Host "name"; "hello $n"' })).warning || '', /Read-Host/);
  assert.equal((await f.call('powershell_run', { command: '[Console]::Error.WriteLine("run it with -NonInteractive"); "x"' })).warning, undefined);
});

test('a background command can be waited for to its end, and its output holds no serialized progress', { skip: process.platform !== 'win32' }, async () => {
  const f = folder();
  const s = await f.call('shell_start', { command: '"one"; Start-Sleep -Milliseconds 700; Write-Progress "busy"; "two"' }); assert.equal(s.ok, true, JSON.stringify(s));
  const r = await f.call('shell_poll', { shellId: s.shellId, waitFor: 'exit' });
  assert.deepEqual([r.running, r.exitCode], [false, 0]); assert.match(r.output, /one\r?\ntwo/); assert.doesNotMatch(r.output, /CLIXML|<Objs/);
});

test('a short limit of file_read is explained as characters', async () => {
  const f = folder({ 'a.txt': 'line of text\n'.repeat(200) });
  assert.match((await f.call('file_read', { path: 'a.txt', limit: 40 })).hint, /字符数.*lineLimit/);
  assert.doesNotMatch((await f.call('file_read', { path: 'a.txt', limit: 900 })).hint, /字符数/);
});

test('an answer in Chinese reaches the program that asks for it, and a command in Chinese still runs', { skip: process.platform !== 'win32' }, async () => {
  const f = folder({ 'ask.js': 'const r=require("readline").createInterface({input:process.stdin,output:process.stdout});r.question("name: ",a=>{console.log("got "+a);process.exit();});',
    'quiet.js': 'process.stdin.once("data",d=>{console.log("got "+String(d).trim());process.exit();});console.log("ready");' });
  const s = await f.call('shell_start', { shellId: 'r3ask' }); assert.equal(s.ok, true, JSON.stringify(s));
  const send = async (input, more) => (await f.call('shell_send', { shellId: 'r3ask', input, timeoutMs: 20000, ...more })).output;
  const until = async text => { for (let i = 0; i < 100; i++) { const out = (await f.call('shell_poll', { shellId: 'r3ask' })).output; if (text.test ? text.test(out) : out.includes(text)) return out; await new Promise(r => setTimeout(r, 100)); } return (await f.call('shell_poll', { shellId: 'r3ask' })).output; };
  try {
    await send('Write-Output "你好"'); assert.match(await until('你好'), /你好/);
    // Output without a line end puts the prompt behind it. That is still the prompt.
    await send('Write-Host -NoNewline abc'); await until(/\nabcPS [^\n]*> ?$/); await send('Write-Output "再见"'); assert.match(await until(/\n再见\r?\n/), /\n再见/);
    await send('node ask.js'); await until('name: '); await send('张三'); assert.match(await until(/got .*\s+PS [^\n]*> ?$/), /got 张三/);
    await send('node quiet.js'); await until('ready'); await send('李四', { raw: true }); assert.match(await until('got 李四'), /got 李四/);
  } finally { const k = await f.call('shell_kill', { shellId: 'r3ask' }); assert.equal(k.ok, true); }
});

test('http_request returns a page that fits a conversation and does not guess the size of the rest', async () => {
  const big = 'x'.repeat(3000000), server = require('node:http').createServer((q, s) => { s.setHeader('content-type', 'text/plain'); if (q.url === '/big') { s.setHeader('content-length', big.length); s.end(big); } else s.end('y'.repeat(50000)); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const at = 'http://127.0.0.1:' + server.address().port;
  try {
    const f = folder(), b = await f.call('http_request', { url: at + '/big' }), m = await f.call('http_request', { url: at + '/mid' });
    assert.deepEqual([b.body.length, b.truncated, b.totalChars, b.totalBytes], [40000, true, undefined, 3000000]);
    assert.deepEqual([m.body.length, m.totalChars], [40000, 50000]);
  } finally { server.closeAllConnections(); server.close(); }
});
