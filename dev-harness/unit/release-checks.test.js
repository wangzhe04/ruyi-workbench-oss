'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const { releaseEnvironment, packageAndCheck } = require('../lib/release-checks');
const { sliceBlock } = require('../lib/source-slice');
const { RELEASE_DOCUMENTS } = require('../lib/release-documents');

test('release child paths cannot inherit another installation, CLI home or injected test server', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-release-env-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inherited = { ...process.env, RUYI_HOME: 'external-data', KIMI_CODE_HOME: 'external-kimi', WCW_DATA_DIR: 'external-acc',
    CLAUDE_CONFIG_DIR: 'external-claude', RUYI_TOOLBOX_HOME: 'external-toolbox', ruyi_toolbox_home: 'external-alias', WCW_CLAUDE_PROJECTS_DIR: 'external-projects',
    HOMEDRIVE: 'Z:', HOMEPATH: '\\external-home', NODE_OPTIONS: '--require=external.js', RUYI_TEST_SERVER_JS: 'external-server.js', node_options: 'another-injection' };
  const env = releaseEnvironment(path.join(root, 'home'), path.join(root, 'data'), inherited);
  const result = cp.execFileSync(process.execPath, ['-e', 'console.log(JSON.stringify(process.env))'], { env, windowsHide: true, encoding: 'utf8' });
  const actual = JSON.parse(result);
  for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA', 'KIMI_CODE_HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'RUYI_TOOLBOX_HOME', 'WCW_CLAUDE_PROJECTS_DIR', 'WCW_DATA_DIR', 'ACC_INSTALL_DIR', 'TEMP', 'TMP']) {
    assert.ok(path.resolve(actual[key]).startsWith(root + path.sep), key);
  }
  assert.equal(actual.HOMEDRIVE + actual.HOMEPATH, env.HOME, 'Windows home variables agree with the isolated home');
  for (const key of ['NODE_OPTIONS', 'node_options', 'RUYI_TEST_SERVER_JS', 'PYTHONHOME', 'PYTHONPATH']) assert.equal(actual[key], undefined, key);
  assert.equal(inherited.RUYI_HOME, 'external-data', 'parent environment is unchanged');
});

// 发布文档(3.1 补漏,移植自 3.0-preview 打包草稿):package-offline.ps1 把仓库根的 Apache-2.0 LICENSE、THIRD-PARTY-NOTICES.md、
// SECURITY.md、SUPPORT.md 放进 Slim 与 Full 的包根(修前一份都不发)。清单由 acc-offline-installer.static.e2e.js 钉在
// lib/release-documents.js 上;实际 ZIP 里有没有由 release-dryrun A1 与 release-package-acceptance 验(都要真打包,不在快通道)。
const REPO = path.resolve(__dirname, '../..');
const releaseDocumentsBlock = () => sliceBlock(fs.readFileSync(path.join(REPO, 'ruyi-workbench/tools/package-offline.ps1'), 'utf8'), '# Release documents', '# M4 inventory');

test('release documents: every one exists at the repo root and the packager block is sliceable', () => {
  const block = releaseDocumentsBlock();
  assert.ok(block.length > 100 && block.includes('$releaseDocument'), 'slice contains the actual production packaging statements');
  for (const name of RELEASE_DOCUMENTS) {
    const file = path.join(REPO, name);
    assert.ok(fs.statSync(file).isFile() && fs.statSync(file).size > 0, 'repo-root release document present: ' + name);
  }
  assert.match(fs.readFileSync(path.join(REPO, 'LICENSE'), 'utf8'), /Apache License\s+Version 2\.0/, 'the shipped license is the project Apache-2.0 text');
});

// 包根只有这四份文档(仓库里的 CONTRIBUTING.md 等不随包发):它们里面的相对链接只能指向彼此,其余要写成完整网址,
// 否则用户解压后点开就是断链(复核发现 SUPPORT.md 曾两处链到 ./CONTRIBUTING.md)。
test('release documents: relative links only point at documents shipped beside them', () => {
  const shipped = new Set(RELEASE_DOCUMENTS.map(name => name.toLowerCase()));
  const broken = [];
  for (const name of RELEASE_DOCUMENTS) {
    const text = fs.readFileSync(path.join(REPO, name), 'utf8');
    const targets = [
      ...[...text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^)]*)?\)/g)].map(m => m[1]), // [text](target "title")
      ...[...text.matchAll(/^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/gm)].map(m => m[1]),  // [ref]: target
      ...[...text.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]),     // <a href> / <img src>
    ];
    for (const target of targets) {
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) continue; // 完整网址 / mailto / 页内锚点
      const file = decodeURIComponent(target.split(/[?#]/)[0]).replace(/^\.\//, '');
      if (!shipped.has(file.toLowerCase())) broken.push(name + ' -> ' + target);
    }
  }
  assert.deepEqual(broken, [], 'links that would be broken in the extracted Slim / Full package');
});

