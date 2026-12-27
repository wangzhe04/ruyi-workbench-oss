'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { word, workbook, slides } = require('../lib/office-preview-fixtures');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'office-preview-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
process.env.HOME = process.env.USERPROFILE = root;
process.env.WIN_CLAUDE_WORKBENCH_HOME = process.env.RUYI_HOME = path.join(root, 'data');
const { FileVisualIo } = require('../lib/server-internals').loadServerInternals(['FileVisualIo']);
const read = (name, bytes, snapshot) => {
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

test('a Word table crossing paragraph 200 stops there, with no empty tail or invalid document', async () => {
  const asDoc = xml => require('../lib/zip-write').zipWrite([{ name: 'word/document.xml', data: Buffer.from(xml) }]);
  const row = '<w:tr><w:tc><w:p><w:r><w:t>data</w:t></w:r></w:p></w:tc></w:tr>';
  const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl>' + row.repeat(205) + '</w:tbl></w:body></w:document>';
  const table = await read('large.docx', asDoc(xml));
  assert.equal(table.blocks[0].rows.length, 200);
  assert.equal(table.omittedParagraphs, 5);
  assert.equal((await read('broken.docx', asDoc('<wrong/>'))).unavailable, true);
});

const page = require('../lib/page-dom').openPage();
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

});

test('one request fills the small card and delivery never opens Office automatically', async () => {
  const domain = (await page.load('file-browser.js')).createFileBrowserDomain();
  const session = { id: 's1', messages: [{ role: 'assistant', turnSummary: { turnSeq: 1, artifacts: [{ path: 'C:\\data.xlsx', kind: 'xlsx' }] } }] };
  (await page.load('state.js')).state.currentSession = session;
  const sheet = { ok: true, kind: 'office', blocks: [{ type: 'sheet', name: 'Sales', rows: Array.from({ length: 9 }, (_, i) => ['row' + i]), merges: [] }] };
  let reads = 0;
  page.api = url => url.startsWith('/api/sessions/') ? { session } : url === '/api/tools/file_list' ? {} : (++reads, sheet);
  const gallery = (await page.load('artifact-changes.js')).createArtifactChangesDomain(domain);
  await gallery.renderArtifactsGallery();
  assert.equal(reads, 0);
  const row = page.document.querySelector('.artifact-row');
  row.querySelector('button').click();
  await page.wait(20);
  assert.match(row.textContent, /row0.*row7/s);
  assert.doesNotMatch(row.textContent, /row8/);
  assert.equal(reads, 1);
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
