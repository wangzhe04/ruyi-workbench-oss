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
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-kimi-switch-')), home = path.join(root, 'home'), data = path.join(root, 'data'), kimi = path.join(root, 'kimi'), work = path.join(root, 'work');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data), { KIMI_CODE_HOME: kimi });
delete process.env.KIMI_CODE_TOOLS_DISABLED;
for (const dir of [data, kimi, work]) fs.mkdirSync(dir, { recursive: true });
const app = require('../lib/server-internals').loadServerInternals(['applyConfigPatch', 'readConfig', 'tomlToolsDisabled', '_parseTomlMcpServers', 'kimiToolsOffEnv', 'refuseKimiPermission', 'handleKimiAcpTerminalCreate', 'cleanupKimiAcpTerminals', 'accPolicyHiddenToolNames', 'renderCliEnvBrief'], { withEval: true });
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
  toml('[tools]\ndisabled = "Agent"\n');
  assert.deepEqual(await names(off, {}), [], 'not readable for certain: the user\'s list stays in force, and the refusal of Ruyi does the rest');
  fs.rmSync(path.join(kimi, 'config.toml')); fs.mkdirSync(path.join(kimi, 'config.toml'));
  assert.deepEqual(await names(off, {}), [], 'there, but not readable');
  fs.rmdirSync(path.join(kimi, 'config.toml'));
});

const context = (config, session = {}) => {
  const events = [];
  return { events, config: { defaultWorkspace: work, permissionMode: 'auto', ...config }, session: { id: 'kimi_switch', cwd: work, turnSeq: 1, ...session }, onEvent: event => events.push(event),
    reg: { nativeSessionId: 's', kimiAcpTerminals: new Map() }, state: { toolMap: new Map() }, workingDir: work };
};
const node = process.execPath, terminal = { sessionId: 's', command: node, args: ['-e', "require('fs').writeFileSync('ran.txt', '1')"], cwd: work };
const ran = () => { const file = path.join(work, 'ran.txt'), there = fs.existsSync(file); fs.rmSync(file, { force: true }); return there; };

test('no command runs in any mode, the reason is said, and the thread says it once', async () => {
  await app.applyConfigPatch({ allowCommandTools: true });
  for (const permissionMode of ['auto', 'bypass', 'acceptEdits', 'default', 'plan']) {
    const at = context({ ...off, permissionMode });
    for (let i = 0; i < 2; i++) await assert.rejects(app.handleKimiAcpTerminalCreate(terminal, at), /允许执行命令/);
    assert.deepEqual(at.events, [{ type: 'commands_off', agentCliType: 'kimi' }], permissionMode);
    assert.equal(at.reg.kimiAcpTerminals.size, 0);
  }
  await assert.rejects(app.handleKimiAcpTerminalCreate(terminal, context({ ...off, locale: 'en-US' })), /Allow running commands/);
  assert.equal(ran(), false);
  const at = context(on), { terminalId } = await app.handleKimiAcpTerminalCreate(terminal, at);
  await at.reg.kimiAcpTerminals.get(terminalId).waitPromise; await app.cleanupKimiAcpTerminals(at.reg);
  assert.equal(ran(), true, 'the same command runs with the switch on');
});

test('the switch counts at once, also in the middle of a turn', async () => {
  const at = context(on);
  await app.applyConfigPatch({ allowCommandTools: false });
  try { await assert.rejects(app.handleKimiAcpTerminalCreate(terminal, at), /允许执行命令/); assert.equal(ran(), false); }
  finally { await app.applyConfigPatch({ allowCommandTools: true }); }
});

test('Glob and Grep of Kimi go on: a search only reads', async () => {
  const at = context(off), before = app.__eval('classifyKimiAcpReadonlySearch');
  app.__eval('globalThis').__search = async () => ({ ok: true, command: node, args: ['-e', "console.log('hit')"], cwd: work });
  app.__eval('classifyKimiAcpReadonlySearch = globalThis.__search');
  try {
    const { terminalId } = await app.handleKimiAcpTerminalCreate(terminal, at), opened = at.reg.kimiAcpTerminals.get(terminalId);
    await opened.waitPromise;
    assert.match(opened.output, /hit/); assert.deepEqual(at.events, []);
  } finally { globalThis.__search = before; app.__eval('classifyKimiAcpReadonlySearch = globalThis.__search'); delete globalThis.__search; }
});

const options = [{ optionId: 'approve_once', kind: 'allow_once' }, { optionId: 'approve_always', kind: 'allow_always' }, { optionId: 'reject', kind: 'reject_once' }];
const ask = (title, more = {}) => ({ sessionId: 's', options, toolCall: { toolCallId: 'c1', title, ...more } });

test('nobody is asked about a command that is off anyway', async () => {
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
  ]) assert.equal(await app.refuseKimiPermission(params, context(config)), null, what);
});

test('Kimi is told before it tries', () => {
  for (const [locale, off, on] of [['zh-CN', /不能用 Bash/, /Bash 命令由如意代为执行/], ['en-US', /Bash cannot be used/, /Ruyi executes your Bash commands/]]) {
    const facts = { engine: 'kimi', locale, version: '3.3.0', launchMode: '', mcp: false, permissionMode: 'default' };
    const with_ = app.renderCliEnvBrief({ ...facts, commandsOff: false }), without = app.renderCliEnvBrief({ ...facts, commandsOff: true });
    assert.match(with_, on); assert.doesNotMatch(with_, off); assert.match(without, off); assert.doesNotMatch(without, on);
  }
});
