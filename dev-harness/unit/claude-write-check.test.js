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
const { ownClock, program, settle } = require('../lib/claude-program');
const S = loadServerInternals(['SecondFolder', 'followClaudeRights', 'claudeTaskNews', 'cliWriteCheck', 'claudeHelperRights', 'flushWorkbenchLogs', 'claudeFolderRules', 'SecondFolderHooks']), F = S.SecondFolder;
after(async () => { await S.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true }); });
// Letters are for the whole computer: another test may take one at the same moment.
const drive = at => [...'QRSTUVWXY'].find(letter => { try { cp.execFileSync('subst', [letter + ':', at], { stdio: 'ignore' }); return true; } catch { return false; } });
make('data', 'logs');
const no = (code, text = code) => ({ code, text }), failed = () => no('check_failed', 'could not be checked'), held = { mode: 'x', off: ['Edit(//c/a/**)'], hold: true };
const plain = judge => ({ tools: 'Write', names: ['Edit', 'Write'], env: { CLAUDE_CODE_SIMPLE: '0' }, failed, judge });

test('it is registered first and once; when something becomes read only in mid turn, then', async () => {
  const began = program(S, { check: plain(async () => ''), began: held });
  assert.deepEqual(began.kinds(), ['initialize', 'apply_flag_settings'], 'before anything else can be written'); assert.deepEqual(began.sent[1].request.settings, { permissions: { deny: ['Edit(//c/a/**)'] }, env: { CLAUDE_CODE_SIMPLE: '0' } }, 'no settings file can take the question away');
  const [hook] = began.sent[0].request.hooks.PreToolUse; assert.equal(hook.matcher, 'Write'); assert.ok(hook.timeout >= 30 && hook.timeout <= 120);
  await began.becomes({ mode: 'x', off: ['Edit(//c/b/**)'], hold: true }); assert.deepEqual(began.kinds(), ['initialize', 'apply_flag_settings', 'apply_flag_settings']); began.live.dispose();
  const later = program(S, { check: plain(async () => '') }); await settle(); assert.deepEqual([later.sent, later.live.guarded()], [[], false]); await later.becomes({ mode: 'bypassPermissions', off: ['Edit(//c/a/**)'], hold: true }); assert.deepEqual(later.kinds(), ['initialize', 'apply_flag_settings', 'apply_flag_settings']); assert.equal(later.live.guarded(), true); later.live.dispose();
});

test('no work before it has confirmed; if it says no, or nothing, the work goes on and it is told', async () => {
  const time = ownClock(); try {
    const ready = at => { const got = []; void at.live.ready().then(held => got.push(held)); return got; };
    const good = program(S, { check: plain(async () => ''), began: held, takes: 'nothing' }), heard = ready(good); await settle(); assert.deepEqual([heard, good.checked], [[], []]); time.pass(3000); await settle(); assert.deepEqual(heard, []); good.respond(good.sent[0], true); await settle(); assert.deepEqual([heard, good.checked, good.logged], [[true], [true], []]); time.pass(120000); assert.deepEqual(good.checked, [true]); good.live.dispose();
    const old = program(S, { check: plain(async () => ''), began: held, takes: false }), refused = ready(old); await settle(); assert.deepEqual([refused, old.checked, old.logged.map(row => row.kind)], [[false], [false], ['cli_write_check_missed']], 'a version that does not know the request'); time.pass(120000); await settle(); assert.deepEqual(old.checked, [false], 'said once'); old.live.dispose();
    const silent = program(S, { check: plain(async () => ''), began: held, takes: 'nothing' }), late = ready(silent); await settle(); time.pass(7999); await settle(); assert.deepEqual(late, []); time.pass(1); await settle(); assert.deepEqual([late, silent.checked], [[false], [false]], 'a few seconds, not more'); silent.respond(silent.sent[0], true); await settle(); assert.deepEqual(silent.checked, [false, true], 'it took longer: that is told as well'); silent.live.dispose();
    const bare = program(S, { check: { ...plain(async () => ''), env: null }, began: held }), never = ready(bare); await settle(); assert.deepEqual([never, bare.checked], [[false], [false]], 'the person switched hooks off: it says yes and asks nothing'); time.pass(120000); bare.live.dispose();
    const gone = program(S, { check: plain(async () => ''), began: held, takes: 'nothing' }), waits = ready(gone); gone.live.dispose(); await settle(); assert.deepEqual([waits, gone.checked, time.active()], [[false], [], 0], 'it went before it said anything');
  } finally { time.restore(); }
});

