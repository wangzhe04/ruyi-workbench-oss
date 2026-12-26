'use strict';
// "Searched" and "read" have to be true (3.3, readers with fresh eyes, 25 December 2026): what was not searched is named with its
// reason, and numbers that stand apart in the document never run together. Each case here was silent or wrong before.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const { EventEmitter } = require('node:events'), { PassThrough } = require('node:stream'), { test, after } = require('node:test');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-reading-truth-')), home = path.join(root, 'home'), data = path.join(home, '.ruyi-workbench');
fs.mkdirSync(data, { recursive: true }); process.env.WIN_CLAUDE_WORKBENCH_HOME = data; process.env.RUYI_HOME = data;
const runs = (exe, code) => { const r = cp.spawnSync(exe, ['-I', '-B', '-X', 'utf8', '-c', code + '; import sys; print(sys.executable)'], { windowsHide: true, encoding: 'utf8', timeout: 20000 }); return r.status === 0 ? r.stdout.trim() : ''; };
const candidates = [process.env.RUYI_BUNDLED_PYTHON, 'python', 'python3'].filter(Boolean);
const withPdf = candidates.map(exe => runs(exe, 'import pdfplumber')).find(Boolean), python = withPdf || candidates.map(exe => runs(exe, 'import zipfile')).find(Boolean);
if (python) process.env.RUYI_BUNDLED_PYTHON = python;
const { zipWrite } = require('../lib/zip-write');
const srv = require(path.resolve(__dirname, '../../ruyi-workbench/app/server.js'));
const { FileVisualIo, __eval } = require('../lib/server-internals').loadServerInternals(['FileVisualIo'], { withEval: true });
const HELPER = path.resolve(__dirname, '../../ruyi-workbench/resources/native-file-read.py');
after(() => { try { srv.killAllMcpClients(); } catch {} try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} });
const needsPython = { skip: python ? false : 'no Python' }, needsPdf = { skip: withPdf ? false : 'no Python with pdfplumber' };

