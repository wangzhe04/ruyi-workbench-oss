#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 155 号文 BS-03：Windows 上每次启动都在系统临时目录留下一个 ruyi-work-data-upload-* 文件夹。真 serve 上验：
//   U1 启动三次、每次都强行结束：临时目录里一个新文件夹都没有（修前是三个）。
//   U2 以前的启动留下的文件夹（自己的标记、独占锁空着）启动后被清掉，连同里面没交接过的上传包。
//   U3 没有标记的、放了别的文件的、有恢复交接记录的、别的程序的文件夹一样都不动。
// 3.3 不再建这种文件夹，只清以前的；rc.14 及更早的名字是六个字母，3.1.0 起是 24 位十六进制，两种都要认。3.5 连同清理一起删。
// 单元层（谁的锁还在、别名、上限）见 unit/work-data-upload-folder-lifetime.test.js。
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const { createRunner } = require('./lib/harness');
const { releaseEnvironment } = require('./lib/release-checks');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port');
const t = createRunner('WORK DATA UPLOAD FOLDER'), { ok } = t;
const server = path.resolve(__dirname, '../ruyi-workbench/app/server.js'), PREFIX = 'ruyi-work-data-upload-', MARKER = 'restore-upload-owner.json';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

(async () => {
  if (process.platform !== 'win32') { console.log('SKIP the upload folder exists only on Windows'); t.done(); return; }
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-upload-folder-e2e-')));
  const base = path.join(root, 'base'), home = path.join(root, 'home'), workspace = path.join(root, 'workspace');
  for (const dir of [base, home, workspace]) fs.mkdirSync(dir);
  const env = releaseEnvironment(home, base), temp = path.resolve(env.TEMP), children = [];
  const names = () => fs.readdirSync(temp).filter(name => name.startsWith(PREFIX)).sort();
  async function start() {
    fs.rmSync(path.join(base, 'runtime.json'), { force: true });
    const port = await getFreePort('127.0.0.1');
    const child = cp.spawn(process.execPath, [server, 'serve', '--port', String(port)], { cwd: path.dirname(server), env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child); child.output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { child.output = (child.output + chunk).slice(-8000); });
    child.closed = new Promise(resolve => child.once('close', resolve));
    for (const end = Date.now() + 60000; Date.now() < end;) {
      if (child.exitCode !== null) throw Error('serve exited: ' + child.output.slice(-1500));
      try { if ((await (await fetch('http://127.0.0.1:' + port + '/health', { signal: AbortSignal.timeout(2000) })).json()).ok) return child; } catch { /* not yet */ }
      await sleep(80);
    }
    throw Error('serve readiness deadline');
  }
  async function stop(child) { if (child.exitCode === null && child.signalCode === null) killOwnTree(child); await child.closed; }
  try {
    fs.mkdirSync(temp, { recursive: true });
    fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ configSchema: 14, locale: 'en-US', stewardEnabledV1: false, schedulerEnabledV1: false, autoImportClaudeCodeMcp: false,
      importAgentInstructions: false, includeWorkbenchMcp: false, enableMcpDropIn: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], providers: [], defaultWorkspace: workspace }));
    for (let round = 0; round < 3; round++) { const child = await start(); await stop(child); }
    ok(names().length === 0, 'U1 three starts, each ended by force, leave no upload folder (saw ' + names().length + ')');

    const leave = (name, files) => { const dir = path.join(temp, name); fs.mkdirSync(dir); for (const [file, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), value === MARKER
      ? JSON.stringify({ schema: 1, base: 'c:\\earlier\\data', root: dir.toLowerCase(), nonce: 'a'.repeat(64) }) : value); return name; };
    const sealed = 'restore-upload-' + 'c'.repeat(48) + '.sealed';
    const gone = [leave(PREFIX + 'aaaaaa', { [MARKER]: MARKER }), leave(PREFIX + 'b'.repeat(24), { [MARKER]: MARKER, [sealed]: 'synthetic package' })];
    const kept = [leave(PREFIX + 'cccccc', {}), leave(PREFIX + 'dddddd', { [MARKER]: MARKER, 'mine.txt': 'user' }),
      leave(PREFIX + 'eeeeee', { [MARKER]: MARKER, [sealed]: 'synthetic package', ['handoff-' + 'd'.repeat(48) + '-' + 'e'.repeat(64) + '.json']: '{}' }), leave(PREFIX + 'ffffff', { 'notes.txt': 'user' })];
    leave('another-program', { [MARKER]: MARKER });
    const child = await start();
    for (const end = Date.now() + 20000; Date.now() < end && gone.some(name => names().includes(name));) await sleep(200);
    ok(gone.every(name => !names().includes(name)), 'U2 folders left by earlier starts are removed after a start (' + names().filter(name => gone.includes(name)).join(', ') + ')');
    ok(names().join(',') === kept.sort().join(',') && fs.readFileSync(path.join(temp, PREFIX + 'dddddd', 'mine.txt'), 'utf8') === 'user'
      && fs.existsSync(path.join(temp, 'another-program', MARKER)), 'U3 folders without our marker, with foreign files, with a hand-over record or of another program stay (' + names().join(',') + ')');
    await stop(child);
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  finally {
    for (const child of children) await stop(child);
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may keep a handle briefly; the temp root is isolated */ }
  }
  t.done();
})();
