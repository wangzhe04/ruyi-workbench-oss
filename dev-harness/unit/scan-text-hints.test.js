'use strict';
// A scan opens, but there are no words in it. file_read used to hand out a bare "## Page 1", which reads like an empty
// document, and file_search only offered as:"image". Both now say what such pages are and who can read them: the
// component scan-text where it is switched on. A model without vision learns what to tell the user when it is not.
const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const root = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), 'ruyi-scan-hints-'));
const data = path.join(root, 'data'), toolbox = path.join(root, 'toolbox'), work = path.join(root, 'work');
for (const dir of [data, path.join(toolbox, 'components'), work]) fs.mkdirSync(dir, { recursive: true });
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: toolbox });
// Isolated like the reader itself: a pdfplumber in the profile of the user does not count.
const runs = exe => { const r = cp.spawnSync(exe, ['-I', '-B', '-X', 'utf8', '-c', 'import pdfplumber, pypdfium2, sys; print(sys.executable)'], { windowsHide: true, encoding: 'utf8', timeout: 20000 }); return r.status === 0 ? r.stdout.trim() : ''; };
const python = [process.env.RUYI_BUNDLED_PYTHON, 'python', 'python3'].filter(Boolean).map(runs).find(Boolean);
if (python) process.env.RUYI_BUNDLED_PYTHON = python;
const app = require('../lib/server-internals').loadServerInternals(['toolCall', 'invalidateToolboxCache', 'pdfPagesWithoutText', 'sayPagesWithoutText', 'createToolLoadingState', 'buildOpenAiTools', 'stewardImplFileRead']);
const needsPdf = { skip: python ? false : 'no Python with pdfplumber' };
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const entry = path.join(toolbox, 'components', 'scan-text.json');
const install = () => { fs.writeFileSync(entry, JSON.stringify({ schema: 1, id: 'scan-text', kind: 'mcp', name: '扫描件识字', version: '0.1.0', run: { cwd: root, command: process.execPath, args: ['--version'] } })); app.invalidateToolboxCache(); };
beforeEach(() => { fs.rmSync(entry, { force: true }); app.invalidateToolboxCache(); });

// The smallest PDF a parser accepts. A page is its words; '' is a page without any.
function pdf(...pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'], kids = [];
  for (const words of pages) {
    const stream = words ? `BT /F1 12 Tf 20 100 Td (${words}) Tj ET` : '0.5 g 20 20 200 100 re f';
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    kids.push(objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length} 0 R >>`) + ' 0 R');
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.7\n'; const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj\n${body}\nendobj\n`; return at; }), xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.map(at => String(at).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
let n = 0;
function folder(files) {
  const cwd = path.join(work, 'p' + ++n); fs.mkdirSync(cwd);
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(cwd, name), bytes);
  return (tool, args, more = {}) => app.toolCall(tool, args, { sessionId: 'sess_scan_' + n, turnSeq: 1, workingDir: cwd, session: { cwd }, config: {}, ...more });
}
const SEES = { provider: { id: 'a', vision: true } }, BLIND = { provider: { id: 'b', vision: false } };

test('file_read says which pages have no words, and gives the scan to the component', needsPdf, async () => {
  const call = folder({ 'scan.pdf': pdf('', '', ''), 'mixed.pdf': pdf('first', '', 'third', ''), 'words.pdf': pdf('one', 'two') });
  install();
  const scan = await call('file_read', { path: 'scan.pdf', as: 'text' });
  assert.equal(scan.ok, true); assert.match(scan.hint || '', /^Pages 1-3 have no text.*not the same as an empty document/); assert.match(scan.hint, /scan_read/); assert.match(scan.hint, /as:"image"/);
  assert.match((await call('file_read', { path: 'mixed.pdf', as: 'text' })).hint || '', /^Pages 2, 4 have no text/);
  assert.match((await call('file_read', { path: 'mixed.pdf', as: 'text', pageOffset: 2, pageLimit: 2 })).hint || '', /^Page 2 has no text/);
  assert.equal((await call('file_read', { path: 'words.pdf', as: 'text' })).hint, undefined, 'a document with words gets no advice');
});

test('without the component nobody is sent to it; a model without vision learns what to tell the user', needsPdf, async () => {
  const call = folder({ 'scan.pdf': pdf('') }), read = more => call('file_read', { path: 'scan.pdf' }, more);
  const sees = await read(SEES), blind = await read(BLIND);
  assert.match(sees.hint || '', /pictures? .*attached/); assert.doesNotMatch(sees.hint, /scan_read|扫描件识字/);
  assert.match(blind.hint || '', /扫描件识字/); assert.match(blind.hint, /设置 → 工具与集成 → 扩展组件/); assert.doesNotMatch(blind.hint, /scan_read|attached|as:"image"/, 'pictures are no use to it');
  install();
  for (const more of [SEES, BLIND]) assert.match((await read(more)).hint, /scan_read/);
  assert.doesNotMatch((await read({ ...BLIND, config: { toolbox: { disabled: ['scan-text'] } } })).hint, /scan_read/, 'switched off');
  for (const more of [{}, SEES]) assert.equal((await call('file_read', { path: 'scan.pdf', as: 'image' }, more)).hint, undefined, 'who asks for the picture has it');
  assert.match((await call('file_read', { path: 'scan.pdf', as: 'image' }, BLIND)).hint || '', /^Page 1 has no text.*scan_read/, 'a model without vision never sees it');
});

