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
process.env.WCW_BRIEF_LEASE_WAIT_MS = '1500';
process.env.WCW_COMMAND_OPENS_MS = '150';
for (const dir of ['data', 'home', 'appdata', 'localappdata', 'proj/sub', 'git/.git']) fs.mkdirSync(path.join(root, dir), { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort on Windows */ } });

const I = require('../lib/server-internals').loadServerInternals(['toolCall', 'readConfig', 'joinAgentWorkspace', 'parentWorkspaceReceipts', 'inferToolResources', 'nativeToolTier', 'acquireResourceLease',
  'acquireToolResourceLease', 'releaseResourceLease', 'resourceLeases', 'resourceWaiters', 'normalizeAgentResources', 'commandName', 'workingThreads', 'sessionTitleOverrides', 'SubWorkspaceHooks', 'subwsOutsideGit'], { withEval: true });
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
    assert.deepEqual(await waits('run_9f:tests', command('node --test a.test.js'), 'turn:sess_three:1'), { does: 'command', command: 'node', agent: 'tests', sessionId: 'sess_two', title: 'Crew work' });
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
    ['mysql -psecret db', 'mysql'], ['Start-Sleep 20', 'Start-Sleep 20'], ['$env:KEY="abc"; python run.py', 'python run.py'], ['', ''], ['# nothing', '']]) assert.equal(I.commandName('powershell_run', { command: input }), name, input);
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
