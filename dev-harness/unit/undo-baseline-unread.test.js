'use strict';
// 3.2.1: a file or folder that cannot be read for a moment when the turn begins was booked as "created" at its end, and
// undo deleted it. What was not seen at the start is unknown: nothing is recorded for it, and undo leaves it alone.
// RUYI_TEST_SERVER_JS points at another server.js, to see these tests fail without the repair.
const test = require('node:test'), assert = require('node:assert/strict'), cp = require('node:child_process'), fs = require('node:fs'), path = require('node:path');
const fsp = require('node:fs/promises');   // the same object as in server.js
const { cleanup, base, git, repo } = require('../lib/sub-workspace-fixture');
const { duringCliCall } = require('../lib/folder-turns');
const api = require('../lib/server-internals').loadServerInternals(['registerWorkspaceAttribution', 'cliWorksInSecond', 'captureWorkspaceTurnBaseline', 'reconcileWorkspaceTurnBaseline', 'journalRollback', 'journalReadIndex']);
test.after(cleanup);
process.env.RUYI_WORKSPACE_BASELINE_BUDGET_MS = '15000';   // a slow computer is not what is tested here

let count = 0;
function folder(files) {
  const dir = path.join(base, 'plain' + ++count);
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); }
  return dir;
}
// One call of fs/promises fails for one place, as when another program holds it or the network drive is away.
async function failing(name, place, code, work) {
  const real = fsp[name];
  let hits = 0;
  fsp[name] = function (at, ...rest) {
    if (path.resolve(String(at)).toLowerCase() === path.resolve(place).toLowerCase()) { hits++; return Promise.reject(Object.assign(new Error(code), { code })); }
    return real.call(this, at, ...rest);
  };
  try { return await work(); } finally { fsp[name] = real; assert.ok(hits, `${name} of ${path.basename(place)} was asked for`); }
}
async function turn(dir, { start = work => work(), during = () => {}, files = '', end = work => work() }) {
  const id = 'ses_unread' + ++count;
  const seen = await start(() => api.captureWorkspaceTurnBaseline(dir));
  const leave = api.registerWorkspaceAttribution(id, dir, dir);
  try {
    const done = api.cliWorksInSecond({ id, cwd: dir }, {}, { name: 'Bash', input: { command: 'edit ' + files } });
    await duringCliCall(during); done();
    await end(() => api.reconcileWorkspaceTurnBaseline(seen, id, 1));
  } finally { leave(); }
  const rows = await api.journalReadIndex(id);
  return { seen, rows: rows.map(row => row.op + ' ' + path.relative(dir, row.path).replace(/\\/g, '/')).sort(), undo: () => api.journalRollback(id, 1) };
}
// The folder can really not be listed while `work` runs.
async function denied(dir, work) {
  const access = (...args) => cp.execFileSync('icacls', [dir, ...args], { windowsHide: true, stdio: 'ignore' });
  if (process.platform === 'win32') access('/deny', '*S-1-1-0:(OI)(CI)(RD)'); else fs.chmodSync(dir, 0);
  try { assert.throws(() => fs.readdirSync(dir)); return await work(); }
  finally { if (process.platform === 'win32') access('/remove:d', '*S-1-1-0'); else fs.chmodSync(dir, 0o755); }
}
const root = !!process.getuid && process.getuid() === 0 && 'root reads every folder';
const text = (dir, name) => { try { return fs.readFileSync(path.join(dir, name), 'utf8'); } catch (error) { return error.code; } };

for (const code of ['EBUSY', 'EPERM', 'EACCES', 'EIO', 'UNKNOWN']) test('a file held at the start is not "created": ' + code, async () => {
  const dir = folder({ 'notes.txt': 'mine\n', 'work.txt': 'old\n' });
  for (const call of ['readFile', 'lstat']) {
    fs.writeFileSync(path.join(dir, 'work.txt'), 'old\n');
    const out = await turn(dir, { files: 'work.txt made.txt', start: work => failing(call, path.join(dir, 'notes.txt'), code, work), during: () => { fs.writeFileSync(path.join(dir, 'work.txt'), 'new\n'); fs.writeFileSync(path.join(dir, 'made.txt'), 'made\n'); } });
    assert.equal(out.seen.kind, 'tree');
    assert.deepEqual(out.rows, ['create made.txt', 'modify work.txt'], 'the rest of the turn is still recorded');
    const undone = await out.undo();
    assert.deepEqual([undone.failed, text(dir, 'notes.txt'), text(dir, 'work.txt'), text(dir, 'made.txt')], [[], 'mine\n', 'old\n', 'ENOENT']);
  }
});

test('a file held at the end is not "deleted"', async () => {
  const dir = folder({ 'notes.txt': 'mine\n' });
  const out = await turn(dir, { end: work => failing('readFile', path.join(dir, 'notes.txt'), 'EBUSY', work) });
  assert.deepEqual(out.rows, []);
});

test('in a git folder: work that is not committed stays', async () => {
  const dir = fs.realpathSync.native(repo({ 'main.py': 'committed\n' }));
  fs.writeFileSync(path.join(dir, 'main.py'), 'my work\n'); fs.writeFileSync(path.join(dir, 'draft.md'), 'my draft\n');
  for (const name of ['main.py', 'draft.md']) {
    const out = await turn(dir, { start: work => failing('readFile', path.join(dir, name), 'EBUSY', work) });
    assert.equal(out.seen.kind, 'git');
    assert.deepEqual(out.rows, [], name);
    await out.undo();
    assert.deepEqual([text(dir, 'main.py'), text(dir, 'draft.md')], ['my work\n', 'my draft\n']);
  }
  assert.match(git(dir, 'status', '--porcelain'), /main\.py/);
});

