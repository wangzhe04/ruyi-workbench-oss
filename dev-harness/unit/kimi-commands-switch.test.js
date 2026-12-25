'use strict';
// "Allow running commands" and Kimi Code. Until 3.3 Ruyi ran Kimi's commands without looking at the switch.
//   - Kimi 2.11.0 and later loses the tool itself, through an environment variable. That variable replaces the user's own list of
//     disabled tools, so the user's list is carried along, and when it cannot be read for certain the variable is not set at all;
//   - every version is refused at the terminal step (automatic modes, helper agents) and at the permission step (nobody is asked);
//   - searching goes on, and questions and plans go their usual way.
// The same with the real program: dev-harness/kimi-acp-live-probe.js --case=commandsOn,commandsOffAuto,commandsOffBypass,commandsOffAsk
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-kimi-switch-')), home = path.join(root, 'home'), data = path.join(home, '.ruyi-workbench'), kimi = path.join(root, 'kimi'), work = path.join(root, 'work');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data), { KIMI_CODE_HOME: kimi });
delete process.env.KIMI_CODE_TOOLS_DISABLED;
for (const dir of [data, kimi, work]) fs.mkdirSync(dir, { recursive: true });
const app = require('../lib/server-internals').loadServerInternals(['applyConfigPatch', 'readConfig', 'tomlToolsDisabled', '_parseTomlMcpServers', 'kimiToolsOffEnv', 'refuseKimiPermission', 'answerKimiPermission', 'followKimiTurn', 'cliBehindThread', 'createSession', 'saveSession', 'updateSessionMeta', 'handleKimiAcpTerminalCreate', 'cleanupKimiAcpTerminals', 'accPolicyHiddenToolNames', 'renderCliEnvBrief', 'pendingPermissions', 'DataBackupHooks', 'isSensitiveDataPath'], { withEval: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a program that is still ending */ } });

const toml = text => fs.writeFileSync(path.join(kimi, 'config.toml'), text);
const off = { allowCommandTools: false, allowDesktopTools: true }, on = { allowCommandTools: true, allowDesktopTools: true };
const acc = name => 'mcp__ai-computer-control__' + name;

test('the list of tools that the user disabled is found in every way to write it, or not claimed to be known', () => {
  for (const [text, list] of [
    ['', []], ['[tools]\nenabled = ["Read"]', []], ['[tools]\ndisabled = []', []],
    ['default_model = "a"\n[tools]\ndisabled = ["Agent", \'mcp__x__*\'] # mine\n[other]\ndisabled = ["no"]', ['Agent', 'mcp__x__*']],
    ['[tools]\ndisabled = [\n  "Agent", # one\n  "AgentSwarm",\n]\n', ['Agent', 'AgentSwarm']],
    ['tools = { disabled = ["Agent"] }', ['Agent']], ['tools.disabled = ["Agent"]', ['Agent']], ['[ "tools" ]\r\n"disabled" = ["Agent"]\r\n', ['Agent']],
    ['[mcp.tools]\ndisabled = ["no"]\n[[tools_x]]\ndisabled = ["no"]', []],
    ['[tools]\ndisabled = ["mcp__x__{a,b}"]', ['mcp__x__{a,b}']],
    // Text over several lines, a head that is not understood, an escape that is not: all beyond this reader, so nothing is claimed.
    ["[[hooks]]\ncommand = '''\nsteps = [\n'''\n[tools]\ndisabled = [\"Agent\"]", null], ['[tools]\ndisabled = ["Agent"]\n[x]\ny = """\n[tools]\ndisabled = []\n"""', null],
    ['[tools]\ndisabled = ["Agent"]\n[models."a=b"]\ndisabled = []', null], ['[tools]\ndisabled = ["\\U00000041gent"]', null], ['[tools]\ndisabled = ["Agent"', null],
    ['[tools]\ndisabled = "Agent"', null], ['[tools]\ndisabled = [1]', null], ['[tools]\ndisabled = ["""a"""]', null], ['tools = 3', null],
  ]) assert.deepEqual(app.tomlToolsDisabled(text), list, text);
});

