'use strict';
// PowerShell / 控制台输出的编码(用户实测:中文 Windows 上 shell 会话里 PowerShell 的中文输出是乱码)。
//   [E1] 按行判定:GBK 行按 GBK 解、UTF-8 行按 UTF-8 解,混在同一份输出里也各自正确
//        (修前 runProcess 整段判定 —— 有一处不是 UTF-8 就整段按 GBK,UTF-8 那部分反被解坏;shell 会话一律按 UTF-8)
//   [E2] 流式:chunk 从一个 GBK / UTF-8 汉字中间切开也不出替换符;不带换行的尾巴(提示符)flush 时吐出
//   [E3] 交互式 shell 的输入:含中文的命令改成纯 ASCII 的等价命令(UTF-8 Base64 → Invoke-Expression),纯 ASCII 原样
//   [E4] 接线:runProcess 的 decodeBestEffort、shell 会话、覆盖包解压都走这一套(原「进程取证」processCommandLine 随端口接管链删除)
//   [E5] 源头编码(仅 Windows 且有 powershell.exe;走生产路径 toolCall):非中文代码页(en-US:OEM 437 / ANSI 1252)的机器上,
//        powershell.exe 把输出按控制台代码页编码,中文在【源头】就变成 `?`(0x3f),Node 侧的 UTF-8 优先 / GB18030 回落无从还原。
//        脚本前导 [Console]::OutputEncoding = UTF8(无 BOM)后,中文输出、中文文件名、cmd /c dir、Write-Host、stderr 全部正确。
//        powershell_run / script_run(PowerShell)/ shell_start(后台命令 + 交互式 shell_send)四条路径都断言。
//   [E6] 前导的形状(跨平台、不起进程):withQuietProgress 把它放在 $ProgressPreference 之前、同一行、不换行(报错行号不漂);
//        用 UTF8Encoding($false) 而不是带 BOM 的 [Text.Encoding]::UTF8;豁免脚本(param / using / #requires / [CmdletBinding])两样都不加;
//        shell_start 的临时脚本与交互式 -NoExit -Command 都带它,且不改用户命令的行号。
//   [E7] 豁免只看脚本首部(2026-12 移植 0c8604d3 A 片):空白 / BOM / <# #> 块注释 / # 行注释 / #requires 之后的第一个 token
//        才决定是不是 param / using;函数体、字符串、帮助正文里的 param 不再让整个脚本丢掉 UTF-8 前导。块注释按 PowerShell
//        的口径【不嵌套】(第一个 #> 就结束)。首 token 为 [ 时沿用旧判据,另认「一串 [属性] 后紧跟 param(」(可同一行,
//        如 `[OutputType([string])] param(...)`,旧判据只看行首、会把它弄坏)。用户自带 BOM 留在最前、写盘只写一个。
//        [E7b](仅 Windows)用 PowerShell 自己的解析器(ParamBlock / UsingStatements / ScriptRequirements)当判据逐条比对。
// 夹具里的 GBK 字节是手写的(中文 = D6 D0 CE C4,乱码 = C2 D2 C2 EB,找不到路径 = D5 D2 B2 BB B5 BD C2 B7 BE B6)。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const fs = require('fs');
const os = require('os');
const cp = require('child_process');
const path = require('path');
const { readServerSource } = require('../src-reader');
const readSrcFile = name => fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src', name), 'utf8');
const { functionBlock, constBlock } = require('../lib/source-slice');

const source = readServerSource();
function load() {
  const code = [
    'let _consoleGbDecoder = null;',
    constBlock(source, '_consoleUtf8Strict'),
    functionBlock(source, 'decodeConsoleSegment'),
    functionBlock(source, 'decodeConsoleText'),
    functionBlock(source, 'consoleIncompleteTail'),
    functionBlock(source, 'createConsoleLineDecoder'),
    functionBlock(source, 'shellInputForPowerShell'),
    '({ decodeConsoleText, createConsoleLineDecoder, shellInputForPowerShell })',
  ].join('\n');
  return vm.runInNewContext(code, { Buffer, TextDecoder });
}
const { decodeConsoleText, createConsoleLineDecoder, shellInputForPowerShell } = load();
const loadQuietProgress = () => vm.runInNewContext([
  constBlock(source, 'PS_UTF8_OUTPUT_PREAMBLE'),
  functionBlock(readSrcFile('04-desktop-shell.js'), 'scriptStart'), functionBlock(readSrcFile('04-desktop-shell.js'), 'withQuietProgress'),
  '({ PS_UTF8_OUTPUT_PREAMBLE, withQuietProgress })',
].join('\n'));

