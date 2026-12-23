'use strict';
// Undo after a whole folder was deleted or moved: the files come back, and nothing the user did since is touched.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { windowsOnly } = require('../lib/windows-only');
const { repo, srv, cleanup, config } = require('../lib/sub-workspace-fixture');
test.after(cleanup);

let count = 0;
function thread(files) {
  const dir = repo(files), session = { id: 'ses_folder' + (++count), createdAt: 'x', cwd: dir, turnSeq: 1 };
  return {
    id: session.id, ctx: turn => ({ sessionId: session.id, turnSeq: turn, session, config, workingDir: dir }), dir, at: name => path.join(dir, name), has: name => fs.existsSync(path.join(dir, name)), text: name => fs.readFileSync(path.join(dir, name), 'utf8'),
    tool: async (turn, name, args) => { const out = await srv.toolCall(name, args, { sessionId: session.id, turnSeq: turn, session, config, workingDir: dir }); assert.equal(out.ok, true, JSON.stringify(out).slice(0, 400)); return out; },
    undo: (turn, entry) => srv.journalRollback(session.id, turn, entry), index: () => path.join(process.env.RUYI_HOME, 'checkpoints', session.id, 'index.json'),
  };
}
const files = { 'cfg/a.txt': 'A\n', 'cfg/deep/er/b.txt': 'B\n', 'cfg/deep/c.bin': Buffer.from([0, 1, 2, 255]), 'keep.txt': 'k\n' };

test('a deleted folder comes back with everything in it', async () => {
  const t = thread(files);
  await t.tool(1, 'file_delete', { path: 'cfg', recursive: true });
  assert.equal(t.has('cfg'), false);
  const out = await t.undo(1);
  assert.deepEqual([out.ok, out.reverted.length, out.failed], [true, 3, []]);
  assert.deepEqual([t.text('cfg/a.txt'), t.text('cfg/deep/er/b.txt'), [...fs.readFileSync(t.at('cfg/deep/c.bin'))]], ['A\n', 'B\n', [0, 1, 2, 255]]);
  assert.equal((await t.undo(1)).ok, false, 'nothing is left to undo');
});

test('files of one turn: changed, made and then deleted with their folder', async () => {
  const t = thread(files);
  await t.tool(1, 'file_write', { path: 'cfg/a.txt', content: 'changed\n' });
  await t.tool(1, 'file_write', { path: 'cfg/new.txt', content: 'new\n' });
  await t.tool(1, 'file_delete', { path: 'cfg', recursive: true });
  const out = await t.undo(1);
  assert.deepEqual(out.failed, []);
  assert.deepEqual([t.text('cfg/a.txt'), t.has('cfg/new.txt'), t.text('cfg/deep/er/b.txt')], ['A\n', false, 'B\n']);
});

test('one turn after the other: the folder first, then the change before it', async () => {
  const t = thread(files);
  await t.tool(1, 'file_write', { path: 'cfg/a.txt', content: 'one\n' });
  await t.tool(2, 'file_delete', { path: 'cfg/deep', recursive: true });
  await t.tool(3, 'file_delete', { path: 'cfg', recursive: true });
  for (const [turn, look] of [[3, ['one\n', false]], [2, ['one\n', true]], [1, ['A\n', true]]]) {
    const out = await t.undo(turn);
    assert.deepEqual([out.failed, t.text('cfg/a.txt'), t.has('cfg/deep/er/b.txt')], [[], ...look], 'turn ' + turn);
  }
});

test('a moved folder goes back', async () => {
  const t = thread(files);
  await t.tool(1, 'file_move', { from: 'cfg', to: 'other/cfg', recursive: true });
  assert.deepEqual([t.has('cfg'), t.has('other/cfg/deep/er/b.txt')], [false, true]);
  const out = await t.undo(1);
  assert.deepEqual([out.failed, t.text('cfg/deep/er/b.txt'), t.has('other/cfg/a.txt')], [[], 'B\n', false]);
});

