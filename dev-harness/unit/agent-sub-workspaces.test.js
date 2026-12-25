'use strict';
// Unit(12b 子工作区):什么时候开、快照、合回项目、路径与命令、停下与清理。真 git、临时仓库、不经模型。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-subws-unit-')));
process.env.RUYI_HOME = path.join(base, 'data');
process.env.WIN_CLAUDE_WORKBENCH_HOME = process.env.RUYI_HOME;
for (const key of ['HOME', 'USERPROFILE']) process.env[key] = path.join(base, 'home');
for (const key of ['APPDATA', 'LOCALAPPDATA']) process.env[key] = path.join(base, 'home', key);
fs.mkdirSync(path.join(base, 'home', 'APPDATA'), { recursive: true });
fs.mkdirSync(path.join(base, 'home', 'LOCALAPPDATA'), { recursive: true });

const { loadServerInternals } = require('../lib/server-internals');
const srv = loadServerInternals(['SubWorkspaceHooks', 'SUBWS_LIMITS', 'subwsOpen', 'subwsSharedReason', 'subwsMayOverlap', 'subwsRewrite', 'subwsGitRefusal',
  'subwsCommandRefusal', 'subwsMapArgs', 'subwsRemove', 'inferToolResources', 'subwsMetaFile', 'activeAgentRuns', 'joinAgentWorkspace', 'acquireResourceLease', 'normalizeAgentResource', 'releaseResourceLease',
  'journalReadIndex', 'saveAgentRun', 'readAgentRunSnapshot', 'agentRunFile', 'paths', 'SUBWS_INSTALL', 'defaultAgentIsolation', 'FileTextIo', 'resourceLeases']);
