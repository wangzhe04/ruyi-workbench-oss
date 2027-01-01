'use strict';
/*
 * release-dryrun.js (第49波49e, E4) — 打包验证干跑:不上传、不发布,机械验证发行链路可用。
 *
 *  ① 产物新鲜度(build.js --check,陈旧即拒)
 *  ② build-overlay 全装配(payload 逐文件存在 + update-manifest.json 生成)
 *  ③ manifest 完整性抽查:随机 5 个 payload 文件重算 sha256 与 manifest 对账
 *  ④ --pkg:pkg 打包冒烟(npm run build:exe → Ruyi.exe serve --port <free> → /health 200 → kill)
 *     本地默认跳过(pkg 需 npm ci 且耗时);CI release-dryrun job 传 --pkg。
 *
 *  --gemma2-profile <目录>:离线包需要的 EmbeddingGemma profile(ruyi-workbench/tools/fetch-gemma2-profile.cjs 生成);
 *     不传则由打包器决定,没有 profile 时 A1 失败,不会跳过。
 *
 * Run: node dev-harness/release-dryrun.js [--pkg] [--gemma2-profile <目录>]
 */
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), fs = require('fs'), path = require('path'), http = require('http'), crypto = require('crypto'), os = require('os');
const { getFreePort } = require('./free-port.js');
const { releaseEnvironment, packageAndCheck } = require('./lib/release-checks');
const { packagingEnvironment } = require('../ruyi-workbench/tools/fetch-gemma2-profile.cjs');
const { RELEASE_DOCUMENTS } = require('./lib/release-documents');

const ROOT = path.resolve(__dirname, '..');
const WB = path.join(ROOT, 'ruyi-workbench');
const VERSION = '0.0.0-dryrun';
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-release-dryrun-'));
const releaseEnv = releaseEnvironment(path.join(scratch, 'home'), path.join(scratch, 'data'));
releaseEnv.PKG_CACHE_PATH = process.env.PKG_CACHE_PATH || path.join(os.homedir(), '.pkg-cache');
const accIndex = process.argv.indexOf('--acc-offline-source');
if (accIndex >= 0 && (!process.argv[accIndex + 1] || process.argv[accIndex + 1].startsWith('--'))) throw new Error('--acc-offline-source requires a path');
const gemmaIndex = process.argv.indexOf('--gemma2-profile');
if (gemmaIndex >= 0 && (!process.argv[gemmaIndex + 1] || process.argv[gemmaIndex + 1].startsWith('--'))) throw new Error('--gemma2-profile requires a path');
const gemmaProfile = gemmaIndex >= 0 ? path.resolve(process.argv[gemmaIndex + 1]) : '';
const gemmaArgs = gemmaProfile ? ['-Gemma2Profile', gemmaProfile] : [];
const packageEnv = gemmaProfile ? packagingEnvironment(releaseEnv, gemmaProfile) : releaseEnv;
let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };
const run = (cmd, args, cwd, opts = {}) => cp.execFileSync(cmd, args, { cwd, env: opts.env || releaseEnv, windowsHide: true, stdio: opts.quiet ? 'pipe' : 'inherit', timeout: opts.timeout || 300000 });
const listArchive = zip => run('tar.exe', ['-tf', zip], WB, { quiet: true }).toString('utf8');
const cleanupStage = (dir, label) => {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 500 }); }
  catch (e) { console.log('WARN ' + label + ' 临时目录清理延后（不影响已完成的发行校验）: ' + (e.code || e.message || e)); }
};
// Windows 上 npm 是 npm.cmd,execFile 不带 shell 找不到(ENOENT)/拒执行(EINVAL, Node 批处理防护)
// —— 与 batchSafeSpawn 同教训:经 cmd.exe /c 调。POSIX 直调 npm 带分词参数。
const NPM_RUN = process.platform === 'win32'
  ? { cmd: 'cmd.exe', args: ['/d', '/s', '/c', 'npm run build:exe'] }
  : { cmd: 'npm', args: ['run', 'build:exe'] };

