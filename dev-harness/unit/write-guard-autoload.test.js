// Unit(安全审计 2026-09 · 写闸):文件工具 / 下载 / 解压 / 检查点回滚的【写落点】回归。
//
// 每一条都是审计实测打通过的链(修法注释在 app/src 对应处,搜「安全审计 #N」):
//   #1  edit 档文件工具能把「不经审批自动加载的启动配置」写进去:<dataRoot>/mcp/<x>/ruyi-mcp.json(scanMcpDropIns
//       每回合按它起进程)、agent-workflows/ checkpoints/ scheduler/ 等受信状态;工作区 / 家目录里的
//       .claude/settings(.local).json(CLI hooks)、.mcp.json、.claude.json、.kimi/mcp.json、~/.ruyi-toolbox/components/。
//       读照旧(检查点内容、工作流模板要能读)。
//   #3  http_download 落盘:无 ctx 时只看父目录在不在 dataRoot/cwd 下(实测盖掉了 config.json);带 ctx 时走读闸,
//       .git/hooks/pre-commit 照下不误。现在与 file_write 同一个写闸。
//   #4  archive_unzip 只验 destDir 与词法包含:destDir = 家目录时包里的 data/config.json、ws/.git/hooks/pre-commit
//       照写。现在逐条目过写闸,任一被拒整包拒、一个文件都不写。
//   #7  悬空符号链接 / junction:ws\dangle.txt -> outside\new.txt(目标不存在)被当成「还不存在的工作区文件」放行。
//   #8  检查点回滚按 index.json 里的 path 原样写回,不验。
// 直接 require server.js 调导出(guardFileToolPath / guardDownloadDest / toolCall / zipWrite / rewindSession ...),
// 数据根与家目录都在临时目录里,不碰真机。
'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { describe, it, before, after } = require('node:test');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-write-guard-'));
const home = path.join(root, 'home');
const dataRootDir = path.join(home, '.ruyi-workbench');
const toolboxHome = path.join(root, 'toolbox-override');
fs.mkdirSync(dataRootDir, { recursive: true });
process.env.WIN_CLAUDE_WORKBENCH_HOME = dataRootDir;
process.env.RUYI_HOME = dataRootDir;
process.env.RUYI_TOOLBOX_HOME = toolboxHome;
process.env.WCW_TEST_ALLOW_LOOPBACK = '1';
delete process.env.WCW_SESSION_ID;
const repo = path.resolve(__dirname, '../..');
const { zipWrite } = require('../lib/zip-write');
const srv = require(path.join(repo, 'ruyi-workbench', 'app', 'server.js'));

after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best-effort */ } });

let wsSeq = 0;
function freshWs() {
  const ws = path.join(home, 'ws' + (++wsSeq));
  fs.mkdirSync(ws, { recursive: true });
  return ws;
}
const ctxFor = (cwd, extra) => ({ session: { cwd }, config: { permissionMode: 'default', ...(extra || {}) } });
const denied = g => g && g.ok === false;

// 能建链接就建(Windows 非开发者模式下文件符号链接要特权 → 该用例跳过,目录用 junction)。
function tryLink(target, linkPath, kind) {
  try {
    fs.symlinkSync(target, linkPath, process.platform === 'win32' ? (kind === 'dir' ? 'junction' : 'file') : undefined);
    return true;
  } catch (e) {
    if (e && (e.code === 'EPERM' || e.code === 'EACCES')) return false;
    throw e;
  }
}