test('a blank page among pages with words is named, and nobody is sent to the add-ons for it', needsPdf, async () => {
  const call = folder({ 'report.pdf': pdf('one', 'two', ''), 'long.pdf': pdf('one', 'two', 'three', 'four', ''), 'end.pdf': pdf('one', 'two', 'three', 'four', '', ''), 'scan.pdf': pdf(...Array(9).fill('')) });
  const last = (await call('file_read', { path: 'long.pdf', as: 'text', pageOffset: 5 }, BLIND)).hint;
  assert.match(last || '', /^Page 5 has no text: scanned, drawn or blank\.$/, 'alone in the last window it is still one page of five');
  const end = (await call('file_read', { path: 'end.pdf', as: 'text', pageOffset: 5 }, BLIND)).hint;
  assert.match(end || '', /^Pages 5-6 have no text: scanned, drawn or blank\.$/, 'two blank pages at the end are no scan either');
  assert.match((await call('file_read', { path: 'scan.pdf', as: 'text', pageLimit: 1 }, BLIND)).hint, /扫描件识字/, 'who reads page by page learns it, too');
  const read = await call('file_read', { path: 'report.pdf', as: 'text' }, BLIND);
  assert.match(read.hint || '', /^Page 3 has no text: scanned, drawn or blank\.$/);
  install();
  assert.match((await call('file_read', { path: 'report.pdf', as: 'text' }, BLIND)).hint, /If it is a scan, scan_read/);
});

test('the steward has no scan_read itself and learns that a thread has it', needsPdf, async () => {
  folder({ 'scan.pdf': pdf('') });
  const cwd = path.join(work, 'p' + n), config = { workspaces: [{ id: 'w', path: cwd, name: 'w', read: true }], stewardEnabledV1: true };
  const read = (more, args = {}) => app.stewardImplFileRead({ path: path.join(cwd, 'scan.pdf'), ...args }, { session: { id: 'steward' }, sessionId: 'steward', ...more }, config);
  const sees = await read(SEES), blind = await read(BLIND);
  assert.equal(sees.ok, true, JSON.stringify(sees)); assert.match(sees.hint || '', /pictures? .*attached/); assert.doesNotMatch(sees.hint, /扫描件识字/);
  assert.match(blind.hint, /扫描件识字/); assert.doesNotMatch(blind.hint, /attached/);
  install();
  for (const more of [SEES, BLIND]) { const { hint } = await read(more, { includeImages: false }); assert.match(hint, /a thread can .*scan_read/); assert.doesNotMatch(hint, /tool_search|as:"image"|attached/); }
});

test('file_search gives the scans it could not search to the component', needsPdf, async () => {
  const call = folder({ 'scan.pdf': pdf(''), 'words.pdf': pdf('harborword') }), search = more => call('file_search', { pattern: 'harborword' }, more);
  const without = await search(SEES);
  assert.deepEqual(without.documentsNotSearched, [{ relativePath: 'scan.pdf', reason: 'no_text_only_images' }]); assert.doesNotMatch(without.documentsHint, /scan_read|扫描件识字/);
  assert.match((await search(BLIND)).documentsHint, /扫描件识字/);
  install();
  const found = await search(SEES);
  assert.equal(found.matches.length, 1); assert.match(found.documentsHint, /Most likely scans: 1 \(no_text_only_images\)\. scan_read/);
  const other = folder({ 'broken.docx': Buffer.from('no zip'), 'words.pdf': pdf('harborword') });
  assert.doesNotMatch((await other('file_search', { pattern: 'harborword' })).documentsHint, /scan_read/, 'a broken Word file is no scan');
});

test('a PDF whose pages are mostly scans was not searched completely; one blank page does not count', needsPdf, async () => {
  const call = folder({ 'cover.pdf': pdf('harborword', '', '', ''), 'report.pdf': pdf('harborword', 'two', '') });
  install();
  const r = await call('file_search', { pattern: 'harborword' }, SEES);
  assert.equal(r.matches.length, 2); assert.deepEqual(r.documentsNotSearched, [{ relativePath: 'cover.pdf', reason: 'most_pages_have_no_text', pages: '2-4' }]);
  const huge = await folder({ 'huge.pdf': pdf('harborword', ...Array(1003).fill('')) })('file_search', { pattern: 'harborword' }, SEES);
  assert.deepEqual(huge.documentsNotSearched, [{ relativePath: 'huge.pdf', reason: 'only_the_first_part_was_read' }], 'nobody knows yet what most of its pages are');
  assert.match(r.documentsHint, /Most likely scans: 1 \(most_pages_have_no_text\)\. scan_read/);
});