test('the connectors of Codex are read as before', () => {
  const [a, b, c] = app._parseTomlMcpServers('x = 1\n[mcp_servers.a]\ncommand = "node"\nargs = [\n "-e",\n "0"\n]\nenv.K = "v"\n[mcp_servers.a.env]\nL = 1\n[mcp_servers.a.tools.deep]\ncommand = "no"\n[mcp_servers]\ncommand = "no"\n[mcp_servers."b c"]\nurl = "http://x"\n[[mcp_servers.z]]\ncommand = "no"\n[mcp_servers.empty]\n');
  assert.deepEqual([a.command, a.args, a.env], ['node', ['-e', '0'], { K: 'v', L: '1' }]);
  assert.deepEqual([b.id, b.type, b.url], ['b c', 'http', 'http://x']);
  assert.equal(c.id, 'empty'); assert.ok(c.unsupported);
});

test('the variable names what is switched off, and never gives back a tool that the user disabled', async () => {
  const names = async (config, session, env = {}) => ((await app.kimiToolsOffEnv(config, session, env)).KIMI_CODE_TOOLS_DISABLED || '').split(',').filter(Boolean);
  fs.rmSync(path.join(kimi, 'config.toml'), { force: true });
  assert.deepEqual(await names(on, {}), [], 'nothing is off: the variable stays unset');
  const commands = ['Bash', ...app.accPolicyHiddenToolNames(off).map(acc)];
  assert.ok(commands.includes(acc('run_command')) && commands.includes(acc('batch_actions')) && !commands.includes(acc('screenshot')));
  assert.deepEqual(await names(off, {}), commands);
  toml('[tools]\ndisabled = ["Agent", "Bash"]\n');
  assert.deepEqual(await names(off, {}), ['Agent', 'Bash', ...commands.slice(1)], 'the user\'s own list comes along');
  assert.deepEqual(await names(off, {}, { KIMI_CODE_TOOLS_DISABLED: ' Skill , Agent' }), ['Skill', 'Agent', ...commands], 'the variable that is there counts before the file, as in Kimi');
  assert.ok((await names(on, { desktopTools: false })).includes(acc('screenshot')), 'the desktop switch of the thread');
  for (const [text, why] of [['"Agent"', 'not readable for certain'], ['["mcp__x__{a,b}"]', 'Kimi would split it at the comma']]) {
    toml('[tools]\ndisabled = ' + text + '\n');
    assert.deepEqual(await names(off, {}), [], why + ': the user\'s list stays in force, and the refusal of Ruyi does the rest');
  }
  fs.rmSync(path.join(kimi, 'config.toml')); fs.mkdirSync(path.join(kimi, 'config.toml'));
  assert.deepEqual(await names(off, {}), [], 'there, but not readable');
  fs.rmdirSync(path.join(kimi, 'config.toml'));
});

const context = (config, session = {}) => {
  const events = [];
  return { events, config: { defaultWorkspace: work, permissionMode: 'auto', ...config }, session: { id: 'kimi_switch', cwd: work, turnSeq: 1, ...session }, onEvent: event => events.push(event),
    reg: { nativeSessionId: 's', kimiAcpTerminals: new Map() }, state: { toolMap: new Map() }, workingDir: work };
};
// The shape of Kimi's Bash: a program with -c and the text. node stands in for the shell (-e), so -c is a file of ours that runs the text.
const runner = path.join(root, 'sh.cjs'); fs.writeFileSync(runner, 'eval(process.argv[2])');
const node = process.execPath, terminal = { sessionId: 's', command: node, args: [runner, "require('fs').writeFileSync('ran.txt', '1')"], cwd: work }, bash = { ...terminal, args: ['-c', 'echo 1 > ran.txt'] };
const live = config => app.applyConfigPatch(config);
const ran = () => { const file = path.join(work, 'ran.txt'), there = fs.existsSync(file); fs.rmSync(file, { force: true }); return there; };

test('no command runs in any mode, the reason is said, and the thread says it once', async () => {
  await live({ allowCommandTools: false });
  for (const permissionMode of ['auto', 'bypass', 'acceptEdits', 'default', 'plan']) {
    const at = context({ ...off, permissionMode });
    for (let i = 0; i < 2; i++) await assert.rejects(app.handleKimiAcpTerminalCreate(bash, at), /允许执行命令/);
    assert.deepEqual(at.events, [{ type: 'commands_off', agentCliType: 'kimi' }], permissionMode);
    assert.equal(at.reg.kimiAcpTerminals.size, 0);
  }
  await assert.rejects(app.handleKimiAcpTerminalCreate(terminal, context({ ...off, locale: 'en-US' })), /Allow running commands/);
  assert.equal(ran(), false);
  // Kimi starts git by itself for a helper that explores: not run either, but nobody asked for a command, so the thread does not say so.
  const own = context(off); await assert.rejects(app.handleKimiAcpTerminalCreate({ ...terminal, command: 'git', args: ['-C', work, 'rev-parse'] }, own), /允许执行命令/); assert.deepEqual(own.events, []);
  await live({ allowCommandTools: true });
  const at = context(on), { terminalId } = await app.handleKimiAcpTerminalCreate(terminal, at);
  await at.reg.kimiAcpTerminals.get(terminalId).waitPromise; await app.cleanupKimiAcpTerminals(at.reg);
  assert.equal(ran(), true, 'the same command runs with the switch on');
});

