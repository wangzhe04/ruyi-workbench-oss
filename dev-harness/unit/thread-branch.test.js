'use strict';
// 4.0: what the line above a talk and the list on the left are told: the branch of the folder (13bt) and since when a thread runs, waits or asks (13e).
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-thread-branch-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const app = require('../lib/server-internals').loadServerInternals(['threadFolderBranch', 'liveSince', 'activeChildren', 'StewardHooks']);
const folder = (name, files = {}) => { const dir = path.join(root, name); fs.mkdirSync(dir, { recursive: true }); for (const [file, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); } return dir; };

test('the branch is read from the files of git: also below the top, in a linked copy, and without a branch', async () => {
  const repo = folder('repo', { '.git/HEAD': 'ref: refs/heads/feature/new-look\n', '.git/worktrees/two/HEAD': 'ref: refs/heads/two\n' }), inside = folder('repo/src/deep');
  assert.equal(await app.threadFolderBranch(repo), 'feature/new-look'); assert.equal(await app.threadFolderBranch(inside), 'feature/new-look');
  assert.equal(await app.threadFolderBranch(folder('copy', { '.git': 'gitdir: ' + path.join(repo, '.git/worktrees/two') + '\n' })), 'two');
  assert.equal(await app.threadFolderBranch(folder('loose', { '.git/HEAD': '0123456789abcdef0123456789abcdef01234567\n' })), '0123456');
});
test('no git, a broken one, a folder that is gone or lies on the net: no branch and no error', async () => {
  const cases = [{ toString: null }, folder('plain'), folder('empty', { '.git/HEAD': '' }), folder('lost', { '.git': 'gitdir: ' + path.join(root, 'nowhere') }), folder('net', { '.git': 'gitdir: \\\\host\\share\\x' }), path.join(root, 'gone'), '\\\\host\\share', '', null];
  for (const cwd of cases) assert.equal(await app.threadFolderBranch(cwd), '', JSON.stringify(cwd));
  assert.equal(await app.threadFolderBranch(folder('reftable', { '.git/HEAD': 'ref: refs/heads/.invalid\n' })), '', 'git keeps its names elsewhere');
  assert.equal(await app.threadFolderBranch(folder('signs', { '.git/HEAD': 'ref: refs/heads/a\u202eb\u0007c\n' + 'x'.repeat(9000) })), 'abc', 'no sign that turns the words around');
});
test('since when: the question that is asked, else the place in the queue, else the round that runs', () => {
  const before = app.StewardHooks.arbiterSince; app.activeChildren.set('s', { startedAt: '2026-12-31T08:00:00.000Z' });
  try {
    app.StewardHooks.arbiterSince = () => 0; assert.equal(app.liveSince(null, [], 's'), '2026-12-31T08:00:00.000Z');
    app.StewardHooks.arbiterSince = id => (id === 's' ? Date.parse('2026-12-31T09:00:00Z') : 0); assert.equal(app.liveSince(null, [], 's'), '2026-12-31T09:00:00.000Z');
    assert.equal(app.liveSince({ interventionId: 'q' }, [{ id: 'q', requestedAt: '2026-12-31T10:00:00Z' }], 's'), '2026-12-31T10:00:00.000Z');
    assert.equal(app.liveSince(null, [], 'nobody'), '');
  } finally { app.activeChildren.delete('s'); app.StewardHooks.arbiterSince = before; }
});