const hooks = srv.SubWorkspaceHooks;
after(() => { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

const win = process.platform === 'win32';
const git = (cwd, ...args) => cp.execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const write = (dir, file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
const has = (dir, file) => fs.existsSync(path.join(dir, file));
let count = 0;
function repo(files = {}, { config = {}, dirty } = {}) {
  const dir = path.join(base, 'p' + ++count);
  fs.mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  for (const [key, value] of Object.entries({ 'user.name': 'U', 'user.email': 'u@x', 'core.autocrlf': 'false', ...config })) git(dir, 'config', key, value);
  for (const [file, text] of Object.entries({ 'a.txt': 'one\ntwo\nthree\nfour\nfive\n', ...files })) write(dir, file, text);
  git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'start');
  dirty?.(dir);
  return dir;
}
// 用户那边不许变的东西:提交、分支、暂存区、stash。
const userState = dir => ({ head: git(dir, 'rev-parse', 'HEAD'), refs: git(dir, 'for-each-ref', 'refs/heads', 'refs/tags', 'refs/remotes', 'refs/stash'), staged: git(dir, 'diff', '--cached'), stash: git(dir, 'stash', 'list'), branch: git(dir, 'symbolic-ref', 'HEAD') });
const config = { permissionMode: 'bypass', agentSubWorkspacesV1: true };
function helper(cwd, { task = 'work', id = 'n1', run: extra = {}, isolationMode = 'auto', engine = 'openai', signal, node: more = {} } = {}) {
  const session = { id: 'ses_' + path.basename(cwd), createdAt: 'x', cwd, turnSeq: 1 };
  const node = { id, task, toolTier: 'exec', engine, isolationMode, status: 'running', resources: [], ...more };
  const run = { id: 'run_' + path.basename(cwd), sessionId: session.id, kind: 'orchestrate_agents', background: true, nodes: [node], ...extra };
  const tracker = srv.joinAgentWorkspace(session, cwd, run.id);
  const place = hooks.helper({ run, node, parentSession: session, config, cwd, files: tracker.files(id), group: run.id + ':' + id, signal });
  const command = (text, tool = 'powershell_run') => place.route(tool, tool === 'script_run' ? { code: text } : { command: text }, { tier: 'exec', signal });
  return { place, node, run, session, tracker, command, done: (again = async () => {}) => { node.status = 'succeeded'; return place.finish({ again }); } };
}

test('decision: when a helper may open its own folder', () => {
  const run = { kind: 'orchestrate_agents' }, node = { task: 'fix the parser and run the tests', resources: [] };
  const reason = (n = {}, c = {}, r = {}) => srv.subwsSharedReason({ ...run, ...r }, { ...node, ...n }, { ...config, ...c });
  assert.equal(reason(), '');
  assert.equal(reason({}, { agentSubWorkspacesV1: false }), 'off');
  assert.equal(reason({}, {}, { kind: 'steward_delegation' }), 'off');
  assert.equal(reason({ loop: {} }), 'loop');
  assert.equal(reason({ resources: ['workspace:C:\\p'] }), 'declared');
  assert.equal(reason({ resources: ['desktop'] }), '');
  assert.equal(reason({}, { privacyModeV1: 'basic' }), 'privacy');
  for (const task of ['fix it, then commit', 'commit and push to origin', '修好并提交', '改完提交代码', '新建一个分支再改', 'start the dev server', '后台运行这个服务']) assert.equal(reason({ task }), 'needs_project', task);
  for (const task of ['fix it. Do not commit.', '修好它，不要提交', 'the form has a submit button', '点提交按钮后表单要清空', 'push the item onto the array', '补上 if 分支的测试']) assert.equal(reason({ task }), '', task);
});

test('decision: only when somebody else may write at the same time', () => {
  const n = (id, more = {}) => ({ id, toolTier: 'exec', status: 'queued', ...more });
  const overlap = (nodes, more = {}) => srv.subwsMayOverlap({ id: 'r', sessionId: 's', concurrency: 4, nodes, ...more }, nodes[0]);
  assert.equal(overlap([n('a')]), false);
  assert.equal(overlap([n('a')], { background: true }), true);
  assert.equal(overlap([n('a'), n('b')]), true);
  assert.equal(overlap([n('a'), n('b')], { concurrency: 1 }), false);
  assert.equal(overlap([n('a'), n('b', { toolTier: 'read' })]), false);
  assert.equal(overlap([n('a'), n('b', { status: 'succeeded' })]), false);
  assert.equal(overlap([n('a'), n('b', { dependsOn: ['c'] }), n('c', { dependsOn: ['a'], toolTier: 'read' })]), false, 'comes after it');
  assert.equal(overlap([n('a'), n('g', { gate: { mode: 'vote' } })]), false);
  srv.activeAgentRuns.set('other', { run: { id: 'other', sessionId: 's', nodes: [n('x', { status: 'running' })] } });
  try { assert.equal(overlap([n('a')]), true); } finally { srv.activeAgentRuns.delete('other'); }
});

test('refuses to open when it cannot be sure, with a reason', async () => {
  const open = (cwd, auto = true) => srv.subwsOpen({ cwd, auto, sessionId: 's', runId: 'r', nodeId: 'n' });
  const code = async (cwd, more) => { try { await open(cwd, more); return ''; } catch (error) { return error.subws || String(error); } };
  const plain = path.join(base, 'plain'); fs.mkdirSync(plain);
  assert.equal(await code(plain), 'no_repository');
  const empty = path.join(base, 'empty'); fs.mkdirSync(empty); git(empty, 'init', '-q');
  assert.equal(await code(empty), 'no_commit');
  assert.equal(await code(repo({ '.gitmodules': '[submodule "x"]\n' })), 'submodules');
  assert.equal(await code(repo({}, { dirty: dir => { git(dir, 'init', '-q', 'inner'); write(dir, 'inner/x', 'x'); git(path.join(dir, 'inner'), 'add', '-A'); git(path.join(dir, 'inner'), '-c', 'user.name=a', '-c', 'user.email=b', 'commit', '-qm', 'x'); } })), 'submodules', 'a repository inside');
  assert.equal(await code(repo({ '.gitattributes': '*.bin filter=lfs\n', 'x.bin': 'x' })), 'filters');
  assert.equal(await code(repo({ '.gitignore': '.venv/\n' }, { dirty: dir => write(dir, '.venv/pyvenv.cfg', 'home = x\n') })), 'python_env');
  assert.equal(await code(repo({ '.gitignore': 'build/\n' }, { dirty: dir => write(dir, 'build/CMakeCache.txt', 'x') })), 'build_tree');
  assert.equal(await code(repo({}, { dirty: dir => fs.writeFileSync(path.join(dir, '.git', 'MERGE_HEAD'), git(dir, 'rev-parse', 'HEAD') + '\n') })), 'mid_merge');
  const ignoredProject = repo({ '.gitignore': 'scratch/\n' }, { dirty: dir => write(dir, 'scratch/app.js', 'x') });
  assert.equal(await code(path.join(ignoredProject, 'scratch')), 'no_repository');
  const beside = path.join(base, 'beside'); fs.mkdirSync(beside); write(beside, 'lib.rs', 'x');
  assert.equal(await code(repo({ 'crate/Cargo.toml': '[dependencies]\nlib = { path = "../../beside" }\n' })), 'outside', 'a manifest that points at a folder next to the repository');
  assert.equal(await code(repo({ 'pyproject.toml': '[build-system]\nbuild-backend = "hatchling.build"\n' })), 'python_env', 'perhaps installed in place, and nothing in the project shows it');
  assert.equal(await code(repo({ 'Cargo.toml': '[package]\n', '.gitignore': 'target/\n' }, { dirty: dir => write(dir, 'target/debug/x', 'x') })), 'build_tree', 'a warm Rust build');
  if (win) {
    const dir = repo(), room = 259 - dir.length - 1, name = 'd'.repeat(100) + '/' + 'e'.repeat(room - 105) + '.txt';
    write(dir, name, 'x');
    assert.equal(await code(dir), 'long_paths');
  }
  const limits = { ...srv.SUBWS_LIMITS };
  try {
    srv.SUBWS_LIMITS.files = 2;
    assert.equal(await code(repo({ 'b.txt': 'b', 'c.txt': 'c' })), 'too_many_files');
    Object.assign(srv.SUBWS_LIMITS, limits, { changedBytes: 10 });
    assert.equal(await code(repo({}, { dirty: dir => write(dir, 'big.txt', 'x'.repeat(50)) })), 'too_large');
    Object.assign(srv.SUBWS_LIMITS, limits, { ignoredBytes: 10 });
    assert.equal(await code(repo({ '.gitignore': 'data/\n' }, { dirty: dir => write(dir, 'data/big', 'x'.repeat(50)) })), 'large_ignored');
    Object.assign(srv.SUBWS_LIMITS, limits, { freeBytes: Number.MAX_SAFE_INTEGER });
    assert.equal(await code(repo()), 'disk');
    Object.assign(srv.SUBWS_LIMITS, limits, { git: [99, 0] });
    assert.equal(await code(repo()), 'git_old');
  } finally { Object.assign(srv.SUBWS_LIMITS, limits); }
  assert.deepEqual(fs.readdirSync(srv.paths.agentWorktrees), [], 'nothing is left behind');
  // References inside the repository, or to nothing, are no reason.
  const fine = await open(repo({ 'a/package.json': '{"scripts":{"x":"node ../b/x.js","y":"node ../../nothing/x.js"}}', 'b/x.js': '', 'pyproject.toml': '[build-system]\nrequires = ["setuptools"]\n' })); await srv.subwsRemove(fine);
  // Written explicitly it opens anyway, as before.
  const asked = await open(repo({ 'Cargo.toml': 'path = "../beside"\n', '.gitmodules': '[submodule "x"]\n' }), false); assert.ok(has(asked.path, 'Cargo.toml')); await srv.subwsRemove(asked);
  const outer = repo({}, { dirty: dir => { git(dir, 'init', '-q', 'inner'); write(dir, 'inner/x', 'x'); git(path.join(dir, 'inner'), 'add', '-A'); git(path.join(dir, 'inner'), '-c', 'user.name=a', '-c', 'user.email=b', 'commit', '-qm', 'x'); } });
  const h = helper(outer, { isolationMode: 'worktree' }); await h.place.start(); write(h.place.dir, 'b.txt', 'b\n'); await h.done();
  assert.deepEqual(h.node.isolation.changeSummary, ['A b.txt'], 'a repository inside is left alone'); srv.activeAgentRuns.set(h.run.id, { run: h.run });
  try { assert.equal((await hooks.action({ sessionId: h.session.id, runId: h.run.id, nodeId: 'n1', action: 'merge', session: h.session, config, byUser: true })).status, 'merged'); } finally { srv.activeAgentRuns.delete(h.run.id); }
  assert.equal(read(outer, 'inner/x'), 'x'); assert.equal(read(outer, 'b.txt'), 'b\n');
});

test('a folder whose opening was cut short leaves no entry in the repository', async () => {
  const dir = repo(), iso = await srv.subwsOpen({ cwd: dir, auto: true, sessionId: 's', runId: 'r', nodeId: 'n' });
  fs.writeFileSync(path.join(dir, '.git', 'worktrees', path.basename(iso.path), 'locked'), 'initializing');   // what a killed `git worktree add` leaves
  assert.equal(await srv.subwsRemove(iso), true);
  assert.deepEqual(has(dir, '.git/worktrees') ? fs.readdirSync(path.join(dir, '.git', 'worktrees')) : [], []);
});

test('opens a copy of the project as it is on disk and leaves the user\'s repository alone', async () => {
  const dir = repo({ '.gitignore': 'node_modules/\n.env\n__pycache__/\n', 'pkg/lib/package.json': '{"name":"lib"}', 'local.txt': 'committed\n', 'gone.txt': 'x\n' }, { dirty: d => {
    write(d, 'a.txt', 'one\ntwo\nthree\nfour\nmine\n'); write(d, 'new/n.txt', ''); fs.unlinkSync(path.join(d, 'gone.txt'));
    write(d, 'staged.txt', 'staged\n'); git(d, 'add', 'staged.txt'); write(d, 'staged.txt', 'staged and changed\n');
    git(d, 'update-index', '--assume-unchanged', 'local.txt'); write(d, 'local.txt', 'local only\n');
    write(d, '.env', 'KEY=1\n'); write(d, '__pycache__/x.pyc', 'x');
    write(d, 'node_modules/dep/index.js', 'dep'); write(d, 'node_modules/.cache/x', 'cache'); write(d, 'node_modules/@s/two/index.js', 'two');
    fs.symlinkSync(path.join(d, 'pkg', 'lib'), path.join(d, 'node_modules', 'lib'), 'junction');
  } });
  const index = fs.readFileSync(path.join(dir, '.git', 'index')), before = userState(dir);
  const h = helper(dir);
  const at = await h.command('npm test');
  assert.ok(at && at.dir && at.dir !== dir, JSON.stringify(h.node));
  assert.equal(path.dirname(at.dir), srv.paths.agentWorktrees);
  assert.equal(path.basename(at.dir).length, 10, 'short name');
  assert.match(at.note, /your own copy/);
  assert.equal(at.session.cwd, at.dir); assert.equal(h.session.cwd, dir);
  assert.equal(read(at.dir, 'a.txt'), read(dir, 'a.txt'));
  assert.equal(read(at.dir, 'staged.txt'), 'staged and changed\n');
  assert.equal(read(at.dir, 'local.txt'), 'local only\n', 'files marked assume-unchanged are taken as they are');
  assert.equal(read(at.dir, 'new/n.txt'), ''); assert.equal(has(at.dir, 'gone.txt'), false);
  assert.equal(read(at.dir, '.env'), 'KEY=1\n'); assert.equal(has(at.dir, '__pycache__'), false);
  assert.equal(read(at.dir, 'node_modules/dep/index.js'), 'dep'); assert.equal(read(at.dir, 'node_modules/@s/two/index.js'), 'two');
  assert.equal(has(at.dir, 'node_modules/.cache'), false, 'tool caches are not shared');
  write(at.dir, 'pkg/lib/package.json', '{"name":"lib","v":2}');
  assert.equal(read(at.dir, 'node_modules/lib/package.json'), '{"name":"lib","v":2}', 'a package of the project resolves to the copy');
  assert.equal(git(at.dir, 'status', '--porcelain', '-uall'), 'M a.txt\n D gone.txt\n M local.txt\n M pkg/lib/package.json\nAM staged.txt\n?? new/n.txt', 'git shows the uncommitted work as in the project, and the own change');
  assert.deepEqual(userState(dir), before);
  assert.ok(fs.readFileSync(path.join(dir, '.git', 'index')).equals(index), 'the index is untouched, byte for byte');
  await h.done();
  assert.equal(h.node.isolation.status, 'merged', JSON.stringify(h.node.isolation));
  assert.equal(read(dir, 'pkg/lib/package.json'), '{"name":"lib","v":2}');
  assert.equal(read(dir, 'node_modules/dep/index.js'), 'dep', 'removing the copy did not reach through the links');
  assert.ok(fs.existsSync(path.join(dir, 'node_modules', 'lib', 'package.json')));
  assert.equal(fs.existsSync(at.dir), false); assert.equal(fs.existsSync(srv.subwsMetaFile(at.dir)), false);
  assert.doesNotMatch(git(dir, 'worktree', 'list'), /agent-worktrees/); assert.equal(git(dir, 'for-each-ref', 'refs/ruyi'), '');
  assert.deepEqual(userState(dir), before);
});

test('merges edits, deletions, renames, new, empty and binary files with everything that happened meanwhile', async () => {
  const dir = repo({ 'both.txt': 'a\nb\nc\nd\ne\nf\ng\n', 'old/name.txt': 'content that stays the same\n'.repeat(5), 'del.txt': 'x\n', 'only-user.txt': 'u\n', 'bin.dat': Buffer.from([0, 1, 2, 255]) });
  const h = helper(dir), at = await h.command('npm test');
  write(at.dir, 'both.txt', 'a\nb\nc\nd\ne\nf\nhelper\n');
  fs.mkdirSync(path.join(at.dir, 'fresh'));
  fs.renameSync(path.join(at.dir, 'old/name.txt'), path.join(at.dir, 'fresh/name.txt')); fs.rmdirSync(path.join(at.dir, 'old'));
  fs.unlinkSync(path.join(at.dir, 'del.txt')); write(at.dir, 'empty.txt', ''); write(at.dir, 'bin.dat', Buffer.from([0, 9, 13, 10, 255]));
  // 同时:用户存了文件、提交了、又暂存了一些。
  write(dir, 'both.txt', 'user\nb\nc\nd\ne\nf\ng\n'); write(dir, 'only-user.txt', 'u2\n'); git(dir, 'commit', '-qam', 'user commit');
  write(dir, 'user-new.txt', 'n\n'); git(dir, 'add', 'user-new.txt');
  const before = userState(dir);
  await h.done();
  assert.equal(h.node.isolation.status, 'merged', JSON.stringify(h.node.isolation));
  assert.equal(read(dir, 'both.txt'), 'user\nb\nc\nd\ne\nf\nhelper\n');
  assert.equal(has(dir, 'old'), false); assert.equal(read(dir, 'fresh/name.txt'), 'content that stays the same\n'.repeat(5));
  assert.equal(has(dir, 'del.txt'), false); assert.equal(read(dir, 'empty.txt'), '');
  assert.deepEqual([...fs.readFileSync(path.join(dir, 'bin.dat'))], [0, 9, 13, 10, 255]);
  assert.equal(read(dir, 'only-user.txt'), 'u2\n'); assert.equal(read(dir, 'user-new.txt'), 'n\n');
  assert.deepEqual(userState(dir), before);
  assert.match(hooks.describe(h.node), /not tested yet/);
  const rows = (await srv.journalReadIndex(h.session.id)).map(row => row.op + ' ' + path.relative(dir, row.path).split(path.sep).join('/')).sort();
  assert.deepEqual(rows, ['create empty.txt', 'create fresh/name.txt', 'delete del.txt', 'delete old/name.txt', 'modify bin.dat', 'modify both.txt'], 'every change can be undone from the turn');
});

test('line endings: untouched files keep their bytes, merged files the style of the project', async () => {
  const dir = repo({ 'crlf.txt': 'a\r\nb\r\nc\r\nd\r\ne\r\n', 'x.sh': 'old\n' }, { config: { 'core.autocrlf': 'true' }, dirty: d => { write(d, 'x.sh', 'l1\nl2\nl3\nl4\nl5\n'); write(d, 'lf.txt', 'q\nr\ns\nt\nu\n'); } });
  const h = helper(dir), at = await h.command('npm test');
  assert.equal(read(at.dir, 'x.sh'), 'l1\nl2\nl3\nl4\nl5\n', 'LF on disk stays LF in the copy although autocrlf would convert it');
  assert.equal(read(at.dir, 'crlf.txt'), 'a\r\nb\r\nc\r\nd\r\ne\r\n');
  write(at.dir, 'lf.txt', 'q\nr\ns\nt\nU\n'); write(at.dir, 'crlf.txt', 'a\r\nb\r\nc\r\nd\r\nE\r\n'); write(at.dir, 'x.sh', 'l1\nl2\nl3\nl4\nL5\n'); write(at.dir, 'mixed.txt', 'm\r\nn\n');
  write(dir, 'lf.txt', 'Q\nr\ns\nt\nu\n'); write(dir, 'crlf.txt', 'A\r\nb\r\nc\r\nd\r\ne\r\n');
  await h.done();
  assert.equal(read(dir, 'lf.txt'), 'Q\nr\ns\nt\nU\n'); assert.equal(read(dir, 'crlf.txt'), 'A\r\nb\r\nc\r\nd\r\nE\r\n');
  assert.equal(read(dir, 'x.sh'), 'l1\nl2\nl3\nl4\nL5\n'); assert.equal(read(dir, 'mixed.txt'), 'm\r\nn\n');
});

test('line endings: a CRLF file that both sides changed stays CRLF when the repository would check it out as LF', async () => {
  const dir = repo({}, { config: { 'core.autocrlf': 'input' }, dirty: d => { write(d, 'w.txt', 'a\r\nb\r\nc\r\nd\r\ne\r\n'); git(d, 'add', 'w.txt'); git(d, 'commit', '-qm', 'w'); } });
  const h = helper(dir), at = await h.command('npm test');
  assert.equal(read(at.dir, 'w.txt'), 'a\r\nb\r\nc\r\nd\r\ne\r\n');
  write(at.dir, 'w.txt', 'a\r\nb\r\nc\r\nd\r\nE\r\n'); write(dir, 'w.txt', 'A\r\nb\r\nc\r\nd\r\ne\r\n');
  await h.done();
  assert.equal(read(dir, 'w.txt'), 'A\r\nb\r\nc\r\nd\r\nE\r\n');
});

test('ignored files: build output comes back, what both sides changed does not overwrite, a file that became ignored survives', async () => {
  const dir = repo({ '.gitignore': 'dist/\n*.db\n.env\n' }, { dirty: d => { write(d, 'dist/app.js', 'v1'); write(d, 'local.db', 'db1'); write(d, '.env', 'A=1'); write(d, 'notes.txt', 'n1\n'); } });
  const h = helper(dir), at = await h.command('npm run build');
  write(at.dir, 'dist/app.js', 'v2 by helper'); write(at.dir, 'dist/new.js', 'new'); write(at.dir, 'local.db', 'db of helper'); write(at.dir, 'notes.txt', 'n1\nhelper\n');
  write(dir, 'local.db', 'db of the user'); write(dir, '.gitignore', 'dist/\n*.db\n.env\nnotes.txt\n');
  await h.done();
  assert.equal(read(dir, 'dist/app.js'), 'v2 by helper'); assert.equal(read(dir, 'dist/new.js'), 'new');
  assert.equal(read(dir, 'local.db'), 'db of the user', 'the user\'s file stays');
  assert.equal(read(dir, 'notes.txt'), 'n1\nhelper\n'); assert.equal(read(dir, '.env'), 'A=1');
  assert.equal(h.node.isolation.status, 'partial'); assert.deepEqual(h.node.isolation.notMerged, [{ path: 'local.db', reason: 'database' }]);
  assert.equal(h.node.degraded, true); assert.ok(has(at.dir, 'local.db'), 'the folder is kept');
  assert.match(hooks.describe(h.node), /local\.db/);
});

test('protected places and files of the project that git does not see are reported, not written', async () => {
  const dir = repo({ '.gitignore': 'x\n' }, { dirty: d => write(d, 'secret.txt', 'user\n') });
  fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), '');
  const h = helper(dir), at = await h.command('npm test');
  write(at.dir, '.github/workflows/ci.yml', 'on: push\n'); write(at.dir, 'ok.txt', 'ok\n'); write(at.dir, '.gitignore', 'x\n');
  await h.done();
  assert.equal(read(dir, 'ok.txt'), 'ok\n');
  assert.equal(has(dir, '.github/workflows/ci.yml'), false);
  assert.deepEqual(h.node.isolation.notMerged, [{ path: '.github/workflows/ci.yml', reason: 'protected' }]);
  assert.equal(h.node.isolation.status, 'partial');
});

