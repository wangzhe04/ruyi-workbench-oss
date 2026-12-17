'use strict';
// Upgrade-drill baseline options of dev-harness/release-package-acceptance.js (the Windows release acceptance entry).
// The baseline tag used to be hard-coded to v3.0.1; it is now `--baseline-tag <tag>` (default v3.0.1) with an optional
// `--baseline-zip <released.zip>`. These tests require the module itself (no source slicing): requiring it must have no
// side effects, the parser must refuse bad input before any work starts, and the tag must declare its own version in
// ruyi-workbench/package.json of the tag tree (a throwaway git repository here, plus the real tags when present).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');

const ENTRY = path.resolve(__dirname, '../release-package-acceptance.js');
const REPO = path.resolve(__dirname, '../..');
const exitCodeBefore = process.exitCode;
const acceptance = require(ENTRY);
const { parseArgs, versionOfTag, baselineVersionFromTag, baselineLabel, findBundleRoot, DEFAULT_BASELINE_TAG } = acceptance;
const REQUIRED = ['--slim', 'S.zip', '--full', 'F.zip', '--output', 'out'];

test('requiring the entry point starts nothing and exports the option helpers', () => {
  assert.equal(process.exitCode, exitCodeBefore, 'require does not run the acceptance or set an exit code');
  for (const name of ['parseArgs', 'versionOfTag', 'baselineVersionFromTag', 'baselineLabel', 'findBundleRoot']) assert.equal(typeof acceptance[name], 'function', name);
  assert.equal(DEFAULT_BASELINE_TAG, 'v3.0.1');
});

test('default-off upgrade distinguishes a tool snapshot key from stored credentials', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-upgrade-vault-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));
  const dir = path.join(root, 'checkpoints', 'sess_test');
  fs.mkdirSync(dir, { recursive: true });
  const original = { role: 'tool', tool_call_id: 'old', content: 'synthetic' };
  const stamp = () => acceptance.defaultOffVaultStamp(root, 'sess_test', 2, JSON.stringify(original) + '\n');
  const vault = { schema: 1, instanceId: 'b'.repeat(32), protectedKey: Buffer.from('synthetic').toString('base64'), records: [] };
  const writeVault = fields => fs.writeFileSync(path.join(root, 'credential-vault-v1.json'), JSON.stringify({ ...vault, ...fields }));
  const checkpoint = (role, seq = 2, digest, fields) => {
    const body = JSON.stringify([{ ...original, role, ...fields }]);
    const tag = digest || require('node:crypto').createHash('sha256').update(body).digest('hex').slice(0, 16);
    fs.writeFileSync(path.join(dir, 'history-' + seq + '-' + tag + '.json.gz'), require('node:zlib').gzipSync(body));
  };
  assert.equal(stamp(), 'absent');
  writeVault({});
  assert.throws(stamp, /No matching tool snapshot/);
  checkpoint('user');
  checkpoint('tool', 1);
  checkpoint('tool', 2, '0'.repeat(16));
  checkpoint('tool', 2, undefined, { content: 'different' });
  checkpoint('tool', 2, undefined, { tool_call_id: 'new' });
  assert.throws(stamp, /No matching tool snapshot/);
  checkpoint('tool');
  const first = stamp();
  assert.match(first, /^[a-f0-9]{64}$/);
  assert.equal(stamp(), first);
  writeVault({ instanceId: 'c'.repeat(32) });
  assert.notEqual(stamp(), first);
  for (const fields of [{ records: [{}] }, { records: null }, { schema: 2 }, { instanceId: '' },
    { protectedKey: '!' }, { protectedKey: '' }, { unexpected: true }]) {
    writeVault(fields);
    assert.throws(stamp, /Unexpected default-off credential vault/);
  }
  fs.writeFileSync(path.join(root, 'credential-vault-v1.json'), 'invalid synthetic private data');
  assert.throws(stamp, { message: 'Invalid upgrade JSON' });
});

test('candidate and baseline ZIPs reject overlapping Windows entry names before extraction', () => {
  const entries = ['app/', 'app/server.js', 'runtime/node/node.exe', 'package.json'];
  assert.equal(acceptance.uniqueArchiveEntries(entries), true);
  for (const duplicate of ['app/server.js', 'APP/Server.js', 'app\\server.js', 'app', 'RUNTIME\\Node\\Node.EXE']) {
    assert.equal(acceptance.uniqueArchiveEntries([...entries, duplicate]), false, duplicate);
  }
});

