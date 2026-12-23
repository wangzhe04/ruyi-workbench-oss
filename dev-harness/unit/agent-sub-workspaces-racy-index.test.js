'use strict';
// Unit(12b 子工作区)：和 git 索引同一瞬间写下、大小没变的改动不能漏。夹具：lib/sub-workspace-fixture.js(真 git)。
// 只在复制文件不保留时间的系统(Linux)上会漏，而且要碰巧；这里把时间摆成同一刻，那里每次都能撞上。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { git, read, write, repo, helper, cleanup } = require('../lib/sub-workspace-fixture');
test.after(cleanup);

const at = new Date(Math.floor(Date.now() / 1000) * 1000 - 60000);
const same = file => fs.utimesSync(file, at, at);
const indexOf = dir => path.join(git(dir, 'rev-parse', '--absolute-git-dir'), 'index');
// 索引记下 before，随后同一刻写成一样长的 after：git 自己看得出来(它知道索引是哪一刻写的)。
function rewriteWithinOneInstant(dir, file, before, after) {
  write(dir, file, before); same(path.join(dir, file)); git(dir, 'add', file); same(indexOf(dir));
  write(dir, file, after); same(path.join(dir, file));
}
const racy = { config: { 'core.trustctime': 'false' } };

test('a change of the user in the same instant as the index reaches the copy of the helper', async () => {
  const dir = repo({ 'f.txt': 'aaaa\n' }, racy), h = helper(dir, { isolationMode: 'worktree' });
  rewriteWithinOneInstant(dir, 'f.txt', 'aaaa\n', 'bbbb\n');
  await h.place.start();
  assert.equal(read(h.place.dir, 'f.txt'), 'bbbb\n');
});

test('a change of the helper in the same instant as its index is merged back', async () => {
  const dir = repo({ 'f.txt': 'aaaa\n' }, racy), h = helper(dir, { isolationMode: 'worktree' });
  await h.place.start(); const own = h.place.dir;
  rewriteWithinOneInstant(own, 'f.txt', 'aaaa\n', 'cccc\n');
  await h.done(); await h.act('merge');
  assert.equal(h.iso.status, 'merged', JSON.stringify(h.iso));
  assert.equal(read(dir, 'f.txt'), 'cccc\n');
});
