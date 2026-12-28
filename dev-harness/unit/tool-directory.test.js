'use strict';
// Tool directory (06y): every enabled tool is named in the prompt, tool_open explains, tool_call runs.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-tool-directory-'));
process.env.RUYI_HOME = path.join(home, 'ruyi');
process.env.HOME = process.env.USERPROFILE = home;
const srv = require('../../ruyi-workbench/app/server.js');
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const ws = path.join(home, 'ws'); fs.mkdirSync(ws, { recursive: true });
fs.writeFileSync(path.join(ws, 'a.txt'), 'one');
after(() => { srv.killAllMcpClients(); fs.rmSync(home, { recursive: true, force: true }); });

const base = { ...srv.defaultConfig(), toolLoadingMode: 'auto', locale: 'en-US' };
const tool = (name, properties = { path: { type: 'string' } }) => ({ type: 'function', function: {
  name, description: 'Does ' + name, parameters: { type: 'object', properties, required: Object.keys(properties).slice(0, 1) } } });
const route = {};
const bridged = [];
for (const [prefix, serverId, names] of [['toolbox_kimodo', 'toolbox-kimodo', ['motion_analyze', 'motion_compose', 'motion_follow', 'kimodo_info']],
  ['crm', 'crm', ['find_customer', 'export']], ['shop', 'shop', ['find_order', 'export']]]) for (const n of names) {
  bridged.push(tool(prefix + '__' + n)); route[prefix + '__' + n] = { serverId, toolName: n };
}
const state = (message = 'hello', extra = {}, key) => srv.createToolLoadingState({ ...base, ...extra }, message, null,
  srv.buildOpenAiTools({ ...base, ...extra }, null, {}).concat(bridged), route, key || null);
const names = s => s.current().map(t => t.function.name);

test('the directory names every other enabled tool, and nothing that is switched off', () => {
  const s = state(), text = s.directory();
  const words = new Set(text.replace(/(\w+)\{([^}]*)\}/g, (_, head, tails) => tails.split(',').map(t => head + t).join(' ')).split(/\s+/));
  assert.ok(!words.has('web_search'), 'what the request carries is not listed again');
  for (const row of s.catalog) if (row.pack !== 'core' && !names(s).includes(row.name))
    assert.ok(words.has(row.bridged ? route[row.name].toolName : row.name), row.name);
  assert.match(text, /^- MCP toolbox-kimodo: kimodo_info motion_\{analyze,compose,follow\}$/m);
  assert.ok(text.length < 6000);
  assert.doesNotMatch(state('hello', { allowCommandTools: false }).directory(), /script_run/);
  assert.equal(state('hello', { toolLoadingMode: 'full' }).directory(), '');
});

test('a turn starts small and the words of the user bring only the front tools of a pack', () => {
  assert.deepEqual(names(state()).filter(n => /^tool_|^list_tools/.test(n)), ['tool_open', 'tool_call']);
  const work = names(state('Fix the bug in this file, then run the tests'));
  for (const n of ['file_read', 'file_edit', 'file_write', 'powershell_run', 'script_run']) assert.ok(work.includes(n), n);
  for (const n of ['git_status', 'file_move', 'shell_kill', 'dependency_inventory']) assert.ok(!work.includes(n), n);
  assert.ok(names(state('把这两个文件移到 旧 文件夹')).includes('file_move'));
  assert.ok(names(state('Which commits touched this repo?')).includes('git_log'));
});

test('the directory stays the same while tools load and while a server is away', () => {
  // Set up, but not connected right now. One that is no longer set up leaves the list (protocol-review-fixes [R4]).
  const setUp = { ...base, externalMcpServers: ['toolbox-kimodo', 'crm', 'shop'].map(id => ({ id, label: id, command: 'node', args: ['x.js'], enabled: true })) };
  const s = state('hello', {}, 'stable-1'), text = s.directory();
  s.open({ names: ['git_status'] }, { cheap: true });
  assert.equal(s.directory(), text);
  const later = srv.createToolLoadingState(setUp, 'git', null, srv.buildOpenAiTools(base, null, {}), {}, 'stable-1');
  assert.equal(later.directory(), text);
  assert.ok(!later.resolve('crm__export').item, 'a listed tool that is away does not run');
  // Right after a start git and network are not probed yet.
  const cold = srv.createToolLoadingState(setUp, 'hello', null, srv.buildOpenAiTools(base, { gitCli: false, network: { online: null }, provisional: true }, {}), {}, 'stable-1');
  assert.ok(!cold.catalog.some(x => x.name === 'git_status'));
  assert.equal(cold.directory(), text);
  // After a restart it comes from the session.
  const saved = later.savedDirectory();
  const restarted = opts => { const config = { ...setUp, ...opts }; return srv.createToolLoadingState(config, 'hello', null, srv.buildOpenAiTools(config, null, {}), {}, 'stable-' + JSON.stringify(opts), { restoredDirectory: JSON.parse(JSON.stringify(saved)) }).directory(); };
  assert.equal(restarted({}), text);
  assert.doesNotMatch(restarted({ allowCommandTools: false }), /script_run|shell_kill/, 'what was switched off leaves it');
});

