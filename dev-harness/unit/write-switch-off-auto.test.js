// Unit(3.2.1,走查 z1 / z3 / e2):「写」关着的文件夹,智能自动也不写进去;相关的四句话说的是实情。
//
// 缺陷:03 guardFileToolPath 在智能自动 / 全自动下整段跳过写边界(宽写),用户在「工作区权限」里亲手关掉的「写」跟着失效 ——
// 智能自动是出厂档,关掉 D:\Archive 的「写」再让它改那里的文件,不问也不拦。
// 拍板(2026-12-24):智能自动下,离目标最近的那个文件夹的「写」关着就拒;全自动不变;线程自己就在那个文件夹里工作时,
// 这一版也不变(文案里明说)。撤销照旧写得回去。桌面控制自己的写文件工具(write_excel、edit_file、move_file …)认同一个开关。
//
// 反向验证:RUYI_TEST_SERVER_JS=<修前 server.js> node --test 本文件 → 「拒」的几条红,「不变」的几条绿。
'use strict';
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, it, after, afterEach } = require('node:test');
const { fixtureChildEnv } = require('../lib/fixture-home');

const { env: fixtureEnv, home } = fixtureChildEnv({ perTest: true });
for (const key of ['USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA', 'RUYI_BUNDLED_COMPONENTS']) process.env[key] = fixtureEnv[key];
const dataRoot = path.join(home, '.ruyi-workbench');
fs.mkdirSync(dataRoot, { recursive: true });
process.env.RUYI_HOME = dataRoot;
process.env.WIN_CLAUDE_WORKBENCH_HOME = dataRoot;
delete process.env.WCW_SESSION_ID;
const { loadServerInternals } = require('../lib/server-internals');
const I = loadServerInternals(['guardFileToolPath', 'guardDownloadDest', 'toolCall', 'activeChildren', 'journalRollback', 'mutateConfig', 'readConfig', 'PrivacyRecipientHooks', 'bridgedReadPathGate', 'nativeToolGate', 'BRIDGED_WRITE_PATH_ARGS', 'killAllMcpClients']);
after(() => { try { I.killAllMcpClients(); } catch { /* best-effort */ } try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* best-effort */ } });
afterEach(() => I.activeChildren.clear());

let seq = 0;
// 一套新文件夹:Work(线程在这儿,写开着)、Archive(写关着,里面的 Open 又单独开着)、Work\Secret(写关着)、Photos(不在表里)。
function place() {
  const root = path.join(fs.realpathSync.native(home), 'case' + (++seq));   // 真名:有一条按字面比
  const dirs = { root, work: path.join(root, 'Work'), secret: path.join(root, 'Work', 'Secret'), archive: path.join(root, 'Archive'), open: path.join(root, 'Archive', 'Open'), photos: path.join(root, 'Photos') };
  for (const dir of Object.values(dirs)) fs.mkdirSync(dir, { recursive: true });
  for (const dir of Object.values(dirs)) fs.writeFileSync(path.join(dir, 'a.txt'), 'before');
  dirs.workspaces = [
    { path: dirs.work, read: true, write: true, execute: true },
    { path: dirs.archive, read: true, write: false, execute: true },
    { path: dirs.open, read: true, write: true, execute: true },
    { path: dirs.secret, read: true, write: false, execute: true },
  ];
  return dirs;
}
const ctxOf = (d, mode, { cwd = d.work, config, session, ...extra } = {}) => ({
  sessionId: 'sess_off_' + seq, turnSeq: 1, workingDir: cwd, session: { id: 'sess_off_' + seq, cwd, ...session },
  config: { permissionMode: mode, defaultWorkspace: d.work, recentWorkspaces: [], workspaces: d.workspaces, ...config }, ...extra,
});
const write = (p, ctx, opts) => I.guardFileToolPath(p, ctx, { tool: 'file_write', write: true, ...opts });
function refused(result, folder, label = '') {
  assert.equal(result.ok, false, `${label} 应当拒绝:${JSON.stringify(result)}`);
  assert.equal(result.code, 'not-allowed', label);
  assert.ok(result.error.includes(folder), `${label} 说出是哪个文件夹:${result.error}`);
  assert.match(result.error, /设置 › 基础 › 工作区权限/, label);
  assert.match(result.error, /Settings › General › Workspace permissions/, label);
}
const text = p => fs.readFileSync(p, 'utf8');

