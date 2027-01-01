'use strict';
// Before Claude Code changes a file it asks Ruyi, as long as the thread has something read only (05a claudeWriteCheck, 03 cliHeldWrite).
// With a program that plays it: claude-read-only.e2e.js. With the real one: claude-read-only-live.e2e.js.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-write-check-'))), make = (...names) => { const at = path.join(root, ...names); fs.mkdirSync(at, { recursive: true }); return at; };
const data = make('data'), windows = { skip: process.platform !== 'win32' };
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(make('home'), data));
const S = loadServerInternals(['SecondFolder', 'followClaudeRights', 'cliWriteCheck', 'claudeHelperRights', 'flushWorkbenchLogs', 'AwakeTime']), F = S.SecondFolder;
after(async () => { await S.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true }); });
// Letters are for the whole computer: another test may take one at the same moment.
const drive = at => [...'QRSTUVWXY'].find(letter => { try { cp.execFileSync('subst', [letter + ':', at], { stdio: 'ignore' }); return true; } catch { return false; } });
make('data', 'logs');
const settle = () => new Promise(resolve => setImmediate(resolve));

// A program that takes every request and keeps what it was told.
function program(check, began = { mode: 'bypassPermissions', off: [] }, takes = true) {
  const sent = [], logged = [], subscribers = []; let now = began, n = 0;
  const host = { events: { subscribe: f => { subscribers.push(f); return () => {}; } }, log: row => logged.push(row), id: () => 'ctl' + ++n, since: S.AwakeTime.since };
  const live = S.followClaudeRights(host, { began, wanted: async () => now, onMissed: () => {}, check,
    write: message => { sent.push(message); if (message.type === 'control_request') setImmediate(() => live.hear({ type: 'control_response', response: { subtype: takes ? 'success' : 'error', request_id: message.request_id } })); return true; } });
  return { live, sent, logged, kinds: () => sent.map(m => m.request?.subtype || m.type), becomes: async next => { now = next; for (const f of subscribers) f('session.second_folder'); for (let i = 0; i < 8; i++) await settle(); },
    asks: async (input, id = 'ask' + ++n) => { assert.equal(live.hear({ type: 'control_request', request_id: id, request: { subtype: 'hook_callback', callback_id: sent[0].request.hooks.PreToolUse[0].hookCallbackIds[0], input } }), true);
      for (let i = 0; i < 400 && !sent.some(m => m.response?.request_id === id); i++) await new Promise(resolve => setTimeout(resolve, 5)); return sent.find(m => m.response?.request_id === id)?.response; } };
}
const plain = judge => ({ tools: 'Write', names: ['Edit', 'Write'], env: { CLAUDE_CODE_SIMPLE: '0' }, failed: 'could not be checked', judge });

test('a thread without anything read only: nothing is registered, nothing is asked, nothing is said at the end', async () => {
  const at = program(plain(async () => 'no')); await settle(); let shut = 0; at.live.hear({ type: 'system', subtype: 'task_started', task_type: 'local_agent', task_id: 'a' }); at.live.hear({ type: 'result' }); at.live.end(() => shut++); assert.deepEqual([at.sent, shut], [[], 1], 'its input ends at once, as ever'); at.live.close();
});

