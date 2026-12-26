'use strict';
// file_search in a folder with Office or PDF documents (3.4). Until 3.3 it looked at the first 60 documents and gave back every line with
// any of the words, in the order of the folder: with "company|2024|penalty" the one place that has all three was somewhere in the middle.
//   - the passages with the most parts of the pattern come first, a rare part counts more, the path counts too; the other files are named;
//   - .md/.txt/.csv are ranked together with the documents, code stays line by line, and without documents nothing changes at all;
//   - allLines:true gives every line as before;
//   - all documents are searched, not 60; what was read once is kept until the file changes, within a limit, never on the disk.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const { test, after } = require('node:test');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-best-')), home = path.join(root, 'home'), data = path.join(root, 'data');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data));
fs.mkdirSync(data, { recursive: true });
const python = [process.env.RUYI_BUNDLED_PYTHON, 'python', 'python3'].filter(Boolean).map(exe => { const r = cp.spawnSync(exe, ['-I', '-B', '-c', 'import zipfile, sys; print(sys.executable)'], { windowsHide: true, encoding: 'utf8', timeout: 20000 }); return r.status === 0 ? r.stdout.trim() : ''; }).find(Boolean);
if (python) process.env.RUYI_BUNDLED_PYTHON = python;
const needsPython = { skip: python ? false : 'no Python' };
const rg = cp.spawnSync('rg', ['--version'], { windowsHide: true }).status === 0, needsRg = { skip: rg ? false : 'no rg: what only rg can find or count is not to be had here' };
const { zipWrite } = require('../lib/zip-write');
const app = require('../lib/server-internals').loadServerInternals(['DocumentSearch', 'FileVisualIo', 'toolCall', 'killAllMcpClients', 'encodeModelToolResult'], { withEval: true });
after(() => { try { app.killAllMcpClients(); } catch {} try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch {} });

let n = 0;
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const word = (...lines) => zipWrite([{ name: 'word/document.xml', data: Buffer.from(`<w:document xmlns:w="${W}"><w:body>${lines.map(line => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`, 'utf8') }]);
function folder(files) {
  const ws = path.join(root, 'w' + (++n)); fs.mkdirSync(ws, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true }); fs.writeFileSync(path.join(ws, name), bytes); }
  return { ws, search: (pattern, more = {}) => app.toolCall('file_search', { pattern, ...more }, { sessionId: 'sess_best_' + n, turnSeq: 1, workingDir: ws, session: { cwd: ws }, config: {} }) };
}
const names = r => r.matches.map(hit => hit.relativePath.replaceAll('\\', '/'));
const filler = Array.from({ length: 12 }, (_, i) => `第${i}项：资料由专人保管。`);

test('the parts of a pattern are what stands between | at the top', () => {
  for (const [pattern, parts] of [
    ['a|b|c', ['a', 'b', 'c']], ['a', ['a']], ['(a|b)', ['a', 'b']], ['(?:a|b(c|d))', ['a', 'b(c|d)']], ['a(b|c)', ['a(b|c)']], ['a\\|b', ['a\\|b']], ['[a|b]|c', ['[a|b]', 'c']],
    ['a||b| ', ['a', 'b']], ['a|a', ['a|a']], ['(a)|\\1b', ['(a)|\\1b']], ['(a)(b)', ['(a)(b)']], ['(?=a)|b', ['(?=a)', 'b']], ['a|b)', ['a|b)']],
    [Array.from({ length: 40 }, (_, i) => 'w' + i).join('|'), [Array.from({ length: 40 }, (_, i) => 'w' + i).join('|')]],
  ]) assert.deepEqual(app.DocumentSearch.parts(pattern), parts, pattern);
});

