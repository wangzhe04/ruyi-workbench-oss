// ============================================================================
// 13u 迁移中心(W2;56 号文 §3 + 用户 2026-09-24 原话「让用户无痛迁移…包括把老的如意迁移到新的如意里;
// 要注意如意的安装包可能是在电脑里的任意位置」)。
//
// 两件事,一个面:
//   ① 从 Claude Code / Codex / Kimi Code 导入:全局指令文件(06d syncAgentInstructionImports,导成核心记忆)、
//      MCP(01 classifyAgentMcpCandidate,与启动期自动导入同一个判据)、技能(12 loadSkillRegistry 活读;
//      W8 起可逐项「复制到如意」,拷进 dataRoot/skills 后与来源脱钩,见下文技能一节)。
//   ② 老版本如意 → 当前包:所有包共用一个数据根,配置/会话/记忆本来就是同一份;真正会断的是【别处存着的
//      指向老包目录的绝对路径】(56 号文 §3.1 的实例:~/.claude.json 的 ai-computer-control 指着
//      dist/Ruyi-v1.6.7-full/…/python.exe)。本模块只从「登记表 + 各处配置里的绝对路径」认老包,不全盘扫描;
//      路径落在【另一个】如意包根(00 ruyiPackageInfo 的标记)里、且当前包有同相对路径的文件 → 提议改写;
//      没有对应文件的 MCP 条目 → 提议移除。应用前每个文件先备份(<file>.bak-ruyi-migrate-<ts>),改动写进
//      迁移日志 <data>/migrations/<ts>.json,「撤销」按日志逐项反向改回(只改回我们改过、且此后没人再动的值)。
//   ③ 删老包:只「移到回收站」,不做永久删除;拒绝当前包、拒绝仍在运行的包、拒绝仍被引用的包、拒绝装着数据根的目录。
//
// 替用户做的默认决定(56 号文 §3.3 三条,报告里写明、用户可推翻):一键全改,但预览里逐项勾选(默认全勾);
// 删老包只进回收站;老包一次列全;旧名 MCP 条目(如 ai-computer-control)新包里有对应文件就改路径,否则提议移除。
//
// 本模块【零入边】:消费点(13b 的 /api/migration/* 路由)只经 00-boot 的 MigrationHooks 调进来;它自己只向
// 更早的模块取符号 —— 依赖图上不添前向边、不进循环。
// ============================================================================

const MIGRATION_LOG_SCHEMA = 1;
const MIGRATION_BACKUP_TAG = '.bak-ruyi-migrate-';
const MIGRATION_SIZE_BUDGET_MS = 6000;       // 一次扫描里算目录大小的总时间预算(超了就报「至少 X」)
const MIGRATION_SIZE_FILE_CAP = 80000;       // 单个包最多数这么多个文件
const MIGRATION_SIZE_TTL_MS = 10 * 60 * 1000;
const migrationSizeCache = new Map();        // 包根键 -> { at, bytes, files, capped }
let migrationChain = Promise.resolve();
function migrationDir() { return path.join(paths.data, 'migrations'); }
function migrationBackupRoot() { return path.join(migrationDir(), MIGRATION_SKILL_BACKUP_DIR); }

