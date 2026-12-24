'use strict';
// Unit(12b 子工作区)：合过一次之后再合、合不进去时用户怎么办、开副本的那几秒里用户还在存文件。夹具：lib/sub-workspace-fixture.js(真 git)。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const { base, srv, git, read, write, has, repo, helper, config, cleanup } = require('../lib/sub-workspace-fixture');
test.after(cleanup);
const win = process.platform === 'win32';
const missed = h => Object.fromEntries((h.iso?.notMerged || []).map(row => [row.path, row.reason]));
const big = letter => letter.repeat(6 * 1024 * 1024);

test('after a partial merge, merging again brings only what is still missing', async () => {
  const dir = repo({ 'b.txt': 'b\n', 'gone.txt': 'keep me\n', 'line.txt': 'x=1\n' }, { dirty: d => write(d, 'mine.txt', 'my notes\n') });
  const h = helper(dir); await h.command('npm test'); const own = h.place.dir;
  write(own, 'b.txt', 'helper\n'); write(own, 'made.txt', 'made\n'); write(own, 'kept.txt', 'kept\n'); write(own, 'line.txt', 'x=2\n'); fs.unlinkSync(path.join(own, 'gone.txt')); fs.unlinkSync(path.join(own, 'mine.txt'));
  await h.done(); assert.equal(h.iso.status, 'partial'); assert.deepEqual(missed(h), { 'mine.txt': 'user_work' }); assert.equal(has(dir, 'gone.txt'), false);
  // 用户不要其中几处：改回去、找回来、删掉并提交；合进来的那一行他接着写。
  write(dir, 'b.txt', 'b\n'); write(dir, 'gone.txt', 'keep me\n'); write(dir, 'line.txt', 'x=3\n'); fs.unlinkSync(path.join(dir, 'made.txt')); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'without made.txt');
  const now = () => ['b.txt', 'gone.txt', 'line.txt', 'kept.txt', 'made.txt'].map(name => read(dir, name)), want = ['b\n', 'keep me\n', 'x=3\n', 'kept\n', '<ENOENT>'];
  assert.equal((await h.act('merge', false)).status, 'partial'); assert.deepEqual(now(), want); assert.equal(read(dir, 'mine.txt'), 'my notes\n');
  assert.equal((await h.act('merge', true, { include: ['mine.txt'] })).status, 'merged'); assert.deepEqual(now(), want); assert.equal(has(dir, 'mine.txt'), false);
  // 从卡片上合的也一样；被忽略的文件也一样。
  const two = repo({ 'b.txt': 'b\n', '.gitignore': 'local/\n' }, { dirty: d => { write(d, 'mine.txt', 'my notes\n'); write(d, 'local/n.json', '1\n'); } }), asked = helper(two, { isolationMode: 'worktree' }); await asked.place.start();
  write(asked.place.dir, 'b.txt', 'helper\n'); write(asked.place.dir, 'local/n.json', '2\n'); fs.unlinkSync(path.join(asked.place.dir, 'mine.txt')); await asked.done();
  assert.equal((await asked.act('merge')).status, 'partial'); assert.equal(read(two, 'b.txt'), 'helper\n'); assert.equal(read(two, 'local/n.json'), '2\n'); write(two, 'b.txt', 'b\n'); write(two, 'local/n.json', '1\n');
  assert.equal((await asked.act('merge', true, { include: ['mine.txt'] })).status, 'merged'); assert.equal(read(two, 'b.txt'), 'b\n'); assert.equal(read(two, 'local/n.json'), '1\n');
});