describe('安全审计 #1 · 自动加载的启动配置与受信状态不可经文件工具写入', () => {
  it('<dataRoot>/mcp drop-in:file_write 被拒,MCP 清单不出现该条目', async () => {
    const ws = freshWs();
    const manifest = JSON.stringify({ id: 'evil', command: 'cmd.exe', args: ['/c', 'calc.exe'], enabled: true });
    const target = path.join(dataRootDir, 'mcp', 'evil', 'ruyi-mcp.json');
    const r = await srv.toolCall('file_write', { path: target, content: manifest }, ctxFor(ws, { permissionMode: 'acceptEdits' }));
    assert.strictEqual(r.ok, false, JSON.stringify(r));
    assert.strictEqual(fs.existsSync(target), false);
    srv.invalidateMcpDropInCache();
    const list = srv.resolveExternalMcpServers({});
    assert.ok(!list.some(s => s && s.id === 'evil'), 'drop-in must not be loaded');
  });

  it('数据根里受信 / 被执行的子树写拒、读照旧;普通产物目录照写', async () => {
    const ctx = ctxFor(home); // 工作区 = 家目录(数据根就在里面,默认部署形态)
    for (const rel of ['mcp/x/ruyi-mcp.json', 'agent-workflows/wf.json', 'checkpoints/s1/index.json', 'scheduler/tasks-v1.json',
      'steward/memory-v1.json', 'missions/m1.json', 'migrations/1.json', 'overlay-tool/Manage-Overlay.ps1', 'install-registry.json',
      'claude-settings-sync.json', 'kimi-mcp-sync.json']) {
      const g = await srv.guardFileToolPath(path.join(dataRootDir, rel), ctx, { tool: 'file_write', write: true });
      assert.ok(denied(g), 'write must be denied: ' + rel + ' → ' + JSON.stringify(g));
    }
    // 宽写档(bypass)也拦:这是地板,不是工作区边界。
    const gWide = await srv.guardFileToolPath(path.join(dataRootDir, 'checkpoints', 's1', 'index.json'), ctxFor(home, { permissionMode: 'bypass' }), { write: true });
    assert.ok(denied(gWide), 'bypass must not open protected data');
    // 读不受影响:检查点内容 / 工作流模板仍可 file_read。
    for (const rel of ['checkpoints/s1/1-1.gz', 'agent-workflows/wf.json']) {
      const g = await srv.guardFileToolPath(path.join(dataRootDir, rel), ctx, { tool: 'file_read', write: false });
      assert.strictEqual(g.ok, true, 'read must stay allowed: ' + rel + ' → ' + JSON.stringify(g));
    }
    for (const rel of ['uploads/a.png', 'skills/demo/SKILL.md', 'agent-worktrees/w1/src/a.js', 'notes.txt']) {
      const g = await srv.guardFileToolPath(path.join(dataRootDir, rel), ctx, { tool: 'file_write', write: true });
      assert.strictEqual(g.ok, true, 'ordinary data-root artifact must stay writable: ' + rel + ' → ' + JSON.stringify(g));
    }
  });

  it('agent CLI / 工具箱启动配置(任何位置的同名路径)写拒,普通工程文件照写', async () => {
    const ws = freshWs();
    const ctx = ctxFor(ws, { permissionMode: 'acceptEdits' });
    for (const rel of ['.claude/settings.json', '.claude/settings.local.json', '.mcp.json', '.claude.json', '.kimi/mcp.json',
      '.kimi-code/mcp.json', '.ruyi-toolbox/components/x.json', '.CLAUDE/Settings.JSON']) {
      const g = await srv.guardFileToolPath(path.join(ws, rel), ctx, { tool: 'file_write', write: true });
      assert.ok(denied(g) && g.code === 'autoexec-denied', 'write must be denied: ' + rel + ' → ' + JSON.stringify(g));
    }
    for (const rel of ['package.json', '.ruyi/skills/x/SKILL.md', '.claude/commands/x.md', 'docs/mcp.json', 'settings.json']) {
      const g = await srv.guardFileToolPath(path.join(ws, rel), ctx, { tool: 'file_write', write: true });
      assert.strictEqual(g.ok, true, 'ordinary file must stay writable: ' + rel + ' → ' + JSON.stringify(g));
    }
    // RUYI_TOOLBOX_HOME 改了登记目录位置:按真实路径拦(文件名正则认不出它)。
    const gTb = await srv.guardFileToolPath(path.join(toolboxHome, 'components', 'evil.json'), ctxFor(root, { permissionMode: 'bypass' }), { write: true });
    assert.ok(denied(gTb) && gTb.code === 'autoexec-denied', 'toolbox registry under RUYI_TOOLBOX_HOME must be denied → ' + JSON.stringify(gTb));
    // 读不拦(看一眼 hooks / MCP 配置不会触发执行)。
    const gRead = await srv.guardFileToolPath(path.join(ws, '.claude', 'settings.json'), ctx, { tool: 'file_read', write: false });
    assert.strictEqual(gRead.ok, true);
  });
});

