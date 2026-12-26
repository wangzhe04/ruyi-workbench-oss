'use strict';
// Before anything is sent, a thread can take an own copy of the Git folder while another one is at work there (plan 171, 13bt):
// nothing is offered without a repository or without somebody else, nothing is made until the button is pressed, the files
// without a commit are asked about, and the sentence goes out once, in the copy. Real server code, scripted Claude Code, real git.
const { test, before, after } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), { execFileSync } = require('node:child_process');
const { startEngines } = require('../lib/turn-end-fixture');
let engines, s, server, repo, plain;
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { windowsHide: true, encoding: 'utf8', stdio: 'pipe' }).trim();
before(async () => {
  engines = await startEngines(['handleApi', 'RUNTIME', 'readConfig', 'mutateConfig', 'listSessions', 'gitReadOnlyGuard', 'SecondFolder', 'stewardAcquireTurnSlot']);
  s = engines.app; s.RUNTIME.token = 't';
  server = http.createServer((req, res) => s.handleApi(req, res, req.url.split('?')[0])); server.keepAliveTimeout = 0; await new Promise(done => server.listen(0, '127.0.0.1', done));
  repo = engines.work; plain = path.join(engines.root, 'plain'); fs.mkdirSync(plain);
  fs.mkdirSync(path.join(repo, 'docs'));
  git(repo, 'init', '-q'); fs.writeFileSync(path.join(repo, 'docs', 'a.md'), 'committed'); fs.writeFileSync(path.join(repo, 'keep.md'), 'kept'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'a');
  fs.writeFileSync(path.join(repo, 'docs', 'a.md'), 'not committed');
});
after(async () => { server.closeAllConnections(); server.close(); await engines.close(); });
async function own(sessionId, more = {}) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/steward/arbiter/elsewhere`, { method: 'POST', headers: { 'x-wcw-token': 't', 'content-type': 'application/json' }, body: JSON.stringify({ sessionId, before: true, ...more }) });
  return { status: res.status, ...(await res.json()) };
}
const look = async id => { const got = await own(id, { look: true }); return [got.offer, got.place]; };
const read = id => s.loadSession(id), said = thread => thread.messages.filter(m => m.role === 'user').map(m => m.content);
const folders = async () => (await s.readConfig()).stewardManagedWorkspaces.map(row => row.path), count = async () => (await s.listSessions()).length;
const thread = async (cwd, message) => { const made = await engines.thread('claude'); if (cwd !== repo) await s.updateSessionMeta(made.id, { cwd }); return message ? engines.run('claude', { session: await read(made.id), message }).then(r => r.id) : made.id; };
// Runs `act` once, right after the named function of server.js has done its work.
function onceAfter(name, act) {
  global.__ownCopyAct = act;
  s.__eval(`{ const real = ${name}; ${name} = async function (...a) { const made = await real.apply(this, a); ${name} = real; await __ownCopyAct(made); return made; }; }`);
}
// Another thread is at work in the folder of the repository while `act` runs.
async function whileOneWorks(act) {
  let failed;
  const worked = await engines.run('claude', { message: 'Work here.', atGate: id => act(id).catch(error => { failed = error; }) });
  if (failed) throw failed;
  return worked;
}

test('nobody else at work: nothing is offered and nothing is made, and no folder without Git ever has the choice', async () => {
  const alone = await thread(repo), outside = await thread(plain);
  assert.deepEqual(await look(alone), [null, null]);
  assert.deepEqual(await own(alone), { status: 200, ok: true, moved: false, reason: 'alone' });
  await whileOneWorks(async worker => {
    assert.deepEqual(await look(outside), [null, null]); assert.deepEqual(await look(worker), [null, null], 'the one that works has its own line');
    assert.equal((await own(worker)).reason, 'began');
    const [offer, place] = await look(alone);
    assert.deepEqual([offer.holder.sessionId, offer.talking, place], [worker, false, null]); assert.ok(offer.holder.title);
    await s.mutateConfig(config => { config.workspaces = [{ path: repo, read: true, write: true, execute: false }]; return {}; });
    assert.deepEqual(await look(alone), [null, null]); assert.equal((await own(alone)).reason, 'limited');
    await s.mutateConfig(config => { config.workspaces = []; return {}; });
  });
  assert.deepEqual(await folders(), []); assert.equal((await read(alone)).cwd, repo);
});

test('a new thread moves into the copy after the question about uncommitted files; the sentence then runs once, there', async () => {
  const mine = await thread(path.join(repo, 'docs'));
  let moved;
  await whileOneWorks(async () => {
    const asked = await own(mine, { message: 'Write the table.' });
    assert.deepEqual([asked.status, asked.error.code, asked.error.params.count], [409, 'thread.copy_uncommitted', 2]); assert.deepEqual(await folders(), []);   // a.md and what the other one is writing
    moved = await own(mine, { message: 'Write the table.', uncommitted: true });
  });
  assert.deepEqual([moved.moved, moved.sessionId, moved.kind], [true, mine, 'copy']); assert.match(moved.branch, /^ruyi\/Write-the-table/);
  const after = await read(mine), [folder] = await folders();
  assert.deepEqual([after.cwd, said(after)], [path.join(folder, 'docs'), []], 'it is only moved: nothing was sent');
  assert.deepEqual(await look(mine), [null, { branch: moved.branch, folder: moved.cwd, idle: true }]);
  await engines.run('claude', { session: after, message: 'Write the table.', input: { cwd: moved.cwd } });
  assert.deepEqual(said(await read(mine)), ['Write the table.']);
  assert.ok(fs.existsSync(path.join(moved.cwd, 'report.md'))); assert.equal(git(repo, 'status', '--porcelain', '--untracked-files=all', 'docs'), 'M docs/a.md');
  assert.equal(git(repo, 'log', '--format=%s'), 'a', 'nothing is merged back');
});

test('a thread that has been talking goes on in a new one, with the conversation; the old one stays as it was', async () => {
  const old = await thread(repo, 'How are you?'), before = await read(old);
  const notes = async (cwd, sessionId) => (await (await fetch(`http://127.0.0.1:${server.address().port}/api/memory/folder?` + new URLSearchParams({ cwd, sessionId }), { headers: { 'x-wcw-token': 't' } })).json()).project;
  const project = await notes(repo, old), shelf = path.join(engines.data, 'memory', 'project', project.key);
  fs.mkdirSync(shelf, { recursive: true }); fs.writeFileSync(path.join(shelf, 'tables.md'), '---\nname: tables\ndescription: how tables are written\n---\n\nWith a header row.\n');
  let moved;
  await whileOneWorks(async () => {
    assert.equal((await look(old))[0].talking, true);
    moved = await own(old, { uncommitted: true });
  });
  assert.equal(moved.moved, true); assert.notEqual(moved.sessionId, old);
  const copied = await notes(moved.cwd, moved.sessionId);
  assert.equal(copied.key, project.key, 'the notes of the project are those of the copy, too (06da knows a worktree): ' + JSON.stringify([project, copied]));
  const next = await read(moved.sessionId), stayed = await read(old);
  assert.deepEqual([said(next), next.cwd, next.relatedSessionId, next.engineRoute], [['How are you?'], moved.cwd, old, before.engineRoute]);
  assert.deepEqual([said(stayed), stayed.cwd, stayed.turnSeq], [['How are you?'], repo, before.turnSeq]);
});