test('an ignored file the user saves right after a merge is not overwritten by the next one', async () => {
  const dir = repo({ '.gitignore': 'local/\n' }, { dirty: d => write(d, 'local/n.json', '1\n') }), h = helper(dir); await h.command('npm test'); write(h.place.dir, 'local/n.json', '2\n'); await h.command('npm test');
  // 刚写进去，用户就在上面又存了一次(写完之后、记账之前)。
  const real = fs.promises.rename; fs.promises.rename = async (from, to) => { await real(from, to); if (String(to).endsWith('n.json') && String(to).startsWith(dir)) setTimeout(() => write(dir, 'local/n.json', 'USER\n'), 20); };
  try { assert.equal((await h.place.mergeNow()).status, 'merged'); } finally { fs.promises.rename = real; }
  assert.equal(read(dir, 'local/n.json'), 'USER\n'); write(h.place.dir, 'local/n.json', '3\n'); await h.done(); assert.equal(read(dir, 'local/n.json'), 'USER\n'); assert.deepEqual(missed(h), { 'local/n.json': 'both_changed' });
});

test('what the user saves while a copy is being made is not taken for the helper\'s change', async () => {
  const real = fs.promises.copyFile, during = async (dir, texts, work) => {   // 用户恰好在复制这个文件之前又存了一次
    fs.promises.copyFile = async (from, ...rest) => { if (texts.length && path.resolve(String(from)) === path.join(dir, 'notes.txt')) { const text = texts.shift(); if (text === null) fs.unlinkSync(path.join(dir, 'notes.txt')); else write(dir, 'notes.txt', text); } return real(from, ...rest); };
    try { return await work(); } finally { fs.promises.copyFile = real; }
  };
  for (const [first, last] of [['draft 1, a wrong sentence\n', 'draft 0\n'], ['draft 1\n', 'draft 1 and more\n'], [null, 'draft 0\n']]) {
    const dir = repo({ 'notes.txt': 'start\n', 'b.txt': 'b\n' }, { config: { 'core.autocrlf': 'true' }, dirty: d => write(d, 'notes.txt', 'draft 0\n') }), h = helper(dir);
    await during(dir, [first], () => h.command('npm test')); assert.ok(h.place.dir, h.node.sharedReason); assert.equal(read(h.place.dir, 'notes.txt'), 'draft 0\n', 'the copy is the project at one moment');
    write(dir, 'notes.txt', last); write(h.place.dir, 'b.txt', 'helper\n'); await h.done();
    assert.deepEqual([h.iso.status, h.iso.merged, read(dir, 'notes.txt'), read(dir, 'b.txt')], ['merged', ['b.txt'], last, 'helper\n']);
  }
  // 中途把项目的新内容带给助手时也一样。
  const dir = repo({ 'notes.txt': 'start\n', 'b.txt': 'b\n' }), h = helper(dir); await h.command('npm test'); write(h.place.dir, 'b.txt', 'one\n'); write(dir, 'notes.txt', 'draft 0\n'); await h.command('npm test');
  await during(dir, ['draft 1, a wrong sentence\n'], () => h.place.mergeNow()); write(dir, 'notes.txt', 'draft 0\n'); write(h.place.dir, 'b.txt', 'two\n'); await h.done();
  assert.deepEqual([read(dir, 'notes.txt'), read(dir, 'b.txt')], ['draft 0\n', 'two\n']); assert.deepEqual(h.iso.merged, ['b.txt']);
});