test('the passage that has most of the question comes first, with the other files by name', async () => {
  const files = { 'x.docx': word('无关'), 'code.js': 'const 合同 = 2024; // 海棠物流\n' };
  for (let i = 0; i < 70; i += 1) files[`其他/${i}.txt`] = ['合同 2024', ...filler, '合同 2024 归档', '海棠物流来访'].join('\n');
  files['海棠物流/合同/2024/金穗轮胎.md'] = ['供货合同', ...filler, '4. 迟延', '卖方迟延交货的，违约金每日为合同总价的0.2%。', ...filler].join('\n');
  files['海棠物流/合同/2023/金穗轮胎.md'] = ['供货合同', ...filler, '4. 迟延', '卖方迟延交货的，违约金每日为合同总价的0.3%。', ...filler].join('\n');
  const f = folder(files), r = await f.search('海棠物流|金穗轮胎|2024|合同|违约金|迟延');
  const best = r.matches.filter(hit => !hit.relativePath.endsWith('.js'));
  assert.equal(best[0].relativePath.replaceAll('\\', '/'), '海棠物流/合同/2024/金穗轮胎.md'); assert.match(best[0].text, /^4\. 迟延\n卖方迟延交货的，违约金每日为合同总价的0\.2%。$/); assert.equal(best[0].line, 14);
  assert.equal(best[1].relativePath.replaceAll('\\', '/'), '海棠物流/合同/2023/金穗轮胎.md', 'the other year is behind it');
  assert.equal(new Set(best.map(hit => hit.path)).size + r.moreFilesCount, 72, 'no file with a hit is kept quiet'); assert.ok(Object.keys(r.moreFiles).length <= 20 && Object.values(r.moreFiles).every(hits => hits >= 1)); assert.match(r.bestFirst, /allLines/);
  assert.deepEqual(names(r).filter(name => name.endsWith('.js')), ['code.js'], 'code keeps its lines'); assert.equal(r.matches.find(hit => hit.relativePath === 'code.js').text, 'const 合同 = 2024; // 海棠物流');
  const length = String(await app.encodeModelToolResult('file_search', r)).length; assert.ok(length < 7500, 'short: ' + length);
  const grouped = await f.search('违约金', { group: true }); assert.deepEqual(names(grouped).sort(), ['海棠物流/合同/2023/金穗轮胎.md', '海棠物流/合同/2024/金穗轮胎.md']); assert.match(grouped.matches[0].matches[0].text, /违约金/);
  assert.equal(grouped.bestFirst, undefined, 'nothing is missing, so nothing is said'); assert.equal(grouped.moreFiles, undefined);
  assert.equal((await f.search('违约金|迟延', { maxResults: 1 })).matches.length, 1);
});

test('allLines, and a folder without documents, give every line as before', async () => {
  const text = { 'a.md': '甲 一\n乙\n甲 二\n', 'b.txt': '甲 三\n' }, line = r => r.matches.map(hit => [hit.relativePath, hit.line, hit.text]).sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1));   // rg gives files in any order
  const lines = [['a.md', 1, '甲 一'], ['a.md', 3, '甲 二'], ['b.txt', 1, '甲 三']];
  assert.deepEqual(line(await folder(text).search('甲')), lines);
  const mixed = folder({ ...text, 'c.docx': word('无关') });
  assert.deepEqual(line(await mixed.search('甲', { allLines: true })), lines);
  const best = await mixed.search('甲'); assert.deepEqual(line(best), [['a.md', 1, '甲 一\n乙\n甲 二'], ['b.txt', 1, '甲 三']], 'hits side by side are one passage'); assert.equal(best.bestFirst, undefined, 'and all of them are there');
});

test('text files that fill the room no longer hide the hits in code', async () => {
  const files = { 'c.docx': word('无关'), 'z.js': 'let 甲;\n' }; for (let i = 0; i < 8; i += 1) files[`a${i}.md`] = '甲\n';
  const f = folder(files), r = await f.search('甲', { maxResults: 5 }); assert.ok(names(r).includes('z.js'), JSON.stringify(names(r))); assert.equal(r.matches.length, 5);
  // maxResults is for both together, and what does not fit is said.
  const one = await f.search('甲', { maxResults: 1 }); assert.equal(one.matches.length, 1); assert.equal(one.moreFilesCount, 8); assert.match(one.bestFirst, /0 of 8/);
  for (let i = 0; i < 6; i += 1) fs.writeFileSync(path.join(f.ws, `k${i}.js`), 'let 甲;\n');
  for (const more of [{}, { group: true }]) { const both = await f.search('甲', { maxResults: 4, ...more }), rows = more.group ? both.matches.flatMap(file => file.matches) : both.matches; assert.equal(rows.length, 4); assert.ok(both.truncated); assert.ok(names(both).some(name => name.endsWith('.js')) && names(both).some(name => name.endsWith('.md'))); }
});