test('the switch counts at once: in the middle of a turn, in both directions, and while a question is open', async () => {
  await live({ allowCommandTools: false });
  await assert.rejects(app.handleKimiAcpTerminalCreate(terminal, context(on)), /允许执行命令/); assert.equal(ran(), false);
  await live({ allowCommandTools: true });
  const at = context(off), { terminalId } = await app.handleKimiAcpTerminalCreate(terminal, at);
  await at.reg.kimiAcpTerminals.get(terminalId).waitPromise; await app.cleanupKimiAcpTerminals(at.reg); assert.equal(ran(), true);
  const asked = context({ ...on, permissionMode: 'default' });
  asked.onEvent = event => { asked.events.push(event); if (event.type === 'permission_request') void live({ allowCommandTools: false }).then(() => { const row = app.pendingPermissions.get(event.requestId); clearTimeout(row.timer); app.pendingPermissions.delete(event.requestId); row.resolve({ behavior: 'allow', scope: 'once' }); }); };
  await assert.rejects(app.handleKimiAcpTerminalCreate(terminal, asked), /允许执行命令/, 'answered with yes, but switched off meanwhile');
  assert.ok(asked.events.some(event => event.type === 'permission_request')); assert.equal(ran(), false);
});

// The real check of a search, in the layout after installing: the thread works in the home folder, and Ruyi's data lies in it.
const rg = path.resolve(__dirname, '../../ruyi-workbench/app/vendor-bin/rg.exe'), needsRg = { skip: process.platform === 'win32' && fs.existsSync(rg) ? false : 'the packed rg runs on Windows' };
test('Glob and Grep of Kimi go on, also in the home folder, and leave out the data of Ruyi', needsRg, async () => {
  await live({ allowCommandTools: false });
  const project = path.join(home, 'project');
  for (const [file, text] of [['project/a.txt', 'needle'], ['b.txt', 'needle'], ['.ruyi-workbench/sessions/s.json', 'needle'], ['.ruyi-workbench/x.txt', 'needle'], ['.ruyi-work-data-rehearsal-1/x.txt', 'needle'], ['.ruyi-workbench-components/voice/x.txt', 'needle'], ['.ruyi-workbench/.work-data/x.txt', 'needle'], ['former data/sessions/x.txt', 'needle'], ['former data/config.json', 'needle'], ['former data-components/x.txt', 'needle'], ['former data-components-old-1/x.txt', 'needle'], ['other/.ruyi-workbench/x.txt', 'needle']]) {
    fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true }); fs.writeFileSync(path.join(home, file), text);
  }
  // What 13bp says after the data were moved and the old folder was kept.
  Object.assign(app.DataBackupHooks, { guardRoots: () => [path.join(home, 'former data')], guardFolders: () => [path.join(home, 'former data-components-old-1')] });
  const skip = ['.git', '.svn', '.hg', '.bzr', '.jj', '.sl'].flatMap(dir => ['--glob', '!' + dir]);
  const grep = (dir, ...globs) => ['--hidden', '--max-columns', '500', '--null', ...skip, '-l', ...globs, '--', 'needle', dir], glob = ['--files', '--hidden', '--sortr=modified', ...skip, '--glob', '**/*.txt', '.'];
  const search = async (cwd, args) => {
    const at = context({ ...off, defaultWorkspace: home }, { cwd }), { terminalId } = await app.handleKimiAcpTerminalCreate({ sessionId: 's', command: rg, args, cwd }, at), opened = at.reg.kimiAcpTerminals.get(terminalId);
    await opened.waitPromise; await app.cleanupKimiAcpTerminals(at.reg); assert.deepEqual(at.events, []);
    for (const file of opened.output.split(/[\0\n]+/).filter(Boolean)) assert.equal(app.isSensitiveDataPath(path.resolve(cwd, file)), false, 'private for the file tools: ' + file);
    return opened.output.split(/[\0\n]+/).filter(Boolean).map(file => path.relative(home, path.resolve(cwd, file)).replaceAll('\\', '/')).sort();
  };
  const all = ['b.txt', 'other/.ruyi-workbench/x.txt', 'project/a.txt'];
  assert.deepEqual(await search(home, grep(home)), all); assert.deepEqual(await search(home, glob), all);
  assert.deepEqual(await search(home, grep(project)), ['project/a.txt']); assert.deepEqual(await search(project, grep(home)), all, 'a folder above the one of the thread');
  // In the modes that ask, so wide a search asks, as before; a search in a project does not.
  for (const [dir, asks] of [[home, 1], [project, 0]]) {
    const at = context({ ...off, defaultWorkspace: home, permissionMode: 'default' }, { cwd: home });
    at.onEvent = event => { at.events.push(event); if (event.type === 'permission_request') setImmediate(() => { const row = app.pendingPermissions.get(event.requestId); clearTimeout(row.timer); app.pendingPermissions.delete(event.requestId); row.resolve({ behavior: 'allow', scope: 'once' }); }); };
    const { terminalId } = await app.handleKimiAcpTerminalCreate({ sessionId: 's', command: rg, args: grep(dir), cwd: home }, at); await at.reg.kimiAcpTerminals.get(terminalId).waitPromise; await app.cleanupKimiAcpTerminals(at.reg);
    assert.equal(at.events.filter(event => event.type === 'permission_request').length, asks, dir); assert.ok(!at.events.some(event => event.type === 'commands_off'));
  }
  // What cannot be checked is not run, says why, and does not pretend that a command was asked for.
  for (const [args, why] of [[grep(data), /search/], [grep(path.join(data, '.work-data')), /search/], [grep(data + '-components'), /search/], [grep(path.join(home, 'former data')), /search/], [['--pre', 'x', ...grep(project)], /search/]]) {
    const at = context({ ...off, defaultWorkspace: home }, { cwd: home }); await assert.rejects(app.handleKimiAcpTerminalCreate({ sessionId: 's', command: rg, args, cwd: home }, at), why);
    assert.deepEqual(at.events.map(event => event.type), ['stderr']);
  }
});