describe('智能自动:「写」关着的文件夹不写', () => {
  it('写关着的拒,说出是哪个文件夹、去哪儿改;表外的文件夹照旧写得进去', async () => {
    const d = place(), ctx = ctxOf(d, 'auto');
    refused(await write(path.join(d.archive, 'a.txt'), ctx), d.archive, '已有的文件');
    refused(await write(path.join(d.archive, 'new', 'deep', 'b.txt'), ctx), d.archive, '还不存在的子文件夹');
    refused(await write(d.archive, ctx), d.archive, '文件夹本身');
    if (process.platform === 'win32') refused(await write(path.join(d.archive, 'A.TXT').toUpperCase(), ctx), d.archive, '大小写不同');
    for (const free of [path.join(d.photos, 'a.txt'), path.join(d.work, 'a.txt'), path.join(d.root, 'Archive2', 'a.txt')]) assert.equal((await write(free, ctx)).ok, true, free);
    assert.equal((await I.guardFileToolPath(path.join(d.archive, 'a.txt'), ctx, { tool: 'file_read', write: false })).ok, true, '读不受影响');
  });
  it('最近的那个文件夹说了算:关着的里面单独开着的可写,开着的里面单独关着的不可写', async () => {
    const d = place(), ctx = ctxOf(d, 'auto');
    assert.equal((await write(path.join(d.open, 'a.txt'), ctx)).ok, true);
    refused(await write(path.join(d.secret, 'a.txt'), ctx), d.secret);
    d.workspaces.reverse();
    assert.equal((await write(path.join(d.open, 'a.txt'), ctx)).ok, true, '与表里的先后无关');
    refused(await write(path.join(d.secret, 'a.txt'), ctx), d.secret, '与表里的先后无关');
  });
  it('线程自己的文件夹照旧可写,在关着的文件夹里也一样;同一个关着的文件夹里别的地方不行', async () => {
    const d = place();
    assert.equal((await write(path.join(d.archive, 'a.txt'), ctxOf(d, 'auto', { cwd: d.archive }))).ok, true);
    const inner = path.join(d.archive, 'Project'); fs.mkdirSync(inner);
    assert.equal((await write(path.join(inner, 'a.txt'), ctxOf(d, 'auto', { cwd: inner }))).ok, true);
    refused(await write(path.join(d.archive, 'a.txt'), ctxOf(d, 'auto', { cwd: inner })), d.archive);
  });
  it('整个家目录的「写」关着时,如意自己的数据目录(附件、助手的副本)照旧可写', async () => {
    const d = place(), ctx = ctxOf(d, 'auto', { config: { workspaces: [{ path: home, read: true, write: false, execute: true }] } });
    refused(await write(path.join(d.photos, 'a.txt'), ctx), home);
    assert.equal((await write(path.join(dataRoot, 'uploads', 's', 'a.txt'), ctx)).ok, true);
    assert.equal((await write(path.join(dataRoot, 'agent-worktrees', 's', 'a.txt'), ctx)).ok, true);
  });
  it('「允许工作区外读写」不替这个开关做主;「每步都问」和「改文件不问」不变', async () => {
    const d = place(), config = { allowOutsideWorkspace: true };
    refused(await write(path.join(d.archive, 'a.txt'), ctxOf(d, 'auto', { config })), d.archive);
    for (const mode of ['default', 'acceptEdits']) {
      assert.equal((await write(path.join(d.archive, 'a.txt'), ctxOf(d, mode, { config }))).ok, true, mode);
      const plain = await write(path.join(d.archive, 'a.txt'), ctxOf(d, mode));
      assert.equal(plain.ok, false, mode); assert.match(plain.error, /工作文件夹外面/);
      assert.equal((await write(path.join(d.secret, 'a.txt'), ctxOf(d, mode))).ok, true, mode + ' 开着的文件夹里面关着的');
    }
    // 设置页那句「改文件不问不问你就会改」说的就是这两件事。
    assert.deepEqual(['default', 'acceptEdits'].map(mode => I.nativeToolGate(mode, 'edit', 'file_write', { path: path.join(d.secret, 'a.txt') })), ['ask', 'allow']);
  });
  it('全自动不看这个开关', async () => {
    const d = place();
    for (const mode of ['bypass', 'bypassPermissions']) for (const dir of [d.archive, d.secret, d.photos]) assert.equal((await write(path.join(dir, 'a.txt'), ctxOf(d, mode))).ok, true, mode + ' ' + dir);
  });
  it('经链接绕进去、链接名就在里面的都拒', async t => {
    const d = place(), into = path.join(d.photos, 'into'), out = path.join(d.archive, 'out'), listed = path.join(d.root, 'Listed'), kind = process.platform === 'win32' ? 'junction' : 'dir';
    try { fs.symlinkSync(d.archive, into, kind); fs.symlinkSync(d.photos, out, kind); fs.symlinkSync(d.photos, listed, kind); } catch (error) { return t.skip('no links here: ' + error.code); }
    refused(await write(path.join(into, 'a.txt'), ctxOf(d, 'auto')), d.archive, '链接指向它');
    refused(await I.guardFileToolPath(out, ctxOf(d, 'auto'), { tool: 'file_delete', write: true }), d.archive, '删的是它里面的链接');
    refused(await write(path.join(d.photos, 'a.txt'), ctxOf(d, 'auto', { config: { workspaces: [{ path: listed, write: false }] } })), listed, '表里写的是链接');
  });
});

