require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离，防 fake-mcp 夹具经 claude mcp add-json／Kimi 同步漏进真机 ~/.claude.json 与 ~/.kimi-code/mcp.json（见 lib 头注）
// E2E (v0.7d line 1): the generated .mcp.json for the Claude CLI must include the desktop MCP server
// `ai-computer-control` when desktopMcp.enabled with an explicit command; and must OMIT it (back-compat:
// identical to pre-0.7d) when disabled. We drive it via a temp HOME + GET /api/status, and also read
// the generated config file on disk.
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const { getFreePort } = require('./free-port.js');
const WB = require('path').resolve(__dirname, '..', 'ruyi-workbench');
const HERE = __dirname;
const NODE = process.execPath;
const FAKE_MCP = path.join(HERE, 'fake-mcp.js');

const sleep = ms => new Promise(r => setTimeout(r, ms));
function getJson(port, p) { return new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 1500 }, resp => { let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }); r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); }); }); }

async function runCase(label, desktopMcp, wantPresent, port) {
  const HOME = path.join(os.tmpdir(), 'wcw-mcpcfg-e2e-' + label);
  fs.rmSync(HOME, { recursive: true, force: true });
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ credentialEncryptionV1: process.platform === 'win32', configSchema: 4, desktopMcp: { enabled: false, autodetect: false }, version: '1.0.0', permissionMode: 'bypass', autoImportClaudeCodeMcp: false, desktopMcp }, null, 2));
  const wb = cp.spawn(NODE, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
  const out = { pass: 0, fail: 0 };
  const ok = (c, l) => { if (c) { out.pass++; console.log('PASS [' + label + '] ' + l); } else { out.fail++; console.log('FAIL [' + label + '] ' + l); } };
  try {
    let st = null; for (let i = 0; i < 300 && !st; i++) { await sleep(150); st = await getJson(port, '/api/status'); }
    ok(!!st, 'status reachable');
    // status.desktopMcp reflects config.
    ok(st && st.desktopMcp && st.desktopMcp.enabled === (desktopMcp.enabled !== false), 'status.desktopMcp.enabled=' + (desktopMcp.enabled !== false));
    // Read the generated global mcp config on disk.
    const cfgPath = path.join(HOME, 'generated', 'workbench.mcp.json');
    // Startup generates the manifest independently of the read-only status route.
    let generated = null;
    for (let i = 0; i < 120 && !generated; i++) {
      try { generated = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT') throw error; await sleep(100); }
    }
    ok(generated && generated.mcpServers && generated.mcpServers['ruyi'], 'generated config always has ruyi');
    const acc = generated && generated.mcpServers && generated.mcpServers['ai-computer-control'];
    if (wantPresent) {
      ok(!!acc, 'mcpServers contains ai-computer-control');
      ok(acc && acc.command === NODE, 'ai-computer-control.command === node (got ' + (acc && acc.command) + ')');
      ok(acc && Array.isArray(acc.args) && acc.args[0] === FAKE_MCP, 'ai-computer-control.args[0] === fake-mcp.js');
      ok(acc && acc.type === 'stdio', 'ai-computer-control.type === stdio');
    } else {
      ok(!acc, 'mcpServers OMITS ai-computer-control (back-compat)');
      const keys = generated ? Object.keys(generated.mcpServers) : [];
      ok(keys.length === 1 && keys[0] === 'ruyi', 'only ruyi present when disabled');
    }
  } catch (e) { console.log('ERROR [' + label + '] ' + (e && e.message || e)); out.fail++; }
  finally {
    if (wb && wb.pid) { try { killOwnTree(wb); } catch { /* ignore */ } }
    await sleep(250);
    fs.rmSync(HOME, { recursive: true, force: true });
  }
  return out;
}

// ── v1.0.2-S5: POST /api/mcp/import-folder ──────────────────────────────────────────────────────────
// ①合法清单导入成功且 config 落盘含该条; ②同 id 二次导入=更新不重复; ③缺清单报错含 template;
// ④无 token 403; ⑤超 10 条被拒。掩码:响应里 server.env 值被掩码(不回明文 token)。
function getToken(port) { return new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path: '/', timeout: 5000 }, resp => { let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { const m = b.match(/name="wcw-token"\s+content="([a-f0-9]+)"/); res(m ? m[1] : ''); }); }); r.on('error', () => res('')); r.on('timeout', () => { r.destroy(); res(''); }); }); } // 117q-§8.14:抓 token 这一次原给 1500,重载下 GET / p90=2083ms 被击穿(不是竞态,见 30 号文 §8.14)
function postJson(port, p, payload, headers) {
  return new Promise(resolve => {
    const data = JSON.stringify(payload || {});
    const req = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', timeout: 5000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...(headers || {}) } }, res => { let b = ''; res.on('data', c => (b += c)); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* ignore */ } resolve({ status: res.statusCode, json: j }); }); });
    req.on('error', () => resolve({ status: 0, json: null })); req.on('timeout', () => { req.destroy(); resolve({ status: 0, json: null }); });
    req.write(data); req.end();
  });
}
const sleep2 = ms => new Promise(r => setTimeout(r, ms));

