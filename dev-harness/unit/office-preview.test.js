'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { word, workbook, slides } = require('../lib/office-preview-fixtures');
const { zipWrite } = require('../lib/zip-write');
let root, FileVisualIo;
after(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); });
const read = (name, bytes, snapshot) => {
  if (!root) {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'office-preview-'));
    process.env.HOME = process.env.USERPROFILE = root;
    process.env.WIN_CLAUDE_WORKBENCH_HOME = process.env.RUYI_HOME = path.join(root, 'data');
    ({ FileVisualIo } = require('../lib/server-internals').loadServerInternals(['FileVisualIo']));
  }
  const file = path.join(root, name);
  fs.writeFileSync(file, bytes);
  return FileVisualIo.officePreview(file, snapshot);
};

test('Word preserves order and literal text, spans and the first 200 paragraphs including table cells', async () => {
  const result = await read('test.DOCX', word('Head', 201));
  assert.equal(result.kind, 'office');
  assert.deepEqual(result.blocks.slice(0, 3), [
    { type: 'heading', level: 2, text: 'Head' }, { type: 'paragraph', text: '<img src=x>' }, { type: 'list', items: ['one'] },
  ]);
  assert.deepEqual(result.blocks[3], { type: 'table', rows: [['合计',''], ['A','B']], merges: [[0,0,1,2]] });
  assert.equal(result.blocks.length, 198);
  assert.equal(result.omittedParagraphs, 7);
  assert.equal((await read('test.DOCX', word('Updated'))).blocks[0].text, 'Updated');
  assert.equal((await read('test.DOCX', word('New file'), word('Verified snapshot'))).blocks[0].text, 'Verified snapshot');
});

test('Excel bounds each sheet by position, preserving cached results, ranges, names and visibility', async () => {
  const result = await read('test.xlsx', workbook());
  assert.equal(result.kind, 'office');
  const [first, second] = result.blocks;
  assert.deepEqual([first.type, first.name, first.hidden, second.name, second.hidden], ['sheet','Sales',false,'Other',true]);
  assert.deepEqual(first.rows[0].slice(0,6), ['Revenue','','2024-01-01','12.50%','45.6%',null]);
  assert.deepEqual(first.rows[0].slice(6,9), ['0.00000000%', '35%', 'TRUE']);
  assert.deepEqual(first.merges, [[0,0,2,2]]);
  assert.deepEqual([first.rows.length, first.rows[199].length, first.rows[199][2], first.omittedRows, first.omittedColumns], [200,30,'200',3,2]);
  assert.doesNotMatch(JSON.stringify(result), /SUM|1\/8|99999/);
});

test('PowerPoint uses presentation order, excludes notes, and retains slide tables', async () => {
  const result = await read('test.pptx', slides(62));
  assert.equal(result.kind, 'office');
  assert.equal(result.omittedSlides, 2);
  assert.equal(result.blocks.length, 60);
  assert.equal(result.blocks.at(-1).number, 60);
  assert.deepEqual(result.blocks[0], { type: 'slide', number: 1, blocks: [
    { type: 'paragraph', text: 'Page 62' }, { type: 'table', rows: [['Value']], merges: [] },
  ] });
  assert.doesNotMatch(JSON.stringify(result), /Private notes/);
});

test('damaged, encrypted, lock and unrelated files return no diagnostic or path', async () => {
  for (const [file, data, reason] of [['bad.xlsx', 'bad', 'document_invalid'], ['locked.pptx', Buffer.from('d0cf11e0a1b11ae1', 'hex'), 'document_encrypted'],
    ['~$test.docx', word(), 'document_stub'], ['bad.zip', word(), 'document_stub']]) {
    const result = await read(file, data);
    assert.deepEqual(result, { ok: true, kind: 'office', unavailable: true, reason });
    assert.doesNotMatch(JSON.stringify(result), /bad\.xlsx|locked\.pptx|error|hint|[\\/]/i);
  }
});

const asDoc = xml => zipWrite([{ name: 'word/document.xml', data: Buffer.from(xml) }]);
test('a Word table crossing paragraph 200 stops there, with no empty tail or invalid document', async () => {
  const row = '<w:tr><w:tc><w:p><w:r><w:t>data</w:t></w:r></w:p></w:tc></w:tr>';
  const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl>' + row.repeat(205) + '</w:tbl></w:body></w:document>';
  const table = await read('large.docx', asDoc(xml));
  assert.equal(table.blocks[0].rows.length, 200);
  assert.equal(table.omittedParagraphs, 5);
  assert.equal((await read('broken.docx', asDoc('<wrong/>'))).unavailable, true);
});