describe('认的是这一次写真正按哪一档在跑', () => {
  it('隐私模式的写也过这一道:一次盘查管所有文件夹;盘查不出来的按字面比,不连累别处的写', async () => {
    const d = place(), hooks = I.PrivacyRecipientHooks, had = hooks.queryDrives;
    let asked = 0, slow = false;
    hooks.queryDrives = async roots => {
      if (++asked === 2 && slow) throw Object.assign(new Error('slow'), { code: 'privacy.drive_probe_timeout' });
      return new Map(roots.map(root => [root, 'Fixed']));
    };
    try {
      d.workspaces.push({ path: '\\\\nas.invalid\\share', read: true, write: false, execute: true });
      const ctx = ctxOf(d, 'auto'), opts = { privateOriginal: true };
      for (slow of [false, true]) {
        asked = 0; refused(await write(path.join(d.archive, 'a.txt'), ctx, opts), d.archive);
        if (process.platform === 'win32') assert.equal(asked, 2, '目标一次,表里的文件夹一共一次');
        asked = 0; assert.equal((await write(path.join(d.photos, 'a.txt'), ctx, opts)).ok, true);
      }
    } finally { hooks.queryDrives = had; }
  });
  it('隐私模式里用 8.3 短名(ARCHIV~1)写也认得出来:目标用短名、表里用短名都一样', { skip: process.platform !== 'win32' && 'Windows only' }, async t => {
    const d = place(), long = path.join(d.root, 'Archive Old Papers'); fs.mkdirSync(long); fs.writeFileSync(path.join(long, 'a.txt'), 'before');
    const short = cp.execFileSync('cmd.exe', ['/d', '/c', `for %I in ("${long}") do @echo %~sI`], { encoding: 'utf8', windowsVerbatimArguments: true, windowsHide: true }).trim();
    if (!/~\d/.test(path.basename(short))) return t.skip('no short names on this drive');
    const hooks = I.PrivacyRecipientHooks, had = hooks.queryDrives;
    hooks.queryDrives = async roots => new Map(roots.map(root => [root, 'Fixed']));
    try {
      for (const [listed, used] of [[long, short], [short, long]]) {
        d.workspaces = [{ path: listed, read: true, write: false, execute: true }];
        for (const privateOriginal of [false, true]) for (const file of ['a.txt', path.join('new', 'b.txt')])
          refused(await write(path.join(used, file), ctxOf(d, 'auto'), { privateOriginal }), listed, [used, file, privateOriginal].join(' '));
      }
    } finally { hooks.queryDrives = had; }
  });
  const at = d => path.join(d.archive, 'a.txt');
  it('子代理带着自己的档', async () => {
    const d = place();
    refused(await write(at(d), ctxOf(d, 'bypass', { effectivePermissionMode: 'auto' })), d.archive);
    assert.equal((await write(at(d), ctxOf(d, 'auto', { effectivePermissionMode: 'bypass' }))).ok, true);
  });
  it('Claude Code / Kimi Code 经内部中继带来的是全局档:按活回合起跑时的档算,没有活回合按线程自己的档', async () => {
    const d = place();
    let ctx = ctxOf(d, 'auto');
    I.activeChildren.set(ctx.sessionId, { permissionMode: 'bypass' });
    assert.equal((await write(at(d), ctx)).ok, true, '线程全自动、全局智能自动');
    ctx = ctxOf(d, 'bypass');
    I.activeChildren.set(ctx.sessionId, { permissionMode: 'auto' });
    refused(await write(at(d), ctx), d.archive, '线程智能自动、全局全自动');
    I.activeChildren.clear();
    refused(await write(at(d), ctxOf(d, 'bypass', { session: { permissionMode: 'auto' } })), d.archive, '管家开的线程自带的档');
    refused(await write(path.join(d.secret, 'a.txt'), ctxOf(d, 'default', { session: { permissionMode: 'auto' } })), d.secret, '全局每步都问、线程智能自动');
  });
  it('回合中途换档立刻算数;定时任务带的档不被接管', async () => {
    const d = place(), ctx = ctxOf(d, 'bypass');
    let mode = 'bypass';
    I.activeChildren.set(ctx.sessionId, { effectivePermissionMode: () => mode });
    assert.equal((await write(at(d), ctx)).ok, true);
    mode = 'auto';
    refused(await write(at(d), ctx), d.archive);
    I.activeChildren.clear();
    refused(await write(at(d), ctxOf(d, 'auto', { config: { permissionModeFromRequest: true }, session: { permissionMode: 'bypass' } })), d.archive);
  });
});