(async () => {
  try {
    const semantic = require('./lib/semantic-release-gates.cjs').check(ROOT);
    ok(true, semantic.applicable ? '3.1 semantic release gates and evidence bindings' : '3.1 semantic gates remain pending for the current pre-3.1 version');
  } catch (e) { ok(false, e.message); }
  // ① 产物新鲜度
  try { run(process.execPath, [path.join(WB, 'app', 'build.js'), '--check'], WB, { quiet: true }); ok(true, '① 产物新鲜度(build.js --check)'); }
  catch (e) { ok(false, '① 产物新鲜度 —— 陈旧产物: ' + ((e.stdout || e.message) + '').slice(0, 200)); }

  // EC-A A3: 版本三角(package.json == 00-boot.js VERSION == facts.workbenchVersion == 产物)
  try {
    const pkgV = JSON.parse(fs.readFileSync(path.join(WB, 'package.json'), 'utf8'));
    const lock = JSON.parse(fs.readFileSync(path.join(WB, 'package-lock.json'), 'utf8'));
    ok(lock.version === pkgV.version && lock.packages[''].version === pkgV.version, 'A3 package-lock.json 两处版本与 package.json 一致');
    const boot = fs.readFileSync(path.join(WB, 'app', 'src', '00-boot.js'), 'utf8');
    const bootV = (boot.match(/const VERSION = '([^']+)'/) || [])[1];
    const facts = JSON.parse(fs.readFileSync(path.join(ROOT, 'facts.json'), 'utf8'));
    const built = fs.readFileSync(path.join(WB, 'app', 'server.js'), 'utf8');
    ok(pkgV.version === bootV, 'A3 版本三角: package.json(' + pkgV.version + ') == 00-boot.js(' + bootV + ')');
    ok(facts.workbenchVersion === pkgV.version, 'A3 facts.workbenchVersion(' + facts.workbenchVersion + ') == package.json(' + pkgV.version + ')');
    const builtV = (built.match(/const VERSION = '([^']+)'/) || [])[1]; ok(builtV === pkgV.version, 'A3 产物 server.js 版本一致(package=' + pkgV.version + ', 产物=' + builtV + ')');
  } catch (e) { ok(false, 'A3 版本三角: ' + (e.message || e)); }
  // ①.5 桌面壳编译(Windows): build-overlay 的 payload 含 RuyiDesktop.exe / WebView2Loader.dll,
  // 二者在仓库根(被 .gitignore,不入库);exe 由 desktop/RuyiDesktop.cs 经系统 csc.exe(.NET Framework 4.x,
  // Windows runner 自带,零 npm 依赖)编译,dll 从 desktop/ 拷出。CI 干净 checkout 里没有根目录二进制,
  // 必须先编译再装配,否则 build-overlay 报 MISSING payload。非 Windows 跳过(无 csc,overlay 该步也不适用)。
  if (process.platform === 'win32') {
    try {
      run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(WB, 'desktop', 'build-desktop.ps1')], WB, { quiet: true, timeout: 120000 });
      ok(fs.existsSync(path.join(WB, 'RuyiDesktop.exe')) && fs.existsSync(path.join(WB, 'WebView2Loader.dll')),
        '①.5 桌面壳编译(RuyiDesktop.exe + WebView2Loader.dll)');
    } catch (e) { ok(false, '①.5 桌面壳编译失败: ' + ((e.stdout || '') + (e.stderr || '') || e.message).slice(0, 300)); }
  } else {
    console.log('SKIP ①.5 桌面壳编译(非 Windows;无 csc,overlay 装配不适用)');
  }
  // ② build-overlay 全装配
  try {
    run(process.execPath, [path.join(WB, 'tools', 'build-overlay.js'), VERSION], WB, { quiet: true });
    ok(true, '② build-overlay 装配成功');
  } catch (e) { ok(false, '② build-overlay 失败: ' + ((e.stdout || '') + (e.stderr || '') || e.message).slice(0, 300)); }

  const payload = path.join(WB, 'dist', 'overlay', 'payload');
  const manifestPath = path.join(payload, 'update-manifest.json');
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch { /* handled below */ }
  ok(!!manifest && typeof manifest === 'object', '③ update-manifest.json 生成且可解析');
  if (manifest) {
    const entries = Array.isArray(manifest.files) ? manifest.files : [];
    ok(entries.length > 30 && entries.every(e => e && typeof e.path === 'string' && e.path.length > 0 && typeof e.sha256 === 'string' && e.sha256.length === 64),
      '③ manifest 覆盖 ' + entries.length + ' 个 payload 文件(>30, 逐条 {path, sha256})');
    // EC-A A2: 全量 sha256 对账(36 文件,毫秒级,不再抽样)
    let mismatch = 0, missing = 0;
    for (const e of entries) {
      const full = path.join(payload, e.path);
      if (!fs.existsSync(full)) { missing++; continue; }
      const actual = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
      if (e.sha256 !== actual) mismatch++;
    }
    ok(mismatch === 0 && missing === 0, 'A2 manifest 全量 sha256 对账(' + entries.length + ' 个, mismatch=' + mismatch + ', missing=' + missing + ')');
    // EC-A A4: minHostVersion 字段存在且为合法版本号(运行时兼容预检属 EC-B)
    const mhv = manifest.minHostVersion;
    ok(typeof mhv === 'string' && /^\d+\.\d+\.\d+/.test(mhv), 'A4 update-manifest.minHostVersion 存在且合法(' + mhv + ')');
  }

  // ④ pkg 冒烟(可选)
  if (process.argv.includes('--pkg')) {
    let child;
    try {
      run(NPM_RUN.cmd, NPM_RUN.args, WB, { timeout: 600000 });
      const exe = path.join(WB, 'dist', 'Ruyi.exe');
      ok(fs.existsSync(exe) && fs.statSync(exe).size > 10 * 1024 * 1024, '④ pkg 打包出 Ruyi.exe(>10MB)');
      const port = await getFreePort();
      const data = releaseEnv.RUYI_HOME;
      fs.mkdirSync(data, { recursive: true });
      fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, schedulerEnabledV1: false }));
      child = cp.spawn(exe, ['serve', '--port', String(port)], { cwd: WB, env: releaseEnv, windowsHide: true, stdio: 'ignore' });
      let startError; child.on('error', error => { startError = error; });
      let healthy = false;
      const expectedVersion = JSON.parse(fs.readFileSync(path.join(WB, 'package.json'), 'utf8')).version;
      for (let i = 0; i < 60 && !healthy && !startError && child.exitCode === null; i++) {
        healthy = await new Promise(resolve => {
          const r = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 2000 }, res => {
            let text = ''; res.on('data', chunk => { text += chunk; }); res.on('end', () => {
              try { const health = JSON.parse(text), rt = JSON.parse(fs.readFileSync(path.join(data, 'runtime.json'), 'utf8'));
                resolve(res.statusCode === 200 && health.ok === true && health.version === expectedVersion && rt.pid === child.pid && rt.port === port && health.overlayId === rt.overlayId);
              } catch { resolve(false); }
            });
          });
          r.on('error', () => resolve(false)); r.on('timeout', () => { r.destroy(); resolve(false); });
        });
        if (!healthy) await new Promise(r => setTimeout(r, 500));
      }
      ok(healthy, '④ Ruyi.exe serve 冒烟(/health 200)');
    } catch (e) { ok(false, '④ pkg 冒烟失败: ' + ((e.message || '') + '').slice(0, 300)); }
    finally {
      if (child && child.pid && child.exitCode === null && child.signalCode === null) {
        const exited = new Promise(resolve => child.once('exit', resolve));
        killOwnTree(child); await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 5000))]);
        ok(child.exitCode !== null || child.signalCode !== null, '④ pkg 冒烟进程已退出');
      }
    }
  } else {
    console.log('SKIP ④ pkg 冒烟(传 --pkg 启用;CI release-dryrun job 会跑)');
  }

  // A1: a nonzero packager or missing/unreadable ZIP is a failure even if stage files exist.
  try {
    const stageDir = path.join(WB, 'dist', 'Ruyi-slim-dryrun');
    cleanupStage(stageDir, 'Slim');
    const keyFiles = ['app/server.js', 'app/public/app.js', 'package.json', 'Start-Workbench.cmd', 'Convert-Encrypted-Data.cmd', 'converter/convert.cjs', 'converter/lib/formats.cjs', 'docs', ...RELEASE_DOCUMENTS];
    packageAndCheck({ stage: stageDir, zip: stageDir + '.zip', keys: keyFiles, listArchive,
      invoke: () => run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(WB, 'tools', 'package-offline.ps1'), '-SkipExeBuild', '-Variant', 'slim-dryrun', ...gemmaArgs], WB, { quiet: true, timeout: 600000, env: packageEnv }) });
    ok(true, 'A1 Slim 构包成功且实际 ZIP 清单可读取');
    cleanupStage(stageDir, 'Slim');
  } catch (e) { ok(false, 'A1 Slim 离线包清单检查失败: ' + (e.message || e)); }
  // EC-A A1 Full: 若 ACC 离线运行时已 hydrate(build_offline 存在)则跑 Full 包校验;否则 SKIP(未配置,不算 pass)
  try {
    const accOffline = accIndex >= 0 ? path.resolve(process.argv[accIndex + 1]) : path.join(ROOT, 'mcp', 'ai-computer-control', 'build_offline');
    if (!fs.existsSync(accOffline)) {
      if (accIndex >= 0 || process.argv.includes('--require-full')) throw new Error('Full ACC offline source missing');
      console.log('  A1 Full: SKIP (build_offline 未 hydrate;跑 package-offline.ps1 -BuildAccOffline 联网生成后再验;不算 pass)');
    } else {
      const fullStage = path.join(WB, 'dist', 'Ruyi-full-dryrun');
      cleanupStage(fullStage, 'Full');
      const fullKeys = ['app/server.js', 'app/public/app.js', 'package.json', 'Start-Workbench.cmd', 'Convert-Encrypted-Data.cmd', 'converter/convert.cjs', 'converter/lib/formats.cjs', 'runtime/node/node.exe',
        'mcp/ai-computer-control/install.py', 'mcp/ai-computer-control/offline-manifest.json', 'mcp/ai-computer-control/python_embed/python.exe', ...RELEASE_DOCUMENTS];
      packageAndCheck({ stage: fullStage, zip: fullStage + '.zip', keys: fullKeys, listArchive,
        invoke: () => run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(WB, 'tools', 'package-offline.ps1'), '-SkipExeBuild', '-IncludeAcc', '-AccOfflineSource', accOffline, '-Variant', 'full-dryrun', ...gemmaArgs], WB, { quiet: true, timeout: 600000, env: packageEnv }) });
      ok(true, 'A1 Full 构包成功且实际 ZIP 清单可读取');
      cleanupStage(fullStage, 'Full');
    }
  } catch (e) { ok(false, 'A1 Full 离线包清单检查失败: ' + (e.message || e)); }
  // EC-A A5: live probe 四态报告(配置探针,不实际调用 API;skip 不算 pass)
  try {
    const skipBlock = fs.readFileSync(path.join(__dirname, 'run-all.js'), 'utf8');
    const skipMatch = (skipBlock.match(/const SKIP = new Set\(\[([\s\S]*?)\]\)/) || [])[1] || '';
    const probes = (skipMatch.match(/'[^']+\.e2e\.js'/g) || []).map(x => x.slice(1, -1));
    const home = require('./lib/real-data-root.js').realDataRoot(process.env.USERPROFILE || process.env.HOME);
    let cfg = null; try { cfg = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')); } catch {}
    const claudeOnPath = (() => { try { cp.execFileSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { stdio: 'pipe', timeout: 5000 }); return true; } catch { return false; } })();
    const accVenv = fs.existsSync(path.join(ROOT, 'mcp', 'ai-computer-control', '.venv', 'Scripts', 'python.exe'));
    const providerKeyed = !!(cfg && Array.isArray(cfg.providers) && cfg.providers.find(pr => pr && pr.apiKey));
    const dsKey = !!process.env.DEEPSEEK_API_KEY || !!(cfg && Array.isArray(cfg.providers) && cfg.providers.find(pr => pr && pr.apiKey && pr.baseUrl && /deepseek/i.test(pr.baseUrl)));
    function statusOf(name) {
      if (name === 'deepseek-live.e2e.js' || name === 'deepseek-tools.e2e.js') return dsKey ? 'CONFIGURED' : 'UNCONFIGURED';
      if (name === 'desktop-bridge-live.e2e.js') return accVenv ? 'CONFIGURED' : 'UNCONFIGURED';
      if (['claude-binary-live.e2e.js', 'claude-compact-probe-live.e2e.js', 'claude-read-only-live.e2e.js', 'claude-put-in-live.e2e.js'].includes(name)) return claudeOnPath ? 'CONFIGURED' : 'UNCONFIGURED';
      if (name === 'compact-quality-live.e2e.js') return providerKeyed ? 'CONFIGURED' : 'UNCONFIGURED';
      return 'UNKNOWN';
    }
    console.log('  A5 live probe 状态(仅配置探针;实际调用由各 live 脚本显式执行):');
    let configured = 0;
    for (const name of probes) { const st = statusOf(name); if (st === 'CONFIGURED') configured++; console.log('    ' + name + ': ' + st); }
    ok(probes.length > 0, 'A5 live probe 独立列出 ' + probes.length + ' 件(' + configured + ' CONFIGURED;其余按上方各件状态;skip 不算 pass)');
  } catch (e) { ok(false, 'A5 live probe 报告失败: ' + (e.message || e)); }
  console.log('\nRELEASE-DRYRUN: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
  console.log('ARTIFACTS ' + scratch);
  if (!fail) cleanupStage(scratch, 'dryrun isolated home');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('ERROR ' + (e && e.stack || e)); process.exit(1); });