const options = [{ optionId: 'approve_once', kind: 'allow_once' }, { optionId: 'approve_always', kind: 'allow_always' }, { optionId: 'reject', kind: 'reject_once' }];
const ask = (title, more = {}) => ({ sessionId: 's', options, toolCall: { toolCallId: 'c1', title, ...more } });

test('nobody is asked about a command that is off anyway', async () => {
  await live({ allowCommandTools: false });
  const refused = { outcome: { outcome: 'selected', optionId: 'reject' } };
  const at = context({ ...off, permissionMode: 'default' });
  at.state.toolMap.set('c1', { nativeName: 'Bash', kind: 'execute', input: { command: 'dir' } });
  assert.deepEqual(await app.refuseKimiPermission(ask('Bash'), at), refused);
  assert.match(at.reg.kimiRefused.get('c1'), /允许执行命令/, 'the tool card shows the reason, not only "rejected"');
  assert.equal(at.events.length, 1);
  assert.deepEqual(await app.refuseKimiPermission(ask('Running: dir', { toolCallId: 'c2', kind: 'execute' }), at), refused, 'a command under another title');
  assert.deepEqual(await app.refuseKimiPermission({ ...ask('Bash', { toolCallId: 'c3' }), options: [] }, at), { outcome: { outcome: 'cancelled' } });
  assert.equal(at.events.length, 1);
  assert.deepEqual(await app.refuseKimiPermission(ask(acc('run_command'), { toolCallId: 'c4' }), at), refused, 'the command tools of the component');
  assert.deepEqual(await app.refuseKimiPermission(ask(acc('screenshot'), { toolCallId: 'c5' }), context(on, { desktopTools: false })), refused, 'the desktop switch of the thread');
  for (const [what, params, config] of [
    ['the switch is on', ask('Bash'), on], ['writing a file', ask('Write', { toolCallId: 'c6', kind: 'edit' }), off], ['a desktop tool, only commands are off', ask(acc('screenshot'), { toolCallId: 'c7' }), off],
    ['a tool of another service with the same name', ask('mcp__other__run_command', { toolCallId: 'c8' }), off],
    ['a question', ask('AskUserQuestion', { toolCallId: 'c9' }), off], ['a plan', { ...ask('ExitPlanMode', { toolCallId: 'c10' }), options: [{ optionId: 'plan_approve', kind: 'allow_once' }] }, off],
  ]) { await live({ allowCommandTools: config.allowCommandTools }); assert.equal(await app.refuseKimiPermission(params, context(config)), null, what); }
});

