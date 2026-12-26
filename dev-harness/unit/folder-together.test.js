'use strict';
// Several threads and helpers in one folder (plan 171). Slice 2: whoever waits is told in words who is in the way, and a helper in a folder
// without Git does not wait only to hear that no copy can be made. Slice 3: a command that has run for a while lets others store files.
// The real server.js, an invented home, no service and no model. The whole way: folder-together.e2e.js, folder-store-past-command.e2e.js.
const { test, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-together-')));
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) process.env[key] = path.join(root, 'data');
process.env.HOME = process.env.USERPROFILE = path.join(root, 'home');
process.env.APPDATA = path.join(root, 'appdata');
process.env.LOCALAPPDATA = path.join(root, 'localappdata');
process.env.WCW_BRIEF_LEASE_WAIT_MS = '600';
process.env.WCW_COMMAND_OPENS_MS = '150';
for (const dir of ['data', 'home', 'appdata', 'localappdata', 'proj/sub', 'git/.git']) fs.mkdirSync(path.join(root, dir), { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort on Windows */ } });

const I = require('../lib/server-internals').loadServerInternals(['toolCall', 'readConfig', 'joinAgentWorkspace', 'parentWorkspaceReceipts', 'inferToolResources', 'nativeToolTier', 'acquireResourceLease',
  'acquireToolResourceLease', 'releaseResourceLease', 'resourceLeases', 'resourceWaiters', 'normalizeAgentResources', 'commandName', 'workingThreads', 'EventStreamHooks', 'sessionTitleOverrides', 'SubWorkspaceHooks', 'subwsOutsideGit'], { withEval: true });
const proj = path.join(root, 'proj'), sleep = ms => new Promise(go => setTimeout(go, ms));
const infer = (name, input, tier = 'exec', bridge = null) => I.inferToolResources(name, input, bridge, proj, tier);
const command = (text = 'npm run build') => infer('powershell_run', { command: text });
const brief = (group, resources, onEvent, signal) => I.acquireToolResourceLease(group, resources, signal, onEvent, {}, undefined, true);
afterEach(() => { assert.equal(I.resourceLeases.size, 0, 'a test left a reservation behind'); assert.equal(I.resourceWaiters.length, 0, 'a test left somebody waiting'); });

