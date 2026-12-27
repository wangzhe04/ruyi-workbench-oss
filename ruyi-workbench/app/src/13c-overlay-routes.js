// 第53波 EC-B 安全更新中心(53b):overlay 离线更新 API 编排层。
//
// 不复制第二套更新实现 -- 只编排 tools/Manage-Overlay.ps1 这一份受测核心(precheck/apply/rollback/verify/audit)。
// 路由(全 token 级,同 checkpoints/rollback 破坏性档):
//   POST /api/overlay/precheck  { zipPath }                  解压 + precheck(写入前全检),返回预览与 zip 的 SHA-256(zipSha256)
//   POST /api/overlay/apply      { zipPath, zipSha256, force? }          解压 + apply(PS1 内联 precheck 后才写入)
//   GET  /api/overlay/status                                  当前版本/备份/审计尾(直接读文件,无需 PS1)
//   POST /api/overlay/rollback                                回滚到最近备份
//
// 安全纪律:
//   - zipPath 必须绝对路径 + .zip 后缀 + 存在;解压到 dataRoot/overlay-tool/extract-<rand>/(工作区内)
//   - 解压用 PowerShell Expand-Archive(零依赖;PS5.1+ 自身有 zip-slip 防护),precheck 再校验 manifest 条目路径
//   - 只起程序自带的 tools/Manage-Overlay.ps1(发布件与源码树同一个相对位置);zip 里那份是给命令行用的,这里不读也不起。
//     更新包没有签名,所以预检把 zip 的 SHA-256 一并给出,由用户与官方下载页的值比对
//   - 不在前端拼写启动命令;logEvent 审计每个动作
// 共享作用域拼接(同 13b):readJsonBody/send/json/tokenOk/logEvent/externalRoot/dataRoot/fs/fsp/path/crypto/cp 均在 bundle 作用域。

const OVERLAY_TOOL_DIR = () => path.join(dataRoot(), 'overlay-tool');
const OVERLAY_PS1 = () => path.join(externalRoot(), 'tools', 'Manage-Overlay.ps1');
const OVERLAY_PS1_TIMEOUT = 300000; // 5min(apply 含 backup+copy+verify;run_command 类对齐桥 650s 但 overlay 更可控)

function overlayRestricted() {
  return apiFailure('overlay.restricted', {}, '这台电脑限制了更新操作，请改用完整安装包。 / This computer restricts updates. Please use the full installation package.', 409);
}
// 程序自带的更新脚本不在时给出拒绝应答,在就给 null。没有它就什么都不做,也不解压。
function overlayToolMissing() {
  return fs.existsSync(OVERLAY_PS1()) ? null : apiFailure('overlay.tool_missing', {},
    '如意的程序文件夹里缺少 tools\\Manage-Overlay.ps1,不能预检、应用或回滚更新。请重新解压完整安装包。 / tools\\Manage-Overlay.ps1 is missing in the program folder of Ruyi, so updates cannot be checked, applied or rolled back. Please unpack the full package again.', 409);
}

async function overlayZipSha256(zipPath) {
  const digest = crypto.createHash('sha256');
  for await (const part of fs.createReadStream(zipPath)) digest.update(part);
  return digest.digest('hex');
}

// 预检与应用都只解压本次核对过的副本。
async function stageOverlayZip(zipPath, extractDir, approved) {
  try {
    await fsp.mkdir(extractDir, { recursive: true });
    const staged = path.join(extractDir, 'package.zip');
    await fsp.copyFile(zipPath, staged);
    const zipSha256 = await overlayZipSha256(staged);
    if (approved !== undefined && approved !== zipSha256) return { changed: true };
    const unpacked = path.join(extractDir, 'unpacked');
    return { ...await extractOverlayZip(staged, unpacked), zipSha256, unpacked };
  } catch (e) { return { ok: false, error: e.message }; }
}