let n = 0;
function folder(files) {
  const ws = path.join(home, 'p' + (++n)); fs.mkdirSync(ws, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true }); fs.writeFileSync(path.join(ws, name), bytes); }
  const id = n, call = (tool, args) => srv.toolCall(tool, args, { sessionId: 'sess_truth_' + id, turnSeq: 1, workingDir: ws, session: { cwd: ws }, config: {} });
  return { ws, call, search: (pattern, more) => call('file_search', { pattern, ...more }), read: async name => (await FileVisualIo.document(path.join(ws, name), {}, HELPER)) };
}
const zip = parts => zipWrite(Object.entries(parts).map(([name, text]) => ({ name, data: Buffer.from(text, 'utf8') })));
const names = rows => (rows || []).map(row => row.relativePath), reasons = r => Object.fromEntries((r.documentsNotSearched || []).map(row => [row.relativePath, row.reason]));
const lines = r => { assert.equal(r.ok, true, JSON.stringify(r).slice(0, 300)); return r.content.split('\n').filter(line => line && !line.startsWith('## ')); };

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:w16se="http://schemas.microsoft.com/office/word/2015/wordml/symex"';
const word = (body, more = {}) => zip({ 'word/document.xml': `<w:document ${W}><w:body>${body}</w:body></w:document>`, ...more });
const run = (text, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t>${text}</w:t></w:r>`, raised = text => run(text, '<w:vertAlign w:val="superscript"/>'), lowered = text => run(text, '<w:vertAlign w:val="subscript"/>');
const para = (...inside) => `<w:p>${inside.join('')}</w:p>`, math = inside => `<m:oMath>${inside}</m:oMath>`, mr = text => `<m:r><m:t>${text}</m:t></m:r>`;
const field = kind => `<w:r><w:fldChar w:fldCharType="${kind}"/></w:r>`, tick = state => `<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:checkBox><w:sizeAuto/>${state}</w:checkBox></w:ffData></w:fldChar></w:r><w:r><w:instrText> FORMCHECKBOX </w:instrText></w:r>${field('end')}`;
const STYLES = `<w:styles ${W}><w:style w:type="character" w:styleId="Up"><w:rPr><w:vertAlign w:val="superscript"/></w:rPr></w:style><w:style w:type="character" w:styleId="UpToo"><w:basedOn w:val="Up"/></w:style><w:style w:type="character" w:styleId="Old"><w:rPr><w:strike/></w:rPr></w:style><w:style w:type="character" w:styleId="Round"><w:basedOn w:val="Round"/></w:style></w:styles>`;
const pick = text => `<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:ddList><w:listEntry w:val="${text}"/></w:ddList></w:ffData></w:fldChar></w:r><w:r><w:instrText> FORMDROPDOWN </w:instrText></w:r>`;
// Each row: what stands in the paragraph, and what a person reads there.
const WORD = [
  [para('<w:pPr><w:tabs><w:tab w:val="right" w:pos="9000"/><w:tab w:val="clear" w:pos="1"/></w:tabs></w:pPr>', run('12'), '<w:r><w:tab/></w:r>', run('30'), '<w:r><w:tab/></w:r>', run('360')), '12\t30\t360'],
  [para(run('Q1 2025'), '<w:r><w:br/></w:r>', run('300 元')), 'Q1 2025\n300 元'],
  [para(run('2024'), '<w:r><w:noBreakHyphen/></w:r>', run('2025')), '2024-2025'],
  [para(run('5'), '<w:r><w:sym w:font="Symbol" w:char="F0B1"/></w:r>', run('3 mm')), '5±3 mm'],
  [para('<w:r><w:sym w:font="Wingdings" w:char="F0FE"/></w:r>', run('是')), '☑是'],
  [para(run('约 10'), raised('6'), run(' 个')), '约 10^6 个'],
  [para(run('总价 360'), raised('1'), raised('2'), run('0 元')), '总价 360^12 0 元'],
  [para(run('面积 12 m'), raised('2')), '面积 12 m2'],
  [para(run('H'), lowered('2'), run('O, x1'), lowered('3')), 'H2O, x1_3'],
  [para(run('占 '), math(`<m:f><m:num>${mr('1')}</m:num><m:den>${mr('2')}</m:den></m:f>`)), '占 1/2'],
  [para(math(`<m:sSup><m:e>${mr('10')}</m:e><m:sup>${mr('6')}</m:sup></m:sSup>`)), '10^6'],
  [para(run('长 2'), math(`<m:f><m:num>${mr('1')}</m:num><m:den>${mr('2')}</m:den></m:f>`), run('5 米')), '长 2 1/2 5 米'],
  [para(math(`<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr><m:e>${mr('x=1')}</m:e></m:d>`)), '{x=1'],
  [para(run('10'), raised('-'), raised('6')), '10^-6'],
  // A picture beside the text: its position is written in the file as text of an element.
  [para('<w:r><w:drawing><wp:anchor><wp:positionH><wp:posOffset>19050</wp:posOffset></wp:positionH></wp:anchor></w:drawing></w:r>', run('总价 360')), '总价 360'],
  [para(run('合计 360'), '<w:r><w:pict><w:txbxContent>' + para(run('30')) + '</w:txbxContent></w:pict></w:r>'), '合计 360\n30'],
  // The same box written twice, the second time for old versions of Office.
  [para(run('框'), '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:txbxContent>' + para(run('订金 50')) + '</w:txbxContent></mc:Choice><mc:Fallback><w:pict><w:txbxContent>' + para(run('订金 50')) + '</w:txbxContent></w:pict></mc:Fallback></mc:AlternateContent></w:r>'), '框\n订金 50'],
  [para(run('盒'), '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:txbxContent>' + para(run('甲')) + '</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>' + para(run('甲')) + para(run('乙 88')) + '</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r>'), '盒\n甲\n乙 88'],
  [para('<w:hyperlink>'.repeat(900) + run('很深') + '</w:hyperlink>'.repeat(900)), '很深'],
  [para(run('第 '), '<w:r><w:instrText> PAGE </w:instrText></w:r>', run('7'), run(' 页')), '第 7 页'],
  // A field inside a field: { = { NUMPAGES } - 1 } shows 11. What the inner one shows is part of the formula of the outer one.
  [para(run('共 '), field('begin'), '<w:r><w:instrText> = </w:instrText></w:r>', field('begin'), '<w:r><w:instrText> NUMPAGES </w:instrText></w:r>', field('separate'), run('12'), field('end'), '<w:r><w:instrText> - 1 </w:instrText></w:r>', field('separate'), run('11'), field('end'), run(' 页')), '共 11 页'],
  [para(field('begin'), run('没有写完的域 5')), '没有写完的域 5'],
  // Struck: the old price and the new one are two numbers.
  [para(run('价 '), run('199', '<w:strike/>'), run('99'), run('0', '<w:strike w:val="0"/>')), '价 199 990'],
  // Raised, lowered or struck by a style of its own, or by the one that this comes from.
  [para(run('10'), run('6', '<w:rStyle w:val="Up"/>'), run(' 与 10'), run('3', '<w:rStyle w:val="UpToo"/>'), run('，10'), run('4', '<w:rStyle w:val="UpToo"/><w:vertAlign w:val="baseline"/>'), run('；5'), run('7', '<w:rStyle w:val="Old"/>'), run('；10'), run('8', '<w:rStyle w:val="Up"/><w:strike w:val="0"/>')), '10^6 与 10^3，104；5 7；10^8'],
  // What was picked in an old form stands in the field itself, not in its text.
  [para(run('颜色 '), '<w:r><w:fldChar w:fldCharType="begin"><w:ffData><w:name w:val="a"/><w:ddList><w:result w:val="1"/><w:listEntry w:val="红"/><w:listEntry w:val="蓝"/></w:ddList></w:ffData></w:fldChar></w:r>', '<w:r><w:instrText> FORMDROPDOWN </w:instrText></w:r>', field('end'), run(' 同意 '), tick('<w:default w:val="0"/><w:checked/>'), run(' 加急 '), tick('<w:default w:val="0"/>')), '颜色 蓝 同意 ☑ 加急 ☐'],
  // … once: some programs write the choice as text, too. And it stays apart from the numbers beside it, or inside the formula of another field.
  [para(run('共 '), pick('12'), field('separate'), run('12'), field('end'), run(' 件')), '共 12 件'],
  [para(run('等级 5'), pick('12'), field('end'), run('3 公斤')), '等级 5 12 3 公斤'],
  [para(run('甲 '), field('begin'), '<w:r><w:instrText> IF </w:instrText></w:r>', tick('<w:checked/>'), field('separate'), run('11'), field('end')), '甲 11'],
  // A field that draws a sign and has no text: something is missing here.
  [para(run('5'), field('begin'), '<w:r><w:instrText> SYMBOL 177 \\f "Symbol" </w:instrText></w:r>', field('end'), run('3 mm')), '5\ufffd3 mm'],
  [para(run('5 '), field('begin'), '<w:r><w:instrText> SYMBOL 177 </w:instrText></w:r>', field('separate'), field('end'), run('3 mm')), '5 \ufffd3 mm'],
  [para(run('色 '), pick('红'), field('separate'), run(' '), field('end'), run('完')), '色 红 完'],
  [para(run('3 '), field('begin'), '<w:r><w:instrText> e</w:instrText></w:r><w:r><w:instrText>q \\f(1,2) </w:instrText></w:r>', field('end'), run(' kg')), '3 \ufffd kg'],
  [para(run('好'), '<w:r><mc:AlternateContent><mc:Choice Requires="w16se"><w16se:symEx w16se:font="Segoe UI Emoji" w16se:char="1F60A"/></mc:Choice><mc:Fallback><w:t>😊</w:t></mc:Fallback></mc:AlternateContent></w:r>'), '好😊'],
];
test('Word: what stands apart stays apart', needsPython, async () => {
  const f = folder({ 'a.docx': word(WORD.map(([xml]) => xml).join(''), { 'word/styles.xml': STYLES }) });
  assert.deepEqual(lines(await f.read('a.docx')), WORD.flatMap(([, text]) => text.split('\n')));
  // The search reads the same text, and a hit after a line break still finds its heading.
  assert.deepEqual((await f.search('没有写完的域')).documentsPartlySearched, [{ relativePath: 'a.docx', notRead: ['fields'] }]);
  assert.deepEqual((await f.search('12\\t30\\t360')).matches.map(hit => hit.text), ['12\t30\t360']); assert.equal((await f.search('1230360')).matches.length, 0);
  const g = folder({ 'b.docx': word('<w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr>' + run('甲') + '</w:p>' + para(run('一'), '<w:r><w:br/></w:r>', run('二')) + '<w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr>' + run('乙') + '</w:p>' + para(run('金额 360'))) });
  assert.deepEqual((await g.search('360')).matches.map(hit => hit.document), ['乙']);
});
test('PowerPoint, OpenDocument and Excel: the same', needsPython, async () => {
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"', ODF = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"';
  const f = folder({
    'a.pptx': zip({ 'ppt/presentation.xml': '<p/>', 'ppt/slides/slide.xml': `<s ${A}><a:p><a:r><a:t>10</a:t></a:r><a:br/><a:r><a:t>20</a:t></a:r></a:p><a:p><a:r><a:t>10</a:t></a:r><a:r><a:rPr baseline="30000"/><a:t>6</a:t></a:r></a:p><a:p><a:r><a:rPr strike="sngStrike"/><a:t>199</a:t></a:r><a:r><a:rPr strike="noStrike"/><a:t>99</a:t></a:r></a:p></s>`, 'ppt/slides/slide2.xml': `<s ${A}><a:p><a:r><a:t>第二张</a:t></a:r></a:p></s>` }),
    'b.odt': zip({ 'content.xml': `<office:document-content ${ODF}><office:automatic-styles><style:style style:name="T1"><style:text-properties style:text-position="super 58%"/></style:style><style:style style:name="T2"><style:text-properties style:text-line-through-style="solid"/></style:style></office:automatic-styles><office:body>`
      + '<text:p>12<text:tab/>30<text:line-break/>40<text:s text:c="3"/>56</text:p><text:p>360<text:note><text:note-citation>1</text:note-citation><text:note-body><text:p>含税 13</text:p></text:note-body></text:note>元</text:p>'
      + '<text:p>10<text:span text:style-name="T1">6</text:span></text:p><text:p><text:span text:style-name="T2">199</text:span>99</text:p><text:p>共 5<draw:frame><svg:desc>图 7</svg:desc></draw:frame>8</text:p></office:body></office:document-content>' }),
    'c.xlsx': zip({ 'xl/workbook.xml': '<workbook/>', 'xl/sharedStrings.xml': '<sst><si><r><t>10</t></r><r><rPr><vertAlign val="superscript"/></rPr><t>6</t></r></si><si><t>東京</t><rPh><t>トウキョウ</t></rPh></si><si><r><rPr><strike/></rPr><t>199</t></r><r><t>99</t></r></si></sst>', 'xl/worksheets/sheet1.xml': '<worksheet><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1"><v>12</v></c><c r="D1" t="s"><v>2</v></c><c r="E1" t="inlineStr"><is><r><rPr><strike/></rPr><t>5</t></r><r><t>4</t></r></is></c></row></worksheet>' }),
  });
  assert.deepEqual(lines(await f.read('a.pptx')), ['10', '20', '10^6', '199 99', '第二张']);
  assert.deepEqual(lines(await f.read('b.odt')), ['12\t30', '40   56', '360 [1] 元', '含税 13', '10^6', '199 99', '共 5 图 7 8']);
  assert.deepEqual(lines(await f.read('c.xlsx')), ['A1: 10^6\tB1: 東京\tC1: 12\tD1: 199 99\tE1: 5 4']);
});
test('under protection the text is the same, and what is private stays in one piece', needsPython, async () => {
  // The real reader behind the real host side; only the checked runtime of the full package is replaced by this Python.
  __eval('MediaImageHooks.runLocalMediaHelper = (...args) => globalThis.__truthHelper(...args)');
  globalThis.__truthHelper = async (_name, args, input) => JSON.parse(cp.spawnSync(python, ['-I', '-B', '-X', 'utf8', HELPER, ...args], { windowsHide: true, input }).stdout.toString('utf8'));
  // Personal data on, and a rule of the user's own (in the product a worker finds its hits).
  const rules = [{ kind: 'regex', id: 'own', value: 'PRJ-\\d{8}', category: 'CREDENTIAL' }], config = { personal: true, rules }, hits = text => [...text.matchAll(/PRJ-\d{8}/g)].map(hit => ({ ruleIds: ['own'], category: 'CREDENTIAL', start: hit.index, end: hit.index + hit[0].length }));
  const policy = { config, prepareDetector: async () => __eval('PrivacyCore').createDetector({ ...config, regexMatches: hits }) };
  const file = (ext, parts) => FileVisualIo.protectedDocument('a' + ext, { as: 'text' }, null, undefined, zip({ '[Content_Types].xml': '<Types/>', ...parts }), policy), read = body => file('.docx', { 'word/document.xml': `<w:document ${W}><w:body>${body}</w:body></w:document>` });
  for (const [xml, text] of WORD.slice(0, 4).concat([WORD[5], WORD[7]])) assert.equal((await read(xml)).content, text);
  // The sign that is put between two numbers must not hide an address, a phone number or an ID from the protection …
  const struck = text => run(text, '<w:strike/>');
  for (const [parts, text] of [[[run('user12'), struck('34@example.com')], 'user1234@example.com'], [[run('user12'), struck('34＠example.com')], 'user1234＠example.com'], [[run('身份证 11010519491231'), struck('002X')], '身份证 11010519491231002X'],
    [[run('电话 1380013'), raised('8000')], '电话 13800138000'], [[run('138-1234'), struck('-5678')], '138-1234-5678'], [[run('PRJ-2024'), struck('0017')], 'PRJ-20240017']]) assert.equal((await read(para(...parts))).content, text);
  // … nor in a picture or for the index, where nobody can ask the rules: there it is one piece as it always was.
  assert.equal((await FileVisualIo.protectedDocument('a.docx', { as: 'text' }, null, undefined, zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': `<w:document ${W}><w:body>${para(run('PRJ-2024'), struck('0017'))}</w:body></w:document>` }))).content, 'PRJ-20240017');
  // … and everything else stays readable and apart.
  for (const [parts, text] of [[[run('价 '), struck('199'), run('99 元')], '价 199 99 元'], [[run('电话 13812345678'), raised('1')], '电话 13812345678^1'], [[struck('1200000'), run('1150000')], '1200000 1150000'], [[struck('2024-12-25'), run('2024-12-26')], '2024-12-25 2024-12-26'],
    [[run('10'), raised('3'), run(' 10'), raised('4'), run(' 10'), raised('5'), run(' 10'), raised('6')], '10^3 10^4 10^5 10^6'], [[run('不认识的字 \ufffd')], '不认识的字 \ufffd'], [[run('面积10'), raised('6'), run('平方米,联系zhang@example.com。')], '面积10^6平方米,联系zhang@example.com。']]) assert.equal((await read(para(...parts))).content, text);
  const X = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', cell = (ref, i) => `<c r="${ref}" t="s"><v>${i}</v></c>`;
  const table = await file('.xlsx', { 'xl/workbook.xml': `<workbook ${X}><sheets><sheet name="a" sheetId="1" r:id="r1"/></sheets></workbook>`, 'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst ${X}><si><t>不认识的字 \ufffd</t></si><si><r><t>电话 1380013</t></r><r><rPr><strike/></rPr><t>8000</t></r></si><si><r><t>10</t></r><r><rPr><vertAlign val="superscript"/></rPr><t>6</t></r></si></sst>`, 'xl/worksheets/sheet1.xml': `<worksheet ${X}><sheetData><row r="1">${cell('A1', 0)}${cell('B1', 1)}${cell('C1', 2)}</row></sheetData></worksheet>` });
  assert.equal(table.content, 'A1: 不认识的字 \ufffd\tB1: 电话 13800138000\tC1: 10^6', JSON.stringify(table));
  assert.equal((await read(para(run('5'), '<w:r><w:sym w:font="Company Logo" w:char="F0A1"/></w:r>', run('3')))).ok, false);
});
test('every worksheet counts, whatever its part is called, and one that is not there is named', needsPython, async () => {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', sheet = text => `<worksheet><row><c r="A1" t="str"><v>${text}</v></c></row></worksheet>`;
  const book = (sheets, rels, parts) => zip({ 'xl/workbook.xml': `<workbook xmlns:r="${REL}"><sheets>${sheets.map(([name, id]) => `<sheet name="${name}" r:id="${id}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${rels.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`, ...parts });
  const f = folder({ 'a.xlsx': book([['一月', 'a'], ['二月', 'b'], ['图', 'c'], ['三月', 'd']], [['a', 'worksheet', 'worksheets/sheet.xml'], ['b', 'worksheet', 'worksheets/Sheet2.xml'], ['c', 'chartsheet', 'chartsheets/sheet1.xml'], ['d', 'worksheet', 'worksheets/gone.xml']],
    { 'xl/worksheets/sheet.xml': sheet('甲暗号'), 'xl/worksheets/Sheet2.xml': sheet('乙暗号'), 'xl/chartsheets/sheet1.xml': '<chartsheet/>' }) });
  const whole = await f.read('a.xlsx'); assert.deepEqual(whole.content.split('\n').filter(line => line.startsWith('## ')).map(line => line.split('"')[1]), ['一月', '二月']);
  assert.deepEqual(whole.sheetsNotRead, ['三月'], 'the picture sheet has no cells, the lost one is named'); assert.match(whole.hint, /三月/);
  const r = await f.search('暗号'); assert.deepEqual(r.matches.map(hit => hit.document), ['Sheet "一月"', 'Sheet "二月"']); assert.deepEqual(r.documentsPartlySearched, [{ relativePath: 'a.xlsx', notRead: ['sheets'] }]);
  // The name of a sheet was written by a person.
  const named = await f.search('二月'); assert.deepEqual(named.matches.map(hit => [hit.text, hit.document]), [['二月', 'Sheet "二月"']]); assert.equal((await f.search('worksheets')).matches.length, 0, 'the rest of that line is ours');
  const profile = await f.call('data_profile', { path: path.join(f.ws, 'a.xlsx'), sheet: '一月' }); assert.equal(profile.ok, true, JSON.stringify(profile).slice(0, 300)); assert.deepEqual(profile.sheetsNotRead, ['三月']);
  const lost = await f.call('data_profile', { path: path.join(f.ws, 'a.xlsx'), sheet: '三月' }); assert.equal(lost.code, 'sheet_not_found'); assert.match(lost.error, /not in the file/); assert.deepEqual(lost.sheetsNotRead, ['三月']);
});
test('a document that could not be opened for a moment is asked for again', needsPython, async () => {
  const f = folder({ 'a.docx': word(para(run('x'))), 'b.docx': word(para(run('y'))) }), stub = path.join(root, 'stub.py'), said = path.join(root, 'said'), file = path.join(f.ws, 'a.docx');
  for (const code of ['file_unavailable', 'read_failed']) {
    fs.writeFileSync(said, ''); fs.utimesSync(file, new Date(), new Date(Date.now() - (code === 'read_failed' ? 5000 : 0)));
    fs.writeFileSync(stub, `import json,sys\nfiles=json.loads(sys.stdin.buffer.read())\nfirst=not open(${JSON.stringify(said)}).read()\nopen(${JSON.stringify(said)},'a').write('x')\nfor name,page in files: print(json.dumps({'path':name,**({'code':'${code}'} if first else {'text':'here'})}))\n`);
    assert.equal((await FileVisualIo.documentTexts([file], stub, null, 5)).get(file).code, code); assert.equal(FileVisualIo.textOf((await FileVisualIo.documentTexts([file], stub, null, 5)).get(file)), 'here');
  }
  // A folder with the name of a document cannot be opened as a file: the same error as for a file in use.
  const dir = path.join(f.ws, 'c.docx'); fs.mkdirSync(dir);
  const out = cp.spawnSync(python, ['-I', '-B', '-X', 'utf8', HELPER, '--search', '{"seconds":5}'], { windowsHide: true, encoding: 'utf8', input: JSON.stringify([[dir, 1], [path.join(f.ws, 'gone.docx'), 1], [path.join(f.ws, 'b.docx'), 1]]) }).stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(out.map(row => row.code || 'read'), ['file_unavailable', 'file_unavailable', 'read']);
  const gone = path.join(f.ws, 'gone.docx'); assert.equal((await FileVisualIo.documentTexts([gone], stub, null, 5)).get(gone).code, 'file_unavailable', 'gone is not a matter of time');
});

// A stand-in for rg: the search itself ends at once without a hit, the listing (--files) says a part of the names and then nothing more.
function slowListing(part, { highBytes = true, dies = true } = {}) {
  const real = cp.spawn; let asked = 0;
  cp.spawn = (exe, args, ...rest) => {
    if (!args?.includes('--no-messages') && !args?.includes('--json')) return real(exe, args, ...rest);
    const listing = args.includes('--files'), child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kill = () => { if (!dies) return; child.stdout.end(); setImmediate(() => child.emit('close', null)); };
    if (args.includes('-l') && !highBytes) return child;   // the list of files that are not plain ASCII
    if (listing) asked += 1; setImmediate(() => { child.stdout.write(listing ? part : '{"type":"summary"}\n'); if (!listing) { child.stdout.end(); child.emit('close', 1); } }); return child;
  };
  return { asked: () => asked, end: () => { cp.spawn = real; } };
}
const usesRg = async f => (await f.search('zzz')).engine === 'rg';
test('a folder that takes long to list: what was listed is searched, and the rest is not called "nothing found"', needsPython, async t => {
  const f = folder({ 'a.docx': word(para(run('合同暗号'))), 'b.docx': word(para(run('合同暗号'))), 'c.txt': 'text' }); if (!await usesRg(f)) return t.skip('no rg here');
  for (const [part, found] of [['', []], ['a.docx\nb.do', ['a.docx']]]) {
    const slow = slowListing(part); try {
      const r = await f.search('暗号', { rgTimeoutMs: 400 }); assert.ok(slow.asked() > 0);
      assert.deepEqual(names(r.matches), found, JSON.stringify(r).slice(0, 600)); assert.equal(r.truncated, true); assert.equal(r.documentsListIncomplete, true); assert.match(r.documentsHint, /not all|NOT/i); assert.match(r.skippedLargeHint, /could not be checked/);
    } finally { slow.end(); }
  }
  const stuck = slowListing('', { dies: false }), from = Date.now(); try { assert.equal((await f.search('暗号', { rgTimeoutMs: 400 })).documentsListIncomplete, true); assert.ok(Date.now() - from < 20000, 'a program that does not end cannot hold the search'); } finally { stuck.end(); }
  const whole = await f.search('暗号'); assert.deepEqual(names(whole.matches).sort(), ['a.docx', 'b.docx']); assert.equal(whole.documentsListIncomplete, undefined); assert.equal(whole.truncated, undefined);
});
test('Chinese text files in another encoding that there was no time for are not called "nothing found"', async t => {
  const f = folder({ 'a.txt': Buffer.from('bacfcdac', 'hex') }); if (!await usesRg(f)) return t.skip('no rg here'); assert.equal((await f.search('合同')).matches.length, 1);
  const slow = slowListing('', { highBytes: false }); try { const r = await f.search('合同', { rgTimeoutMs: 300 }); assert.equal(r.truncated, true); assert.match(r.otherEncodingsHint, /GBK/); } finally { slow.end(); }
});
test('a damaged picture is damaged, not in use', needsPdf, async () => {
  const f = folder({ 'broken.bmp': Buffer.from('BM' + 'x'.repeat(60)) }); assert.equal((await f.read('broken.bmp')).code, 'document_invalid');
});
test('old Office files are named, a table that only bears such a name is searched', needsPython, async () => {
  const ole = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(600), Buffer.from('合同暗号', 'utf16le')]);
  const f = folder({ '旧合同.doc': ole, '旧表.xls': ole, '导出.xls': '<table><tr><td>合同暗号</td></tr></table>', '新.xlsb': zip({ 'xl/workbook.bin': 'x' }), 'letter.rtf': "{\\rtf1\\ansi\\ansicpg936{\\fonttbl{\\f0 SimSun;}}\\f0 \\'ba\\'cf\\par}", 'note.txt': '合同暗号' });
  for (const more of [{}, { glob: '*' }]) {
    const r = await f.search('暗号', more); assert.deepEqual(names(r.matches).sort(), ['note.txt', '导出.xls'].sort(), JSON.stringify(r).slice(0, 800));
    assert.deepEqual(reasons(r), { '旧合同.doc': 'old_format', '旧表.xls': 'old_format', '新.xlsb': 'format_not_read', 'letter.rtf': 'format_not_read' }); assert.match(r.documentsHint, /\.docx/);
  }
  const none = folder({ 'only.doc': ole }); assert.equal((await none.search('暗号')).documentsNotSearchedCount, 1, 'also when there is no document of a new kind');
});
test('files that another program holds, and what the search program cannot open, are named', { skip: process.platform === 'win32' ? false : 'locks of this kind exist on Windows only' }, async () => {
  const f = folder({ 'locked.csv': 'a,暗号', 'free.csv': 'a,暗号' });
  const holder = cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$f=[IO.File]::Open($env:RUYI_LOCK,'Open','Read','None');[Console]::Out.WriteLine('held');[Console]::In.ReadLine()|Out-Null;$f.Dispose()"], { windowsHide: true, env: { ...process.env, RUYI_LOCK: path.join(f.ws, 'locked.csv') }, stdio: ['pipe', 'pipe', 'ignore'] });
  try {
    await new Promise((done, failed) => { holder.stdout.once('data', done); holder.once('error', failed); holder.once('exit', () => failed(Error('the holder ended'))); });
    for (const pattern of ['暗号', '暗号(?=)']) {   // the second one only the built-in engine understands
      const r = await f.search(pattern); assert.deepEqual(names(r.matches), ['free.csv'], JSON.stringify(r)); assert.deepEqual(r.filesNotRead, [{ relativePath: 'locked.csv', reason: 'in_use' }], pattern); assert.equal(r.filesNotReadCount, 1); assert.match(r.filesNotReadHint, /NOT searched/);
    }
    // Beside a document the .csv files are searched apart from the rest and put in order with it.
    fs.writeFileSync(path.join(f.ws, 'x.docx'), word(para(run('别的'))));
    for (const pattern of ['暗号', '暗号(?=)']) { const r = await f.search(pattern); assert.deepEqual([names(r.matches), r.filesNotRead], [['free.csv'], [{ relativePath: 'locked.csv', reason: 'in_use' }]], pattern); }
  } finally { holder.stdin.end('\n'); await new Promise(done => holder.once('exit', done)); }
  assert.equal((await f.search('暗号')).filesNotRead, undefined);
});
test('a pattern that is also plain text finds it in documents, too', needsPython, async () => {
  const f = folder({ 'a.docx': word(para(run('金额(元)写在这里'))), 'b.docx': word(para(run('别的'))) }), r = await f.search('金额(元)');
  assert.deepEqual(names(r.matches), ['a.docx']); assert.match(r.patternNote, /literal/);
  fs.writeFileSync(path.join(f.ws, 'c.txt'), '金额元'); const both = await f.search('金额(元)'); assert.deepEqual(names(both.matches).sort(), ['a.docx', 'c.txt'], 'the text file fits the pattern, the document the words'); assert.match(both.patternNote, /also searched as literal text/);
  assert.equal((await f.search('没有(这个)')).patternNote, undefined);
  const plus = folder({ 'a.docx': word(para(run('AAB'))), 'b.docx': word(para(run('A+B'))) }); assert.deepEqual(names((await plus.search('A+B')).matches).sort(), ['a.docx', 'b.docx']);
  const g = folder({ 'a.docx': word(para(run('金额元'))), 'b.docx': word(para(run('金额(元)'))), 'c.txt': '金额(元)' }), all = await g.search('金额(元)'); assert.deepEqual(names(all.matches).sort(), ['a.docx', 'b.docx', 'c.txt'], JSON.stringify(all).slice(0, 500)); assert.match(all.patternNote, /also searched as literal text/);
});

