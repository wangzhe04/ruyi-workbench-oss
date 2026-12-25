'use strict';
// Every tracked or new source file that the packager copies must be in the staged package with the same bytes.
//   node check-package-sources.js <repo root> <stage folder>
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const [root, stage] = process.argv.slice(2).map(p => path.resolve(p));
const full = fs.existsSync(path.join(stage, 'mcp/ai-computer-control'));
const list = cp.execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).split('\0').filter(Boolean);
const target = file => {
  let m = /^ruyi-workbench\/((?:app|resources|config|docs|components)\/.+|package\.json|README-START-HERE\.txt|Motion-Studio\.cmd|tools\/(?:motion-studio|external-bot-gateway)\.js|runtime\/node\/.+|semantic-runtime\/gemma2-(?:provider|profile-validation|resident-homes)\.cjs)$/.exec(file);
  if (m) return m[1];
  if ((m = /^ruyi-workbench\/(converter\/.+|Convert-Encrypted-Data\.cmd)$/.exec(file))) return m[1];   // 3.2
  if (/^(LICENSE|THIRD-PARTY-NOTICES\.md|SECURITY\.md|SUPPORT\.md)$/.test(file)) return file;
  if (full && (m = /^(mcp\/ai-computer-control\/.+)$/.exec(file)) && !/\/(build|build_offline|dist)\//.test(file)) return m[1];
  return null;
};
// Parts of ruyi-workbench/ that are used to build and are not meant to be in the package. Anything else that is new must be
// added to the packager (tools/package-offline.ps1) and, if Ruyi.exe needs it, to pkg.assets in package.json.
const buildOnly = /^ruyi-workbench\/(?:desktop|tools|semantic-runtime)\/|^ruyi-workbench\/(?:README\.md|package-lock\.json|Start-Workbench\.cmd|RuyiTower-Private\.cmd)$/;
let checked = 0; const bad = [];
for (const file of list) {
  const to = target(file), from = path.join(root, file);
  if (!to && file.startsWith('ruyi-workbench/') && !buildOnly.test(file)) bad.push('not covered by the packager: ' + file);
  if (!to || !fs.existsSync(from)) continue;
  checked++;
  const packed = path.join(stage, to);
  if (!fs.existsSync(packed)) bad.push('missing ' + to);
  else if (!fs.readFileSync(from).equals(fs.readFileSync(packed))) bad.push('differs ' + to);
}
console.log(`package sources: ${checked} files compared, ${bad.length} wrong`);
for (const row of bad.slice(0, 30)) console.log('  ' + row);
process.exit(bad.length ? 1 : 0);