test('a long line is cut to the part that holds what was asked for, and other encodings are read', async () => {
  const long = '前言'.repeat(400) + '违约金为每日千分之二，海棠物流承担' + '附则'.repeat(400), gbk = Buffer.from([0xce, 0xa5, 0xd4, 0xbc, 0xbd, 0xf0]);   // 违约金 in GBK
  const r = await folder({ 'c.docx': word('无关'), 'long.md': long, 'gbk.txt': gbk }).search('违约金|海棠物流');
  const hit = r.matches.find(m => m.relativePath === 'long.md'); assert.ok(hit.text.length <= 502 && /违约金为每日千分之二，海棠物流/.test(hit.text) && hit.text.startsWith('…') && hit.text.endsWith('…'));
  assert.equal(r.matches.find(m => m.relativePath === 'gbk.txt').text, '违约金'); assert.equal(r.nonUtf8Files[0].relativePath, 'gbk.txt');
});

test('a pattern that matches nothing is searched as plain text, and one that never ends is said', async () => {
  const f = folder({ 'c.docx': word('无关'), 'a.md': 'call handler1(req) here\n', 'b.md': 'a'.repeat(40) + '!\n' });
  const literal = await f.search('handler1(req)'); assert.deepEqual(names(literal), ['a.md']); assert.match(literal.patternNote, /literal text/);
  const slow = await f.search('(a+)+(?=$)', { regexTimeoutMs: 400 }); assert.ok(slow.truncated); assert.match(slow.patternNote, /time budget/);
});

test('what rg found is not lost to the rules of JavaScript, and a pattern that hangs on one line loses only that', { skip: needsPython.skip || needsRg.skip }, async () => {
  const f = folder({ 'c.docx': word('合同编号 8 号'), 'a.md': '合同编号 7 号\n', 'code.js': '// 合同编号 6 号\n' });
  for (const pattern of ['\\p{Han}+编号', '合同\\w+', '\\b合同编号\\b']) assert.ok(names(await f.search(pattern)).includes('a.md'), pattern);
  // The name of a file is compared as a word, never with the pattern: this one would run for minutes.
  const g = folder({ 'Lieferantenvertrag_Mueller_2024.docx': word('wert: 1'), 'Lieferantenvertrag_Mueller_2025.md': 'wert: 1\n' }), from = Date.now();
  assert.equal(names(await g.search('(\\w+\\s?)+: 1')).length, 2); assert.ok(Date.now() - from < 30000);
  const h = folder({ 'a.docx': word('treffer hier'), 'b.docx': word('a'.repeat(40) + '!') }), slow = await h.search('treffer|(a+)+(?=$)', { regexTimeoutMs: 3000 });
  assert.deepEqual(names(slow), ['a.docx']); assert.ok(slow.truncated); assert.deepEqual(slow.documentsNotSearched.map(d => [d.relativePath, d.reason]), [['b.docx', 'time_limit']]); assert.equal(slow.documentsSearched, 1);
});

test('without rg the same files are found, also when the pattern is plain text', async () => {
  const f = folder({ 'x.docx': word('无关'), 'notes.md': 'nothing\n', 'code.js': 'handler1(req);\n', 'a.txt': '甲 乙\n' });
  app.__eval('globalThis.__rg = hasRgAsync; hasRgAsync = async () => false');
  try { const r = await f.search('handler1(req)'); assert.equal(r.engine, 'js'); assert.deepEqual(names(r), ['code.js']); assert.match(r.patternNote, /literal/); assert.deepEqual(names(await f.search('甲|乙')), ['a.txt']); }
  finally { app.__eval('hasRgAsync = globalThis.__rg'); }
});

