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
  'createThreadWorkspace', 'runGit', 'claudeExtraDirs', 'turnNoteSubject', 'flushWorkbenchLogs', 'ThreadHooks', 'DesktopShell', 'RUNTIME', 'journalRollback', 'stewardImplThreadWorkspace', 'readSessionHeadResilient']);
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
  fs[process.platform === 'win32' ? 'rmdirSync' : 'unlinkSync'](t.second); fs.renameSync(away, t.second); assert.equal(state(), 'ok'); assert.equal(await t.may(file), true);
  await F.readOnly(t.session.id); const within = { ...t.session, cwd: make('t' + count, 'more', 'work') };
  assert.equal(state(within), 'inside'); assert.equal((await S.guardFileToolPath(path.join(within.cwd, 'x.txt'), { session: within, config: t.config, effectivePermissionMode: 'default' }, { tool: 'file_write', write: true })).ok, true, 'the own folder is never held');
  assert.deepEqual(F.forClaude(within, t.config, [t.second]), { dirs: [], deny: [] });
  const link = path.join(root, 'picked' + count), real = make('t' + count, 'real'); fs.symlinkSync(real, link, 'junction'); await F.add(t.session.id, link);
  assert.deepEqual([F.view(t.session, t.config).path, F.view(t.session, t.config).real, await t.may(path.join(link, 'x')), await t.may(path.join(real, 'x'))], [link, real, true, true]);
  fs[process.platform === 'win32' ? 'rmdirSync' : 'unlinkSync'](link); fs.symlinkSync(home, link, 'junction'); assert.equal(await t.may(path.join(link, 'x')), false, 'the link leads elsewhere now: the folder that was given stays the same');
});

test('the own folder moves into a read only one: only the own folder may be changed, in every permission mode; and a folder that is gone is not made anew', async () => {
  const t = await thread(), work = make('t' + count, 'more', 'work'), beside = make('t' + count, 'more', 'fixed'), look = (session, config = t.config) => { const { state, held, chosen } = F.view(session, config); return [state, held, chosen]; };
  const within = { ...t.session, cwd: work }, may = async (session, at, mode, config = t.config, more = {}) => (await S.guardFileToolPath(at, { session, config: { ...config, permissionMode: mode }, effectivePermissionMode: mode }, { tool: 'file_write', write: true, ...more })).ok;
  assert.deepEqual(look(within), ['inside', false, 'edit']); await F.readOnly(t.session.id); assert.deepEqual(look(within), ['inside', true, 'read']);
  for (const mode of ['default', 'acceptEdits', 'auto', 'bypass']) {
    assert.deepEqual([await may(within, path.join(work, 'x.txt'), mode), await may(within, path.join(t.second, 'old.txt'), mode), await may(within, path.join(beside, 'x.txt'), mode)], [true, false, false], mode);
    assert.equal(await may(within, t.second, mode, t.config, { whole: true }), false, 'nor with the whole of it');
  }
  const link = path.join(root, 'work' + count); fs.symlinkSync(work, link, 'junction'); assert.deepEqual([look({ ...within, cwd: link }), await may({ ...within, cwd: link }, path.join(work, 'x.txt'), 'bypass')], [['inside', true, 'read'], true], 'also when the own folder is a junction that leads in there');
  assert.deepEqual(look({ ...t.session, cwd: t.second }), ['own', undefined, 'read']); assert.equal(await may({ ...t.session, cwd: t.second }, path.join(t.second, 'old.txt'), 'default'), true, 'it is the own folder now');
  const around = { ...t.session, cwd: path.dirname(t.second) }; assert.deepEqual([look(around), await may(around, path.join(t.second, 'old.txt'), 'bypass')], [['ok', undefined, 'read'], false], 'the other way round it stays closed as a whole');
  // The model hears it; Claude Code is not given the folder, so what it asks about there is refused.
  for (const [locale, said] of [['zh-CN', /工作目录在它里面，可以改；里面别的地方不能改/], ['en-US', /working directory lies in it and may be changed, everything else in it may not/]]) assert.match(F.note(within, t.config, S.getPromptPack(locale).toolProtocol), said);
  assert.deepEqual(F.forClaude(within, t.config), { dirs: [], deny: [] }); const claude = { session: within, sessionId: within.id, config: t.config };
  assert.match((await S.cliWriteTarget({ file_path: path.join(t.second, 'old.txt') }, claude, 'cli_write')).refusal?.error || '', /second folder/); assert.deepEqual(await S.cliWriteTarget({ file_path: path.join(work, 'x.txt') }, claude, 'cli_write'), {});
  // Switched off in the settings: the same.
  const off = settings({ workspaces: [{ path: t.second, read: true, write: false, execute: true }] }); await F.add(t.session.id, t.second); assert.deepEqual(look(within, off), ['inside', true, 'edit']);
  for (const mode of ['default', 'bypass']) assert.deepEqual([await may(within, path.join(work, 'x.txt'), mode, off), await may(within, path.join(t.second, 'old.txt'), mode, off)], [true, false], mode);
  await F.readOnly(t.session.id); fs.renameSync(t.second, t.second + '-away'); assert.equal(await may(t.session, path.join(t.second, 'x.txt'), 'bypass'), false); assert.equal(await may(t.session, path.dirname(t.second), 'bypass', t.config, { whole: true }), true, 'what lies around a folder that is not there is free');
});