test('Word keeps the words of a text box once and joins vertical continuations', async () => {
  const box = '<w:txbxContent><w:p><w:r><w:t>Caption</w:t></w:r></w:p></w:txbxContent>';
  const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><w:body>
    <w:p><w:r><mc:AlternateContent><mc:Choice Requires="w">${box}</mc:Choice><mc:Fallback>${box}</mc:Fallback></mc:AlternateContent></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc></w:tr>
    <w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc></w:tr></w:tbl></w:body></w:document>`;
  assert.deepEqual((await read('box.docx', asDoc(xml))).blocks, [
    { type: 'paragraph', text: 'Caption' }, { type: 'table', rows: [['A'], ['']], merges: [[0,0,2,1]] },
  ]);
});

test('a small workbook cannot expand shared text without a bound', async () => {
  const rows = Array.from({ length: 180 }, (_, i) => '<row><c t="s" r="A' + (i + 1) + '"><v>0</v></c></row>').join('');
  const parts = {
    'xl/workbook.xml': '<workbook xmlns:r="urn:rel"><sheets><sheet name="A" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData>' + rows + '</sheetData></worksheet>',
    'xl/sharedStrings.xml': '<sst><si><t>' + 'x'.repeat(30000) + '</t></si></sst>',
  };
  const bytes = zipWrite(Object.entries(parts).map(([name, data]) => ({ name, data: Buffer.from(data) })));
  assert.deepEqual(await read('shared.xlsx', bytes), { ok: true, kind: 'office', unavailable: true, tooLarge: true, reason: 'file_too_large' });
});

const HELPER = path.resolve(__dirname, '../../ruyi-workbench/resources/native-file-read.py');
const withParts = (body, extra = {}) => zipWrite([
  { name: 'word/document.xml', data: Buffer.from(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`) },
  ...Object.entries(extra).map(([name, data]) => ({ name, data: Buffer.isBuffer(data) ? data : Buffer.from(data) })),
]);
test('a Word file with comments or tracked changes shows its visible words; the model reader still refuses it', async () => {
  const body = '<w:p><w:r><w:t>Price </w:t></w:r><w:del w:id="1" w:author="a"><w:r><w:delText>99</w:delText></w:r></w:del>'
    + '<w:ins w:id="2" w:author="a"><w:r><w:t>120</w:t></w:r></w:ins></w:p>';
  const comments = '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>';
  const preview = await read('reviewed.docx', withParts(body, { 'word/comments.xml': comments }));
  assert.ok(Array.isArray(preview.blocks), JSON.stringify(preview).slice(0, 240));
  assert.equal(preview.blocks[0].text, 'Price 120', 'inserted text is shown, deleted text is not');
  assert.deepEqual(preview.hidden, ['comments', 'tracked-changes']);
  const model = await FileVisualIo.document(path.join(root, 'reviewed.docx'), {}, HELPER);
  assert.equal(model.code, 'document_hidden_content');
  assert.deepEqual(model.found, ['comments', 'tracked-changes']);
  // macros: preview shows the words and names the macros; the model reader still refuses
  const macro = await read('macro.docx', withParts('<w:p><w:r><w:t>Quarterly report</w:t></w:r></w:p>', { 'word/vbaProject.bin': Buffer.from([1, 2, 3]) }));
  assert.ok(Array.isArray(macro.blocks), JSON.stringify(macro).slice(0, 240));
  assert.equal(macro.blocks[0].text, 'Quarterly report');
  assert.deepEqual(macro.hidden, ['macros']);
  assert.equal((await FileVisualIo.document(path.join(root, 'macro.docx'), {}, HELPER)).code, 'document_hidden_content');
});

test('an Excel sheet whose cells come out of column order still previews, each value in its own column', async () => {
  const schema = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const parts = {
    'xl/workbook.xml': `<workbook xmlns="${schema}" xmlns:r="urn:rel"><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="urn:rel"><Relationship Id="r1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${schema}"><sheetData><row r="1"><c r="AA1"><v>26</v></c><c r="B1"><v>2</v></c></row></sheetData></worksheet>`,
  };
  const result = await read('order.xlsx', zipWrite(Object.entries(parts).map(([name, data]) => ({ name, data: Buffer.from(data) }))));
  assert.ok(Array.isArray(result.blocks), JSON.stringify(result).slice(0, 300));
  assert.deepEqual([result.blocks[0].rows[0][1], result.blocks[0].rows[0][26]], ['2', '26']);
});