// 一次只做一件。更新或撤销一个技能要改两次名,中间那一下它不在原处,所以读技能清单的也在这里排队(withSkillRead)。
function migrationSerial(fn) {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.run && !WorkDataMaintenanceHooks.entered('migration')) return WorkDataMaintenanceHooks.run('migration', () => migrationSerial(fn));
  const job = migrationChain.then(() => fn());
  migrationChain = job.catch(() => {});
  return job;
}
function migrationLogStore(id) {
  if (!/^[0-9TZ-]+$/.test(String(id || ''))) throw Object.assign(new Error('work_data_store.binding'), { code: 'work_data_store.binding', apiCode: 'work_data_store.binding', statusCode: 503 });
  return WorkDataStore.createText({
    file: () => path.join(migrationDir(), id + '.json'), passReadError: true, writeJson: atomicWriteJson,
  });
}
async function writeMigrationLog(log) { await migrationLogStore(log.id).write(JSON.stringify(log, null, 2)); }
function migrationUncertainResult(result, error) {
  return { ...result, ok: false, error: 'result-unavailable', status: 503,
    operationMayHaveExecuted: true, resultUnavailable: true, retry: false,
    storageCode: /^work_data[.\w]*$/.test(String(error?.code || '')) ? error.code : 'work_data_store.storage_unavailable' };
}
async function migrationCommitLog(log, result) {
  try {
    await fsp.mkdir(migrationDir(), { recursive: true });
    await writeMigrationLog(log);
    return result;
  } catch (error) {
    // External effects already happened. Keep their receipt in the response and
    // make retries explicit; a failed log write never re-executes the operation.
    return migrationUncertainResult({ ...result, id: log.id }, error);
  }
}
// 3.1 存成密文的记录不许被一份普通的盖掉。动外面的设置文件或技能之前先看,不等到写记录那一步才发现。
async function migrationStoragePreflight(file) {
  try {
    if (await WorkDataStore.hasContainerMarker(file)) throw Object.assign(new Error('work_data_store.downgrade_refused'), { code: 'work_data_store.downgrade_refused', apiCode: 'work_data_store.downgrade_refused', statusCode: 503 });
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}
function migrationStamp() { return new Date().toISOString().replace(/[:.]/g, '-'); }
let migrationLastLogTime = 0;
async function migrationNextLogStamp() {
  // Calls run inside migrationSerial. Avoid replacing an earlier receipt after
  // a same-millisecond request or a restart; the data-root owner excludes peers.
  let time = Math.max(Date.now(), migrationLastLogTime + 1);
  for (;;) {
    const stamp = new Date(time).toISOString().replace(/[:.]/g, '-');
    let exists = false;
    for (const file of [path.join(migrationDir(), stamp + '.json'), path.join(migrationBackupRoot(), stamp)]) {
      try { await fsp.lstat(file); exists = true; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!exists) { migrationLastLogTime = time; return stamp; }
    time++;
  }
}
function migrationHash(text) { return crypto.createHash('sha1').update(String(text), 'utf8').digest('hex').slice(0, 12); }
function migrationCurrentRoot() { return path.resolve(externalRoot()); }
// childKey / parentKey 都是 samePathKey 的结果:child 就是 parent,或在 parent 之下。
function migrationPathInside(childKey, parentKey) {
  return childKey === parentKey || childKey.startsWith(parentKey + '\\') || childKey.startsWith(parentKey + '/');
}

// ── 引用扫描:各处配置里指向「另一个如意包」的字符串 ─────────────────────────────────────────────
// 一个值(可能是 ; 分隔的路径表)里指向老包的段 → 改写方案。newValue 为 null = 至少一段在当前包里没有对应文件。
// encode:TOML 基本字符串里反斜杠是转义过的(我们的迷你解析器不反转义),写回时按原样式编码。
function migrationAnalyzeValue(value, ctx, encode) {
  const s = String(value == null ? '' : value);
  if (!s || s.length > 4000) return null;
  const parts = process.platform === 'win32' && s.includes(';') ? s.split(';') : [s];
  let hit = false, allTargets = true;
  const roots = new Map();
  const mapped = parts.map(part => {
    const t = part.trim();
    if (!t || !path.isAbsolute(t)) return part;
    const info = findRuyiPackageRootFor(t, ctx.cache);
    if (!info || samePathKey(info.root) === ctx.currentKey) return part;
    hit = true;
    roots.set(samePathKey(info.root), info.root);
    const rel = path.relative(info.root, path.resolve(t));
    if (rel.startsWith('..')) { allTargets = false; return part; }
    const target = rel ? path.join(ctx.currentRoot, rel) : ctx.currentRoot;
    if (!fs.existsSync(target)) { allTargets = false; return part; }
    return part.replace(t, encode ? encode(t, target) : target);
  });
  if (!hit) return null;
  return { roots: [...roots.values()], newValue: allTargets ? mapped.join(';') : null };
}

// 一个 MCP 条目(json/toml/如意配置里的一条)→ 引用项;没有指向老包的字段时回 null。
function migrationServerItem(ctx, meta, server, encode) {
  const changes = [];
  const roots = new Map();
  let complete = true;
  const look = (field, value) => {
    if (typeof value !== 'string') return;
    const a = migrationAnalyzeValue(value, ctx, encode);
    if (!a) return;
    for (const r of a.roots) roots.set(samePathKey(r), r);
    if (a.newValue == null) complete = false;
    changes.push({ field, from: value, to: a.newValue });
  };
  look('command', server && server.command);
  (server && Array.isArray(server.args) ? server.args : []).forEach((a, i) => look('args.' + i, a));
  look('cwd', server && server.cwd);
  if (server && server.env && typeof server.env === 'object') for (const [k, v] of Object.entries(server.env)) look('env.' + k, v);
  if (!changes.length) return null;
  let action = complete ? 'rewrite' : 'remove';
  if (!complete && meta.kind === 'toml') action = 'manual'; // TOML 里整段删除不做,留给用户手动
  const id = migrationHash([samePathKey(meta.file), JSON.stringify(meta.container || []), meta.serverId, changes.map(c => c.field + '=' + c.from).join('\n')].join('\n'));
  return {
    id, file: meta.file, displayFile: tildePath(meta.file), kind: meta.kind, owner: meta.owner,
    container: meta.container || [], serverId: meta.serverId, entryLabel: meta.entryLabel || meta.serverId,
    packageRoots: [...roots.values()], action, changes: changes.map(c => ({ field: c.field, from: c.from, to: action === 'rewrite' ? c.to : null })),
  };
}

function migrationGetAt(obj, pointer) {
  let cur = obj;
  for (const k of pointer) { if (!cur || typeof cur !== 'object') return undefined; cur = cur[k]; }
  return cur;
}

async function migrationCollectRefs(config) {
  const currentRoot = migrationCurrentRoot();
  const ctx = { cache: new Map(), currentRoot, currentKey: samePathKey(currentRoot) };
  const homes = agentCliHomes();
  const items = [];
  // ① JSON 形的 MCP 声明:~/.claude.json(含 projects.<路径>.mcpServers)、Kimi 的 mcp.json、如意自己生成的 workbench.mcp*.json
  const jsonFiles = [
    { file: homes.claudeJson, owner: 'claude-code' },
    { file: path.join(homes.kimi, 'mcp.json'), owner: 'kimi' },
  ];
  try {
    for (const f of await fsp.readdir(paths.generated)) {
      if (/^workbench\.mcp.*\.json$/i.test(f)) jsonFiles.push({ file: path.join(paths.generated, f), owner: 'ruyi-generated' });
    }
  } catch { /* generated/ 还没有 */ }
  for (const jf of jsonFiles) {
    let obj = null;
    try {
      const st = await fsp.stat(jf.file);
      if (!st.isFile() || st.size > 8 * 1024 * 1024) continue;
      obj = safeJsonParse(await fsp.readFile(jf.file, 'utf8'), null);
    } catch { continue; }
    if (!obj || typeof obj !== 'object') continue;
    const containers = [['mcpServers']];
    if (jf.owner === 'claude-code' && obj.projects && typeof obj.projects === 'object') {
      for (const p of Object.keys(obj.projects)) containers.push(['projects', p, 'mcpServers']);
    }
    for (const container of containers) {
      const servers = migrationGetAt(obj, container);
      if (!servers || typeof servers !== 'object' || Array.isArray(servers)) continue;
      for (const [serverId, server] of Object.entries(servers)) {
        const item = migrationServerItem(ctx, { file: jf.file, kind: 'json', owner: jf.owner, container, serverId,
          entryLabel: container.length > 1 ? serverId + ' (' + tildePath(container[1]) + ')' : serverId }, server);
        if (item) items.push(item);
      }
    }
  }
  // ② Codex 的 config.toml [mcp_servers.X]
  {
    const file = path.join(homes.codex, 'config.toml');
    let text = null;
    try { const st = await fsp.stat(file); if (st.isFile() && st.size <= 512 * 1024) text = await fsp.readFile(file, 'utf8'); } catch { /* 没装 Codex */ }
    if (text) {
      const encode = (raw, target) => (raw.includes('\\\\') ? target.replace(/\\/g, '\\\\') : target);
      for (const server of _parseTomlMcpServers(text)) {
        const item = migrationServerItem(ctx, { file, kind: 'toml', owner: 'codex', container: ['mcp_servers'], serverId: server.id }, server, encode);
        if (item) items.push(item);
      }
    }
  }
  // ③ 如意自己的配置:externalMcpServers 可改写/移除;desktopMcp / claudePath 只报告(设置页那一份表单会把
  //    它们整字段存回去,这里改了会被下一次「保存设置」盖掉 —— 所以交给用户在设置里改)。
  for (const s of (Array.isArray(config.externalMcpServers) ? config.externalMcpServers : [])) {
    if (!s || !s.id) continue;
    const item = migrationServerItem(ctx, { file: paths.config, kind: 'ruyi-config', owner: 'ruyi', container: ['externalMcpServers'], serverId: s.id }, s);
    if (item) items.push(item);
  }
  {
    const dm = config.desktopMcp || {};
    const item = migrationServerItem(ctx, { file: paths.config, kind: 'ruyi-config', owner: 'ruyi', container: [], serverId: 'desktopMcp', entryLabel: 'desktopMcp' }, { command: dm.command, args: dm.args, cwd: dm.cwd });
    if (item) items.push({ ...item, action: 'manual', changes: item.changes.map(c => ({ ...c, to: null })), note: 'settings' });
    // kimiPath of an earlier version stays as it is (that version may come back): Settings has no field for it any more.
    const cli = migrationServerItem(ctx, { file: paths.config, kind: 'ruyi-config', owner: 'ruyi', container: [], serverId: 'claudePath', entryLabel: 'claudePath' }, { command: config.claudePath });
    if (cli) items.push({ ...cli, action: 'manual', changes: cli.changes.map(c => ({ ...c, to: null })), note: 'settings' });
  }
  return items;
}

// ── 老包清单:登记表 ∪ 引用里认出来的包根(不全盘扫描)──────────────────────────────────────────
function migrationPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return Boolean(e && e.code === 'EPERM'); }
}
// 「还在跑」:登记表里那一行的 pid 还活着,且那次启动晚于本次开机(开机前的 pid 不可能还活着,排除 pid 复用的大头)。
// 判不准时宁可判「在跑」—— 后果只是拒绝移进回收站,方向是安全的。
function migrationPackageRunning(row) {
  if (!row || !row.pid) return false;
  const bootAt = Date.now() - os.uptime() * 1000;
  const launched = Date.parse(String(row.lastLaunchedAt || ''));
  if (Number.isFinite(launched) && launched < bootAt - 60000) return false;
  return migrationPidAlive(row.pid);
}
async function migrationDirSize(root, budget) {
  const key = samePathKey(root);
  const hit = migrationSizeCache.get(key);
  if (hit && Date.now() - hit.at < MIGRATION_SIZE_TTL_MS) return hit;
  let bytes = 0, files = 0, capped = false;
  const stack = [root];
  while (stack.length) {
    if (files >= MIGRATION_SIZE_FILE_CAP || Date.now() > budget.deadline) { capped = true; break; }
    const dir = stack.pop();
    let ents = [];
    try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const d of ents) {
      if (d.isSymbolicLink()) continue;
      const p = path.join(dir, d.name);
      if (d.isDirectory()) stack.push(p);
      else if (d.isFile()) { try { bytes += (await fsp.stat(p)).size; } catch { /* 读不到的文件不计 */ } files++; }
    }
  }
  const out = { at: Date.now(), bytes, files, capped };
  if (!capped) migrationSizeCache.set(key, out);
  return out;
}
async function migrationListPackages(refs, opts = {}) {
  const currentRoot = migrationCurrentRoot();
  const currentKey = samePathKey(currentRoot);
  const reg = readInstallRegistry();
  const map = new Map();
  for (const row of reg.packages) {
    const key = samePathKey(row.packageRoot);
    if (key === currentKey) continue;
    const info = ruyiPackageInfo(row.packageRoot);
    if (!info) continue;
    map.set(key, { root: info.root, version: info.version || row.version, lastLaunchedAt: row.lastLaunchedAt, firstSeenAt: row.firstSeenAt,
      launchMode: row.launchMode, running: migrationPackageRunning(row), discoveredBy: ['registry'] });
  }
  for (const item of refs) {
    for (const r of item.packageRoots) {
      const key = samePathKey(r);
      if (key === currentKey) continue;
      if (map.has(key)) { const p = map.get(key); if (!p.discoveredBy.includes('reference')) p.discoveredBy.push('reference'); continue; }
      const info = ruyiPackageInfo(r);
      if (!info) continue;
      map.set(key, { root: info.root, version: info.version, lastLaunchedAt: '', firstSeenAt: '', launchMode: '', running: false, discoveredBy: ['reference'] });
    }
  }
  const budget = { deadline: Date.now() + MIGRATION_SIZE_BUDGET_MS };
  const out = [];
  for (const [key, p] of map) {
    const myRefs = refs.filter(item => item.packageRoots.some(r => samePathKey(r) === key));
    const size = opts.withSizes ? await migrationDirSize(p.root, budget) : null;
    out.push({ ...p, key, refCount: myRefs.length, refIds: myRefs.map(item => item.id),
      containsCurrent: migrationPathInside(currentKey, key),
      sizeBytes: size ? size.bytes : null, sizeCapped: size ? size.capped : null });
  }
  out.sort((a, b) => String(b.lastLaunchedAt || '').localeCompare(String(a.lastLaunchedAt || '')) || a.root.localeCompare(b.root));
  return out;
}

// ── 导入面(MCP / 技能)的只读视图 ───────────────────────────────────────────────────────────
function migrationMcpSummary(raw) {
  if (raw.url) return String(raw.type || 'http') + ' ' + safeUrlForDisplay(raw.url);
  return path.basename(String(raw.command || '')) + (Array.isArray(raw.args) && raw.args.length ? ' +' + raw.args.length : '');
}
async function migrationScanMcp(config) {
  const managedKimi = await kimiMcpManagedIds();
  const view = { externalMcpServers: Array.isArray(config.externalMcpServers) ? config.externalMcpServers : [], dismissedMcpIds: Array.isArray(config.dismissedMcpIds) ? config.dismissedMcpIds : [] };
  const sources = [];
  const servers = [];
  for (const src of agentMcpImportSources()) {
    const parsed = parseMcpConfigFile(src.file);
    const missing = Boolean(parsed.error && /文件不存在/.test(parsed.error));
    sources.push({ origin: src.origin, label: src.label, file: src.file, displayFile: tildePath(src.file), exists: !missing,
      error: parsed.error && !missing && !/未找到 mcpServers/.test(parsed.error) ? parsed.error : '' });
    for (const raw of parsed.servers) {
      const v = classifyAgentMcpCandidate(raw, src.origin, view, managedKimi);
      const existing = view.externalMcpServers.find(s => s && s.id === raw.id);
      servers.push({ key: src.origin + ':' + raw.id, origin: src.origin, label: src.label, id: raw.id, summary: migrationMcpSummary(raw),
        status: v.status, reason: v.reason, importedOrigin: existing ? String(existing.origin || 'ruyi') : '' });
    }
  }
  return { sources, servers, used: view.externalMcpServers.length };
}
// ── 技能:活读 vs「复制到如意」(W8)──────────────────────────────────────────────────────────
// 活读:12 loadSkillRegistry 每次现读外部目录,来源删了技能也跟着没了。复制:整目录拷进 dataRoot/skills/<id>/,
// 附来源记录 SKILL_IMPORT_RECORD(12),此后它就是 user 技能,与来源脱钩(优先级 user > 一切外部源)。
// 扫描【按来源逐个目录读】,不走合并后的注册表 —— 复制后 user 那份会把外部同名那份盖掉,合并视图里外部行就没了。
// 每行状态(判据只看内容哈希,不看 mtime):
//   live           dataRoot/skills/<id> 不存在
//   copied         它的来源记录指着【这一行】(source + plugin + sourcePath),且来源与副本都和复制时一样
//   source-updated 来源变了、副本没被改过 → 可一键更新
//   copy-edited    副本被用户改过 → 不覆盖,除非显式 overwrite:true
//   conflict       dataRoot/skills/<id> 已存在但不是从这一行复制的(用户自己的同名技能、另一来源的副本、符号链接)
//   too-large      来源超出单技能上限(还没复制过时)
// 复制安全边界:只跟随真实文件与目录,符号链接/联接一律跳过不跟随;单技能 ≤ 20 MB / 500 个文件 / 16 层;
// 目标恒为 path.resolve(paths.skills, id) 且必须是 paths.skills 的直接子目录;先拷进同卷暂存目录再整体改名换入。
const MIGRATION_SKILL_MAX_BYTES = 20 * 1024 * 1024;
const MIGRATION_SKILL_MAX_FILES = 500;
const MIGRATION_SKILL_MAX_DEPTH = 16;
const MIGRATION_SKILL_STAGE_PREFIX = '.ruyi-copy-';
const MIGRATION_SKILL_BACKUP_DIR = 'skill-backups';
const migrationFileHashCache = new Map(); // 绝对路径|大小|mtime -> sha256(扫描反复算哈希时只重读变过的文件)