test('a folder that could not be listed at the start: its files are nobody\'s creation', async () => {
  const dir = folder({ 'work.txt': 'old\n', 'share/a.txt': 'a\n', 'share/b.md': 'b\n' });
  const out = await turn(dir, { files: 'work.txt made.py share2.md', start: work => failing('readdir', path.join(dir, 'share'), 'EIO', work), during: () => { for (const name of ['work.txt', 'made.py', 'share2.md']) fs.writeFileSync(path.join(dir, name), 'new\n'); } });
  assert.deepEqual(out.rows, ['create made.py', 'create share2.md', 'modify work.txt'], 'what is new elsewhere is still recorded');
  assert.deepEqual((await out.undo()).failed, []);
  assert.deepEqual([text(dir, 'work.txt'), text(dir, 'made.py'), text(dir, 'share/a.txt'), text(dir, 'share/b.md')], ['old\n', 'ENOENT', 'a\n', 'b\n']);
});

test('a folder that can never be listed does not switch off the list of new files', { skip: root }, async () => {
  const dir = folder({ 'a.txt': 'old\n', 'locked/data.txt': 'x\n' });
  await denied(path.join(dir, 'locked'), async () => {
    const out = await turn(dir, { files: 'a.txt made.py', during: () => { fs.writeFileSync(path.join(dir, 'a.txt'), 'new\n'); fs.writeFileSync(path.join(dir, 'made.py'), 'made\n'); } });
    assert.deepEqual(out.rows, ['create made.py', 'modify a.txt']);
    assert.deepEqual([(await out.undo()).failed, text(dir, 'a.txt'), text(dir, 'made.py')], [[], 'old\n', 'ENOENT']);
  });
});

// git ends well and only warns; a tracked file that it cannot compare it names as changed.
test('in a git folder: a subfolder that could not be listed at the start', { skip: root }, async () => {
  for (const place of ['drafts', "drafts/it's 我的"]) {
    const dir = fs.realpathSync.native(repo({ 'main.py': 'committed\n', [place + '/clean.md']: 'clean\n', [place + '/changed.md']: 'committed\n' }));
    fs.writeFileSync(path.join(dir, place, 'changed.md'), 'my change\n'); fs.mkdirSync(path.join(dir, place, 'deep')); fs.writeFileSync(path.join(dir, place, 'deep/my.md'), 'my draft\n');
    const out = await turn(dir, { files: 'main.py made.py', start: work => denied(path.join(dir, place), work), during: () => { fs.writeFileSync(path.join(dir, 'main.py'), 'new\n'); fs.writeFileSync(path.join(dir, 'made.py'), 'made\n'); } });
    assert.equal(out.seen.kind, 'git');
    assert.deepEqual(out.rows, ['create made.py', 'modify main.py'], place);
    assert.deepEqual((await out.undo()).failed, []);
    assert.deepEqual([text(dir, 'made.py'), text(dir, place + '/clean.md'), text(dir, place + '/changed.md'), text(dir, place + '/deep/my.md')], ['ENOENT', 'clean\n', 'my change\n', 'my draft\n']);
  }
});

test('what is really made or deleted is still recorded, also when it goes while the folder is read', async () => {
  const dir = folder({ 'gone.txt': 'x\n', 'short.txt': 'y\n', 'sub/z.txt': 'z\n' });
  const out = await turn(dir, {
    start: work => failing('lstat', path.join(dir, 'short.txt'), 'ENOENT', () => failing('readdir', path.join(dir, 'sub'), 'ENOENT', work)),
    files: 'new.txt gone.txt', during: () => { fs.unlinkSync(path.join(dir, 'gone.txt')); fs.writeFileSync(path.join(dir, 'new.txt'), 'new\n'); },
  });
  assert.deepEqual([out.seen.truncated, out.seen.unread], [false, []]);
  assert.deepEqual(out.rows, ['create new.txt', 'create short.txt', 'create sub/z.txt', 'delete gone.txt']);
});

test('really held by another program', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  const dir = folder({ 'customers.csv': 'a;b\n' }), file = path.join(dir, 'customers.csv');
  const holder = cp.spawn('powershell.exe', ['-NoProfile', '-Command', "$f=[IO.File]::Open($env:HELD_FILE,'Open','Read','None');'held';[Console]::In.ReadLine()|Out-Null;$f.Close()"],
    { env: { ...process.env, HELD_FILE: file }, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const ended = new Promise(done => holder.once('exit', done));
  let released = false;
  const release = () => { if (!released) { released = true; holder.stdin.end('\n'); } return ended; };
  try {
    await new Promise((done, fail) => { holder.stdout.once('data', done); holder.once('error', fail); holder.once('exit', () => fail(Error('the holder ended'))); });
    assert.throws(() => fs.readFileSync(file));
    const seen = await api.captureWorkspaceTurnBaseline(dir);
    await release();
    await api.reconcileWorkspaceTurnBaseline(seen, 'ses_held', 1);
    assert.deepEqual(await api.journalReadIndex('ses_held'), []);
    await api.journalRollback('ses_held', 1);
    assert.equal(text(dir, 'customers.csv'), 'a;b\n');
  } finally { await release(); }
});
