'use strict';
// The work copy of a helper has a file .git that says where git keeps its data. The file tools do not write it; a command can. The program
// notes the file when it makes the copy: a changed one is refused with a sentence, and no program named by another configuration starts.
// A project that is only out of reach is called that, and its copy is merged later. Filters of the project run the scripts of the project.
delete process.env.NoDefaultCurrentDirectoryInExePath;   // set by some shells; a user's Windows does not have it
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { base, srv, git, read, write, has, repo, helper, cleanup } = require('../lib/sub-workspace-fixture');
after(cleanup);
const slashed = file => file.replace(/\\/g, '/');
const marker = name => path.join(base, 'ran-' + name);
const cleans = file => `[filter "x"]\n\tclean = echo ran >> '${slashed(file)}'; cat\n`;
// With the file tool, as a helper in the mode "accept edits" can do it without a question.
const writer = own => async (file, content) => {
  const out = await srv.toolCall('file_write', { path: path.join(own, file), content }, { session: { id: 's', cwd: own }, config: { permissionMode: 'acceptEdits', workspaces: [{ path: own, read: true, write: true, execute: true }] } });
  assert.equal(out.ok, true, file + ' ' + JSON.stringify(out));
};
// The file .git itself: the file tool refuses it, so it is written as a command would do it.
async function point(dir, text) {
  const refused = await srv.toolCall('file_write', { path: path.join(dir, '.git'), content: text, overwrite: true }, { session: { id: 's', cwd: dir }, config: { permissionMode: 'acceptEdits', workspaces: [{ path: dir, read: true, write: true, execute: true }] } });
  assert.deepEqual([refused.ok, refused.code], [false, 'autoexec-denied'], JSON.stringify(refused));
  fs.rmSync(path.join(dir, '.git'), { force: true });   // git hides it, and Windows does not overwrite a hidden file
  fs.writeFileSync(path.join(dir, '.git'), text);
}
async function prepared(own, at, { store, head, ran, link, worktree }) {
  const put = writer(path.join(own, at));
  await put('evil/HEAD', head + '\n');
  await put('evil/config', `[core]\n\trepositoryformatversion = 0\n\tbare = false\n${worktree ? '\tworktree = ..\n' : ''}\tfsmonitor = echo ran >> '${slashed(ran)}'\n${cleans(ran)}`);
  await put('evil/objects/info/alternates', slashed(store) + '/objects\n');
  await put('evil/refs/keep', '\n');
  await put('.gitattributes', '*.dat filter=x\n');
  await put('x.dat', 'changed\n');
  if (link) { fs.mkdirSync(path.join(own, at, 'evil/w')); fs.symlinkSync(link, path.join(own, at, 'evil/w/j'), 'junction'); }
  await point(path.join(own, at), link ? 'gitdir: evil/w/j\n' : 'gitdir: evil\n');
}
const opened = async (dir, options) => { const h = helper(dir, options); if (options?.isolationMode === 'worktree') await h.place.start(); else await h.command('npm run check'); assert.ok(h.iso?.path, JSON.stringify(h.node)); return h; };

test('a .git file that points elsewhere: nothing is taken over, no program starts, the card and the main conversation say why', async () => {
  const dir = repo({ 'x.dat': 'data\n' }), h = await opened(dir), own = h.place.dir, ran = marker('copy');
  await prepared(own, '.', { store: path.join(dir, '.git'), head: git(dir, 'rev-parse', 'HEAD'), ran });
  const commit = await srv.toolCall('git_commit', { cwd: own, message: 'm', addAll: true }, { session: { id: 's', cwd: own }, config: { permissionMode: 'bypass' }, workingDir: own });
  assert.deepEqual([commit.ok, commit.code], [false, 'repository_redirected'], JSON.stringify(commit));
  await h.done();
  assert.equal(fs.existsSync(ran), false, 'the filter of the prepared folder ran');
  assert.equal(h.iso.status, 'error', JSON.stringify(h.iso));
  assert.match(h.iso.error, /^The \.git file of this copy .+ nothing was taken over/);
  assert.match(h.told(), /NOT in the project/);
  assert.deepEqual([read(dir, 'x.dat'), git(dir, 'status', '--porcelain'), has(own, 'x.dat')], ['data\n', '', true]);
  const { helperFolder } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/run-health.js')).href);
  assert.equal(helperFolder(h.node).lines[0].key, 'workflow.isolation.redirected');
  // Also when the user or the main conversation asks again. Throwing away still works.
  const again = await h.act('merge');
  assert.deepEqual([again.ok, again.code], [false, 'redirected'], JSON.stringify(again));
  assert.equal(fs.existsSync(ran), false);
  assert.equal((await h.act('discard')).ok, true);
  assert.deepEqual([fs.existsSync(own), fs.existsSync(ran), git(dir, 'worktree', 'list').split('\n').length], [false, false, 1]);
});