test('names are found without prefix and in another spelling, and never guessed between two', () => {
  const s = state(), found = n => s.resolve(n).item?.name;
  assert.equal(found('motion_analyze'), 'toolbox_kimodo__motion_analyze');
  assert.equal(found('Toolbox-Kimodo__motion-analyze'), 'toolbox_kimodo__motion_analyze');
  assert.equal(found('mcp__toolbox_kimodo__kimodo_info'), 'toolbox_kimodo__kimodo_info');
  assert.equal(found('file_copy'), 'file_copy');
  assert.equal(found('export'), undefined);
  assert.deepEqual(s.resolve('export').near.map(x => x.name), ['crm__export', 'shop__export']);
  assert.equal(s.resolve('motion_analyse').near[0].name, 'toolbox_kimodo__motion_analyze');
});

test('tool_open answers in one step, by names, by need and by server', () => {
  const s = state();
  const long = s.open({ names: ['motion_analyze', 'git_status', 'motion_folow'] });
  assert.deepEqual(long.tools.map(t => t.name), ['toolbox_kimodo__motion_analyze', 'git_status']);
  assert.deepEqual(long.tools[0].parameters.required, ['path']);
  assert.equal(long.unknown[0].closest[0].name, 'toolbox_kimodo__motion_follow');
  assert.match(long.unknown[0].closest[0].args, /path\*:string/);
  assert.ok(!names(s).includes('git_status'), 'a long conversation keeps its tool list');
  const short = s.open({ names: ['git_status', 'file_copy'] }, { cheap: true });
  assert.deepEqual([...short.direct].sort(), ['file_copy', 'git_status']);
  assert.ok(!short.tools);
  assert.ok(names(s).includes('file_copy'));
  assert.equal(s.open({ need: '复制文件' }).direct[0], 'file_copy');
  assert.equal(s.open({ server: 'crm' }).tools.length, 2);
  assert.equal(s.open({}).ok, false);
});

test('a tool gets its own schema when that is cheap or after a compaction, not in the middle of a long conversation', () => {
  const s = state(), before = names(s);
  for (let i = 0; i < 5; i++) for (const name of ['git_status', 'crm__export']) assert.deepEqual(s.used(name), []);
  assert.deepEqual(names(s), before, 'the schemas in front of the conversation stay the same');
  assert.deepEqual(s.settle().sort(), ['crm__export', 'git_status']);
  assert.deepEqual(s.settle(), []);
  assert.deepEqual(state().used('crm__export', { cheap: true }), ['crm__export']);
});

test('guessed parameters of an MCP tool come back instead of running', () => {
  const { routeToolCall } = srv.dispatchTestHooks;
  const s = state(), call = args => routeToolCall({ id: '1', name: 'tool_call', rawArgs: JSON.stringify({ name: 'find_customer', arguments: args }) }, s);
  const guessed = call({ query: 'x' });
  assert.match(guessed.problem.error, /did not run.*Missing: path.*Unknown: query/);
  assert.deepEqual(guessed.problem.tool.parameters.required, ['path']);
  assert.equal(call({ query: 'x' }).problem, undefined, 'the parameters are known now, so the server decides');
  assert.equal(call({ path: 'x' }).problem, undefined);
  assert.equal(call({ path: 'x' }).name, 'crm__find_customer');
  // The whole call wrapped once more, arguments as text, and parameters next to the name.
  for (const raw of [{ arguments: { name: 'find_customer', arguments: { path: 'x' } } }, { name: 'find_customer', arguments: '{"path":"x"}' }, { name: 'find_customer', path: 'x' }])
    assert.equal(routeToolCall({ id: '1', name: 'tool_call', rawArgs: JSON.stringify(raw) }, s).rawArgs, '{"path":"x"}');
});

test('a valid call is not taken for a guess', () => {
  const { routeToolCall } = srv.dispatchTestHooks;
  const row = parameters => ({ type: 'function', function: { name: 'crm__odd', description: 'd', parameters: { type: 'object', ...parameters } } });
  const run = (parameters, args) => routeToolCall({ id: '1', name: 'crm__odd', rawArgs: JSON.stringify(args) },
    srv.createToolLoadingState(base, 'hello', null, srv.buildOpenAiTools(base, null, {}).concat(row(parameters)), { crm__odd: { serverId: 'crm', toolName: 'odd' } })).problem;
  assert.equal(run({ properties: { q: { type: 'string' }, limit: { type: 'number', default: 10 }, cursor: { type: ['string', 'null'] } }, required: ['q', 'limit', 'cursor'] }, { q: 'a' }), undefined);
  assert.equal(run({ properties: { q: { type: 'string' } }, if: {}, then: {} }, { q: 'a', z: 1 }), undefined);
  assert.equal(run({ properties: { q: { type: 'string' } }, additionalProperties: true }, { q: 'a', z: 1 }), undefined);
  assert.match(run({ properties: { q: { type: 'string' } } }, { q: 'a', z: 1 }).error, /Unknown: z/);
});