test('whoever waits is told which thread or helper is in the way and what it runs; the model hears less', async () => {
  const one = I.joinAgentWorkspace({ id: 'sess_one', createdAt: 't', title: '导出报表', titleSource: 'user' }, proj), crew = I.joinAgentWorkspace({ id: 'sess_two', createdAt: 't', title: 'Crew work', titleSource: 'user' }, proj, 'run_9f'), events = [];
  const waits = async (holder, resources, asker, lifetime) => {
    events.length = 0;
    const held = lifetime ? await I.acquireResourceLease(holder, resources, null, null, 0, undefined, { lifetime: true }) : await brief(holder, resources);
    const asked = I.acquireToolResourceLease(asker, infer('file_edit', { path: 'a.txt' }, 'edit'), null, event => events.push(event), {}, undefined, false);
    await sleep(5); I.releaseResourceLease(held); I.releaseResourceLease(await asked);
    assert.deepEqual(events.map(event => event.state), ['waiting', 'acquired']); assert.equal(events[1].holder, undefined);
    return events[0].holder;
  };
  try {
    assert.deepEqual(await waits('turn:sess_one:4', command(), 'turn:sess_three:1'), { does: 'command', command: 'npm run build', sessionId: 'sess_one', title: '导出报表' });
    assert.deepEqual(await waits('run_9f:tests', command('node --test a.test.js'), 'turn:sess_three:1'), { does: 'command', command: 'node --test', agent: 'tests', sessionId: 'sess_two', title: 'Crew work' });
    assert.deepEqual(await waits('run_9f:tests', command('dotnet build'), 'run_9f:docs'), { does: 'command', command: 'dotnet build', agent: 'tests', same: true }, 'a helper of the same thread');
    assert.deepEqual(await waits('turn:sess_one:4', infer('file_write', { path: 'a.txt' }, 'edit'), 'turn:sess_three:1'), { does: 'works', sessionId: 'sess_one', title: '导出报表' });
    assert.deepEqual(await waits('run_9f:tests', I.normalizeAgentResources(['workspace:.'], proj), 'turn:sess_three:1', true), { does: 'task', agent: 'tests', sessionId: 'sess_two', title: 'Crew work' });
    I.sessionTitleOverrides.set('sess_one', { title: 'New name', titleSource: 'user' });
    assert.equal((await waits('turn:sess_one:4', command(), 'turn:sess_three:1')).title, 'New name', 'renamed while it runs');
    assert.deepEqual(await waits('turn:sess_gone:1', command(), 'turn:sess_three:1'), { does: 'command', command: 'npm run build', sessionId: 'sess_gone', title: '' }, 'a thread nobody has a name for');
    // What the model gets: no title, no number, no path; the helpers of one run know each other by name.
    const refusal = async (holder, asker) => { const held = await brief(holder, command('npm run build -- --token=abc')); try { return await brief(asker, infer('file_edit', { path: 'a.txt' }, 'edit')).then(() => assert.fail('admitted'), error => error.resourceBusy); } finally { I.releaseResourceLease(held); } };
    const other = await refusal('turn:sess_one:4', 'turn:sess_three:1');
    assert.match(other.error, /another conversation or agent is running a command in this folder\./); assert.equal(other.holder.who, 'another conversation or agent');
    assert.doesNotMatch(JSON.stringify(other), /sess_|run_|New name|导出|proj|npm|abc/);
    const peer = await refusal('run_9f:tests', 'run_9f:docs');
    assert.match(peer.error, /agent "tests" is running a command in this folder \(npm run build\)\./); assert.doesNotMatch(JSON.stringify(peer), /run_9f|abc/);
  } finally { one.release(); crew.release(); I.sessionTitleOverrides.delete('sess_one'); }
  assert.equal(I.workingThreads.size, 0, 'names are kept only while somebody works');
});

test('the name of a command: the program and plain words, never what could be a secret', () => {
  for (const [input, name] of [['npm run build', 'npm run build'], ['cd src; npm test', 'npm test'], ['& "C:\\Program Files\\dotnet\\dotnet.exe" build -c Release', 'dotnet build'], ['node .\\tools\\build.js --watch', 'node build.js'], ['curl -H "Authorization: Bearer abc" https://x', 'curl'], ['curl https://user:secret@host/x', 'curl'],
    ['.\\login.ps1 hunter2', 'login'], ['net user alice Passw0rd', 'net'], ['cargo login abc123', 'cargo login'], ['npm run deploy hunter2', 'npm run deploy'], ['npm login hunter2', 'npm login'], ['git push origin main', 'git push'], ['python -m pytest tests', 'python -m pytest'], ['node -e secret', 'node'], ['node hunter2', 'node'], ['powershell -File .\\tools\\pack.ps1 hunter2', 'pack'],
    ['mysql -psecret db', 'mysql'], ['Start-Sleep 20', 'Start-Sleep'], ['$env:KEY="abc"; python run.py', 'python run.py'], ['', ''], ['# nothing', '']]) assert.equal(I.commandName('powershell_run', { command: input }), name, input);
  assert.equal(I.commandName('script_run', { language: 'python', code: 'password = "x"' }), 'python'); assert.equal(I.commandName('git_commit', { message: 'x' }), 'git commit');
});

