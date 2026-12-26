'use strict';
// Unit(12b 子工作区)：开着它时，今天能做成的事还得做得成，用户的东西一件不丢、不坏。每条都来自一次独立复审里跑出来的复现(2026-12-22)。
const { test, after } = require('node:test');
const { windowsOnly } = require('../lib/windows-only');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { base, srv, git, read, write, has, repo, helper, config, cleanup } = require('../lib/sub-workspace-fixture');
after(cleanup);

const win = process.platform === 'win32';
let sqlite = null;
try { sqlite = require('node:sqlite'); } catch { /* 这个 Node 没有自带 SQLite */ }
const F = srv.SecondFolder;
const database = (dir, file, work) => { const db = new sqlite.DatabaseSync(path.join(dir, file)); try { return work(db); } finally { db.close(); } };
const missed = h => Object.fromEntries((h.iso.notMerged || []).map(row => [row.path, row.reason]));

test('a database the user\'s program has open is not touched, whatever the helper did with its copy', { skip: !sqlite }, async () => {
  const dir = repo({ '.gitignore': '*.db\n*.db-wal\n*.db-shm\n', 'code.js': 'x\n' });
  const app = new sqlite.DatabaseSync(path.join(dir, 'dev.db'));
  app.exec('pragma journal_mode=wal; create table notes(t text)');
  const add = app.prepare('insert into notes values (?)'); for (let i = 0; i < 2000; i++) add.run('old ' + i);
  app.exec('pragma wal_checkpoint(truncate)');
  const h = helper(dir); await h.command('npm run check'); const own = h.place.dir;
  add.run('IMPORTANT');   // 只进了 dev.db-wal：主文件的大小和时间都没变
  database(own, 'dev.db', db => { const row = db.prepare('insert into notes values (?)'); for (let i = 0; i < 300; i++) row.run('check ' + i); });
  write(own, 'code.js', 'fixed\n');
  await h.done();
  const state = db => [db.prepare('pragma integrity_check').get().integrity_check, db.prepare("select count(*) n from notes where t = 'IMPORTANT'").get().n, db.prepare('select count(*) n from notes').get().n];
  assert.deepEqual(state(app), ['ok', 1, 2001]); app.close();
  assert.deepEqual(database(dir, 'dev.db', state), ['ok', 1, 2001], 'and after the program was started again');
  assert.equal(read(dir, 'code.js'), 'fixed\n', 'the rest is merged');
  assert.equal(h.iso.status, 'partial'); assert.equal(missed(h)['dev.db'], 'database'); assert.ok(has(own, 'dev.db'), 'the folder is kept');
  assert.match(h.told(), /dev\.db \(a database is never replaced/);
});

test('databases: a tracked one stays too, a new one comes back, a file without the usual name is recognised', { skip: !sqlite }, async () => {
  const make = (dir, file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); database(dir, file, db => { db.exec('create table if not exists t(x text)'); db.prepare('insert into t values (?)').run(text); }); };
  const dir = repo({ '.gitignore': 'data/\n' }, { dirty: d => { make(d, 'app.sqlite3', 'user'); make(d, 'data/store', 'user'); git(d, 'add', '-A'); git(d, 'commit', '-qm', 'db'); } });
  const h = helper(dir); await h.command('npm test'); const own = h.place.dir;
  for (const file of ['app.sqlite3', 'data/store', 'data/new.db']) make(own, file, 'helper');
  write(own, 'a.txt', 'changed\n'); make(dir, 'app.sqlite3', 'user again');   // 两边都动了同一个数据库：别的改动照样进得来
  await h.done();
  const rows = file => database(dir, file, db => db.prepare('select x from t').all().map(row => row.x));
  assert.deepEqual(rows('app.sqlite3'), ['user', 'user again']); assert.deepEqual(rows('data/store'), ['user']); assert.deepEqual(rows('data/new.db'), ['helper']);
  assert.equal(read(dir, 'a.txt'), 'changed\n');
  assert.deepEqual(missed(h), { 'app.sqlite3': 'database', 'data/store': 'database' });
  // 用户按“合进项目”也不换，除非看着名单点了那一个。
  assert.equal((await h.act('merge')).status, 'partial'); assert.deepEqual(rows('data/store'), ['user']);
  assert.equal((await h.act('merge', true, { include: ['data/store'] })).status, 'partial'); assert.deepEqual(rows('data/store'), ['user', 'helper']); assert.deepEqual(rows('app.sqlite3'), ['user', 'user again']);
  // 它自己做的那个，中途合过一次之后又写了：项目里不能停在一半。
  const two = helper(dir, { id: 'n2' }); await two.command('npm test'); make(two.place.dir, 'data/made.db', 'first'); assert.equal((await two.place.mergeNow()).status, 'merged');
  await two.command('npm test'); make(two.place.dir, 'data/made.db', 'second'); await two.done(); assert.deepEqual(rows('data/made.db'), ['first', 'second']);
});

test('work on the project\'s own database stays in the project', { skip: !sqlite }, async () => {
  const dir = repo({ '.gitignore': '*.db\n' }, { dirty: d => database(d, 'dev.db', db => db.exec('create table t(x)')) });
  const h = helper(dir, { task: 'add the column to the database and run the tests' });
  assert.equal(await h.command('npm test'), null); assert.equal(h.node.sharedReason, 'needs_project');
  const later = helper(dir, { id: 'n2' }); assert.equal(await later.command('npx prisma migrate dev'), null); assert.equal(later.node.sharedReason, 'needs_project');
  const last = helper(dir, { id: 'n3' }); await last.command('npm test'); write(last.place.dir, 'a.txt', 'x\n');
  const at = await last.command('npm run db:migrate'); assert.equal(at.dir, dir); assert.equal(read(dir, 'a.txt'), 'x\n', 'its changes are merged first'); await last.done();
});