// 解压 zip 到 destDir(PowerShell Expand-Archive,零依赖)。返回 {ok, error?}。
async function extractOverlayZip(zipPath, destDir) {
  try {
    await fsp.mkdir(destDir, { recursive: true });
    // 单引号转义(PS 单引号字符串内 '' 表示一个 ');-Force 覆盖。
    const qs = s => String(s).replace(/'/g, "''");
    // Node 从 PowerShell 7 启动时会把新版 Archive 模块带给 Windows PowerShell 5.1。
    // 后者缺少该模块调用的 .NET 重载。仅在解压子进程中使用宿主自带的模块。
    const ps = "$restricted = $ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage'; $env:PSModulePath = Join-Path $PSHOME 'Modules'; $ProgressPreference = 'SilentlyContinue'; " +
      "try { Expand-Archive -LiteralPath '" + qs(zipPath) + "' -DestinationPath '" + qs(destDir) + "' -Force -ErrorAction Stop; 'OK' } catch { if ($restricted) { 'ERR:overlay.restricted' } else { 'ERR:' + $_.Exception.Message } }";
    // 128f-⑬:execFileSync → 异步 execFile。修前解压一个覆盖包(最长 120 s)期间整个服务不答话 —— 更新中心自己的进度、
    // 其它面的请求与推送全部排队(同文件下方 runOverlayPs1 早就因为同一个理由改成了异步,见对抗审查 F4)。
    // -EncodedCommand(UTF-16LE Base64)而不是 -Command:无控制台起的 powershell.exe 解析 -Command 里的中文会在输入阶段
    // 就坏掉(04-desktop-shell runPowerShell 头注的实测),覆盖包放在中文路径下就解不出来。输出按行判 UTF-8 / GBK。
    const out = await new Promise((resolve, reject) => {
      cp.execFile(programToStart('powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { encoding: 'buffer', timeout: 120000, maxBuffer: 16 * 1024 * 1024, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(decodeConsoleText(stdout))));
    });
    const trimmed = String(out || '').trim();
    if (trimmed.startsWith('ERR:')) return { ok: false, error: trimmed.slice(4) };
    return { ok: true };
  } catch (e) { return { ok: false, error: e && e.killed ? 'timed out after 120 seconds' : String(e && e.message || e) }; }   // 超时那句是整条命令行,不给人看
}

// 在解压目录里找 overlay 根(含 payload/update-manifest.json)。深度 ≤2(根或一层子目录)。
async function findOverlayRoot(extractedDir) {
  const candidates = [extractedDir];
  try {
    for (const e of await fsp.readdir(extractedDir, { withFileTypes: true })) {
      if (e.isDirectory()) candidates.push(path.join(extractedDir, e.name));
    }
  } catch { /* ignore */ }
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'payload', 'update-manifest.json'))) return c;
  }
  return null;
}

// 调用 PS1,捕获 stdout(期待 -Json 单对象输出),切片解析。返回 {ok, json?, raw?, error?}。
// 对抗审查 F4:用 cp.execFile(异步)非 execFileSync -- 后者阻塞 Node 事件循环最长 5min,apply 期间全服务挂起。
// 路由处 await。PS1 非 0 退出(precheck 失败/apply 拒绝)仍向 stdout 写 JSON 再 exit 1,故从 stdout 取。
function runOverlayPs1(ps1Path, action, overlayRoot, target, extraArgs) {
  const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1Path, '-Action', action, '-Json'];
  if (overlayRoot) args.push('-OverlayRoot', overlayRoot);
  if (target) args.push('-Target', target);
  if (Array.isArray(extraArgs)) args.push(...extraArgs);
  return new Promise(resolve => {
    // 输出按行判 UTF-8 / GBK(00-boot decodeConsoleText):中文 Windows 上 PS1 的 JSON 里带中文路径 / 报错时是 GBK。
    cp.execFile(programToStart('powershell.exe'), args, { encoding: 'buffer', timeout: OVERLAY_PS1_TIMEOUT, maxBuffer: 16 * 1024 * 1024 }, (err, stdoutBuf, stderrBuf) => {
      const stdout = decodeConsoleText(stdoutBuf || (err && err.stdout) || Buffer.alloc(0));
      const stderr = decodeConsoleText(stderrBuf || Buffer.alloc(0));
      const so = String(stdout || '');
      const j = tryParseJson(so);
      if (j) return resolve({ ok: true, json: j, raw: so });
      if (err && !so) return resolve({ ok: false, error: String(err.message || err), stderr: String(stderr || ''), raw: '' });
      if (err) return resolve({ ok: false, error: String(err.message || err), stderr: String(stderr || ''), raw: so });
      resolve({ ok: false, error: 'non-JSON output from PS1', raw: so });
    });
  });
}