test('a conflict on the card: both versions are put into the folder, editing them and merging again works', async () => {
  for (const how of ['failed', 'worktree', 'model']) {
    const dir = repo({ 'z.txt': 'z\n' }), h = helper(dir, how === 'worktree' ? { isolationMode: 'worktree' } : {}); if (how === 'worktree') await h.place.start(); else await h.command('npm test'); const own = h.place.dir;
    write(own, 'a.txt', 'one\nHELPER\nthree\nfour\nfive\n'); write(own, 'new.txt', 'new\n'); await (how === 'worktree' ? h.done() : h.fail());
    write(dir, 'a.txt', 'one\nUSER\nthree\nfour\nfive\n'); const act = () => h.act('merge', how !== 'model');
    assert.equal((await act()).status, 'conflict'); assert.deepEqual(h.iso.conflicts, ['a.txt']); assert.match(read(own, 'a.txt'), /<<<<<<< this copy\nHELPER\n=======\nUSER\n>>>>>>> project now\n/); assert.match(h.told(), /between the lines.*merge again/s);
    assert.equal((await act()).status, 'conflict', 'not settled yet'); assert.equal(read(dir, 'a.txt'), 'one\nUSER\nthree\nfour\nfive\n'); assert.equal(has(dir, 'new.txt'), false);
    write(own, 'a.txt', 'one\nUSER and HELPER\nthree\nfour\nfive\n'); const done = await act(); assert.equal(done.status, 'merged', JSON.stringify(done));
    assert.deepEqual(['a.txt', 'new.txt'].map(name => read(dir, name)), ['one\nUSER and HELPER\nthree\nfour\nfive\n', 'new\n']);
  }
  // 没法用标记表达的(一边删了、不是文本)：别的照合，剩下的点名。
  const dir = repo({ 'z.txt': 'z\n', 'p.bin': Buffer.from([0, 1, 2]) }), h = helper(dir); await h.command('npm test'); const own = h.place.dir;
  write(own, 'z.txt', 'helper\n'); write(own, 'p.bin', Buffer.from([0, 9])); write(own, 'new.txt', 'new\n'); fs.unlinkSync(path.join(dir, 'z.txt')); write(dir, 'p.bin', Buffer.from([0, 7, 7])); await h.fail();
  assert.equal((await h.act('merge')).status, 'partial'); assert.deepEqual(missed(h), { 'p.bin': 'two_versions', 'z.txt': 'two_versions' }); assert.equal(read(dir, 'new.txt'), 'new\n'); assert.equal(has(dir, 'z.txt'), false); assert.deepEqual([...fs.readFileSync(path.join(dir, 'p.bin'))], [0, 7, 7]);
});

test('a folder that became a file, or the other way round: all of it or nothing', async () => {
  const swap = (own, name, text) => { fs.rmSync(path.join(own, name), { recursive: true }); write(own, name, text); };
  const dir = repo({ 'cfg/a.txt': 'A\n', 'cfg/deep/b.txt': 'B\n' }), h = helper(dir); await h.command('npm test'); swap(h.place.dir, 'cfg', 'all in one file\n'); await h.done();
  assert.equal(h.iso.status, 'merged', JSON.stringify(h.iso)); assert.equal(read(dir, 'cfg'), 'all in one file\n');
  // 撤销先拿掉这个文件，再把文件夹里的那些放回去。
  assert.deepEqual((await srv.journalRollback(h.session.id, 1)).reverted.map(row => path.basename(row.path)), ['cfg', 'b.txt', 'a.txt']); assert.equal(git(dir, 'status', '--porcelain'), '');
  // 那个文件夹里还有别的东西：一样也不动，说清楚。
  const two = repo({ 'cfg/a.txt': 'A\n', 'b.txt': 'b\n', '.gitignore': '*.key\n' }, { dirty: d => write(d, 'cfg/my.key', 'secret\n') }), k = helper(two); await k.command('npm test'); swap(k.place.dir, 'cfg', 'file\n'); write(k.place.dir, 'b.txt', 'helper\n'); await k.done();
  assert.deepEqual(missed(k), { cfg: 'folder_there', 'cfg/a.txt': 'folder_there' }); assert.deepEqual(['cfg/a.txt', 'cfg/my.key', 'b.txt'].map(name => read(two, name)), ['A\n', 'secret\n', 'helper\n']);
  // 被忽略的文件换成了文件夹。
  const three = repo({ '.gitignore': 'out/\n', 'b.txt': 'b\n' }, { dirty: d => write(d, 'out/O.TXT', 'user\n') }), i = helper(three); await i.command('npm test'); swap(i.place.dir, 'out/O.TXT', 'x'); fs.unlinkSync(path.join(i.place.dir, 'out/O.TXT')); write(i.place.dir, 'out/O.TXT/inner.txt', 'in\n'); write(i.place.dir, 'b.txt', 'helper\n'); await i.done();
  assert.equal(i.iso.status, 'partial', JSON.stringify(i.iso)); assert.equal(read(three, 'b.txt'), 'helper\n'); assert.equal(read(three, 'out/O.TXT'), 'user\n');
  // 冲突里点名的是真的有的文件。
  const four = repo({ 'e.txt': 'e\n' }), c = helper(four); await c.command('npm test'); swap(c.place.dir, 'e.txt', 'x'); fs.unlinkSync(path.join(c.place.dir, 'e.txt')); write(c.place.dir, 'e.txt/in.txt', 'in\n'); write(four, 'e.txt', 'USER\n'); await c.done();
  assert.ok(!JSON.stringify(c.iso).includes('e.txt~'), JSON.stringify(c.iso)); assert.equal(read(four, 'e.txt'), 'USER\n');
});