test('a file another program has open is never written into; a log or data file like that does not hold up the rest', { skip: !win }, async () => {
  const dir = repo({ '.gitignore': '*.log\nstate/\n', 'held.txt': 'user\n' }, { dirty: d => { write(d, 'server.log', 'start\n'); write(d, 'state/now', 'user\n'); } });
  // 允许别人读写，但不许换掉：很多服务就是这样开着日志和数据文件的。
  const hold = async names => {
    const child = cp.spawn('powershell', ['-NoProfile', '-Command', names.map((name, i) => `$f${i} = [IO.File]::Open('${path.join(dir, name)}', 'Open', 'ReadWrite', 'ReadWrite')`).join('; ') + "; 'held'; Start-Sleep 60"], { windowsHide: true });
    await new Promise(resolve => child.stdout.once('data', resolve));
    return () => new Promise(resolve => { child.once('exit', resolve); child.kill(); });
  };
  const h = helper(dir); await h.command('npm test'); const own = h.place.dir;
  write(own, 'server.log', 'start\ntest run\n'); write(own, 'state/now', 'helper\n'); write(own, 'a.txt', 'fixed\n');
  let free = await hold(['server.log', 'state/now']);
  try { await h.done(); } finally { await free(); }
  assert.equal(read(dir, 'a.txt'), 'fixed\n'); assert.equal(read(dir, 'server.log'), 'start\n'); assert.equal(read(dir, 'state/now'), 'user\n');
  assert.deepEqual(missed(h), { 'state/now': 'in_use' }, 'a log is not worth a mention');
  const two = helper(dir, { id: 'n2' }); await two.command('npm test'); write(two.place.dir, 'held.txt', 'helper\n'); write(two.place.dir, 'a.txt', 'again\n');
  free = await hold(['held.txt']);
  try { await two.done(); } finally { await free(); }
  assert.equal(two.iso.status, 'blocked'); assert.deepEqual(two.iso.blocked, { path: 'held.txt', reason: 'in_use' });
  assert.equal(read(dir, 'held.txt'), 'user\n'); assert.equal(read(dir, 'a.txt'), 'fixed\n', 'nothing half done');
});

test('an ignored file is compared by content: same size and time are no proof that the user left it alone', async () => {
  const dir = repo({ '.gitignore': 'local/\n' }, { dirty: d => { write(d, 'local/n.txt', 'aaaa'); write(d, 'local/o.txt', 'aaaa'); write(d, 'local/same.txt', 'aaaa'); } });
  const h = helper(dir); await h.command('npm test'); const own = h.place.dir, stamp = fs.statSync(path.join(dir, 'local/n.txt'));
  write(dir, 'local/n.txt', 'USER'); fs.utimesSync(path.join(dir, 'local/n.txt'), stamp.atime, stamp.mtime);
  for (const file of ['local/n.txt', 'local/o.txt']) write(own, file, 'helper wrote this');
  const later = new Date(Date.now() + 5000); fs.utimesSync(path.join(own, 'local/same.txt'), later, later);   // 只是被碰了一下
  await h.done();
  assert.equal(read(dir, 'local/n.txt'), 'USER'); assert.equal(read(dir, 'local/o.txt'), 'helper wrote this');
  assert.deepEqual(missed(h), { 'local/n.txt': 'both_changed' });
});

test('git shows the helper what it shows in the project', async () => {
  const dir = repo({ 'app.js': 'a\n', 'gone.js': 'g\n' }, { dirty: d => { write(d, 'staged.js', 's\n'); git(d, 'add', 'staged.js'); write(d, 'app.js', 'a\nb\n'); write(d, 'new.js', 'n\n'); write(d, 'noted.js', 'x\n'); git(d, 'add', '-N', 'noted.js'); fs.unlinkSync(path.join(d, 'gone.js')); } });
  const look = at => ['status --porcelain', 'diff', 'diff --cached', 'log --format=%H%s', 'rev-parse HEAD'].map(args => git(at, ...args.split(' ')));
  const h = helper(dir); assert.equal(await h.command('git status --short; git diff'), null, 'only looking: no copy is needed');
  const at = await h.command('npm test'), own = at.dir;
  assert.equal(at.project, dir, 'what is kept per project (HyperLink history) still belongs to the project'); assert.notEqual(own, dir);
  assert.deepEqual(look(own), look(dir)); assert.match(at.note, /uncommitted work.*on no branch; the project is on "main"/s);
  assert.equal(git(dir, 'for-each-ref', '--format=%(refname)', 'refs/worktree', 'refs/ruyi'), '', 'nothing in the project that push --mirror would send');
  git(dir, 'gc', '-q', '--prune=now');
  assert.equal(git(own, 'cat-file', '-t', 'refs/worktree/ruyi-' + path.basename(own)), 'commit', 'the snapshot is kept from being cleaned up');
  // 用户在这期间提交了；合到一半时助手看到的也跟上。
  git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'user commit'); write(own, 'fix.js', 'f\n'); await h.place.route('file_write', { path: 'fix.js', content: '' }, { tier: 'edit' });
  assert.equal((await h.place.mergeNow()).status, 'merged'); assert.deepEqual(look(own), look(dir)); assert.equal(git(own, 'status', '--porcelain'), '?? fix.js');
  git(own, 'add', '-A'); git(own, 'commit', '-qm', 'commit of the helper'); write(own, 'more.js', 'm\n');
  await h.done();
  assert.equal(h.iso.status, 'merged', JSON.stringify(h.iso)); assert.equal(h.iso.ownCommits, true); assert.equal(read(dir, 'more.js'), 'm\n');
  assert.equal(git(dir, 'log', '-1', '--format=%s'), 'user commit'); assert.equal(git(dir, 'for-each-ref', 'refs/ruyi'), ''); assert.equal(h.told().includes('Its own commits were not carried over'), true);
});

