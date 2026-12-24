'use strict';
// 几个代理共用一个开着的程序、设备、端口或测试数据库(06ga)。真源码、临时 HOME、假时钟,原语直调;完整链路见 shared-resources.e2e.js。
const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-shared-'));
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) process.env[key] = path.join(root, 'data');
process.env.HOME = process.env.USERPROFILE = path.join(root, 'home');
process.env.APPDATA = path.join(root, 'appdata');
process.env.LOCALAPPDATA = path.join(root, 'localappdata');
process.env.RUYI_TOOLBOX_HOME = path.join(root, 'toolbox');
process.env.RUYI_TOOLBOX_COMPONENTS_DIR = path.join(root, 'toolbox', 'components');
for (const dir of ['data', 'home', 'appdata', 'localappdata', 'proj', 'other']) fs.mkdirSync(path.join(root, dir), { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort on Windows */ } });

const I = require('../lib/server-internals').loadServerInternals(['SharedResources', 'normalizeAgentResource', 'normalizeAgentResources',
  'remapAgentResources', 'agentResourcesConflict', 'resourceLeases', 'resourceWaiters', 'acquireResourceLease', 'acquireToolResourceLease', 'releaseResourceLease',
  'inferToolResources', 'createWorkflowResourcePool', 'toolFailureResult', 'mutateMcpConnector', 'readConfig', 'invalidateToolboxCache']);
const S = I.SharedResources, proj = path.join(root, 'proj'), other = path.join(root, 'other');
const { IDLE_MS, TURN_MS } = S.limits;

// 假时钟:tick 往前走,到期的定时器按时间顺序执行。
const clock = { at: 1e12, timers: [] };
S.clock.now = () => clock.at;
S.clock.later = (fn, wait) => { const timer = { fn, at: clock.at + wait }; clock.timers.push(timer); return timer; };
S.clock.cancel = timer => { clock.timers = clock.timers.filter(row => row !== timer); };
// 等到每一个都有了着落:做完了、正在执行、或者排着队。读项目文件是真的磁盘读写,机器忙时光数几个 setImmediate 不够。
let rows = [];
const settle = async () => {
  const moving = () => rows.some(row => !row.done && !row.working && !I.resourceWaiters.some(w => w.group === row.group));
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
  for (const end = Date.now() + 20000; moving() && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 2));
};
async function tick(ms) {
  const end = clock.at + ms;
  for (;;) {
    const next = clock.timers.filter(row => row.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!next) break;
    clock.at = Math.max(clock.at, next.at); S.clock.cancel(next); next.fn();
    await settle();
  }
  clock.at = end;
  await settle();
}
let groups = [];
beforeEach(() => {
  for (const group of groups) S.release(group);
  groups = []; rows = [];
  assert.equal(I.resourceLeases.size, 0, 'a test left a lease behind');
  assert.equal(I.resourceWaiters.length, 0, 'a test left a waiter behind');
  clock.timers = []; clock.at += 24 * 3600000;   // 上一个用例的「刚才有人用过」过期
  S.shellBusy = () => false;
});

const unreal = { serverId: 'unreal-mcp', toolName: 'open_level' };
const call = (group, more = {}) => { groups.push(group); return { group, name: 'unreal-mcp__open_level', args: {}, bridge: unreal, config: {}, cwd: proj, actor: {}, ...more }; };
const command = (group, text, more = {}) => call(group, { name: 'powershell_run', args: { command: text }, bridge: null, ...more });
// 一次完整的调用:轮到、拿自己的租约、执行、交回。
async function use(options, work = async () => ({ ok: true })) {
  let shared, lease = '', result;
  try {
    shared = await S.enter(options);
    const own = I.inferToolResources(options.name, options.args, options.bridge, options.cwd, 'exec').filter(() => options.folder === true);
    lease = await I.acquireToolResourceLease(options.group, own.concat(shared.specs), options.signal, options.onEvent, {}, undefined, true);
    shared.begin();
    result = await work();
  } catch (error) { result = I.toolFailureResult(error); }
  finally { I.releaseResourceLease(lease); if (shared) result = shared.leave(result); }
  return result;
}
const start = (options, work = async () => ({ ok: true })) => {
  const row = { group: options.group, done: false, working: false }; rows.push(row);
  row.promise = use(options, async () => { row.working = true; try { return await work(); } finally { row.working = false; } }).then(result => { row.done = true; row.result = result; return result; });
  return row;
};
const names = text => S.commandNeeds(S.statements(text)).map(need => need.name + (need.hold ? '' : ' once'));