// The smallest PDF with one font. objects[2] is the font; pages: the operators of each page.
function pdf(pages, font, { extra = [], trailer = '' } = {}) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', font, ...extra], kids = [], add = body => objects.push(body);
  for (const text of pages) { const stream = `BT /F1 12 Tf 20 100 Td ${text} Tj ET`, content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`); kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${content} 0 R >>`) + ' 0 R'); }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.7\n'; const offsets = []; objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; }); const xref = out.length;
  return Buffer.from(out + `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${trailer} >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}
const PLAIN = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
const NO_TABLE = ['<< /Type /Font /Subtype /Type0 /BaseFont /Unknown /Encoding /Identity-H /DescendantFonts [4 0 R] >>', { extra: ['<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Unknown /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 >>'] }];
test('a PDF whose letters cannot be decoded does not count as searched', needsPdf, async () => {
  const f = folder({ 'coded.pdf': pdf(['<010201030104010501060107>', '<01080109010a010b010c010d>'], ...NO_TABLE), 'plain.pdf': pdf(['(harbor words)'], PLAIN) });
  const r = await f.search('harbor'); assert.deepEqual(names(r.matches), ['plain.pdf']); assert.deepEqual(reasons(r), { 'coded.pdf': 'text_not_decodable' }, JSON.stringify(r).slice(0, 700)); assert.equal(r.documentsSearched, 1);
  const read = await f.call('file_read', { path: path.join(f.ws, 'coded.pdf') }); assert.match(String(read.hint), /1-2.*cannot be decoded/);
});
test('a PDF with a password says so', needsPdf, async () => {
  const f = folder({ 'secret.pdf': pdf(['(hidden)'], PLAIN, { extra: [`<< /Filter /Standard /V 1 /R 2 /Length 40 /P -4 /O <${'11'.repeat(32)}> /U <${'22'.repeat(32)}> >>`], trailer: '/Encrypt 4 0 R /ID [<00> <00>]' }) });
  assert.deepEqual(reasons(await f.search('hidden')), { 'secret.pdf': 'document_encrypted' }); const read = await f.read('secret.pdf'); assert.equal(read.code, 'document_encrypted'); assert.match(read.hint, /password/i);
});
test('searching again is only advised where it helps', needsPdf, async () => {
  const f = folder({ 'scan.pdf': pdf(['()'], PLAIN) }), r = await f.search('x'); assert.deepEqual(reasons(r), { 'scan.pdf': 'no_text_only_images' }); assert.doesNotMatch(r.documentsHint, /Searching again/);
});
test('merging tables speaks of the subfolders', () => {
  const text = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/resources/playbooks/merge-excel.json'), 'utf8')).promptTemplate;
  assert.match(text, /子文件夹[^\n]*问我/); assert.match(text, /没合进去的子文件夹也列出来/);
});
