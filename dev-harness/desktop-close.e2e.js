'use strict';
// 桌面窗口「有时候关不掉」(2026-12-22 用户反馈)的回归件。真的 ServerHost(DesktopLifetimeHost.cs)+ 真的 serve + 它的 Job。
//
// 修前窗口只在「服务收完尾、而且它启动过的程序一个不剩」时才肯关,任何一处落空就永久判成 uncertain,之后每次点叉都直接
// 返回失败,只能去任务管理器。三条真实情形:
//   L 助手打开过别的程序 —— 一个有窗口的(用户可能正在用),一个没窗口的后台进程,启动它们的那个 shell 早退了,杀树找不到:
//     关得掉;有窗口的继续开着,没窗口的随如意结束;
//   T 收进托盘的程序(窗口藏着,或者像 Ollama 那样只有托盘图标、窗口连标题都没有)也是用户在用的:继续开着。只建了隐藏消息窗口的后台程序、藏起来的控制台、无界面浏览器不算,照样结束;
//     问托盘图标用的是替身,不在跑测试的人的任务栏上放东西;托盘不答话(资源管理器卡住)时照样关得掉;
//   D 「再等等 / 强制关闭」那句话在 100% 到 300% 的缩放下都放得下;
//   C 服务自己先没了(崩溃 / 被结束):关得掉;
//   K 关到一半服务没了:照样关得掉;
//   F 用户选「强制关闭」:服务结束、关得掉;
//   S 数据是 3.1 加密过的:3.3 不打开它,窗口里是一页说明,关得掉,数据一个字节不变。
// 另外两条是反面:
//   E Windows 问能不能关机、随后又取消了:如意照常可用;真的关机才收尾;
//   H 启动时正在收尾上一次没做完的数据维护:算「正在维护」,窗口不提供强制关闭。
// 只杀本件自己起的进程(按 pid,且核过创建时间)。判定行:`DESKTOP CLOSE E2E: ALL PASS`。
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process'), http = require('node:http');
const { createRunner } = require('./lib/harness.js');
const { fixtureChildEnv } = require('./lib/fixture-home.js');
const { findBrowserExecutable } = require('./lib/browser-path');
const { stopRuyiTestBrowsers } = require('./lib/browser-cleanup');
const { processRows, sameProcess } = require('./lib/windows-lifetime-processes.cjs');

const t = createRunner('DESKTOP CLOSE'), { ok } = t;
const WB = path.resolve(__dirname, '../ruyi-workbench');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(read, ms, what) {
  const end = Date.now() + ms;
  for (;;) { const value = await read(); if (value) return value; if (Date.now() >= end) throw Error(what + ' timed out'); await sleep(50); }
}
const readJson = file => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };

function compile(root) {
  const csc = path.join(process.env.WINDIR, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const probe = path.join(root, 'probe.exe'), window = path.join(root, 'window.exe'), windowSource = path.join(root, 'window.cs');
  // 屏幕外的一个真窗口:IsWindowVisible 为真,又不打扰跑测试的人。两分钟后自己退,测试中断也不会留下它。
  // 第二个参数:tray = 显示过一次就藏起来(收进托盘的样子,只是不放图标);icon = 从没显示过、窗口没有标题(Ollama 的样子);service = 没有窗口的后台程序,但和真的一样建了几种收系统消息用的隐藏窗口。
  fs.writeFileSync(windowSource, `using System;using System.Drawing;using System.IO;using System.Windows.Forms;
class N:NativeWindow{public N(string title,int style,int size){CreateHandle(new CreateParams{Caption=title,Style=style,X=-3000,Y=-3000,Width=size,Height=size});}}
class W:Form{protected override bool ShowWithoutActivation{get{return true;}}
static void Service(string file){Microsoft.Win32.SystemEvents.UserPreferenceChanged+=delegate{};using(var g=Graphics.FromHwnd(IntPtr.Zero))g.MeasureString("x",SystemFonts.DefaultFont);
N[] hidden={new N("ADB Power Notification Window",unchecked((int)0x80000000),0),new N("theAwtToolkitWindow",0x08000000,300),new N("Service Notification Sink",0,0),new N("",0x00CF0000,300)};
File.WriteAllText(file,System.Diagnostics.Process.GetCurrentProcess().Id.ToString());var t=new Timer{Interval=120000};t.Tick+=delegate{Application.Exit();};t.Start();Application.Run();GC.KeepAlive(hidden);}
[STAThread]static void Main(string[] a){string mode=a.Length>1?a[1]:"";if(mode=="service"){Service(a[0]);return;}if(mode=="icon"){var only=new N("",0x00CF0000,300);File.WriteAllText(a[0],System.Diagnostics.Process.GetCurrentProcess().Id.ToString());var stop=new Timer{Interval=120000};stop.Tick+=delegate{Application.Exit();};stop.Start();Application.Run();GC.KeepAlive(only);return;}var f=new W{StartPosition=FormStartPosition.Manual,Location=new Point(-3000,-3000),Size=new Size(120,80),ShowInTaskbar=false,Text="ruyi close fixture"};
f.Shown+=delegate{if(mode=="tray"){f.ShowInTaskbar=false;f.Hide();}File.WriteAllText(a[0],System.Diagnostics.Process.GetCurrentProcess().Id.ToString());};
var t=new Timer{Interval=120000};t.Tick+=delegate{f.Close();};t.Start();Application.Run(f);}}`);
  const refs = ['/r:System.dll', '/r:System.Core.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.Web.Extensions.dll'];
  const build = args => cp.execFileSync(csc, ['/nologo', '/platform:x64', '/codepage:65001', ...refs, ...args], { windowsHide: true, timeout: 60000, stdio: 'pipe' });
  build(['/target:exe', '/main:RuyiDesktop.DesktopLifetimeProbe', '/out:' + probe, path.join(WB, 'desktop/RuyiDesktop.cs'), path.join(WB, 'desktop/DesktopLifetimeHost.cs'),
    path.join(__dirname, 'fixtures/desktop-lifetime-probe.cs'), path.join(__dirname, 'fixtures/desktop-nested-job.cs')]);
  build(['/target:winexe', '/out:' + window, windowSource]);
  // 外壳在构造函数里就建 WebView2;旁边没有这个文件它会弹提示框。
  fs.copyFileSync(path.join(WB, 'desktop/WebView2Loader.dll'), path.join(root, 'WebView2Loader.dll'));
  return { probe, window };
}

function openScene(root, name, exe, mode, base = WB, leftovers = null, prepare = null) {
  const dir = path.join(root, name), data = path.join(dir, 'data'), temp = path.join(dir, 'temp');
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(temp);
  const { env } = fixtureChildEnv({ perTest: true });
  Object.assign(env, { RUYI_HOME: data, TEMP: temp, TMP: temp, WCW_TEST_NO_NET_ANCHORS: '1' });
  for (const key of Object.keys(env)) if (/^(?:ANTHROPIC_|OPENAI_|DEEPSEEK_|KIMI_|CLAUDE_|CODEX_|RUYI_(?:INTERNAL_|MAINTENANCE_|DESKTOP_|TEST_)|WIN_CLAUDE_WORKBENCH_HOME)/i.test(key)) delete env[key];
  const files = Object.fromEntries(['idle', 'window', 'cli', 'tray', 'icon', 'service', 'console'].map(key => [key, path.join(dir, key + '.pid')]));
  // 假 CLI:扮演「助手跑了一条命令,命令里把别的程序打开就返回了」。start 起的程序父进程(cmd)随即退出,杀进程树找不到它们。
  const idle = path.join(dir, 'idle.cjs'), cli = path.join(dir, 'cli.cjs');
  fs.writeFileSync(idle, `require('fs').writeFileSync(process.argv[2] || ${JSON.stringify(files.idle)}, String(process.pid)); setTimeout(() => process.exit(), 120000);`);
  const js = value => JSON.stringify(value).slice(1, -1), extra = !leftovers ? '' : `
open('start "" "${js(exe.window)}" "${js(files.tray)}" tray');
open('start "" "${js(exe.window)}" "${js(files.icon)}" icon');
open('start "" "${js(exe.window)}" "${js(files.service)}" service');
cp.spawnSync('powershell.exe',['-NoProfile','-Command',"Start-Process -FilePath '"+process.execPath+"' -ArgumentList '\\"${js(js(idle))}\\"','\\"${js(js(files.console))}\\"' -WindowStyle Hidden"],{windowsHide:true,stdio:'ignore'});
${leftovers.browser ? `open('start "" "${js(leftovers.browser)}" --headless=new --disable-gpu --no-first-run --no-default-browser-check --disable-extensions --disable-sync --disable-background-networking --remote-debugging-port=0 "--user-data-dir=${js(leftovers.profile)}" about:blank');` : ''}`;
  fs.writeFileSync(cli, `const cp=require('child_process'),fs=require('fs');
process.stdout.write(JSON.stringify({type:'system',subtype:'init',session_id:'synthetic-close',tools:[],model:'synthetic'})+'\\n');
const open=line=>cp.spawnSync('cmd.exe',['/d','/s','/c','"'+line+'"'],{windowsHide:true,stdio:'ignore',windowsVerbatimArguments:true});
open('start "" /b "'+process.execPath+'" ${JSON.stringify(idle).slice(1, -1)}');
open('start "" "${JSON.stringify(exe.window).slice(1, -1)}" "${JSON.stringify(files.window).slice(1, -1)}"');${extra}
fs.writeFileSync(${JSON.stringify(files.cli)},String(process.pid));process.stdin.resume();setInterval(()=>{},1000);`);
  env.WCW_FAKE_CLAUDE = cli;
  env.RUYI_TEST_TRAY = name === 'force' ? 'hang' : files.icon;   // 见 fixtures/desktop-lifetime-probe.cs
  // 打开窗口程序的 cmd 已退出,它的进程号「恰好」分给了后来的后台程序:不能因此把后台程序当成父进程留下(T2)。
  if (leftovers) env.RUYI_TEST_REUSED_PARENT = files.window + '|' + files.service;
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({
    configSchema: 14, locale: 'zh-CN', workDataEncryptionV1: false, semanticRetrievalV1: false, permissionMode: 'ask', engineMode: 'print',
    claudePath: process.execPath, kimiPath: process.execPath, stewardEnabledV1: false, schedulerEnabledV1: false, autoImportClaudeCodeMcp: false,
    importAgentInstructions: false, includeWorkbenchMcp: false, enableMcpDropIn: false, desktopMcp: { enabled: false, autodetect: false },
    externalMcpServers: [], providers: [], defaultWorkspace: dir,
  }));
  if (prepare) prepare(data);
  const child = cp.spawn(exe.probe, mode ? [base, mode] : [base], { env, cwd: base, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const scene = { dir, data, files, child, events: [], exit: null };
  let pending = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => { pending += chunk; let at; while ((at = pending.indexOf('\n')) >= 0) { const line = pending.slice(0, at).trim(); pending = pending.slice(at + 1); if (line) scene.events.push(JSON.parse(line)); } });
  scene.err = ""; child.stderr.setEncoding("utf8"); child.stderr.on("data", chunk => { scene.err = (scene.err + chunk).slice(-2000); });
  child.on('exit', code => { scene.exit = { code, at: Date.now() }; });
  scene.phase = name_ => scene.events.find(row => row.phase === name_);
  return scene;
}
async function startTurn(scene, keys = ['cli', 'idle', 'window']) {
  const token = (await until(() => readJson(path.join(scene.data, 'runtime.json')), 20000, 'runtime')).token;
  const url = new URL(scene.phase('ready').url), body = JSON.stringify({ message: '打开两个程序', cwd: scene.dir });
  const req = http.request({ hostname: url.hostname, port: url.port, path: '/api/chat/stream', method: 'POST', agent: false,
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'x-wcw-token': token } }, response => response.resume());
  req.on('error', () => {}); req.end(body);
  const pids = {};
  for (const key of keys) pids[key] = Number(await until(() => { try { return fs.readFileSync(scene.files[key], 'utf8').trim(); } catch { return ''; } }, 30000, key));
  const rows = await processRows(Object.values(pids));
  return Object.fromEntries(Object.entries(pids).map(([key, pid]) => [key, rows.find(row => row.pid === pid)]));
}
// 命令行里带着这个路径的进程(按本件自己的临时目录认)。
async function commandLines(part) {
  const script = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:RUYI_CLOSE_PART) -and $_.ProcessId -ne $PID } | ForEach-Object { $_.ProcessId }";
  const out = await new Promise(resolve => cp.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, env: { ...process.env, RUYI_CLOSE_PART: part } }, (error, stdout) => resolve(error ? '' : stdout)));
  return out.trim().split(/\s+/).filter(Boolean).map(Number);
}
// Who is left: pid, parent, time of birth, threads, kind of browser process. One thread is a program that was ended and that
// a busy Windows has not cleared away yet; a browser process that runs has many.
const whoIs = part => new Promise(resolve => cp.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
  "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:RUYI_CLOSE_PART) -and $_.ProcessId -ne $PID } | ForEach-Object { '{0}<{1} {2:HH:mm:ss.fff} t{3} {4}' -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate, $_.ThreadCount, $(if ($_.CommandLine -match '--(?:type|utility-sub-type)=[\\w.-]+(?: --utility-sub-type=[\\w.]+)?') { $Matches[0] } else { 'main' }) }"],
{ windowsHide: true, env: { ...process.env, RUYI_CLOSE_PART: part } }, (error, stdout) => resolve(String(stdout || error || '').trim().replace(/\s*\r?\n/g, ' | '))));
const alive = async row => (await processRows([row.pid])).some(now => sameProcess(now, row));
async function finish(scene, command, ms) {
  const at = Date.now();
  scene.child.stdin.end(command + '\n');
  await until(() => scene.exit, ms, command).catch(() => {});
  return scene.exit ? scene.exit.at - at : -1;
}