test('restoring with git does not throw away what the user had not committed', async () => {
  const dirty = d => { write(d, 'a.txt', 'user edit\n'); write(d, 'new1.txt', '1\n'); write(d, 'new2.txt', '2\n'); };
  const dir = repo({ 'b.txt': 'b\n' }, { dirty }), h = helper(dir); await h.command('npm test'); const own = h.place.dir;
  for (const text of ['git checkout -- a.txt', 'git checkout .', 'git checkout HEAD -- a.txt', 'git restore a.txt', 'git reset --hard', 'npm test; git clean -fd']) {
    const out = await h.command(text); assert.equal(out.refusal?.code, 'own_workspace_git', text); assert.match(out.refusal.error, /git restore --source=refs\/worktree\/ruyi-/);
  }
  for (const text of ['git restore --staged a.txt', 'git clean -n', 'git clean -fdX', `git restore --source=refs/worktree/ruyi-${path.basename(own)} -- a.txt`, 'git checkout HEAD~1 -- b.txt']) assert.equal((await h.command(text)).refusal, undefined, text);
  write(own, 'a.txt', 'helper\n'); git(own, 'restore', '--source=refs/worktree/ruyi-' + path.basename(own), '--', 'a.txt'); assert.equal(read(own, 'a.txt'), 'user edit\n');
  // 脚本里悄悄做的：同样不进项目。
  git(own, 'checkout', '--', 'a.txt'); git(own, 'clean', '-fdq'); write(own, 'b.txt', 'fixed\n');
  await h.done();
  assert.deepEqual(['a.txt', 'new1.txt', 'new2.txt', 'b.txt'].map(file => read(dir, file)), ['user edit\n', '1\n', '2\n', 'fixed\n']);
  assert.deepEqual(missed(h), { 'a.txt': 'user_work', 'new1.txt': 'user_work', 'new2.txt': 'user_work' });
  const clean = helper(repo({ 'f.txt': 'f\n' })); await clean.command('npm test'); assert.equal((await clean.command('git checkout -- f.txt')).refusal, undefined, 'nothing of the user at stake'); await clean.done();
});

test('uncommitted work of the user survives whatever a script does with git; what the helper changed on purpose is merged', async () => {
  const five = 'one\ntwo\nthree\nfour\nfive\n', names = ['staged.txt', 'regenerated.txt', 'added.txt', 'old.txt', 'gone.txt', 'command.txt', 'both.txt', 'named.txt', 'late.txt', 'shown.txt', 'tidy.txt'];
  const dir = repo(Object.fromEntries(names.map(name => [name, five])), { dirty: d => {
    write(d, 'old.txt', 'the second version\n'); git(d, 'commit', '-qam', 'two');
    write(d, 'staged.txt', five + 'staged\n'); git(d, 'add', 'staged.txt'); write(d, 'staged.txt', five + 'staged\nnot staged\n');
    for (const name of ['regenerated.txt', 'added.txt', 'old.txt', 'command.txt', 'both.txt']) write(d, name, five + 'USER\n');
    for (const name of ['shown.txt', 'tidy.txt']) write(d, name, five.replace('two', 'USER( 2 )'));
    write(d, 'named.txt', five.replace('two', 'tow')); fs.unlinkSync(path.join(d, 'gone.txt')); write(d, 'draft.md', 'the only copy\n'); write(d, 'notes/n.md', 'n\n'); write(d, 'delete-me.md', 'x\n');
  } });
  const h = helper(dir); await h.command('npm test'); const own = h.place.dir, more = name => fs.appendFileSync(path.join(own, name), 'generated\n');
  // 脚本做的，如意看不见。
  git(own, 'checkout', '--', 'staged.txt', 'gone.txt'); git(own, 'clean', '-fdq', 'draft.md', 'notes');
  git(own, 'checkout', '--', 'regenerated.txt'); more('regenerated.txt');
  git(own, 'checkout', '--', 'added.txt'); more('added.txt'); git(own, 'add', 'added.txt');
  git(own, 'checkout', 'HEAD~1', '--', 'old.txt');
  git(own, 'status'); more('command.txt'); git(own, 'status'); more('late.txt');
  more('both.txt'); git(own, 'add', 'both.txt');
  write(own, 'shown.txt', git(own, 'show', 'HEAD:shown.txt') + '\ngenerated\n'); write(own, 'tidy.txt', read(own, 'tidy.txt').replace('( 2 )', '(2)') + 'generated\n');   // 后一个是排版
  // 点名改的：改完恰好和上一次提交一样，或者有意删掉。
  await h.tool('file_read', { path: 'named.txt' }); assert.equal((await h.tool('file_edit', { path: 'named.txt', oldText: 'tow', newText: 'two' }, 'edit')).ok, true);
  assert.equal((await h.tool('file_delete', { path: 'delete-me.md' }, 'edit')).ok, true);
  await h.done();
  assert.deepEqual(missed(h), Object.fromEntries(['added.txt', 'draft.md', 'gone.txt', 'notes/n.md', 'old.txt', 'regenerated.txt', 'shown.txt', 'staged.txt'].map(name => [name, 'user_work'])), JSON.stringify(h.iso));
  assert.deepEqual(['staged.txt', 'regenerated.txt', 'added.txt', 'old.txt', 'draft.md', 'notes/n.md'].map(name => read(dir, name)), [five + 'staged\nnot staged\n', five + 'USER\n', five + 'USER\n', five + 'USER\n', 'the only copy\n', 'n\n']); assert.equal(has(dir, 'gone.txt'), false);
  assert.equal(read(dir, 'shown.txt'), five.replace('two', 'USER( 2 )')); assert.equal(read(dir, 'tidy.txt'), five.replace('two', 'USER(2)') + 'generated\n');
  assert.deepEqual(['command.txt', 'both.txt', 'late.txt', 'named.txt'].map(name => read(dir, name)), [five + 'USER\ngenerated\n', five + 'USER\ngenerated\n', five + 'generated\n', five]); assert.equal(has(dir, 'delete-me.md'), false);
  assert.match(h.told(), /would undo or delete work that is not committed.*do it in the project itself/s);
  assert.deepEqual([...h.iso.overWork].sort(), ['both.txt', 'command.txt', 'tidy.txt'], 'what its commands changed in such files is merged, and named'); assert.match(h.told(), /already had uncommitted work: (?:both|command|tidy)\.txt/);
  // 主会话再合一次也一样；一个文件先点名改、后被脚本还原，算脚本的。
  assert.equal((await h.act('merge', false)).status, 'partial'); assert.equal(read(dir, 'draft.md'), 'the only copy\n');
  const two = helper(repo({ 'b.txt': 'b\n' }, { dirty: d => write(d, 'a.txt', 'one\nUSER\n') })); await two.command('npm test'); await two.tool('file_edit', { path: 'a.txt', oldText: 'one', newText: 'ONE' }, 'edit');
  git(two.place.dir, 'checkout', '--', '.'); write(two.place.dir, 'b.txt', 'fixed\n'); await two.done();
  assert.deepEqual(missed(two), { 'a.txt': 'user_work' }); assert.equal(read(two.session.cwd, 'a.txt'), 'one\nUSER\n'); assert.equal(read(two.session.cwd, 'b.txt'), 'fixed\n');
});

