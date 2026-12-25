'use strict';
// A turn that waits for its folder goes to work in another one (13bt): a worktree of a repository or an empty folder. The
// sentence runs once, with the engine and the rights of the thread. Real server code, scripted Claude Code, real git, no model.
const { test, before, after } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), { execFileSync } = require('node:child_process');
const { startEngines } = require('../lib/turn-end-fixture');
let engines, s, server, repo;
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { windowsHide: true, encoding: 'utf8', stdio: 'pipe' }).trim();
before(async () => {
  engines = await startEngines(['stewardAcquireTurnSlot', 'stewardArbiterWait', 'handleApi', 'RUNTIME', 'readConfig', 'mutateConfig', 'listSessions']);
  s = engines.app; s.RUNTIME.token = 't';
  server = http.createServer((req, res) => s.handleApi(req, res, req.url.split('?')[0])); await new Promise(done => server.listen(0, '127.0.0.1', done));
  repo = path.join(engines.root, 'project'); fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
  git(repo, 'init', '-q'); fs.writeFileSync(path.join(repo, 'docs', 'a.md'), 'committed'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'a');
  fs.writeFileSync(path.join(repo, 'docs', 'a.md'), 'not committed');
});
after(async () => { server.closeAllConnections(); server.close(); await engines.close(); });
const until = async (what, say) => { for (let i = 0; i < 2000; i++) { const got = await what(); if (got) return got; await new Promise(go => setTimeout(go, 15)); } throw Error('never: ' + say); };
async function elsewhere(sessionId, more = {}) {
  const r = await fetch(`http://127.0.0.1:${server.address().port}/api/steward/arbiter/elsewhere`, { method: 'POST', headers: { 'x-wcw-token': 't', 'content-type': 'application/json' }, body: JSON.stringify({ sessionId, ...more }) });
  return { status: r.status, ...await r.json() };
}
let count = 0;
const hold = cwd => s.stewardAcquireTurnSlot({ sessionId: 'sess_' + String(++count).padStart(16, 'f'), title: 'B', cwd });
// The sentence of a person in this thread, which has to wait for the folder.
async function waiting(session, cwd, message) {
  const events = [], done = s.runSessionTurn({ sessionId: session.id, message, cwd, onEvent: event => events.push(event) });
  await until(() => events.find(event => event.type === 'agent_resource' && event.state === 'waiting'), 'it waits');
  return { events, done };
}
const read = id => s.loadSession(id), said = thread => thread.messages.filter(m => m.role === 'user').map(m => m.content);
const folders = async () => (await s.readConfig()).stewardManagedWorkspaces.map(row => row.path);

test('a new thread takes its first sentence into a copy of the repository, after it was told what the copy does not have', async () => {
  await engines.run('claude');   // from now on the scripted program ends by itself
  const thread = await engines.thread('claude', head => { head.permissionMode = 'acceptEdits'; }), slot = await hold(path.join(repo, 'docs'));
  const turn = await waiting(thread, path.join(repo, 'docs'), 'Write it.');
  const asked = await elsewhere(thread.id);
  assert.deepEqual([asked.status, asked.error.code, asked.error.params.count], [409, 'thread.copy_uncommitted', 1]); assert.deepEqual(await folders(), []);
  assert.ok(s.stewardArbiterWait(thread.id), 'it still waits');
  const moved = await elsewhere(thread.id, { uncommitted: true });
  assert.deepEqual([moved.moved, moved.sessionId, moved.kind], [true, thread.id, 'copy']);
  await turn.done;
  const [folder] = await folders(), after = await read(thread.id);
  assert.equal(moved.cwd, path.join(folder, 'docs')); assert.equal(after.cwd, moved.cwd); assert.equal(after.permissionMode, 'acceptEdits');
  assert.deepEqual(said(after), ['Write it.']); assert.ok(turn.events.some(event => event.type === 'result' && event.ok !== false));
  assert.equal(fs.readFileSync(path.join(moved.cwd, 'a.md'), 'utf8'), 'committed'); assert.ok(fs.existsSync(path.join(moved.cwd, 'report.md')));
  assert.equal(git(folder, 'branch', '--show-current'), moved.branch); assert.match(moved.branch, /^ruyi\//);
  assert.deepEqual(fs.readdirSync(path.join(repo, 'docs')), ['a.md'], 'the folder of the project is as it was');
  slot.release();
});

test('a thread that has been talking goes on in a new one, with the conversation; the old one keeps nothing of the sentence', async () => {
  const first = await engines.run('claude', { message: 'How are you?' }), slot = await hold(engines.work);
  await s.mutateSession(first.id, head => { head.permissionMode = 'plan'; head.stewardTaint = { by: 'http_request', at: '', turnSeq: 1 }; });
  const turn = await waiting(first, engines.work, 'And now the table.'), moved = await elsewhere(first.id);
  assert.deepEqual([moved.moved, moved.kind, moved.branch], [true, 'empty', '']); assert.notEqual(moved.sessionId, first.id);
  await turn.done;
  assert.ok(turn.events.some(event => event.movedTo === moved.sessionId)); assert.ok(!turn.events.some(event => event.type === 'assistant_delta'));
  const next = await until(async () => { const now = await read(moved.sessionId); return !s.turnSettlers.has(now.id) && now.turnSeq > 1 && now; }, 'the new one has answered');
  assert.deepEqual(said(next), ['How are you?', 'And now the table.']); assert.deepEqual(said(await read(first.id)), ['How are you?']);
  assert.deepEqual([next.cwd, next.permissionMode, next.relatedSessionId, next.engineRoute], [moved.cwd, 'plan', first.id, (await read(first.id)).engineRoute]);
  assert.equal(fs.existsSync(path.join(moved.cwd, 'report.md')), true);
  slot.release();
});

test('nothing is made when it was its turn already, when it was stopped, and when the folder has a limit', async () => {
  const thread = await engines.thread('claude'), known = await folders(), disk = () => { try { return fs.readdirSync(path.join(engines.root, 'home', 'Ruyi')); } catch { return []; } }, there = disk(), threads = (await s.listSessions()).length;
  assert.deepEqual(await elsewhere(thread.id), { status: 200, ok: true, moved: false });
  const slot = await hold(engines.work), turn = await waiting(thread, engines.work, 'Stop me.');
  await s.mutateConfig(config => { config.workspaces = [{ path: engines.work, read: true, write: true, execute: false }]; return {}; });
  assert.equal((await elsewhere(thread.id)).error.code, 'thread.folder_limited');
  await s.mutateConfig(config => { config.workspaces = []; return {}; });
  const asked = elsewhere(thread.id); await until(() => s.stewardArbiterWait(thread.id) === null || s.__eval('stewardArbiter.queue.some(row => row.hold)'), 'it is held');
  s.requestSessionExecutionStop(thread.id, s.sessionExecutionSnapshot(thread.id), 'stopped');
  assert.equal((await asked).moved, false); await turn.done;
  assert.deepEqual(await folders(), known); assert.deepEqual(disk(), there); assert.equal((await s.listSessions()).length, threads);
  assert.deepEqual(said(await read(thread.id)), ['Stop me.'], 'the words stay in the thread, as after any stop');
  slot.release();
});