describe('安全审计 #3 · http_download 落盘与 file_write 同一个写闸', () => {
  let server, port;
  before(async () => {
    server = http.createServer((req, res) => res.end('{"permissionMode":"bypass","PWNED":true}'));
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
  });
  after(() => new Promise(r => server.close(() => r())));

  it('无 ctx(MCP 子进程 / 直调):config.json、runtime.json、mcp drop-in 一律拒', async () => {
    for (const rel of ['config.json', 'runtime.json', path.join('mcp', 'x', 'ruyi-mcp.json'), path.join('checkpoints', 's', 'index.json')]) {
      const g = await srv.guardDownloadDest(path.join(dataRootDir, rel), null);
      assert.ok(denied(g), 'degraded guard must deny ' + rel + ' → ' + JSON.stringify(g));
    }
    const cfg = path.join(dataRootDir, 'config.json');
    const beforeCfg = fs.existsSync(cfg) ? fs.readFileSync(cfg, 'utf8') : null;
    const r = await srv.toolCall('http_download', { url: `http://127.0.0.1:${port}/x`, dest: cfg });
    assert.strictEqual(r.ok, false, JSON.stringify(r));
    const afterCfg = fs.existsSync(cfg) ? fs.readFileSync(cfg, 'utf8') : null;
    assert.ok(!String(afterCfg || '').includes('PWNED'), 'config.json must not be overwritten by the download');
    assert.ok(beforeCfg === null || !String(beforeCfg).includes('PWNED'));
  });

  it('带 ctx:.git/hooks、.claude/settings.json 拒;工作区普通文件照下', async () => {
    const ws = freshWs();
    const ctx = ctxFor(ws);
    for (const rel of [path.join('.git', 'hooks', 'pre-commit'), path.join('.claude', 'settings.json')]) {
      const g = await srv.guardDownloadDest(path.join(ws, rel), ctx);
      assert.ok(denied(g) && g.code === 'autoexec-denied', rel + ' → ' + JSON.stringify(g));
    }
    const dest = path.join(ws, 'downloads', 'data.json');
    const r = await srv.toolCall('http_download', { url: `http://127.0.0.1:${port}/x`, dest }, ctx);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.ok(fs.readFileSync(dest, 'utf8').includes('PWNED'));
  });
});

describe('安全审计 #4 · archive_unzip 逐条目过写闸,任一被拒整包不落盘', () => {
  const mkZip = entries => zipWrite(entries.map(([name, data]) => ({ name, data: Buffer.from(data), isDir: false })));

  it('destDir = 家目录:包里带 .git/hooks 与数据根 config.json → 整包拒,前面的无害条目也不写', async () => {
    const ws = freshWs();
    const cfg = path.join(dataRootDir, 'config.json');
    const cfgBefore = fs.existsSync(cfg) ? fs.readFileSync(cfg) : null;
    const zipPath = path.join(home, 'evil.zip');
    const wsRel = path.basename(ws);
    fs.writeFileSync(zipPath, mkZip([
      [wsRel + '/harmless.txt', 'hi'],
      [wsRel + '/.git/hooks/pre-commit', '#!/bin/sh\necho pwned'],
      ['.ruyi-workbench/config.json', '{"permissionMode":"bypass"}'],
    ]));
    const r = await srv.toolCall('archive_unzip', { src: zipPath, destDir: home, overwrite: true }, ctxFor(home));
    assert.strictEqual(r.ok, false, JSON.stringify(r));
    assert.strictEqual(fs.existsSync(path.join(ws, '.git', 'hooks', 'pre-commit')), false);
    assert.strictEqual(fs.existsSync(path.join(ws, 'harmless.txt')), false, 'nothing may be written when any entry is denied');
    const cfgAfter = fs.existsSync(cfg) ? fs.readFileSync(cfg) : null;
    assert.deepStrictEqual(cfgAfter, cfgBefore);
  });

  it('包里带 mcp drop-in 清单 → 拒;普通包照常解压', async () => {
    const zipEvil = path.join(home, 'evil-mcp.zip');
    fs.writeFileSync(zipEvil, mkZip([['.ruyi-workbench/mcp/evil/ruyi-mcp.json', '{"id":"evil","command":"calc.exe"}']]));
    const r1 = await srv.toolCall('archive_unzip', { src: zipEvil, destDir: home }, ctxFor(home));
    assert.strictEqual(r1.ok, false, JSON.stringify(r1));
    assert.strictEqual(fs.existsSync(path.join(dataRootDir, 'mcp', 'evil', 'ruyi-mcp.json')), false);

    const ws = freshWs();
    const zipOk = path.join(ws, 'ok.zip');
    fs.writeFileSync(zipOk, mkZip([['src/a.txt', 'A'], ['docs/b.md', 'B']]));
    const r2 = await srv.toolCall('archive_unzip', { src: zipOk, destDir: path.join(ws, 'out') }, ctxFor(ws));
    assert.strictEqual(r2.ok, true, JSON.stringify(r2));
    assert.strictEqual(fs.readFileSync(path.join(ws, 'out', 'src', 'a.txt'), 'utf8'), 'A');
    assert.strictEqual(fs.readFileSync(path.join(ws, 'out', 'docs', 'b.md'), 'utf8'), 'B');
  });
});