test('release documents: the real packaging block stages each byte-for-byte and fails naming a missing one', { skip: process.platform === 'win32' ? false : 'package-offline.ps1 runs on Windows only' }, t => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-package-docs-'));
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }));
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const script = path.join(scratch, 'stage-release-documents.ps1');
  // Only the two variables the slice needs: $repoRoot (document source) and $stage (package root); preferences as in production.
  fs.writeFileSync(script, '\uFEFF' + ['$ErrorActionPreference = "Stop"', '$ProgressPreference = "SilentlyContinue"',
    '$repoRoot = $env:RUYI_TEST_REPO_ROOT', '$stage = $env:RUYI_TEST_PACKAGE_STAGE', releaseDocumentsBlock()].join('\r\n'), 'utf8');
  const stageDocuments = (repoRoot, stage) => cp.spawnSync(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
    env: { ...process.env, RUYI_TEST_REPO_ROOT: repoRoot, RUYI_TEST_PACKAGE_STAGE: stage }, encoding: 'utf8', timeout: 60000, windowsHide: true,
  });
  const makeRepo = label => {
    const repoRoot = path.join(scratch, 'repo-' + label);
    fs.mkdirSync(repoRoot);
    // Synthetic content with CJK text and CRLF: a byte comparison catches any re-encoding or newline rewrite.
    for (const name of RELEASE_DOCUMENTS) fs.writeFileSync(path.join(repoRoot, name), `fixture ${name} ${label} 中文 ✓\r\n`, 'utf8');
    return repoRoot;
  };

  const repoRoot = makeRepo('ok'), stage = path.join(scratch, 'stage-ok');
  fs.mkdirSync(stage);
  const ran = stageDocuments(repoRoot, stage);
  assert.ifError(ran.error);
  assert.equal(ran.status, 0, 'packaging block succeeds: ' + ran.stdout + ran.stderr);
  assert.deepEqual(fs.readdirSync(stage).sort(), [...RELEASE_DOCUMENTS].sort(), 'exactly the release documents are staged at the package root');
  for (const name of RELEASE_DOCUMENTS) {
    assert.ok(fs.readFileSync(path.join(stage, name)).equals(fs.readFileSync(path.join(repoRoot, name))), name + ' is staged byte-for-byte from the repo root');
  }

  for (const missing of RELEASE_DOCUMENTS) {
    const label = 'missing-' + missing.replace(/\W/g, '_'), partial = makeRepo(label), partialStage = path.join(scratch, 'stage-' + label);
    fs.mkdirSync(partialStage);
    fs.unlinkSync(path.join(partial, missing));
    const failed = stageDocuments(partial, partialStage);
    assert.ifError(failed.error);
    assert.notEqual(failed.status, 0, 'missing ' + missing + ' must stop packaging');
    assert.match(failed.stdout + failed.stderr, /Required release document is missing/, 'the failure says a release document is missing');
    assert.ok((failed.stdout + failed.stderr).includes(missing), 'the failure names ' + missing);
  }
});