test('a named edit counts as meant only when it started from the user\'s own text, not from what a script had put back', async () => {
  const dir = repo({ 'a.txt': 'one\ntwo\n', 'fix.js': 'x = (1)\ny=2\n', 'e.txt': 'a\nb\nc\n', 'b.txt': 'b\n' }, { dirty: d => { write(d, 'a.txt', 'one\ntwo\nUSER\n'); write(d, 'fix.js', 'x = (1\ny=2\n'); write(d, 'e.txt', 'a\nUSER\nc\n'); write(d, 'draft.md', 'the only copy\n'); } });
  const h = helper(dir); await h.command('npm test'); const own = h.place.dir, edit = async (file, oldText, newText) => { await h.tool('file_read', { path: file }); const out = await h.tool('file_edit', { path: file, oldText, newText }, 'edit'); assert.equal(out.ok, true, JSON.stringify(out)); };
  // 脚本先还原、清掉，助手再用文件工具接着改：它看到的已经不是用户的内容。
  git(own, 'checkout', '--', 'a.txt'); await edit('a.txt', 'one', 'ONE'); await edit('a.txt', 'two', 'TWO');
  git(own, 'clean', '-fdq', 'draft.md'); assert.equal((await h.tool('file_write', { path: 'draft.md', content: 'my own draft\n' }, 'edit')).ok, true);
  // 修好用户写坏的那行，再跑一次排版：不是还原。
  await edit('fix.js', '(1', '(1)'); write(own, 'fix.js', read(own, 'fix.js').replace('y=2', 'y = 2'));
  // 合过一次之后接着改同一个文件，最后正好和上一次提交一样。
  await edit('e.txt', 'c', 'C'); await h.command('npm test'); assert.equal((await h.place.mergeNow()).status, 'partial'); assert.equal(read(dir, 'e.txt'), 'a\nUSER\nC\n');
  await edit('e.txt', 'C', 'c'); await edit('e.txt', 'USER', 'b'); await h.done();
  assert.deepEqual(missed(h), { 'a.txt': 'user_work', 'draft.md': 'user_work' }, JSON.stringify(h.iso));
  assert.deepEqual(['a.txt', 'draft.md', 'fix.js', 'e.txt'].map(name => read(dir, name)), ['one\ntwo\nUSER\n', 'the only copy\n', 'x = (1)\ny = 2\n', 'a\nb\nc\n']);
});

