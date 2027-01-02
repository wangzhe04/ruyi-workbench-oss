// Only for one look at the runner; not for the program. How long do the steps of the helper of 13bz take there, and does it end early?
const cp = require('child_process'), real = cp.spawn;
cp.spawn = (file, args, options) => real(file, args, options && Array.isArray(options.stdio) && options.stdio[2] === 'ignore' ? { ...options, stdio: [...options.stdio.slice(0, 2), 'pipe'] } : options);
require('../lib/self-isolate-home');
const api = require('../lib/server-internals').loadServerInternals(['ComputerAwakeHooks'], { withEval: true });
const wait = ms => new Promise(go => setTimeout(go, ms)), since = t => Math.round(performance.now() - t);
const ps = (name, script) => { const t = performance.now(), r = cp.spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }); console.log(name, since(t), 'ms', r.status, String(r.stdout).trim().slice(0, 300)); };
async function one(name) {
  const t = performance.now(), child = api.ComputerAwakeHooks.startHelper(), got = []; let text = '', err = '', code;
  child.stdout.setEncoding('utf8').on('data', part => { text += part; for (let at; (at = text.indexOf('\n')) >= 0; text = text.slice(at + 1)) got.push([text.slice(0, at).trim(), since(t)]); });
  child.stderr.setEncoding('utf8').on('data', part => { err += part; }); child.stdin.on('error', e => { err += ' stdin ' + e.code; });
  const over = new Promise(go => child.once('exit', c => { code = [c, since(t)]; go(); }));
  for (const line of ['1', '1', '0', '1']) child.stdin.write(line + '\n');
  while (got.length < 4 && !code && since(t) < 240000) await wait(20);
  child.stdin.end(); await Promise.race([over, wait(30000)]); console.log(name, JSON.stringify({ got, code, err: err.slice(0, 800) })); if (!code) child.kill();
}
(async () => {
  ps('plain', '1'); ps('plain again', '1');
  ps('inside', "$w=[Diagnostics.Stopwatch]::StartNew(); $null=Get-Command Add-Type; 'found '+$w.ElapsedMilliseconds; $w.Restart(); Add-Type -TypeDefinition 'public static class A1 { public static int B = 1; }'; 'compiled '+$w.ElapsedMilliseconds; $w.Restart(); Add-Type -TypeDefinition 'public static class A2 { public static int B = 1; }'; 'again '+$w.ElapsedMilliseconds; $w.Restart(); $null = Add-Type -AssemblyName System.Windows.Forms -PassThru; 'forms '+$w.ElapsedMilliseconds");
  for (let i = 0; i < 4; i++) await one('alone ' + i);
  const burn = Array.from({ length: 4 }, () => real(process.execPath, ['-e', 'for(;;){}'], { stdio: 'ignore' }));
  try { for (let i = 0; i < 6; i++) await one('busy ' + i); } finally { for (const b of burn) b.kill(); }
  process.exit(0);
})();
