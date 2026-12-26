'use strict';
// 2026-12 工具逐个走查(第四轮):办公文档搜索 / 表格读取 / 画像、npm 失败码、大文件语法检查、脚本防呆、点名查工具。
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const { test, after } = require('node:test');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-tool-audit-r4-'));
const home = path.join(root, 'home'), data = path.join(home, '.ruyi-workbench');
fs.mkdirSync(data, { recursive: true });
process.env.WIN_CLAUDE_WORKBENCH_HOME = data; process.env.RUYI_HOME = data;
const { zipWrite } = require('../lib/zip-write');
const srv = require(path.resolve(__dirname, '../../ruyi-workbench/app/server.js'));
after(() => { try { srv.killAllMcpClients(); } catch {} try { fs.rmSync(root, { recursive: true, force: true }); } catch {} });
let n = 0;
function folder(files = {}) {
  const ws = path.join(home, 'p' + (++n)); fs.mkdirSync(ws, { recursive: true });
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(ws, name)), { recursive: true }); fs.writeFileSync(path.join(ws, name), text); }
  return { ws, call: (tool, args, config = {}) => srv.toolCall(tool, args, { sessionId: 'sess_r4_' + n, turnSeq: 1, workingDir: ws, session: { cwd: ws }, config }) };
}
const python = [process.env.RUYI_BUNDLED_PYTHON, 'python', 'py', 'python3'].filter(Boolean).some(exe => cp.spawnSync(exe, ['-c', 'import zipfile'], { windowsHide: true }).status === 0);
const hasRg = (() => { try { return cp.spawnSync('rg', ['--version']).status === 0; } catch { return false; } })();
const zip = parts => zipWrite(Object.entries(parts).map(([name, text]) => ({ name, data: Buffer.from(text, 'utf8') })));
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const docx = (...lines) => zip({ 'word/document.xml': `<document>${lines.map(l => `<p>${l}</p>`).join('')}</document>` });
const cell = (ref, v, attrs = '') => `<c r="${ref}"${attrs}>${v}</c>`;
// 文件名与顺序故意对不上:sheet2.xml 是第一张表「订单」,sheet1.xml 是第二张「说明」。
const xlsx = rows => zip({
  'xl/workbook.xml': `<workbook xmlns:r="${REL}"><sheets><sheet name="订单" r:id="rId9"/><sheet name="说明" r:id="rId3"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId3" Target="worksheets/sheet1.xml"/><Relationship Id="rId9" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
  'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy&quot;年&quot;m&quot;月&quot;"/><numFmt numFmtId="165" formatCode="0.00&quot;days&quot;"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>',
  'xl/sharedStrings.xml': '<sst><si><t>单号</t></si><si><t>日期</t></si></sst>',
  'xl/worksheets/sheet1.xml': `<worksheet><row>${cell('A1', '<is><t>备注页</t></is>', ' t="inlineStr"')}</row></worksheet>`,
  'xl/worksheets/sheet2.xml': `<worksheet>${rows}</worksheet>`,
});
const ORDERS = `<row>${cell('A1', '<v>0</v>', ' t="s"')}${cell('B1', '<v>1</v>', ' t="s"')}${cell('D1', '<v>金额</v>', ' t="str"')}</row>`
  + `<row>${cell('A2', '<v>7</v>')}${cell('B2', '<v>45000</v>', ' s="1"')}${cell('D2', '<v>1.5</v>', ' s="3"')}</row>`
  + `<row>${cell('A3', '<v>8</v>')}${cell('B3', '<v>45000.5</v>', ' s="2"')}${cell('D3', '<f>A2+A3</f>')}</row>`
  + `<row>${cell('A4', '<v>7</v>')}${cell('B4', '<v>45000</v>', ' s="1"')}${cell('D4', '<v>1.5</v>', ' s="3"')}</row>`;

test('a program that Select-Object -First stopped early is told as that, and one that fails by itself is not', { skip: process.platform !== 'win32' }, async () => {
  const f = folder({ 'long.js': 'let i=0;const t=setInterval(()=>{console.log("line "+i++);if(i>400)clearInterval(t)},5)', 'fail.js': 'process.exit(3)' });
  const cut = await f.call('powershell_run', { command: 'node long.js | Select-Object -First 2' });
  assert.equal(cut.ok, false); assert.match(cut.error, /提前停掉/); assert.match(cut.hint, /Select-Object -First N/); assert.match(cut.stdout, /line 1/);
  const fails = await f.call('powershell_run', { command: 'node fail.js | Select-Object -First 2' });
  assert.equal(fails.code, 3); assert.doesNotMatch(String(fails.error || ''), /提前停掉/);
  // -f 在花括号里是格式运算符,不是 -First。
  const other = await f.call('powershell_run', { command: '"a" | Select-Object @{n="s";e={"{0:N1}" -f 2}}; exit -1' });
  assert.equal(other.ok, false); assert.doesNotMatch(String(other.error || ''), /提前停掉/);
});

test('a workbook is read by sheet name, with dates as dates and unsaved formula values said', { skip: !python && '没有 Python' }, async () => {
  const f = folder({ 'a.xlsx': xlsx(ORDERS) });
  const r = await f.call('file_read', { path: path.join(f.ws, 'a.xlsx') });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.content.indexOf('## Sheet "订单"') < r.content.indexOf('## Sheet "说明"') && r.content.startsWith('## Sheet "订单"'), r.content);
  for (const part of ['A1: 单号', 'B2: 2023-03-15', 'B3: 2023-03-15 12:00:00', 'D2: 1.5', 'D3:  [=A2+A3; value not saved in the file]']) assert.ok(r.content.includes(part), part + '\n' + r.content);
});

test('data_profile reads a workbook, names its sheets and counts repeated rows', { skip: !python && '没有 Python' }, async () => {
  const f = folder({ 'a.xlsx': xlsx(ORDERS), 'plain.csv': 'id,v\n' + Array.from({ length: 3000 }, (_, i) => i + ',x').join('\n') + '\n5,x\n2999,x\n' });
  const r = await f.call('data_profile', { path: path.join(f.ws, 'a.xlsx') });
  assert.deepEqual([r.ok, r.format, r.sheet, r.sheets, r.rowCount, r.colCount], [true, 'xlsx', '订单', ['订单', '说明'], 3, 4], JSON.stringify(r));
  assert.deepEqual(r.columns[1].sampleValues.slice(0, 1), ['2023-03-15']);
  assert.equal(r.duplicateRows.count, 1);
  assert.equal((await f.call('data_profile', { path: path.join(f.ws, 'a.xlsx'), sheet: '说明' })).sheet, '说明');
  assert.deepEqual((await f.call('data_profile', { path: path.join(f.ws, 'a.xlsx'), sheet: 'x' })).sheets, ['订单', '说明']);
  // Excel 不存行尾的空格子、跳过空行;第一个表头是 [ 开头;公式没存结果;共享公式;结果就是空字符串。
  const row = (n, ...cells) => `<row r="${n}">${cells.join('')}</row>`;
  const g = folder({ 'b.xlsx': xlsx(row(1, cell('A1', '<v>[编号]</v>', ' t="str"'), cell('B1', '<v>名</v>', ' t="str"'), cell('C1', '<v>备注</v>', ' t="str"'))
    + row(2, cell('A2', '<v>1</v>'), cell('B2', '<v>甲&#10;乙</v>', ' t="str"')) + row(4, cell('A4', '<v>1</v>'), cell('B4', '<v>甲&#10;乙</v>', ' t="str"'))
    + row(6, cell('A6', '<f>1+1</f>'), cell('B6', '<f t="shared" si="0"/>'), cell('C6', '<f>IF(1,"","")</f><v></v>', ' t="str"')) + row(7, cell('A7', '<f>A6*2</f><v></v>'))) });
  const t = await g.call('data_profile', { path: path.join(g.ws, 'b.xlsx') });
  assert.deepEqual([t.ok, t.colCount, t.problems, t.duplicateRows.rows, t.unsavedFormulas], [true, 3, undefined, [{ line: 4, sameAsLine: 2 }], 3], JSON.stringify(t));
  const said = (await g.call('file_read', { path: path.join(g.ws, 'b.xlsx') })).content;
  assert.match(said, /A6: {1,2}\[=1\+1; value not saved/); assert.match(said, /B6: {1,2}\[=shared formula; value not saved/); assert.match(said, /C6: {1,2}\[=IF\(1,"",""\)\]/);
  const csv = await f.call('data_profile', { path: path.join(f.ws, 'plain.csv') });   // 两行重复都在 2000 行采样之外
  assert.deepEqual([csv.sampled, csv.duplicateRows], [true, { count: 2, checkedRows: 3002, rows: [{ line: 3002, sameAsLine: 7 }, { line: 3003, sameAsLine: 3001 }] }]);
});

test('file_search finds text inside documents and names those it could not search', { skip: !python && '没有 Python' }, async () => {
  const f = folder({ 'a.docx': docx('开头', '星河协议书 已签署'), 'b.xlsx': xlsx(ORDERS), 'broken.docx': 'not a zip', 'raw.pdf': '%PDF-1.4\n星河协议书 raw bytes\n', 'note.txt': '星河协议书\n' });
  for (const pattern of ['星河协议书', '(?=星河)星河协议书']) {   // 第二个写法 rg 跑不了,走另一个引擎
    const r = await f.call('file_search', { pattern });
    if (hasRg) assert.equal(r.engine === 'rg', pattern === '星河协议书');
    assert.deepEqual(r.matches.map(m => [m.relativePath, !!m.document]), [['a.docx', true], ['note.txt', false]], JSON.stringify(r));   // 同样好的按路径排(3.4:文档和旁边的文本一起排)
    assert.deepEqual(r.documentsNotSearched.map(d => d.relativePath).sort(), ['broken.docx', 'raw.pdf']);
    assert.match(r.documentsHint, /NOT searched/);
  }
  const sheet = await f.call('file_search', { pattern: '2023-03-15 12', group: true });
  assert.deepEqual([sheet.matches.length, sheet.matches[0].matches[0].document], [1, 'Sheet "订单"'], JSON.stringify(sheet));
  // 读取器自己加的小标题不是文档里的字;只有图片的文稿算没搜到。
  const g = folder({ 'a.docx': docx('正文'), 'scan.docx': docx(''), 'b.xlsx': xlsx(ORDERS) });
  for (const pattern of ['document', 'worksheets', 'Sheet']) assert.deepEqual((await g.call('file_search', { pattern })).matches, [], pattern);
  assert.deepEqual((await g.call('file_search', { pattern: '正文' })).documentsNotSearched, [{ relativePath: 'scan.docx', reason: 'no_text' }]);
  const code = await f.call('file_search', { pattern: '星河', glob: '*.txt' });
  assert.deepEqual([code.matches.length, code.documentsSearched, code.documentsNotSearched], [1, undefined, undefined]);
  const full = await f.call('file_search', { pattern: '星河', maxResults: 1, allLines: true });
  assert.equal(full.documentsNotSearched.every(d => d.reason === 'result_limit'), true, JSON.stringify(full));
  // 3.4:文本里的命中占满了名额,文档照样搜。
  assert.deepEqual((await f.call('file_search', { pattern: '星河', maxResults: 1 })).documentsNotSearched.map(d => d.relativePath).sort(), ['broken.docx', 'raw.pdf']);
});

test('an empty search says first that larger files were left out', async () => {
  const f = folder({ 'big.log': 'DONE\n' + 'x'.repeat(5000) });
  assert.match((await f.call('file_search', { pattern: 'DONE', maxFileBytes: 4096 })).hint, /NOT searched/);
});

test('a failing npm script is a failure', { skip: process.platform !== 'win32' && '只在 Windows' }, async () => {
  const f = folder({ 'fail.ps1': 'cmd /c exit 3\nexit $LASTEXITCODE\n', 'fine.ps1': 'cmd /c exit 3\nexit 0\n' });
  const bad = await f.call('powershell_run', { command: '.\\fail.ps1' });
  assert.deepEqual([bad.ok, bad.code], [false, 3], JSON.stringify(bad));
  assert.equal((await f.call('powershell_run', { command: '.\\fine.ps1' })).ok, true);
  assert.equal((await f.call('powershell_run', { command: '.\\fail.ps1\nWrite-Output done' })).ok, true);   // 后面还有语句:照旧看最后一条
});

test('a command that does not exist is a failure, or a warning when more ran after it', { skip: process.platform !== 'win32' && '只在 Windows' }, async () => {
  const f = folder({ 'a.txt': 'x' });
  const run = command => f.call('powershell_run', { command });
  const last = await run('no-such-program.exe --version');
  assert.deepEqual([last.ok, last.code], [false, 1], JSON.stringify(last));
  for (const bad of ['Write-Output a; no-such-program', '$x = no-such-program', 'Set-StrictMode -Version 3\nno-such-program | Select-Object -First 1']) assert.equal((await run(bad)).ok, false, bad);
  const middle = await run('no-such-program.exe\nWrite-Output done');
  assert.equal(middle.ok, true); assert.match(middle.warning, /命令不存在/); assert.match(middle.stdout, /done/);
  assert.match((await run('Get-Content .\\missing.txt')).warning, /有命令报错/);
  for (const fine of ['Get-Content a.txt', 'cmd /c "echo note 1>&2"', 'Get-Command no-such-program -ErrorAction SilentlyContinue', 'try { no-such-program } catch { "handled" }',
    'try { no-such-program } catch {}', 'try { no-such-program } catch {}; Get-Item .\\none -ErrorAction Ignore', 'try { no-such-program } catch {}\nGet-Item .\\none -ErrorAction Ignore', 'Set-StrictMode -Version 3\nGet-Content a.txt']) {
    const r = await run(fine);
    assert.deepEqual([r.ok, r.warning], [true, undefined], fine + ' ' + JSON.stringify(r));
  }
});

test('asking for the version or the usage starts nothing', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-version-')), data = path.join(home, 'data');
  const app = path.resolve(__dirname, '../../ruyi-workbench/app/server.js');
  for (const [flag, shape] of [['--version', /^\d+\.\d+\.\d+\S*\s*$/], ['-v', /^\d+\./], ['--help', /Usage/]]) {
    const r = require('child_process').spawnSync(process.execPath, [app, flag], { encoding: 'utf8', timeout: 30000, env: { ...process.env, HOME: home, USERPROFILE: home, RUYI_HOME: data } });
    assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, shape);
  }
  assert.equal(fs.existsSync(path.join(data, 'config.json')), false);
  fs.rmSync(home, { recursive: true, force: true });
});

test('code_check reads a source longer than one page', async () => {
  const f = folder({ 'bad.js': 'const a = 1;\n'.replace('a', 'a0') + '// 行\n'.repeat(20000) + 'let = ;\n', 'good.js': '// 行\n'.repeat(20000) + 'const b = 1;\n', 'huge.js': '// x\n'.repeat(300000) });
  const bad = await f.call('code_check', { path: 'bad.js' }), good = await f.call('code_check', { path: 'good.js' });
  assert.notEqual(bad.code, 'source_too_large', JSON.stringify(bad)); assert.notDeepEqual(bad.ok, good.ok, JSON.stringify([bad, good]));
  assert.equal((await f.call('code_check', { path: 'huge.js' })).code, 'source_too_large');
});

test('the Office guard only points at tools that exist', async () => {
  const f = folder(), code = { language: 'node', code: "// openpyxl report.xlsx\nconsole.log('RAN')" };
  const free = await f.call('script_run', code, { desktopMcp: { enabled: false } });
  assert.match(String(free.stdout), /RAN/, JSON.stringify(free));
  const held = await f.call('script_run', code, { desktopMcp: { enabled: true, command: 'python', args: ['main.py'] } });
  assert.deepEqual([held.ok, /write_excel/.test(held.error)], [false, true], JSON.stringify(held));
});

test('the review scan sees SQL with the other quote inside, and eval', async () => {
  const f = folder({ 'a.js': `db.query("SELECT * FROM users WHERE name = '" + name + "'");\neval(text);\nmodel.eval(x);\nfunction eval(a) {}\nconst fixed = "SELECT a FROM b WHERE c = '1'";\n` });
  const r = await f.call('code_review_scan', { root: f.ws });
  assert.deepEqual(r.findings.map(x => [x.id, x.line]), [['sql-concat', 1], ['dynamic-eval', 2]], JSON.stringify(r));
});

test('tool_search takes select:name,name as names', async () => {
  const r = await folder().call('tool_search', { query: 'select:file_read,data_profile,no_such_tool' });
  assert.deepEqual([r.matches.map(m => m.name), r.notFound], [['file_read', 'data_profile'], ['no_such_tool']], JSON.stringify(r).slice(0, 400));
});

test('editing one file passage by passage counts as progress, the same passage again and again does not', async () => {
  const { functionBlock } = require('../lib/source-slice.js');
  const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/06-provider-engine.js'), 'utf8');
  const fingerprint = new Function(functionBlock(source, 'resultFingerprint') + '\nreturn resultFingerprint;')();
  const f = folder({ 'plan.md': Array.from({ length: 8 }, (_, i) => `第${i}段 30 人`).join('\n') }), file = path.join(f.ws, 'plan.md');
  const marks = [];
  for (let i = 0; i < 8; i++) {
    const r = await f.call('file_edit', { path: file, oldText: `第${i}段 30 人`, newText: `第${i}段 45 人` });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.line, i + 1);
    assert.equal(r.bytes, fs.statSync(file).size);
    marks.push(fingerprint(r, 'file_edit'));
  }
  assert.equal(new Set(marks).size, 8);
  const again = [];
  for (const [a, b] of [['45', '30'], ['30', '4500'], ['4500', '30']]) again.push(fingerprint(await f.call('file_edit', { path: file, oldText: `第0段 ${a} 人`, newText: `第0段 ${b} 人` }), 'file_edit'));
  assert.equal(new Set(again).size, 1);
  for (const [name, text, oldText, want] of [['mac.txt', 'a\rb\rc', 'c', 3], ['win.txt', 'a\r\nb\r\nc', '\nc', 3], ['lf.txt', 'a\nb\nc', 'a', 1]]) {
    const p = path.join(f.ws, name); fs.writeFileSync(p, text);
    assert.equal((await f.call('file_edit', { path: p, oldText, newText: oldText + 'x' })).line, want, name);
  }
  const many = path.join(f.ws, 'many.txt'); fs.writeFileSync(many, 'q\nz\nq\n\nq');
  assert.deepEqual((await f.call('file_edit', { path: many, oldText: 'q', newText: 'w', replaceAll: true })).lines, [1, 3, 5]);
});

test('naming a file brings the file tools without the word file', () => {
  const packs = s => srv.classifyToolPacks(s);
  for (const s of ['办一场读书会,给我写一份 计划.md:时间安排和分工', '把 费用.csv 按月汇总', 'what is in notes.txt?', 'README.md 第三段太长', 'what is in notes.txt.', '看看 report.csv。']) {
    assert.ok(packs(s).includes('files_write'), s);
    assert.ok(packs(s).includes('files_read'), s);
  }
  for (const s of ['Node.js 和 Deno 哪个好', '讲讲 vue.js', 'example.com 怎么样', '版本 3.1.2 什么时候出', '今天天气如何', 'https://get.sh/install 安全吗', 'see https://nic.md/ about it', 'Alpine.js 和 Tailwind.css', '怎么保存食物', '改为明天开会吧', '我想新建一个话题聊聊']) assert.ok(!packs(s).includes('files_write'), s);
});

test('asking to change or save brings the edit tools, so that the turn can be taken back', () => {
  for (const s of ['把版本一都改成版本二', '写一份离职交接清单,存成文件', '新建一个文件夹放照片', '给这几个重命名']) assert.ok(srv.classifyToolPacks(s).includes('files_write'), s);
});