describe('每个会写文件的工具都一样,拒了就一个字节也不动', () => {
  const run = (name, args, d, mode = 'auto') => I.toolCall(name, args, ctxOf(d, mode));
  it('写、改、删、移进移出、复制进去、压缩、解压、下载', async () => {
    const d = place(), off = path.join(d.archive, 'a.txt'), mine = path.join(d.work, 'a.txt'), fresh = path.join(d.archive, 'b.txt');
    const zip = path.join(d.work, 'x.zip'); fs.writeFileSync(zip, '');
    for (const [name, args] of [
      ['file_write', { path: off, content: 'after' }], ['file_edit', { path: off, oldText: 'before', newText: 'after' }], ['file_delete', { path: off }],
      ['file_move', { from: off, to: path.join(d.work, 'taken.txt') }], ['file_move', { from: mine, to: fresh }], ['file_copy', { from: mine, to: fresh }],
      ['archive_zip', { paths: [mine], dest: path.join(d.archive, 'b.zip') }], ['archive_unzip', { src: zip, destDir: d.archive }],
    ]) refused(await run(name, args, d), d.archive, name);
    refused(await I.guardDownloadDest(fresh, ctxOf(d, 'auto')), d.archive, 'http_download');
    assert.deepEqual([text(off), text(mine), fs.readdirSync(d.archive).sort(), fs.existsSync(path.join(d.work, 'taken.txt'))], ['before', 'before', ['Open', 'a.txt'], false]);
    const copy = path.join(d.work, 'copy.txt');
    assert.equal((await run('file_copy', { from: off, to: copy }, d)).ok, true, '从里面复制出来是读'); assert.equal(text(copy), 'before');
  });
  it('整个文件夹一起删、一起移时,里面有一个关着的就整批不动', async () => {
    const d = place(), parent = path.join(d.photos, 'Year'), kept = path.join(parent, 'Kept'); fs.mkdirSync(kept, { recursive: true });
    fs.writeFileSync(path.join(parent, 'a.txt'), 'before'); fs.writeFileSync(path.join(kept, 'a.txt'), 'before');
    d.workspaces.push({ path: kept, read: true, write: false, execute: true });
    refused(await run('file_delete', { path: parent, recursive: true }, d), kept, 'file_delete');
    refused(await run('file_move', { from: parent, to: path.join(d.photos, 'Moved'), recursive: true }, d), kept, 'file_move');
    const box = path.join(d.work, 'Box'); fs.mkdirSync(box); fs.writeFileSync(path.join(box, 'a.txt'), 'before');
    refused(await run('file_copy', { from: box, to: path.join(d.archive, 'Year'), recursive: true }, d), d.archive, 'file_copy');
    assert.deepEqual([fs.readdirSync(parent).sort(), text(path.join(kept, 'a.txt')), fs.readdirSync(d.photos).sort(), fs.existsSync(path.join(d.archive, 'Year'))], [['Kept', 'a.txt'], 'before', ['Year', 'a.txt'], false]);
  });
});