test('the page: one plain sentence in both languages, no numbers, no resource names', async () => {
  const { createTurnActivity, describeTurnActivity } = await import('../../ruyi-workbench/app/public/js/turn-activity.js');
  const say = (lang, event) => {
    const words = require(`../../ruyi-workbench/app/public/locales/${lang}.json`), t = (key, values = {}) => { assert.ok(words[key], key); return words[key].replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]); };
    const activity = createTurnActivity(); activity.start(); activity.consume({ type: 'agent_resource', state: 'waiting', waitId: 'w', resources: ['file:' + path.join(proj, 'a.txt')], ...event });
    const view = describeTurnActivity(activity.snapshot(), t); assert.doesNotMatch(view.text, /sess_|run_|turn:|lease_|file:|workspace:|proj[\\/]/); return view;
  };
  const from = { blockers: [{ token: 'lease_1', group: 'turn:sess_one:4', resources: ['workspace:' + proj] }] };
  const ran = { ...from, holder: { does: 'command', command: 'npm test', sessionId: 'sess_one', title: '导出报表' } };
  assert.equal(say('zh-CN', ran).head, '「导出报表」正在这个文件夹里跑命令（npm test），这一步在等它');
  assert.equal(say('en-US', ran).head, '“导出报表” is running a command in this folder (npm test). This step waits for it');
  assert.deepEqual(say('zh-CN', ran).folder, { sessionId: 'sess_one', name: '导出报表', look: true });
  const helper = { ...from, holder: { does: 'command', agent: 'tests', same: true } };
  assert.equal(say('zh-CN', helper).head, '代理「tests」正在这个文件夹里跑命令，这一步在等它'); assert.equal(say('zh-CN', helper).folder, undefined, 'it is this thread already');
  assert.equal(say('zh-CN', { ...from, holder: { does: 'works', agent: 'docs', sessionId: 'sess_two', title: 'B' } }).head, '「B」的代理「docs」正在动这里的文件，这一步在等它');
  assert.match(say('zh-CN', { ...from, holder: { does: 'command', sessionId: 'sess_x', title: '' } }).head, /^另一条线程正在/); assert.match(say('en-US', { ...from, holder: { does: 'task' } }).head, /^Another thread or agent keeps/);
  assert.match(say('zh-CN', { ...from, holder: { does: 'something new', sessionId: 's', title: 'B' } }).head, /正在动这里的文件/, 'a word this page does not know yet');
  assert.match(say('zh-CN', from).text, /等待资源：a\.txt；被 另一个代理或对话 占着/, 'an older server without a name'); assert.doesNotMatch(say('en-US', from).text, /sess_one/);
});

test('the page: the name can be clicked, and there is nothing to choose', async () => {
  require('../lib/page-dom.js').install(); const doc = globalThis.document;
  const { createFolderWait } = await import('../../ruyi-workbench/app/public/js/folder-wait.js');
  const el = (tag, cls, text) => { const node = doc.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; }, opened = [];
  const paint = createFolderWait({ el, t: key => key, toast() {}, apiErrText: String, apiErrorInfo: error => error, openSession: id => opened.push(id), waitingId: () => 'sess_me', moved() {}, api: () => assert.fail('nothing is asked') });
  const bar = el('div'); bar.append(el('span', 'ta-text', '「B」正在这个文件夹里跑命令')); doc.body.append(bar);
  const holder = { sessionId: 'sess_b', name: 'B', look: true };
  paint(bar, holder); paint(bar, holder); assert.equal(bar.querySelector('.ta-acts'), null); assert.equal(bar.querySelector('.ta-text').textContent, '「B」正在这个文件夹里跑命令');
  await bar.querySelector('.ta-text').querySelector('button').onclick(); assert.deepEqual(opened, ['sess_b']);
  // The turn that waited for its folder had buttons; the step that waits now has none.
  bar.querySelector('.ta-text').textContent = '「B」占着'; paint(bar, { sessionId: 'sess_b', name: 'B', asks: '' }); assert.ok(bar.querySelector('.ta-acts'));
  bar.querySelector('.ta-text').textContent = '「B」正在跑命令'; paint(bar, holder); assert.equal(bar.querySelector('.ta-acts'), null);
});

