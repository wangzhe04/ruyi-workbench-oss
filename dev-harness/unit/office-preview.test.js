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
  for (const [file, data] of [['bad.xlsx','bad'], ['locked.pptx',Buffer.from('d0cf11e0a1b11ae1','hex')], ['~$test.docx',word()], ['bad.zip',word()]]) {
    assert.deepEqual(await read(file, data), { ok: true, kind: 'office', unavailable: true });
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
  assert.deepEqual(await read('shared.xlsx', bytes), { ok: true, kind: 'office', unavailable: true, tooLarge: true });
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
  assert.match(box.textContent, /Sales.*hidden.*42.*3 rows.*2 columns.*Slide 2.*Updated.*4 slides/is);
  assert.equal(box.querySelectorAll('td').length, 3);
  assert.equal(box.querySelector('td').rowSpan, 2);
  assert.equal(box.querySelector('td').colSpan, 2);
  assert.equal(box.querySelector('script'), null);
  result = { kind: 'office', ok: true, unavailable: true };
  await domain.renewFilePreview(box);
  assert.match(box.textContent, /password/i);
  assert.doesNotMatch(box.textContent, /Updated/);
  result.tooLarge = true;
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
