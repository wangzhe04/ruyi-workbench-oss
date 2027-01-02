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
  'inferToolResources', 'shellWorks', 'shellRests', 'authorizeRoute', 'getPromptPack', 'fileAllowedRoots', 'workspaceWriteRoots', 'registerWorkspaceAttribution', 'worksInFolders', 'otherWorkInFolder', 'AGENT_CLI_ADAPTERS', 'followClaudeRights', 'RUYI_EVENTS', 'claudeHelperRights',
  'createThreadWorkspace', 'runGit', 'claudeExtraDirs', 'addDirArgs', 'claudeFolderRules', 'turnNoteSubject', 'flushWorkbenchLogs', 'ThreadHooks', 'handleSessionApiRoutes', 'DesktopShell', 'PrivacyRecipientHooks', 'RUNTIME', 'journalRollback', 'stewardImplThreadWorkspace', 'readSessionHeadResilient']);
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
    const said = await S.toolCall(name, args, t.ctx('bypass')); assert.notEqual(said.ok, true, name + JSON.stringify(args)); assert.match(JSON.stringify(said), /加的文件夹|additional folder/, name);
  }
  for (const name of ['write_file', 'delete_file']) assert.match((await S.bridgedReadPathGate('mcp__ai-computer-control__' + name, { path: file, content: 'x' }, t.ctx('bypass')))?.error || '', /additional folder/, name);
  assert.match((await S.cliWriteTarget({ file_path: file }, t.ctx(), 'cli_write')).refusal?.error || '', /additional folder/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'old');
  assert.equal((await S.toolCall('file_read', { path: file }, t.ctx())).ok, true); assert.equal((await S.toolCall('file_copy', { from: file, to: path.join(t.main, 'copy.txt') }, t.ctx())).ok, true);
  const box = make('t' + count, 'box'), inner = make('t' + count, 'box', 'fixed'), kept = await thread(settings(), false); fs.writeFileSync(path.join(inner, 'a.txt'), 'a'); await F.add(kept.session.id, inner);
  for (const chosen of ['edit', 'read']) { const said = await S.toolCall('file_delete', { path: box, recursive: true }, kept.ctx('bypass')); assert.notEqual(said.ok, true, chosen); assert.equal(fs.existsSync(path.join(inner, 'a.txt')), true, 'the folder itself is not deleted, like the own one'); await F.readOnly(kept.session.id); }
  assert.match((await S.bridgedReadPathGate('mcp__ai-computer-control__delete_file', { path: box, recursive: true }, kept.ctx('bypass')))?.error || '', /additional folder/, 'nor with what lies around it');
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
  assert.deepEqual(F.forClaude(within, t.config, [t.second]), { dirs: [], deny: [], hold: true, bare: true }, 'no rule can leave out the own folder: Claude Code asks Ruyi (05a)');
  const link = path.join(root, 'picked' + count), real = make('t' + count, 'real'); fs.symlinkSync(real, link, 'junction'); await F.remove(t.session.id, t.second); await F.add(t.session.id, link);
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
  assert.deepEqual(F.forClaude(within, t.config), { dirs: [], deny: [], hold: true, bare: true }); const claude = { session: within, sessionId: within.id, config: t.config };
  assert.match((await S.cliWriteTarget({ file_path: path.join(t.second, 'old.txt') }, claude, 'cli_write')).refusal?.error || '', /additional folder/); assert.deepEqual(await S.cliWriteTarget({ file_path: path.join(work, 'x.txt') }, claude, 'cli_write'), {});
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
  await F.readOnly(t.session.id); for (const at of [t.second, inner]) { const said = await commit(at); assert.equal(said.ok, false); assert.match(said.error, /additional folder/); } assert.equal(count_(t.second), 0);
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
  const shut = settings({ workspaces: [{ path: t.second, read: false, write: true, execute: true }] }); assert.deepEqual([F.view(t.session, shut).state, F.forClaude(t.session, shut)], ['closed', { dirs: [], deny, hold: true }], 'reading switched off as well: read only stays');
  fs.renameSync(t.second, t.second + '-x'); assert.deepEqual(F.forClaude(t.session, t.config), { dirs: [], deny, hold: true }, 'not there just now'); fs.renameSync(t.second + '-x', t.second); await F.add(t.session.id, t.second); assert.deepEqual(F.forClaude(t.session, shut), { dirs: [], deny: [] });
  const odd = make('t' + count, 'old (1), [x]! 资料 & more'); await F.add(t.session.id, odd); await F.readOnly(t.session.id, odd); assert.match(F.forClaude(t.session, t.config).deny[0], /\/old \\\(1\\\), \\\[x\\\]! 资料 & more\/\*\*\)$/, 'brackets mean something in a rule');
  // A turn that runs: read only and taken away reach it as rules; what it never had needs none.
  const said = [], rights = () => ({ mode: 'default', off: F.forClaude(t.session, t.config, [odd]).deny }), began = rights();
  const live = S.followClaudeRights({ events: S.RUYI_EVENTS, log() {}, id: () => 'c' + said.length }, { began, wanted: async () => rights(), write(message) { said.push(message.request.settings.permissions.deny); setImmediate(() => live.hear({ type: 'control_response', response: { request_id: message.request_id, subtype: 'success' } })); }, onMissed() { said.push('missed'); } });
  const heard = async n => { for (let i = 0; i < 100 && said.length < n; i++) await new Promise(go => setTimeout(go, 10)); return said[n - 1]; };
  await F.add(t.session.id, odd); assert.deepEqual(await heard(1), []); await F.readOnly(t.session.id, odd); assert.deepEqual(await heard(2), began.off); await F.remove(t.session.id, odd); const last = await heard(3); assert.deepEqual(last.map(rule => rule.slice(0, 5)), ['Edit(', 'Read(']); live.dispose();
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