test('the page: a stored file that a command changed is said above the result of the tool, and the card opens', async () => {
  require('../lib/page-dom.js').install(); const doc = globalThis.document, { showFolderNote } = await import('../../ruyi-workbench/app/public/js/folder-wait.js');
  const el = (tag, cls, text) => { const node = doc.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; }, words = require('../../ruyi-workbench/app/public/locales/zh-CN.json'), t = (key, values = {}) => { assert.ok(words[key], key); return words[key].replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]); };
  const drawn = async result => { const card = el('details', 'tool-card'), box = el('div'), pre = el('pre'); showFolderNote(pre, result, { el, t }); box.append(pre); card.append(box); await Promise.resolve(); await Promise.resolve(); showFolderNote(pre, result, { el, t }); await Promise.resolve(); return { open: card.open === true, notes: [...card.querySelectorAll('.narrative-state-note')].map(node => node.textContent) }; };
  const told = await drawn({ ok: true, folderNote: { files: ['a.txt', 'b.txt'], more: 2, byThis: true, say: 'x' } }); assert.equal(told.open, true); assert.equal(told.notes.length, 1, 'drawn twice, said once'); assert.match(told.notes[0], /^⚠ 这条命令跑着的时候.*a\.txt.*b\.txt，另外还有 2 个 被改过（可能是它改的，也可能是别人），别的线程或代理也存过。其中一边的内容可能没了/);
  assert.match((await drawn({ ok: true, folderNote: { files: ['a.txt'], byThis: true, undo: true } })).notes[0], /在那边撤销那次改动，就能拿回之前的内容/);
  assert.match((await drawn(JSON.stringify({ folderNote: { files: ['c.txt'], byThis: false } }))).notes[0], /这里存过的 c\.txt，另一条线程或代理的命令也在写/);
  for (const result of [{ ok: true }, 'text', null, undefined, { folderNote: {} }, '{"folderNote" broken']) assert.deepEqual(await drawn(result), { open: false, notes: [] });
});

test('a helper in a folder without Git learns that no copy can be made before it reserves anything', async () => {
  const session = { id: 'sess_crew', createdAt: 't', cwd: proj, turnSeq: 1 }, config = { permissionMode: 'bypass', agentSubWorkspacesV1: true };
  const helper = (cwd, more = {}, signal) => {
    const node = { id: 'n1', task: 'work', toolTier: 'exec', engine: 'openai', isolationMode: 'auto', status: 'running', resources: [], ...more }, run = { id: 'run_plain', sessionId: session.id, kind: 'orchestrate_agents', background: true, nodes: [node] };
    const joined = I.joinAgentWorkspace(session, cwd, run.id);
    return { node, joined, place: I.SubWorkspaceHooks.helper({ run, node, parentSession: { ...session, cwd }, config, cwd, files: joined.files('n1'), group: run.id + ':n1', signal }) };
  };
  assert.equal(await I.subwsOutsideGit(path.join(proj, 'sub')), true); assert.equal(await I.subwsOutsideGit(path.join(root, 'git')), false); fs.mkdirSync(path.join(root, 'git', 'deep', 'er'), { recursive: true });
  assert.equal(await I.subwsOutsideGit(path.join(root, 'git', 'deep', 'er')), false, 'a repository further up'); assert.equal(await I.subwsOutsideGit(path.join(root, 'nowhere')), false, 'not certain: git is asked');
  fs.writeFileSync(path.join(proj, 'sub', '.git'), 'gitdir: elsewhere'); assert.equal(await I.subwsOutsideGit(path.join(proj, 'sub')), false, 'a linked copy has a file there'); fs.rmSync(path.join(proj, 'sub', '.git'));
  const running = await brief('turn:sess_one:1', command());
  try {
    const plain = helper(proj), asked = Date.now();
    assert.equal(await plain.place.route('powershell_run', { command: 'npm test' }, { tier: 'exec' }), null, 'it works in the folder itself');
    assert.ok(Date.now() - asked < 1000, 'without waiting for the command of the other thread'); assert.equal(plain.node.sharedReason, 'no_repository'); plain.joined.release();
    const cli = helper(proj, { engine: 'claude' }); await cli.place.start(); assert.equal(cli.node.sharedReason, 'no_repository'); cli.joined.release();
    const wanted = helper(proj, { isolationMode: 'worktree' }); await assert.rejects(wanted.place.start(), { subws: 'no_repository' }); wanted.joined.release();
    // In a repository nothing changes: the picture of the project is taken while no command writes there.
    const git = helper(path.join(root, 'git')), inGit = await I.acquireToolResourceLease('turn:sess_one:1', I.inferToolResources('powershell_run', { command: 'npm test' }, null, path.join(root, 'git'), 'exec'), null, null, {}, undefined, true);
    await assert.rejects(git.place.route('powershell_run', { command: 'npm test' }, { tier: 'exec' }), { code: 'resource_busy' }); I.releaseResourceLease(inGit); git.joined.release();
  } finally { I.releaseResourceLease(running); }
});