test('scans stand first in the list, documents that nothing was tried with last', needsPdf, async () => {
  const mixed = folder({ ...Object.fromEntries(Array.from({ length: 25 }, (_, i) => ['b' + i + '.docx', Buffer.from('no zip')])), 'a.pdf': pdf(''), 'z.pdf': pdf('', '') });
  assert.deepEqual((await mixed('file_search', { pattern: 'harborword' }, SEES)).documentsNotSearched.slice(0, 3).map(row => row.reason), ['no_text_only_images', 'no_text_only_images', 'document_invalid']);
  const call = folder(Object.fromEntries(Array.from({ length: 63 }, (_, i) => ['s' + String(i).padStart(2, '0') + '.pdf', pdf('')])));
  const r = await call('file_search', { pattern: 'harborword' }, SEES);
  assert.equal(r.documentsNotSearchedCount, 63); assert.ok(r.documentsNotSearched.slice(0, 10).every(row => row.reason === 'no_text_only_images'), JSON.stringify(r.documentsNotSearched.slice(0, 3)));
});

test('only a page seen to its end counts as one without words', () => {
  const without = (content, truncated = false) => app.pdfPagesWithoutText({ content, truncated });
  assert.deepEqual(without('## Page 4\n\n\n## Page 5\nwords\n\n## Page 6\n  '), { empty: [4, 6], seen: 3, coded: [] });
  assert.deepEqual(without('## Page 1\n\n\n## Page 2\n', true).empty, [1], 'the window ends inside page 2');
  assert.deepEqual(without('rest of a page\n\n## Page 3\n').empty, [3]);
  assert.deepEqual(without('## Page 1\n## Page 7\n## Page 9\n\n## Page 2\nwords').empty, [], 'words that look like the line of a page');
  assert.deepEqual(without(''), { empty: [], seen: 0, coded: [] });
});

// With privacy protection the text reader refuses every page with something drawn on it: a scan, but also a line or a colour.
// The way out it names, as:"image", needs a model with vision. A PDF with links or a signature field is refused, scan or not.
test('a refused PDF names the component, too, and does not call every page a scan', async () => {
  const drawn = () => ({ ok: false, code: 'document_visual_required', hint: 'Use as:"image" to read selected pages through the protected image path.' }), signed = () => ({ ok: false, code: 'document_hidden_content', found: ['form'], hint: 'Flatten it.' });
  const ask = (read, more, file = 'C:/x/scan.pdf', args = {}) => app.sayPagesWithoutText(read, file, args, { config: {}, ...more });
  assert.deepEqual(await ask(drawn(), SEES), drawn()); assert.deepEqual(await ask(signed(), BLIND), signed());
  const blind = (await ask(drawn(), BLIND)).hint; assert.match(blind, /embedded font.*text copy.*If these are scans.*扫描件识字/, 'an ordinary office PDF is refused for its fonts'); assert.doesNotMatch(blind, /as:"image"/, 'pictures are no use to it');
  install();
  assert.match((await ask(drawn(), SEES)).hint, /^Use as:"image".* If they are scans, scan_read/); assert.match((await ask(signed(), SEES)).hint, /^Flatten it\. If its pages are scans, scan_read/);
  const read = (await ask(drawn(), BLIND)).hint; assert.match(read, /scan_read.*can be wrong/); assert.doesNotMatch(read, /as:"image"|扫描件识字/);
  const word = drawn(); assert.equal(await ask(word, SEES, 'C:/x/a.docx'), word, 'the component reads no Word files');
  const locked = { ok: false, code: 'document_encrypted', hint: 'x' }; assert.equal(await ask(locked, SEES), locked);
});

test('tool_search finds the tool that the advice names', () => {
  const auto = { toolLoadingMode: 'auto', bridgedToolTiers: {} }, id = name => 'toolbox_scan_text__' + name;
  const bridged = ['scan_read', 'scan_status', 'scan_cancel', 'scan_text'].map(name => ({ type: 'function', function: { name: id(name), description: 'x', parameters: { type: 'object', properties: {} } } }));
  const route = Object.fromEntries(bridged.map(({ function: { name } }) => [name, { serverId: 'toolbox-scan-text', toolName: name.slice(id('').length), toolbox: 'scan-text' }]));
  const state = app.createToolLoadingState(auto, 'read contract.pdf', null, app.buildOpenAiTools(auto, null, {}).concat(bridged), route, null);
  assert.ok(!state.current().some(tool => tool.function.name === id('scan_read')), 'the words of the request do not bring it');
  assert.equal(state.search('scan_read', 5).matches[0]?.name, id('scan_read'));
});