test('very many hits in a table do not hide the ones in code', needsRg, async () => {
  const row = '甲,' + 'x'.repeat(180) + '\n', files = { 'c.docx': word('无关'), 'a.js': '// 甲\n', 'b.py': '# 甲\n' }; for (let i = 0; i < 3; i += 1) files[`data${i}.csv`] = row.repeat(60000);
  const r = await folder(files).search('甲'); assert.ok(['a.js', 'b.py'].every(name => names(r).includes(name)), JSON.stringify(names(r)));
  assert.equal(new Set(names(r).filter(name => name.endsWith('.csv'))).size + (r.moreFilesCount || 0), 3); assert.match(r.bestFirst, /of 180000/);
});

test('a long line shows its hit, and the lines around a hit come also from a big file', needsRg, async () => {
  const far = 'x'.repeat(30000) + ' 违约金 ' + 'y'.repeat(30000), near = 'x '.repeat(601) + '编号七八 ' + 'y '.repeat(900), big = 'z\n'.repeat(1200000) + 'before\n甲甲\n\n甲乙\nafter\n';
  const f = folder({ 'c.docx': word('无关'), 'far.csv': far, 'near.md': near, 'big.txt': big });
  const one = (await f.search('违约金')).matches[0].text; assert.ok(/违约金/.test(one) && one.length < 510 && one.startsWith('…') && one.endsWith('…'), one.slice(0, 80));
  const two = (await f.search('编号\\w+')).matches[0].text; assert.ok(/编号七八/.test(two) && two.length < 510, two.slice(0, 80));   // only rg takes Chinese for \w
  assert.equal((await f.search('甲甲|甲乙', { context: 1 })).matches[0].text, 'before\n甲甲\n甲乙\nafter'); assert.equal((await f.search('甲甲|甲乙')).matches[0].text, '甲甲\n甲乙', 'an empty line is not a missing one');
});

test('with very many hits the texts are not all asked for, and what was not put in order is said', needsRg, async () => {
  let asked = 0; const files = Array.from({ length: 100 }, (_, at) => ({ at, relativePath: at + '.csv', hits: 5000, all: 1, inPath: 0, found: Array.from({ length: 10 }, (_, i) => ({ from: i * 5, to: i * 5, bits: 1, hits: 1, size: 300 })) }));
  const best = await app.DocumentSearch.order(files, 1, { total: 100, textOf: () => { asked += 1; return 'x'.repeat(300); } });
  assert.ok(best.passages.length >= 9 && asked <= best.passages.length + 2, asked + ' texts for ' + best.passages.length); assert.equal(best.hits, 500000); assert.equal(best.rest.length + new Set(best.passages.map(p => p.file)).size, 100);
  // However many files have hits: of the best file the second and third passage stay in the race, too.
  const many = Array.from({ length: 12000 }, (_, at) => ({ at, relativePath: at + '.md', hits: 3, all: at === 7000 ? 7 : 1, inPath: 0, found: [0, 1, 2].map(i => ({ from: i * 9, to: i * 9, bits: at === 7000 ? [7, 3, 2][i] : 1, hits: 1, size: 50 })) }));
  const top = await app.DocumentSearch.order(many, 3, { total: 12000, textOf: (file, p) => file.at + ':' + p.from }); assert.deepEqual(top.passages.slice(0, 3).map(p => p.text), ['7000:0', '7000:9', '7000:18']);
  const r = await folder({ 'c.docx': word('无关'), 'a.csv': '2024,x\n'.repeat(6000) + '2024,海棠物流,违约金\n' }).search('海棠物流|2024|违约金');
  assert.ok(r.truncated); assert.match(r.bestFirst, /of 6001 .*only the first lines were put in order/);
});

