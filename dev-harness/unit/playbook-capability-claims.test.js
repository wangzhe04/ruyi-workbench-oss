'use strict';
// 内置做法(resources/playbooks)说的能力要和产品对得上(155 号文 TB-17)。
// 修前五份做法说「file_read 读不了 Excel / PDF / Word」「没有把 PDF 页转成图片的工具」,而这些早就能做 ——
// 照着做的模型于是去要桌面控制,没有就停下。这里钉三件事:
//   ① 点名的每个工具都真的存在(内置工具,或随包的桌面控制 ACC);写到的返回字段也要在那个工具的源码里找得到;
//   ② 不再说内置读取做不到它现在做得到的事;
//   ③ 靠它读 Office / PDF 的做法,都写明 Slim 包缺什么(没有 Python)以及缺了怎么办。
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const repo = path.resolve(__dirname, '../..'), dir = path.join(repo, 'ruyi-workbench/resources/playbooks');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-playbook-claims-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
const { TOOL_HANDLERS, nativeToolSchema } = require(path.join(repo, 'ruyi-workbench/app/server.js'));
const read = file => fs.readFileSync(path.join(repo, file), 'utf8');
const playbooks = fs.readdirSync(dir).filter(name => name.endsWith('.json')).map(name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));

const accDir = 'mcp/ai-computer-control/src/ai_computer_control/tools', acc = new Map();
for (const name of fs.readdirSync(path.join(repo, accDir)).filter(row => row.endsWith('.py'))) {
  const source = read(accDir + '/' + name);
  for (const match of source.matchAll(/@mcp\.tool\([^)]*\)\s*(?:async\s+)?def\s+([a-z0-9_]+)/g)) acc.set(match[1], source);
}
const native = new Set(Object.keys(TOOL_HANDLERS));
const reader = read('ruyi-workbench/resources/native-file-read.py') + read('ruyi-workbench/app/src/11c-file-visual-io.js');
// 写进做法里的不是工具名、而是返回字段或错误码的,在这里登记它属于谁;归属的源码里没有这个词就红。
const FIELDS = { next_range: 'excel_read', next_start_row: 'excel_read', next_columns: 'excel_read', next_cell: 'excel_read', total_pages: 'pdf_read_pages', next_pages: 'pdf_read_pages', no_text_pages: 'pdf_read_pages', cut_pages: 'pdf_read_pages', max_chars_per_page: 'pdf_read_pages', not_read: 'read_document',
  next_offset: 'read_document', reader_unavailable: 'file_read', document_hidden_content: 'file_read', document_invalid: 'file_read', file_too_large: 'file_read', document_read_failed: 'file_read' };
// 组件「扫描件识字」(工具箱仓 scan-text)的工具:不随包,装了才有。点它名的做法要说清没有它怎么办。
const SCAN_TOOLS = new Set(['scan_read', 'scan_status', 'scan_text']);
const NOT_TOOLS = new Set(['node_modules']);   // 文件夹名
const words = text => new Set([...String(text).replace(/\{[a-zA-Z0-9_]+\}/g, ' ').matchAll(/(?<![\w.-])[a-z][a-z0-9]*(?:_[a-z0-9]+)+(?![\w-])/g)].map(match => match[0]));