test('every answer is one that the program takes as a yes or a no: an error would let the change through', async () => {
  let judge; const at = program(S, { check: plain((...a) => judge(...a)), began: held }), denies = answer => answer.response.hookSpecificOutput, say = async input => { const one = at.asks(input); await settle(); return one.answer(); };
  judge = async () => ''; assert.deepEqual((await say({})).response, {});
  judge = async call => no('read_only', 'not ' + call.tool_name); assert.deepEqual(denies(await say({ tool_name: 'Write' })), { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'not Write' });
  for (const broken of [async () => { throw Error('x'); }, () => { throw Error('x'); }, async () => undefined, async () => ({ ok: true }), async () => null, async () => 'a bare sentence']) { judge = broken; const answer = await say({}); assert.equal(answer.subtype, 'success'); assert.equal(denies(answer).permissionDecisionReason, 'could not be checked'); }
  const time = ownClock(); try {
    let stopped = false; judge = (_, stop) => new Promise(() => stop.addEventListener('abort', () => { stopped = true; })); const slow = at.asks({}); judge = async () => ''; const quick = at.asks({}); await settle(); assert.ok(quick.answer() && !slow.answer(), 'one that is slow holds up no other');
    time.pass(20000); await settle(); assert.equal(denies(slow.answer()).permissionDecisionReason, 'could not be checked', 'it waits for no answer forever'); assert.equal(stopped, true, 'and nothing more is looked up for it');
  } finally { time.restore(); }
  const count = at.sent.length; for (const other of [{ subtype: 'hook_callback', callback_id: 'another' }, { subtype: 'can_use_tool' }]) assert.equal(at.live.hear({ type: 'control_request', request_id: 'y', request: other }), false); assert.equal(at.sent.length, count); at.live.dispose();
});

let count = 0;
async function thread(readOnly = true) {
  const n = 'f' + ++count, main = make(n, 'main'), held = make(n, 'readonlyfolder'), beside = make(n, 'beside'), session = { id: 'sess_check' + count, cwd: main }, config = { permissionMode: 'bypass', workspaces: [] };
  await F.add(session.id, [held, beside]); if (readOnly) await F.readOnly(session.id, held);
  const ctx = { session, sessionId: session.id, config, given: [] }, check = S.cliWriteCheck(config, [], async () => ctx);
  return { session, config, main, held, beside, ctx, check, judge: async call => (said => said && said.code + ': ' + said.text)(await check.judge(call)), says: async (file, tool = 'Write', key = 'file_path') => (said => said && said.code + ': ' + said.text)(await check.judge({ tool_name: tool, tool_input: { [key]: file }, cwd: main })) };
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
    for (const cwd of [second + ':\\', t.main]) assert.match(await t.judge({ tool_name: 'Write', tool_input: { file_path: t.held.slice(2) + '\\x.txt' }, cwd }), /read only/, cwd);
    assert.match(await t.judge({ tool_name: 'Write', tool_input: { file_path: 'x.txt' }, cwd: t.held }), /read only/, 'where it works now counts'); assert.match(await t.says(d + ':x.txt'), /cannot be told/);
    assert.match(await t.says(letter + ':\\a.ipynb', 'NotebookEdit', 'notebook_path'), /read only/); assert.match(await t.says(letter + ':\\a.txt', 'Edit'), /read only/);
  } finally { for (const at of [letter, second]) cp.execFileSync('subst', [at + ':', '/D']); }
});

