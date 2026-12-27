'use strict';
// 165 points 78 and 79: a command in the background is run the way powershell_run runs it, and an open shell is no idle one while a program works in it.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-shell-warnings-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['shellStart', 'shellPoll', 'shellSend', 'shellSessions', 'killAllShellSessions', 'shellIdleReaper', 'ShellScriptHooks']);
const skip = process.platform !== 'win32', sleep = ms => new Promise(done => setTimeout(done, ms)), node = `& '${process.execPath}'`;
const until = async look => { for (const end = Date.now() + 40000; !look() && Date.now() < end;) await sleep(50); return look(); };
after(() => app.killAllShellSessions());
async function run(command) {
  const started = await app.shellStart({ command, cwd: root }, {}, {}); assert.equal(started.ok, true, JSON.stringify(started));
  const row = app.shellSessions.get(started.shellId); assert.ok(await until(() => !row.running), command); return { code: row.exitCode, said: row.buf };
}

test('78: a warning on the error stream does not end a command that writes its log with 2>&1', { skip }, async () => {
  const log = path.join(root, 'log.txt'), done = await run(`${node} -e "console.error('one warning'); setTimeout(() => console.log('trained'), 300)" 2>&1 | Out-File -Encoding utf8 '${log}'; Write-Output 'after it'`);
  assert.match(fs.readFileSync(log, 'utf8'), /trained/); assert.match(done.said, /after it/); assert.equal(done.code, 0);
});
test('78: what failed says so: its own code, a command that does not exist, an error that ends the script; a robocopy that copied is no failure', { skip }, async () => {
  assert.equal((await run(`${node} -e "process.exit(7)"`)).code, 7);
  const missing = await run('no-such-program-here --x'); assert.equal(missing.code, 1); assert.match(missing.said, /no-such-program-here/);
  const thrown = await run("throw 'broken on purpose 中文'"); assert.equal(thrown.code, 1); assert.match(thrown.said, /broken on purpose 中文/);
  fs.mkdirSync(path.join(root, 'from')); fs.writeFileSync(path.join(root, 'from', 'a.txt'), 'a');
  assert.equal((await run(`robocopy '${path.join(root, 'from')}' '${path.join(root, 'to')}' /njh /njs`)).code, 0); assert.ok(fs.existsSync(path.join(root, 'to', 'a.txt')));
  assert.match((await run("Write-Output '" + 'x'.repeat(13000) + "'")).said, /x{100}/, 'a long command needs no file of its own any more');
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter(name => name.startsWith(`ruyi-ps-${process.pid}-`)), [], 'no script is left behind');
});
test('78: a step that fails ends the command, and it is not called succeeded', { skip }, async () => {
  const gone = path.join(root, 'not-there'), mine = path.join(root, 'mine.txt'); fs.writeFileSync(mine, 'x');
  const copy = await run(`Copy-Item '${gone}\\a.txt' '${root}\\b.txt'`); assert.equal(copy.code, 1); assert.match(copy.said, /not-there/);
  const more = await run(`Copy-Item '${gone}\\a.txt' '${root}\\b.txt'; 'backup done'`); assert.equal(more.code, 1); assert.doesNotMatch(more.said, /backup done/);
  assert.equal((await run(`# $ErrorActionPreference = 'Stop' is not needed\nCopy-Item '${gone}\\a.txt' '${root}\\b.txt'; 'backup done'`)).code, 1, 'a remark is no choice');
  assert.equal((await run(`Set-Location '${gone}'; Remove-Item mine.txt`)).code, 1); assert.ok(fs.existsSync(mine), 'nothing is deleted in the wrong folder');
  assert.equal((await run(`${node} -e "console.error('careful')" 2>&1; ${node} -e "process.exit(3)"`)).code, 3, 'a program that warns goes on, and the last one has its say');
  const own = await run(`Remove-Item '${gone}' -ErrorAction SilentlyContinue; 'went on'`); assert.equal(own.code, 0); assert.match(own.said, /went on/);
  const chosen = await run(`$ErrorActionPreference = 'SilentlyContinue'; Remove-Item '${gone}'; 'went on'`); assert.equal(chosen.code, 0, 'who says what happens after an error is listened to'); assert.match(chosen.said, /went on/);
});
test('79: a program that works in an open shell is not ended after half an hour in which nobody asked for it; a shell at its prompt is', { skip }, async () => {
  const old = Date.now() - 31 * 60000, open = async () => { const { shellId } = await app.shellStart({ cwd: root }, {}, {}); await app.shellSend({ shellId, input: 'Write-Output ready' }, {}); return shellId; };
  const works = await open(), rests = await open(); await app.shellSend({ shellId: works, input: `${node} -e "setTimeout(() => {}, 60000)"`, timeoutMs: 1500 }, {});
  assert.ok(await until(() => /PS [^\r\n]*> ?$/.test(app.shellSessions.get(rests).buf)));
  for (const id of [works, rests]) app.shellSessions.get(id).lastUsedAt = old;
  app.shellIdleReaper._onTimeout();
  assert.deepEqual([works, rests].map(id => app.shellSessions.has(id)), [true, false]);
});

