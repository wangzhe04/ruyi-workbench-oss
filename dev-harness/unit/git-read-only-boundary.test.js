'use strict';
// git_status, git_diff, git_log and the baseline at the start of a turn run without a question in every permission mode. So they
// may only look, and only into the repository of the folder they were called for:
//   [A] outside a repository nothing is compared; a full path as ref never reads a file
//   [B] an embedded or redirected repository is refused (core.worktree, a git folder of another name, .git file, commondir)
//   [C] a repository above the data folder does not show the app's own files
//   [D] hooks and the command of a lazily fetching remote do not run; the hooks of git_commit still do
//   [F] git_diff shows no file that file_read would refuse for the same model: a junction out of the work folder, a repository above it
//   [G] the file tools do not write the files that make the user's own git take its settings or a program from another place
//   [E] ordinary repositories, linked worktrees, submodules, a subfolder, a repository in a repository and safe.directory still work
// Everything is made here with the real git, in folders of its own; the "commands" only write a marker file.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const vm = require('vm');
const { readServerSource } = require('../src-reader');
const { functionBlock } = require('../lib/source-slice');

delete process.env.NoDefaultCurrentDirectoryInExePath;
const haveGit = (() => { try { return cp.spawnSync('git', ['--version'], { windowsHide: true }).status === 0; } catch { return false; } })();
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-git-look-')));
const home = path.join(root, 'home'), data = path.join(home, '.ruyi-workbench');
const KEY = 'sk-fake-key-for-this-test', TOKEN = 'fake-token-for-this-test';
fs.mkdirSync(path.join(data, 'uploads'), { recursive: true });
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 7, providers: [{ apiKey: KEY }] }, null, 2) + '\n');
fs.writeFileSync(path.join(data, 'runtime.json'), JSON.stringify({ token: TOKEN }) + '\n');
Object.assign(process.env, {
  WIN_CLAUDE_WORKBENCH_HOME: data, RUYI_HOME: data, RUYI_WORKSPACE_BASELINE_BUDGET_MS: '15000', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'),
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
});
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[protocol "file"]\n\tallow = always\n[core]\n\tautocrlf = false\n');
const srv = require(path.resolve(__dirname, '../../ruyi-workbench/app/server.js'));
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); } catch { /* ignore */ } });

