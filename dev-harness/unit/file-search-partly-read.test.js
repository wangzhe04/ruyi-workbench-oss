'use strict';
// file_search 搜得到带链接、批注、表单、附件、宏的文档(3.4 计划 V4,2026-12-24)。
// 修前这些文件整份拒绝:随便一份带网页链接的 PDF、有一条批注的 Word,里面的字永远搜不到。
// 现在交出正文,并在 documentsPartlySearched 里写明哪些没有读。正文会缺或会错的仍然不搜:修订、加密、目录读不出来。
// file_read 和内容保护那两条路不变,由 file-visual-ooxml-hidden 与 file-visual-pdf-hidden 钉着。
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const { test, after } = require('node:test');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-partly-read-'));
const home = path.join(root, 'home'), data = path.join(home, '.ruyi-workbench');
fs.mkdirSync(data, { recursive: true });
process.env.WIN_CLAUDE_WORKBENCH_HOME = data; process.env.RUYI_HOME = data;
// 与 FileVisualIo 一样隔离着起:用户目录里装的 pdfplumber 不算有。
const runs = (exe, code) => { const r = cp.spawnSync(exe, ['-I', '-B', '-X', 'utf8', '-c', code + '; import sys; print(sys.executable)'], { windowsHide: true, encoding: 'utf8', timeout: 20000 }); return r.status === 0 ? r.stdout.trim() : ''; };
const candidates = [process.env.RUYI_BUNDLED_PYTHON, 'python', 'python3'].filter(Boolean);
const withPdf = candidates.map(exe => runs(exe, 'import pdfplumber')).find(Boolean), python = withPdf || candidates.map(exe => runs(exe, 'import zipfile')).find(Boolean);
if (python) process.env.RUYI_BUNDLED_PYTHON = python;
const { zipWrite } = require('../lib/zip-write');
const srv = require(path.resolve(__dirname, '../../ruyi-workbench/app/server.js'));
const { FileVisualIo } = require('../lib/server-internals').loadServerInternals(['FileVisualIo']);
const HELPER = path.resolve(__dirname, '../../ruyi-workbench/resources/native-file-read.py');
after(() => { try { srv.killAllMcpClients(); } catch {} try { fs.rmSync(root, { recursive: true, force: true }); } catch {} });
const needsPdf = { skip: withPdf ? false : '没有带 pdfplumber 的 Python' }, needsPython = { skip: python ? false : '没有 Python' };

let n = 0;
function folder(files) {
  const ws = path.join(home, 'p' + (++n)); fs.mkdirSync(ws, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(ws, name), bytes);
  const call = (tool, args) => srv.toolCall(tool, args, { sessionId: 'sess_partly_' + n, turnSeq: 1, workingDir: ws, session: { cwd: ws }, config: {} });
  return { ws, call, search: (pattern, more = {}) => call('file_search', { pattern, ...more }) };
}
const zip = parts => zipWrite(Object.entries(parts).map(([name, text]) => ({ name, data: Buffer.from(text, 'utf8') })));
const names = rows => (rows || []).map(row => row.relativePath);
const partly = r => Object.fromEntries((r.documentsPartlySearched || []).map(row => [row.relativePath, row.notRead]));

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const p = (text, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`;
const word = (body, more = {}) => zip({ 'word/document.xml': `<w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`, ...more });
const COMMENTS = { 'word/comments.xml': `<w:comments xmlns:w="${W}"><w:comment w:id="0">${p('批注里的暗号')}</w:comment></w:comments>` };
// 中文版 Word 的标题样式编号是「1」「2」,名字才是 heading 1;「小节」是用户自己从它派生的。
const STYLES = { 'word/styles.xml': `<w:styles xmlns:w="${W}"><w:style w:styleId="1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="2"><w:name w:val="heading 2"/></w:style>`
  + '<w:style w:styleId="mine"><w:name w:val="小节"/><w:basedOn w:val="2"/></w:style><w:style w:styleId="toc"><w:name w:val="toc 1"/></w:style></w:styles>' };