// 从可能含杂质的 stdout 中切首个 {...} 解析(PS1 -Json 应只输出单对象,但防御性切片)。
function tryParseJson(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(trimmed.slice(start, end + 1)); } catch { return null; }
}

// 读部署根的 overlay 状态(直接读文件,无需 PS1;status 路由用)。
// 注意:PS1 用 Set-Content/Add-Content -Encoding UTF8 写文件(PS5.1 带BOM),Node JSON.parse 遇BOM会抛;
// 故读后剥 BOM(﻿)。update-manifest.json 由 gen-manifest.js 写(无BOM),不受影响。
function stripBom(s) { return String(s || '').replace(/^﻿/, ''); }
async function readOverlayStatusDirect(target) {
  const status = { current: null, backups: [], audit: [] };
  const appliedPath = path.join(target, '.overlay-applied.json');
  if (fs.existsSync(appliedPath)) {
    try { status.current = JSON.parse(stripBom(await fsp.readFile(appliedPath, 'utf8'))); } catch { /* ignore */ }
  }
  const backupsDir = path.join(target, '.overlay-backups');
  if (fs.existsSync(backupsDir)) {
    try {
      const entries = await fsp.readdir(backupsDir, { withFileTypes: true });
      for (const e of entries) {
        if (e.isDirectory()) {
          let fileCount = 0;
          try { const walk = dir => fsp.readdir(dir, { withFileTypes: true }).then(es => Promise.all(es.map(x => x.isDirectory() ? walk(path.join(dir, x.name)) : Promise.resolve(fileCount++)))); await walk(path.join(backupsDir, e.name)); } catch { /* ignore */ }
          status.backups.push({ name: e.name, fileCount, createdAt: e.mtimeMs || null });
        }
      }
      status.backups.sort((a, b) => String(b.name).localeCompare(String(a.name)));
    } catch { /* ignore */ }
  }
  const auditLog = path.join(target, '.overlay-audit.jsonl');
  if (fs.existsSync(auditLog)) {
    try {
      const lines = stripBom(await fsp.readFile(auditLog, 'utf8')).split(/\r?\n/).filter(x => x.trim());
      const tail = lines.slice(-50);
      for (const line of tail) { try { status.audit.push(JSON.parse(line)); } catch { /* ignore */ } }
    } catch { /* ignore */ }
  }
  return status;
}