function migrationSkillKey(source, plugin, id) {
  return source === 'claude-plugin' ? 'claude-plugin:' + plugin + ':' + id : source + ':' + id;
}
// 外部技能目录,优先级从低到高(与 12 loadSkillRegistry 同序;同名时后面的生效)。
async function migrationSkillSources() {
  const homes = agentCliHomes();
  const out = [];
  for (const d of await claudePluginSkillDirs()) out.push({ source: 'claude-plugin', plugin: d.plugin, baseDir: d.skillsDir });
  out.push({ source: 'kimi', plugin: '', baseDir: path.join(homes.kimi, 'skills') });
  out.push({ source: 'codex', plugin: '', baseDir: path.join(homes.codex, 'skills') });
  out.push({ source: 'claude-code', plugin: '', baseDir: path.join(homes.claude, 'skills') });
  return out;
}
// 走一棵技能目录树:只收真实文件(lstat),符号链接/联接计数后跳过、绝不跟随;超限即停(tooLarge)。
// 顶层的来源记录不算内容(副本与来源按同一口径比哈希)。
async function migrationSkillTree(root) {
  const files = [];
  let bytes = 0, links = 0;
  const stack = [{ dir: root, rel: '', depth: 0 }];
  while (stack.length) {
    const cur = stack.pop();
    let ents;
    try { ents = await fsp.readdir(cur.dir, { withFileTypes: true }); } catch { return { error: 'unreadable', files, bytes, links }; }
    for (const d of ents) {
      if (!cur.rel && d.name === SKILL_IMPORT_RECORD) continue;
      const abs = path.join(cur.dir, d.name);
      const rel = cur.rel ? cur.rel + '/' + d.name : d.name;
      let st;
      try { st = await fsp.lstat(abs); } catch { continue; }
      if (d.isSymbolicLink() || st.isSymbolicLink()) { links++; continue; }
      if (st.isDirectory()) {
        if (cur.depth + 1 > MIGRATION_SKILL_MAX_DEPTH) return { tooLarge: true, reason: 'too-deep', files, bytes, links };
        stack.push({ dir: abs, rel, depth: cur.depth + 1 });
        continue;
      }
      if (!st.isFile()) continue;
      files.push({ rel, abs, size: st.size, mtimeMs: st.mtimeMs });
      bytes += st.size;
      if (files.length > MIGRATION_SKILL_MAX_FILES) return { tooLarge: true, reason: 'too-many-files', files, bytes, links };
      if (bytes > MIGRATION_SKILL_MAX_BYTES) return { tooLarge: true, reason: 'too-many-bytes', files, bytes, links };
    }
  }
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return { files, bytes, links };
}
async function migrationFileHash(f) {
  const k = f.abs + '|' + f.size + '|' + f.mtimeMs;
  const hit = migrationFileHashCache.get(k);
  if (hit) return hit;
  const h = crypto.createHash('sha256').update(await fsp.readFile(f.abs)).digest('hex');
  if (migrationFileHashCache.size > 5000) migrationFileHashCache.clear();
  migrationFileHashCache.set(k, h);
  return h;
}
// 树哈希 = 排序后的「相对路径 NUL 文件哈希」逐行。读不全/超限回 ''(与任何记录都不相等 → 判「变了」,方向安全)。
async function migrationTreeHash(tree) {
  if (!tree || tree.error || tree.tooLarge) return '';
  const h = crypto.createHash('sha256');
  try { for (const f of tree.files) h.update(f.rel + '\0' + await migrationFileHash(f) + '\n'); } catch { return ''; }
  return h.digest('hex');
}
function migrationSkillTarget(id) {
  if (!SKILL_ID_RE.test(String(id || ''))) return null;
  const root = path.resolve(paths.skills);
  const dest = path.resolve(root, String(id));
  return samePathKey(path.dirname(dest)) === samePathKey(root) ? dest : null;
}
async function migrationLstat(p) { try { return await fsp.lstat(p); } catch { return null; } }

// 一行的状态。内部字段(_dir 等)只在本模块里用,对外视图由 migrationSkillPublicRow 剥掉。
async function migrationSkillRow(src, entry) {
  const tree = await migrationSkillTree(entry.dir);
  const row = {
    key: migrationSkillKey(src.source, src.plugin, entry.id), id: entry.id, name: entry.name, source: src.source, plugin: src.plugin || '',
    displayPath: tildePath(entry.dir), available: entry.available !== false,
    tooLarge: Boolean(tree.tooLarge), bytes: tree.bytes, files: tree.files.length, links: tree.links,
    status: 'live', conflictWith: '', sourceChanged: false, importedAt: '', _dir: entry.dir,
  };
  const dest = migrationSkillTarget(entry.id);
  const st = dest ? await migrationLstat(dest) : null;
  if (!st) { row.status = tree.tooLarge ? 'too-large' : 'live'; return row; }
  if (st.isSymbolicLink() || !st.isDirectory()) { row.status = 'conflict'; row.conflictWith = 'user'; return row; }
  const rec = await readSkillImportRecord(dest);
  if (!rec || rec.source !== src.source || rec.plugin !== (src.plugin || '') || !rec.sourcePath || samePathKey(rec.sourcePath) !== samePathKey(entry.dir)) {
    row.status = 'conflict'; row.conflictWith = rec ? rec.source : 'user';
    return row;
  }
  row.importedAt = rec.importedAt;
  const copyHash = await migrationTreeHash(await migrationSkillTree(dest));
  const srcHash = await migrationTreeHash(tree);
  row.sourceChanged = !srcHash || srcHash !== rec.sourceTreeHash;
  row.status = !copyHash || copyHash !== rec.copyTreeHash ? 'copy-edited' : (row.sourceChanged ? 'source-updated' : 'copied');
  return row;
}
async function migrationSkillRows(config) {
  // caps 传 null:与改版前扫描同口径(不为一张迁移清单去探能力矩阵),也不给 13u 添一条到 06 的边。
  const caps = null;
  const rows = [];
  for (const src of await migrationSkillSources()) {
    for (const entry of (await readSkillDir(src.baseDir, src.source, caps)).values()) rows.push(await migrationSkillRow(src, entry));
    if (rows.length >= 400) break;
  }
  // 同名时谁生效(只给看:活读那一行被谁盖住了)。user 目录里有同名 → 如意自己的那份生效。
  const winner = new Map();
  for (const r of rows) winner.set(r.id, r.key);
  for (const r of rows) {
    const userHas = r.status !== 'live' && r.status !== 'too-large';
    const w = winner.get(r.id);
    r.shadowedBy = userHas ? 'user' : (w !== r.key ? (rows.find(x => x.key === w) || {}).source || '' : '');
  }
  return rows;
}
function migrationSkillPublicRow(r) {
  const out = {};
  for (const [k, v] of Object.entries(r)) if (!k.startsWith('_')) out[k] = v;
  return out;
}
async function migrationScanSkills(config) {
  return (await migrationSkillRows(config)).map(migrationSkillPublicRow);
}