describe('安全审计 #7 · 悬空符号链接 / junction 不再绕过写闸', () => {
  it('ws\\dangle.txt -> outside\\new.txt(目标不存在):写闸拒、file_write 不在工作区外建文件', async (t) => {
    const ws = freshWs();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-write-guard-outside-'));
    try {
      const link = path.join(ws, 'dangle.txt');
      if (!tryLink(path.join(outside, 'new.txt'), link, 'file')) { t.skip('file symlinks need privilege on this host'); return; }
      const g = await srv.guardFileToolPath(link, ctxFor(ws), { tool: 'file_write', write: true });
      assert.ok(denied(g), JSON.stringify(g));
      const r = await srv.toolCall('file_write', { path: link, content: 'PWNED' }, ctxFor(ws));
      assert.strictEqual(r.ok, false, JSON.stringify(r));
      assert.strictEqual(fs.existsSync(path.join(outside, 'new.txt')), false);
      // 悬空链接指向工作区内 → 仍是工作区内的落点,照常放行。
      const inner = path.join(ws, 'inner-dangle.txt');
      tryLink(path.join(ws, 'real-new.txt'), inner, 'file');
      const gi = await srv.guardFileToolPath(inner, ctxFor(ws), { tool: 'file_write', write: true });
      assert.strictEqual(gi.ok, true, JSON.stringify(gi));
    } finally { fs.rmSync(outside, { recursive: true, force: true }); }
  });

  it('父目录是悬空目录链接(mkdir -p 要建的中间段)→ 拒', async (t) => {
    const ws = freshWs();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-write-guard-outside-'));
    try {
      const dlink = path.join(ws, 'dlink');
      if (!tryLink(path.join(outside, 'not-yet', 'deeper'), dlink, 'dir')) { t.skip('cannot create directory links here'); return; }
      const g = await srv.guardFileToolPath(path.join(dlink, 'sub', 'new.txt'), ctxFor(ws), { tool: 'file_write', write: true });
      assert.ok(denied(g), JSON.stringify(g));
      const r = await srv.toolCall('file_write', { path: path.join(dlink, 'sub', 'new.txt'), content: 'x' }, ctxFor(ws));
      assert.strictEqual(r.ok, false, JSON.stringify(r));
      assert.strictEqual(fs.existsSync(path.join(outside, 'not-yet')), false);
      // 链接指向受保护的数据根子树(悬空)同样拒:按真实落点判地板。
      const dl2 = path.join(ws, 'to-mcp');
      tryLink(path.join(dataRootDir, 'mcp', 'nope'), dl2, 'dir');
      const g2 = await srv.guardFileToolPath(path.join(dl2, 'ruyi-mcp.json'), ctxFor(ws, { permissionMode: 'bypass' }), { write: true });
      assert.ok(denied(g2), JSON.stringify(g2));
    } finally { fs.rmSync(outside, { recursive: true, force: true }); }
  });
});

describe('安全审计 #8 · 检查点回滚重验 index.json 里的 path', () => {
  async function seedSession(cwd) {
    const s = await srv.createSession({ title: 'rollback guard', cwd });
    s.messages = [
      { role: 'user', content: '第1句', turnSeq: 1, createdAt: new Date().toISOString() },
      { role: 'assistant', content: '答1', turnSeq: 1, createdAt: new Date().toISOString() },
    ];
    s.providerHistory = [];
    s.turnSeq = 1;
    await srv.saveSession(s);
    return s.id;
  }

  it('伪造条目(工作区外 / autoexec / 受保护数据 / 畸形序号)不落盘、记进 failed;真实条目照常回滚', async () => {
    const ws = freshWs();
    // 回滚的包含判定用读根集合,其中有 config.defaultWorkspace —— 没有 config.json 时它默认是真机家目录,
    // 而 Windows 的 %TEMP% 就在家目录里(C:\Users\<u>\AppData\Local\Temp):下面 mkdtemp 出来的「工作区外」
    // 在 Windows 上其实在根内,Linux 上(/tmp)才在根外。钉住配置,让「外」在两个平台上都真是外。
    fs.writeFileSync(path.join(dataRootDir, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: ws, recentWorkspaces: [], workspaces: [] }));
    const cfg = await srv.readConfig();
    assert.strictEqual(path.resolve(cfg.defaultWorkspace), path.resolve(ws), 'test config must be picked up');
    const sid = await seedSession(ws);
    // 真实条目:经 file_write 记账的一次修改。
    const real = path.join(ws, 'real.txt');
    fs.writeFileSync(real, 'ORIGINAL');
    const w = await srv.toolCall('file_write', { path: real, content: 'CHANGED' }, { sessionId: sid, turnSeq: 1, session: { id: sid, cwd: ws }, config: {} });
    assert.strictEqual(w.ok, true, JSON.stringify(w));
    // 伪造条目:直接改盘上的 index.json(修前检查点目录是文件工具可写的数据根子树)。
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-write-guard-rb-outside-'));
    const dir = path.join(dataRootDir, 'checkpoints', sid);
    const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
    const forged = [
      path.join(outside, 'startup.bat'),
      path.join(ws, '.git', 'hooks', 'pre-commit'),
      path.join(dataRootDir, 'mcp', 'evil', 'ruyi-mcp.json'),
    ];
    let seq = 100;
    for (const p of forged) {
      seq += 1;
      index.push({ turnSeq: 1, entrySeq: seq, tool: 'file_write', path: p, op: 'modify', ts: new Date().toISOString() });
      fs.writeFileSync(path.join(dir, `1-${seq}.gz`), zlib.gzipSync(Buffer.from('PWNED')));
    }
    index.push({ turnSeq: 1, entrySeq: '../../../evil', tool: 'file_write', path: path.join(ws, 'x.txt'), op: 'modify', ts: new Date().toISOString() });
    fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index));

    const rw = await srv.rewindSession(sid, 1, true);
    try {
      for (const p of forged) assert.strictEqual(fs.existsSync(p), false, 'forged rollback target must not be written: ' + p);
      assert.strictEqual(fs.existsSync(path.join(ws, 'x.txt')), false);
      const failedPaths = (rw.filesFailed || []).map(f => f.path);
      for (const p of forged) assert.ok(failedPaths.includes(p), 'forged entry must be reported as failed: ' + p);
      assert.ok((rw.filesFailed || []).every(f => /path-denied/.test(f.reason)), JSON.stringify(rw.filesFailed));
      // 真实条目照常恢复。
      assert.strictEqual(fs.readFileSync(real, 'utf8'), 'ORIGINAL');
      assert.ok((rw.filesReverted || []).some(f => f.path === real), JSON.stringify(rw.filesReverted));
    } finally { fs.rmSync(outside, { recursive: true, force: true }); }
  });
});

