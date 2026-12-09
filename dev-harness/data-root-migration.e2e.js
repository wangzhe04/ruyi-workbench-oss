'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E:3.0 统一命名 —— 数据目录 ~/.win-claude-workbench → ~/.ruyi-workbench 的一次性迁移,以及 MCP server id 改名为 ruyi。
// 每个场景一个独立的临时家目录(HOME / USERPROFILE 指过去),子进程里【去掉】RUYI_HOME 与旧变量 WIN_CLAUDE_WORKBENCH_HOME ——
// 迁移只在「没有任何数据根环境变量」时发生。
//   M1 只有旧目录 → 直接运行 serve 时搬成新目录,原处留一个指回新目录的链接(Windows 是目录联接);配置原样在新目录里;
//      /api/status 的 dataRoot 是新目录、dataRootAliases 列出旧路径;启动行与日志各记一笔;
//   M2 经旧路径(别名)读 config.json 的文件工具访问照样被拒(敏感子树判定认别名),经新路径同样拒;
//   M3 第二次启动:不再迁移、不再打迁移行;
//   M4 旧目录里有活实例(runtime.json 的 pid 活着)→ 不迁移、不启动第二个服务、不覆盖旧握手;
//   M5 设了 RUYI_HOME → 不迁移(旧目录原样);
//   M6 mcp-config 子命令不迁移;生成的 MCP 配置里如意自己的 server id 是 ruyi,子进程环境只写 RUYI_HOME;
//   M2b 带 RUYI_HOME 的进程(Claude / Kimi 的 MCP 子进程就是这样)经旧路径联接搜 / 列数据根:敏感文件照样不出现
//       (修前 dataRootAliases 见到环境变量就返回空,旧路径的联接成了绕过口,能搜出 config.json 里的密钥);
//   M7 旧位置是用户自己建的链接(数据挪去了别的盘)、新目录没有:照旧用它,不落到一个空的新目录、不迁移。
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');
const { createRunner } = require('./lib/harness');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-dataroot-'));
const t = createRunner('DATA ROOT MIGRATION');
const { ok } = t;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function childEnv(home, extra = {}) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, ...extra };
  if (!('RUYI_HOME' in extra)) delete env.RUYI_HOME;
  if (!('WIN_CLAUDE_WORKBENCH_HOME' in extra)) delete env.WIN_CLAUDE_WORKBENCH_HOME;
  return env;
}
function makeHome(name) {
  const home = path.join(ROOT, name);
  fs.mkdirSync(home, { recursive: true });
  return home;
}
function seedLegacy(home, marker) {
  const legacy = path.join(home, '.win-claude-workbench');
  fs.mkdirSync(path.join(legacy, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(legacy, 'config.json'), JSON.stringify({ configSchema: 12, permissionMode: 'bypass', stewardThreadBriefV1: false, marker }));
  fs.writeFileSync(path.join(legacy, 'sessions', 'keep.txt'), 'session data ' + marker);
  return legacy;
}
function request(port, method, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const raw = body ? JSON.stringify(body) : '';
    const req = http.request({ host: '127.0.0.1', port, path: route, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => {
      let out = ''; res.on('data', c => { out += c; }); res.on('end', () => { try { resolve(JSON.parse(out)); } catch { resolve({ raw: out }); } });
    });
    req.on('error', reject); if (raw) req.write(raw); req.end();
  });
}
async function waitFor(fn, tries = 80, gap = 150) {
  for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await sleep(gap); }
  return null;
}
// 起一个工作台,等到 /health 通,取页面 token;返回 { port, headers, log(), stop() }
async function serve(home, extraEnv, nodeArgs = [], cwd = WB) {
  const port = await getFreePort();
  const wb = cp.spawn(process.execPath, [...nodeArgs, path.join(WB, 'app/server.js'), 'serve', '--port', String(port)], { cwd, windowsHide: true, env: childEnv(home, extraEnv) });
  let log = ''; wb.stdout.on('data', d => { log += d; }); wb.stderr.on('data', d => { log += d; });
  const stop = async () => { try { killOwnTree(wb); } catch { /* gone */ } await sleep(300); };
  const up = await waitFor(() => request(port, 'GET', '/health').catch(() => null));
  if (!up) { await stop(); throw new Error('workbench did not start: ' + log.slice(-800)); }
  const html = await new Promise(resolve => http.get({ host: '127.0.0.1', port, path: '/' }, res => { let b = ''; res.on('data', c => { b += c; }); res.on('end', () => resolve(b)); }));
  const token = (html.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1];
  return { port, headers: { 'x-wcw-token': token }, log: () => log, stop };
}
async function refused(home) {
  const port = await getFreePort();
  const child = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, windowsHide: true, env: childEnv(home) });
  let output = ''; child.stdout.on('data', d => { output += d; }); child.stderr.on('data', d => { output += d; });
  const ended = await waitFor(() => child.exitCode !== null ? { code: child.exitCode } : null);
  if (!ended) { killOwnTree(child); throw new Error('duplicate migration startup did not refuse'); }
  return { code: ended.code, output };
}
const lexists = p => { try { fs.lstatSync(p); return true; } catch { return false; } };
const isLink = p => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const same = (a, b) => { try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return false; } };