test('names: the whole clashes with its parts, two parts do not, and a project keeps its own names', () => {
  const at = (raw, cwd = proj) => I.normalizeAgentResource(raw, cwd);
  assert.equal(at('shared:Unreal').label, 'shared:unreal');
  assert.equal(at('shared:my-db/users').label, 'shared:my-db/users');
  for (const bad of ['shared:', 'shared:-a', 'shared:a/b/c', 'shared:' + 'a'.repeat(65), 'shared:../x', 'shared:~zz:a']) assert.equal(at(bad), null, bad);
  // Whatever a model writes: a limit that is silently dropped would be worse than an odd name.
  assert.equal(at('shared:Test Account').key, at('shared:test-account').key);
  const phone = at('shared:测试手机');
  assert.deepEqual([phone.label, phone.key === at('shared: 测试手机 ').key, phone.key === at('shared:测试账号').key], ['shared:测试手机', true, false]);
  assert.equal(at('shared:测试 db').key === at('shared:db').key, false);
  const clash = (a, b, cwd = proj) => I.agentResourcesConflict(at(a), at(b, cwd));
  assert.equal(clash('shared:unreal', 'shared:unreal/farm'), true);
  assert.equal(clash('shared:unreal/farm', 'shared:unreal'), true);
  assert.equal(clash('shared:unreal/farm', 'shared:unreal/city'), false);
  assert.equal(clash('shared:unreal', 'shared:unreal-tools'), false);
  assert.equal(clash('shared:unreal', 'workspace:' + proj), false);
  assert.equal(clash('shared:unreal', 'desktop'), false);
  assert.equal(clash('shared:test-db', 'shared:test-db', other), false, 'two projects may both have a test-db');
  assert.equal(clash('shared:unreal', 'shared:unreal', other), true, 'there is one Unreal on the machine');
  assert.equal(at('read:shared:unreal').mode, 'write', 'looking into an open program needs a turn as well');
  assert.equal(clash('read:shared:test-db', 'read:shared:test-db'), false);
  // An agent working in its own folder still means the names of the project.
  const [moved] = I.normalizeAgentResources(I.remapAgentResources(['shared:test-db', 'shared:unreal'], proj, other), other);
  assert.equal(I.agentResourcesConflict(moved, at('shared:test-db')), true);
});

test('commands: only what is really started counts, not text that mentions it', () => {
  const hits = {
    'UnrealEditor.exe C:\\g\\Farm.uproject -game': ['unreal/farm'],
    '& "C:\\Program Files\\Epic Games\\UE_5.4\\Engine\\Binaries\\Win64\\UnrealEditor.exe" "D:\\My Game\\City.uproject"': ['unreal/city'],
    "Start-Process -FilePath 'C:\\UE\\UnrealEditor.exe' -ArgumentList 'D:\\g\\Farm.uproject','-log'": ['unreal/farm'],
    'Start-Process "C:\\UE\\UnrealEditor.exe" -WindowStyle Hidden': ['unreal'],
    '$ue = "C:\\UE\\UnrealEditor.exe"; & $ue D:\\g\\Farm.uproject': ['unreal/farm'],
    'cmd /c "UnrealEditor D:\\g\\Farm.uproject"': ['unreal/farm'],
    'cd D:\\g; UnrealEditor-Cmd.exe Farm.uproject -run=Cook': ['unreal/farm once'],
    'UnrealEditor Farm.uproject `\n  -ExecCmds="Automation RunTests Farm" -unattended': ['unreal/farm once'],
    'if (Test-Path a) { UnrealEditor.exe }': ['unreal'],
    'C:\\UE\\Engine\\Build\\BatchFiles\\RunUAT.bat BuildCookRun -project="D:\\g\\Farm.uproject" -cook': ['unreal/farm once'],
    '"C:/Program Files/Unity/Editor/Unity.exe" -batchmode -projectPath D:\\g\\Tower -quit': ['unity/tower once'],
    'adb -s emulator-5554 install a.apk': ['adb/emulator-5554'],
    'adb shell input tap 1 2': ['adb'],
    'foreach ($d in $list) { adb -s $d shell ls }': ['adb'],
    'Unity.exe -projectPath $PWD': ['unity'],
    '$out = adb shell ls 2>&1 | Select-String x': ['adb'],
    'bash -lc "adb -s X1 shell ls"': ['adb/x1'],
    'start "" "C:\\UE\\UnrealEditor.exe" Farm.uproject': ['unreal/farm'],
  };
  for (const [text, wanted] of Object.entries(hits)) assert.deepEqual(names(text), wanted, text);
  const misses = ['Get-Content UnrealEditor.log', 'dir "C:\\UnrealEditor.exe"', '# UnrealEditor Farm.uproject', '<# UnrealEditor #> dir', 'echo UnrealEditor', 'node UnrealEditor.js',
    'cd "C:\\UnrealEditor"; dir', 'C:\\UnrealEditor\\build.exe', 'git commit -m "start UnrealEditor.exe; adb shell"', 'Get-Process UnrealEditor', '$x = "UnrealEditor.exe"', 'rg "adb shell"',
    'adb devices', 'adb version', 'adb -s X1 logcat -d', 'UnrealEditorTools.exe', 'blender -b a.blend -a', 'Unity-Helper.exe', 'python make.py --tool UnrealEditor', '', '"', "'unterminated", '& '.repeat(50)];
  for (const text of misses) assert.deepEqual(names(text), [], text);
  const script = code => S.commandNeeds(S.scriptStatements(code)).map(need => need.name);
  assert.deepEqual(script('import subprocess\nsubprocess.run(["C:/UE/UnrealEditor.exe", "D:/g/Farm.uproject"], check=True)'), ['unreal/farm']);
  assert.deepEqual(script('exe = r"C:\\UE\\UnrealEditor.exe"\nsubprocess.Popen([exe])'), ['unreal']);
  assert.deepEqual(script("const { spawn } = require('child_process'); spawn('adb', ['-s', 'X1', 'shell', 'ls'])"), ['adb/x1']);
  assert.deepEqual(script('print("UnrealEditor.exe")\npath = "C:/UE/UnrealEditor.exe"\n# subprocess.run(["UnrealEditor"])'), []);
  const before = process.hrtime.bigint();
  for (const text of ['"'.repeat(200000), '$a=$a;'.repeat(5000), '(&"'.repeat(20000)]) { S.statements(text); S.scriptStatements(text); }
  assert.ok(Number(process.hrtime.bigint() - before) / 1e6 < 3000, 'odd text must not hang the matcher');
});