test('the steward moves the own folder into a closed one only when the person presses it', async () => {
  const t = await thread(), sub = make('t' + count, 'more', 'sub'), box = path.dirname(t.second), config = settings({ permissionMode: 'auto', stewardEnabledV1: true, workspaces: [{ path: box, read: true, write: true, execute: true }] });
  const move = async (to, ctx = {}) => { const { ok, error, reason } = await S.stewardImplThreadWorkspace({ sessionId: t.session.id, cwd: to }, ctx, config); return [ok, error, reason]; }, own = async () => (await S.readSessionHeadResilient(t.session.id)).cwd;
  await F.readOnly(t.session.id);
  for (const ctx of [{}, { trigger: 'user' }, { trigger: 'inbox', selfServe: true }]) for (const to of [sub, t.second]) assert.deepEqual(await move(to, ctx), [false, 'propose_required', 'second_folder_read_only'], JSON.stringify(ctx)); assert.equal(await own(), t.main);
  assert.equal((await move(make('t' + count, 'elsewhere')))[0], true, 'another place as before'); assert.equal((await move(sub, { trigger: 'user', userPressed: true }))[0], true); assert.equal(await own(), sub);
  assert.deepEqual(await move(make('t' + count, 'more', 'other')), [false, 'propose_required', 'second_folder_read_only'], 'and from there to the next place in it'); assert.equal((await move(make('t' + count, 'more', 'sub', 'deeper')))[0], true, 'what lies in the own folder is free already');
  await move(t.main); await F.add(t.session.id, t.second); assert.equal((await move(sub))[0], true, 'a folder that may be changed: as before');
});

test('a folder on another computer is not looked for: not the own one, not a row of the settings, not on a drive that may lead there, not through a link', async () => {
  const t = await thread(), third = ['Q:', 'R:', 'X:'].find(at => at[0] !== root[0] && !fs.existsSync(at + '\\')) || 'Q:', away = ['\\\\192.0.2.1\\share\\work', '//192.0.2.1/share/work', third + '\\work'];
  const link = path.join(root, 'to-share'); fs.symlinkSync(t.main, link, 'junction');   // played: it leads to the share
  const asked = [], real = fs.realpathSync.native, readlink = fs.readlinkSync, far = at => /^[\\/]{2}/.test(at) || at.toUpperCase().startsWith(third);
  const seen = at => { asked.push(String(at)); if (far(String(at)) || String(at).startsWith(link)) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); };
  fs.realpathSync.native = (at, ...more) => { seen(at); return real(at, ...more); }; fs.readlinkSync = (at, ...more) => { if (path.resolve(String(at)) === link) return away[0]; if (far(String(at))) seen(at); return readlink(at, ...more); };
  try {
    for (const cwd of process.platform === 'win32' ? [...away, path.join(link, 'work')] : [path.join(link, 'work')]) {
      const session = { ...t.session, cwd }, config = settings({ workspaces: [{ path: cwd, read: false, write: false, execute: true }, { path: path.join(t.second, 'fixed'), read: true, write: false, execute: true }] });
      asked.length = 0; assert.deepEqual([F.view(session, config).state, F.view(session, config).edit, F.root(session, config, true), F.objection(t.second, session, config)], ['ok', true, t.second, null], cwd);
      assert.equal(S.SecondFolderHooks.refuses(path.join(t.second, 'x'), session, config), ''); assert.match(S.SecondFolderHooks.refuses(path.join(t.second, 'fixed', 'x'), session, config), /fixed/); F.forClaude(session, config, [t.second, t.main]); F.note(session, config, S.getPromptPack('en-US').toolProtocol);
      assert.deepEqual(asked.filter(at => far(at) || at.startsWith(link)), [], cwd);
    }
  } finally { fs.realpathSync.native = real; fs.readlinkSync = readlink; }
});