test('it is registered first and once; when something becomes read only in mid turn, then', async () => {
  const began = program(plain(async () => ''), { mode: 'x', off: ['Edit(//c/a/**)'], hold: true });
  assert.deepEqual(began.kinds(), ['initialize', 'apply_flag_settings'], 'before anything else can be written'); assert.deepEqual(began.sent[1].request.settings, { permissions: { deny: ['Edit(//c/a/**)'] }, env: { CLAUDE_CODE_SIMPLE: '0' } }, 'no settings file can take the question away');
  const [hook] = began.sent[0].request.hooks.PreToolUse; assert.equal(hook.matcher, 'Write'); assert.ok(hook.timeout >= 30 && hook.timeout <= 120);
  await began.becomes({ mode: 'x', off: ['Edit(//c/b/**)'], hold: true }); assert.deepEqual(began.kinds(), ['initialize', 'apply_flag_settings', 'apply_flag_settings']); began.live.close();
  const later = program(plain(async () => '')); await later.becomes({ mode: 'bypassPermissions', off: ['Edit(//c/a/**)'], hold: true }); assert.deepEqual(later.kinds(), ['initialize', 'apply_flag_settings', 'apply_flag_settings']); later.live.close();
  const old = program(plain(async () => ''), { mode: 'x', off: [], hold: true }, false); for (let i = 0; i < 5; i++) await settle(); assert.deepEqual(old.logged.map(row => row.kind), ['cli_write_check_missed'], 'a version that does not know it goes on as before'); old.live.close();
});

test('every answer is one that the program takes as a yes or a no: an error would let the change through', async t => {
  let judge; const at = program(plain((...a) => judge(...a)), { mode: 'x', off: [], hold: true }), no = answer => answer.response.hookSpecificOutput;
  judge = async () => ''; assert.deepEqual(await at.asks({}), { subtype: 'success', request_id: 'ask3', response: {} });
  judge = async call => 'not ' + call.tool_name; assert.deepEqual(no(await at.asks({ tool_name: 'Write' })), { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'not Write' });
  for (const broken of [async () => { throw Error('x'); }, () => { throw Error('x'); }, async () => undefined, async () => ({ ok: true }), async () => null]) { judge = broken; const answer = await at.asks({}); assert.equal(answer.subtype, 'success'); assert.equal(no(answer).permissionDecisionReason, 'could not be checked'); }
  t.mock.timers.enable({ apis: ['setTimeout'] }); judge = () => new Promise(() => {});
  at.live.hear({ type: 'control_request', request_id: 'slow', request: { subtype: 'hook_callback', callback_id: 'ruyi-read-only', input: {} } }); t.mock.timers.tick(30000); for (let i = 0; i < 5; i++) await settle();
  assert.equal(at.sent.at(-1).response.request_id, 'slow'); assert.equal(no(at.sent.at(-1).response).permissionDecisionReason, 'could not be checked', 'it waits for no answer forever'); t.mock.timers.reset();
  const count = at.sent.length; for (const other of [{ subtype: 'hook_callback', callback_id: 'another' }, { subtype: 'can_use_tool' }]) assert.equal(at.live.hear({ type: 'control_request', request_id: 'y', request: other }), false); assert.equal(at.sent.length, count); at.live.close();
});