test('a file that cannot be written: nothing is written, the folder stays, merging again works', { skip: !win && process.getuid?.() === 0 }, async () => {
  const dir = repo({ 'ro.txt': 'r\n', 'z.txt': 'z\n' });
  const h = helper(dir), at = await h.command('npm test');
  write(at.dir, 'a.txt', 'changed\n'); write(at.dir, 'ro.txt', 'r2\n'); fs.unlinkSync(path.join(at.dir, 'z.txt'));
  fs.chmodSync(path.join(dir, 'ro.txt'), 0o444);
  await h.done();
  assert.equal(h.node.isolation.status, 'blocked', JSON.stringify(h.node.isolation)); assert.equal(h.node.isolation.blocked.path, 'ro.txt');
  assert.equal(read(dir, 'a.txt'), 'one\ntwo\nthree\nfour\nfive\n'); assert.ok(has(dir, 'z.txt'));
  assert.equal((await srv.journalReadIndex(h.session.id)).length, 0);
  fs.chmodSync(path.join(dir, 'ro.txt'), 0o666);
  srv.activeAgentRuns.set(h.run.id, { run: h.run });
  try {
    const out = await hooks.action({ sessionId: h.session.id, runId: h.run.id, nodeId: 'n1', action: 'merge', session: h.session, config });
    assert.equal(out.ok, true, JSON.stringify(out)); assert.equal(out.status, 'merged');
  } finally { srv.activeAgentRuns.delete(h.run.id); }
  assert.equal(read(dir, 'ro.txt'), 'r2\n'); assert.equal(has(dir, 'z.txt'), false); assert.equal(fs.existsSync(at.dir), false);
});