test('a parameter a built-in tool does not have is renamed or named, never dropped without a word', async () => {
  const { routeToolCall } = srv.dispatchTestHooks, s = state();
  const call = (name, args) => { const tc = routeToolCall({ id: '1', name, rawArgs: JSON.stringify(args) }, s); return [JSON.parse(tc.rawArgs), tc.ignoredArguments]; };
  assert.deepEqual(call('file_search', { pattern: 'x', path: 'src' }), [{ pattern: 'x', root: 'src' }, undefined]);
  assert.deepEqual(call('tool_call', { name: 'file_search', arguments: { pattern: 'x', path: 'src' } }), [{ pattern: 'x', root: 'src' }, undefined]);
  assert.deepEqual(call('script_run', { code: '1', lang: 'python', force: true }), [{ code: '1', force: true, language: 'python' }, undefined]);
  assert.deepEqual(call('file_search', { pattern: 'x', root: 'a', path: 'b', fuzzy: 1 }), [{ pattern: 'x', root: 'a' }, ['path', 'fuzzy']]);
  assert.deepEqual(call('file_read', { path: 'a.txt', lineOffset: 1 }), [{ path: 'a.txt', lineOffset: 1 }, undefined]);
  const kept = JSON.stringify({ path: 'x', extra: 1 });
  assert.equal(routeToolCall({ id: '1', name: 'crm__find_customer', rawArgs: kept }, state('hello', { toolLoadingMode: 'full' })).rawArgs, kept, 'a connector checks its own parameters');
});

test('tool_open says so when nothing fits, and a real match still comes first', () => {
  const s = state(), need = text => s.open({ need: text });
  for (const text of ['渲染或预览 Excel 图表为图片或 PDF', '创建 Word docx 文档', 'create a Word document']) {
    const r = need(text);
    assert.deepEqual(r.tools, [], text); assert.match(r.note, /^No built-in tool does this: .*script_run.*python-docx.*office-automation/, text);
  }
  const mail = need('发送邮件');
  assert.deepEqual(mail.tools, []); assert.ok(mail.maybe.length); assert.match(mail.note, /No tool matches well.*script_run/);
  assert.doesNotMatch(state('hello', { allowCommandTools: false }).open({ need: '发送邮件' }).note, /script_run/);
  const first = r => (r.direct || []).concat((r.tools || []).map(t => t.name));
  for (const [text, name] of [['复制文件', 'file_copy'], ['把 PDF 转成文字', 'file_read'], ['打开 Word 文档', 'office_open'], ['take a screenshot', 'desktop_screenshot'], ['unzip an archive', 'archive_unzip']])
    assert.ok(first(need(text)).includes(name), text);
});

test('an MCP tool named like a built-in one is shown and reached by its full name', () => {
  const same = [tool('fs__git_status'), tool('fs__stat')], r = { fs__git_status: { serverId: 'fs', toolName: 'git_status' }, fs__stat: { serverId: 'fs', toolName: 'stat' } };
  const s = srv.createToolLoadingState(base, 'hello', null, srv.buildOpenAiTools(base, null, {}).concat(same), r);
  assert.match(s.directory(), /^- MCP fs: fs__git_status stat$/m);
  assert.equal(s.resolve('git_status').item.bridged, false);
  assert.deepEqual(s.open({ server: 'fs' }).tools.map(t => t.name), ['fs__git_status', 'stat']);
  // Another spelling of a built-in name would run the built-in tool as well.
  const spelled = ['web-search', 'file.read', 'Git-Diff', 'tool-call', 'web-lookup'], r2 = Object.fromEntries(spelled.map(n => ['fs__' + n, { serverId: 'fs', toolName: n }]));
  const other = srv.createToolLoadingState(base, 'hello', null, srv.buildOpenAiTools(base, null, {}).concat(spelled.map(n => tool('fs__' + n))), r2);
  const shown = other.open({ server: 'fs' }).tools.map(t => t.name);
  assert.deepEqual([...shown].sort(), ['fs__Git-Diff', 'fs__file.read', 'fs__tool-call', 'fs__web-search', 'web-lookup']);
  for (const name of shown) assert.equal(other.resolve(name).item.bridged, true, name);
});