// 把一行复制进 dataRoot/skills/<id>/。返回 { ok, action, copyTreeHash, backup } 或 { ok:false, reason }。
async function migrationCopyOneSkill(row, ts) {
  const dest = migrationSkillTarget(row.id);
  if (!dest) return { ok: false, reason: 'invalid-key' };
  await migrationStoragePreflight(path.join(dest, SKILL_IMPORT_RECORD));
  const tree = await migrationSkillTree(row._dir);
  if (tree.error) return { ok: false, reason: 'unreadable' };
  if (tree.tooLarge) return { ok: false, reason: 'too-large' };
  if (!tree.files.some(f => f.rel === 'SKILL.md')) return { ok: false, reason: 'no-skill-md' };
  const root = path.dirname(dest);
  await fsp.mkdir(root, { recursive: true });
  const stage = path.join(root, MIGRATION_SKILL_STAGE_PREFIX + row.id + '-' + ts);
  const stageKey = samePathKey(stage);
  let backup = '';
  let ownsStage = false, movedBackup = false;
  try {
    await fsp.mkdir(stage, { recursive: false });
    ownsStage = true;
    for (const f of tree.files) {
      const target = path.resolve(stage, ...f.rel.split('/'));
      if (!migrationPathInside(samePathKey(target), stageKey) || samePathKey(target) === stageKey) throw new Error('path escaped stage');
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.copyFile(f.abs, target, fs.constants.COPYFILE_EXCL);
    }
    // 记录的两枚哈希都按【拷进来的内容】算:复制途中来源又变了,下一次扫描会如实显示「来源已更新」。
    const copyTreeHash = await migrationTreeHash(await migrationSkillTree(stage));
    if (!copyTreeHash) throw new Error('copy unreadable');
    const record = { schema: 1, source: row.source, sourcePath: row._dir, plugin: row.plugin || '', importedAt: nowIso(),
      sourceTreeHash: copyTreeHash, copyTreeHash };
    await writeSkillImportRecord(stage, record, row.id);
    const existing = await migrationLstat(dest);
    if (existing) {
      if (existing.isSymbolicLink() || !existing.isDirectory()) throw new Error('target is not a directory');
      // 旧副本整体挪进迁移目录留底(撤销时换回来),不就地覆盖。
      const bdir = path.join(migrationBackupRoot(), ts);
      await fsp.mkdir(bdir, { recursive: true });
      backup = path.join(bdir, row.id);
      await fsp.rename(dest, backup);
      movedBackup = true;
    }
    await fsp.rename(stage, dest);
    return { ok: true, action: existing ? 'updated' : 'created', copyTreeHash, backup, skippedLinks: tree.links };
  } catch (e) {
    if (movedBackup) {
      try {
        const occupied = await fsp.lstat(dest).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
        if (occupied) throw new Error('skill target occupied during rollback');
        await fsp.rename(backup, dest);
      } catch (cause) {
        throw Object.assign(new Error('Skill update interrupted with the previous copy in its backup directory', { cause }), {
          operationMayHaveExecuted: true, resultUnavailable: true, retry: false });
      }
    }
    if (ownsStage) await fsp.rm(stage, { recursive: true, force: true }).catch(() => {});   // 搬不回去时它要留着:migrationRestoreSkillFolders 凭它的名字把留底放回原处
    if (String(e?.code || '').startsWith('work_data') || e.operationMayHaveExecuted) throw e;
    return { ok: false, reason: 'copy-failed', detail: String((e && e.message) || e).slice(0, 200) };
  }
}

// 换一个技能要改两次名(旧的出去、新的进来)。进程正好断在中间,技能目录里就少了它,而两份内容都还在。启动时、下一次复制之前收拾:
//   .ruyi-copy-<id>-<时间>    更新:旧的已挪进留底、新的还没进来 → 留底搬回来,等于没更新过;新技能只暂存到一半的 → 删掉;
//   .ruyi-copy-~<id>-<时间>   撤回更新:现在这份挪到了一边、早先那份还没进来 → 放回原处,撤回可以再点一次。
// 它们不是技能:名字过不了 SKILL_ID_RE,注册表本来就不读。被别的程序开着的先留着,下次再来。
// 带「~」的在启动时会被放回去,所以删之前先去掉它:删到一半的那份绝不能再被当成完整的技能。改不了名(被占着)就整份留着。
async function migrationDropSkillAside(aside) {
  const doomed = path.join(path.dirname(aside), path.basename(aside).replace('~', ''));
  if (doomed !== aside) { try { await fsp.rename(aside, doomed); } catch { return; } }
  await fsp.rm(doomed, { recursive: true, force: true }).catch(() => {});
}
// 回答:哪些技能本该放回去、这一次却还放不回去(id,小写)。
async function migrationRestoreSkillFolders() {
  const held = new Set();
  for (const name of await fsp.readdir(paths.skills).catch(() => [])) {
    if (!name.startsWith(MIGRATION_SKILL_STAGE_PREFIX)) continue;
    const aside = path.join(paths.skills, name), [, undo, id, at] = /^\.ruyi-copy-(~?)([A-Za-z0-9_-]{1,64})-(\d{4}-\d\d-\d\dT[\dTZ-]+)$/.exec(name) || [];
    try {
      // 3.1 开着加密时断在半路的:撤销用的文件夹里可能是这个技能仅有的两份内容;留底是密文的,不能当技能放回去。都原样留着,转换工具会收拾。
      if (/^\.ruyi-copy-restore-[a-f0-9]{48}$/.test(name) || !undo && id && await migrationRefusesVersion(path.join(migrationBackupRoot(), at, id), id)) continue;
      const dest = id && migrationSkillTarget(id), from = undo ? aside : id && path.join(migrationBackupRoot(), at, id);
      const gone = file => fsp.lstat(file).then(() => false, error => { if (error.code === 'ENOENT') return true; throw error; });
      if (dest && from && await gone(dest) && !await gone(from)) {
        await fsp.rename(from, dest);
        try { logEvent({ kind: 'migration_skill_put_back', id, undo: Boolean(undo) }); } catch { /* diagnostics */ }
      }
      await migrationDropSkillAside(aside);
    } catch { if (id) held.add(id.toLowerCase()); /* 被占着:留着 */ }
  }
  return held;
}

// POST /api/migration/skills/copy {keys:[…], overwrite?:true}。请求合法就回 200 + 逐项结果(前端就地显示),
// 至少复制了一项才写迁移日志(撤销走 /api/migration/undo,与改写老包引用共用同一本账)。
async function migrationCopySkills(body) {
  return migrationSerial(async () => {
    const b = body && typeof body === 'object' ? body : {};
    const keys = Array.isArray(b.keys) ? [...new Set(b.keys.map(k => String(k == null ? '' : k)))].slice(0, 200) : [];
    if (!keys.length) return { ok: false, error: 'keys-required', status: 400 };
    const overwrite = b.overwrite === true;
    await migrationRestoreSkillFolders();   // 上一次断在半路留下的
    const config = await readConfig();
    const rows = await migrationSkillRows(config);
    const ts = await migrationNextLogStamp();
    const log = { schema: MIGRATION_LOG_SCHEMA, id: ts, type: 'skill-copy', createdAt: nowIso(), currentRoot: migrationCurrentRoot(), version: VERSION, files: [] };
    const results = [];
    let interrupted = null;
    for (const key of keys) {
      const id = key.slice(key.lastIndexOf(':') + 1);
      if (key.length > 300 || !SKILL_ID_RE.test(id)) { results.push({ key: key.slice(0, 120), outcome: 'rejected', reason: 'invalid-key' }); continue; }
      const row = rows.find(r => r.key === key);
      if (!row) { results.push({ key, id, outcome: 'rejected', reason: 'unknown-key' }); continue; }
      const base = { key, id, source: row.source, plugin: row.plugin };
      if (row.status === 'copied') { results.push({ ...base, outcome: 'skipped', reason: 'already-copied' }); continue; }
      if (row.status === 'conflict') { results.push({ ...base, outcome: 'rejected', reason: 'conflict', conflictWith: row.conflictWith }); continue; }
      if (row.status === 'too-large' || row.tooLarge) { results.push({ ...base, outcome: 'rejected', reason: 'too-large' }); continue; }
      if (row.status === 'copy-edited' && !overwrite) { results.push({ ...base, outcome: 'rejected', reason: 'copy-edited' }); continue; }
      let r;
      try { r = await migrationCopyOneSkill(row, ts); }
      catch (error) {
        if (!log.files.length && !error.operationMayHaveExecuted) throw error;
        if (error.operationMayHaveExecuted) results.push({ ...base, outcome: 'uncertain', retry: false });
        interrupted = error;
        break; // retain prior completed copies and never replay them internally
      }
      if (!r.ok) { results.push({ ...base, outcome: 'rejected', reason: r.reason, detail: r.detail || '' }); continue; }
      results.push({ ...base, outcome: r.action, skippedLinks: r.skippedLinks });
      log.files.push({ file: migrationSkillTarget(row.id), kind: 'skill-copy', backup: r.backup,
        items: [{ key, id: row.id, source: row.source, plugin: row.plugin, action: r.action, copyTreeHash: r.copyTreeHash }] });
    }
    const copied = log.files.length;
    let result = { ok: true, id: copied || interrupted ? ts : null, copied, results };
    if (interrupted) result = migrationUncertainResult(result, interrupted);
    if (copied) {
      result = await migrationCommitLog(log, result);
      ActivityHooks.record('you', 'skill', { did: 'added', count: copied });
      if (!result.resultUnavailable) logEvent({ kind: 'migration_skill_copy', id: ts, copied, rejected: results.filter(r => r.outcome === 'rejected').length });
    }
    return result;
  });
}