test('a page of non-BMP text fits the pipe the preview is read through', async () => {
  const text = '😀'.repeat(1500000);   // ensure_ascii writes 12 bytes per character: 18 MB from a 6 MB document part
  const result = await read('emoji.docx', asDoc(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`));
  assert.ok(Array.isArray(result.blocks), JSON.stringify(result).slice(0, 240));
  assert.equal(result.blocks[0].text, text);
});

const page = require('../lib/page-dom').openPage();
test('Office never falls through to HTML, even on a mismatched response', async () => {
  await (await page.load('i18n.js')).setLocale('en-US');
  const box = page.add('div', 'officeMismatch');
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  await domain.renderFilePreviewInto(box, 'C:\\a.docx', {
    load: async () => ({ ok: true, kind: 'html', content: '<p>wrong</p>' }),
  });
  assert.ok(!box.querySelector('iframe'));
  assert.ok(box.querySelector('.fp-placeholder'));
});

test('Office refresh keeps keyboard focus and horizontal position and the newest read wins', async () => {
  const box = page.add('div', 'officeRace');
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  const result = text => ({ ok: true, kind: 'office', blocks: [{ type: 'paragraph', text }] });
  const pending = [];
  const load = () => new Promise(resolve => pending.push(text => resolve(result(text))));
  const first = domain.renderFilePreviewInto(box, 'C:\\a.xlsx', { load });
  pending.shift()('first');
  await first;
  const body = () => box.querySelector('.fp-body-wrap');
  body().focus();
  body().scrollLeft = 123;
  const older = domain.renewFilePreview(box), newer = domain.renewFilePreview(box);
  pending.shift()('older');
  await older;
  pending.shift()('newer');
  await newer;
  assert.equal(body().textContent, 'newer');
  assert.equal(body().scrollLeft, 123);
  assert.ok(page.document.activeElement === body());
});

test('file pane uses one scoped request, text nodes, scroll focus, refresh and localized disclosures', async () => {
  page.fromIndex();
  const { setLocale } = await page.load('i18n.js');
  await setLocale('zh-CN');
  const opened = [], box = page.document.getElementById('artifactPreview');
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain({ runTool: (...args) => opened.push(args) });
  let result = { ok: true, kind: 'office', blocks: [{ type: 'heading', text: '<img src=x>', level: 2 }, { type: 'list', items: ['one','two'] }], omittedParagraphs: 7 };
  page.api = () => result;
  await domain.renderFilePreviewInto(box, 'C:\\a.docx', { sessionId: 's1' });
  assert.match(page.calls.at(-1).url, /^\/api\/file\/office\?path=C%3A%5Ca.docx&sessionId=s1$/);
  assert.match(box.querySelector('.file-preview-head').textContent, /只看得到字和表格，不是原来的排版/);
  box.querySelector('button').click();
  assert.deepEqual(opened, [['office_open', { path: 'C:\\a.docx' }]]);
  assert.equal(box.querySelector('img'), null);
  assert.equal(box.querySelector('h2').textContent, '<img src=x>');
  assert.equal(box.querySelectorAll('li').length, 2);
  assert.match(box.textContent, /7 段/);
  assert.equal(box.querySelector('.fp-body-wrap').tabIndex, 0);
  await setLocale('en-US');
  result = { kind: 'office', ok: true, blocks: [
    { type: 'sheet', name: 'Sales', hidden: true, rows: [['42','','<script>'], ['','','x']], merges: [[0,0,2,2]], omittedRows: 3, omittedColumns: 2 },
    { type: 'slide', number: 2, blocks: [{ type: 'paragraph', text: 'Updated' }] },
  ], omittedSlides: 4 };
  await domain.renewFilePreview(box);
  assert.match(box.textContent, /Sales.*hidden.*Slide 2.*Updated.*4 slides/is);
  assert.equal(box.querySelectorAll('td').length, 0, '只有点开的那一张进页面');
  box.querySelectorAll('.fp-office-tabs button').find(button => /Sales/.test(button.textContent)).click();
  assert.match(box.textContent, /42.*3 rows.*2 columns/s);
  assert.equal(box.querySelectorAll('td').length, 3);
  assert.equal(box.querySelector('td').rowSpan, 2);
  assert.equal(box.querySelector('td').colSpan, 2);
  assert.equal(box.querySelector('script'), null);
  for (const [reason, said] of [['document_invalid', /damaged/i], ['document_encrypted', /password/i], ['reader_unavailable', /Python/], ['file_unavailable', /gone/i], ['file_too_large', /too large/i]]) {
    result = { kind: 'office', ok: true, unavailable: true, reason };
    await domain.renewFilePreview(box);
    assert.match(box.textContent, said, reason);
    assert.doesNotMatch(box.textContent, /Updated/);
  }
  result = { kind: 'office', ok: true, unavailable: true, reason: 'document_invalid' };
  await domain.renewFilePreview(box);
  assert.doesNotMatch(box.textContent, /password|locked/i, 'a damaged file is not called locked or password-protected');
  result = { kind: 'office', ok: true, unavailable: true, tooLarge: true };
  await domain.renewFilePreview(box);
  assert.match(box.textContent, /too large/i);
});

test('one request opens the preview and delivery never opens Office automatically', async () => {
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  const session = { id: 's1', messages: [{ role: 'assistant', turnSummary: { turnSeq: 1, artifacts: [{ path: 'C:\\data.xlsx', kind: 'xlsx' }] } }] };
  (await page.load('state.js')).state.currentSession = session;
  const sheet = { ok: true, kind: 'office', blocks: [{ type: 'sheet', name: 'Sales', rows: Array.from({ length: 9 }, (_, i) => ['row' + i]), merges: [] }] };
  let reads = 0;
  page.api = url => url.startsWith('/api/sessions/') ? { session } : url === '/api/tools/file_list' ? {} : (++reads, sheet);
  const gallery = (await page.load('artifact-changes.js')).createArtifactChangesDomain(domain);
  await gallery.renderArtifactsGallery();
  assert.equal(reads, 0);
  const row = page.document.querySelector('.artifact-row'), preview = page.document.getElementById('artifactPreview');
  row.querySelector('button').click();
  await page.wait(20);
  assert.equal(reads, 1);
  assert.match(preview.textContent, /row0.*row8/s, '预览里是整张表');
  assert.equal(row.querySelector('.artifact-excerpt'), null, '预览开着：行下不再抄一遍');
  sheet.blocks.unshift({ type: 'sheet', name: 'Other', hidden: true, rows: [['hidden row']], merges: [] });
  sheet.blocks[1].rows[0][0] = 'visible row';
  await gallery.renderArtifactsGallery(true);
  await page.wait(20);
  assert.match(preview.textContent, /visible row/);
  assert.doesNotMatch(preview.textContent, /hidden row/, '别的工作表点开才建');
  preview.querySelectorAll('.fp-office-tabs button').find(button => /Other/.test(button.textContent)).click();
  assert.match(preview.textContent, /hidden row/);
  assert.doesNotMatch(row.textContent, /visible row|hidden row/);
  session.messages[0].turnSummary.artifacts.push({ path: 'C:\\extra.docx', kind: 'docx' });
  sheet.blocks[1].rows[0][0] = 'new row';
  await gallery.renderArtifactsGallery(true);
  await page.wait(20);
  assert.match(preview.textContent, /new row/);
  assert.equal(row.querySelector('.artifact-excerpt'), null);
  assert.equal(reads, 3);
  const requests = [], block = page.add('div', 'testDelivery');
  const { t } = await page.load('i18n.js');
  const api = async url => {
    requests.push(url);
    return url.includes('&file=') ? sheet : { ok: true, sourceStamp: 'stamp', files: [{ path: 'C:\\data.xlsx', name: 'data.xlsx', fingerprint: 'fp', status: 'same' }] };
  };
  const panel = (await page.load('steward-delivery.js')).attachStewardDeliveryPanel(block, { sessionId: 's1', turnSeq: 1 }, { api, t, ...domain });
  await page.wait(20);
  panel.querySelector('.steward-delivery-file-open').click();
  await page.wait(20);
  assert.match(panel.querySelector('.steward-delivery-preview').textContent, /row8/);
  assert.match(requests.at(-1), /file=0&fingerprint=fp&sourceStamp=stamp/);
  panel.querySelector('.file-preview-head button').click();
  await page.wait(20);
  assert.equal(requests.at(-1), '/api/file/reveal');
});

test('a changed delivery reloads the same file with its new fingerprint', async () => {
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  const block = page.add('div', 'changedDelivery');
  const { t } = await page.load('i18n.js');
  let fingerprint = 'old';
  const api = async url => {
    if (!url.includes('&file=')) return { ok: true, sourceStamp: 'same', files: [{ path: 'C:\\report.docx', name: 'report.docx', fingerprint, status: 'changed' }] };
    if (url.includes('fingerprint=old')) {
      fingerprint = 'new';
      throw Object.assign(new Error('conflict'), { status: 409 });
    }
    return { kind: 'office', ok: true, blocks: [{ type: 'paragraph', text: 'Updated version' }] };
  };
  const panel = (await page.load('steward-delivery.js')).attachStewardDeliveryPanel(block, { sessionId: 's1', turnSeq: 1 }, { api, t, ...domain });
  await page.wait(20);
  panel.querySelector('.steward-delivery-file-open').click();
  await page.wait(20);
  assert.match(panel.querySelector('.steward-delivery-preview').textContent, /Updated version/);
});

test('delivery Open asks for a fresh preview when the file changed after viewing', async () => {
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  const { t } = await page.load('i18n.js');
  let fingerprint = 'before', opens = 0;
  const api = async url => {
    if (url === '/api/file/reveal') { opens++; return { ok: true }; }
    if (!url.includes('&file=')) return { ok: true, sourceStamp: 'same', files: [{ name: 'a.xlsx', path: 'C:\\a.xlsx', status: 'unverified', fingerprint }] };
    return { ok: true, kind: 'office', blocks: [{ type: 'paragraph', text: fingerprint }] };
  };
  const panel = (await page.load('steward-delivery.js')).attachStewardDeliveryPanel(page.add('div', 'openDelivery'),
    { sessionId: 's1', turnSeq: 1 }, { api, t, ...domain });
  await page.wait(10);
  panel.querySelector('.steward-delivery-file-open').click();
  await page.wait(10);
  fingerprint = 'after';
  panel.querySelector('.file-preview-head button').click();
  await page.wait(10);
  assert.equal(opens, 0);
  assert.equal(panel.querySelector('.fp-office').textContent, 'after');
  panel.querySelector('.file-preview-head button').click();
  await page.wait(10);
  assert.equal(opens, 1);
});

test('the Open button names the program, and the summary is a heading and the first paragraph', async () => {
  const { setLocale } = await page.load('i18n.js');
  await setLocale('zh-CN');
  const box = page.add('div', 'officeOpen'), summaries = [];
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  const button = () => box.querySelector('.file-preview-head button');
  page.api = () => ({ ok: true, kind: 'office', blocks: [
    { type: 'heading', level: 1, text: '季度报告' },
    { type: 'table', rows: [['上海', '412455', '+10.4%']], merges: [] },
    { type: 'paragraph', text: '第三季度收入比上一季度多。' },
    { type: 'paragraph', text: '第二段不进行下那一小段。' },
  ] });
  await domain.renderFilePreviewInto(box, 'C:\\a.docx', { sessionId: 's1', onSummary: text => summaries.push(text) });
  assert.equal(button().textContent, '用 Word 打开');
  assert.equal(summaries.at(-1), '季度报告\n第三季度收入比上一季度多。', '标题和第一段；表格里连在一起的三格不进来');
  page.api = () => ({ ok: true, kind: 'office', blocks: [{ type: 'sheet', name: 'Sales', rows: [['上海', '412455', '+10.4%']], merges: [] }] });
  await domain.renderFilePreviewInto(box, 'C:\\a.xlsx', { sessionId: 's1', onSummary: text => summaries.push(text) });
  assert.equal(button().textContent, '用 Excel 打开');
  assert.equal(summaries.at(-1), '', '表格不给摘要（「上海412455+10.4%」读不成句）');
  page.api = () => ({ ok: true, kind: 'office', blocks: [{ type: 'slide', number: 1, blocks: [{ type: 'paragraph', text: '一页' }] }] });
  await domain.renderFilePreviewInto(box, 'C:\\a.pptx', { sessionId: 's1', onSummary: text => summaries.push(text) });
  assert.equal(button().textContent, '用 PowerPoint 打开');
  assert.equal(summaries.at(-1), '一页');
  await setLocale('en-US');
  await domain.renderFilePreviewInto(box, 'C:\\a.xlsx', { sessionId: 's1' });
  assert.equal(button().textContent, 'Open in Excel');
  const openKeys = ['file.office.openWord', 'file.office.openExcel', 'file.office.openPowerPoint'];
  for (const file of ['ruyi-workbench/app/public/locales/zh-CN.json', 'ruyi-workbench/app/public/locales/en-US.json',
    'docs/i18n/locales/zh-CN.json', 'docs/i18n/locales/en-US.json']) {
    const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '../..', file), 'utf8'));
    assert.deepEqual(openKeys.map(key => catalog[key]), file.endsWith('zh-CN.json')
      ? ['用 Word 打开', '用 Excel 打开', '用 PowerPoint 打开'] : ['Open in Word', 'Open in Excel', 'Open in PowerPoint'], file);
  }
});

test('table cells keep the whole text in the title', async () => {
  const box = page.add('div', 'officeCells');
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  const long = '某'.repeat(60);
  page.api = () => ({ ok: true, kind: 'office', blocks: [{ type: 'sheet', name: 'Sales', rows: [['2024-01-01', long], ['12.50%', '10.00%']], merges: [] }] });
  await domain.renderFilePreviewInto(box, 'C:\\a.xlsx', { sessionId: 's1' });
  assert.deepEqual(box.querySelectorAll('td').map(cell => [cell.textContent, cell.title]),
    [['2024-01-01', '2024-01-01'], [long, long], ['12.50%', '12.50%'], ['10.00%', '10.00%']], '省略号只切显示，title 里是整段');
});

test('opening a preview brings it into view, a refresh leaves the place alone', async () => {
  const box = page.add('div', 'previewScroll'), seen = [];
  box.scrollIntoView = options => seen.push(options);
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  let word = 'first';
  page.api = () => ({ ok: true, kind: 'office', blocks: [{ type: 'paragraph', text: word }] });
  await domain.renderFilePreviewInto(box, 'C:\\a.docx', { sessionId: 's1' });
  assert.deepEqual(seen, [{ block: 'nearest', behavior: 'smooth' }], '打开时带进视线：只挪最近的，不跳到顶');
  word = 'second';
  await domain.renewFilePreview(box);
  assert.equal(box.querySelector('.fp-office').textContent, 'second');
  assert.equal(seen.length, 1, '重读（renew）不挪人已经滚到的位置');
  const asked = globalThis.matchMedia;
  globalThis.matchMedia = query => ({ matches: /prefers-reduced-motion/.test(query), addEventListener() {}, removeEventListener() {} });
  try {
    await domain.renderFilePreviewInto(box, 'C:\\b.docx', { sessionId: 's1' });
    assert.deepEqual(seen.at(-1), { block: 'nearest', behavior: 'auto' }, '不想要动效的人：直接到位');
  } finally { globalThis.matchMedia = asked; }
});

test('Office preview names each reason honestly and puts hidden layers in one line above the words', async () => {
  const { setLocale } = await page.load('i18n.js');
  await setLocale('zh-CN');
  const box = page.add('div', 'officeReasons');
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  const show = async result => { page.api = () => result; await domain.renderFilePreviewInto(box, 'C:\\a.docx', { sessionId: 's1' }); return box.textContent; };
  assert.match(await show({ ok: true, kind: 'office', unavailable: true, reason: 'document_invalid' }), /可能已损坏/);
  assert.doesNotMatch(box.textContent, /密码|锁定/);
  assert.match(await show({ ok: true, kind: 'office', unavailable: true, reason: 'document_encrypted' }), /需要密码/);
  assert.match(await show({ ok: true, kind: 'office', unavailable: true, reason: 'reader_unavailable' }), /Python/);
  assert.match(await show({ ok: true, kind: 'office', unavailable: true, reason: 'file_unavailable' }), /已经不在了/);
  assert.match(await show({ ok: true, kind: 'office', unavailable: true, reason: 'file_too_large' }), /文件太大/);
  const marks = await show({ ok: true, kind: 'office', blocks: [{ type: 'paragraph', text: '正文' }], hidden: ['comments', 'tracked-changes'] });
  assert.match(marks, /文件里有批注或修订，这里不显示，请用 Word 看[\s\S]*正文/);
  assert.doesNotMatch(marks, /可能已损坏|密码/);
  const macros = await show({ ok: true, kind: 'office', blocks: [{ type: 'paragraph', text: '正文' }], hidden: ['macros'] });
  assert.match(macros, /文件里有宏，这里不运行[\s\S]*正文/);
  assert.match(await show({ ok: true, kind: 'office', blocks: [{ type: 'paragraph', text: '正文' }], hidden: ['drawings'] }), /有些文字在图形里，这里没有显示[\s\S]*正文/);
  await setLocale('en-US');
  assert.match(await show({ ok: true, kind: 'office', unavailable: true, reason: 'document_invalid' }), /damaged/i);
  assert.match(await show({ ok: true, kind: 'office', unavailable: true, reason: 'document_encrypted' }), /password/i);
  assert.match(await show({ ok: true, kind: 'office', unavailable: true, reason: 'reader_unavailable' }), /Python/);
  assert.match(await show({ ok: true, kind: 'office', unavailable: true, reason: 'file_unavailable' }), /gone/i);
  assert.match(await show({ ok: true, kind: 'office', unavailable: true, reason: 'file_too_large' }), /too large/i);
  assert.match(await show({ ok: true, kind: 'office', blocks: [{ type: 'paragraph', text: 'Body' }], hidden: ['comments'] }), /comments or tracked changes[\s\S]*Body/);
  assert.match(await show({ ok: true, kind: 'office', blocks: [{ type: 'paragraph', text: 'Body' }], hidden: ['macros'] }), /macros[\s\S]*Body/);
  assert.match(await show({ ok: true, kind: 'office', blocks: [{ type: 'paragraph', text: 'Body' }], hidden: ['drawings'] }), /shapes[\s\S]*Body/);
});

test('a preview whose file is gone says it could not be previewed, never that the file is damaged', async () => {
  const { setLocale } = await page.load('i18n.js');
  await setLocale('zh-CN');
  const box = page.add('div', 'officeGone');
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  const gone = () => Response.json({ ok: false, error: { code: 'file.missing', params: {}, message: 'file not found' } }, { status: 404 });
  page.api = () => ({ ok: true, kind: 'office', blocks: [{ type: 'paragraph', text: '还在' }] });
  await domain.renderFilePreviewInto(box, 'C:\\a.docx', { sessionId: 's1' });
  assert.equal(box.querySelector('.fp-office').textContent, '还在');
  page.api = gone;
  await domain.renewFilePreview(box);
  assert.match(box.textContent, /预览失败/);
  assert.doesNotMatch(box.textContent, /损坏|密码|锁定/);
  await domain.renderFilePreviewInto(box, 'C:\\b.docx', { sessionId: 's1' });
  assert.match(box.querySelector('.fp-placeholder').textContent, /预览失败/);
  assert.doesNotMatch(box.textContent, /损坏|密码|锁定/);
  await domain.renderFilePreviewInto(box, 'C:\\c.docx', { load: async () => ({ ok: false, errorText: '文件已经不在了' }) });
  assert.match(box.querySelector('.fp-placeholder').textContent, /预览失败：文件已经不在了/);
});

const zipOf = parts => zipWrite(Object.entries(parts).map(([name, data]) => ({ name, data: Buffer.from(data) })));
const SHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
test('a quoted percent sign in a number format shows the decimals without multiplying by 100', async () => {
  const parts = {
    'xl/workbook.xml': `<workbook xmlns="${SHEET_NS}" xmlns:r="urn:rel"><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="urn:rel"><Relationship Id="r1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/styles.xml': `<styleSheet xmlns="${SHEET_NS}"><numFmts count="2"><numFmt numFmtId="164" formatCode="0.0&quot;%&quot;"/><numFmt numFmtId="165" formatCode="0.00%"/></numFmts>
      <cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${SHEET_NS}"><sheetData><row r="1"><c r="A1" s="1"><v>12</v></c><c r="B1" s="1"><v>85</v></c><c r="C1" s="2"><v>0.125</v></c></row></sheetData></worksheet>`,
  };
  const result = await read('percent.xlsx', zipOf(parts));
  assert.deepEqual(result.blocks[0].rows[0], ['12.0%', '85.0%', '12.50%']);
});

test('Word table rows and cells inside content controls are read', async () => {
  const cell = text => `<w:sdt><w:sdtContent><w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc></w:sdtContent></w:sdt>`;
  const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl>
    <w:sdt><w:sdtContent><w:tr>${cell('A')}<w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:sdtContent></w:sdt>
    <w:customXml><w:tr><w:tc><w:p><w:r><w:t>C</w:t></w:r></w:p></w:tc></w:tr></w:customXml>
  </w:tbl></w:body></w:document>`;
  const result = await read('controls.docx', asDoc(xml));
  assert.deepEqual(result.blocks, [{ type: 'table', rows: [['A', 'B'], ['C']], merges: [] }]);
  assert.equal(result.omittedParagraphs, 0);
});

test('words only the fallback copy of an alternate content block holds are shown', async () => {
  const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><w:body>
    <w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing/></mc:Choice>
      <mc:Fallback><w:p><w:r><w:t>Visible fallback words</w:t></w:r></w:p></mc:Fallback></mc:AlternateContent></w:r></w:p></w:body></w:document>`;
  assert.deepEqual((await read('fallback.docx', asDoc(xml))).blocks, [{ type: 'paragraph', text: 'Visible fallback words' }]);
});

test('words in an Excel text box and in PowerPoint SmartArt come into the preview', async () => {
  const book = {
    'xl/workbook.xml': `<workbook xmlns="${SHEET_NS}" xmlns:r="urn:rel"><sheets><sheet name="S" sheetId="1" r:id="r1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="urn:rel"><Relationship Id="r1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${SHEET_NS}"><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>`,
    'xl/worksheets/_rels/sheet1.xml.rels': '<Relationships xmlns="urn:rel"><Relationship Id="r1" Type="drawing" Target="../drawings/drawing1.xml"/></Relationships>',
    'xl/drawings/drawing1.xml': '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:sp><xdr:txBody><a:p><a:r><a:t>Box words</a:t></a:r></a:p></xdr:txBody></xdr:sp></xdr:wsDr>',
  };
  const sheet = await read('drawing.xlsx', zipOf(book));
  assert.deepEqual(sheet.blocks.map(block => block.type), ['sheet', 'paragraph']);
  assert.deepEqual(sheet.blocks[1], { type: 'paragraph', text: 'Box words' });

  const p = 'http://schemas.openxmlformats.org/presentationml/2006/main', a = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const deck = {
    'ppt/presentation.xml': `<p:presentation xmlns:p="${p}" xmlns:r="urn:rel"><p:sldIdLst><p:sldId id="256" r:id="r0"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': '<Relationships xmlns="urn:rel"><Relationship Id="r0" Type="slide" Target="slides/slide1.xml"/></Relationships>',
    'ppt/slides/slide1.xml': `<p:sld xmlns:p="${p}" xmlns:a="${a}"><p:cSld><p:spTree/></p:cSld></p:sld>`,
    'ppt/slides/_rels/slide1.xml.rels': '<Relationships xmlns="urn:rel"><Relationship Id="r1" Type="diagramData" Target="../diagrams/data1.xml"/></Relationships>',
    'ppt/diagrams/data1.xml': `<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="${a}"><dgm:ptLst><dgm:pt><dgm:t><a:p><a:r><a:t>Diagram words</a:t></a:r></a:p></dgm:t></dgm:pt></dgm:ptLst></dgm:dataModel>`,
  };
  const slides = await read('smart.pptx', zipOf(deck));
  assert.deepEqual(slides.blocks[0].blocks, [{ type: 'paragraph', text: 'Diagram words' }]);
});

test('slides are found through the presentation relationships, not by their part names', async () => {
  const p = 'http://schemas.openxmlformats.org/presentationml/2006/main', a = 'http://schemas.openxmlformats.org/drawingml/2006/main';
  const parts = list => ({
    'ppt/presentation.xml': `<p:presentation xmlns:p="${p}" xmlns:r="urn:rel"><p:sldIdLst>${list}</p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': '<Relationships xmlns="urn:rel"><Relationship Id="r0" Type="slide" Target="slides/slide.xml"/><Relationship Id="r1" Type="slide" Target="slides/extra page.xml"/></Relationships>',
    'ppt/slides/slide.xml': `<p:sld xmlns:p="${p}" xmlns:a="${a}"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>First</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
    'ppt/slides/extra page.xml': `<p:sld xmlns:p="${p}" xmlns:a="${a}"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Second</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  });
  const two = await read('named.pptx', zipOf(parts('<p:sldId id="256" r:id="r0"/><p:sldId id="257" r:id="r1"/>')));
  assert.deepEqual(two.blocks.map(block => block.blocks[0].text), ['First', 'Second']);
  const empty = await read('empty.pptx', zipOf(parts('')));
  assert.deepEqual([empty.blocks, empty.omittedSlides], [[], 0]);
});