const GBK_ZHONGWEN = [0xd6, 0xd0, 0xce, 0xc4];                          // 中文
const GBK_LUANMA = [0xc2, 0xd2, 0xc2, 0xeb];                            // 乱码
const GBK_NOTFOUND = [0xd5, 0xd2, 0xb2, 0xbb, 0xb5, 0xbd, 0xc2, 0xb7, 0xbe, 0xb6];   // 找不到路径
const bytes = (...parts) => Buffer.concat(parts.map(p => (typeof p === 'string' ? Buffer.from(p, 'utf8') : Buffer.from(p))));

test('[E1] 同一份输出里 GBK 行与 UTF-8 行各自解对', () => {
  const mixed = bytes('PS> git log --oneline\r\n', 'abc123 修复中文提交说明\n', GBK_NOTFOUND, ' C:\\', GBK_ZHONGWEN, '\r\n', 'done\n');
  assert.equal(decodeConsoleText(mixed), 'PS> git log --oneline\r\nabc123 修复中文提交说明\n找不到路径 C:\\中文\r\ndone\n');
  assert.equal(decodeConsoleText(bytes(GBK_LUANMA)), '乱码', '没有换行的单行 GBK');
  assert.equal(decodeConsoleText(bytes('纯 UTF-8')), '纯 UTF-8');
  assert.equal(decodeConsoleText(Buffer.alloc(0)), '');
});

test('[E2] 流式解码:切在汉字中间不出替换符,尾巴 flush 时吐出', () => {
  const full = bytes(GBK_ZHONGWEN, GBK_LUANMA, '\r\n', 'UTF-8 行:如意\n', 'PS C:\\', GBK_ZHONGWEN, '> ');
  for (let cut = 1; cut < full.length; cut++) {
    const dec = createConsoleLineDecoder();
    let out = dec.write(full.subarray(0, cut)) + dec.write(full.subarray(cut));
    out += dec.flush();
    assert.equal(out, '中文乱码\r\nUTF-8 行:如意\nPS C:\\中文> ', `切点 ${cut}`);
    assert.ok(!out.includes('\ufffd'));
  }
  // 空闲 flush 正好落在一个字符的两半之间(写方停顿):没写完的那半留着,下一次拼上再解
  for (const [label, parts] of [['UTF-8', [bytes('输出:'), Buffer.from([0xe4, 0xb8]), Buffer.from([0xad, 0xe6, 0x96, 0x87])]],
    ['GBK', [bytes('out:'), Buffer.from([0xd6]), Buffer.from([0xd0, 0xce, 0xc4])]]]) {
    const d = createConsoleLineDecoder();
    let got = d.write(parts[0]) + d.write(parts[1]) + d.flush();
    got += d.write(parts[2]) + d.flush();
    assert.equal(got, label === 'UTF-8' ? '输出:中文' : 'out:中文', `${label}:flush 不劈开字符`);
  }
  const dec = createConsoleLineDecoder();
  assert.equal(dec.write(bytes('提示符> ')), '', '没有换行先攒着');
  assert.equal(dec.pendingBytes > 0, true);
  assert.equal(dec.end(), '提示符> ');
});