// ── Slice 3. The part of toolCall (12) that asks for it is played here by `running`; the real one: turn-files.test.js and the e2e. ──
async function thread(id, cwd = proj, runId) {
  const joined = I.joinAgentWorkspace({ id, createdAt: 't', title: id }, cwd, runId), node = runId ? 'n1' : 'parent';
  const files = runId ? joined.files(node) : I.parentWorkspaceReceipts(joined.files(node), null, id), group = runId ? runId + ':n1' : 'turn:' + id + ':1', config = await I.readConfig();
  const call = async (name, args, { wait = true, onEvent } = {}) => {
    const lease = await I.acquireToolResourceLease(group, infer(name, args, I.nativeToolTier(name)), null, onEvent, {}, undefined, wait);
    try { return await I.toolCall(name, args, { sessionId: id, turnSeq: 1, session: { id, cwd }, config: { ...config, permissionMode: 'bypass' }, workingDir: cwd, workspaceFiles: files, mainTurn: true, resourceLease: lease }); } finally { I.releaseResourceLease(lease); }
  };
  return { id, group, files, call, leave: () => joined.release() };
}
async function running(who, specs = command(), on = true) {
  const token = await brief(who.group, specs), past = await I.__eval('letFilesPast')(token, on);
  return { token, past, end: () => I.releaseResourceLease(token) };
}
const file = (name, text) => { const full = path.join(proj, name); if (text !== undefined) fs.writeFileSync(full, text); return full; };
const isOpen = token => I.resourceLeases.get(token).resources.some(spec => spec.open);