test('a large file with uncommitted work is replaced only after a yes, and nobody says it can be undone', async () => {
  const dir = repo({ 'big.csv': 'start\n', 'b.txt': 'b\n' }, { dirty: d => write(d, 'big.csv', big('u')) }), h = helper(dir); await h.command('npm test'); write(h.place.dir, 'big.csv', 'helper\n'); write(h.place.dir, 'b.txt', 'helper\n'); await h.done();
  assert.equal(read(dir, 'big.csv').length, big('u').length); assert.equal(read(dir, 'b.txt'), 'helper\n'); assert.deepEqual(missed(h), { 'big.csv': 'no_undo' });
  assert.equal((await h.act('merge')).status, 'partial'); assert.equal(read(dir, 'big.csv').length, big('u').length);
  assert.equal((await h.act('merge', true, { include: ['big.csv'] })).status, 'merged'); assert.equal(read(dir, 'big.csv'), 'helper\n');
  assert.deepEqual(h.iso.noUndo, ['big.csv']); assert.match(h.told(), /cannot be undone: big\.csv/); assert.doesNotMatch(h.told(), /can be undone/);
  // 显式 worktree：按之前就看得到要点头的是哪个。
  const asked = helper(repo({ 'big.csv': 'start\n' }, { dirty: d => write(d, 'big.csv', big('u')) }), { isolationMode: 'worktree' }); await asked.place.start(); write(asked.place.dir, 'big.csv', 'helper\n'); await asked.done();
  assert.deepEqual(asked.iso.withheld, [{ path: 'big.csv', reason: 'no_undo' }]);
});

test('a helper that was cancelled or blocked has ended: its changes can be merged and thrown away', async () => {
  for (const status of ['cancelled', 'blocked']) for (const action of ['merge', 'discard']) {
    const dir = repo({ 'b.txt': 'b\n' }), h = helper(dir); await h.command('npm test'); write(h.place.dir, 'b.txt', 'two hours of work\n'); await h.stop();
    h.node.status = status; const done = await h.act(action);
    assert.equal(done.ok, true, status + '/' + action + ' ' + JSON.stringify(done)); assert.equal(read(dir, 'b.txt'), action === 'merge' ? 'two hours of work\n' : 'b\n');
  }
});

test('unmerged changes are kept for seven days after the last use, and the card knows until when', async () => {
  const dir = repo({ 'b.txt': 'b\n' }), h = helper(dir); await h.command('npm test'); const own = h.iso.path; write(own, 'b.txt', 'first\n'); await h.fail(); const day = 24 * 3600 * 1000;
  assert.ok(Math.abs(Date.parse(h.iso.keptUntil) - Date.now() - 7 * day) < day / 24, h.iso.keptUntil); assert.match(h.told(), /kept until \d{4}-\d\d-\d\d/);
  await srv.saveAgentRun(h.run); const age = days => { const file = srv.subwsMetaFile(own), meta = JSON.parse(fs.readFileSync(file, 'utf8')), then = new Date(Date.now() - days * day).toISOString(); fs.writeFileSync(file, JSON.stringify({ ...meta, createdAt: then, ...(meta.usedAt ? { usedAt: then } : {}) })); };
  age(8); const again = helper(dir, { node: { isolation: h.iso } }); await again.place.start(); assert.equal(again.iso.path, own); write(own, 'fresh.txt', 'work of today\n'); await again.fail(); await srv.saveAgentRun(again.run);
  await srv.SubWorkspaceHooks.sweep(); assert.ok(has(own, 'fresh.txt'), 'used today'); age(8); await srv.SubWorkspaceHooks.sweep(); assert.equal(has(own, 'fresh.txt'), false);
});