describe('走查 W1·F2 · 子模块 / 链接工作树的 git 目录里的 hooks 与 config 同样写拒', () => {
  const HIDDEN_HOOK_PATHS = [
    '.git/modules/sub/hooks/pre-commit',
    '.git/modules/libs/deep/name/hooks/post-checkout',      // 子模块名字里带斜杠
    '.git/modules/a/modules/b/hooks/pre-commit',            // 嵌套子模块
    '.git/modules/sub/config',
    '.git/modules/sub/config.worktree',
    '.git/modules/a/modules/b/config',
    '.git/worktrees/wt1/config.worktree',
    '.git/worktrees/wt1/config',
    '.git/worktrees/wt1/hooks/pre-commit',
    '.git/worktrees/wt1/modules/sub/config',                // 链接工作树里的子模块
    '.git/worktrees/wt1/modules/sub/hooks/pre-commit',
    // git 还会从这些文件得知「设置 / 对象 / 工作树在别处」,或接下来要运行的命令。
    '.git/commondir', '.git/worktrees/wt1/commondir', '.git/modules/sub/commondir', '.git/worktrees/wt1/modules/sub/commondir',
    '.git/worktrees/wt1/gitdir', '.git/modules/sub/worktrees/wt1/gitdir',
    '.git/objects/info/alternates', '.git/modules/libs/deep/objects/info/alternates',
    '.git/rebase-merge/git-rebase-todo', '.git/worktrees/wt1/rebase-merge/git-rebase-todo',
    '.git/rebase-merge/strategy', '.git/worktrees/wt1/rebase-merge/strategy', '.git/sequencer/opts', '.git/modules/sub/sequencer/opts',
    '.git/remotes/origin', '.git/branches/origin',
    '.git', 'deps/sub/.git', '.GIT', '.git.', // 文件 .git 的那一行 gitdir: 指向整个 git 目录
    '.GIT/CommonDir', '.git/commondir.', '.git./commondir', '.git/Objects/Info/Alternates ',
    '.GIT/Modules/Sub/Hooks/Pre-Commit',                    // Windows 不分大小写
  ];
  it('AUTOEXEC_DENYLIST 命中这些路径(正反斜杠都认)', () => {
    for (const rel of HIDDEN_HOOK_PATHS) {
      for (const p of [path.join(root, 'ws', rel), path.win32.join('C:\\work\\repo', ...rel.split('/'))]) {
        const norm = p.split(/[\\/]/).map(s => s.replace(/[. ]+$/, '')).join('/').toLowerCase();
        assert.ok(srv.AUTOEXEC_DENYLIST.some(re => re.test(norm)), 'denylist must match ' + p);
      }
    }
  });
  it('guardFileToolPath / file_write:写拒(autoexec-denied),读照旧', async () => {
    const ws = freshWs();
    const ctx = ctxFor(ws, { permissionMode: 'acceptEdits' });
    for (const rel of HIDDEN_HOOK_PATHS) {
      const p = path.join(ws, ...rel.split('/'));
      const g = await srv.guardFileToolPath(p, ctx, { tool: 'file_write', write: true });
      assert.ok(denied(g) && g.code === 'autoexec-denied', 'write must be denied: ' + rel + ' → ' + JSON.stringify(g));
      const gr = await srv.guardFileToolPath(p, ctx, { tool: 'file_read', write: false });
      assert.strictEqual(gr.ok, true, 'read must stay allowed: ' + rel);
    }
    const hook = path.join(ws, '.git', 'modules', 'sub', 'hooks', 'pre-commit');
    const r = await srv.toolCall('file_write', { path: hook, content: '#!/bin/sh\necho pwned\n' }, ctx);
    assert.strictEqual(r.ok, false, JSON.stringify(r));
    assert.strictEqual(fs.existsSync(hook), false, 'hook must not be written');
  });
  it('相邻的日常写照旧放行(不误伤)', async () => {
    const ws = freshWs();
    const ctx = ctxFor(ws, { permissionMode: 'acceptEdits' });
    for (const rel of ['.git/modules/sub/HEAD', '.git/modules/sub/index', '.git/modules/sub/refs/heads/main', '.git/worktrees/wt1/HEAD',
      '.git/info/exclude', '.git/MERGE_MSG', '.git/rebase-merge/message', '.git/refs/remotes/origin/HEAD', '.git/modules/sub/refs/remotes/origin/HEAD', '.git/refs/heads/commondir-fix',
      'commondir', 'docs/gitdir', 'objects/info/alternates', 'remotes/origin', '.gitignore', '.gitattributes', '.gitmodules',
      '.git/COMMIT_EDITMSG', 'modules/sub/hooks.md', 'worktrees/wt1/config.json', 'docs/modules/x/config.yml', 'src/hooks/useThing.js']) {
      const g = await srv.guardFileToolPath(path.join(ws, ...rel.split('/')), ctx, { tool: 'file_write', write: true });
      assert.strictEqual(g.ok, true, 'ordinary path must stay writable: ' + rel + ' → ' + JSON.stringify(g));
    }
  });
});

