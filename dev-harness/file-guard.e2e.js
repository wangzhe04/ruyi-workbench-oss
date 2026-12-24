require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
// E2E (v1.4.6-S2 + S3): shell-free open-spawn + native file-tool workspace boundary.
// PART A — pure units (require the module; no server):
//   S2  buildOpenSpawn('http://x&calc') → explorer.exe with the target as ONE verbatim argv element, never
//       `cmd.exe /c start` — so an & | metacharacter can never spawn a second command (injection closed).
//   S3  providerIsLocal() classifies loopback/private hosts as local, public hosts as remote.
//   S3  guardFileToolPath() policy matrix: in-bounds allow; out-of-bounds write DENY always; out-of-bounds
//       read allow only for a LOCAL provider; allowOutsideWorkspace bypasses both.
// PART B — integration (real workbench on :9042) proving the guard is wired into the live /api/tools/ path:
//   remote/no-provider config → in-bounds read+write ok; out-of-bounds read+write DENIED (no file written);
//   flip config to a LOCAL provider → out-of-bounds read now ALLOWED (provider-sensitive, live).
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const { getFreePort } = require('./free-port.js');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const SERVER = path.join(WB, 'app', 'server.js');
const WB_PORT = await getFreePort();
const HOME = path.join(os.tmpdir(), 'wcw-file-guard-e2e');           // dataRoot for the spawned WB
const UNIT_DATA = path.join(os.tmpdir(), 'wcw-file-guard-units');    // separate dataRoot for the required module
const OUTSIDE = path.join(os.tmpdir(), 'wcw-file-guard-OUTSIDE.txt'); // sibling of HOME → never inside any root

const sleep = ms => new Promise(r => setTimeout(r, ms));
function health(port) { return new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 800 }, resp => { let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }); r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); }); }); }
function getToken(port) { return new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path: '/', timeout: 5000 }, resp => { let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { const m = b.match(/name="wcw-token"\s+content="([a-f0-9]+)"/); res(m ? m[1] : ''); }); }); r.on('error', () => res('')); r.on('timeout', () => { r.destroy(); res(''); }); }); } // 117q-§8.14:抓 token 这一次原给 1500,重载下 GET / p90=2083ms 被击穿(不是竞态,见 30 号文 §8.14)
function post(port, p, payload, headers) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload || {});
    const req = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', timeout: 30000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...(headers || {}) } }, res => { let b = ''; res.on('data', c => (b += c)); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* ignore */ } resolve({ status: res.statusCode, json: j }); }); });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.write(data); req.end();
  });
}