test('work the user added while the helper was busy, or between two tries, is protected in the same way', async () => {
  const dir = repo({ 'c.txt': 'c\n', 'd.txt': 'd\n', 'b.txt': 'b\n', 'x.txt': 'x\n', 'y.txt': 'y\n' }), h = helper(dir);   // 打开时项目是干净的
  await h.command('npm test'); const own = h.place.dir; write(own, 'b.txt', 'half\n'); write(dir, 'c.txt', 'USER meanwhile\n');
  assert.equal((await h.place.mergeNow()).status, 'merged'); assert.equal(read(own, 'c.txt'), 'USER meanwhile\n');
  assert.equal((await h.command('git restore --source=HEAD -- .')).refusal?.code, 'own_workspace_git');
  git(own, 'checkout', '--', 'c.txt'); await h.fail(); assert.equal(h.iso.status, 'failed'); assert.deepEqual(h.iso.withheld, [{ path: 'c.txt', reason: 'user_work' }]);
  write(dir, 'd.txt', 'USER between two tries\n');
  const again = helper(dir, { node: { isolation: h.iso } }); await again.place.start(); assert.equal(read(own, 'd.txt'), 'USER between two tries\n');
  git(own, 'checkout', '--', 'd.txt'); write(own, 'b.txt', 'whole\n'); await again.done();
  assert.deepEqual(['b.txt', 'c.txt', 'd.txt'].map(name => read(dir, name)), ['whole\n', 'USER meanwhile\n', 'USER between two tries\n']); assert.deepEqual(missed(again), { 'c.txt': 'user_work', 'd.txt': 'user_work' });
  // 助手中途合进去的改动，之后又接着改：不是还原。
  const on = helper(dir, { id: 'n2' }); await on.command('npm test'); for (const text of ['b1\n', 'b2\n', 'b3\n']) { write(on.place.dir, 'b.txt', text); await on.command('npm test'); assert.equal((await on.place.mergeNow()).status, 'merged', text); }
  // 它自己合进去的，自己可以收回；用户在上面又写过的不行。
  for (const name of ['x.txt', 'y.txt']) write(on.place.dir, name, 'a bad idea\n'); await on.command('npm test'); assert.equal((await on.place.mergeNow()).status, 'merged');
  write(dir, 'y.txt', 'a bad idea\nUSER\n'); write(on.place.dir, 'z.txt', 'z\n'); await on.command('npm test'); await on.place.mergeNow(); git(on.place.dir, 'checkout', '--', 'x.txt', 'y.txt');
  await on.done(); assert.deepEqual(['b.txt', 'x.txt', 'y.txt'].map(name => read(dir, name)), ['b3\n', 'x\n', 'a bad idea\nUSER\n']); assert.deepEqual(missed(on), { 'y.txt': 'user_work' });
});

test('the user sees by name what a merge would undo, in every state of the card, and it needs a second yes', async () => {
  const dirty = d => { write(d, 'mine.txt', 'USER\n'); write(d, 'draft.md', 'draft\n'); }, spoil = own => { git(own, 'checkout', '--', 'mine.txt'); git(own, 'clean', '-fdq'); write(own, 'b.txt', 'fixed\n'); };
  const want = [{ path: 'draft.md', reason: 'user_work' }, { path: 'mine.txt', reason: 'user_work' }], sorted = rows => [...rows || []].sort((a, b) => a.path < b.path ? -1 : 1);
  const dir = repo({ 'b.txt': 'b\n', 'mine.txt': 'm\n' }, { dirty }), asked = helper(dir, { isolationMode: 'worktree' });
  await asked.place.start(); spoil(asked.place.dir); await asked.done();
  assert.equal(asked.iso.status, 'ready'); assert.deepEqual(sorted(asked.iso.withheld), want);
  const first = await asked.act('merge'); assert.equal(first.status, 'partial'); assert.deepEqual(['b.txt', 'mine.txt', 'draft.md'].map(name => read(dir, name)), ['fixed\n', 'USER\n', 'draft\n']);
  const second = await asked.act('merge', true, { include: ['mine.txt'] }); assert.equal(second.status, 'partial'); assert.equal(read(dir, 'mine.txt'), 'm\n'); assert.equal(read(dir, 'draft.md'), 'draft\n', 'only what was named');
  assert.equal((await asked.act('merge', true, { include: ['draft.md'] })).status, 'merged'); assert.equal(has(dir, 'draft.md'), false);
  const other = repo({ 'b.txt': 'b\n', 'mine.txt': 'm\n' }, { dirty }), h = helper(other); await h.command('npm test'); spoil(h.place.dir); fs.chmodSync(path.join(other, 'b.txt'), 0o444);
  await h.done(); assert.equal(h.iso.status, 'blocked'); assert.deepEqual(sorted(h.iso.withheld), want); assert.match(h.told(), /Left out of any merge unless the user confirms it on the card: (?:mine|draft)/);
  fs.chmodSync(path.join(other, 'b.txt'), 0o666); assert.equal((await h.act('merge')).status, 'partial'); assert.deepEqual(['b.txt', 'mine.txt', 'draft.md'].map(name => read(other, name)), ['fixed\n', 'USER\n', 'draft\n']);
  const last = helper(other, { id: 'n2' }); await last.command('npm test'); spoil(last.place.dir); write(last.place.dir, 'a.txt', 'helper\n'); write(other, 'a.txt', 'user\n');
  await last.done(); assert.equal(last.iso.status, 'conflict'); assert.deepEqual(sorted(last.iso.withheld), want); assert.equal((await last.act('merge', false, { include: ['mine.txt'] })).status, 'conflict'); assert.equal(read(other, 'mine.txt'), 'USER\n', 'the model cannot say yes for the user');
});

test('one file that git cannot read does not keep the rest out of the project', { skip: !win }, async () => {
  const lock = async (dir, names) => {
    const child = cp.spawn('powershell', ['-NoProfile', '-Command', names.map((name, i) => `$f${i} = [IO.File]::Open('${path.join(dir, name)}', 'OpenOrCreate', 'ReadWrite', 'None')`).join('; ') + "; 'held'; Start-Sleep 90"], { windowsHide: true });
    await new Promise(resolve => child.stdout.once('data', resolve)); return () => new Promise(resolve => { child.once('exit', resolve); child.kill(); });
  };
  const dir = repo({ 'b.txt': 'b\n', 'open.txt': 'o\n' }, { dirty: d => write(d, 'open.txt', 'USER\n') }), h = helper(dir); await h.command('npm test'); const own = h.place.dir;
  for (const name of ['b.txt', 'open.txt']) write(own, name, 'helper\n'); write(own, 'server.out', 'log'); cp.execFileSync('git', ['init', '-q', path.join(own, 'fixture')]); write(own, 'fixture/f.txt', 'f');
  const free = [await lock(dir, ['~$报告 1.docx', 'open.txt']), await lock(own, ['server.out'])];
  try { await h.done(); } finally { for (const end of free) await end(); }
  assert.equal(read(dir, 'b.txt'), 'helper\n'); assert.equal(read(dir, 'open.txt'), 'USER\n');
  assert.deepEqual(missed(h), { 'server.out': 'in_use', 'open.txt': 'in_use' }, JSON.stringify(h.iso)); assert.equal(read(dir, 'fixture/f.txt'), 'f', 'a repository without a commit is copied as a whole');
  assert.equal((await h.act('merge')).status, 'merged'); assert.equal(read(dir, 'open.txt'), 'helper\n', 'once it is free'); assert.equal(read(dir, 'server.out'), 'log');
});