test('a folder that is named like a file is searched', needsPython, async () => {
  const files = { 'Handbuch.pdf/notiz.log': 'wort', 'Handbuch.pdf/ocr.txt': 'wort', 'export.csv/meta.json': 'wort', 'x.js': 'wort', 'LIES.MD': 'wort' }, all = Object.keys(files).sort();
  for (const pattern of ['wort', 'wort(?=)']) {   // the second one only the built-in engine understands
    assert.deepEqual(names(await folder(files).search(pattern)).sort(), all, pattern);
    const beside = folder({ ...files, 'a.docx': word('wort') }); assert.deepEqual(names(await beside.search(pattern)).sort(), [...all, 'a.docx'].sort(), pattern);
    assert.deepEqual(names(await beside.search(pattern, { glob: 'Handbuch.pdf/**' })).sort(), ['Handbuch.pdf/notiz.log', 'Handbuch.pdf/ocr.txt']);
    assert.deepEqual(names(await beside.search(pattern, { glob: '**/*' })).sort(), [...all, 'a.docx'].sort(), 'each file once');
  }
});

test('protected files leave no trace: not in the numbers, not in the room', async () => {
  const secret = path.join(data, 'config.json'); fs.writeFileSync(secret, 'sk-SECRET 甲\n');
  const f = folder({ 'c.docx': word('无关'), 'mine.md': '甲 mine\n' }); fs.linkSync(secret, path.join(f.ws, 'alias.txt')); fs.linkSync(secret, path.join(f.ws, 'alias.docx'));
  const r = await f.search('甲|sk-S'); assert.deepEqual(names(r), ['mine.md']); assert.deepEqual([r.moreFiles, r.moreFilesCount, r.bestFirst], [undefined, undefined, undefined]);
  assert.ok(!JSON.stringify(r).includes('alias'), JSON.stringify(r));
  // Neither does a number tell that there is one, nor "there is more" what stands in it.
  const only = folder({}); fs.linkSync(secret, path.join(only.ws, 'alias.docx')); for (let i = 0; i < 6; i += 1) fs.linkSync(secret, path.join(only.ws, `alias${i}.log`));
  for (const more of [{}, { allLines: true }, { maxResults: 1 }, { maxFileBytes: 10 }]) {
    const tells = ({ skippedLargeHint, ...r }) => r;   // that one says only whether there was time to look
    const [there, not] = [tells(await only.search('sk-SECRET', more)), tells(await only.search('sk-NOTHING', more))]; assert.deepEqual(there, not, JSON.stringify(more)); assert.ok(!/alias|documents|truncated/.test(JSON.stringify(there)), JSON.stringify(there));
  }
  fs.writeFileSync(path.join(only.ws, 'z.js'), 'sk-SECRET mine\n');   // rg gives its hits in no fixed order: whichever comes first, the hit of the user is there and nothing says that there is more.
  for (let round = 0; round < 4; round += 1) { const mine = await only.search('sk-SECRET', { allLines: true, maxResults: 1 }); assert.deepEqual([names(mine), mine.truncated && !mine.documentsListIncomplete, mine.documentsNotSearchedCount], [['z.js'], undefined, undefined]); }
  const whole = (pattern, more) => app.toolCall('file_search', { pattern, root, ...more }, { sessionId: 'sess_root', turnSeq: 1, workingDir: root, session: { cwd: root }, config: {} });
  fs.mkdirSync(path.join(data + '-components', 'voice'), { recursive: true }); for (let i = 0; i < 60; i += 1) fs.writeFileSync(path.join(data + '-components', 'voice', i + '.txt'), '甲 线 private\n');
  fs.writeFileSync(path.join(data + '-components', 'voice', 'geheim-1.log'), 'x'.repeat(5000)); fs.writeFileSync(path.join(data + '-components', 'voice', 'geheim-2.log'), Buffer.from([0xcf, 0xdf, 0x0a]));
  for (const allLines of [false, true]) { const names = JSON.stringify(await whole('线', { maxFileBytes: 4096, allLines })); assert.ok(!/geheim|components/.test(names), names.slice(0, 600)); }
  const above = await whole('线|private'); assert.ok(!JSON.stringify(above).includes('components'), JSON.stringify(above).slice(0, 500)); assert.equal(above.matches.length, 0);
});