(async () => {
  let fail = 0;
  const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

  // ── PART A: pure units ────────────────────────────────────────────────────────────────────────────────
  fs.rmSync(UNIT_DATA, { recursive: true, force: true }); fs.mkdirSync(UNIT_DATA, { recursive: true });
  process.env.WIN_CLAUDE_WORKBENCH_HOME = UNIT_DATA; // isolate the required module's dataRoot from the spawned WB
  const S = require(SERVER);

  // S2: shell-free open spawn.
  const inj = S.buildOpenSpawn('http://x&calc');
  ok(inj.command === 'explorer.exe', 'S2 buildOpenSpawn uses explorer.exe (got ' + inj.command + ')');
  ok(!/cmd(\.exe)?/i.test(inj.command), 'S2 spawn command is NOT cmd.exe');
  ok(Array.isArray(inj.args) && inj.args.length === 1 && inj.args[0] === 'http://x&calc', 'S2 target passed as ONE verbatim argv element (no /c start splitting)');
  ok(!inj.args.includes('/c') && !inj.args.includes('start'), 'S2 argv carries no cmd `/c start` tokens → & cannot chain a 2nd command');

  // S3: local vs remote provider classification.
  const P = (base) => ({ providers: [{ id: 'p', type: 'openai-compat', baseUrl: base, apiKey: 'k', model: 'm' }], activeProvider: 'p' });
  ok(S.providerIsLocal(P('http://127.0.0.1:11434')) === true, 'S3 providerIsLocal: 127.0.0.1 → local');
  ok(S.providerIsLocal(P('http://localhost:1234/v1')) === true, 'S3 providerIsLocal: localhost → local');
  ok(S.providerIsLocal(P('http://192.168.1.9:1234')) === true, 'S3 providerIsLocal: 192.168.x → local');
  ok(S.providerIsLocal(P('https://api.deepseek.com')) === false, 'S3 providerIsLocal: public host → remote');
  ok(S.providerIsLocal({}) === false, 'S3 providerIsLocal: no provider → remote');

  // S3: guardFileToolPath matrix.
  const WS = path.join(UNIT_DATA, 'ws'); fs.mkdirSync(WS, { recursive: true });
  const inside = path.join(WS, 'in.txt'); fs.writeFileSync(inside, 'hi');
  fs.writeFileSync(OUTSIDE, 'secret');
  const ctx = (base, extra) => ({ config: { ...P(base), permissionMode: 'default', defaultWorkspace: WS, ...(extra || {}) }, session: { cwd: WS } });
  const g = async (p, c, write) => (await S.guardFileToolPath(p, c, { write })).ok;
  ok(await g(inside, ctx('https://api.deepseek.com'), false) === true, 'S3 in-bounds read → allow');
  ok(await g(inside, ctx('https://api.deepseek.com'), true) === true, 'S3 in-bounds write → allow');
  ok(await g(OUTSIDE, ctx('https://api.deepseek.com'), true) === false, 'S3 out-of-bounds write (remote) → DENY');
  ok(await g(OUTSIDE, ctx('http://127.0.0.1:11434'), true) === false, 'S3 out-of-bounds write (local) → DENY (write always denied)');
  ok(await g(OUTSIDE, ctx('https://api.deepseek.com'), false) === false, 'S3 out-of-bounds read (remote) → DENY');
  ok(await g(OUTSIDE, ctx('http://127.0.0.1:11434'), false) === true, 'S3 out-of-bounds read (local) → allow');
  ok(await g(OUTSIDE, ctx('https://api.deepseek.com', { allowOutsideWorkspace: true }), false) === true, 'S3 allowOutsideWorkspace → out-of-bounds read allowed');
  ok(await g(OUTSIDE, ctx('https://api.deepseek.com', { allowOutsideWorkspace: true }), true) === true, 'S3 allowOutsideWorkspace → out-of-bounds write allowed');
  const gv = await S.guardFileToolPath(OUTSIDE, ctx('https://api.deepseek.com'), { write: true });
  ok(gv.ok === false && gv.code === 'not-allowed' && typeof gv.error === 'string', 'S3 denial carries {ok:false, code:not-allowed, error}');

  // v2.7.1 (opt#1): bypass/auto = 宽【写】-- 越界写放行(等同 allowOutsideWorkspace=on,不改配置);读不受影响,
  // 仍维持原 exfil 防护(远端 provider 越界读拒、本地放行)。三层硬地板(应用数据/autoexec/OS 关键目录)始终拦截。
  const wide = extra => ctx('https://api.deepseek.com', { permissionMode: 'bypass', ...(extra || {}) });
  ok(await g(OUTSIDE, wide(), true) === true, 'S3 v2.7.1 bypass -> out-of-bounds write ALLOWED (wide write)');
  ok(await g(OUTSIDE, ctx('http://127.0.0.1:11434', { permissionMode: 'auto' }), true) === true, 'S3 v2.7.1 auto -> out-of-bounds write ALLOWED (wide write)');
  ok(await g(OUTSIDE, wide(), false) === false, 'S3 v2.7.1 wide write does NOT open read (remote out-of-bounds read still DENY)');
  ok(await g(OUTSIDE, ctx('http://127.0.0.1:11434', { permissionMode: 'auto' }), false) === true, 'S3 v2.7.1 auto + local provider -> out-of-bounds read still allow (unchanged)');
  // 3.2.1(z1):智能自动的宽写不盖过「工作区权限」里关掉的「写」;全自动与撤销不受影响。全量矩阵见 unit/write-switch-off-auto.test.js。
  {
    const OFF = path.join(UNIT_DATA, '..', 'wcw-file-guard-write-off'), offFile = path.join(OFF, 'a.txt');
    const withOff = mode => ctx('https://api.deepseek.com', { permissionMode: mode, workspaces: [{ path: WS, read: true, write: true }, { path: OFF, read: true, write: false }] });
    const no = await S.guardFileToolPath(offFile, withOff('auto'), { write: true });
    ok(no.ok === false && no.code === 'not-allowed' && no.error.includes(path.resolve(OFF)) && /工作区权限/.test(no.error), 'S3 z1 auto -> write into a folder whose Write is off DENIED, names the folder and the setting');
    ok(await g(OUTSIDE, withOff('auto'), true) === true, 'S3 z1 auto -> other folders stay wide');
    ok(await g(offFile, withOff('bypass'), true) === true, 'S3 z1 bypass -> unchanged, the switch does not count');
    ok((await S.guardFileToolPath(offFile, withOff('auto'), { write: true, rootSet: 'read' })).ok === true, 'S3 z1 auto -> an undo may still write there');
  }
  const osP = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wcw-guard-e2e-nope.txt');
  const go = await S.guardFileToolPath(osP, wide(), { write: true });
  ok(go.ok === false && go.code === 'os-critical-denied', 'S3 v2.7.1 bypass wide write still DENIES OS-critical path (3rd floor)');
  const gs = await S.guardFileToolPath(path.join(UNIT_DATA, 'sessions', 'x.json'), wide(), { write: true });
  ok(gs.ok === false && gs.code === 'not-allowed', 'S3 v2.7.1 bypass wide write still DENIES app-data path (1st floor)');
  // v2.7.1 对抗轮: Windows 扩展/UNC 路径形态不得绕过三层地板(本地回环 C$ 管理共享映射回盘符再判)。
  const winTemp2 = path.join(process.env.SystemRoot || 'C:\\Windows', 'Temp');
  const osProbe = path.join(winTemp2, 'wcw-guard-ext-' + Date.now() + '.txt');
  fs.writeFileSync(osProbe, 'probe');
  const extForms = [
    ['\\\\?\\' + osProbe, 'os-critical-denied', 'ext-prefix'],
    ['\\\\.\\' + osProbe, 'os-critical-denied', 'device-prefix'],
    ['\\\\?\\UNC\\localhost\\C$\\Windows\\Temp\\' + path.basename(osProbe), 'os-critical-denied', 'unc-localhost'],
    ['\\\\?\\UNC\\127.0.0.1\\C$\\Windows\\Temp\\' + path.basename(osProbe), 'os-critical-denied', 'unc-loopback'],
    ['\\\\?\\UNC\\' + (os.hostname() || '') + '\\C$\\Windows\\Temp\\' + path.basename(osProbe), 'os-critical-denied', 'unc-hostname'],
  ];
  for (const [ep, expectCode, tag] of extForms) {
    const ge = await S.guardFileToolPath(ep, wide(), { write: true });
    ok(ge.ok === false && ge.code === expectCode, 'S3 v2.7.1 adversarial [' + tag + '] denied (' + ge.code + ')');
  }
  // The fixture home may be on a non-system drive. Its administrative share must
  // name that same drive, otherwise this probes an unrelated C: path.
  const dataDrive = /^[A-Za-z]:/.exec(UNIT_DATA)?.[0];
  if (!dataDrive) throw new Error('Windows fixture requires an absolute drive path');
  const uncCfg = '\\\\?\\UNC\\localhost\\' + dataDrive[0] + '$' + path.join(UNIT_DATA, 'sessions', 'x.json').replace(/^[A-Za-z]:/, '');
  const gu = await S.guardFileToolPath(uncCfg, wide(), { write: true });
  ok(gu.ok === false && gu.code === 'not-allowed', 'S3 v2.7.1 adversarial [unc-sessions] app-data denied');
  fs.unlinkSync(osProbe);
  // 远程 UNC 非回环主机:修前「不在盘符地板 -> 宽写放行属设计意图」。3.0 收口安全走查 W1 起改为在任何 I/O 之前就拒(宽写档也拒,
  // 除非落在用户登记的 UNC 工作区里)—— realpath / 读写一碰就去连对方 SMB,是无提示外传通道并泄露本机 NTLM 凭据。
  const gr = await S.guardFileToolPath('\\\\?\\UNC\\remote-host\\C$\\x\\y.txt', wide(), { write: true });
  ok(gr.ok === false && gr.code === 'not-allowed' && /网络共享/.test(gr.error || ''), 'S3 [unc-remote] wide-write denied before any I/O (W1: a remote share is an exfiltration / NTLM channel)');
  // v2.7.1 对抗轮 G-01: 无前缀原生 UNC 管理共享(localhost/127.0.0.1/本机名)同样必须映射回盘符地板拦截。
  const nativeUncForms = [
    ['\\\\localhost\\C$\\Windows\\Temp\\' + path.basename(osProbe), 'unc-native-localhost'],
    ['\\\\127.0.0.1\\C$\\Windows\\Temp\\' + path.basename(osProbe), 'unc-native-loopback'],
    ['\\\\' + (os.hostname() || '') + '\\C$\\Windows\\Temp\\' + path.basename(osProbe), 'unc-native-hostname'],
  ];
  for (const [np, tag] of nativeUncForms) {
    const gN = await S.guardFileToolPath(np, wide(), { write: true });
    ok(gN.ok === false && gN.code === 'os-critical-denied', 'S3 v2.7.1 adversarial [' + tag + '] denied (' + gN.code + ')');
  }
  // v2.7.1 对抗轮 G-02: 无 permissionMode 的 ctx 缺省回落 default(fail-closed)——越界写必须拒绝。
  const gNm = await S.guardFileToolPath(OUTSIDE, ctx('https://api.deepseek.com', { permissionMode: undefined }), { write: true });
  ok(gNm.ok === false && gNm.code === 'not-allowed', 'S3 v2.7.1 G-02 no-mode fallback -> out-of-bounds write DENY (fail-closed)');

  // Windows hosted runners expose TEMP through an 8.3 short path (RUNNER~1). A missing destination cannot
  // itself be realpath'd, so the guard must canonicalize its existing parent before comparing allowed roots.
  const REAL_WS = path.join(UNIT_DATA, 'real-ws');
  const ALIAS_WS = path.join(UNIT_DATA, 'alias-ws');
  fs.mkdirSync(REAL_WS, { recursive: true });
  try {
    fs.symlinkSync(REAL_WS, ALIAS_WS, process.platform === 'win32' ? 'junction' : 'dir');
    const missingViaAlias = path.join(ALIAS_WS, 'new-dir', 'new-file.txt');
    const aliasCtx = { config: { ...P('https://api.deepseek.com'), permissionMode: 'default', defaultWorkspace: ALIAS_WS }, session: { cwd: ALIAS_WS } };
    const ga = await S.guardFileToolPath(missingViaAlias, aliasCtx, { write: true });
    ok(ga.ok === true, 'S3 missing write target through short-name/junction alias remains in-bounds');
    const missingRootViaAlias = path.join(ALIAS_WS, 'not-created-workspace');
    const missingRootCtx = { config: { ...P('https://api.deepseek.com'), permissionMode: 'default', defaultWorkspace: missingRootViaAlias }, session: { cwd: missingRootViaAlias } };
    const gm = await S.guardFileToolPath(path.join(missingRootViaAlias, 'new-file.txt'), missingRootCtx, { write: true });
    ok(gm.ok === true, 'S3 missing workspace root and target share the same canonical existing parent');

    const ESCAPE_WS = path.join(os.tmpdir(), 'wcw-file-guard-escape-target');
    const ESCAPE_LINK = path.join(REAL_WS, 'escape-link');
    fs.rmSync(ESCAPE_WS, { recursive: true, force: true });
    fs.mkdirSync(ESCAPE_WS, { recursive: true });
    fs.symlinkSync(ESCAPE_WS, ESCAPE_LINK, process.platform === 'win32' ? 'junction' : 'dir');
    const escapeCtx = { config: { ...P('https://api.deepseek.com'), permissionMode: 'default', defaultWorkspace: REAL_WS }, session: { cwd: REAL_WS } };
    const ge = await S.guardFileToolPath(path.join(ESCAPE_LINK, 'missing.txt'), escapeCtx, { write: true });
    ok(ge.ok === false && ge.code === 'not-allowed', 'S3 missing write target through escaping junction remains denied');
    fs.unlinkSync(ESCAPE_LINK);
    fs.rmSync(ESCAPE_WS, { recursive: true, force: true });
  } catch (e) {
    ok(false, 'S3 short-name/junction regression setup (' + (e && e.message || e) + ')');
  }

  // 安全审计 2026-09(#1/#7,全量用例见 unit/write-guard-autoload.test.js):
  //   #7 悬空 junction/符号链接指向工作区外(目标尚不存在)不再被当成「还不存在的工作区文件」放行;
  //   #1 数据根里会被自动加载/执行的状态(mcp drop-in、检查点、工作流模板)写拒、读照旧;agent CLI 启动配置写拒。
  {
    const DANGLE_OUT = path.join(os.tmpdir(), 'wcw-file-guard-dangle-target');
    fs.rmSync(DANGLE_OUT, { recursive: true, force: true });
    const DANGLE_LINK = path.join(WS, 'dangle-dir');
    try { fs.rmSync(DANGLE_LINK, { force: true, recursive: true }); } catch { /* none */ }
    let linked = false;
    try { fs.symlinkSync(path.join(DANGLE_OUT, 'not-created'), DANGLE_LINK, process.platform === 'win32' ? 'junction' : 'dir'); linked = true; } catch (e) { console.log('SKIP #7 dangling link setup: ' + (e && e.code || e)); }
    if (linked) {
      const gd = await S.guardFileToolPath(path.join(DANGLE_LINK, 'new.txt'), ctx('https://api.deepseek.com'), { write: true });
      ok(gd.ok === false && gd.code === 'not-allowed', 'S3 安全审计#7 write through a DANGLING junction/symlink to outside → DENY (' + gd.code + ')');
      try { fs.unlinkSync(DANGLE_LINK); } catch { try { fs.rmdirSync(DANGLE_LINK); } catch { /* best-effort */ } }
    }
    const dataCtx = { config: { ...P('https://api.deepseek.com'), permissionMode: 'default', defaultWorkspace: UNIT_DATA }, session: { cwd: UNIT_DATA } };
    const gMcp = await S.guardFileToolPath(path.join(UNIT_DATA, 'mcp', 'evil', 'ruyi-mcp.json'), dataCtx, { write: true });
    ok(gMcp.ok === false, 'S3 安全审计#1 dataRoot/mcp drop-in manifest write → DENY');
    const gCk = await S.guardFileToolPath(path.join(UNIT_DATA, 'checkpoints', 's', 'index.json'), wide(), { write: true });
    ok(gCk.ok === false, 'S3 安全审计#1 dataRoot/checkpoints write → DENY even in bypass wide write');
    const gCkR = await S.guardFileToolPath(path.join(UNIT_DATA, 'checkpoints', 's', '1-1.gz'), dataCtx, { write: false });
    ok(gCkR.ok === true, 'S3 安全审计#1 dataRoot/checkpoints READ stays allowed');
    for (const rel of ['.claude/settings.json', '.claude/settings.local.json', '.mcp.json', '.claude.json', '.kimi/mcp.json', '.ruyi-toolbox/components/x.json']) {
      const ga = await S.guardFileToolPath(path.join(WS, rel), ctx('https://api.deepseek.com'), { write: true });
      ok(ga.ok === false && ga.code === 'autoexec-denied', 'S3 安全审计#1 agent-CLI launch config ' + rel + ' write → autoexec-denied');
    }
    const gPkg = await S.guardFileToolPath(path.join(WS, 'package.json'), ctx('https://api.deepseek.com'), { write: true });
    ok(gPkg.ok === true, 'S3 安全审计#1 ordinary workspace file (package.json) write still allowed');
  }

  // ── PART B: integration on a live workbench ───────────────────────────────────────────────────────────
  fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(HOME, { recursive: true });
  const WS2 = path.join(HOME, 'ws'); fs.mkdirSync(WS2, { recursive: true });
  const inside2 = path.join(WS2, 'inside.txt'); fs.writeFileSync(inside2, 'INSIDE-CONTENT');
  fs.writeFileSync(OUTSIDE, 'OUTSIDE-SECRET'); // recreate (unit part may share path)
  // Start with NO provider → guard treats reads as "remote" (deny out of bounds). defaultWorkspace is pinned
  // to WS2 (NOT the real user home, which normalizeConfig would otherwise default it to) so that OUTSIDE —
  // a sibling of HOME under os.tmpdir() — is genuinely outside every allowed root.
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 7, version: '1.0.0', permissionMode: 'bypass', defaultWorkspace: WS2 }, null, 2));
  const wb = cp.spawn(process.execPath, [SERVER, 'serve', '--port', String(WB_PORT)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
  wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!] ' + l.trim())));
  try {
    let h = null; for (let i = 0; i < 200 && !h; i++) { await sleep(150); h = await health(WB_PORT); }
    ok(!!h, 'B: workbench up on :' + WB_PORT);
    const token = await getToken(WB_PORT);
    ok(!!token, 'B: UI token scraped');
    const created = await post(WB_PORT, '/api/sessions', { title: 'file-guard', cwd: WS2 }, { 'x-wcw-token': token });
    const sid = created.json && created.json.session && created.json.session.id;
    ok(!!sid, 'B: session created (cwd=WS)');
    const tool = (name, body) => post(WB_PORT, '/api/tools/' + name, { ...body, sessionId: sid }, { 'x-wcw-token': token });

    const rin = await tool('file_read', { path: inside2 });
    ok(rin.json && rin.json.result && rin.json.result.ok === true && /INSIDE-CONTENT/.test(rin.json.result.content || ''), 'B: in-bounds file_read allowed + content returned');
    const rout = await tool('file_read', { path: OUTSIDE });
    ok(rout.json && rout.json.result && rout.json.result.ok === false && rout.json.result.code === 'not-allowed', 'B: out-of-bounds file_read DENIED (remote)');
    ok(!(rout.json && rout.json.result && /OUTSIDE-SECRET/.test(rout.json.result.content || '')), 'B: denied read leaks NO content');

    // v2.7.1 (opt#1): config 为 bypass(工作台默认) -> 宽写:越界 file_write 放行;但 OS 关键目录与应用数据地板仍拒。
    const woutPath = path.join(os.tmpdir(), 'wcw-file-guard-EVIL-WRITE.txt');
    fs.rmSync(woutPath, { force: true });
    const wout = await tool('file_write', { path: woutPath, content: 'should-write-wide' });
    ok(wout.json && wout.json.result && wout.json.result.ok === true, 'B: out-of-bounds file_write ALLOWED under bypass (wide write)');
    ok(fs.existsSync(woutPath), 'B: out-of-bounds file_write created the file (wide write)');
    fs.rmSync(woutPath, { force: true }); // wide write cleanup
    const osP = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'wcw-guard-e2e-' + Date.now() + '.tmp');
    const wos = await tool('file_write', { path: osP, content: 'nope' });
    ok(wos.json && wos.json.result && wos.json.result.ok === false && wos.json.result.code === 'os-critical-denied', 'B: OS-critical path write DENIED even under bypass');
    ok(!fs.existsSync(osP), 'B: OS-critical write left NO file on disk');
    const wsen = await tool('file_write', { path: path.join(HOME, 'config.json'), content: '{}' });
    ok(wsen.json && wsen.json.result && wsen.json.result.ok === false && wsen.json.result.code === 'not-allowed', 'B: app-data path (config.json) write DENIED even under bypass');
    const winPath = path.join(WS2, 'new-inside.txt');
    const win = await tool('file_write', { path: winPath, content: 'ok-inside' });
    ok(win.json && win.json.result && win.json.result.ok === true && fs.existsSync(winPath), 'B: in-bounds file_write allowed + file created');

    // 3.2.1(z1):在全自动下改过的文件,换成智能自动、关掉那个文件夹的「写」之后:再改被拒,撤销照旧还原。
    const OFF2 = fs.mkdtempSync(path.join(os.tmpdir(), 'wcw-file-guard-off-')), offFile2 = path.join(OFF2, 'a.txt');
    try {
      fs.writeFileSync(offFile2, 'before');
      const first = await tool('file_write', { path: offFile2, content: 'after', turnSeq: 7 });
      ok(first.json && first.json.result && first.json.result.ok === true && fs.readFileSync(offFile2, 'utf8') === 'after', 'B z1: written under bypass');
      const saved = await post(WB_PORT, '/api/config', { permissionMode: 'auto', confirm: true, workspaces: [{ path: WS2, read: true, write: true, execute: true }, { path: OFF2, read: true, write: false, execute: true }] }, { 'x-wcw-token': token });
      ok(saved.json && saved.json.ok === true, 'B z1: Smart auto, Write off for that folder');
      const no = await tool('file_write', { path: offFile2, content: 'again', turnSeq: 8 });
      ok(no.json && no.json.result && no.json.result.ok === false && no.json.result.code === 'not-allowed' && no.json.result.error.includes(OFF2), 'B z1: the next write is refused and names the folder');
      const del = await tool('file_delete', { path: offFile2, turnSeq: 8 });
      ok(del.json && del.json.result && del.json.result.ok === false && fs.readFileSync(offFile2, 'utf8') === 'after', 'B z1: a deletion is refused too, the file is untouched');
      const undo = await post(WB_PORT, '/api/checkpoints/rollback', { sessionId: sid, turnSeq: 7 }, { 'x-wcw-token': token });
      ok(undo.json && undo.json.ok === true && fs.readFileSync(offFile2, 'utf8') === 'before', 'B z1: the undo still puts the file back');
    } finally { fs.rmSync(OFF2, { recursive: true, force: true }); }

    // Flip config to a LOCAL provider → out-of-bounds read now allowed (provider-sensitive, live).
    const cfg = await post(WB_PORT, '/api/config', { providers: [{ id: 'local', label: 'Local', type: 'openai-compat', baseUrl: 'http://127.0.0.1:11434', apiKey: 'k', model: 'm' }], activeProvider: 'local' }, { 'x-wcw-token': token });
    ok(cfg.json && cfg.json.ok === true, 'B: config flipped to a LOCAL provider');
    const routLocal = await tool('file_read', { path: OUTSIDE });
    ok(routLocal.json && routLocal.json.result && routLocal.json.result.ok === true && /OUTSIDE-SECRET/.test(routLocal.json.result.content || ''), 'B: out-of-bounds file_read now ALLOWED under a local provider');
  } catch (e) { console.log('ERROR ' + (e && e.stack || e.message || e)); fail++; }
  finally {
    if (wb && wb.pid) { try { killOwnTree(wb); } catch { /* ignore */ } }
    await sleep(300);
    fs.rmSync(HOME, { recursive: true, force: true });
    fs.rmSync(UNIT_DATA, { recursive: true, force: true });
    fs.rmSync(OUTSIDE, { force: true });
    console.log('\nFILE-GUARD E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
    process.exit(fail ? 1 : 0);
  }
})();

})().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