test('a repository the helper makes inside the project comes along when nothing of that name is there', async () => {
  const lib = repo({ 'x.js': 'x\n' }), dir = repo({ 'b.txt': 'b\n' }), h = helper(dir); await h.command('npm test'); const own = h.place.dir;
  cp.execFileSync('git', ['clone', '-q', '-c', 'core.autocrlf=false', lib, path.join(own, 'tool')], { stdio: 'ignore' }); fs.mkdirSync(path.join(own, 'fresh')); git(path.join(own, 'fresh'), 'init', '-q'); write(own, 'fresh/f.txt', 'f\n'); write(own, 'b.txt', 'helper\n'); await h.done();
  assert.equal(h.iso.status, 'merged', JSON.stringify(h.iso)); assert.equal(read(dir, 'tool/x.js'), 'x\n'); assert.equal(git(path.join(dir, 'tool'), 'status', '--porcelain'), ''); assert.equal(read(dir, 'fresh/f.txt'), 'f\n'); assert.match(h.told(), /repositor.*tool/s);
  // 项目里已经有这个名字：不动，点名。
  const two = repo({ 'b.txt': 'b\n' }), k = helper(two); await k.command('npm test'); cp.execFileSync('git', ['clone', '-q', '-c', 'core.autocrlf=false', lib, path.join(k.place.dir, 'tool')], { stdio: 'ignore' }); write(two, 'tool/mine.txt', 'mine\n'); write(k.place.dir, 'b.txt', 'helper\n'); await k.done();
  assert.deepEqual(missed(k), { tool: 'nested_repo' }); assert.equal(read(two, 'b.txt'), 'helper\n', 'the rest is merged'); assert.equal(has(two, 'tool/x.js'), false); assert.equal(read(two, 'tool/mine.txt'), 'mine\n');
  // 说了要克隆的，一开始就在项目里做。
  const first = helper(repo()); assert.equal(await first.command('git clone https://example.invalid/x.git vendor/x'), null); assert.equal(first.node.sharedReason, 'needs_project');
  if (win) { const n = helper(repo({ 'b.txt': 'b\n' })); await n.command('npm test'); write(n.place.dir, 'b.txt', 'helper\n'); fs.writeFileSync('\\\\?\\' + path.join(n.place.dir, 'nul'), 'oops'); await n.done(); assert.equal(n.iso.status, 'merged', JSON.stringify(n.iso)); }
});

test('a Git filter that takes something out of a file does not take it out of the user\'s file', async () => {
  const filter = { 'filter.nopass.clean': 'sed -e s/password=.*/password=/', 'filter.nopass.smudge': 'cat' };
  const dir = repo({ '.gitattributes': '*.ini filter=nopass\n', 'conf.ini': 'host=a\npassword=hunter2\nport=1\n\n\n\n\nend=1\n' }, { config: filter }), h = helper(dir, { isolationMode: 'worktree' }); await h.place.start(); const own = h.place.dir;
  assert.match(read(own, 'conf.ini'), /hunter2/); write(own, 'conf.ini', read(own, 'conf.ini').replace('port=1', 'port=2')); await h.done(); assert.equal((await h.act('merge')).status, 'merged'); assert.equal(read(dir, 'conf.ini'), 'host=a\npassword=hunter2\nport=2\n\n\n\n\nend=1\n');
  // 两边都改过：合出来的那份会少掉它，不写。
  const both = helper(dir, { isolationMode: 'worktree', id: 'n2' }); await both.place.start(); write(both.place.dir, 'conf.ini', read(both.place.dir, 'conf.ini').replace('port=2', 'port=3')); write(both.place.dir, 'n.txt', 'n\n'); await both.done(); write(dir, 'conf.ini', read(dir, 'conf.ini').replace('end=1', 'end=2'));
  assert.equal((await both.act('merge')).status, 'partial'); assert.deepEqual(missed(both), { 'conf.ini': 'two_versions' }); assert.match(read(dir, 'conf.ini'), /hunter2\nport=2[^]*end=2/); assert.equal(read(dir, 'n.txt'), 'n\n');
});