test('a longer conversation keeps its tools whatever the next message says', () => {
  const tools = srv.buildOpenAiTools(base, null, {}).concat(bridged);
  const at = (message, historyTokens, key) => names(srv.createToolLoadingState(base, message, null, tools, route, key, { wide: true, historyTokens }));
  const first = at('hello', 0, 'long-1');
  assert.deepEqual(first.slice(0, 5), at('Fix the bug in this file, commit it to git', 0, 'long-2').slice(0, 5));
  assert.deepEqual(at('Delete the backup and commit to git', 60000, 'long-1'), first);
  assert.ok(at('Delete the backup and commit to git', 100, 'long-1').includes('file_delete'), 'a short one may still grow');
});

test('a call that cannot be matched never asks for approval', () => {
  const { routeToolCall } = srv.dispatchTestHooks;
  const go = (name, s = state()) => routeToolCall({ id: '1', name, rawArgs: '{"a":1}' }, s);
  assert.equal(go('file_copi').name, 'tool_call');
  assert.equal(go('export').name, 'tool_call', 'two servers have it');
  assert.equal(go('tool_load').name, 'tool_load', 'names from older conversations still work');
  assert.equal(go('script_run', state('hello', { allowCommandTools: false })).name, 'script_run', 'its own gate explains that it is off');
});

test('turn notes stay with their message, repeat nothing and leave when they no longer apply', async () => {
  const { placeTurnNotes, turnNote, dropStaleTurnNotes, keptTurnNotesText } = srv.dispatchTestHooks;
  const user = content => ({ role: 'user', content }), reply = { role: 'assistant', content: 'ok' };
  let history = [user('one')], turn = 1, valid;
  const memory = (text, more) => [text, { scope: 'm1', ...more }];
  const send = (notes, scope = 'm1') => placeTurnNotes({ sessionId: 'n', history, view: history, at: history.findLastIndex(m => m.role === 'user'), scope, turn, valid,
    append: (rows, text) => { rows[0] = { ...rows[0], content: rows[0].content + '\n\n' + text }; },
    notes: notes.map(n => Array.isArray(n) ? turnNote(...n) : turnNote(n)) }).filter(m => m.role === 'user').map(m => m.content);
  const next = text => { history.push(reply, user(text)); turn += 1; };
  assert.deepEqual(send(['rules', 'online', memory('memory A')]), ['one\n\nrules\nonline\nmemory A']);
  assert.doesNotMatch(JSON.stringify(history), /memory A|rules/, 'texts are not stored with the session');
  next('two');
  assert.deepEqual(send(['rules', 'online', memory('memory B')]), ['one\n\nrules\nonline\nmemory A', 'two\n\nmemory B']);
  assert.deepEqual(send(['rules', 'online', memory('memory B')]), ['one\n\nrules\nonline\nmemory A', 'two\n\nmemory B'], 'same bytes on every step');
  next('three');
  assert.deepEqual(send(['rules', 'online', memory('memory A')]), ['one\n\nrules\nonline\nmemory A', 'two\n\nmemory B', 'three\n\nmemory A'],
    'a check that comes back stands with the message it was made for');
  assert.equal(keptTurnNotesText('n', history, 'rules memory A'), 'memory B', 'what older messages carry counts for the size');
  next('four');
  assert.deepEqual(send(['rules', 'offline', memory('memory C', { scope: 'm2' })], 'm2'), ['one\n\nrules', 'two', 'three', 'four\n\noffline\nmemory C'],
    'changed state and the memory of another selection leave the old rows');
  history.splice(0, 2); next('five');
  assert.deepEqual(send(['rules', 'offline'], 'm2'), ['two', 'three', 'four\n\noffline\nmemory C', 'five\n\nrules'], 'what a compaction dropped is sent again');

  history = [user('a')];
  assert.deepEqual(send(['plan on', 'old ledger']), ['a\n\nplan on\nold ledger']);
  next('b');
  assert.deepEqual(send(['new ledger']), ['a', 'b\n\nnew ledger'], 'only the current ledger is sent');
  next('c');
  assert.deepEqual(send(['plan on']), ['a', 'b', 'c\n\nplan on'], 'a mode that is switched on again stands with the current message');

  history = [user('a')];
  send([memory('long', { once: turn }), memory('quoted', { sources: { entries: ['x'] } })]);
  next('b');
  assert.deepEqual(send([memory('new')]), ['a\n\nquoted', 'b\n\nnew'], 'a long note leaves after its turn');
  await dropStaleTurnNotes('n', async sources => sources.entries[0] !== 'x');
  assert.deepEqual(send([memory('new')]), ['a', 'b\n\nnew'], 'a deleted memory is taken out of older messages');
  next('c'); valid = n => n.text !== 'new';
  assert.deepEqual(send([]), ['a', 'b', 'c'], 'an expired one too');
});