test('a project with files in LF looks clean in the copy where Git would check them out as CRLF', async () => {
  const dir = repo({ 'x.sh': 'l1\nl2\n', 'w.txt': 'a\r\nb\r\n' }, { config: { 'core.autocrlf': 'true' } }), h = helper(dir); await h.command('npm test'); const own = h.place.dir;
  for (const args of [['status', '--porcelain'], ['diff-index', '--name-only', 'HEAD'], ['diff-files', '--name-only']]) assert.equal(git(own, ...args), git(dir, ...args), args.join(' '));
  write(dir, 'x.sh', 'l1\nl2\nl3\n'); git(dir, 'commit', '-qam', 'user'); write(own, 'w.txt', 'a\r\nb\r\nc\r\n'); await h.command('npm test'); await h.place.mergeNow();
  assert.equal(git(own, 'status', '--porcelain'), 'M w.txt'); assert.equal(git(own, 'log', '-1', '--format=%s'), 'user'); await h.done(); assert.equal(h.iso.status, 'merged');
});

test('a folder link that git does not ignore: the project folder is used; explicit worktree goes without it and says so', { skip: !win }, async () => {
  const outside = path.join(base, 'big data'); fs.mkdirSync(outside); write(outside, 'x.csv', '1\n'); const link = d => fs.symlinkSync(outside, path.join(d, 'data'), 'junction');
  const dir = repo({}, { dirty: link }), h = helper(dir); assert.equal(await h.command('npm test'), null); assert.equal(h.node.sharedReason, 'links');
  const asked = helper(dir, { isolationMode: 'worktree' }); await asked.place.start(); assert.equal(has(asked.place.dir, 'data'), false); assert.match(asked.place.task('x'), /Not in your copy: data \(link\)/);
  write(asked.place.dir, 'a.txt', 'x\n'); await asked.done(); assert.deepEqual(asked.iso.changeSummary, ['M a.txt']); assert.equal((await asked.act('merge')).status, 'merged'); assert.equal(read(outside, 'x.csv'), '1\n'); assert.equal(read(dir, 'data/x.csv'), '1\n');
});

test('tmp, logs, coverage and empty folders go along and come back', async () => {
  const dir = repo({ '.gitignore': 'tmp/\nlogs/\ndata/\n.vscode/\ncoverage/\n__pycache__/\n' }, { dirty: d => { write(d, 'tmp/brief.md', 'what to do'); write(d, 'data/temp/2024.csv', '1'); write(d, 'data/logs/a.txt', '2'); write(d, '.vscode/settings.json', '{}'); write(d, '__pycache__/x.pyc', 'x'); fs.mkdirSync(path.join(d, 'output', 'charts'), { recursive: true }); } });
  const h = helper(dir); await h.command('node analyse.js'); const own = h.place.dir;
  assert.deepEqual(['tmp/brief.md', 'data/temp/2024.csv', 'data/logs/a.txt', '.vscode/settings.json', 'output/charts', '__pycache__'].map(file => has(own, file)), [true, true, true, true, true, false]);
  assert.equal((await h.tool('file_read', { path: path.join(dir, 'tmp', 'brief.md') })).content, 'what to do');
  write(own, 'tmp/report.md', '# report'); write(own, 'logs/run.txt', 'x'); write(own, 'coverage/lcov.info', 'c'); write(own, '__pycache__/y.pyc', 'y'); fs.mkdirSync(path.join(own, 'made', 'here'), { recursive: true });
  h.node.result = 'Report: ' + path.join(own, 'tmp', 'report.md');
  await h.done();
  assert.equal(read(dir, 'tmp/report.md'), '# report'); assert.equal(h.node.result, 'Report: ' + path.join(dir, 'tmp', 'report.md'));
  assert.deepEqual(['logs/run.txt', 'coverage/lcov.info', 'made/here', '__pycache__/y.pyc'].map(file => has(dir, file)), [true, true, true, false]);
  assert.equal(h.iso.status, 'merged', JSON.stringify(h.iso)); assert.equal(has(own, '.'), false);
});

test('old build output that the helper cleaned away goes, other ignored files it deleted stay and are mentioned', async () => {
  const dir = repo({ '.gitignore': 'dist/\n.env\n' }, { dirty: d => { write(d, 'dist/app.111.js', 'old'); write(d, 'dist/kept.js', 'k'); write(d, 'dist/user.js', 'u'); write(d, '.env', 'KEY=1'); } });
  const h = helper(dir); await h.command('npm run build'); const own = h.place.dir;
  for (const file of ['dist/app.111.js', 'dist/user.js', '.env']) fs.unlinkSync(path.join(own, file));
  write(own, 'dist/app.222.js', 'new'); write(dir, 'dist/user.js', 'changed by the user');
  await h.done();
  assert.deepEqual(fs.readdirSync(path.join(dir, 'dist')).sort(), ['app.222.js', 'kept.js', 'user.js']); assert.equal(read(dir, '.env'), 'KEY=1');
  assert.equal(h.iso.status, 'merged'); assert.match(h.told(), /2 ignored file\(s\) it deleted in its copy are still in the project/);
});