test('[E3] 交互式 shell 的中文输入改成纯 ASCII 的等价命令', () => {
  assert.equal(shellInputForPowerShell('Get-ChildItem -Force'), 'Get-ChildItem -Force', '纯 ASCII 原样');
  const cmd = 'Get-ChildItem "C:\\用户\\如意 文档"';
  const wrapped = shellInputForPowerShell(cmd);
  assert.ok(!/[^\x00-\x7f]/.test(wrapped), '包装后纯 ASCII');
  const b64 = /FromBase64String\('([A-Za-z0-9+/=]+)'\)/.exec(wrapped)[1];
  assert.equal(Buffer.from(b64, 'base64').toString('utf8'), cmd, 'Base64 里是原文的 UTF-8');
  assert.match(wrapped, /^Invoke-Expression \(\[System\.Text\.Encoding\]::UTF8\.GetString\(/);
});

test('[E4] 接线:runProcess、shell 会话、覆盖包都走按行解码', () => {
  const desktop = readSrcFile('04-desktop-shell.js');
  assert.match(functionBlock(desktop, 'decodeBestEffort'), /decodeConsoleTextFn\(buf\)/);
  const shell = functionBlock(readSrcFile('11-native-tools.js'), 'shellStart');
  assert.match(shell, /createConsoleLineDecoder\(\)/);
  assert.ok(!/new StringDecoder\('utf8'\)/.test(shell), 'shell 会话不再一律按 UTF-8');
  assert.match(functionBlock(readSrcFile('11-native-tools.js'), 'shellSend'), /shellInputForPowerShell\(/);
  const overlay = readSrcFile('13c-overlay-routes.js');
  assert.match(functionBlock(overlay, 'extractOverlayZip'), /-EncodedCommand/);
  assert.match(functionBlock(overlay, 'extractOverlayZip'), /'-ExecutionPolicy', 'Bypass'/, '解压子进程可加载 Archive 脚本模块');
  assert.match(functionBlock(overlay, 'runOverlayPs1'), /decodeConsoleText\(/);
});

test('[E6] 前导的形状:同一行放在 $ProgressPreference 之前;无 BOM 编码;豁免脚本不加;shell_start 两种形态都带', () => {
  const code = [
    constBlock(source, 'PS_UTF8_OUTPUT_PREAMBLE'),
    functionBlock(readSrcFile('04-desktop-shell.js'), 'scriptStart'), functionBlock(readSrcFile('04-desktop-shell.js'), 'withQuietProgress'),
    '({ PS_UTF8_OUTPUT_PREAMBLE, withQuietProgress })',
  ].join('\n');
  const { PS_UTF8_OUTPUT_PREAMBLE: pre, withQuietProgress } = vm.runInNewContext(code);
  assert.ok(pre.length > 40 && !/[\r\n]/.test(pre), '前导非空且是单行');
  assert.match(pre, /\[Text\.UTF8Encoding\]::new\(\$false\)/, '必须是无 BOM 的 UTF8Encoding($false)');
  assert.ok(!/\[Text\.Encoding\]::UTF8/.test(pre), '[Text.Encoding]::UTF8 带 BOM,会污染首行');
  assert.match(pre, /^try\{.*\}catch\{\};/, '设置失败要被 try/catch 吞掉(退回修前行为,不让脚本因此报错)');
  assert.match(pre, /\$OutputEncoding=\[Console\]::OutputEncoding;$/);
  assert.ok(!/ProgressPreference/.test(pre), '前导里不碰 ProgressPreference(S8 的 doesNotMatch 靠它判「豁免脚本没被前置语句」)');

  const out = withQuietProgress('Write-Output hi');
  assert.equal(out, pre + "$ProgressPreference='SilentlyContinue'; Write-Output hi", '前导 + 静音进度条同一行');
  const multi = withQuietProgress('Write-Output 1\nWrite-Output 2');
  assert.equal(multi.split('\n').length, 2, '不加换行:用户脚本的行号不漂');
  for (const exempt of ['param($x)\nWrite-Output $x', 'using namespace System\nWrite-Output 1', '#requires -Version 5\nWrite-Output 1',
    '<#\n.SYNOPSIS\n help\n#>\n[CmdletBinding()]\nparam($x)\nWrite-Output $x']) {
    assert.equal(withQuietProgress(exempt), exempt, '第一条语句必须是 param/using/#requires/[CmdletBinding] 的脚本一个字都不能动');
  }

  // shell_start:后台命令与 powershell_run 同一种跑法(临时脚本,开头结尾都由 withNativeExitCode 加);交互式的 -NoExit -Command 自己带前导。
  const shell = functionBlock(readSrcFile('11-native-tools.js'), 'shellStart');
  assert.match(shell, /ShellScriptHooks\.withNativeExitCode\(command, true\)/); assert.match(shell, /'-ExecutionPolicy', 'Bypass', '-File', scriptFile/);
  assert.ok(!/EncodedCommand', encoded/.test(shell), '后台命令不再走 -EncodedCommand:它会把警告写成 CLIXML,又装不下长命令');
  assert.match(shell, /launchArgs\.push\('-NoExit', '-Command', PS_UTF8_OUTPUT_PREAMBLE\)/, '交互式:-NoExit -Command 前导');
  assert.match(shell, /launchArgs\.push\('-NonInteractive'\)/, '管道输入绕过 PSReadLine,交给 ConsoleHost 执行');
  assert.ok(!/-NoExit['"],\s*['"]-EncodedCommand/.test(shell), '交互式不能用 -EncodedCommand(会往 stderr 写 CLIXML 进度对象)');
});

const havePowerShell = process.platform === 'win32' && (() => {
  try { return cp.spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { windowsHide: true, timeout: 30000 }).status === 0; } catch { return false; }
})();

// 普通脚本:首 token 不是 param / using,关键字只出现在函数体 / 字符串 / 注释里 → 必须带前导。
const E7_ORDINARY = [
  'function Read-It {\n  param($x)\n  Write-Output $x\n}\nRead-It hi',
  '"text\nparam($x)\nusing namespace System\n[CmdletBinding()]\n#requires -Version 5\ntext"',
  '@\'\nparam($x)\nusing namespace System\n[CmdletBinding()]\n#requires -Version 5\n\'@',
  '<#\nparam($x)\nusing namespace System\n[CmdletBinding()]\n#requires -Version 5\n#>\nWrite-Output hi',
  '# ordinary comment mentioning #Requires -Version 5\nWrite-Output hi',
  '<# help mentioning <# and param($x) #>\nWrite-Output hi',
  '<# help #>\n# param($x)\nfunction F {\n  [CmdletBinding()]\n  param($x)\n}\nF 1',
  '[Console]::WriteLine("hi")',
  '\uFEFF  \r\n# note\r\nfunction Read-It {\r\n param($x)\r\n}\r\nWrite-Output hi',
  // 首 token 为 [ 的类型表达式:属性串之后不是 param(,照常加前导(引号里的 ] 与 param( 不算)。
  '[int[]]$xs = 1, 2\nWrite-Output $xs.Count',
  "[string]'param(' + 'x]'",
  "[Console]::WriteLine('a]b') <# param($x) #>",
];
// 首 token 为 [:一串脚本属性与根 param 写在同一行(中间可有注释,引号里可有 ])。旧判据只认行首的 param( / [CmdletBinding,
// 会在前面加前导,PowerShell 报解析错(2026-12 复核实测 exit 1)。
const E7_SAME_LINE_PARAM = [
  '[OutputType([string])] param([string]$Name = "bound")\nWrite-Output ("BOUND:" + $Name)',
  '<# help #> [CmdletBinding()] Param($x)\nWrite-Output $x',
  '\uFEFF[OutputType([string])] <# c ] #> [CmdletBinding()]param($x)\nWrite-Output $x',
  "[Diagnostics.CodeAnalysis.SuppressMessageAttribute('PSAvoidUsingWriteHost', 'it''s]')] param($x)\nWrite-Output $x",
  '[Alias("a`"]")] [OutputType([string])] param($x)\nWrite-Output $x', // 双引号里的 `" 是转义,不结束字符串。
  "[OutputType('unclosed]) param($x)", // 引号没闭合:无法安全分类,不动。
];
// 首部语法(根 param / using / #requires / 脚本属性)或无法安全分类的首部 → 一个字都不动。
const E7_PROTECTED = [
  '\uFEFF \r\n# comment\r\nparam($x)\r\nWrite-Output $x',
  'Param ($x)\nWrite-Output $x',
  '<# outer <# not nested #>\n[CmdletBinding()]\nparam($x)\nWrite-Output $x',
  // 块注释不嵌套:第一个 #> 就结束,其后的 param 才是脚本的第一条语句(按嵌套算会在它前面加前导,脚本坏掉)。
  '<# a <# b #>\nparam($x)\n#>\nWrite-Output hi',
  '<# outer <# inner #Requires -Version 5 #> param($x) #>\nWrite-Output hi',
  '# comment\n#Requires -Version 5\nWrite-Output hi',
  '<# help #>\nusing namespace System\nWrite-Output hi',
  '[OutputType([string])]\nparam($x)\nWrite-Output $x',
  '[CustomScriptAttribute()]\nparam($x)\nWrite-Output $x',
  '[SomeAttribute()]\nfunction F {\nparam($x)\n}', // [ 起始的属性歧义沿用旧判据,不尝试完整解析。
  ...E7_SAME_LINE_PARAM,
  '<# unclosed\nparam($x)',
];

test('[E7] 只检查 PowerShell 首部:函数、字符串和注释中的关键字不豁免普通脚本;根 param / using / #requires 一字不动', () => {
  const { PS_UTF8_OUTPUT_PREAMBLE: pre, withQuietProgress } = loadQuietProgress();
  const head = pre + "$ProgressPreference='SilentlyContinue'; ";
  for (const input of E7_ORDINARY) {
    const output = withQuietProgress(input);
    assert.ok(output.includes(head), '普通脚本必须带 UTF-8 前导: ' + JSON.stringify(input));
    assert.equal(output.replace(head, ''), input, '除同一行前导外原文逐字不变');
    assert.equal(output.split('\n').length, input.split('\n').length, '用户报错行号不变');
    if (input.startsWith('\uFEFF')) {
      assert.ok(output.startsWith('\uFEFF' + head), '用户 BOM 留在最前(写盘时剥掉再统一加一个),不落在前导之后');
      assert.equal(output.split('\uFEFF').length, 2, 'BOM 只出现一次');
    } else {
      assert.ok(output.startsWith(head), '前导在第一行行首');
    }
  }
  for (const input of E7_PROTECTED) assert.equal(withQuietProgress(input), input, '前导语法或无法安全分类的首部保持原文: ' + JSON.stringify(input));
  // 同一行属性 + param 的几条必须是旧判据漏掉的(否则清单测不到新增的属性串扫描)。
  const oldLineStartRule = /^\s*(?:param\s*\(|using\s|#requires|\[CmdletBinding)/im;
  for (const input of E7_SAME_LINE_PARAM) assert.ok(!oldLineStartRule.test(input), '清单项应绕过旧行首判据: ' + JSON.stringify(input));
  assert.equal(withQuietProgress(''), '', '空脚本不加前导');
  assert.equal(withQuietProgress('<# only a comment #>\n# and a line'), '<# only a comment #>\n# and a line', '只有注释的脚本不加前导');
});

test('[E7b] PowerShell 自己的解析器当判据:有根 ParamBlock / using 的脚本一律不动,其余加了前导也不丢 param / using / #requires、不多出解析错误', { skip: havePowerShell ? false : '仅 Windows 且有 powershell.exe' }, () => {
  const { withQuietProgress } = loadQuietProgress();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-ps-header-'));
  try {
    // 文件读入时 BOM 被编码识别吃掉,ParseInput 收到的是去掉 BOM 的正文 —— 与 -File 落盘再读同口径。
    const strip = text => String(text).replace(/^\uFEFF/, '');
    const inputs = [...E7_ORDINARY, ...E7_PROTECTED];
    const cases = inputs.flatMap(input => [strip(input), strip(withQuietProgress(input))]);
    const data = path.join(dir, 'cases.json');
    fs.writeFileSync(data, JSON.stringify(cases), 'utf8');
    const script = path.join(dir, 'probe.ps1');
    fs.writeFileSync(script, '\uFEFF' + [
      "$ErrorActionPreference = 'Stop'",
      '$cases = [IO.File]::ReadAllText($args[0], [Text.Encoding]::UTF8) | ConvertFrom-Json',
      '$rows = @(foreach ($c in $cases) {',
      '  $tokens = $null; $errs = $null',
      '  $ast = [System.Management.Automation.Language.Parser]::ParseInput([string]$c, [ref]$tokens, [ref]$errs)',
      '  @{ param = [bool]$ast.ParamBlock; using = @($ast.UsingStatements).Count; requires = [bool]$ast.ScriptRequirements; errors = @($errs).Count }',
      '})',
      '[Console]::WriteLine((ConvertTo-Json -InputObject $rows -Compress))',
    ].join('\r\n'), 'utf8');
    const r = cp.spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, data], { windowsHide: true, timeout: 60000, encoding: 'utf8' });
    assert.equal(r.status, 0, 'PowerShell 解析探针: ' + (r.stderr || r.stdout));
    const rows = JSON.parse(String(r.stdout).trim());
    assert.equal(rows.length, cases.length);
    inputs.forEach((input, i) => {
      const before = rows[2 * i], after = rows[2 * i + 1];
      const label = JSON.stringify(input);
      if (before.param || before.using > 0) {
        assert.equal(withQuietProgress(input), input, 'PowerShell 认定有根 param / using 的脚本不能加前导: ' + label);
      }
      assert.equal(after.param, before.param, '根 ParamBlock 不因前导消失: ' + label);
      assert.equal(after.using, before.using, 'using 语句不因前导消失: ' + label);
      assert.equal(after.requires, before.requires, '#requires 不因前导消失: ' + label);
      assert.ok(after.errors <= before.errors, '前导不新增解析错误: ' + label + ' ' + JSON.stringify({ before, after }));
    });
    // 普通清单本身也得被 PowerShell 认成「没有根 param / using / #requires」,否则清单写错了。
    E7_ORDINARY.forEach((input, i) => {
      const before = rows[2 * i];
      assert.ok(!before.param && before.using === 0 && !before.requires, '普通清单里不应有真正的首部语法: ' + JSON.stringify(input));
    });
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 清理尽力而为 */ }
  }
});

test('[E5] 源头编码:powershell_run / script_run / shell_start 的中文输出与中文文件名不再变成 ?', { skip: havePowerShell ? false : '仅 Windows 且有 powershell.exe' }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-console-enc-'));
  process.env.WIN_CLAUDE_WORKBENCH_HOME = path.join(root, 'data');
  process.env.RUYI_HOME = path.join(root, 'data');
  const srv = require(path.resolve(__dirname, '../../ruyi-workbench/app/server.js'));
  const ws = path.join(root, 'ws');
  fs.mkdirSync(ws, { recursive: true });
  const fileName = '如意中文名-测试文件.txt';
  fs.writeFileSync(path.join(ws, fileName), 'x');
  const ctx = () => ({ config: { permissionMode: 'default' }, session: { id: 's', cwd: ws } });
  // 脚本自带中文字面量(UTF-8 + BOM 落盘,PS 按 UTF-8 读,输入侧没问题);输出走五条路:
  // Write-Output / Write-Host / 列目录(中文文件名)/ 原生 cmd(它按控制台代码页写)/ stderr。
  const script = [
    "Write-Output '中文输出'",
    "Write-Host '宿主输出'",
    'Get-ChildItem -Name',
    'cmd /c dir /b',
    "[Console]::Error.WriteLine('错误输出')",
  ].join('\n');
  const check = (label, out, err) => {
    const all = String(out) + '\n' + String(err);
    for (const want of ['中文输出', '宿主输出']) assert.ok(String(out).includes(want), `${label}: stdout 缺 ${want};got ${JSON.stringify(out)}`);
    assert.ok(String(err).includes('错误输出'), `${label}: stderr 缺 错误输出;got ${JSON.stringify(err)}`);
    const withName = String(out).split('\n').filter(l => l.includes(fileName)).length;
    assert.ok(withName >= 2, `${label}: Get-ChildItem 与 cmd dir 都应列出中文文件名(出现 ${withName} 次);got ${JSON.stringify(out)}`);
    assert.ok(!all.includes('?'), `${label}: 输出里不应有 ?(代码页有损编码的痕迹);got ${JSON.stringify(all)}`);
    assert.ok(!all.includes('�'), `${label}: 输出里不应有替换符;got ${JSON.stringify(all)}`);
  };
  try {
    const rp = await srv.toolCall('powershell_run', { command: script, cwd: ws }, ctx());
    assert.equal(rp.ok, true, 'powershell_run: ' + JSON.stringify(rp).slice(0, 400));
    check('powershell_run', rp.stdout, rp.stderr);

    const rs = await srv.toolCall('script_run', { language: 'powershell', code: script, cwd: ws }, ctx());
    assert.equal(rs.ok, true, 'script_run: ' + JSON.stringify(rs).slice(0, 400));
    check('script_run', rs.stdout, rs.stderr);

    // [E7] 函数内 param 不应豁免整个脚本:即使系统代码页碰巧支持中文,65001 断言仍能检测漏加前导。带 / 不带用户 BOM 各跑一遍。
    const nested = '\uFEFF<# ordinary help mentioning param($x) #>\nfunction Write-Chinese {\n param()\n Write-Output "函数中文"\n}\nWrite-Chinese\nWrite-Output ([Console]::OutputEncoding.CodePage)';
    for (const input of [nested, nested.slice(1)]) {
      for (const [tool, args] of [['powershell_run', { command: input }], ['script_run', { language: 'powershell', code: input }]]) {
        const result = await srv.toolCall(tool, { ...args, cwd: ws }, ctx());
        assert.equal(result.ok, true, tool + ' nested param: ' + JSON.stringify(result));
        assert.equal(result.stderr, '', 'BOM 不得变成额外的命令或错误: ' + tool);
        assert.match(result.stdout, /函数中文/);
        assert.match(result.stdout, /65001/, '函数内 param 的脚本也必须设 UTF-8');
      }
    }
    // 首部帮助、任意脚本属性与真正根 param 保持合法,验证默认参数确实绑定。
    // 第一条的帮助注释里有个 <#:块注释不嵌套,第一个 #> 就结束,其后的 " #>" 是行注释。
    const parameterized = '\uFEFF<# help <# not nested #> #>\n[OutputType([string])]\n[CmdletBinding()]\nparam([string]$Name = "bound-value")\nWrite-Output ("BOUND:" + $Name)';
    const afterFirstClose = '\uFEFF<# a <# b #>\nparam([string]$Name = "bound-value")\n#>\nWrite-Output ("BOUND:" + $Name)';
    // 属性与根 param 写在同一行:旧判据只看行首,修前会在前面加前导,PowerShell 报解析错(exit 1)。
    const sameLine = '\uFEFF<# help #> [OutputType([string])] param([string]$Name = "bound-value")\nWrite-Output ("BOUND:" + $Name)';
    for (const input of [parameterized, parameterized.slice(1), afterFirstClose, afterFirstClose.slice(1), sameLine, sameLine.slice(1)]) {
      for (const [tool, args] of [['powershell_run', { command: input }], ['script_run', { language: 'powershell', code: input }]]) {
        const bound = await srv.toolCall(tool, { ...args, cwd: ws }, ctx());
        assert.equal(bound.ok, true, '根参数块应保持可执行: ' + JSON.stringify(bound));
        assert.equal(bound.stderr, '', '根参数块不得有 BOM 或解析错误: ' + tool + ' ' + JSON.stringify(input));
        assert.match(bound.stdout, /BOUND:bound-value/);
      }
    }
    const typed = await srv.toolCall('powershell_run', { command: '[Console]::WriteLine("类型中文"); [Console]::WriteLine([Console]::OutputEncoding.CodePage)', cwd: ws }, ctx());
    assert.equal(typed.ok, true, '类型表达式应继续加前导: ' + JSON.stringify(typed));
    assert.match(typed.stdout, /类型中文/);
    assert.match(typed.stdout, /65001/);

    // shell_start 的后台命令:两条流合在一个 output 里。
    const st = await srv.toolCall('shell_start', { command: script, shellId: 'e5enc', cwd: ws }, ctx());
    assert.equal(st.ok, true, 'shell_start: ' + JSON.stringify(st).slice(0, 400));
    let poll;
    for (let i = 0; i < 100; i++) {
      poll = await srv.toolCall('shell_poll', { shellId: 'e5enc' }, ctx());
      if (poll.running === false) break;
      await new Promise(r => setTimeout(r, 300));
    }
    assert.equal(poll.running, false, 'shell_start 的后台命令应已结束: ' + JSON.stringify(poll).slice(0, 400));
    check('shell_start', poll.output, poll.output);

    // 交互式 shell(shell_start 不带 command → -NoExit -Command 前导,再读 stdin):输入侧中文已由 shellInputForPowerShell 转成 ASCII,
    // 这里验的是输出侧。stderr 与 stdout 合在 output 里,提示符里的路径是纯 ASCII。
    const si = await srv.toolCall('shell_start', { shellId: 'e5int', cwd: ws }, ctx());
    assert.equal(si.ok, true, 'shell_start(interactive): ' + JSON.stringify(si).slice(0, 400));
    const sent = await srv.toolCall('shell_send', { shellId: 'e5int', input: script }, ctx());
    assert.equal(sent.ok, true, 'shell_send: ' + JSON.stringify(sent).slice(0, 400));
    let seen = String(sent.output || '');
    for (let i = 0; i < 50 && !seen.includes('错误输出'); i++) {
      await new Promise(r => setTimeout(r, 300));
      const more = await srv.toolCall('shell_poll', { shellId: 'e5int', cursor: 0 }, ctx());
      seen = String(more.output || '');
    }
    check('shell_send(interactive)', seen, seen);
  } finally {
    try { await srv.toolCall('shell_kill', { shellId: 'e5int' }, ctx()); } catch { /* 已结束 */ }
    try { await srv.toolCall('shell_kill', { shellId: 'e5enc' }, ctx()); } catch { /* 已结束 */ }
    try { fs.rmSync(ws, { recursive: true, force: true }); } catch { /* 清理尽力而为 */ }
  }
});
