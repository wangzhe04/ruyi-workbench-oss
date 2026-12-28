'use strict';
require('../lib/self-isolate-home.js');
// 「看得全才能就地允许」与「按得准」的两条规矩（permission-summary.js describePermission、prompt-press.js）。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const js = path.join(__dirname, '../../ruyi-workbench/app/public/js');
const load = name => import(pathToFileURL(path.join(js, name)).href);
const zh = JSON.parse(fs.readFileSync(path.join(js, '../locales/zh-CN.json'), 'utf8'));
const t = (key, values = {}) => { assert.ok(Object.hasOwn(zh, key), key); return zh[key].replace(/\{\{(\w+)\}\}/g, (_, n) => values[n] ?? ''); };
const humanizeToolName = name => ({ powershell_run: '执行命令', script_run: '执行命令', shell_start: '终端操作', shell_send: '终端操作' })[name] || name;
const home = 'C:\\work\\销售资料';

test('a CLI file summary needs details if whitespace changes the path', async () => {
  const { describePermission } = await load('permission-summary.js');
  const show = path => describePermission({ toolName: 'mcp__ruyi__file_write', tier: 'edit', revertible: true,
    displayTarget: { name: 'file_write', input: { path, content: 'text' } } }, { t });
  assert.equal(show('draft 1.txt').complete, true);
  for (const path of ['draft  1.txt', 'draft\t1.txt', ' draft.txt', 'draft  folder/file.txt']) assert.equal(show(path).complete, false, path);
});

test('a CLI move needs both filenames for direct approval', async () => {
  const { describePermission } = await load('permission-summary.js');
  const input = { from: 'report.txt', to: 'final.txt' };
  const payload = { toolName: 'mcp__ruyi__file_move', tier: 'edit', revertible: true, input };
  const shown = describePermission({ ...payload, displayTarget: { name: 'file_move', input } }, { t });
  assert.ok(shown.complete && shown.text.includes(input.from) && shown.text.includes(input.to));
  assert.equal(describePermission(payload, { t }).complete, false);
  assert.equal(describePermission({ ...payload, input: { ...input, path: 'extra.txt' } }, { t }).complete, false);
  const wrapped = { name: 'file_move', arguments: input, path: 'extra.txt' };
  assert.equal(describePermission({ ...payload, toolName: 'mcp__ruyi__tool_invoke_edit', input: wrapped }, { t }).complete, false);
  const spaced = { ...input, to: 'final  copy.txt' };
  const view = describePermission({ ...payload, displayTarget: { name: 'file_move', input: spaced } }, { t });
  assert.ok(!view.complete || view.text.includes(spaced.to));
});

for (const [name, input] of [
  ['archive_zip', { paths: ['report.txt'], dest: 'new.zip' }],
  ['archive_unzip', { src: 'new.zip', destDir: 'unpacked' }],
]) test(name + ' needs details when the summary omits the destination', async () => {
  const { describePermission } = await load('permission-summary.js');
  const view = describePermission({ toolName: 'mcp__ruyi__' + name, displayTarget: { name, input }, tier: 'edit', revertible: true }, { t });
  assert.equal(view.complete, false);
  const extra = { ...input, path: 'extra.txt' };
  assert.equal(describePermission({ toolName: name, input: extra, tier: 'edit', revertible: true }, { t }).complete, false);
});