test('a command that has run for a while lets a file past that is stored by name, and nothing else', async () => {
  const a = await thread('sess_a'), b = await thread('sess_b'); file('one.txt', 'one'); file('two.txt', 'two');
  const now = specs => I.acquireResourceLease('turn:sess_b:1', specs, null, null, null, null, { yieldOnBusy: true }).then(token => { I.releaseResourceLease(token); return 'past'; }, error => error.code);
  const byName = [['file_write', { path: 'one.txt', content: 'x' }], ['file_edit', { path: 'one.txt' }], ['file_delete', { path: 'one.txt' }], ['file_delete', { paths: ['one.txt', 'two.txt'] }], ['file_move', { from: 'one.txt', to: 'three.txt' }], ['file_copy', { from: 'one.txt', to: 'three.txt' }], ['tool_invoke_edit', { name: 'file_write', arguments: { path: 'one.txt', content: 'x' } }]];
  const rest = [['powershell_run', { command: 'npm test' }], ['script_run', { code: 'x' }], ['shell_start', {}], ['git_commit', { message: 'x' }], ['git_commit', { message: 'x', paths: ['one.txt'] }], ['file_delete', { path: 'sub', recursive: true }], ['file_move', { from: 'sub', to: 'new', recursive: true }], ['file_copy', { from: 'sub', to: 'new', recursive: true }],
    ['archive_unzip', { src: 'a.zip', destDir: 'out' }], ['archive_zip', { paths: ['sub'], dest: 'a.zip' }], ['http_download', { url: 'https://example.invalid/x', dest: 'x.bin' }], ['media_generate', { kind: 'image', dest: 'x.png' }], ['file_write', { path: '.git/config', content: 'x' }]];
  const connectors = [infer('third__mutate', {}, 'exec', { serverId: 'third', toolName: 'mutate' }), infer('acc__write_file', { path: file('one.txt') }, 'edit', { serverId: 'ai-computer-control', toolName: 'write_file' })];
  const run = await running(a);
  try {
    for (const [name, input] of [...byName, ...rest]) assert.equal(await now(infer(name, input, 'edit')), 'resource_busy', 'at the beginning everything waits: ' + name);
    const events = [], waited = b.call('file_edit', { path: 'one.txt', oldText: 'one', newText: 'one B' }, { wait: false, onEvent: event => events.push(event.state) });   // parked: woken when it opens
    await sleep(20); assert.deepEqual(events, ['waiting']); assert.equal((await waited).ok, true, 'somebody who waited already gets past too'); assert.equal(isOpen(run.token), true); assert.equal(fs.readFileSync(file('one.txt'), 'utf8'), 'one B');
    for (const [name, input] of byName) assert.equal(await now(infer(name, input, 'edit')), 'past', name + JSON.stringify(input));
    for (const [name, input] of rest) assert.equal(await now(infer(name, input, 'edit')), 'resource_busy', name + JSON.stringify(input));
    for (const specs of connectors) assert.equal(await now(specs), 'resource_busy', specs[0].label);
    assert.equal(await now(I.normalizeAgentResources(['file:one.txt'], proj)), 'resource_busy', 'a reservation that no file tool asked for');
    // Two that store the same file still take turns.
    const writing = await brief('turn:sess_c:1', infer('file_write', { path: 'one.txt' }, 'edit')); assert.equal(await now(infer('file_edit', { path: 'one.txt' }, 'edit')), 'resource_busy'); I.releaseResourceLease(writing);
    await run.past.close(); assert.equal(isOpen(run.token), false); assert.equal(await now(infer('file_write', { path: 'one.txt' }, 'edit')), 'resource_busy', 'while it is looked at what the command changed');
  } finally { run.end(); a.leave(); b.leave(); }
});

test('the setting, a caller that does not ask, and a task that keeps the folder: nothing opens', async () => {
  const a = await thread('sess_a');
  const off = await running(a, command(), false); assert.equal(off.past, null); await sleep(200); assert.equal(isOpen(off.token), false); off.end();
  const silent = await brief(a.group, command()); await sleep(200); assert.equal(isOpen(silent), false, 'nobody asked, so nobody looks afterwards'); I.releaseResourceLease(silent);
  assert.equal(await I.__eval('letFilesPast')('', true), null, 'a call without a reservation');
  const connector = await running(a, infer('third__mutate', {}, 'exec', { serverId: 'third', toolName: 'mutate' })); assert.equal(connector.past, null, 'nobody looks what a connector changes'); connector.end();
  const task = await I.acquireResourceLease('run_1:n1', command(), null, null, 0, undefined, { lifetime: true }); assert.equal(await I.__eval('letFilesPast')(task, true), null); I.releaseResourceLease(task);
  a.leave();
});

test('somebody parked for the whole folder does not hold up a file that is stored past the command, and goes first once it ends', async () => {
  const a = await thread('sess_a'), run = await running(a); let commit = '';
  const parked = I.acquireResourceLease('run_9:n1', I.normalizeAgentResources(['workspace:.'], proj), null, null, 0).then(token => { commit = token; });
  await sleep(200);
  const store = () => I.acquireResourceLease('turn:sess_b:1', infer('file_write', { path: 'one.txt' }, 'edit'), null, null, null, null, { yieldOnBusy: true });
  I.releaseResourceLease(await store()); assert.equal(commit, '');
  await run.past.close(); await assert.rejects(store(), { code: 'resource_busy' }); run.end(); await parked;
  assert.ok(commit); await assert.rejects(store(), { code: 'resource_busy' }); I.releaseResourceLease(commit); a.leave();
});

