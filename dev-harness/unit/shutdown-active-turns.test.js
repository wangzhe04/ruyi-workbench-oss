'use strict';
// 走查 2026-10-08(13 cleanupMcp):关服收尾(exit / SIGINT / SIGTERM / uncaughtException)修前只停 MCP、shell、toolbox,
// activeChildren 里在途的 Claude / Kimi CLI 回合子进程没人管 —— 服务退了它们变孤儿,继续把当前回合跑完。
// 现在收尾逐个走 stopSession(id, 'shutdown')(13 stopAllActiveTurnsSync)。
//   [S1] 收尾原语:登记表里挂一个真子进程(长睡的 node)→ stopAllActiveTurnsSync 返回 1、登记表清空、子进程被杀;
//        一项抛错不拦后面的。跨平台(Windows 上 killChildTree 走 PowerShell 那一支)。
//   [S2] 真服务 + 假 CLI(WCW_FAKE_CLAUDE 指到一个记下 pid 后永不收尾的小脚本):回合在途时给服务发 SIGTERM →
//        服务退出后 CLI 子进程也没了。修前它活着(孤儿)。Windows 上外发 SIGTERM 是无条件终止、走不到收尾,跳过。
//   [S3] 语义引擎的退出确认不了(一直不回 / 回「没观察到」)→ 服务仍在限时内退出、退出码 1。修前只设 exitCode 就返回,
//        开着的页面(SSE 长连接)让进程永远不退、继续占着数据目录(2026-12-22「有时候关不掉」)。跨平台:用预载脚本触发收尾。
// 反向验证:RUYI_TEST_SERVER_JS 指到修前产物 → [S1] 因 stopAllActiveTurnsSync 不存在而红(ReferenceError);
// [S2] 用的是工作树里的 server.js,拿修前产物覆盖后跑会红(CLI 子进程活过服务)。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-shutdown-turns-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.RUYI_HOME = root;
process.env.HOME = root;
process.env.USERPROFILE = root;
const { loadServerInternals } = require('../lib/server-internals');
const { killOwnTree } = require('../lib/kill-own-tree');
const { getFreePort } = require('../free-port.js');
const { stopAllActiveTurnsSync, activeChildren } = loadServerInternals(['stopAllActiveTurnsSync', 'activeChildren']);

const sleep = ms => new Promise(r => setTimeout(r, ms));
const deadline = ms => new Promise(r => { const t = setTimeout(() => r(null), ms); if (t.unref) t.unref(); });   // 不拖住进程退出
const pidAlive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function waitUntil(fn, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return Boolean(await fn()); }
const spawned = [];
after(() => { for (const c of spawned) { try { killOwnTree(c); } catch { /* gone */ } } try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows 句柄迟放 */ } });

test('[S1] stopAllActiveTurnsSync:登记表里每一项都走 stopSession,子进程被杀、登记表清空、一项抛错不拦后面', async () => {
  const child = cp.spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  spawned.push(child);
  const exited = new Promise(r => child.once('exit', () => r(true)));
  activeChildren.set('sess_shutdown_a', { child, pid: child.pid, state: 'running', startedAt: Date.now() });
  // 第二项:abort 抛错的原生引擎项 —— 收尾吞掉它,照样往下走
  let aborted = 0;
  activeChildren.set('sess_shutdown_b', { abort: () => { aborted += 1; throw new Error('boom'); }, state: 'running' });
  const stopped = stopAllActiveTurnsSync('shutdown');
  assert.equal(stopped, 2, '两项都算停了');
  assert.equal(aborted, 1, '原生引擎项的在途请求被 abort');
  assert.equal(activeChildren.size, 0, '登记表清空');
  const gone = await Promise.race([exited, deadline(15000)]);
  assert.equal(gone, true, 'CLI 子进程(整棵树)被杀');
});

