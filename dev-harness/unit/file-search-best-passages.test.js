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
const app = require('../lib/server-internals').loadServerInternals(['DocumentSearch', 'FileVisualIo', 'toolCall', 'zipWrite', 'killAllMcpClients', 'encodeModelToolResult']);
after(() => { try { app.killAllMcpClients(); } catch {} try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch {} });

let n = 0;
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const word = (...lines) => app.zipWrite([{ name: 'word/document.xml', data: Buffer.from(`<w:document xmlns:w="${W}"><w:body>${lines.map(line => `<w:p><w:r><w:t>${line}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`, 'utf8') }]);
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
  const text = { 'a.md': '甲 一\n乙\n甲 二\n', 'b.txt': '甲 三\n' }, line = r => r.matches.map(hit => [hit.relativePath, hit.line, hit.text]);
  const lines = [['a.md', 1, '甲 一'], ['a.md', 3, '甲 二'], ['b.txt', 1, '甲 三']];
  assert.deepEqual(line(await folder(text).search('甲')), lines);
  const mixed = folder({ ...text, 'c.docx': word('无关') });
  assert.deepEqual(line(await mixed.search('甲', { allLines: true })), lines);
  const best = await mixed.search('甲'); assert.deepEqual(line(best).sort(), [['a.md', 1, '甲 一\n乙\n甲 二'], ['b.txt', 1, '甲 三']], 'hits side by side are one passage'); assert.equal(best.bestFirst, undefined, 'and all of them are there');
});

test('text files that fill the room no longer hide the hits in code', async () => {
  const files = { 'c.docx': word('无关'), 'z.js': 'let 甲;\n' }; for (let i = 0; i < 8; i += 1) files[`a${i}.md`] = '甲\n';
  const r = await folder(files).search('甲', { maxResults: 5 }); assert.ok(names(r).includes('z.js'), JSON.stringify(names(r)));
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
