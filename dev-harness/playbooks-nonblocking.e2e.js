#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(服务启动会同步 MCP 配置到 CLI 全局配置,见 lib 头注)
// 3.1 首页一键任务卡开机就出来:GET /api/playbooks 不再等冷能力探测(13 路由 → 06 listPlaybooksNonBlocking)。
//
// 修前:路由 await listPlaybooksWithAvailability → await getCapabilities(冷探测,没有时限)。能力缓存只在内存里,所以每次开机
// 首页卡片都要空白几秒,Full 包里桌面组件(ACC)起动慢时至多 ~20 s;起动期间桌面卡还被判成 needs_config、置灰并说「未检测到」。
// 夹具(真服务子进程;隔离家目录与数据根;无 provider、无探测地址、WCW_TEST_NO_NET_ANCHORS=1):
//   桌面组件配成一个假 ACC —— 收到 initialize 后【不答】,直到测试放下闸门文件;单条目起动竞速放宽到 30 s,
//   所以修前的路由要等满桥接扫描总时限(8 s)才回。
// 判据:
//   N1 闸门关着(ACC 不可能就绪)时 GET /api/playbooks 秒回:卡片齐全、capabilitiesPending:true、桌面卡 unknown 且可点(available)、
//      不报「未检测到 ai-computer-control」,不要能力的卡照常 available;
//   N2 ACC 确实在起(收到了 initialize、闸门仍关)时再取一次:仍是 pending/unknown,没有被判成 needs_config;
//   N3 放下闸门之后轮询同一个口:capabilitiesPending 转 false,桌面卡全部 available(卡片随之更新),与 /api/capabilities 一致。
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');
const { releaseEnvironment } = require('./lib/release-checks');
const { createRunner } = require('./lib/harness');

const t = createRunner('PLAYBOOKS NONBLOCKING');
const { ok } = t;
const ROOT = path.resolve(__dirname, '..');
const SERVER = path.join(ROOT, 'ruyi-workbench', 'app', 'server.js');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-pb-nonblocking-'));
const HOME = path.join(WORK, 'home');
const DATA = path.join(WORK, 'data');
const GATE = path.join(WORK, 'acc-gate');               // 出现 = 假 ACC 才答 initialize
const SEEN = path.join(WORK, 'acc-initialize-seen');    // 假 ACC 收到 initialize 时写下
const ACC = path.join(WORK, 'gated-acc.js');
// Read from the shipped playbooks: a list written by hand went stale when one of them stopped needing the desktop component.
const PLAYBOOK_DIR = require('node:path').join(__dirname, '../ruyi-workbench/resources/playbooks');
const DESKTOP_BUILTINS = require('node:fs').readdirSync(PLAYBOOK_DIR).filter(name => name.endsWith('.json'))
  .map(name => JSON.parse(require('node:fs').readFileSync(require('node:path').join(PLAYBOOK_DIR, name), 'utf8')))
  .filter(row => (row.requires || []).includes('desktopMcp')).map(row => row.id).sort();
if (DESKTOP_BUILTINS.length < 3) throw new Error('too few playbooks need the desktop component: ' + DESKTOP_BUILTINS);
const sleep = ms => new Promise(r => setTimeout(r, ms));

fs.mkdirSync(DATA, { recursive: true });
fs.writeFileSync(ACC, `'use strict';
const fs = require('fs');
const [gate, seen] = process.argv.slice(2);
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) handle(JSON.parse(line)); } });
const send = o => process.stdout.write(JSON.stringify(o) + '\\n');
const tool = name => ({ name, description: name, inputSchema: { type: 'object', properties: {} } });
function handle(m) {
  if (m.method === 'initialize') {
    try { fs.writeFileSync(seen, String(process.pid)); } catch { /* ignore */ }
    const answer = () => send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'gated-acc', version: '1' }, capabilities: { tools: {} } } });
    const wait = () => (fs.existsSync(gate) ? answer() : setTimeout(wait, 50));
    return wait();
  }
  if (m.method === 'tools/list') return send({ jsonrpc: '2.0', id: m.id, result: { tools: [tool('screenshot'), tool('mouse_click'), tool('ocr_screen')] } });
  if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, result: {} });
}
`);
fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({
  configSchema: 14, permissionMode: 'default', includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, enableMcpDropIn: false,
  discoverModelsFromProxy: false, toolbox: { autoDiscover: false }, stewardEnabledV1: false, schedulerEnabledV1: false,
  providers: [], activeProvider: '', capabilityProbeUrl: '',
  desktopMcp: { enabled: true, autodetect: false, command: process.execPath, args: [ACC, GATE, SEEN], cwd: '' },
}, null, 2));