test('a write that fails half-way is taken back, and the file in the way is named', async () => {
  const dir = repo({ 'gone.txt': 'g\n', 'm.txt': 'm\n', 'z.txt': 'z\n' }), h = helper(dir), at = await h.command('npm test');
  fs.unlinkSync(path.join(at.dir, 'gone.txt')); for (const file of ['m.txt', 'z.txt', 'new.txt']) write(at.dir, file, 'helper\n');
  // 换上去的那一步失败(FileTextIo 是冻住的，改不了它，改它用的 rename)。
  const real = fs.promises.rename; let refused = 0;
  fs.promises.rename = async (from, to) => { if (String(to).endsWith('z.txt')) { refused++; throw Object.assign(new Error('locked'), { code: 'EBUSY' }); } return real(from, to); };
  try { await h.done(); } finally { fs.promises.rename = real; }
  assert.ok(refused, 'the write really was refused');
  assert.equal(h.node.isolation.status, 'blocked', JSON.stringify(h.node.isolation)); assert.deepEqual(h.node.isolation.blocked, { path: 'z.txt', reason: 'in_use' }); assert.deepEqual(h.node.isolation.notMerged, []);
  assert.deepEqual(['gone.txt', 'm.txt', 'z.txt'].map(file => read(dir, file)), ['g\n', 'm\n', 'z\n']); assert.equal(has(dir, 'new.txt'), false);
  assert.equal((await srv.journalReadIndex(h.session.id)).length, 0); assert.match(hooks.describe(h.node), /z\.txt is open in another program\. Nothing was written/);
});

test('the user is in the middle of a merge: nothing is written into it, merging later works', async () => {
  const dir = repo(), h = helper(dir), at = await h.command('npm test'), mark = path.join(dir, '.git', 'MERGE_HEAD');
  write(at.dir, 'b.txt', 'b\n'); fs.writeFileSync(mark, git(dir, 'rev-parse', 'HEAD') + '\n');
  await h.done();
  assert.equal(h.node.isolation.status, 'blocked'); assert.equal(has(dir, 'b.txt'), false); assert.match(hooks.describe(h.node), /middle of a merge or rebase/);
  fs.unlinkSync(mark);
  srv.activeAgentRuns.set(h.run.id, { run: h.run });
  try { assert.equal((await hooks.action({ sessionId: h.session.id, runId: h.run.id, nodeId: 'n1', action: 'merge', session: h.session, config })).status, 'merged'); } finally { srv.activeAgentRuns.delete(h.run.id); }
  assert.equal(read(dir, 'b.txt'), 'b\n');
});

test('a file too large to undo is left to the user where changes are not asked for', async () => {
  const dir = repo({ 'big.txt': 'x'.repeat(6 * 1024 * 1024) }), h = helper(dir), at = await h.command('npm test');
  fs.unlinkSync(path.join(at.dir, 'big.txt')); write(at.dir, 'b.txt', 'b\n');
  config.permissionMode = 'auto';
  try {
    await h.done();
    assert.deepEqual(h.node.isolation.notMerged, [{ path: 'big.txt', reason: 'no_undo' }]); assert.ok(has(dir, 'big.txt')); assert.equal(read(dir, 'b.txt'), 'b\n');
    srv.activeAgentRuns.set(h.run.id, { run: h.run });
    const act = (byUser, include) => hooks.action({ sessionId: h.session.id, runId: h.run.id, nodeId: 'n1', action: 'merge', session: h.session, config, byUser, include });
    assert.equal((await act(false)).status, 'partial'); assert.ok(has(dir, 'big.txt'));
    assert.equal((await act(true)).status, 'partial', 'also the user is asked by name'); assert.ok(has(dir, 'big.txt'));
    assert.equal((await act(true, ['big.txt'])).status, 'merged'); assert.equal(has(dir, 'big.txt'), false);
  } finally { config.permissionMode = 'bypass'; srv.activeAgentRuns.delete(h.run.id); }
});