test('pressed twice, or a sentence sent while the copy is made: one copy at most, and what was sent stays where it went', async () => {
  const mine = await thread(repo), talked = await thread(repo, 'How are you?'), known = await folders(), threads = await count() + 1;   // the worker
  await whileOneWorks(async () => {
    let go; const made = new Promise(reached => onceAfter('threadFolderMake', () => new Promise(open => { go = open; reached(); })));
    const first = own(mine, { uncommitted: true }); await made;
    assert.equal((await own(mine, { uncommitted: true })).reason, 'being_made');
    s.turnSettlers.set(mine, {}); go();
    assert.deepEqual(await first, { status: 200, ok: true, moved: false, reason: 'began' }); s.turnSettlers.delete(mine);
    onceAfter('openThread', () => s.turnSettlers.set(talked, {}));
    assert.equal((await own(talked, { uncommitted: true })).reason, 'began'); s.turnSettlers.delete(talked);
  });
  assert.deepEqual(await folders(), known); assert.equal(await count(), threads);
  assert.equal((await read(mine)).cwd, repo);
});

const until = async check => { for (let i = 0; i < 600; i++) { if (await check()) return; await new Promise(done => setTimeout(done, 25)); } assert.fail('it did not happen'); };

test('a thread that only waits in line is not at work: nothing is offered because of it', async () => {
  const queued = await thread(repo), idle = await thread(repo), elsewhere = await thread(plain);
  await engines.run('claude', { session: await read(elsewhere), message: 'Work there.', input: { cwd: plain }, atGate: async () => {
    await s.mutateConfig(config => { config.stewardMaxParallelThreads = 1; return {}; });
    const events = [], done = s.runSessionTurn({ sessionId: queued, message: 'Me too.', cwd: repo, onEvent: event => events.push(event) });
    try {
      await until(() => events.some(event => event.type === 'agent_resource' && event.state === 'waiting'));
      assert.deepEqual(await look(idle), [null, null]); assert.equal((await own(idle)).reason, 'alone');
    } finally {
      s.requestSessionExecutionStop(queued, s.sessionExecutionSnapshot(queued), 'stopped'); await done;
      await s.mutateConfig(config => { delete config.stewardMaxParallelThreads; return {}; });
    }
  } });
});