test('connectors: an open program is recognized by its id; documentation, search and unknown ones are left alone', async () => {
  const named = id => S.programOfConnector(id)?.name || '';
  for (const [id, name] of Object.entries({ 'unreal-mcp': 'unreal', UnrealMCP: 'unreal', ue5_bridge: 'unreal', 'mcp-unity': 'unity', 'godot-mcp': 'godot', 'blender-mcp': 'blender-editor',
    'photoshop-mcp-server': 'photoshop', 'after-effects': 'aftereffects', 'adb-mcp': 'adb', '3ds-max': '3dsmax' })) assert.equal(named(id), name, id);
  for (const id of ['unreal-docs', 'unity-search', 'blender-assets', 'immunity', 'community', 'jira', 'github', 'context7', 'fetch', 'adblock', 'mayan', 'unrealistic', 'cluedin', 'game-wiki-unity']) assert.equal(named(id), '', id);
  // Nothing known: not one step more than before.
  for (const id of ['jira', 'unreal-docs']) {
    const free = await S.enter(call('a', { bridge: { serverId: id, toolName: 'query' } }));
    assert.deepEqual(free.specs, []);
    const same = { ok: true }; assert.equal(free.leave(same), same); assert.deepEqual(same, { ok: true });
  }
  assert.equal(I.resourceLeases.size, 0);
  // The user's own answer in the settings.
  const config = answer => ({ externalMcpServers: [{ id: 'unreal-mcp', oneAtATime: answer }, { id: 'label printer', oneAtATime: true }] });
  assert.deepEqual((await S.enter(call('a', { config: config(false) }))).specs, []);
  const printer = await S.enter(call('a', { config: config(), bridge: { serverId: 'label printer', toolName: 'print' } }));
  assert.deepEqual(printer.specs.map(row => row.label), ['shared:label-printer']);
  printer.leave({});
  assert.deepEqual(S.programsOf({ x: { serverId: 'unreal-mcp' }, y: { serverId: 'jira' } }, {}, proj), ['unreal']);
  assert.deepEqual(S.programsOf({ x: { serverId: 'unreal-mcp' } }, config(false), proj), []);
});

test('the setting of a connector survives a rewrite of its command by a tool', async () => {
  const server = { command: 'node', args: ['bridge.js'] }, saved = async () => (await I.readConfig()).externalMcpServers.find(row => row.id === 'bench');
  await I.mutateMcpConnector({ op: 'upsert', id: 'bench', server: { ...server, oneAtATime: false } });
  assert.equal((await saved()).oneAtATime, undefined, 'a tool does not decide this');
  await I.mutateMcpConnector({ op: 'set-one-at-a-time', id: 'bench', oneAtATime: true });
  await I.mutateMcpConnector({ op: 'upsert', id: 'bench', server: { ...server, args: ['other.js'] } });
  assert.deepEqual([(await saved()).oneAtATime, (await saved()).args], [true, ['other.js']]);
});