test('conflict: nothing is written, the helper resolves it in its own folder, then it is merged', async () => {
  const dir = repo();
  const h = helper(dir), at = await h.command('npm test');
  write(at.dir, 'a.txt', 'one\ntwo\nHELPER\nfour\nfive\n'); write(at.dir, 'b.txt', 'b\n');
  write(dir, 'a.txt', 'one\ntwo\nUSER\nfour\nfive\n');
  let asked = '';
  await h.done(async text => {
    asked = text;
    assert.equal(has(dir, 'b.txt'), false, 'nothing was written');
    const now = read(at.dir, 'a.txt');
    assert.match(now, /<<<<<<< this copy\nHELPER\n=======\nUSER\n>>>>>>> project now\n/);
    write(at.dir, 'a.txt', 'one\ntwo\nHELPER+USER\nfour\nfive\n');
  });
  assert.match(asked, /- a\.txt/);
  assert.equal(h.node.isolation.status, 'merged', JSON.stringify(h.node.isolation));
  assert.equal(read(dir, 'a.txt'), 'one\ntwo\nHELPER+USER\nfour\nfive\n'); assert.equal(read(dir, 'b.txt'), 'b\n');
});

test('conflict that stays: two tries, nothing written, folder kept, then discarded', async () => {
  const dir = repo(), h = helper(dir), at = await h.command('npm test');
  write(at.dir, 'a.txt', 'one\ntwo\nHELPER\nfour\nfive\n'); write(dir, 'a.txt', 'one\ntwo\nUSER\nfour\nfive\n');
  let tries = 0;
  await h.done(async () => { tries++; });
  assert.equal(tries, 2);
  assert.equal(h.node.status, 'succeeded'); assert.equal(h.node.degraded, true);
  assert.equal(h.node.isolation.status, 'conflict'); assert.deepEqual(h.node.isolation.conflicts, ['a.txt']);
  assert.equal(read(dir, 'a.txt'), 'one\ntwo\nUSER\nfour\nfive\n');
  assert.match(hooks.describe(h.node), /NOT in the project/);
  srv.activeAgentRuns.set(h.run.id, { run: h.run });
  try {
    assert.equal((await hooks.action({ sessionId: 'other', runId: h.run.id, nodeId: 'n1', action: 'discard' })).code, 'not_found', 'another conversation cannot');
    assert.equal((await hooks.action({ sessionId: h.session.id, runId: h.run.id, nodeId: 'n1', action: 'discard', session: h.session, config })).ok, true);
  } finally { srv.activeAgentRuns.delete(h.run.id); }
  assert.equal(fs.existsSync(at.dir), false); assert.equal(h.node.isolation.status, 'discarded');
});

test('conflict without text to show (one side deleted it) goes to the main conversation at once', async () => {
  const dir = repo(), h = helper(dir), at = await h.command('npm test');
  fs.unlinkSync(path.join(at.dir, 'a.txt')); write(dir, 'a.txt', 'user kept working\n');
  await h.done(async () => assert.fail('the helper is not asked'));
  assert.equal(h.node.isolation.status, 'conflict'); assert.equal(read(dir, 'a.txt'), 'user kept working\n'); assert.equal(has(at.dir, 'a.txt'), false);
});

test('two helpers one after another: both results are in the project, the second one\'s notices reach the first', async () => {
  const dir = repo(), one = helper(dir, { id: 'one' }), two = helper(dir, { id: 'two' });
  const [a, b] = await Promise.all([one.command('npm test'), two.command('npm test')]);
  assert.notEqual(a.dir, b.dir);
  write(a.dir, 'a.txt', 'ONE\ntwo\nthree\nfour\nfive\n'); write(b.dir, 'a.txt', 'one\ntwo\nthree\nfour\nFIVE\n');
  one.node.resourceBlockers = [{ group: 'x' }];   // the workflow notes who it waits for
  const held = [], look = setInterval(() => { for (const [, lease] of srv.resourceLeases) held.push(lease.lifetime); }, 5);
  await Promise.all([one.done(), two.done()]); clearInterval(look);
  assert.ok(held.length && !held.includes(true), 'a merge takes seconds: others wait for it and are not told that the folder is reserved for a whole task');
  assert.deepEqual(one.node.resourceBlockers, [], 'a finished helper waits for nobody');
  assert.equal(read(dir, 'a.txt'), 'ONE\ntwo\nthree\nfour\nFIVE\n');
});

test('project paths: file tools go to the copy, commands that name the project are refused with the right text', async () => {
  const dir = repo({ 'sub/x.txt': 'x' }), h = helper(dir), at = await h.command('npm test');
  const mapped = await h.place.route('file_read', { path: path.join(dir, 'sub', 'x.txt') }, { tier: 'read' });
  assert.equal(mapped.args.path, path.join(at.dir, 'sub', 'x.txt')); assert.match(mapped.note, /was taken as/);
  const nested = await h.place.route('tool_invoke_read', { name: 'file_list', arguments: { path: dir } }, { tier: 'read' });
  assert.equal(nested.args.arguments.path, at.dir);
  for (const [tool, args] of [['workbench_memory_read', { id: 'm1', scope: 'project' }], ['skill_read', { id: 's', file: 'x.md' }], ['tool_invoke_read', { name: 'workbench_memory_list', arguments: {} }]]) {
    const known = await h.place.route(tool, args, { tier: 'read' });
    assert.equal(known.dir, dir, tool + ' belongs to the project, whose memories and skills are found by its folder'); assert.equal(known.session, h.session); assert.equal(known.args, args);
  }
  const text = await h.place.route('file_write', { path: 'sub/x.txt', content: `see ${dir}\\sub` }, { tier: 'edit' });
  assert.deepEqual(text.args, { path: 'sub/x.txt', content: `see ${dir}\\sub` }, 'relative paths and texts stay');
  const refused = await h.command(`cd "${dir}"; npm test`);
  assert.equal(refused.refusal.code, 'own_workspace_path'); assert.equal(refused.refusal.use_command, `cd "${at.dir}"; npm test`);
  const iso = h.node.isolation, own = at.dir;
  const same = value => assert.equal(srv.subwsRewrite(value, iso), value, value);
  same(`cat ${dir}-old/x`); same(`cat ${dir}2`); same(`type ${dir}.txt`); same('npm test');
  assert.equal(srv.subwsRewrite(`ls ${dir}.`, iso), `ls ${own}.`);
  if (win) {
    fs.mkdirSync(dir + ' two');
    same(`cd "${dir} two\\x"`);
    assert.equal(srv.subwsRewrite(`cd ${dir.toUpperCase()}\\Sub`, iso), `cd ${own}\\Sub`);
    assert.equal(srv.subwsRewrite(dir.replace(/\\/g, '/') + '/sub', iso), own.replace(/\\/g, '/') + '/sub');
    assert.equal(srv.subwsRewrite(JSON.stringify(dir), iso), JSON.stringify(own));
    const unix = value => '/' + value[0].toLowerCase() + value.slice(2).replace(/\\/g, '/');
    assert.equal(srv.subwsRewrite(`cd ${unix(dir)}/sub`, iso), `cd ${unix(own)}/sub`);
    const short = cp.execFileSync('cmd', ['/d', '/c', `for %I in ("${dir}") do @echo %~sI`], { encoding: 'utf8', windowsVerbatimArguments: true }).trim();
    if (/~\d/.test(short)) assert.equal(srv.subwsRewrite(`cd ${short}\\sub`, iso), `cd ${own}\\sub`);
  }
  await h.done();
});