test('[S2] 真服务回合在途时收到 SIGTERM → 退出后 CLI 子进程不留孤儿', { skip: process.platform === 'win32' ? 'Windows 上外发 SIGTERM 是无条件终止,走不到收尾' : false }, async () => {
  const home = path.join(root, 's2');
  const work = path.join(home, 'work');
  fs.mkdirSync(work, { recursive: true });
  const pidFile = path.join(home, 'cli.pid');
  const hangCli = path.join(home, 'hang-cli.js');
  // 假 CLI:记下自己的 pid、吐一行 init,然后永不收尾(真 CLI 正跑着一个长回合)
  fs.writeFileSync(hangCli, [
    "const fs = require('fs');",
    `fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));`,
    "process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', session_id: 'hang', tools: [], model: 'fake' }) + '\\n');",
    'setInterval(() => {}, 1000);',
  ].join('\n'));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
    configSchema: 13, permissionMode: 'bypass', engineMode: 'print', defaultWorkspace: work, activeProvider: '',
    autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false },
  }, null, 2));
  const port = await getFreePort();
  const wbDir = path.resolve(__dirname, '../../ruyi-workbench');
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], {
    cwd: wbDir, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: home, RUYI_HOME: home, HOME: home, USERPROFILE: home, WCW_FAKE_CLAUDE: hangCli },
  });
  spawned.push(wb);
  wb.stderr.on('data', () => {});
  const wbExited = new Promise(r => wb.once('exit', (code, signal) => r({ code, signal })));
  const health = () => new Promise(resolve => {
    const r = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 1500 }, res => { res.resume(); res.on('end', () => resolve(res.statusCode === 200)); });
    r.on('error', () => resolve(false)); r.on('timeout', () => { r.destroy(); resolve(false); });
  });
  assert.ok(await waitUntil(health, 45000), '服务起来了');
  const raw = JSON.stringify({ message: '跑一个长回合', cwd: work });
  const req = http.request({ host: '127.0.0.1', port, path: '/api/chat/stream', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, res => { res.resume(); });
  req.on('error', () => { /* 服务退出时流被切断,预期 */ });
  req.end(raw);
  assert.ok(await waitUntil(() => fs.existsSync(pidFile) && Number(fs.readFileSync(pidFile, 'utf8')) > 0, 30000), '回合起了 CLI 子进程');
  const cliPid = Number(fs.readFileSync(pidFile, 'utf8'));
  assert.ok(pidAlive(cliPid), 'CLI 子进程此刻活着');
  await sleep(300);
  process.kill(wb.pid, 'SIGTERM');
  const ex = await Promise.race([wbExited, deadline(15000)]);
  assert.ok(ex, '服务在 SIGTERM 后退出');
  const gone = await waitUntil(() => !pidAlive(cliPid), 5000);
  if (!gone) { try { process.kill(cliPid, 'SIGKILL'); } catch { /* gone */ } }
  assert.equal(gone, true, `服务退出后 CLI 子进程(pid ${cliPid})不该还活着(修前变孤儿)`);
});

for (const [name, reply] of [['一直不回', 'new Promise(() => {})'], ['没观察到退出', "Promise.resolve({ ok: false, cleanupStatus: 'uncertain', workerExited: false })"]]) {
  test(`[S3] 语义引擎${name} → 服务仍在限时内退出`, async () => {
    const home = fs.mkdtempSync(path.join(root, 's3-'));
    const wbDir = path.resolve(__dirname, '../../ruyi-workbench');
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
      configSchema: 14, defaultWorkspace: home, semanticRetrievalV1: false, stewardEnabledV1: false, schedulerEnabledV1: false,
      autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false },
    }));
    const go = path.join(home, 'go');
    // 只换掉那一个钩子的回话,再从里面触发真的 SIGTERM 处理器(Windows 不投递外发的 SIGTERM)。
    const preload = path.join(home, 'preload.cjs');
    fs.writeFileSync(preload, `const fs=require('fs'),Module=require('module'),compile=Module.prototype._compile;
Module.prototype._compile=function(source,file){return compile.call(this,/[\\\\/]app[\\\\/]server\\.js$/.test(file)?source+${JSON.stringify(';SemanticRuntimeHooks.shutdown=()=>' + reply + ';')}:source,file);};
const timer=setInterval(()=>{if(process.listenerCount('SIGTERM')&&fs.existsSync(${JSON.stringify(go)})){clearInterval(timer);process.emit('SIGTERM');}},50);`);
    const port = await getFreePort();
    const wb = cp.spawn(process.execPath, ['--require', preload, 'app/server.js', 'serve', '--port', String(port)], {
      cwd: wbDir, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: home, RUYI_HOME: home, HOME: home, USERPROFILE: home },
    });
    spawned.push(wb);
    wb.stderr.resume();
    const wbExited = new Promise(r => wb.once('exit', code => r({ code })));
    const runtime = path.join(home, 'runtime.json');
    assert.ok(await waitUntil(() => fs.existsSync(runtime), 45000), '服务起来了');
    const { token } = JSON.parse(fs.readFileSync(runtime, 'utf8'));
    let streaming = false;   // 开着的页面:一条不会自己断的事件流
    const page = http.get({ host: '127.0.0.1', port, path: '/api/events/stream', agent: false, headers: { 'x-wcw-token': token } }, res => { streaming = res.statusCode === 200; res.on('error', () => {}); res.resume(); });
    page.on('error', () => {});
    assert.ok(await waitUntil(() => streaming, 10000), '页面的事件流连着');
    fs.writeFileSync(go, '1');
    const ex = await Promise.race([wbExited, deadline(20000)]);
    page.destroy();
    assert.ok(ex, '服务在限时内退出');
    assert.equal(ex.code, 1, '退出码说明收尾没有确认');
  });
}