test('a turn that begins during the last check: the thread is not moved and the copy is taken away', async () => {
  const mine = await thread(repo), talked = await thread(repo, 'How are you?'), known = await folders(), threads = await count() + 1;   // the worker
  await whileOneWorks(async () => {
    onceAfter('threadFolderMake', () => onceAfter('loadSession', () => s.turnSettlers.set(mine, {})));
    try { assert.equal((await own(mine, { uncommitted: true })).reason, 'began'); } finally { s.turnSettlers.delete(mine); }
    onceAfter('threadFolderSuccessor', () => onceAfter('stewardReadSessionHead', () => s.turnSettlers.set(talked, {})));
    try { assert.equal((await own(talked, { uncommitted: true })).reason, 'began'); } finally { s.turnSettlers.delete(talked); }
  });
  assert.deepEqual(await folders(), known); assert.equal(await count(), threads);
  assert.equal((await read(mine)).cwd, repo);
});

test('the place of a copy stays when the thread makes a branch of its own there, or stands on none', async () => {
  const mine = await thread(repo);
  let moved;
  await whileOneWorks(async () => { moved = await own(mine, { uncommitted: true }); });
  git(moved.cwd, 'switch', '-q', '-c', 'fix/table');
  assert.deepEqual(await look(mine), [null, { branch: 'fix/table', folder: moved.cwd, idle: true }]);
  git(moved.cwd, 'checkout', '-q', '--detach');
  assert.deepEqual(await look(mine), [null, { branch: '', folder: moved.cwd, idle: true }]);
  // A worktree that the person made is not a copy of ours.
  const theirs = path.join(engines.root, 'theirs');
  git(repo, 'worktree', 'add', '-q', '-b', 'their/own', theirs, 'HEAD');
  assert.deepEqual(await look(await thread(theirs)), [null, null]);
});

test('the look for uncommitted files does not write the index, so it takes no lock from the one at work', async () => {
  const mine = await thread(repo);
  await whileOneWorks(async () => {
    const index = path.join(repo, '.git', 'index'), earlier = new Date(Date.now() - 3600 * 1000);
    fs.utimesSync(path.join(repo, 'keep.md'), earlier, earlier);   // same content, another time: a plain status writes that down
    const before = fs.readFileSync(index);
    assert.equal((await own(mine)).error.code, 'thread.copy_uncommitted');
    assert.ok(before.equals(fs.readFileSync(index)), 'the index is as it was');
  });
});