async function handleOverlayApiRoutes(req, res, pathname) {
  // POST /api/overlay/precheck { zipPath } -- 解压 + precheck(写入前全检),返回预览。
  if (req.method === 'POST' && pathname === '/api/overlay/precheck') {
    const refused = overlayToolMissing(); if (refused) return send(res, refused);
    const body = await readJsonBody(req);
    const zipPath = body && typeof body.zipPath === 'string' ? body.zipPath.trim() : '';
    if (!zipPath || !path.isAbsolute(zipPath)) return send(res, json({ ok: false, error: '请提供 overlay zip 包的绝对路径' }, 400));
    if (!zipPath.toLowerCase().endsWith('.zip') || !fs.existsSync(zipPath)) return send(res, json({ ok: false, error: 'zip 包不存在或不是 .zip 文件' }, 400));
    const extractDir = path.join(OVERLAY_TOOL_DIR(), 'extract-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex'));
    const ext = await stageOverlayZip(zipPath, extractDir);
    if (!ext.ok) { await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {}); return send(res, ext.error === 'overlay.restricted' ? overlayRestricted() : apiFailure('overlay.unpack_failed', {}, String(ext.error || '解压失败'), 500)); }
    const overlayRoot = await findOverlayRoot(ext.unpacked);
    if (!overlayRoot) { await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {}); return send(res, json({ ok: false, error: '解压后未找到 overlay 包(缺 payload/update-manifest.json)' }, 400)); }
    const target = externalRoot();
    const r = await runOverlayPs1(OVERLAY_PS1(), 'precheck', overlayRoot, target, []);
    await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {});
    logEvent({ kind: 'overlay_precheck', ok: !!(r.ok && r.json && r.json.ok), version: r.json && r.json.version });
    if (r.json?.restricted) return send(res, overlayRestricted());
    if (!r.ok || !r.json) return send(res, json({ ok: false, error: (r && r.error) || 'PS1 调用失败', raw: r && r.raw }, 500));
    return send(res, json({ ...r.json, zipSha256: ext.zipSha256 }));
  }

  // POST /api/overlay/apply { zipPath, zipSha256, force? } -- 解压 + apply(PS1 内联 precheck 后才写入)。
  if (req.method === 'POST' && pathname === '/api/overlay/apply') {
    const refused = overlayToolMissing(); if (refused) return send(res, refused);
    const body = await readJsonBody(req);
    const zipPath = body && typeof body.zipPath === 'string' ? body.zipPath.trim() : '';
    const force = !!(body && body.force);
    if (!zipPath || !path.isAbsolute(zipPath)) return send(res, json({ ok: false, error: '请提供 overlay zip 包的绝对路径' }, 400));
    if (!zipPath.toLowerCase().endsWith('.zip') || !fs.existsSync(zipPath)) return send(res, json({ ok: false, error: 'zip 包不存在或不是 .zip 文件' }, 400));
    const extractDir = path.join(OVERLAY_TOOL_DIR(), 'extract-' + Date.now() + '-' + crypto.randomBytes(3).toString('hex'));
    const ext = await stageOverlayZip(zipPath, extractDir, body.zipSha256 || '');
    if (ext.changed) {
      await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {});
      return send(res, apiFailure('overlay.zip_changed', {}, '预检失败 / Precheck failed', 409));
    }
    if (!ext.ok) { await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {}); return send(res, ext.error === 'overlay.restricted' ? overlayRestricted() : apiFailure('overlay.unpack_failed', {}, String(ext.error || '解压失败'), 500)); }
    const overlayRoot = await findOverlayRoot(ext.unpacked);
    if (!overlayRoot) { await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {}); return send(res, json({ ok: false, error: '解压后未找到 overlay 包' }, 400)); }
    const target = externalRoot();
    const r = await runOverlayPs1(OVERLAY_PS1(), 'apply', overlayRoot, target, force ? ['-Force'] : []);
    await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {});
    logEvent({ kind: 'overlay_apply', ok: !!(r.ok && r.json && r.json.ok), version: r.json && r.json.version, force });
    if (r.ok && r.json && r.json.ok) ActivityHooks.record('you', 'update', { did: 'added' });
    if (r.json?.restricted) return send(res, overlayRestricted());
    if (!r.ok || !r.json) return send(res, json({ ok: false, error: (r && r.error) || 'PS1 调用失败', raw: r && r.raw }, 500));
    return send(res, json(r.json));
  }

  // GET /api/overlay/status -- 当前版本/备份/审计尾(直接读文件,无需 PS1)。GET 须 handler 内自查 token(同 /api/audit 纪律)。
  if (req.method === 'GET' && pathname === '/api/overlay/status') {
    if (!tokenOk(req)) return send(res, json({ ok: false, error: 'missing or invalid workbench token' }, 403));
    try {
      const status = await readOverlayStatusDirect(externalRoot());
      return send(res, json({ ok: true, ...status }));
    } catch (e) {
      return send(res, json({ ok: false, error: String(e && e.message || e) }, 500));
    }
  }

  // POST /api/overlay/rollback -- 回滚到最近备份。
  if (req.method === 'POST' && pathname === '/api/overlay/rollback') {
    const refused = overlayToolMissing(); if (refused) return send(res, refused);
    const target = externalRoot();
    // -Force:API 跑在服务内,PS1 rollback 默认拒(服务在跑);-Force 跳过端口拒,文件覆写后 restart 加载恢复的旧文件(同 apply 语义)。
    const r = await runOverlayPs1(OVERLAY_PS1(), 'rollback', null, target, ['-Force']);
    logEvent({ kind: 'overlay_rollback', ok: !!(r.ok && r.json && r.json.ok) });
    if (r.ok && r.json && r.json.ok) ActivityHooks.record('you', 'update', { did: 'removed' });
    if (r.json?.restricted) return send(res, overlayRestricted());
    if (!r.ok || !r.json) return send(res, json({ ok: false, error: (r && r.error) || 'PS1 调用失败', raw: r && r.raw }, 500));
    return send(res, json(r.json));
  }
}