test('a stretch: calls of one agent go on, the other waits, and a pause of a minute hands it over', async () => {
  assert.equal((await use(call('a'))).sharedNote, undefined, 'the first user hears nothing');
  await use(call('a'));
  const events = [], b = start(call('b', { onEvent: evt => events.push(evt) }));
  await settle();
  assert.equal(b.done, false);
  assert.deepEqual(events.map(evt => evt.state), ['waiting']);
  assert.deepEqual(events[0].resources, ['shared:unreal']);
  assert.equal(events[0].blockers[0].group, 'a');
  await tick(IDLE_MS - 1000);
  await use(call('a'));                       // still at it: the minute starts again
  await tick(IDLE_MS - 1000);
  assert.equal(b.done, false);
  await tick(2000);
  assert.equal(b.done, true);
  assert.match(b.result.sharedNote, /Another agent used "unreal"/);
  assert.deepEqual(events.map(evt => evt.state), ['waiting', 'acquired']);
  assert.equal((await use(call('b'))).sharedNote, undefined, 'said once');
});

test('nobody waits: the agent keeps it as long as it likes', async () => {
  await use(call('a'));
  await tick(TURN_MS * 3);
  assert.equal(I.resourceLeases.size, 1);
  assert.equal(clock.timers.length, 0, 'no clock runs for it');
  // Somebody comes after the pause: no wait at all.
  const b = start(call('b')); await settle();
  assert.equal(b.done, true);
});

test('after ten minutes the next one gets a turn, but a call in progress is never cut short', async () => {
  await use(call('a'));
  const b = start(call('b')); await settle();
  let finish; const long = start(call('a'), () => new Promise(resolve => { finish = resolve; }));
  await settle();
  await tick(TURN_MS + IDLE_MS * 5);
  assert.equal(b.done, false, 'a call in progress keeps it');
  finish({ ok: true }); await settle();
  assert.equal(b.done, false);
  const again = start(call('a')); await settle();
  assert.equal(b.done, true, 'the turn is over before the next call');
  await tick(IDLE_MS + 1000);
  assert.equal(again.done, true);
  assert.match(again.result.sharedNote, /used "unreal"/, 'and the first one learns that somebody was there');
});

test('the end of an agent gives it back at once; a call that cannot be stopped keeps it until it ends', async () => {
  await use(call('a'));
  const b = start(call('b')); await settle();
  S.release('a'); await settle();
  assert.equal(b.done, true);
  S.release('b');
  const shared = await S.enter(call('a')), lease = await I.acquireToolResourceLease('a', shared.specs, undefined, undefined, {}, undefined, true);
  S.release('a');                              // stopped, the operation runs on
  shared.leave({ ok: false });
  const c = start(call('c')); await settle();
  assert.equal(c.done, false);
  I.releaseResourceLease(lease); await settle();
  assert.equal(c.done, true);
});

test('a stop while waiting leaves nothing behind', async () => {
  await use(call('a'));
  const ctrl = new AbortController(), b = start(call('b', { signal: ctrl.signal })); await settle();
  ctrl.abort(); await settle();
  assert.equal(b.result.ok, false);
  assert.equal(I.resourceWaiters.length, 0);
  assert.equal([...I.resourceLeases.values()].filter(row => row.group === 'b').length, 0);
});

test('first come, first served, also for the one that used it before', async () => {
  await use(call('a'));
  const order = [], waits = [];     // one after the other: each reads the project file before it stands in the row, and the disk may answer in another order
  for (const group of ['b', 'c', 'd']) { waits.push(start(call(group), async () => { order.push(group); return { ok: true }; })); await settle(); }
  S.release('a');
  await settle();
  waits.push(start(call('a'), async () => { order.push('a'); return { ok: true }; }));
  for (const group of ['b', 'c', 'd', 'a']) { await settle(); S.release(group); }
  await settle();
  assert.deepEqual(order, ['b', 'c', 'd', 'a']);
});