test('a repository inside this one is another one; a folder above is not', async () => {
  const idle = await thread(repo), inside = path.join(repo, 'vendor-app');
  fs.mkdirSync(inside); git(inside, 'init', '-q');
  try {
    for (const [cwd, offered] of [[inside, false], [engines.root, true]]) {
      const other = await thread(cwd);
      await engines.run('claude', { session: await read(other), message: 'Work there.', input: { cwd }, script: { file: false }, atGate: async () => {
        assert.equal(Boolean((await look(idle))[0]), offered, cwd);
      } });
    }
  } finally { fs.rmSync(inside, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
});

test('the thread that goes on keeps the second folder with the same right; one that cannot come along is named in the answer', async () => {
  const more = path.join(engines.root, 'more'); fs.mkdirSync(more, { recursive: true });
  const F = s.SecondFolder, has = async id => { const now = F.view(await read(id), await s.readConfig()); return now && [now.path, now.state, now.edit]; };
  for (const readOnly of [true, false, null]) {
    const old = await thread(repo, 'How are you?'); await F.add(old, more); if (readOnly) await F.readOnly(old);
    if (readOnly === null) fs.renameSync(more, more + '-away');
    let moved;
    await whileOneWorks(async () => { moved = await own(old, { uncommitted: true }); });
    assert.equal(moved.moved, true); assert.notEqual(moved.sessionId, old);
    assert.deepEqual([await has(moved.sessionId), moved.secondFolderLost], readOnly === null ? [null, 'more'] : [[more, 'ok', !readOnly], undefined], String(readOnly));
    if (readOnly === null) fs.renameSync(more + '-away', more);
    assert.deepEqual(await has(old), [more, 'ok', !readOnly], 'the old one keeps its own');
  }
  // It did not count: the own folder lay in it, or was it. It may not be changed in the new thread, where it would count.
  const docs = path.join(repo, 'docs');
  for (const [cwd, second, state] of [[docs, repo, 'inside'], [docs, docs, 'own']]) {
    const old = await thread(cwd, 'How are you?'); await F.add(old, second);
    assert.equal((await has(old))[1], state);
    let moved;
    await whileOneWorks(async () => { moved = await own(old, { uncommitted: true }); });
    assert.equal(moved.moved, true); assert.deepEqual([await has(moved.sessionId), moved.secondFolderLost], [[second, 'ok', false], undefined], state);
  }
});

test('a fresh thread that moves itself into a copy keeps its second folder read only when its old own folder was in or was it', async () => {
  const F = s.SecondFolder, docs = path.join(repo, 'docs'), config = await s.readConfig();
  const has = async id => { const now = F.view(await read(id), await s.readConfig()); return now && [now.state, now.edit]; };
  // Moving this very thread (before a sentence was sent).
  for (const [cwd, second, state] of [[docs, repo, 'inside'], [docs, docs, 'own']]) {
    const mine = await thread(cwd); await F.add(mine, second); assert.equal((await has(mine))[0], state);
    let moved;
    await whileOneWorks(async () => { moved = await own(mine, { uncommitted: true }); });
    assert.deepEqual([moved.moved, moved.sessionId, await has(mine), moved.secondFolderLost], [true, mine, ['ok', false], undefined]);
  }
  // A second folder that did not contain the old own folder keeps the right it was given.
  const outside = path.join(engines.root, 'outside-second'), mine = await thread(docs); fs.mkdirSync(outside, { recursive: true }); await F.add(mine, outside);
  await whileOneWorks(async () => { assert.equal((await own(mine, { uncommitted: true })).moved, true); });
  assert.deepEqual(await has(mine), ['ok', true]);
  // Moving a waiting turn that has not begun yet (ThreadHooks.elsewhere, fresh).
  const mover = await thread(docs); await F.add(mover, docs);
  const holder = await thread(repo), slot = await s.stewardAcquireTurnSlot({ sessionId: holder, title: 'Holder', cwd: docs });
  try {
    const events = [], done = s.runSessionTurn({ sessionId: mover, message: 'Write it.', cwd: docs, onEvent: event => events.push(event) });
    await until(() => events.some(event => event.type === 'agent_resource' && event.state === 'waiting'));
    const moved = await own(mover, { before: false, uncommitted: true });
    assert.deepEqual([moved.moved, moved.sessionId], [true, mover]);
    assert.deepEqual(F.view({ ...(await read(mover)), cwd: moved.cwd }, config)?.edit, false, 'read only before the turn goes on');
    await done;
    assert.deepEqual(await has(mover), ['ok', false]);
  } finally { slot.release(); }
});