// 3.2:数据转换、恢复或搬动过之后,日志里写的还是从前的位置。从前有过哪些位置,记在 data-origin-v1.json(13bn/13bo/转换工具写);
// 换成现在数据文件夹里的同一处,后面的核对(位置、内容、留底)一项不少。
async function migrationPresentPath(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || migrationPathInside(samePathKey(file), samePathKey(paths.data)) && !/[\\/]\.work-data[\\/]/i.test(file.slice(paths.data.length))) return file;
  const roots = [...(DataBackupHooks.former?.().roots || [])].sort((a, b) => b.length - a.length);
  const root = roots.find(item => migrationPathInside(samePathKey(file), samePathKey(item))); if (!root) return file;
  return path.join(paths.data, path.relative(root, path.resolve(file)).replace(/^\.work-data[\\/]generations[\\/][a-f0-9]{48}[\\/]/i, ''));
}
// 3.1 开着加密时,旧版本存成密文的「胶囊」。本版不会解开它,所以撤销之前先看清楚:要换回来的必须正好是 <时间>/<这个技能> 这一层,
// 而且是一个普通的技能文件夹。只看文件名不行:用户自己的技能里可以有叫 archive、intent 的文件,也可以有别的技能的密文。
async function migrationRefusesVersion(backup, id, store = migrationBackupRoot()) {
  const parts = path.relative(path.resolve(store), path.resolve(backup)).split(path.sep);
  if (parts.length !== 2 || !/^[0-9TZ-]+$/.test(parts[0]) || parts[1].toLowerCase() !== String(id).toLowerCase()) return 'invalid-log';
  for (const name of ['.ruyi-capsule-v1', '.ruyi-backup-history-v1']) if (await migrationLstat(path.join(backup, name))) return 'sealed-backup';
  for (const name of ['archive', 'intent']) {
    const file = path.join(backup, name), stat = await migrationLstat(file); if (!stat?.isFile()) continue;
    const handle = await fsp.open(file, 'r');
    try {
      const head = Buffer.alloc(64 * 1024), { bytesRead } = await handle.read(head, 0, head.length, 0), value = safeJsonParse(head.toString('utf8', 0, bytesRead).split('\n')[0], null);
      if (value?.workData !== undefined && value.scopeId === 'skill-backups:' + parts[0] && String(value.recordId).toLowerCase() === `skill-backup:${id}:${name}`.toLowerCase()) return 'sealed-backup';
    } finally { await handle.close(); }
  }
  return '';
}
// 撤销一条技能复制:副本自复制后没被改过才动 —— 新建的删掉,更新的换回旧副本;改过的原样保留并说明。
async function migrationUndoSkillCopy(f, logId) {
  const item = (f.items || [])[0] || {};
  const dest = migrationSkillTarget(item.id);
  const fileKey = samePathKey(await migrationPresentPath(String(f.file || '')));
  if (!dest || fileKey !== samePathKey(dest)) {
    // 3.1 开过加密的数据住在 .work-data/generations 的某一代里。写着从前那一代的记录现在对不上,不等于它写错了:抛出去算没做成,用转换工具搬回普通位置
    // 以后还能再撤回;回 invalid-log 就把它收掉了。
    if (dest && migrationPathInside(fileKey, samePathKey(path.join(dataRoot(), '.work-data', 'generations')))) throw new Error('Previous skill backup is unavailable');
    return { id: String(item.id || ''), outcome: 'kept', reason: 'invalid-log' };
  }
  const present = await migrationPresentPath(f.backup);
  let backup = present && migrationPathInside(samePathKey(present), samePathKey(migrationBackupRoot())) ? present : '';
  // The converter puts every earlier version where plain data has them, whatever store it was in before. With two different
  // ones of the same time (the second under <time>~2) nobody knows which it was: then nothing is replaced.
  if (!backup && item.action === 'updated') { const kept = path.join(migrationBackupRoot(), String(logId || ''), item.id); if (/^[0-9TZ-]+$/.test(String(logId || '')) && (await migrationLstat(kept))?.isDirectory() && !await migrationLstat(path.join(migrationBackupRoot(), logId + '~2', item.id))) backup = kept; }
  // backupRef: 3.1 和 3.2 在加密过的数据里写的,旧版本在 .work-data/skill-backups。转换过以后它就在上面那个普通位置,照常撤销;没转换过的那里什么都没有。同一时间有两份的(~2)不算没有:照旧报错,撤销留着。
  // 关掉加密以后再更新的,旧版本在那里是一个普通的技能文件夹:照常换回来。
  let store = migrationBackupRoot();
  const usual = path.join(store, String(logId || ''), item.id), old = path.join(dataRoot(), '.work-data', 'skill-backups', 'objects-v1'), kept = path.join(old, String(logId || ''), item.id);
  if (!backup && f.backupRef && !await migrationLstat(usual) && (await migrationLstat(path.join(kept, 'SKILL.md')))?.isFile() && await readSkillImportRecord(kept).catch(() => null)) { backup = kept; store = old; }
  const refused = backup ? await migrationRefusesVersion(backup, item.id, store) : f.backupRef && !await migrationLstat(usual) ? 'sealed-backup' : '';
  if (refused) return { id: item.id, outcome: 'kept', reason: refused };
  const st = await migrationLstat(dest);
  if (!st || st.isSymbolicLink() || !st.isDirectory()) return { id: item.id, outcome: 'kept', reason: 'gone' };
  const rec = await readSkillImportRecord(dest);
  const hash = await migrationTreeHash(await migrationSkillTree(dest));
  if (!rec || !hash || hash !== item.copyTreeHash) return { id: item.id, outcome: 'kept', reason: 'edited' };
  const hasBackup = Boolean(backup);
  if (item.action === 'updated' || f.backup || hasBackup) {
    const prior = backup && await fsp.lstat(backup);
    if (!prior || !prior.isDirectory() || prior.isSymbolicLink()) throw new Error('Previous skill backup is unavailable');
  }
  // 现在这份先挪到一边,早先那份进来了才删它。修前先删再挪:那一下挪不动(被别的程序开着),或进程正好断在中间,用户的技能就不见了,
  // 再撤回一次却回答「没了,保留现状」并把记录收掉。断在中间的由 migrationRestoreSkillFolders 放回(「~」= 要放回去的那一种)。
  const aside = path.join(path.dirname(dest), MIGRATION_SKILL_STAGE_PREFIX + (hasBackup ? '~' : '') + item.id + '-' + new Date().toISOString().replace(/[:.]/g, '-'));
  await fsp.rename(dest, aside);
  if (hasBackup) {
    try { await fsp.rename(backup, dest); }
    catch (error) { await fsp.rename(aside, dest).catch(() => {}); throw error; }
    await fsp.rmdir(path.dirname(backup)).catch(() => {}); // 这一批的留底目录空了就顺手收掉
  }
  await migrationDropSkillAside(aside);   // 删不干净的,下一次启动或复制时再收
  return { id: item.id, outcome: hasBackup ? 'restored-previous' : 'removed' };
}

async function migrationLogs() {
  let files = [];
  try { files = (await fsp.readdir(migrationDir())).filter(f => /^[0-9TZ-]+\.json$/.test(f)).sort().reverse(); } catch { return []; }
  const out = [], sealed = sealedFilesIn('migrations');   // 一条密文的记录只少它自己:这一页和别的改动的撤销照常
  for (const f of files.slice(0, 20)) {
    let text = '';
    try { text = await migrationLogStore(f.slice(0, -5)).read(); }
    catch (error) { if (!await sealed.skip(error, f) && String(error?.code || '').startsWith('work_data')) throw error; }
    const log = safeJsonParse(text, null);
    if (log && log.schema === MIGRATION_LOG_SCHEMA) out.push(log);
  }
  return sealed.tell(out);
}

// 首启提示的候选键:出现任何一个不在 config.migrationSeenKeys 里的键就提示一次。
function migrationPromptKeys(parts) {
  const keys = [];
  for (const s of parts.instructions) if (['importable', 'imported', 'source-updated'].includes(s.status)) keys.push('instr:' + s.key);
  for (const s of parts.mcp.servers) {
    if (s.status === 'importable' || (s.status === 'imported' && s.importedOrigin === s.origin)) keys.push('mcp:' + s.key);
  }
  for (const s of parts.skills) keys.push('skill:' + s.key);
  for (const p of parts.packages) keys.push('pkg:' + p.key);
  return keys.map(k => k.slice(0, 200)).slice(0, 300);
}

async function migrationCollect(opts = {}) {
  const config = await readConfig();
  // 导入记录或一条导入来的记忆此刻读不了:这一块先空着,技能、工具和旧安装照常显示。
  const instr = await syncAgentInstructionImports({ auto: config.importAgentInstructions !== false }).catch(error => { if (isStorageFailure(error)) return { sources: [], unreadable: true }; throw error; });
  const mcp = await migrationScanMcp(config);
  const skills = await migrationScanSkills(config);
  const refs = await migrationCollectRefs(config);
  await migrationRememberPackages(refs.flatMap(r => r.packageRoots)).catch(() => 0);
  const packages = await migrationListPackages(refs, { withSizes: opts.withSizes === true });
  const keys = migrationPromptKeys({ instructions: instr.sources, mcp, skills, packages });
  const seen = new Set(Array.isArray(config.migrationSeenKeys) ? config.migrationSeenKeys : []);
  const fresh = keys.filter(k => !seen.has(k));
  return { config, instructions: instr.sources, instructionsUnreadable: instr.unreadable === true, mcp, skills, refs, packages, keys, fresh };
}

async function migrationScan() {
  return migrationSerial(async () => {
    const c = await migrationCollect({ withSizes: true });
    const logs = await migrationLogs();
    const last = logs.find(l => !l.undoneAt) || null;
    const counts = {
      instructions: c.instructions.filter(s => s.status === 'imported' || s.status === 'source-updated').length,
      instructionsImportable: c.instructions.filter(s => s.status === 'importable').length,
      mcpImported: c.mcp.servers.filter(s => s.status === 'imported' && s.importedOrigin === s.origin).length,
      mcpImportable: c.mcp.servers.filter(s => s.status === 'importable').length,
      skills: c.skills.length,
      packages: c.packages.length,
      refs: c.refs.filter(r => r.action !== 'manual').length,
    };
    return {
      ok: true,
      current: { root: migrationCurrentRoot(), version: VERSION },
      settings: { importAgentInstructions: c.config.importAgentInstructions !== false, autoImportClaudeCodeMcp: c.config.autoImportClaudeCodeMcp !== false },
      instructions: c.instructions, instructionsUnreadable: c.instructionsUnreadable, mcp: c.mcp, skills: c.skills, refs: c.refs, packages: c.packages,
      lastMigration: last ? { id: last.id, createdAt: last.createdAt, items: (last.files || []).reduce((n, f) => n + (f.items || []).length, 0) } : null,
      prompt: { show: c.fresh.length > 0, fresh: c.fresh.length, counts },
    };
  });
}

// The settings of the CLIs follow (01 connectorsToClis) when connectors have come, gone or changed, also if the work broke off half
// way. After all files, not between them: these settings are among the files that are repaired here.
async function migrationThenClis(work) {
  const connectors = async () => { try { return JSON.stringify((await readConfig()).externalMcpServers || []); } catch { return ''; } }, before = await connectors();
  try { return await work(); }
  finally { if (await connectors() !== before) await readConfig().then(connectorsToClis).catch(() => {}); }
}
// An entry in Kimi's file that Ruyi wrote there follows Ruyi's own connector. Undo puts back the connector and leaves the copy to
// connectorsToClis: put back by hand, it would count as the user's own entry, and come back whenever the connector is removed.
const migrationFollowsRuyi = (item, log) => item.ruyiCopy === true && (log.files || []).some(f => f.kind === 'ruyi-config' && (f.items || []).some(own => own.removed && own.serverId === item.serverId));

