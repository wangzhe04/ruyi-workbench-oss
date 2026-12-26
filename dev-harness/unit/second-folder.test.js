'use strict';
// A second folder for one thread (plan 171, 多1): which folders are never taken, what the file tools may do there, what holds in every permission mode,
// what Claude Code gets, and that nothing but the person's own choice opens it. Real functions, real folders, real junctions.
// The route and the page: second-folder.e2e.js, second-folder.browser.e2e.js.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-second-folder-'))), home = path.join(root, 'home'), data = path.join(root, 'data');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data));
const make = (...names) => { const at = path.join(root, ...names); fs.mkdirSync(at, { recursive: true }); return at; };
make('home'); make('data');
const S = loadServerInternals(['SecondFolder', 'SecondFolderHooks', 'guardFileToolPath', 'toolCall', 'openThread', 'loadSession', 'deleteSession', 'nativeWriteAlwaysAsks', 'cliWriteTarget', 'bridgedReadPathGate',
  'inferToolResources', 'authorizeRoute', 'getPromptPack', 'fileAllowedRoots', 'workspaceWriteRoots', 'registerWorkspaceAttribution', 'worksInFolders', 'otherWorkInFolder', 'AGENT_CLI_ADAPTERS', 'followClaudeRights', 'RUYI_EVENTS', 'claudeHelperRights',
  'createThreadWorkspace', 'turnNoteSubject', 'flushWorkbenchLogs', 'ThreadHooks', 'DesktopShell', 'RUNTIME', 'journalRollback']);