test('with several folders the news says in which one, and threads with many folders do not push the others out', async () => {
  const main = make('news2', 'main'), dirs = Array.from({ length: 200 }, (_, i) => make('news2', 'f' + i)), heads = ['a', 'b', 'c'].map(id => ({ id, createdAt: '1' }));
  const T = S.createThreadWorkspace({ io: fs, pathsApi: path, canonicalKey: at => at.toLowerCase(), withinRoot: (at, dir) => !path.relative(dir, at).startsWith('..') && !path.isAbsolute(path.relative(dir, at)), displayPath: at => at, fileTracker: () => () => ({}), rowHash: () => 'h',
    disclose: async values => ({ value: values, assert() {} }), newsOn: () => true, secondFolder: head => heads.includes(head) ? dirs : '' });
  const quiet = { id: 'quiet', createdAt: '1' }; assert.equal(await T.hear(quiet, main), null);
  for (const head of heads) assert.equal(await T.hear(head, main), null);
  T.noteFiles('b', [{ file: path.join(dirs[7], 'x.txt'), op: 'modify' }, { file: path.join(main, 'y.txt'), op: 'modify' }]);
  assert.deepEqual((await T.hear(quiet, main))?.rows.map(row => row.path), ['y.txt'], 'it is still listened to');
  const news = await T.hear(heads[0], main), row = news.rows.find(one => one.path === 'x.txt'); assert.match(String(row.folder), /f7/); assert.match(news.text, /"folder" names the additional folder/);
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
  await F.readOnly(t.session.id, kunde);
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

test('the old row becomes one ordered grant, and a 3.5 reader gets no new rights: read only still holds there', async () => {
  const t = await thread(undefined, false), id = t.session.id, file = F.store.filePath();
  const old = { path: t.second, real: t.second, edit: false, at: 'old', earlier: [t.main] };
  const store = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { schema: 1, threads: {} };
  store.threads[id] = old;
  fs.writeFileSync(file, JSON.stringify(store)); F.store.invalidate();
  assert.deepEqual(F.views(t.session, t.config).map(row => [row.path, row.edit]), [[t.second, false]]);
  const other = make('migration', 'more');
  await F.add(id, other);
  const kept = JSON.parse(fs.readFileSync(file, 'utf8')).threads[id];
  assert.deepEqual(kept.folders.map(row => [row.path, row.edit]), [[t.second, false], [other, true]]);
  assert.deepEqual(kept.earlier, [t.main]);
  // 3.5 reads the four fields beside the list: one folder, the read only one if there is any, or its file tools could write there. What it writes has no list.
  const old35 = () => { const { path: at, real, edit } = JSON.parse(fs.readFileSync(file, 'utf8')).threads[id]; return [at, real, edit]; };
  assert.deepEqual(old35(), [t.second, t.second, false]);
  await F.add(id, t.second); assert.deepEqual(old35(), [t.second, t.second, true]);
  await F.readOnly(id, other); assert.deepEqual(old35(), [other, other, false]);
  const back = JSON.parse(fs.readFileSync(file, 'utf8')); delete back.threads[id].folders; fs.writeFileSync(file, JSON.stringify(back)); F.store.invalidate();
  assert.deepEqual(F.views(t.session, t.config).map(row => [row.path, row.edit]), [[other, false]], 'changed there, read here again: the one it knew');
  await F.remove(id, other); assert.deepEqual(old35(), [undefined, undefined, undefined]);
});

test('with 200 folders a tool call looks only at those it is about', async () => {
  const t = await thread(undefined, false), all = make('t' + count, 'all'), many = Array.from({ length: 200 }, (_, i) => make('t' + count, 'all', 'f' + i)), last = many.at(-1);
  await F.add(t.session.id, many); await F.readOnly(t.session.id, many[0]); assert.equal(F.views(t.session, t.config).length, 200);
  const native = fs.realpathSync.native, lstat = fs.lstatSync, asked = new Set(), seen = at => { const [name] = path.relative(all, String(at)).split(path.sep); if (/^f\d+$/.test(name)) asked.add(name); };
  const command = at => S.inferToolResources('powershell_run', { command: `node make.js ${at}` }, null, t.main, 'exec', t.config, '', t.session).length;
  const gates = { file_write: at => S.guardFileToolPath(at, t.ctx('bypass'), { tool: 'file_write', write: true }), file_read: at => S.guardFileToolPath(at, t.ctx(), { tool: 'file_read' }), asks: at => S.nativeWriteAlwaysAsks('file_write', { path: at, content: 'x' }, t.ctx()),
    claude: at => S.cliWriteTarget({ file_path: at }, t.ctx(), 'cli_write'), desktop: at => S.bridgedReadPathGate('mcp__ai-computer-control__delete_file', { path: at }, t.ctx('bypass')), command };
  fs.realpathSync.native = (at, ...more) => { seen(at); return native(at, ...more); }; fs.lstatSync = (at, ...more) => { seen(at); return lstat(at, ...more); };
  try {
    for (const [name, gate] of Object.entries(gates)) for (const [dir, want] of [[t.main, []], [last, ['f199']], [many[0], ['f0']]]) { asked.clear(); await gate(path.join(dir, 'x.txt')); assert.deepEqual([...asked].filter(at => !want.includes(at)), [], name + ' ' + dir); }
  } finally { fs.realpathSync.native = native; fs.lstatSync = lstat; }
  assert.deepEqual([await t.may(path.join(last, 'x.txt')), await t.may(path.join(many[0], 'x.txt'), 'bypass'), command(last), command('x')], [true, false, 2, 1]);
});

test('the conversation goes on elsewhere: a read only folder that stays behind still holds what lay in both; switched off in the settings is not made read only', async () => {
  const t = await thread(undefined, false), box = make('t' + count, 'box'), inner = make('t' + count, 'box', 'inner'), link = path.join(root, 'box' + count); fs.symlinkSync(box, link, 'junction');
  const off = settings({ workspaces: [{ path: t.second, read: true, write: false, execute: true }] });
  await F.add(t.session.id, [link, inner, t.second]); await F.readOnly(t.session.id, link);
  assert.deepEqual(F.views(t.session, off).map(row => [row.state, row.edit]), [['ok', false], ['ok', false], ['ok', false]]);
  fs[process.platform === 'win32' ? 'rmdirSync' : 'unlinkSync'](link); fs.symlinkSync(make('t' + count, 'other'), link, 'junction');   // it leads elsewhere now: it does not go along
  assert.equal(await t.may(path.join(inner, 'x.txt'), 'bypass'), false);
  const next = await thread(undefined, false); assert.equal(await S.SecondFolderHooks.carry(t.session, next.session, off), path.basename(link));
  assert.deepEqual(F.views(next.session, t.config).map(row => [row.path, row.edit]), [[inner, false], [t.second, true]]);
  assert.equal(await next.may(path.join(inner, 'x.txt'), 'bypass'), false);
});

test('a command names the folder it means: not one whose name goes on beside it, and from the place where it begins', { skip: process.platform !== 'win32' }, async () => {
  const t = await thread(undefined, false), [app, copy, tools] = ['app', 'app - Copy', 'tools'].map(name => make('t' + count, 'all', name)); await F.add(t.session.id, [app, copy, tools]);
  const reserves = (command, cwd = '') => S.inferToolResources('powershell_run', { command, ...(cwd ? { cwd } : {}) }, null, t.main, 'exec', t.config, '', t.session).filter(spec => spec.type === 'workspace').map(spec => spec.target.toLowerCase());
  const named = (command, cwd) => [app, copy, tools].filter(at => reserves(command, cwd).includes(at.toLowerCase())).map(at => path.basename(at));
  assert.deepEqual([named(`del "${copy}\\a.txt"`), named(`del "${app}\\a.txt"`), named(`copy "${app}\\a.txt" "${copy}\\a.txt"`), named('del "..\\all\\app - Copy\\a.txt"')], [['app - Copy'], ['app'], ['app', 'app - Copy'], ['app - Copy']]);
  assert.deepEqual(named('node make.js ..\\tools\\out.js', app), ['app', 'tools'], 'relative to where the command begins'); assert.deepEqual(named('node make.js ..\\tools\\out.js'), [], 'from the own folder that is another place');
});

test('many folders leave room on the command line of Claude Code', () => {
  const dirs = Array.from({ length: 600 }, (_, i) => 'C:\\projects\\a folder with a longer name ' + i), line = args => args.reduce((sum, one) => sum + one.length + (one.includes(' ') ? 3 : 1), 0);
  assert.equal(S.addDirArgs(dirs, 0).length, 1200, 'no limit there'); assert.deepEqual(S.addDirArgs(dirs.slice(0, 3), 7900), dirs.slice(0, 3).flatMap(dir => ['--add-dir', dir]));
  for (const budget of [7900, 32000]) { const args = S.addDirArgs(dirs, budget); assert.ok(line(args) <= budget / 2 && line(args) > budget / 2 - 400, budget + ': ' + line(args)); assert.deepEqual(args.filter((_, i) => i % 2), dirs.slice(0, args.length / 2), 'the first ones, in their order'); }
});

test('a hundred read only folders: the command that starts Claude Code stays short, and the rules stand in a file that nobody else may change', async () => {
  const t = await thread(undefined, false), many = Array.from({ length: 100 }, (_, i) => make('t' + count, 'all', 'a folder with a longer name ' + i)), limit = 7900, file = path.join(data, 'generated', `workbench.mcp.${t.session.id}-folders.json`);
  await F.add(t.session.id, many); const given = JSON.parse(fs.readFileSync(F.store.filePath(), 'utf8')); for (const row of given.threads[t.session.id].folders) row.edit = false; fs.writeFileSync(F.store.filePath(), JSON.stringify(given)); F.store.invalidate();
  const rules = F.forClaude(t.session, t.config), start = async second => { const args = await S.AGENT_CLI_ADAPTERS.claude.buildArgs({ config: { permissionMode: 'bypass', includeWorkbenchMcp: false }, session: t.session, basePrompt: 'x', attachments: [], interactive: true, second }); return [...args, '--add-dir', t.main, ...S.addDirArgs(second.dirs, limit)]; };
  const length = args => args.reduce((sum, one) => sum + one.length + 3, 0), asked = await S.claudeFolderRules(rules, t.session.id, limit), args = await start(asked);
  assert.equal(rules.deny.length, 100); assert.ok(length(await start(rules)) > 8191, 'as it was'); assert.ok(length(args) < limit - 2000, 'room for the rest: ' + length(args));
  assert.equal(args[args.indexOf('--settings') + 1], file); const inFile = JSON.parse(fs.readFileSync(file, 'utf8')).permissions.deny, lock = inFile.slice(100); assert.deepEqual(inFile.slice(0, 100), rules.deny);
  assert.ok(lock.length && lock.every(rule => /^Edit\(.*\/generated\/\*\*\)$/.test(rule)), 'Claude Code reads the file again while it runs: it may not write into it either'); assert.doesNotMatch(args.join(' '), /Edit\(/);
  assert.deepEqual(asked.deny, rules.deny, 'what a running turn is compared with stays the whole list');
  for (const write of [true, false]) assert.equal((await S.guardFileToolPath(file, t.ctx('bypass'), { tool: 'file_write', write })).ok, false);
  const few = { dirs: [], deny: rules.deny.slice(0, 2) }; assert.deepEqual(await S.claudeFolderRules(few, 'few', limit), { ...few, line: few.deny, args: [] }); assert.deepEqual((await S.claudeFolderRules(rules, 'free', 0)).line, rules.deny, 'no limit there');
  // Claude Code takes one settings file: with one of the user's own nothing is lost in silence.
  for (const own of [['--settings', 'x.json'], ['--settings=x.json']]) { await assert.rejects(S.claudeFolderRules(rules, 'own', limit, own), /100 处设成了只看[^]*--settings[^]*100 places/); assert.deepEqual((await S.claudeFolderRules({ dirs: [], deny: rules.deny.slice(0, 14) }, 'own', limit, own)).args, []); }
  assert.equal(fs.existsSync(path.join(data, 'generated', 'workbench.mcp.few-folders.json')), false); await S.deleteSession(t.session.id); assert.equal(fs.existsSync(file), false, 'gone with the thread');
});

test('a folder picked through a link or a drive letter of its own is held for Claude Code under that name too, and what lies in it', async () => {
  const t = await thread(undefined, false), box = make('t' + count, 'box'), inner = make('t' + count, 'box', 'inner'), link = path.join(root, 'named' + count); fs.symlinkSync(box, link, 'junction');
  const named = at => `Edit(${process.platform === 'win32' ? '//' + at[0].toLowerCase() + at.slice(2).replaceAll('\\', '/') : '/' + at}/**)`, deny = config => F.forClaude(t.session, config || t.config).deny.sort();
  await F.add(t.session.id, [link, inner]); await F.readOnly(t.session.id, inner); assert.deepEqual(deny(), [inner, path.join(link, 'inner')].map(named).sort());
  await F.add(t.session.id, inner); assert.deepEqual(deny(), []); assert.deepEqual(deny(settings({ workspaces: [{ path: inner, read: true, write: false, execute: true }] })), [inner, path.join(link, 'inner')].map(named).sort(), 'switched off in the settings');
  await F.remove(t.session.id, inner); await F.add(t.session.id, link); const began = F.forClaude(t.session, t.config); assert.deepEqual([began.dirs, began.deny], [[box], []]);
  await F.readOnly(t.session.id, link); assert.deepEqual(deny(), [box, link].map(named).sort());
  await F.remove(t.session.id, link); const gone = F.forClaude(t.session, t.config, began.dirs, began.named).deny; for (const at of [box, link]) for (const tool of ['Edit', 'Read']) assert.ok(gone.includes(named(at).replace('Edit', tool)), 'taken away while it runs: ' + tool + ' ' + at);
});

test('the desktop component opens a name as Windows does: no way of writing it leads into a read only folder', { skip: process.platform !== 'win32' }, async () => {
  const t = await thread(), drive = t.second[0], rest = t.second.slice(3), held = async (at, tool = 'write_file') => /additional folder/.test((await S.bridgedReadPathGate('mcp__ai-computer-control__' + tool, { path: at, content: 'x' }, t.ctx('bypass')))?.error || ''); await F.readOnly(t.session.id);
  const ways = { dot: t.second + '.\\old.txt', dots: t.second + '...\\old.txt', 'dot at the end': t.second + '\\old.txt.', space: t.second + ' \\old.txt', nt: '\\??\\' + t.second + '\\old.txt', device: '\\\\.\\' + t.second + '\\old.txt', 'this computer': `\\\\localhost\\${drive}$\\${rest}\\old.txt`, 'by another number': `\\\\127.0.0.2\\${drive}$\\${rest}\\old.txt`,
    'by another name': `//0--1.ipv6-literal.net/${drive}$/${rest}/old.txt`, 'through the device': `\\\\.\\UNC\\localhost\\${drive}$\\${rest}\\old.txt`, 'nt and a share': `\\??\\UNC\\localhost\\${drive}$\\${rest}\\old.txt`,
    'through the driver': `\\\\;LanmanRedirector\\localhost\\${drive}$\\${rest}\\old.txt`, 'through the driver and a letter': `\\\\;LanmanRedirector\\;${drive}:0\\localhost\\${drive}$\\${rest}\\old.txt` };
  for (const [name, at] of Object.entries(ways)) assert.deepEqual([name, await held(at), await held(at, 'delete_file')], [name, true, true]);
  for (const at of [t.second + '-other\\old.txt', t.main + '\\old.txt.', '\\\\server\\share\\old.txt']) assert.equal(await held(at), false, at);
});

test('three grants, two matching names, independent guards, shell leases, CLI rules, copies and a retargeted junction', async () => {
  const t = await thread(), { session, config, second } = t, id = session.id;
  const other = make('a', 'more'), third = make('three'), link = path.join(root, 'linked');
  fs.symlinkSync(third, link, 'junction');
  const pick = await F.add(id, [other, path.parse(root).root, home, t.main, link], session, config);
  assert.deepEqual(pick.refused.map(row => row.code), ['drive', 'home', 'own']);
  assert.deepEqual(pick.added, [other, link]);
  await F.readOnly(id, other);
  const rows = F.views(session, config);
  assert.deepEqual(rows.map(row => row.edit), [true, false, true]);
  assert.deepEqual(rows.slice(0,2).map(row => row.name), [path.join(path.basename(path.dirname(second)), 'more'), path.join('a', 'more')]);
  const note = F.note(session, config, S.getPromptPack('en-US').toolProtocol);
  for (const row of rows) assert.ok(note.includes(row.path));
  assert.match(note.split('\n')[1], /read only/);
  const active = [second, other, third];
  const terminal = { sessionId: id, cwd: t.main };
  const busy = () => active.map(dir => S.otherWorkInFolder('sess_observer', dir));
  try {
    S.shellWorks(terminal, t.ctx(), [second, other].join('\n'));
    assert.deepEqual(busy(), [true, true, false]);
    S.shellRests(terminal);
    assert.deepEqual(busy(), [false, false, false]);
    S.shellWorks(terminal, t.ctx(), link);
    assert.deepEqual(busy(), [true, true, true], 'an open shell may still stand in an earlier folder');
  } finally { S.shellRests(terminal); }
  assert.deepEqual(busy(), [false, false, false]);
  const shell = S.inferToolResources('powershell_run', { command: 'node x ' + active.map(p => '"' + p + '"').join(' ') }, null, t.main, 'exec', config, '', session);
  for (const dir of active) {
    const file = path.join(dir, 'x.txt'), editable = dir !== other;
    fs.writeFileSync(file, 'ok');
    assert.equal((await S.toolCall('file_read', { path: file }, t.ctx())).ok, true);
    assert.equal(await t.may(file), editable);
    assert.equal(await t.may(file, 'bypass'), editable);
    assert.equal(S.SecondFolderHooks.covers(file, session, config), editable);
    assert.equal(S.SecondFolderHooks.bars(dir, session, config), !editable);
    assert.equal(!!S.SecondFolderHooks.refuses(file, session, config), !editable);
    assert.equal(!!(await S.cliWriteTarget({ file_path: file }, t.ctx(), 'cli_write')).refusal, !editable);
    assert.equal(!!await S.bridgedReadPathGate('mcp__ai-computer-control__delete_file', { path: file }, t.ctx('bypass')), !editable);
    assert.equal((await S.toolCall('file_delete', { path: file }, t.ctx('bypass'))).ok === true, editable);
    assert.ok(shell.some(spec => spec.target.toLowerCase() === dir.toLowerCase()), dir);
  }
  assert.deepEqual(F.forClaude(session, config).dirs, active);
  assert.equal(F.forClaude(session, config).deny.length, 1);
  assert.match(F.forClaude(session, config).deny[0], /\/a\/more\/\*\*/);
  const off = settings({ workspaces: [{ path: third, read: false }, { path: second, write: false }] });
  assert.deepEqual(F.roots(session, off, true), []);
  assert.deepEqual(F.forClaude(session, off).dirs, [second, other]);
  assert.equal(F.forClaude(session, off, active).deny.length, 4);
  const copy = await S.openThread({ by: 'user', cwd: t.main, messages: [{ role: 'user', content: 'copy' }] });
  assert.deepEqual(F.views(copy, config), []);
  const next = await thread(undefined, false);
  await S.SecondFolderHooks.carry(session, next.session, config);
  assert.deepEqual(F.views(next.session, config).map(row => row.edit), [true, false, true]);
  fs[process.platform === 'win32' ? 'rmdirSync' : 'unlinkSync'](link);
  fs.symlinkSync(make('elsewhere'), link, 'junction');
  assert.equal(F.views(session, config)[2].state, 'moved');
  assert.deepEqual(F.roots(session, config), [second, other]);
  assert.equal(await t.may(path.join(link, 'x')), false);
  await F.remove(id, other);
  assert.deepEqual(F.views(session, config).map(row => row.path), [second, link]);
});

test('nested grants never override a read-only choice, in either order', async () => {
  const t = await thread(), inner = make('t' + count, 'more', 'nested'), file = path.join(inner, 'note.txt');
  await F.add(t.session.id, inner);
  await F.readOnly(t.session.id, inner);
  assert.equal(F.views(t.session, t.config)[1].within, t.second);
  assert.equal(await t.may(file, 'bypass'), false);
  assert.equal(await t.may(path.join(t.second, 'else.txt')), true);
  assert.ok(S.SecondFolderHooks.refuses(t.second, t.session, t.config, true));
  await F.readOnly(t.session.id, t.second); await F.add(t.session.id, inner);
  assert.equal(F.views(t.session, t.config)[1].edit, false);
  assert.equal(await t.may(file, 'bypass'), false);
  await F.remove(t.session.id, t.second);
  assert.equal(await t.may(file, 'bypass'), false);
});

test('the picker alone supplies paths, and only a fresh unchosen thread takes its first selection as cwd', { skip: process.platform !== 'win32' }, async t => {
  const cp = require('node:child_process'), { Readable } = require('node:stream'), { EventEmitter } = require('node:events');
  const first = make('first'), second = make('second'), third = make('third');
  const post = async (sessionId, action, name) => {
    const req = Readable.from([Buffer.from(JSON.stringify({ sessionId, action, path: name, paths: [home] }))]);
    req.method = 'POST'; req.headers = { 'x-wcw-token': 'fixture' };
    const result = {};
    await S.ThreadHooks.secondFolder(req, { writeHead(status) { result.status = status; }, end(json) { Object.assign(result, JSON.parse(json)); } });
    return result;
  };
  const chosen = await thread(undefined, false), fresh = await S.openThread({ by: 'user', title: 'fresh' });
  const prior = S.RUNTIME.token; S.RUNTIME.token = 'fixture'; t.after(() => { S.RUNTIME.token = prior; });
  t.mock.method(S.PrivacyRecipientHooks, 'queryDrives', async drives => new Map(drives.map(d => [d, 'Fixed'])));
  const spawn = cp.spawn;
  let batch = [first, path.parse(root).root, second, third];
  t.mock.method(cp, 'spawn', (command, args, opts) => {
    if (!opts?.env?.RUYI_PICK_TITLE) return spawn(command, args, opts);
    const proc = new EventEmitter();
    proc.stdout = Readable.from([Buffer.from('MULTI\t' + JSON.stringify(batch))]);
    setImmediate(() => proc.emit('close', 0));
    return proc;
  });
  const task = async (body, pathname = '/api/session/second-folder') => {
    const req = Readable.from([Buffer.from(JSON.stringify(body))]), result = {};
    Object.assign(req, { method: 'POST', headers: { 'x-wcw-token': 'fixture' } });
    await S.handleSessionApiRoutes(req, { writeHead(status) { result.status = status; }, end(json) { Object.assign(result, JSON.parse(json)); } }, pathname);
    return result;
  };
  const pending = await task({ action: 'add', draft: '', paths: [home] });
  assert.equal(pending.status, 200); assert.ok(pending.draft); assert.equal(pending.cwd, first);
  assert.deepEqual(pending.folders.map(row => row.path), [second, third]); assert.equal(pending.refused[0].code, 'drive');
  const send = (draft, more = {}) => task({ cwd: first, task: { draft, permissionMode: 'plan', ...more } }, '/api/sessions');
  assert.equal((await send('missing')).status, 409);
  assert.equal((await send(pending.draft, { permissionMode: 'bypass' })).status, 409);
  const away = path.join(root, 'away'); fs.renameSync(second, away);
  try { assert.equal((await send(pending.draft)).status, 409); } finally { fs.renameSync(away, second); }
  for (const cwd of ['\\\\nas\\share\\work', path.join(root, 'nowhere')]) {   // the settings know folders in the network; a local one that is not there is said at once
    const made = await task({ cwd, task: { permissionMode: 'plan' } }, '/api/sessions'); assert.equal(made.status, cwd.startsWith('\\') ? 200 : 409, cwd); if (made.session) assert.equal(made.session.cwd, cwd);
  }
  const other = await send(pending.draft, { skills: ['of-another-folder'] }); assert.deepEqual([other.status, other.error.code, other.error.params.names], [409, 'skills.not_here', 'of-another-folder'], 'said by its name, and nothing is made');
  const ready = await send(pending.draft);
  assert.equal(ready.status, 200); assert.equal(ready.session.cwd, first);
  assert.equal(ready.session.permissionMode, 'plan');
  assert.deepEqual(F.views(ready.session, settings()).map(row => row.path), [second, third]);
  assert.equal((await send(pending.draft)).status, 409);
  const added = await post(chosen.session.id, 'add', home);
  assert.equal(added.status, 200);
  assert.deepEqual(added.folders.map(row => row.path), [first, second, third]);
  assert.deepEqual(added.folder, added.folders[0]); assert.ok(!('real' in added.folder));
  assert.equal(added.refused[0].code, 'drive');
  assert.equal((await post(chosen.session.id, 'remove')).status, 409);
  assert.equal((await post(chosen.session.id, 'read_only', home)).status, 409);
  assert.deepEqual((await post(chosen.session.id, 'read_only', second)).folders.map(row => row.edit), [true, false, true]);
  assert.equal((await post(chosen.session.id, 'working', second)).status, 409);
  assert.deepEqual((await post(chosen.session.id, 'remove', first)).folders.map(row => row.path), [second, third]);
  batch = [first, second, third];
  const started = await post(fresh.id, 'add');
  assert.equal(started.cwd, first); assert.deepEqual(started.folders.map(row => row.path), [second, third]);
  const promoted = await post(fresh.id, 'working', third);
  assert.equal(promoted.cwd, third); assert.deepEqual(promoted.folders.map(row => row.path), [second]);
  assert.equal((await S.loadSession(fresh.id)).cwd, third);
});

test('the start row creates a thread before adding and sends a path only to act on a listed chip', async () => {
  const { openPage, tick } = require('../lib/page-dom'), actions = [];
  let folders = [];
  const page = openPage({ api: (url, { body }) => {
    if (body) actions.push(body);
    if (body?.action === 'add') folders = ['one','two'].map(name => ({ name, path: 'C:/' + name, state: 'ok', edit: true }));
    if (body?.action === 'read_only') folders[1].edit = false;
    if (body?.action === 'remove') folders = folders.filter(item => item.path !== body.path);
    return { ok: true, folders };
  } });
  const host = page.add('div', 'secondFolderLine');
  page.add('div','toastTray');
  const { state } = await page.load('state.js'), { createSecondFolder } = await page.load('second-folder.js');
  const { t, setLocale } = await page.load('i18n.js'); await setLocale('en-US');
  state.currentSession = null; state.config = { defaultWorkspace: 'C:/main' };
  const row = createSecondFolder({ host, newSession: async () => { actions.push('new'); return state.currentSession = { id: 'thread', cwd: 'C:/main', messages: [] }; } });
  await row.refresh(); assert.equal(host.querySelector('.current').title, 'C:/main');
  page.button('+ Folder', host).click(); await tick();
  assert.deepEqual(actions, ['new', { sessionId: 'thread', action: 'add' }]);
  const buttons = host.querySelectorAll('.folder-name');
  assert.equal(buttons[1].title, 'C:/two'); buttons[1].click();
  assert.ok(page.button(t('secondFolder.promote')));
  page.button(t('secondFolder.makeReadOnly')).click(); await tick();
  assert.equal(actions[2].path, 'C:/two'); assert.match(host.textContent, /Read only/);
  host.querySelector('.folder-remove').click(); await tick();
  assert.equal(actions[3].path, 'C:/one'); assert.equal(host.querySelectorAll('.folder-name').length, 1);
});

test('the thread that the press made goes again when there is no folder, unless something was written or chosen for it', async () => {
  const { openPage } = require('../lib/page-dom'), at = '2027-01-01T00:00:00.000Z', gone = []; let answer, now, during = () => {};
  const page = openPage({ api: (url, { body }) => { if (!body) return url.startsWith('/api/sessions/') ? { ok: true, session: { id: 'new', updatedAt: now, messages: [] } } : { ok: true, folders: [] }; during(); return answer; } });
  for (const id of ['promptInput', 'toastTray']) document.getElementById(id)?.remove(); page.add('div', 'toastTray'); const host = page.add('div', 'secondFolderLine'), input = page.add('textarea', 'promptInput');
  const { state } = await page.load('state.js'), { createSecondFolder } = await page.load('second-folder.js'); state.config = { defaultWorkspace: 'C:/main' };
  const press = async (said, { first, changed = at, meanwhile = () => {} } = {}) => { gone.length = 0; answer = { ok: true, folders: [], ...said }; now = changed; during = meanwhile; input.value = ''; state.attachments = []; state.currentSession = first || null;
    await createSecondFolder({ host, newSession: async () => (state.currentSession = { id: 'new', cwd: 'C:/main', updatedAt: at, messages: [] }), removeSession: async id => { gone.push(id); state.currentSession = null; } }).add(); return gone.join(); };
  const closed = { cancelled: true };
  assert.equal(await press(closed), 'new'); assert.equal(await press({ added: [], refused: [{ path: 'C:/x', code: 'own' }] }), 'new', 'none of them could be taken');
  assert.equal(await press({ added: ['C:/one'], folders: [{ name: 'one', path: 'C:/one', state: 'ok', edit: true }] }), ''); assert.equal(await press({ added: [], cwd: 'C:/one' }), '');
  assert.equal(await press(closed, { first: { id: 'mine', updatedAt: at, messages: [] } }), '', 'a thread that was there before stays');
  assert.equal(await press(closed, { meanwhile: () => { input.value = 'words'; } }), ''); assert.equal(await press(closed, { meanwhile: () => { state.attachments = [{}]; } }), '');
  assert.equal(await press(closed, { meanwhile: () => { state.uploading = 1; } }), '', 'a file is still on its way'); state.uploading = 0;
  assert.equal(await press(closed, { changed: '2027-01-01T00:00:01.000Z' }), '', 'something was chosen for it');
  assert.equal(await press(closed, { meanwhile: () => { state.currentSession = { id: 'other', messages: [] }; } }), '', 'the person is somewhere else');
});

test('a thread that is being made for something else is taken, not a second one, and it stays without a folder', async () => {
  const { openPage } = require('../lib/page-dom'), at = '2027-01-01T00:00:00.000Z', gone = []; let more = {}, chosen = null;
  let reading = () => {}, fails = false, no = false;
  const page = openPage({ api: (url, { body }) => { if (body) { if (fails) throw new Error('the connection is gone'); if (no) return Response.json({ ok: false, error: { code: 'second_folder.own', message: 'refused', params: { path: 'C:/main' } } }, { status: 409 }); if (chosen) choosing('new', chosen); return { ok: true, folders: [], cancelled: true }; } if (url.startsWith('/api/sessions/')) reading(); return url.startsWith('/api/sessions/') ? { ok: true, session: { id: 'new', updatedAt: at, messages: [], ...more } } : { ok: true, folders: [] }; } });
  for (const id of ['promptInput', 'toastTray']) document.getElementById(id)?.remove(); page.add('div', 'toastTray'); page.add('textarea', 'promptInput'); const host = page.add('div', 'secondFolderLine');
  const { state } = await page.load('state.js'), { createSecondFolder } = await page.load('second-folder.js'), { choosing } = await page.load('new-task.js'); Object.assign(state, { config: { defaultWorkspace: 'C:/main' }, attachments: [], uploading: 0 });
  const press = async making => { gone.length = 0; state.currentSession = null; await createSecondFolder({ host, making: () => making, newSession: async () => (state.currentSession = { id: 'new', cwd: 'C:/main', updatedAt: at, messages: [] }), removeSession: async (id, how) => { gone.push([id, how]); state.currentSession = null; } }).add(); return gone; };
  assert.deepEqual(await press(null), [['new', { resting: true, turnSeq: 0 }]], 'made here: it goes, unless it is at work by then'); assert.deepEqual(await press(Promise.resolve()), [], 'a model was being chosen for it');
  more = { memoryPins: [{ id: 'm' }] }; assert.deepEqual(await press(null), [], 'a memory was given to it'); more = {};
  chosen = new Promise(() => {}); assert.deepEqual(await press(null), [], 'a model is on its way to it'); chosen = null;
  reading = () => choosing('new', Promise.resolve({})); assert.deepEqual(await press(null), [], 'chosen while the thread was looked at'); reading = () => {};
  fails = true; assert.deepEqual(await press(null), [], 'no answer: a folder can have been added'); fails = false; assert.equal((await press(null)).length, 1);
  no = true; assert.equal((await press(null)).length, 1, 'the service said no: there is none');
});

test('the line: how many were added, the keyboard stays in it when one goes, and after an error it is read again', async () => {
  const { openPage, tick } = require('../lib/page-dom'), page = openPage({ api: () => ({ ok: true }) }), row = name => ({ name, path: 'C:/' + name, state: 'ok', edit: true });
  let folders = [], answer = null; page.api = async (url, { body } = {}) => { const { action, path: at } = body || {}; if (answer && action) return Response.json(answer, { status: 409 }); if (action === 'add') folders = ['one', 'two', 'three'].map(row); if (action === 'remove') folders = folders.filter(item => item.path !== at); return Response.json({ ok: true, folders, ...(action === 'add' ? { added: folders.map(item => item.path) } : {}) }); };
  document.getElementById('secondFolderLine')?.remove(); document.getElementById('toastTray')?.remove(); const host = page.add('div', 'secondFolderLine'), tray = page.add('div', 'toastTray');
  const { state } = await page.load('state.js'), { createSecondFolder } = await page.load('second-folder.js'), { setLocale } = await page.load('i18n.js'); await setLocale('zh-CN');
  state.currentSession = { id: 'thread2', cwd: 'C:/main', messages: [] }; const line = createSecondFolder({ host }); await line.refresh();
  const settle = async () => { for (let i = 0; i < 5; i++) await tick(); }, holds = () => document.activeElement.dataset.folderAction, gone = async name => { const node = [...host.querySelectorAll('.folder-remove')].find(at => at.dataset.folderAction === 'remove:C:/' + name); node.focus(); node.click(); if (node.disabled) node.blur(); await settle(); };   // as in a browser: what cannot be pressed has no keyboard
  await line.add(); await settle(); assert.match(tray.textContent, /加了 3 个文件夹/);
  await gone('one'); assert.equal(holds(), 'remove:C:/two', 'the next one'); await gone('three'); assert.equal(holds(), 'remove:C:/two', 'the one before it'); await gone('two'); assert.equal(holds(), 'add', 'nothing left');
  await line.add(); await settle();
  // A turn that begins or ends does not close the explanation that is open: a press on "read only" would hit nothing.
  host.querySelector('.folder-name').click(); assert.ok(document.querySelector('.popover .wp-pop'));
  for (const running of [true, false]) { state.streaming = running; await line.refresh(); await settle(); assert.ok(document.querySelector('.popover .wp-pop'), 'still open, running: ' + running); assert.equal(host.querySelector('.current').disabled, running); }
  // Its own folder lies in a read only one. The last Claude Code did not take up the check before each change: the line says so, and no more once one has.
  const own = { name: 'big', path: 'C:/big', state: 'inside', held: true, edit: false }, caution = async view => { folders = [view]; await line.refresh(); await settle(); return host.querySelector('.folder-caution').textContent; }, were = folders;
  assert.doesNotMatch(await caution(own), /Claude Code/); assert.match(await caution({ ...own, open: true }), /里面别的地方，改文件的工具都不能动。 「智能自动」和「全自动」时，Claude Code 仍然能改。$/); assert.doesNotMatch(await caution(own), /Claude Code/); folders = were; await line.refresh(); await settle();
  answer = { ok: false, error: { code: 'second_folder.missing', params: {}, message: 'x' } }; folders = folders.slice(1);   // another page took it away
  await gone('one'); await new Promise(go => setTimeout(go, 250)); await settle(); assert.deepEqual([...host.querySelectorAll('.folder-label')].map(node => node.textContent), ['main', 'two', 'three']);
});