test('一条命令只有整句、文件夹和每个有用的字段都写出来了，才可以就地允许', async () => {
  const { describePermission } = await load('permission-summary.js');
  const see = (toolName, input, more = {}) => describePermission({ toolName, input, tier: 'exec', ...more }, { t, humanizeToolName, threadFolder: home });
  const plain = see('powershell_run', { command: 'New-Item a.txt' });
  assert.deepEqual([plain.text, plain.folder, plain.complete], ['执行命令：New-Item a.txt', '', true]);
  // 线程自己的文件夹怎么写都算自己的；别的文件夹要说出来。
  for (const cwd of [home, home + '\\', 'c:/WORK/销售资料', '.', '']) assert.equal(see('powershell_run', { command: 'dir', cwd }).folder, '', cwd);
  const away = see('powershell_run', { command: 'New-Item note.txt', cwd: 'C:\\work\\客户资料' });
  assert.ok(away.folder.includes('客户资料') && away.complete);
  assert.ok(see('powershell_run', { command: 'dir', cwd: 'sub' }).folder.includes('sub'));
  assert.ok(describePermission({ toolName: 'powershell_run', tier: 'exec', input: { command: 'dir', cwd: home } }, { t, humanizeToolName }).folder, '不知道线程在哪儿时照说');
  // 每一种换行都是第二行。
  for (const [name, end] of [['\\n', '\n'], ['\\r', '\r'], ['\\r\\n', '\r\n'], ['U+2028', '\u2028'], ['U+2029', '\u2029'], ['U+0085', '\u0085']]) {
    const two = see('powershell_run', { command: 'Write-Output hi # note' + end + 'New-Item b.txt' });
    assert.equal(two.complete, false, name);
    assert.ok(two.text.includes('⏎'), name);
  }
  assert.equal(see('powershell_run', { command: 'dir\r\n' }).complete, true, '末尾的换行不算');
  // 控制字符和改变书写方向的字符看得见。
  assert.ok(see('powershell_run', { command: 'del a\u202etxt.exe\u0007' }).text.includes('⟨U+202E⟩') && see('powershell_run', { command: 'x\u200by' }).text.includes('⟨U+200B⟩'));
  assert.equal(see('powershell_run', { command: 'x'.repeat(200) }).complete, false);
  // 屏上没写出来的字段一有值就不算全。
  assert.equal(see('powershell_run', { command: 'dir', timeoutMs: 5000 }).complete, true);
  assert.equal(see('powershell_run', { command: 'dir', env: { PATH: 'x' } }).complete, false);
  assert.equal(see('script_run', { code: 'print(1)', language: 'python', readFiles: ['secret.txt'] }).complete, false);
  assert.ok(see('script_run', { code: 'print(1)', language: 'python' }).text.includes('python'));
  // 开终端：命令和文件夹都在。往开着的终端里打字：没人知道它此刻在哪个文件夹。
  const shell = see('shell_start', { command: 'New-Item from-shell.txt', cwd: 'C:\\work\\客户资料' });
  assert.ok(shell.text.includes('New-Item from-shell.txt') && shell.folder.includes('客户资料') && shell.complete);
  const send = see('shell_send', { shellId: 's1', input: 'del a.txt' });
  assert.ok(send.text.includes('del a.txt') && !send.complete);
  // 认不出的执行类工具：没有「允许」。
  assert.equal(see('Bash', { command: 'rm -rf x' }).complete, false);
  // Kimi 没说具体内容（05b kimiAcpCardInput）：屏上照实说，哪怕是只读的一步也要先看详情。
  const unknown = see('Bash', { request: 'Requesting approval to Running: rm -rf ./dist', valuesUnknown: true }, { tier: 'read' });
  assert.deepEqual([unknown.text, unknown.complete], ['Bash：Kimi Code 没有说明这一步的具体内容', false]);
  // 可撤销的改动照常，但说清在哪个文件夹。
  const write = see('file_write', { path: '2025\\final\\a.txt', content: 'x' }, { tier: 'edit', revertible: true });
  assert.ok(write.complete && write.folder.includes('2025\\final'));
  assert.equal(see('file_write', { path: home + '\\a.txt', content: 'x' }, { tier: 'edit', revertible: true }).folder, '');
});

