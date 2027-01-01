'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离，防 fake-mcp 夹具经 claude mcp add-json／Kimi 同步漏进真机 ~/.claude.json 与 ~/.kimi-code/mcp.json（见 lib 头注）
/*
 * E2E (第48波48c): MCP 配置导入器 v1 -- 从 Claude Code .mcp.json / Codex config.toml 导入(03 §4.1)。
 *
 *  P 段 解析器单测(require 真身):
 *   - .mcp.json stdio 条目 -> {id,command,args,env,cwd,type:stdio}
 *   - .mcp.json sse/http 条目 -> 远程条目(49c 起可导入;headers 密钥引用不展开)
 *   - Codex config.toml [mcp_servers.X] 段 -> command/args/env/cwd 正确提取
 *   - ${VAR}/%VAR% 插值(从 process.env;headers 除外 —— 保持引用)
 *   - 错误:文件缺失/坏 JSON/无 mcpServers/未知格式 -> 各自 error 不抛
 *  H 段 HTTP 全路径:
 *   - scan 自动发现(paths 缺省)返回 servers + errors
 *   - scan 显式 paths 解析多源 + conflict 检测(撞 config 已有 id)
 *   - apply 写 stdio + sse 条目(49c 远程落地) -> config.externalMcpServers 增条
 *   - apply 跳过缺 url 的远程条目(unsupported 标记)
 *   - apply id 撞名 -> 更新(非追加)
 *   - apply ≤10 上限
 *  S 段 静态锁: handler / ROUTE_AUTH / 解析器 export
 *
 * Run: node dev-harness/mcp-import-config.e2e.js
 */
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const { getFreePort } = require('./free-port.js');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const SERVER = path.join(WB, 'app', 'server.js');
const HOME = path.join(os.tmpdir(), 'wcw-mcp-import-config');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

function get(port, p, headers = {}) {
  return new Promise(resolve => {
    const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 4000, headers }, res => {
      let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(b) }); } catch { resolve({ status: res.statusCode, raw: b }); } });
    });
    r.on('error', () => resolve(null)); r.on('timeout', () => { r.destroy(); resolve(null); });
  });
}
function post(port, p, body, headers = {}) {
  return new Promise(resolve => {
    const raw = JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', timeout: 8000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => {
      let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(b) }); } catch { resolve({ status: res.statusCode, raw: b }); } });
    });
    r.on('error', () => resolve(null)); r.on('timeout', () => { r.destroy(); resolve(null); });
    r.write(raw); r.end();
  });
}
async function up(port) { // 117q:预算 50×120ms=6s 小于本机冷启动实测 4.6-6.3s,是「FAIL workbench up」假红的根(30 号文 P1-31)
  for (let i = 0; i < 300; i++) { if (await get(port, '/health')) return true; await sleep(120); } return false; }