test('Full first install allows three cold checks with one retry each and time for copying', () => {
  const coldProbesMs = 3 * 2 * 60_000;
  assert.ok(acceptance.FULL_FIRST_ENSURE_TIMEOUT_MS >= coldProbesMs + 120_000);
  assert.ok(acceptance.FULL_FIRST_ENSURE_TIMEOUT_MS <= 600_000);
});

test('defaults keep the historical v3.0.1 drill and the old --baseline-ref invocation', () => {
  const plain = parseArgs(REQUIRED);
  assert.equal(plain['baseline-tag'], 'v3.0.1');
  assert.equal(plain['baseline-ref'], 'refs/tags/v3.0.1');
  assert.equal(plain['baseline-zip'], undefined);
  assert.deepEqual([plain.slim, plain.full, plain.output], ['S.zip', 'F.zip', 'out']);
  assert.ok(Object.isFrozen(plain));
  // dev-harness/README.md's historical form still parses and keeps the explicit ref for the revision check.
  const legacy = parseArgs([...REQUIRED, '--baseline-ref', 'v3.0.1']);
  assert.equal(legacy['baseline-tag'], 'v3.0.1');
  assert.equal(legacy['baseline-ref'], 'v3.0.1');
});

test('--baseline-tag and --baseline-zip select another released baseline', () => {
  const zip = 'D:\\rel\\Ruyi-slim-v3.0.3.zip';
  const parsed = parseArgs([...REQUIRED, '--baseline-tag', 'v3.0.3', '--baseline-zip', zip, '--journey-parallel', '2', '--repo', 'C:\\src\\ruyi']);
  assert.equal(parsed['baseline-tag'], 'v3.0.3');
  assert.equal(parsed['baseline-ref'], 'refs/tags/v3.0.3', 'the ref follows the tag when not given');
  assert.equal(parsed['baseline-zip'], zip);
  assert.equal(parsed['journey-parallel'], '2');
  assert.equal(parseArgs([...REQUIRED, '--baseline-tag', 'v3.1.0-rc.1'])['baseline-tag'], 'v3.1.0-rc.1', 'pre-release tags are release tags too');
});