test('① every tool a playbook names exists, and every field it quotes belongs to that tool', () => {
  assert.ok(playbooks.length >= 16 && native.size > 40 && acc.size > 80, 'the catalogs were really loaded: ' + [playbooks.length, native.size, acc.size]);
  let named = 0;
  for (const row of playbooks) for (const word of words(row.promptTemplate)) {
    if (NOT_TOOLS.has(word)) continue;
    if (SCAN_TOOLS.has(word)) { assert.match(row.promptTemplate, /没有 scan_read/, row.id + ' says what to do without the component'); continue; }
    if (FIELDS[word]) {
      const owner = FIELDS[word]; assert.ok((native.has(owner) ? reader : acc.get(owner)).includes(word), row.id + ': ' + word + ' is not returned by ' + owner);
      continue;
    }
    named++; assert.ok(native.has(word) || acc.has(word), row.id + ' names a tool that does not exist: ' + word);
  }
  assert.ok(named >= 30, 'the scan finds the tool names it is meant to check: ' + named);
});
test('② no playbook denies what the built-in reader can do', () => {
  const schema = nativeToolSchema('file_read').properties;
  assert.ok(schema.pageOffset && schema.pageLimit && schema.as.enum.includes('image'), 'PDF pages are readable as text and as images'); assert.match(reader, /'\.xlsx', '\.xlsm'/);
  for (const row of playbooks) {
    assert.doesNotMatch(row.promptTemplate, /file_read\s*(?:也)?读不了/, row.id);
    assert.doesNotMatch(row.promptTemplate, /没有把 PDF 页转成图片的工具/, row.id);
  }
});
test('③ a playbook that reads Office or PDF starts with file_read and says what the Slim package lacks', () => {
  const documents = playbooks.filter(row => /PDF|Word|Excel|\.xlsx/.test(row.promptTemplate) && /file_read|read_document|excel_read|pdf_read_pages/.test(row.promptTemplate));
  assert.deepEqual(documents.map(row => row.id).sort(), ['archive-by-content', 'compare-documents', 'merge-excel', 'ocr-scan', 'pdf-summarize', 'translate-document']);
  for (const row of documents) {
    const text = row.promptTemplate; assert.match(text, /file_read/, row.id); assert.match(text, /reader_unavailable/, row.id); assert.match(text, /Slim 包没有自带 Python/, row.id);
    const first = Math.min(...['read_document', 'excel_read', 'pdf_read_pages'].map(name => text.indexOf(name)).filter(index => index >= 0));
    assert.ok(text.indexOf('file_read') < first, row.id + ' tries the built-in reader first');
    // 内置读取对带链接的 PDF、带批注的 Word / Excel、单个部件超过 8 MB 的表格是整份拒绝,而桌面控制读得出正文。
    // 只在 reader_unavailable 时换工具,等于把这些很常见的文件跳过去(复审时实测)。
    for (const code of ['document_hidden_content', 'document_invalid', 'file_too_large', 'document_read_failed']) {
      assert.ok(text.includes(code), row.id + ' says what to do on ' + code);
      assert.ok(text.indexOf(code) < text.indexOf('改用', text.indexOf('reader_unavailable')), row.id + ': ' + code + ' leads to the other reader, not to a skip');
    }
    // read_document 给的是接受全部修订之后的文字,删掉的看不见:要逐字对得上的做法必须先停下问人。
    if (['compare-documents', 'translate-document'].includes(row.id)) {
      assert.match(text, /tracked-changes 或 tracked-changes-unchecked[^。]*删掉的原文看不见[^。]*停下请我接受或拒绝修订/, row.id);
      assert.match(text, /not_read:里面有 tracked-changes 也一样停下/, row.id + ': also for a Word file that the first reader could not open at all');
    }
  }
});
test('④ a playbook declares desktop control only when it cannot finish without it', () => {
  for (const row of playbooks) {
    const desktop = [...words(row.promptTemplate)].filter(word => acc.has(word) && !native.has(word));
    if (!desktop.length || row.requires.includes('desktopMcp')) continue;
    assert.match(row.promptTemplate, /桌面控制/, row.id + ' uses ' + desktop.join(', ') + ' and must say what happens without it');
  }
  const requires = Object.fromEntries(playbooks.map(row => [row.id, row.requires]));
  assert.deepEqual(requires['merge-excel'], ['desktopMcp'], 'writing .xlsx still needs write_excel');
  assert.deepEqual(requires['ocr-scan'], [], 'scans are read by the component, by desktop control, or by a model that can see: none of them is a condition');
  assert.deepEqual(requires['pdf-summarize'], [], 'reading PDF text is built in');
});