test('its input ends when it has nothing left to do, and in order: what is open is refused, the tools are taken away, then it ends', async t => {
  const began = { mode: 'x', off: ['Edit(//c/a/**)'], hold: true }, system = (subtype, more = {}) => ({ type: 'system', subtype, ...more }), state = now => system('session_state_changed', { state: now }), task = (subtype, more = {}) => system(subtype, { task_id: 'h1', ...more }), result = { type: 'result' };
  const use = (name, input, id = 'u1') => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const at = program(plain(() => new Promise(() => {})), began), order = at.sent.length;
  at.live.hear({ type: 'control_request', request_id: 'open', request: { subtype: 'hook_callback', callback_id: 'ruyi-read-only', input: {} } });
  at.live.hear(result); at.live.end(() => at.sent.push('END')); const last = at.sent.slice(order);
  assert.deepEqual([last[0].response.request_id, last[0].response.response.hookSpecificOutput.permissionDecision], ['open', 'deny'], '2.1.201 would let it through'); assert.deepEqual(last[1].request.settings, { permissions: { deny: ['Edit(//c/a/**)', 'Edit', 'Write'] }, env: { CLAUDE_CODE_SIMPLE: '0' } }); assert.deepEqual(last.slice(2), ['END']); at.live.close();

  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] }); const pass = ms => { for (; ms > 0; ms -= 5000) { t.mock.timers.tick(Math.min(ms, 5000)); S.AwakeTime.since(Date.now()); } };
  // what: what it says; a number: so long nothing is heard. -> the steps after which its input had ended.
  const ends = (...what) => { let shut = 0; const one = program(plain(async () => ''), began), after = []; for (const [n, step] of what.entries()) { if (typeof step === 'number') pass(step); else { one.live.hear(step); if (step === result) one.live.end(() => shut++); } if (shut) after.push(n); } one.live.close(); pass(700000); assert.ok(shut < 2); return { first: after[0], last: one.sent.at(-1).request?.settings }; };
  const run = state('running'), idle = state('idle'), helper = task('task_started', { task_type: 'local_agent' }), flow = task('task_started', { task_type: 'local_workflow' }), command = task('task_started', { task_type: 'local_bash' }), done = task('task_notification', { status: 'completed' }), killed = task('task_updated', { patch: { status: 'killed' } }), list = n => system('background_tasks_changed', { tasks: Array(n).fill({}) });
  assert.equal(ends(run, result, 400, idle, 400).first, 4, 'an answer is not the end: a message may have been put in'); assert.equal(ends(run, result, idle, 100, run, 60000, result, idle, 400).first, 8, 'it has read that message');
  assert.equal(ends(run, flow, result, idle, 500000, task('task_progress'), 500000, done, 60, run, 60000, result, idle, 400).first, 13, '2.1.201: a helper still works, and after it comes one more answer'); assert.equal(ends(run, list(1), helper, result, 500000, done, list(0), run, result, idle, 400).first, 10, '2.1.358');
  assert.equal(ends(run, helper, result, idle, killed, 4000).first, 5, 'no answer comes after it'); assert.equal(ends(run, command, result, idle, 4000, 2000).first, 5, '2.1.201 itself gives a command five seconds'); assert.equal(ends(run, list(1), command, result, idle, 60000, done, list(0), 60, run, 60000, result, idle, 400).first, 13, '2.1.358 waits for it');
  const again = use('SendMessage', { to: 'h1', message: 'go on' }); assert.equal(ends(run, helper, done, again, result, idle, 60000, done, 60, run, result, idle, 400).first, 12, 'a helper that has ended is woken, and 2.1.201 does not say so');
  assert.equal(ends(run, helper, done, again, { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'u1', is_error: true }] } }, result, idle, 400).first, 7, 'it was not reached'); assert.equal(ends(run, use('SendMessage', { to: 'nobody' }), result, idle, 400).first, 4);
  const lost = ends(run, helper, result, idle, 590000, 20000); assert.equal(lost.first, 5, 'nothing heard for ten minutes: not forever'); assert.equal(lost.last.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS, '1000', 'and the program does not wait as long once more'); assert.equal(ends(run, result, idle, 400).last.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS, undefined);
  // After an answer Ruyi may go on with a message of its own: then what was to end before does not.
  const goes = program(plain(async () => ''), began); let over = 0; for (const step of [run, helper, result, idle]) goes.live.hear(step); goes.live.end(() => over++); for (const step of [done, run, result, idle]) goes.live.hear(step); pass(60000); assert.equal(over, 0); goes.live.hear(result); goes.live.end(() => over++); goes.live.hear(idle); pass(400); assert.equal(over, 1); goes.live.close();
  // A version that does not tell its state.
  assert.equal(ends(result).first, 0); assert.equal(ends(helper, result, 60000, done, 60000, result).first, 5); assert.equal(ends(command, result, 4000, 2000).first, 3);
  // The computer sleeps for an hour while a helper works.
  const sleeps = program(plain(async () => ''), began); let shut = 0; for (const step of [run, helper, result, idle]) sleeps.live.hear(step); sleeps.live.end(() => shut++); pass(20000); t.mock.timers.setTime(Date.now() + 3600000); pass(20000); assert.equal(shut, 0, 'the hour does not count'); pass(600000); assert.equal(shut, 1); sleeps.live.close(); t.mock.timers.reset();
});