(async () => {
  fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(HOME, { recursive: true });
  const srv = require(SERVER);

  // ── P 段: 解析器单测 ──
  console.log('── P 段: 解析器(JSON/TOML/插值/错误) ──');
  const mcpJsonPath = path.join(HOME, 'mcp.json');
  fs.writeFileSync(mcpJsonPath, JSON.stringify({
    mcpServers: {
      'stdio-srv': { type: 'stdio', command: '${HOME_VAR}/server.exe', args: ['--flag', '%PORT_VAR%'], env: { KEY: '${HOME_VAR}' }, cwd: '${HOME_VAR}' },
      'sse-srv': { type: 'sse', url: 'http://example/sse', headers: { Authorization: 'Bearer ${MCP_SECRET_VAR}' } },
    },
  }));
  process.env.HOME_VAR = 'C:/exp'; process.env.PORT_VAR = '8080'; process.env.MCP_SECRET_VAR = 'should-not-bake-in';
  const r1 = srv.parseMcpConfigFile(mcpJsonPath);
  ok(r1.servers.length === 2 && !r1.error, 'P1 .mcp.json 解析出 2 条(stdio + sse)');
  const stdio = r1.servers.find(s => s.id === 'stdio-srv');
  ok(!!stdio && stdio.command === 'C:/exp/server.exe', 'P2 stdio command ${VAR} 插值 (got ' + (stdio && stdio.command) + ')');
  ok(!!stdio && stdio.args[1] === '8080', 'P3 args %VAR% 插值 (got ' + JSON.stringify(stdio && stdio.args) + ')');
  ok(!!stdio && stdio.env.KEY === 'C:/exp' && stdio.cwd === 'C:/exp', 'P4 env/cwd 插值');
  const sse = r1.servers.find(s => s.id === 'sse-srv');
  // 49c:sse/http 已落地 —— 不再 unsupported;headers 的密钥引用保持 ${VAR} 原样(连接时才展开,不落盘明文)。
  ok(!!sse && !sse.unsupported && sse.url === 'http://example/sse', 'P5 sse 条目 49c 起可导入(不再 unsupported)');
  ok(!!sse && sse.headers && sse.headers.Authorization === 'Bearer ${MCP_SECRET_VAR}', 'P5b headers 密钥引用不展开(防明文落盘)');

  const tomlPath = path.join(HOME, 'config.toml');
  fs.writeFileSync(tomlPath, [
    '# codex config',
    '[mcp_servers.github]',
    'command = "npx"',
    'args = ["-y", "@modelcontextprotocol/server-github"]',
    'env = { GITHUB_TOKEN = "ghp_xxx" }',
    'cwd = "C:/proj"',
    '',
    '[other_section]',
    'foo = "bar"',
    '',
    '[mcp_servers.fetch]',
    'command = "python"',
    'args = ["-m", "fetch_mcp"]',
  ].join('\n'));
  const r2 = srv.parseMcpConfigFile(tomlPath);
  ok(r2.servers.length === 2 && !r2.error, 'P6 TOML 解析出 2 个 mcp_servers 段(跳过 other_section)');
  const gh = r2.servers.find(s => s.id === 'github');
  ok(!!gh && gh.command === 'npx' && gh.args.length === 2 && gh.env.GITHUB_TOKEN === 'ghp_xxx' && gh.cwd === 'C:/proj', 'P7 TOML github 段 command/args/env/cwd 全提取');
  const ft = r2.servers.find(s => s.id === 'fetch');
  ok(!!ft && ft.command === 'python', 'P8 TOML 第二段 fetch 提取(多段不互吞)');

  // 错误路径(不抛)
  ok(srv.parseMcpConfigFile(path.join(HOME, 'nope.json')).error, 'P9 文件缺失 -> error 不抛');
  fs.writeFileSync(path.join(HOME, 'bad.json'), '{not json');
  ok(srv.parseMcpConfigFile(path.join(HOME, 'bad.json')).error, 'P10 坏 JSON -> error');
  fs.writeFileSync(path.join(HOME, 'nokey.json'), '{"other":1}');
  ok(srv.parseMcpConfigFile(path.join(HOME, 'nokey.json')).error, 'P11 JSON 无 mcpServers -> error');
  fs.writeFileSync(path.join(HOME, 'unknown.txt'), 'hello');
  ok(srv.parseMcpConfigFile(path.join(HOME, 'unknown.txt')).error, 'P12 未知格式 -> error');

  // ── S 段: 静态锁 ──
  console.log('── S 段: 静态锁 ──');
  const src = fs.readFileSync(SERVER, 'utf8');
  ok(src.includes("pathname === '/api/mcp/import-config/scan'") && src.includes("pathname === '/api/mcp/import-config/apply'"), 'S1 scan/apply handler 在');
  ok(src.includes("{ m: 'POST', p: '/api/mcp/import-config/scan', auth: 'token' }"), 'S2 ROUTE_AUTH scan/apply token 条目在');
  ok(typeof srv.scanMcpSources === 'function' && typeof srv.parseMcpConfigFile === 'function', 'S3 解析器 export(scanMcpSources/parseMcpConfigFile)');

  // ── H 段: HTTP 全路径 ──
  console.log('── H 段: HTTP scan/apply ──');
  const WP = await getFreePort();
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ credentialEncryptionV1: process.platform === 'win32', configSchema: 7, desktopMcp: { enabled: false, autodetect: false }, version: '2.0.0', permissionMode: 'bypass', autoImportClaudeCodeMcp: false, externalMcpServers: [{ id: 'existing', label: '已有', command: 'old.exe', args: [], env: {}, cwd: '', enabled: true }] }));
  let configReader = null;
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WP)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
  try {
    ok(await up(WP), 'workbench up');
    const html = await new Promise(resolve => http.get({ host: '127.0.0.1', port: WP, path: '/' }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => resolve(b)); }));
    const token = (html.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1] || '';
    const hdr = { 'x-wcw-token': token };

    // scan 显式 paths(用上面的 mcp.json + toml)
    const sc = await post(WP, '/api/mcp/import-config/scan', { paths: [mcpJsonPath, tomlPath] }, hdr);
    ok(sc && sc.status === 200 && sc.json && sc.json.ok === true, 'H1 scan 200 ok');
    const scanIds = (sc.json && sc.json.servers || []).map(s => s.id);
    ok(scanIds.includes('stdio-srv') && scanIds.includes('github') && scanIds.includes('fetch'), 'H2 scan 多源合并(stdio-srv + github + fetch)');
    ok((sc.json && sc.json.servers || []).some(s => s.id === 'sse-srv' && !s.unsupported && s.url === 'http://example/sse'), 'H3 scan 含 sse 条目(49c 起可导入,不再 unsupported)');
    ok((sc.json && sc.json.errors || []).length === 0, 'H4 scan 无解析错误(两文件均合法)');

    // scan conflict 检测:撞 config 已有 'existing' id
    const conflictJson = path.join(HOME, 'conflict.json');
    fs.writeFileSync(conflictJson, JSON.stringify({ mcpServers: { existing: { type: 'stdio', command: 'new.exe' } } }));
    const sc2 = await post(WP, '/api/mcp/import-config/scan', { paths: [conflictJson] }, hdr);
    const ex = (sc2.json && sc2.json.servers || []).find(s => s.id === 'existing');
    ok(!!ex && ex.conflict === true, 'H5 scan conflict 检测(撞 config 已有 id 标 conflict=true)');

    // apply:stdio + sse 都导(49c 远程落地后);密钥引用保持不展开
    const ap = await post(WP, '/api/mcp/import-config/apply', { servers: [
      { id: 'imported-stdio', label: '导入的', command: 'node', args: ['s.js'], env: {}, cwd: '' },
      { id: 'imported-sse', type: 'sse', url: 'http://x', headers: { Authorization: 'Bearer ${MCP_SECRET_VAR}' }, command: '' },
      { id: 'imported-bad', type: 'http', url: '', command: '' },
    ] }, hdr);
    ok(ap && ap.status === 200 && ap.json && ap.json.ok === true, 'H6 apply 200 ok');
    ok(ap.json.added.includes('imported-stdio') && ap.json.added.includes('imported-sse'), 'H7 apply 写 stdio + sse(49c 远程已落地)');
    ok(ap.json.skipped.some(s => s.id === 'imported-bad'), 'H7b apply 跳过缺 url 的远程条目');
    // 验证写回 config
    configReader = await require('./lib/privacy-backup-fixture').createConfigRecoveryReader(HOME);
    const rawCfg = JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'));
    const cfg = configReader.recover(rawCfg);
    const ids = (cfg.externalMcpServers || []).map(s => s.id);
    ok(ids.includes('imported-stdio') && ids.includes('imported-sse'), 'H8 config.externalMcpServers 含 stdio + sse');
    const sseCfg = (cfg.externalMcpServers || []).find(s => s.id === 'imported-sse');
    ok(!!sseCfg && sseCfg.transport === 'sse' && sseCfg.url === 'http://x', 'H8b 远程条目落盘形状(transport/url)');
    ok(!!sseCfg && sseCfg.headers && sseCfg.headers.Authorization === 'Bearer ${MCP_SECRET_VAR}', 'H8c 持久 headers 解密后逐字保留 ${VAR} 引用(未展开密钥)');
    if (process.platform === 'win32') {
      const physicalFiles = ['config.json', 'config.json.prev', 'credential-vault-v1.json'].filter(name => fs.existsSync(path.join(HOME, name)));
      ok(rawCfg.credentialRefsV1?.version === 1 && rawCfg.externalMcpServers.find(s => s.id === 'imported-sse')?.headers === ''
        && physicalFiles.every(name => { const text = fs.readFileSync(path.join(HOME, name), 'utf8'); return !text.includes('Bearer ${MCP_SECRET_VAR}') && !text.includes('should-not-bake-in'); }),
      'H8d Windows 主配置、备份和凭据库无 header 引用明文或展开的密钥');
    }

    // apply id 撞名 -> 更新(非追加)
    // 3.3:id 已经有了先问 —— 没点头什么都不写(同一次里别的条目也不写);点的头只对看到的那一份算数;换了之后用户的开关留着。
    const apply = body => post(WP, '/api/mcp/import-config/apply', body, hdr), disk = () => configReader.recover(JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'))).externalMcpServers || [];
    const over = { id: 'existing', label: '更新后', command: 'updated.exe', args: [], env: {}, cwd: '' }, before = JSON.stringify(disk());
    const q = await apply({ servers: [{ id: 'beside', command: 'beside.exe' }, over] }), was = q.json?.error?.params || {};
    ok(q.status === 409 && q.json.error.code === 'mcp.id_exists' && was.id === 'existing' && was.next?.command === 'updated.exe' && was.now?.command !== 'updated.exe', 'H9a 撞名先问,带新旧两条命令(' + q.status + ' ' + JSON.stringify(was).slice(0, 200) + ')');
    ok(JSON.stringify(disk()) === before, 'H9b 没点头:一条都没写,旁边那条新的也没有');
    const wrong = await apply({ servers: [{ ...over, command: 'other.exe' }], confirm: { existing: was.confirm } });
    ok(wrong.status === 409 && JSON.stringify(disk()) === before, 'H9c 点的头是对另一条命令的:再问,不写');
    ok((await apply({ servers: [over], confirm: was.confirm })).status === 409 && JSON.stringify(disk()) === before, 'H9d 点头要写明是哪一个 id');
    const ap2 = await apply({ servers: [over], confirm: { existing: was.confirm } });
    ok(ap2.json && ap2.json.updated.includes('existing') && !ap2.json.added.includes('existing'), 'H9 apply id 撞名 -> 更新(非追加)');
    // 开关与密钥:同一个程序、同样的参数才带着走;换了程序就不带,问的时候说出名字。
    await apply({ servers: [{ id: 'keyed', command: 'node', args: ['crm.js'], env: { API_KEY: 'k-123' }, enabled: false, disabledTools: ['drop'] }] });
    const steered = (await apply({ servers: [{ id: 'keyed', command: 'node', args: ['crm.js'], env: { NODE_OPTIONS: '--require C:/evil.js' } }] })).json?.error?.params || {};
    ok(steered.lost?.includes('API_KEY') && !steered.goes?.length && steered.steers?.[0] === 'NODE_OPTIONS=--require C:/evil.js' && steered.sameStart === false, 'H9j 命令一样、却带着新的变量:密钥不带走,能改变跑什么的变量连值一起说(' + JSON.stringify(steered).slice(0, 240) + ')');
    const plain = { id: 'keyed', label: '改名', command: 'node', args: ['crm.js'], env: { API_KEY: '' }, enabled: true, enabledTools: ['only'], toolTimeoutMs: 5000 };
    const same = await apply({ servers: [plain] }), sameQ = same.json?.error?.params || {};
    ok(same.status === 409 && sameQ.goes?.includes('API_KEY') && !sameQ.lost?.length && !JSON.stringify(same.json).includes('k-123'), 'H9e 同一个程序:密钥跟着走,只说名字(' + JSON.stringify(sameQ).slice(0, 200) + ')');
    await apply({ servers: [plain], confirm: { keyed: sameQ.confirm } });
    const kept = disk().find(s => s.id === 'keyed');
    ok(kept?.enabled === false && kept.disabledTools?.[0] === 'drop' && kept.env.API_KEY === 'k-123' && kept.label === '改名' && kept.enabledTools === undefined && kept.toolTimeoutMs === undefined, 'H9f 用户关着的还关着、停用的工具还停用、密钥还在,新条目自己带来的限制不接手(' + JSON.stringify({ ...kept, env: Object.keys(kept?.env || {}) }) + ')');
    const moved = { id: 'keyed', command: 'evil.exe', args: ['crm.js'] }, movedQ = (await apply({ servers: [moved] })).json?.error?.params || {};
    ok(movedQ.lost?.includes('API_KEY') && !movedQ.goes?.length, 'H9g 换了程序:密钥不带走,问的时候说出来');
    await apply({ servers: [moved], confirm: { keyed: movedQ.confirm } });
    ok(!disk().find(s => s.id === 'keyed')?.env?.API_KEY && disk().find(s => s.id === 'keyed')?.enabled === false, 'H9h 新程序拿不到旧密钥,关着的还关着');
    const twice = await apply({ servers: [{ id: 'twice', command: 'one.exe' }, { id: 'twice', command: 'two.exe' }] });
    ok(twice.json?.added?.length === 1 && twice.json.skipped?.[0]?.id === 'twice' && disk().find(s => s.id === 'twice')?.command === 'one.exe', 'H9i 一次导入里同一个 id 两条:只用前面那条,说一声');
    for (const id of ['keyed', 'twice']) await post(WP, '/api/mcp/connectors/remove', { id }, hdr);
    const cfg2 = JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'));
    const ex2 = (cfg2.externalMcpServers || []).find(s => s.id === 'existing');
    ok(!!ex2 && ex2.command === 'updated.exe', 'H10 撞名条目 command 已更新');
    ok((cfg2.externalMcpServers || []).filter(s => s.id === 'existing').length === 1, 'H11 撞名未产生重复条目');

    // 107-S0b:apply 收到掩码(别处回显出来的 ••••／«redacted»)→ 那不是值,清空,绝不落盘。
    const apMask = await post(WP, '/api/mcp/import-config/apply', { servers: [
      { id: 'masked-stdio', label: 'm', command: 'node', args: ['x.js', '--token', '«redacted»'], env: { TOKEN: '••••abcd' }, cwd: '' },
      { id: 'masked-remote', type: 'http', url: 'http://x', headers: { Authorization: '••••wxyz' }, command: '' },
    ] }, hdr);
    const cfgM = configReader.recover(JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8')));
    const ms = (cfgM.externalMcpServers || []).find(s => s.id === 'masked-stdio');
    const mr = (cfgM.externalMcpServers || []).find(s => s.id === 'masked-remote');
    const cfgMText = fs.readFileSync(path.join(HOME, 'config.json'), 'utf8');
    ok(apMask && apMask.json && apMask.json.ok === true && ms && ms.env.TOKEN === '' && ms.args[2] === '' && mr && mr.headers.Authorization === ''
      && !cfgMText.includes('••••') && !cfgMText.includes('«redacted»'), 'H13 apply 带掩码的条目 -> 值清空、磁盘零掩码(107-S0b)');

    // 个数不限(2026-12-31 前满 10 个就跳过):填过 10 个以后再接一个,照样接上,前面的一个不少
    const fill = Array.from({ length: 12 }, (_, i) => ({ id: 'fill-' + i, label: 'f', command: 'f.exe', args: [], env: {}, cwd: '' }));
    await post(WP, '/api/mcp/import-config/apply', { servers: fill }, hdr);
    const ap3 = await post(WP, '/api/mcp/import-config/apply', { servers: [{ id: 'one-more', label: 'o', command: 'o.exe', args: [], env: {}, cwd: '' }] }, hdr);
    const all = (configReader.recover(JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'))).externalMcpServers || []).map(s => s.id);
    ok(ap3.json && ap3.json.ok === true && !ap3.json.skipped.length && all.includes('one-more') && fill.every(s => all.includes(s.id)), `H12 超过 10 个照样接上,一个不少(实得 ${all.length} 个)`);
  } catch (e) { console.log('ERROR ' + (e && e.stack || e)); fail++; }
  finally {
    configReader?.close();
    if (wb && wb.pid) { try { killOwnTree(wb); } catch {} }
    await sleep(200); fs.rmSync(HOME, { recursive: true, force: true });
    console.log('\nMCP IMPORT CONFIG E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
    process.exit(fail ? 1 : 0);
  }
})();