test('a changed state note stays where it was sent and the new one follows, so the cached history is not paid again', () => {
  const { placeTurnNotes, turnNote, turnNoteSubject } = srv.dispatchTestHooks;
  const policy = language => srv.appendTurnPolicies('', { locale: language }, false).trim();
  const unknown = policy('auto'), chinese = policy('zh-CN'), skills = '<skill-index>\n- a\n</skill-index>', mode = name => `权限：当前是「${name}」模式。`;
  assert.notEqual(unknown, chinese);
  assert.deepEqual([unknown, mode('a'), 'Current capabilities: x', '工作目录：D:/a', skills, 'rules'].map(turnNoteSubject), ['language', 'permission', 'capabilities', 'folder', '', '']);
  const user = content => ({ role: 'user', content }), history = [user('one'), { role: 'assistant', content: 'ok' }];
  const send = (...notes) => placeTurnNotes({ sessionId: 'state', history, view: history, at: history.findLastIndex(m => m.role === 'user'), scope: 's', turn: history.length,
    append: (rows, text) => { rows[0] = { ...rows[0], content: rows[0].content + '\n\n' + text }; }, notes: notes.map(text => turnNote(text, false, turnNoteSubject(text))) }).map(m => m.content);
  const next = text => history.push(user(text), { role: 'assistant', content: 'ok' });
  const first = send('rules', mode('a'), unknown); next('two');
  const changed = send('rules', mode('a'), chinese);
  assert.deepEqual(changed.slice(0, 2), first, 'what was sent does not change');
  assert.match(changed[2], /^two\n\n\[Updated\. This replaces the earlier note[^\]]*\]\n<response-language-policy>[^]*use Chinese as the fallback/);
  assert.doesNotMatch(changed[2], /rules|权限/, 'only what changed');
  next('three');
  assert.deepEqual(send('rules', mode('a'), chinese), [...changed, 'three', 'ok'], 'the same bytes later on, and nothing is repeated');
  next('four');
  const back = send('rules', mode('b'), unknown);
  assert.deepEqual(back.slice(0, 6), [...changed, 'three', 'ok']);
  assert.equal(back[6].split('[Updated.').length, 3); assert.ok(back[6].endsWith(unknown) && back[6].includes(mode('b')), 'the newest note is the one in force, also when it is switched back');
  next('five');
  assert.ok(!send('rules', mode('b')).join().includes('response-language-policy'), 'a state that ended is taken out');
  next('six'); send('rules', mode('b'), skills); next('seven');
  assert.ok(!send('rules', mode('b')).join().includes('skill-index'), 'what must not be sent any more leaves the old messages');
});

test('who goes to another model and comes back finds the old messages as they were sent, and the other one too', () => {
  const { placeTurnNotes, turnNote, turnNoteSubject } = srv.dispatchTestHooks, mode = name => `权限：当前是「${name}」模式。`;
  const user = content => ({ role: 'user', content }), reply = { role: 'assistant', content: 'ok' }, history = [user('one'), reply];
  let was;
  const send = (route, ...notes) => { const out = placeTurnNotes({ sessionId: 'routes', history, view: history, at: history.findLastIndex(m => m.role === 'user'), scope: 's', turn: history.length, route, was,
    append: (rows, text) => { rows[0] = { ...rows[0], content: rows[0].content + '\n\n' + text }; }, notes: notes.map(text => turnNote(text, false, turnNoteSubject(text))) }).map(m => m.content); was = route; return out; };
  const next = text => history.push(user(text), reply), begins = (long, short) => assert.deepEqual(long.slice(0, short.length), short);
  // a: the rules stand in the message, and pictures are seen. b: the rules are in its system prompt, and it sees none.
  const a1 = send('a', 'rules', 'you see pictures', mode('x')); next('two');
  const b1 = send('b', 'you see no pictures', mode('x')); next('three');
  assert.equal(b1[0], 'one\n\n' + mode('x'), 'what does not hold for this model is not sent to it');
  const b2 = send('b', 'you see no pictures', mode('y')); begins(b2, b1); next('four');
  const a2 = send('a', 'rules', 'you see pictures', mode('y')); begins(a2, a1); next('five');
  assert.equal(a2.join().split('rules').length, 2, 'nothing is said twice');
  assert.ok(a2.join().lastIndexOf(mode('y')) > a2.join().lastIndexOf(mode('x')), 'the newest state stands last');
  const b3 = send('b', 'you see no pictures', mode('y')); begins(b3, b2); next('six');
  const a3 = send('a', 'you see pictures', mode('y'));
  assert.ok(!a3.join().includes('rules'), 'a rule that was switched off meanwhile does not come back');
  assert.doesNotMatch(JSON.stringify(history), /pictures/, 'the rows keep ids only');
});