test('git_commit does not store in a read only second folder, in the own one it does', async t2 => {
  const git = (cwd, ...args) => require('node:child_process').spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } });
  if (git(root, '--version').status !== 0) return t2.skip('no git');
  const t = await thread(); for (const at of [t.main, t.second]) { fs.writeFileSync(path.join(at, 'half.txt'), 'half'); for (const args of [['init', '-q'], ['config', 'user.name', 'a'], ['config', 'user.email', 'a@example.com']]) assert.equal(git(at, ...args).status, 0); }
  const commit = cwd => S.toolCall('git_commit', { cwd, message: 'by the model', addAll: true }, t.ctx('bypass')), count_ = at => git(at, 'log', '--oneline').stdout.trim().split('\n').filter(Boolean).length, inner = path.join(t.second, 'inner'); fs.mkdirSync(inner); fs.writeFileSync(path.join(inner, 'a.txt'), 'a');
  await F.readOnly(t.session.id); for (const at of [t.second, inner]) { const said = await commit(at); assert.equal(said.ok, false); assert.match(said.error, /second folder/); } assert.equal(count_(t.second), 0);
  assert.equal((await commit(undefined)).ok, true); assert.equal(count_(t.main), 1); await F.add(t.session.id, t.second); assert.equal((await commit(t.second)).ok, true); assert.equal(count_(t.second), 1);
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
  const shut = settings({ workspaces: [{ path: t.second, read: false, write: true, execute: true }] }); assert.deepEqual([F.view(t.session, shut).state, F.forClaude(t.session, shut)], ['closed', { dirs: [], deny }], 'reading switched off as well: read only stays');
  fs.renameSync(t.second, t.second + '-x'); assert.deepEqual(F.forClaude(t.session, t.config), { dirs: [], deny }, 'not there just now'); fs.renameSync(t.second + '-x', t.second); await F.add(t.session.id, t.second); assert.deepEqual(F.forClaude(t.session, shut), { dirs: [], deny: [] });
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