test('a move is undone at both ends or not at all: the only copy is never taken away', windowsOnly, async () => {
  const picture = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]), start = () => thread({ 'src/img/a.png': picture, 'src/img/b.txt': 'b\n' });
  const kept = t => assert.deepEqual([fs.readFileSync(t.at('assets/img/a.png')).equals(picture), t.text('assets/img/b.txt')], [true, 'b\n']);
  // The user removed the empty folder that was left.
  const one = start(); await one.tool(1, 'file_move', { from: 'src/img', to: 'assets/img', recursive: true }); fs.rmdirSync(one.at('src'));
  const first = await one.undo(1); assert.deepEqual([first.ok, first.reverted], [false, []]); kept(one);
  assert.deepEqual(first.failed.map(row => row.reason.split(':')[0]).sort(), ['move_kept', 'move_kept', 'workspace_file_changed', 'workspace_file_changed']);
  // Recorded by the published version: the old place cannot be told apart.
  const old = start(); await old.tool(1, 'file_move', { from: 'src/img', to: 'assets/img', recursive: true });
  fs.writeFileSync(old.index(), JSON.stringify(JSON.parse(fs.readFileSync(old.index(), 'utf8')).map(row => { if (row.op === 'delete') { delete row.afterImage; delete row.physicalTarget; delete row.physicalAnchor; } return row; })));
  assert.equal((await old.undo(1)).ok, false); kept(old);
  // One entry alone.
  const alone = start(); await alone.tool(1, 'file_move', { from: 'src/img/b.txt', to: 'b.txt' });
  assert.equal((await alone.undo(1, 1)).failed[0].reason.split(':')[0], 'move_kept'); assert.equal(alone.text('b.txt'), 'b\n');
  assert.equal((await alone.undo(1, 0)).ok, true); assert.equal((await alone.undo(1, 1)).ok, true); assert.deepEqual([alone.text('src/img/b.txt'), alone.has('b.txt')], ['b\n', false]);
  // With overwrite: what was there before does not come back over the only copy of what was moved.
  const over = thread({ 'src/logo.txt': 'moved\n', 'logo.txt': 'before\n' }); await over.tool(1, 'file_move', { from: 'src/logo.txt', to: 'logo.txt', overwrite: true }); fs.rmdirSync(over.at('src'));
  assert.equal((await over.undo(1)).ok, false); assert.equal(over.text('logo.txt'), 'moved\n');
  // The user has a new file at the old place.
  const taken = thread({ 'src/logo.txt': 'moved\n' }); await taken.tool(1, 'file_move', { from: 'src/logo.txt', to: 'logo.txt' }); fs.mkdirSync(taken.at('src'), { recursive: true }); fs.writeFileSync(taken.at('src/logo.txt'), 'mine\n');
  assert.equal((await taken.undo(1)).ok, false); assert.deepEqual([taken.text('src/logo.txt'), taken.text('logo.txt')], ['mine\n', 'moved\n']);
  // Moved on and on in one turn, and only the spelling changed.
  const chain = thread({ 'a.txt': 'x\n' }); await chain.tool(1, 'file_move', { from: 'a.txt', to: 'b/b.txt' }); await chain.tool(1, 'file_move', { from: 'b/b.txt', to: 'c.txt' });
  assert.deepEqual([(await chain.undo(1)).failed, chain.text('a.txt'), chain.has('b/b.txt'), chain.has('c.txt')], [[], 'x\n', false, false]);
  const spelled = thread({ 'data.csv': '1\n' }), renamed = await srv.toolCall('file_move', { from: 'data.csv', to: 'DATA.csv', overwrite: true }, spelled.ctx(1));
  if (renamed.ok) { assert.deepEqual((await spelled.undo(1)).failed, []); assert.ok(fs.readdirSync(spelled.dir).includes('data.csv')); assert.equal(spelled.text('data.csv'), '1\n'); }
  assert.equal(spelled.has('data.csv'), true, JSON.stringify(renamed).slice(0, 200));
  // Too large to keep a copy of.
  const big = thread({ 'big.bin': Buffer.alloc(6 * 1024 * 1024, 7) }); await big.tool(1, 'file_move', { from: 'big.bin', to: 'moved.bin' });
  assert.equal((await big.undo(1)).ok, false); assert.equal(fs.statSync(big.at('moved.bin')).size, 6 * 1024 * 1024);
});

test('a file and a folder of the same name change places, by tools or by a command', async () => {
  const t = thread({ cfg: 'file\n' });
  await t.tool(1, 'file_delete', { path: 'cfg' }); await t.tool(1, 'file_write', { path: 'cfg/deep/a.txt', content: 'a\n' });
  assert.deepEqual([(await t.undo(1)).failed, t.text('cfg')], [[], 'file\n']);
  // As a command leaves it: recorded at the end of the turn, in no particular order.
  const image = text => ({ state: 'file', sha256: require('node:crypto').createHash('sha256').update(text).digest('hex') });
  for (const flip of [false, true]) {
    const c = thread({ 'cfg/a.js': 'a\n', 'cfg/b.js': 'b\n', 'other.js': 'old\n' });
    fs.rmSync(c.at('cfg'), { recursive: true }); fs.writeFileSync(c.at('cfg'), 'file\n'); fs.writeFileSync(c.at('other.js'), 'new\n');
    const rows = [{ tool: 'turn_baseline', filePath: c.at('cfg'), op: 'create', beforeContent: null, confirmed: true, afterImage: image('file\n') }, { tool: 'turn_baseline', filePath: c.at('other.js'), op: 'modify', beforeContent: Buffer.from('old\n'), confirmed: true, afterImage: image('new\n') },
      ...['a', 'b'].map(name => ({ tool: 'turn_baseline', filePath: c.at('cfg/' + name + '.js'), op: 'delete', beforeContent: Buffer.from(name + '\n'), confirmed: true }))];
    assert.deepEqual((await srv.journalRecordMany(c.id, 1, flip ? rows.reverse() : rows)).map(row => row.ok), [true, true, true, true]);
    assert.deepEqual([(await c.undo(1)).failed, c.text('cfg/a.js'), c.text('cfg/b.js'), c.text('other.js')], [[], 'a\n', 'b\n', 'old\n'], 'order ' + flip);
  }
});

