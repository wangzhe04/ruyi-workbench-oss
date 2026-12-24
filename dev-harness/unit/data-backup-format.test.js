'use strict';
// The backup file of 3.2: what is written can be read back, and nothing damaged, cut off or hostile is taken for a backup.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises');
const os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), cp = require('node:child_process'), zlib = require('node:zlib');
const { loadDataBackup } = require('../lib/data-backup-modules');
const { DataBackupFormat: F } = loadDataBackup(['DataBackupFormat']);
const PASSWORD = '口令 synthetic 2026', sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const LONG = 'data/' + '很长的文件夹名字/'.repeat(30) + '文件 名.txt';

function scratch(t) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-backup-format-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; }
const sample = () => new Map([['data/a.txt', Buffer.from('eins')], ['data/leer', Buffer.alloc(0)], [LONG, Buffer.from('文字 '.repeat(400))],
  ['data/' + 'x'.repeat(96) + '.b', crypto.createHash('shake256', { outputLength: 3 * 1024 * 1024 + 17 }).update('b').digest()], ['components/voice/r.wav', Buffer.alloc(512, 7)]]);
async function* tar(files, { index, end = true, extra = [], manifest = {} } = {}) {
  yield F.entry(F.MANIFEST, JSON.stringify({ kind: F.KIND, format: 1, ...manifest }), 0);
  const rows = new Map();
  for (const [name, bytes] of [...files, ...extra]) { yield F.header(name, bytes.length, 1700000000123); yield bytes; yield F.padding(bytes.length); }
  for (const [name, bytes] of files) rows.set(name, { size: bytes.length, sha256: sha(bytes), mtimeMs: 1700000000123 });
  const text = Buffer.from(index ? index(rows) : F.indexText(rows, ['data/empty folder'], []));
  yield F.entry(F.INDEX, text, 0);
  if (end) { const parsed = (() => { try { return F.parseIndex(text); } catch { return { files: new Map(), bytes: 0, sha256: '' }; } })();
    yield F.entry(F.END, JSON.stringify({ files: parsed.files.size, bytes: parsed.bytes, index: parsed.sha256 }), 0); }
  yield F.tarEnd();
}
const code = suffix => error => { assert.equal(error.code, 'data_backup.' + suffix, error.stack); return true; };

test('a backup is read back exactly, with and without a password', async t => {
  const dir = scratch(t), files = sample();
  for (const password of [undefined, PASSWORD]) {
    const file = path.join(dir, password ? 'p' : 'n'); await F.write(file, tar(files), { password });
    const seen = new Map();
    const result = await F.walk(file, { password, visit: async row => { seen.set(row.name, await row.bytes()); } });
    assert.deepEqual([...seen.keys()], [...files.keys()]); for (const [name, bytes] of files) assert.ok(seen.get(name).equals(bytes), name);
    assert.deepEqual(result.index.directories, ['data/empty folder']); assert.equal(result.index.files.get('data/a.txt').mtimeMs, 1700000000123);
    await F.verify(file, { password });
    assert.equal((await F.probe(file)).encrypted, !!password);
    if (password) assert.ok(!fs.readFileSync(file).includes('ruyi-backup/index'));
  }
});

test('the plain file opens with the tar that comes with Windows', { skip: process.platform !== 'win32' }, async t => {
  const dir = scratch(t), tool = path.join(process.env.SystemRoot || process.env.SYSTEMROOT, 'System32', 'tar.exe'), unpack = async (name, files) => { await F.write(path.join(dir, name), tar(files)); fs.mkdirSync(path.join(dir, name + ' out')); return cp.spawnSync(tool, ['-xf', name, '-C', name + ' out'], { cwd: dir, encoding: 'latin1' }); };
  const equal = (name, files) => { for (const [rel, bytes] of files) assert.ok(fs.readFileSync(path.join(dir, name + ' out', ...rel.split('/'))).equals(bytes), rel); }, plain = sample(); plain.delete(LONG);
  const one = await unpack('b.tar.gz', plain); assert.equal(one.status, 0, one.stderr); equal('b.tar.gz', plain);
  // This tar turns every name into the code page of the computer. Where that has no Chinese (an English Windows) it leaves such
  // files out and says so; the archive is right all the same, and everything else is unpacked.
  const chinese = new Map([...plain, ['data/中 文/名.txt', Buffer.from('x')]]), two = await unpack('c.tar.gz', chinese);
  if (two.status === 0) equal('c.tar.gz', chinese); else { assert.match(two.stderr, /empty or unreadable filename/); equal('c.tar.gz', plain); }
  assert.ok((await F.verify(path.join(dir, 'c.tar.gz'))).index.files.has('data/中 文/名.txt'));
});

test('the list of the files may be larger than any other entry', { timeout: 120000 }, async t => {
  // 70 MB; above 64 MB it was refused as damaged, after everything had been written. Empty folders need no entry each.
  const dir = scratch(t), file = path.join(dir, 'x'), rows = new Map([['data/a', { size: 0, sha256: sha(''), mtimeMs: 1 }]]), wide = 'data/' + 'ordner mit einem langen namen/'.repeat(25), folders = Array.from({ length: 110000 }, (_, i) => wide + i);
  async function* body() {
    yield F.entry(F.MANIFEST, JSON.stringify({ kind: F.KIND, format: 1 }), 0); for (const name of rows.keys()) yield F.header(name, 0, 1);
    const text = F.indexText(rows, folders, []); assert.ok(Buffer.byteLength(text) > 66 * 1024 * 1024); yield F.entry(F.INDEX, text, 0); yield F.entry(F.END, JSON.stringify({ files: rows.size, bytes: 0, index: sha(text) }), 0); yield F.tarEnd();
  }
  await F.write(file, body()); assert.equal((await F.verify(file)).index.directories.length, folders.length);
  // One endless line is no list.
  const endless = path.join(dir, 'y'); await F.write(endless, tar(sample(), { index: () => '{"p":"data/' + 'x'.repeat(2 * 1024 * 1024) })); await assert.rejects(F.verify(endless), code('damaged'));
});