// 能抽出字的最小 PDF。pages 的每一项:{ text, annots?: [对象], aa?: true }。
function pdf(pages, { catalog = '', extra = [], root = 1 } = {}) {
  const objects = [`<< /Type /Catalog /Pages 2 0 R ${catalog} >>`, '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', ...extra], kids = [];
  const add = body => { objects.push(body); return objects.length; };
  for (const page of pages) {
    const stream = `BT /F1 12 Tf 20 100 Td (${page.text}) Tj ET`, content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const annots = (page.annots || []).map(body => add(body) + ' 0 R').join(' ');
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R ${annots ? `/Annots [${annots}]` : ''} ${page.aa ? '/AA << >>' : ''} >>`) + ' 0 R');
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.7\n'; const offsets = [];
  objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objects.length + 1} /Root ${root} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const LINK = '<< /Type /Annot /Subtype /Link /Rect [20 90 120 110] /A << /S /URI /URI (https://example.com/secretaddress) >> >>';
const NOTE = '<< /Type /Annot /Subtype /Text /Rect [20 90 40 110] /Contents (hiddenremark) >>';
const FIELD = '<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (filledvalue) /Rect [20 50 120 70] >>';

test('a PDF with links, comments, a filled form or an attachment can be searched, and what was not read is named', needsPdf, async () => {
  const f = folder({
    'plain.pdf': pdf([{ text: 'harborword plain' }]), 'link.pdf': pdf([{ text: 'harborword link', annots: [LINK] }]), 'note.pdf': pdf([{ text: 'harborword note', annots: [LINK, NOTE] }]),
    'form.pdf': pdf([{ text: 'harborword form', annots: [FIELD] }], { catalog: '/AcroForm << /Fields [] >>' }),
    'more.pdf': pdf([{ text: 'harborword more', aa: true }], { catalog: '/OpenAction [6 0 R /Fit] /Names << /EmbeddedFiles << /Names [] >> /JavaScript << /Names [] >> >>' }),
  });
  const r = await f.search('harborword');
  assert.deepEqual(names(r.matches).sort(), ['form.pdf', 'link.pdf', 'more.pdf', 'note.pdf', 'plain.pdf'], JSON.stringify(r).slice(0, 900));
  assert.ok(r.matches.every(hit => hit.document === 'Page 1'));
  assert.deepEqual(partly(r), { 'form.pdf': ['form'], 'link.pdf': ['links'], 'more.pdf': ['additional-actions', 'embedded-files', 'javascript', 'open-action'], 'note.pdf': ['comments', 'links'] });
  assert.equal(r.documentsNotSearched, undefined, 'their text was searched'); assert.equal(r.documentsPartlySearchedCount, 4); assert.equal(r.documentsSearched, 5);
  // 只有链接没读的排在最后:它们最多,也最不要紧
  assert.equal(r.documentsPartlySearched.at(-1).relativePath, 'link.pdf');
  // 没读的那几样里的词搜不到:那就得说「这几份没有搜全」
  for (const hidden of ['hiddenremark', 'filledvalue', 'secretaddress']) {
    const none = await f.search(hidden);
    assert.deepEqual(none.matches, [], hidden); assert.equal(none.documentsPartlySearchedCount, 4); assert.match(none.documentsPartlyHint, /comment|form/);
  }
});
test('a page without text says what was not read instead of "only pictures"', needsPdf, async () => {
  const f = folder({ 'only-form.pdf': pdf([{ text: '', annots: [FIELD] }], { catalog: '/AcroForm << /Fields [] >>' }), 'scan-with-link.pdf': pdf([{ text: '', annots: [LINK] }]), 'scan.pdf': pdf([{ text: '' }]),
    'waits.pdf': pdf([{ text: 'Please wait' }], { catalog: '/AcroForm << /XFA [] >> /NeedsRendering true' }), 'attached.pdf': pdf([{ text: 'harborword', annots: [NOTE.replace('/Text', '/FileAttachment')] }]) });
  const r = await f.search('harborword'), rows = Object.fromEntries(r.documentsNotSearched.map(row => [row.relativePath, [row.reason, row.notRead]]));
  assert.deepEqual(rows, { 'only-form.pdf': ['no_text', ['form']], 'scan-with-link.pdf': ['no_text_only_images', ['links']], 'scan.pdf': ['no_text_only_images', undefined], 'waits.pdf': ['document_hidden_content', undefined] });
  assert.match(r.documentsHint, /refuses most rows that have notRead/); assert.deepEqual(partly(r), { 'attached.pdf': ['embedded-files'] });
});
test('a Word file with comments and a workbook with macros can be searched', needsPython, async () => {
  const f = folder({
    'a.docx': word(p('星河协议书正文'), COMMENTS), 'glossary.docx': word(p('星河协议书二'), { 'word/glossary/document.xml': '<w:x xmlns:w="x"/>', 'word/embeddings/oleObject1.bin': 'x', 'word/activeX/activeX1.xml': '<a/>' }),
    'b.xlsm': zip({ 'xl/workbook.xml': '<workbook/>', 'xl/worksheets/sheet1.xml': '<worksheet><row><c r="A1" t="str"><v>星河协议书三</v></c></row></worksheet>', 'xl/vbaProject.bin': 'x', 'xl/comments/comment1.xml': '<comments/>' }),   // openpyxl 的写法
    'c.pptx': zip({ 'ppt/presentation.xml': '<p/>', 'ppt/slides/slide1.xml': '<s><p>星河协议书四</p></s>', 'ppt/comments/comment1.xml': '<c/>' }),
  });
  const r = await f.search('星河协议书');
  assert.deepEqual(names(r.matches).sort(), ['a.docx', 'b.xlsm', 'c.pptx', 'glossary.docx'], JSON.stringify(r).slice(0, 900));
  assert.deepEqual(partly(r), { 'a.docx': ['comments'], 'b.xlsm': ['comments', 'macros'], 'c.pptx': ['comments'], 'glossary.docx': ['activex', 'embedded-objects', 'glossary'] });
  // file_read 仍然拒绝这些文件,所以命中之后不能叫模型去 file_read
  assert.equal((await f.call('file_read', { path: path.join(f.ws, 'a.docx') })).code, 'document_hidden_content');
  assert.match(r.documentNote, /context/); assert.match(r.documentsPartlyHint, /file_read refuses/);
  assert.deepEqual((await f.search('批注里的暗号')).matches, []);
});
test('comments of an OpenDocument file stand inside the sentence and are taken out of it', needsPython, async () => {
  const ns = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/"';
  const note = '<office:annotation><dc:creator>某人</dc:creator><text:p>夹在中间的批注</text:p></office:annotation>';
  const f = folder({ 'a.odt': zip({ 'content.xml': `<office:document-content ${ns}><office:body><text:h text:outline-level="2">交货</text:h><text:p>付款期限${note}为三十天<office:annotation-end/>整</text:p><text:p>${note}第二段</text:p></office:body></office:document-content>` }) });
  const r = await f.search('付款期限为三十天整');
  assert.deepEqual(r.matches.map(hit => [hit.relativePath, hit.document]), [['a.odt', '交货']], JSON.stringify(r).slice(0, 600));
  assert.deepEqual(partly(r), { 'a.odt': ['comments'] }); assert.equal((await f.search('^第二段$')).matches.length, 1);
  for (const inside of ['夹在中间的批注', '某人']) assert.deepEqual((await f.search(inside)).matches, [], inside);
});
test('what would give a wrong text is still not searched', needsPython, async () => {
  const f = folder({
    'tracked.docx': word(`<w:p><w:ins w:id="1"><w:r><w:t>星河协议书新增</w:t></w:r></w:ins></w:p>`, COMMENTS), 'shared.xlsx': zip({ 'xl/workbook.xml': '<workbook/>', 'xl/worksheets/sheet1.xml': '<worksheet/>', 'xl/revisions/revisionLog1.xml': '<r/>' }),
    'locked.docx': Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(64)]),
    'changed.ods': zip({ 'content.xml': '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"><table:tracked-changes><text:p>星河协议书旧值</text:p></table:tracked-changes><text:p>新值</text:p></office:document-content>' }),
    ...(withPdf ? { 'nopages.pdf': pdf([]), 'noroot.pdf': pdf([{ text: 'x' }], { root: 99 }) } : {}),
  });
  const r = await f.search('星河协议书');
  assert.deepEqual(r.matches, []); assert.equal(r.documentsPartlySearched, undefined);
  const why = Object.fromEntries(r.documentsNotSearched.map(row => [row.relativePath, row.reason]));
  assert.deepEqual([why['tracked.docx'], why['shared.xlsx'], why['changed.ods'], why['locked.docx']], ['document_hidden_content', 'document_hidden_content', 'document_hidden_content', 'document_encrypted'], JSON.stringify(why));
  if (withPdf) assert.ok(why['noroot.pdf'], 'a PDF whose catalog cannot be read is not "searched without a hit" either');
  if (withPdf) assert.equal(why['nopages.pdf'], 'document_hidden_content', 'a PDF whose pages cannot be found is not "searched without a hit"');
});
test('a hit in a Word file names the heading it stands under', needsPython, async () => {
  const f = folder({ 'a.docx': word([p('前言没有标题'), p('第一章 总则', '1'), p('总则里的星河'), p('1.1 范围', 'mine'), p('范围里的星河'), p('目录条目', 'toc'), p('目录后的星河')].join(''), STYLES), 'bare.docx': word(p('没有样式表的星河')) });
  const r = await f.search('星河|没有标题', { allLines: true });
  assert.deepEqual(r.matches.filter(hit => hit.relativePath === 'a.docx').map(hit => [hit.text.trim(), hit.document]), [['前言没有标题', true], ['总则里的星河', '第一章 总则'], ['范围里的星河', '1.1 范围'], ['目录后的星河', '1.1 范围']], JSON.stringify(r).slice(0, 900));
  assert.equal(r.matches.find(hit => hit.relativePath === 'bare.docx').document, true);
  // As passages: hits side by side are one, but never across a heading, so the place is right for all of it.
  assert.deepEqual((await f.search('星河|没有标题')).matches.filter(hit => hit.relativePath === 'a.docx').map(hit => [hit.text, hit.document]).sort(), [['前言没有标题', true], ['总则里的星河', '第一章 总则'], ['范围里的星河\n目录条目\n目录后的星河', '1.1 范围']].sort());
});
test('headings are counted right in awkward files, and body text is never taken for one', needsPython, async () => {
  const outline = (text, level, style = '') => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}<w:outlineLvl w:val="${level}"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const styles = `<w:styles xmlns:w="${W}"><w:style w:styleId="1"><w:name w:val="heading 1"/><w:outlineLvl w:val="0"/></w:style><w:style w:styleId="toc"><w:name w:val="TOC Heading"/><w:basedOn w:val="1"/><w:outlineLvl w:val="9"/></w:style>`
    + '<w:style w:styleId="a"><w:name w:val="甲"/><w:basedOn w:val="b"/></w:style><w:style w:styleId="b"><w:name w:val="乙"/><w:basedOn w:val="a"/></w:style><w:style><w:name w:val="heading 1"/></w:style></w:styles>';
  const body = [p('第一行\n第二行'), p('甲章', '1'), p('星河一'), p(' ', '1'), p('星河二'), outline('乙节', 1), p('星河三'), outline('不是标题', 9, '1'), p('星河四'), p('目录', 'toc'), p('星河五', 'a'),
    '<w:p>\n  <w:pPr><w:pStyle w:val="1"/></w:pPr>\n  <w:r><w:t>丙章</w:t></w:r></w:p>', p('星河六')].join('');
  const f = folder({ 'a.docx': word(body, { 'word/styles.xml': styles, 'word/footnotes.xml': `<w:footnotes xmlns:w="${W}">${p('注里的标题', '1')}${p('星河七')}</w:footnotes>` }) });
  const r = await f.search('星河', { allLines: true });
  assert.deepEqual(r.matches.map(hit => [hit.text.trim(), hit.document]), [['星河一', '甲章'], ['星河二', '甲章'], ['星河三', '乙节'], ['星河四', '乙节'], ['星河五', '乙节'], ['星河六', '丙章'], ['星河七', '注里的标题']]);
});
test('a PDF is read page by page: nothing of a read page is kept, and later pages are not touched before their turn', needsPdf, async () => {
  const file = path.join(root, 'long.pdf'); fs.writeFileSync(file, pdf(Array.from({ length: 12 }, (_, i) => ({ text: 'page' + i, annots: [LINK] }))));
  // 在真的读取器外面数:每读一页时,前面的页还留着多少东西;时限只够读一页时,看过几页的批注。
  const probe = `
import io, json, runpy, sys, time
from pdfplumber.page import Page
kept, looked, pages = [], [], []
text, annots = Page.extract_text, Page.annots.fget
def extract(self, *a, **k):
    kept.append(sum(1 for p in pages if '_layout' in p.__dict__ or '_objects' in p.__dict__)); pages.append(self)
    out = text(self, *a, **k)
    if SLOW: time.sleep(1.6)
    return out
Page.extract_text = extract
Page.annots = property(lambda self: (looked.append(self.page_number), annots(self))[1])
SLOW = sys.argv[3] == 'slow'
sys.argv = [sys.argv[1], '--search', json.dumps({'seconds': 1 if SLOW else 60})]
sys.stdin = io.TextIOWrapper(io.BytesIO(json.dumps([[${JSON.stringify(file)}, 1]]).encode()))
try: runpy.run_path(sys.argv[0], run_name='__main__')
except SystemExit: pass
print(json.dumps({'kept': max(kept), 'looked': sorted(set(looked)), 'read': len(kept)}))`;
  const run = mode => { const r = cp.spawnSync(python, ['-I', '-B', '-X', 'utf8', '-c', probe, HELPER, '-', mode], { windowsHide: true, encoding: 'utf8', timeout: 60000 }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim().split('\n').map(line => JSON.parse(line)); };
  const [all, count] = run('all');
  assert.equal(count.read, 12); assert.equal(count.kept, 0, 'every page is let go after it was read'); assert.match(all.text, /page11/); assert.deepEqual(all.notRead, ['links']);
  const [part, seen] = run('slow');
  assert.deepEqual([seen.read, seen.looked, part.partial, part.nextPage], [1, [1], true, 2], 'one page in the time given, and only that one was looked at');
});
test('a long PDF that is read in several goes keeps what was not read in each of them', needsPython, async () => {
  const file = path.join(root, 'goes.pdf'), helper = path.join(root, 'fake-reader.py'); fs.writeFileSync(file, 'x');
  fs.writeFileSync(helper, `import json, sys
for path, first in json.loads(sys.stdin.buffer.read()):
    print(json.dumps({'path': path, 'text': '## Page %d' % first, 'notRead': ['links'] if first == 1 else ['form'], **({'partial': True, 'nextPage': 2} if first == 1 else {})}))`);
  const once = async () => (await FileVisualIo.documentTexts([file], helper, undefined, 20)).get(file);
  assert.deepEqual((await once()).notRead, ['links']);
  const whole = await once();
  assert.deepEqual([FileVisualIo.textOf(whole), whole.notRead, whole.partial], ['## Page 1\n\n## Page 2', ['form', 'links'], undefined]);
});

// 画出来的字:SmartArt、Excel 的文本框、图表。修前搜不到,也不说没有读(复审 R2)。
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main', C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const para = (...runs) => `<a:p>${runs.map(run => `<a:r><a:t>${run}</a:t></a:r>`).join('')}</a:p>`;
const smart = (...lines) => `<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="${A}"><dgm:ptLst>${lines.map(line => `<dgm:pt><dgm:t>${line}</dgm:t></dgm:pt>`).join('')}</dgm:ptLst></dgm:dataModel>`;
const chart = `<c:chartSpace xmlns:c="${C}" xmlns:a="${A}"><c:title><c:tx><c:rich>${para('华东区', '销量走势')}</c:rich></c:tx></c:title><c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>青浦仓库</c:v></c:pt></c:strCache></c:strRef></c:cat></c:chartSpace>`;
const slides = more => zip({ 'ppt/presentation.xml': '<p/>', 'ppt/slides/slide1.xml': `<p:sld xmlns:p="urn:p" xmlns:a="${A}">${para('组织结构')}</p:sld>`, ...more });
const sheets = more => zip({ 'xl/workbook.xml': '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="汇总" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  'xl/worksheets/sheet1.xml': '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>青浦仓库</t></is></c></row></sheetData></worksheet>', ...more });
test('words that are drawn are found: SmartArt, text boxes in Excel, titles and labels of charts', needsPython, async () => {
  const f = folder({
    'chart.pptx': slides({ 'ppt/charts/chart1.xml': chart }), 'org.pptx': slides({ 'ppt/diagrams/data1.xml': smart(para('总经理 ', '林知远'), para('财务部')) }),
    'org.docx': word(p('见下图'), { 'word/diagrams/data1.xml': smart(para('总经理 林知远')) }),
    'box.xlsx': sheets({ 'xl/drawings/drawing1.xml': `<xdr:wsDr xmlns:xdr="urn:x" xmlns:a="${A}"><xdr:sp><xdr:txBody>${para('口径以', '林知远', '为准')}</xdr:txBody></xdr:sp></xdr:wsDr>`, 'xl/charts/chart1.xml': chart }),
  });
  const r = await f.search('林知远');
  assert.deepEqual(names(r.matches).sort(), ['box.xlsx', 'org.docx', 'org.pptx'], JSON.stringify(r).slice(0, 900));
  assert.equal(r.matches.find(hit => hit.relativePath === 'org.pptx').text, '总经理 林知远', 'one paragraph is one line, however it was typed');
  assert.deepEqual(partly(r), {}, 'everything was read, so nothing is named');
  assert.deepEqual(names((await f.search('华东区销量走势')).matches).sort(), ['box.xlsx', 'chart.pptx']);
  // 图表里存着的分类:在演示文稿里只有这一处;在 Excel 里就是单元格,不报两次
  assert.deepEqual(names((await f.search('青浦仓库')).matches).sort(), ['box.xlsx', 'chart.pptx']);
  // file_read 不给看图形里的字:要说出来,不能叫人去那里找
  assert.deepEqual(r.matches.map(hit => hit.document), ['drawing', 'drawing', 'drawing']); assert.match(r.documentNote, /which file_read does not show/);
  const body = await f.search('见下图');
  assert.equal(body.matches[0].document, true); assert.doesNotMatch(body.documentNote, /drawing/);
});
test('the same words are reported once: categories of every series, and the stand-in for old versions of Office', needsPython, async () => {
  const labels = '<c:ser><c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>青浦仓库</c:v></c:pt></c:strCache></c:strRef></c:cat></c:ser>';
  const box = `<xdr:sp><xdr:txBody>${para('口径以财务部为准')}</xdr:txBody></xdr:sp>`;
  const f = folder({ 'four.pptx': slides({ 'ppt/charts/chart1.xml': `<c:chartSpace xmlns:c="${C}">${labels.repeat(4)}</c:chartSpace>` }),
    'box.xlsx': sheets({ 'xl/drawings/drawing1.xml': `<xdr:wsDr xmlns:xdr="urn:x" xmlns:a="${A}" xmlns:mc="urn:mc"><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback>${box}<xdr:sp>${para('此图表在您的 Excel 版本中不可用')}</xdr:sp></mc:Fallback></mc:AlternateContent></xdr:wsDr>` }) });
  assert.equal((await f.search('青浦仓库')).matches.filter(hit => hit.relativePath === 'four.pptx').length, 1);
  assert.equal((await f.search('口径以')).matches.length, 1);
  assert.equal((await f.search('不可用')).matches.length, 0);
});
test('a drawing that cannot be read is named, and the text of the document is still searched', needsPython, async () => {
  const f = folder({ 'broken.pptx': slides({ 'ppt/diagrams/data1.xml': '<dgm:dataModel><unclosed>', 'ppt/diagrams/data2.xml': smart(para('采购部')) }) });
  const r = await f.search('组织结构');
  assert.deepEqual(names(r.matches), ['broken.pptx']); assert.deepEqual(partly(r), { 'broken.pptx': ['drawings'] }); assert.match(r.documentsPartlyHint, /drawings/);
  assert.deepEqual(names((await f.search('采购部')).matches), ['broken.pptx'], 'one bad part does not hide the others');
});
