'use strict';
// The index of the local library on its own: node --test dev-harness/library/library-worker.test.cjs
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const WORKER = path.join(__dirname, 'library-worker.cjs'), { Library, terms, passagesOf } = require(WORKER);
const folder = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-library-')); t.open = []; t.after(() => { for (const library of t.open) try { library.close(); } catch { /* closed by the test */ } fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }); return path.join(dir, 'index.sqlite'); };
const filled = t => { const file = folder(t), library = new Library(file); t.open.push(library);
  library.put({ path: '松溪/合同/2025/白石-供货合同.docx', text: '## word/document.xml\n供货合同 2025\n1. 付款\n付款期限为开票后30天。\n2. 质量\n质保期：24个月。', headings: [[3, 1], [5, 1]] });
  library.put({ path: '松溪/合同/2026/白石-供货合同.docx', text: '## word/document.xml\n供货合同 2026\n1. 付款\n付款期限为开票后60天。', headings: [[3, 1]], notRead: ['comments'] });
  library.put({ path: 'Orbury/Rules/Travel rules 2026.md', text: '# Travel rules\n\n## Standards\nThe accommodation allowance is at most EUR 130 per night.\n' }); library.put({ path: 'scan.pdf', text: null, why: 'no_text' }); return { file, library }; };

test('finds the passage, names the place, and says whether all words are there', t => {
  const { library } = filled(t), one = library.search({ queries: ['白石 2025 付款期限'] }); assert.deepEqual([one.passages[0].path, one.passages[0].place, one.passages[0].match], ['松溪/合同/2025/白石-供货合同.docx', '1. 付款', 'all words']); assert.match(one.passages[0].text, /30天/); assert.deepEqual([one.files, one.unread], [4, 1]);
  // SQLite answers "match ? and rowid = ?" with yes for every passage, and detail=column ranks all alike: both would show here.
  const other = library.search({ queries: ['白石 2025 责任上限'] }); assert.equal(other.passages[0].match, 'some words'); assert.ok(other.passages.every(row => row.match === 'some words'));
  assert.equal(library.search({ queries: ['accommodation allowances'] }).passages[0].path, 'Orbury/Rules/Travel rules 2026.md', 'one form of a word finds the other'); assert.deepEqual(library.search({ queries: ['白石 2026 付款'] }).passages[0].notRead, ['comments']);
  assert.deepEqual([library.search({ queries: [] }).passages, library.search({ queries: ['"; drop table files --', '??'] }).passages.length >= 0], [[], true]);
  const around = library.around({ ref: one.passages[0].id, before: 1, after: 1 }); assert.match(around.text, /供货合同 2025[^]*30天[^]*24个月/); assert.deepEqual([around.first, around.last], [true, true]); assert.equal(library.around({ ref: 999 }), null);
});
test('nothing of a text is lost between two passages, however long a line is', () => {
  const long = '句子一二三四五六七八九十。'.repeat(400), text = `# A\n${long}\n\nkurz\n${'x'.repeat(3000)}\n`, parts = passagesOf(text, '.md'); assert.ok(parts.every(row => row.end - row.start <= 1500), 'no passage grows without limit');
  assert.equal(parts.map(row => text.slice(row.start, row.end)).join('').replace(/\s/g, ''), text.replace(/\s/g, '')); assert.deepEqual(passagesOf('', '.txt'), []);
  assert.deepEqual(terms('Ruyi-Gate v3.5 是测试 4'), ['ruyi-gate', 'ruyi', 'gate', 'v3.5', 'v3', '5', '4', '是测', '测试']);
});
test('a changed file replaces its passages, a removed one leaves nothing, the same words twice are shown once', t => {
  const { library } = filled(t), name = '松溪/合同/2025/白石-供货合同.docx'; library.put({ path: name, text: '供货合同 2025\n付款期限为开票后45天。' }); const texts = library.search({ queries: ['白石 2025 付款期限'] }).passages.map(row => row.text).join(); assert.ok(texts.includes('45天') && !texts.includes('30天'));
  library.put({ path: 'Kopie/' + path.posix.basename(name), text: '供货合同 2025\n付款期限为开票后45天。' }); const twins = library.search({ queries: ['付款期限 45天'] }).passages.filter(row => row.text.includes('45天')); assert.deepEqual([twins.length, twins[0].alsoIn.length], [1, 1]);
  assert.deepEqual([library.remove(name), library.remove(name)], [true, false]); assert.ok(!library.search({ queries: ['白石 2025 付款期限'] }).passages.some(row => row.path === name)); assert.equal(library.stats().sound, 'ok');
});
test('a full disk loses the new file only', t => {
  const { library } = filled(t); const pages = library.db.prepare('pragma page_count').get().page_count; library.db.exec(`pragma max_page_count=${pages}`);
  assert.throws(() => { for (let n = 0; n < 50; n++) library.put({ path: `neu ${n}.txt`, text: require('node:crypto').randomBytes(60000).toString('base64') + ' Unikat' }); }, error => error.errcode === 13);
  library.db.exec('pragma max_page_count=1073741823'); assert.match(library.search({ queries: ['白石 2025 付款期限'] }).passages[0].text, /30天/); assert.equal(library.stats().sound, 'ok'); library.put({ path: 'danach.txt', text: 'wieder Platz' }); assert.equal(library.search({ queries: ['wieder Platz'] }).passages[0].path, 'danach.txt');
});
test('killed in the middle of writing: every file is in completely or not at all', async t => {
  const file = folder(t); for (let round = 0; round < 6; round++) {
    const child = cp.spawn(process.execPath, ['--no-warnings', '-e', `const {Library}=require(${JSON.stringify(WORKER)});const l=new Library(process.argv[1]);process.stdout.write('go');for(let n=0;;n++)l.put({path:'r${round}-'+n+'.txt',text:('Zeile '+n+' runde${round} ').repeat(400)});`, file], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true });
    await new Promise(done => child.stdout.once('data', done)); await new Promise(done => setTimeout(done, 60 + round * 70)); const ended = new Promise(done => child.once('exit', done)); child.kill('SIGKILL'); await ended;
    const library = new Library(file); assert.equal(library.stats().sound, 'ok'); const files = library.db.prepare("select id, path, state from files").all(); assert.ok(files.length, 'something was written');
    for (const row of files) { const text = library.textOf(row.id), parts = library.db.prepare('select start, "end" from passages where file=? order by n').all(row.id); assert.equal(parts.map(part => text.slice(part.start, part.end)).join('').length, text.length, row.path); }
    assert.equal(library.db.prepare('select count(*) as n from words').get().n, library.stats().passages); library.close();
  }
});
test('a file that is no index, and a damaged one, are errors and never an empty library', t => {
  const file = folder(t); fs.writeFileSync(file, 'das ist keine Datenbank, sondern Text. '.repeat(200)); assert.throws(() => new Library(file), error => error.errcode === 26);
  const { file: good, library } = filled(t); library.tidy(); library.close(); const bytes = fs.readFileSync(good); bytes.fill(0xee, 4096, bytes.length - 100); fs.writeFileSync(good, bytes); assert.throws(() => { const broken = new Library(good); try { if (broken.stats().sound !== 'ok') throw Error('unsound'); broken.search({ queries: ['付款'] }); } finally { broken.close(); } });
});
test('as a worker: answers in order, errors with a code, nothing before a folder is open', async () => {
  const { Worker } = require('node:worker_threads'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-library-w-')), worker = new Worker(WORKER), ask = message => new Promise(done => { const on = row => { if (row.id === message.id) { worker.off('message', on); done(row); } }; worker.on('message', on); worker.postMessage(message); });
  try { assert.equal((await ask({ id: 1, op: 'search', queries: ['x'] })).error.code, 'library_closed'); assert.deepEqual((await ask({ id: 2, op: 'open', file: path.join(dir, 'a.sqlite') })).value, { files: 0, unread: 0 }); assert.equal((await ask({ id: 3, op: 'put', rows: [{ path: 'a.txt', text: 'Hallo Welt' }] })).value[0].passages, 1); assert.equal((await ask({ id: 4, op: 'search', queries: ['hallo'] })).value.passages.length, 1); assert.equal((await ask({ id: 5, op: 'nope' })).error.code, 'library_op'); assert.equal((await ask({ id: 6, op: 'close' })).value, true); }
  finally { await worker.terminate(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