// A preview has Start-Preview.cmd (a data folder of its own) and two lines at the top of its start file; no other package has either.
test('preview launcher: staged for a version that says -preview.N and for no other', { skip: process.platform === 'win32' ? false : 'package-offline.ps1 runs on Windows only' }, t => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-preview-start-')), WORKBENCH = path.join(REPO, 'ruyi-workbench');
  t.after(() => fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }));
  const block = sliceBlock(fs.readFileSync(path.join(WORKBENCH, 'tools/package-offline.ps1'), 'utf8'), '# A preview can stand beside', '# End of the preview launcher.');
  assert.ok(block.includes('Start-Preview.cmd'), 'slice contains the actual production packaging statements');
  const script = path.join(scratch, 'stage-preview.ps1'), usual = fs.readFileSync(path.join(WORKBENCH, 'README-START-HERE.txt'));
  fs.writeFileSync(script, '\uFEFF' + ['$ErrorActionPreference = "Stop"', '$root = $env:RUYI_TEST_WORKBENCH', '$stage = $env:RUYI_TEST_PACKAGE_STAGE', block].join('\r\n'), 'utf8');
  const launcher = fs.readFileSync(path.join(WORKBENCH, 'tools/preview/Start-Preview.cmd'));
  for (const [version, preview] of [['4.0.0-preview.1', true], ['4.1.0-preview.12', true], ['4.0.0', false], ['4.0.0-rc.1', false], ['4.0.1', false]]) {
    const root = path.join(scratch, version + ' 工作台'), stage = path.join(scratch, version + ' 包');
    for (const dir of [path.join(root, 'tools/preview'), stage]) fs.mkdirSync(dir, { recursive: true });
    for (const name of ['Start-Preview.cmd', 'START-HERE-PREVIEW.txt']) fs.copyFileSync(path.join(WORKBENCH, 'tools/preview', name), path.join(root, 'tools/preview', name));   // not cpSync: Node writes a Chinese name wrongly there
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ version })); fs.writeFileSync(path.join(stage, 'README-START-HERE.txt'), usual);
    const ran = cp.spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { env: { ...process.env, RUYI_TEST_WORKBENCH: root, RUYI_TEST_PACKAGE_STAGE: stage }, encoding: 'utf8', timeout: 60000, windowsHide: true });
    assert.ifError(ran.error); assert.equal(ran.status, 0, version + ': ' + ran.stdout + ran.stderr);
    const start = fs.readFileSync(path.join(stage, 'README-START-HERE.txt'));
    assert.deepEqual(fs.readdirSync(stage).sort(), preview ? ['README-START-HERE.txt', 'Start-Preview.cmd'] : ['README-START-HERE.txt'], version);
    if (!preview) { assert.ok(start.equals(usual), version + ': the start file is the usual one'); continue; }
    assert.ok(fs.readFileSync(path.join(stage, 'Start-Preview.cmd')).equals(launcher), 'byte for byte');
    assert.ok(start.subarray(-usual.length).equals(usual), 'the usual start file follows unchanged');
    const first = start.toString('utf8').split('\n').slice(0, 3); assert.match(first[1], /Start-Preview\.cmd.*自己的一份数据/); assert.match(first[2], /Start-Workbench\.cmd.*备份/);
  }
  const text = launcher.toString('latin1');
  assert.ok(launcher.every(byte => byte < 128) && !/(?<!\r)\n/.test(text), 'ASCII and CRLF, as cmd.exe needs it');
  assert.match(text, /set "RUYI_HOME=%USERPROFILE%\\\.ruyi-workbench-preview"/); assert.match(text, /call "%~dp0Start-Workbench\.cmd"/);
  assert.ok(!/preview/i.test(fs.readFileSync(path.join(WORKBENCH, 'Start-Workbench.cmd'), 'latin1').replace(/ZIP preview/g, '')), 'the usual launcher knows nothing of it');
});

for (const variant of ['slim', 'full']) test(variant + ': a nonzero packager is rejected even with a complete stage and ZIP', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-release-failed-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stage = path.join(root, 'stage'), zip = path.join(root, 'test.zip'); fs.mkdirSync(stage);
  const file = path.join(stage, 'package.json');
  assert.throws(() => packageAndCheck({ stage, zip, keys: ['package.json'], listArchive: () => { throw new Error('Must not inspect stale stage'); },
    invoke: () => cp.execFileSync(process.execPath, ['-e', 'const fs=require("fs");fs.writeFileSync(process.argv[1],"{}");fs.writeFileSync(process.argv[2],"partial");process.exit(1)', file, zip], { windowsHide: true, stdio: 'pipe' }),
  }), /Command failed/);
  assert.ok(fs.existsSync(file) && fs.existsSync(zip), 'fixture actually left both artifacts');
});

test('a zero exit with a populated stage still rejects a missing, unreadable or incomplete ZIP', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-release-zip-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package.json'), '{}'); const zip = path.join(root, 'test.zip');
  const spec = { invoke: () => {}, stage: root, zip, keys: ['package.json'], listArchive: () => '' };
  assert.throws(() => packageAndCheck(spec), /Missing or empty ZIP/);
  fs.writeFileSync(zip, 'partial');
  assert.throws(() => packageAndCheck({ ...spec, listArchive: () => { throw new Error('invalid archive'); } }), /invalid archive/);
  assert.throws(() => packageAndCheck(spec), /listing is incomplete/);
  const entries = Array.from({ length: 11 }, (_, i) => 'file-' + i).join('\n');
  assert.throws(() => packageAndCheck({ ...spec, listArchive: () => entries }), /Missing ZIP entry: package.json/);
  assert.equal(packageAndCheck({ ...spec, listArchive: () => entries + '\npackage.json' }).entries, 12);
});

test('ZIP must include staged directory contents, ACC payload and bundled Node', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-release-contents-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const keys = ['docs', 'mcp/ai-computer-control/install.py', 'runtime/node/node.exe'];
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  for (const file of keys.slice(1)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), 'fixture'); }
  const zip = path.join(root, 'test.zip'); fs.writeFileSync(zip, 'fixture');
  const base = Array.from({ length: 11 }, (_, i) => 'file-' + i).concat('docs/');
  const spec = { invoke: () => {}, stage: root, zip, keys, listArchive: () => base.join('\n') };
  assert.throws(() => packageAndCheck(spec), /Missing ZIP entry: docs/);
  base.push('docs/README.md');
  assert.throws(() => packageAndCheck(spec), /Missing ZIP entry: mcp/);
  base.push(keys[1]);
  assert.throws(() => packageAndCheck(spec), /Missing ZIP entry: runtime/);
  base.push(keys[2]);
  assert.equal(packageAndCheck(spec).files, 3);
});