test('project paths: relative paths that leave the project keep their meaning, and a project opened through a link is recognised', async () => {
  const next = path.join(base, 'next door'); fs.mkdirSync(next); write(next, 'run.js', '');
  const dir = repo({ 'sub/x.txt': 'x' }), h = helper(dir), at = await h.command('npm test');
  const arg = async (args, key = 'path') => (await h.place.route('file_read', args, { tier: 'read' })).args[key];
  assert.equal(await arg({ path: '../next door/run.js' }), path.join(next, 'run.js'));
  assert.equal(await arg({ path: '../' + path.basename(dir) + '/sub/x.txt' }), path.join(at.dir, 'sub', 'x.txt'));
  assert.equal(await arg({ path: 'sub/../a.txt' }), 'sub/../a.txt'); assert.equal(await arg({ pattern: '../next door/run.js' }, 'pattern'), '../next door/run.js');
  const said = await h.command('node "../next door/run.js" --out ../nothing/here');
  assert.equal(said.refusal.code, 'own_workspace_path'); assert.equal(said.refusal.use_command, `node "${path.join(next, 'run.js').replace(/\\/g, '/')}" --out ../nothing/here`.replace(/\/\//g, '/'));
  for (const text of ['cd sub; node ../../next/x', 'git log HEAD..main', 'node sub/../a.js', 'ls ..', 'echo ../nothing']) assert.equal((await h.command(text)).refusal, undefined, text);
  await h.done();
  if (!win) return;
  const link = path.join(base, 'link'); fs.symlinkSync(dir, link, 'junction');
  const l = helper(link), own = await l.command('npm test');
  assert.equal((await l.command(`type ${link}\\sub\\x.txt`)).refusal.use_command, `type ${own.dir}\\sub\\x.txt`);
  assert.equal((await l.command(`type ${dir}\\sub\\x.txt`)).refusal.use_command, `type ${own.dir}\\sub\\x.txt`);
  assert.equal((await l.place.route('file_read', { path: link + '\\a.txt' }, { tier: 'read' })).args.path, path.join(own.dir, 'a.txt'));
  await l.done(); fs.unlinkSync(link);
});

test('git in the copy: shared things are refused, reading and restoring files is not', async () => {
  const dir = repo({ 'f.txt': 'f' }), h = helper(dir); await h.command('npm test');
  const verb = text => srv.subwsGitRefusal(text, h.node.isolation);
  for (const text of ['git stash', 'git stash pop', 'git push', 'npm test; git push origin main', 'git branch x', 'git branch -D main', 'git tag v1', 'git checkout -b x', 'git checkout main', 'git switch main',
    'git worktree add ../x', 'git -c a.b=c update-ref refs/heads/main HEAD', '& "C:\\Program Files\\Git\\bin\\git.exe" push']) assert.notEqual(verb(text), '', text);
  for (const text of ['git status', 'git stash list', 'git branch', 'git branch -a', 'git branch --show-current', 'git tag -l "v*"', 'git worktree list', 'git checkout -- f.txt', 'git checkout f.txt', 'git checkout HEAD -- .',
    'git diff', 'git log --oneline main', 'git commit -am "git push later"', 'git show main:f.txt', `git -C ${path.join(base, 'elsewhere')} push`, 'digit push']) assert.equal(verb(text), '', text);
  assert.equal((await h.command('pip install -e .')).refusal.code, 'own_workspace_install');
  await h.done();
});

test('installs: before the copy exists they run in the project; in the copy they do not write through the links', async () => {
  const dir = repo({ '.gitignore': 'node_modules/\n' }, { dirty: d => write(d, 'node_modules/dep/index.js', 'dep') });
  const h = helper(dir);
  assert.equal(await h.command('npm install'), null, 'the project gets the packages');
  assert.equal(h.node.isolation, undefined);
  const at = await h.command('npm test');
  assert.equal(read(at.dir, 'node_modules/dep/index.js'), 'dep');
  await h.command('npm install left-pad');
  assert.deepEqual(fs.readdirSync(path.join(at.dir, 'node_modules')), []);
  assert.equal(read(dir, 'node_modules/dep/index.js'), 'dep');
  write(at.dir, 'node_modules/left-pad/index.js', 'x');
  await h.done();
  assert.equal(h.node.isolation.status, 'clean'); assert.equal(has(dir, 'node_modules/left-pad'), false);
  assert.match(hooks.describe(h.node), /installed packages in its copy only/);
  for (const text of ['npm ci', 'yarn', 'pnpm i', 'pip install x', 'python -m venv .venv', 'cd a && npm.cmd install']) assert.ok(srv.SUBWS_INSTALL.test(text), text);
  for (const text of ['npm test', 'npm run install-check', 'yarn build', 'pnpm test', 'pip list']) assert.equal(srv.SUBWS_INSTALL.test(text), false, text);
});

test('a delete command in the copy never reaches the project through the links', { skip: !win }, async () => {
  const dir = repo({ '.gitignore': 'node_modules/\n' }, { dirty: d => write(d, 'node_modules/dep/index.js', 'dep') });
  for (const text of ['Remove-Item -Recurse -Force node_modules', 'Get-ChildItem | Remove-Item -Recurse -Force; echo *', 'git clean -fdx', 'cmd /c rmdir /s /q node_modules']) {
    const h = helper(dir, { id: 'd' + text.length });
    const at = await h.command('npm test'); await h.command(text);
    cp.spawnSync('powershell', ['-NoProfile', '-Command', text], { cwd: at.dir, windowsHide: true });
    assert.equal(read(dir, 'node_modules/dep/index.js'), 'dep', text);
    h.node.status = 'failed'; await h.place.finish({}); assert.equal(read(dir, 'node_modules/dep/index.js'), 'dep');
  }
});

test('reads from before the copy keep their stale mark', async () => {
  const dir = repo({ 's.txt': 's\n' }), one = helper(dir, { id: 'one' }), file = path.join(dir, 's.txt');
  one.place.files.readFile(file, one.place.files.version(), false, true);
  one.tracker.files('two').observe({ ok: true, op: 'modify' }, [file], 's');
  write(dir, 's.txt', 'changed by two\n');
  assert.equal(one.place.files.before('file_write', [file]).code, 'workspace_file_changed');
  const at = await one.command('npm test');
  assert.equal(one.place.files.before('file_write', [path.join(at.dir, 's.txt')])?.code, 'workspace_file_changed');
  assert.equal(one.place.files.before('file_write', [path.join(at.dir, 'a.txt')]), null);
  await one.done();
});

test('merge in the middle: the project gets the changes so far, the helper goes on from there', async () => {
  const dir = repo({ 'other.txt': 'o1\n', '.gitignore': 'dist/\n' }), before = userState(dir), h = helper(dir);
  assert.deepEqual(await h.place.mergeNow(), { ok: true, status: 'project' }, 'no folder of its own yet');
  const at = await h.command('npm test'), first = h.node.isolation.base;
  assert.deepEqual(await h.place.mergeNow(), { ok: true, status: 'clean' });
  assert.equal(h.node.isolation.base, first);
  await h.command('npm run build');
  write(at.dir, 'a.txt', 'ONE\ntwo\nthree\nfour\nfive\n'); write(at.dir, 'dist/out.js', 'b1'); write(at.dir, '.github/workflows/ci.yml', 'on: push\n');
  write(dir, 'a.txt', 'one\ntwo\nthree\nfour\nUSER\n'); write(dir, 'other.txt', 'o2\n');
  h.place.files.readFile(path.join(at.dir, 'other.txt'), h.place.files.version(), false, true);
  const out = await h.place.mergeNow();
  assert.equal(out.ok, true); assert.equal(out.status, 'partial'); assert.match(out.note, /now in the project/); assert.match(out.note, /ci\.yml/);
  assert.equal(read(dir, 'a.txt'), 'ONE\ntwo\nthree\nfour\nUSER\n'); assert.equal(read(dir, 'dist/out.js'), 'b1');
  assert.equal(read(at.dir, 'a.txt'), 'ONE\ntwo\nthree\nfour\nUSER\n', 'the copy holds the new state'); assert.equal(read(at.dir, 'other.txt'), 'o2\n');
  assert.equal(h.place.files.before('file_write', [path.join(at.dir, 'other.txt')])?.code, 'workspace_file_changed', 'a file that changed under the helper must be read again');
  assert.deepEqual(await h.place.mergeNow(), { ok: true, status: 'clean' }, 'nothing new: no work');
  // Same line again on the helper's side: only the new base makes this no conflict.
  await h.command('npm test'); write(at.dir, 'a.txt', 'ONE again\ntwo\nthree\nfour\nUSER\n'); write(at.dir, 'dist/out.js', 'b2 longer');
  assert.equal((await h.place.mergeNow()).ok, true); assert.equal(read(dir, 'a.txt'), 'ONE again\ntwo\nthree\nfour\nUSER\n'); assert.equal(read(dir, 'dist/out.js'), 'b2 longer');
  await h.done();
  assert.equal(h.node.isolation.status, 'partial'); assert.deepEqual(h.node.isolation.notMerged, [{ path: '.github/workflows/ci.yml', reason: 'protected' }], 'what was refused is still its change');
  assert.equal(h.node.isolation.mergedCount, 2); assert.deepEqual(userState(dir), before);
});

test('merge in the middle: everything landed and nothing after it is "merged", also when the helper is stopped later', async () => {
  const dir = repo(), h = helper(dir), at = await h.command('npm test');
  write(at.dir, 'a.txt', 'x\n'); assert.equal((await h.place.mergeNow()).status, 'merged');
  await h.done(); assert.equal(h.node.isolation.status, 'merged'); assert.match(hooks.describe(h.node), /1 file\(s\) were merged/);
  const two = helper(dir), own = await two.command('npm test'); write(own.dir, 'a.txt', 'y\n'); await two.place.mergeNow(); write(own.dir, 'b.txt', 'later\n');
  await two.place.finish({ stopped: true });
  assert.equal(two.node.isolation.status, 'stopped'); assert.equal(two.node.isolation.changed, 1); assert.equal(has(dir, 'b.txt'), false); assert.equal(read(dir, 'a.txt'), 'y\n');
  assert.match(hooks.describe(two.node), /1 file\(s\) had been merged/);
});

test('merge in the middle: a conflict is settled by the helper before the program is used; explicit worktree is not merged', async () => {
  const dir = repo(), h = helper(dir), at = await h.command('npm test');
  write(at.dir, 'a.txt', 'one\ntwo\nHELPER\nfour\nfive\n'); write(dir, 'a.txt', 'one\ntwo\nUSER\nfour\nfive\n');
  const refused = await h.place.mergeNow();
  assert.equal(refused.ok, false); assert.equal(refused.status, 'conflict'); assert.deepEqual(refused.conflicts, ['a.txt']); assert.match(read(at.dir, 'a.txt'), /<<<<<<< this copy/);
  assert.equal(read(dir, 'a.txt'), 'one\ntwo\nUSER\nfour\nfive\n');
  assert.equal((await h.place.mergeNow()).ok, false, 'still marked');
  await h.command('npm test'); write(at.dir, 'a.txt', 'one\ntwo\nHELPER+USER\nfour\nfive\n');
  assert.equal((await h.place.mergeNow()).status, 'merged'); assert.equal(read(dir, 'a.txt'), 'one\ntwo\nHELPER+USER\nfour\nfive\n');
  await h.done(); assert.equal(h.node.isolation.status, 'merged');
  const asked = helper(dir, { isolationMode: 'worktree' }); await asked.place.start(); write(asked.place.dir, 'a.txt', 'z\n');
  const waits = await asked.place.mergeNow(); assert.equal(waits.status, 'waits'); assert.match(waits.note, /does not see your changes/); assert.equal(read(dir, 'a.txt'), 'one\ntwo\nHELPER+USER\nfour\nfive\n');
  await asked.done();
});

test('connectors work on the project: no path is replaced, the project folder is locked, no folder is opened for them', async () => {
  const dir = repo(), h = helper(dir), bridge = { serverId: 'unreal-mcp', toolName: 'run_command' }, args = { command: 'stat fps', map: path.join(dir, 'Main.umap') };
  const call = extra => h.place.route('unreal-mcp__run_command', args, { bridge, tier: 'exec', ...extra });
  assert.equal(await call(), null); assert.equal(h.node.isolation, undefined, 'a connector call opens nothing');
  const at = await h.command('npm test'), out = await call();
  assert.equal(out.dir, dir); assert.equal(out.session, h.session); assert.deepEqual(out.args, args); assert.match(out.note, /works on the project folder itself/);
  assert.equal((await call()).note, undefined, 'said once');
  const held = folder => srv.inferToolResources('unreal-mcp__run_command', { command: 'x' }, bridge, folder, 'exec').map(spec => spec.type + ':' + spec.target);
  assert.deepEqual(held(out.dir), held(dir));
  const own = await h.place.route('ai-computer-control__run_command', { command: 'npm test' }, { bridge: { serverId: 'ai-computer-control', toolName: 'run_command' }, tier: 'exec' });
  assert.equal(own.dir, at.dir, 'the command tool of the built-in connector is a command like any other');
  await h.done();
});

test('Unreal and Unity projects: auto stays in the project, explicit worktree still opens', async () => {
  const open = (cwd, auto = true) => srv.subwsOpen({ cwd, auto, sessionId: 's', runId: 'r', nodeId: 'n' });
  const unreal = repo({ 'Game.uproject': '{}' }), unity = repo({ 'client/ProjectSettings/ProjectVersion.txt': 'm_EditorVersion: 6000.0\n' });
  for (const cwd of [unreal, path.join(unity, 'client')]) await assert.rejects(open(cwd), error => error.subws === 'editor_project');
  const iso = await open(unreal, false); assert.ok(has(iso.path, 'Game.uproject')); await srv.subwsRemove(iso);
  const h = helper(unreal); assert.equal(await h.command('npm test'), null); assert.equal(h.node.sharedReason, 'editor_project');
  assert.equal(srv.subwsSharedReason({ kind: 'orchestrate_agents' }, { task: 'x', engine: 'claude', resources: ['shared:unreal'] }, config), 'shared_program');
  assert.equal(srv.subwsSharedReason({ kind: 'orchestrate_agents' }, { task: 'x', engine: 'openai', resources: ['shared:unreal'] }, config), '');
});

test('stopped or failed: no merge; changes stay in the folder, an unchanged folder goes away', async () => {
  const dir = repo();
  for (const [stopped, status, want] of [[true, 'succeeded', 'stopped'], [false, 'failed', 'failed']]) {
    const h = helper(dir), at = await h.command('npm test');
    write(at.dir, 'a.txt', want + '\n'); h.node.status = status;
    await h.place.finish({ stopped });
    assert.equal(h.node.isolation.status, want); assert.equal(h.node.isolation.changed, 1); assert.ok(fs.existsSync(at.dir));
    assert.equal(read(dir, 'a.txt'), 'one\ntwo\nthree\nfour\nfive\n');
  }
  const idle = helper(dir), at = await idle.command('npm test'); idle.node.status = 'failed';
  await idle.place.finish({}); assert.equal(idle.node.isolation.status, 'clean'); assert.equal(fs.existsSync(at.dir), false);
});

test('a stop in the middle of the merge leaves the project as it was', async () => {
  const dir = repo(), ctrl = new AbortController(), h = helper(dir, { signal: ctrl.signal }), at = await h.command('npm test');
  write(at.dir, 'a.txt', 'x\n');
  const lease = await srv.acquireResourceLease('someone', [srv.normalizeAgentResource('workspace:' + dir, dir)]);
  setTimeout(() => ctrl.abort(), 300);
  await h.done(); srv.releaseResourceLease(lease);
  assert.equal(h.node.isolation.status, 'stopped'); assert.equal(read(dir, 'a.txt'), 'one\ntwo\nthree\nfour\nfive\n'); assert.ok(fs.existsSync(at.dir));
});

test('a retry goes on in the same folder and sees what the project got meanwhile', async () => {
  const dir = repo({ 'later.txt': '1\n' }), first = helper(dir), at = await first.command('npm test');
  write(at.dir, 'a.txt', 'half\n'); first.node.status = 'failed'; await first.place.finish({});
  assert.equal(hooks.keeps(first.node.isolation), true);
  write(dir, 'later.txt', '2\n');
  const again = helper(dir, { node: { isolation: first.node.isolation } });
  await again.place.start();
  assert.equal(again.place.dir, at.dir); assert.equal(read(at.dir, 'a.txt'), 'half\n'); assert.equal(read(at.dir, 'later.txt'), '2\n');
  assert.match(again.place.task('do it'), /your own copy/);
  write(at.dir, 'a.txt', 'whole\n'); await again.done();
  assert.equal(read(dir, 'a.txt'), 'whole\n'); assert.equal(again.node.isolation.status, 'merged');
});

test('explicit worktree: works in a dirty project, waits for the user, applying needs no commit', async () => {
  const dir = repo({}, { dirty: d => write(d, 'a.txt', 'one\ntwo\nthree\nfour\ndirty\n') }), before = userState(dir);
  const h = helper(dir, { isolationMode: 'worktree' });
  await h.place.start(); const own = h.place.dir;
  assert.equal(read(own, 'a.txt'), 'one\ntwo\nthree\nfour\ndirty\n');
  write(own, 'a.txt', 'ONE\ntwo\nthree\nfour\ndirty\n'); await h.done();
  assert.equal(h.node.isolation.status, 'ready'); assert.deepEqual(h.node.isolation.changeSummary, ['M a.txt']);
  assert.equal(read(dir, 'a.txt'), 'one\ntwo\nthree\nfour\ndirty\n');
  srv.activeAgentRuns.set(h.run.id, { run: h.run });
  const act = more => hooks.action({ sessionId: h.session.id, runId: h.run.id, nodeId: 'n1', action: 'merge', session: h.session, config, ...more });
  try { assert.equal((await act()).code, 'user_decides'); assert.equal((await act({ byUser: true })).status, 'merged'); } finally { srv.activeAgentRuns.delete(h.run.id); }
  assert.equal(read(dir, 'a.txt'), 'ONE\ntwo\nthree\nfour\ndirty\n'); assert.deepEqual(userState(dir), before);
  const plain = helper(path.join(base, 'plain'), { isolationMode: 'worktree' });
  await assert.rejects(plain.place.start(), /not a Git repository/);
});

// Such a folder has no record beside it and holds no ignored file of the project; only the run says so.
test('a copy that 3.1 opened while work data was encrypted is still brought back after the conversion', async () => {
  const dir = repo({ '.gitignore': 'notes/\n' }, { dirty: d => write(d, 'notes/mine.txt', 'mine') }), h = helper(dir, { isolationMode: 'worktree' });
  await h.place.start(); const own = h.place.dir, iso = h.node.isolation;
  fs.rmSync(path.join(own, 'notes'), { recursive: true }); fs.rmSync(srv.subwsMetaFile(own)); iso.bare = true;
  write(own, 'a.txt', 'ONE\ntwo\nthree\nfour\nfive\n'); write(own, 'notes/found.txt', 'by the helper'); await h.done();
  srv.activeAgentRuns.set(h.run.id, { run: h.run });
  try { assert.equal((await hooks.action({ sessionId: h.session.id, runId: h.run.id, nodeId: 'n1', action: 'merge', session: h.session, config, byUser: true })).status, 'merged'); } finally { srv.activeAgentRuns.delete(h.run.id); }
  assert.deepEqual([read(dir, 'a.txt').slice(0, 3), read(dir, 'notes/found.txt'), read(dir, 'notes/mine.txt')], ['ONE', 'by the helper', 'mine']);
});

test('left-over folders: 7 days, only recorded ones, never one in use or waiting for the user', async () => {
  const dir = repo(), old = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString();
  const make = async (id, mode) => {
    const h = helper(dir, { id, isolationMode: mode }); if (mode === 'worktree') await h.place.start(); else await h.command('npm test');
    const at = h.place.dir; write(at, 'a.txt', id); h.node.status = 'failed'; await h.place.finish({});
    const meta = JSON.parse(read('', srv.subwsMetaFile(at))); fs.writeFileSync(srv.subwsMetaFile(at), JSON.stringify({ ...meta, createdAt: old, usedAt: old })); return { ...h, at };
  };
  const gone = await make('gone', 'auto'), waits = await make('waits', 'worktree'), live = await make('live', 'auto'), fresh = helper(dir); const now = (await fresh.command('npm test')).dir;
  const foreign = path.join(srv.paths.agentWorktrees, 'run_x-n-a1'); fs.mkdirSync(foreign);
  const run = { ...gone.run, status: 'succeeded' }; await srv.saveAgentRun(run);
  const own = async (h, id) => { fs.writeFileSync(srv.subwsMetaFile(h.at), JSON.stringify({ ...JSON.parse(fs.readFileSync(srv.subwsMetaFile(h.at))), runId: id })); await srv.saveAgentRun({ ...h.run, id, status: 'succeeded' }); };
  await own(waits, 'run_waits');
  srv.activeAgentRuns.set('live', { run: { nodes: [live.node] } }); const file = srv.subwsMetaFile(live.at); fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file)), runId: 'live' }));
  try { await hooks.sweep(); } finally { srv.activeAgentRuns.delete('live'); }
  assert.deepEqual([gone.at, waits.at, live.at, now, foreign].map(at => fs.existsSync(at)), [false, true, true, true, true]);
  assert.equal((await srv.readAgentRunSnapshot(run.sessionId, run.id)).nodes[0].isolation.status, 'expired');
  // Nobody can decide about a folder whose run was deleted.
  fs.unlinkSync(srv.agentRunFile(waits.run.sessionId, 'run_waits')); await hooks.sweep(); assert.equal(fs.existsSync(waits.at), false);
  await fresh.done();
});

test('with the switch off nothing is opened', async () => {
  assert.equal(srv.defaultAgentIsolation({ agentSubWorkspacesV1: false }), 'none'); assert.equal(srv.defaultAgentIsolation({}), 'auto');
  const dir = repo(), h = helper(dir); config.agentSubWorkspacesV1 = false;
  try { const off = helper(dir); assert.equal(await off.command('npm test'), null); assert.equal(off.node.isolation, undefined); assert.equal(off.node.sharedReason, undefined); } finally { config.agentSubWorkspacesV1 = true; }
  assert.ok(h);
});