test('a background command that names the second folder works there until it ends, also in an open shell', { skip: process.platform !== 'win32' }, async t => {
  const a = await thread(), b = await thread(undefined, false), ctx = a.ctx('bypass'), shared = () => { const over = S.registerWorkspaceAttribution(b.session.id, a.second, a.second), said = S.otherWorkInFolder(b.session.id, a.second); over(); return said; };
  const until = async (what, want) => { for (let i = 0; i < 300 && shared() !== want; i++) await new Promise(go => setTimeout(go, 50)); assert.equal(shared(), want, what); };
  t.after(async () => { for (const shellId of ['sf1', 'sf2', 'sf3']) await S.toolCall('shell_kill', { shellId }, ctx).catch(() => {}); });
  const stop = path.join(root, 'stop' + count), waits = `while (-not (Test-Path '${stop}')) { Start-Sleep -Milliseconds 50 }`;
  assert.equal((await S.toolCall('shell_start', { shellId: 'sf1', command: waits }, ctx)).ok, true); assert.equal(shared(), false, 'one that does not name it');
  assert.equal((await S.toolCall('shell_start', { shellId: 'sf2', command: `${waits}; Set-Content '${path.join(a.second, 'report.js')}' x` }, ctx)).ok, true); assert.equal(shared(), true, 'it writes there, whenever it likes');
  fs.writeFileSync(stop, ''); await until('it has ended', false); assert.equal(fs.existsSync(path.join(a.second, 'report.js')), true);
  assert.equal((await S.toolCall('shell_start', { shellId: 'sf3' }, ctx)).ok, true); const send = input => S.toolCall('shell_send', { shellId: 'sf3', input, timeoutMs: 1000 }, ctx); assert.equal(shared(), false); fs.rmSync(stop);
  await send(`cd '${a.second}'`); await until('the prompt is back', false); await send(waits); assert.equal(shared(), true, 'the shell stands there by now'); fs.writeFileSync(stop, ''); await until('the next prompt', false);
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

test('a further folder of the settings that the second one does not allow to be changed is not given to Claude Code', async () => {
  const t = await thread(), sub = make('t' + count, 'more', 'sub'), other = make('t' + count, 'other'), around = path.dirname(t.second), link = path.join(root, 'extra' + count);
  fs.symlinkSync(sub, link, 'junction');
  const config = { permissionMode: 'acceptEdits', includeWorkbenchMcp: false, additionalDirectories: [t.second, sub, link, around, other] };
  const given = session => S.claudeExtraDirs(session, config, session.cwd);
  assert.deepEqual(given(t.session), config.additionalDirectories, 'may be changed: all of them');
  await F.readOnly(t.session.id);
  assert.deepEqual(given(t.session), [around, other], 'read only: what is around it stays, the rule for the folder holds there');
  const work = make('t' + count, 'more', 'work'), ownSub = make('t' + count, 'more', 'work', 'lib'); config.additionalDirectories.push(ownSub);
  assert.deepEqual(given({ ...t.session, cwd: work }), [other, ownSub], 'the own folder lies in it: there is no rule, so what takes it along is left out as well');
  // Claude Code reads a leading ~ as the home folder.
  const kunde = make('home', 'kunde' + count), name = path.basename(kunde);
  await F.add(t.session.id, kunde); config.additionalDirectories = ['~/' + name, ...(process.platform === 'win32' ? ['~\\' + name] : []), '~', other];
  assert.deepEqual(given(t.session), config.additionalDirectories, 'may be changed: all of them');
  await F.readOnly(t.session.id);
  assert.deepEqual(given(t.session), ['~', other], 'read only: written with ~ it is left out like the full path');
});

test('a commit does not take along what is read only: addAll and a commit without names are refused, named files of the own folder go in', { skip: process.platform !== 'win32' }, async () => {
  const t = await thread(), git = (...args) => S.runGit(['-C', t.second, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], t.second, 30000, { commits: true });
  const own = make('t' + count, 'more', 'draft'), ctx = { ...t.ctx('bypass'), session: { ...t.session, cwd: own }, workingDir: own };
  for (const args of [['init', '-q'], ['config', 'user.name', 't'], ['config', 'user.email', 't@t']]) await git(...args);
  fs.writeFileSync(path.join(t.second, 'contract.txt'), 'signed'); await git('add', '.'); await git('commit', '-qm', 'a');
  fs.writeFileSync(path.join(t.second, 'contract.txt'), 'half changed'); fs.writeFileSync(path.join(own, 'text.txt'), 'text');
  const commit = args => S.toolCall('git_commit', { message: 'm', ...args }, ctx), files = async () => (await git('show', '--name-only', '--format=', 'HEAD')).stdout.trim().split(/\s+/);
  await F.readOnly(t.session.id);
  for (const args of [{ addAll: true }, {}, { paths: ['../contract.txt'] }, { paths: ['text.txt', '..'] }, { paths: [':/'] }, { paths: ['*.txt'] }]) {
    const said = await commit(args); assert.equal(said.ok, false, JSON.stringify(args)); assert.match(said.error, /nothing was committed/, JSON.stringify(args));
  }
  assert.equal((await git('log', '--format=%s')).stdout.trim(), 'a'); assert.equal((await git('diff', '--cached', '--name-only')).stdout.trim(), '', 'and nothing was staged');
  assert.equal((await commit({ paths: ['text.txt'] })).ok, true); assert.deepEqual(await files(), ['draft/text.txt']);
  // [ ] stand in real names too: an existing file of that name is that file, not a pattern (i.txt would match it). Without such a file it stays a pattern.
  fs.mkdirSync(path.join(own, '[slug]')); for (const name of ['[id].txt', 'i.txt', '[slug]/page.txt']) fs.writeFileSync(path.join(own, name), 'x');
  for (const name of ['[t]ext.txt', '../[c]ontract.txt', '[slug]']) assert.equal((await commit({ paths: [name] })).ok, false, name);
  assert.equal((await commit({ paths: ['[id].txt', '[slug]\\page.txt'] })).ok, true); assert.deepEqual((await files()).sort(), ['draft/[id].txt', 'draft/[slug]/page.txt']);
  fs.rmSync(path.join(own, 'i.txt'));
  // May be changed again: as before.
  await F.add(t.session.id, t.second); ctx.session = t.session; ctx.workingDir = t.main;
  assert.equal((await S.toolCall('git_commit', { message: 'all', addAll: true, cwd: t.second }, ctx)).ok, true); assert.deepEqual(await files(), ['contract.txt']);
});