test('notes say what is true', needsPython, async () => {
  const mixed = await folder({ 'c.docx': word('call f(x) now'), 'a.js': 'f(x);\n' }).search('f(x)'); assert.deepEqual(names(mixed).sort(), ['a.js', 'c.docx'], 'the document is asked for the plain text, too'); assert.match(mixed.patternNote, /also searched as literal text/);
  const broken = await folder({ 'c.docx': word('call foo( now'), 'a.md': 'foo(\n' }).search('foo('); assert.deepEqual(names(broken).sort(), ['a.md', 'c.docx']); assert.equal(broken.patternNote, 'invalid regex; searched as literal text');
  const both = await folder({ 'c.docx': word('fx here'), 'a.md': 'f(x)\n' }).search('f(x)'); assert.deepEqual(names(both).sort(), ['a.md', 'c.docx']); assert.match(both.patternNote, /^the pattern was also searched as literal text/);
  // A path is a regex, too, and means something else: what it finds in the document is not what it finds in the text file.
  const path_ = folder({ 'c.docx': word('C:Users'), 'a.md': 'C:\\Users\n' }); await path_.search('warm');   // the document is kept from here on, so the time that a search has does not matter
  for (const allLines of [false, true]) { const slashed = await path_.search('C:\\Users', { allLines }); assert.deepEqual(names(slashed).sort(), ['a.md', 'c.docx']); assert.match(slashed.patternNote, /^in text files the regex matched nothing/); }
  const only = await folder({ 'c.docx': word('call f(x) now') }).search('f(x)'); assert.deepEqual(names(only), ['c.docx']); assert.match(only.patternNote, /^regex matched nothing; matches below are for the pattern as literal text$/);
  // Two such words with | between them: each is also looked for as it stands, in one pass, and a text file that fits the pattern does not hide it.
  const all = ['a.docx', 'b.docx', 'c.docx', 'd.txt', 'e.csv', 'f.js'], parts = folder({ 'a.docx': word('金额(元) 360'), 'b.docx': word('总价(元) 99'), 'c.docx': word('金额元 7'), 'd.txt': '总价元 8\n', 'e.csv': '日期,金额(元),总价(元)\n', 'f.js': "row['总价(元)']\n" });
  await parts.search('warm');
  for (const pattern of ['金额(元)|总价(元)', '金额(元)|总价(元)|(?=x)y']) for (const allLines of [false, true]) {   // the second one only the built-in engine understands
    const each = await parts.search(pattern, { allLines }); assert.deepEqual(names(each).sort(), all, pattern + allLines); assert.match(each.patternNote, /^the pattern was also searched as literal text/);
  }
  assert.equal((await parts.search('金额元')).patternNote, undefined); assert.deepEqual(names(await parts.search('金额(元)')).sort(), ['a.docx', 'c.docx', 'e.csv']);
  // Without documents, too: a text file that fits the pattern does not hide the one that has the words.
  assert.deepEqual(names(await folder({ 'a.js': 'fx\n', 'b.js': 'f(x)\n' }).search('f(x)')).sort(), ['a.js', 'b.js']); assert.deepEqual(names(await folder({ 'a.txt': '€200\n', 'b.txt': '$100\n' }).search('$100|€200')).sort(), ['a.txt', 'b.txt']);
  const gbk = Buffer.from([0xce, 0xa5, 0xd4, 0xbc, 0xbd, 0xf0, 0x0a]), two = await folder({ 'c.docx': word('无关'), 'a.txt': gbk, 'b.js': gbk }).search('违约金');
  assert.equal(two.nonUtf8Count, 2); assert.deepEqual(names(two).sort(), ['a.txt', 'b.js']);
});