(async () => {
  const running = [];
  try {
    for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) {
      const home = makeHome(key), profile = path.join(home, 'profile');
      fs.mkdirSync(profile);
      fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ version: '3.0.2', marker: key }));
      const relative = await serve(home, { [key]: './profile' }, [], home);
      try {
        const status = await request(relative.port, 'GET', '/api/status', null, relative.headers);
        ok(same(status.dataRoot, profile) && JSON.parse(fs.readFileSync(path.join(profile, 'config.json'))).marker === key,
          'M0 ' + key + ' resolves the existing relative CLI profile at startup');
      } finally { await relative.stop(); }
    }
    // ── M1–M3:只有旧目录 → 迁移 ────────────────────────────────────────────────────────────────
    const h1 = makeHome('m1');
    const legacy1 = seedLegacy(h1, 'MARK-M1');
    const next1 = path.join(h1, '.ruyi-workbench');
    const s1 = await serve(h1); running.push(s1);
    ok(fs.existsSync(path.join(next1, 'config.json')) && JSON.parse(fs.readFileSync(path.join(next1, 'config.json'), 'utf8')).marker === 'MARK-M1'
      && fs.readFileSync(path.join(next1, 'sessions', 'keep.txt'), 'utf8') === 'session data MARK-M1', 'M1 旧目录的内容原样搬进 ~/.ruyi-workbench');
    ok(isLink(legacy1) && same(legacy1, next1), 'M1 旧路径留一个指回新目录的链接(Windows 上是目录联接)');
    const st1 = await request(s1.port, 'GET', '/api/status', null, s1.headers);
    ok(st1 && same(st1.dataRoot, next1) && Array.isArray(st1.dataRootAliases) && st1.dataRootAliases.some(a => a === legacy1),
      `M1 /api/status:dataRoot 是新目录,dataRootAliases 列出旧路径(${JSON.stringify({ dataRoot: st1 && st1.dataRoot, aliases: st1 && st1.dataRootAliases })})`);
    ok(/data dir migrated .*\.win-claude-workbench -> .*\.ruyi-workbench/.test(s1.log()), 'M1 启动行记了迁移');
    const logs = fs.readdirSync(path.join(next1, 'logs')).map(f => fs.readFileSync(path.join(next1, 'logs', f), 'utf8')).join('\n');
    ok(/"kind":"data_root_migration".*"moved":true/.test(logs), 'M1 日志记了 data_root_migration');
    const duplicate = await refused(h1);
    ok(duplicate.code === 1 && /独占权/.test(duplicate.output), 'M1 迁移后再次默认启动仍被同一数据目录独占权拒绝');
    // M2:经旧路径(别名)与新路径读 config.json 都被拒
    const viaAlias = await request(s1.port, 'POST', '/api/tools/file_read', { path: path.join(legacy1, 'config.json') }, s1.headers);
    const viaNext = await request(s1.port, 'POST', '/api/tools/file_read', { path: path.join(next1, 'config.json') }, s1.headers);
    const denied = r => r && r.result && r.result.ok === false && !JSON.stringify(r.result).includes('MARK-M1');
    ok(denied(viaAlias), `M2 经旧路径(别名)读 config.json 被拒(${JSON.stringify(viaAlias && viaAlias.result).slice(0, 160)})`);
    ok(denied(viaNext), 'M2 经新路径读 config.json 被拒');
    await s1.stop(); running.pop();
    const s1b = await serve(h1); running.push(s1b);
    ok(!/data dir (migrated|migration skipped)/.test(s1b.log()) && fs.existsSync(path.join(next1, 'config.json')), 'M3 第二次启动不再迁移');
    await s1b.stop(); running.pop();

    // M2b:模拟 MCP 子进程 —— 环境里带 RUYI_HOME(新目录),经旧路径的联接调文件工具
    const probe = `const s = require(${JSON.stringify(path.join(WB, 'app', 'server.js'))});
      (async () => {
        const legacy = ${JSON.stringify(legacy1)};
        const search = await s.toolCall('file_search', { root: legacy, query: 'MARK-M1' });
        const list = await s.toolCall('file_list', { root: legacy });
        console.log('PROBE ' + JSON.stringify({ search, list }));
        process.exit(0);
      })().catch(e => { console.log('PROBE ' + JSON.stringify({ error: String(e && e.message || e) })); process.exit(0); });`;
    const probeEnv = childEnv(h1, { RUYI_HOME: next1 }); // childEnv 里 spread 了 process.env(家目录隔离的唯一来路)
    const probeOut = cp.execFileSync(process.execPath, ['-e', probe], { cwd: WB, env: probeEnv, encoding: 'utf8', windowsHide: true, timeout: 60000 });
    const probeLine = (probeOut.split(/\r?\n/).find(l => l.startsWith('PROBE ')) || 'PROBE {}').slice(6);
    const probed = JSON.parse(probeLine);
    ok(!probeLine.includes('MARK-M1') && !/config\.json|runtime\.json/.test(probeLine),
      `M2b 带 RUYI_HOME 经旧路径联接搜 / 列:敏感文件不出现(${probeLine.slice(0, 200)})`);
    ok(!probed.error, 'M2b 探针本身跑通');

    // ── M4:旧目录里有活实例 → 不动 ──────────────────────────────────────────────────────────────
    const h4 = makeHome('m4');
    const legacy4 = seedLegacy(h4, 'MARK-M4');
    fs.writeFileSync(path.join(legacy4, 'runtime.json'), JSON.stringify({ pid: process.pid, port: 1 }));
    const oldIdentity = fs.readFileSync(path.join(legacy4, 'runtime.json'), 'utf8');
    const s4 = await refused(h4);
    ok(s4.code === 1 && !isLink(legacy4) && !lexists(path.join(h4, '.ruyi-workbench')), 'M4 旧目录有活实例:既不迁移也不启动第二个服务');
    ok(fs.readFileSync(path.join(legacy4, 'runtime.json'), 'utf8') === oldIdentity && /旧如意进程仍存活/.test(s4.output), 'M4 拒绝时说明原因并保留旧身份记录');

    // ── M8:目录迁移成功、旧位置 junction 创建失败也不能留下捕获旧路径的存储 ──
    const h8 = makeHome('m8');
    const legacy8 = seedLegacy(h8, 'MARK-M8');
    const next8 = path.join(h8, '.ruyi-workbench');
    const preloader = path.join(ROOT, 'deny-migration-junction.js');
    fs.writeFileSync(preloader, `const fs=require('fs');const original=fs.symlinkSync;fs.symlinkSync=function(target,dest,...rest){if(dest===${JSON.stringify(legacy8)})throw Object.assign(new Error('fixture denied junction'),{code:'EPERM'});return original.call(this,target,dest,...rest);};`);
    const s8 = await serve(h8, undefined, ['--require', preloader]); running.push(s8);
    const st8 = await request(s8.port, 'GET', '/api/status', null, s8.headers);
    const created8 = await request(s8.port, 'POST', '/api/sessions', { title: 'after migration' }, s8.headers);
    const lex8 = await request(s8.port, 'POST', '/api/audio/lexicon', { text: 'OwnershipTerm' }, s8.headers);
    ok(st8 && same(st8.dataRoot, next8) && !lexists(legacy8), 'M8 junction失败:权威根指向新目录且没有重建旧目录');
    ok(created8.session?.id && fs.existsSync(path.join(next8, 'sessions', created8.session.id + '.json')), 'M8 会话写入迁移后的目录');
    ok(lex8.ok === true && fs.existsSync(path.join(next8, 'voice-lexicon.json')) && !lexists(legacy8), 'M8 模块顶层DurableJsonStore回调写入新目录,不依赖旧junction');
    const duplicate8 = await refused(h8);
    ok(duplicate8.code === 1, 'M8 junction失败后第二个默认serve仍被新根独占权拒绝');
    await s8.stop(); running.pop();

    // ── M5:显式 RUYI_HOME → 不迁移 ──────────────────────────────────────────────────────────────
    const h5 = makeHome('m5');
    const legacy5 = seedLegacy(h5, 'MARK-M5');
    const s5 = await serve(h5, { RUYI_HOME: path.join(h5, 'explicit') }); running.push(s5);
    ok(!isLink(legacy5) && !lexists(path.join(h5, '.ruyi-workbench')) && fs.existsSync(path.join(h5, 'explicit')), 'M5 设了 RUYI_HOME:旧目录原样、不建新目录');
    await s5.stop(); running.pop();

    // ── M7:旧位置是用户自己建的链接 → 照旧用它 ───────────────────────────────────────────────────────
    const h7 = makeHome('m7');
    const elsewhere = path.join(ROOT, 'm7-data-on-other-drive');
    fs.mkdirSync(path.join(elsewhere, 'sessions'), { recursive: true });
    fs.writeFileSync(path.join(elsewhere, 'config.json'), JSON.stringify({ configSchema: 12, permissionMode: 'bypass', stewardThreadBriefV1: false, marker: 'MARK-M7' }));
    fs.symlinkSync(elsewhere, path.join(h7, '.win-claude-workbench'), 'junction');
    const s7 = await serve(h7); running.push(s7);
    const st7 = await request(s7.port, 'GET', '/api/status', null, s7.headers);
    ok(st7 && same(st7.dataRoot, elsewhere) && !lexists(path.join(h7, '.ruyi-workbench')) && isLink(path.join(h7, '.win-claude-workbench')),
      `M7 旧位置是用户的链接:照旧用它,不建空的新目录、不迁移(dataRoot=${st7 && st7.dataRoot})`);
    await s7.stop(); running.pop();

    // ── M6:mcp-config 子命令不迁移;生成的配置用新 id 与 RUYI_HOME ─────────────────────────────────
    const h6 = makeHome('m6');
    const legacy6 = seedLegacy(h6, 'MARK-M6');
    const out = cp.execFileSync(process.execPath, ['app/server.js', 'mcp-config'], { cwd: WB, env: childEnv(h6), encoding: 'utf8', windowsHide: true }).trim().split(/\r?\n/).pop();
    const generated = JSON.parse(fs.readFileSync(out, 'utf8'));
    ok(!isLink(legacy6) && !lexists(path.join(h6, '.ruyi-workbench')), 'M6 mcp-config 子命令不迁移');
    const own = generated.mcpServers && generated.mcpServers.ruyi;
    ok(own && !generated.mcpServers['win-claude-workbench'] && own.env && own.env.RUYI_HOME && !('WIN_CLAUDE_WORKBENCH_HOME' in own.env),
      `M6 生成的 MCP 配置:server id 是 ruyi,子进程环境只写 RUYI_HOME(${JSON.stringify(Object.keys(generated.mcpServers || {}))})`);
  } catch (error) {
    t.fail('fatal: ' + (error && error.stack || error));
  } finally {
    for (const s of running) await s.stop();
    if (t.failures === 0) fs.rmSync(ROOT, { recursive: true, force: true });
    else console.log('[keep] ' + ROOT);
  }
  t.done({ exit: true });
})();