test('what cannot be told, a share and the data of Ruyi: refused; the folder one works in on another computer is free', windows, async () => {
  const t = await thread(), realpath = fs.promises.realpath, asked = [];
  for (const input of [undefined, {}, { file_path: '' }, { file_path: 7 }]) assert.match(await t.judge({ tool_name: 'Write', tool_input: input, cwd: t.main }), /cannot be told/);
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
    const own = Object.values(os.networkInterfaces()).flat().find(one => one.family === 'IPv4' && !one.internal)?.address, drive = host => async (at, ...more) => (/^N:/i.test(at) ? `\\\\${host}\\share\\` + String(at).slice(3) : /^\\\\off\\/.test(at) ? new Promise((_, gone) => free.push(gone)) : realpath(at, ...more)), free = [];
    for (const host of ['localhost', '127.0.0.5', os.hostname(), os.hostname() + '.lan', ...(own ? [own] : [])]) { fs.promises.realpath = drive(host); t.session.cwd = t.main; assert.match(await t.says('N:\\x.txt'), /网络共享/, 'this computer under another name: ' + host); t.session.cwd = 'N:\\'; assert.equal(await t.says('N:\\x.txt'), '', 'but one works there'); }
    fs.promises.realpath = drive('nas'); t.session.cwd = t.main; assert.equal(await t.says('N:\\x.txt'), '', 'a drive letter for another computer');
    fs.promises.realpath = drive('localhost'); t.config.workspaces = [{ path: '\\\\off\\dead', read: true, write: true }]; const began = Date.now(); assert.equal(await t.says(path.join(t.main, 'x.txt')), ''); t.session.cwd = 'N:\\'; assert.equal(await t.says('N:\\x.txt'), ''); assert.ok(Date.now() - began < 2000, 'who works elsewhere does not wait for it'); t.session.cwd = t.main; assert.match(await t.says('N:\\x.txt'), /网络共享/); assert.ok(Date.now() - began < 10000, 'nor does anybody forever'); free.forEach(gone => gone(Object.assign(Error('gone'), { code: 'EIO' })));
  } finally { fs.promises.realpath = realpath; }
});

test('nothing that brings a hook of its own: it could send a change elsewhere after it was asked about', windows, async () => {
  const t = await thread(), dot = path.join(t.main, '.claude'), skill = path.join(dot, 'skills', 'tidy', 'SKILL.md'), ask = (tool, file, input) => t.judge({ tool_name: tool, tool_input: { file_path: file, ...input }, cwd: t.main }), no = /^cli_hooks/;
  for (const at of ['skills\\p\\.claude-plugin\\plugin.json', 'skills\\p\\hooks\\hooks.json', 'plugins\\installed_plugins.json']) assert.match(await t.says(path.join(dot, at)), /^cli_settings/, at);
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
  // Its keys count, not the words in a value.
  const same = header => `---\n${header}\n---\nMind the hooks: of git.`;
  for (const header of ['description: How to use React hooks', 'description: "hooks: what they are"', "description: 'Use {hooks: x} here'", 'description: Use {hooks: x} here', 'description: |\n  hooks: one\n  hooks:\nname: a', 'description: >-\n  about\n\n  hooks: two\nname: a', 'description: "over two\n  hooks: lines"\nname: a', '# hooks: {}\nname: a',
    'allowed-tools: [Read, "hooks"]', 'metadata:\n  tags:\n    - hooks\n    - git-hooks: yes', 'git-hooks: a\nhooksmith: b', 'metadata: {"about": "React hooks"}', 'argument-hint: [file]\nwhen: "a \\"hooks\\" b"']) assert.equal(await ask('Write', path.join(dot, 'skills', 'new', 'SKILL.md'), { content: same(header) }), '', header);
  for (const header of ['hooks:', 'name: a\r\nhooks:\r\n  PreToolUse: []', '"hooks" : {}', "'hooks': {}", '!!str hooks: {}', '&a hooks: {}', '? hooks\n: {}', '{name: a, hooks: {}}', '{"name": "a","hooks":{}}', 'a: {b: 1, "\\x68ooks": {}}', 'x: &h hooks\n*h : {}', 'base: &b\n  hooks: {}\n<<: *b', 'a: |\n text\nhooks: {}', '  a: 1\n  hooks: {}', 'a: "x\\\nhooks: y"\nhooks: {}', 'a: x\\\nhooks: {}', 'a: [1, 2\nhooks: {}', 'a: "b\nhooks: {}', '- a\n- hooks: {}'])
    assert.match(await ask('Write', path.join(dot, 'skills', 'new', 'SKILL.md'), { content: same(header) }), no, header);
  fs.writeFileSync(skill, head('hooks: {}\n')); assert.equal(await ask('Edit', skill, { old_string: 'Mind', new_string: 'Watch' }), '', 'it has one already, and keeps it'); assert.match(await ask('Edit', skill, { old_string: 'hooks: {}', new_string: 'hooks: { Stop: [] }' }), no);
});

