'use strict';
// keyboard_send_keys while an input method (Microsoft Pinyin and others) writes Chinese: SendKeys hands its letters to it, and
// "dir c.txt" arrived as 敌人从。 (seen on a real desktop, 2026-12-26). The script switches it to plain letters and back.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { constBlock, functionBlock } = require('../lib/source-slice.js');

const source = fs.readFileSync(path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'src', '12-tool-dispatch.js'), 'utf8');
const { sendKeysTypesText, buildSendKeysScript } = new Function('psSingleQuoted',
  `${constBlock(source, 'SEND_KEYS_BACK_MS')}\n${functionBlock(source, 'sendKeysTypesText')}\n${functionBlock(source, 'buildSendKeysScript')}\nreturn { sendKeysTypesText, buildSendKeysScript };`)(
  text => String(text).replace(/'/g, "''"));

test('only keys that write something ask for the input method', () => {
  for (const keys of ['^c', '%{F4}', '{ENTER}', '{TAB 3}', '^a{DEL}', '+{TAB}', '^(ec)', '~', '^+{ESC}']) assert.equal(sendKeysTypesText(keys), false, keys);
  for (const keys of ['abc', '^aabc', '{+}', '{x 5}', 'dir{ENTER}', '{(}', '1', '按']) assert.equal(sendKeysTypesText(keys), true, keys);
  assert.equal(buildSendKeysScript('^c', 200), "$wshell = New-Object -ComObject wscript.shell; Start-Sleep -Milliseconds 200; $wshell.SendKeys('^c')");
});

test('text: the input method is asked after the wait, and gets its state back whatever happens', () => {
  const script = buildSendKeysScript("it's", 300);
  const order = ['Add-Type', 'Start-Sleep -Milliseconds 300', '$ask 5 0', '$ask 1 0', '$ask 2 0', "try { $wshell.SendKeys('it''s') } finally", 'Start-Sleep -Milliseconds 170', 'while ($quick -lt 8', '$ask 6 $open 8000 0', '$ask 2 $mode 8000 0', 'The window stays busy'].map(part => script.indexOf(part));
  assert.ok(order.every((at, n) => at > (n ? order[n - 1] : -1)), JSON.stringify(order));
  assert.doesNotMatch(script, /UIntPtr/, 'Windows PowerShell 5.1 cannot make a UIntPtr of a number');
});

test('"stop" that is said during the wait: no key is sent', { skip: process.platform !== 'win32' }, () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ruyi-keys-it's-")), file = path.join(folder, 'hands-stopped.json');
  // No real key: the object that would send them says so instead.
  const run = keys => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', buildSendKeysScript(keys, 0, file)
    .replace('New-Object -ComObject wscript.shell', "New-Object psobject | Add-Member ScriptMethod SendKeys { param($one) 'sent ' + $one } -PassThru").replace(/Get-Item 'HKCU:[^']*'/, "Get-Item 'HKCU:\\none'")], { encoding: 'utf8', windowsHide: true }).stdout.trim();
  try {
    assert.equal(run('^c'), 'sent ^c'); fs.writeFileSync(file, '{}');
    for (const keys of ['^c', 'abc']) assert.equal(run(keys), 'RUYI-STOPPED', keys);
  } finally { fs.rmSync(folder, { recursive: true, force: true }); }
});

test('Windows PowerShell reads the script and knows the functions it names', { skip: process.platform !== 'win32' }, () => {
  const script = buildSendKeysScript('abc', 0);
  const definition = /Add-Type [^}]*?-MemberDefinition '[^']*'/.exec(script)[0];
  // Nothing is sent: the script is only parsed, and the input method of no window is asked.
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
    '$errors = $null',
    `[void][System.Management.Automation.Language.Parser]::ParseInput('${script.replace(/'/g, "''")}', [ref]$null, [ref]$errors)`,
    `$ime = ${definition}`,
    '$mode = [IntPtr]::Zero',
    '"errors $($errors.Count) answer $($ime::SendMessageTimeout([IntPtr]::Zero, 0x283, [IntPtr]1, [IntPtr]::Zero, 2, 200, [ref]$mode)) mode $($mode.ToInt64() -band 0x409)"',
  ].join('; ')], { encoding: 'utf8', windowsHide: true });
  assert.equal(run.stdout.trim(), 'errors 0 answer 0 mode 0', run.stderr);
});