test('a mode that Kimi did not take is not forgotten when a switch changes afterwards: it is sent again', async () => {
  await live({ allowCommandTools: true, allowDesktopTools: true });
  const session = await app.createSession({ title: 'k', cwd: work }), config = { ...await app.readConfig(), permissionMode: 'auto' }, sent = [], told = [];
  session.permissionMode = 'auto'; await app.saveSession(session); config.permissionModeBasis = { own: 'auto', global: config.permissionMode };
  let deaf = true; const reg = { permissionModeAtSpawn: 'auto', permissionMode: 'default' };
  const stop = app.followKimiTurn(reg, { config, session, onEvent: event => told.push(event.state), setMode: async mode => { sent.push(mode); if (deaf) throw new Error('no'); } });
  const until = async (test, what) => { for (let i = 0; i < 400 && !test(); i++) await new Promise(done => setTimeout(done, 10)); assert.ok(test(), what); };
  try {
    await app.updateSessionMeta(session.id, { permissionMode: 'default' }); await until(() => told.length === 1, 'the thread says that it was not taken');
    await live({ allowCommandTools: false }); await until(() => sent.length === 2, 'sent again with the next change');
    await until(() => told.length === 2); assert.equal(app.cliBehindThread(reg), true, 'still known to go on in the old mode');
    deaf = false; await live({ allowDesktopTools: false }); await until(() => sent.length === 3); await until(() => !app.cliBehindThread(reg), 'taken'); assert.equal(reg.permissionModeTaken, 'default');
    await live({ allowDesktopTools: true }); await new Promise(done => setTimeout(done, 200)); assert.deepEqual(sent, ['default', 'default', 'default'], 'once taken, not sent again');
  } finally { stop(); await live({ allowCommandTools: true }); }
});

test('a question that was already open: "allow" after a switch went off, or after the thread was set to plan, lets nothing run', async () => {
  const answer = async (title, change, { mode = 'default', session = {}, open = app.answerKimiPermission, params = ask(title) } = {}) => {
    await live({ allowCommandTools: true, allowDesktopTools: true });
    const at = context({ ...on, permissionMode: mode }, session);
    at.onEvent = event => { at.events.push(event); if (event.type === 'permission_request') void Promise.resolve(change(at)).then(() => { const row = app.pendingPermissions.get(event.requestId); clearTimeout(row.timer); app.pendingPermissions.delete(event.requestId); row.resolve({ behavior: 'allow', scope: 'once' }); }); };
    const result = await open(params, at).catch(error => error); assert.equal(at.events.filter(event => event.type === 'permission_request').length, 1, title); return result;
  };
  const refused = { outcome: { outcome: 'selected', optionId: 'reject' } }, allowed = { outcome: { outcome: 'selected', optionId: 'approve_once' } }, toPlan = at => { at.config.permissionMode = 'plan'; };
  assert.deepEqual(await answer(acc('screenshot'), () => {}), allowed);
  assert.deepEqual(await answer(acc('screenshot'), () => live({ allowDesktopTools: false })), refused);
  let last; assert.deepEqual(await answer('mcp__mail__send', at => { last = at; toPlan(at); }), refused); assert.deepEqual(last.reg.kimiAcpApprovals, [], 'nothing is kept for later');
  assert.deepEqual(await answer('mcp__mail__send', () => {}, { mode: 'plan' }), allowed, 'asked in plan mode: the answer was meant for it');
  assert.match(String(await answer('Bash', toPlan, { open: app.handleKimiAcpTerminalCreate, params: terminal })), /plan/); assert.equal(ran(), false);
  await live({ allowCommandTools: true, allowDesktopTools: true });
});

test('Kimi is told before it tries', () => {
  for (const [locale, off, on] of [['zh-CN', /不能用 Bash/, /Bash 命令由如意代为执行/], ['en-US', /Bash cannot be used/, /Ruyi executes your Bash commands/]]) {
    const facts = { engine: 'kimi', locale, version: '3.3.0', launchMode: '', mcp: false, permissionMode: 'default' };
    const with_ = app.renderCliEnvBrief({ ...facts, commandsOff: false }), without = app.renderCliEnvBrief({ ...facts, commandsOff: true });
    assert.match(with_, on); assert.doesNotMatch(with_, off); assert.match(without, off); assert.doesNotMatch(without, on);
  }
});