test('a later entry with the same path counts, and a dropped path is explained', async t => {
  const dir = scratch(t), file = path.join(dir, 'x'), files = new Map([['data/a', Buffer.from('new')]]);
  async function* body() {
    yield F.entry(F.MANIFEST, JSON.stringify({ kind: F.KIND, format: 1 }), 0);
    yield F.entry('data/a', 'old', 0); yield F.entry('data/gone', 'gone', 0); yield F.entry('data/a', 'new', 0);
    const text = F.indexText(new Map([['data/a', { size: 3, sha256: sha('new'), mtimeMs: 1 }]]), [], ['data/gone']);
    yield F.entry(F.INDEX, text, 0); yield F.entry(F.END, JSON.stringify({ files: 1, bytes: 3, index: sha(text) }), 0); yield F.tarEnd();
  }
  await F.write(file, body()); const { index } = await F.verify(file); assert.deepEqual([...index.files.keys()], [...files.keys()]);
});

test('wrong password, damage and a missing end are told apart and always refused', async t => {
  const dir = scratch(t), good = path.join(dir, 'good'), plain = path.join(dir, 'plain'); await F.write(good, tar(sample()), { password: PASSWORD }); await F.write(plain, tar(sample()));
  await assert.rejects(F.verify(good, { password: PASSWORD + 'x' }), code('password_wrong')); await assert.rejects(F.verify(good), code('password_needed'));
  const change = async (from, name, edit) => { const file = path.join(dir, name); await fsp.writeFile(file, edit(fs.readFileSync(from))); return file; };
  const flip = at => bytes => { const copy = Buffer.from(bytes); copy[at < 0 ? copy.length + at : at] ^= 1; return copy; };
  await assert.rejects(F.verify(await change(good, 'f1', flip(5000)), { password: PASSWORD }), code('damaged'));
  await assert.rejects(F.verify(await change(good, 'f2', flip(40)), { password: PASSWORD }), error => /^data_backup\.(damaged|password_wrong|format_newer)$/.test(error.code));
  for (const cut of [30, 700, 1024 * 1024 + 900]) await assert.rejects(F.verify(await change(good, 'c' + cut, b => b.subarray(0, b.length - cut)), { password: PASSWORD }), error => /^data_backup\.(truncated|damaged)$/.test(error.code));
  // A cut exactly between two frames is still seen: only the last frame carries the end mark.
  const line = fs.readFileSync(good).indexOf(10) + 1; await assert.rejects(F.verify(await change(good, 'cf', b => b.subarray(0, line + 4 + 1024 * 1024 + 16)), { password: PASSWORD }), code('truncated'));
  for (const cut of [10, 4000]) await assert.rejects(F.verify(await change(plain, 'pc' + cut, b => b.subarray(0, b.length - cut))), error => /^data_backup\.(truncated|damaged)$/.test(error.code));
  await assert.rejects(F.verify(await change(plain, 'pf', flip(20000))), error => /^data_backup\.(truncated|damaged)$/.test(error.code));
  const noEnd = path.join(dir, 'ne'); await F.write(noEnd, tar(sample(), { end: false })); await assert.rejects(F.verify(noEnd), code('truncated'));
  await fsp.writeFile(path.join(dir, 'other'), zlib.gzipSync('hello')); await assert.rejects(F.verify(path.join(dir, 'other')), error => /^data_backup\./.test(error.code));
  await fsp.writeFile(path.join(dir, 'text'), 'hello'); await assert.rejects(F.verify(path.join(dir, 'text')), code('not_a_backup'));
});

test('content that differs from the index, extra entries and hostile names are refused', async t => {
  const dir = scratch(t); let n = 0; const make = async options => { const file = path.join(dir, 'h' + n++); await F.write(file, tar(sample(), options)); return file; };
  await assert.rejects(F.verify(await make({ index: rows => F.indexText(new Map([...rows].map(([k, v]) => [k, k === 'data/a.txt' ? { ...v, sha256: sha('zwei') } : v])), [], []) })), code('damaged'));
  await assert.rejects(F.verify(await make({ extra: [['data/extra', Buffer.from('x')]] })), code('damaged'));
  for (const name of ['data/../../evil', '../evil', '/abs', 'C:/x', 'data/a:stream', 'data/a//b', 'data/a\\b', 'other/x'])
    await assert.rejects(F.walk(await make({ extra: [[name, Buffer.from('x')]] })), code('damaged'), name);
  await assert.rejects(F.walk(await make({ index: rows => F.indexText(new Map([...rows, ['data/A.TXT', rows.get('data/a.txt')]]), [], []) })), code('names_collide'));
  await assert.rejects(F.walk(await make({ manifest: { format: 2 } })), code('format_newer'));
});

test('a failed or cancelled write leaves an error, never a file that verifies', async t => {
  const dir = scratch(t), file = path.join(dir, 'x'), stop = new AbortController();
  async function* endless() { yield F.entry(F.MANIFEST, '{}', 0); for (;;) { yield Buffer.alloc(65536); await new Promise(r => setImmediate(r)); stop.abort(); } }
  await assert.rejects(F.write(file, endless(), { signal: stop.signal }), { name: 'AbortError' }); await assert.rejects(F.verify(file));
  await assert.rejects(F.write(file, tar(sample())), { code: 'EEXIST' });
});
