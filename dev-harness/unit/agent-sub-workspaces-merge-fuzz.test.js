'use strict';
// Unit(12b 子工作区)：用户和助手同时乱改一通(改、删、新建，中文、空格、方括号文件名，三种 autocrlf，被忽略的文件)，有时中途先合一次。
// 助手的脚本还随手执行 checkout、restore、clean、stash、reset、apply -R，之后有时接着改、有时 git add。
// 不管合没合进去，用户没提交的内容一个字不少，提交、暂存区、分支不变。种子固定，每轮的改法都能重现；要多跑几轮用 RUYI_FUZZ_ROUNDS、换种子用 RUYI_FUZZ_SEED。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { srv, git, write, has, repo, helper, cleanup } = require('../lib/sub-workspace-fixture');
after(cleanup);

const NAMES = ['src/甲 文件.txt', 'src/b.txt', 'src/deep/er/c d.txt', 'e.txt', 'bin.dat', 'build/out.txt', 'local.cfg', 'tmp/note.md', 'src/[g].txt', 'h#!.txt'];
const bytes = (dir, file) => { try { return fs.readFileSync(path.join(dir, file)); } catch { return null; } };
const walk = (dir, rel = '') => fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap(entry => entry.name === '.git' ? [] : entry.isDirectory() ? walk(dir, path.posix.join(rel, entry.name)) : [path.posix.join(rel, entry.name)]);
const all = dir => new Map(walk(dir).map(file => [file, bytes(dir, file)]));
const same = (a, b) => a === b || !!a && !!b && a.equals(b);
const lines = tag => Array.from({ length: 12 }, (_, i) => `${tag} line ${i}`);

function dice(seed) {
  let state = seed;
  const next = () => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return { next, pick: list => list[Math.floor(next() * list.length)] };
}
// zone：两边多半改不同的行(能合到一起)，偶尔改同几行(撞车)。
function mess(dir, who, zone, { next, pick }, log) {
  for (let left = 1 + Math.floor(next() * 4); left > 0; left--) {
    const file = pick(walk(dir).filter(name => name !== '.gitignore')) || 'e.txt', old = bytes(dir, file), op = next();
    if (op < 0.65 && old) {
      if (file.endsWith('.dat')) { fs.writeFileSync(path.join(dir, file), Buffer.from([0, 1, 2, ...Buffer.from(who + next())])); log.push([who, 'bytes', file]); continue; }
      const text = old.toString('utf8'), eol = text.includes('\r\n') ? '\r\n' : '\n', rows = text.split(eol);
      rows[(zone === 'top' ? 0 : 8) + Math.floor(next() * 3)] = `${who} EDIT ${Math.floor(next() * 1e6)}`;
      fs.writeFileSync(path.join(dir, file), rows.join(eol)); log.push([who, 'edit', file]);
    } else if (op < 0.8 && old) { fs.unlinkSync(path.join(dir, file)); log.push([who, 'delete', file]); }
    else { const made = pick(['new/', 'src/', 'build/', 'tmp/']) + pick(['n1.txt', 'n2.txt', '新 3.txt']); if (!has(dir, made)) { write(dir, made, lines(who + next()).join('\n')); log.push([who, 'new', made]); } }
  }
}
// 脚本里的 git：如意看不见，用户没提交的内容在助手那份里会被它冲掉。返回做过的事，没有就是空。
const SCRIPTS = [['checkout', '--', '.'], ['checkout', 'HEAD', '--', '.'], ['checkout', 'HEAD~1', '--', '.'], ['restore', '.'], ['restore', '--source=HEAD', '--staged', '--worktree', '.'], ['clean', '-fdq'], ['stash'], ['stash', '-u'],
  ['reset', '-q', '--hard'], ['checkout', '--', 'ONE'], ['clean', '-fdq', '--', 'src'], ['status'], ['add', '-A']];