test('five minutes are enough: the model is told who has it and that nothing was done', async t => {
  const limit = S.limits.WAIT_MS; S.limits.WAIT_MS = 600; t.after(() => { S.limits.WAIT_MS = limit; });   // this limit runs on the real clock
  let release; const a = start(call('run_1:build'), () => new Promise(resolve => { release = resolve; }));
  await settle();
  const b = await use(call('run_1:test'), async () => assert.fail('must not run'));
  assert.deepEqual([b.ok, b.code, b.executed, b.retryable], [false, 'resource_busy', false, true]);
  assert.match(b.error, /"unreal" is in use by agent "build"/);
  assert.match(b.hint, /do not need it/);
  const stranger = await use(call('turn:s2:4'));
  assert.match(stranger.error, /another agent or conversation/, 'no internal names across conversations');
  release({ ok: true }); await a.promise;
});

test('two that hold what the other wants do not wait for each other', async () => {
  const unity = { bridge: { serverId: 'unity-mcp', toolName: 'open' } };
  await use(call('a')); await use(call('b', unity));
  const a = start(call('a', unity)); await settle();
  assert.equal(a.done, false);
  const b = start(call('b')); await settle();
  // b stands still as well: it gives up unity instead of both waiting.
  assert.equal(a.done, true);
  assert.equal(b.done, false);
  S.release('a'); await settle();
  assert.equal(b.done, true);
});

test('a call that needs two programs never goes on with only one of them', async () => {
  const file = path.join(proj, '.ruyi', 'workspace.json'); fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ shared: [{ name: 'bench', commands: ['flash'], hold: true }] }));
  const both = 'flash a.bin; UnrealEditor.exe Farm.uproject';
  await use(command('a', 'UnrealEditor.exe Farm.uproject'));
  let end; const b = start(command('b', 'flash b.bin'), () => new Promise(resolve => { end = resolve; })); await settle();
  const c = start(command('c', 'UnrealEditor.exe Farm.uproject')); await settle();
  const events = [], a = start(command('a', both, { onEvent: evt => events.push(evt) }), async () => {
    assert.deepEqual([...I.resourceLeases.values()].filter(row => row.hold && row.group === 'a').map(row => row.resources[0].label).sort(), ['shared:bench', 'shared:unreal/farm']);
    return { ok: true };
  }); await settle();
  assert.deepEqual(events.map(evt => evt.resources), [['shared:bench']], 'only what it really waits for');
  // The program it had goes to somebody who asked for it first. When its turn comes it has to have both again.
  await tick(IDLE_MS + 1000);
  assert.equal(c.done, true); assert.equal(a.done, false);
  end({ ok: true }); await b.promise; S.release('b'); await settle();
  assert.equal(a.done, false, 'c has the editor now');
  S.release('c'); await settle();
  assert.equal(a.done, true); assert.equal(a.result.ok, true);
  fs.rmSync(file);
});

test('one agent alone hears nothing about those before it; a neighbour in the same crew does', async () => {
  await use(call('turn:s1:1')); S.release('turn:s1:1');
  assert.equal((await use(call('turn:s2:1'))).sharedNote, undefined, 'another conversation used it earlier, nobody else is at work');
  S.release('turn:s2:1');
  assert.match((await use(call('turn:s1:2'))).sharedNote, /Another agent used/, 'it had used it itself and may count on what it left open');
  S.release('turn:s1:2');
  assert.equal((await use(call('run_1:a'))).sharedNote, undefined); S.release('run_1:a');
  assert.match((await use(call('run_1:b'))).sharedNote, /Another agent used/);
});

test('a declaration on a node: kept for the whole task, no second turn for its own calls', async () => {
  const lease = await I.acquireResourceLease('a', I.normalizeAgentResources(['shared:unreal'], proj), undefined, null, 0, null, { lifetime: true });
  assert.equal((await use(call('a'))).ok, true);
  assert.equal([...I.resourceLeases.values()].length, 1);
  const b = start(call('b')); await settle(); await tick(TURN_MS * 2);
  assert.equal(b.done, false, 'reserved is reserved');
  I.releaseResourceLease(lease); await settle();
  assert.equal(b.done, true);
});

test('a declared program and one that is only kept: the kept one gives way', async () => {
  const unity = { bridge: { serverId: 'unity-mcp', toolName: 'open' } };
  const lease = await I.acquireResourceLease('a', I.normalizeAgentResources(['shared:unreal'], proj), undefined, null, 0, null, { lifetime: true });
  await use(call('b', unity));
  const b = start(call('b')); await settle();
  assert.equal((await use(call('a', unity))).ok, true, 'b stands still anyway');
  assert.equal(b.done, false);
  I.releaseResourceLease(lease); S.release('a'); await settle();
  assert.equal(b.done, true);
});

