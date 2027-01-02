// Only for one look at the runner; not for the program. What makes the start of the helper of 13bz slow there?
const cp = require('child_process'), path = require('path'), real = cp.spawn; let seen;
cp.spawn = (file, args, options) => { seen = { file, args, options }; return real(file, args, options); };
require('../lib/self-isolate-home');
const api = require('../lib/server-internals').loadServerInternals(['ComputerAwakeHooks'], { withEval: true });
const since = t => Math.round(performance.now() - t);
const child = api.ComputerAwakeHooks.startHelper(); child.kill();
const { file, args, options } = seen, script = Buffer.from(args.at(-1), 'base64').toString('utf16le'), small = options.env, full = { ...process.env };
const run = (name, text, env) => { const t = performance.now(), r = cp.spawnSync(file, [...args.slice(0, -1), Buffer.from(text, 'utf16le').toString('base64')], { encoding: 'utf8', windowsHide: true, env, cwd: options.cwd, input: '1\n0\n' });
  console.log(name.padEnd(34), String(since(t)).padStart(6), 'ms', r.status, String(r.stdout).replace(/\s+/g, ' ').trim().slice(0, 200)); };
const w = "$w=[Diagnostics.Stopwatch]::StartNew(); ", lap = name => `; [Console]::Out.WriteLine('${name} '+$w.ElapsedMilliseconds); `;
const timed = w + script.replace("$ErrorActionPreference = 'Stop'", "$ErrorActionPreference = 'Stop'" + lap('began')).replace("'@\n[RuyiAwake]::Run()", "'@" + lap('compiled') + '[RuyiAwake]::Run()' + lap('over'));
const own = timed.replace('Add-Type -Ign', 'Microsoft.PowerShell.Utility\\Add-Type -Ign'), imported = timed.replace('Add-Type -Ign', 'Import-Module Microsoft.PowerShell.Utility' + lap('imported') + 'Add-Type -Ign');
if (timed === own || !timed.includes('compiled')) throw Error('the script has another form');
const without = (...names) => Object.fromEntries(Object.entries(full).filter(([k]) => !names.some(n => n.toLowerCase() === k.toLowerCase())));
console.log(JSON.stringify(small)); console.log('full PSModulePath', full.PSModulePath);
for (let i = 0; i < 2; i++) {
  run('as it is', timed, small); run('full environment', timed, full); run('module named', own, small); run('module imported first', imported, small);
  run('small, PSModulePath of the parent', timed, { ...small, PSModulePath: full.PSModulePath || '' }); run('small, no PSModulePath', timed, Object.fromEntries(Object.entries(small).filter(([k]) => k !== 'PSModulePath')));
  run('full, own modules only', timed, { ...without('PSModulePath'), PSModulePath: small.PSModulePath });
  run('small and PATH', timed, { ...small, PATH: full.PATH || full.Path }); run('small and the program folders', timed, { ...small, ProgramFiles: full.ProgramFiles, ProgramData: full.ProgramData, 'ProgramFiles(x86)': full['ProgramFiles(x86)'], ComSpec: full.ComSpec, PROCESSOR_ARCHITECTURE: full.PROCESSOR_ARCHITECTURE });
  run('only a number, small', '1', small); run('only a number, full', '1', full); run('a cmdlet of Utility, small', "Get-Random -Maximum 1", small); run('a cmdlet of Management, small', "(Get-Location).Path.Length", small);
}
