'use strict';
// The Full package takes the desktop component from an earlier package and puts the present program into it. The list of files that the installer checks
// then has to name the present files: one that the program no longer has must not stay in it, or every installation says "a file is missing".
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { spawnSync } = require('node:child_process');
const SCRIPT = path.join(__dirname, '../../ruyi-workbench/tools/package-offline.ps1'), PROGRAM = 'python_embed/Lib/site-packages/ai_computer_control/';

test('the list of the component names what is in the package, and nothing that the program no longer has', { skip: process.platform !== 'win32' && 'the packaging script runs in Windows PowerShell' }, () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-list-'))), component = path.join(root, 'component'), source = path.join(root, 'source');
  const put = (at, text) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text); };
  try {
    for (const name of ['install.py', 'install.bat', 'mcp_config_template.json', 'requirements_offline.txt', 'python_embed/python312.zip']) put(path.join(component, name), name);
    for (const at of [source, path.join(component, PROGRAM)]) { put(path.join(at, 'server.py'), 'new server'); put(path.join(at, 'utils/screens.py'), 'screens'); }
    const old = name => ({ path: name, bytes: 1, sha256: 'of the earlier package' });
    put(path.join(component, 'offline-manifest.json'), JSON.stringify({ schema: 1, name: 'x', pythonVersion: '3.12', files: ['install.py', 'python_embed/python312.zip', PROGRAM + 'server.py', PROGRAM + 'utils/geometry.py', PROGRAM + '__pycache__/server.cpython-312.pyc'].map(old) }));
    put(path.join(root, 'run.ps1'), '\ufeff' + `param($Script, $Component, $Source)
$ErrorActionPreference = 'Stop'
$tree = [System.Management.Automation.Language.Parser]::ParseFile($Script, [ref]$null, [ref]$null)
foreach ($name in 'Get-Sha256Hex', 'Write-AccReleaseManifest') { Invoke-Expression ($tree.Find({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq $name }, $true).Extent.Text) }
Write-AccReleaseManifest $Component $Source
`);
    const ran = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'run.ps1'), SCRIPT, component, source], { encoding: 'utf8', timeout: 60000, windowsHide: true });
    assert.equal(ran.status, 0, ran.stderr);
    const list = JSON.parse(fs.readFileSync(path.join(component, 'offline-manifest.json'), 'utf8')), at = new Map(list.files.map(file => [file.path, file]));
    assert.deepEqual([...at.keys()].sort(), ['install.bat', 'install.py', 'mcp_config_template.json', 'python_embed/python312.zip', 'requirements_offline.txt', PROGRAM + 'server.py', PROGRAM + 'utils/screens.py'].sort());
    assert.equal(list.fileCount, at.size);
    assert.equal(at.get('python_embed/python312.zip').sha256, 'of the earlier package', 'what is not the program keeps its entry');
    assert.equal(at.get(PROGRAM + 'server.py').bytes, 'new server'.length);
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});