test('the own folder in the read only one, a folder switched off inside one that may be changed, and one that was taken away while it runs', windows, async () => {
  const t = await thread(), own = path.join(t.held, 'own'), rules = () => F.forClaude(t.session, t.config, t.ctx.given); fs.mkdirSync(own);
  assert.equal(rules().hold, true); t.session.cwd = own; assert.deepEqual([rules().deny, rules().hold], [[], true], 'no rule can say it, so the question has to');
  assert.equal(await t.says(path.join(own, 'x.txt')), ''); assert.match(await t.says(path.join(t.held, 'x.txt')), /read only/); t.session.cwd = t.main;
  const open = await thread(false), sub = path.join(open.beside, 'sub'); fs.mkdirSync(sub); assert.equal(F.forClaude(open.session, open.config).hold, undefined, 'nothing read only: no question');
  open.config.workspaces = [{ path: sub, read: true, write: false }]; assert.equal(F.forClaude(open.session, open.config).hold, true); assert.match(await open.says('\\\\?\\' + path.join(sub, 'x.txt')), /Write is off/); assert.equal(await open.says(path.join(open.beside, 'x.txt')), '');
  const mine = path.join(open.beside, 'mine'), again = { ...open.session, cwd: mine }; fs.mkdirSync(mine); const shut = F.forClaude(again, open.config); assert.deepEqual([shut.deny, shut.hold], [[], true], 'the own folder lies in the one that may be changed: no rule for the part that is switched off'); assert.match(await open.judge({ tool_name: 'Write', tool_input: { file_path: path.join(sub, 'x.txt') }, cwd: open.main }), /Write is off/);
  assert.equal(F.forClaude(again, { ...open.config, workspaces: [{ path: path.join(root, 'elsewhere'), write: false }] }).hold, undefined); assert.equal(F.forClaude(again, { ...open.config, workspaces: [] }).hold, undefined, 'nothing switched off in it: no question');
  open.ctx.given = [open.held, open.beside]; await F.remove(open.session.id, open.held); assert.match(await open.says('\\\\?\\' + path.join(open.held, 'x.txt')), /no longer a folder/); assert.equal(await open.says(path.join(open.beside, 'x.txt')), '');
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ workspaces: [{ path: open.beside, read: true, write: false, execute: true }] })); const step = S.claudeHelperRights({ config: { ...open.config, workspaces: [] }, parentSession: open.session, given: 'bypass', tier: 'edit', second: F.forClaude(open.session, open.config) });
  assert.match(await step.check.judge({ tool_name: 'Write', tool_input: { file_path: path.join(open.beside, 'x.txt') }, cwd: open.main }).then(said => said.text), /Write is off/, 'a step of a crew goes by the settings of this moment'); fs.rmSync(path.join(data, 'config.json'));
  const helper = S.claudeHelperRights({ config: t.config, parentSession: t.session, given: 'bypass', tier: 'edit', second: F.forClaude(t.session, t.config) }); assert.equal(helper.began.hold, true); assert.match(await helper.check.judge({ tool_name: 'Write', tool_input: { file_path: '\\\\?\\' + path.join(t.held, 'x.txt') }, cwd: t.main }).then(said => said.text), /read only/);
});

test('the desktop component that Claude Code runs itself; other connectors are not held', windows, async () => {
  const t = await thread(), acc = (tool, input) => t.judge({ tool_name: 'mcp__ai-computer-control__' + tool, tool_input: input, cwd: t.main });
  assert.match(await acc('write_file', { path: '\\\\?\\' + t.held + '\\x.txt' }), /read only/); assert.match(await acc('move_file', { source: t.held + '\\x.txt', destination: t.main + '\\x.txt' }), /read only/); assert.match(await acc('write_file', { path: '..\\readonlyfolder\\x.txt' }), /^path_not_full/);
  assert.equal(await acc('write_file', { path: t.main + '\\x.txt' }), ''); assert.equal(await acc('screenshot', {}), '');
  assert.equal(await t.judge({ tool_name: 'mcp__notes__write_file', tool_input: { path: 'a.md' } }), ''); assert.equal(await t.judge({ tool_name: 'mcp__notes__store', tool_input: { anything: t.held } }), '');
});