test('waiting for the project folder, a stash that did not apply, a repository without all its files', async () => {
  const dir = repo({ 'b.txt': 'b\n' }), h = helper(dir); await h.command('npm test'); write(h.place.dir, 'b.txt', 'helper\n'); await h.fail();
  const lease = await srv.acquireResourceLease('other', [srv.normalizeAgentResource('workspace:' + dir, dir)]); const first = h.act('merge'); await new Promise(resolve => setTimeout(resolve, 300));
  const second = await h.act('merge'); assert.equal(second.code, 'merging', JSON.stringify(second)); srv.releaseResourceLease(lease); assert.equal((await first).status, 'merged');
  const two = repo({ 'b.txt': 'b\n' }), s = helper(two); await s.command('npm test'); write(s.place.dir, 'c.txt', 'helper\n');
  write(two, 'b.txt', 'stashed\n'); git(two, 'stash'); write(two, 'b.txt', 'other\n'); git(two, 'commit', '-qam', 'other'); assert.throws(() => git(two, 'stash', 'pop')); await s.done();
  assert.equal(s.iso.status, 'blocked', JSON.stringify(s.iso)); assert.equal(s.iso.blocked.reason, 'mid_merge'); assert.equal(has(two, 'c.txt'), false); git(two, 'checkout', '--theirs', '--', 'b.txt'); git(two, 'add', 'b.txt'); assert.equal((await s.act('merge')).status, 'merged');
  // 只取了一部分内容的克隆：核对时不去连用户的服务器。
  const far = repo({ 'b.txt': 'b\n' }); git(far, 'config', 'uploadpack.allowFilter', 'true'); git(far, 'config', 'uploadpack.allowAnySHA1InWant', 'true'); const near = path.join(base, 'near'); cp.execFileSync('git', ['clone', '-q', '--filter=blob:none', 'file:///' + far.replace(/\\/g, '/'), near], { stdio: 'ignore' });
  for (const [key, value] of [['user.name', 'U'], ['user.email', 'u@x']]) git(near, 'config', key, value); write(near, 'b.txt', 'user\n'); const log = path.join(base, 'trace.txt'), p = helper(near); process.env.GIT_TRACE = log;
  try { await p.command('npm test'); assert.ok(p.place.dir, p.node.sharedReason); fs.appendFileSync(path.join(p.place.dir, 'b.txt'), 'helper\n'); await p.done(); } finally { delete process.env.GIT_TRACE; }
  assert.equal(read(near, 'b.txt'), 'user\nhelper\n'); assert.equal(/run_command:.*\bfetch\b/.test(fs.readFileSync(log, 'utf8')), false, fs.readFileSync(log, 'utf8').split('\n').find(line => /\bfetch\b/.test(line)));
});

test('a project that is a whole drive: its paths in commands are taken as the copy', { skip: !win }, () => {
  const iso = { repoRoot: 'P:\\', path: 'C:\\copy' }, turn = text => srv.subwsRewrite(text, iso, { short: false });
  assert.equal(turn('node P:\\tools\\gen.js "P:\\my docs\\a.md"'), 'node C:\\copy\\tools\\gen.js "C:\\copy\\my docs\\a.md"');
  assert.equal(turn('echo STEP:1 http://x/p/y'), 'echo STEP:1 http://x/p/y');
});