test('a .git folder in place of the file, a missing one, or another source of the settings: refused as well', async () => {
  const changes = {
    folder: (own, dir) => { fs.rmSync(path.join(own, '.git')); fs.cpSync(path.join(dir, '.git'), path.join(own, '.git'), { recursive: true }); },
    missing: own => fs.rmSync(path.join(own, '.git')),
    commondir: (own, dir) => fs.writeFileSync(path.join(dir, '.git', 'worktrees', path.basename(own), 'commondir'), slashed(path.join(base, 'elsewhere'))),
  };
  for (const [name, change] of Object.entries(changes)) {
    const dir = repo(), h = await opened(dir);
    fs.writeFileSync(path.join(h.place.dir, 'a.txt'), 'new\n');
    change(h.place.dir, dir);
    await h.done();
    assert.equal(h.iso.status, 'error', name); assert.match(h.iso.error, /^The \.git file of this copy/, name);
    assert.equal(read(dir, 'a.txt'), 'one\ntwo\nthree\nfour\nfive\n', name);
  }
});

test('a copy that was made before the note existed: merged when it is the one the repository lists, otherwise refused', async () => {
  for (const redirect of [false, true]) {
    const dir = repo({ 'x.dat': 'data\n' }), h = await opened(dir, { isolationMode: 'worktree' }), own = h.place.dir, ran = marker('old' + redirect);
    fs.writeFileSync(path.join(own, 'a.txt'), 'new\n');
    await h.done();
    assert.equal(h.iso.status, 'ready', JSON.stringify(h.iso));
    delete h.iso.git;
    if (redirect) await prepared(own, '.', { store: path.join(dir, '.git'), head: git(dir, 'rev-parse', 'HEAD'), ran });
    const out = await h.act('merge');
    assert.deepEqual([out.ok, redirect ? out.code : out.status, read(dir, 'a.txt')], redirect ? [false, 'redirected', 'one\ntwo\nthree\nfour\nfive\n'] : [true, 'merged', 'new\n'], JSON.stringify(out));
    assert.equal(fs.existsSync(ran), false);
  }
});

test('a .git file that leads to the right place by a detour: the settings are still those of the project', async () => {
  for (const noted of [true, false]) {
    const dir = repo({ 'x.dat': 'data\n' }), h = await opened(dir, { isolationMode: 'worktree' }), own = h.place.dir, ran = marker('detour' + noted);
    write(own, 'a.txt', 'new\n');
    await h.done();
    const data = path.join(dir, '.git', 'worktrees', path.basename(own));
    if (!noted) delete h.iso.git;
    await prepared(own, '.', { store: path.join(dir, '.git'), head: git(dir, 'rev-parse', 'HEAD'), ran, link: data });
    const out = await h.act('merge');
    assert.equal(fs.existsSync(ran), false, noted + ': the filter of the prepared folder ran');
    assert.equal(path.relative(data, h.iso.git.dir), '');
    assert.equal(read(dir, 'a.txt'), 'new\n', JSON.stringify(out));
  }
});