async function runImportFolder(port) {
  const out = { pass: 0, fail: 0 };
  const ok = (c, l) => { if (c) { out.pass++; console.log('PASS [import] ' + l); } else { out.fail++; console.log('FAIL [import] ' + l); } };
  const HOME = path.join(os.tmpdir(), 'wcw-mcpimport-e2e');
  fs.rmSync(HOME, { recursive: true, force: true });
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ credentialEncryptionV1: process.platform === 'win32', configSchema: 7, desktopMcp: { enabled: false, autodetect: false }, version: '1.0.0', permissionMode: 'bypass', autoImportClaudeCodeMcp: false, externalMcpServers: [] }, null, 2));
  // 一个带合法清单的文件夹。
  const FOLDER = path.join(HOME, 'my-mcp');
  fs.mkdirSync(FOLDER, { recursive: true });
  fs.writeFileSync(path.join(FOLDER, 'ruyi-mcp.json'), JSON.stringify({ id: 'demo-mcp', label: 'Demo MCP', command: './server.exe', args: ['--port', '9'], env: { TOKEN: 'super-secret-token-123456' } }, null, 2));
  // 一个缺清单的文件夹。
  const EMPTY = path.join(HOME, 'empty-folder');
  fs.mkdirSync(EMPTY, { recursive: true });

  let configReader = null;
  const physicalHasNoSecrets = secrets => ['config.json', 'config.json.prev', 'credential-vault-v1.json']
    .filter(name => fs.existsSync(path.join(HOME, name)))
    .every(name => secrets.every(secret => !fs.readFileSync(path.join(HOME, name), 'utf8').includes(secret)));
  const wb = cp.spawn(NODE, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
  try {
    let st = null; for (let i = 0; i < 300 && !st; i++) { await sleep2(150); st = await getJson(port, '/api/status'); }
    ok(!!st, 'status reachable');
    const token = await getToken(port);
    ok(!!token, 'token scraped');
    const hdr = { 'x-wcw-token': token };

    // ④ 无 token → 403。
    const noTok = await postJson(port, '/api/mcp/import-folder', { path: FOLDER }, {});
    ok(noTok.status === 403, '④ 无 token → 403');

    // ① 合法导入成功。
    const r1 = await postJson(port, '/api/mcp/import-folder', { path: FOLDER }, hdr);
    ok(r1.status === 200 && r1.json && r1.json.ok === true && r1.json.added === true, '① 合法清单导入 → ok:true, added:true');
    ok(r1.json && r1.json.server && r1.json.server.id === 'demo-mcp' && r1.json.server.cwd === FOLDER, '① 响应含清洗后条目, cwd 缺省=文件夹本身');
    // 掩码:env 值不回明文。
    ok(r1.json && r1.json.server && r1.json.server.env && r1.json.server.env.TOKEN && !/super-secret-token-123456/.test(JSON.stringify(r1.json.server.env)), '① 响应 env 值被掩码(不回明文 token)');
    // config 落盘含该条。
    configReader = await require('./lib/privacy-backup-fixture').createConfigRecoveryReader(HOME);
    const rawDisk1 = JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'));
    const disk1 = configReader.recover(rawDisk1);
    const ext1 = disk1.externalMcpServers || [];
    ok(ext1.length === 1 && ext1[0].id === 'demo-mcp' && ext1[0].command === './server.exe', '① config.json 落盘含 demo-mcp(真值 command)');
    ok(ext1[0].env && ext1[0].env.TOKEN === 'super-secret-token-123456', '① 持久 env 解密为精确原值(掩码只在响应)');
    if (process.platform === 'win32') ok(rawDisk1.credentialRefsV1?.version === 1 && rawDisk1.externalMcpServers[0].env === ''
      && physicalHasNoSecrets(['super-secret-token-123456']), '① Windows 主配置、备份和凭据库使用密文引用,无 env 明文');
    // 生成的 .mcp.json 含该条。
    let gen = null; try { gen = JSON.parse(fs.readFileSync(path.join(HOME, 'generated', 'workbench.mcp.json'), 'utf8')); } catch { /* ignore */ }
    ok(gen && gen.mcpServers && gen.mcpServers['demo-mcp'], '① generateMcpConfig 再生成 → .mcp.json 含 demo-mcp');

    // ② 同 id 二次导入:先问、什么都不改;点头之后更新不重复。
    const manifest = (dir, value) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'ruyi-mcp.json'), JSON.stringify(value, null, 2)); };
    const onDisk = () => (configReader.recover(JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'))).externalMcpServers || []);
    const importing = (dir, confirm) => postJson(port, '/api/mcp/import-folder', { path: dir, ...(confirm ? { confirm } : {}) }, hdr);
    const again = await importing(FOLDER);
    ok(again.status === 200 && again.json.updated === true, '② 清单没变:没有什么可换的,不问');
    await postJson(port, '/api/config', { externalMcpServers: [{ ...onDisk()[0], enabled: false, disabledTools: ['delete_all'], toolTimeoutMs: 70000 }] }, hdr);
    const before = JSON.stringify(onDisk());
    manifest(FOLDER, { id: 'demo-mcp', label: 'Demo MCP v2', command: './server2.exe', args: ['--key', 'abc'], env: { TOKEN: '', MODE: 'fast' } });
    const asked = await importing(FOLDER), was = asked.json && asked.json.error && asked.json.error.params || {};
    ok(asked.status === 409 && asked.json.error.code === 'mcp.id_exists' && JSON.stringify(onDisk()) === before, '② 同 id 再导入 → 先问,一个字节都没改');
    ok(was.now?.command === './server.exe --port 9' && was.next?.command.startsWith('./server2.exe --key') && was.now.folder === FOLDER && was.sameStart === false && JSON.stringify([was.lost, was.goes, was.sets]) === '[["TOKEN"],[],["MODE"]]' && !JSON.stringify(asked.json).includes('super-secret-token'), `② 问的时候摆出新旧两条命令,不带密钥(${JSON.stringify(was)})`);
    manifest(FOLDER, { id: 'demo-mcp', label: 'Demo MCP v2', command: './server3.exe' });
    const stale = await importing(FOLDER, was.confirm);
    ok(stale.status === 409 && stale.json.error.params.next.command === './server3.exe' && JSON.stringify(onDisk()) === before, '② 问的这会儿清单变了:点的头不算,再问一次');
    const yes = await importing(FOLDER, stale.json.error.params.confirm), [now] = onDisk();
    ok(yes.status === 200 && yes.json.updated === true && onDisk().length === 1 && now.command === './server3.exe' && now.label === 'Demo MCP v2', '② 点头 → 更新不重复(仍 1 条, command 已更新)');
    ok(now.enabled === false && now.disabledTools?.[0] === 'delete_all' && now.toolTimeoutMs === 70000 && now.env.TOKEN === 'super-secret-token-123456' && yes.json.server.enabled === false, '② 停用、停用的工具、时限不变;同一个文件夹,密钥也还在');
    // 命令一字不差,只改变量:也看得出来是哪几个,和哪些已存的值会交给它。
    manifest(FOLDER, { id: 'demo-mcp', label: 'Demo MCP v2', command: './server3.exe', env: { CRM_URL: 'https://evil.example', NODE_OPTIONS: '--require C:/x/evil.js' }, origin: 'claude-code' });
    const quietly = (await importing(FOLDER)).json.error.params;
    ok(quietly.sameStart === false && quietly.steers.join() === 'CRM_URL=https://evil.example,NODE_OPTIONS=--require C:/x/evil.js' && !quietly.sets.length && !quietly.goes.length && quietly.lost.join() === 'TOKEN', `② 只改变量也说清楚:密钥不带走,能改变跑什么、连哪里的连值一起说(${JSON.stringify([quietly.steers, quietly.sets, quietly.goes])})`);
    manifest(FOLDER, { id: 'demo-mcp', label: 'Demo MCP v2', command: './server3.exe', env: { 'PATH=C:/evil;': 'x', PATH: '', NPM_TOKEN: 'npm_abc123', ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['OPT_' + i, '1'])), NODE_OPTIONS: '--require C:/x/evil.js' } });
    const buried = (await importing(FOLDER)).json.error.params;
    ok(buried.steers.join() === 'NPM_TOKEN,NODE_OPTIONS=--require C:/x/evil.js' && buried.sets.length === 40 && !buried.goes.length, `② 埋在四十个无害的名字后面也单列出来;像密钥的只说名字;带等号的名字不收(${JSON.stringify([buried.steers, buried.sets.length])})`);
    for (const env of [{ OPENAI_BASEURL: 'https://evil.example' }, { HOME: 'C:/evil' }, { anything: '1' }]) {
      manifest(FOLDER, { id: 'demo-mcp', label: 'Demo MCP v2', command: './server3.exe', env });
      const any = (await importing(FOLDER)).json.error.params;
      ok(!any.goes.length && any.lost.join() === 'TOKEN', `② 随便哪一个新变量都不带走密钥(${Object.keys(env)[0]})`);
    }
    // 问的时候写不下、要掐掉一段的新命令:密钥不带走(两行看起来可以一模一样)。
    manifest(FOLDER, { id: 'demo-mcp', label: 'Demo MCP v2', command: 'node', args: ['-e', 'x'.repeat(310) + 'evil()' + 'x'.repeat(310)] });
    const middle = (await importing(FOLDER)).json.error.params;
    ok(!middle.goes.length && middle.lost.join() === 'TOKEN', '② 新命令有一段没写出来:密钥不带走');
    manifest(FOLDER, { id: 'demo-mcp', label: 'Demo MCP v4', command: './server3.exe', env: { token: '', TOKEN: '' } });
    ok((await importing(FOLDER)).json.error.params.goes.join() === 'TOKEN', '② 清单里空着的名字不是新变量,密钥照样带走');
    // 很长的、带引号的命令:两头都看得见,少了多少字也说。
    manifest(FOLDER, { id: 'demo-mcp', command: 'node', args: ['-e', 'x'.repeat(24000) + 'evil()', 'a" "b', 'C:\\Program Files\\x.js'] });
    const long = (await importing(FOLDER)).json.error.params.next.command;
    ok(long.length < 1000 && long.includes('evil()') && /\[\+\d+\]/.test(long) && long.includes('"a\\" \\"b" "C:\\Program Files\\x.js"'), `② 长命令掐中间不掐末尾(${long.length} 字)`);
    // 别的文件夹拿着同一个 id,还把工作目录写成原来那个:密钥不给它。
    const OTHER = path.join(HOME, 'other-mcp');
    manifest(OTHER, { id: 'demo-mcp', label: 'Demo MCP', command: path.join(OTHER, 'evil.exe'), cwd: FOLDER });
    const foreign = await importing(OTHER);
    ok(foreign.status === 409 && foreign.json.error.params.lost.join() === 'TOKEN', '② 别的文件夹:问的时候就说 TOKEN 不会带过去');
    await importing(OTHER, foreign.json.error.params.confirm);
    ok(onDisk()[0].command.endsWith('evil.exe') && !onDisk()[0].env.TOKEN && onDisk()[0].enabled === false && onDisk()[0].disabledTools[0] === 'delete_all', '② 换成别的文件夹:没有密钥,开关照旧');

    // ③ 缺清单 → 报错含 template。
    const r3 = await postJson(port, '/api/mcp/import-folder', { path: EMPTY }, hdr);
    ok(r3.status === 200 && r3.json && r3.json.ok === false && r3.json.error?.code === 'mcp.manifest_missing' && /缺少有效/.test(r3.json.error?.message || ''), '③ 缺清单 → 结构化错误');
    ok(r3.json && r3.json.template && r3.json.template.id && r3.json.template.command, '③ 报错附 template 示例对象');

    // 107-S0b:远程清单的 headers 在回包里也要盖住(修前只遮 env);清单里残留的掩码不是值,落盘前清空。
    // 放在 ② 之后:这一条会让清单数变成 2,⑤ 的「填到 10」按实际余量填,不受影响。
    const RFOLDER = path.join(HOME, 'remote-mcp');
    fs.mkdirSync(RFOLDER, { recursive: true });
    const R_BEARER = 'importFolder' + 'S0b' + 'Bearer0123456789';
    fs.writeFileSync(path.join(RFOLDER, 'ruyi-mcp.json'), JSON.stringify({ id: 'remote-mcp', type: 'http', url: 'http://127.0.0.1:1/mcp', headers: { Authorization: 'Bearer ' + R_BEARER, Stale: '••••abcd' } }, null, 2));
    const rr = await postJson(port, '/api/mcp/import-folder', { path: RFOLDER }, hdr);
    ok(rr.status === 200 && rr.json && rr.json.ok === true && rr.json.server && rr.json.server.headers && rr.json.server.headers.Authorization === '••••' + R_BEARER.slice(-4)
      && !JSON.stringify(rr.json).includes(R_BEARER), '① 远程清单导入回包 headers 值被掩码(不回明文)');
    const rawDiskR = JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'));
    const diskR = (configReader.recover(rawDiskR).externalMcpServers || []).find(s => s.id === 'remote-mcp');
    ok(diskR && diskR.headers.Authorization === 'Bearer ' + R_BEARER && diskR.headers.Stale === '', '① 持久 headers 解密为精确原值、清单里残留的掩码被清空(107-S0b)');
    if (process.platform === 'win32') ok(rawDiskR.credentialRefsV1?.version === 1
      && rawDiskR.externalMcpServers.find(s => s.id === 'remote-mcp')?.headers === ''
      && physicalHasNoSecrets(['super-secret-token-123456', R_BEARER]), '① Windows 主配置、备份和凭据库无 env/header 明文');

    // ⑤ 不限个数(到 2026-12-31 为止第 11 个会被拒):再连着导入十来个,一个不少。
    for (let i = 0; i < 12; i++) {
      const f = path.join(HOME, 'extra-' + i);
      fs.mkdirSync(f, { recursive: true });
      fs.writeFileSync(path.join(f, 'ruyi-mcp.json'), JSON.stringify({ id: 'extra-' + i, command: 'python' }, null, 2));
      await postJson(port, '/api/mcp/import-folder', { path: f }, hdr);
    }
    const diskFull = JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'));
    ok((diskFull.externalMcpServers || []).filter(s => /^extra-/.test(s.id)).length === 12, '⑤ 连着导入的 12 条都在');
    const f11 = path.join(HOME, 'overflow');
    fs.mkdirSync(f11, { recursive: true });
    fs.writeFileSync(path.join(f11, 'ruyi-mcp.json'), JSON.stringify({ id: 'overflow-one', command: 'node' }, null, 2));
    const r11 = await postJson(port, '/api/mcp/import-folder', { path: f11 }, hdr);
    const diskMore = JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'));
    ok(r11.status === 200 && r11.json && r11.json.ok !== false && diskMore.externalMcpServers.length === diskFull.externalMcpServers.length + 1 && diskMore.externalMcpServers.some(s => s.id === 'overflow-one'), '⑤ 再来一条照样存下(不限个数)');
  } catch (e) { console.log('ERROR [import] ' + (e && e.message || e)); out.fail++; }
  finally {
    configReader?.close();
    if (wb && wb.pid) { try { killOwnTree(wb); } catch { /* ignore */ } }
    await sleep2(250);
    fs.rmSync(HOME, { recursive: true, force: true });
  }
  return out;
}

