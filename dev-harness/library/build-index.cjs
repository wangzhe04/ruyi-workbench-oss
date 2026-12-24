#!/usr/bin/env node
'use strict';
// L0 of the local library: reads the invented documents of make-corpus.py, builds the index and says what it costs.
//   node build-index.cjs <corpus> <work> [--limit n]
// Leaves <work>/index.sqlite, <work>/texts.ndjson (the stored text for the comparison "file_search with stored text") and
// <work>/figures.json. The reader is the one of the product (native-file-read.py --search), 60 documents per process.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), os = require('node:os'), { Worker } = require('node:worker_threads');
const READER = path.resolve(__dirname, '../../ruyi-workbench/resources/native-file-read.py'), DOCUMENT = /\.(docx|xlsx|pptx|pdf)$/i;

function open(file) {
  const worker = new Worker(path.join(__dirname, 'library-worker.cjs')), waiting = new Map(); let next = 0;
  worker.on('message', ({ id, value, error }) => { const row = waiting.get(id); waiting.delete(id); if (error) row.reject(Object.assign(Error(error.message), error)); else row.resolve(value); });
  worker.on('error', error => { for (const row of waiting.values()) row.reject(error); waiting.clear(); });
  const ask = (op, more = {}) => new Promise((resolve, reject) => { const id = ++next; waiting.set(id, { resolve, reject }); if ('id' in more || 'op' in more) { waiting.delete(id); return reject(Error('id and op belong to the message')); } worker.postMessage({ id, op, ...more }); });
  return ask('open', { file }).then(() => ({ ask, worker, end: async () => { await ask('close'); await worker.terminate(); } }));
}
function walk(root) {
  const out = [], go = dir => { for (const row of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, row.name); if (row.isDirectory()) go(full); else if (row.isFile()) out.push(full); } };
  go(root); return out.sort();
}
// Python that has the PDF library. The product starts it with -I, where a library in the user's own folder is not found; so here without.
function python() {
  for (const [exe, pre] of [[process.env.RUYI_BUNDLED_PYTHON, []], ['py', ['-3.13']], ['python', []], ['python3', []]]) if (exe && cp.spawnSync(exe, [...pre, '-c', 'import pdfplumber'], { windowsHide: true }).status === 0) return [exe, pre];
  throw Error('no Python with pdfplumber');
}
let peak = 0;   // the highest memory a reader reached, as it reports itself
function readDocuments([exe, pre], files, seconds) {
  return new Promise((resolve, reject) => {
    const code = "import sys,runpy\nsys.argv=sys.argv[1:]\ntry:\n  runpy.run_path(sys.argv[0],run_name='__main__')\nexcept SystemExit: pass\ntry:\n  import ctypes,ctypes.wintypes as w\n  class C(ctypes.Structure): _fields_=[('cb',w.DWORD),('f',w.DWORD)]+[(n,ctypes.c_size_t) for n in 'peak ws a b c d page ppage'.split()]\n  c=C(); c.cb=ctypes.sizeof(c); ctypes.windll.kernel32.GetCurrentProcess.restype=w.HANDLE\n  ctypes.windll.psapi.GetProcessMemoryInfo(w.HANDLE(ctypes.windll.kernel32.GetCurrentProcess()),ctypes.byref(c),c.cb); print('#peak',c.peak,flush=True)\nexcept Exception: pass";
    const child = cp.execFile(exe, [...pre, '-B', '-X', 'utf8', '-c', code, READER, '--search', JSON.stringify({ seconds })], { windowsHide: true, maxBuffer: 512 * 1024 * 1024 }, (error, stdout) => {
      if (error && !stdout) return reject(error); const found = new Map();
      for (const line of String(stdout).split('\n')) { if (line.startsWith('#peak')) { peak = Math.max(peak, Number(line.slice(6))); continue; } try { const row = JSON.parse(line); found.set(row.path, row); } catch { /* the last line can be half */ } }
      resolve(found);
    });
    child.stdin.end(JSON.stringify(files.map(file => [file, 1])));
  });
}
async function build(corpus, work, { limit = Infinity } = {}) {
  fs.mkdirSync(work, { recursive: true }); const file = path.join(work, 'index.sqlite'), stored = path.join(work, 'texts.ndjson'); for (const name of [file, file + '-wal', file + '-shm', stored]) fs.rmSync(name, { force: true });
  const root = path.join(corpus, 'files'), late = path.join(corpus, 'late'), started = Date.now(), all = [...walk(root), ...(fs.existsSync(late) ? walk(late) : [])].slice(0, limit), exe = python(), library = await open(file), store = fs.createWriteStream(stored);
  const nameOf = full => path.relative(corpus, full).replaceAll('\\', '/').replace(/^(?:files|late\/[a-z]+)\//, ''), time = { read: 0, index: 0 }, codes = {}; let characters = 0, first = 0;
  const batches = []; for (let i = 0; i < all.length; i += 60) batches.push(all.slice(i, i + 60));
  for (const [n, batch] of batches.entries()) {
    let at = Date.now(); const texts = await readDocuments(exe, batch.filter(name => DOCUMENT.test(name)), 300), rows = [];
    for (const full of batch) {
      const stat = fs.statSync(full), got = DOCUMENT.test(full) ? texts.get(full) || { code: 'time_limit' } : { text: fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '') };
      const plain = String(got.text || '').split('\n').filter(line => !/^## (?:Page \d+$|Sheet "|[\w./-]+\.xml$)/.test(line)).join('');   // a scan has page marks and nothing else
      const row = { path: nameOf(full), size: stat.size, mtime: stat.mtimeMs, changed: stat.mtime.toISOString().slice(0, 10), text: /\S/.test(plain) ? got.text : null, why: got.code || 'no_text', notRead: got.notRead, headings: got.headings };
      if (row.text === null) codes[row.why] = (codes[row.why] || 0) + 1; else characters += row.text.length; rows.push(row); if (!full.startsWith(late)) store.write(JSON.stringify({ path: row.path, text: row.text, why: row.why, notRead: row.notRead, headings: row.headings }) + '\n');
    }
    time.read += Date.now() - at; at = Date.now(); await library.ask('put', { rows }); time.index += Date.now() - at; if (!n) first = Date.now() - started; if (n % 20 === 0) console.log(`${(n + 1) * 60} of ${all.length}, ${Math.round((Date.now() - started) / 1000)} s`);
  }
  // What was deleted or withdrawn after it had been read.
  const gone = all.filter(full => full.startsWith(late)).map(nameOf); if (gone.length) await library.ask('remove', { paths: gone });
  const before = fs.statSync(file).size; let at = Date.now(); await library.ask('tidy'); const tidy = Date.now() - at, stats = await library.ask('stats'); await library.end(); await new Promise(done => store.end(done));
  const figures = { files: all.length, characters, seconds: Math.round((Date.now() - started) / 1000), readSeconds: Math.round(time.read / 1000), indexSeconds: Math.round(time.index / 1000), tidySeconds: Math.round(tidy / 1000), firstSearchAfterMs: first, bytesBeforeTidy: before, bytes: fs.statSync(file).size, sourceBytes: all.reduce((sum, name) => sum + fs.statSync(name).size, 0), readerPeakMB: Math.round(peak / 1048576), programPeakMB: Math.round(process.resourceUsage().maxRSS / 1024), unread: codes, ...stats, load: os.loadavg()[0] || undefined, node: process.version };
  fs.writeFileSync(path.join(work, 'figures.json'), JSON.stringify(figures, null, 1)); return figures;
}
// Documents that ran out of time on a busy computer are read once more; everything else stays as it is.
async function again(corpus, work) {
  const stored = path.join(work, 'texts.ndjson'), rows = fs.readFileSync(stored, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)), late = rows.filter(row => row.why === 'time_limit'), library = await open(path.join(work, 'index.sqlite')), exe = python(), started = Date.now();
  const batches = []; for (let i = 0; i < late.length; i += 15) batches.push(late.slice(i, i + 15)); let done = 0;
  await Promise.all(Array.from({ length: 2 }, async () => { for (let batch; (batch = batches.shift());) { const files = batch.map(row => path.join(corpus, 'files', ...row.path.split('/'))), texts = await readDocuments(exe, files, 120);
    for (const [n, row] of batch.entries()) { const got = texts.get(files[n]); if (!got || !/\S/.test(String(got.text || ''))) { if (got?.code) row.why = got.code; continue; } const stat = fs.statSync(files[n]); Object.assign(row, { text: got.text, why: '', notRead: got.notRead, headings: got.headings }); await library.ask('put', { rows: [{ path: row.path, size: stat.size, mtime: stat.mtimeMs, changed: stat.mtime.toISOString().slice(0, 10), text: got.text, notRead: got.notRead, headings: got.headings }] }); done++; } } }));
  fs.writeFileSync(stored, rows.map(row => JSON.stringify(row) + '\n').join('')); const stats = await library.ask('stats'); await library.end(); return { late: late.length, read: done, seconds: Math.round((Date.now() - started) / 1000), ...stats };
}
module.exports = { open, build, again, walk, python, readDocuments };
if (require.main === module && process.argv.includes('--again')) again(path.resolve(process.argv[2]), path.resolve(process.argv[3])).then(figures => console.log(JSON.stringify(figures, null, 1)), error => { console.error(error); process.exit(1); });
else if (require.main === module) { const at = process.argv.indexOf('--limit'); build(path.resolve(process.argv[2]), path.resolve(process.argv[3]), { limit: at > 0 ? Number(process.argv[at + 1]) : Infinity }).then(figures => console.log(JSON.stringify(figures, null, 1)), error => { console.error(error); process.exit(1); }); }