test('a waiting agent gives its place in the crew to another one', async () => {
  const pool = I.createWorkflowResourcePool(1), slot = pool.admit();
  await use(call('a'));
  const b = start(call('b', { slot })); await settle();
  assert.equal(pool.available(), 1);
  S.release('a'); await settle();
  assert.equal(b.done, true);
  assert.equal(pool.available(), 0);
  slot.finish();
});

test('a program that keeps running in the background shell counts as in use', async () => {
  let running = true; S.shellBusy = id => id === 'sh1' && running;
  await use(command('a', 'UnrealEditor.exe Farm.uproject', { name: 'shell_start' }), async () => ({ ok: true, shellId: 'sh1', running: true }));
  const b = start(call('b')); await settle();
  await tick(IDLE_MS * 4);
  assert.equal(b.done, false);
  running = false; await tick(10000);
  assert.equal(b.done, true);
});

test('the motion engine: a transfer into Unreal takes the editor of that project, looking up its progress keeps it', async () => {
  // A registered engine with two projects the user has granted to it.
  const home = path.join(root, 'engine'), save = (at, value) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, JSON.stringify(value)); };
  save(path.join(home, 'editor-projects', 'project-hero.json'), { engine: 'ue', project: 'D:\\g\\Farm.uproject', write: true });
  save(path.join(home, 'editor-projects', 'project-web.json'), { engine: 'godot', project: 'D:\\w\\project.godot' });
  save(path.join(process.env.RUYI_TOOLBOX_COMPONENTS_DIR, 'kimodo.json'), { schema: 1, id: 'kimodo', kind: 'mcp', version: '2.1.0', run: { cwd: home, command: process.execPath, args: ['--version'], env: {} } });
  I.invalidateToolboxCache();
  const config = { toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [] };
  const motion = (group, toolName, project) => call(group, { config, name: 'toolbox_kimodo__' + toolName, args: { project }, bridge: { serverId: 'toolbox-kimodo', toolbox: 'kimodo', toolName } });
  const first = await S.enter(motion('a', 'motion_editor_import', 'hero'));
  assert.deepEqual(first.specs.map(row => row.label), ['shared:unreal/farm']); first.leave({ ok: true });
  for (const [tool, project] of [['motion_editor_import', 'web'], ['motion_editor_import', 'unknown'], ['motion_compose', 'hero'], ['kimodo_status']])
    assert.deepEqual((await S.enter(motion('b', tool, project))).specs, [], tool + ' ' + project);
  const same = start(command('b', 'UnrealEditor.exe D:\\g\\Farm.uproject')), elsewhere = start(command('c', 'UnrealEditor.exe D:\\g\\City.uproject')); await settle();
  assert.deepEqual([same.done, elsewhere.done], [false, true]);
  await tick(IDLE_MS - 1000); await use(motion('a', 'kimodo_status')); await tick(IDLE_MS - 1000);
  assert.equal(same.done, false);
  await tick(2000); assert.equal(same.done, true);
});