test('a probe that says offline, or nothing yet, does not take a tool out of a conversation that has it', () => {
  const setUp = { ...base, searchBackend: { type: 'builtin' } }, online = { gitCli: true, network: { online: true } };
  const turn = (caps, held, more) => srv.createToolLoadingState({ ...setUp, ...more }, 'search the web, then commit with git', null, srv.buildOpenAiTools({ ...setUp, ...more }, caps, { held: new Set(held) }), {}, 'probe');
  const first = turn(online, []), sent = JSON.stringify(first.current()), names = first.frozenNames();
  assert.ok(names.includes('web_search') && names.includes('git_status'), names.join());
  for (const caps of [{ gitCli: true, network: { online: false } }, { gitCli: true, network: { online: null } }, { gitCli: false, network: { online: null }, provisional: true }, online])
    assert.equal(JSON.stringify(turn(caps, names).current()), sent, JSON.stringify(caps));
  assert.ok(!turn({ gitCli: true, network: { online: false } }, []).catalog.some(x => x.name === 'web_search'), 'a new conversation does not get it while offline');
  assert.ok(!turn(online, names, { searchBackend: { type: 'none' } }).catalog.some(x => x.name === 'web_search'), 'what the user switched off goes at once');
});

// The settings are put on the disk behind the back of the program. A turn remembers its engine there without waiting for it: when the
// turn was quicker than that, the late write brought back the settings of the turn before, with the address of a provider that is gone.
async function settings(config) {
  const file = path.join(process.env.RUYI_HOME, 'config.json');
  if (fs.existsSync(file)) await srv.mutateConfig(() => ({ abort: 'only waits for its turn' }));
  fs.mkdirSync(process.env.RUYI_HOME, { recursive: true }); fs.writeFileSync(file, JSON.stringify(config));
}
const historyCalls = req => req.messages.flatMap(m => m.tool_calls || []).map(c => c.function);
async function turn(script, options = {}) {
  const fake = await startFakeProvider({ rawToolCalls: true, handler(req) {
    const step = script[req.messages.filter(m => m.role === 'tool').length];
    return !req.stream || !step ? textFrames('done') : toolCallFrames(...step);
  } });
  const provider = { id: 'fake', baseUrl: fake.url, model: 'fake-model', contextWindow: 1000000 };
  const config = { defaultWorkspace: ws, workspaces: [{ path: ws, read: true, write: true, execute: true }], permissionMode: 'bypass',
    toolLoadingMode: 'auto', includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, enableMcpDropIn: false,
    desktopMcp: { enabled: false, autodetect: false }, toolbox: { autoDiscover: false }, providers: [provider], activeProvider: 'fake', ...options.config };
  await settings(config);
  try {
    const session = await srv.createSession({ title: 't', cwd: ws });
    const events = [];
    const result = options.helper
      ? await srv.runSubAgentCore({ parentSession: { id: session.id, cwd: ws }, provider, config: { ...srv.defaultConfig(), ...config }, task: 'Copy a.txt',
        toolTier: options.helper, maxIters: 6, onEvent: e => events.push(e), subagentId: 'sub', depth: 1 })
      : (await srv.runSessionTurn({ sessionId: session.id, message: 'hello', cwd: ws, source: 'http', onEvent: e => events.push(e) })).result;
    const asked = fake.requests.filter(r => r.stream);
    const last = asked.at(-1);
    return { result, events, asked, last, replies: last.messages.filter(m => m.role === 'tool').map(m => JSON.parse(m.content)) };
  } finally { await fake.close(); }
}

test('tool_call runs the real tool, shows its name and keeps the call of the model in the history', async () => {
  const at = n => path.join(ws, n);
  const { result, events, asked, last, replies } = await turn([
    ['tool_call', { name: 'file_copy', arguments: { from: at('a.txt'), to: at('b.txt') } }, 'c1'],
    ['file_move', { from: at('b.txt'), to: at('c.txt') }, 'c2'],
    ['tool_call', { name: 'file_copi', arguments: {} }, 'c3'],
    ['tool_call', { name: 'archive_zip', arguments: '{"nope":1}' }, 'c4'],
  ]);
  assert.equal(result.ok, true);
  assert.equal(fs.readFileSync(at('c.txt'), 'utf8'), 'one');
  assert.deepEqual(events.filter(e => e.type === 'tool_use').map(e => e.name), ['file_copy', 'file_move', 'tool_call', 'archive_zip']);
  assert.match(asked[0].messages[0].content, /Tool directory|工具名录/);
  assert.equal(asked[0].messages[0].content, last.messages[0].content, 'loading does not touch the prompt');
  for (const fn of historyCalls(last)) assert.ok(last.tools.some(t => t.function.name === fn.name), 'history names an offered tool: ' + fn.name);
  assert.deepEqual(replies[0].direct, ['file_copy']);
  assert.equal(replies[2].code, 'unknown-tool');
  assert.equal(replies[2].closest[0].name, 'file_copy');
  assert.equal(replies[3].ok, false);
  assert.match(replies[3].argsGuide, /\*:/);
});