function getJson(port, p, timeoutMs = 30000) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const req = http.get({ host: '127.0.0.1', port, path: p, timeout: timeoutMs }, res => {
      let body = '';
      res.on('data', d => { body += d; });
      res.on('end', () => { let json = null; try { json = JSON.parse(body); } catch { /* 非 JSON */ } resolve({ status: res.statusCode, json, ms: Date.now() - t0 }); });
    });
    req.on('error', () => resolve({ status: 0, json: null, ms: Date.now() - t0 }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, json: null, ms: Date.now() - t0 }); });
  });
}
const rowsById = r => new Map(((r && r.json && r.json.playbooks) || []).map(p => [p.id, p]));
const desktopRows = r => { const byId = rowsById(r); return DESKTOP_BUILTINS.map(id => byId.get(id) || null); };
const startingOpen = row => !!row && row.status === 'unknown' && row.available === true && row.unavailableReason === '' && Array.isArray(row.missingCaps) && row.missingCaps.length === 0;
const brief = rows => JSON.stringify(rows.map(r => r && [r.id, r.status, r.available, r.unavailableReason]));

(async () => {
  const port = await getFreePort();
  const child = cp.spawn(process.execPath, [SERVER, 'serve', '--port', String(port)], {
    cwd: path.join(ROOT, 'ruyi-workbench', 'app'),
    env: { ...releaseEnvironment(HOME, DATA), WCW_TEST_NO_NET_ANCHORS: '1', WCW_BRIDGED_ENTRY_START_TIMEOUT_MS: '30000' },
    windowsHide: true, stdio: 'ignore',
  });
  try {
    let health = null;
    for (let i = 0; i < 300 && !(health && health.status === 200); i++) { await sleep(100); health = await getJson(port, '/health', 2000); }
    ok(Boolean(health) && health.status === 200, 'N0 服务起来了');

    const first = await getJson(port, '/api/playbooks');
    const firstRows = rowsById(first);
    const gateClosed = !fs.existsSync(GATE);
    // 墙钟上界豁免：界 4 s 取桥接扫描总时限 8 s 的一半（夹具把单条目起动竞速放宽到 30 s、闸门关着 ACC 答不了 initialize，修前路由要等满扫描总时限）；修后实得几百毫秒
    ok(gateClosed && first.status === 200 && first.ms < 4000 && first.json && first.json.ok === true,
      `N1 闸门关着时 GET /api/playbooks 秒回(${first.status} ${first.ms} ms)`);
    ok(firstRows.size >= 16 && DESKTOP_BUILTINS.every(id => firstRows.has(id)), `N1 卡片齐全(${firstRows.size} 张,含 ${DESKTOP_BUILTINS.length} 张桌面卡)`);
    ok(first.json && first.json.capabilitiesPending === true, `N1 capabilitiesPending:true(实得 ${JSON.stringify(first.json && first.json.capabilitiesPending)})`);
    ok(desktopRows(first).every(startingOpen), `N1 桌面卡 unknown、可点、不报「未检测到」(实得 ${brief(desktopRows(first))})`);
    ok(firstRows.get('batch-rename') && firstRows.get('batch-rename').status === 'available', 'N1 不要能力的卡照常 available');

    let seen = false;
    for (let i = 0; i < 200 && !(seen = fs.existsSync(SEEN)); i++) await sleep(50);
    ok(seen, 'N2 夹具前提:假 ACC 收到了 initialize(在起,闸门仍关)');
    const starting = await getJson(port, '/api/playbooks');
    ok(!fs.existsSync(GATE) && starting.status === 200 && starting.json && starting.json.capabilitiesPending === true && desktopRows(starting).every(startingOpen),
      `N2 ACC 在起时再取:仍是 pending/unknown,没被判成 needs_config(实得 pending=${JSON.stringify(starting.json && starting.json.capabilitiesPending)} ${brief(desktopRows(starting))})`);

    fs.writeFileSync(GATE, 'open');
    let settled = null, polls = 0;
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      const r = await getJson(port, '/api/playbooks');
      polls += 1;
      if (r.json && r.json.capabilitiesPending === false) { settled = r; break; }
      await sleep(300);
    }
    ok(Boolean(settled), `N3 放下闸门之后 capabilitiesPending 转 false(轮询 ${polls} 次)`);
    const settledRows = desktopRows(settled);
    ok(settledRows.every(r => r && r.status === 'available' && r.available === true), `N3 桌面卡随之更新为 available(实得 ${brief(settledRows)})`);
    ok(rowsById(settled).size === firstRows.size, 'N3 卡片集合不变,只是状态更新');
    const caps = await getJson(port, '/api/capabilities');
    const dm = caps.json && caps.json.desktopMcp;
    ok(Boolean(dm) && dm.present === true && dm.toolCount === 3 && dm.pending !== true, `N3 与能力矩阵一致:桌面组件在、3 个工具(实得 ${JSON.stringify(dm)})`);
  } catch (error) {
    t.fail('fatal: ' + (error && error.stack || error));
  } finally {
    killOwnTree(child);
    await sleep(300);
    try { fs.rmSync(WORK, { recursive: true, force: true }); } catch { /* 子进程刚停,文件句柄可能还没放 */ }
  }
  t.done();
})();