test('project file: limits are read, never run; a broken one is ignored and mentioned once', async () => {
  const file = path.join(proj, '.ruyi', 'workspace.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let stamp = 0; const write = value => { fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); fs.utimesSync(file, ++stamp, stamp); };
  write({ environment: { keep: 1 }, shared: [
    { name: 'test-db', commands: ['npm run test:e2e'] },
    { name: 'render', commands: ['blender'], copies: 2 },
    { name: 'board', connectors: ['flash-tool'], machine: true },
    { name: 'unreal', copies: 5 },
    { name: 'Bad Name' }, { name: 'x', copies: 0 }, { name: 'y', commands: 'npm' }, null,
  ] });
  assert.deepEqual((await S.readWorkspaceFile(proj)).environment, { keep: 1 }, 'the whole file for whoever needs the rest');
  const told = [], heard = evt => { if (evt.type === 'stderr') told.push(evt.text); };
  const db = await S.enter(command('a', 'npm.cmd run test:e2e -- --grep x', { onEvent: heard }));
  assert.deepEqual(db.specs.map(row => row.label), ['shared:test-db']); db.leave({ ok: true });
  assert.equal(I.resourceLeases.size, 0, 'a command alone is not a stretch');
  assert.deepEqual((await S.enter(command('a', 'npm run test', { onEvent: heard }))).specs, []);
  assert.equal(told.length, 1); assert.match(told[0], /item 5, 6, 7, 8/);
  // copies: two at a time, the third waits
  const ends = [], render = group => start(command(group, 'blender -b a.blend'), () => new Promise(resolve => ends.push(() => resolve({ ok: true }))));
  const rows = ['a', 'b', 'c'].map(render); await settle();
  assert.equal(ends.length, 2);
  ends[0](); await settle();
  assert.equal(ends.length, 3); ends[1](); ends[2](); await Promise.all(rows.map(row => row.promise));
  assert.equal(rows.some(row => row.result.sharedNote), false);
  // The file cannot open a built-in program to more than one.
  assert.equal(I.normalizeAgentResource('shared:unreal', proj).copies, 1);
  assert.equal(I.normalizeAgentResource('shared:render', proj).copies, 2);
  // machine:true reaches another project, everything else does not.
  const board = await S.enter(call('a', { bridge: { serverId: 'flash-tool', toolName: 'flash' } })); board.leave({ ok: true });
  assert.equal(board.specs[0].scope, '~');
  const [kept] = I.normalizeAgentResources(I.remapAgentResources(['shared:test-db'], proj, other).map(name => name.replace('test-db', 'board')), other);
  assert.equal(kept.scope, '~', 'also when the name was moved to a folder of its own before the file was read');
  assert.deepEqual((await S.enter(command('a', 'npm run test:e2e', { cwd: other }))).specs, []);
  // An agent in its own folder follows the project it belongs to.
  assert.deepEqual((await S.enter(command('a', 'npm run test:e2e', { cwd: other, projectRoot: proj }))).specs.map(row => row.scope), [I.normalizeAgentResource('shared:test-db', proj).scope]);
  S.release('a');
  for (const broken of ['{', '[]', '{"shared":{}}', 'x'.repeat(70000), JSON.stringify({ shared: Array.from({ length: 40 }, (_, i) => ({ name: 'n' + i, commands: ['tool' + i] })) })]) {
    write(broken); told.length = 0;
    for (let i = 0; i < 2; i++) (await S.enter(command('a', 'tool39', { onEvent: heard }))).leave({ ok: true });
    assert.equal(told.length, 1, broken.slice(0, 20));
    assert.ok(!told[0].includes('xxx'), 'where it is broken, not what is in it');
  }
  fs.rmSync(file); assert.equal(await S.readWorkspaceFile(proj), null);
});

test('a failure that another command caused: say so once and take turns from then on', async () => {
  const port = { ok: false, code: 1, stderr: 'Error: listen EADDRINUSE: address already in use :::4173' };
  // Alone: nothing is said and nothing is learned.
  assert.equal((await use(command('a', 'npm run preview'), async () => port)).sharedNote, undefined);
  assert.deepEqual((await S.enter(command('a', 'npm run preview'))).specs, []);
  let end; const running = start(command('b', 'node e2e/run.js --all'), () => new Promise(resolve => { end = resolve; })); await settle();
  assert.equal((await use(command('a', 'npm run preview', { cwd: other }), async () => port)).sharedNote, undefined, 'a command of another project has nothing to do with it');
  const hit = await use(command('a', 'npm run preview'), async () => ({ ...port }));
  assert.match(hit.sharedNote, /port was already in use/); assert.match(hit.sharedNote, /one after the other/);
  // The one that was running learns it for its next run; the failed one waits now.
  const again = start(command('a', 'npm run preview')); await settle();
  assert.equal(again.done, false, 'waits for the command that was running when it failed');
  end({ ok: true }); await running.promise; await settle(); await tick(6000);
  assert.equal(again.done, true); assert.equal(again.result.sharedNote, undefined);
  assert.deepEqual((await S.enter(command('c', 'npm run lint'))).specs, [], 'other commands run as before');
  assert.deepEqual((await S.enter(command('c', 'npm run preview', { cwd: other }))).specs, [], 'and so does another project');
  // Two of the others do not wait for each other.
  const ends = [], pair = ['b', 'c'].map(group => start(command(group, 'node e2e/run.js --all'), () => new Promise(resolve => ends.push(resolve)))); await settle();
  assert.equal(ends.length, 2); for (const done of ends) done({ ok: true }); await Promise.all(pair.map(row => row.promise));
  // Both in one command: the stricter of the two counts.
  const joined = await S.enter(command('c', 'node e2e/run.js --all; npm run preview'));
  assert.deepEqual(joined.specs.map(row => row.mode), ['write']); joined.leave({ ok: true });
  // Alone and still in use: it was something else, so nobody is made to wait for it any more.
  clock.at += 1000;
  assert.equal((await use(command('a', 'npm run preview'), async () => port)).sharedNote, undefined);
  assert.deepEqual((await S.enter(command('a', 'npm run preview'))).specs, []);
});

test('a failure while only a server of another agent runs: say it, but do not wait for a server that never ends', async () => {
  S.shellBusy = id => id === 'dev';
  await use(command('b', 'npm run dev', { name: 'shell_start' }), async () => ({ ok: true, shellId: 'dev', running: true }));
  const text = 'node server.js --port 5000', hit = await use(command('a', text), async () => ({ ok: false, code: 1, stderr: 'Port 5000 is already in use' }));
  assert.match(hit.sharedNote, /still runs in the background/);
  assert.deepEqual((await S.enter(command('a', text))).specs, []);
  // The own server that failed is found when its output is read.
  await use(command('c', 'npm run start-api', { name: 'shell_start' }), async () => ({ ok: true, shellId: 'mine', running: true }));
  const poll = await S.enter({ group: 'c', name: 'shell_poll', args: { shellId: 'mine' }, bridge: null, cwd: proj });
  assert.match(poll.leave({ ok: true, running: false, exitCode: 1, output: 'EADDRINUSE :::5000' }).sharedNote, /port was already in use/);
});

test('ordinary failures and errors that only look alike are not explained away', async () => {
  let end; const other = start(command('b', 'npm test'), () => new Promise(resolve => { end = resolve; })); await settle();
  for (const result of [{ ok: false, code: 1, stderr: 'AssertionError: expected 1 to be 2' }, { ok: true, code: 0, stdout: 'handles EADDRINUSE' }, { ok: false, stderr: 'port 80 not reachable' }])
    assert.equal((await use(command('a', 'npm run build'), async () => result)).sharedNote, undefined);
  end({ ok: true }); await other.promise;
});

test('hooks for agents with their own folder: called when it is their turn, a refusal ends the call', async () => {
  const seen = []; let answer = null;
  const beforeHold = async info => { seen.push([info.name, I.resourceLeases.size]); return answer; };
  const own = more => call('a', { cwd: other, projectRoot: proj, beforeHold, ...more });
  await use(own()); answer = { ok: true, note: 'Your changes are in the project now.' };
  assert.equal((await use(own())).sharedNote, answer.note, 'what was merged is told with the result');
  assert.deepEqual(seen, [['unreal', 1], ['unreal', 1]], 'before every call, and nobody else can come in meanwhile'); answer = null;
  await use(own({ name: 'powershell_run', bridge: null, args: { command: 'UnrealEditor-Cmd Farm.uproject -run=Cook' } }));
  assert.equal(seen.length, 2, 'a command runs in the agent\'s own folder');
  S.release('a'); answer = { ok: false, code: 'merge_conflict', executed: false, error: 'resolve first' };
  const refused = await use(own(), async () => assert.fail('must not run'));
  assert.deepEqual(refused, answer);
  assert.equal(I.resourceLeases.size, 0, 'refused: nobody is kept waiting');
  assert.equal((await use(own({ beforeHold: async () => { throw new Error('busy project'); } }), async () => assert.fail('must not run'))).error, 'busy project');
  assert.equal(I.resourceLeases.size, 0);
  // The folder a connector works on is the project, never the copy.
  const folder = projectRoot => I.inferToolResources('tickets__add', {}, { serverId: 'tickets', toolName: 'add' }, other, 'edit', {}, projectRoot).map(row => row.target);
  assert.deepEqual(folder(), [other]); assert.deepEqual(folder(proj), [proj]);
  // Reserved for the whole task: the hook is asked all the same.
  seen.length = 0; answer = null; groups.push('n');
  const lease = await I.acquireResourceLease('n', I.normalizeAgentResources(['shared:unreal'], proj), undefined, null, 0, null, { lifetime: true });
  await use({ ...own(), group: 'n' }); I.releaseResourceLease(lease);
  assert.equal(seen.length, 1);
  // A program's own connector may have a command tool: it is still that program.
  const consoleTool = await S.enter(call('a', { name: 'unreal-mcp__run_command', args: { command: 'stat fps' }, bridge: { serverId: 'unreal-mcp', toolName: 'run_command' } }));
  assert.deepEqual(consoleTool.specs.map(row => row.label), ['shared:unreal']); consoleTool.leave({ ok: true });
});

test('the permission is looked at again after a wait', async () => {
  await use(call('a'));
  let asked = 0; const b = start(call('b', { recheck: async () => { asked++; throw new Error('mode changed'); } }), async () => assert.fail('must not run')); await settle();
  S.release('a'); await settle();
  assert.equal(asked, 1); assert.equal(b.result.error, 'mode changed');
  assert.equal(I.resourceLeases.size, 0);
});
