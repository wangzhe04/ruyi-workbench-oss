'use strict';
// The work copy of a helper is merged by comparing it with where it began: a file that is missing in it counts as deleted. A
// backup, a restore or a conversion that could not read one file must therefore never lead to a merge of the rest. (3.2)
// Real functions of the program on invented folders; the second start is a second copy of the program.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 副本-'))), user = path.join(root, 'user'), project = path.join(root, 'projekt'), NAMES = ['paths', 'readConfig', 'flushWorkbenchLogs', 'DataBackupHost', 'SubWorkspaceHooks', 'subwsOpen', 'saveAgentRun', 'readAgentRunSnapshot', 'createSession', 'loadSession', 'ensureDirs', 'handleApi', 'RUNTIME'];
const start = (data, options) => { Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(user, data), { RUYI_BUNDLED_COMPONENTS: '0' }); return require('../lib/server-internals').loadServerInternals(NAMES, options); };
const job = { signal: new AbortController().signal, phase() {}, total() {}, progress() {}, set() {} }, git = (...args) => cp.execFileSync('git', ['-C', project, ...args], { stdio: 'pipe', windowsHide: true }), apps = [];
after(async () => { for (const app of apps) await app.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
// Another program has the file open without sharing.
const locked = async (file, work) => { const real = fsp.open; fsp.open = async (name, ...rest) => { if (path.resolve(String(name)) === file) throw Object.assign(Error('EBUSY: ' + file), { code: 'EBUSY', syscall: 'open' }); return real.call(fsp, name, ...rest); }; try { return await work(); } finally { fsp.open = real; } };
const files = () => ['b.txt', 'eins.txt', 'zwei.txt'].map(name => fs.existsSync(path.join(project, name)) ? fs.readFileSync(path.join(project, name), 'utf8') : null);
const merge = async (app, session, id, action = 'merge') => app.SubWorkspaceHooks.action({ sessionId: session, runId: 'run_' + id, nodeId: id, action, session: await app.loadSession(session), config: await app.readConfig(), byUser: true });

test('a file of a helper that could not be read keeps its whole copy out of the backup, and nothing is deleted in the project', async () => {
  const usual = path.join(user, '.ruyi-workbench'); for (const dir of [usual, project]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(usual, 'config.json'), JSON.stringify({ privacyModeV1: 'off', defaultWorkspace: project, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false }));
  git('init', '-q'); fs.writeFileSync(path.join(project, 'a.txt'), 'a\n'); fs.writeFileSync(path.join(project, 'b.txt'), 'important\n'); git('add', '.'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x');
  const app = start(usual); apps.push(app); await app.ensureDirs(); const session = (await app.createSession({ title: 't', cwd: project })).id, copies = {};
  for (const [id, file] of [['n1', 'eins.txt'], ['n2', 'zwei.txt'], ['n3', 'drei.txt']]) {
    const iso = await app.subwsOpen({ cwd: project, auto: false, sessionId: session, runId: 'run_' + id, nodeId: id, encrypted: false }); fs.writeFileSync(path.join(iso.path, file), id + '\n'); copies[id] = iso.path; Object.assign(iso, { status: 'ready', changed: 1 });
    await app.saveAgentRun({ id: 'run_' + id, sessionId: session, status: 'succeeded', cwd: project, nodes: [{ id, status: 'succeeded', isolation: iso }] });
  }
  const directory = path.join(root, 'sicherung'), include = ['agent-worktrees'], names = Object.fromEntries(Object.entries(copies).map(([id, dir]) => [id, 'data/agent-worktrees/' + path.basename(dir)])), torn = path.join(copies.n1, 'b.txt');
  await assert.rejects(locked(torn, () => app.DataBackupHost.backup.run({ directory, include }, job)), error => error.code === 'data_backup.unreadable' && error.params.files[0].path === names.n1 + '/b.txt');
  const made = await locked(torn, () => app.DataBackupHost.backup.run({ directory, include, skipUnreadable: true }, job));
  assert.equal(made.complete, false); assert.deepEqual(made.unreadable.map(row => row.path), [names.n1, names.n1 + '/b.txt'], 'the copy is named, and the file that is the reason');
  const target = path.join(root, 'andere'), back = await app.DataBackupHost.restore.run({ file: made.file, target }, job), list = fs.readdirSync(path.join(target, 'agent-worktrees')); assert.equal(back.complete, false);
  assert.deepEqual(list.filter(name => name.startsWith(path.basename(copies.n1))), [], 'nothing of it'); assert.ok(list.includes(path.basename(copies.n2)) && list.includes(path.basename(copies.n3)), 'the others are whole');
  // An older backup, or a conversion with gaps, left this mark.
  fs.writeFileSync(path.join(target, 'agent-worktrees', path.basename(copies.n3) + '.incomplete'), ''); fs.rmSync(path.join(target, 'agent-worktrees', path.basename(copies.n3), 'b.txt'));
  fs.renameSync(usual, usual + '-weg');       // another computer
  const there = start(target); apps.push(there); const first = await merge(there, session, 'n1'); assert.deepEqual([first.ok, first.code], [false, 'gone']); assert.deepEqual(files(), ['important\n', null, null]);
  const marked = await merge(there, session, 'n3'); assert.deepEqual([marked.ok, marked.code], [false, 'incomplete']); assert.deepEqual(files(), ['important\n', null, null], 'nothing of the project is touched');
  // The card asks the route; what it answers is the text that the user reads.
  const http = require('node:http'), server = http.createServer((req, res) => there.handleApi(req, res, req.url.split('?')[0])); there.RUNTIME.token = 't'; await new Promise(done => server.listen(0, '127.0.0.1', done));
  const answer = await fetch('http://127.0.0.1:' + server.address().port + '/api/agent-runs/run_n3', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': 't' }, body: JSON.stringify({ token: 't', sessionId: session, nodeId: 'n3', action: 'apply_isolation' }) }), said = await answer.json(); server.closeAllConnections(); server.close();
  assert.deepEqual([answer.status, said.ok, said.error?.code], [409, false, 'agent_folder.incomplete']);
  // Its record or an earlier mark that cannot be read counts like a file of the copy.
  for (const [id, end] of [['n2', '.json'], ['n3', '.incomplete']]) {
    const base = path.join(target, 'agent-worktrees', path.basename(copies[id])), next = await locked(base + end, () => there.DataBackupHost.backup.run({ directory, include, skipUnreadable: true }, job)); assert.deepEqual(next.unreadable.map(row => row.path), [names[id], names[id] + end]);
    const again = path.join(root, 'nochmals ' + id); await there.DataBackupHost.restore.run({ file: next.file, target: again }, job); const kept = path.basename(copies[id === 'n2' ? 'n3' : 'n2']);
    assert.deepEqual([...new Set(fs.readdirSync(path.join(again, 'agent-worktrees')).map(name => name.split('.')[0]))], [kept], id);
  }
  const whole = await merge(there, session, 'n2'); assert.deepEqual([whole.ok, whole.status], [true, 'merged']); assert.deepEqual(files(), ['important\n', null, 'n2\n']);
  assert.equal((await merge(there, session, 'n3', 'discard')).ok, true); assert.deepEqual(fs.readdirSync(path.join(target, 'agent-worktrees')), [], 'the mark goes with the folder');
});

test('an older backup and a conversion that miss a file of a helper mark its copy, and it is not merged', async () => {
  const usual = path.join(user, '.ruyi-workbench'), before = files(); fs.renameSync(usual + '-weg', usual); const app = start(usual, { transform: text => { const old = text.replace('if (torn.size) {', 'if (false) {'); assert.notEqual(old, text); return old; } }); apps.push(app);
  const session = fs.readdirSync(app.paths.sessions).find(name => /^sess_[a-z0-9]+\.json$/.test(name)).slice(0, -5), copy = (await app.readAgentRunSnapshot(session, 'run_n1')).nodes[0].isolation.path, id = path.basename(copy), torn = path.join(copy, 'b.txt');
  const made = await locked(torn, () => app.DataBackupHost.backup.run({ directory: path.join(root, 'sicherung'), include: ['agent-worktrees'], skipUnreadable: true }, job)), restored = path.join(root, 'aus alter sicherung'), converted = path.join(root, 'umgewandelt');
  assert.deepEqual(made.unreadable.map(row => row.path), ['data/agent-worktrees/' + id + '/b.txt'], 'as it was before');
  const now = start(usual); apps.push(now); await now.DataBackupHost.restore.run({ file: made.file, target: restored }, job);
  const { run } = require('../../ruyi-workbench/converter/convert.cjs'), targets = [restored];
  // The converter stops at a file that is locked. What it can leave out is a file whose name cannot be written.
  await assert.rejects(locked(torn, () => run({ from: usual, to: converted, acceptUnreadable: true })), { code: 'EBUSY' }); assert.ok(!fs.existsSync(converted));
  if (process.platform === 'win32') {
    cp.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[IO.File]::WriteAllText($env:B+'\\cut'+[char]0xD83D+'.txt','HALF')"], { env: { ...process.env, B: copy }, windowsHide: true });
    const report = await run({ from: usual, to: converted, acceptUnreadable: true }); assert.ok(report.unreadable.some(row => row.path.startsWith('agent-worktrees/' + id + '/')), JSON.stringify(report.unreadable)); targets.push(converted);
  }
  fs.renameSync(usual, usual + '-weg');
  for (const target of targets) {
    const dir = path.join(target, 'agent-worktrees'); assert.ok(fs.existsSync(path.join(dir, id, 'eins.txt')) && fs.existsSync(path.join(dir, id, 'b.txt')) === (target === converted), 'what could be read is there, to be taken over by hand');
    assert.deepEqual(fs.readdirSync(dir).filter(name => name.endsWith('.incomplete')), [id + '.incomplete']);
    const there = start(target); apps.push(there); const got = await merge(there, session, 'n1'); assert.deepEqual([got.ok, got.code], [false, 'incomplete']); assert.deepEqual(files(), before);
  }
});