test('another computer stays another computer, and a rule says exactly its folder', windows, async () => {
  const t = await thread(), d = t.held[0], rest = t.held.slice(2), realpath = fs.promises.realpath, asked = []; fs.promises.realpath = async (at, ...more) => { asked.push(String(at)); return realpath(at, ...more); };
  try {
    t.config.workspaces = [{ path: `\\\\nas\\${d}$${rest}`, read: true, write: true }]; assert.equal(await t.says(`\\\\nas\\${d}$${rest}\\x.txt`), '', 'the same path on another computer, and the person works there'); assert.ok(!asked.some(at => /nas/.test(at)));
    assert.equal(await t.judge({ tool_name: 'mcp__ai-computer-control__write_file', tool_input: { path: `\\\\nas\\${d}$${rest}\\x.txt` }, cwd: t.main }), '');
    t.config.workspaces = []; assert.match(await t.says(`\\\\nas\\${d}$${rest}\\x.txt`), /^network_share/); for (const host of ['localhost', '127.1', os.hostname()]) assert.match(await t.says(`\\\\${host}\\${d}$${rest}\\x.txt`), /^(?:read_only|network_share)/, host);
  } finally { fs.promises.realpath = realpath; }
  const rule = name => S.SecondFolderHooks.rule('Edit', 'C:\\work\\' + name), F2 = { ...t.session, id: t.session.id };
  assert.equal(rule("a!#$%&'+,;=@^`{}~ é中_.-b"), "Edit(//c/work/a!#$%&'+,;=@^`{}~ é中_.-b/**)", 'as it is'); assert.equal(rule('a(b)[c]'), 'Edit(//c/work/a\\(b\\)\\[c\\]/**)');
  const odd = path.join(root, 'a [b] (c) & 100%'); fs.mkdirSync(odd); await F.add(F2.id, odd); await F.readOnly(F2.id, odd); const second = F.forClaude(F2, t.config), line = async (budget, extra) => S.claudeFolderRules(second, 'rules', budget, extra);
  const plain = await line(28000); assert.deepEqual([plain.line, plain.args], [second.deny, []]); const cmd = await line(8000); assert.deepEqual(cmd.line, [], 'cmd.exe would change some of them on the way: then they stand in a file'); assert.ok(JSON.parse(fs.readFileSync(cmd.args[1], 'utf8')).permissions.deny.includes(second.deny.find(one => one.includes('100%'))));
  const own = await line(8000, ['--settings', 'x']); assert.ok(own.line.some(one => one.endsWith('/a ?b? ?c? ? 100?/**)')), own.line.join());
});