after(async () => { await S.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const F = S.SecondFolder, settings = (more = {}) => ({ defaultWorkspace: make('default'), permissionMode: 'default', allowOutsideWorkspace: false, workspaces: [], recentWorkspaces: [], privacyModeV1: 'off', ...more });
let count = 0;
async function thread(config = settings(), folder = true) {
  const n = ++count, main = make('t' + n, 'main'), second = make('t' + n, 'more'), session = await S.openThread({ by: 'user', title: 'T' + n, cwd: main });
  fs.writeFileSync(path.join(second, 'old.txt'), 'old');
  if (folder) await F.add(session.id, second);
  const ctx = (mode = 'default') => ({ session, sessionId: session.id, workingDir: main, config: { ...config, permissionMode: mode }, effectivePermissionMode: mode });
  return { session, main, second, config, ctx, may: async (file, mode, more = {}) => (await S.guardFileToolPath(file, ctx(mode), { tool: 'file_write', write: true, ...more })).ok };
}
const no = (folder, t, config = t.config) => F.objection(folder, t.session, config)?.code || '';

test('never a drive, a home folder, folders of Windows, of programs or of Ruyi, a network folder, and nothing that belongs to the thread already', async () => {
  const t = await thread(undefined, false), inside = make('t' + count, 'main', 'sub');
  assert.equal(no(path.parse(root).root, t), 'drive');
  for (const at of [home, path.dirname(home)]) assert.equal(no(at, t), 'home', at);
  for (const at of [make('home', '.ssh'), make('home', 'AppData', 'Roaming', 'x'), make('home', '.claude', 'skills'), data, make('data', 'sessions'), make('t' + count, 'repo', '.git', 'hooks')]) assert.equal(no(at, t), 'protected', at);
  if (process.platform === 'win32') for (const at of [process.env.SystemRoot, path.join(process.env.SystemRoot, 'Temp'), process.env.ProgramFiles]) assert.equal(no(at, t), 'protected', at);
  for (const at of ['\\\\server\\share\\x', '//server/share/x', '\\\\?\\UNC\\server\\share']) assert.equal(no(at, t), 'network', at);
  assert.deepEqual([no(t.main, t), no(inside, t), no(path.dirname(t.main), t), no(path.join(root, 'nothing'), t), no(path.join(t.second, 'old.txt'), t), no(t.second, t)], ['own', 'own', 'around', 'gone', 'gone', '']);
  // A link says nothing about where it leads: the place itself counts.
  for (const [name, target, code] of [['to-home', home, 'home'], ['to-data', data, 'protected'], ['to-main', t.main, 'own']]) { const link = path.join(root, name + count); fs.symlinkSync(target, link, 'junction'); assert.equal(no(link, t), code, name); }
});

test('as given it can be read and changed like the own folder, without a question each time; without it as before', async () => {
  const t = await thread(), none = await thread(undefined, false), file = path.join(t.second, 'new.txt'), write = { path: file, content: 'x' };
  assert.deepEqual([await t.may(file), await S.nativeWriteAlwaysAsks('file_write', write, t.ctx()), await S.cliWriteTarget({ file_path: file }, t.ctx(), 'cli_write')], [true, false, {}]);
  assert.deepEqual([await none.may(file), await S.nativeWriteAlwaysAsks('file_write', write, none.ctx()), await S.cliWriteTarget({ file_path: file }, none.ctx(), 'cli_write')], [false, true, { alwaysAsk: true }]);
  assert.equal((await S.guardFileToolPath(path.join(t.second, 'old.txt'), t.ctx(), { tool: 'file_read' })).ok, true);
  assert.equal((await S.guardFileToolPath(path.join(t.second, 'old.txt'), none.ctx(), { tool: 'file_read' })).ok, false, 'another thread may not');
  const beside = path.join(t.second + '-not', 'x.txt'); assert.equal(await t.may(beside), false, 'a name that only begins the same');
  // The floors inside it hold as everywhere. What Claude Code changes of git hooks is asked each time.
  for (const at of [['.git', 'hooks', 'pre-commit'], ['.mcp.json'], ['.claude', 'settings.json']]) assert.equal(await t.may(path.join(t.second, ...at), 'bypass'), false, at.join('/'));
  assert.deepEqual(await S.cliWriteTarget({ file_path: path.join(t.second, '.git', 'hooks', 'pre-commit') }, t.ctx(), 'cli_write'), { alwaysAsk: true, runs: true });
  assert.equal((await S.toolCall('file_write', write, t.ctx())).ok, true); assert.equal(fs.readFileSync(file, 'utf8'), 'x');
});

test('read only holds the file tools in every permission mode, also those of the desktop component; taking back a change still works', async () => {
  const t = await thread(settings({ allowOutsideWorkspace: true })), file = path.join(t.second, 'old.txt');
  await F.readOnly(t.session.id);
  for (const mode of ['default', 'acceptEdits', 'auto', 'bypass']) assert.equal(await t.may(file, mode), false, mode);
  for (const [name, args] of [['file_write', { path: file, content: 'x' }], ['file_edit', { path: file, oldText: 'old', newText: 'x' }], ['file_delete', { path: file }], ['file_delete', { path: t.second, recursive: true }], 
    ['file_move', { from: file, to: path.join(t.main, 'old.txt') }], ['file_move', { from: t.second, to: path.join(t.main, 'all') }], ['file_copy', { from: path.join(t.main, 'm.txt'), to: path.join(t.second, 'm.txt') }]]) {
    fs.writeFileSync(path.join(t.main, 'm.txt'), 'm');
    const said = await S.toolCall(name, args, t.ctx('bypass')); assert.notEqual(said.ok, true, name + JSON.stringify(args)); assert.match(JSON.stringify(said), /第二个文件夹|second folder/, name);
  }
  for (const name of ['write_file', 'delete_file']) assert.match((await S.bridgedReadPathGate('mcp__ai-computer-control__' + name, { path: file, content: 'x' }, t.ctx('bypass')))?.error || '', /second folder/, name);
  assert.match((await S.cliWriteTarget({ file_path: file }, t.ctx(), 'cli_write')).refusal?.error || '', /second folder/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'old');
  assert.equal((await S.toolCall('file_read', { path: file }, t.ctx())).ok, true); assert.equal((await S.toolCall('file_copy', { from: file, to: path.join(t.main, 'copy.txt') }, t.ctx())).ok, true);
  const box = make('t' + count, 'box'), inner = make('t' + count, 'box', 'fixed'), kept = await thread(settings(), false); fs.writeFileSync(path.join(inner, 'a.txt'), 'a'); await F.add(kept.session.id, inner);
  for (const chosen of ['edit', 'read']) { const said = await S.toolCall('file_delete', { path: box, recursive: true }, kept.ctx('bypass')); assert.notEqual(said.ok, true, chosen); assert.equal(fs.existsSync(path.join(inner, 'a.txt')), true, 'the folder itself is not deleted, like the own one'); await F.readOnly(kept.session.id); }
  assert.match((await S.bridgedReadPathGate('mcp__ai-computer-control__delete_file', { path: box, recursive: true }, kept.ctx('bypass')))?.error || '', /second folder/, 'nor with what lies around it');
  const link = path.join(t.main, 'link'); fs.symlinkSync(t.second, link, 'junction'); assert.equal(await t.may(path.join(link, 'x.txt'), 'bypass'), false, 'through a junction in the own folder');
  assert.equal((await S.guardFileToolPath(file, t.ctx(), { tool: 'checkpoint_rollback', write: true, rootSet: 'read' })).ok, true);
  await F.remove(t.session.id); const closed = { ...t.ctx(), config: settings() };
  assert.equal((await S.guardFileToolPath(file, closed, { tool: 'checkpoint_rollback', write: true, rootSet: 'read' })).ok, true, 'also after the folder was taken away');
  assert.equal((await S.guardFileToolPath(file, closed, { tool: 'file_read' })).ok, false, 'and only that');
});

test('what is switched off in the settings stays off', async () => {
  const t = await thread(), sub = make('t' + count, 'more', 'fixed'), rows = (...list) => settings({ workspaces: list.map(([at, off]) => ({ path: at, read: true, write: true, execute: true, [off]: false })) });
  const wide = path.dirname(t.second), look = config => { const { state, edit, off } = F.view(t.session, config); return [state, edit, off]; };
  const may = async (config, at, mode = 'bypass', more = {}) => (await S.guardFileToolPath(at, { ...t.ctx(mode), config: { ...config, permissionMode: mode } }, { tool: 'file_write', write: true, ...more })).ok;
  for (const at of [t.second, wide]) {
    assert.deepEqual(look(rows([at, 'write'])), ['ok', false, at]); for (const mode of ['default', 'auto', 'bypass']) assert.equal(await may(rows([at, 'write']), path.join(t.second, 'x'), mode), false, mode);
    assert.deepEqual(look(rows([at, 'read'])), ['closed', false, at]); assert.deepEqual(S.fileAllowedRoots(t.session, rows([at, 'read'])).includes(t.second), false);
  }
  assert.deepEqual([no(t.second, await thread(undefined, false), rows([wide, 'read'])), no(t.second, await thread(undefined, false), rows([sub, 'read']))], ['read_off', 'read_off'], 'a search there would read the inner one as well');
  assert.deepEqual([await may(rows([sub, 'write']), path.join(sub, 'x')), await may(rows([sub, 'write']), path.join(t.second, 'x'), 'default')], [false, true], 'one folder in it');
  assert.equal(await S.nativeWriteAlwaysAsks('file_write', { path: path.join(sub, 'x') }, { ...t.ctx(), config: rows([sub, 'write']) }), true);
  const run = await S.toolCall('powershell_run', { command: 'Get-Location', cwd: t.second }, { ...t.ctx('bypass'), config: { ...rows([t.second, 'execute']), permissionMode: 'bypass' } }); assert.match(run.error || '', /execute=false/);
});

test('gone, moved, or suddenly around the own folder: it counts for nothing, and the thread goes on', async () => {
  const t = await thread(), state = session => F.view(session || t.session, t.config).state, file = path.join(t.second, 'x.txt'), away = t.second + '-away';
  fs.renameSync(t.second, away); assert.equal(state(), 'gone'); assert.deepEqual([await t.may(file), await t.may(path.join(t.main, 'x.txt')), fs.existsSync(t.second)], [false, true, false]);
  const other = make('t' + count, 'other'); fs.symlinkSync(other, t.second, 'junction'); assert.equal(state(), 'moved'); assert.equal(await t.may(file), false, 'a junction was put in its place');
  fs.rmdirSync(t.second); fs.renameSync(away, t.second); assert.equal(state(), 'ok'); assert.equal(await t.may(file), true);
  await F.readOnly(t.session.id); const within = { ...t.session, cwd: make('t' + count, 'more', 'work') };
  assert.equal(state(within), 'inside'); assert.equal((await S.guardFileToolPath(path.join(within.cwd, 'x.txt'), { session: within, config: t.config, effectivePermissionMode: 'default' }, { tool: 'file_write', write: true })).ok, true, 'the own folder is never held');
  assert.deepEqual(F.forClaude(within, t.config, [t.second]), { dirs: [], deny: [] });
  const link = path.join(root, 'picked' + count), real = make('t' + count, 'real'); fs.symlinkSync(real, link, 'junction'); await F.add(t.session.id, link);
  assert.deepEqual([F.view(t.session, t.config).path, F.view(t.session, t.config).real, await t.may(path.join(link, 'x')), await t.may(path.join(real, 'x'))], [link, real, true, true]);
  fs.rmdirSync(link); fs.symlinkSync(home, link, 'junction'); assert.equal(await t.may(path.join(link, 'x')), false, 'the link leads elsewhere now: the folder that was given stays the same');
});

test('nobody inherits it: not a copy, not an import, not a field in the thread; a deleted thread leaves nothing', async () => {
  const t = await thread(), head = JSON.parse(fs.readFileSync(path.join(data, 'sessions', t.session.id + '.json'), 'utf8')); assert.doesNotMatch(JSON.stringify(head), /more/, 'it does not stand in the thread');
  const forged = { path: t.second, real: t.second, edit: true };
  const copy = await S.openThread({ by: 'user', title: 'copy', cwd: t.main, messages: [{ role: 'user', content: 'hi' }], secondFolder: forged, shape(made) { Object.assign(made, { secondFolder: forged, second: forged }); } });
  for (const by of ['steward', 'schedule']) { const other = await S.openThread({ by, title: by, cwd: t.main }); assert.equal(F.view(other, t.config), null, by); }
  assert.equal(F.view(copy, t.config), null); assert.equal(F.view(await S.loadSession(copy.id), t.config), null); assert.equal(S.workspaceWriteRoots(copy, t.config).includes(t.second), false);
  await S.deleteSession(t.session.id); await new Promise(go => setTimeout(go, 100)); assert.equal(JSON.stringify(JSON.parse(fs.readFileSync(F.store.filePath(), 'utf8'))).includes(t.session.id), false);
  // The file tools never write the list, as they never write a thread; and it is no thread itself.
  assert.equal((await S.guardFileToolPath(F.store.filePath(), copy && { session: copy, config: t.config, effectivePermissionMode: 'bypass' }, { tool: 'file_write', write: true })).ok, false);
});

test('a list that is damaged gives nobody anything and is kept; the next choice begins a new one', async () => {
  const t = await thread(), file = F.store.filePath(); fs.writeFileSync(file, '{"schema":1,"threads":{"' + t.session.id); F.store.invalidate();
  assert.equal(F.view(t.session, t.config), null); await F.add(t.session.id, t.second); assert.equal(F.view(t.session, t.config).edit, true); assert.ok(fs.readdirSync(path.dirname(file)).some(name => name.startsWith(path.basename(file) + '.corrupt')));
});

test('Claude Code: the folder with --add-dir, read only as a rule for its file tools, and a turn that runs hears of it at once', async () => {
  const t = await thread(), args = async () => (await S.AGENT_CLI_ADAPTERS.claude.buildArgs({ config: { permissionMode: 'bypass', includeWorkbenchMcp: false }, session: t.session, basePrompt: 'x', attachments: [], interactive: true, second: F.forClaude(t.session, t.config) }));
  assert.deepEqual(F.forClaude(t.session, t.config), { dirs: [t.second], deny: [] }); assert.doesNotMatch((await args()).join(' '), /Edit\(/);
  await F.readOnly(t.session.id);
  const { dirs, deny } = F.forClaude(t.session, t.config), named = process.platform === 'win32' ? '//' + t.second[0].toLowerCase() + t.second.slice(2).replaceAll('\\', '/') : '/' + t.second;
  assert.deepEqual([dirs, deny], [[t.second], [`Edit(${named}/**)`]]); assert.ok((await args())[(await args()).indexOf('--disallowedTools') + 1].endsWith(deny[0]));
  const odd = make('t' + count, 'old (1), [x]! 资料 & more'); await F.add(t.session.id, odd); await F.readOnly(t.session.id); assert.match(F.forClaude(t.session, t.config).deny[0], /\/old \?1\?\? \?x\?\? 资料 \? more\/\*\*\)$/, 'signs that mean something in a rule');
  // A turn that runs: read only and taken away reach it as rules; what it never had needs none.
  const said = [], rights = () => ({ mode: 'default', off: F.forClaude(t.session, t.config, [odd]).deny }), began = rights();
  const live = S.followClaudeRights({ events: S.RUYI_EVENTS, log() {}, id: () => 'c' + said.length }, { began, wanted: async () => rights(), write(message) { said.push(message.request.settings.permissions.deny); setImmediate(() => live.hear({ type: 'control_response', response: { request_id: message.request_id, subtype: 'success' } })); }, onMissed() { said.push('missed'); } });
  const heard = async n => { for (let i = 0; i < 100 && said.length < n; i++) await new Promise(go => setTimeout(go, 10)); return said[n - 1]; };
  await F.add(t.session.id, odd); assert.deepEqual(await heard(1), []); await F.readOnly(t.session.id); assert.deepEqual(await heard(2), began.off); await F.remove(t.session.id); const last = await heard(3); assert.deepEqual(last.map(rule => rule.slice(0, 5)), ['Edit(', 'Read(']); live.close();
});

test('a command that names the folder or starts there reserves it; the model is told in the language of the page', async () => {
  const t = await thread(), places = (args, name = 'powershell_run') => S.inferToolResources(name, args, null, t.main, 'exec', t.config, '', t.session).filter(spec => spec.type === 'workspace').map(spec => spec.target);
  const has = args => places(args).some(at => at.toLowerCase() === t.second.toLowerCase());
  assert.deepEqual([has({ command: `node make.js "${t.second}\\out"` }), has({ command: `node make.js ${t.second.replaceAll('\\', '/').toUpperCase()}` }), has({ command: 'node make.js', cwd: t.second }), has({ command: 'node make.js' }), has({ command: `node make.js ${t.second}2` })], [true, true, true, false, false]);
  assert.equal(S.inferToolResources('powershell_run', { command: `node x ${t.second}` }, null, t.main, 'exec', t.config).length, 1, 'no thread, no second folder');
  for (const locale of ['zh-CN', 'en-US']) { const words = S.getPromptPack(locale).toolProtocol, first = F.note(t.session, t.config, words); assert.ok(first.includes(t.second)); assert.equal(S.turnNoteSubject(first), 'second folder'); }
  const words = S.getPromptPack('en-US').toolProtocol; assert.match(F.note(t.session, t.config, words), /read and change/); await F.readOnly(t.session.id); assert.match(F.note(t.session, t.config, words), /read only/);
  fs.renameSync(t.second, t.second + '-x'); assert.equal(F.note(t.session, t.config, words), '');
});

test('while Claude Code works with a second folder, a thread that lives there does not take its changes for its own', async () => {
  const a = await thread(), b = await thread(undefined, false), over = S.registerWorkspaceAttribution(b.session.id, a.second, a.second);
  const plain = S.worksInFolders(a.session, a.main, a.config, ''); assert.equal(S.otherWorkInFolder(b.session.id, a.second), false, 'our own engine is seen call by call'); plain();
  const ended = S.worksInFolders(a.session, a.main, a.config, 'program'); assert.equal(S.otherWorkInFolder(b.session.id, a.second), true); ended(); over();
  await F.readOnly(a.session.id); const again = S.registerWorkspaceAttribution(b.session.id, a.second, a.second), looks = S.worksInFolders(a.session, a.main, a.config, 'program'); assert.equal(S.otherWorkInFolder(b.session.id, a.second), false, 'read only: it changes nothing there'); looks(); again();
});

test('the news about changed files goes both ways between a thread in the folder and one that has it as its second', async () => {
  const main = make('news', 'main'), more = make('news', 'more'), T = S.createThreadWorkspace({ io: fs, pathsApi: path, canonicalKey: at => at.toLowerCase(), withinRoot: (at, dir) => !path.relative(dir, at).startsWith('..') && !path.isAbsolute(path.relative(dir, at)), displayPath: at => at, fileTracker: () => () => ({}), rowHash: () => 'h',
    disclose: async values => ({ value: values, assert() {} }), newsOn: () => true, secondFolder: head => head.id === 'a' ? more : '' });
  const a = { id: 'a', createdAt: '1' }, b = { id: 'b', createdAt: '1' }, hears = async (head, cwd) => { const news = await T.hear(head, cwd); news?.done(); return news && news.rows.map(row => [row.path, row.op, row.folder]); };
  assert.deepEqual([await hears(a, main), await hears(b, more)], [null, null]);
  T.noteFiles('a', [{ file: path.join(more, 'x.txt'), op: 'modify' }, { file: path.join(main, 'own.txt'), op: 'modify' }]); T.noteFiles('b', [{ file: path.join(more, 'sub', 'y.txt'), op: 'create' }]);
  assert.deepEqual([await hears(b, more), await hears(a, main)], [[['x.txt', 'modify', undefined]], [['sub/y.txt', 'create', 'second']]]); assert.deepEqual([await hears(b, more), await hears(a, main)], [null, null], 'once');
  T.noteFiles('b', [{ file: path.join(more, 'z.txt'), op: 'create' }]); const news = await T.hear(a, main); assert.match(news.text, /"folder":"second" means/); news.done(); news.again(); assert.deepEqual(await hears(a, main), [['z.txt', 'create', 'second']]);
  T.forget('b'); T.forget('a'); assert.equal(await T.hear(a, main), null);
});