test('a file that only the project has can be read by its path, and the answer says so', async () => {
  const dir = repo({}); const h = helper(dir); await h.command('npm test');
  write(dir, 'later.txt', 'written by somebody else'); const full = path.join(dir, 'later.txt');
  for (const given of [full, 'later.txt']) { const out = await h.tool('file_read', { path: given }); assert.equal(out.content, 'written by somebody else', given); assert.match(out.workspace, /only in the project folder, not in your copy/); }
  assert.equal((await h.command(`type "${full}"`)).refusal, undefined, 'a command may name it too');
  assert.equal((await h.command(`type "${path.join(dir, 'a.txt')}"`)).refusal?.code, 'own_workspace_path');
  const edit = await h.tool('file_edit', { path: full, oldText: 'somebody', newText: 'nobody' }, 'edit'); assert.equal(edit.ok, false); assert.match(edit.workspace, /file_copy/);
  assert.equal((await h.tool('file_copy', { from: full, to: 'later.txt' }, 'edit')).ok, true); assert.equal(read(h.place.dir, 'later.txt'), 'written by somebody else');
  await h.done(); assert.equal(read(dir, 'later.txt'), 'written by somebody else');
});

test('explicit worktree: what does not fit is named, the rest goes along', async () => {
  const limits = { ...srv.SUBWS_LIMITS }, dir = repo({ '.gitignore': 'big/\nsmall/\n' }, { dirty: d => { write(d, 'big/data.txt', 'x'.repeat(5000)); write(d, 'small/s.txt', 's'); } });
  srv.SUBWS_LIMITS.ignoredBytes = 1000;
  try {
    const auto = helper(dir, { id: 'n0' }); assert.equal(await auto.command('npm test'), null); assert.equal(auto.node.sharedReason, 'large_ignored', 'auto does not open a copy that lacks something');
    const h = helper(dir, { isolationMode: 'worktree' }); await h.place.start();
    assert.deepEqual([has(h.place.dir, 'big'), read(h.place.dir, 'small/s.txt')], [false, 's']);
    const said = h.place.task(`read ${path.join(dir, 'big', 'data.txt')} and ${path.join(dir, 'a.txt')}`);
    assert.match(said, /Not in your copy: big \(too much ignored output\)/); assert.ok(said.includes(path.join(dir, 'big', 'data.txt')) && said.includes(path.join(h.place.dir, 'a.txt')));
    assert.equal((await h.tool('file_read', { path: 'big/data.txt' })).ok, true);
    await h.done();
  } finally { Object.assign(srv.SUBWS_LIMITS, limits); }
});

test('a helper that failed, was stopped or waits for the user keeps what it made, also when git ignores it', async () => {
  const dir = repo({ '.gitignore': 'output/\n*.tfstate\n' });
  for (const [how, want] of [['fail', 'failed'], ['stop', 'stopped']]) {
    const h = helper(dir); await h.command('terraform apply'); const own = h.place.dir; write(own, 'terraform.tfstate', want); await h[how]();
    assert.equal(h.iso.status, want); assert.equal(h.iso.changed, 1); assert.deepEqual(h.iso.changeSummary, ['A terraform.tfstate']); assert.equal(read(own, 'terraform.tfstate'), want);
    assert.match(h.told(), /1 change\(s\) are NOT in the project/);
    if (how === 'stop') { assert.equal((await h.act('merge')).status, 'merged'); assert.equal(read(dir, 'terraform.tfstate'), want); }
  }
  const asked = helper(dir, { isolationMode: 'worktree' }); await asked.place.start(); write(asked.place.dir, 'output/result.csv', '1'); await asked.done();
  assert.equal(asked.iso.status, 'ready'); assert.equal(srv.SubWorkspaceHooks.waiting(asked.iso), true); assert.equal((await asked.act('merge')).status, 'merged'); assert.equal(read(dir, 'output/result.csv'), '1');
  assert.equal(srv.SubWorkspaceHooks.waiting(asked.iso), false);
  const idle = helper(dir, { isolationMode: 'worktree' }); await idle.place.start(); assert.equal(await srv.SubWorkspaceHooks.holdsWork(idle.iso), false, 'cut short before it did anything'); await idle.done(); assert.equal(idle.iso.status, 'clean');
});

test('programs outside get paths in the project, after the changes were merged', async () => {
  const dir = repo({ 'Main.scene': 's\n' }), h = helper(dir), bridge = { serverId: 'blender', toolName: 'run' };
  await h.command('npm test'); const own = h.place.dir;
  write(own, 'Main.scene', 'changed\n'); write(own, 'new.fbx', 'mesh');
  const code = `open_mainfile(filepath='${own.replace(/\\/g, '\\\\')}\\\\new.fbx')`;
  const out = await h.place.route('blender__run', { path: path.join(own, 'Main.scene'), code, folder: own, other: 'C:\\elsewhere\\x' }, { bridge, tier: 'exec' });
  assert.deepEqual(out.args, { path: path.join(dir, 'Main.scene'), code: `open_mainfile(filepath='${dir.replace(/\\/g, '\\\\')}\\\\new.fbx')`, folder: dir, other: 'C:\\elsewhere\\x' });
  assert.equal(read(dir, 'Main.scene'), 'changed\n'); assert.equal(read(dir, 'new.fbx'), 'mesh'); assert.match(out.note, /passed as the same paths in the project/);
  const shown = await h.place.route('office_open', { path: path.join(own, 'report.docx') }, { tier: 'exec' });
  assert.equal(shown.args.path, path.join(dir, 'report.docx')); assert.equal(shown.dir, dir);
  write(own, '.github/workflows/ci.yml', 'on: push\n'); await h.command('npm test');
  for (const name of ['ci.yml', 'my plan(1).yml', '计划 终稿.yml']) {
    write(own, '.github/workflows/' + name, 'on: push\n'); const full = path.join(own, '.github', 'workflows', name);
    for (const args of [{ path: full }, { code: `open ${full} and run` }]) { const refused = await h.place.route('blender__run', args, { bridge, tier: 'exec' }); assert.equal(refused.refusal?.code, 'own_workspace_path', JSON.stringify(args)); assert.ok(refused.refusal.error.includes(name) && /only in your copy/.test(refused.refusal.error)); }
  }
  await h.done();
});