function spoil(dir, { next, pick }, log) {
  if (next() < 0.35) return false;
  let undone = false;
  for (let left = 1 + Math.floor(next() * 3); left > 0; left--) {
    const args = pick(SCRIPTS).map(word => word === 'ONE' ? pick(walk(dir).filter(name => !/^(?:build|tmp)\/|^local/.test(name))) || 'e.txt' : word);
    try { git(dir, ...args); } catch { /* git 自己不肯做的 */ }
    log.push(['SCRIPT', args.join(' ')]); undone ||= !['status', 'add'].includes(args[0]);
  }
  return undone;
}
async function round(seed) {
  const luck = dice(seed), crlf = luck.next() < 0.5, autocrlf = luck.pick(['false', 'true', 'input']), log = [];
  const files = Object.fromEntries(NAMES.map((name, i) => [name, name.endsWith('.dat') ? Buffer.from([0, 9, 9, i]) : lines(name).join(crlf && i % 2 ? '\r\n' : '\n')]));
  const dir = repo({ ...files, '.gitignore': 'build/\ntmp/\nlocal.cfg\n' }, { config: { 'core.autocrlf': autocrlf } });
  fs.appendFileSync(path.join(dir, 'e.txt'), 'second commit\n'); git(dir, 'commit', '-qam', 'two');
  const versions = [all(dir)];   // 提交过、暂存过的样子
  mess(dir, 'USER0', 'top', luck, log);
  if (luck.next() < 0.5) { git(dir, 'add', '-A'); versions.push(all(dir)); mess(dir, 'USER1', 'top', luck, log); }   // 暂存过一版，之后又改
  const state = () => ['rev-parse HEAD', 'diff --cached', 'symbolic-ref HEAD', 'for-each-ref refs/heads refs/tags'].map(args => git(dir, ...args.split(' '))).join('|'), before = state();
  // 有时用户在开副本的那几秒里还在存文件。
  const h = helper(dir), saving = luck.next() < 0.5, pause = Math.floor(luck.next() * 2500), opening = h.command('npm test');
  if (saving) { await new Promise(resolve => setTimeout(resolve, pause)); mess(dir, 'USER2', 'top', luck, log); }
  await opening; const own = h.place.dir;
  if (!own) assert.fail(`seed ${seed} ${JSON.stringify({ crlf, autocrlf, log })}: not opened (${h.node.sharedReason}): ` + await srv.subwsOpen({ cwd: dir, auto: true, sessionId: 's', runId: 'r', nodeId: 'n' }).then(() => 'a second try worked', error => error.stack));
  const copied = all(own), start = saving ? copied : all(dir);
  assert.deepEqual([...start.keys()].filter(name => !same(start.get(name), copied.get(name))), [], `seed ${seed}: the copy is the project, byte for byte`);
  // 用户没提交的：打开时就和上一次提交或暂存的样子不同的。
  const open = new Set(git(dir, '-c', 'core.quotepath=false', 'status', '--porcelain', '-z', '-uall', '--no-renames').split('\0').map(row => row.replace(/^.{1,2} /, '')).filter(Boolean));
  mess(own, 'HELP0', 'bottom', luck, log); const undone = spoil(own, luck, log); mess(own, 'HELP', 'bottom', luck, log); mess(dir, 'USER', luck.next() < 0.8 ? 'top' : 'bottom', luck, log);
  const user = all(dir), mine = all(own);
  let status;
  if (luck.next() < 0.4) { await h.place.route('file_write', { path: 'x', content: '' }, { tier: 'edit' }); status = 'now ' + (await h.place.mergeNow()).status; }
  else { await h.done(); status = h.iso.status; }
  const now = all(dir), why = name => `seed ${seed} ${status} ${name} ${JSON.stringify({ crlf, autocrlf, log })}`;
  const users = body => (body || Buffer.from('')).toString('utf8').split(/\r?\n/).filter(row => /^USER\d? EDIT|^USER\S* line [0-2]$/.test(row));
  // 脚本还原过之后，用户没提交的内容：要么原样，要么他写的每一行都还在。
  const kept = (name, u, got) => { if (!same(got, u)) { assert.ok(u && got, 'not deleted, not brought back: ' + why(name)); for (const row of users(u)) assert.ok(got.toString('utf8').includes(row), 'the user\'s line is still there: ' + why(name)); assert.ok(!versions.some(old => same(old.get(name), got)), 'not set back: ' + why(name)); } };
  for (const name of new Set([...user.keys(), ...now.keys(), ...mine.keys()])) {
    if (undone && open.has(name)) { kept(name, user.get(name) || null, now.get(name) || null); continue; }
    const was = start.get(name) || null, u = user.get(name) || null, m = mine.get(name) || null, got = now.get(name) || null, byUser = !same(was, u), byHelper = !same(was, m);
    if (/conflict|blocked/.test(status) || byUser && !byHelper || !byUser && !byHelper) assert.ok(same(got, u), 'the user\'s version stays: ' + why(name));
    else if (byUser) { if (!same(got, u)) for (const row of users(u).filter(row => !users(was).includes(row))) assert.ok(got?.toString('utf8').includes(row), 'the user\'s line is still there: ' + why(name)); }
    else if (/merged$/.test(status) && !undone && (m || !/^(?:tmp\/|local)/.test(name))) assert.ok(same(got, m), 'the helper\'s version arrived: ' + why(name));   // 它删掉的忽略文件不跟着删
  }
  if (status.startsWith('now')) {   // 中途合过一次，接着干：又写、又还原，再合。用户中途改的也在内。
    const theirs = [...new Set([...open, ...[...user.keys(), ...start.keys()].filter(name => !same(user.get(name), start.get(name)))])];
    mess(own, 'HELP2', 'bottom', luck, log); const again = spoil(own, luck, log); mess(own, 'HELP3', 'bottom', luck, log);
    await h.done(); status += ', then ' + h.iso.status; const last = all(dir);
    if (undone || again) for (const name of theirs) if (!/^(?:build|tmp)\/|^local/.test(name)) kept(name, now.get(name) || null, last.get(name) || null);
  }
  // 有一部分没合进去：用户把合进来的改回去一些、又写了些，再按一次合并。没点名同意的不动，已经合过的不会再来一遍。
  if (h.iso?.path && ['partial', 'merged'].includes(h.iso.status)) {
    const left = new Set(h.iso.notMerged.map(row => row.path)), merged = all(dir), came = new Set(h.iso.merged);   // 两边都构建过的产物只说一声、不列名：没合过的不算「再来一遍」
    for (const [name, body] of start) if (luck.next() < 0.5 && !same(merged.get(name), body)) { try { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), body); log.push(['UNDO', name]); } catch { /* 那里现在是文件夹 */ } }
    mess(dir, 'USER3', 'top', luck, log); const last = all(dir); await h.act('merge'); const end = all(dir); status += ', again ' + h.iso.status;
    for (const name of new Set([...last.keys(), ...end.keys()])) if (!left.has(name) && (came.has(name) || !name.startsWith('build/'))) assert.ok(same(last.get(name), end.get(name)), 'merging again brings nothing back: ' + why(name));
  }
  assert.equal(state(), before, 'commit, index, branch: ' + why(''));
  return status;
}
test('random edits on both sides: nothing of the user is lost', { timeout: 900000 }, async () => {
  const first = Number(process.env.RUYI_FUZZ_SEED) || 20261222, count = Number(process.env.RUYI_FUZZ_ROUNDS) || 10, seen = {};
  // 红过的种子每次都跑。20332493：用户没提交的新文件，脚本 add -A、stash -u 收走，助手又建了一个同名的，用户写的行一行不剩。
  // 217705：两边都删了同一个文件，合过一次之后助手的脚本又把它取了回来。
  const seeds = [...(process.env.RUYI_FUZZ_SEED ? [] : [20332493, 217705]), ...Array.from({ length: count }, (_, i) => first + i * 7919)];
  await Promise.all(Array.from({ length: 4 }, async () => { for (let seed; (seed = seeds.shift()) !== undefined;) { const status = await round(seed); seen[status] = (seen[status] || 0) + 1; } }));
  if (count >= 8) assert.ok(Object.keys(seen).some(status => /merged/.test(status)), JSON.stringify(seen));   // 只跑一两个种子时不一定碰得上
  if (process.env.RUYI_FUZZ_ROUNDS) console.log(JSON.stringify(seen));
});