test('a workbook or deck builds only the sheet or slide that is looked at, 50 rows at a time', async () => {
  const { setLocale } = await page.load('i18n.js');
  await setLocale('en-US');
  const box = page.add('div', 'officePager');
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  const rows = Array.from({ length: 120 }, (_, i) => ['r' + i]);
  page.api = () => ({ ok: true, kind: 'office', blocks: [
    { type: 'sheet', name: 'One', hidden: false, rows, merges: [], omittedRows: 1, omittedColumns: 2 },
    { type: 'sheet', name: 'Two', hidden: false, rows: [['second']], merges: [] },
  ] });
  await domain.renderFilePreviewInto(box, 'C:\\a.xlsx', { sessionId: 's1' });
  assert.equal(box.querySelectorAll('td').length, 50, '只有当前这张表的前 50 行进页面');
  assert.equal(box.textContent.includes('second'), false, '第二张表点开才建');
  assert.match(box.textContent, /1 row omitted.*2 columns omitted/);
  page.button(/50 more rows/, box).click();
  assert.equal(box.querySelectorAll('td').length, 100);
  page.button(/20 more rows/, box).click();
  assert.equal(box.querySelectorAll('td').length, 120);
  assert.equal(page.button(/more rows/, box), null, '都画完了，不再有按钮');
  page.button('Two', box).click();
  assert.deepEqual([...box.querySelectorAll('td')].map(cell => cell.textContent), ['second'], '换一张表，上一张的表从页面里去掉');
  page.api = () => ({ ok: true, kind: 'office', blocks: [
    { type: 'slide', number: 1, blocks: [{ type: 'paragraph', text: 'first slide' }] },
    { type: 'slide', number: 2, blocks: [{ type: 'paragraph', text: 'second slide' }] },
  ] });
  await domain.renderFilePreviewInto(box, 'C:\\b.pptx', { sessionId: 's1' });
  assert.match(box.textContent, /first slide/);
  assert.doesNotMatch(box.textContent, /second slide/, '第二张幻灯片点开才建');
  page.button('Slide 2', box).click();
  assert.match(box.textContent, /second slide/);
  assert.doesNotMatch(box.textContent, /first slide/, '换一张幻灯片，上一张去掉');
});