test('bad options are refused before any work starts', () => {
  const refusals = [
    [[], /Missing --slim/],
    [['--slim', 'S.zip', '--full', 'F.zip'], /Missing --output/],
    [[...REQUIRED, '--baseline-tag'], /Use --name value pairs/],
    [[...REQUIRED, '--baseline-tag', '--baseline-zip', 'x.zip'], /Use --name value pairs/],
    [[...REQUIRED, '--baseline-tag', ''], /Use --name value pairs/],
    [['slim', 'S.zip'], /Use --name value pairs/],
    [[...REQUIRED, '--baseline', 'v3.0.1'], /Unknown option --baseline \(expected one of: /],
    [[...REQUIRED, '--Baseline-Tag', 'v3.0.1'], /Use --name value pairs/],
    [[...REQUIRED, '--baseline-tag', 'v3.0.1', '--baseline-tag', 'v3.0.3'], /--baseline-tag was given more than once/],
    [[...REQUIRED, '--slim', 'other.zip'], /--slim was given more than once/],
    [[...REQUIRED, '--journey-parallel', '5'], /--journey-parallel 1 through 4/],
  ];
  for (const tag of ['3.0.1', 'v3.0', 'v3', 'latest', 'refs/tags/v3.0.1', 'v3.0.1^{commit}', 'v3.0.1;calc', 'v3.0.1 ', 'V3.0.1', 'v3.0.1-', 'v3.0.1/../v3.0.3', 'v3.1.0-rc..1', 'v3.1.0-rc.', 'v3.0.1~1', 'v3.0.1:x']) {
    refusals.push([[...REQUIRED, '--baseline-tag', tag], /--baseline-tag must be a release tag such as v3\.0\.1/]);
  }
  for (const [argv, expected] of refusals) assert.throws(() => parseArgs(argv), expected, JSON.stringify(argv));
});

test('tag versions and artifact labels', () => {
  assert.equal(versionOfTag('v3.0.1'), '3.0.1');
  assert.equal(versionOfTag('v3.1.0-rc.1'), '3.1.0-rc.1');
  assert.throws(() => versionOfTag('3.0.1'), /Not a release tag/);
  assert.equal(baselineLabel('v3.0.1'), 'v301', 'v3.0.1 keeps its historical artifact names (old-v301, restored-v301-data)');
  assert.equal(baselineLabel('v3.0.3'), 'v303');
  assert.equal(baselineLabel('v3.1.0-rc.1'), 'v310rc1');
});

// A throwaway repository whose tags carry ruyi-workbench/package.json; the working copy deliberately says otherwise.
function tagRepository(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-baseline-tag-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));
  const emptyConfig = path.join(root, 'empty.gitconfig'); fs.writeFileSync(emptyConfig, '');
  const repo = path.join(root, 'repo'); fs.mkdirSync(path.join(repo, 'ruyi-workbench'), { recursive: true });
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: emptyConfig, GIT_TERMINAL_PROMPT: '0' };
  const git = (...argv) => cp.execFileSync('git', ['-c', 'user.name=Ruyi Test', '-c', 'user.email=ruyi-test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...argv],
    { cwd: repo, env, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const commit = (version, tag) => {
    fs.writeFileSync(path.join(repo, 'ruyi-workbench/package.json'), JSON.stringify({ name: 'ruyi-workbench', version }) + '\n');
    git('add', '-A'); git('commit', '-q', '-m', 'version ' + version); git('tag', tag);
  };
  git('init', '-q');
  commit('3.0.1', 'v3.0.1');
  commit('3.0.2', 'v3.0.3'); // a mislabelled tag
  fs.writeFileSync(path.join(repo, 'ruyi-workbench/package.json'), JSON.stringify({ version: '9.9.9' }) + '\n');
  return repo;
}

test('the baseline version is read from the tag tree and must match the tag', t => {
  let repo;
  try { repo = tagRepository(t); } catch (error) { t.skip('git is unavailable: ' + error.message); return; }
  assert.equal(baselineVersionFromTag(repo, 'v3.0.1'), '3.0.1', 'the dirty working copy (9.9.9) is never consulted');
  assert.throws(() => baselineVersionFromTag(repo, 'v3.0.3'), /Baseline tag v3\.0\.3 declares version "3\.0\.2" in ruyi-workbench\/package\.json, not 3\.0\.3/);
  assert.throws(() => baselineVersionFromTag(repo, 'v3.0.9'), /Baseline tag v3\.0\.9 or its ruyi-workbench\/package\.json is not available/);
  assert.throws(() => baselineVersionFromTag(repo, 'latest'), /Not a release tag/);
});

test('the real release tags of this repository validate when they are fetched', t => {
  let tags = [];
  try { tags = cp.execFileSync('git', ['tag', '--list', 'v3.0.*'], { cwd: REPO, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).split(/\r?\n/).filter(Boolean); } catch { /* not a git checkout */ }
  const known = ['v3.0.1', 'v3.0.3'].filter(tag => tags.includes(tag));
  if (!known.length) { t.skip('release tags are not fetched in this checkout'); return; }
  for (const tag of known) assert.equal(baselineVersionFromTag(REPO, tag), versionOfTag(tag), tag);
});

test('a released ZIP is found at its root or inside exactly one wrapping folder', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-baseline-zip-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));
  const bundle = dir => { fs.mkdirSync(path.join(dir, 'app'), { recursive: true }); fs.writeFileSync(path.join(dir, 'package.json'), '{}'); fs.writeFileSync(path.join(dir, 'app/server.js'), ''); return dir; };
  const flat = bundle(path.join(root, 'flat'));
  assert.equal(findBundleRoot(flat), flat);
  const wrapped = path.join(root, 'wrapped'); const inner = bundle(path.join(wrapped, 'Ruyi-slim'));
  fs.mkdirSync(path.join(wrapped, '__MACOSX'));
  assert.equal(findBundleRoot(wrapped), inner);
  const ambiguous = path.join(root, 'ambiguous'); bundle(path.join(ambiguous, 'a')); bundle(path.join(ambiguous, 'b'));
  assert.equal(findBundleRoot(ambiguous), null);
  const empty = path.join(root, 'empty'); fs.mkdirSync(path.join(empty, 'app'), { recursive: true });
  assert.equal(findBundleRoot(empty), null);
});