test('what others stored meanwhile is not the work of the command; what it changed after that is told to both', async () => {
  const a = await thread('sess_a'), b = await thread('sess_b'), h = await thread('sess_b', proj, 'run_h'); for (const name of ['theirs.csv', 'format.txt', 'move.txt', 'gone.txt', 'edit.txt']) file(name, 'before ' + name);
  const told = [], { noteInFolder } = I.EventStreamHooks; I.EventStreamHooks.noteInFolder = async (id, note) => { told.push([id, note.files, note.byThis]); };
  await sleep(40); const run = await running(a); await sleep(200);   // what is a few milliseconds older than the command counts as its work
  await b.call('file_read', { path: 'format.txt' }); await b.call('file_read', { path: 'edit.txt' });
  for (const [who, name, args] of [[b, 'file_write', { path: 'theirs.csv', content: 'B' }], [b, 'file_write', { path: 'format.txt', content: 'by thread B' }], [b, 'file_move', { from: 'move.txt', to: 'moved.txt' }], [b, 'file_delete', { path: 'gone.txt' }], [b, 'file_edit', { path: 'edit.txt', oldText: 'before', newText: 'after' }], [h, 'file_write', { path: 'helper.txt', content: 'H' }]]) assert.equal((await who.call(name, args)).ok, true, name);
  await a.call('file_write', { path: 'mine.txt', content: 'stored by the thread of the command itself' });
  file('own.csv', 'made by the command'); file('format.txt', 'by thread B, put in order'); file('helper.txt', 'H, put in order'); file('gone.txt', 'made again');
  await run.past.close();
  const whose = {}; for (const name of ['theirs.csv', 'moved.txt', 'edit.txt', 'format.txt', 'own.csv', 'gone.txt', 'mine.txt']) whose[name] = await run.past.theirs(file(name));
  assert.deepEqual(whose, { 'theirs.csv': true, 'moved.txt': true, 'edit.txt': true, 'format.txt': false, 'own.csv': false, 'gone.txt': false, 'mine.txt': false });
  const lost = await run.past.overwritten(); assert.equal(lost.undo, false); assert.deepEqual(lost.files.map(full => path.basename(full)).sort(), ['format.txt', 'helper.txt'], 'a deleted file that is back is no loss');
  run.end(); await sleep(50);
  // The thread that stored them is told at once, also for its helper; the helper itself with its next result, once.
  assert.deepEqual(told, [['sess_b', ['format.txt', 'helper.txt'], false]]); I.EventStreamHooks.noteInFolder = noteInFolder;
  assert.deepEqual(h.files.overwritten().map(full => path.basename(full)), ['helper.txt']); assert.deepEqual(h.files.overwritten(), []); h.leave();
  // Thread B: a whole-file write from what it knew is refused until it has read the file; its other files are free, also the one it had read before.
  assert.equal((await b.call('file_write', { path: 'format.txt', content: 'by thread B, again' })).code, 'workspace_file_changed'); assert.equal(fs.readFileSync(file('format.txt'), 'utf8'), 'by thread B, put in order');
  for (const name of ['theirs.csv', 'edit.txt']) assert.equal((await b.call('file_write', { path: name, content: 'B2' })).ok, true, name + ': nobody but B changed it');
  assert.equal((await b.call('file_read', { path: 'format.txt' })).ok, true); assert.equal((await b.call('file_write', { path: 'format.txt', content: 'both' })).ok, true);
  a.leave(); b.leave();
});

