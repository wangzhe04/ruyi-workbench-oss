'use strict';
// A turn that waits for its folder goes to work in another one (13bt): a worktree of a repository or an empty folder. The
// sentence runs once, with the engine and the rights of the thread. Real server code, scripted Claude Code, real git, no model.
const { test, before, after, afterEach } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), { execFileSync } = require('node:child_process');
const { startEngines } = require('../lib/turn-end-fixture');
let engines, s, server, repo;
const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { windowsHide: true, encoding: 'utf8', stdio: 'pipe' }).trim();
before(async () => {
  engines = await startEngines(['stewardAcquireTurnSlot', 'stewardArbiterWait', 'handleApi', 'RUNTIME', 'readConfig', 'mutateConfig', 'listSessions', 'stewardSourceUserTexts', 'gitReadOnlyGuard', 'updateSessionMeta']);
  s = engines.app; s.RUNTIME.token = 't';
  server = http.createServer((req, res) => s.handleApi(req, res, req.url.split('?')[0])); server.keepAliveTimeout = 0; await new Promise(done => server.listen(0, '127.0.0.1', done));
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
const held = [], hold = async cwd => { const slot = await s.stewardAcquireTurnSlot({ sessionId: 'sess_' + String(++count).padStart(16, 'f'), title: 'B', cwd }); held.push(slot); return slot; };
afterEach(() => { for (const slot of held.splice(0)) slot.release(); global.__gitBack?.(); });   // one that failed does not stop the next
// The sentence of a person in this thread, which has to wait for the folder.
async function waiting(session, cwd, message, more = {}) {
  const events = [], done = s.runSessionTurn({ sessionId: session.id, message, cwd, ...more, onEvent: event => events.push(event) });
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

test('a sentence sent with rights of its own keeps them in the new thread, unless the thread was made stricter while it waited', async () => {
  for (const [stricter, expected] of [['', 'acceptEdits'], ['plan', 'plan']]) {
    const first = await engines.run('claude', { message: 'How are you?' }), slot = await hold(engines.work);
    const turn = await waiting(first, engines.work, 'And now the table.', { permissionMode: 'acceptEdits' });
    if (stricter) await s.updateSessionMeta(first.id, { permissionMode: stricter });
    const seen = s.__eval('globalThis.__launched = []; globalThis.__launch = stewardLaunchTurn; stewardLaunchTurn = (body, ...rest) => { __launched.push(body.permissionMode); return __launch(body, ...rest); }; __launched');
    try { const moved = await elsewhere(first.id); assert.equal(moved.moved, true); await turn.done; await until(async () => { const now = await read(moved.sessionId); return !s.turnSettlers.has(now.id) && now.turnSeq > 1; }, 'the new one has answered'); }
    finally { s.__eval('stewardLaunchTurn = globalThis.__launch'); slot.release(); }
    assert.deepEqual([...seen], [expected]);
  }
});

test('nothing is made when it was its turn already, when it was stopped, and when the folder has a limit', async () => {
  const thread = await engines.thread('claude'), known = await folders(), disk = () => { try { return fs.readdirSync(path.join(engines.root, 'home', 'Ruyi')); } catch { return []; } }, there = disk(), threads = (await s.listSessions()).length;
  assert.deepEqual(await elsewhere(thread.id), { status: 200, ok: true, moved: false });
  const slot = await hold(engines.work), turn = await waiting(thread, engines.work, 'Stop me.');
  await s.mutateConfig(config => { config.workspaces = [{ path: engines.work, read: true, write: true, execute: false }]; return {}; });
  assert.equal((await elsewhere(thread.id)).error.code, 'thread.folder_limited');
  await s.mutateConfig(config => { config.workspaces = []; return {}; });
  // The folder is made at once here: the request waits at this gate, or it can be over before the stop comes.
  let go; const made = new Promise(reached => onceAfter('threadFolderMake', () => new Promise(open => { go = open; reached(); })));
  const asked = elsewhere(thread.id); await made;
  stop(thread.id); go();
  assert.deepEqual(await asked, { status: 200, ok: true, moved: false, reason: 'stopped' }); await turn.done;
  assert.deepEqual(await folders(), known); assert.deepEqual(disk(), there); assert.equal((await s.listSessions()).length, threads);
  assert.deepEqual(said(await read(thread.id)), ['Stop me.'], 'the words stay in the thread, as after any stop');
  slot.release();
});

// Runs `act` once, right after (or, with `before`, instead of waiting for) the named function of server.js has done its work.
function onceAfter(name, act) {
  global.__elsewhereAct = act;
  s.__eval(`{ const real = ${name}; ${name} = async function (...a) { const made = await real.apply(this, a); ${name} = real; await __elsewhereAct(made); return made; }; }`);
}
const stop = id => s.requestSessionExecutionStop(id, s.sessionExecutionSnapshot(id), 'stopped');

test('stopped while the new thread is being opened: the sentence runs nowhere and stays in the old thread', async () => {
  const first = await engines.run('claude', { message: 'How are you?' }), slot = await hold(engines.work), known = await folders(), threads = (await s.listSessions()).length;
  const turn = await waiting(first, engines.work, 'Delete the table.'); let made;
  onceAfter('openThread', next => { made = next.id; stop(first.id); });
  assert.deepEqual(await elsewhere(first.id), { status: 200, ok: true, moved: false, reason: 'stopped' }); await turn.done;
  assert.ok(made); assert.equal(await read(made), null); assert.equal((await s.listSessions()).length, threads); assert.deepEqual(await folders(), known);
  assert.deepEqual(said(await read(first.id)), ['How are you?', 'Delete the table.']);
  slot.release();
});

test('the limits are switched off while the folder is made: the turn is not let in at the old place too', async () => {
  const first = await engines.run('claude', { message: 'How are you?' }), slot = await hold(engines.work), turn = await waiting(first, engines.work, 'Once.');
  onceAfter('openThread', async () => { await s.mutateConfig(config => { config.stewardEnabledV1 = false; return {}; }); await s.__eval('stewardArbiterDrain()'); });
  const moved = await elsewhere(first.id); await turn.done;
  await s.mutateConfig(config => { config.stewardEnabledV1 = true; return {}; });
  assert.equal(moved.moved, true); assert.deepEqual(said(await read(first.id)), ['How are you?']);
  assert.ok(!turn.events.some(event => event.type === 'assistant_delta'));
  await until(() => !s.turnSettlers.has(moved.sessionId), 'the new one has ended'); assert.deepEqual(said(await read(moved.sessionId)), ['How are you?', 'Once.']);
  slot.release();
});

test('in the new thread it is still known who said what', async () => {
  const first = await engines.run('claude', { message: 'Look at the numbers.', input: { messageMeta: { origin: 'steward', tool: 'steward_thread_new' } } }), slot = await hold(engines.work);
  const before = await read(first.id); assert.equal(before.messages[0].meta?.origin, 'steward');
  const turn = await waiting(first, engines.work, 'And now the table.'), moved = await elsewhere(first.id); await turn.done;
  const next = await until(async () => !s.turnSettlers.has(moved.sessionId) && read(moved.sessionId), 'the new one has ended');
  assert.deepEqual(next.messages[0].meta, { ...before.messages[0].meta, imported: true });
  assert.equal(await s.stewardSourceUserTexts({ sessionId: next.id, turnSeq: next.messages[0].turnSeq }), null);
  slot.release();
});

test('words of the steward in a thread that has been talking: no button, and refused before anything is made', async () => {
  const first = await engines.run('claude', { message: 'How are you?' }), slot = await hold(engines.work), known = await folders();
  const events = [], done = s.runSessionTurn({ sessionId: first.id, message: 'Passed on.', cwd: engines.work, source: 'steward', onEvent: event => events.push(event) });
  const wait = await until(() => events.find(event => event.type === 'agent_resource' && event.state === 'waiting'), 'it waits');
  assert.equal(wait.wait.stays, true);
  s.__eval('{ const real = threadFolderMake; global.__made = 0; threadFolderMake = (...a) => { __made++; return real(...a); }; }');
  assert.equal((await elsewhere(first.id)).error.code, 'thread.cannot_move'); assert.equal(global.__made, 0); assert.deepEqual(await folders(), known);
  stop(first.id); await done; slot.release();
});

test('a repository is copied only if that is honest: limits inside it, all new files counted, git that fails', async () => {
  const cwd = path.join(repo, 'docs'), thread = await engines.thread('claude'), slot = await hold(cwd), turn = await waiting(thread, cwd, 'Write it.'), known = await folders();
  assert.equal(turn.events.find(event => event.wait).wait.stays, undefined);
  const legal = path.join(repo, 'legal'); fs.mkdirSync(legal); for (const name of ['1', '2', '3']) fs.writeFileSync(path.join(legal, name), name);
  git(repo, 'config', 'status.showUntrackedFiles', 'no'); git(repo, 'config', 'hook.mine.command', 'echo'); git(repo, 'config', 'hook.mine.event', 'post-checkout');
  const uncommitted = await elsewhere(thread.id); assert.deepEqual([uncommitted.error?.code, uncommitted.error?.params.count], ['thread.copy_uncommitted', 4]);
  await s.mutateConfig(config => { config.workspaces = [{ path: legal, read: true, write: false, execute: true }]; return {}; });
  const limited = await elsewhere(thread.id, { uncommitted: true }); assert.deepEqual([limited.error?.code, limited.error?.params.folder], ['thread.folder_limited_inside', legal]);
  await s.mutateConfig(config => { config.workspaces = []; return {}; });
  s.__eval('{ const real = runGit; global.__git = []; global.__gitBack = () => { runGit = real; }; runGit = async (args, ...more) => { __git.push(args); return __git.broken ? { ok: false, code: -1, stdout: "", stderr: "", error: Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" }) } : real(args, ...more); }; }');
  global.__git.broken = true;
  const failed = await elsewhere(thread.id); assert.deepEqual([failed.error?.code, failed.error?.message], ['thread.copy_failed', 'spawn git ENOENT']); assert.deepEqual(await folders(), known);
  global.__git.broken = false;
  assert.ok(s.stewardArbiterWait(thread.id), 'it still waits');
  // No hooks: neither from the folder of the repository nor from its settings (git 2.54).
  assert.equal((await elsewhere(thread.id, { uncommitted: true })).kind, 'copy'); global.__gitBack();
  assert.ok(global.__git.find(args => args.includes('worktree') && args.includes('add')).includes('hook.mine.enabled=false'));
  stop(thread.id); await turn.done; slot.release();
});

test('git is not there, and neither is a repository: an empty folder, as without one', async () => {
  const thread = await engines.thread('claude'), slot = await hold(engines.work), turn = await waiting(thread, engines.work, 'Write it.');
  // Without git the folder is made in a few milliseconds: the first request stays at git until the second one has its answer.
  let go; global.__gitAnswer = new Promise(open => { go = open; });
  s.__eval('{ const real = runGit; global.__gitBack = () => { runGit = real; }; runGit = async () => { global.__gitAsked = true; await __gitAnswer; return { ok: false, code: -1, stdout: "", stderr: "", error: new Error("spawn git ENOENT") }; }; }');
  const asked = elsewhere(thread.id); await until(() => global.__gitAsked, 'the folder is being made');
  assert.deepEqual(await elsewhere(thread.id), { status: 200, ok: true, moved: false, reason: 'being_made' });
  go();
  assert.equal((await asked).kind, 'empty'); global.__gitBack(); await turn.done; slot.release();
});