test('no call of it makes all of Ruyi wait, and a share that does not answer holds up only the change that goes there', windows, async () => {
  const t = await thread(), sync = Object.keys(fs).filter(name => name.endsWith('Sync') && typeof fs[name] === 'function'), kept = {}, called = [], realpath = fs.promises.realpath;
  const letter = drive(t.beside); t.config.workspaces = [{ path: path.join(t.beside, 'off'), read: true, write: false }, { path: '\\\\localhost\\public', read: true, write: true }]; fs.mkdirSync(path.join(t.beside, 'off')); fs.symlinkSync(t.beside, path.join(root, 'way'), 'junction');
  await t.says(path.join(t.main, 'x.txt'));   // what is only looked up once for a process
  const count = name => { const was = kept[name] = fs[name]; fs[name] = Object.assign((...args) => { called.push(name + ' ' + args[0]); return was(...args); }, was); if (was.native) fs[name].native = (...args) => { called.push(name + ' ' + args[0]); return was.native(...args); }; };
  try {
    sync.forEach(count);
    for (const at of [t.main, t.held, t.beside, path.join(root, 'way', 'off'), '\\\\?\\' + t.held, letter + ':', path.join(t.main, '.claude'), path.join(t.main, '.claude', 'skills', 'a'), '\\\\localhost\\public', '\\\\nas\\x']) for (const tool of ['Write', 'mcp__ai-computer-control__write_file']) await t.judge({ tool_name: tool, tool_input: tool === 'Write' ? { file_path: at + '\\x.md', content: 'x' } : { path: at + '\\x.md' }, cwd: t.main });
    assert.match(await t.says(path.join(root, 'way', 'off', 'x.txt')), /^write_off/);
  } finally { for (const name of sync) fs[name] = kept[name]; cp.execFileSync('subst', [letter + ':', '/D']); }
  assert.deepEqual(called, []);

  // N: is a share that does not answer. Twelve changes go there at once, one goes to the own folder; further folders of the person lie on others that do not answer either.
  let hanging = 0, most = 0; const free = [], dead = /^n:|^\\\\(?:off|nas)\d*\\/i;
  fs.promises.realpath = (at, ...more) => (dead.test(at) ? new Promise((_, gone) => { most = Math.max(most, ++hanging); free.push(() => { hanging--; gone(Object.assign(Error('gone'), { code: 'EIO' })); }); }) : /^p:/i.test(at) ? Promise.resolve(String(at)) : realpath(at, ...more));
  const time = ownClock(); try {
    t.session.cwd = 'P:\\work'; t.config.workspaces = Array.from({ length: 30 }, (_, i) => ({ path: `\\\\off${i}\\x`, read: true, write: true }));
    const live = program(S, { check: t.check, began: { ...held } }), slow = Array.from({ length: 12 }, (_, i) => live.asks({ tool_name: 'Write', tool_input: { file_path: `N:\\${i}.txt` }, cwd: t.main })), dfs = live.asks({ tool_name: 'Write', tool_input: { file_path: '\\\\nas\\dfs\\x.txt' }, cwd: t.main });
    const quick = [path.join(t.main, 'x.txt'), 'P:\\work\\x.txt'].map(file => live.asks({ tool_name: 'Write', tool_input: { file_path: file }, cwd: t.main })); const wait = async test => { for (let i = 0; i < 300 && !test(); i++) await time.really(5); return test(); };
    for (const own of quick) { assert.ok(await wait(() => own.answer()), 'the own folder does not wait, nor does one on a drive that answers'); assert.deepEqual(own.answer().response, {}); } assert.ok(most <= 3, 'of the four calls that Node makes at a time one stays free: ' + most); assert.ok(!slow.some(one => one.answer()));
    for (let i = 0; i < 20; i++) { time.pass(1000); await time.really(20); }
    for (const one of [...slow, dfs]) assert.match(JSON.stringify(one.answer()?.response), /"deny"/, 'one end for all that is looked up for one change'); assert.ok(most <= 3, String(most)); free.splice(0).forEach(go => go()); await time.really(100); assert.ok(most <= 3 && hanging === 0, 'and nothing more is looked up afterwards: ' + [most, hanging]); live.live.dispose(); assert.equal(time.active(), 0);
  } finally { time.restore(); fs.promises.realpath = realpath; free.splice(0).forEach(go => go()); }
});

test('a refusal has one code, and is said in the language of the page', windows, async () => {
  const t = await thread(), at = { read_only: path.join(t.held, 'x.txt'), place_unknown: 'C:x.txt', network_share: '\\\\nas\\x\\y.txt', own_data: path.join(data, 'config.json'), cli_settings: path.join(t.main, '.claude', 'settings.json') }, own = [...Object.entries(at).map(([code, file]) => [code, 'Write', { file_path: file }]),
    ['cli_hooks', 'Write', { file_path: path.join(t.main, '.claude', 'skills', 'a', 'SKILL.md'), content: '---\nhooks: {}\n---\n' }], ['path_not_full', 'mcp__ai-computer-control__write_file', { path: 'x.txt' }]];
  for (const [code, tool, input] of own) for (const [locale, zh, en] of [['zh-CN', true, false], ['en-US', false, true], ['auto', true, true]]) {
    t.config.locale = locale; const said = await t.check.judge({ tool_name: tool, tool_input: input, cwd: t.main }), words = said.text.replaceAll(t.held, '');
    assert.equal(said.code, code); assert.equal(/[\u4e00-\u9fff]/.test(words), zh, locale + said.text); assert.equal(/nothing (?:is|was)|not changed/i.test(words), en, locale + said.text);
    assert.equal(S.cliWriteCheck(t.config, [], async () => t.ctx).failed().code, 'check_failed');
  }
});