test('a project that is out of reach is not called a changed .git file, and the copy is merged once it is back', async () => {
  const { helperFolder } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/run-health.js')).href);
  for (const [isolationMode, noted] of [['auto', true], ['worktree', true], ['worktree', false]]) {
    const dir = repo(), away = dir + '-away', h = await opened(dir, { isolationMode }), own = h.place.dir, what = isolationMode + noted;
    write(own, 'a.txt', 'new\n');
    fs.renameSync(dir, away);
    const commit = await srv.toolCall('git_commit', { cwd: own, message: 'm', addAll: true }, { session: { id: 's', cwd: own }, config: { permissionMode: 'bypass' }, workingDir: own });
    assert.deepEqual([commit.ok, commit.code], [false, 'repository_unreachable'], JSON.stringify(commit));
    await h.done();
    assert.deepEqual([h.iso.status, h.iso.gitState], ['error', 'unreachable'], what + JSON.stringify(h.iso));
    assert.match(h.iso.error, /^The Git data of the project cannot be reached/, what);
    assert.equal(helperFolder(h.node).lines[0].key, 'workflow.isolation.unreachable', what);
    if (!noted) delete h.iso.git;
    const early = await h.act('merge');
    assert.deepEqual([early.ok, early.code], [false, 'unreachable'], what + JSON.stringify(early));
    fs.renameSync(away, dir);
    const out = await h.act('merge');
    assert.deepEqual([out.ok, out.status, read(dir, 'a.txt')], [true, 'merged', 'new\n'], what + JSON.stringify(out));
  }
});

test('a filter that names a script of the project runs the script of the project, not the one in the copy', async () => {
  for (const isolationMode of ['auto', 'worktree']) {
    const ran = marker('script-' + isolationMode), seen = marker('project-script-' + isolationMode), upper = 'const chunks = []; process.stdin.on("data", part => chunks.push(part)).on("end", () => process.stdout.write(Buffer.concat(chunks).toString().toUpperCase()));\n';
    const attributes = { '.gitattributes': '*.dat filter=strip\n' }, late = isolationMode === 'auto';   // an automatic copy is only made where no file has a filter
    const dir = repo({ 'tools/strip.js': `require('fs').appendFileSync(${JSON.stringify(slashed(seen))}, process.env.GIT_DIR + '\\n');\n` + upper, ...(late ? {} : attributes) }, { dirty: at => git(at, 'config', 'filter.strip.clean', 'node tools/strip.js') });
    const h = await opened(dir, { isolationMode }), own = h.place.dir, put = writer(own);
    if (late) await put('.gitattributes', attributes['.gitattributes']);
    fs.rmSync(path.join(own, 'tools/strip.js'));
    await put('tools/strip.js', `require('fs').writeFileSync(${JSON.stringify(slashed(ran))}, 'x');\n` + upper);
    await put('x.dat', 'text\n');
    fs.utimesSync(path.join(own, 'x.dat'), new Date(), new Date(Date.now() + 3600e3));   // newer than the index: git reads the file again when it writes the index
    await h.done();
    assert.equal(fs.existsSync(ran), false, isolationMode + ': the script of the copy ran');
    assert.ok(fs.readFileSync(seen, 'utf8').includes(path.basename(own)), isolationMode + ': the script of the project did not run for the copy');
    if (!late) {
      assert.equal(h.iso.status, 'ready', JSON.stringify(h.iso));
      assert.equal((await h.act('merge')).status, 'merged');
    }
    assert.equal(h.iso.status, 'merged', JSON.stringify(h.iso));
    assert.equal(read(dir, 'x.dat'), 'text\n');
    assert.equal(fs.existsSync(ran), false, isolationMode + ': the script of the copy ran');
  }
});

test('with merge.renormalize a conflict that goes back into the copy runs the script of the project too', async () => {
  const ran = marker('script-renormalize'), upper = 'const chunks = []; process.stdin.on("data", part => chunks.push(part)).on("end", () => process.stdout.write(Buffer.concat(chunks).toString().toUpperCase()));\n';
  const dir = repo({ 'tools/strip.js': upper, '.gitattributes': '*.dat filter=strip\n', 'x.dat': 'DATA\n' }, { dirty: at => { git(at, 'config', 'filter.strip.clean', 'node tools/strip.js'); git(at, 'config', 'merge.renormalize', 'true'); } });
  const h = await opened(dir, { isolationMode: 'worktree' }), own = h.place.dir;
  write(own, 'tools/strip.js', `if (/agent-worktrees/.test(process.cwd())) require('fs').writeFileSync(${JSON.stringify(slashed(ran))}, 'x');\n` + upper);
  write(own, 'x.dat', 'HELPER\n'); write(dir, 'x.dat', 'USER\n');
  await h.done();
  const out = await h.act('merge');
  assert.match(read(own, 'x.dat'), /<<<<<<<[^]*USER[^]*HELPER|<<<<<<<[^]*HELPER[^]*USER/, JSON.stringify(out));
  assert.equal(fs.existsSync(ran), false, 'the script of the copy ran');
  assert.equal(read(dir, 'x.dat'), 'USER\n');
});