test('background wrapper handles declarations and checks native status after output', () => {
  const wrap = text => app.ShellScriptHooks.withNativeExitCode(text, true);
  const header = 'param()\nSet-Location nowhere';
  assert.ok(wrap(header).startsWith(header)); assert.match(wrap(header), /LASTEXITCODE/);
  assert.match(app.ShellScriptHooks.backgroundHeader(header), /ErrorAction.*Stop/);
  assert.match(wrap('cmd /c exit 7; Write-Output ok'), /if\(-not \$\? -or \$global:LASTEXITCODE\)/);
});
test('only a leading preference can override the background default', () => {
  const wrap = text => app.ShellScriptHooks.withNativeExitCode(text, true);
  const choice = "$ErrorActionPreference = 'SilentlyContinue'", stop = /\$PSDefaultParameterValues\['\*:ErrorAction'\]='Stop'/;
  for (const tail of [choice, '& { ' + choice + ' }', '<#\n' + choice + '\n#>']) assert.match(wrap('Set-Location missing;\n' + tail), stop);
  assert.doesNotMatch(wrap('# settings\n' + choice), stop);
});
test('background status scanner follows the pipeline of an assignment', () => {
  const script = app.ShellScriptHooks.withNativeExitCode('$output = cmd /c exit 7; Write-Output done', true);
  assert.match(script, /AssignmentStatementAst\].*?\.Right\b.*?\.PipelineElements/);
});
test('declarations allow an explicit first error preference but no later or nested override', { skip }, async () => {
  const choice = "$ErrorActionPreference = 'SilentlyContinue'", lookup = 'Get-Variable -Name MissingOptionalSetting173219';
  for (const header of ['param()', "using namespace System\n[CmdletBinding()] param([string]$value = ')')", '#requires -Version 5.1']) {
    const result = await run(header + '\n# settings\n' + choice + '\n' + lookup + "; 'used default'");
    assert.equal(result.code, 0, result.said);
    assert.match(result.said, /used default/);
  }
  for (const body of ['& { ' + choice + ' }; ' + lookup, lookup + '; ' + choice]) {
    assert.equal((await run('param()\n' + body + "; 'continued'")).code, 1);
  }
});
test('background failure survives declarations and trailing output', { skip }, async () => {
  const gone = path.join(root, 'absent');
  for (const header of ['param()', 'using namespace System\n[CmdletBinding()] param([int]$size = 1)', '#requires -Version 5.1']) {
    const r = await run(header + "\nSet-Location '" + gone + "'\n'continued'");
    assert.equal(r.code, 1); assert.doesNotMatch(r.said, /continued/);
  }
  assert.equal((await run('param()\ncmd /c exit 7; Write-Output ok')).code, 7);
  assert.equal((await run('cmd /c exit 6; Write-Output ok')).code, 6);
  const nested = await run("Set-Location '" + gone + "'; Write-Output continued; & { $ErrorActionPreference = 'Continue' }");
  assert.equal(nested.code, 1); assert.doesNotMatch(nested.said, /continued/);
  assert.equal((await run('$output = cmd /c exit 7; Write-Output done')).code, 7);
  assert.equal((await run('$output = cmd /c exit 7; if ($LASTEXITCODE -eq 7) { "handled" }')).code, 0);
  assert.equal((await run('cmd /c exit 6; Write-Output $LASTEXITCODE')).code, 6);
  assert.equal((await run('cmd /c exit 6; if ($LASTEXITCODE -eq 6) { "handled" }; Write-Output ok')).code, 0);
  assert.equal((await run('cmd /c exit 6; if (!$?) { "handled" }')).code, 0);
  assert.equal((await run('cmd /c exit 6; exit 0')).code, 0);
  const src = path.join(root, 'source'); fs.mkdirSync(src); fs.writeFileSync(path.join(src, 'a.txt'), 'a');
  assert.equal((await run('robocopy source target /NJH /NJS; Write-Output ok')).code, 0);
  assert.equal((await run('$output = robocopy source copy /NJH /NJS; Write-Output done')).code, 0);
});
