#!/usr/bin/env node
'use strict';
// Builds Ruyi.exe with pkg and gives it the icon of Ruyi instead of the Node.js hexagon.
//   node tools/build-ruyi-exe.cjs [--output dist/Ruyi.exe]
//   node tools/build-ruyi-exe.cjs --check-icon <program.exe> ...    exit 1 when one of them does not carry desktop/ruyi.ico
//
// pkg writes our program behind the end of the Node program and has no option for an icon. Changing the finished file
// would cut that part off, so the icon goes into a COPY of the Node program first, and pkg is told to start from the
// copy (PKG_NODE_PATH, an option of pkg-fetch). The cached original stays as it was downloaded and keeps its checksum.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGET = 'node24-win-x64';

function run(file, args, options = {}) {
  const result = spawnSync(file, args, { cwd: ROOT, windowsHide: true, encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(file)} failed (exit ${result.status}) ${result.stderr || ''}`.trim());
  return String(result.stdout || '').trim();
}

// Every picture of desktop/ruyi.ico stands in the program byte for byte (Windows keeps them as they are in the .ico).
// The two C# programs also carry the whole file for their windows; that copy does not count, Explorer never looks at it.
function carriesIcon(program) {
  const icon = fs.readFileSync(path.join(ROOT, 'desktop', 'ruyi.ico')), bytes = fs.readFileSync(program), whole = bytes.indexOf(icon);
  if (whole >= 0) bytes.fill(0, whole, whole + icon.length);
  return Array.from({ length: icon.readUInt16LE(4) }, (_, i) => icon.subarray(icon.readUInt32LE(18 + 16 * i), icon.readUInt32LE(18 + 16 * i) + icon.readUInt32LE(14 + 16 * i)))
    .every(picture => bytes.includes(picture));
}

async function main(args) {
  if (args[0] === '--check-icon') {
    const without = args.slice(1).filter(program => !carriesIcon(program));
    if (without.length || args.length < 2) throw new Error(`the icon of Ruyi is missing in: ${without.join(', ') || '(no program named)'}`);
    return console.log(`[Ruyi] The icon stands in ${args.slice(1).map(program => path.basename(program)).join(', ')}`);
  }
  const at = args.indexOf('--output'), output = path.resolve(ROOT, at >= 0 ? args[at + 1] : 'dist/Ruyi.exe');
  const pkg = path.dirname(require.resolve('@yao-pkg/pkg/package.json', { paths: [ROOT] }));
  const { need } = require(require.resolve('@yao-pkg/pkg-fetch', { paths: [pkg] }));
  const [nodeRange, platform, arch] = TARGET.split('-');
  const original = await need({ nodeRange, platform, arch });   // from the cache; downloaded and checked only when it is not there
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-exe-')), base = path.join(folder, 'node.exe');
  try {
    fs.copyFileSync(original, base);
    fs.chmodSync(base, 0o755);
    run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'set-exe-icon.ps1'), '-Exe', base, '-Icon', path.join(ROOT, 'desktop', 'ruyi.ico')]);
    const asNode = { env: { ...process.env, PKG_EXECPATH: 'PKG_INVOKE_NODEJS' } };   // pkg's Node program runs a packed program unless told so
    if (run(base, ['--version'], asNode) !== run(original, ['--version'], asNode)) throw new Error('the Node program with the new icon does not answer like the original');
    const bin = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).bin;
    fs.mkdirSync(path.dirname(output), { recursive: true });
    run(process.execPath, [path.join(pkg, typeof bin === 'string' ? bin : bin.pkg), '.', '--targets', TARGET, '--output', output], { stdio: 'inherit', env: { ...process.env, PKG_NODE_PATH: base } });
  } finally { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  if (!carriesIcon(output)) throw new Error('Ruyi.exe was built without the icon of Ruyi');
  console.log(`[Ruyi] Built: ${output}`);
}

if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(`[Ruyi] ${error.message || error}`); process.exitCode = 1; });
module.exports = { main, carriesIcon };