test('the working folder note says when it is not a Git repository, and an ignored parameter is named in the reply', async () => {
  const note = r => JSON.stringify(r.last.messages).match(/(?:工作目录：|Current working directory: )[^\n]*?(?=\\n|"|<)/)[0];
  const plain = await turn([['file_search', { pattern: 'one', path: '.', fuzzy: true }, 'c1']]);
  assert.match(note(plain), /不是 Git 仓库|not a Git repository/);
  assert.doesNotMatch(plain.last.messages[0].content, /绝对 Windows 路径|absolute Windows path/, 'the folder is known, so names are relative');
  assert.deepEqual([plain.replies[0].matches.length > 0, plain.replies[0].ignoredArguments], [true, ['fuzzy']], JSON.stringify(plain.replies[0]).slice(0, 300));
  fs.mkdirSync(path.join(ws, '.git'));
  try { assert.doesNotMatch(note(await turn([])), /Git/); } finally { fs.rmdirSync(path.join(ws, '.git')); }
});

test('no tool schema offers or asks for absolute paths where relative ones work', () => {
  const tools = Object.fromEntries(srv.buildOpenAiTools(base, null, {}).map(t => [t.function.name, t.function]));
  for (const name of ['file_list', 'glob', 'project_snapshot']) assert.ok(!tools[name].parameters.properties.absolute, name);
  assert.doesNotMatch(JSON.stringify([tools.archive_zip, tools.archive_unzip, tools.data_profile, tools.http_download].map(t => t.parameters)), /绝对路径|absolute path/);
});

test('storing the interface language between two messages leaves everything that was sent as it was', async () => {
  const fake = await startFakeProvider({ handler: () => textFrames('done') });
  const provider = { id: 'fake', baseUrl: fake.url, model: 'fake-model', contextWindow: 1000000 };
  const store = locale => settings({ defaultWorkspace: ws,
    workspaces: [{ path: ws, read: true, write: true, execute: true }], permissionMode: 'bypass', includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, enableMcpDropIn: false,
    desktopMcp: { enabled: false, autodetect: false }, toolbox: { autoDiscover: false }, providers: [provider], activeProvider: 'fake', locale });
  try {
    await store('auto');
    const session = await srv.createSession({ title: 't', cwd: ws });
    const say = message => srv.runSessionTurn({ sessionId: session.id, message, cwd: ws, source: 'http', onEvent() {} });
    await say('hello'); await store('zh-CN'); await say('again');
    const [first, second] = fake.requests.filter(r => r.stream).map(r => r.messages);
    assert.match(first[1].content, /the interface language when it is known/);
    assert.deepEqual(second.slice(0, first.length), first);
    assert.match(second.at(-1).content, /replaces the earlier note[^]*use Chinese as the fallback/);
  } finally { await fake.close(); }
});

test('plan mode blocks tool_call by the tier of its target', async () => {
  const { replies } = await turn([['tool_call', { name: 'file_copy', arguments: { from: path.join(ws, 'a.txt'), to: path.join(ws, 'no.txt') } }, 'p1']],
    { config: { permissionMode: 'plan' } });
  assert.equal(replies[0].ok, false);
  assert.ok(!fs.existsSync(path.join(ws, 'no.txt')));
  const look = await turn([['tool_call', { name: 'git_status', arguments: {} }, 'p2']], { config: { permissionMode: 'plan' } });
  assert.doesNotMatch(JSON.stringify(look.replies[0]), /PLAN:/, 'reading is allowed before the plan');
});

test('a helper has the directory of its own tier and cannot reach beyond it', async () => {
  const copy = to => ['tool_call', { name: 'file_copy', arguments: { from: path.join(ws, 'a.txt'), to: path.join(ws, to) } }, 'h1'];
  const exec = await turn([copy('d.txt')], { helper: 'exec' });
  assert.equal(exec.result.ok, true, JSON.stringify(exec.result));
  assert.ok(fs.existsSync(path.join(ws, 'd.txt')));
  assert.ok(exec.asked[0].tools.length < 24);
  const read = await turn([copy('e.txt')], { helper: 'read' });
  assert.ok(!fs.existsSync(path.join(ws, 'e.txt')));
  assert.equal(read.replies[0].ok, false);
  assert.equal(read.result.ok, false, 'a helper that was refused does not report success');
  assert.equal(read.result.errorClass, 'permission_denied');
  assert.doesNotMatch(read.asked[0].messages[0].content, /file_copy/);
  const { intro, helperIntro } = srv.getPromptPack('zh-CN').toolProtocol;
  const system = r => r.asked[0].messages[0].content;
  assert.ok(system(read).includes(helperIntro.read) && !system(read).includes(intro), 'a read-only helper is not told that it can write');
  assert.ok(system(exec).includes(intro));
  assert.ok(system(exec).indexOf('本节点') > system(exec).indexOf('file_copy'), 'what differs between helpers comes after what they share');
});

test('a helper learns which tools it was not given', () => {
  const { helperToolLoading, unresolvedToolCall } = srv.dispatchTestHooks;
  const own = srv.buildOpenAiTools(base, null, { noAdaptiveMeta: true, tierFilter: 'read' });
  const s = helperToolLoading(base, 'x', own, [], route, [{ name: 'crm__find_customer', bridged: true, reason: 'needs exec' }]);
  assert.match(s.directory(), /not given: crm /);
  assert.equal(unresolvedToolCall({ name: 'find_customer' }, s, route).error, 'needs exec');
  assert.equal(s.open({ names: ['crm__find_customer'] }).unknown[0].refused, 'needs exec');
  assert.equal(s.open({ server: 'crm' }).error, 'needs exec', 'not: no such server');
});

// The first turn after a start is sent before the network probe has answered. "Not available now: web_search ..." was a
// note of its own: once the answer came it left the old message, and the provider read everything behind it again.
test('the network that comes and goes changes no message that was sent', () => {
  const { placeTurnNotes, turnNote, turnNoteSubject } = srv.dispatchTestHooks, config = srv.defaultConfig();
  const search = [{ type: 'function', function: { name: 'web_search' } }];
  for (const locale of ['zh-CN', 'en']) for (const cacheLayers of [false, true]) {
    const history = [];
    const turn = (online, tools) => {
      history.push({ role: 'user', content: 'm' + history.length });
      const caps = { network: { online }, binaries: { git: online === true, rg: false }, gitCli: online === true };
      const { notes } = srv.buildVolatileParts(null, tools, caps, { ...config, locale }, null, [], [], null, null, null, [], {}, { memoryTurnTail: true, cacheLayers, notes: true });
      return placeTurnNotes({ sessionId: 'net-' + locale + cacheLayers, history, view: history, at: history.length - 1, scope: 's', turn: history.length,
        append: (rows, text) => { rows[0] = { ...rows[0], content: rows[0].content + '\n\n' + text }; }, notes: notes.map(text => turnNote(text, false, turnNoteSubject(text))) }).map(m => m.content);
    };
    const unknown = turn(null, []), up = turn(true, search), down = turn(false, []), same = turn(false, []);
    assert.match(unknown[0], /web_fetch/); assert.match(up[1], /web_search/);
    assert.deepEqual(up.slice(0, 1), unknown, 'the first message stays when the network is found');
    assert.deepEqual(down.slice(0, 2), up, 'and both stay when it is lost');
    assert.match(down[2], /This replaces the earlier note[\s\S]*web_fetch/); assert.doesNotMatch(down[2], /proactively|应主动使用/);
    assert.deepEqual(same, [...down, 'm3'], 'no change, nothing to say');
  }
});

test('a milestone that is done and a playbook that becomes available change no message that was sent', () => {
  const { placeTurnNotes, turnNote, turnNoteSubject } = srv.dispatchTestHooks, config = srv.defaultConfig();
  for (const locale of ['zh-CN', 'en']) {
    const history = [], mission = status => ({ goal: 'g', milestones: [{ id: 'a', desc: 'first', status }] });
    const turn = (ledger, available) => {
      history.push({ role: 'user', content: 'm' + history.length });
      const cards = [{ id: 'weekly', title: 'Weekly', description: 'd', available }];
      const { notes } = srv.buildVolatileParts(null, [], {}, { ...config, locale }, null, [], [], ledger, null, null, cards, {}, { memoryTurnTail: true, notes: true });
      return placeTurnNotes({ sessionId: 'mission-' + locale, history, view: history, at: history.length - 1, scope: 's', turn: history.length,
        append: (rows, text) => { rows[0] = { ...rows[0], content: rows[0].content + '\n\n' + text }; }, notes: notes.map(text => turnNote(text, false, turnNoteSubject(text))) }).map(m => m.content);
    };
    const first = turn(mission('pending'), true), done = turn(mission('done'), false), ended = turn(null, false);
    assert.match(first[0], /<mission-ledger>/); assert.match(first[0], /<playbook-index>/);
    assert.equal(done[0], first[0], 'the first message stays');
    assert.equal(done[1].split('This replaces the earlier note').length, 3, 'both new states follow and say what they replace');
    assert.match(done[1], /<mission-ledger>[^]*✓/); assert.match(done[1], /<playbook-index>/);
    assert.ok(!ended.join().includes('mission-ledger'), 'a ledger that is gone leaves the old messages');
    assert.ok(ended.join().includes('playbook-index'));
  }
});