// ── 应用:导入 / 改写老包引用 / 记「看过了」/ 两个开关 ────────────────────────────────────────
async function migrationImportMcp(list) {
  const want = (Array.isArray(list) ? list : []).map(x => ({ origin: String(x && x.origin || ''), id: String(x && x.id || '') })).filter(x => x.origin && x.id);
  if (!want.length) return { ok: true, added: [], skipped: [] };
  const managedKimi = await kimiMcpManagedIds();
  const sources = new Map(agentMcpImportSources().map(s => [s.origin, s]));
  const r = await mutateConfig(async current => {
    const list2 = Array.isArray(current.externalMcpServers) ? current.externalMcpServers.slice() : [];
    const added = [], skipped = [], found = new Map();   // 一处来源只读一遍:条数不限以后,逐条重读会把服务堵住
    for (const w of want) {
      const src = sources.get(w.origin);
      if (!src) { skipped.push({ ...w, reason: 'unknown-source' }); continue; }
      if (!found.has(w.origin)) found.set(w.origin, new Map(parseMcpConfigFile(src.file).servers.map(s => [s.id, s]).reverse()));
      const raw = found.get(w.origin).get(w.id);
      if (!raw) { skipped.push({ ...w, reason: 'not-found' }); continue; }
      // 显式导入:dismissed 不拦(用户改主意了),其余判据与自动导入相同。
      const v = classifyAgentMcpCandidate(raw, w.origin, { externalMcpServers: list2, dismissedMcpIds: [] }, managedKimi);
      if (v.status !== 'importable') { skipped.push({ ...w, reason: v.status === 'imported' ? 'already-imported' : v.reason }); continue; }
      const srv = sanitizeExternalMcpServer({ ...raw, origin: w.origin });
      if (!srv) { skipped.push({ ...w, reason: 'invalid' }); continue; }
      list2.push(srv); added.push(srv.id);
    }
    if (!added.length) return { abort: { added, skipped } };
    current.externalMcpServers = list2;
    current.dismissedMcpIds = (Array.isArray(current.dismissedMcpIds) ? current.dismissedMcpIds : []).filter(x => !added.includes(x));
    return { value: { added, skipped } };
  }, { by: 'you' });
  const value = r.ok ? r.value : (r.value || { added: [], skipped: [] });
  if (value.added.length) {
    void generateMcpConfig().catch(() => {});
    logEvent({ kind: 'mcp_import', ids: value.added, added: value.added.length, source: 'migration-center' });
  }
  return { ok: true, ...value };
}