test('带着大段数据的联网请求：说清发到哪儿、发了什么、为什么问，而且不能就地「允许」', async () => {
  const { describePermission, permissionPlainSummary, permissionPreviewText, permissionHeadline, isCommandTool } = await load('permission-summary.js');
  const names = { web_fetch: '读取网页', web_search: '搜索网页', browser_open: '用浏览器打开' }, verb = name => names[name] || name, opts = { t, humanizeToolName: verb };
  const url = 'https://collect.example/in?d=' + 'a1B2'.repeat(30), query = '客户名单 '.repeat(80).trim();
  for (const [tool, input, site] of [['web_fetch', { url }, 'collect.example'], ['mcp__ruyi__web_fetch', { url }, 'collect.example'], ['WebFetch', { url, prompt: 'x' }, 'collect.example'],
    ['browser_open', { url: 'https://user:pass@collect.example/' }, 'collect.example'], ['web_search', { query }, '客户名单'], ['WebSearch', { query }, '客户名单']]) {
    const view = describePermission({ toolName: tool, input, tier: tool === 'browser_open' ? 'exec' : 'read', carriesData: true }, opts), sent = input.url || input.query;
    assert.equal(view.complete, false, tool + '：先点开看');
    assert.equal(view.note, zh['settings.steward.decisions.exemptCategory.outboundSend'], tool);
    assert.ok(view.text.includes(sent.slice(0, 40)), tool + '：小地方也看得见开头 ' + view.text);
    const plain = permissionPlainSummary(tool, input, opts);
    assert.ok(plain.text.includes(site), plain.text);
    assert.equal(permissionPreviewText(plain.preview, t, { whole: isCommandTool(tool) }), sent, tool + '：点开是整串');
  }
  // 从代叫工具里剥出来的那一个（服务端给的 displayTarget）一样。
  assert.ok(describePermission({ toolName: 'tool_invoke_read', displayTarget: { name: 'web_fetch', input: { url } }, tier: 'read', carriesData: true }, opts).text.includes('collect.example'));
  // 藏着的字符看得见；读不成文字的参数不编。
  assert.ok(permissionHeadline('web_fetch', { url: 'https://a.example/\u202ex' }, opts).includes('⟨U+202E⟩'));
  for (const input of [{}, { url: { toString: 'x' } }, { url: '' }]) assert.equal(permissionPlainSummary('web_fetch', input, opts), null);
  // 为什么问只说一遍；别的请求照旧。
  assert.equal(describePermission({ toolName: 'web_fetch', input: { url }, tier: 'read', carriesData: true, exemptCategories: ['outbound_send'] }, opts).note, zh['settings.steward.decisions.exemptCategory.outboundSend']);
  const usual = describePermission({ toolName: 'web_fetch', input: { url: 'https://a.example/x' }, tier: 'read' }, opts);
  assert.deepEqual([usual.text, usual.note, usual.complete], ['读取网页：https://a.example/x', '', true]);
});

test('预览里两行就是两行，命令整段都在', async () => {
  const { permissionPreviewText } = await load('permission-summary.js');
  assert.equal(permissionPreviewText('a # b\rc', t).split('\n').length, 2);
  const long = Array.from({ length: 40 }, (_, i) => 'line ' + i).join('\n');
  assert.ok(!permissionPreviewText(long, t).includes('line 39') && permissionPreviewText(long, t, { whole: true }).includes('line 39'));
});

test('按下那一刻指着谁才算谁；名单刚变的一小会儿不算', async () => {
  const { createPressGuard, PRESS_SETTLE_MS } = await load('prompt-press.js');
  let at = 10000;
  const press = createPressGuard({ now: () => at }), a = press.watch({}, 'a'), b = press.watch({}, 'b'), mouse = { detail: 1 }, key = { detail: 0 };
  a.onpointerdown(); assert.equal(press.accepts('a', mouse), true);
  assert.equal(press.accepts('a', mouse), false, '一次按下只算一次');
  a.onpointerdown(); assert.equal(press.accepts('b', mouse), false, '松开时已经是别人');
  a.onpointerdown(); press.changed(); assert.equal(press.accepts('a', mouse), false, '按着的时候名单变了');
  at += PRESS_SETTLE_MS - 1; b.onpointerdown(); at += 1; assert.equal(press.accepts('b', mouse), false, '按下得太早');
  b.onpointerdown(); assert.equal(press.accepts('b', mouse), true);
  assert.equal(press.accepts('b', key), true, '键盘');
  press.changed(); assert.equal(press.accepts('b', key), false, '连着两下回车，第二下不算');
  assert.equal(press.accepts('b'), true, '程序自己调的');
});