describe('桌面控制自己的写文件工具认同一个开关', () => {
  const gate = (name, args, ctx) => I.bridgedReadPathGate('ai-computer-control__' + name, args, ctx);
  it('每一个会写、改、移、删的都拒;别处的、全自动的、要问的两档照旧', async () => {
    const d = place(), off = path.join(d.archive, 'a.txt'), free = path.join(d.photos, 'a.txt');
    for (const [name, spec] of Object.entries(I.BRIDGED_WRITE_PATH_ARGS)) for (const { field } of spec.multi || [spec]) {
      const args = { source: free, [field]: off };
      refused(await gate(name, args, ctxOf(d, 'auto')), d.archive, name + ' ' + field);
      assert.equal(await gate(name, { ...args, [field]: free }, ctxOf(d, 'auto')), null, name + ' 别处');
      for (const mode of ['bypass', 'default', 'acceptEdits']) assert.equal(await gate(name, args, ctxOf(d, mode)), null, name + ' ' + mode);
    }
    assert.equal(await gate('copy_file', { source: off, destination: path.join(d.photos, 'b.txt') }, ctxOf(d, 'auto')), null, '从里面复制出来是读');
    assert.equal(await gate('write_file', { path: path.join(d.open, 'a.txt') }, ctxOf(d, 'auto')), null, '里面单独开着的');
    assert.equal(await gate('write_file', { path: off }, ctxOf(d, 'auto', { cwd: d.archive })), null, '线程自己的文件夹');
    assert.equal(await gate('get_clipboard_image', {}, ctxOf(d, 'auto')), null, '不落盘');
    refused(await gate('write_file', { path: off }, ctxOf(d, 'bypass', { effectivePermissionMode: 'auto' })), d.archive, '子代理自己的档');
  });
  it('整个文件夹一起移、一起删时,里面有一个关着的就不动;表里写着、盘上没有的不算', async () => {
    const d = place(), ctx = ctxOf(d, 'auto'), parent = path.join(d.photos, 'Year'), kept = path.join(parent, 'Kept'); fs.mkdirSync(parent);
    d.workspaces.push({ path: kept, read: true, write: false, execute: true });
    const move = { source: parent, destination: path.join(d.photos, 'Moved') };
    assert.equal(await gate('move_file', move, ctx), null, '盘上没有');
    fs.mkdirSync(kept);
    refused(await gate('move_file', move, ctx), kept, 'move_file');
    refused(await gate('delete_file', { path: parent }, ctx), kept, 'delete_file');
    assert.equal(await gate('write_file', { path: path.join(parent, 'a.txt') }, ctx), null, '写旁边的文件不受影响');
    assert.equal(await gate('move_file', move, { ...ctx, session: { ...ctx.session, cwd: kept } }), null, '那个就是线程自己的文件夹');
  });
  it('一次带好几步的逐步看,步骤清单是 JSON 串也一样', async () => {
    const d = place(), ctx = ctxOf(d, 'auto'), bad = { path: path.join(d.archive, 'a.txt'), content: 'after' }, good = { path: path.join(d.photos, 'a.txt'), content: 'after' };
    for (const [name, key] of [['batch_actions', 'actions'], ['macro_run', 'steps']]) for (const step of [{ tool: 'write_file', args: bad }, { name: 'write_file', arguments: bad }, { tool: 'write_file', args: {}, arguments: bad }]) {
      const steps = [{ tool: 'screenshot' }, null, { tool: 'write_file', args: good }, step];
      for (const list of [steps, JSON.stringify(steps)]) refused(await gate(name, { [key]: list }, ctx), d.archive, name);
      assert.equal(await gate(name, { [key]: steps.slice(0, 3) }, ctx), null, name);
      assert.equal(await gate(name, { [key]: 'not json' }, ctx), null, name);
    }
  });
  it('真的经 tool_invoke_exec 走一遍:拒的一个字节不动,别处的照写', async () => {
    const d = place(), off = path.join(d.archive, 'a.txt'), free = path.join(d.photos, 'a.txt');
    await I.mutateConfig(c => {
      Object.assign(c, { permissionMode: 'auto', toolLoadingMode: 'auto', bridgeExternalToolsToProvider: true, autoImportClaudeCodeMcp: false, enableMcpDropIn: false,
        workspaces: d.workspaces, defaultWorkspace: d.work, desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false },
        externalMcpServers: [{ id: 'fake', label: 'Fake', command: process.execPath, args: [path.resolve(__dirname, '..', 'fake-mcp.js')], env: { FAKE_MCP_ACC_POLICY: '1' }, enabled: true }] });
    });
    const ctx = { ...ctxOf(d, 'auto'), config: await I.readConfig() };
    const call = (name, args) => I.toolCall('tool_invoke_exec', { name: 'fake__' + name, arguments: args }, ctx);
    refused(await call('write_file', { path: off, content: 'after' }), d.archive, 'write_file');
    refused(await call('move_file', { source: off, destination: path.join(d.photos, 'taken.txt') }), d.archive, 'move_file');
    refused(await call('batch_actions', { actions: [{ tool: 'write_file', args: { path: off, content: 'after' } }] }), d.archive, 'batch_actions');
    assert.deepEqual([text(off), fs.existsSync(path.join(d.photos, 'taken.txt'))], ['before', false]);
    const done = await call('write_file', { path: free, content: 'after' });
    assert.equal(text(free), 'after', JSON.stringify(done));
  });
});