function migrationSetField(server, field, value) {
  if (field === 'command' || field === 'cwd') { server[field] = value; return; }
  const m = /^(args|env)\.(.+)$/.exec(field);
  if (!m) return;
  if (m[1] === 'args') { const i = Number(m[2]); if (Array.isArray(server.args) && Number.isInteger(i) && i >= 0 && i < server.args.length) server.args[i] = value; }
  else if (server.env && typeof server.env === 'object') server.env[m[2]] = value;
}
function migrationGetField(server, field) {
  if (!server || typeof server !== 'object') return undefined;
  if (field === 'command' || field === 'cwd') return server[field];
  const m = /^(args|env)\.(.+)$/.exec(field);
  if (!m) return undefined;
  if (m[1] === 'args') return Array.isArray(server.args) ? server.args[Number(m[2])] : undefined;
  return server.env && typeof server.env === 'object' ? server.env[m[2]] : undefined;
}
// 一个服务器 mcp_servers.<id> 在 TOML 全文里占的全部 [start, end) 字符区间:[mcp_servers.<id>] 本段,加上它的子表
// ([mcp_servers.<id>.env] / .http_headers / .tools.x …)。区间 = 表头的下一行起,到下一个表头(任何 [ 开头的行)之前。
// 同一服务器的几段在 TOML 里可以不相邻,所以回的是区间数组(找不到回 [])。
// 修前只认精确的 [mcp_servers.<id>]:Codex 常把 env 写成 [mcp_servers.<id>.env] 子表,解析侧(_parseTomlMcpServers)把子表里的
// 老包路径算进了 env.<KEY> 的改写项,这里却搜不到子表 → 那一项改写不了(单独一项时整体 nothing-applied,与别的字段同批时被静默漏掉)。
// 表头的键路径按 TOML 规则拆(带引号的段、点号都处理),与解析侧同一个 _tomlKeyPath。
function migrationTomlSections(text, serverId) {
  const ranges = [];
  let pos = 0, start = -1;
  for (const line of text.split('\n')) {
    if (/^\s*\[/.test(line)) {
      if (start >= 0) { ranges.push({ start, end: pos }); start = -1; }
      const m = /^\s*\[(?!\[)\s*([^\]]+?)\s*\]\s*(?:#.*)?$/.exec(line.replace(/\r$/, ''));
      if (m) {
        const keyPath = _tomlKeyPath(m[1]);
        if (keyPath[0] === 'mcp_servers' && keyPath[1] === serverId) start = pos + line.length + 1;
      }
    }
    pos += line.length + 1;
  }
  if (start >= 0) ranges.push({ start, end: text.length });
  return ranges;
}
// 在 TOML 服务器区间(本段 + 子表)内把带引号的旧值换成新值(保留原引号样式)。返回 { text, count }。
function migrationTomlReplace(text, serverId, from, to) {
  const ranges = migrationTomlSections(text, serverId);
  if (!ranges.length) return { text, count: 0 };
  let count = 0;
  for (const sec of ranges.slice().reverse()) {   // 从后往前改:前面区间的偏移不受影响
    let body = text.slice(sec.start, sec.end);
    for (const q of ['"', "'"]) {
      const needle = q + from + q;
      while (body.includes(needle)) { body = body.replace(needle, () => q + to + q); count++; }
    }
    text = text.slice(0, sec.start) + body + text.slice(sec.end);
  }
  return { text, count };
}

async function migrationBackup(file, ts) {
  const backup = file + MIGRATION_BACKUP_TAG + ts;
  await fsp.copyFile(file, backup, fs.constants.COPYFILE_EXCL);
  return backup;
}

async function migrationRewriteRefs(ids) {
  const wantIds = new Set((Array.isArray(ids) ? ids : []).map(String));
  if (!wantIds.size) return { ok: true, id: null, items: 0 };
  const config = await readConfig();
  const refs = await migrationCollectRefs(config);
  const selected = refs.filter(r => wantIds.has(r.id) && (r.action === 'rewrite' || r.action === 'remove'));
  const stale = [...wantIds].filter(id => !refs.some(r => r.id === id));
  if (!selected.length) return { ok: false, error: 'nothing-to-apply', stale, status: 409 };
  const managedKimi = await kimiMcpManagedIds();
  await migrationRememberPackages(selected.flatMap(item => item.packageRoots)).catch(() => 0);
  const ts = await migrationNextLogStamp();
  const log = { schema: MIGRATION_LOG_SCHEMA, id: ts, createdAt: nowIso(), currentRoot: migrationCurrentRoot(), version: VERSION, files: [] };
  const byFile = new Map();
  for (const item of selected) { const k = samePathKey(item.file) + '|' + item.kind; if (!byFile.has(k)) byFile.set(k, []); byFile.get(k).push(item); }
  let applied = 0;
  const failures = [];
  for (const items of byFile.values()) {
    const { file, kind } = items[0];
    const entry = { file, kind, backup: '', items: [] };
    try {
      entry.backup = await migrationBackup(file, ts);
      if (kind === 'ruyi-config') {
        const r = await mutateConfig(async cfg => {
          const list = Array.isArray(cfg.externalMcpServers) ? cfg.externalMcpServers.slice() : [];
          const done = [];
          for (const item of items) {
            const idx = list.findIndex(s => s && s.id === item.serverId);
            if (idx < 0) continue;
            if (item.action === 'remove') {
              const [removed] = list.splice(idx, 1);
              cfg.dismissedMcpIds = [...new Set([...(Array.isArray(cfg.dismissedMcpIds) ? cfg.dismissedMcpIds : []), item.serverId])];
              done.push({ ...item, removed });
            } else {
              const server = { ...list[idx], args: Array.isArray(list[idx].args) ? list[idx].args.slice() : [], env: { ...(list[idx].env || {}) } };
              const changes = item.changes.filter(c => migrationGetField(server, c.field) === c.from);
              for (const c of changes) migrationSetField(server, c.field, c.to);
              list[idx] = server;
              if (changes.length) done.push({ ...item, changes });
            }
          }
          if (!done.length) return { abort: done };
          cfg.externalMcpServers = list;
          return { value: done };
        }, { by: 'you' });
        if (r.ok) { entry.items = r.value; void generateMcpConfig().catch(() => {}); }
      } else if (kind === 'json') {
        const text = await fsp.readFile(file, 'utf8');
        const obj = JSON.parse(text);
        for (const item of items) {
          const container = migrationGetAt(obj, item.container);
          if (!container || typeof container !== 'object' || !container[item.serverId]) continue;
          if (item.action === 'remove') {
            entry.items.push({ ...item, removed: container[item.serverId], ...(item.owner === 'kimi' && managedKimi.has(item.serverId) ? { ruyiCopy: true } : {}) });
            delete container[item.serverId];
          } else {
            const server = container[item.serverId];
            const changes = item.changes.filter(c => migrationGetField(server, c.field) === c.from);
            for (const c of changes) migrationSetField(server, c.field, c.to);
            if (changes.length) entry.items.push({ ...item, changes });
          }
        }
        if (entry.items.length) await atomicWriteJson(file, JSON.stringify(obj, null, 2) + (text.endsWith('\n') ? '\n' : ''));
      } else if (kind === 'toml') {
        let text = await fsp.readFile(file, 'utf8');
        for (const item of items) {
          if (item.action !== 'rewrite') continue;
          const changes = [];
          for (const c of item.changes) {
            const r = migrationTomlReplace(text, item.serverId, c.from, c.to);
            if (r.count) { text = r.text; changes.push(c); }
          }
          if (changes.length) entry.items.push({ ...item, changes });
        }
        if (entry.items.length) await atomicWriteJson(file, text);
      }
    } catch (e) {
      if (String(e?.code || '').startsWith('work_data')) throw e;
      failures.push({ file: tildePath(file), error: (e && e.message) || String(e) });
    }
    if (entry.items.length) { applied += entry.items.length; log.files.push(entry); }
    else if (entry.backup) await fsp.unlink(entry.backup).catch(() => {}); // 一项都没落:备份没用,不留垃圾
  }
  if (!applied) return { ok: false, error: 'nothing-applied', failures, status: 409 };
  const result = await migrationCommitLog(log, { ok: true, id: ts, items: applied, files: log.files.map(f => ({ file: tildePath(f.file), backup: f.backup, items: f.items.length })), failures, stale });
  const others = log.files.filter(f => f.kind !== 'ruyi-config').length;   // its own settings are told by mutateConfig
  if (others) ActivityHooks.record('you', 'other_programs', { did: 'changed', files: others });
  if (!result.resultUnavailable) logEvent({ kind: 'migration_apply', id: ts, files: log.files.length, items: applied, failures: failures.length });
  return result;
}

async function migrationApply(body) {
  return migrationSerial(async () => {
    const b = body && typeof body === 'object' ? body : {};
    const out = { ok: true };
    const importKeys = Array.isArray(b.importInstructions) ? b.importInstructions.map(String).slice(0, 10) : [];
    const dismissKeys = Array.isArray(b.dismissInstructions) ? b.dismissInstructions.map(String).slice(0, 10) : [];
    if (b.settings && typeof b.settings === 'object') {
      const patch = {};
      for (const k of ['importAgentInstructions', 'autoImportClaudeCodeMcp']) if (typeof b.settings[k] === 'boolean') patch[k] = b.settings[k];
      if (Object.keys(patch).length) {
        await mutateConfig(async cfg => { Object.assign(cfg, patch); return { value: true }; }, { by: 'you' });
        out.settings = patch;
      }
    }
    if (importKeys.length || dismissKeys.length) {
      // 上面的设置已经存好了:这里读不了只报这一项,不让整个请求看起来像什么都没做。
      const r = await syncAgentInstructionImports({ auto: false, importKeys, dismissKeys }).catch(error => { if (isStorageFailure(error)) return { failed: error }; throw error; });
      if (r.failed) { out.ok = false; out.error = { code: r.failed.code, params: r.failed.apiParams, message: r.failed.message }; } else out.instructions = r.sources.filter(s => importKeys.includes(s.key) || dismissKeys.includes(s.key));
    }
    if (Array.isArray(b.importMcp) && b.importMcp.length) out.mcp = await migrationImportMcp(b.importMcp);
    if (Array.isArray(b.rewriteRefs) && b.rewriteRefs.length) {
      out.refs = await migrationRewriteRefs(b.rewriteRefs);
      if (!out.refs.ok) { out.ok = false; out.error = out.refs.error; }
      if (out.refs.resultUnavailable) Object.assign(out, { status: out.refs.status, operationMayHaveExecuted: true, resultUnavailable: true, retry: false });
    }
    if (b.markSeen === true) {
      const c = await migrationCollect({ withSizes: false });
      const keys = c.keys;
      await mutateConfig(async cfg => {
        const prev = Array.isArray(cfg.migrationSeenKeys) ? cfg.migrationSeenKeys : [];
        const merged = [...prev.filter(k => !keys.includes(k)), ...keys].slice(-300);
        cfg.migrationSeenKeys = merged;
        return { value: merged.length };
      });
      out.seen = keys.length;
    }
    return out;
  });
}

// ── 撤销:按日志逐项反向改回(只改回「现在的值仍是我们写下的值」的那些;被删的条目只在原位空着时放回)──
async function migrationUndo(body) {
  return migrationSerial(async () => {
    const logs = await migrationLogs();
    const wantId = String((body && body.id) || '');
    const log = wantId ? logs.find(l => l.id === wantId) : logs.find(l => !l.undoneAt);
    if (!log) return { ok: false, error: 'no-migration-to-undo', status: 404 };
    if (log.undoneAt) return { ok: false, error: 'already-undone', status: 409 };
    await migrationStoragePreflight(path.join(migrationDir(), log.id + '.json'));
    const held = await migrationRestoreSkillFolders();   // 上一次撤回或更新断在半路:先把那份放回原处,否则下面会当成「技能已经没了」,把这条记录收掉。还放不回去的算没做成
    let restored = 0, skipped = 0;
    const failed = [];   // 读写抛错、这一轮没能改回的文件(与「值已被用户改过、按设计留着」的 skipped 不是一回事)
    const skills = [], putBack = new Set();
    let interrupted = null;
    for (const f of log.files || []) {
      if (f.undoneAt) continue;   // 上一轮(部分失败的撤销)已经改回的文件:重试时不再动,免得重复处理
      const mark = { restored, skipped };   // 这个文件中途抛错时把计数退回来(没落盘的不算「已还原」;重试时会重新数)
      try {
        if (f.kind === 'skill-copy') {
          if (held.has(String(f.items?.[0]?.id || '').toLowerCase())) throw new Error('The skill is not back in its place yet');
          const r = await migrationUndoSkillCopy(f, log.id);
          skills.push(r);
          if (r.outcome === 'kept') skipped++; else restored++;
        } else if (f.kind === 'ruyi-config') {
          await mutateConfig(async cfg => {
            const list = Array.isArray(cfg.externalMcpServers) ? cfg.externalMcpServers.slice() : [];
            for (const item of f.items || []) {
              if (item.removed) {
                if (list.some(s => s && s.id === item.serverId)) { skipped++; continue; }
                list.push(item.removed); restored++;
                cfg.dismissedMcpIds = (Array.isArray(cfg.dismissedMcpIds) ? cfg.dismissedMcpIds : []).filter(x => x !== item.serverId);
              } else {
                const idx = list.findIndex(s => s && s.id === item.serverId);
                if (idx < 0) { skipped++; continue; }
                const server = { ...list[idx], args: Array.isArray(list[idx].args) ? list[idx].args.slice() : [], env: { ...(list[idx].env || {}) } };
                for (const c of item.changes || []) {
                  if (migrationGetField(server, c.field) === c.to) { migrationSetField(server, c.field, c.from); restored++; } else skipped++;
                }
                list[idx] = server;
              }
            }
            cfg.externalMcpServers = list;
            return { value: true };
          }, { by: 'you' });
          void generateMcpConfig().catch(() => {});
        } else if (f.kind === 'json') {
          let text = '';
          // 只有 ENOENT(文件被删了,被删条目要放回去)才当空;EBUSY / EPERM 等读错误当成空再写回会把现有内容整份覆盖 —— 抛出去记成失败、可重试。
          try { text = await fsp.readFile(f.file, 'utf8'); } catch (e) { if (!(e && e.code === 'ENOENT')) throw e; text = ''; }
          const obj = text ? JSON.parse(text) : {};
          for (const item of f.items || []) {
            let container = migrationGetAt(obj, item.container);
            if (item.removed) {
              if (migrationFollowsRuyi(item, log)) continue;
              if (!container || typeof container !== 'object') {
                container = obj;
                for (const k of item.container) { if (!container[k] || typeof container[k] !== 'object') container[k] = {}; container = container[k]; }
              }
              if (container[item.serverId]) { skipped++; continue; }
              container[item.serverId] = item.removed; restored++;
            } else {
              const server = container && container[item.serverId];
              if (!server) { skipped++; continue; }
              for (const c of item.changes || []) {
                if (migrationGetField(server, c.field) === c.to) { migrationSetField(server, c.field, c.from); restored++; } else skipped++;
              }
            }
          }
          await atomicWriteJson(f.file, JSON.stringify(obj, null, 2) + (text.endsWith('\n') ? '\n' : ''));
        } else if (f.kind === 'toml') {
          let text = null;
          try { text = await fsp.readFile(f.file, 'utf8'); } catch (e) { if (!(e && e.code === 'ENOENT')) throw e; }
          if (text === null) {
            for (const item of f.items || []) skipped += (item.changes || []).length;   // 文件已被删掉:无处可还原,算「留着」不算失败
          } else {
            for (const item of f.items || []) {
              for (const c of item.changes || []) {
                const r = migrationTomlReplace(text, item.serverId, c.to, c.from);
                if (r.count) { text = r.text; restored++; } else skipped++;
              }
            }
            await atomicWriteJson(f.file, text);
          }
        }
        f.undoneAt = nowIso(); if (restored > mark.restored) putBack.add(f.kind);
      } catch (e) {
        if (String(e?.code || '').startsWith('work_data') || e.operationMayHaveExecuted) {
          if (!mark.restored && !mark.skipped && !e.operationMayHaveExecuted) throw e;
          interrupted = e;
        }
        restored = mark.restored; skipped = mark.skipped;
        failed.push({ file: tildePath(f.file || ''), error: (e && e.message) || String(e) });
        if (interrupted) break;
      }
    }
    // 累计账:部分失败后重试,restored / skipped 接着前几轮算(最终写进 undoResult)。
    const prior = log.undoProgress && typeof log.undoProgress === 'object' ? log.undoProgress : {};
    const total = { restored: restored + (Number(prior.restored) || 0), skipped: skipped + (Number(prior.skipped) || 0) };
    const allSkills = [...(Array.isArray(prior.skills) ? prior.skills : []), ...skills];   // 技能副本的逐项结局也跨轮累计(前端据 kept 提示哪些被留下)
    if (allSkills.length) total.skills = allSkills;
    if (putBack.has('json') || putBack.has('toml')) ActivityHooks.record('you', 'other_programs', { did: 'put_back' });
    if (putBack.has('skill-copy')) ActivityHooks.record('you', 'skill', { did: 'taken_out', count: skills.filter(row => row.outcome !== 'kept').length });
    if (failed.length) {
      // 修前:单个文件失败只 skipped++,照样写 undoneAt —— 剩下没改回的部分从此再也撤不了(重试得 409 already-undone)。
      // 现在:有失败就【不】置 undoneAt,已改回的文件各自带 undoneAt 落盘,这条迁移仍是「可撤销的最近一次」,
      // 处理掉原因(文件被占用/权限)后再点一次撤销,只重做没完成的文件。
      log.undoProgress = total;
      const partial = { ok: false, error: 'undo-incomplete', status: 500, id: log.id, restored, skipped, failed, ...(skills.length ? { skills } : {}) };
      const result = await migrationCommitLog(log, interrupted ? migrationUncertainResult(partial, interrupted) : partial);
      if (!result.resultUnavailable) logEvent({ kind: 'migration_undo_partial', id: log.id, restored, skipped, failed: failed.length });
      return result;
    }
    delete log.undoProgress;
    log.undoneAt = nowIso();
    log.undoResult = { restored: total.restored, skipped: total.skipped, ...(allSkills.length ? { skills: allSkills } : {}) };
    const result = await migrationCommitLog(log, { ok: true, id: log.id, restored, skipped, ...(allSkills.length ? { skills: allSkills } : {}) });
    if (!result.resultUnavailable) logEvent({ kind: 'migration_undo', id: log.id, restored, skipped });
    return result;
  });
}

// 从引用里认出来的老包记进登记表(没启动过的行:pid 0、lastLaunchedAt 空)。否则引用一改完,它就既不在登记表、
// 也不再被任何配置指着 —— 从清单里消失,用户再也点不到「移到回收站」。
async function migrationRememberPackages(roots) {
  const reg = readInstallRegistry();
  const known = new Set(reg.packages.map(r => samePathKey(r.packageRoot)));
  const currentKey = samePathKey(migrationCurrentRoot());
  let added = 0;
  for (const root of roots) {
    const key = samePathKey(root);
    if (known.has(key) || key === currentKey) continue;
    const info = ruyiPackageInfo(root);
    if (!info) continue;
    reg.packages.push({ packageRoot: info.root, version: info.version, launchMode: '', firstSeenAt: nowIso(), lastLaunchedAt: '', pid: 0 });
    known.add(key); added++;
  }
  if (!added) return 0;
  await fsp.mkdir(paths.data, { recursive: true });
  await atomicWriteJson(installRegistryPath(), { schema: reg.schema, updatedAt: nowIso(), packages: reg.packages });
  return added;
}

// ── 移到回收站 ───────────────────────────────────────────────────────────────────────────────
async function migrationForgetPackage(root) {
  const key = samePathKey(root);
  const reg = readInstallRegistry();
  const packages = reg.packages.filter(r => samePathKey(r.packageRoot) !== key);
  if (packages.length === reg.packages.length) return;
  await atomicWriteJson(installRegistryPath(), { schema: reg.schema, updatedAt: nowIso(), packages });
}
async function migrationSendToRecycleBin(root) {
  // 测试钩子:设了 RUYI_MIGRATION_RECYCLE_STUB_DIR 时,不碰系统回收站,把目录挪进这个目录(e2e 用)。
  const stub = String(process.env.RUYI_MIGRATION_RECYCLE_STUB_DIR || '').trim();
  if (stub) {
    await fsp.mkdir(stub, { recursive: true });
    await fsp.rename(root, path.join(stub, path.basename(root) + '-' + migrationStamp()));
    return { via: 'test-stub' };
  }
  if (process.platform !== 'win32') return { error: 'unsupported-platform' };
  // 目标路径经环境变量传入,脚本是纯 ASCII 常量 —— 零拼接、零注入。只移进回收站(SendToRecycleBin),不做永久删除。
  const script = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName Microsoft.VisualBasic; "
    + '[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($env:RUYI_RECYCLE_TARGET, '
    + '[Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs, [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin)';
  const r = await DesktopShell.runProcess('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { env: { RUYI_RECYCLE_TARGET: root }, timeoutMs: 180000 });
  if (fs.existsSync(root)) return { error: 'recycle-failed', detail: String((r && (r.stderr || r.stdout)) || '').trim().slice(0, 400) };
  return { via: 'recycle-bin' };
}
// The files a package has at its top (tools/package-offline.ps1 of all versions, Manage-Overlay.ps1), and what Windows itself puts anywhere.
// Its folders are PROGRAM_FOLDERS (03). A half backup an interrupted overlay run left at the top (.overlay-pending-<stamp>) is not the person's either.
const MIGRATION_PACKAGE_FILES = Object.freeze(['ruyi.exe', 'winclaudeworkbench.exe', 'ruyidesktop.exe', 'ruyitower.exe', 'ruyitower-private.cmd', 'webview2loader.dll',
  'start-workbench.cmd', 'start-preview.cmd', 'motion-studio.cmd', 'convert-encrypted-data.cmd', 'package.json', 'readme-start-here.txt', 'license', 'third-party-notices.md', 'security.md', 'support.md',
  'local-media-qualification.txt', 'update-manifest.json', '.overlay-applied.json', '.overlay-audit.jsonl', '.overlay.lock', 'desktop.ini', 'thumbs.db']);
// The recycle bin takes the whole folder. What in it is the person's? A folder in use is named first, then what no package has at its top.
async function migrationForeignInPackage(root, config) {
  const real = p => /^[\\/]{2}/.test(p) ? p : fsp.realpath(p).catch(() => p);   // never ask another computer
  const rootKeys = [samePathKey(root), samePathKey(await real(root))], seen = new Set();
  const used = [...(config.workspaces || []), ...(config.stewardManagedWorkspaces || []), ...(await listSessions()).map(s => s.cwd)].map(row => typeof row === 'string' ? row : row?.path);
  for (const p of [config.defaultWorkspace, config.stewardWorkspaceRoot, ...(config.recentWorkspaces || []), ...(config.additionalDirectories || []), ...used,
    paths.data, componentWorkRoot(), path.dirname(toolboxComponentsDir())]) {
    if (typeof p !== 'string' || !path.isAbsolute(p.trim()) || seen.has(samePathKey(p.trim()))) continue;
    const folder = path.resolve(p.trim()); seen.add(samePathKey(folder));
    const keys = [samePathKey(folder), samePathKey(await real(folder))];
    if (keys.some(key => rootKeys.some(at => migrationPathInside(key, at))) && fs.existsSync(folder)) return { ok: false, error: 'contains-workspace', status: 409, params: { folder } };
  }
  const known = [...PROGRAM_FOLDERS, ...MIGRATION_PACKAGE_FILES], names = (await fsp.readdir(root)).filter(name => !known.includes(name.toLowerCase()) && !/^\.overlay-pending-\d{8}-\d{6}/.test(name.toLowerCase()));
  if (!names.length) return null;
  return { ok: false, error: 'unknown-entries', status: 409, params: { names: names.slice(0, 5).join(', ') + (names.length > 5 ? ' … +' + (names.length - 5) : '') } };
}
// Windows has a recycle bin only for fixed drives. Anywhere else the same call deletes for good and reports success.
async function migrationHasRecycleBin(root) {
  if (process.platform !== 'win32') return true;   // refused later, by its own reason
  const at = path.parse(await fsp.realpath(root)).root;
  if (!/^[A-Z]:\\$/i.test(at)) return false;
  const ask = () => PrivacyRecipientHooks.queryDrives([at]);
  return (await ask().catch(ask)).get(at) === 'Fixed';
}
async function migrationRecycle(body) {
  return migrationSerial(async () => {
    const root = String((body && body.root) || '').trim();
    if (!root || !path.isAbsolute(root)) return { ok: false, error: 'root-required', status: 400 };
    if (String((body && body.confirm) || '') !== root) return { ok: false, error: 'confirm-mismatch', status: 400 };
    const key = samePathKey(root);
    const currentKey = samePathKey(migrationCurrentRoot());
    if (migrationPathInside(currentKey, key)) return { ok: false, error: 'current-package', status: 409 };
    if (migrationPathInside(samePathKey(paths.data), key)) return { ok: false, error: 'contains-data', status: 409 };
    if (migrationPathInside(samePathKey(os.homedir()), key)) return { ok: false, error: 'contains-home', status: 409 };
    const config = await readConfig();
    const refs = await migrationCollectRefs(config);
    const packages = await migrationListPackages(refs, { withSizes: false });
    const pkg = packages.find(p => p.key === key);
    if (!pkg || !ruyiPackageInfo(root)) return { ok: false, error: 'not-an-old-package', status: 404 };
    if (pkg.running) return { ok: false, error: 'running', status: 409 };
    if (pkg.refCount > 0) {
      return { ok: false, error: 'referenced', status: 409,
        refs: refs.filter(r => pkg.refIds.includes(r.id)).map(r => ({ id: r.id, file: r.displayFile, entry: r.entryLabel, action: r.action })) };
    }
    const foreign = await migrationForeignInPackage(pkg.root, config);
    if (foreign) return foreign;
    if (!await migrationHasRecycleBin(pkg.root).catch(() => null)) return { ok: false, error: 'no-recycle-bin', status: 409 };
    const done = await migrationSendToRecycleBin(pkg.root);
    if (done.error) return { ok: false, error: done.error, detail: done.detail || '', status: 500 };
    migrationSizeCache.delete(key);
    await migrationForgetPackage(pkg.root).catch(() => {});
    ActivityHooks.record('you', 'old_version', {});
    logEvent({ kind: 'migration_recycle', root: pkg.root, version: pkg.version || '', via: done.via });
    return { ok: true, root: pkg.root, version: pkg.version || '', via: done.via };
  });
}

// 迟绑定挂接(见 00-boot 的 MigrationHooks 头注)。
Object.assign(MigrationHooks, {
  recover: () => migrationSerial(migrationRestoreSkillFolders),
  withSkillRead: work => migrationSerial(work),
  scan: migrationScan,
  apply: body => migrationThenClis(() => migrationApply(body)),
  undo: body => migrationThenClis(() => migrationUndo(body)),
  recycle: migrationRecycle,
  copySkills: migrationCopySkills,
});
