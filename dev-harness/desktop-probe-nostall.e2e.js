#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 找桌面组件的 Python 和找 Claude Code 都要起别的程序。修前服务里有几条路用同步的起法:缓存是冷的(开机、记忆期过了)
// 时,看一眼动作记录或角色页就让整个服务停 10 秒以上(每个候选最长 5 秒)。
// 判据(真服务子进程,预载 lib/sync-spawn-spy.js;测试口让那一趟查找确定性地要 DELAY 毫秒):
//   N1 冷缓存时要用桌面组件的请求照常等到答案,等的时候 /health 秒回;
//   N2 同时来问的几个请求共用一趟查找(每个候选只起一次);
//   N3 记忆期过了以后,这些请求直接用上一次的答案,不再让人等:上一次是「没有」也一样(2027-01-02 在 GitHub 的机器上才看见:
//      那里的 Python 都没有桌面组件要的东西),后台那一趟找到了就换上;
//   N4 设置里改了 Claude Code 的路径,重新找的时候也不停服务;
//   N5 全程没有一次同步起进程。
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { getFreePort } = require('./free-port.js');
const { killOwnTree } = require('./lib/kill-own-tree');
const { createRunner } = require('./lib/harness');

const t = createRunner('DESKTOP PROBE NOSTALL');
const { ok } = t;
const ROOT = path.resolve(__dirname, '..');
const APP = path.join(ROOT, 'ruyi-workbench', 'app');
const DELAY = 4000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-nostall-'));
const HOME = path.join(WORK, 'home'), TMP = path.join(WORK, 'tmp'), ACC = path.join(WORK, 'acc'), BIN = path.join(WORK, 'bin');
const LOG = path.join(WORK, 'spawns.ndjson');
for (const dir of [HOME, TMP, BIN, path.join(ACC, 'src', 'ai_computer_control')]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(ACC, 'src', 'ai_computer_control', 'server.py'), '# synthetic stand-in\n');
fs.writeFileSync(LOG, '');
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
  configSchema: 13, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false,
  desktopMcp: { enabled: true, command: '', args: [], cwd: '', autodetect: true },
}));
// npm 装的 Claude Code 在 Windows 上是一个 claude.cmd 垫片,真身 claude.exe 在旁边的 node_modules 里。
function npmShim(name) {
  const dir = path.join(BIN, name);
  fs.mkdirSync(dir, { recursive: true });
  if (process.platform !== 'win32') { const file = path.join(dir, 'claude.sh'); fs.writeFileSync(file, '#!/bin/sh\nexit 0\n', { mode: 0o755 }); return file; }
  const real = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
  fs.mkdirSync(path.dirname(real), { recursive: true });
  try { fs.linkSync(process.execPath, real); } catch { fs.copyFileSync(process.execPath, real); }
  const file = path.join(dir, 'claude.cmd');
  fs.writeFileSync(file, '@exit /b 0\r\n');
  return file;
}
const CLI = npmShim('saved');
// 只留系统自己的文件夹:真装了桌面组件的电脑上,PATH 里有它的命令,找 Python 全落空以后会找到那一个。
const WINDOWS = process.env.SystemRoot || 'C:\\Windows';
const PLAIN_PATH = (process.platform === 'win32' ? [path.join(WINDOWS, 'System32'), WINDOWS] : ['/usr/bin', '/bin']).join(path.delimiter);
const rows = () => fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));