test('containers belong to the project folder: such commands run there', async () => {
  const dir = repo({ 'compose.yaml': 'services: {}\n' }), first = helper(dir);
  assert.equal(await first.command('docker compose up -d'), null); assert.equal(first.node.sharedReason, 'needs_project');
  const h = helper(dir, { id: 'n2' }); await h.command('npm test'); write(h.place.dir, 'a.txt', 'x\n');
  const at = await h.command('docker compose exec web npm test'); assert.equal(at.dir, dir); assert.equal(at.session, h.session); assert.equal(read(dir, 'a.txt'), 'x\n'); assert.match(at.note, /in the project folder itself/);
  assert.equal((await h.command('npm test')).dir, h.place.dir); await h.done();
  for (const task of ['git restore the config', '撤销对 a.txt 的修改', 'discard my local changes', 'start it with docker compose']) assert.equal(srv.subwsSharedReason({ kind: 'orchestrate_agents' }, { task, resources: [] }, config), 'needs_project', task);
});

test('the place of the copy does not stay behind in files its commands wrote', windowsOnly, async () => {
  const dir = repo({ '.gitignore': 'dist/\n', 'conf.json': '{}\n', 'wide.txt': 'x' }), h = helper(dir); await h.command('node setup.js'); const own = h.place.dir;
  write(own, 'conf.json', JSON.stringify({ root: own, url: 'file:///' + own.replace(/\\/g, '/') + '/x.js' }) + '\n'); write(own, 'dist/manifest.txt', 'out: ' + own.replace(/\\/g, '/') + '/dist\r\n');
  write(own, 'wide.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('home=' + own, 'utf16le')])); write(own, 'tool.bin', Buffer.concat([Buffer.from([0, 1, 2]), Buffer.from(own)])); write(own, 'odd.txt', 'folder ' + path.basename(own));
  await h.done();
  assert.deepEqual(JSON.parse(read(dir, 'conf.json')), { root: dir, url: 'file:///' + dir.replace(/\\/g, '/') + '/x.js' }); assert.equal(read(dir, 'dist/manifest.txt'), 'out: ' + dir.replace(/\\/g, '/') + '/dist\r\n');
  assert.equal(fs.readFileSync(path.join(dir, 'wide.txt')).toString('utf16le').slice(1), 'home=' + dir); assert.ok(fs.readFileSync(path.join(dir, 'tool.bin')).includes(own), 'binary files are left as they are');
  assert.deepEqual([...h.iso.pathsFixed].sort(), ['conf.json', 'dist/manifest.txt', 'wide.txt']); assert.deepEqual(h.iso.pathsLeft, ['odd.txt']); assert.match(h.told(), /written the path of its copy into .*check them: odd\.txt/s);
});

test('merge allows files in the own folder inside a read-only second folder while refusing what lies beside it', async () => {
  const dir = repo({ 'more/work/a.txt': 'one\n', 'more/side.txt': 'side\n' }), second = path.join(dir, 'more');
  const h = helper(dir), own = path.join(second, 'work'); await F.add(h.session.id, second); await F.readOnly(h.session.id);
  await h.command('npm test'); const at = h.place.dir;
  write(at, 'more/work/a.txt', 'two\n'); write(at, 'more/side.txt', 'changed\n');
  h.session.cwd = own;   // the thread works in a folder of the second one; a merge still guards with the repository root as fullSession
  await h.done();
  assert.equal(read(dir, 'more/work/a.txt'), 'two\n'); assert.equal(read(dir, 'more/side.txt'), 'side\n');
  assert.deepEqual(missed(h), { 'more/side.txt': 'protected' });
});

test('a refused new name of a move keeps every same-content old file from being deleted alone', async () => {
  const dir = repo({ 'move-a.txt': 'same body\n', 'move-b.txt': 'same body\n', 'other.txt': 'other body\n' });
  const h = helper(dir), own = (await h.command('npm test')).dir;
  for (const name of ['move-a.txt', 'move-b.txt', 'other.txt']) fs.rmSync(path.join(own, name));
  write(own, '.github/workflows/moved.yml', 'same body\n'); write(own, 'landed.txt', 'ok\n');
  await h.done();
  assert.equal(has(dir, '.github/workflows/moved.yml'), false); assert.equal(missed(h)['.github/workflows/moved.yml'], 'protected');
  assert.equal(read(dir, 'move-a.txt'), 'same body\n'); assert.equal(read(dir, 'move-b.txt'), 'same body\n');
  assert.equal(missed(h)['move-a.txt'], 'together'); assert.equal(missed(h)['move-b.txt'], 'together');
  assert.equal(has(dir, 'other.txt'), false, 'content of the refused new name matches only those two'); assert.equal(read(dir, 'landed.txt'), 'ok\n');
});