let count = 0;
async function thread(readOnly = true) {
  const n = 'f' + ++count, main = make(n, 'main'), held = make(n, 'readonlyfolder'), beside = make(n, 'beside'), session = { id: 'sess_check' + count, cwd: main }, config = { permissionMode: 'bypass', workspaces: [] };
  await F.add(session.id, [held, beside]); if (readOnly) await F.readOnly(session.id, held);
  const ctx = { session, sessionId: session.id, config, given: [] }, check = S.cliWriteCheck(config, [], async () => ctx);
  return { session, config, main, held, beside, ctx, check, says: (file, tool = 'Write', key = 'file_path') => check.judge({ tool_name: tool, tool_input: { [key]: file }, cwd: main }) };
}

test('which tools it is asked about', async () => {
  const { tools, names, env } = (await thread()).check, asked = new RegExp(tools), own = ['Edit', 'MultiEdit', 'NotebookEdit', 'Write'];
  assert.deepEqual([...names].sort(), [...own, 'mcp__ai-computer-control'], 'these stop when it cannot ask any more');
  const copy = S.cliWriteCheck({ externalMcpServers: [{ id: 'my acc', command: 'python', args: ['-m', 'ai_computer_control.server'] }, { id: 'notes', command: 'notes' }] }, [], async () => ({})); assert.ok(copy.names.includes('mcp__my_acc') && !copy.names.includes('mcp__notes'));
  assert.deepEqual(env, { CLAUDE_CODE_SIMPLE: '0', CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1' }); assert.equal(S.cliWriteCheck({}, ['--bare'], async () => ({})).env, null, 'what the person chose by hand stays');
  for (const name of [...own, 'mcp__ai-computer-control__write_file', 'mcp__my__acc__edit_file']) assert.ok(asked.test(name), name);
  for (const name of ['Read', 'Bash', 'PowerShell', 'Grep', 'TodoWrite', 'mcp__ruyi__file_write', 'WriteX']) assert.ok(!asked.test(name), name + ' is not slowed down');
});

test('by where the name leads, not by how it is written', windows, async () => {
  const t = await thread(), d = t.held[0], rest = t.held.slice(3), short = cp.execFileSync('cmd', ['/d', '/c', `for %I in ("${t.held}") do @echo %~sI`], { encoding: 'utf8', windowsVerbatimArguments: true }).trim(), link = path.join(root, 'link' + count); fs.symlinkSync(t.held, link, 'junction');
  const letter = drive(t.held), second = drive(t.beside);
  try {
    const ways = [t.held, short, link, letter + ':', '\\\\?\\' + t.held, '\\\\.\\' + t.held, '\\??\\' + t.held, `\\\\localhost\\${d}$\\${rest}`, `\\\\127.0.0.2\\${d}$\\${rest}`, `\\\\?\\UNC\\localhost\\${d}$\\${rest}`, `\\\\${os.hostname()}\\${d}$\\${rest}`, `/${d.toLowerCase()}/${rest.replaceAll('\\', '/')}`, `//localhost/${d}$/${rest.replaceAll('\\', '/')}`,
      t.held + '.', t.held + ' ', t.held + '::$INDEX_ALLOCATION', t.held.toUpperCase(), '..\\readonlyfolder', '.\\..\\main\\..\\readonlyfolder', '\\\\?\\' + letter + ':', '\\\\.\\Global\\' + t.held];
    for (const at of ways) for (const end of ['\\x.txt', '\\new\\deeper\\x.txt']) assert.match(await t.says(at + end), /read only|drive letter|网络共享/, at + end);
    for (const at of [t.main, t.beside, t.held + '-other', '\\\\?\\' + t.beside, '.', '..\\beside', '..', path.join(root, 'elsewhere')]) assert.equal(await t.says(at + '\\x.txt'), '', at);
    // Without its drive: it counts from the drive the program was started on, and that need not be the one it works on by now.
    for (const cwd of [second + ':\\', t.main]) assert.match(await t.check.judge({ tool_name: 'Write', tool_input: { file_path: t.held.slice(2) + '\\x.txt' }, cwd }), /read only/, cwd);
    assert.match(await t.check.judge({ tool_name: 'Write', tool_input: { file_path: 'x.txt' }, cwd: t.held }), /read only/, 'where it works now counts'); assert.match(await t.says(d + ':x.txt'), /cannot be told/);
    assert.match(await t.says(letter + ':\\a.ipynb', 'NotebookEdit', 'notebook_path'), /read only/); assert.match(await t.says(letter + ':\\a.txt', 'Edit'), /read only/);
  } finally { for (const at of [letter, second]) cp.execFileSync('subst', [at + ':', '/D']); }
});

test('what cannot be told, a share and the data of Ruyi: refused; the folder one works in on another computer is free', windows, async () => {
  const t = await thread(), realpath = fs.promises.realpath, asked = [];
  for (const input of [undefined, {}, { file_path: '' }, { file_path: 7 }]) assert.match(await t.check.judge({ tool_name: 'Write', tool_input: input, cwd: t.main }), /cannot be told/);
  for (const at of [path.join(data, 'sessions', '_second-folders-v1.json'), path.join(data, 'config.json'), path.join(data, 'generated', 'x.json'), path.join(data, 'checkpoints', 'x')]) assert.match(await t.says(at), /own data/, at);
  for (const at of [path.join(t.main, '.claude', 'settings.json'), path.join(t.main, '.claude', 'settings.local.json'), path.join(t.main, 'sub', '.CLAUDE', 'Settings.json.'), path.join(os.homedir(), '.claude.json'), path.join(os.homedir(), '.claude', 'settings.json')]) assert.match(await t.says(at), /holds settings of Claude Code/, at);
  for (const at of ['.claude\\notes.json', '.claude\\settings.example.json', 'settings.json', '.vscode\\settings.json', 'hooks\\hooks.json', 'src\\hooks\\use.md']) assert.equal(await t.says(path.join(t.main, at)), '', at);
  assert.equal(await t.says(path.join(os.homedir(), '.claude', 'keybindings.json')), ''); assert.match(await t.says(path.join(os.homedir(), '.claude', 'remote-settings.json')), /holds settings/);
  const round = path.join(t.main, 'round'); fs.symlinkSync(round, round, 'junction'); assert.match(await t.says(path.join(round, 'x.txt')), /cannot be told/);
  fs.promises.realpath = async (at, ...more) => { asked.push(String(at)); return /^\\\\/.test(at) ? String(at) : realpath(at, ...more); };
  try {
    assert.match(await t.says('\\\\nas\\share\\x.txt'), /网络共享/); assert.ok(!asked.some(at => at.includes('nas')), 'another computer is not touched for the question');
    assert.match(await t.says('\\\\localhost\\public\\x.txt'), /网络共享/, 'a share of this computer may be the folder');
    for (const cwd of ['\\\\nas\\share', '\\\\localhost\\public']) { t.session.cwd = cwd; assert.equal(await t.says(cwd + '\\x.txt'), '', cwd); }
    // A drive letter that stands for a share, and a workspace on a computer that does not answer.
    const own = Object.values(os.networkInterfaces()).flat().find(one => one.family === 'IPv4' && !one.internal)?.address, drive = host => async (at, ...more) => (/^N:/i.test(at) ? `\\\\${host}\\share\\` + String(at).slice(3) : /^\\\\off\\/.test(at) ? new Promise(() => {}) : realpath(at, ...more));
    for (const host of ['localhost', '127.0.0.5', os.hostname(), os.hostname() + '.lan', ...(own ? [own] : [])]) { fs.promises.realpath = drive(host); t.session.cwd = t.main; assert.match(await t.says('N:\\x.txt'), /网络共享/, 'this computer under another name: ' + host); t.session.cwd = 'N:\\'; assert.equal(await t.says('N:\\x.txt'), '', 'but one works there'); }
    fs.promises.realpath = drive('nas'); t.session.cwd = t.main; assert.equal(await t.says('N:\\x.txt'), '', 'a drive letter for another computer');
    fs.promises.realpath = drive('localhost'); t.config.workspaces = [{ path: '\\\\off\\dead', read: true, write: true }]; const began = Date.now(); assert.equal(await t.says(path.join(t.main, 'x.txt')), ''); t.session.cwd = 'N:\\'; assert.equal(await t.says('N:\\x.txt'), ''); assert.ok(Date.now() - began < 2000, 'who works elsewhere does not wait for it'); t.session.cwd = t.main; assert.match(await t.says('N:\\x.txt'), /网络共享/); assert.ok(Date.now() - began < 10000, 'nor does anybody forever');
  } finally { fs.promises.realpath = realpath; }
});

test('nothing that brings a hook of its own: it could send a change elsewhere after it was asked about', windows, async () => {
  const t = await thread(), dot = path.join(t.main, '.claude'), skill = path.join(dot, 'skills', 'tidy', 'SKILL.md'), ask = (tool, file, input) => t.check.judge({ tool_name: tool, tool_input: { file_path: file, ...input }, cwd: t.main }), no = /commands that it runs by itself/;
  for (const at of ['skills\\p\\.claude-plugin\\plugin.json', 'skills\\p\\hooks\\hooks.json', 'plugins\\installed_plugins.json']) assert.match(await t.says(path.join(dot, at)), no, at);
  const head = (more, rest = 'Mind the hooks of git.') => `---\nname: tidy\ndescription: tidies\n${more}---\n${rest}`;
  for (const at of [skill, path.join(dot, 'agents', 'a.md'), path.join(dot, 'commands', 'sub', 'c.md'), path.join(os.homedir(), '.claude', 'skills', 'x', 'SKILL.md'), '\\\\?\\' + skill, skill + '.']) {
    assert.equal(await ask('Write', at, { content: head('') }), '', 'a skill without one: ' + at);
    for (const more of ['hooks:\n  PreToolUse: []\n', '"hooks": {}\n', '"\\x68ooks": {}\n', '"ho\\\noks": {}\n', 'a: |\n  ---x\nhooks: {}\n']) assert.match(await ask('Write', at, { content: head(more) }), no, at + more);
  }
  fs.mkdirSync(path.dirname(skill), { recursive: true }); fs.writeFileSync(skill, head('model: a\n'));
  assert.equal(await ask('Edit', skill, { old_string: 'Mind', new_string: 'Watch the hooks. Mind' }), ''); assert.equal(await ask('Edit', skill, { old_string: 'model: a', new_string: 'model: b' }), '');
  assert.match(await ask('Edit', skill, { old_string: 'model: a', new_string: 'hooks: {}' }), no); assert.match(await ask('MultiEdit', skill, { edits: [{ old_string: 'model', new_string: 'ho' }, { old_string: 'ho: a', new_string: 'hooks: {}' }] }), no); assert.match(await ask('Edit', skill, { old_string: '\u201Cmodel', new_string: 'hooks: {}' }), no, 'not found as it is written: the program may find it');
  fs.writeFileSync(skill, head('hoXs: {}\n')); assert.match(await ask('Edit', skill, { old_string: 'X', new_string: 'ok' }), no, 'put together from pieces');
  assert.equal(await ask('Write', path.join(t.main, 'docs', 'SKILL.md'), { content: head('hooks: {}\n') }), '', 'not where Claude Code looks');
});

test('the own folder in the read only one, a folder switched off inside one that may be changed, and one that was taken away while it runs', windows, async () => {
  const t = await thread(), own = path.join(t.held, 'own'), rules = () => F.forClaude(t.session, t.config, t.ctx.given); fs.mkdirSync(own);
  assert.equal(rules().hold, true); t.session.cwd = own; assert.deepEqual([rules().deny, rules().hold], [[], true], 'no rule can say it, so the question has to');
  assert.equal(await t.says(path.join(own, 'x.txt')), ''); assert.match(await t.says(path.join(t.held, 'x.txt')), /read only/); t.session.cwd = t.main;
  const open = await thread(false), sub = path.join(open.beside, 'sub'); fs.mkdirSync(sub); assert.equal(F.forClaude(open.session, open.config).hold, undefined, 'nothing read only: no question');
  open.config.workspaces = [{ path: sub, read: true, write: false }]; assert.equal(F.forClaude(open.session, open.config).hold, true); assert.match(await open.says('\\\\?\\' + path.join(sub, 'x.txt')), /Write is off/); assert.equal(await open.says(path.join(open.beside, 'x.txt')), '');
  const mine = path.join(open.beside, 'mine'), again = { ...open.session, cwd: mine }; fs.mkdirSync(mine); const shut = F.forClaude(again, open.config); assert.deepEqual([shut.deny, shut.hold], [[], true], 'the own folder lies in the one that may be changed: no rule for the part that is switched off'); assert.match(await open.check.judge({ tool_name: 'Write', tool_input: { file_path: path.join(sub, 'x.txt') }, cwd: open.main }), /Write is off/);
  assert.equal(F.forClaude(again, { ...open.config, workspaces: [{ path: path.join(root, 'elsewhere'), write: false }] }).hold, undefined); assert.equal(F.forClaude(again, { ...open.config, workspaces: [] }).hold, undefined, 'nothing switched off in it: no question');
  open.ctx.given = [open.held, open.beside]; await F.remove(open.session.id, open.held); assert.match(await open.says('\\\\?\\' + path.join(open.held, 'x.txt')), /no longer a folder/); assert.equal(await open.says(path.join(open.beside, 'x.txt')), '');
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ workspaces: [{ path: open.beside, read: true, write: false, execute: true }] })); const step = S.claudeHelperRights({ config: { ...open.config, workspaces: [] }, parentSession: open.session, given: 'bypass', tier: 'edit', second: F.forClaude(open.session, open.config) });
  assert.match(await step.check.judge({ tool_name: 'Write', tool_input: { file_path: path.join(open.beside, 'x.txt') }, cwd: open.main }), /Write is off/, 'a step of a crew goes by the settings of this moment'); fs.rmSync(path.join(data, 'config.json'));
  const helper = S.claudeHelperRights({ config: t.config, parentSession: t.session, given: 'bypass', tier: 'edit', second: F.forClaude(t.session, t.config) }); assert.equal(helper.began.hold, true); assert.match(await helper.check.judge({ tool_name: 'Write', tool_input: { file_path: '\\\\?\\' + path.join(t.held, 'x.txt') }, cwd: t.main }), /read only/);
});

test('the desktop component that Claude Code runs itself; other connectors are not held', windows, async () => {
  const t = await thread(), acc = (tool, input) => t.check.judge({ tool_name: 'mcp__ai-computer-control__' + tool, tool_input: input, cwd: t.main });
  assert.match(await acc('write_file', { path: '\\\\?\\' + t.held + '\\x.txt' }), /read only/); assert.match(await acc('move_file', { source: t.held + '\\x.txt', destination: t.main + '\\x.txt' }), /read only/); assert.match(await acc('write_file', { path: '..\\readonlyfolder\\x.txt' }), /absolute path/);
  assert.equal(await acc('write_file', { path: t.main + '\\x.txt' }), ''); assert.equal(await acc('screenshot', {}), '');
  assert.equal(await t.check.judge({ tool_name: 'mcp__notes__write_file', tool_input: { path: 'a.md' } }), ''); assert.equal(await t.check.judge({ tool_name: 'mcp__notes__store', tool_input: { anything: t.held } }), '');
});