test('a folder comes back under its real name, however it was written', windowsOnly, async () => {
  const t = thread({ 'Long Folder Name/a.txt': 'A\n' });
  await t.tool(1, 'file_delete', { path: 'LONG FOLDER NAME', recursive: true });
  assert.deepEqual([(await t.undo(1)).failed, fs.readdirSync(t.dir).includes('Long Folder Name')], [[], true]);
});

test('a link is refused, by whatever name it is reached: what is behind it stays', async () => {
  for (const folder of ['v~1', 'plain']) {
    const t = thread({ 'photos/one.txt': '1\n', 'photos/sub/two.txt': '2\n', [folder + '/x.txt']: 'x\n' }), outside = repo({ 'far.txt': 'f\n' });
    fs.symlinkSync(t.at('photos'), t.at(folder + '/link'), 'junction'); fs.symlinkSync(outside, t.at(folder + '/away'), 'junction');
    for (const [name, args] of [['file_delete', { path: folder + '/link', recursive: true }], ['file_delete', { paths: [folder + '/link'], recursive: true }], ['file_delete', { path: folder + '/away', recursive: true }],
      ['file_move', { from: folder + '/link', to: 'moved', recursive: true }], ['file_delete', { path: folder, recursive: true }]]) {
      const out = await srv.toolCall(name, args, t.ctx(1));
      assert.equal(out.ok, false, name + JSON.stringify(args)); assert.equal(out.code, 'symlink_refused');
      assert.deepEqual([t.text('photos/one.txt'), t.text('photos/sub/two.txt'), fs.readFileSync(path.join(outside, 'far.txt'), 'utf8'), fs.lstatSync(t.at(folder + '/link')).isSymbolicLink()], ['1\n', '2\n', 'f\n', true]);
    }
  }
});

test('what the user put there since stays', async () => {
  const t = thread(files);
  await t.tool(1, 'file_delete', { path: 'cfg', recursive: true });
  fs.mkdirSync(t.at('cfg')); fs.writeFileSync(t.at('cfg/a.txt'), 'mine\n');
  const out = await t.undo(1);
  assert.equal(t.text('cfg/a.txt'), 'mine\n');
  assert.deepEqual([out.failed.map(row => path.basename(row.path)), t.text('cfg/deep/er/b.txt')], [['a.txt'], 'B\n']);
});

test('a link in the place of the folder is not followed', async () => {
  const t = thread(files), elsewhere = repo({ 'x.txt': 'x\n' });
  await t.tool(1, 'file_delete', { path: 'cfg', recursive: true });
  fs.symlinkSync(elsewhere, t.at('cfg'), 'junction');
  const out = await t.undo(1);
  assert.deepEqual([out.ok, out.failed.map(row => /^workspace_file_changed/.test(row.reason))], [false, [true, true, true]]);
  assert.deepEqual([fs.readdirSync(elsewhere).filter(name => name !== '.git').sort(), fs.lstatSync(t.at('cfg')).isSymbolicLink()], [['a.txt', 'x.txt'], true]);
});

test('a folder the user removed or replaced is not made again by a failed undo', async () => {
  const t = thread(files);
  await t.tool(1, 'file_write', { path: 'cfg/a.txt', content: 'agent\n' });
  fs.rmSync(t.at('cfg'), { recursive: true });
  assert.equal((await t.undo(1)).ok, false);
  assert.equal(t.has('cfg'), false);
  // The whole project was replaced by another one at the same path.
  const other = thread(files);
  await other.tool(1, 'file_delete', { path: 'cfg', recursive: true });
  fs.renameSync(other.dir, other.dir + '-old'); fs.mkdirSync(other.dir);
  assert.equal((await other.undo(1)).ok, false);
  assert.deepEqual(fs.readdirSync(other.dir), []);
});

test('an entry whose anchor was tampered with restores nothing', async () => {
  const t = thread(files);
  await t.tool(1, 'file_delete', { path: 'cfg', recursive: true });
  const file = path.join(process.env.RUYI_HOME, 'checkpoints', t.id, 'index.json'), good = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const physicalAnchor of ['..', 7, {}, t.at('cfg'), path.join(t.dir, '..', 'p1'), '']) {
    fs.writeFileSync(file, JSON.stringify(good.map(row => ({ ...row, physicalAnchor }))));
    assert.equal((await t.undo(1)).ok, false, String(physicalAnchor));
    assert.equal(t.has('cfg'), false);
  }
});