describe('撤销照旧写得回去', () => {
  it('改完才关掉「写」:撤销把改过的、删掉的、新建的都还原', async () => {
    const d = place(), sid = 'sess_off_undo', ctx = { ...ctxOf(d, 'bypass'), sessionId: sid, session: { id: sid, cwd: d.work } };
    const changed = path.join(d.archive, 'a.txt'), gone = path.join(d.archive, 'gone.txt'), made = path.join(d.archive, 'made.txt'); fs.writeFileSync(gone, 'before');
    for (const [name, args] of [['file_write', { path: changed, content: 'after' }], ['file_delete', { path: gone }], ['file_write', { path: made, content: 'new' }]]) { const r = await I.toolCall(name, args, ctx); assert.equal(r.ok, true, JSON.stringify(r)); }
    await I.mutateConfig(c => { c.permissionMode = 'auto'; c.workspaces = d.workspaces; c.defaultWorkspace = d.work; });
    const config = await I.readConfig();
    assert.deepEqual([config.permissionMode, config.workspaces.find(w => w.path === d.archive).write], ['auto', false]);
    const undo = await I.journalRollback(sid, 1);
    assert.deepEqual([undo.ok, undo.failed || []], [true, []], JSON.stringify(undo));
    assert.deepEqual([text(changed), text(gone), fs.existsSync(made)], ['before', 'before', false]);
    assert.equal((await write(changed, { ...ctx, config }, { tool: 'checkpoint_rollback', rootSet: 'read' })).ok, true, '撤销前看差异的那个接口');
    refused(await write(changed, { ...ctx, config }), d.archive, '撤销之后,智能自动照样写不进去');
  });
});

describe('四句话说的是实情(两种语言,两处同文)', () => {
  const read = (dir, locale) => JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', '..', dir, locale + '.json'), 'utf8'));
  const KEYS = ['onboarding.drop.description', 'onboarding.wizard.workspace.hint', 'settings.workspacePerm.hint', 'stewardShell.permission.confirm4'];
  for (const [locale, modes, only, own, undo] of [
    ['zh-CN', ['智能自动', '全自动'], /只在|只改/, /线程自己就在这个文件夹里工作时仍会改/, /命令、对外发送和桌面操作撤销不了/],
    ['en-US', ['Smart auto', 'Fully automatic'], /\bonly\b/i, /a thread that itself works in that folder still can/, /commands, outgoing requests and desktop actions cannot/],
  ]) {
    it(locale, () => {
      const shown = read('ruyi-workbench/app/public/locales', locale), docs = read('docs/i18n/locales', locale);
      for (const key of KEYS) assert.equal(docs[key], shown[key], key);
      // 向导那一步把前两句摆在一起:都不许再说「只在这里面」,由拖放区那句说清别处。
      for (const key of KEYS.slice(0, 2)) assert.doesNotMatch(shown[key], only, key);
      for (const key of [KEYS[0], KEYS[2]]) for (const mode of modes) assert.ok(shown[key].includes(mode), `${key} 提到「${mode}」`);
      assert.match(shown['settings.workspacePerm.hint'], own);
      // 「写」不管的两档、那个勾选框和桌面控制,都用屏上的名字点出来。
      for (const key of ['permission.mode.default.short', 'permission.mode.acceptEdits.short', 'settings.workspacePerm.allowOutside', 'settings.integrations.desktopTitle']) assert.ok(shown['settings.workspacePerm.hint'].includes(shown[key]), `提到「${shown[key]}」`);
      assert.match(shown['stewardShell.permission.confirm4'], undo);
    });
  }
  it('设置页静态骨架与中文包同一句', () => {
    const html = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/index.html'), 'utf8');
    assert.ok(html.includes(`data-i18n="settings.workspacePerm.hint">${read('ruyi-workbench/app/public/locales', 'zh-CN')['settings.workspacePerm.hint']}</p>`));
  });
});