test('every document is searched, not the first 60, and says where the hit is', needsPython, async () => {
  const files = {}; for (let i = 0; i < 75; i += 1) files[`${String(i).padStart(2, '0')}.docx`] = word('供货合同', `编号 K-${i}`, '付款期限为45天。');
  const f = folder(files), r = await f.search('K-74|付款期限'); assert.equal(r.documentsSearched, 75, JSON.stringify(r).slice(0, 600));
  assert.equal(r.matches[0].relativePath, '74.docx'); assert.equal(r.matches[0].text, '编号 K-74\n付款期限为45天。'); assert.ok(r.matches[0].document);
  // Kept: nothing is read again; a file that changes is.
  process.env.RUYI_BUNDLED_PYTHON = path.join(root, 'no-python.exe'); const before = process.env.PATH; process.env.PATH = '';
  try {
    assert.equal((await f.search('K-74')).matches[0].relativePath, '74.docx'); fs.writeFileSync(path.join(f.ws, '74.docx'), word('编号 K-75 改过'));
    const changed = await f.search('K-74'); assert.equal(changed.matches.length, 0); assert.deepEqual(changed.documentsNotSearched.map(row => row.relativePath), ['74.docx']);
    app.FileVisualIo.forgetTexts(); assert.equal((await f.search('K-1')).documentsNotSearchedCount, 75, 'what is thrown away is gone');
  } finally { process.env.RUYI_BUNDLED_PYTHON = python; process.env.PATH = before; }
});

test('documents whose name has to do with the question are read first', needsPython, async () => {
  const f = folder({ 'aaa.docx': word('x'), '很大 海棠物流.docx': word('海棠物流', 'y'.repeat(5000)) }), helper = path.join(f.ws, 'helper.py');
  fs.writeFileSync(helper, "import json,sys\nfor path, first in json.loads(sys.stdin.buffer.read().decode('utf-8'))[:1]: print(json.dumps({'path': path, 'text': 'only the first'}))");
  const files = ['aaa.docx', '很大 海棠物流.docx'].map(name => path.join(f.ws, name));
  assert.deepEqual([...(await app.FileVisualIo.documentTexts(files, helper, undefined, 20, file => +/海棠物流/.test(file))).keys()], [files[1]]);
  app.FileVisualIo.forgetTexts(); assert.deepEqual([...(await app.FileVisualIo.documentTexts(files, helper, undefined, 20)).keys()], [files[0]], 'otherwise the small one');
});

test('when there is more text than is kept, every document still has its turn', needsPython, async () => {
  // A reader that gives 20 MB for each file and does two at a time: 96 MB hold four of the eight.
  const files = {}; for (let i = 0; i < 8; i += 1) files[`${i}.docx`] = word('x'.repeat(i + 1));
  const f = folder(files), helper = path.join(f.ws, 'helper.py'), seen = new Set(), names = Object.keys(files).map(name => path.join(f.ws, name));
  fs.writeFileSync(helper, "import json,sys\nfor path, first in json.loads(sys.stdin.buffer.read().decode('utf-8'))[:2]: print(json.dumps({'path': path, 'text': 'x' * 20000000}))");
  app.FileVisualIo.forgetTexts();
  for (let i = 0; i < 6; i += 1) for (const file of (await app.FileVisualIo.documentTexts(names, helper, undefined, 30)).keys()) seen.add(path.basename(file));
  assert.equal(seen.size, 8, [...seen].join()); app.FileVisualIo.forgetTexts();
});

test('nothing is kept of what was being read when protection was switched on, and a file with other content and the old time is read again', needsPython, async () => {
  const f = folder({ 'a.docx': word('AAAA') }), file = path.join(f.ws, 'a.docx'), helper = path.join(f.ws, 'helper.py'), text = async () => app.FileVisualIo.textOf((await app.FileVisualIo.documentTexts([file], helper, undefined, 20)).get(file));
  fs.writeFileSync(helper, "import json,sys,time\ntime.sleep(1)\nfor path, first in json.loads(sys.stdin.buffer.read().decode('utf-8')): print(json.dumps({'path': path, 'text': str(time.time())}))");
  const reading = text(); await new Promise(resolve => setTimeout(resolve, 300)); app.FileVisualIo.forgetTexts(); const first = await reading;
  const second = await text(); assert.notEqual(second, first, 'the text that was on its way was not kept'); assert.equal(await text(), second, 'the next one is');
  const { atime, mtime } = fs.statSync(file); fs.writeFileSync(file, word('BBBB')); fs.utimesSync(file, atime, mtime); assert.notEqual(await text(), second);
});