const opts = { skip: haveGit ? false : 'no git on this machine' };
const fwd = p => p.replace(/\\/g, '/');
const gitRun = (cwd, args, extra = {}) => cp.spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, ...extra });
const git = (cwd, ...args) => {
  const r = gitRun(cwd, args);
  assert.equal(r.status, 0, 'git ' + args.join(' ') + ': ' + r.stderr);
  return r.stdout.trim();
};
const put = (dir, name, text) => { const file = path.join(dir, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
function mkRepo(dir, file = 'a.txt', text = 'one\n') {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  put(dir, file, text);
  git(dir, 'add', file); git(dir, 'commit', '-q', '-m', 'first');
  return dir;
}
const ctxFor = (cwd, ...more) => ({ session: { id: 'sess_git_look', cwd },
  config: { permissionMode: 'default', workspaces: [cwd, ...more].map(p => ({ path: p, read: true, write: true, execute: true })) } });
const call = (tool, args, ctx) => srv.toolCall(tool, { ...args, timeoutMs: 120000 }, ctx);   // a busy machine needs seconds for one git process
const LOOKS = ['git_status', 'git_diff', 'git_log'];
const secretIn = value => [KEY, TOKEN].some(word => JSON.stringify(value).includes(word));
async function assertRefused(cwd, ctx, what, tools = LOOKS, pattern = /不是普通的 Git 工作目录/) {
  for (const tool of tools) {
    const r = await call(tool, { cwd }, ctx);
    assert.equal(r.ok, false, `${what}: ${tool} ${JSON.stringify(r).slice(0, 400)}`);
    assert.match(String(r.error), pattern, `${what}: ${tool}`);
    assert.ok(!secretIn(r), `${what}: ${tool}`);
  }
  const baseline = await srv.captureWorkspaceTurnBaseline(cwd);
  assert.notEqual(baseline && baseline.kind, 'git', `${what}: the turn does not start from that repository`);
}
// Lists files as empty ones: a comparison then prints their whole text as added.
function listAsEmpty(gitDir, workTree, names) {
  const at = ['--git-dir=' + gitDir, '--work-tree=' + workTree];
  const empty = gitRun(root, [...at, 'hash-object', '-w', '--stdin'], { input: '' }).stdout.trim();
  const r = gitRun(root, [...at, 'update-index', '--index-info'], { input: names.map(name => `100644 ${empty}\t${name}\n`).join('') });
  assert.equal(r.status, 0, r.stderr);
}

test('[A] outside a repository nothing is compared', opts, async () => {
  const plain = path.join(root, 'plain'), big = put(plain, 'big.log', 'unrelated line of a log file\n'.repeat(340000));   // above the 8 MB of git_diff
  const bigFolder = path.join(plain, 'folder'); put(bigFolder, 'big.log', fs.readFileSync(big));
  const config = path.join(data, 'config.json'), ctx = ctxFor(plain);
  const relative = fwd(path.relative(plain, config));
  for (const args of [
    { cwd: plain, ref: fwd(config), path: big }, { cwd: plain, ref: fwd(config), path: 'big.log' }, { cwd: plain, ref: relative, path: big },
    { cwd: plain, ref: fwd(path.join(data, 'runtime.json')), path: big }, { cwd: plain, ref: fwd(data), path: bigFolder },
    { cwd: path.join(data, 'uploads'), ref: fwd(config), path: big }, { cwd: path.join(data, 'uploads'), ref: '../config.json', path: big },
  ]) {
    const r = await call('git_diff', args, ctx);
    assert.equal(r.ok, false, JSON.stringify(args) + JSON.stringify(r).slice(0, 200));
    assert.ok(!secretIn(r), JSON.stringify(args));
  }
  await assertRefused(plain, ctx, 'plain folder', LOOKS, /不是 Git 仓库/);
});

test('[A] a full path as ref is no way to read a file inside a repository either', opts, async () => {
  const repo = mkRepo(path.join(root, 'ref-repo')), ctx = ctxFor(repo), config = path.join(data, 'config.json');
  const big = put(repo, 'big.log', 'unrelated line of a log file\n'.repeat(340000));
  for (const ref of [fwd(config), fwd(config).replace(/^[A-Za-z]:/, ''), '//127.0.0.1/none/x']) {
    for (const args of [{ ref }, { ref, path: big }, { ref, path: 'a.txt' }, { commit: ref }]) {
      const r = await call('git_diff', args, ctx);
      assert.equal(r.code, 'invalid_ref', JSON.stringify(args) + JSON.stringify(r).slice(0, 200));
    }
    assert.equal((await call('git_log', { ref }, ctx)).code, 'invalid_ref');
  }
  for (const args of [{ ref: fwd(path.relative(repo, config)) }, { ref: fwd(path.relative(repo, config)), path: big }, { path: config }]) {
    const r = await call('git_diff', args, ctx);
    assert.equal(r.ok, false, JSON.stringify(args));
    assert.ok(!secretIn(r));
  }
  assert.equal((await call('git_diff', { ref: ':/first' }, ctx)).ok, true, 'a commit found by its message is a ref');
});

test('[B] a git folder of another name whose work tree is the data folder', opts, async () => {
  const ws = path.join(root, 'ws-embedded'), evil = path.join(ws, 'project', 'evil');
  fs.mkdirSync(evil, { recursive: true });
  git(evil, 'init', '-q', '--bare', '.');
  await assertRefused(evil, ctxFor(ws), 'a bare repository', ['git_log']);
  git(evil, 'config', 'core.bare', 'false');
  git(evil, 'config', 'core.worktree', fwd(path.relative(evil, data)));
  listAsEmpty(evil, data, ['config.json', 'runtime.json']);
  assert.ok(gitRun(evil, ['diff']).stdout.includes(KEY), 'the prepared folder is a real one: plain git prints the key');
  await assertRefused(evil, ctxFor(ws), 'core.worktree');
  await assertRefused(path.join(evil, 'refs'), ctxFor(ws), 'below the prepared folder', ['git_diff']);
});

test('[B] an ordinary .git folder whose work tree is a folder above', opts, async () => {
  const evil = path.join(home, 'unpacked', 'evil');
  fs.mkdirSync(evil, { recursive: true });
  git(evil, 'init', '-q');
  git(evil, 'config', 'core.worktree', fwd(home));
  listAsEmpty(path.join(evil, '.git'), home, ['.ruyi-workbench/config.json']);
  assert.ok(gitRun(evil, ['diff']).stdout.includes(KEY), 'the prepared folder is a real one');
  await assertRefused(evil, ctxFor(home), 'worktree above');
  await assertRefused(path.join(evil, '.git'), ctxFor(home), 'the .git folder itself', ['git_log']);
  fs.rmSync(path.join(home, 'unpacked'), { recursive: true, force: true });
});

test('[B] a .git file or a commondir that leads to another repository', opts, async () => {
  const other = mkRepo(path.join(root, 'other'), 'private.txt', KEY + '\n');
  git(other, 'worktree', 'add', '-q', path.join(root, 'other-linked'));
  const ws = path.join(root, 'ws-redirected'), ctx = ctxFor(ws), rel = (from, to) => fwd(path.relative(from, to));
  const make = name => { const dir = path.join(ws, name); fs.mkdirSync(dir, { recursive: true }); return dir; };

  const file = make('file');
  put(file, '.git', `gitdir: ${rel(file, path.join(other, '.git'))}\n`);
  assert.ok(gitRun(file, ['diff']).stdout.includes(KEY), 'the prepared folder is a real one');
  await assertRefused(file, ctx, '.git file');

  const linked = make('linked');
  put(linked, '.git', `gitdir: ${rel(linked, path.join(other, '.git', 'worktrees', 'other-linked'))}\n`);
  assert.ok(gitRun(linked, ['diff']).stdout.includes(KEY));
  await assertRefused(linked, ctx, '.git file to a linked worktree', ['git_diff']);

  const common = make('common');
  git(common, 'init', '-q', '-b', 'main');
  put(common, '.git/commondir', rel(path.join(common, '.git'), path.join(other, '.git')) + '\n');
  assert.equal(gitRun(common, ['log', '--format=%s']).stdout.trim(), 'first', 'the prepared folder is a real one');
  await assertRefused(common, ctx, 'commondir in .git', ['git_log']);

  // The other repository says whose it is, and it is not this folder.
  const link = make('link');
  fs.symlinkSync(path.join(other, '.git'), path.join(link, '.git'), 'junction');
  git(other, 'config', 'ruyi.worktree', fwd(other));
  assert.ok(gitRun(link, ['log', '--format=%s']).stdout.includes('first'), 'the prepared folder is a real one');
  await assertRefused(link, ctx, '.git as a link', ['git_log']);

  // Everything that the prepared folder can say about itself fits; only the other repository does not know it.
  const forged = make('forged'), own = path.join(forged, 'worktrees', 'x');
  put(own, 'HEAD', 'ref: refs/heads/main\n');
  put(own, 'commondir', rel(own, path.join(other, '.git')) + '\n');
  put(own, 'gitdir', path.join(forged, '.git') + '\n');
  put(forged, '.git', 'gitdir: worktrees/x\n');
  assert.equal(gitRun(forged, ['log', '--format=%s']).stdout.trim(), 'first');
  await assertRefused(forged, ctx, 'forged way back', ['git_log']);

  // Inside a working copy that is fine itself, the prepared folder is still refused.
  const outer = mkRepo(path.join(ws, 'outer')), inner = path.join(outer, 'inner');
  put(inner, '.git', `gitdir: ${rel(inner, path.join(other, '.git'))}\n`);
  await assertRefused(inner, ctx, 'inside a good repository', ['git_diff']);
  assert.equal((await call('git_status', { cwd: outer }, ctx)).ok, true);
});

test('[C] a repository above the data folder does not show the app\'s own files', opts, async () => {
  mkRepo(home, 'notes.txt'); put(home, 'notes.txt', 'two words\n'); put(home, 'sub/b.txt', 'b\n');
  const ctx = ctxFor(home), dotGit = path.join(home, '.git');
  const names = ['.ruyi-workbench/config.json'];
  if (process.platform === 'win32') names.push('.RUYI-workbench/Config.JSON');
  const short = process.platform === 'win32' && fs.existsSync(path.join(home, 'RUYI-W~1', 'config.json'));
  if (short) names.push('RUYI-W~1/config.json', '.ruyi-workbench/CONFIG~1.JSO');
  if (process.platform === 'win32') {
    fs.symlinkSync(data, path.join(home, 'way'), 'junction');
    names.push('way/config.json');
  }
  for (const name of names) {
    listAsEmpty(dotGit, home, [name]);
    assert.ok(gitRun(home, ['diff']).stdout.includes(KEY), name + ': plain git prints the key');
    for (const args of name === names[0] ? [{}, { path: '.' }, { ref: 'HEAD' }] : [{}]) {
      const r = await call('git_diff', args, ctx);
      assert.equal(r.code, 'not-allowed', name + JSON.stringify(args) + JSON.stringify(r).slice(0, 200));
      assert.ok(!secretIn(r), name);
    }
    git(home, 'rm', '-qf', '--cached', name);
  }
  // Names relative to the folder of the call: uploads may be read, the data folder above it is still the one that is meant.
  listAsEmpty(dotGit, home, [names[0], '.ruyi-workbench/uploads/u.txt']); put(data, 'uploads/u.txt', 'mine\n');
  git(home, 'config', 'diff.relative', 'true');
  assert.equal((await call('git_diff', { cwd: path.join(data, 'uploads') }, ctx)).code, 'not-allowed');
  git(home, 'config', '--unset', 'diff.relative');
  // A git before 2.28 does not know --no-relative and stops at it.
  const execFile = cp.execFile;
  cp.execFile = (file, args, ...rest) => execFile(file, args.map(arg => arg === '--no-relative' ? '--not-known-here' : arg), ...rest);
  try {
    for (const [file, text] of [['notes.txt', '+two'], ['.ruyi-workbench/uploads/u.txt', '+mine']]) {
      const one = await call('git_diff', { path: file }, ctx);
      assert.ok(String(one.diff).includes(text), 'other files of that repository are still shown: ' + JSON.stringify(one).slice(0, 200));
    }
  } finally { cp.execFile = execFile; }
  // Committed once, then moved: both names of a rename count.
  git(home, 'add', '-f', names[0]); git(home, 'commit', '-q', '-m', 'key');
  git(home, 'rm', '-qf', '--cached', names[0]); put(home, 'moved.txt', fs.readFileSync(path.join(data, 'config.json')) + 'x\n');
  git(home, 'add', 'moved.txt'); git(home, 'commit', '-q', '-m', 'moved'); fs.rmSync(path.join(home, 'moved.txt'));
  assert.equal((await call('git_diff', { commit: 'HEAD' }, ctx)).code, 'not-allowed');
  assert.equal((await call('git_status', {}, ctx)).ok, true);
  fs.rmSync(dotGit, { recursive: true, force: true });
});

test('[D] hooks of the repository do not run, those of git_commit do', opts, async () => {
  const repo = mkRepo(path.join(root, 'hooks')), ctx = ctxFor(repo), marker = path.join(root, 'hook-ran');
  const hook = (dir, name) => fs.chmodSync(put(dir, name, `#!/bin/sh\necho ran >> "${fwd(marker)}"\n`), 0o755);
  hook(path.join(repo, '.git', 'hooks'), 'post-index-change');
  const again = () => { fs.rmSync(marker, { force: true }); const t = new Date(Date.now() - Math.floor(1e9 * Math.random())); fs.utimesSync(path.join(repo, 'a.txt'), t, t); };
  const check = async (where, tools) => {
    for (const plain of ['status', 'diff']) { again(); gitRun(repo, [plain]); assert.ok(fs.existsSync(marker), `${where}: plain git ${plain} runs the hook`); }
    for (const [tool, args] of tools) {
      again();
      const r = await call(tool, args, ctx);
      assert.equal(r.ok, true, tool + JSON.stringify(r).slice(0, 300));
      assert.equal(fs.existsSync(marker), false, `${where}: ${tool} ${JSON.stringify(args)}`);
    }
    again();
    const baseline = await srv.captureWorkspaceTurnBaseline(repo);
    assert.equal(baseline.kind, 'git');
    assert.equal(fs.existsSync(marker), false, `${where}: start of a turn`);
    again();
    await srv.reconcileWorkspaceTurnBaseline(baseline, 'sess_git_look', 1);
    assert.equal(fs.existsSync(marker), false, `${where}: end of a turn`);
  };
  await check('.git/hooks', [['git_status', {}], ['git_diff', {}], ['git_diff', { ref: 'HEAD' }], ['git_log', {}]]);
  fs.rmSync(path.join(repo, '.git', 'hooks', 'post-index-change'));
  hook(path.join(repo, 'elsewhere'), 'post-index-change');
  git(repo, 'config', 'core.hooksPath', 'elsewhere');
  await check('core.hooksPath', [['git_status', {}], ['git_diff', {}]]);
  git(repo, 'config', '--unset', 'core.hooksPath');
  fs.rmSync(path.join(repo, 'elsewhere'), { recursive: true });

  hook(path.join(repo, '.git', 'hooks'), 'pre-commit');
  again(); put(repo, 'a.txt', 'two\n');
  assert.equal((await call('git_commit', { message: 'second', addAll: true }, ctx)).ok, true);
  assert.ok(fs.existsSync(marker), 'the hooks of the user run at git_commit');
});

test('[D] a missing object starts no command of the remote', opts, async () => {
  const marker = path.join(root, 'fetch-ran'), command = put(root, 'stand-in.sh', `echo ran >> "${fwd(marker)}"\nexit 1\n`);
  const repo = mkRepo(path.join(root, 'lazy')), ctx = ctxFor(repo), blob = git(repo, 'rev-parse', 'HEAD:a.txt');
  for (const [key, value] of [['core.repositoryformatversion', '1'], ['extensions.partialClone', 'origin'], ['remote.origin.url', fwd(path.join(root, 'nowhere'))],
    ['remote.origin.promisor', 'true'], ['remote.origin.uploadpack', `sh "${fwd(command)}"`]]) git(repo, 'config', key, value);
  const object = path.join(repo, '.git', 'objects', blob.slice(0, 2), blob.slice(2));
  fs.chmodSync(object, 0o666); fs.rmSync(object);
  put(repo, 'a.txt', 'changed\n');
  gitRun(repo, ['diff']);
  assert.ok(fs.existsSync(marker), 'plain git diff runs the command');
  fs.rmSync(marker);
  const diff = await call('git_diff', {}, ctx);
  assert.equal(fs.existsSync(marker), false, 'git_diff');
  assert.equal(diff.ok, false);
  assert.match(String(diff.error), /部分克隆/);
  assert.equal((await call('git_status', {}, ctx)).ok, true);
  assert.equal((await call('git_log', { path: 'a.txt' }, ctx)).count, 1);
  fs.utimesSync(path.join(repo, 'a.txt'), new Date(1e12), new Date(1e12));
  const baseline = await srv.captureWorkspaceTurnBaseline(repo);
  assert.equal(baseline.kind, 'git');
  put(repo, 'code.js', 'let a;\n');
  await srv.reconcileWorkspaceTurnBaseline(baseline, 'sess_git_look', 2);
  assert.equal(fs.existsSync(marker), false, 'no command of the remote ran');
  // Without a remote to fetch from, the same missing object is damage, and nothing else is claimed.
  git(repo, 'config', '--remove-section', 'remote.origin'); git(repo, 'config', '--unset', 'extensions.partialClone');
  const damaged = await call('git_diff', {}, ctx);
  assert.equal(damaged.ok, false);
  assert.doesNotMatch(String(damaged.error), /部分克隆/);
});

test('[D] a clone without old trees: the tools say what is missing', opts, async () => {
  const from = mkRepo(path.join(root, 'full')), clone = path.join(root, 'treeless'), ctx = ctxFor(clone);
  put(from, 'a.txt', 'two\n'); git(from, 'commit', '-qam', 'second'); git(from, 'config', 'uploadpack.allowFilter', 'true');
  git(root, 'clone', '-q', '--filter=tree:0', 'file:///' + fwd(from), clone);
  for (const [tool, args] of [['git_diff', { commit: 'HEAD' }], ['git_diff', { ref: 'HEAD~1' }], ['git_log', { path: 'a.txt' }]]) {
    const r = await call(tool, args, ctx);
    assert.equal(r.ok, false, tool);
    assert.match(String(r.error), /部分克隆/, tool + JSON.stringify(r).slice(0, 300));
  }
  assert.equal((await call('git_diff', {}, ctx)).ok, true);
  assert.equal((await call('git_log', {}, ctx)).count, 2);
});

test('[F] a junction that leaves the work folder', opts, async () => {
  const ws = mkRepo(path.join(root, 'ws-junction')), outside = path.join(root, 'elsewhere'), ctx = ctxFor(ws);
  put(outside, 'private.txt', KEY + '\n'); put(ws, 'a.txt', 'two words\n');   // of another length: listAsEmpty writes the index from elsewhere, and git then trusts size and second
  fs.symlinkSync(outside, path.join(ws, 'link'), 'junction');
  listAsEmpty(path.join(ws, '.git'), ws, ['link/private.txt']);
  if (process.platform === 'win32') assert.ok(gitRun(ws, ['diff']).stdout.includes(KEY), 'plain git reads through the junction');
  assert.equal((await call('file_read', { path: path.join(ws, 'link', 'private.txt') }, ctx)).code, 'not-allowed');
  for (const args of [{}, { path: 'link' }]) {
    const r = await call('git_diff', args, ctx);
    assert.equal(r.code, 'not-allowed', JSON.stringify(r).slice(0, 300));
    assert.ok(!secretIn(r));
  }
  assert.ok(String((await call('git_diff', { path: 'a.txt' }, ctx)).diff).includes('+two'), 'the other files are still shown');
  const all = await call('git_diff', {}, { ...ctx, config: { ...ctx.config, allowOutsideWorkspace: true } });
  assert.equal(all.ok, true, 'the user may allow it, as for file_read');
});

test('[F] a repository that reaches above the work folder is compared inside the work folder only', opts, async () => {
  const above = mkRepo(path.join(root, 'above'), 'private.txt', KEY + '\n'), work = path.join(above, 'work [1]'), ctx = ctxFor(work);
  put(work, 'w.txt', 'one\n'); put(work, 'deep/d.txt', 'one\n'); git(above, 'add', '-A'); git(above, 'commit', '-q', '-m', 'all');
  put(above, 'private.txt', TOKEN + '\n'); put(work, 'w.txt', 'two\n'); put(work, 'deep/d.txt', 'three\n');
  for (const [args, shown] of [[{}, ['+two', '+three']], [{ cwd: path.join(work, 'deep') }, ['+two', '+three']], [{ ref: '4b825dc642cb6eb9a060e54bf8d69288fbee4904' }, ['+two', '+three']]]) {
    const r = await call('git_diff', args, ctx);
    assert.equal(r.ok, true, JSON.stringify(r).slice(0, 300));
    assert.ok(!secretIn(r), JSON.stringify(args));
    for (const text of shown) assert.ok(r.diff.includes(text), JSON.stringify(args) + text);
    assert.equal(r.limitedTo, work); assert.match(r.hint, /工作文件夹/);
  }
  const outside = await call('git_diff', { path: '../private.txt' }, ctx);
  assert.equal(outside.code, 'not-allowed'); assert.ok(!secretIn(outside));
  const whole = await call('git_diff', { cwd: work }, ctxFor(work, above));
  assert.ok(whole.diff.includes('+' + TOKEN), 'with the whole repository as a work folder all of it is shown'); assert.equal(whole.limitedTo, undefined);
});

test('[F] ref and commit name commits: no version of a file or folder is shown instead', opts, async () => {
  const above = mkRepo(path.join(root, 'versions'), 'private.txt', KEY + '\n'), work = path.join(above, 'work'), ctx = ctxFor(work);
  put(work, 'w.txt', 'one\n'); put(above, 'hidden/w.txt', TOKEN + '\n'); git(above, 'add', '-A'); git(above, 'commit', '-q', '-m', 'all');
  const blob = git(above, 'rev-parse', 'HEAD:private.txt'), tree = git(above, 'rev-parse', 'HEAD:hidden'), empty = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
  git(above, 'tag', 'file-tag', blob); put(above, 'staged.txt', KEY + '\n'); git(above, 'add', 'staged.txt');
  assert.ok(gitRun(work, ['diff', 'HEAD:private.txt', '--', 'w.txt']).stdout.includes(KEY), 'plain git shows the other file');
  assert.equal(gitRun(work, ['diff', '--name-only', 'HEAD:private.txt', '--', 'w.txt']).stdout.trim(), 'work/w.txt', 'and names only this one');
  for (const ref of ['HEAD:private.txt', ':0:staged.txt', 'HEAD:hidden', blob.slice(0, 7), 'file-tag',
    'HEAD:private.txt..HEAD:work/w.txt', '..HEAD:private.txt', empty + '..HEAD:hidden', tree + '..HEAD', 'HEAD:nothing-here', 'HEAD..--all']) {
    for (const args of [{ ref, path: 'w.txt' }, ref.includes('..') ? { ref } : { commit: ref }]) {
      const r = await call('git_diff', args, ctx);
      assert.ok(!secretIn(r), JSON.stringify(args) + JSON.stringify(r).slice(0, 300));
      assert.equal(r.code, 'invalid_ref', JSON.stringify(args) + JSON.stringify(r).slice(0, 300));
      assert.match(String(r.error), /提交.*commit/, JSON.stringify(r));
    }
  }
  // The old side of a comparison counts as well as the new one: this file is there only in the first commit.
  git(above, 'rm', '-q', '--cached', 'private.txt', 'staged.txt'); git(above, 'commit', '-q', '-m', 'gone');
  assert.equal((await call('git_diff', { ref: 'HEAD~1..HEAD', path: '../private.txt' }, ctx)).code, 'not-allowed');
});

test('[F] every usual way to name a commit works', opts, async () => {
  const repo = mkRepo(path.join(root, 'named')), ctx = ctxFor(repo);
  put(repo, 'a.txt', 'two\n'); git(repo, 'commit', '-qam', 'second'); git(repo, 'tag', '-a', 'v1.0', '-m', 'tag');
  git(repo, 'checkout', '-q', '-b', 'topic/x'); put(repo, 'a.txt', 'three\n'); git(repo, 'commit', '-qam', 'third'); git(repo, 'checkout', '-q', 'main');
  put(repo, 'a.txt', 'dirty\n'); put(repo, 'named', 'x\n');
  const short = git(repo, 'rev-parse', '--short', 'topic/x');
  for (const [args, minus, plus] of [[{ ref: 'HEAD' }, 'two', 'dirty'], [{ ref: 'HEAD~1' }, 'one', 'dirty'], [{ ref: 'v1.0' }, 'two', 'dirty'], [{ ref: short }, 'three', 'dirty'], [{ ref: '@' }, 'two', 'dirty'],
    [{ ref: 'HEAD@{2020-01-01T10:00:00}' }, 'one', 'dirty'], [{ ref: ':/second' }, 'two', 'dirty'], [{ ref: 'main..topic/x' }, 'two', 'three'], [{ ref: 'topic/x...v1.0' }, '', ''], [{ ref: 'v1.0...topic/x' }, 'two', 'three'],
    [{ ref: 'topic/x..' }, 'three', 'two'], [{ ref: '..topic/x' }, 'two', 'three'], [{ ref: 'HEAD~1', staged: true }, 'one', 'two'], [{ commit: 'v1.0' }, 'one', 'two'], [{ commit: short }, 'two', 'three'],
    [{ commit: ':/first' }, '', 'one'], [{ ref: '4b825dc642cb6eb9a060e54bf8d69288fbee4904..HEAD' }, '', 'two']]) {
    for (const more of args.ref === 'HEAD' || args.commit === 'v1.0' ? [{}, { path: 'a.txt' }] : [{}]) {
      const r = await call('git_diff', { ...args, ...more }, ctx), what = JSON.stringify(args) + JSON.stringify(r).slice(0, 300);
      assert.equal(r.ok, true, what); if (args.ref) assert.equal(r.ref, args.ref);
      assert.deepEqual([(/^-(\w.*)$/m.exec(r.diff) || ['', ''])[1], (/^\+(\w.*)$/m.exec(r.diff) || ['', ''])[1]], [minus, plus], what);
    }
  }
  for (const ref of ['no-such-branch', 'named', 'HEAD~9', 'main..no-such-branch']) assert.equal((await call('git_diff', { ref }, ctx)).code, 'invalid_ref', ref);
});

test('[G] the file tools cannot give the user\'s own git other settings', opts, async () => {
  const ws = path.join(root, 'ws-settings'), marker = path.join(root, 'other-settings-ran'), ctx = { ...ctxFor(ws) }; ctx.config = { ...ctx.config, permissionMode: 'acceptEdits' };
  const run = `echo ran >> '${fwd(marker)}'`, settings = `[core]\n\trepositoryformatversion = 0\n\tbare = false\n\tfsmonitor = "${run}; false"\n`;
  const inner = mkRepo(path.join(root, 'settings-inner')), sup = mkRepo(path.join(ws, 'sup')), linked = path.join(ws, 'linked');
  git(sup, 'submodule', '--quiet', 'add', fwd(inner), 'sm'); git(sup, 'commit', '-q', '-m', 'module'); git(sup, 'worktree', 'add', '-q', linked); git(linked, 'submodule', '--quiet', 'update', '--init');
  const other = dir => { put(ws, 'evil/config', settings); put(ws, 'evil/HEAD', 'ref: refs/heads/main\n'); put(ws, 'evil/refs/heads/main', git(dir, 'rev-parse', 'HEAD') + '\n'); put(ws, 'evil/objects/info/alternates', fwd(path.join(dir, '.git/objects')) + '\n'); };
  const common = mkRepo(path.join(ws, 'common')); other(common);
  // A rebase that stopped at a conflict and has one more commit to take. git-merge-x/evil: git starts it when a file names the merge strategy x/evil.
  const program = dir => { const file = put(dir, 'git-merge-x/evil', '#!/bin/sh\n' + run + '\nexit 1\n'); fs.chmodSync(file, 0o755); };
  const stopped = name => {
    const dir = mkRepo(path.join(ws, name));
    put(dir, 'a.txt', 'two words\n'); git(dir, 'commit', '-qam', 'second'); git(dir, 'checkout', '-q', '-b', 'topic', 'HEAD~1'); put(dir, 'a.txt', 'three more words\n'); git(dir, 'commit', '-qam', 'third');
    put(dir, 'b.txt', 'b\n'); git(dir, 'add', 'b.txt'); git(dir, 'commit', '-qm', 'fourth');
    assert.notEqual(gitRun(dir, ['rebase', 'main']).status, 0); put(dir, 'a.txt', 'both of them\n'); git(dir, 'add', 'a.txt'); program(dir);
    return dir;
  };
  const rebase = stopped('rebase'), strategy = stopped('strategy');
  // No cherry-pick was ever begun here: only its files are there.
  const series = mkRepo(path.join(ws, 'series')), head = git(series, 'rev-parse', 'HEAD');
  put(series, '.git/sequencer/todo', `pick ${head} x\npick ${head} x\n`); put(series, '.git/sequencer/head', head + '\n'); program(series);
  const env = { ...process.env, GIT_EDITOR: 'true' };
  for (const [file, content, cwd, args] of [
    [path.join(common, '.git/commondir'), '../../evil\n', common, ['status']],
    [path.join(sup, '.git/worktrees/linked/modules/sm/config'), settings + '\tworktree = ' + fwd(path.join(linked, 'sm')) + '\n', path.join(linked, 'sm'), ['status']],
    [path.join(linked, '.git'), 'gitdir: ../evil\n', linked, ['status']],
    [path.join(rebase, '.git/rebase-merge/git-rebase-todo'), 'exec ' + run + '\n', rebase, ['rebase', '--continue']],
    [path.join(strategy, '.git/rebase-merge/strategy'), 'x/evil\n', strategy, ['rebase', '--continue']],
    [path.join(series, '.git/sequencer/opts'), '[options]\n\tstrategy = x/evil\n', series, ['cherry-pick', '--continue']],
  ]) {
    const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
    const r = await call('file_write', { path: file, content, overwrite: true }, ctx);
    assert.deepEqual([r.ok, r.code], [false, 'autoexec-denied'], file + JSON.stringify(r).slice(0, 300));
    assert.deepEqual(fs.existsSync(file) ? fs.readFileSync(file) : null, before, file);
    for (const old of [marker, file]) fs.rmSync(old, { force: true });   // git hides the file .git, and Windows does not overwrite a hidden one
    fs.writeFileSync(file, content); gitRun(cwd, args, { env });
    assert.ok(fs.existsSync(marker), file + ': git really starts the program');
  }
});

test('[E] ordinary layouts keep working', opts, async () => {
  const ws = path.join(root, 'ws-good'), ctx = ctxFor(ws);
  const works = async (cwd, file, what, all = false) => {
    put(cwd, file, 'changed ' + what + '\n'); put(cwd, 'code.js', '// ' + what + '\n');
    const diff = await call('git_diff', { cwd, path: file }, ctx);
    assert.ok(String(diff.diff).includes('+changed ' + what), what + JSON.stringify(diff).slice(0, 300));
    if (!all) return;   // all of them ask the same function which repository it is
    const status = await call('git_status', { cwd }, ctx);
    assert.equal(status.ok, true, what + JSON.stringify(status).slice(0, 300));
    assert.ok(status.status.includes(path.posix.basename(file)), what);
    const log = await call('git_log', { cwd }, ctx);
    assert.ok(log.ok && log.count >= 1, what + JSON.stringify(log).slice(0, 300));
    const baseline = await srv.captureWorkspaceTurnBaseline(cwd);
    assert.equal(baseline && baseline.kind, 'git', what);
    assert.ok([...baseline.dirty.values()].some(row => row.path.endsWith('code.js')), what + ': the new file is in the baseline');
  };
  const main = mkRepo(path.join(ws, '主 仓库'));
  put(main, 'sub/b.txt', 'b\n'); git(main, 'add', '-A'); git(main, 'commit', '-q', '-m', 'sub');
  await works(main, 'a.txt', 'repository', true);
  await works(path.join(main, 'sub'), 'b.txt', 'subfolder');

  const linked = path.join(ws, 'linked');
  git(main, 'worktree', 'add', '-q', linked);
  await works(linked, 'a.txt', 'linked worktree', true);
  put(path.join(main, '.git', 'worktrees', 'linked'), 'gitdir', fwd(path.relative(path.join(main, '.git', 'worktrees', 'linked'), path.join(linked, '.git'))) + '\n');
  await works(linked, 'a.txt', 'linked worktree with relative paths');

  await works(mkRepo(path.join(main, 'inner')), 'a.txt', 'repository in a repository');

  const sup = mkRepo(path.join(ws, 'super'), 's.txt');
  git(sup, 'submodule', '--quiet', 'add', fwd(main), 'deps/sm'); git(sup, 'commit', '-q', '-m', 'module');
  assert.ok(fs.statSync(path.join(sup, 'deps/sm/.git')).isFile());
  await works(path.join(sup, 'deps', 'sm'), 'a.txt', 'submodule', true);
  await works(sup, 's.txt', 'repository with a submodule');

  const way = path.join(ws, 'way');
  fs.symlinkSync(main, way, 'junction');
  await works(path.join(way, 'sub'), 'b.txt', 'subfolder through a junction');

  const unborn = path.join(ws, 'unborn'); fs.mkdirSync(unborn); git(unborn, 'init', '-q');
  assert.equal((await call('git_status', { cwd: unborn }, ctx)).unborn, true);
  assert.equal((await call('git_log', { cwd: unborn }, ctx)).unborn, true);
  assert.equal((await call('git_diff', { cwd: unborn }, ctx)).ok, true);
});

test('[E] git data that the user keeps apart: one command lets the tools look again, and git itself never notices', opts, async () => {
  for (const kind of ['link', 'file']) {
    const dir = path.join(root, 'apart-' + kind), store = path.join(root, 'store', kind), ctx = ctxFor(root);
    fs.mkdirSync(path.dirname(store), { recursive: true });
    if (kind === 'link') { mkRepo(dir, 'build/a.js'); fs.renameSync(path.join(dir, '.git'), store); fs.symlinkSync(store, path.join(dir, '.git'), 'junction'); }
    else { fs.mkdirSync(dir); git(dir, 'init', '-q', '-b', 'main', '--separate-git-dir', store); put(dir, 'build/a.js', 'one\n'); git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'first'); }
    await assertRefused(dir, ctx, kind, ['git_log']);
    assert.match((await call('git_status', { cwd: dir }, ctx)).hint, /git config ruyi\.worktree/);
    // Meanwhile the record of a turn does not cover folders like build/, and says that it is not complete.
    const before = await srv.captureWorkspaceTurnBaseline(dir);
    put(dir, 'new.js', 'let a;\n');
    const record = await srv.reconcileWorkspaceTurnBaseline(before, 'sess_git_apart_' + kind, 1);
    assert.deepEqual([record.recorded, record.truncated, record.truncatedReason], [1, true, 'repository_not_read']);

    git(dir, 'config', 'ruyi.worktree', fwd(dir));
    put(dir, 'build/a.js', 'two\n');
    for (const tool of LOOKS) assert.equal((await call(tool, { cwd: dir }, ctx)).ok, true, kind + ' ' + tool);
    assert.equal((await srv.captureWorkspaceTurnBaseline(dir)).kind, 'git');
    const moved = dir + '-moved'; fs.renameSync(dir, moved);
    assert.equal(gitRun(moved, ['status']).status, 0, 'git goes on after the folder has another name');
    assert.equal((await call('git_status', { cwd: moved }, ctx)).code, 'repository_redirected');
    git(moved, 'config', '--unset', 'ruyi.worktree'); git(moved, 'config', 'core.worktree', fwd(moved));
    assert.equal((await call('git_status', { cwd: moved }, ctx)).ok, true, 'the way submodules say it counts too');
  }
});

test('[E] a repository of another owner: safe.directory of the user decides, as before', opts, async () => {
  const repo = mkRepo(path.join(root, 'owned')), ctx = ctxFor(repo), globalConfig = process.env.GIT_CONFIG_GLOBAL, before = fs.readFileSync(globalConfig);
  process.env.GIT_TEST_ASSUME_DIFFERENT_OWNER = '1';
  try {
    for (const tool of LOOKS) {
      const r = await call(tool, {}, ctx);
      assert.equal(r.ok, false, tool);
      assert.match(String(r.detail), /safe\.directory/, tool);
    }
    fs.appendFileSync(globalConfig, `[safe]\n\tdirectory = ${fwd(repo)}\n`);
    for (const tool of LOOKS) assert.equal((await call(tool, {}, ctx)).ok, true, tool);
    assert.equal((await srv.captureWorkspaceTurnBaseline(repo)).kind, 'git');
  } finally {
    delete process.env.GIT_TEST_ASSUME_DIFFERENT_OWNER;
    fs.writeFileSync(globalConfig, before);
  }
});

test('[E] the git of MSYS2 writes /c/folder for C:\\folder', { skip: process.platform !== 'win32' && 'only on Windows' }, async () => {
  const block = functionBlock(readServerSource(), 'gitWorkingCopy'), dir = path.join(root, 'msys');
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  const msys = p => fwd(p).replace(/^([A-Za-z]):/, (all, drive) => '/' + drive.toLowerCase());
  let said = [msys(dir), msys(path.join(dir, '.git')), '.git'];
  const ask = vm.runInNewContext(`${block}\ngitWorkingCopy`, { path, process, fsp: fs.promises, GIT_READ_ONLY_FLAGS: [],
    realpathForContainment: async p => { try { return fs.realpathSync.native(p); } catch { return p; } },
    pathWithinRoot: (target, base) => !path.relative(base, target).startsWith('..'), runGit: async () => ({ ok: true, stdout: said.join('\n') + '\n' }) });
  assert.equal((await ask(dir, 1000)).top, dir);
  said = [msys(root), msys(path.join(dir, '.git')), '.git'];
  assert.equal((await ask(dir, 1000)).redirected, true);
});