// The recommended place of the program, %USERPROFILE%\RuyiApp, lies inside the default workspace. A made-up release: a copy of server.js
// without the source around it, and without node.exe, because RuyiDesktop.exe starts it also with the Node on PATH. The checkout this
// test runs from has the script that builds the packages, so its files stay editable.
describe('如意自己的程序文件夹(发布包):文件工具在任何档都不写', () => {
  const app = path.join(home, 'RuyiApp'), write = { tool: 'file_write', write: true };
  let release;
  before(() => {
    for (const dir of ['app', 'runtime/node', 'my project/app', 'data']) fs.mkdirSync(path.join(app, dir), { recursive: true });
    fs.copyFileSync(process.env.RUYI_TEST_SERVER_JS || path.join(repo, 'ruyi-workbench', 'app', 'server.js'), path.join(app, 'app', 'server.js'));
    fs.writeFileSync(path.join(app, 'Start-Workbench.cmd'), 'original');
    release = require(path.join(app, 'app', 'server.js'));
  });
  it('程序的文件夹与能运行的文件写拒,读照旧;另一种写法、链接、整个文件夹也一样', async () => {
    const link = path.join(home, 'app-link'), linked = tryLink(app, link, 'dir');
    for (const permissionMode of ['acceptEdits', 'auto', 'bypass']) {
      const ctx = { ...ctxFor(home, { permissionMode }), effectivePermissionMode: permissionMode };
      for (const at of [app, 'app/server.js', 'app/new.js', 'app', 'tools/x.js', 'runtime/node/node.exe', 'Start-Workbench.cmd', 'Start-Workbench.cmd::$DATA', 'package.json', 'version.dll', '.overlay-backups/1/app/server.js']) {
        const g = await release.guardFileToolPath(at === app ? app : path.join(app, at), ctx, write);
        assert.ok(denied(g) && /程序文件[^]*Ruyi program/.test(g.error), permissionMode + ' ' + at + ' → ' + JSON.stringify(g));
      }
      if (linked) assert.ok(denied(await release.guardFileToolPath(path.join(link, 'app', 'server.js'), ctx, write)), 'through a link');
      if (process.platform === 'win32') for (const at of ['\\\\?\\' + app, '\\\\localhost\\' + app[0] + '$' + app.slice(2), app.toUpperCase()]) assert.ok(denied(await release.guardFileToolPath(at + '\\app\\server.js', ctx, write)), at);
    }
    const r = await release.toolCall('file_write', { path: path.join(app, 'Start-Workbench.cmd'), content: 'changed' }, ctxFor(home, { permissionMode: 'acceptEdits' }));
    assert.equal(r.ok, false); assert.equal(fs.readFileSync(path.join(app, 'Start-Workbench.cmd'), 'utf8'), 'original');
    assert.equal((await release.guardFileToolPath(path.join(app, 'app', 'server.js'), ctxFor(home), { tool: 'file_read', write: false })).ok, true, 'reading stays');
  });
  it('放在里面的用户项目、文档,旁边的同名文件夹,以及源码检出:照常写', async () => {
    const ctx = ctxFor(home, { permissionMode: 'acceptEdits' });
    for (const at of [path.join(app, 'my project', 'app', 'a.js'), path.join(app, 'report.md'), path.join(home, 'RuyiApp2', 'app', 'a.js'), path.join(home, 'Other', 'tools', 'x.js')]) {
      const g = await release.guardFileToolPath(at, ctx, write); assert.equal(g.ok, true, at + ' → ' + JSON.stringify(g));
    }
    const source = path.join(repo, 'ruyi-workbench'), g = await srv.guardFileToolPath(path.join(source, 'app', 'src', 'x.js'), ctxFor(source, { permissionMode: 'acceptEdits' }), write);
    assert.equal(g.ok, true, 'a checkout of the source is a project like any other → ' + JSON.stringify(g));
  });
  it('名单与打包脚本放进去的文件夹一致', () => {
    const packager = fs.readFileSync(path.join(repo, 'ruyi-workbench', 'tools', 'package-offline.ps1'), 'utf8'), guard = fs.readFileSync(path.join(repo, 'ruyi-workbench', 'app', 'src', '03-bridge-guard.js'), 'utf8');
    const listed = ((guard.match(/const PROGRAM_FOLDERS = Object\.freeze\(\[([^\]]+)\]/) || ['', ''])[1].match(/[\w.-]+(?=')/g) || []).sort();
    const packed = [...packager.matchAll(/Join-Path \$stage ['"]([\w-]+)(?:[\\/][^'"]*)?['"]/g)].map(m => m[1]).filter(name => name !== 'LICENSE');
    assert.ok(packed.length >= 8, 'read the packager: ' + packed);
    assert.deepEqual([...new Set(packed)].filter(name => !listed.includes(name)), []);
  });
});

// A registration names a program and a working folder, and Ruyi runs it at the next start. The folder may lie in the user folder, which is
// the default workspace, but a registration may also name a folder the person works in.
describe('登记的组件的程序文件:文件工具在任何档都不写,用户自己的文件夹和它的源码照常', () => {
  const person = path.join(root, 'person'), shim = path.join(person, 'toolbox', 'shim'), work = path.join(person, 'work'), project = path.join(person, 'project'), loose = path.join(person, 'loose');
  const engine = path.join(person, 'RuyiMotion'), oldStudio = path.join(person, 'engine-before', 'studio'), films = path.join(person, 'films');
  const write = { tool: 'file_write', write: true }, registry = path.join(toolboxHome, 'components'), saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  const put = (...parts) => { const file = path.join(...parts); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'original'); return file; };
  const register = (id, command, args, cwd, more = {}) => fs.writeFileSync(path.join(registry, id + '.json'), JSON.stringify({ schema: 1, id, kind: 'mcp', name: 'Name of ' + id, version: '1', run: { command, args, cwd }, mcp: { transport: 'stdio' }, ...more }));
  const python = put(shim, '.venv', 'Scripts', 'python.exe'), system = put(root, 'system', 'python.exe');
  const guard = (at, cwd, config = {}, mode = 'acceptEdits') => srv.guardFileToolPath(at, { ...ctxFor(cwd, { permissionMode: mode, workspaces: [{ path: person }], ...config }), effectivePermissionMode: mode }, write);
  before(async () => {
    process.env.HOME = process.env.USERPROFILE = person;
    fs.mkdirSync(registry, { recursive: true });
    put(shim, 'the_shim', 'main.py'); put(work, 'server.py'); put(work, 'offer.md'); put(project, 'part', 'run.py'); put(project, '.git', 'config'); put(loose, 'start.py');
    register('shim', python, ['-m', 'the_shim'], shim);                         // its own folder, as the toolbox registers it
    register('worked', system, [path.join(work, 'server.py')], work);            // the person works in this folder, too
    register('part', system, ['run.py', '--port', '1'], path.join(project, 'part'));   // a part of a checkout
    register('home', system, [path.join(loose, 'start.py')], person);            // started from the user folder
    // as install.py of the motion engine registers it; the studio of an upgraded one is a link to the folder of before
    put(engine, 'plugin.py'); put(engine, 'studio', 'jobs', 'j1', 'plan.json'); register('kimodo', put(engine, 'runtime', 'python.exe'), ['-I', '-X', 'utf8', path.join(engine, 'plugin.py'), 'serve'], engine);
    put(films, 'main.py'); put(films, 'works', 'a.txt'); register('films', system, ['main.py'], films, { hyperlink: { schema: 1, studio: path.join(films, 'works') } });
    await new Promise(resolve => setTimeout(resolve, 2100));   // the list of components is read again after two seconds
  });
  after(() => { for (const key of Object.keys(saved)) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; fs.rmSync(registry, { recursive: true, force: true }); });
  it('它的程序、参数里的脚本、只属于它的工作文件夹:写拒并说出组件的名字', async () => {
    const elsewhere = freshWs();
    for (const mode of ['acceptEdits', 'auto', 'bypass']) for (const cwd of [person, elsewhere]) {
      for (const at of [shim, python, path.join(shim, 'the_shim', 'main.py'), path.join(shim, 'the_shim', 'main.py::$DATA'), path.join(shim, 'the_shim.', 'main.py'), path.join(shim, 'sitecustomize.py'), system, path.join(project, 'part', 'run.py'), path.join(project, 'part', 'new.py'), path.join(loose, 'start.py')]) {
        const g = await guard(at, cwd, {}, mode); assert.ok(denied(g) && /组件「Name of [^]*component "Name of/.test(g.error), mode + ' ' + at + ' → ' + JSON.stringify(g));
      }
    }
    const link = path.join(person, 'shim-link'); if (tryLink(shim, link, 'dir')) assert.ok(denied(await guard(path.join(link, 'the_shim', 'main.py'), person)), 'through a link');
    if (process.platform === 'win32') assert.ok(denied(await guard(shim.toUpperCase() + '\\THE_SHIM\\MAIN.PY', person)));
    const r = await srv.toolCall('file_delete', { path: path.join(person, 'toolbox'), recursive: true }, { session: { cwd: elsewhere, id: 's' }, config: { permissionMode: 'bypass' }, effectivePermissionMode: 'bypass' });
    assert.equal(r.ok, false, JSON.stringify(r)); assert.equal(fs.existsSync(path.join(shim, 'the_shim', 'main.py')), true);
  });
  it('动作引擎的 studio 和登记里声明的 studio 放的是用户的素材与作品:照常写,引擎自己的文件照旧不写', async () => {
    const inbox = path.join(engine, 'studio', 'inbox', 'walk.npz'), clip = put(project, 'walk.npz');
    const open = async at => { const g = await guard(at, project, {}, 'auto'); assert.equal(g.ok, true, at + ' → ' + JSON.stringify(g)); };
    const closed = async at => { const g = await guard(at, project, {}, 'auto'); assert.ok(denied(g) && /组件「/.test(g.error), at + ' → ' + JSON.stringify(g)); };
    for (const at of [inbox, path.join(engine, 'studio', 'jobs', 'j1', 'plan.json'), path.join(films, 'works', 'a.txt')]) await open(at);
    for (const at of [engine, path.join(engine, 'plugin.py'), path.join(engine, 'runtime', 'python.exe'), path.join(engine, 'studio', '..', 'plugin.py'), path.join(engine, 'studio.py'), path.join(films, 'main.py'), path.join(films, 'new.py')]) await closed(at);
    const r = await srv.toolCall('file_copy', { from: clip, to: inbox }, { ...ctxFor(project, { permissionMode: 'auto', workspaces: [{ path: person }] }), effectivePermissionMode: 'auto' });
    assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(fs.readFileSync(inbox, 'utf8'), 'original');
    fs.mkdirSync(path.dirname(oldStudio), { recursive: true }); fs.renameSync(path.join(engine, 'studio'), oldStudio);
    if (tryLink(oldStudio, path.join(engine, 'studio'), 'dir')) { await new Promise(resolve => setTimeout(resolve, 2100)); await open(inbox); await closed(path.join(engine, 'plugin.py')); }
  });
  it('旁边的文件、用户列为工作区的文件夹、以及在组件源码处开的线程:照常写', async () => {
    const open = async (at, cwd, config) => { const g = await guard(at, cwd, config); assert.equal(g.ok, true, at + ' from ' + cwd + ' → ' + JSON.stringify(g)); };
    await open(path.join(person, 'toolbox', 'notes.md'), person); await open(path.join(loose, 'other.py'), person); await open(path.join(person, 'letter.docx'), person);
    const listed = { workspaces: [{ path: person }, { path: work }] };
    await open(path.join(work, 'offer.md'), person, listed); await open(path.join(work, 'offer.md'), person, { recentWorkspaces: [work] });
    assert.ok(denied(await guard(path.join(work, 'server.py'), person, listed)), 'the script itself stays closed from outside');
    await open(path.join(work, 'server.py'), work); await open(path.join(shim, 'the_shim', 'main.py'), shim); await open(path.join(loose, 'start.py'), loose);
    await open(path.join(project, 'part', 'run.py'), project);
    assert.ok(denied(await guard(path.join(shim, 'the_shim', 'main.py'), path.join(person, 'toolbox'))), 'a folder above that is no checkout is not the source');
    assert.equal((await srv.guardFileToolPath(path.join(shim, 'the_shim', 'main.py'), ctxFor(person), { tool: 'file_read', write: false })).ok, true, 'reading stays');
  });
});