test('a file that is being stored while the command ends is finished first; one that takes too long is claimed by nobody', async () => {
  const a = await thread('sess_a'), run = await running(a); await sleep(200);
  const slow = await brief('turn:sess_b:1', infer('file_write', { path: 'slow.txt' }, 'edit')), started = Date.now(); setTimeout(() => I.releaseResourceLease(slow), 300);
  await run.past.close(); assert.ok(Date.now() - started >= 250); assert.equal(await run.past.theirs(file('slow.txt', 'x')), false, 'it was given back without storing anything'); run.end();
  const again = await running(a); await sleep(200); const stuck = await brief('turn:sess_b:1', infer('file_write', { path: 'stuck.txt' }, 'edit'));
  await again.past.close(); assert.equal(await again.past.theirs(file('stuck.txt', 'half')), true, 'nobody can say whose it is'); assert.deepEqual((await again.past.overwritten()).files, []);
  I.releaseResourceLease(stuck); again.end(); a.leave();
});

test('the note: which files, who is told, nothing hidden in a name', () => {
  const note = I.__eval('withFolderNote'), at = name => path.join(proj, name);
  assert.deepEqual(note({ ok: true }, [], proj, true), { ok: true }); assert.equal(note('text', [at('a')], proj, true), 'text');
  const told = note({ ok: true, code: 0 }, [at('sub/a.txt'), at('b.txt')], proj, true).folderNote;
  assert.deepEqual([told.files, told.byThis, told.more], [['sub/a.txt', 'b.txt'], true, undefined]); assert.match(told.say, /While this command ran, sub\/a\.txt, b\.txt was changed, by this command or by somebody else, and another conversation or agent stored it too\./);
  const writer = note(Object.freeze({ ok: true }), Array.from({ length: 7 }, (_, i) => at(i + '.txt')), proj, false).folderNote; assert.equal(writer.files.length, 5); assert.equal(writer.more, 2); assert.match(writer.say, /stored in this conversation while a command of another/);
  assert.deepEqual(note({}, [path.join(root, 'elsewhere', 'c.txt'), at('.env'), at('a\u202eb.txt')], proj, true).folderNote.files, ['c.txt', '[protected path]', '[protected path]']);
});

test('undo: a file stored from a folder elsewhere is known by its name in this folder, one in a copy of its own is not', async () => {
  const register = I.__eval('registerWorkspaceAttribution'), owners = I.__eval('workspaceAttributionOwners'), far = path.join(root, 'far'); fs.mkdirSync(far, { recursive: true }); file('one.txt', 'one'); file('two.txt', 'two');
  const leaveA = register('sess_a', proj, proj), leaveB = register('sess_b', far, far), b = await thread('sess_b', far), own = await thread('sess_a', proj);
  const mine = () => { const row = [...owners].find(one => one.sessionId === 'sess_a'); return [row.shared, [...row.theirs].map(full => path.basename(full))]; };
  try {
    const store = async (who, full, content = 'x') => (await who.call('file_write', { path: full, content })).ok;
    assert.equal(await store(own, file('one.txt')), true); assert.equal(await store(b, path.join(far, 'x.txt')), true); assert.equal(await store(b, path.join(root, 'beside.txt')), true); assert.deepEqual(mine(), [false, []]);
    assert.equal((await b.call('file_edit', { path: file('two.txt'), oldText: 'not in it', newText: 'y' })).ok, false); assert.deepEqual(mine(), [false, []], 'nothing was stored');
    // A registered worktree inside the folder has files of its own (as git writes it: the folder names the entry, the entry names the folder).
    const entry = path.join(proj, '.git', 'worktrees', 'one'), copy = path.join(proj, 'copies', 'one'); for (const dir of [entry, copy]) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(copy, '.git'), 'gitdir: ' + entry + '\n'); fs.writeFileSync(path.join(entry, 'gitdir'), path.join(copy, '.git') + '\n');
    assert.equal(await store(b, path.join(copy, 'x.txt')), true); assert.deepEqual(mine(), [false, []]); for (const dir of ['.git', 'copies']) fs.rmSync(path.join(proj, dir), { recursive: true });
    assert.equal(await store(b, file('two.txt'), 'by B'), true); assert.deepEqual(mine(), [false, ['two.txt']], 'exactly this file is not offered for undo there');
  } finally { leaveA(); leaveB(); b.leave(); own.leave(); }
});