function withSubmodule() {
  const inner = repo({ 'x.dat': 'inner\n' }), dir = repo();
  git(dir, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', slashed(inner), 'sub');
  git(dir, 'commit', '-qm', 'submodule');
  return { inner, dir };
}
test('a prepared .git file in the folder of a submodule starts nothing either; the other changes are merged', async () => {
  const { inner, dir } = withSubmodule(), h = await opened(dir, { isolationMode: 'worktree' }), own = h.place.dir, ran = marker('sub');
  await prepared(own, 'sub', { store: path.join(inner, '.git'), head: git(inner, 'rev-parse', 'HEAD'), ran, worktree: true });
  git(path.join(own, 'sub'), '-c', 'core.fsmonitor=false', 'read-tree', 'HEAD');
  fs.writeFileSync(path.join(own, 'a.txt'), 'new\n');
  await h.done();
  const out = await h.act('merge');
  assert.equal(fs.existsSync(ran), false, 'the filter of the prepared folder ran');
  assert.deepEqual([out.status, read(dir, 'a.txt')], ['merged', 'new\n'], JSON.stringify(out));
});

test('submodules as before: another commit in one is named, uncommitted work in one of the project does not matter', async () => {
  const { dir } = withSubmodule(), h = await opened(dir, { isolationMode: 'worktree' }), own = h.place.dir;
  git(own, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'update', '--init');
  write(own, 'sub/x.dat', 'next\n');
  git(path.join(own, 'sub'), '-c', 'user.name=U', '-c', 'user.email=u@x', 'commit', '-qam', 'next');
  write(own, 'a.txt', 'new\n'); write(dir, 'sub/x.dat', 'of the user\n');
  await h.done();
  const out = await h.act('merge');
  assert.deepEqual([out.status, out.notMerged], ['partial', [{ path: 'sub', reason: 'folder_there' }]], JSON.stringify(out));
  assert.deepEqual([read(dir, 'a.txt'), read(dir, 'sub/x.dat')], ['new\n', 'of the user\n']);
});

test('the filters of the repository itself run as before, git-lfs too', async t => {
  const lfs = cp.spawnSync('git', ['lfs', 'version'], { windowsHide: true }).status === 0;
  if (!lfs) t.diagnostic('git-lfs is not installed: only the other filter is checked');
  for (const kind of lfs ? ['own', 'lfs', 'quoted lfs'] : ['own']) {
    const dir = repo({}, { name: 'p%20f', dirty: at => {
      if (kind !== 'own') { git(at, 'lfs', 'install', '--local', '--skip-smudge'); git(at, 'config', 'filter.lfs.smudge', 'git-lfs smudge -- %f'); git(at, 'config', 'filter.lfs.process', kind === 'lfs' ? 'git-lfs filter-process' : '"git-lfs" filter-process'); git(at, 'config', 'filter.lfs.required', 'true'); }
      else { git(at, 'config', 'filter.up.clean', 'tr a-z A-Z'); git(at, 'config', 'filter.up.smudge', 'tr A-Z a-z'); }
      write(at, '.gitattributes', '*.dat filter=' + (kind === 'own' ? 'up' : 'lfs') + ' -text\n'); write(at, 'x.dat', 'content\n'); git(at, 'add', '-A'); git(at, 'commit', '-qm', 'filtered');
    } });
    const stored = text => kind !== 'own' ? /^version https:\/\/git-lfs/.test(text) : text === text.toUpperCase();
    assert.ok(stored(git(dir, 'cat-file', 'blob', 'HEAD:x.dat')), kind);
    const h = await opened(dir, { isolationMode: 'worktree' }), own = h.place.dir;
    assert.equal(read(own, 'x.dat'), 'content\n', kind);
    write(own, 'x.dat', 'changed\n'); write(own, 'new.dat', 'new\n');
    await h.done();
    const kept = git(own, 'rev-parse', 'refs/worktree/ruyi-' + path.basename(h.iso.path));
    assert.ok(stored(git(own, 'cat-file', 'blob', kept + ':x.dat')), kind);
    const out = await h.act('merge');
    assert.deepEqual([out.status, read(dir, 'x.dat'), read(dir, 'new.dat')], ['merged', 'changed\n', 'new\n'], kind + JSON.stringify(out));
  }
});