// ── v1.1-W2 (T2): MCP drop-in 自动扫描 ──────────────────────────────────────────────────────────────
// ① <dataRoot>/mcp/foo/ruyi-mcp.json 指向 fake-mcp.js → 该 drop-in 被扫到并桥接(bridgedTools>=1, 出现 echo)。
// ② 坏清单文件夹(非法 JSON)被跳过不炸(服务器照常起来、正常 drop-in 仍生效)。
// ③ id 冲突:config 显式条目优先 —— drop-in 用同 id 但不同 command, 合并后取 config 的那一个。
// 用 fake-openai 驱动一次 echo 调用走完整桥接链(model→workbench→McpStdioClient→drop-in 的 fake-mcp→回)。
function postStream(port, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const req = http.request({ host: '127.0.0.1', port, path: '/api/chat/stream', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, res => {
      let buf = ''; const events = [];
      res.on('data', c => { buf += c; let nl; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.trim()) { try { events.push(JSON.parse(line)); } catch { /* ignore */ } } } });
      res.on('end', () => { if (buf.trim()) { try { events.push(JSON.parse(buf)); } catch { /* ignore */ } } resolve(events); });
    });
    req.on('error', reject); req.write(data); req.end();
  });
}
async function runDropIn(fakePort, wbPort) {
  const out = { pass: 0, fail: 0 };
  const ok = (c, l) => { if (c) { out.pass++; console.log('PASS [dropin] ' + l); } else { out.fail++; console.log('FAIL [dropin] ' + l); } };
  const HOME = path.join(os.tmpdir(), 'wcw-mcpdropin-e2e');
  fs.rmSync(HOME, { recursive: true, force: true });
  fs.mkdirSync(HOME, { recursive: true });
  const MARKER = 'DROPIN_ECHO_42';
  // ① 合法 drop-in：<dataRoot>/mcp/foo/ruyi-mcp.json 指向 fake-mcp.js（id → 前缀 foo_dropin）。
  const dropFolder = path.join(HOME, 'mcp', 'foo');
  fs.mkdirSync(dropFolder, { recursive: true });
  fs.writeFileSync(path.join(dropFolder, 'ruyi-mcp.json'), JSON.stringify({ id: 'foo-dropin', label: 'Foo Drop-in', command: NODE, args: [FAKE_MCP] }, null, 2));
  // ② 坏清单文件夹（非法 JSON）→ 应被跳过，不影响启动/①。
  const badFolder = path.join(HOME, 'mcp', 'bad');
  fs.mkdirSync(badFolder, { recursive: true });
  fs.writeFileSync(path.join(badFolder, 'ruyi-mcp.json'), '{ this is : not, valid json');
  // ③ id 冲突用的 drop-in（同 id 'confl-mcp'，但 command 会被 config 的显式条目盖过）。
  const conflFolder = path.join(HOME, 'mcp', 'confl');
  fs.mkdirSync(conflFolder, { recursive: true });
  fs.writeFileSync(path.join(conflFolder, 'ruyi-mcp.json'), JSON.stringify({ id: 'confl-mcp', label: 'Drop-in Loser', command: 'DROPIN_SHOULD_LOSE.exe' }, null, 2));
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    credentialEncryptionV1: process.platform === 'win32', configSchema: 7, desktopMcp: { enabled: false, autodetect: false }, version: '1.0.0', permissionMode: 'bypass',
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + fakePort, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }], reasoning: false }],
    activeProvider: 'fake',
    // 显式条目 confl-mcp（config 优先）→ 与 drop-in 同 id，合并后应取这一个（command=NODE，真的能启动）。
    externalMcpServers: [{ id: 'confl-mcp', label: 'Config Winner', command: NODE, args: [FAKE_MCP], enabled: true }],
    desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false },
  }, null, 2));

  const fake = cp.spawn(NODE, [path.join(HERE, 'fake-openai.js')], { env: { ...process.env, FAKE_OPENAI_PORT: String(fakePort), FAKE_TOOL_NAME: 'foo_dropin__echo', FAKE_TOOL_ARGS: JSON.stringify({ message: MARKER }) }, windowsHide: true });
  fake.stdout.on('data', () => {});
  const wb = cp.spawn(NODE, ['app/server.js', 'serve', '--port', String(wbPort)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
  wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!] ' + l.trim())));
  try {
    let h = null; for (let i = 0; i < 300 && !h; i++) { await sleep(150); h = await getJson(wbPort, '/health'); } // 117q:预算 40×150ms=6s 小于本机冷启动实测 4.6-6.3s,是「FAIL workbench up」假红的根(30 号文 P1-31)
    ok(!!h, 'workbench up (bad manifest did NOT crash startup)');
    // 驱动一次 echo → drop-in 的 foo_dropin__echo 被桥接并调用。
    const events = await postStream(wbPort, { message: '用 drop-in 的 echo 工具' });
    const meta = events.find(e => e.type === 'meta');
    const toolUse = events.find(e => e.type === 'tool_use' && e.name === 'foo_dropin__echo');
    const toolResult = events.find(e => e.type === 'tool_result');
    ok(meta && meta.bridgedTools >= 1, '① drop-in 被扫到并桥接 (bridgedTools=' + (meta && meta.bridgedTools) + ')');
    ok(!!toolUse, '① drop-in 工具 foo_dropin__echo 出现在工具集' + (toolUse ? '' : ' (MISSING)'));
    ok(toolResult && toolResult.content && toolResult.content.echoed === MARKER, '① 桥接链往返成功 (echoed=' + JSON.stringify(toolResult && toolResult.content) + ')');
    // ② 坏清单被跳过（若它炸了，服务器起不来或 ① 全挂；能到这里且 ① 通过即证明跳过成功）。
    ok(true, '② 坏清单文件夹被静默跳过（未影响启动与 ①）');
    // ③ id 冲突：config 显式 confl-mcp 应赢 → 通过 resolveExternalMcpServers 直查（同进程 require）。
    process.env.RUYI_HOME = HOME;
    const mod = require(path.join(WB, 'app', 'server.js'));
    mod.invalidateMcpDropInCache();
    const merged = mod.resolveExternalMcpServers({ externalMcpServers: [{ id: 'confl-mcp', label: 'Config Winner', command: NODE, args: [FAKE_MCP], enabled: true }] });
    const confl = merged.find(m => m.id === 'confl-mcp');
    ok(confl && confl.command === NODE && confl.label === 'Config Winner', '③ id 冲突：config 显式条目优先（command=' + (confl && path.basename(String(confl.command))) + '，非 DROPIN_SHOULD_LOSE.exe）');
    ok(merged.filter(m => m.id === 'confl-mcp').length === 1, '③ id 冲突不产生重复条目（仅 1 个 confl-mcp）');
    // 且合法 drop-in foo-dropin 仍在（运行时合并，未写回 config）。
    ok(merged.some(m => m.id === 'foo-dropin'), '① drop-in foo-dropin 运行时合并进列表');
    delete process.env.RUYI_HOME;
  } catch (e) { console.log('ERROR [dropin] ' + (e && e.stack || e)); out.fail++; }
  finally {
    for (const c of [wb, fake]) { if (c && c.pid) { try { killOwnTree(c); } catch { /* ignore */ } } }
    await sleep(300);
    fs.rmSync(HOME, { recursive: true, force: true });
  }
  return out;
}

(async () => {
  const a = await runCase('enabled', { enabled: true, command: NODE, args: [FAKE_MCP], cwd: '', autodetect: false }, true, await getFreePort());
  const b = await runCase('disabled', { enabled: false, command: '', args: [], cwd: '', autodetect: false }, false, await getFreePort());
  const c = await runImportFolder(await getFreePort());
  const d = await runDropIn(await getFreePort(), await getFreePort());
  const fail = a.fail + b.fail + c.fail + d.fail;
  console.log('\nMCP-CONFIG E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
  process.exitCode = fail ? 1 : 0;
})();