async function main() {
  if (process.platform !== 'win32') { console.log('SKIP DESKTOP CLOSE: Windows Job/Framework required'); return; }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-desktop-close-'));
  const owned = [], scenes = {};
  try {
    const exe = compile(root);
    const browser = findBrowserExecutable(), profile = path.join(root, 'ruyi-close-profile');
    scenes.leftovers = openScene(root, 'leftovers', exe, undefined, WB, { browser, profile });
    for (const name of ['crash', 'late']) scenes[name] = openScene(root, name, exe);
    scenes.force = openScene(root, 'force', exe, undefined, WB, { browser: '', profile: '' });
    scenes.session = openScene(root, 'session', exe, 'session-end');
    // 3.1 加密过的数据:3.3 不打开它,窗口里是一页说明。
    const files = data => fs.readdirSync(data, { recursive: true }).sort().map(name => { const stat = fs.statSync(path.join(data, name), { bigint: true }); return [name, stat.size, stat.mtimeNs, stat.ctimeNs, stat.isFile() ? fs.readFileSync(path.join(data, name)).toString('base64') : ''].join('|'); }); let sealed = [];
    scenes.stopped = openScene(root, 'stopped', exe, undefined, WB, null, data => { fs.rmSync(path.join(data, 'config.json')); require('./lib/sealed-data-maker').sealedFolder(data); sealed = files(data); });
    // 替身服务:只打标记、什么也不接,停在「正在恢复」。
    const healer = path.join(root, 'healer');
    fs.mkdirSync(path.join(healer, 'app'), { recursive: true });
    fs.writeFileSync(path.join(healer, 'app/server.js'), `process.stderr.write('RUYI-BOOT-HEALING v1\\n');setTimeout(()=>{},120000);`);
    scenes.healing = openScene(root, 'healing', exe, 'healing', healer);
    await Promise.all(Object.values(scenes).map(scene => until(() => scene.phase(scene === scenes.healing ? 'healing' : 'ready'), 50000, 'ready')));

    {
      const rows = cp.execFileSync(exe.probe, ['ask-layout'], { windowsHide: true, timeout: 60000, encoding: 'utf8' }).trim().split(/\r?\n/).map(JSON.parse);
      // The hosted runners have a 1024 x 768 screen: nothing of this size fits there at 300%, and nobody works like that.
      const bad = rows.filter(row => !(process.env.GITHUB_ACTIONS && row.scale > 2)).filter(row => row.box < row.need || !row.wide || !row.buttons || !row.inside || row.shown || !row.def || Math.abs(row.fontPixels / rows[0].fontPixels - row.scale) > 0.1);
      ok(rows.length === 10 && bad.length === 0, `D 强制关闭那句话在 100%–300% 缩放下都放得下,默认键是不强制的那一个(${JSON.stringify(bad.length ? bad : rows.filter(row => row.waiting).map(row => [row.scale, row.need, row.box]))})`);
    }

    await Promise.all([
      (async () => {
        const scene = scenes.leftovers, started = await startTurn(scene, ['cli', 'idle', 'window', 'tray', 'icon', 'service', 'console']);
        owned.push(started.idle, started.window, started.tray, started.icon, started.service, started.console);
        const pages = async () => (await commandLines(profile)).length;
        const running = async () => (await whoIs(profile)).split(' | ').filter(row => row && !/ t1 /.test(row));
        if (browser) await until(async () => await pages() > 1 && fs.existsSync(path.join(profile, 'DevToolsActivePort')), 30000, 'headless browser');
        const ms = await finish(scene, 'close', 40000), released = scene.phase('leftovers-released');
        ok(scene.exit?.code === 0 && ms >= 0, `L1 助手打开过别的程序之后仍然关得掉(${ms} ms)`);
        ok(Boolean(scene.phase('normal-closed')) && !scene.phase('uncertain') && !scene.phase('retained'), 'L2 走的是正常关闭,没有落进「关闭未完成」');
        ok(released?.kept === 3 && released.ended >= 3, `L3 只留下有窗口的那一个和收进托盘的那两个,其余结束(后台进程可能自带一个控制台宿主;实得 ${JSON.stringify(released)})`);
        ok(await alive(started.window), 'L4 有窗口的程序继续开着(关如意不会关掉用户手里的文档)');
        ok(!(await alive(started.idle)), 'L5 没有窗口的后台进程随如意一起结束');
        ok(!(await alive(started.cli)), 'L6 回合里的 CLI 也停了');
        ok(await alive(started.tray), 'T1 收进托盘的程序继续开着');
        ok(await alive(started.icon), 'T1b 只有托盘图标、窗口没有标题的程序也继续开着');
        ok(!(await alive(started.service)) && !(await alive(started.console)), 'T2 只有隐藏消息窗口的后台程序、藏起来的控制台随如意一起结束');
        if (browser) ok(await until(async () => (await running()).length === 0, 30000, 'headless exit').catch(() => false), `T3 无界面浏览器也随如意一起结束(还剩: ${(await running()).join(' | ')})`);
        else console.log('  SKIP T3: no Edge/Chrome');
      })(),
      (async () => {
        const scene = scenes.crash, serve = scene.phase('registered');
        process.kill(serve.pid);
        await until(() => scene.phase('unexpected-exit'), 10000, 'exit notice');
        const ms = await finish(scene, 'close', 20000);
        ok(scene.exit?.code === 0 && Boolean(scene.phase('closed-without-service')), `C 服务自己先没了,窗口照样关得掉(${ms} ms)`);
      })(),
      (async () => {
        const scene = scenes.late, serve = scene.phase('registered');
        const closing = finish(scene, 'close', 20000);
        process.kill(serve.pid);
        const ms = await closing;
        ok(scene.exit?.code === 0 && !scene.phase('retained'), `K 刚点关闭服务就没了,窗口照样关得掉(${ms} ms)`);
      })(),
      (async () => {
        const scene = scenes.session, asked = await until(() => scene.phase('session-cancelled'), 10000, 'cancelled shutdown');
        ok(asked.allowed && asked.running && asked.open, `E1 关机被别的程序取消:如意不拦,服务和窗口都还在(实得 ${JSON.stringify(asked)})`);
        const ms = await finish(scene, 'close', 20000), ended = scene.phase('session-ended');
        ok(ended && !ended.running && !ended.open && scene.exit?.code === 0, `E2 真的关机:服务收尾、窗口关掉(${ms} ms，实得 ${JSON.stringify(ended)} exit ${JSON.stringify(scene.exit)})`);
      })(),
      (async () => {
        const scene = scenes.stopped, page = await fetch(scene.phase('ready').url).then(answer => answer.text());
        ok(/要先转成普通数据/.test(page) && page.includes('Convert-Encrypted-Data.cmd'), 'S1 数据是 3.1 加密过的:窗口照常得到地址,打开的是说明页');
        const ms = await finish(scene, 'close', 40000);
        ok(scene.exit?.code === 0 && Boolean(scene.phase('normal-closed')) && !scene.phase('uncertain') && !scene.phase('retained'), `S2 说明页开着时窗口正常关得掉(${ms} ms)`);
        const left = files(scene.data).filter(row => !sealed.includes(row)); ok(!left.length && files(scene.data).length === sealed.length, 'S3 从打开到关掉,数据文件夹里一个字节、一个时间都没有变:' + left.map(row => row.split('|')[0]));
      })(),
      (async () => {
        const scene = scenes.healing;
        ok(scene.phase('healing').maintenance === true, 'H1 启动时正在恢复数据 = 正在维护(窗口不提供强制关闭)');
        await finish(scene, 'force', 20000);
        ok(scene.exit?.code === 0 && scene.phase('healing-after')?.maintenance === false, 'H2 对照:服务不在了就不再算维护');
      })(),
      (async () => {
        const scene = scenes.force, started = await startTurn(scene, ['cli', 'idle', 'window', 'tray', 'icon', 'service', 'console']), [serve] = await processRows([scene.phase('registered').pid]);
        owned.push(started.idle, started.window, started.tray, started.icon, started.service, started.console);
        const ms = await finish(scene, 'force', 20000);
        // 墙钟上界豁免：强制结束服务后最多再等 2 秒（LeftoverGraceMs），界 15000 ms 是它的 7 倍；失败形态是照旧等满正常收尾的时限。
        ok(scene.exit?.code === 0 && ms >= 0 && ms < 15000, `F1 强制关闭很快就关掉(${ms} ms)`);
        const rows = await processRows([serve.pid, started.cli.pid, started.idle.pid, started.service.pid]);
        ok(!rows.some(row => [serve, started.cli, started.idle, started.service].some(old => sameProcess(row, old))), 'F2 服务与它的后台进程都结束了');
        ok(await alive(started.window) && await alive(started.tray), 'F3 有窗口的程序仍然留着(这一场里托盘一直不答话)');
      })(),
    ]);
  } catch (error) {
    t.fail(error.stack || String(error));
    for (const [name, scene] of Object.entries(scenes)) console.log(`  ${name}: ${scene.events.map(row => row.phase).join(" ")} | exit ${scene.exit ? scene.exit.code : "none"} ${scene.err.trim().slice(-400)}`);
  } finally {
    for (const scene of Object.values(scenes)) if (!scene.exit) { try { scene.child.kill(); } catch { /* gone */ } }   // Job 随宿主关闭收底
    for (const row of owned) if (row && await alive(row).catch(() => false)) { try { process.kill(row.pid); } catch { /* gone */ } }
    try { stopRuyiTestBrowsers(path.join(root, 'ruyi-close-profile')); } catch { /* best effort */ }
    await sleep(500);
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* 临时目录,留给系统清 */ }
  }
}
main().finally(() => t.done());