(async () => {
  const port = await getFreePort();
  const child = cp.spawn(process.execPath, ['-r', path.join(__dirname, 'lib', 'sync-spawn-spy.js'), path.join(APP, 'server.js'), 'serve', '--port', String(port)], {
    cwd: APP, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: { ...process.env, PATH: PLAIN_PATH, TMPDIR: TMP, RUYI_HOME: HOME, WIN_CLAUDE_WORKBENCH_HOME: HOME, TMP, TEMP: TMP,
      AI_COMPUTER_CONTROL_HOME: ACC, WCW_TEST_DESKTOP_PROBE_DELAY_MS: String(DELAY), RUYI_SPAWN_SPY_LOG: LOG,
      // 哪个 Python 行,由件说了算:先是谁都不行,后来 PYTHON 指的那一个行(它其实是 Node:真起组件时马上就退,不占时间)。
      PYTHON: process.execPath, RUYI_SPAWN_SPY_PYTHON: 'none' },
  });
  let token = '';
  const call = (method, url, body) => new Promise(resolve => {
    const started = Date.now();
    const req = http.request({ host: '127.0.0.1', port, method, path: url, timeout: 60000,
      headers: { ...(token ? { 'x-wcw-token': token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) } }, res => {
      let text = '';
      res.on('data', d => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode, text, ms: Date.now() - started }));
    });
    req.on('error', () => resolve({ status: 0, text: '', ms: Date.now() - started }));
    req.on('timeout', () => req.destroy());
    req.end(body ? JSON.stringify(body) : undefined);
  });
  try {
    for (let i = 0; i < 300 && (await call('GET', '/health')).status !== 200; i++) await sleep(100);
    for (let i = 0; i < 100 && !token; i++) {
      token = ((await call('GET', '/')).text.match(/wcw-token"\s+content="([^"_][^"]*)"/) || [])[1] || '';
      if (!token) await sleep(100);
    }
    const asking = Promise.all([call('GET', '/api/audit'), call('GET', '/api/agent-roles'), call('GET', '/api/mcp/connectors')]);
    await sleep(500);
    const health = await call('GET', '/health');
    // 墙钟上界豁免:只判「没被同步起进程钉住」—— 钉住时是秒级,修后单跑几毫秒
    ok(health.status === 200 && health.ms < 1500, `N1 查找还没完时 /health 照常回(${health.ms} ms)`);
    const answers = await asking;
    ok(answers.every(a => a.status === 200), `N1 动作记录、角色、连接器都等到了答案(${answers.map(a => a.status + '/' + a.ms + 'ms').join(' ')})`);
    const probes = rows().filter(r => r.kind === 'python-probe');
    const perCandidate = new Map();
    for (const probe of probes) { const key = probe.cwd + '|' + probe.command; perCandidate.set(key, (perCandidate.get(key) || 0) + 1); }
    // 一趟查找里,每一处桌面组件根的每个候选只起一次。
    ok(probes.length > 0 && Math.max(...perCandidate.values()) === 1, `N2 几个请求共用一趟查找(${JSON.stringify([...perCandidate.values()])})`);

    const tell = message => new Promise(resolve => { child.once('message', resolve); child.send(message); });
    const forgotten = async python => {
      await tell({ advanceMs: 11 * 60000, python });
      for (const name of fs.readdirSync(TMP)) if (name.startsWith('ruyi-desktop-python')) fs.rmSync(path.join(TMP, name));
      const later = [];
      for (const url of ['/api/audit', '/api/agent-roles', '/api/mcp/connectors']) later.push(await call('GET', url));
      return later;
    };
    const listed = answer => JSON.parse(answer.text).connectors.some(c => c.id === 'ai-computer-control' && c.commandOrUrl);
    const times = later => later.map(a => a.ms + 'ms').join(' ');
    ok(!listed(await call('GET', '/api/mcp/connectors')), 'N3 第一趟谁都不行:清单里没有桌面组件');
    // 从这里起有一个行了。后台那一趟要过 DELAY 才问到它;这三个请求不等它。
    const expired = Date.now(), none = await forgotten(process.execPath);
    ok(Date.now() - expired >= DELAY || !listed(none[2]), 'N3 还没问到它之前,清单里仍然没有');
    // 墙钟上界豁免:界取测试口延时的一半 —— 重新等一趟至少要 DELAY
    ok(none.every(a => a.status === 200 && a.ms < DELAY / 2), `N3 上一次没找到:记忆期过了照样不等(${times(none)})`);
    let found = false;
    for (let i = 0; i < 300 && !found; i++) { found = listed(await call('GET', '/api/mcp/connectors')); if (!found) await sleep(100); }
    ok(found, 'N3 后台那一趟找到了就换上');
    const known = await forgotten();
    ok(listed(known[2]), 'N3 记忆期过了,找到过的仍在清单里');
    // 墙钟上界豁免:界取测试口延时的一半 —— 重新等一趟至少要 DELAY
    ok(known.every(a => a.status === 200 && a.ms < DELAY / 2), `N3 上一次找到了:记忆期过了接着用它(${times(known)})`);

    const saved = await call('POST', '/api/config', { claudePath: CLI, agentCliType: 'claude' });
    await call('GET', '/api/status');
    ok(saved.status === 200, `N4 改 Claude Code 路径保存成功(${saved.status})`);
    // 服务没经手的改动(手改配置、换回备份):读到一个没见过的垫片,也不当场起它的真身。
    const stored = JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'));
    fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ ...stored, claudePath: npmShim('by-hand') }));
    await sleep(2500);   // 刚改过的配置文件不进读缓存
    const reread = await call('GET', '/api/status');
    ok(reread.status === 200 && reread.text.includes('by-hand'), `N4 手改过的启动器读得到(${reread.status})`);
    const sync = rows().filter(r => r.kind === 'sync' && !/(^|[\\/])reg(\.exe)?$/i.test(r.command));
    ok(sync.length === 0, `N5 服务里没有同步起进程(${JSON.stringify(sync.slice(0, 4))})`);
  } catch (error) {
    t.fail('fatal: ' + (error && error.stack || error));
  } finally {
    killOwnTree(child);
    await sleep(300);
    try { fs.rmSync(WORK, { recursive: true, force: true }); } catch { /* handles may still be open */ }
    t.done();
  }
})();
